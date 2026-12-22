// Puffers falling onto a plate and onto each other. Every puffer is a disc that can move, turn and bend,
// and springs back: position-based dynamics on those 6 + 7 freedoms, in very small time steps.
// This only runs in `npm run piles`. The display plays back what comes out.
import {
  BENDS, FRAME_RATE, PILE_SPOT, PLATE_RADIUS, PUFFER_RADIUS, PUFFER_SHAPES, SAUCE_SPOT, TAU,
  bendAt, bendShapes, clamp, createRandom, mix, plateHeight, thickness,
} from './shapes.ts'

const STEPS_PER_SECOND = 480
const STEP = 1 / STEPS_PER_SECOND
const ROUNDS = 2
const STEPS_PER_FRAME = Math.round(1 / STEP / FRAME_RATE)
const GRAVITY = 26
const FRICTION = 0.62
const PLATE_FRICTION = 0.5
/** How fast each bend swings back, in radians per second, and how much of the swing is lost. */
const SPRING = [15, 13, 13, 24, 24, 27, 27]
const SPRING_LOSS = 0.7
const MAX_BEND = 0.17
/** Contact is a little closer than the thickness, because crisp shreds give way. */
const SQUEEZE = 0.86
/** Food does not bounce: puffers that overlap drift apart no faster than this. */
const PART_SPEED = 0.7
/** Fat and crumbs brake a puffer that touches something. */
const STICKY = 7
/** Slower puffers fall asleep, and only a harder hit wakes them. */
const SLEEP_SPEED = 0.22
const WAKE_SPEED = 0.7
/** Others only feel that a puffer was hit once it has moved this far. */
const PUSHED = 0.07
/** Smaller moves of a puffer that was already lying there are dropped. */
const STILL = 0.012

const RINGS = [[0, 1], [0.34, 6], [0.66, 12], [0.95, 20]] as const
const OUTLINE_STEPS = 128

/** Place, rotation and the seven bends of one puffer: x y z, qx qy qz qw, c0…c6. */
export type Pose = Float64Array
export const POSE_SIZE = 7 + BENDS

interface Points {
  x: number[]
  z: number[]
  bends: Float64Array[]
  half: number[]
  outline: Float64Array
}

const POINTS: Points[] = PUFFER_SHAPES.map((shape) => {
  const points: Points = { x: [], z: [], bends: [], half: [], outline: Float64Array.from({ length: OUTLINE_STEPS + 1 }, (_, i) => shape.outline(i / OUTLINE_STEPS * TAU)) }
  for (const [share, count] of RINGS) {
    for (let index = 0; index < count; index++) {
      const angle = (index + share) / count * TAU
      const radius = share * shape.outline(angle)
      const bends = new Float64Array(BENDS)
      points.x.push(Math.cos(angle) * radius)
      points.z.push(Math.sin(angle) * radius)
      bendShapes(points.x.at(-1)!, points.z.at(-1)!, bends)
      points.bends.push(bends)
      points.half.push(shape.half * thickness(share))
    }
  }
  return points
})

/** Average square of each bend over the disc, which is how heavy it feels. */
const BEND_WEIGHT = [0.0833, 0.1667, 0.1667, 0.125, 0.125, 0.0139 * 2, 0.0139 * 2]

export class Body {
  pose: Pose = new Float64Array(POSE_SIZE)
  before: Pose = new Float64Array(POSE_SIZE)
  rest = new Float64Array(BENDS)
  turn = new Float64Array(9)
  turnBefore = new Float64Array(9)
  speed = new Float64Array(3)
  spin = new Float64Array(3)
  bendSpeed = new Float64Array(BENDS)
  isAwake = true
  isTouching = false
  /** Speed of its fastest part, and for how many steps it has hardly moved. */
  pace = 0
  quiet = 0
  shape: number
  size: number
  /** Counts up: a later puffer fell onto the earlier ones. */
  order: number
  points: Points
  half: number
  /** The points in the room, and the box around them. Only for a quick look at who can touch whom. */
  places: Float64Array
  box = new Float64Array(6)
  invMass: number
  invFlat: number
  invRound: number
  reach: number

