/**
 * Instanced meshes drawn cheaply: the matrices, colours and own per-instance numbers of ALL of them in one buffer on
 * the graphics chip, sent once a frame. As three does it, each mesh has up to three buffers, each sent by itself, and
 * its vertex layout is set up anew every time it is drawn (an InstancedMesh may share its geometry with another); with
 * ten kinds of monsters about that was a good part of a slow phone's frame. Here a mesh has its own place in the
 * buffer for good, so three keeps the layout once made: for its renderer the mesh is a plain one with an instanced
 * geometry (three r137: WebGLBindingStates.setup). The mesh's own arrays stay what they were (setMatrixAt,
 * setColorAt, picking); `send` copies the first n over.
 */
import * as THREE from 'three'

const MATRIX = 16
const COLOR = 3
/** numbers of its own a mesh may have per instance */
const OWN = 4
const STRIDE = MATRIX + COLOR + OWN
/** instances in one buffer (94 KB); more meshes than fit: another buffer */
const ROOM = 1024

type Pool = { buffer: THREE.InstancedInterleavedBuffer; used: number }
let pool: Pool | null = null

/** room for n instances: where it begins */
const take = (n: number) => {
  if (!pool || pool.used + n > ROOM) {
    const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(Math.max(ROOM, n) * STRIDE), STRIDE, 1)
    buffer.setUsage(THREE.DynamicDrawUsage)
    pool = { buffer, used: 0 }
  }
  const at = pool.used
  pool.used += n
  return at
}

/** the material's program reads instances although three sees no InstancedMesh (its instance colours too) */
const instanced = (m: THREE.Material) => {
  m.defines = { ...m.defines, USE_INSTANCING: '', USE_INSTANCING_COLOR: '' }
  const before = m.onBeforeCompile
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer)
    shader.fragmentShader = `#define USE_COLOR\n${shader.fragmentShader}`
  }
}

export default class Packed {
  private buffer: THREE.InstancedInterleavedBuffer | null = null
  private start = 0
  private readonly own: THREE.InstancedBufferAttribute | null
  private readonly geometry: THREE.InstancedBufferGeometry

  /** the mesh needs its colours by now (setColorAt once), and a geometry and material nothing else draws with; `name`: its own numbers' attribute */
  constructor(private readonly mesh: THREE.InstancedMesh, private readonly name = '') {
    const g = (this.geometry = mesh.geometry as THREE.InstancedBufferGeometry)
    this.own = name ? (g.getAttribute(name) as THREE.InstancedBufferAttribute) : null
    ;(g as { isInstancedBufferGeometry: boolean }).isInstancedBufferGeometry = true
    g.instanceCount = 0
    ;(mesh as { isInstancedMesh: boolean }).isInstancedMesh = false
    if (Array.isArray(mesh.material)) mesh.material.forEach(instanced)
    else instanced(mesh.material)
  }

  /** its place in the buffer, taken when it is first drawn: those in use lie close together */
  private place() {
    const g = this.geometry
    this.start = take(this.mesh.instanceMatrix.count) * STRIDE
    const b = (this.buffer = pool!.buffer)
    g.setAttribute('instanceMatrix', new THREE.InterleavedBufferAttribute(b, MATRIX, this.start))
    g.setAttribute('instanceColor', new THREE.InterleavedBufferAttribute(b, COLOR, this.start + MATRIX))
    if (this.own) g.setAttribute(this.name, new THREE.InterleavedBufferAttribute(b, this.own.itemSize, this.start + MATRIX + COLOR))
    return b
  }

  /** the first n instances are drawn, and go to the graphics chip with everybody else's */
  send(n: number) {
    this.geometry.instanceCount = n
    if (n <= 0) return
    const b = this.buffer ?? this.place()
    const to = b.array as Float32Array
    const m = this.mesh.instanceMatrix.array
    const c = this.mesh.instanceColor!.array
    const o = this.own?.array
    const size = this.own?.itemSize ?? 0
    let k = this.start
    for (let i = 0; i < n; i++, k += STRIDE) {
      for (let j = 0, f = i * MATRIX; j < MATRIX; j++) to[k + j] = m[f + j]
      for (let j = 0, f = i * COLOR; j < COLOR; j++) to[k + MATRIX + j] = c[f + j]
      if (o) for (let j = 0, f = i * size; j < size; j++) to[k + MATRIX + COLOR + j] = o[f + j]
    }
    // (one upload from the first to the last of them; three sets count to -1 once it is done)
    const r = b.updateRange
    const from = r.count < 0 ? this.start : Math.min(r.offset, this.start)
    const end = r.count < 0 ? k : Math.max(r.offset + r.count, k)
    r.offset = from
    r.count = end - from
    b.needsUpdate = true
  }
}
