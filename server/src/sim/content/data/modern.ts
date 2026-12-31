/**
 * More of the modern world (the user, 2026-12-24: "add modern blocks, make the game beautiful"): facade
 * panels, fluted walls and hex tiles in 16 colours, painted front doors, light panels and light bars,
 * luxury floors and walls, and things for a modern house, a street, a gym, a games room and a rooftop.
 * All in the creative inventory's New tab (client/src/ui/creative), painted in code (voxel/textures.ts).
 * More of them on 2026-12-28 (CUBES from 22, THINGS from slot 29, the cable railing), and again that day
 * ("beautiful, beautiful modern things": CUBES from 224, THINGS from slot 50, SETS): first in that tab.
 *
 * As in data/paint.ts a colour is a tint (ids.ts TINT_PAINT + colour): 16 colours of a thing cost one
 * atlas tile. Shaped things are boxes (data/city.ts), their front to the player who placed them.
 *
 * Block ids (fixed: saves keep them):
 *   6288 + (material * 16 + colour) * 16 + k    MATERIALS: stairs k 0-7 (facing * 2 + top), slab 8, top slab 9,
 *                                               double slab 10, wall 11, block 12
 *   7056 + colour * 16 + facing * 4 + upper * 2 + open   the painted modern doors
 *   7312 + (kind * 16 + colour) * 4 + facing    KINDS (one that looks the same every way: facing 0 only)
 *   7824 + n                                    CUBES (0-39, and 224-239: 8048-8063)
 *   7864 + slot * 4 + facing                    THINGS (0-45, and 50-72: to 8155)
 *   8156 + set * 11 + k (to 8188)               SETS: stairs k 0-7, slab 8, top slab 9, double slab 10 of a whole block here
 */
import type { BlockData } from '../types.ts'
import { RENDER_SHAPE, TINT_PAINT } from '../ids.ts'
import { COLORS } from './building.ts'
import { turnFaces } from './city.ts'

const MATERIAL_BASE = 6288
const DOOR_BASE = 7056
const KIND_BASE = 7312
const CUBE_BASE = 7824
const THING_BASE = 7864

const cube = (t: string) => [t, t, t, t, t, t]
const shaped = { render: RENDER_SHAPE, opaque: false, lightOpacity: 0 }
const stone = { hardness: 1.5, tool: 'pickaxe' as const, sound: 'stone' as const }
const wood = { hardness: 2, tool: 'axe' as const, sound: 'wood' as const }
const metal = { hardness: 3, tool: 'pickaxe' as const, sound: 'stone' as const }
const glass = { hardness: 0.4, sound: 'glass' as const, loot: null }
const soft = { hardness: 0.8, sound: 'leaf' as const }
const leafy = { hardness: 0.2, sound: 'leaf' as const }
const paint = (c: number) => TINT_PAINT + c

// ------------------------------------------------------------ building materials in 16 colours

type Material = { block: string; prefix: string; texture: string; extra: Partial<BlockData>; wall: boolean }
const MATERIALS: Material[] = [
  // an office block's facade: smooth metal sheets with thin joints
  { block: 'metal_panel', prefix: 'metal_panel', texture: 'metal_panel', extra: metal, wall: true },
  // upright flutes: feature walls, bar fronts, columns
  { block: 'fluted_panel', prefix: 'fluted_panel', texture: 'fluted_panel', extra: wood, wall: false },
  // six-sided tiles for kitchens, baths and floors
  { block: 'hex_tiles', prefix: 'hex_tile', texture: 'hex_tiles', extra: stone, wall: false }
]

const materialBlocks = (): BlockData[] =>
  MATERIALS.flatMap((m, mi) =>
    COLORS.flatMap((c, ci): BlockData[] => {
      const at = MATERIAL_BASE + (mi * 16 + ci) * 16
      const pre = `${c}_${m.prefix}`
      const look = { faces: cube(m.texture), tint: paint(ci), ...m.extra, category: 'building' as const }
      const out: BlockData[] = [{ id: at + 12, name: `${c}_${m.block}`, ...look }]
      for (let facing = 0; facing < 4; facing++)
        for (let top = 0; top < 2; top++) out.push({ id: at + facing * 2 + top, name: `${pre}_stairs`, ...look, ...shaped, shape: { kind: 'stairs', facing, top: top === 1 } })
      out.push({ id: at + 8, name: `${pre}_slab`, ...look, ...shaped, shape: { kind: 'slab' }, merge: at + 10 })
      out.push({ id: at + 9, name: `${pre}_slab`, ...look, ...shaped, shape: { kind: 'slab', top: true }, merge: at + 10 })
      out.push({ id: at + 10, name: `${pre}_double_slab`, ...look, item: false, loot: null })
      if (m.wall) out.push({ id: at + 11, name: `${pre}_wall`, ...look, ...shaped, shape: { kind: 'wall' } })
      return out
    })
  )

/** a front door in 16 colours: a flat leaf, a tall strip of frosted glass, a long steel handle */
const doorBlocks = (): BlockData[] =>
  COLORS.flatMap((c, ci) => {
    const out: BlockData[] = []
    for (let facing = 0; facing < 4; facing++)
      for (let upper = 0; upper < 2; upper++)
        for (let open = 0; open < 2; open++) {
          const id = DOOR_BASE + ci * 16 + facing * 4 + upper * 2 + open
          out.push({
            id,
            name: `${c}_modern_door`,
            faces: cube(upper ? 'modern_door_top' : 'modern_door_bottom'),
            tint: paint(ci),
            ...shaped,
            ...wood,
            shape: { kind: 'door', facing, upper: upper === 1, open: open === 1 },
            toggle: open ? id - 1 : id + 1,
            partner: upper ? { dy: -1, id: id - 2 } : { dy: 1, id: id + 2 },
            ...(upper ? { item: false } : { support: 'solid' as const }),
            loot: null,
            category: 'building'
          })
        }
    return out
  })

