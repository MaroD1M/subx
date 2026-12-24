<template>
  <div class="app-page">
    <div class="app-page-stack">
      <div v-if="!configReady" class="app-card flex flex-col items-center justify-center gap-3 p-8 text-center" role="status">
        <UIcon :name="configLoadError ? 'i-lucide-circle-alert' : 'i-lucide-loader-2'" class="h-7 w-7" :class="configLoadError ? 'text-[var(--ui-error)]' : 'animate-spin text-primary-600'" />
        <div class="space-y-1">
          <p class="app-stat-text">{{ configLoadError ? '配置加载失败，已禁用保存' : '正在加载配置' }}</p>
          <p class="app-caption">{{ configLoadError ? `${configLoadError}；请重试，避免空配置覆盖现有设置。` : '加载完成后再编辑设置。' }}</p>
        </div>
        <UButton v-if="configLoadError" label="重试" icon="i-lucide-refresh-cw" size="sm" color="error" variant="soft" :loading="configReloading" @click="reloadConfig" />
      </div>
      <div v-else class="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-6">
        <aside class="hidden lg:block">
          <nav class="sticky top-3 space-y-4" aria-label="设置导航">
            <div class="space-y-2">
              <UInput
                v-model="settingsSearch"
                icon="i-lucide-search"
                size="sm"
                placeholder="搜索设置项"
                class="w-full"
                aria-label="搜索设置项"
              />
              <div v-if="settingsSearch.trim()" class="flex items-center justify-between gap-2 px-1 text-[12px] text-gray-500 dark:text-gray-400">
                <span>匹配 {{ filteredSettingsGroups.reduce((sum, group) => sum + group.tabs.length, 0) }} 项</span>
                <button type="button" class="rounded px-1.5 py-0.5 font-medium text-primary-700 hover:bg-primary-50 dark:text-primary-300 dark:hover:bg-primary-950/30" @click="clearSettingsSearch">清空</button>
              </div>
            </div>
            <div v-for="group in filteredSettingsGroups" :key="group.value" class="space-y-1">
              <p class="section-title px-2">{{ group.label }}</p>
              <UButton
                v-for="tab in group.tabs"
                :key="tab.value"
                :label="tab.label"
                :icon="tab.icon"
                size="sm"
                color="neutral"
                :variant="activeTab === tab.value ? 'soft' : 'ghost'"
                :class="['w-full justify-start', activeTab === tab.value ? 'text-primary-700 dark:text-primary-300' : 'text-gray-600 dark:text-gray-300']"
                :aria-current="activeTab === tab.value ? 'page' : undefined"
                @click="selectSettingsTab(tab.value)"
              />
            </div>
            <div v-if="!filteredSettingsGroups.length" class="rounded-xl border border-dashed border-gray-200 px-3 py-5 text-center dark:border-gray-800">
              <p class="text-xs font-medium text-gray-600 dark:text-gray-300">没有匹配的设置项</p>
              <p class="app-caption mt-1">试试“模型”“OCR”“备份”等关键词</p>
              <UButton label="清空搜索" size="xs" color="neutral" variant="soft" class="mt-3" @click="clearSettingsSearch" />
            </div>
          </nav>
        </aside>

        <div class="min-w-0 space-y-4 2xl:max-w-[1100px]">
          <div v-if="secretDecryptErrorLabels.length" class="app-info-warning flex items-start gap-3 p-3" role="alert">
            <UIcon name="i-lucide-key-round" class="h-5 w-5 shrink-0 text-[var(--ui-warning)]" />
            <div class="space-y-1">
              <p class="text-xs font-semibold">密钥无法解密</p>
              <p class="text-xs leading-5">SUBX_SECRET_KEY 或 .secret 已变化，请重新填写：{{ secretDecryptErrorLabels.join('、') }}</p>
            </div>
          </div>

          <div class="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-30 -mx-1 space-y-2 rounded-lg bg-[var(--bg-canvas)]/95 px-1 py-2 backdrop-blur lg:hidden">
            <UInput
              v-model="settingsSearch"
              icon="i-lucide-search"
              size="sm"
              placeholder="搜索设置项"
              class="w-full"
              aria-label="搜索设置项"
            />
            <USelect
              v-if="mobileTabItems.length"
              :model-value="mobileSelectValue"
              :items="mobileTabItems"
              class="w-full"
              placeholder="选择设置分区"
              aria-label="设置分区"
              @update:model-value="selectSettingsTab"
            />
            <div v-else class="flex items-center justify-between gap-2 rounded-lg border border-dashed border-gray-200 px-3 py-2 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
              <span>没有匹配的设置项</span>
              <UButton label="清空搜索" size="xs" color="neutral" variant="soft" @click="clearSettingsSearch" />
            </div>
          </div>
        <div v-if="activeTab === 'ai'" class="space-y-4">
          <SettingsAiSection
            :config="config"
            :provider-type-items="providerTypeItems"
            :model-items="modelItems"
            :use-manual-model-input="useManualModelInput"
            :fetching-models="fetchingModels"
            :model-error="modelError"
            :is-insecure="isInsecure"
            :provider-default-urls="providerDefaultUrls"
            @update:config="applyConfigPatch"
            @update:use-manual-model-input="useManualModelInput = $event"
            @fetch-models="tryFetchModels"
            @open-guide="isGuideOpen = true"
          />
        </div>

        <div v-if="activeTab === 'asr'" class="space-y-4">
          <SettingsSection title="语音识别">
            <template #actions>
              <UButton label="检测服务" size="xs" color="neutral" variant="soft" :loading="testingAsr" @click="testAsr" />
            </template>

            <div class="space-y-4">
              <div class="app-toolbar app-card-muted p-3">
                <span class="text-xs font-medium text-gray-600 dark:text-gray-300">快速预设</span>
                <div class="app-toolbar-row">
                  <UButton v-for="preset in asrPresets" :key="preset.id" :label="preset.label" size="xs" color="neutral" variant="soft" @click="applyAsrPreset(preset)" />
                </div>
              </div>
              <div class="app-field-row">
                <div class="space-y-0.5">
                  <p class="text-sm font-medium text-gray-700 dark:text-gray-300">启用语音识别</p>
                  <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">无文本字幕时允许使用 ASR；关闭后只处理已有字幕。</p>
                </div>
                <USwitch v-model="config.asrEnabled" aria-label="启用语音识别" />
              </div>

              <UFormField label="ASR 服务地址">
                <div class="flex gap-2">
                  <UInput v-model="config.asrBaseUrl" placeholder="http://127.0.0.1:8000" icon="i-lucide-server" class="w-full" />
                  <UButton label="使用内置" size="sm" color="neutral" variant="soft" @click="config.asrBaseUrl = 'http://127.0.0.1:8000'" />
                </div>
              </UFormField>

              <UFormField label="ASR API Key（可选）">
                <UInput v-model="config.asrApiKey" type="password" placeholder="内置服务通常留空" icon="i-lucide-key" class="w-full" />
              </UFormField>

              <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
                <UFormField label="识别引擎">
                  <USelect v-model="config.asrEngine" :items="asrEngineItems" class="w-full" />
                </UFormField>
                <UFormField label="音频预处理">
                  <USelect v-model="config.asrPreprocess" :items="asrPreprocessItems" class="w-full" />
                </UFormField>
              </div>

              <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
                <UFormField label="模型">
                  <USelect v-model="config.asrModel" :items="asrModelItems" class="w-full" />
                </UFormField>
                <UFormField label="源语言">
                  <USelect v-model="config.asrLanguage" :items="asrLanguageItems" class="w-full" />
                </UFormField>
                <UFormField label="运行设备">
                  <USelect v-model="config.asrDevice" :items="asrDeviceItems" class="w-full" />
                </UFormField>
                <UFormField label="计算精度">
                  <USelect v-model="config.asrComputeType" :items="asrComputeTypeItems" class="w-full" />
                </UFormField>
              </div>

              <details class="app-card-muted overflow-hidden">
                <summary class="flex cursor-pointer list-none items-center justify-between gap-3 p-3 [&::-webkit-details-marker]:hidden">
                  <div>
                    <p class="text-sm font-medium text-gray-700 dark:text-gray-300">长任务超时</p>
                    <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">作用于新任务；数值过大时卡住的任务会占用资源更久。</p>
                  </div>
                  <UIcon name="i-lucide-chevron-down" class="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                </summary>
                <div class="grid grid-cols-1 gap-3 p-3 pt-0 md:grid-cols-2">
                  <UFormField label="音频上传超时（分钟）">
                    <UInput v-model="asrUploadTimeoutMinutes" type="number" min="1" class="w-full" />
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">网络慢或文件很大时可调大。</p>
                  </UFormField>
                  <UFormField label="状态请求超时（秒）">
                    <UInput v-model="asrPollTimeoutSeconds" type="number" min="1" class="w-full" />
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">一般保持 30 秒即可。</p>
                  </UFormField>
                  <UFormField label="无进度超时（分钟）">
                    <UInput v-model="asrJobIdleTimeoutMinutes" type="number" min="1" class="w-full" />
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">排队等待不计入。</p>
                  </UFormField>
                  <UFormField label="总任务上限（小时）">
                    <UInput v-model="asrJobAbsoluteTimeoutHours" type="number" min="1" class="w-full" />
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">到时强制中止并取消远端任务。</p>
                  </UFormField>
                </div>
              </details>

              <details class="app-card-muted overflow-hidden">
                <summary class="flex cursor-pointer list-none items-center justify-between gap-3 p-3 [&::-webkit-details-marker]:hidden">
                  <div>
                    <p class="text-sm font-medium text-gray-700 dark:text-gray-300">分段与断点</p>
                    <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">暂停、失败或容器重启后可从已完成分段继续。</p>
                  </div>
                  <UIcon name="i-lucide-chevron-down" class="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                </summary>
                <div class="grid grid-cols-1 gap-3 p-3 pt-0 md:grid-cols-3">
                  <UFormField label="分段时长（分钟）">
                    <UInput v-model="asrChunkMinutes" type="number" min="1" class="w-full" />
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">越短暂停生效越快，但调用次数更多。</p>
                  </UFormField>
                  <UFormField label="分段重叠（秒）">
                    <UInput v-model.number="config.asrChunkOverlapSeconds" type="number" min="0" max="30" class="w-full" />
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">减少分段边界切断句子，合并时会去重。</p>
                  </UFormField>
                  <UFormField label="检查点保留（小时）">
                    <UInput v-model.number="config.asrResumeTtlHours" type="number" min="1" class="w-full" />
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">暂停或失败后保留已完成分段的时间。</p>
                  </UFormField>
                </div>
              </details>

              <div class="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div class="app-field-row">
                  <p class="text-xs font-medium text-gray-700 dark:text-gray-300">VAD（过滤静音）</p>
                  <USwitch v-model="config.asrVad" aria-label="启用 VAD" />
                </div>
                <div class="app-field-row">
                  <p class="text-xs font-medium text-gray-700 dark:text-gray-300">词级时间轴</p>
                  <USwitch v-model="config.asrWordTimestamps" aria-label="启用词级时间轴" />
                </div>
                <div class="app-field-row">
                  <p class="text-xs font-medium text-gray-700 dark:text-gray-300">保留音频</p>
                  <USwitch v-model="config.asrKeepAudio" aria-label="保留临时音频" />
                </div>
                <div class="app-field-row">
                  <p class="text-xs font-medium text-gray-700 dark:text-gray-300">说话人分离（实验）</p>
                  <USwitch v-model="config.asrDiarization" aria-label="启用说话人分离" />
                </div>
              </div>

              <div class="app-card-muted p-3 space-y-3">
                <div class="flex items-center justify-between gap-3">
                  <div>
                    <p class="text-sm font-medium text-gray-700 dark:text-gray-300">云 ASR 兜底</p>
                    <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">默认关闭；仅在本地失败时把音频上传到 OpenAI 兼容云服务。</p>
                  </div>
                  <USwitch v-model="config.asrCloudEnabled" aria-label="启用云 ASR 兜底" />
                </div>
                <details v-if="config.asrCloudEnabled" class="rounded-lg border border-gray-100 dark:border-gray-800">
                  <summary class="cursor-pointer list-none px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300 [&::-webkit-details-marker]:hidden">云连接参数</summary>
                  <div class="grid gap-3 p-3 pt-0 md:grid-cols-2">
                    <UFormField label="云 ASR 地址"><UInput v-model="config.asrCloudBaseUrl" placeholder="https://api.openai.com/v1" class="w-full" /></UFormField>
                    <UFormField label="云模型"><UInput v-model="config.asrCloudModel" placeholder="whisper-1" class="w-full" /></UFormField>
                    <UFormField label="云 API Key"><UInput v-model="config.asrCloudApiKey" type="password" placeholder="sk-..." class="w-full" /></UFormField>
                    <div class="flex items-end">
                      <div class="app-field-row w-full">
                        <span class="text-sm text-gray-600 dark:text-gray-300">本地失败时回退云端</span>
                        <USwitch v-model="config.asrCloudFallback" aria-label="本地失败时回退云端" />
                      </div>
                    </div>
                  </div>
                </details>
                <p v-if="config.asrCloudEnabled" class="app-info-warning p-2.5 text-xs leading-5">开启后音频会先上传到云服务；超过 24MB 会自动压缩为 32kbps mono MP3，仍超限则报错。</p>
              </div>

              <LazyAsrModelManager :selected-model="config.asrModel" :engine="config.asrEngine" @select="config.asrModel = $event" />

              <div class="app-card-muted p-3 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-sm font-medium text-gray-700 dark:text-gray-300">ASR 指标</p>
                  <UButton label="刷新" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="ghost" :loading="asrMetricsLoading" @click="loadAsrMetrics" />
                </div>
                <div v-if="asrMetricsLoading && !asrMetrics" class="app-empty text-sm text-gray-500 dark:text-gray-400">正在加载 ASR 指标...</div>
                <div v-else-if="asrMetricsError" class="app-info-banner app-info-error flex-wrap items-center justify-between gap-2 p-3 text-sm" role="alert">
                  <span class="min-w-0 break-all">{{ asrMetricsError }}</span>
                  <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="asrMetricsLoading" @click="loadAsrMetrics" />
                </div>
                <AppEmptyState
                  v-else-if="!asrMetrics || !asrMetrics.summary.runs"
                  icon="i-lucide-mic-off"
                  title="暂无 ASR 指标"
                  description="完成一次语音识别后会显示统计。"
                >
                  <template #actions>
                    <UButton label="刷新" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="soft" :loading="asrMetricsLoading" @click="loadAsrMetrics" />
                  </template>
                </AppEmptyState>
                <template v-else>
                  <div class="grid grid-cols-2 gap-2 md:grid-cols-5">
                    <div class="app-stat"><p class="text-xs text-gray-500">识别次数</p><p class="text-lg font-bold">{{ asrMetrics.summary.runs }}</p></div>
                    <div class="app-stat"><p class="text-xs text-gray-500">音频小时</p><p class="text-lg font-bold">{{ asrMetrics.summary.audioHours.toFixed(2) }}</p></div>
                    <div class="app-stat"><p class="text-xs text-gray-500">平均 RTF</p><p class="text-lg font-bold">{{ asrMetrics.summary.avgRtf.toFixed(2) }}</p></div>
                    <div class="app-stat"><p class="text-xs text-gray-500">平均置信度</p><p class="text-lg font-bold">{{ (asrMetrics.summary.avgConfidence * 100).toFixed(0) }}%</p></div>
                    <div class="app-stat"><p class="text-xs text-gray-500">低置信度</p><p class="text-lg font-bold">{{ asrMetrics.summary.lowConfidenceRuns }}</p></div>
                  </div>
                  <div v-if="asrMetrics.engines?.length" class="flex flex-wrap gap-2">
                    <UBadge v-for="engine in asrMetrics.engines" :key="engine.engine" color="neutral" variant="subtle">
                      {{ engine.engine }} · {{ engine.runs }} 次 · RTF {{ engine.avgRtf.toFixed(2) }}
                    </UBadge>
                  </div>
                </template>
              </div>
            </div>
          </SettingsSection>
        </div>

        <div v-if="activeTab === 'ocr'" class="space-y-4">
          <SettingsSection title="图像字幕 OCR" description="把 PGS / VobSub / DVD 图像字幕转换为文本。">
            <template #actions>
              <UButton label="检测服务" size="xs" color="neutral" variant="soft" :loading="testingOcr" @click="testOcr" />
            </template>

            <div class="space-y-4">
              <div class="app-field-row">
                <div class="space-y-0.5">
                  <p class="text-sm font-medium text-gray-700 dark:text-gray-300">启用图像字幕 OCR</p>
                  <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">没有文本字幕时优先 OCR，再回退 ASR。</p>
                </div>
                <USwitch v-model="config.ocrEnabled" aria-label="启用图像字幕 OCR" />
              </div>

              <div v-if="config.ocrEnabled" class="space-y-4">
                <UFormField label="OCR 服务地址">
                  <div class="flex gap-2">
                    <UInput v-model="config.ocrBaseUrl" placeholder="http://127.0.0.1:8001" class="w-full" />
                    <UButton label="使用内置" size="sm" color="neutral" variant="soft" @click="config.ocrBaseUrl = 'http://127.0.0.1:8001'" />
                  </div>
                </UFormField>

                <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <UFormField label="OCR 语言">
                    <USelect v-model="config.ocrLanguage" :items="ocrLanguageItems" class="w-full" />
                  </UFormField>
                  <UFormField label="OCR 引擎">
                    <USelect v-model="config.ocrEngine" :items="ocrEngineItems" class="w-full" />
                  </UFormField>
                </div>

                <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <UFormField label="OCR API Key（可选）">
                    <UInput v-model="config.ocrApiKey" type="password" placeholder="与 OCR_API_KEY 一致" class="w-full" />
                  </UFormField>
                  <UFormField label="低置信度提示阈值">
                    <div class="flex items-center gap-2">
                      <UInput
                        :model-value="config.ocrMinConfidence"
                        type="number"
                        min="0"
                        max="100"
                        class="w-full"
                        @update:model-value="config.ocrMinConfidence = Math.max(0, Math.min(100, Number($event) || 0))"
                      />
                      <span class="text-sm text-gray-500">%</span>
                    </div>
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">低于该值的结果会保留并进入核对，不再静默丢弃。</p>
                  </UFormField>
                </div>

                <div class="app-card-muted p-3 space-y-3">
                  <div>
                    <p class="text-sm font-medium text-gray-700 dark:text-gray-300">长视频与超时</p>
                    <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">超长视频会分段处理并保留断点；调大上限后请留意 <code>temp/ocr</code> 磁盘占用。</p>
                  </div>
                  <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                    <UFormField label="最大视频时长（小时）">
                      <UInputNumber v-model="ocrMaxHours" :min="0.1" :step="0.5" class="w-full" />
                    </UFormField>
                  </div>
                  <details class="rounded-lg border border-gray-100 dark:border-gray-800">
                    <summary class="cursor-pointer list-none px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300 [&::-webkit-details-marker]:hidden">高级参数</summary>
                    <div class="space-y-3 p-3 pt-0">
                      <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                        <UFormField label="分段时长（分钟）">
                          <UInputNumber v-model="ocrChunkMinutes" :min="5" :step="5" class="w-full" />
                        </UFormField>
                        <UFormField label="无进度超时（分钟）">
                          <UInputNumber v-model="ocrJobIdleTimeoutMinutes" :min="1" :step="1" class="w-full" />
                        </UFormField>
                        <UFormField label="总任务上限（小时）">
                          <UInputNumber v-model="ocrJobAbsoluteTimeoutHours" :min="1" :step="1" class="w-full" />
                        </UFormField>
                        <UFormField label="断点保留（小时）">
                          <UInputNumber v-model="config.ocrResumeTtlHours" :min="1" :step="1" class="w-full" />
                        </UFormField>
                      </div>
                      <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                        <UFormField label="PGS 识别超时（分钟）">
                          <UInputNumber v-model="ocrPgsripTimeoutMinutes" :min="5" :step="5" class="w-full" />
                        </UFormField>
                        <UFormField label="单段抽帧超时（分钟）">
                          <UInputNumber v-model="ocrFfmpegTimeoutMinutes" :min="1" :step="1" class="w-full" />
                        </UFormField>
                        <UFormField label="单段重试次数">
                          <UInputNumber v-model="config.ocrChunkRetries" :min="0" :max="5" :step="1" class="w-full" />
                        </UFormField>
                      </div>
                      <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">默认 4 小时上限、30 分钟一段；超过总任务上限会在 OCR 开始前报错。</p>
                    </div>
                  </details>
                </div>

                <details class="group app-card-muted p-3 text-xs leading-5 text-gray-600 dark:text-gray-300">
                  <summary class="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-gray-700 dark:text-gray-200 [&::-webkit-details-marker]:hidden">
                    识别方式与运行说明
                    <UIcon name="i-lucide-chevron-down" class="h-4 w-4 text-gray-400 transition-transform group-open:rotate-180 dark:text-gray-500" />
                  </summary>
                  <div class="mt-2 space-y-1.5">
                    <p><span class="font-medium text-gray-700 dark:text-gray-200">PGS / Blu-ray：</span>优先用 pgsrip 按字幕 cue 识别；结果为空或不完整时回退到图像 OCR。</p>
                    <p><span class="font-medium text-gray-700 dark:text-gray-200">VobSub / DVD：</span>按字幕区域裁剪、放大、二值化后识别，每段完成后清理帧文件。</p>
                    <p class="text-gray-500 dark:text-gray-400">OCR 无需独立模型；镜像已内置 Tesseract 语言包与 RapidOCR。</p>
                  </div>
                </details>
              </div>
            </div>
          </SettingsSection>
        </div>

        <div v-if="activeTab === 'defaults'" class="space-y-4">
          <SettingsDefaultSection
            :config="config"
            :language-options="LANGUAGE_OPTIONS"
            :output-mode-items="outputModeItems"
            :translation-mode-items="translationModeItems"
            :quality-threshold-percent="qualityThresholdPercent"
            @update:config="applyConfigPatch"
            @update:quality-threshold-percent="applyQualityThresholdPercent"
          />
        </div>

        <div v-if="activeTab === 'intelligence'" class="space-y-4">
          <LazySettingsIntelligenceSection :config="config" @update:config="applyConfigPatch" />
        </div>

        <div v-if="activeTab === 'styles'" class="space-y-4">
          <SettingsSection title="自定义翻译风格" description="在默认风格之外新增自己的语气、术语和表达要求。">
            <template #actions>
              <UButton label="新增风格" size="xs" color="primary" variant="soft" icon="i-lucide-plus" @click="addCustomStyle" />
            </template>

            <div v-if="config.customStylePresets?.length" class="space-y-3">
              <div v-for="(preset, index) in config.customStylePresets" :key="preset.id || index" class="app-card-muted p-3">
                <div class="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <UInput v-model="preset.name" placeholder="风格名称，例如：日式轻小说" />
                  <UInput v-model="preset.description" placeholder="适用场景说明" />
                </div>
                <UTextarea v-model="preset.prompt" :rows="4" autoresize :maxrows="10" placeholder="例如：请使用轻松、细腻、带一点吐槽感的表达；角色名保持与术语表一致。" class="mt-2 w-full" />
                <div class="mt-2 flex justify-end">
                  <UButton icon="i-lucide-trash-2" label="删除风格" color="error" variant="ghost" size="xs" @click="removeCustomStyle(Number(index))" />
                </div>
              </div>
            </div>
            <p v-else class="text-xs text-gray-500 dark:text-gray-400">暂无自定义风格，点击“新增风格”开始配置。</p>
          </SettingsSection>

          <SettingsSection title="内置风格" description="内置风格由系统提供，不可直接编辑；可参考其写法创建自定义风格。">
            <div class="grid gap-3 md:grid-cols-2">
              <div v-for="preset in builtinStylePresets" :key="preset.id" class="app-card-muted p-3">
                <div class="flex items-start gap-2">
                  <UIcon :name="preset.icon || 'i-lucide-wand-sparkles'" class="mt-0.5 h-4 w-4 shrink-0 text-primary-700" />
                  <div class="min-w-0">
                    <p class="text-xs font-semibold text-gray-800 dark:text-gray-200">{{ preset.name }}</p>
                    <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">{{ preset.description }}</p>
                  </div>
                </div>
              </div>
            </div>
          </SettingsSection>
        </div>

        <div v-if="activeTab === 'glossary'" class="space-y-4">
          <SettingsSection title="术语表" description="固定专有名词、角色名或台词的译法。">
            <template #actions>
              <UButton label="添加术语" size="xs" color="primary" variant="soft" icon="i-lucide-plus" @click="addGlossaryRow" />
            </template>

            <div v-if="glossaryRows.length" class="space-y-2">
              <div v-for="(row, index) in glossaryRows" :key="index" class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
                <UInput v-model="row.key" placeholder="原文/人名" />
                <UInput v-model="row.value" placeholder="译文" />
                <UButton icon="i-lucide-trash-2" color="error" variant="ghost" size="sm" aria-label="删除术语" @click="removeGlossaryRow(index)" />
              </div>
            </div>
            <p v-else class="text-xs text-gray-500 dark:text-gray-400">暂无术语，点击“添加术语”开始配置。</p>
          </SettingsSection>
        </div>

        <div v-if="activeTab === 'appearance'" class="space-y-4">
          <SettingsAppearanceSection />
        </div>

        <div v-if="activeTab === 'advanced'" class="space-y-4">
          <LazySettingsAdvancedSection :config="config" @update:config="applyConfigPatch" />
        </div>

        <div v-if="activeTab === 'storage'" class="space-y-4">
          <LazySettingsStoragePanel />
          <LazySettingsBackupPanel :config="config" @update:config="applyConfigPatch" />
        </div>

        <div v-if="activeTab === 'health'" class="space-y-4">
          <LazySettingsHealthPanel />
        </div>
        </div>
      </div>
    </div>

    <AppStickyBar v-if="activeTab !== 'appearance' || hasUnsavedChanges" class="shadow-lg ring-1 ring-primary-200/60 dark:ring-primary-900/40">
      <template #info>
        <p v-if="hasUnsavedChanges" class="app-pill app-pill-warning">有未保存的更改</p>
        <p v-else class="app-caption">保存后生效</p>
      </template>
      <template #actions>
        <UButton label="取消" color="neutral" variant="ghost" @click="handleClose" />
        <UButton label="保存修改" icon="i-lucide-save" size="md" color="primary" :loading="pending" :disabled="!hasUnsavedChanges || !configReady" :title="configReady ? undefined : configLoadError" @click="save" />
      </template>
    </AppStickyBar>

    <UModal v-model:open="closeConfirmOpen" title="放弃未保存的更改？" description="当前设置尚未保存，关闭后会丢失本次修改。" :ui="{ content: 'max-h-[90dvh] overflow-y-auto' }">
      <template #content>
        <div class="space-y-4 p-5">
          <div class="app-info-warning p-3 text-sm leading-6">
            你可以先保存修改，或确认放弃本次更改。
          </div>
          <div class="flex items-center justify-end gap-3">
            <UButton label="继续编辑" color="neutral" variant="ghost" @click="closeConfirmOpen = false" />
            <UButton label="放弃更改" color="warning" @click="confirmCloseWithoutSaving" />
          </div>
        </div>
      </template>
    </UModal>

    <AiProviderGuideDrawer v-model:open="isGuideOpen" @apply="applyProviderGuide" />
  </div>
