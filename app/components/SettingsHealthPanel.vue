<template>
  <SettingsSection title="系统体检" description="检查数据库、依赖与配置状态。">
    <template #actions>
      <UButton label="重新检测" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="ghost" :loading="loading" @click="loadChecks" />
    </template>

    <div v-if="loading && !checks.length" class="space-y-3 py-6 text-center text-xs text-gray-500 dark:text-gray-400">
      <UIcon name="i-lucide-loader-2" class="h-5 w-5 animate-spin" />
      <p>正在检查系统状态...</p>
    </div>
    <div v-else-if="error" class="app-info-banner app-info-error space-y-3 p-4 text-sm" role="alert">
      <p>{{ error }}</p>
      <UButton label="重试" size="xs" color="error" variant="soft" @click="loadChecks" />
    </div>
    <div v-else class="space-y-4">
      <div class="flex flex-wrap items-center gap-2">
        <UBadge :color="summaryColor" variant="subtle">{{ summaryLabel }}</UBadge>
        <span class="text-xs text-gray-500 dark:text-gray-400">检测时间：{{ formatDate(checkedAt) }}</span>
      </div>

      <div v-if="warnings.length" class="app-info-warning space-y-1.5 p-3" role="alert">
        <p class="flex items-center gap-2 text-xs font-semibold">
          <UIcon name="i-lucide-triangle-alert" class="h-4 w-4 shrink-0" />
          需要注意
        </p>
        <ul class="list-disc space-y-0.5 pl-5 text-xs leading-5">
          <li v-for="warning in warnings" :key="warning.id">{{ warning.message }}</li>
        </ul>
      </div>

      <div v-if="checks.length" class="grid gap-2 md:grid-cols-2">
        <div v-for="check in checks" :key="check.id" class="app-card-muted space-y-1.5 p-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex min-w-0 items-start gap-2">
              <UIcon :name="iconFor(check.status)" class="mt-0.5 h-4 w-4 shrink-0" :class="textColorFor(check.status)" />
              <p class="min-w-0 text-sm font-medium text-gray-800 dark:text-gray-200">{{ check.label }}</p>
            </div>
            <UBadge :color="badgeColorFor(check.status)" variant="subtle" size="sm" class="shrink-0">{{ statusLabel(check.status) }}</UBadge>
          </div>
          <p class="break-words text-xs leading-5 text-gray-500 dark:text-gray-400">{{ check.message }}</p>
          <details v-if="check.detail" class="group">
            <summary class="cursor-pointer list-none text-[11px] font-medium text-primary-700 dark:text-primary-300 [&::-webkit-details-marker]:hidden">
              详情
            </summary>
            <p class="mt-1 break-all text-[11px] leading-5 text-gray-500 dark:text-gray-400">{{ check.detail }}</p>
          </details>
        </div>
      </div>

      <div v-if="!checks.length" class="app-empty text-sm text-gray-500 dark:text-gray-400">本次没有返回检查项</div>

      <p class="app-caption">体检只读；实景预览与中文烧录依赖服务器字体。</p>
    </div>
  </SettingsSection>
</template>

<script setup lang="ts">
import { formatDateTime } from '~~/shared/time'
const toast = useToast()
const loading = ref(false)
const timeZone = useTimeZone()
const error = ref('')
const checks = ref<any[]>([])
const warnings = ref<any[]>([])
const checkedAt = ref('')
const summary = ref<'ok' | 'warning' | 'error'>('ok')

const summaryLabel = computed(() => summary.value === 'ok' ? '系统状态良好' : summary.value === 'warning' ? '有需要关注的项' : '发现错误')
const summaryColor = computed(() => summary.value === 'ok' ? 'success' : summary.value === 'warning' ? 'warning' : 'error')

function statusLabel(status: string) {
  return status === 'ok' ? '正常' : status === 'warning' ? '注意' : '错误'
}
function badgeColorFor(status: string) {
  return status === 'ok' ? 'success' : status === 'warning' ? 'warning' : 'error'
}
function textColorFor(status: string) {
  return status === 'ok' ? 'text-[var(--ui-success)]' : status === 'warning' ? 'text-[var(--ui-warning)]' : 'text-[var(--ui-error)]'
}
function iconFor(status: string) {
  return status === 'ok' ? 'i-lucide-circle-check' : status === 'warning' ? 'i-lucide-triangle-alert' : 'i-lucide-circle-x'
}
function formatDate(value: string) {
  return formatDateTime(value, timeZone)
}

async function loadChecks() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const response: any = await $fetch('/api/health/diagnostics')
    checks.value = Array.isArray(response?.checks) ? response.checks : []
    warnings.value = Array.isArray(response?.warnings) ? response.warnings : []
    checkedAt.value = String(response?.checkedAt || '')
    summary.value = response?.summary === 'error' ? 'error' : response?.summary === 'warning' ? 'warning' : 'ok'
  } catch (e: any) {
    error.value = e?.data?.message || e?.message || '系统体检失败'
    toast.add({ title: '系统体检失败', description: error.value, color: 'error' })
  } finally {
    loading.value = false
  }
}

onMounted(() => { void loadChecks() })
</script>