// ------------------------------------------------------------ things (in 16 colours, and on their own)

/** faces for north: front (south); the sides (+x, then -x when it differs), top, back, bottom */
type Faces = { front: string; side: string; left?: string; top?: string; back?: string; bottom?: string }
type Look = {
  /** a texture for all of it, or per face; `tiles`: one per box */
  faces: string | Faces
  tiles?: string[]
  /** none: a whole block */
  boxes?: number[]
  collide?: number[]
  still?: boolean
  extra?: Partial<BlockData>
}
const northFaces = (f: string | Faces): string[] => {
  if (typeof f === 'string') return cube(f)
  const top = f.top ?? f.side
  return [f.side, f.left ?? f.side, top, f.bottom ?? top, f.front, f.back ?? f.side]
}
const lookBlocks = (at: number, name: string, k: Look, more: Partial<BlockData>): BlockData[] =>
  (k.still ? [0] : [0, 1, 2, 3]).map(
    (facing): BlockData => ({
      id: at + facing,
      name,
      faces: turnFaces(northFaces(k.faces), facing),
      ...(k.boxes ? { ...shaped, shape: { kind: 'boxes' as const, facing }, boxes: k.boxes } : {}),
      ...(k.tiles ? { boxTiles: k.tiles } : {}),
      ...(k.collide ? { collide: k.collide } : {}),
      category: 'misc',
      ...more,
      ...k.extra
    })
  )

/** a bicycle, a scooter: a flat picture of it on both sides, a handlebar across (its picture: rows 3..15) */
const BIKE = [7, 0, 0, 9, 13, 16, 3, 12, 12, 13, 14, 14]

type Kind = Look & { name: string; label?: string }
const KINDS: Kind[] = [
  // a glowing panel: ceilings, dance floors, signs, screens
  { name: 'led_panel', label: 'LED Panel', faces: 'led_panel', still: true, extra: { ...glass, light: 15, category: 'building' } },
  // a light bar along the top of the wall behind it (in a row: one long line of light)
  { name: 'light_bar', faces: 'led_tube', boxes: [0, 13, 0, 16, 16, 2], extra: { ...glass, light: 12, solid: false } },
  // hangs from the ceiling: a cord, a round shade, its bulb
  { name: 'pendant_light', faces: 'pendant_shade', tiles: ['charcoal', 'pendant_shade', 'pendant_shade', 'led_tube'], boxes: [7, 10, 7, 9, 16, 9, 5, 8, 5, 11, 10, 11, 3, 4, 3, 13, 8, 13, 6, 3, 6, 10, 4, 10], still: true, extra: { ...glass, light: 14, solid: false, support: 'ceiling' } },
  { name: 'gaming_chair', faces: 'gaming_fabric', tiles: ['charcoal', 'charcoal', 'charcoal', 'gaming_fabric', 'gaming_fabric', 'charcoal', 'charcoal'], boxes: [3, 0, 7, 13, 1, 9, 7, 0, 3, 9, 1, 13, 7, 1, 7, 9, 5, 9, 3, 5, 3, 13, 8, 13, 3, 8, 2, 13, 16, 4, 2, 9, 5, 3, 11, 11, 13, 9, 5, 14, 11, 11], collide: [3, 0, 3, 13, 8, 13, 3, 8, 2, 13, 16, 4], extra: { ...soft, sound: 'wood' } },
  { name: 'bar_stool', faces: 'fabric_top', tiles: ['charcoal', 'charcoal', 'fabric_top'], boxes: [5, 0, 5, 11, 1, 11, 7, 1, 7, 9, 10, 9, 4, 10, 4, 12, 13, 12], collide: [4, 0, 4, 12, 13, 12], still: true, extra: { ...soft, sound: 'wood' } },
  // by the pool: a striped mattress, its back raised
  { name: 'pool_lounger', faces: 'lounger', tiles: ['white_plastic', 'white_plastic', 'lounger', 'lounger', 'lounger'], boxes: [2, 0, 2, 4, 3, 14, 12, 0, 2, 14, 3, 14, 2, 3, 4, 14, 5, 16, 2, 5, 2, 14, 9, 5, 2, 9, 0, 14, 13, 3], collide: [2, 0, 4, 14, 5, 16, 2, 0, 0, 14, 13, 5], extra: soft },
  { name: 'bicycle', faces: { front: 'bike_edge', side: 'bike_side', left: 'bike_side_l', top: 'bike_top', back: 'bike_edge' }, boxes: BIKE, collide: [6, 0, 1, 10, 12, 15], extra: metal },
  // blinds at the back of the cell: hang them in front of a window
  { name: 'window_blinds', faces: 'blinds', boxes: [0, 0, 0, 16, 16, 1], extra: { ...soft, solid: false } }
]

const kindBlocks = (): BlockData[] =>
  KINDS.flatMap((k, ki) =>
    COLORS.flatMap((c, ci) =>
      lookBlocks(KIND_BASE + (ki * 16 + ci) * 4, `${c}_${k.name}`, k, {
        tint: paint(ci),
        ...(k.label ? { label: `${c.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')} ${k.label}` } : {})
      })
    )
  )

