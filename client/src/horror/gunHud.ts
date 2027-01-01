/**
 * What a gun adds to the screen: its name and rounds in the corner (on a phone a button: a tap reloads), a
 * mark and the damage at the crosshair when a shot lands; and the strip of a lucky block just opened. The
 * page is written only when a number changed.
 */
import type Control from '../control'
import type GameWorld from '../world'
import type Audio from '../audio'
import { isMobile, setText } from '../utils'
import { quality } from '../bloxity/quality'
import { ITEM_REGISTRY } from '../../../server/src/sim/content/index.ts'
import { GUN_BY_ID, LUCKY_KINDS, LUCKY_LOOT, type LuckyKind, type Rarity } from '../../../server/src/sim/content/data/guns.ts'
import { AIRDROP_LOOT } from '../../../server/src/sim/content/data/gear.ts'
import { RollStrip, iconOf, nameOf, type Prize } from './roll'

export const RARITY_COLOR: Record<Rarity, string> = { common: '#c9d1d9', rare: '#5aa9ff', epic: '#c77dff', legendary: '#ffb02e', secret: '#ff4d6d' }
const colorOf = (id: string) => RARITY_COLOR[GUN_BY_ID.get(id)?.rarity ?? 'common']
const prizeOf = (id: string): Prize => ({ icon: iconOf(id), name: nameOf(id), color: colorOf(id) })

/** (LOW) numbers that run are written at most this often (ms) */
const SLOW_MS = 220

export default class GunHud {
  private ammo = document.createElement('button')
  private name = document.createElement('b')
  private count = document.createElement('span')
  private bar = document.createElement('i')
  private mark = document.createElement('div')
  private num = document.createElement('b')
  private luck = document.createElement('div')
  private luckName = document.createElement('b')
  private luckGot = document.createElement('span')
  private strip: RollStrip
  private hide: ReturnType<typeof setTimeout> | 0 = 0
  // what is on the page now
  private gun = ''
  private rounds = -1
  private spare = -1
  private filling = -1
  private legs = false
  private legsTold = false
  private hitAt = 0
  private sum = 0
  private markMove: Animation | null = null
  private numMove: Animation | null = null
  /** (LOW) the mark and the number stand still while shots land, until then (0: not shown) */
  private markTill = 0
  private numTill = 0

