/**
 * The players' islands in a room (sim/plots.ts): who has which of the six places, and each island's own
 * save. An island belongs to its player, not to the room: it is loaded into a free place when they join
 * and saved on its own, so it is there again in whichever room they join next, and on every device signed
 * in to their account (a guest's goes by their browser's guest secret).
 *
 * In storage an island is a world record of its own (`isle-<player key>`: never listed, never joined),
 * with everything as if its cell began at (0, 0) and its gate was on the south: between the six places it
 * moves by whole chunks and turns with the gate (sim/turns.ts). It has its own lease, so only one room ever writes it. The newest join wins: a room of this server saves
 * and lets go at once, another server's gets a few seconds to, then loses it.
 *
 * A player's bag goes with the island (a player record under the world id `isles`).
 */
import { hostname } from 'node:os'
import { CHUNK } from '../sim/constants.ts'
import type { GameSession } from '../sim/session.ts'
import type { SavedMob } from '../sim/mobs.ts'
import type { FurnaceData } from '../sim/furnace.ts'
import { chunkKey, chunkOf, editKey, parseEditKey, type VoxelWorld } from '../sim/voxel.ts'
import { CELL, CELL_CHUNKS, NO_PLOT, PLOTS, PLOT_TURN, cellAt, cellChunk, turnColumn, turnPoint } from '../sim/plots.ts'
import { turnBlock, turnEdits } from '../sim/turns.ts'
import type { Ahead } from '../sim/ahead.ts'
import { GEN_ISLES } from '../sim/gens.ts'
import type { ChestRecord, ChunkEdits, PlayerRecord, Store } from '../persist/index.ts'

const HOST = hostname()
const LEASE_MS = 60_000
/** another server still has the island: asked again this often, this many times (it saves as its player leaves), then taken */
const CLAIM_TRIES = 6
const CLAIM_WAIT_MS = 500
/** a save that failed as the player left is tried again this often, this many times */
const SAVE_TRIES = 4
const SAVE_WAIT_MS = 1500
/** the "world" the players' own records (their bags) are kept under */
export const HOME = 'isles'
/** the record of a player's island */
const islandId = (key: string) => `isle-${key}`

/**
 * a block built when the browser had the island at place `from`, where the same is at place `to` (the gate the
 * same way from it, sim/plots.ts); null: it was not on that island
 */
export const atPlace = (a: Ahead, from: number, to: number): Ahead | null => {
  if (cellAt(a.x, a.z) !== from) return null
  const turns = (PLOT_TURN[to] - PLOT_TURN[from]) & 3
  const [ox, oz] = cellChunk(from)
  const [tx, tz] = cellChunk(to)
  const [x, z] = turnColumn(a.x - ox * CHUNK, a.z - oz * CHUNK, CELL, turns)
  return { x: x + tx * CHUNK, y: a.y, z: z + tz * CHUNK, id: turnBlock(a.id, turns), up: a.up }
}

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

/** one of the six places, taken */
type Berth = {
  slot: number
  /** the session on it (a new one takes over when the same player joins again) */
  session: string
  /** the player's progress key; null: a guest for one visit, nothing is kept */
  key: string | null
  /** this room holds the island's lease and may save it */
  ours: boolean
  /** the island is in the world (not while it loads) */
  ready: boolean
  /** something was built or changed since the last save */
  dirty: boolean
  /** the island has a record in storage already */
  stored: boolean
  /** boats and carts on it at the last save (the last one gone is a change too) */
  things: number
  /** its chunks changed since the last save (keys in the room's world) */
  chunks: Set<number>
  /** the save going on, if any (one at a time: the next waits for it) */
  saving: Promise<boolean>
}

export type IslandsHost = {
  world: VoxelWorld
  session: GameSession
  /** everything on an island changed at once: the browsers ask for its chunks again */
  onPlot(slot: number): void
  /** a furnace or a sign that came with an island (the room state shows them) */
  onFurnace(key: string, data: FurnaceData): void
  onSign(key: string, lines: string[]): void
  /** the player is joining another room of this server: keep their bag now */
  onKeep(sessionId: string): Promise<void>
  /** the player joined somewhere else: this session is over (its island is saved already) */
  onTaken(sessionId: string): void
}

