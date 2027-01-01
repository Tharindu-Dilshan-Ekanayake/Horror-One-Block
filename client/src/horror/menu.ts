/**
 * The One Block horror's title menu (the page as it opens; the pixel islands, ?isles, have none), and the
 * screen a party waits on until everyone is in. Plain HTML over the loading picture (index.html __scene),
 * made once; nothing runs per frame.
 */
import './horror.css'
import type { SoloMap } from '../solo'
import type { PartyInfo } from '../network'

/** players in a party (the server: sim/oneblock.ts ISLE_SLOTS) */
const PARTY_MIN = 2
const PARTY_MAX = 5
const PARTY_KEY = 'horror-party-size'

export type MenuHost = {
  /** into a world of the player's own on this device (id '' : a new one) */
  solo(id: string, name: string): void
  /** a new party world for n players */
  party(n: number): void
  /** into a friend's world by its code; false: that is no code */
  join(code: string): boolean
  /** into a world open to everyone */
  quick(): void
  options(): void
}

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  e.className = cls
  if (text) e.textContent = text
  return e
}
export const button = (text: string, cls: string, run: () => void) => {
  const b = el('button', `hz-btn ${cls}`, text)
  b.type = 'button'
  b.addEventListener('click', run)
  return b
}
export const played = (s: number) => (s < 60 ? 'just begun' : s < 3600 ? `${Math.floor(s / 60)} min played` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min played`)
/** taps and keys on these screens are not the game's */
export const own = (e: HTMLElement) => {
  e.addEventListener('pointerdown', ev => ev.stopPropagation())
  e.addEventListener('touchstart', ev => ev.stopPropagation(), { passive: true })
}

export class TitleMenu {
  private root = el('div', 'hz-menu hidden')
  private why = el('div', 'hz-why hidden')
  private pages = { home: el('div', 'hz-page'), solo: el('div', 'hz-page hidden'), party: el('div', 'hz-page hidden') }
  private going = el('button', 'hz-btn big hidden')
  private goingName = el('small')
  private list = el('div', 'hz-worlds')
  private size = 2
  private last: SoloMap | null = null
  isOpen = false

  constructor(private host: MenuHost) {
    const scene = (window as unknown as { __scene?: () => HTMLElement }).__scene?.()
    if (scene) this.root.append(scene)
    const box = el('div', 'hz-box')
    const { home, solo, party } = this.pages
    // ---- home
    this.going.type = 'button'
    this.going.append(el('span', '', 'Continue'), this.goingName)
    this.going.addEventListener('click', () => this.last && host.solo(this.last.id, this.last.name))
    home.append(
      this.going,
      button('Play Alone', 'big', () => this.go('solo')),
      button('Play With Friends', 'big red', () => this.go('party')),
      button('Options', '', () => host.options())
    )
    // ---- alone: the worlds on this device
    solo.append(el('h2', '', 'Play Alone'), button('New World', 'big red', () => host.solo('', `Block ${1 + this.count}`)), this.list, button('Back', '', () => this.go('home')))
    // ---- a party
    const n = el('b', 'hz-n')
    const set = (v: number) => {
      this.size = Math.max(PARTY_MIN, Math.min(PARTY_MAX, v))
      n.textContent = String(this.size)
      less.disabled = this.size === PARTY_MIN
      more.disabled = this.size === PARTY_MAX
    }
    const less = button('-', 'step', () => set(this.size - 1))
    const more = button('+', 'step', () => set(this.size + 1))
    less.setAttribute('aria-label', 'One player less')
    more.setAttribute('aria-label', 'One player more')
    try {
      this.size = Number(localStorage.getItem(PARTY_KEY)) || 2
    } catch {
      // private mode: two
    }
    set(this.size)
    const count = el('div', 'hz-count')
    count.append(less, n, more)
    const code = el('input', 'hz-code')
    code.placeholder = 'W05-7KQ'
    code.maxLength = 12
    code.autocomplete = 'off'
    code.spellcheck = false
    code.setAttribute('aria-label', 'The code of a friend')
    const bad = el('div', 'hz-bad')
    const join = () => {
      bad.textContent = host.join(code.value) ? '' : 'A code looks like W05-7KQ'
    }
    code.addEventListener('keydown', e => {
      e.stopPropagation()
      if (e.key === 'Enter') join()
    })
    const row = el('div', 'hz-row')
    row.append(code, button('Join', '', join))
    party.append(
      el('h2', '', 'New Game'),
      el('p', '', 'How many of you?'),
      count,
      button('Start', 'big red', () => {
        try {
          localStorage.setItem(PARTY_KEY, String(this.size))
        } catch {
          // private mode
        }
        host.party(this.size)
      }),
      el('p', '', 'A friend is in already?'),
      row,
      bad,
      button('Play With Anyone', '', () => host.quick()),
      button('Back', '', () => this.go('home'))
    )
    box.append(this.why, home, solo, party)
    this.root.append(box)
    own(this.root)
    document.body.append(this.root)
  }

  private count = 0

  private go(page: keyof typeof this.pages) {
    for (const k in this.pages) this.pages[k as keyof typeof this.pages].classList.toggle('hidden', k !== page)
    this.root.classList.toggle('sub', page !== 'home')
    this.why.classList.add('hidden')
  }

  /** the menu up; why: what happened to the world just left ('' : nothing to say) */
  open(why = '') {
    this.isOpen = true
    this.go('home')
    this.why.textContent = why
    this.why.classList.toggle('hidden', !why)
    this.root.classList.remove('hidden')
    void this.refresh()
  }
  close() {
    this.isOpen = false
    this.root.classList.add('hidden')
  }

  /** the player's worlds (kept on this device), the last played first */
  private async refresh() {
    let maps: SoloMap[] = []
    try {
      maps = await (await import('../solo')).listMaps('oneblock')
    } catch {
      // (no storage: only new worlds)
    }
    this.count = maps.length
    this.last = maps[0] ?? null
    this.going.classList.toggle('hidden', !this.last)
    if (this.last) this.goingName.textContent = `${this.last.name}, ${played(this.last.playTime)}`
    this.list.replaceChildren(...maps.map(m => this.row(m)))
  }

  private row(m: SoloMap) {
    const r = el('div', 'hz-world')
    const open = el('button', 'hz-open')
    open.type = 'button'
    if (m.thumb) {
      const i = el('img')
      i.src = m.thumb
      i.alt = ''
      open.append(i)
    }
    const words = el('span')
    words.append(el('b', '', m.name), el('small', '', played(m.playTime)))
    open.append(words)
    open.addEventListener('click', () => this.host.solo(m.id, m.name))
    // (a second tap within 3 s: gone for good)
    let sure = 0
    const del = button('Delete', 'del', () => {
      if (performance.now() - sure > 3000) {
        sure = performance.now()
        del.textContent = 'Sure?'
        setTimeout(() => (del.textContent = 'Delete'), 3000)
        return
      }
      void import('../solo').then(s => s.removeMap(m.id)).then(() => this.refresh())
    })
    r.append(open, del)
    return r
  }
}

/** a party on its way in: who is here, the code for the rest, START for whoever made it */
export class PartyWait {
  private root = el('div', 'hz-party hidden')
  private line = el('div', 'hz-wait')
  private bar = el('div', 'hz-seats')
  private names = el('div', 'hz-names')
  private code = el('b')
  private codeBox = el('div', 'hz-share')
  private start: HTMLButtonElement
  private copied: HTMLButtonElement
  isOpen = false

  constructor(on: { start(): void; leave(): void; invite(): void }) {
    const scene = (window as unknown as { __scene?: () => HTMLElement }).__scene?.()
    if (scene) this.root.append(scene)
    this.copied = button('Copy', '', () => {
      const text = this.code.textContent ?? ''
      const said = (ok: boolean) => {
        this.copied.textContent = ok ? 'Copied' : 'Copy'
        setTimeout(() => (this.copied.textContent = 'Copy'), 2000)
      }
      // (no clipboard on a page without https: the code can be read out)
      if (!navigator.clipboard) return said(false)
      navigator.clipboard.writeText(text).then(() => said(true), () => said(false))
    })
    this.codeBox.append(el('span', '', 'Your code'), this.code, this.copied, button('Send a link', '', on.invite))
    this.start = button('Start Now', 'big red', on.start)
    const box = el('div', 'hz-box')
    box.append(this.line, this.bar, this.names, this.codeBox, this.start, button('Leave', '', on.leave))
    this.root.append(box)
    own(this.root)
    document.body.append(this.root)
  }

  show(p: PartyInfo, code: string) {
    this.isOpen = true
    const here = p.names.length
    this.line.textContent = here < p.size ? `Waiting for your party... ${here} of ${p.size}` : 'Everyone is here'
    const seats: HTMLElement[] = []
    for (let i = 0; i < p.size; i++) seats.push(el('i', i < here ? 'on' : ''))
    this.bar.replaceChildren(...seats)
    this.names.replaceChildren(...p.names.map(n => el('span', '', n)))
    this.code.textContent = code
    this.codeBox.classList.toggle('hidden', !code)
    this.start.classList.toggle('hidden', !p.mine)
    this.start.textContent = here < 2 ? 'Start Alone' : 'Start Now'
    this.root.classList.remove('hidden')
  }
  hide() {
    this.isOpen = false
    this.root.classList.add('hidden')
  }
}
