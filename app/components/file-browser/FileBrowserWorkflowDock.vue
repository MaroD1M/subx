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
        <div class="w-72 space-y-3 p-3">
          <div>
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="app-section-title">第 {{ stage }} 步 / {{ steps.length }}</p>
                <p class="app-meta mt-0.5">{{ contextText }}</p>
              </div>
              <span class="app-pill app-pill-primary shrink-0">{{ currentLabel }}</span>
            </div>
          </div>

          <details class="rounded-lg border border-gray-100 dark:border-gray-800">
            <summary class="cursor-pointer px-2 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">查看完整流程</summary>
            <div class="space-y-1 border-t border-gray-100 p-1.5 dark:border-gray-800">
              <div
                v-for="step in steps"
                :key="step.id"
                class="flex items-center gap-2 rounded-lg px-2 py-1.5"
                :class="step.state === 'current' ? 'bg-primary-50 dark:bg-primary-950/20' : ''"
                :data-state="step.state"
                :aria-current="step.state === 'current' ? 'step' : undefined"
              >
                <span
                  class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold"
                  :class="step.state === 'done'
                    ? 'border-success-500 bg-success-500 text-white'
                    : step.state === 'current'
                      ? 'border-primary-500 bg-primary-500 text-white'
                      : 'border-gray-300 text-gray-500 dark:border-gray-700 dark:text-gray-400'"
                >
                  <UIcon v-if="step.state === 'done'" name="i-lucide-check" class="h-3 w-3" />
                  <template v-else>{{ step.number }}</template>
                </span>
                <span
                  class="min-w-0 flex-1 text-xs"
                  :class="step.state === 'done'
                    ? 'text-success-700 dark:text-success-400'
                    : step.state === 'current'
                      ? 'font-semibold text-primary-700 dark:text-primary-300'
                      : 'text-gray-500 dark:text-gray-400'"
                >
                  {{ step.label }}
                </span>
              </div>
            </div>
          </details>

          <div class="border-t border-gray-100 pt-3 dark:border-gray-800">
            <UButton
              v-if="stage === 1"
              label="定位到文件列表"
              icon="i-lucide-search"
              size="xs"
              color="primary"
              variant="soft"
              class="w-full justify-center"
              @click="emit('focus-files')"
            />
            <div v-else-if="stage === 2" class="grid grid-cols-3 gap-1.5">
              <UButton label="轨道" size="xs" color="neutral" variant="soft" class="justify-center" @click="emit('select-tab', 'tracks')" />
              <UButton label="翻译" size="xs" color="neutral" variant="soft" class="justify-center" @click="emit('select-tab', 'settings')" />
              <UButton label="输出" size="xs" color="neutral" variant="soft" class="justify-center" @click="emit('select-tab', 'output')" />
            </div>
            <UButton
              v-else
              label="开始翻译"
              icon="i-lucide-play"
              size="xs"
              color="primary"
              variant="solid"
              class="w-full justify-center"
              :disabled="!canStart || launching"
              :title="canStart ? undefined : startDisabledReason"
              @click="emit('start')"
            />
          </div>
        </div>
      </template>
    </AppSideDock>
  </div>
</template>

<script setup lang="ts">
import AppSideDock from '../AppSideDock.vue'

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
