<template>
  <AppContainer size="wide" class="space-y-4">
    <PageHeader
      title="术语库"
      :breadcrumb="[{ label: '首页', icon: 'i-lucide-home', to: '/' }, { label: '术语库' }]"
    >
      <template #actions>
        <UButton label="新增术语" icon="i-lucide-plus" size="sm" color="primary" variant="soft" @click="openCreate" />
        <UDropdownMenu :items="headerMenuItems" size="sm">
          <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" size="sm" aria-label="更多操作" title="更多操作" />
        </UDropdownMenu>
      </template>
    </PageHeader>

    <div class="app-toolbar-card">
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <UInput v-model="filters.q" icon="i-lucide-search" size="sm" placeholder="搜索原文或译文" class="min-w-0 flex-1 basis-56" aria-label="搜索术语" aria-controls="glossary-entries" />
        <USelect v-model="filters.scopeType" :items="scopeTypeItems" size="sm" class="w-full sm:w-36" aria-label="作用域筛选" />
        <UInput v-if="filters.scopeType === 'series'" v-model="filters.scopeKey" size="sm" placeholder="系列 Key" class="w-full sm:w-44" aria-label="系列 Key" />
        <UPopover v-model:open="filterPanelOpen" :content="{ align: 'end' }">
          <UButton
            label="筛选"
            icon="i-lucide-sliders-horizontal"
            size="sm"
            color="neutral"
            :variant="advancedFilterCount ? 'soft' : 'ghost'"
            :aria-expanded="filterPanelOpen"
            :aria-pressed="advancedFilterCount > 0"
            aria-controls="glossary-filter-panel"
          />
          <template #content>
            <div id="glossary-filter-panel" class="w-64 space-y-3 p-3">
              <div class="flex items-center justify-between">
                <p class="app-section-title">筛选</p>
                <UButton label="重置" size="xs" color="neutral" variant="ghost" :disabled="!advancedFilterCount" @click="resetFilters" />
              </div>
              <UFormField label="启用状态"><USelect v-model="filters.enabled" :items="enabledItems" class="w-full" /></UFormField>
              <UFormField label="语言对">
                <div class="flex items-center gap-1">
                  <UInput v-model="filters.sourceLang" placeholder="源" class="w-full" />
                  <UIcon name="i-lucide-arrow-right" class="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
                  <UInput v-model="filters.targetLang" placeholder="目标" class="w-full" />
                </div>
              </UFormField>
            </div>
          </template>
        </UPopover>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <span class="app-pill app-pill-neutral whitespace-nowrap">共 {{ data?.total || 0 }} 条</span>
        <UButton
          :label="allPageSelected ? '取消全选' : '全选本页'"
          icon="i-lucide-check-square"
          size="sm"
          color="neutral"
          variant="ghost"
          :disabled="!entries.length"
          @click="toggleSelectAll"
        />
      </div>
      <div v-if="selectedIds.size" class="app-toolbar-row w-full basis-full rounded-lg border border-primary-200/60 bg-primary-50/40 px-3 py-2 dark:border-primary-900/40 dark:bg-primary-950/10">
        <span class="app-pill app-pill-primary">已选 {{ selectedIds.size }} 项</span>
        <UButton label="批量启用" icon="i-lucide-eye" size="sm" color="primary" variant="soft" :loading="bulkAction === 'enable'" :disabled="Boolean(bulkAction)" @click="bulkSetEnabled(true)" />
        <UButton label="批量停用" icon="i-lucide-eye-off" size="sm" color="warning" variant="soft" :loading="bulkAction === 'disable'" :disabled="Boolean(bulkAction)" @click="bulkSetEnabled(false)" />
        <UButton label="批量删除" icon="i-lucide-trash-2" size="sm" color="error" variant="ghost" :loading="bulkAction === 'delete'" :disabled="Boolean(bulkAction)" @click="bulkDelete" />
        <UButton label="清空选择" icon="i-lucide-x" size="sm" color="neutral" variant="ghost" @click="clearSelection" />
      </div>
    </div>

    <div v-if="error && entries.length" class="app-info-banner app-info-error">
      术语库加载失败：{{ errorMessage }}
    </div>

    <div v-if="pending && !entries.length" class="app-card space-y-2 p-4">
      <div v-for="index in 6" :key="index" class="skeleton h-14 w-full" />
    </div>
    <AppEmptyState
      v-else-if="error && !entries.length"
      icon="i-lucide-circle-alert"
      title="术语库加载失败"
      :description="errorMessage"
      tone="error"
    >
      <template #actions>
        <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="primary" variant="soft" :loading="pending" @click="refresh()" />
      </template>
    </AppEmptyState>
    <AppEmptyState
      v-else-if="!entries.length && hasActiveFilters"
      icon="i-lucide-filter-x"
      title="当前筛选下无术语"
      description="调整搜索或筛选条件后再试。"
    >
      <template #actions>
        <UButton label="清空筛选" size="xs" color="neutral" variant="soft" @click="resetFilters" />
      </template>
    </AppEmptyState>
    <AppEmptyState
      v-else-if="!entries.length"
      icon="i-lucide-book-open"
      title="暂无术语"
    />
    <div v-else id="glossary-entries" class="app-card overflow-hidden">
      <div class="divide-y divide-gray-100 dark:divide-gray-800">
        <div
          v-for="entry in entries"
          :key="entry.id"
          class="content-auto-card group flex items-start gap-2.5 px-3 py-2.5 transition-colors hover:bg-gray-50/80 dark:hover:bg-gray-900/30"
          :class="selectedIds.has(entry.id) ? 'bg-primary-50/40 dark:bg-primary-950/10' : ''"
        >
          <UCheckbox
            :model-value="selectedIds.has(entry.id)"
            :aria-label="`选择术语 ${entry.source}`"
            class="mt-0.5 shrink-0"
            @update:model-value="toggleSelection(entry.id)"
          />
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="break-all text-sm font-medium text-gray-900 dark:text-gray-100">{{ entry.source }}</span>
              <UIcon name="i-lucide-arrow-right" class="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
              <span class="break-all text-sm font-medium text-primary-700 dark:text-primary-300">{{ entry.target }}</span>
              <UIcon v-if="!entry.enabled" name="i-lucide-eye-off" class="h-3.5 w-3.5 text-[var(--ui-warning)]" title="已停用" />
              <UIcon v-if="entry.locked" name="i-lucide-lock" class="h-3.5 w-3.5 text-gray-400 dark:text-gray-500" title="已锁定" />
            </div>
            <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-gray-500 dark:text-gray-400">
              <span>{{ entry.scopeType === 'series' ? '系列' : '全局' }}</span>
              <span v-if="entry.scopeType === 'series'" class="max-w-[16rem] truncate" :title="entry.scopeKey">· {{ entry.scopeKey }}</span>
              <span v-if="entry.category">· {{ entry.category }}</span>
              <span v-if="entry.sourceLang || entry.targetLang">· {{ entry.sourceLang || '任意' }} → {{ entry.targetLang || '任意' }}</span>
              <span v-if="entry.notes" class="hidden max-w-[28rem] truncate sm:inline" :title="entry.notes">· {{ entry.notes }}</span>
            </div>
          </div>
          <div class="flex shrink-0 items-center">
            <UButton icon="i-lucide-pencil" size="xs" color="neutral" variant="ghost" aria-label="编辑术语" title="编辑" @click="openEdit(entry)" />
            <UDropdownMenu :items="entryMenuItems(entry)" size="sm">
              <UButton icon="i-lucide-ellipsis" size="xs" color="neutral" variant="ghost" aria-label="更多术语操作" title="更多" />
            </UDropdownMenu>
          </div>
        </div>
      </div>
      <AppPagination
        v-model:page="filters.page"
        v-model:page-size="filters.pageSize"
        :total-pages="totalPages"
        :total="data?.total || 0"
        class="border-t border-gray-100 px-3 py-2 dark:border-gray-800"
      >
        <template #summary>第 {{ filters.page }} / {{ totalPages }} 页</template>
      </AppPagination>
    </div>

    <USlideover v-model:open="editorOpen" :title="editorForm.id ? '编辑术语' : '新增术语'" description="术语会按作用域、语言对和优先级合并到翻译提示中。" :ui="{ content: 'w-full sm:max-w-xl' }">
      <template #body>
        <div class="space-y-4">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <UFormField label="原文" required><UInput v-model="editorForm.source" class="w-full" autofocus /></UFormField>
            <UFormField label="译文" required><UInput v-model="editorForm.target" class="w-full" /></UFormField>
          </div>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <UFormField label="作用域"><USelect v-model="editorForm.scopeType" :items="scopeTypeItemsAll" class="w-full" /></UFormField>
            <UFormField v-if="editorForm.scopeType === 'series'" label="系列 Key"><UInput v-model="editorForm.scopeKey" class="w-full" /></UFormField>
          </div>
          <details class="rounded-lg border border-gray-100 dark:border-gray-800">
            <summary class="cursor-pointer px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300">更多设置</summary>
            <div class="space-y-3 border-t border-gray-100 p-3 dark:border-gray-800">
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <UFormField label="源语言"><UInput v-model="editorForm.sourceLang" placeholder="任意" class="w-full" /></UFormField>
                <UFormField label="目标语言"><UInput v-model="editorForm.targetLang" placeholder="任意" class="w-full" /></UFormField>
                <UFormField label="优先级"><UInputNumber v-model="editorForm.priority" :min="-1000" :max="1000" class="w-full" /></UFormField>
              </div>
              <UFormField label="分类"><UInput v-model="editorForm.category" placeholder="人名 / 地名 / 组织" class="w-full" /></UFormField>
              <UFormField label="备注"><UTextarea v-model="editorForm.notes" :rows="2" class="w-full" /></UFormField>
              <div class="flex flex-wrap gap-5">
                <label class="app-field-row gap-2 text-sm"><span>启用</span><USwitch v-model="editorForm.enabled" /></label>
                <label class="app-field-row gap-2 text-sm"><span>锁定</span><USwitch v-model="editorForm.locked" /></label>
              </div>
            </div>
          </details>
          <p v-if="editorError" class="text-sm text-error-600 dark:text-error-400">{{ editorError }}</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="editorOpen = false" />
          <UButton :label="editorForm.id ? '保存' : '新增'" color="primary" :loading="saving" @click="saveEntry" />
        </div>
      </template>
    </USlideover>

    <USlideover v-model:open="importOpen" title="导入术语" description="支持 CSV / JSON 导入，导入前可预览新增与更新数量。" :ui="{ content: 'w-full sm:max-w-xl' }">
      <template #body>
        <div class="space-y-3">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <UFormField label="格式"><USelect v-model="importForm.format" :items="importFormatItems" class="w-full" /></UFormField>
            <UFormField label="作用域"><USelect v-model="importForm.scopeType" :items="scopeTypeItemsAll" class="w-full" /></UFormField>
            <UFormField v-if="importForm.scopeType === 'series'" label="系列 Key"><UInput v-model="importForm.scopeKey" class="w-full" /></UFormField>
          </div>
          <UFormField label="冲突">
            <USelect v-model="importForm.strategy" :items="importStrategyItems" class="w-full" />
          </UFormField>
          <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-gray-200 px-3 py-2.5 text-xs text-gray-600 transition-colors hover:border-primary-300 hover:bg-primary-50/40 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-primary-950/20">
            <UIcon name="i-lucide-upload" class="h-4 w-4 shrink-0" />
            <span class="min-w-0 flex-1 truncate">{{ importForm.content ? '已选择文件内容' : '选择 CSV / JSON 文件' }}</span>
            <input type="file" accept=".csv,.json,text/csv,application/json" class="sr-only" @change="readImportFile" />
          </label>
          <details class="rounded-lg border border-gray-100 dark:border-gray-800">
            <summary class="cursor-pointer px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300">或粘贴内容</summary>
            <div class="border-t border-gray-100 p-3 dark:border-gray-800">
              <UTextarea v-model="importForm.content" :rows="6" placeholder="source,target&#10;Jedi,绝地" class="w-full font-mono text-xs" />
            </div>
          </details>
          <div v-if="importPreview" class="rounded-lg bg-gray-50 px-3 py-2 text-xs dark:bg-gray-900/40">
            <p>共 {{ importPreview.total }} · 新增 {{ importPreview.inserted }} · 更新 {{ importPreview.updated }} · 跳过 {{ importPreview.skipped }}</p>
            <p v-if="importPreview.errors?.length" class="mt-1 text-[var(--ui-warning)]">{{ importPreview.errors.slice(0, 3).join('；') }}</p>
          </div>
          <p v-if="importError" class="text-sm text-error-600 dark:text-error-400">{{ importError }}</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="importOpen = false" />
          <UButton label="预览" color="neutral" variant="soft" :loading="importing" @click="runImport(true)" />
          <UButton label="导入" color="primary" :loading="importing" :disabled="!importForm.content.trim()" @click="runImport(false)" />
        </div>
      </template>
    </USlideover>

    <USlideover v-model:open="snapshotOpen" title="快照与回滚" description="创建、回滚或删除术语库快照。" :ui="{ content: 'w-full sm:max-w-xl' }">
      <template #body>
        <div class="space-y-4">
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_8rem_1fr_auto]">
            <UFormField label="名称"><UInput v-model="snapshotForm.name" placeholder="可选" class="w-full" /></UFormField>
            <UFormField label="作用域"><USelect v-model="snapshotForm.scopeType" :items="scopeTypeItemsAll" class="w-full" /></UFormField>
            <UFormField v-if="snapshotForm.scopeType === 'series'" label="系列 Key"><UInput v-model="snapshotForm.scopeKey" class="w-full" /></UFormField>
            <UButton label="创建快照" icon="i-lucide-camera" color="primary" size="sm" class="self-end" :loading="snapshotSaving" @click="createSnapshot" />
          </div>
          <div v-if="snapshotLoading && !snapshots.length" class="app-empty rounded-lg border border-gray-100 px-3 py-6 text-center text-sm text-gray-500 dark:border-gray-800 dark:text-gray-400">
            <UIcon name="i-lucide-loader-2" class="mx-auto h-5 w-5 animate-spin text-primary-500" />
            <p class="mt-2">正在加载快照...</p>
          </div>
          <AppEmptyState
            v-else-if="snapshotError"
            icon="i-lucide-circle-alert"
            title="快照加载失败"
            :description="snapshotError"
            tone="error"
          >
            <template #actions>
              <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="primary" variant="soft" :loading="snapshotLoading" @click="loadSnapshots" />
            </template>
          </AppEmptyState>
          <div v-else class="max-h-80 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-100 dark:divide-gray-800 dark:border-gray-800">
            <div v-for="snapshot in snapshots" :key="snapshot.id" class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div class="min-w-0">
                <p class="truncate text-sm font-medium">{{ snapshot.name }}</p>
                <p class="app-meta">{{ snapshot.scopeType === 'series' ? snapshot.scopeKey : '全局' }} · {{ snapshot.entryCount }} 条 · {{ formatDate(snapshot.createdAt) }}</p>
              </div>
              <div class="flex shrink-0 gap-1">
                <UButton icon="i-lucide-rotate-ccw" size="xs" color="warning" variant="ghost" aria-label="回滚快照" title="回滚" @click="rollbackSnapshot(snapshot)" />
                <UButton icon="i-lucide-trash-2" size="xs" color="error" variant="ghost" aria-label="删除快照" title="删除" @click="deleteSnapshot(snapshot)" />
              </div>
            </div>
            <AppEmptyState v-if="!snapshots.length" icon="i-lucide-camera" title="暂无快照" />
          </div>
        </div>
      </template>
    </USlideover>

    <USlideover v-model:open="versionsOpen" :title="`版本历史 · ${versionsEntry?.source || ''}`" description="查看术语的修改、导入与回滚记录。" :ui="{ content: 'w-full sm:max-w-xl' }">
      <template #body>
        <div v-if="versionsLoading && !versions.length" class="app-empty rounded-lg border border-gray-100 px-3 py-6 text-center text-sm text-gray-500 dark:border-gray-800 dark:text-gray-400">
          <UIcon name="i-lucide-loader-2" class="mx-auto h-5 w-5 animate-spin text-primary-500" />
          <p class="mt-2">正在加载版本记录...</p>
        </div>
        <AppEmptyState
          v-else-if="versionsError"
          icon="i-lucide-circle-alert"
          title="版本记录加载失败"
          :description="versionsError"
          tone="error"
        >
          <template #actions>
            <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="primary" variant="soft" :loading="versionsLoading" @click="loadVersions" />
          </template>
        </AppEmptyState>
        <div v-else class="max-h-96 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-100 dark:divide-gray-800 dark:border-gray-800">
          <div v-for="version in versions" :key="version.id" class="px-3 py-2.5 text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium">{{ version.action }} · v{{ version.version }}</span>
              <span class="app-meta">{{ formatDate(version.createdAt) }}</span>
            </div>
            <p v-if="version.after?.target" class="mt-1 truncate text-gray-500 dark:text-gray-400">{{ version.before?.target || '(空)' }} → {{ version.after.target }}</p>
          </div>
          <AppEmptyState v-if="!versions.length" icon="i-lucide-history" title="暂无版本记录" />
        </div>
      </template>
    </USlideover>
  </AppContainer>
