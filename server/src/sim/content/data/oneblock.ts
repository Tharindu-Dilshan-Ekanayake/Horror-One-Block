/**
 * One Block mode (sim/oneblock.ts): the phases an island's block goes through, by blocks broken.
 * Each phase: what the block turns into (weighted), the creatures that now and then come with it,
 * how often a chest comes instead (and its loot table), and the wave of monsters as it begins. Its
 * chest table also fills the reward chest put beside the block as the phase before it is finished.
 * Names are block and item names; creatures are MobType names. Checked by oneBlockProblems().
 */
import type { LootTable } from '../types.ts'

export type OneBlockPhase = {
  id: string
  name: string
  /** the panel's accent colour */
  color: string
  /** blocks broken to finish it */
  length: number
  /** what the block turns into: [block name, weight] */
  blocks: [string, number][]
  /** the first few blocks in order ('chest': a chest of its loot); the tutorial's sure start */
  opening?: string[]
  /** creatures that come with a new block now and then: [mob type, weight], and the chance per break */
  mobs?: [string, number][]
  mobChance?: number
  /** a chest instead of a block: the chance per break, and its loot table */
  chestChance: number
  chest: string
  /** monsters that come as the phase begins: [mob type, count] (a shelter helps) */
  wave?: [string, number][]
  /** the block the phase begins with (as the one before it is finished; else one of its own) */
  first?: string
  /** the words floating over the block as the phase begins: what it brings */
  tagline: string
  /**
   * the island's look in this phase (browser only): the sky and fog drawn towards `tint` by `k` (0..1),
   * flakes of colour `flakes` drifting down (snow, petals, ash, spores; `amount` 0..1), `dry`: no rain
   */
  look?: { tint: string; k: number; flakes?: string; amount?: number; dry?: boolean }
}

/**
 * A chest from the block is common, rare or epic: the chance of a rare one and of an epic one (the rest
 * are common). A common chest holds one roll of its phase's loot; a rare one two rolls and the rare
 * table on top, an epic one three rolls and the epic table (sim/oneblock.ts CHEST_ROLLS).
 */
export const ONEBLOCK_CHEST_ODDS = { rare: 0.18, epic: 0.05 }

