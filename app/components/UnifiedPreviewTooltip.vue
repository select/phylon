<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from '#imports'
import EvolutionaryTimeline from '~/components/EvolutionaryTimeline.vue'
import GenomeSizeBar from '~/components/GenomeSizeBar.vue'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { useWikipediaSummary } from '~/composables/useWikipediaSummary'
import { formatGtC } from '~/utils/biomass'
import { formatGenomeSize, formatPhysicalLength } from '~/utils/format'
import { SPECIES_BIOMASS_MAX_GTC } from '#shared/utils/speciesSql'
import type { Domain, TaxonDetailResponse } from '#shared/types/genomes'

const taxonStatsCache = new Map<number, TaxonDetailResponse['stats']>()

const props = withDefaults(
  defineProps<{
    name: string
    taxid?: number | null
    rank?: string | null
    icon?: string
    color?: string | null
    wikipediaId?: string | null
    ageMya?: number | null
    branchLengthMya?: number | null
    speciesCount?: number | null
    totalSpeciesCount?: number | null
    domain?: Domain
    genomeSizeBp?: number | null
    maxGenomeSizeBp?: number | null
    totalGeneCount?: number | null
    proteinCodingGeneCount?: number | null
    biomassGtC?: number | null
    bodyLengthM?: number | null
    bodyMassG?: number | null
    bodyVolumeM3?: number | null
    sizeBasis?: 'species' | 'genus' | 'family' | 'order' | 'class' | 'phylum' | 'domain' | null
  }>(),
  {
    taxid: null,
    rank: null,
    icon: undefined,
    color: null,
    wikipediaId: null,
    ageMya: null,
    branchLengthMya: null,
    speciesCount: null,
    totalSpeciesCount: null,
    domain: 'Eukaryota',
    genomeSizeBp: null,
    maxGenomeSizeBp: 1e11,
    totalGeneCount: null,
    proteinCodingGeneCount: null,
    biomassGtC: null,
    bodyLengthM: null,
    bodyMassG: null,
    bodyVolumeM3: null,
    sizeBasis: null,
  }
)

const { summary: wiki } = useWikipediaSummary(() => props.wikipediaId ?? null, { delayMs: 700 })
const db = useGenomesDb()
const taxonStats = ref<TaxonDetailResponse['stats'] | null>(null)
let statsTimer: ReturnType<typeof setTimeout> | null = null
let statsSeq = 0

watch(
  () => [props.taxid, props.bodyLengthM, props.genomeSizeBp] as const,
  ([taxid, bodyLen, genomeBp]) => {
    const mySeq = ++statsSeq
    if (statsTimer) {
      clearTimeout(statsTimer)
      statsTimer = null
    }
    if (!taxid || taxid <= 0 || bodyLen != null || genomeBp != null) {
      taxonStats.value = null
      return
    }
    const cached = taxonStatsCache.get(taxid)
    if (cached) {
      taxonStats.value = cached
      return
    }
    taxonStats.value = null
    statsTimer = setTimeout(async () => {
      try {
        const res = await db.getTaxonDetail({ taxid })
        if (res?.stats) {
          taxonStatsCache.set(taxid, res.stats)
          if (mySeq === statsSeq) {
            taxonStats.value = res.stats
          }
        }
      } catch {
        // Ignore transient worker error on hover
      }
    }, 100)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  statsSeq++
  if (statsTimer) {
    clearTimeout(statsTimer)
    statsTimer = null
  }
})

function lengthLogPct(m: number): number {
  return Math.min(100, Math.max(0, ((Math.log10(Math.max(1e-8, m)) + 8) / 10) * 100))
}

function genomeLogPct(bp: number): number {
  return Math.min(100, Math.max(0, ((Math.log10(Math.max(100, bp)) - 2) / 9) * 100))
}

const bodyLengthBarPct = computed(() => {
  if (props.bodyLengthM == null || props.bodyLengthM <= 0) return 0
  return Math.max(4, lengthLogPct(props.bodyLengthM))
})

