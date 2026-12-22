<!-- Running totals over time, with one scale. Highlighted lines are named at their end. -->
<template>
  <figure class="flex min-h-0 flex-col">
    <figcaption class="mb-1 font-semibold">{{ title }}</figcaption>
    <div
      ref="frame"
      class="relative min-h-0 flex-1 rounded-lg"
      tabindex="0"
      role="img"
      :aria-label="title"
      @pointermove="onPointerMove"
      @pointerleave="cursorAt = null"
      @blur="cursorAt = null"
      @keydown.left.prevent="moveCursor(-1)"
      @keydown.right.prevent="moveCursor(1)"
    >
      <svg v-if="width && height" class="absolute inset-0 overflow-visible" :width="width" :height="height">
        <g v-for="tick in yTicks" :key="`y${tick}`">
          <line :x1="LEFT" :x2="plotRight" :y1="y(tick)" :y2="y(tick)" class="stroke-cobalt-700" />
          <text :x="LEFT - 10" :y="y(tick)" dy="0.35em" text-anchor="end" class="axis">{{ n(tick) }}</text>
        </g>
        <text v-for="tick in xTicks" :key="`x${tick}`" :x="x(tick)" :y="height - 4" text-anchor="middle" class="axis">{{ clock(tick) }}</text>

        <path v-if="filled && series[0]" :d="areaPath(series[0].points)" class="fill-puffer-400/15" />
        <path
          v-for="line in drawOrder"
          :key="line.id"
          :d="linePath(line.points)"
          fill="none"
          stroke-linejoin="round"
          stroke-linecap="round"
          :class="line.isHighlighted ? 'stroke-puffer-400' : 'stroke-cobalt-400/70'"
          :stroke-width="line.isHighlighted ? 3 : 2"
        />

        <line v-if="cursorAt !== null" :x1="x(cursorAt)" :x2="x(cursorAt)" :y1="TOP" :y2="plotBottom" class="stroke-cobalt-300" />

        <g v-for="label in endLabels" :key="label.value">
          <circle :cx="plotRight" :cy="y(label.value)" r="5" class="stroke-cobalt-800" stroke-width="2" :class="label.isHighlighted ? 'fill-puffer-400' : 'fill-cobalt-400'" />
          <text :x="plotRight + 12" :y="y(label.value)" dy="0.35em" class="fill-white font-semibold">{{ label.text }}</text>
        </g>
      </svg>

      <div
        v-if="cursorAt !== null"
        class="pointer-events-none absolute top-0 z-10 rounded-xl bg-white px-3 py-2 text-base text-cobalt-900"
        :style="x(cursorAt) > width / 2 ? { right: `${width - x(cursorAt) + 12}px` } : { left: `${x(cursorAt) + 12}px` }"
      >
        <p class="mb-1 text-cobalt-700">{{ clock(cursorAt) }}</p>
        <p v-for="row in tooltipRows" :key="row.id" class="flex justify-between gap-4 whitespace-nowrap leading-snug">
          <span>{{ row.name }}</span><strong class="tabular-nums">{{ n(row.value) }}</strong>
        </p>
      </div>
    </div>
  </figure>
</template>

<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { countTicks, timeTicks, valueAt } from '~/utils/contest'
import type { StepPoint } from '~/utils/contest'

export interface ChartLine {
  id: string
  name: string
  points: StepPoint[]
  isHighlighted: boolean
}

const props = defineProps<{
  title: string
  series: ChartLine[]
  start: number
  end: number
  filled?: boolean
  /** Name the lines at their end. */
  named?: boolean
}>()

const LEFT = 44
const TOP = 10
const BOTTOM = 30
const LABEL_WIDTH = 120
const LABEL_HEIGHT = 22

const { n, locale } = useI18n()
const frame = ref<HTMLElement | null>(null)
const { width, height } = useElementSize(frame)

const plotRight = computed(() => width.value - (props.named ? LABEL_WIDTH : 12))
const plotBottom = computed(() => height.value - BOTTOM)
const max = computed(() => Math.max(1, ...props.series.map(line => line.points.at(-1)?.value ?? 0)))
const yTicks = computed(() => countTicks(max.value))
const xTicks = computed(() => timeTicks(props.start, props.end, Math.max(2, Math.floor((plotRight.value - LEFT) / 90))))

const x = (at: number) => LEFT + (at - props.start) / Math.max(1, props.end - props.start) * (plotRight.value - LEFT)
const y = (value: number) => plotBottom.value - value / yTicks.value.at(-1)! * (plotBottom.value - TOP)
const clock = (at: number) => new Date(at).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' })

// Highlighted lines go on top.
const drawOrder = computed(() => [...props.series].sort((a, b) => Number(a.isHighlighted) - Number(b.isHighlighted)))

function linePath(points: StepPoint[]): string {
  return points.map((point, index) => `${index ? 'L' : 'M'}${x(point.at).toFixed(1)} ${y(point.value).toFixed(1)}`).join('')
}

function areaPath(points: StepPoint[]): string {
  return `${linePath(points)}V${y(0)}H${LEFT}Z`
}

const shorten = (name: string, length: number) => name.length > length ? `${name.slice(0, length - 1)}…` : name

/** Guests with the same count end at the same point and share a label. Labels that would touch are left out. */
const endLabels = computed(() => {
  if (!props.named) return []
  const byValue = new Map<number, ChartLine[]>()
  for (const line of props.series) {
    const value = line.points.at(-1)?.value ?? 0
    if (value > 0) byValue.set(value, [...(byValue.get(value) ?? []), line])
  }
  const labels: { value: number, text: string, isHighlighted: boolean }[] = []
  for (const [value, lines] of [...byValue].sort((a, b) => b[0] - a[0])) {
    const previous = labels.at(-1)
    if (previous && y(value) - y(previous.value) < LABEL_HEIGHT) continue
    const [first, ...others] = lines
    labels.push({
      value,
      text: others.length ? `${shorten(first!.name, 8)} +${others.length}` : shorten(first!.name, 11),
      isHighlighted: lines.some(line => line.isHighlighted),
    })
  }
  return labels.slice(0, 3)
})

// --- Reading values ---

const cursorAt = ref<number | null>(null)

const eventTimes = computed(() =>
  [...new Set(props.series.flatMap(line => line.points.map(point => point.at)))].sort((a, b) => a - b))

const tooltipRows = computed(() => props.series
  .map(line => ({ id: line.id, name: line.name, value: valueAt(line.points, cursorAt.value ?? 0) }))
  .sort((a, b) => b.value - a.value)
  .slice(0, 8))

function onPointerMove(event: PointerEvent) {
  const position = event.clientX - frame.value!.getBoundingClientRect().left
  const share = (position - LEFT) / (plotRight.value - LEFT)
  cursorAt.value = props.start + Math.min(1, Math.max(0, share)) * (props.end - props.start)
}

function moveCursor(direction: 1 | -1) {
  const times = eventTimes.value
  const current = cursorAt.value ?? props.end + 1
  cursorAt.value = (direction === 1
    ? times.find(at => at > current)
    : times.findLast(at => at < current)) ?? cursorAt.value ?? props.end
}
</script>

<style scoped>
@reference "~/assets/css/main.css";

.axis {
  @apply fill-cobalt-300 text-base;
  font-variant-numeric: tabular-nums;
}
</style>
