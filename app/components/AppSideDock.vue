<template>
  <div
    class="app-side-dock fixed right-3 z-40 lg:bottom-auto lg:right-1 lg:top-1/2 lg:-translate-y-1/2"
    :class="raised ? 'bottom-[calc(14rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(6.5rem+env(safe-area-inset-bottom))]'"
  >
    <UPopover
      v-if="$slots.content"
      :open="open"
      :content="{ side: 'left', align: 'center', sideOffset: 12 }"
      @update:open="emit('update:open', $event)"
    >
      <AppSideDockButton
        :icon="icon"
        :label="label"
        :accessible-label="accessibleLabel"
        :panel-id="panelId"
        :expanded="open"
        :badge="badge"
        :badge-tone="badgeTone"
        :progress="progress"
        @click="emit('update:open', !open)"
      >
        <template #tooltip>
          <slot name="tooltip" />
        </template>
      </AppSideDockButton>
      <template #content>
        <slot name="content" />
      </template>
    </UPopover>
    <AppSideDockButton
      v-else
      :icon="icon"
      :label="label"
      :accessible-label="accessibleLabel"
      :panel-id="panelId"
      :expanded="expanded"
      :badge="badge"
      :badge-tone="badgeTone"
      :progress="progress"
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
  open?: boolean
  badge?: string | number
  badgeTone?: 'primary' | 'warning' | 'danger'
  progress?: number | null
  raised?: boolean
}>(), {
  panelId: '',
  expanded: false,
  open: false,
  badge: '',
  badgeTone: 'primary',
  progress: null,
  raised: false
})

const emit = defineEmits<{
  click: []
  'update:open': [value: boolean]
}>()
</script>
