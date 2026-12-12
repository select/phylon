<script setup lang="ts">
import { computed, ref, watch } from '#imports'
import AssemblyGauge from '~/components/AssemblyGauge.vue'
import BiomassCard from '~/components/BiomassCard.vue'
import EvolutionaryTimelineCard from '~/components/EvolutionaryTimelineCard.vue'
import HistogramChart from '~/components/HistogramChart.vue'
import RightDetailDrawer from '~/components/RightDetailDrawer.vue'
import WikipediaCard from '~/components/WikipediaCard.vue'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { DOMAIN_META, TAXON_ICON_BY_TAXID, formatGenomeSize, formatNumber } from '~/utils/format'
import type { GlossaryTermId } from '~/utils/glossary'
import type {
  GeoSpanSelection,
  HistogramData,
  SpeciesRow,
  TaxonDetailResponse,
} from '#shared/types/genomes'

const { getTaxonDetail, getGeneLengths } = useGenomesDb()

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
      label: 'Coding exons (est.)',
      color: 'bg-[#2383e2]',
      pct: (protBp / size) * 100,
      bp: protBp,
      note: `${formatNumber(protGenes)} genes`,
    },
    ...(intronsBp > 0
      ? [
          {
            label: 'Introns & UTRs (est.)',
            color: 'bg-[#34a853]',
            pct: (intronsBp / size) * 100,
            bp: intronsBp,
          },
        ]
      : []),
    ...(otherBp > 0
      ? [
          {
            label: 'ncRNA & pseudogenes (est.)',
            color: 'bg-[#9a6dd7]',
            pct: (otherBp / size) * 100,
            bp: otherBp,
            note: `${formatNumber(otherGenes)} genes`,
          },
        ]
      : []),
    {
      label: 'Transposons & ERVs (est.)',
      color: 'bg-[#d9730d]',
      pct: (transposonsBp / size) * 100,
      bp: transposonsBp,
    },
    {
      label: 'Repeats (est.)',
      color: 'bg-[#06b6d4]',
      pct: (repeatsBp / size) * 100,
      bp: repeatsBp,
    },
    {
      label: 'Regulatory & intergenic (est.)',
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
const speciesTaxonNode = ref<TaxonDetailResponse['node'] | null>(null)
const geneLenHistogram = ref<HistogramData | null>(null)
const geneLenLoading = ref(false)
let lineageSeq = 0

watch(
  () => props.species?.species_taxid ?? null,
  async taxid => {
    const seq = ++lineageSeq
    ancestorByRankAndName.value = new Map()
    speciesTaxonNode.value = null
    geneLenHistogram.value = null
    if (!taxid) {
      geneLenLoading.value = false
      return
    }
    geneLenLoading.value = true
    try {
      const [res, geneRes] = await Promise.all([
        getTaxonDetail({ taxid }),
        getGeneLengths(taxid).catch(() => ({ available: false, histogram: null })),
      ])
      if (seq !== lineageSeq) return
      const map = new Map<string, number>()
      for (const anc of res.ancestors) {
        map.set(anc.name.toLowerCase(), anc.taxid)
      }
      ancestorByRankAndName.value = map
      speciesTaxonNode.value = res.node
      geneLenHistogram.value = geneRes.histogram
    } catch {
      // Ignore transient error
    } finally {
      if (seq === lineageSeq) {
        geneLenLoading.value = false
      }
    }
  },
  { immediate: true }
)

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
    <!-- Close + Header -->
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="n-chip" :class="DOMAIN_META[species.domain].chip">
            <span
              class="inline-block size-3.5"
              :class="DOMAIN_META[species.domain].emoji"
              aria-hidden="true"
            />
            {{ species.domain }}
          </span>
          <span class="font-mono text-xs text-theme-textmuted">
            taxid:{{ species.species_taxid }}
          </span>
        </div>
        <h2 class="mt-2 text-xl font-bold italic leading-tight text-theme-text">
          {{ species.scientific_name }}
        </h2>
        <p v-if="species.assembly_name" class="mt-1 text-xs text-theme-textmuted">
          Assembly: <span class="font-medium text-theme-text">{{ species.assembly_name }}</span>
          <span v-if="species.refseq_category && species.refseq_category !== 'na'">
            · {{ species.refseq_category }}
          </span>
        </p>
      </div>

      <button
        type="button"
        class="n-btn shrink-0 px-1.5 text-theme-textmuted"
        title="Close (Esc)"
        aria-label="Close detail panel"
        @click="emit('close')"
      >
        <span class="i-mdi-close text-base" />
      </button>
    </div>

    <!-- Wikipedia Preview Card -->
    <WikipediaCard :wikipedia-id="species.wikipedia_id" :source="species.wikipedia_source" />

    <!-- Genome cards (hidden for unsequenced species) -->
    <template v-if="hasGenome">
      <!-- Key Metrics -->
      <div class="mt-4 grid grid-cols-2 gap-2.5">
        <div class="rounded-lg border border-theme-border bg-theme-surface/50 p-3">
          <button
            type="button"
            class="cursor-pointer text-xs text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
            title="About Genome Size"
            @click="emit('select-glossary', 'genome-size')"
          >
            Genome Size
          </button>
          <div class="mt-1 font-mono text-base font-semibold tabular-nums text-theme-text">
            {{ formatGenomeSize(species.genome_size_bp) }}
          </div>
        </div>

        <div class="rounded-lg border border-theme-border bg-theme-surface/50 p-3">
          <button
            type="button"
            class="cursor-pointer text-xs text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
            title="About Total Genes"
            @click="emit('select-glossary', 'total-genes')"
          >
            Total Genes
          </button>
          <div class="mt-1 font-mono text-base font-semibold tabular-nums text-theme-text">
            {{ formatNumber(species.total_gene_count) }}
          </div>
        </div>

        <div class="rounded-lg border border-theme-border bg-theme-surface/50 p-3">
          <button
            type="button"
            class="cursor-pointer text-xs text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
            title="About Protein-Coding Genes"
            @click="emit('select-glossary', 'protein-coding')"
          >
            Protein-Coding
          </button>
          <div class="mt-1 font-mono text-base font-semibold tabular-nums text-theme-text">
            {{ formatNumber(species.protein_coding_gene_count) }}
          </div>
        </div>

        <div class="rounded-lg border border-theme-border bg-theme-surface/50 p-3">
          <button
            type="button"
            class="cursor-pointer text-xs text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
            title="About bp / Coding Gene"
            @click="emit('select-glossary', 'protein-coding')"
          >
            bp / Coding Gene
          </button>
          <div class="mt-1 font-mono text-base font-semibold tabular-nums text-theme-text">
            {{ bpPerGene != null ? formatGenomeSize(Math.round(bpPerGene)) : '—' }}
          </div>
        </div>
      </div>

      <!-- Assembly & GC% -->
      <div class="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div class="rounded-lg border border-theme-border p-3">
          <button
            type="button"
            class="cursor-pointer text-xs font-medium text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
            title="About Assembly Level"
            @click="emit('select-glossary', 'assembly-level')"
          >
            Assembly Level
          </button>
          <div class="mt-2 flex items-center gap-2.5">
            <AssemblyGauge :level="species.assembly_level" />
            <span class="text-sm font-medium text-theme-text">
              {{ species.assembly_level ?? 'Unknown' }}
            </span>
          </div>
          <div class="mt-1 text-[11px] text-theme-textmuted">
            {{ formatNumber(species.assembly_count) }} RefSeq
            {{ species.assembly_count === 1 ? 'assembly' : 'assemblies' }}
            <span v-if="species.release_date"> · {{ species.release_date }}</span>
          </div>
        </div>

        <div class="rounded-lg border border-theme-border p-3">
          <div class="flex items-center justify-between text-xs font-medium text-theme-textmuted">
            <button
              type="button"
              class="cursor-pointer transition-colors hover:text-theme-text hover:underline"
              title="About GC Content"
              @click="emit('select-glossary', 'gc-content')"
            >
              GC Content
            </button>
            <span class="font-mono text-sm font-semibold tabular-nums text-theme-text">
              {{ species.gc_percent != null ? `${species.gc_percent.toFixed(1)}%` : '—' }}
            </span>
          </div>
          <div class="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-theme-hover">
            <div
              v-if="species.gc_percent != null"
              class="h-full rounded-full bg-[#6366f1]"
              :style="{ width: `${Math.min(100, Math.max(0, species.gc_percent))}%` }"
            />
          </div>
        </div>
      </div>

      <!-- Bigger Genome Composition Stacked Bar + Breakdown -->
      <div class="mt-4 rounded-lg border border-theme-border p-4">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-medium text-theme-text">Genome Composition Breakdown</h3>
          <span class="font-mono text-xs text-theme-textmuted">
            {{ formatGenomeSize(species.genome_size_bp) }}
          </span>
        </div>

        <div class="mt-3 flex h-5 w-full overflow-hidden rounded bg-theme-hover">
          <div
            v-for="seg in breakdown"
            :key="seg.label"
            class="flex h-full items-center justify-center overflow-hidden"
            :class="seg.color"
            :style="{ width: `${seg.pct}%` }"
            :title="`${seg.label}: ${seg.pct.toFixed(1)}% (${formatGenomeSize(Math.round(seg.bp))})`"
          >
            <span
              v-if="seg.pct >= 8"
              class="px-0.5 text-[10px] font-medium leading-none tabular-nums text-white drop-shadow-xs"
            >
              {{ seg.pct >= 10 ? Math.round(seg.pct) : seg.pct.toFixed(1) }}%
            </span>
          </div>
        </div>

        <div class="mt-3 flex flex-col gap-1.5">
          <div
            v-for="seg in breakdown"
            :key="seg.label"
            class="flex items-center justify-between gap-2 text-xs"
          >
            <div class="flex min-w-0 items-center gap-2">
              <span class="inline-block size-2.5 shrink-0 rounded-xs" :class="seg.color" />
              <span class="truncate text-theme-text">{{ seg.label }}</span>
              <span v-if="seg.note" class="shrink-0 text-[11px] text-theme-textmuted">
                ({{ seg.note }})
              </span>
            </div>
            <div class="flex shrink-0 items-center gap-3 font-mono tabular-nums">
              <span class="text-theme-textmuted">
                {{ formatGenomeSize(Math.round(seg.bp)) }}
              </span>
              <span class="w-12 text-right font-medium text-theme-text">
                {{ seg.pct.toFixed(1) }}%
              </span>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Earth Biomass (when available for this species) -->
    <BiomassCard
      :taxid="species?.species_taxid"
      :species="species"
      @select-glossary="emit('select-glossary', $event)"
    />

    <!-- Evolutionary Timeline -->
    <EvolutionaryTimelineCard
      v-if="speciesTaxonNode"
      :age-mya="speciesTaxonNode.age_mya"
      :branch-length-mya="speciesTaxonNode.branch_length_mya"
      @select-geo="emit('select-geo', $event)"
      @select-glossary="emit('select-glossary', $event)"
    />

    <!-- Gene Length Distribution -->
    <div v-if="geneLenLoading || geneLenHistogram" class="mt-4">
      <HistogramChart
        compact
        title="Gene Length Distribution"
        description="Log₁₀-spaced annotated gene lengths (RefSeq feature table)"
        :data="geneLenHistogram"
        :format-stat="v => (v != null ? formatGenomeSize(Math.round(v)) : '—')"
        end-tick-label="10 Mb"
        :loading="geneLenLoading"
      />
    </div>

    <!-- Taxonomic Lineage -->
    <div v-if="lineage.length" class="mt-4 rounded-lg border border-theme-border p-4">
      <h3 class="text-xs font-medium text-theme-text">Taxonomic Lineage</h3>
      <dl class="mt-2.5 grid grid-cols-[90px_1fr] gap-y-1.5 text-xs">
        <template v-for="item in lineage" :key="item.label">
          <dt class="text-theme-textmuted">{{ item.label }}</dt>
          <dd class="font-medium text-theme-text">
            <button
              v-if="item.value && getLineageTaxid(item.label, item.value)"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 text-left transition-colors hover:text-[#2383e2] hover:underline"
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
                class="text-xs text-theme-textmuted"
                aria-hidden="true"
              />
              <span>{{ item.value }}</span>
            </button>
            <span v-else>{{ item.value }}</span>
          </dd>
        </template>
      </dl>
    </div>

    <!-- External Links -->
    <div class="mt-4 flex flex-wrap gap-2 border-t border-theme-border pt-4">
      <a
        :href="species.ncbi_url"
        target="_blank"
        rel="noopener noreferrer"
        class="n-btn border border-theme-border bg-theme-surface text-xs text-theme-text"
      >
        <span class="i-carbon-launch" />
        NCBI Datasets ({{ species.best_accession }})
      </a>
      <a
        :href="`https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?id=${species.species_taxid}`"
        target="_blank"
        rel="noopener noreferrer"
        class="n-btn border border-theme-border bg-theme-surface text-xs text-theme-text"
      >
        <span class="i-carbon-tree-view" />
        NCBI Taxonomy
      </a>
      <a
        v-if="species.wikipedia_id"
        :href="`https://en.wikipedia.org/wiki/${encodeURIComponent(species.wikipedia_id)}`"
        target="_blank"
        rel="noopener noreferrer"
        class="n-btn border border-theme-border bg-theme-surface text-xs text-theme-text"
        :title="
          species.wikipedia_source
            ? `Wikipedia article for ancestor (${species.wikipedia_source})`
            : `Wikipedia article for ${species.scientific_name}`
        "
      >
        <span class="i-mdi-wikipedia" />
        <span>
          Wikipedia
          <span v-if="species.wikipedia_source" class="text-theme-textmuted">
            ({{ species.wikipedia_source }})
          </span>
        </span>
      </a>
      <a
        v-if="species.domain === 'Eukaryota'"
        :href="`https://goat.genomehubs.org/record?recordId=${species.species_taxid}&result=taxon&taxonomy=ncbi`"
        target="_blank"
        rel="noopener noreferrer"
        class="n-btn border border-theme-border bg-theme-surface text-xs text-theme-text"
      >
        <span class="i-carbon-chart-network" />
        GoaT
      </a>
    </div>
  </RightDetailDrawer>
</template>
