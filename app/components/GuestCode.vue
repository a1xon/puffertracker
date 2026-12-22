<!-- A QR code that opens this page on a guest's phone. -->
<template>
  <figure class="flex flex-col items-start gap-1.5">
    <svg :viewBox="`0 0 ${code.size} ${code.size}`"
      :width="width" :height="width" class="rounded-lg bg-plate-line" shape-rendering="crispEdges" role="img" :aria-label="t('display.scan')">
      <path :d="path" class="fill-navy-900" />
    </svg>
    <figcaption class="whitespace-nowrap text-sm leading-tight text-navy-300">{{ t('display.scan') }}</figcaption>
  </figure>
</template>

<script setup lang="ts">
import { useWindowSize } from '@vueuse/core'
import { encode } from 'uqr'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const code = encode(`${window.location.origin}/`, { ecc: 'M', border: 3 })
const { width: windowWidth } = useWindowSize()
/** Whole pixels per square, or cameras have trouble reading it. */
const width = computed(() => code.size * Math.max(3, Math.round(windowWidth.value * 0.07 / code.size)))
const path = code.data.flatMap((row, y) => row.map((isDark, x) => isDark ? `M${x} ${y}h1v1h-1z` : '')).join('')
</script>
