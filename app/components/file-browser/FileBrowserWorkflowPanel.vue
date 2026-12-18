<template>
  <div class="w-72 space-y-3 p-3">
    <div>
      <p class="app-section-title">翻译流程</p>
      <p class="app-meta mt-0.5">按顺序完成以下步骤即可生成字幕。</p>
    </div>

    <ol class="space-y-2" aria-label="翻译步骤">
      <li
        v-for="(step, index) in WORKFLOW_GUIDE_STEPS"
        :key="step.id"
        class="flex items-start gap-2.5 rounded-lg px-2 py-1.5"
      >
        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-primary-200 bg-primary-50 text-[11px] font-semibold text-primary-700 dark:border-primary-800 dark:bg-primary-950/30 dark:text-primary-300">
          {{ index + 1 }}
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-xs font-semibold text-gray-800 dark:text-gray-100">{{ step.label }}</p>
          <p class="app-caption mt-0.5 text-[12px] leading-4">{{ step.description }}</p>
        </div>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
const WORKFLOW_GUIDE_STEPS = [
  {
    id: 'select',
    label: '选择视频或字幕',
    description: '在左侧文件列表选择视频或外挂字幕。'
  },
  {
    id: 'configure',
    label: '确认轨道与输出',
    description: '在右侧选择字幕或音频轨道，并按需调整翻译与输出设置。'
  },
  {
    id: 'start',
    label: '开始翻译',
    description: '点击底部“开始翻译”或“加入队列”。'
  }
]
</script>
