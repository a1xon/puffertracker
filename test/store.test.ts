import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Backend, Listener, Snapshot } from '~/backend/types'
import { useEventStore } from '~/stores/event'

/** A server in memory. `hold()` keeps its answers back, `failNext()` breaks the next write. */
function createServer() {
  const data: Snapshot = { participants: [], logs: [], config: { isFrozen: false } }
  let listener: Listener | null = null
  let gate: Promise<void> = Promise.resolve()
  let failure: 'before' | 'after' | null = null

  async function write(change: () => void) {
    await gate
    const failsNow = failure
    failure = null
    if (failsNow !== 'before') change()
    if (failsNow) throw new Error('no connection')
  }

  const backend: Backend = {
    shared: true,
    load: async () => {
      const copy = structuredClone(data)
      await gate
      return copy
    },
    subscribe: (value) => {
      listener = value
      return () => { listener = null }
    },
    addParticipants: rows => write(() => data.participants.push(...rows)),
    updateParticipant: (id, patch) => write(() => {
      Object.assign(data.participants.find(row => row.id === id)!, patch)
    }),
    removeParticipant: id => write(() => {
      data.participants = data.participants.filter(row => row.id !== id)
      data.logs = data.logs.filter(row => row.participantId !== id)
    }),
    addLog: async (row) => {
      await write(() => { if (!data.logs.some(log => log.id === row.id)) data.logs.push(row) })
      return row
    },
    removeLog: id => write(() => { data.logs = data.logs.filter(row => row.id !== id) }),
    updateConfig: config => write(() => { data.config = config }),
    reset: keepGuests => write(() => {
      data.logs = []
      if (!keepGuests) data.participants = []
    }),
  }

  return {
    data,
    backend,
    get listener() { return listener! },
    failNext: (when: 'before' | 'after' = 'before') => { failure = when },
    hold: () => {
      let release!: () => void
      gate = new Promise((resolve) => { release = resolve })
      return release
    },
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 5))

let server: ReturnType<typeof createServer>
let store: ReturnType<typeof useEventStore>
let stop: () => void

beforeEach(async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  vi.stubGlobal('window', new EventTarget())
  vi.spyOn(console, 'error').mockImplementation(() => {})
  setActivePinia(createPinia())
  server = createServer()
  store = useEventStore()
  stop = store.start(server.backend)
  await settle()
  await store.addGuests([{ name: 'Nina', gender: 'f' }, { name: ' Max ', gender: 'm' }])
})

