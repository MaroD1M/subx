<template>
  <div class="fixed bottom-24 right-3 z-40 lg:bottom-auto lg:right-0 lg:top-1/2 lg:-translate-y-1/2">
    <AppSideDockButton
      :icon="icon"
      :label="label"
      :accessible-label="accessibleLabel"
      :panel-id="panelId"
      :expanded="expanded"
      :badge="badge"
      :badge-tone="badgeTone"
      @click="emit('click')"
    >
      <template #tooltip>
        <slot name="tooltip" />
      </template>
    </AppSideDockButton>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  icon: string
  label: string
  accessibleLabel: string
  panelId?: string
  expanded?: boolean
  badge?: string | number
  badgeTone?: 'primary' | 'warning' | 'danger'
}>(), {
  panelId: '',
  expanded: false,
  badge: '',
  badgeTone: 'primary'
})

const emit = defineEmits<{ click: [] }>()
</script>
