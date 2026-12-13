<script setup lang="ts">
import { computed } from '#imports'
import EvolutionaryTimeline from '~/components/EvolutionaryTimeline.vue'
import GenomeSizeBar from '~/components/GenomeSizeBar.vue'
import { useWikipediaSummary } from '~/composables/useWikipediaSummary'
import { formatGtC } from '~/utils/biomass'
import {
  formatGenomeSize,
  formatNumber,
  formatPercent,
  formatPhysicalLength,
  formatPhysicalMass,
  formatPhysicalVolume,
} from '~/utils/format'
import { SPECIES_BIOMASS_MAX_GTC } from '#shared/utils/speciesSql'
import type { Domain } from '#shared/types/genomes'

const props = withDefaults(
  defineProps<{
    name: string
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
    sizeBasis?: 'species' | 'genus' | 'family' | null
  }>(),
  {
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

const coveragePct = computed(() => {
  if (!props.totalSpeciesCount || props.totalSpeciesCount <= 0 || props.speciesCount == null) {
    return null
  }
  return Math.min(100, Math.max(0, (props.speciesCount / props.totalSpeciesCount) * 100))
})

const sizeParts = computed(() => {
  const parts: string[] = []
  if (props.bodyLengthM != null && props.bodyLengthM > 0) {
    const prefix = props.sizeBasis && props.sizeBasis !== 'species' ? '~' : ''
    parts.push(`${prefix}${formatPhysicalLength(props.bodyLengthM)}`)
  }
  if (props.bodyMassG != null && props.bodyMassG > 0) {
    parts.push(formatPhysicalMass(props.bodyMassG))
  }
  if (props.bodyVolumeM3 != null && props.bodyVolumeM3 > 0) {
    parts.push(formatPhysicalVolume(props.bodyVolumeM3))
  }
  return parts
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
      v-if="coveragePct != null || genomeSizeBp != null || biomassGtC != null"
      class="mt-2 grid grid-cols-3 gap-2.5 border-t border-theme-border/60 pt-2 text-[10.5px] tabular-nums"
    >
      <!-- 1/3: DNA coverage -->
      <div
        class="flex min-w-0 flex-col gap-1"
        :title="
          coveragePct != null
            ? `${formatNumber(speciesCount)} / ${formatNumber(totalSpeciesCount)} sequenced`
            : 'No coverage data'
        "
      >
        <div class="flex min-w-0 items-center justify-between gap-1">
          <span class="i-mdi-dna size-3 shrink-0 text-theme-textmuted" aria-hidden="true" />
          <span class="truncate font-mono text-[9.5px] leading-none text-theme-textmuted">
            {{
              coveragePct != null ? formatPercent(speciesCount ?? 0, totalSpeciesCount ?? 0) : '—'
            }}
          </span>
        </div>
        <div class="h-1.5 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15">
          <div
            v-if="coveragePct != null && speciesCount && speciesCount > 0"
            class="h-full rounded-full bg-[#6366f1]"
            :style="{ width: `${Math.max(4, coveragePct)}%` }"
          />
        </div>
      </div>

      <!-- 2/3: Genome size bar -->
      <div class="flex min-w-0 flex-col gap-1">
        <div class="flex min-w-0 items-center justify-between gap-1">
          <span class="i-mdi-ruler size-3 shrink-0 text-theme-textmuted" aria-hidden="true" />
          <span class="truncate font-mono text-[9.5px] leading-none text-theme-textmuted">
            {{ genomeSizeBp != null && genomeSizeBp > 0 ? formatGenomeSize(genomeSizeBp) : '—' }}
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

    <!-- Physical Size readout -->
    <div
      v-if="sizeParts.length > 0"
      class="mt-2 flex items-center gap-1.5 border-t border-theme-border/60 pt-1.5 font-mono text-[10px] tabular-nums text-theme-textmuted"
    >
      <span class="i-mdi-ruler size-3 shrink-0" aria-hidden="true" />
      <span class="truncate">{{ sizeParts.join(' · ') }}</span>
    </div>
  </div>
</template>
