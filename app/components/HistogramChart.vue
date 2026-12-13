<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, useSlots } from '#imports'
import { useElementSize } from '@vueuse/core'
import { useGlossary } from '~/composables/useGlossary'
import { formatNumber } from '~/utils/format'
import type { GlossaryTermId } from '~/utils/glossary'
import type { HistogramBin, HistogramData, HistogramRange } from '#shared/types/genomes'

const props = withDefaults(
  defineProps<{
    emoji?: string
    title: string
    description?: string
    data: HistogramData | null | undefined
    formatStat: (value: number | null) => string
    barClass?: string
    endTickLabel?: string
    loading?: boolean
    infoTitle?: string
    infoText?: string
    compact?: boolean
    showMedian?: boolean
    selectable?: boolean
    selectedRanges?: HistogramRange[]
    glossaryTerm?: GlossaryTermId
    /** Drop the card frame (border, padding) for use inside editorial flow. */
    bare?: boolean
  }>(),
  {
    emoji: undefined,
    description: undefined,
    barClass: 'text-[#2383e2] dark:text-[#4ea1f3]',
    endTickLabel: undefined,
    loading: false,
    infoTitle: undefined,
    infoText: undefined,
    compact: false,
    showMedian: true,
    selectable: false,
    selectedRanges: () => [],
    glossaryTerm: undefined,
    bare: false,
  }
)

const { openGlossary } = useGlossary()

const emit = defineEmits<{
  'update:selectedRanges': [ranges: HistogramRange[]]
}>()

const slots = useSlots()
const gradientId = `hist-grad-${useId()}`

// Geometry is computed in real pixels (measured container width) so rounded corners,
// strokes and labels never distort, regardless of card width.
const plotEl = ref<HTMLElement | null>(null)
const { width: measuredWidth } = useElementSize(plotEl)

const svgW = computed(() =>
  measuredWidth.value > 0 ? measuredWidth.value : props.compact ? 260 : 560
)
const svgH = computed(() => (props.compact ? 76 : 188))
const padL = computed(() => (props.compact ? 0 : 6))
const padR = computed(() => (props.compact ? 0 : 10))
const padT = computed(() => (props.compact ? 4 : 18))
const padB = computed(() => (props.compact ? 1 : 24))
const plotW = computed(() => Math.max(1, svgW.value - padL.value - padR.value))
const plotH = computed(() => Math.max(1, svgH.value - padT.value - padB.value))
const baseY = computed(() => padT.value + plotH.value)

const hoveredIndex = ref<number | null>(null)
const infoOpen = ref(false)
const dragStartIdx = ref<number | null>(null)
const dragEndIdx = ref<number | null>(null)

function isBinInRanges(bin: HistogramBin, ranges: HistogramRange[]): boolean {
  const mid = (bin.min + bin.max) / 2
  return ranges.some(r => mid >= r.min && mid <= r.max)
}

function isBinHighlighted(index: number): boolean {
  const bin = bins.value[index]
  if (!bin) return false
  if (dragStartIdx.value !== null && dragEndIdx.value !== null) {
    const lo = Math.min(dragStartIdx.value, dragEndIdx.value)
    const hi = Math.max(dragStartIdx.value, dragEndIdx.value)
    if (index >= lo && index <= hi) return true
  }
  return isBinInRanges(bin, props.selectedRanges)
}

const hasActiveSelection = computed(
  () => props.selectedRanges.length > 0 || dragStartIdx.value !== null
)

function startDrag(index: number) {
  if (!props.selectable || !bins.value.length) return
  dragStartIdx.value = index
  dragEndIdx.value = index
  window.addEventListener('pointerup', finishDrag, { once: true })
}

function moveDrag(index: number) {
  hoveredIndex.value = index
  if (dragStartIdx.value !== null) {
    dragEndIdx.value = index
  }
}

