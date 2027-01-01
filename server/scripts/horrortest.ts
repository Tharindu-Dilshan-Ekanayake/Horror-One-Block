/**
 * The One Block horror's rules, checked on the simulation alone (no server, no browser): the first block,
 * the phases, the nights, what takes hold of players and how they get free, the side islands, the animals
 * and the save. `npm run horrortest`; exits 1 when something is not as it should be.
 */
import Inventory from '../src/sim/inventory.ts'
import { GameSession } from '../src/sim/session.ts'
import { VoxelWorld } from '../src/sim/voxel.ts'
import { B, BLOCK_DEFS } from '../src/sim/blocks.ts'
import { MOB_DEFS, MobType, type Mob, type MobTypeId, type SimPlayer } from '../src/sim/mobs.ts'
import { GEN_VOID, generateChunk } from '../src/sim/worldgen.ts'
import { GEN_LOBBY } from '../src/sim/gens.ts'
import { LOBBY_FEET, LOBBY_SPAWN, LobbyPads, PADS, RANGE, RANGE_ROWS, STALLS, padAt, serviceAt } from '../src/sim/lobby.ts'
import { ISLE_SLOTS, isIsleCell, oneBlockProblems, slotCell } from '../src/sim/oneblock.ts'
import { HORROR_SEATS } from '../src/sim/plots.ts'
import { LOBBY_SEATS, PARTY_MOST } from '../src/sim/lobby.ts'
import { CHESTS, sideIsle, sideIsles, sideLootAt } from '../src/sim/sideisles.ts'
import { FAST_DAY, FAST_NIGHT, moonOf } from '../src/sim/skyclock.ts'
import { isWater } from '../src/sim/water.ts'
import { rayBlock, roundsIn } from '../src/sim/guns.ts'
import { BALLOON_GUN, BALLOON_STAYS, BALLOON_UP, DROP_TIME, MOST_TURRETS, TURRET_FIRST, TURRET_MAG } from '../src/sim/gear.ts'
import { AIRDROP_LOOT, KIT_ITEMS, STARTER } from '../src/sim/content/data/gear.ts'
import { QUICK, bagOf, lacking, planMake } from '../src/sim/quick.ts'
import { applyInvOp, type InvOp } from '../src/sim/inventory.ts'
import { kitCells } from '../src/sim/buildkits.ts'
import { BALLOON_GUNS, GUNS, LUCKY_KINDS, balloonGun, foundKind, luckyKind } from '../src/sim/content/data/guns.ts'
import { MODIFIERS, VOTE_TIME } from '../src/sim/content/data/modifiers.ts'
import { BAG_ITEMS, FREE_GUN, GOODS, KITS, SPECIALS } from '../src/sim/content/data/kits.ts'
import { ITEM_REGISTRY } from '../src/sim/content/index.ts'
import { VIDEO_ITEMS } from '../src/sim/content/data/videos.ts'
import { FileStore } from '../src/persist/fileStore.ts'
import { offersOf } from '../src/videoRewards.ts'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Grab } from '../src/sim/horror.ts'