/** whole blocks: [offset, name, texture, extra] */
const CUBES: [number, string, string, Partial<BlockData>][] = [
  [0, 'exposed_concrete', 'exposed_concrete', stone],
  [1, 'dark_wood_cladding', 'dark_wood_cladding', wood],
  [2, 'light_wood_slats', 'light_wood_slats', wood],
  [3, 'herringbone_floor', 'herringbone_floor', wood],
  [4, 'gold_vein_marble', 'gold_vein_marble', stone],
  [5, 'black_marble', 'black_marble', stone],
  [6, 'glass_bricks', 'glass_bricks', { ...glass, opaque: false, cullSame: true, lightOpacity: 0 }],
  [7, 'living_wall', 'living_wall', leafy],
  // a home's window lit from inside: opaque, so a tower of them costs no more than stone
  [8, 'lit_window', 'lit_window', { ...glass, hardness: 0.6, light: 8 }],
  [9, 'neon_grid_floor', 'neon_grid_floor', { ...glass, hardness: 0.6, light: 7 }],
  [10, 'carbon_fibre', 'carbon_fibre', metal],
  [11, 'solar_roof_tiles', 'solar_roof_tiles', metal],
  [12, 'roof_deck', 'roof_deck', wood],
  [13, 'pool_tiles', 'pool_tiles', stone],
  [14, 'brushed_steel', 'brushed_steel', metal],
  [15, 'gold_panel', 'gold_panel', metal],
  [16, 'acoustic_foam', 'acoustic_foam', soft],
  [17, 'tech_panel', 'tech_panel', { ...metal, light: 5 }],
  [18, 'hazard_stripes', 'hazard_stripes', metal],
  [19, 'tactile_paving', 'tactile_paving', stone],
  [20, 'ledger_stone', 'ledger_stone', stone],
  [21, 'grass_pavers', 'grass_pavers', stone],
  // ---- 2026-12-28
  // a tower's glass wall, the sky in it: opaque, a whole tower of it costs no more than stone
  [22, 'skyscraper_glass', 'skyscraper_glass', { ...glass, hardness: 0.6 }],
  [23, 'corten_steel', 'corten_steel', metal],
  [24, 'perforated_metal', 'perforated_metal', metal],
  [25, 'wave_panel', 'wave_panel', stone],
  [26, 'geometric_panel', 'geometric_panel', stone],
  [27, 'walnut_panel', 'walnut_panel', wood],
  [28, 'bamboo_panel', 'bamboo_panel', wood],
  [29, 'microcement', 'microcement', stone],
  // a line of light set in concrete: side by side, one long line round a house
  [30, 'concrete_light_strip', 'concrete_light_strip', { ...stone, light: 12 }],
  [31, 'backlit_onyx', 'backlit_onyx', { ...stone, light: 11 }],
  [32, 'green_marble', 'green_marble', stone],
  [33, 'chevron_floor', 'chevron_floor', wood],
  [34, 'checkered_marble', 'checkered_marble', stone],
  [35, 'galaxy_floor', 'galaxy_floor', { ...glass, hardness: 0.6, light: 6 }],
  [36, 'rgb_led_wall', 'rgb_led_wall', { ...glass, hardness: 0.6, light: 13 }],
  [37, 'hologram_panel', 'hologram_panel', { ...glass, hardness: 0.6, light: 9 }],
  [38, 'gabion_wall', 'gabion_wall', stone],
  // a garden wall one sees through: rings of concrete
  [39, 'breeze_block', 'breeze_block', { ...stone, opaque: false, cullSame: true, lightOpacity: 0 }],
  // ---- 2026-12-28, the second lot
  [224, 'pink_marble', 'pink_marble', stone],
  [225, 'crystal_wall', 'crystal_wall', { ...glass, hardness: 0.6, light: 6 }],
  [226, 'fish_scale_tiles', 'fish_scale_tiles', stone],
  // a tower's glass at sunset, opaque like skyscraper_glass
  [227, 'sunset_glass', 'sunset_glass', { ...glass, hardness: 0.6 }],
  [228, 'aurora_panel', 'aurora_panel', { ...glass, hardness: 0.6, light: 9 }],
  [229, 'neon_wave_panel', 'neon_wave_panel', { ...glass, hardness: 0.6, light: 10 }],
  [230, 'honeycomb_light', 'honeycomb_light', { ...glass, hardness: 0.6, light: 13 }],
  [231, 'gold_mosaic', 'gold_mosaic', stone],
  // one texture, two paints
  [232, 'white_slim_bricks', 'slim_bricks', { ...stone, tint: paint(0) }],
  [233, 'charcoal_slim_bricks', 'slim_bricks', { ...stone, tint: paint(2) }],
  [234, 'zen_sand', 'zen_sand', { ...stone, hardness: 0.8 }],
  [235, 'quilted_leather', 'quilted_leather', { ...soft, tint: paint(0) }],
  [236, 'mossy_pavers', 'mossy_pavers', stone],
  [237, 'star_parquet', 'star_parquet', wood],
  // in a pool's wall or floor: it lights the water
  [238, 'pool_light', 'pool_light', { ...glass, hardness: 0.6, light: 14 }],
  [239, 'flower_wall', 'flower_wall', leafy]
]
const cubeBlocks = (): BlockData[] => CUBES.map(([o, name, t, extra]): BlockData => ({ id: CUBE_BASE + o, name, faces: cube(t), category: 'building', ...extra }))

