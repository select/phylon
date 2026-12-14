<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useRuntimeConfig,
  watch,
} from '#imports'
import type { HabitatHoverInfo, HabitatPresence, LonLat } from '#shared/types/habitats'
import { EARTH_RADIUS_KM, type HabitatRender } from '~/utils/habitat'
import { loadLand } from '~/utils/habitatBasemap'
import {
  centerTransformOnLonLat,
  clampMapTransform,
  computeDefaultRotateLon,
  computeMapSouthLat,
  createMapProjection,
  drawHabitatMap,
  fitTransformToBounds,
  hitTestHabitat,
  hitTestPointsScreen,
} from '~/utils/habitatMapRender'

const props = withDefaults(
  defineProps<{
    land110: GeoJSON.MultiPolygon | null
    habitat: HabitatRender | null
    hiddenPresence?: readonly HabitatPresence[]
    highlightSourceId?: string | null
    ariaLabel?: string
  }>(),
  {
    hiddenPresence: () => [],
    highlightSourceId: null,
    ariaLabel: 'Habitat map',
  }
)

const emit = defineEmits<{
  hover: [info: HabitatHoverInfo | null]
  'view-change': [v: { lon: number; lat: number; zoom: number }]
  'detail-loading': [loading: boolean]
}>()

const wrapEl = ref<HTMLDivElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)

const land50 = shallowRef<GeoJSON.MultiPolygon | null>(null)
let land50Promise: Promise<GeoJSON.MultiPolygon> | null = null
const runtimeConfig = useRuntimeConfig()

const dark = ref(false)
const width = ref(0)
const height = ref(0)
const dpr = ref(1)

const rotateLon = ref(0)
const southLat = computed(() => computeMapSouthLat(props.habitat))
const k = ref(1)
const tx = ref(0)
const ty = ref(0)
const isFitted = ref(false)
const isDragging = ref(false)

const hoverComponentId = ref<string | null>(null)
const hoverPointIndex = ref<number | null>(null)
const wheelHintVisible = ref(false)
let wheelHintTimer: ReturnType<typeof setTimeout> | null = null
let touchHoverTimer: ReturnType<typeof setTimeout> | null = null

let reducedMotion = false
let paused = false
let rafId = 0
let animRafId = 0
let needsDraw = false
let ro: ResizeObserver | null = null
let mo: MutationObserver | null = null
let io: IntersectionObserver | null = null
let isIntersecting = true

const activeLand = computed(() => (k.value >= 3.5 && land50.value ? land50.value : props.land110))

const cursorClass = computed(() => {
  if (isDragging.value) return 'cursor-grabbing'
  return k.value > 1.01 ? 'cursor-grab' : 'cursor-default'
})

function isDarkNow(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
}

function shouldFitToRange(h: HabitatRender | null): boolean {
  if (!h) return false
  if (h.components.length === 0 && h.points.length === 0) return false
  const [[west], [east]] = h.bounds
  const lonSpan = east >= west ? east - west : 360 - west + east
  let areaKm2 = 0
  for (const c of h.components) areaKm2 += c.areaKm2
  if (areaKm2 === 0 && h.points.length > 0 && h.angularRadiusDeg > 0) {
    // Rough spherical cap area for points-only ranges
    const rad = (h.angularRadiusDeg * Math.PI) / 180
    areaKm2 = 2 * Math.PI * (1 - Math.cos(rad)) * EARTH_RADIUS_KM * EARTH_RADIUS_KM
  }
  return lonSpan <= 200 && areaKm2 <= 25_000_000
}

function maybeUpgradeLand50() {
  if (k.value < 3.5 || land50.value || land50Promise) return
  emit('detail-loading', true)
  land50Promise = loadLand('50m', runtimeConfig.app.baseURL)
  land50Promise
    .then(geo => {
      land50.value = geo
      scheduleDraw()
    })
    .catch(() => {
      // Keep 110m land if 50m fails
    })
    .finally(() => {
      emit('detail-loading', false)
      land50Promise = null
    })
}

function scheduleDraw() {
  needsDraw = true
  if (paused || !isIntersecting || rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    if (!needsDraw || paused || !isIntersecting) return
    needsDraw = false
    renderNow()
  })
}