const DT = 0.05
const EYE = 1.62
let bad = 0
const check = (name: string, ok: boolean, note = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ` (${note})` : ''}`)
}
/** the same dice every run */
const dice = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const game = (n = 1, seed = 0.37, load?: { isles: unknown; mobs: unknown }) => {
  const w = new VoxelWorld(seed, { generate: generateChunk, gen: { version: GEN_VOID } })
  const invs = new Map<string, Inventory>()
  const grabs: { id: string; g: Grab }[] = []
  const hurts: { id: string; amount: number }[] = []
  const spells: string[] = []
  const lucky: string[] = []
  const s = new GameSession(
    w as never,
    { onBlock() {}, onHurt: (id, amount) => hurts.push({ id, amount }), onPickup() {}, onExplosion() {}, onArrow() {}, onFurnace() {}, onGrab: (id, g) => grabs.push({ id, g }), onSpell: k => spells.push(k), onLucky: (_id, kind) => lucky.push(kind) },
    id => {
      let inv = invs.get(id)
      if (!inv) invs.set(id, (inv = new Inventory()))
      return inv
    },
    dice(seed * 1e6)
  )
  if (load) s.sim.load(load.mobs)
  s.loadOneBlock(load?.isles ?? null)
  const ps: SimPlayer[] = []
  for (let i = 0; i < n; i++) {
    s.ensureIsland(`k${i}`)
    const [x, y, z] = slotCell(i)
    ps.push({ id: `p${i}`, key: `k${i}`, x: x + 0.5, y: y + 1 + EYE, z: z + 0.5, dead: false, ry: 0 })
  }
  return { w, s, ps, grabs, hurts, spells, lucky, inv: (i = 0) => s.inventories(`p${i}`)! }
}
type Game = ReturnType<typeof game>
const put = (g: Game, x: number, y: number, z: number, id: number) => (g.s as unknown as { setBlock(x: number, y: number, z: number, id: number): void }).setBlock(x, y, z, id)
/** a floor of planks round the first block, `r` each way, at the block's level */
const floor = (g: Game, r: number) => {
  for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) if (g.w.getBlock(x, 63, z) === B.air) put(g, x, 63, z, B.oak_planks)
}
const run = (g: Game, seconds: number, each?: (t: number) => boolean | void) => {
  for (let t = 0; t < seconds; t += DT) {
    g.s.tick(DT, g.ps)
    if (each?.(t)) return t
  }
  return -1
}
const dusk = (g: Game, night = 1) => {
  g.s.sky.shift = (night - 1) * (FAST_DAY + FAST_NIGHT) + FAST_DAY - 1 - g.s.time
}
const spawn = (g: Game, type: MobTypeId, x: number, y: number, z: number) => g.s.sim.spawnMob(type, x, y, z)
const hostiles = (g: Game) => [...g.s.sim.mobs.values()].filter(m => MOB_DEFS[m.type].hostile && !m.haunt?.guard)
const clear = (g: Game) => {
  for (const m of hostiles(g)) g.s.sim.mobs.delete(m.id)
}

// ---- the first block
{
  const g = game()
  check('the phases data is sound', oneBlockProblems().length === 0, oneBlockProblems().join('; '))
  let blocks = 0
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) for (let y = 58; y < 70; y++) if (g.w.getBlock(x, y, z) !== B.air) blocks++
  check('a new game is one block in the void', blocks === 1, `${blocks} blocks`)
  let lost = 0
  for (let k = 0; k < 40; k++) {
    g.s.breakBlock(g.ps[0], 0, 63, 0, g.inv())
    run(g, 0.6)
    if (g.w.getBlock(0, 63, 0) === B.air) lost++
  }
  run(g, 3)
  const inv = g.inv().toJSON() as unknown as { slots?: ({ id: string; count: number } | null)[] }
  const got = new Map<string, number>()
  for (const st of g.inv().slots) if (st) got.set(st.id, (got.get(st.id) ?? 0) + st.count)
  void inv
  check('the block always comes back', lost === 0)
  check('what it drops is picked up on one block', (got.get('oak_log') ?? 0) >= 6 && [...got.values()].reduce((a, b) => a + b, 0) > 20, [...got].map(([a, b]) => `${a} ${b}`).join(', '))
  check('the first phase is done after 35 blocks', g.s.islandView('k0')!.s === 1, `stage ${g.s.islandView('k0')!.s}`)
}

// ---- the whole game: every phase comes, no block is ever left out
{
  const g = game()
  floor(g, 6)
  const seen = new Set<number>()
  // the first blocks of a world: a yellow block among them, a gun and its ammo in it
  for (let k = 0; k < 13; k++) g.s.breakBlock(g.ps[0], 0, 63, 0, g.inv())
  const items = [...g.s.sim.items.values()].map(i => i.item)
  check('the first lucky block comes at once, with a gun in it', g.lucky.length === 1 && items.some(i => GUNS.some(x => x.id === i)) && items.includes('ammo'), g.lucky.join())
  let broken = 0
  for (; broken < 2400 && g.s.islandView('k0')!.s < 10; broken++) {
    g.inv().slots.fill(null)
    g.s.breakBlock(g.ps[0], 0, 63, 0, g.inv())
    seen.add(g.s.islandView('k0')!.s)
    if (broken % 25 === 0) {
      run(g, 0.2)
      clear(g)
      g.s.sim.items.clear()
    }
  }
  check('  lucky blocks keep coming, guns out of half of them', g.lucky.length > 60 && g.lucky.filter(k => /gun|void|secret/.test(k)).length > g.lucky.length * 0.35, `${g.lucky.length} of them, ${g.lucky.filter(k => /gun|void|secret/.test(k)).length} with a gun, in ${broken} blocks`)
  check('all ten phases, then the Wyrm', g.s.islandView('k0')!.s === 10 && [...g.s.sim.mobs.values()].some(m => m.type === MobType.void_wyrm), `${broken} blocks`)
}

// ---- the night
{
  const g = game()
  floor(g, 6)
  run(g, 30)
  check('no monsters by day', hostiles(g).filter(m => m.type !== MobType.watcher).length === 0)
  dusk(g, 3)
  let climbed = 0
  let most = 0
  const seen = new Set<number>()
  let reached = -1
  run(g, 90, t => {
    for (const m of hostiles(g)) {
      if (m.haunt?.rise) climbed++
      seen.add(m.id)
    }
    most = Math.max(most, hostiles(g).length)
    if (reached < 0 && g.hurts.length + g.grabs.length > 0) reached = t
  })
  check('the third night sends monsters over the edges', climbed > 0 && seen.size >= 2, `${seen.size} came, ${most} at once`)
  check('they reach the player', reached > 0, `after ${reached.toFixed(0)} s`)
  run(g, FAST_NIGHT + 40)
  check('at dawn the Watcher and the Shrouds are gone', ![...g.s.sim.mobs.values()].some(m => (m.type === MobType.watcher || m.type === MobType.shroud) && !m.haunt?.guard))
}
{
  const count = (lit: boolean) => {
    const g = game(1, 0.61)
    floor(g, 6)
    if (lit) for (let x = -6; x <= 6; x += 4) for (let z = -6; z <= 6; z += 4) if (g.w.getBlock(x, 64, z) === B.air && (x || z)) put(g, x, 64, z, B.torch)
    dusk(g, 2)
    const seen = new Set<number>()
    run(g, FAST_NIGHT - 5, () => {
      for (const m of hostiles(g)) if (m.type !== MobType.watcher) {
        // (the Double comes as a person would: light does not keep it away)
        if (m.type !== MobType.double) seen.add(m.id)
        g.s.sim.mobs.delete(m.id)
      }
    })
    return seen.size
  }
  // (three nights each: one alone is down to luck)
  let dark = 0
  let lit = 0
  for (let k = 0; k < 3; k++) {
    dark += count(false)
    lit += count(true)
  }
  check('torches along the edge keep most away', lit < dark * 0.6, `${dark} in the dark, ${lit} with light`)
  check('moons: frost on the fourth night, blood on the fifth', moonOf(4) === 'frost' && moonOf(5) === 'blood' && moonOf(1) === '')
}
{
  // a hit while it climbs
  const g = game()
  floor(g, 5)
  dusk(g, 1)
  run(g, 2)
  g.s.horror!.send(MobType.crawler, g.ps[0])
  const m = hostiles(g).find(m => m.haunt?.rise)!
  run(g, 1.6)
  g.s.sim.hurtMob(m, 1, 'p0', 1, 0, 0.5)
  check('a blow at the edge sends a climber back down', !g.s.sim.mobs.has(m.id) && g.spells.includes('knocked'))
}

// ---- taken
/** a zombie kind has hold of player 0 at (2.5, 0.5) on a floor `r` wide */
const taken = (g: Game, type: MobTypeId = MobType.crawler): Mob => {
  dusk(g, 1)
  run(g, 1.2)
  clear(g)
  g.ps[0].x = 2.5
  g.s.sim.endSafe('p0')
  const m = spawn(g, type, 3.4, 64, 0.5)
  ;(g.s.horror as unknown as { take(m: Mob, p: SimPlayer): void }).take(m, g.ps[0])
  return m
}
/** the victim's browser: they are where the monster has them */
const carried = (g: Game, m: Mob) => {
  if (m.haunt?.hold) {
    g.ps[0].x = m.x
    g.ps[0].z = m.z
    g.ps[0].y = m.y + EYE + 0.2
  }
}
{
  const g = game()
  floor(g, 6)
  const m = taken(g)
  const t = run(g, 20, () => {
    carried(g, m)
    return g.grabs.some(x => x.g.how === 'fling')
  })
  const f = g.grabs.find(x => x.g.how === 'fling')
  check('left alone, the taken player is dragged to the edge and thrown', !!f && Math.abs(m.x) + Math.abs(m.z) > 5, `after ${t.toFixed(1)} s`)
  check('not at once: there is time to act', t > 5 && t < 14)
}
{
  const g = game()
  floor(g, 6)
  const m = taken(g)
  let blows = 0
  let last = 0
  const t = run(g, 20, now => {
    carried(g, m)
    if (now > 1 && now - last > 0.5 && g.s.attack(g.ps[0], m.id, g.inv())) {
      last = now
      blows++
    }
    return g.grabs.some(x => x.g.how === 'free' || x.g.how === 'fling')
  })
  check('three blows with a bare hand and it lets go', g.grabs.at(-1)!.g.how === 'free' && blows === 3, `${blows} blows, after ${t.toFixed(1)} s`)
  const x = m.x
  run(g, 1.5)
  check('the monster reels for a moment', Math.abs(m.x - x) < 0.6)
}
{
  // struck when it is over the edge already, pulling: it falls, the player stays up here
  const g = game()
  floor(g, 6)
  const m = taken(g)
  let over = 0
  run(g, 20, () => {
    if (!g.grabs.some(x => x.g.how === 'edge')) carried(g, m)
    else if ((over += DT) > 1.3) {
      g.ps[0].x = m.x + Math.sin(m.ry) * 1.5
      g.ps[0].z = m.z + Math.cos(m.ry) * 1.5
      g.s.attack(g.ps[0], m.id, g.inv())
    }
    return g.grabs.some(x => x.g.how === 'free' || x.g.how === 'fling')
  })
  const low = m.y
  check('at the edge it is down over it, its victim still up here', low < 64 && low > 62.5 && g.w.groundY(Math.floor(m.x), Math.floor(m.z), 70) < 0 && g.w.groundY(Math.floor(g.ps[0].x), Math.floor(g.ps[0].z), 70) === 63, `its feet at ${low.toFixed(1)}`)
  check('  struck there it lets go and falls', g.grabs.at(-1)!.g.how === 'free' && !g.grabs.at(-1)!.g.at)
  run(g, 4)
  check('  and is gone', !g.s.sim.mobs.has(m.id))
}
{
  const g = game(2)
  floor(g, 6)
  const m = taken(g)
  // the friend runs up and hits it with their fist
  let blows = 0
  run(g, 20, t => {
    carried(g, m)
    g.ps[1].x = m.x + 1.5
    g.ps[1].z = m.z
    g.ps[1].y = m.y + EYE
    if (t > 1 && g.s.attack(g.ps[1], m.id, g.inv(1))) blows++
    return g.grabs.some(x => x.g.how === 'free' || x.g.how === 'fling')
  })
  check('a friend\'s blows free the one who is dragged', g.grabs.at(-1)!.g.how === 'free' && blows <= 2, `${blows} blows`)
}
{
  const g = game()
  floor(g, 6)
  const fence = BLOCK_DEFS.find(d => d?.name === 'oak_fence')!.id
  for (let k = -6; k <= 6; k++) for (const [x, z] of [[k, -6], [k, 6], [-6, k], [6, k]]) put(g, x, 64, z, fence)
  const m = taken(g)
  run(g, 12, () => carried(g, m))
  check('a fence round the island: nobody is thrown off', !g.grabs.some(x => x.g.how === 'fling') && g.hurts.length > 0, `gnawed ${g.hurts.length} times`)
}
{
  const g = game()
  floor(g, 4)
  const m = taken(g, MobType.shroud)
  const top = { y: 0 }
  run(g, 20, () => {
    carried(g, m)
    top.y = Math.max(top.y, m.y)
    return g.grabs.some(x => x.g.how === 'fling')
  })
  check('a Shroud lifts them off and lets go over the void', g.grabs.at(-1)!.g.how === 'fling' && top.y > 65.5 && g.w.groundY(Math.floor(m.x), Math.floor(m.z), 70) < 0, `up to ${top.y.toFixed(1)}`)
  const g2 = game()
  floor(g2, 4)
  const m2 = taken(g2, MobType.shroud)
  run(g2, 20, t => {
    carried(g2, m2)
    if (t > 4.2 && g2.w.groundY(Math.floor(m2.x), Math.floor(m2.z), 70) < 0) for (let k = 0; k < 40 && m2.haunt?.hold; k++) {
      m2.haunt.hold.tugAt = -1
      g2.s.horror!.hit(m2, 'p0', 0)
    }
    return !m2.haunt?.hold
  })
  const last = g2.grabs.at(-1)!.g
  check('freed over the void they are put back where they were taken', last.how === 'free' && !!last.at && last.at[1] === 64, JSON.stringify(last))
}

// ---- the Watcher, the Mimic
{
  const g = game()
  floor(g, 8)
  dusk(g, 2)
  run(g, 1.2)
  const m = spawn(g, MobType.watcher, 0.5, 64, 7.5)
  g.ps[0].z = -6.5
  g.s.sim.endSafe('p0')
  g.ps[0].ry = 0
  const z = m.z
  run(g, 4, () => clearOthers(g, m))
  check('looked at, the Watcher does not move', m.z === z && g.hurts.length === 0)
  g.ps[0].ry = Math.PI
  const t = run(g, 14, () => {
    clearOthers(g, m)
    return g.hurts.length + g.grabs.length > 0
  })
  check('with your back to it, it comes', t > 0, `after ${t.toFixed(1)} s`)
}
function clearOthers(g: Game, keep: Mob) {
  for (const m of hostiles(g)) if (m !== keep) g.s.sim.mobs.delete(m.id)
}
{
  const g = game()
  floor(g, 6)
  const m = spawn(g, MobType.mimic, 5.5, 64, 0.5)
  g.s.sim.endSafe('p0')
  run(g, 3)
  const still = !m.haunt?.mode && Math.abs(m.x - 5.5) < 0.01
  g.ps[0].x = 4.2
  const t = run(g, 8, () => g.hurts.length > 0)
  check('a Mimic waits as a chest, then bites', still && t > 0 && g.spells.includes('mimic'))
}

// ---- the side islands
{
  const g = game()
  let chests = 0
  let stocked = 0
  for (const i of sideIsles(0.37))
    for (const [dx, dy, dz] of CHESTS[i.kind]) {
      const [x, y, z] = [i.x + dx, i.y + dy, i.z + dz]
      chests++
      if (g.w.getBlock(x, y, z) !== B.chest_n || !sideLootAt(0.37, x, y, z)) continue
      const v = g.s.openChest({ ...g.ps[0], x: x + 0.5, y: y + 2, z: z + 1.5 }, `${x},${y},${z}`)
      if (v?.slots.some(Boolean)) stocked++
    }
  check('every chest of the side islands holds something', chests === stocked && chests >= 8, `${stocked}/${chests}`)
  const meadow = sideIsle(0.37, 'meadow')
  run(g, 4)
  const there = [...g.s.sim.mobs.values()].filter(m => m.keep && Math.hypot(m.x - meadow.x, m.z - meadow.z) < 12)
  check('animals live on the meadow', there.length >= 10, there.map(m => MOB_DEFS[m.type].name).join(', '))
  run(g, 60)
  check('and stay on it', there.filter(m => g.s.sim.mobs.has(m.id)).length === there.length)
  const stall = sideIsle(0.37, 'stall')
  const trader = [...g.s.sim.mobs.values()].find(m => m.type === MobType.peddler)
  check('a trader stands at the stall by day', !!trader && Math.hypot(trader.x - stall.x, trader.z - stall.z) < 6)
  const view = trader && g.s.useMob({ ...g.ps[0], x: trader.x + 1, y: trader.y + EYE, z: trader.z }, trader.id, g.inv())
  check('who trades', !!view)
  const fort = sideIsle(0.37, 'fort')
  g.ps[0].x = fort.x + 0.5
  g.ps[0].z = fort.z + 7.5
  g.ps[0].y = fort.y + 1 + EYE
  run(g, 5)
  check('the fort is guarded', [...g.s.sim.mobs.values()].filter(m => m.haunt?.guard === 'fort').length >= 2)
}

// ---- animals
{
  const g = game()
  floor(g, 7)
  const p = g.ps[0]
  const inv = g.inv()
  const hold = (id: string, count = 1) => {
    inv.slots[0] = { id, count }
    inv.selected = 0
  }
  const use = (m: Mob) => g.s.useMob({ ...p, x: m.x, y: m.y + EYE, z: m.z + 1 }, m.id, inv)
  const has = (id: string) => inv.slots.reduce((a, s) => a + (s?.id === id ? s.count : 0), 0)
  const beasts: [string, MobTypeId, string][] = [['cow', MobType.cow, 'wheat'], ['sheep', MobType.sheep, 'wheat'], ['pig', MobType.pig, 'carrot'], ['chicken', MobType.chicken, 'wheat_seeds']]
  for (const [name, type, food] of beasts) {
    const a = spawn(g, type, 3.5, 64, 3.5)
    const b = spawn(g, type, 4.5, 64, 4.5)
    hold(food, 8)
    use(a)
    use(b)
    const t = run(g, 25, () => [...g.s.sim.mobs.values()].some(m => m.type === type && m.age < 0))
    const baby = [...g.s.sim.mobs.values()].find(m => m.type === type && m.age < 0)
    check(`two fed ${name === 'sheep' ? 'sheep' : name + 's'} have young`, t > 0 && !!baby?.keep, `after ${t.toFixed(0)} s`)
    if (baby) {
      const before = baby.age
      hold(food, 8)
      use(baby)
      check(`  a fed baby ${name} grows faster`, baby.age > before + 1)
    }
    for (const m of [...g.s.sim.mobs.values()]) if (m.type === type && Math.abs(m.x) < 9 && Math.abs(m.z) < 9) g.s.sim.mobs.delete(m.id)
  }
  const cow = spawn(g, MobType.cow, 3.5, 64, 3.5)
  hold('bucket')
  use(cow)
  check('a cow gives milk', has('milk_bucket') === 1, inv.slots.filter(Boolean).map(s => s!.id).join(','))
  inv.slots.fill(null)
  const sheep = spawn(g, MobType.sheep, -3.5, 64, 3.5)
  hold('shears')
  use(sheep)
  run(g, 0.3)
  check('shears take the wool, and it grows back', sheep.sheared > 0 && [...g.s.sim.items.values()].some(i => i.item.endsWith('_wool')))
  g.s.sim.items.clear()
  const hen = spawn(g, MobType.chicken, -3.5, 64, -3.5)
  hen.layTimer = 1
  run(g, 2)
  check('a chicken lays an egg', [...g.s.sim.items.values()].some(i => i.item === 'egg') || has('egg') > 0)
  let chicks = 0
  for (let k = 0; k < 60; k++) chicks += g.s.sim.hatch(2, 64, 2)
  check('thrown eggs hatch now and then', chicks > 0 && chicks < 40, `${chicks} of 60`)
  for (const [name, type, item] of [['wolf', MobType.wolf, 'bone'], ['cat', MobType.cat, 'raw_cod'], ['horse', MobType.horse, 'apple']] as [string, MobTypeId, string][]) {
    const m = spawn(g, type, 0.5, 64, -4.5)
    const tame = MOB_DEFS[type].tame?.item ?? item
    for (let k = 0; k < 60 && !m.owner; k++) {
      hold(tame, 8)
      use(m)
    }
    check(`a ${name} is tamed`, m.owner === 'k0', `with ${tame}`)
    if (type === MobType.horse && m.owner) {
      hold('saddle')
      use(m)
      inv.slots.fill(null)
      use(m)
      check('  a saddled horse is ridden', m.saddle === true && m.rider === 'p0')
      m.rider = undefined
    }
    if (type === MobType.wolf) {
      const z = spawn(g, MobType.zombie, 2.5, 64, -4.5)
      const hp = z.health
      g.s.sim.endSafe('p0')
      g.s.sim.attack({ ...p, x: 2.5, z: -3 }, z.id, 1)
      run(g, 6)
      check('  a tamed wolf fights for its owner', !g.s.sim.mobs.has(z.id) || z.health < hp - 1)
      g.s.sim.mobs.delete(z.id)
    }
  }
}

// ---- the save, dying, the party
{
  const g = game(3)
  floor(g, 5)
  run(g, 5)
  for (let k = 0; k < 10; k++) g.s.breakBlock(g.ps[1], 5, 63, 0, g.inv(1))
  check('each player has a block and a count of their own', g.s.islandView('k1')!.b === 10 && g.s.islandView('k0')!.b === 0)
  check('anybody may build and break anywhere', g.s.breakBlock(g.ps[1], 3, 63, 0, g.inv(1)) >= 0 && g.w.getBlock(3, 63, 0) === B.air)
  const data = JSON.parse(JSON.stringify({ isles: g.s.oneBlockJSON(), mobs: g.s.sim.toJSON() }))
  const g2 = game(3, 0.37, data)
  const n = [...g.s.sim.mobs.values()].filter(m => m.keep).length
  run(g2, 5)
  check('a saved world comes back the same', g2.s.islandView('k1')!.b === 10 && [...g2.s.sim.mobs.values()].filter(m => m.keep).length === n, `${n} animals`)
  const inv = g.inv(0)
  inv.slots.fill(null)
  inv.slots[3] = { id: 'diamond', count: 5 }
  g.s.playerDied({ ...g.ps[0], x: 30.5, y: 20, z: -40.5 }, inv)
  check('who dies keeps what they had', inv.slots[3]?.id === 'diamond' && inv.slots[3].count === 5 && ![...g.s.sim.items.values()].some(i => i.item === 'diamond'))
}

// ---- water: one block wide, straight down, never over the island
{
  const g = game()
  floor(g, 5)
  const wet = () => {
    const out: string[] = []
    for (let x = -9; x <= 9; x++) for (let z = -9; z <= 9; z++) for (let y = 40; y <= 68; y++) if (isWater(g.w.getBlock(x, y, z))) out.push(`${x},${y},${z}`)
    return out
  }
  const pour = (x: number, y: number, z: number) => {
    g.inv().slots.fill(null)
    g.inv().slots[0] = { id: 'water_bucket', count: 1 }
    g.inv().selected = 0
    return g.s.bucket({ ...g.ps[0], x: 0.5, y: 65.6, z: 0.5 }, x, y, z, g.inv())
  }
  pour(3, 64, 3)
  run(g, 6)
  check('water poured on the island stays in its one block', wet().join() === '3,64,3', wet().join(' '))
  g.s.setBlock(3, 63, 3, B.air)
  run(g, 10)
  let line = wet()
  check('a hole under it: it falls through, one block wide', line.length > 20 && line.every(c => c.startsWith('3,') && c.endsWith(',3')), `${line.length} cells`)
  g.s.setBlock(3, 64, 3, B.air)
  run(g, 12)
  check('  and dries up when it is scooped', wet().length === 0, `${wet().length} left`)
  g.s.setBlock(3, 63, 3, B.dirt)
  g.s.setBlock(3, 64, -1, B.water)
  g.s.setBlock(3, 64, 1, B.water)
  run(g, 2)
  check('  between two poured blocks it fills (a bucket without end)', wet().length === 3)
}

// ---- guns, lucky blocks, and what comes along from the lobby
{
  const g = game(2)
  floor(g, 8)
  run(g, 1)
  const [p, q] = g.ps
  const inv = g.inv()
  const hold = (id: string, ammo = 64) => {
    inv.slots.fill(null)
    inv.slots[0] = { id, count: 1 }
    inv.slots[1] = { id: 'ammo', count: ammo }
    inv.selected = 0
  }
  Object.assign(q, { x: 0.5, z: -3.5, y: 64 + EYE })
  const z = spawn(g, MobType.zombie, 0.5, 64, -7.5)
  const hp = z.health
  hold('pistol')
  const at = (m: Mob, up = 0.9): [number, number, number] => {
    const d = [m.x - p.x, m.y + up - p.y, m.z - p.z]
    const l = Math.hypot(...(d as [number, number, number]))
    return [d[0] / l, d[1] / l, d[2] / l]
  }
  check('a pistol shot hits a monster, past the friend in front', g.s.fire(p, ...at(z), true, inv) && z.health < hp && !g.hurts.some(h => h.id === 'p1'), `${hp} -> ${z.health}`)
  check('  and uses one round', roundsIn(inv.held) === 11 && inv.count('ammo') === 64)
  let n = 0
  for (let k = 0; k < 40; k++) if (g.s.fire(p, 0, 1, 0, false, inv)) n++
  check('  never faster than it can fire', n <= 3, `${n} at once`)
  run(g, 14, () => void g.s.fire(p, 0, 1, 0, false, inv))
  check('  an empty gun stays in the hand and does nothing', inv.held?.id === 'pistol' && roundsIn(inv.held) === 0 && !g.s.fire(p, 0, 1, 0, false, inv))
  check('  reloading takes the rounds carried', g.s.reload(p, inv) && roundsIn(inv.held) === 12 && inv.count('ammo') === 52)
  g.s.sim.mobs.delete(z.id)
  const wolf = spawn(g, MobType.wolf, 0.5, 64, -5.5)
  wolf.owner = 'k1'
  const whp = wolf.health
  run(g, 1)
  g.s.fire(p, ...at(wolf, 0.4), true, inv)
  check("  a friend's wolf is never hit", wolf.health === whp)
  g.s.sim.mobs.delete(wolf.id)
  for (const gun of GUNS) {
    hold(gun.id)
    const m = spawn(g, MobType.zombie, 0.5, 64, -5.5)
    let t = 0
    run(g, 6, now => {
      if (!g.s.sim.mobs.has(m.id)) return true
      t = now
      if (roundsIn(inv.held)) g.s.fire(p, ...at(m), true, inv)
    })
    check(`  ${gun.name}: a zombie falls`, !g.s.sim.mobs.has(m.id) && t < 4, `${t.toFixed(1)} s, ${gun.mag - roundsIn(inv.held)} rounds`)
    run(g, 1.5)
  }
  const c = spawn(g, MobType.crawler, 0.5, 64, -4.5)
  c.haunt = { hold: { from: [q.x, 64, q.z], id: 'p1', n: 0, need: 5, t: 0, edge: null, at: 0, tugAt: 0, look: 0 } }
  g.s.horror!.held.set('p1', c.id)
  hold('pistol')
  run(g, 0.5)
  for (let k = 0; k < 3; k++) {
    g.s.fire(p, ...at(c, 0.5), true, inv)
    run(g, 0.3)
  }
  check('shooting the monster that holds a friend sets them free', !g.s.horror!.held.has('p1'))

  inv.slots.fill(null)
  inv.slots[0] = { id: 'lucky_gun', count: 2 }
  check('a lucky block opens in the hand', g.s.open(p, inv) && inv.slots[0]?.count === 1 && GUNS.some(x => inv.count(x.id)) && inv.count('ammo') >= 40, inv.slots.filter(Boolean).map(s => s!.id).join(' '))
  put(g, 1, 64, 1, B.lucky_block)
  const before = g.s.sim.items.size
  g.s.breakBlock(p, 1, 64, 1, inv)
  check('  half of those out of the one block hold a gun', [0.1, 0.4].every(q => !/gun|void|secret/.test(foundKind(q))) && [0.49, 0.8, 0.9, 0.99].every(q => /gun|void|secret/.test(foundKind(q))))
  check('the yellow one opens when it is broken', g.lucky.length === 2 && g.s.sim.items.size > before, g.lucky.join())
  const odds = new Map<string, number>()
  const r = dice(5)
  for (let k = 0; k < 20000; k++) {
    const kind = luckyKind(r())
    odds.set(kind, (odds.get(kind) ?? 0) + 1)
  }
  check('  five kinds, by their odds', LUCKY_KINDS.every(k => Math.abs((odds.get(k.id) ?? 0) / 200 - k.odds) < 1.5), [...odds].map(([k, v]) => `${k} ${(v / 200).toFixed(1)}%`).join(', '))

  inv.slots.fill(null)
  const got = g.s.bring(p, inv, 'gunsmith', 1, [['torch', 16], ['diamond', 64], ['lucky_void', 900], ['ammo', 5000]])
  check('the kit and the bag come along (only what the stalls sell)', got.kit && got.bag && inv.count('pistol') === 1 && inv.count('torch') === 16 && !inv.count('diamond') && inv.count('lucky_void') === 16 && inv.count('ammo') === 48 + 64)
  const again = g.s.bring(p, inv, 'gunsmith', 3, [['torch', 16]])
  check('  only once', !again.kit && !again.bag && inv.count('torch') === 16)
  const data = JSON.parse(JSON.stringify({ isles: g.s.oneBlockJSON(), mobs: g.s.sim.toJSON() }))
  const g2 = game(2, 0.37, data)
  check('  nor in the world loaded again', !g2.s.bring(g2.ps[0], g2.inv(), 'mole', 1, null).kit)
  check('every kit and good is a real item', KITS.every(k => k.levels.every(l => l.length <= 9 && l.every(([id, c]) => ITEM_REGISTRY.has(id) && c <= ITEM_REGISTRY.get(id)!.stack))) && GOODS.every(o => ITEM_REGISTRY.has(o.item) && BAG_ITEMS.get(o.item)! >= o.count && ITEM_REGISTRY.get(o.item)!.stack >= o.count))
}

// ---- things made straight from the bag, what everybody begins with, the build kits
{
  const g = game()
  const p = g.ps[0]
  const inv = g.inv()
  const has = (...l: [string, number][]) => {
    inv.slots.fill(null)
    l.forEach(([id, count], i) => (inv.slots[i] = { id, count }))
  }
  const make = (recipe: string, n = 1, easy = true) => applyInvOp(inv, { op: 'make', recipe, n } as InvOp, { tableNear: false, easy })
  check('everybody begins with a few things, once', g.s.begin(p, inv) && STARTER.every(([id, n]) => inv.count(id) === n) && !g.s.begin(p, inv) && inv.count('bread') === STARTER.find(s => s[0] === 'bread')![1])
  has(['oak_log', 2])
  check('a pickaxe out of two logs, no table', make('wooden_pickaxe') && inv.count('wooden_pickaxe') === 1 && inv.count('oak_log') === 0 && inv.count('oak_planks') === 3 && inv.count('stick') === 2, inv.slots.filter(Boolean).map(s => `${s!.count} ${s!.id}`).join(', '))
  has(['oak_log', 2])
  check('  not outside the horror', !make('wooden_pickaxe', 1, false) && inv.count('oak_log') === 2)
  has(['iron_ore', 3], ['coal', 1], ['oak_log', 1])
  check('an iron pickaxe out of ore: smelted on the way', make('iron_pickaxe') && inv.count('iron_pickaxe') === 1 && !inv.count('iron_ore') && !inv.count('coal'))
  has(['iron_ore', 3], ['stick', 2])
  check('  nothing to burn: nothing is made, nothing is lost', !make('iron_pickaxe') && inv.count('iron_ore') === 3 && inv.count('stick') === 2)
  has(['oak_log', 3])
  check('as many as asked for', make('oak_planks', 10) && inv.count('oak_planks') === 12 && !inv.count('oak_log'))
  has(['cobblestone', 2])
  check('what is missing is told', lacking(bagOf(inv.slots), QUICK.get('stone_pickaxe')!).map(l => `${l.have}/${l.need} ${l.id}`).join(', ').startsWith('2/3 '), lacking(bagOf(inv.slots), QUICK.get('stone_pickaxe')!).map(l => `${l.have}/${l.need} ${l.id}`).join(', '))
  // no recipe gives more than it takes: made again and again from its own leavings the bag never grows
  has(['oak_log', 64], ['iron_ore', 64], ['coal', 64], ['cobblestone', 64], ['sand', 64], ['string', 64], ['white_wool', 64], ['wheat', 64], ['diamond', 64])
  const bag = bagOf(inv.slots)
  let can = 0
  const t0 = performance.now()
  for (const r of QUICK.values()) {
    const left = planMake(bag, r)
    if (!left) continue
    can++
    for (const n of left.values()) if (n < 0) check(`  ${r.id} takes more than there is`, false)
  }
  check('many things can be made from a few stacks', can > 60, `${can} of ${QUICK.size}, ${(performance.now() - t0).toFixed(1)} ms for all`)

  for (const kit of KIT_ITEMS) {
    const h = game()
    const q = h.ps[0]
    const iv = h.inv()
    iv.slots.fill(null)
    iv.slots[0] = { id: kit, count: 2 }
    iv.selected = 0
    let ok = true
    const notes: string[] = []
    for (const d of [0, 1, 2, 3]) {
      const cells = kitCells(kit, d)
      if (cells.length / 4 > 200) ok = false
      notes.push(`${cells.length / 4}`)
    }
    const put1 = h.s.open(q, iv, { x: 0, y: 64, z: 0, d: 1 })
    let there = 0
    const c = kitCells(kit, 1)
    for (let i = 0; i < c.length; i += 4) if (h.w.getBlock(c[i], 64 + c[i + 1], c[i + 2]) === c[i + 3]) there++
    const free = h.w.getBlock(0, 63, 0) !== B.air && !h.w.isSolid(0, 64, 0) && !h.w.isSolid(0, 65, 0)
    check(`${kit}: put up from a single block, the one block still free`, ok && put1 && iv.count(kit) === 1 && there > (c.length / 4) * 0.93 && free, `${there} of ${notes[1]} blocks`)
    check('  not twice in the same place, nor from afar', !h.s.open(q, iv, { x: 0, y: 64, z: 0, d: 1 }) && !h.s.open(q, iv, { x: 20, y: 64, z: 0, d: 1 }) && iv.count(kit) === 1)
  }
}

// ---- airdrops and turrets
{
  const g = game(2)
  const p = g.ps[0]
  const inv = g.inv()
  Object.assign(g.ps[1], { x: 1.5, z: 1.5 })
  floor(g, 7)
  const gear = g.s.horror!.gear
  const came = run(g, 100, () => gear.drops.length > 0)
  check('an airdrop comes in the first minutes', came > 0 && came < 80 && g.spells.includes('airdrop'), `${came.toFixed(0)} s`)
  const d = gear.drops[0]
  check('  down on the island, near a player', g.w.isSolid(d.x, d.y - 1, d.z) && Math.hypot(d.x - 0.5, d.z - 0.5) < 14 && g.w.getBlock(d.x, d.y, d.z) !== B.supply_crate)
  run(g, DROP_TIME + 0.2)
  check('  a crate stands there', g.w.getBlock(d.x, d.y, d.z) === B.supply_crate && g.spells.includes('landed'))
  Object.assign(p, { x: d.x + 1.5, z: d.z + 0.5 })
  g.s.sim.items.clear()
  check('  opened with a press', g.s.useOn(p, d.x, d.y, d.z, inv) && g.w.getBlock(d.x, d.y, d.z) === B.air && !gear.drops.length && g.lucky.includes('airdrop'))
  const things = [...g.s.sim.items.values()].map(i => i.item)
  check('  a gun, ammo, blocks, food in it', things.some(i => GUNS.some(x => x.id === i)) && things.includes('ammo') && things.includes('oak_planks') && things.includes('cooked_beef'), things.join(', '))
  check('  every thing in every airdrop is real', AIRDROP_LOOT.every(t => t.entries.every(e => ITEM_REGISTRY.has(e.item))))
  Object.assign(p, { x: 0.5, z: 0.5 })
  g.s.sim.items.clear()
  inv.slots.fill(null)
  inv.slots[0] = { id: 'flare', count: 5 }
  inv.selected = 0
  for (let k = 0; k < 5; k++) g.s.open(p, inv)
  check('a flare calls one, three at most at a time', gear.drops.length === 3 && inv.count('flare') === 2)
  const alone = game()
  alone.s.horror!.gear.call(alone.ps[0])
  run(alone, DROP_TIME + 0.2)
  const a = alone.s.horror!.gear.drops[0]
  check('on a single block in the void it hangs beside it, in reach', alone.w.getBlock(a.x, a.y, a.z) === B.supply_crate && Math.hypot(a.x, a.z) <= 3 && alone.s.breakBlock(alone.ps[0], a.x, a.y, a.z, alone.inv()) >= 0 && alone.lucky.includes('airdrop'))

  clear(g)
  inv.slots.fill(null)
  inv.slots[0] = { id: 'turret', count: 16 }
  inv.slots[1] = { id: 'ammo', count: 64 }
  check('a turret is put up', g.s.placeBlock(p, 3, 64, 0, B.turret, inv) && gear.turrets.size === 1 && inv.count('turret') === 15)
  // (one of a wave: the sun does not burn it)
  const zombie = (x: number, z: number) => {
    const m = spawn(g, MobType.zombie, x, 64, z)
    m.isle = 'k0'
    return m
  }
  const m = zombie(3.5, 6.5)
  const t = run(g, 8, t => {
    if (process.env.LOOK) console.log(t.toFixed(2), m.health, m.x.toFixed(1), m.z.toFixed(1), m.y.toFixed(1), g.s.sim.mobs.has(m.id))
    return !g.s.sim.mobs.has(m.id)
  })
  const tu = [...gear.turrets.values()][0]
  check('  it brings a zombie down by itself', t > 0 && t < 6, `${t.toFixed(1)} s, ${TURRET_FIRST - tu.n} rounds`)
  put(g, 3, 64, 3, B.stone)
  put(g, 3, 65, 3, B.stone)
  put(g, 3, 66, 3, B.stone)
  const was = tu.n
  const hid = zombie(3.5, 5.5)
  run(g, 0.4)
  check('  never through a wall', tu.n === was)
  g.s.sim.mobs.delete(hid.id)
  const pet = spawn(g, MobType.cow, 3.5, 64, -4.5)
  run(g, 1)
  check('  nor at an animal', tu.n === was && g.s.sim.mobs.has(pet.id))
  check('  filled from the rounds carried', g.s.useOn(p, 3, 64, 0, inv) && tu.n === Math.min(TURRET_MAG, was + 64) && inv.count('ammo') === 64 - (tu.n - was))
  const data = JSON.parse(JSON.stringify({ isles: g.s.oneBlockJSON(), mobs: g.s.sim.toJSON() }))
  const g2 = game(2, 0.37, data)
  check('  still there with its rounds in the world loaded again', [...g2.s.horror!.gear.turrets.values()][0]?.n === tu.n && g2.s.horror!.gear.drops.length === 3)
  tu.n = 0
  const z2 = zombie(3.5, -5.5)
  run(g, 1)
  check('  empty it does nothing', z2.health === MOB_DEFS[MobType.zombie].health)
  g.s.sim.mobs.delete(z2.id)
  g.s.breakBlock(p, 3, 64, 0, inv)
  check('  taken down it is an item again', gear.turrets.size === 0 && [...g.s.sim.items.values()].some(i => i.item === 'turret'))
  let up = 0
  for (let x = -4; x <= 4; x++) for (const z of [-3, 3]) if (g.s.placeBlock(p, x, 64, z, B.turret, inv)) up++
  check('twelve in a world, no more', up === MOST_TURRETS && gear.turrets.size === MOST_TURRETS, `${up}`)
  for (let k = 0; k < 14; k++) spawn(g, MobType.zombie, -6.5 + k, 64, 6.5).health = 1e6
  let worst = 0
  run(g, 5, () => {
    const t0 = performance.now()
    gear.tick(0, g.ps)
    worst = Math.max(worst, performance.now() - t0)
  })
  check('  twelve of them and fourteen monsters are quick to work out', worst < 4, `${worst.toFixed(2)} ms at most`)
}

// ---- the gun balloon, the special guns
{
  const g = game()
  const p = g.ps[0]
  const inv = g.inv()
  floor(g, 7)
  const gear = g.s.horror!.gear
  const came = run(g, 140, () => !!gear.balloon)
  const b = gear.balloon!
  check('a gun balloon comes in the first minutes', came > 60, `${came.toFixed(0)} s, a ${GUNS[b.gun]?.id}`)
  check('  over solid ground', g.w.isSolid(b.x, b.y - 1, b.z) && Math.hypot(b.x, b.z) < 14)
  const n = GUNS[b.gun].id
  inv.slots.fill(null)
  Object.assign(p, { x: b.x + 0.5, z: b.z + 0.5, y: b.y + EYE })
  run(g, 0.3)
  check('  standing under it is not enough', !!gear.balloon)
  p.y += 1.1
  run(g, 0.1)
  check('  a jump takes the gun', !gear.balloon && inv.count(n) === 1 && inv.count('ammo') === 40 && g.lucky.includes('balloon'))
  Object.assign(p, { x: 0.5, z: 0.5, y: 64 + EYE })
  gear.sendBalloon(p)
  const c = gear.balloon!
  inv.slots.fill(null)
  inv.slots[0] = { id: 'rifle', count: 1 }
  inv.selected = 0
  const aim = (x: number, y: number, z: number) => {
    const d = [x - p.x, y - p.y, z - p.z]
    const l = Math.hypot(...d)
    return g.s.fire(p, d[0] / l, d[1] / l, d[2] / l, true, inv)
  }
  aim(c.x + 0.5, c.y + 12, c.z + 0.5)
  run(g, 0.3)
  check('  a shot past it does nothing', !!gear.balloon)
  aim(c.x + 0.5, c.y + BALLOON_GUN + BALLOON_UP, c.z + 0.5)
  check('  a shot at the balloon does', !gear.balloon)
  gear.sendBalloon(p)
  p.x = -6.5
  p.z = -6.5
  if (Math.hypot(gear.balloon!.x + 6, gear.balloon!.z + 6) < 3) p.x = 6.5
  const left = run(g, BALLOON_STAYS + 5, () => !gear.balloon)
  check('  after two minutes it is gone', left > BALLOON_STAYS - 1 && left < BALLOON_STAYS + 1)
  check('  every gun it may carry is one', BALLOON_GUNS.every(x => GUNS.some(q => q.id === x.id)) && balloonGun(1, 0.999) === 'rifle' && balloonGun(9, 0.9999) === 'antimatter')

  // the flamethrower, the mining laser
  clear(g)
  Object.assign(p, { x: 0.5, z: 0.5, y: 64 + EYE })
  inv.slots[0] = { id: 'flamethrower', count: 1 }
  const m = spawn(g, MobType.zombie, 0.5, 64, 5.5)
  m.isle = 'k0'
  aim(m.x, m.y + 1, m.z)
  run(g, 1.5)
  check('the flamethrower sets a monster alight', m.burning && m.health < MOB_DEFS[MobType.zombie].health - 1)
  clear(g)
  inv.slots[0] = { id: 'mining_laser', count: 1 }
  put(g, 6, 65, 0, B.stone)
  put(g, 5, 65, 3, B.chest_n)
  const cut = run(g, 5, t => {
    if (Math.round(t / DT) % 2 === 0) aim(6.5, 65.5, 0.5)
    return g.w.getBlock(6, 65, 0) === B.air
  })
  check('the mining laser cuts stone from six blocks away', cut > 0 && cut < 2 && [...g.s.sim.items.values()].some(i => i.item === 'cobblestone'), `${cut.toFixed(2)} s`)
  run(g, 3, t => void (Math.round(t / DT) % 2 === 0 && aim(5.5, 65.5, 3.5)))
  check('  never a chest', g.w.getBlock(5, 65, 3) === B.chest_n)
  check('all the Shop sells may come along', [...SPECIALS.map(s => s.id), ...FREE_GUN.map(s => s[0])].every(id => BAG_ITEMS.has(id)))
}

// ---- the Double
{
  const g = game()
  const p = g.ps[0]
  floor(g, 7)
  dusk(g, 1)
  run(g, FAST_NIGHT - 5)
  g.hurts.length = g.grabs.length = 0
  check('no Double on the first night', ![...g.s.sim.mobs.values()].some(m => m.type === MobType.double))
  clear(g)
  dusk(g, 2)
  run(g, 2)
  check('it climbs up', g.s.horror!.sendDouble(p))
  const d = [...g.s.sim.mobs.values()].find(m => m.type === MobType.double)!
  let near = 99
  run(g, 10, () => {
    for (const m of hostiles(g)) if (m !== d) g.s.sim.mobs.delete(m.id)
    near = Math.min(near, Math.hypot(d.x - p.x, d.z - p.z))
  })
  check('  comes over and only stands there at first', !d.haunt?.mode && near < 7 && near > 2.5 && !g.hurts.length, `${near.toFixed(1)} blocks`)
  const shown = run(g, 30, () => !!d.haunt?.mode)
  check('  then it shows itself, beside the player or after a while', shown > 0 && g.spells.includes('double'), `${(shown + 10).toFixed(0)} s`)
  const got = run(g, 20, () => g.hurts.length > 0 || g.grabs.length > 0)
  check('  and strikes', got >= 0)
  const h = game()
  floor(h, 7)
  h.s.horror!.sendDouble(h.ps[0])
  const e = [...h.s.sim.mobs.values()].find(m => m.type === MobType.double)!
  run(h, 4)
  h.s.sim.shotHit(h.ps[0], e, 3, 1, 0, 0)
  check('  a shot shows what it is at once', !!e.haunt?.mode)
  h.s.sim.mobs.delete(e.id)
  dusk(h, 3)
  const by = run(h, FAST_NIGHT, () => [...h.s.sim.mobs.values()].some(m => m.type === MobType.double && m !== e))
  check('  one comes on a later night by itself', by > 0, `${by.toFixed(0)} s after dusk`)
}

// ---- the modifiers, what the kits go on giving, the frost
{
  const g = game(2)
  floor(g, 6)
  const hr = g.s.horror!
  run(g, 27)
  check('three modifiers to choose from, all different', new Set(hr.modView.o).size === 3 && hr.modView.left > 100)
  hr.vote('p0', 7)
  hr.vote('p0', 1)
  run(g, 1)
  check('  one of two has chosen: it waits for the other', hr.modView.o.length === 3 && hr.modView.n.join() === '0,1,0')
  const want = hr.modView.o[1]
  hr.vote('p1', 1)
  run(g, 0.1)
  check('  both have: it holds', hr.mod === want && !hr.modView.o.length)
  hr.openVote()
  check('  the one that holds is not offered again', !hr.modView.o.includes(want))
  run(g, VOTE_TIME + 1)
  check('  nobody chose: none', hr.mod === '' && !hr.modView.o.length)
  check('  every one has a picture', MODIFIERS.every(m => ITEM_REGISTRY.has(m.icon)))
  const mods = (hr as unknown as { mods: { on: string } }).mods
  const many = (on: string) => {
    mods.on = on
    clear(g)
    let n = 0
    dusk(g, 4 + 2)
    run(g, 100, () => void (n = Math.max(n, hostiles(g).length)))
    return n
  }
  const calm = many('calm')
  const horde = many('horde')
  check('  the Horde brings more than a Quiet Night', horde > calm + 2 && horde <= 19, `${calm}, ${horde}`)
  const data = JSON.parse(JSON.stringify({ isles: g.s.oneBlockJSON(), mobs: g.s.sim.toJSON() }))
  check('  it holds in the world loaded again', game(2, 0.37, data).s.horror!.mod === 'horde')

  const k = game()
  const p = k.ps[0]
  const inv = k.inv()
  floor(k, 6)
  k.s.bring(p, inv, 'gunsmith', 3, [])
  inv.slots.fill(null)
  k.s.sky.shift = FAST_DAY + FAST_NIGHT - 1 - k.s.time
  run(k, 2)
  check("a level 3 Gunsmith's ammo comes in the morning", inv.count('ammo') === 64 && k.lucky.includes('morning'), `${inv.count('ammo')}`)
  const l = game()
  l.s.bring(l.ps[0], l.inv(), 'lumberjack', 3, [])
  floor(l, 3)
  l.s.sim.items.clear()
  for (let i = 0; i < 40; i++) {
    put(l, 2, 64, 0, B.oak_log)
    l.s.breakBlock(l.ps[0], 2, 64, 0, l.inv())
  }
  const logs = [...l.s.sim.items.values()].reduce((n, i) => n + (i.item === 'oak_log' ? i.count : 0), 0)
  check("a level 3 Lumberjack gets more logs", logs > 48 && logs < 75, `${logs} of 40`)
  check('every kit has two quests, two perks, real things', KITS.every(q => q.quests.length === 2 && q.perks.length === 2 && ITEM_REGISTRY.has(q.icon) && q.levels.flat().every(s => ITEM_REGISTRY.has(s[0])) && q.perks.every(x => (x.more && x.chance) || x.dawn?.every(s => ITEM_REGISTRY.has(s[0])))))

  const f = game()
  for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) if (x || z) put(f, x, 63, z, B.grass_block)
  const white = () => {
    let n = 0
    for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) if (f.w.getBlock(x, 63, z) === B.snowy_grass) n++
    return n
  }
  dusk(f, 4)
  run(f, 100)
  const most = white()
  f.s.sky.shift += 85
  run(f, 60)
  check('the frost moon turns the grass white, the morning takes it away', moonOf(4) === 'frost' && most > 15 && white() === 0, `${most} patches`)
}

// ---- the bag and the chest in order
{
  const inv = new Inventory()
  inv.slots.fill(null)
  inv.slots[0] = { id: 'torch', count: 3 }
  ;[['torch', 40], ['oak_planks', 10], ['iron_sword', 1], ['torch', 30], ['oak_planks', 60]].forEach(([id, n], i) => (inv.slots[12 + i * 3] = { id: id as string, count: n as number }))
  const ctx = { tableNear: false }
  const was = ['torch', 'oak_planks', 'iron_sword'].map(id => inv.count(id)).join()
  check('the bag in order: stacks together, nothing lost, the hotbar as it was', applyInvOp(inv, { op: 'sort', space: 'inv' }, ctx) && ['torch', 'oak_planks', 'iron_sword'].map(id => inv.count(id)).join() === was && inv.slots.filter(Boolean).length === 6 && inv.slots[0]?.count === 3 && inv.slots.slice(9, 14).every(Boolean))
  const chest: (typeof inv.slots) = Array(27).fill(null)
  chest[3] = { id: 'diamond', count: 5 }
  chest[20] = { id: 'coal', count: 64 }
  check('  no chest open: nothing to take', !applyInvOp(inv, { op: 'takeAll' }, ctx) && !applyInvOp(inv, { op: 'sort', space: 'chest' }, ctx))
  check('  the chest too', applyInvOp(inv, { op: 'sort', space: 'chest' }, { ...ctx, chest }) && !!chest[0] && !!chest[1] && !chest[3])
  check('  everything out of it at once', applyInvOp(inv, { op: 'takeAll' }, { ...ctx, chest }) && chest.every(s => !s) && inv.count('diamond') === 5 && inv.count('coal') === 64)
  for (let i = 0; i < inv.slots.length; i++) inv.slots[i] = { id: 'dirt', count: 64 }
  chest[0] = { id: 'diamond', count: 5 }
  applyInvOp(inv, { op: 'takeAll' }, { ...ctx, chest })
  check('  a full bag: it stays in the chest', chest[0]?.count === 5)
}

// ---- the lobby: its land and its pads
{
  const w = new VoxelWorld(0.5, { generate: generateChunk, gen: { version: GEN_LOBBY } })
  const stand = (x: number, z: number) => {
    const [bx, bz] = [Math.floor(x), Math.floor(z)]
    return w.isSolid(bx, LOBBY_FEET - 1, bz) && !w.isSolid(bx, LOBBY_FEET, bz) && !w.isSolid(bx, LOBBY_FEET + 1, bz)
  }
  check('one stands where one comes into the lobby', stand(LOBBY_SPAWN.x, LOBBY_SPAWN.z))
  let clear = true
  PADS.forEach((p, k) => {
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) clear &&= stand(p.x + dx, p.z + dz) && padAt(p.x + dx + 0.5, LOBBY_FEET, p.z + dz + 0.5) === k
  })
  check('every pad is clear and known by where one stands', clear)
  // from the spawn on foot to every pad and stall
  const seen = new Set<string>()
  const way: [number, number][] = [[Math.floor(LOBBY_SPAWN.x), Math.floor(LOBBY_SPAWN.z)]]
  while (way.length) {
    const [x, z] = way.pop()!
    if (seen.has(`${x},${z}`) || !stand(x, z)) continue
    seen.add(`${x},${z}`)
    way.push([x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1])
  }
  check('  and reached on foot, the stalls too', PADS.every(p => seen.has(`${p.x},${p.z}`)) && STALLS.every(s => seen.has(`${s.x + s.to * 4},${s.z}`) && serviceAt(s.x + s.to * 4 + 0.5, s.z + 0.5) === s.id))

  // the shooting range: walked to, served in, a fence before it, and nothing between the gun and a target
  const booth = [-3, 0, 3].every(x => seen.has(`${x},${RANGE.z}`) && serviceAt(x + 0.5, RANGE.z + 0.5) === 'range')
  check('the shooting range is reached on foot, with a fence before it', booth && [-5, -2, 0, 3, 5].every(x => !stand(x, RANGE.fence)))
  let open = true
  for (const from of [-3.5, 0.5, 4.5])
    for (const r of RANGE_ROWS)
      for (const to of [-9, 0, 9])
        for (const up of [0.7, 2]) {
          const d = [to + 0.5 - from, r.y + up - LOBBY_FEET - 1.62, r.z - RANGE.fence + 0.9]
          const far = Math.hypot(...d)
          open &&= rayBlock(w, from, LOBBY_FEET + 1.62, RANGE.fence - 0.9, d[0] / far, d[1] / far, d[2] / far, far) >= far
        }
  check('  and every target is in clear view of it', open)

  const gone: string[] = []
  const tick = (l: LobbyPads, s: number) => {
    for (let t = 0; t < s; t += 0.1) l.tick(0.1, g => gone.push(g.who.join('+')))
  }
  let l = new LobbyPads()
  l.place('a', 0)
  tick(l, 60)
  check('nobody leaves before the host has said for how many', !gone.length && !l.host('b', 2))
  check('alone: three seconds', l.host('a', 1) && (tick(l, 2.5), !gone.length) && (tick(l, 1), gone.join() === 'a'))
  l.place('a', 0)
  check('  and not again before they stepped off', !l.pads[0].who.length)
  gone.length = 0
  l = new LobbyPads()
  l.place('a', 1)
  l.host('a', 3)
  l.place('b', 1)
  tick(l, 5)
  l.place('c', 1)
  l.place('d', 1)
  const three = l.pads[1].who.join()
  l.place('c', -1)
  tick(l, 4)
  const still = !gone.length
  l.place('d', 1)
  tick(l, 4)
  check('a party of three: leaves when full, one who steps off is missed, the next takes the place', three === 'a,b,c' && still && gone.join() === 'a+b+d', gone.join())
  gone.length = 0
  l = new LobbyPads()
  l.place('a', 2)
  l.host('a', 5)
  l.place('b', 2)
  l.drop('a')
  check('the host gone: the next one hosts', l.pads[2].who.join() === 'b' && l.pads[2].size === 5)
  tick(l, 31)
  check('  after half a minute with whoever is there', gone.join() === 'b')
}

// ---- a full world and a full lobby: sixteen, a block each
{
  const cells = Array.from({ length: ISLE_SLOTS }, (_, i) => slotCell(i))
  check('a full room is sixteen', [ISLE_SLOTS, LOBBY_SEATS, PARTY_MOST].every(n => n === HORROR_SEATS) && HORROR_SEATS === 16)
  check('a block each, all of them islands\' blocks', new Set(cells.map(String)).size === ISLE_SLOTS && cells.every(([x, y, z]) => isIsleCell(x, y, z)))
  check('the first five where saved worlds have them', cells.slice(0, 5).map(c => `${c[0]},${c[2]}`).join(' ') === '0,0 5,0 -5,0 0,5 0,-5')
}

// ---- how long a tick takes on a full night (sixteen players, the blood moon)
{
  const g = game(HORROR_SEATS)
  floor(g, 12)
  dusk(g, 5)
  let total = 0
  let ticks = 0
  let max = 0
  let mobs = 0
  run(g, FAST_NIGHT - 10, () => {
    for (const p of g.ps) {
      const by = g.s.sim.mobs.get(g.s.horror!.held.get(p.id) ?? -1)
      if (by) g.s.horror!.hit(by, p.id, 0)
    }
    mobs = Math.max(mobs, hostiles(g).length)
  })
  for (let k = 0; k < 400; k++) {
    const t = performance.now()
    g.s.tick(DT, g.ps)
    const ms = performance.now() - t
    total += ms
    ticks++
    max = Math.max(max, ms)
  }
  check('a tick on the blood moon', total / ticks < 5, `avg ${(total / ticks).toFixed(2)} ms, max ${max.toFixed(1)} ms, up to ${mobs} monsters`)
  check('never more monsters than the browser can draw', mobs <= 19)
}

// ---- items for videos: the count, what is owed, and into the bag
{
  check('the video list', VIDEO_ITEMS.map(v => `${v.id} ${v.videos}`).join() === 'ammo 1,medkit 1,flare 2,turret 3,flamethrower 5')
  check('every video item is an item', VIDEO_ITEMS.every(v => ITEM_REGISTRY.has(v.icon) && v.give.every(([item]) => ITEM_REGISTRY.has(item))))
  const off = offersOf({ config: { items: [{ id: 'turret', videos: 4, enabled: true }, { id: 'ammo', enabled: false }, { id: 'nonsense', videos: 1 }, null] } })
  check("Boxity's settings are followed", JSON.stringify(off) === '[{"id":"turret","videos":4,"best":false}]', JSON.stringify(off))
  check('an answer that is none changes nothing', offersOf({}) === null && offersOf(null) === null)
  const dir = await mkdtemp(join(tmpdir(), 'videos-'))
  const store = new FileStore(dir)
  const a = await store.videoAdd('guest_a', 'flare', 2)
  const b = await store.videoAdd('guest_a', 'flare', 2)
  check('two videos for a flare', !a.won && a.seen.flare === 1 && b.won && !b.seen.flare && b.owed.flare === 1, JSON.stringify([a, b]))
  await store.videoAdd('guest_a', 'turret', 3)
  await store.videoMove('guest_a', 'legion_a')
  const moved = await store.videoState('legion_a')
  check('signing in keeps the count', moved.seen.turret === 1 && moved.owed.flare === 1 && !Object.keys((await store.videoState('guest_a')).owed).length, JSON.stringify(moved))
  const two = await Promise.all([store.videoTake('legion_a'), store.videoTake('legion_a')])
  check('handed out once', two.filter(t => t.flare === 1).length === 1 && !Object.keys(await store.videoTake('legion_a')).length, JSON.stringify(two))
  await store.videoOwe('legion_a', { flare: 1 })
  check('owed again when it could not be given', (await new FileStore(dir).videoState('legion_a')).owed.flare === 1)
  await rm(dir, { recursive: true, force: true })
  const g = game(1)
  const p = g.ps[0]
  const count = (item: string) => g.inv().slots.reduce((n, s) => n + (s?.id === item ? s.count : 0), 0)
  const gives = VIDEO_ITEMS.flatMap(v => v.give)
  const was = gives.map(([item]) => count(item))
  check('into the bag', g.s.videos(p, Object.fromEntries(VIDEO_ITEMS.map(v => [v.id, 1]))) && gives.every(([item, n], i) => count(item) === was[i] + n), gives.map(([item], i) => `${item} +${count(item) - was[i]}`).join(', '))
  p.dead = true
  check('not to the dead', !g.s.videos(p, { medkit: 1 }))
}

console.log(bad ? `\n${bad} FAILED` : '\nall good')
process.exit(bad ? 1 : 0)
