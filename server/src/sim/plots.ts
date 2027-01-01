/**
 * Build Your Pixel Island: the game's one mode. A room seats ROOM_SEATS players, and each has an island of
 * their own (a "plot") in one sea: they come in on it, only they change it, and it is saved with the player,
 * not with the room (rooms/islands.ts), so it is there again in whichever room they join next. Between the
 * six lies a small island everyone meets on, where the event of the moment is (sim/eventIsland.ts).
 *
 *        z = -96      [ 0 ]          [ 1 ]
 *
 *        z =   0   [ 5 ]      event      [ 2 ]          x = -96 .. 96
 *
 *        z =  96      [ 4 ]          [ 3 ]
 *
 * Every plot has the same land, and a gate and dock on the side that faces the event island (PLOT_TURN: the
 * user, 2026-12-28). A saved island moves by whole chunks (CELL) and turns with its gate (sim/turns.ts), so
 * what a player built fits any of the six places and a house by the gate stays by the gate. Each stands in a cell of CELL_CHUNKS x
 * CELL_CHUNKS chunks of its own, on the terrain's 2 x 2 chunk regions (few draw calls). The rest of the
 * layout is open sea: chunks with nothing in them but water (chunkIsSea), never kept or meshed one by one.
 *
 * Shared by the server (rooms/WorldRoom.ts, sim/session.ts, sim/worldgen.ts) and the browser (where the
 * player may build, the sea's surface): no imports beyond constants and block ids.
 */
import { CHUNK, HEIGHT } from './constants.ts'
import { B } from './content/ids.ts'

/** players a room seats, each with an island */
export const ROOM_SEATS = 6
/** One Block Horror: the most in one lobby (sim/lobby.ts) and in one world, each with a block (sim/oneblock.ts) */
export const HORROR_SEATS = 16
/**
 * the hotbar a player with nothing gets on joining (new to the game): blocks to build with at once,
 * without opening the inventory first (the user, 2026-12-16). A modern house (the user, 2026-12-28): a clean
 * wall, a wooden one, floor, windows, a door, a line of light, plants, a tower's glass, steps; creative, so
 * they never run out. Everything else is in the inventory, the modern blocks in its first tab.
 */
export const STARTER_HOTBAR = ['microcement', 'walnut_panel', 'chevron_floor', 'framed_glass', 'black_modern_door', 'concrete_light_strip', 'living_wall', 'skyscraper_glass', 'white_metal_panel_stairs']

/** y of an island's grass; players stand at LAND_Y + 1 */
export const LAND_Y = 32
/** y of the sea's top block (its surface is 2 px under the block's top) */
export const SEA_Y = 30
/** y of the sand at the bottom of the open sea */
export const SEA_FLOOR = 22

/** half an island's grass (48 x 48), and half of all that is the player's: with the beach round it (52 x 52) */
export const GRASS_HALF = 24
export const PLOT_HALF = 26
/** the side of the cell an island stands in: chunks, blocks */
export const CELL_CHUNKS = 4
export const CELL = CELL_CHUNKS * CHUNK
/** the middle of each plot (on a block corner), by slot */
export const PLOTS: readonly (readonly [number, number])[] = [
  [-64, -96],
  [64, -96],
  [96, 0],
  [64, 96],
  [-64, 96],
  [-96, 0]
]
/**
 * the side of each plot its gate and dock are on, the one that faces the event island: quarter turns
 * clockwise (seen from above) from the south: 0 s, 1 w, 2 n, 3 e
 */
