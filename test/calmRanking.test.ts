import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import type { ComputedRef, EffectScope } from 'vue'
import type { Backend, Listener } from '~/backend/types'
import { CALM_TIME, useCalmRanking } from '~/composables/useCalmRanking'
import { useEventStore } from '~/stores/event'
import type { Participant, PlacedGuest } from '~/utils/contest'

const person = (id: string, seat: number): Participant =>
  ({ id, name: id, gender: null, seat, isOut: false, pausedUntil: null, createdAt: seat })

let listener: Listener
let scope: EffectScope
let shown: ComputedRef<PlacedGuest[]>
let stop: () => void
let nextId = 100

/** Another phone counts a puffer. */
async function count(participantId: string) {
  listener.onChange({ kind: 'log', row: { id: String(nextId++), participantId, eatenAt: Date.now() } })
  await nextTick()
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const names = () => shown.value.map(guest => guest.id).join(' ')

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  vi.stubGlobal('window', new EventTarget())
  setActivePinia(createPinia())
  const participants = [person('Anna', 0), person('Ben', 1), person('Cleo', 2)]
  const logs = [{ id: '1', participantId: 'Anna', eatenAt: Date.now() - 1000 }]
  const backend = {
    shared: false,
    load: async () => structuredClone({ participants, logs, config: { isFrozen: false } }),
    subscribe: (value: Listener) => {
      listener = value
      // Otherwise the store loads everything again every ten seconds.
      listener.onLive(true)
      return () => {}
    },
  } as unknown as Backend
  stop = useEventStore().start(backend)
  scope = effectScope()
  shown = scope.run(useCalmRanking)!
  await wait(0)
})

afterEach(() => {
  scope.stop()
  stop()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('is sorted as soon as the contest is loaded', () => {
  expect(names()).toBe('Anna Ben Cleo')
})

it('counts at once, but changes places only after ten calm seconds', async () => {
  await count('Cleo')
  await count('Cleo')
  const cleo = () => shown.value.find(guest => guest.id === 'Cleo')!
  expect(cleo()).toMatchObject({ count: 2, rank: 1, placedCount: 0 })

  await wait(CALM_TIME - 100)
  expect(names()).toBe('Anna Ben Cleo')
  await wait(200)
  expect(names()).toBe('Cleo Anna Ben')
  expect(cleo().placedCount).toBe(2)
})

it('starts waiting again with every puffer', async () => {
  for (let round = 0; round < 5; round++) {
    await count('Ben')
    await wait(CALM_TIME * 0.8)
    expect(names()).toBe('Anna Ben Cleo')
  }
  await wait(CALM_TIME * 0.3)
  expect(names()).toBe('Ben Anna Cleo')
})

it('puts a guest who arrives at the end, without moving the others', async () => {
  await count('Ben')
  await count('Ben')
  listener.onChange({ kind: 'participant', row: person('Dora', 3) })
  await nextTick()
  expect(names()).toBe('Anna Ben Cleo Dora')
})
