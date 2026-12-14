<script setup lang="ts">
import { computed, ref, watch } from '#imports'
import AssemblyGauge from '~/components/AssemblyGauge.vue'
import BiomassCard from '~/components/BiomassCard.vue'
import EvolutionaryTimelineCard from '~/components/EvolutionaryTimelineCard.vue'
import HabitatCard from '~/components/HabitatCard.vue'
import HistogramChart from '~/components/HistogramChart.vue'
import OrganismLifespanCard from '~/components/OrganismLifespanCard.vue'
import OrganismSizeCard from '~/components/OrganismSizeCard.vue'
import RightDetailDrawer from '~/components/RightDetailDrawer.vue'
import StoryChapter from '~/components/StoryChapter.vue'
import StoryProse from '~/components/StoryProse.vue'
import WikipediaCard from '~/components/WikipediaCard.vue'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { useRightPanelChapters } from '~/composables/useRightPanelChapters'
import { useSpeciesHabitat } from '~/composables/useSpeciesHabitat'
import { formatGtC, getBiomassByTaxid } from '~/utils/biomass'
import {
  DOMAIN_META,
  TAXON_ICON_BY_TAXID,
  formatEvolutionaryTime,
  formatGenomeSize,
  formatNumber,
  formatPhysicalLength,
  formatPhysicalMass,
  formatPhysicalVolume,
} from '~/utils/format'
import { formatAreaKm2 } from '~/utils/habitat'
import {
  buildGenomeStory,
  buildHabitatStory,
  buildLifespanStory,
  buildSizeStory,
  buildTimeStory,
  formatPct,
} from '~/utils/speciesStory'
import type { GlossaryTermId } from '~/utils/glossary'
import type {
  GeoSpanSelection,
  HistogramData,
  SpeciesRow,
  TaxonDetailResponse,
} from '#shared/types/genomes'

const { getTaxonDetail, getGeneLengths } = useGenomesDb()
const { isFolded } = useRightPanelChapters()

const props = defineProps<{
  species: SpeciesRow | null
}>()

const emit = defineEmits<{
  close: []
  'select-taxon': [payload: { taxid: number; name: string; speciesCount: number }]
  'select-geo': [span: GeoSpanSelection]
  'select-glossary': [termId: GlossaryTermId]
}>()

interface BreakdownItem {
  label: string
  color: string
  pct: number
  bp: number
  note?: string
}

const breakdown = computed<BreakdownItem[]>(() => {
  const sp = props.species
  if (!sp || !sp.genome_size_bp || sp.genome_size_bp <= 0) return []
  const size = sp.genome_size_bp
  const totalGenes = sp.total_gene_count ?? 0
  const protGenes = Math.max(0, sp.protein_coding_gene_count ?? 0)
  const otherGenes = Math.max(0, totalGenes - protGenes)

  if (totalGenes <= 0) {
    return [
      {
        label: 'Unannotated / Intergenic',
        color: 'bg-[#9b9b9b]',
        pct: 100,
        bp: size,
      },
    ]
  }

  const protBp = Math.min(size, protGenes * 1000)
  const otherBp = Math.min(Math.max(0, size - protBp), otherGenes * 1000)
  const restBp = Math.max(0, size - protBp - otherBp)

  const isEuk = sp.domain === 'Eukaryota'
  const intronsBp = isEuk ? restBp * 0.28 : 0
  const transposonsBp = isEuk ? restBp * 0.42 : restBp * 0.15
  const repeatsBp = isEuk ? restBp * 0.1 : restBp * 0.05
  const intergenicBp = Math.max(0, restBp - intronsBp - transposonsBp - repeatsBp)

  const items: BreakdownItem[] = [
    {
      label: 'Coding exons',
      color: 'bg-[#2383e2]',
      pct: (protBp / size) * 100,
      bp: protBp,
      note: `${formatNumber(protGenes)} genes`,
    },
    ...(intronsBp > 0
      ? [
          {
            label: 'Introns & UTRs',
            color: 'bg-[#34a853]',
            pct: (intronsBp / size) * 100,
            bp: intronsBp,
          },
        ]
      : []),
    ...(otherBp > 0
      ? [
          {
            label: 'ncRNA & pseudogenes',
            color: 'bg-[#9a6dd7]',
            pct: (otherBp / size) * 100,
            bp: otherBp,
            note: `${formatNumber(otherGenes)} genes`,
          },
        ]
      : []),
    {
      label: 'Transposons & ERVs',
      color: 'bg-[#d9730d]',
      pct: (transposonsBp / size) * 100,
      bp: transposonsBp,
    },
    {
      label: 'Repeats',
      color: 'bg-[#06b6d4]',
      pct: (repeatsBp / size) * 100,
      bp: repeatsBp,
    },
    {
      label: 'Regulatory & intergenic',
      color: 'bg-[#9b9b9b]',
      pct: (intergenicBp / size) * 100,
      bp: intergenicBp,
    },
  ]
  return items
})