function renderNow() {
  const canvas = canvasEl.value
  if (!canvas || width.value <= 0 || height.value <= 0) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const pw = Math.max(1, Math.round(width.value * dpr.value))
  const ph = Math.max(1, Math.round(height.value * dpr.value))
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw
    canvas.height = ph
  }

  drawHabitatMap(ctx, {
    width: width.value,
    height: height.value,
    dpr: dpr.value,
    dark: dark.value,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
    k: k.value,
    tx: tx.value,
    ty: ty.value,
    land: activeLand.value,
    habitat: props.habitat,
    hiddenPresence: props.hiddenPresence,
    highlightSourceId: props.highlightSourceId,
    hoverComponentId: hoverComponentId.value,
    hoverPointIndex: hoverPointIndex.value,
  })
}

function emitViewChange() {
  emit('view-change', getViewCenter())
}

function applyTransform(next: { k: number; tx: number; ty: number }, fitted?: boolean) {
  const clamped = clampMapTransform(next, {
    width: width.value || 360,
    height: height.value || 202,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
  })
  k.value = clamped.k
  tx.value = clamped.tx
  ty.value = clamped.ty
  if (fitted !== undefined) isFitted.value = fitted
  maybeUpgradeLand50()
  scheduleDraw()
  emitViewChange()
}

function animateToTransform(
  target: { k: number; tx: number; ty: number },
  fitted?: boolean,
  durationMs = 200
) {
  if (animRafId) {
    cancelAnimationFrame(animRafId)
    animRafId = 0
  }
  const clamped = clampMapTransform(target, {
    width: width.value || 360,
    height: height.value || 202,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
  })
  if (reducedMotion || durationMs <= 0) {
    applyTransform(clamped, fitted)
    return
  }

  const startK = k.value
  const startTx = tx.value
  const startTy = ty.value
  const startTime = performance.now()
  if (fitted !== undefined) isFitted.value = fitted

  const step = (now: number) => {
    const t = Math.min(1, (now - startTime) / durationMs)
    const ease = 1 - (1 - t) * (1 - t) * (1 - t)
    k.value = startK + (clamped.k - startK) * ease
    tx.value = startTx + (clamped.tx - startTx) * ease
    ty.value = startTy + (clamped.ty - startTy) * ease
    maybeUpgradeLand50()
    scheduleDraw()
    if (t < 1) {
      animRafId = requestAnimationFrame(step)
    } else {
      animRafId = 0
      emitViewChange()
    }
  }
  animRafId = requestAnimationFrame(step)
}

function computeFitTransform(): { k: number; tx: number; ty: number } {
  const w = width.value || 360
  const h = height.value || 202
  if (!props.habitat || !shouldFitToRange(props.habitat)) {
    return { k: 1, tx: 0, ty: 0 }
  }
  return fitTransformToBounds(
    props.habitat.bounds,
    { width: w, height: h, rotateLon: rotateLon.value, southLat: southLat.value },
    0.64,
    16
  )
}

function showWorld(animate = false) {
  const world = { k: 1, tx: 0, ty: 0 }
  if (animate) {
    animateToTransform(world, false, 220)
  } else {
    applyTransform(world, false)
  }
}

function resetView(animate = true) {
  const fit = computeFitTransform()
  const fitted = fit.k > 1.01
  if (animate) {
    animateToTransform(fit, fitted, 220)
  } else {
    applyTransform(fit, fitted)
  }
}

function toggleWorld() {
  if (k.value > 1.05 || (isFitted.value && k.value > 1.01)) {
    animateToTransform({ k: 1, tx: 0, ty: 0 }, false, 220)
  } else {
    const fit = computeFitTransform()
    animateToTransform(fit, fit.k > 1.01, 220)
  }
}

function zoomBy(factor: number) {
  const w = width.value || 360
  const h = height.value || 202
  const cx = w / 2
  const cy = h / 2
  const nextK = Math.max(1, Math.min(24, k.value * factor))
  const scaleRatio = nextK / k.value
  const proj = createMapProjection({
    width: w,
    height: h,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
    k: 1,
    tx: 0,
    ty: 0,
  })
  const [btx, bty] = proj.translate()
  const nextTx = cx - btx - (cx - btx - tx.value) * scaleRatio
  const nextTy = cy - bty - (cy - bty - ty.value) * scaleRatio
  animateToTransform({ k: nextK, tx: nextTx, ty: nextTy }, false, 200)
}

