<script setup lang="ts">
import { computed } from '#imports'
import { useGlossary } from '~/composables/useGlossary'
import { useTimelineLevels, type TimelineLevelKey } from '~/composables/useTimelineLevels'
import { formatHumanYears, formatHumanYearsAgo } from '~/utils/format'
import { GEO_EONS, GEO_ERAS, GEO_PERIODS, type GeoSpan } from '~/utils/geology'
import type { GeoSpanSelection } from '#shared/types/genomes'

const ROOT_AGE_MYA = 4200

const props = defineProps<{
  ageMya: number | null | undefined
  branchLengthMya: number | null | undefined
  hidePostSegment?: boolean
  interactiveGeo?: boolean
  activeGeoLabel?: string | null
}>()

const emit = defineEmits<{
  'select-geo': [span: GeoSpanSelection]
}>()

const { levels, activeCount, toggleLevel } = useTimelineLevels()
const { openGlossary } = useGlossary()

const LEVEL_OPTIONS: { key: TimelineLevelKey; label: string }[] = [
  { key: 'periods', label: 'Periods' },
  { key: 'eras', label: 'Eras' },
  { key: 'eons', label: 'Eons' },
]

const visibleGeoRows = computed(() => {
  const rows: { kind: 'Period' | 'Era' | 'Eon'; spans: GeoSpan[] }[] = []
  if (levels.value.periods) rows.push({ kind: 'Period', spans: GEO_PERIODS })
  if (levels.value.eras) rows.push({ kind: 'Era', spans: GEO_ERAS })
  if (levels.value.eons) rows.push({ kind: 'Eon', spans: GEO_EONS })
  return rows
})

function spanPctStyle(span: GeoSpan) {
  const left = ((ROOT_AGE_MYA - span.startMya) / ROOT_AGE_MYA) * 100
  const width = ((span.startMya - span.endMya) / ROOT_AGE_MYA) * 100
  return {
    left: `${left}%`,
    width: `${width}%`,
    backgroundColor: span.color,
  }
}

function selectSpan(span: GeoSpan, kind: 'Period' | 'Era' | 'Eon') {
  emit('select-geo', {
    label: span.label,
    kind,
    startMya: span.startMya,
    endMya: span.endMya,
    color: span.color,
    wikipediaTitle: span.label,
  })
}

const timeline = computed(() => {
  if (props.ageMya == null && props.branchLengthMya == null) return null
  const total = ROOT_AGE_MYA
  const nodeAge = Math.max(0, Math.min(total, props.ageMya ?? 0))
  const branchLen = Math.max(0, props.branchLengthMya ?? 0)
  const parentAge = Math.max(nodeAge, Math.min(total, nodeAge + branchLen))
  const leftPct = ((total - parentAge) / total) * 100
  const spanPct = ((parentAge - nodeAge) / total) * 100
  const splitPct = ((total - nodeAge) / total) * 100
  const branchMidX = Math.min(264, Math.max(4, ((leftPct + spanPct / 2) / 100) * 268))
  const splitMidX = Math.min(265, Math.max(4, ((splitPct + (100 - splitPct) / 2) / 100) * 268))
  const grayMidX = Math.min(240, Math.max(12, (leftPct / 2 / 100) * 268))
  const grayYears = Math.max(0, total - parentAge)

  return {
    leftPct,
    spanPct,
    splitPct,
    branchMidX,
    splitMidX,
    grayMidX,
    grayYears,
    grayLabel: formatHumanYears(grayYears),
    branchLabel: formatHumanYears(branchLen),
    branchStartAgo: formatHumanYearsAgo(parentAge),
    branchRangeAgo:
      nodeAge <= 0.0001
        ? `${formatHumanYears(parentAge)} ago – Today`
        : `${formatHumanYears(parentAge)} – ${formatHumanYearsAgo(nodeAge)}`,
    splitLabel: formatHumanYears(nodeAge),
    splitStartAgo: formatHumanYearsAgo(nodeAge),
  }
})
</script>

