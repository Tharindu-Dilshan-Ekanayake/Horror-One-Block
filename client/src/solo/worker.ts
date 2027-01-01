/**
 * Single player's world, in a worker of its own: the same rules the game server runs (sim/session.ts), for
 * one player on this device, with no server and no internet. The page talks to it as to a room (solo/room.ts):
 * the same messages, answered the same way (server/src/rooms/WorldRoom.ts), so prediction, chests, pistons,
 * signs and the rest work alike. Nothing here runs on the page's thread, so the map never costs it a frame.
 *
 * The map is a One Block horror world (sim/oneblock.ts, sim/horror.ts), played for real: hunger, monsters,
 * death. Or the pixel islands (sim/plots.ts), creative and peaceful: with nobody else in it, all six are the
 * player's to build on (ANY_PLOT).
 * What changed is saved by itself (SAVE_GAP_MS), packed here and handed to the page to keep (saves/index.ts).
 */
import { VoxelWorld, chunkOf, packChunkSet } from '../../../server/src/sim/voxel.ts'
import { GameSession } from '../../../server/src/sim/session.ts'
import { generateChunk } from '../../../server/src/sim/worldgen.ts'
import { GEN_ISLES, GEN_VOID } from '../../../server/src/sim/gens.ts'
import { ANY_PLOT, STARTER_HOTBAR, plotSpawn } from '../../../server/src/sim/plots.ts'
import Inventory, { HOTBAR_SIZE, applyInvOp, changesChest, type InvOp } from '../../../server/src/sim/inventory.ts'
import { EYE_HEIGHT } from '../../../server/src/sim/constants.ts'
import { MobType, mobFlags, mobVariant, type SimPlayer } from '../../../server/src/sim/mobs.ts'
import { BOAT_SEAT } from '../../../server/src/sim/boats.ts'
import type { FurnaceSlot } from '../../../server/src/sim/furnace.ts'
import { cleanWaypoints, type Waypoint } from '../../../server/src/sim/waypoints.ts'
import { cleanSkyClock, skyPlain } from '../../../server/src/sim/skyclock.ts'
import { KNOB_DEFAULTS } from '../../../server/src/sim/knobs.ts'
import { packSign } from '../../../server/src/sim/signs.ts'
import type { WorldSave } from '../saves/format'
import { cleanCounts } from '../../../server/src/sim/content/data/videos.ts'
import { SOLO_ID, type SoloEvent, type SoloMob, type SoloRequest } from './protocol'

/** the simulation's step (ms), as the server's */
const TICK_MS = 100
/** something changed: it is saved this long after (more changes meanwhile go with it) */
const SAVE_GAP_MS = 4000
/** a big map takes longer to pack: at least this many times its packing time between saves */
const SAVE_REST = 60
/** the player only walked: their place is saved this often */
const MOVE_SAVE_MS = 30_000
/** the most edited blocks a map keeps (the server's limit for a room) */
const MAX_EDITS = 2_000_000
const SIGN_REACH = 8
/** in bed this long: the night is over (s; as the server's) */
const SLEEP_SECONDS = 2.5
/** a block's "x,y,z", or a cart's container */
const KEY_RE = /^(-?\d+,-?\d+,-?\d+|c[0-9a-z]{1,16})$/

const post = (e: SoloEvent, transfer: Transferable[] = []) => (self as unknown as { postMessage(m: SoloEvent, t: Transferable[]): void }).postMessage(e, transfer)
const send = (type: string, m: unknown) => post({ t: 'msg', type, m })
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 1e7

class SoloWorld {
  private world: VoxelWorld
  private session: GameSession
  private inv = new Inventory()
  private waypoints: Waypoint[]
  private survival: unknown
  /** the player (x, y, z: the eye), as the room's state has them */
  private me: SimPlayer
  private seq = 0
  private invDirty = true
  private openChest: string | null = null
  private seenSent = -1
  /** something worth saving changed at this time (0: nothing) */
  private changedAt = 0
  private movedAt = 0
  private savedAt = 0
  private packMs = 0
  private hadMobs = false
  private hadItems = false
  private hurt = new Map<number, number>()
  private last = 0
  private timer: ReturnType<typeof setInterval> | null = null

