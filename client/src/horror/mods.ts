/**
 * The modifiers' button (sim/horror.ts openVote): each morning three of them to choose from, everybody has a
 * vote, and the one that won holds until the next. While they are laid out the button counts down; after that
 * it shows what holds. The page is written only when something changed; nothing runs per frame.
 */
import { MODIFIERS, type ModView } from '../../../server/src/sim/content/data/modifiers.ts'
import { isMobile, setText } from '../utils'
import { button, el, own } from './menu'
import { iconOf } from './roll'

const BY_ID = new Map(MODIFIERS.map(m => [m.id, m]))

export default class Mods {
  readonly button = el('button', 'md-btn hidden')
  readonly root = el('div', 'md-over hidden')
  private icon = el('img')
  private name = el('b')
  private more = el('small')
  private cards = el('div', 'md-cards')
  private left = el('span')
  private view: ModView | null = null
  private till = 0
  private mine = -1
  private set = ''
  private was = ''
  isOpen = false

  constructor(
    private on: {
      /** first: not a change of mind */
      vote(i: number, first: boolean): void
      opened(): void
      closed(): void
      /** may the panel come up now? */
      free(): boolean
      say(text: string): void
      /** the choice is made: this one holds from now on */
      chosen(name: string, text: string, color: string): void
    }
  ) {
    this.button.type = 'button'
    this.icon.alt = ''
    const words = el('span')
    words.append(this.name, this.more)
    this.button.append(this.icon, words)
    own(this.button)
    this.button.addEventListener('click', () => this.press())
    const head = el('div', 'md-head')
    const x = button('✕', 'md-x', () => this.close())
    x.setAttribute('aria-label', 'Close')
    head.append(el('b', '', 'MODIFIERS'), this.left, x)
    const box = el('div', 'md-box')
    box.append(head, this.cards, el('p', '', 'One for everybody, until tomorrow morning'))
    this.root.append(box)
    own(this.root)
    this.root.addEventListener('click', e => e.target === this.root && this.close())
    document.body.append(this.root)
  }

  /** the modifier that holds */
  get active() {
    return this.view?.on ?? ''
  }

  /** what the world says of them (null: no world) */
  show(v: ModView | null) {
    const first = !this.view
    this.view = v
    this.button.classList.toggle('hidden', !v || (!v.o.length && !v.on))
    if (!v) {
      this.set = this.was = ''
      this.close()
      return
    }
    this.till = performance.now() + v.left * 1000
    const set = v.o.join()
    if (set !== this.set) {
      this.set = set
      this.mine = -1
      if (set) this.lay(v)
      else this.close()
    }
    if (v.on !== this.was) {
      this.was = v.on
      const m = BY_ID.get(v.on)
      if (m && !first) this.on.chosen(m.name, m.text, m.color)
    }
    this.cards.querySelectorAll('i').forEach((n, i) => setText(n, v.n[i] ? `${v.n[i]} vote${v.n[i] > 1 ? 's' : ''}` : ' '))
    const m = BY_ID.get(v.on)
    this.button.classList.toggle('vote', !!set)
    this.button.style.setProperty('--c', set ? '#ffd23f' : (m?.color ?? '#fff'))
    const icon = iconOf(set ? 'lucky_gun' : (m?.icon ?? ''))
    if (this.icon.src !== icon) this.icon.src = icon
    setText(this.name, set ? 'MODIFIERS' : (m?.name ?? ''))
    if (!set) setText(this.more, isMobile ? 'active' : 'active today')
    this.tick()
  }

  /** a few times a second: the time left */
  tick() {
    if (!this.set) return
    const s = Math.max(0, Math.ceil((this.till - performance.now()) / 1000))
    const t = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
    if (this.left.textContent === t) return
    setText(this.left, t)
    setText(this.more, this.mine < 0 ? `${isMobile ? 'choose' : 'press L'}  ${t}` : `voted  ${t}`)
  }

  private lay(v: ModView) {
    this.cards.replaceChildren(
      ...v.o.map((id, i) => {
        const m = BY_ID.get(id)
        const b = el('button', 'md-card')
        b.type = 'button'
        b.style.setProperty('--c', m?.color ?? '#fff')
        const pic = el('img')
        pic.alt = ''
        pic.src = iconOf(m?.icon ?? '')
        const words = el('span')
        words.append(el('b', '', m?.name ?? id), el('small', '', m?.text ?? ''))
        b.append(pic, words, el('i', '', ' '))
        b.addEventListener('click', () => {
          const first = this.mine < 0
          this.mine = i
          this.cards.querySelectorAll('.md-card').forEach((c, k) => c.classList.toggle('on', k === i))
          this.on.vote(i, first)
          // (said at once, not with the next second)
          setText(this.left, '')
          this.tick()
          setTimeout(() => this.close(), 350)
        })
        return b
      })
    )
  }

  /** the button, or its key */
  press() {
    if (this.isOpen) return this.close()
    if (!this.view || !this.on.free()) return
    if (!this.set) {
      const m = BY_ID.get(this.view.on)
      if (m) this.on.say(`${m.name}: ${m.text}`)
      return
    }
    this.isOpen = true
    this.root.classList.remove('hidden')
    this.on.opened()
  }
  close() {
    if (!this.isOpen) return
    this.isOpen = false
    this.root.classList.add('hidden')
    this.on.closed()
  }
}
