/**
 * The islands in a room, without a network: who may build where, and an island that comes back as it was
 * in another room's other place (npx tsx scripts/islestest.ts). Uses the file store in a temporary folder.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileStore } from '../src/persist/fileStore.ts'
import { Islands, atPlace } from '../src/rooms/islands.ts'
import { AHEAD_MAX, AHEAD_PER_MESSAGE, packAhead, readAhead, type Ahead } from '../src/sim/ahead.ts'
import Inventory from '../src/sim/inventory.ts'
import { GameSession, type SessionEvents } from '../src/sim/session.ts'
import { VoxelWorld } from '../src/sim/voxel.ts'
import { GEN_ISLES, generateChunk } from '../src/sim/worldgen.ts'
import { EYE_HEIGHT } from '../src/sim/constants.ts'
import { DOCK_Y, DOCK_Z0, DOCK_Z1, LAND_Y, LAYOUT_HALF, NO_PLOT, PLOTS, PLOT_HALF, PLOT_TURN, boatBerth, chunkIsSea, inEvent, isSea, isShore, landY, onDock, plotAt, plotColumn, plotPoint, plotSpawn } from '../src/sim/plots.ts'
import { turnBlock } from '../src/sim/turns.ts'
import { BLOCK_DATA } from '../src/sim/content/index.ts'
import { shapeBoxes } from '../src/sim/shapes.ts'
import { MobType } from '../src/sim/mobs.ts'
import { B, PARTNER_DY, SOLID } from '../src/sim/blocks.ts'
import { WaterFlow, isWater } from '../src/sim/water.ts'
import type { SimPlayer } from '../src/sim/mobs.ts'
import { BOAT_DRAFT, boatFits, boatStep, waterline } from '../src/sim/boats.ts'

let failed = 0
const check = (what: string, ok: boolean) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`)
  if (!ok) failed++
}

const quiet = { onBlock() {}, onHurt() {}, onPickup() {}, onExplosion() {}, onArrow() {}, onFurnace() {}, onPvpHit() {} } as unknown as SessionEvents
const dir = await mkdtemp(join(tmpdir(), 'isles-'))
const store = new FileStore(dir)

const makeRoom = (id: string) => {
  const world = new VoxelWorld(0.5, { generate: generateChunk, gen: { version: GEN_ISLES } })
  const bags = new Map<string, Inventory>()
  const session = new GameSession(world, quiet, p => bags.get(p) ?? null)
  session.isles = true
  session.creative = true
  const plots: number[] = []
  const taken: string[] = []
  const signs = new Map<string, string[]>()
  const isles = new Islands({ world, session, onPlot: s => void plots.push(s), onFurnace() {}, onSign: (k, l) => void signs.set(k, l), onKeep: async () => {}, onTaken: s => void taken.push(s) }, store, id)
  world.onEdit = (x, _y, z) => isles.edited((Math.floor(x / 16) + 32768) * 65536 + (Math.floor(z / 16) + 32768))
  session.furnaces.onChange = k => isles.touched(k)
  session.chests.onChange = k => isles.touched(k)
  session.signs.onChange = k => isles.touched(k)
  const player = (sid: string, slot: number): SimPlayer => {
    const s = plotSpawn(slot)
    const inv = new Inventory()
    inv.infinite = true
    bags.set(sid, inv)
    return { id: sid, x: s.x, y: s.y + EYE_HEIGHT, z: s.z, dead: false, creative: true, plot: slot }
  }
  const hold = (sid: string, item: string) => {
    const inv = bags.get(sid)!
    inv.slots[0] = { id: item, count: 1 }
    inv.selected = 0
    return inv
  }
  return { world, session, isles, plots, taken, signs, player, hold }
}

// ---------------------------------------------------------------- the land
{
  const { world } = makeRoom('land')
  let bad = 0
  let ground = 0
  for (let z = -LAYOUT_HALF; z < LAYOUT_HALF; z++)
    for (let x = -LAYOUT_HALF; x < LAYOUT_HALF; x++) {
      const slot = plotAt(x, z)
      if (slot >= 0) {
        ground++
        if (world.topY(x, z) !== landY(x, z)) bad++
      }
      if (chunkIsSea(Math.floor(x / 16), Math.floor(z / 16)) && (slot >= 0 || inEvent(x, z) || onDock(x, z))) bad++
    }
  check(`six islands of ${ground / 6} columns, flat as planned`, bad === 0 && ground % 6 === 0)
  // every island the same, so a build fits any of them
  let differ = 0
  for (let dz = -32; dz < 32; dz++)
    for (let dx = -32; dx < 32; dx++)
      for (let y = 20; y < 48; y++) {
        const at = PLOTS.map((_, s) => {
          const [x, z] = plotColumn(s, dx, dz)
          return world.getBlock(x, y, z)
        })
        if (at.some((id, s) => id !== turnBlock(at[0], PLOT_TURN[s]))) differ++
      }
  check('all six are the same, block for block, each turned its own way', differ === 0)
  // the gates: from the end of each dock towards its island's middle is away from the event island, and no other
  // side of the island is nearer to it
  let astray = 0
  PLOTS.forEach(([cx, cz], s) => {
    const [x, z] = plotPoint(s, 0, DOCK_Z1)
    const near = Math.min(...[0, 1, 2, 3].map(t => Math.hypot(cx + [0, -PLOT_HALF, 0, PLOT_HALF][t], cz + [PLOT_HALF, 0, -PLOT_HALF, 0][t])))
    const [gx, gz] = plotPoint(s, 0, PLOT_HALF)
    const [dx, dz] = plotColumn(s, 0, DOCK_Z0 + 2)
    if (Math.hypot(x, z) >= Math.hypot(cx, cz) || Math.hypot(gx, gz) > near + 1e-6 || !onDock(dx, dz) || world.getBlock(dx, DOCK_Y, dz) !== B.spruce_planks) astray++
  })
  check(`every gate faces the event island (turns ${PLOT_TURN.join(' ')})`, astray === 0)
  for (let s = 0; s < 6; s++) {
    const p = plotSpawn(s)
    const [x, y, z] = [Math.floor(p.x), p.y, Math.floor(p.z)]
    if (!SOLID[world.getBlock(x, y - 1, z)] || world.getBlock(x, y, z) !== B.air || world.getBlock(x, y + 1, z) !== B.air) check(`island ${s}: a free place to stand`, false)
  }
}

// ---------------------------------------------------------------- blocks turned
{
  const boxes = (id: number) => {
    const o: number[] = []
    shapeBoxes(id, 0, 0, 0, () => 0, false, o)
    return Array.from({ length: o.length / 6 }, (_, k) => o.slice(k * 6, k * 6 + 6))
  }
  let odd = 0
  let turn = 0
  const onto = new Set<number>()
  for (const b of BLOCK_DATA) {
    if (!b) continue
    const id = turnBlock(b.id, 1)
    if (turnBlock(b.id, 4) !== b.id || BLOCK_DATA[id]!.name !== b.name || onto.has(id)) odd++
    onto.add(id)
    if (id === b.id) continue
    turn++
    // its boxes are the block's own, a quarter turn on
    const want = boxes(b.id).map(([x0, y0, z0, x1, y1, z1]) => [16 - z1, y0, x0, 16 - z0, y1, x1].join()).sort().join(' ')
    if (want !== boxes(id).map(q => q.join()).sort().join(' ')) odd++
  }
  check(`every block that has a way to stand turns with its island (${turn})`, odd === 0 && turn > 4000)
}

// ---------------------------------------------------------------- whose island
const a = makeRoom('roomA')
const s1 = (await a.isles.open('ann', 'legion_ann'))!.slot
const s2 = (await a.isles.open('bob', 'legion_bob'))!.slot
check('two players, two islands', s1 !== s2 && s1 >= 0 && s2 >= 0)
/** a column of island `slot`, from its middle as if its gate was on the south (saved islands turn with the gate) */
const at = (slot: number, dx: number, dz: number) => plotColumn(slot, dx, dz)
const ann = a.player('ann', s1)
const bobAtAnns = { ...a.player('bob', s1), plot: s2 }
const [px, pz] = at(s1, 2, 18)
const [qx, qz] = at(s1, 3, 18)
const wood = B.oak_planks
check('she builds on hers', a.session.placeBlock(ann, px, LAND_Y + 1, pz, wood, a.hold('ann', 'oak_planks')))
check('he cannot break it', a.session.breakBlock(bobAtAnns, px, LAND_Y + 1, pz, a.hold('bob', 'diamond_axe')) < 0 && a.world.getBlock(px, LAND_Y + 1, pz) === wood)
check('nor dig up her grass', a.session.breakBlock(bobAtAnns, qx, LAND_Y, qz, a.hold('bob', 'diamond_shovel')) < 0)
check('nor build there', !a.session.placeBlock(bobAtAnns, px, LAND_Y + 2, pz, wood, a.hold('bob', 'oak_planks')))
check('nor pour lava', !a.session.bucket(bobAtAnns, px, LAND_Y + 2, pz, a.hold('bob', 'lava_bucket')))
const onEvent = { ...ann, x: 0.5, z: 14.5 }
check('nobody breaks the event island', a.session.breakBlock(onEvent, 0, LAND_Y, 13, a.hold('ann', 'diamond_shovel')) < 0)
check('nor builds on it', !a.session.placeBlock(onEvent, 0, LAND_Y + 1, 12, wood, a.hold('ann', 'oak_planks')))
const [kx, kz] = at(s1, 0, 28)
const dockman = { ...ann, x: kx + 0.5, z: kz + 0.5 }
check('nor breaks a dock', a.session.breakBlock(dockman, kx, LAND_Y - 1, kz, a.hold('ann', 'diamond_axe')) < 0)