  constructor(shape: number, size: number, order: number) {
    this.shape = shape
    this.size = size
    this.order = order
    this.points = POINTS[shape]!
    this.half = PUFFER_SHAPES[shape]!.half * size
    this.invMass = 1 / size ** 2
    const square = (PUFFER_RADIUS * size) ** 2
    this.invFlat = this.invMass / (0.25 * square)
    this.invRound = this.invMass / (0.5 * square)
    this.reach = Math.max(...this.points.outline) * size + 0.05
    this.places = new Float64Array(this.points.x.length * 3)
    this.pose[6] = 1
    this.refresh()
  }

  refresh() {
    rotation(this.pose, this.turn)
  }

  measure() {
    const { points, places, box } = this
    box[0] = box[1] = box[2] = Infinity
    box[3] = box[4] = box[5] = -Infinity
    for (let k = 0; k < points.x.length; k++) {
      locate(this, points.x[k]!, points.z[k]!, false, spot)
      for (let i = 0; i < 3; i++) {
        const value = spot[i]!
        places[k * 3 + i] = value
        if (value < box[i]!) box[i] = value
        if (value > box[i + 3]!) box[i + 3] = value
      }
    }
  }
}

function rotation(pose: Pose, out: Float64Array) {
  const x = pose[3]!
  const y = pose[4]!
  const z = pose[5]!
  const w = pose[6]!
  out[0] = 1 - 2 * (y * y + z * z)
  out[1] = 2 * (x * y - z * w)
  out[2] = 2 * (x * z + y * w)
  out[3] = 2 * (x * y + z * w)
  out[4] = 1 - 2 * (x * x + z * z)
  out[5] = 2 * (y * z - x * w)
  out[6] = 2 * (x * z - y * w)
  out[7] = 2 * (y * z + x * w)
  out[8] = 1 - 2 * (x * x + y * y)
}

function rotate(pose: Pose, x: number, y: number, z: number) {
  const qx = pose[3]!
  const qy = pose[4]!
  const qz = pose[5]!
  const qw = pose[6]!
  const a = qx + 0.5 * (x * qw + y * qz - z * qy)
  const b = qy + 0.5 * (y * qw + z * qx - x * qz)
  const c = qz + 0.5 * (z * qw + x * qy - y * qx)
  const d = qw - 0.5 * (x * qx + y * qy + z * qz)
  const length = Math.sqrt(a * a + b * b + c * c + d * d)
  pose[3] = a / length
  pose[4] = b / length
  pose[5] = c / length
  pose[6] = d / length
}

/** How easily a body gives way at a point (offset r, bends b) in direction n. */
function yielding(body: Body, rx: number, ry: number, rz: number, bends: ArrayLike<number>, nx: number, ny: number, nz: number): number {
  if (!body.isAwake) return 0
  const m = body.turn
  const tx = ry * nz - rz * ny
  const ty = rz * nx - rx * nz
  const tz = rx * ny - ry * nx
  const lx = m[0]! * tx + m[3]! * ty + m[6]! * tz
  const ly = m[1]! * tx + m[4]! * ty + m[7]! * tz
  const lz = m[2]! * tx + m[5]! * ty + m[8]! * tz
  const up = m[1]! * nx + m[4]! * ny + m[7]! * nz
  let sum = body.invMass + (lx * lx + lz * lz) * body.invFlat + ly * ly * body.invRound
  for (let i = 0; i < BENDS; i++) sum += (bends[i]! * up) ** 2 * body.invMass / BEND_WEIGHT[i]!
  return sum
}

