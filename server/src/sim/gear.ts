/**
 * Help in the One Block horror (belongs to Horror, which ticks it):
 *
 * - Airdrops: a crate under a balloon comes down near a player, the first a little after the world begins,
 *   then every few minutes, or when somebody lights a flare. It lands on solid ground close by and is opened
 *   by a press or by breaking it (session.ts openCrate); what is in it grows with the days.
 * - Turrets: a block that shoots the nearest monster it can see. It has a magazine of its own, filled from
 *   the ammunition of whoever uses it; a monster it brings down counts for the player who put it up.
 *
 * - Gun balloons: now and then a balloon hangs over the island with a gun under it, for two minutes. A jump
 *   to it or a shot at the balloon, and the gun is theirs (grab, shotAt).
 *
 * What the browsers draw (balloons, heads, rounds) goes out as one small message when something changed.
 */
import { B, REPLACEABLE } from './blocks.ts'
import { EYE_HEIGHT, HEIGHT } from './constants.ts'
import { GUNS, balloonGun, type GunData } from './content/data/guns.ts'
import { rayBlock, rayBox } from './guns.ts'
import { MOB_DEFS, MobType, type Mob, type SimPlayer } from './mobs.ts'
import type { GameSession } from './session.ts'

/** how long a crate is in the air, and how high it begins (s, blocks) */
export const DROP_TIME = 14
export const DROP_HEIGHT = 34
/** the first one, and the time between them (s) */
const FIRST_DROP = 60
const DROP_EVERY = 150
/** in the air or waiting to be opened, at most */
const MOST_DROPS = 3
const VOID = -50
/** the gun balloon: the first, the time between them, how long it stays (s) */
const FIRST_BALLOON = 100
const BALLOON_EVERY = 210
export const BALLOON_STAYS = 120
/** the gun hangs this high over the ground, the balloon's middle this much over the gun; how wide the balloon is */
export const BALLOON_GUN = 2.7
export const BALLOON_UP = 2.1
export const BALLOON_WIDE = 1.5

/** a turret: rounds it holds, what it begins with, blocks it sees, seconds between shots, half hearts a shot */
export const TURRET_MAG = 120
export const TURRET_FIRST = 40
export const TURRET_FAR = 18
const TURRET_GAP = 0.45
const TURRET_DAMAGE = 2
export const MOST_TURRETS = 12
/** its barrel, over the bottom of its cell */
export const TURRET_EYE = 0.72
/** looks for something to shoot this often while there is nothing (s) */
const LOOK_EVERY = 0.35
/** its shots are drawn and heard like this gun's */
export const TURRET_GUN: GunData['id'] = 'smg'

type Drop = { id: number; x: number; y: number; z: number; /** seconds until it is down (0: a crate on the ground) */ left: number }
type Turret = { x: number; y: number; z: number; n: number; by: string; at: number }

type Balloon = { id: number; x: number; y: number; z: number; left: number; gun: number }

/** drops: [id, x, y, z, seconds left]; turrets: [x, y, z, rounds]; the balloon: [id, x, y (the ground), z, seconds left, which of GUNS] */
export type GearView = { d: number[][]; t: number[][]; b?: number[] }

const isInt = (v: unknown): v is number => Number.isInteger(v)

export class Gear {
  constructor(private s: GameSession) {}

  readonly drops: Drop[] = []
  readonly turrets = new Map<string, Turret>()
  private nextDrop = FIRST_DROP
  balloon: Balloon | null = null
  private nextBalloon = FIRST_BALLOON
  /** the airdrops come this much quicker (a modifier: horror.ts) */
  pace = 1
  private lastId = 0
  /** something to tell the browsers: at once, or with the next look (rounds) */
  private news: 0 | 1 | 2 = 0
  private toldAt = 0
  private checkAt = 0

  view(): GearView {
    return {
      d: this.drops.map(d => [d.id, d.x, d.y, d.z, Math.round(d.left * 10) / 10]),
      t: [...this.turrets.values()].map(t => [t.x, t.y, t.z, t.n]),
      ...(this.balloon ? { b: [this.balloon.id, this.balloon.x, this.balloon.y, this.balloon.z, Math.round(this.balloon.left), this.balloon.gun] } : {})
    }
  }

