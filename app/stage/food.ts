// The food on the 3D table, built from code. One unit is the radius of a puffer.
import { BufferGeometry, Color, Float32BufferAttribute, LatheGeometry, Vector2 } from 'three'
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js'

export const PUFFER_HEIGHT = 0.25
/** Room between two puffers, filled with Apfelmus. */
export const MASH_HEIGHT = 0.1
export const PLATE_RADIUS = 1.6
/** Height of the plate where the first puffer lies. */
export const PLATE_TOP = 0.07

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

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (value: number) => Math.min(1, Math.max(0, value))
const smooth = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from))
  return t * t * (3 - 2 * t)
}

const RAW = new Color('#f3c566')
const GOLD = new Color('#d98f2b')
const BROWN = new Color('#9c5316')
const CRUST = new Color('#55260a')

/** From barely fried (0) to nearly burnt (1). */
function friedColor(amount: number, target = new Color()): Color {
  const t = clamp(amount)
  if (t < 0.35) return target.lerpColors(RAW, GOLD, t / 0.35)
  if (t < 0.7) return target.lerpColors(GOLD, BROWN, (t - 0.35) / 0.35)
  return target.lerpColors(BROWN, CRUST, (t - 0.7) / 0.3)
}

/** Collects triangles that share one geometry. */
class MeshBuilder {
  positions: number[] = []
  colors: number[] = []
  indices: number[] = []

  vertex(x: number, y: number, z: number, color: Color): number {
    this.positions.push(x, y, z)
    this.colors.push(color.r, color.g, color.b)
    return this.positions.length / 3 - 1
  }