// ---------------------------------------------------------------- saved, and back in another place
check('a chest', a.session.placeBlock(ann, qx, LAND_Y + 1, qz, B.chest_n, a.hold('ann', 'chest')))
a.session.chests.ensure(`${qx},${LAND_Y + 1},${qz}`)[3] = { id: 'diamond', count: 7 }
a.session.chests.touched(`${qx},${LAND_Y + 1},${qz}`)
const [boatX, boatZ] = plotPoint(s1, 6.25, 27.5)
a.session.sim.spawnMob(MobType.boat, boatX, LAND_Y - 1, boatZ).keep = true
await a.isles.saveAll()
await a.isles.close('ann')
check('she left: her place is bare again', a.world.getBlock(px, LAND_Y + 1, pz) === B.air && a.session.chests.chests.size === 0 && a.isles.slotOf('ann') === NO_PLOT)

const b = makeRoom('roomB')
await b.isles.open('x', 'legion_x')
await b.isles.open('y', null)
const there = (await b.isles.open('ann2', 'legion_ann'))!
check('in another room she has another place', there.how === 'ok' && there.slot !== s1)
const [bx, bz] = at(there.slot, 2, 18)
const [hx, hz] = at(there.slot, 3, 18)
check(`her gate is on another side there (${PLOT_TURN[s1]} -> ${PLOT_TURN[there.slot]})`, PLOT_TURN[there.slot] !== PLOT_TURN[s1])
check('her house came along, as near the gate as it was', b.world.getBlock(bx, LAND_Y + 1, bz) === wood)
check('and her chest, turned too', b.session.chests.get(`${hx},${LAND_Y + 1},${hz}`)?.[3]?.count === 7 && b.world.getBlock(hx, LAND_Y + 1, hz) === turnBlock(B.chest_n, PLOT_TURN[there.slot] - PLOT_TURN[s1]))
const [bz0, bz1] = plotPoint(there.slot, 6.25, 27.5)
check('and her boat at the dock', b.session.sim.thingsJSON().some(m => Math.hypot(m.x - bz0, m.z - bz1) < 0.01))

