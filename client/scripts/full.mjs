/**
 * For the tests: a room with all six islands built full, the real way. Six guests' islands are put in the
 * game server's storage (a temporary folder) before it starts; then bots join as five of them, and the
 * browser as the sixth. So the browser gets every block from the server, as in play, and gets them again
 * for a part of the world that came back into view.
 */
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Client } from '@colyseus/sdk'

const BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'server', 'build')
const load = path => import(pathToFileURL(join(BUILD, path)).href)

/** the browser's storage key of its guest secrets (client/src/bloxity/index.ts GUEST_KEYS) */
export const GUEST_KEYS = 'minebuild.guestKeys'

/**
 * Six islands in `dir`, each full of towers: every other column, 3 to 20 high, of mixed blocks and glass
 * (hardly two faces alike side by side: the worst there is to draw), a lamp on some. Returns the six guests'
 * secrets and the blocks on one island.
 */
export const saveFullIslands = async dir => {
  const [{ FileStore }, { Islands }, { GameSession }, { VoxelWorld }, { GEN_ISLES, generateChunk }, { LAND_Y, PLOTS, landY }, { B }, { deviceGuestKey }] = await Promise.all(
    ['persist/fileStore.js', 'rooms/islands.js', 'sim/session.js', 'sim/voxel.js', 'sim/worldgen.js', 'sim/plots.js', 'sim/blocks.js', 'bloxity/auth.js'].map(load)
  )
  const nothing = () => {}
  const world = new VoxelWorld(0.5, { generate: generateChunk, gen: { version: GEN_ISLES } })
  const session = new GameSession(world, new Proxy({}, { get: () => nothing }), () => null)
  session.isles = true
  const host = { world, session, onPlot: nothing, onFurnace: nothing, onSign: nothing, onKeep: async () => {}, onTaken: nothing }
  const isles = new Islands(host, new FileStore(dir), 'full')
  world.onEdit = (x, _y, z) => isles.edited((Math.floor(x / 16) + 32768) * 65536 + (Math.floor(z / 16) + 32768))
  const blocks = [B.stone_bricks, B.oak_planks, B.glass, B.bricks, B.white_wool, B.oak_log, B.cobblestone, B.sandstone]
  const lamps = [B.lantern, B.torch]
  const secrets = PLOTS.map(() => randomBytes(24).toString('base64url'))
  let count = 0
  for (const [i, secret] of secrets.entries()) {
    const at = await isles.open(`s${i}`, deviceGuestKey(secret))
    const [cx, cz] = PLOTS[at.slot]
    count = 0
    for (let x = 0; x < 48; x += 2)
      for (let z = 0; z < 48; z += 2) {
        const bx = cx - 24 + x
        const bz = cz - 24 + z
        // (the round corners, and a way in from where the player comes in)
        if (landY(bx, bz) !== LAND_Y || (Math.abs(x - 24) < 3 && z > 38)) continue
        const h = 3 + ((x * 7 + z * 13) % 18)
        for (let y = 0; y < h; y++) world.setBlock(bx, LAND_Y + 1 + y, bz, blocks[(x + y + z) % blocks.length])
        if ((x + z) % 8 === 0) world.setBlock(bx, LAND_Y + 1 + h, bz, lamps[(x / 2) % 2])
        count += h
      }
  }
  await isles.closeAll()
  return { secrets, count }
}

/** a room with a bot on every island but the first guest's: { worldId, leave() } */
export const fillRoom = async (port, secrets) => {
  const rooms = []
  let worldId = ''
  for (const guestKey of secrets.slice(1)) {
    const client = new Client(`ws://127.0.0.1:${port}`)
    const room = worldId ? await client.joinOrCreate('world', { guestKey, worldId }) : await client.create('world', { guestKey, createWorld: true, publicName: 'Full Islands' })
    room.onMessage('*', () => {})
    const welcome = await new Promise((res, rej) => {
      setTimeout(() => rej(new Error('a bot got no welcome')), 10_000)
      room.onMessage('welcome', res)
      room.send('hello', {})
    })
    worldId ||= welcome.world
    rooms.push(room)
  }
  return { worldId, leave: () => Promise.all(rooms.map(r => r.leave().catch(() => undefined))) }
}

/** a One Block Horror party of `n` with the browser's place free: { code (for ?join=), leave() } */
export const fillParty = async (port, n) => {
  const rooms = []
  let worldId = ''
  let code = ''
  let invite = ''
  for (let i = 0; i < n - 1; i++) {
    const client = new Client(`ws://127.0.0.1:${port}`)
    const guestKey = randomBytes(24).toString('base64url')
    const room = worldId
      ? await client.joinOrCreate('world', { guestKey, worldId, ...(invite ? { invite } : {}) })
      : await client.create('world', { guestKey, createWorld: true, publicName: 'Perf Party', mode: 'oneblock', privateWorld: true, party: n })
    room.onMessage('*', () => {})
    const welcome = await new Promise((res, rej) => {
      setTimeout(() => rej(new Error('a bot got no welcome')), 10_000)
      room.onMessage('welcome', res)
      room.send('hello', {})
    })
    if (!worldId) {
      worldId = welcome.world
      // (the whole code: W02-PB3)
      code = welcome.invite
      invite = code.split('-')[1]
    }
    rooms.push(room)
  }
  return { code, leave: () => Promise.all(rooms.map(r => r.leave().catch(() => undefined))) }
}

/** the One Block horror's lobby with n players walking about in it (ten steps a second each): { leave() } */
export const fillLobby = async (port, n) => {
  const rooms = []
  for (let i = 0; i < n; i++) {
    const room = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate('lobby', { guestName: `Bot ${i + 1}`, equipped: {}, proportions: {}, nights: i })
    room.onMessage('*', () => {})
    rooms.push(room)
  }
  let t = 0
  const walk = setInterval(() => {
    t += 0.1
    rooms.forEach((r, i) => {
      const a = t * 0.5 + (i / n) * Math.PI * 2
      const far = 4 + (i % 3) * 2.5
      r.send('move', { x: Math.cos(a) * far, y: 65.62, z: 2 + Math.sin(a) * far, ry: -a, rx: 0, f: 0 })
    })
  }, 100)
  return {
    leave: async () => {
      clearInterval(walk)
      await Promise.all(rooms.map(r => r.leave().catch(() => {})))
    }
  }
}
