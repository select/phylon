<script setup lang="ts">
import { computed, ref } from '#imports'
import ScaleCube3D from '~/components/ScaleCube3D.vue'
import StoryProse from '~/components/StoryProse.vue'
import {
  BIOMASS_SCALE_REFERENCES,
  DRY_MASS_PER_CARBON,
  biomassCubeEdgeM,
  type BiomassCubeBasis,
} from '~/utils/scaleReferences'
import {
  BIOMASS_TOTAL_GTC,
  formatGtC,
  getBiomassByTaxid,
  getBiomassNode,
  getBiomassReference,
} from '~/utils/biomass'
import { buildBiomassStory, formatPct } from '~/utils/speciesStory'
import type { SpeciesRow } from '#shared/types/genomes'
import type { GlossaryTermId } from '~/utils/glossary'

const props = withDefaults(
  defineProps<{
    taxid: number | null | undefined
    species?: SpeciesRow | null
    /** `bare` = editorial pull-stat + generated sentence + log ruler, no box. */
    variant?: 'card' | 'bare'
  }>(),
  { species: null, variant: 'card' }
)

const emit = defineEmits<{
  'select-glossary': [termId: GlossaryTermId]
}>()

const biomass = computed(() => {
  return props.taxid != null ? (getBiomassByTaxid(props.taxid, props.species) ?? null) : null
})

const scaleRef = ref<'global' | 'parent'>('global')

const parentNode = computed(() => {
  const parentId = biomass.value?.parentId
  return parentId ? (getBiomassNode(parentId) ?? null) : null
})

const progress = computed(() => {
  const b = biomass.value
  if (!b) return null
  const useParent = scaleRef.value === 'parent' && parentNode.value != null
  const denomGtC = useParent ? parentNode.value!.gtC : BIOMASS_TOTAL_GTC
  const denomLabel = useParent ? (parentNode.value!.shortLabel ?? parentNode.value!.label) : 'Earth'
  const pct = denomGtC > 0 ? Math.min(100, Math.max(0, (b.gtC / denomGtC) * 100)) : 0

  const m = b.uncertaintyFold.match(/([\d.]+)/)
  const fold = m && Number(m[1]) > 1 ? Number(m[1]) : 1
  const lowGtC = b.gtC / fold
  const highGtC = Math.min(denomGtC, b.gtC * fold)
  const lowPct = denomGtC > 0 ? Math.min(100, Math.max(0, (lowGtC / denomGtC) * 100)) : 0
  const highPct = denomGtC > 0 ? Math.min(100, Math.max(pct, (highGtC / denomGtC) * 100)) : 0

  return {
    denomGtC,
    denomLabel,
    pct,
    pctLabel:
      pct >= 10
        ? pct.toFixed(1)
        : pct >= 1
          ? pct.toFixed(2).replace(/\.?0+$/, '')
          : pct.toFixed(3).replace(/\.?0+$/, ''),
    fold,
    lowGtC,
    highGtC,
    lowPct,
    highPct,
  }
})

const story = computed(() =>
  biomass.value ? buildBiomassStory(biomass.value, parentNode.value, props.species) : []
)

// Log-scale ruler from 1 kt C to all life (550 Gt C): a linear bar hides almost every species.
const RULER_MIN = 1e-6
const RULER_MAX = BIOMASS_TOTAL_GTC
function rulerPct(gtC: number): number {
  const v = Math.min(RULER_MAX, Math.max(RULER_MIN, gtC))
  return (
    ((Math.log10(v) - Math.log10(RULER_MIN)) / (Math.log10(RULER_MAX) - Math.log10(RULER_MIN))) *
    100
  )
}
const RULER_TICKS = [
  { label: 'Humans', gtC: 0.06 },
  { label: 'All animals', gtC: 2 },
  { label: 'All bacteria', gtC: 70 },
]
const ruler = computed(() => {
  const b = biomass.value
  const p = progress.value
  if (!b || !p) return null
  return {
    at: rulerPct(b.gtC),
    lo: rulerPct(p.lowGtC),
    hi: rulerPct(b.gtC * p.fold),
    ticks: RULER_TICKS.filter(t => t.label !== 'Humans' || b.taxid !== 9606).map(t => ({
      ...t,
      at: rulerPct(t.gtC),
    })),
  }
})

