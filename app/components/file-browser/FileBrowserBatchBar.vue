<template>
  <div class="mb-3 space-y-2 rounded-lg border border-primary-100 bg-primary-50/50 p-3 dark:border-primary-900/40 dark:bg-primary-950/20">
    <div class="flex items-center gap-2">
      <UIcon name="i-lucide-list-plus" class="h-4 w-4 shrink-0 text-primary-600 dark:text-primary-300" />
      <p class="min-w-0 flex-1 truncate text-xs font-semibold text-primary-800 dark:text-primary-200">批量任务</p>
      <UBadge color="primary" variant="subtle" size="sm">{{ selectedFileCount }} 个文件</UBadge>
    </div>
    <div class="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <UFormField label="名称" class="col-span-2 lg:col-span-1">
        <UInput v-model="policy.name" placeholder="可选" class="w-full" aria-label="批次名称" />
      </UFormField>
      <UFormField label="优先级">
        <UInputNumber v-model="policy.priority" :min="-1000" :max="1000" class="w-full" aria-label="批次优先级" />
      </UFormField>
      <UFormField label="计划时间">
        <UInput v-model="policy.scheduledAt" type="datetime-local" class="w-full" aria-label="计划执行时间" />
      </UFormField>
      <UFormField label="失败重试">
        <USelect v-model="policy.retryPreset" :items="retryPresetOptions" class="w-full" aria-label="失败重试策略" />
      </UFormField>
    </div>
    <details class="rounded-lg bg-white/60 px-2.5 py-1.5 dark:bg-gray-950/30">
      <summary class="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
        <UIcon name="i-lucide-sliders-horizontal" class="h-3.5 w-3.5" />
        轨道与去重
      </summary>
      <div class="mt-2 space-y-2 border-t border-gray-100 pt-2 dark:border-gray-800">
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <UFormField label="字幕语言">
            <USelect v-model="policy.subtitleLanguage" :items="trackLanguageOptions" class="w-full" />
          </UFormField>
          <UFormField label="音轨语言">
            <USelect v-model="policy.audioLanguage" :items="trackLanguageOptions" class="w-full" />
          </UFormField>
        </div>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
            <span>同集去重</span>
            <USwitch v-model="policy.dedupeEpisodes" aria-label="同集多版本自动去重" />
          </label>
          <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
            <span>优先默认轨</span>
            <USwitch v-model="policy.preferDefault" aria-label="优先默认轨" />
          </label>
          <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
            <span>允许强制轨</span>
            <USwitch v-model="policy.allowForcedSubtitle" aria-label="允许强制字幕轨" />
          </label>
          <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
            <span>无字幕时 ASR</span>
            <USwitch v-model="policy.fallbackToAsr" aria-label="无字幕时自动语音识别" />
          </label>
        </div>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  policy: Record<string, any>
  retryPresetOptions: Array<{ label: string, value: string }>
  trackLanguageOptions: Array<{ label: string, value: string }>
  selectedFileCount: number
}>()
</script>