<template>
  <div v-if="timeline" class="text-[11px] tabular-nums">
    <div class="flex items-start justify-between gap-2 text-[10.5px] leading-tight">
      <div class="text-[#2383e2] dark:text-[#4ea1f3]">
        <div class="font-semibold">
          {{ hidePostSegment ? timeline.branchRangeAgo : timeline.branchStartAgo }}
        </div>
        <div class="text-[9.5px] font-normal opacity-65">
          {{ timeline.branchLabel }}
        </div>
      </div>
      <div v-if="!hidePostSegment" class="text-right text-[#6366f1] dark:text-[#818cf8]">
        <div class="font-semibold">{{ timeline.splitStartAgo }}</div>
        <div class="text-[9.5px] font-normal opacity-65">
          {{ timeline.splitLabel }}
        </div>
      </div>
    </div>

    <!-- Smooth Bezier leader line from label to blue bar segment -->
    <svg viewBox="0 0 268 12" class="block h-3 w-full overflow-visible" preserveAspectRatio="none">
      <path
        :d="`M 36 1 C 36 7, ${timeline.branchMidX} 6, ${timeline.branchMidX} 12`"
        fill="none"
        stroke="#2383e2"
        stroke-width="1.2"
        stroke-opacity="0.85"
        vector-effect="non-scaling-stroke"
      />
    </svg>

    <div class="relative h-2 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15">
      <!-- Branch / span segment -->
      <div
        class="absolute inset-y-0 bg-[#2383e2]"
        :style="{
          left: `${timeline.leftPct}%`,
          width: `max(3px, ${timeline.spanPct}%)`,
        }"
      />
      <!-- Clade existence after split (hidden for geological Era/Eon spans) -->
      <div
        v-if="!hidePostSegment"
        class="absolute inset-y-0 bg-[#6366f1]/75"
        :style="{
          left: `${timeline.splitPct}%`,
          right: '0%',
        }"
      />
    </div>

    <div class="mt-1 flex justify-between text-[9.5px] text-theme-textmuted">
      <span>{{ timeline.grayYears > 0 ? timeline.grayLabel : '4.20 billion years ago' }}</span>
      <span>Today</span>
    </div>

    <!-- Clickable geological timescale bars (configurable: Periods / Eras / Eons) -->
    <div v-if="interactiveGeo" class="mt-2.5">
      <div class="space-y-0.5">
        <div
          v-for="(row, rowIdx) in visibleGeoRows"
          :key="row.kind"
          class="relative h-3.5 w-full overflow-hidden"
          :class="[
            rowIdx === 0 ? 'rounded-t' : '',
            rowIdx === visibleGeoRows.length - 1 ? 'rounded-b' : '',
          ]"
        >
          <button
            v-for="span in row.spans"
            :key="`nav-${row.kind}-${span.label}`"
            type="button"
            class="absolute inset-y-0 flex cursor-pointer items-center justify-center border-r border-theme-background/70 text-[8.5px] font-medium leading-none transition-opacity last:border-r-0 hover:opacity-90"
            :class="[
              span.darkText ? 'text-[#1f2937]' : 'text-white',
              activeGeoLabel === span.label ? 'z-10 ring-1 ring-inset ring-theme-text' : '',
            ]"
            :style="spanPctStyle(span)"
            :title="`${span.label} ${row.kind} (${formatHumanYearsAgo(span.startMya)} – ${formatHumanYearsAgo(span.endMya)})`"
            @click="selectSpan(span, row.kind)"
          >
            <span v-if="span.startMya - span.endMya >= 220" class="truncate px-0.5">
              {{ span.startMya - span.endMya >= 600 ? span.label : span.shortLabel }}
            </span>
          </button>
        </div>
      </div>

      <div class="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-theme-textmuted">
        <button
          type="button"
          class="cursor-pointer transition-colors hover:text-theme-text hover:underline"
          title="About Geologic Timescale"
          @click="openGlossary('geologic-timescale')"
        >
          Geologic Timescale
        </button>
        <div class="flex items-center gap-0.5 rounded bg-theme-surface p-0.5">
          <button
            v-for="opt in LEVEL_OPTIONS"
            :key="opt.key"
            type="button"
            class="cursor-pointer rounded px-1.5 py-0.5 leading-none transition-colors"
            :class="[
              levels[opt.key]
                ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                : 'text-theme-textmuted hover:text-theme-text',
              levels[opt.key] && activeCount === 1 ? 'opacity-90' : '',
            ]"
            :aria-pressed="levels[opt.key]"
            :title="
              levels[opt.key] && activeCount === 1
                ? 'At least one timescale level must stay visible'
                : `Toggle ${opt.label}`
            "
            @click="toggleLevel(opt.key)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