export const PLOT_TURN: readonly number[] = PLOTS.map(([x, z]) => (Math.abs(z) >= Math.abs(x) ? (z < 0 ? 0 : 2) : x > 0 ? 1 : 3))
/** the block column (x, z) of a square `size` blocks wide (its corner at 0, 0), `turns` quarter turns on */
export const turnColumn = (x: number, z: number, size: number, turns: number): [number, number] => {
  for (let k = turns & 3; k > 0; k--) [x, z] = [size - 1 - z, x]
  return [x, z]
}
/** a point (x, z) of it (anywhere in 0 .. size, not a block) */
export const turnPoint = (x: number, z: number, size: number, turns: number): [number, number] => {
  for (let k = turns & 3; k > 0; k--) [x, z] = [size - z, x]
  return [x, z]
}
/** the point (dx, dz) from plot `slot`'s middle, given as if its gate was on the south */
export const plotPoint = (slot: number, dx: number, dz: number): [number, number] => {
  const [x, z] = turnPoint(dx, dz, 0, PLOT_TURN[slot])
  return [PLOTS[slot][0] + x, PLOTS[slot][1] + z]
}
/** the block column (dx, dz) from its middle, the same way */
export const plotColumn = (slot: number, dx: number, dz: number): [number, number] => {
  const [x, z] = plotPoint(slot, dx + 0.5, dz + 0.5)
  return [Math.floor(x), Math.floor(z)]
}
/** single player: every island is the player's (a slot no island has) */
export const ANY_PLOT = -2
/** no island: nothing may be changed */
export const NO_PLOT = -1

/** a player in the server, for the Visit panel: session id, name, island, and how long they have played in all (s) */
export type VisitRow = { id: string; name: string; plot: number; played: number }

/** the dock on every plot's gate side: within DOCK_HALF of the middle, from the beach out into the sea */
export const DOCK_HALF = 4
export const DOCK_Z0 = PLOT_HALF
export const DOCK_Z1 = CELL / 2
/** y of its deck (as high as the beach by the grass) */
export const DOCK_Y = LAND_Y - 1

/** the island in the middle: half its grass, half with the beach */
export const EVENT_GRASS = 21
export const EVENT_HALF = 24

/** the whole layout is this square round (0, 0): blocks from -LAYOUT_HALF to LAYOUT_HALF - 1 */
export const LAYOUT_HALF = 128
/** the longest way across it (blocks) */
export const LAYOUT_SPAN = Math.ceil(Math.hypot(LAYOUT_HALF * 2, LAYOUT_HALF * 2))
/** the view (chunks) that holds the whole layout from anywhere on it (the browser's render distance) */
export const LAYOUT_VIEW_CHUNKS = Math.ceil(LAYOUT_SPAN / CHUNK) + 0.5
/**
 * The browser's climate for every room (grass and leaf colours, rain): a room's own seed is random, and the
 * land is made before the room is joined (voxel/index.ts goRemote). An even green from fresh to lush over
 * the whole layout, nowhere cold. The land itself does not depend on any seed (worldgen generateIslands).
 */
export const ISLES_LOOK_SEED = 0.13775

/** how far column (x, z) is outside a square of half side `half` round (cx, cz) whose corners are round (radius r); <= 0: inside */
const outside = (x: number, z: number, cx: number, cz: number, half: number, r: number) => {
  const u = Math.abs(x + 0.5 - cx) - (half - r)
  const v = Math.abs(z + 0.5 - cz) - (half - r)
  return u > 0 && v > 0 ? Math.hypot(u, v) - r : Math.max(u, v) - r
}
/** the round corners of the grass; the beach's follow it */
const CORNER = 9
/** how far (x, z) is outside plot `slot`'s own ground, grass and beach (<= 0: on it) */
const outsidePlot = (slot: number, x: number, z: number) => outside(x, z, PLOTS[slot][0], PLOTS[slot][1], PLOT_HALF, CORNER + PLOT_HALF - GRASS_HALF)
/** how far it is outside the event island (round) */
const outsideEvent = (x: number, z: number) => Math.hypot(x + 0.5, z + 0.5) - EVENT_HALF

