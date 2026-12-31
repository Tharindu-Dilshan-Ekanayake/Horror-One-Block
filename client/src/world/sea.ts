/**
 * The sea round the islands (server/src/sim/plots.ts), out to the horizon: its surface and the sand under it,
 * a mesh each for the whole layout and past it, in place of a face per block in 256 chunks. Where an island
 * is (its own ground, the event island) there is a hole: the terrain draws that.
 *
 * Cheap by design: about 1500 triangles in all, never remeshed, no memory per chunk. On LOW the surface is
 * solid, so a weak graphics chip never blends a see-through layer over the whole screen and the floor under
 * it is not drawn at all; from under water (every preset) the surface is see-through and the floor is there.
 * Far off, the water's picture fades into its even colour: one look at the texture a pixel, no shimmer.
 */
import * as THREE from 'three'
import { ATLAS_TILES } from '../voxel/atlasTiles'
import { atlasPixels } from '../voxel/atlasPaint'
import { GRADE, LIGHT_CURVE, terrainUniforms } from '../voxel/material'
import { quality } from '../bloxity/quality'
import { B, FACE_TILES } from '../../../server/src/sim/blocks.ts'
import { LAYOUT_HALF, SEA_FLOOR, SEA_Y, isSea, landY } from '../../../server/src/sim/plots.ts'

/** the surface sits 2 px under the block's top (sim/water.ts liquidTop) */
const SURFACE = SEA_Y + 14 / 16
/** the sea goes on this far past the layout: the fog is whole before its end from anywhere in it */
const BEYOND = 420
/** the picture is even from here on (blocks from the eye) */
const EVEN_AT = 110
/** and this much of the way there close by (the ripples of a pool, tiled over a whole sea, are stripes) */
const EVEN_NEAR = 0.45

const vertexShader = /* glsl */ `
${LIGHT_CURVE}
/** sky light down there (1 at the surface) */
uniform float uLit;
uniform vec3 uTint;
varying vec3 vColor;
varying vec2 vAt;
varying float vFar;
#include <fog_pars_vertex>
void main() {
  vAt = position.xz;
  vColor = uTint * lightCurve(uLit, 0.0);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vFar = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`
const fragmentShader = /* glsl */ `
uniform sampler2D map;
/** the tile's corner in the atlas (xy) and its size there (z) */
uniform vec3 uTile;
/** the tile's even colour */
uniform vec3 uEven;
varying vec3 vColor;
varying vec2 vAt;
varying float vFar;
#include <fog_pars_fragment>
${GRADE}
void main() {
  vec3 t = mix(texture2D(map, uTile.xy + fract(vAt) * uTile.z).rgb, uEven, clamp(${EVEN_NEAR} + vFar * ${((1 - EVEN_NEAR) / EVEN_AT).toFixed(6)}, 0.0, 1.0));
  #ifdef CLEAR
    gl_FragColor = vec4(grade(t * vColor), 0.78);
  #else
    gl_FragColor = vec4(grade(t * vColor), 1.0);
  #endif
  #include <fog_fragment>
}
`

/** the tile of a block's top in the atlas: its corner without the 1/8 texel edge, and its size */
const tileOf = (id: number) => {
  const tile = FACE_TILES[id * 6 + 2]
  const px = 1 / (ATLAS_TILES * 16)
  return new THREE.Vector3(((tile % ATLAS_TILES) * 16 + 0.125) * px, (Math.floor(tile / ATLAS_TILES) * 16 + 0.125) * px, 15.75 * px)
}

/** the squares of the layout where `on` is so, as few rectangles as rows allow, and the ring past the layout */
const rectangles = (on: (x: number, z: number) => boolean) => {
  const out: number[] = []
  // the runs of the row above that may still grow: from, to, their rectangle's place in `out`
  let open: [number, number, number][] = []
  for (let z = -LAYOUT_HALF; z < LAYOUT_HALF; z++) {
    const next: [number, number, number][] = []
    let from = NaN
    for (let x = -LAYOUT_HALF; x <= LAYOUT_HALF; x++) {
      const here = x < LAYOUT_HALF && on(x, z)
      if (here && from !== from) from = x
      if (here || from !== from) continue
      const above = open.find(r => r[0] === from && r[1] === x)
      if (above) {
        out[above[2] + 3] = z + 1
        next.push(above)
      } else {
        next.push([from, x, out.length])
        out.push(from, z, x, z + 1)
      }
      from = NaN
    }
    open = next
  }
  const a = LAYOUT_HALF
  const b = LAYOUT_HALF + BEYOND
  out.push(-b, -b, b, -a, -b, a, b, b, -b, -a, -a, a, a, -a, b, a)
  return out
}

