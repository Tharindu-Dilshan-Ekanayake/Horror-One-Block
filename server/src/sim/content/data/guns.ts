/**
 * Guns, their ammunition, the med kit and the lucky blocks (the One Block horror).
 *
 * A gun's magazine lives in its stack: `damage` counts the rounds fired (its durability is the magazine
 * and one more, so an empty gun is never a broken one). Every gun takes the same rounds (`ammo`).
 * What a shot does: sim/guns.ts. What a lucky block holds: LUCKY_LOOT; which one it is: LUCKY_KINDS.
 */
import { B } from '../ids.ts'
import type { BlockData, ItemData, LootTable, RecipeData } from '../types.ts'

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'secret'
export type GunData = {
  id: string
  name: string
  rarity: Rarity
  /** half hearts a bullet takes (a head: half as much again) */
  damage: number
  /** seconds between shots */
  gap: number
  /** rounds in it, and seconds to fill it */
  mag: number
  reload: number
  /** bullets a shot, and how far they stray (radians); aiming through the sights: a third */
  pellets: number
  spread: number
  /** blocks */
  range: number
  /** goes on firing while the button is held */
  auto: boolean
  /** how much nearer the sights bring things */
  zoom: number
  /** blocks a hit pushes */
  knock: number
  /** the view kicks up by this much (radians) */
  kick: number
  /** a burst where it lands: half the damage to monsters this near */
  burst?: number
  /** what it hits burns this long (s) */
  fire?: number
  /** it cuts through blocks too (session.ts laser) */
  mine?: true
  /** heavy: crouching puts it on its legs, and it hardly strays or kicks */
  steady?: true
}
/** how much of its kick a gun on its legs still has */
export const STEADY_KICK = 0.25

export const AMMO = 'ammo'

export const GUNS: GunData[] = [
  { id: 'pistol', name: 'Pistol', rarity: 'common', damage: 5, gap: 0.2, mag: 12, reload: 1.2, pellets: 1, spread: 0.012, range: 48, auto: false, zoom: 1.3, knock: 0.25, kick: 0.018 },
  { id: 'smg', name: 'Pocket SMG', rarity: 'rare', damage: 3, gap: 0.08, mag: 30, reload: 1.6, pellets: 1, spread: 0.035, range: 40, auto: true, zoom: 1.3, knock: 0.12, kick: 0.01 },
  { id: 'shotgun', name: 'Pump Shotgun', rarity: 'rare', damage: 3, gap: 0.85, mag: 6, reload: 2.2, pellets: 8, spread: 0.075, range: 22, auto: false, zoom: 1.2, knock: 1.2, kick: 0.05 },
  { id: 'sniper', name: 'Long Rifle', rarity: 'epic', damage: 26, gap: 1.2, mag: 5, reload: 2.4, pellets: 1, spread: 0.002, range: 110, auto: false, zoom: 4, knock: 1, kick: 0.05 },
  { id: 'rifle', name: 'Assault Rifle', rarity: 'epic', damage: 5, gap: 0.11, mag: 30, reload: 1.9, pellets: 1, spread: 0.018, range: 70, auto: true, zoom: 1.7, knock: 0.2, kick: 0.012 },
  { id: 'heavy_gun', name: 'Heavy Machine Gun', rarity: 'legendary', damage: 6, gap: 0.08, mag: 77, reload: 3.6, pellets: 1, spread: 0.03, range: 70, auto: true, zoom: 1.4, knock: 0.25, kick: 0.012, steady: true },
  { id: 'void_ray', name: 'Void Ray', rarity: 'secret', damage: 14, gap: 0.24, mag: 20, reload: 1.8, pellets: 1, spread: 0.004, range: 80, auto: true, zoom: 1.6, knock: 0.6, kick: 0.02, burst: 2.5 },
  // (the Shop's special ones)
  { id: 'flamethrower', name: 'Flamethrower', rarity: 'epic', damage: 2, gap: 0.1, mag: 90, reload: 2.4, pellets: 1, spread: 0.09, range: 11, auto: true, zoom: 1.1, knock: 0.05, kick: 0.002, fire: 5 },
  { id: 'mining_laser', name: 'Mining Laser', rarity: 'epic', damage: 3, gap: 0.1, mag: 80, reload: 1.6, pellets: 1, spread: 0, range: 12, auto: true, zoom: 1.2, knock: 0, kick: 0.001, mine: true },
  { id: 'gold_minigun', name: 'Golden Minigun', rarity: 'legendary', damage: 4, gap: 0.06, mag: 150, reload: 4, pellets: 1, spread: 0.045, range: 60, auto: true, zoom: 1.3, knock: 0.15, kick: 0.008, steady: true },
  { id: 'antimatter', name: 'Antimatter Rifle', rarity: 'secret', damage: 45, gap: 1.1, mag: 4, reload: 2.6, pellets: 1, spread: 0.001, range: 120, auto: false, zoom: 3, knock: 2, kick: 0.06, burst: 4 }
]
export const GUN_BY_ID = new Map(GUNS.map(g => [g.id, g]))

