<template>
  <div aria-label="翻译流程" role="region" class="lg:hidden">
    <AppSideDock
      v-model:open="open"
      :icon="icon"
      label="流程"
      accessible-label="打开翻译流程"
      :badge="`${stage}/${steps.length}`"
      :progress="progress"
    >
      <template #tooltip>
        <span class="block font-semibold text-gray-800 dark:text-gray-100">第 {{ stage }} 步 · {{ currentLabel }}</span>
        <span class="mt-0.5 block">点击查看完整流程</span>
      </template>
      <template #content>
        <FileBrowserWorkflowPanel
          :stage="stage"
          :steps="steps"
          :context-text="contextText"
          :current-label="currentLabel"
          :can-start="canStart"
          :launching="launching"
          :start-disabled-reason="startDisabledReason"
          @focus-files="emit('focus-files')"
          @select-tab="emit('select-tab', $event)"
          @start="emit('start')"
        />
      </template>
    </AppSideDock>
  </div>
</template>

<script setup lang="ts">
import AppSideDock from '../AppSideDock.vue'
import FileBrowserWorkflowPanel from './FileBrowserWorkflowPanel.vue'

defineProps<{
  stage: number
  steps: Array<{ id: string, label: string, state: string, number: number }>
  contextText: string
  currentLabel: string
  progress: number
  icon: string
  canStart: boolean
  launching: boolean
  startDisabledReason: string
}>()

const open = defineModel<boolean>('open', { required: true })

const emit = defineEmits<{
  'focus-files': []
  'select-tab': [tab: 'tracks' | 'settings' | 'output']
  start: []
}>()
</script>
