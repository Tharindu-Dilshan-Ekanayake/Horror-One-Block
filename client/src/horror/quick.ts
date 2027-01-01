/**
 * Quick crafting in the One Block horror (sim/quick.ts), in the bag's screen in place of the 2 x 2 grid: a
 * tile for everything worth making, one press makes it out of what is carried, no table and no furnace.
 * What cannot be made yet is dim and says what is missing. Only the open tab is worked out, once a change.
 */
import type Inventory from '../inventory'
import type { InvOp } from '../inventory'
import { getItem } from '../items'
import { setText } from '../utils'
import { QUICK, bagOf, lacking, planMake, type Bag, type QuickRecipe } from '../../../server/src/sim/quick.ts'

type Tab = 'build' | 'tools' | 'fight' | 'food'
/** each tab: its picture, its word and what it holds (~end: any kind of it, the one there is most for) */
const TABS: Record<Tab, { icon: string; name: string; items: string }> = {
  build: {
    icon: 'kit_shelter', name: 'BUILD',
    items: 'kit_floor kit_bridge kit_fence kit_shelter kit_tower ~planks torch stick ~fence ~fence_gate ~door ladder chest ~stairs ~slab glass stone stone_bricks bricks furnace crafting_table lantern white_bed bed bone_meal iron_ingot gold_ingot'
  },
  tools: { icon: 'iron_pickaxe', name: 'TOOLS', items: 'wooden_pickaxe stone_pickaxe iron_pickaxe diamond_pickaxe wooden_axe stone_axe iron_axe diamond_axe wooden_shovel stone_shovel iron_shovel bucket shears stone_hoe iron_hoe saddle backpack' },
  fight: {
    icon: 'turret', name: 'FIGHT',
    items: 'turret ammo pistol shotgun medkit wooden_sword stone_sword iron_sword diamond_sword shield bow arrow leather_helmet leather_chestplate leather_leggings leather_boots iron_helmet iron_chestplate iron_leggings iron_boots diamond_helmet diamond_chestplate diamond_leggings diamond_boots'
  },
  food: { icon: 'cooked_beef', name: 'FOOD', items: 'bread cooked_beef cooked_porkchop cooked_mutton cooked_chicken cooked_venison fried_egg baked_potato mushroom_stew beetroot_soup vegetable_stew pumpkin_pie sugar' }
}
/** how many a press makes */
const TIMES = [1, 5, 32]
/** time a frame may spend drawing pictures not drawn before (ms) */
const ICON_MS = 4

/** the ways to a tile's thing, crafting before smelting */
const ways = (name: string): QuickRecipe[] => {
  const out: QuickRecipe[] = []
  const end = name[0] === '~' ? `_${name.slice(1)}` : ''
  for (const r of QUICK.values()) {
    const id = r.result.id
    if (end ? !id.endsWith(end) || /painted|_block$|nether|copper/.test(id) || (end !== '_planks' && !/^(oak|birch|spruce|maple|willow|palm|jacaranda|redwood|cobblestone|stone)_/.test(id)) : id !== name) continue
    out.push(r)
  }
  return out.sort((a, b) => Number(a.heat) - Number(b.heat))
}

type Tile = { el: HTMLButtonElement; icon: HTMLElement; name: HTMLElement; count: HTMLElement; ways: QuickRecipe[]; now: QuickRecipe; ok: boolean; shown: string }

export default class QuickPane {
  /** beside the armour: what the thing under the finger needs */
  readonly info = document.createElement('div')
  readonly root = document.createElement('div')
  private list = document.createElement('div')
  private words: HTMLElement
  private title: HTMLElement
  private timesEls: HTMLElement[] = []
  private tabEls = new Map<Tab, HTMLElement>()
  private tiles = new Map<Tab, Tile[]>()
  private tab: Tab = 'build'
  private times = 1
  private at: Tile | null = null
  private open = false
  private drawing = 0
  private frame = 0

