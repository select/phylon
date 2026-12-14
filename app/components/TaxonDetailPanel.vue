<script setup lang="ts">
import { computed, ref, watch } from '#imports'
import BiomassCard from '~/components/BiomassCard.vue'
import EvolutionaryTimelineCard from '~/components/EvolutionaryTimelineCard.vue'
import OrganismSizeCard from '~/components/OrganismSizeCard.vue'
import RightDetailDrawer from '~/components/RightDetailDrawer.vue'
import StoryChapter from '~/components/StoryChapter.vue'
import StoryProse from '~/components/StoryProse.vue'
import WikipediaCard from '~/components/WikipediaCard.vue'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { formatGtC, getBiomassByTaxid } from '~/utils/biomass'
import {
  ASSEMBLY_LEVEL_CHIP,
  DOMAIN_META,
  TAXON_ICON_BY_TAXID,
  formatEvolutionaryTime,
  formatGenomeSize,
  formatNumber,
  formatPercent,
} from '~/utils/format'
import {
  buildCladeGenomeStory,
  buildCladeSizeStory,
  buildCladeTimeStory,
  formatPct,
  type StoryToken,
} from '~/utils/speciesStory'
import type { GlossaryTermId } from '~/utils/glossary'
import type { GeoSpanSelection, SummaryResponse, TaxonDetailResponse } from '#shared/types/genomes'

const { getTaxonDetail, getSummary } = useGenomesDb()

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
let detailSeq = 0

watch(
  () => props.taxid,
  async id => {
    const seq = ++detailSeq
    detail.value = null
    lifeSummary.value = null
    if (!id) {
      loading.value = false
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
    } catch {
      // Ignore transient errors
    } finally {
      if (seq === detailSeq) loading.value = false
    }
  },
  { immediate: true }
)

// ---------------------------------------------------------------------------
// Editorial story
// ---------------------------------------------------------------------------

const ITALIC_RANKS = new Set(['genus', 'subgenus', 'species', 'subspecies'])

const rankLabel = computed(() => {
  const rank = detail.value?.node.rank
  return rank && rank !== 'no rank' ? rank : 'clade'
})

const displayName = computed(() => {
  const n = detail.value?.node
  if (!n) return ''
  return n.taxid === 1 ? 'Tree of Life' : (n.name ?? `Taxon ${n.taxid}`)
})

const hasTimeline = computed(() => {
  const n = detail.value?.node
  return Boolean(n && (n.age_mya != null || n.branch_length_mya != null))
})

const timeStory = computed<StoryToken[]>(() => {
  const n = detail.value?.node
  return n ? buildCladeTimeStory(n.age_mya, n.branch_length_mya) : []
})

const timeMeta = computed(() => {
  const n = detail.value?.node
  if (!n) return null
  const split = (n.age_mya ?? 0) + (n.branch_length_mya ?? 0)
  return split > 0 ? formatEvolutionaryTime(split) : null
})

const biomassNode = computed(() => {
  const id = detail.value?.node.taxid
  return id != null ? (getBiomassByTaxid(id) ?? null) : null
})

const genomeStory = computed<StoryToken[]>(() => {
  const d = detail.value
  if (!d) return []
  return buildCladeGenomeStory({
    sequenced: d.stats.sequencedSpecies,
    described: d.node.total_species_count,
    minBp: d.stats.minGenomeSizeBp,
    maxBp: d.stats.maxGenomeSizeBp,
    medianBp: d.stats.medianGenomeSizeBp,
    medianGc: d.stats.medianGcPercent,
    medianGenes: d.stats.medianGeneCount,
  })
})

const sizeStory = computed<StoryToken[]>(() => {
  const st = detail.value?.stats
  if (!st) return []
  return buildCladeSizeStory({
    sized: st.sizedSpecies,
    sequenced: st.sequencedSpecies,
    minLengthM: st.minBodyLengthM,
    maxLengthM: st.maxBodyLengthM,
    medianLengthM: st.medianBodyLengthM,
    medianVolumeM3: st.medianBodyVolumeM3,
  })
})

