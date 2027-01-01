/**
 * The islands with friends (loaded when a panel first opens: ui/index.ts import()):
 * - Visit: everyone in the server, those who have played the longest first, each with a button to their island
 * - Invite: the player's Boxity friends, each with an Invite button (Boxity tells them and brings them into
 *   this room), and the room's link to send, copied or shared
 * Plain DOM in the busy panel's box, made once; nothing per frame. (It imports nothing: what it needs
 * comes from the host, so the first chunk and this one share no module, and no third chunk is split off.)
 */
/** which game the page is (index.html says so) */
const GAME_TITLE = document.title
const HORROR = document.documentElement.classList.contains('horror')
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

/** copied to the clipboard: the Clipboard API, else a selected text box (an iframe may refuse the API) */
const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    /* the old way below */
  }
  const t = document.createElement('textarea')
  t.value = text
  t.setAttribute('readonly', '')
  t.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
  document.body.appendChild(t)
  t.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  t.remove()
  return ok
}

export type InviteHost = {
  /** the player's Boxity friends ([]: a guest, or none) */
  friends(): Promise<LegionFriend[]>
  /** Boxity's invite into this room (the friend gets a message, and its Join brings them here); true once sent */
  invite(userId: string): Promise<boolean>
  /** signed in to a Boxity account (a guest has no friends list) */
  signedIn(): boolean
  /** this game's slug: friends playing it now come first */
  game: string
  /** players a room seats */
  seats: number
  onClose(): void
}

/** a friend's presence: its order in the list (first: playing this game), its class and words */
const presenceOf = (f: LegionFriend, game: string): [number, string, string] => {
  const p = f.presence
  const s = p?.status ?? 'offline'
  if (s === 'in-game' || s === 'in_game')
    return p?.gameSlug === game ? [0, 'here', `Playing ${GAME_TITLE}`] : [2, 'busy', p?.gameName ? `Playing ${p.gameName}` : 'In a game']
  if (s === 'online') return [1, 'on', 'Online']
  if (s === 'away') return [3, 'away', 'Away']
  return [4, 'off', 'Offline']
}
/** at most this many friends listed */
const FRIENDS_SHOWN = 60

/** Invite: Boxity friends to call into this room, and its link to copy or share */
export class InvitePanel {
  private panel: Panel
  private linkEl = div('friends-link')
  private status = div('friends-error')
  private list = div('friends-list')
  private shareBtn: HTMLButtonElement
  private copyBtn: HTMLButtonElement
  private link = ''
  /** friends invited to this room (their button stays "Invited") */
  private invited = new Set<string>()
  /** the list being filled (a reopen while it loads starts again) */
  private loading = 0

  constructor(private host: InviteHost) {
    this.panel = new Panel('Invite Friends', () => host.onClose())
    const say = (ok: boolean) => {
      this.status.textContent = ok ? 'Link copied: send it to your friends' : 'Could not copy: select the link above and copy it'
      this.status.classList.toggle('ok', ok)
    }
    this.shareBtn = button('Share...', () => {
      void navigator.share?.({ title: GAME_TITLE, text: HORROR ? 'Help! Something is climbing onto my block. Come and play One Block Horror with me!' : 'Come and see my island in Build Your Pixel Island!', url: this.link }).catch(() => {})
    })
    this.copyBtn = button('Copy Link', () => void copy(this.link).then(say))
    this.panel.box.append(
      this.list,
      div('friends-or', 'Or send this link: it opens the game in your server.'),
      this.linkEl,
      this.shareBtn,
      this.copyBtn,
      this.status,
      div('friends-note', HORROR ? `Up to ${this.host.seats} players, each with a block of their own, side by side.` : `Up to ${this.host.seats} players, each on an island of their own. Everyone's island is saved with them.`),
      button('Done', () => this.panel.hide())
    )
  }

  open(link: string) {
    if (link !== this.link) this.invited.clear()
    this.link = link
    this.linkEl.textContent = link
    this.status.textContent = ''
    // phones: the system's share sheet (messages, chat apps)
    this.shareBtn.classList.toggle('hidden', typeof navigator.share !== 'function')
    this.panel.show()
    void this.fillFriends()
    this.copyBtn.focus()
  }

  /** the player's Boxity friends, those playing now first, each with Invite */
  private async fillFriends() {
    const run = ++this.loading
    const host = this.host
    if (!host.signedIn()) {
      this.list.replaceChildren(div('friends-note', 'Signed in to Boxity, your friends list shows here to invite them with one tap.'))
      return
    }
    this.list.replaceChildren(div('friends-note', 'Loading your friends...'))
    let friends: LegionFriend[] = []
    try {
      friends = await host.friends()
    } catch {
      friends = []
    }
    if (run !== this.loading) return
    if (!friends.length) {
      this.list.replaceChildren(div('friends-note', 'No Boxity friends yet: add friends on Boxity, or send them the link below.'))
      return
    }
    const sorted = friends
      .map(f => ({ f, p: presenceOf(f, host.game), name: f.displayName || f.username || 'Friend' }))
      .sort((a, b) => a.p[0] - b.p[0] || a.name.localeCompare(b.name))
      .slice(0, FRIENDS_SHOWN)
    const rows = sorted.map(({ f, p, name }) => {
      const row = div(`friend-row friend-${p[1]}`)
      const pic = div('friend-pfp', name.slice(0, 1).toUpperCase())
      if (f.pfp) {
        const img = new Image()
        img.alt = ''
        img.decoding = 'async'
        img.loading = 'lazy'
        img.referrerPolicy = 'no-referrer'
        img.onerror = () => img.remove()
        img.src = f.pfp
        pic.append(img)
      }
      const who = div('friend-who')
      who.append(div('friend-name', name), div('friend-status', p[2]))
      const sent = this.invited.has(f._id)
      const btn = button(sent ? 'Invited' : 'Invite', () => {
        btn.disabled = true
        btn.textContent = '...'
        void host
          .invite(f._id)
          .catch(() => false)
          .then(ok => {
            if (ok) this.invited.add(f._id)
            btn.textContent = ok ? 'Invited' : 'Try again'
            btn.disabled = ok
          })
      })
      btn.classList.add('friend-invite')
      btn.disabled = sent
      row.append(pic, who, btn)
      return row
    })
    this.list.replaceChildren(div('friends-or', 'Your friends'), ...rows)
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
