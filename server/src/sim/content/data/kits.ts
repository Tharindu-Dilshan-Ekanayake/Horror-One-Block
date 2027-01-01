/**
 * What the lobby's stalls sell (client/src/horror/shops.ts) and the rules check when a player brings it
 * into a world (GameSession.bring): the kits, and the Shop's goods. Prices in crystals.
 */
import { LUCKY_KINDS } from './guns.ts'

export type KitStack = [item: string, count: number]
/** what a kit's quests count (in the browser, client horror/wallet.ts); 'row': nights lived through in one game */
export type Task = 'logs' | 'stone' | 'ores' | 'crops' | 'place' | 'kills' | 'tame' | 'crates' | 'row'
export type Quest = { name: string; tasks: [what: Task, n: number][] }
/** what a kit's level gives as long as one plays (sim/horror.ts): more of what one digs, something each morning */
export type Perk = { text: string; more?: 'logs' | 'stone' | 'ores' | 'crops'; chance?: number; dawn?: KitStack[] }
export type Kit = {
  id: string
  name: string
  price: number
  about: string
  /** its picture */
  icon: string
  /** what a player starts with at level 1, 2 and 3 (each the whole kit) */
  levels: [KitStack[], KitStack[], KitStack[]]
  /** what has to be done for level 2 and 3, and what those give besides */
  quests: [Quest, Quest]
  perks: [Perk, Perk]
}
export const TASK_WORDS: Record<Task, string> = {
  logs: 'Chop logs',
  stone: 'Dig stone',
  ores: 'Dig ores',
  crops: 'Harvest crops',
  place: 'Place blocks',
  kills: 'Bring down monsters',
  tame: 'Tame animals',
  crates: 'Open airdrops',
  row: 'Live through nights in one game'
}

