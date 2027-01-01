/**
 * The roll of a lucky block: a strip of pictures that runs past a pointer and stops at the prize (over the
 * game when one is broken, and at the lobby's stall). One transform moves; the pictures are made once.
 */
import { getItem } from '../items'

export type Prize = { icon: string; name: string; color: string }

const CELL = 64
const COUNT = 28
const STOP = 22

export const iconOf = (id: string) => getItem(id)?.icon ?? ''
export const nameOf = (id: string) => getItem(id)?.name ?? id

export class RollStrip {
  readonly root = document.createElement('div')
  private strip = document.createElement('div')
  private cells: HTMLElement[] = []
  private timers: ReturnType<typeof setTimeout>[] = []
  private done: (() => void) | null = null
  private still: Animation | null = null

  constructor(private tick: () => void) {
    this.root.className = 'hz-roll'
    this.strip.className = 'hz-strip'
    for (let i = 0; i < COUNT; i++) {
      const c = document.createElement('div')
      c.append(document.createElement('img'))
      this.cells.push(c)
      this.strip.append(c)
    }
    const mark = document.createElement('i')
    this.root.append(this.strip, mark)
  }

  get running() {
    return !!this.done
  }

  /** run past `pool` and stop at `prize` after ms */
  spin(pool: Prize[], prize: Prize, ms: number, done: () => void) {
    this.stop()
    for (let i = 0; i < COUNT; i++) {
      const p = i === STOP ? prize : pool[Math.floor(Math.random() * pool.length)]
      const c = this.cells[i]
      ;(c.firstElementChild as HTMLImageElement).src = p.icon
      c.style.setProperty('--c', p.color)
      c.classList.remove('won')
    }
    this.done = done
    const to = -(STOP * CELL + CELL / 2 + (Math.random() - 0.5) * CELL * 0.5)
    const from = -(2.5 * CELL)
    // (fast, then slower and slower: the easing is the whole trick)
    this.still = this.strip.animate([{ transform: `translate3d(${from}px,0,0)` }, { transform: `translate3d(${to}px,0,0)` }], { duration: ms, easing: 'cubic-bezier(0.12, 0.7, 0.12, 1)', fill: 'forwards' })
    // the ticks thin out the same way
    for (let k = 1; k < 16; k++) this.timers.push(setTimeout(this.tick, ms * 0.72 * (k / 16) ** 1.9))
    this.timers.push(setTimeout(() => this.finish(), ms))
  }

  private finish() {
    const done = this.done
    this.stop()
    this.cells[STOP].classList.add('won')
    done?.()
  }

  /** to its end at once */
  skip() {
    if (!this.done) return
    this.still?.finish()
    this.finish()
  }
  private stop() {
    for (const t of this.timers.splice(0)) clearTimeout(t)
    this.done = null
  }
}
