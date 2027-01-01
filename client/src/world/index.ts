/**
 * The playable world around the local player (a server's room, or a map on this device): sends block,
 * inventory and chest actions to the server, shows them at once (prediction), and draws carts and
 * dropped items.
 *
 * Multiplayer inventory: the server owns it. Every change is applied here at
 * once (prediction) and sent with a sequence number; the server answers with
 * its inventory and the last number it applied, and any newer predictions
 * are replayed on top. The result always converges to the server's state.
 */
import * as THREE from 'three'
import MobRenderer, { type MobSnapshot } from '../mobs'
import VoxelTerrain from '../voxel'
import Control from '../control'
import Network, { type ChestView } from '../network'
import { removalResult } from '../../../server/src/sim/removal.ts'
import { FLAG_BABY, FLAG_SHEARED, FLAG_TAMED, MOB_DEFS, MobType } from '../../../server/src/sim/mobs.ts'
import { B, BLOCK_DEFS, LIGHT_EMIT, LIQUID, REPLACEABLE, SOLID } from '../../../server/src/sim/blocks.ts'
import { FOOD } from '../../../server/src/sim/items.ts'
import { XP_ORB } from '../../../server/src/sim/xp.ts'
import { ITEM_REGISTRY } from '../../../server/src/sim/content/index.ts'
import { editKey } from '../../../server/src/sim/voxel.ts'
import { NO_PLOT, inEvent, isShore, mayBuild, plotAt } from '../../../server/src/sim/plots.ts'
import LocalEffects from '../effects'
import SignText from '../voxel/signText'
import { BOAT_SEAT } from '../../../server/src/sim/boats.ts'
import Rowing from './rowing'
import Shots from './shots'
import { fillGun, rayBlock, spendRound } from '../../../server/src/sim/guns.ts'
import { GUN_BY_ID, type GunData } from '../../../server/src/sim/content/data/guns.ts'
import { luckyOf } from '../../../server/src/sim/content/data/guns.ts'
import { FLARE, buildKitOf } from '../../../server/src/sim/content/data/gear.ts'
import { dirOf, kitCells } from '../../../server/src/sim/buildkits.ts'
import { TURRET_MAG, type GearView } from '../../../server/src/sim/gear.ts'
import { MUZZLE } from '../hand/guns'
import type { EffectName } from '../audio/effects'
import { stepKindOf } from '../audio/underfoot'
import { EYE_HEIGHT } from '../../../server/src/sim/constants.ts'
import { isMobile } from '../utils'
import type { Grab } from '../../../server/src/sim/horror.ts'
import type { BlockLabel } from '../network'
import { getItem } from '../items'
import { packSign, unpackSign } from '../../../server/src/sim/signs.ts'
import Inventory, { applyInvOp, consumeForPlace, eatHeld, wearForAttack, wearForBreak, type InvOp, type InvSnapshot, type Slots } from '../inventory'
import { cleanSlots } from '../../../server/src/sim/chests.ts'
import { MERGE, PARTNER_DY, PARTNER_ID, STRIP, bedPartner, isBed, isBedHead, useAction, bucketUse, POTTED, POT_PLANT } from '../../../server/src/sim/blocks.ts'
import { swapHeld, pickItemFor, HOTBAR_SIZE } from '../inventory'
import { skyTimeOf } from '../../../server/src/sim/skyclock.ts'
import { START_TIME } from '../../../server/src/sim/time.ts'
import { quality } from '../bloxity/quality'
import { AHEAD_MAX, type Ahead } from '../../../server/src/sim/ahead.ts'
import { BIG_PART, MODEL_PART, bigPaintingParts, modelParts } from '../../../server/src/sim/shapes.ts'

const STATS_EVERY = 5
/** a rider's push is sent at most this often (the simulation steps 10 times a second) */
const PUSH_GAP_MS = 90

/** the other cells of a block that takes several (a car, a big painting): x, y, z, id each (reused) */
const parts: number[] = []
const otherParts = (id: number, x: number, y: number, z: number) => {
  parts.length = 0
  if (MODEL_PART[id] >= 0) modelParts(id, x, y, z, parts)
  else if (BIG_PART[id] >= 0) bigPaintingParts(id, x, y, z, parts)
  return parts
}

/** what each gun sounds like, and how far off it is heard */
const GUN_SOUND: Record<string, EffectName> = { pistol: 'gun_pistol', smg: 'gun_light', shotgun: 'gun_shotgun', rifle: 'gun_rifle', sniper: 'gun_sniper', heavy_gun: 'gun_rifle', void_ray: 'gun_ray', flamethrower: 'gun_flame', mining_laser: 'gun_ray', gold_minigun: 'gun_light', antimatter: 'gun_ray' }
/** a deeper or a higher voice for some of them (cents) */
const GUN_TONE: Record<string, number> = { heavy_gun: -300, mining_laser: 500, antimatter: -900, gold_minigun: -200 }
/** guns that throw out empty cases */
const CASES = new Set(['pistol', 'smg', 'shotgun', 'rifle', 'sniper', 'heavy_gun', 'gold_minigun'])
const GUN_HEARD = 60
const kitLook = new THREE.Vector3()
// scratch (a shot makes no objects)
const shotUp = new THREE.Vector3()
const shotRight = new THREE.Vector3()
const aimRay = new THREE.Ray()
/** down on the ground, dragged by the leg: how high the eyes are, how far behind the monster, how often it is heard (s) */
const DRAG_EYE = 0.87
const DRAG_BEHIND = 2.1
/** ... and once it is over the edge: up to the very rim in this long (s) */
const RIM_BEHIND = 1.1
const RIM_TIME = 2.2
const SCRAPE = 0.42
/** touch: a shot goes to the creature this close to the crosshair (cosine: about 9 degrees), this far off at most */
const SHOT_COS = 0.987
const SHOT_FAR = 30
/** a shot, played again over the server's bag */
const SPEND = (inv: Inventory) => void spendRound(inv)

