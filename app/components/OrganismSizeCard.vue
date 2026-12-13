<script setup lang="ts">
import { computed } from '#imports'
import { formatPhysicalLength, formatPhysicalMass, formatPhysicalVolume } from '~/utils/format'
import type { GlossaryTermId } from '~/utils/glossary'
import type { SpeciesRow } from '#shared/types/genomes'

const props = withDefaults(
  defineProps<{
    mode?: 'species' | 'clade'
    species?: SpeciesRow | null
    sizedSpecies?: number
    minBodyLengthM?: number | null
    maxBodyLengthM?: number | null
    medianBodyLengthM?: number | null
    minBodyVolumeM3?: number | null
    maxBodyVolumeM3?: number | null
    medianBodyVolumeM3?: number | null
  }>(),
  {
    mode: 'species',
    species: null,
    sizedSpecies: 0,
    minBodyLengthM: null,
    maxBodyLengthM: null,
    medianBodyLengthM: null,
    minBodyVolumeM3: null,
    maxBodyVolumeM3: null,
    medianBodyVolumeM3: null,
  }
)

const emit = defineEmits<{
  'select-glossary': [termId: GlossaryTermId]
}>()

const SIZE_SOURCE_LABELS: Record<string, string> = {
  'madin-2020': 'Madin et al. 2020',
  'combine-2021': 'COMBINE 2021',
  'avonet-2022': 'AVONET 2022',
  'viralzone-ictv': 'ViralZone / ICTV',
  fishbase: 'FishBase',
  amphibio: 'AmphiBIO',
  'meiri-2018': 'Meiri 2018',
  'diaz-2016': 'Díaz et al. 2016',
  fungaltraits: 'FungalTraits',
  'rainford-2016': 'Rainford et al. 2016',
  worms: 'WoRMS',
  wikidata: 'Wikidata',
  curated: 'Curated',
}

const SIZE_BASIS_LABELS: Record<string, string> = {
  species: 'Species measurement',
  genus: 'Genus estimate',
  family: 'Family estimate',
}

const sizeProvenanceLabel = computed(() => {
  const sp = props.species
  if (!sp) return null
  const basis = sp.size_basis ? (SIZE_BASIS_LABELS[sp.size_basis] ?? sp.size_basis) : null
  const source = sp.size_source ? (SIZE_SOURCE_LABELS[sp.size_source] ?? sp.size_source) : null
  if (basis && source) return `${basis} · ${source}`
  return basis ?? source ?? null
})

const SIZE_RULER_MIN_LOG = -8 // 10 nm
const SIZE_RULER_MAX_LOG = 2 // 100 m
const SIZE_RULER_TICKS = [
  { label: '10 nm', sub: 'virus', log: -8 },
  { label: '1 µm', sub: 'bacterium', log: -6 },
  { label: '1 mm', sub: 'nematode', log: -3 },
  { label: '1 m', sub: 'human', log: 0 },
  { label: '100 m', sub: 'redwood', log: 2 },
].map(t => ({
  ...t,
  at: ((t.log - SIZE_RULER_MIN_LOG) / (SIZE_RULER_MAX_LOG - SIZE_RULER_MIN_LOG)) * 100,
}))

function toRulerPct(meters: number | null | undefined): number | null {
  if (meters == null || meters <= 0) return null
  const logVal = Math.log10(meters)
  const clamped = Math.min(SIZE_RULER_MAX_LOG, Math.max(SIZE_RULER_MIN_LOG, logVal))
  return ((clamped - SIZE_RULER_MIN_LOG) / (SIZE_RULER_MAX_LOG - SIZE_RULER_MIN_LOG)) * 100
}

const speciesRulerPct = computed(() => toRulerPct(props.species?.body_length_m))

const cladeRuler = computed(() => {
  if (props.mode !== 'clade') return null
  const minPct = toRulerPct(props.minBodyLengthM)
  const maxPct = toRulerPct(props.maxBodyLengthM)
  const medPct = toRulerPct(props.medianBodyLengthM)
  if (minPct == null && maxPct == null && medPct == null) return null
  const left = minPct ?? medPct ?? 0
  const right = maxPct ?? medPct ?? left
  return {
    left,
    width: Math.max(1.5, right - left),
    medPct,
  }
})

