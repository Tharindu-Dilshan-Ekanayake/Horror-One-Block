/**
 * The lobby's panels: the Shop, the lucky blocks, the kits, the trophies, one's worlds, and the NEW GAME panel of a PLAY
 * pad. Plain HTML made when each is opened; nothing runs per frame. What they sell and what it costs is in
 * the shared content (server sim/content/data/kits.ts, guns.ts); the player's crystals and bag in wallet.ts.
 */
import { LUCKY_KINDS, luckyKind } from '../../../server/src/sim/content/data/guns.ts'
import { BAG_SLOTS, GOODS, KITS, OFFER, ROLL_PRICE, SPECIALS, TASK_WORDS, type Kit } from '../../../server/src/sim/content/data/kits.ts'
import { PARTY_MOST, type StallId } from '../../../server/src/sim/lobby.ts'
import type Audio from '../audio'
import type { SoloMap } from '../solo'
import { button, el, own, played } from './menu'
import { RollStrip, iconOf, nameOf, type Prize } from './roll'
import { RANGE_GUNS } from './range'
import { TROPHIES } from './trophies'
import { DAILY, RANGE_DAILY, wallet } from './wallet'

export type Page = StallId | 'play' | 'range' | 'trophies'
export type ShopsHost = {
  audio: Audio
  toast(text: string, ms?: number): void
  /** into a world of the player's own (id '' : a new one) */
  solo(id: string, name: string): void
  /** into a friend's world by its code; false: that is no code */
  join(code: string): boolean
  /** into a world open to everyone */
  quick(): void
  /** the pad is for n (resume: a world to go on with, alone) */
  start(n: number, resume: SoloMap | null): void
  /** the NEW GAME panel closed without a START: off the pad */
  stepOff(): void
  /** the range's panel closed: out of its booth */
  leaveRange(): void
  /** is there a server to meet others through? */
  online(): boolean
  /** a round at the shooting range with this gun */
  shoot(gun: string): void
}

const SIZE_KEY = 'horror-party-size'
/** what a party of this many is called */
const sizeName = (n: number) => (n === PARTY_MOST ? 'FULL PARTY' : (['', 'SOLO', 'DUO', 'TRIO', 'SQUAD'][n] ?? `${n} PLAYERS`))
const TITLES: Record<Page, string> = { shop: 'SHOP', lucky: 'LUCKY BLOCKS', kits: 'KIT SHOP', worlds: 'MY WORLDS', play: 'NEW GAME', range: 'SHOOTING RANGE', trophies: 'TROPHIES' }

const picture = (src: string, cls = '') => {
  const i = el('img', cls)
  i.src = src
  i.alt = ''
  return i
}
/** a price with the crystal before it */
const price = (n: number) => {
  const s = el('span', 'lb-price', n ? String(n) : 'FREE')
  if (n) s.prepend(el('i', 'lb-gem'))
  return s
}
const buy = (label: string, cost: number, run: () => void) => {
  const b = el('button', 'lb-buy')
  b.type = 'button'
  if (label) b.append(el('span', '', label))
  if (cost >= 0) b.append(price(cost))
  b.disabled = cost > wallet.crystals
  b.addEventListener('click', run)
  return b
}

export default class Shops {
  private root = el('div', 'lb-over hidden')
  private box = el('div', 'lb-box')
  private title = el('b')
  private purse = el('span', 'lb-price')
  private body = el('div', 'lb-body')
  private strip: RollStrip | null = null
  private size = 1
  page: Page | '' = ''

  constructor(private on: ShopsHost) {
    const head = el('div', 'lb-head')
    const x = button('✕', 'lb-x', () => this.close())
    x.setAttribute('aria-label', 'Close')
    head.append(this.title, this.purse, x)
    this.box.append(head, this.body)
    this.root.append(this.box)
    own(this.root)
    // a tap beside the panel closes it
    this.root.addEventListener('click', e => e.target === this.root && this.close())
    document.body.append(this.root)
    wallet.onChange(() => this.page && this.showPurse())
    try {
      this.size = Math.max(1, Math.min(PARTY_MOST, Number(localStorage.getItem(SIZE_KEY)) || 1))
    } catch {
      // private mode: alone
    }
  }

  get isOpen() {
    return this.page !== ''
  }