function finishDrag() {
  if (dragStartIdx.value === null || dragEndIdx.value === null) {
    dragStartIdx.value = null
    dragEndIdx.value = null
    return
  }
  const lo = Math.min(dragStartIdx.value, dragEndIdx.value)
  const hi = Math.max(dragStartIdx.value, dragEndIdx.value)
  dragStartIdx.value = null
  dragEndIdx.value = null

  const loBin = bins.value[lo]
  const hiBin = bins.value[hi]
  if (!loBin || !hiBin) return

  // Single-bin click on an already-selected exact bin toggles it off
  if (lo === hi) {
    const existingIdx = props.selectedRanges.findIndex(
      r => Math.abs(r.min - loBin.min) < 1e-9 && Math.abs(r.max - hiBin.max) < 1e-9
    )
    if (existingIdx >= 0) {
      const next = props.selectedRanges.filter((_, i) => i !== existingIdx)
      emit('update:selectedRanges', next)
      return
    }
  }

  const label =
    lo === hi ? loBin.label : `${props.formatStat(loBin.min)} – ${props.formatStat(hiBin.max)}`
  const nextRange: HistogramRange = { min: loBin.min, max: hiBin.max, label }
  emit('update:selectedRanges', [...props.selectedRanges, nextRange])
}

function removeRange(idx: number) {
  emit(
    'update:selectedRanges',
    props.selectedRanges.filter((_, i) => i !== idx)
  )
}

function clearRanges() {
  emit('update:selectedRanges', [])
}

onBeforeUnmount(() => {
  window.removeEventListener('pointerup', finishDrag)
})

const bins = computed(() => props.data?.bins ?? [])
const totalCount = computed(() => props.data?.stats.count ?? 0)
const maxCount = computed(() => {
  let max = 0
  for (const bin of bins.value) {
    if (bin.count > max) max = bin.count
  }
  return Math.max(max, 1)
})

const barStep = computed(() => (bins.value.length ? plotW.value / bins.value.length : plotW.value))
const barGap = computed(() => {
  const gap = props.compact ? 1.5 : 2.5
  return Math.min(gap, barStep.value * 0.3)
})
const barWidth = computed(() => Math.max(1, barStep.value - barGap.value))

function barX(index: number): number {
  return padL.value + index * barStep.value + barGap.value / 2
}

function barHeight(count: number): number {
  if (count <= 0) return 0
  return Math.max(props.compact ? 1.5 : 2, (count / maxCount.value) * plotH.value)
}

function barPath(index: number, count: number): string {
  const x = barX(index)
  const w = barWidth.value
  const h = barHeight(count)
  const y = baseY.value - h
  const r = Math.min(props.compact ? 2 : 3, w / 2, h)
  return [
    `M${x},${baseY.value}`,
    `L${x},${y + r}`,
    `Q${x},${y} ${x + r},${y}`,
    `L${x + w - r},${y}`,
    `Q${x + w},${y} ${x + w},${y + r}`,
    `L${x + w},${baseY.value}`,
    'Z',
  ].join(' ')
}

const gridFractions = computed(() => (props.compact ? [0.5] : [0.25, 0.5, 0.75, 1]))

const medianX = computed<number | null>(() => {
  const median = props.data?.stats.median
  const list = bins.value
  if (!props.showMedian || median == null || !list.length || totalCount.value === 0) return null
  let idx = list.findIndex(b => median >= b.min && median < b.max)
  if (idx < 0) idx = median < list[0]!.min ? 0 : list.length - 1
  const bin = list[idx]!
  let frac: number
  if (props.data?.scale === 'log10' && bin.min > 0 && median > 0) {
    frac = (Math.log10(median) - Math.log10(bin.min)) / (Math.log10(bin.max) - Math.log10(bin.min))
  } else {
    frac = (median - bin.min) / (bin.max - bin.min)
  }
  frac = Math.min(1, Math.max(0, Number.isFinite(frac) ? frac : 0.5))
  return padL.value + (idx + frac) * barStep.value
})

const hoveredBin = computed<HistogramBin | null>(() => {
  if (hoveredIndex.value == null) return null
  return bins.value[hoveredIndex.value] ?? null
})

const tooltipStyle = computed(() => {
  if (hoveredIndex.value == null || !hoveredBin.value) return {}
  const centerPx = padL.value + (hoveredIndex.value + 0.5) * barStep.value
  if (props.compact) {
    // Compact cards: float the tooltip just above the card so it never hides the bars.
    const half = 70
    const left = Math.min(Math.max(centerPx, half - 10), svgW.value - half + 10)
    return { left: `${left + 10}px`, top: '-6px' }
  }
  const pct = (centerPx / svgW.value) * 100
  const clamped = Math.min(86, Math.max(14, pct))
  const top = baseY.value - barHeight(hoveredBin.value.count) - 8
  return { left: `${clamped}%`, top: `${Math.max(0, top)}px` }
})

