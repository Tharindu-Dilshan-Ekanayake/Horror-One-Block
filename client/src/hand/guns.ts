/**
 * The guns' models (server/src/sim/content/data/guns.ts), built from coloured boxes: held in the
 * player's hand, by other players and on the lobby's stall. The muzzle points down -z, the grip is at
 * the origin; one geometry each, about 100 to 250 triangles, made the first time it is held.
 */
import * as THREE from 'three'

/** a box: its middle (x, y, z), its size (w, h, l) and colour; mirrored: another at -x */
export type Box = [x: number, y: number, z: number, w: number, h: number, l: number, color: number, mirrored?: 1]

const STEEL = 0x3c4048
const DARK = 0x23252a
const LIGHT = 0x7c828c
const WOOD = 0x8a5a30
const WOOD_D = 0x5e3a1c
const BRASS = 0xd9a441
const TAN = 0x8c7a55
const GREEN = 0x4c5a3a

const MODELS: Record<string, Box[]> = {
  pistol: [
    [0, 0, 0.01, 0.055, 0.15, 0.075, DARK], [0, -0.075, 0.02, 0.06, 0.02, 0.085, LIGHT],
    [0, 0.1, -0.1, 0.06, 0.06, 0.32, STEEL], [0, 0.065, -0.1, 0.05, 0.025, 0.28, DARK], [0, 0.1, -0.265, 0.03, 0.03, 0.02, 0x101114],
    [0, 0.135, 0.03, 0.045, 0.014, 0.02, DARK], [0, 0.135, -0.24, 0.014, 0.016, 0.02, 0xff7a3c], [0.031, 0.1, 0.02, 0.004, 0.035, 0.07, LIGHT, 1],
    [0, 0.03, -0.065, 0.02, 0.012, 0.075, DARK], [0, 0.045, -0.1, 0.02, 0.04, 0.012, DARK]
  ],
  smg: [
    [0, 0, 0.01, 0.055, 0.14, 0.07, DARK], [0, 0.1, -0.12, 0.075, 0.09, 0.36, STEEL], [0, 0.15, -0.12, 0.03, 0.015, 0.34, DARK],
    [0, 0.1, -0.36, 0.035, 0.035, 0.14, 0x15161a], [0, -0.03, -0.17, 0.045, 0.22, 0.06, LIGHT], [0, 0.1, 0.13, 0.03, 0.03, 0.16, DARK],
    [0, 0.05, 0.215, 0.04, 0.13, 0.025, DARK], [0, 0.175, -0.26, 0.012, 0.035, 0.015, DARK], [0.04, 0.115, -0.05, 0.006, 0.02, 0.05, BRASS]
  ],
  shotgun: [
    [0, -0.01, 0.03, 0.055, 0.11, 0.08, WOOD_D], [0, 0.0, 0.17, 0.06, 0.1, 0.24, WOOD], [0, -0.005, 0.295, 0.065, 0.12, 0.02, DARK],
    [0, 0.085, -0.06, 0.07, 0.09, 0.22, STEEL], [0, 0.105, -0.42, 0.04, 0.04, 0.54, 0x2a2c31], [0, 0.06, -0.38, 0.035, 0.035, 0.44, STEEL],
    [0, 0.058, -0.32, 0.075, 0.06, 0.16, WOOD], [0.037, 0.095, -0.05, 0.005, 0.03, 0.08, BRASS], [0, 0.132, -0.67, 0.014, 0.016, 0.02, 0xe8e2c8]
  ],
  rifle: [
    [0, -0.01, 0.02, 0.05, 0.14, 0.07, WOOD_D], [0, 0.085, -0.06, 0.07, 0.1, 0.3, STEEL], [0, 0.07, 0.2, 0.05, 0.1, 0.24, WOOD],
    [0, 0.08, -0.3, 0.07, 0.07, 0.2, WOOD], [0, 0.1, -0.5, 0.028, 0.028, 0.26, 0x1c1d21], [0, 0.135, -0.36, 0.022, 0.022, 0.2, STEEL],
    [0, -0.03, -0.12, 0.045, 0.13, 0.08, DARK], [0, -0.1, -0.16, 0.045, 0.08, 0.08, DARK], [0, 0.15, -0.58, 0.014, 0.05, 0.02, DARK],
    [0, 0.15, -0.09, 0.03, 0.03, 0.03, DARK], [0.038, 0.1, -0.03, 0.006, 0.025, 0.09, LIGHT]
  ],
  sniper: [
    [0, -0.005, 0.02, 0.05, 0.12, 0.07, GREEN], [0, 0.03, 0.2, 0.055, 0.12, 0.28, GREEN], [0, 0.03, 0.345, 0.06, 0.13, 0.02, DARK],
    [0, 0.07, -0.13, 0.06, 0.08, 0.4, GREEN], [0, 0.095, -0.6, 0.03, 0.03, 0.66, 0x1b1c20], [0, 0.095, -0.95, 0.045, 0.045, 0.07, DARK],
    [0, 0.175, -0.07, 0.055, 0.055, 0.24, DARK], [0, 0.175, -0.205, 0.07, 0.07, 0.05, STEEL], [0, 0.175, 0.055, 0.045, 0.045, 0.015, 0x59c8ff],
    [0, 0.125, -0.07, 0.02, 0.05, 0.03, DARK], [0.045, 0.1, 0.02, 0.05, 0.018, 0.018, LIGHT], [0, 0.0, -0.13, 0.04, 0.09, 0.07, DARK]
  ],
  heavy_gun: [
    [0, 0, 0.03, 0.055, 0.13, 0.07, DARK], [0, 0.1, -0.05, 0.11, 0.14, 0.38, TAN], [0, 0.18, -0.08, 0.09, 0.025, 0.26, DARK],
    [0, 0.115, -0.45, 0.075, 0.075, 0.44, 0x34373d], [0, 0.115, -0.72, 0.04, 0.04, 0.16, 0x17181b], [0, 0.115, -0.81, 0.06, 0.06, 0.05, DARK],
    [-0.12, 0.05, -0.08, 0.13, 0.15, 0.17, GREEN], [-0.06, 0.14, -0.08, 0.06, 0.03, 0.09, BRASS], [0, 0.09, 0.2, 0.06, 0.1, 0.16, DARK],
    [0, 0.235, -0.25, 0.022, 0.022, 0.16, WOOD], [0.055, 0.0, -0.5, 0.015, 0.16, 0.015, LIGHT, 1], [0, 0.17, -0.62, 0.014, 0.04, 0.016, DARK]
  ],
  void_ray: [
    [0, 0, 0.01, 0.055, 0.14, 0.075, 0x2a1840], [0, 0.1, -0.08, 0.1, 0.1, 0.28, 0x4a2a78], [0, 0.1, -0.08, 0.108, 0.03, 0.2, 0xb06bff],
    [0, 0.1, -0.3, 0.06, 0.06, 0.18, 0xd8b4ff], [0, 0.1, -0.27, 0.09, 0.09, 0.02, 0x2a1840], [0, 0.1, -0.33, 0.085, 0.085, 0.02, 0x2a1840], [0, 0.1, -0.41, 0.075, 0.075, 0.05, 0x4a2a78],
    [0, 0.1, -0.44, 0.035, 0.035, 0.02, 0xffffff], [0, 0.175, -0.02, 0.03, 0.05, 0.12, 0x2a1840], [0, 0.1, 0.1, 0.07, 0.07, 0.09, 0x2a1840], [0.056, 0.1, -0.02, 0.01, 0.06, 0.06, 0xf4d8ff, 1]
  ],
  flamethrower: [
    [0, 0, 0.02, 0.055, 0.14, 0.07, DARK], [0, 0.09, -0.08, 0.09, 0.09, 0.34, 0x8a2a1c], [0, 0.09, -0.4, 0.05, 0.05, 0.32, STEEL], [0, 0.09, -0.57, 0.085, 0.085, 0.07, DARK],
    [0, 0.04, -0.6, 0.03, 0.03, 0.05, 0xffa030], [0, -0.03, -0.24, 0.05, 0.12, 0.06, DARK], [0.085, 0.07, 0.14, 0.1, 0.12, 0.3, 0xc23a22, 1], [0.085, 0.07, -0.02, 0.05, 0.05, 0.04, BRASS, 1],
    [0, 0.155, -0.1, 0.03, 0.025, 0.2, BRASS], [0.05, 0.09, -0.12, 0.006, 0.04, 0.12, 0xffd23f, 1]
  ],
  mining_laser: [
    [0, 0, 0.02, 0.055, 0.14, 0.075, DARK], [0, 0.1, -0.05, 0.12, 0.12, 0.32, 0xd98a1c], [0, 0.17, -0.05, 0.08, 0.03, 0.22, DARK], [0, 0.1, -0.29, 0.09, 0.09, 0.16, STEEL],
    [0, 0.1, -0.42, 0.05, 0.05, 0.12, LIGHT], [0, 0.1, -0.5, 0.075, 0.075, 0.05, DARK], [0, 0.1, -0.53, 0.035, 0.035, 0.02, 0xff5a3c], [0.062, 0.1, -0.05, 0.006, 0.05, 0.2, 0x23252a, 1], [0, 0.1, 0.14, 0.08, 0.08, 0.07, 0xff7a3c]
  ],
  gold_minigun: [
    [0, 0, 0.05, 0.055, 0.13, 0.07, DARK], [0, 0.09, -0.02, 0.15, 0.16, 0.28, 0xe8b42c], [0, 0.18, 0.02, 0.05, 0.04, 0.2, 0x8a6410], [0, 0.09, -0.19, 0.13, 0.13, 0.05, 0x8a6410],
    [0.035, 0.125, -0.5, 0.03, 0.03, 0.62, 0xffd86a, 1], [0.035, 0.055, -0.5, 0.03, 0.03, 0.62, 0xd9a02a, 1], [0, 0.09, -0.46, 0.12, 0.12, 0.03, 0x8a6410], [0, 0.09, -0.78, 0.12, 0.12, 0.04, 0xe8b42c],
    [-0.14, 0.03, -0.02, 0.13, 0.17, 0.18, GREEN], [-0.08, 0.12, -0.02, 0.06, 0.03, 0.08, BRASS]
  ],
  antimatter: [
    [0, -0.005, 0.02, 0.05, 0.12, 0.07, 0x10242c], [0, 0.03, 0.2, 0.06, 0.12, 0.28, 0xe6eef2], [0, 0.03, 0.345, 0.065, 0.13, 0.02, 0x10242c], [0, 0.08, -0.14, 0.09, 0.11, 0.42, 0xe6eef2],
    [0, 0.08, -0.14, 0.098, 0.03, 0.34, 0x39e6ff], [0.03, 0.1, -0.6, 0.02, 0.07, 0.56, 0x1c3a46, 1], [0, 0.1, -0.6, 0.022, 0.022, 0.54, 0x9ff6ff], [0, 0.1, -0.9, 0.1, 0.1, 0.06, 0xe6eef2],
    [0, 0.185, -0.08, 0.055, 0.055, 0.24, 0x10242c], [0, 0.185, -0.205, 0.07, 0.07, 0.04, 0x39e6ff], [0, 0.0, -0.14, 0.045, 0.08, 0.08, 0x39e6ff]
  ]
}