type Thing = Look & { slot: number; name: string; label?: string }
const THINGS: Thing[] = [
  // ---- a modern house
  { slot: 0, name: 'modern_fireplace', faces: { front: 'fireplace_front', side: 'black_marble' }, boxes: [0, 0, 0, 16, 16, 8], extra: { ...stone, light: 14 } },
  { slot: 1, name: 'glass_coffee_table', faces: 'table_glass', tiles: ['table_glass', 'charcoal', 'charcoal'], boxes: [1, 6, 1, 15, 7, 15, 2, 0, 3, 4, 6, 13, 12, 0, 3, 14, 6, 13], collide: [1, 0, 1, 15, 7, 15], extra: glass },
  { slot: 2, name: 'floating_shelf', faces: 'light_wood_slats', tiles: ['light_wood_slats', 'book_row', 'charcoal'], boxes: [0, 5, 0, 16, 6, 6, 1, 6, 1, 10, 13, 5, 12, 6, 2, 14, 10, 4], extra: { ...wood, solid: false } },
  { slot: 3, name: 'aquarium', faces: { front: 'aquarium', side: 'aquarium', top: 'charcoal' }, still: true, extra: { ...glass, light: 9 } },
  { slot: 4, name: 'bathtub', faces: 'porcelain', tiles: ['tub_water', 'porcelain', 'porcelain', 'porcelain', 'porcelain', 'brushed_steel'], boxes: [2, 1, 3, 14, 7, 13, 0, 1, 1, 16, 10, 3, 0, 1, 13, 16, 10, 15, 0, 1, 3, 2, 10, 13, 14, 1, 3, 16, 10, 13, 7, 10, 1, 9, 13, 4], collide: [0, 0, 1, 16, 7, 15], extra: stone },
  { slot: 5, name: 'shower', faces: 'brushed_steel', tiles: ['porcelain', 'brushed_steel', 'shower_head'], boxes: [0, 0, 0, 16, 1, 16, 7, 1, 0, 9, 16, 1, 4, 14, 1, 12, 16, 9], collide: [0, 0, 0, 16, 1, 16], extra: metal },
  { slot: 6, name: 'bathroom_mirror', faces: { front: 'lit_mirror', side: 'white_plastic' }, boxes: [1, 1, 0, 15, 15, 1], extra: { ...glass, light: 7, solid: false } },
  { slot: 7, name: 'microwave', faces: { front: 'microwave_front', side: 'charcoal' }, boxes: [2, 0, 3, 14, 8, 13], extra: metal },
  { slot: 8, name: 'coffee_machine', faces: { front: 'coffee_front', side: 'charcoal' }, boxes: [4, 0, 3, 12, 2, 14, 4, 2, 3, 12, 13, 8, 4, 9, 8, 12, 13, 13], extra: metal },
  { slot: 9, name: 'range_hood', faces: { front: 'brushed_steel', side: 'brushed_steel', bottom: 'led_tube' }, boxes: [1, 0, 0, 15, 4, 13, 5, 4, 0, 11, 16, 7], extra: { ...metal, light: 8 } },
  { slot: 10, name: 'dishwasher', faces: { front: 'dishwasher_front', side: 'white_plastic', top: 'counter_top' }, boxes: [0, 0, 1, 16, 16, 16], extra: metal },
  { slot: 11, name: 'elevator_door', faces: { front: 'elevator_door', side: 'brushed_steel' }, boxes: [0, 0, 0, 16, 16, 3], extra: metal },
  // ---- games room and office
  { slot: 12, name: 'gaming_desk', faces: { front: 'desk_rgb', side: 'charcoal' }, boxes: [0, 12, 1, 16, 15, 15, 0, 0, 2, 2, 12, 14, 14, 0, 2, 16, 12, 14], extra: { ...metal, light: 5 } },
  { slot: 13, name: 'arcade_machine', faces: { front: 'arcade_front', side: 'arcade_side', top: 'arcade_top', back: 'charcoal' }, boxes: [2, 0, 1, 14, 8, 14, 2, 8, 1, 14, 9, 12, 2, 9, 1, 14, 16, 7], collide: [2, 0, 1, 14, 9, 14, 2, 9, 1, 14, 16, 7], extra: { ...metal, light: 9 } },
  { slot: 14, name: 'dj_booth', label: 'DJ Booth', faces: { front: 'dj_front', side: 'charcoal', top: 'dj_top' }, boxes: [0, 0, 2, 16, 14, 14], extra: { ...metal, light: 9 } },
  { slot: 15, name: 'speaker', faces: { front: 'speaker_front', side: 'charcoal' }, boxes: [3, 0, 4, 13, 16, 13], extra: wood },
  // screens side by side make one big one
  { slot: 16, name: 'video_wall', faces: { front: 'video_wall', side: 'charcoal' }, boxes: [0, 0, 0, 16, 16, 2], extra: { ...glass, light: 12 } },
  { slot: 17, name: 'server_rack', faces: { front: 'server_front', side: 'charcoal' }, extra: { ...metal, light: 5 } },
  // ---- gym
  { slot: 18, name: 'treadmill', faces: 'charcoal', tiles: ['treadmill_belt', 'charcoal', 'charcoal', 'tech_panel'], boxes: [3, 0, 0, 13, 3, 16, 3, 3, 1, 4, 13, 3, 12, 3, 1, 13, 13, 3, 3, 13, 1, 13, 16, 4], extra: metal },
  { slot: 19, name: 'weight_bench', faces: 'charcoal', tiles: ['charcoal', 'charcoal', 'brushed_steel', 'weight_plate', 'weight_plate', 'gaming_fabric', 'charcoal'], boxes: [4, 0, 2, 5, 11, 4, 11, 0, 2, 12, 11, 4, 0, 11, 2, 16, 12, 3, 0, 8, 1, 2, 15, 4, 14, 8, 1, 16, 15, 4, 6, 5, 4, 10, 7, 16, 7, 0, 6, 9, 5, 14], collide: [4, 0, 2, 12, 7, 16, 0, 8, 1, 16, 15, 4], extra: metal },
  // ---- rooftop, garden and pool
  { slot: 20, name: 'hot_tub', faces: { front: 'dark_wood_cladding', side: 'dark_wood_cladding', top: 'hot_tub_top' }, boxes: [0, 0, 0, 16, 13, 16], still: true, extra: { ...wood, light: 6 } },
  { slot: 21, name: 'modern_planter', faces: 'white_plastic', boxes: [3, 0, 3, 13, 8, 13], still: true, extra: { ...stone, cross: { texture: 'planter_grass', inset: 1, y0: 7, y1: 16 } } },
  { slot: 22, name: 'satellite_dish', faces: 'white_plastic', tiles: ['charcoal', 'dish', 'dish', 'dish', 'charcoal'], boxes: [7, 0, 6, 9, 8, 8, 4, 2, 8, 12, 16, 9, 2, 4, 8, 14, 14, 9, 1, 6, 8, 15, 12, 9, 7, 8, 9, 9, 10, 14], collide: [6, 0, 6, 10, 16, 9], extra: metal },
  { slot: 23, name: 'wind_turbine', faces: 'white_plastic', boxes: [7, 0, 6, 9, 7, 8, 6, 6, 4, 10, 10, 11, 7, 1, 10, 9, 15, 11, 1, 7, 10, 15, 9, 11], collide: [7, 0, 6, 9, 10, 8], extra: metal },
  // ---- street
  { slot: 24, name: 'ev_charger', label: 'EV Charger', faces: { front: 'ev_front', side: 'white_plastic' }, boxes: [4, 0, 5, 12, 16, 11], extra: { ...metal, light: 6 } },
  { slot: 25, name: 'electric_scooter', faces: { front: 'bike_edge', side: 'scooter_side', left: 'scooter_side_l', top: 'bike_top', back: 'bike_edge' }, boxes: BIKE, collide: [6, 0, 2, 10, 12, 15], extra: metal },
  { slot: 26, name: 'bus_shelter', faces: 'charcoal', tiles: ['shelter_glass', 'charcoal', 'light_wood_slats'], boxes: [0, 0, 0, 16, 14, 1, 0, 14, 0, 16, 16, 15, 0, 5, 1, 16, 6, 6], collide: [0, 0, 0, 16, 14, 1, 0, 14, 0, 16, 16, 15, 0, 5, 1, 16, 6, 6], extra: metal },
  // on a lamp post, or a few of them on top of each other
  { slot: 27, name: 'led_street_light', label: 'LED Street Light', faces: { front: 'charcoal', side: 'charcoal', bottom: 'led_tube' }, boxes: [7, 0, 2, 9, 13, 4, 6, 13, 1, 10, 15, 16], collide: [7, 0, 2, 9, 15, 4], extra: { ...metal, light: 15 } },
  { slot: 28, name: 'security_camera', faces: { front: 'camera_front', side: 'white_plastic' }, boxes: [6, 10, 0, 10, 14, 1, 7, 11, 1, 9, 13, 5, 6, 10, 5, 10, 14, 13], extra: { ...metal, solid: false } },
  // ---- 2026-12-28: a home, a studio
  { slot: 29, name: 'laptop_desk', faces: 'light_wood_slats', tiles: ['light_wood_slats', 'charcoal', 'charcoal', 'laptop_keys', 'laptop_screen'], boxes: [0, 9, 2, 16, 10, 16, 1, 0, 3, 2, 9, 15, 14, 0, 3, 15, 9, 15, 4, 10, 7, 12, 11, 13, 4, 11, 6, 12, 16, 7], collide: [0, 0, 2, 16, 10, 16], extra: { ...wood, light: 5 } },
  { slot: 30, name: 'wall_clock', faces: 'clock_face', boxes: [2, 2, 0, 14, 14, 1], extra: { ...metal, solid: false } },
  { slot: 31, name: 'round_mirror', faces: 'round_mirror', boxes: [1, 1, 0, 15, 15, 1], extra: { ...glass, solid: false } },
  { slot: 32, name: 'abstract_art', faces: { front: 'abstract_art', side: 'charcoal' }, boxes: [1, 1, 0, 15, 15, 1], extra: { ...wood, solid: false } },
  // side by side: one long counter with a marble top
  { slot: 33, name: 'kitchen_island', faces: 'walnut_panel', tiles: ['walnut_panel', 'gold_vein_marble'], boxes: [0, 0, 3, 16, 14, 14, 0, 14, 1, 16, 16, 16], extra: wood },
  { slot: 34, name: 'wine_fridge', faces: { front: 'wine_front', side: 'charcoal' }, boxes: [0, 0, 1, 16, 16, 16], extra: { ...metal, light: 7 } },
  { slot: 35, name: 'digital_piano', faces: 'charcoal', tiles: ['charcoal', 'piano_keys', 'charcoal', 'charcoal', 'charcoal'], boxes: [0, 8, 4, 16, 11, 15, 1, 11, 9, 15, 12, 15, 1, 0, 7, 3, 8, 12, 13, 0, 7, 15, 8, 12, 3, 11, 5, 13, 16, 6], collide: [0, 0, 4, 16, 12, 15], extra: wood },
  // hangs from the ceiling by a cord: a woven shell round a cushion
  { slot: 36, name: 'hanging_egg_chair', faces: 'rattan', tiles: ['charcoal', 'rattan', 'rattan', 'rattan', 'rattan', 'rattan', 'fabric_top'], boxes: [7, 14, 7, 9, 16, 9, 4, 13, 3, 12, 14, 12, 3, 3, 2, 13, 13, 3, 2, 3, 3, 3, 13, 12, 13, 3, 3, 14, 13, 12, 3, 2, 3, 13, 3, 13, 4, 3, 4, 12, 5, 12], collide: [2, 2, 2, 14, 5, 13], extra: { ...soft, sound: 'wood' } },
  { slot: 37, name: 'robot_vacuum', faces: { front: 'charcoal', side: 'charcoal', top: 'vacuum_top' }, boxes: [5, 0, 3, 11, 2, 13, 3, 0, 5, 5, 2, 11, 11, 0, 5, 13, 2, 11], extra: metal },
  { slot: 38, name: 'ring_light', faces: 'ring_light', tiles: ['charcoal', 'charcoal', 'ring_light'], boxes: [4, 0, 0, 12, 1, 7, 7, 1, 1, 9, 6, 2, 1, 1, 0, 15, 15, 1], collide: [4, 0, 0, 12, 14, 4], extra: { ...glass, light: 14 } },
  // ---- a garden, a yard
  { slot: 39, name: 'fire_pit', faces: 'exposed_concrete', tiles: ['exposed_concrete', 'exposed_concrete', 'exposed_concrete', 'exposed_concrete', 'charcoal'], boxes: [0, 0, 0, 16, 7, 2, 0, 0, 14, 16, 7, 16, 0, 0, 2, 2, 7, 14, 14, 0, 2, 16, 7, 14, 2, 0, 2, 14, 4, 14], collide: [0, 0, 0, 16, 7, 16], still: true, extra: { ...stone, light: 15, cross: { texture: 'campfire_fire', inset: 3, y0: 4, y1: 16 } } },
  { slot: 40, name: 'water_wall', faces: { front: 'water_wall', side: 'black_marble' }, boxes: [0, 0, 0, 16, 16, 4], extra: { ...stone, light: 8 } },
  { slot: 41, name: 'led_bench', label: 'LED Bench', faces: 'light_wood_slats', tiles: ['light_wood_slats', 'led_tube', 'charcoal'], boxes: [0, 7, 2, 16, 9, 14, 0, 6, 3, 16, 7, 13, 0, 0, 5, 16, 6, 11], collide: [0, 0, 2, 16, 9, 14], extra: { ...wood, light: 9 } },
  { slot: 42, name: 'path_light', faces: 'charcoal', tiles: ['charcoal', 'led_tube', 'charcoal'], boxes: [6, 0, 6, 10, 8, 10, 6, 8, 6, 10, 10, 10, 5, 10, 5, 11, 11, 11], still: true, extra: { ...metal, light: 13 } },
  { slot: 43, name: 'drone', faces: 'charcoal', tiles: ['white_plastic', 'charcoal', 'charcoal', 'brushed_steel', 'brushed_steel', 'brushed_steel', 'brushed_steel', 'led_tube'], boxes: [5, 6, 5, 11, 9, 11, 3, 7, 3, 13, 8, 5, 3, 7, 11, 13, 8, 13, 1, 9, 1, 6, 10, 6, 10, 9, 1, 15, 10, 6, 1, 9, 10, 6, 10, 15, 10, 9, 10, 15, 10, 15, 7, 5, 9, 9, 6, 11], extra: { ...metal, solid: false, light: 6 } },
  { slot: 44, name: 'telescope', faces: 'white_plastic', tiles: ['charcoal', 'charcoal', 'charcoal', 'white_plastic', 'brushed_steel', 'charcoal'], boxes: [4, 0, 7, 12, 1, 9, 7, 0, 4, 9, 1, 12, 7, 1, 7, 9, 9, 9, 6, 9, 2, 10, 13, 12, 5, 9, 0, 11, 14, 2, 7, 10, 12, 9, 12, 15], collide: [5, 0, 5, 11, 13, 11], extra: metal },
  // ---- 2026-12-28, the second lot: a beautiful home
  // hangs from the ceiling: a gold frame, strings of crystal beads
  { slot: 50, name: 'crystal_chandelier', faces: 'gold_panel', tiles: ['gold_panel', 'gold_panel', 'crystal_drop', 'crystal_drop', 'crystal_drop', 'crystal_drop', 'crystal_drop'], boxes: [7, 12, 7, 9, 16, 9, 2, 11, 2, 14, 12, 14, 3, 6, 3, 5, 11, 5, 11, 6, 3, 13, 11, 5, 3, 6, 11, 5, 11, 13, 11, 6, 11, 13, 11, 13, 6, 3, 6, 10, 11, 10], still: true, extra: { ...glass, light: 15, solid: false, support: 'ceiling' } },
  // a lamp that leans out over a sofa
  { slot: 51, name: 'arc_floor_lamp', faces: 'charcoal', tiles: ['black_marble', 'gold_panel', 'gold_panel', 'white_plastic', 'led_tube'], boxes: [5, 0, 0, 11, 2, 5, 7, 2, 1, 9, 15, 3, 7, 14, 3, 9, 15, 12, 5, 11, 9, 11, 14, 15, 6, 10, 10, 10, 11, 14], collide: [5, 0, 0, 11, 15, 5], extra: { ...metal, light: 14 } },
  { slot: 52, name: 'neon_heart', faces: 'neon_heart', boxes: [0, 0, 0, 16, 16, 1], extra: { ...glass, light: 11, solid: false } },
  { slot: 53, name: 'neon_palm', faces: 'neon_palm', boxes: [0, 0, 0, 16, 16, 1], extra: { ...glass, light: 11, solid: false } },
  { slot: 54, name: 'neon_bolt', faces: 'neon_bolt', boxes: [0, 0, 0, 16, 16, 1], extra: { ...glass, light: 11, solid: false } },
  // side by side: one long string across a garden or a terrace
  { slot: 55, name: 'string_lights', faces: 'string_lights', boxes: [0, 8, 7, 16, 16, 8], extra: { ...glass, light: 9, solid: false } },
  { slot: 56, name: 'monstera_plant', faces: 'white_plastic', boxes: [4, 0, 4, 12, 6, 12], still: true, extra: { ...soft, cross: { texture: 'monstera', inset: 0, y0: 4, y1: 16 } } },
  { slot: 57, name: 'cherry_bonsai', faces: 'charcoal', boxes: [2, 0, 4, 14, 3, 12], still: true, extra: { ...soft, cross: { texture: 'cherry_bonsai', inset: 0, y0: 2, y1: 16 } } },
  { slot: 58, name: 'orchid_vase', faces: 'gold_mosaic', boxes: [6, 0, 6, 10, 5, 10], still: true, extra: { ...soft, cross: { texture: 'orchid', inset: 1, y0: 4, y1: 16 } } },
  // two steps with nothing under them: up the wall of a modern house (as stairs: the high one away from you)
  { slot: 59, name: 'floating_stairs', faces: 'walnut_panel', boxes: [0, 6, 8, 16, 8, 16, 0, 14, 0, 16, 16, 8], extra: { ...wood, category: 'building' } },
  { slot: 60, name: 'led_stairs', label: 'LED Stairs', faces: 'white_plastic', tiles: ['white_plastic', 'led_tube', 'white_plastic', 'led_tube'], boxes: [0, 6, 8, 16, 8, 16, 1, 5, 9, 15, 6, 15, 0, 14, 0, 16, 16, 8, 1, 13, 1, 15, 14, 7], collide: [0, 6, 8, 16, 8, 16, 0, 14, 0, 16, 16, 8], extra: { ...stone, light: 10, category: 'building' } },
  // side by side: a bar with a line of light under its top
  { slot: 61, name: 'bar_counter', faces: 'walnut_panel', tiles: ['walnut_panel', 'led_tube', 'black_marble'], boxes: [0, 0, 3, 16, 13, 13, 0, 13, 4, 16, 14, 14, 0, 14, 1, 16, 16, 16], collide: [0, 0, 1, 16, 16, 16], extra: { ...wood, light: 8 } },
  { slot: 62, name: 'vanity_sink', faces: 'walnut_panel', tiles: ['walnut_panel', 'porcelain', 'porcelain', 'porcelain', 'porcelain', 'tub_water', 'gold_panel', 'gold_panel'], boxes: [0, 4, 0, 16, 11, 13, 3, 11, 3, 13, 14, 4, 3, 11, 11, 13, 14, 12, 3, 11, 4, 4, 14, 11, 12, 11, 4, 13, 14, 11, 4, 11, 4, 12, 13, 11, 7, 11, 1, 9, 16, 2, 7, 15, 2, 9, 16, 6], collide: [0, 4, 0, 16, 14, 13], extra: { ...stone } },
  { slot: 63, name: 'wall_oven', faces: { front: 'oven_front', side: 'charcoal' }, boxes: [0, 0, 1, 16, 16, 16], extra: { ...metal, light: 7 } },
  // ---- a studio
  { slot: 64, name: 'rgb_gaming_pc', label: 'RGB Gaming PC', faces: 'gaming_pc', tiles: ['gaming_pc', 'charcoal'], boxes: [4, 0, 2, 12, 15, 14, 4, 15, 2, 12, 16, 14], extra: { ...metal, light: 9 } },
  { slot: 65, name: 'curved_monitor', faces: 'charcoal', tiles: ['charcoal', 'charcoal', 'video_wall', 'video_wall', 'video_wall'], boxes: [5, 0, 5, 11, 1, 10, 7, 1, 6, 9, 5, 7, 3, 4, 6, 13, 13, 7, 0, 4, 7, 3, 13, 8, 13, 4, 7, 16, 13, 8], collide: [0, 0, 5, 16, 13, 9], extra: { ...metal, light: 9 } },
  { slot: 66, name: 'hologram_globe', faces: 'charcoal', tiles: ['charcoal', 'led_tube'], boxes: [4, 0, 4, 12, 2, 12, 5, 2, 5, 11, 3, 11], still: true, extra: { ...metal, light: 12, cross: { texture: 'holo_globe', inset: 2, y0: 3, y1: 16 } } },
  { slot: 67, name: 'lava_lamp', faces: 'lava_lamp', tiles: ['brushed_steel', 'lava_lamp', 'brushed_steel'], boxes: [5, 0, 5, 11, 3, 11, 6, 3, 6, 10, 12, 10, 7, 12, 7, 9, 14, 9], still: true, extra: { ...glass, light: 11 } },
  // ---- a garden, a rooftop
  // three bowls, water running over
  { slot: 68, name: 'marble_fountain', faces: 'gold_vein_marble', tiles: ['gold_vein_marble', 'gold_vein_marble', 'gold_vein_marble', 'gold_vein_marble', 'tub_water', 'gold_vein_marble', 'gold_vein_marble', 'tub_water', 'water_wall', 'water_wall', 'water_wall'], boxes: [0, 0, 0, 16, 5, 2, 0, 0, 14, 16, 5, 16, 0, 0, 2, 2, 5, 14, 14, 0, 2, 16, 5, 14, 2, 0, 2, 14, 4, 14, 6, 4, 6, 10, 9, 10, 4, 9, 4, 12, 11, 12, 5, 11, 5, 11, 12, 11, 7, 12, 7, 9, 16, 9, 3, 4, 7, 4, 11, 9, 12, 4, 7, 13, 11, 9], collide: [0, 0, 0, 16, 5, 16, 4, 5, 4, 12, 12, 12], still: true, extra: { ...stone, light: 6 } },
  { slot: 69, name: 'bbq_grill', label: 'BBQ Grill', faces: 'charcoal', tiles: ['charcoal', 'charcoal', 'charcoal', 'charcoal', 'charcoal', 'brushed_steel', 'light_wood_slats', 'light_wood_slats'], boxes: [3, 0, 4, 4, 9, 5, 12, 0, 4, 13, 9, 5, 3, 0, 11, 4, 9, 12, 12, 0, 11, 13, 9, 12, 2, 9, 3, 14, 12, 13, 2, 12, 3, 14, 15, 9, 0, 10, 4, 2, 11, 12, 14, 10, 4, 16, 11, 12], collide: [0, 0, 3, 16, 12, 13], extra: metal },
  { slot: 70, name: 'balloon_dog', faces: 'balloon', boxes: [5, 0, 3, 7, 5, 5, 9, 0, 3, 11, 5, 5, 5, 0, 10, 7, 5, 12, 9, 0, 10, 11, 5, 12, 5, 5, 3, 11, 9, 12, 6, 9, 10, 10, 11, 13, 5, 11, 9, 11, 15, 14, 6, 11, 14, 10, 13, 16, 4, 13, 8, 6, 16, 10, 10, 13, 8, 12, 16, 10, 7, 9, 2, 9, 13, 4], collide: [5, 0, 2, 11, 15, 15], extra: { ...stone } },
  // a roof of beams over a terrace: side by side, the beams run on
  { slot: 71, name: 'pergola_roof', faces: 'dark_wood_cladding', tiles: ['light_wood_slats', 'light_wood_slats', 'dark_wood_cladding', 'dark_wood_cladding', 'dark_wood_cladding', 'dark_wood_cladding'], boxes: [1, 11, 0, 3, 14, 16, 13, 11, 0, 15, 14, 16, 0, 14, 1, 16, 16, 3, 0, 14, 5, 16, 16, 7, 0, 14, 9, 16, 16, 11, 0, 14, 13, 16, 16, 15], collide: [0, 13, 0, 16, 16, 16], extra: { ...wood, category: 'building' } },
  { slot: 72, name: 'gold_sculpture', faces: 'gold_panel', tiles: ['black_marble', 'gold_panel', 'gold_panel', 'gold_panel', 'gold_panel'], boxes: [3, 0, 3, 13, 3, 13, 5, 3, 5, 11, 6, 11, 6, 6, 4, 12, 9, 10, 4, 9, 6, 10, 12, 12, 6, 12, 5, 10, 16, 9], collide: [3, 0, 3, 13, 16, 13], extra: metal }
]
/** a balcony's railing of steel cables: joins up like panes of glass */
const CABLE_RAILING: BlockData = { id: THING_BASE + 45 * 4, name: 'cable_railing', faces: cube('cable_railing'), ...shaped, shape: { kind: 'pane' }, ...metal, category: 'building' }