function focusPlace(lonLat: LonLat, zoom = 6) {
  const w = width.value || 360
  const h = height.value || 202
  const target = centerTransformOnLonLat(lonLat, zoom, {
    width: w,
    height: h,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
  })
  animateToTransform(target, false, 350)
}

function getViewCenter(): { lon: number; lat: number; zoom: number } {
  const w = width.value || 360
  const h = height.value || 202
  const proj = createMapProjection({
    width: w,
    height: h,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
    k: k.value,
    tx: tx.value,
    ty: ty.value,
  })
  const inv = proj.invert?.([w / 2, h / 2])
  return {
    lon: inv ? inv[0] : rotateLon.value,
    lat: inv ? inv[1] : 0,
    zoom: k.value,
  }
}

function setViewCenter(v: { lon: number; lat: number; zoom: number }) {
  const w = width.value || 360
  const h = height.value || 202
  const target = centerTransformOnLonLat([v.lon, v.lat], v.zoom, {
    width: w,
    height: h,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
  })
  applyTransform(target, false)
}

function pause() {
  paused = true
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  if (animRafId) {
    cancelAnimationFrame(animRafId)
    animRafId = 0
  }
}

function resume() {
  paused = false
  if (needsDraw) scheduleDraw()
}

/* ---------------- Pointer & Wheel Interaction ---------------- */

const activePointers = new Map<number, { x: number; y: number }>()
let pointerStartPos: { x: number; y: number } | null = null
let pointerMoved = false
let prevPinchDist = 0
let prevPinchMid: { x: number; y: number } | null = null

function getCanvasOffset(e: PointerEvent | WheelEvent): { x: number; y: number } {
  const rect = canvasEl.value?.getBoundingClientRect()
  if (!rect) return { x: 0, y: 0 }
  return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

function zoomAroundPoint(nextK: number, px: number, py: number) {
  const clampedK = Math.max(1, Math.min(24, nextK))
  const ratio = clampedK / k.value
  const base = createMapProjection({
    width: width.value || 360,
    height: height.value || 202,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
    k: 1,
    tx: 0,
    ty: 0,
  })
  const [btx, bty] = base.translate()
  const nextTx = px - btx - (px - btx - tx.value) * ratio
  const nextTy = py - bty - (py - bty - ty.value) * ratio
  applyTransform({ k: clampedK, tx: nextTx, ty: nextTy }, false)
}

function updateHoverAt(x: number, y: number) {
  if (!props.habitat || width.value <= 0 || height.value <= 0) {
    if (hoverComponentId.value !== null || hoverPointIndex.value !== null) {
      hoverComponentId.value = null
      hoverPointIndex.value = null
      emit('hover', null)
      scheduleDraw()
    }
    return
  }

  const proj = createMapProjection({
    width: width.value,
    height: height.value,
    rotateLon: rotateLon.value,
    southLat: southLat.value,
    k: k.value,
    tx: tx.value,
    ty: ty.value,
  })

  // Check occurrence points first (within 6 px)
  const ptHit = hitTestPointsScreen(x, y, proj, props.habitat, 6)
  if (ptHit) {
    if (hoverPointIndex.value !== ptHit.index || hoverComponentId.value !== null) {
      hoverPointIndex.value = ptHit.index
      hoverComponentId.value = null
      emit('hover', ptHit.info)
      scheduleDraw()
    } else {
      emit('hover', ptHit.info)
    }
    return
  }

  const lonLat = proj.invert?.([x, y])
  if (!lonLat || !Number.isFinite(lonLat[0]) || !Number.isFinite(lonLat[1])) {
    if (hoverComponentId.value !== null || hoverPointIndex.value !== null) {
      hoverComponentId.value = null
      hoverPointIndex.value = null
      emit('hover', null)
      scheduleDraw()
    }
    return
  }

  // Ensure pointer is actually on the visible globe hemisphere/sphere
  const reprojected = proj(lonLat)
  if (!reprojected || Math.hypot(reprojected[0] - x, reprojected[1] - y) > 4) {
    if (hoverComponentId.value !== null || hoverPointIndex.value !== null) {
      hoverComponentId.value = null
      hoverPointIndex.value = null
      emit('hover', null)
      scheduleDraw()
    }
    return
  }

  const hit = hitTestHabitat(lonLat, props.habitat, props.hiddenPresence)
  if (hit) {
    if (hoverComponentId.value !== hit.componentId || hoverPointIndex.value !== null) {
      hoverComponentId.value = hit.componentId
      hoverPointIndex.value = null
      scheduleDraw()
    }
    emit('hover', hit)
  } else {
    if (hoverComponentId.value !== null || hoverPointIndex.value !== null) {
      hoverComponentId.value = null
      hoverPointIndex.value = null
      scheduleDraw()
    }
    emit('hover', null)
  }
}

function onPointerDown(e: PointerEvent) {
  const pos = getCanvasOffset(e)
  activePointers.set(e.pointerId, pos)
  pointerStartPos = pos
  pointerMoved = false

  if (activePointers.size === 2) {
    const pts = [...activePointers.values()]
    prevPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y)
    prevPinchMid = { x: (pts[0]!.x + pts[1]!.x) / 2, y: (pts[0]!.y + pts[1]!.y) / 2 }
    canvasEl.value?.setPointerCapture(e.pointerId)
    return
  }

  // On touch at k === 1, let single-finger pan scroll the page
  if (e.pointerType === 'touch' && k.value <= 1.01) return

  if (k.value > 1.01) {
    isDragging.value = true
    canvasEl.value?.setPointerCapture(e.pointerId)
  }
}