// 3D scale comparison: all of this group's biomass packed into one cube at water density.
const cubeBasis = ref<BiomassCubeBasis>('dry')
const biomassCube = computed(() => {
  const b = biomass.value
  if (!b || !(b.gtC > 0)) return null
  const basis = cubeBasis.value
  const tonnes = b.gtC * 1e9 * (basis === 'dry' ? DRY_MASS_PER_CARBON : 1)
  const sig = (v: number) => v.toLocaleString('en-US', { maximumSignificantDigits: 2 })
  const tonnesLabel =
    tonnes >= 1e9
      ? `${sig(tonnes / 1e9)} billion t`
      : tonnes >= 1e6
        ? `${sig(tonnes / 1e6)} million t`
        : `${sig(tonnes)} t`
  const edgeM = biomassCubeEdgeM(b.gtC, basis)
  return {
    boxM: [edgeM, edgeM, edgeM] as [number, number, number],
    name: basis === 'dry' ? 'Dry-biomass cube' : 'Carbon cube',
    note:
      basis === 'dry'
        ? `${tonnesLabel} of dry biomass (about ${DRY_MASS_PER_CARBON}× the carbon, since carbon is roughly half of dry mass), packed at water density (1 t/m³). Living wet mass would be larger still.`
        : `${tonnesLabel} of carbon alone, packed at water density (1 t/m³).`,
  }
})

