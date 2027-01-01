#!/usr/bin/env node
/**
 * Performance test: the game's heaviest views, in a real room of the game server, in headless Chrome as a
 * gaming PC (HIGH, 2x pixels), a weak phone (LOW, CPU 4x slower) and a weak PC (LOW, 1366 x 768, CPU 4x
 * slower; its slow graphics chip cannot be imitated: see .claude/rules/performance.md), against the budgets.
 *
 *   npm run build                (once: the test runs server/build)
 *   npm run perftest             (needs Chrome or Edge; CHROME_PATH chooses one)
 *   npm run perftest -- --only phone        (desktop, phone or weakpc)
 *   npm run perftest -- --view visiting     (only the views with this in their name)
 *   npm run perftest -- --game horror       (One Block Horror's views only; isles: the islands' only)
 *
 * One Block Horror (the game a player gets): a new single player world; its fifth night (the blood moon) on a
 * built base, with as many monsters as there ever are and a herd of animals; the one block mined among them;
 * then a party of sixteen by day.
 *
 * The islands (?isles): the page opens in a room by itself, as for a player. Views: the player's own island, where they come in; all six islands from above; the event island by day and at night
 * (fireworks on MEDIUM / HIGH). Then a second room with six players and every island built full (full.mjs:
 * towers of mixed blocks, glass and lamps, sent by the server as in play): on foot on the player's own, from
 * the sea's edge by day and at night (the lamps' halos) and from the middle; there, on the player's island, a
 * 20 x 20 field of spark wire switched every half second (a remesh every time), a car park with a city's
 * things and a modern neighbourhood of the newest blocks (lit panels, glass, furniture with many faces),
 * these three put into the browser's copy of the world only. Last a single player map, whose world runs in a
 * worker of the page. In each view the terrain settles, then the camera turns slowly for 3 s while frames,
 * draw calls and triangles are counted, with the main thread's busy time per frame (Chrome's TaskDuration:
 * script, style, GC, WebGL calls) and the longest task. Exits 1 when a budget breaks.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { findChrome, launch } from './cdp.mjs'
import { GUEST_KEYS, fillLobby, fillParty, fillRoom, saveFullIslands } from './full.mjs'

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
const SERVER_DIR = join(CLIENT_DIR, '..', 'server')
const SIM = '/@fs/' + join(SERVER_DIR, 'src', 'sim').replace(/\\/g, '/')
/** One Block Horror's day and night together (s; server/src/sim/skyclock.ts) */
const { FAST_DAY, FAST_NIGHT } = await import(pathToFileURL(join(SERVER_DIR, 'build', 'sim', 'skyclock.js')).href)
const FAST = FAST_DAY + FAST_NIGHT
const BUDGET = { fps: 60, minFps: 45, calls: { HIGH: 150, LOW: 80 }, tris: { HIGH: 300_000, LOW: 100_000 }, workMs: 8, longTaskMs: 50 }
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null
const game = process.argv.includes('--game') ? process.argv[process.argv.indexOf('--game') + 1] : null
/** measure only the views whose name has this in it (the others are still set up) */
const view = process.argv.includes('--view') ? process.argv[process.argv.indexOf('--view') + 1] : ''
const sleep = ms => new Promise(r => setTimeout(r, ms))
const log = m => console.log(`[perftest] ${m}`)
const freePort = () =>
  new Promise((res, rej) => {
    const s = net.createServer()
    s.on('error', rej)
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port
      s.close(() => res(p))
    })
  })
const waitHttp = async (url, ms) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(250)) {
    try {
      if ((await fetch(url)).ok) return
    } catch {
      /* not up yet */
    }
  }
  throw new Error(`${url} did not answer`)
}

const chrome = findChrome()
if (!chrome) {
  console.log('perftest: Chrome / Edge not found (set CHROME_PATH)')
  process.exit(2)
}
const serverEntry = join(SERVER_DIR, 'build', 'index.js')
if (!existsSync(serverEntry)) {
  console.log('perftest: server/build is missing: run `npm run build` first')
  process.exit(2)
}

