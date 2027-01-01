/**
 * The islands with friends (loaded when a panel first opens: ui/index.ts import()):
 * - Visit: everyone in the server, those who have played the longest first, each with a button to their island
 * (Inviting friends is Boxity's: its toolbar's Invite brings them into the room told to it, updateRoom.)
 * Plain DOM in the busy panel's box, made once; nothing per frame. (It imports nothing: what it needs
 * comes from the host, so the first chunk and this one share no module, and no third chunk is split off.)
 */
const div = (className: string, text = '') => {
  const d = document.createElement('div')
  d.className = className
  d.textContent = text
  return d
}
const button = (text: string, run: () => void) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'button'
  b.textContent = text
  b.addEventListener('click', run)
  return b
}
/** the dark backdrop and box (the busy panel's look); a tap outside the box or Escape closes it */
class Panel {
  readonly el = document.createElement('div')
  readonly box = div('busy-box friends-box')
  private shown = false
  constructor(
    title: string,
    private closed: () => void
  ) {
    this.el.className = 'busy-panel friends-panel hidden'
    this.box.setAttribute('role', 'dialog')
    this.box.setAttribute('aria-modal', 'true')
    this.box.append(div('busy-title', title))
    this.el.append(this.box)
    // (taps and keys here are not the game's)
    this.el.addEventListener('pointerdown', e => e.stopPropagation())
    this.el.addEventListener('touchstart', e => e.stopPropagation(), { passive: true })
    this.el.addEventListener('keydown', e => {
      e.stopPropagation()
      if (e.key === 'Escape') this.hide()
    })
    this.el.addEventListener('click', e => e.target === this.el && this.hide())
    document.body.appendChild(this.el)
  }
  show() {
    this.shown = true
    this.el.classList.remove('hidden')
  }
  hide() {
    if (!this.shown) return
    this.shown = false
    this.el.classList.add('hidden')
    this.closed()
  }
}

/** a player in the server (server/src/sim/plots.ts VisitRow) */
type VisitRow = { id: string; name: string; plot: number; played: number }
export type VisitHost = {
  /** ask the server who is here (show() has the answer) */
  ask(): void
  /** this player's own session id */
  me(): string
  /** the island they stand on (-1: none) */
  at(): number
  /** go there */
  go(row: VisitRow): void
  onClose(): void
}
/** the list is asked for again this often while it is open (ms) */
const VISITS_EVERY = 5000
/** each island's colour, by its place in the server */
const ISLE_COLORS = ['#c0563f', '#c98a22', '#5b8f2f', '#2f8f8a', '#4b6cb7', '#8a55b5']

/** a play time in words */
export const playedText = (s: number) => {
  const m = Math.floor(s / 60)
  if (m < 1) return 'Just started'
  if (m < 60) return `Played ${m} min`
  const h = Math.floor(m / 60)
  return h < 100 && m % 60 ? `Played ${h} h ${m % 60} min` : `Played ${h} h`
}

/** Visit: the players in this server, the longest player at the top, and the way to each one's island */
export class VisitPanel {
  private panel: Panel
  private list = div('friends-list visit-list')
  private note = div('friends-note')
  private timer: ReturnType<typeof setInterval> | undefined
  /** what the rows show now (they are made again only when it changes) */
  private shownKey = ''
  isOpen = false

  constructor(private host: VisitHost) {
    this.panel = new Panel('Visit Players', () => {
      clearInterval(this.timer)
      this.isOpen = false
      host.onClose()
    })
    this.panel.box.append(div('friends-or', 'See what they have built. Those who have played the longest are at the top.'), this.list, this.note, button('Close', () => this.hide()))
  }

  open() {
    if (this.isOpen) return
    this.isOpen = true
    this.shownKey = ''
    this.list.replaceChildren(div('friends-note', 'Looking who is here...'))
    this.note.textContent = ''
    this.panel.show()
    ;(this.panel.box.lastElementChild as HTMLElement).focus()
    this.host.ask()
    this.timer = setInterval(() => this.host.ask(), VISITS_EVERY)
  }
  hide() {
    this.panel.hide()
  }

  /** the server's answer */
  show(rows: VisitRow[]) {
    if (!this.isOpen) return
    const me = this.host.me()
    const at = this.host.at()
    const sorted = [...rows].sort((a, b) => b.played - a.played || a.name.localeCompare(b.name))
    const key = sorted.map(r => `${r.id},${r.name},${r.plot},${Math.floor(r.played / 60)}`).join('|') + at
    if (key === this.shownKey) return
    this.shownKey = key
    this.list.replaceChildren(
      ...sorted.map((r, i) => {
        const mine = r.id === me
        const row = div(`friend-row visit-row${mine ? ' visit-me' : ''}`)
        const pic = div('friend-pfp', r.name.slice(0, 1).toUpperCase())
        pic.style.background = ISLE_COLORS[r.plot % ISLE_COLORS.length]
        const who = div('friend-who')
        who.append(div('friend-name', mine ? `${r.name} (you)` : r.name), div('visit-played', playedText(r.played)))
        const here = r.plot === at
        const btn = button(here ? 'Here' : mine ? 'Home' : 'Visit', () => {
          this.hide()
          this.host.go(r)
        })
        btn.disabled = here
        btn.classList.add('friend-invite', 'visit-go')
        row.append(div(`visit-rank${i === 0 && sorted.length > 1 ? ' first' : ''}`, String(i + 1)), pic, who, btn)
        return row
      })
    )
    this.note.textContent = sorted.length > 1 ? '' : 'Nobody else is in this server yet. Players who join show up here.'
  }
}
