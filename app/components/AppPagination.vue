<template>
  <nav class="flex flex-wrap items-center justify-between gap-2" :aria-label="ariaLabel">
    <div class="min-w-0 app-meta" aria-live="polite" aria-atomic="true">
      <slot name="summary">
        <template v-if="total !== undefined && total !== null">共 {{ total }} 条 · 第 {{ safePage }} / {{ safeTotalPages }} 页</template>
        <template v-else>第 {{ safePage }} / {{ safeTotalPages }} 页</template>
      </slot>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-1.5">
      <USelect
        v-if="pageSize && normalizedPageSizeOptions.length"
        :model-value="pageSize"
        :items="normalizedPageSizeOptions"
        size="xs"
        class="w-24 shrink-0"
        :aria-label="pageSizeAriaLabel"
        @update:model-value="onPageSizeChange"
      />
      <UButton
        label="上一页"
        size="xs"
        color="neutral"
        variant="ghost"
        :disabled="safePage <= 1"
        @click="setPage(safePage - 1)"
      />
      <div class="hidden items-center gap-1 sm:flex">
        <UButton
          v-for="pageNumber in pageNumbers"
          :key="pageNumber"
          :label="String(pageNumber)"
          size="xs"
          :color="pageNumber === safePage ? 'primary' : 'neutral'"
          :variant="pageNumber === safePage ? 'solid' : 'ghost'"
          :aria-current="pageNumber === safePage ? 'page' : undefined"
          @click="setPage(pageNumber)"
        />
      </div>
      <UButton
        label="下一页"
        size="xs"
        color="neutral"
        variant="ghost"
        :disabled="safePage >= safeTotalPages"
        @click="setPage(safePage + 1)"
      />
    </div>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface PageSizeOption {
  label: string
  value: number
}

const props = withDefaults(defineProps<{
  page: number
  totalPages: number
  total?: number
  pageSize?: number
  pageSizeOptions?: Array<PageSizeOption | number>
  pageSizeAriaLabel?: string
  ariaLabel?: string
}>(), {
  totalPages: 1,
  pageSizeAriaLabel: '每页条数',
  ariaLabel: '分页导航',
  pageSizeOptions: () => [20, 50, 100]
})

const emit = defineEmits<{
  'update:page': [value: number]
  'update:pageSize': [value: number]
}>()

const safeTotalPages = computed(() => Math.max(1, Number(props.totalPages) || 1))
const safePage = computed(() => Math.min(Math.max(1, Number(props.page) || 1), safeTotalPages.value))
const normalizedPageSizeOptions = computed<PageSizeOption[]>(() => props.pageSizeOptions.map((option) => {
  if (typeof option === 'number') return { label: `${option} 条/页`, value: option }
  return option
}))

const pageNumbers = computed(() => {
  const total = safeTotalPages.value
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const start = Math.max(1, Math.min(safePage.value - 2, total - 4))
  return Array.from({ length: 5 }, (_, index) => start + index)
})

function setPage(value: number) {
  const next = Math.min(Math.max(1, Number(value) || 1), safeTotalPages.value)
  if (next !== props.page) emit('update:page', next)
}

function onPageSizeChange(value: unknown) {
  const next = Number(value)
  if (!Number.isFinite(next) || next <= 0 || next === props.pageSize) return
  emit('update:pageSize', next)
}
</script>
