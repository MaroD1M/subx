<template>
  <UModal
    :open="Boolean(state)"
    :title="state?.title || '确认操作'"
    @update:open="value => { if (!value) resolve(false) }"
  >
    <template #content>
      <div class="space-y-4 p-5">
        <div class="app-info-banner app-info-warning p-3 text-sm leading-6">
          {{ state?.description || '此操作不可撤销，请确认是否继续。' }}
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
</script>
