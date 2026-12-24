<template>
  <div class="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 shrink-0 rounded-b-[var(--radius-card)] border-t border-gray-200/85 bg-white/95 px-3 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur dark:border-gray-800/80 dark:bg-gray-900/90 lg:static lg:bottom-auto lg:rounded-none lg:shadow-sm">
    <div class="flex gap-2.5">
      <UButton
        :label="launching === 'queue' ? '正在加入队列...' : '加入队列'"
        color="neutral"
        variant="soft"
        size="sm"
        class="flex-1 justify-center"
        icon="i-lucide-list-plus"
        :loading="launching === 'queue'"
        :disabled="!canStartTask || Boolean(launching)"
        :title="canStartTask ? undefined : startDisabledReason"
        @click="emit('queue')"
      />
      <UButton
        :label="launching === 'start' ? '正在创建任务...' : (outputMode === 'original' ? '导出字幕' : '开始翻译')"
        color="primary"
        size="sm"
        class="flex-1 justify-center"
        icon="i-lucide-sparkles"
        :loading="launching === 'start'"
        :disabled="!canStartTask || Boolean(launching)"
        :title="canStartTask ? undefined : startDisabledReason"
        @click="emit('start')"
      />
    </div>
    <p v-if="!canStartTask && startDisabledReason" class="app-meta mt-2 text-center">{{ startDisabledReason }}</p>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  launching: '' | 'queue' | 'start'
  canStartTask: boolean
  startDisabledReason: string
  outputMode: string
}>()

const emit = defineEmits<{
  queue: []
  start: []
}>()
</script>
