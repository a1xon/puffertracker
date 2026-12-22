<!-- One guest at the table. The whole cell counts a puffer; the small buttons do the rest.
     A guest who is out cannot get one by accident: there the cell opens the options. -->
<template>
  <div class="cell" :class="{ 'cell-next': place === 1, 'cell-away': guest.status !== 'active' }">
    <button
      class="absolute inset-0 rounded-[1.75rem] transition-colors enabled:active:bg-puffer-400/40 disabled:cursor-not-allowed"
      :disabled="disabled && !isOut"
      :aria-label="isOut ? t('guest.options', { name: guest.name }) : t('guest.count', { name: guest.name, n: guest.count }, guest.count)"
      @click="isOut ? emit('options') : emit('add')"
    />

    <div class="pointer-events-none relative">
      <GuestPlate :count="guest.count" :seed="guest.id" class="cell-plate" />
      <span
        v-if="place"
        class="absolute -left-0.5 -top-0.5 z-20 grid h-7 w-7 place-items-center rounded-full bg-cobalt-800 text-base font-bold leading-none text-white"
        aria-hidden="true"
      >{{ place }}</span>
    </div>

    <div class="cell-text pointer-events-none">
      <p class="truncate text-lg font-bold leading-tight">{{ guest.name }}</p>
      <p class="truncate leading-tight text-cobalt-700 max-sm:text-[0.9rem]">{{ statusText }}</p>
    </div>

    <div class="cell-buttons pointer-events-none relative">
      <button
        v-if="!isOut"
        class="small-button"
        :disabled="disabled || guest.count === 0"
        :aria-label="t('guest.takeBack', { name: guest.name })"
        @click="emit('remove')"
      ><AppIcon name="minus" /></button>
      <button class="small-button" :aria-label="t('guest.options', { name: guest.name })" @click="emit('options')">
        <AppIcon name="more" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTimeText } from '~/composables/useTimeText'
import { MINUTE } from '~/utils/contest'
import type { Guest } from '~/utils/contest'

const props = defineProps<{
  guest: Guest
  now: number
  /** 1, 2 or 3 for the guests who should get the next puffers. */
  place?: number
  disabled?: boolean
}>()

const emit = defineEmits<{ add: [], remove: [], options: [] }>()

const { t } = useI18n()
const { ago } = useTimeText()

const isOut = computed(() => props.guest.status === 'out')

const statusText = computed(() => {
  const { status, pausedUntil, lastEatenAt } = props.guest
  if (isOut.value) return t('guest.out')
  if (status === 'paused') return t('guest.break', { n: Math.ceil((pausedUntil! - props.now) / MINUTE) })
  return lastEatenAt === null ? t('guest.nothingYet') : ago(props.now - lastEatenAt)
})
</script>

<style scoped>
@reference "~/assets/css/main.css";

.cell {
  @apply relative grid items-center gap-x-2 rounded-[1.75rem] p-1.5;
  grid-template: 'plate text' 1fr 'plate buttons' auto / auto minmax(0, 1fr);
}

.cell > :nth-child(2) {
  grid-area: plate;
}

.cell-plate {
  width: clamp(4rem, 19.5vw, 7.5rem);
  font-size: clamp(1.8rem, 8.6vw, 3.4rem);
}

.cell-text {
  @apply relative self-end;
  grid-area: text;
}

.cell-buttons {
  @apply flex gap-1 self-start pt-1;
  grid-area: buttons;
}

.cell-next {
  @apply bg-puffer-300;
}

.cell-next .cell-text p {
  @apply text-cobalt-900;
}

.cell-away .cell-plate {
  @apply opacity-45 grayscale;
}

.small-button {
  @apply pointer-events-auto grid h-11 w-12 min-w-0 select-none place-items-center rounded-full bg-enamel text-cobalt-700 transition-colors;
  @apply hover:bg-enamel-line active:bg-cobalt-300 disabled:cursor-not-allowed disabled:text-cobalt-300 disabled:hover:bg-enamel;
}

@media (min-width: 640px) and (orientation: landscape) {
  .cell {
    @apply justify-items-center gap-y-2 p-2 text-center;
    grid-template: 'plate' auto 'text' auto 'buttons' auto / minmax(0, 1fr);
  }

  .cell-plate {
    width: clamp(4.5rem, min(11.5vw, 19vh), 10.5rem);
    font-size: clamp(2.1rem, min(5.4vw, 9vh), 5rem);
  }

  .cell-text {
    @apply w-full;
  }

  .cell-buttons {
    @apply gap-2 pt-0;
  }
}
</style>