  open(page: Page) {
    if (this.page === page) return
    this.page = page
    this.level = 0
    this.title.textContent = TITLES[page]
    this.box.className = `lb-box ${page}`
    this.showPurse()
    this.fill()
    this.root.classList.remove('hidden')
    this.on.audio.playEffect('click')
  }
  /** away; off: a pad's panel closed without a word (step off it) */
  close(off = true) {
    const was = this.page
    if (!was) return
    this.strip?.skip()
    this.strip = null
    this.page = ''
    this.root.classList.add('hidden')
    this.body.replaceChildren()
    if (was === 'play' && off) this.on.stepOff()
    else if (was === 'range' && off) this.on.leaveRange()
  }

  private showPurse() {
    this.purse.replaceChildren(el('i', 'lb-gem'), String(wallet.crystals))
  }

  private fill() {
    const top = this.body.scrollTop
    this.body.replaceChildren(...(this.page === 'shop' ? this.shop() : this.page === 'lucky' ? this.lucky() : this.page === 'kits' ? this.kits() : this.page === 'worlds' ? this.worlds() : this.page === 'range' ? this.range() : this.page === 'trophies' ? this.trophies() : this.play()))
    this.body.scrollTop = top
  }

  // ------------------------------------------------------------ the bag

  /** what comes along into the next world */
  private bag() {
    const row = el('div', 'lb-bag')
    let sure = -1
    for (let i = 0; i < BAG_SLOTS; i++) {
      const s = wallet.bag[i]
      const c = el('button', 'lb-slot')
      c.type = 'button'
      if (s) {
        c.append(picture(iconOf(s[0])), el('small', '', s[1] > 1 ? String(s[1]) : ''))
        c.setAttribute('aria-label', `${nameOf(s[0])}, ${s[1]}`)
        c.addEventListener('click', () => {
          if (sure !== i) {
            sure = i
            return this.on.toast(`${nameOf(s[0])}: tap again to throw it away`)
          }
          wallet.drop(i)
          this.fill()
        })
      } else c.disabled = true
      row.append(c)
    }
    return [el('p', 'lb-note', 'Your bag comes with you into the next game'), row]
  }

  // ------------------------------------------------------------ the Shop

  private shop() {
    const special = el('div', 'lb-grid lb-special')
    for (const g of [...SPECIALS].sort((a, b) => Number(b.id === wallet.offer) - Number(a.id === wallet.offer))) {
      const today = g.id === wallet.offer
      const cost = wallet.priceOf(g.id)
      const card = el('div', `lb-card${today ? ' offer' : ''}`)
      if (today) card.append(el('small', '', `-${Math.round((1 - OFFER) * 100)}%`))
      card.append(picture(iconOf(g.id)), el('b', '', nameOf(g.id)))
      card.append(
        buy('', cost, () => {
          if (!wallet.buy(g.id, 1, cost)) return this.on.toast(wallet.crystals < cost ? 'Not enough crystals' : 'Your bag is full')
          this.on.audio.playEffect('craft')
          this.fill()
        })
      )
      special.append(card)
    }
    const grid = el('div', 'lb-grid')
    for (const g of GOODS) {
      const card = el('div', 'lb-card')
      card.append(picture(iconOf(g.item)), el('b', '', nameOf(g.item)), el('small', '', g.count > 1 ? `x${g.count}` : 'x1'))
      card.append(
        buy('', g.price, () => {
          if (!wallet.buy(g.item, g.count, g.price)) return this.on.toast(wallet.crystals < g.price ? 'Not enough crystals' : 'Your bag is full')
          this.on.audio.playEffect('craft')
          this.fill()
        })
      )
      grid.append(card)
    }
    return [el('p', 'lb-note', `Offer of the day, ${wallet.offerLeft} left`), special, el('p', 'lb-note', 'For the next game'), grid, ...this.bag()]
  }

  // ------------------------------------------------------------ the lucky blocks

