import { useI18n } from 'vue-i18n'
import { MINUTE } from '~/utils/contest'

export function useTimeText() {
  const { t } = useI18n()

  /** "just now", "14 min ago", "3 h ago", "5 days ago" */
  function ago(ms: number): string {
    const minutes = Math.floor(ms / MINUTE)
    if (minutes < 1) return t('time.justNow')
    if (minutes < 100) return t('time.minutesAgo', { n: minutes })
    const hours = Math.floor(minutes / 60)
    if (hours < 48) return t('time.hoursAgo', { n: hours })
    return t('time.daysAgo', { n: Math.floor(hours / 24) })
  }

  /** "14 min", "2 h 14 min" */
  function duration(ms: number): string {
    const minutes = Math.max(0, Math.floor(ms / MINUTE))
    return minutes < 60
      ? t('time.minutes', { n: minutes })
      : t('time.hoursMinutes', { h: Math.floor(minutes / 60), m: minutes % 60 })
  }

  return { ago, duration }
}
