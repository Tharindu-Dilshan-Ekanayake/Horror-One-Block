/**
 * The lobby of the One Block horror (worldgen GEN_LOBBY): a small plaza at dusk hanging in the dark, with
 * four PLAY pads under stone arches, the stalls (client/src/horror/shops.ts), a shooting range that looks out
 * over the dark (client/src/horror/range.ts), and trees round it. Made with
 * the land, the same everywhere; nobody builds in it. Here are its blocks, where everything in it is, and the
 * rules of its pads (LobbyPads: the server's lobby room runs them, and a browser with no server its own).
 */
import { B, BLOCK_DEFS } from './blocks.ts'
import { CHUNK, HEIGHT } from './constants.ts'
import { WOODS } from './content/index.ts'
import { hash3 as hashOf } from './random.ts'
import { buildTree } from './trees.ts'

/** the floor's level (feet stand on FLOOR + 1) */
const FLOOR = 63
export const LOBBY_FEET = FLOOR + 1
export const LOBBY_SPAWN = { x: 0.5, y: LOBBY_FEET, z: 15.5 }
/** how many are in one lobby at most (plots.ts HORROR_SEATS) */
export const LOBBY_SEATS = 16
/** nobody walks further out than this from the middle (a fall lands back at the spawn) */
const EDGE = 37

/** the pads: the middle of each (5 x 5 blocks), and its colour (block colour names; css) */
export const PADS = [
  { x: -15, z: -17, ring: 'red', tile: 'red', css: '#e5484d' },
  { x: -5, z: -17, ring: 'orange', tile: 'yellow', css: '#ffb02e' },
  { x: 5, z: -17, ring: 'purple', tile: 'magenta', css: '#b05cff' },
  { x: 15, z: -17, ring: 'green', tile: 'lime', css: '#4cc26a' }
] as const
const PAD_R = 3
/** the board at the back of a pad: its lowest west corner on the wall facing south, in blocks */
export const PAD_BOARD = { dx: -2, y: FLOOR + 3, z: -21, w: 5, h: 3 }

export type StallId = 'shop' | 'worlds' | 'lucky' | 'kits'
/** the stalls: the middle of the counter, the way it looks (1 east, -1 west), its sign */
export const STALLS: { id: StallId; x: number; z: number; to: 1 | -1; name: string; roof: string; css: string }[] = [
  { id: 'shop', x: -20, z: -5, to: 1, name: 'SHOP', roof: 'green', css: '#7a3327' },
  { id: 'worlds', x: -20, z: 6, to: 1, name: 'MY WORLDS', roof: 'purple', css: '#4a3566' },
  { id: 'lucky', x: 20, z: -5, to: -1, name: 'LUCKY BLOCKS', roof: 'orange', css: '#a85a1c' },
  { id: 'kits', x: 20, z: 6, to: -1, name: 'KIT SHOP', roof: 'blue', css: '#2d5c8a' }
]
/** in front of a stall one is served: this far out from its middle, this wide */
const SERVE = 4
/** the day's gift */
export const FREE = { x: 0, z: -9 }
/**
 * The shooting range, south of where one comes in: a booth, one shoots from it to the south (+z), out over the
 * edge. Where one stands in it, and its rows of targets: what one is worth, where the row is, its rail's height
 */
export const RANGE = { x: 0, z: 25, half: 4, deep: 1.6, fence: 27 }
export const RANGE_ROWS = [
  { worth: 50, z: 40.5, y: LOBBY_FEET + 0.6 },
  { worth: 100, z: 49.5, y: LOBBY_FEET + 3.4 },
  { worth: 200, z: 61.5, y: LOBBY_FEET + 7 }
] as const

