/**
 * The horror of the One Block world: what the nights bring, and how its monsters behave.
 *
 * - The night (night()): monsters come one after another, more each night, out of the dark round the
 *   island. They climb: a pair of claws over an edge, then the rest of it. A lit edge brings far fewer, so
 *   torches matter; a wall or a fence on the edge keeps anybody from being dragged over it. Every fifth
 *   night the moon is blood red (twice as many, light does not help), every other fourth it is a frost
 *   moon (away from a light the cold slows everybody). At dawn the Watcher and the Shrouds are gone and
 *   the dead burn.
 * - Taken (grab / hold): some monsters take a player by the leg instead of biting: down they go, and are
 *   pulled along the ground to the nearest edge. There it climbs down first and pulls them after it. Only blows
 *   and shots make it let go (hit(): two to four of the victim's own); a blow from somebody else counts for
 *   much more, so in a party everyone runs to the one being dragged.
 *   Nobody is taken again for a while after getting free.
 * - The Watcher stands still while somebody looks at it and is nearer each time nobody does. The Shroud
 *   flies, swoops and lifts people away. A Mimic is a chest until somebody comes close.
 * - The Double looks like one of the players. It climbs up like anybody lost, comes over, stands about; close
 *   by (or hit) it shows what it is and takes hold.
 * - The frost moon turns the grass white, a patch at a time; the morning takes it away again.
 * - Modifiers (content/data/modifiers.ts): each morning everybody picks one of three (vote); the one most
 *   wanted holds until the next. The kits' levels give something too (perks: extra, dawn).
 * - The side islands (sideisles.ts): animals on the meadow, a trader at the stall by day, guards on the
 *   graveyard, the fort and the temple.
 *
 * Belongs to a GameSession (session.horror; null in every other world), which ticks it; MobSim asks it
 * about each monster (step, bite, hit) before its own rules.
 */
import { B, LIGHT_EMIT, LOGS, ORE_BLOCK } from './blocks.ts'
import { KIT_BY_ID, type Perk } from './content/data/kits.ts'
import { MODIFIERS, VOTE_TIME, type ModView } from './content/data/modifiers.ts'
import type { ItemStack } from './inventory.ts'
import { EYE_HEIGHT } from './constants.ts'
import { CLIMB_TIME, MOB_DEFS, MobType, POSE_AWAKE, POSE_CLIMB, POSE_HOLD, type Mob, type MobDef, type MobTypeId, type SimPlayer } from './mobs.ts'
import { skyfarerWares } from './oneblock.ts'
import { Gear } from './gear.ts'
import type { GameSession } from './session.ts'
import { sideIsle, type SideIsle } from './sideisles.ts'
import { fastTime, moonOf, newFastClock, type FastTime, type Moon } from './skyclock.ts'

/** who takes hold of players: the chance instead of a bite, how many of the victim's own blows make it let go, its pace with them */
export const GRABBERS: Record<number, { chance: number; need: number; pace: number }> = {
  [MobType.zombie]: { chance: 0.18, need: 2, pace: 1.5 },
  [MobType.mummy]: { chance: 0.2, need: 2, pace: 1.4 },
  [MobType.crawler]: { chance: 0.6, need: 3, pace: 1.9 },
  [MobType.watcher]: { chance: 0.5, need: 4, pace: 1.7 },
  [MobType.shroud]: { chance: 1, need: 3, pace: 2.2 },
  [MobType.double]: { chance: 0.4, need: 3, pace: 2 }
}
/** the victim's own blows count at most this often (s: a fast gun is no quicker out of it than a few good hits); what somebody else's counts */
const BLOW_EVERY = 0.3
const HELP_BLOW = 3
/** the drag to the edge never takes less than this, then it is over the edge, pulling, this long before the victim follows (s) */
const DRAG_LEAST = 4
const DANGLE = 2.4
/** how far out over the edge it goes, and down (blocks) */
const RIM_OUT = 0.95
const RIM_DOWN = 1.2
/** nobody is taken again so soon after getting free / after being thrown (s) */
const FREE_CALM = 12
/** no void within this many blocks to be dragged to: it only gnaws */
const DRAG_FAR = 14
/** below this a column is the void (VoxelWorld.groundY: -100) */
const VOID = -50
/** a climb over an edge (s) */
/** the Watcher: looked at within this far; how long it bears being looked at; how often it comes nearer unseen (s) */
const STARE_FAR = 48
const STARE_BEARS = 6
const BLINK_EVERY = 4
/** the calm round a player back from the dead (s), and how far round them the monsters go (blocks) */
export const HORROR_CALM = 8
export const HORROR_CLEAR = 6
/** the Double: from this night on; it pretends for so long at most, and shows itself this near (s, blocks) */
const DOUBLE_FROM = 2
const DOUBLE_ACTS = 26
const DOUBLE_NEAR = 2.3
/** monsters out at once at most, whatever the night (the Watcher comes on top) */
const MOST_OUT = 18
/** patches of grass the frost moon turns white, at most */
const MOST_FROST = 60
const CROPS = new Set(['wheat', 'carrot', 'potato', 'melon_slice', 'pumpkin'])

/** n: how many blows it has had of the `of` it takes */
export type Grab = { how: 'grab' | 'tug' | 'edge' | 'free' | 'fling' | 'gone'; m: number | null; n?: number; of?: number; dx?: number; dz?: number; at?: [number, number, number] }
/** from: where they were taken (freed over the void they are put back there) */
type Hold = { from: [number, number, number]; id: string; n: number; need: number; t: number; edge: { x: number; z: number; ox: number; oz: number } | null; at: number; tugAt: number; look: number; top?: number }
type Rise = { x: number; y: number; z: number; ox: number; oz: number; t: number; isle?: string; clawed: boolean }
/** a monster's own state here (Mob.haunt) */
export type Haunt = { hold?: Hold; rise?: Rise; stun?: number; mode?: number; t?: number; seen?: number; a?: number; guard?: string }

const HOSTILE_NIGHT: { type: MobTypeId; from: number; w: (n: number) => number }[] = [
  { type: MobType.zombie, from: 1, w: () => 10 },
  { type: MobType.crawler, from: 1, w: n => 4 + n },
  { type: MobType.skeleton, from: 2, w: () => 4 },
  { type: MobType.spider, from: 2, w: () => 4 },
  { type: MobType.shroud, from: 3, w: n => Math.min(6, 1 + n) },
  { type: MobType.boomer, from: 4, w: () => 1.5 }
]

