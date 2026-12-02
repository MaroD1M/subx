<template>
  <AppContainer size="wide" class="space-y-6">
    <PageHeader
      title="视频翻译"
      description="选择视频，提取字幕并翻译。"
      :breadcrumb="[{ label: '首页', icon: 'i-lucide-home' }]"
    />

    <div v-if="showSetupCard" class="app-card p-4 sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <p class="app-section-title">开始使用 SubX</p>
          <span v-if="!hasMediaRoot" class="app-pill app-pill-warning">缺少媒体库</span>
          <span v-if="!hasApiKey" class="app-pill app-pill-warning">缺少 AI 连接</span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UButton v-if="!hasMediaRoot" label="添加媒体库" icon="i-lucide-library-big" size="xs" color="primary" variant="soft" to="/media-libraries" />
          <UButton v-if="!hasApiKey" label="配置 AI 连接" icon="i-lucide-key-round" size="xs" color="primary" variant="soft" to="/settings?tab=ai" />
          <UButton label="系统体检" icon="i-lucide-stethoscope" size="xs" color="neutral" variant="soft" to="/settings?tab=health" />
        </div>
      </div>
    </div>

    <FileBrowser />
  </AppContainer>
</template>

<script setup>
useHead({
  title: '首页 - SubX'
})

const { data: config } = await useAppConfigData()

const hasMediaRoot = computed(() => {
  const roots = Array.isArray(config.value?.mediaRoots)
    ? config.value.mediaRoots.filter((root) => root?.enabled !== false && root?.name && root?.path)
    : []
  return roots.length > 0
})
const hasApiKey = computed(() => Boolean(String(config.value?.apiKey || '').trim()))
const showSetupCard = computed(() => !hasMediaRoot.value || !hasApiKey.value)
</script>
