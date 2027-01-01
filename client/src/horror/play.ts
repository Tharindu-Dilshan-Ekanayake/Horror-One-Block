/**
 * What is on the screen in a One Block horror world (loaded while the title menu is up): the phase and how far
 * it is, the time to nightfall or sunrise, the first things to do, whose block is whose, what to do in a
 * monster's hands, a friend being dragged away, sleep; and how afraid the music is. The furnace and the
 * trader too (screens.ts).
 *
 * Everything here looks four times a second (tick) and writes to the page only what changed; each frame only
 * the skyline goes with the camera. No objects are made while playing.
 */
import * as THREE from 'three'
import type Audio from '../audio'
import type Control from '../control'
import type Network from '../network'
import type { FurnaceView } from '../network'
import type GameWorld from '../world'
import type { InvOp } from '../inventory'
import NameTags from '../network/nameTags'
import { getItem } from '../items'
import { isMobile, setText } from '../utils'
import { watchScreensNow } from '../ui/layout'
import { stageInfo, type IslandView, type IsleNews } from '../../../server/src/sim/oneblock.ts'
import { fastTime, moonOf, type FastTime, type Moon } from '../../../server/src/sim/skyclock.ts'
import { FLAG_BABY, FLAG_SHEARED, FLAG_SITTING, FLAG_TAMED, MOB_DEFS, MobType } from '../../../server/src/sim/mobs.ts'
import { FurnaceScreen, TradeScreen } from './screens'
import { countLike, countOf } from './goods'
import { quality } from '../bloxity/quality'
import Skyline from './skyline'
import Haunts, { type Scene } from './haunts'
import GunHud from './gunHud'
import GearView from './gear'
import QuickPane from './quick'
import Mods from './mods'
import { iconOf, nameOf } from './roll'
import type InventoryScreen from '../ui/inventory'
import { KIT_WORDS, buildKitOf } from '../../../server/src/sim/content/data/gear.ts'
import { TURRET_MAG } from '../../../server/src/sim/gear.ts'
import { B, BLOCK_DEFS, LOGS, ORE_BLOCK } from '../../../server/src/sim/blocks.ts'
import { wallet } from './wallet'
import { KIT_BY_ID, type Task } from '../../../server/src/sim/content/data/kits.ts'
import { CROPS } from '../../../server/src/sim/content/data/plants.ts'
import { durabilityOf, maxStackOf } from '../../../server/src/sim/items.ts'

export type PlayHost = {
  scene: THREE.Scene
  world: GameWorld
  control: Control
  network: Network
  audio: Audio
  toast(text: string, ms?: number, urgent?: boolean): void
  /** the player is in and sees the world (no loading or party screen over it) */
  free(): boolean
  /** a screen of ours opened (the mouse is let go) / closed (it is the game's again) */
  opened(): void
  closed(): void
  anyOpen(): boolean
  /** a screen made just now: watched like the others */
  watch(el: HTMLElement): void
  /** a bed the player used: they come back there */
  bed(x: number, y: number, z: number): void
  /** what was earned with videos may come now */
  videos(): void
  /** the bag's screen: quick crafting goes into it */
  bag: InventoryScreen
}

const TICK_MS = 250
/** a warning this long before the sun sets (s) */
const DUSK_WARN = 40
/** blocks broken after which nobody needs the first steps told */
const TAUGHT = 70
/** crops that are ripe (what a kit's quest counts) */
const RIPE = new Set([...CROPS.map(c => c.base + c.stages - 1), B.melon, B.pumpkin])
/** whose name The Double wears when nobody else is about */
const NAMES = ['SleepyFox', 'Max_2011', 'BlockyBen', 'mira.plays', 'NoahCraft', 'Luna_xo', 'TheRealSam', 'pixelpanda']
/** the bar of the creature last hit stands this long (ms), a note this long */
const FOE_MS = 2600
const NOTE_MS = 3200

const clockText = (s: number) => {
  const n = Math.max(0, Math.ceil(s))
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}
const el = (cls: string, html = '', tag = 'div') => {
  const e = document.createElement(tag)
  e.className = cls
  e.innerHTML = html
  return e
}
const center = new THREE.Vector2(0, 0)
/** kinds of item whose most ever carried is remembered (the first steps) */
const SEEN = ['_log', '_pickaxe', '_axe', '_sword']
const ray = new THREE.Raycaster()

/** the first things to do, in order: the title, the words, done? (n: how much of it, for "1/3") */
type Step = { title: string; text: string; need?: number; n(p: HorrorPlay): number }
const BAG = isMobile ? 'Open your bag' : 'Press E'
const STEPS: Step[] = [
  { title: 'Make ground', text: `Hold the Floor Kit and ${isMobile ? 'tap Use' : 'press the right button'}: the green lines are where it goes.`, n: p => (p.used('kit_floor') || p.breaks > 20 ? 1 : 0) },
  { title: 'Your block', text: 'Hold to break it. Another one always comes.', need: 3, n: p => p.breaks },
  { title: 'Get wood', text: 'It is in the next few blocks.', need: 3, n: p => p.had('_log') },
  { title: 'Make things', text: `${BAG} and press a bright tile. No table needed.`, n: p => (p.had('_pickaxe') > 1 || p.had('_axe') || p.had('_sword') || p.crafted ? 1 : 0) },
  { title: 'Close the edges', text: `${BAG}, BUILD: a Fence Kit, and nobody can drag you over.`, need: 30, n: p => (p.used('kit_fence') || p.used('kit_shelter') ? 30 : p.breaks) },
  { title: 'Light and a roof', text: 'They climb where it is dark. A Hut Kit is safe to sleep in.', need: 45, n: p => (p.used('kit_shelter') ? 45 : p.breaks) }
]

