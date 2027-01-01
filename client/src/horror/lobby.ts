/**
 * The lobby (server/src/sim/lobby.ts: its land and rules): the player seen from behind on a plaza at dusk,
 * the others there with them (server rooms/LobbyRoom.ts), four PLAY pads to gather on and the stalls. It is made
 * on this device and open at once; the lobby room is joined meanwhile, and without a server one can still
 * shop and play alone. Loaded when first needed (ui/index.ts openLobby).
 *
 * Drawn beside the land and the players: three meshes with one texture painted once (the boards again when a
 * pad changes). Nothing is allocated per frame.
 */
import * as THREE from 'three'
import type { Room } from '@colyseus/sdk'
import { ACT_SPRINT, EYE_HEIGHT } from '../../../server/src/sim/constants.ts'
import { GUN_BY_ID } from '../../../server/src/sim/content/data/guns.ts'
import { FREE, LOBBY_FEET, LOBBY_SPAWN, LobbyPads, PADS, PAD_BOARD, RANGE, STALLS, padAt, serviceAt } from '../../../server/src/sim/lobby.ts'
import { MobType } from '../../../server/src/sim/mobs.ts'
import type Audio from '../audio'
import { boxity } from '../bloxity'
import { quality } from '../bloxity/quality'
import type Control from '../control'
import { bigText } from '../event/art'
import type { MobSnapshot } from '../mobs'
import type Network from '../network'
import type { PlayerSnapshot } from '../network/remotePlayers'
import type { SoloMap } from '../solo'
import { isMobile } from '../utils'
import type VoxelTerrain from '../voxel'
import { SOLID } from '../../../server/src/sim/blocks.ts'
import type GameWorld from '../world'
import './lobby.css'
import { button, el, own } from './menu'
import Range from './range'
import { iconOf } from './roll'
import Shops, { type Page } from './shops'
import { wallet } from './wallet'

export type LobbyHost = {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  canvas: HTMLElement
  terrain: VoxelTerrain
  world: GameWorld
  control: Control
  network: Network
  audio: Audio
  toast(text: string, ms?: number): void
  /** may the player walk about and be served now (no menu or loading picture over the game)? */
  free(): boolean
  /** the pause menu */
  menu(): void
  options(): void
  /** items for watching videos (videos.ts) */
  videos(): void
  solo(id: string, name: string): void
  /** make a world for a party of n; its whole code once it is there ('' : it did not work) */
  party(n: number): Promise<string>
  join(code: string): boolean
  quick(): void
}

/** the pads as anyone sees them (the room's, or this device's own) */
type PadView = { n: number; size: number; left: number; host: string }
type LobbyView = { players: { forEach(cb: (p: PlayerSnapshot, id: string) => void): void }; pads: ArrayLike<PadView> }

const ME = 'me'
/** the camera: this far behind the shoulder, this much over the eye */
const BACK = 5
const UP = 0.55
const SEND_MS = 100
const RETRY_MS = [4000, 10_000, 30_000, 60_000]
/** a party's host makes the world: its friends wait this long for the code */
const FOLLOW_MS = 40_000
const TAU = Math.PI * 2

// scratch (no allocation per frame)
const look = new THREE.Vector3()
const turn = new THREE.Euler(0, 0, 0, 'YXZ')

// ------------------------------------------------------------ the picture everything here is drawn with

/** places in the picture, in parts of its side: x, y, w, h */
type Spot = [number, number, number, number]
const PAD_SPOT = (k: number): Spot => [(k % 2) * 0.5, Math.floor(k / 2) * 0.3, 0.5, 0.3]
const SIGN_SPOT = (k: number): Spot => [(k % 2) * 0.5, 0.6 + Math.floor(k / 2) * 0.12, 0.5, 0.12]
const FREE_SPOT: Spot = [0, 0.84, 0.5, 0.125]
/** plain colours: chevrons and arrows, the crystal's light and dark sides */
const PLAIN = ['#ffd23f', '#c98bff', '#8a45e0', '#5a22a8']
const plainSpot = (k: number): Spot => [0.52 + k * 0.06, 0.86, 0.04, 0.04]

