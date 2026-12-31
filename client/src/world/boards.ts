/**
 * The painted boards of the islands: the name of its player over each dock (sim/docks.ts DOCK_SIGN), and the
 * event island's pictures (sim/eventIsland.ts EVENT_BOARDS, painted by event/art.ts).
 *
 * Cheap by design: all of them are ONE mesh with one texture (one draw call, 32 triangles), painted once in
 * tasks after the first frame and put on the GPU there. What changes later (someone came or went, a minute of
 * the countdown) is looked at once a second, and only its own small box of the texture is sent again. Unlit:
 * they glow a little at night like lit boards; the fog takes them with the land. Nothing allocated per frame.
 *
 * The canvas, 512 px on LOW, 1024 otherwise (W): the banner W x W/4 at the top, under it W/2 x W/8 boxes, two
 * a row: the event's other two, then the six names.
 */
import * as THREE from 'three'
import { DOCK_SIGN } from '../../../server/src/sim/docks.ts'
import { EVENT_BOARDS } from '../../../server/src/sim/eventIsland.ts'
import { PLOTS, PLOT_TURN, plotColumn } from '../../../server/src/sim/plots.ts'
import { quality } from '../bloxity/quality'
import { CLOCK_ART, EVENT_ART, bigText, countdown, type Box } from '../event/art'

/** the picture sits this far in front of its panel (blocks): no flicker against the block's face */
const LIFT = 0.02
/** pictures: the event's, then a name per island */
const NAMES_AT = EVENT_ART.length
const BOXES = NAMES_AT + PLOTS.length

/** where picture k is in a canvas W wide */
const boxOf = (k: number, W: number): Box => (k === 0 ? [0, 0, W, W / 4] : [((k - 1) % 2) * (W / 2), W / 4 + Math.floor((k - 1) / 2) * (W / 8), W / 2, W / 8])

/** a dock's name: carved planks; nobody's island is there to be had */
const paintName = (g: CanvasRenderingContext2D, [x, y, w, h]: Box, name: string, slot: number) => {
  const s = h / 128
  for (let i = 0; i < 4; i++) {
    g.fillStyle = i % 2 ? '#6d4a2a' : '#775232'
    g.fillRect(x, y + (i * h) / 4, w, h / 4)
    g.fillStyle = 'rgba(0, 0, 0, 0.28)'
    g.fillRect(x, y + ((i + 1) * h) / 4 - 3 * s, w, 3 * s)
  }
  g.lineWidth = 8 * s
  g.strokeStyle = '#3f2814'
  g.strokeRect(x + 4 * s, y + 4 * s, w - 8 * s, h - 8 * s)
  bigText(g, name || 'Free island', x + w / 2, y + 52 * s, w - 48 * s, 62 * s, name ? '#fff3cf' : '#c9b698', '#2b1a0b')
  bigText(g, name ? `Island ${slot + 1}` : 'waiting for a player', x + w / 2, y + 100 * s, w - 48 * s, 26 * s, '#e8c98f', '#2b1a0b')
}

export default class Boards {
  readonly mesh: THREE.Mesh
  private canvas = document.createElement('canvas')
  private texture: THREE.CanvasTexture
  private material: THREE.MeshBasicMaterial
  /** one box of the canvas on its way to the GPU by itself */
  private patch = document.createElement('canvas')
  private patchTexture = new THREE.CanvasTexture(this.patch)
  private patchAt = new THREE.Vector2()
  private painted = false
  private shade = 1
  private renderer: THREE.WebGLRenderer | null = null
  /** the latest painting (a new size while one is on its way: the older stops) */
  private drawing = 0
  /** what each name's board says now, and the countdown */
  private names: string[] = PLOTS.map(() => '')
  private clock = ''
  private lookAt = 0

