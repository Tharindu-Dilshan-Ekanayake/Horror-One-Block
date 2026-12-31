/**
 * What a player builds on their own island before the room has let them in. The browser puts them on it at once
 * (the user, 2026-12-28: straight onto one's own island, no waiting anywhere else), while a server that slept may
 * take half a minute to start; the blocks they put up or take down meanwhile are kept here and sent as the first
 * thing in the room, which puts each in by its own rules (sim/session.ts buildAhead).
 *
 * A block is 6 bytes: x + 128, z + 128, y, put up (1) or taken down (0), its id in two (taken down: the block that
 * was seen there, so nothing else is ever broken in its place). x and z are where the browser had the island;
 * the room may have it in another of the six places (rooms/islands.ts atPlace).
 */
const BYTES = 6
/** blocks kept at most (more than anyone builds while a server starts) */
export const AHEAD_MAX = 1500
/** blocks in one message (a message to the server may be 4 KB) */
export const AHEAD_PER_MESSAGE = 500

export type Ahead = { x: number; y: number; z: number; id: number; up: boolean }

export const packAhead = (list: readonly Ahead[]): Uint8Array => {
  const out = new Uint8Array(list.length * BYTES)
  let o = 0
  for (const a of list) {
    out[o++] = a.x + 128
    out[o++] = a.z + 128
    out[o++] = a.y
    out[o++] = a.up ? 1 : 0
    out[o++] = a.id & 255
    out[o++] = a.id >> 8
  }
  return out
}

/** from a browser: whatever is not whole is left out (each block is checked as it goes in) */
export const readAhead = (packed: Uint8Array, most: number): Ahead[] => {
  const out: Ahead[] = []
  for (let o = 0; o + BYTES <= packed.length && out.length < most; o += BYTES)
    out.push({ x: packed[o] - 128, z: packed[o + 1] - 128, y: packed[o + 2], up: packed[o + 3] === 1, id: packed[o + 4] | (packed[o + 5] << 8) })
  return out
}
