import tailwindcss from '@tailwindcss/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  // Everything on screen is live data, so there is nothing to render on a server.
  ssr: false,
  devtools: { enabled: false },
  modules: ['@pinia/nuxt'],
  css: [
    '@fontsource/bagel-fat-one/latin-400.css',
    '@fontsource/bagel-fat-one/latin-ext-400.css',
    '@fontsource-variable/atkinson-hyperlegible-next/index.css',
    '~/assets/css/main.css',
  ],
  vite: { plugins: [tailwindcss()] },
  runtimeConfig: {
    public: {
      // The publishable key is meant to be public. To use another project, or none, see .env.example.
      supabaseUrl: 'https://rfivppipxghomziylwrf.supabase.co',
      supabaseKey: 'sb_publishable_D3bTHfXYKUiuRXyI8rgg0w_Yx6zCBLg',
    },
  },
  app: {
    head: {
      title: 'Puffertracker',
      htmlAttrs: { lang: 'de' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#101a30' },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  nitro: {
    prerender: { routes: ['/', '/control'] },
  },
})