// the same player in a second room: the first saves and lets go
const ann2 = b.player('ann2', there.slot)
b.session.placeBlock(ann2, bx, LAND_Y + 2, bz, wood, b.hold('ann2', 'oak_planks'))
const c = makeRoom('roomC')
const again = (await c.isles.open('ann3', 'legion_ann'))!
const [ex, ez] = at(again.slot, 2, 18)
check('joined again elsewhere: the first session ends', b.taken.join() === 'ann2')
check('with what she built a moment ago', c.world.getBlock(ex, LAND_Y + 2, ez) === wood)
check('and the first room forgot her island', b.world.getBlock(bx, LAND_Y + 1, bz) === B.air)

/** the block at (2, y, 18) of an island: where these builds are */
const column = (slot: number, y: number): [number, number, number] => {
  const [x, z] = at(slot, 2, 18)
  return [x, y, z]
}
// a guest who signs in keeps the island, and the account's own is never replaced by it
const g = (await a.isles.open('g', 'guest_abc'))!
const guest = a.player('g', g.slot)
const [gx, gz] = at(g.slot, 2, 18)
a.session.placeBlock(guest, gx, LAND_Y + 1, gz, B.glass, a.hold('g', 'glass'))
await a.isles.close('g')
const n = (await a.isles.open('n', 'legion_new', ['guest_abc']))!
check('a guest signs in: the island goes with them', a.world.getBlock(...column(n.slot, LAND_Y + 1)) === B.glass)
await a.isles.close('n')
await c.isles.close('ann3')
const o = (await a.isles.open('ann4', 'legion_ann', ['guest_abc']))!
check('an account with an island keeps its own', a.world.getBlock(...column(o.slot, LAND_Y + 1)) === wood)

