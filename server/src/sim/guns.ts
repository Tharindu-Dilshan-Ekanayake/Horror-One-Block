/**
 * What a shot of a gun does (content/data/guns.ts): its bullets go straight and at once (no flight),
 * through the air up to the first solid block or creature. Belongs to a GameSession (session.fire).
 * Players and tamed animals are never hit: a party shoots past each other.
 */
import { SOLID } from './blocks.ts'
import { GUN_BY_ID, type GunData } from './content/data/guns.ts'
import type Inventory from './inventory.ts'
import { MOB_DEFS, type Mob, type SimPlayer } from './mobs.ts'

/** a shot for the browsers: from (x, y, z), where each bullet ended (flat x, y, z), what it hit (flat creature, damage, 1 = its head) */
export type Shot = { gun: string; f: [number, number, number]; e: number[]; h: number[] }

/** a gun's data when the stack is one */
export const gunOf = (id: string | null | undefined): GunData | undefined => (id ? GUN_BY_ID.get(id) : undefined)
/** rounds left in a gun */
export const roundsIn = (s: { id: string; damage?: number } | null | undefined) => {
  const g = gunOf(s?.id)
  return g ? Math.max(0, g.mag - (s!.damage ?? 0)) : 0
}
/** one round out of the held gun (the browser says it first, the rules after it). False: empty */
export const spendRound = (inv: Inventory) => {
  const s = inv.held
  if (!s || roundsIn(s) <= 0) return false
  if (!inv.infinite) {
    s.damage = (s.damage ?? 0) + 1
    inv.changed()
  }
  return true
}
/** the held gun filled from the rounds carried. How many went in */
export const fillGun = (inv: Inventory) => {
  const s = inv.held
  const g = gunOf(s?.id)
  if (!s || !g) return 0
  const n = Math.min(s.damage ?? 0, inv.infinite ? g.mag : inv.count('ammo'))
  if (n <= 0) return 0
  if (!inv.infinite) inv.remove('ammo', n)
  if ((s.damage = (s.damage ?? 0) - n) <= 0) delete s.damage
  inv.changed()
  return n
}

/** how far along a unit ray the first solid cell is (at most `max`) */
export const rayBlock = (w: { getBlock(x: number, y: number, z: number): number }, x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number) => {
  let cx = Math.floor(x)
  let cy = Math.floor(y)
  let cz = Math.floor(z)
  const sx = dx > 0 ? 1 : -1
  const sy = dy > 0 ? 1 : -1
  const sz = dz > 0 ? 1 : -1
  const ax = dx ? Math.abs(1 / dx) : Infinity
  const ay = dy ? Math.abs(1 / dy) : Infinity
  const az = dz ? Math.abs(1 / dz) : Infinity
  let tx = dx ? (dx > 0 ? cx + 1 - x : x - cx) * ax : Infinity
  let ty = dy ? (dy > 0 ? cy + 1 - y : y - cy) * ay : Infinity
  let tz = dz ? (dz > 0 ? cz + 1 - z : z - cz) * az : Infinity
  let t = 0
  while (t < max) {
    if (SOLID[w.getBlock(cx, cy, cz)]) return t
    if (tx <= ty && tx <= tz) {
      t = tx
      tx += ax
      cx += sx
    } else if (ty <= tz) {
      t = ty
      ty += ay
      cy += sy
    } else {
      t = tz
      tz += az
      cz += sz
    }
  }
  return max
}

/** how far along a unit ray a box is (feet at x, y, z), or -1 */
export const rayBox = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, x: number, y: number, z: number, w: number, h: number) => {
  let near = 0
  let far = Infinity
  for (let i = 0; i < 3; i++) {
    const o = i === 0 ? ox : i === 1 ? oy : oz
    const d = i === 0 ? dx : i === 1 ? dy : dz
    const lo = i === 0 ? x - w / 2 : i === 1 ? y : z - w / 2
    const hi = i === 0 ? x + w / 2 : i === 1 ? y + h : z + w / 2
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return -1
      continue
    }
    const a = (lo - o) / d
    const b = (hi - o) / d
    near = Math.max(near, Math.min(a, b))
    far = Math.min(far, Math.max(a, b))
  }
  return near <= far ? near : -1
}