function onPointerMove(e: PointerEvent) {
  const pos = getCanvasOffset(e)

  if (activePointers.has(e.pointerId)) {
    const prev = activePointers.get(e.pointerId)!
    activePointers.set(e.pointerId, pos)

    if (pointerStartPos && Math.hypot(pos.x - pointerStartPos.x, pos.y - pointerStartPos.y) > 5) {
      pointerMoved = true
    }

    if (activePointers.size === 2) {
      const pts = [...activePointers.values()]
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y)
      const mid = { x: (pts[0]!.x + pts[1]!.x) / 2, y: (pts[0]!.y + pts[1]!.y) / 2 }
      if (prevPinchDist > 0 && prevPinchMid) {
        const dx = mid.x - prevPinchMid.x
        const dy = mid.y - prevPinchMid.y
        tx.value += dx
        ty.value += dy
        zoomAroundPoint(k.value * (dist / prevPinchDist), mid.x, mid.y)
      }
      prevPinchDist = dist
      prevPinchMid = mid
      return
    }

    if (isDragging.value) {
      applyTransform(
        { k: k.value, tx: tx.value + (pos.x - prev.x), ty: ty.value + (pos.y - prev.y) },
        false
      )
      return
    }
  }

  if (e.pointerType !== 'touch' && !isDragging.value) {
    updateHoverAt(pos.x, pos.y)
  }
}

function onPointerUp(e: PointerEvent) {
  const pos = getCanvasOffset(e)
  activePointers.delete(e.pointerId)
  if (activePointers.size < 2) {
    prevPinchDist = 0
    prevPinchMid = null
  }
  if (canvasEl.value?.hasPointerCapture(e.pointerId)) {
    canvasEl.value.releasePointerCapture(e.pointerId)
  }

  const wasDragging = isDragging.value
  isDragging.value = false

  if (e.pointerType === 'touch' && !pointerMoved && !wasDragging) {
    // Touch tap: toggle tooltip and auto-hide after 3 s
    updateHoverAt(pos.x, pos.y)
    if (touchHoverTimer) clearTimeout(touchHoverTimer)
    if (hoverComponentId.value !== null || hoverPointIndex.value !== null) {
      touchHoverTimer = setTimeout(() => {
        hoverComponentId.value = null
        hoverPointIndex.value = null
        emit('hover', null)
        scheduleDraw()
      }, 3000)
    }
  }
}

function onPointerLeave() {
  if (isDragging.value) return
  if (hoverComponentId.value !== null || hoverPointIndex.value !== null) {
    hoverComponentId.value = null
    hoverPointIndex.value = null
    emit('hover', null)
    scheduleDraw()
  }
}

