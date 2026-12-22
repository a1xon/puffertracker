<template>
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <use :href="`#puffer-${variant}`" :transform="`rotate(${angle} 50 50)`" />
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  /** The same seed always gives the same puffer. */
  seed: string
}>()

const hash = computed(() => [...props.seed].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7))
const variant = computed(() => hash.value % 4)
const angle = computed(() => (hash.value >>> 3) % 360)
</script>