const lenRange = computed(() => {
  const s = taxonStats.value
  if (!s || s.minBodyLengthM == null || s.maxBodyLengthM == null) return null
  const minPct = lengthLogPct(s.minBodyLengthM)
  const maxPct = lengthLogPct(s.maxBodyLengthM)
  return {
    min: s.minBodyLengthM,
    max: s.maxBodyLengthM,
    minPct,
    widthPct: Math.max(6, maxPct - minPct),
  }
})

const genomeRange = computed(() => {
  const s = taxonStats.value
  if (!s || s.minGenomeSizeBp == null || s.maxGenomeSizeBp == null) return null
  const minPct = genomeLogPct(s.minGenomeSizeBp)
  const maxPct = genomeLogPct(s.maxGenomeSizeBp)
  return {
    min: s.minGenomeSizeBp,
    max: s.maxGenomeSizeBp,
    minPct,
    widthPct: Math.max(6, maxPct - minPct),
  }
})

const biomassBarPct = computed(() => {
  if (props.biomassGtC == null || props.biomassGtC <= 0) return 0
  return Math.min(
    100,
    Math.max(
      4,
      ((Math.log10(Math.max(1e-7, props.biomassGtC)) + 7) /
        (Math.log10(SPECIES_BIOMASS_MAX_GTC) + 7)) *
        100
    )
  )
})
</script>

