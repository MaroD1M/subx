<template>
  <UModal
    :open="Boolean(state)"
    :title="state?.title || '确认操作'"
    :ui="{ content: 'max-h-[90dvh] overflow-y-auto' }"
    @update:open="value => { if (!value) resolve(false) }"
  >
    <template #content>
      <div class="space-y-4 p-5">
        <div :class="bannerClass">
          <UIcon :name="bannerIcon" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{{ state?.description || '此操作不可撤销，请确认是否继续。' }}</span>
        </div>
        <div class="flex items-center justify-end gap-3">
          <UButton :label="state?.cancelLabel || '取消'" color="neutral" variant="ghost" @click="resolve(false)" />
          <UButton :label="state?.confirmLabel || '确认'" :color="state?.color || 'error'" variant="soft" @click="resolve(true)" />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
const { state, resolve } = useConfirm()

const bannerClass = computed(() => {
  const tone = state.value?.color
  const base = 'app-info-banner items-start p-3 text-sm leading-6'
  if (tone === 'error') return `${base} app-info-error`
  if (tone === 'warning') return `${base} app-info-warning`
  if (tone === 'primary') return `${base} app-info-info`
  return `${base} app-info-info`
})

const bannerIcon = computed(() => {
  const tone = state.value?.color
  if (tone === 'error') return 'i-lucide-circle-alert'
  if (tone === 'warning') return 'i-lucide-triangle-alert'
  return 'i-lucide-info'
})
</script>
