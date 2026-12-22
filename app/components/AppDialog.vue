<!-- A sheet from the bottom on phones, a centred window elsewhere. The browser handles focus and Escape. -->
<template>
  <dialog
    ref="dialog"
    class="dialog"
    :aria-labelledby="titleId"
    @close="emit('close')"
    @click.self="dialog?.close()"
  >
    <div class="flex flex-col gap-5 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-7">
      <header class="flex items-start justify-between gap-3">
        <h2 :id="titleId" class="min-w-0 break-words pt-1.5 font-display text-3xl leading-tight text-cobalt-800">{{ title }}</h2>
        <button class="button button-plain w-12 shrink-0 px-0" :aria-label="t('dialog.close')" @click="dialog?.close()">
          <AppIcon name="close" />
        </button>
      </header>
      <slot />
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'

defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const titleId = useId()
const dialog = ref<HTMLDialogElement | null>(null)

onMounted(() => dialog.value?.showModal())

defineExpose({ close: () => dialog.value?.close() })
</script>

<style scoped>
@reference "~/assets/css/main.css";

.dialog {
  @apply m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-[1.75rem] bg-enamel p-0 text-cobalt-900;
}

.dialog::backdrop {
  background: rgb(14 29 82 / 0.6);
}

@media (min-width: 640px) {
  .dialog {
    @apply m-auto max-w-md rounded-[1.75rem];
  }
}
</style>