function push(body: Body, amount: number, rx: number, ry: number, rz: number, bends: ArrayLike<number>, nx: number, ny: number, nz: number) {
  if (!body.isAwake) return
  const m = body.turn
  const { pose } = body
  const tx = (ry * nz - rz * ny) * amount
  const ty = (rz * nx - rx * nz) * amount
  const tz = (rx * ny - ry * nx) * amount
  const lx = (m[0]! * tx + m[3]! * ty + m[6]! * tz) * body.invFlat
  const ly = (m[1]! * tx + m[4]! * ty + m[7]! * tz) * body.invRound
  const lz = (m[2]! * tx + m[5]! * ty + m[8]! * tz) * body.invFlat
  const up = m[1]! * nx + m[4]! * ny + m[7]! * nz
  for (let i = 0; i < BENDS; i++) {
    pose[7 + i] = clamp(pose[7 + i]! + amount * bends[i]! * up * body.invMass / (BEND_WEIGHT[i]! * body.size), -MAX_BEND, MAX_BEND)
  }
  pose[0]! += amount * nx * body.invMass
  pose[1]! += amount * ny * body.invMass
  pose[2]! += amount * nz * body.invMass
  rotate(pose, m[0]! * lx + m[1]! * ly + m[2]! * lz, m[3]! * lx + m[4]! * ly + m[5]! * lz, m[6]! * lx + m[7]! * ly + m[8]! * lz)
  body.refresh()
}

const spot = new Float64Array(3)
const spotBefore = new Float64Array(3)
const surface = new Float64Array(3)
const nearBends = new Float64Array(BENDS)

/** Where a point of the middle layer of a body is now, or was before this step. */
function locate(body: Body, x: number, z: number, isBefore: boolean, out: Float64Array) {
  const pose = isBefore ? body.before : body.pose
  const m = isBefore ? body.turnBefore : body.turn
  bendAt(x, z, pose, 7, surface)
  const a = x * body.size
  const b = surface[0]! * body.size
  const c = z * body.size
  out[0] = pose[0]! + m[0]! * a + m[1]! * b + m[2]! * c
  out[1] = pose[1]! + m[3]! * a + m[4]! * b + m[5]! * c
  out[2] = pose[2]! + m[6]! * a + m[7]! * b + m[8]! * c
}

const NO_BENDS = new Float64Array(BENDS)

function touchPlate(body: Body, k: number) {
  const { points } = body
  locate(body, points.x[k]!, points.z[k]!, false, spot)
  const px = spot[0]!
  const py = spot[1]!
  const pz = spot[2]!
  if (py > 0.4) return
  const radius = Math.sqrt(px * px + pz * pz)
  const ground = plateHeight(radius)
  const depth = ground + points.half[k]! * body.size * SQUEEZE - py
  if (depth <= 0) return
  const slope = radius > PLATE_RADIUS ? 0 : (plateHeight(radius + 0.01) - plateHeight(Math.max(0, radius - 0.01))) / 0.02
  const length = Math.hypot(1, slope)
  const nx = -slope * px / (radius || 1) / length
  const ny = 1 / length
  const nz = -slope * pz / (radius || 1) / length
  resolve(body, k, null, NO_BENDS, 0, 0, depth * ny, px, py, pz, nx, ny, nz, PLATE_FRICTION)
}

