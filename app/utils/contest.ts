// The rules of the contest. Pure functions, so they can be tested without a browser or a database.

export type Gender = 'm' | 'f'
export type GuestStatus = 'active' | 'paused' | 'out'

export interface Participant {
  id: string
  name: string
  gender: Gender | null
  seat: number
  isOut: boolean
  /** Milliseconds since 1970, or null when the guest is not on a break. */
  pausedUntil: number | null
  createdAt: number
}

export interface PufferLog {
  id: string
  participantId: string
  eatenAt: number
}

export interface EventConfig {
  isFrozen: boolean
}

export interface Guest extends Participant {
  status: GuestStatus
  count: number
  /** Puffers eaten in the last 30 minutes. */
  recentCount: number
  lastEatenAt: number | null
  logs: PufferLog[]
}

export interface RankedGuest extends Guest {
  /** Guests with the same count share a rank: 1, 2, 2, 4. */
  rank: number
}

export interface PlacedGuest extends RankedGuest {
  /** The count when the places were last given out. The table is laid out for this one. */
  placedCount: number
}

export interface Suggestion {
  guest: Guest
  waitingMs: number
}

/** Every puffer comes with one large, heaped spoon of unsweetened Apfelmus: 40 g at 43 kcal per 100 g. */
const PUFFER = { grams: 90, kcal: 220 }
const APFELMUS = { grams: 40, kcal: 17 }
export const GRAMS_PER_PUFFER = PUFFER.grams + APFELMUS.grams
export const KCAL_PER_PUFFER = PUFFER.kcal + APFELMUS.kcal
export const MINUTE = 60_000
export const BREAK_MS = 10 * MINUTE
export const RECENT_MS = 30 * MINUTE
export const MAX_NAME_LENGTH = 40
/** Without a puffer for this long, the contest is over even if nobody stopped it. */
export const OVER_AFTER_MS = 12 * 60 * MINUTE
/** Piet cooks, so nobody has to serve Piet. */
const COOKS = ['piet']

export function isCook(participant: Participant): boolean {
  return COOKS.includes(participant.name.trim().toLowerCase())
}

export function statusOf(participant: Participant, now: number): GuestStatus {
  if (participant.isOut) return 'out'
  if (participant.pausedUntil !== null && participant.pausedUntil > now) return 'paused'
  return 'active'
}

/**
 * One guest per seat. Two phones can add a guest at the same moment and pick the same seat;
 * the guest who came first keeps it and the other moves to the next free one.
 */
export function resolveSeats(participants: Participant[]): Map<string, number> {
  const byAge = [...participants].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
  const taken = new Set<number>()
  const seats = new Map<string, number>()
  const displaced: Participant[] = []

  for (const participant of byAge) {
    if (taken.has(participant.seat)) {
      displaced.push(participant)
    } else {
      taken.add(participant.seat)
      seats.set(participant.id, participant.seat)
    }
  }
  for (const participant of displaced) {
    const seat = firstFreeSeat(taken)
    taken.add(seat)
    seats.set(participant.id, seat)
  }
  return seats
}

export function firstFreeSeat(taken: Iterable<number>): number {
  const occupied = new Set(taken)
  let seat = 0
  while (occupied.has(seat)) seat++
  return seat
}

export function buildGuests(participants: Participant[], logs: PufferLog[], now: number): Guest[] {
  const logsByGuest = new Map<string, PufferLog[]>()
  for (const log of logs) {
    const list = logsByGuest.get(log.participantId)
    if (list) list.push(log)
    else logsByGuest.set(log.participantId, [log])
  }

  const seats = resolveSeats(participants)

  return participants
    .map((participant) => {
      const own = (logsByGuest.get(participant.id) ?? []).sort((a, b) => a.eatenAt - b.eatenAt)
      return {
        ...participant,
        seat: seats.get(participant.id)!,
        status: statusOf(participant, now),
        count: own.length,
        recentCount: own.filter(log => log.eatenAt > now - RECENT_MS).length,
        lastEatenAt: own.at(-1)?.eatenAt ?? null,
        logs: own,
      }
    })
    .sort((a, b) => a.seat - b.seat)
}

