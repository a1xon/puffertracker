import { useI18n } from 'vue-i18n'
import { KCAL_PER_PUFFER } from '~/utils/contest'
import type { Guest } from '~/utils/contest'

/** The small line under a guest's name on the display. */
export function useGuestNote() {
  const { t, n } = useI18n()

  return function note(guest: Guest): string {
    if (guest.status === 'out') return t('guest.out')
    if (guest.status === 'paused') return t('display.onBreak')
    if (guest.count === 0) return t('guest.nothingYet')
    return t('stats.kcal', { n: n(guest.count * KCAL_PER_PUFFER) })
  }
}