/** One point of body A against the curved surface of body B. */
function touchBody(a: Body, k: number, b: Body): boolean {
  locate(a, a.points.x[k]!, a.points.z[k]!, false, spot)
  const px = spot[0]!
  const py = spot[1]!
  const pz = spot[2]!
  const dx = px - b.pose[0]!
  const dy = py - b.pose[1]!
  const dz = pz - b.pose[2]!
  const m = b.turn
  const qx = (m[0]! * dx + m[3]! * dy + m[6]! * dz) / b.size
  const qz = (m[2]! * dx + m[5]! * dy + m[8]! * dz) / b.size
  const distance = Math.sqrt(qx * qx + qz * qz)
  if (distance * b.size > b.reach) return false
  let turn = Math.atan2(qz, qx) / TAU
  if (turn < 0) turn += 1
  const step = turn * OUTLINE_STEPS
  const low = Math.min(OUTLINE_STEPS - 1, Math.floor(step))
  const share = distance / mix(b.points.outline[low]!, b.points.outline[low + 1]!, step - low)
  if (share >= 1) return false

  const qy = (m[1]! * dx + m[4]! * dy + m[7]! * dz) / b.size
  bendAt(qx, qz, b.pose, 7, surface)
  const length = Math.sqrt(1 + surface[1]! ** 2 + surface[2]! ** 2)
  const height = (qy - surface[0]!) * b.size / length
  const room = (a.points.half[k]! * a.size + b.half * thickness(share)) * SQUEEZE
  // The one that came later lies on top, unless it has clearly slipped under.
  const side = a.order > b.order ? (height > -room * 0.6 ? 1 : -1) : (height < room * 0.6 ? -1 : 1)
  const depth = room - side * height
  if (depth <= 0) return false

  const lx = -surface[1]! / length * side
  const ly = side / length
  const lz = -surface[2]! / length * side
  const nx = m[0]! * lx + m[1]! * ly + m[2]! * lz
  const ny = m[3]! * lx + m[4]! * ly + m[5]! * lz
  const nz = m[6]! * lx + m[7]! * ly + m[8]! * lz
  bendShapes(qx, qz, nearBends)
  resolve(a, k, b, nearBends, qx, qz, depth, px, py, pz, nx, ny, nz, FRICTION)
  return true
}

const moved = new Float64Array(3)

/** How far a point of A has moved past B within this step. */
function slide(a: Body, k: number, b: Body | null, qx: number, qz: number) {
  locate(a, a.points.x[k]!, a.points.z[k]!, false, spot)
  locate(a, a.points.x[k]!, a.points.z[k]!, true, spotBefore)
  for (let i = 0; i < 3; i++) moved[i] = spot[i]! - spotBefore[i]!
  if (!b?.isAwake) return
  locate(b, qx, qz, false, spot)
  locate(b, qx, qz, true, spotBefore)
  for (let i = 0; i < 3; i++) moved[i]! -= spot[i]! - spotBefore[i]!
}

function resolve(
  a: Body, k: number, b: Body | null, bBends: Float64Array, qx: number, qz: number,
  depth: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number, friction: number,
) {
  const aBends = a.points.bends[k]!
  const ax = px - a.pose[0]!
  const ay = py - a.pose[1]!
  const az = pz - a.pose[2]!
  const bx = b ? px - b.pose[0]! : 0
  const by = b ? py - b.pose[1]! : 0
  const bz = b ? pz - b.pose[2]! : 0
  a.isTouching = true
  if (b) b.isTouching = true
  slide(a, k, b, qx, qz)
  const approach = Math.max(0, -(moved[0]! * nx + moved[1]! * ny + moved[2]! * nz))
  depth = Math.min(depth, approach + PART_SPEED * STEP)
  const total = yielding(a, ax, ay, az, aBends, nx, ny, nz) + (b ? yielding(b, bx, by, bz, bBends, nx, ny, nz) : 0)
  if (total === 0) return
  const amount = depth / total
  push(a, amount, ax, ay, az, aBends, nx, ny, nz)
  if (b) push(b, -amount, bx, by, bz, bBends, nx, ny, nz)

  // Friction takes back the sliding of this step, as far as the pressure allows.
  slide(a, k, b, qx, qz)
  let mx = moved[0]!
  let my = moved[1]!
  let mz = moved[2]!
  const along = mx * nx + my * ny + mz * nz
  mx -= along * nx
  my -= along * ny
  mz -= along * nz
  const slid = Math.sqrt(mx * mx + my * my + mz * mz)
  if (slid < 1e-9) return
  mx /= slid
  my /= slid
  mz /= slid
  const grip = yielding(a, ax, ay, az, aBends, mx, my, mz) + (b ? yielding(b, bx, by, bz, bBends, mx, my, mz) : 0)
  const back = Math.min(slid / grip, friction * amount)
  push(a, -back, ax, ay, az, aBends, mx, my, mz)
  if (b) push(b, back, bx, by, bz, bBends, mx, my, mz)
}

