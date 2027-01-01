/**
 * The screen between choosing a world and playing in it. Before it, the player stood in an empty sky
 * while the land came in round them chunk by chunk; now this covers the wait until the whole land in view
 * is drawn with everything built on it (the user, 2026-12-24: in with the map loaded, no
 * waiting there while it comes; VoxelTerrain.workLeft), then fades out. The room is not waited for (the user,
 * 2026-12-28): the player is on their own island as this device kept it, and the room comes in under them. Only
 * who has played before, on a device that has not kept their island yet, waits for the room (waitRoom), ROOM_MS at
 * most. A slow device (WHOLE_MS) lets them in with the land round them drawn.
 *
 * The boot screen's look (index.html __scene, its rules in the page's style): a sunny day and an island in the
 * sea whose villa builds up as the land comes in, the game's name (or the map's) over it, the bar and a tip under
 * it. After the boot screen it goes on where that one was. It also covers a long jump (a respawn far away, an
 * Ember Gate, another island) when the land there is not drawn yet. Meanwhile the player waits on
 * their block (Control.held) and region uploads are not held back (VoxelTerrain.loading).
 */
import { bootShown } from '../boot'
import { wantsIsles } from './rooms'
import type Control from '../control'
import type VoxelTerrain from '../voxel'

/** the chunks drawn round the player before the screen goes: out to this many (or the view distance) */
const NEAR = 3
/** a room waited for (waitRoom) and not in after this long (ms): onto the bare island, the room comes in under the player */
const ROOM_MS = 8000
/** the whole land not in after this long (ms): in with the land round the player (NEAR) */
const WHOLE_MS = 10000
/** the bar's part for the land while the room is still being joined */
const LAND_PART = 0.6
/**
 * a long jump brings the screen up only when the land right round where it lands (out to this many
 * chunks) is not drawn: a jump within the land in view never flashes it (its edge comes in as on a walk)
 */
const JUMP_NEAR = 1.5
/** frames drawn with that land in before the screen fades (its buffers go up on the first) */
const SETTLE_FRAMES = 2
/** at most this long (ms) once the world is in: land that never comes still lets the player in (the pause menu works) */
const MAX_MS = 15000
/** up this long (ms) and the world never came (a failed start): away */
const NEVER_MS = 30000
/** the game's name: the islands made here before a room is in go by it (ui/index.ts openLocalIsles) */
const HORROR = !wantsIsles()
export const GAME_TITLE = HORROR ? 'One Block Horror' : 'Build Your Pixel Island'
/**
 * The browser draws the page's own layers with shaders it makes at the first layer of each kind: one being
 * stretched, one sliding, one sliding as it fades, writing that does. Each held the picture up for 20 to 50 ms
 * in the first fight (a bar, a note, a damage number). So one of each, tiny or too faint to see, moves on this
 * screen the first time it is up (style.css .es-warm).
 */
let layerKit: HTMLElement | null = null
let layersWarm = false
const dropLayers = () => {
  layerKit?.remove()
  layerKit = null
}
/** the fade out (ms; style.css .enter-screen) */
const FADE_MS = 350

const HORROR_TIPS = [
  'Tip: your block never runs out. Break it and the next one is there',
  'Tip: light every edge before night: they climb where it is dark',
  'Tip: a fence along the edge and nobody can drag you over it',
  'Tip: dragged by the leg? Hit it or shoot it until it lets go',
  'Tip: thrown over the edge? Jump at once to catch it again',
  'Tip: a friend is dragged away? Hit what holds them, your blows count most',
  'Tip: it stands still while you look at it. Do not look away',
  'Tip: every fifth night the moon is red. Light does not help then',
  'Tip: a frost moon bites: stay by a torch',
  'Tip: not every chest is a chest',
  'Tip: feed two animals of a kind and there will be a third',
  'Tip: shears for wool, a bucket for milk, and hens lay by themselves',
  'Tip: bones for a wolf, fish for a cat: they stay with you',
  'Tip: a bridge of 20 blocks reaches the meadow and its animals',
  'Tip: a bed takes you through the night, if nothing is near'
]
const TIPS = HORROR ? HORROR_TIPS : [
  'Tip: your island is yours alone: nobody else can break what you build',
  'Tip: your island comes with you: it is there again in whichever map you join',
  'Tip: Event Island takes you to the New Year event, My Island brings you back',
  'Tip: the first tab of the inventory has the new modern blocks: LED panels, marble, glass and more',
  'Tip: the inventory has every block in the game',
  'Tip: double-tap Jump to fly',
  'Tip: sneak at an edge and you will not fall off',
  'Tip: levers, buttons and pressure plates power doors, lamps and pistons',
  'Tip: day and night take 10 minutes each: at night your lamps and lights shine',
  'Tip: the Boat button puts you in your own boat: row over to a friend',
  'Tip: Visit lists everyone here: tap a name and you are on their island',
  'Tip: the name over each dock says whose island it is',
  'Tip: your island saves by itself: just build',
  'Tip: Invite Friends in the pause menu brings your friends into your server',
  'Tip: castle stone, towers and gates: a fort is a great first build'
]