/** what came of opening an island: 'ok' (or a new one), 'guest' (nothing is kept), 'unsaved' (storage failed: it is not saved) */
export type Opened = { slot: number; how: 'ok' | 'guest' | 'unsaved' }

/** the islands rooms of this process have open, by record id */
const openHere = new Map<string, Islands>()
/** one opening / closing of an island at a time in this process, by record id */
const queues = new Map<string, Promise<unknown>>()
const inTurn = <T>(id: string, fn: () => Promise<T>): Promise<T> => {
  const run = (queues.get(id) ?? Promise.resolve()).then(fn, fn)
  const done = run.catch(() => undefined).then(() => {
    if (queues.get(id) === done) queues.delete(id)
  })
  queues.set(id, done)
  return run
}

export class Islands {
  private berths: (Berth | null)[] = PLOTS.map(() => null)
  private owner: string

  constructor(
    private host: IslandsHost,
    private store: Store | null,
    roomId: string
  ) {
    // (not the room's own lease name: storage finds a room's world by that)
    this.owner = `${HOST}|${process.pid}|i-${roomId}`
  }

  /** the island a session plays on (NO_PLOT: none) */
  slotOf(session: string) {
    return this.berths.find(b => b?.session === session)?.slot ?? NO_PLOT
  }

  /** the same player's new session takes over an island that is open here already */
  handOver(from: string, to: string) {
    const b = this.berths.find(o => o?.session === from)
    if (b) b.session = to
    return b?.slot ?? NO_PLOT
  }

  /** a block changed in chunk `key` */
  edited(key: number) {
    const [cx, cz] = chunkOf(key)
    const b = this.berths[cellAt(cx * CHUNK, cz * CHUNK)]
    if (!b) return
    b.chunks.add(key)
    b.dirty = true
  }

  /** a chest, a furnace or a sign changed ("x,y,z"; a cart's chest "c...": looked for) */
  touched(key: string) {
    const b = this.berths[this.slotOfKey(key)]
    if (b) b.dirty = true
  }

  private slotOfKey(key: string) {
    if (key[0] === 'c') {
      const cart = this.host.session.cartByKey(key)
      return cart ? cellAt(Math.floor(cart.x), Math.floor(cart.z)) : NO_PLOT
    }
    const [x, , z] = parseEditKey(key)
    return cellAt(x, z)
  }

  /**
   * A player joins: a free place becomes theirs and their island is put on it. `guests`: keys their
   * progress may still be under (a guest who signed in): the first of them with an island gives it to an
   * account that has none. `want`: the place their browser has them on already (their last one), theirs if it is free.
   */
  async open(session: string, key: string | null, guests: string[] = [], want = NO_PLOT): Promise<Opened | null> {
    // (still in here from before, the page just loaded anew: their place is freed first, to be theirs again)
    const old = key && this.berths.find(b => b?.key === key)
    if (old) await inTurn(islandId(old.key!), async () => void (this.berths[old.slot] === old && (await this.letGo(islandId(old.key!)))))
    const slot = this.berths[want] === null ? want : this.berths.findIndex(b => !b)
    if (slot < 0) return null
    const b: Berth = { slot, session, key, ours: false, ready: false, dirty: false, stored: false, things: 0, chunks: new Set(), saving: Promise.resolve(true) }
    this.berths[slot] = b
    const store = this.store
    if (!key || !store) {
      b.ready = true
      return { slot, how: key ? 'unsaved' : 'guest' }
    }
    const id = islandId(key)
    try {
      await inTurn(id, async () => {
        // open in a room of this server: it saves and lets go now
        await openHere.get(id)?.letGo(id)
        await this.claim(store, id)
        openHere.set(id, this)
        b.ours = true
        let from = id
        b.stored = !!(await store.loadWorld(id))
        if (!b.stored)
          for (const g of guests)
            if (await store.loadWorld(islandId(g))) {
              from = islandId(g)
              break
            }
        const rec = await store.loadWorld(from)
        if (rec) {
          const [chunks, chests] = await Promise.all([store.loadChunks(from), store.loadChests(from)])
          this.put(slot, { chunks, chests, furnaces: rec.furnaces, signs: rec.signs ?? [], mobs: rec.mobs ?? [] })
          // a guest's island: written under the account in full
          if (from !== id) {
            for (const c of chunks) b.chunks.add(this.chunkAt(slot, c.cx, c.cz))
            for (const c of chests) this.host.session.chests.dirty.add(this.moved(c.key, slot, 1))
          }
          // (kept another while: storage lets go of the islands of guests who stay away, mongoStore.ts)
          b.dirty = true
        }
        b.things = this.things(slot).length
      })
      b.ready = true
      return { slot, how: 'ok' }
    } catch (e) {
      // never saved over what is in storage: this visit's island is only for now
      console.warn(`[isles] could not open ${id}:`, (e as Error).message)
      if (b.ours) await this.release(b)
      this.clear(slot)
      b.dirty = false
      b.chunks.clear()
      b.ready = true
      return { slot, how: 'unsaved' }
    }
  }

