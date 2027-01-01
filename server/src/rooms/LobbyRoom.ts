/**
 * The One Block horror's lobby (sim/lobby.ts): where players walk about between games and gather on a PLAY
 * pad. No world and nothing saved: who is where, and the four pads. A pad that leaves with one player sends
 * them into a world of their own on their device; with more, whoever hosts it makes the party's world and
 * passes its code through here, and the others follow by it.
 */
import { Client, Room, type AuthContext } from 'colyseus'
import { schema, t, type SchemaType } from '@colyseus/schema'
import { guestPlayer, verifyGameToken, type VerifiedPlayer } from '../bloxity/auth.ts'
import { sanitizeEquipped, sanitizeProportions } from '../bloxity/equipped.ts'
import { LOBBY_SEATS, LOBBY_SPAWN, LobbyPads, PADS, padAt } from '../sim/lobby.ts'
import { PlayerState } from './schema/WorldState.ts'

const PadState = schema(
  {
    /** how many stand on it, for how many it is (0: its host is picking), seconds until it leaves (0: not yet) */
    n: t.uint8(),
    size: t.uint8(),
    left: t.uint8(),
    /** the session of whoever hosts it ('' : nobody) */
    host: t.string()
  },
  'PadState'
)
const LobbyState = schema({ players: t.map(PlayerState), pads: t.array(PadState) }, 'LobbyState')
type LobbyState = SchemaType<typeof LobbyState>

/** the pads' clock (ms) */
const TICK_MS = 100
/** nobody who has not moved for this long keeps a place (ms); their page goes on in a lobby of its own */
const IDLE_MS = 10 * 60_000
const CLOSE_IDLE = 4310
/** a party's host has this long to make its world (ms) */
const CODE_MS = 60_000
/** a private world's whole code (sim: worldId-invite) */
const CODE_RE = /^W\d{2,6}-[A-Z0-9]{3,8}$/

const num = (v: unknown, most: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-most, Math.min(most, v)) : 0)

type Joining = { token?: string; guestName?: unknown; equipped?: unknown; proportions?: unknown; nights?: unknown }

export class LobbyRoom extends Room<{ state: LobbyState; auth: VerifiedPlayer }> {
  maxClients = LOBBY_SEATS
  patchRate = 100
  maxMessagesPerSecond = 30
  state = new LobbyState()
  private rules = new LobbyPads()
  /** when each last did something */
  private seen = new Map<string, number>()
  /** parties on their way: the host, and who follows them */
  private leading = new Map<string, { who: string[]; until: number }>()

  static async onAuth(token: string, options: Joining, context: AuthContext) {
    const v = await verifyGameToken(token || options?.token)
    if (!v) return guestPlayer((context as { sessionId?: string })?.sessionId || '', options?.guestName)
    return { playerId: `legion_${v.accountId}`, accountId: v.accountId, username: v.username, displayName: v.displayName, guest: false, carriedFrom: [] } satisfies VerifiedPlayer
  }

  onCreate() {
    for (let i = 0; i < PADS.length; i++) this.state.pads.push(new PadState().assign({ n: 0, size: 0, left: 0, host: '' }))

    this.onMessage('move', (client, m: { x?: unknown; y?: unknown; z?: unknown; ry?: unknown; rx?: unknown; f?: unknown }) => {
      const p = this.state.players.get(client.sessionId)
      if (!p || !m) return
      p.x = num(m.x, 64)
      p.y = num(m.y, 200)
      p.z = num(m.z, 64)
      p.ry = num(m.ry, 7)
      p.rx = num(m.rx, 1.6)
      p.act = num(m.f, 255) & 255
      this.seen.set(client.sessionId, Date.now())
    })
    // for how many the pad is
    this.onMessage('host', (client, m: { size?: unknown }) => {
      this.rules.host(client.sessionId, num(m?.size, 9))
      this.show()
    })
    // the party's world is there: the others come after
    this.onMessage('code', (client, m: { code?: unknown }) => {
      const party = this.leading.get(client.sessionId)
      if (!party || typeof m?.code !== 'string' || !CODE_RE.test(m.code)) return
      this.leading.delete(client.sessionId)
      for (const c of this.clients) if (party.who.includes(c.sessionId)) c.send('follow', { code: m.code })
    })
    // the look changed, or an emote
    this.onMessage('avatar', (client, m: { equipped?: unknown; proportions?: unknown }) => {
      const p = this.state.players.get(client.sessionId)
      if (p && m) p.assign({ equipped: sanitizeEquipped(m.equipped), proportions: sanitizeProportions(m.proportions) })
    })
    this.setSimulationInterval(ms => this.tick(ms / 1000), TICK_MS)
  }

  onJoin(client: Client, options: Joining) {
    const auth = client.auth ?? guestPlayer(client.sessionId, options?.guestName)
    const nights = Math.floor(Math.max(0, num(options?.nights, 9999)))
    const name = (auth.displayName || auth.username || '').trim() || 'Player'
    this.state.players.set(
      client.sessionId,
      new PlayerState().assign({
        x: LOBBY_SPAWN.x, y: LOBBY_SPAWN.y + 1.62, z: LOBBY_SPAWN.z, ry: Math.PI, rx: 0,
        playerId: auth.playerId, username: auth.username, displayName: nights ? `${name}  ☾ ${nights}` : name,
        equipped: sanitizeEquipped(options?.equipped), proportions: sanitizeProportions(options?.proportions),
        emote: '', emoteAt: 0, dead: false, held: '', off: '', act: 0, swing: 0, plot: -1
      })
    )
    this.seen.set(client.sessionId, Date.now())
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId)
    this.seen.delete(client.sessionId)
    this.leading.delete(client.sessionId)
    this.rules.drop(client.sessionId)
    this.show()
  }

  private tick(dt: number) {
    this.state.players.forEach((p, id) => this.rules.place(id, padAt(p.x, p.y - 1.62, p.z)))
    this.rules.tick(dt, l => {
      const [host, ...rest] = l.who
      if (rest.length) this.leading.set(host, { who: rest, until: Date.now() + CODE_MS })
      for (const c of this.clients) if (l.who.includes(c.sessionId)) c.send('go', { n: l.who.length, lead: c.sessionId === host })
    })
    this.show()
    const now = Date.now()
    for (const [id, p] of this.leading) if (now > p.until) this.leading.delete(id)
    for (const c of this.clients) if (now - (this.seen.get(c.sessionId) ?? now) > IDLE_MS) c.leave(CLOSE_IDLE)
  }

  /** the pads as everyone sees them (only what changed is sent) */
  private show() {
    this.rules.pads.forEach((p, k) => {
      const s = this.state.pads[k]
      const left = p.size ? Math.max(1, Math.ceil(p.left)) : 0
      const host = p.who[0] ?? ''
      if (s.n !== p.who.length) s.n = p.who.length
      if (s.size !== p.size) s.size = p.size
      if (s.left !== left) s.left = left
      if (s.host !== host) s.host = host
    })
  }
}
