// The Apfelmus: a puddle beside the puffers that grows with every spoon.
import { BufferAttribute, BufferGeometry, Color } from 'three'
import { PILE_SPOT, PLATE_RADIUS, SAUCE_SPOT, TAU, clamp, noise, plateHeight, smooth } from './shapes.ts'

const COLUMNS = 72
const RINGS = 22
const LIGHT = new Color('#e3d8ad')
const DARK = new Color('#c2ad72')

/** Thick sauce spreads more than it rises. */
const volumeOf = (spoons: number) => 0.062 * spoons ** 0.86
const heightOf = (spoons: number) => 0.085 + 0.05 * Math.min(1, spoons / 3) + 0.009 * Math.min(spoons, 14)

/** Follows `a` while it is small, and never passes `b`. */
const softMin = (a: number, b: number) => (a ** -5 + b ** -5) ** (-1 / 5)

/** How far the sauce could run in every direction: up to the rim, and a little way under the puffers. */
const LIMITS = Array.from({ length: COLUMNS }, (_, column) => {
  const angle = column / COLUMNS * TAU
  const x = Math.cos(angle)
  const z = Math.sin(angle)
  const along = SAUCE_SPOT.x * x + SAUCE_SPOT.z * z
  const rim = -along + Math.sqrt(along ** 2 - (SAUCE_SPOT.x ** 2 + SAUCE_SPOT.z ** 2) + (PLATE_RADIUS - 0.16) ** 2)
  const toPile = { x: PILE_SPOT.x - SAUCE_SPOT.x, z: PILE_SPOT.z - SAUCE_SPOT.z }
  const ahead = toPile.x * x + toPile.z * z
  const aside = Math.abs(toPile.x * z - toPile.z * x)
  const reach = 0.55
  const pile = ahead > 0 && aside < reach ? ahead - Math.sqrt(reach ** 2 - aside ** 2) : Infinity
  return Math.min(rim, pile)
})

export class Puddle {
  readonly geometry = new BufferGeometry()
  private seed: number
  private edges = new Float64Array(COLUMNS)

  constructor(seed: number) {
    this.seed = seed * 7.7 + 1.3
    const indices: number[] = []
    for (let ring = 0; ring < RINGS; ring++) {
      for (let column = 0; column < COLUMNS; column++) {
        const next = (column + 1) % COLUMNS
        const a = ring * COLUMNS + column
        const b = ring * COLUMNS + next
        indices.push(a, b, a + COLUMNS, b, b + COLUMNS, a + COLUMNS)
      }
    }
    const count = (RINGS + 1) * COLUMNS
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3))
    this.geometry.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3), 3))
    this.geometry.setAttribute('color', new BufferAttribute(new Float32Array(count * 3), 3))
    this.geometry.setIndex(indices)
  }

  /** Finds the edge that gives the puddle the right size, however much of it is held up by the rim. */
  private spread(area: number) {
    let low = 0.01
    let high = 6
    for (let round = 0; round < 22; round++) {
      const radius = (low + high) / 2
      let sum = 0
      for (let column = 0; column < COLUMNS; column++) {
        const angle = column / COLUMNS * TAU
        const x = Math.cos(angle)
        const z = Math.sin(angle)
        const uneven = 1 + noise.noise(x * 0.8 + this.seed, z * 0.8, 2.2) * 0.42 + noise.noise(x * 2, z * 2 + this.seed, radius * 0.8) * 0.16
        const edge = softMin(radius * uneven, LIMITS[column]!)
        this.edges[column] = edge
        sum += edge ** 2 / 2 * TAU / COLUMNS
      }
      if (sum < area) low = radius
      else high = radius
    }
  }

  /** `spoons` can lie in between while the sauce still spreads. `heap` is what of the last spoon still stands out. */
  update(spoons: number, heap: number) {
    const height = heightOf(spoons)
    this.spread(volumeOf(spoons) / height)
    const { seed } = this
    const position = this.geometry.getAttribute('position') as BufferAttribute
    const colors = this.geometry.getAttribute('color') as BufferAttribute
    const color = new Color()
    for (let ring = 0; ring <= RINGS; ring++) {
      const share = (ring / RINGS) ** 0.7
      // A thick, round lip instead of a thin edge.
      const profile = Math.sqrt(Math.max(0, 1 - share ** 7))
      for (let column = 0; column < COLUMNS; column++) {
        const angle = column / COLUMNS * TAU
        const reach = this.edges[column]! * share
        const x = Math.cos(angle) * reach
        const z = Math.sin(angle) * reach
        const px = x + SAUCE_SPOT.x
        const pz = z + SAUCE_SPOT.z
        // Swirls from the spoon, and the grain of cooked apple.
        const swirl = Math.sin(Math.hypot(x, z) * 17 - angle * 2 + noise.noise(x * 2 + seed, z * 2, 1) * 5) * 0.011 * smooth(0, 0.12, reach) * (1 - share ** 2)
        const grain = noise.noise(x * 13 + seed, z * 13, 1.1) * 0.011 + noise.noise(x * 30, z * 30 + seed, 7.7) * 0.005
        const wave = noise.noise(x * 3.1 + seed, z * 3.1, 4.4) * 0.03
        const bump = heap * 0.2 * Math.exp(-((reach / 0.24) ** 2))
        const y = plateHeight(Math.hypot(px, pz)) - 0.004 + (height * (1 - 0.22 * share ** 2) + swirl + grain + wave + bump) * profile
        const index = ring * COLUMNS + column
        position.setXYZ(index, px, y, pz)
        color.lerpColors(LIGHT, DARK, clamp(0.22 - (grain + swirl) * 14 + share ** 8 * 0.35))
        colors.setXYZ(index, color.r, color.g, color.b)
      }
    }
    position.needsUpdate = true
    colors.needsUpdate = true
    this.geometry.computeVertexNormals()
  }

  dispose() {
    this.geometry.dispose()
  }
}

/** A spoonful on its way down. */
export const SPOONFUL = { radius: 0.2, height: 0.15 }
