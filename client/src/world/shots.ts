/**
 * What a gun's shot looks like: a streak from the muzzle to where each bullet ended, a flash at the
 * muzzle and a spark where it hit. One instanced mesh of boxes (one draw call, none when nothing flies),
 * a fixed pool: the oldest goes when more are needed. Warmed with the scene's other programs.
 */
import * as THREE from 'three'
import Packed from '../utils/packed'

const MOST = 40
const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const at = new THREE.Vector3()
const size = new THREE.Vector3()
const way = new THREE.Vector3()
const AHEAD = new THREE.Vector3(0, 0, 1)
/** guns that shoot no bullets: the beam's colour, its end's, its flash's, how thick and how long it stands (s) */
type Beam = { beam: THREE.Color; hit: THREE.Color; flash: THREE.Color; thick: number; life: number; spark: number }
const beam = (a: string, b: string, c: string, thick: number, life: number, spark: number): Beam => ({ beam: new THREE.Color(a), hit: new THREE.Color(b), flash: new THREE.Color(c), thick, life, spark })
const BEAMS: Record<string, Beam> = {
  void_ray: beam('#c98bff', '#e6c8ff', '#e0b8ff', 0.05, 0.14, 0.45),
  mining_laser: beam('#ff5a3c', '#ffd08a', '#ff9a6a', 0.045, 0.12, 0.26),
  antimatter: beam('#39e6ff', '#d8fcff', '#a8f6ff', 0.11, 0.4, 1.5)
}
const FLAMES = [new THREE.Color('#ffd84a'), new THREE.Color('#ff9a2a'), new THREE.Color('#ff5a1c')]
const BRASS = new THREE.Color('#e0a83c')
const GRAVITY = 12
const SHOT = new THREE.Color('#ffe08a')
const HIT = new THREE.Color('#ffc65a')
const FLASH = new THREE.Color('#fff0b0')

type Streak = { x: number; y: number; z: number; dx: number; dy: number; dz: number; len: number; t: number; life: number; thick: number; kind: number; color: THREE.Color }

export default class Shots {
  private readonly mesh: THREE.InstancedMesh
  private readonly packed: Packed
  private readonly list: Streak[] = Array.from({ length: MOST }, () => ({ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, len: 0, t: 1, life: 0, thick: 0, kind: 0, color: SHOT }))
  private next = 0
  private live = 0

  constructor(scene: THREE.Scene) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, fog: false }), MOST)
    mesh.setColorAt(0, SHOT)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.visible = false
    mesh.count = 0
    scene.add(mesh)
    this.mesh = mesh
    this.packed = new Packed(mesh)
  }

  /** drawn once, nothing to see, while loading: the first shot held a slow phone up for two frames */
  warm(on: boolean) {
    this.mesh.count = on ? 1 : 0
    this.mesh.visible = on
    this.packed.send(this.mesh.count)
  }

  private put(x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, life: number, thick: number, kind: number, color: THREE.Color) {
    const i = this.next
    this.next = (i + 1) % MOST
    const s = this.list[i]
    s.x = x
    s.y = y
    s.z = z
    s.dx = dx
    s.dy = dy
    s.dz = dz
    s.len = len
    s.t = 0
    s.life = life
    s.thick = thick
    s.kind = kind
    s.color = color
    this.live = Math.max(this.live, life)
  }

  /** a gun's bullet from (x, y, z) to (tx, ty, tz) (or its beam, its puff of fire); hit: a spark at its end */
  bullet(x: number, y: number, z: number, tx: number, ty: number, tz: number, gun: string, hit: boolean) {
    way.set(tx - x, ty - y, tz - z)
    const len = way.length()
    if (len < 0.2) return
    way.multiplyScalar(1 / len)
    if (gun === 'flamethrower') {
      // (a ball of fire that flies out and grows)
      this.put(x, y, z, way.x, way.y, way.z, len, 0.45, 0.6, 4, FLAMES[this.next % 3])
      this.put(x, y, z, way.x, way.y, way.z, len * 0.55, 0.32, 0.4, 4, FLAMES[this.next % 3])
      return
    }
    const b = BEAMS[gun]
    if (b) this.put(x, y, z, way.x, way.y, way.z, len, b.life, b.thick, 1, b.beam)
    else this.put(x, y, z, way.x, way.y, way.z, len, Math.min(0.12, 0.05 + len / 500), 0.022, 0, SHOT)
    if (hit) this.put(tx, ty, tz, 0, 0, 1, 0, b ? b.life : 0.12, b ? b.spark : 0.14, 2, b ? b.hit : HIT)
  }

  /** the flash at the muzzle */
  flash(x: number, y: number, z: number, gun: string, big: boolean) {
    if (gun === 'flamethrower') return
    this.put(x, y, z, 0, 0, 1, 0, 0.05, big ? 0.16 : 0.1, 2, BEAMS[gun]?.flash ?? FLASH)
  }

  /** an empty case out of the own gun, to the side (dx, dz) and down (looks only) */
  shell(x: number, y: number, z: number, dx: number, dz: number) {
    this.put(x, y, z, dx * 1.7, 1.6 + (this.next % 3) * 0.3, dz * 1.7, 0, 0.55, 0.028, 3, BRASS)
  }

  update(dt: number) {
    if (this.live <= 0) {
      this.mesh.visible = false
      return
    }
    this.live -= dt
    let n = 0
    for (let i = 0; i < MOST; i++) {
      const s = this.list[i]
      const k = s.t / s.life
      if (s.life <= 0 || k >= 1) continue
      s.t += dt
      way.set(s.dx, s.dy, s.dz)
      if (s.kind === 2) {
        // a spark: it opens and is gone
        at.set(s.x, s.y, s.z)
        q.setFromAxisAngle(AHEAD, i)
        size.setScalar(s.thick * (1 - k * 0.6))
      } else if (s.kind === 3) {
        // a case: thrown out, turning, falling
        at.set(s.x + s.dx * s.t, s.y + s.dy * s.t - (GRAVITY / 2) * s.t * s.t, s.z + s.dz * s.t)
        q.setFromAxisAngle(AHEAD, s.t * 22 + i)
        size.set(s.thick, s.thick, s.thick * 2.4)
      } else if (s.kind === 4) {
        at.set(s.x + s.dx * s.len * k, s.y + s.dy * s.len * k + k * k * 0.5, s.z + s.dz * s.len * k)
        q.setFromAxisAngle(AHEAD, i + s.t * 6)
        size.setScalar(s.thick * (0.3 + k) * (k > 0.7 ? (1 - k) / 0.3 : 1))
      } else {
        q.setFromUnitVectors(AHEAD, way)
        // a bullet's streak runs on towards its end; a ray stands whole and thins out
        const from = s.kind === 1 ? 0 : s.len * k * 0.7
        const len = s.len - from
        at.set(s.x + s.dx * (from + len / 2), s.y + s.dy * (from + len / 2), s.z + s.dz * (from + len / 2))
        const w = s.kind === 1 ? s.thick * (1 - k) : s.thick
        size.set(w, w, len)
      }
      m.compose(at, q, size)
      this.mesh.setMatrixAt(n, m)
      this.mesh.setColorAt(n++, s.color)
    }
    this.mesh.count = n
    this.mesh.visible = n > 0
    // (only those in the air go to the graphics chip)
    this.packed.send(n)
  }
}
