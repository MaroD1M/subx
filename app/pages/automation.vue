<template>
  <AppContainer size="wide" class="space-y-6 pb-24">
    <PageHeader
      title="自动化"
      description="监控媒体目录、自动创建任务、发送通知，并通过 API Token 接入外部工具。"
      :breadcrumb="[{ label: '首页', icon: 'i-lucide-home', to: '/' }, { label: '自动化', icon: 'i-lucide-workflow' }]"
    >
      <template #actions>
        <UButton label="刷新" icon="i-lucide-refresh-cw" size="sm" color="neutral" variant="soft" :loading="refreshing" @click="refreshAll" />
        <UButton label="API 文档" icon="i-lucide-file-json-2" size="sm" color="neutral" variant="ghost" to="/api/openapi.json" target="_blank" />
      </template>
    </PageHeader>

    <div v-if="automationLoadError" class="app-info-error flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
      <span>自动化数据加载失败：{{ automationLoadError }}</span>
      <UButton label="重试" size="xs" color="error" variant="soft" :loading="refreshing" @click="refreshAll" />
    </div>

    <details class="app-section group">
      <summary class="app-section-head cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <div class="min-w-0">
          <p class="app-section-title">全局自动化设置</p>
          <p class="app-caption">并发与通知默认值。</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="app-pill" :class="automationConfig.notificationEnabled === false ? 'app-pill-neutral' : 'app-pill-success'">
            {{ automationConfig.notificationEnabled === false ? '通知已关闭' : '通知已启用' }}
          </span>
          <span class="app-pill app-pill-neutral">并发 {{ automationConfig.automationConcurrency }}</span>
          <UIcon name="i-lucide-chevron-down" class="h-4 w-4 text-gray-400 transition-transform group-open:rotate-180 dark:text-gray-500" aria-hidden="true" />
        </div>
      </summary>
      <div class="app-section-body space-y-4">
        <div class="grid gap-3 md:grid-cols-3">
          <UFormField label="自动任务并发上限">
            <UInput v-model.number="automationConfig.automationConcurrency" type="number" min="1" max="10" class="w-full" />
          </UFormField>
          <UFormField label="低置信度通知阈值">
            <UInput v-model.number="lowConfidencePercent" type="number" min="0" max="100" class="w-full">
              <template #trailing><span class="app-meta">%</span></template>
            </UInput>
          </UFormField>
          <div class="flex items-end">
            <div class="app-field-row w-full">
              <span class="text-sm text-gray-600 dark:text-gray-300">启用通知</span>
              <USwitch v-model="automationConfig.notificationEnabled" aria-label="启用通知" />
            </div>
          </div>
        </div>
        <div class="flex justify-end">
          <UButton label="保存全局设置" icon="i-lucide-save" color="primary" :loading="savingConfig" @click="saveAutomationConfig" />
        </div>
      </div>
    </details>

    <div class="space-y-4">
      <AppSubNav v-model="activeTab" :items="tabs" label="自动化分区" />

      <div class="min-w-0 space-y-4">
        <section v-show="activeTab === 'folders'" class="space-y-4" aria-label="监控目录">
          <div class="app-section">
            <div class="app-section-head">
              <div>
                <p class="app-section-title">监控目录</p>
                <p class="app-caption">新文件稳定后自动创建任务；历史文件请使用“回填”。</p>
              </div>
              <UButton label="新增监控目录" icon="i-lucide-folder-plus" color="primary" variant="soft" @click="openFolderModal()" />
            </div>

            <div class="app-section-body space-y-4">
              <div v-if="folders.length" class="app-stat-grid">
                <div class="app-stat">
                  <p class="app-stat-label">监控目录</p>
                  <p class="app-stat-value text-gray-800 dark:text-gray-200">{{ folderStats.total }}</p>
                </div>
                <div class="app-stat">
                  <p class="app-stat-label">已启用</p>
                  <p class="app-stat-value text-gray-800 dark:text-gray-200">{{ folderStats.enabled }}</p>
                </div>
                <div class="app-stat">
                  <p class="app-stat-label">待处理事件</p>
                  <p class="app-stat-value text-gray-800 dark:text-gray-200">{{ folderStats.pending }}</p>
                </div>
                <div class="app-stat">
                  <p class="app-stat-label">失败事件</p>
                  <p class="app-stat-value text-gray-800 dark:text-gray-200">{{ folderStats.failed }}</p>
                </div>
              </div>

              <div v-if="!folders.length" class="app-empty space-y-3">
                <UIcon name="i-lucide-folder-search" class="mx-auto h-8 w-8 text-gray-300 dark:text-gray-600" />
                <p class="text-sm font-medium text-gray-700 dark:text-gray-200">还没有监控目录</p>
                <p class="app-caption">可直接监控整个媒体库，或只监控其中的子目录。</p>
                <UButton label="新增监控目录" icon="i-lucide-plus" color="primary" variant="soft" @click="openFolderModal()" />
              </div>

              <div v-else class="space-y-3">
                <article v-for="folder in folders" :key="folder.id" class="app-card-muted p-4 space-y-3">
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <div class="min-w-0 space-y-2">
                      <div class="flex flex-wrap items-center gap-2">
                        <p class="text-sm font-semibold text-gray-900 dark:text-gray-100">{{ folder.rootName || folder.rootId }}{{ folder.path ? ` / ${folder.path}` : ' / 根目录' }}</p>
                        <span class="app-pill" :class="folder.enabled ? 'app-pill-success' : 'app-pill-neutral'">{{ folder.enabled ? '已启用' : '已停用' }}</span>
                        <span class="app-pill app-pill-neutral">{{ folder.mode === 'both' ? '新文件 + 回填' : folder.mode === 'backfill' ? '仅回填' : '仅新文件' }}</span>
                        <span class="app-pill app-pill-neutral">{{ folder.recursive ? '递归' : '单层' }}</span>
                      </div>
                      <p class="app-meta">
                        扩展名 {{ folder.rules.extensions.join(', ') }} · 稳定 {{ folder.rules.stableSeconds }}s · 目标 {{ folder.outputPolicy.targetLanguage || automationConfig.targetLanguage }}
                      </p>
                      <div class="flex flex-wrap gap-2">
                        <span class="app-pill app-pill-primary">待处理 {{ folder.pendingEvents || 0 }}</span>
                        <span class="app-pill" :class="folder.failedEvents ? 'app-pill-error' : 'app-pill-neutral'">失败 {{ folder.failedEvents || 0 }}</span>
                        <span v-if="folder.rules.skipExistingSubtitles" class="app-pill app-pill-neutral">跳过已有字幕</span>
                        <span v-if="folder.rules.skipExistingOutput" class="app-pill app-pill-neutral">跳过已有输出</span>
                      </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-1">
                      <UButton label="回填" icon="i-lucide-history" size="xs" color="warning" variant="soft" @click="openBackfillModal(folder)" />
                      <span class="mx-1 h-4 w-px bg-gray-200 dark:bg-gray-700" aria-hidden="true" />
                      <UButton icon="i-lucide-pencil" size="xs" color="neutral" variant="ghost" aria-label="编辑监控目录" title="编辑监控目录" @click="openFolderModal(folder)" />
                      <UButton icon="i-lucide-trash-2" size="xs" color="error" variant="ghost" aria-label="删除监控目录" title="删除监控目录" @click="removeFolder(folder)" />
                    </div>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </section>

        <section v-show="activeTab === 'events'" class="space-y-4" aria-label="监控事件">
          <div class="app-section">
            <div class="app-section-head">
              <div>
                <p class="app-section-title">最近事件</p>
              </div>
              <USelect v-model="eventStatus" :items="eventStatusOptions" class="w-36" aria-label="事件状态筛选" />
            </div>

            <div class="app-section-body">
              <div v-if="eventsPending && !events.length" class="app-empty text-sm text-gray-500 dark:text-gray-400">
                <UIcon name="i-lucide-loader-2" class="mx-auto h-5 w-5 animate-spin text-primary-500" />
                <p class="mt-2">正在加载事件...</p>
              </div>
              <div v-else-if="eventsError" class="app-info-banner app-info-error flex-col items-stretch gap-2" role="alert">
                <div>
                  <p class="font-medium">事件加载失败</p>
                  <p class="mt-0.5 break-all opacity-80">{{ loadErrorMessage(eventsError, '无法加载监控事件') }}</p>
                </div>
                <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="eventsPending" @click="refreshEvents()" />
              </div>
              <div v-else-if="!filteredEvents.length" class="app-empty text-sm text-gray-500 dark:text-gray-400">
                {{ events.length ? '当前筛选下暂无事件' : '暂无监控事件' }}
              </div>
              <div v-else class="space-y-2">
                <article v-for="item in filteredEvents" :key="item.id" class="app-card-muted p-3 sm:p-4">
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <div class="min-w-0 space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="app-pill" :class="eventPillClass(item.status)">{{ statusLabel(item.status) }}</span>
                        <p class="break-all text-sm font-medium text-gray-900 dark:text-gray-100">{{ item.path }}</p>
                      </div>
                      <p class="app-meta">{{ item.folderName }} · {{ formatDate(item.createdAt) }} · {{ formatSize(item.size) }}</p>
                      <p v-if="item.error" class="break-all text-xs text-[var(--ui-error)]">{{ item.error }}</p>
                    </div>
                    <div class="flex flex-wrap items-center gap-1">
                      <UButton v-if="item.taskId" label="任务" icon="i-lucide-external-link" size="xs" color="primary" variant="ghost" :to="`/task/${item.taskId}`" />
                      <UButton v-if="['failed', 'done', 'skipped'].includes(item.status)" label="重试" icon="i-lucide-refresh-cw" size="xs" color="warning" variant="soft" @click="retryEvent(item)" />
                    </div>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </section>

        <section v-show="activeTab === 'notifications'" class="space-y-4" aria-label="通知渠道">
          <div class="app-section">
            <div class="app-section-head">
              <div>
                <p class="app-section-title">通知渠道</p>
                <p class="app-caption">任务完成、失败、取消、低置信度和监控异常可分别通知。</p>
              </div>
              <UButton label="新增渠道" icon="i-lucide-bell-plus" color="primary" variant="soft" @click="openChannelModal()" />
            </div>

            <div class="app-section-body">
              <div v-if="channelsPending && !channels.length" class="app-empty text-sm text-gray-500 dark:text-gray-400">
                <UIcon name="i-lucide-loader-2" class="mx-auto h-5 w-5 animate-spin text-primary-500" />
                <p class="mt-2">正在加载通知渠道...</p>
              </div>
              <div v-else-if="channelsError" class="app-info-banner app-info-error flex-col items-stretch gap-2" role="alert">
                <div>
                  <p class="font-medium">通知渠道加载失败</p>
                  <p class="mt-0.5 break-all opacity-80">{{ loadErrorMessage(channelsError, '无法加载通知渠道') }}</p>
                </div>
                <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="channelsPending" @click="refreshChannels()" />
              </div>
              <div v-else-if="!channels.length" class="app-empty text-sm text-gray-500 dark:text-gray-400">
                尚未配置通知渠道
              </div>
              <div v-else class="grid gap-3 xl:grid-cols-2">
                <article v-for="channel in channels" :key="channel.id" class="app-card-muted p-4 space-y-3">
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div class="flex flex-wrap items-center gap-2">
                        <p class="text-sm font-semibold text-gray-900 dark:text-gray-100">{{ channel.name }}</p>
                        <span class="app-pill app-pill-primary">{{ channelTypeLabel(channel.type) }}</span>
                        <span class="app-pill" :class="channel.enabled ? 'app-pill-success' : 'app-pill-neutral'">{{ channel.enabled ? '启用' : '停用' }}</span>
                      </div>
                      <p class="mt-1 app-meta">{{ channelEventText(channel) }}</p>
                    </div>
                    <div class="flex items-center gap-1">
                      <UButton label="测试" icon="i-lucide-send" size="xs" color="primary" variant="soft" :loading="testingChannelId === channel.id" @click="testChannel(channel)" />
                      <span class="mx-1 h-4 w-px bg-gray-200 dark:bg-gray-700" aria-hidden="true" />
                      <UButton icon="i-lucide-pencil" size="xs" color="neutral" variant="ghost" aria-label="编辑通知渠道" title="编辑通知渠道" @click="openChannelModal(channel)" />
                      <UButton icon="i-lucide-trash-2" size="xs" color="error" variant="ghost" aria-label="删除通知渠道" title="删除通知渠道" @click="removeChannel(channel)" />
                    </div>
                  </div>
                  <p v-if="channel.config.events?.length" class="app-caption">事件：{{ channel.config.events.map(eventLabel).join('、') }}</p>
                </article>
              </div>
            </div>
          </div>

          <div class="app-section">
            <div class="app-section-head">
              <div>
                <p class="app-section-title">最近投递</p>
              </div>
            </div>
            <div class="app-section-body">
              <div v-if="deliveriesPending && !deliveries.length" class="app-empty text-sm text-gray-500 dark:text-gray-400">
                <UIcon name="i-lucide-loader-2" class="mx-auto h-5 w-5 animate-spin text-primary-500" />
                <p class="mt-2">正在加载投递记录...</p>
              </div>
              <div v-else-if="deliveriesError" class="app-info-banner app-info-error flex-col items-stretch gap-2" role="alert">
                <div>
                  <p class="font-medium">投递记录加载失败</p>
                  <p class="mt-0.5 break-all opacity-80">{{ loadErrorMessage(deliveriesError, '无法加载投递记录') }}</p>
                </div>
                <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="deliveriesPending" @click="refreshDeliveries()" />
              </div>
              <div v-else-if="!deliveries.length" class="app-caption">暂无投递记录</div>
              <div v-else class="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                <div v-for="delivery in deliveries" :key="delivery.id" class="app-card-muted px-3 py-2">
                  <div class="flex flex-wrap items-center gap-2 text-xs">
                    <AppStatusBadge :status="delivery.status" />
                    <span class="font-medium text-gray-700 dark:text-gray-200">{{ delivery.title }}</span>
                    <span class="app-meta">{{ delivery.channelName }}</span>
                    <span class="app-meta ml-auto">{{ formatDate(delivery.createdAt) }}</span>
                  </div>
                  <p v-if="delivery.lastError" class="mt-1 break-all text-xs text-[var(--ui-error)]">{{ delivery.lastError }}</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section v-show="activeTab === 'integrations'" class="space-y-4" aria-label="外部集成">
          <div class="app-section">
            <div class="app-section-head">
              <div>
                <p class="app-section-title">下载器 / 媒体服务器 Webhook</p>
                <p class="app-caption">Sonarr、Radarr、Jellyfin、Plex、Emby、Bazarr 事件自动创建任务。</p>
              </div>
              <UButton label="保存集成设置" icon="i-lucide-save" color="primary" :loading="savingIntegration" @click="saveIntegrationConfig" />
            </div>
            <div class="app-section-body space-y-4">
              <UFormField label="Webhook Token">
                <div class="flex gap-2">
                  <UInput v-model="integrationConfig.token" type="password" placeholder="至少 16 位随机字符串" class="flex-1" />
                  <UButton label="生成" icon="i-lucide-dices" color="neutral" variant="soft" @click="generateIntegrationToken" />
                </div>
              </UFormField>
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField label="回调路径前缀（可选）">
                  <UInput v-model="integrationConfig.pathFrom" placeholder="/downloads 或 C:\Media" class="w-full" />
                </UFormField>
                <UFormField label="映射到 SubX 容器路径">
                  <UInput v-model="integrationConfig.pathTo" placeholder="/media" class="w-full" />
                </UFormField>
              </div>

              <details class="rounded-xl border border-gray-100 dark:border-gray-800 px-3 py-2">
                <summary class="cursor-pointer app-caption font-medium">Token 与路径映射说明</summary>
                <div class="mt-2 space-y-1.5 app-caption">
                  <p>留空不会清空已有 Token；修改后需要同步更新下载器里的 Webhook URL。保存后请立即复制 URL，刷新页面后 Token 会重新隐藏。</p>
                  <p>例如下载器回调 <code class="rounded bg-gray-100 px-1 py-0.5 font-mono text-xs text-gray-700 dark:bg-gray-800 dark:text-gray-200">/downloads/Movies/A.mkv</code>，映射为 <code class="rounded bg-gray-100 px-1 py-0.5 font-mono text-xs text-gray-700 dark:bg-gray-800 dark:text-gray-200">/media/Movies/A.mkv</code>。留空则直接按媒体库路径解析。</p>
                </div>
              </details>

              <div class="space-y-2">
                <p class="app-meta font-medium">Webhook URL</p>
                <div v-for="source in integrationSources" :key="source.value" class="app-card-muted flex flex-wrap items-center gap-2 p-3">
                  <span class="app-pill app-pill-primary">{{ source.label }}</span>
                  <code class="min-w-0 flex-1 break-all text-xs text-gray-600 dark:text-gray-300">{{ webhookUrl(source.value) }}</code>
                  <UButton icon="i-lucide-copy" size="xs" color="neutral" variant="ghost" :aria-label="`复制 ${source.label} Webhook`" @click="copyWebhook(source.value)" />
                </div>
              </div>
            </div>
          </div>

          <div class="app-section">
            <div class="app-section-head">
              <div>
                <p class="app-section-title">最近集成事件</p>
              </div>
              <UButton label="刷新" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="ghost" @click="refreshIntegrationEvents()" />
            </div>
            <div class="app-section-body">
              <div v-if="!integrationEvents.length" class="app-caption">暂无 Webhook 事件</div>
              <div v-else class="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                <div v-for="item in integrationEvents" :key="item.id" class="app-card-muted px-3 py-2">
                  <div class="flex flex-wrap items-center gap-2 text-xs">
                    <span class="app-pill app-pill-primary">{{ item.source }}</span>
                    <AppStatusBadge :status="item.status" />
                    <span class="break-all text-gray-700 dark:text-gray-200">{{ item.path }}</span>
                    <UButton v-if="item.taskId" label="任务" size="xs" color="primary" variant="ghost" :to="`/task/${item.taskId}`" />
                    <span class="app-meta ml-auto">{{ formatDate(item.createdAt) }}</span>
                  </div>
                  <p v-if="item.error" class="mt-1 break-all text-xs text-[var(--ui-error)]">{{ item.error }}</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section v-if="activeTab === 'api'" class="space-y-4" aria-label="API Token">
          <AutomationTokensPanel :base-url="baseUrl" />
        </section>
      </div>
    </div>

    <UModal v-model:open="folderModalOpen" :title="folderForm.id ? '编辑监控目录' : '新增监控目录'" description="按基础、过滤、输出分组配置。" :ui="{ content: 'sm:max-w-3xl xl:max-w-4xl' }">
      <template #body>
        <div class="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
          <div class="app-card-muted flex flex-wrap items-center gap-2 p-3">
            <p class="text-xs font-semibold text-gray-700 dark:text-gray-200">快速模板</p>
            <div class="flex flex-wrap gap-1.5">
              <UButton v-for="template in automationTemplates" :key="template.id" :label="template.name" size="xs" color="primary" variant="soft" :title="template.description" @click="applyAutomationTemplate(template)" />
            </div>
          </div>

          <details class="app-card-muted overflow-hidden" open>
            <summary class="flex cursor-pointer list-none items-start justify-between gap-3 border-b border-gray-100 px-3 py-2.5 dark:border-gray-800 [&::-webkit-details-marker]:hidden">
              <div class="min-w-0">
                <p class="app-section-title">基础</p>
              </div>
              <UIcon name="i-lucide-chevron-down" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden="true" />
            </summary>
            <div class="space-y-3 p-3">
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField label="媒体库">
                  <USelect v-model="folderForm.rootId" :items="rootOptions" class="w-full" />
                </UFormField>
                <UFormField label="相对路径">
                  <UInput v-model="folderForm.path" placeholder="留空表示媒体库根目录，如 Movies" class="w-full" />
                </UFormField>
              </div>
              <div class="grid gap-3 sm:grid-cols-3">
                <UFormField label="触发模式">
                  <USelect v-model="folderForm.mode" :items="modeOptions" class="w-full" />
                </UFormField>
                <div class="app-field-row self-end">
                  <span class="text-sm">启用</span>
                  <USwitch v-model="folderForm.enabled" aria-label="启用监控目录" />
                </div>
                <div class="app-field-row self-end">
                  <span class="text-sm">递归子目录</span>
                  <USwitch v-model="folderForm.recursive" aria-label="递归子目录" />
                </div>
              </div>
            </div>
          </details>

          <details class="app-card-muted overflow-hidden" open>
            <summary class="flex cursor-pointer list-none items-start justify-between gap-3 border-b border-gray-100 px-3 py-2.5 dark:border-gray-800 [&::-webkit-details-marker]:hidden">
              <div class="min-w-0">
                <p class="app-section-title">过滤</p>
              </div>
              <UIcon name="i-lucide-chevron-down" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden="true" />
            </summary>
            <div class="space-y-3 p-3">
              <UFormField label="视频扩展名（逗号分隔）">
                <UInput v-model="extensionsText" placeholder=".mkv,.mp4" class="w-full" />
              </UFormField>
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField>
                  <template #label>
                    <span class="inline-flex items-center gap-1.5">
                      包含正则（可选）
                      <UTooltip text="只处理路径匹配该正则的文件，留空表示不限制。多个关键词用 | 分隔，例如 S01|S02。">
                        <UIcon name="i-lucide-circle-help" class="h-3.5 w-3.5 text-gray-400 dark:text-gray-500" role="img" tabindex="0" aria-label="包含正则说明" />
                      </UTooltip>
                    </span>
                  </template>
                  <UInput v-model="folderForm.rules.includeRegex" placeholder="例如：S01|S02 或 1080p|2160p" class="w-full" />
                </UFormField>
                <UFormField>
                  <template #label>
                    <span class="inline-flex items-center gap-1.5">
                      排除正则（可选）
                      <UTooltip text="匹配该正则的文件会被跳过，留空表示不排除。多个关键词用 | 分隔，例如 Sample|Trailer。">
                        <UIcon name="i-lucide-circle-help" class="h-3.5 w-3.5 text-gray-400 dark:text-gray-500" role="img" tabindex="0" aria-label="排除正则说明" />
                      </UTooltip>
                    </span>
                  </template>
                  <UInput v-model="folderForm.rules.excludeRegex" placeholder="例如：Sample|Trailer|花絮" class="w-full" />
                </UFormField>
                <UFormField label="最小体积 MB"><UInput v-model.number="folderForm.rules.minSizeMb" type="number" min="0" class="w-full" /></UFormField>
                <UFormField label="最大体积 MB（0 不限）"><UInput v-model.number="folderForm.rules.maxSizeMb" type="number" min="0" class="w-full" /></UFormField>
                <UFormField label="最短时长 秒（0 不限）"><UInput v-model.number="folderForm.rules.minDurationSec" type="number" min="0" class="w-full" /></UFormField>
                <UFormField label="文件稳定等待 秒"><UInput v-model.number="folderForm.rules.stableSeconds" type="number" min="0" class="w-full" /></UFormField>
              </div>
              <details class="rounded-lg border border-gray-100 p-3 dark:border-gray-800">
                <summary class="cursor-pointer app-caption font-medium">正则写法与示例</summary>
                <div class="mt-3 space-y-3">
                  <div class="flex items-start gap-2">
                    <UIcon name="i-lucide-regex" class="mt-0.5 h-4 w-4 shrink-0 text-primary-600 dark:text-primary-400" />
                    <p class="app-caption">
                      正则匹配的是相对媒体库的文件路径；多个关键词用 <code class="app-code">|</code> 分隔，默认区分大小写，留空表示不限制。点击下方示例可直接填入。
                    </p>
                  </div>
                  <div class="grid gap-3 sm:grid-cols-2">
                    <div class="space-y-1.5">
                      <p class="app-meta font-medium">包含示例</p>
                      <div class="flex flex-wrap gap-1.5">
                        <UButton v-for="snippet in includeRegexSnippets" :key="snippet.value" :label="snippet.label" size="xs" color="primary" variant="soft" :title="`填入：${snippet.value}`" @click="folderForm.rules.includeRegex = snippet.value" />
                      </div>
                    </div>
                    <div class="space-y-1.5">
                      <p class="app-meta font-medium">排除示例</p>
                      <div class="flex flex-wrap gap-1.5">
                        <UButton v-for="snippet in excludeRegexSnippets" :key="snippet.value" :label="snippet.label" size="xs" color="neutral" variant="soft" :title="`填入：${snippet.value}`" @click="folderForm.rules.excludeRegex = snippet.value" />
                      </div>
                    </div>
                  </div>
                  <p class="app-caption">
                    例：<code class="app-code">S01|S02</code> 只处理第 1、2 季；<code class="app-code">1080p|2160p</code> 只保留高清；<code class="app-code">Sample|Trailer</code> 跳过样本和预告。
                  </p>
                </div>
              </details>
              <div class="space-y-2">
                <p class="app-meta font-medium">时间范围（可选）</p>
                <div class="grid gap-3 sm:grid-cols-2">
                  <UFormField label="创建时间起"><UInput v-model="folderForm.rules.createdAfter" type="datetime-local" class="w-full" /></UFormField>
                  <UFormField label="创建时间止"><UInput v-model="folderForm.rules.createdBefore" type="datetime-local" class="w-full" /></UFormField>
                  <UFormField label="修改时间起"><UInput v-model="folderForm.rules.modifiedAfter" type="datetime-local" class="w-full" /></UFormField>
                  <UFormField label="修改时间止"><UInput v-model="folderForm.rules.modifiedBefore" type="datetime-local" class="w-full" /></UFormField>
                </div>
              </div>
              <div class="grid gap-2 sm:grid-cols-2">
                <div class="app-field-row">
                  <span class="text-sm">已有字幕时跳过</span>
                  <USwitch v-model="folderForm.rules.skipExistingSubtitles" aria-label="已有字幕时跳过" />
                </div>
                <div class="app-field-row">
                  <span class="text-sm">已有目标输出时跳过</span>
                  <USwitch v-model="folderForm.rules.skipExistingOutput" aria-label="已有目标输出时跳过" />
                </div>
              </div>
            </div>
          </details>

          <details class="app-card-muted overflow-hidden" open>
            <summary class="flex cursor-pointer list-none items-start justify-between gap-3 border-b border-gray-100 px-3 py-2.5 dark:border-gray-800 [&::-webkit-details-marker]:hidden">
              <div class="min-w-0">
                <p class="app-section-title">输出</p>
              </div>
              <UIcon name="i-lucide-chevron-down" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden="true" />
            </summary>
            <div class="space-y-3 p-3">
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField label="目标语言"><UInput v-model="folderForm.outputPolicy.targetLanguage" placeholder="zh-CN（留空使用全局）" class="w-full" /></UFormField>
                <UFormField label="模型（留空使用全局）"><UInput v-model="folderForm.outputPolicy.model" placeholder="gpt-4o-mini" class="w-full" /></UFormField>
                <UFormField label="输出模式"><USelect :model-value="folderForm.outputPolicy.outputMode" :items="outputModeOptions" class="w-full" @update:model-value="setPolicyOutputMode" /></UFormField>
                <UFormField label="字幕来源"><USelect v-model="folderForm.outputPolicy.sourceType" :items="sourceTypeOptions" class="w-full" /></UFormField>
                <UFormField label="字幕格式"><USelect v-model="folderForm.outputPolicy.subtitleFormat" :items="subtitleFormatOptions" class="w-full" /></UFormField>
                <UFormField label="字幕样式">
                  <USelect :model-value="folderForm.outputPolicy.subtitleStylePreset" :items="automationSubtitleStyleOptions" class="w-full" @update:model-value="setPolicySubtitleStylePreset" />
                </UFormField>
                <UFormField label="双语布局"><USelect v-model="folderForm.outputPolicy.bilingualLayout" :items="bilingualLayoutOptions" class="w-full" :disabled="folderForm.outputPolicy.outputMode !== 'bilingual'" /></UFormField>
                <UFormField label="翻译风格">
                  <USelect v-model="folderForm.outputPolicy.stylePreset" :items="styleOptions" class="w-full" />
                </UFormField>
              </div>
              <div class="space-y-2">
                <p class="app-meta font-medium">通知渠道（留空表示所有渠道）</p>
                <div class="flex flex-wrap gap-2" role="group" aria-label="通知渠道选择">
                  <UButton
                    v-for="channel in channels"
                    :key="channel.id"
                    :label="channel.name"
                    size="xs"
                    :color="folderForm.outputPolicy.notifyChannelIds.includes(channel.id) ? 'primary' : 'neutral'"
                    :variant="folderForm.outputPolicy.notifyChannelIds.includes(channel.id) ? 'solid' : 'soft'"
                    :aria-pressed="folderForm.outputPolicy.notifyChannelIds.includes(channel.id)"
                    @click="toggleChannelId(channel.id)"
                  />
                  <span v-if="!channels.length" class="text-xs text-gray-500 dark:text-gray-400">暂无可选渠道</span>
                </div>
              </div>
            </div>
          </details>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="folderModalOpen = false" />
          <UButton label="保存" color="primary" :loading="savingFolder" @click="saveFolder" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="backfillModalOpen" title="历史回填" description="只扫描当前监控目录，建议先设置时间范围。">
      <template #body>
        <div class="space-y-3">
          <p class="rounded-xl bg-gray-50 p-3 text-xs text-gray-600 dark:bg-gray-900 dark:text-gray-300">{{ backfillFolder?.rootName }} / {{ backfillFolder?.path || '根目录' }}</p>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="修改时间起"><UInput v-model="backfillForm.start" type="datetime-local" class="w-full" /></UFormField>
            <UFormField label="修改时间止"><UInput v-model="backfillForm.end" type="datetime-local" class="w-full" /></UFormField>
          </div>
          <UFormField label="最多加入队列"><UInput v-model.number="backfillForm.limit" type="number" min="1" max="5000" class="w-full" /></UFormField>
          <p class="app-caption">按全局自动并发逐步执行。</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="backfillModalOpen = false" />
          <UButton label="开始回填" color="warning" :loading="backfilling" @click="startBackfill" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="channelModalOpen" :title="channelForm.id ? '编辑通知渠道' : '新增通知渠道'" description="敏感字段加密保存，留空表示保持不变。" :ui="{ content: 'sm:max-w-5xl xl:max-w-6xl' }">
      <template #body>
        <div class="grid max-h-[72vh] gap-4 overflow-y-auto pr-1 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:overflow-hidden">
          <div class="min-w-0 space-y-3 lg:max-h-[62vh] lg:overflow-y-auto lg:pr-1">
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="类型">
              <USelect v-model="channelForm.type" :items="channelTypeOptions" class="w-full" />
            </UFormField>
            <UFormField label="名称"><UInput v-model="channelForm.name" placeholder="例如：家庭群 Telegram" class="w-full" /></UFormField>
          </div>
          <div class="flex items-center justify-between gap-3 rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/30 px-3 py-2.5">
            <span class="text-sm">启用此渠道</span>
            <USwitch v-model="channelForm.enabled" aria-label="启用通知渠道" />
          </div>

          <template v-if="channelForm.type === 'telegram'">
            <UFormField label="Bot Token"><UInput v-model="channelForm.config.botToken" type="password" :placeholder="secretPlaceholder" class="w-full" /></UFormField>
            <UFormField label="Chat ID"><UInput v-model="channelForm.config.chatId" placeholder="-1001234567890" class="w-full" /></UFormField>
            <UFormField label="代理地址（可选）">
              <div class="flex gap-2">
                <UInput v-model="channelForm.config.proxyUrl" placeholder="http://192.168.1.10:7890" class="min-w-0 flex-1" />
                <UButton label="测试代理" size="sm" color="neutral" variant="soft" :loading="testingChannelProxy" @click="testChannelProxy" />
              </div>
              <details class="mt-1 rounded-lg border border-gray-100 px-2.5 py-1.5 dark:border-gray-800">
                <summary class="cursor-pointer app-caption font-medium">代理填写说明</summary>
                <p class="app-caption mt-1.5">容器里不要写 127.0.0.1，它指向容器自己；填宿主机局域网 IP。留空时使用容器的 HTTPS_PROXY / HTTP_PROXY / ALL_PROXY。</p>
              </details>
            </UFormField>
          </template>
          <template v-else-if="channelForm.type === 'smtp'">
            <div class="grid gap-3 sm:grid-cols-[1fr_120px]">
              <UFormField label="SMTP Host"><UInput v-model="channelForm.config.host" placeholder="smtp.example.com" class="w-full" /></UFormField>
              <UFormField label="端口"><UInput v-model.number="channelForm.config.port" type="number" class="w-full" /></UFormField>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="用户名"><UInput v-model="channelForm.config.user" class="w-full" /></UFormField>
              <UFormField label="密码/授权码"><UInput v-model="channelForm.config.password" type="password" :placeholder="secretPlaceholder" class="w-full" /></UFormField>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="发件人"><UInput v-model="channelForm.config.from" placeholder="SubX <subx@example.com>" class="w-full" /></UFormField>
              <UFormField label="收件人（逗号分隔）"><UInput v-model="channelForm.config.to" class="w-full" /></UFormField>
            </div>
            <div class="flex items-center justify-between gap-3 rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/30 px-3 py-2.5">
              <span class="text-sm">SSL / SMTPS</span>
              <USwitch v-model="channelForm.config.secure" aria-label="启用 SSL" />
            </div>
          </template>
          <template v-else-if="channelForm.type === 'webhook'">
            <UFormField label="Webhook URL"><UInput v-model="channelForm.config.url" placeholder="https://example.com/hook" class="w-full" /></UFormField>
            <div class="grid gap-3 sm:grid-cols-[140px_1fr]">
              <UFormField label="方法"><USelect v-model="channelForm.config.method" :items="webhookMethodOptions" class="w-full" /></UFormField>
              <UFormField label="代理地址（可选）">
                <div class="flex gap-2">
                  <UInput v-model="channelForm.config.proxyUrl" class="min-w-0 flex-1" />
                  <UButton label="测试代理" size="sm" color="neutral" variant="soft" :loading="testingChannelProxy" @click="testChannelProxy" />
                </div>
              </UFormField>
            </div>
            <UFormField label="Headers JSON（可选）"><UTextarea v-model="channelForm.headersText" :rows="3" placeholder='{"Authorization":"Bearer ..."}' class="w-full" /></UFormField>
            <UFormField label="HMAC 密钥（可选）"><UInput v-model="channelForm.config.secret" type="password" :placeholder="secretPlaceholder" class="w-full" /></UFormField>
          </template>
          <template v-else-if="channelForm.type === 'discord'">
            <UFormField label="Discord Webhook URL"><UInput v-model="channelForm.config.url" type="password" :placeholder="secretPlaceholder" class="w-full" /></UFormField>
          </template>
          <template v-else-if="channelForm.type === 'matrix'">
            <UFormField label="Matrix Homeserver"><UInput v-model="channelForm.config.homeserverUrl" placeholder="https://matrix.example.com" class="w-full" /></UFormField>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Room ID"><UInput v-model="channelForm.config.roomId" placeholder="!room:example.com" class="w-full" /></UFormField>
              <UFormField label="Access Token"><UInput v-model="channelForm.config.accessToken" type="password" :placeholder="secretPlaceholder" class="w-full" /></UFormField>
            </div>
          </template>
          <template v-else-if="channelForm.type === 'wecom'">
            <UFormField label="企业微信 Webhook URL"><UInput v-model="channelForm.config.url" type="password" :placeholder="secretPlaceholder" class="w-full" /></UFormField>
          </template>
          <template v-else>
            <div class="grid gap-3 sm:grid-cols-[1fr_160px]">
              <UFormField label="ntfy 服务地址"><UInput v-model="channelForm.config.url" placeholder="https://ntfy.sh" class="w-full" /></UFormField>
              <UFormField label="Topic"><UInput v-model="channelForm.config.topic" placeholder="subx" class="w-full" /></UFormField>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="访问 Token（可选）"><UInput v-model="channelForm.config.token" type="password" :placeholder="secretPlaceholder" class="w-full" /></UFormField>
              <UFormField label="优先级 1-5"><UInput v-model.number="channelForm.config.priority" type="number" min="1" max="5" class="w-full" /></UFormField>
            </div>
            <UFormField label="代理地址（可选）">
              <div class="flex gap-2">
                <UInput v-model="channelForm.config.proxyUrl" class="min-w-0 flex-1" />
                <UButton label="测试代理" size="sm" color="neutral" variant="soft" :loading="testingChannelProxy" @click="testChannelProxy" />
              </div>
            </UFormField>
          </template>

          <UFormField label="通知事件">
            <USelectMenu
              v-model="channelForm.config.events"
              :items="notificationEventOptions"
              multiple
              value-key="value"
              class="w-full"
              aria-label="通知事件选择"
            >
              <template #default="{ modelValue }">
                <span class="truncate">{{ eventSelectionSummary(modelValue) }}</span>
              </template>
            </USelectMenu>
          </UFormField>
          </div>

          <div class="min-w-0 space-y-3 lg:max-h-[62vh] lg:overflow-y-auto lg:border-l lg:border-gray-100 lg:pl-4 dark:lg:border-gray-800">
          <details class="rounded-lg border border-gray-100 dark:border-gray-800">
            <summary class="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300">
              <span>消息模板（可选）</span>
              <span class="app-pill" :class="hasCustomNotificationTemplate ? 'app-pill-success' : 'app-pill-neutral'">
                {{ hasCustomNotificationTemplate ? '已设置自定义模板' : '未设置自定义模板' }}
              </span>
            </summary>
            <div class="space-y-4 border-t border-gray-100 p-3 dark:border-gray-800">
              <div class="rounded-lg border border-gray-100 p-2.5 dark:border-gray-800">
                <div class="mb-2 flex flex-wrap items-center justify-between gap-1">
                  <span class="text-xs font-medium text-gray-700 dark:text-gray-200">常用变量</span>
                  <span class="app-caption">点击插入到{{ notificationTemplateTargetLabel }}的光标处</span>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <UButton
                    v-for="key in NOTIFICATION_COMMON_TEMPLATE_VARIABLE_KEYS"
                    :key="key"
                    size="xs"
                    color="neutral"
                    variant="soft"
                    class="font-mono"
                    :title="`插入 ${notificationTemplateToken(key)}`"
                    @mousedown.prevent
                    @click="insertNotificationTemplateVariable(key)"
                  >
                    {{ notificationTemplateToken(key) }}
                  </UButton>
                </div>
              </div>

              <div class="space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <label for="notification-template-title" class="text-xs font-medium text-gray-700 dark:text-gray-200">标题</label>
                  <UButton label="清空模板" size="xs" color="neutral" variant="ghost" aria-label="清空标题模板" :disabled="!channelForm.config.titleTemplate" @click="clearNotificationTemplateField('title')" />
                </div>
                <UInput
                  id="notification-template-title"
                  v-model="channelForm.config.titleTemplate"
                  placeholder="留空使用默认标题"
                  class="w-full"
                  @focus="templateVariableTarget = 'title'"
                  @click="rememberNotificationTemplateCaret('title', $event)"
                  @keyup="rememberNotificationTemplateCaret('title', $event)"
                  @select="rememberNotificationTemplateCaret('title', $event)"
                  @blur="rememberNotificationTemplateCaret('title', $event)"
                />
              </div>
              <div class="space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <label for="notification-template-body" class="text-xs font-medium text-gray-700 dark:text-gray-200">正文</label>
                  <UButton label="清空模板" size="xs" color="neutral" variant="ghost" aria-label="清空正文模板" :disabled="!channelForm.config.bodyTemplate" @click="clearNotificationTemplateField('body')" />
                </div>
                <UTextarea
                  id="notification-template-body"
                  v-model="channelForm.config.bodyTemplate"
                  :rows="3"
                  placeholder="留空使用默认正文"
                  class="w-full"
                  @focus="templateVariableTarget = 'body'"
                  @click="rememberNotificationTemplateCaret('body', $event)"
                  @keyup="rememberNotificationTemplateCaret('body', $event)"
                  @select="rememberNotificationTemplateCaret('body', $event)"
                  @blur="rememberNotificationTemplateCaret('body', $event)"
                />
              </div>
              <div v-if="channelForm.type === 'webhook'" class="space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <label for="notification-template-webhook" class="text-xs font-medium text-gray-700 dark:text-gray-200">Webhook JSON</label>
                  <UButton label="清空模板" size="xs" color="neutral" variant="ghost" aria-label="清空 Webhook JSON 模板" :disabled="!channelForm.config.webhookPayloadTemplate" @click="clearNotificationTemplateField('webhook')" />
                </div>
                <UTextarea
                  id="notification-template-webhook"
                  v-model="channelForm.config.webhookPayloadTemplate"
                  :rows="4"
                  placeholder='{"event":"{{event}}","file":"{{task.fileName}}"}'
                  class="w-full font-mono text-xs"
                  @focus="templateVariableTarget = 'webhook'"
                  @click="rememberNotificationTemplateCaret('webhook', $event)"
                  @keyup="rememberNotificationTemplateCaret('webhook', $event)"
                  @select="rememberNotificationTemplateCaret('webhook', $event)"
                  @blur="rememberNotificationTemplateCaret('webhook', $event)"
                />
              </div>

              <div class="rounded-lg border border-gray-100 dark:border-gray-800">
                <div class="flex flex-wrap items-center gap-2 border-b border-gray-100 px-2.5 py-2 dark:border-gray-800">
                  <span class="text-xs font-medium text-gray-700 dark:text-gray-200">变量说明与快捷插入</span>
                  <USelect v-model="templateVariableTarget" :items="templateVariableTargetOptions" size="xs" class="w-28" aria-label="插入变量位置" />
                  <UInput v-model="templateVariableSearch" icon="i-lucide-search" size="xs" placeholder="筛选变量" class="ml-auto w-full sm:w-44" aria-label="筛选模板变量" />
                </div>
                <p class="border-b border-gray-100 px-2.5 py-1.5 text-[11px] text-gray-500 dark:border-gray-800 dark:text-gray-400">
                  搜索支持变量名、中文名称、含义与示例；文本模板缺失变量渲染为空，JSON 模板渲染为 null。
                </p>
                <div class="max-h-44 space-y-2 overflow-y-auto p-2">
                  <div v-for="group in notificationTemplateVariableGroups" :key="group.category" class="space-y-1">
                    <p class="px-1 text-[11px] font-semibold text-gray-500 dark:text-gray-400">{{ group.label }} · {{ group.variables.length }} 个变量</p>
                    <button
                      v-for="variable in group.variables"
                      :key="variable.key"
                      type="button"
                      class="flex w-full flex-col items-start gap-0.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-primary-50/70 dark:hover:bg-primary-950/20"
                      @click="insertNotificationTemplateVariable(variable.key)"
                    >
                      <span class="flex min-w-0 items-center gap-2">
                        <code class="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-primary-700 dark:bg-gray-800 dark:text-primary-300">{{ notificationTemplateToken(variable.key) }}</code>
                        <span class="min-w-0 truncate text-xs font-medium text-gray-700 dark:text-gray-200">{{ variable.label }}</span>
                      </span>
                      <span class="app-caption">{{ variable.description }}</span>
                      <span class="max-w-full truncate text-[11px] text-gray-500 dark:text-gray-400" :title="variable.example">示例：{{ variable.example }}</span>
                    </button>
                  </div>
                  <p v-if="!notificationTemplateVariableGroups.length" class="app-caption py-3 text-center">没有匹配的变量</p>
                </div>
              </div>

              <div class="space-y-3 rounded-lg border border-gray-100 p-3 dark:border-gray-800" aria-label="模板预览">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs font-medium text-gray-700 dark:text-gray-200">模板预览</span>
                  <USelect v-model="templatePreviewEvent" :items="templatePreviewEventOptions" size="xs" class="w-36" aria-label="预览示例事件" />
                  <span class="app-caption">使用示例事件实时渲染，仅用于预览，不影响保存。</span>
                </div>
                <div class="space-y-1">
                  <p class="app-caption">标题</p>
                  <p class="break-words rounded bg-gray-50 px-2 py-1.5 text-xs text-gray-800 dark:bg-gray-900 dark:text-gray-100">{{ templatePreview.title }}</p>
                </div>
                <div class="space-y-1">
                  <p class="app-caption">正文</p>
                  <pre class="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-gray-50 px-2 py-1.5 text-xs text-gray-800 dark:bg-gray-900 dark:text-gray-100">{{ templatePreview.body }}</pre>
                </div>
                <div v-if="channelForm.type === 'webhook'" class="space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <p class="app-caption">Webhook JSON</p>
                    <span v-if="templatePreviewWebhook.error" class="text-[11px] font-medium text-[var(--ui-error)]">JSON 无效：{{ templatePreviewWebhook.error }}</span>
                  </div>
                  <pre v-if="!templatePreviewWebhook.error" class="max-h-44 overflow-auto rounded bg-gray-50 px-2 py-1.5 text-xs text-gray-800 dark:bg-gray-900 dark:text-gray-100">{{ templatePreviewWebhook.text }}</pre>
                  <p v-else class="rounded bg-red-50 px-2 py-1.5 text-[11px] text-[var(--ui-error)] dark:bg-red-950/30">
                    模板无法解析为 JSON。保存不会受此影响，但实际发送失败时会回退为默认 payload。
                  </p>
                </div>
              </div>
            </div>
          </details>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="channelModalOpen = false" />
          <UButton label="保存渠道" color="primary" :loading="savingChannel" @click="saveChannel" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="confirmOpen" :title="confirmTitle">
      <template #body><p class="text-sm text-gray-600 dark:text-gray-300">{{ confirmMessage }}</p></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="confirmOpen = false" />
          <UButton label="确认" color="error" :loading="confirmRunning" @click="runConfirm" />
        </div>
      </template>
    </UModal>
  </AppContainer>