/** which pad (x, z) is on (-1: none) */
export const padAt = (x: number, y: number, z: number) => {
  if (y < LOBBY_FEET - 0.5 || y > LOBBY_FEET + 3) return -1
  for (let k = 0; k < PADS.length; k++) if (Math.abs(x - PADS[k].x - 0.5) < PAD_R && Math.abs(z - PADS[k].z - 0.5) < PAD_R) return k
  return -1
}
/** what is served where one stands ('' : nothing) */
export const serviceAt = (x: number, z: number): StallId | 'free' | 'range' | '' => {
  if (Math.abs(x - RANGE.x - 0.5) < RANGE.half + 0.4 && Math.abs(z - RANGE.z - 0.5) < RANGE.deep) return 'range'
  for (const s of STALLS) if (Math.abs(x - s.x - 0.5 - s.to * SERVE) < 1.6 && Math.abs(z - s.z - 0.5) < 2) return s.id
  return Math.abs(x - FREE.x - 0.5) < 2.4 && Math.abs(z - FREE.z - 0.5) < 2.4 ? 'free' : ''
}

// ------------------------------------------------------------ its blocks

const id = (name: string): number => BLOCK_DEFS.find(d => d?.name === name)?.id ?? B.stone
const rand = (x: number, z: number, salt: number) => hashOf(7, x, z, salt) / 4294967296
/** patches a few blocks wide, 0..1 */
const patch = (x: number, z: number, size: number, salt: number) => {
  const gx = Math.floor(x / size)
  const gz = Math.floor(z / size)
  const fx = x / size - gx
  const fz = z / size - gz
  const a = rand(gx, gz, salt) + (rand(gx + 1, gz, salt) - rand(gx, gz, salt)) * fx
  const b = rand(gx, gz + 1, salt) + (rand(gx + 1, gz + 1, salt) - rand(gx, gz + 1, salt)) * fx
  return a + (b - a) * fz
}

type Put = (x: number, y: number, z: number, block: number) => void