const paintPad = (g: CanvasRenderingContext2D, W: number, k: number, v: PadView) => {
  const [x, y, w, h] = PAD_SPOT(k).map(n => n * W)
  const css = PADS[k].css
  g.fillStyle = css
  g.fillRect(x, y, w, h)
  g.fillStyle = '#0b0a0e'
  g.fillRect(x + w * 0.025, y + w * 0.025, w * 0.95, h - w * 0.05)
  const mid = x + w / 2
  const leaving = v.size > 0 && v.left <= 3
  bigText(g, 'PLAY', mid, y + h * 0.24, w * 0.8, h * 0.3, css, '#000')
  bigText(g, !v.n ? 'OPEN' : v.size ? `${v.n}/${v.size}` : `${v.n} IN`, mid, y + h * 0.54, w * 0.8, h * 0.24, '#ffffff', '#000')
  bigText(g, !v.n ? 'STEP IN TO HOST' : !v.size ? 'HOST IS PICKING...' : leaving ? `LEAVING IN ${v.left}` : `STEP IN! ${v.left}`, mid, y + h * 0.81, w * 0.86, h * 0.17, leaving ? '#ffd23f' : '#d8d4e0', '#000')
}

const paintStill = (g: CanvasRenderingContext2D, W: number) => {
  STALLS.forEach((s, k) => {
    const [x, y, w, h] = SIGN_SPOT(k).map(n => n * W)
    g.fillStyle = '#1b0f0a'
    g.fillRect(x, y, w, h)
    g.fillStyle = s.css
    g.fillRect(x + h * 0.07, y + h * 0.07, w - h * 0.14, h * 0.86)
    bigText(g, s.name, x + w / 2, y + h * 0.53, w * 0.86, h * 0.66, '#fff6e0', '#1b0f0a')
  })
  const [x, y, w, h] = FREE_SPOT.map(n => n * W)
  g.fillStyle = '#2a1c05'
  g.fillRect(x, y, w, h)
  g.fillStyle = '#ffc53a'
  g.fillRect(x + h * 0.08, y + h * 0.08, w - h * 0.16, h * 0.84)
  bigText(g, 'FREE', x + w / 2, y + h * 0.54, w * 0.8, h * 0.76, '#ffffff', '#5a3605')
  PLAIN.forEach((c, k) => {
    const s = plainSpot(k)
    g.fillStyle = c
    g.fillRect((s[0] - 0.01) * W, (s[1] - 0.01) * W, 0.06 * W, 0.06 * W)
  })
}

/** corners in, a mesh out */
class Shape {
  private pos: number[] = []
  private uv: number[] = []
  private index: number[] = []
  /** a quad: its corners as the one looking at it sees them (bottom-left, bottom-right, top-right, top-left) */
  quad(c: number[], [x, y, w, h]: Spot) {
    const v = this.pos.length / 3
    const e = 1 / 1024
    this.pos.push(...c)
    this.uv.push(x + e, y + h - e, x + w - e, y + h - e, x + w - e, y + e, x + e, y + e)
    this.index.push(v, v + 1, v + 2, v, v + 2, v + 3)
  }
  tri(c: number[], [x, y, w, h]: Spot) {
    const v = this.pos.length / 3
    this.pos.push(...c)
    for (let i = 0; i < 3; i++) this.uv.push(x + w / 2, y + h / 2)
    this.index.push(v, v + 1, v + 2)
  }
  /** a double pyramid, its sides in the plain colours given in turn */
  gem(x: number, y: number, z: number, r: number, up: number, down: number, colours: number[]) {
    for (let k = 0; k < 4; k++) {
      const a = (k * TAU) / 4
      const b = a + TAU / 4
      const ax = x + Math.cos(a) * r
      const az = z + Math.sin(a) * r
      const bx = x + Math.cos(b) * r
      const bz = z + Math.sin(b) * r
      if (up) this.tri([bx, y, bz, ax, y, az, x, y + up, z], plainSpot(colours[k % colours.length]))
      this.tri([ax, y, az, bx, y, bz, x, y - down, z], plainSpot(colours[(k + 1) % colours.length]))
      if (!up) this.tri([bx, y, bz, ax, y, az, x, y, z], plainSpot(colours[0]))
    }
  }
  mesh(material: THREE.Material) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.index)
    return new THREE.Mesh(g, material)
  }
}

/** boards, signs, the way to the pads (still); arrows and the word FREE (up and down); the crystal (turns) */
class Props {
  private canvas = document.createElement('canvas')
  private g = this.canvas.getContext('2d')!
  private texture: THREE.CanvasTexture
  private material: THREE.MeshBasicMaterial
  private still: THREE.Mesh
  private bob: THREE.Mesh
  private free: THREE.Mesh
  private gem: THREE.Mesh
  private group = new THREE.Group()
  /** what each pad's board says now */
  private said: string[] = PADS.map(() => '')
  private view: PadView = { n: 0, size: 0, left: 0, host: '' }

