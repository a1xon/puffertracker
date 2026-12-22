<template>
  <AppDialog ref="dialog" :title="guest.name" @close="emit('close')">
    <div v-if="isRemoving" class="flex flex-col gap-5">
      <p class="text-lg">{{ t('guestDialog.removeText', { name: guest.name, n: guest.count }, guest.count) }}</p>
      <div class="grid grid-cols-2 gap-3">
        <button class="button button-plain" @click="isRemoving = false">{{ t('dialog.cancel') }}</button>
        <button class="button button-danger" @click="run(() => store.removeGuest(guest.id))">{{ t('guestDialog.remove') }}</button>
      </div>
    </div>

    <template v-else>
      <div class="grid gap-3" :class="guest.status === 'active' ? 'grid-cols-2' : 'grid-cols-1'">
        <template v-if="guest.status === 'active'">
          <button class="button button-plain" @click="run(() => store.startBreak(guest.id))">{{ t('guestDialog.startBreak') }}</button>
          <button class="button button-plain" @click="run(() => store.markOut(guest.id))">{{ t('guestDialog.markOut') }}</button>
        </template>
        <button v-else class="button button-primary" @click="run(() => store.bringBack(guest.id))">
          {{ guest.status === 'paused' ? t('guestDialog.endBreak') : t('guestDialog.bringBack') }}
        </button>
        <button v-if="guest.status === 'paused'" class="button button-plain" @click="run(() => store.markOut(guest.id))">
          {{ t('guestDialog.markOut') }}
        </button>
      </div>

      <form class="flex flex-col gap-5 border-t-2 border-enamel-tint pt-5" @submit.prevent="saveFields">
        <GuestFields v-model:name="name" v-model:gender="gender" />
        <button class="button button-primary" :disabled="!name.trim() || !hasChanges">{{ t('guestDialog.save') }}</button>
      </form>

      <button class="button text-danger hover:bg-danger-tint" @click="isRemoving = true">{{ t('guestDialog.remove') }}</button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSaveErrors } from '~/composables/useSaveErrors'
import { useEventStore } from '~/stores/event'
import type { Guest } from '~/utils/contest'

const props = defineProps<{ guest: Guest }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const store = useEventStore()
const attempt = useSaveErrors()

const dialog = ref<{ close: () => void } | null>(null)
const isRemoving = ref(false)
const name = ref(props.guest.name)
const gender = ref(props.guest.gender)

const hasChanges = computed(() =>
  name.value.trim() !== props.guest.name || gender.value !== props.guest.gender)

function run(change: () => Promise<unknown>) {
  dialog.value?.close()
  attempt(change)
}

function saveFields() {
  const patch = { name: name.value.trim(), gender: gender.value }
  if (patch.name) run(() => store.updateGuest(props.guest.id, patch))
}
</script>