</template>

<script setup lang="ts">
import { ASR_LANGUAGE_OPTIONS, LANGUAGE_OPTIONS, OCR_LANGUAGE_OPTIONS } from '~~/shared/languages'
import { OUTPUT_MODE_OPTIONS } from '~~/shared/taskLabels'
import { STYLE_PRESETS } from '~~/shared/stylePresets'
import { normalizeSubtitleStyle } from '~~/shared/subtitleStyles'
import { buildSettingsSnapshot, CROSS_PAGE_SETTINGS_KEYS } from '~~/shared/settingsSnapshot'
import { useSimpleMode } from '../composables/useSimpleMode'
import SettingsAiSection from './SettingsAiSection.vue'
import SettingsDefaultSection from './SettingsDefaultSection.vue'
import SettingsAppearanceSection from './SettingsAppearanceSection.vue'

const emit = defineEmits(['close', 'saved', 'dirty'])
const route = useRoute()
const router = useRouter()
const isGuideOpen = ref(false)
const { simpleMode } = useSimpleMode()
type SettingsTabValue = 'ai' | 'asr' | 'ocr' | 'defaults' | 'intelligence' | 'styles' | 'glossary' | 'appearance' | 'advanced' | 'storage' | 'health'
type SettingsGroupValue = 'connection' | 'translation' | 'intelligence' | 'system'