const bpPerGene = computed(() => {
  const sp = props.species
  if (!sp || !sp.genome_size_bp || !sp.protein_coding_gene_count) return null
  return sp.genome_size_bp / sp.protein_coding_gene_count
})

const hasGenome = computed(() => {
  const sp = props.species
  return Boolean(sp && (sp.best_accession || (sp.genome_size_bp != null && sp.genome_size_bp > 0)))
})

const lineage = computed(() => {
  const sp = props.species
  if (!sp) return []
  return [
    { label: 'Domain', value: sp.domain },
    { label: 'Phylum', value: sp.phylum },
    { label: 'Class', value: sp.class },
    { label: 'Family', value: sp.family },
    { label: 'Genus', value: sp.genus },
  ].filter(item => Boolean(item.value))
})

const ancestorByRankAndName = ref(new Map<string, number>())
const speciesAncestorTaxids = ref<number[]>([])
const speciesTaxonNode = ref<TaxonDetailResponse['node'] | null>(null)
const taxonDetailLoading = ref(false)
const geneLenHistogram = ref<HistogramData | null>(null)
const geneLenLoading = ref(false)
let lineageSeq = 0
let geneLenSeq = 0
let geneLenLoadedTaxid: number | null = null

watch(
  () => props.species?.species_taxid ?? null,
  async taxid => {
    const seq = ++lineageSeq
    ancestorByRankAndName.value = new Map()
    speciesAncestorTaxids.value = []
    speciesTaxonNode.value = null
    geneLenHistogram.value = null
    geneLenLoadedTaxid = null
    geneLenLoading.value = false
    if (!taxid) {
      taxonDetailLoading.value = false
      return
    }
    taxonDetailLoading.value = true
    try {
      const res = await getTaxonDetail({ taxid })
      if (seq !== lineageSeq) return
      const map = new Map<string, number>()
      for (const anc of res.ancestors) {
        map.set(anc.name.toLowerCase(), anc.taxid)
      }
      ancestorByRankAndName.value = map
      speciesAncestorTaxids.value = res.ancestors.map(a => a.taxid)
      speciesTaxonNode.value = res.node
    } catch {
      // Ignore transient error
    } finally {
      if (seq === lineageSeq) {
        taxonDetailLoading.value = false
      }
    }
  },
  { immediate: true }
)

watch(
  [() => props.species?.species_taxid ?? null, () => isFolded('the-genome'), hasGenome],
  async ([taxid, genomeFolded, genomeAvailable]) => {
    if (!taxid || !genomeAvailable || genomeFolded || geneLenLoadedTaxid === taxid) return
    const seq = ++geneLenSeq
    geneLenLoading.value = true
    try {
      const geneRes = await getGeneLengths(taxid).catch(() => ({
        available: false,
        histogram: null,
      }))
      if (seq !== geneLenSeq || props.species?.species_taxid !== taxid) return
      geneLenLoadedTaxid = taxid
      geneLenHistogram.value = geneRes.histogram
    } finally {
      if (seq === geneLenSeq) {
        geneLenLoading.value = false
      }
    }
  },
  { immediate: true }
)

