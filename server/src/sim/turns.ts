/**
 * Land and what is built on it, turned about the middle: an island's gate faces the event island from each
 * of the six places (plots.ts PLOT_TURN), and what its player built turns with it (rooms/islands.ts), so a
 * house by the gate is by the gate in every room. In storage an island always has its gate on the south.
 *
 * A quarter turn is clockwise seen from above (n -> e -> s -> w), as sim/shapes.ts turns its boxes. The
 * block that looks like another one turned is found once by comparing what the content data says of them,
 * so a new block needs nothing here (scripts/islestest.ts checks every one of them). A thing that has only
 * one way to stand (a crafting table) stays as it is. For the server only: the table takes a moment to make.
 */
import { CHUNK } from './constants.ts'
import { BLOCK_DATA, BLOCK_LIMIT } from './content/index.ts'
import { turnFaces } from './content/data/city.ts'
import type { BlockData } from './content/types.ts'
import { turnColumn } from './plots.ts'
import { RAIL_ENDS, RAIL_RISE } from './rails.ts'

/** the rail shape a quarter turn on */
const RAIL_TURNED = RAIL_ENDS.map(([a, b], s) => {
  const on = (d: number) => (d < 0 ? d : (d + 1) & 3)
  return RAIL_ENDS.findIndex(([c, d], t) => ((c === on(a) && d === on(b)) || (c === on(b) && d === on(a))) && RAIL_RISE[t] === on(RAIL_RISE[s]))
})

/** which way a block's shape points, `q` quarter turns on (up, down and a funnel's downward spout stay) */
const facingOn = (b: BlockData, q: number) => {
  const f = b.shape?.facing
  return f === undefined || f > 3 || (b.shape!.kind === 'funnel' && b.shape!.top) ? f : (f + q) & 3
}
/**
 * what tells the blocks of one name apart, `q` (0 or 1) quarter turns on. faces: 0 as turned, 1 the four sides
 * only (a double chest's lid has a picture per way), 2 none (pictures that do not turn with their block)
 */
const looks = (b: BlockData, q: number, faces: number) => {
  const s = b.shape
  const f = turnFaces(b.faces, q)
  return JSON.stringify([
    s?.kind, facingOn(b, q), s?.top, s?.upper, s?.open, s?.kind === 'rail' && q ? RAIL_TURNED[s.level!] : s?.level,
    b.attach === undefined ? -1 : (b.attach + q) & 3, b.model?.part, b.light, b.boxes, b.boxTiles, b.render, b.cross?.texture,
    faces === 0 ? f : faces === 1 ? [f[0], f[1], f[4], f[5]] : 0
  ])
}

/** each block's id a quarter turn on */
const NEXT = new Uint16Array(BLOCK_LIMIT)
for (let i = 0; i < BLOCK_LIMIT; i++) NEXT[i] = i
{
  const families = new Map<string, BlockData[]>()
  for (const b of BLOCK_DATA) {
    if (!b) continue
    const l = families.get(b.name)
    if (l) l.push(b)
    else families.set(b.name, [b])
  }
  for (const family of families.values()) {
    if (family.length < 2) continue
    // looks -> the blocks that look so, in id order (a machine and the same one triggered look alike: they
    // keep their order); the roughest look only where a finer one finds nothing
    const by = [0, 1, 2].map(faces => {
      const m = new Map<string, number[]>()
      for (const b of family) {
        const k = looks(b, 0, faces)
        const l = m.get(k)
        if (l) l.push(b.id)
        else m.set(k, [b.id])
      }
      return m
    })
    for (const b of family) {
      if (b.turn) {
        NEXT[b.id] = b.turn.first + ((b.id - b.turn.first + 1) % b.turn.count)
        continue
      }
      for (let faces = 0; faces < 3; faces++) {
        const to = by[faces].get(looks(b, 1, faces))
        if (!to) continue
        NEXT[b.id] = to[by[faces].get(looks(b, 0, faces))!.indexOf(b.id)] ?? b.id
        break
      }
    }
  }
}

/** block `id`, `turns` quarter turns on */
export const turnBlock = (id: number, turns: number) => {
  for (let k = turns & 3; k > 0; k--) id = NEXT[id]
  return id
}
/** a chunk's edits (the packed format of voxel.ts packChunkEdits), each in its new column and turned */
export const turnEdits = (packed: Uint8Array, turns: number): Uint8Array => {
  if (!(turns & 3)) return packed
  // (a turned block's id may take a byte more or less)
  const out: number[] = []
  for (let o = 0; o + 2 < packed.length; ) {
    const hi = packed[o + 1]
    const wide = (hi & 0x80) !== 0
    if (wide && o + 3 >= packed.length) break
    const id = turnBlock(packed[o + 2] | (wide ? packed[o + 3] << 8 : 0), turns)
    const [x, z] = turnColumn(packed[o] & 15, packed[o] >> 4, CHUNK, turns)
    out.push((z << 4) | x)
    if (id > 255) out.push(hi | 0x80, id & 255, id >> 8)
    else out.push(hi & 0x7f, id)
    o += wide ? 4 : 3
  }
  return Uint8Array.from(out)
}
