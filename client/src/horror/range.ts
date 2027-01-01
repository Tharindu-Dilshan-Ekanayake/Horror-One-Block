/**
 * The lobby's shooting range (its booth and rows: server/src/sim/lobby.ts RANGE): any gun for half a minute
 * at targets worth 50, 100 and 200, seen through the player's own eyes. All of it is on this device, so it
 * plays without a server; the score turns into a few crystals (wallet.ts).
 *
 * Drawn in two draw calls: the sign with the rails, and the targets (their corners moved each frame while a
 * round runs). Nothing is allocated per frame; the page is written only when a number changed.
 */
import * as THREE from 'three'
import type { GunData } from '../../../server/src/sim/content/data/guns.ts'
import { LOBBY_FEET, RANGE, RANGE_ROWS } from '../../../server/src/sim/lobby.ts'
import type Audio from '../audio'
import type Control from '../control'
import { bigText } from '../event/art'
import { isMobile, setText } from '../utils'
import type GameWorld from '../world'
import { button, el, own } from './menu'

/** the guns one may try, and seconds of a round */
export const RANGE_GUNS = ['pistol', 'smg', 'shotgun', 'rifle', 'sniper', 'void_ray', 'gold_minigun', 'antimatter']
const ROUND = 30
const READY = 3
/** a finger is less sure than a mouse: this much more than the board counts as hit (blocks) */
const WIDER = isMobile ? 0.3 : 0.08

// ---- the picture: the sign on top, a face for each row, a plain colour for rails and sticks
const W = 512
type Spot = [number, number, number, number]
const SIGN: Spot = [0, 0, W, 104]
const FACE = (k: number): Spot => [k * 168, 112, 160, 160]
const WOOD: Spot = [0, 290, 32, 32]
const RINGS = ['#3f8fe0', '#ff9f2e', '#e23a3a']

const paint = (g: CanvasRenderingContext2D) => {
  g.fillStyle = '#1b0f0a'
  g.fillRect(...SIGN)
  g.fillStyle = '#a3271e'
  g.fillRect(7, 7, W - 14, 90)
  bigText(g, 'SHOOTING RANGE', W / 2, 54, W * 0.88, 62, '#fff6e0', '#1b0f0a')
  RANGE_ROWS.forEach((r, k) => {
    const [x, y, s] = FACE(k)
    g.fillStyle = '#1b0f0a'
    g.fillRect(x, y, s, s)
    g.fillStyle = '#efe6d2'
    g.fillRect(x + 6, y + 6, s - 12, s - 12)
    const mid = [x + s / 2, y + s / 2] as const
    for (const [part, css] of [[0.44, RINGS[k]], [0.33, '#efe6d2'], [0.22, RINGS[k]]] as const) {
      g.fillStyle = css
      g.beginPath()
      g.arc(mid[0], mid[1], s * part, 0, 7)
      g.fill()
    }
    bigText(g, String(r.worth), mid[0], mid[1], s * 0.7, s * 0.36, '#ffffff', '#1b0f0a')
  })
  g.fillStyle = '#7a5230'
  g.fillRect(...WOOD)
}

/** a target: on row `row`, where it is on its rail, how fast it runs along it, how far up it stands (0..1) */
type Target = { row: number; x: number; from: number; speed: number; up: number; want: number; next: number }
const HALF = [1.05, 0.95, 1]
const REACH = [7, 9, 11]
const target = (row: number, from: number, speed: number): Target => ({ row, x: from, from, speed, up: 1, want: 1, next: 0 })
const TARGETS = [target(0, -6, 0), target(0, -2, 0), target(0, 2, 0), target(0, 6, 0), target(1, -6, 1.8), target(1, 0, 1.8), target(1, 6, 1.8), target(2, -5, 2.8), target(2, 5, -2.8)]
/** a stick under the board */
const STICK = 0.45

export default class Range {
  /** a round is on */
  firing = false
  private left = 0
  private score = 0
  /** what the shot in the air has hit so far */
  private sum = 0
  private far = false
  private markTill = 0
  private saved: Control['inventory']['slots'] = []
  private savedSel = 0
  private wasLocked = false

