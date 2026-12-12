<script setup lang="ts">
import { onBeforeUnmount, onMounted } from '#imports'
import { useRightPanelResize } from '~/composables/useRightPanelResize'

const props = withDefaults(
  defineProps<{
    label: string
    closeOnEscape?: boolean
  }>(),
  {
    closeOnEscape: true,
  }
)

const emit = defineEmits<{
  close: []
}>()

const { panelWidth, isResizing, startResize, resetWidth } = useRightPanelResize()

function onKeydown(event: KeyboardEvent) {
  if (props.closeOnEscape && event.key === 'Escape') {
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <aside
    class="relative flex h-full w-full shrink-0 flex-col overflow-y-auto border-l border-theme-border bg-theme-background p-5 scrollbar-thin"
    :class="[panelWidth != null ? '' : 'md:w-[400px] lg:w-[440px]']"
    :style="panelWidth != null ? { width: `${panelWidth}px` } : undefined"
    :aria-label="label"
  >
    <!-- Draggable left-edge resize handle -->
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize right panel"
      title="Drag to resize panel (double-click to reset)"
      class="absolute inset-y-0 left-0 z-30 w-1.5 -translate-x-1/2 cursor-col-resize select-none transition-colors hover:bg-[#2383e2]/40"
      :class="isResizing ? 'bg-[#2383e2]/55' : ''"
      @pointerdown.prevent="startResize"
      @dblclick.prevent="resetWidth"
    />

    <slot />
  </aside>
</template>
