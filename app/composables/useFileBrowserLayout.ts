import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const LAYOUT_STORAGE_KEY = 'subx:file-browser-layout'

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function useFileBrowserLayout() {
  const layoutRef = ref<HTMLElement | null>(null)
  const leftPaneWidth = ref(50)
  const resizeMode = ref<'main' | null>(null)
  const showSettingsPane = computed(() => true)

  function persistLayout() {
    if (!import.meta.client) return
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ leftPaneWidth: leftPaneWidth.value }))
  }

  function handleSplitterKeydown(event: KeyboardEvent) {
    const allowed = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
    if (!allowed.includes(event.key)) return
    event.preventDefault()
    if (event.key === 'Home') leftPaneWidth.value = 34
    else if (event.key === 'End') leftPaneWidth.value = 66
    else {
      const step = event.shiftKey ? 5 : 2
      leftPaneWidth.value = clamp(leftPaneWidth.value + (event.key === 'ArrowRight' ? step : -step), 34, 66)
    }
    persistLayout()
  }

  function handleResize(event: PointerEvent | MouseEvent) {
    if (!resizeMode.value) return
    if (resizeMode.value === 'main' && layoutRef.value) {
      const rect = layoutRef.value.getBoundingClientRect()
      const percent = ((event.clientX - rect.left) / rect.width) * 100
      leftPaneWidth.value = clamp(percent, 34, 66)
    }
  }

  function stopResize() {
    persistLayout()
    resizeMode.value = null
  }

  function resetLayout() {
    leftPaneWidth.value = 50
    persistLayout()
  }

  const resizeHint = computed(() => {
    if (resizeMode.value === 'main') {
      const left = Math.round(leftPaneWidth.value)
      return `左右布局：${left}% / ${100 - left}%`
    }
    return ''
  })

  onMounted(() => {
    if (import.meta.client) {
      const raw = localStorage.getItem(LAYOUT_STORAGE_KEY)
      if (raw) {
        try {
          const parsed = JSON.parse(raw)
          if (typeof parsed.leftPaneWidth === 'number') leftPaneWidth.value = clamp(parsed.leftPaneWidth, 34, 66)
        } catch {
          // ignore invalid cache
        }
      }
    }
    window.addEventListener('pointermove', handleResize)
    window.addEventListener('pointerup', stopResize)
    window.addEventListener('pointercancel', stopResize)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('pointermove', handleResize)
    window.removeEventListener('pointerup', stopResize)
    window.removeEventListener('pointercancel', stopResize)
  })

  return {
    layoutRef,
    leftPaneWidth,
    resizeMode,
    showSettingsPane,
    resizeHint,
    handleSplitterKeydown,
    stopResize,
    resetLayout
  }
}
