/**
 * The gate and dock of every plot (plots.ts), on the side that faces the event island: a deck of dark wood on
 * posts out over the water, railings and lanterns round it, and over its way in a board with the name of the
 * player whose island it is (the browser paints the names: client/src/world/boards.ts, DOCK_SIGN). The same on
 * all six, turned: here it is given from the island's middle as if it was on the south (plotColumn turns it).
 */
import { B } from './content/ids.ts'
import { Fixtures, block } from './fixtures.ts'
import { DOCK_HALF, DOCK_Y, DOCK_Z0, DOCK_Z1, PLOTS, landY, plotColumn } from './plots.ts'

/** the name's board, from the plot's middle: its lowest west block, how wide and high; its pictures face north and south */
export const DOCK_SIGN = { x: -DOCK_HALF, y: DOCK_Y + 4, z: DOCK_Z0, w: DOCK_HALF * 2, h: 2 }

export const docks = new Fixtures()
const DECK = B.spruce_planks
const POST = B.spruce_log
const RAIL = block('spruce_fence')
const LANTERN = block('lantern')

PLOTS.forEach((_, slot) => {
  const put = (dx: number, y: number, dz: number, id: number) => {
    const [x, z] = plotColumn(slot, dx, dz)
    docks.put(x, y, z, id)
  }
  const west = -DOCK_HALF
  const east = DOCK_HALF - 1
  const from = DOCK_Z0
  const to = DOCK_Z1 - 1
  for (let z = from; z <= to; z++) for (let x = west; x <= east; x++) put(x, DOCK_Y, z, DECK)
  /** a post from the sand under the water up to y */
  const post = (dx: number, dz: number, y: number) => {
    const [x, z] = plotColumn(slot, dx, dz)
    docks.fill(x, landY(x, z) + 1, z, x, y, z, POST)
  }
  for (const x of [west, east]) for (const z of [from + 2, to]) post(x, z, DOCK_Y)
  // the railings: both sides and the far end, open in the middle (into a boat, or the water)
  for (let z = from + 1; z <= to; z++) for (const x of [west, east]) put(x, DOCK_Y + 1, z, RAIL)
  for (let x = west + 1; x < east; x++) if (x < -1 || x > 0) put(x, DOCK_Y + 1, to, RAIL)
  for (const x of [west, east]) put(x, DOCK_Y + 2, to, LANTERN)
  // the gate with the name on it
  for (const x of [west - 1, east + 1]) post(x, from, DOCK_SIGN.y + DOCK_SIGN.h - 1)
  for (let y = DOCK_SIGN.y; y < DOCK_SIGN.y + DOCK_SIGN.h; y++) for (let x = west; x <= east; x++) put(x, y, from, DECK)
  for (const x of [west, east]) put(x, DOCK_SIGN.y - 1, from, B.hanging_lantern)
  for (const x of [west - 1, east + 1]) put(x, DOCK_SIGN.y + DOCK_SIGN.h, from, LANTERN)
})