  private async claim(store: Store, id: string) {
    for (let i = 0; ; i++) {
      if (await store.tryClaim(id, this.owner, LEASE_MS)) return
      const holder = await store.leaseHolder(id)
      // (a room of this process that is gone, or another server that had its time)
      if (holder && (i >= CLAIM_TRIES || holder.startsWith(`${HOST}|${process.pid}|`))) {
        if (await store.takeOver(id, holder, this.owner, LEASE_MS)) return
      }
      if (i > CLAIM_TRIES + 2) throw new Error('its lease is taken')
      await wait(CLAIM_WAIT_MS)
    }
  }

  private async release(b: Berth) {
    if (!b.key || !b.ours) return
    const id = islandId(b.key)
    b.ours = false
    if (openHere.get(id) === this) openHere.delete(id)
    await this.store?.release(id, this.owner).catch(() => undefined) // (else the lease runs out)
  }

  /** the player joined another room of this server: their island is saved and leaves this one, and so do they */
  private async letGo(id: string) {
    const b = this.berths.find(o => o?.key && islandId(o.key) === id)
    if (!b) return
    await this.host.onKeep(b.session)
    await this.keep(b)
    await this.release(b)
    this.free(b)
    this.host.onTaken(b.session)
  }

  /** a player left: their island is saved, and its place is free again */
  async close(session: string) {
    const b = this.berths.find(o => o?.session === session)
    if (!b) return
    if (b.key && b.ours)
      await inTurn(islandId(b.key), async () => {
        // (taken over by a new session, or let go of, while it waited its turn)
        if (b.session !== session || this.berths[b.slot] !== b) return
        await this.keep(b)
        await this.release(b)
      })
    if (b.session === session) this.free(b)
  }

  private free(b: Berth) {
    if (this.berths[b.slot] !== b) return
    this.berths[b.slot] = null
    this.clear(b.slot)
  }

  /** save before letting go, a few times if storage does not answer */
  private async keep(b: Berth) {
    for (let i = 0; i < SAVE_TRIES; i++) {
      if (await this.save(b)) return
      await wait(SAVE_WAIT_MS)
    }
    console.error(`[isles] ${b.key}: the last changes could not be saved`)
  }

  /** autosave: every island with changes (all: a room closing) */
  async saveAll() {
    for (const b of [...this.berths]) if (b) await this.save(b)
  }

  /** the room closes: everything saved and let go */
  async closeAll() {
    for (const b of [...this.berths]) if (b) await this.close(b.session)
  }

  /** the leases go on while the islands are open; one lost (taken by another server) ends that session */
  async renew() {
    for (const b of [...this.berths]) {
      if (!b?.key || !b.ours || !b.ready) continue
      try {
        if (!(await this.store!.renew(islandId(b.key), this.owner, LEASE_MS)) && b.ours) this.lost(b)
      } catch (e) {
        console.warn('[isles] lease renew failed:', (e as Error).message)
      }
    }
  }