/** the plot whose cell holds column (x, z) (its island, dock and the sea round them): 0..5, or -1 */
export const cellAt = (x: number, z: number) => {
  for (let s = 0; s < PLOTS.length; s++) {
    const [cx, cz] = PLOTS[s]
    if (x >= cx - CELL / 2 && x < cx + CELL / 2 && z >= cz - CELL / 2 && z < cz + CELL / 2) return s
  }
  return NO_PLOT
}
/** the plot column (x, z) is on (grass or beach: what its player may change): 0..5, or -1 */
export const plotAt = (x: number, z: number) => {
  const s = cellAt(x, z)
  return s >= 0 && outsidePlot(s, x, z) <= 0 ? s : NO_PLOT
}
/** may a player whose island is `plot` change column (x, z)? */
export const mayBuild = (plot: number, x: number, z: number) => {
  const s = plotAt(x, z)
  return s >= 0 && (plot === ANY_PLOT || s === plot)
}
/** is column (x, z) on the island in the middle? */
export const inEvent = (x: number, z: number) => outsideEvent(x, z) <= 0

/** is column (x, z) part of the world at all? (past it the sea goes on, but nobody gets there) */
export const inLayout = (x: number, z: number) => x >= -LAYOUT_HALF && x < LAYOUT_HALF && z >= -LAYOUT_HALF && z < LAYOUT_HALF
const LAYOUT_CHUNK = LAYOUT_HALF / CHUNK
export const chunkInLayout = (cx: number, cz: number) => cx >= -LAYOUT_CHUNK && cx < LAYOUT_CHUNK && cz >= -LAYOUT_CHUNK && cz < LAYOUT_CHUNK
/** the first chunk of plot `slot`'s cell */
export const cellChunk = (slot: number): [number, number] => [PLOTS[slot][0] / CHUNK - CELL_CHUNKS / 2, PLOTS[slot][1] / CHUNK - CELL_CHUNKS / 2]
/** a chunk of the layout with nothing in it but open sea (in no plot's cell, nor the event island's) */
export const chunkIsSea = (cx: number, cz: number) => {
  if (!chunkInLayout(cx, cz)) return false
  const half = CELL_CHUNKS / 2
  if (cx >= -half && cx < half && cz >= -half && cz < half) return false
  return cellAt(cx * CHUNK, cz * CHUNK) < 0
}

/**
 * What an open sea chunk holds (index = y << 8 | z << 4 | x). They are all alike, so the browser keeps one
 * array for the lot of them (144 of the layout's 256 chunks) on both its threads, and for all that is past
 * the layout.
 */
export const fillSea = (out: Uint16Array) => {
  for (let y = 0; y < HEIGHT; y++) out.fill(y === 0 ? B.bedrock : y < SEA_FLOOR - 3 ? B.stone : y <= SEA_FLOOR ? B.sand : y <= SEA_Y ? B.water : B.air, y << 8, (y + 1) << 8)
}

/** the beach steps down to the water: a sand as high as the dock, then one at the waterline */
const beachY = (d: number) => (d <= -1 ? LAND_Y - 1 : LAND_Y - 2)
/** the sand under water falls away from the beach over a few blocks (seen through the water) */
const SHALLOWS = [SEA_Y - 2, SEA_Y - 4, SEA_Y - 5, SEA_Y - 7]
/** the top block's y at column (x, z): grass LAND_Y, the beach, the sand under the sea */
export const landY = (x: number, z: number): number => {
  const s = cellAt(x, z)
  let d = Infinity
  if (s >= 0) {
    if (outside(x, z, PLOTS[s][0], PLOTS[s][1], GRASS_HALF, CORNER) <= 0) return LAND_Y
    // (the beach by the dock is level with its deck)
    d = outsidePlot(s, x, z)
    if (d <= 0) return onDockLine(s, x, z) ? DOCK_Y : beachY(d)
  } else if (Math.abs(x + 0.5) < CELL / 2 && Math.abs(z + 0.5) < CELL / 2) {
    d = outsideEvent(x, z)
    if (d <= EVENT_GRASS - EVENT_HALF) return LAND_Y
    if (d <= 0) return beachY(d)
  }
  const k = Math.ceil(d) - 1
  return k < SHALLOWS.length ? SHALLOWS[k] : SEA_FLOOR
}
/**
 * Is (x, y, z) part of a plot's shore: the two steps of sand round its grass, and all that is under them? It
 * holds the sea back (the water beside it is all sources: one block out of it and the sea ran in over the
 * player's digging), so nothing changes it, its own player neither. What is on top of it is theirs.
 */