// a full room
const d = makeRoom('roomD')
for (let i = 0; i < 6; i++) await d.isles.open(`p${i}`, null)
check('six at most', (await d.isles.open('p6', null)) === null)
await d.isles.close('p2')
check('a place left is free again', (await d.isles.open('p7', null))?.slot === 2)

// water poured at the edge of an island stays on it
{
  const e = makeRoom('roomE')
  const w = (await e.isles.open('w', null))!
  const [wx, wz] = PLOTS[w.slot]
  const before = e.world.editCount
  for (let y = LAND_Y; y <= LAND_Y + 1; y++) e.world.getBlock(wx, y, wz + 25)
  const near = { ...e.player('w', w.slot), z: wz + 22.5 }
  check('water poured at the edge', e.session.bucket(near, wx + 6, LAND_Y + 1, wz + 23, e.hold('w', 'water_bucket')))
  for (let i = 0; i < 200; i++) e.session.tick(0.1, [near])
  let out = 0
  for (const [x, , z] of [...e.world.editEntries()].map(([k]) => k.split(',').map(Number))) if (plotAt(x, z) !== w.slot) out++
  check(`it ran (${e.world.editCount - before} blocks), none of it off the island`, out === 0 && e.world.editCount - before > 5)
  await e.isles.close('w')
  check('all gone with its player', e.world.editCount === 0)
}

