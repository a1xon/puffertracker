<template>
  <!-- A popover sits above open dialogs, where most errors come from. -->
  <div ref="popover" popover="manual" class="toast on-cobalt" :class="{ 'toast-error': toast?.isError }" :role="toast?.isError ? 'alert' : 'status'">
    <template v-if="toast">
      <p class="min-w-0 flex-1 py-3 text-lg font-semibold leading-tight">{{ toast.message }}</p>
      <button v-if="toast.action" class="min-h-12 shrink-0 rounded-full bg-white px-5 text-lg font-bold text-cobalt-800" @click="runAction">
        {{ toast.action.label }}
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useToast } from '~/composables/useToast'

const { toast, dismiss } = useToast()
const popover = ref<HTMLElement | null>(null)

// Opening it again puts it on top of a dialog that was opened later.
watch(toast, (value) => {
  popover.value?.hidePopover()
  if (value) popover.value?.showPopover()
}, { flush: 'post' })

function runAction() {
  const action = toast.value?.action
  dismiss()
  action?.run()
}
</script>

<style scoped>
@reference "~/assets/css/main.css";

.toast {
  @apply fixed inset-x-3 top-auto m-0 mx-auto w-auto max-w-2xl items-center gap-3 rounded-[1.75rem] bg-cobalt-900 py-2 pl-6 pr-2 text-white;
  /* Takes the place of the footer buttons for a moment, so that it never covers a plate. */
  bottom: calc(0.25rem + env(safe-area-inset-bottom));
}

.toast-error {
  @apply bg-danger;
}

.toast:popover-open {
  display: flex;
}
</style>
