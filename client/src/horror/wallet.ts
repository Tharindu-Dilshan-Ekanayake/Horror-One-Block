/**
 * What a player has between games, kept on this device: crystals (earned by living through nights, new
 * phases and monsters), kits with their levels and how far their quests are, the trophies, and the bag that
 * comes along into the next world. Spent at the lobby's stalls (shops.ts); the rules check what is brought (server sim/session.ts bring).
 */
import { BAG_ITEMS, BAG_SLOTS, FREE_GUN, KIT_BY_ID, OFFER, SPECIALS, type Kit, type Task } from '../../../server/src/sim/content/data/kits.ts'
import { TROPHIES, type Stat, type Trophy } from './trophies'

const KEY = 'horror-wallet'
const FIRST = 60
export const DAILY = 25
/** the most the shooting range pays in a day */
export const RANGE_DAILY = 30

/** what was counted is written down at most this often (ms): a block dug must not cost a write */
const SAVE_MS = 5000

type Level = 1 | 2 | 3
/** a kit owned: its level, and what was done for the next */
type Owned = { lv: Level; n: Partial<Record<Task, number>> }
type Saved = { stats: Partial<Record<Stat, number>>; won: string[]; gun: string; c: number; kits: Record<string, Owned>; kit: string; bag: [string, number][]; day: string; rolled: boolean; best: number; shot: number; paid: number; wonOn: string }

const whole = (v: unknown, most = 1e6) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(most, Math.floor(v))) : 0)

const read = (): Saved => {
  let d: Partial<Record<keyof Saved, unknown>> | null = null
  try {
    d = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    // unreadable or no storage: a new wallet
  }
  const out: Saved = { c: d ? whole(d.c) : FIRST, kits: {}, kit: '', bag: [], day: typeof d?.day === 'string' ? d.day : '', rolled: d?.rolled === true, best: whole(d?.best), shot: whole(d?.shot), paid: 0, wonOn: typeof d?.wonOn === 'string' ? d.wonOn : '', stats: {}, won: [], gun: typeof d?.gun === 'string' ? d.gun : '' }
  // ('won' was a number once: the crystals of today's shooting range)
  out.paid = whole(d?.paid ?? d?.won, RANGE_DAILY)
  if (Array.isArray(d?.won)) for (const t of TROPHIES) if (d.won.includes(t.id)) out.won.push(t.id)
  const stats = (d?.stats ?? {}) as Record<string, unknown>
  for (const t of TROPHIES) if (whole(stats[t.stat])) out.stats[t.stat] = whole(stats[t.stat])
  for (const [id, k] of Object.entries((d?.kits as object) ?? {})) {
    const kit = KIT_BY_ID.get(id)
    if (!kit) continue
    // (a number: the nights it had seen, from before there were quests)
    if (typeof k !== 'object' || !k) {
      const nights = whole(k)
      out.kits[id] = { lv: nights >= 15 ? 3 : nights >= 5 ? 2 : 1, n: {} }
      continue
    }
    const own: Owned = { lv: k.lv === 3 ? 3 : k.lv === 2 ? 2 : 1, n: {} }
    for (const [what] of kit.quests[own.lv - 1]?.tasks ?? []) own.n[what] = whole(k.n?.[what])
    out.kits[id] = own
  }
  if (typeof d?.kit === 'string' && d.kit in out.kits) out.kit = d.kit
  if (Array.isArray(d?.bag))
    for (const s of d.bag.slice(0, BAG_SLOTS)) {
      const most = Array.isArray(s) ? BAG_ITEMS.get(s[0]) : undefined
      if (most && whole(s[1])) out.bag.push([s[0], Math.min(most, whole(s[1]))])
    }
  return out
}

class Wallet {
  private d = read()
  private listeners: (() => void)[] = []

  onChange(f: () => void) {
    this.listeners.push(f)
  }
  /** something worth a word: a trophy won, a kit's next level */
  onNews: ((title: string, text: string, icon: string) => void) | null = null
  private timer: ReturnType<typeof setTimeout> | 0 = 0