export const ONEBLOCK_PHASES: OneBlockPhase[] = [
  {
    id: 'clearing',
    name: 'The Clearing',
    color: '#7ed957',
    length: 35,
    // wood first (a crafting table, wooden tools), then stone enough for a stone pickaxe and the first chest
    opening: ['oak_log', 'dirt', 'oak_log', 'grass_block', 'oak_log', 'oak_leaves', 'oak_log', 'cobblestone', 'chest', 'cobblestone', 'oak_log', 'lucky_block', 'cobblestone'],
    blocks: [['grass_block', 24], ['dirt', 20], ['oak_log', 28], ['oak_planks', 10], ['oak_leaves', 12], ['cobblestone', 12], ['pumpkin', 1.5], ['white_wool', 1.5], ['lucky_block', 7]],
    mobs: [['cow', 2], ['pig', 2], ['sheep', 3], ['chicken', 3]],
    mobChance: 1 / 9,
    chestChance: 1 / 30,
    chest: 'oneblock/starter',
    tagline: 'Break your block. Build. Night is coming'
  },
  {
    id: 'quarry',
    name: 'The Quarry',
    color: '#a7b0bd',
    length: 75,
    blocks: [
      ['stone', 30], ['cobblestone', 14], ['gravel', 7], ['granite', 5], ['marble', 3], ['coal_ore', 16], ['oak_log', 9],
      ['lucky_block', 6],
      ['dirt', 8], ['copper_ore', 4], ['iron_ore', 3], ['clay', 3], ['moss_block', 2]
    ],
    mobs: [['chicken', 2], ['cow', 1], ['pig', 1], ['cat', 1], ['zombie', 0.6]],
    mobChance: 1 / 18,
    chestChance: 1 / 28,
    chest: 'oneblock/quarry',
    first: 'stone',
    tagline: 'Stone and coal. Light every edge',
    look: { tint: '#7d8794', k: 0.18 }
  },
  {
    id: 'mine',
    name: 'The Old Mine',
    color: '#c98b52',
    length: 125,
    blocks: [
      ['stone', 26], ['cobblestone', 10], ['iron_ore', 13], ['copper_ore', 10], ['coal_ore', 10], ['oak_log', 8], ['oak_planks', 5],
      ['lucky_block', 6],
      ['gravel', 5], ['tin_ore', 4], ['azurite_ore', 3], ['glimmer_ore', 2], ['basalt', 4], ['diamond_ore', 0.4]
    ],
    mobs: [['zombie', 2], ['spider', 2], ['skeleton', 1], ['wolf', 1], ['sheep', 1]],
    mobChance: 1 / 24,
    chestChance: 1 / 28,
    chest: 'oneblock/deep',
    wave: [['zombie', 2], ['spider', 1]],
    first: 'iron_ore',
    tagline: 'Iron. And somebody who never left',
    look: { tint: '#5d5348', k: 0.3 }
  },
  {
    id: 'bones',
    name: 'Bone Desert',
    color: '#ffb74d',
    length: 200,
    blocks: [
      ['sand', 24], ['sandstone', 14], ['red_sand', 8], ['bone_block', 5], ['terracotta', 6], ['gold_ore', 5], ['copper_ore', 7],
      ['lucky_block', 6],
      ['iron_ore', 6], ['coal_ore', 6], ['cactus', 1.5], ['oak_log', 6], ['dirt', 5], ['ruby_ore', 0.6]
    ],
    mobs: [['mummy', 3], ['horse', 1], ['chicken', 1]],
    mobChance: 1 / 24,
    chestChance: 1 / 28,
    chest: 'oneblock/sands',
    wave: [['mummy', 3], ['skeleton', 1]],
    first: 'sand',
    tagline: 'The sand moves when you look away',
    look: { tint: '#d9a860', k: 0.4, dry: true }
  },
  {
    id: 'gold',
    name: 'The Gold Mine',
    color: '#ffd54a',
    length: 350,
    blocks: [
      ['stone', 26], ['basalt', 8], ['gold_ore', 11], ['iron_ore', 9], ['coal_ore', 8], ['copper_ore', 6], ['glimmer_ore', 3], ['azurite_ore', 3],
      ['lucky_block', 6],
      ['ruby_ore', 1.6], ['diamond_ore', 1.4], ['oak_log', 6], ['spruce_log', 4], ['cobblestone', 8], ['gravel', 3]
    ],
    mobs: [['zombie', 3], ['spider', 2], ['skeleton', 2], ['boomer', 1], ['mimic', 1], ['cow', 1]],
    mobChance: 1 / 22,
    chestChance: 1 / 26,
    chest: 'oneblock/gold',
    wave: [['zombie', 3], ['crawler', 1]],
    first: 'gold_ore',
    tagline: 'Greed wakes them up',
    look: { tint: '#6b5a2a', k: 0.32 }
  },
  {
    id: 'marsh',
    name: 'Rotting Marsh',
    color: '#8fbf6a',
    length: 200,
    blocks: [
      ['mud', 18], ['packed_mud', 8], ['clay', 8], ['willow_log', 15], ['willow_leaves', 6], ['moss_block', 8], ['melon', 3], ['pumpkin', 3],
      ['lucky_block', 6],
      ['dirt', 8], ['grass_block', 5], ['iron_ore', 5], ['gold_ore', 2]
    ],
    mobs: [['gloop', 3], ['hag', 0.6], ['pig', 1], ['chicken', 1]],
    mobChance: 1 / 20,
    chestChance: 1 / 28,
    chest: 'oneblock/marsh',
    wave: [['gloop', 2], ['hag', 1]],
    first: 'mud',
    tagline: 'It smells of everyone who came before',
    look: { tint: '#5f7546', k: 0.45, flakes: '#d4f08c', amount: 0.14 }
  },
  {
    id: 'frost',
    name: 'Frozen Grave',
    color: '#9fe3ff',
    length: 200,
    blocks: [
      ['snow_block', 20], ['packed_ice', 10], ['spruce_log', 15], ['spruce_leaves', 6], ['stone', 12], ['cobblestone', 6], ['coal_ore', 7],
      ['lucky_block', 6],
      ['iron_ore', 7], ['bone_block', 3], ['diamond_ore', 1.2]
    ],
    mobs: [['frost_skeleton', 2], ['wolf', 2], ['deer', 1]],
    mobChance: 1 / 20,
    chestChance: 1 / 28,
    chest: 'oneblock/frost',
    wave: [['frost_skeleton', 3], ['shroud', 1]],
    first: 'snow_block',
    tagline: 'The ice is thin and the hands are cold',
    look: { tint: '#c4dff2', k: 0.42, flakes: '#ffffff', amount: 0.45 }
  },
  {
    id: 'crypt',
    name: 'The Crypt',
    color: '#b39ddb',
    length: 250,
    blocks: [
      ['mossy_cobblestone', 18], ['cobblestone', 12], ['mossy_stone_bricks', 10], ['cracked_stone_bricks', 8], ['stone_bricks', 10],
      ['lucky_block', 6],
      ['chiseled_stone_bricks', 3], ['bone_block', 6], ['iron_ore', 6], ['gold_ore', 4], ['coal_ore', 5], ['diamond_ore', 1.4]
    ],
    mobs: [['zombie', 3], ['skeleton', 3], ['spider', 2], ['mimic', 1.5], ['crawler', 1]],
    mobChance: 1 / 14,
    chestChance: 1 / 18,
    chest: 'oneblock/crypt',
    wave: [['skeleton', 2], ['zombie', 2], ['crawler', 2]],
    first: 'mossy_cobblestone',
    tagline: 'Rich chests. Some of them have teeth',
    look: { tint: '#4a3f5e', k: 0.5 }
  },
  {
    id: 'cinder',
    name: 'The Burning Below',
    color: '#ff7043',
    length: 250,
    blocks: [
      ['cinderstone', 30], ['ember_sand', 12], ['cinder_bricks', 6], ['charstalk_stem', 8], ['glowcap', 4], ['sunquartz_ore', 8],
      ['lucky_block', 6],
      ['ember_moss', 4], ['obsidian', 2], ['gold_ore', 4]
    ],
    mobs: [['ember_gloop', 2], ['ashen_husk', 2], ['cinderwisp', 1]],
    mobChance: 1 / 18,
    chestChance: 1 / 26,
    chest: 'oneblock/cinder',
    wave: [['ember_gloop', 2], ['ashen_husk', 2], ['cinderwisp', 1]],
    first: 'cinderstone',
    tagline: 'The way down was always open',
    look: { tint: '#a03a20', k: 0.55, flakes: '#c9a493', amount: 0.4, dry: true }
  },
  {
    id: 'nothing',
    name: 'The Nothing',
    color: '#ce93d8',
    length: 250,
    blocks: [['driftstone', 34], ['driftstone_bricks', 10], ['obsidian', 10], ['diamond_ore', 1.5], ['wyrm_egg', 0.15], ['lucky_block', 4]],
    mobs: [['voidstalker', 1], ['shroud', 1.5], ['crawler', 1]],
    mobChance: 1 / 16,
    chestChance: 1 / 26,
    chest: 'oneblock/drift',
    wave: [['voidstalker', 2], ['shroud', 2]],
    first: 'driftstone',
    tagline: 'It has been watching since your first block',
    look: { tint: '#3d2466', k: 0.62, flakes: '#d6b4ff', amount: 0.2, dry: true }
  }
]