const SETTINGS_TABS: Array<{ label: string, icon: string, value: SettingsTabValue, group: SettingsGroupValue }> = [
  { label: 'AI 连接', icon: 'i-lucide-plug', value: 'ai', group: 'connection' },
  { label: '语音识别', icon: 'i-lucide-mic', value: 'asr', group: 'connection' },
  { label: '图像字幕 OCR', icon: 'i-lucide-scan-text', value: 'ocr', group: 'connection' },
  { label: '翻译默认', icon: 'i-lucide-sliders-horizontal', value: 'defaults', group: 'translation' },
  { label: '智能增强', icon: 'i-lucide-brain-circuit', value: 'intelligence', group: 'intelligence' },
  { label: '翻译风格', icon: 'i-lucide-wand-sparkles', value: 'styles', group: 'translation' },
  { label: '术语表', icon: 'i-lucide-book-a', value: 'glossary', group: 'translation' },
  { label: '外观', icon: 'i-lucide-palette', value: 'appearance', group: 'system' },
  { label: '高级设置', icon: 'i-lucide-settings-2', value: 'advanced', group: 'system' },
  { label: '存储与缓存', icon: 'i-lucide-hard-drive', value: 'storage', group: 'system' },
  { label: '系统体检', icon: 'i-lucide-stethoscope', value: 'health', group: 'system' }
]
const SETTINGS_GROUPS: Array<{ label: string, icon: string, value: SettingsGroupValue }> = [
  { label: '连接', icon: 'i-lucide-cable', value: 'connection' },
  { label: '翻译', icon: 'i-lucide-languages', value: 'translation' },
  { label: '增强', icon: 'i-lucide-brain-circuit', value: 'intelligence' },
  { label: '系统', icon: 'i-lucide-settings-2', value: 'system' }
]
const SIMPLE_MODE_HIDDEN_TABS = new Set<SettingsTabValue>(['advanced', 'storage', 'health'])
const requestedTab = String(route.query.tab || '')
const initialTab = SETTINGS_TABS.find(tab => tab.value === requestedTab)?.value ?? 'ai'
const activeTab = ref<SettingsTabValue>(initialTab)
const visibleTabs = computed(() => (
  simpleMode.value
    ? SETTINGS_TABS.filter(tab => !SIMPLE_MODE_HIDDEN_TABS.has(tab.value))
    : SETTINGS_TABS
))
const settingsGroups = computed(() => SETTINGS_GROUPS
  .map(group => ({ ...group, tabs: visibleTabs.value.filter(tab => tab.group === group.value) }))
  .filter(group => group.tabs.length > 0))