  constructor(
    root: HTMLElement,
    private control: Control,
    world: GameWorld,
    private audio: Audio,
    private on: () => boolean,
    /** a shot of the player's landed on this creature */
    private struck: (id: number, head: boolean) => void
  ) {
    const bar = document.createElement('div')
    bar.append(this.bar)
    this.ammo.type = 'button'
    this.ammo.className = 'hz-ammo hidden'
    this.ammo.setAttribute('aria-label', 'Reload')
    this.ammo.append(this.name, this.count, bar)
    this.ammo.addEventListener('pointerdown', e => {
      e.preventDefault()
      e.stopPropagation()
      control.gun.reload()
    })
    this.mark.className = 'hz-hit'
    this.mark.innerHTML = '<i></i><i></i><i></i><i></i>'
    this.num.className = 'hz-dmg'
    this.luck.className = 'hz-luck hidden'
    this.strip = new RollStrip(() => audio.playEffect('roll'))
    this.luck.append(this.luckName, this.strip.root, this.luckGot)
    root.append(this.ammo, this.mark, this.num, this.luck)
    // (moved by the browser alone, off until played)
    if (this.mark.animate) {
      this.markMove = this.mark.animate([{ opacity: 1, transform: 'scale(1.35)' }, { opacity: 1, transform: 'scale(1)', offset: 0.4 }, { opacity: 0, transform: 'scale(1)' }], { duration: 220 })
      this.numMove = this.num.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 1, transform: 'translateY(-10px)', offset: 0.6 }, { opacity: 0, transform: 'translateY(-22px)' }], { duration: 700 })
      this.markMove.cancel()
      this.numMove.cancel()
    }
    world.onShotHit = (damage, head, id) => {
      this.hit(damage, head)
      this.struck(id, head)
    }
    document.addEventListener('keydown', e => {
      if (e.code !== 'KeyR' || e.repeat || !this.on() || !control.gun.gun || (e.target as HTMLElement | null)?.tagName === 'INPUT') return
      control.gun.reload()
    })
  }

  private hit(damage: number, head: boolean) {
    const now = performance.now()
    // (quick fire adds up in one number)
    this.sum = now - this.hitAt < 450 ? this.sum + damage : damage
    this.hitAt = now
    const low = quality.get().name === 'LOW'
    // (LOW: words changed eleven times a second are a page laid out eleven times: the number is written now and
    // then, the last one by update)
    if (!low || now - this.wroteAt > SLOW_MS || head !== this.wasHead) this.write(now, head)
    else this.owed = true
    if (low || !this.markMove || !this.numMove) {
      // (a running animation has the page's styles worked out again every frame: 1 ms of a slow phone's while firing)
      if (!this.markTill) this.mark.style.opacity = '1'
      if (!this.numTill) this.num.style.opacity = '1'
      this.markTill = now + 160
      this.numTill = now + 500
    } else {
      this.markMove.play()
      this.numMove.currentTime = 0
      this.numMove.play()
    }
    if (head) this.audio.playEffect('crit')
  }

  private wroteAt = 0
  private wasHead = false
  private owed = false
  private countAt = 0
  private write(now: number, head: boolean) {
    this.wroteAt = now
    this.owed = false
    setText(this.num, String(Math.round(this.sum)))
    if (head === this.wasHead) return
    this.wasHead = head
    this.num.classList.toggle('head', head)
    this.mark.classList.toggle('head', head)
  }

  /** each frame: a few numbers looked at */
  update() {
    const now = performance.now()
    if (this.owed && now - this.wroteAt > SLOW_MS) this.write(now, this.wasHead)
    if (this.numTill) {
      if (this.markTill && now > this.markTill) {
        this.markTill = 0
        this.mark.style.opacity = ''
      }
      if (now > this.numTill) {
        this.numTill = 0
        this.num.style.opacity = ''
      }
    }
    const g = this.control.gun
    const data = g.gun
    const id = data?.id ?? ''
    if (id !== this.gun) {
      this.gun = id
      this.rounds = this.spare = this.filling = -1
      this.legs = false
      this.ammo.classList.toggle('hidden', !data)
      if (data) {
        this.name.textContent = data.name
        this.ammo.style.setProperty('--c', RARITY_COLOR[data.rarity])
      }
    }
    if (!data) return
    // (a heavy gun on its legs: said where its name is)
    if (g.braced !== this.legs) {
      this.legs = g.braced
      setText(this.name, this.legs ? 'TRIPOD DOWN' : data.name)
    }
    const rounds = g.rounds
    const spare = this.control.inventory.infinite ? 999 : g.spare
    // (LOW: in step with the bar in the hotbar, a tenth of the magazine at a time: one frame redrawn, not two)
    const low = quality.get().name === 'LOW'
    if ((rounds !== this.rounds || spare !== this.spare) && (!low || rounds % Math.ceil(data.mag / 10) === 0 || spare !== this.spare || now - this.countAt > SLOW_MS * 2)) {
      this.countAt = now
      this.rounds = rounds
      this.spare = spare
      setText(this.count, `${rounds} / ${spare}`)
      if (this.owed) this.write(now, this.wasHead)
      this.ammo.classList.toggle('low', rounds <= data.mag * 0.2)
    }
    // (the bar in twentieths; LOW: in fifths)
    const step = low ? 4 : 1
    const p = g.reloading ? Math.floor((g.progress * 20) / step) * step : 20
    if (p !== this.filling) {
      this.filling = p
      this.bar.style.transform = `scaleX(${p / 20})`
      this.ammo.classList.toggle('filling', p < 20)
    }
  }

  /** a lucky block opened: the strip runs over the game, then says what came */
  lucky(kind: LuckyKind | 'airdrop', items: { id: string; count: number }[]) {
    if (!this.on() || !items.length) return
    const k = LUCKY_KINDS.find(x => x.id === kind)
    // (the best of it: a gun, else the first)
    const best = items.find(i => GUN_BY_ID.has(i.id)) ?? items.find(i => ITEM_REGISTRY.get(i.id)?.stack === 1) ?? items[0]
    const pool = (k ? LUCKY_LOOT : AIRDROP_LOOT).flatMap(t => t.entries.map(e => prizeOf(e.item)))
    if (this.hide) clearTimeout(this.hide)
    this.luckName.textContent = k ? `${k.name} Lucky Block` : 'Airdrop'
    this.luck.style.setProperty('--c', k?.color ?? '#ffd23f')
    this.luckGot.textContent = ''
    this.luck.classList.remove('hidden')
    this.strip.spin(pool, prizeOf(best.id), 1700, () => {
      this.audio.playEffect('lucky')
      this.luckGot.textContent = items.map(i => (i.count > 1 ? `${i.count} ${nameOf(i.id)}` : nameOf(i.id))).join(', ')
    })
    this.hide = setTimeout(() => this.luck.classList.add('hidden'), 4600)
  }

  stop() {
    this.luck.classList.add('hidden')
    this.ammo.classList.add('hidden')
    this.gun = ''
  }

  /** the first heavy gun held: that it has legs ('' : said, or no such gun) */
  get legsHint() {
    if (this.legsTold || !this.control.gun.gun?.steady) return ''
    this.legsTold = true
    return isMobile ? 'A heavy gun: sneak to set it on its tripod' : 'A heavy gun: hold Sneak (Shift) to set it on its tripod'
  }

  /** what to press (the first gun held says it once) */
  static readonly hint = isMobile ? 'Hold the red button to fire. Tap the rounds to reload' : 'Left button fires, right button aims, R reloads'
}