// ---------------------------------------------------------------- the shore: nobody breaks it, the sea stays out
{
  const f = makeRoom('roomF')
  const slot = (await f.isles.open('s', 'legion_shore'))!.slot
  const [cx, cz] = PLOTS[slot]
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  const grass: [number, number][] = []
  const shore: [number, number][] = []
  let open = 0
  for (let x = cx - 32; x < cx + 32; x++)
    for (let z = cz - 32; z < cz + 32; z++) {
      if (plotAt(x, z) !== slot) continue
      const inside = landY(x, z) === LAND_Y
      ;(inside ? grass : shore).push([x, z])
      if (inside && sides.some(([dx, dz]) => plotAt(x + dx, z + dz) !== slot)) open++
      if (!inside && !isShore(x, landY(x, z), z)) open++
    }
  check(`the shore goes all the way round (${shore.length} columns), the sea touches no grass`, open === 0 && shore.length > 150)
  let broke = 0
  let wrong = 0
  for (const [x, z] of shore) {
    const top = landY(x, z)
    const me = { ...f.player('s', slot), x: x + 0.5, y: top + 1 + EYE_HEIGHT, z: z + 0.5 }
    for (const y of [top, top - 1]) if (f.session.breakBlock(me, x, y, z, f.hold('s', 'diamond_shovel')) >= 0 || f.world.getBlock(x, y, z) !== B.sand) broke++
    // what is built on it is the player's: up, and down again
    if (!f.session.placeBlock(me, x, top + 3, z, wood, f.hold('s', 'oak_planks'))) wrong++
    if (f.session.breakBlock(me, x, top + 3, z, f.hold('s', 'diamond_axe')) < 0 || f.world.getBlock(x, top + 3, z) !== B.air) wrong++
  }
  check('its own player cannot break any of it', broke === 0)
  check('but builds on it, and takes that away again', wrong === 0)
  // the last row of grass dug out all round, down to the stone under the sea floor: dry
  const edge = grass.filter(([x, z]) => sides.some(([dx, dz]) => landY(x + dx, z + dz) !== LAND_Y))
  let kept = 0
  for (const [x, z] of edge)
    for (let y = LAND_Y; y >= 18; y--) if (f.session.breakBlock({ ...f.player('s', slot), x: x + 0.5, y: y + 1 + EYE_HEIGHT, z: z + 0.5 }, x, y, z, f.hold('s', 'diamond_pickaxe')) < 0) kept++
  const wet = () => {
    let n = 0
    for (const [x, z] of grass) for (let y = 1; y <= LAND_Y; y++) if (isWater(f.world.getBlock(x, y, z))) n++
    return n
  }
  const own = f.player('s', slot)
  for (let i = 0; i < 100; i++) f.session.tick(0.1, [own])
  check(`a moat dug along it (${edge.length} columns, down to y 18) stays dry`, kept === 0 && wet() === 0)
  // a piston in the moat cannot push the shore, nor pull it in
  const [gx0, gz0] = plotColumn(slot, 0, 23)
  const [gx1, gz1] = plotColumn(slot, 0, 24)
  const facing = Array.from({ length: 6 }, (_, k) => B.sticky_piston_0 + k * 2)
  const sand = f.world.getBlock(gx1, LAND_Y - 1, gz1)
  // (one with room to push into: across the moat, a plank with air behind it)
  const [ix, iz] = plotColumn(slot, 0, 22)
  for (let d = 21; d > 18; d--) f.world.setBlock(...((([x, z]) => [x, LAND_Y - 1, z])(plotColumn(slot, 0, d)) as [number, number, number]), B.air)
  let pushed = 0
  for (const id of facing) {
    f.world.setBlock(ix, LAND_Y - 1, iz, wood)
    f.world.setBlock(gx0, LAND_Y - 1, gz0, B.air)
    f.session.placeBlock({ ...own, x: gx0 + 0.5, y: LAND_Y + 1 + EYE_HEIGHT, z: gz0 + 0.5 }, gx0, LAND_Y - 1, gz0, id, f.hold('s', 'sticky_piston'))
    f.session.placeBlock({ ...own, x: gx0 + 0.5, y: LAND_Y + 1 + EYE_HEIGHT, z: gz0 + 0.5 }, gx0, LAND_Y - 2, gz0, B.spark_block, f.hold('s', 'spark_block'))
    for (let i = 0; i < 20; i++) f.session.tick(0.1, [own])
    if (f.world.getBlock(ix, LAND_Y - 1, iz) !== wood) pushed++
  }
  check(`no piston moves it (one moved a plank: ${pushed})`, pushed === 1 && sand === B.sand && f.world.getBlock(gx1, LAND_Y - 1, gz1) === B.sand && f.world.getBlock(gx1, LAND_Y - 2, gz1) === B.sand)

  // an island saved with its shore dug through (before it was fixed) and the sea in it: whole and dry again
  const put = (x: number, y: number, z: number, id: number) => {
    if (plotAt(x, z) < 0) return
    const old = f.world.getBlock(x, y, z)
    f.world.setBlock(x, y, z, id)
    flow.changed(x, y, z, old, id)
  }
  const flow: WaterFlow = new WaterFlow(f.world, put)
  const dig = (x: number, y: number, z: number) => put(x, y, z, B.air)
  for (let y = LAND_Y; y >= 18; y--) dig(gx0, y, gz0)
  for (let dx = -1; dx <= 1; dx++)
    for (let d = 24; d < 26; d++) {
      const [x, z] = plotColumn(slot, dx, d)
      for (let y = 31; y >= 26; y--) dig(x, y, z)
    }
  for (let i = 0; i < 200; i++) flow.tick(0.25)
  const sea = wet()
  await f.isles.close('s')
  const h = makeRoom('roomH')
  await h.isles.open('z', null)
  const back = (await h.isles.open('s2', 'legion_shore'))!.slot
  for (let i = 0; i < 100; i++) h.session.tick(0.1, [h.player('s2', back)])
  let holes = 0
  for (let x = -32; x < 32; x++)
    for (let z = -32; z < 32; z++) {
      const [wx, wz] = plotColumn(back, x, z)
      if (plotAt(wx, wz) === back && landY(wx, wz) < LAND_Y) for (let y = 1; y <= landY(wx, wz); y++) if (h.world.getBlock(wx, y, wz) !== (y < landY(wx, wz) - 3 ? B.stone : B.sand)) holes++
    }
  let left = 0
  for (let x = -24; x < 24; x++)
    for (let z = -24; z < 24; z++) {
      const [wx, wz] = plotColumn(back, x, z)
      if (landY(wx, wz) === LAND_Y) for (let y = 1; y <= LAND_Y; y++) if (isWater(h.world.getBlock(wx, y, wz))) left++
    }
  check(`an older island whose shore was dug through comes back whole, the sea in it dried up (${sea} wet cells -> ${left})`, holes === 0 && sea > 20 && left === 0)
  await h.isles.closeAll()
}

