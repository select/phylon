<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useRuntimeConfig, watch } from '#imports'
import { useElementSize, useIntersectionObserver, useLocalStorage } from '@vueuse/core'
import HabitatGlobe3D from '~/components/HabitatGlobe3D.vue'
import HabitatMap2D from '~/components/HabitatMap2D.vue'
import type { SpeciesHabitatState } from '~/composables/useSpeciesHabitat'
import { formatNumber } from '~/utils/format'
import type { GlossaryTermId } from '~/utils/glossary'
import { formatAreaKm2, formatLatitude } from '~/utils/habitat'
import { loadLand } from '~/utils/habitatBasemap'
import { buildHabitatStory } from '~/utils/speciesStory'
import type {
  HabitatHoverInfo,
  HabitatPresence,
  HabitatProvenance,
  LonLat,
} from '#shared/types/habitats'

const props = defineProps<{
  taxid: number
  scientificName: string
  state: SpeciesHabitatState
}>()

const emit = defineEmits<{
  retry: []
  'select-glossary': [termId: GlossaryTermId]
}>()

const rootEl = ref<HTMLElement | null>(null)
const viewportEl = ref<HTMLElement | null>(null)
const globeRef = ref<InstanceType<typeof HabitatGlobe3D> | null>(null)
const mapRef = ref<InstanceType<typeof HabitatMap2D> | null>(null)

const { width: contentWidth } = useElementSize(rootEl)
const isCompact = computed(() => contentWidth.value > 0 && contentWidth.value < 320)
const isWide = computed(() => contentWidth.value >= 480)

const storedView = useLocalStorage<'globe' | 'map'>('tree-of-life-habitat-view', 'globe')
const webglOk = ref(true)
const globeStatus = ref<'loading' | 'ready' | 'unsupported'>('loading')
const globeMounted = ref(false)
const isIntersecting = ref(false)

const effectiveView = computed<'globe' | 'map'>(() => (webglOk.value ? storedView.value : 'map'))

useIntersectionObserver(
  rootEl,
  entries => {
    const entry = entries[0]
    if (entry?.isIntersecting) {
      isIntersecting.value = true
      if (effectiveView.value === 'globe') {
        globeMounted.value = true
      }
    }
  },
  { rootMargin: '200px' }
)

watch(effectiveView, next => {
  if (next === 'globe' && isIntersecting.value) {
    globeMounted.value = true
  }
})

function onGlobeStatus(status: 'loading' | 'ready' | 'unsupported') {
  globeStatus.value = status
  if (status === 'unsupported') {
    webglOk.value = false
    storedView.value = 'map'
  }
}

async function switchView(next: 'globe' | 'map') {
  if (next === 'globe' && !webglOk.value) return
  if (next === effectiveView.value) return

  const prevCenter =
    effectiveView.value === 'globe'
      ? globeRef.value?.getViewCenter()
      : mapRef.value?.getViewCenter()

  storedView.value = next
  if (next === 'globe') {
    globeMounted.value = true
  }

  await nextTick()
  if (prevCenter) {
    if (next === 'map') {
      mapRef.value?.setViewCenter(prevCenter)
    } else {
      globeRef.value?.setViewCenter(prevCenter)
    }
  }
}

function onToggleKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    const next = effectiveView.value === 'globe' ? 'map' : 'globe'
    if (next === 'globe' && !webglOk.value) return
    void switchView(next)
  }
}

// Basemap
const runtimeConfig = useRuntimeConfig()
const land110 = ref<GeoJSON.MultiPolygon | null>(null)
const basemapFailed = ref(false)
const mapDetailLoading = ref(false)

onMounted(() => {
  loadLand('110m', runtimeConfig.app.baseURL)
    .then(land => {
      land110.value = land
    })
    .catch(() => {
      basemapFailed.value = true
    })
})

// Interactive filtering & highlighting
const hiddenPresence = ref<HabitatPresence[]>([])
const highlightSourceId = ref<string | null>(null)
const hover = ref<HabitatHoverInfo | null>(null)
const pointerPos = ref<{ x: number; y: number }>({ x: 0, y: 0 })
const mapFitted = ref(true)