  constructor(private scene: THREE.Scene) {
    this.canvas.width = this.canvas.height = quality.get().name === 'LOW' ? 512 : 1024
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.flipY = false
    // (as the island boards' material: the same program, warm already)
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, fog: true })
    const s = new Shape()
    PADS.forEach((p, k) => {
      const x = p.x + PAD_BOARD.dx
      const z = PAD_BOARD.z + 1.03
      const { y, w, h } = PAD_BOARD
      s.quad([x, y, z, x + w, y, z, x + w, y + h, z, x, y + h, z], PAD_SPOT(k))
    })
    STALLS.forEach((q, k) => {
      const y = LOBBY_FEET + 4
      const z = q.z - 2
      if (q.to > 0) {
        const x = q.x + 3.03
        s.quad([x, y, z + 5, x, y, z, x, y + 1.2, z, x, y + 1.2, z + 5], SIGN_SPOT(k))
      } else {
        const x = q.x - 2.03
        s.quad([x, y, z, x, y, z + 5, x, y + 1.2, z + 5, x, y + 1.2, z], SIGN_SPOT(k))
      }
    })
    // chevrons on the floor, from where one comes in to a pad
    const [x0, z0, x1, z1] = [0.5, 12.5, PADS[1].x + 0.5, PADS[1].z + 5]
    const far = Math.hypot(x1 - x0, z1 - z0)
    const fx = (x1 - x0) / far
    const fz = (z1 - z0) / far
    const y = LOBBY_FEET + 0.04
    for (let d = 0; d < far; d += 1.25) {
      for (const side of [-1, 1]) {
        // (out along the way, and to its side)
        const at = (a: number, o: number) => [x0 + fx * (d + a) - fz * o * side, y, z0 + fz * (d + a) + fx * o * side]
        const c = [at(0, 0.42), at(0.35, 0), at(0.7, 0), at(0.35, 0.42)]
        // (seen from above, counter-clockwise)
        s.quad((side < 0 ? c : [c[3], c[2], c[1], c[0]]).flat(), plainSpot(0))
      }
    }
    this.still = s.mesh(this.material)
    const b = new Shape()
    for (const p of PADS) b.gem(p.x + 0.5, LOBBY_FEET + 4.6, p.z + 4.5, 0.34, 0, 0.62, [0])
    this.bob = b.mesh(this.material)
    const f = new Shape()
    const [ax, bx] = [FREE.x - 0.7, FREE.x + 1.7]
    const top = LOBBY_FEET + 3.1
    f.quad([ax, top, FREE.z + 0.52, bx, top, FREE.z + 0.52, bx, top + 0.6, FREE.z + 0.52, ax, top + 0.6, FREE.z + 0.52], FREE_SPOT)
    f.quad([bx, top, FREE.z + 0.48, ax, top, FREE.z + 0.48, ax, top + 0.6, FREE.z + 0.48, bx, top + 0.6, FREE.z + 0.48], FREE_SPOT)
    this.free = f.mesh(this.material)
    const c = new Shape()
    c.gem(0, 0, 0, 0.34, 0.62, 0.62, [1, 2, 3, 2])
    this.gem = c.mesh(this.material)
    this.gem.position.set(FREE.x + 0.5, LOBBY_FEET + 2.2, FREE.z + 0.5)
    this.still.matrixAutoUpdate = false
    this.group.add(this.still, this.bob, this.free, this.gem)
    scene.add(this.group)
    this.paint()
    // (again in the game's own letters, should they come only now)
    void document.fonts?.load(`100px 'Pixelify Sans'`).then(() => this.group.parent && this.paint(), () => {})
  }

  private paint() {
    const W = this.canvas.width
    paintStill(this.g, W)
    this.said.fill('')
    for (let k = 0; k < PADS.length; k++) this.pad(k, this.view)
  }

  /** pad k is as `v` says: its board painted again when that is news */
  pad(k: number, v: PadView) {
    const say = `${v.n} ${v.size} ${v.left}`
    if (say === this.said[k]) return
    this.said[k] = say
    paintPad(this.g, this.canvas.width, k, v)
    this.texture.needsUpdate = true
  }

  update(now: number, gift: boolean) {
    const up = Math.sin(now / 380) * 0.12
    this.bob.position.y = up
    this.free.position.y = up
    this.gem.rotation.y = now / 700
    this.free.visible = this.gem.visible = gift
  }

  dispose() {
    this.scene.remove(this.group)
    for (const m of [this.still, this.bob, this.free, this.gem]) m.geometry.dispose()
    this.material.dispose()
    this.texture.dispose()
    this.canvas.width = this.canvas.height = 0
  }
}

// ------------------------------------------------------------ the swirl between the lobby and a game

/** a purple spiral of pixels that turns and grows until it is all one sees; one picture, one transform */
class Swirl {
  private root = el('div', 'lb-swirl hidden')
  private word = el('b')
  private pic: HTMLCanvasElement | null = null

