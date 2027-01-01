/**
 * The trophies: things done in the horror, counted on this device (wallet.ts), each with a few crystals when
 * it is won. The page of them: shops.ts.
 */
export type Stat =
  | 'blocks' | 'place' | 'logs' | 'ores' | 'kills' | 'heads' | 'nights' | 'blood' | 'escapes' | 'doubles'
  | 'crates' | 'balloons' | 'lucky' | 'tame' | 'phases' | 'mods' | 'range' | 'kits' | 'levels'
export type Trophy = { id: string; name: string; text: string; icon: string; stat: Stat; n: number; gems: number }

export const TROPHIES: Trophy[] = [
  { id: 'first', name: 'It Came Back', text: 'Break your block 50 times', icon: 'wooden_pickaxe', stat: 'blocks', n: 50, gems: 10 },
  { id: 'blocks', name: 'One Block, Always', text: 'Dig 1000 blocks', icon: 'diamond_pickaxe', stat: 'blocks', n: 1000, gems: 40 },
  { id: 'logs', name: 'Splinters', text: 'Chop 100 logs', icon: 'oak_log', stat: 'logs', n: 100, gems: 15 },
  { id: 'ores', name: 'Something Shines', text: 'Dig 100 ores', icon: 'gold_ingot', stat: 'ores', n: 100, gems: 25 },
  { id: 'place', name: 'Solid Ground', text: 'Place 500 blocks', icon: 'cobblestone', stat: 'place', n: 500, gems: 25 },
  { id: 'night', name: 'Still Here', text: 'Live through a night', icon: 'torch', stat: 'nights', n: 1, gems: 10 },
  { id: 'nights', name: 'No Sleep', text: 'Live through 25 nights', icon: 'lantern', stat: 'nights', n: 25, gems: 60 },
  { id: 'blood', name: 'Red Sky', text: 'Live through a Blood Moon', icon: 'ruby', stat: 'blood', n: 1, gems: 30 },
  { id: 'phases', name: 'Deeper', text: 'Reach 10 new phases', icon: 'obsidian', stat: 'phases', n: 10, gems: 40 },
  { id: 'kill', name: 'It Can Die', text: 'Bring down 10 monsters', icon: 'iron_sword', stat: 'kills', n: 10, gems: 10 },
  { id: 'kills', name: 'Night Watch', text: 'Bring down 200 monsters', icon: 'rifle', stat: 'kills', n: 200, gems: 60 },
  { id: 'heads', name: 'Between The Eyes', text: 'Hit 50 heads with a gun', icon: 'sniper', stat: 'heads', n: 50, gems: 25 },
  { id: 'escapes', name: 'Let Me Go', text: 'Break free 10 times', icon: 'rotten_flesh', stat: 'escapes', n: 10, gems: 25 },
  { id: 'doubles', name: 'Not My Friend', text: 'Bring down The Double', icon: 'husk_skull', stat: 'doubles', n: 1, gems: 30 },
  { id: 'crates', name: 'Air Mail', text: 'Open 10 airdrops', icon: 'flare', stat: 'crates', n: 10, gems: 25 },
  { id: 'balloons', name: 'Up, Up', text: 'Get 5 guns from balloons', icon: 'smg', stat: 'balloons', n: 5, gems: 25 },
  { id: 'lucky', name: 'Feeling Lucky', text: 'Open 20 lucky blocks', icon: 'lucky_gun', stat: 'lucky', n: 20, gems: 25 },
  { id: 'tame', name: 'Good Company', text: 'Tame 3 animals', icon: 'bone', stat: 'tame', n: 3, gems: 20 },
  { id: 'mods', name: 'House Rules', text: 'Vote for 10 modifiers', icon: 'lucky_survival', stat: 'mods', n: 10, gems: 15 },
  { id: 'range', name: 'Steady Hand', text: 'Score 2000 at the shooting range', icon: 'pistol', stat: 'range', n: 2000, gems: 30 },
  { id: 'kits', name: 'Collector', text: 'Own 5 kits', icon: 'chest', stat: 'kits', n: 5, gems: 50 },
  { id: 'levels', name: 'Master Of One', text: 'Bring a kit to level 3', icon: 'diamond', stat: 'levels', n: 3, gems: 50 }
]
