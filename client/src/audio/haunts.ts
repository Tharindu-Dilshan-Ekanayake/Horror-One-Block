/**
 * The One Block horror's sounds of things that are not (quite) there: steps behind you, a breath, a scream far off,
 * something in the sky... Synthesized like effects.ts, but made only when a horror world begins (audio/index.ts
 * loadHaunts, in the sound worker) and let go of when it is left. Made at half the usual rate: 90 KB a second.
 */
import { make, rng } from './effects'

export type HauntName = 'steps' | 'breath' | 'scream' | 'cry' | 'giggle' | 'musicbox' | 'scratch' | 'knock' | 'sting' | 'face' | 'lights' | 'deep' | 'siren'

const TWO_PI = Math.PI * 2
const RATE = 22050

/** the same context, making its buffers at RATE */
const half = (ctx: BaseAudioContext) =>
  ({ sampleRate: RATE, createBuffer: (c: number, n: number) => ctx.createBuffer(c, n, RATE) }) as unknown as BaseAudioContext

/** a big empty place round a sound: three echoes one in the other, each `k` strong; as loud as before */
const hall = (buf: AudioBuffer, k: number) => {
  const d = buf.getChannelData(0)
  let was = 0
  for (let i = 0; i < d.length; i++) was = Math.max(was, Math.abs(d[i]))
  for (const gap of [1867, 2687, 4127]) for (let i = gap; i < d.length; i++) d[i] += d[i - gap] * k
  let peak = 1e-6
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]))
  // (the end goes out softly: an echo cut off clicks)
  const out = RATE * 0.25
  for (let i = 0; i < d.length; i++) d[i] *= (was / peak) * Math.min(1, (d.length - i) / out)
  return buf
}

/** a throat: the tone at `phase` (f Hz) through a mouth open at a and b Hz */
const voice = (phase: number, f: number, a: number, b: number) => {
  let v = 0
  for (let h = 1; h <= 11; h++) {
    const g = h * f
    if (g > 9000) break
    const k = Math.exp(-(((g - a) / 420) ** 2)) + 0.55 * Math.exp(-(((g - b) / 650) ** 2)) + 0.12 / h
    v += Math.sin(phase * h) * k
  }
  return v
}

/** a music box's tune of its own, in a minor key, its spring running down: [when (s), Hz] */
const TUNE: [number, number][] = [[0, 880], [0.34, 1046.5], [0.68, 1318.5], [1.03, 1046.5], [1.4, 987.8], [1.8, 830.6], [2.24, 880], [2.76, 659.3], [3.42, 698.5], [4.3, 622.3]]

