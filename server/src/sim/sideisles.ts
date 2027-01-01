/**
 * The islands that hang in the dark round the players' blocks in the One Block horror world (worldgen
 * GEN_VOID): a meadow with animals, lone trees with a chest, a trader's stall, a graveyard, a fort of
 * cinder with lava running off it and a temple of the Drift. They are made with the land (the same from the
 * same seed on the server and in every browser), so nothing of them is saved or sent until somebody
 * changes it. Each is a slab with a ragged underside and what stands on it.
 *
 * The nearest are a bridge of about 20 blocks away, the fort and the temple about 50: what is on them is
 * worth the way (CHESTS), and what waits on them at night is not friendly (sim/horror.ts).
 */
import { B, BLOCK_DEFS } from './blocks.ts'
import { CHUNK, HEIGHT } from './constants.ts'
import { hash3 as hashOf } from './random.ts'

/** 0..1 from a place */
const hash3 = (s: number, x: number, z: number, salt: number) => hashOf(s, x, z, salt) / 4294967296
/** (coloured blocks and shapes are not all in B) */
const id = (name: string): number => BLOCK_DEFS.find(d => d?.name === name)?.id ?? B.stone
const RED_WOOL = id('red_wool')
const FENCE = id('oak_fence')
const MOSSY_WALL = id('mossy_cobblestone_wall')
const BRICK_WALL = id('stone_brick_wall')

export type SideKind = 'meadow' | 'grove' | 'stall' | 'graves' | 'fort' | 'temple'
export type SideIsle = {
  kind: SideKind
  /** its middle, and the level of its ground (feet stand on y + 1) */
  x: number
  y: number
  z: number
  /** how far its edge is from the middle */
  r: number
}

/** the ground level of the players' own blocks (worldgen VOID_ISLE_Y) */
const LEVEL = 63

/** where each island is before the seed moves it a little: kind, x, z, level, size */
const PLAN: [SideKind, number, number, number, number][] = [
  ['meadow', 27, 9, 0, 8],
  ['grove', -8, 24, 1, 3],
  ['grove', -23, -10, 3, 3],
  ['grove', 13, -22, -2, 3],
  ['stall', -27, 17, 0, 4],
  ['graves', 6, 42, -1, 7],
  ['fort', 47, -34, 4, 9],
  ['temple', -47, -34, 7, 8]
]

const cache = new Map<number, SideIsle[]>()
/** the side islands of a world */
export const sideIsles = (seed: number): SideIsle[] => {
  const had = cache.get(seed)
  if (had) return had
  const s = Math.floor(seed * 0x7fffffff) | 0
  const list = PLAN.map(([kind, x, z, dy, r], i): SideIsle => {
    const jx = Math.floor(hash3(s, i, 1, 911) * 5) - 2
    const jz = Math.floor(hash3(s, i, 2, 911) * 5) - 2
    return { kind, x: x + jx, y: LEVEL + dy, z: z + jz, r }
  })
  // (a page or a server holds a few worlds at a time)
  if (cache.size > 8) cache.clear()
  cache.set(seed, list)
  return list
}

/** the side island of a kind (the first of it) */
export const sideIsle = (seed: number, kind: SideKind) => sideIsles(seed).find(i => i.kind === kind)!

type Put = (x: number, y: number, z: number, id: number) => void

/** a slab: `top` on `mid` on `low`, its edge uneven, thinner towards it, hanging tips under the middle */
const slab = (i: SideIsle, s: number, put: Put, top: number, mid: number, low: number) => {
  for (let dx = -i.r; dx <= i.r; dx++)
    for (let dz = -i.r; dz <= i.r; dz++) {
      const n = hash3(s, i.x + dx, i.z + dz, 37)
      const d = Math.hypot(dx, dz) + n * 0.9
      if (d > i.r + 0.3) continue
      const deep = Math.max(1, Math.round((1 - d / (i.r + 0.3)) * i.r * 0.75 + n * 1.6))
      put(i.x + dx, i.y, i.z + dz, top)
      for (let k = 1; k <= deep; k++) put(i.x + dx, i.y - k, i.z + dz, k <= 2 ? mid : low)
    }
}

