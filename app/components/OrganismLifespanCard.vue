<script setup lang="ts">
import { computed } from '#imports'
import type { SpeciesRow } from '#shared/types/genomes'
import type { GlossaryTermId } from '~/utils/glossary'

const props = withDefaults(
  defineProps<{
    mode?: 'species' | 'clade'
    species?: SpeciesRow | null
    lifespanSpecies?: number
    minLifespanYears?: number | null
    maxLifespanYears?: number | null
    medianLifespanYears?: number | null
  }>(),
  {
    mode: 'species',
    species: null,
    lifespanSpecies: 0,
    minLifespanYears: null,
    maxLifespanYears: null,
    medianLifespanYears: null,
  }
)

const emit = defineEmits<{
  'select-glossary': [termId: GlossaryTermId]
}>()

const MIN_LOG_YRS = Math.log10(1 / 365) // 1 day
const MAX_LOG_YRS = Math.log10(500) // 500 years

function toRulerPct(years: number | null | undefined): number | null {
  if (years == null || !Number.isFinite(years) || years <= 0) return null
  const clamped = Math.min(500, Math.max(1 / 365, years))
  return ((Math.log10(clamped) - MIN_LOG_YRS) / (MAX_LOG_YRS - MIN_LOG_YRS)) * 100
}

function formatLifespan(years: number): string {
  if (years >= 10) return `${Math.round(years)} yr`
  if (years >= 1) return `${years.toFixed(1).replace(/\.0$/, '')} yr`
  const days = Math.max(1, Math.round(years * 365))
  return `${days} d`
}

const stats = computed(() => {
  const items: { label: string; value: string; title?: string }[] = []
  if (props.mode === 'species') {
    const y = props.species?.lifespan_years
    if (y != null && y > 0) {
      items.push({
        label: 'Max lifespan',
        value: formatLifespan(y),
        title: 'About maximum lifespan',
      })
      const ratio = y / 122.5
      const ratioStr =
        ratio >= 10
          ? `${Math.round(ratio)}×`
          : ratio >= 0.1
            ? `${ratio.toFixed(1).replace(/\.0$/, '')}×`
            : `${ratio.toFixed(2)}×`
      items.push({
        label: 'vs Human',
        value: ratioStr,
        title: 'Comparison to maximum human lifespan (122.5 yr)',
      })
    }
    return items
  }
  if (props.medianLifespanYears != null && props.medianLifespanYears > 0)
    items.push({ label: 'Median', value: formatLifespan(props.medianLifespanYears) })
  if (props.minLifespanYears != null && props.minLifespanYears > 0)
    items.push({ label: 'Shortest', value: formatLifespan(props.minLifespanYears) })
  if (props.maxLifespanYears != null && props.maxLifespanYears > 0)
    items.push({ label: 'Longest', value: formatLifespan(props.maxLifespanYears) })
  return items
})

const speciesRulerPct = computed(() =>
  props.mode === 'species' ? toRulerPct(props.species?.lifespan_years) : null
)

const cladeRuler = computed(() => {
  if (props.mode !== 'clade') return null
  const minPct = toRulerPct(props.minLifespanYears)
  const maxPct = toRulerPct(props.maxLifespanYears)
  const medPct = toRulerPct(props.medianLifespanYears)
  if (minPct == null || maxPct == null) return null
  const left = Math.min(minPct, maxPct)
  const width = Math.max(2, Math.abs(maxPct - minPct))
  return { left, width, medPct }
})

const BENCHMARKS = [
  { label: 'Mouse', sub: '4 yr', pct: toRulerPct(4)! },
  { label: 'Dog', sub: '24 yr', pct: toRulerPct(24)! },
  { label: 'Human', sub: '122 yr', pct: toRulerPct(122)! },
]

const basisSentence = computed(() => {
  const b = props.species?.lifespan_basis
  if (b === 'species') return 'Species-level maximum longevity record'
  if (b === 'genus') return 'Estimated from genus median'
  if (b === 'family') return 'Estimated from family median'
  if (b === 'order') return 'Estimated from order median'
  if (b === 'class') return 'Estimated from class median'
  return 'Estimated maximum longevity'
})