/** Most puffers first. On a tie, whoever got there first is on top. */
export function rankGuests(guests: Guest[]): RankedGuest[] {
  const sorted = [...guests].sort((a, b) =>
    b.count - a.count
    || (a.lastEatenAt ?? 0) - (b.lastEatenAt ?? 0)
    || a.seat - b.seat)

  let rank = 0
  return sorted.map((guest, index) => {
    if (index === 0 || guest.count !== sorted[index - 1]!.count) rank = index + 1
    return { ...guest, rank }
  })
}

/** Everyone stays where they were in `places` (guest to count, in order). Whoever is new comes last. */
export function keepPlaces(ranking: RankedGuest[], places: Map<string, number>): PlacedGuest[] {
  const order = new Map([...places.keys()].map((id, index) => [id, index]))
  const placeOf = (guest: RankedGuest) => order.get(guest.id) ?? order.size
  return ranking
    .map(guest => ({ ...guest, placedCount: places.get(guest.id) ?? guest.count }))
    .sort((a, b) => placeOf(a) - placeOf(b))
}

/** The contest starts with the first puffer. Until then nobody has waited for anything. */
export function contestStart(logs: PufferLog[], now: number): number {
  return logs.reduce((earliest, log) => Math.min(earliest, log.eatenAt), now)
}

/** Null before the first puffer. */
export function lastPufferAt(logs: PufferLog[]): number | null {
  return logs.reduce<number | null>((latest, log) => Math.max(latest ?? 0, log.eatenAt), null)
}

/** Whether the counts are left over from an earlier evening. */
export function isLeftOver(logs: PufferLog[], now: number): boolean {
  const last = lastPufferAt(logs)
  return last !== null && now - last > OVER_AFTER_MS
}

/** A number that fits the database's id column and that no other phone will pick. */
export function newLogId(): string {
  const [high, low] = crypto.getRandomValues(new Uint32Array(2))
  return String((high! % 2 ** 21) * 2 ** 32 + low!)
}

/**
 * Who should get the next puffer: whoever has waited longest, with a head start for women and
 * for guests with fewer than three, and a penalty for anyone who ate in the last two minutes.
 */
export function suggestNext(guests: Guest[], startedAt: number, now: number): Suggestion[] {
  return guests
    .filter(guest => guest.status === 'active' && !isCook(guest))
    .map((guest) => {
      const waitingMs = Math.max(0, now - (guest.lastEatenAt ?? startedAt))
      let score = waitingMs / 1000
      if (guest.gender === 'f') score *= 1.2
      if (guest.count < 3) score += 500
      if (guest.lastEatenAt !== null && waitingMs < 2 * MINUTE) score -= 1000
      return { guest, waitingMs, score }
    })
    .sort((a, b) => b.score - a.score || a.guest.count - b.guest.count || a.guest.seat - b.guest.seat)
    .map(({ guest, waitingMs }) => ({ guest, waitingMs }))
}

export interface StepPoint {
  at: number
  value: number
}

/** Running total after each puffer, starting at 0 and held until `end`. */
export function cumulative(logs: PufferLog[], start: number, end: number): StepPoint[] {
  const times = logs.map(log => log.eatenAt).sort((a, b) => a - b)
  return [
    { at: start, value: 0 },
    ...times.map((at, index) => ({ at, value: index + 1 })),
    { at: Math.max(end, times.at(-1) ?? end), value: times.length },
  ]
}

export function valueAt(points: StepPoint[], at: number): number {
  let value = 0
  for (const point of points) {
    if (point.at > at) break
    value = point.value
  }
  return value
}

/** Round axis steps for whole puffers, about four per axis. */
export function countTicks(max: number): number[] {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]
  const step = steps.find(candidate => max / candidate <= 4) ?? Math.ceil(max / 4)
  const top = Math.max(1, Math.ceil(max / step)) * step
  return Array.from({ length: top / step + 1 }, (_, index) => index * step)
}

/** Clock times on round minutes, at most `limit` of them. */
export function timeTicks(start: number, end: number, limit: number): number[] {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440].map(minutes => minutes * MINUTE)
  const step = steps.find(candidate => (end - start) / candidate <= limit) ?? steps.at(-1)!
  const offset = new Date(start).getTimezoneOffset() * MINUTE
  const first = Math.ceil((start - offset) / step) * step + offset
  const ticks: number[] = []
  for (let at = first; at <= end; at += step) ticks.push(at)
  return ticks
}
