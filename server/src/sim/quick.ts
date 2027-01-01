/**
 * Quick crafting (the One Block horror): one press makes a thing straight from the bag. No grid, no table,
 * no furnace: what goes into it is made on the way (logs to planks to sticks, ore to ingots, sand to glass),
 * smelting costs a coal for every eight things or a plank or a log each. Shared by the browser (which tile
 * can be made, what is missing) and the rules (the `make` inventory action, inventory.ts).
 */
import { SMELTING_RECIPES, resolveIngredient } from './content/index.ts'
import { RECIPES, recipeGrid, type Recipe } from './crafting.ts'
import type { Slots } from './inventory.ts'

type Need = { options: string[]; count: number }
export type QuickRecipe = { id: string; result: { id: string; count: number }; needs: Need[]; heat: boolean }

const needsOf = (r: Recipe): Need[] => {
  const groups = new Map<string, Need>()
  for (const options of recipeGrid(r)) {
    if (!options) continue
    const key = options.join('|')
    const g = groups.get(key)
    if (g) g.count++
    else groups.set(key, { options, count: 1 })
  }
  return [...groups.values()]
}

/** every recipe that can be made this way */
export const QUICK = new Map<string, QuickRecipe>()
for (const r of RECIPES) QUICK.set(r.id, { id: r.id, result: r.result, needs: needsOf(r), heat: false })
for (const r of SMELTING_RECIPES) if (!QUICK.has(r.id)) QUICK.set(r.id, { id: r.id, result: { id: r.result.item, count: r.result.count ?? 1 }, needs: [{ options: resolveIngredient(r.input), count: 1 }], heat: true })

/** things made on the way to something else (nothing here is made from what it is made into: no circles) */
const PART = /_planks$|^stick$|_ingot$|^glass$|^charcoal$|^stone$|^torch$|^brick$|^string$/
const PARTS = new Map<string, QuickRecipe[]>()
for (const r of QUICK.values()) {
  if (!PART.test(r.result.id) || r.needs.some(n => n.options.some(o => /_block$|_nugget$|_slab$/.test(o)))) continue
  const list = PARTS.get(r.result.id)
  if (list) list.push(r)
  else PARTS.set(r.result.id, [r])
}

export type Bag = Map<string, number>
const HEAT = '~heat'
const DEEP = 4

/** what may be used up: plain stacks (nothing named, enchanted or full of things) */
export const bagOf = (slots: Slots, skip = -1): Bag => {
  const bag: Bag = new Map()
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]
    if (s && i !== skip && !s.ench && !s.name && !s.items) bag.set(s.id, (bag.get(s.id) ?? 0) + s.count)
  }
  return bag
}

const add = (bag: Bag, id: string, n: number) => {
  const have = (bag.get(id) ?? 0) + n
  if (have > 0) bag.set(id, have)
  else bag.delete(id)
}

/** heat for one thing smelted: what is left of the last coal, a coal, else a plank or a log */
const warm = (bag: Bag) => {
  if ((bag.get(HEAT) ?? 0) > 0) {
    add(bag, HEAT, -1)
    return true
  }
  for (const id of ['coal', 'charcoal'])
    if (bag.has(id)) {
      add(bag, id, -1)
      add(bag, HEAT, 7)
      return true
    }
  for (const end of ['_planks', '_log'])
    for (const id of bag.keys())
      if (id.endsWith(end)) {
        add(bag, id, -1)
        return true
      }
  return false
}

/** takes `n` of any of the options out of the bag, making what is missing. False: cannot (the bag is spoilt) */
const take = (bag: Bag, options: string[], n: number, depth: number): boolean => {
  while (n > 0) {
    let best = ''
    let most = 0
    for (const id of options) {
      const have = bag.get(id) ?? 0
      if (have > most) {
        most = have
        best = id
      }
    }
    if (best) {
      const k = Math.min(n, most)
      add(bag, best, -k)
      n -= k
      continue
    }
    if (depth >= DEEP || !makePart(bag, options, depth)) return false
  }
  return true
}

const makePart = (bag: Bag, options: string[], depth: number) => {
  for (const id of options)
    for (const r of PARTS.get(id) ?? []) {
      // (a quick look first: most ways need a thing that is not there)
      if (!r.needs.some(n => n.options.some(o => bag.has(o) || PARTS.has(o)))) continue
      const trial = new Map(bag)
      if (!craft(trial, r, depth + 1)) continue
      bag.clear()
      for (const [k, v] of trial) bag.set(k, v)
      add(bag, id, r.result.count)
      return true
    }
  return false
}

const craft = (bag: Bag, r: QuickRecipe, depth: number) => {
  for (const n of r.needs) if (!take(bag, n.options, n.count, depth)) return false
  return !r.heat || warm(bag)
}

/** the bag after making it once (the thing itself not in it); null: something is missing */
export const planMake = (bag: Bag, r: QuickRecipe): Bag | null => {
  const left = new Map(bag)
  return craft(left, r, 0) ? left : null
}

/** what it needs, and how much of each is there (raw things that would become it are not counted) */
export const lacking = (bag: Bag, r: QuickRecipe): { id: string; need: number; have: number }[] => {
  const left = new Map(bag)
  const out: { id: string; need: number; have: number }[] = []
  for (const n of r.needs) {
    let have = 0
    for (const o of n.options) have += left.get(o) ?? 0
    const trial = new Map(left)
    if (take(trial, n.options, n.count, 0)) {
      left.clear()
      for (const [k, v] of trial) left.set(k, v)
    } else out.push({ id: n.options[0], need: n.count, have: Math.min(have, n.count) })
  }
  if (!out.length && r.heat && !warm(left)) out.push({ id: 'coal', need: 1, have: 0 })
  return out
}
