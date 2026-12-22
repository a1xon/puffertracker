import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createPlate, createPuffer } from '../app/stage/food'
import { heapHeight, layOutTable } from '../app/stage/layout'
import { buildPile, poseDistance } from '../app/stage/physics'
import { packPiles, unpackPiles } from '../app/stage/piles'
import { Puddle } from '../app/stage/sauce'
import { PLATE_RADIUS } from '../app/stage/shapes'
import { GRAMS_PER_PUFFER, KCAL_PER_PUFFER } from '../app/utils/contest'

const TV = 1350 / 850
const file = gunzipSync(readFileSync(new URL('../app/stage/piles.bin', import.meta.url)))
const piles = unpackPiles(new Int16Array(Uint8Array.from(file).buffer))

it('counts one puffer with one spoon of unsweetened Apfelmus', () => {
  expect(KCAL_PER_PUFFER).toBe(220 + 17)
  expect(GRAMS_PER_PUFFER).toBe(90 + 40)
})

describe('layOutTable', () => {
  it('gives every guest a plate that touches no other plate', () => {
    for (const guests of [1, 2, 5, 12, 23]) {
      const { spots } = layOutTable(Array.from({ length: guests }, (_, index) => guests - index), TV)
      expect(spots).toHaveLength(guests)
      for (const [index, a] of spots.entries()) {
        for (const b of spots.slice(index + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3.2)
      }
    }
  })

  it('puts the best guests in the back', () => {
    const { spots } = layOutTable([12, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0], TV)
    expect(spots.map(spot => spot.z)).toEqual(spots.map(spot => spot.z).sort((a, b) => a - b))
  })

  it('uses fewer columns on a narrow screen', () => {
    const counts = Array.from({ length: 12 }, () => 3)
    expect(layOutTable(counts, 0.6).columns).toBeLessThan(layOutTable(counts, TV).columns)
  })
})

describe('the recorded heaps', () => {
  it('are twelve different ones of 30 puffers', () => {
    expect(piles.map(pile => pile.size)).toEqual(Array.from({ length: 12 }, () => 30))
    for (const count of [1, 5]) {
      const looks = piles.map(pile => pile.poses(count).map(pose => [pose[0]!.toFixed(2), pose[2]!.toFixed(2)]).join())
      expect(new Set(looks).size).toBe(12)
    }
  })

  it('stay on the plate and below the height that the camera leaves room for', () => {
    for (const pile of piles) {
      for (let count = 1; count <= pile.size; count++) {
        expect(pile.top(count)).toBeLessThan(heapHeight(count))
        for (const pose of pile.poses(count)) expect(Math.hypot(pose[0]!, pose[2]!)).toBeLessThan(PLATE_RADIUS)
      }
    }
  })

  it('go on where the drop before ended', () => {
    for (const pile of piles) {
      for (let count = 2; count <= pile.size; count++) {
        const before = pile.poses(count - 1)
        const start = pile.poses(count, 0)
        before.forEach((pose, index) => expect(poseDistance(pose, start[index]!)).toBeLessThan(0.03))
      }
    }
  })
})

describe('the physics', () => {
  const drops = buildPile(3, 3)

  it('lets puffers rest on the plate and on each other', () => {
    const [first, , third] = drops.map((drop, index) => drop.frames[drop.moving.indexOf(index)]!.at(-1)!)
    expect(first![1]).toBeGreaterThan(0.08)
    expect(first![1]).toBeLessThan(0.16)
    expect(third![1]).toBeGreaterThan(first![1]!)
  })

  it('gives the same heap again, also after saving', () => {
    expect(packPiles([buildPile(3, 3)])).toEqual(packPiles([drops]))
    const [pile] = unpackPiles(packPiles([drops]))
    expect(poseDistance(pile!.poses(3)[2]!, drops[2]!.frames[drops[2]!.moving.indexOf(2)]!.at(-1)!)).toBeLessThan(0.002)
  })
})

describe('the shapes', () => {
  it('contain no broken numbers', () => {
    const puddle = new Puddle(4)
    const widths = [1, 5, 14, 30].map((spoons) => {
      puddle.update(spoons, 0)
      puddle.geometry.computeBoundingBox()
      const { min, max } = puddle.geometry.boundingBox!
      return (max.x - min.x) * (max.z - min.z)
    })
    expect(widths).toEqual([...widths].sort((a, b) => a - b))
    for (const shape of [createPuffer(1), createPlate(), puddle.geometry]) {
      expect(Array.from(shape.getAttribute('position').array).every(Number.isFinite)).toBe(true)
      expect(Array.from(shape.getAttribute('normal').array).every(Number.isFinite)).toBe(true)
    }
  })
})