export const KITS: Kit[] = [
  {
    id: 'lumberjack', name: 'Lumberjack', price: 40, about: 'An axe, and wood to begin with', icon: 'stone_axe',
    levels: [
      [['stone_axe', 1], ['oak_log', 8]],
      [['iron_axe', 1], ['oak_log', 16], ['oak_sapling', 2]],
      [['iron_axe', 1], ['oak_log', 32], ['oak_sapling', 4], ['chest', 1], ['leather_chestplate', 1]]
    ],
    quests: [{ name: 'Timber Trail', tasks: [['logs', 60], ['row', 3]] }, { name: 'Old Growth', tasks: [['logs', 200], ['row', 6]] }],
    perks: [{ text: 'One more log, 1 time in 4', more: 'logs', chance: 0.25 }, { text: 'One more log, every second time', more: 'logs', chance: 0.5 }]
  },
  {
    id: 'mole', name: 'Mole', price: 200, about: 'Digs faster, sees in the dark', icon: 'iron_pickaxe',
    levels: [
      [['stone_pickaxe', 1], ['torch', 12], ['coal', 6]],
      [['iron_pickaxe', 1], ['torch', 24], ['coal', 10], ['stone_shovel', 1]],
      [['iron_pickaxe', 1], ['iron_shovel', 1], ['torch', 40], ['coal', 16], ['iron_helmet', 1]]
    ],
    quests: [{ name: 'First Tunnel', tasks: [['stone', 80], ['row', 3]] }, { name: 'Deep Down', tasks: [['ores', 60], ['row', 6]] }],
    perks: [{ text: 'One more stone, 1 time in 3', more: 'stone', chance: 0.34 }, { text: 'One more ore, 1 time in 3', more: 'ores', chance: 0.34 }]
  },
  {
    id: 'builder', name: 'Builder', price: 280, about: 'Ground under your feet before the first night', icon: 'oak_planks',
    levels: [
      [['oak_planks', 48], ['oak_fence', 12], ['stone_axe', 1]],
      [['oak_planks', 64], ['cobblestone', 48], ['oak_fence', 24], ['torch', 12], ['stone_axe', 1]],
      [['oak_planks', 64], ['oak_planks', 64], ['cobblestone', 64], ['oak_fence', 40], ['lantern', 4], ['iron_axe', 1]]
    ],
    quests: [{ name: 'Foundations', tasks: [['place', 100], ['row', 3]] }, { name: 'Master Mason', tasks: [['place', 400], ['row', 6]] }],
    perks: [{ text: '16 cobblestone every morning', dawn: [['cobblestone', 16]] }, { text: '32 cobblestone and a Fence Kit every morning', dawn: [['cobblestone', 32], ['kit_fence', 1]] }]
  },
  {
    id: 'scavenger', name: 'Scavenger', price: 350, about: 'Food, a med kit and a lucky block', icon: 'lucky_survival',
    levels: [
      [['bread', 8], ['medkit', 1], ['lucky_survival', 1]],
      [['cooked_beef', 10], ['medkit', 2], ['lucky_survival', 2]],
      [['cooked_beef', 16], ['medkit', 3], ['lucky_survival', 2], ['lucky_armor', 1]]
    ],
    quests: [{ name: 'Finders Keepers', tasks: [['crates', 3], ['row', 3]] }, { name: 'Nothing Is Trash', tasks: [['crates', 10], ['row', 7]] }],
    perks: [{ text: 'A med kit every morning', dawn: [['medkit', 1]] }, { text: 'A med kit and a lucky block every morning', dawn: [['medkit', 1], ['lucky_survival', 1]] }]
  },
  {
    id: 'farmer', name: 'Farmer', price: 450, about: 'Seeds, water and something to feed the animals', icon: 'wheat',
    levels: [
      [['wheat_seeds', 12], ['water_bucket', 1], ['stone_hoe', 1], ['bread', 4]],
      [['wheat_seeds', 20], ['wheat', 12], ['water_bucket', 1], ['iron_hoe', 1], ['shears', 1], ['bread', 6]],
      [['wheat_seeds', 32], ['wheat', 24], ['carrot', 12], ['bone', 8], ['water_bucket', 1], ['iron_hoe', 1], ['shears', 1], ['saddle', 1]]
    ],
    quests: [{ name: 'Good Shepherd', tasks: [['tame', 1], ['row', 3]] }, { name: 'Harvest Moon', tasks: [['crops', 60], ['row', 6]] }],
    perks: [{ text: 'One more of each crop, 1 time in 3', more: 'crops', chance: 0.34 }, { text: 'One more of each crop, every second time', more: 'crops', chance: 0.5 }]
  },
  {
    id: 'engineer', name: 'Engineer', price: 750, about: 'A workshop in a bag', icon: 'turret',
    levels: [
      [['crafting_table', 1], ['furnace', 1], ['iron_ingot', 8], ['coal', 12]],
      [['crafting_table', 1], ['furnace', 1], ['iron_ingot', 16], ['coal', 20], ['lantern', 4], ['bucket', 1]],
      [['crafting_table', 1], ['furnace', 1], ['iron_ingot', 32], ['coal', 32], ['lantern', 8], ['bucket', 2], ['diamond', 2]]
    ],
    quests: [{ name: 'Blueprints', tasks: [['ores', 30], ['row', 3]] }, { name: 'Assembly Line', tasks: [['crates', 8], ['row', 7]] }],
    perks: [{ text: '6 iron every morning', dawn: [['iron_ingot', 6]] }, { text: 'A turret every morning', dawn: [['turret', 1]] }]
  },
  {
    id: 'gunsmith', name: 'Gunsmith', price: 1000, about: 'Comes to the island armed', icon: 'shotgun',
    levels: [
      [['pistol', 1], ['ammo', 48]],
      [['pistol', 1], ['smg', 1], ['ammo', 64], ['ammo', 32]],
      [['shotgun', 1], ['smg', 1], ['ammo', 64], ['ammo', 64], ['medkit', 1]]
    ],
    quests: [{ name: 'Target Practice', tasks: [['kills', 30], ['row', 4]] }, { name: 'Last One Standing', tasks: [['kills', 120], ['row', 8]] }],
    perks: [{ text: '24 ammo every morning', dawn: [['ammo', 24]] }, { text: '64 ammo every morning', dawn: [['ammo', 64]] }]
  },
  {
    id: 'void_miner', name: 'Void Miner', price: 1250, about: 'Falling is not the end', icon: 'void_pearl',
    levels: [
      [['iron_pickaxe', 1], ['void_pearl', 2], ['obsidian', 4]],
      [['diamond_pickaxe', 1], ['void_pearl', 4], ['obsidian', 8], ['iron_boots', 1]],
      [['diamond_pickaxe', 1], ['void_pearl', 6], ['glider_wings', 1], ['gilded_apple', 1]]
    ],
    quests: [{ name: 'Look Down', tasks: [['ores', 50], ['row', 4]] }, { name: 'Bottomless', tasks: [['ores', 150], ['row', 8]] }],
    perks: [{ text: 'One more ore, 1 time in 5', more: 'ores', chance: 0.2 }, { text: 'One more ore, 2 times in 5', more: 'ores', chance: 0.4 }]
  },
  {
    id: 'pyro', name: 'Pyro', price: 1500, about: 'Sets the night on fire', icon: 'flamethrower',
    levels: [
      [['flamethrower', 1], ['ammo', 64]],
      [['flamethrower', 1], ['ammo', 64], ['ammo', 64], ['torch', 24]],
      [['flamethrower', 1], ['ammo', 64], ['ammo', 64], ['iron_chestplate', 1], ['medkit', 2]]
    ],
    quests: [{ name: 'Matchstick', tasks: [['kills', 40], ['row', 4]] }, { name: 'Inferno', tasks: [['kills', 150], ['row', 8]] }],
    perks: [{ text: '32 ammo every morning', dawn: [['ammo', 32]] }, { text: '64 ammo and 2 steaks every morning', dawn: [['ammo', 64], ['cooked_beef', 2]] }]
  },
  {
    id: 'spaceman', name: 'Spaceman', price: 1800, about: 'Cuts through stone from ten blocks away', icon: 'mining_laser',
    levels: [
      [['mining_laser', 1], ['ammo', 64]],
      [['mining_laser', 1], ['ammo', 64], ['ammo', 64], ['iron_helmet', 1]],
      [['mining_laser', 1], ['ammo', 64], ['ammo', 64], ['glider_wings', 1], ['gilded_apple', 1]]
    ],
    quests: [{ name: 'Lift Off', tasks: [['ores', 60], ['row', 4]] }, { name: 'Far Side', tasks: [['ores', 180], ['row', 8]] }],
    perks: [{ text: 'One more ore, 1 time in 4', more: 'ores', chance: 0.25 }, { text: 'One more ore, every second time', more: 'ores', chance: 0.5 }]
  },
  {
    id: 'alien', name: 'Alien', price: 2600, about: 'Nobody knows what it brought along', icon: 'void_ray',
    levels: [
      [['void_ray', 1], ['ammo', 48]],
      [['void_ray', 1], ['ammo', 64], ['ammo', 32], ['lucky_gun', 1]],
      [['void_ray', 1], ['ammo', 64], ['ammo', 64], ['lucky_void', 1], ['void_pearl', 3]]
    ],
    quests: [{ name: 'First Contact', tasks: [['kills', 60], ['row', 5]] }, { name: 'Invasion', tasks: [['kills', 200], ['row', 10]] }],
    perks: [{ text: 'A gun lucky block every morning', dawn: [['lucky_gun', 1]] }, { text: 'A gun lucky block and 48 ammo every morning', dawn: [['lucky_gun', 1], ['ammo', 48]] }]
  }
]
export const KIT_BY_ID = new Map(KITS.map(k => [k.id, k]))