  /** in bed: seconds asleep (-1: up) */
  private asleep = -1
  /** the head block of the player's bed (they come back there) */
  private bed: { x: number; y: number; z: number } | null = null
  private bossTimer = 0
  private bossSent = ''
  private readonly gen: number

  constructor(
    private seed: number,
    save: WorldSave | null,
    private horror: boolean
  ) {
    const gen = (this.gen = horror ? GEN_VOID : GEN_ISLES)
    // (made on another kind of land: its builds would hang in the sea, so it starts as new)
    if (save && save.gen !== gen) save = null
    this.world = new VoxelWorld(seed, { generate: generateChunk, maxChunks: 1024, gen: { version: gen } })
    if (save) this.world.loadPackedEdits(save.edits)
    this.world.onEdit = () => this.changed()
    this.session = new GameSession(
      this.world,
      {
        onBlock: (x, y, z, id) => send('block', { x, y, z, id }),
        onHurt: (_id, amount, hx, hz, blocked) => {
          if (!this.horror) return
          // (armour or a shield may have worn)
          this.invDirty = true
          this.changed()
          send('hurt', { amount, x: hx, z: hz, blocked: !!blocked })
        },
        onGrab: (_id, g) => send('grab', g),
        onTrade: (_id, view) => send('trades', view),
        onIsland: (_owner, view, news) => {
          this.changed()
          send('isle', { v: { ...view, me: 0 }, n: news })
        },
        onPickup: (_id, item, count) => {
          this.invDirty = true
          this.changed()
          send('pickup', { item, count })
        },
        onExplosion: (x, y, z, blocks) => {
          const flat: number[] = []
          for (const b of blocks) flat.push(b.x, b.y, b.z)
          send('explosion', { x, y, z, blocks: flat })
        },
        onArrow: (fx, fy, fz, tx, ty, tz, t) => send('arrow', { fx, fy, fz, tx, ty, tz, ...(t !== undefined ? { t } : {}) }),
        onSplash: (fx, fy, fz, tx, ty, tz, t, color) => send('splash', { fx, fy, fz, tx, ty, tz, t, color }),
        onThrow: (fx, fy, fz, tx, ty, tz, t, color) => send('splash', { fx, fy, fz, tx, ty, tz, t, color }),
        onSpell: (k, x, y, z) => send('spell', { k, x, y, z }),
        onRide: (_id, mobId, b) => send('ride', b?.type === MobType.boat ? { mobId, boat: [b.x, b.y, b.z, b.ry] } : { mobId }),
        onShot: (_id, shot) => send('shot', { by: SOLO_ID, ...shot }),
        onGear: view => {
          this.changed()
          send('gear', view)
        },
        onMods: view => {
          this.changed()
          send('mods', view)
        },
        onLucky: (_id, kind, items) => send('lucky', { kind, items }),
        onOpenCart: (_id, key, size) => {
          const view = this.session.openChest(this.me, key)
          this.openChest = view ? key : null
          if (view) send('cart_open', { key, size, slots: view.slots })
        },
        onInstant: (_id, effect, amount) => send('instant', { effect, amount }),
        onEffects: () => {
          this.invDirty = true
          this.changed()
        },
        onFeat: (_id, kind, what) => send('feat', { kind, what }),
        onFurnace: (key, data) => {
          this.changed()
          if (this.horror) post({ t: 'furnace', key, data })
        },
        onChest: () => {
          this.changed()
          // a hopper or a launcher at work in the chest that is open: its new contents
          if (this.openChest && !this.committing) send('chest', { key: this.openChest, slots: this.session.viewChest(this.openChest)?.slots ?? null })
        }
      },
      () => this.inv
    )
    const s = this.session
    if (save) {
      s.time = isNum(save.time) ? save.time : s.time
      if (save.sky) s.sky = cleanSkyClock(save.sky, s.time)
      this.inv.load(save.inventory)
      s.chests.load(save.chests)
      s.furnaces.load(save.furnaces)
      s.signs.load(save.signs)
      if (horror) s.sim.load(save.mobs)
      else s.sim.loadThings(save.mobs)
    }
    s.creative = !horror
    s.isles = !horror
    s.peaceful = !horror
    // (after `isles`: no creatures come onto the islands, they would wander about the builds)
    s.setKnobs(KNOB_DEFAULTS)
    s.resumeBrewing()
    if (horror) {
      s.loadOneBlock(save?.oneblock ?? null)
      s.ensureIsland('')
    } else s.mendShores([...this.world.chunkEdits.keys()].map(chunkOf))
    s.loadCrops(this.world.chunkEdits)
    s.signs.onChange = (key, lines) => {
      post({ t: 'sign', key, text: lines ? packSign(lines) : null })
      this.changed()
    }
    this.inv.infinite = !horror
    if (!horror && this.inv.slots.slice(0, HOTBAR_SIZE).every(i => !i)) STARTER_HOTBAR.forEach((id, i) => (this.inv.slots[i] = { id, count: 64 }))
    this.waypoints = cleanWaypoints(save?.waypoints)
    this.survival = save?.survival ?? null
    const bed = save?.bed
    if (bed && isInt(bed.x) && isInt(bed.y) && isInt(bed.z)) this.bed = { x: bed.x, y: bed.y, z: bed.z }
    const at = save?.pos && isNum(save.pos.x) && isNum(save.pos.y) && isNum(save.pos.z) && save.pos.y > 0 ? save.pos : this.home()
    this.me = { id: SOLO_ID, x: at.x, y: at.y + EYE_HEIGHT, z: at.z, dead: false, ry: 0, key: SOLO_ID, creative: !horror, ...(horror ? {} : { plot: ANY_PLOT }) }
    if (horror) s.playerSpawned(SOLO_ID, at.x, at.z)
    post({ t: 'ready', seed, gen, time: s.time, signs: [...s.signs.signs].map(([k, lines]): [string, string] => [k, packSign(lines)]) })
    if (horror) for (const [key, data] of s.furnaces.furnaces) post({ t: 'furnace', key, data })
    this.run(true)
  }

