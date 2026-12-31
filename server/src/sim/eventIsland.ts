/**
 * The island in the middle of the sea (plots.ts), where everyone can meet, and what the event of the moment
 * puts on it. Now: the New Year. Big glowing "2027" on a dark wall looking both ways, with a banner over it,
 * a round square with a clock-like ring, lit spruces, paper lanterns, benches, and two boards at its sides (one
 * counts down to the New Year). The browser paints the boards (EVENT_BOARDS: client/src/event/art.ts)
 * and, above LOW, lets fireworks off behind the wall (client/src/event/fireworks.ts).
 *
 * Another event: change this file's blocks and those two files' pictures; nothing else knows about it.
 */
import { B } from './content/ids.ts'
import { Fixtures, block, FRONT_E, FRONT_N, FRONT_S, FRONT_W } from './fixtures.ts'
import { LAND_Y } from './plots.ts'

/** the year the island welcomes */
export const EVENT_YEAR = 2027
const Y = LAND_Y

/** the wall with the year on it: its blocks' z, from x -WALL_HALF to WALL_HALF - 1 */
const WALL_Z = -12
const WALL_HALF = 14
const DIGIT_Y = Y + 3
const DIGIT_H = 9
const WALL_TOP = DIGIT_Y + DIGIT_H

/**
 * A board: a panel of blocks w x h, one block thick, its lowest corner block at (x, y, z), along x when its
 * pictures face north / south, along z when they face east / west. faces: [the way a picture faces (0 n, 1 e,
 * 2 s, 3 w), which picture].
 */
export type EventBoard = { x: number; y: number; z: number; w: number; h: number; faces: [number, number][] }
export const EVENT_BOARDS: EventBoard[] = [
  // over the year, both ways
  { x: -12, y: WALL_TOP + 1, z: WALL_Z, w: 24, h: 6, faces: [[2, 0], [0, 0]] },
  // at the sides of the square, looking at it (seen whole from where everyone comes in)
  { x: -17, y: Y + 3, z: -11, w: 12, h: 3, faces: [[1, 1]] },
  { x: 16, y: Y + 3, z: -11, w: 12, h: 3, faces: [[3, 2]] }
]
/** the fireworks go up from behind the wall */
export const FIREWORKS_AT = { x: 0, y: WALL_TOP, z: WALL_Z - 4 }

export const eventProps = new Fixtures()
const put = eventProps.put.bind(eventProps)

// ---- the floor: a round square with a ring of gold round it, the walk from the south, the rest grass
const RING = block('gold_panel')
const TILES = block('marble_tiles')
const DARK = block('polished_basalt')
const WALK = block('travertine')
const GLOW = block('white_glow_lamp')
const SQUARE_R = 8.6
/** the square's middle (z): between the wall and where everyone comes in */
const SQUARE_Z = 1
/** the island's top block at a column of its grass */
export const eventFloor = (x: number, z: number): number => {
  const dx = x + 0.5
  const dz = z + 0.5 - SQUARE_Z
  const d = Math.hypot(dx, dz)
  if (d <= SQUARE_R) {
    if (d > SQUARE_R - 1) return DARK
    if (d > SQUARE_R - 2) return RING
    // twelve marks inside the ring, like a clock's; a light in the middle
    const hour = (Math.atan2(dz, dx) / (Math.PI / 6)) % 1
    if (d > SQUARE_R - 4 && Math.min(Math.abs(hour), 1 - Math.abs(hour)) * d < 0.9) return DARK
    if (d < 1.5) return GLOW
    return TILES
  }
  if (Math.abs(dx) < 2 && z > 0) return WALK
  if (Math.abs(dx) < 2 && z < 0 && z > WALL_Z) return WALK
  return B.grass_block
}