/** the boss stage after the last phase: the Drift's blocks while the Void Wyrm circles the island */
export const ONEBLOCK_WYRM_STAGE = {
  id: 'wyrm',
  name: 'The Wyrm Wakes',
  color: '#e040fb',
  tagline: 'The Void Wyrm circles. Bring it down!',
  look: { tint: '#6a2a8a', k: 0.65, flakes: '#e8a8ff', amount: 0.3, dry: true }
}

/** the chests' loot (rolled once, when the chest comes) */
export const ONEBLOCK_LOOT: LootTable[] = [
  // the chests of the islands round the players' blocks (sim/sideisles.ts)
  {
    id: 'horror/meadow',
    entries: [
      { item: 'wheat_seeds', min: 6, max: 10 }, { item: 'wheat', min: 4, max: 8 }, { item: 'carrot', min: 2, max: 5 }, { item: 'shears', chance: 0.7 },
      { item: 'bucket', chance: 0.8 }, { item: 'saddle', chance: 0.5 }, { item: 'apple', min: 2, max: 5 }, { item: 'bone', min: 2, max: 5 }, { item: 'bone_meal', min: 3, max: 8 }
    ]
  },
  {
    id: 'horror/grove',
    entries: [
      { item: 'pistol', chance: 0.12 }, { item: 'ammo', min: 8, max: 16, chance: 0.5 },
      { item: 'oak_sapling', min: 1, max: 3 }, { item: 'bread', min: 1, max: 3 }, { item: 'torch', min: 4, max: 10 }, { item: 'iron_ingot', min: 1, max: 4, chance: 0.6 },
      { item: 'string', min: 2, max: 4, chance: 0.5 }, { item: 'arrow', min: 6, max: 12, chance: 0.5 }, { item: 'bow', chance: 0.35 }, { item: 'gilded_apple', chance: 0.12 }
    ]
  },
  {
    id: 'horror/graves',
    entries: [
      { item: 'pistol', chance: 0.35 }, { item: 'ammo', min: 12, max: 30, chance: 0.8 },
      { item: 'bone', min: 3, max: 8 }, { item: 'iron_sword', chance: 0.4, enchant: 10, pool: 'gear' }, { item: 'iron_helmet', chance: 0.3, pool: 'gear' }, { item: 'shield', chance: 0.4 },
      { item: 'gold_ingot', min: 1, max: 5, chance: 0.6 }, { item: 'lantern', min: 1, max: 3, chance: 0.7 }, { item: 'potion_healing', chance: 0.5 }, { item: 'book', chance: 0.3, enchant: 16 }
    ]
  },
  {
    id: 'horror/fort',
    entries: [
      { item: 'rifle', chance: 0.2, pool: 'gun' }, { item: 'shotgun', chance: 0.6, pool: 'gun' }, { item: 'ammo', min: 30, max: 60 }, { item: 'medkit', chance: 0.6 },
      { item: 'diamond', min: 1, max: 4 }, { item: 'gold_ingot', min: 4, max: 10 }, { item: 'lava_bucket', chance: 0.6 }, { item: 'obsidian', min: 2, max: 6 },
      { item: 'iron_chestplate', chance: 0.5, enchant: 18, pool: 'gear' }, { item: 'diamond_sword', chance: 0.25, enchant: 18, pool: 'gear' }, { item: 'potion_fire_ward', chance: 0.6 }, { item: 'gilded_apple', chance: 0.4 }
    ]
  },
  {
    id: 'horror/temple',
    entries: [
      { item: 'void_ray', chance: 0.06, pool: 'gun' }, { item: 'heavy_gun', chance: 0.2, pool: 'gun' }, { item: 'sniper', chance: 0.4, pool: 'gun' }, { item: 'ammo', min: 40, max: 64 },
      { item: 'void_pearl', min: 2, max: 5 }, { item: 'diamond', min: 2, max: 6 }, { item: 'glider_wings', chance: 0.35 }, { item: 'diamond_pickaxe', chance: 0.4, enchant: 24, pool: 'gear' },
      { item: 'diamond_chestplate', chance: 0.3, enchant: 22, pool: 'gear' }, { item: 'gilded_apple', min: 1, max: 2 }, { item: 'book', enchant: 28 }
    ]
  },
  // what the horror's own monsters drop
  { id: 'mobs/crawler', entries: [{ item: 'bone', min: 1, max: 3 }, { item: 'string', min: 0, max: 2 }, { item: 'iron_ingot', chance: 0.15 }] },
  { id: 'mobs/watcher', entries: [{ item: 'void_pearl', min: 1, max: 2 }, { item: 'leather', min: 1, max: 3 }, { item: 'diamond', chance: 0.4 }] },
  { id: 'mobs/shroud', entries: [{ item: 'string', min: 1, max: 4 }, { item: 'glimmer_dust', min: 1, max: 3, chance: 0.7 }, { item: 'feather', min: 0, max: 2 }] },
  { id: 'mobs/double', entries: [{ item: 'ammo', min: 8, max: 20 }, { item: 'bread', min: 1, max: 3 }, { item: 'medkit', chance: 0.4 }, { item: 'lucky_gun', chance: 0.25 }] },
  { id: 'mobs/mimic', entries: [{ item: 'gold_ingot', min: 1, max: 4 }, { item: 'iron_ingot', min: 1, max: 4 }, { item: 'diamond', chance: 0.3 }, { item: 'bread', min: 1, max: 3 }] },
  {
    id: 'oneblock/quarry',
    entries: [
      { item: 'water_bucket', chance: 0.7 }, { item: 'torch', min: 6, max: 12 }, { item: 'bread', min: 2, max: 4 }, { item: 'chest', chance: 0.4 }, { item: 'coal', min: 2, max: 6 },
      { item: 'oak_sapling', min: 1, max: 2, chance: 0.6 }, { item: 'wheat_seeds', min: 2, max: 5, chance: 0.6 }, { item: 'carrot', min: 1, max: 2, chance: 0.4 }, { item: 'egg', min: 1, max: 3, chance: 0.4 },
      { item: 'bone_meal', min: 2, max: 5, chance: 0.5 }, { item: 'leather_chestplate', chance: 0.2 }
    ]
  },
  {
    id: 'oneblock/gold',
    entries: [
      { item: 'shotgun', chance: 0.1, pool: 'gun' }, { item: 'smg', chance: 0.1, pool: 'gun' }, { item: 'ammo', min: 12, max: 30, chance: 0.5 }, { item: 'medkit', chance: 0.25 },
      { item: 'gold_ingot', min: 2, max: 6, chance: 0.7 }, { item: 'iron_ingot', min: 2, max: 6, chance: 0.6 }, { item: 'diamond', min: 1, max: 2, chance: 0.25 }, { item: 'golden_sword', chance: 0.2, enchant: 18, pool: 'gear' },
      { item: 'iron_pickaxe', chance: 0.25, enchant: 16, pool: 'gear' }, { item: 'iron_leggings', chance: 0.2, pool: 'gear' }, { item: 'gilded_apple', chance: 0.15 }, { item: 'arrow', min: 6, max: 14, chance: 0.5 },
      { item: 'book', chance: 0.25, enchant: 18 }, { item: 'cooked_beef', min: 1, max: 4, chance: 0.5 }
    ]
  },
  {
    id: 'oneblock/starter',
    entries: [
      { item: 'oak_sapling', min: 1, max: 2 },
      { item: 'wheat_seeds', min: 2, max: 4 },
      { item: 'bread', min: 2, max: 3 },
      { item: 'water_bucket' },
      { item: 'torch', min: 2, max: 4 },
      { item: 'bone_meal', min: 2, max: 4, chance: 0.6 }
    ]
  },
  {
    id: 'oneblock/grass',
    entries: [
      { item: 'oak_sapling', min: 1, max: 2, chance: 0.5, pool: 'sapling' },
      { item: 'birch_sapling', min: 1, max: 2, chance: 0.5, pool: 'sapling' },
      { item: 'wheat_seeds', min: 2, max: 5, chance: 0.6 },
      { item: 'beetroot_seeds', min: 1, max: 3, chance: 0.35 },
      { item: 'pumpkin_seeds', min: 1, max: 2, chance: 0.25, pool: 'gourd' },
      { item: 'melon_seeds', min: 1, max: 2, chance: 0.25, pool: 'gourd' },
      { item: 'carrot', min: 1, max: 3, chance: 0.3 },
      { item: 'potato', min: 1, max: 3, chance: 0.3 },
      { item: 'bread', min: 1, max: 3, chance: 0.5 },
      { item: 'bone_meal', min: 2, max: 5, chance: 0.45 },
      { item: 'water_bucket', chance: 0.2 },
      { item: 'string', min: 1, max: 3, chance: 0.3 },
      { item: 'leather', min: 1, max: 2, chance: 0.25 },
      { item: 'torch', min: 2, max: 6, chance: 0.4 }
    ]
  },
  {
    id: 'oneblock/deep',
    entries: [
      { item: 'pistol', chance: 0.14 }, { item: 'ammo', min: 8, max: 20, chance: 0.35 },
      { item: 'iron_ingot', min: 1, max: 4, chance: 0.6 },
      { item: 'coal', min: 3, max: 8, chance: 0.7 },
      { item: 'torch', min: 4, max: 10, chance: 0.6 },
      { item: 'raw_copper', min: 2, max: 5, chance: 0.4 },
      { item: 'bucket', chance: 0.3 },
      { item: 'bread', min: 1, max: 3, chance: 0.4 },
      { item: 'stone_pickaxe', chance: 0.35, pool: 'pick' },
      { item: 'iron_pickaxe', chance: 0.12, pool: 'pick', enchant: 10 },
      { item: 'diamond', chance: 0.06 }
    ]
  },
  {
    id: 'oneblock/frost',
    entries: [
      { item: 'spruce_sapling', min: 1, max: 3, chance: 0.6, pool: 'sapling' },
      { item: 'redwood_sapling', min: 1, max: 2, chance: 0.5, pool: 'sapling' },
      { item: 'cooked_venison', min: 1, max: 3, chance: 0.6 },
      { item: 'leather', min: 1, max: 3, chance: 0.4 },
      { item: 'iron_ingot', min: 1, max: 3, chance: 0.4 },
      { item: 'arrow', min: 4, max: 10, chance: 0.4 },
      { item: 'bow', chance: 0.2, enchant: 12 },
      { item: 'leather_boots', chance: 0.2, pool: 'armour' },
      { item: 'leather_helmet', chance: 0.2, pool: 'armour' }
    ]
  },
  {
    id: 'oneblock/ocean',
    entries: [
      { item: 'palm_sapling', min: 1, max: 2, chance: 0.6 },
      { item: 'reeds', min: 1, max: 3, chance: 0.5 },
      { item: 'water_bucket', chance: 0.35 },
      { item: 'coconut', min: 1, max: 3, chance: 0.5 },
      { item: 'clay_ball', min: 2, max: 6, chance: 0.4 },
      { item: 'gold_ingot', min: 1, max: 3, chance: 0.3 },
      { item: 'tidestone', min: 2, max: 6, chance: 0.3 },
      { item: 'cactus', chance: 0.2 }
    ]
  },
  {
    id: 'oneblock/grove',
    entries: [
      { item: 'jacaranda_sapling', min: 1, max: 2, chance: 0.6, pool: 'sapling' },
      { item: 'maple_sapling', min: 1, max: 2, chance: 0.4, pool: 'sapling' },
      { item: 'melon_seeds', min: 1, max: 3, chance: 0.45 },
      { item: 'pumpkin_seeds', min: 1, max: 3, chance: 0.35 },
      { item: 'blueberries', min: 2, max: 5, chance: 0.5 },
      { item: 'apple', min: 1, max: 3, chance: 0.4 },
      { item: 'bone_meal', min: 2, max: 6, chance: 0.4 },
      { item: 'string', min: 1, max: 3, chance: 0.3 }
    ]
  },
  {
    id: 'oneblock/marsh',
    entries: [
      { item: 'willow_sapling', min: 1, max: 2, chance: 0.6 },
      { item: 'gel', min: 1, max: 4, chance: 0.5 },
      { item: 'mushroom_stew', chance: 0.3 },
      { item: 'bone_meal', min: 2, max: 5, chance: 0.4 },
      { item: 'lantern', chance: 0.3 },
      { item: 'clay_ball', min: 2, max: 5, chance: 0.4 },
      { item: 'glass_bottle', min: 1, max: 3, chance: 0.3 },
      { item: 'book', chance: 0.2, enchant: 14 }
    ]
  },
  {
    id: 'oneblock/crypt',
    entries: [
      { item: 'smg', chance: 0.12, pool: 'gun' }, { item: 'sniper', chance: 0.06, pool: 'gun' }, { item: 'ammo', min: 16, max: 40, chance: 0.6 }, { item: 'medkit', chance: 0.3 },
      { item: 'bone', min: 2, max: 6, chance: 0.7 },
      { item: 'iron_ingot', min: 2, max: 5, chance: 0.5 },
      { item: 'gold_ingot', min: 1, max: 4, chance: 0.4 },
      { item: 'saddle', chance: 0.2 },
      { item: 'book', chance: 0.35, enchant: 20 },
      { item: 'iron_sword', chance: 0.25, pool: 'gear', enchant: 15 },
      { item: 'iron_chestplate', chance: 0.15, pool: 'gear', enchant: 15 },
      { item: 'diamond', min: 1, max: 2, chance: 0.15 },
      { item: 'gunpowder', min: 1, max: 4, chance: 0.4 }
    ]
  },
  {
    id: 'oneblock/sands',
    entries: [
      { item: 'gold_ingot', min: 2, max: 6, chance: 0.6 },
      { item: 'cactus', min: 1, max: 2, chance: 0.5 },
      { item: 'ruby', min: 1, max: 2, chance: 0.3 },
      { item: 'rotten_flesh', min: 2, max: 5, chance: 0.4 },
      { item: 'paper', min: 1, max: 3, chance: 0.3 },
      { item: 'diamond', chance: 0.12 },
      { item: 'book', chance: 0.25, enchant: 22 }
    ]
  },
  {
    id: 'oneblock/cinder',
    entries: [
      { item: 'lava_bucket', chance: 0.35 },
      { item: 'sunquartz', min: 2, max: 6, chance: 0.6 },
      { item: 'glowcap_dust', min: 2, max: 5, chance: 0.4 },
      { item: 'firethorn', min: 1, max: 3, chance: 0.4 },
      { item: 'gold_ingot', min: 2, max: 5, chance: 0.4 },
      { item: 'obsidian', min: 1, max: 3, chance: 0.3 },
      { item: 'diamond', min: 1, max: 2, chance: 0.15 },
      { item: 'diamond_pickaxe', chance: 0.06, enchant: 20 }
    ]
  },
  {
    id: 'oneblock/drift',
    entries: [
      { item: 'starfruit', min: 1, max: 3, chance: 0.6 },
      { item: 'void_pearl', min: 1, max: 2, chance: 0.4 },
      { item: 'obsidian', min: 2, max: 4, chance: 0.4 },
      { item: 'diamond', min: 1, max: 3, chance: 0.3 },
      { item: 'arrow', min: 8, max: 16, chance: 0.5 },
      { item: 'bow', chance: 0.3, enchant: 26 },
      { item: 'shield', chance: 0.25 },
      { item: 'diamond_sword', chance: 0.08, enchant: 24 }
    ]
  },
  // on top of a rare / an epic chest's rolls
  {
    id: 'oneblock/rare',
    entries: [
      { item: 'jade', min: 1, max: 3, chance: 0.7 },
      { item: 'iron_ingot', min: 2, max: 4, chance: 0.5 },
      { item: 'gold_ingot', min: 1, max: 3, chance: 0.4 },
      { item: 'bone_meal', min: 3, max: 6, chance: 0.4 },
      { item: 'gilded_apple', chance: 0.15 },
      { item: 'book', chance: 0.2, enchant: 15 }
    ]
  },
  {
    id: 'oneblock/epic',
    entries: [
      { item: 'diamond', min: 1, max: 3 },
      { item: 'jade', min: 3, max: 6 },
      { item: 'gilded_apple', min: 1, max: 2, chance: 0.5 },
      { item: 'book', chance: 0.6, enchant: 25 },
      { item: 'glimmer_dust', min: 3, max: 6, chance: 0.4 },
      { item: 'diamond_pickaxe', chance: 0.08, enchant: 25 }
    ]
  },
  {
    id: 'oneblock/victory',
    entries: [
      { item: 'diamond', min: 4, max: 8 },
      { item: 'wyrm_egg' },
      { item: 'gold_ingot', min: 6, max: 12 },
      { item: 'diamond_sword', enchant: 30 },
      { item: 'diamond_pickaxe', enchant: 30 },
      { item: 'book', enchant: 30 },
      { item: 'book', enchant: 30, chance: 0.5 }
    ]
  }
]