</template>

<script setup lang="ts">
import type { NotificationChannel, NotificationChannelType, NotificationEvent, WatchEvent, WatchFolder, WatchOutputPolicy, WatchRules } from '~~/types'
import { STYLE_PRESETS } from '~~/shared/stylePresets'
import { DEFAULT_NOTIFICATION_EVENT_KEYS, NOTIFICATION_EVENT_LABELS, NOTIFICATION_EVENT_KEYS, NOTIFICATION_TEMPLATE_VARIABLE_DEFINITIONS } from '~~/shared/notificationEvents'
import { NOTIFICATION_COMMON_TEMPLATE_VARIABLE_KEYS, NOTIFICATION_TEMPLATE_EXAMPLE_EVENTS, getNotificationTemplateExampleEvent, insertNotificationTemplateToken, renderNotificationJsonTemplate, renderNotificationTemplate } from '~~/shared/notificationTemplates'
import { createSubtitleStyle, getSubtitleStylePresetOptions, normalizeSubtitleStyle, normalizeSubtitleStylePreset } from '~~/shared/subtitleStyles'
import { AUTOMATION_TEMPLATES } from '~~/shared/automationTemplates'
import { formatDateTime } from '~~/shared/time'

useHead({ title: '自动化 - SubX' })

const toast = useToast()
const route = useRoute()
const router = useRouter()
const timeZone = useTimeZone()
const requestUrl = useRequestURL()
const baseUrl = computed(() => requestUrl.origin)
const tabs = [
  { value: 'folders', label: '监控目录', icon: 'i-lucide-folder-search' },
  { value: 'events', label: '事件记录', icon: 'i-lucide-list-video' },
  { value: 'notifications', label: '通知渠道', icon: 'i-lucide-bell' },
  { value: 'integrations', label: '外部集成', icon: 'i-lucide-cable' },
  { value: 'api', label: 'API Token', icon: 'i-lucide-key-round' }
]
function resolveTab(value: unknown) {
  const next = String(value || 'folders')
  return tabs.some(tab => tab.value === next) ? next : 'folders'
}
const activeTab = ref(resolveTab(route.query.tab))
watch(() => route.query.tab, (value) => {
  const next = resolveTab(value)
  if (next !== activeTab.value) activeTab.value = next
})
watch(activeTab, (value) => {
  if (String(route.query.tab || '') === value) return
  void router.replace({ query: { ...route.query, tab: value } })
})
onMounted(() => {
  if (String(route.query.tab || '') !== activeTab.value) {
    void router.replace({ query: { ...route.query, tab: activeTab.value } })
  }
})
const refreshing = ref(false)