afterEach(() => {
  stop()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const nina = () => store.guests.find(guest => guest.name === 'Nina')!
const max = () => store.guests.find(guest => guest.name === 'Max')!

describe('counting', () => {
  it('shows a puffer before the server has answered', async () => {
    const release = server.hold()
    const adding = store.addPuffer(nina().id)
    expect(nina().count).toBe(1)
    release()
    await adding
    expect(server.data.logs).toHaveLength(1)
    expect(nina().count).toBe(1)
  })

  it('takes the puffer back when saving fails', async () => {
    server.failNext()
    await expect(store.addPuffer(nina().id)).rejects.toThrow()
    await settle()
    expect(nina().count).toBe(0)
  })

  it('counts once when the answer got lost and the tap is repeated', async () => {
    server.failNext('after')
    await expect(store.addPuffer(nina().id, '77')).rejects.toThrow()
    await store.addPuffer(nina().id, '77')
    await settle()
    expect(server.data.logs).toHaveLength(1)
    expect(nina().count).toBe(1)
  })

  it('counts once when the live update arrives before the answer', async () => {
    const release = server.hold()
    const adding = store.addPuffer(nina().id, '5')
    server.listener.onChange({ kind: 'log', row: { id: '5', participantId: nina().id, eatenAt: 9 } })
    release()
    await adding
    expect(nina().count).toBe(1)
  })

  it('undoes a puffer that is still being saved', async () => {
    const release = server.hold()
    const adding = store.addPuffer(nina().id, '5')
    const removing = store.removePuffer('5')
    expect(nina().count).toBe(0)
    release()
    await Promise.all([adding, removing])
    expect(server.data.logs).toHaveLength(0)
    expect(nina().count).toBe(0)
  })

  it('ignores a late message about a puffer that was taken back', async () => {
    await store.addPuffer(nina().id, '5')
    await store.removeLastPuffer(nina().id)
    server.listener.onChange({ kind: 'log', row: { id: '5', participantId: nina().id, eatenAt: 9 } })
    expect(nina().count).toBe(0)
  })

  it('does nothing when there is no puffer to take back', async () => {
    await store.removeLastPuffer(nina().id)
    expect(nina().count).toBe(0)
  })
})

describe('other screens', () => {
  it('keeps a change that arrives during a load', async () => {
    const release = server.hold()
    const loading = store.refresh()
    await settle()
    server.listener.onChange({ kind: 'log', row: { id: '8', participantId: max().id, eatenAt: 9 } })
    release()
    await loading
    expect(max().count).toBe(1)
  })

  it('loads again after a dropped connection', async () => {
    server.data.logs.push({ id: '9', participantId: nina().id, eatenAt: 9 })
    server.listener.onLive(false)
    expect(store.isOffline).toBe(true)
    server.listener.onLive(true)
    server.listener.onStale()
    await settle()
    expect(store.isOffline).toBe(false)
    expect(nina().count).toBe(1)
  })

  it('removes a guest together with the puffers', () => {
    const id = nina().id
    server.listener.onChange({ kind: 'log', row: { id: '3', participantId: id, eatenAt: 9 } })
    server.listener.onChange({ kind: 'participant-removed', id })
    expect(store.guests).toHaveLength(1)
    expect(store.totalCount).toBe(0)
  })
})

describe('guests', () => {
  it('trims names and fills seats from the front', () => {
    expect(store.guests.map(guest => [guest.name, guest.seat])).toEqual([['Nina', 0], ['Max', 1]])
  })

  it('swaps two guests and saves both seats', async () => {
    await store.moveGuest(nina().id, 1)
    expect([nina().seat, max().seat]).toEqual([1, 0])
    expect(server.data.participants.map(row => row.seat).sort()).toEqual([0, 1])
  })

  it('moves a guest to a free seat', async () => {
    await store.moveGuest(nina().id, 6)
    expect([nina().seat, max().seat]).toEqual([6, 1])
  })

  it('puts everyone back when moving fails', async () => {
    server.failNext()
    await expect(store.moveGuest(nina().id, 6)).rejects.toThrow()
    await settle()
    expect(nina().seat).toBe(0)
  })

  it('starts and ends a break', async () => {
    await store.startBreak(nina().id)
    expect(nina().status).toBe('paused')
    await store.markOut(nina().id)
    expect(nina().status).toBe('out')
    await store.bringBack(nina().id)
    expect(nina().status).toBe('active')
  })

  it('brings a guest back with all puffers when removing fails', async () => {
    await store.addPuffer(nina().id)
    server.failNext()
    await expect(store.removeGuest(nina().id)).rejects.toThrow()
    await settle()
    expect(nina().count).toBe(1)
  })
})

describe('the whole contest', () => {
  it('suggests nobody while counting is stopped', async () => {
    expect(store.suggestions).toHaveLength(2)
    await store.setFrozen(true)
    expect(store.suggestions).toHaveLength(0)
  })

  it('keeps the guests for a new round', async () => {
    await store.addPuffer(nina().id)
    await store.reset(true)
    expect([store.guests.length, store.totalCount]).toEqual([2, 0])
  })

  it('can delete everything', async () => {
    await store.addPuffer(nina().id)
    await store.reset(false)
    expect([store.guests.length, store.totalCount]).toEqual([0, 0])
  })
})