const settingsSearch = ref('')
const filteredSettingsGroups = computed(() => {
  const keyword = settingsSearch.value.trim().toLowerCase()
  if (!keyword) return settingsGroups.value
  return settingsGroups.value
    .map((group) => {
      const groupMatches = `${group.label} ${group.value}`.toLowerCase().includes(keyword)
      const tabs = groupMatches
        ? group.tabs
        : group.tabs.filter(tab => `${tab.label} ${tab.value} ${group.label}`.toLowerCase().includes(keyword))
      return { ...group, tabs }
    })
    .filter(group => group.tabs.length > 0)
})
const mobileTabItems = computed(() => filteredSettingsGroups.value.flatMap(group => group.tabs.map(tab => ({
  label: `${group.label} · ${tab.label}`,
  value: tab.value
}))))
const mobileSelectValue = computed<SettingsTabValue | undefined>(() => (
  mobileTabItems.value.some(item => item.value === activeTab.value) ? activeTab.value : undefined
))

function clearSettingsSearch() {
  settingsSearch.value = ''
}

function selectSettingsTab(value: string) {
  const tab = visibleTabs.value.find(item => item.value === value)
  if (!tab) return
  activeTab.value = tab.value
}

watch(activeTab, (value) => {
  if (!import.meta.client) return
  if (String(route.query.tab || '') === value) return
  void router.replace({ query: { ...route.query, tab: value } })
})

