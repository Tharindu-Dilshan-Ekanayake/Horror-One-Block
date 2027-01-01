/**
 * What the horror's helpers look like (server sim/gear.ts, sim/buildkits.ts): the balloon an airdrop hangs
 * from (a smaller one with a gun under it), the turrets' heads that turn to what they shoot at, and the outline of a build kit in the hand.
 * One instanced mesh each (at most five draw calls, none when there is nothing), made as a world begins and
 * disposed of when it is left; nothing is allocated while playing.
 */
import * as THREE from 'three'
import type Control from '../control'
import type GameWorld from '../world'
import NameTags from '../network/nameTags'
import { boxesGeometry, gunGeometry, type Box } from '../hand/guns'
import { GUNS } from '../../../server/src/sim/content/data/guns.ts'
import { RARITY_COLOR } from './gunHud'
import { uploadFirst } from '../utils'
import { dirOf, kitCells } from '../../../server/src/sim/buildkits.ts'
import { buildKitOf } from '../../../server/src/sim/content/data/gear.ts'
import { BALLOON_GUN, BALLOON_UP, BALLOON_WIDE, DROP_HEIGHT, DROP_TIME, MOST_TURRETS, TURRET_EYE } from '../../../server/src/sim/gear.ts'

const HEAD: Box[] = [
  [0, 0.05, 0.03, 0.3, 0.24, 0.36, 0x59606b], [0, 0.19, 0.03, 0.2, 0.05, 0.28, 0x2b2e35], [0.07, 0.06, -0.33, 0.055, 0.055, 0.4, 0x24262b, 1], [0.07, 0.06, -0.52, 0.085, 0.085, 0.06, 0x8a919e, 1],
  [-0.21, 0.03, 0.04, 0.12, 0.2, 0.24, 0x5a6b3a], [-0.21, 0.15, 0.04, 0.09, 0.05, 0.12, 0xd9a441], [0, 0.17, -0.16, 0.1, 0.05, 0.02, 0xff4438], [0.18, -0.07, 0.03, 0.035, 0.2, 0.12, 0x8a919e, 1], [0, -0.15, 0.03, 0.12, 0.1, 0.12, 0x2b2e35]
]
const RED = 0xe0342c
const WHITE = 0xf4efe4
/** (from the top of the crate up) */
const BALLOON: Box[] = [
  // (a rope into the crate, or down to the gun)
  [0, 0.25, 0, 0.05, 2.9, 0.05, 0xc9b48a],
  [0.44, 0.75, 0.44, 0.05, 1.5, 0.05, 0xc9b48a, 1], [0.44, 0.75, -0.44, 0.05, 1.5, 0.05, 0xc9b48a, 1],
  [0, 1.65, 0, 1.3, 0.3, 1.3, RED], [0, 2.1, 0, 2.3, 0.6, 2.3, RED], [0, 3.2, 0, 3.1, 1.6, 3.1, RED], [0, 4.25, 0, 2.3, 0.5, 2.3, RED], [0, 4.65, 0, 1.2, 0.3, 1.2, WHITE],
  [0, 2.1, 0, 2.36, 0.66, 0.7, WHITE], [0, 2.1, 0, 0.7, 0.66, 2.36, WHITE], [0, 3.2, 0, 3.16, 1.66, 0.9, WHITE], [0, 3.2, 0, 0.9, 1.66, 3.16, WHITE], [0, 4.25, 0, 2.36, 0.56, 0.7, WHITE], [0, 4.25, 0, 0.7, 0.56, 2.36, WHITE]
]
const CRATE: Box[] = [[0, 0.5, 0, 0.94, 0.94, 0.94, 0x9a6a36], [0, 0.5, 0, 1, 0.16, 1, 0xffd23f], [0.42, 0.5, 0.42, 0.16, 1, 0.16, 0x5e3a1c, 1], [0.42, 0.5, -0.42, 0.16, 1, 0.16, 0x5e3a1c, 1]]

const DROPS = 3
/** the gun's balloon: how much smaller, and where its rope's end is over the gun */
const SMALL = BALLOON_WIDE / 3.1
const HANGS = BALLOON_UP - 3.2 * SMALL
/** the balloon goes back up once the crate is down (s) */
const LEAVES = 6
/** heads farther than this are not drawn */
const FAR = 70
const TURN = 9