// ---------------------------------------------------------------------------
// Editorial story: generated, data-driven sentences
// ---------------------------------------------------------------------------

const effectiveAgeMya = computed(
  () => speciesTaxonNode.value?.age_mya ?? props.species?.age_mya ?? null
)
const effectiveBranchMya = computed(
  () => speciesTaxonNode.value?.branch_length_mya ?? props.species?.branch_length_mya ?? null
)

const timeStory = computed(() =>
  effectiveAgeMya.value != null || effectiveBranchMya.value != null
    ? buildTimeStory(effectiveAgeMya.value, effectiveBranchMya.value)
    : null
)

const hasTimeline = computed(
  () => effectiveAgeMya.value != null || effectiveBranchMya.value != null
)

// Only show the Evolution skeleton while loading if the row itself lacked age/branch fields.
const timeLoading = computed(
  () =>
    taxonDetailLoading.value &&
    speciesTaxonNode.value == null &&
    props.species?.age_mya === undefined &&
    props.species?.branch_length_mya === undefined
)

const colophonDetails = computed(() => {
  const sp = props.species
  if (!sp) return ''
  return [
    sp.release_date ? `released ${sp.release_date}` : null,
    `${formatNumber(sp.assembly_count)} RefSeq ${sp.assembly_count === 1 ? 'assembly' : 'assemblies'}`,
    sp.total_gene_count ? `${formatNumber(sp.total_gene_count)} genes total` : null,
  ]
    .filter(Boolean)
    .join(' · ')
})

const biomassNode = computed(() => {
  const sp = props.species
  return sp ? (getBiomassByTaxid(sp.species_taxid, sp) ?? null) : null
})

const hasPhysicalSize = computed(() => {
  const sp = props.species
  return Boolean(
    sp &&
    (sp.body_length_m != null ||
      sp.body_width_m != null ||
      sp.body_mass_g != null ||
      sp.body_volume_m3 != null)
  )
})

const sizeStory = computed(() =>
  props.species && hasPhysicalSize.value ? buildSizeStory(props.species) : []
)

const sizeMeta = computed<string | null>(() => {
  const sp = props.species
  if (!sp) return null
  if (sp.body_length_m != null) return formatPhysicalLength(sp.body_length_m)
  if (sp.body_mass_g != null) return formatPhysicalMass(sp.body_mass_g)
  if (sp.body_volume_m3 != null) return formatPhysicalVolume(sp.body_volume_m3)
  if (sp.body_width_m != null) return formatPhysicalLength(sp.body_width_m)
  return null
})

const habitatEligible = computed(() => props.species?.domain === 'Eukaryota')
const habitatRequestedTaxid = ref<number | null>(null)
watch(
  [() => props.species?.species_taxid ?? null, habitatEligible, () => isFolded('habitat')],
  ([taxid, eligible, habitatFolded], [prevTaxid]) => {
    if (taxid !== prevTaxid) {
      habitatRequestedTaxid.value = null
    }
    if (taxid && eligible && !habitatFolded) {
      habitatRequestedTaxid.value = taxid
    }
  },
  { immediate: true }
)
const habitat = useSpeciesHabitat(habitatRequestedTaxid)
const habitatCardRef = ref<InstanceType<typeof HabitatCard> | null>(null)

const habitatMeta = computed<string | null>(() => {
  const s = habitat.summary
  if (!s) return null
  if (s.areaKm2 != null && s.areaKm2 > 0) return formatAreaKm2(s.areaKm2)
  if (s.pointCount != null && s.pointCount > 0) return `${formatNumber(s.pointCount)} records`
  return null
})

