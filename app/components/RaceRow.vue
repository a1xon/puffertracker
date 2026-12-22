<!-- One guest in the race: every puffer eaten is one puffer on the row. -->
<template>
  <li class="grid items-center gap-x-4" :class="{ compact }">
    <span class="text-right font-bold text-cobalt-300">{{ guest.rank }}</span>
    <span class="row-label min-w-0">
      <span class="row-name block truncate font-bold leading-tight" :class="{ 'text-puffer-300': isLeading, 'text-cobalt-300': !isLeading && guest.status !== 'active' }">{{ guest.name }}</span>
      <span class="block truncate leading-tight text-cobalt-300">{{ note(guest) }}</span>
    </span>
    <span class="row-count text-right font-display leading-none" :class="{ 'text-puffer-300': isLeading }">{{ guest.count }}</span>
    <span ref="track" class="relative h-full" :class="{ 'opacity-50': guest.status !== 'active' }" aria-hidden="true">
      <TransitionGroup name="land">
        <PufferIcon
          v-for="(log, index) in guest.logs"
          :key="log.id"
          :seed="log.id"
          class="absolute top-1/2"
          :style="{
            left: `${index * step}px`,
            width: `${size}px`,
            height: `${size}px`,
            marginTop: `${-size / 2}px`,
          }"
        />
      </TransitionGroup>
    </span>
  </li>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useGuestNote } from '~/composables/useGuestNote'
import type { RankedGuest } from '~/utils/contest'

const props = defineProps<{
  guest: RankedGuest
  /** Width of one puffer, in pixels. */
  size: number
  /** Distance from one puffer to the next. The same on every row, so rows can be compared. */
  step: number
  /** Name and note on one line, for a long guest list. */
  compact?: boolean
}>()

const track = ref<HTMLElement | null>(null)
defineExpose({ track })

const note = useGuestNote()

const isLeading = computed(() => props.guest.rank === 1 && props.guest.count > 0)

</script>

<style scoped>
@reference "~/assets/css/main.css";

li {
  grid-template-columns: 1.5em minmax(5.5rem, 21%) 2.7em minmax(0, 1fr);
}

.row-name {
  font-size: 1.35em;
}

.row-count {
  font-size: 2.1em;
}

.compact .row-label {
  @apply flex items-baseline gap-2;
}

.compact .row-label > :last-child {
  @apply shrink-0;
}

.land-enter-active {
  transition: transform 450ms cubic-bezier(0.3, 1.4, 0.6, 1), opacity 150ms;
}

.land-enter-from {
  opacity: 0;
  transform: translateY(-120%) rotate(-60deg) scale(1.4);
}
</style>
