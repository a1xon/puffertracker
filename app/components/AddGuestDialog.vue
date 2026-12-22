<!-- Stays open after each guest, so a whole table is quick to enter. -->
<template>
  <AppDialog :title="t('addGuest.open')" @close="emit('close')">
    <form class="flex flex-col gap-5" @submit.prevent="submit">
      <GuestFields ref="fields" v-model:name="name" v-model:gender="gender" />
      <p v-if="isTaken" class="rounded-2xl bg-puffer-200 px-4 py-3">{{ t('addGuest.nameTaken', { name: name.trim() }) }}</p>
      <button class="button button-primary" :disabled="!name.trim()">{{ t('addGuest.submit') }}</button>
      <p class="min-h-6 text-center text-cobalt-700" aria-live="polite">
        {{ lastAdded && t('addGuest.added', { name: lastAdded }) }}
      </p>
    </form>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSaveErrors } from '~/composables/useSaveErrors'
import { useEventStore } from '~/stores/event'
import type { Gender } from '~/utils/contest'

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const store = useEventStore()
const attempt = useSaveErrors()

const name = ref('')
const gender = ref<Gender | null>(null)
const lastAdded = ref('')
const fields = ref<{ focus: () => void } | null>(null)

const isTaken = computed(() => {
  const wanted = name.value.trim().toLowerCase()
  return wanted !== '' && store.guests.some(guest => guest.name.toLowerCase() === wanted)
})

onMounted(() => fields.value?.focus())

async function submit() {
  const guest = { name: name.value.trim(), gender: gender.value }
  if (!guest.name) return
  name.value = ''
  gender.value = null
  fields.value?.focus()
  lastAdded.value = ''
  if (await attempt(() => store.addGuests([guest]))) lastAdded.value = guest.name
}
</script>
