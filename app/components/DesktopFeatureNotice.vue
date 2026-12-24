<template>
  <div
    v-if="notice && !dismissed && isCompact"
    class="mb-4 rounded-xl border border-[color:var(--app-warning-border)] bg-[var(--app-warning-soft)] p-3 text-xs leading-5 text-[color:var(--app-warning)]"
    role="status"
  >
    <div class="flex items-start gap-2.5">
      <UIcon name="i-lucide-monitor" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <p class="font-semibold">{{ notice.title }}</p>
        <p class="mt-0.5 opacity-90">{{ notice.message }}</p>
        <div class="mt-2 flex flex-wrap items-center gap-2">
          <UButton
            :label="notice.actionLabel"
            :to="notice.actionTo"
            color="primary"
            variant="soft"
            size="sm"
          />
          <UButton
            label="关闭提示"
            color="neutral"
            variant="ghost"
            size="sm"
            @click="dismissed = true"
          />
        </div>
      </div>
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        size="sm"
        class="h-8 w-8 shrink-0 justify-center"
        aria-label="关闭大屏提示"
        @click="dismissed = true"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { resolveDesktopFeatureNotice } from '~~/shared/touchCapabilities'

const route = useRoute()
const dismissed = ref(false)
const isCompact = ref(false)
let mediaQuery: MediaQueryList | null = null

const notice = computed(() => resolveDesktopFeatureNotice(route.path, String(route.query.tab || '')))

function syncCompact() {
  isCompact.value = mediaQuery ? mediaQuery.matches : false
}

watch(() => route.fullPath, () => { dismissed.value = false })

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  mediaQuery = window.matchMedia('(max-width: 1023px)')
  syncCompact()
  mediaQuery.addEventListener?.('change', syncCompact)
})

onBeforeUnmount(() => {
  mediaQuery?.removeEventListener?.('change', syncCompact)
  mediaQuery = null
})
</script>