// the game server (a temp folder for its saves) and the Vite dev server
const procs = []
const stopAll = () => {
  for (const p of procs)
    try {
      p.kill()
    } catch {
      /* gone */
    }
}
process.on('exit', stopAll)
process.on('SIGINT', () => process.exit(130))
const DATA = mkdtempSync(join(tmpdir(), 'pixelisland-perftest-'))
process.on('exit', () => rmSync(DATA, { recursive: true, force: true }))
const full = await saveFullIslands(DATA)
const PORT = await freePort()
procs.push(spawn(process.execPath, [serverEntry], { cwd: SERVER_DIR, env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, MONGODB_URI: '' }, stdio: 'ignore' }))
const VITE = await freePort()
procs.push(spawn(process.execPath, [join(CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(VITE), '--strictPort', '--host', '127.0.0.1'], { cwd: CLIENT_DIR, stdio: 'ignore' }))
await waitHttp(`http://127.0.0.1:${PORT}/health`, 30_000)
await waitHttp(`http://127.0.0.1:${VITE}/`, 60_000)

const devices = [
  { name: 'desktop', preset: 'HIGH', width: 1280, height: 720, scale: 2, slower: 1, mobile: false },
  { name: 'phone', preset: 'LOW', width: 412, height: 915, scale: 2.6, slower: 4, mobile: true },
  { name: 'weakpc', preset: 'LOW', width: 1366, height: 768, scale: 1, slower: 4, mobile: false }
].filter(d => !only || d.name === only)

/** One Block Horror's views: a world of one's own with the fifth night in it, then a party of sixteen */
const horror = async ({ page, home, tools, slow, measure, play }) => {
  const until = async (js, what) => {
    for (let i = 0; i < 160; i++, await sleep(250)) if (await page.eval(js).catch(() => false)) return
    throw new Error(`One Block Horror: ${what}`)
  }
  // the lobby, fifteen others walking about in it
  const crowd = await fillLobby(PORT, 15)
  try {
    await page.goto(home)
    await until('!!window.__game && __game.ui.inLobby && !__game.ui.enterScreen.open && !!__game.ui.lobby.room', 'the lobby did not open')
    await tools()
    await play(`G.control.setFlying(false); G.control.teleport(0.5, 64, 9); G.control.camera.rotation.set(-0.15, 0, 0, 'YXZ')`)
    // (their avatars come one a second)
    await sleep(19000)
    await slow(true)
    log(`  (${await page.eval('[...G.network.remotePlayers.tracked.values()].filter(s => s.avatar?.drawn).length')} of ${await page.eval('G.network.remotePlayers.tracked.size')} others drawn as their avatars)`)
    await measure('horror: the lobby, sixteen players')
    // a round at the shooting range, its nine targets up and an SMG fired without end
    await play(`G.ui.lobby.shops.on.shoot('smg')
      window.R = setInterval(() => { const r = G.ui.lobby.range; if (!r.firing) return; r.left = 20; G.control.inventory.slots[0].damage = 0
        G.control.camera.rotation.set(0.05, Math.PI + Math.sin(performance.now() / 900) * 0.3, 0, 'YXZ'); G.control.gun.press() }, 100)`)
    await sleep(4500)
    await measure('horror: the shooting range')
    if ((!view || 'horror: the shooting range'.includes(view)) && !(await page.eval('G.ui.lobby.firing && G.ui.lobby.range.score > 0'))) throw new Error('no round at the range')
    await play('clearInterval(R); G.ui.lobby.range.end(true)')
    await slow(false)
  } finally {
    await crowd.leave()
  }
  await page.goto(home)
  await until('!!window.__game', 'the page did not start')
  await page.eval(`(async () => { await __game.ui.playSolo('', 'Perf Test'); return 0 })()`)
  await until('__game.ui.playing && __game.network.solo && !__game.ui.enterScreen.open && __game.ui.horror && __game.terrain.isReady(0, 0)', 'the world did not open')
  await tools()
  await play(`G.control.setFlying(false); window.D = o => G.network.room.send('dev', o); G.control.camera.rotation.set(-0.1, 0, 0, 'YXZ')
    // (nobody dies of the views, and who is dragged or knocked off the land is put back on it)
    setInterval(() => { G.control.survival.health = 20; if (G.control.body.y < 62.5 && !G.world.holding) G.control.teleport(0.5, 64, 2.5) }, 50)
    // take in hand (from the bag into the last place of the hotbar, what was there back to the bag)
    window.hold = id => {
      const inv = G.control.inventory, i = inv.slots.findIndex(s => s && s.id === id)
      if (i > 8) for (const k of [i, 8, i]) G.world.invOp({ op: 'click', space: 'inv', i: k, right: false })
      G.world.invOp({ op: 'select', i: Math.min(8, i) })
    }`)
  await slow(true)
  await measure('horror: the first morning')
  // a base as wide as one can reach, with walls, torches and glass, animals on it; then the fifth night and its monsters
  await play(`for (let i = 0; i < 8; i++) D({ give: 'stone', n: 64 }); D({ give: 'torch', n: 32 })`)
  await sleep(500)
  await page.eval(`(async () => {
    const T = G.terrain, wait = ms => new Promise(r => setTimeout(r, ms))
    for (let r = 1; r <= 7; r++) for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) if (Math.max(Math.abs(x), Math.abs(z)) === r) { if (G.control.inventory.held?.id !== 'stone') hold('stone'); G.world.placeBlock(x, 63, z, B.stone) }
    await wait(500)
    for (let i = -7; i <= 7; i += 2) { G.control.setFlying(true); for (const [x, z] of [[i, -7], [i, 7], [-7, i], [7, i]]) T.setBlock(x, 64, z, i % 4 ? B.glass : B.torch) ; await wait(30) }
    G.control.setFlying(false)
    return 0
  })()`)
  await play(`for (const t of [3, 4, 5, 6]) D({ mob: t, x: -4, y: 64, z: 4 - t, n: 3 }); D({ skip: 4 * ${FAST} + 300 })`)
  await sleep(5000)
  await play(`for (const [t, n] of [[36, 4], [37, 1], [38, 3], [0, 6], [1, 3], [2, 2]]) D({ mob: t, x: -4 + t % 5, y: 64, z: -5, n })`)
  await sleep(600)
  // (the base is there: the monsters need ground)
  const ground = await page.eval(`(() => { let n = 0; for (let x = -7; x <= 7; x++) for (let z = -7; z <= 7; z++) if (G.terrain.getBlock(x, 63, z)) n++; return n })()`)
  if (ground < 120) throw new Error(`the base was not built (${ground} blocks)`)
  const night = await page.eval(`({ ...G.ui.horror.now, mobs: [...G.network.room.state.mobs.values()].filter(m => Math.hypot(m.x, m.z) < 24).length })`)
  log(`  (night ${night.day}, ${night.mobs} monsters and animals on the base)`)
  if (!night.night || night.day !== 5 || night.mobs < 20) throw new Error('the fifth night did not come')
  await measure('horror: the blood moon, all monsters')
  if (process.env.SHOT) writeFileSync(`${process.env.SHOT}-${page.width ?? ''}.png`, Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  await play(`G.control.teleport(0.5, 64, 2.5)`)
  await measure('horror: mining among them', `G.control.camera.rotation.set(-0.62, 0, 0, 'YXZ'); G.control.mining = true`)
  await play(`G.control.mining = false; D({ give: 'smg', n: 1 }); D({ give: 'ammo', n: 64 })`)
  await sleep(700)
  await play(`hold('smg')`)
  await sleep(300)
  await measure('horror: a gun fired all round', `G.control.camera.rotation.set(-0.1, 0, 0, 'YXZ'); G.control.mousedownHandler({ button: 0, preventDefault() {} })`)
  const left = await page.eval(`G.control.gun.rounds`)
  if ((!view || 'horror: a gun fired all round'.includes(view)) && !(left < 30)) throw new Error('the gun did not fire')
  await play('G.control.mouseupHandler({ button: 0 })')
  // the flamethrower on them, under a gun balloon
  await play(`D({ balloon: true }); D({ give: 'flamethrower', n: 1 }); D({ give: 'ammo', n: 64 })`)
  await sleep(700)
  // (a balloon the player was knocked into is taken, and a monster's grip can stop the loading: once more then)
  for (let i = 0; i < 4; i++) {
    await until('!G.world.holding && G.control.body.y > 63.9', 'the player is not back on the land')
    await play(`if (!G.world.gear.b) D({ balloon: true }); hold('flamethrower'); G.control.gun.reload()`)
    await sleep(3500)
    if (await page.eval('!!G.world.gear.b && G.control.gun.rounds > 0')) break
  }
  if (!(await page.eval('!!G.world.gear.b && G.control.gun.rounds > 0'))) throw new Error('no flamethrower or no balloon')
  await measure('horror: a flamethrower and a gun balloon', `G.control.camera.rotation.set(0.1, 0, 0, 'YXZ'); D({ mob: 0, x: -1, y: 64, z: -5, n: 4 }); G.control.mousedownHandler({ button: 0, preventDefault() {} })`)
  await play('G.control.mouseupHandler({ button: 0 })')
  // eight turrets shooting at what is there, three airdrops on their way
  await play(`D({ give: 'turret', n: 8 }); D({ give: 'flare', n: 3 })`)
  await sleep(700)
  await until('!G.world.holding && G.control.body.y > 63.9', 'the player is not back on the land')
  await page.eval(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms))
    hold('turret')
    // (where a monster stands none can be put: the next place then)
    for (let i = 0; i < 40 && G.world.gear.t.length < 8; i++) { const x = -4 + (i * 2) % 9, z = -3 + Math.floor(i / 5) % 6; if (!G.terrain.getBlock(x, 64, z)) { G.world.placeBlock(x, 64, z, B.turret); await wait(150) } }
    hold('flare')
    for (let i = 0; i < 3; i++) { G.control.onOpenItem(); await wait(120) }
    for (const [t, n] of [[0, 6], [1, 3], [36, 3]]) D({ mob: t, x: 0, y: 64, z: -9, n })
    await wait(800)
    return 0
  })()`)
  const gear = await page.eval('[G.world.gear.t.length, G.world.gear.d.length]')
  log(`  (${gear[0]} turrets, ${gear[1]} airdrops)`)
  if (gear[0] < 6 || gear[1] < 1) throw new Error('no turrets or no airdrop')
  await measure('horror: turrets and airdrops', `G.control.camera.rotation.set(0.05, 0, 0, 'YXZ'); setTimeout(() => { for (const [t, n] of [[0, 5], [1, 3]]) D({ mob: t, x: 0, y: 64, z: -9, n }) }, 1200)`)
  // their long hands over the edges, six climbing at a time (the turrets shoot at them)
  await measure('horror: hands over the edges', `for (const at of [0, 900, 1800]) setTimeout(() => { for (const t of [36, 0]) D({ climb: t }); D({ climb: 36 }) }, at)`)
  // what is not there: eyes all round, the Still One seen and at one's face, the torches going down
  await measure('horror: eyes, the Still One and no light', `H = G.ui.horror.haunts; H.run('eyes', performance.now(), 9); H.run('lights', performance.now()); H.times = 3; H.run('still', performance.now()); setTimeout(() => { const c = G.control.camera; c.rotation.set(0.05, Math.atan2(c.position.x - H.x, c.position.z - H.z), 0, 'YXZ') }, 700)`)
  await play('G.ui.openInventory(2)')
  await sleep(800)
  await measure('horror: the open bag')
  await play('G.ui.inventoryScreen.close()')
  await slow(false)
  const party = await fillParty(PORT, 16)
  try {
    await page.goto(`${home}&join=${party.code}`)
    await until('!!window.__game && __game.ui.playing && !__game.ui.enterScreen.open && !!__game.ui.horror && __game.network.connected', 'the page did not join the party')
    await tools()
    await play(`G.control.setFlying(false); G.control.camera.rotation.set(-0.1, 0, 0, 'YXZ')`)
    await sleep(19000)
    await slow(true)
    log(`  (${await page.eval('[...G.network.remotePlayers.tracked.values()].filter(s => s.avatar?.drawn).length')} of ${await page.eval('G.network.remotePlayers.tracked.size')} others drawn as their avatars)`)
    await measure('horror: a party of sixteen')
    const seen = await page.eval('G.network.room.state.players.size')
    if (seen !== 16) throw new Error(`${seen} players in the party`)
  } finally {
    await party.leave()
  }
}

const rows = []
for (const d of devices) {
  log(`${d.name} (${d.preset})...`)
  const page = await launch({ chrome, port: await freePort(), width: d.width, height: d.height })
  let leaveFull = null
  try {
    if (d.mobile) {
      await page.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 12; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36' })
      await page.send('Emulation.setDeviceMetricsOverride', { width: d.width, height: d.height, deviceScaleFactor: d.scale, mobile: true })
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true })
    } else await page.send('Emulation.setDeviceMetricsOverride', { width: d.width, height: d.height, deviceScaleFactor: d.scale, mobile: false })
    const home = `http://127.0.0.1:${VITE}/?server=ws://127.0.0.1:${PORT}`
    const url = `${home}&isles`
    await page.send('Performance.enable')
    const busy = async () => (await page.send('Performance.getMetrics')).metrics.find(x => x.name === 'TaskDuration').value
    const tools = () => page.eval(`(async () => {
      window.G = __game; G.quality.set('${d.preset}')
      const b = await import('${SIM}/blocks.ts'); window.B = b.B
      window.P = await import('${SIM}/plots.ts')
      // no falling, no hunger in the way of the views (the islands are creative anyway)
      G.control.setFlying(true)
      return 0
    })()`)
    // the CPU is slowed only once the player is in (the play is measured here, not the loading)
    const slow = on => d.slower > 1 && page.send('Emulation.setCPUThrottlingRate', { rate: on ? d.slower : 1 })
    // the terrain settles: no chunk newly meshed and no triangles added or taken away (remeshes done) for 1 s
    const settle = async () => {
      let last = ''
      let still = 0
      for (let i = 0; i < 240 && still < 4; i++) {
        const now = await page.eval('(() => { const s = G.terrain.stats(); return s.meshedChunks + "/" + s.triangles })()')
        still = now === last && !now.startsWith('0/') ? still + 1 : 0
        last = now
        await sleep(250)
      }
      await sleep(1000)
    }
    // (go: what the player does meanwhile, from its first frame)
    const measure = async (name, go = '') => {
      if (view && !name.includes(view)) {
        if (go) await page.eval(`(() => { ${go}; return 0 })()`).then(() => sleep(3000))
        return
      }
      await settle()
      if (go) await page.eval(`(() => { ${go}; return 0 })()`)
      const busy0 = await busy()
      const m = await page.eval(`new Promise(res => {
        const frames = []; let calls = 0, tris = 0, last = performance.now(), drawn = G.renderer.info.render.frame; const t0 = last; const yaw0 = G.control.camera.rotation.y
        // tasks over 50 ms (the browser reports only those): the longest one in the view
        let longest = 0; const lt = new PerformanceObserver(l => { for (const e of l.getEntries()) longest = Math.max(longest, e.duration) }); lt.observe({ type: 'longtask' })
        const f = () => {
          // the time between frames the game drew (a phone with a fast screen draws every other refresh)
          const now = performance.now(); const fr = G.renderer.info.render.frame
          if (fr !== drawn) { drawn = fr; frames.push(now - last); last = now }
          const i = G.renderer.info.render; calls = Math.max(calls, i.calls); tris = Math.max(tris, i.triangles)
          G.control.camera.rotation.y = yaw0 + (now - t0) / 3000 * Math.PI
          if (now - t0 < 3000) requestAnimationFrame(f)
          else { lt.disconnect(); const s = frames.slice(2).sort((a, b) => a - b); res({ fps: Math.round(1000 / (s.reduce((a, b) => a + b, 0) / s.length)), p95: Math.round(1000 / s[Math.floor(s.length * 0.95)]), calls, tris, frames: frames.length, longest: Math.round(longest) }) }
        }
        requestAnimationFrame(f)
      })`)
      // main-thread busy time per frame drawn in the view (ms)
      m.work = Math.round((((await busy()) - busy0) * 1000) / Math.max(1, m.frames) * 10) / 10
      const fpsBudget = BUDGET.fps
      const callBudget = BUDGET.calls[d.preset]
      const triBudget = BUDGET.tris[d.preset]
      const ok = m.fps >= fpsBudget && m.p95 >= BUDGET.minFps && m.calls <= callBudget && m.tris <= triBudget && m.work <= BUDGET.workMs && m.longest <= BUDGET.longTaskMs
      rows.push({ device: `${d.name} ${d.preset}`, name, ...m, ok, budget: `fps >= ${fpsBudget} (95 % >= ${BUDGET.minFps}), calls <= ${callBudget}, tris <= ${triBudget / 1000}k, work <= ${BUDGET.workMs} ms, long task <= ${BUDGET.longTaskMs} ms` })
      const radius = await page.eval('G.terrain.radius')
      log(`  ${name}: ${m.fps} fps (95 %: ${m.p95}), ${m.calls} calls, ${Math.round(m.tris / 1000)}k tris, ${m.work} ms work a frame, longest task ${m.longest || '< 50'} ms, view ${radius} chunks ${ok ? '' : '<- over budget'}`)
    }
    const play = js => page.eval(`(() => { ${js}; return 0 })()`)
    if (game !== 'isles') {
      await horror({ page, home, tools, slow, measure, play })
      await slow(false)
    }
    if (game === 'horror') continue
    await page.goto(url)
    for (let i = 0; i < 240 && !(await page.eval('!!window.__game').catch(() => false)); i++) await sleep(250)
    // it joins a room by itself (on the islands the page makes meanwhile: the room's take their place,
    // world.local off)
    for (let i = 0; i < 160 && !(await page.eval('__game.ui.playing && !__game.world.local && __game.network.connected && __game.terrain.isReady(__game.control.body.x, __game.control.body.z)').catch(() => false)); i++) await sleep(250)
    if (!(await page.eval('__game.ui.playing && __game.network.connected'))) throw new Error('the page did not join a room')
    await tools()
    await slow(true)
    // 1. the player's own island, where they come in
    await play(`const s = P.plotSpawn(G.world.plot); G.control.teleport(s.x, s.y + 1, s.z); G.control.camera.rotation.set(-0.1, 0, 0, 'YXZ')`)
    await measure('my island')
    // 2. all six and the event island from above, from the sea's edge
    await play(`G.control.teleport(0.5, P.LAND_Y + 45, 122); G.control.camera.rotation.set(-0.4, 0, 0, 'YXZ')`)
    await measure('all the islands from above')
    // 3. the event island, where players meet: by day, then at night (its lamps, the fireworks)
    await play(`G.eventKnobs.force({ timeOfDay: 'day' }); const s = P.EVENT_SPAWN; G.control.teleport(s.x, s.y + 1, s.z); G.control.camera.rotation.set(0.1, 0, 0, 'YXZ')`)
    await sleep(4000)
    await measure('the event island (day)')
    await play(`G.eventKnobs.force({ timeOfDay: 'night' })`)
    await sleep(6000)
    await measure('the event island (night)')
    // 4. a room where all six islands are built full, a player on each: the page comes in as the sixth
    await slow(false)
    const room = await fillRoom(PORT, full.secrets)
    leaveFull = room.leave
    await page.eval(`(() => { localStorage.setItem('${GUEST_KEYS}', JSON.stringify(['${full.secrets[0]}'])); return 0 })()`)
    await page.goto(`${url}&join=${room.worldId}`)
    for (let i = 0; i < 240 && !(await page.eval('!!window.__game && __game.ui.playing && !__game.world.local && __game.network.connected').catch(() => false)); i++) await sleep(250)
    if (!(await page.eval(`__game.world.plot >= 0 && __game.network.worldId === '${room.worldId}'`))) throw new Error('the page did not join the full room')
    await tools()
    await slow(true)
    const my = await page.eval('({ x: P.PLOTS[G.world.plot][0], z: P.PLOTS[G.world.plot][1], y: P.LAND_Y + 1 })')
    for (let i = 0; i < 80 && (await page.eval('G.ui.enterScreen.open')); i++) await sleep(250)
    log(`  (six islands of ${full.count} blocks each)`)
    await measure('my island built full')
    await play(`G.control.teleport(0.5, P.LAND_Y + 16, 122); G.control.camera.rotation.set(-0.15, 0, 0, 'YXZ')`)
    await measure('six islands built full (day)')
    // 5. the same at night: the lamps glow (MEDIUM / HIGH: their halos)
    await play(`G.eventKnobs.force({ timeOfDay: 'night' })`)
    await sleep(6000)
    await measure('six islands built full (night)')
    await play(`G.eventKnobs.force(null); G.control.teleport(0.5, P.LAND_Y + 10, 0.5); G.control.camera.rotation.set(-0.1, 0, 0, 'YXZ')`)
    await sleep(3000)
    await measure('in the middle of them')
    // the player rows between them, turning all the while (the boat runs in every frame: world/rowing.ts)
    await play(`G.control.teleport(0.5, P.LAND_Y - 1, 62); G.control.camera.rotation.set(-0.1, 0, 0, 'YXZ')`)
    await sleep(500)
    await play('G.ui.goBoating()')
    for (let i = 0; i < 40 && !(await page.eval('G.world.boating')); i++) await sleep(100)
    if (!(await page.eval('G.world.boating'))) throw new Error('the boat did not come')
    await measure('rowing among them', `window.__way = 0; let bx = G.control.body.x, bz = G.control.body.z; window.__log = setInterval(() => { const b = G.control.body; window.__way += Math.hypot(b.x - bx, b.z - bz); bx = b.x; bz = b.z }, 100); G.control.press('forward')`)
    await play(`clearInterval(window.__log); G.control.release('forward')`)
    const way = await page.eval('window.__way')
    if (way < 8) throw new Error(`the boat went ${way.toFixed(1)} blocks`)
    await play('G.ui.goBoating()')
    // from island to island with the Visit button, a second on each: LOW has to load and mesh every one
    await measure('visiting one island after another', `
      let n = G.world.plot, left = 0, there = 0
      window.__took = []
      const hop = () => {
        const s = P.plotSpawn(n), b = G.control.body, now = performance.now()
        if (left && !there) {
          if (Math.hypot(b.x - s.x, b.z - s.z) > 3 || G.ui.enterScreen.open) return
          there = now
          window.__took.push(Math.round(now - left))
        }
        if (there && now - there < 1000) return
        do n = (n + 1) % 6
        while (n === G.world.plot)
        left = now
        there = 0
        G.ui.visit({ id: '', name: 'Perf Test', plot: n, played: 0 })
      }
      hop()
      window.__hops = setInterval(hop, 100)`)
    await play('clearInterval(window.__hops)')
    const took = await page.eval('window.__took')
    log(`  (there after ${took.join(', ')} ms)`)
    if (!took.length) throw new Error('no island was reached')
    // 6. a 20 x 20 field of spark wire on the player's island, switched every half second (each switch
    // remeshes the chunks under it, as the server's block changes would)
    const f = { x: my.x - 10, z: my.z - 10, y: my.y }
    await play(`for (let x = -2; x <= 22; x++) for (let z = -2; z <= 22; z++) for (let y = 0; y < 24; y++) G.terrain.setBlock(${f.x} + x, ${f.y} + y, ${f.z} + z, 0)
      for (let x = 0; x < 20; x++) for (let z = 0; z < 20; z++) G.terrain.setBlock(${f.x} + x, ${f.y}, ${f.z} + z, (x + z) % 7 === 3 ? B.spark_lamp : B.spark_wire_0)
      G.control.teleport(${f.x} + 10.5, ${f.y} + 4, ${f.z} + 26.5); G.control.camera.rotation.set(-0.4, 0, 0, 'YXZ')
      let on = false
      window.__flip = setInterval(() => { on = !on; for (let x = 0; x < 20; x++) for (let z = 0; z < 20; z++) if ((x + z) % 7 !== 3) G.terrain.setBlock(${f.x} + x, ${f.y}, ${f.z} + z, B.spark_wire_0 + (on ? 15 : 0)) }, 500)`)
    await measure('a 400-wire field being switched')
    await play(`clearInterval(window.__flip)`)
    // 7. a city on the island (the modern world, data/city.ts): 36 cars (12 blocks each) in a car park on
    // asphalt, and 144 city things (sofas, TVs, benches, signs, hoops...) beside it
    const c = { x: my.x - 22, z: my.z - 16, y: my.y }
    await page.eval(`(async () => {
      const S = await import('${SIM}/shapes.ts'), C = await import('${SIM}/content/index.ts')
      const id = (name, facing = 0) => C.BLOCK_DATA.find(b => b && b.name === name && (b.shape?.facing ?? 0) === facing && (b.model?.part ?? 0) === 0)?.id ?? C.BLOCK_DATA.find(b => b && b.name === name).id
      const T = G.terrain, x0 = ${c.x}, z0 = ${c.z}, y0 = ${c.y}
      for (let x = -2; x < 46; x++) for (let z = -2; z < 32; z++) { T.setBlock(x0 + x, y0 - 1, z0 + z, id('asphalt')); for (let y = 0; y < 22; y++) T.setBlock(x0 + x, y0 + y, z0 + z, 0) }
      const cars = ['red', 'blue', 'white', 'black', 'silver', 'green', 'taxi', 'police'], parts = []
      for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
        const first = id(cars[(i + j) % cars.length] + '_car', (i + j) % 4), x = x0 + i * 3 + 1, z = z0 + j * 5 + 2
        T.setBlock(x, y0, z, first); S.modelParts(first, x, y0, z, parts)
        for (let k = 0; k < parts.length; k += 4) T.setBlock(parts[k], parts[k + 1], parts[k + 2], parts[k + 3])
      }
      const things = ['bench', 'fire_hydrant', 'trash_bin', 'traffic_cone', 'grey_sofa', 'blue_sofa', 'television', 'computer', 'fridge', 'kitchen_counter', 'stove', 'toilet', 'swing', 'slide', 'fountain', 'football_goal', 'basketball_hoop', 'flower_box', 'traffic_light', 'stop_sign', 'air_conditioner', 'washing_machine', 'wardrobe', 'road_barrier']
      for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) T.setBlock(x0 + 21 + i * 2, y0, z0 + j * 2, id(things[(i * 12 + j) % things.length], (i + j) % 4))
      G.control.teleport(x0 + 22, y0 + 12, z0 + 44); G.control.camera.rotation.set(-0.4, 0, 0, 'YXZ')
      return 0
    })()`)
    await sleep(3000)
    await measure('a city: 36 cars, 144 things')
    // 8. a modern neighbourhood in its place: 16 houses of the newest blocks (metal panels, lit windows, glass
    // bricks, solar roofs), each full of the things with the most faces
    await page.eval(`(async () => {
      const C = await import('${SIM}/content/index.ts')
      const id = (name, facing = 0) => (C.BLOCK_DATA.find(b => b && b.name === name && (b.shape?.facing ?? 0) === facing) ?? C.BLOCK_DATA.find(b => b && b.name === name)).id
      const T = G.terrain, x0 = ${c.x} - 1, z0 = ${c.z} - 5, y0 = ${c.y}
      for (let x = -1; x < 47; x++) for (let z = -3; z < 45; z++) for (let y = 0; y < 22; y++) T.setBlock(x0 + x, y0 + y, z0 + z, 0)
      const wall = ['exposed_concrete', 'white_metal_panel', 'dark_wood_cladding', 'gold_vein_marble', 'cyan_led_panel', 'glass_bricks', 'light_wood_slats', 'black_fluted_panel', 'pink_marble', 'aurora_panel', 'flower_wall', 'crystal_wall']
      const things = ['aquarium', 'arcade_machine', 'bathtub', 'gaming_desk', 'dj_booth', 'treadmill', 'weight_bench', 'hot_tub', 'modern_planter', 'red_gaming_chair', 'blue_bicycle', 'wind_turbine', 'electric_scooter', 'bus_shelter', 'satellite_dish', 'coffee_machine', 'white_pendant_light', 'floating_shelf', 'white_bar_stool', 'modern_fireplace',
        // (the second lot of 2026-12-28: those with the most boxes)
        'marble_fountain', 'balloon_dog', 'crystal_chandelier', 'vanity_sink', 'curved_monitor', 'pergola_roof', 'bbq_grill', 'arc_floor_lamp', 'led_stairs', 'hologram_globe']
      let n = 0
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const hx = x0 + i * 12, hz = z0 + j * 11
        for (let x = 0; x < 10; x++) for (let z = 0; z < 8; z++) for (let y = 0; y < 5; y++) {
          const edge = x === 0 || z === 0 || x === 9 || z === 7
          if (y === 4) T.setBlock(hx + x, y0 + y, hz + z, id((x + z) % 3 ? 'solar_roof_tiles' : 'roof_deck'))
          else if (edge) T.setBlock(hx + x, y0 + y, hz + z, id((x + z) % 3 === 1 && y > 0 && y < 3 ? 'lit_window' : wall[(i * 4 + j) % wall.length]))
          else if (y === 0 && (x + z) % 2) T.setBlock(hx + x, y0, hz + z, id(things[n++ % things.length], n % 4))
        }
        for (let x = 0; x < 10; x += 2) T.setBlock(hx + x, y0 + 5, hz + 3, id(things[n++ % things.length], n % 4))
      }
      G.control.teleport(x0 + 24, y0 + 14, z0 + 56); G.control.camera.rotation.set(-0.4, 0, 0, 'YXZ')
      return n
    })()`)
    await sleep(3000)
    await measure('a modern neighbourhood: 16 houses')
    // 9. out of the room, and into a new single player map (its rules run in a worker beside the page)
    await page.eval(`(async () => { G.ui.leaveRoom(); await G.ui.playSolo('', 'Perf Test'); return 0 })()`)
    for (let i = 0; i < 160 && !(await page.eval('__game.network.solo && !__game.ui.enterScreen.open && __game.terrain.isReady(__game.control.body.x, __game.control.body.z)').catch(() => false)); i++) await sleep(250)
    if (!(await page.eval('__game.network.solo && __game.ui.playing'))) throw new Error('the single player map did not open')
    await play(`G.control.setFlying(true); const s = P.plotSpawn(0); G.control.teleport(s.x, s.y + 6, s.z); G.control.camera.rotation.set(-0.2, 0, 0, 'YXZ')`)
    await measure('single player: a new map')
  } finally {
    await leaveFull?.()
    await page.close()
  }
}
stopAll()

console.log('\n== Performance test (phone and weakpc: LOW, CPU 4x slower) ==')
for (const r of rows) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.device.padEnd(13)} ${r.name.padEnd(36)} ${String(r.fps).padStart(4)} fps (95 %: ${String(r.p95).padStart(3)})  ${String(r.calls).padStart(4)} calls  ${String(Math.round(r.tris / 1000)).padStart(4)}k tris  ${String(r.work).padStart(4)} ms work  long ${r.longest ? String(r.longest).padStart(3) + ' ms' : ' none '}   [${r.budget}]`)
process.exit(rows.length && rows.every(r => r.ok) ? 0 : 1)