const coveragePct = computed(() => {
  const d = detail.value
  if (!d || d.node.total_species_count <= 0) return null
  return Math.min(100, (d.stats.sequencedSpecies / d.node.total_species_count) * 100)
})

const genomeStats = computed(() => {
  const st = detail.value?.stats
  if (!st) return []
  return [
    {
      label: 'Sequenced',
      value: formatNumber(st.sequencedSpecies),
      glossary: 'genome-size' as GlossaryTermId,
    },
    {
      label: 'Median size',
      value: st.medianGenomeSizeBp ? formatGenomeSize(st.medianGenomeSizeBp) : '—',
      glossary: 'genome-size' as GlossaryTermId,
    },
    {
      label: 'Median GC',
      value: st.medianGcPercent != null ? `${st.medianGcPercent}%` : '—',
      glossary: 'gc-content' as GlossaryTermId,
    },
    {
      label: 'Genes',
      value: st.medianGeneCount != null ? `~${formatNumber(st.medianGeneCount)}` : '—',
      glossary: 'total-genes' as GlossaryTermId,
    },
  ]
})

const maxChildCount = computed(() =>
  Math.max(1, ...(detail.value?.children.map(c => c.species_count) ?? [0]))
)

const lifeLead = computed<StoryToken[]>(() => {
  const ls = lifeSummary.value
  if (!ls) return []
  return [
    'This atlas indexes ',
    { kind: 'num', text: formatNumber(ls.totalSpecies) },
    ' species with at least one RefSeq genome assembly, linked to ',
    { kind: 'num', text: formatNumber(ls.portals.length) },
    ' specialist genome portals.',
  ]
})
</script>

