/**
 * The boot screen (index.html, styled inline so nothing shows unstyled while the game's code and
 * stylesheet load): its step text and bar, then it fades out on the first frame, onto the entering screen
 * (ui/enterScreen.ts): the same picture, its bar and villa going on from where these are.
 */
const root = () => document.getElementById('boot')

/** the game's code loading is this part of the whole way in; the land is the rest */
const BOOT_PART = 0.6
let part = 0
/** how far the bar is (0..1) while the boot screen is up, and its tip, for the entering screen to go on from; null: it is gone */
export const bootShown = () => {
  const b = root()
  return b && !b.classList.contains('gone') ? { part, tip: b.querySelector('.tip')?.textContent ?? '' } : null
}

/** percent: of the boot screen's own part */
export const bootStep = (text: string, percent: number) => {
  const b = root()
  if (!b) return
  const timer = (window as unknown as { __bootTimer?: number }).__bootTimer
  if (timer) clearInterval(timer)
  part = (percent / 100) * BOOT_PART
  ;(b.querySelector('.step') as HTMLElement).textContent = text
  ;(b.querySelector('.bar > div') as HTMLElement).style.width = `${part * 100}%`
  // the villa builds up as far as the bar (index.html .scene)
  b.style.setProperty('--p', `${part * 100}%`)
}

/**
 * The game cannot start: the boot screen says why and what to try, instead of a blank page or a bar
 * that never fills (index.html's __bootFail; it also catches a browser too old to read the game's code).
 */
export const bootFail = (why: 'webgl' | 'old') => {
  ;(window as unknown as { __bootFail?: (why: string) => void }).__bootFail?.(why)
}

export const bootDone = () => {
  const b = root()
  document.body.classList.add('ready')
  if (!b) return
  b.classList.add('gone')
  setTimeout(() => b.remove(), 700)
}
