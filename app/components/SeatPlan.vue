<!-- Changing seats: tap a guest and then a seat, or drag the guest there. -->
<template>
  <div
    class="table-grid gap-2"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="drag = null"
    @click.capture="onClickCapture"
  >
    <button
      v-for="seat in seats"
      :key="seat.index"
      class="seat"
      :class="{
        'seat-free': !seat.guest,
        'seat-picked': seat.guest && seat.guest.id === pickedId,
        'seat-target': drag?.isMoving && drag.overSeat === seat.index && seat.guest?.id !== drag.guestId,
        'seat-dragged': drag?.isMoving && seat.guest?.id === drag.guestId,
      }"
      :style="{
        '--pair': Math.floor(seat.index / 2) + 1,
        '--side': seat.index % 2 + 1,
        'transform': drag?.isMoving && seat.guest?.id === drag.guestId ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined,
      }"
      :data-seat="seat.index"
      :aria-pressed="seat.guest ? seat.guest.id === pickedId : undefined"
      @click="onTap(seat)"
    >
      <template v-if="seat.guest">
        <GuestPlate :count="seat.guest.count" :seed="seat.guest.id" class="w-12 shrink-0 text-xl" />
        <span class="min-w-0 truncate text-lg font-bold">{{ seat.guest.name }}</span>
      </template>
      <span v-else class="w-full text-center">{{ t('move.freeSeat') }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Guest } from '~/utils/contest'

interface Seat {
  index: number
  guest?: Guest
}

const props = defineProps<{ guests: Guest[] }>()
const emit = defineEmits<{ move: [guestId: string, seat: number] }>()
/** The guest who was tapped and is waiting for a new seat. */
const pickedId = defineModel<string | null>('pickedId', { required: true })

const { t } = useI18n()

/** Every seat in use, and one free pair at the end. */
const seats = computed<Seat[]>(() => {
  const last = props.guests.at(-1)?.seat ?? -1
  const pairs = Math.floor(last / 2) + 2
  return Array.from({ length: pairs * 2 }, (_, index) => ({
    index,
    guest: props.guests.find(guest => guest.seat === index),
  }))
})

function onTap(seat: Seat) {
  if (pickedId.value === null) {
    pickedId.value = seat.guest?.id ?? null
    return
  }
  if (seat.guest?.id !== pickedId.value) emit('move', pickedId.value, seat.index)
  pickedId.value = null
}

// --- Dragging ---

const DRAG_THRESHOLD = 8

const drag = ref<{
  guestId: string
  startX: number
  startY: number
  dx: number
  dy: number
  isMoving: boolean
  overSeat: number | null
} | null>(null)
let ignoreNextClick = false

function seatAt(x: number, y: number): number | null {
  const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-seat]')
  return element ? Number(element.dataset.seat) : null
}

function onPointerDown(event: PointerEvent) {
  ignoreNextClick = false
  if (event.button !== 0) return
  const index = seatAt(event.clientX, event.clientY)
  const guest = seats.value.find(seat => seat.index === index)?.guest
  if (!guest) return
  drag.value = {
    guestId: guest.id, startX: event.clientX, startY: event.clientY, dx: 0, dy: 0, isMoving: false, overSeat: null,
  }
}

function onPointerMove(event: PointerEvent) {
  const state = drag.value
  if (!state) return
  state.dx = event.clientX - state.startX
  state.dy = event.clientY - state.startY
  if (!state.isMoving && Math.hypot(state.dx, state.dy) > DRAG_THRESHOLD) {
    state.isMoving = true
    pickedId.value = null
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }
  if (state.isMoving) state.overSeat = seatAt(event.clientX, event.clientY)
}

function onPointerUp() {
  const state = drag.value
  drag.value = null
  if (!state?.isMoving) return
  ignoreNextClick = true
  if (state.overSeat !== null) emit('move', state.guestId, state.overSeat)
}

/** The browser sends a click after a drag, which must not pick anyone. */
function onClickCapture(event: MouseEvent) {
  if (!ignoreNextClick) return
  ignoreNextClick = false
  event.stopPropagation()
}
</script>

<style scoped>
@reference "~/assets/css/main.css";

.seat {
  @apply flex min-h-16 min-w-0 select-none items-center gap-3 rounded-full bg-enamel px-2 text-left;
  touch-action: none;
}

.seat-free {
  @apply border-2 border-dashed border-cobalt-300 bg-transparent text-cobalt-700;
  touch-action: auto;
}

.seat-picked {
  @apply bg-cobalt-600 text-white;
}

.seat-target {
  @apply bg-puffer-300;
}

.seat-dragged {
  @apply pointer-events-none z-30 bg-cobalt-600 text-white;
}

@media (min-width: 640px) and (orientation: landscape) {
  .seat {
    @apply min-h-36 flex-col justify-center gap-2 rounded-[1.75rem] text-center;
  }

  .seat > :last-child {
    @apply w-full;
  }
}
</style>
