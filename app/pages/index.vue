<template>
  <div ref="screen" class="display on-cobalt" :class="{ 'cursor-none': isFullscreen && isIdle }">
    <header class="flex flex-wrap items-start justify-between gap-x-10 gap-y-3">
      <div class="min-w-0 flex-1 basis-80">
        <h1 class="headline font-display leading-[1.05]">{{ headline }}</h1>
        <p class="remark mt-2 min-h-[1.4em] leading-snug text-cobalt-300">{{ comment }}</p>
      </div>
      <div v-if="store.totalCount" class="lg:text-right">
        <p class="total font-display leading-[1.05] text-puffer-300">{{ t('stats.puffers', { n: n(store.totalCount) }, store.totalCount) }}</p>
        <p class="remark mt-2 text-cobalt-300">{{ totals }}</p>
      </div>
    </header>

    <p v-if="store.isOffline" class="rounded-xl bg-danger px-4 py-2 font-semibold" role="alert">{{ t('error.offline') }}</p>

    <!-- Without 3D, before the first puffer: the table is laid. -->
    <ul v-if="!has3d && store.guests.length && store.totalCount === 0" class="laid-table">
      <li v-for="guest in store.guests" :key="guest.id" class="flex min-w-0 flex-col items-center gap-3">
        <GuestPlate :seed="guest.id" class="laid-plate" />
        <span class="remark max-w-full truncate font-bold leading-tight">{{ guest.name }}</span>
      </li>
    </ul>

    <div v-else-if="store.guests.length" class="content" :class="{ 'content-table': has3d, 'content-alone': !store.totalCount }">
      <PufferTable v-if="has3d" class="table-3d" :guests="store.ranking" @unsupported="has3d = false" />
      <TransitionGroup v-else ref="race" tag="ol" name="race" class="race" :style="{ '--rows': store.ranking.length }">
        <RaceRow
          v-for="guest in store.ranking"
          ref="rows"
          :key="guest.id"
          :guest="guest"
          :size="pufferSize"
          :step="pufferStep"
          :compact="store.ranking.length > 15"
        />
      </TransitionGroup>

      <aside v-if="store.totalCount" class="side">
        <section v-if="next.length">
          <h2 class="mb-1 font-semibold">{{ t('next.title') }}</h2>
          <ol class="grid grid-cols-3 gap-x-4">
            <li v-for="({ guest, waitingMs }, index) in next" :key="guest.id" class="min-w-0">
              <span class="next-name block truncate font-bold leading-tight" :class="{ 'text-puffer-300': index === 0 }">{{ guest.name }}</span>
              <span class="block leading-tight text-cobalt-300">{{ t('next.waiting', { time: duration(waitingMs) }) }}</span>
            </li>
          </ol>
        </section>
        <TimeChart class="chart" :title="t('chart.guests')" :series="guestLines" :start="store.startedAt" :end="chartEnd" named />
        <TimeChart class="chart" :title="t('chart.total')" :series="totalLine" :start="store.startedAt" :end="chartEnd" filled />
      </aside>
    </div>
    <div v-else class="flex flex-1 items-center justify-center">
      <p v-if="!store.isLoaded" class="remark">{{ store.loadFailed ? t('error.loadFailed') : t('loading') }}</p>
      <NuxtLink v-else to="/control" class="button bg-puffer-300 text-cobalt-900 hover:bg-puffer-200">{{ t('display.addGuests') }}</NuxtLink>
    </div>

    <footer v-show="!isFullscreen || !isIdle" class="controls" :class="{ 'controls-floating': isFullscreen }">
      <p v-if="!isAwake" class="mr-auto text-cobalt-300">{{ t('display.mayTurnOff') }}</p>
      <NuxtLink v-if="!isFullscreen" to="/control" class="screen-button">{{ t('display.openControl') }}</NuxtLink>
      <button v-if="isSupported" class="screen-button" @click="toggle">
        {{ isFullscreen ? t('display.exitFullScreen') : t('display.fullScreen') }}
      </button>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { useElementSize, useFullscreen, useIdle } from '@vueuse/core'
import { computed, ref } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCommentary } from '~/composables/useCommentary'
import { useKeepAwake } from '~/composables/useKeepAwake'
import { useTimeText } from '~/composables/useTimeText'
import { useEventStore } from '~/stores/event'
import { MINUTE, cumulative } from '~/utils/contest'
import type { ChartLine } from '~/components/TimeChart.vue'

const { t, n } = useI18n()
const { duration } = useTimeText()
const { headline, comment } = useCommentary()
const { isAwake } = useKeepAwake()
const store = useEventStore()

const screen = ref<HTMLElement | null>(null)
const { isSupported, isFullscreen, toggle } = useFullscreen(screen)
const { idle: isIdle } = useIdle(3000)