function formatBinPct(count: number): string {
  const total = totalCount.value
  if (!total) return '0.0%'
  const pct = (count / total) * 100
  if (pct > 0 && pct < 0.1) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

const statItems = computed(() => {
  const s = props.data?.stats
  return [
    { label: 'Count', value: s ? formatNumber(s.count) : '—', median: false },
    { label: 'Min', value: props.formatStat(s?.min ?? null), median: false },
    { label: 'Median', value: props.formatStat(s?.median ?? null), median: true },
    { label: 'Max', value: props.formatStat(s?.max ?? null), median: false },
  ]
})

const medianText = computed(() => props.formatStat(props.data?.stats.median ?? null))

const firstTickLabel = computed(() => bins.value.find(b => b.tickLabel)?.tickLabel ?? '')
const isEmpty = computed(() => bins.value.length > 0 && totalCount.value === 0)
const hasActions = computed(() => Boolean(slots['header-actions']))
</script>

<template>
  <section
    class="group/hist relative flex flex-col"
    :class="[
      bare ? '' : 'n-card transition-shadow hover:shadow-sm',
      bare ? '' : compact ? 'px-2.5 pb-1.5 pt-2' : 'p-4',
    ]"
  >
    <!-- Floating tooltip -->
    <div
      v-if="hoveredBin && compact"
      class="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-theme-border bg-theme-background/95 px-2.5 py-1.5 text-xs shadow-md backdrop-blur-sm"
      :style="tooltipStyle"
      role="tooltip"
    >
      <div class="flex items-center gap-1.5 font-medium text-theme-text">
        <span class="inline-block size-2 rounded-xs bg-current" :class="barClass" />
        {{ hoveredBin.label }}
      </div>
      <div class="mt-0.5 flex items-center gap-1.5 tabular-nums text-theme-textmuted">
        <span class="text-theme-text">
          <template v-if="hoveredBin.selectedCount != null">
            {{ formatNumber(hoveredBin.selectedCount) }} / {{ formatNumber(hoveredBin.count) }}
          </template>
          <template v-else>{{ formatNumber(hoveredBin.count) }}</template>
        </span>
        <span>species</span>
        <span class="text-theme-textmuted/50">·</span>
        <span>{{ formatBinPct(hoveredBin.count) }}</span>
      </div>
    </div>

    <!-- Header -->
    <div
      class="flex items-start justify-between"
      :class="compact ? 'min-h-4 gap-1.5' : 'flex-wrap gap-2'"
    >
      <div class="min-w-0 flex-1">
        <div class="relative flex min-w-0 items-center" :class="compact ? 'gap-1' : 'gap-2'">
          <button
            v-if="glossaryTerm"
            type="button"
            class="cursor-pointer truncate text-left leading-snug transition-colors hover:text-theme-text hover:underline"
            :class="
              compact ? 'text-xs font-medium text-theme-textmuted' : 'font-medium text-theme-text'
            "
            :title="compact ? (description ? `${title}: ${description}` : title) : `About ${title}`"
            @click="openGlossary(glossaryTerm)"
          >
            {{ title }}
          </button>
          <h2
            v-else
            class="truncate leading-snug"
            :class="
              compact ? 'text-xs font-medium text-theme-textmuted' : 'font-medium text-theme-text'
            "
            :title="compact ? (description ? `${title}: ${description}` : title) : undefined"
          >
            {{ title }}
          </h2>
          <button
            v-if="infoText && !compact"
            type="button"
            class="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text"
            :aria-expanded="infoOpen"
            :aria-label="`About ${title}`"
            @click="infoOpen = !infoOpen"
          >
            <span class="i-carbon-information size-3.5" aria-hidden="true" />
          </button>

          <div
            v-if="infoOpen && infoText && !compact"
            class="absolute left-0 top-full z-30 mt-2 w-72 rounded-lg border border-theme-border bg-theme-background p-3 text-xs leading-relaxed text-theme-text shadow-lg sm:w-80"
            role="dialog"
            :aria-label="infoTitle ?? title"
          >
            <div class="mb-1 flex items-center justify-between gap-2">
              <span class="font-medium text-theme-text">{{ infoTitle ?? title }}</span>
              <button
                type="button"
                class="inline-flex cursor-pointer items-center rounded p-0.5 text-theme-textmuted hover:bg-theme-hover hover:text-theme-text"
                aria-label="Close"
                @click="infoOpen = false"
              >
                <span class="i-carbon-close size-3.5" aria-hidden="true" />
              </button>
            </div>
            <p class="text-theme-textmuted">{{ infoText }}</p>
          </div>
        </div>
        <p v-if="description && !compact" class="mt-0.5 text-xs text-theme-textmuted">
          {{ description }}
        </p>
      </div>
      <slot v-if="!compact" name="header-actions" />
      <div v-if="compact" class="flex shrink-0 items-center gap-1.5">
        <span
          class="text-xs font-medium tabular-nums text-theme-text"
          :title="`Median ${medianText}`"
        >
          <span class="font-normal text-theme-textmuted">Median</span> {{ medianText }}
        </span>
      </div>
    </div>

    <!-- Summary stat pills (full mode) -->
    <div v-if="!compact" class="mt-3 flex flex-wrap gap-1.5">
      <div
        v-for="item in statItems"
        :key="item.label"
        class="inline-flex items-center gap-1.5 rounded-md bg-theme-surface px-2 py-0.5 text-xs"
      >
        <span
          v-if="item.median && showMedian"
          class="inline-block h-3 w-0 border-l border-dashed border-theme-textmuted"
          aria-hidden="true"
        />
        <span class="text-theme-textmuted">{{ item.label }}</span>
        <span class="font-medium tabular-nums text-theme-text">{{ item.value }}</span>
      </div>
    </div>

    <!-- Chart -->
    <div
      ref="plotEl"
      class="relative select-none transition-opacity"
      :class="[compact ? 'mt-1' : 'mt-3', { 'opacity-60': loading }]"
    >
      <!-- Floating tooltip -->
      <div
        v-if="hoveredBin && !compact"
        class="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-theme-border bg-theme-background/95 px-2.5 py-1.5 text-xs shadow-md backdrop-blur-sm"
        :style="tooltipStyle"
        role="tooltip"
      >
        <div class="flex items-center gap-1.5 font-medium text-theme-text">
          <span class="inline-block size-2 rounded-xs bg-current" :class="barClass" />
          {{ hoveredBin.label }}
        </div>
        <div class="mt-0.5 flex items-center gap-1.5 tabular-nums text-theme-textmuted">
          <span class="text-theme-text">{{ formatNumber(hoveredBin.count) }}</span>
          <span>species</span>
          <span class="text-theme-textmuted/50">·</span>
          <span>{{ formatBinPct(hoveredBin.count) }}</span>
        </div>
      </div>

      <svg
        v-if="bins.length"
        :viewBox="`0 0 ${svgW} ${svgH}`"
        :width="svgW"
        :height="svgH"
        class="block w-full overflow-visible"
        :class="barClass"
        role="img"
        :aria-label="`${title} histogram`"
        @mouseleave="hoveredIndex = null"
      >
        <defs>
          <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="currentColor" stop-opacity="1" />
            <stop offset="100%" stop-color="currentColor" stop-opacity="0.55" />
          </linearGradient>
        </defs>

        <!-- Horizontal gridlines -->
        <line
          v-for="frac in gridFractions"
          :key="frac"
          :x1="padL"
          :x2="svgW - padR"
          :y1="baseY - plotH * frac"
          :y2="baseY - plotH * frac"
          stroke="currentColor"
          class="text-theme-border"
          stroke-width="1"
          stroke-opacity="0.7"
          shape-rendering="crispEdges"
        />

        <!-- Bars (with active selection & partial-filled subset counts) -->
        <g v-for="(bin, i) in bins" :key="i">
          <rect
            v-if="selectable && isBinHighlighted(i)"
            :x="padL + i * barStep"
            :y="padT"
            :width="barStep"
            :height="plotH"
            fill="currentColor"
            fill-opacity="0.12"
            class="pointer-events-none"
          />
          <template v-if="bin.count > 0">
            <!-- Base bar (faded when partial selection is active across histograms) -->
            <path
              :d="barPath(i, bin.count)"
              :fill="`url(#${gradientId})`"
              class="pointer-events-none transition-opacity duration-150"
              :opacity="
                bin.selectedCount != null
                  ? hoveredIndex === i
                    ? 0.45
                    : 0.22
                  : hasActiveSelection
                    ? isBinHighlighted(i)
                      ? 1
                      : hoveredIndex === i
                        ? 0.65
                        : 0.25
                    : hoveredIndex === null
                      ? 0.9
                      : hoveredIndex === i
                        ? 1
                        : 0.32
              "
            />
            <!-- Partial filled inner bar showing matching subset count -->
            <path
              v-if="bin.selectedCount != null && bin.selectedCount > 0"
              :d="barPath(i, bin.selectedCount)"
              :fill="`url(#${gradientId})`"
              class="pointer-events-none transition-opacity duration-150"
              :opacity="hoveredIndex === null ? 0.95 : hoveredIndex === i ? 1 : 0.85"
            />
          </template>
          <rect
            v-else
            :x="barX(i)"
            :y="baseY - 1"
            :width="barWidth"
            height="1"
            fill="currentColor"
            class="pointer-events-none text-theme-border"
          />
        </g>

        <!-- Baseline -->
        <line
          :x1="padL"
          :x2="svgW - padR"
          :y1="baseY + 0.5"
          :y2="baseY + 0.5"
          stroke="currentColor"
          class="text-theme-border"
          stroke-width="1"
          shape-rendering="crispEdges"
        />

        <!-- Median indicator -->
        <g v-if="medianX !== null" class="pointer-events-none text-theme-text">
          <line
            :x1="medianX"
            :x2="medianX"
            :y1="compact ? padT - 2 : padT - 6"
            :y2="baseY"
            stroke="currentColor"
            stroke-width="1"
            stroke-dasharray="3 3"
            stroke-opacity="0.55"
          />
          <text
            v-if="!compact"
            :x="medianX"
            :y="padT - 9"
            :text-anchor="medianX > svgW - 60 ? 'end' : medianX < 60 ? 'start' : 'middle'"
            fill="currentColor"
            fill-opacity="0.65"
            class="text-[10px] font-medium"
          >
            median
          </text>
        </g>

        <!-- Full-height hover/drag hit targets (on top so median line never blocks interaction) -->
        <rect
          v-for="(_, i) in bins"
          :key="`hit-${i}`"
          :x="padL + i * barStep"
          :y="0"
          :width="barStep"
          :height="baseY"
          fill="transparent"
          :class="selectable ? 'cursor-pointer' : 'cursor-crosshair'"
          @mouseenter="moveDrag(i)"
          @pointerdown.prevent="startDrag(i)"
        />

        <!-- X-axis tick labels (full mode) -->
        <template v-if="!compact">
          <template v-for="(bin, i) in bins" :key="`tick-${i}`">
            <text
              v-if="bin.tickLabel"
              :x="padL + i * barStep"
              :y="svgH - 6"
              :text-anchor="i === 0 ? 'start' : 'middle'"
              fill="currentColor"
              class="pointer-events-none text-[10px] tabular-nums text-theme-textmuted"
            >
              {{ bin.tickLabel }}
            </text>
          </template>
          <text
            v-if="endTickLabel"
            :x="svgW - padR"
            :y="svgH - 6"
            text-anchor="end"
            fill="currentColor"
            class="pointer-events-none text-[10px] tabular-nums text-theme-textmuted"
          >
            {{ endTickLabel }}
          </text>
        </template>
      </svg>

      <div v-else class="skeleton w-full" :class="compact ? 'h-[76px]' : 'h-[188px]'" />

      <div
        v-if="isEmpty"
        class="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-theme-textmuted"
      >
        No data
      </div>
    </div>

    <!-- Compact axis row -->
    <div
      v-if="compact"
      class="mt-0.5 flex items-center justify-between gap-1 text-[9.5px] leading-none tabular-nums text-theme-textmuted"
    >
      <span>{{ firstTickLabel }}</span>
      <slot v-if="hasActions" name="header-actions" />
      <span>{{ endTickLabel }}</span>
    </div>

    <!-- Active selection chips -->
    <div
      v-if="selectable && selectedRanges.length > 0"
      class="mt-1.5 flex items-center justify-between gap-1.5"
    >
      <div class="flex flex-wrap gap-1">
        <button
          v-for="(range, rIdx) in selectedRanges"
          :key="`${range.min}-${range.max}-${rIdx}`"
          type="button"
          class="inline-flex cursor-pointer items-center gap-1 rounded bg-[#2383e2]/12 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[#2383e2] hover:bg-[#2383e2]/20 dark:text-[#4ea1f3]"
          title="Click to remove range"
          @click="removeRange(rIdx)"
        >
          <span>{{ range.label ?? `${formatStat(range.min)} – ${formatStat(range.max)}` }}</span>
          <span class="i-mdi-close text-[10px]" aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        class="ml-auto shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium text-[#2383e2] hover:bg-[#2383e2]/10 dark:text-[#4ea1f3]"
        @click="clearRanges"
      >
        Clear
      </button>
    </div>
  </section>
</template>