const refs = computed(() => {
  if (!biomass.value) return []
  return biomass.value.refIds
    .map(id => getBiomassReference(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
})
</script>

<template>
  <div v-if="variant === 'bare' && biomass && progress && ruler">
    <!-- Pull-stat -->
    <div class="flex items-end justify-between gap-3">
      <div class="flex items-baseline gap-2">
        <span
          class="text-[30px] font-light leading-none tracking-tight tabular-nums text-theme-text"
        >
          {{ formatGtC(biomass.gtC) }}
        </span>
      </div>
      <div class="text-right text-[11px] leading-tight text-theme-textmuted">
        <div class="font-semibold tabular-nums text-theme-text">
          {{ formatPct(biomass.sharePct) }}
        </div>
        <button
          type="button"
          class="cursor-pointer hover:text-theme-text hover:underline"
          title="About Earth biomass"
          @click="emit('select-glossary', 'biomass')"
        >
          of living carbon
        </button>
      </div>
    </div>

    <StoryProse class="mt-2.5" :tokens="story" @select-glossary="emit('select-glossary', $event)" />

    <!-- Log ruler: where this species sits among Earth's living carbon -->
    <figure class="m-0 mt-5" aria-label="Biomass on a logarithmic scale">
      <div class="relative h-9">
        <div
          v-for="tick in ruler.ticks"
          :key="tick.label"
          class="absolute top-0 flex -translate-x-1/2 flex-col items-center"
          :style="{ left: `${tick.at}%` }"
        >
          <span class="whitespace-nowrap text-[9.5px] text-theme-textmuted">{{ tick.label }}</span>
          <span class="mt-0.5 h-3 w-px bg-theme-textmuted/40" />
        </div>
      </div>
      <div class="relative h-1.5 w-full rounded-full bg-[#e4e4e7] dark:bg-white/12">
        <div
          v-if="progress.fold > 1"
          class="absolute inset-y-0 rounded-full opacity-35"
          :style="{
            left: `${ruler.lo}%`,
            width: `${Math.max(1, ruler.hi - ruler.lo)}%`,
            backgroundColor: biomass.color,
          }"
        />
        <span
          class="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-theme-background"
          :style="{ left: `${ruler.at}%`, backgroundColor: biomass.color }"
          :title="`${formatGtC(biomass.gtC)} (range ${formatGtC(progress.lowGtC)} – ${formatGtC(progress.highGtC)})`"
        />
      </div>
      <figcaption class="mt-1 flex justify-between text-[9.5px] tabular-nums text-theme-textmuted">
        <span>1 kt C</span>
        <span>
          range {{ formatGtC(progress.lowGtC) }} – {{ formatGtC(progress.highGtC) }} · log scale
        </span>
        <span>All life</span>
      </figcaption>
    </figure>

    <!-- 3D scale comparison -->
    <div v-if="biomassCube" class="mt-5">
      <div class="mb-2 flex items-center justify-between gap-2">
        <span class="text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted">
          All of it in one cube
        </span>
        <div
          class="inline-flex rounded border border-theme-border bg-theme-surface p-0.5 text-[10px]"
          role="group"
          aria-label="Cube mass basis"
        >
          <button
            v-for="opt in [
              { id: 'dry', label: 'Dry mass' },
              { id: 'carbon', label: 'Carbon' },
            ] as const"
            :key="opt.id"
            type="button"
            class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
            :class="
              cubeBasis === opt.id
                ? 'bg-theme-background font-medium text-theme-text shadow-2xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            :aria-pressed="cubeBasis === opt.id"
            @click="cubeBasis = opt.id"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <ScaleCube3D
        :box-m="biomassCube.boxM"
        :cube-name="biomassCube.name"
        :cube-note="biomassCube.note"
        :references="BIOMASS_SCALE_REFERENCES"
        :accent="biomass.color"
        aria-label="Biomass cube next to a reference landmark"
      />
    </div>

    <!-- Footnote -->
    <p class="mt-3 text-[11px] leading-relaxed text-theme-textmuted">
      {{ biomass.uncertaintyNote }}
      <template v-if="refs.length">
        <span class="text-theme-textmuted/60"> Sources: </span>
        <template v-for="(refItem, idx) in refs" :key="refItem.id">
          <span v-if="idx > 0" class="text-theme-textmuted/60"> · </span>
          <a
            :href="refItem.url"
            target="_blank"
            rel="noopener noreferrer"
            class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text hover:decoration-theme-text"
            >{{ refItem.shortLabel }}</a
          >
        </template>
      </template>
    </p>
  </div>

  <div
    v-else-if="variant === 'card' && biomass && progress"
    class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
  >
    <div class="flex items-center justify-between gap-2">
      <button
        type="button"
        class="cursor-pointer text-xs font-medium text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
        title="Open Biomass Breakdown & References in Glossary"
        @click="emit('select-glossary', 'biomass')"
      >
        Earth Biomass
      </button>
      <div v-if="parentNode" class="flex items-center gap-1.5">
        <div
          class="inline-flex rounded border border-theme-border bg-theme-surface p-0.5 text-[10px]"
          role="group"
          aria-label="Biomass scale reference"
        >
          <button
            type="button"
            class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
            :class="
              scaleRef === 'global'
                ? 'bg-theme-background font-medium text-theme-text shadow-2xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="scaleRef = 'global'"
          >
            Global
          </button>
          <button
            type="button"
            class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
            :class="
              scaleRef === 'parent'
                ? 'bg-theme-background font-medium text-theme-text shadow-2xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="scaleRef = 'parent'"
          >
            {{ parentNode.shortLabel ?? parentNode.label }}
          </button>
        </div>
      </div>
    </div>

    <div class="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
      <div class="flex items-center gap-2">
        <span
          class="inline-block size-2.5 shrink-0 rounded-full"
          :style="{ backgroundColor: biomass.color }"
          aria-hidden="true"
        />
        <span class="text-lg font-semibold text-theme-text">
          {{ formatGtC(biomass.gtC) }}
        </span>
      </div>
      <span class="font-mono text-xs text-theme-textmuted">
        {{ progress.pctLabel }}% of {{ progress.denomLabel }} ({{ formatGtC(progress.denomGtC) }})
      </span>
    </div>

    <div class="relative mt-2 h-2 w-full rounded-full bg-[#e4e4e7] dark:bg-white/15">
      <div
        class="h-full rounded-full transition-all"
        :style="{
          width: `${Math.max(1.5, progress.pct)}%`,
          backgroundColor: biomass.color,
        }"
      />
      <div
        v-if="progress.fold > 1"
        class="absolute top-1/2 -translate-y-1/2"
        :style="{
          left: `${progress.lowPct}%`,
          width: `${Math.max(1, progress.highPct - progress.lowPct)}%`,
        }"
      >
        <div class="relative h-px w-full bg-theme-text/80">
          <span class="absolute left-0 top-1/2 h-2.5 w-px -translate-y-1/2 bg-theme-text/80" />
          <span class="absolute right-0 top-1/2 h-2.5 w-px -translate-y-1/2 bg-theme-text/80" />
        </div>
      </div>
    </div>

    <div class="mt-1 flex items-center justify-between text-[10.5px] text-theme-textmuted">
      <span>Range ({{ biomass.uncertaintyFold }})</span>
      <span class="font-mono tabular-nums">
        {{ formatGtC(progress.lowGtC) }} – {{ formatGtC(progress.highGtC) }}
      </span>
    </div>

    <p class="mt-2 text-xs leading-relaxed text-theme-textmuted">
      {{ biomass.uncertaintyNote }}
    </p>

    <div v-if="refs.length" class="mt-2.5 flex flex-wrap gap-1.5">
      <a
        v-for="refItem in refs"
        :key="refItem.id"
        :href="refItem.url"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1 rounded border border-theme-border bg-theme-background px-2 py-0.5 text-[11px] text-theme-textmuted transition-colors hover:border-[#2383e2]/60 hover:text-theme-text"
      >
        <span class="i-mdi-open-in-new size-3" aria-hidden="true" />
        {{ refItem.shortLabel }}
      </a>
    </div>
  </div>
</template>
