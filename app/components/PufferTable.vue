<!-- The leaderboard as a table seen from above: one plate per guest, the best at the back left. -->
<template>
  <div ref="frame" class="relative overflow-hidden" :style="{ '--table-aspect': aspect }">
    <canvas ref="canvas" class="absolute inset-0 h-full w-full" aria-hidden="true" />
    <ol>
      <li
        v-for="guest in guests"
        :key="guest.id"
        :ref="element => remember(guest.id, element as HTMLElement | null)"
        class="label"
      >
        <span v-if="hasStarted" class="label-count font-display leading-none" :class="{ 'text-puffer-300': guest.rank === 1 && guest.count }">{{ guest.count }}</span>
        <span class="min-w-0">
          <span class="label-name block truncate font-bold leading-tight" :class="{ 'text-puffer-300': guest.rank === 1 && guest.count }">
            {{ hasStarted ? t('display.place', { rank: guest.rank, name: guest.name }) : guest.name }}
          </span>
          <span v-if="hasStarted" class="block truncate leading-tight text-navy-300">{{ note(guest) }}</span>
        </span>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import { useElementSize, usePreferredReducedMotion } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useGuestNote } from '~/composables/useGuestNote'
import { tableAspect } from '~/stage/layout'
import { loadPiles } from '~/stage/load'
import { Stage } from '~/stage/stage'
import type { LabelSpot } from '~/stage/stage'
import type { PlacedGuest } from '~/utils/contest'

const props = defineProps<{ guests: PlacedGuest[] }>()
/** This browser cannot show 3D. */
const emit = defineEmits<{ unsupported: [] }>()

const { t } = useI18n()
const note = useGuestNote()
const motion = usePreferredReducedMotion()

const frame = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const { width, height } = useElementSize(frame)
/** Three plates side by side on a phone, more where there is room. */
const aspect = computed(() => tableAspect(props.guests.map(guest => guest.placedCount), width.value < 560 ? 3 : 4))
const hasStarted = computed(() => props.guests.some(guest => guest.count > 0))

let stage: Stage | null = null
// Watchers made after waiting are not stopped by Vue.
const stops: (() => void)[] = []

// The labels move with the plates on every frame, so they are placed without going through Vue.
const labels = new Map<string, HTMLElement>()
let spots: LabelSpot[] = []

function remember(id: string, element: HTMLElement | null) {
  if (element) labels.set(id, element)
  else labels.delete(id)
}

function placeLabels(next: LabelSpot[]) {
  spots = next
  for (const { id, x, y, scale } of spots) {
    const label = labels.get(id)
    if (!label) continue
    label.style.fontSize = `${Math.min(24, Math.max(11, scale * 0.31))}px`
    label.style.maxWidth = `${scale * 3.6}px`
    label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`
  }
}

const show = () => stage?.setGuests(props.guests.map(guest => ({ id: guest.id, count: guest.count, placedCount: guest.placedCount })))

let isGone = false

onMounted(async () => {
  try {
    const piles = await loadPiles()
    if (isGone) return
    stage = new Stage(canvas.value!, placeLabels, () => motion.value === 'reduce', piles)
  } catch (error) {
    console.error('No 3D in this browser', error)
    emit('unsupported')
    return
  }
  stops.push(watch([width, height], () => stage!.setSize(width.value, height.value), { immediate: true }))
  // Only changed places or a changed count need a new picture, not every second of the clock.
  stops.push(watch(() => props.guests.map(guest => `${guest.id} ${guest.count} ${guest.placedCount}`).join(';'), show, { immediate: true, flush: 'post' }))
})

onBeforeUnmount(() => {
  isGone = true
  stops.forEach(stop => stop())
  stage?.dispose()
})
</script>

<style scoped>
@reference "~/assets/css/main.css";

.label {
  @apply absolute left-0 top-0 flex w-max items-center gap-[0.6em];
}

.label-count {
  font-size: 2.3em;
}

.label-name {
  font-size: 1.25em;
}
</style>
