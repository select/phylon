<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from '#imports'
import EvolutionaryTimeline from '~/components/EvolutionaryTimeline.vue'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { useRightPanelResize } from '~/composables/useRightPanelResize'
import { formatGtC, getBiomassByTaxid, getBiomassReference } from '~/utils/biomass'
import {
  ASSEMBLY_LEVEL_CHIP,
  DOMAIN_META,
  TAXON_ICON_BY_TAXID,
  formatGenomeSize,
  formatNumber,
  formatPercent,
} from '~/utils/format'
import type { GlossaryTermId } from '~/utils/glossary'
import type { GeoSpanSelection, SummaryResponse, TaxonDetailResponse } from '#shared/types/genomes'

const { getTaxonDetail, getSummary } = useGenomesDb()
const { panelWidth, isResizing, startResize, resetWidth } = useRightPanelResize()

const DOMAIN_TAXID_MAP: Record<string, number> = {
  Bacteria: 2,
  Eukaryota: 2759,
  Archaea: 2157,
  Viruses: 10239,
}

const props = defineProps<{
  taxid: number | null
}>()

const emit = defineEmits<{
  close: []
  'select-taxon': [payload: { taxid: number; name: string; speciesCount: number }]
  'select-geo': [span: GeoSpanSelection]
  'select-glossary': [termId: GlossaryTermId]
}>()

const detail = ref<TaxonDetailResponse | null>(null)
const lifeSummary = ref<SummaryResponse | null>(null)
const loading = ref(false)

const taxonBiomass = computed(() => {
  const taxid = detail.value?.node.taxid
  return taxid != null ? (getBiomassByTaxid(taxid) ?? null) : null
})