watch(
  () => props.taxid,
  () => {
    hiddenPresence.value = []
    highlightSourceId.value = null
    hover.value = null
    mapFitted.value = true
  }
)

function togglePresence(p: HabitatPresence) {
  const idx = hiddenPresence.value.indexOf(p)
  if (idx >= 0) {
    hiddenPresence.value = hiddenPresence.value.filter(item => item !== p)
  } else {
    hiddenPresence.value = [...hiddenPresence.value, p]
  }
}

function isPresenceVisible(p: HabitatPresence): boolean {
  return !hiddenPresence.value.includes(p)
}

function onViewportPointerMove(e: PointerEvent) {
  const el = viewportEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  pointerPos.value = {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
  }
}

function onViewportPointerLeave() {
  hover.value = null
}

const tooltipStyle = computed(() => {
  const vw = viewportEl.value?.clientWidth ?? 360
  const vh = viewportEl.value?.clientHeight ?? 202
  const left = Math.min(Math.max(8, pointerPos.value.x + 12), Math.max(8, vw - 170))
  const top = Math.min(Math.max(8, pointerPos.value.y - 8), Math.max(8, vh - 46))
  return { left: `${left}px`, top: `${top}px` }
})

function formatCoord(lonLat: LonLat): string {
  const [lon, lat] = lonLat
  const latStr = `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}`
  const lonStr = `${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`
  return `${latStr} ${lonStr}`
}

const PRESENCE_LABELS: Record<HabitatPresence, string> = {
  native: 'Native range',
  reintroduced: 'Reintroduced',
  introduced: 'Introduced',
  uncertain: 'Uncertain',
  extinct: 'Historical range',
}

function zoomIn() {
  if (effectiveView.value === 'globe') globeRef.value?.zoomBy(1.5)
  else mapRef.value?.zoomBy(1.6)
}

function zoomOut() {
  if (effectiveView.value === 'globe') globeRef.value?.zoomBy(1 / 1.5)
  else mapRef.value?.zoomBy(1 / 1.6)
}

function resetView() {
  if (effectiveView.value === 'globe') {
    globeRef.value?.resetView()
  } else {
    mapRef.value?.toggleWorld()
    mapFitted.value = !mapFitted.value
  }
}

function focusPlace(lonLat: LonLat) {
  if (effectiveView.value === 'globe') {
    globeRef.value?.focusPlace(lonLat)
  } else {
    mapRef.value?.focusPlace(lonLat)
  }
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  rootEl.value?.scrollIntoView({
    block: 'nearest',
    behavior: reduced ? 'auto' : 'smooth',
  })
}

defineExpose({ focusPlace })