// ---------------------------------------------------------------- boats: one a player, at their dock, theirs to call
{
  const r = makeRoom('roomI')
  const { session, world } = r
  const boats = () => [...session.sim.mobs.values()].filter(m => m.type === MobType.boat)
  let poor = 0
  for (let s = 0; s < 6; s++) {
    const id = `r${s}`
    await r.isles.open(id, null)
    r.player(id, s)
    session.berthBoat(id, s)
    const b = boats().find(m => m.cart!.own === id)
    const [ex, ez] = plotPoint(s, 0, DOCK_Z1)
    const want = boatBerth(s)
    // afloat in the sea at the dock's end, within reach of who stands there, its bow to the middle
    if (!b || !isSea(Math.floor(b.x), Math.floor(b.z)) || !boatFits(world, b.x, b.y, b.z) || Math.abs(waterline(world, Math.floor(b.x), b.y, Math.floor(b.z)) - BOAT_DRAFT - b.y) > 1e-6) poor++
    else if (Math.hypot(b.x - ex, b.z - ez) > 3.5 || b.ry !== want.ry || Math.cos(b.ry) * -b.z + Math.sin(b.ry) * -b.x < Math.hypot(b.x, b.z) * 0.99) poor++
  }
  check('a boat waits at the end of every dock, its bow to the event island', poor === 0 && boats().length === 6)
  session.berthBoat('r0', 0)
  check('nobody gets a second one', boats().length === 6)

  const mine = boats().find(m => m.cart!.own === 'r0')!
  const me = r.player('r0', 0)
  const other = r.player('r1', 1)
  const [mx, mz] = PLOTS[0]
  let lost = 0
  // from the middle of the own island, the event island, someone else's island, the open sea
  const from: [string, number, number][] = [['home', mx, mz], ['the middle', 0.5, 14.5], ['a friend', PLOTS[3][0], PLOTS[3][1]], ['the sea', mx * 0.5, mz * 0.5]]
  for (const [where, x, z] of from) {
    // (nobody else's boat near enough to be taken instead)
    const got = session.callBoat({ ...me, x, z, y: LAND_Y + 1 + EYE_HEIGHT })
    if (!got || !isSea(Math.floor(got.x), Math.floor(got.z)) || !boatFits(world, got.x, got.y, got.z) || (got !== mine && where !== 'a friend') || session.sim.ridden('r0') !== got) {
      lost++
      console.log('      from', where, got && [got.id, got.x, got.z])
    }
    if (session.callBoat({ ...me, x, z }) !== null) lost++
    got!.cart!.rider = null
  }
  check('called from anywhere it comes, and its player is in it', lost === 0 && boats().length === 6)

  session.sim.board('r0', mine)
  const life = mine.health
  for (let i = 0; i < 12; i++) session.attack({ ...other, x: mine.x + 1, y: mine.y + EYE_HEIGHT, z: mine.z }, mine.id, r.hold('r1', 'diamond_sword'))
  check('nobody hits a boat someone sits in', session.sim.mobs.get(mine.id) === mine && mine.health === life)
  check('nor takes it', session.callBoat({ ...other, x: mine.x + 1, y: mine.y + EYE_HEIGHT, z: mine.z }) !== mine)
  check('a boat of this kind is never saved', session.sim.thingsJSON().length === 0)
  // (the page loaded anew: the boat waits by the dock, its player leaves and is back before a step of the world)
  mine.cart!.rider = null
  session.berthBoat('r0', 0)
  const berth = [mine.x, mine.z]
  session.forget('r0')
  check('a player who left takes theirs along', !session.sim.mobs.has(mine.id) && boats().length === 5)
  session.berthBoat('r6', 0)
  const next = boats().find(m => m.cart!.own === 'r6')
  check('the next one there finds theirs in its place', !!next && next.x === berth[0] && next.z === berth[1])
  session.sim.board('r1', next!)
  session.forget('r6')
  check('one someone else sits in stays till they get out', session.sim.mobs.has(next!.id))
  session.sim.mobs.get(next!.id)!.cart!.rider = null
  for (let i = 0; i < 50; i++) session.tick(0.1, [{ ...other, x: next!.x + 3, z: next!.z }])
  check('and goes then', !session.sim.mobs.has(next!.id) && boats().length === 5)

  // the browser rows its own in frames, the server in steps of 0.1 s: they get equally far
  const row = (dt: number) => {
    const at = { x: mx * 0.5, y: mine.y, z: mz * 0.5, ry: 0 }
    const v = { vx: 0, vy: 0, vz: 0 }
    const x0 = at.x
    const z0 = at.z
    const n = Math.round(1 / dt)
    // three seconds of rowing one way, one of letting go
    for (let i = 0; i < n * 4; i++) boatStep(world, at, v, i < n * 3 ? [Math.SQRT1_2, Math.SQRT1_2] : null, dt)
    return { d: Math.hypot(at.x - x0, at.z - z0), at }
  }
  const steps = row(0.1)
  const frames = row(1 / 60)
  const slow = row(1 / 30)
  check(`rowed 3 s: ${steps.d.toFixed(2)} blocks in the server's steps, ${frames.d.toFixed(2)} at 60 fps, ${slow.d.toFixed(2)} at 30`, steps.d > 14 && Math.abs(steps.d - frames.d) < 0.25 && Math.abs(slow.d - frames.d) < 0.25)
  await r.isles.closeAll()
}