const sourceMeta = computed(() => {
  const src = props.species?.lifespan_source
  if (src === 'anage-14') {
    return {
      label: 'AnAge 14 (Tacutu et al. 2018)',
      url: 'https://genomics.senescence.info/species/',
    }
  }
  if (src === 'wikidata') {
    return {
      label: 'Wikidata (P2250)',
      url: 'https://www.wikidata.org/',
    }
  }
  if (src === 'wikipedia') {
    return {
      label: 'English Wikipedia',
      url: props.species?.wikipedia_id
        ? `https://en.wikipedia.org/wiki/${encodeURIComponent(props.species.wikipedia_id)}`
        : 'https://en.wikipedia.org/',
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
      class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 py-1"
    >
      <div v-for="stat in stats" :key="stat.label" class="min-w-0">
        <dt>
          <button
            type="button"
            class="cursor-pointer truncate text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted transition-colors hover:text-theme-text"
            :title="stat.title ?? 'About maximum lifespan'"
            @click="emit('select-glossary', 'lifespan')"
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

    <!-- Log-scale lifespan ruler: 1 day to 500 yr -->
    <figure
      v-if="speciesRulerPct != null || cladeRuler"
      class="m-0 mt-5"
      aria-label="Maximum lifespan on a logarithmic scale"
    >
      <div class="relative h-10">
        <div
          v-for="bm in BENCHMARKS"
          :key="bm.label"
          class="absolute bottom-0 flex -translate-x-1/2 flex-col items-center"
          :style="{ left: `${bm.pct}%` }"
          :title="`${bm.label}: ${bm.sub}`"
        >
          <span class="whitespace-nowrap text-[9.5px] leading-tight text-theme-textmuted">
            {{ bm.label }}
          </span>
          <span
            class="whitespace-nowrap text-[9px] leading-tight tabular-nums text-theme-textmuted/70"
          >
            {{ bm.sub }}
          </span>
          <span class="mt-0.5 h-2 w-px bg-theme-textmuted/40" />
        </div>
      </div>

      <div class="relative h-1.5 w-full rounded-full bg-[#e4e4e7] dark:bg-white/12">
        <template v-if="cladeRuler">
          <div
            class="absolute inset-y-0 rounded-full bg-[#d97706] opacity-35 dark:bg-[#f59e0b]"
            :style="{ left: `${cladeRuler.left}%`, width: `${cladeRuler.width}%` }"
            :title="`Range ${formatLifespan(minLifespanYears!)} – ${formatLifespan(maxLifespanYears!)}`"
          />
          <span
            v-if="cladeRuler.medPct != null"
            class="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#d97706] ring-2 ring-theme-background dark:bg-[#f59e0b]"
            :style="{ left: `${cladeRuler.medPct}%` }"
            :title="`Median ${formatLifespan(medianLifespanYears!)}`"
          />
        </template>
        <span
          v-else-if="speciesRulerPct != null"
          class="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#d97706] ring-2 ring-theme-background dark:bg-[#f59e0b]"
          :style="{ left: `${speciesRulerPct}%` }"
          :title="`Max lifespan ${formatLifespan(species?.lifespan_years ?? 0)}`"
        />
      </div>

      <figcaption class="mt-1 flex justify-between text-[9.5px] tabular-nums text-theme-textmuted">
        <span>1 day</span>
        <span>
          <template v-if="cladeRuler && minLifespanYears != null && maxLifespanYears != null">
            range {{ formatLifespan(minLifespanYears) }} – {{ formatLifespan(maxLifespanYears) }} ·
            log scale
          </template>
          <template v-else-if="species?.lifespan_years != null">
            {{ formatLifespan(species.lifespan_years) }} · log scale
          </template>
        </span>
        <span>500 yr</span>
      </figcaption>
    </figure>

    <!-- Provenance footer -->
    <p v-if="mode === 'species'" class="mt-3 text-[11px] leading-relaxed text-theme-textmuted">
      {{ basisSentence }}.
      <template v-if="sourceMeta">
        <span class="text-theme-textmuted/60"> Sources: </span>
        <a
          :href="sourceMeta.url"
          target="_blank"
          rel="noopener noreferrer"
          class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text hover:decoration-theme-text"
        >
          {{ sourceMeta.label }}
        </a>
      </template>
    </p>
    <p v-else class="mt-3 text-[11px] leading-relaxed text-theme-textmuted">
      Compiled from species, genus, and family longevity records in AnAge 14, Wikidata, and
      Wikipedia.
    </p>
  </div>
</template>