export default class EnterScreen {
  constructor(terrain: VoxelTerrain, control: Control) {
    this.terrain = terrain
    this.control = control
    const el = document.createElement('div')
    el.className = 'enter-screen hidden'
    el.setAttribute('aria-live', 'polite')
    el.innerHTML =
      '<div class="es-title"></div>' +
      '<div class="es-bar scene-bar"><div></div></div>' +
      '<div class="es-info"><span class="es-step"></span><span class="es-pct"></span></div>' +
      '<div class="es-tip"></div>'
    const scene = (window as unknown as { __scene?: () => HTMLElement }).__scene?.()
    if (scene) el.prepend(scene)
    document.body.appendChild(el)
    this.el = el
    this.titleEl = el.querySelector('.es-title') as HTMLElement
    this.barEl = el.querySelector('.es-bar > div') as HTMLElement
    this.stepEl = el.querySelector('.es-step') as HTMLElement
    this.pctEl = el.querySelector('.es-pct') as HTMLElement
    this.tipEl = el.querySelector('.es-tip') as HTMLElement
  }

  private terrain: VoxelTerrain
  private control: Control
  private el: HTMLElement
  private titleEl: HTMLElement
  private barEl: HTMLElement
  private stepEl: HTMLElement
  private pctEl: HTMLElement
  private tipEl: HTMLElement
  /** up (fading out included) */
  open = false
  private fading = false
  /** nothing of the world is seen */
  get covers() {
    return this.open && !this.fading
  }
  /** the world is in and the player placed (until then nothing round them counts: start) */
  private started = false
  private shownAt = 0
  private openAt = 0
  /** the bar's shown part (0..1): eases to the real one, never back */
  private shown = 0
  private pctShown = -1
  private stepShown = ''
  private readyFrames = 0
  private goneTimer: ReturnType<typeof setTimeout> | 0 = 0
  /** called as it starts to fade (the player can move) */
  onDone: (() => void) | null = null
  /** also waited for before it goes (main.ts: the shaders compiled, a program a task) */
  waitFor: (() => boolean) | null = null
  /** a room waited for: is it in? (ui/index.ts enter; null: none, or no longer waited for) */
  waitRoom: (() => boolean) | null = null
  /** how joining goes, for the bar's line */
  roomStep = ''
  /** a world entered (all its land waited for), not a long jump in one */
  private whole = false
  /** the room is in: the bar goes on from `base`, `most` the most there was to do */
  private roomIn = false
  private base = 0
  private most = 0

  private near() {
    return Math.min(NEAR, this.terrain.radius)
  }

  /** the land round (x, z) is drawn as far out as this screen would wait for (a jump there shows land at once) */
  landIn(x: number, z: number) {
    const s = this.terrain.landAround(x, z, this.near())
    return s.near >= s.nearAll
  }
  /** the land there, made while the player is still here (ui/index.ts goTo) */
  prepare(x: number, z: number) {
    this.terrain.prepare({ x, z, r: this.near() })
  }

  /**
   * Up at once, the bar empty (title: the world's name): as a world is chosen, before the heavy part of
   * starting it (so the screen shows at the tap, not after it). Already up: the same tip stays.
   */
  show(title: string) {
    if (this.goneTimer) clearTimeout(this.goneTimer)
    this.goneTimer = 0
    const again = this.open && !this.fading
    this.open = true
    this.fading = false
    this.started = false
    this.whole = true
    this.waitRoom = null
    this.roomStep = ''
    this.roomIn = false
    this.most = 0
    this.shownAt = performance.now()
    // (from the boot screen, or a room entered afresh after the islands made here: the bar goes on)
    const boot = bootShown()
    if (!again) this.shown = boot?.part ?? 0
    this.base = this.shown
    this.pctShown = -1
    this.stepShown = ''
    this.readyFrames = 0
    // (the game's own name is drawn in the picture)
    const named = !!title && title !== GAME_TITLE
    this.titleEl.textContent = named ? title : ''
    this.titleEl.classList.toggle('hidden', !named)
    this.el.classList.toggle('named', named)
    if (!again) this.tipEl.textContent = boot?.tip || TIPS[Math.floor(Math.random() * TIPS.length)]
    this.warmLayers()
    this.paint(this.shown, HORROR ? 'Loading the island...' : 'Shaping the land')
    this.el.classList.remove('hidden', 'gone')
    this.control.held = true
    this.terrain.loading = true
  }

