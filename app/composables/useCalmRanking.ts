import { watchDebounced } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { useEventStore } from '~/stores/event'
import { keepPlaces } from '~/utils/contest'

/** So long nothing may be counted before the guests change places. */
export const CALM_TIME = 10_000

/**
 * The guests in the order the display shows them. Counts and ranks are always up to date, but nobody
 * changes places until it has been calm for a while, so everyone sees the puffer land first.
 */
export function useCalmRanking() {
  const store = useEventStore()
  /** Who stood where, and with how many puffers, when the places were last given out. */
  const places = ref(new Map<string, number>())

  function sort() {
    places.value = new Map(store.ranking.map(guest => [guest.id, guest.count]))
  }

  watch(() => store.isLoaded, sort, { immediate: true })
  watchDebounced(() => store.ranking.map(guest => `${guest.id} ${guest.count}`).join(';'), sort, { debounce: CALM_TIME })

  return computed(() => keepPlaces(store.ranking, places.value))
}