watch(visibleTabs, (tabs) => {
  const current = tabs.find(tab => tab.value === activeTab.value)
  if (!current) {
    activeTab.value = 'ai'
  }
}, { immediate: true })
const builtinStylePresets = STYLE_PRESETS
const { data, error: configError, refresh: refreshConfig } = await useAppConfigData()
const configReloading = ref(false)
const configInitialized = ref(false)
const configReady = computed(() => configInitialized.value && !configError.value)
const configLoadError = computed(() => {
  const error = configError.value as { data?: { message?: string }, message?: string } | null
  return error?.data?.message || error?.message || (data.value || configInitialized.value ? '' : '配置尚未加载')
})
function cloneConfig(value: any) {
  const cloned = value ? JSON.parse(JSON.stringify(value)) : {}
  if (cloned && typeof cloned === 'object') {
    const outputMode = ['translated', 'bilingual', 'original'].includes(String(cloned.outputMode)) ? String(cloned.outputMode) : 'translated'
    cloned.subtitleStyle = normalizeSubtitleStyle(cloned.subtitleStyle || cloned.subtitleStylePreset, outputMode)
    cloned.subtitleStylePreset = cloned.subtitleStyle.presetId
  }
  return cloned
}
const config = ref<any>(cloneConfig(data.value))
function applyLoadedConfig(source: any = data.value) {
  config.value = cloneConfig(source)
  syncGlossaryFromConfig()
  initialSnapshot.value = currentSnapshot.value
  configInitialized.value = true
}
const SECRET_DECRYPT_ERROR_LABELS: Record<string, string> = {
  apiKey: '翻译 API Key',
  asrApiKey: 'ASR API Key',
  asrCloudApiKey: '云 ASR API Key',
  fallbackApiKey: '备用供应商 API Key',
  ocrApiKey: 'OCR API Key',
  integrationWebhookToken: '集成 Webhook Token',
  metadataApiKey: '元数据 API Key'
}
const secretDecryptErrorLabels = computed(() => {
  const errors = config.value?.secretDecryptErrors
  if (!Array.isArray(errors)) return [] as string[]
  return errors.map((key: string) => SECRET_DECRYPT_ERROR_LABELS[key] || key)
})
const pending = ref(false)
const testingAsr = ref(false)
const testingOcr = ref(false)
const asrMetrics = ref<any>(null)
const asrMetricsLoading = ref(false)
const asrMetricsError = ref('')
const closeConfirmOpen = ref(false)
const toast = useToast()
const outputModeItems = OUTPUT_MODE_OPTIONS
const asrPresets = [
  { id: 'nas-low', label: '低功耗 NAS', model: 'small', device: 'cpu', computeType: 'int8', concurrency: 1, vad: true, wordTimestamps: true, diarization: false, preprocess: 'off', chunkSeconds: 300, chunkOverlapSeconds: 2 },
  { id: 'low', label: '低配 J1900/J4125', model: 'small', device: 'cpu', computeType: 'int8' },
  { id: 'mainstream', label: '主流 N5105/N100', model: 'medium', device: 'cpu', computeType: 'int8' },
  { id: 'advanced', label: '进阶 i5/GPU', model: 'large-v3-turbo', device: 'cuda', computeType: 'float16' }
]
const asrEngineItems = [
  { label: '自动（ARM 优先 whisper.cpp）', value: 'auto' },
  { label: 'faster-whisper', value: 'faster-whisper' },
  { label: 'whisper.cpp', value: 'whisper-cpp' },
  { label: '云 ASR', value: 'cloud' }
]
const ocrLanguageItems = OCR_LANGUAGE_OPTIONS
const ocrEngineItems = [
  { label: '自动（推荐）', value: 'auto' },
  { label: 'RapidOCR（中英文优先）', value: 'rapidocr' },
  { label: 'Tesseract（兼容性优先）', value: 'tesseract' }
]
const asrPreprocessItems = [
  { label: '关闭（推荐）', value: 'off' },
  { label: 'Demucs 人声分离（PoC）', value: 'demucs' },
  { label: 'DeepFilterNet 降噪（PoC）', value: 'deepfilternet' }
]
const asrModelItems = [
  { label: 'tiny（极低配/快速）', value: 'tiny' },
  { label: 'base（低配）', value: 'base' },
  { label: 'small（低配推荐）', value: 'small' },
  { label: 'medium（均衡）', value: 'medium' },
  { label: 'large-v3-turbo（高精度）', value: 'large-v3-turbo' },
  { label: 'large-v3（最高精度）', value: 'large-v3' }
]
const asrLanguageItems = ASR_LANGUAGE_OPTIONS
const asrDeviceItems = [
  { label: '自动', value: 'auto' },
  { label: 'CPU', value: 'cpu' },
  { label: 'CUDA', value: 'cuda' }
]
const asrComputeTypeItems = [
  { label: 'int8（CPU 推荐）', value: 'int8' },
  { label: 'float16（GPU 推荐）', value: 'float16' },
  { label: 'float32', value: 'float32' }
]
const providerTypeItems = [
  { label: 'OpenAI 兼容（通用）', value: 'openai-compatible' },
  { label: 'OpenCode Go（订阅服务）', value: 'opencode-go' },
  { label: 'Anthropic Claude（原生协议）', value: 'anthropic' },
  { label: 'Google Gemini（原生协议）', value: 'gemini' }
]
const providerDefaultUrls: Record<string, string> = {
  'openai-compatible': 'https://api.openai.com/v1',
  'opencode-go': 'https://opencode.ai/inference/go/openai/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta'
}
const translationModeItems = [
  { label: '非流式（推荐）', value: 'non_stream' },
  { label: '流式（兼容性较弱）', value: 'stream' }
]
if (config.value) {
  if (config.value.chunkSize) config.value.chunkSize = Number(config.value.chunkSize)
  if (config.value.concurrency) config.value.concurrency = Number(config.value.concurrency)
  if (config.value.maxRetries) config.value.maxRetries = Number(config.value.maxRetries)
  if (config.value.logRetentionDays) config.value.logRetentionDays = Number(config.value.logRetentionDays)
  if (config.value.autoBackupEnabled === undefined) config.value.autoBackupEnabled = false
  if (config.value.autoBackupIntervalHours === undefined) config.value.autoBackupIntervalHours = 24
  if (config.value.autoBackupKeep === undefined) config.value.autoBackupKeep = 10
  if (!config.value.providerType) config.value.providerType = 'openai-compatible'
  if (config.value.asrEnabled === undefined) config.value.asrEnabled = false
  if (!config.value.asrBaseUrl) config.value.asrBaseUrl = 'http://127.0.0.1:8000'
  if (!config.value.asrModel) config.value.asrModel = 'small'
  if (!config.value.asrLanguage) config.value.asrLanguage = 'auto'
  if (!config.value.asrDevice) config.value.asrDevice = 'auto'
  if (!config.value.asrComputeType) config.value.asrComputeType = 'int8'
  if (config.value.asrUploadTimeoutMs === undefined) config.value.asrUploadTimeoutMs = 30 * 60 * 1000
  if (config.value.asrPollTimeoutMs === undefined) config.value.asrPollTimeoutMs = 30 * 1000
  if (config.value.asrJobIdleTimeoutMs === undefined) config.value.asrJobIdleTimeoutMs = 30 * 60 * 1000
  if (config.value.asrChunkSeconds === undefined) config.value.asrChunkSeconds = 300
  if (config.value.asrChunkOverlapSeconds === undefined) config.value.asrChunkOverlapSeconds = 2
  if (config.value.asrResumeTtlHours === undefined) config.value.asrResumeTtlHours = 168
  if (config.value.asrJobAbsoluteTimeoutMs === undefined) config.value.asrJobAbsoluteTimeoutMs = 6 * 60 * 60 * 1000
  if (config.value.asrVad === undefined) config.value.asrVad = true
  if (config.value.asrWordTimestamps === undefined) config.value.asrWordTimestamps = true
  if (config.value.asrKeepAudio === undefined) config.value.asrKeepAudio = false
  if (!config.value.asrEngine) config.value.asrEngine = 'auto'
  if (!config.value.asrPreprocess) config.value.asrPreprocess = 'off'
  if (config.value.asrDiarization === undefined) config.value.asrDiarization = false
  if (config.value.asrCloudEnabled === undefined) config.value.asrCloudEnabled = false
  if (!config.value.asrCloudBaseUrl) config.value.asrCloudBaseUrl = 'https://api.openai.com/v1'
  if (!config.value.asrCloudModel) config.value.asrCloudModel = 'whisper-1'
  if (config.value.asrCloudFallback === undefined) config.value.asrCloudFallback = true
  if (config.value.qualityCheckEnabled === undefined) config.value.qualityCheckEnabled = false
  if (!config.value.qualityCheckModel) config.value.qualityCheckModel = ''
  if (config.value.qualityScoreThreshold === undefined) config.value.qualityScoreThreshold = 0.7
  if (config.value.qualityCheckMaxEntries === undefined) config.value.qualityCheckMaxEntries = 200
  if (config.value.ocrEnabled === undefined) config.value.ocrEnabled = false
  if (!config.value.ocrBaseUrl) config.value.ocrBaseUrl = 'http://127.0.0.1:8001'
  if (!config.value.ocrLanguage) config.value.ocrLanguage = 'en'
  if (!config.value.ocrEngine) config.value.ocrEngine = 'auto'
  if (config.value.ocrMinConfidence === undefined) config.value.ocrMinConfidence = 25
  if (config.value.ocrApiKey === undefined) config.value.ocrApiKey = ''
  if (config.value.ocrMaxSeconds === undefined) config.value.ocrMaxSeconds = 14400
  if (config.value.ocrChunkSeconds === undefined) config.value.ocrChunkSeconds = 1800
  if (config.value.ocrPgsripTimeoutSeconds === undefined) config.value.ocrPgsripTimeoutSeconds = 7200
  if (config.value.ocrFfmpegTimeoutSeconds === undefined) config.value.ocrFfmpegTimeoutSeconds = 3600
  if (config.value.ocrChunkRetries === undefined) config.value.ocrChunkRetries = 1
  if (config.value.ocrResumeTtlHours === undefined) config.value.ocrResumeTtlHours = 24
  if (config.value.ocrJobIdleTimeoutMs === undefined) config.value.ocrJobIdleTimeoutMs = 60 * 60 * 1000
  if (config.value.ocrJobAbsoluteTimeoutMs === undefined) config.value.ocrJobAbsoluteTimeoutMs = 6 * 60 * 60 * 1000
  if (!config.value.translationMode) config.value.translationMode = 'non_stream'
  if (config.value.streamUsage === undefined) config.value.streamUsage = false
}