  constructor(
    private inventory: Inventory,
    private ops: (op: InvOp) => void,
    private sound: (made: boolean) => void
  ) {
    this.root.className = 'q-pane'
    this.info.className = 'q-info'
    this.info.innerHTML = '<div><b></b><span></span></div><div class="q-times" title="How many a press makes"></div>'
    this.title = this.info.querySelector('b')!
    this.words = this.info.querySelector('span')!
    const times = this.info.querySelector('.q-times')!
    for (const n of TIMES) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = n === 32 ? 'ALL' : `x${n}`
      b.addEventListener('click', () => {
        this.times = n
        this.mark()
      })
      this.timesEls.push(b)
      times.append(b)
    }
    const tabs = document.createElement('div')
    tabs.className = 'q-tabs'
    for (const t of Object.keys(TABS) as Tab[]) {
      const b = document.createElement('button')
      b.type = 'button'
      b.innerHTML = '<i></i><b></b>'
      b.querySelector('b')!.textContent = TABS[t].name
      b.addEventListener('click', () => {
        this.tab = t
        this.at = null
        this.fill()
      })
      this.tabEls.set(t, b)
      tabs.append(b)
    }
    const sort = document.createElement('button')
    sort.type = 'button'
    sort.className = 'q-sort'
    sort.textContent = 'SORT'
    sort.addEventListener('click', () => this.ops({ op: 'sort', space: 'inv' }))
    tabs.append(sort)
    this.list.className = 'q-list'
    this.root.append(tabs, this.list)
  }

  private mark() {
    TIMES.forEach((n, i) => this.timesEls[i].classList.toggle('on', n === this.times))
    for (const [t, el] of this.tabEls) el.classList.toggle('on', t === this.tab)
  }

  show(on: boolean) {
    if (on === this.open) return
    this.open = on
    if (on) {
      for (const [t, el] of this.tabEls) {
        const i = el.querySelector('i')!
        if (!i.style.backgroundImage) i.style.backgroundImage = `url(${getItem(TABS[t].icon)?.icon ?? ''})`
      }
      this.at = null
      this.fill()
    }
  }

  /** the open tab's tiles, made the first time it is looked at */
  private fill() {
    let tiles = this.tiles.get(this.tab)
    if (!tiles) {
      tiles = []
      for (const name of TABS[this.tab].items.split(' ')) {
        const w = ways(name)
        if (!w.length) continue
        const el = document.createElement('button')
        el.type = 'button'
        el.className = 'q-tile'
        el.innerHTML = '<i></i><b></b><small></small>'
        const tile: Tile = { el, icon: el.querySelector('i')!, name: el.querySelector('b')!, count: el.querySelector('small')!, ways: w, now: w[0], ok: false, shown: '' }
        el.addEventListener('click', () => this.press(tile))
        el.addEventListener('pointerenter', e => {
          if (e.pointerType === 'mouse') this.tell(tile)
        })
        tiles.push(tile)
      }
      this.tiles.set(this.tab, tiles)
    }
    this.list.replaceChildren(...tiles.map(t => t.el))
    this.list.scrollTop = 0
    this.mark()
    this.update()
  }

  /** the bag changed (or the tab): which can be made now */
  update() {
    if (!this.open) return
    if (this.frame) return
    // (several changes in one go: looked at once, with the next frame)
    this.frame = requestAnimationFrame(this.look)
  }
  private look = () => {
    this.frame = 0
    if (!this.open) return
    const bag = this.bag()
    for (const t of this.tiles.get(this.tab) ?? []) {
      let ok = false
      for (const r of t.ways)
        if (planMake(bag, r)) {
          t.now = r
          ok = true
          break
        }
      if (ok !== t.ok || !t.shown) {
        t.ok = ok
        t.el.classList.toggle('can', ok)
      }
      const id = t.now.result.id
      if (t.shown === id) continue
      t.shown = id
      setText(t.name, getItem(id)?.name ?? id)
      setText(t.count, t.now.result.count > 1 ? String(t.now.result.count) : '')
      t.icon.dataset.id = id
      if (!this.drawing) this.drawing = requestAnimationFrame(this.draw)
    }
    this.tell(this.at)
  }

  /** pictures not drawn before, a few a frame */
  private draw = () => {
    this.drawing = 0
    const t0 = performance.now()
    for (const t of this.tiles.get(this.tab) ?? []) {
      const id = t.icon.dataset.id
      if (!id) continue
      if (performance.now() - t0 > ICON_MS) {
        this.drawing = requestAnimationFrame(this.draw)
        return
      }
      delete t.icon.dataset.id
      t.icon.style.backgroundImage = `url(${getItem(id)?.icon ?? ''})`
    }
  }

  private bag(): Bag {
    return bagOf(this.inventory.slots, this.inventory.openPack)
  }

  /** what it is made of, and what of that is missing */
  private tell(t: Tile | null) {
    this.at = t
    if (!t) {
      setText(this.title, 'Press a thing to make it')
      setText(this.words, 'Bright: you have all it takes')
      this.words.classList.remove('no')
      return
    }
    const r = t.now
    const nameOf = (id: string) => (getItem(id)?.name ?? id).toLowerCase()
    // (any wood will do: said so)
    const say = (options: string[]) => (options.length > 3 && /_log$/.test(options[0]) ? 'wood' : options.length > 3 && /_planks$/.test(options[0]) ? 'planks' : nameOf(options[0]))
    setText(this.title, getItem(r.result.id)?.name ?? r.result.id)
    if (t.ok) setText(this.words, r.needs.map(n => `${n.count} ${say(n.options)}`).join(', '))
    else {
      const miss = lacking(this.bag(), r)
      const optionsOf = (id: string) => r.needs.find(n => n.options[0] === id)?.options ?? [id]
      setText(this.words, `Missing: ${miss.map(m => `${m.have}/${m.need} ${say(optionsOf(m.id))}`).join(', ')}`)
    }
    this.words.classList.toggle('no', !t.ok)
  }

  private press(t: Tile) {
    if (t.ok) this.ops({ op: 'make', recipe: t.now.id, n: this.times })
    this.sound(t.ok)
    this.tell(t)
    // (off and on again: it runs once a press)
    const c = t.el.classList
    c.remove('made', 'no')
    requestAnimationFrame(() => c.add(t.ok ? 'made' : 'no'))
  }
}
