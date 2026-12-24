<template>
  <div aria-label="翻译流程" role="region">
    <AppSideDock
      v-model:open="open"
      icon="i-lucide-list-checks"
      label="流程"
      accessible-label="打开翻译流程"
      :raised="raised"
    >
      <template #tooltip>
        <span class="block font-semibold text-gray-800 dark:text-gray-100">翻译流程</span>
        <span class="mt-0.5 block">点击查看步骤指引</span>
      </template>
      <template #content>
        <FileBrowserWorkflowPanel />
      </template>
    </AppSideDock>
  </div>
</template>

<script setup lang="ts">
import AppSideDock from '../AppSideDock.vue'
import FileBrowserWorkflowPanel from './FileBrowserWorkflowPanel.vue'

defineProps<{
  raised?: boolean
}>()

const open = defineModel<boolean>('open', { required: true })
</script>