const { data: configData, refresh: refreshConfig } = await useAppConfigData()
const config = computed<any>(() => configData.value || {})
const roots = computed(() => Array.isArray(config.value.mediaRoots) ? config.value.mediaRoots : [])
const rootOptions = computed(() => roots.value.map((root: any) => ({ label: root.name, value: root.id })))
const automationConfig = reactive({
  automationConcurrency: 1,
  notificationEnabled: true,
  notificationLowConfidenceThreshold: 0.6,
  targetLanguage: 'zh-CN'
})
const lowConfidencePercent = computed({
  get: () => Math.round(Number(automationConfig.notificationLowConfidenceThreshold || 0.6) * 100),
  set: (value: number) => { automationConfig.notificationLowConfidenceThreshold = Math.min(1, Math.max(0, Number(value) / 100)) }
})
const savingConfig = ref(false)
watch(configData, (value: any) => {
  if (!value) return
  automationConfig.automationConcurrency = Number(value.automationConcurrency || 1)
  automationConfig.notificationEnabled = value.notificationEnabled !== false
  automationConfig.notificationLowConfidenceThreshold = Number(value.notificationLowConfidenceThreshold ?? 0.6)
  automationConfig.targetLanguage = String(value.targetLanguage || 'zh-CN')
}, { immediate: true })

