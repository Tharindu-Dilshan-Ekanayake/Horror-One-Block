/**
 * What players of the One Block horror can earn by watching videos (the user's list, 2027-01-01): what each
 * gives and how many videos it takes. The count here is only what the server declares to Boxity: its admins
 * may change it, turn an item off or put them in another order (server/src/videoRewards.ts follows them).
 */
export type VideoItem = {
  /** lowercase letters, digits and - ; never changed once players have progress on it */
  id: string
  name: string
  description: string
  videos: number
  /** the picture: an item's icon */
  icon: string
  give: [string, number][]
  best?: true
}

export const VIDEO_ITEMS: VideoItem[] = [
  { id: 'ammo', name: '64 Ammo', description: 'Rounds for any gun', videos: 1, icon: 'ammo', give: [['ammo', 64]] },
  { id: 'medkit', name: 'Med Kit', description: 'Heals you at once', videos: 1, icon: 'medkit', give: [['medkit', 1]] },
  { id: 'flare', name: 'Airdrop Flare', description: 'Calls an airdrop to your block', videos: 2, icon: 'flare', give: [['flare', 1]] },
  { id: 'turret', name: 'Turret', description: 'Shoots monsters by itself', videos: 3, icon: 'turret', give: [['turret', 1]] },
  { id: 'flamethrower', name: 'Flamethrower', description: 'Burns everything in front of you', videos: 5, icon: 'flamethrower', give: [['flamethrower', 1]], best: true }
]
export const VIDEO_BY_ID = new Map(VIDEO_ITEMS.map(v => [v.id, v]))

/** an item as it is now (the admins' count and order) */
export type VideoOffer = { id: string; videos: number; best: boolean }
/** a player's: videos watched towards each, and the items earned that are not in their bag yet */
export type VideoProgress = { seen: Record<string, number>; owed: Record<string, number> }

/** counts as they come from a store or a server: whole, of known items */
export const cleanCounts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {}
  if (v && typeof v === 'object')
    for (const [id, n] of Object.entries(v)) if (VIDEO_BY_ID.has(id) && typeof n === 'number' && Number.isFinite(n) && n >= 1) out[id] = Math.floor(n)
  return out
}