  private warmLayers() {
    if (layersWarm) return
    layersWarm = true
    const kit = (layerKit = document.createElement('div'))
    kit.className = 'es-warm'
    kit.setAttribute('aria-hidden', 'true')
    kit.innerHTML = '<i><b></b></i><i></i><i></i><i></i>'
    this.el.appendChild(kit)
  }

  /** a step of its own on the bar's line while the world is not started yet (its copy got from the account) */
  step(text: string) {
    if (this.open && !this.started && !this.fading) this.paint(this.shown, text)
  }

  /** the world is in and the player placed: from now the land round them counts */
  start() {
    if (!this.open || this.fading) return
    this.started = true
    this.openAt = performance.now()
    this.readyFrames = 0
  }

  /** a long jump to (x, z): up only if the land right there is not drawn yet */
  showIfNeeded(x: number, z: number) {
    if (this.open) return
    const s = this.terrain.landAround(x, z, Math.min(JUMP_NEAR, this.near()))
    if (s.near >= s.nearAll) return
    this.show('')
    this.whole = false
    this.start()
  }

  /** the part of the whole land in (0..1; what there is to do is counted as it turns up), the room's builds too once it is joined */
  private wholePart(left: number) {
    const inRoom = !this.waitRoom || this.waitRoom()
    if (inRoom && !this.roomIn) {
      this.roomIn = true
      this.most = 0
      this.base = this.shown
    }
    this.most = Math.max(this.most, left)
    const done = this.most ? 1 - left / this.most : 1
    return inRoom ? this.base + (1 - this.base) * done : LAND_PART * done
  }

  /** each frame, after the render: the bar, and away once the land is drawn */
  update() {
    if (!this.open || this.fading) return
    if (!this.started) {
      if (performance.now() - this.shownAt > NEVER_MS) this.hide()
      return
    }
    const b = this.control.body
    const s = this.terrain.landAround(b.x, b.z, this.near())
    // drawing is most of the wait (made: the chunks the near ones are meshed from)
    const left = this.whole ? this.terrain.workLeft() : 0
    const real = this.whole ? this.wholePart(left) : s.nearAll ? 0.35 * (s.made / s.madeAll) + 0.65 * (s.near / s.nearAll) : 1
    const waited = performance.now() - this.openAt
    const all = !this.whole || waited > WHOLE_MS || (this.roomIn ? left === 0 : waited > ROOM_MS)
    this.shown = Math.max(this.shown, this.shown + (real - this.shown) * 0.3)
    // in, and the player on their block (a paused single player world settles when it goes on)
    const ready = all && s.near >= s.nearAll && (!this.control.landWait || this.control.paused) && (!this.waitFor || this.waitFor())
    this.readyFrames = ready ? this.readyFrames + 1 : 0
    if (this.readyFrames > SETTLE_FRAMES || waited > MAX_MS) {
      this.finish()
      return
    }
    this.paint(this.shown, !this.whole ? 'Building around you' : HORROR ? 'Loading the island...' : !this.roomIn ? (left ? 'Shaping the land' : this.roomStep || 'Joining the map...') : 'Getting your island ready')
  }

  /** the bar, percent and step (the page only when they change) */
  private paint(part: number, step: string) {
    const pct = Math.floor(part * 100)
    if (pct !== this.pctShown) {
      this.pctShown = pct
      this.barEl.style.width = `${pct}%`
      this.el.style.setProperty('--p', `${Math.max(4, pct)}%`)
      this.pctEl.textContent = `${pct}%`
      if (layerKit) layerKit.lastElementChild!.textContent = `${pct}`
    }
    if (step !== this.stepShown) {
      this.stepShown = step
      this.stepEl.textContent = step
    }
  }

  /** the land is in: full bar, the player goes free, the screen fades */
  private finish() {
    this.fading = true
    this.paint(1, 'Ready!')
    performance.clearMarks('mb:shown')
    performance.mark('mb:shown')
    this.control.held = false
    this.terrain.loading = false
    this.el.classList.add('gone')
    this.goneTimer = setTimeout(() => {
      this.goneTimer = 0
      dropLayers()
      this.open = this.fading = false
      this.el.classList.add('hidden')
    }, FADE_MS)
    this.onDone?.()
  }

  /** away at once (the room was left) */
  hide() {
    if (this.goneTimer) clearTimeout(this.goneTimer)
    this.goneTimer = 0
    if (this.open) {
      this.control.held = false
      this.terrain.loading = false
    }
    this.open = this.fading = false
    this.el.classList.add('hidden', 'gone')
    dropLayers()
  }
}