const speciesStats = computed(() => {
  const sp = props.species
  if (!sp) return []
  const items: { label: string; value: string; icon: string }[] = []
  if (sp.body_length_m != null) {
    items.push({
      label: 'Length',
      value: formatPhysicalLength(sp.body_length_m),
      icon: 'i-mdi-ruler',
    })
  }
  if (sp.body_width_m != null) {
    items.push({
      label: 'Width',
      value: formatPhysicalLength(sp.body_width_m),
      icon: 'i-mdi-arrow-left-right',
    })
  }
  if (sp.body_mass_g != null) {
    items.push({
      label: 'Mass',
      value: formatPhysicalMass(sp.body_mass_g),
      icon: 'i-mdi-weight',
    })
  }
  if (sp.body_volume_m3 != null) {
    items.push({
      label: 'Volume',
      value: formatPhysicalVolume(sp.body_volume_m3),
      icon: 'i-mdi-cube-outline',
    })
  }
  return items
})

const cladeStats = computed(() => {
  if (props.mode !== 'clade') return []
  const items: { label: string; value: string; sub?: string; icon: string }[] = []
  if (props.medianBodyLengthM != null) {
    items.push({
      label: 'Median Length',
      value: formatPhysicalLength(props.medianBodyLengthM),
      icon: 'i-mdi-ruler',
    })
  }
  if (props.minBodyLengthM != null && props.maxBodyLengthM != null) {
    items.push({
      label: 'Length Span',
      value: `${formatPhysicalLength(props.minBodyLengthM)} – ${formatPhysicalLength(props.maxBodyLengthM)}`,
      icon: 'i-mdi-arrow-left-right',
    })
  }
  if (props.medianBodyVolumeM3 != null) {
    items.push({
      label: 'Median Volume',
      value: formatPhysicalVolume(props.medianBodyVolumeM3),
      sub:
        props.minBodyVolumeM3 != null && props.maxBodyVolumeM3 != null
          ? `${formatPhysicalVolume(props.minBodyVolumeM3)} – ${formatPhysicalVolume(props.maxBodyVolumeM3)}`
          : undefined,
      icon: 'i-mdi-cube-outline',
    })
  }
  return items
})
</script>