const habitatStory = computed(() => {
  if (!habitat.summary || !habitat.data) return []
  return buildHabitatStory({ summary: habitat.summary, sources: habitat.data.provenance.sources })
})

const codingPct = computed(() => {
  const sp = props.species
  if (!sp?.total_gene_count || !sp.protein_coding_gene_count) return null
  return breakdown.value[0]?.pct ?? null
})

const genomeStory = computed(() => {
  const sp = props.species
  if (!sp || !hasGenome.value) return []
  return buildGenomeStory({ species: sp, codingPct: codingPct.value, bpPerGene: bpPerGene.value })
})

const genomeStats = computed(() => {
  const sp = props.species
  if (!sp) return []
  return [
    {
      label: 'Genome',
      value: formatGenomeSize(sp.genome_size_bp),
      glossary: 'genome-size' as GlossaryTermId,
    },
    {
      label: 'Proteins',
      value:
        sp.protein_coding_gene_count != null ? formatNumber(sp.protein_coding_gene_count) : '—',
      glossary: 'protein-coding' as GlossaryTermId,
    },
    {
      label: 'Per gene',
      value: bpPerGene.value != null ? formatGenomeSize(Math.round(bpPerGene.value)) : '—',
      glossary: 'protein-coding' as GlossaryTermId,
    },
    {
      label: 'GC',
      value: sp.gc_percent != null ? `${sp.gc_percent.toFixed(1)}%` : '—',
      glossary: 'gc-content' as GlossaryTermId,
      gauge: sp.gc_percent,
    },
  ]
})

const DOMAIN_FALLBACK_TAXID: Record<string, number> = {
  Bacteria: 2,
  Eukaryota: 2759,
  Archaea: 2157,
  Viruses: 10239,
}

function getLineageTaxid(label: string, value: string | null): number | null {
  if (!value) return null
  return (
    ancestorByRankAndName.value.get(value.toLowerCase()) ??
    (label === 'Domain' ? (DOMAIN_FALLBACK_TAXID[value] ?? null) : null)
  )
}
</script>