  constructor() {
    addEventListener('pagehide', () => this.timer && this.save())
  }

  /** with the next save, soon */
  private later() {
    if (!this.timer) this.timer = setTimeout(() => this.save(), SAVE_MS)
  }
  private save() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = 0
    try {
      localStorage.setItem(KEY, JSON.stringify(this.d))
    } catch {
      // no storage: for this visit
    }
    for (const f of this.listeners) f()
  }

  get crystals() {
    return this.d.c
  }
  /** the most nights lived through in one world */
  get best() {
    return this.d.best
  }
  earn(n: number) {
    this.d.c += Math.round(n)
    this.save()
  }
  /** false: not enough */
  private pay(n: number) {
    if (this.d.c < n) return false
    this.d.c -= n
    return true
  }

  // ---- kits
  owns(id: string) {
    return id in this.d.kits
  }
  level(id: string): Level {
    return this.d.kits[id]?.lv ?? 1
  }
  /** how much of a quest's task is done (level: the one it leads to) */
  done(id: string, level: number, what: Task) {
    const k = this.d.kits[id]
    if (!k) return 0
    return k.lv >= level ? 1e9 : k.lv === level - 1 ? (k.n[what] ?? 0) : 0
  }
  /** something was done in a game the kit came along to; best: n is the most in one go, not one more */
  task(id: string, what: Task, n = 1, best = false) {
    const own = this.d.kits[id]
    const kit = KIT_BY_ID.get(id)
    const tasks = own && kit?.quests[own.lv - 1]?.tasks
    if (!own || !kit || !tasks) return
    let ours = false
    let all = true
    for (const [t, need] of tasks) {
      const had = own.n[t] ?? 0
      if (t === what && had < need) {
        own.n[t] = Math.min(need, best ? Math.max(had, n) : had + n)
        ours = true
      }
      if ((own.n[t] ?? 0) < need) all = false
    }
    if (!ours) return
    if (all) this.rise(own, kit)
    this.later()
  }
  private rise(own: Owned, kit: Kit) {
    own.lv = (own.lv + 1) as Level
    own.n = {}
    this.onNews?.(`${kit.name} level ${own.lv}`, `${kit.quests[own.lv - 2].name} is done. ${kit.perks[own.lv - 2].text}, from your next game on`, kit.icon)
    this.reach('levels', own.lv)
  }
  get kit() {
    return this.d.kit
  }
  buyKit(id: string) {
    const k = KIT_BY_ID.get(id)
    if (!k || this.owns(id) || !this.pay(k.price)) return false
    this.d.kits[id] = { lv: 1, n: {} }
    this.d.kit = id
    this.reach('kits', Object.keys(this.d.kits).length)
    this.save()
    return true
  }
  /** '' : none */
  pickKit(id: string) {
    if (id && !this.owns(id)) return
    this.d.kit = id
    this.save()
  }
  /** a night lived through (the n-th in this world) */
  night(n: number) {
    this.d.best = Math.max(this.d.best, n)
    this.save()
  }

  // ---- the trophies
  stat(s: Stat) {
    return this.d.stats[s] ?? 0
  }
  has(trophy: string) {
    return this.d.won.includes(trophy)
  }
  get trophies() {
    return this.d.won.length
  }
  /** one more (or n) of something done */
  count(s: Stat, n = 1) {
    this.reach(s, this.stat(s) + n)
  }
  /** the most of something so far */
  reach(s: Stat, n: number) {
    if (n <= this.stat(s)) return
    this.d.stats[s] = n
    for (const t of TROPHIES) if (t.stat === s && n >= t.n && !this.has(t.id)) this.trophy(t)
    this.later()
  }
  private trophy(t: Trophy) {
    this.d.won.push(t.id)
    this.d.c += t.gems
    this.onNews?.(t.name, `Trophy: ${t.text}. +${t.gems} crystals`, t.icon)
  }

  // ---- the bag
  get bag(): readonly (readonly [string, number])[] {
    return this.d.bag
  }
  /** would it go in? */
  fits(item: string, count: number) {
    const most = BAG_ITEMS.get(item) ?? 0
    if (!most) return false
    let room = (BAG_SLOTS - this.d.bag.length) * most
    for (const [id, n] of this.d.bag) if (id === item) room += most - n
    return room >= count
  }
  private put(item: string, count: number) {
    const most = BAG_ITEMS.get(item) ?? 0
    for (const s of this.d.bag) {
      if (s[0] !== item || s[1] >= most) continue
      const n = Math.min(most - s[1], count)
      s[1] += n
      count -= n
    }
    while (count > 0 && most && this.d.bag.length < BAG_SLOTS) {
      const n = Math.min(most, count)
      this.d.bag.push([item, n])
      count -= n
    }
  }
  /** something for the next game; false: no room or not enough crystals */
  buy(item: string, count: number, price: number) {
    if (!this.fits(item, count) || !this.pay(price)) return false
    this.put(item, count)
    this.save()
    return true
  }
  /** won at the lucky stall (roll made sure of its place) */
  win(item: string) {
    this.put(item, 1)
    this.save()
  }
  /** the stack is thrown away */
  drop(i: number) {
    this.d.bag.splice(i, 1)
    this.save()
  }
  /** it came along into a world */
  emptyBag() {
    this.d.bag = []
    this.save()
  }

  // ---- the shooting range
  /** the best score there */
  get shot() {
    return this.d.shot
  }
  /** crystals it still pays today */
  get rangeLeft() {
    return this.d.wonOn === this.today() ? RANGE_DAILY - this.d.paid : RANGE_DAILY
  }
  /** a round is over. The crystals it paid */
  range(score: number) {
    const n = Math.min(this.rangeLeft, Math.floor(score / 100))
    this.d.paid = RANGE_DAILY - this.rangeLeft + n
    this.d.wonOn = this.today()
    this.d.shot = Math.max(this.d.shot, score)
    this.d.c += n
    this.reach('range', score)
    this.save()
    return n
  }

  // ---- gifts
  /** the first roll costs nothing */
  get freeRoll() {
    return !this.d.rolled
  }
  /** pays for a roll; false: not enough, or no room for what comes */
  roll(price: number) {
    if (this.d.bag.length >= BAG_SLOTS || (!this.freeRoll && !this.pay(price))) return false
    this.d.rolled = true
    this.save()
    return true
  }
  private today() {
    const t = new Date()
    return `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`
  }
  // ---- the special guns, one of them on offer each day
  get offer() {
    const t = new Date()
    return SPECIALS[Math.floor(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5) % SPECIALS.length].id
  }
  /** hours and minutes until the next one */
  get offerLeft() {
    const t = new Date()
    const min = Math.max(1, Math.ceil((new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1).getTime() - t.getTime()) / 6e4))
    return `${Math.floor(min / 60)} h ${min % 60} min`
  }
  priceOf(id: string) {
    const g = SPECIALS.find(s => s.id === id)
    return g ? Math.round(g.price * (this.offer === id ? OFFER : 1)) : 0
  }

  /** a gun for nothing, once a day */
  get gunReady() {
    return this.d.gun !== this.today()
  }
  freeGun() {
    if (!this.gunReady || this.d.bag.length + FREE_GUN.length > BAG_SLOTS) return false
    this.d.gun = this.today()
    for (const [id, n] of FREE_GUN) this.put(id, n)
    this.save()
    return true
  }

  get daily() {
    return this.d.day !== this.today()
  }
  claim() {
    if (!this.daily) return 0
    this.d.day = this.today()
    this.d.c += DAILY
    this.save()
    return DAILY
  }
}

export const wallet = new Wallet()