<template>
  <div>
    <!-- Species mode -->
    <template v-if="mode === 'species' && species">
      <dl
        v-if="speciesStats.length"
        class="grid gap-x-3 gap-y-2.5 border-y border-theme-border py-3"
        :class="
          speciesStats.length >= 4
            ? 'grid-cols-4'
            : speciesStats.length === 3
              ? 'grid-cols-3'
              : 'grid-cols-2'
        "
      >
        <div v-for="stat in speciesStats" :key="stat.label" class="min-w-0">
          <dt>
            <button
              type="button"
              class="flex cursor-pointer items-center gap-1 text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted transition-colors hover:text-theme-text"
              title="About body size & volume"
              @click="emit('select-glossary', 'body-size')"
            >
              <span :class="stat.icon" class="text-[11px] opacity-75" aria-hidden="true" />
              {{ stat.label }}
            </button>
          </dt>
          <dd
            class="mt-0.5 truncate text-[15px] font-semibold tabular-nums leading-tight text-theme-text"
          >
            {{ stat.value }}
          </dd>
        </div>
      </dl>

      <!-- Log10 Size Scale Bar -->
      <figure
        v-if="speciesRulerPct != null"
        class="m-0 mt-5"
        aria-label="Organism length on a logarithmic scale"
      >
        <div class="relative h-8">
          <div
            v-for="tick in SIZE_RULER_TICKS"
            :key="tick.label"
            class="absolute top-0 flex -translate-x-1/2 flex-col items-center"
            :style="{ left: `${tick.at}%` }"
          >
            <span class="text-[10px] font-medium tabular-nums text-theme-textmuted">
              {{ tick.label }}
            </span>
            <span class="text-[9px] text-theme-textmuted/70">{{ tick.sub }}</span>
          </div>
        </div>

        <div class="relative mt-1 h-2 w-full rounded-full bg-theme-hover">
          <div
            v-for="tick in SIZE_RULER_TICKS"
            :key="`mark-${tick.label}`"
            class="absolute top-0 h-full w-px bg-theme-border"
            :style="{ left: `${tick.at}%` }"
          />
          <div
            class="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#2383e2] shadow-sm dark:border-[#191919]"
            :style="{ left: `${speciesRulerPct}%` }"
            :title="`Length: ${formatPhysicalLength(species.body_length_m)}`"
          />
        </div>
      </figure>

      <div v-if="sizeProvenanceLabel" class="mt-3 flex items-center justify-between gap-2">
        <span
          class="inline-flex items-center gap-1 rounded-sm bg-theme-hover px-1.5 py-px text-[10px] font-medium text-theme-textmuted"
        >
          <span class="i-mdi-database-outline text-[11px]" aria-hidden="true" />
          {{ sizeProvenanceLabel }}
        </span>
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1 text-[10.5px] text-theme-textmuted hover:text-theme-text hover:underline"
          @click="emit('select-glossary', 'body-size')"
        >
          <span class="i-mdi-information-outline text-xs" aria-hidden="true" />
          About size &amp; volume
        </button>
      </div>
    </template>

    <!-- Clade mode -->
    <template v-else-if="mode === 'clade'">
      <dl
        v-if="cladeStats.length"
        class="grid gap-x-3 gap-y-2.5 border-y border-theme-border py-3"
        :class="cladeStats.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'"
      >
        <div v-for="stat in cladeStats" :key="stat.label" class="min-w-0">
          <dt>
            <button
              type="button"
              class="flex cursor-pointer items-center gap-1 text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted transition-colors hover:text-theme-text"
              title="About body size & volume"
              @click="emit('select-glossary', 'body-size')"
            >
              <span :class="stat.icon" class="text-[11px] opacity-75" aria-hidden="true" />
              {{ stat.label }}
            </button>
          </dt>
          <dd
            class="mt-0.5 truncate text-[14px] font-semibold tabular-nums leading-tight text-theme-text"
            :title="stat.sub ? `${stat.value} (span ${stat.sub})` : stat.value"
          >
            {{ stat.value }}
          </dd>
          <div
            v-if="stat.sub"
            class="mt-0.5 truncate text-[10px] tabular-nums text-theme-textmuted"
          >
            {{ stat.sub }}
          </div>
        </div>
      </dl>

      <!-- Log10 Size Span Ruler -->
      <figure
        v-if="cladeRuler"
        class="m-0 mt-5"
        aria-label="Clade body length span on a logarithmic scale"
      >
        <div class="relative h-8">
          <div
            v-for="tick in SIZE_RULER_TICKS"
            :key="tick.label"
            class="absolute top-0 flex -translate-x-1/2 flex-col items-center"
            :style="{ left: `${tick.at}%` }"
          >
            <span class="text-[10px] font-medium tabular-nums text-theme-textmuted">
              {{ tick.label }}
            </span>
            <span class="text-[9px] text-theme-textmuted/70">{{ tick.sub }}</span>
          </div>
        </div>

        <div class="relative mt-1 h-2 w-full rounded-full bg-theme-hover">
          <div
            v-for="tick in SIZE_RULER_TICKS"
            :key="`mark-${tick.label}`"
            class="absolute top-0 h-full w-px bg-theme-border"
            :style="{ left: `${tick.at}%` }"
          />
          <!-- Min-to-Max span bar -->
          <div
            class="absolute inset-y-0 rounded-full bg-[#2383e2]/45 dark:bg-[#4ea1f3]/45"
            :style="{ left: `${cladeRuler.left}%`, width: `${cladeRuler.width}%` }"
            :title="`Span: ${formatPhysicalLength(minBodyLengthM)} – ${formatPhysicalLength(maxBodyLengthM)}`"
          />
          <!-- Median diamond marker -->
          <div
            v-if="cladeRuler.medPct != null"
            class="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white bg-[#2383e2] shadow-sm dark:border-[#191919]"
            :style="{ left: `${cladeRuler.medPct}%` }"
            :title="`Median length: ${formatPhysicalLength(medianBodyLengthM)}`"
          />
        </div>
        <figcaption
          class="mt-1.5 flex items-center justify-between text-[10px] text-theme-textmuted"
        >
          <span>Shaded bar: min – max · ◆ median</span>
          <button
            type="button"
            class="cursor-pointer hover:text-theme-text hover:underline"
            @click="emit('select-glossary', 'body-size')"
          >
            Log₁₀ scale
          </button>
        </figcaption>
      </figure>
    </template>
  </div>
</template>
