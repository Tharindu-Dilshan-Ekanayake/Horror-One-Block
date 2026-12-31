/**
 * The event island's pictures (server/src/sim/eventIsland.ts EVENT_BOARDS says where each hangs): the New
 * Year's banner, the board that counts down to it, and the one about the islands. Painted in code into the
 * boards' canvas (world/boards.ts), each in a box of 4 : 1. Another event: other pictures here.
 */
import { EVENT_YEAR } from '../../../server/src/sim/eventIsland.ts'
import { ROOM_SEATS } from '../../../server/src/sim/plots.ts'

export const FONT = `'Pixelify Sans', 'Arial Black', Arial, sans-serif`
/** a box of the canvas: x, y, wide, high */
export type Box = readonly [number, number, number, number]
type G = CanvasRenderingContext2D

/** the New Year where the player is (their own clock), ms */
const NEW_YEAR = new Date(EVENT_YEAR, 0, 1).getTime()
/** the first minutes of the year: the fireworks go wild */
export const festive = () => {
  const since = Date.now() - NEW_YEAR
  return since >= 0 && since < 10 * 60_000
}
/** what the countdown says now: days, hours and minutes; the last ten minutes, seconds too; then the year is here */
export const countdown = () => {
  const s = Math.ceil((NEW_YEAR - Date.now()) / 1000)
  if (s <= 0) return `It is ${EVENT_YEAR}!`
  const two = (n: number) => String(n).padStart(2, '0')
  const m = Math.floor(s / 60)
  if (m < 10) return `${m}:${two(s % 60)}`
  const d = Math.floor(m / 1440)
  return `${d ? `${d}d ` : ''}${Math.floor(m / 60) % 24}h ${two(m % 60)}m`
}

/** text as big as fits `wide` (at most `most` px high): a dark outline, a drop shadow; round (x, y) */
export const bigText = (g: G, text: string, x: number, y: number, wide: number, most: number, fill: string | CanvasGradient, edge: string) => {
  let size = most
  g.font = `${size}px ${FONT}`
  // (text grows with its size: one measure finds the size that fits)
  const w = g.measureText(text).width
  if (w > wide) {
    size = Math.max(8, Math.floor(((size * wide) / w) * 0.98))
    g.font = `${size}px ${FONT}`
  }
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.fillStyle = 'rgba(0, 0, 0, 0.35)'
  g.fillText(text, x + size * 0.06, y + size * 0.06)
  g.lineWidth = size * 0.12
  g.strokeStyle = edge
  g.strokeText(text, x, y)
  g.fillStyle = fill
  g.fillText(text, x, y)
}

/** a firework's burst: little squares on two rings */
const burst = (g: G, x: number, y: number, r: number, px: number, color: string) => {
  g.fillStyle = color
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    for (const [k, s] of [[1, 1], [0.62, 0.8], [0.3, 0.6]]) g.fillRect(x + Math.cos(a) * r * k - (px * s) / 2, y + Math.sin(a) * r * k - (px * s) / 2, px * s, px * s)
  }
}

/** night sky from `top` to `foot`, stars, and a gold line round it */
const night = (g: G, [x, y, w, h]: Box, top: string, foot: string) => {
  const bg = g.createLinearGradient(0, y, 0, y + h)
  bg.addColorStop(0, top)
  bg.addColorStop(1, foot)
  g.fillStyle = bg
  g.fillRect(x, y, w, h)
  const s = h / 256
  g.fillStyle = 'rgba(255, 255, 255, 0.75)'
  for (let i = 0; i < 40; i++) g.fillRect(x + (((i * 317) % 1000) / 1000) * w, y + (((i * 151) % 220) + 14) * s, (i % 3 ? 3 : 5) * s, (i % 3 ? 3 : 5) * s)
  g.lineWidth = 8 * s
  g.strokeStyle = '#ffcf4a'
  g.strokeRect(x + 12 * s, y + 12 * s, w - 24 * s, h - 24 * s)
}

const banner = (g: G, box: Box) => {
  const [x, y, w, h] = box
  const s = h / 256
  night(g, box, '#140c3a', '#5a1d74')
  burst(g, x + 118 * s, y + 92 * s, 66 * s, 9 * s, '#ff6f61')
  burst(g, x + 906 * s, y + 88 * s, 70 * s, 9 * s, '#5fd8ff')
  burst(g, x + 214 * s, y + 194 * s, 40 * s, 7 * s, '#ffd84d')
  burst(g, x + 806 * s, y + 196 * s, 42 * s, 7 * s, '#9dff7a')
  const gold = g.createLinearGradient(0, y + 40 * s, 0, y + 170 * s)
  gold.addColorStop(0, '#fff6b8')
  gold.addColorStop(1, '#ffb52e')
  bigText(g, 'HAPPY NEW YEAR', x + w / 2, y + 104 * s, 700 * s, 130 * s, gold, '#2a0f45')
  bigText(g, 'Build Your Pixel Island', x + w / 2, y + 200 * s, 560 * s, 46 * s, '#ffffff', '#2a0f45')
}

const clock = (g: G, box: Box) => {
  const [x, y, w, h] = box
  const s = h / 256
  night(g, box, '#0d2350', '#1c5f8f')
  bigText(g, `Countdown to ${EVENT_YEAR}`, x + w / 2, y + 66 * s, 860 * s, 62 * s, '#bfe9ff', '#081531')
  bigText(g, countdown(), x + w / 2, y + 164 * s, 860 * s, 124 * s, '#ffe25a', '#081531')
}

const islands = (g: G, box: Box) => {
  const [x, y, w, h] = box
  const s = h / 256
  night(g, box, '#0f3d2e', '#1f8a56')
  bigText(g, `${ROOM_SEATS} players, ${ROOM_SEATS} islands`, x + w / 2, y + 84 * s, 860 * s, 100 * s, '#ffffff', '#06251a')
  bigText(g, 'Build yours. Visit the others by boat!', x + w / 2, y + 184 * s, 860 * s, 62 * s, '#ffe25a', '#06251a')
}

/** the pictures, by the number EVENT_BOARDS gives each face */
export const EVENT_ART: ((g: G, box: Box) => void)[] = [banner, clock, islands]
/** the picture that changes with the time */
export const CLOCK_ART = 1