  tick(dt: number, players: SimPlayer[]) {
    const time = this.s.sim.time
    this.nextDrop -= dt * this.pace
    this.float(dt, players)
    if (this.nextDrop <= 0) {
      this.nextDrop = DROP_EVERY * (0.85 + this.s.sim.random() * 0.4)
      const alive = players.filter(p => !p.dead && !p.creative)
      if (alive.length) this.call(alive[Math.floor(this.s.sim.random() * alive.length)])
    }
    for (const d of this.drops) {
      if (d.left <= 0) continue
      d.left = Math.max(0, d.left - dt)
      if (d.left === 0) this.land(d)
    }
    if (time >= this.checkAt) {
      this.checkAt = time + 1
      this.check()
    }
    if (this.turrets.size) this.shoot(time, players)
    if (this.news === 2 || (this.news === 1 && time - this.toldAt > 1)) {
      this.news = 0
      this.toldAt = time
      this.s.events.onGear?.(this.view())
    }
  }

  // ------------------------------------------------------------ the gun balloon

  private float(dt: number, players: SimPlayer[]) {
    const b = this.balloon
    if (!b) {
      if ((this.nextBalloon -= dt) > 0) return
      const alive = players.filter(p => !p.dead && !p.creative)
      this.nextBalloon = alive.length ? BALLOON_EVERY * (0.8 + this.s.sim.random() * 0.5) : 10
      if (alive.length) this.sendBalloon(alive[Math.floor(this.s.sim.random() * alive.length)])
      return
    }
    if ((b.left -= dt) <= 0) {
      this.balloon = null
      this.news = 2
      return
    }
    // a jump under it: their hands reach the gun
    for (const p of players) {
      if (p.dead || p.creative || Math.abs(p.x - b.x - 0.5) > 1.1 || Math.abs(p.z - b.z - 0.5) > 1.1) continue
      const hands = p.y - EYE_HEIGHT + 2.2
      if (hands >= b.y + BALLOON_GUN - 0.25 && p.y - EYE_HEIGHT < b.y + BALLOON_GUN + 1.5) return this.grab(p)
    }
  }

  /** one over the ground near a player, a gun of the day under it. False: there is one already */
  sendBalloon(p: SimPlayer) {
    if (this.balloon) return false
    const at = this.place(p)
    const id = balloonGun(this.s.horror?.now.day ?? 1, this.s.sim.random())
    this.balloon = { id: ++this.lastId, ...at, left: BALLOON_STAYS, gun: GUNS.findIndex(g => g.id === id) }
    this.news = 2
    this.s.events.onSpell?.('balloon', at.x + 0.5, at.y + 3, at.z + 0.5)
    return true
  }

  /** a shot from (x, y, z) that went `far` along a unit ray: does it burst the balloon? */
  shotAt(p: SimPlayer, dx: number, dy: number, dz: number, far: number) {
    const b = this.balloon
    if (!b) return false
    const t = rayBox(p.x, p.y, p.z, dx, dy, dz, b.x + 0.5, b.y + BALLOON_GUN + BALLOON_UP - BALLOON_WIDE / 2, b.z + 0.5, BALLOON_WIDE, BALLOON_WIDE)
    if (t < 0 || t > far) return false
    this.grab(p)
    return true
  }

  private grab(p: SimPlayer) {
    const b = this.balloon!
    this.balloon = null
    this.news = 2
    this.s.events.onSpell?.('burst', b.x + 0.5, b.y + BALLOON_GUN + BALLOON_UP, b.z + 0.5)
    this.s.prize(p, GUNS[b.gun]?.id ?? 'smg')
  }

  // ------------------------------------------------------------ airdrops

  /** one comes down near a player. False: there are enough of them about */
  call(p: SimPlayer) {
    if (this.drops.length >= MOST_DROPS) return false
    const at = this.place(p)
    this.drops.push({ id: ++this.lastId, ...at, left: DROP_TIME })
    this.news = 2
    this.s.events.onSpell?.('airdrop', at.x + 0.5, at.y + 6, at.z + 0.5)
    return true
  }

