/**
 * Items earned with videos (sim/content/data/videos.ts). Boxity plays the videos and says which of them
 * counted; this server keeps the progress and hands the items out.
 *
 *   POST {BLOXITY_API_URL}/v1/video-rewards/hosted/{BLOXITY_GAME_ID}/declare   at the start, every 30 s until it goes through
 *   GET  {BLOXITY_API_URL}/v1/video-rewards/{gameSlug}                         every 60 s: what is on, and the counts
 *   POST {BLOXITY_API_URL}/v1/ads/reward/verify                                each video: its token counts once
 *
 *   POST /api/videos         { guestKey? }                   -> { items, seen, owed }
 *   POST /api/videos/watched { guestKey?, id, rewardToken }  -> { items, seen, owed, won }
 *   POST /api/videos/revive  { guestKey?, rewardToken }      -> { ok }: the player may come back where they fell
 *   POST /api/videos/take    { guestKey? }                   -> { owed }: single player puts them in its own bag
 *
 * An earned item is owed until it is in a bag: in a room the room hands it out (WorldRoom video_take).
 */
import { createEndpoint } from 'colyseus'
import { deviceGuestKey, verifyGameTokenCached } from './bloxity/auth.ts'
import { BLOXITY_API_URL, BLOXITY_GAME_SLUG } from './bloxity/env.ts'
import { getStore } from './persist/index.ts'
import type { Store } from './persist/types.ts'
import { VIDEO_BY_ID, VIDEO_ITEMS, type VideoOffer } from './sim/content/data/videos.ts'

const DECLARE_RETRY_MS = 30_000
const POLL_MS = 60_000
const TIMEOUT_MS = 8000
const MOST_VIDEOS = 20

let offers: VideoOffer[] = VIDEO_ITEMS.map(v => ({ id: v.id, videos: v.videos, best: !!v.best }))
/** the items on offer now, in the admins' order */
export const videoOffers = () => offers

/** what Boxity's answer says is on offer (null: no such answer, the last good one stays) */
export const offersOf = (body: unknown): VideoOffer[] | null => {
  const b = (body ?? {}) as { config?: { items?: unknown }; items?: unknown }
  const items = b.config?.items ?? b.items
  if (!Array.isArray(items)) return null
  const out: VideoOffer[] = []
  for (const i of items as { id?: unknown; videos?: unknown; enabled?: unknown; best?: unknown }[]) {
    if (!i || typeof i.id !== 'string' || !VIDEO_BY_ID.has(i.id) || i.enabled === false || out.some(o => o.id === i.id)) continue
    const n = Number(i.videos)
    out.push({ id: i.id, videos: Number.isFinite(n) && n >= 1 ? Math.min(MOST_VIDEOS, Math.floor(n)) : VIDEO_BY_ID.get(i.id)!.videos, best: i.best === true })
  }
  return out
}