const taxonBiomassRefs = computed(() => {
  if (!taxonBiomass.value) return []
  return taxonBiomass.value.refIds
    .map(id => getBiomassReference(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
})
let detailSeq = 0

interface WikiSummary {
  title: string
  description?: string
  extract?: string
  thumbnail?: { source: string; width: number; height: number }
  url?: string
}

const wikiSummary = ref<WikiSummary | null>(null)
const wikiLoading = ref(false)
let wikiAbort: AbortController | null = null

watch(
  () => props.taxid,
  async id => {
    const seq = ++detailSeq
    if (wikiAbort) {
      wikiAbort.abort()
      wikiAbort = null
    }
    detail.value = null
    lifeSummary.value = null
    wikiSummary.value = null
    if (!id) {
      loading.value = false
      wikiLoading.value = false
      return
    }

    loading.value = true
    try {
      const [res, summaryRes] = await Promise.all([
        getTaxonDetail({ taxid: id }),
        id === 1 ? getSummary() : Promise.resolve(null),
      ])
      if (seq !== detailSeq) return
      detail.value = res
      lifeSummary.value = summaryRes

      const wikiId = res.node.wikipedia_id
      if (wikiId && typeof window !== 'undefined') {
        const wController = new AbortController()
        wikiAbort = wController
        wikiLoading.value = true
        try {
          const wRes = await fetch(
            `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiId)}`,
            { signal: wController.signal }
          )
          if (wRes.ok && !wController.signal.aborted) {
            const wData = (await wRes.json()) as {
              title?: string
              description?: string
              extract?: string
              thumbnail?: { source: string; width: number; height: number }
              content_urls?: { desktop?: { page?: string } }
            }
            wikiSummary.value = {
              title: wData.title ?? wikiId.replace(/_/g, ' '),
              description: wData.description,
              extract: wData.extract,
              thumbnail: wData.thumbnail,
              url: wData.content_urls?.desktop?.page,
            }
          }
        } catch {
          // Ignore abort / network errors
        } finally {
          if (!wController.signal.aborted) wikiLoading.value = false
        }
      }
    } catch {
      // Ignore transient errors
    } finally {
      if (seq === detailSeq) loading.value = false
    }
  },
  { immediate: true }
)

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.taxid) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <aside
    v-if="taxid"
    class="relative flex h-full w-full shrink-0 flex-col overflow-y-auto border-l border-theme-border bg-theme-background p-5 scrollbar-thin"
    :class="[panelWidth != null ? '' : 'md:w-[400px] lg:w-[440px]']"
    :style="panelWidth != null ? { width: `${panelWidth}px` } : undefined"
    aria-label="Taxon details"
  >
    <!-- Draggable left-edge resize handle -->
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize right panel"
      title="Drag to resize panel (double-click to reset)"
      class="absolute inset-y-0 left-0 z-30 w-1.5 -translate-x-1/2 cursor-col-resize select-none transition-colors hover:bg-[#2383e2]/40"
      :class="isResizing ? 'bg-[#2383e2]/55' : ''"
      @pointerdown.prevent="startResize"
      @dblclick.prevent="resetWidth"
    />
    <div v-if="loading && !detail" class="space-y-4">
      <div class="flex items-center justify-between">
        <div class="skeleton h-5 w-28" />
        <button
          type="button"
          class="n-btn px-1.5 text-theme-textmuted"
          aria-label="Close taxon panel"
          @click="emit('close')"
        >
          <span class="i-carbon-close text-base" />
        </button>
      </div>
      <div class="skeleton h-7 w-56" />
      <div class="grid grid-cols-3 gap-2">
        <div class="skeleton h-16 rounded-lg" />
        <div class="skeleton h-16 rounded-lg" />
        <div class="skeleton h-16 rounded-lg" />
      </div>
      <div class="skeleton h-28 rounded-lg" />
    </div>

    <template v-else-if="detail">
      <!-- Header -->
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="n-chip bg-theme-hover text-theme-textmuted">
              {{ detail.node.rank !== 'no rank' ? detail.node.rank : 'clade' }}
            </span>
            <span class="font-mono text-xs text-theme-textmuted">
              taxid:{{ detail.node.taxid }}
            </span>
          </div>
          <h2 class="mt-2 text-xl font-bold leading-tight text-theme-text">
            {{ detail.node.taxid === 1 ? 'Tree of Life' : detail.node.name }}
          </h2>
          <nav
            v-if="detail.ancestors.length"
            aria-label="Taxon ancestry breadcrumb"
            class="mt-1.5 flex flex-wrap items-center gap-0.5 text-xs text-theme-textmuted"
          >
            <template v-for="(anc, idx) in detail.ancestors" :key="anc.taxid">
              <span v-if="idx > 0" class="text-theme-textmuted/50">/</span>
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text"
                @click="emit('select-taxon', { taxid: anc.taxid, name: anc.name, speciesCount: 1 })"
              >
                <span
                  v-if="TAXON_ICON_BY_TAXID[anc.taxid]"
                  :class="TAXON_ICON_BY_TAXID[anc.taxid]"
                  class="text-xs opacity-80"
                  aria-hidden="true"
                />
                <span>{{
                  anc.taxid === 1 ? 'Life' : anc.taxid === 131567 ? 'Cellular organisms' : anc.name
                }}</span>
              </button>
            </template>
          </nav>
        </div>

        <button
          type="button"
          class="n-btn shrink-0 px-1.5 text-theme-textmuted"
          aria-label="Close taxon panel"
          @click="emit('close')"
        >
          <span class="i-carbon-close text-base" />
        </button>
      </div>

      <!-- Wikipedia Preview Card -->
      <div
        v-if="detail.node.wikipedia_id && (wikiLoading || wikiSummary)"
        class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div v-if="wikiLoading" class="flex gap-3">
          <div class="flex-1 space-y-2">
            <div class="skeleton h-3.5 w-32" />
            <div class="skeleton h-3 w-48" />
            <div class="skeleton h-12 w-full" />
          </div>
          <div class="skeleton size-18 shrink-0 rounded-md" />
        </div>

        <div v-else-if="wikiSummary" class="flex items-start gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span
                class="i-mdi-wikipedia shrink-0 text-base text-theme-textmuted"
                aria-hidden="true"
              />
              <a
                :href="
                  wikiSummary.url ??
                  `https://en.wikipedia.org/wiki/${encodeURIComponent(detail.node.wikipedia_id)}`
                "
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex min-w-0 items-center gap-1 text-base font-semibold text-theme-text hover:underline"
              >
                <span class="truncate">{{ wikiSummary.title }}</span>
                <span
                  class="i-mdi-open-in-new shrink-0 text-sm text-theme-textmuted"
                  aria-hidden="true"
                />
              </a>
            </div>
            <p v-if="wikiSummary.description" class="mt-0.5 text-sm text-theme-textmuted">
              {{ wikiSummary.description }}
            </p>
            <p
              v-if="wikiSummary.extract"
              class="mt-2 line-clamp-5 text-base leading-relaxed text-theme-text"
            >
              {{ wikiSummary.extract }}
            </p>
          </div>

          <img
            v-if="wikiSummary.thumbnail"
            :src="wikiSummary.thumbnail.source"
            :alt="wikiSummary.title"
            class="size-20 shrink-0 rounded-md border border-theme-border object-cover"
            loading="lazy"
          />
        </div>
      </div>

      <!-- Life Overview: Callout + Domains + Portals -->
      <template v-if="detail.node.taxid === 1 && lifeSummary">
        <div
          class="mt-4 flex items-start gap-2.5 rounded-lg border border-theme-border bg-theme-surface/50 p-3.5 text-base leading-relaxed text-theme-text"
        >
          <span
            class="i-mdi-lightbulb-outline mt-0.5 shrink-0 text-sm text-theme-textmuted"
            aria-hidden="true"
          />
          <span>
            Indexes <strong>{{ formatNumber(lifeSummary.totalSpecies) }}</strong> species with at
            least one RefSeq genome assembly across
            <strong>{{ formatNumber(lifeSummary.portals.length) }}</strong> linked genome portals.
          </span>
        </div>

        <div class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5">
          <div class="mb-2 text-xs font-medium text-theme-textmuted">Domains</div>
          <div class="flex h-2 overflow-hidden rounded-full bg-theme-hover">
            <div
              v-for="item in lifeSummary.domains"
              :key="item.domain"
              class="h-full min-w-1 first:rounded-l-full last:rounded-r-full"
              :class="DOMAIN_META[item.domain].bar"
              :style="{ width: `${(item.count / (lifeSummary.totalSpecies || 1)) * 100}%` }"
              :title="`${DOMAIN_META[item.domain].label}: ${formatNumber(item.count)}`"
            />
          </div>
          <div class="mt-2.5 flex flex-wrap gap-x-3 gap-y-1.5">
            <button
              v-for="item in lifeSummary.domains"
              :key="item.domain"
              type="button"
              class="flex cursor-pointer items-center gap-1.5 rounded text-xs transition-opacity hover:opacity-80"
              @click="
                emit('select-taxon', {
                  taxid: DOMAIN_TAXID_MAP[item.domain] ?? 1,
                  name: DOMAIN_META[item.domain].label,
                  speciesCount: item.count,
                })
              "
            >
              <span
                class="n-chip inline-flex items-center gap-1 text-[11px]"
                :class="DOMAIN_META[item.domain].chip"
              >
                <span
                  class="inline-block size-3 shrink-0"
                  :class="DOMAIN_META[item.domain].emoji"
                  aria-hidden="true"
                />
                {{ DOMAIN_META[item.domain].label }}
              </span>
              <span class="tabular-nums text-theme-textmuted">
                {{ formatNumber(item.count) }}
                <span class="text-[11px] opacity-75">
                  ({{ formatPercent(item.count, lifeSummary.totalSpecies) }})
                </span>
              </span>
            </button>
          </div>
        </div>
      </template>

      <!-- Summary Stat Cards -->
      <div v-if="detail.stats.sequencedSpecies > 0" class="mt-4 grid grid-cols-3 gap-2 text-xs">
        <div class="rounded-lg border border-theme-border bg-theme-surface/50 p-2.5">
          <div class="text-theme-textmuted">Sequenced</div>
          <div class="mt-0.5 text-sm font-semibold tabular-nums">
            {{ formatNumber(detail.stats.sequencedSpecies) }}
          </div>
          <div class="text-[11px] text-theme-textmuted">RefSeq species</div>
        </div>
        <div class="rounded-lg border border-theme-border bg-theme-surface/50 p-2.5">
          <div class="text-theme-textmuted">Median Size</div>
          <div class="mt-0.5 text-sm font-semibold tabular-nums">
            {{
              detail.stats.medianGenomeSizeBp
                ? formatGenomeSize(detail.stats.medianGenomeSizeBp)
                : '—'
            }}
          </div>
          <div
            v-if="detail.stats.minGenomeSizeBp && detail.stats.maxGenomeSizeBp"
            class="truncate text-[10px] text-theme-textmuted"
          >
            {{ formatGenomeSize(detail.stats.minGenomeSizeBp) }} –
            {{ formatGenomeSize(detail.stats.maxGenomeSizeBp) }}
          </div>
        </div>
        <div class="rounded-lg border border-theme-border bg-theme-surface/50 p-2.5">
          <div class="text-theme-textmuted">Median GC / Genes</div>
          <div class="mt-0.5 text-sm font-semibold tabular-nums">
            {{ detail.stats.medianGcPercent != null ? `${detail.stats.medianGcPercent}%` : '—' }}
          </div>
          <div v-if="detail.stats.medianGeneCount != null" class="text-[11px] text-theme-textmuted">
            ~{{ formatNumber(detail.stats.medianGeneCount) }} genes
          </div>
        </div>
      </div>
      <div
        v-else
        class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3 text-xs text-theme-textmuted"
      >
        No sequenced RefSeq genomes in this branch yet.
      </div>

      <!-- Earth Biomass (when available for this taxon) -->
      <div
        v-if="taxonBiomass"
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
          <span
            class="rounded bg-theme-surface px-1.5 py-0.5 font-mono text-[10px] text-theme-textmuted"
          >
            {{ taxonBiomass.uncertaintyFold }} uncertainty
          </span>
        </div>

        <div class="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
          <div class="flex items-center gap-2">
            <span
              class="inline-block size-2.5 shrink-0 rounded-full"
              :style="{ backgroundColor: taxonBiomass.color }"
              aria-hidden="true"
            />
            <span class="text-lg font-semibold text-theme-text">
              {{ formatGtC(taxonBiomass.gtC) }}
            </span>
          </div>
          <span class="text-xs text-theme-textmuted">
            {{ taxonBiomass.sharePct }}% of Earth (~550 Gt C)
          </span>
        </div>

        <p class="mt-1.5 text-xs leading-relaxed text-theme-textmuted">
          {{ taxonBiomass.uncertaintyNote }}
        </p>

        <div v-if="taxonBiomassRefs.length" class="mt-2.5 flex flex-wrap gap-1.5">
          <a
            v-for="refItem in taxonBiomassRefs"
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

      <!-- Evolutionary Timeline -->
      <div
        v-if="detail.node.age_mya != null || detail.node.branch_length_mya != null"
        class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <button
          type="button"
          class="mb-2 cursor-pointer text-xs font-medium text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
          title="About Evolutionary Timeline"
          @click="emit('select-glossary', 'evolutionary-timeline')"
        >
          Evolutionary Timeline
        </button>
        <EvolutionaryTimeline
          interactive-geo
          :age-mya="detail.node.age_mya"
          :branch-length-mya="detail.node.branch_length_mya"
          @select-geo="emit('select-geo', $event)"
        />
      </div>

      <!-- Genome Coverage & Assembly Levels -->
      <div
        v-if="detail.node.total_species_count > 0 || detail.stats.assemblyLevels.length"
        class="mt-4 space-y-3.5 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div v-if="detail.node.total_species_count > 0">
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <span class="text-xs font-medium text-theme-textmuted">Genome coverage</span>
            <span class="font-mono text-xs font-medium tabular-nums text-theme-text">
              {{ formatNumber(detail.stats.sequencedSpecies) }} /
              {{ formatNumber(detail.node.total_species_count) }}
              <span class="font-normal text-theme-textmuted">
                ({{
                  formatPercent(detail.stats.sequencedSpecies, detail.node.total_species_count)
                }})
              </span>
            </span>
          </div>
          <div class="h-2 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15">
            <div
              v-if="detail.stats.sequencedSpecies > 0"
              class="h-full rounded-full bg-[#6366f1] transition-all"
              :style="{
                width: `${Math.max(
                  1,
                  Math.min(
                    100,
                    (detail.stats.sequencedSpecies / detail.node.total_species_count) * 100
                  )
                )}%`,
              }"
            />
          </div>
        </div>

        <div v-if="detail.stats.assemblyLevels.length">
          <button
            type="button"
            class="mb-2 cursor-pointer text-xs font-medium text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
            title="About Assembly Level"
            @click="emit('select-glossary', 'assembly-level')"
          >
            Assembly Levels
          </button>
          <div class="flex h-2 overflow-hidden rounded-full bg-theme-hover">
            <div
              v-for="lvl in detail.stats.assemblyLevels"
              :key="lvl.level"
              class="h-full first:rounded-l-full last:rounded-r-full"
              :class="ASSEMBLY_LEVEL_CHIP[lvl.level] ?? 'bg-theme-border'"
              :style="{
                width: `${(lvl.count / (detail.stats.sequencedSpecies || 1)) * 100}%`,
              }"
              :title="`${lvl.level}: ${formatNumber(lvl.count)}`"
            />
          </div>
          <div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <span
              v-for="lvl in detail.stats.assemblyLevels"
              :key="lvl.level"
              class="flex items-center gap-1"
            >
              <span class="n-chip text-[11px]" :class="ASSEMBLY_LEVEL_CHIP[lvl.level]">
                {{ lvl.level }}
              </span>
              <span class="tabular-nums text-theme-textmuted">
                {{ formatPercent(lvl.count, detail.stats.sequencedSpecies) }}
              </span>
            </span>
          </div>
        </div>
      </div>

      <!-- Sub-clades -->
      <div
        v-if="detail.children.length"
        class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div class="mb-2 text-xs font-medium text-theme-textmuted">
          Top Sub-clades ({{ detail.node.child_count }} total)
        </div>
        <div class="divide-y divide-theme-border/60 text-xs">
          <button
            v-for="child in detail.children"
            :key="child.taxid"
            type="button"
            class="flex w-full cursor-pointer items-center justify-between gap-2 py-1.5 text-left transition-colors hover:text-[#2383e2]"
            :class="child.species_count === 0 ? 'opacity-50' : ''"
            @click="
              emit('select-taxon', {
                taxid: child.taxid,
                name: child.name ?? `Taxon ${child.taxid}`,
                speciesCount: child.species_count,
              })
            "
          >
            <span class="truncate font-medium">{{ child.name }}</span>
            <span class="shrink-0 tabular-nums text-theme-textmuted">
              {{ formatNumber(child.species_count) }}
            </span>
          </button>
        </div>
      </div>

      <!-- Genome Portals (Life node overview) -->
      <div
        v-if="detail.node.taxid === 1 && lifeSummary?.portals.length"
        class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div class="mb-2 text-xs font-medium text-theme-textmuted">
          Genome Portals ({{ lifeSummary.portals.length }})
        </div>
        <div class="divide-y divide-theme-border/60 text-xs">
          <a
            v-for="portal in lifeSummary.portals"
            :key="portal.id"
            :href="portal.url"
            target="_blank"
            rel="noopener noreferrer"
            class="block py-2 transition-colors hover:text-[#2383e2]"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium underline decoration-theme-border underline-offset-2">
                {{ portal.name }}
              </span>
              <span class="n-chip shrink-0 bg-theme-hover text-[10px] text-theme-textmuted">
                {{ portal.category }}
              </span>
            </div>
            <p class="mt-0.5 text-[11px] text-theme-textmuted">
              {{ portal.coverage }} · {{ portal.description }}
            </p>
          </a>
        </div>
      </div>

      <!-- References & Data Sources (Life node overview) -->
      <div
        v-if="detail.node.taxid === 1"
        class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div class="mb-2 text-xs font-medium text-theme-textmuted">
          References &amp; Data Sources
        </div>
        <div class="space-y-2 text-[11px] leading-relaxed text-theme-textmuted">
          <div>
            <a
              href="https://timetree.org"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-theme-text underline decoration-theme-border underline-offset-2 hover:text-[#2383e2]"
            >
              TimeTree 5
            </a>
            <span>
              — Divergence times &amp; evolutionary branch lengths (for research &amp; teaching).
            </span>
            <a
              href="https://doi.org/10.1093/molbev/msac174"
              target="_blank"
              rel="noopener noreferrer"
              class="ml-1 text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
            >
              Kumar et al. (2022), Mol. Biol. Evol.
            </a>
          </div>
          <div>
            <a
              href="https://www.ncbi.nlm.nih.gov/refseq/"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-theme-text underline decoration-theme-border underline-offset-2 hover:text-[#2383e2]"
            >
              NCBI RefSeq &amp; Taxonomy
            </a>
            <span> — Reference genome assemblies, annotations, and taxonomic hierarchy. </span>
            <a
              href="https://doi.org/10.1093/nar/gkv1189"
              target="_blank"
              rel="noopener noreferrer"
              class="text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
            >
              O'Leary et al. (2016)
            </a>
            <span> · </span>
            <a
              href="https://doi.org/10.1093/database/baaa062"
              target="_blank"
              rel="noopener noreferrer"
              class="text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
            >
              Schoch et al. (2020)
            </a>
          </div>
          <div>
            <a
              href="https://opentreeoflife.org"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-theme-text underline decoration-theme-border underline-offset-2 hover:text-[#2383e2]"
            >
              Open Tree of Life
            </a>
            <span>
              — Resolved synthetic phylogenetic topology across domains &amp; major clades (CC0).
            </span>
            <a
              href="https://doi.org/10.1073/pnas.1423041112"
              target="_blank"
              rel="noopener noreferrer"
              class="ml-1 text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
            >
              Hinchliff et al. (2015), PNAS
            </a>
          </div>
          <div>
            <a
              href="https://itol.embl.de"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-theme-text underline decoration-theme-border underline-offset-2 hover:text-[#2383e2]"
            >
              iTOL v6 (Interactive Tree of Life)
            </a>
            <span> — Rectangular phylogram &amp; clade-hover visualization design. </span>
            <a
              href="https://doi.org/10.1093/nar/gkae268"
              target="_blank"
              rel="noopener noreferrer"
              class="text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
            >
              Letunic &amp; Bork (2024)
            </a>
          </div>
          <div>
            <a
              href="https://www.wikidata.org"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-theme-text underline decoration-theme-border underline-offset-2 hover:text-[#2383e2]"
            >
              Wikidata &amp; Wikipedia
            </a>
            <span> — Taxon identifiers (P685) and clade/species summaries.</span>
          </div>
        </div>
      </div>

      <!-- External Links -->
      <div class="mt-4 flex flex-wrap gap-2">
        <a
          :href="`https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?id=${detail.node.taxid}`"
          target="_blank"
          rel="noopener noreferrer"
          class="n-btn border border-theme-border bg-theme-surface text-xs text-theme-text"
        >
          <span class="i-carbon-tree-view" />
          NCBI Taxonomy
        </a>
        <a
          v-if="detail.node.wikipedia_id"
          :href="`https://en.wikipedia.org/wiki/${encodeURIComponent(detail.node.wikipedia_id)}`"
          target="_blank"
          rel="noopener noreferrer"
          class="n-btn border border-theme-border bg-theme-surface text-xs text-theme-text"
        >
          <span class="i-mdi-wikipedia" />
          Wikipedia
        </a>
      </div>
    </template>
  </aside>
</template>