const { data: foldersData, error: foldersError, refresh: refreshFolders } = await useWatchFoldersData()
const folders = computed<WatchFolder[]>(() => foldersData.value?.folders || [])
const folderStats = computed(() => ({
  total: folders.value.length,
  enabled: folders.value.filter(folder => folder.enabled).length,
  pending: folders.value.reduce((total, folder) => total + Number(folder.pendingEvents || 0), 0),
  failed: folders.value.reduce((total, folder) => total + Number(folder.failedEvents || 0), 0)
}))
const { data: eventsData, pending: eventsPending, error: eventsError, refresh: refreshEvents } = await useFetch('/api/watch-events', { query: { limit: 150 }, immediate: activeTab.value === 'events' })
const events = computed<WatchEvent[]>(() => eventsData.value?.events || [])
const { data: channelsData, pending: channelsPending, error: channelsError, refresh: refreshChannels } = await useFetch('/api/notification-channels', { immediate: activeTab.value === 'notifications' })
const channels = computed<NotificationChannel[]>(() => channelsData.value?.channels || [])
const { data: deliveriesData, pending: deliveriesPending, error: deliveriesError, refresh: refreshDeliveries } = await useFetch('/api/notification-deliveries', { query: { limit: 100 }, immediate: activeTab.value === 'notifications' })
const deliveries = computed<any[]>(() => deliveriesData.value?.deliveries || [])
const { data: auditData, refresh: refreshAudit } = await useFetch('/api/api-token-audit', { query: { limit: 100 }, immediate: false })
const auditLogs = computed<any[]>(() => auditData.value?.logs || [])
const { data: integrationData, error: integrationError, refresh: refreshIntegrationEvents } = await useFetch('/api/integrations/events', { query: { limit: 100 }, immediate: activeTab.value === 'integrations' })
const integrationEvents = computed<any[]>(() => integrationData.value?.events || [])
const automationLoadError = computed(() => {
  const error = foldersError.value || eventsError.value || channelsError.value || deliveriesError.value || integrationError.value
  return error ? loadErrorMessage(error, '无法加载自动化数据') : ''
})

