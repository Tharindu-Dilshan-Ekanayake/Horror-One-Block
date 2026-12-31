/**
 * Things that stand on the islands' world from the start (the docks, the event island): blocks listed once
 * by chunk when the module loads, so generating a chunk only copies its own (worldgen.ts generateIslands).
 * Nobody can change them: they are outside every player's own ground (plots.ts mayBuild).
 */
import { BLOCK_DATA } from './content/index.ts'
import { B } from './content/ids.ts'
import { CHUNK } from './constants.ts'

/**
 * the block of `name` as a player looking along `facing` (0 n, 1 e, 2 s, 3 w) would place it (a thing's
 * front faces back at them); things that look the same every way have one block
 */
export const block = (name: string, facing = 0) => {
  let any = -1
  for (const b of BLOCK_DATA) {
    if (!b || b.name !== name) continue
    // a cube that lies the way the player looks (road markings): n-s, e-w (n e s w for 4)
    if (b.turn) return b.turn.first + (b.turn.count === 2 ? facing & 1 : facing)
    if (any < 0) any = b.id
    const s = b.shape
    if ((s?.facing ?? 0) === facing && !s?.upper && !s?.top && !s?.open && (b.model?.part ?? 0) === 0) return b.id
  }
  if (any < 0) throw new Error(`fixtures: no block ${name}`)
  return any
}
/** a thing whose front faces north / east / south / west */
export const FRONT_E = 3
export const FRONT_S = 0
export const FRONT_W = 1
export const FRONT_N = 2

/** where a chunk's block (x, y, z) is in its data */
export type ChunkIndex = (x: number, y: number, z: number) => number

export class Fixtures {
  /** x, y, z, id each, by chunk ("cx,cz") */
  private byChunk = new Map<string, number[]>()

  put(x: number, y: number, z: number, id: number) {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`
    let list = this.byChunk.get(key)
    if (!list) this.byChunk.set(key, (list = []))
    list.push(x, y, z, id)
  }

  /** a box of one block (both corners in it) */
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number) {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.put(x, y, z, id)
  }

  /** a spruce standing on the block at height y: `tall` layers of leaves, lights in it (`lamps`: their blocks in turn), a star on top */
  litSpruce(x: number, y: number, z: number, tall: number, lamps: number[], star: number) {
    for (let h = 1; h < tall; h++) this.put(x, y + h, z, B.spruce_log)
    let n = 0
    for (let h = 2; h <= tall; h++) {
      // wide and narrow layers in turn, narrower towards the top
      const r = Math.max(h === tall ? 0 : 1, Math.round(((tall - h) / tall) * 2.6) + ((tall - h) % 2 ? 0 : 0))
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          const d = Math.abs(dx) + Math.abs(dz)
          if ((!dx && !dz && h < tall) || d > r + (r > 1 ? 1 : 0)) continue
          // a light at the tips of every other layer
          const tip = d === r + (r > 1 ? 1 : 0) && (h & 1) === 0 && (dx === 0 || dz === 0 || Math.abs(dx) !== Math.abs(dz))
          this.put(x + dx, y + h, z + dz, tip ? lamps[n++ % lamps.length] : B.spruce_leaves)
        }
    }
    this.put(x, y + tall + 1, z, star)
  }

  /** put the blocks of chunk (cx, cz) into `out` */
  copy(cx: number, cz: number, out: Uint16Array, index: ChunkIndex) {
    const list = this.byChunk.get(`${cx},${cz}`)
    if (!list) return
    for (let k = 0; k < list.length; k += 4) out[index(list[k] - cx * CHUNK, list[k + 1], list[k + 2] - cz * CHUNK)] = list[k + 3]
  }
}