export default class HorrorPlay {
  readonly root = el('hz-hud hidden')
  private topName: HTMLElement
  private topCount: HTMLElement
  private segs: HTMLElement[] = []
  private topEl: HTMLElement
  private bossEl: HTMLElement
  private clockName: HTMLElement
  private clockTime: HTMLElement
  private clockBar: HTMLElement
  private clockDay: HTMLElement
  private titleEl: HTMLElement
  private cardEl: HTMLElement
  private lookEl: HTMLElement
  private edgeEl: HTMLElement
  private grabEl: HTMLElement
  private grabWords: HTMLElement
  private grabMore: HTMLElement
  private grabPips: HTMLElement
  /** a finger is on it */
  private hitting = false
  private helpEl: HTMLElement
  private helpArrow: HTMLElement
  private sleepEl: HTMLElement
  private titleTimer: ReturnType<typeof setTimeout> | 0 = 0
  private grabTimer: ReturnType<typeof setTimeout> | 0 = 0

  private tags: NameTags
  private cells: number[] = []
  private frame: THREE.LineSegments
  private skyline: Skyline | null = null
  haunts: Haunts | null = null
  /** what the haunts are told at each look (one object, written over) */
  private readonly about: Scene = { night: false, day: 1, blood: false, near: 99, calm: false, indoors: false }
  private guns: GunHud
  private gear: GearView | null = null
  private quick: QuickPane | null = null
  private dropEl: HTMLElement
  private dropArrow: HTMLElement
  private dropWords: HTMLElement
  /** airdrops the player was told of */
  private told = new Set<number>()
  /** build kits carried at the last look, and those put up */
  private kits = new Map<string, number>()
  private put1 = new Set<string>()
  /** something was made in the bag */
  crafted = false
  /** the kit and bag were sent into this world */
  private brought = false
  private kit = ''
  /** crystals got since the player was last told */
  private got = 0
  private gotAt = 0
  private gunTold = false
  private floatTold = 0
  private mods: Mods
  /** nights lived through since the player came in */
  private lived = 0
  // the creature last hit: its name and health
  private foeEl: HTMLElement
  private foeName: HTMLElement
  private foeBar: HTMLElement
  private foe = ''
  private foeTill = 0
  private foeAt = -1
  // a note with a picture: a new thing, a tool that broke, a trophy
  private noteEl: HTMLElement
  private notes: { title: string; text: string; icon: string; look: string }[] = []
  private noteTill = 0
  /** things of which one has one, had once (null: not looked yet), and the tool in the hand at the last look */
  private known: Set<string> | null = null
  private knownAt = 0
  private tool = ''
  private toolSlot = -1
  private worn = false
  private furnace: FurnaceScreen | null = null
  private trade: TradeScreen | null = null

  on = false
  private view: IslandView | null = null
  private last = 0
  private readonly now: FastTime = { day: 1, night: false, left: 0 }
  private wasNight: boolean | null = null
  private wasDay = 0
  moon: Moon = ''
  private warned = 0
  private hungry = false
  private sleeping = false
  private step = 0
  /** things once had (a log made into planks still counts) */
  private best: Record<string, number> = {}
  private beatAt = 0
  private bedX = 0
  private bedY = 0
  private bedZ = 0
  /** the friend found held by a monster in this look (scratch) */
  private victim = ''
  private vx = 0
  private vz = 0
  private near = 0
  /** the text now shown in each place (the page is written only when it changes) */
  private shown = new Map<HTMLElement, string>()