const build = (put: Put) => {
  const Y = FLOOR
  const PLANKS = B.spruce_planks
  const LOG = id('stripped_spruce_log')
  const MOSSY = B.mossy_stone_bricks
  const BRICK = B.stone_bricks
  const CRACKED = B.cracked_stone_bricks
  const BROWN = id('brown_stone_bricks')
  const GRAY = id('gray_stone_bricks')
  const SNOW = B.snow_block
  const wallOf = (x: number, y: number, z: number) => (rand(x * 7 + y, z * 5 - y, 3) < 0.34 ? MOSSY : rand(x + y * 3, z, 4) < 0.18 ? CRACKED : BRICK)
  const wall = (x: number, z: number, h: number) => {
    for (let k = 1; k <= h; k++) put(x, Y + k, z, wallOf(x, k, z))
  }

  // ---- the ground: a slab in the dark, the plaza on it
  for (let x = -EDGE; x <= EDGE; x++)
    for (let z = -EDGE; z <= EDGE; z++) {
      const n = rand(x, z, 1)
      const d = Math.hypot(x, z) + n * 1.4 + patch(x, z, 5, 11) * 3
      if (d > EDGE) continue
      const deep = Math.max(2, Math.round((1 - d / EDGE) * 13 + n * 2))
      const plaza = Math.abs(x) <= 26 && z >= -22 && z <= 20
      const snow = patch(x, z, 6, 21) > (plaza ? 0.62 : 0.3)
      let top: number = snow ? SNOW : B.snowy_grass
      if (plaza) {
        const timber = z === 10 || z === 11 || Math.abs(x) === 13
        const old = rand(x, z, 5)
        top = timber ? PLANKS : snow ? SNOW : z > 11 ? BROWN : old < 0.1 ? MOSSY : old < 0.18 ? CRACKED : GRAY
      }
      put(x, Y, z, top)
      for (let k = 1; k <= deep; k++) put(x, Y - k, z, k <= 2 && !plaza ? B.dirt : B.stone)
    }
  // glowing tiles where the timbers cross and round the spawn: the plaza's light is in its floor (posts with
  // lanterns stood before the pads and their boards: the user, 2026-12-31)
  const violet = id('purple_glow_lamp')
  const gold = id('yellow_glow_lamp')
  for (const [x, z, lamp] of [[-13, 10, violet], [13, 10, violet], [-4, 11, violet], [4, 11, violet], [-3, 14, gold], [3, 14, gold], [-13, -1, gold], [13, -1, gold], [-9, 17, violet], [9, 17, violet], [-10, -11, gold], [10, -11, gold], [-24, 13, gold], [24, 13, gold]]) put(x, Y, z, lamp)
  // the round rug
  for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) if (Math.hypot(x, z) < 5.4) put(x, Y, z + 2, Math.hypot(x, z) > 4.2 ? id('green_wool') : id('red_wool'))

  // ---- low old walls round the plaza, with gaps
  const low = (x: number, z: number) => {
    const h = rand(Math.floor(x / 3), Math.floor(z / 3), 9)
    if (h < 0.22) return
    wall(x, z, h > 0.68 ? 2 : 1)
  }
  for (let x = -26; x <= 26; x++) if (Math.abs(x) > 5) low(x, 20)
  for (let z = -13; z <= 20; z++) {
    low(-26, z)
    low(26, z)
  }

  // ---- the pads: a bay of old stone each, open to the front
  for (const p of PADS) {
    const ring = id(`${p.ring}_concrete`)
    const tile = id(`${p.tile}_concrete`)
    const wool = id(`${p.ring}_wool`)
    const glow = id(`${p.ring}_glow_lamp`)
    for (let dx = -PAD_R; dx <= PAD_R; dx++)
      for (let dz = -PAD_R; dz <= PAD_R; dz++) {
        const edge = Math.abs(dx) === PAD_R || Math.abs(dz) === PAD_R
        put(p.x + dx, Y, p.z + dz, edge ? ring : (dx + dz) & 1 ? id('black_concrete') : tile)
      }
    for (const sx of [-4, 4]) {
      for (let z = p.z - 4; z <= p.z + 4; z++) {
        const post = Math.abs(z - p.z) === 4
        for (const x of [p.x + sx, p.x + sx + Math.sign(sx)]) wall(x, z, post ? 7 : 2)
      }
      put(p.x + sx, Y + 8, p.z + 4, glow)
      put(p.x + sx, Y + 8, p.z - 4, glow)
    }
    for (let dx = -3; dx <= 3; dx++) {
      wall(p.x + dx, p.z - 4, 1)
      for (const z of [p.z + 4, p.z - 4]) {
        // (an arch: its corners a block lower)
        put(p.x + dx, Y + 7, z, wallOf(p.x + dx, 7, z))
        if (Math.abs(dx) === 3) put(p.x + dx, Y + 6, z, wallOf(p.x + dx, 6, z))
        if (Math.abs(dx) <= 1) put(p.x + dx, Y + 8, z, wool)
        if (dx === 0) put(p.x, Y + 9, z, wool)
      }
      // the black board's back
      if (Math.abs(dx) <= 2) for (let k = 0; k < PAD_BOARD.h; k++) put(p.x + dx, PAD_BOARD.y + k, p.z - 4, id('black_concrete'))
    }
    put(p.x - 3, Y + 2, p.z - 4, violet)
    put(p.x + 3, Y + 2, p.z - 4, violet)
  }

  // ---- the stalls
  for (const s of STALLS) {
    // (u: out of the stall to where one is served; v: along its counter)
    const at = (u: number, y: number, v: number, block: number) => put(s.x + u * s.to, Y + y, s.z + v, block)
    const roof = id(`${s.roof}_wool`)
    for (let u = -2; u <= 2; u++) for (let v = -3; v <= 3; v++) at(u, 0, v, PLANKS)
    for (const v of [-3, 3]) for (const u of [-2, 2]) for (let k = 1; k <= 3; k++) at(u, k, v, LOG)
    for (let v = -2; v <= 2; v++) {
      for (let k = 1; k <= 3; k++) at(-2, k, v, k === 1 ? id('stripped_spruce_wood') : PLANKS)
      at(2, 1, v, id('barrel'))
    }
    for (let v = -3; v <= 3; v++) {
      const stripe = v & 1 ? B.white_wool : roof
      for (let u = -2; u <= 3; u++) at(u, 4, v, stripe)
      if (Math.abs(v) <= 2) for (let u = -1; u <= 1; u++) at(u, 5, v, stripe)
      // (the sign's back)
      if (Math.abs(v) <= 2) at(2, 5, v, PLANKS)
    }
    at(0, 3, -2, id('yellow_paper_lantern'))
    at(0, 3, 2, id('yellow_paper_lantern'))
    for (let u = SERVE - 1; u <= SERVE; u++) for (let v = -1; v <= 1; v++) at(u, 0, v, id('light_blue_glow_lamp'))
    // what it sells, on and behind the counter
    if (s.id === 'lucky') for (const v of [-2, 0, 2]) at(-1, 1, v, B.lucky_block)
    if (s.id === 'lucky') at(2, 2, -2, B.lucky_block)
    if (s.id === 'shop') for (const v of [-2, 2]) at(-1, 1, v, B.hay_bale)
    if (s.id === 'worlds') for (const v of [-2, 2]) for (let k = 1; k <= 2; k++) at(-1, k, v, B.bookshelf)
    if (s.id === 'kits') for (const v of [-2, 2]) at(-1, 1, v, v < 0 ? B.crafting_table : id('barrel'))
  }

  // ---- the gift's pedestal
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) put(FREE.x + dx, Y + 1, FREE.z + dz, dx || dz ? id('spruce_slab') : gold)

  // ---- the shooting range: a booth open to the front and the back, a fence to shoot over
  {
    const F = RANGE.fence
    const black = id('black_concrete')
    for (let x = -6; x <= 6; x++) {
      for (let z = 21; z <= F + 1; z++) {
        put(x, Y, z, z >= 24 && z < F && Math.abs(x) <= 4 ? ((x + z) & 1 ? black : id('orange_concrete')) : PLANKS)
        for (let k = 1; k <= 4; k++) put(x, Y - k, z, B.stone)
      }
      put(x, Y + 1, F, id('spruce_fence'))
      for (let z = 23; z <= F + 1; z++) put(x, Y + 5, z, x & 1 ? B.white_wool : id('red_wool'))
      // (the sign's back)
      if (Math.abs(x) <= 4) put(x, Y + 6, 23, PLANKS)
    }
    for (const x of [-6, 6]) {
      for (const z of [23, F]) for (let k = 1; k <= 4; k++) put(x, Y + k, z, LOG)
      for (let z = 24; z < F; z++) put(x, Y + 1, z, id('barrel'))
      put(x, Y + 2, 25, id('yellow_paper_lantern'))
    }
    // what one shoots over stays bare
    for (let x = -8; x <= 8; x++) for (let z = F + 2; z <= EDGE; z++) for (let k = 1; k <= 3; k++) put(x, Y + k, z, B.air)
  }

  // ---- a well
  for (let dx = -2; dx <= 2; dx++)
    for (let dz = -2; dz <= 2; dz++) {
      const x = -9 + dx
      const z = 15 + dz
      const edge = Math.abs(dx) === 2 || Math.abs(dz) === 2
      const corner = Math.abs(dx) === 2 && Math.abs(dz) === 2
      if (corner) continue
      put(x, Y, z, edge ? PLANKS : B.water)
      if (!edge) put(x, Y - 1, z, B.stone)
      if (edge) put(x, Y + 1, z, id('stripped_spruce_wood'))
      put(x, Y + 5, z, id('green_wool'))
      if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) put(x, Y + 6, z, id('green_wool'))
    }
  for (const dx of [-2, 2]) for (let k = 2; k <= 4; k++) put(-9 + dx, Y + k, 15, LOG)
  put(-9, Y + 4, 15, B.lantern)

  // ---- trees round it, a few on the plaza
  const spruce = WOODS.find(w => w.id === 'spruce')!
  const oak = WOODS.find(w => w.id === 'oak')!
  const set = (x: number, y: number, z: number, block: number) => put(x, y, z, block)
  const tree = (x: number, z: number, tall: number, wood = spruce) => {
    put(x, Y, z, B.dirt)
    buildTree(wood, x, Y + 1, z, tall, x * 31 + z, set)
  }
  tree(-17, 14, 6, oak)
  tree(17, 15, 6, oak)
  for (let k = 0; k < 30; k++) {
    const turn = (k / 30) * Math.PI * 2
    const r = 29.5 + rand(k, 1, 31) * 4
    const x = Math.round(Math.cos(turn) * r)
    const z = Math.round(Math.sin(turn) * r)
    if ((Math.abs(x) <= 27 && z > -24 && z < 21) || (Math.abs(x) <= 12 && z > 0) || Math.hypot(x, z) > EDGE - 4) continue
    tree(x, z, 7 + Math.floor(rand(k, 2, 31) * 6))
  }
}

