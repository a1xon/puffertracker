<!-- An enamel plate seen from above, with the number of puffers eaten. Without a count it is just an empty plate. -->
<template>
  <span class="plate relative grid aspect-square place-items-center rounded-full" :class="{ 'plate-empty': count === undefined }">
    <Transition name="serve">
      <PufferIcon v-if="count" :key="count" :seed="`${seed}${count}`" class="col-start-1 row-start-1 h-[82%] w-[82%]" />
    </Transition>
    <span v-if="count !== undefined" class="z-10 col-start-1 row-start-1 font-display leading-none" :class="count ? 'text-cobalt-900' : 'text-cobalt-600'">
      {{ count }}
    </span>
  </span>
</template>

<script setup lang="ts">
defineProps<{ count?: number, seed: string }>()
</script>

<style scoped>
.plate {
  background: radial-gradient(closest-side, white 90%, var(--color-cobalt-600) 91.5% 98.5%, transparent 100%);
}

/* With nothing on it, the edge of the well shows. */
.plate-empty {
  background: radial-gradient(
    closest-side,
    white 67%, var(--color-enamel-line) 68% 70%, white 71% 93%,
    var(--color-cobalt-600) 94% 99%, transparent 100%
  );
}

.serve-enter-active {
  transition: transform 220ms cubic-bezier(0.3, 1.5, 0.6, 1);
}

.serve-enter-from {
  transform: scale(1.35);
}

.serve-leave-active {
  display: none;
}
</style>