/** Thickness of two puffers, and what they can move within one step. */
const MARGIN = 0.17

function isNear(a: Body, b: Body): boolean {
  for (let i = 0; i < 3; i++) if (a.box[i]! > b.box[i + 3]! + MARGIN || b.box[i]! > a.box[i + 3]! + MARGIN) return false
  return true
}

function isInBox(body: Body, k: number, other: Body): boolean {
  const { places } = body
  const { box } = other
  for (let i = 0; i < 3; i++) {
    const value = places[k * 3 + i]!
    if (value < box[i]! - MARGIN || value > box[i + 3]! + MARGIN) return false
  }
  return true
}

function moveBody(body: Body, calmDown: number) {
  const calm = calmDown + (body.isTouching ? STICKY : 0)
  body.isTouching = false
  const { pose, before, speed, spin, bendSpeed, rest } = body
  before.set(pose)
  body.turnBefore.set(body.turn)
  speed[1]! -= GRAVITY * STEP
  for (let i = 0; i < 3; i++) {
    speed[i]! *= 1 - (0.25 + calm) * STEP
    spin[i]! *= 1 - (1.2 + calm) * STEP
    pose[i]! += speed[i]! * STEP
  }
  rotate(pose, spin[0]! * STEP, spin[1]! * STEP, spin[2]! * STEP)
  for (let i = 0; i < BENDS; i++) {
    const swing = SPRING[i]!
    bendSpeed[i]! += (-(swing ** 2) * (pose[7 + i]! - rest[i]!) - (2 * SPRING_LOSS * swing + calm) * bendSpeed[i]!) * STEP
    pose[7 + i] = clamp(pose[7 + i]! + bendSpeed[i]! * STEP, -MAX_BEND, MAX_BEND)
  }
  body.refresh()
}

function measureSpeed(body: Body) {
  const { pose, before, speed, spin, bendSpeed } = body
  for (let i = 0; i < 3; i++) speed[i] = (pose[i]! - before[i]!) / STEP
  const ax = pose[3]!
  const ay = pose[4]!
  const az = pose[5]!
  const aw = pose[6]!
  const bx = -before[3]!
  const by = -before[4]!
  const bz = -before[5]!
  const bw = before[6]!
  const w = aw * bw - ax * bx - ay * by - az * bz
  const sign = (w < 0 ? -2 : 2) / STEP
  spin[0] = (aw * bx + ax * bw + ay * bz - az * by) * sign
  spin[1] = (aw * by - ax * bz + ay * bw + az * bx) * sign
  spin[2] = (aw * bz + ax * by - ay * bx + az * bw) * sign
  let bend = 0
  for (let i = 0; i < BENDS; i++) {
    bendSpeed[i] = (pose[7 + i]! - before[7 + i]!) / STEP
    bend += Math.abs(bendSpeed[i]!)
  }
  body.pace = Math.hypot(speed[0]!, speed[1]!, speed[2]!) + Math.hypot(spin[0]!, spin[1]!, spin[2]!) * PUFFER_RADIUS + bend * 0.5
}

function sleep(body: Body) {
  body.isAwake = false
  body.pace = 0
  body.quiet = 0
  body.speed.fill(0)
  body.spin.fill(0)
  body.bendSpeed.fill(0)
  body.before.set(body.pose)
  body.turnBefore.set(body.turn)
}