  private lucky() {
    const strip = (this.strip = new RollStrip(() => this.on.audio.playEffect('roll')))
    const pool: Prize[] = LUCKY_KINDS.map(k => ({ icon: iconOf(`lucky_${k.id}`), name: k.name, color: k.color }))
    const word = el('p', 'lb-note', 'Win one here, open it in the game')
    const odds = el('div', 'lb-odds')
    LUCKY_KINDS.forEach((k, i) => {
      const r = el('div')
      r.style.setProperty('--c', k.color)
      r.append(picture(pool[i].icon), el('span', '', k.name), el('b', '', `${k.odds}%`))
      odds.append(r)
    })
    const go = el('div', 'lb-go')
    const ready = () => {
      const roll = buy('ROLL', wallet.freeRoll ? 0 : ROLL_PRICE, () => {
        if (!wallet.roll(ROLL_PRICE)) return this.on.toast(wallet.bag.length >= BAG_SLOTS ? 'Your bag is full' : 'Not enough crystals')
        const k = luckyKind(Math.random())
        const prize = pool[LUCKY_KINDS.findIndex(q => q.id === k)]
        // (in the bag at once: a page closed while the strip runs loses nothing)
        wallet.win(`lucky_${k}`)
        word.textContent = ' '
        go.replaceChildren(button('SKIP', 'lb-skip', () => strip.skip()))
        strip.spin(pool, prize, 3600, () => {
          if (this.strip !== strip) return
          word.textContent = `${prize.name}: it is in your bag`
          this.on.audio.playEffect('lucky')
          bag.replaceChildren(...this.bag())
          ready()
        })
      })
      go.replaceChildren(roll)
    }
    const bag = el('div')
    bag.append(...this.bag())
    ready()
    return [strip.root, word, go, odds, bag]
  }

  // ------------------------------------------------------------ the kits

  /** the kit looked at, and which of its levels */
  private kit = ''
  private level = 0

  private kits() {
    this.kit ||= wallet.kit || KITS[0].id
    const grid = el('div', 'lb-tiles')
    for (const k of KITS) {
      const mine = wallet.owns(k.id)
      const b = el('button', `lb-tile${k.id === this.kit ? ' on' : ''}${mine ? ' mine' : ''}`)
      b.type = 'button'
      b.append(picture(iconOf(k.icon)), el('b', '', k.name), mine ? el('small', '', `LVL ${wallet.level(k.id)}`) : price(k.price))
      b.addEventListener('click', () => {
        this.kit = k.id
        this.level = 0
        this.fill()
      })
      grid.append(b)
    }
    return [grid, this.kitCard(KITS.find(k => k.id === this.kit) ?? KITS[0])]
  }

  /** all about one: what is in it at each level, and what has to be done for that level */
  private kitCard(k: Kit) {
    const mine = wallet.owns(k.id)
    const have = mine ? wallet.level(k.id) : 0
    const level = this.level || have || 1
    const card = el('div', 'lb-kit')
    const head = el('div', 'lb-khead')
    const words = el('div', 'lb-words')
    words.append(el('b', '', k.name), el('small', '', k.about))
    const act = !mine
      ? buy('BUY', k.price, () => {
          if (!wallet.buyKit(k.id)) return this.on.toast('Not enough crystals')
          this.on.audio.playEffect('craft')
          this.fill()
        })
      : buy(wallet.kit === k.id ? 'IN USE' : 'USE', -1, () => {
          wallet.pickKit(wallet.kit === k.id ? '' : k.id)
          this.fill()
        })
    if (wallet.kit === k.id) act.classList.add('used')
    head.append(words, act)
    const tabs = el('div', 'lb-lvls')
    for (const n of [1, 2, 3]) {
      const b = button(`LVL ${n}`, n === level ? 'on' : '', () => {
        this.level = n
        this.fill()
      })
      if (mine && n > have) b.classList.add('lock')
      tabs.append(b)
    }
    const has = el('div', 'lb-has')
    for (const [item, n] of k.levels[level - 1]) {
      const c = el('span')
      c.title = nameOf(item)
      c.append(picture(iconOf(item)), el('small', '', n > 1 ? String(n) : ''))
      has.append(c)
    }
    card.append(head, tabs, el('p', '', 'You start each new world with'), has)
    if (level > 1) {
      const q = k.quests[level - 2]
      card.append(el('p', 'lb-perk', k.perks[level - 2].text))
      const quest = el('div', 'lb-quest')
      quest.append(el('b', '', have >= level ? `${q.name}: done` : q.name))
      for (const [what, need] of q.tasks) {
        const n = Math.min(need, wallet.done(k.id, level, what))
        const bar = el('div', 'lb-bar')
        const i = el('i')
        i.style.transform = `scaleX(${n / need})`
        bar.append(i, el('span', '', `${TASK_WORDS[what]}  ${n}/${need}`))
        quest.append(bar)
      }
      if (!mine) quest.append(el('small', '', 'Buy the kit to begin'))
      else if (have < level - 1) quest.append(el('small', '', `First reach level ${level - 1}`))
      card.append(quest)
    }
    return card
  }

