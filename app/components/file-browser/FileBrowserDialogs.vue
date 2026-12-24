<template>
  <UModal
    v-model:open="folderOpen"
    :title="folderMode === 'create' ? '新建文件夹' : '重命名'"
    :description="folderMode === 'create' ? '请输入新文件夹名称。' : '请输入新的文件名或目录名。'"
    :ui="{ content: 'max-h-[90dvh] overflow-y-auto' }"
  >
    <template #content>
      <div class="space-y-4 p-5">
        <div class="break-all rounded-lg border border-gray-100 bg-gray-50/70 p-3 text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-900/40 dark:text-gray-400">
          {{ folderMode === 'create' ? `创建位置：${activeRootPath}` : `当前对象：${selectedNodeName || '-'}` }}
        </div>
        <UFormField :label="folderMode === 'create' ? '文件夹名称' : '新名称'" required>
          <UInput
            v-model="folderValue"
            :placeholder="folderMode === 'create' ? '例如：Season 2' : '请输入新的名称'"
            class="w-full"
            @keyup.enter="emit('submit-folder')"
          />
        </UFormField>
        <div class="flex items-center justify-end gap-3">
          <UButton label="取消" color="neutral" variant="ghost" @click="folderOpen = false; emit('close-folder')" />
          <UButton
            :label="folderMode === 'create' ? '创建' : '保存'"
            color="primary"
            :loading="folderLoading"
            @click="emit('submit-folder')"
          />
        </div>
      </div>
    </template>
  </UModal>

  <UModal v-model:open="deleteOpen" title="确认删除" description="删除后不可恢复，请确认是否继续。" :ui="{ content: 'max-h-[90dvh] overflow-y-auto' }">
    <template #content>
      <div class="space-y-4 p-5">
        <div class="app-info-banner app-info-error items-start gap-3 p-3">
          <UIcon name="i-lucide-alert-triangle" class="mt-0.5 h-5 w-5 shrink-0" />
          <div class="min-w-0 space-y-1">
            <p class="text-sm font-medium">即将删除：{{ deleteTargetLabel }}</p>
            <p v-if="deleteMode === 'bulk'" class="break-all text-xs opacity-90">{{ bulkDeletePreview }}</p>
            <p class="break-all text-xs opacity-90">此操作将永久删除所选文件或目录，请谨慎确认。</p>
          </div>
        </div>
        <div class="flex items-center justify-end gap-3">
          <UButton label="取消" color="neutral" variant="ghost" @click="deleteOpen = false" />
          <UButton label="确认删除" color="error" variant="soft" :loading="deleteLoading" @click="emit('confirm-delete')" />
        </div>
      </div>
    </template>
  </UModal>

  <UModal v-model:open="seriesOpen" title="编辑系列记忆" description="为当前系列保存标题、背景、摘要与术语表，后续剧集可自动复用。" :ui="{ content: 'max-h-[90dvh] overflow-y-auto' }">
    <template #content>
      <div class="space-y-4 p-5">
        <div class="break-all rounded-lg border border-gray-100 bg-gray-50/70 p-3 text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-900/40 dark:text-gray-400">
          {{ seriesDisplayTitle }}
        </div>
        <UFormField label="系列标题">
          <UInput v-model="seriesForm.title" placeholder="例如：权力的游戏" class="w-full" />
        </UFormField>
        <UFormField label="剧情背景 / 人物关系">
          <UTextarea v-model="seriesForm.background" :rows="3" autoresize :maxrows="8" placeholder="例如：故事发生在维斯特洛大陆，主要家族之间争夺铁王座。" class="w-full" />
        </UFormField>
        <UFormField label="系列摘要">
          <UTextarea v-model="seriesForm.summary" :rows="2" autoresize :maxrows="6" placeholder="例如：前几集的关键剧情、人物关系变化或翻译约定。" class="w-full" />
        </UFormField>
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-medium text-gray-700 dark:text-gray-300">系列术语表</span>
            <UButton label="添加术语" icon="i-lucide-plus" size="xs" color="primary" variant="soft" @click="emit('add-glossary-row')" />
          </div>
          <div v-if="seriesGlossaryRows.length" class="space-y-2">
            <div v-for="(row, index) in seriesGlossaryRows" :key="index" class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
              <UInput v-model="row.key" placeholder="原文/人名" />
              <UInput v-model="row.value" placeholder="译文" />
              <UButton icon="i-lucide-trash-2" color="error" variant="ghost" size="sm" aria-label="删除术语" @click="emit('remove-glossary-row', index)" />
            </div>
          </div>
          <p v-else class="text-xs text-gray-500 dark:text-gray-400">暂无术语，点击“添加术语”开始配置。</p>
        </div>
        <div class="flex items-center justify-end gap-3">
          <UButton label="取消" color="neutral" variant="ghost" @click="seriesOpen = false" />
          <UButton label="保存系列记忆" color="primary" :loading="seriesSaving" @click="emit('save-series')" />
        </div>
      </div>
    </template>
  </UModal>

  <UModal v-model:open="metadataOpen" title="搜索 TMDB 元数据" description="手动输入关键词搜索；留空则使用当前文件名。结果只会填入当前任务，不会自动搜索。" :ui="{ content: 'max-h-[90dvh] overflow-y-auto' }">
    <template #content>
      <div class="space-y-4 p-5">
        <UFormField label="搜索关键词">
          <UInput
            v-model="metadataQuery"
            placeholder="例如：片名 或 剧名 S01E01；留空使用文件名"
            class="w-full"
            @keydown.enter.prevent="emit('search-metadata')"
          />
        </UFormField>
        <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">搜索会使用设置页保存的 TMDB API Key。体育赛事等文件可能没有匹配结果，建议直接清空后手动填写。</p>
        <div class="flex items-center justify-end gap-3">
          <UButton label="取消" color="neutral" variant="ghost" @click="metadataOpen = false" />
          <UButton label="搜索并填充" icon="i-lucide-search" color="primary" :loading="metadataSearching" @click="emit('search-metadata')" />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
defineProps<{
  folderMode: 'create' | 'rename'
  folderLoading: boolean
  activeRootPath: string
  selectedNodeName: string
  deleteTargetLabel: string
  deleteMode: 'single' | 'bulk'
  bulkDeletePreview: string
  deleteLoading: boolean
  seriesDisplayTitle: string
  seriesForm: { title: string, background: string, summary: string }
  seriesGlossaryRows: Array<{ key: string, value: string }>
  seriesSaving: boolean
  metadataSearching: boolean
}>()

const folderOpen = defineModel<boolean>('folderOpen', { required: true })
const folderValue = defineModel<string>('folderValue', { required: true })
const deleteOpen = defineModel<boolean>('deleteOpen', { required: true })
const seriesOpen = defineModel<boolean>('seriesOpen', { required: true })
const metadataOpen = defineModel<boolean>('metadataOpen', { required: true })
const metadataQuery = defineModel<string>('metadataQuery', { required: true })

const emit = defineEmits<{
  'submit-folder': []
  'close-folder': []
  'confirm-delete': []
  'add-glossary-row': []
  'remove-glossary-row': [index: number]
  'save-series': []
  'search-metadata': []
}>()
</script>