  /** solid ground with room on it a few steps from them; none (a single block in the void): beside their feet */
  private place(p: SimPlayer) {
    const w = this.s.world
    const feet = Math.floor(p.y - EYE_HEIGHT + 0.1)
    const px = Math.floor(p.x)
    const pz = Math.floor(p.z)
    let spare: { x: number; y: number; z: number } | null = null
    for (let k = 0; k < 40; k++) {
      const a = this.s.sim.random() * Math.PI * 2
      const r = 2 + this.s.sim.random() * (k < 20 ? 4 : 8)
      const x = Math.floor(p.x + Math.cos(a) * r)
      const z = Math.floor(p.z + Math.sin(a) * r)
      const g = w.groundY(x, z, feet + 6)
      if (g <= VOID || g + 2 >= HEIGHT || Math.abs(g + 1 - feet) > 6) continue
      const at = { x, y: g + 1, z }
      // (never on somebody's one block: it would stand in the way of the next)
      if (this.s.oneBlock?.atCell(x, g, z) || !REPLACEABLE[w.getBlock(x, g + 1, z)] || this.drops.some(d => d.x === x && d.z === z)) continue
      if (g + 1 === feet) return at
      spare ??= at
    }
    if (spare) return spare
    for (const [dx, dz] of [[2, 0], [0, 2], [-2, 0], [0, -2], [2, 2], [-2, -2]]) if (REPLACEABLE[w.getBlock(px + dx, feet - 1, pz + dz)]) return { x: px + dx, y: Math.max(1, feet - 1), z: pz + dz }
    return { x: px + 1, y: feet, z: pz + 1 }
  }

  private land(d: Drop) {
    const w = this.s.world
    // (something was built where it comes down: on top of it)
    for (let k = 0; k < 12 && d.y < HEIGHT - 2 && !REPLACEABLE[w.getBlock(d.x, d.y, d.z)]; k++) d.y++
    this.s.putBlock(d.x, d.y, d.z, B.supply_crate)
    this.news = 2
    this.s.events.onSpell?.('landed', d.x + 0.5, d.y + 0.5, d.z + 0.5)
  }

  /** a crate was opened or is gone */
  opened(x: number, y: number, z: number) {
    const i = this.drops.findIndex(d => d.left <= 0 && d.x === x && d.y === y && d.z === z)
    if (i >= 0) this.drops.splice(i, 1)
    this.news = 2
  }

  /** what is blown up or built over is no longer there */
  private check() {
    const w = this.s.world
    for (const d of [...this.drops]) if (d.left <= 0 && w.getBlock(d.x, d.y, d.z) !== B.supply_crate && w.getBlock(d.x, d.y, d.z) !== B.unloaded) this.opened(d.x, d.y, d.z)
    for (const [key, t] of this.turrets) {
      const id = w.getBlock(t.x, t.y, t.z)
      if (id === B.turret || id === B.unloaded) continue
      this.turrets.delete(key)
      this.news = 2
    }
  }

  // ------------------------------------------------------------ turrets

  /** may one more be put up? */
  get room() {
    return this.turrets.size < MOST_TURRETS
  }

  put(x: number, y: number, z: number, by: string) {
    this.turrets.set(`${x},${y},${z}`, { x, y, z, n: TURRET_FIRST, by, at: 0 })
    this.news = 2
  }

  /** taken down: the rounds that were put into it */
  takeDown(x: number, y: number, z: number) {
    const key = `${x},${y},${z}`
    const t = this.turrets.get(key)
    if (!t) return 0
    this.turrets.delete(key)
    this.news = 2
    return Math.max(0, t.n - TURRET_FIRST)
  }

  /** how many rounds one has room for (-1: no turret there) */
  wants(x: number, y: number, z: number) {
    const t = this.turrets.get(`${x},${y},${z}`)
    return t ? TURRET_MAG - t.n : -1
  }
  fill(x: number, y: number, z: number, n: number) {
    const t = this.turrets.get(`${x},${y},${z}`)
    if (!t || n <= 0) return
    t.n = Math.min(TURRET_MAG, t.n + n)
    this.news = 2
  }