  /** where the player starts: on their block, or by the dock (feet) */
  private home() {
    return (this.horror && this.session.isleSpot('')) || plotSpawn(0)
  }

  /** a chest click of the player's own is being put back (they get it with their answer) */
  private committing = false

  private changed() {
    if (!this.changedAt) this.changedAt = performance.now()
  }

  /** the clock runs (a hidden page's does not) */
  run(on: boolean) {
    if (on === (this.timer !== null)) return
    if (this.timer) clearInterval(this.timer)
    this.last = performance.now()
    this.timer = on ? setInterval(() => this.tick(), TICK_MS) : null
  }

  private players: SimPlayer[] = []
  private tick() {
    const now = performance.now()
    const dt = Math.min(250, now - this.last) / 1000
    this.last = now
    this.me.held = this.inv.held?.id
    this.players[0] = this.me
    this.session.tick(dt, this.players)
    if (this.horror) this.nightTick(dt)
    this.flushInventory()
    this.mirror()
    const gap = Math.max(SAVE_GAP_MS, this.packMs * SAVE_REST)
    if ((this.changedAt && now - this.changedAt >= gap) || (this.movedAt && now - this.movedAt >= MOVE_SAVE_MS && now - this.savedAt >= MOVE_SAVE_MS)) this.save(0)
  }

