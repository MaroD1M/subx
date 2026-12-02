<template>
  <div data-preview-static class="app-sticky-bar sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 xl:bottom-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div class="min-w-0 flex-1">
        <slot name="info" />
      </div>
      <div class="flex shrink-0 flex-wrap items-center justify-end gap-2 sm:ml-auto">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>
