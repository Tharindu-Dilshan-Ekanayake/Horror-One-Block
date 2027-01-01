/**
 * Items for watching videos (server/src/videoRewards.ts; the list: sim/content/data/videos.ts): a panel opened
 * from the bag and from the lobby. Boxity plays the video and the game server checks it, counts it and hands the
 * item out. Also the Revive button of the death screen (Respawn beside it is free). Nothing here runs per frame; the panel is made when it first opens.
 */
import './videos.css'
import { boxity } from '../bloxity'
import { videoRevive, videoState, videoTake, videoWatched, type VideoState } from '../network/api'
import { VIDEO_BY_ID } from '../../../server/src/sim/content/data/videos.ts'
import { button, el, own } from './menu'
import { iconOf } from './roll'

export type VideosHost = {
  toast(text: string, ms?: number): void
  /** in a world of the horror, alive: an item can go into the bag now */
  inWorld(): boolean
  /** single player: the items go through this device's own world */
  solo(): boolean
  /** hand out what is owed (single player: these; a room: what its server has) */
  give(owed: Record<string, number>): void
  opened(): void
  closed(): void
}

/** a video watched is told to the server this often, if the internet drops meanwhile (ms) */
const TELL_AGAIN = [0, 1500, 5000]
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

export default class Videos {
  private root = el('div', 'vd-over hidden')
  private list = el('div', 'vd-list')
  private line = el('div', 'vd-say')
  private state: VideoState | null = null
  private busy = false
  /** no video before then (performance.now) */
  private until = 0
  private clock: ReturnType<typeof setInterval> | null = null
  isOpen = false

  constructor(private on: VideosHost) {
    const head = el('div', 'vd-head')
    const x = button('✕', 'vd-x', () => this.close())
    x.setAttribute('aria-label', 'Close')
    head.append(el('b', '', 'FREE ITEMS'), x)
    const box = el('div', 'vd-box')
    box.append(head, this.list, this.line)
    this.root.append(box)
    own(this.root)
    this.root.addEventListener('click', e => e.target === this.root && this.close())
    document.addEventListener('keydown', e => e.key === 'Escape' && this.close())
    document.body.append(this.root)
    // the player lands back in the game, not in this panel
    boxity.onAdBreak.on(active => {
      if (!active) return
      this.hide()
      if (this.reviving) this.deathScreen?.classList.add('away')
    })
  }

  open(say = '') {
    if (!boxity.adsAvailable()) return this.on.toast('No video right now, try again later')
    this.isOpen = true
    this.root.classList.remove('hidden')
    this.on.opened()
    this.say(say || 'Watch a video, get the item. Your count is saved.')
    this.fill()
    this.tick()
    void videoState().then(
      s => this.have(s),
      () => this.state || this.say('The list did not load: check your internet and try again')
    )
  }
  close() {
    if (!this.isOpen) return
    this.hide()
    this.on.closed()
  }
  private hide() {
    this.isOpen = false
    this.root.classList.add('hidden')
    if (this.clock) clearInterval(this.clock)
    this.clock = null
  }

  private say(text: string) {
    this.line.textContent = text
  }
  private have(s: VideoState) {
    this.state = s
    if (!this.isOpen) return
    this.fill()
    const waiting = Object.entries(s.owed).map(([id, n]) => `${n > 1 ? `${n} x ` : ''}${VIDEO_BY_ID.get(id)?.name ?? id}`)
    if (waiting.length && !this.on.inWorld()) this.say(`Waiting for you in your world: ${waiting.join(', ')}`)
  }

  private fill() {
    const s = this.state
    const left = Math.ceil((this.until - performance.now()) / 1000)
    this.list.replaceChildren(
      ...(s?.items ?? []).flatMap(o => {
        const v = VIDEO_BY_ID.get(o.id)
        if (!v) return []
        const row = el('div', o.best ? 'vd-row best' : 'vd-row')
        const pic = el('img')
        pic.alt = ''
        pic.src = iconOf(v.icon)
        const words = el('div')
        words.append(el('b', '', v.name), el('small', '', v.description))
        if (o.best) words.firstElementChild!.after(el('em', '', 'BEST'))
        const b = button(`${Math.min(s!.seen[o.id] ?? 0, o.videos - 1)}/${o.videos}`, '', () => void this.watch(o.id))
        b.title = 'Watch a video'
        b.disabled = this.busy || left > 0
        row.append(pic, words, b)
        return [row]
      })
    )
  }
  /** after a video Boxity may want a pause before the next */
  private tick() {
    if (this.clock || this.until <= performance.now()) return
    const step = () => {
      const left = Math.ceil((this.until - performance.now()) / 1000)
      if (left > 0) return this.say(`Next video in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`)
      if (this.clock) clearInterval(this.clock)
      this.clock = null
      this.say('')
      this.fill()
    }
    this.clock = setInterval(step, 1000)
    step()
  }