const initialSnapshot = ref('')
const glossaryRows = ref<Array<{ key: string, value: string }>>([])
const modelItems = ref<any[]>([])
const useManualModelInput = ref(false)
const fetchingModels = ref(false)
const modelError = ref('')
const MODEL_INPUT_MODE_KEY = 'subx:settings:model-input-mode'
function finiteOrDefault(value: any, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed !== 0 ? parsed : fallback
}

const asrUploadTimeoutMinutes = computed({
  get: () => Math.max(1, Math.round(Number(config.value?.asrUploadTimeoutMs ?? 30 * 60 * 1000) / 60000)),
  set: (value: any) => { config.value.asrUploadTimeoutMs = Math.max(1, Math.round(finiteOrDefault(value, 30))) * 60000 }
})
const asrPollTimeoutSeconds = computed({
  get: () => Math.max(1, Math.round(Number(config.value?.asrPollTimeoutMs ?? 30 * 1000) / 1000)),
  set: (value: any) => { config.value.asrPollTimeoutMs = Math.max(1, Math.round(finiteOrDefault(value, 30))) * 1000 }
})
const asrJobIdleTimeoutMinutes = computed({
  get: () => Math.max(1, Math.round(Number(config.value?.asrJobIdleTimeoutMs ?? 30 * 60 * 1000) / 60000)),
  set: (value: any) => { config.value.asrJobIdleTimeoutMs = Math.max(1, Math.round(finiteOrDefault(value, 30))) * 60000 }
})
const asrChunkMinutes = computed({
  get: () => Math.max(1, Math.round(Number(config.value?.asrChunkSeconds ?? 300) / 60)),
  set: (value: any) => { config.value.asrChunkSeconds = Math.max(1, Math.round(finiteOrDefault(value, 5))) * 60 }
})
const asrJobAbsoluteTimeoutHours = computed({
  get: () => Math.max(1, Math.round(Number(config.value?.asrJobAbsoluteTimeoutMs ?? 6 * 60 * 60 * 1000) / 3600000)),
  set: (value: any) => { config.value.asrJobAbsoluteTimeoutMs = Math.max(1, Math.round(finiteOrDefault(value, 6))) * 3600000 }
})