  /** asleep long enough: the morning; and the bar of a boss near by */
  private nightTick(dt: number) {
    const s = this.session
    if (this.asleep >= 0 && (this.asleep += dt) >= SLEEP_SECONDS) {
      this.asleep = -1
      s.skipNight()
      send('sky', s.sky)
      send('morning', {})
      this.changed()
    }
    if ((this.bossTimer -= dt) > 0) return
    this.bossTimer = 0.5
    const boss = s.sim.bossNear(this.me.x, this.me.z)
    const key = boss ? `${boss.name} ${Math.round(boss.left * 100)}` : ''
    if (key === this.bossSent) return
    this.bossSent = key
    send('boss', boss)
  }

  /** the clock, and the carts and dropped things there are (none most of the time: nothing is sent for them) */
  private mirror() {
    const sim = this.session.sim
    let mobs: SoloMob[] | undefined
    if (sim.mobs.size || this.hadMobs) {
      mobs = []
      for (const m of sim.mobs.values()) {
        const struck = this.hurt.get(m.id) !== m.hurtAt && m.hurtAt > 0
        this.hurt.set(m.id, m.hurtAt)
        mobs.push({ id: String(m.id), type: m.type, x: m.x, y: m.y, z: m.z, ry: m.ry, health: m.health, fuse: m.fuse, burning: m.burning, flags: mobFlags(m), v: mobVariant(m), rider: m.cart?.rider ?? m.rider ?? m.haunt?.hold?.id ?? '', struck })
      }
      this.hadMobs = mobs.length > 0
      if (!this.hadMobs) this.hurt.clear()
    }
    let items: { id: string; x: number; y: number; z: number; item: string; count: number }[] | undefined
    if (sim.items.size || this.hadItems) {
      items = []
      for (const it of sim.items.values()) items.push({ id: String(it.id), x: it.x, y: it.y, z: it.z, item: it.item, count: it.count })
      this.hadItems = items.length > 0
    }
    post({ t: 'tick', time: this.session.time, ...(mobs ? { mobs } : {}), ...(items ? { items } : {}) })
  }

  private flushInventory() {
    if (!this.invDirty) return
    this.invDirty = false
    const view = this.openChest ? this.session.viewChest(this.openChest) : null
    const chest = this.openChest ? { key: this.openChest, slots: view?.slots ?? null } : undefined
    const withSeen = this.inv.seenVersion !== this.seenSent
    this.seenSent = this.inv.seenVersion
    send('inv_state', { seq: this.seq, inv: this.inv.snapshot(withSeen), chest })
  }

  private ack(seq: unknown) {
    if (isInt(seq) && seq > this.seq) this.seq = seq
    this.invDirty = true
    this.changed()
    this.flushInventory()
  }

  /** the real block again (an action that was refused) */
  private correct(x: number, y: number, z: number) {
    if (isInt(x) && isInt(y) && isInt(z)) send('block', { x, y, z, id: this.world.getBlock(x, y, z) })
  }

  /** the map as it is now, to the page (rid: whoever asked waits for it) */
  save(rid: number) {
    const t0 = performance.now()
    const s = this.session
    const edits = this.world.packAllEdits()
    const save: WorldSave = {
      v: 3,
      seed: this.seed,
      gen: this.gen,
      edits,
      pos: { x: this.me.x, y: this.me.y - EYE_HEIGHT, z: this.me.z },
      spawn: this.home(),
      inventory: this.inv.toJSON(),
      survival: this.survival,
      time: s.time,
      ...(skyPlain(s.sky) ? {} : { sky: s.sky }),
      furnaces: s.furnaces.toJSON(),
      chests: s.chests.toJSON(),
      waypoints: this.waypoints,
      signs: s.signs.toJSON(),
      mobs: this.horror ? s.sim.toJSON() : s.sim.thingsJSON(),
      ...(this.horror ? { oneblock: s.oneBlockJSON(), bed: this.bed } : {})
    }
    // (the buffer may be a view of a bigger one: only a whole one is handed over, else copied)
    const whole = edits.byteOffset === 0 && edits.byteLength === edits.buffer.byteLength
    post({ t: 'save', rid, save }, whole ? [edits.buffer] : [])
    this.changedAt = this.movedAt = 0
    this.savedAt = performance.now()
    this.packMs = this.savedAt - t0
  }

