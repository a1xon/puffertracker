import { useEventListener, useWakeLock } from '@vueuse/core'
import { computed, onMounted } from 'vue'

/** Keeps the screen on. Some browsers only allow it after the first tap, so it tries again then. */
export function useKeepAwake() {
  const { isSupported, isActive, request } = useWakeLock()

  const tryRequest = () => {
    if (isSupported.value && !isActive.value) request('screen').catch(() => {})
  }
  onMounted(tryRequest)
  useEventListener('pointerup', tryRequest)

  return { isAwake: computed(() => isSupported.value && isActive.value) }
}