<template>
  <div
    role="tooltip"
    class="w-80 rounded-lg border border-theme-border bg-theme-background/95 p-2.5 text-xs shadow-lg backdrop-blur-sm"
  >
    <!-- Header -->
    <div class="flex items-center gap-1.5">
      <span
        v-if="color"
        class="inline-block size-2.5 shrink-0 rounded-full"
        :style="{ backgroundColor: color }"
        aria-hidden="true"
      />
      <span
        v-else-if="icon"
        class="inline-block size-3.5 shrink-0 text-theme-textmuted"
        :class="icon"
        aria-hidden="true"
      />
      <span class="truncate font-semibold text-theme-text">
        {{ name }}
      </span>
      <span
        v-if="rank && rank !== 'no rank'"
        class="ml-auto shrink-0 rounded bg-theme-surface px-1.5 py-0.5 text-[10px] capitalize text-theme-textmuted"
      >
        {{ rank }}
      </span>
    </div>

    <!-- Wikipedia preview -->
    <div v-if="wiki" class="mt-2 flex items-start gap-2 border-t border-theme-border/60 pt-2">
      <img
        v-if="wiki.thumbnail"
        :src="wiki.thumbnail.source"
        :alt="wiki.title"
        class="size-10 shrink-0 rounded border border-theme-border object-cover"
        loading="lazy"
      />
      <div class="min-w-0 flex-1">
        <div v-if="wiki.description" class="truncate text-[10.5px] text-theme-textmuted">
          {{ wiki.description }}
        </div>
        <p v-if="wiki.extract" class="line-clamp-2 text-[10.5px] leading-snug text-theme-text">
          {{ wiki.extract }}
        </p>
      </div>
    </div>

    <!-- Evolutionary timeline -->
    <div
      v-if="ageMya != null || branchLengthMya != null"
      class="mt-2 border-t border-theme-border/60 pt-2 text-[11px] tabular-nums"
    >
      <EvolutionaryTimeline :age-mya="ageMya" :branch-length-mya="branchLengthMya" />
    </div>

    <!-- Compact 3-column metrics: Row 1 = icon + value, Row 2 = progress bar -->
    <div
      v-if="
        (bodyLengthM != null && bodyLengthM > 0) ||
        lenRange != null ||
        (genomeSizeBp != null && genomeSizeBp > 0) ||
        genomeRange != null ||
        (biomassGtC != null && biomassGtC > 0)
      "
      class="mt-2 grid grid-cols-3 gap-2.5 border-t border-theme-border/60 pt-2 text-[10.5px] tabular-nums"
    >
      <!-- 1/3: Body length -->
      <div
        class="flex min-w-0 flex-col gap-1"
        :title="
          bodyLengthM != null && bodyLengthM > 0
            ? `Body length: ${formatPhysicalLength(bodyLengthM)}`
            : lenRange
              ? `Body length range: ${formatPhysicalLength(lenRange.min)} – ${formatPhysicalLength(lenRange.max)}`
              : 'Unknown body length'
        "
      >
        <div class="flex min-w-0 items-center justify-between gap-1">
          <span
            class="i-mdi-arrow-left-right size-3 shrink-0 text-theme-textmuted"
            aria-hidden="true"
          />
          <span class="truncate font-mono text-[9.5px] leading-none text-theme-textmuted">
            <template v-if="bodyLengthM != null && bodyLengthM > 0">
              {{
                `${sizeBasis && sizeBasis !== 'species' ? '~' : ''}${formatPhysicalLength(bodyLengthM)}`
              }}
            </template>
            <template v-else-if="lenRange">
              {{
                lenRange.min === lenRange.max
                  ? formatPhysicalLength(lenRange.min)
                  : `${formatPhysicalLength(lenRange.min)}–${formatPhysicalLength(lenRange.max)}`
              }}
            </template>
            <template v-else>—</template>
          </span>
        </div>
        <div
          class="relative h-1.5 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15"
        >
          <div
            v-if="bodyLengthM != null && bodyLengthM > 0"
            class="h-full rounded-full bg-[#0ea5e9]"
            :style="{ width: `${bodyLengthBarPct}%` }"
          />
          <div
            v-else-if="lenRange"
            class="absolute top-0 h-full rounded-full bg-[#0ea5e9]"
            :style="{ left: `${lenRange.minPct}%`, width: `${lenRange.widthPct}%` }"
          />
        </div>
      </div>

      <!-- 2/3: Genome size bar -->
      <div
        class="flex min-w-0 flex-col gap-1"
        :title="
          genomeRange
            ? `Genome size range: ${formatGenomeSize(genomeRange.min)} – ${formatGenomeSize(genomeRange.max)}`
            : undefined
        "
      >
        <div class="flex min-w-0 items-center justify-between gap-1">
          <span class="i-mdi-dna size-3 shrink-0 text-theme-textmuted" aria-hidden="true" />
          <span class="truncate font-mono text-[9.5px] leading-none text-theme-textmuted">
            <template v-if="genomeSizeBp != null && genomeSizeBp > 0">
              {{ formatGenomeSize(genomeSizeBp) }}
            </template>
            <template v-else-if="genomeRange">
              {{
                genomeRange.min === genomeRange.max
                  ? formatGenomeSize(genomeRange.min)
                  : `${formatGenomeSize(genomeRange.min)}–${formatGenomeSize(genomeRange.max)}`
              }}
            </template>
            <template v-else>—</template>
          </span>
        </div>
        <GenomeSizeBar
          v-if="genomeSizeBp != null && genomeSizeBp > 0"
          hide-label
          :domain="domain"
          :genome-size-bp="genomeSizeBp"
          :max-genome-size-bp="maxGenomeSizeBp"
          :total-gene-count="totalGeneCount"
          :protein-coding-gene-count="proteinCodingGeneCount"
          scale="log"
        />
        <div
          v-else-if="genomeRange"
          class="relative h-1.5 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15"
        >
          <div
            class="absolute top-0 h-full rounded-full bg-[#6366f1]"
            :style="{ left: `${genomeRange.minPct}%`, width: `${genomeRange.widthPct}%` }"
          />
        </div>
        <div
          v-else
          class="h-1.5 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15"
        />
      </div>

      <!-- 3/3: Biomass -->
      <div
        class="flex min-w-0 flex-col gap-1"
        :title="biomassGtC != null ? `${formatGtC(biomassGtC)} global biomass` : 'Unknown biomass'"
      >
        <div class="flex min-w-0 items-center justify-between gap-1">
          <span
            class="i-mdi-sprout-outline size-3 shrink-0 text-theme-textmuted"
            aria-hidden="true"
          />
          <span class="truncate font-mono text-[9.5px] leading-none text-theme-textmuted">
            {{ biomassGtC != null && biomassGtC > 0 ? formatGtC(biomassGtC) : '—' }}
          </span>
        </div>
        <div class="h-1.5 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15">
          <div
            v-if="biomassGtC != null && biomassGtC > 0"
            class="h-full rounded-full bg-[#10b981]"
            :style="{ width: `${biomassBarPct}%` }"
          />
        </div>
      </div>
    </div>
  </div>
</template>
