/**
 * The boat the player rows, moved here every frame (the user, 2026-12-28: boats, and everything smooth).
 *
 * The server moves boats 10 times a second and the browser draws them a little in the past, so a boat drawn
 * from its snapshots starts, turns and stops a third of a second after the stick does. The player's own is
 * stepped here by the server's own rules (server/src/sim/boats.ts boatStep) with the push that is sent to
 * it: it answers at once, and moves evenly at any frame rate.
 *
 * The server's word still counts: it says where the boat was a moment ago. That must be a place on the
 * way this boat took (`trail`, the last 1.6 s: how long a moment is does not matter). When it is not (another
 * boat in the way, a swimmer pushing), the difference is made up over a few frames; and as it glides to a
 * stop, so is any between where the two will come to rest.
 * Nothing here makes an object per frame.
 */
import { boatStep, type BoatGround } from '../../../server/src/sim/boats.ts'
import { BALANCE } from '../../../server/src/sim/content/data/balance.ts'

const TRAIL = 32
/** seconds between two places on the trail */
const TRAIL_STEP = 0.05
/** right after getting in, snapshots may still say where the boat was before it came: not listened to (s) */
const SETTLE = 0.8
/** farther off than this: put where the server says */
const LOST = 5
/** as near as this is right */
const NEAR = 0.04
/** the oars at rest this long: the server knows by now (s) */
const GLIDE_AFTER = 0.45
/** a boat nobody rows goes this many times its last step (0.1 s) farther before it stops */
const GLIDE_ON = 1 / (Math.exp(BALANCE.boats.drag * 0.1) - 1)

export default class Rowing {
  x = 0
  y = 0
  z = 0
  ry = 0
  vx = 0
  vy = 0
  vz = 0
  private trail = new Float32Array(TRAIL * 2)
  private n = 0
  private head = 0
  private trailT = 0
  /** what is still to be made up */
  private ex = 0
  private ez = 0
  /** the last snapshot, and how long it has not changed */
  private sx = NaN
  private sz = NaN
  private still = 0
  /** how long nobody has rowed */
  private idle = 0
  private age = 0

  start(x: number, y: number, z: number, ry: number) {
    this.x = x
    this.y = y
    this.z = z
    this.ry = ry
    this.vx = this.vy = this.vz = this.ex = this.ez = 0
    this.n = this.head = this.still = this.idle = this.age = this.trailT = 0
    this.sx = this.sz = NaN
  }

  step(w: BoatGround, push: readonly number[] | null, dt: number, snap: { x: number; z: number } | null) {
    if (dt <= 0) return
    this.age += dt
    this.idle = push ? 0 : this.idle + dt
    boatStep(w, this, this, push, dt)
    if ((this.trailT -= dt) <= 0) {
      this.trailT = TRAIL_STEP
      this.head = (this.head + 1) % TRAIL
      this.trail[this.head * 2] = this.x
      this.trail[this.head * 2 + 1] = this.z
      if (this.n < TRAIL) this.n++
    }
    if (snap && this.age > SETTLE) {
      if (snap.x !== this.sx || snap.z !== this.sz) {
        const mx = snap.x - this.sx
        const mz = snap.z - this.sz
        this.sx = snap.x
        this.sz = snap.z
        this.still = 0
        if (this.idle > GLIDE_AFTER && Math.abs(mx) + Math.abs(mz) < 1) {
          // gliding, there and here: the drag says how much farther each goes
          this.ex = snap.x + mx * GLIDE_ON - (this.x + this.vx / BALANCE.boats.drag)
          this.ez = snap.z + mz * GLIDE_ON - (this.z + this.vz / BALANCE.boats.drag)
        } else this.compare(snap.x, snap.z)
      } else if ((this.still += dt) > 0.6 && !push && Math.abs(this.vx) + Math.abs(this.vz) < 0.05) {
        // both at rest: in the same place
        this.ex = snap.x - this.x
        this.ez = snap.z - this.z
      }
    }
    if (this.ex === 0 && this.ez === 0) return
    if (Math.abs(this.ex) + Math.abs(this.ez) < NEAR) {
      this.ex = this.ez = 0
      return
    }
    const k = Math.min(1, dt * 3)
    const ax = this.ex * k
    const az = this.ez * k
    this.x += ax
    this.z += az
    this.ex -= ax
    this.ez -= az
    // (the way it came moves with it: what was made up is not measured again)
    for (let i = 0; i < TRAIL; i++) {
      this.trail[i * 2] += ax
      this.trail[i * 2 + 1] += az
    }
  }

  /** the server had it at (x, z) a moment ago: how far that is from the way it took here */
  private compare(x: number, z: number) {
    let bx = this.x
    let bz = this.z
    let best = (x - bx) ** 2 + (z - bz) ** 2
    // from now back along the trail, piece by piece
    let px = this.x
    let pz = this.z
    for (let k = 0; k < this.n; k++) {
      const i = ((this.head - k + TRAIL) % TRAIL) * 2
      const qx = this.trail[i]
      const qz = this.trail[i + 1]
      const dx = qx - px
      const dz = qz - pz
      const len = dx * dx + dz * dz
      const f = len > 0 ? Math.max(0, Math.min(1, ((x - px) * dx + (z - pz) * dz) / len)) : 0
      const cx = px + dx * f
      const cz = pz + dz * f
      const d = (x - cx) ** 2 + (z - cz) ** 2
      if (d < best) {
        best = d
        bx = cx
        bz = cz
      }
      px = qx
      pz = qz
    }
    if (best > LOST * LOST) {
      this.x = x
      this.z = z
      this.ex = this.ez = this.n = 0
      return
    }
    this.ex = x - bx
    this.ez = z - bz
  }
}
