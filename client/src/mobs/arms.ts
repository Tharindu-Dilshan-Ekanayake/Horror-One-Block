/**
 * The long arms of the One Block horror's monsters: two hands that come up over an edge, slap down on the
 * block and pull the rest after them, and the same two round the leg of whoever is taken (the player's own
 * view: down on the ground, their own legs before them, one of them in its hands; a Shroud's come from above). Their models have no arms of their own meanwhile (models.ts BARE). Boxes in one
 * instanced mesh (one draw call, none while no hand is out), a fixed pool, nothing allocated while playing.
 */
import * as THREE from 'three'
import { CLIMB_TIME } from '../../../server/src/sim/mobs.ts'
import { quality } from '../bloxity/quality'
import Packed from '../utils/packed'

/** boxes at most: eight monsters' arms on LOW, five with their dark finger ends */
const MOST = 96
/** how thick an arm is (blocks), its colour, its finger ends' */
type Look = { thick: number; skin: THREE.Color; tip: THREE.Color }
const look = (thick: number, skin: string, tip: string): Look => ({ thick, skin: new THREE.Color(skin), tip: new THREE.Color(tip) })
const LOOKS: Record<number, Look> = {
  0: look(0.17, '#5f8f4b', '#2f4427'),
  1: look(0.11, '#c9c8bd', '#77756b'),
  12: look(0.17, '#cdbb90', '#5d4f35'),
  13: look(0.11, '#b4d3dd', '#5f8799'),
  36: look(0.14, '#cfc5b2', '#6d4a3a'),
  37: look(0.12, '#2b272c', '#d8d2c6'),
  38: look(0.12, '#a08a86', '#3b2a2c'),
  40: look(0.15, '#b98f74', '#4a1512')
}
const PALE = LOOKS[36]
/** seconds from the climb's start until each hand shows, and how long it takes to come down on the block */
const FIRST = 0.3
const SECOND = 0.75
const SLAP = 0.42
/** an arm stretched out (blocks) */
const REACH = 1.45

/** bent over whoever it has by the leg (radians; mobs/index.ts tilts it so): the crawler is bent as it is, the Watcher is tall */
export const holdLean = (type: number) => (type === 36 ? 0 : type === 37 ? 0.6 : 0.42)
/** the player's own legs, seen when they are dragged: how high the eyes are over the ground then (world/index.ts DRAG_EYE) */
const EYES = 0.87
const TROUSERS = new THREE.Color('#35507e')
const SHOES = new THREE.Color('#2a2224')

const HURT = new THREE.Color(1, 0.35, 0.35)
const AHEAD = new THREE.Vector3(0, 0, 1)
const m4 = new THREE.Matrix4()
const q = new THREE.Quaternion()
const mid = new THREE.Vector3()
const size = new THREE.Vector3()
const way = new THREE.Vector3()
const shoulder = new THREE.Vector3()
const elbow = new THREE.Vector3()
const hand = new THREE.Vector3()
const bend = new THREE.Vector3()
const side = new THREE.Vector3()
const from = new THREE.Vector3()
const to = new THREE.Vector3()
const fingers = new THREE.Vector3()
const back = new THREE.Vector3()
const eyeX = new THREE.Vector3()
const eyeY = new THREE.Vector3()
const eyeZ = new THREE.Vector3()
const tint = new THREE.Color()
const ahead = new THREE.Vector3()
const beside = new THREE.Vector3()
const hip = new THREE.Vector3()
const knee = new THREE.Vector3()
const ankle = new THREE.Vector3()

/** what the arms need to know of a monster */
export type Armed = { x: number; y: number; z: number; ry: number; type: number; lit: number; armT: number; edgeX: number; edgeZ: number; edgeY: number }

const ease = (k: number) => k * k * (3 - 2 * k)

