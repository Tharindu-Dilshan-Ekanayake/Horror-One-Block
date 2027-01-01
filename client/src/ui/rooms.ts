/** The room a link opened the game for: a friend's invite, or Boxity's Join button. */
import { parseWorldCode } from '../network/api'

/** the page is the pixel islands (?isles); else the One Block horror with its title menu (horror/menu.ts) */
export const wantsIsles = () => new URLSearchParams(location.search).has('isles')

/** the page was opened for a room (an invite link, Boxity's Join button): it goes there, not into any other */
export const openedForRoom = () => !!linkedRoom() || !!new URLSearchParams(location.search).get('roomId')

/** the room an invite link opened the game for (?join=W05, a private one W05-7KQ; or ?ref= from Boxity's link); null none */
export const linkedRoom = () => {
  const q = new URLSearchParams(location.search)
  for (const key of ['join', 'ref']) {
    const code = parseWorldCode(q.get(key) ?? '')
    if (code) return code
  }
  return null
}