/** did this video count, for this placement (item-<id> or revive) and this player? (accountId null: a guest, whose id Boxity does not know) */
export const verifyVideo = async (rewardToken: unknown, placement: string, accountId: string | null): Promise<boolean> => {
  if (typeof rewardToken !== 'string' || !rewardToken || rewardToken.length > 2048) return false
  try {
    const res = await fetch(`${BLOXITY_API_URL}/v1/ads/reward/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ gameSlug: BLOXITY_GAME_SLUG, rewardToken }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    const a = (await res.json()) as { valid?: boolean; userId?: string | null; placement?: string | null }
    return a.valid === true && a.placement === placement && (!accountId || a.userId === accountId)
  } catch (e) {
    console.warn('[videos] check failed:', (e as Error).message)
    return false
  }
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

// per player: 20 requests, one more each 2 s
const buckets = new Map<string, { tokens: number; at: number }>()
const allow = (key: string) => {
  const now = Date.now()
  const b = buckets.get(key) ?? { tokens: 20, at: now }
  b.tokens = Math.min(20, b.tokens + (now - b.at) / 2000)
  b.at = now
  if (buckets.size > 20_000) buckets.clear()
  buckets.set(key, b)
  if (b.tokens < 1) return false
  b.tokens--
  return true
}

type Ctx = { request?: Request; body?: unknown }
type Who = { key: string; accountId: string | null; body: Record<string, unknown> }
/** whose videos: the account of a good token, else this browser's guest; or a ready error */
const who = async (ctx: Ctx): Promise<Who | Response> => {
  const body = (ctx.body && typeof ctx.body === 'object' ? ctx.body : {}) as Record<string, unknown>
  const header = ctx.request?.headers.get('authorization') ?? ''
  const device = deviceGuestKey(body.guestKey)
  let key = device
  let accountId: string | null = null
  const limited = () => json(429, { error: 'too many requests' })
  if (header.startsWith('Bearer ')) {
    const v = await verifyGameTokenCached(header.slice(7))
    // (a refused token is not played on as a guest: what is earned would be lost to the account)
    if (!v) return json(401, { error: 'sign in again' })
    accountId = v.accountId
    key = `legion_${v.accountId}`
    if (!allow(key)) return limited()
    // what this browser earned as a guest is the account's now
    if (device) await (await getStore()).videoMove(device, key)
  }
  if (!key) return json(401, { error: 'this browser keeps nothing' })
  if (!accountId && !allow(key)) return limited()
  return { key, accountId, body }
}
const guarded = (run: (w: Who) => Promise<Response>) => async (ctx: unknown) => {
  try {
    const w = await who(ctx as Ctx)
    return w instanceof Response ? w : await run(w)
  } catch (e) {
    console.warn('[videos] failed:', (e as Error).message)
    return json(503, { error: 'videos unavailable' })
  }
}

const state = createEndpoint('/api/videos', { method: 'POST' }, guarded(async w => json(200, { items: offers, ...(await (await getStore()).videoState(w.key)) })))

// A token counts once at Boxity. If the answer got lost on the way, or the store could not write, the browser
// asks again with the same token: the same answer, or one more try to write it, never counted twice
type Counted = { key: string; id: string; at: number; add: ReturnType<Store['videoAdd']> | null }
const counted = new Map<string, Counted>()
const COUNTED_MS = 10 * 60_000

setInterval(() => {
  const now = Date.now()
  for (const [t, c] of counted) {
    if (now - c.at < COUNTED_MS) break
    counted.delete(t)
  }
}, 60_000).unref()

const revived = createEndpoint('/api/videos/revive', { method: 'POST' }, guarded(async w => {
  const token = String(w.body.rewardToken)
  const c = counted.get(token)
  if (c ? c.key !== w.key || c.id !== 'revive' : !(await verifyVideo(w.body.rewardToken, 'revive', w.accountId))) return json(403, { error: 'this video did not count' })
  if (!c) counted.set(token, { key: w.key, id: 'revive', at: Date.now(), add: null })
  return json(200, { ok: true })
}))

const watched = createEndpoint('/api/videos/watched', { method: 'POST' }, guarded(async w => {
  const id = typeof w.body.id === 'string' ? w.body.id : ''
  const offer = offers.find(o => o.id === id)
  if (!offer) return json(404, { error: 'no such item' })
  // (the store is asked first: a token counts once, so it is not used up for nothing)
  const store = await getStore()
  const now = Date.now()
  const token = String(w.body.rewardToken)
  let c = counted.get(token)
  if (!c) {
    if (!(await verifyVideo(w.body.rewardToken, `item-${id}`, w.accountId))) return json(403, { error: 'this video did not count' })
    c = { key: w.key, id, at: now, add: null }
    counted.set(token, c)
  } else if (c.key !== w.key || c.id !== id) return json(403, { error: 'this video did not count' })
  const mine = c
  mine.add ??= store.videoAdd(w.key, id, offer.videos).catch(e => {
    mine.add = null
    throw e
  })
  return json(200, { items: offers, ...(await mine.add) })
}))

const take = createEndpoint('/api/videos/take', { method: 'POST' }, guarded(async w => json(200, { owed: await (await getStore()).videoTake(w.key) })))

export const videoEndpoints = { videoState: state, videoWatched: watched, videoRevived: revived, videoTake: take }

/** declares the items to Boxity and follows its settings (only where Boxity hosts the game) */
export const startVideoRewards = () => {
  const gameId = (process.env.BLOXITY_GAME_ID ?? '').trim()
  const token = (process.env.BLOXITY_REPORT_TOKEN ?? '').trim()
  if (!gameId || !token) return console.log('[videos] not on Boxity hosting: the items are not declared')
  const declare = async () => {
    try {
      const res = await fetch(`${BLOXITY_API_URL}/v1/video-rewards/hosted/${encodeURIComponent(gameId)}/declare`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          gameSlug: BLOXITY_GAME_SLUG,
          revive: true,
          items: VIDEO_ITEMS.map(v => ({ id: v.id, name: v.name, description: v.description, videos: v.videos, kind: 'repeatable', best: !!v.best }))
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      offers = offersOf(await res.json().catch(() => null)) ?? offers
      console.log(`[videos] ${VIDEO_ITEMS.length} items declared, ${offers.length} on offer`)
    } catch (e) {
      console.warn(`[videos] declare failed (${(e as Error).message}); again in ${DECLARE_RETRY_MS / 1000} s`)
      setTimeout(() => void declare(), DECLARE_RETRY_MS).unref()
    }
  }
  const poll = async () => {
    try {
      const res = await fetch(`${BLOXITY_API_URL}/v1/video-rewards/${encodeURIComponent(BLOXITY_GAME_SLUG)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (res.ok) offers = offersOf(await res.json()) ?? offers
    } catch {
      /* the last good answer stays */
    }
  }
  void declare()
  setInterval(() => void poll(), POLL_MS).unref()
}