const pos = new THREE.Vector3()
const quat = new THREE.Quaternion()
const size = new THREE.Vector3(1, 1, 1)
const euler = new THREE.Euler(0, 0, 0, 'YXZ')
const mat = new THREE.Matrix4()
const look = new THREE.Vector3()

export type Floating = { id: number; x: number; y: number; z: number; ends: number; gun: number }
type Fall = { id: number; x: number; y: number; z: number; lands: number; seen: boolean }
type Head = { x: number; y: number; z: number; n: number; yaw: number; pitch: number; toYaw: number; toPitch: number; shotAt: number }

export default class GearView {
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x1c1a18 })
  private readonly heads: THREE.InstancedMesh
  private readonly balloons: THREE.InstancedMesh
  private readonly crates: THREE.InstancedMesh
  private readonly prize: THREE.InstancedMesh
  private readonly outline: THREE.LineSegments
  private readonly shapes = new Map<string, THREE.BufferGeometry>()
  private readonly tags: NameTags
  private readonly dropTag: number
  private readonly emptyTag: number
  /** frames drawn with nothing in them, so the program is made behind the loading picture */
  private warm = 3

  readonly drops: Fall[] = []
  /** the gun balloon (null: none) */
  float: Floating | null = null
  private floatTag = -1
  private readonly turrets: Head[] = []

  constructor(
    private scene: THREE.Scene,
    private world: GameWorld,
    private control: Control
  ) {
    const mesh = (shape: THREE.BufferGeometry, most: number) => {
      const m = new THREE.InstancedMesh(shape, this.material, most)
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      m.frustumCulled = false
      m.matrixAutoUpdate = false
      m.setMatrixAt(0, mat.makeScale(0, 0, 0))
      m.count = 1
      scene.add(m)
      return m
    }
    this.heads = mesh(boxesGeometry(HEAD), MOST_TURRETS)
    this.balloons = mesh(boxesGeometry(BALLOON), DROPS + 1)
    this.crates = mesh(boxesGeometry(CRATE), DROPS)
    this.prize = mesh(gunGeometry('smg'), 1)
    // (see-through at full strength: the program of the outline round the block looked at)
    this.outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x7fe08a, transparent: true }))
    this.outline.visible = false
    this.outline.frustumCulled = false
    this.outline.matrixAutoUpdate = false
    scene.add(this.outline)
    this.tags = new NameTags(scene, 4)
    this.dropTag = this.tags.take('AIRDROP', '#ffd23f')
    this.emptyTag = this.tags.take('NO AMMO', '#ff8a7a')
    this.set()
    world.onGear = () => this.set()
    world.onTurretShot = (x, y, z, tx, ty, tz) => this.aim(x, y, z, tx, ty, tz)
  }

  /** the world said what there is (world.gear) */
  private set() {
    const now = performance.now()
    const v = this.world.gear
    for (const [id, x, y, z, left] of v.d) {
      const lands = now + left * 1000
      const f = this.drops.find(d => d.id === id && d.x === x && d.z === z)
      if (!f) this.drops.push({ id, x, y, z, lands: left > 0 ? lands : 0, seen: true })
      else {
        f.y = y
        // (a little late or early on the way: the way down stays smooth)
        if (left <= 0) f.lands = Math.min(f.lands, now)
        else if (Math.abs(f.lands - lands) > 400) f.lands = lands
      }
    }
    for (const f of this.drops) f.seen = v.d.some(d => d[0] === f.id && d[1] === f.x && d[3] === f.z)
    const b = v.b
    if (b && this.float?.id !== b[0]) {
      const g = GUNS[b[5]] ?? GUNS[0]
      this.float = { id: b[0], x: b[1], y: b[2], z: b[3], ends: now + b[4] * 1000, gun: b[5] }
      this.prize.geometry = gunGeometry(g.id)
      if (this.floatTag >= 0) this.tags.release(this.floatTag)
      this.floatTag = this.tags.take(g.name.toUpperCase(), RARITY_COLOR[g.rarity])
    } else if (!b) this.float = null
    const had = this.turrets.splice(0)
    for (const [x, y, z, n] of v.t.slice(0, MOST_TURRETS)) {
      const h = had.find(t => t.x === x && t.y === y && t.z === z)
      if (h) h.n = n
      this.turrets.push(h ?? { x, y, z, n, yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, shotAt: -1e9 })
    }
  }

  private aim(x: number, y: number, z: number, tx: number, ty: number, tz: number) {
    for (const t of this.turrets) {
      if (t.x !== x || t.y !== y || t.z !== z) continue
      const dx = tx - x - 0.5
      const dy = ty - y - TURRET_EYE
      const dz = tz - z - 0.5
      t.toYaw = Math.atan2(-dx, -dz)
      t.toPitch = Math.atan2(dy, Math.hypot(dx, dz))
      t.shotAt = performance.now()
      return
    }
  }

  /** each frame */
  update(now: number, dt: number) {
    if (this.warm > 0) {
      this.warm--
      return
    }
    this.tags.begin()
    this.fall(now)
    this.turn(now, dt)
    this.tags.end()
    this.preview()
  }

  private fall(now: number) {
    let up = 0
    let down = 0
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const f = this.drops[i]
      const left = (f.lands - now) / 1000
      // (opened and the balloon gone, or there before the player came)
      if (!f.seen && left < -LEAVES) {
        this.drops.splice(i, 1)
        continue
      }
      if (f.seen) this.tags.add(this.dropTag, f.x + 0.5, f.y + 1.3 + (left > 0 ? (left / DROP_TIME) * DROP_HEIGHT : 0), f.z + 0.5)
      if (left < -LEAVES || up >= DROPS) continue
      const sway = Math.sin(now / 900 + f.id) * 0.5 * Math.min(1, Math.abs(left) / 3)
      const y = f.y + (left > 0 ? (left / DROP_TIME) * DROP_HEIGHT : 1 + left * left * 0.9)
      pos.set(f.x + 0.5 + sway, y, f.z + 0.5)
      quat.setFromEuler(euler.set(0, now / 4000, sway * 0.08))
      if (left > 0) this.crates.setMatrixAt(down++, mat.compose(pos, quat, size))
      pos.y += left > 0 ? 1 : 0
      this.balloons.setMatrixAt(up++, mat.compose(pos, quat, size))
    }
    const g = this.float
    this.prize.visible = !!g
    if (g) {
      const bob = Math.sin(now / 700) * 0.12
      pos.set(g.x + 0.5, g.y + BALLOON_GUN + bob, g.z + 0.5)
      quat.setFromEuler(euler.set(0, now / 1100, 0))
      this.prize.setMatrixAt(0, mat.compose(pos, quat, size.setScalar(1.5)))
      this.prize.count = 1
      uploadFirst(this.prize.instanceMatrix, 1)
      this.tags.add(this.floatTag, pos.x, pos.y - 0.75, pos.z)
      pos.y += HANGS
      this.balloons.setMatrixAt(up++, mat.compose(pos, quat, size.setScalar(SMALL)))
      size.set(1, 1, 1)
    }
    this.shown(this.balloons, up)
    this.shown(this.crates, down)
  }

  private shown(m: THREE.InstancedMesh, n: number) {
    m.visible = n > 0
    m.count = n
    if (n) uploadFirst(m.instanceMatrix, n)
  }

  private turn(now: number, dt: number) {
    const eye = this.control.camera.position
    let n = 0
    for (let i = 0; i < this.turrets.length; i++) {
      const t = this.turrets[i]
      const far = Math.hypot(t.x - eye.x, t.z - eye.z)
      if (far > FAR) continue
      if (t.n <= 0) this.tags.add(this.emptyTag, t.x + 0.5, t.y + 1.15, t.z + 0.5)
      // nothing to shoot at: it looks about, its nose down when it is empty
      const idle = now - t.shotAt > 2500
      const toYaw = idle ? t.toYaw + Math.sin(now / 1700 + i * 1.7) * 0.7 : t.toYaw
      const toPitch = t.n <= 0 ? -0.5 : idle ? 0 : t.toPitch
      const k = Math.min(1, dt * (idle ? 3 : TURN))
      let turn = (toYaw - t.yaw) % (Math.PI * 2)
      if (turn > Math.PI) turn -= Math.PI * 2
      if (turn < -Math.PI) turn += Math.PI * 2
      t.yaw += turn * k
      t.pitch += (toPitch - t.pitch) * k
      quat.setFromEuler(euler.set(t.pitch, t.yaw, 0))
      // (a shot kicks it back a little)
      const kick = Math.max(0, 1 - (now - t.shotAt) / 90) * 0.06
      pos.set(t.x + 0.5 + Math.sin(t.yaw) * kick, t.y + TURRET_EYE, t.z + 0.5 + Math.cos(t.yaw) * kick)
      this.heads.setMatrixAt(n++, mat.compose(pos, quat, size))
    }
    this.shown(this.heads, n)
  }

  /** the build kit in the hand: where its blocks will go */
  private preview() {
    const c = this.control
    const kit = buildKitOf(c.inventory.held?.id)
    const o = this.outline
    o.visible = !!kit && !c.survival.dead
    if (!kit || !o.visible) return
    let g = this.shapes.get(kit)
    if (!g) this.shapes.set(kit, (g = outlineOf(kitCells(kit, 0))))
    if (o.geometry !== g) o.geometry = g
    c.camera.getWorldDirection(look)
    const d = dirOf(look.x, look.z)
    pos.set(Math.floor(c.body.x) + 0.5, Math.floor(c.body.y + 0.05), Math.floor(c.body.z) + 0.5)
    // (made for north; east is a quarter turn to the right)
    quat.setFromEuler(euler.set(0, (-d * Math.PI) / 2, 0))
    o.matrix.compose(pos, quat, size)
    o.matrixWorldNeedsUpdate = true
  }

  dispose() {
    this.world.onGear = null
    this.world.onTurretShot = null
    for (const m of [this.heads, this.balloons, this.crates, this.prize]) {
      this.scene.remove(m)
      // (a gun's shape is the hand's too: kept)
      if (m !== this.prize) m.geometry.dispose()
      m.dispose()
    }
    this.scene.remove(this.outline)
    for (const g of this.shapes.values()) g.dispose()
    ;(this.outline.material as THREE.Material).dispose()
    this.material.dispose()
    this.tags.dispose()
  }
}

