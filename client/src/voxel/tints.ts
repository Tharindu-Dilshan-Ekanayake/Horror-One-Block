import { TINT_BIRCH, TINT_FOLIAGE, TINT_GRASS, TINT_PLANT, TINT_SPRUCE } from '../../../server/src/sim/blocks.ts'
import { PAINT_RGB, TINT_PAINT } from '../../../server/src/sim/content/ids.ts'

/**
 * The colour a block's tint code multiplies its light texture by where no biome says it: the block in the
 * hand, its crumbs, a dropped one. Leaves and grass in one middle green each, paint in its 16 colours.
 */
export const TINT_RGB: Record<number, number> = { [TINT_GRASS]: 0x91bd59, [TINT_PLANT]: 0x91bd59, [TINT_FOLIAGE]: 0x77ab2f, [TINT_BIRCH]: 0x80a755, [TINT_SPRUCE]: 0x619961 }
for (let c = 0; c < PAINT_RGB.length / 3; c++) TINT_RGB[TINT_PAINT + c] = (PAINT_RGB[c * 3] << 16) | (PAINT_RGB[c * 3 + 1] << 8) | PAINT_RGB[c * 3 + 2]
