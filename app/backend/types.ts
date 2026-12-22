import type { EventConfig, Participant, PufferLog } from '~/utils/contest'

export interface Snapshot {
  participants: Participant[]
  logs: PufferLog[]
  config: EventConfig
}

/** One thing that changed. Applying the same change twice has no further effect. */
export type Change =
  | { kind: 'participant', row: Participant }
  | { kind: 'participant-removed', id: string }
  | { kind: 'log', row: PufferLog }
  | { kind: 'log-removed', id: string }
  | { kind: 'config', row: EventConfig }

export type ParticipantPatch = Partial<Omit<Participant, 'id' | 'createdAt'>>

export interface Listener {
  /** Something changed on another screen. */
  onChange: (change: Change) => void
  /** Changes may have been missed, so everything has to be loaded again. */
  onStale: () => void
  /** Whether live updates are arriving. */
  onLive: (live: boolean) => void
}

/** Where the contest is stored. Every method rejects when the change was not saved. */
export interface Backend {
  /** False when the data stays in this browser. */
  shared: boolean
  load: () => Promise<Snapshot>
  subscribe: (listener: Listener) => () => void
  addParticipants: (rows: Participant[]) => Promise<void>
  updateParticipant: (id: string, patch: ParticipantPatch) => Promise<void>
  removeParticipant: (id: string) => Promise<void>
  /** Returns the saved row, which carries the server's time. */
  addLog: (row: PufferLog) => Promise<PufferLog>
  removeLog: (id: string) => Promise<void>
  updateConfig: (config: EventConfig) => Promise<void>
  /** Deletes all puffers, and the guests too unless they should stay. */
  reset: (keepGuests: boolean) => Promise<void>
}