/** the five kinds of lucky block and how often each comes (percent) */
export const LUCKY_KINDS = [
  { id: 'survival', name: 'Survival', odds: 49, color: '#7ed957' },
  { id: 'armor', name: 'Armor', odds: 28, color: '#5aa9ff' },
  { id: 'gun', name: 'Gun', odds: 17, color: '#ff9f43' },
  { id: 'void', name: 'Void', odds: 5, color: '#b06bff' },
  { id: 'secret', name: 'Secret', odds: 1, color: '#ff4d6d' }
] as const
export type LuckyKind = (typeof LUCKY_KINDS)[number]['id']

/** which kind a roll (0..1) is */
export const luckyKind = (r: number): LuckyKind => {
  let at = r * 100
  for (const k of LUCKY_KINDS) if ((at -= k.odds) < 0) return k.id
  return 'survival'
}
/**
 * The kind in the yellow block that comes out of the one block (percent): every other one has a gun in it
 * (the user, 2026-12-31: lucky blocks should come, and guns out of them). The stall's odds stay as they are.
 */
const FOUND: Record<LuckyKind, number> = { survival: 28, armor: 20, gun: 40, void: 10, secret: 2 }
export const foundKind = (r: number): LuckyKind => {
  let at = r * 100
  for (const k of LUCKY_KINDS) if ((at -= FOUND[k.id]) < 0) return k.id
  return 'gun'
}
export const luckyItem = (k: LuckyKind) => `lucky_${k}`
/** the kind a lucky item is (null: not one) */
export const luckyOf = (id: string | null | undefined): LuckyKind | null => LUCKY_KINDS.find(k => id === `lucky_${k.id}`)?.id ?? null

export const GUN_ITEMS: ItemData[] = [
  ...GUNS.map((g): ItemData => ({ id: g.id, name: g.name, category: 'combat', stack: 1, durability: g.mag + 1, use: 'gun' })),
  { id: AMMO, name: 'Ammo', category: 'combat' },
  { id: 'medkit', name: 'Med Kit', category: 'combat', stack: 16, use: 'drink', effects: [{ id: 'instant_health', amp: 1, seconds: 0 }, { id: 'regeneration', seconds: 6 }] },
  ...LUCKY_KINDS.map((k): ItemData => ({ id: `lucky_${k.id}`, name: `${k.name} Lucky Block`, category: 'misc', stack: 16, use: 'open' }))
]

/** the yellow one that comes out of a player's block: broken, it opens at once (session.ts luck) */
export const GUN_BLOCKS: BlockData[] = [{ id: B.lucky_block, name: 'lucky_block', faces: Array(6).fill('lucky_block'), light: 6, hardness: 0.5, sound: 'wood', loot: null, item: false }]

export const GUN_RECIPES: RecipeData[] = [
  { id: 'ammo', type: 'shapeless', ingredients: ['iron_ingot', 'gunpowder'], result: { item: AMMO, count: 16 } },
  { id: 'ammo_from_coal', type: 'shapeless', ingredients: ['iron_ingot', '#coals'], result: { item: AMMO, count: 12 } },
  { id: 'pistol', type: 'shaped', pattern: ['III', ' CP'], key: { I: 'iron_ingot', C: '#coals', P: '#planks' }, result: { item: 'pistol' } },
  { id: 'shotgun', type: 'shaped', pattern: ['III', 'PGI'], key: { I: 'iron_ingot', G: 'gold_ingot', P: '#logs' }, result: { item: 'shotgun' } },
  { id: 'medkit', type: 'shapeless', ingredients: ['string', 'apple', 'leather'], result: { item: 'medkit', count: 2 } },
  { id: 'medkit_from_wool', type: 'shapeless', ingredients: ['white_wool', 'apple'], result: { item: 'medkit' } }
]