function onWheel(e: WheelEvent) {
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault()
    const pos = getCanvasOffset(e)
    const factor = Math.exp(-e.deltaY * 0.0025)
    zoomAroundPoint(k.value * factor, pos.x, pos.y)
    return
  }

  // Plain wheel scrolls the panel; show transient hint for 1.2 s
  wheelHintVisible.value = true
  if (wheelHintTimer) clearTimeout(wheelHintTimer)
  wheelHintTimer = setTimeout(() => {
    wheelHintVisible.value = false
  }, 1200)
}

function onKeyDown(e: KeyboardEvent) {
  const panStep = 40
  switch (e.key) {
    case 'ArrowLeft':
      e.preventDefault()
      applyTransform({ k: k.value, tx: tx.value + panStep, ty: ty.value }, false)
      break
    case 'ArrowRight':
      e.preventDefault()
      applyTransform({ k: k.value, tx: tx.value - panStep, ty: ty.value }, false)
      break
    case 'ArrowUp':
      e.preventDefault()
      applyTransform({ k: k.value, tx: tx.value, ty: ty.value + panStep }, false)
      break
    case 'ArrowDown':
      e.preventDefault()
      applyTransform({ k: k.value, tx: tx.value, ty: ty.value - panStep }, false)
      break
    case '+':
    case '=':
      e.preventDefault()
      zoomBy(1.6)
      break
    case '-':
      e.preventDefault()
      zoomBy(1 / 1.6)
      break
    case '0':
    case 'Home':
      e.preventDefault()
      resetView(true)
      break
  }
}

onMounted(() => {
  dark.value = isDarkNow()
  dpr.value = Math.min(window.devicePixelRatio || 1, 2)
  reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

  const wrap = wrapEl.value
  if (!wrap) return

  ro = new ResizeObserver(entries => {
    const entry = entries[0]
    if (!entry) return
    const nextW = Math.max(1, Math.round(entry.contentRect.width))
    const nextH = Math.max(1, Math.round(entry.contentRect.height))
    if (nextW === width.value && nextH === height.value) return
    const wasUninitialized = width.value === 0
    width.value = nextW
    height.value = nextH
    dpr.value = Math.min(window.devicePixelRatio || 1, 2)
    if (wasUninitialized) {
      showWorld(false)
    } else if (isFitted.value) {
      resetView(false)
    } else {
      applyTransform({ k: k.value, tx: tx.value, ty: ty.value })
    }
    scheduleDraw()
  })
  ro.observe(wrap)

  mo = new MutationObserver(() => {
    const nextDark = isDarkNow()
    if (nextDark !== dark.value) {
      dark.value = nextDark
      scheduleDraw()
    }
  })
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

  io = new IntersectionObserver(entries => {
    isIntersecting = entries.some(e => e.isIntersecting)
    if (isIntersecting && needsDraw) scheduleDraw()
  })
  io.observe(wrap)

  rotateLon.value = computeDefaultRotateLon(props.habitat)
  scheduleDraw()
})

watch(
  () => props.habitat,
  h => {
    rotateLon.value = computeDefaultRotateLon(h)
    hoverComponentId.value = null
    hoverPointIndex.value = null
    showWorld(false)
  }
)

watch(
  [() => props.land110, () => props.hiddenPresence, () => props.highlightSourceId],
  () => {
    scheduleDraw()
  },
  { deep: true }
)

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId)
  if (animRafId) cancelAnimationFrame(animRafId)
  if (wheelHintTimer) clearTimeout(wheelHintTimer)
  if (touchHoverTimer) clearTimeout(touchHoverTimer)
  ro?.disconnect()
  mo?.disconnect()
  io?.disconnect()
})

defineExpose({
  resetView,
  toggleWorld,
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
    <canvas
      ref="canvasEl"
      tabindex="0"
      role="application"
      aria-roledescription="map"
      :aria-label="ariaLabel"
      class="block h-full w-full rounded-md outline-none"
      :class="cursorClass"
      :style="{ touchAction: k > 1.01 ? 'none' : 'pan-y' }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @pointerleave="onPointerLeave"
      @wheel="onWheel"
      @dblclick="toggleWorld"
      @keydown="onKeyDown"
    />
    <span
      v-if="wheelHintVisible"
      class="pointer-events-none absolute bottom-1.5 left-2 rounded bg-theme-background/85 px-1.5 py-0.5 text-[9px] text-theme-textmuted shadow-2xs backdrop-blur-sm"
    >
      ⌘/Ctrl + scroll to zoom
    </span>
  </div>
</template>
