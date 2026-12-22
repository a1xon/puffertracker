import { describe, expect, it } from 'vitest'
import {
  MINUTE, OVER_AFTER_MS,
  buildGuests, contestStart, countTicks, cumulative, firstFreeSeat, isLeftOver, newLogId,
  rankGuests, resolveSeats, statusOf, suggestNext, timeTicks, valueAt,
} from '~/utils/contest'
import type { Participant, PufferLog } from '~/utils/contest'

const NOW = Date.UTC(2026, 11, 28, 20, 0)
const START = NOW - 120 * MINUTE

const person = (id: string, more: Partial<Participant> = {}): Participant => ({
  id, name: id, gender: null, seat: 0, isOut: false, pausedUntil: null, createdAt: START, ...more,
})

let nextId = 1
const ate = (participantId: string, ...minutesAgo: number[]): PufferLog[] =>
  minutesAgo.map(minutes => ({ id: String(nextId++), participantId, eatenAt: NOW - minutes * MINUTE }))

describe('status', () => {
  it('ends a break by itself', () => {
    const guest = person('a', { pausedUntil: NOW + 1 })
    expect(statusOf(guest, NOW)).toBe('paused')
    expect(statusOf(guest, NOW + 1)).toBe('active')
  })

  it('keeps a guest out even with a break running', () => {
    expect(statusOf(person('a', { isOut: true, pausedUntil: NOW + MINUTE }), NOW)).toBe('out')
  })
})

describe('seats', () => {
  it('finds the first gap', () => {
    expect(firstFreeSeat([])).toBe(0)
    expect(firstFreeSeat([0, 1, 3])).toBe(2)
  })

  it('moves the later guest when two share a seat', () => {
    const seats = resolveSeats([
      person('late', { seat: 0, createdAt: 2 }),
      person('early', { seat: 0, createdAt: 1 }),
      person('other', { seat: 1, createdAt: 3 }),
    ])
    expect(Object.fromEntries(seats)).toEqual({ early: 0, other: 1, late: 2 })
  })
})

describe('guests', () => {
  it('counts puffers, recent puffers and the last one', () => {
    const [guest] = buildGuests([person('a')], ate('a', 5, 90, 20), NOW)
    expect(guest).toMatchObject({ count: 3, recentCount: 2, lastEatenAt: NOW - 5 * MINUTE })
  })

  it('gives equal counts the same rank, first come first', () => {
    const guests = buildGuests(
      ['a', 'b', 'c', 'd'].map((id, seat) => person(id, { seat })),
      [...ate('a', 10, 5), ...ate('b', 30, 20), ...ate('c', 40, 30, 20), ...ate('d', 1)],
      NOW,
    )
    expect(rankGuests(guests).map(guest => [guest.id, guest.rank])).toEqual([['c', 1], ['b', 2], ['a', 2], ['d', 4]])
  })
})

describe('suggestions', () => {
  const suggest = (people: Participant[], logs: PufferLog[]) =>
    suggestNext(buildGuests(people, logs, NOW), START, NOW).map(entry => entry.guest.id)

  it('puts the longest wait first', () => {
    expect(suggest(
      [person('a', { seat: 0 }), person('b', { seat: 1 })],
      [...ate('a', 60, 50, 40, 10), ...ate('b', 60, 50, 40, 30)],
    )).toEqual(['b', 'a'])
  })

  it('leaves out Piet, breaks and guests who are full', () => {
    expect(suggest([
      person('a', { seat: 0 }),
      person('b', { seat: 1, isOut: true }),
      person('c', { seat: 2, pausedUntil: NOW + MINUTE }),
      person('d', { seat: 3, name: 'Piet ' }),
    ], [])).toEqual(['a'])
  })

  it('counts the wait of someone without a puffer from the start of the contest', () => {
    const [entry] = suggestNext(buildGuests([person('a')], [], NOW), START, NOW)
    expect(entry!.waitingMs).toBe(120 * MINUTE)
  })

  it('puts someone who just ate last', () => {
    expect(suggest(
      [person('a', { seat: 0 }), person('b', { seat: 1 })],
      [...ate('a', 1), ...ate('b', 60, 50, 40, 3)],
    )).toEqual(['b', 'a'])
  })
})

describe('time', () => {
  it('starts with the first puffer', () => {
    expect(contestStart([], NOW)).toBe(NOW)
    expect(contestStart(ate('a', 10, 30, 20), NOW)).toBe(NOW - 30 * MINUTE)
  })

  it('knows counts from an earlier evening', () => {
    const logs = ate('a', 0)
    expect(isLeftOver([], NOW)).toBe(false)
    expect(isLeftOver(logs, NOW + OVER_AFTER_MS)).toBe(false)
    expect(isLeftOver(logs, NOW + OVER_AFTER_MS + 1)).toBe(true)
  })
})

describe('charts', () => {
  it('builds a running total', () => {
    const points = cumulative(ate('a', 10, 30), START, NOW)
    expect(points.map(point => point.value)).toEqual([0, 1, 2, 2])
    expect(points.at(-1)!.at).toBe(NOW)
    expect(valueAt(points, NOW - 20 * MINUTE)).toBe(1)
    expect(valueAt(points, NOW)).toBe(2)
  })

  it.each([[1, [0, 1]], [7, [0, 2, 4, 6, 8]], [12, [0, 5, 10, 15]], [83, [0, 25, 50, 75, 100]]])(
    'uses whole steps up to %i', (max, ticks) => expect(countTicks(max)).toEqual(ticks))

  it('puts time marks on round minutes and keeps to the limit', () => {
    const ticks = timeTicks(NOW + 3 * MINUTE, NOW + 125 * MINUTE, 5)
    expect(ticks.length).toBeLessThanOrEqual(5)
    expect(ticks.every(tick => new Date(tick).getMinutes() % 30 === 0)).toBe(true)
  })
})

it('makes puffer ids that survive as numbers', () => {
  const ids = Array.from({ length: 500 }, newLogId)
  expect(ids.every(id => Number.isSafeInteger(Number(id)) && String(Number(id)) === id)).toBe(true)
  expect(new Set(ids).size).toBe(500)
})
