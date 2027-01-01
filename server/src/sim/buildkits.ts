/**
 * The build kits (content/data/gear.ts): what each puts up, block by block, from the cell the player's feet
 * are in and the way they look. The browser draws the same cells as an outline while the kit is held.
 * Nothing that stands is ever replaced: only free cells are filled.
 */
import { B } from './blocks.ts'
import { BLOCK_DATA } from './content/index.ts'
import type { BuildKit } from './content/data/gear.ts'

/** the ways: 0 north (-z), 1 east, 2 south, 3 west (as the facings of the blocks) */
export const DIR_X = [0, 1, 0, -1]
export const DIR_Z = [-1, 0, 1, 0]
/** the way somebody looking along (dx, dz) faces */
export const dirOf = (dx: number, dz: number) => (Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : dz > 0 ? 2 : 0)

/** a door's or a gate's block for a facing (its lower half, shut) */
const facingOf = (name: string, f: number) => BLOCK_DATA.find(b => b?.name === name && (b.shape?.facing ?? -1) === f && !b.shape?.open && !b.shape?.upper)?.id ?? B.oak_planks
const upperOf = (name: string, f: number) => BLOCK_DATA.find(b => b?.name === name && (b.shape?.facing ?? -1) === f && !b.shape?.open && b.shape?.upper)?.id ?? B.air
const named = (name: string) => BLOCK_DATA.find(b => b?.name === name)?.id ?? B.oak_planks

const made = new Map<string, Int32Array>()

/** the kit's cells for a way, one after another: dx, dy, dz from the feet cell, and the block (lowest first) */
export const kitCells = (kit: BuildKit, dir: number): Int32Array => {
  const key = `${kit}:${dir}`
  const had = made.get(key)
  if (had) return had
  const out: number[] = []
  const fx = DIR_X[dir]
  const fz = DIR_Z[dir]
  // f: blocks ahead, r: to the right
  const put = (f: number, r: number, y: number, id: number) => void out.push(fx * f - fz * r, y, fz * f + fx * r, id)
  const fence = named('oak_fence')
  if (kit === 'kit_floor') {
    for (let f = 1; f <= 5; f++) for (let r = -2; r <= 2; r++) put(f, r, -1, B.oak_planks)
  } else if (kit === 'kit_bridge') {
    for (let f = 1; f <= 10; f++) for (let r = -1; r <= 1; r++) put(f, r, -1, B.oak_planks)
  } else if (kit === 'kit_fence') {
    for (let f = -3; f <= 3; f++) for (let r = -3; r <= 3; r++) put(f, r, -1, B.oak_planks)
    for (let f = -3; f <= 3; f++)
      for (let r = -3; r <= 3; r++) if (Math.max(Math.abs(f), Math.abs(r)) === 3) put(f, r, 0, f === 3 && r === 0 ? facingOf('oak_fence_gate', dir) : fence)
    for (const [f, r] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) put(f, r, 0, B.torch)
  } else if (kit === 'kit_shelter') {
    for (let f = -2; f <= 2; f++) for (let r = -2; r <= 2; r++) put(f, r, -1, B.oak_planks)
    for (let y = 0; y < 3; y++)
      for (let f = -2; f <= 2; f++)
        for (let r = -2; r <= 2; r++) {
          const a = Math.abs(f)
          const b = Math.abs(r)
          if (Math.max(a, b) !== 2) continue
          if (f === 2 && r === 0 && y < 2) put(f, r, y, y ? upperOf('oak_door', dir) : facingOf('oak_door', dir))
          else put(f, r, y, a === 2 && b === 2 ? B.oak_log : y === 1 && (r === 0 || f === 0) ? B.glass : B.oak_planks)
        }
    for (let f = -2; f <= 2; f++) for (let r = -2; r <= 2; r++) put(f, r, 3, B.oak_planks)
    put(-1, -1, 0, B.torch)
  } else {
    // a shaft with a ladder up its back wall, a lookout with a fence on top (its middle 4 ahead)
    const c = 4
    for (let f = 1; f <= 5; f++) for (let r = -1; r <= 1; r++) put(f, r, -1, B.cobblestone)
    for (let y = 0; y < 5; y++) for (let f = -1; f <= 1; f++) for (let r = -1; r <= 1; r++) if ((f || r) && !(f === -1 && r === 0 && y < 2)) put(c + f, r, y, B.cobblestone)
    for (let f = -2; f <= 2; f++) for (let r = -2; r <= 2; r++) if (f || r) put(c + f, r, 5, B.oak_planks)
    // (the ladder hangs on the far wall: it faces away from it)
    for (let y = 0; y <= 5; y++) put(c, 0, y, B.ladder_n + dir)
    for (let f = -2; f <= 2; f++) for (let r = -2; r <= 2; r++) if (Math.max(Math.abs(f), Math.abs(r)) === 2) put(c + f, r, 6, fence)
    put(c + 1, 1, 6, B.torch)
  }
  const cells = Int32Array.from(out)
  made.set(key, cells)
  return cells
}
