/**
 * What hangs in the dark far off in a One Block horror world (looks only): broken towers on ragged islands all
 * round, and the Leviathan, a long skeleton that swims through the sky at night and has seen you. Flat dark
 * shapes a little darker than the sky behind them, in two meshes (two draw calls, about 700 triangles), made once
 * as such a world begins and disposed of when it is left. They go with the camera: nobody ever gets there.
 */
import * as THREE from 'three'

/** how far off (blocks; inside the sky's dome) */
const FAR = 235

/** the same dice every time */
const dice = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

/** boxes as flat quads facing the middle, one after another into plain arrays */
class Shapes {
  pos: number[] = []
  col: number[] = []
  /** a quad through four corners, lit k (1: the shape's colour; more: an eye) */
  quad(p: number[], k: number) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])
      this.col.push(k, k, k)
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    return g
  }
}

/** broken towers on ragged islands, all the way round */
const ruins = () => {
  const s = new Shapes()
  const r = dice(4711)
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + r() * 0.3
    const d = FAR - 30 * r()
    const y = -26 + r() * 58
    const w = 12 + r() * 26
    /** (u, v): along the island and up, in blocks */
    const at = (u: number, v: number) => {
      const b = a + u / d
      return [Math.sin(b) * d, y + v, Math.cos(b) * d]
    }
    const rect = (u0: number, v0: number, u1: number, v1: number, k = 1) => s.quad([...at(u0, v0), ...at(u1, v0), ...at(u1, v1), ...at(u0, v1)], k)
    // the land, thinner step by step to a point below
    for (let k = 0; k < 5; k++) {
      const half = (w / 2) * (1 - k / 5) * (0.8 + r() * 0.3)
      const off = (r() - 0.5) * 3
      rect(-half + off, -4 * (k + 1), half + off, -4 * k)
    }
    // towers, their tops bitten off
    const towers = 1 + Math.floor(r() * 3)
    for (let t = 0; t < towers; t++) {
      const u = (r() - 0.5) * w * 0.7
      const tw = 3 + r() * 5
      const h = 9 + r() * 26
      rect(u - tw / 2, 0, u + tw / 2, h)
      rect(u - tw / 2, h, u - tw / 2 + tw * 0.3, h + 2 + r() * 4)
      if (r() > 0.4) rect(u + tw * 0.15, h, u + tw / 2, h + 1 + r() * 3)
      // one lit window: somebody is home
      if (t === 0 && i % 4 === 1) rect(u - 0.6, h * 0.62, u + 0.6, h * 0.62 + 1.8, 5)
    }
  }
  return s.geometry()
}

/** the Leviathan, its head at the front (+x), about 120 blocks long, flat (it faces the middle) */
const leviathan = () => {
  const s = new Shapes()
  const rect = (x0: number, y0: number, x1: number, y1: number, k = 1, z = 0) => s.quad([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z], k)
  // the spine, a bone at a time, waving; ribs hang from the front half
  for (let i = 0; i < 26; i++) {
    const x = 30 - i * 4
    const y = Math.sin(i * 0.42) * 5
    const h = Math.max(0.8, 4.6 - i * 0.15)
    rect(x - 1.7, y - h / 2, x + 1.7, y + h / 2)
    rect(x - 0.5, y + h / 2, x + 0.6, y + h / 2 + h * 0.7)
    if (i < 15) {
      const len = 15 - Math.abs(i - 5) * 1.3
      for (let k = 0; k < 4; k++) rect(x - 0.6 - k * 0.7, y - h / 2 - ((k + 1) * len) / 4, x + 0.5 - k * 0.7, y - h / 2 - (k * len) / 4)
    }
  }
  // the skull: brow, jaw, teeth
  rect(31, -3, 47, 8)
  rect(44, -2, 56, 5)
  rect(33, -10, 53, -6.5)
  for (let i = 0; i < 6; i++) rect(38 + i * 3, -5.4, 39.3 + i * 3, -2)
  for (let i = 0; i < 5; i++) rect(39.5 + i * 3, -6.5, 40.6 + i * 3, -4.6)
  // two arms that trail
  for (const [ax, k] of [[18, 1], [4, 0.8]] as const)
    for (let i = 0; i < 7; i++) rect(ax - i * 2.6 * k, -8 - i * 3.2 * k, ax + 1.6 - i * 2.6 * k, -4.4 - i * 3.2 * k)
  // the eyes (in front of the skull)
  rect(41, 2, 44.4, 5, 30, 0.5)
  rect(48, 1.4, 50.4, 3.6, 30, 0.5)
  return s.geometry()
}

export default class Skyline {
  private group = new THREE.Group()
  private dark = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })
  private beast: THREE.Mesh
  private ruins: THREE.Mesh
  /** how far out of the deep the Leviathan is (0 .. 1, eased) */
  private up = 0

  constructor(private scene: THREE.Scene) {
    this.ruins = new THREE.Mesh(ruins(), this.dark)
    this.beast = new THREE.Mesh(leviathan(), this.dark)
    // (the ruins are all round, always in view; the Leviathan is drawn only while it is looked at)
    this.ruins.frustumCulled = false
    this.group.add(this.ruins, this.beast)
    scene.add(this.group)
  }

  /** each frame: with the camera, a little darker than the sky's edge; night: the Leviathan comes up */
  update(camera: THREE.Vector3, horizon: THREE.Color, night: boolean, now: number, dt: number) {
    this.group.position.set(camera.x, 63, camera.z)
    // (by night the sky is near black: the shapes stay a breath lighter than nothing)
    this.dark.color.copy(horizon).multiplyScalar(0.5)
    const c = this.dark.color
    if (c.r + c.g + c.b < 0.06) c.setRGB(0.032, 0.014, 0.022)
    this.up += ((night ? 1 : 0) - this.up) * Math.min(1, dt * 0.12)
    const b = this.beast
    b.visible = this.up > 0.02
    if (!b.visible) return
    // once round in about six minutes, slowly up and down
    const a = 0.8 - now * 0.0000175
    const y = -90 + 120 * this.up + Math.sin(now * 0.00012) * 14
    b.position.set(Math.sin(a) * (FAR - 45), y, Math.cos(a) * (FAR - 45))
    b.rotation.set(0, a + Math.PI, Math.sin(now * 0.00021) * 0.09)
  }

  dispose() {
    this.scene.remove(this.group)
    this.ruins.geometry.dispose()
    this.beast.geometry.dispose()
    this.dark.dispose()
  }
}