  // ------------------------------------------------------------ the trophies

  private trophies() {
    const list = el('div', 'lb-trophies')
    for (const t of [...TROPHIES].sort((a, b) => Number(wallet.has(b.id)) - Number(wallet.has(a.id)))) {
      const won = wallet.has(t.id)
      const row = el('div', `lb-trophy${won ? ' won' : ''}`)
      const words = el('div', 'lb-words')
      words.append(el('b', '', t.name), el('small', '', t.text))
      if (!won) {
        const n = Math.min(t.n, wallet.stat(t.stat))
        const bar = el('div', 'lb-bar')
        const i = el('i')
        i.style.transform = `scaleX(${n / t.n})`
        bar.append(i, el('span', '', `${n}/${t.n}`))
        words.append(bar)
      }
      row.append(picture(iconOf(t.icon)), words, won ? el('span', 'lb-price', 'WON') : price(t.gems))
      list.append(row)
    }
    return [el('p', 'lb-note', `${wallet.trophies} of ${TROPHIES.length} won`), list]
  }

  // ------------------------------------------------------------ one's worlds, a friend's code

  private worlds() {
    const list = el('div', 'hz-worlds')
    const fill = async () => {
      let maps: SoloMap[] = []
      try {
        maps = await (await import('../solo')).listMaps('oneblock')
      } catch {
        // (no storage: only new worlds)
      }
      if (this.page !== 'worlds') return
      list.replaceChildren(...(maps.length ? maps.map(m => this.row(m, fill)) : [el('p', 'lb-note', 'No worlds yet: step on a PLAY pad')]))
    }
    void fill()
    const code = el('input', 'hz-code')
    code.placeholder = 'W05-7KQ'
    code.maxLength = 12
    code.autocomplete = 'off'
    code.spellcheck = false
    code.setAttribute('aria-label', 'The code of a friend')
    const join = () => {
      if (!this.on.join(code.value)) this.on.toast('A code looks like W05-7KQ')
    }
    code.addEventListener('keydown', e => {
      e.stopPropagation()
      if (e.key === 'Enter') join()
    })
    const row = el('div', 'hz-row')
    row.append(code, button('Join', '', join))
    return [list, el('p', 'lb-note', 'A friend is in a world already?'), row, button('Play With Anyone', '', () => this.on.quick())]
  }

  private row(m: SoloMap, again: () => void) {
    const r = el('div', 'hz-world')
    const open = el('button', 'hz-open')
    open.type = 'button'
    if (m.thumb) open.append(picture(m.thumb))
    const words = el('span')
    words.append(el('b', '', m.name), el('small', '', played(m.playTime)))
    open.append(words)
    open.addEventListener('click', () => this.on.solo(m.id, m.name))
    // (a second tap within 3 s: gone for good)
    let sure = -1e9
    const del = button('Delete', 'del', () => {
      if (performance.now() - sure > 3000) {
        sure = performance.now()
        del.textContent = 'Sure?'
        setTimeout(() => (del.textContent = 'Delete'), 3000)
        return
      }
      void import('../solo').then(s => s.removeMap(m.id)).then(again)
    })
    r.append(open, del)
    return r
  }

  // ------------------------------------------------------------ a pad's NEW GAME panel

