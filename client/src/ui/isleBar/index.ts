/**
 * The bar at the top middle in play (nothing of the game's at the top left: Boxity's menu). Its first button
 * takes the player between their own island and the event island in the middle: "Event Island" while they are
 * on their own, "My Island" everywhere else (the same as the H key). "Visit" (G) lists the players in the server
 * to go and see their islands; "Boat" (R) puts the player in a boat, and in one says "Get Out". "Invite", in a private room: its code to
 * send to friends (ui/friends). A line under them says how joining goes when no room is in for a while (the player
 * is on their island and builds meanwhile: a quick join is not worth a word).
 * On a computer the mouse is the game's while playing, so each button shows its key.
 * Plain DOM, changed only when the place, the room or visibility changes: nothing per frame.
 */
export type IsleKey = 'isleHome' | 'visit' | 'boat'

/** a room not in after this long (ms) is spoken of */
const STATUS_MS = 3000

export default class IsleBar {
  /** keyOf: the key that does what a button does ('': none to show, a phone) */
  constructor(onGo: () => void, onVisit: () => void, onBoat: () => void, onInvite: () => void, private keyOf: (a: IsleKey) => string) {
    this.bar.className = 'ground-bar hidden'
    this.go.type = 'button'
    this.go.className = 'ground-btn'
    this.visit.type = this.boat.type = 'button'
    this.visit.className = 'ground-btn ground-visit'
    this.visit.title = 'See the players in this server and visit their islands'
    this.boat.className = 'ground-btn ground-boat'
    this.invite.type = 'button'
    this.invite.className = 'ground-btn ground-invite hidden'
    this.invite.title = 'Invite friends: the room code to send them'
    this.invite.innerHTML = '<i class="ground-invite-icon"></i><span>Invite</span>'
    for (const [b, run] of [
      [this.go, onGo],
      [this.visit, onVisit],
      [this.boat, onBoat],
      [this.invite, onInvite]
    ] as const) {
      // (a tap here is not a look or a tap on the world under it)
      b.addEventListener('pointerdown', e => e.stopPropagation())
      b.addEventListener('touchstart', e => e.stopPropagation(), { passive: true })
      b.addEventListener('click', e => {
        e.stopPropagation()
        run()
      })
    }
    this.status.className = 'ground-status hidden'
    this.status.setAttribute('aria-live', 'polite')
    this.bar.append(this.go, this.visit, this.boat, this.invite, this.status)
    document.body.appendChild(this.bar)
    this.paint()
  }

  private readonly bar = document.createElement('div')
  readonly go = document.createElement('button')
  readonly visit = document.createElement('button')
  readonly boat = document.createElement('button')
  private readonly invite = document.createElement('button')
  private readonly status = document.createElement('div')
  private statusTimer: ReturnType<typeof setTimeout> | 0 = 0
  private shown = false
  private home = false
  private afloat = false
  private solo = false
  private code = ''

  /** whether the bar is up: play on screen on the islands */
  set(shown: boolean) {
    if (shown === this.shown) return
    this.shown = shown
    // (a key bound to something else since)
    if (shown) this.paint()
    this.bar.classList.toggle('hidden', !shown)
  }

  /** is the player on their own island now? (asked every frame: the DOM changes only when the answer does) */
  setHome(on: boolean) {
    if (on === this.home) return
    this.home = on
    this.paint()
  }

  /** is the player in a boat now? (asked every frame, as setHome) */
  setBoating(on: boolean) {
    if (on === this.afloat) return
    this.afloat = on
    this.paint()
  }

  /** single player: nobody to visit */
  setSolo(on: boolean) {
    if (on === this.solo) return
    this.solo = on
    this.show()
  }

  private key(a: IsleKey) {
    const k = this.keyOf(a)
    return k ? `<kbd class="ground-key">${k}</kbd>` : ''
  }

  private paint() {
    const home = this.home
    this.visit.innerHTML = `<i class="ground-visit-icon"></i><span>Visit</span>${this.key('visit')}`
    this.boat.innerHTML = `<i class="ground-boat-icon"></i><span>${this.afloat ? 'Get Out' : 'Boat'}</span>${this.key('boat')}`
    this.boat.title = this.afloat ? 'Out of the boat (Jump does it too)' : 'Get in a boat and row between the islands'
    this.go.classList.toggle('to-event', home)
    this.go.title = home ? 'To the event island in the middle, where everyone meets' : 'Back to your own island'
    this.go.innerHTML = (home ? '<i class="ground-event-icon"></i><span>Event Island</span>' : '<i class="ground-home-icon"></i><span>My Island</span>') + this.key('isleHome')
  }

  /** no room yet: how joining one goes, said once it takes long, or at once (now) ('' : in a room) */
  setStatus(text: string, now = false) {
    if (!text || now) {
      if (this.statusTimer) clearTimeout(this.statusTimer)
      this.statusTimer = 0
      this.status.classList.toggle('hidden', !text)
    } else if (!this.statusTimer && this.status.classList.contains('hidden'))
      this.statusTimer = setTimeout(() => {
        this.statusTimer = 0
        this.status.classList.remove('hidden')
      }, STATUS_MS)
    if (text && text !== this.status.textContent) this.status.textContent = text
  }

  /** which of them are up */
  private show() {
    this.visit.classList.toggle('hidden', this.solo)
    this.invite.classList.toggle('hidden', !this.code)
  }

  /** the private room's code ('' : not a private room, no Invite button) */
  setInvite(code: string) {
    if (code === this.code) return
    this.code = code
    this.show()
  }
}
