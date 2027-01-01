/**
 * The One Block horror's modifiers: each morning three of them are laid out, everybody picks one, and the one
 * most wanted holds until the next is chosen (sim/horror.ts; the panel: client horror/mods.ts).
 */
export type Modifier = { id: string; name: string; text: string; icon: string; color: string }

export const MODIFIERS: Modifier[] = [
  { id: 'lucky', name: 'Lucky Rain', text: 'Your block hides lucky blocks', icon: 'lucky_survival', color: '#7ed957' },
  { id: 'double', name: 'Double Drops', text: 'Your block gives twice as much', icon: 'iron_pickaxe', color: '#5aa9ff' },
  { id: 'swift', name: 'Swift Feet', text: 'Everybody runs faster', icon: 'leather_boots', color: '#6fc8f2' },
  { id: 'mighty', name: 'Strong Arms', text: 'Hit harder, dig faster', icon: 'iron_sword', color: '#ff7a5c' },
  { id: 'leap', name: 'Moon Jump', text: 'Jump higher, fall softly', icon: 'feather', color: '#d9d4ff' },
  { id: 'airdrops', name: 'Airdrop Rain', text: 'Airdrops come three times as often', icon: 'flare', color: '#ffd23f' },
  { id: 'calm', name: 'Quiet Night', text: 'Half as many monsters', icon: 'bed', color: '#9fd8a8' },
  { id: 'horde', name: 'The Horde', text: 'Twice the monsters, twice the crystals', icon: 'husk_skull', color: '#ff4d6d' },
  { id: 'sharp', name: 'Hot Lead', text: 'Guns hit half as hard again', icon: 'rifle', color: '#ff9f43' },
  { id: 'mend', name: 'Warm Heart', text: 'Everybody heals all the time', icon: 'medkit', color: '#ff8fb0' }
]
/** how long one can choose (s) */
export const VOTE_TIME = 110
/** o: the three to choose from (none: nothing is being chosen), n: votes for each, left: seconds, on: the one that holds ('' : none) */
export type ModView = { o: string[]; n: number[]; left: number; on: string }
