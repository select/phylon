<script setup lang="ts">
import { ref } from '#imports'

interface GenomeProfile {
  name: string
  commonName: string
  sizeLabel: string
  segments: {
    proteinCoding: number
    intronsUtrs: number
    nonCodingRna: number
    transposons: number
    repeats: number
    intergenic: number
  }
}

const CATEGORIES = [
  { key: 'proteinCoding', label: 'Protein-coding exons', color: 'bg-[#2383e2]', dot: '#2383e2' },
  { key: 'intronsUtrs', label: 'Introns & UTRs', color: 'bg-[#34a853]', dot: '#34a853' },
  { key: 'nonCodingRna', label: 'ncRNA & Pseudogenes', color: 'bg-[#9a6dd7]', dot: '#9a6dd7' },
  { key: 'transposons', label: 'Transposons & ERVs', color: 'bg-[#d9730d]', dot: '#d9730d' },
  { key: 'repeats', label: 'Centromeres & Repeats', color: 'bg-[#06b6d4]', dot: '#06b6d4' },
  { key: 'intergenic', label: 'Regulatory & Intergenic', color: 'bg-[#9b9b9b]', dot: '#9b9b9b' },
] as const

const PROFILES: GenomeProfile[] = [
  {
    name: 'Homo sapiens',
    commonName: 'Human',
    sizeLabel: '3.10 Gb',
    segments: {
      proteinCoding: 1.5,
      intronsUtrs: 26.5,
      nonCodingRna: 2.5,
      transposons: 45.0,
      repeats: 10.5,
      intergenic: 14.0,
    },
  },
  {
    name: 'Mus musculus',
    commonName: 'House Mouse',
    sizeLabel: '2.73 Gb',
    segments: {
      proteinCoding: 1.5,
      intronsUtrs: 25.0,
      nonCodingRna: 2.0,
      transposons: 40.0,
      repeats: 8.5,
      intergenic: 23.0,
    },
  },
  {
    name: 'Zea mays',
    commonName: 'Maize',
    sizeLabel: '2.18 Gb',
    segments: {
      proteinCoding: 1.5,
      intronsUtrs: 3.5,
      nonCodingRna: 1.0,
      transposons: 85.0,
      repeats: 4.0,
      intergenic: 5.0,
    },
  },
  {
    name: 'Drosophila melanogaster',
    commonName: 'Fruit Fly',
    sizeLabel: '144 Mb',
    segments: {
      proteinCoding: 16.0,
      intronsUtrs: 28.0,
      nonCodingRna: 2.0,
      transposons: 20.0,
      repeats: 12.0,
      intergenic: 22.0,
    },
  },
  {
    name: 'Arabidopsis thaliana',
    commonName: 'Thale Cress',
    sizeLabel: '119 Mb',
    segments: {
      proteinCoding: 28.0,
      intronsUtrs: 18.0,
      nonCodingRna: 2.5,
      transposons: 21.0,
      repeats: 8.5,
      intergenic: 22.0,
    },
  },
  {
    name: 'Caenorhabditis elegans',
    commonName: 'Roundworm',
    sizeLabel: '100 Mb',
    segments: {
      proteinCoding: 25.5,
      intronsUtrs: 26.0,
      nonCodingRna: 3.5,
      transposons: 12.0,
      repeats: 6.0,
      intergenic: 27.0,
    },
  },
  {
    name: 'Saccharomyces cerevisiae',
    commonName: 'Baker’s Yeast',
    sizeLabel: '12.1 Mb',
    segments: {
      proteinCoding: 70.5,
      intronsUtrs: 2.0,
      nonCodingRna: 2.5,
      transposons: 3.5,
      repeats: 6.5,
      intergenic: 15.0,
    },
  },
  {
    name: 'Escherichia coli',
    commonName: 'E. coli',
    sizeLabel: '5.59 Mb',
    segments: {
      proteinCoding: 87.0,
      intronsUtrs: 0.0,
      nonCodingRna: 2.0,
      transposons: 2.0,
      repeats: 0.5,
      intergenic: 8.5,
    },
  },
]

const hoveredKey = ref<string | null>(null)
</script>

<template>
  <section class="n-card flex flex-col gap-4 p-4">
    <div>
      <div class="flex items-center gap-2">
        <span
          class="i-mdi-layers-triple-outline size-4.5 shrink-0 text-theme-textmuted"
          aria-hidden="true"
        />
        <h2 class="font-medium leading-snug text-theme-text">
          Anatomy of a Genome — All Sequence Types
        </h2>
      </div>
      <p class="mt-0.5 text-xs text-theme-textmuted">
        Full sequence composition across landmark organisms (from published reference annotations:
        T2T-CHM13, RefSeq, FlyBase, TAIR, SGD). Hover a category in the legend to highlight it.
      </p>
    </div>

    <!-- Interactive Legend -->
    <div class="flex flex-wrap gap-2">
      <button
        v-for="cat in CATEGORIES"
        :key="cat.key"
        type="button"
        class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-theme-border px-2 py-1 text-xs transition-colors"
        :class="
          hoveredKey === cat.key
            ? 'bg-theme-hover font-medium text-theme-text'
            : 'bg-theme-surface/60 text-theme-textmuted hover:text-theme-text'
        "
        @mouseenter="hoveredKey = cat.key"
        @mouseleave="hoveredKey = null"
        @click="hoveredKey = hoveredKey === cat.key ? null : cat.key"
      >
        <span class="inline-block size-2.5 rounded-xs" :class="cat.color" />
        <span>{{ cat.label }}</span>
      </button>
    </div>

    <!-- Stacked 100% Bars -->
    <div class="flex flex-col gap-2.5">
      <div
        v-for="sp in PROFILES"
        :key="sp.name"
        class="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-[220px_1fr] sm:gap-3"
      >
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate text-xs font-medium italic text-theme-text" :title="sp.commonName">
            {{ sp.name }}
          </span>
          <span class="shrink-0 font-mono text-[11px] tabular-nums text-theme-textmuted">
            {{ sp.sizeLabel }}
          </span>
        </div>

        <div class="flex h-6 w-full overflow-hidden rounded bg-theme-surface">
          <div
            v-for="cat in CATEGORIES"
            :key="cat.key"
            class="flex h-full items-center justify-center overflow-hidden text-[10px] font-medium text-white transition-opacity duration-150"
            :class="[cat.color, hoveredKey && hoveredKey !== cat.key ? 'opacity-25' : 'opacity-95']"
            :style="{ width: `${sp.segments[cat.key]}%` }"
            :title="`${sp.name} · ${cat.label}: ${sp.segments[cat.key]}%`"
          >
            <span v-if="sp.segments[cat.key] >= 7" class="px-1 tabular-nums drop-shadow-xs">
              {{ sp.segments[cat.key] }}%
            </span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