/** stairs and slabs of whole blocks made here (their textures: no tile more) */
const SET_BASE = 8156
const SETS: [string, Partial<BlockData>][] = [
  ['microcement', stone],
  ['walnut_panel', wood],
  ['gold_vein_marble', stone]
]
const setBlocks = (): BlockData[] =>
  SETS.flatMap(([name, extra], si): BlockData[] => {
    const at = SET_BASE + si * 11
    const look = { faces: cube(name), ...extra, category: 'building' as const }
    const out: BlockData[] = []
    for (let facing = 0; facing < 4; facing++)
      for (let top = 0; top < 2; top++) out.push({ id: at + facing * 2 + top, name: `${name}_stairs`, ...look, ...shaped, shape: { kind: 'stairs', facing, top: top === 1 } })
    out.push({ id: at + 8, name: `${name}_slab`, ...look, ...shaped, shape: { kind: 'slab' }, merge: at + 10 })
    out.push({ id: at + 9, name: `${name}_slab`, ...look, ...shaped, shape: { kind: 'slab', top: true }, merge: at + 10 })
    out.push({ id: at + 10, name: `${name}_double_slab`, ...look, item: false, loot: null })
    return out
  })
const thingBlocks = (): BlockData[] => THINGS.flatMap(t => lookBlocks(THING_BASE + t.slot * 4, t.name, t, t.label ? { label: t.label } : {}))