export class Horror {
  constructor(session: GameSession) {
    this.s = session
    const sim = session.sim
    sim.horror = this
    // nothing spawns by the usual rules: the void has no caves and no herds
    sim.options.maxHostile = 0
    sim.options.maxPassive = 0
    sim.options.hostilePerWorld = 0
    if (!session.sky.fast) session.sky = newFastClock(session.time)
    this.gear = new Gear(session)
  }

  private s: GameSession
  /** the day and night now */
  readonly now: FastTime = { day: 1, night: false, left: 0 }
  moon: Moon = ''
  private wasNight = false
  private nextAt = 0
  private watcherAt = 0
  private slowTimer = 0
  private coldTimer = 0
  /** the meadow has had its animals */
  private stocked = false
  private restockDay = 0
  private wares: number[] = []
  private waresDay = 0
  private guardAt = new Map<string, number>()
  /** who is held: player id -> the monster's id */
  readonly held = new Map<string, number>()
  /** nobody is taken again before (sim time) */
  private calm = new Map<string, number>()
  /** players (keys) whose kit has come to this world */
  readonly kitted = new Set<string>()
  /** players (keys) who have had what everybody begins with */
  readonly begun = new Set<string>()
  /** players (keys): the kit they came with and its level (what it goes on giving: Perk) */
  private readonly perks = new Map<string, [kit: string, level: number]>()
  private doubleAt = 0
  /** grass turned white by the frost moon (x, y, z) */
  private frosted: [number, number, number][] = []
  private frostTimer = 0
  /** the modifiers: what is being chosen, whose vote is which, what holds now */
  private mods: ModView = { o: [], n: [0, 0, 0], left: 0, on: '' }
  private votes = new Map<string, number>()
  private nextVote = 25
  private giftTimer = 0
  /** the airdrops and the turrets */
  readonly gear: Gear

  // ------------------------------------------------------------ each tick

  tick(dt: number, players: SimPlayer[]) {
    const s = this.s
    // (a world from before the horror's clock)
    if (!s.sky.fast) s.sky = newFastClock(s.time)
    fastTime(s.sky, s.time, this.now)
    const night = this.now.night
    this.moon = night ? moonOf(this.now.day) : ''
    if (night !== this.wasNight) {
      this.wasNight = night
      if (night) {
        this.nextAt = s.sim.time + 12
        this.watcherAt = s.sim.time + 25
        this.doubleAt = s.sim.time + 30 + s.sim.random() * 45
      } else this.dawn()
    }
    // a holder that is gone some other way (blown up, cleared) lets go
    if (this.held.size)
      for (const [pid, id] of this.held) {
        if (s.sim.mobs.get(id)?.haunt?.hold?.id === pid) continue
        this.held.delete(pid)
        s.events.onGrab?.(pid, { how: 'gone', m: null })
      }
    if (night && s.sim.time >= this.nextAt) this.night(players)
    this.gear.pace = this.mods.on === 'airdrops' ? 3 : 1
    this.gear.tick(dt, players)
    this.choose(dt, players)
    this.frost(dt, players)
    if ((this.slowTimer -= dt) <= 0) {
      this.slowTimer = 3
      this.places(players)
    }
    if (this.moon === 'frost' && (this.coldTimer -= dt) <= 0) {
      this.coldTimer = 2
      for (const p of players) if (!p.dead && !p.creative && !this.lit(p.x, p.y - 1, p.z, 5)) s.sim.events.onEffect?.(p.id, 'slowness', 4, 0)
    }
  }

  // ------------------------------------------------------------ the modifiers

  get modView(): ModView {
    return { ...this.mods, left: Math.ceil(this.mods.left) }
  }
  /** the modifier that holds now ('' : none) */
  get mod() {
    return this.mods.on
  }

  /** three to choose from (one that holds now is not among them) */
  openVote() {
    const pool = MODIFIERS.filter(m => m.id !== this.mods.on).map(m => m.id)
    const o: string[] = []
    while (o.length < 3) o.push(pool.splice(Math.floor(this.s.sim.random() * pool.length), 1)[0])
    this.votes.clear()
    this.mods = { ...this.mods, o, n: [0, 0, 0], left: VOTE_TIME }
    this.nextVote = 0
    this.s.events.onMods?.(this.modView)
  }

  /** a player wants the i-th; they may change their mind while it is open */
  vote(playerId: string, i: unknown) {
    if (!this.mods.o.length || (i !== 0 && i !== 1 && i !== 2) || this.votes.get(playerId) === i) return
    this.votes.set(playerId, i)
    this.count()
    this.s.events.onMods?.(this.modView)
  }
  private count() {
    const n = [0, 0, 0]
    for (const v of this.votes.values()) n[v]++
    this.mods.n = n
  }

  private choose(dt: number, players: SimPlayer[]) {
    const m = this.mods
    if (this.nextVote > 0 && (this.nextVote -= dt) <= 0) this.openVote()
    if (m === this.mods && m.o.length) {
      m.left -= dt
      // (who has left has no say; everybody has chosen: no need to wait)
      for (const id of this.votes.keys())
        if (!players.some(p => p.id === id)) {
          this.votes.delete(id)
          this.count()
        }
      if (m.left <= 0 || (players.length > 0 && this.votes.size >= players.length)) {
        const best = Math.max(...m.n)
        const top = m.o.filter((_, i) => m.n[i] === best)
        // (nobody chose: nothing changes tonight)
        this.mods = { o: [], n: [0, 0, 0], left: 0, on: best ? top[Math.floor(this.s.sim.random() * top.length)] : '' }
        this.giftTimer = 0
        this.s.events.onMods?.(this.modView)
      }
    }
    const on = this.mods.on
    if ((on !== 'swift' && on !== 'mighty' && on !== 'leap' && on !== 'mend') || (this.giftTimer -= dt) > 0) return
    this.giftTimer = 8
    const give = this.s.sim.events.onEffect
    for (const p of players) {
      if (p.dead || p.creative) continue
      if (on === 'swift') give?.(p.id, 'speed', 30, 1)
      else if (on === 'mend') give?.(p.id, 'regeneration', 30, 0)
      else if (on === 'leap') {
        give?.(p.id, 'jump_boost', 30, 1)
        give?.(p.id, 'slow_falling', 30, 0)
      } else {
        give?.(p.id, 'strength', 30, 0)
        give?.(p.id, 'haste', 30, 1)
      }
    }
  }