<template>
  <RightDetailDrawer v-if="taxid" label="Taxon details" @close="emit('close')">
    <div v-if="loading && !detail" class="space-y-3">
      <div class="flex items-center justify-between">
        <div class="skeleton h-5 w-28" />
        <button
          type="button"
          class="n-btn -mr-1.5 px-1.5 text-theme-textmuted"
          aria-label="Close taxon panel"
          @click="emit('close')"
        >
          <span class="i-carbon-close text-base" />
        </button>
      </div>
      <div class="skeleton h-8 w-56" />
      <div class="skeleton h-3 w-40" />
      <div class="skeleton mt-4 aspect-[16/9] w-full rounded-md" />
      <div class="mt-1.5 flex items-center justify-between gap-2">
        <div class="skeleton h-3 w-36" />
        <div class="skeleton h-3 w-16" />
      </div>
      <div class="mt-3.5 space-y-2">
        <div class="skeleton h-4 w-2/3" />
        <div class="skeleton h-3.5 w-full" />
        <div class="skeleton h-3.5 w-full" />
        <div class="skeleton h-3.5 w-11/12" />
        <div class="skeleton h-3.5 w-3/4" />
      </div>
    </div>

    <article v-else-if="detail" class="pb-4">
      <!-- Masthead -->
      <header>
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <span class="n-chip bg-theme-hover capitalize text-theme-textmuted">
              {{ rankLabel }}
            </span>
            <span class="font-mono text-[11px] text-theme-textmuted">
              taxid {{ detail.node.taxid }}
            </span>
          </div>
          <button
            type="button"
            class="n-btn -mr-1.5 shrink-0 px-1.5 text-theme-textmuted"
            title="Close (Esc)"
            aria-label="Close taxon panel"
            @click="emit('close')"
          >
            <span class="i-carbon-close text-base" />
          </button>
        </div>

        <h2
          class="mt-3 text-balance font-serif text-[28px] font-medium leading-[1.1] tracking-tight text-theme-text"
          :class="ITALIC_RANKS.has(detail.node.rank ?? '') ? 'italic' : ''"
        >
          {{ displayName }}
        </h2>

        <nav
          v-if="detail.ancestors.length"
          aria-label="Taxon ancestry breadcrumb"
          class="-ml-1 mt-2 flex flex-wrap items-center gap-0.5 text-xs text-theme-textmuted"
        >
          <template v-for="(anc, idx) in detail.ancestors" :key="anc.taxid">
            <span
              v-if="idx > 0"
              class="i-mdi-chevron-right text-xs opacity-40"
              aria-hidden="true"
            />
            <button
              type="button"
              class="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-theme-hover hover:text-theme-text"
              :title="anc.rank && anc.rank !== 'no rank' ? `${anc.rank}: ${anc.name}` : anc.name"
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
      </header>

      <!-- Portrait + lead paragraph -->
      <WikipediaCard variant="hero" :wikipedia-id="detail.node.wikipedia_id" />

      <!-- Life overview: lead + domain composition -->
      <template v-if="detail.node.taxid === 1 && lifeSummary">
        <StoryProse class="mt-5" size="lead" :tokens="lifeLead" />
        <figure class="m-0 mt-4">
          <div class="flex h-3 w-full gap-px overflow-hidden rounded-sm bg-theme-hover">
            <div
              v-for="item in lifeSummary.domains"
              :key="item.domain"
              class="h-full min-w-1 first:rounded-l-sm last:rounded-r-sm"
              :class="DOMAIN_META[item.domain].bar"
              :style="{ width: `${(item.count / (lifeSummary.totalSpecies || 1)) * 100}%` }"
              :title="`${DOMAIN_META[item.domain].label}: ${formatNumber(item.count)}`"
            />
          </div>
          <ul class="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
            <li v-for="item in lifeSummary.domains" :key="item.domain">
              <button
                type="button"
                class="flex w-full min-w-0 cursor-pointer items-baseline gap-1.5 text-left text-[11.5px] hover:text-theme-text"
                @click="
                  emit('select-taxon', {
                    taxid: DOMAIN_TAXID_MAP[item.domain] ?? 1,
                    name: DOMAIN_META[item.domain].label,
                    speciesCount: item.count,
                  })
                "
              >
                <span
                  class="inline-block size-2 shrink-0 translate-y-px rounded-full"
                  :class="DOMAIN_META[item.domain].bar"
                />
                <span class="min-w-0 flex-1 truncate text-theme-text hover:underline">
                  {{ DOMAIN_META[item.domain].label }}
                </span>
                <span class="shrink-0 tabular-nums text-theme-textmuted">
                  {{ formatNumber(item.count) }}
                </span>
                <span class="w-9 shrink-0 text-right font-medium tabular-nums text-theme-text">
                  {{ formatPercent(item.count, lifeSummary.totalSpecies) }}
                </span>
              </button>
            </li>
          </ul>
          <figcaption class="mt-2 text-[10.5px] text-theme-textmuted">
            Sequenced species by domain.
          </figcaption>
        </figure>
      </template>

      <!-- Chapter: Evolution -->
      <section v-if="hasTimeline" aria-label="Evolution">
        <StoryChapter title="Evolution" :meta="timeMeta">
          <StoryProse
            v-if="timeStory.length"
            size="lead"
            :tokens="timeStory"
            @select-geo="emit('select-geo', $event)"
            @select-glossary="emit('select-glossary', $event)"
          />
          <figure class="m-0 mt-4">
            <EvolutionaryTimelineCard
              variant="bare"
              :age-mya="detail.node.age_mya"
              :branch-length-mya="detail.node.branch_length_mya"
              @select-geo="emit('select-geo', $event)"
              @select-glossary="emit('select-glossary', $event)"
            />
          </figure>
        </StoryChapter>
      </section>

      <!-- Chapter: Size -->
      <section v-if="detail.stats.sizedSpecies > 0" aria-label="Size">
        <StoryChapter
          title="Size"
          :meta="`${formatNumber(detail.stats.sizedSpecies)} species measured`"
        >
          <StoryProse
            v-if="sizeStory.length"
            class="mb-4"
            size="lead"
            :tokens="sizeStory"
            @select-glossary="emit('select-glossary', $event)"
          />
          <OrganismSizeCard
            mode="clade"
            :taxid="detail.node.taxid"
            :ancestor-taxids="detail.ancestors.map(a => a.taxid)"
            :sized-species="detail.stats.sizedSpecies"
            :min-body-length-m="detail.stats.minBodyLengthM"
            :max-body-length-m="detail.stats.maxBodyLengthM"
            :median-body-length-m="detail.stats.medianBodyLengthM"
            :min-body-volume-m3="detail.stats.minBodyVolumeM3"
            :max-body-volume-m3="detail.stats.maxBodyVolumeM3"
            :median-body-volume-m3="detail.stats.medianBodyVolumeM3"
            @select-glossary="emit('select-glossary', $event)"
          />
        </StoryChapter>
      </section>

      <!-- Chapter: Weight on Earth -->
      <section v-if="biomassNode" aria-label="Weight on Earth">
        <StoryChapter title="Weight on Earth" :meta="formatGtC(biomassNode.gtC)">
          <BiomassCard
            variant="bare"
            :taxid="detail.node.taxid"
            @select-glossary="emit('select-glossary', $event)"
          />
        </StoryChapter>
      </section>

      <!-- Chapter: Genomes -->
      <section aria-label="Genomes">
        <StoryChapter
          title="Genomes"
          :meta="
            coveragePct != null
              ? `${formatPct(coveragePct)} sequenced`
              : `${formatNumber(detail.stats.sequencedSpecies)} sequenced`
          "
        >
          <StoryProse
            size="lead"
            :tokens="genomeStory"
            @select-glossary="emit('select-glossary', $event)"
          />

          <template v-if="detail.stats.sequencedSpecies > 0">
            <dl class="mt-4 grid grid-cols-4 gap-x-3 border-y border-theme-border py-3">
              <div v-for="stat in genomeStats" :key="stat.label" class="min-w-0">
                <dt>
                  <button
                    type="button"
                    class="cursor-pointer truncate text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted transition-colors hover:text-theme-text"
                    :title="`About ${stat.label}`"
                    @click="emit('select-glossary', stat.glossary)"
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

            <!-- Figure: coverage -->
            <figure v-if="coveragePct != null" class="m-0 mt-6">
              <div class="flex items-baseline justify-between gap-2">
                <span class="text-xs font-medium text-theme-text">Genome coverage</span>
                <span class="text-[10.5px] tabular-nums text-theme-textmuted">
                  {{ formatNumber(detail.stats.sequencedSpecies) }} of
                  {{ formatNumber(detail.node.total_species_count) }} described species
                </span>
              </div>
              <div class="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-theme-hover">
                <div
                  class="h-full rounded-full bg-[#6366f1] transition-all"
                  :style="{ width: `${Math.max(1, coveragePct)}%` }"
                />
              </div>
            </figure>

            <!-- Figure: assembly levels -->
            <figure v-if="detail.stats.assemblyLevels.length" class="m-0 mt-6">
              <button
                type="button"
                class="cursor-pointer text-xs font-medium text-theme-text hover:underline"
                title="About assembly level"
                @click="emit('select-glossary', 'assembly-level')"
              >
                Assembly completeness
              </button>
              <div class="mt-2.5 flex h-3 w-full gap-px overflow-hidden rounded-sm bg-theme-hover">
                <div
                  v-for="lvl in detail.stats.assemblyLevels"
                  :key="lvl.level"
                  class="h-full first:rounded-l-sm last:rounded-r-sm"
                  :class="ASSEMBLY_LEVEL_CHIP[lvl.level] ?? 'bg-theme-border'"
                  :style="{ width: `${(lvl.count / (detail.stats.sequencedSpecies || 1)) * 100}%` }"
                  :title="`${lvl.level}: ${formatNumber(lvl.count)}`"
                />
              </div>
              <ul class="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
                <li
                  v-for="lvl in detail.stats.assemblyLevels"
                  :key="lvl.level"
                  class="flex min-w-0 items-baseline gap-1.5 text-[11.5px]"
                >
                  <span
                    class="inline-block size-2 shrink-0 translate-y-px rounded-full"
                    :class="ASSEMBLY_LEVEL_CHIP[lvl.level] ?? 'bg-theme-border'"
                  />
                  <span class="min-w-0 flex-1 truncate text-theme-textmuted">{{ lvl.level }}</span>
                  <span class="shrink-0 font-medium tabular-nums text-theme-text">
                    {{ formatPercent(lvl.count, detail.stats.sequencedSpecies) }}
                  </span>
                </li>
              </ul>
            </figure>
          </template>
        </StoryChapter>
      </section>

      <!-- Chapter: Sub-clades -->
      <section v-if="detail.children.length" aria-label="Sub-clades">
        <StoryChapter title="Sub-clades" :meta="`${formatNumber(detail.node.child_count)} total`">
          <ul class="divide-y divide-theme-border/70">
            <li v-for="child in detail.children" :key="child.taxid">
              <button
                type="button"
                class="group/child flex w-full cursor-pointer items-center gap-3 py-2 text-left"
                :class="child.species_count === 0 ? 'opacity-50' : ''"
                @click="
                  emit('select-taxon', {
                    taxid: child.taxid,
                    name: child.name ?? `Taxon ${child.taxid}`,
                    speciesCount: child.species_count,
                  })
                "
              >
                <span
                  class="min-w-0 flex-1 truncate text-[13px] text-theme-text group-hover/child:underline"
                  :class="ITALIC_RANKS.has(child.rank ?? '') ? 'italic' : ''"
                >
                  {{ child.taxid === 131567 ? 'Cellular organisms' : child.name }}
                </span>
                <span class="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-theme-hover">
                  <span
                    class="block h-full rounded-full bg-theme-textmuted/60 group-hover/child:bg-[#2383e2]"
                    :style="{ width: `${(child.species_count / maxChildCount) * 100}%` }"
                  />
                </span>
                <span class="w-14 shrink-0 text-right text-xs tabular-nums text-theme-textmuted">
                  {{ formatNumber(child.species_count) }}
                </span>
              </button>
            </li>
          </ul>
          <p class="mt-1.5 text-[10.5px] text-theme-textmuted">Species count per sub-clade.</p>
        </StoryChapter>
      </section>

      <!-- Chapter: Genome portals (Life) -->
      <section
        v-if="detail.node.taxid === 1 && lifeSummary?.portals.length"
        aria-label="Genome portals"
      >
        <StoryChapter title="Genome portals" :meta="`${lifeSummary.portals.length}`">
          <ul class="divide-y divide-theme-border/70">
            <li v-for="portal in lifeSummary.portals" :key="portal.id">
              <a
                :href="portal.url"
                target="_blank"
                rel="noopener noreferrer"
                class="group/portal block py-2.5"
              >
                <div class="flex items-baseline justify-between gap-2">
                  <span
                    class="text-[13px] font-medium text-theme-text group-hover/portal:underline"
                  >
                    {{ portal.name }}
                  </span>
                  <span
                    class="shrink-0 text-[10px] uppercase tracking-[0.08em] text-theme-textmuted"
                  >
                    {{ portal.category }}
                  </span>
                </div>
                <p class="mt-0.5 text-[11.5px] leading-relaxed text-theme-textmuted">
                  {{ portal.coverage }} · {{ portal.description }}
                </p>
              </a>
            </li>
          </ul>
        </StoryChapter>
      </section>

      <!-- Chapter: Sources (Life) -->
      <section v-if="detail.node.taxid === 1" aria-label="Sources">
        <StoryChapter title="Sources" meta="7">
          <ol class="space-y-2 text-[11.5px] leading-relaxed text-theme-textmuted">
            <li>
              <a
                href="https://timetree.org"
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-theme-text hover:underline"
                >TimeTree 5</a
              >. Divergence times and branch lengths.
              <a
                href="https://doi.org/10.1093/molbev/msac174"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >Kumar et al. 2022, Mol. Biol. Evol.</a
              >
            </li>
            <li>
              <a
                href="https://www.ncbi.nlm.nih.gov/refseq/"
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-theme-text hover:underline"
                >NCBI RefSeq &amp; Taxonomy</a
              >. Reference assemblies, annotations and taxonomic hierarchy.
              <a
                href="https://doi.org/10.1093/nar/gkv1189"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >O'Leary et al. 2016</a
              >
              ·
              <a
                href="https://doi.org/10.1093/database/baaa062"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >Schoch et al. 2020</a
              >
            </li>
            <li>
              <a
                href="https://opentreeoflife.org"
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-theme-text hover:underline"
                >Open Tree of Life</a
              >. Synthetic phylogenetic topology across domains and major clades (CC0).
              <a
                href="https://doi.org/10.1073/pnas.1423041112"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >Hinchliff et al. 2015, PNAS</a
              >
            </li>
            <li>
              <a
                href="https://itol.embl.de"
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-theme-text hover:underline"
                >iTOL v6</a
              >. Rectangular phylogram and clade-hover visualization design.
              <a
                href="https://doi.org/10.1093/nar/gkae268"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >Letunic &amp; Bork 2024</a
              >
            </li>
            <li>
              <button
                type="button"
                class="cursor-pointer font-medium text-theme-text hover:underline"
                @click="emit('select-glossary', 'biomass')"
              >
                Earth Biomass Distribution</button
              >. Global carbon biomass across domains and clades.
              <a
                href="https://doi.org/10.1073/pnas.1711842115"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >Bar-On et al. 2018, PNAS</a
              >
              ·
              <a
                href="https://doi.org/10.1073/pnas.2204892120"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >Greenspoon et al. 2023</a
              >
            </li>
            <li>
              <button
                type="button"
                class="cursor-pointer font-medium text-theme-text hover:underline"
                @click="emit('select-glossary', 'body-size')"
              >
                Individual Organism Size, Mass &amp; Volume</button
              >. Trait syntheses across prokaryotes, viruses, and eukaryotes:
              <a
                href="https://doi.org/10.1038/s41597-020-0497-4"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >Madin et al. 2020</a
              >
              (Bacteria/Archaea) ·
              <a
                href="https://doi.org/10.1093/nar/gkq901"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >ViralZone/ICTV</a
              >
              (Viruses) ·
              <a
                href="https://doi.org/10.1002/ecy.3344"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >COMBINE 2021</a
              >
              (Mammals) ·
              <a
                href="https://doi.org/10.1111/ele.13898"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >AVONET 2022</a
              >
              (Birds) ·
              <a
                href="https://www.fishbase.org"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >FishBase</a
              >
              ·
              <a
                href="https://doi.org/10.1038/s41597-024-03079-5"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >ReptTraits 2024</a
              >
              ·
              <a
                href="https://doi.org/10.1038/sdata.2017.123"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >AmphiBIO</a
              >
              ·
              <a
                href="https://doi.org/10.1111/jbi.13623"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >GIFT 2020</a
              >
              (Plants) ·
              <a
                href="https://doi.org/10.1007/s13225-020-00466-2"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >FungalTraits</a
              >
              ·
              <a
                href="https://doi.org/10.1186/s12862-015-0570-3"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >Rainford 2016</a
              >
              (Insects) ·
              <a
                href="https://doi.org/10.14284/170"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >WoRMS</a
              >
              ·
              <a
                href="https://doi.org/10.1093/nar/gkp889"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
                >BioNumbers</a
              >.
            </li>
            <li>
              <a
                href="https://www.wikidata.org"
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-theme-text hover:underline"
                >Wikidata &amp; Wikipedia</a
              >. Taxon identifiers (P685), physical traits, and clade summaries.
            </li>
          </ol>
        </StoryChapter>
      </section>

      <!-- Further reading -->
      <footer class="mt-8 border-t border-theme-border pt-3">
        <p class="text-[10px] font-semibold uppercase tracking-[0.12em] text-theme-textmuted">
          Further reading
        </p>
        <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
          <li>
            <a
              :href="`https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?id=${detail.node.taxid}`"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
            >
              <span class="i-carbon-tree-view text-theme-textmuted" aria-hidden="true" />
              NCBI Taxonomy
            </a>
          </li>
          <li v-if="detail.node.wikipedia_id">
            <a
              :href="`https://en.wikipedia.org/wiki/${encodeURIComponent(detail.node.wikipedia_id)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
            >
              <span class="i-mdi-wikipedia text-theme-textmuted" aria-hidden="true" />
              Wikipedia
            </a>
          </li>
        </ul>
      </footer>
    </article>
  </RightDetailDrawer>
</template>