const tree = (x: number, y: number, z: number, h: number, put: Put, log: number = B.oak_log, leaf: number = B.oak_leaves) => {
  for (let dy = h - 2; dy <= h + 1; dy++) {
    const r = dy <= h - 1 ? 2 : 1
    for (let dx = -r; dx <= r; dx++)
      for (let dz = -r; dz <= r; dz++) {
        if (r === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue
        put(x + dx, y + dy, z + dz, leaf)
      }
  }
  for (let k = 0; k < h; k++) put(x, y + k, z, log)
}

/** a tree nothing grows on any more: a crooked trunk and a few bare arms */
const deadTree = (x: number, y: number, z: number, h: number, put: Put) => {
  for (let k = 0; k < h; k++) put(x, y + k, z, B.stripped_spruce_log)
  put(x + 1, y + h - 1, z, B.stripped_spruce_wood)
  put(x + 2, y + h, z, B.stripped_spruce_wood)
  put(x - 1, y + h - 2, z, B.stripped_spruce_wood)
  put(x, y + h - 1, z - 1, B.stripped_spruce_wood)
  put(x, y + h, z - 2, B.stripped_spruce_wood)
}

/** what an island's chests hold: [dx, dy, dz, loot table] from its middle */
export const CHESTS: Record<SideKind, [number, number, number, string][]> = {
  meadow: [[-5, 1, 3, 'horror/meadow']],
  grove: [[1, 1, 1, 'horror/grove']],
  stall: [],
  graves: [[0, 1, -5, 'horror/graves'], [4, 1, 4, 'horror/graves']],
  fort: [[0, 2, 0, 'horror/fort'], [6, 1, -4, 'horror/fort']],
  temple: [[0, 3, 0, 'horror/temple']]
}

/** all of an island's blocks */
const build = (i: SideIsle, seed: number, put: Put) => {
  const s = Math.floor(seed * 0x7fffffff) | 0
  const { x, y, z } = i
  switch (i.kind) {
    case 'meadow': {
      slab(i, s, put, B.grass_block, B.dirt, B.stone)
      tree(x + 4, y + 1, z - 4, 5, put)
      // a small pond to fill a bucket at, held in by its own ground
      for (const [dx, dz] of [[-2, -4], [-1, -4], [-2, -3], [-1, -3]]) {
        put(x + dx, y, z + dz, B.water)
        put(x + dx, y - 1, z + dz, B.dirt)
      }
      for (const [dx, dz, plant] of [[2, 3, B.rose], [3, 1, B.daisy], [-4, 0, B.buttercup], [0, 5, B.short_grass], [5, 2, B.short_grass], [-3, 5, B.short_grass], [1, -1, B.short_grass], [-6, -1, B.short_grass]] as const) put(x + dx, y + 1, z + dz, plant)
      put(x - 1, y + 1, z + 5, B.hay_bale)
      put(x + 1, y + 1, z + 6, B.hay_bale)
      break
    }
    case 'grove':
      slab(i, s, put, B.grass_block, B.dirt, B.stone)
      tree(x - 1, y + 1, z - 1, 4, put)
      break
    case 'stall': {
      slab(i, s, put, B.cobblestone, B.stone, B.stone)
      // four posts, a red and white striped awning, a counter with a lantern
      for (const dx of [-2, 2]) for (const dz of [-1, 2]) for (let k = 1; k <= 3; k++) put(x + dx, y + k, z + dz, FENCE)
      for (let dx = -3; dx <= 3; dx++) for (let dz = -2; dz <= 3; dz++) put(x + dx, y + 4, z + dz, dx & 1 ? B.white_wool : RED_WOOL)
      for (let dx = -1; dx <= 1; dx++) put(x + dx, y + 1, z - 1, B.barrel)
      put(x + 1, y + 2, z - 1, B.lantern)
      break
    }
    case 'graves': {
      slab(i, s, put, B.mud, B.dirt, B.stone)
      for (let gx = -4; gx <= 4; gx += 2)
        for (let gz = -3; gz <= 3; gz += 3) {
          if (hash3(s, gx, gz, 53) < 0.28) continue
          put(x + gx, y + 1, z + gz, hash3(s, gx, gz, 54) < 0.5 ? MOSSY_WALL : BRICK_WALL)
          put(x + gx, y, z + gz + 1, B.packed_mud)
        }
      deadTree(x - 5, y + 1, z + 1, 5, put)
      // a small crypt over the first chest
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -6; dz <= -4; dz++) {
          put(x + dx, y, z + dz, B.mossy_stone_bricks)
          put(x + dx, y + 3, z + dz, B.cracked_stone_bricks)
          if (dx !== 0 || dz === -6) for (let k = 1; k <= 2; k++) put(x + dx, y + k, z + dz, B.mossy_stone_bricks)
        }
      put(x + 4, y, z + 4, B.stone_bricks)
      break
    }
    case 'fort': {
      slab(i, s, put, B.cinderstone, B.cinderstone, B.cinderstone)
      // a keep with a tower at each corner, open to the front (+z)
      for (let dx = -4; dx <= 4; dx++)
        for (let dz = -4; dz <= 4; dz++) {
          const edge = Math.abs(dx) === 4 || Math.abs(dz) === 4
          const corner = Math.abs(dx) === 4 && Math.abs(dz) === 4
          put(x + dx, y, z + dz, B.cinder_bricks)
          if (corner) for (let k = 1; k <= 7; k++) put(x + dx, y + k, z + dz, B.cinder_bricks)
          else if (edge && !(dz === 4 && Math.abs(dx) <= 1)) for (let k = 1; k <= ((dx + dz) & 1 ? 4 : 3); k++) put(x + dx, y + k, z + dz, B.cinder_bricks)
        }
      put(x, y + 1, z, B.obsidian)
      // lava over the back edge: it falls into the dark (still, as made: nothing sets it running)
      for (const dx of [-6, 6]) {
        put(x + dx, y, z, B.lava)
        for (let k = 1; k <= 12; k++) put(x + Math.sign(dx) * i.r + Math.sign(dx), y - k, z, B.lava)
      }
      put(x + 6, y, z - 4, B.cinder_bricks)
      break
    }
    case 'temple': {
      slab(i, s, put, B.driftstone, B.driftstone, B.obsidian)
      for (let r = 4; r >= 2; r -= 2) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) put(x + dx, y + (r === 4 ? 1 : 2), z + dz, B.driftstone_bricks)
      for (const dx of [-4, 4]) for (const dz of [-4, 4]) for (let k = 2; k <= 6; k++) put(x + dx, y + k, z + dz, k === 6 ? B.obsidian : B.driftstone_bricks)
      for (let dx = -4; dx <= 4; dx++) for (const dz of [-4, 4]) if ((dx & 1) === 0) put(x + dx, y + 7, z + dz, B.driftstone_bricks)
      break
    }
  }
  for (const [dx, dy, dz] of CHESTS[i.kind]) put(x + dx, y + dy, z + dz, B.chest_n)
}
/** every side island's blocks that are in chunk (cx, cz), into `out` (index = y << 8 | z << 4 | x) */
export const generateSideIsles = (seed: number, cx: number, cz: number, out: Uint16Array) => {
  const ox = cx * CHUNK
  const oz = cz * CHUNK
  for (const i of sideIsles(seed)) {
    const far = i.r + 3
    if (i.x + far < ox || i.x - far >= ox + CHUNK || i.z + far < oz || i.z - far >= oz + CHUNK) continue
    build(i, seed, (x, y, z, block) => {
      const lx = x - ox
      const lz = z - oz
      if (lx < 0 || lx >= CHUNK || lz < 0 || lz >= CHUNK || y < 0 || y >= HEIGHT) return
      out[(y << 8) | (lz << 4) | lx] = block
    })
  }
}

/** the loot table of the chest a side island was made with at (x, y, z) (null: none there) */
export const sideLootAt = (seed: number, x: number, y: number, z: number): string | null => {
  for (const i of sideIsles(seed)) {
    if (Math.abs(x - i.x) > i.r || Math.abs(z - i.z) > i.r) continue
    for (const [dx, dy, dz, table] of CHESTS[i.kind]) if (i.x + dx === x && i.y + dy === y && i.z + dz === z) return table
  }
  return null
}
