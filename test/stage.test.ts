import { describe, expect, it } from 'vitest'
import { createMash, createPlate, createPuffer } from '../app/stage/food'
import { layOutTable } from '../app/stage/layout'
import { GRAMS_PER_PUFFER, KCAL_PER_PUFFER } from '../app/utils/contest'

const TV = 1350 / 850

describe('one puffer with one spoon of Apfelmus', () => {
  it('counts both', () => {
    expect(KCAL_PER_PUFFER).toBe(220 + 30)
    expect(GRAMS_PER_PUFFER).toBe(90 + 40)
  })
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

  it('leaves more room behind a taller stack', () => {
    const depth = (front: number) => {
      const { spots } = layOutTable([20, 20, 20, 20, 20, 20, ...Array.from({ length: 6 }, () => front)], TV)
      return spots.at(-1)!.z - spots[0]!.z
    }
    expect(depth(19)).toBeGreaterThan(depth(1))
  })
})

describe('the shapes', () => {
  it('contain no broken numbers', () => {
    for (const shape of [createPuffer(1, false), createPuffer(2, true), createMash(1, false), createMash(2, true), createPlate()]) {
      const positions = Array.from(shape.getAttribute('position').array)
      expect(positions.length).toBeGreaterThan(300)
      expect(positions.every(Number.isFinite)).toBe(true)
      expect(Array.from(shape.getAttribute('normal').array).every(Number.isFinite)).toBe(true)
    }
  })

  it('are different for every puffer', () => {
    const [a, b] = [1, 2].map(seed => Array.from(createPuffer(seed, true).getAttribute('position').array.slice(0, 3000)))
    expect(a).not.toEqual(b)
  })
})