  constructor() {
    this.root.append(this.word)
    document.body.append(this.root)
  }

  private paint() {
    const N = 96
    const c = document.createElement('canvas')
    c.width = c.height = N
    const g = c.getContext('2d')!
    const img = g.createImageData(N, N)
    const shades = [[24, 10, 40], [62, 26, 110], [104, 52, 178], [158, 104, 226], [214, 178, 250], [255, 246, 255]]
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const dx = (x - N / 2 + 0.5) / (N / 2)
        const dy = (y - N / 2 + 0.5) / (N / 2)
        const r = Math.hypot(dx, dy)
        const arm = Math.cos(4 * Math.atan2(dy, dx) - 7 * Math.log(r + 0.12)) * 0.5 + 0.5
        const lit = Math.max(0, 1 - r * 2.6) * 1.4 + arm ** 1.6 * Math.max(0, 1 - r) * 1.25 + (Math.random() - 0.5) * 0.16
        const s = shades[Math.max(0, Math.min(5, Math.floor(lit * 5)))]
        const i = (y * N + x) * 4
        img.data[i] = s[0]
        img.data[i + 1] = s[1]
        img.data[i + 2] = s[2]
        img.data[i + 3] = r > 1 ? 0 : 255
      }
    g.putImageData(img, 0, 0)
    return c
  }

  /** covers the screen, then runs `then`; stays up until away() */
  run(then: () => void) {
    if (!this.pic) this.root.prepend((this.pic = this.paint()))
    this.word.textContent = ''
    this.root.classList.remove('hidden', 'gone')
    this.root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, fill: 'none' })
    this.pic.animate([{ transform: 'scale(0.05) rotate(0deg)' }, { transform: 'scale(1) rotate(-200deg)', offset: 0.6 }, { transform: 'scale(2.4) rotate(-420deg)' }], { duration: 1300, easing: 'ease-in', fill: 'forwards' })
    setTimeout(then, 1150)
  }
  say(text: string) {
    this.word.textContent = text
  }
  away() {
    if (this.root.classList.contains('hidden')) return
    this.root.classList.add('gone')
    setTimeout(() => this.root.classList.contains('gone') && this.root.classList.add('hidden'), 350)
  }
}

// ------------------------------------------------------------ the lobby

export default class Lobby {
  isOpen = false
  readonly spawn = LOBBY_SPAWN
  readonly shops: Shops
  private props: Props | null = null
  private range: Range | null = null
  private swirl = new Swirl()
  private hud = el('div', 'lb-hud hidden')
  private purse = el('span')
  private tip = el('div', 'lb-tip')
  private room: Room | null = null
  /** counts openings: what an older one asked for is let go */
  private run = 0
  private tries = 0
  /** quick tries made while Boxity's loading screen was up */
  private early = 0
  private retry: ReturnType<typeof setTimeout> | null = null
  /** put out for standing still too long: back in at the next step */
  private asleep = false
  /** the pads when there is no room */
  private own = new LobbyPads()
  private ownViews: PadView[] = PADS.map(() => ({ n: 0, size: 0, left: 0, host: '' }))
  private timer = 0
  /** seconds since the players were last moved, and whether this frame does it (a round at the range) */
  private unseen = 0
  private odd = false
  private padsAt = 0
  private sentAt = 0
  private last = { x: NaN, y: 0, z: 0, ry: 0, rx: 0, f: 0 }
  /** how far back the camera is now */
  private back = BACK
  private zoom = 1
  /** what the place one stands on serves, and whether a panel was opened from the buttons instead */
  private at = ''
  private byHand = false
  /** on the way out: nothing starts twice */
  private going = false
  private resume: SoloMap | null = null
  private follow: ReturnType<typeof setTimeout> | null = null
  /** a finger or the mouse turning the view */
  private drag: number | null = null
  private me: PlayerSnapshot = { x: 0, y: 0, z: 0, ry: 0, rx: 0, displayName: '', equipped: '', proportions: '', act: 0, held: '', off: '', live: true }

  /** today's gun waits */
  private badge = el('em', 'lb-badge', '!')
  /** the lobby a friend's invite named: joined first */
  wanted = ''
  /** FREE ITEMS: only where there are videos */
  private videoBtn: HTMLElement | null = null

