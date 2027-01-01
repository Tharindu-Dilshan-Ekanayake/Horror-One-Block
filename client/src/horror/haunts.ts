/**
 * What is out there and is not a monster: nothing here can hurt, and each player has their own. By night, every half
 * minute or so, one thing: a sound (audio/haunts.ts) from some side, the torches bending down for a moment, eyes in
 * the dark that shut when they are looked at, or the Still One: tall and thin, it stands behind you, is gone once
 * seen, and is nearer the next time. The fourth time it does not go away at once (Options > Accessibility >
 * Jump Scares off: it does). Days have a far-off sound now and then, from the second on.
 *
 * Two meshes, two draw calls, drawn only while there is something to see; made with the world, disposed of with it.
 * Their shader is the skyline's. Nothing is made while playing but a sound's few audio nodes.
 */
import * as THREE from 'three'
import type Audio from '../audio'
import type { HauntName } from '../audio/haunts'
import type Terrain from '../voxel'
import { terrainUniforms } from '../voxel/material'
import { quality } from '../bloxity/quality'
import { options } from '../ui/options/store'
import { SOLID } from '../../../server/src/sim/blocks.ts'

/** how loud each is */
const LOUD: Record<HauntName, number> = { steps: 0.5, breath: 0.5, scream: 0.2, cry: 0.2, giggle: 0.22, musicbox: 0.2, scratch: 0.34, knock: 0.42, sting: 0.4, face: 0.42, lights: 0.42, deep: 0.5, siren: 0.24 }

/** pairs of eyes at once */
const EYES = { LOW: 4, MEDIUM: 6, HIGH: 8 } as const
const MOST_EYES = 8
const EYES_MS = 11_000
/** how near the Still One stands: the first time, the second... (blocks) */
const STANDS = [20, 13, 8, 5]
/** it waits this long to be seen */
const WAIT_MS = 26_000
/** seen, it stays this long */
const SEEN_MS = 650
/** to your face, and how long it is there */
const LUNGE_MS = 190
const FACE_MS = 760
/** the torches: [when (ms), how much light]. Two dips, slow (never a flicker: that can harm some people) */
const DIP: [number, number][] = [[0, 1], [320, 0.45], [800, 0.85], [1350, 0.06], [2900, 0.06], [4300, 1]]

export type Scene = { night: boolean; day: number; blood: boolean; /** how far the nearest monster is */ near: number; /** nothing over the world, awake, alive, in nobody's hands */ calm: boolean; indoors: boolean }
type Thing = 'scream' | 'cry' | 'giggle' | 'musicbox' | 'steps' | 'breath' | 'scratch' | 'knock' | 'lights' | 'eyes' | 'still'
/** how often each comes (one of the sum); the sights only by night */
const NIGHT: [Thing, number][] = [['still', 5], ['eyes', 4], ['lights', 3], ['steps', 3], ['breath', 2], ['scream', 2], ['cry', 1.5], ['giggle', 1.5], ['musicbox', 1], ['scratch', 1.5], ['knock', 2]]
const DAY: [Thing, number][] = [['musicbox', 2], ['giggle', 1.5], ['steps', 1.5], ['cry', 1]]

const way = new THREE.Vector3()
const face = new THREE.Vector3()

/** boxes, each of one colour (its sides a little darker) */
class Boxes {
  pos: number[] = []
  col: number[] = []
  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, g = r, b = r) {
    const c = [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]
    for (const [i, k] of [[[0, 1, 2, 3], 1], [[4, 5, 6, 7], 0.6], [[1, 4, 7, 2], 0.72], [[5, 0, 3, 6], 0.72], [[3, 2, 7, 6], 0.85], [[5, 4, 1, 0], 0.5]] as [number[], number][])
      for (const n of [0, 1, 2, 0, 2, 3]) {
        this.pos.push(...c[i[n]])
        this.col.push(r * k, g * k, b * k)
      }
  }
  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    return g
  }
}