/** the end of its barrel, blocks down -z from the grip (tracers and flashes begin there) */
export const MUZZLE: Record<string, number> = { pistol: 0.28, smg: 0.44, shotgun: 0.7, rifle: 0.64, sniper: 1, heavy_gun: 0.84, void_ray: 0.46, flamethrower: 0.63, mining_laser: 0.54, gold_minigun: 0.82, antimatter: 0.94 }

export const isGunModel = (id: string) => id in MODELS

/** one geometry (position, normal, colour) out of coloured boxes */
export const boxesGeometry = (boxes: Box[]) => {
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const c = new THREE.Color()
  const add = (x: number, y: number, z: number, w: number, h: number, l: number, color: number) => {
    c.set(color)
    for (let axis = 0; axis < 3; axis++)
      for (const s of [1, -1]) {
        const n = [0, 0, 0]
        n[axis] = s
        const half = [w / 2, h / 2, l / 2]
        const u = (axis + 1) % 3
        const v = (axis + 2) % 3
        const corner = (a: number, b: number) => {
          const p = [x, y, z]
          p[axis] += s * half[axis]
          p[u] += a * half[u] * s
          p[v] += b * half[v]
          return p
        }
        // (a face lit from above a little, darker below: the boxes read as metal)
        const k = axis === 1 ? (s > 0 ? 1.18 : 0.7) : 1
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
          pos.push(...corner(a, b))
          nor.push(...n)
          col.push(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k))
        }
      }
  }
  for (const [x, y, z, bw, h, l, color, mirrored] of boxes) {
    add(x, y, z, bw, h, l, color)
    if (mirrored) add(-x, y, z, bw, h, l, color)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}

const made = new Map<string, THREE.BufferGeometry>()
/** a gun's geometry (shared by whoever draws it; never disposed: eleven at most) */
export const gunGeometry = (id: string) => {
  let g = made.get(id)
  if (!g) made.set(id, (g = boxesGeometry(MODELS[id] ?? [])))
  return g
}
