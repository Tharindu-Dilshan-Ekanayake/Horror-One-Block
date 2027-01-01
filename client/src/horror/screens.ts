/**
 * The furnace and the trader of a One Block horror world: two screens like the chest's (ui/container), made the
 * first time each opens. The server (or single player's worker) has the last word on every click.
 */
import Inventory, { HOTBAR_SIZE, INVENTORY_SIZE, type InvOp } from '../inventory'
import { renderSlot } from '../ui/hotbar'
import { getItem } from '../items'
import type { FurnaceView } from '../network'
import type { TradeView } from '../../../server/src/sim/session.ts'
import { countOf } from './goods'

export type FurnaceOp = 'click' | 'right' | 'insert' | 'take'
type Slot = 'input' | 'fuel' | 'output'
/** seconds an item takes (the bar's full length; quicker furnaces fill it quicker) */
const COOK = 10

const stackOf = (id: string, count: number) => (id && count > 0 ? { id, count } : null)

/** what both have: the box, the player's own slots under it, the stack on the cursor */
class Screen {
  readonly root = document.createElement('div')
  private cursor = document.createElement('div')
  private invEls: HTMLElement[] = []
  isOpen = false

  constructor(
    protected inventory: Inventory,
    protected ops: (op: InvOp) => void,
    private onClose: () => void,
    cls: string,
    /** a click on one of the player's slots with Shift (true: it was taken care of) */
    private shift: (i: number) => boolean
  ) {
    this.root.className = `inv-screen container-screen ${cls} hidden`
    this.cursor.className = 'item cursor-stack hidden'
  }

  protected build(top: HTMLElement[]) {
    const label = document.createElement('div')
    label.className = 'inv-title'
    label.textContent = 'Inventory'
    const main = document.createElement('div')
    main.className = 'inv-grid main-grid'
    const bar = document.createElement('div')
    bar.className = 'inv-grid hotbar-grid'
    for (let i = HOTBAR_SIZE; i < INVENTORY_SIZE; i++) main.append(this.slot(i))
    for (let i = 0; i < HOTBAR_SIZE; i++) bar.append(this.slot(i))
    this.root.append(...top, label, main, bar)
    document.body.append(this.root, this.cursor)
    document.addEventListener('mousemove', e => {
      if (!this.isOpen) return
      this.cursor.style.left = `${e.clientX}px`
      this.cursor.style.top = `${e.clientY}px`
    })
    this.inventory.onChange(this.render)
  }

  private slot(i: number) {
    const el = document.createElement('div')
    el.className = 'item'
    el.addEventListener('mousedown', e => {
      e.preventDefault()
      if (e.shiftKey && this.shift(i)) return
      this.ops(e.shiftKey ? { op: 'shift', space: 'inv', i } : { op: 'click', space: 'inv', i, right: e.button === 2 })
    })
    this.invEls[i] = el
    return el
  }

  protected show() {
    this.isOpen = true
    this.root.classList.remove('hidden')
    this.render()
  }

  close() {
    if (!this.isOpen) return
    this.isOpen = false
    this.ops({ op: 'close' })
    this.root.classList.add('hidden')
    this.cursor.classList.add('hidden')
    this.onClose()
  }

  protected render = () => {
    if (!this.isOpen) return
    for (let i = 0; i < INVENTORY_SIZE; i++) renderSlot(this.invEls[i], this.inventory.slots[i])
    renderSlot(this.cursor, this.inventory.cursor)
    this.cursor.classList.toggle('hidden', !this.inventory.cursor)
    this.changed()
  }
  /** the player's things changed */
  protected changed() {}
}

export class FurnaceScreen extends Screen {
  private key = ''
  private els = {} as Record<Slot, HTMLElement>
  private flame: HTMLElement
  private arrow: HTMLElement
  private title = document.createElement('div')
  private was = ''

