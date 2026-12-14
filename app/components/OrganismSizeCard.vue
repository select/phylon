<script setup lang="ts">
import { computed } from '#imports'
import ScaleCube3D from '~/components/ScaleCube3D.vue'
import { SIZE_SCALE_REFERENCES } from '~/utils/scaleReferences'
import { computeTaxaModelBox, findTaxonModel } from '~/utils/taxaModels'
import { formatPhysicalLength, formatPhysicalMass, formatPhysicalVolume } from '~/utils/format'
import { getOrganismSizeReference, getOrganismSizeSourceLabel } from '~/utils/organismSizeSources'
import type { GlossaryTermId } from '~/utils/glossary'
import type { SpeciesRow } from '#shared/types/genomes'

const props = withDefaults(
  defineProps<{
    mode?: 'species' | 'clade'
    taxid?: number | null
    ancestorTaxids?: readonly number[]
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
    taxid: null,
    ancestorTaxids: () => [],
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

const SIZE_BASIS_LABELS: Record<string, string> = {
  species: 'Species measurement',
  genus: 'Genus median',
  family: 'Family median',
}

const sizeBasisLabel = computed(() => {
  const b = props.species?.size_basis
  return b ? (SIZE_BASIS_LABELS[b] ?? b) : null
})

const sizeSourceRef = computed(() => getOrganismSizeReference(props.species?.size_source))
const sizeSourceLabel = computed(() => getOrganismSizeSourceLabel(props.species?.size_source))

// Log10 length ruler, 10 nm to 100 m (same visual grammar as the biomass ruler).
const RULER_MIN_LOG = -8
const RULER_MAX_LOG = 2
// Inner reference ticks; the 10 nm (virus) and 100 m (redwood) ends live in the caption row.
const RULER_TICKS = [
  { label: 'Bacterium', unit: '1 µm', log: -6 },
  { label: 'Nematode', unit: '1 mm', log: -3 },
  { label: 'Human', unit: '1 m', log: 0 },
].map(t => ({ ...t, at: ((t.log - RULER_MIN_LOG) / (RULER_MAX_LOG - RULER_MIN_LOG)) * 100 }))

function toRulerPct(meters: number | null | undefined): number | null {
  if (meters == null || meters <= 0) return null
  const v = Math.min(RULER_MAX_LOG, Math.max(RULER_MIN_LOG, Math.log10(meters)))
  return ((v - RULER_MIN_LOG) / (RULER_MAX_LOG - RULER_MIN_LOG)) * 100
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
  return { left, width: Math.max(1, right - left), medPct }
})

interface Stat {
  label: string
  value: string
}

const stats = computed<Stat[]>(() => {
  const items: Stat[] = []
  if (props.mode === 'species') {
    const sp = props.species
    if (!sp) return items
    if (sp.body_length_m != null)
      items.push({ label: 'Length', value: formatPhysicalLength(sp.body_length_m) })
    if (sp.body_width_m != null)
      items.push({ label: 'Width', value: formatPhysicalLength(sp.body_width_m) })
    if (sp.body_mass_g != null)
      items.push({ label: 'Mass', value: formatPhysicalMass(sp.body_mass_g) })
    const volumeMatchesMass =
      sp.body_mass_g != null &&
      sp.body_mass_g > 0 &&
      sp.body_volume_m3 != null &&
      Math.abs(sp.body_mass_g - sp.body_volume_m3 * 1e6) / sp.body_mass_g < 0.01
    if (sp.body_volume_m3 != null && !volumeMatchesMass)
      items.push({ label: 'Volume', value: formatPhysicalVolume(sp.body_volume_m3) })
    return items
  }
  if (props.medianBodyLengthM != null)
    items.push({ label: 'Median length', value: formatPhysicalLength(props.medianBodyLengthM) })
  if (props.minBodyLengthM != null)
    items.push({ label: 'Smallest', value: formatPhysicalLength(props.minBodyLengthM) })
  if (props.maxBodyLengthM != null)
    items.push({ label: 'Largest', value: formatPhysicalLength(props.maxBodyLengthM) })
  if (props.medianBodyVolumeM3 != null)
    items.push({ label: 'Median volume', value: formatPhysicalVolume(props.medianBodyVolumeM3) })
  return items
})

const taxaModelMatch = computed(() =>
  findTaxonModel(props.taxid ?? props.species?.species_taxid ?? null)
)

// 3D scale comparison: a taxon 3D model when available, otherwise a body-shaped box next to
// a landmark organism. Scaled to match our known physical length / volume.
const sizeCube = computed<{
  boxM: [number, number, number]
  name: string
  note: string
} | null>(() => {
  const clade = props.mode === 'clade'
  const volume = clade ? props.medianBodyVolumeM3 : props.species?.body_volume_m3
  const length = clade ? props.medianBodyLengthM : props.species?.body_length_m
  const width = clade ? null : props.species?.body_width_m
  const subject = clade ? 'the median species in this clade' : 'this organism'
  const hasLength = length != null && length > 0
  const hasVolume = volume != null && volume > 0
  if (!hasLength && !hasVolume) return null

  const match = taxaModelMatch.value
  if (match) {
    const adapted = computeTaxaModelBox(match.model, length, volume)
    const label =
      match.matchKind === 'exact'
        ? match.model.title
        : `${match.model.title} (clade representative)`
    const basis = hasLength
      ? `scaled to ${formatPhysicalLength(length)} body length`
      : `scaled to match ${formatPhysicalVolume(volume!)} body volume`
    return {
      boxM: adapted.boxM,
      name: label,
      note: `Low-poly 3D model ${basis}${hasVolume && hasLength ? ` (known volume ${formatPhysicalVolume(volume!)}; mesh volume ${formatPhysicalVolume(adapted.meshVolumeM3)})` : ''}.`,
    }
  }

  if (hasLength && hasVolume) {
    const hasWidth = width != null && width > 0 && width <= length * 4
    const w = hasWidth ? width : Math.sqrt(volume / length)
    const h = volume / (length * w)
    return {
      boxM: [length, h, w],
      name: clade ? 'Median body cuboid' : 'Body cuboid',
      note: `Box as long as ${subject} (${formatPhysicalLength(length)})${hasWidth ? ` and as wide (${formatPhysicalLength(width)})` : ''}, with its ${hasWidth ? 'height' : 'square cross-section'} set so it holds the body volume (${formatPhysicalVolume(volume)}).`,
    }
  }
  if (hasLength) {
    return {
      boxM: [length, length, length],
      name: clade ? 'Median length cube' : 'Length cube',
      note: `No volume estimate; cube edge equals the body length of ${subject} (${formatPhysicalLength(length)}).`,
    }
  }
  if (hasVolume) {
    const e = Math.cbrt(volume)
    return {
      boxM: [e, e, e],
      name: clade ? 'Median volume cube' : 'Volume cube',
      note: `No length available; cube holds the same volume as ${subject} (${formatPhysicalVolume(volume)}).`,
    }
  }
  return null
})
</script>

<template>
  <div v-if="stats.length || speciesRulerPct != null || cladeRuler">
    <!-- Typographic stat strip -->
    <dl
      v-if="stats.length"
      class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-y border-theme-border py-3"
    >
      <div v-for="stat in stats" :key="stat.label" class="min-w-0">
        <dt>
          <button
            type="button"
            class="cursor-pointer truncate text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted transition-colors hover:text-theme-text"
            title="About body size"
            @click="emit('select-glossary', 'body-size')"
          >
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

    <!-- Log ruler: where this organism (or clade span) sits from viruses to trees -->
    <figure
      v-if="speciesRulerPct != null || cladeRuler"
      class="m-0 mt-5"
      aria-label="Body length on a logarithmic scale"
    >
      <div class="relative h-10">
        <div
          v-for="tick in RULER_TICKS"
          :key="tick.label"
          class="absolute bottom-0 flex -translate-x-1/2 flex-col items-center"
          :style="{ left: `${tick.at}%` }"
          :title="`${tick.label}: ~${tick.unit}`"
        >
          <span class="whitespace-nowrap text-[9.5px] leading-tight text-theme-textmuted">
            {{ tick.label }}
          </span>
          <span
            class="whitespace-nowrap text-[9px] leading-tight tabular-nums text-theme-textmuted/70"
          >
            {{ tick.unit }}
          </span>
          <span class="mt-0.5 h-2 w-px bg-theme-textmuted/40" />
        </div>
      </div>
      <div class="relative h-1.5 w-full rounded-full bg-[#e4e4e7] dark:bg-white/12">
        <template v-if="cladeRuler">
          <div
            class="absolute inset-y-0 rounded-full bg-[#2383e2] opacity-35"
            :style="{ left: `${cladeRuler.left}%`, width: `${cladeRuler.width}%` }"
            :title="`Range ${formatPhysicalLength(minBodyLengthM)} – ${formatPhysicalLength(maxBodyLengthM)}`"
          />
          <span
            v-if="cladeRuler.medPct != null"
            class="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#2383e2] ring-2 ring-theme-background"
            :style="{ left: `${cladeRuler.medPct}%` }"
            :title="`Median ${formatPhysicalLength(medianBodyLengthM)}`"
          />
        </template>
        <span
          v-else-if="speciesRulerPct != null"
          class="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#2383e2] ring-2 ring-theme-background"
          :style="{ left: `${speciesRulerPct}%` }"
          :title="`Length ${formatPhysicalLength(species?.body_length_m)}`"
        />
      </div>
      <figcaption class="mt-1 flex justify-between text-[9.5px] tabular-nums text-theme-textmuted">
        <span>Virus 10 nm</span>
        <span>
          <template v-if="cladeRuler">
            range {{ formatPhysicalLength(minBodyLengthM) }} –
            {{ formatPhysicalLength(maxBodyLengthM) }} · log scale
          </template>
          <template v-else>{{ formatPhysicalLength(species?.body_length_m) }} · log scale</template>
        </span>
        <span>Redwood 100 m</span>
      </figcaption>
    </figure>

    <!-- 3D scale comparison -->
    <ScaleCube3D
      v-if="sizeCube"
      class="mt-5"
      :box-m="sizeCube.boxM"
      :cube-name="sizeCube.name"
      :cube-note="sizeCube.note"
      :references="SIZE_SCALE_REFERENCES"
      :subject-model="taxaModelMatch?.model ?? null"
      :subject-model-match="taxaModelMatch?.matchKind ?? null"
      aria-label="Body size comparison next to a reference organism"
    />

    <!-- Footnote: provenance -->
    <p
      v-if="mode === 'species' && (sizeBasisLabel || sizeSourceLabel)"
      class="mt-3 text-[11px] leading-relaxed text-theme-textmuted"
    >
      <template v-if="sizeBasisLabel">{{ sizeBasisLabel }}.</template>
      <template v-if="sizeSourceLabel">
        <span class="text-theme-textmuted/60"> Source: </span>
        <a
          v-if="sizeSourceRef"
          :href="sizeSourceRef.url"
          target="_blank"
          rel="noopener noreferrer"
          class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text hover:decoration-theme-text"
          :title="`${sizeSourceRef.authors} (${sizeSourceRef.year}). ${sizeSourceRef.title}`"
          >{{ sizeSourceRef.shortLabel }}</a
        >
        <template v-else>{{ sizeSourceLabel }}</template>
      </template>
    </p>
    <p v-else-if="mode === 'clade'" class="mt-3 text-[11px] leading-relaxed text-theme-textmuted">
      Compiled from species, genus and family medians in published trait datasets.
    </p>
  </div>
</template>
