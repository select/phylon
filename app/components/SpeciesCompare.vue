<script setup lang="ts">
import { computed, ref, watch } from '#imports'
import { useDebounceFn } from '@vueuse/core'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { DOMAIN_META, formatGenomeSize, formatNumber } from '~/utils/format'
import type {
  Domain,
  SpeciesCompareResponse,
  SpeciesCompareRow,
  SpeciesRow,
} from '#shared/types/genomes'

const DEFAULT_TAXIDS = [9606, 10090, 7955, 7227, 3702, 6239, 4932, 562, 2190]

const db = useGenomesDb()

const selectedTaxids = ref<number[]>([...DEFAULT_TAXIDS])
const scaleMode = ref<'log' | 'linear'>('log')
const geneBasis = ref<'protein' | 'all'>('protein')
const searchQuery = ref('')
const searchResults = ref<SpeciesRow[]>([])
const searching = ref(false)
const dropdownOpen = ref(false)

const data = ref<SpeciesCompareResponse | null>(null)
const status = ref<'idle' | 'pending' | 'success' | 'error'>('idle')
let compareReqSeq = 0

watch(
  selectedTaxids,
  async taxids => {
    if (!import.meta.client) return
    const seq = ++compareReqSeq
    status.value = 'pending'
    try {
      const res = await db.getSpeciesCompare(taxids)
      if (seq !== compareReqSeq) return
      data.value = res
      status.value = 'success'
    } catch {
      if (seq !== compareReqSeq) return
      status.value = 'error'
    }
  },
  { immediate: true }
)

function activeGeneCount(item: SpeciesCompareRow): number | null {
  return geneBasis.value === 'protein' ? item.protein_coding_gene_count : item.total_gene_count
}

function activeBpPerGene(item: SpeciesCompareRow): number | null {
  const genes = activeGeneCount(item)
  if (!genes || genes <= 0) return null
  return item.genome_size_bp / genes
}

function activeGenesPerMb(item: SpeciesCompareRow): number | null {
  const genes = activeGeneCount(item)
  if (!genes || genes <= 0) return null
  return genes / (item.genome_size_bp / 1e6)
}

function activeEstGenomePct(item: SpeciesCompareRow): number | null {
  const genes = activeGeneCount(item)
  if (!genes || genes <= 0) return null
  return Math.min(100, Math.max(0, ((genes * 1000) / item.genome_size_bp) * 100))
}

const sortedItems = computed<SpeciesCompareRow[]>(() => {
  const list = data.value?.items ?? []
  return [...list].sort((a, b) => (activeBpPerGene(b) ?? 0) - (activeBpPerGene(a) ?? 0))
})

const maxBpPerGene = computed(() => {
  let max = 1
  for (const item of sortedItems.value) {
    const val = activeBpPerGene(item)
    if (val != null && val > max) max = val
  }
  return max
})

const maxLogVal = computed(() => Math.max(4, Math.log10(maxBpPerGene.value)))
const minLogVal = 2 // 100 bp/gene

function barWidthPct(bpPerGene: number | null): number {
  if (bpPerGene == null || bpPerGene <= 0) return 0
  if (scaleMode.value === 'linear') {
    return Math.max(2, (bpPerGene / maxBpPerGene.value) * 100)
  }
  const logVal = Math.log10(bpPerGene)
  const pct = ((logVal - minLogVal) / (maxLogVal.value - minLogVal)) * 100
  return Math.min(100, Math.max(3, pct))
}

const DOMAIN_BAR_BG: Record<Domain, string> = {
  Bacteria: 'bg-[#6c9b7d]',
  Eukaryota: 'bg-[#9a6dd7]',
  Archaea: 'bg-[#d9730d]',
  Viruses: 'bg-[#e16259]',
}

const runSearch = useDebounceFn(async (q: string) => {
  const trimmed = q.trim()
  if (!trimmed) {
    searchResults.value = []
    searching.value = false
    return
  }
  searching.value = true
  try {
    const res = await db.searchSpecies({ q: trimmed, limit: 8 })
    searchResults.value = res.items
  } catch {
    searchResults.value = []
  } finally {
    searching.value = false
  }
}, 200)

watch(searchQuery, q => {
  if (q.trim()) {
    dropdownOpen.value = true
    runSearch(q)
  } else {
    searchResults.value = []
    dropdownOpen.value = false
  }
})

function addSpecies(taxid: number) {
  if (!selectedTaxids.value.includes(taxid)) {
    selectedTaxids.value = [...selectedTaxids.value, taxid]
  }
  searchQuery.value = ''
  searchResults.value = []
  dropdownOpen.value = false
}