/** what comes out of each (entries of one pool: the first whose chance comes up) */
export const LUCKY_LOOT: LootTable[] = [
  {
    id: 'lucky/survival',
    entries: [
      { item: 'cooked_beef', min: 3, max: 6 }, { item: 'torch', min: 8, max: 16 }, { item: 'medkit', chance: 0.4 }, { item: AMMO, min: 12, max: 24, chance: 0.4 }, { item: 'flare', chance: 0.3 },
      { item: 'bed', chance: 0.2, pool: 'tool' }, { item: 'iron_pickaxe', chance: 0.4, pool: 'tool' }, { item: 'iron_axe', chance: 0.5, pool: 'tool' }, { item: 'water_bucket', pool: 'tool' },
      { item: 'oak_planks', min: 16, max: 32 }
    ]
  },
  {
    id: 'lucky/armor',
    entries: [
      { item: 'diamond_chestplate', chance: 0.12, pool: 'top' }, { item: 'iron_chestplate', chance: 0.55, enchant: 10, pool: 'top' }, { item: 'iron_helmet', enchant: 10, pool: 'top' },
      { item: 'diamond_boots', chance: 0.12, pool: 'low' }, { item: 'iron_leggings', chance: 0.5, pool: 'low' }, { item: 'iron_boots', pool: 'low' }, { item: 'shield', chance: 0.4 }, { item: 'medkit', chance: 0.3 }
    ]
  },
  {
    id: 'lucky/gun',
    entries: [
      { item: 'flamethrower', chance: 0.06, pool: 'gun' }, { item: 'mining_laser', chance: 0.06, pool: 'gun' }, { item: 'rifle', chance: 0.16, pool: 'gun' }, { item: 'sniper', chance: 0.18, pool: 'gun' }, { item: 'shotgun', chance: 0.36, pool: 'gun' }, { item: 'smg', chance: 0.5, pool: 'gun' }, { item: 'pistol', pool: 'gun' },
      { item: AMMO, min: 40, max: 64 }
    ]
  },
  {
    id: 'lucky/void',
    entries: [
      { item: 'gold_minigun', chance: 0.12, pool: 'gun' }, { item: 'heavy_gun', chance: 0.3, pool: 'gun' }, { item: 'rifle', chance: 0.6, pool: 'gun' }, { item: 'sniper', pool: 'gun' }, { item: AMMO, min: 64, max: 64 }, { item: AMMO, min: 20, max: 64 },
      { item: 'gilded_apple', min: 1, max: 2 }, { item: 'diamond', min: 2, max: 5 }, { item: 'void_pearl', min: 1, max: 3 }
    ]
  },
  {
    id: 'lucky/secret',
    entries: [
      { item: 'antimatter', chance: 0.3, pool: 'gun' }, { item: 'void_ray', chance: 0.6, pool: 'gun' }, { item: 'gold_minigun', pool: 'gun' }, { item: AMMO, min: 64, max: 64 }, { item: AMMO, min: 64, max: 64 }, { item: 'medkit', min: 3, max: 5 },
      { item: 'diamond_chestplate', enchant: 24 }, { item: 'glider_wings', chance: 0.5 }, { item: 'gilded_apple', min: 2, max: 4 }
    ]
  }
]

/** what a balloon carries over an island (sim/gear.ts), and how often each comes by the day */
export const BALLOON_GUNS: { id: string; from: number; w: number }[] = [
  { id: 'smg', from: 1, w: 5 }, { id: 'shotgun', from: 1, w: 5 }, { id: 'rifle', from: 1, w: 3 }, { id: 'sniper', from: 2, w: 3 }, { id: 'flamethrower', from: 2, w: 2 }, { id: 'mining_laser', from: 2, w: 2 },
  { id: 'heavy_gun', from: 3, w: 2 }, { id: 'gold_minigun', from: 4, w: 1 }, { id: 'void_ray', from: 5, w: 1 }, { id: 'antimatter', from: 6, w: 0.6 }
]
export const balloonGun = (day: number, r: number) => {
  const list = BALLOON_GUNS.filter(g => day >= g.from)
  let at = r * list.reduce((n, g) => n + g.w, 0)
  for (const g of list) if ((at -= g.w) < 0) return g.id
  return list[0].id
}