  constructor(
    scene: THREE.Scene,
    /** the name on island `slot`'s board ('' : nobody's) */
    private nameOf: (slot: number) => string
  ) {
    // the texture from the start (the shader is compiled with a map), painted later. Not flipped: a box's
    // place on the canvas is its place in the texture
    this.canvas.width = this.canvas.height = 4
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.flipY = false
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, fog: true })
    const pos: number[] = []
    const uv: number[] = []
    const index: number[] = []
    // a quad per picture, its corners as the one looking at it sees them: bottom-left, bottom-right,
    // top-right, top-left (counter-clockwise: the front). The way it faces: 0 n, 1 e, 2 s, 3 w
    const quad = (x: number, y: number, z: number, w: number, h: number, dir: number, art: number) => {
      const y1 = y + h
      const v0 = pos.length / 3
      if (dir === 2) pos.push(x, y, z + 1 + LIFT, x + w, y, z + 1 + LIFT, x + w, y1, z + 1 + LIFT, x, y1, z + 1 + LIFT)
      else if (dir === 0) pos.push(x + w, y, z - LIFT, x, y, z - LIFT, x, y1, z - LIFT, x + w, y1, z - LIFT)
      else if (dir === 1) pos.push(x + 1 + LIFT, y, z + w, x + 1 + LIFT, y, z, x + 1 + LIFT, y1, z, x + 1 + LIFT, y1, z + w)
      else pos.push(x - LIFT, y, z, x - LIFT, y, z + w, x - LIFT, y1, z + w, x - LIFT, y1, z)
      const [bx, by, bw, bh] = boxOf(art, 1)
      // (half a texel in: the next box's edge never bleeds in)
      const e = 1 / 1024
      uv.push(bx + e, by + bh - e, bx + bw - e, by + bh - e, bx + bw - e, by + e, bx + e, by + e)
      index.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3)
    }
    for (const b of EVENT_BOARDS) for (const [dir, art] of b.faces) quad(b.x, b.y, b.z, b.w, b.h, dir, art)
    PLOTS.forEach((_, slot) => {
      // (its two ends: the lowest x and z of the board as it stands there)
      const [ax, az] = plotColumn(slot, DOCK_SIGN.x, DOCK_SIGN.z)
      const [bx, bz] = plotColumn(slot, DOCK_SIGN.x + DOCK_SIGN.w - 1, DOCK_SIGN.z)
      for (const dir of [0, 2]) quad(Math.min(ax, bx), DOCK_SIGN.y, Math.min(az, bz), DOCK_SIGN.w, DOCK_SIGN.h, (dir + PLOT_TURN[slot]) & 3, NAMES_AT + slot)
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(index)
    this.mesh = new THREE.Mesh(g, this.material)
    this.mesh.visible = false
    this.mesh.matrixAutoUpdate = false
    scene.add(this.mesh)
  }

  /**
   * paint the pictures (the game's font first, 3 s at most) and put them on the GPU: once, after the
   * first frame; again only when the graphics preset moves to or from LOW (512 / 1024 px)
   */
  async paint(renderer: THREE.WebGLRenderer) {
    if (this.renderer) return
    this.renderer = renderer
    try {
      await Promise.race([document.fonts?.load(`100px 'Pixelify Sans'`), new Promise(resolve => setTimeout(resolve, 3000))])
    } catch {
      // (the fallback font)
    }
    this.draw()
    quality.onChange(() => {
      if (this.width() !== this.canvas.width) this.draw()
    })
  }

  private width() {
    return quality.get().name === 'LOW' ? 512 : 1024
  }

  /** picture k into the canvas */
  private one(g: CanvasRenderingContext2D, k: number) {
    const box = boxOf(k, this.canvas.width)
    if (k >= NAMES_AT) paintName(g, box, (this.names[k - NAMES_AT] = this.nameOf(k - NAMES_AT)), k - NAMES_AT)
    else {
      if (k === CLOCK_ART) this.clock = countdown()
      EVENT_ART[k](g, box)
    }
  }

  /** one picture per task (all at once is a long task on a slow phone), then the GPU copy */
  private draw() {
    const renderer = this.renderer
    if (!renderer) return
    const W = this.width()
    this.canvas.width = this.canvas.height = W
    const g = this.canvas.getContext('2d')
    if (!g) return
    const drawing = ++this.drawing
    let k = 0
    const next = () => {
      if (drawing !== this.drawing) return
      this.one(g, k)
      if (++k < BOXES) {
        setTimeout(next, 0)
        return
      }
      // a new size: three makes the GPU copy anew
      this.texture.dispose()
      this.texture.anisotropy = W < 1024 ? 1 : Math.min(4, renderer.capabilities.getMaxAnisotropy())
      this.texture.needsUpdate = true
      renderer.initTexture(this.texture)
      this.painted = true
    }
    next()
  }

  /** picture k painted again, and only its box sent to the GPU */
  private again(k: number) {
    const g = this.canvas.getContext('2d')
    const p = this.patch.getContext('2d')
    if (!g || !p || !this.renderer) return
    this.one(g, k)
    const [x, y, w, h] = boxOf(k, this.canvas.width)
    if (this.patch.width !== w) {
      this.patch.width = w
      this.patch.height = h
    }
    p.drawImage(this.canvas, x, y, w, h, 0, 0, w, h)
    this.renderer.copyTextureToTexture(this.patchAt.set(x, y), this.patchTexture, this.texture)
  }

  /** the one thing that changed since the last look, if any (one a look: no two boards in a frame) */
  private look() {
    if (countdown() !== this.clock) return this.again(CLOCK_ART)
    for (let s = 0; s < this.names.length; s++) if (this.nameOf(s) !== this.names[s]) return this.again(NAMES_AT + s)
  }

  /** per frame: shown in a world of islands, a little dimmer by night (daylight 0..1). Nothing allocated */
  update(on: boolean, now: number, daylight: number) {
    on &&= this.painted
    if (on !== this.mesh.visible) this.mesh.visible = on
    if (!on) return
    if (now >= this.lookAt) {
      this.lookAt = now + (countdown() === this.clock ? 500 : 0)
      this.look()
    }
    const shade = 0.8 + 0.2 * daylight
    if (Math.abs(shade - this.shade) > 0.02) {
      this.shade = shade
      this.material.color.setScalar(shade)
    }
  }
}