/** the edges of a kit's cells that lie on its outside (each once), round the feet cell's middle */
const outlineOf = (cells: Int32Array) => {
  const full = new Set<string>()
  for (let i = 0; i < cells.length; i += 4) full.add(`${cells[i]},${cells[i + 1]},${cells[i + 2]}`)
  const at = (x: number, y: number, z: number) => full.has(`${x},${y},${z}`)
  const out: number[] = []
  const done = new Set<string>()
  // an edge along `axis` from the corner (x, y, z): drawn where the four cells round it are not all alike
  // and do not make a flat side
  const edge = (axis: number, x: number, y: number, z: number) => {
    const key = `${axis},${x},${y},${z}`
    if (done.has(key)) return
    done.add(key)
    const c = [0, 1, 2, 3].map(k => {
      const a = k & 1 ? 0 : -1
      const b = k & 2 ? 0 : -1
      return axis === 0 ? at(x, y + a, z + b) : axis === 1 ? at(x + a, y, z + b) : at(x + a, y + b, z)
    })
    const n = c.filter(Boolean).length
    if (n === 0 || n === 4 || (n === 2 && c[0] !== c[3])) return
    out.push(x - 0.5, y, z - 0.5, x - 0.5 + (axis === 0 ? 1 : 0), y + (axis === 1 ? 1 : 0), z - 0.5 + (axis === 2 ? 1 : 0))
  }
  for (let i = 0; i < cells.length; i += 4)
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++) {
        const [x, y, z] = [cells[i], cells[i + 1], cells[i + 2]]
        edge(0, x, y + a, z + b)
        edge(1, x + a, y, z + b)
        edge(2, x + a, y + b, z)
      }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  return g
}