  constructor(private on: LobbyHost) {
    this.shops = new Shops({
      audio: on.audio,
      toast: on.toast,
      solo: (id, name) => this.leaveFor(() => on.solo(id, name)),
      join: code => on.join(code),
      quick: () => this.leaveFor(() => on.quick()),
      start: (n, resume) => {
        this.resume = resume
        if (this.room) this.room.send('host', { size: n })
        else this.own.host(ME, n)
      },
      stepOff: () => {
        const k = this.padHere()
        if (k >= 0) on.control.teleport(PADS[k].x + 0.5, LOBBY_FEET, PADS[k].z + 5.4)
      },
      leaveRange: () => this.leaveRange(),
      online: () => !!this.room,
      shoot: gun => {
        const g = GUN_BY_ID.get(gun)
        if (!g || this.going || !this.range) return
        this.shops.close(false)
        this.drag = null
        this.range.begin(g)
      }
    })
    const side = el('div', 'lb-side')
    const pages: [Page | 'gun' | 'videos', string, string][] = [['shop', 'chest', 'SHOP'], ['videos', 'turret', 'VIDEOS'], ['gun', 'pistol', 'FREE GUN'], ['lucky', 'lucky_gun', 'LUCKY'], ['kits', 'iron_pickaxe', 'KITS'], ['trophies', 'golden_helmet', 'TROPHIES'], ['worlds', 'bookshelf', 'WORLDS'], ['range', 'rifle', 'RANGE']]
    for (const [page, icon, name] of pages) {
      const b = button('', 'lb-side-btn', () => {
        if (this.going) return
        if (page === 'gun') return this.shops.freeGun()
        if (page === 'videos') return on.videos()
        // (the range is a place: there at once, its panel opens as one stands in it)
        if (page === 'range' && this.at !== 'range') {
          this.shops.close(false)
          on.control.teleport(RANGE.x + 0.5, LOBBY_FEET, RANGE.z + 0.5)
          on.control.face(Math.PI)
          this.me.ry = 0
          return
        }
        this.byHand = true
        this.shops.page === page ? this.shops.close() : this.shops.open(page)
      })
      const i = el('img')
      i.alt = ''
      i.dataset.icon = icon
      b.append(i, el('span', '', name))
      if (page === 'gun') b.append(this.badge)
      if (page === 'videos') this.videoBtn = b
      side.append(b)
    }
    const gems = el('div', 'lb-purse')
    gems.append(el('i', 'lb-gem'), this.purse)
    const menu = button('OPTIONS', 'lb-menu', () => on.options())
    this.hud.append(side, gems, this.tip, menu)
    own(side)
    own(menu)
    document.body.append(this.hud)
    const show = () => {
      this.purse.textContent = String(wallet.crystals)
      this.badge.classList.toggle('hidden', !wallet.gunReady)
    }
    wallet.onChange(show)
    show()
    boxity.onAvatar.on(() => this.dress(true))
    boxity.onProportions.on(() => this.dress(true))
  }

  // ------------------------------------------------------------ in and out

  open() {
    if (this.isOpen) return
    this.isOpen = true
    this.going = false
    this.run++
    this.tries = 0
    this.early = 0
    this.asleep = false
    this.at = ''
    this.byHand = false
    this.resume = null
    this.back = BACK
    this.me.ry = Math.PI
    const videos = () => this.videoBtn?.classList.toggle('hidden', !boxity.adsAvailable())
    videos()
    void boxity.ready.then(videos)
    this.own = new LobbyPads()
    this.props = new Props(this.on.scene)
    this.range = new Range({
      scene: this.on.scene,
      world: this.on.world,
      control: this.on.control,
      audio: this.on.audio,
      done: (score, cut) => {
        if (!this.isOpen) return
        this.back = 0.4
        this.me.ry = 0
        const paid = score ? wallet.range(score) : 0
        // (left in the middle: out of the booth at once, no panel in the way)
        if (cut) {
          this.leaveRange()
          if (score) this.on.toast(`Score ${score}${paid ? `, +${paid} crystals` : ''}`, 3500)
          return
        }
        this.on.audio.playEffect('lucky')
        this.shops.scored(score, paid)
      }
    })
    this.hud.querySelectorAll('img').forEach(i => (i.src ||= iconOf(i.dataset.icon!)))
    this.hud.classList.remove('hidden')
    this.badge.classList.toggle('hidden', !wallet.gunReady)
    wallet.onNews = (title, text) => {
      this.on.toast(`${title}. ${text}`, 5000)
      this.on.audio.playEffect('lucky')
    }
    document.body.classList.add('in-lobby')
    this.on.control.strolling = true
    this.on.control.target.valid = false
    // whoever keeps the stalls
    const cast = new Map<string, MobSnapshot>()
    STALLS.forEach((s, k) =>
      cast.set(s.id, { type: MobType.townsfolk, x: s.x + 0.5 + s.to * 0.6, y: LOBBY_FEET, z: s.z + 0.5, ry: (s.to * Math.PI) / 2, health: 20, fuse: 0, hurtAt: 0, flags: 0, v: [1, 7, 3, 9][k] })
    )
    cast.set('range', { type: MobType.townsfolk, x: RANGE.x - 3.2, y: LOBBY_FEET, z: RANGE.z - 2.4, ry: Math.PI, health: 20, fuse: 0, hurtAt: 0, flags: 0, v: 5 })
    this.on.world.cast = cast
    this.dress(false)
    const user = boxity.getUser()
    const name = user ? user.displayName || user.username : boxity.guestName()
    this.me.displayName = wallet.best ? `${name}  ☾ ${wallet.best}` : name
    if (!isMobile) {
      document.body.addEventListener('keydown', this.keyDown)
      document.body.addEventListener('keyup', this.keyUp)
      this.on.canvas.addEventListener('pointerdown', this.grab)
      this.on.canvas.addEventListener('wheel', this.wheel, { passive: true })
      window.addEventListener('pointermove', this.pull)
      window.addEventListener('pointerup', this.let)
      window.addEventListener('blur', this.let)
    }
    this.swirl.away()
    void this.connect()
  }