/** bullets are a little wide, so a thin monster far off can be hit */
const FAT = 0.12
/** boss creatures take this share of a bullet */
export const BOSS_SHARE = 0.5
const HEAD = 1.5

type Hurt = (mob: Mob, damage: number, dx: number, dz: number, knock: number) => void
type World = { getBlock(x: number, y: number, z: number): number }

/** trace a shot along (dx, dy, dz) (unit), hurting what it hits */
export const fireGun = (g: GunData, p: SimPlayer, dx: number, dy: number, dz: number, aim: boolean, w: World, mobs: Iterable<Mob>, boss: (type: number) => boolean, random: () => number, hurt: Hurt): Shot => {
  const shot: Shot = { gun: g.id, f: [p.x, p.y, p.z], e: [], h: [] }
  const targets: Mob[] = []
  for (const m of mobs) {
    // (tamed ones, townsfolk, carts and boats are shot past)
    if (m.owner || m.town || m.cart || MOB_DEFS[m.type].ai === 'boat' || MOB_DEFS[m.type].ai === 'cart') continue
    if ((m.x - p.x) ** 2 + (m.z - p.z) ** 2 < (g.range + 4) ** 2) targets.push(m)
  }
  const hits = new Map<Mob, { n: number; head: boolean }>()
  const stray = g.spread * (aim ? 0.33 : 1)
  for (let k = 0; k < g.pellets; k++) {
    let ux = dx + (random() - 0.5) * 2 * stray
    let uy = dy + (random() - 0.5) * 2 * stray
    let uz = dz + (random() - 0.5) * 2 * stray
    const len = Math.hypot(ux, uy, uz)
    ux /= len
    uy /= len
    uz /= len
    let at = rayBlock(w, p.x, p.y, p.z, ux, uy, uz, g.range)
    let who: Mob | null = null
    for (const m of targets) {
      const d = MOB_DEFS[m.type]
      const s = m.age < 0 ? 0.5 : 1
      const t = rayBox(p.x, p.y, p.z, ux, uy, uz, m.x, m.y - FAT, m.z, d.width * s + FAT * 2, d.height * s + FAT * 2)
      if (t >= 0 && t < at) {
        at = t
        who = m
      }
    }
    const ey = p.y + uy * at
    shot.e.push(p.x + ux * at, ey, p.z + uz * at)
    if (who) {
      const d = MOB_DEFS[who.type]
      const head = ey > who.y + d.height * (who.age < 0 ? 0.5 : 1) * 0.74
      const was = hits.get(who) ?? { n: 0, head: false }
      was.n += g.damage * (head ? HEAD : 1) * (boss(who.type) ? BOSS_SHARE : 1)
      was.head ||= head
      hits.set(who, was)
    }
  }
  if (g.burst) {
    const [x, y, z] = shot.e
    for (const m of targets) {
      if (hits.has(m)) continue
      const d = Math.hypot(m.x - x, m.y + MOB_DEFS[m.type].height / 2 - y, m.z - z)
      if (d < g.burst && MOB_DEFS[m.type].hostile) hits.set(m, { n: (g.damage / 2) * (boss(m.type) ? BOSS_SHARE : 1), head: false })
    }
  }
  for (const [m, h] of hits) {
    const n = Math.round(h.n * 10) / 10
    shot.h.push(m.id, n, h.head ? 1 : 0)
    hurt(m, n, m.x - p.x, m.z - p.z, g.knock)
  }
  // (short numbers: this goes over the network for every shot)
  for (let i = 0; i < shot.e.length; i++) shot.e[i] = Math.round(shot.e[i] * 100) / 100
  for (let i = 0; i < 3; i++) shot.f[i] = Math.round(shot.f[i] * 100) / 100
  return shot
}