/** Turns false where 3D is missing or too slow, which then shows the flat rows. */
const has3d = ref(true)

const next = computed(() => store.suggestions.slice(0, 3))

const chartEnd = computed(() => Math.max(store.startedAt + MINUTE, store.clockAt))

const totals = computed(() => [
  t('stats.withMash', {
    weight: t('stats.weight', { n: n(store.totalGrams / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }),
    kcal: t('stats.kcal', { n: n(store.totalKcal) }),
  }),
  duration(chartEnd.value - store.startedAt),
].join(', '))

// --- The race: every row uses the same spacing, so its length shows the count ---

const race = ref<ComponentPublicInstance | null>(null)
const rows = ref<{ track: HTMLElement | null }[]>([])
const { height: raceHeight } = useElementSize(race)
const { width: trackWidth } = useElementSize(computed(() => rows.value[0]?.track))
const maxCount = computed(() => store.ranking[0]?.count ?? 0)

const pufferSize = computed(() => {
  const rowHeight = raceHeight.value / Math.max(1, store.ranking.length)
  // On a narrow screen puffers get smaller before they hide more than 60% of each other.
  const widthLimit = trackWidth.value / (1 + 0.4 * Math.max(0, maxCount.value - 1))
  return Math.max(24, Math.min(72, rowHeight * 0.86, widthLimit))
})
/** Puffers overlap once they no longer fit side by side. */
const pufferStep = computed(() =>
  Math.min(pufferSize.value * 1.04, Math.max(0, trackWidth.value - pufferSize.value) / Math.max(1, maxCount.value - 1)))

// --- Charts ---

const guestLines = computed<ChartLine[]>(() => store.ranking
  .filter(guest => guest.count > 0)
  .map(guest => ({
    id: guest.id,
    name: guest.name,
    points: cumulative(guest.logs, store.startedAt, chartEnd.value),
    isHighlighted: guest.rank === 1,
  })))

const totalLine = computed<ChartLine[]>(() => [{
  id: 'total',
  name: t('chart.total'),
  points: cumulative(store.ranking.flatMap(guest => guest.logs), store.startedAt, chartEnd.value),
  isHighlighted: true,
}])
</script>

<style scoped>
@reference "~/assets/css/main.css";

.display {
  @apply flex min-h-dvh flex-col gap-5 overflow-y-auto bg-cobalt-800 p-4 text-white sm:p-6;
}

.headline,
.total {
  font-size: clamp(2rem, 3.4vw, 4.5rem);
}

.remark {
  font-size: clamp(1.1rem, 1.5vw, 1.9rem);
}

.laid-table {
  @apply grid flex-1 content-center items-center gap-x-4 gap-y-8;
  grid-template-columns: repeat(auto-fit, minmax(max(6rem, 14%), 1fr));
}

.laid-plate {
  width: clamp(5rem, min(12vw, 20vh), 15rem);
}

.next-name {
  font-size: 1.5em;
}

.content {
  @apply flex flex-1 flex-col gap-8;
}

.table-3d {
  aspect-ratio: var(--table-aspect);
}

.race {
  @apply relative grid;
  grid-auto-rows: 3.5rem;
}

.race-move {
  transition: transform 700ms cubic-bezier(0.4, 0, 0.2, 1);
}

.side {
  @apply flex flex-col gap-6;
}

.chart {
  height: 16rem;
}

.controls {
  @apply flex flex-wrap items-center justify-end gap-3;
}

.controls-floating {
  @apply fixed bottom-4 right-4 z-20;
}

.screen-button {
  @apply inline-flex min-h-11 items-center rounded-full bg-cobalt-700 px-5 font-semibold hover:bg-cobalt-600;
}

/* On a TV or laptop everything fits on one screen, however many guests there are. */
@media (min-width: 1024px) {
  .display {
    height: 100dvh;
    padding: 2.2vw 2.6vw 1.4vw;
    overflow: hidden;
  }

  .content {
    @apply grid min-h-0;
    grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr);
    gap: 3vw;
  }

  /* The table gets the most room, and all of it before the first puffer. */
  .content-table {
    grid-template-columns: minmax(0, 2.5fr) minmax(0, 1fr);
    gap: 1.5vw;
  }

  .content-alone {
    grid-template-columns: minmax(0, 1fr);
  }

  .table-3d {
    @apply min-h-0;
    aspect-ratio: auto;
  }

  .race {
    @apply min-h-0;
    grid-template-rows: repeat(var(--rows), minmax(0, 5.5rem));
    font-size: clamp(0.8rem, min(1vw, calc(46vh / var(--rows))), 1.35rem);
  }

  .side {
    @apply min-h-0;
    font-size: clamp(1rem, 1.1vw, 1.4rem);
  }

  .chart {
    @apply min-h-0 flex-1;
    height: auto;
  }
}
</style>
