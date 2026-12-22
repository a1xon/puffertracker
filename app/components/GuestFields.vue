<!-- Name and gender of a guest, for adding and for editing. -->
<template>
  <div class="flex flex-col gap-5">
    <label class="flex flex-col gap-1.5 font-semibold">
      {{ t('fields.name') }}
      <input
        ref="nameInput"
        v-model="name"
        class="min-h-14 rounded-2xl border-2 border-cobalt-300 bg-enamel px-4 text-xl font-normal focus:border-cobalt-600 focus:outline-hidden"
        type="text"
        autocomplete="off"
        autocapitalize="words"
        enterkeyhint="done"
        required
        :maxlength="MAX_NAME_LENGTH"
      >
    </label>

    <fieldset>
      <legend class="mb-1.5 font-semibold">{{ t('fields.gender') }}</legend>
      <div class="grid grid-cols-[1fr_1fr_1.45fr] gap-1 rounded-full bg-enamel-tint p-1">
        <label v-for="option in genders" :key="option.label" class="cursor-pointer">
          <input v-model="gender" type="radio" class="peer sr-only" :value="option.value">
          <span class="grid min-h-12 place-items-center rounded-full px-1 text-center font-semibold leading-tight peer-checked:bg-cobalt-600 peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-cobalt-600">
            {{ t(option.label) }}
          </span>
        </label>
      </div>
      <p class="mt-1.5 text-cobalt-700">{{ t('fields.genderHint') }}</p>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { MAX_NAME_LENGTH } from '~/utils/contest'
import type { Gender } from '~/utils/contest'

const name = defineModel<string>('name', { required: true })
const gender = defineModel<Gender | null>('gender', { required: true })

const { t } = useI18n()
const nameInput = ref<HTMLInputElement | null>(null)

const genders = [
  { value: 'f', label: 'fields.female' },
  { value: 'm', label: 'fields.male' },
  { value: null, label: 'fields.noGender' },
] as const

defineExpose({ focus: () => nameInput.value?.focus() })
</script>
