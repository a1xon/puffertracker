import { useIntervalFn } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEventStore } from '~/stores/event'
import { MINUTE, isCook } from '~/utils/contest'

const COMMENT_TIME = 12_000
const LONG_WAIT = 25 * MINUTE

/** The headline above the race, empty until somebody has eaten, and a remark below it that changes every few seconds. */
export function useCommentary() {
  const { t } = useI18n()
  const store = useEventStore()

  const headline = computed(() => {
    const [first, ...rest] = store.ranking
    if (!first) return t('headline.noGuests')
    if (first.count === 0) return store.config.isFrozen ? t('headline.nobodyAte') : ''

    const tied = rest.filter(guest => guest.rank === 1)
    const state = store.isOver ? 'final' : 'live'
    if (tied.length === 0) return t(`headline.${state}.leader`, { name: first.name, n: first.count }, first.count)
    if (tied.length === 1) {
      return t(`headline.${state}.tieTwo`, { a: first.name, b: tied[0]!.name, n: first.count }, first.count)
    }
    return t(`headline.${state}.tieMany`, { guests: tied.length + 1, n: first.count }, first.count)
  })

  const comments = computed(() => {
    if (store.totalCount === 0 || store.isOver) return []
    const lines: string[] = []
    const active = store.ranking.filter(guest => guest.status === 'active' && !isCook(guest))
    const leader = store.ranking[0]!
    const second = store.ranking[1]

    if (second && leader.count > second.count) {
      const gap = leader.count - second.count
      lines.push(t('comment.chaser', { name: second.name, n: gap }, gap))
    }

    if (leader.count > 20) lines.push(t('comment.leaderOver20', { name: leader.name }))
    else if (leader.count > 10) lines.push(t('comment.leaderOver10', { name: leader.name }))
    else if (leader.count > 5) lines.push(t('comment.leaderOver5', { name: leader.name }))

    const fastest = active.reduce((best, guest) => guest.recentCount > best.recentCount ? guest : best, active[0]!)
    if (fastest && fastest.recentCount > 1) {
      lines.push(t('comment.fastest', { name: fastest.name, n: fastest.recentCount }, fastest.recentCount))
    }

    const last = active.at(-1)
    if (last && active.length > 2 && last.count < active.at(-2)!.count) {
      lines.push(t('comment.last', { name: last.name, n: last.count }, last.count))
    }

    const waiting = store.suggestions.reduce<typeof store.suggestions[number] | null>(
      (longest, entry) => !longest || entry.waitingMs > longest.waitingMs ? entry : longest, null)
    if (waiting && waiting.waitingMs > LONG_WAIT) {
      const minutes = Math.floor(waiting.waitingMs / MINUTE)
      lines.push(t('comment.longWait', { name: waiting.guest.name, n: minutes }))
    }
    return lines
  })

  const turn = ref(0)
  useIntervalFn(() => { turn.value++ }, COMMENT_TIME)
  const comment = computed(() => comments.value.length ? comments.value[turn.value % comments.value.length]! : '')

  return { headline, comment }
}