export const NEW_BLOCKS: BlockData[] = [...materialBlocks(), ...doorBlocks(), ...kindBlocks(), ...cubeBlocks(), ...thingBlocks(), CABLE_RAILING, ...setBlocks()]

/** the creative inventory's New tab, in this order: the newest, whole blocks, things, then every colour of each kind */
export const NEW_ITEMS: string[] = [
  ...CUBES.filter(c => c[0] >= 224).map(c => c[1]),
  ...THINGS.filter(t => t.slot >= 50).map(t => t.name),
  ...SETS.flatMap(([name]) => [`${name}_stairs`, `${name}_slab`]),
  ...CUBES.filter(c => c[0] >= 22 && c[0] < 224).map(c => c[1]),
  CABLE_RAILING.name,
  ...THINGS.filter(t => t.slot >= 29 && t.slot < 50).map(t => t.name),
  ...CUBES.filter(c => c[0] < 22).map(c => c[1]),
  ...THINGS.filter(t => t.slot < 29).map(t => t.name),
  ...KINDS.flatMap(k => COLORS.map(c => `${c}_${k.name}`)),
  ...COLORS.map(c => `${c}_modern_door`),
  ...MATERIALS.flatMap(m => [
    ...COLORS.map(c => `${c}_${m.block}`),
    ...COLORS.map(c => `${c}_${m.prefix}_stairs`),
    ...COLORS.map(c => `${c}_${m.prefix}_slab`),
    ...(m.wall ? COLORS.map(c => `${c}_${m.prefix}_wall`) : [])
  ])
]
