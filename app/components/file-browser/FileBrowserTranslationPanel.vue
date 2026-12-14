<template>
  <div class="app-card-muted p-3">
    <p v-if="simpleMode" class="mb-2 flex items-center gap-1.5 rounded-lg border border-primary-100 bg-primary-50/60 px-3 py-2 text-xs leading-5 text-primary-700 dark:border-primary-900/40 dark:bg-primary-500/5 dark:text-primary-300">
      <UIcon name="i-lucide-wand-sparkles" class="h-3.5 w-3.5 shrink-0" />
      简洁模式已开启，高级选项已隐藏
    </p>
    <div class="space-y-4">
      <div class="space-y-3 p-0.5">
        <template v-if="!simpleMode">
          <UFormField label="翻译风格">
            <USelect v-model="options.stylePreset" :items="styleOptions" class="w-full" :disabled="options.outputMode === 'original'" />
          </UFormField>
          <div v-if="currentStyle" class="flex items-start gap-3 rounded-lg border border-gray-100 bg-gray-50 p-3 transition-all dark:border-gray-700/50 dark:bg-gray-800/50">
            <UIcon :name="currentStyle.icon || 'i-lucide-wand-sparkles'" class="mt-0.5 h-5 w-5 shrink-0 text-primary-700" />
            <div class="min-w-0 space-y-0.5">
              <p class="text-xs font-semibold text-gray-800 dark:text-gray-200">{{ currentStyle.name }}</p>
              <p class="app-caption">{{ currentStyle.description }}</p>
            </div>
          </div>
        </template>
        <p v-if="!simpleMode" class="app-stat-label">作品背景与追加要求</p>
      </div>

      <div v-if="!simpleMode" class="space-y-3 pt-1" :class="{ 'opacity-70': options.outputMode === 'original' }">
        <div v-if="showSeriesMemory" class="flex flex-wrap items-center gap-2 rounded-lg border border-primary-100 bg-primary-50/60 px-3 py-2 dark:border-primary-900/40 dark:bg-primary-500/5">
          <UIcon name="i-lucide-brain" class="h-4 w-4 shrink-0 text-primary-600 dark:text-primary-400" />
          <span class="text-xs font-semibold text-primary-800 dark:text-primary-200">系列记忆</span>
          <UBadge v-if="seriesProfileLoading" color="neutral" variant="subtle" size="sm">加载中</UBadge>
          <UBadge v-else-if="seriesProfile && !seriesAutofillSuppressed" color="primary" variant="subtle" size="sm">已应用</UBadge>
          <UBadge v-else-if="seriesProfile" color="neutral" variant="subtle" size="sm">已忽略</UBadge>
          <UBadge v-else color="neutral" variant="subtle" size="sm">暂无</UBadge>
          <span v-if="seriesProfile?.title || seriesInferredTitle" class="min-w-0 flex-1 truncate text-xs text-primary-800 dark:text-primary-200" :title="seriesProfile?.title || seriesInferredTitle">
            {{ seriesProfile?.title || seriesInferredTitle }}
          </span>
          <UButton label="编辑系列记忆" icon="i-lucide-pencil" color="primary" variant="soft" size="xs" class="ml-auto shrink-0" @click="emit('open-series-memory')" />
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs font-medium text-gray-600 dark:text-gray-300">片名与剧情背景</p>
          <div class="flex flex-wrap items-center gap-1.5">
            <UButton label="搜索 TMDB" icon="i-lucide-search" size="xs" color="primary" variant="soft" :loading="metadataSearching" @click="emit('open-metadata')" />
            <UButton label="清空" icon="i-lucide-eraser" size="xs" color="neutral" variant="ghost" :loading="metadataClearing" @click="emit('clear-metadata')" />
          </div>
        </div>
        <div class="grid grid-cols-1 gap-3">
          <UFormField label="片名 / 剧集名">
            <UInput v-model="options.contentTitle" placeholder="例如：权力的游戏 S01E01" class="w-full" :disabled="options.outputMode === 'original'" />
          </UFormField>
          <UFormField label="剧情背景 / 人物关系">
            <UTextarea v-model="options.contentBackground" :rows="3" autoresize :maxrows="6" placeholder="例如：本集发生在北境，琼恩与守夜人首次相遇；主要人物有..." class="w-full" :disabled="options.outputMode === 'original'" />
          </UFormField>
          <UFormField label="额外翻译要求">
            <UTextarea v-model="options.customInstructions" :rows="2" autoresize :maxrows="5" placeholder="例如：角色名保持与术语表一致；不要使用网络流行语。" class="w-full" :disabled="options.outputMode === 'original'" />
          </UFormField>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  simpleMode: boolean
  options: Record<string, any>
  styleOptions: Array<{ label: string, value: string }>
  currentStyle: any
  showSeriesMemory: boolean
  seriesProfile: any
  seriesProfileLoading: boolean
  seriesAutofillSuppressed: boolean
  seriesInferredTitle: string
  metadataSearching: boolean
  metadataClearing: boolean
}>()

const emit = defineEmits<{
  'open-series-memory': []
  'open-metadata': []
  'clear-metadata': []
}>()
</script>