/** How far the edge of a puffer has moved at most between two poses. */
export function poseDistance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const dot = Math.abs(a[3]! * b[3]! + a[4]! * b[4]! + a[5]! * b[5]! + a[6]! * b[6]!)
  let bend = 0
  for (let i = 7; i < POSE_SIZE; i++) bend += Math.abs(a[i]! - b[i]!)
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) + 2 * Math.acos(Math.min(1, dot)) * PUFFER_RADIUS + bend * 0.5
}

export interface Drop {
  shape: number
  size: number
  /** Which puffers move, the new one included. */
  moving: number[]
  /** For every moving puffer its pose at every frame. */
  frames: Pose[][]
}

/** Drops one more puffer and lets everything come to rest. Changes `bodies`. */
export function dropPuffer(bodies: Body[], body: Body): Drop {
  for (const other of bodies) {
    sleep(other)
    other.measure()
  }
  const starts = bodies.map(other => other.pose.slice())
  bodies.push(body)
  starts.push(body.pose.slice())
  const frames: Pose[][] = bodies.map(other => [other.pose.slice()])
  for (let step = 1; step <= STEPS_PER_SECOND * 1.8; step++) {
    const time = step * STEP
    // After a moment the pile is calmed down, the way soft food settles.
    const calm = time < 0.8 ? 0 : (time - 0.8) * 30
    const awake = bodies.filter(other => other.isAwake)
    for (const other of awake) {
      moveBody(other, calm)
      other.measure()
    }

    const pairs: [Body, Body][] = []
    for (const a of awake) {
      for (const b of bodies) {
        if (a !== b && (!b.isAwake || a.order > b.order) && isNear(a, b)) pairs.push([a, b])
      }
    }
    for (let round = 0; round < ROUNDS; round++) {
      for (const [a, b] of pairs) {
        let isTouching = false
        for (let k = 0; k < a.points.x.length; k++) isTouching = (isInBox(a, k, b) && touchBody(a, k, b)) || isTouching
        for (let k = 0; k < b.points.x.length; k++) isTouching = (isInBox(b, k, a) && touchBody(b, k, a)) || isTouching
        // A puffer that is hit, or whose neighbour slips away, joins in.
        if (!b.isAwake && isTouching && a.pace > WAKE_SPEED && (a === body || poseDistance(a.pose, starts[a.order]!) > PUSHED)) b.isAwake = true
      }
      for (const a of awake) for (let k = 0; k < a.points.x.length; k++) touchPlate(a, k)
    }
    for (const other of awake) {
      measureSpeed(other)
      other.quiet = other.pace < SLEEP_SPEED && other.isTouching ? other.quiet + 1 : 0
      if (other.quiet > 16) sleep(other)
    }
    if (step % STEPS_PER_FRAME === 0) bodies.forEach((other, index) => frames[index]!.push(other.pose.slice()))
    if (!bodies.some(other => other.isAwake)) break
  }

  // Tiny shifts would cost space and nobody would see them.
  const moving = bodies.map((_, index) => index).filter(index =>
    index === bodies.length - 1 || frames[index]!.some(pose => poseDistance(pose, starts[index]!) > STILL))
  for (const [index, other] of bodies.entries()) {
    if (!moving.includes(index)) other.pose.set(starts[index]!)
    other.refresh()
  }
  // Cut off the end, where nothing visible happens any more.
  let length = frames[0]!.length
  const isDone = (at: number) => moving.every(index => poseDistance(frames[index]![at]!, bodies[index]!.pose) < 0.006)
  while (length > 2 && isDone(length - 2)) length--
  for (const index of moving) {
    frames[index]!.length = length
    frames[index]![length - 1] = bodies[index]!.pose.slice()
  }
  return { shape: body.shape, size: body.size, moving, frames: moving.map(index => frames[index]!) }
}

const topOf = (bodies: Body[]) => Math.max(plateHeight(0), ...bodies.map(body => body.pose[1]! + body.half))

