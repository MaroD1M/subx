<template>
  <AppContainer size="wide" class="space-y-6 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
    <PageHeader
      class="shrink-0"
      title="视频翻译"
      :breadcrumb="[{ label: '首页', icon: 'i-lucide-home' }]"
    />

    <div v-if="showSetupCard" class="app-card shrink-0 p-3 sm:p-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <p class="app-section-title">开始使用 SubX</p>
            <span v-if="!hasMediaRoot" class="app-pill app-pill-warning">缺少媒体库</span>
            <span v-if="!hasApiKey" class="app-pill app-pill-warning">缺少 AI 连接</span>
          </div>
          <p class="app-caption">补齐缺少的配置后，即可浏览媒体库并创建第一个翻译任务。</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UButton v-if="!hasMediaRoot" label="添加媒体库" icon="i-lucide-library-big" size="xs" color="primary" variant="soft" to="/media-libraries" />
          <UButton v-if="!hasApiKey" label="配置 AI 连接" icon="i-lucide-key-round" size="xs" color="primary" variant="soft" to="/settings?tab=ai" />
        </div>
      </div>
    </div>

    <FileBrowser class="lg:min-h-0 lg:flex-1" />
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
const showSetupCard = computed(() => Boolean(config.value) && (!hasMediaRoot.value || !hasApiKey.value))
</script>
