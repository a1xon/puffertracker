<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-6 p-6 text-center">
    <h1 class="font-display text-4xl text-cobalt-800">{{ t('notFound.title') }}</h1>
    <div class="flex flex-wrap justify-center gap-3">
      <button class="button button-primary" @click="clearError({ redirect: '/control' })">{{ t('display.openControl') }}</button>
      <button class="button bg-enamel text-cobalt-800 hover:bg-enamel-line" @click="clearError({ redirect: '/' })">{{ t('menu.openDisplay') }}</button>
    </div>
  </main>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
</script>