  /** keep: the room stays joined (its host still has a code to pass on); returned */
  close(keep = false): Room | null {
    if (!this.isOpen) return null
    this.isOpen = false
    this.run++
    if (this.retry) clearTimeout(this.retry)
    if (this.follow) clearTimeout(this.follow)
    this.retry = this.follow = null
    const room = this.room
    this.room = null
    if (room) boxity.updateRoom('')
    if (room && !keep) void room.leave()
    this.shops.close(false)
    this.props?.dispose()
    this.props = null
    this.range?.dispose()
    this.range = null
    this.hud.classList.add('hidden')
    document.body.classList.remove('in-lobby')
    const c = this.on.control
    c.strolling = false
    c.releaseKeys()
    this.on.world.cast = null
    this.on.network.remotePlayers.clear()
    document.body.removeEventListener('keydown', this.keyDown)
    document.body.removeEventListener('keyup', this.keyUp)
    this.on.canvas.removeEventListener('pointerdown', this.grab)
    this.on.canvas.removeEventListener('wheel', this.wheel)
    window.removeEventListener('pointermove', this.pull)
    window.removeEventListener('pointerup', this.let)
    window.removeEventListener('blur', this.let)
    this.drag = null
    return keep ? room : null
  }

  /** the swirl, then `go` (which leaves the lobby) */
  private leaveFor(go: () => void) {
    if (this.going) return
    this.going = true
    this.shops.close(false)
    this.on.control.releaseKeys()
    this.on.audio.playEffect('blink')
    const run = this.run
    this.swirl.run(() => {
      if (run !== this.run) return this.swirl.away()
      go()
      // (the loading picture is up under it by now; a party's others still wait for the code)
      if (!this.follow) setTimeout(() => this.swirl.away(), 60)
    })
  }

  // ------------------------------------------------------------ the room

