import { isMobile } from '../utils'

/** the hotbar's full width at scale 1 (9 slots of 62 px) */
const HOTBAR = 558
/**
 * with a mouse: the bar is still centred, the bag box (62 px, 10 px out) hangs off its right side, so the
 * room it needs is as if that box were at both ends
 */
const HOTBAR_PC = HOTBAR + 2 * (62 + 10)
/** room the thumbstick / the buttons take at each side in landscape, at button scale 1 (px) */
const SIDE = 184

/**
 * Fits the HUD to the screen: `--k` scales the hotbar, hearts and hunger so they always fit (never
 * above 1, so big screens look as before); `--tc` sizes the touch controls (bigger on tablets).
 * Runs on resize and rotation only.
 */
/** lay the HUD out again now (touch / mouse changed) */
export let fitLayoutNow = () => {}
/** a screen made later than the rest: fitted to the page too */
export let watchScreensNow = () => {}

/** Options: GUI Scale (0.6 .. 1.25); a small screen still shrinks the HUD to fit */
let guiScale = 1
export const setGuiScale = (s: number) => {
  guiScale = Math.max(0.6, Math.min(1.25, s))
  fitLayoutNow()
}

/** Boxity's toolbar (bottom, right) and chat under it, top left, in CSS pixels: kept free of the game's buttons */
const reserved = { b: 60, r: 330, chatB: 0, chatR: 0 }
export const setReserved = (areas: readonly { id: string; left: number; top: number; width: number; height: number }[]) => {
  const root = document.documentElement.style
  for (const a of areas) {
    const b = Math.round(a.top + a.height)
    const r = Math.round(a.left + a.width)
    if (a.id === 'toolbar') {
      reserved.b = b
      reserved.r = r
      root.setProperty('--ui-b', `${b}px`)
      root.setProperty('--ui-r', `${r}px`)
    } else if (a.id === 'chat') {
      reserved.chatB = b
      reserved.chatR = r
      root.setProperty('--chat-b', `${b}px`)
      root.setProperty('--chat-r', `${r}px`)
    }
  }
}

export const fitLayout = () => {
  // the window's size, read when it changes: read when the GUI scale was applied (right after the menus
  // were built) it made the browser lay the whole page out there and then (a sixth of a second on a
  // slow phone), and again to draw it
  let w = window.innerWidth
  let h = window.innerHeight
  let set = ''
  const apply = () => {
    const tc = Math.max(0.9, Math.min(1.35, Math.min(w, h) / 400))
    const landscapeTouch = isMobile && w > h
    const room = landscapeTouch ? w - 2 * SIDE * tc : w - 12
    const k = Math.max(0.48, Math.min(guiScale, room / (isMobile ? HOTBAR : HOTBAR_PC)))
    // (each change restyles the whole page: only when a value really changed)
    const now = `${k.toFixed(3)} ${tc.toFixed(3)} ${h >= w}`
    if (now === set) return
    set = now
    const root = document.documentElement.style
    root.setProperty('--k', k.toFixed(3))
    root.setProperty('--tc', tc.toFixed(3))
    document.body.classList.toggle('portrait', h >= w)
  }
  const measure = () => {
    w = window.innerWidth
    h = window.innerHeight
    apply()
  }
  apply()
  fitLayoutNow = apply
  fitScreens()
  window.addEventListener('resize', measure)
  window.addEventListener('orientationchange', () => setTimeout(measure, 120))
}

/**
 * Inventory, crafting, chest and machine screens are drawn at a fixed size; on a small screen each
 * one shrinks to fit (`--fit`), measured whenever it opens or changes size (never per frame).
 */
const fitScreens = () => {
  const fit = (el: HTMLElement) => {
    const w = el.offsetWidth
    const h = el.offsetHeight
    if (!w || !h) return
    const W = window.innerWidth
    const H = window.innerHeight
    // touch: the screen's close button is alone in the top right corner (style.css #touch-ui.inv-open). The
    // screen keeps clear of it: under it on a phone held upright, inside the two sides on one held sideways
    // (it lay over chest slots, the creative tabs and the recipe book's own x)
    const close = document.getElementById('tc-inv')?.getBoundingClientRect()
    const shown = !!close && close.height > 0
    const upright = H >= W
    let top = shown && upright ? close.bottom + 6 : 0
    const side = shown && !upright ? W - close.left + 6 : 0
    let scale = Math.min(1, (W - 12 - 2 * side) / w, (H - 12 - top) / h)
    // (not under Boxity's toolbar either)
    if (top < reserved.b && (W - w * scale) / 2 < reserved.r && (H - h * scale) / 2 < reserved.b) {
      top = reserved.b + 4
      scale = Math.min(scale, (H - 12 - top) / h)
    }
    // (lower only as far as it needs: the room above a small screen may be enough already)
    const above = (H - h * scale) / 2
    let down = Math.max(0, top - above)
    // (upright there is room under the chat too, or nearly)
    if (upright && (W - w * scale) / 2 < reserved.chatR) down = Math.max(down, Math.min(above - 6, reserved.chatB + 4 - above))
    const s = scale.toFixed(3)
    el.style.setProperty('--fit', s)
    el.style.setProperty('--fit-down', `${Math.round(down)}px`)
    // the item being carried by the finger / mouse matches the slots
    document.documentElement.style.setProperty('--fit', s)
  }
  const seen = new WeakSet<Element>()
  const ro = new ResizeObserver(entries => {
    for (const e of entries) fit(e.target as HTMLElement)
  })
  const watch = () => {
    document.querySelectorAll<HTMLElement>('.inv-screen').forEach(el => {
      if (seen.has(el)) return
      seen.add(el)
      ro.observe(el)
    })
  }
  watchScreensNow = watch
  // screens are made when the game starts (some a little later)
  watch()
  setTimeout(watch, 0)
  setTimeout(watch, 3000)
  window.addEventListener('resize', () => {
    watch()
    document.querySelectorAll<HTMLElement>('.inv-screen:not(.hidden)').forEach(fit)
  })
}