/** all of it once, by chunk (the plaza is a few dozen chunks: made in one go in the terrain worker) */
let made: Map<number, Uint16Array> | null = null
const keyOf = (cx: number, cz: number) => (cx + 64) * 128 + cz + 64
const SPAN = Math.ceil((EDGE + 6) / CHUNK)

/** the lobby's blocks in chunk (cx, cz), into `out` (index = y << 8 | z << 4 | x), which is empty */
export const generateLobby = (cx: number, cz: number, out: Uint16Array) => {
  if (Math.abs(cx) > SPAN || Math.abs(cz) > SPAN) return
  if (!made) {
    const all = (made = new Map())
    build((x, y, z, block) => {
      if (y < 0 || y >= HEIGHT) return
      const k = keyOf(x >> 4, z >> 4)
      let c = all.get(k)
      if (!c) all.set(k, (c = new Uint16Array(CHUNK * CHUNK * HEIGHT)))
      c[(y << 8) | ((z & 15) << 4) | (x & 15)] = block
    })
  }
  const c = made.get(keyOf(cx, cz))
  if (c) out.set(c)
}

// ------------------------------------------------------------ the rules of the pads

export const PARTY_MOST = 16
/** seconds a party waits for the seats still free, and until it leaves once they are taken */
const WAIT_S = 30
const LEAVE_S = 3