function loadErrorMessage(error: any, fallback = '加载失败') {
  return String(error?.data?.message || error?.message || fallback)
}

const loadedTabs = new Set<string>(['folders'])
if (activeTab.value === 'events') loadedTabs.add('events')
if (activeTab.value === 'notifications') loadedTabs.add('notifications')
if (activeTab.value === 'integrations') loadedTabs.add('integrations')
if (activeTab.value === 'api') loadedTabs.add('api')

async function ensureTabData(tab: string) {
  if (loadedTabs.has(tab)) return
  loadedTabs.add(tab)
  try {
    if (tab === 'events') await refreshEvents()
    else if (tab === 'notifications') await Promise.all([refreshChannels(), refreshDeliveries()])
    else if (tab === 'integrations') await refreshIntegrationEvents()
  } catch {
    loadedTabs.delete(tab)
  }
}

watch(activeTab, (value) => { void ensureTabData(value) }, { immediate: true })
const integrationSources = [
  { label: 'Sonarr', value: 'sonarr' },
  { label: 'Radarr', value: 'radarr' },
  { label: 'Jellyfin', value: 'jellyfin' },
  { label: 'Plex', value: 'plex' },
  { label: 'Emby', value: 'emby' },
  { label: 'Bazarr', value: 'bazarr' }
]
const integrationConfig = reactive({ token: '', pathFrom: '', pathTo: '' })
const savingIntegration = ref(false)
watch(configData, (value: any) => {
  if (!value) return
  const incomingToken = String(value.integrationWebhookToken || '')
  if (!integrationConfig.token || integrationConfig.token.includes('*') || !incomingToken.includes('*')) {
    integrationConfig.token = incomingToken
  }
  integrationConfig.pathFrom = String(value.integrationPathFrom || '')
  integrationConfig.pathTo = String(value.integrationPathTo || '')
}, { immediate: true })