  /** Joins rows of vertices that all have the same length. */
  grid(first: number, rows: number, columns: number, closed: boolean) {
    for (let row = 0; row < rows - 1; row++) {
      for (let column = 0; column < (closed ? columns : columns - 1); column++) {
        const next = (column + 1) % columns
        const a = first + row * columns + column
        const b = first + row * columns + next
        const c = a + columns
        const d = b + columns
        this.indices.push(a, b, c, b, d, c)
      }
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    return geometry
  }
}

/**
 * A handful of grated potato, pressed flat and fried: a lumpy patty with loose strands on top
 * and a ragged, darker edge. `buried` leaves out what a puffer on top would hide.
 */
export function createPuffer(seed: number, buried: boolean): BufferGeometry {
  const random = createRandom(seed)
  const shift = seed * 17.3
  const half = PUFFER_HEIGHT / 2

  const outline = (angle: number) => {
    const x = Math.cos(angle)
    const z = Math.sin(angle)
    return 0.93
      + noise.noise(x * 1.1 + shift, z * 1.1, 1.7) * 0.13
      + noise.noise(x * 3.6, z * 3.6 + shift, 4.2) * 0.09
      + noise.noise(x * 11 + shift, z * 11, 8.1) * 0.05
  }
  const lumps = (x: number, z: number) =>
    noise.noise(x * 2.6 + shift, z * 2.6, 0.5) * 0.075 + noise.noise(x * 8, z * 8 + shift, 3.3) * 0.04
  const top = (x: number, z: number) => {
    const share = Math.hypot(x, z) / outline(Math.atan2(z, x))
    if (share >= 1) return -(share - 1) * 0.45
    const flat = Math.sqrt(1 - share ** 6)
    return half * flat + lumps(x, z) * (1 - share ** 8)
  }
  const fried = (x: number, z: number) => {
    const share = Math.hypot(x, z) / outline(Math.atan2(z, x))
    return 0.36 + noise.noise(x * 1.7, z * 1.7 + shift, 6.6) * 0.42 + noise.noise(x * 7 + shift, z * 7, 2.1) * 0.2 + smooth(0.62, 1.02, share) * 0.42
  }

  const mesh = new MeshBuilder()
  const color = new Color()

  // The patty: rings from the middle of the top over the edge to the middle of the underside.
  const columns = buried ? 60 : 84
  const topRings = buried ? 12 : 20
  const bottomRings = 6
  for (let ring = 0; ring <= topRings + bottomRings; ring++) {
    const isTop = ring <= topRings
    const share = isTop ? (ring / topRings) ** 0.8 : 1 - (ring - topRings) / bottomRings
    for (let column = 0; column < columns; column++) {
      const angle = column / columns * TAU
      const radius = outline(angle) * Math.min(share, 0.999)
      const x = Math.cos(angle) * radius
      const z = Math.sin(angle) * radius
      const y = isTop ? top(x, z) : -half * 0.85 * Math.sqrt(1 - share ** 6)
      mesh.vertex(x, y, z, friedColor(isTop ? fried(x, z) + 0.06 : 0.86, color))
    }
  }
  mesh.grid(0, topRings + bottomRings + 1, columns, true)

  // Loose strands of potato.
  function strand(x: number, z: number, direction: number, length: number, width: number, lift: number, amount: number) {
    const steps = buried ? 5 : 7
    const sides = buried ? 4 : 5
    const bend = (random() - 0.5) * 2.6
    const first = mesh.positions.length / 3
    let px = x
    let pz = z
    for (let step = 0; step < steps; step++) {
      const t = step / (steps - 1)
      const heading = direction + bend * (t - 0.5)
      if (step > 0) {
        px += Math.cos(heading) * length / (steps - 1)
        pz += Math.sin(heading) * length / (steps - 1)
      }
      const arch = Math.sin(t * Math.PI)
      const thickness = width * (0.6 + 0.4 * arch ** 0.4)
      const y = top(px, pz) + lift * arch - width * 0.55 * (1 - arch)
      const share = Math.hypot(px, pz) / outline(Math.atan2(pz, px))
      friedColor(amount + smooth(0.8, 1.12, share) * 0.4 + (1 - arch) * 0.12, color)
      for (let side = 0; side < sides; side++) {
        const around = -side / sides * TAU
        const across = Math.cos(around) * thickness
        mesh.vertex(px - Math.sin(heading) * across, y + Math.sin(around) * thickness * 0.75, pz + Math.cos(heading) * across, color)
      }
    }
    mesh.grid(first, steps, sides, true)
  }

  for (let index = 0; index < 210; index++) {
    const angle = random() * TAU
    const share = Math.sqrt(random()) * 0.95
    const direction = angle + Math.PI / 2 + (random() - 0.5) * 2.6
    // Near the edge only short ends reach past the patty.
    const length = mix(0.16, 0.42, random()) * (1 - 0.5 * smooth(0.65, 0.95, share))
    const width = mix(0.024, 0.042, random())
    const lift = mix(0, 0.026, random())
    const spot = [Math.cos(angle) * share * outline(angle), Math.sin(angle) * share * outline(angle)] as const
    const amount = fried(...spot) - 0.2 + (random() - 0.5) * 0.36
    if (!buried || share > 0.72) strand(...spot, direction, length, width, lift, amount)
  }
  // Ends that stick out of the edge and turn crisp first.
  for (let index = 0; index < 46; index++) {
    const angle = (index + random()) / 46 * TAU
    const share = mix(0.84, 0.94, random())
    const direction = angle + (random() < 0.5 ? 1 : -1) * mix(0.6, 1.5, random())
    strand(
      Math.cos(angle) * share * outline(angle), Math.sin(angle) * share * outline(angle),
      direction, mix(0.09, 0.18, random()), mix(0.026, 0.042, random()), mix(0, 0.012, random()), mix(0.25, 0.6, random()),
    )
  }
  return mesh.build()
}

const MASH = new Color('#ecd98f')
const MASH_DARK = new Color('#cfae55')

/** One large spoon of Apfelmus: a soft heap when it lies on top, or pressed flat by the next puffer. */
export function createMash(seed: number, pressed: boolean): BufferGeometry {
  const random = createRandom(seed * 91 + 5)
  const shift = seed * 9.1
  const turn = random() * TAU
  const drips = Array.from({ length: pressed ? 3 : 1 }, () => ({ angle: random() * TAU, size: mix(0.14, 0.3, random()), width: mix(0.3, 0.5, random()) }))

  const outline = (angle: number) => {
    const x = Math.cos(angle)
    const z = Math.sin(angle)
    let radius = (pressed ? 0.8 : 0.54) + noise.noise(x * 0.9 + shift, z * 0.9, 2.2) * 0.14 + noise.noise(x * 2.2, z * 2.2 + shift, 5.1) * 0.03
    for (const drip of drips) {
      const away = Math.abs(((angle - drip.angle + Math.PI * 3) % TAU) - Math.PI)
      radius += drip.size * Math.exp(-((away / drip.width) ** 2))
    }
    return radius
  }

  const mesh = new MeshBuilder()
  const color = new Color()
  const rings = 26
  const columns = 72
  for (let ring = 0; ring <= rings; ring++) {
    const share = (ring / rings) ** 0.85
    for (let column = 0; column < columns; column++) {
      const angle = column / columns * TAU
      const radius = outline(angle) * share
      const x = Math.cos(angle) * radius
      const z = Math.sin(angle) * radius
      const grain = noise.noise(x * 9 + shift, z * 9, 1.1) * 0.02 + noise.noise(x * 22, z * 22 + shift, 7.7) * 0.012
      const edge = Math.sqrt(Math.max(0, 1 - share ** 4))
      let y: number
      if (pressed) {
        y = MASH_HEIGHT * 0.62 * edge
      } else {
        // The spoon leaves a groove that winds towards the middle.
        const groove = Math.sin(angle - turn + share * 7.5) * 0.045 * smooth(0.05, 0.35, share) * (1 - share ** 3)
        y = 0.27 * edge * (1 - 0.42 * share ** 1.3) + groove
      }
      y += grain * edge
      // What reaches past the puffer runs down its side.
      y -= smooth(0.86, 1.2, radius) * 0.24
      mesh.vertex(x, y, z, color.lerpColors(MASH, MASH_DARK, clamp(0.25 - grain * 9 + share ** 6 * 0.35)))
    }
  }
  mesh.grid(0, rings + 1, columns, true)
  return mesh.build()
}

/** An enamel plate: white, with a blue rim. */
export function createPlate(): BufferGeometry {
  const profile = [
    [0, PLATE_TOP], [1.02, PLATE_TOP], [1.025, PLATE_TOP + 0.002], [1.055, PLATE_TOP + 0.005], [1.06, PLATE_TOP + 0.008], [1.12, PLATE_TOP + 0.02], [1.2, PLATE_TOP + 0.09], [1.36, PLATE_TOP + 0.13],
    [PLATE_RADIUS - 0.11, PLATE_TOP + 0.165], [PLATE_RADIUS - 0.1, PLATE_TOP + 0.168], [PLATE_RADIUS - 0.02, PLATE_TOP + 0.19], [PLATE_RADIUS, PLATE_TOP + 0.17],
    [PLATE_RADIUS - 0.04, PLATE_TOP + 0.13], [1.2, 0.02], [1, 0],
  ] as const
  const geometry = new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)).reverse(), 96)
  const white = new Color('#f7f9ff')
  const blue = new Color('#2347b5')
  /** A thin line where the well ends, so that an empty plate still looks like one. */
  const line = new Color('#8ea8ea')
  const positions = geometry.getAttribute('position')
  const colors: number[] = []
  for (let index = 0; index < positions.count; index++) {
    const radius = Math.hypot(positions.getX(index), positions.getZ(index))
    const isLine = radius > 1.022 && radius < 1.058 && positions.getY(index) > PLATE_TOP
    const { r, g, b } = radius > PLATE_RADIUS - 0.105 ? blue : isLine ? line : white
    colors.push(r, g, b)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}
