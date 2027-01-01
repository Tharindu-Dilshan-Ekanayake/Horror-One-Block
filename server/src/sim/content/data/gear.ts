/**
 * What makes the One Block horror easier to live in: the airdrop's crate and the flare that calls one,
 * the turret, and the build kits (a floor, a bridge, a fence, a hut, a tower put up in one press).
 * Rules: sim/gear.ts, sim/buildkits.ts.
 */
import { B, RENDER_SHAPE } from '../ids.ts'
import type { BlockData, ItemData, LootTable, RecipeData } from '../types.ts'

export const FLARE = 'flare'
export const TURRET = 'turret'
export const KIT_ITEMS = ['kit_floor', 'kit_bridge', 'kit_fence', 'kit_shelter', 'kit_tower'] as const
export type BuildKit = (typeof KIT_ITEMS)[number]
export const buildKitOf = (id: string | null | undefined): BuildKit | null => (id && (KIT_ITEMS as readonly string[]).includes(id) ? (id as BuildKit) : null)

/** what each kit puts up, in a few words (the hint while it is held) */
export const KIT_WORDS: Record<BuildKit, string> = {
  kit_floor: 'A 5 x 5 floor in front of you',
  kit_bridge: 'A bridge, 10 blocks long',
  kit_fence: 'A fenced yard round you, with a gate',
  kit_shelter: 'A hut round you, with a door and a light',
  kit_tower: 'A tower with a ladder, in front of you'
}

export const GEAR_ITEMS: ItemData[] = [
  { id: FLARE, name: 'Airdrop Flare', category: 'combat', stack: 16, use: 'open' },
  { id: 'kit_floor', name: 'Floor Kit', category: 'building', stack: 16, use: 'open' },
  { id: 'kit_bridge', name: 'Bridge Kit', category: 'building', stack: 16, use: 'open' },
  { id: 'kit_fence', name: 'Fence Kit', category: 'building', stack: 16, use: 'open' },
  { id: 'kit_shelter', name: 'Hut Kit', category: 'building', stack: 16, use: 'open' },
  { id: 'kit_tower', name: 'Tower Kit', category: 'building', stack: 16, use: 'open' }
]

export const GEAR_BLOCKS: BlockData[] = [
  // (its head turns: drawn by the browser, client horror/gear.ts)
  {
    id: B.turret, name: TURRET, faces: Array(6).fill('turret_base'), render: RENDER_SHAPE, opaque: false, lightOpacity: 0, hardness: 0.8, sound: 'stone', category: 'combat', label: 'Turret',
    shape: { kind: 'boxes' }, boxes: [2, 0, 2, 14, 3, 14, 4, 3, 4, 12, 5, 12, 6, 5, 6, 10, 9, 10], collide: [2, 0, 2, 14, 15, 14], support: 'solid'
  },
  { id: B.supply_crate, name: 'supply_crate', faces: ['crate_side', 'crate_side', 'crate_top', 'crate_top', 'crate_side', 'crate_side'], light: 9, hardness: 0.5, sound: 'wood', loot: null, item: false }
]

export const GEAR_RECIPES: RecipeData[] = [
  { id: TURRET, type: 'shaped', pattern: ['III', ' I ', 'P P'], key: { I: 'iron_ingot', P: '#planks' }, result: { item: TURRET } },
  { id: 'kit_floor', type: 'shapeless', ingredients: ['#logs', '#logs', 'stick'], result: { item: 'kit_floor' } },
  { id: 'kit_bridge', type: 'shapeless', ingredients: ['#logs', '#logs', 'stick', 'stick'], result: { item: 'kit_bridge' } },
  { id: 'kit_fence', type: 'shapeless', ingredients: ['#logs', '#logs', '#logs', 'torch'], result: { item: 'kit_fence' } },
  { id: 'kit_shelter', type: 'shapeless', ingredients: ['#logs', '#logs', '#logs', '#logs', '#logs', 'torch'], result: { item: 'kit_shelter' } },
  { id: 'kit_tower', type: 'shapeless', ingredients: ['cobblestone', 'cobblestone', 'cobblestone', 'cobblestone', '#logs', '#logs', 'torch'], result: { item: 'kit_tower' } }
]

/** what an airdrop holds, by the day it comes: 1 and 2, 3 to 5, later */
export const AIRDROP_LOOT: LootTable[] = [
  {
    id: 'airdrop/1',
    entries: [
      { item: 'pistol', chance: 0.5, pool: 'gun' }, { item: 'smg', chance: 0.4, pool: 'gun' }, { item: 'shotgun', pool: 'gun' }, { item: 'ammo', min: 32, max: 48 },
      { item: 'oak_planks', min: 48, max: 64 }, { item: 'kit_shelter', chance: 0.4, pool: 'kit' }, { item: 'kit_fence', chance: 0.5, pool: 'kit' }, { item: 'kit_floor', min: 2, max: 2, pool: 'kit' },
      { item: 'cooked_beef', min: 4, max: 8 }, { item: 'torch', min: 12, max: 20 }, { item: 'medkit' }, { item: TURRET, chance: 0.35 }
    ]
  },
  {
    id: 'airdrop/2',
    entries: [
      { item: TURRET, chance: 0.6 }, { item: 'rifle', chance: 0.25, pool: 'gun' }, { item: 'smg', chance: 0.5, pool: 'gun' }, { item: 'shotgun', pool: 'gun' }, { item: 'ammo', min: 48, max: 64 },
      { item: 'cobblestone', min: 48, max: 64 }, { item: 'kit_tower', chance: 0.4, pool: 'kit' }, { item: 'kit_shelter', chance: 0.4, pool: 'kit' }, { item: 'kit_bridge', min: 2, max: 2, pool: 'kit' },
      { item: 'iron_ingot', min: 8, max: 14 }, { item: 'medkit', min: 1, max: 2 }, { item: 'cooked_beef', min: 6, max: 10 }, { item: FLARE, chance: 0.2 }
    ]
  },
  {
    id: 'airdrop/3',
    entries: [
      { item: TURRET, min: 1, max: 2 }, { item: 'heavy_gun', chance: 0.12, pool: 'gun' }, { item: 'sniper', chance: 0.35, pool: 'gun' }, { item: 'rifle', pool: 'gun' }, { item: 'ammo', min: 64, max: 64 }, { item: 'ammo', min: 32, max: 64 },
      { item: 'stone_bricks', min: 48, max: 64 }, { item: 'kit_tower', chance: 0.5, pool: 'kit' }, { item: 'kit_shelter', min: 1, max: 2, pool: 'kit' },
      { item: 'diamond', min: 1, max: 3 }, { item: 'iron_chestplate', chance: 0.5, enchant: 12 }, { item: 'medkit', min: 2, max: 3 }, { item: 'gilded_apple', chance: 0.4 }, { item: FLARE, chance: 0.3 }
    ]
  }
]
export const airdropTable = (day: number) => (day <= 2 ? 'airdrop/1' : day <= 5 ? 'airdrop/2' : 'airdrop/3')

/** what everybody begins a horror world with (once in each world) */
export const STARTER: [item: string, count: number][] = [['kit_floor', 1], ['wooden_pickaxe', 1], ['torch', 6], ['bread', 4]]
