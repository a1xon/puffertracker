import { useEventListener, useIntervalFn } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'

/**
 * Keeps the screen on. Browsers drop the lock when the page is hidden or the battery is low, and some only
 * give it after the first tap. So it asks again on every such occasion, and every 15 seconds.
 */
export function useKeepAwake() {
  const lock = shallowRef<WakeLockSentinel | null>(null)
  let isAsking = false
  let isGone = false

  async function ask() {
    if (lock.value || isAsking || isGone || document.visibilityState !== 'visible' || !navigator.wakeLock) return
    isAsking = true
    try {
      const next = await navigator.wakeLock.request('screen')
      if (isGone) return void next.release()
      next.addEventListener('release', () => {
        lock.value = null
        ask()
      })
      lock.value = next.released ? null : next
    } catch {
      // Refused for now. The next occasion tries again.
    } finally {
      isAsking = false
    }
  }

  onMounted(ask)
  useEventListener(['pointerup', 'keyup'], ask)
  useEventListener(() => document, ['visibilitychange', 'fullscreenchange'], ask)
  useIntervalFn(ask, 15_000)
  onBeforeUnmount(() => {
    isGone = true
    lock.value?.release()
  })

  return { isAwake: computed(() => lock.value !== null) }
}
