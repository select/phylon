<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from '#imports'
import type { HabitatHoverInfo, HabitatPresence, LonLat } from '#shared/types/habitats'
import type { HabitatRender } from '~/utils/habitat'
import type { HabitatGlobeHandle } from '~/utils/habitatGlobeScene'

const props = withDefaults(
  defineProps<{
    land: GeoJSON.MultiPolygon | null
    habitat: HabitatRender | null
    hiddenPresence?: readonly HabitatPresence[]
    highlightSourceId?: string | null
    ariaLabel?: string
  }>(),
  {
    hiddenPresence: () => [],
    highlightSourceId: null,
    ariaLabel: 'Interactive habitat globe',
  }
)

const emit = defineEmits<{
  status: [s: 'loading' | 'ready' | 'unsupported']
  hover: [info: HabitatHoverInfo | null]
  'view-change': [v: { lon: number; lat: number; zoom: number }]
}>()

const wrapEl = ref<HTMLDivElement | null>(null)
const hostEl = ref<HTMLDivElement | null>(null)
const handle = shallowRef<HabitatGlobeHandle | null>(null)
const status = ref<'loading' | 'ready' | 'unsupported'>('loading')
const wheelHintVisible = ref(false)

let disposed = false
let initialized = false
let themeObserver: MutationObserver | null = null
let mountIo: IntersectionObserver | null = null
let wheelHintTimer: ReturnType<typeof setTimeout> | null = null

function isDarkNow(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
}

function showWheelHint() {
  wheelHintVisible.value = true
  if (wheelHintTimer) clearTimeout(wheelHintTimer)
  wheelHintTimer = setTimeout(() => {
    wheelHintVisible.value = false
  }, 1200)
}

async function initScene() {
  if (initialized || disposed) return
  initialized = true
  const host = hostEl.value
  if (!host) return

  emit('status', 'loading')
  try {
    const { createHabitatGlobe } = await import('~/utils/habitatGlobeScene')
    if (disposed) return
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const h = createHabitatGlobe({
      host,
      dark: isDarkNow(),
      reducedMotion,
      ariaLabel: props.ariaLabel,
      onHover: info => emit('hover', info),
      onViewChange: v => emit('view-change', v),
      onWheelHint: showWheelHint,
    })
    if (!h) {
      status.value = 'unsupported'
      emit('status', 'unsupported')
      return
    }
    handle.value = h
    status.value = 'ready'
    emit('status', 'ready')
    h.setData(props.land, props.habitat)
    h.setHiddenPresence(props.hiddenPresence)
    h.highlightSource(props.highlightSourceId)

    themeObserver = new MutationObserver(() => handle.value?.setDark(isDarkNow()))
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
  } catch {
    status.value = 'unsupported'
    emit('status', 'unsupported')
  }
}

onMounted(() => {
  const wrap = wrapEl.value
  if (!wrap) return

  if (typeof IntersectionObserver !== 'undefined') {
    mountIo = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          mountIo?.disconnect()
          mountIo = null
          void initScene()
        }
      },
      { rootMargin: '200px' }
    )
    mountIo.observe(wrap)
  } else {
    void initScene()
  }
})

watch([() => props.land, () => props.habitat], ([land, habitat]) => {
  handle.value?.setData(land, habitat)
})

watch(
  () => props.hiddenPresence,
  hidden => {
    handle.value?.setHiddenPresence(hidden)
  },
  { deep: true }
)

watch(
  () => props.highlightSourceId,
  id => {
    handle.value?.highlightSource(id)
  }
)

onBeforeUnmount(() => {
  disposed = true
  mountIo?.disconnect()
  mountIo = null
  themeObserver?.disconnect()
  themeObserver = null
  if (wheelHintTimer) clearTimeout(wheelHintTimer)
  handle.value?.dispose()
  handle.value = null
})

function resetView() {
  handle.value?.resetView()
}

function zoomBy(factor: number) {
  handle.value?.zoomBy(factor)
}

function focusPlace(lonLat: LonLat, zoom?: number) {
  handle.value?.focus(lonLat[0], lonLat[1], zoom, true)
}

function getViewCenter(): { lon: number; lat: number; zoom: number } {
  return handle.value?.getViewCenter() ?? { lon: 0, lat: 0, zoom: 1 }
}

function setViewCenter(v: { lon: number; lat: number; zoom: number }) {
  handle.value?.focus(v.lon, v.lat, v.zoom, false)
}

function pause() {
  handle.value?.pause()
}

function resume() {
  handle.value?.resume()
}

defineExpose({
  resetView,
  zoomBy,
  focusPlace,
  getViewCenter,
  setViewCenter,
  pause,
  resume,
})
</script>

<template>
  <div ref="wrapEl" class="relative h-full w-full select-none overflow-hidden">
    <div ref="hostEl" class="absolute inset-0" />
    <div
      v-if="status === 'loading'"
      class="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-theme-textmuted"
    >
      <span class="i-carbon-earth mr-1.5 size-4 animate-pulse" aria-hidden="true" />
      Preparing 3D globe
    </div>
    <span
      v-if="wheelHintVisible"
      class="pointer-events-none absolute bottom-1.5 left-2 rounded bg-theme-background/85 px-1.5 py-0.5 text-[9px] text-theme-textmuted shadow-2xs backdrop-blur-sm"
    >
      ⌘/Ctrl + scroll to zoom
    </span>
  </div>
</template>