<template>
  <RightDetailDrawer v-if="species" :label="species.scientific_name" @close="emit('close')">
    <article class="pb-4">
      <!-- Masthead: kicker row, species name, lineage -->
      <header>
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <span class="n-chip" :class="DOMAIN_META[species.domain].chip">
              <span
                class="inline-block size-3.5"
                :class="DOMAIN_META[species.domain].emoji"
                aria-hidden="true"
              />
              {{ species.domain }}
            </span>
            <span class="font-mono text-[11px] text-theme-textmuted">
              taxid {{ species.species_taxid }}
            </span>
          </div>
          <button
            type="button"
            class="n-btn -mr-1.5 shrink-0 px-1.5 text-theme-textmuted"
            title="Close (Esc)"
            aria-label="Close detail panel"
            @click="emit('close')"
          >
            <span class="i-carbon-close text-base" />
          </button>
        </div>

        <h2
          class="mt-3 text-balance font-serif text-[28px] font-medium italic leading-[1.1] tracking-tight text-theme-text"
        >
          {{ species.scientific_name }}
        </h2>

        <nav
          v-if="lineage.filter(i => i.label !== 'Domain').length"
          aria-label="Taxonomic lineage"
          class="-ml-1 mt-2 flex flex-wrap items-center gap-0.5 text-xs text-theme-textmuted"
        >
          <template
            v-for="(item, idx) in lineage.filter(i => i.label !== 'Domain')"
            :key="item.label"
          >
            <span
              v-if="idx > 0"
              class="i-mdi-chevron-right text-xs opacity-40"
              aria-hidden="true"
            />
            <button
              v-if="item.value && getLineageTaxid(item.label, item.value)"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-theme-hover hover:text-theme-text"
              :title="`${item.label}: ${item.value}`"
              @click="
                emit('select-taxon', {
                  taxid: getLineageTaxid(item.label, item.value)!,
                  name: item.value,
                  speciesCount: 1,
                })
              "
            >
              <span
                v-if="TAXON_ICON_BY_TAXID[getLineageTaxid(item.label, item.value)!]"
                :class="TAXON_ICON_BY_TAXID[getLineageTaxid(item.label, item.value)!]"
                class="text-xs opacity-80"
                aria-hidden="true"
              />
              <span>{{ item.value }}</span>
            </button>
            <span v-else class="px-1" :title="`${item.label}: ${item.value}`">{{
              item.value
            }}</span>
          </template>
        </nav>
      </header>

      <!-- Portrait + lead paragraph -->
      <WikipediaCard
        variant="hero"
        :wikipedia-id="species.wikipedia_id"
        :source="species.wikipedia_source"
      />

      <!-- Chapter: Evolution -->
      <section v-if="timeLoading" aria-label="Evolution" aria-busy="true">
        <StoryChapter title="Evolution">
          <div class="space-y-2">
            <div class="skeleton h-4 w-full" />
            <div class="skeleton h-4 w-4/5" />
          </div>
          <div class="mt-4 space-y-2.5">
            <div class="skeleton h-8 w-36" />
            <div class="skeleton h-12 w-full" />
            <div class="skeleton h-3.5 w-2/3" />
          </div>
        </StoryChapter>
      </section>
      <section v-else-if="hasTimeline" aria-label="Evolution">
        <StoryChapter
          title="Evolution"
          :meta="timeStory ? formatEvolutionaryTime(timeStory.divergenceMya) : null"
        >
          <StoryProse
            v-if="timeStory"
            size="lead"
            :tokens="timeStory.tokens"
            @select-geo="emit('select-geo', $event)"
            @select-glossary="emit('select-glossary', $event)"
          />
          <figure class="m-0 mt-4">
            <EvolutionaryTimelineCard
              variant="bare"
              :age-mya="effectiveAgeMya"
              :branch-length-mya="effectiveBranchMya"
              @select-geo="emit('select-geo', $event)"
              @select-glossary="emit('select-glossary', $event)"
            />
          </figure>
        </StoryChapter>
      </section>

      <!-- Chapter: Size -->
      <section v-if="hasPhysicalSize" aria-label="Size">
        <StoryChapter title="Size" :meta="sizeMeta">
          <StoryProse
            v-if="sizeStory.length"
            class="mb-4"
            size="lead"
            :tokens="sizeStory"
            @select-glossary="emit('select-glossary', $event)"
          />
          <OrganismSizeCard
            mode="species"
            :species="species"
            :ancestor-taxids="speciesAncestorTaxids"
            @select-glossary="emit('select-glossary', $event)"
          />
        </StoryChapter>
      </section>

      <!-- Chapter: Longevity -->
      <section
        v-if="species.lifespan_years != null && species.lifespan_years > 0"
        aria-label="Longevity"
      >
        <StoryChapter
          title="Longevity"
          :meta="
            species.lifespan_years >= 10
              ? `${Math.round(species.lifespan_years)} yr`
              : species.lifespan_years >= 1
                ? `${species.lifespan_years.toFixed(1).replace(/\.0$/, '')} yr`
                : `${Math.max(1, Math.round(species.lifespan_years * 365))} d`
          "
        >
          <StoryProse
            v-if="buildLifespanStory(species).length"
            class="mb-4"
            size="lead"
            :tokens="buildLifespanStory(species)"
            @select-glossary="emit('select-glossary', $event)"
          />
          <OrganismLifespanCard
            :species="species"
            @select-glossary="emit('select-glossary', $event)"
          />
        </StoryChapter>
      </section>

      <!-- Chapter: Habitat -->
      <section
        v-if="habitatEligible && habitat.status !== 'empty'"
        aria-label="Habitat"
        :aria-busy="habitat.status === 'loading'"
      >
        <StoryChapter title="Habitat" :meta="habitatMeta">
          <StoryProse
            v-if="habitatStory.length"
            class="mb-4"
            size="lead"
            :tokens="habitatStory"
            @select-glossary="emit('select-glossary', $event)"
            @select-place="habitatCardRef?.focusPlace($event)"
          />
          <HabitatCard
            ref="habitatCardRef"
            :taxid="species.species_taxid"
            :scientific-name="species.scientific_name"
            :state="habitat"
            @retry="habitat.retry()"
            @select-glossary="emit('select-glossary', $event)"
          />
        </StoryChapter>
      </section>

      <!-- Chapter: Weight on Earth -->
      <section v-if="biomassNode" aria-label="Weight on Earth">
        <StoryChapter title="Weight on Earth" :meta="formatGtC(biomassNode.gtC)">
          <BiomassCard
            variant="bare"
            :taxid="species.species_taxid"
            :species="species"
            @select-glossary="emit('select-glossary', $event)"
          />
        </StoryChapter>
      </section>

      <!-- Chapter: The genome -->
      <section v-if="hasGenome" aria-label="The genome">
        <StoryChapter
          title="The genome"
          :meta="
            species.genome_size_bp != null
              ? formatGenomeSize(species.genome_size_bp)
              : species.assembly_name
          "
        >
          <StoryProse
            size="lead"
            :tokens="genomeStory"
            @select-glossary="emit('select-glossary', $event)"
          />

          <!-- Typographic stat strip -->
          <dl class="mt-4 grid grid-cols-4 gap-x-3 border-y border-theme-border py-3">
            <div v-for="stat in genomeStats" :key="stat.label" class="min-w-0">
              <dt>
                <button
                  type="button"
                  class="cursor-pointer text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted transition-colors hover:text-theme-text"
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
              <div
                v-if="stat.gauge != null"
                class="mt-1.5 h-0.5 w-full rounded-full bg-theme-hover"
                aria-hidden="true"
              >
                <div
                  class="h-full rounded-full bg-[#6366f1]"
                  :style="{ width: `${Math.min(100, Math.max(0, stat.gauge))}%` }"
                />
              </div>
            </div>
          </dl>

          <!-- Figure: composition -->
          <figure class="m-0 mt-6">
            <div class="flex items-baseline justify-between gap-2">
              <button
                type="button"
                class="cursor-pointer text-xs font-medium text-theme-text hover:underline"
                title="About genome composition"
                @click="emit('select-glossary', 'genome-composition')"
              >
                What the DNA is made of
              </button>
              <span class="text-[10.5px] text-theme-textmuted">
                {{ formatGenomeSize(species.genome_size_bp) }} · estimated
              </span>
            </div>

            <div class="mt-2.5 flex h-3 w-full gap-px overflow-hidden rounded-sm bg-theme-hover">
              <div
                v-for="seg in breakdown"
                :key="seg.label"
                class="h-full first:rounded-l-sm last:rounded-r-sm"
                :class="seg.color"
                :style="{ width: `${seg.pct}%` }"
                :title="`${seg.label}: ${seg.pct.toFixed(1)}% (${formatGenomeSize(Math.round(seg.bp))})`"
              />
            </div>

            <ul class="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
              <li
                v-for="seg in breakdown"
                :key="seg.label"
                class="flex min-w-0 items-baseline gap-1.5 text-[11.5px]"
                :title="
                  seg.note
                    ? `${seg.label} (${seg.note}) · ${formatGenomeSize(Math.round(seg.bp))}`
                    : `${seg.label} · ${formatGenomeSize(Math.round(seg.bp))}`
                "
              >
                <span
                  class="inline-block size-2 shrink-0 translate-y-px rounded-full"
                  :class="seg.color"
                />
                <span class="min-w-0 flex-1 truncate text-theme-textmuted">{{ seg.label }}</span>
                <span class="shrink-0 font-medium tabular-nums text-theme-text">
                  {{ formatPct(seg.pct) }}
                </span>
              </li>
            </ul>
            <figcaption class="mt-2.5 text-[10.5px] leading-relaxed text-theme-textmuted">
              Coding and ncRNA shares derive from RefSeq gene counts (~1 kb per gene); the split of
              the remainder is a modeled estimate.
            </figcaption>
          </figure>

          <!-- Figure: gene lengths -->
          <figure v-if="geneLenLoading || geneLenHistogram" class="m-0 mt-6">
            <HistogramChart
              compact
              bare
              title="Gene length distribution"
              glossary-term="gene-length"
              description="Log10-spaced annotated gene lengths (RefSeq feature table)"
              :data="geneLenHistogram"
              :format-stat="v => (v != null ? formatGenomeSize(Math.round(v)) : '—')"
              end-tick-label="10 Mb"
              :loading="geneLenLoading"
            />
          </figure>

          <!-- Colophon: assembly provenance -->
          <div class="mt-6 border-t border-theme-border pt-3 text-[11px] text-theme-textmuted">
            <div class="flex items-center gap-2">
              <AssemblyGauge :level="species.assembly_level" />
              <button
                type="button"
                class="cursor-pointer font-medium text-theme-text hover:underline"
                title="About assembly level"
                @click="emit('select-glossary', 'assembly-level')"
              >
                {{ species.assembly_level ?? 'Unknown' }} assembly
              </button>
              <span
                v-if="species.refseq_category && species.refseq_category !== 'na'"
                class="rounded-sm bg-theme-hover px-1.5 py-px text-[10px]"
              >
                {{ species.refseq_category }}
              </span>
            </div>
            <p class="mt-1 tabular-nums">{{ colophonDetails }}</p>
          </div>
        </StoryChapter>
      </section>

      <!-- Further reading -->
      <footer class="mt-8 border-t border-theme-border pt-3">
        <p class="text-[10px] font-semibold uppercase tracking-[0.12em] text-theme-textmuted">
          Further reading
        </p>
        <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
          <li v-if="species.best_accession && species.ncbi_url">
            <a
              :href="species.ncbi_url"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
            >
              <span class="i-carbon-launch text-theme-textmuted" aria-hidden="true" />
              NCBI Datasets
              <span class="font-mono text-[10.5px] text-theme-textmuted">
                {{ species.best_accession }}
              </span>
            </a>
          </li>
          <li>
            <a
              :href="`https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?id=${species.species_taxid}`"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
            >
              <span class="i-carbon-tree-view text-theme-textmuted" aria-hidden="true" />
              NCBI Taxonomy
            </a>
          </li>
          <li v-if="species.wikipedia_id">
            <a
              :href="`https://en.wikipedia.org/wiki/${encodeURIComponent(species.wikipedia_id)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
              :title="
                species.wikipedia_source
                  ? `Wikipedia article for ancestor (${species.wikipedia_source})`
                  : `Wikipedia article for ${species.scientific_name}`
              "
            >
              <span class="i-mdi-wikipedia text-theme-textmuted" aria-hidden="true" />
              Wikipedia
              <span v-if="species.wikipedia_source" class="text-theme-textmuted">
                ({{ species.wikipedia_source }})
              </span>
            </a>
          </li>
          <li v-if="species.domain === 'Eukaryota'">
            <a
              :href="`https://goat.genomehubs.org/record?recordId=${species.species_taxid}&result=taxon&taxonomy=ncbi`"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
            >
              <span class="i-carbon-chart-network text-theme-textmuted" aria-hidden="true" />
              GoaT
            </a>
          </li>
          <li v-if="habitatEligible && habitat.status === 'empty'">
            <a
              :href="`https://www.gbif.org/species/search?q=${encodeURIComponent(species.scientific_name)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
            >
              <span class="i-carbon-location text-theme-textmuted" aria-hidden="true" />
              GBIF occurrences
            </a>
          </li>
        </ul>
      </footer>
    </article>
  </RightDetailDrawer>
</template>