  constructor(
    inventory: Inventory,
    ops: (op: InvOp) => void,
    onClose: () => void,
    private at: (key: string) => FurnaceView | null,
    private send: (key: string, op: FurnaceOp, slot: Slot | null, i: number) => void
  ) {
    super(inventory, ops, onClose, 'furnace-screen', i => {
      this.send(this.key, 'insert', null, i)
      return true
    })
    this.title.className = 'inv-title'
    const box = document.createElement('div')
    box.className = 'fz'
    box.innerHTML = '<div class="fz-in"><div class="item"></div><div class="fz-flame"><i></i></div><div class="item"></div></div><div class="fz-arrow"><i></i></div><div class="item"></div>'
    const [input, fuel, output] = Array.from(box.querySelectorAll<HTMLElement>('.item'))
    this.els = { input, fuel, output }
    for (const s of ['input', 'fuel', 'output'] as const)
      this.els[s].addEventListener('mousedown', e => {
        e.preventDefault()
        this.send(this.key, e.shiftKey ? 'take' : e.button === 2 ? 'right' : 'click', s, -1)
      })
    this.flame = box.querySelector('.fz-flame i')!
    this.arrow = box.querySelector('.fz-arrow i')!
    this.build([this.title, box])
  }

  open(key: string, name: string) {
    this.key = key
    this.was = ''
    this.title.textContent = name
    this.show()
    this.tick()
  }

  /** a few times a second while it is open: what the furnace has now (the page only when it changed) */
  tick() {
    if (!this.isOpen) return
    const f = this.at(this.key)
    const now = f ? `${f.inId}${f.inCount},${f.fuelId}${f.fuelCount},${f.outId}${f.outCount}` : '-'
    if (now !== this.was) {
      this.was = now
      renderSlot(this.els.input, f && stackOf(f.inId, f.inCount))
      renderSlot(this.els.fuel, f && stackOf(f.fuelId, f.fuelCount))
      renderSlot(this.els.output, f && stackOf(f.outId, f.outCount))
    }
    this.flame.style.transform = `scaleY(${f && f.burnMax > 0 ? Math.min(1, f.burn / f.burnMax).toFixed(2) : 0})`
    this.arrow.style.transform = `scaleX(${f ? Math.min(1, f.cook / COOK).toFixed(2) : 0})`
  }
}

export class TradeScreen extends Screen {
  private title = document.createElement('div')
  private list = document.createElement('div')
  private view: TradeView | null = null

  constructor(
    inventory: Inventory,
    ops: (op: InvOp) => void,
    onClose: () => void,
    private trade: (mobId: number, index: number) => void
  ) {
    super(inventory, ops, onClose, 'trade-screen', () => false)
    this.title.className = 'inv-title'
    this.list.className = 'trade-list'
    this.build([this.title, this.list])
  }

  /** what the trader offers now (opens the screen; again after each trade) */
  open(view: TradeView) {
    this.view = view
    this.title.textContent = view.name
    if (this.isOpen) this.render()
    else this.show()
  }

  protected changed() {
    const v = this.view
    if (!v) return
    this.list.replaceChildren(
      ...v.offers.map((o, i) => {
        const row = document.createElement('button')
        row.type = 'button'
        row.className = 'trade-row'
        const icon = ([id, count]: [string, number]) => {
          const el = document.createElement('div')
          el.className = 'item'
          renderSlot(el, { id, count })
          return el
        }
        const to = document.createElement('span')
        to.className = 'to'
        to.textContent = '>'
        const left = document.createElement('small')
        left.textContent = o.left > 0 ? `${o.left} left` : 'Sold out'
        row.append(icon(o.buy), ...(o.buy2 ? [icon(o.buy2)] : []), to, icon(o.sell), left)
        const has = ([id, n]: [string, number]) => countOf(this.inventory, id) >= n
        row.disabled = o.left <= 0 || o.locked || !has(o.buy) || (!!o.buy2 && !has(o.buy2))
        row.setAttribute('aria-label', `${o.buy[1]} ${getItem(o.buy[0])?.name ?? o.buy[0]} for ${o.sell[1]} ${getItem(o.sell[0])?.name ?? o.sell[0]}`)
        row.addEventListener('click', () => this.trade(v.mobId, i))
        return row
      })
    )
  }
}