const eventStatus = ref('all')
const eventStatusOptions = [
  { label: '全部状态', value: 'all' },
  { label: '待处理', value: 'pending' },
  { label: '已排队', value: 'queued' },
  { label: '完成', value: 'done' },
  { label: '失败', value: 'failed' },
  { label: '已跳过', value: 'skipped' }
]
const filteredEvents = computed(() => eventStatus.value === 'all' ? events.value : events.value.filter(item => item.status === eventStatus.value))

const automationTemplates = AUTOMATION_TEMPLATES
function applyAutomationTemplate(template: any) {
  folderForm.mode = template.mode || folderForm.mode
  folderForm.recursive = template.recursive !== false
  folderForm.rules = { ...defaultRules(), ...template.rules }
  folderForm.outputPolicy = { ...defaultPolicy(), ...folderForm.outputPolicy, ...(template.outputPolicy || {}) }
  folderForm.outputPolicy.subtitleStyle = normalizeSubtitleStyle(folderForm.outputPolicy.subtitleStyle || folderForm.outputPolicy.subtitleStylePreset, folderForm.outputPolicy.outputMode)
  folderForm.outputPolicy.subtitleStylePreset = folderForm.outputPolicy.subtitleStyle.presetId
  extensionsText.value = folderForm.rules.extensions.join(',')
  toast.add({ title: '已应用模板', description: template.name, color: 'success' })
}

const modeOptions = [
  { label: '仅新文件', value: 'new' },
  { label: '仅历史回填', value: 'backfill' },
  { label: '新文件 + 回填', value: 'both' }
]
const includeRegexSnippets = [
  { label: '指定季度 S01/S02', value: 'S01|S02' },
  { label: '第 1-3 季', value: 'S0[1-3]' },
  { label: '只要 1080p/2160p', value: '1080p|2160p' },
  { label: '只要中英字幕', value: 'CHS|ENG|中英' }
]
const excludeRegexSnippets = [
  { label: '跳过样本/预告', value: 'Sample|Trailer|Featurette|预告|花絮' },
  { label: '跳过低画质', value: '480p|720p' },
  { label: '跳过片头/片尾', value: 'NCOP|NCED|Opening|Ending' },
  { label: '跳过访谈/幕后', value: 'Interview|Behind|Making' }
]
const outputModeOptions = [
  { label: '仅译文', value: 'translated' },
  { label: '双语', value: 'bilingual' },
  { label: '仅原字幕', value: 'original' }
]
const sourceTypeOptions = [
  { label: '自动判断', value: 'auto' },
  { label: '内嵌字幕', value: 'embedded' },
  { label: '外挂字幕', value: 'external' },
  { label: '语音识别', value: 'asr' },
  { label: '图像字幕 OCR', value: 'ocr' }
]
const subtitleFormatOptions = [
  { label: 'SRT', value: 'srt' },
  { label: 'ASS', value: 'ass' },
  { label: 'VTT', value: 'vtt' },
  { label: 'TTML', value: 'ttml' },
  { label: 'SRT + ASS', value: 'both' }
]
const bilingualLayoutOptions = [
  { label: '译文在上', value: 'translated_first' },
  { label: '原文在上', value: 'original_first' }
]
const styleOptions = STYLE_PRESETS.map(preset => ({ label: preset.name, value: preset.id }))
const webhookMethodOptions = ['POST', 'PUT', 'PATCH'].map(value => ({ label: value, value }))
const channelTypeOptions = [
  { label: 'Telegram', value: 'telegram' },
  { label: '邮件 SMTP', value: 'smtp' },
  { label: 'Webhook', value: 'webhook' },
  { label: 'ntfy', value: 'ntfy' },
  { label: 'Discord', value: 'discord' },
  { label: 'Matrix', value: 'matrix' },
  { label: '企业微信', value: 'wecom' }
]
const notificationEvents = NOTIFICATION_EVENT_KEYS.filter(event => event !== 'test') as NotificationEvent[]
const notificationEventOptions = computed(() => notificationEvents.map(event => ({ label: eventLabel(event), value: event })))
const notificationTemplateCategoryLabels: Record<string, string> = {
  event: '事件与系统',
  task: '任务',
  batch: '批次',
  watch: '目录监控',
  glossary: '术语库'
}
type NotificationTemplateTarget = 'title' | 'body' | 'webhook'
const templateVariableTarget = ref<NotificationTemplateTarget>('body')
const templateVariableSearch = ref('')
const templatePreviewEvent = ref('task_done')
const templateCaret = reactive<Record<NotificationTemplateTarget, { start: number, end: number }>>({
  title: { start: 0, end: 0 },
  body: { start: 0, end: 0 },
  webhook: { start: 0, end: 0 }
})
const templateVariableTargetOptions = computed(() => [
  { label: '插入标题', value: 'title' },
  { label: '插入正文', value: 'body' },
  ...(channelForm.type === 'webhook' ? [{ label: '插入 Webhook JSON', value: 'webhook' }] : [])
])
const templatePreviewEventOptions = computed(() => NOTIFICATION_TEMPLATE_EXAMPLE_EVENTS.map(event => ({ label: event.label, value: event.key })))
const notificationTemplateTargetLabel = computed(() => ({
  title: '标题',
  body: '正文',
  webhook: 'Webhook JSON'
} as Record<NotificationTemplateTarget, string>)[templateVariableTarget.value])
const hasCustomNotificationTemplate = computed(() => Boolean(
  String(channelForm.config.titleTemplate || '').trim()
  || String(channelForm.config.bodyTemplate || '').trim()
  || (channelForm.type === 'webhook' && String(channelForm.config.webhookPayloadTemplate || '').trim())
))
const templatePreviewContext = computed(() => getNotificationTemplateExampleEvent(templatePreviewEvent.value).context)
const templatePreview = computed(() => {
  const context = templatePreviewContext.value
  return {
    title: renderNotificationTemplate(String(channelForm.config.titleTemplate || ''), context, String(context.title || '')),
    body: renderNotificationTemplate(String(channelForm.config.bodyTemplate || ''), context, String(context.body || ''))
  }
})
const templatePreviewWebhook = computed<{ text: string, error: string }>(() => {
  const context = templatePreviewContext.value
  const template = String(channelForm.config.webhookPayloadTemplate || '').trim()
  if (!template) {
    return {
      text: JSON.stringify({
        event: context.event,
        title: templatePreview.value.title,
        body: templatePreview.value.body,
        timestamp: context.timestamp,
        payload: context
      }, null, 2),
      error: ''
    }
  }
  try {
    return { text: JSON.stringify(renderNotificationJsonTemplate(template, context), null, 2), error: '' }
  } catch (error: any) {
    return { text: '', error: String(error?.message || error || 'JSON 解析失败') }
  }
})
const notificationTemplateVariableGroups = computed(() => {
  const keyword = templateVariableSearch.value.trim().toLowerCase()
  const groups = new Map<string, { category: string, label: string, variables: typeof NOTIFICATION_TEMPLATE_VARIABLE_DEFINITIONS }>()
  for (const variable of NOTIFICATION_TEMPLATE_VARIABLE_DEFINITIONS) {
    if (keyword && !`${variable.key} ${variable.label} ${variable.description} ${variable.example}`.toLowerCase().includes(keyword)) continue
    let group = groups.get(variable.category)
    if (!group) {
      group = {
        category: variable.category,
        label: notificationTemplateCategoryLabels[variable.category] || variable.category,
        variables: []
      }
      groups.set(variable.category, group)
    }
    group.variables.push(variable)
  }
  return Array.from(groups.values())
})
function notificationTemplateToken(key: string) {
  return `{{${key}}}`
}