  constructor(private host: PlayHost) {
    const r = this.root
    const q = (sel: string) => r.querySelector<HTMLElement>(sel)!
    r.innerHTML =
      '<div class="hz-edge"></div>' +
      '<div class="hz-top"><div class="hz-phase"><span></span><span></span></div><div class="hz-segs">' + '<i></i>'.repeat(10) + '</div>' +
      '<div class="hz-boss hidden"><span></span><div><i></i></div></div></div>' +
      '<div class="hz-clock"><b></b><span></span><div><i></i></div><small></small></div>' +
      '<div class="hz-title"><b></b><span></span></div>' +
      '<div class="hz-card hidden"><b></b><span></span></div>' +
      '<div class="hz-look hidden"></div>' +
      '<div class="hz-foe hidden"><b></b><div><i></i></div></div>' +
      '<div class="hz-note"><img alt=""><div><b></b><span></span></div></div>' +
      '<div class="hz-drop hidden"><i></i><span></span></div>' +
      '<div class="hz-help hidden" role="alert"><i></i><div><b></b><span></span></div></div>' +
      '<button type="button" class="hz-grab hidden"><b></b><span></span><div><i></i><i></i><i></i><i></i></div></button>' +
      '<button type="button" class="hz-sleep"><b>You fall asleep</b><span></span></button>'
    this.topEl = q('.hz-top')
    this.topName = q('.hz-phase span')
    this.topCount = q('.hz-phase span + span')
    this.segs = Array.from(r.querySelectorAll<HTMLElement>('.hz-segs i'))
    this.bossEl = q('.hz-boss')
    this.clockName = q('.hz-clock b')
    this.clockTime = q('.hz-clock span')
    this.clockBar = q('.hz-clock i')
    this.clockDay = q('.hz-clock small')
    this.titleEl = q('.hz-title')
    this.cardEl = q('.hz-card')
    this.lookEl = q('.hz-look')
    this.foeEl = q('.hz-foe')
    this.foeName = q('.hz-foe b')
    this.foeBar = q('.hz-foe i')
    this.noteEl = q('.hz-note')
    this.dropEl = q('.hz-drop')
    this.dropArrow = q('.hz-drop i')
    this.dropWords = q('.hz-drop span')
    this.edgeEl = q('.hz-edge')
    this.grabEl = q('.hz-grab')
    this.grabWords = q('.hz-grab b')
    this.grabMore = q('.hz-grab span')
    this.grabPips = q('.hz-grab div')
    this.helpEl = q('.hz-help')
    this.helpArrow = q('.hz-help i')
    this.sleepEl = q('.hz-sleep')
    document.body.append(r)

    const { control, network, world, scene } = host
    // touch: a big button that strikes (or shoots) whatever has the player; thrown over the edge, it jumps
    this.grabEl.addEventListener('pointerdown', e => {
      e.preventDefault()
      e.stopPropagation()
      if (!control.captive) return control.press('jump')
      this.hitting = true
      control.attackDown()
    })
    const up = () => {
      control.release('jump')
      if (this.hitting) control.attackUp()
      this.hitting = false
    }
    this.grabEl.addEventListener('pointerup', up)
    this.grabEl.addEventListener('pointercancel', up)
    this.grabEl.addEventListener('pointerleave', up)
    this.sleepEl.addEventListener('click', () => this.wake(true))
    document.addEventListener('keydown', e => {
      if (this.sleeping && (e.code === 'Space' || e.code === 'Escape')) this.wake(true)
    })

    this.guns = new GunHud(r, control, world, host.audio, () => this.on, (id, head) => {
      this.struck(id)
      if (head) wallet.count('heads')
    })
    this.mods = new Mods({
      vote: (i, first) => {
        network.sendMod(i)
        if (first) wallet.count('mods')
        host.audio.playEffect('click')
      },
      opened: host.opened,
      closed: host.closed,
      free: () => this.on && host.free() && !host.anyOpen() && !control.captive,
      say: text => host.toast(text, 3500),
      chosen: (name, text) => {
        if (!this.on) return
        this.title(name, text)
        host.audio.playEffect('lucky')
      }
    })
    r.append(this.mods.button)
    document.addEventListener('keydown', e => {
      if (e.code === 'KeyL' && !e.repeat && this.on && !(e.target as HTMLElement | null)?.closest?.('input, textarea')) this.mods.press()
    })
    network.onMods = v => this.on && this.mods.show(v)
    world.onStrike = id => this.struck(id)
    world.onDug = id => this.dug(id)
    world.onPut = () => {
      if (!this.on) return
      wallet.count('place')
      this.task('place')
    }
    world.renderer.doubleName = id => this.fakeName(id)
    network.onLucky = (kind, items) => {
      if (!this.on || !items.length) return
      if (kind === 'morning' || kind === 'balloon' || kind === 'video') {
        const words = items.map(i => (i.count > 1 ? `${i.count} ${nameOf(i.id)}` : nameOf(i.id))).join(', ')
        this.note(kind === 'morning' ? 'From your kit' : 'You got', words, iconOf(items[0].id))
        host.audio.playEffect('lucky')
        if (kind === 'balloon') wallet.count('balloons')
        return
      }
      if (kind === 'airdrop') {
        wallet.count('crates')
        this.task('crates')
      } else wallet.count('lucky')
      this.guns.lucky(kind, items)
    }
    this.tags = new NameTags(scene, 3)
    // (see-through at full strength: so it shares the program of the outline round the block looked at, warmed
    // before play; solid it needs one of its own, made the first time it is seen: a stall of 85 ms)
    this.frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.012, 1.012, 1.012)), new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true }))
    this.frame.visible = false
    this.frame.matrixAutoUpdate = false
    scene.add(this.frame)

    world.onOneBlocks = () => this.labels()
    world.onGrabbed = (how, n, of) => this.grabbed(how, n, of)
    network.onTrades = v => this.openTrade(v)
    network.onBoss = b => {
      this.bossEl.classList.toggle('hidden', !b)
      if (!b) return
      this.put(this.bossEl.firstElementChild as HTMLElement, b.name)
      ;(this.bossEl.querySelector('i') as HTMLElement).style.transform = `scaleX(${b.left.toFixed(2)})`
    }
    network.onIsleNote = text => this.on && host.toast(text, 3500)
    network.onSleepResult = check => this.slept(check)
    network.onSleepers = (n, total) => {
      if (this.sleeping) this.put(this.sleepEl.querySelector('span')!, total > 1 ? `${n} of ${total} are in bed. Everyone must sleep` : '')
      else if (this.on && n > 0 && total > 1) host.toast(`${n} of ${total} players are in bed`)
    }
    network.onMorning = () => this.wake(false)
    network.onBrought = (kit, bag) => {
      if (bag) wallet.emptyBag()
      const name = KIT_BY_ID.get(this.kit)?.name
      if (kit || bag) host.toast(kit && name ? (bag ? `Your ${name} kit and your bag are here` : `Your ${name} kit is here`) : 'Your bag is here', 4000)
    }
    // a monster brought down: a crystal (told together, now and then)
    network.onFeat = (kind, what) => {
      if (!this.on) return
      if (kind === 'dug') this.dug(Number(what))
      else if (kind === 'tame') {
        wallet.count('tame')
        this.task('tame')
      } else if (kind === 'kill' && MOB_DEFS[what as keyof typeof MOB_DEFS]?.hostile) {
        wallet.count('kills')
        if (what === MobType.double) wallet.count('doubles')
        this.task('kills')
        this.earn(this.mods.active === 'horde' ? 2 : 1)
      }
    }
  }

  // ------------------------------------------------------------ what the quests and trophies count

  private task(what: Task, n = 1, best = false) {
    if (this.kit) wallet.task(this.kit, what, n, best)
  }
  private dug(id: number) {
    if (!this.on) return
    wallet.count('blocks')
    if (LOGS[id]) {
      wallet.count('logs')
      this.task('logs')
    } else if (ORE_BLOCK[id]) {
      wallet.count('ores')
      this.task('ores')
    } else if (RIPE.has(id)) this.task('crops')
    else if (BLOCK_DEFS[id]?.tool === 'pickaxe') this.task('stone')
  }

  /** the name over The Double: somebody who plays along, else somebody made up */
  private fakeName(id: string) {
    const room = this.host.network.room
    const names: string[] = []
    ;(room?.state.players as Map<string, { displayName?: string; username?: string }> | undefined)?.forEach((p, key) => {
      const name = (p.displayName || p.username || '').trim()
      if (key !== room?.sessionId && name) names.push(name)
    })
    const from = names.length ? names : NAMES
    return from[(Number(id) || 0) % from.length]
  }

  // ------------------------------------------------------------ the creature last hit

  private struck(id: number) {
    if (!this.on || !id) return
    if (this.foe !== String(id)) {
      this.foe = String(id)
      this.foeAt = -1
    }
    this.foeTill = performance.now() + FOE_MS
    // (its bar is looked at with the next tick: a gun lands eleven shots a second)
  }
  private foeLook() {
    if (!this.foe) return
    const m = (this.host.network.room?.state.mobs as Map<string, { type: number; health: number }> | undefined)?.get(this.foe)
    const d = m && MOB_DEFS[m.type as keyof typeof MOB_DEFS]
    if (performance.now() > this.foeTill || (!d && this.foeAt < 0)) {
      this.foe = ''
      this.foeEl.classList.add('hidden')
      return
    }
    // (gone: its bar empties, then goes too)
    const k = d && m ? Math.max(0, Math.min(1, m.health / d.health)) : 0
    if (!d) this.foeTill = Math.min(this.foeTill, performance.now() + 700)
    const n = Math.ceil(k * 40)
    if (n === this.foeAt) return
    if (d) this.put(this.foeName, d.name)
    this.foeAt = n
    this.foeBar.style.transform = `scaleX(${n / 40})`
    this.foeEl.classList.remove('hidden')
  }

  // ------------------------------------------------------------ notes with a picture

  note(title: string, text: string, icon: string, look = '') {
    if (this.notes.length < 5) this.notes.push({ title, text, icon, look })
  }
  private nextNote(now: number) {
    if (this.noteTill && now < this.noteTill) return
    const n = this.notes.shift()
    if (!n) {
      if (this.noteTill) this.noteEl.classList.remove('show')
      this.noteTill = 0
      return
    }
    this.noteTill = now + (this.notes.length ? NOTE_MS / 2 : NOTE_MS)
    ;(this.noteEl.firstElementChild as HTMLImageElement).src = n.icon
    this.put(this.noteEl.querySelector('b')!, n.title)
    this.put(this.noteEl.querySelector('span')!, n.text)
    this.noteEl.className = `hz-note show ${n.look}`
  }

  /** a tool that broke; a thing had for the first time (tools, guns, armour: what does not stack) */
  private things(now: number) {
    const inv = this.host.control.inventory
    const held = inv.held
    if (this.worn && this.toolSlot === inv.selected && held?.id !== this.tool && !inv.cursor) {
      if (!held) this.note(`${nameOf(this.tool)} broke`, 'Make another one', iconOf(this.tool), 'red')
      this.worn = false
    }
    const lasts = held ? durabilityOf(held.id) : 0
    this.tool = lasts ? held!.id : ''
    this.toolSlot = inv.selected
    this.worn = lasts > 0 && (held!.damage ?? 0) >= lasts - 6
    if (!this.host.free()) return
    // (what one comes in with is not new)
    const quiet = !this.known || now < this.knownAt
    if (!this.known) {
      this.known = new Set()
      this.knownAt = now + 3000
    }
    for (let i = 0; i < inv.slots.length; i++) {
      const id = inv.slots[i]?.id
      if (!id || this.known.has(id) || maxStackOf(id) > 1) continue
      this.known.add(id)
      if (!quiet) this.note('New', nameOf(id), iconOf(id))
    }
  }

  private earn(n: number, now = false) {
    wallet.earn(n)
    this.got += n
    if (now) this.gotAt = 0
  }

  private put(e: HTMLElement, text: string) {
    if (this.shown.get(e) === text) return
    this.shown.set(e, text)
    setText(e, text)
  }

  // ------------------------------------------------------------ a world begins, ends

  start(view: IslandView | null) {
    this.on = true
    this.view = view
    this.wasNight = null
    this.wasDay = 0
    this.warned = 0
    this.step = 0
    this.best = {}
    this.hungry = this.brought = false
    this.got = this.lived = 0
    this.kit = ''
    this.known = null
    this.notes.length = 0
    this.mods.show(this.host.network.mods)
    wallet.onNews = (title, text, icon) => {
      this.note(title, text, icon)
      this.host.audio.playEffect('lucky')
    }
    this.root.classList.remove('hidden')
    this.skyline ??= new Skyline(this.host.scene)
    const { scene, world, control, bag, audio, toast } = this.host
    this.haunts ??= new Haunts(scene, control.camera, audio, control.terrain, (name, words) => this.title(name, words, 'red'))
    this.gear ??= new GearView(scene, world, control)
    this.quick ??= new QuickPane(control.inventory, this.ops, ok => {
      this.crafted ||= ok
      audio.playEffect(ok ? 'craft' : 'deny')
    })
    bag.quick = this.quick
    world.onWord = text => toast(text, 2500)
    this.told.clear()
    this.kits.clear()
    this.put1.clear()
    this.crafted = false
    this.host.control.onOpenFurnace = (x, y, z) => this.openFurnace(x, y, z)
    this.host.control.onUseBed = (x, y, z) => {
      this.bedX = x
      this.bedY = y
      this.bedZ = z
      this.host.network.sendSleep(x, y, z)
    }
    this.labels()
    this.phase()
  }

  stop() {
    this.on = false
    this.view = null
    this.wake(false)
    this.close()
    this.guns.stop()
    this.mods.show(null)
    this.host.network.mods = null
    this.foe = ''
    this.foeEl.classList.add('hidden')
    this.noteTill = 0
    this.noteEl.classList.remove('show')
    this.root.classList.add('hidden')
    this.edgeEl.classList.remove('show')
    this.grabEl.classList.add('hidden')
    this.helpEl.classList.add('hidden')
    this.titleEl.classList.remove('show')
    this.bossEl.classList.add('hidden')
    this.frame.visible = false
    this.tags.begin()
    this.tags.end()
    this.skyline?.dispose()
    this.skyline = null
    this.haunts?.dispose()
    this.haunts = null
    this.gear?.dispose()
    this.gear = null
    this.host.bag.quick = null
    this.host.world.gear = { d: [], t: [] }
    this.host.world.onWord = null
    this.dropEl.classList.add('hidden')
    this.host.control.onOpenFurnace = this.host.control.onUseBed = null
    this.host.audio.setDread(-1)
  }

  // ------------------------------------------------------------ the block

  get breaks() {
    return this.view?.b ?? 0
  }

  /** the block's state changed (its island's view), and what came */
  island(v: IslandView | null, news: IsleNews) {
    this.view = v
    if (!this.on) return
    this.phase()
    const { toast, audio } = this.host
    // (the block itself may come a moment after its news)
    if (news === 'phase' || news === 'wyrm') {
      const s = stageInfo(v?.s ?? 0)
      this.title(s.name, s.tagline, news === 'wyrm' ? 'red' : '')
      if (news === 'phase') wallet.count('phases')
      this.earn(10, true)
    } else if (news === 'victory') {
      this.title('It is over', 'For now. Your block goes round again, and so do they')
      this.earn(100, true)
    }
    else if (news === 'chest_rare') toast('A rare chest!')
    else if (news === 'chest_epic') toast('An epic chest!')
    else if (news === 'lucky' && this.host.world.isLucky(v)) toast('A lucky block! Break it')
    else if (news === 'recover') toast('Back on your block. Mind the edge')
    else if (news === 'trader') toast('A trader has come to the stall')
    if (v?.wm && news === 'block') audio.playEffect('thump')
  }

  private phase() {
    const v = this.view
    this.topEl.style.visibility = v ? '' : 'hidden'
    if (!v) return
    const s = stageInfo(v.s)
    this.put(this.topName, v.c > 1 ? `${s.name} (${v.c})` : s.name)
    this.put(this.topCount, s.length ? `${Math.min(v.i, s.length)}/${s.length}` : '')
    this.topEl.style.setProperty('--phase', s.color)
    const n = s.length ? Math.floor((v.i / s.length) * 10) : 10
    for (let i = 0; i < 10; i++) this.segs[i].classList.toggle('on', i < n)
  }

  /** the player is some steps away from their block */
  private away = false
  private checkAway() {
    const v = this.view
    const b = this.host.control.body
    const away = !!v && Math.hypot(b.x - v.x - 0.5, b.z - v.z - 0.5) > 4
    if (away === this.away) return
    this.away = away
    this.labels()
  }

  /** whose block is whose: the names over them, a yellow line round one's own */
  private labels() {
    const list = this.host.world.oneBlocks
    for (const c of this.cells.splice(0)) this.tags.release(c)
    this.tags.begin()
    this.frame.visible = false
    if (this.on)
      for (const b of list) {
        const c = this.tags.take(b.mine ? 'YOUR BLOCK' : `${b.name || 'Player'}'s block`, b.mine ? '#ffd23f' : '#ffffff')
        this.cells.push(c)
        // (one's own only from a few steps away: it lay over the hands of whoever stands on it)
        if (!b.mine || this.away) this.tags.add(c, b.x + 0.5, b.y + 1.32, b.z + 0.5)
        if (!b.mine) continue
        this.frame.position.set(b.x + 0.5, b.y + 0.5, b.z + 0.5)
        this.frame.updateMatrix()
        this.frame.visible = true
      }
    this.tags.end()
  }

  title(name: string, words: string, look: '' | 'red' | 'ice' = '') {
    const t = this.titleEl
    this.put(t.firstElementChild as HTMLElement, name)
    this.put(t.lastElementChild as HTMLElement, words)
    t.className = `hz-title show ${look}`
    if (this.titleTimer) clearTimeout(this.titleTimer)
    this.titleTimer = setTimeout(() => t.classList.remove('show'), 3800)
  }

  // ------------------------------------------------------------ the first steps

  /** the most of a kind of item ever carried here */
  had(end: string) {
    return this.best[end] ?? 0
  }
  /** a build kit of this kind was put up */
  used(kit: string) {
    return this.put1.has(kit)
  }

  private steps() {
    const inv = this.host.control.inventory
    for (const end of SEEN) this.best[end] = Math.max(this.best[end] ?? 0, countLike(inv, end))
    for (const kit of ['kit_floor', 'kit_fence', 'kit_shelter']) {
      const n = countOf(inv, kit)
      if (n < (this.kits.get(kit) ?? 0)) this.put1.add(kit)
      this.kits.set(kit, n)
    }
    const v = this.view
    let s: Step | undefined
    if (v && v.c === 1 && v.b < TAUGHT && this.now.day <= 2) {
      while (this.step < STEPS.length && STEPS[this.step].n(this) >= (STEPS[this.step].need ?? 1)) this.step++
      s = STEPS[this.step]
    }
    this.cardEl.classList.toggle('hidden', !s)
    if (!s) return
    // (blocks broken are counted on the bar already)
    this.put(this.cardEl.firstElementChild as HTMLElement, s.need === 3 ? `${s.title} ${Math.min(3, s.n(this))}/3` : s.title)
    this.put(this.cardEl.lastElementChild as HTMLElement, s.text)
  }

  // ------------------------------------------------------------ taken

  private grabbed(how: 'grab' | 'tug' | 'edge' | 'free' | 'fling' | 'gone' | 'ledge', n: number, of: number) {
    if (!this.on) return
    const { toast, control } = this.host
    if (this.grabTimer) clearTimeout(this.grabTimer)
    this.grabTimer = 0
    if (how === 'grab' || how === 'tug' || how === 'edge') {
      this.wake(true)
      this.close()
      // (LOW: it stands still: a running animation is a page looked at every frame)
      this.edgeEl.classList.toggle('still', quality.get().name === 'LOW')
      this.edgeEl.classList.add('show')
      this.grabEl.classList.remove('hidden')
      document.body.classList.add('taken')
      if (how !== 'tug') {
        this.put(this.grabWords, isMobile ? 'HIT IT!' : how === 'edge' ? 'It pulls you over!' : 'It has your leg!')
        this.put(this.grabMore, isMobile ? (how === 'edge' ? 'It pulls you over! Tap fast' : 'It has your leg. Tap here') : 'Hit it or shoot it, or it drags you off')
      } else {
        // (the class off and on again: the shake runs once a pull)
        this.grabEl.classList.remove('pull')
        requestAnimationFrame(() => this.grabEl.classList.add('pull'))
      }
      // (a mark for each blow it takes)
      const pips = this.grabPips.children
      for (let i = 0; i < pips.length; i++) pips[i].className = i >= of ? 'hidden' : i < n ? 'on' : ''
      return
    }
    this.edgeEl.classList.remove('show')
    if (how === 'fling' && control.ledge) {
      this.put(this.grabWords, 'JUMP!')
      this.put(this.grabMore, 'Catch the edge')
      this.grabTimer = setTimeout(() => {
        this.grabEl.classList.add('hidden')
        document.body.classList.remove('taken')
      }, 950)
      return
    }
    this.grabEl.classList.add('hidden')
    document.body.classList.remove('taken')
    control.release('jump')
    if (this.hitting) control.attackUp()
    this.hitting = false
    if (how === 'free') {
      wallet.count('escapes')
      toast('You are free. Run!')
    }
    else if (how === 'ledge') toast('You caught the edge!')
  }

  // ------------------------------------------------------------ sleep

  private slept(check: 'ok' | 'day' | 'monsters' | 'far') {
    const { toast, control } = this.host
    if (!this.on) return
    if (check === 'far') return toast('That bed is too far away')
    this.host.bed(this.bedX, this.bedY, this.bedZ)
    if (check === 'monsters') return toast('You cannot sleep: something is near')
    if (check === 'day') return toast('You will wake here if you die. Sleep at night')
    this.sleeping = true
    control.held = true
    this.put(this.sleepEl.querySelector('span')!, isMobile ? 'Tap to get up' : 'Press Space to get up')
    this.sleepEl.classList.add('show')
  }
  private wake(byPlayer: boolean) {
    if (!this.sleeping) return
    this.sleeping = false
    this.host.control.held = false
    this.sleepEl.classList.remove('show')
    if (byPlayer) this.host.network.sendWake()
  }

  // ------------------------------------------------------------ furnace, trader

  /** nothing to fear just now: by day, not the first, nobody near to fight (the card with a free item) */
  calm() {
    return this.on && !this.now.night && this.now.day > 1 && this.now.left > 20 && !this.foe && !this.host.control.captive && !this.host.control.survival.dead
  }
  get isOpen() {
    return !!this.furnace?.isOpen || !!this.trade?.isOpen || this.mods.isOpen
  }
  close() {
    this.furnace?.close()
    this.trade?.close()
    this.mods.close()
  }
  private ops = (op: InvOp) => this.host.world.invOp(op)
  private made(root: HTMLElement) {
    this.host.watch(root)
    watchScreensNow()
  }

  private openFurnace(x: number, y: number, z: number) {
    const h = this.host
    if (!h.free() || h.anyOpen()) return
    if (!this.furnace) {
      this.furnace = new FurnaceScreen(h.control.inventory, this.ops, h.closed, (key): FurnaceView | null => h.network.furnaceAt(key), (key, op, slot, i) => h.world.furnace(key, op, slot, i))
      this.made(this.furnace.root)
    }
    this.furnace.open(`${x},${y},${z}`, h.world.blockName(x, y, z) || 'Furnace')
    h.opened()
  }
  private openTrade(v: Parameters<TradeScreen['open']>[0]) {
    const h = this.host
    if (!this.on || !h.free() || (h.anyOpen() && !this.trade?.isOpen)) return
    if (!this.trade) {
      this.trade = new TradeScreen(h.control.inventory, this.ops, h.closed, (mob, i) => h.world.trade(mob, i))
      this.made(this.trade.root)
    }
    const was = this.trade.isOpen
    this.trade.open(v)
    if (!was) h.opened()
  }

  // ------------------------------------------------------------ as time goes by

  /** each frame */
  update(now: number, dt: number, horizon: THREE.Color) {
    if (!this.on) return
    this.guns.update()
    this.gear?.update(now, dt)
    this.skyline?.update(this.host.control.camera.position, horizon, this.now.night, now, dt)
    this.haunts?.update(now, dt)
    if (now - this.last < TICK_MS) return
    this.last = now
    this.tick(now)
  }

  private tick(now: number) {
    const { network, control, audio, toast } = this.host
    if (!network.connected) return
    const t = fastTime(network.skyClock, network.worldTime, this.now)
    this.clock(t)
    this.checkAway()
    this.watchMonsters()
    this.help()
    this.steps()
    this.look()
    this.airdrops(now)
    this.furnace?.tick()
    this.mods.tick()
    this.foeLook()
    this.things(now)
    this.nextNote(now)
    if (!this.brought && this.host.free()) {
      this.brought = true
      this.kit = wallet.kit
      this.host.videos()
      if (this.kit || wallet.bag.length) network.sendBring(this.kit, wallet.level(this.kit), wallet.bag as [string, number][])
    }
    if (this.got && now - this.gotAt > 20_000 && this.host.free()) {
      toast(`+${this.got} crystal${this.got > 1 ? 's' : ''}`, 2500)
      this.got = 0
      this.gotAt = now
    }
    if (!this.gunTold && control.gun.gun && this.host.free()) {
      this.gunTold = true
      toast(GunHud.hint, 5000)
    } else if (this.gunTold && this.host.free()) {
      const legs = this.guns.legsHint
      if (legs) toast(legs, 5000)
    }
    const hunger = control.survival.hunger
    if (hunger <= 6 && !this.hungry) toast('You are hungry. Eat something', 3500)
    this.hungry = hunger <= 6
    // the fear: the night, what is near, being held
    const held = !!control.captive
    const close = this.near < 14 ? 1 - this.near / 14 : 0
    const base = t.night ? (this.moon === 'blood' ? 0.7 : 0.5) : t.left < DUSK_WARN ? 0.3 : 0.12
    audio.setDread(held ? 1 : Math.round(Math.min(1, base + close * 0.45) * 20) / 20)
    const a = this.about
    const p = control.camera.position
    a.night = t.night
    a.day = t.day
    a.blood = this.moon === 'blood'
    a.near = this.near
    a.calm = !held && !this.sleeping && !control.survival.dead && this.host.free() && !this.host.anyOpen()
    a.indoors = control.terrain.world.topY(Math.floor(p.x), Math.floor(p.z)) > p.y
    this.haunts?.tick(now, a)
    if (held) this.haunts?.inYourEar(now)
    // the heart: held, badly hurt, or something near (the nearer, the faster)
    if ((held || close > 0.4 || (control.survival.health <= 6 && !control.survival.dead)) && now - this.beatAt > (held ? 620 : 1250 - close * 600)) {
      this.beatAt = now
      audio.playEffect('thump')
    }
  }

  private clock(t: FastTime) {
    const { audio, toast, free } = this.host
    const ahead = moonOf(t.day)
    this.moon = t.night ? ahead : ''
    const what = t.night ? 'SUNRISE IN' : ahead === 'blood' ? 'BLOOD MOON IN' : ahead === 'frost' ? 'FROST MOON IN' : 'NIGHT FALLS IN'
    this.put(this.clockName, what)
    this.put(this.clockTime, clockText(t.left))
    this.put(this.clockDay, `${t.night ? 'NIGHT' : 'DAY'} ${t.day}`)
    this.clockBar.style.transform = `scaleX(${(t.left / (t.night ? 180 : 300)).toFixed(2)})`
    const c = this.root.classList
    c.toggle('night', t.night)
    c.toggle('blood', ahead === 'blood')
    c.toggle('frost', ahead === 'frost')
    c.toggle('soon', !t.night && t.left < DUSK_WARN)
    if (!free()) return
    if (this.wasNight === null) {
      // just come in
      this.title(t.night ? `Night ${t.day}` : `Day ${t.day}`, t.night ? 'They are here already' : t.day === 1 ? 'One block. Make it last' : 'You are still alive')
    } else if (t.night !== this.wasNight) {
      if (t.night) {
        audio.playEffect('nightfall')
        if (this.moon === 'blood') this.title('Blood Moon', 'Twice as many. Light will not stop them', 'red')
        else if (this.moon === 'frost') this.title('Frost Moon', 'Stay by a fire or the cold takes you', 'ice')
        else this.title(`Night ${t.day}`, 'Stay in the light. Keep off the edges', 'red')
      } else {
        audio.playEffect('dawn')
        this.title(`Day ${t.day}`, t.day > this.wasDay ? 'You lived through the night' : '')
        if (t.day > this.wasDay && !this.host.control.survival.dead) {
          const n = t.day - 1
          const blood = moonOf(n) === 'blood'
          wallet.night(n)
          wallet.count('nights')
          if (blood) wallet.count('blood')
          // (in one game: alone it may be left and gone on with, a friend's was running before)
          this.task('row', this.host.network.solo ? n : ++this.lived, true)
          this.earn((Math.min(20, 5 + n) + (blood ? 15 : 0)) * (this.mods.active === 'horde' ? 2 : 1), true)
        }
      }
    }
    this.wasNight = t.night
    this.wasDay = t.day
    if (!t.night && t.left < DUSK_WARN && this.warned !== t.day) {
      this.warned = t.day
      toast(ahead === 'blood' ? 'The moon is rising red. Close every edge' : 'The sun goes down. Light every edge', 4500)
    }
  }

  /** the nearest monster, and whoever one of them is dragging away */
  private watchMonsters() {
    this.victim = ''
    this.near = 99
    const mobs = this.host.network.room?.state.mobs as { forEach(f: (m: MobSeen) => void): void } | undefined
    mobs?.forEach(this.eachMob)
  }
  private eachMob = (m: MobSeen) => {
    if (!MOB_DEFS[m.type as keyof typeof MOB_DEFS]?.hostile) return
    const b = this.host.control.body
    const d = Math.hypot(m.x - b.x, m.y - b.y, m.z - b.z)
    if (d < this.near) this.near = d
    if (m.rider && m.rider !== this.host.network.room?.sessionId) {
      this.victim = m.rider
      this.vx = m.x - b.x
      this.vz = m.z - b.z
    }
  }

  private help() {
    const id = this.victim
    const p = id ? (this.host.network.room?.state.players as Map<string, { displayName?: string; username?: string }> | undefined)?.get(id) : undefined
    this.helpEl.classList.toggle('hidden', !p)
    if (!p) return
    const name = (p.displayName || p.username || 'A friend').trim()
    this.put(this.helpEl.querySelector('b')!, `${name} is being dragged away!`)
    this.put(this.helpEl.querySelector('span')!, `${Math.round(Math.hypot(this.vx, this.vz))} blocks. Hit it!`)
    // the arrow: up is straight ahead (the camera looks down -z at yaw 0)
    const turn = Math.atan2(this.vx, -this.vz) + this.host.control.camera.rotation.y
    this.helpArrow.style.transform = `rotate(${Math.round((turn * 180) / Math.PI)}deg)`
  }

  /** an animal in front of the player: what can be done with it, or what it would like */
  private look() {
    const { control, world, free, anyOpen } = this.host
    let text = ''
    if (free() && !anyOpen() && !control.captive) {
      ray.setFromCamera(center, control.camera)
      const m = world.aimedMob(ray, 4)
      if (m) text = this.animal(m.type, m.flags ?? 0)
      if (!text) text = this.thing()
    }
    this.lookEl.classList.toggle('hidden', !text)
    if (text) this.put(this.lookEl, text)
  }
  /** the turret or the crate looked at, the kit in the hand */
  private thing() {
    const { control, world } = this.host
    const t = control.target
    const use = isMobile ? 'Use' : 'Right button'
    if (t.valid && t.id === B.turret) {
      const n = world.roundsOf(t.x, t.y, t.z)
      return n < 0 ? '' : `Turret: ${n}/${TURRET_MAG} rounds. ${n < TURRET_MAG ? `${use} fills it` : ''}`
    }
    if (t.valid && t.id === B.supply_crate) return `${use} opens it`
    const kit = buildKitOf(control.inventory.held?.id)
    return kit ? `${KIT_WORDS[kit]}. ${use} puts it up` : ''
  }

  /** an airdrop on its way or waiting: where it is */
  private airdrops(now: number) {
    const { control, toast, audio, free } = this.host
    const b = control.body
    let best = 1e9
    let bx = 0
    let bz = 0
    let lands = 0
    const g = this.gear?.float
    for (const f of this.gear?.drops ?? []) {
      if (!f.seen) continue
      if (!this.told.has(f.id) && free()) {
        this.told.add(f.id)
        if (f.lands > now) {
          toast('An airdrop is coming down!', 4000)
          audio.playEffect('horn')
        }
      }
      const d = Math.hypot(f.x + 0.5 - b.x, f.z + 0.5 - b.z)
      if (d >= best) continue
      best = d
      bx = f.x + 0.5 - b.x
      bz = f.z + 0.5 - b.z
      lands = f.lands
    }
    let gun = false
    if (g) {
      const d = Math.hypot(g.x + 0.5 - b.x, g.z + 0.5 - b.z)
      if (this.floatTold !== g.id && free()) {
        if (!this.floatTold) toast('A balloon with a gun! Jump up to it, or shoot the balloon', 5500)
        this.floatTold = g.id
      }
      if (d < best) {
        gun = true
        best = d
        bx = g.x + 0.5 - b.x
        bz = g.z + 0.5 - b.z
        lands = g.ends
      }
    }
    this.dropEl.classList.toggle('hidden', best > 1e8)
    if (best > 1e8) return
    const left = Math.ceil((lands - now) / 1000)
    if (gun) this.put(this.dropWords, `${isMobile ? 'GUN' : 'GUN BALLOON'} ${clockText(left)}${best < 3 ? ' here' : `, ${Math.round(best)} blocks`}`)
    else this.put(this.dropWords, left > 0 ? `AIRDROP in ${left}` : best < 3 ? 'AIRDROP here' : `AIRDROP ${Math.round(best)} blocks`)
    const turn = Math.round(((Math.atan2(bx, -bz) + control.camera.rotation.y) * 12) / Math.PI) * 15
    if (turn !== this.dropTurn) {
      this.dropTurn = turn
      this.dropArrow.style.transform = `rotate(${turn}deg)`
    }
  }
  private dropTurn = 999

  private animal(type: number, flags: number) {
    const d = MOB_DEFS[type as keyof typeof MOB_DEFS]
    if (!d || d.hostile) return ''
    if (type === MobType.peddler) return `${isMobile ? 'Use' : 'Right-click'} to trade`
    const held = this.host.control.inventory.held?.id
    const baby = !!(flags & FLAG_BABY)
    const nameOf = (id: string) => (getItem(id)?.name ?? id).toLowerCase()
    if (d.tame && !(flags & FLAG_TAMED)) return held === d.tame.item ? 'Give it: it may stay with you' : `${d.name}: can be tamed with ${nameOf(d.tame.item)}`
    if (held && d.breed.has(held)) return baby ? 'Feed the little one' : 'Feed it (two fed ones have a baby)'
    if (d.shear && !baby) {
      if (flags & FLAG_SHEARED) return `${d.name}: its wool is growing back`
      if (held === 'shears') return 'Shear it'
    }
    if (type === MobType.cow && !baby && held === 'bucket') return 'Milk it'
    if (flags & FLAG_TAMED) return flags & FLAG_SITTING ? 'Yours. Tell it to come along' : 'Yours. Tell it to stay'
    for (const food of d.breed) return `${d.name}: eats ${nameOf(food)}`
    return ''
  }
}

type MobSeen = { type: number; x: number; y: number; z: number; rider?: string }