const ocrMaxHours = computed({
  get: () => Math.max(0.1, Number((Number(config.value?.ocrMaxSeconds ?? 14400) / 3600).toFixed(2))),
  set: (value: any) => {
    const hours = Math.max(0.1, finiteOrDefault(value, 4))
    config.value.ocrMaxSeconds = Math.max(300, Math.round(hours * 3600))
  }
})
const ocrChunkMinutes = computed({
  get: () => Math.max(5, Math.round(Number(config.value?.ocrChunkSeconds ?? 1800) / 60)),
  set: (value: any) => { config.value.ocrChunkSeconds = Math.max(5, Math.round(finiteOrDefault(value, 30))) * 60 }
})
const ocrPgsripTimeoutMinutes = computed({
  get: () => Math.max(5, Math.round(Number(config.value?.ocrPgsripTimeoutSeconds ?? 7200) / 60)),
  set: (value: any) => { config.value.ocrPgsripTimeoutSeconds = Math.max(5, Math.round(finiteOrDefault(value, 120))) * 60 }
})
const ocrFfmpegTimeoutMinutes = computed({
  get: () => Math.max(1, Math.round(Number(config.value?.ocrFfmpegTimeoutSeconds ?? 3600) / 60)),
  set: (value: any) => { config.value.ocrFfmpegTimeoutSeconds = Math.max(1, Math.round(finiteOrDefault(value, 60))) * 60 }
})
const ocrJobIdleTimeoutMinutes = computed({
  get: () => Math.max(1, Math.round(Number(config.value?.ocrJobIdleTimeoutMs ?? 60 * 60 * 1000) / 60000)),
  set: (value: any) => { config.value.ocrJobIdleTimeoutMs = Math.max(1, Math.round(finiteOrDefault(value, 60))) * 60000 }
})
const ocrJobAbsoluteTimeoutHours = computed({
  get: () => Math.max(1, Math.round(Number(config.value?.ocrJobAbsoluteTimeoutMs ?? 6 * 60 * 60 * 1000) / 3600000)),
  set: (value: any) => { config.value.ocrJobAbsoluteTimeoutMs = Math.max(1, Math.round(finiteOrDefault(value, 6))) * 3600000 }
})

const qualityThresholdPercent = computed({
  get: () => Math.round(Number(config.value?.qualityScoreThreshold ?? 0.7) * 100),
  set: (value: number) => { config.value.qualityScoreThreshold = Math.min(1, Math.max(0, Number(value || 0) / 100)) }
})

function applyConfigPatch(patch: Record<string, any>) {
  Object.assign(config.value, patch)
}

function applyQualityThresholdPercent(value: any) {
  qualityThresholdPercent.value = value
}
const isInsecure = computed(() => {
  if (!import.meta.client) return false
  return window.location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(window.location.hostname)
})

const currentSnapshot = computed(() => buildSettingsSnapshot(config.value))
const hasUnsavedChanges = computed(() => initialSnapshot.value !== '' && currentSnapshot.value !== initialSnapshot.value)

watch(hasUnsavedChanges, value => emit('dirty', value), { immediate: true })

function addCustomStyle() {
  if (!Array.isArray(config.value.customStylePresets)) config.value.customStylePresets = []
  config.value.customStylePresets.push({
    id: `custom-${Date.now()}`,
    name: '自定义风格',
    icon: 'i-lucide-wand-sparkles',
    description: '',
    prompt: ''
  })
}

function removeCustomStyle(index: number) {
  config.value.customStylePresets?.splice(index, 1)
}

function syncGlossaryFromConfig() {
  const glossary = config.value?.glossary || {}
  glossaryRows.value = Object.entries(glossary).map(([key, value]) => ({ key, value: String(value) }))
}

function addGlossaryRow() {
  glossaryRows.value.push({ key: '', value: '' })
}

function removeGlossaryRow(index: number) {
  glossaryRows.value.splice(index, 1)
}

watch(glossaryRows, (rows) => {
  const glossary: Record<string, string> = {}
  for (const row of rows) {
    const key = row.key.trim()
    if (key) glossary[key] = row.value
  }
  config.value.glossary = glossary
}, { deep: true })

onMounted(() => {
  if (!Array.isArray(config.value.customStylePresets)) config.value.customStylePresets = []
  if (data.value) applyLoadedConfig(data.value)
  else void reloadConfig()
  loadAsrMetrics()
  const savedMode = localStorage.getItem(MODEL_INPUT_MODE_KEY)
  if (savedMode === 'manual') useManualModelInput.value = true

  if (!useManualModelInput.value && config.value?.apiKey?.trim() && !config.value.apiKey.includes('*')) {
    tryFetchModels()
  }
})

watch(() => config.value.providerType, (type, previous) => {
  if (!type || type === previous) return
  const current = String(config.value.apiBaseUrl || '').trim()
  const knownDefaults = Object.values(providerDefaultUrls)
  if (!current || knownDefaults.includes(current)) {
    config.value.apiBaseUrl = providerDefaultUrls[type] || current
  }
})

watch(() => config.value.translationMode, (val) => {
  if (val !== 'stream') {
    config.value.streamUsage = false
  }
})