function notificationTemplateFieldId(target: NotificationTemplateTarget) {
  if (target === 'title') return 'notification-template-title'
  if (target === 'webhook') return 'notification-template-webhook'
  return 'notification-template-body'
}

function notificationTemplateFieldValue(target: NotificationTemplateTarget) {
  if (target === 'title') return String(channelForm.config.titleTemplate || '')
  if (target === 'webhook') return String(channelForm.config.webhookPayloadTemplate || '')
  return String(channelForm.config.bodyTemplate || '')
}

function rememberNotificationTemplateCaret(target: NotificationTemplateTarget, event: Event) {
  const element = event.target as HTMLInputElement | HTMLTextAreaElement | null
  const start = element?.selectionStart
  const end = element?.selectionEnd
  if (start == null) return
  templateCaret[target] = { start, end: end ?? start }
}

function insertNotificationTemplateVariable(key: string) {
  const token = notificationTemplateToken(key)
  const target = templateVariableTarget.value
  const fieldId = notificationTemplateFieldId(target)
  const current = notificationTemplateFieldValue(target)
  const element = document.getElementById(fieldId) as HTMLInputElement | HTMLTextAreaElement | null
  const focused = element && document.activeElement === element
  const stored = templateCaret[target]
  const start = focused && element.selectionStart != null ? element.selectionStart : stored.start
  const end = focused && element.selectionEnd != null ? element.selectionEnd : stored.end
  const insertion = insertNotificationTemplateToken(current, token, start, end)
  if (target === 'title') channelForm.config.titleTemplate = insertion.text
  else if (target === 'webhook') channelForm.config.webhookPayloadTemplate = insertion.text
  else channelForm.config.bodyTemplate = insertion.text
  templateCaret[target] = { start: insertion.caret, end: insertion.caret }
  nextTick(() => {
    const nextElement = document.getElementById(fieldId) as HTMLInputElement | HTMLTextAreaElement | null
    nextElement?.focus()
    nextElement?.setSelectionRange(insertion.caret, insertion.caret)
  })
}

function clearNotificationTemplateField(target: NotificationTemplateTarget) {
  if (target === 'title') channelForm.config.titleTemplate = ''
  else if (target === 'webhook') channelForm.config.webhookPayloadTemplate = ''
  else channelForm.config.bodyTemplate = ''
  templateCaret[target] = { start: 0, end: 0 }
}

function resetNotificationTemplateCarets() {
  for (const target of ['title', 'body', 'webhook'] as NotificationTemplateTarget[]) {
    const length = notificationTemplateFieldValue(target).length
    templateCaret[target] = { start: length, end: length }
  }
}
function eventSelectionSummary(value: unknown) {
  const count = Array.isArray(value) ? value.length : 0
  if (!count) return '未选择'
  if (count === notificationEvents.length) return '全部事件'
  return `已选 ${count} 个事件`
}

const defaultRules = (): WatchRules => ({
  extensions: ['.mkv', '.mp4', '.avi', '.webm', '.ts', '.m2ts', '.mts', '.mov'],
  includeRegex: '',
  excludeRegex: '',
  minSizeMb: 0,
  maxSizeMb: 0,
  minDurationSec: 0,
  createdAfter: '',
  createdBefore: '',
  modifiedAfter: '',
  modifiedBefore: '',
  stableSeconds: 15,
  skipExistingSubtitles: true,
  skipExistingOutput: true
})
const defaultPolicy = (): WatchOutputPolicy => ({
  targetLanguage: '',
  outputMode: 'translated',
  stylePreset: 'default',
  subtitleFormat: 'srt',
  subtitleStylePreset: 'mono_clean',
  subtitleStyle: createSubtitleStyle('mono_clean', 'translated'),
  bilingualLayout: 'translated_first',
  sourceType: 'auto',
  model: '',
  notifyChannelIds: []
})

const folderModalOpen = ref(false)
const savingFolder = ref(false)
const extensionsText = ref(defaultRules().extensions.join(','))
const folderForm = reactive<any>({ id: null, rootId: '', path: '', enabled: true, recursive: true, mode: 'new', rules: defaultRules(), outputPolicy: defaultPolicy() })
const automationSubtitleStyleOptions = computed(() => getSubtitleStylePresetOptions(folderForm.outputPolicy.outputMode))

function setPolicyOutputMode(value: string) {
  folderForm.outputPolicy.outputMode = value
  const next = normalizeSubtitleStylePreset(folderForm.outputPolicy.subtitleStyle?.presetId || folderForm.outputPolicy.subtitleStylePreset, value)
  folderForm.outputPolicy.subtitleStyle = createSubtitleStyle(next, value)
  folderForm.outputPolicy.subtitleStylePreset = next
}

function setPolicySubtitleStylePreset(value: string) {
  folderForm.outputPolicy.subtitleStyle = createSubtitleStyle(value, folderForm.outputPolicy.outputMode)
  folderForm.outputPolicy.subtitleStylePreset = folderForm.outputPolicy.subtitleStyle.presetId
}
watch(rootOptions, (items) => {
  if (!folderForm.rootId && items.length) folderForm.rootId = items[0]!.value
}, { immediate: true })

function openFolderModal(folder?: WatchFolder) {
  if (folder) {
    folderForm.id = folder.id
    folderForm.rootId = folder.rootId
    folderForm.path = folder.path
    folderForm.enabled = folder.enabled
    folderForm.recursive = folder.recursive
    folderForm.mode = folder.mode
    folderForm.rules = { ...defaultRules(), ...folder.rules }
    folderForm.outputPolicy = { ...defaultPolicy(), ...folder.outputPolicy, notifyChannelIds: [...(folder.outputPolicy.notifyChannelIds || [])] }
    folderForm.outputPolicy.subtitleStyle = normalizeSubtitleStyle(folderForm.outputPolicy.subtitleStyle || folderForm.outputPolicy.subtitleStylePreset, folderForm.outputPolicy.outputMode)
    folderForm.outputPolicy.subtitleStylePreset = folderForm.outputPolicy.subtitleStyle.presetId
  } else {
    folderForm.id = null
    folderForm.rootId = rootOptions.value[0]?.value || ''
    folderForm.path = ''
    folderForm.enabled = true
    folderForm.recursive = true
    folderForm.mode = 'new'
    folderForm.rules = defaultRules()
    folderForm.outputPolicy = defaultPolicy()
  }
  extensionsText.value = folderForm.rules.extensions.join(',')
  folderModalOpen.value = true
}

async function saveFolder() {
  savingFolder.value = true
  try {
    const body = {
      rootId: folderForm.rootId,
      path: folderForm.path,
      enabled: folderForm.enabled,
      recursive: folderForm.recursive,
      mode: folderForm.mode,
      rules: { ...folderForm.rules, extensions: extensionsText.value.split(',').map((item: string) => item.trim()).filter(Boolean) },
      outputPolicy: folderForm.outputPolicy
    }
    if (folderForm.id) await $fetch(`/api/watch-folders/${folderForm.id}`, { method: 'PATCH', body })
    else await $fetch('/api/watch-folders', { method: 'POST', body })
    folderModalOpen.value = false
    await refreshFolders()
    toast.add({ title: '保存成功', description: '监控目录已保存', color: 'success' })
  } catch (e: any) {
    toast.add({ title: '保存失败', description: e?.data?.message || e?.message || '无法保存监控目录', color: 'error' })
  } finally {
    savingFolder.value = false
  }
}

function toggleChannelId(id: number) {
  const list = folderForm.outputPolicy.notifyChannelIds as number[]
  folderForm.outputPolicy.notifyChannelIds = list.includes(id) ? list.filter(item => item !== id) : [...list, id]
}

const backfillModalOpen = ref(false)
const backfilling = ref(false)
const backfillFolder = ref<WatchFolder | null>(null)
const backfillForm = reactive({ start: '', end: '', limit: 500 })
function openBackfillModal(folder: WatchFolder) {
  backfillFolder.value = folder
  backfillForm.start = ''
  backfillForm.end = ''
  backfillForm.limit = 500
  backfillModalOpen.value = true
}
async function startBackfill() {
  if (!backfillFolder.value) return
  backfilling.value = true
  try {
    const result = await $fetch(`/api/watch-folders/${backfillFolder.value.id}/backfill`, { method: 'POST', body: backfillForm })
    backfillModalOpen.value = false
    await Promise.all([refreshEvents(), refreshFolders(), refreshDeliveries()])
    toast.add({ title: '回填已开始', description: `扫描 ${result.scanned} 个视频，加入队列 ${result.queued} 个`, color: 'success' })
  } catch (e: any) {
    toast.add({ title: '回填失败', description: e?.data?.message || e?.message || '无法开始回填', color: 'error' })
  } finally {
    backfilling.value = false
  }
}

