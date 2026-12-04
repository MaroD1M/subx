<template>
  <div class="space-y-4">
    <SettingsSection title="高级设置" description="仅在需要兼容性排查时使用。">
      <div class="app-field-row p-4" :class="config.translationMode !== 'stream' ? 'opacity-60' : ''">
        <div class="space-y-0.5">
          <p class="text-sm font-medium text-gray-700 dark:text-gray-300">流式用量统计</p>
          <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">仅在流式模式下生效，兼容性较弱，默认建议关闭。</p>
        </div>
        <USwitch :model-value="config.streamUsage" :disabled="config.translationMode !== 'stream'" aria-label="启用流式用量统计" @update:model-value="emit('update:config', { streamUsage: $event })" @click.stop />
      </div>
    </SettingsSection>

    <SettingsSection title="覆盖检查" description="扫描媒体库时识别目标语言音轨，关闭后重新扫描更快但只看字幕。">
      <div class="app-field-row p-4">
        <div class="space-y-0.5">
          <p class="text-sm font-medium text-gray-700 dark:text-gray-300">检测目标语言音轨</p>
          <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">仅对没有目标字幕的视频探测，默认开启。</p>
        </div>
        <USwitch
          :model-value="config.coverageAudioDetectionEnabled !== false"
          aria-label="覆盖检查检测目标语言音轨"
          @update:model-value="emit('update:config', { coverageAudioDetectionEnabled: $event })"
          @click.stop
        />
      </div>
    </SettingsSection>
  </div>
</template>

<script setup lang="ts">
interface Props {
  config: Record<string, any>
}

defineProps<Props>()

const emit = defineEmits<{
  'update:config': [patch: Record<string, any>]
}>()
</script>
