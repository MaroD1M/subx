import { applyUiPreferences, initializeUiPreferences } from '~/composables/useUiPreferences'

export default defineNuxtPlugin((nuxtApp) => {
  initializeUiPreferences()
  nuxtApp.hook('app:mounted', () => applyUiPreferences())
})
