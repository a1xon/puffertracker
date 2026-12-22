import { createLocalBackend } from '~/backend/local'
import { createSupabaseBackend } from '~/backend/supabase'
import { useEventStore } from '~/stores/event'

export default defineNuxtPlugin({
  name: 'backend',
  dependsOn: ['pinia'],
  setup() {
    const { supabaseUrl, supabaseKey } = useRuntimeConfig().public
    const backend = supabaseUrl && supabaseKey
      ? createSupabaseBackend(supabaseUrl, supabaseKey)
      : createLocalBackend()
    const stop = useEventStore().start(backend)
    if (import.meta.hot) import.meta.hot.dispose(stop)
  },
})