  // ------------------------------------------------------------ what a kit goes on giving

  /** a kit came along (or the one that did has a higher level now) */
  learn(key: string, kit: string, level: number, fresh: boolean) {
    const had = this.perks.get(key)
    if (fresh ? KIT_BY_ID.has(kit) : had?.[0] === kit && level > had[1]) this.perks.set(key, [kit, level])
  }
  private perkOf(key: string): Perk | null {
    const k = this.perks.get(key)
    return (k && k[1] > 1 && KIT_BY_ID.get(k[0])?.perks[k[1] - 2]) || null
  }
  /** what a player's kit adds to what they dug */
  extra(p: SimPlayer, block: number, drops: ItemStack[]) {
    const k = this.perkOf(p.key ?? p.id)
    if (!k?.more || !drops.length) return
    const d = k.more === 'logs' ? (LOGS[block] ? drops[0] : undefined) : k.more === 'ores' ? (ORE_BLOCK[block] ? drops[0] : undefined) : drops.find(s => (k.more === 'stone' ? s.id === 'cobblestone' : CROPS.has(s.id)))
    if (d && d.count < 64 && this.s.sim.random() < (k.chance ?? 0)) d.count++
  }

  // ------------------------------------------------------------ the frost

  private frost(dt: number, players: SimPlayer[]) {
    if ((this.frostTimer -= dt) > 0) return
    const cold = this.moon === 'frost'
    this.frostTimer = cold ? 0.8 : 0.35
    const w = this.s.world
    if (!cold) {
      const at = this.frosted.pop()
      if (at && w.getBlock(at[0], at[1], at[2]) === B.snowy_grass) this.s.putBlock(at[0], at[1], at[2], B.grass_block)
      return
    }
    if (this.frosted.length >= MOST_FROST || !players.length) return
    const p = players[Math.floor(this.s.sim.random() * players.length)]
    for (let k = 0; k < 6; k++) {
      const x = Math.floor(p.x + (this.s.sim.random() - 0.5) * 22)
      const z = Math.floor(p.z + (this.s.sim.random() - 0.5) * 22)
      const y = w.topY(x, z)
      if (y < 1 || w.getBlock(x, y, z) !== B.grass_block || w.getBlock(x, y + 1, z) !== B.air || this.s.oneBlock?.atCell(x, y, z)) continue
      this.s.putBlock(x, y, z, B.snowy_grass)
      this.frosted.push([x, y, z])
      return
    }
  }

  private dawn() {
    this.openVote()
    // what the kits send each morning
    for (const p of this.s.players) {
      const gift = this.perkOf(p.key ?? p.id)?.dawn
      if (gift && !p.dead) this.s.gift(p, gift)
    }
    for (const m of this.s.sim.mobs.values()) {
      if (m.type !== MobType.watcher && m.type !== MobType.shroud && m.type !== MobType.double) continue
      this.release(m, 'free')
      this.vanish(m)
    }
  }

  private vanish(m: Mob) {
    this.s.sim.mobs.delete(m.id)
    this.s.events.onSpell?.('poof', m.x, m.y + MOB_DEFS[m.type].height * 0.5, m.z)
  }

  /** the night sends one more (or not yet: as many as it may already) */
  private night(players: SimPlayer[]) {
    const sim = this.s.sim
    const n = this.now.day
    const alive = players.filter(p => !p.dead && !p.creative)
    const blood = this.moon === 'blood'
    const some = Math.max(1, alive.length)
    // (the modifiers: half as many, twice as many)
    const crowd = this.mods.on === 'calm' ? 0.5 : this.mods.on === 'horde' ? 2 : 1
    this.nextAt = sim.time + (Math.max(5, 22 - 2 * n) / (1 + 0.35 * (some - 1)) / crowd) * (blood ? 0.5 : 1) * (0.8 + sim.random() * 0.4)
    if (!alive.length) return
    let have = 0
    let watcher = false
    let double = false
    for (const m of sim.mobs.values()) {
      if (m.type === MobType.double) double = true
      if (m.type === MobType.watcher) watcher = true
      else if (MOB_DEFS[m.type].hostile && !m.haunt?.guard && !m.wyrm) have++
    }
    if (!watcher && sim.time >= this.watcherAt) {
      const p = alive[Math.floor(sim.random() * alive.length)]
      if (this.sendWatcher(p)) this.watcherAt = sim.time + 40
    }
    if (!double && have < MOST_OUT && n >= DOUBLE_FROM && sim.time >= this.doubleAt) {
      const p = alive[Math.floor(sim.random() * alive.length)]
      const sent = this.sendDouble(p)
      if (sent) have++
      this.doubleAt = sim.time + (sent ? 75 : 10)
    }
    const most = Math.min(14, Math.min(3 + n, 10) + 2 * (some - 1))
    if (have >= Math.min(MOST_OUT, Math.round(most * (blood ? 1.5 : 1) * (crowd > 1 ? 1.5 : crowd)))) return
    const p = alive[Math.floor(sim.random() * alive.length)]
    if (sim.isSafe(p.id)) return
    this.send(this.pick(n), p, undefined, !blood)
  }

  private pick(n: number): MobTypeId {
    const list = HOSTILE_NIGHT
    let total = this.moon === 'frost' ? 8 : 0
    for (const c of list) if (n >= c.from) total += c.w(n)
    let r = this.s.sim.random() * total
    for (const c of list) {
      if (n < c.from) continue
      r -= c.w(n)
      if (r <= 0) return c.type
    }
    return MobType.frost_skeleton
  }

  /**
   * One monster for a player: over an edge of the ground they stand on, or (a shroud) down from the
   * dark. No edge to climb (still on the first few blocks): a shroud comes instead. False: none came.
   */
  send(type: MobTypeId, p: SimPlayer, isle?: string, mindLight = false) {
    const sim = this.s.sim
    const at = type === MobType.shroud ? null : this.edgeNear(p, mindLight)
    if (at === 'lit') return false
    if (!at) {
      const a = sim.random() * Math.PI * 2
      const m = sim.spawnMob(MobType.shroud, p.x + Math.cos(a) * 22, p.y + 7, p.z + Math.sin(a) * 22)
      m.isle = isle
      m.target = p.id
      return true
    }
    const h = MOB_DEFS[type].height
    const m = sim.spawnMob(type, at.x + 0.5 + at.ox * 0.95, at.y + 1 - h - 1.6, at.z + 0.5 + at.oz * 0.95)
    m.isle = isle
    m.target = p.id
    m.ry = Math.atan2(-at.ox, -at.oz)
    m.haunt = { rise: { ...at, t: 0, clawed: false } }
    m.pose = POSE_CLIMB
    return true
  }

