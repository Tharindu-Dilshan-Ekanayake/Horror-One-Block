import type Inventory from '../inventory'

/** how many of an item the player carries (the stack on the cursor too) */
export const countOf = (inv: Inventory, id: string) => {
  let n = inv.cursor?.id === id ? inv.cursor.count : 0
  for (const s of inv.slots) if (s?.id === id) n += s.count
  return n
}
/** whether the player carries an item whose id ends so ('_log', '_pickaxe'): how many */
export const countLike = (inv: Inventory, end: string) => {
  let n = inv.cursor?.id.endsWith(end) ? inv.cursor.count : 0
  for (const s of inv.slots) if (s?.id.endsWith(end)) n += s.count
  return n
}