/** the middle of the Still One's face, over its feet */
const HEAD = 2.72
/** the Still One: 3 blocks tall, its feet at 0, looking along +z */
const still = () => {
  const s = new Boxes()
  // (a breath lighter than a night sky, so that it is seen against one)
  const d = 0.07
  const body = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, k = 1) => s.add(x0, y0, z0, x1, y1, z1, d * k, d * k * 0.86, d * k)
  for (const x of [-0.17, 0.05]) body(x, 0, -0.07, x + 0.12, 1.25, 0.07)
  body(-0.2, 1.2, -0.1, 0.2, 2.1, 0.1, 1.15)
  body(-0.31, 2.02, -0.1, 0.31, 2.2, 0.1, 1.3)
  body(-0.06, 2.2, -0.06, 0.06, 2.42, 0.06)
  // arms to its shins, fingers
  for (const k of [-1, 1]) {
    const x = k * 0.35
    body(x - 0.05, 0.72, -0.05, x + 0.05, 2.18, 0.05, 1.2)
    for (let f = -1; f <= 1; f++) body(x + f * 0.045 - 0.013, 0.36, -0.02, x + f * 0.045 + 0.013, 0.74, 0.02, 2.4)
  }
  // a face like wax: two holes, and a mouth that goes on too far
  s.add(-0.2, 2.4, -0.16, 0.2, 3.04, 0.17, 0.62, 0.57, 0.5)
  s.add(-0.22, 2.86, -0.18, 0.22, 3.08, 0.1, d, d, d)
  for (const x of [-0.145, 0.045]) {
    s.add(x, 2.74, 0.165, x + 0.1, 2.89, 0.176, 0.012)
    s.add(x + 0.036, 2.8, 0.174, x + 0.064, 2.828, 0.181, 0.95, 0.16, 0.1)
    s.add(x + 0.03, 2.56, 0.168, x + 0.05, 2.74, 0.174, 0.16, 0.02, 0.02)
  }
  s.add(-0.1, 2.42, 0.165, 0.1, 2.64, 0.177, 0.03, 0, 0)
  for (let i = 0; i < 5; i++) {
    s.add(-0.092 + i * 0.038, 2.6, 0.176, -0.066 + i * 0.038, 2.64, 0.182, 0.7, 0.64, 0.45)
    s.add(-0.092 + i * 0.038, 2.42, 0.176, -0.066 + i * 0.038, 2.452, 0.182, 0.7, 0.64, 0.45)
  }
  return s.geometry()
}

