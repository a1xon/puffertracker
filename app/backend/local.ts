import type { Backend, Snapshot } from './types'

const STORAGE_KEY = 'puffertracker'

/** Keeps the contest in this browser. Other tabs of the same browser stay in step. */
export function createLocalBackend(storage: Storage = window.localStorage): Backend {
  function read(): Snapshot {
    const saved = storage.getItem(STORAGE_KEY)
    if (saved) return JSON.parse(saved)
    const empty: Snapshot = { participants: [], logs: [], config: { isFrozen: false } }
    storage.setItem(STORAGE_KEY, JSON.stringify(empty))
    return empty
  }

  function change(edit: (snapshot: Snapshot) => void) {
    const snapshot = read()
    edit(snapshot)
    storage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
  }

  return {
    shared: false,

    async load() {
      return read()
    },

    subscribe({ onStale, onLive }) {
      const onStorage = (event: StorageEvent) => {
        if (event.key === STORAGE_KEY || event.key === null) onStale()
      }
      window.addEventListener('storage', onStorage)
      onLive(true)
      return () => window.removeEventListener('storage', onStorage)
    },

    async addParticipants(rows) {
      change(({ participants }) => {
        const known = new Set(participants.map(participant => participant.id))
        participants.push(...rows.filter(row => !known.has(row.id)))
      })
    },

    async updateParticipant(id, patch) {
      change(({ participants }) => {
        const participant = participants.find(candidate => candidate.id === id)
        if (participant) Object.assign(participant, patch)
      })
    },

    async removeParticipant(id) {
      change((snapshot) => {
        snapshot.participants = snapshot.participants.filter(participant => participant.id !== id)
        snapshot.logs = snapshot.logs.filter(log => log.participantId !== id)
      })
    },

    async addLog(row) {
      change(({ logs }) => {
        if (!logs.some(log => log.id === row.id)) logs.push(row)
      })
      return row
    },

    async removeLog(id) {
      change((snapshot) => {
        snapshot.logs = snapshot.logs.filter(log => log.id !== id)
      })
    },

    async updateConfig(config) {
      change((snapshot) => { snapshot.config = config })
    },

    async reset(keepGuests) {
      change((snapshot) => {
        snapshot.logs = []
        snapshot.participants = keepGuests
          ? snapshot.participants.map(participant => ({ ...participant, isOut: false, pausedUntil: null }))
          : []
        snapshot.config = { isFrozen: false }
      })
    },
  }
}