export type Pad = {
  /** who stands on it, whoever hosts first */
  who: string[]
  /** how many it is for (0: nobody has said yet) */
  size: number
  /** seconds until it leaves (0: not yet) */
  left: number
}
export type Launch = { pad: number; who: string[] }

/** who is on which pad, and when each leaves */
export class LobbyPads {
  readonly pads: Pad[] = PADS.map(() => ({ who: [], size: 0, left: 0 }))
  /** those a pad took along: not on another one until they have stepped off */
  private gone = new Set<string>()

  /** `who` stands on pad k now (-1: on none); called again and again while they do */
  place(who: string, k: number) {
    for (let i = 0; i < this.pads.length; i++) if (i !== k) this.off(i, who)
    if (k < 0) {
      this.gone.delete(who)
      return
    }
    const p = this.pads[k]
    if (this.gone.has(who) || p.who.includes(who) || p.who.length >= (p.size || PARTY_MOST)) return
    p.who.push(who)
    if (p.size && p.who.length >= p.size) p.left = LEAVE_S
  }
  private off(k: number, who: string) {
    const p = this.pads[k]
    const at = p.who.indexOf(who)
    if (at < 0) return
    const full = p.who.length === p.size
    p.who.splice(at, 1)
    if (!p.who.length) p.size = p.left = 0
    else if (full) p.left = WAIT_S
  }
  /** they left the lobby */
  drop(who: string) {
    this.place(who, -1)
  }

  /** the host says for how many it is; false: not theirs to say */
  host(who: string, size: number) {
    const p = this.pads.find(q => q.who[0] === who)
    if (!p || p.size || !(size >= 1 && size <= PARTY_MOST)) return false
    p.size = Math.floor(size)
    p.who.length = Math.min(p.who.length, p.size)
    p.left = p.who.length >= p.size ? LEAVE_S : WAIT_S
    return true
  }

  /** time passes; `go` is called for each pad that leaves */
  tick(dt: number, go: (l: Launch) => void) {
    for (let k = 0; k < this.pads.length; k++) {
      const p = this.pads[k]
      if (!p.size) continue
      p.left -= dt
      if (p.left > 0) continue
      const who = p.who
      for (const w of who) this.gone.add(w)
      p.who = []
      p.size = p.left = 0
      go({ pad: k, who })
    }
  }
}
