/**
 * The New Year's fireworks over the event island (sim/eventIsland.ts FIREWORKS_AT), seen from every island:
 * a spark climbs, then opens into a ball of falling sparks. MEDIUM and HIGH only (LOW has no sparks).
 *
 * Cheap by design: a fixed pool of BURSTS bursts of SPARKS sparks in one THREE.Points (one draw call, small
 * squares). The vertex shader flies them from their start, way and time; a frame changes one number (the time),
 * and a new burst writes its own part of the pool, one a frame at most. Nothing allocated.
 */
import * as THREE from 'three'
import { quality } from '../bloxity/quality'
import { FIREWORKS_AT } from '../../../server/src/sim/eventIsland.ts'
import { festive } from './art'

const BURSTS = 6
const SPARKS = 72
/** the climb (s), then the sparks' life (s) */
const RISE = 1.2
const LIFE = 1.9
const COLORS = [0xff5a4d, 0xffd84d, 0x5fd8ff, 0x9dff7a, 0xff7ad9, 0xc9a2ff, 0xffffff].map(c => new THREE.Color(c))

const vertexShader = /* glsl */ `
attribute vec3 aGo;
attribute float aStart;
attribute vec3 aColor;
uniform float uTime;
uniform float uSize;
varying vec4 vColor;
void main() {
  float t = uTime - aStart;
  vec3 p = position;
  float glow = 1.0;
  if (t < ${RISE.toFixed(2)}) {
    // climbing: one spark (the first; the others wait inside it), slowing
    float k = 1.0 - t / ${RISE.toFixed(2)};
    p.y -= 26.0 * k * k;
    glow = aGo.x == 0.0 && aGo.z == 0.0 ? 0.8 : 0.0;
  } else {
    float s = t - ${RISE.toFixed(2)};
    p += aGo * (1.0 - exp(-2.4 * s)) - vec3(0.0, 1.6 * s * s, 0.0);
    glow = clamp(1.0 - s / ${LIFE.toFixed(2)}, 0.0, 1.0);
  }
  vColor = vec4(aColor, glow);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // (over, or not begun: outside the view, no pixels at all)
  if (t < 0.0 || glow <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = clamp(uSize * (0.35 + 0.65 * glow) / max(1.0, -mv.z), 2.0, 12.0);
}
`
const fragmentShader = /* glsl */ `
varying vec4 vColor;
void main() {
  gl_FragColor = vColor;
}
`

export default class Fireworks {
  readonly points: THREE.Points
  private material: THREE.ShaderMaterial
  private from = new THREE.BufferAttribute(new Float32Array(BURSTS * SPARKS * 3), 3)
  private go = new THREE.BufferAttribute(new Float32Array(BURSTS * SPARKS * 3), 3)
  private start = new THREE.BufferAttribute(new Float32Array(BURSTS * SPARKS).fill(-100), 1)
  private color = new THREE.BufferAttribute(new Float32Array(BURSTS * SPARKS * 3), 3)
  private next = 0
  /** the next one goes up at this time (s) */
  private at = 0

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', this.from)
    g.setAttribute('aGo', this.go)
    g.setAttribute('aStart', this.start)
    g.setAttribute('aColor', this.color)
    for (const a of [this.from, this.go, this.start, this.color]) a.setUsage(THREE.DynamicDrawUsage)
    this.material = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uSize: { value: 300 } }, vertexShader, fragmentShader, transparent: true, depthWrite: false })
    this.points = new THREE.Points(g, this.material)
    this.points.frustumCulled = false
    this.points.matrixAutoUpdate = false
    this.points.visible = false
    scene.add(this.points)
  }

  /** burst `b` of the pool goes up at `t` */
  private launch(b: number, t: number) {
    const o = b * SPARKS
    const x = FIREWORKS_AT.x + (Math.random() - 0.5) * 30
    const y = FIREWORKS_AT.y + 14 + Math.random() * 12
    const z = FIREWORKS_AT.z - Math.random() * 6
    const size = 7 + Math.random() * 5
    const one = COLORS[Math.floor(Math.random() * COLORS.length)]
    const two = COLORS[Math.floor(Math.random() * COLORS.length)]
    for (let i = 0; i < SPARKS; i++) {
      this.from.setXYZ(o + i, x, y, z)
      this.start.setX(o + i, t)
      // even over a ball (the golden angle); the first straight up: it is the one that climbs
      const v = 1 - (2 * i) / (SPARKS - 1)
      const r = i === 0 ? 0 : Math.sqrt(Math.max(0, 1 - v * v))
      const a = i * 2.39996
      const k = size * (i % 3 === 0 ? 0.6 : 1)
      this.go.setXYZ(o + i, Math.cos(a) * r * k, v * k, Math.sin(a) * r * k)
      const c = i % 3 === 0 ? two : one
      this.color.setXYZ(o + i, c.r, c.g, c.b)
    }
    for (const a of [this.from, this.go, this.start, this.color]) {
      a.updateRange.offset = o * a.itemSize
      a.updateRange.count = SPARKS * a.itemSize
      a.needsUpdate = true
    }
  }

  /** per frame: now (s), whether the islands are played on, the drawing's height (px), how much night it is (0..1) */
  update(now: number, on: boolean, height: number, night: number) {
    const q = quality.get().name
    on &&= q !== 'LOW'
    if (on !== this.points.visible) {
      this.points.visible = on
      this.at = now + 1
    }
    if (!on) return
    this.material.uniforms.uTime.value = now
    this.material.uniforms.uSize.value = height * 0.42
    if (now < this.at) return
    this.launch(this.next, now)
    this.next = (this.next + 1) % (q === 'HIGH' ? BURSTS : BURSTS - 2)
    // by day one now and then, at night a show; in the year's first minutes, as many as the pool has
    this.at = now + (festive() ? 0.55 : night > 0.3 ? 0.9 + Math.random() * 1.6 : 4 + Math.random() * 5)
  }
}