// Legend items
const legendItems = computed(() => {
  const r = props.state.render
  if (!r) return []
  const items: Array<{
    key: string
    presence?: HabitatPresence
    label: string
    shortLabel: string
    swatchStyle: Record<string, string>
    swatchClass: string
    interactive: boolean
  }> = []

  const canToggle = r.presences.length > 1
  const hasNative = r.presences.includes('native') || r.presences.includes('reintroduced')
  const hasIntroduced = r.presences.includes('introduced')
  const hasExtinct = r.presences.includes('extinct')
  const hasUncertain = r.presences.includes('uncertain')
  const hasSeasonal = r.components.some(c => c.season && c.season !== 'resident')
  const hasTiny = r.components.some(c => c.tiny)

  if (hasNative) {
    items.push({
      key: 'native',
      presence: r.presences.includes('native') ? 'native' : 'reintroduced',
      label: 'Native range',
      shortLabel: 'Native',
      swatchClass: 'inline-block h-2.5 w-3.5 rounded-[2px]',
      swatchStyle: {
        background: 'var(--habitat-fill-strong)',
        boxShadow: 'inset 0 0 0 1.25px var(--habitat-stroke)',
      },
      interactive: canToggle,
    })
  }
  if (hasIntroduced) {
    items.push({
      key: 'introduced',
      presence: 'introduced',
      label: 'Introduced',
      shortLabel: 'Introduced',
      swatchClass: 'inline-block h-2.5 w-3.5 rounded-[2px]',
      swatchStyle: {
        background: 'var(--habitat-fill-weak)',
        outline: '1.25px dashed var(--habitat-stroke)',
        outlineOffset: '-1.25px',
      },
      interactive: canToggle,
    })
  }
  if (hasSeasonal) {
    items.push({
      key: 'seasonal',
      label: 'Seasonal',
      shortLabel: 'Seasonal',
      swatchClass: 'inline-block h-2.5 w-3.5 rounded-[2px]',
      swatchStyle: {
        background:
          'repeating-linear-gradient(135deg, var(--habitat-fill-strong) 0 2px, transparent 2px 4px)',
        boxShadow: 'inset 0 0 0 1.25px var(--habitat-stroke)',
      },
      interactive: false,
    })
  }
  if (hasExtinct) {
    items.push({
      key: 'extinct',
      presence: 'extinct',
      label: 'Historical range',
      shortLabel: 'Historical',
      swatchClass:
        'inline-block h-2.5 w-3.5 rounded-[2px] border border-dashed border-theme-textmuted/60 bg-theme-textmuted/15',
      swatchStyle: {},
      interactive: canToggle,
    })
  }
  if (hasUncertain) {
    items.push({
      key: 'uncertain',
      presence: 'uncertain',
      label: 'Uncertain',
      shortLabel: 'Uncertain',
      swatchClass:
        'inline-block h-2.5 w-3.5 rounded-[2px] border border-dotted border-[var(--habitat-stroke)]',
      swatchStyle: { background: 'var(--habitat-fill-weak)' },
      interactive: canToggle,
    })
  }
  if (r.points.length > 0) {
    items.push({
      key: 'points',
      label: 'Occurrence records',
      shortLabel: 'Records',
      swatchClass:
        'inline-block size-2 rounded-full bg-[var(--habitat-point)] ring-1 ring-theme-background',
      swatchStyle: {},
      interactive: false,
    })
  }
  if (hasTiny) {
    items.push({
      key: 'tiny',
      label: 'Small range (enlarged)',
      shortLabel: 'Small range',
      swatchClass:
        'inline-block size-2.5 rounded-full border-[1.5px] border-[var(--habitat-stroke)]',
      swatchStyle: {},
      interactive: false,
    })
  }
  return items
})

// Stat strip
const stats = computed(() => {
  const s = props.state.summary
  if (!s) return []
  const items: Array<{ label: string; value: string }> = []

  if (s.areaKm2 != null && s.areaKm2 > 0) {
    items.push({ label: 'Range', value: formatAreaKm2(s.areaKm2) })
  }
  if (s.pointCount != null && s.pointCount > 0) {
    items.push({ label: 'Records', value: formatNumber(s.pointCount) })
  }
  const [, south, , north] = s.bbox
  if (Number.isFinite(south) && Number.isFinite(north) && south <= north) {
    const precise = Math.abs(north - south) < 1
    items.push({
      label: 'Latitudes',
      value: `${formatLatitude(south, precise)} – ${formatLatitude(north, precise)}`,
    })
  }
  const regionCount = s.regions?.length ?? s.continents?.length ?? 0
  if (regionCount > 0) {
    items.push({ label: 'Regions', value: formatNumber(regionCount) })
  }
  if (s.realm && (regionCount === 0 || contentWidth.value >= 380)) {
    const realmLabel = s.realm.charAt(0).toUpperCase() + s.realm.slice(1)
    items.push({ label: 'Realm', value: realmLabel })
  }

  return isCompact.value ? items.slice(0, 3) : items.slice(0, 4)
})