  private canvas = document.createElement('canvas')
  private texture: THREE.CanvasTexture
  private material: THREE.MeshBasicMaterial
  private still: THREE.Mesh
  private boards: THREE.Mesh
  private corners: THREE.BufferAttribute

  // ---- on the page
  private root = el('div', 'hz-hud lb-range hidden')
  private points = el('b')
  private clock = el('span')
  private ready = el('div', 'rg-ready')
  private mark = el('div', 'hz-hit')
  private num = el('b', 'hz-dmg')
  private ammo = el('button', 'hz-ammo')
  private gun = el('b')
  private count = el('span')
  private fill = el('i')
  private shown = { score: -1, time: -1, rounds: -1, bar: -1 }

  constructor(
    private on: { scene: THREE.Scene; world: GameWorld; control: Control; audio: Audio; /** the round is over (cut: left before its end) */ done(score: number, cut: boolean): void }
  ) {
    this.canvas.width = W
    this.canvas.height = W
    const g = this.canvas.getContext('2d')!
    paint(g)
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.flipY = false
    // (as the lobby's boards: the same program)
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, fog: true })
    void document.fonts?.load(`100px 'Pixelify Sans'`).then(() => {
      if (!this.boards.parent) return
      paint(g)
      this.texture.needsUpdate = true
    }, () => {})

    // the sign over the booth's back, and a rail for each row (all face north, to the player)
    const still = this.quads(1 + RANGE_ROWS.length)
    const c = RANGE.x + 0.5
    this.quad(still, 0, c, LOBBY_FEET + 4, 22.96, 4.2, 1.72, SIGN)
    RANGE_ROWS.forEach((r, k) => this.quad(still, 1 + k, c, r.y - 0.12, r.z + 0.03, REACH[k] + 1.6, 0.18, WOOD))
    this.still = new THREE.Mesh(still, this.material)
    this.still.matrixAutoUpdate = false
    const boards = this.quads(TARGETS.length * 2)
    TARGETS.forEach((t, i) => {
      this.quad(boards, i * 2, 0, 0, 0, 0, 0, FACE(t.row))
      this.quad(boards, i * 2 + 1, 0, 0, 0, 0, 0, WOOD)
    })
    this.corners = boards.getAttribute('position') as THREE.BufferAttribute
    this.corners.setUsage(THREE.DynamicDrawUsage)
    this.boards = new THREE.Mesh(boards, this.material)
    this.boards.matrixAutoUpdate = false
    // (they never leave this place; the box of corners moved each frame is not measured again)
    boards.boundingSphere = new THREE.Sphere(new THREE.Vector3(c, LOBBY_FEET + 5, 51), 20)
    this.rest()
    on.scene.add(this.still, this.boards)

    const top = el('div', 'rg-top')
    top.append(this.points, this.clock)
    this.mark.innerHTML = '<i></i><i></i><i></i><i></i>'
    const bar = el('div')
    bar.append(this.fill)
    this.ammo.type = 'button'
    this.ammo.setAttribute('aria-label', 'Reload')
    this.ammo.append(this.gun, this.count, bar)
    this.ammo.addEventListener('pointerdown', e => {
      e.preventDefault()
      e.stopPropagation()
      on.control.gun.reload()
    })
    const stop = button(isMobile ? 'EXIT' : 'EXIT (E)', 'rg-stop', () => this.end(true))
    own(stop)
    this.root.append(top, this.ready, this.mark, this.num, this.ammo, stop)
    document.body.append(this.root)
  }

  // ------------------------------------------------------------ quads that face north

  private quads(n: number) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 12), 3))
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 8), 2))
    const index = new Uint16Array(n * 6)
    for (let i = 0; i < n; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6)
    g.setIndex(new THREE.BufferAttribute(index, 1))
    return g
  }
  /** quad i: its middle and foot, half its width, its height; its place in the picture */
  private quad(g: THREE.BufferGeometry, i: number, x: number, y: number, z: number, half: number, h: number, [u, v, w, d]: Spot) {
    this.place(g.getAttribute('position').array as Float32Array, i, x, y, z, half, h)
    ;(g.getAttribute('uv').array as Float32Array).set([u + 0.5, v + d - 0.5, u + w - 0.5, v + d - 0.5, u + w - 0.5, v + 0.5, u + 0.5, v + 0.5].map(n => n / W), i * 8)
  }
  private place(a: Float32Array, i: number, x: number, y: number, z: number, half: number, h: number) {
    // (whoever looks south has east on their left)
    const o = i * 12
    a[o] = a[o + 9] = x + half
    a[o + 3] = a[o + 6] = x - half
    a[o + 1] = a[o + 4] = y
    a[o + 7] = a[o + 10] = y + h
    a[o + 2] = a[o + 5] = a[o + 8] = a[o + 11] = z
  }

  private draw() {
    const a = this.corners.array as Float32Array
    for (let i = 0; i < TARGETS.length; i++) {
      const t = TARGETS[i]
      const r = RANGE_ROWS[t.row]
      const x = RANGE.x + 0.5 + t.x
      this.place(a, i * 2, x, r.y + STICK * t.up, r.z, HALF[t.row], HALF[t.row] * 2 * t.up)
      this.place(a, i * 2 + 1, x, r.y, r.z + 0.02, 0.08, STICK * t.up)
    }
    this.corners.needsUpdate = true
  }
  /** no round: all of them up, standing still */
  private rest() {
    for (const t of TARGETS) {
      t.x = t.from
      t.up = t.want = 1
    }
    this.draw()
  }

  // ------------------------------------------------------------ a round

  begin(gun: GunData) {
    if (this.firing) return
    const { control: c, world } = this.on
    const inv = c.inventory
    this.saved = inv.slots.slice(0, 2)
    this.savedSel = inv.selected
    inv.slots[0] = { id: gun.id, count: 1 }
    inv.slots[1] = { id: 'ammo', count: 999 }
    inv.selected = 0
    inv.changed()
    c.releaseKeys()
    c.strolling = false
    c.teleport(RANGE.x + 0.5, LOBBY_FEET, RANGE.fence - 0.9)
    c.face(Math.PI)
    this.firing = true
    this.wasLocked = false
    this.left = ROUND + READY
    this.score = 0
    this.sum = 0
    this.shown.score = this.shown.time = this.shown.rounds = this.shown.bar = -1
    for (const t of TARGETS) {
      t.want = 0
      t.next = READY + Math.random() * 1.2
    }
    this.gun.textContent = gun.name
    world.gallery = this
    this.root.classList.remove('hidden')
    document.body.classList.add('in-range')
    document.addEventListener('keydown', this.key)
    if (!isMobile) {
      document.addEventListener('pointerlockchange', this.lock)
      c.control.lock()
    }
  }

  /** cut: left before its end */
  end(cut: boolean) {
    if (!this.firing) return
    this.firing = false
    const { control: c, world } = this.on
    world.gallery = null
    document.removeEventListener('keydown', this.key)
    document.removeEventListener('pointerlockchange', this.lock)
    c.gun.release()
    c.cancelUse()
    c.releaseKeys()
    const inv = c.inventory
    inv.slots[0] = this.saved[0] ?? null
    inv.slots[1] = this.saved[1] ?? null
    inv.selected = this.savedSel
    inv.changed()
    c.strolling = true
    c.target.valid = false
    this.mark.style.opacity = this.num.style.opacity = ''
    this.markTill = 0
    this.root.classList.add('hidden')
    document.body.classList.remove('in-range')
    this.rest()
    if (!isMobile) c.control.unlock()
    this.on.done(this.score, cut)
  }

  private key = (e: KeyboardEvent) => {
    if (e.repeat) return
    if (e.code === 'KeyR') this.on.control.gun.reload()
    // (the mouse is in the game: a key to leave by, said on the button)
    else if (e.code === 'KeyE') this.end(true)
  }
  /** Esc lets the mouse go: the round is left */
  private lock = () => {
    if (document.pointerLockElement) this.wasLocked = true
    else if (this.wasLocked) this.end(true)
  }

  /** a bullet from (x, y, z) that would go `far`: how far it goes with the targets in its way (world/index.ts fire) */
  hit(x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number) {
    if (dz <= 0.01) return far
    for (let i = 0; i < TARGETS.length; i++) {
      const t = TARGETS[i]
      if (!t.want || t.up < 0.4) continue
      const r = RANGE_ROWS[t.row]
      const d = (r.z - z) / dz
      if (d > far) continue
      const half = HALF[t.row]
      const low = r.y + STICK * t.up
      const hy = y + dy * d
      if (Math.abs(x + dx * d - RANGE.x - 0.5 - t.x) > half + WIDER || hy < low - WIDER || hy > low + half * 2 * t.up + WIDER) continue
      t.want = 0
      t.next = 0.5 + Math.random() * 0.9
      this.sum += r.worth
      this.far ||= t.row === 2
      return d
    }
    return far
  }
  /** the whole shot is out */
  fired() {
    if (!this.sum) return
    this.score += this.sum
    setText(this.num, `+${this.sum}`)
    this.num.classList.toggle('head', this.far)
    this.mark.classList.toggle('head', this.far)
    if (!this.markTill) this.mark.style.opacity = this.num.style.opacity = '1'
    this.markTill = performance.now() + 450
    this.on.audio.playEffect(this.far ? 'crit' : 'thunk')
    this.sum = 0
    this.far = false
  }

  /** each frame of a round */
  update(now: number, dt: number) {
    if (!this.firing) return
    const { control: c, audio } = this.on
    this.left -= dt
    if (this.left <= 0) return this.end(false)
    // (one stays in the booth)
    const b = c.body
    const cx = RANGE.x + 0.5
    if (Math.abs(b.x - cx) > RANGE.half) b.x = cx + Math.sign(b.x - cx) * RANGE.half
    if (b.z < RANGE.z - 1) b.z = RANGE.z - 1

    for (let i = 0; i < TARGETS.length; i++) {
      const t = TARGETS[i]
      if ((t.next -= dt) <= 0) {
        t.want = t.want ? 0 : 1
        t.next = t.want ? 2.6 + t.row + Math.random() * 1.6 : 0.4 + Math.random() * 0.9
        // (the near ones come up somewhere else)
        if (t.want && !t.speed) t.x = t.from + (Math.random() - 0.5) * 1.6
      }
      const step = dt * 9
      t.up += Math.max(-step, Math.min(step, t.want - t.up))
      if (t.speed) {
        t.x += t.speed * dt
        if (Math.abs(t.x) > REACH[t.row] && t.x * t.speed > 0) t.speed = -t.speed
      }
    }
    this.draw()

    // ---- the page
    if (this.markTill && now > this.markTill) {
      this.markTill = 0
      this.mark.style.opacity = this.num.style.opacity = ''
    }
    const s = this.shown
    if (this.score !== s.score) setText(this.points, String((s.score = this.score)))
    const time = Math.ceil(this.left)
    if (time !== s.time) {
      s.time = time
      setText(this.clock, `${Math.min(ROUND, time)} s`)
      const wait = time - ROUND
      if (wait >= 0) setText(this.ready, wait > 0 ? String(wait) : 'FIRE!')
      else if (wait === -1) setText(this.ready, '')
      if (wait > 0 || time <= 3) audio.playEffect('click')
    }
    const rounds = c.gun.rounds
    if (rounds !== s.rounds) setText(this.count, `${(s.rounds = rounds)} / ${c.gun.gun?.mag ?? 0}`)
    const p = c.gun.reloading ? Math.floor(c.gun.progress * 20) : 20
    if (p !== s.bar) {
      s.bar = p
      this.fill.style.transform = `scaleX(${p / 20})`
      this.ammo.classList.toggle('filling', p < 20)
    }
  }

  dispose() {
    this.end(true)
    this.on.scene.remove(this.still, this.boards)
    this.still.geometry.dispose()
    this.boards.geometry.dispose()
    this.material.dispose()
    this.texture.dispose()
    this.canvas.width = this.canvas.height = 0
    this.root.remove()
  }
}