  private lost(b: Berth) {
    console.warn(`[isles] ${b.key} is open on another server now`)
    b.ours = false
    if (openHere.get(islandId(b.key!)) === this) openHere.delete(islandId(b.key!))
    this.host.onTaken(b.session)
  }

  /** write what changed on an island, after the save going on; false: storage failed (tried again later) */
  private save(b: Berth): Promise<boolean> {
    b.saving = b.saving.then(() => this.write(b))
    return b.saving
  }

  private async write(b: Berth): Promise<boolean> {
    const store = this.store
    if (!store || !b.key || !b.ours || !b.ready) return true
    const { world, session } = this.host
    const things = this.things(b.slot)
    if (!b.dirty && !things.length && !b.things) return true
    const id = islandId(b.key)
    const [ox, oz] = cellChunk(b.slot)
    // (back to a gate on the south)
    const back = 4 - PLOT_TURN[b.slot]
    b.dirty = false
    const keys = [...b.chunks]
    b.chunks.clear()
    const chests: ChestRecord[] = []
    const chestKeys: string[] = []
    for (const key of [...session.chests.dirty]) {
      const slot = this.slotOfKey(key)
      // (a cart's chest that is gone: no telling whose; every island forgets it, few have it)
      if (slot !== b.slot && !(slot === NO_PLOT && key[0] === 'c')) continue
      const slots = session.chests.get(key)
      chests.push({ key: this.moved(key, b.slot, -1), slots: slots && slots.some(Boolean) ? slots : null })
      chestKeys.push(key)
      if (slot === b.slot) session.chests.dirty.delete(key)
    }
    const now = Date.now()
    try {
      let ok = await store.saveWorld(id, this.owner, {
        seed: 0,
        gen: GEN_ISLES,
        time: 0,
        furnaces: session.furnaces.toJSON().filter(([k]) => this.slotOfKey(k) === b.slot).map(([k, d]) => [this.moved(k, b.slot, -1), d]),
        signs: session.signs.toJSON().filter(([k]) => this.slotOfKey(k) === b.slot).map(([k, l]) => [this.moved(k, b.slot, -1), l]),
        mobs: things.map(m => this.turnedThing(m, m.x - ox * CHUNK, m.z - oz * CHUNK, back)),
        updatedAt: now,
        version: 2,
        creator: b.key,
        private: true,
        mode: 'plots'
      })
      if (ok && keys.length)
        ok = await store.saveChunks(
          id,
          this.owner,
          keys.map(key => {
            const [cx, cz] = chunkOf(key)
            const [tx, tz] = turnColumn(cx - ox, cz - oz, CELL_CHUNKS, back)
            return { cx: tx, cz: tz, packed: turnEdits(world.packChunkEdits(cx, cz), back) }
          })
        )
      if (ok && chests.length) ok = await store.saveChests(id, this.owner, chests)
      if (!ok) this.lost(b)
      else {
        b.stored = true
        b.things = things.length
      }
      return true
    } catch (e) {
      b.dirty = true
      for (const k of keys) b.chunks.add(k)
      for (const k of chestKeys) session.chests.dirty.add(k)
      console.warn(`[isles] ${id} not saved, tried again later:`, (e as Error).message)
      return false
    }
  }

  // ------------------------------------------------------------ the player's own record (their bag)

  async loadHome(key: string): Promise<PlayerRecord | null> {
    return (await this.store?.loadPlayer(HOME, key)) ?? null
  }
  async saveHome(session: string, rec: PlayerRecord) {
    const b = this.berths.find(o => o?.session === session)
    if (b?.key && b.ours) await this.store?.savePlayer(HOME, b.key, rec)
  }

  // ------------------------------------------------------------ in and out of the world