  /** a message of the page's (the ones the islands use: rooms/WorldRoom.ts `messages`) */
  on(type: string, m: Record<string, unknown>) {
    const p = this.me
    const s = this.session
    const inv = this.inv
    const [x, y, z] = [m.x as number, m.y as number, m.z as number]
    const free = () => this.world.editCount < MAX_EDITS || this.world.editAt(x, y, z) !== undefined
    switch (type) {
      case 'move':
        if (!isNum(x) || !isNum(y) || !isNum(z) || !isNum(m.ry)) return
        p.x = x
        p.y = y
        p.z = z
        p.ry = m.ry
        this.movedAt ||= performance.now()
        return
      case 'hello':
        send('welcome', {
          pos: { x: p.x, y: p.y - EYE_HEIGHT, z: p.z },
          spawn: this.home(),
          survival: this.survival,
          persistent: true,
          world: '',
          waypoints: this.waypoints,
          maxOnline: 1,
          ...(this.horror ? { isle: s.islandView(''), bed: this.bed } : {})
        })
        if (this.horror) {
          const isle = s.isleHomeOf('')
          send('blocks', isle ? [{ x: isle.x, y: isle.y, z: isle.z, name: '', id: SOLO_ID }] : [])
        }
        if (!skyPlain(s.sky)) send('sky', s.sky)
        if (s.horror) {
          if (s.begin(p, inv)) this.changed()
          send('gear', s.horror.gear.view())
          send('mods', s.horror.modView)
        }
        this.invDirty = true
        this.flushInventory()
        return
      case 'chunks': {
        if (!Array.isArray(m.c)) return
        const flat = m.c as number[]
        const parts = []
        for (let i = 0; i + 1 < flat.length; i += 2) if (isInt(flat[i]) && isInt(flat[i + 1])) parts.push({ cx: flat[i], cz: flat[i + 1], packed: this.world.packChunkEdits(flat[i], flat[i + 1]) })
        if (parts.length) send('chunk_edits', packChunkSet(parts))
        return
      }
      case 'inv': {
        const op = m.op as (InvOp & { at?: unknown }) | undefined
        if (!op) return
        const view = this.openChest ? s.openChest(p, this.openChest) : null
        if (this.openChest && !view) {
          send('chest', { key: this.openChest, slots: null })
          this.openChest = null
        }
        const applied = applyInvOp(inv, op, {
          tableNear: (op.op === 'craft' || op.op === 'fill') && op.size === 3 ? s.tableNear(p) : false,
          cutterNear: op.op === 'cut' ? s.cutterNear(p) : false,
          altar: op.op === 'enchant' ? s.altarFor(p, op.at) : null,
          anvilNear: op.op === 'anvil' && !!s.stationAt(p, op.at, 'anvil'),
          onAnvil: () => s.useAnvil(op.at),
          grindstoneNear: op.op === 'grind' && !!s.stationAt(p, op.at, 'grindstone'),
          easy: this.horror,
          smithingNear: op.op === 'smith' && !!s.stationAt(p, op.at, 'smithing'),
          onGrind: xp => s.grindXp(op.at, xp),
          spill: stacks => s.spill(p, stacks),
          chest: view?.slots ?? null,
          chestRule: this.openChest ? s.chestRuleAt(this.openChest) : undefined
        })
        if (op.op === 'close') this.openChest = null
        if (applied && view && changesChest(op)) {
          this.committing = true
          s.commitChest(view)
          this.committing = false
        }
        return this.ack(m.seq)
      }
      case 'chest_open': {
        if (typeof m.key !== 'string' || !KEY_RE.test(m.key)) return
        const view = s.openChest(p, m.key)
        this.openChest = view ? m.key : null
        return send('chest', { key: m.key, slots: view?.slots ?? null })
      }
      case 'break':
        if (!free() || s.breakBlock(p, x, y, z, inv) < 0) this.correct(x, y, z)
        return this.ack(m.seq)
      case 'place':
        if (!free() || !s.placeBlock(p, x, y, z, m.id as number, inv)) this.correct(x, y, z)
        return this.ack(m.seq)
      case 'bucket':
        if (!free() || !s.bucket(p, x, y, z, inv)) this.correct(x, y, z)
        return this.ack(m.seq)
      case 'use':
        if (!s.useOn(p, x, y, z, inv)) this.correct(x, y, z)
        return this.ack(m.seq)
      case 'trample':
        return s.trample(p, x, y, z)
      case 'attack':
        if (isInt(m.mobId)) s.attack(p, m.mobId, inv, m.crit === true)
        return this.ack(m.seq)
      case 'use_mob':
        if (isInt(m.mobId)) s.useMob(p, m.mobId, inv)
        return this.ack(m.seq)
      case 'shoot':
        s.shoot(p, Number(m.dx), Number(m.dy), Number(m.dz), Number(m.power), inv)
        return this.ack(m.seq)
      case 'fire':
        if (!s.fire(p, Number(m.dx), Number(m.dy), Number(m.dz), m.aim === true, inv)) return this.ack(m.seq)
        // (as the page already has it: the number alone, not the whole bag with every shot; WorldRoom.ackShot)
        if (isInt(m.seq) && m.seq > this.seq) this.seq = m.seq
        this.changed()
        if (!this.invDirty) send('inv_ok', { seq: this.seq })
        return
      case 'reload':
        s.reload(p, inv)
        return this.ack(m.seq)
      case 'open':
        if (this.world.editCount < MAX_EDITS - 200) s.open(p, inv, m)
        this.invDirty = true
        return this.ack(m.seq)
      case 'bring':
        send('brought', s.bring(p, inv, m.kit, m.lv, m.bag))
        this.invDirty = true
        return this.changed()
      // earned with videos (ui/index.ts gives them while the player lives; one who died since: when they are back)
      case 'videos': {
        const hand = () => {
          if (!s.videos(p, cleanCounts(m.owed))) return void setTimeout(hand, 1000)
          this.invDirty = true
          this.changed()
        }
        return hand()
      }
      case 'throw':
        s.throwPotion(p, Number(m.dx), Number(m.dy), Number(m.dz), inv)
        return this.ack(m.seq)
      case 'guard':
        if (isNum(m.ry)) p.ry = m.ry
        return s.setGuard(p, m.on === true, inv)
      case 'eat':
        s.eat(p, inv)
        return this.ack(m.seq)
      case 'cart': {
        const why = s.placeCart(p, x, y, z, inv)
        if (typeof why === 'string') send('chat', { from: '', name: '', text: why })
        return this.ack(m.seq)
      }
      case 'boat': {
        const b = s.callBoat(p)
        if (b) [p.x, p.y, p.z] = [b.x, b.y + BOAT_SEAT + EYE_HEIGHT, b.z]
        return
      }
      case 'ride': {
        const v = m.push
        p.push = Array.isArray(v) && v.length === 2 && v.every(n => isNum(n) && Math.abs(n) <= 1) ? [v[0] as number, v[1] as number] : undefined
        return
      }
      case 'furnace': {
        const op = m.op === 'click' || m.op === 'right' || m.op === 'insert' || m.op === 'take' ? m.op : null
        const slot: FurnaceSlot | null = m.slot === 'input' || m.slot === 'fuel' || m.slot === 'output' ? m.slot : null
        const index = isInt(m.invIndex) ? m.invIndex : -1
        if (typeof m.key === 'string' && KEY_RE.test(m.key) && op && (op !== 'insert' || (index >= 0 && index < 36))) s.furnace(p, m.key, op, slot, inv, index)
        this.ack(m.seq)
        return send('furnace_reply', { rid: m.rid ?? 0 })
      }
      // a bed: where the player comes back; at night, with no monster near, they sleep till the morning
      // (creative: the day runs on by itself)
      case 'sleep': {
        const check = isInt(x) && isInt(y) && isInt(z) ? s.canSleep(p, x, y, z) : 'far'
        const head = this.horror && check !== 'far' ? s.bedHead(x, y, z) : null
        if (head) {
          this.bed = { x: head[0], y: head[1], z: head[2] }
          this.changed()
        }
        if (this.horror && check === 'ok') this.asleep = 0
        return send('sleep_result', { check })
      }
      // dev builds only (the performance test, looking at a night without waiting for one): left out of the game
      case 'dev':
        if (!import.meta.env.DEV) return
        if (isNum(m.skip)) {
          s.sky.shift += m.skip
          send('sky', s.sky)
        }
        if (isInt(m.mob)) for (let i = 0; i < (isInt(m.n) ? m.n : 1); i++) s.sim.spawnMob(m.mob as Parameters<typeof s.sim.spawnMob>[0], Number(x) + i * 0.7, Number(y), Number(z))
        if (m.balloon === true) s.horror?.gear.sendBalloon(p)
        if (isInt(m.climb)) s.horror?.send(m.climb as Parameters<NonNullable<typeof s.horror>['send']>[0], p)
        if (typeof m.give === 'string') {
          inv.add(m.give, isInt(m.n) ? m.n : 1)
          this.invDirty = true
        }
        return
      case 'wake':
        this.asleep = -1
        return
      case 'mod':
        return s.horror?.vote(SOLO_ID, m.i)
      case 'dead': {
        const dead = m.dead === true
        if (this.horror && dead && !p.dead) {
          s.playerDied(p, inv)
          send('spawn', this.home())
        }
        if (this.horror && !dead && p.dead) {
          const at = this.home()
          s.playerSpawned(SOLO_ID, at.x, at.z)
          if (this.bed) s.playerSpawned(SOLO_ID, this.bed.x + 0.5, this.bed.z + 0.5)
          // (revived where they fell)
          if (typeof m.x === 'number' && typeof m.z === 'number') s.playerSpawned(SOLO_ID, m.x, m.z)
        }
        p.dead = this.horror && dead
        return this.ack(m.seq)
      }
      case 'trade': {
        const view = isInt(m.mobId) && isInt(m.index) ? s.trade(p, m.mobId, m.index, inv) : null
        if (view) send('trades', view)
        return this.ack(m.seq)
      }
      case 'isle_travel':
        if (isInt(m.s) && !s.travelIsland('', m.s)) send('isle_note', { text: 'Your block cannot go to that phase now' })
        return
      case 'isle_repair':
        return void s.repairIsland('')
      case 'isle_recover':
        return s.recoverIsland('')
      case 'sign':
        if (!isInt(x) || !isInt(y) || !isInt(z) || !s.plotLets(p, x, z)) return
        if ((x + 0.5 - p.x) ** 2 + (y + 0.5 - p.y) ** 2 + (z + 0.5 - p.z) ** 2 > SIGN_REACH * SIGN_REACH) return
        return void s.writeSign(x, y, z, m.lines)
      case 'waypoints':
        this.waypoints = cleanWaypoints(m.list)
        return this.changed()
      case 'stats':
        this.survival = { health: m.health, hunger: m.hunger, saturation: m.saturation }
        return
    }
  }
}

let game: SoloWorld | null = null
self.onmessage = (e: MessageEvent<SoloRequest>) => {
  const r = e.data
  if (r.t === 'open') game = new SoloWorld(r.seed, r.save, r.horror)
  else if (r.t === 'msg') game?.on(r.type, (r.m ?? {}) as Record<string, unknown>)
  else if (r.t === 'save') game?.save(r.rid)
  else game?.run(r.on)
}
