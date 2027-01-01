/**
 * The sky's clock: which part of the day the world shows (sun, moon, light, day / night rules), apart
 * from the world's own time (`time`, which only runs forward: effects, cooldowns and timers count on it).
 * The sky is the world's time plus a shift. Day and night come round on their own (time.ts: 10 minutes
 * each); nobody holds or moves them by hand (the user, 2026-12-16: "make it automatic"). Only a night
 * slept through moves the sky on to the morning (skyWake). Shared by the server and the browser: the same
 * numbers give the same sky everywhere.
 */
import { DAY_LENGTH } from './constants.ts'
import { SUN_RISES, SUN_SETS } from './time.ts'

export type SkyClock = {
  /** sky time = world time + shift */
  shift: number
  /** the One Block horror's days: FAST_DAY s of day, FAST_NIGHT s of night (their own count: the first day begins at 0) */
  fast?: boolean
}

/** the horror's day and night (s), each from the sun on one horizon to the other */
export const FAST_DAY = 300
export const FAST_NIGHT = 180
const FAST = FAST_DAY + FAST_NIGHT
const SUN_UP = SUN_SETS - SUN_RISES
/** the horror's clock (s) -> the sky's time (time.ts): the same sun, its day and its night each run through quicker */
const bend = (u: number) => {
  const n = Math.floor(u / FAST)
  const s = u - n * FAST
  return n * DAY_LENGTH + (s < FAST_DAY ? SUN_RISES + (s / FAST_DAY) * SUN_UP : SUN_SETS + ((s - FAST_DAY) / FAST_NIGHT) * (DAY_LENGTH - SUN_UP))
}
export type FastTime = { day: number; night: boolean; left: number }
/** the horror's day count (from 1), whether it is night, and the seconds left of that day or night (`out`: filled, for per-frame use) */
export const fastTime = (c: SkyClock, t: number, out: FastTime = { day: 1, night: false, left: 0 }) => {
  const u = t + c.shift
  const n = Math.floor(u / FAST)
  const s = u - n * FAST
  out.day = Math.max(1, n + 1)
  out.night = s >= FAST_DAY
  out.left = out.night ? FAST - s : FAST_DAY - s
  return out
}
/** a horror world's clock at world time t: the first day just begun */
export const newFastClock = (t: number): SkyClock => ({ shift: 4 - t, fast: true })
/** what a night's moon brings: 'blood' every fifth night (twice the monsters), 'frost' every other fourth (cold) */
export type Moon = '' | 'blood' | 'frost'
export const moonOf = (night: number): Moon => (night % 5 === 0 ? 'blood' : night % 4 === 0 ? 'frost' : '')

export const newSkyClock = (): SkyClock => ({ shift: 0 })

/**
 * the sky as stored and sent, at world time t: finite numbers only (anything else: the plain clock). A
 * room saved with the old sun / moon button's night held (`hold`) goes on from that night, and runs.
 */
export const cleanSkyClock = (v: unknown, t: number): SkyClock => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
  if (num(o.hold) && num(t)) return { shift: o.hold - t }
  return { shift: num(o.shift) ? o.shift : 0, ...(o.fast === true ? { fast: true } : {}) }
}

/** the sky time at world time t */
export const skyTimeOf = (c: SkyClock, t: number) => (c.fast ? bend(t + c.shift) : t + c.shift)

/** sleeping through the night: straight to the morning (the day runs on) */
export const skyWake = (c: SkyClock, t: number, wakeAt: number) => {
  if (c.fast) {
    c.shift = (Math.floor((t + c.shift) / FAST) + 1) * FAST + 2 - t
    return
  }
  const from = skyTimeOf(c, t)
  let to = Math.floor(from / DAY_LENGTH) * DAY_LENGTH + wakeAt
  if (to <= from) to += DAY_LENGTH
  c.shift = to - t
}

/** the plain clock (sky = world time): nothing to store or send */
export const skyPlain = (c: SkyClock) => c.shift === 0 && !c.fast
