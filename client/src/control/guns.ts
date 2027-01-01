/**
 * The held gun: its trigger, how fast it fires, reloading and the sights (server/src/sim/guns.ts has the
 * rules; the server fires for real, the browser shows the shot at once). Control feeds it the buttons and
 * ticks it each frame; no objects are made while playing.
 */
import * as THREE from 'three'
import { gunOf, roundsIn } from '../../../server/src/sim/guns.ts'
import { STEADY_KICK, type GunData } from '../../../server/src/sim/content/data/guns.ts'
import type Control from './index'

const dir = new THREE.Vector3()
const turned = new THREE.Euler(0, 0, 0, 'YXZ')
/** a press this long before the gun is ready still counts (a quick finger on a pistol) */
const EARLY = 0.15

export default class GunHand {
  constructor(private readonly c: Control) {}

  /** a round leaves along (dx, dy, dz) (the world sends it, draws it and takes the round) */
  onFire: ((g: GunData, dx: number, dy: number, dz: number, aim: boolean) => void) | null = null
  /** the magazine is filled (the reload is over) */
  onReload: (() => void) | null = null
  /** a sound of the gun's */
  onSound: ((what: 'empty' | 'reload' | 'loaded') => void) | null = null

  private down = false
  /** pressed and not fired yet (s left for it to count) */
  private pressed = 0
  private wait = 0
  /** seconds of reloading left (0: not) and how long it takes in all */
  private left = 0
  reloadTime = 0
  private slot = -1
  private id = ''
  /** the view still to come back down after the kick (radians) */
  private rise = 0

  get gun() {
    return gunOf(this.c.inventory.held?.id)
  }
  /** a heavy gun set down on its legs: sneaking on the ground */
  get braced() {
    return !!this.gun?.steady && this.c.keys.sneak && this.c.body.onGround
  }
  get reloading() {
    return this.left > 0
  }
  /** 0..1 of the reload */
  get progress() {
    return this.left > 0 ? 1 - this.left / this.reloadTime : 0
  }
  get rounds() {
    return roundsIn(this.c.inventory.held)
  }
  /** rounds carried (not in the gun) */
  get spare() {
    const inv = this.c.inventory
    let n = 0
    for (let i = 0; i < inv.slots.length; i++) if (inv.slots[i]?.id === 'ammo') n += inv.slots[i]!.count
    return n
  }

  /** the fire button. False: no gun in the hand */
  press() {
    if (!this.gun) return false
    this.down = true
    this.pressed = EARLY
    return true
  }
  release() {
    this.down = false
  }

  /** fill it (R, a tap on the rounds, or by itself when it is empty) */
  reload() {
    const g = this.gun
    if (!g || this.left > 0 || this.rounds >= g.mag || this.c.survival.dead) return
    if (!this.c.inventory.infinite && !this.spare) return
    this.c.cancelUse()
    this.left = this.reloadTime = g.reload
    this.onSound?.('reload')
  }

  tick(dt: number) {
    const c = this.c
    const g = this.gun
    // another item, another slot: the reload is given up
    if (c.inventory.selected !== this.slot || (c.inventory.held?.id ?? '') !== this.id) {
      this.slot = c.inventory.selected
      this.id = c.inventory.held?.id ?? ''
      this.left = 0
      this.wait = g ? 0.3 : 0
      this.down = false
    }
    if (this.rise > 0) {
      const k = Math.min(this.rise, dt * 0.12)
      this.rise -= k
      this.tilt(-k)
    }
    if (!g || c.survival.dead) {
      this.down = false
      return
    }
    if (this.wait > 0) this.wait -= dt
    if (this.pressed > 0) this.pressed -= dt
    if (this.left > 0) {
      if ((this.left -= dt) <= 0) {
        this.left = 0
        this.onReload?.()
        this.onSound?.('loaded')
      }
      return
    }
    if (!(g.auto ? this.down || this.pressed > 0 : this.pressed > 0) || this.wait > 0) return
    this.pressed = 0
    if (this.rounds <= 0) {
      this.wait = 0.35
      if (c.inventory.infinite || this.spare) this.reload()
      else this.onSound?.('empty')
      return
    }
    this.wait = Math.max(0, this.wait) + g.gap
    c.camera.getWorldDirection(dir)
    this.onFire?.(g, dir.x, dir.y, dir.z, c.using === 'aim' || this.braced)
    const up = g.kick * (this.braced ? STEADY_KICK : c.using === 'aim' ? 0.6 : 1)
    this.tilt(up)
    this.rise = Math.min(0.12, this.rise + up * 0.7)
    if (this.rounds <= 0) this.wait = Math.max(this.wait, 0.2)
  }

  /** the view up (or back down) a little */
  private tilt(by: number) {
    const q = this.c.camera.quaternion
    turned.setFromQuaternion(q)
    turned.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, turned.x + by))
    q.setFromEuler(turned)
  }
}