  /** the turret whose sight is being traced: its own cell is no wall to it */
  private from: Turret | null = null
  private sight = {
    getBlock: (x: number, y: number, z: number) => {
      const t = this.from!
      return x === t.x && y === t.y && z === t.z ? B.air : this.s.world.getBlock(x, y, z)
    }
  }

  private shoot(time: number, players: SimPlayer[]) {
    const sim = this.s.sim
    for (const t of this.turrets.values()) {
      if (time < t.at || t.n <= 0) continue
      const m = this.prey(t)
      if (!m) {
        t.at = time + LOOK_EVERY
        continue
      }
      t.at = time + TURRET_GAP
      t.n--
      this.news ||= 1
      const def = MOB_DEFS[m.type]
      const x = t.x + 0.5
      const y = t.y + TURRET_EYE
      const z = t.z + 0.5
      const ty = m.y + def.height * 0.6
      const boss = m.type === MobType.void_wyrm || m.type === MobType.ashen_revenant
      const n = boss ? TURRET_DAMAGE / 2 : TURRET_DAMAGE
      const owner = players.find(p => (p.key ?? p.id) === t.by)
      const id = m.id
      if (owner) sim.shotHit(owner, m, n, m.x - x, m.z - z, 0.1)
      else {
        m.hurtAt = -1e9
        sim.hurtMob(m, n, '', m.x - x, m.z - z, 0.1)
      }
      const r = (v: number) => Math.round(v * 100) / 100
      this.s.events.onShot?.(`turret:${t.x},${t.y},${t.z}`, { gun: TURRET_GUN, f: [r(x), r(y), r(z)], e: [r(m.x), r(ty), r(m.z)], h: [id, n, 0] })
    }
  }

  /** the nearest monster it can see */
  private prey(t: Turret): Mob | null {
    const x = t.x + 0.5
    const y = t.y + TURRET_EYE
    const z = t.z + 0.5
    this.from = t
    let best: Mob | null = null
    let bestD = TURRET_FAR
    for (const m of this.s.sim.mobs.values()) {
      const def = MOB_DEFS[m.type]
      // (a chest nobody has come near yet is a chest to it too, the Double one of the players)
      if (!def.hostile || m.owner || ((m.type === MobType.mimic || m.type === MobType.double) && !m.haunt?.mode)) continue
      const dx = m.x - x
      const dy = m.y + def.height * 0.6 - y
      const dz = m.z - z
      const d = Math.hypot(dx, dy, dz)
      if (d >= bestD || d < 0.1) continue
      if (rayBlock(this.sight, x, y, z, dx / d, dy / d, dz / d, d) < d - 0.3) continue
      bestD = d
      best = m
    }
    return best
  }

  // ------------------------------------------------------------ the save

  toJSON() {
    return { n: Math.round(this.nextDrop), bn: Math.round(this.nextBalloon), d: this.drops.map(d => [d.x, d.y, d.z, Math.round(d.left)]), t: [...this.turrets.values()].map(t => [t.x, t.y, t.z, t.n, t.by]) }
  }
  load(data: unknown) {
    const d = (data ?? {}) as { n?: unknown; d?: unknown; t?: unknown; bn?: unknown }
    if (isInt(d.bn)) this.nextBalloon = Math.min(BALLOON_EVERY * 1.3, Math.max(5, d.bn))
    if (isInt(d.n)) this.nextDrop = Math.min(DROP_EVERY * 1.3, Math.max(5, d.n))
    if (Array.isArray(d.d))
      for (const v of d.d.slice(0, MOST_DROPS)) if (Array.isArray(v) && v.length === 4 && v.every(isInt)) this.drops.push({ id: ++this.lastId, x: v[0], y: v[1], z: v[2], left: Math.min(DROP_TIME, Math.max(0, v[3])) })
    if (Array.isArray(d.t))
      for (const v of d.t.slice(0, MOST_TURRETS))
        if (Array.isArray(v) && v.length === 5 && v.slice(0, 4).every(isInt) && typeof v[4] === 'string') this.turrets.set(`${v[0]},${v[1]},${v[2]}`, { x: v[0], y: v[1], z: v[2], n: Math.min(TURRET_MAG, Math.max(0, v[3])), by: v[4], at: 0 })
    this.news = 2
  }
}