  /**
   * The edge a monster climbs over to a player: straight out from them in a few directions, the last
   * ground before the void (at least 2 blocks from them; onto a roof or a wall if it stands on the edge).
   * A dark one first; all of them lit: 'lit' three times in four. Null: no edge there.
   */
  private edgeNear(p: SimPlayer, mindLight: boolean): { x: number; y: number; z: number; ox: number; oz: number } | 'lit' | null {
    const sim = this.s.sim
    const w = sim.world
    const feet = Math.floor(p.y - EYE_HEIGHT + 0.1)
    let lit: { x: number; y: number; z: number; ox: number; oz: number } | null = null
    for (let k = 0; k < 10; k++) {
      const a = sim.random() * Math.PI * 2
      const dx = Math.sin(a)
      const dz = Math.cos(a)
      let lx = Math.floor(p.x)
      let lz = Math.floor(p.z)
      for (let d = 0.5; d < 18; d += 0.5) {
        const x = Math.floor(p.x + dx * d)
        const z = Math.floor(p.z + dz * d)
        if (x === lx && z === lz) continue
        if (w.groundY(x, z, feet + 2) > VOID) {
          lx = x
          lz = z
          continue
        }
        // over the void: the block before it is the edge, climbed from the side the way goes out
        if (Math.hypot(lx + 0.5 - p.x, lz + 0.5 - p.z) < 2) break
        const ox = Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) : 0
        const oz = ox ? 0 : Math.sign(dz)
        if (w.groundY(lx + ox, lz + oz, feet + 2) > VOID) break
        const y = w.topY(lx, lz)
        if (y < feet - 6 || y > feet + 5 || w.isSolid(lx, y + 1, lz) || w.isSolid(lx, y + 2, lz) || w.getBlock(lx, y, lz) === B.unloaded) break
        const at = { x: lx, y, z: lz, ox, oz }
        if (!mindLight || !this.lit(lx, y + 1, lz, 6)) return at
        lit = at
        break
      }
    }
    if (!lit) return null
    return sim.random() < 0.75 ? 'lit' : lit
  }

  /** the Double: over an edge like anybody who fell and got back up. False: no edge near */
  sendDouble(p: SimPlayer) {
    const at = this.edgeNear(p, false)
    if (!at || at === 'lit') return false
    const h = MOB_DEFS[MobType.double].height
    const m = this.s.sim.spawnMob(MobType.double, at.x + 0.5 + at.ox * 0.95, at.y + 1 - h - 1.6, at.z + 0.5 + at.oz * 0.95)
    m.target = p.id
    m.ry = Math.atan2(-at.ox, -at.oz)
    m.haunt = { rise: { ...at, t: 0, clawed: true }, mode: 0, t: 0 }
    return true
  }

  /** a bright light within r blocks */
  private lit(px: number, py: number, pz: number, r: number) {
    const w = this.s.sim.world
    const x = Math.floor(px)
    const y = Math.floor(py)
    const z = Math.floor(pz)
    for (let dy = -3; dy <= 4; dy++)
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) if (LIGHT_EMIT[w.getBlock(x + dx, y + dy, z + dz)] >= 10) return true
    return false
  }

  /** the Watcher takes up a place far off, on something to stand on that the player can see (a side island, the island's far end) */
  private sendWatcher(p: SimPlayer) {
    const seed = this.s.world.seed
    if (seed === undefined) return false
    const sim = this.s.sim
    let best: { x: number; y: number; z: number } | null = null
    let bestD = 1e9
    for (const kind of ['meadow', 'grove', 'stall', 'graves'] as const) {
      const i = sideIsle(seed, kind)
      const at = this.standOn(i, p, 9)
      if (!at) continue
      const d = Math.hypot(at.x - p.x, at.z - p.z) + sim.random() * 14
      if (d < bestD) {
        bestD = d
        best = at
      }
    }
    if (!best) return false
    const m = sim.spawnMob(MobType.watcher, best.x + 0.5, best.y, best.z + 0.5)
    m.haunt = { mode: 0, t: 0, seen: 0 }
    m.target = p.id
    m.ry = Math.atan2(p.x - m.x, p.z - m.z)
    return true
  }

  /** an open place on a side island at least `off` blocks from every player near (null: none, or its land is not loaded) */
  private standOn(i: SideIsle, p: SimPlayer | null, off: number, tall = 3) {
    const sim = this.s.sim
    const w = sim.world
    for (let k = 0; k < 12; k++) {
      const x = i.x + Math.round((sim.random() * 2 - 1) * (i.r - 1))
      const z = i.z + Math.round((sim.random() * 2 - 1) * (i.r - 1))
      if (w.getBlock(x, 0, z) === B.unloaded) return null
      const y = w.topY(x, z)
      if (y < i.y || y > i.y + 3) continue
      let free = true
      for (let h = 1; h <= tall; h++) if (w.isSolid(x, y + h, z)) free = false
      if (!free || w.getBlock(x, y + 1, z) === B.lava || w.getBlock(x, y, z) === B.lava) continue
      if (p && Math.hypot(p.x - x, p.z - z) < off) continue
      return { x, y: y + 1, z }
    }
    return null
  }

  // ------------------------------------------------------------ the side islands

  /** (every 3 s) the meadow's animals, the stall's trader, the guards */
  private places(players: SimPlayer[]) {
    const s = this.s
    const sim = s.sim
    const seed = s.world.seed
    if (seed === undefined) return
    const meadow = sideIsle(seed, 'meadow')
    const ready = s.world.getBlock(meadow.x, 0, meadow.z) !== B.unloaded
    if (ready && !this.stocked) {
      this.stocked = true
      this.restockDay = this.now.day
      for (const [t, n] of [[MobType.cow, 2], [MobType.sheep, 2], [MobType.pig, 2], [MobType.chicken, 3], [MobType.horse, 1], [MobType.wolf, 1], [MobType.cat, 1]] as const) for (let k = 0; k < n; k++) this.animal(meadow, t)
    } else if (ready && !this.now.night && this.now.day > this.restockDay) {
      // each morning a couple more if they were nearly all taken or eaten
      this.restockDay = this.now.day
      let have = 0
      for (const m of sim.mobs.values()) if (m.keep && !m.town && Math.abs(m.x - meadow.x) <= meadow.r + 2 && Math.abs(m.z - meadow.z) <= meadow.r + 2) have++
      const kinds = [MobType.cow, MobType.sheep, MobType.pig, MobType.chicken] as const
      if (have < 5) {
        const t = kinds[Math.floor(sim.random() * kinds.length)]
        this.animal(meadow, t)
        this.animal(meadow, t)
      }
    }
    // the trader: by day, while somebody is about
    const stall = sideIsle(seed, 'stall')
    let trader: Mob | null = null
    for (const m of sim.mobs.values()) if (m.type === MobType.peddler && Math.abs(m.x - stall.x) < 8 && Math.abs(m.z - stall.z) < 8) trader = m
    if (this.now.night) {
      if (trader) this.vanish(trader)
    } else if (!trader && this.anyNear(players, stall, 60) && s.world.getBlock(stall.x, 0, stall.z) !== B.unloaded) {
      if (this.waresDay !== this.now.day) {
        this.waresDay = this.now.day
        let stage = 1
        let cycle = 1
        for (const i of s.oneBlock?.islands.values() ?? []) {
          stage = Math.max(stage, i.top)
          cycle = Math.max(cycle, i.cycle)
        }
        this.wares = skyfarerWares(stage, cycle, sim.random)
      }
      const m = sim.spawnMob(MobType.peddler, stall.x + 0.5, stall.y + 1, stall.z + 0.5)
      m.town!.isle = true
      m.town!.wares = [...this.wares]
    }
    this.guard(players, sideIsle(seed, 'graves'), this.now.night ? [MobType.zombie, MobType.zombie, MobType.crawler] : [MobType.mummy])
    this.guard(players, sideIsle(seed, 'fort'), [MobType.skeleton, MobType.skeleton, MobType.skeleton, MobType.ashen_husk])
    this.guard(players, sideIsle(seed, 'temple'), this.now.night ? [MobType.voidstalker, MobType.voidstalker, MobType.shroud] : [MobType.voidstalker])
  }

  private anyNear(players: SimPlayer[], i: SideIsle, d: number) {
    return players.some(p => !p.dead && Math.hypot(p.x - i.x, p.z - i.z) < d)
  }

  private animal(i: SideIsle, type: MobTypeId) {
    const at = this.standOn(i, null, 0, 2)
    if (!at) return
    const m = this.s.sim.spawnMob(type, at.x + 0.5, at.y, at.z + 0.5)
    m.keep = true
  }

  /** the ones that wait on an island for whoever comes: back a while after they were all beaten */
  private guard(players: SimPlayer[], i: SideIsle, kinds: MobTypeId[]) {
    const sim = this.s.sim
    if (!this.anyNear(players, i, i.r + 22)) return
    let have = 0
    for (const m of sim.mobs.values()) if (m.haunt?.guard === i.kind) have++
    if (have) {
      this.guardAt.set(i.kind, sim.time + 90)
      return
    }
    if (sim.time < (this.guardAt.get(i.kind) ?? 0)) return
    const near = players.find(p => Math.hypot(p.x - i.x, p.z - i.z) < i.r + 22) ?? null
    let came = 0
    for (const t of kinds) {
      const at = this.standOn(i, near, 6)
      if (!at) continue
      const m = sim.spawnMob(t, at.x + 0.5, at.y, at.z + 0.5)
      m.isle = `#${i.kind}`
      m.haunt = { guard: i.kind }
      came++
    }
    if (came) this.guardAt.set(i.kind, sim.time + 90)
  }

  // ------------------------------------------------------------ taken

  /** a monster's bite: does it take hold instead? (MobSim.bite) */
  bite(mob: Mob, target: SimPlayer) {
    const g = GRABBERS[mob.type]
    if (!g || mob.haunt?.hold || this.held.has(target.id) || this.s.sim.time < (this.calm.get(target.id) ?? 0)) return false
    if (this.s.sim.random() >= g.chance || this.s.guarding(target, mob.x, mob.z) || this.s.sim.ridden(target.id)) return false
    this.take(mob, target)
    return true
  }

  private take(mob: Mob, target: SimPlayer) {
    const h = (mob.haunt ??= {})
    h.hold = { from: [target.x, target.y - EYE_HEIGHT, target.z], id: target.id, n: 0, need: GRABBERS[mob.type].need, t: 0, edge: mob.type === MobType.shroud ? null : this.wayOut(mob), at: -1, tugAt: 0, look: 0 }
    mob.pose = (mob.pose ?? 0) | POSE_HOLD
    this.held.set(target.id, mob.id)
    this.s.events.onSpell?.('grab', mob.x, mob.y + 1, mob.z)
    this.s.events.onGrab?.(target.id, { how: 'grab', m: mob.id, n: 0, of: h.hold.need })
  }

  /** the nearest edge it can drag somebody to: straight there, no wall or fence between (null: walled in) */
  private wayOut(mob: Mob): Hold['edge'] {
    const sim = this.s.sim
    const w = sim.world
    let best: Hold['edge'] = null
    let bestD = 1e9
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2
      const dx = Math.sin(a)
      const dz = Math.cos(a)
      let lx = Math.floor(mob.x)
      let lz = Math.floor(mob.z)
      let y = Math.floor(mob.y + 0.01)
      for (let d = 0.4; d < DRAG_FAR && d < bestD; d += 0.4) {
        const x = Math.floor(mob.x + dx * d)
        const z = Math.floor(mob.z + dz * d)
        if (x === lx && z === lz) continue
        const g = w.groundY(x, z, y + 1) + 1
        if (g < VOID) {
          bestD = d
          best = { x: lx + 0.5 + dx * 0.25, z: lz + 0.5 + dz * 0.25, ox: dx, oz: dz }
          break
        }
        if (g - y > 1 || y - g > 3 || w.isSolid(x, g, z) || w.isSolid(x, g + 1, z) || (g > y && sim.tall(w.getBlock(x, g - 1, z))) || sim.noStand?.(x, g - 1, z)) break
        lx = x
        lz = z
        y = g
      }
    }
    return best
  }

  /** lets go: the victim got free, was thrown, or it died */
  release(mob: Mob, how: 'free' | 'fling' | 'gone', dx = 0, dz = 0) {
    const hold = mob.haunt?.hold
    if (!hold) return
    mob.haunt!.hold = undefined
    mob.pose = (mob.pose ?? 0) & ~POSE_HOLD
    this.held.delete(hold.id)
    const sim = this.s.sim
    this.calm.set(hold.id, sim.time + FREE_CALM)
    if (this.calm.size > 32) for (const [k, t] of this.calm) if (t < sim.time) this.calm.delete(k)
    this.s.events.onGrab?.(hold.id, { how, m: null, dx, dz, ...(how !== 'fling' && mob.type === MobType.shroud && sim.world.groundY(Math.floor(mob.x), Math.floor(mob.z), mob.y + 0.5) < VOID ? { at: hold.from } : {}) })
    this.s.events.onSpell?.(how === 'fling' ? 'fling' : 'free', mob.x, mob.y + 1, mob.z)
    if (how === 'free') {
      mob.haunt!.stun = 2.2
      mob.haunt!.mode = 0
      mob.haunt!.t = 0
    }
  }

  /** a blow or a shot landed on the one that holds somebody: enough of them and it lets go */
  private loosen(mob: Mob, hold: Hold, by: string) {
    if (by === hold.id) {
      if (this.s.sim.time - hold.tugAt < BLOW_EVERY) return
      hold.tugAt = this.s.sim.time
      hold.n++
    } else hold.n += HELP_BLOW
    if (hold.n >= hold.need) this.release(mob, 'free')
    else this.s.events.onGrab?.(hold.id, { how: 'tug', m: mob.id, n: hold.n, of: hold.need })
  }

  /** a player's blow landed on it (MobSim.hurtMob): a climber falls back into the dark, a grip loosens. True: gone */
  hit(mob: Mob, by: string, knock: number) {
    const h = mob.haunt
    if (!h) return false
    if (h.rise && knock > 0 && by) {
      const r = h.rise
      this.s.sim.mobs.delete(mob.id)
      this.s.events.onSpell?.('knocked', r.x + 0.5 + r.ox, r.y + 1, r.z + 0.5 + r.oz)
      this.s.sim.spawnOrbs(r.x + 0.5, r.y + 1.2, r.z + 0.5, 3)
      this.s.sim.events.onKill?.(by, mob.type)
      return true
    }
    if ((mob.type === MobType.mimic || mob.type === MobType.double) && !h.mode) this.wake(mob)
    if (h.hold && by) this.loosen(mob, h.hold, by)
    return false
  }

  private wake(mob: Mob) {
    ;(mob.haunt ??= {}).mode = 1
    mob.pose = (mob.pose ?? 0) | POSE_AWAKE
    mob.attackCd = 0.5
    this.s.events.onSpell?.(mob.type === MobType.double ? 'double' : 'mimic', mob.x, mob.y + 0.8, mob.z)
  }

  // ------------------------------------------------------------ each monster

  /**
   * A monster's tick before its own rules (MobSim.tickMob). 0: its own rules go on; 1: its move is set
   * here (walking and gravity go on); 2: all done.
   */
  step(mob: Mob, def: MobDef, dt: number, prey: SimPlayer[], players: SimPlayer[]): 0 | 1 | 2 {
    const h = mob.haunt
    if (h) {
      if (h.rise) return this.climb(mob, def, h.rise, dt)
      if (h.hold) return this.drag(mob, def, h, h.hold, dt, players)
      if (h.stun && h.stun > 0) {
        h.stun -= dt
        return def.ai === 'shroud' ? 2 : 1
      }
    }
    if (def.ai === 'watcher') return this.watch(mob, dt, prey, players)
    if (def.ai === 'shroud') return this.swoop(mob, def, dt, prey)
    if (def.ai === 'mimic') return this.lurk(mob, prey)
    if (def.ai === 'double') return this.pretend(mob, prey, dt)
    return 0
  }

  private climb(mob: Mob, def: MobDef, r: Rise, dt: number): 2 {
    const sim = this.s.sim
    r.t += dt
    const k = r.t / CLIMB_TIME
    // the block it holds on to was taken away: down it goes
    if (!sim.world.isSolid(r.x, r.y, r.z)) {
      sim.mobs.delete(mob.id)
      return 2
    }
    const top = r.y + 1
    if (k >= 1) {
      mob.haunt!.rise = undefined
      mob.pose = (mob.pose ?? 0) & ~POSE_CLIMB
      mob.x = r.x + 0.5
      mob.y = top
      mob.z = r.z + 0.5
      mob.vy = 0
      mob.fallFrom = undefined
      return 2
    }
    // up out of the dark, a wait with only the claws over the edge, then the rest of it
    const hang = top - def.height + 0.15
    const out = k < 0.7 ? 0.95 : 0.95 * (1 - (k - 0.7) / 0.3)
    mob.y = k < 0.4 ? hang - 1.6 * (1 - k / 0.4) : k < 0.7 ? hang : hang + (top - hang) * ((k - 0.7) / 0.3)
    mob.x = r.x + 0.5 + r.ox * out
    mob.z = r.z + 0.5 + r.oz * out
    mob.vy = 0
    if (!r.clawed && k >= 0.35) {
      r.clawed = true
      this.s.events.onSpell?.('claw', r.x + 0.5 + r.ox * 0.4, top, r.z + 0.5 + r.oz * 0.4)
    }
    return 2
  }

  /** with somebody by the leg: to the edge, down over it, and they after it (or, walled in, it gnaws at them) */
  private drag(mob: Mob, def: MobDef, h: Haunt, hold: Hold, dt: number, players: SimPlayer[]): 1 | 2 {
    const sim = this.s.sim
    let p: SimPlayer | null = null
    for (const q of players) if (q.id === hold.id) p = q
    if (!p || p.dead || p.creative) {
      this.release(mob, 'gone')
      return 1
    }
    hold.t += dt
    const g = GRABBERS[mob.type]
    if (def.ai === 'shroud') {
      // up, then away over the dark, and it lets go
      const w = sim.world
      if (!hold.edge) {
        const out = this.wayOut(mob)
        hold.edge = out ?? { x: mob.x, z: mob.z, ox: Math.sin(mob.ry), oz: Math.cos(mob.ry) }
      }
      const e = hold.edge
      const up = hold.t < 1.6 ? 1.9 : 0
      const ok = !sim.flyBlocked(mob, mob.x, mob.y + up * dt + 0.1, mob.z)
      if (ok) mob.y += up * dt
      const pace = hold.t < 0.8 ? 0 : g.pace
      const nx = mob.x + e.ox * pace * dt
      const nz = mob.z + e.oz * pace * dt
      if (!sim.flyBlocked(mob, nx, mob.y, nz)) {
        mob.x = nx
        mob.z = nz
      } else hold.edge = { ...e, ox: -e.oz, oz: e.ox }
      if (pace) mob.ry = Math.atan2(hold.edge.ox, hold.edge.oz)
      if (w.groundY(Math.floor(mob.x), Math.floor(mob.z), mob.y + 0.5) < VOID && hold.t > DRAG_LEAST) {
        if (hold.at < 0) {
          hold.at = 0
          this.s.events.onGrab?.(hold.id, { how: 'edge', m: mob.id, n: hold.n, of: hold.need })
        }
        if ((hold.at += dt) >= DANGLE) {
          this.release(mob, 'fling', e.ox * 0.4, e.oz * 0.4)
          h.mode = 0
          h.t = 0
        }
      } else if (hold.t > 14) this.release(mob, 'free')
      return 2
    }
    const e = hold.edge
    if (!e) {
      if (mob.attackCd <= 0) {
        mob.attackCd = 1.6
        sim.events.onHurt(hold.id, 1, mob.x, mob.z, 'melee', mob.id)
      }
      // somebody took the wall down
      if (hold.t - hold.look > 2) {
        hold.look = hold.t
        hold.edge = this.wayOut(mob)
      }
      return 1
    }
    const dx = e.x - mob.x
    const dz = e.z - mob.z
    const d = Math.hypot(dx, dz)
    // (it walks backwards: its face to the one it drags)
    mob.ry = Math.atan2(-e.ox, -e.oz)
    if (hold.at < 0 && d > 0.3 && hold.t < 14) {
      const pace = Math.min(g.pace, Math.max(0.35, d / Math.max(0.3, DRAG_LEAST - hold.t)))
      sim.toward(mob, e.x, e.z, pace / def.speed)
      // stuck on something for a second: another way
      if (hold.t - hold.look > 1) {
        hold.look = hold.t
        if (hold.at === -1) hold.at = -2 - d
        else if (hold.at <= -2 && -2 - hold.at - d < 0.15) {
          hold.edge = this.wayOut(mob)
          hold.at = -1
        } else hold.at = -2 - d
      }
      return 1
    }
    if (hold.at < 0) {
      if (hold.t < DRAG_LEAST) return 1
      hold.at = 0
      hold.top = mob.y
      this.s.events.onGrab?.(hold.id, { how: 'edge', m: mob.id, n: hold.n, of: hold.need })
    }
    hold.at += dt
    // over the edge itself, then down, its head and its hands still up here (struck now, it falls)
    const k = Math.min(1, hold.at / DANGLE)
    const out = Math.min(1, k * 2.6) * RIM_OUT
    mob.x = e.x + e.ox * out
    mob.z = e.z + e.oz * out
    mob.y = hold.top! - Math.max(0, (k - 0.3) / 0.7) * RIM_DOWN
    mob.vy = 0
    mob.fallFrom = undefined
    if (k >= 1) {
      this.release(mob, 'fling', e.ox, e.oz)
      if (mob.type === MobType.watcher) this.leave(mob, 25)
    }
    return 2
  }

  /** does somebody look at it (within STARE_FAR, about 40 degrees of the way they face, nothing between) */
  private watched(mob: Mob, players: SimPlayer[]) {
    for (const p of players) {
      if (p.dead) continue
      const dx = mob.x - p.x
      const dz = mob.z - p.z
      const d = Math.hypot(dx, dz)
      if (d > STARE_FAR) continue
      if (d > 0.5 && (dx * Math.sin(p.ry ?? 0) + dz * Math.cos(p.ry ?? 0)) / d < 0.75) continue
      if (this.s.sim.canSee(mob, p, MOB_DEFS[mob.type].height - 0.4)) return true
    }
    return false
  }

  private leave(mob: Mob, away: number) {
    this.watcherAt = this.s.sim.time + away
    this.vanish(mob)
  }

  private watch(mob: Mob, dt: number, prey: SimPlayer[], players: SimPlayer[]): 1 | 2 {
    const sim = this.s.sim
    const h = (mob.haunt ??= {})
    const p = sim.nearest(mob, prey, 70)
    if (!p) return 1
    mob.target = p.id
    const d = Math.hypot(p.x - mob.x, p.z - mob.z)
    if (this.watched(mob, players)) {
      // it does not move while looked at; stared at long enough from afar, it is suddenly not there
      if (!h.mode) this.s.events.onSpell?.('stare', mob.x, mob.y + 3, mob.z)
      h.mode = 1
      h.t = 0
      h.seen = (h.seen ?? 0) + dt
      if (h.seen > STARE_BEARS && d > 7) {
        this.leave(mob, 20 + sim.random() * 15)
        return 2
      }
      return 1
    }
    h.mode = 0
    h.t = (h.t ?? 0) + dt
    mob.ry = Math.atan2(p.x - mob.x, p.z - mob.z)
    // the first night it only stands there
    if (this.now.day <= 1 && d < 30) return 1
    if (d < 11 && Math.abs(p.y - EYE_HEIGHT - mob.y) < 5) {
      if (d > 1.5) sim.chase(mob, p)
      else if (mob.attackCd <= 0) {
        if (!this.bite(mob, p)) {
          sim.strike(mob, p)
          this.leave(mob, 25)
          return 2
        }
      }
      return 1
    }
    if (h.t >= BLINK_EVERY) {
      h.t = 0
      this.nearer(mob, p, d)
    }
    return 1
  }

  /** unseen, it stands nearer: something to stand on between it and the player (never right beside them) */
  private nearer(mob: Mob, p: SimPlayer, d: number) {
    const sim = this.s.sim
    const w = sim.world
    const feet = Math.floor(p.y - EYE_HEIGHT + 0.1)
    for (let k = 0; k < 14; k++) {
      const r = Math.max(5, d * (0.35 + sim.random() * 0.4))
      const a = Math.atan2(mob.x - p.x, mob.z - p.z) + (sim.random() - 0.5) * 2.4
      const x = Math.floor(p.x + Math.sin(a) * r)
      const z = Math.floor(p.z + Math.cos(a) * r)
      const y = w.groundY(x, z, feet + 5)
      if (y < VOID || y >= 250 || w.isSolid(x, y + 1, z) || w.isSolid(x, y + 2, z) || w.isSolid(x, y + 3, z)) continue
      mob.x = x + 0.5
      mob.y = y + 1
      mob.z = z + 0.5
      mob.path = undefined
      return
    }
  }

  /** the Shroud: round and round overhead, then down at somebody */
  private swoop(mob: Mob, def: MobDef, dt: number, prey: SimPlayer[]): 2 {
    const sim = this.s.sim
    const h = (mob.haunt ??= {})
    const p = sim.nearest(mob, prey, 60)
    if (!p) return 2
    mob.target = p.id
    h.t = (h.t ?? 0) + dt
    h.a = (h.a ?? mob.id) + dt * 0.8
    let tx = p.x
    let ty = p.y - 1.2
    let tz = p.z
    let pace = def.speed
    if (!h.mode) {
      tx += Math.sin(h.a) * 8
      tz += Math.cos(h.a) * 8
      ty = p.y + 4.5
      if (h.t > 4 && mob.attackCd <= 0 && sim.canSee(mob, p)) {
        h.mode = 1
        h.t = 0
        this.s.events.onSpell?.('screech', mob.x, mob.y + 1, mob.z)
      }
    } else {
      pace *= 1.6
      if (h.t > 3.5) {
        h.mode = 0
        h.t = 0
      }
    }
    const dx = tx - mob.x
    const dy = ty - mob.y
    const dz = tz - mob.z
    const d = Math.hypot(dx, dy, dz) || 1
    const step = Math.min(d, pace * dt)
    const nx = mob.x + (dx / d) * step
    const ny = mob.y + (dy / d) * step
    const nz = mob.z + (dz / d) * step
    if (!sim.flyBlocked(mob, nx, mob.y, nz)) {
      mob.x = nx
      mob.z = nz
    }
    if (!sim.flyBlocked(mob, mob.x, ny, mob.z)) mob.y = ny
    mob.ry = Math.atan2(p.x - mob.x, p.z - mob.z)
    if (h.mode && Math.hypot(p.x - mob.x, p.z - mob.z) < 1.3 && Math.abs(p.y - 0.9 - mob.y) < 2) {
      if (!this.bite(mob, p)) sim.strike(mob, p)
      mob.attackCd = 3
      h.mode = 0
      h.t = 0
    }
    return 2
  }

  /** the Mimic: a chest, until somebody is beside it */
  private lurk(mob: Mob, prey: SimPlayer[]): 0 | 1 {
    const h = (mob.haunt ??= {})
    if (!h.mode) {
      mob.ry = Math.round(mob.ry / (Math.PI / 2)) * (Math.PI / 2)
      const p = this.s.sim.nearest(mob, prey, 2.2)
      if (!p) return 1
      this.wake(mob)
    }
    const p = this.s.sim.nearest(mob, prey, 18)
    if (!p) return 1
    const d = Math.hypot(p.x - mob.x, p.z - mob.z)
    mob.ry = Math.atan2(p.x - mob.x, p.z - mob.z)
    if (d > 1.2) this.s.sim.chase(mob, p)
    else if (mob.attackCd <= 0 && Math.abs(p.y - EYE_HEIGHT - mob.y) <= 2) this.s.sim.strike(mob, p)
    return 1
  }

  /** the Double: comes over, stands about a few steps away, a hop now and then; then it is beside somebody */
  private pretend(mob: Mob, prey: SimPlayer[], dt: number): 1 {
    const sim = this.s.sim
    const h = (mob.haunt ??= {})
    const p = sim.nearest(mob, prey, 40)
    if (!p) return 1
    mob.target = p.id
    const d = Math.hypot(p.x - mob.x, p.z - mob.z)
    mob.ry = Math.atan2(p.x - mob.x, p.z - mob.z)
    if (!h.mode) {
      h.t = (h.t ?? 0) + dt
      if ((d < DOUBLE_NEAR && h.t > 3) || h.t > DOUBLE_ACTS) {
        this.wake(mob)
        return 1
      }
      // (first it keeps its distance, then it wants to be nearer)
      if (d > (h.t < 11 ? 5.5 : 1.6)) sim.toward(mob, p.x, p.z, h.t < 11 ? 0.8 : 0.55)
      else if (sim.random() < dt * 0.35 && Math.abs(mob.vy) < 0.01) mob.vy = 6.5
      return 1
    }
    if (d > 1.3) sim.chase(mob, p)
    else if (mob.attackCd <= 0 && Math.abs(p.y - EYE_HEIGHT - mob.y) <= 2 && !this.bite(mob, p)) sim.strike(mob, p)
    return 1
  }

  // ------------------------------------------------------------ the save

  toJSON() {
    return { st: this.stocked, rd: this.restockDay, kt: [...this.kitted], bg: [...this.begun], pk: [...this.perks].map(([k, v]) => [k, ...v]), md: this.mods.on, nv: Math.ceil(this.nextVote), fr: this.frosted, g: this.gear.toJSON() }
  }
  load(data: unknown) {
    const d = (data ?? {}) as { st?: unknown; rd?: unknown; kt?: unknown; bg?: unknown; g?: unknown; pk?: unknown; md?: unknown; nv?: unknown; fr?: unknown }
    this.stocked = d.st === true
    if (Number.isInteger(d.rd)) this.restockDay = d.rd as number
    if (Array.isArray(d.kt)) for (const k of d.kt.slice(0, 64)) if (typeof k === 'string') this.kitted.add(k)
    if (Array.isArray(d.bg)) for (const k of d.bg.slice(0, 64)) if (typeof k === 'string') this.begun.add(k)
    if (Array.isArray(d.pk)) for (const v of d.pk.slice(0, 64)) if (Array.isArray(v) && typeof v[0] === 'string' && KIT_BY_ID.has(v[1]) && (v[2] === 1 || v[2] === 2 || v[2] === 3)) this.perks.set(v[0], [v[1], v[2]])
    if (typeof d.md === 'string' && MODIFIERS.some(m => m.id === d.md)) this.mods.on = d.md
    // (nothing being chosen when it was saved: not before the next morning)
    if (Number.isInteger(d.nv)) this.nextVote = Math.max(0, Math.min(60, d.nv as number))
    if (Array.isArray(d.fr)) for (const v of d.fr.slice(0, MOST_FROST)) if (Array.isArray(v) && v.length === 3 && v.every(Number.isInteger)) this.frosted.push(v as [number, number, number])
    if (d.g) this.gear.load(d.g)
  }
}