/** How bad the pile looks: puffers over the edge, on their side, or in the Apfelmus. 0 is good. */
function faults(bodies: Body[], drop: Drop): number {
  let sum = Math.max(0, drop.moving.length - 9) * 0.2
  for (const body of bodies) {
    if (body.turn[4]! < 0.72) sum += 3
    let isInSauce = 0
    for (let k = 0; k < body.points.x.length; k++) {
      locate(body, body.points.x[k]!, body.points.z[k]!, false, spot)
      const radius = Math.hypot(spot[0]!, spot[2]!)
      if (radius > PLATE_RADIUS - 0.04) sum += (radius - PLATE_RADIUS + 0.04) * 4 + 0.05
      if (Math.hypot(spot[0]! - SAUCE_SPOT.x, spot[2]! - SAUCE_SPOT.z) < 0.5) isInSauce++
    }
    sum += isInSauce * 0.06
  }
  return sum
}

/** Across the plate, seen from the Apfelmus. */
const ACROSS = { x: -0.55, z: 0.84 }

/** Where the next puffer is thrown. Heaps come in four kinds: tower, wide heap, fan, and two stacks. */
function aimAt(kind: number, order: number, random: () => number) {
  const angle = random() * TAU
  const loose = Math.sqrt(random()) * [0.13, 0.5, 0.12, 0.13][kind]!
  // The fan goes to and fro in steps, the two stacks take turns.
  const step = order % 8
  const along = kind === 2 ? ((step < 5 ? step : 8 - step) / 4 - 0.5) * 0.95 : kind === 3 ? (order % 2 - 0.5) * 0.86 : 0
  return {
    x: PILE_SPOT.x + ACROSS.x * along + Math.cos(angle) * loose,
    z: PILE_SPOT.z + ACROSS.z * along + Math.sin(angle) * loose,
  }
}

/** Builds one pile, puffer by puffer. Of a few throws per puffer it keeps the first good one. */
export function buildPile(seed: number, count: number, throws = 4): Drop[] {
  const random = createRandom(seed * 104729 + 71)
  let bodies: Body[] = []
  const drops: Drop[] = []
  let faultsSoFar = 0
  for (let order = 0; order < count; order++) {
    let best: { bodies: Body[], drop: Drop, faults: number } | null = null
    const shape = Math.floor(random() * PUFFER_SHAPES.length)
    const size = mix(0.76, 1.2, random() ** 1.2)
    for (let attempt = 0; attempt < throws; attempt++) {
      const copies = bodies.map(cloneBody)
      const body = new Body(shape, size, order)
      const spot = aimAt(seed % 4, order, random)
      body.pose[0] = spot.x
      body.pose[1] = topOf(copies) + 1.9
      body.pose[2] = spot.z
      rotate(body.pose, 0, random() * 6, 0)
      rotate(body.pose, (random() - 0.5) * 0.9, 0, (random() - 0.5) * 0.9)
      body.refresh()
      for (let i = 0; i < BENDS; i++) body.rest[i] = (random() - 0.5) * (i < 3 ? 0.075 : 0.035)
      body.pose.set(body.rest, 7)
      body.speed[1] = -2.2
      body.spin.set([(random() - 0.5) * 3, (random() - 0.5) * 4, (random() - 0.5) * 3])
      const drop = dropPuffer(copies, body)
      const result = { bodies: copies, drop, faults: faults(copies, drop) }
      if (!best || result.faults < best.faults) best = result
      if (best.faults < faultsSoFar + 0.03) break
    }
    bodies = best!.bodies
    faultsSoFar = best!.faults
    drops.push(best!.drop)
  }
  return drops
}

function cloneBody(body: Body): Body {
  const copy = new Body(body.shape, body.size, body.order)
  copy.pose.set(body.pose)
  copy.rest.set(body.rest)
  copy.refresh()
  return copy
}