// how long someone has played goes with their island from room to room (the Visit list: longest first)
{
  const r = makeRoom('roomJ')
  await r.isles.open('t', 'legion_time')
  const rec = { x: 0, y: 30, z: 0, playtime: 12345 } as unknown as Parameters<typeof r.isles.saveHome>[1]
  await r.isles.saveHome('t', rec)
  await r.isles.close('t')
  const q = makeRoom('roomK')
  check('play time comes along to the next room', (await q.isles.loadHome('legion_time'))?.playtime === 12345)
}

// the player is on their island before the room is in: it is given the place it has on their screen, and what
// they built meanwhile goes in, by the same rules as any block
{
  const r = makeRoom('roomL')
  check('the place wished for, when it is free', (await r.isles.open('a', 'legion_a', [], 4))?.slot === 4)
  check('another one when it is taken', (await r.isles.open('b', 'legion_b', [], 4))?.slot === 0)
  check('nonsense is no wish', (await r.isles.open('c', 'legion_c', [], 99))?.slot === 1 && (await r.isles.open('d', 'legion_d', [], -7))?.slot === 2)
  // (the page loaded anew before the room knew it had gone)
  check('back before the room knew they had left: their own place again', (await r.isles.open('a2', 'legion_a', [], 4))?.slot === 4 && r.taken.join() === 'a')
  await r.isles.close('a')
  check('which stays theirs', (await r.isles.open('e', 'legion_e', [], 4))?.slot === 3)
  await r.isles.closeAll()

  const list: Ahead[] = [{ x: -128, z: 127, y: 32, up: true, id: 1500 }, { x: 5, z: -9, y: 60, up: false, id: 3 }]
  check('packed and read again', JSON.stringify(readAhead(packAhead(list), 500)) === JSON.stringify(list))
  check('half a block, or more than may come, is left out', readAhead(packAhead(list).subarray(0, 11), 500).length === 1 && readAhead(packAhead(list), 1).length === 1)
  check(`a message of ${AHEAD_PER_MESSAGE} blocks is under 4 KB`, packAhead(Array.from({ length: AHEAD_PER_MESSAGE }, () => list[0])).length < 4000 && AHEAD_MAX / AHEAD_PER_MESSAGE <= 5)

  // a hut with a door, the grass taken up for its floor
  const door = BLOCK_DATA.find(b => b?.name === 'oak_door' && PARTNER_DY[b.id] > 0)!.id
  const build = (from: number): Ahead[] => {
    const at = (dx: number, dz: number) => plotColumn(from, dx, dz)
    const t = PLOT_TURN[from]
    const out: Ahead[] = []
    const put = (dx: number, y: number, dz: number, id: number, up = true) => {
      const [x, z] = at(dx, dz)
      out.push({ x, y, z, id: turnBlock(id, t), up })
    }
    for (let dx = 0; dx < 4; dx++)
      for (let dz = 0; dz < 4; dz++) {
        put(dx, LAND_Y, dz, B.grass_block, false)
        put(dx, LAND_Y, dz, B.stone)
        if ((dx === 0 || dx === 3 || dz === 0 || dz === 3) && !(dx === 1 && dz === 3)) put(dx, LAND_Y + 1, dz, B.spruce_planks)
      }
    put(1, LAND_Y + 1, 3, door)
    return out
  }
  let wrong = 0
  let first = ''
  for (let from = 0; from < 6; from++)
    for (let to = 0; to < 6; to++) {
      const q = makeRoom(`roomM${from}${to}`)
      await q.isles.open('x', null, [], to)
      const p = q.player('x', to)
      for (const a of build(from)) {
        const b = atPlace(a, from, to)
        if (!b || !q.session.buildAhead(p, b.x, b.y, b.z, b.id, b.up)) wrong++
      }
      // as it looks from the gate: the same in every place
      let look = ''
      for (let y = LAND_Y; y < LAND_Y + 4; y++)
        for (let dx = -1; dx < 5; dx++)
          for (let dz = -1; dz < 5; dz++) {
            const [x, z] = plotColumn(to, dx, dz)
            look += `${turnBlock(q.world.getBlock(x, y, z), -PLOT_TURN[to] & 3)} `
          }
      first ||= look
      if (look !== first) wrong++
      await q.isles.closeAll()
    }
  check('a hut built ahead stands the same, from any place in any other', wrong === 0 && first.includes(String(B.spruce_planks)) && first.includes(String(door)))

  const q = makeRoom('roomN')
  await q.isles.open('x', null, [], 0)
  await q.isles.open('y', null, [], 1)
  const p = q.player('x', 0)
  const [x, z] = plotColumn(0, 3, 3)
  const [ox, oz] = plotColumn(1, 3, 3)
  const [sx, sz] = plotColumn(0, PLOT_HALF - 1, 0)
  check('nothing else is broken than what was seen there', !q.session.buildAhead(p, x, LAND_Y, z, B.stone, false) && q.world.getBlock(x, LAND_Y, z) === B.grass_block)
  check('nothing on another island', atPlace({ x: ox, y: LAND_Y + 1, z: oz, id: B.stone, up: true }, 0, 0) === null && !q.session.buildAhead(p, ox, LAND_Y + 1, oz, B.stone, true) && !q.session.buildAhead(p, ox, LAND_Y, oz, B.grass_block, false))
  check('the shore stays', !q.session.buildAhead(p, sx, LAND_Y - 1, sz, q.world.getBlock(sx, LAND_Y - 1, sz), false))
  check('no block that is no item, none in the ground', !q.session.buildAhead(p, x, LAND_Y + 1, z, 65000, true) && !q.session.buildAhead(p, x, LAND_Y + 1, z, B.air, true) && !q.session.buildAhead(p, x, LAND_Y, z, B.stone, true))
  q.session.creative = false
  check('not where blocks have to be earned', !q.session.buildAhead(p, x, LAND_Y + 1, z, B.stone, true))
  await q.isles.closeAll()
}
await rm(dir, { recursive: true, force: true })
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