  /** a saved key ("x,y,z") at place `slot` (way 1), or back as saved (way -1); a cart's key stays */
  private moved(key: string, slot: number, way: 1 | -1) {
    if (key[0] === 'c') return key
    const [ox, oz] = cellChunk(slot)
    const [x, y, z] = parseEditKey(key)
    if (way < 0) {
      const [tx, tz] = turnColumn(x - ox * CHUNK, z - oz * CHUNK, CELL, 4 - PLOT_TURN[slot])
      return editKey(tx, y, tz)
    }
    const [tx, tz] = turnColumn(x, z, CELL, PLOT_TURN[slot])
    return editKey(tx + ox * CHUNK, y, tz + oz * CHUNK)
  }
  /** a saved chunk's place at `slot` */
  private chunkAt(slot: number, cx: number, cz: number) {
    const [ox, oz] = cellChunk(slot)
    const [tx, tz] = turnColumn(cx, cz, CELL_CHUNKS, PLOT_TURN[slot])
    return chunkKey(tx + ox, tz + oz)
  }
  /** a boat or cart at (x, z) of its cell, turned with the island (its heading: a quarter turn clockwise is a quarter less) */
  private turnedThing(m: SavedMob, x: number, z: number, turns: number): SavedMob {
    const [tx, tz] = turnPoint(x, z, CELL, turns)
    return { ...m, x: tx, z: tz, ry: (m.ry ?? 0) - ((turns & 3) * Math.PI) / 2 }
  }

  /** the boats and carts on an island (and in the water of its cell) */
  private things(slot: number): SavedMob[] {
    return this.host.session.sim.thingsJSON().filter(m => cellAt(Math.floor(m.x), Math.floor(m.z)) === slot)
  }

  private put(slot: number, d: { chunks: ChunkEdits[]; chests: ChestRecord[]; furnaces: [string, FurnaceData][]; signs: [string, string[]][]; mobs: SavedMob[] }) {
    const { world, session } = this.host
    const [ox, oz] = cellChunk(slot)
    const turns = PLOT_TURN[slot]
    const woken: [number, Map<number, number>][] = []
    const came: number[] = []
    for (const c of d.chunks) {
      if (!(c.cx >= 0 && c.cx < CELL_CHUNKS && c.cz >= 0 && c.cz < CELL_CHUNKS)) continue
      const key = this.chunkAt(slot, c.cx, c.cz)
      const [cx, cz] = chunkOf(key)
      world.setChunkEdits(cx, cz, turnEdits(c.packed, turns))
      came.push(key)
    }
    session.mendShores(came.map(chunkOf))
    for (const key of came) {
      const edits = world.chunkEdits.get(key)
      if (edits) woken.push([key, edits])
    }
    session.wakeEdits(woken)
    for (const c of d.chests) session.chests.put(this.moved(c.key, slot, 1), c.slots)
    session.resumeBrewing()
    const furnaces = d.furnaces.map(([k, f]): [string, FurnaceData] => [this.moved(k, slot, 1), f])
    session.furnaces.add(furnaces)
    for (const [k] of furnaces) {
      const f = session.furnaces.get(k)
      if (f) this.host.onFurnace(k, f)
    }
    for (const k of session.signs.add(d.signs.map(([k, l]) => [this.moved(k, slot, 1), l]))) this.host.onSign(k, session.signs.get(k)!)
    session.sim.loadThings(
      d.mobs.map(m => {
        const t = this.turnedThing(m, m.x, m.z, turns)
        return { ...t, x: t.x + ox * CHUNK, z: t.z + oz * CHUNK }
      })
    )
    this.host.onPlot(slot)
  }

  /** back to the bare island every place begins with */
  private clear(slot: number) {
    const { world, session } = this.host
    session.forgetPlot((x, z) => cellAt(x, z) === slot)
    const [ox, oz] = cellChunk(slot)
    let had = false
    for (let cz = oz; cz < oz + CELL_CHUNKS; cz++)
      for (let cx = ox; cx < ox + CELL_CHUNKS; cx++) {
        if (!world.chunkEdits.has(chunkKey(cx, cz))) continue
        had = true
        world.dropChunkEdits(cx, cz)
        world.removeChunk(cx, cz)
      }
    if (had) this.host.onPlot(slot)
  }
}