watch(() => config.value.fallbackProviderType, (type, previous) => {
  if (!type || type === previous) return
  const current = String(config.value.fallbackApiBaseUrl || '').trim()
  const knownDefaults = Object.values(providerDefaultUrls)
  if (!current || knownDefaults.includes(current)) {
    config.value.fallbackApiBaseUrl = providerDefaultUrls[type] || current
  }
})

watch(useManualModelInput, (val) => {
  if (!import.meta.client) return
  localStorage.setItem(MODEL_INPUT_MODE_KEY, val ? 'manual' : 'select')

  if (!val && !modelItems.value.length && config.value?.apiKey?.trim() && !config.value.apiKey.includes('*')) {
    tryFetchModels()
  }
})

async function tryFetchModels() {
  const apiKey = config.value?.apiKey?.trim()
  const baseURL = config.value?.apiBaseUrl?.trim() || 'https://api.openai.com/v1'
  if (!apiKey || apiKey.includes('*')) return

  fetchingModels.value = true
  modelError.value = ''
  try {
    const res = await $fetch('/api/model-list', { method: 'POST', body: { apiKey, baseURL, providerType: config.value?.providerType || 'openai-compatible' } })
    modelItems.value = res.models.map((m: any) => ({ label: m.id.startsWith('models/') ? m.id.replace('models/', '') : m.id, value: m.id }))
  } catch (e: any) {
    const detail = e?.data?.message || e?.message || ''
    modelError.value = '无法获取模型列表' + (detail ? '：' + detail : '，请检查密钥和地址是否正确')
    modelItems.value = []
  } finally {
    fetchingModels.value = false
  }
}

function applyProviderGuide(payload: { apiBaseUrl?: string, defaultModel?: string, useManualModelInput?: boolean, providerType?: 'openai-compatible' | 'anthropic' | 'gemini' | 'opencode-go' }) {
  if (payload.apiBaseUrl) config.value.apiBaseUrl = payload.apiBaseUrl
  if (payload.defaultModel) config.value.defaultModel = payload.defaultModel
  if (payload.providerType) config.value.providerType = payload.providerType
  if (typeof payload.useManualModelInput === 'boolean') {
    useManualModelInput.value = payload.useManualModelInput
  }

  if (!payload.useManualModelInput && config.value?.apiKey?.trim()) {
    tryFetchModels()
  }
}

function applyAsrPreset(preset: {
  label: string
  model: string
  device: string
  computeType: string
  concurrency?: number
  vad?: boolean
  wordTimestamps?: boolean
  diarization?: boolean
  preprocess?: string
  chunkSeconds?: number
  chunkOverlapSeconds?: number
}) {
  config.value.asrEnabled = true
  config.value.asrModel = preset.model
  config.value.asrDevice = preset.device
  config.value.asrComputeType = preset.computeType
  if (preset.concurrency !== undefined) config.value.concurrency = preset.concurrency
  if (preset.vad !== undefined) config.value.asrVad = preset.vad
  if (preset.wordTimestamps !== undefined) config.value.asrWordTimestamps = preset.wordTimestamps
  if (preset.diarization !== undefined) config.value.asrDiarization = preset.diarization
  if (preset.preprocess !== undefined) config.value.asrPreprocess = preset.preprocess
  if (preset.chunkSeconds !== undefined) config.value.asrChunkSeconds = preset.chunkSeconds
  if (preset.chunkOverlapSeconds !== undefined) config.value.asrChunkOverlapSeconds = preset.chunkOverlapSeconds
  toast.add({
    title: '已应用 ASR 预设',
    description: `${preset.label} · ${preset.model} / ${preset.device} / ${preset.computeType}${preset.concurrency ? ` · 并发 ${preset.concurrency}` : ''}`,
    color: 'success'
  })
}

async function loadAsrMetrics() {
  asrMetricsLoading.value = true
  asrMetricsError.value = ''
  try {
    asrMetrics.value = await $fetch('/api/asr/metrics')
  } catch (e: any) {
    asrMetrics.value = null
    asrMetricsError.value = e?.data?.message || e?.message || '无法加载 ASR 指标'
  } finally {
    asrMetricsLoading.value = false
  }
}

async function testOcr() {
  testingOcr.value = true
  try {
    const result: any = await $fetch('/api/ocr/status')
    if (result?.ok) {
      const engines = result.data?.engines || {}
      const available = Object.entries(engines).filter(([, value]) => value).map(([name]) => name)
      const maxHours = Number(result.data?.maxSeconds || 0) > 0 ? (Number(result.data.maxSeconds) / 3600).toFixed(1) : '-'
      const chunkMinutes = Number(result.data?.chunkSeconds || 0) > 0 ? Math.round(Number(result.data.chunkSeconds) / 60) : '-'
      toast.add({ title: 'OCR 服务正常', description: `引擎：${available.join(' / ') || '-'} · 语言：${result.data?.language || '-'} · 并发：${result.data?.workers || '-'} · 服务默认上限：${maxHours}h · 分段：${chunkMinutes}min`, color: 'success' })
    } else {
      toast.add({ title: 'OCR 服务不可用', description: result?.message || `HTTP ${result?.status || '-'}`, color: 'error' })
    }
  } catch (e: any) {
    toast.add({ title: 'OCR 检测失败', description: e?.data?.message || e?.message || '无法连接 OCR 服务', color: 'error' })
  } finally {
    testingOcr.value = false
  }
}

async function testAsr() {
  testingAsr.value = true
  try {
    const result: any = await $fetch('/api/asr/status')
    if (result?.ok) {
      toast.add({ title: 'ASR 服务正常', description: `引擎：${result.data?.engine || '-'} · 模型：${result.data?.model || '-'} · 设备：${result.data?.device || '-'}`, color: 'success' })
    } else {
      toast.add({ title: 'ASR 服务不可用', description: result?.message || `HTTP ${result?.status || '-'}`, color: 'error' })
    }
  } catch (e: any) {
    toast.add({ title: 'ASR 检测失败', description: e?.data?.message || e?.message || '无法连接 ASR 服务', color: 'error' })
  } finally {
    testingAsr.value = false
  }
}

async function reloadConfig() {
  configReloading.value = true
  try {
    await refreshConfig()
    if (!data.value) return
    applyLoadedConfig(data.value)
  } catch {
    // keep save disabled; error banner reflects the failed reload
  } finally {
    configReloading.value = false
  }
}

function handleClose() {
  if (hasUnsavedChanges.value) {
    closeConfirmOpen.value = true
    return
  }
  emit('close')
}

function confirmCloseWithoutSaving() {
  closeConfirmOpen.value = false
  emit('close')
}

async function save() {
  if (!configReady.value) {
    toast.add({ title: '无法保存', description: '配置尚未成功加载，请先重试加载，避免覆盖现有设置。', color: 'warning' })
    return
  }
  pending.value = true
  try {
    const payload = Object.fromEntries(
      Object.entries(config.value).filter(([key]) => !CROSS_PAGE_SETTINGS_KEYS.has(key))
    )
    await $fetch('/api/config', { method: 'PUT', body: payload })
    clearNuxtData('app:config')
    const fresh = await $fetch<any>('/api/config')
    applyLoadedConfig(fresh)
    toast.add({ title: '保存成功', description: '设置已保存', color: 'success' })
    emit('saved')
  } catch (e: any) {
    toast.add({ title: '保存失败', description: e?.data?.message || e?.message || '无法保存设置，请检查登录状态', color: 'error' })
  } finally {
    pending.value = false
  }
}
</script>
