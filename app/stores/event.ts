import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Backend, Change, ParticipantPatch, Snapshot } from '~/backend/types'
import {
  BREAK_MS, GRAMS_PER_PUFFER, KCAL_PER_PUFFER,
  buildGuests, contestStart, firstFreeSeat, isLeftOver, lastPufferAt, newLogId, rankGuests, suggestNext,
} from '~/utils/contest'
import type { EventConfig, Gender, Participant, PufferLog } from '~/utils/contest'

export interface NewGuest {
  name: string
  gender: Gender | null
}

export const useEventStore = defineStore('event', () => {
  const participants = ref<Participant[]>([])
  const logs = ref<PufferLog[]>([])
  const config = ref<EventConfig>({ isFrozen: false })
  const now = ref(Date.now())

  const isLoaded = ref(false)
  const loadFailed = ref(false)
  /** Null until it is known whether live updates arrive. */
  const isLive = ref<boolean | null>(null)
  const isShared = ref(false)

  let backend: Backend | null = null
  // One write at a time and in order, so that an undo never overtakes the puffer it takes back.
  let lastWrite: Promise<unknown> = Promise.resolve()

  const guests = computed(() => buildGuests(participants.value, logs.value, now.value))
  const ranking = computed(() => rankGuests(guests.value))
  const startedAt = computed(() => contestStart(logs.value, now.value))
  const isFromEarlier = computed(() => isLeftOver(logs.value, now.value))
  const isOver = computed(() => config.value.isFrozen || isFromEarlier.value)
  /** Where the clock stands: now, or at the last puffer once the contest is over. */
  const clockAt = computed(() => (isOver.value ? lastPufferAt(logs.value) : null) ?? now.value)
  const suggestions = computed(() =>
    isOver.value ? [] : suggestNext(guests.value, startedAt.value, now.value))
  const totalCount = computed(() => logs.value.length)
  const totalGrams = computed(() => totalCount.value * GRAMS_PER_PUFFER)
  const totalKcal = computed(() => totalCount.value * KCAL_PER_PUFFER)
  /** Something is wrong between this screen and the shared data. */
  const isOffline = computed(() => isShared.value && (loadFailed.value || isLive.value === false))

  // --- Keeping this screen in step with the stored data ---

  // Ids are never reused, so a late "added" message must not bring back something already deleted.
  const removedIds = new Set<string>()
  // Changes that happen while a load is on its way are missing from its answer.
  let changesDuringLoad: Change[] | null = null

  function upsert<T extends { id: string }>(rows: T[], row: T) {
    const index = rows.findIndex(candidate => candidate.id === row.id)
    if (index === -1) rows.push(row)
    else rows[index] = row
  }

  function apply(change: Change) {
    changesDuringLoad?.push(change)
    switch (change.kind) {
      case 'participant':
        if (!removedIds.has(change.row.id)) upsert(participants.value, change.row)
        break
      case 'participant-removed':
        removedIds.add(change.id)
        participants.value = participants.value.filter(participant => participant.id !== change.id)
        logs.value = logs.value.filter(log => log.participantId !== change.id)
        break
      case 'log':
        if (!removedIds.has(change.row.id) && !removedIds.has(change.row.participantId)) upsert(logs.value, change.row)
        break
      case 'log-removed':
        removedIds.add(change.id)
        logs.value = logs.value.filter(log => log.id !== change.id)
        break
      case 'config':
        config.value = change.row
        break
    }
  }

  function replaceAll(snapshot: Snapshot) {
    participants.value = snapshot.participants
    logs.value = snapshot.logs
    config.value = snapshot.config
  }

  let loading: Promise<void> | null = null
  let loadAgain = false

  /** Loads everything. Calls made during a load share one more load afterwards. */
  function refresh(): Promise<void> {
    if (loading) {
      loadAgain = true
      return loading
    }
    loading = (async () => {
      do {
        loadAgain = false
        changesDuringLoad = []
        try {
          // The answer has to include what was changed here just before.
          await lastWrite
          const snapshot = await backend!.load()
          const missed = changesDuringLoad
          changesDuringLoad = null
          replaceAll(snapshot)
          missed.forEach(apply)
          isLoaded.value = true
          loadFailed.value = false
        } catch (error) {
          console.error('Could not load the contest', error)
          changesDuringLoad = null
          loadFailed.value = true
        }
      } while (loadAgain)
      loading = null
    })()
    return loading
  }

  /** Returns a function that stops everything again. */
  function start(source: Backend): () => void {
    backend = source
    isShared.value = source.shared

    refresh()
    const unsubscribe = source.subscribe({
      onChange: apply,
      onStale: refresh,
      onLive: (live) => { isLive.value = live },
    })

    const clock = setInterval(() => { now.value = Date.now() }, 1000)
    // Live updates stop while the connection recovers, and a single one can get lost at any time.
    const retry = setInterval(() => { if (loadFailed.value || !isLive.value) refresh() }, 10_000)
    const recheck = setInterval(() => { if (isShared.value) refresh() }, 60_000)
    // Phones cut connections in the background without telling the page.
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)

    return () => {
      unsubscribe()
      clearInterval(clock)
      clearInterval(retry)
      clearInterval(recheck)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }

  // --- Changing things ---

  /**
   * Shows a change at once and saves it behind the scenes.
   * If saving fails the change is taken back, and the promise rejects.
   */
  async function save<T>(optimistic: Change[], revert: () => void, write: (backend: Backend) => Promise<T>): Promise<T> {
    optimistic.forEach(apply)
    const result = lastWrite.then(() => write(backend!))
    lastWrite = result.catch(() => {})
    try {
      return await result
    } catch (error) {
      changesDuringLoad = changesDuringLoad?.filter(change => !optimistic.includes(change)) ?? null
      revert()
      // A request can time out here and still have reached the server.
      refresh()
      throw error
    }
  }

  function findParticipant(id: string): Participant | undefined {
    return participants.value.find(participant => participant.id === id)
  }

  async function addPuffer(guestId: string, id = newLogId()) {
    const row: PufferLog = { id, participantId: guestId, eatenAt: Date.now() }
    removedIds.delete(id)
    now.value = Date.now()
    const saved = await save(
      [{ kind: 'log', row }],
      () => { logs.value = logs.value.filter(log => log.id !== id) },
      source => source.addLog(row),
    )
    apply({ kind: 'log', row: saved })
  }

  async function removePuffer(logId: string) {
    const row = logs.value.find(log => log.id === logId)
    if (!row) return
    await save(
      [{ kind: 'log-removed', id: logId }],
      () => {
        removedIds.delete(logId)
        apply({ kind: 'log', row })
      },
      source => source.removeLog(logId),
    )
  }

  async function removeLastPuffer(guestId: string) {
    const last = guests.value.find(guest => guest.id === guestId)?.logs.at(-1)
    if (last) await removePuffer(last.id)
  }

  async function addGuests(newGuests: NewGuest[]) {
    const taken = new Set(guests.value.map(guest => guest.seat))
    const createdAt = Date.now()
    const rows = newGuests.map((guest, index): Participant => {
      const seat = firstFreeSeat(taken)
      taken.add(seat)
      return {
        id: crypto.randomUUID(),
        name: guest.name.trim(),
        gender: guest.gender,
        seat,
        isOut: false,
        pausedUntil: null,
        createdAt: createdAt + index,
      }
    })
    const ids = new Set(rows.map(row => row.id))
    await save(
      rows.map(row => ({ kind: 'participant', row })),
      () => { participants.value = participants.value.filter(participant => !ids.has(participant.id)) },
      source => source.addParticipants(rows),
    )
  }

  async function updateGuest(id: string, patch: ParticipantPatch) {
    const before = findParticipant(id)
    if (!before) return
    await save(
      [{ kind: 'participant', row: { ...before, ...patch } }],
      () => apply({ kind: 'participant', row: before }),
      source => source.updateParticipant(id, patch),
    )
  }

  const startBreak = (id: string) => updateGuest(id, { isOut: false, pausedUntil: Date.now() + BREAK_MS })
  const markOut = (id: string) => updateGuest(id, { isOut: true, pausedUntil: null })
  const bringBack = (id: string) => updateGuest(id, { isOut: false, pausedUntil: null })

  async function removeGuest(id: string) {
    const before = findParticipant(id)
    if (!before) return
    const ownLogs = logs.value.filter(log => log.participantId === id)
    await save(
      [{ kind: 'participant-removed', id }],
      () => {
        removedIds.delete(id)
        apply({ kind: 'participant', row: before })
        ownLogs.forEach(row => apply({ kind: 'log', row }))
      },
      source => source.removeParticipant(id),
    )
  }

  /** Moves a guest to a seat. Whoever sits there takes the guest's old seat. */
  async function moveGuest(id: string, seat: number) {
    const guest = guests.value.find(candidate => candidate.id === id)
    if (!guest || guest.seat === seat) return
    const moves = [{ id, seat }]
    const occupant = guests.value.find(candidate => candidate.seat === seat)
    if (occupant) moves.push({ id: occupant.id, seat: guest.seat })

    const before = moves.map(move => findParticipant(move.id)!)
    await save(
      moves.map((move, index) => ({ kind: 'participant', row: { ...before[index]!, seat: move.seat } })),
      () => before.forEach(row => apply({ kind: 'participant', row })),
      source => Promise.all(moves.map(move => source.updateParticipant(move.id, { seat: move.seat }))),
    )
  }

  async function setFrozen(isFrozen: boolean) {
    const before = config.value
    await save(
      [{ kind: 'config', row: { ...before, isFrozen } }],
      () => apply({ kind: 'config', row: before }),
      source => source.updateConfig({ isFrozen }),
    )
  }

  async function reset(keepGuests: boolean) {
    await save([], () => {}, source => source.reset(keepGuests))
    await refresh()
  }

  return {
    config, now, isLoaded, loadFailed, isShared, isOffline,
    guests, ranking, startedAt, clockAt, isFromEarlier, isOver, suggestions, totalCount, totalGrams, totalKcal,
    start, refresh,
    addPuffer, removePuffer, removeLastPuffer,
    addGuests, updateGuest, startBreak, markOut, bringBack, removeGuest, moveGuest,
    setFrozen, reset,
  }
})