  private async watch(id: string) {
    if (this.busy) return
    this.busy = true
    this.fill()
    const r = await boxity.watchVideo(id).catch(() => ({ status: 'error' }) as Awaited<ReturnType<typeof boxity.watchVideo>>)
    this.busy = false
    if (r.status !== 'completed' || !r.rewardToken) {
      if (r.retryAfterMs) this.until = performance.now() + r.retryAfterMs
      const why = 'No video right now, try again later'
      if (!this.isOpen) return this.open(why)
      this.say(why)
      this.fill()
      return this.tick()
    }
    // (an ad that says nothing of its start: the panel goes now)
    this.hide()
    this.on.closed()
    for (const ms of TELL_AGAIN) {
      await wait(ms)
      try {
        const s = await videoWatched(id, r.rewardToken)
        this.have(s)
        const v = VIDEO_BY_ID.get(id)!
        const need = s.items.find(o => o.id === id)?.videos ?? v.videos
        if (!s.won) return this.on.toast(`${v.name}: ${s.seen[id] ?? 0} of ${need} videos`, 3500)
        if (!this.on.inWorld()) return this.on.toast(`${v.name}: it is waiting for you in your world`, 4500)
        return void this.deliver()
      } catch (e) {
        console.warn('[videos] not counted yet', e)
      }
    }
    this.on.toast('The video could not be counted: check your internet', 4500)
  }

  // ---- back where one fell
  private deathScreen: HTMLElement | null = null
  private reviving = false
  /** this death (a number each), video revives since the last respawn, and revives paid for but not used */
  private death = 0
  private revives = 0
  private kept = 0
  /** the player died: Revive beside Respawn, if Boxity has a video. back: bring them back (false: they are back already) */
  async died(screen: HTMLElement, b: HTMLButtonElement, back: () => boolean) {
    const death = ++this.death
    this.deathScreen = screen
    const most = this.kept ? 0 : await boxity.revives()
    if (death !== this.death || (!this.kept && this.revives >= most)) return
    b.textContent = this.kept ? 'Revive' : '\u25b6 Revive here'
    b.title = this.kept ? '' : 'Watch a video, come back where you fell'
    b.disabled = false
    b.classList.remove('hidden')
    b.onclick = () => void this.revive(screen, b, back)
  }
  /** back by Respawn: the next death has its revives again */
  respawned() {
    this.death++
    this.revives = 0
  }
  private async revive(screen: HTMLElement, b: HTMLButtonElement, back: () => boolean) {
    if (this.reviving) return
    const death = this.death
    b.disabled = true
    if (!this.kept) {
      this.reviving = true
      const ok = await this.paid()
      this.reviving = false
      if (!ok) {
        screen.classList.remove('away')
        b.textContent = 'No video right now'
        return
      }
      this.kept++
    }
    // (they pressed Respawn meanwhile: it is not lost)
    if (death !== this.death || !back()) return this.on.toast('Your revive is kept for the next time', 4000)
    this.death++
    this.kept--
    this.revives++
  }
  /** a video watched to its end, and the server says it counts */
  private async paid() {
    const r = await boxity.watchRevive().catch(() => null)
    if (r?.status !== 'completed' || !r.rewardToken) return false
    for (const ms of TELL_AGAIN) {
      await wait(ms)
      try {
        return (await videoRevive(r.rewardToken)).ok
      } catch (e) {
        console.warn('[videos] the revive is not counted yet', e)
      }
    }
    return false
  }

  /** what was earned and is not in a bag yet: into this world's */
  async deliver() {
    if (!this.on.inWorld()) return
    if (!this.on.solo()) return this.on.give({})
    try {
      const { owed } = await videoTake()
      if (Object.keys(owed).length) this.on.give(owed)
    } catch {
      /* offline: it waits on the server */
    }
  }
}