// Provenance
const methodNote = computed(() => {
  const data = props.state.data
  const s = props.state.summary
  if (!data) return ''
  if (data.provenance.method) return data.provenance.method

  const sources = data.provenance.sources
  const approx = s?.quality === 'approximate' ? ' Boundaries are approximate.' : ''

  if (sources.length === 1) {
    const only = sources[0]!
    if (only.role === 'points') {
      const n = s?.pointCount ?? only.recordCount ?? 0
      return `No expert range map yet; showing ${formatNumber(n)} occurrence records from ${only.shortLabel}.${approx}`
    }
    return `Range from ${only.shortLabel}.${approx}`
  }

  const rangeSources = sources.filter(src => src.role === 'range')
  const pointSources = sources.filter(src => src.role === 'points')
  const introSources = sources.filter(src => src.role === 'introduced')

  if (rangeSources.length > 0 && pointSources.length > 0) {
    const a = rangeSources.map(src => src.shortLabel).join(', ')
    const b = pointSources.map(src => src.shortLabel).join(', ')
    const n = s?.pointCount ?? pointSources.reduce((acc, src) => acc + (src.recordCount ?? 0), 0)
    return `Native range from ${a}; dots are occurrence records from ${b} (${formatNumber(n)} after de-duplication).${approx}`
  }

  if (rangeSources.length > 1) {
    const introPart =
      introSources.length > 0
        ? `; introduced range from ${introSources.map(src => src.shortLabel).join(', ')}`
        : ''
    return `Native range merged from ${rangeSources.length} sources (union)${introPart}.${approx}`
  }

  if (pointSources.length > 0 && rangeSources.length === 0) {
    const b = pointSources.map(src => src.shortLabel).join(', ')
    const n = s?.pointCount ?? pointSources.reduce((acc, src) => acc + (src.recordCount ?? 0), 0)
    return `No expert range map yet; showing ${formatNumber(n)} occurrence records from ${b}.${approx}`
  }

  return `Compiled from ${sources.map(src => src.shortLabel).join(', ')}.${approx}`
})

function pillDotClass(role: HabitatProvenance['role']): string {
  switch (role) {
    case 'range':
      return 'bg-[var(--habitat-stroke)]'
    case 'points':
      return 'bg-[var(--habitat-point)]'
    case 'introduced':
      return 'border border-[var(--habitat-stroke)]'
    default:
      return 'bg-theme-textmuted/50'
  }
}

const accessibleSummary = computed(() => {
  const s = props.state.summary
  const data = props.state.data
  if (!s || !data) return ''
  const story = buildHabitatStory({ summary: s, sources: data.provenance.sources })
  const text = story
    .map(tok => (typeof tok === 'string' ? tok : tok.text))
    .join('')
    .trim()
  const srcs = data.provenance.sources.map(src => src.shortLabel).join(', ')
  return srcs ? `${text} Sources: ${srcs}.` : text
})
</script>