const RECIPES: Record<HauntName, (ctx: BaseAudioContext) => AudioBuffer> = {
  // five slow steps, each nearer, the last one right there
  steps: ctx => {
    let lp = 0
    return make(ctx, 3.1, 0.8, 1101, (t, r) => {
      const n = r() * 2 - 1
      lp += 0.22 * (n - lp)
      let v = 0
      for (let i = 0; i < 5; i++) {
        const s = t - i * 0.58
        if (s <= 0 || s > 0.5) continue
        const k = 0.25 + i * 0.19
        v += (Math.sin(TWO_PI * (62 + 50 * Math.exp(-s * 45)) * s) * Math.exp(-s * 17) + lp * 1.5 * Math.exp(-s * 24) + (s > 0.07 ? lp * 0.8 * Math.exp(-(s - 0.07) * 30) : 0)) * k
      }
      return v
    })
  },
  // in, and slowly out again, with something wet in it
  breath: ctx => {
    let a = 0
    let b = 0
    return make(ctx, 2.7, 0.6, 1102, (t, r) => {
      const n = r() * 2 - 1
      const out = t > 1.15
      const env = out ? Math.min(1, (t - 1.15) / 0.18) * Math.exp(-(t - 1.15) * 1.9) : Math.min(1, t / 0.7) * Math.min(1, Math.max(0, 1.05 - t) / 0.12) * 0.7
      a += (out ? 0.16 : 0.3) * (n - a)
      b += 0.05 * (a - b)
      const rasp = out ? 0.62 + 0.38 * Math.sin(TWO_PI * 27 * t + Math.sin(t * 31) * 1.5) : 1
      return (a - b) * env * rasp
    })
  },
  // somebody, a long way off
  scream: ctx => {
    let p = 0
    return hall(make(ctx, 3, 0.7, 1103, (t, r) => {
      const s = Math.min(1, t / 1.7)
      const f = (640 + 420 * Math.sin(Math.min(1, s * 1.5) * Math.PI * 0.62)) * (1 - 0.28 * s * s) + Math.sin(t * 43) * 20 + (r() - 0.5) * 70
      p += (TWO_PI * f) / RATE
      const env = Math.min(1, t / 0.09) * (t < 1.35 ? 1 : Math.exp(-(t - 1.35) * 7))
      return (voice(p, f, 1250, 2900) + (r() * 2 - 1) * 0.25) * env
    }), 0.42)
  },
  // somebody crying: four sobs, each a little lower
  cry: ctx => {
    let p = 0
    return hall(make(ctx, 4, 0.6, 1104, (t, r) => {
      const i = Math.min(3, Math.floor(t / 0.82))
      const s = t - i * 0.82
      const f = (560 - i * 32) * (1 - 0.26 * Math.min(1, s / 0.7)) + Math.sin(t * 37) * 9
      p += (TWO_PI * f) / RATE
      const env = t > 3.3 ? 0 : Math.min(1, s / 0.07) * Math.exp(-s * 3.6) * (0.75 + 0.25 * Math.sin(s * 44))
      return (voice(p, f, 760, 1900) * 0.9 + (r() * 2 - 1) * 0.22) * env
    }), 0.36)
  },
  // a child laughs. there is no child here
  giggle: ctx => {
    let p = 0
    return hall(make(ctx, 2.3, 0.6, 1105, (t, r) => {
      const i = Math.floor(t / 0.145)
      const s = t - i * 0.145
      const f = ([610, 690, 740, 700, 660, 720, 640, 560][i] ?? 500) * (1.06 - s * 1.5)
      p += (TWO_PI * f) / RATE
      const env = i > 7 ? 0 : Math.min(1, s / 0.014) * Math.exp(-s * 19) * (1 - i * 0.06)
      return (voice(p, f, 980, 2700) + (r() * 2 - 1) * 0.3 * Math.exp(-s * 40)) * env
    }), 0.34)
  },
  musicbox: ctx =>
    hall(make(ctx, 6.2, 0.5, 1106, t => {
      let v = 0
      for (const [at, f] of TUNE) {
        const s = t - at
        if (s <= 0 || s > 2) continue
        // (each tooth a little out of tune, and sinking)
        const g = f * (1 - at * 0.006) * (1 + 0.0035 * Math.sin(at * 9 + s * 6))
        v += (Math.sin(TWO_PI * g * s) + 0.35 * Math.sin(TWO_PI * g * 2.76 * s) * Math.exp(-s * 9) + 0.2 * Math.sin(TWO_PI * g * 1.008 * s)) * Math.min(1, s / 0.003) * Math.exp(-s * 3.4)
      }
      return v
    }), 0.3),
  // nails on the underside of the floor
  scratch: ctx => {
    let lp = 0
    let hp = 0
    return make(ctx, 2.2, 0.6, 1107, (t, r) => {
      const n = r() * 2 - 1
      lp += 0.5 * (n - lp)
      hp += 0.12 * (lp - hp)
      const i = Math.floor(t / 0.36)
      const s = t - i * 0.36 - (i % 2) * 0.05
      const env = i > 5 || s < 0 ? 0 : Math.min(1, s / 0.03) * Math.exp(-s * 10)
      const teeth = 0.35 + 0.65 * Math.max(0, Math.sin(TWO_PI * (62 - s * 70) * s))
      return ((lp - hp) * teeth + Math.sin(TWO_PI * 130 * s) * 0.12) * env
    })
  },
  // three knocks. nobody lives here but you
  knock: ctx =>
    hall(make(ctx, 2.1, 0.8, 1108, (t, r) => {
      let v = 0
      for (const at of [0, 0.42, 0.84]) {
        const s = t - at
        if (s > 0) v += (Math.sin(TWO_PI * 128 * s) + 0.6 * Math.sin(TWO_PI * 311 * s) * Math.exp(-s * 20)) * Math.exp(-s * 24) + (r() * 2 - 1) * 0.5 * Math.exp(-s * 190)
      }
      return v
    }), 0.28),
  // it is there: all the strings at once, and a blow under them
  sting: ctx => {
    let lp = 0
    return hall(make(ctx, 2, 0.8, 1109, (t, r) => {
      let v = 0
      for (const f of [587, 622, 880, 932, 1397, 1480]) v += ((t * f * (1 + 0.004 * Math.sin(t * 52))) % 1) - 0.5
      lp += 0.5 * (v - lp)
      const boom = Math.sin(TWO_PI * (48 + 90 * Math.exp(-t * 20)) * t) * Math.exp(-t * 4)
      return lp * 0.5 * Math.min(1, t / 0.006) * Math.exp(-t * 3.1) + boom * 1.1 + (r() * 2 - 1) * Math.exp(-t * 55) * 0.5
    }), 0.25)
  },
  // it has you: a scream with its mouth at your face
  face: ctx => {
    let p = 0
    let q = 0
    return make(ctx, 1.25, 0.85, 1110, (t, r) => {
      const f = 880 + 260 * Math.sin(Math.min(1, t * 3) * 1.6) + Math.sin(t * 190) * 120 + (r() - 0.5) * 160
      p += (TWO_PI * f) / RATE
      q += (TWO_PI * f * 0.51) / RATE
      const env = Math.min(1, t / 0.008) * (t < 0.6 ? 1 : Math.exp(-(t - 0.6) * 7))
      const boom = Math.sin(TWO_PI * (50 + 80 * Math.exp(-t * 18)) * t) * Math.exp(-t * 4.5)
      return Math.tanh((voice(p, f, 1500, 3100) + voice(q, f * 0.51, 700, 2200) * 0.7 + (r() * 2 - 1) * 0.6) * 1.6) * env * 0.8 + boom
    })
  },
  // every flame bends down at once: a breath of wind, a hum that dies
  lights: ctx => {
    let lp = 0
    let p = 0
    return make(ctx, 2.2, 0.6, 1111, (t, r) => {
      lp += (0.02 + 0.13 * Math.exp(-(((t - 0.45) / 0.3) ** 2))) * (r() * 2 - 1 - lp)
      p += (TWO_PI * (150 * Math.exp(-t * 1.3) + 34)) / RATE
      const hum = (Math.sin(p) + 0.5 * Math.sin(p * 2) + 0.3 * Math.sin(p * 5)) * Math.exp(-t * 1.5) * Math.min(1, t / 0.02)
      return lp * 3.4 * Math.min(1, t / 0.15) * Math.min(1, (2.2 - t) / 0.7) + hum * 0.45
    })
  },
  // what swims in the sky calls (the upper notes are there for a phone's small speaker)
  deep: ctx => {
    let p = 0
    let lp = 0
    const wob = rng(5)() * 6
    return hall(make(ctx, 5.4, 0.9, 1112, (t, r) => {
      const s = Math.min(1, t / 3.6)
      const f = 44 + 34 * Math.sin(s * Math.PI) ** 2 - 9 * s + Math.sin(t * 5 + wob) * 1.6
      p += (TWO_PI * f) / RATE
      lp += 0.05 * (r() * 2 - 1 - lp)
      let v = 0
      for (let h = 1; h <= 9; h++) v += Math.sin(p * h + Math.sin(t * 2.3 * h) * 0.4) / (0.7 + h * 0.34)
      const env = Math.min(1, t / 0.7) * (t < 2.9 ? 1 : Math.exp(-(t - 2.9) * 2.2))
      return (Math.tanh(v * 0.9) * (0.8 + 0.2 * Math.sin(t * 46)) + lp * 2.2) * env
    }), 0.4)
  },
  // an old siren winds up and runs down: a red moon
  siren: ctx => {
    let p = 0
    let lp = 0
    return hall(make(ctx, 6.4, 0.6, 1113, t => {
      const f = 130 + 330 * Math.sin(Math.min(1, t / 5.6) * Math.PI) ** 0.8
      p += f / RATE
      const v = ((p % 1) - 0.5) + (((p * 1.335) % 1) - 0.5) * 0.7
      lp += 0.16 * (v - lp)
      return lp * Math.min(1, t / 0.5) * Math.min(1, Math.max(0, 5.7 - t) / 1.2)
    }), 0.34)
  }
}

export const makeHaunt = (ctx: BaseAudioContext, name: HauntName) => RECIPES[name](half(ctx))