/** 16 x 16 of blotched grey: the monsters' pixels, coloured by each */
const blotches = () => {
  const c = document.createElement('canvas')
  c.width = c.height = 16
  const g = c.getContext('2d')!
  let seed = 977
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      seed = (seed * 16807) % 2147483647
      const v = 176 + (seed % 80)
      g.fillStyle = `rgb(${v},${v},${v})`
      g.fillRect(x, y, 1, 1)
    }
  const t = new THREE.CanvasTexture(c)
  t.magFilter = t.minFilter = THREE.NearestFilter
  t.generateMipmaps = false
  return t
}

export default class Arms {
  private readonly mesh: THREE.InstancedMesh
  private readonly packed: Packed
  private n = 0
  private tips = false

  constructor(scene: THREE.Scene, private readonly camera: THREE.Camera) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ map: blotches(), emissive: 0x14110f }), MOST)
    mesh.setColorAt(0, PALE.skin)
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.visible = false
    mesh.count = 0
    scene.add(mesh)
    this.mesh = mesh
    this.packed = new Packed(mesh)
  }

  /** drawn once, nothing to see, while loading */
  warm(on: boolean) {
    this.mesh.count = on ? 1 : 0
    this.mesh.visible = on
    this.packed.send(this.mesh.count)
  }

  begin() {
    this.n = 0
    this.tips = quality.get().name !== 'LOW'
  }
  end() {
    this.mesh.count = this.n
    this.mesh.visible = this.n > 0
    this.packed.send(this.n)
  }

  /** a box from a to b, w wide and h high */
  private bar(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number) {
    way.subVectors(b, a)
    const len = way.length()
    if (len < 1e-4 || this.n >= MOST) return
    q.setFromUnitVectors(AHEAD, way.multiplyScalar(1 / len))
    m4.compose(mid.addVectors(a, b).multiplyScalar(0.5), q, size.set(w, h, len))
    this.mesh.setMatrixAt(this.n, m4)
    this.mesh.setColorAt(this.n++, tint)
  }

  private paint(c: THREE.Color, lit: number, hurt: boolean) {
    tint.copy(c).multiplyScalar(lit)
    if (hurt) tint.multiply(HURT)
  }

  /** from `shoulder` to `hand`, the elbow out towards `bend`; the hand's fingers along `fingers`, its back to `back`; scale: thinner in a narrow view */
  private arm(l: Look, lit: number, hurt: boolean, curl: number, scale = 1) {
    const thick = l.thick * scale
    this.paint(l.skin, lit, hurt)
    const far = hand.distanceTo(shoulder)
    const out = Math.max(0.16, Math.sqrt(Math.max(0, REACH * REACH - far * far)) / 2)
    elbow.addVectors(shoulder, hand).multiplyScalar(0.5).addScaledVector(bend.normalize(), out)
    this.bar(shoulder, elbow, thick * 1.15, thick * 1.15)
    this.bar(elbow, hand, thick, thick)
    // the palm, then three long fingers spread from it, bent down at their ends
    fingers.normalize()
    side.crossVectors(back, fingers).normalize()
    from.copy(hand).addScaledVector(fingers, -0.04 * scale)
    to.copy(hand).addScaledVector(fingers, 0.15 * scale)
    this.bar(from, to, thick * 1.35, thick * 0.6)
    for (let k = -1; k <= 1; k++) {
      this.paint(l.skin, lit, hurt)
      from.copy(hand).addScaledVector(fingers, 0.12 * scale).addScaledVector(side, k * thick * 0.5)
      to.copy(from).addScaledVector(fingers, 0.2 * scale).addScaledVector(side, k * 0.07 * scale).addScaledVector(back, (0.05 - curl * 0.5) * scale)
      this.bar(from, to, thick * 0.32, thick * 0.32)
      if (!this.tips) continue
      this.paint(l.tip, lit, hurt)
      from.copy(to)
      to.addScaledVector(fingers, 0.09 * scale).addScaledVector(back, (-0.05 - curl * 0.4) * scale)
      this.bar(from, to, thick * 0.26, thick * 0.26)
    }
  }

  /** over the edge (edgeX, edgeY, edgeZ: the middle of the block's rim, its top), then up */
  climb(s: Armed, height: number, hurt: boolean) {
    const l = LOOKS[s.type] ?? PALE
    const ix = Math.sin(s.ry)
    const iz = Math.cos(s.ry)
    const t = s.armT
    const pull = Math.max(0, t / CLIMB_TIME - 0.7) / 0.3
    for (let j = 0; j < 2; j++) {
      const u = (t - (j ? SECOND : FIRST)) / SLAP
      if (u <= 0) continue
      const sx = j ? 1 : -1
      // the hand: up past the rim, then down on the block with a slap; it drags a little as the weight comes on
      const up = Math.min(1, u / 0.6)
      const down = ease(Math.max(0, Math.min(1, (u - 0.6) / 0.4)))
      const inward = -0.14 + 0.1 * up + (0.34 + j * 0.1) * down - 0.07 * Math.min(1, Math.max(0, u - 1))
      const y = -0.75 + 1.2 * ease(up) - 0.4 * down
      const x = sx * (0.27 + 0.03 * Math.sin(t * 3 + j * 2) * (1 - down))
      hand.set(s.edgeX + ix * inward + iz * x, s.edgeY + y, s.edgeZ + iz * inward - ix * x)
      shoulder.set(s.x + iz * sx * 0.26, s.y + height * 0.78, s.z - ix * sx * 0.26)
      bend.set(iz * sx * 0.5 - ix * 0.15, 1, -ix * sx * 0.5 - iz * 0.15)
      // (the fingers reach up, then lie along the ground, tapping once; while it pulls they dig in)
      const flat = down
      fingers.set(ix * (0.25 + 0.75 * flat), 1 - flat, iz * (0.25 + 0.75 * flat))
      back.set(-ix * (1 - flat), 0.25 + 0.75 * flat, -iz * (1 - flat)).normalize()
      this.arm(l, s.lit, hurt, flat ? 0.1 + 0.1 * Math.min(1, pull * 2) + 0.05 * Math.max(0, Math.sin(t * 9 + j * 1.7)) : 0.25)
    }
  }

  /** bent over them, both hands round one ankle */
  private drag(s: Armed, l: Look, height: number, hurt: boolean, own: boolean, floor: number) {
    const near = ease(Math.min(1, s.armT / 0.3))
    const ix = Math.sin(s.ry)
    const iz = Math.cos(s.ry)
    const up = s.type === 36 ? 1.12 : height * 0.76
    const lean = holdLean(s.type) * Math.min(1, s.armT / 0.35)
    const over = up * Math.sin(lean) + (s.type === 36 ? 0.42 : 0)
    const top = s.y + up * Math.cos(lean)
    if (own) this.legs(s)
    else ankle.set(s.x + ix * 0.75, floor + 0.36 + Math.sin(s.armT * 7) * 0.03, s.z + iz * 0.75)
    for (let j = 0; j < 2; j++) {
      const sx = j ? 1 : -1
      shoulder.set(s.x + ix * over + iz * sx * 0.27, top, s.z + iz * over - ix * sx * 0.27)
      // (one hand above the other, from both sides, the fingers closed round it)
      hand.set(ankle.x + iz * sx * 0.13 + ix * j * 0.1, ankle.y + 0.02 - j * 0.05, ankle.z - ix * sx * 0.13 + iz * j * 0.1)
      hand.lerp(shoulder, 1 - near)
      bend.set(iz * sx, 0.25, -ix * sx)
      fingers.set(ix * 0.35 - iz * sx * 0.75, 0.35, iz * 0.35 + ix * sx * 0.75)
      back.set(-iz * sx * 0.3, 1, ix * sx * 0.3).normalize()
      this.arm(l, s.lit, hurt, 0.3 + 0.06 * Math.max(0, Math.sin(s.armT * 7)))
    }
  }

  /** a place `f` ahead of the player's eyes (towards what drags them), `w` to the right, `up` over the ground */
  private spot(v: THREE.Vector3, f: number, w: number, up: number) {
    return v.copy(this.camera.position).addScaledVector(ahead, f).addScaledVector(beside, w).setY(this.camera.position.y - EYES + up)
  }

  /** the player's own legs on the ground before them: one in its hands, one kicking */
  private legs(s: Armed) {
    const c = this.camera.position
    ahead.set(s.x - c.x, 0, s.z - c.z).normalize()
    beside.set(-ahead.z, 0, ahead.x)
    const pull = Math.sin(s.armT * 7) * 0.03
    const kick = Math.max(0, Math.sin(s.armT * 9)) * 0.16
    for (let j = 0; j < 2; j++) {
      const w = j ? -0.15 : 0.12
      this.spot(hip, 0.12, w, 0.2)
      if (j) {
        this.spot(knee, 0.5, w - 0.08, 0.52 + kick * 0.5)
        this.spot(from, 0.82 + kick, w - 0.06, 0.16 + kick)
      } else {
        this.spot(knee, 0.52, w, 0.36)
        this.spot(from, 0.94 + pull, w * 0.6, 0.44 + pull)
        ankle.copy(from)
      }
      this.paint(TROUSERS, s.lit, false)
      this.bar(hip, knee, 0.2, 0.2)
      this.bar(knee, from, 0.17, 0.17)
      // (the foot, its toes up)
      this.paint(SHOES, s.lit, false)
      to.copy(from).addScaledVector(ahead, 0.1)
      to.y += 0.2
      from.addScaledVector(ahead, 0.05)
      from.y -= 0.05
      this.bar(from, to, 0.18, 0.13)
    }
  }

  /** round somebody's leg: the player's whose eyes these are (own), or whoever sits in front of it (their ground: `floor`) */
  hold(s: Armed, height: number, hurt: boolean, own: boolean, floor: number) {
    const l = LOOKS[s.type] ?? PALE
    if (s.type !== 38) return this.drag(s, l, height, hurt, own, floor)
    const near = ease(Math.min(1, s.armT / 0.28))
    const ix = Math.sin(s.ry)
    const iz = Math.cos(s.ry)
    const top = s.y + height * 0.6
    if (own) {
      const e = this.camera.matrixWorld.elements
      eyeX.set(e[0], e[1], e[2])
      eyeY.set(e[4], e[5], e[6])
      eyeZ.set(-e[8], -e[9], -e[10])
    }
    // (how much fits in the view half a block ahead: a phone held upright is narrow)
    const p = this.camera.projectionMatrix.elements
    const wide = Math.min(0.36, (0.55 / p[0]) * 0.66)
    const high = (0.55 / p[5]) * 0.3
    const scale = own ? Math.max(0.5, wide / 0.36) : 1
    for (let j = 0; j < 2; j++) {
      const sx = j ? 1 : -1
      const sway = Math.sin(s.armT * 7 + j * 2.1) * 0.012
      if (own) {
        const c = this.camera.position
        shoulder.set(s.x, top, s.z).addScaledVector(eyeX, sx * 0.3)
        hand.copy(c).addScaledVector(eyeZ, 0.55).addScaledVector(eyeX, sx * (wide + sway)).addScaledVector(eyeY, -high + sway)
        hand.lerp(shoulder, 1 - near)
        bend.copy(eyeX).multiplyScalar(sx * 0.9).addScaledVector(eyeY, -0.5)
        fingers.copy(eyeY).multiplyScalar(0.8).addScaledVector(eyeX, -sx * 0.5).addScaledVector(eyeZ, -0.25)
        back.copy(eyeZ)
      } else {
        const out = 0.15
        shoulder.set(s.x + iz * sx * 0.3, top, s.z - ix * sx * 0.3)
        hand.set(s.x + ix * out + iz * sx * (0.27 + sway), s.y + 0.05, s.z + iz * out - ix * sx * (0.27 + sway))
        hand.lerp(shoulder, 1 - near)
        bend.set(iz * sx, 0.35, -ix * sx)
        fingers.set(ix * 0.8 - iz * sx * 0.5, -0.2, iz * 0.8 + ix * sx * 0.5)
        back.set(0, 1, 0)
      }
      this.arm(l, s.lit, hurt, 0.16 + 0.08 * Math.max(0, Math.sin(s.armT * 5 + j)), scale)
    }
  }
}