/** the Shop: what is bought waits in the bag and comes along into the next world */
export const GOODS: { id: string; item: string; count: number; price: number }[] = [
  { id: 'torches', item: 'torch', count: 16, price: 6 },
  { id: 'bread', item: 'bread', count: 8, price: 6 },
  { id: 'steak', item: 'cooked_beef', count: 8, price: 14 },
  { id: 'planks', item: 'oak_planks', count: 64, price: 10 },
  { id: 'ammo', item: 'ammo', count: 32, price: 15 },
  { id: 'medkit', item: 'medkit', count: 2, price: 18 },
  { id: 'bed', item: 'bed', count: 1, price: 15 },
  { id: 'water', item: 'water_bucket', count: 1, price: 12 },
  { id: 'lantern', item: 'lantern', count: 4, price: 12 },
  { id: 'shield', item: 'shield', count: 1, price: 25 },
  { id: 'floor', item: 'kit_floor', count: 2, price: 12 },
  { id: 'bridge', item: 'kit_bridge', count: 2, price: 12 },
  { id: 'fence', item: 'kit_fence', count: 1, price: 16 },
  { id: 'shelter', item: 'kit_shelter', count: 1, price: 25 },
  { id: 'tower', item: 'kit_tower', count: 1, price: 30 },
  { id: 'flare', item: 'flare', count: 1, price: 40 },
  { id: 'turret', item: 'turret', count: 1, price: 70 },
  { id: 'pistol', item: 'pistol', count: 1, price: 60 },
  { id: 'shotgun', item: 'shotgun', count: 1, price: 160 }
]
/** the Shop's special guns: each day another one is on offer, for less */
export const SPECIALS: { id: string; price: number }[] = [
  { id: 'mining_laser', price: 420 },
  { id: 'flamethrower', price: 480 },
  { id: 'gold_minigun', price: 900 },
  { id: 'antimatter', price: 1400 }
]
export const OFFER = 0.6
/** the free gun of each day: into the bag */
export const FREE_GUN: KitStack[] = [['pistol', 1], ['ammo', 24]]
export const ROLL_PRICE = 20

/** stacks a player brings at most (their hotbar) */
export const BAG_SLOTS = 9
/** what may be in the bag, and how many a stack */
export const BAG_ITEMS = new Map<string, number>([
  ...SPECIALS.map((g): [string, number] => [g.id, 1]),
  ...GOODS.map((g): [string, number] => [g.item, g.item === 'pistol' || g.item === 'shotgun' || g.item === 'shield' || g.item === 'bed' || g.item === 'water_bucket' ? 1 : g.item === 'medkit' || g.item === 'turret' || g.item === 'flare' || g.item.startsWith('kit_') ? 16 : 64]),
  ...LUCKY_KINDS.map((k): [string, number] => [`lucky_${k.id}`, 16])
])
