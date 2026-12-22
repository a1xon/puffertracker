<template>
  <AppDialog ref="dialog" :title="confirm ? t(`${confirm}.title`) : t('menu.title')" @close="emit('close')">
    <div v-if="confirm" class="flex flex-col gap-5">
      <p class="text-lg">{{ t(`${confirm}.text`, { n: store.totalCount }, store.totalCount) }}</p>
      <div class="grid grid-cols-2 gap-3">
        <button class="button button-plain" @click="confirm = null">{{ t('dialog.cancel') }}</button>
        <button class="button button-danger" @click="run(() => store.reset(confirm === 'newRound'))">{{ t(`${confirm}.confirm`) }}</button>
      </div>
    </div>

    <template v-else>
      <div class="-mx-2 flex flex-col">
        <NuxtLink to="/" class="menu-item">
          <span class="font-semibold">{{ t('menu.openDisplay') }}</span>
          <span class="text-cobalt-700">{{ t('menu.openDisplayHint') }}</span>
        </NuxtLink>
        <button class="menu-item" @click="run(() => store.setFrozen(!store.config.isFrozen))">
          <span class="font-semibold">{{ store.config.isFrozen ? t('frozen.resume') : t('menu.stop') }}</span>
          <span class="text-cobalt-700">{{ store.config.isFrozen ? t('menu.resumeHint') : t('menu.stopHint') }}</span>
        </button>
        <button class="menu-item" :disabled="store.guests.length === 0" @click="confirm = 'newRound'">
          <span class="font-semibold">{{ t('newRound.open') }}</span>
          <span class="text-cobalt-700">{{ t('newRound.hint') }}</span>
        </button>
        <button class="menu-item" :disabled="store.guests.length === 0" @click="confirm = 'deleteAll'">
          <span class="font-semibold text-danger">{{ t('deleteAll.open') }}</span>
          <span class="text-cobalt-700">{{ t('deleteAll.hint') }}</span>
        </button>
      </div>

      <p class="text-cobalt-700">{{ store.isShared ? t('menu.shared') : t('menu.thisBrowserOnly') }}</p>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSaveErrors } from '~/composables/useSaveErrors'
import { useEventStore } from '~/stores/event'

const props = defineProps<{
  /** Go straight to the question about a new round. */
  startNewRound?: boolean
}>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const store = useEventStore()
const attempt = useSaveErrors()

const dialog = ref<{ close: () => void } | null>(null)
const confirm = ref<'newRound' | 'deleteAll' | null>(props.startNewRound ? 'newRound' : null)

function run(change: () => Promise<unknown>) {
  dialog.value?.close()
  attempt(change)
}
</script>

<style scoped>
@reference "~/assets/css/main.css";

.menu-item {
  @apply flex min-h-16 flex-col justify-center rounded-2xl px-3 py-2 text-left text-lg leading-snug transition-colors;
  @apply hover:bg-enamel-tint active:bg-enamel-line disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent;
}
</style>