export const isShore = (x: number, y: number, z: number) => {
  if (y >= LAND_Y || plotAt(x, z) < 0) return false
  const top = landY(x, z)
  return top < LAND_Y && y <= top
}
/** how far column (x, z) is from plot `s`'s middle towards its gate, and to either side of that way (no allocation: asked a lot) */
const toGate = (s: number, x: number, z: number) => {
  const t = PLOT_TURN[s]
  return t === 0 ? z + 0.5 - PLOTS[s][1] : t === 1 ? PLOTS[s][0] - x - 0.5 : t === 2 ? PLOTS[s][1] - z - 0.5 : x + 0.5 - PLOTS[s][0]
}
const besideGate = (s: number, x: number, z: number) => Math.abs(PLOT_TURN[s] & 1 ? z + 0.5 - PLOTS[s][1] : x + 0.5 - PLOTS[s][0])
/** is (x, z) in the strip plot `s`'s dock goes on from, on its gate's side? */
const onDockLine = (s: number, x: number, z: number) => besideGate(s, x, z) < DOCK_HALF && toGate(s, x, z) > 0
/** is column (x, z) under a dock? */
export const onDock = (x: number, z: number) => {
  const s = cellAt(x, z)
  if (s < 0) return false
  const d = toGate(s, x, z)
  return d > DOCK_Z0 && d < DOCK_Z1 && besideGate(s, x, z) < DOCK_HALF
}
/**
 * Is column (x, z) open sea: water to SEA_Y that nobody can change (outside the islands' own ground)? The
 * browser draws all of its surface and its floor as two meshes (client/src/world/sea.ts), not chunk by
 * chunk. Past the layout's edge too.
 */
export const isSea = (x: number, z: number) => plotAt(x, z) < 0 && !inEvent(x, z)

/** where plot `slot`'s player comes in (feet): on the grass by the gate, looking over the island (plotYaw) */
export const plotSpawn = (slot: number) => {
  const [x, z] = plotPoint(slot >= 0 && slot < PLOTS.length ? slot : 0, 0.5, GRASS_HALF - 3.5)
  return { x, y: LAND_Y + 1, z }
}
/** the way they look there, their back to the gate (the camera's yaw: 0 north, a quarter less per turn; no island: north) */
export const plotYaw = (slot: number) => (slot >= 0 && slot < PLOTS.length ? (-PLOT_TURN[slot] * Math.PI) / 2 : 0)
/**
 * Where a player's boat waits: on the sea off the end of plot `slot`'s dock, before the gap in its rail.
 * ry: its bow (a creature's heading: 0 south) to the island in the middle: straight on gets there.
 */
export const boatBerth = (slot: number) => {
  const [x, z] = plotPoint(slot, 0, DOCK_Z1 + 1.7)
  return { x, z, ry: Math.atan2(-x, -z) }
}
/**
 * Where a boat called from (x, z) comes: in the sea, there; on an island, to the berth by its dock; on the
 * island in the middle, off its beach on that side (from its middle: the side of the player's own island `home`).
 */
export const boatCall = (x: number, z: number, home: number) => {
  const fx = Math.floor(x)
  const fz = Math.floor(z)
  const s = cellAt(fx, fz)
  if (isSea(fx, fz) && !onDock(fx, fz)) return { x, z, ry: Math.atan2(-x, -z) }
  if (s >= 0) return boatBerth(s)
  const [hx, hz] = home >= 0 && home < PLOTS.length && Math.hypot(x, z) < EVENT_GRASS / 2 ? PLOTS[home] : [x, z]
  const a = Math.atan2(hx, hz)
  return { x: Math.sin(a) * (EVENT_HALF + 3), z: Math.cos(a) * (EVENT_HALF + 3), ry: a }
}
/** where everyone meets (feet): the event island's south side, looking north at what is on it */
export const EVENT_SPAWN = { x: 0.5, y: LAND_Y + 1, z: 14.5 }
