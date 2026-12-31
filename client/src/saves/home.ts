/**
 * The player's own island as this device last saw it, to stand on the moment the game opens (the user,
 * 2026-12-28: straight onto one's own island, not the one in the middle until a server is found; a server that
 * slept takes up to half a minute to start). The server's copy is the real one: once the room is in, its builds
 * take the place of these (the same ones, so nothing is seen to change; voxel goRemote). What is built before
 * that is kept here too (`ahead`) and sent as the room lets the player in (sim/ahead.ts).
 *
 * One record in IndexedDB, written a little after the island changed and as the page goes away; no storage: a
 * bare island until the room is in. At most ~2 MB (16 chunks full of blocks).
 */
import type VoxelTerrain from '../voxel'
import type { InvSnapshot } from '../inventory'
import { CHUNK } from '../../../server/src/sim/constants.ts'
import { chunkKey } from '../../../server/src/sim/voxel.ts'
import { CELL_CHUNKS, NO_PLOT, PLOTS, cellAt, cellChunk } from '../../../server/src/sim/plots.ts'
import type { Ahead } from '../../../server/src/sim/ahead.ts'

/** (opened and read by index.html, beside the download of this code) */
const STORE = 'home'
const KEY = 'island'
/** storage that does not answer is not waited for (ms): the game opens on a bare island */
const READ_MS = 400
/** the record is written at most this often (ms) while the player builds; with no room yet (nobody else has it) */
const WRITE_MS = 8000
const WRITE_ALONE_MS = 1500
/** as a write is due, a chunk that changed goes into the record every this many frames (a full one packs in about a millisecond) */
const EVERY_FRAMES = 20

/**
 * the island as it was: at place `slot`, whose it is (an account's id, '' a guest, null: never in a room yet), its
 * builds by chunk (counted from the cell's corner), the player's bag, and what was built and not sent yet
 */
export type HomeRecord = { v: 1; who: string | null; slot: number; chunks: { cx: number; cz: number; packed: Uint8Array }[]; bag: InvSnapshot | null; ahead: Ahead[] }

const kept = (window as unknown as { __home?: Promise<{ db?: IDBDatabase; last?: unknown }> }).__home ?? Promise.resolve({ db: undefined, last: undefined })
/** the storage, once it is open: a page going away has no time to wait for it */
let ready: IDBDatabase | undefined
void kept.then(k => (ready = k.db))
const isRecord = (r: unknown): r is HomeRecord => {
  const h = r as HomeRecord | undefined
  return !!h && h.v === 1 && Number.isInteger(h.slot) && h.slot >= 0 && h.slot < PLOTS.length && Array.isArray(h.chunks) && h.chunks.every(c => c.packed instanceof Uint8Array) && Array.isArray(h.ahead)
}
const first = Promise.race([kept.then(k => (isRecord(k.last) ? k.last : null)), new Promise<null>(r => setTimeout(() => r(null), READ_MS))])

export default class Home {
  constructor(private terrain: VoxelTerrain) {
    document.addEventListener('visibilitychange', () => document.hidden && this.keep())
    window.addEventListener('pagehide', () => this.keep())
  }

  /** the island as this device last saw it (null: never, or no storage) */
  last: HomeRecord | null = null
  /** once: what was read from storage is in `last` */
  readonly ready = first.then(r => {
    this.last ??= r
  })
  /** the player's bag, for the record (ui/index.ts) */
  bag: (() => InvSnapshot) | null = null

  /** the place the island is watched at (NO_PLOT: not watched) */
  private slot = NO_PLOT
  /** its chunks (key) to look through again */
  private stale = new Set<number>()
  /** another place than the record was made at: nothing is written until each chunk's builds are in */
  private partial = false
  private unwritten = false
  private wroteAt = 0
  private frame = 0

  /**
   * The island is at `slot` from now on (NO_PLOT: it is gone), `who`'s. In a room (joined): its builds take the
   * record's place as they come in
   */
  watch(slot: number, who: string | null, joined = false) {
    this.slot = slot
    this.stale.clear()
    this.unwritten = false
    if (slot < 0) return
    const r = this.last
    if (r && r.slot === slot && (r.who === who || r.who === null)) r.who = who
    else {
      this.last = { v: 1, who, slot, chunks: [], bag: null, ahead: [] }
      this.partial = joined
    }
    if (joined) this.eachChunk((_cx, _cz, key) => this.stale.add(key))
  }

  /** a block changed at column (x, z), or its chunk came anew */
  touched(x: number, z: number) {
    if (this.slot >= 0 && cellAt(x, z) === this.slot) this.stale.add(chunkKey(Math.floor(x / CHUNK), Math.floor(z / CHUNK)))
  }

  /** each frame: what changed goes into the record and to storage, once in a while */
  update(now: number) {
    if (this.slot < 0 || ++this.frame < EVERY_FRAMES) return
    this.frame = 0
    if (now - this.wroteAt < (this.last?.ahead.length ? WRITE_ALONE_MS : WRITE_MS) || (this.stale.size && this.takeOne())) return
    this.write()
  }

  /** everything not kept yet, now (the page is going away, or the island) */
  keep() {
    if (this.slot < 0 || !this.terrain.active) return
    while (this.stale.size && this.takeOne());
    this.write()
  }

  /** what was built ahead is with the room now: never sent again */
  sent() {
    if (!this.last?.ahead.length) return
    this.last.ahead = []
    this.unwritten = true
    this.write()
  }

  /** the island's chunks: from the cell's corner, and the key */
  private eachChunk(f: (cx: number, cz: number, key: number) => void) {
    const [ox, oz] = cellChunk(this.slot)
    for (let cz = 0; cz < CELL_CHUNKS; cz++) for (let cx = 0; cx < CELL_CHUNKS; cx++) f(cx, cz, chunkKey(ox + cx, oz + cz))
  }

  /** one chunk that changed into the record; false: none whose builds are here */
  private takeOne() {
    const r = this.last
    let done = false
    this.eachChunk((cx, cz, key) => {
      if (done || !r || !this.stale.has(key)) return
      const [ox, oz] = cellChunk(this.slot)
      if (!this.terrain.holds(ox + cx, oz + cz)) return
      done = this.stale.delete(key)
      const packed = this.terrain.world.packChunkEdits(ox + cx, oz + cz)
      const i = r.chunks.findIndex(c => c.cx === cx && c.cz === cz)
      if (i >= 0) r.chunks.splice(i, 1)
      if (packed.length) r.chunks.push({ cx, cz, packed })
      this.unwritten = true
    })
    if (this.partial && !this.stale.size) this.partial = false
    return done
  }

  private write() {
    const r = this.last
    if (!r || !this.unwritten || this.partial) return
    this.unwritten = false
    this.wroteAt = performance.now()
    if (this.bag) r.bag = this.bag()
    try {
      const t = ready?.transaction(STORE, 'readwrite')
      t?.objectStore(STORE).put(r, KEY)
      // (told at once that this is all: a page going away is not there any more to let it go by itself)
      t?.commit?.()
    } catch (e) {
      // (storage full or blocked: the next visit opens on what was kept before)
      console.warn('[home] island not kept on this device', e)
    }
  }
}