function removeSpecies(taxid: number) {
  if (selectedTaxids.value.length <= 1) return
  selectedTaxids.value = selectedTaxids.value.filter(id => id !== taxid)
}

function resetDefaults() {
  selectedTaxids.value = [...DEFAULT_TAXIDS]
}

function handleBlur() {
  setTimeout(() => {
    dropdownOpen.value = false
  }, 150)
}
</script>

<template>
  <section class="n-card flex flex-col gap-4 p-4">
    <!-- Header & Controls -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <div class="flex items-center gap-2">
          <span
            class="i-mdi-scale-balance size-4.5 shrink-0 text-theme-textmuted"
            aria-hidden="true"
          />
          <h2 class="font-medium leading-snug text-theme-text">
            Compare Single Species — Average Footprint per Gene
          </h2>
        </div>
        <p class="mt-0.5 text-xs text-theme-textmuted">
          Compare genome size, gene count, estimated coding % of genome, and bp per gene across
          individual species.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <!-- Gene basis toggle -->
        <div
          class="inline-flex rounded-md border border-theme-border bg-theme-surface p-0.5 text-xs"
          role="group"
          aria-label="Gene count basis"
        >
          <button
            type="button"
            class="cursor-pointer rounded px-2 py-0.5 transition-colors"
            :class="
              geneBasis === 'protein'
                ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="geneBasis = 'protein'"
          >
            Protein-Coding
          </button>
          <button
            type="button"
            class="cursor-pointer rounded px-2 py-0.5 transition-colors"
            :class="
              geneBasis === 'all'
                ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="geneBasis = 'all'"
          >
            All Genes
          </button>
        </div>

        <!-- Scale toggle -->
        <div
          class="inline-flex rounded-md border border-theme-border bg-theme-surface p-0.5 text-xs"
          role="group"
          aria-label="Comparison bar scale"
        >
          <button
            type="button"
            class="cursor-pointer rounded px-2 py-0.5 transition-colors"
            :class="
              scaleMode === 'log'
                ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="scaleMode = 'log'"
          >
            Log₁₀
          </button>
          <button
            type="button"
            class="cursor-pointer rounded px-2 py-0.5 transition-colors"
            :class="
              scaleMode === 'linear'
                ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="scaleMode = 'linear'"
          >
            Linear
          </button>
        </div>

        <button
          type="button"
          class="n-btn border border-theme-border text-xs"
          @click="resetDefaults"
        >
          Reset defaults
        </button>
      </div>
    </div>

    <!-- Search to add any species -->
    <div class="relative max-w-md">
      <div
        class="flex items-center gap-2 rounded-md border border-theme-border bg-theme-background px-2.5 py-1.5"
      >
        <span class="i-mdi-magnify text-sm text-theme-textmuted" aria-hidden="true" />
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Add species to compare (e.g. Octopus, Oryza sativa, Mycobacterium)…"
          class="w-full bg-transparent text-sm text-theme-text outline-none placeholder:text-theme-textmuted"
          @focus="dropdownOpen = searchQuery.trim().length > 0"
          @blur="handleBlur"
        />
        <span v-if="searching" class="text-xs text-theme-textmuted">…</span>
      </div>

      <div
        v-if="dropdownOpen && (searchResults.length > 0 || !searching)"
        class="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-md border border-theme-border bg-theme-background shadow-md"
      >
        <button
          v-for="sp in searchResults"
          :key="sp.species_taxid"
          type="button"
          class="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-theme-hover"
          :disabled="selectedTaxids.includes(sp.species_taxid)"
          @mousedown.prevent="addSpecies(sp.species_taxid)"
        >
          <div class="min-w-0">
            <div class="truncate font-medium italic text-theme-text">
              {{ sp.scientific_name }}
            </div>
            <div class="text-[11px] text-theme-textmuted">
              <span
                class="inline-block size-3.5 align-[-2px]"
                :class="DOMAIN_META[sp.domain].emoji"
                aria-hidden="true"
              />
              {{ sp.domain }} ·
              {{ formatGenomeSize(sp.genome_size_bp) }}
            </div>
          </div>
          <span class="shrink-0 text-[11px] text-theme-textmuted">
            {{ selectedTaxids.includes(sp.species_taxid) ? 'Added' : '+ Add' }}
          </span>
        </button>
        <div
          v-if="!searching && searchResults.length === 0"
          class="px-3 py-2 text-xs text-theme-textmuted"
        >
          No matching species found.
        </div>
      </div>
    </div>

    <!-- Horizontal Bar Chart: bp / gene -->
    <div
      class="flex flex-col gap-2"
      :class="{ 'opacity-60 transition-opacity': status === 'pending' }"
    >
      <div
        v-for="item in sortedItems"
        :key="item.species_taxid"
        class="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-[210px_1fr_92px_28px] sm:gap-3"
      >
        <div class="flex items-center gap-1.5 min-w-0">
          <span
            class="inline-block size-4 shrink-0 text-theme-textmuted"
            :class="DOMAIN_META[item.domain].emoji"
            :title="item.domain"
            aria-hidden="true"
          />
          <a
            :href="item.ncbi_url"
            target="_blank"
            rel="noopener noreferrer"
            class="truncate text-xs font-medium italic text-theme-text hover:underline"
          >
            {{ item.scientific_name }}
          </a>
        </div>

        <div class="h-5 w-full overflow-hidden rounded bg-theme-surface">
          <div
            class="h-full rounded transition-all duration-300"
            :class="DOMAIN_BAR_BG[item.domain]"
            :style="{ width: `${barWidthPct(activeBpPerGene(item))}%` }"
          />
        </div>

        <div class="text-right font-mono text-xs tabular-nums text-theme-text">
          {{
            activeBpPerGene(item) != null
              ? `${formatGenomeSize(Math.round(activeBpPerGene(item)!))}/gene`
              : '—'
          }}
        </div>

        <button
          type="button"
          class="hidden h-6 w-6 cursor-pointer items-center justify-center rounded text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text sm:inline-flex"
          title="Remove species"
          :disabled="selectedTaxids.length <= 1"
          @click="removeSpecies(item.species_taxid)"
        >
          ×
        </button>
      </div>
    </div>

    <!-- Detailed Comparison Table -->
    <div class="overflow-x-auto border-t border-theme-border pt-3">
      <table class="w-full border-collapse text-left text-xs">
        <thead>
          <tr class="border-b border-theme-border text-theme-textmuted">
            <th class="py-1.5 pr-3 font-medium">Species</th>
            <th class="py-1.5 px-3 font-medium text-right">Genome Size</th>
            <th class="py-1.5 px-3 font-medium text-right">Protein-Coding</th>
            <th class="py-1.5 px-3 font-medium text-right">Total Genes</th>
            <th class="py-1.5 px-3 font-medium text-right">Est. % of Genome</th>
            <th class="py-1.5 px-3 font-medium text-right">Genes / Mb</th>
            <th class="py-1.5 pl-3 font-medium text-right">bp / Gene</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in sortedItems"
            :key="item.species_taxid"
            class="border-b border-theme-border/60 last:border-b-0 hover:bg-theme-hover/50"
          >
            <td class="py-1.5 pr-3">
              <span
                class="mr-1.5 inline-block size-3.5 align-[-2px] text-theme-textmuted"
                :class="DOMAIN_META[item.domain].emoji"
                aria-hidden="true"
              />
              <span class="italic text-theme-text">{{ item.scientific_name }}</span>
            </td>
            <td class="py-1.5 px-3 text-right font-mono tabular-nums text-theme-text">
              {{ formatGenomeSize(item.genome_size_bp) }}
            </td>
            <td class="py-1.5 px-3 text-right font-mono tabular-nums text-theme-text">
              {{
                item.protein_coding_gene_count != null
                  ? formatNumber(item.protein_coding_gene_count)
                  : '—'
              }}
            </td>
            <td class="py-1.5 px-3 text-right font-mono tabular-nums text-theme-textmuted">
              {{ item.total_gene_count != null ? formatNumber(item.total_gene_count) : '—' }}
            </td>
            <td class="py-1.5 px-3 text-right font-mono tabular-nums text-theme-text">
              {{
                activeEstGenomePct(item) != null ? `${activeEstGenomePct(item)!.toFixed(1)}%` : '—'
              }}
            </td>
            <td class="py-1.5 px-3 text-right font-mono tabular-nums text-theme-text">
              {{
                activeGenesPerMb(item) != null
                  ? formatNumber(Math.round(activeGenesPerMb(item)!))
                  : '—'
              }}
            </td>
            <td class="py-1.5 pl-3 text-right font-mono font-medium tabular-nums text-theme-text">
              {{
                activeBpPerGene(item) != null
                  ? `${formatGenomeSize(Math.round(activeBpPerGene(item)!))}/gene`
                  : '—'
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
