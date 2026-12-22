import { createClient } from '@supabase/supabase-js'
import type { EventConfig, Gender, Participant, PufferLog } from '~/utils/contest'
import type { Backend, ParticipantPatch } from './types'

interface ParticipantRow {
  id: string
  name: string
  gender: Gender | null
  seat_order: number | null
  is_knocked_out: boolean | null
  paused_until: string | null
  created_at: string | null
}

interface LogRow {
  id: number
  participant_id: string | null
  eaten_at: string | null
}

interface ConfigRow {
  is_frozen: boolean | null
}

const PAGE_SIZE = 1000
const REQUEST_TIMEOUT = 8000

const toTime = (value: string | null) => value ? Date.parse(value) : 0

const toParticipant = (row: ParticipantRow): Participant => ({
  id: row.id,
  name: row.name,
  gender: row.gender,
  seat: row.seat_order ?? 0,
  isOut: row.is_knocked_out ?? false,
  pausedUntil: row.paused_until ? Date.parse(row.paused_until) : null,
  createdAt: toTime(row.created_at),
})

const toLog = (row: LogRow): PufferLog => ({
  id: String(row.id),
  participantId: row.participant_id ?? '',
  eatenAt: toTime(row.eaten_at),
})

const toConfig = (row: ConfigRow): EventConfig => ({
  isFrozen: row.is_frozen ?? false,
})

function fromPatch(patch: ParticipantPatch): Partial<ParticipantRow> {
  const row: Partial<ParticipantRow> = {}
  if (patch.name !== undefined) row.name = patch.name
  if (patch.gender !== undefined) row.gender = patch.gender
  if (patch.seat !== undefined) row.seat_order = patch.seat
  if (patch.isOut !== undefined) row.is_knocked_out = patch.isOut
  if (patch.pausedUntil !== undefined) {
    row.paused_until = patch.pausedUntil === null ? null : new Date(patch.pausedUntil).toISOString()
  }
  return row
}

/** A request on bad Wi-Fi should fail while the cook is still looking, not a minute later. */
const fetchWithTimeout: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT)
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  return fetch(input, { ...init, signal })
}

export function createSupabaseBackend(url: string, key: string): Backend {
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchWithTimeout },
  })

  async function loadLogs(): Promise<PufferLog[]> {
    const logs: PufferLog[] = []
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data } = await client.from('puffer_logs').select('*')
        .order('eaten_at').order('id')
        .range(from, from + PAGE_SIZE - 1)
        .throwOnError()
      logs.push(...(data as LogRow[]).map(toLog))
      if (data.length < PAGE_SIZE) return logs
    }
  }

  return {
    shared: true,

    async load() {
      const [participants, logs, config] = await Promise.all([
        client.from('participants').select('*').throwOnError(),
        loadLogs(),
        client.from('event_config').select('*').eq('id', 1).single().throwOnError(),
      ])
      return {
        participants: (participants.data as ParticipantRow[]).map(toParticipant),
        logs,
        config: toConfig(config.data as ConfigRow),
      }
    },

    subscribe({ onChange, onStale, onLive }) {
      const channel = client.channel('contest')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'participants' }, (payload) => {
          if (payload.eventType === 'DELETE') onChange({ kind: 'participant-removed', id: payload.old.id })
          else onChange({ kind: 'participant', row: toParticipant(payload.new as ParticipantRow) })
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'puffer_logs' }, (payload) => {
          if (payload.eventType === 'DELETE') onChange({ kind: 'log-removed', id: String(payload.old.id) })
          else onChange({ kind: 'log', row: toLog(payload.new as LogRow) })
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'event_config' }, (payload) => {
          onChange({ kind: 'config', row: toConfig(payload.new as ConfigRow) })
        })
        // Being connected is not enough: the database only starts to report changes with this message,
        // which can take seconds when the project was idle. Nothing is replayed, so load once it is there.
        .on('system', {}, (message: { extension: string, status: string }) => {
          if (message.extension !== 'postgres_changes') return
          const live = message.status === 'ok'
          onLive(live)
          if (live) onStale()
        })
        .subscribe((status) => {
          if (status !== 'SUBSCRIBED') onLive(false)
        })
      return () => {
        client.removeChannel(channel)
      }
    },

    async addParticipants(rows) {
      await client.from('participants').upsert(rows.map(row => ({
        id: row.id,
        created_at: new Date(row.createdAt).toISOString(),
        ...fromPatch(row),
      })), { ignoreDuplicates: true }).throwOnError()
    },

    async updateParticipant(id, patch) {
      await client.from('participants').update(fromPatch(patch)).eq('id', id).throwOnError()
    },

    async removeParticipant(id) {
      await client.from('participants').delete().eq('id', id).throwOnError()
    },

    async addLog(row) {
      const table = client.from('puffer_logs')
      await table.upsert({ id: Number(row.id), participant_id: row.participantId }, { ignoreDuplicates: true }).throwOnError()
      const { data } = await table.select('*').eq('id', Number(row.id)).single().throwOnError()
      return toLog(data as LogRow)
    },

    async removeLog(id) {
      await client.from('puffer_logs').delete().eq('id', Number(id)).throwOnError()
    },

    async updateConfig({ isFrozen }) {
      await client.from('event_config').update({ is_frozen: isFrozen }).eq('id', 1).throwOnError()
    },

    async reset(keepGuests) {
      // Puffers go with their guest, so one table is enough. The API refuses a delete without a filter.
      await client.from(keepGuests ? 'puffer_logs' : 'participants').delete().not('id', 'is', null).throwOnError()
      if (keepGuests) {
        await client.from('participants').update({ is_knocked_out: false, paused_until: null }).not('id', 'is', null).throwOnError()
      }
      await client.from('event_config').update({ is_frozen: false }).eq('id', 1).throwOnError()
    },
  }
}