</template>

<script setup lang="ts">
import { formatDateTime } from '~~/shared/time'

interface GlossaryEntry {
  id: number
  source: string
  target: string
  sourceLang: string
  targetLang: string
  scopeType: 'global' | 'series'
  scopeKey: string
  category: string
  notes: string
  priority: number
  enabled: boolean
  locked: boolean
  version: number
}

interface GlossaryListResponse {
  entries: GlossaryEntry[]
  total: number
  page: number
  pageSize: number
}

interface ApiErrorLike {
  data?: { message?: string }
  message?: string
}

function apiErrorMessage(error: unknown, fallback: string) {
  if (!error) return fallback
  const apiError = error as ApiErrorLike
  return apiError.data?.message || apiError.message || fallback
}

useHead({ title: '术语库 - SubX' })

const toast = useToast()
const { confirm } = useConfirm()
const timeZone = useTimeZone()
const scopeTypeItems = [
  { label: '全部作用域', value: 'all' },
  { label: '全局', value: 'global' },
  { label: '系列', value: 'series' }
]
const scopeTypeItemsAll = [
  { label: '全局', value: 'global' },
  { label: '系列', value: 'series' }
]
const enabledItems = [
  { label: '全部状态', value: 'all' },
  { label: '已启用', value: 'true' },
  { label: '已停用', value: 'false' }
]
const importFormatItems = [
  { label: 'CSV', value: 'csv' },
  { label: 'JSON', value: 'json' }
]
const importStrategyItems = [
  { label: '跳过已存在（推荐）', value: 'skip' },
  { label: '覆盖已存在', value: 'overwrite' }
]
const filterPanelOpen = ref(false)
const selectedIds = ref<Set<number>>(new Set())
const bulkAction = ref<'' | 'enable' | 'disable' | 'delete'>('')
const filters = reactive({
  q: '',
  scopeType: 'all',
  scopeKey: '',
  enabled: 'all',
  sourceLang: '',
  targetLang: '',
  page: 1,
  pageSize: 20
})
const advancedFilterCount = computed(() => [
  filters.enabled !== 'all',
  Boolean(filters.sourceLang.trim()),
  Boolean(filters.targetLang.trim())
].filter(Boolean).length)
const exporting = ref(false)
const headerMenuItems = computed(() => [
  [{ label: '导入术语', icon: 'i-lucide-upload', onSelect: openImport }],
  [
    { label: '导出 CSV', icon: 'i-lucide-file-text', loading: exporting.value, disabled: exporting.value, onSelect: () => exportGlossary('csv') },
    { label: '导出 JSON', icon: 'i-lucide-file-code', loading: exporting.value, disabled: exporting.value, onSelect: () => exportGlossary('json') }
  ],
  [{ label: '快照与回滚', icon: 'i-lucide-camera', onSelect: openSnapshots }]
])
const debouncedQuery = ref(filters.q)
let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined
watch(() => filters.q, (value) => {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  searchDebounceTimer = setTimeout(() => {
    debouncedQuery.value = value
  }, 300)
})
onBeforeUnmount(() => {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
})
const queryParams = computed(() => ({
  q: debouncedQuery.value.trim() || undefined,
  scopeType: filters.scopeType === 'all' ? undefined : filters.scopeType,
  scopeKey: filters.scopeType === 'series' ? filters.scopeKey.trim() || undefined : undefined,
  enabled: filters.enabled === 'all' ? undefined : filters.enabled,
  sourceLang: filters.sourceLang.trim() || undefined,
  targetLang: filters.targetLang.trim() || undefined,
  page: filters.page,
  pageSize: filters.pageSize
}))
const { data, pending, error, refresh } = await useFetch<GlossaryListResponse>('/api/glossary', { query: queryParams })
const entries = computed<GlossaryEntry[]>(() => data.value?.entries || [])
const errorMessage = computed(() => apiErrorMessage(error.value, '请稍后重试'))
const hasActiveFilters = computed(() => Boolean(
  filters.q.trim()
  || debouncedQuery.value.trim()
  || filters.scopeType !== 'all'
  || filters.enabled !== 'all'
  || filters.sourceLang.trim()
  || filters.targetLang.trim()
))
const totalPages = computed(() => Math.max(1, Math.ceil(Number(data.value?.total || 0) / filters.pageSize)))
const allPageSelected = computed(() => entries.value.length > 0 && entries.value.every(entry => selectedIds.value.has(entry.id)))

