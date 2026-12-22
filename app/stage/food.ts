// What stands on the 3D table, built from code: the puffers and the plate.
import { BufferGeometry, Color, Float32BufferAttribute, LatheGeometry, Vector2 } from 'three'
import {
  PLATE_RADIUS, PUFFER_SHAPES, TAU,
  clamp, createRandom, mix, noise, plateHeight, smooth, thickness,
} from './shapes.ts'

const RAW = new Color('#f6d467')
const GOLD = new Color('#e2a236')
const BROWN = new Color('#a8551a')
const CRUST = new Color('#4d200b')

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
  grid(first: number, rows: number, columns: number) {
    for (let row = 0; row < rows - 1; row++) {
      for (let column = 0; column < columns; column++) {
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
 * A handful of grated potato, pressed flat and fried: a lumpy patty with loose shreds on both sides
 * and a ragged, darker edge.
 */
export function createPuffer(shape: number): BufferGeometry {
  const { half, outline } = PUFFER_SHAPES[shape]!
  const random = createRandom(shape * 31 + 5)
  const shift = shape * 17.3

  const shareAt = (x: number, z: number) => Math.hypot(x, z) / outline(Math.atan2(z, x))
  const lumps = (x: number, z: number) =>
    noise.noise(x * 4 + shift, z * 4, 0.5) * 0.042 + noise.noise(x * 11, z * 11 + shift, 3.3) * 0.024
  const height = (x: number, z: number, side: 1 | -1) => {
    const share = shareAt(x, z)
    if (share >= 1) return -(share - 1) * 0.14
    return side * (half * thickness(share) + lumps(x + side * 5, z) * (1 - share ** 8))
  }
  // Yellow potato in the middle, brown patches where it touched the pan, and a thin, dark, crisp edge.
  const fried = (x: number, z: number, side: 1 | -1) => {
    const broad = noise.noise(x * 2.7 + side * 3, z * 2.7 + shift, 6.6)
    const fine = noise.noise(x * 7.5 + shift, z * 7.5, 2.1 * side)
    const share = shareAt(x, z) + fine * 0.09 + broad * 0.08
    return 0.07 + smooth(0.04, 0.4, broad + fine * 0.45) * 0.42 + fine * 0.1
      + noise.noise(x * 19, z * 19 + shift, 5.2) * 0.12 + smooth(0.7, 0.9, share) * 0.32 + smooth(0.88, 1.03, share) * 0.4
  }

  const mesh = new MeshBuilder()
  const color = new Color()

  // The patty: rings from the middle of the top over the edge to the middle of the underside.
  const columns = 96
  const rings = 18
  for (let ring = 0; ring <= rings * 2; ring++) {
    const side = ring <= rings ? 1 : -1
    const share = side === 1 ? (ring / rings) ** 0.75 : (2 - ring / rings) ** 0.75
    for (let column = 0; column < columns; column++) {
      const angle = column / columns * TAU
      const radius = outline(angle) * Math.min(share, 0.999)
      const x = Math.cos(angle) * radius
      const z = Math.sin(angle) * radius
      mesh.vertex(x, height(x, z, side), z, friedColor(fried(x, z, side) + 0.06, color))
    }
  }
  mesh.grid(0, rings * 2 + 1, columns)

  // Loose shreds of potato.
  function shred(x: number, z: number, side: 1 | -1, direction: number, length: number, width: number, lift: number, amount: number) {
    const steps = 5
    const sides = 5
    const bend = (random() - 0.5) * 2.4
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
      const thick = width * (0.6 + 0.4 * arch ** 0.4)
      const y = height(px, pz, side) + side * (lift * arch - width * 0.5 * (1 - arch))
      friedColor(amount + smooth(0.8, 1.12, shareAt(px, pz)) * 0.34 + (1 - arch) * 0.08, color)
      for (let corner = 0; corner < sides; corner++) {
        const around = -corner / sides * TAU
        const across = Math.cos(around) * thick
        mesh.vertex(px - Math.sin(heading) * across, y + Math.sin(around) * thick * 0.75, pz + Math.cos(heading) * across, color)
      }
    }
    mesh.grid(first, steps, sides)
  }

  for (const side of [1, -1] as const) {
    for (let index = 0; index < (side === 1 ? 150 : 34); index++) {
      const angle = random() * TAU
      // The underside only shows near the edge.
      const share = side === 1 ? Math.sqrt(random()) * 0.95 : mix(0.7, 0.94, random())
      const x = Math.cos(angle) * share * outline(angle)
      const z = Math.sin(angle) * share * outline(angle)
      const length = mix(0.1, 0.27, random()) * (1 - 0.55 * smooth(0.65, 0.95, share))
      const amount = fried(x, z, side) - 0.05 + (random() - 0.5) * 0.26
      shred(x, z, side, angle + Math.PI / 2 + (random() - 0.5) * 2.6, length, mix(0.016, 0.029, random()), mix(0, 0.018, random()), amount)
    }
  }
  // Ends that stick out of the edge and turn crisp first.
  for (let index = 0; index < 32; index++) {
    const angle = (index + random()) / 32 * TAU
    const share = mix(0.84, 0.95, random())
    const direction = angle + (random() < 0.5 ? 1 : -1) * mix(0.5, 1.5, random())
    shred(
      Math.cos(angle) * share * outline(angle), Math.sin(angle) * share * outline(angle), 1,
      direction, mix(0.05, 0.1, random()), mix(0.017, 0.028, random()), mix(0, 0.01, random()), mix(0.45, 0.8, random()),
    )
  }
  return mesh.build()
}

/** A plain white plate. Only its shape and the light show where the rim begins. */
export function createPlate(): BufferGeometry {
  const steps = 26
  const upper = Array.from({ length: steps + 1 }, (_, index) => {
    const radius = index < 4 ? index / 4 * 0.88 : mix(0.88, PLATE_RADIUS - 0.03, (index - 4) / (steps - 4))
    return [radius, plateHeight(radius)] as const
  })
  const edge = plateHeight(PLATE_RADIUS - 0.03)
  const profile = [
    ...upper, [PLATE_RADIUS - 0.008, edge - 0.006], [PLATE_RADIUS, edge - 0.028], [PLATE_RADIUS - 0.02, edge - 0.055],
    [1.08, 0.01], [0.9, 0],
  ] as const
  const geometry = new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)).reverse(), 96)
  const glaze = new Color('#f1f4f9')
  const rim = new Color('#e4e8ee')
  const color = new Color()
  const positions = geometry.getAttribute('position')
  const colors: number[] = []
  for (let index = 0; index < positions.count; index++) {
    const x = positions.getX(index)
    const z = positions.getZ(index)
    const radius = Math.hypot(x, z)
    // The edge of the well is a shade darker, so that an empty plate still looks like one.
    color.lerpColors(glaze, rim, smooth(PLATE_RADIUS - 0.09, PLATE_RADIUS - 0.02, radius))
    const shade = 1 + noise.noise(x * 1.6, z * 1.6, 9.3) * 0.02 - 0.16 * Math.exp(-(((radius - 1.03) / 0.035) ** 2))
    colors.push(color.r * shade, color.g * shade, color.b * shade)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}
