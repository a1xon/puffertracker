// The sizes and shapes that the drawing and the physics have to agree on. One unit is about 8 cm.
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js'

const noise = new ImprovedNoise()
const TAU = Math.PI * 2

/** Repeatable random numbers from 0 to 1. */
export function createRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value))
export const smooth = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from))
  return t * t * (3 - 2 * t)
}

/** Pictures per second in the recorded falls. */
export const FRAME_RATE = 20

// --- The plate ---

export const PLATE_RADIUS = 1.45
/** Height of the plate where the food lies. */
export const PLATE_TOP = 0.06
const WELL_RADIUS = 1.02

/** Height of the plate's upper side at this distance from its middle. */
export function plateHeight(radius: number): number {
  if (radius > PLATE_RADIUS) return 0
  return PLATE_TOP + 0.17 * smooth(WELL_RADIUS, PLATE_RADIUS + 0.12, radius) + 0.02 * smooth(WELL_RADIUS - 0.05, WELL_RADIUS + 0.12, radius)
}

/** Where the puffers pile up, and where the Apfelmus is poured. */
export const PILE_SPOT = { x: -0.35, z: -0.22 }
export const SAUCE_SPOT = { x: 0.74, z: 0.5 }

// --- The puffers ---

/** Radius of an average puffer. */
export const PUFFER_RADIUS = 0.76

export interface PufferShape {
  /** Half the thickness in the middle. */
  half: number
  /** Distance from the middle to the edge in this direction. */
  outline: (angle: number) => number
}

/** No two shapes are alike: long ones, lobed ones, thick ones, and none of them round. */
export const PUFFER_SHAPES: PufferShape[] = Array.from({ length: 10 }, (_, index) => {
  const random = createRandom(index * 7919 + 13)
  const shift = index * 17.3 + 3.1
  const aspect = mix(1, 1.32, random())
  const turn = random() * Math.PI
  const size = mix(0.93, 1.07, random())
  return {
    half: mix(0.04, 0.057, random()),
    outline(angle) {
      const x = Math.cos(angle)
      const z = Math.sin(angle)
      const along = Math.cos(angle - turn)
      const across = Math.sin(angle - turn)
      const oval = 1 / Math.sqrt((along ** 2) / aspect + (across ** 2) * aspect)
      return PUFFER_RADIUS * size * oval * (1
        + noise.noise(x * 1.2 + shift, z * 1.2, 1.7) * 0.22
        + noise.noise(x * 2.9, z * 2.9 + shift, 4.2) * 0.15
        + noise.noise(x * 8 + shift, z * 8, 8.1) * 0.06)
    },
  }
})

/** How thick a puffer still is on the way from its middle (0) to its edge (1). */
export const thickness = (share: number) => Math.sqrt(Math.max(0, 1 - share ** 6))

// --- Bending ---

/**
 * A puffer bends in seven ways: like a bowl, like a saddle (in two directions), in three waves around the
 * edge (two directions), and like a hanging lip (two directions). Each says how far a point moves up.
 */
export const BENDS = 7

export function bendShapes(x: number, z: number, out: number[] | Float64Array): void {
  const u = x / PUFFER_RADIUS
  const v = z / PUFFER_RADIUS
  const square = u * u + v * v
  out[0] = square - 0.5
  out[1] = u * u - v * v
  out[2] = 2 * u * v
  out[3] = u * (u * u - 3 * v * v)
  out[4] = v * (3 * u * u - v * v)
  out[5] = u * (square - 0.667)
  out[6] = v * (square - 0.667)
}

/** The same in GLSL: height in x, slopes along x and z in y and z. `a` and `b` hold the seven amounts. */
export const BEND_GLSL = /* glsl */`
vec3 bendAt(vec2 at, vec4 a, vec4 b) {
  const float R = ${PUFFER_RADIUS.toFixed(4)};
  float u = at.x / R;
  float v = at.y / R;
  float s = u * u + v * v;
  float height = a.x * (s - 0.5) + a.y * (u * u - v * v) + a.z * 2.0 * u * v
    + a.w * u * (u * u - 3.0 * v * v) + b.x * v * (3.0 * u * u - v * v) + b.y * u * (s - 0.667) + b.z * v * (s - 0.667);
  float alongU = 2.0 * u * (a.x + a.y) + 2.0 * v * a.z
    + a.w * 3.0 * (u * u - v * v) + b.x * 6.0 * u * v + b.y * (s - 0.667 + 2.0 * u * u) + b.z * 2.0 * u * v;
  float alongV = 2.0 * v * (a.x - a.y) + 2.0 * u * a.z
    - a.w * 6.0 * u * v + b.x * 3.0 * (u * u - v * v) + b.y * 2.0 * u * v + b.z * (s - 0.667 + 2.0 * v * v);
  return vec3(height, alongU / R, alongV / R);
}
`

/** Height and slopes of a bent puffer, the same sum as in `BEND_GLSL`. The seven amounts start at `from`. */
export function bendAt(x: number, z: number, c: ArrayLike<number>, from: number, out: Float64Array): void {
  const u = x / PUFFER_RADIUS
  const v = z / PUFFER_RADIUS
  const uu = u * u
  const vv = v * v
  const uv = u * v
  const s = uu + vv
  const c0 = c[from + 0]!
  const c1 = c[from + 1]!
  const c2 = c[from + 2]!
  const c3 = c[from + 3]!
  const c4 = c[from + 4]!
  const c5 = c[from + 5]!
  const c6 = c[from + 6]!
  out[0] = c0 * (s - 0.5) + c1 * (uu - vv) + c2 * 2 * uv + c3 * u * (uu - 3 * vv) + c4 * v * (3 * uu - vv)
    + c5 * u * (s - 0.667) + c6 * v * (s - 0.667)
  out[1] = (2 * u * (c0 + c1) + 2 * v * c2 + 3 * c3 * (uu - vv) + 6 * c4 * uv + c5 * (s - 0.667 + 2 * uu) + 2 * c6 * uv) / PUFFER_RADIUS
  out[2] = (2 * v * (c0 - c1) + 2 * u * c2 - 6 * c3 * uv + 3 * c4 * (uu - vv) + 2 * c5 * uv + c6 * (s - 0.667 + 2 * vv)) / PUFFER_RADIUS
}

export { TAU, noise }