watch(() => [filters.q, filters.scopeType, filters.scopeKey, filters.enabled, filters.sourceLang, filters.targetLang, filters.pageSize], () => { filters.page = 1 })
watch(debouncedQuery, () => { filters.page = 1 })
watch(totalPages, (total) => {
  if (filters.page > total) filters.page = total
})
watch(() => filters.page, () => {
  clearSelection()
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
})
watch(() => [debouncedQuery.value, filters.scopeType, filters.scopeKey, filters.enabled, filters.sourceLang, filters.targetLang, filters.pageSize], () => {
  clearSelection()
})

const editorOpen = ref(false)
const saving = ref(false)
const editorError = ref('')
const editorForm = reactive({
  id: 0,
  source: '',
  target: '',
  sourceLang: '',
  targetLang: '',
  scopeType: 'global' as 'global' | 'series',
  scopeKey: '',
  category: '',
  notes: '',
  priority: 0,
  enabled: true,
  locked: false
})

function resetEditor() {
  Object.assign(editorForm, {
    id: 0, source: '', target: '', sourceLang: '', targetLang: '',
    scopeType: 'global', scopeKey: '', category: '', notes: '', priority: 0, enabled: true, locked: false
  })
  editorError.value = ''
}

function openCreate() {
  resetEditor()
  editorOpen.value = true
}