export default class GameWorld {
  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, terrain: VoxelTerrain, control: Control, network: Network) {
    this.camera = camera
    this.terrain = terrain
    this.control = control
    this.network = network
    this.shots = new Shots(scene)
    this.renderer = new MobRenderer(scene, camera)
    this.renderer.openSky = (x, y, z) => terrain.world.topY(Math.floor(x), Math.floor(z)) < y
    this.renderer.groundTop = (x, y, z) => terrain.world.groundY(x, z, y) + 1
    this.renderer.underRock = (x, y, z) => Math.min(1, Math.max(0, (terrain.world.topY(Math.floor(x), Math.floor(z)) - y - 3) / 10))
    // a mob in a cave: the light of the brightest lamp within 4 blocks (torches, lanterns, lava...), less the way to it
    this.renderer.lampAt = (x, y, z) => {
      const fx = Math.floor(x)
      const fy = Math.floor(y)
      const fz = Math.floor(z)
      let best = 0
      for (let dy = -4; dy <= 4; dy++)
        for (let dz = -4; dz <= 4; dz++)
          for (let dx = -4; dx <= 4; dx++) {
            const e = LIGHT_EMIT[terrain.getBlock(fx + dx, fy + dy, fz + dz)]
            if (e) best = Math.max(best, e - Math.abs(dx) - Math.abs(dy) - Math.abs(dz))
          }
      return best
    }
    this.signs = new SignText(scene, (x, y, z) => terrain.getBlock(x, y, z), this.renderer.openSky)
    // items picked up (multiplayer: the server says so) pop
    network.onPickup = item => this.pickupSound(item)
    // content phase 9: status effects at work on the local player
    this.effects = new LocalEffects(control.inventory, control.survival, () => this.time, () => control.inWater)
    control.now = () => this.time
    network.onSplash = (fx, fy, fz, tx, ty, tz, t, color) => this.renderer.potion(fx, fy, fz, tx, ty, tz, t, color)
    network.onInstant = (effect, amount) => this.effects.instant(effect, amount)
    network.onSpell = (k, x, y, z) => this.onSpell?.(k, x, y, z)
    network.onRide = (mobId, boat) => this.ride(mobId, boat)
    network.onCartOpen = (key, size, slots) => {
      this.chest = { key, slots: cleanSlots(slots, 54) }
      this.onCartOpen?.(size)
    }
    // content phase 11: carts onto rails, riding them
    control.onPlaceCart = (x, y, z) => this.placeCart(x, y, z)
    control.onRidePush = push => this.ridePush(push)
    control.onDismount = () => {
      if (this.riding === null) return
      const boat = !!control.riding?.boat
      this.useMob(this.ridingId, MobType.cart, 0, 0)
      // (out of a boat at once: the server agrees)
      if (boat) this.ride(null)
    }
    control.onLeaveRide = () => {
      control.onDismount?.()
      this.letGo()
    }
    this.hurtNetwork = m => Date.now() - m.hurtAt < 300

    // server events
    // (the answer to the player's own use of a block - a door, a lever - shows first: urgent)
    network.onBlock = (x, y, z, id) => {
      if (this.horror && this.isOneBlock(x, y, z)) {
        control.awaitBlock(x, y, z, 0)
        terrain.setBlock(x, y, z, id, true)
        return
      }
      terrain.setBlock(x, y, z, id, this.awaited(x, y, z))
    }
    network.onGrab = g => this.grabbed(g)
    control.onLedge = () => {
      control.survival.damage(1)
      control.audio.playEffect('free')
      this.onGrabbed?.('ledge', 0, 0)
    }
    network.onBlocks = list => {
      this.oneBlocks = list
      this.onOneBlocks?.()
    }
    // the world streams per chunk: edits first, then the chunk (see Terrain remote mode)
    terrain.requestEdits = flat => network.requestChunks(flat)
    network.onChunkEdits = buf => terrain.receiveEdits(buf)
    control.mayEdit = (x, z) => this.mayEdit(x, z)
    control.isFixed = (x, y, z) => this.onShore(x, y, z)
    // (a boat goes on the sea from any dock: the server's seaBoat)
    control.mayBoat = (x, z) => this.mayEdit(x, z) || (this.isles && this.online && plotAt(x, z) < 0)
    // someone's island came with them, or went: that part of the land again
    network.onPlot = slot => terrain.refreshPlot(slot)
    // reconnected (maybe to another room), edits may have changed meanwhile. The same world: the land stays
    // on screen and only what changed comes in (resync); restarting the land here left the player standing
    // in an empty sky for seconds after every drop. Another world: streamed from the start
    network.onReattach = (seed, gen) => {
      if (!terrain.active) return
      if (seed === terrain.seed && gen === terrain.genVersion) terrain.resync()
      else terrain.newWorld(seed, [], true, gen)
    }
    network.onHurt = (amount, x, z, blocked, tap) => this.hitLocal(amount, x, z, blocked, tap)
    network.onExplosion = (_x, _y, _z, blocks) => {
      for (let i = 0; i < blocks.length; i += 3) terrain.setBlock(blocks[i], blocks[i + 1], blocks[i + 2], B.air)
      control.audio.playSound('stone')
    }
    network.onShot = m => this.shotSeen(m)
    network.onArrow = (fx, fy, fz, tx, ty, tz, t) => this.renderer.arrow(fx, fy, fz, tx, ty, tz, t)
    this.renderer.onArrowLand = (x, y, z) => {
      const p = this.camera.position
      if ((x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2 < 24 * 24) control.audio.playEffect('thunk')
    }
    network.onAttach = () => {
      this.seq = 0
      this.pending = []
      // (a room just joined: nothing of the last one is ridden any more, and nobody holds the player)
      this.letGo()
      this.unhand()
    }
    // (joined, but the player not in yet: put in as they are, enterRoom)
    network.onInvState = (seq, snap, chest) => {
      if (this.local) this.bagIn = [seq, snap, chest]
      else this.takeBag(seq, snap, chest)
    }
    network.onInvOk = seq => {
      while (this.pending.length && this.pending[0].seq <= seq) this.pending.shift()
    }
    // another player changed the chest we have open, or it is gone
    network.onChest = (key, slots) => {
      if (!this.chest || this.chest.key !== key) return
      if (slots) this.chest.slots = cleanSlots(slots, 54)
      else this.chest = null
      this.inventory.changed()
    }
    // attacks: a cart (or another thing of the room's) under the crosshair within reach. The islands have no
    // fights between players
    control.onAttack = (raycaster, maxDistance, crit, assist) => {
      // (whoever has the player by the leg is right there: a blow never misses it)
      // touch: a creature close to the crosshair counts as aimed at (aiming by dragging is hard)
      const id = this.holding ?? this.renderer.pick(raycaster, maxDistance, this.ownBoat()) ?? (assist ? this.assistTarget(raycaster.ray, maxDistance) : null)
      if (!id) return false
      this.attack(id, crit)
      const m = this.renderer.smoothed.get(id)
      if (m) {
        // if this blow kills it, it falls over (the snapshot with the hit often never comes)
        m.hurtAt = performance.now()
        this.onHitMob?.(m.x, m.y, m.z, crit)
        if (assist) control.faceToward(m.x, m.y + (MOB_DEFS[m.type as keyof typeof MOB_DEFS]?.height ?? 1.6) * 0.6, m.z)
      }
      return true
    }
    // right-click on a mob: feed, tame, shear, sit
    control.onUseMob = (raycaster, maxDistance, boatDistance) => {
      const own = this.ownBoat()
      const id = this.renderer.pick(raycaster, maxDistance, own) ?? this.renderer.pick(raycaster, boatDistance, own)
      if (!id) return false
      const m = this.mobSnapshot(id)
      if (m && m.type !== MobType.boat && this.renderer.pick(raycaster, maxDistance, own) !== id) return false
      return !!m && this.useMob(id, m.type, m.flags ?? 0, m.v ?? 0)
    }
    control.onShoot = (dx, dy, dz, power) => this.shoot(dx, dy, dz, power)
    control.gun.onFire = (g, dx, dy, dz, aim) => this.fire(g, dx, dy, dz, aim)
    control.gun.onReload = () => {
      if (this.online) this.predict(inv => void fillGun(inv), seq => this.network.sendReload(seq))
      else if (this.gallery) fillGun(this.inventory)
    }
    control.gun.onSound = what => control.audio.playEffect(what === 'empty' ? 'gun_empty' : what === 'reload' ? 'gun_reload' : 'gun_ready')
    control.onOpenItem = () => this.openHeld()
    network.onGear = v => {
      this.gear = v
      this.onGear?.()
    }
    control.onGuard = on => this.guard(on)
    control.onWear = () => this.invOp({ op: 'wear' })
    control.onBucket = (x, y, z) => this.bucket(x, y, z)
    control.onBreak = (x, y, z, id) => this.breakBlock(x, y, z, id)
    control.onPickBlock = id => this.pickBlock(id)
    control.onPlace = (x, y, z, id) => this.placeBlock(x, y, z, id)
    control.onEat = () => this.eat()
    control.onThrow = (dx, dy, dz) => this.throwPotion(dx, dy, dz)
    control.onInstant = (effect, amount) => this.effects.instant(effect, amount)
  }

  // ------------------------------------------------------------ the One Block horror (server/src/sim/horror.ts)

  /** a One Block horror world */
  horror = false
  /** its airdrops and turrets (sim/gear.ts), and who draws them (horror/gear.ts) */
  gear: GearView = { d: [], t: [] }
  onGear: (() => void) | null = null
  onTurretShot: ((x: number, y: number, z: number, tx: number, ty: number, tz: number) => void) | null = null
  /** a word on why nothing happened */
  onWord: ((text: string) => void) | null = null

  /** the rounds of the turret at (x, y, z), -1: none there */
  roundsOf(x: number, y: number, z: number) {
    for (const t of this.gear.t) if (t[0] === x && t[1] === y && t[2] === z) return t[3]
    return -1
  }

  private kitAt = 0
  /** the held thing is used up: a lucky block, a flare, a build kit */
  private openHeld() {
    const id = this.inventory.held?.id
    if (!this.online || !id) return
    const kit = buildKitOf(id)
    if (luckyOf(id)) this.predict(inv => void inv.take(1), seq => this.network.sendOpen(seq))
    else if (id === FLARE) {
      if (this.gear.d.length >= 3) return this.onWord?.('Open the airdrops that are here first')
      this.predict(inv => void inv.take(1), seq => this.network.sendOpen(seq))
    } else if (kit) {
      // (Use held down: not the next one before the first is up)
      const now = performance.now()
      if (now - this.kitAt < 700) return
      this.kitAt = now
      const b = this.control.body
      this.camera.getWorldDirection(kitLook)
      const d = dirOf(kitLook.x, kitLook.z)
      const x = Math.floor(b.x)
      const y = Math.floor(b.y + 0.05)
      const z = Math.floor(b.z)
      const cells = kitCells(kit, d)
      let free = 0
      for (let i = 0; i < cells.length; i += 4) if (REPLACEABLE[this.terrain.getBlock(x + cells[i], y + cells[i + 1], z + cells[i + 2])]) free++
      if (free < 4) return this.onWord?.('There is no room for it here')
      this.predict(inv => void inv.take(1), seq => this.network.sendOpen(seq, { x, y, z, d }))
      this.control.audio.playSound('wood')
    }
  }
  /** everybody's block, and whose it is */
  oneBlocks: BlockLabel[] = []
  onOneBlocks?: () => void
  /** the player's block is a lucky one now */
  isLucky(v: { x: number; y: number; z: number } | null) {
    return !!v && this.terrain.getBlock(v.x, v.y, v.z) === B.lucky_block
  }
  isOneBlock(x: number, y: number, z: number) {
    for (const b of this.oneBlocks) if (b.x === x && b.y === y && b.z === z) return true
    return false
  }
  /** the creature the player looks at (null: none within `far`) */
  aimedMob(ray: THREE.Raycaster, far: number) {
    const id = this.renderer.pick(ray, far, this.ownBoat())
    return id ? this.mobSnapshot(id) : null
  }
  blockName(x: number, y: number, z: number) {
    return getItem(BLOCK_DEFS[this.terrain.getBlock(x, y, z)]?.name)?.name ?? ''
  }
  /** a click on a furnace's slot, a trade (the inventory comes back with the server's answer) */
  furnace(key: string, op: 'click' | 'right' | 'insert' | 'take', slot: string | null, i: number) {
    if (this.online) this.predict(() => {}, seq => void this.network.sendFurnace(seq, key, op, slot, i))
  }
  trade(mobId: number, index: number) {
    if (this.online) this.predict(() => {}, seq => this.network.sendTrade(seq, mobId, index))
  }
  /** the player died (what they carried falls), or is back (at: a revive, where they fell) */
  died(dead: boolean, at?: { x: number; z: number }) {
    if (this.online) this.predict(() => {}, seq => this.network.sendDead(seq, dead, at))
  }

  /** the monster that holds the player ('' : none) */
  private holder = ''
  /** it is down over the edge, pulling */
  private atEdge = false
  private seat = { x: 0, y: 0, z: 0, eye: DRAG_EYE }
  private seatFloor = 0
  /** for how long, which way it was last, and the next scrape along the ground */
  private heldT = 0
  private edgeT = 0
  private heldYaw = 0
  private scrapeT = 0
  private shake = 0
  /** what became of the player in a monster's hands (it has had n of the `of` blows it takes); 'ledge': they caught the edge again */
  onGrabbed?: (how: Grab['how'] | 'ledge', n: number, of: number) => void
  /** the monster that holds the player, if it is there to be struck */
  private get holding() {
    return this.holder && this.renderer.smoothed.has(this.holder) ? this.holder : null
  }
  get holderId() {
    return this.holder
  }

  private unhand() {
    this.holder = ''
    this.control.captive = null
    this.atEdge = false
  }

  private grabbed(g: Grab) {
    const c = this.control
    const b = c.body
    if (g.how === 'grab' && g.m !== null) {
      this.holder = String(g.m)
      this.atEdge = false
      this.heldT = this.scrapeT = 0
      this.seat.x = b.x
      this.seat.y = this.seatFloor = b.y
      this.seat.z = b.z
      c.captive = this.seat
      c.ledge = null
      c.cancelUse()
      // down on the ground (a Shroud lifts them as they stand)
      this.seat.eye = this.renderer.smoothed.get(this.holder)?.type === MobType.shroud ? EYE_HEIGHT : DRAG_EYE
    } else if (g.how === 'edge') {
      this.atEdge = true
      this.edgeT = 0
    }
    else if (g.how === 'tug') this.shake = 0.18
    else if (g.how === 'free' || g.how === 'gone' || g.how === 'fling') {
      const m = this.renderer.smoothed.get(this.holder)
      const held = !!this.holder
      const rim = this.atEdge
      this.unhand()
      if (!held || c.survival.dead) return
      if (g.how === 'fling') {
        const dx = g.dx ?? 0
        const dz = g.dz ?? 0
        const air = m?.type === MobType.shroud
        // (the ground they were pulled from: that is what a quick hand catches)
        if (!air) c.ledge = { x: this.seat.x, y: this.seatFloor + 0.02, z: this.seat.z, t: 0 }
        b.vx = dx * 8
        b.vz = dz * 8
        b.vy = air ? 0 : 4.2
        b.onGround = false
      } else if (g.at) c.teleport(g.at[0], g.at[1] + 0.05, g.at[2])
      // (kicked loose at the very edge: back from it, onto the land)
      else if (rim && m) {
        b.vx = Math.sin(m.ry) * 5
        b.vz = Math.cos(m.ry) * 5
        b.vy = 3
        b.onGround = false
      }
    }
    this.onGrabbed?.(g.how, g.n ?? 0, g.of ?? 0)
  }

  /** in a monster's hands: pulled along the ground behind it by the leg, up to the edge; or up under a Shroud */
  private carried(delta: number) {
    const m = this.renderer.smoothed.get(this.holder)
    if (!m) return
    const c = this.control
    const s = this.seat
    this.heldT += delta
    // (gently at first: it goes round them to the side it pulls to)
    const k = Math.min(1, delta * (this.heldT < 0.7 ? 5 : 9))
    this.shake = Math.max(0, this.shake - delta)
    // the one that pulls stays in view, its hands and the leg too: looked at first, then the view turns as it goes round
    const yaw = Math.atan2(s.x - m.x, s.z - m.z)
    if (this.heldT < 0.8) c.faceToward(m.x, m.y + (m.type === MobType.shroud ? 0.9 : 0.5), m.z)
    else if (m.type !== MobType.shroud) c.turnBy(Math.atan2(Math.sin(yaw - this.heldYaw), Math.cos(yaw - this.heldYaw)))
    this.heldYaw = yaw
    const jolt = this.shake > 0 ? Math.sin(this.shake * 90) * 0.05 : 0
    if (m.type === MobType.shroud) {
      s.x += (m.x - s.x) * k + jolt
      s.z += (m.z - s.z) * k
      s.y += (Math.max(this.seatFloor, m.y - 1.55) - s.y) * k
      return
    }
    if (!this.atEdge) this.seatFloor = m.y
    else this.edgeT += delta
    // (it pulls in heaves; nothing solid is pulled through)
    const near = this.atEdge ? Math.min(1, this.edgeT / RIM_TIME) : 0
    let d = DRAG_BEHIND + (RIM_BEHIND - DRAG_BEHIND) * near + 0.1 * Math.sin(this.heldT * 7)
    const fx = Math.sin(m.ry)
    const fz = Math.cos(m.ry)
    const t = this.terrain
    if (SOLID[t.getBlock(Math.floor(m.x + fx * d), Math.floor(this.seatFloor + 0.3), Math.floor(m.z + fz * d))]) d = 0.5
    s.x += (m.x + fx * d - s.x) * k + jolt
    s.z += (m.z + fz * d - s.z) * k
    s.y += (this.seatFloor - s.y) * k
    if (m.speed > 0.3 && (this.scrapeT -= delta) <= 0) {
      this.scrapeT = SCRAPE
      c.audio.playStep(stepKindOf(t.getBlock(Math.floor(s.x), Math.floor(s.y - 0.1), Math.floor(s.z))), 0.9, 0.62)
    }
  }

  /** the local player's status effects (ticked by the game loop) */
  effects: LocalEffects
  /** something to see and hear at (x, y, z): machines (pistons, buttons, launchers), moss, a puff */
  onSpell?: (kind: string, x: number, y: number, z: number) => void
  /** content phase 11: the cart (horse, boat) the player rides (null: none); a cart's chest / funnel opened (its size) */
  riding: number | null = null
  private ridingId = ''
  onCartOpen?: (size: number) => void
  /** the boat the player rows, its push (as sent), and whether they called it with the button (they look over its bow) */
  private rowing = new Rowing()
  private rowPush: [number, number] = [0, 0]
  private called = false
  /** the player got into a boat; an oar's stroke in the water at (x, y, z) */
  onBoard?: () => void
  onRow?: (x: number, y: number, z: number) => void
  private rowT = 0
  private rowSide = 1
  /** the push last sent, in tenths (NaN: none), and when */
  private pushX = NaN
  private pushZ = NaN
  private pushAt = 0

  /** on a cart or off it: off, the player stands up beside it */
  private ride(mobId: number | null, at?: number[]) {
    const was = this.riding
    this.riding = mobId
    this.ridingId = mobId === null ? '' : String(mobId)
    if (mobId !== null) {
      if (!at || at.length !== 4) return
      const [x, y, z, ry] = at
      this.rowing.start(x, y, z, ry)
      this.renderer.steer(this.ridingId, this.rowing)
      this.control.riding = { x, y: y + BOAT_SEAT - 0.35, z, boat: true }
      if (this.called) this.control.face(ry + Math.PI)
      this.called = false
      if (this.control.flying) this.control.setFlying(false)
      // (the jump or sneak key still down from getting in must not get out again)
      this.control.keys.jump = this.control.keys.sneak = false
      this.onBoard?.()
      return
    }
    const boat = !!this.control.riding?.boat
    this.letGo()
    if (was === null) return
    const b = this.control.body
    if (!boat) this.control.teleport(b.x, b.y + 0.7, b.z)
    else if (!this.ashore(b.x, b.y - BOAT_SEAT, b.z)) this.control.teleport(b.x, b.y - BOAT_SEAT + 0.5, b.z)
  }

  /** nothing is ridden any more */
  private letGo() {
    this.riding = null
    this.control.riding = null
    this.renderer.steer('', null)
    this.ridePush(null)
  }

  /** in a boat (the Boat button then says: out of it) */
  get boating() {
    return this.riding !== null && !!this.control.riding?.boat
  }
  /** the Boat button: into a boat close by, else the player's own comes and they are in it; in one: out of it */
  callBoat() {
    if (this.boating) {
      this.control.onDismount?.()
      return
    }
    if (!this.online) return
    this.called = true
    this.network.sendBoat()
  }

  /** out of the boat at (x, y, z) onto the nearest dry spot within reach; false: water all round */
  private ashore(x: number, y: number, z: number) {
    const get = (cx: number, cy: number, cz: number) => this.terrain.getBlock(cx, cy, cz)
    const fy = Math.floor(y)
    let best = 2.4 * 2.4
    let sx = 0
    let sy = -1
    let sz = 0
    for (let cx = Math.floor(x) - 2; cx <= Math.floor(x) + 2; cx++)
      for (let cz = Math.floor(z) - 2; cz <= Math.floor(z) + 2; cz++) {
        const d = (cx + 0.5 - x) ** 2 + (cz + 0.5 - z) ** 2
        if (d >= best) continue
        for (let cy = fy + 2; cy >= fy; cy--)
          if (SOLID[get(cx, cy - 1, cz)] && !SOLID[get(cx, cy, cz)] && !LIQUID[get(cx, cy, cz)] && !SOLID[get(cx, cy + 1, cz)]) {
            best = d
            sx = cx
            sy = cy
            sz = cz
            break
          }
      }
    if (sy < 0) return false
    this.control.teleport(sx + 0.5, sy, sz + 0.5)
    return true
  }

  /** the boat the player sits in: looked past, so blocks can be built and dug over its side */
  private ownBoat() {
    return this.riding !== null && this.control.riding?.boat ? this.ridingId : undefined
  }

  /** the push on what one rides (sent when it changes by a tenth, at most every PUSH_GAP_MS; letting go at once) */
  private ridePush(push: [number, number] | null) {
    if (!this.online) return
    const x = push ? Math.round(push[0] * 10) + 0 : NaN
    const z = push ? Math.round(push[1] * 10) + 0 : NaN
    if (Object.is(x, this.pushX) && Object.is(z, this.pushZ)) return
    const now = performance.now()
    if (push && !Number.isNaN(this.pushX) && now - this.pushAt < PUSH_GAP_MS) return
    this.pushX = x
    this.pushZ = z
    this.pushAt = now
    this.network.sendRide(push)
  }

  /** a cart item onto the rail, or a boat onto the water, at (x, y, z) */
  placeCart(x: number, y: number, z: number) {
    if (this.online) this.predict(() => {}, seq => this.network.sendCart(seq, x, y, z))
    else this.wait()
  }

  /** throw the held splash potion along (dx, dy, dz) */
  throwPotion(dx: number, dy: number, dz: number) {
    if (ITEM_REGISTRY.get(this.inventory.held?.id ?? '')?.use !== 'throw' || !this.online) return
    this.predict(inv => void inv.take(1), seq => this.network.sendThrow(seq, dx, dy, dz))
  }

  /** a mob's latest state (the room's copy) */
  private mobSnapshot(id: string): { type: number; flags?: number; v?: number } | null {
    return (this.network.room?.state?.mobs?.get(id) as { type: number; flags?: number; v?: number } | undefined) ?? null
  }

  /** the local player hit a mob standing at (x, y, z) (sparks on a critical hit) */
  onHitMob: ((x: number, y: number, z: number, crit: boolean) => void) | null = null
  camera: THREE.PerspectiveCamera
  terrain: VoxelTerrain
  control: Control
  network: Network
  renderer: MobRenderer
  private statsTimer = 0
  private hurtNetwork: (m: { hurtAt: number }) => boolean
  /** the chest the player has open (both halves of a double chest): the server's copy */
  chest: { key: string; slots: Slots } | null = null
  // inventory prediction
  private seq = 0
  private pending: { seq: number; apply: (inv: Inventory) => void }[] = []

  /** in a room (not yet while the player is still on the islands made here: ui/index.ts joinWorld) */
  get online() {
    return this.network.connected && !this.local
  }

  get inventory() {
    return this.control.inventory
  }

  /** world seconds (day / night), smooth from frame to frame: the sim steps a tenth of a second at a time,
   *  the time not yet stepped (the accumulator) is added, so the sun, the light and the clouds glide */
  get time() {
    return this.online ? this.network.worldTime : this.local ? this.localSky : 0
  }

  /** the part of the day shown (sun, moon, light, birdsong): the sky's clock, which runs on its own (skyclock.ts) */
  get skyTime() {
    return this.online ? skyTimeOf(this.network.skyClock, this.network.worldTime) : this.local ? this.localSky : 0
  }

  // ------------------------------------------------------------ the pixel islands

  /**
   * No room yet: the islands, made on this device while one is joined (ui/index.ts openLocalIsles), the
   * player on their own as it was when last seen here (saves/home.ts). They build on it at once: each block is
   * kept in `ahead` and sent as the room lets them in (sim/ahead.ts). Doors, chests, boats and the rest wait
   * for the room (onWait). The room's builds come in on them, the land staying (voxel goRemote).
   */
  local = false
  /** who stands about in a place made here (the lobby's keepers) */
  cast: Map<string, MobSnapshot> | null = null
  /** the sky's hour then: a new map's (a server that slept opens one), or as it was when the connection was lost */
  private localSky = START_TIME
  /** built (or taken down) before the room was in, in order; the record on this device has it too */
  ahead: Ahead[] = []
  /** something that has to wait for the room was used (ui: says so) */
  onWait: (() => void) | null = null
  private wait() {
    if (this.local) this.onWait?.()
    return false
  }
  /** the hotbar as it was then, and the room's bag, come a moment before the player is in (enterRoom) */
  private barWas: (string | undefined)[] = []
  private bagIn: [number, InvSnapshot, ChestView | undefined] | null = null

  /** the player on their island at place `slot`, no room yet (their bag laid out already); ahead: built there and not sent yet */
  goLocal(slot: number, ahead: Ahead[]) {
    this.local = true
    this.plot = slot
    this.ahead = ahead
    this.bagIn = null
    this.barWas = this.inventory.slots.slice(0, HOTBAR_SIZE).map(s => s?.id)
  }

  /**
   * The room is in, the player's island at place `plot` there. Its bag takes the place of this device's (the same
   * one), with what the player put in the hotbar and took in hand while they waited
   */
  enterRoom(plot: number) {
    const waited = this.local
    const inv = this.inventory
    const bar = inv.slots.slice(0, HOTBAR_SIZE)
    const sel = inv.selected
    this.local = false
    this.plot = plot
    this.ahead = []
    const bag = this.bagIn
    this.bagIn = null
    if (bag) this.takeBag(...bag)
    if (!waited) return
    bar.forEach((s, slot) => {
      if (s && s.id !== this.barWas[slot]) this.invOp({ op: 'creative', id: s.id, count: s.count, slot })
    })
    if (!bag || inv.selected !== sel) this.invOp({ op: 'select', i: sel })
  }

  /** the room's bag, with our newer actions on top */
  private takeBag(seq: number, snap: InvSnapshot, chest: ChestView | undefined) {
    const inv = this.inventory
    inv.hold()
    try {
      this.replay(inv, seq, snap, chest)
    } finally {
      inv.release()
    }
  }
  private replay(inv: Inventory, seq: number, snap: InvSnapshot, chest: ChestView | undefined) {
    inv.loadSnapshot(snap)
    // the server's copy of the open chest, then our newer actions on top of both
    if (chest && this.chest && chest.key === this.chest.key) {
      if (chest.slots) this.chest.slots = cleanSlots(chest.slots, 54)
      else this.chest = null
    }
    this.pending = this.pending.filter(p => p.seq > seq)
    for (const p of this.pending) p.apply(inv)
  }

  /** a block of one's own at once, on this device only: with its other parts (a door's top, a bed's head, a car) */
  private put(x: number, y: number, z: number, id: number) {
    const t = this.terrain
    this.ahead.push({ x, y, z, id, up: true })
    const here = t.getBlock(x, y, z)
    t.setBlock(x, y, z, MERGE[id] && MERGE[here] === MERGE[id] && here !== id ? MERGE[id] : id)
    if (PARTNER_DY[id] > 0) t.setBlock(x, y + PARTNER_DY[id], z, PARTNER_ID[id])
    if (isBed(id) && !isBedHead(id)) {
      const [hx, hz] = bedPartner(id, x, z)
      t.setBlock(hx, y, hz, id + (B.bed_head_n - B.bed_foot_n))
    }
    for (let k = 0, p = otherParts(id, x, y, z); k < p.length; k += 4) t.setBlock(p[k], p[k + 1], p[k + 2], p[k + 3])
  }
  /** taken down the same way (what stood on it stays up until the room says) */
  private takeDown(x: number, y: number, z: number) {
    const t = this.terrain
    const id = t.getBlock(x, y, z)
    this.ahead.push({ x, y, z, id, up: false })
    // (the other parts first: they are found from this one)
    const p = otherParts(id, x, y, z)
    for (let k = 0; k < p.length; k += 4) if (t.getBlock(p[k], p[k + 1], p[k + 2]) === p[k + 3]) t.setBlock(p[k], p[k + 1], p[k + 2], B.air)
    if (PARTNER_DY[id] && t.getBlock(x, y + PARTNER_DY[id], z) === PARTNER_ID[id]) t.setBlock(x, y + PARTNER_DY[id], z, B.air)
    if (isBed(id)) {
      const [hx, hz] = bedPartner(id, x, z)
      if (isBed(t.getBlock(hx, y, hz))) t.setBlock(hx, y, hz, B.air)
    }
    t.setBlock(x, y, z, removalResult(t, x, y, z, this.horror))
  }

  /** the pixel islands (sim/plots.ts): six players' islands in the sea, the event island between them */
  get isles() {
    return (this.online || this.local) && this.terrain.islands
  }
  /** the player's own island: 0..5, ANY_PLOT (single player: all of them), NO_PLOT (none yet) */
  plot = NO_PLOT
  /** may the player build, break or use things at column (x, z)? Only on their own island (the server checks; before it is in: ahead) */
  mayEdit(x: number, z: number) {
    return !this.isles || (mayBuild(this.plot, x, z) && (this.online || this.ahead.length < AHEAD_MAX))
  }
  /** is (x, y, z) in an island's shore? Nobody breaks it, its own player neither: it holds the sea back (sim/plots.ts) */
  onShore(x: number, y: number, z: number) {
    return this.isles && isShore(x, y, z)
  }
  /** whose island column (x, z) is on: a player's name, 'event', '' (the sea, a dock, a free island) */
  ownerAt(x: number, z: number) {
    if (inEvent(x, z)) return 'event'
    const slot = plotAt(x, z)
    return slot < 0 ? '' : this.nameOfPlot(slot)
  }
  /** the name of the player whose island `slot` is ('' : nobody's now) */
  nameOfPlot(slot: number) {
    // (single player: all of them)
    if (this.network.solo) return 'My Island'
    let name = ''
    ;(this.network.room?.state?.players as { forEach?(cb: (p: { plot?: number; displayName?: string; username?: string }) => void): void } | undefined)?.forEach?.(p => {
      if (p.plot === slot) name = (p.displayName || p.username || 'Player').trim()
    })
    return name
  }

  /**
   * The world's game mode (the islands' rooms: creative): nothing is used up or wears, broken blocks drop
   * nothing, no damage or hunger. Off again when a world stops.
   */
  setCreative(on: boolean) {
    this.creative = on
    this.inventory.infinite = on
    this.control.survival.setCreative(on)
    if (!on) this.control.setFlying(false)
    document.body.classList.toggle('creative', on)
  }
  creative = false

  /** creative pick block: the block's item selected in the hotbar (into a free slot, else the held one) */
  pickBlock(blockId: number) {
    if (!this.creative) return
    const item = pickItemFor(blockId)
    if (!item) return
    const slots = this.inventory.slots
    let empty = -1
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      if (slots[i]?.id === item) {
        this.invOp({ op: 'select', i })
        return
      }
      if (empty < 0 && !slots[i]) empty = i
    }
    this.invOp({ op: 'creative', id: item, slot: empty >= 0 ? empty : this.inventory.selected })
  }

  stop() {
    if (this.creative) this.setCreative(false)
    this.unhand()
    this.control.ledge = null
    this.oneBlocks = []
    this.signs.clear()
    this.plot = NO_PLOT
    this.ahead = []
    this.chest = null
    this.renderer.clear()
    this.seq = 0
    this.pending = []
  }

  /** the writing drawn on signs */
  signs: SignText
  private signSync = 0

  /** what is written on the sign at (x, y, z) (null: nothing) */
  signLines(x: number, y: number, z: number) {
    return this.signs.get(editKey(x, y, z))
  }

  /** write on the sign at (x, y, z): the server checks it */
  writeSign(x: number, y: number, z: number, lines: string[]) {
    this.network.room?.send('sign', { x, y, z, lines })
  }

  /** the signs in the room state, twice a second (a few strings; nothing when unchanged) */
  private syncRoomSigns(signs: { forEach(cb: (v: string, k: string) => void): void; has(k: string): boolean } | undefined, delta: number) {
    this.signSync += delta
    if (this.signSync < 0.5 || !signs) return
    this.signSync = 0
    signs.forEach((v, k) => {
      const cur = this.signs.get(k)
      if (!cur || packSign(cur) !== v) this.signs.set(k, unpackSign(v))
    })
    for (const k of this.signs.keys()) if (!signs.has(k)) this.signs.set(k, null)
  }

  // ------------------------------------------------------------ actions

  /**
   * Right-click on the mob under the crosshair: only when the held item means something to it (its
   * food, a taming item, shears on a woolly sheep) or it is a tamed wolf (sit / stand). True when used.
   */
  useMob(mobId: string, type: number, flags: number, variant = 0) {
    const def = MOB_DEFS[type as keyof typeof MOB_DEFS]
    const held = this.inventory.held?.id
    if (!def) return false
    // a townsperson without work has nothing to trade: it shakes its head
    if (type === 19 && !(variant & 15)) {
      this.control.audio.playEffect('deny')
      return true
    }
    const relevant =
      (held !== undefined && def.breed.has(held)) ||
      (!!def.tame && held === def.tame.item && !(flags & FLAG_TAMED)) ||
      (held === 'shears' && !!def.shear && !(flags & FLAG_SHEARED) && !(flags & FLAG_BABY)) ||
      (held === 'bucket' && type === 3 && !(flags & FLAG_BABY)) ||
      (type === 5 && !!held?.endsWith('_dye')) ||
      def.ai === 'townsfolk' ||
      (type === 20 && held === 'gilded_apple') ||
      def.ai === 'cart' ||
      def.ai === 'boat' ||
      !!(flags & FLAG_TAMED)
    if (!relevant || !this.online) return false
    // the server decides (the inventory comes back with its answer)
    this.predict(() => {}, seq => this.network.sendUseMob(seq, Number(mobId)))
    return true
  }

  /** the local player was hit from (x, z): damage (after armour), knockback, the sound; tap: a Creative blow */
  private hitLocal(amount: number, x: number, z: number, blocked: boolean, tap = false) {
    const c = this.control
    if (tap) {
      // pushed back with a cry, red for everyone for a moment (ACT_HURT): no harm
      if (c.survival.tap()) {
        c.audio.playEffect('hurt')
        c.knockback(x, z, 6, 5.5)
      }
      return
    }
    if (blocked) {
      c.audio.playEffect('block')
      c.knockback(x, z, 2.5, 0)
      return
    }
    if (amount <= 0 || c.survival.dead) return
    const before = c.survival.health
    c.survival.damage(amount)
    // the survival cooldown may have swallowed it: no knockback then
    if (c.survival.health < before) {
      c.audio.playEffect('hurt')
      c.knockback(x, z, 6, 5.5)
    }
  }

  /** apply now, send with a sequence number, replay until acknowledged */
  private predict(apply: (inv: Inventory) => void, send: (seq: number) => void) {
    const seq = ++this.seq
    this.inventory.hold()
    try {
      apply(this.inventory)
    } finally {
      this.inventory.release()
    }
    this.pending.push({ seq, apply })
    send(seq)
  }

  /** an item picked up pops; experience chimes (a little higher or lower each time) */
  private pickupSound(item: string) {
    // the item flies into the player
    this.renderer.pickedUp(item)
    if (item === XP_ORB) this.control.audio.playEffect('xp', (Math.random() - 0.5) * 700)
    else this.control.audio.playEffect('pop')
  }

  /** an inventory screen / hotbar action */
  invOp(op: InvOp) {
    if (!this.online) {
      // (the bag before the room is in: this device's until the room's comes, enterRoom)
      if (!this.local) return
      applyInvOp(this.inventory, op, { tableNear: true, cutterNear: true, altar: null, anvilNear: true, grindstoneNear: true, smithingNear: true, easy: this.horror, chest: null })
      this.inventory.changed()
      return
    }
    // replays read the chest at that moment (the latest server copy)
    this.predict(
      inv => applyInvOp(inv, op, { tableNear: true, cutterNear: true, altar: null, anvilNear: true, grindstoneNear: true, smithingNear: true, easy: this.horror, chest: this.chest?.slots ?? null }),
      seq => this.network.sendInv(seq, op)
    )
    if (op.op === 'close') this.chest = null
  }

  /** open the chest at (x, y, z): false when it is not usable (gone, out of reach, refused) */
  async openChest(x: number, y: number, z: number) {
    const key = `${x},${y},${z}`
    if (!this.online) return this.wait()
    const slots = await this.network.openChest(key)
    this.chest = slots ? { key, slots: cleanSlots(slots, 54) } : null
    return !!this.chest
  }

  /**
   * right-click a block: till (hoe), strip (axe), bone meal, pick berries (blocks.ts useAction).
   * False when nothing happens.
   */
  /**
   * The player's own action: the blocks it changes skip the terrain's burst delays and upload queue
   * (terrain.urgent), so a placed / broken block, a door or a bucket of water shows the next frame.
   */
  private own<T>(f: () => T): T {
    this.terrain.urgent = true
    try {
      return f()
    } finally {
      this.terrain.urgent = false
    }
  }

  /** multiplayer: the cell the player last used (the server's answer for it, a door's other half too, is urgent) */
  private awaitCell: [number, number, number] | null = null
  private awaitUntil = 0
  private awaited(x: number, y: number, z: number) {
    const c = this.awaitCell
    if (!c || performance.now() > this.awaitUntil) return false
    return Math.abs(x - c[0]) <= 1 && Math.abs(y - c[1]) <= 1 && Math.abs(z - c[2]) <= 1
  }

  useOn(x: number, y: number, z: number) {
    return this.own(() => this.useOnNow(x, y, z))
  }

  private useOnNow(x: number, y: number, z: number) {
    const held = this.inventory.held
    const id = this.terrain.getBlock(x, y, z)
    const action = useAction(id, held?.id, x, y, z, (bx, by, bz) => this.terrain.getBlock(bx, by, bz))
    if (!action) return false
    if (!this.online) return this.wait()
    if (action === 'load') {
      const n = Math.min(TURRET_MAG - this.roundsOf(x, y, z), this.inventory.count('ammo'))
      if (n <= 0) {
        this.onWord?.(this.inventory.count('ammo') ? 'It is full' : 'You carry no ammo for it')
        return false
      }
      this.predict(inv => void inv.remove('ammo', Math.min(n, inv.count('ammo'))), seq => this.network.sendUse(seq, x, y, z))
      return true
    }
    {
      // till and strip at once (the server decides dry / wet farmland); bone meal and picking wait
      // for the server's result
      if (action === 'till') this.terrain.setBlock(x, y, z, B.farmland)
      if (action === 'strip') this.terrain.setBlock(x, y, z, STRIP[id])
      // a plant into / out of a pot shows at once (composting is up to chance: the server says)
      const potting = action === 'pot' && id === B.flower_pot && held ? POTTED.get(held.id) : undefined
      if (potting) this.terrain.setBlock(x, y, z, potting)
      const unpotting = action === 'pot' ? POT_PLANT[id] : undefined
      if (unpotting) this.terrain.setBlock(x, y, z, B.flower_pot)
      // a door, a lever, picked berries...: the server's answer shows first when it comes
      this.awaitCell = [x, y, z]
      this.awaitUntil = performance.now() + 2000
      this.predict(
        inv => {
          if (action === 'till' || action === 'strip') inv.damageHeld(1)
          else if (action === 'meal' || potting || (action === 'compost' && id !== B.composter_ready)) inv.take(1)
          else if (unpotting) inv.add(unpotting, 1)
        },
        seq => this.network.sendUse(seq, x, y, z)
      )
      return true
    }
  }

  /** a bucket at cell (x, y, z): scoop up water / lava, pour, fill or empty a cauldron (the server checks in multiplayer) */
  bucket(x: number, y: number, z: number) {
    return this.own(() => this.bucketNow(x, y, z))
  }

  private bucketNow(x: number, y: number, z: number) {
    const r = bucketUse(this.inventory.held?.id, this.terrain.getBlock(x, y, z))
    if (!r) return false
    if (!this.online) return this.wait()
    this.terrain.setBlock(x, y, z, r.block)
    this.predict(inv => void swapHeld(inv, r.into), seq => this.network.sendBucket(seq, x, y, z))
    return true
  }

  /** the player landed on farmland: it becomes dirt (the server checks) */
  trample(x: number, y: number, z: number) {
    if (this.online) this.network.sendTrample(x, y, z)
  }

  breakBlock(x: number, y: number, z: number, id: number) {
    this.own(() => this.breakNow(x, y, z, id))
  }

  private breakNow(x: number, y: number, z: number, id: number) {
    if (!this.online) return this.local ? this.takeDown(x, y, z) : undefined
    // the One Block is never gone: the next one is in its place with the server's answer (whoever stands on it does not fall)
    if (this.horror && this.isOneBlock(x, y, z)) this.control.awaitBlock(x, y, z, 1500)
    // apply at once; the server echoes the final block (or corrects us)
    else this.terrain.setBlock(x, y, z, removalResult(this.terrain, x, y, z, this.horror))
    this.predict(inv => wearForBreak(inv, id), seq => this.network.sendBreak(seq, x, y, z))
    this.onDug?.(id)
  }

  placeBlock(x: number, y: number, z: number, id: number) {
    this.own(() => this.placeNow(x, y, z, id))
  }

  private placeNow(x: number, y: number, z: number, id: number) {
    if (!this.online) return this.local ? this.put(x, y, z, id) : undefined
    this.terrain.setBlock(x, y, z, id)
    if (isBed(id) && !isBedHead(id)) {
      const [hx, hz] = bedPartner(id, x, z)
      this.terrain.setBlock(hx, y, hz, id + (B.bed_head_n - B.bed_foot_n))
    }
    this.predict(inv => void consumeForPlace(inv, id), seq => this.network.sendPlace(seq, x, y, z, id))
    this.onPut?.()
  }

  /**
   * touch aim assist: the hostile creature nearest the crosshair (within 25 degrees) and within reach,
   * with nothing solid in between; null when there is none. No allocation.
   */
  private assistTarget(ray: THREE.Ray, reach: number, near = 0.906): string | null {
    const o = ray.origin
    const d = ray.direction
    let best: string | null = null
    let bestCos = near
    for (const [id, m] of this.renderer.smoothed) {
      const def = MOB_DEFS[m.type as keyof typeof MOB_DEFS]
      if (!def?.hostile || m.dieAt) continue
      const tx = m.x - o.x
      const ty = m.y + def.height * 0.5 - o.y
      const tz = m.z - o.z
      const dist = Math.hypot(tx, ty, tz)
      if (dist > reach + def.width * 0.5 || dist < 0.01) continue
      const cos = (tx * d.x + ty * d.y + tz * d.z) / dist
      if (cos < bestCos) continue
      // nothing solid between the eye and the creature
      let clear = true
      for (let s = 0.5; s < dist - 0.4 && clear; s += 0.5) {
        const k = s / dist
        if (SOLID[this.terrain.getBlock(Math.floor(o.x + tx * k), Math.floor(o.y + ty * k), Math.floor(o.z + tz * k))]) clear = false
      }
      if (!clear) continue
      bestCos = cos
      best = id
    }
    return best
  }

  attack(mobId: string, crit = false) {
    if (!this.online) return
    this.predict(inv => wearForAttack(inv), seq => this.network.sendAttack(seq, Number(mobId), crit))
    this.onStrike?.(Number(mobId))
  }

  /** let go of the bow (the server traces the arrow; the browser predicts the arrow used up) */
  shoot(dx: number, dy: number, dz: number, power: number) {
    if (this.online)
      this.predict(
        inv => {
          const off = inv.offhand
          if (off?.id === 'arrow') {
            off.count--
            if (off.count <= 0) inv.equip[4] = null
          } else {
            const at = inv.slots.findIndex(s => s?.id === 'arrow')
            if (at < 0) return
            inv.take(1, at)
          }
          inv.damageHeld(1)
        },
        seq => this.network.sendShoot(seq, dx, dy, dz, power)
      )
  }

  /** streaks, flashes and sparks of every shot */
  readonly shots: Shots
  /** the own gun went off (the hand kicks) */
  onOwnShot: (() => void) | null = null
  /** what an own shot hit: the damage in all, a head among them, the creature's number */
  onShotHit: ((damage: number, head: boolean, id: number) => void) | null = null
  /** the player struck a creature by hand; dug a block out; put one down (what their quests count: horror/play.ts) */
  onStrike: ((id: number) => void) | null = null
  onDug: ((id: number) => void) | null = null
  onPut: (() => void) | null = null

  /** the lobby's shooting range while a round runs (horror/range.ts): there the shots are this device's own */
  gallery: { hit(x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number): number; fired(): void } | null = null

  /** the held gun fires: shown and heard at once, the server says what it hit (shotSeen) */
  private fire(g: GunData, dx: number, dy: number, dz: number, aim: boolean) {
    const own = this.online ? null : this.gallery
    if (!this.online && !own) return
    // (the screens hear of every tenth of the magazine: the rounds box looks for itself, and a slow phone's
    // hotbar has better things to do eleven times a second)
    // the one that holds the player, or on touch a monster near the crosshair: the shot goes there
    const p = this.camera.position
    let at = this.holding
    if (!at && isMobile && !own && !g.mine) at = this.assistTarget(aimRay.set(p, shotRight.set(dx, dy, dz)), Math.min(SHOT_FAR, g.range), SHOT_COS)
    const m = at ? this.renderer.smoothed.get(at) : null
    if (m) {
      const def = MOB_DEFS[m.type as keyof typeof MOB_DEFS]
      const ax = m.x - p.x
      const az = m.z - p.z
      const far = Math.hypot(ax, az)
      const y = p.y + dy * far - m.y
      // (aimed well already, at its head perhaps: as it is)
      if (Math.abs(p.x + dx * far - m.x) > def.width * 0.45 || Math.abs(p.z + dz * far - m.z) > def.width * 0.45 || y < 0.1 || y > def.height - 0.05) {
        const ay = m.y + def.height * (at === this.holder && this.atEdge ? 0.88 : 0.6) - p.y
        const len = Math.hypot(far, ay) || 1
        dx = ax / len
        dy = ay / len
        dz = az / len
      }
      if (isMobile) this.control.faceToward(m.x, m.y + def.height * 0.6, m.z)
    }
    const inv = this.inventory
    inv.hold()
    spendRound(inv)
    inv.release(this.control.gun.rounds % Math.ceil(g.mag / 10) === 0)
    if (!own) {
      const seq = ++this.seq
      this.pending.push({ seq, apply: SPEND })
      this.network.sendFire(seq, dx, dy, dz, aim)
    }
    this.onOwnShot?.()
    this.control.audio.playEffect(GUN_SOUND[g.id], (Math.random() - 0.5) * 120 + (GUN_TONE[g.id] ?? 0))
    shotRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion)
    shotUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion)
    // (the muzzle in the hand: right of and below the eye, or just below it through the sights)
    const out = 0.5 + MUZZLE[g.id]
    const r = aim ? 0 : 0.24
    const u = aim ? -0.1 : -0.17
    const mx = p.x + dx * out + shotRight.x * r + shotUp.x * u
    const my = p.y + dy * out + shotRight.y * r + shotUp.y * u
    const mz = p.z + dz * out + shotRight.z * r + shotUp.z * u
    this.shots.flash(mx, my, mz, g.id, g.pellets > 1 || g.damage > 20)
    if (CASES.has(g.id) && quality.get().name !== 'LOW') this.shots.shell(p.x + dx * 0.55 + shotRight.x * 0.3 + shotUp.x * u, p.y + dy * 0.55 + shotRight.y * 0.3 + shotUp.y * u, p.z + dz * 0.55 + shotRight.z * 0.3 + shotUp.z * u, shotRight.x, shotRight.z)
    const stray = g.spread * (aim ? 0.33 : 1)
    for (let k = 0; k < (own ? g.pellets : Math.min(5, g.pellets)); k++) {
      const ux = dx + (Math.random() - 0.5) * 2 * stray
      const uy = dy + (Math.random() - 0.5) * 2 * stray
      const uz = dz + (Math.random() - 0.5) * 2 * stray
      let far = rayBlock(this.terrain, p.x, p.y, p.z, ux, uy, uz, g.range)
      if (own) far = own.hit(p.x, p.y, p.z, ux, uy, uz, far)
      if (k < 5) this.shots.bullet(mx, my, mz, p.x + ux * far, p.y + uy * far, p.z + uz * far, g.id, far < g.range)
    }
    own?.fired()
  }

  /** a shot the server fired: another player's is drawn and heard, the own one says what it hit */
  private shotSeen(m: { by: string; gun: string; f: number[]; e: number[]; h: number[] }) {
    const now = performance.now()
    let damage = 0
    let head = false
    let id = 0
    let most = 0
    for (let i = 0; i < m.h.length; i += 3) {
      damage += m.h[i + 1]
      head ||= m.h[i + 2] === 1
      if (m.h[i + 1] > most) {
        most = m.h[i + 1]
        id = m.h[i]
      }
      const s = this.renderer.smoothed.get(String(m.h[i]))
      if (s) s.hurtAt = now
    }
    if (m.by === this.network.room?.sessionId) {
      if (damage) this.onShotHit?.(damage, head, id)
      return
    }
    const g = GUN_BY_ID.get(m.gun)
    if (!g) return
    const [x, y, z] = m.f
    if (m.by.startsWith('turret:')) this.onTurretShot?.(Math.floor(x), Math.floor(y), Math.floor(z), m.e[0], m.e[1], m.e[2])
    for (let i = 0; i + 2 < m.e.length && i < 15; i += 3) {
      const len = Math.hypot(m.e[i] - x, m.e[i + 1] - y, m.e[i + 2] - z) || 1
      // (from the gun in their hands: a little ahead of and under the eye)
      const k = Math.min(0.8, len / 2) / len
      const sx = x + (m.e[i] - x) * k
      const sy = y - 0.2 + (m.e[i + 1] - y) * k
      const sz = z + (m.e[i + 2] - z) * k
      if (!i) this.shots.flash(sx, sy, sz, m.gun, g.pellets > 1)
      this.shots.bullet(sx, sy, sz, m.e[i], m.e[i + 1], m.e[i + 2], m.gun, true)
    }
    this.control.audio.playEffectAt(GUN_SOUND[m.gun], x, y, z, GUN_HEARD)
  }

  /** a shield up / down */
  guard(on: boolean) {
    if (this.online) this.network.sendGuard(on)
  }

  /** eat the held food; returns its values (hunger is applied by the caller) */
  eat() {
    const held = this.inventory.held
    if (!held || (!FOOD[held.id] && ITEM_REGISTRY.get(held.id)?.use !== 'drink') || !this.online) return null
    // the prediction gives the instant effects; the server's answer brings the lasting ones
    let r: ReturnType<typeof eatHeld> = null
    this.predict(inv => void (r = eatHeld(inv, this.time)), seq => this.network.sendEat(seq))
    return r
  }


  /** every mob around (the room's), for the minimap */
  forEachMob(cb: (type: number, x: number, z: number) => void) {
    this.network.room?.state.mobs?.forEach((m: { type: number; x: number; z: number }) => cb(m.type, m.x, m.z))
  }

  // ------------------------------------------------------------ frame

  /** the player's boat: a step of its own each frame (rowing.ts), and they go with it */
  private row(delta: number) {
    const r = this.rowing
    const seat = this.control.riding!
    const rowed = !Number.isNaN(this.pushX)
    this.rowPush[0] = this.pushX / 10
    this.rowPush[1] = this.pushZ / 10
    const snap = this.network.room?.state?.mobs?.get(this.ridingId) as { x: number; z: number } | undefined
    r.step(this.terrain.world, rowed ? this.rowPush : null, delta, snap ?? null)
    seat.x = r.x
    seat.y = r.y + BOAT_SEAT - 0.35
    seat.z = r.z
    this.control.followRide()
    // the oars dip in turn, left and right
    if (rowed && Math.hypot(r.vx, r.vz) > 1 && (this.rowT -= delta) <= 0) {
      this.rowT = 0.42
      this.rowSide = -this.rowSide
      this.onRow?.(r.x + Math.cos(r.ry) * this.rowSide * 1.5, r.y + 0.3, r.z - Math.sin(r.ry) * this.rowSide * 1.5)
    }
  }

  update(delta: number) {
    const cam = this.camera.position
    this.signs.update(delta, cam.x, cam.y, cam.z)
    if (this.holder) this.carried(delta)
    if (this.boating) this.row(delta)
    // riding: the body follows the cart as drawn (smoothed)
    else if (this.riding !== null) {
      const s = this.renderer.smoothed.get(this.ridingId)
      if (s) {
        // one seat object, moved each frame (not a new one per frame); a horse's saddle sits higher than a cart's seat
        // (0.35: what the control lifts a rider standing in a cart); a boat's rider sits
        const seat = (this.control.riding ??= { x: 0, y: 0, z: 0, boat: false })
        seat.x = s.x
        seat.y = s.y + (s.type === MobType.horse ? 0.62 : 0)
        seat.z = s.z
      }
    }
    const room = this.network.room
    if (room) {
      // health / hunger live in the browser; the server keeps them
      this.statsTimer += delta
      if (this.statsTimer >= STATS_EVERY && this.control.active) {
        this.statsTimer = 0
        this.network.sendStats(this.control.survival.toJSON())
      }
      this.renderer.hurtRecent = this.hurtNetwork
      this.renderer.captor = this.holder
      this.syncRoomSigns(room.state.signs, delta)
      this.renderer.update(room.state.mobs ?? null, room.state.items ?? null, delta)
      return
    }
    this.renderer.update(this.cast, null, delta)
  }
}
