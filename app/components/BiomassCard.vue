<script setup lang="ts">
import { computed, ref } from '#imports'
import {
  BIOMASS_TOTAL_GTC,
  formatGtC,
  getBiomassByTaxid,
  getBiomassNode,
  getBiomassReference,
} from '~/utils/biomass'
import type { SpeciesRow } from '#shared/types/genomes'
import type { GlossaryTermId } from '~/utils/glossary'

const props = defineProps<{
  taxid: number | null | undefined
  species?: SpeciesRow | null
}>()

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

const refs = computed(() => {
  if (!biomass.value) return []
  return biomass.value.refIds
    .map(id => getBiomassReference(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
})
</script>

<template>
  <div
    v-if="biomass && progress"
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
      <div class="flex items-center gap-1.5">
        <div
          v-if="parentNode"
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
        <span
          class="rounded bg-theme-surface px-1.5 py-0.5 font-mono text-[10px] text-theme-textmuted"
        >
          {{ biomass.uncertaintyFold }}
        </span>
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