function openEdit(entry: GlossaryEntry) {
  Object.assign(editorForm, { ...entry })
  editorError.value = ''
  editorOpen.value = true
}

async function saveEntry() {
  if (!editorForm.source.trim() || !editorForm.target.trim()) {
    editorError.value = '原文和译文不能为空'
    return
  }
  if (editorForm.scopeType === 'series' && !editorForm.scopeKey.trim()) {
    editorError.value = '系列术语必须填写系列 Key'
    return
  }
  saving.value = true
  editorError.value = ''
  try {
    const body = { ...editorForm, scopeKey: editorForm.scopeType === 'series' ? editorForm.scopeKey.trim() : '' }
    if (editorForm.id) await $fetch(`/api/glossary/${editorForm.id}`, { method: 'PATCH', body })
    else await $fetch('/api/glossary', { method: 'POST', body })
    editorOpen.value = false
    toast.add({ title: editorForm.id ? '术语已更新' : '术语已新增', color: 'success' })
    await refresh()
  } catch (e: any) {
    editorError.value = e?.data?.message || e?.message || '保存失败'
  } finally {
    saving.value = false
  }
}

function clearSelection() {
  selectedIds.value = new Set()
}

function toggleSelection(id: number) {
  const next = new Set(selectedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selectedIds.value = next
}

function toggleSelectAll() {
  if (allPageSelected.value) {
    clearSelection()
    return
  }
  selectedIds.value = new Set(entries.value.map(entry => entry.id))
}

async function bulkSetEnabled(enabled: boolean) {
  if (bulkAction.value) return
  const targets = entries.value.filter(entry => selectedIds.value.has(entry.id) && entry.enabled !== enabled)
  if (!targets.length) {
    toast.add({ title: '无需调整', description: '所选术语已经是目标状态', color: 'neutral' })
    return
  }
  bulkAction.value = enabled ? 'enable' : 'disable'
  try {
    await Promise.all(targets.map(entry => $fetch(`/api/glossary/${entry.id}`, {
      method: 'PATCH',
      body: { ...entry, enabled }
    })))
    toast.add({ title: enabled ? '已批量启用' : '已批量停用', description: `已更新 ${targets.length} 条术语`, color: 'success' })
    clearSelection()
    await refresh()
  } catch (e: any) {
    toast.add({ title: '批量操作失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    bulkAction.value = ''
  }
}

async function bulkDelete() {
  if (bulkAction.value || !selectedIds.value.size) return
  const count = selectedIds.value.size
  if (!(await confirm({
    title: `删除选中的 ${count} 条术语？`,
    description: '删除后不可恢复；已用于后续任务翻译的术语历史不会自动重写。',
    confirmLabel: '批量删除',
    color: 'error'
  }))) return
  bulkAction.value = 'delete'
  try {
    const ids = Array.from(selectedIds.value)
    await Promise.all(ids.map(id => $fetch(`/api/glossary/${id}`, { method: 'DELETE' })))
    toast.add({ title: '已批量删除', description: `已删除 ${ids.length} 条术语`, color: 'success' })
    clearSelection()
    await refresh()
  } catch (e: any) {
    toast.add({ title: '批量删除失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    bulkAction.value = ''
  }
}

function resetFilters() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  filters.q = ''
  debouncedQuery.value = ''
  filters.scopeType = 'all'
  filters.scopeKey = ''
  filters.enabled = 'all'
  filters.sourceLang = ''
  filters.targetLang = ''
  filters.page = 1
}

function entryMenuItems(entry: GlossaryEntry) {
  return [
    { label: '版本历史', icon: 'i-lucide-history', onSelect: () => openVersions(entry) },
    { label: '删除术语', icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => removeEntry(entry) }
  ]
}

async function removeEntry(entry: GlossaryEntry) {
  if (!(await confirm({ title: '删除这条术语？', description: `${entry.source} → ${entry.target}`, confirmLabel: '删除', color: 'error' }))) return
  try {
    await $fetch(`/api/glossary/${entry.id}`, { method: 'DELETE' })
    const nextSelected = new Set(selectedIds.value)
    nextSelected.delete(entry.id)
    selectedIds.value = nextSelected
    toast.add({ title: '术语已删除', color: 'success' })
    await refresh()
  } catch (e: any) {
    toast.add({ title: '删除失败', description: e?.data?.message || e?.message || '未知错误', color: 'error' })
  }
}

async function exportGlossary(format: 'csv' | 'json' = 'csv') {
  exporting.value = true
  try {
    const result: any = await $fetch('/api/glossary/export', { query: { ...queryParams.value, format, page: undefined, pageSize: undefined } })
    const blob = new Blob([result.content], { type: result.contentType || 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = result.filename || `subx-glossary.${format}`
    link.click()
    URL.revokeObjectURL(url)
    toast.add({ title: '已导出', description: result.filename, color: 'success' })
  } catch (e: any) {
    toast.add({ title: '导出失败', description: e?.data?.message || e?.message || '未知错误', color: 'error' })
  } finally {
    exporting.value = false
  }
}

const importOpen = ref(false)
const importing = ref(false)
const importError = ref('')
const importPreview = ref<any>(null)
const importForm = reactive({ format: 'csv', scopeType: 'global' as 'global' | 'series', scopeKey: '', strategy: 'skip', content: '' })

function openImport() {
  importError.value = ''
  importPreview.value = null
  importOpen.value = true
}

async function readImportFile(event: Event) {
  const file = (event.target as HTMLInputElement)?.files?.[0]
  if (!file) return
  importForm.content = await file.text()
  importForm.format = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv'
  importPreview.value = null
}

async function runImport(dryRun: boolean) {
  if (!importForm.content.trim()) return
  importing.value = true
  importError.value = ''
  try {
    const result: any = await $fetch('/api/glossary/import', {
      method: 'POST',
      body: { ...importForm, dryRun }
    })
    importPreview.value = result
    if (!dryRun) {
      toast.add({ title: '导入完成', description: `新增 ${result.inserted} · 更新 ${result.updated} · 跳过 ${result.skipped}`, color: 'success' })
      await refresh()
    }
  } catch (e: any) {
    importError.value = e?.data?.message || e?.message || '导入失败'
  } finally {
    importing.value = false
  }
}

const snapshotOpen = ref(false)
const snapshotSaving = ref(false)
const snapshotLoading = ref(false)
const snapshotError = ref('')
const snapshots = ref<any[]>([])
const snapshotForm = reactive({ name: '', scopeType: 'global' as 'global' | 'series', scopeKey: '' })

async function loadSnapshots() {
  snapshotLoading.value = true
  snapshotError.value = ''
  try {
    const result: any = await $fetch('/api/glossary/snapshots')
    snapshots.value = result.snapshots || []
  } catch (e: any) {
    snapshots.value = []
    snapshotError.value = e?.data?.message || e?.message || '无法加载快照'
  } finally {
    snapshotLoading.value = false
  }
}

async function openSnapshots() {
  snapshotOpen.value = true
  await loadSnapshots()
}

async function createSnapshot() {
  if (snapshotForm.scopeType === 'series' && !snapshotForm.scopeKey.trim()) {
    toast.add({ title: '请填写系列 Key', color: 'warning' })
    return
  }
  snapshotSaving.value = true
  try {
    await $fetch('/api/glossary/snapshots', { method: 'POST', body: snapshotForm })
    toast.add({ title: '快照已创建', color: 'success' })
    await loadSnapshots()
  } catch (e: any) {
    toast.add({ title: '创建快照失败', description: e?.data?.message || e?.message || '未知错误', color: 'error' })
  } finally {
    snapshotSaving.value = false
  }
}

async function rollbackSnapshot(snapshot: any) {
  if (!(await confirm({
    title: '回滚到该快照？',
    description: `将替换${snapshot.scopeType === 'series' ? `系列 ${snapshot.scopeKey}` : '全局'}当前全部术语，共 ${snapshot.entryCount} 条。`,
    confirmLabel: '回滚',
    color: 'warning'
  }))) return
  try {
    await $fetch('/api/glossary/rollback', { method: 'POST', body: { snapshotId: snapshot.id } })
    clearSelection()
    toast.add({ title: '已回滚', color: 'success' })
    await refresh()
  } catch (e: any) {
    toast.add({ title: '回滚失败', description: e?.data?.message || e?.message || '未知错误', color: 'error' })
  }
}

async function deleteSnapshot(snapshot: any) {
  if (!(await confirm({ title: '删除快照？', description: snapshot.name, confirmLabel: '删除', color: 'error' }))) return
  try {
    await $fetch(`/api/glossary/snapshots/${snapshot.id}`, { method: 'DELETE' })
    await loadSnapshots()
  } catch (e: any) {
    toast.add({ title: '删除快照失败', description: e?.data?.message || e?.message || '未知错误', color: 'error' })
  }
}

const versionsOpen = ref(false)
const versionsEntry = ref<GlossaryEntry | null>(null)
const versionsLoading = ref(false)
const versionsError = ref('')
const versions = ref<any[]>([])

async function loadVersions() {
  const entry = versionsEntry.value
  if (!entry) return
  versionsLoading.value = true
  versionsError.value = ''
  try {
    const result: any = await $fetch('/api/glossary/versions', { query: { entryId: entry.id } })
    versions.value = result.versions || []
  } catch (e: any) {
    versions.value = []
    versionsError.value = e?.data?.message || e?.message || '无法加载版本记录'
  } finally {
    versionsLoading.value = false
  }
}

async function openVersions(entry: GlossaryEntry) {
  versionsEntry.value = entry
  versionsOpen.value = true
  versions.value = []
  await loadVersions()
}

function formatDate(value: string | undefined) {
  return formatDateTime(value, timeZone)
}
</script>
