import { createI18n } from 'vue-i18n'
import de from '~/locales/de.json'

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.use(createI18n({ legacy: false, locale: 'de', messages: { de } }))
})