const confirmOpen = ref(false)
const confirmRunning = ref(false)
const confirmTitle = ref('确认操作')
const confirmMessage = ref('')
let confirmAction: (() => Promise<any>) | null = null
function requestConfirm(title: string, message: string, action: () => Promise<any>) {
  confirmTitle.value = title
  confirmMessage.value = message
  confirmAction = action
  confirmOpen.value = true
}
async function runConfirm() {
  if (!confirmAction) return
  confirmRunning.value = true
  try {
    await confirmAction()
    confirmOpen.value = false
    confirmAction = null
  } catch (e: any) {
    toast.add({ title: '操作失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    confirmRunning.value = false
  }
}
function removeFolder(folder: WatchFolder) {
  requestConfirm('删除监控目录', `将删除 ${folder.rootName || folder.rootId}${folder.path ? ` / ${folder.path}` : ''} 的监控配置和事件记录，不会删除媒体文件。`, async () => {
    await $fetch(`/api/watch-folders/${folder.id}`, { method: 'DELETE' })
    await Promise.all([refreshFolders(), refreshEvents()])
    toast.add({ title: '已删除', description: '监控目录已删除', color: 'success' })
  })
}

function eventColor(status: string) {
  if (status === 'done') return 'success'
  if (status === 'failed') return 'error'
  if (status === 'skipped') return 'neutral'
  if (status === 'pending' || status === 'queued' || status === 'processing') return 'warning'
  return 'neutral'
}
function eventPillClass(status: string) {
  const color = eventColor(status)
  if (color === 'success') return 'app-pill-success'
  if (color === 'error') return 'app-pill-error'
  if (color === 'warning') return 'app-pill-warning'
  return 'app-pill-neutral'
}
function statusLabel(status: string) {
  return ({ pending: '待处理', queued: '已排队', processing: '处理中', done: '完成', failed: '失败', skipped: '已跳过', ignored: '已忽略' } as Record<string, string>)[status] || status
}
async function retryEvent(item: WatchEvent) {
  try {
    await $fetch(`/api/watch-events/${item.id}/retry`, { method: 'POST' })
    await Promise.all([refreshEvents(), refreshFolders()])
    toast.add({ title: '已重试', description: '事件已重新加入队列', color: 'success' })
  } catch (e: any) {
    toast.add({ title: '重试失败', description: e?.data?.message || e?.message || '无法重试事件', color: 'error' })
  }
}

const channelModalOpen = ref(false)
const savingChannel = ref(false)
const testingChannelId = ref(0)
const testingChannelProxy = ref(false)
const channelForm = reactive<any>({ id: null, type: 'telegram' as NotificationChannelType, name: '', enabled: true, config: { events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }, headersText: '' })
const secretPlaceholder = computed(() => channelForm.id ? '已设置，留空不修改' : '')
function defaultChannelConfig(type: NotificationChannelType) {
  if (type === 'telegram') return { botToken: '', chatId: '', proxyUrl: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
  if (type === 'smtp') return { host: '', port: 587, secure: false, user: '', password: '', from: '', to: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
  if (type === 'webhook') return { url: '', method: 'POST', headers: {}, secret: '', proxyUrl: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
  if (type === 'discord') return { url: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
  if (type === 'matrix') return { homeserverUrl: '', roomId: '', accessToken: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
  if (type === 'wecom') return { url: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
  return { url: 'https://ntfy.sh', topic: '', token: '', priority: 3, proxyUrl: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
}
function openChannelModal(channel?: NotificationChannel) {
  if (channel) {
    channelForm.id = channel.id
    channelForm.type = channel.type
    channelForm.name = channel.name
    channelForm.enabled = channel.enabled
    channelForm.config = { ...defaultChannelConfig(channel.type), ...channel.config, events: [...(channel.config.events || DEFAULT_NOTIFICATION_EVENT_KEYS)] }
    channelForm.headersText = channel.config.headers && typeof channel.config.headers === 'object'
      ? (Object.keys(channel.config.headers).length ? JSON.stringify(channel.config.headers, null, 2) : '')
      : ''
  } else {
    channelForm.id = null
    channelForm.type = 'telegram'
    channelForm.name = 'Telegram'
    channelForm.enabled = true
    channelForm.config = defaultChannelConfig('telegram')
    channelForm.headersText = ''
  }
  templateVariableSearch.value = ''
  resetNotificationTemplateCarets()
  channelModalOpen.value = true
}
watch(() => channelForm.type, (type, old) => {
  if (type !== 'webhook' && templateVariableTarget.value === 'webhook') templateVariableTarget.value = 'body'
  if (type !== old && !channelForm.id) {
    channelForm.name = channelTypeLabel(type)
    channelForm.config = defaultChannelConfig(type)
    channelForm.headersText = ''
    resetNotificationTemplateCarets()
  }
})
function channelTypeLabel(type: string) {
  return ({ telegram: 'Telegram', smtp: '邮件', webhook: 'Webhook', ntfy: 'ntfy', discord: 'Discord', matrix: 'Matrix', wecom: '企业微信' } as Record<string, string>)[type] || type
}
function eventLabel(event: string) {
  return NOTIFICATION_EVENT_LABELS[event] || event
}
function channelEventText(channel: NotificationChannel) {
  const list = Array.isArray(channel.config.events) ? channel.config.events : notificationEvents
  return list.map(eventLabel).join('、')
}
async function saveChannel() {
  savingChannel.value = true
  try {
    const config = { ...channelForm.config }
    if (channelForm.type === 'webhook') {
      config.headers = channelForm.headersText.trim() ? JSON.parse(channelForm.headersText) : {}
    }
    const body = { type: channelForm.type, name: channelForm.name, enabled: channelForm.enabled, config }
    if (channelForm.id) await $fetch(`/api/notification-channels/${channelForm.id}`, { method: 'PATCH', body })
    else await $fetch('/api/notification-channels', { method: 'POST', body })
    channelModalOpen.value = false
    await refreshChannels()
    toast.add({ title: '保存成功', description: '通知渠道已保存', color: 'success' })
  } catch (e: any) {
    toast.add({ title: '保存失败', description: e?.data?.message || e?.message || 'JSON 或配置不合法', color: 'error' })
  } finally {
    savingChannel.value = false
  }
}
async function testChannelProxy() {
  testingChannelProxy.value = true
  try {
    const result = await $fetch('/api/notification-proxy-test', {
      method: 'POST',
      body: { proxyUrl: String(channelForm.config.proxyUrl || '').trim() }
    }) as any
    const via = result.proxy ? `代理 ${result.proxy}` : '直连（未配置代理）'
    toast.add({
      title: result.ok ? '代理可用' : '代理已连通，但目标返回异常',
      description: `${via} · HTTP ${result.status} · ${result.latencyMs}ms`,
      color: result.ok ? 'success' : 'warning'
    })
  } catch (e: any) {
    toast.add({ title: '代理测试失败', description: e?.data?.message || e?.message || '无法连接代理', color: 'error' })
  } finally {
    testingChannelProxy.value = false
  }
}

async function testChannel(channel: NotificationChannel) {
  testingChannelId.value = channel.id
  try {
    const result = await $fetch(`/api/notification-channels/${channel.id}/test`, { method: 'POST' }) as any
    if (result.ok) toast.add({ title: '发送成功', description: '测试通知已发送', color: 'success' })
    else toast.add({ title: '发送失败', description: result.error || '请检查配置', color: 'error' })
    await refreshDeliveries()
  } catch (e: any) {
    toast.add({ title: '发送失败', description: e?.data?.message || e?.message || '无法发送测试通知', color: 'error' })
  } finally {
    testingChannelId.value = 0
  }
}
function removeChannel(channel: NotificationChannel) {
  requestConfirm('删除通知渠道', `确定删除「${channel.name}」？历史投递记录会保留。`, async () => {
    await $fetch(`/api/notification-channels/${channel.id}`, { method: 'DELETE' })
    await refreshChannels()
    toast.add({ title: '已删除', description: '通知渠道已删除', color: 'success' })
  })
}

function generateIntegrationToken() {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  integrationConfig.token = `subx_hook_${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`
}

function webhookUrl(source: string) {
  const token = integrationConfig.token && !integrationConfig.token.includes('*') ? integrationConfig.token : '<TOKEN>'
  return `${baseUrl.value}/api/integrations/${source}?token=${encodeURIComponent(token)}`
}

async function copyWebhook(source: string) {
  try {
    await navigator.clipboard.writeText(webhookUrl(source))
    toast.add({ title: '已复制', description: 'Webhook URL 已复制', color: 'success' })
  } catch {
    toast.add({ title: '复制失败', description: '请手动选择复制', color: 'error' })
  }
}

async function saveIntegrationConfig() {
  savingIntegration.value = true
  try {
    const body: Record<string, string> = {
      integrationPathFrom: integrationConfig.pathFrom,
      integrationPathTo: integrationConfig.pathTo
    }
    if (integrationConfig.token && !integrationConfig.token.includes('*')) {
      body.integrationWebhookToken = integrationConfig.token
    }
    await $fetch('/api/config', { method: 'PUT', body })
    await refreshConfig()
    toast.add({ title: '保存成功', description: '外部集成设置已保存', color: 'success' })
  } catch (e: any) {
    toast.add({ title: '保存失败', description: e?.data?.message || e?.message || '无法保存集成设置', color: 'error' })
  } finally {
    savingIntegration.value = false
  }
}

async function saveAutomationConfig() {
  savingConfig.value = true
  try {
    await $fetch('/api/config', {
      method: 'PUT',
      body: {
        automationConcurrency: automationConfig.automationConcurrency,
        notificationEnabled: automationConfig.notificationEnabled,
        notificationLowConfidenceThreshold: automationConfig.notificationLowConfidenceThreshold
      }
    })
    await refreshConfig()
    toast.add({ title: '保存成功', description: '全局自动化设置已保存', color: 'success' })
  } catch (e: any) {
    toast.add({ title: '保存失败', description: e?.data?.message || e?.message || '无法保存设置', color: 'error' })
  } finally {
    savingConfig.value = false
  }
}

async function refreshAll() {
  refreshing.value = true
  try {
    await Promise.all([refreshConfig(), refreshFolders(), refreshEvents(), refreshChannels(), refreshDeliveries(), refreshAudit(), refreshIntegrationEvents(), refreshNuxtData('automation:api-tokens')])
    for (const tab of tabs) loadedTabs.add(tab.value)
  } finally {
    refreshing.value = false
  }
}

function formatDate(value?: string | null) {
  return formatDateTime(value, timeZone)
}
function formatSize(bytes: number) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = Number(bytes)
  let index = 0
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index++ }
  return `${size.toFixed(index ? 1 : 0)} ${units[index]}`
}
</script>