// ---- the wall: dark, a gold line round it, the year on both sides in light
const FONT: Record<string, string[]> = {
  0: ['#####', '#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '#####'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['#####', '....#', '....#', '....#', '#####', '#....', '#....', '#....', '#####'],
  3: ['#####', '....#', '....#', '....#', '#####', '....#', '....#', '....#', '#####'],
  4: ['#...#', '#...#', '#...#', '#...#', '#####', '....#', '....#', '....#', '....#'],
  5: ['#####', '#....', '#....', '#....', '#####', '....#', '....#', '....#', '#####'],
  6: ['#####', '#....', '#....', '#....', '#####', '#...#', '#...#', '#...#', '#####'],
  7: ['#####', '....#', '....#', '...#.', '...#.', '..#..', '..#..', '.#...', '.#...'],
  8: ['#####', '#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#', '#####'],
  9: ['#####', '#...#', '#...#', '#...#', '#####', '....#', '....#', '....#', '#####']
}
const WALL = block('black_concrete')
const GOLD = block('gold_block')
eventProps.fill(-WALL_HALF, Y + 1, WALL_Z, WALL_HALF - 1, WALL_TOP, WALL_Z, WALL)
for (let x = -WALL_HALF; x < WALL_HALF; x++) for (const y of [Y + 1, WALL_TOP]) put(x, y, WALL_Z, GOLD)
for (let y = Y + 1; y <= WALL_TOP; y++) for (const x of [-WALL_HALF, WALL_HALF - 1]) put(x, y, WALL_Z, GOLD)
const LIT = ['yellow_glow_lamp', 'orange_glow_lamp', 'pink_glow_lamp', 'light_blue_glow_lamp'].map(n => block(n))
;[...String(EVENT_YEAR)].forEach((ch, i) =>
  FONT[ch].forEach((row, r) =>
    [...row].forEach((c, k) => {
      if (c !== '#') return
      // (a block between the digits, two in the middle: the same margin at both ends)
      const x = -WALL_HALF + 2 + i * 6 + k + (i > 1 ? 1 : 0)
      const y = DIGIT_Y + DIGIT_H - 1 - r
      // read from the south, and (the other way round) from the north
      put(x, y, WALL_Z + 1, LIT[i])
      put(-1 - x, y, WALL_Z - 1, LIT[i])
    })
  )
)

// ---- the boards: a white panel (the picture's) in a dark frame, posts at both ends
const PANEL = block('white_concrete')
const POST = block('steel_beam')
for (const b of EVENT_BOARDS) {
  const alongX = b.faces[0][0] % 2 === 0
  for (let i = -1; i <= b.w; i++) {
    const [x, z] = alongX ? [b.x + i, b.z] : [b.x, b.z + i]
    const end = i === -1 || i === b.w
    if (!end) for (let h = 0; h < b.h; h++) put(x, b.y + h, z, PANEL)
    put(x, b.y + b.h, z, POST)
    if (end) for (let y = alongX ? b.y : Y + 1; y < b.y + b.h; y++) put(x, y, z, POST)
  }
}

// ---- lit spruces, in pairs either side
const LAMPS = ['red_glow_lamp', 'yellow_glow_lamp', 'light_blue_glow_lamp', 'pink_glow_lamp'].map(n => block(n))
const STAR = block('glimmer_lamp')
for (const [x, z, tall] of [[-16, 8, 7], [15, 8, 7], [-9, 16, 8], [8, 16, 8]]) eventProps.litSpruce(x, Y, z, tall, LAMPS, STAR)

// ---- paper lanterns on posts round the square, a colour each
const FENCE = block('spruce_fence')
const PAPER = ['red', 'orange', 'yellow', 'lime', 'light_blue', 'purple', 'magenta', 'pink'].map(c => block(`${c}_paper_lantern`))
const around: [number, number][] = [[-10, 9], [9, 9], [-5, 12], [4, 12], [-3, 18], [2, 18], [-13, -9], [12, -9]]
around.forEach(([x, z], i) => {
  put(x, Y + 1, z, FENCE)
  put(x, Y + 2, z, FENCE)
  put(x, Y + 3, z, PAPER[i])
})

// ---- benches looking at the wall, and across the square
for (const x of [-6, -5, 4, 5]) put(x, Y + 1, 10, block('bench', FRONT_N))
for (const z of [0, 1]) {
  put(-10, Y + 1, z, block('bench', FRONT_E))
  put(9, Y + 1, z, block('bench', FRONT_W))
}

// ---- banners on the wall's ends (both ways)
for (const [x, colour] of [[-WALL_HALF, 'red'], [WALL_HALF - 1, 'red']] as [number, string][]) {
  put(x, Y + 8, WALL_Z + 1, block(`${colour}_banner`, FRONT_S))
  put(x, Y + 8, WALL_Z - 1, block(`${colour}_banner`, FRONT_N))
}

// ---- hedges and flowers along the wall's foot
for (let x = -WALL_HALF + 1; x < WALL_HALF - 1; x++)
  for (const z of [WALL_Z + 1, WALL_Z - 1]) if (Math.abs(x + 0.5) > 2) put(x, Y + 1, z, block('flowering_hedge'))