export default class Haunts {
  private look = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })
  private one: THREE.Mesh
  private eyes: THREE.Mesh
  private eyePos: THREE.BufferAttribute
  /** each pair: where, and until when it is open (0: shut for good), when it blinks */
  private pairs = new Float64Array(MOST_EYES * 5)
  private eyesTill = 0
  private stared = 0

  /** how often the Still One was seen this night; waiting (0: it is not there), seen at, coming at you since */
  private times = 0
  private since = 0
  private seenAt = 0
  private lungeAt = 0
  private told = false
  private x = 0
  private y = 0
  private z = 0

  private dipAt = 0
  private next = 0
  private lastNight = 0
  private last: Thing | '' = ''
  private called = true
  private loaded = false
  private breathAt = 0

  constructor(private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private audio: Audio, private terrain: Terrain, private say: (name: string, words: string) => void) {
    this.one = new THREE.Mesh(still(), this.look)
    const g = new THREE.BufferGeometry()
    this.eyePos = new THREE.BufferAttribute(new Float32Array(MOST_EYES * 36), 3)
    this.eyePos.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', this.eyePos)
    const red = new Float32Array(MOST_EYES * 36)
    for (let i = 0; i < red.length; i += 3) red[i] = 1
    for (let i = 1; i < red.length; i += 3) red[i] = 0.13
    g.setAttribute('color', new THREE.BufferAttribute(red, 3))
    this.eyes = new THREE.Mesh(g, this.look)
    this.one.visible = this.eyes.visible = false
    this.one.frustumCulled = this.eyes.frustumCulled = false
    scene.add(this.one, this.eyes)
  }

  // ------------------------------------------------------------ four times a second

  tick(now: number, s: Scene) {
    // (the sounds are made once the player is in and sees the world, not while it loads)
    if (!this.loaded && s.calm) {
      this.loaded = true
      this.audio.loadHaunts(Object.keys(LOUD) as HauntName[])
    }
    if (s.night && this.lastNight !== s.day) {
      this.lastNight = s.day
      this.times = 0
      this.told = false
      this.called = false
      this.next = now + 14_000 + Math.random() * 9000
      if (s.blood) this.audio.haunt('siren', LOUD.siren, 0, 1500)
    }
    if (!this.next) this.next = now + 50_000
    if (!s.calm) {
      // (somebody in trouble has enough to look at)
      this.leave()
      this.eyesTill = 0
      this.next = Math.max(this.next, now + 6000)
      return
    }
    if (!s.night) {
      this.leave()
      this.eyesTill = 0
    }
    // it has stood there a while: steps, so that one turns round
    if (this.since && !this.seenAt) {
      if (!this.told && now - this.since > 7000) {
        this.told = true
        this.sound('steps', this.x - this.camera.position.x, this.z - this.camera.position.z, 2600)
      }
      if (now - this.since > WAIT_MS || Math.hypot(this.x - this.camera.position.x, this.z - this.camera.position.z) < 2.5) this.leave()
    }
    if (now < this.next) return
    const gap = s.night ? Math.max(17, 33 - s.day * 2) * (s.blood ? 0.75 : 1) : 95
    this.next = now + gap * (700 + Math.random() * 700)
    if (!s.night && s.day < 2) return
    // the sky's own voice, once a night
    if (s.night && !this.called && Math.random() < 0.4) {
      this.called = true
      this.audio.haunt('deep', LOUD.deep, Math.random() - 0.5, 2400)
      return
    }
    this.run(this.pick(s.night ? NIGHT : DAY, s), now, s.day)
  }

  private pick(from: [Thing, number][], s: Scene): Thing {
    let sum = 0
    for (const [t, k] of from) if (this.may(t, s)) sum += k
    let r = Math.random() * sum
    for (const [t, k] of from) if (this.may(t, s) && (r -= k) <= 0) return t
    return 'scream'
  }
  private may(t: Thing, s: Scene) {
    if (t === this.last) return false
    if (t === 'knock') return s.indoors
    // (not while a real one is at hand: that must be seen for what it is)
    if (t === 'still' || t === 'lights') return s.near > 9 && !this.since
    return true
  }

  /** make one happen now */
  run(t: Thing, now: number, day = 3) {
    this.last = t
    const a = Math.random() * Math.PI * 2
    const dx = Math.sin(a)
    const dz = Math.cos(a)
    if (t === 'eyes') this.open(now, day)
    else if (t === 'still') this.stand(now)
    else if (t === 'lights') {
      this.dipAt = now
      this.audio.haunt('lights', LOUD.lights)
    } else if (t === 'steps' || t === 'breath') {
      // right behind you
      this.camera.getWorldDirection(way)
      this.sound(t, -way.x + dx * 0.5, -way.z + dz * 0.5, t === 'steps' ? 2600 : 5000)
    } else if (t === 'scratch' || t === 'knock') this.sound(t, dx, dz, t === 'scratch' ? 3200 : 2200)
    else this.sound(t, dx, dz, t === 'giggle' ? 3600 : 2000)
  }

  /** a sound from (dx, dz) as one looks now: its side, and duller from behind */
  private sound(name: HauntName, dx: number, dz: number, height: number) {
    const d = Math.hypot(dx, dz) || 1
    this.camera.getWorldDirection(way)
    const flat = Math.hypot(way.x, way.z) || 1
    const side = (-way.z * dx + way.x * dz) / (d * flat)
    const ahead = (way.x * dx + way.z * dz) / (d * flat)
    this.audio.haunt(name, LOUD[name], side * 0.85, height * (ahead < 0 ? 0.7 : 1), 0.94 + Math.random() * 0.1)
  }

  /** held: it breathes in your ear (play.ts, while it lasts) */
  inYourEar(now: number) {
    if (now - this.breathAt < 2900) return
    this.breathAt = now
    this.audio.haunt('breath', LOUD.breath, Math.random() < 0.5 ? -0.8 : 0.8, 6000)
  }

  // ------------------------------------------------------------ eyes

  private open(now: number, day: number) {
    const most = Math.min(EYES[quality.get().name], 2 + day)
    const c = this.camera.position
    let n = 0
    this.pairs.fill(0)
    for (let i = 0; i < most * 3 && n < most; i++) {
      const a = Math.random() * Math.PI * 2
      const d = 15 + Math.random() * 13
      const x = c.x + Math.sin(a) * d
      const y = c.y - 3 + Math.random() * 7
      const z = c.z + Math.cos(a) * d
      if (this.solid(x, y, z)) continue
      const k = n++ * 5
      this.pairs[k] = x
      this.pairs[k + 1] = y
      this.pairs[k + 2] = z
      this.pairs[k + 3] = now + EYES_MS - Math.random() * 3000
      this.pairs[k + 4] = Math.random() * 3000
    }
    this.eyesTill = now + EYES_MS
    this.stared = 0
    this.audio.haunt('scratch', LOUD.scratch * 0.6, 0, 1800)
  }

  private drawEyes(now: number, dt: number) {
    const c = this.camera.position
    const p = this.eyePos.array as Float32Array
    this.camera.getWorldDirection(way)
    let o = 0
    for (let i = 0; i < MOST_EYES; i++) {
      const k = i * 5
      const x = this.pairs[k]
      const y = this.pairs[k + 1]
      const z = this.pairs[k + 2]
      const left = this.pairs[k + 3] - now
      const dx = c.x - x
      const dz = c.z - z
      const d = Math.hypot(dx, c.y - y, dz) || 1
      // looked straight at for half a second: shut, and gone
      if (left > 160 && -(way.x * dx + way.y * (c.y - y) + way.z * dz) / d > 0.99 && (this.stared += dt) > 0.5) {
        this.pairs[k + 3] = now + 150
        this.stared = 0
      }
      const blink = (now + this.pairs[k + 4]) % 3100
      const wide = left <= 0 ? 0 : Math.min(1, left / 150, Math.abs(blink - 130) / 130)
      // across, seen from the player
      const ax = dz / d
      const az = -dx / d
      const h = 0.11 * wide
      for (let e = -1; e <= 1; e += 2) {
        const ex = x + ax * 0.3 * e
        const ez = z + az * 0.3 * e
        const w = 0.16
        // (the outer corner stands higher: they are not friendly)
        const t = 0.07 * wide * e
        o = corner(p, o, ex - ax * w, y - h - t, ez - az * w)
        o = corner(p, o, ex + ax * w, y - h + t, ez + az * w)
        o = corner(p, o, ex + ax * w, y + h + t, ez + az * w)
        o = corner(p, o, ex - ax * w, y - h - t, ez - az * w)
        o = corner(p, o, ex + ax * w, y + h + t, ez + az * w)
        o = corner(p, o, ex - ax * w, y + h - t, ez - az * w)
      }
    }
    this.eyePos.needsUpdate = true
  }

  // ------------------------------------------------------------ the Still One

  private stand(now: number) {
    const c = this.camera.position
    const d = STANDS[Math.min(this.times, STANDS.length - 1)]
    this.camera.getWorldDirection(way)
    const behind = Math.atan2(-way.x, -way.z)
    for (let i = 0; i < 8; i++) {
      const a = behind + (Math.random() - 0.5) * 1.7
      const x = c.x + Math.sin(a) * d
      const z = c.z + Math.cos(a) * d
      // on the ground there, if it is about as high as yours; else on nothing at all
      let y = Math.floor(c.y - 1.5)
      for (let k = 2; k >= -3; k--)
        if (this.solid(x, y + k - 1, z)) {
          y += k
          break
        }
      if (this.solid(x, y + 0.5, z) || this.solid(x, y + 1.5, z) || this.solid(x, y + 2.5, z)) continue
      this.x = x
      this.y = y
      this.z = z
      this.since = now
      this.seenAt = this.lungeAt = 0
      this.told = false
      if (this.times === 2) this.say('Do not turn around', '')
      return
    }
  }
  private leave() {
    this.since = this.seenAt = this.lungeAt = 0
  }

  private drawStill(now: number) {
    const c = this.camera.position
    const o = this.one
    o.position.set(this.x, this.y, this.z)
    o.rotation.set(0, Math.atan2(c.x - this.x, c.z - this.z), 0)
    this.camera.getWorldDirection(way)
    if (this.lungeAt) {
      const k = Math.min(1, (now - this.lungeAt) / LUNGE_MS)
      if (now - this.lungeAt > FACE_MS) return this.leave()
      // its face in front of yours, shaking
      const shake = k < 1 ? 0 : Math.sin(now * 0.085) * 0.016
      // (a narrow screen: a little further off, so that all of it is in view)
      face.copy(c).addScaledVector(way, this.camera.aspect < 0.8 ? 1.05 : 0.78)
      const tilt = 0.05 + shake * 3
      const turn = o.rotation.y
      // (it tilts about its feet: they go where the head is then in front of you)
      const aside = Math.sin(tilt) * HEAD
      o.position.set(this.x + (face.x + Math.cos(turn) * aside - this.x) * k * k + shake, this.y + (face.y - Math.cos(tilt) * HEAD - this.y) * k * k + shake * 0.6, this.z + (face.z - Math.sin(turn) * aside - this.z) * k * k - shake)
      o.rotation.z = tilt
      return
    }
    if (this.seenAt) {
      if (now - this.seenAt < SEEN_MS) return
      this.times++
      if (this.times >= STANDS.length && options.get().scares) {
        this.times = 0
        this.lungeAt = now
        this.audio.haunt('face', LOUD.face)
        return
      }
      if (this.times >= STANDS.length) this.times = 0
      // the lights bend, and there is nobody
      this.dipAt ||= now - 800
      return this.leave()
    }
    // seen: in the middle of the view and nothing between
    const dx = this.x - c.x
    const dy = this.y + HEAD - c.y
    const dz = this.z - c.z
    const d = Math.hypot(dx, dy, dz) || 1
    if ((way.x * dx + way.y * dy + way.z * dz) / d < 0.9) return
    for (let s = 1; s < d - 0.5; s += 0.7) if (this.solid(c.x + (dx / d) * s, c.y + (dy / d) * s, c.z + (dz / d) * s)) return
    this.seenAt = now
    this.audio.haunt('sting', LOUD.sting * (0.55 + 0.15 * this.times))
  }

  private solid(x: number, y: number, z: number) {
    return !!SOLID[this.terrain.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))]
  }

  // ------------------------------------------------------------ each frame

  update(now: number, dt: number) {
    if ((this.eyes.visible = now < this.eyesTill)) this.drawEyes(now, dt)
    if (this.since) this.drawStill(now)
    this.one.visible = this.since > 0
    if (!this.dipAt) return
    const t = now - this.dipAt
    let lamp = 1
    for (let i = 1; i < DIP.length; i++)
      if (t < DIP[i][0]) {
        const k = (t - DIP[i - 1][0]) / (DIP[i][0] - DIP[i - 1][0])
        lamp = DIP[i - 1][1] + (DIP[i][1] - DIP[i - 1][1]) * k
        break
      }
    if (t >= DIP[DIP.length - 1][0]) this.dipAt = 0
    terrainUniforms.uLamp.value = lamp
  }

  dispose() {
    this.scene.remove(this.one, this.eyes)
    this.one.geometry.dispose()
    this.eyes.geometry.dispose()
    this.look.dispose()
    this.audio.dropHaunts()
    terrainUniforms.uLamp.value = 1
  }
}

const corner = (p: Float32Array, o: number, x: number, y: number, z: number) => {
  p[o] = x
  p[o + 1] = y
  p[o + 2] = z
  return o + 3
}