  private async connect() {
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    if (this.room || !this.isOpen) return
    const run = this.run
    try {
      const room = await this.on.network.joinRoom('lobby', { nights: wallet.best }, this.wanted)
      if (run !== this.run) return void room.leave()
      this.wanted = ''
      // (Boxity's Invite, chat and friends' Join are for this lobby now)
      boxity.updateRoom(room.roomId)
      this.tries = 0
      this.last.x = NaN
      // (a panel opened alone may ask for more players now)
      this.room = room
      room.onMessage('go', (m: { n: number; lead: boolean }) => this.go(m.n, m.lead))
      room.onMessage('follow', (m: { code: string }) => {
        if (this.room !== room) return
        if (this.follow) clearTimeout(this.follow)
        this.follow = null
        this.swirl.say('')
        if (!this.on.join(m.code)) this.stranded()
        setTimeout(() => this.swirl.away(), 60)
      })
      room.onLeave(code => {
        if (this.room !== room) return
        this.room = null
        boxity.updateRoom('')
        this.asleep = code === 4310
        this.on.network.remotePlayers.clear()
        if (!this.asleep) this.later()
      })
      room.onError(() => {})
    } catch (e) {
      if (run !== this.run) return
      if (!this.tries) console.warn('[lobby] no server: a lobby of one', e)
      if (boxity.retryJoin(this.early++)) this.retry = setTimeout(() => void this.connect(), 1500)
      else this.later()
    }
  }
  private later() {
    if (!this.isOpen) return
    this.retry = setTimeout(() => void this.connect(), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)])
  }

  /** the pad leaves: alone, as the party's host, or after them */
  private go(n: number, lead: boolean) {
    if (this.going) return
    const resume = this.resume
    this.resume = null
    if (n <= 1) return this.leaveFor(() => this.on.solo(resume?.id ?? '', resume?.name ?? ''))
    if (lead)
      return this.leaveFor(() => {
        const room = this.close(true)
        void this.on.party(n).then(code => {
          if (code) room?.send('code', { code })
          setTimeout(() => void room?.leave(), 1500)
        })
      })
    this.follow = setTimeout(() => this.stranded(), FOLLOW_MS)
    this.leaveFor(() => this.swirl.say('Waiting for the host...'))
  }
  /** the party's world never came */
  private stranded() {
    this.follow = null
    this.going = false
    this.swirl.away()
    this.on.control.teleport(LOBBY_SPAWN.x, LOBBY_SPAWN.y, LOBBY_SPAWN.z)
    this.on.toast('The party could not leave. Try again', 4000)
  }

  private dress(tell: boolean) {
    this.me.equipped = JSON.stringify(boxity.getEquipped() ?? {})
    this.me.proportions = JSON.stringify(boxity.getProportions() ?? {})
    if (tell) this.room?.send('avatar', { equipped: boxity.getEquipped(), proportions: boxity.getProportions() })
  }

  // ------------------------------------------------------------ keys and the mouse (the cursor stays free: the buttons are there)

  private typing(e: Event) {
    const t = e.target as HTMLElement | null
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')
  }
  private keyDown = (e: KeyboardEvent) => {
    if (this.typing(e)) return
    if (e.key === 'Escape') {
      if (this.shops.isOpen) this.shops.close()
      else this.on.menu()
      return
    }
    if (this.on.free() && !this.going) this.on.control.setMovementHandler(e)
  }
  private keyUp = (e: KeyboardEvent) => this.on.control.resetMovementHandler(e)
  private grab = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || this.firing) return
    this.drag = e.pointerId
  }
  private let = () => (this.drag = null)
  private pull = (e: PointerEvent) => {
    if (this.drag !== e.pointerId) return
    const k = 0.0042 * this.on.control.control.pointerSpeed
    const q = this.on.camera.quaternion
    turn.setFromQuaternion(q)
    turn.y -= e.movementX * k
    turn.x = Math.max(-1.25, Math.min(0.8, turn.x - e.movementY * k))
    q.setFromEuler(turn)
  }
  private wheel = (e: WheelEvent) => (this.zoom = Math.max(0.5, Math.min(1.8, this.zoom * (e.deltaY > 0 ? 1.12 : 0.89))))

  // ------------------------------------------------------------ each frame

  /** a round at the shooting range is on: through the player's own eyes, a gun in the hand */
  get firing() {
    return !!this.range?.firing
  }

  /** out of the range's booth, the lobby before one (nothing for who has walked off already) */
  private leaveRange() {
    const c = this.on.control
    if (serviceAt(c.body.x, c.body.z) !== 'range') return
    c.teleport(RANGE.x + 0.5, LOBBY_FEET, RANGE.z - 6.5)
    c.face(0)
    this.me.ry = Math.PI
  }

  private padHere() {
    const b = this.on.control.body
    return padAt(b.x, b.y, b.z)
  }

  /** right after the player moved: the camera behind them, themselves and the others, the pads */
  update(now: number, delta: number) {
    if (!this.isOpen) return
    const { control, camera } = this.on
    const b = control.body
    this.range?.update(now, delta)
    const firing = this.firing
    if (firing && !this.on.free()) this.range!.end(true)
    if (!firing) this.follows(b.x, b.y + EYE_HEIGHT + UP, b.z, delta)

    // the player turns the way they walk
    const me = this.me
    const speed = Math.hypot(b.vx, b.vz)
    if (firing) me.ry = 0
    else if (speed > 0.4) {
      let d = Math.atan2(b.vx, b.vz) - me.ry
      d = Math.atan2(Math.sin(d), Math.cos(d))
      me.ry += d * Math.min(1, delta * 12)
    }
    turn.setFromQuaternion(camera.quaternion)
    me.x = b.x
    me.y = b.y + EYE_HEIGHT
    me.z = b.z
    me.rx = Math.max(-0.5, Math.min(0.5, turn.x + 0.25))
    me.act = control.sprinting ? ACT_SPRINT : 0
    // (at the range the others are behind: every other frame does. And one does not see oneself from within)
    this.unseen += delta
    if (!firing || (this.odd = !this.odd)) {
      if (firing) me.y -= 200
      this.on.network.remotePlayers.update(this.everyone, '', this.unseen)
      if (firing) me.y += 200
      this.unseen = 0
    }

    this.props?.update(now, wallet.daily)
    this.send(now)
    this.timer += delta
    if (this.timer < 0.1) return
    this.checkPlace(this.timer)
    this.timer = 0
  }

  /** the camera behind (x, y, z), nearer where something solid is in the way */
  private follows(x: number, y: number, z: number, delta: number) {
    const cam = this.on.camera
    cam.getWorldDirection(look)
    // (a phone held upright sees little to the sides: from further off)
    const want = BACK * this.zoom * (cam.aspect < 1 ? 1.3 : 1)
    let free = want
    const t = this.on.terrain
    for (let d = 0.3; d <= want + 0.3; d += 0.2) {
      const block = t.getBlock(Math.floor(x - look.x * d), Math.floor(y - look.y * d), Math.floor(z - look.z * d))
      if (!SOLID[block]) continue
      free = Math.max(0.4, d - 0.45)
      break
    }
    // (in at once, out again gently)
    this.back = free < this.back ? free : this.back + (free - this.back) * Math.min(1, delta * 5)
    cam.position.set(x - look.x * this.back, y - look.y * this.back, z - look.z * this.back)
    // (getWorldDirection placed it at the eye: who is in view is asked of where it is now)
    cam.updateMatrixWorld()
  }

  private eachOther = (p: PlayerSnapshot, id: string) => {
    if (id !== this.room?.sessionId) this.drawOne!(p, id)
  }
  private drawOne: ((p: PlayerSnapshot, id: string) => void) | null = null
  /** oneself, then the room's others */
  private everyone = {
    forEach: (cb: (p: PlayerSnapshot, id: string) => void) => {
      cb(this.me, ME)
      this.drawOne = cb
      this.view?.players?.forEach(this.eachOther)
    }
  }
  private get view() {
    return this.room?.state as unknown as LobbyView | undefined
  }

  private send(now: number) {
    if (now - this.sentAt < SEND_MS) return
    const { me, last } = this
    const moved = !(Math.abs(me.x - last.x) < 0.01 && Math.abs(me.y - last.y) < 0.01 && Math.abs(me.z - last.z) < 0.01)
    if (moved && this.asleep) {
      this.asleep = false
      void this.connect()
    }
    if (!this.room || (!moved && Math.abs(me.ry - last.ry) < 0.02 && me.act === last.f)) return
    this.sentAt = now
    last.x = me.x
    last.y = me.y
    last.z = me.z
    last.ry = me.ry
    last.rx = me.rx ?? 0
    last.f = me.act ?? 0
    this.room.send('move', last)
  }

  /** ten times a second: the pads, and what is served where the player stands */
  private checkPlace(dt: number) {
    const k = this.padHere()
    const free = this.on.free() && !this.going
    let pads: ArrayLike<PadView> | undefined = this.view?.pads
    let id = this.room?.sessionId ?? ''
    if (!pads || pads.length < PADS.length) {
      this.own.place(ME, free ? k : -1)
      this.own.tick(dt, () => this.go(1, true))
      this.own.pads.forEach((p, i) => {
        const v = this.ownViews[i]
        v.n = p.who.length
        v.size = p.size
        v.left = p.size ? Math.max(1, Math.ceil(p.left)) : 0
        v.host = p.who[0] ?? ''
      })
      pads = this.ownViews
      id = ME
    }
    for (let i = 0; i < PADS.length; i++) this.props?.pad(i, pads[i])
    const pad = k >= 0 ? pads[k] : null
    if (pad && pad.size && pad.left <= 3 && pad.left !== this.padsAt) this.on.audio.playEffect('click')
    this.padsAt = pad?.size ? pad.left : 0

    if (!free || this.firing) return
    // the pad's host says for how many it is
    if (pad && pad.host === id && !pad.size) {
      this.shops.open('play')
      this.byHand = false
    } else if (this.shops.page === 'play') this.shops.close(false)
    // a stall serves whoever stands before it, until they walk off
    const b = this.on.control.body
    const at = k >= 0 ? '' : serviceAt(b.x, b.z)
    if (at !== this.at) {
      this.at = at
      if (at === 'free') this.shops.gift()
      else if (at) {
        this.byHand = false
        this.shops.open(at)
      } else if (!this.byHand && this.shops.page !== 'play') this.shops.close()
    }
    if (!this.shops.isOpen) this.byHand = false
    const tip = pad ? (pad.size ? (pad.left <= 3 ? `Leaving in ${pad.left}` : `Waiting for ${pad.size - pad.n} more... ${pad.left}`) : pad.host === id ? '' : 'The host is picking...') : this.shops.isOpen ? '' : 'Step on a PLAY pad'
    if (tip !== this.tip.textContent) this.tip.textContent = tip
  }
}