<template>
  <div ref="rootEl">
    <!-- Loading -->
    <div v-if="state.status === 'loading' || state.status === 'idle'">
      <div
        class="relative flex min-h-[200px] max-h-[300px] items-center justify-center rounded-md"
        :class="isCompact ? 'aspect-[4/3]' : 'aspect-[16/9]'"
      >
        <div
          v-if="effectiveView === 'globe'"
          class="skeleton aspect-square h-[78%] rounded-full opacity-70"
        />
        <div v-else class="skeleton h-[70%] w-[92%] rounded-[50%] opacity-70" />
        <span
          class="absolute inset-x-0 bottom-2 flex items-center justify-center text-[11px] text-theme-textmuted"
        >
          <span class="i-carbon-earth mr-1.5 size-4 animate-pulse" aria-hidden="true" />
          Preparing range map
        </span>
      </div>
      <div class="mt-3 skeleton h-10 w-full" />
    </div>

    <!-- Empty -->
    <div
      v-else-if="state.status === 'empty'"
      class="flex items-start gap-3 rounded-md border border-dashed border-theme-border px-3 py-2.5"
    >
      <span
        class="i-carbon-earth-southeast-asia mt-0.5 size-5 shrink-0 text-theme-textmuted/60"
        aria-hidden="true"
      />
      <div class="min-w-0">
        <p class="text-[12.5px] text-theme-text">No range map for this species yet.</p>
        <p class="mt-0.5 text-[11px] leading-relaxed text-theme-textmuted">
          Distribution data is compiled from expert range maps and occurrence records; coverage is
          still growing.
          <a
            :href="`https://www.gbif.org/species/search?q=${encodeURIComponent(scientificName)}`"
            target="_blank"
            rel="noopener noreferrer"
            class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
            >Search GBIF</a
          >
        </p>
      </div>
    </div>

    <!-- Error -->
    <div
      v-else-if="state.status === 'error'"
      class="flex items-start gap-3 rounded-md border border-dashed border-theme-border px-3 py-2.5"
    >
      <span
        class="i-carbon-warning-alt mt-0.5 size-5 shrink-0 text-theme-textmuted/70"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <p class="text-[12.5px] text-theme-text">Couldn't load the range map.</p>
        <button type="button" class="n-btn mt-1.5 -ml-2 text-xs" @click="emit('retry')">
          <span class="i-carbon-renew size-3.5" aria-hidden="true" />
          Retry
        </button>
      </div>
    </div>

    <!-- Ready -->
    <figure
      v-else-if="state.status === 'ready' && state.render && state.summary && state.data"
      class="m-0"
      :aria-label="`Habitat map of ${scientificName}`"
    >
      <div
        ref="viewportEl"
        class="relative w-full min-h-[200px] max-h-[300px] select-none overflow-hidden rounded-md bg-transparent"
        :class="isCompact ? 'aspect-[4/3]' : 'aspect-[16/9]'"
        @pointermove="onViewportPointerMove"
        @pointerleave="onViewportPointerLeave"
      >
        <HabitatGlobe3D
          v-if="globeMounted"
          v-show="effectiveView === 'globe'"
          ref="globeRef"
          class="absolute inset-0 transition-opacity duration-150"
          :class="effectiveView === 'globe' ? 'opacity-100' : 'pointer-events-none opacity-0'"
          :land="land110"
          :habitat="state.render"
          :hidden-presence="hiddenPresence"
          :highlight-source-id="highlightSourceId"
          :aria-label="`Interactive 3D globe showing the range of ${scientificName}`"
          @status="onGlobeStatus"
          @hover="hover = $event"
        />

        <HabitatMap2D
          v-show="effectiveView === 'map'"
          ref="mapRef"
          class="absolute inset-0 transition-opacity duration-150"
          :class="effectiveView === 'map' ? 'opacity-100' : 'pointer-events-none opacity-0'"
          :land110="land110"
          :habitat="state.render"
          :hidden-presence="hiddenPresence"
          :highlight-source-id="highlightSourceId"
          :aria-label="`Interactive equal-area map showing the range of ${scientificName}`"
          @hover="hover = $event"
          @detail-loading="mapDetailLoading = $event"
        />

        <!-- Globe scene initializing overlay -->
        <div
          v-if="effectiveView === 'globe' && globeStatus === 'loading'"
          class="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-theme-textmuted"
        >
          <span class="i-carbon-earth mr-1.5 size-4 animate-pulse" aria-hidden="true" />
          Preparing 3D globe
        </div>

        <!-- Top-left: Globe | Map toggle -->
        <div
          role="radiogroup"
          aria-label="Habitat view"
          class="absolute left-1.5 top-1.5 z-10 inline-flex items-center gap-px rounded-md border border-theme-border bg-theme-background/80 p-px shadow-2xs backdrop-blur-sm"
          @keydown="onToggleKeydown"
        >
          <button
            type="button"
            role="radio"
            :aria-checked="effectiveView === 'globe'"
            :disabled="!webglOk"
            :title="!webglOk ? '3D globe unavailable (WebGL disabled)' : '3D globe view'"
            class="inline-flex h-5.5 items-center gap-1 rounded-[5px] px-1.5 text-[10.5px] font-medium transition-colors focus-visible:(outline-none ring-2 ring-theme-accent/30)"
            :class="[
              !webglOk
                ? 'cursor-default opacity-35 text-theme-textmuted'
                : effectiveView === 'globe'
                  ? 'cursor-pointer bg-theme-hover text-theme-text'
                  : 'cursor-pointer text-theme-textmuted hover:text-theme-text',
            ]"
            @click="switchView('globe')"
          >
            <span class="i-carbon-earth size-3.5" aria-hidden="true" />
            <span v-if="!isCompact">Globe</span>
          </button>
          <button
            type="button"
            role="radio"
            :aria-checked="effectiveView === 'map'"
            title="2D Equal Earth map"
            class="inline-flex h-5.5 cursor-pointer items-center gap-1 rounded-[5px] px-1.5 text-[10.5px] font-medium transition-colors focus-visible:(outline-none ring-2 ring-theme-accent/30)"
            :class="
              effectiveView === 'map'
                ? 'bg-theme-hover text-theme-text'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="switchView('map')"
          >
            <span class="i-carbon-map size-3.5" aria-hidden="true" />
            <span v-if="!isCompact">Map</span>
          </button>
        </div>

        <!-- Top-right: zoom & reset controls -->
        <div class="absolute right-1.5 top-1.5 z-10 flex items-center gap-0.5">
          <button
            type="button"
            class="inline-flex size-6 cursor-pointer items-center justify-center rounded text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text focus-visible:(outline-none ring-2 ring-theme-accent/30) disabled:opacity-35"
            title="Zoom out"
            aria-label="Zoom out"
            @click="zoomOut"
          >
            <span class="i-carbon-subtract size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="inline-flex size-6 cursor-pointer items-center justify-center rounded text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text focus-visible:(outline-none ring-2 ring-theme-accent/30) disabled:opacity-35"
            title="Zoom in"
            aria-label="Zoom in"
            @click="zoomIn"
          >
            <span class="i-carbon-add size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="inline-flex size-6 cursor-pointer items-center justify-center rounded text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text focus-visible:(outline-none ring-2 ring-theme-accent/30)"
            :title="
              effectiveView === 'map' && mapFitted
                ? 'Show whole world (or double-click)'
                : 'Fit to range (or double-click)'
            "
            :aria-label="effectiveView === 'map' && mapFitted ? 'Show whole world' : 'Fit to range'"
            @click="resetView"
          >
            <span class="i-carbon-center-to-fit size-3.5" aria-hidden="true" />
          </button>
        </div>

        <!-- Bottom-left hint -->
        <div
          class="pointer-events-none absolute bottom-1.5 left-2 flex items-center gap-1 text-[9px] text-theme-textmuted/70"
        >
          <template v-if="effectiveView === 'map' && mapDetailLoading">
            <span class="i-carbon-circle-dash size-3 animate-spin" aria-hidden="true" />
            <span>Loading detail</span>
          </template>
          <template v-else-if="effectiveView === 'globe'">
            <span>Drag to rotate</span>
          </template>
          <template v-else>
            <span>{{ isCompact ? 'Pinch to zoom' : 'Drag to pan · ⌘/Ctrl + scroll to zoom' }}</span>
          </template>
        </div>

        <!-- Bottom-right coordinate readout -->
        <div
          v-if="hover && !isCompact"
          class="pointer-events-none absolute bottom-1.5 right-2 text-[9px] tabular-nums text-theme-textmuted/70"
        >
          {{ formatCoord(hover.lonLat) }}
        </div>

        <!-- Hover tooltip -->
        <div
          v-if="hover"
          class="pointer-events-none absolute z-20 max-w-[180px] rounded border border-theme-border bg-theme-background/90 px-1.5 py-1 text-[10.5px] shadow-2xs backdrop-blur-sm"
          :style="tooltipStyle"
        >
          <p class="truncate font-medium text-theme-text">
            {{ hover.name || PRESENCE_LABELS[hover.presence] }}
          </p>
          <p class="truncate text-theme-textmuted">
            {{
              [
                PRESENCE_LABELS[hover.presence],
                hover.season && hover.season !== 'resident' ? hover.season : null,
                hover.year,
                hover.sourceLabel,
              ]
                .filter(Boolean)
                .join(' · ')
            }}
          </p>
        </div>
      </div>

      <!-- Legend row -->
      <div
        v-if="legendItems.length"
        class="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[10.5px] text-theme-textmuted"
      >
        <template v-for="item in legendItems" :key="item.key">
          <button
            v-if="item.interactive && item.presence"
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 transition-colors hover:text-theme-text focus-visible:(outline-none ring-2 ring-theme-accent/30)"
            :class="
              !isPresenceVisible(item.presence) &&
              'opacity-40 line-through decoration-theme-textmuted/40'
            "
            :aria-pressed="isPresenceVisible(item.presence)"
            @click="togglePresence(item.presence)"
          >
            <span :class="item.swatchClass" :style="item.swatchStyle" aria-hidden="true" />
            <span>{{ isCompact ? item.shortLabel : item.label }}</span>
          </button>
          <span v-else class="inline-flex items-center gap-1.5">
            <span :class="item.swatchClass" :style="item.swatchStyle" aria-hidden="true" />
            <span>{{ isCompact ? item.shortLabel : item.label }}</span>
          </span>
        </template>
      </div>

      <!-- WebGL fallback notice -->
      <p v-if="!webglOk" class="mt-1.5 text-[10px] text-theme-textmuted/80">
        3D globe unavailable (WebGL disabled). Showing the flat map.
      </p>

      <!-- Stat strip -->
      <dl
        v-if="stats.length"
        class="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-y border-theme-border py-3"
      >
        <div v-for="stat in stats" :key="stat.label" class="min-w-0">
          <dt>
            <button
              type="button"
              class="cursor-pointer truncate text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted transition-colors hover:text-theme-text"
              title="About species range & distribution"
              @click="emit('select-glossary', 'species-range')"
            >
              {{ stat.label }}
            </button>
          </dt>
          <dd class="mt-0.5 truncate text-[15px] font-semibold tabular-nums text-theme-text">
            {{ stat.value }}
          </dd>
        </div>
      </dl>

      <!-- Provenance footer -->
      <div class="mt-3 text-[11px] leading-relaxed text-theme-textmuted">
        <div
          v-if="state.data.provenance.sources.length"
          class="flex flex-wrap items-center gap-1.5"
        >
          <span class="text-theme-textmuted/60">Sources</span>
          <a
            v-for="src in state.data.provenance.sources"
            :key="src.sourceId"
            :href="src.sourceUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex max-w-full items-center gap-1 rounded-full border border-theme-border px-1.5 py-px text-[10px] text-theme-textmuted transition-colors hover:border-theme-textmuted/50 hover:text-theme-text focus-visible:(outline-none ring-2 ring-theme-accent/30)"
            :title="`${src.citation} — ${src.license}. Retrieved ${src.fetchedAt}. ${src.granularity}`"
            @mouseenter="highlightSourceId = src.sourceId"
            @focus="highlightSourceId = src.sourceId"
            @mouseleave="highlightSourceId = null"
            @blur="highlightSourceId = null"
          >
            <span class="size-1.5 shrink-0 rounded-full" :class="pillDotClass(src.role)" />
            <span class="truncate">
              {{ src.shortLabel
              }}{{ src.recordCount != null ? ` · ${formatNumber(src.recordCount)}` : '' }}
            </span>
          </a>
        </div>
        <p v-if="methodNote" class="mt-1.5">{{ methodNote }}</p>
        <p class="mt-1 text-[9.5px] text-theme-textmuted/60">
          <template v-if="basemapFailed">Basemap unavailable.</template>
          <template v-else>
            Basemap:
            <a
              href="https://www.naturalearthdata.com/"
              target="_blank"
              rel="noopener noreferrer"
              class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
              >Natural Earth</a
            >
            (public domain) via world-atlas.
          </template>
        </p>
      </div>

      <p class="sr-only">{{ accessibleSummary }}</p>
    </figure>
  </div>
</template>
