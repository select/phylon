import { onBeforeUnmount, ref } from '#imports'
import { useLocalStorage } from '@vueuse/core'

export function useRightPanelResize() {
  const panelWidth = useLocalStorage<number | null>('tree-of-life-right-panel-width', null, {
    initOnMounted: true,
  })
  const isResizing = ref(false)

  function stopResize() {
    if (!isResizing.value) return
    isResizing.value = false
    window.removeEventListener('pointermove', onResizeMove)
    window.removeEventListener('pointerup', stopResize)
    window.removeEventListener('pointercancel', stopResize)
  }

  function onResizeMove(event: PointerEvent) {
    if (!isResizing.value) return
    const maxW = Math.max(520, Math.round(window.innerWidth * 0.65))
    const next = Math.round(Math.min(maxW, Math.max(320, window.innerWidth - event.clientX)))
    panelWidth.value = next
  }

  function startResize(event: PointerEvent) {
    isResizing.value = true
    onResizeMove(event)
    window.addEventListener('pointermove', onResizeMove)
    window.addEventListener('pointerup', stopResize)
    window.addEventListener('pointercancel', stopResize)
  }

  function resetWidth() {
    panelWidth.value = null
  }

  onBeforeUnmount(() => {
    stopResize()
  })

  return {
    panelWidth,
    isResizing,
    startResize,
    resetWidth,
  }
}