  private play() {
    const alone = !this.on.online()
    const most = alone ? 1 : PARTY_MOST
    this.size = Math.min(this.size, most)
    const n = el('b', 'hz-n')
    const what = el('p', 'lb-what')
    const seats = el('div', 'lb-seats')
    const more = el('div', 'lb-more')
    let last: SoloMap | null = null
    const set = (v: number) => {
      this.size = Math.max(1, Math.min(most, v))
      n.textContent = String(this.size)
      what.textContent = sizeName(this.size)
      seats.replaceChildren(...Array.from({ length: this.size }, () => el('i')))
      minus.disabled = this.size === 1
      plus.disabled = this.size === most
      // (alone: a world played before goes on)
      more.classList.toggle('hidden', this.size > 1 || !last)
    }
    const minus = button('-', 'step', () => set(this.size - 1))
    const plus = button('+', 'step', () => set(this.size + 1))
    minus.setAttribute('aria-label', 'One player less')
    plus.setAttribute('aria-label', 'One player more')
    const count = el('div', 'hz-count')
    count.append(minus, n, plus)
    const start = (resume: SoloMap | null) => {
      try {
        localStorage.setItem(SIZE_KEY, String(this.size))
      } catch {
        // private mode
      }
      this.close(false)
      this.on.start(this.size, resume)
    }
    set(this.size)
    void import('../solo')
      .then(s => s.listMaps('oneblock'))
      .then(
        maps => {
          if (!maps[0] || this.page !== 'play') return
          last = maps[0]
          more.replaceChildren(button(`Continue ${last.name}`, '', () => start(last)))
          set(this.size)
        },
        () => {}
      )
    const kit = wallet.kit && KITS.find(k => k.id === wallet.kit)
    const brings = el('p', 'lb-note', `${kit ? `Kit: ${kit.name}` : 'No kit'}, ${wallet.bag.length} of ${BAG_SLOTS} in your bag`)
    const out: HTMLElement[] = [count, what, seats, button('START', 'lb-start', () => start(null)), more, brings]
    if (alone) out.push(el('p', 'lb-note', 'No connection: only alone for now'))
    return out
  }

  // ------------------------------------------------------------ the shooting range

  private gun = RANGE_GUNS[0]
  /** the round just over */
  private last: { score: number; paid: number; best: boolean } | null = null

  scored(score: number, paid: number) {
    // (wallet.ts has the best score by now)
    this.last = { score, paid, best: score > 0 && score >= wallet.shot }
    this.open('range')
  }

  private range() {
    const out: HTMLElement[] = []
    const l = this.last
    this.last = null
    if (l) {
      const won = el('p', 'lb-score', String(l.score))
      won.append(el('small', '', l.best ? 'BEST SCORE!' : `best ${wallet.shot}`))
      if (l.paid) {
        const p = price(l.paid)
        p.append(' won')
        won.append(p)
      }
      out.push(won)
    } else out.push(el('p', 'lb-note', wallet.shot ? `Your best score: ${wallet.shot}` : '30 seconds. The far targets are worth more'))
    const grid = el('div', 'lb-grid lb-guns')
    for (const id of RANGE_GUNS) {
      const b = el('button', `lb-card${id === this.gun ? ' on' : ''}`)
      b.type = 'button'
      b.append(picture(iconOf(id)), el('b', '', nameOf(id)))
      b.addEventListener('click', () => {
        this.gun = id
        grid.querySelectorAll('.lb-card').forEach(c => c.classList.toggle('on', c === b))
      })
      grid.append(b)
    }
    const left = wallet.rangeLeft
    const away = el('div', 'lb-more')
    away.append(button('LEAVE', 'lb-leave', () => this.close()))
    out.push(grid, button(l ? 'AGAIN' : 'START', 'lb-start', () => this.on.shoot(this.gun)), away)
    out.push(el('p', 'lb-note', left ? `100 points are a crystal, up to ${left} more today` : `All ${RANGE_DAILY} crystals of today are won. Best score still counts`))
    return out
  }

  /** the gun of the day, into the bag */
  freeGun() {
    if (!wallet.gunReady) return this.on.toast('You had today\'s gun. Come back tomorrow')
    if (!wallet.freeGun()) return this.on.toast('Your bag is full: it needs two free places')
    this.on.audio.playEffect('lucky')
    this.on.toast('A pistol and 24 rounds are in your bag', 3500)
    if (this.page) this.fill()
  }

  /** the pedestal's gift */
  gift() {
    const n = wallet.claim()
    if (!n) return
    this.on.audio.playEffect('lucky')
    this.on.toast(`+${n} crystals. Come back tomorrow for ${DAILY} more`, 3500)
  }
}