/** the rectangles as one flat mesh at height y, facing up */
const sheet = (rects: number[], y: number) => {
  const n = rects.length / 4
  const pos = new Float32Array(n * 12)
  const index = new Uint16Array(n * 6)
  for (let i = 0; i < n; i++) {
    const [x0, z0, x1, z1] = [rects[i * 4], rects[i * 4 + 1], rects[i * 4 + 2], rects[i * 4 + 3]]
    pos.set([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0], i * 12)
    index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return g
}

export default class Sea {
  readonly surface: THREE.Mesh
  readonly floor: THREE.Mesh
  private solid: THREE.ShaderMaterial
  private clear: THREE.ShaderMaterial
  /** the surface from below */
  private below: THREE.ShaderMaterial
  private even: [number, THREE.Color][]
  private evenDone = false

  constructor(scene: THREE.Scene) {
    const make = (id: number, tint: THREE.Color, lit: number, more: Partial<THREE.ShaderMaterialParameters> = {}) =>
      new THREE.ShaderMaterial({
        // (the terrain's own light, fog and atlas: one write updates all)
        uniforms: { ...terrainUniforms, uTile: { value: tileOf(id) }, uTint: { value: tint }, uLit: { value: lit }, uEven: { value: new THREE.Color(1, 1, 1) } },
        vertexShader,
        fragmentShader,
        fog: true,
        ...more
      })
    // (brighter than a pool's water, mesher.ts WATER: a sunny sea)
    const blue = new THREE.Color(0.38, 0.86, 1.5)
    this.solid = make(B.water, blue, 1)
    this.clear = make(B.water, blue, 1, { defines: { CLEAR: 1 }, transparent: true, depthWrite: false })
    this.below = make(B.water, blue, 1, { defines: { CLEAR: 1 }, transparent: true, depthWrite: false, side: THREE.BackSide })
    // (the light the water lets down to it, and its blue: the shallows by the islands look lighter)
    const sand = make(B.sand, new THREE.Color(0.42, 0.78, 1.05), 1 - (SEA_Y - SEA_FLOOR) / 15)
    this.even = [
      [B.water, this.solid.uniforms.uEven.value as THREE.Color],
      [B.water, this.clear.uniforms.uEven.value as THREE.Color],
      [B.water, this.below.uniforms.uEven.value as THREE.Color],
      [B.sand, sand.uniforms.uEven.value as THREE.Color]
    ]
    this.surface = new THREE.Mesh(sheet(rectangles(isSea), SURFACE), this.solid)
    this.floor = new THREE.Mesh(sheet(rectangles((x, z) => isSea(x, z) && landY(x, z) === SEA_FLOOR), SEA_FLOOR + 1), sand)
    for (const m of [this.surface, this.floor]) {
      m.matrixAutoUpdate = false
      m.frustumCulled = false
      m.visible = false
      scene.add(m)
    }
    // solid: after the land, which hides much of it (fewer pixels); see-through: before anything else that is
    // (name tags, drops, lamps' halos: they would be under it)
    this.surface.renderOrder = this.floor.renderOrder = 1
  }

  /** stand-ins for the shader warm-up (main.ts; g: an empty geometry): each look of the surface compiled before it is needed */
  warmKit(g: THREE.BufferGeometry) {
    return [this.solid, this.clear, this.below].map(m => new THREE.Mesh(g, m))
  }

  /** the pictures' even colours, once they are painted (atlasPaint.ts: a moment after the start) */
  private findEven() {
    const n = ATLAS_TILES * 16
    for (const [id, out] of this.even) {
      const tile = FACE_TILES[id * 6 + 2]
      const ox = (tile % ATLAS_TILES) * 16
      const oy = Math.floor(tile / ATLAS_TILES) * 16
      let r = 0
      let g = 0
      let b = 0
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          const k = ((oy + y) * n + ox + x) * 4
          r += atlasPixels[k]
          g += atlasPixels[k + 1]
          b += atlasPixels[k + 2]
        }
      if (!r && !g && !b) return
      out.setRGB(r / 65280, g / 65280, b / 65280)
    }
    this.evenDone = true
  }

  /** each frame: shown in a world of islands; from above on LOW solid (and no floor), else see-through. Nothing allocated */
  update(on: boolean, underwater: boolean) {
    if (on !== this.surface.visible) this.surface.visible = on
    if (!on) {
      if (this.floor.visible) this.floor.visible = false
      return
    }
    if (!this.evenDone) this.findEven()
    const solid = !underwater && quality.get().name === 'LOW'
    const look = underwater ? this.below : solid ? this.solid : this.clear
    if (this.surface.material !== look) {
      this.surface.material = look
      this.surface.renderOrder = solid ? 1 : -0.5
    }
    if (this.floor.visible === solid) this.floor.visible = !solid
  }
}
