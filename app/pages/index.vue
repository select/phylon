<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useHead,
  useRoute,
  useRouter,
  watch,
} from '#imports'
import { refDebounced, useDebounceFn } from '@vueuse/core'
import AssemblyGauge from '~/components/AssemblyGauge.vue'
import GenomeSizeBar from '~/components/GenomeSizeBar.vue'
import HistogramChart from '~/components/HistogramChart.vue'
import PageHeader from '~/components/PageHeader.vue'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { useSelectedSpecies } from '~/composables/useSelectedSpecies'
import {
  usePendingTreeSpeciesSelect,
  useSelectedTaxon,
  useSpeciesClade,
  useSpeciesSearch,
  useTreeNavTick,
} from '~/composables/useSpeciesTree'
import { formatGtC } from '~/utils/biomass'
import { TAXON_ICON_BY_TAXID, formatGenomeSize, formatNumber } from '~/utils/format'
import { SPECIES_BIOMASS_MAX_GTC } from '#shared/utils/speciesSql'
import { SPECIES_SORT_KEYS } from '#shared/types/genomes'
import type {
  HistogramRange,
  HistogramsResponse,
  SortDir,
  SpeciesIdsResponse,
  SpeciesRow,
  SpeciesSortKey,
} from '#shared/types/genomes'
import type { HistogramsQueryParams, SpeciesIdsQueryParams } from '#shared/types/worker'

useHead({ title: 'Species · Tree of Life' })

const BATCH_SIZE = 200
const ROW_HEIGHT = 44
const OVERSCAN = 8
const DEFAULT_VISIBLE_ROWS = 30

const db = useGenomesDb()
const { loadingShards } = db

const route = useRoute()
const router = useRouter()

function firstString(value: unknown): string {
  const v = Array.isArray(value) ? value[0] : value
  return typeof v === 'string' ? v : ''
}

function parseSortKey(raw: string): SpeciesSortKey {
  return (SPECIES_SORT_KEYS as readonly string[]).includes(raw) ? (raw as SpeciesSortKey) : 'name'
}

function defaultDirFor(key: SpeciesSortKey): SortDir {
  return key === 'name' ||
    key === 'domain' ||
    key === 'phylum' ||
    key === 'family' ||
    key === 'accession'
    ? 'asc'
    : 'desc'
}

const search = useSpeciesSearch()
const initialQ = firstString(route.query.q)
if (initialQ) search.value = initialQ

const sort = ref<SpeciesSortKey>(parseSortKey(firstString(route.query.sort)))
const dir = ref<SortDir>(
  firstString(route.query.dir) === 'asc' || firstString(route.query.dir) === 'desc'
    ? (firstString(route.query.dir) as SortDir)
    : defaultDirFor(sort.value)
)
const barScale = ref<'log' | 'linear'>('log')
const excludeOutliers = ref(firstString(route.query.excludeOutliers) === '1')
const initialClade = Number(firstString(route.query.clade))
const speciesClade = useSpeciesClade()
const DOMAIN_PARAM_TO_CLADE: Record<string, { taxid: number; name: string }> = {
  Bacteria: { taxid: 2, name: 'Bacteria' },
  Eukaryota: { taxid: 2759, name: 'Eukaryota' },
  Archaea: { taxid: 2157, name: 'Archaea' },
  Viruses: { taxid: 10239, name: 'Viruses' },
}
const initialDomainParam = firstString(route.query.domain)
if (Number.isSafeInteger(initialClade) && initialClade > 1 && !speciesClade.value) {
  speciesClade.value = { taxid: initialClade, name: `Taxon ${initialClade}` }
} else if (DOMAIN_PARAM_TO_CLADE[initialDomainParam] && !speciesClade.value) {
  speciesClade.value = DOMAIN_PARAM_TO_CLADE[initialDomainParam]
}
const cladeTaxid = computed(() => speciesClade.value?.taxid ?? null)
const pendingTreeSpeciesSelect = usePendingTreeSpeciesSelect()
const selectedTaxon = useSelectedTaxon()
const selectedSpecies = useSelectedSpecies()
const treeNavTick = useTreeNavTick()

const cladeBreadcrumbs = ref<{ taxid: number; name: string }[]>([])

watch(
  cladeTaxid,
  async id => {
    if (!id) {
      cladeBreadcrumbs.value = []
      return
    }
    if (!import.meta.client) return
    try {
      const res = await db.getTaxonDetail({ taxid: id })
      const trail = [
        ...res.ancestors
          .filter(a => a.taxid !== 1)
          .map(a => ({
            taxid: a.taxid,
            name: a.taxid === 131567 ? 'Cellular organisms' : (a.name ?? `Taxon ${a.taxid}`),
          })),
        {
          taxid: res.node.taxid,
          name:
            res.node.taxid === 131567
              ? 'Cellular organisms'
              : (res.node.name ?? `Taxon ${res.node.taxid}`),
        },
      ]
      cladeBreadcrumbs.value = trail
    } catch {
      cladeBreadcrumbs.value = speciesClade.value
        ? [{ taxid: speciesClade.value.taxid, name: speciesClade.value.name }]
        : []
    }
  },
  { immediate: true }
)

const debouncedSearch = refDebounced(search, 300)
const q = computed(() => debouncedSearch.value.trim())

function toggleColumnSort(key: SpeciesSortKey) {
  if (sort.value === key) {
    dir.value = dir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sort.value = key
    dir.value = defaultDirFor(key)
  }
}

function onSelectSort(event: Event) {
  const key = parseSortKey((event.target as HTMLSelectElement).value)
  sort.value = key
  dir.value = defaultDirFor(key)
}

watch([q, sort, dir, excludeOutliers, cladeTaxid], () => {
  const nextQuery: Record<string, string> = {}
  for (const [k, v] of Object.entries(route.query)) {
    if (k === 'q' || k === 'sort' || k === 'dir' || k === 'excludeOutliers' || k === 'clade') {
      continue
    }
    const str = firstString(v)
    if (str) nextQuery[k] = str
  }
  if (q.value) nextQuery.q = q.value
  if (sort.value !== 'name') nextQuery.sort = sort.value
  if (sort.value !== 'name' || dir.value !== 'asc') nextQuery.dir = dir.value
  if (excludeOutliers.value) nextQuery.excludeOutliers = '1'
  if (cladeTaxid.value !== null) nextQuery.clade = String(cladeTaxid.value)
  router.replace({ query: nextQuery })
})

const sizeRanges = ref<HistogramRange[]>([])
const codingShareRanges = ref<HistogramRange[]>([])
const geneDensityRanges = ref<HistogramRange[]>([])
const bpPerGeneRanges = ref<HistogramRange[]>([])
const genePctRanges = ref<HistogramRange[]>([])
const gcRanges = ref<HistogramRange[]>([])

function serializeRanges(ranges: HistogramRange[]): string | undefined {
  if (!ranges.length) return undefined
  return ranges.map(r => `${r.min}:${r.max}`).join(',')
}

const speciesIdsParams = computed<SpeciesIdsQueryParams>(() => ({
  q: q.value || undefined,
  sort: sort.value,
  dir: dir.value,
  excludeOutliers: excludeOutliers.value,
  clade: cladeTaxid.value ?? undefined,
  sizeRanges: serializeRanges(sizeRanges.value),
  codingShareRanges: serializeRanges(codingShareRanges.value),
  geneDensityRanges: serializeRanges(geneDensityRanges.value),
  bpPerGeneRanges: serializeRanges(bpPerGeneRanges.value),
  genePctRanges: serializeRanges(genePctRanges.value),
  gcRanges: serializeRanges(gcRanges.value),
}))

const data = ref<SpeciesIdsResponse | null>(null)
const status = ref<'idle' | 'pending' | 'success' | 'error'>('pending')
const error = ref<Error | null>(null)
let idsReqSeq = 0

watch(
  speciesIdsParams,
  async params => {
    if (!import.meta.client) return
    const seq = ++idsReqSeq
    status.value = 'pending'
    error.value = null
    try {
      const res = await db.getSpeciesIds(params)
      if (seq !== idsReqSeq) return
      data.value = res
      status.value = 'success'
    } catch (err) {
      if (seq !== idsReqSeq) return
      error.value = err instanceof Error ? err : new Error(String(err))
      status.value = 'error'
    }
  },
  { immediate: true }
)

// Live histogram stats for the currently filtered subset (search, clade, outliers + partial-filled selection).
const histogramsParams = computed<HistogramsQueryParams>(() => ({
  q: q.value || undefined,
  clade: cladeTaxid.value ?? undefined,
  excludeOutliers: excludeOutliers.value,
  sizeRanges: serializeRanges(sizeRanges.value),
  codingShareRanges: serializeRanges(codingShareRanges.value),
  geneDensityRanges: serializeRanges(geneDensityRanges.value),
  bpPerGeneRanges: serializeRanges(bpPerGeneRanges.value),
  genePctRanges: serializeRanges(genePctRanges.value),
  gcRanges: serializeRanges(gcRanges.value),
}))

const histData = ref<HistogramsResponse | null>(null)
const histLoading = ref(false)
let histReqSeq = 0

watch(
  histogramsParams,
  async params => {
    if (!import.meta.client) return
    const seq = ++histReqSeq
    histLoading.value = true
    try {
      const res = await db.getHistograms(params)
      if (seq !== histReqSeq) return
      histData.value = res
    } catch {
      // Keep previous histogram data on transient error
    } finally {
      if (seq === histReqSeq) {
        histLoading.value = false
      }
    }
  },
  { immediate: true }
)
const geneMetric = ref<'density' | 'footprint'>('density')
const HIST_BAR_CLASS = 'text-[#2383e2] dark:text-[#4ea1f3]'

function formatSizeStat(value: number | null): string {
  return formatGenomeSize(value == null ? null : Math.round(value))
}

function formatPercentStat(value: number | null): string {
  if (value == null) return '—'
  return `${value.toFixed(1)}%`
}

function formatDensityStat(value: number | null): string {
  if (value == null) return '—'
  if (value >= 100) return `${formatNumber(Math.round(value))}/Mb`
  return `${value.toFixed(1)}/Mb`
}

function formatFootprintStat(value: number | null): string {
  if (value == null) return '—'
  return `${formatGenomeSize(Math.round(value))}/gene`
}

// Sparse cache keyed by species_taxid; survives sorting/filtering and keeps scrollHeight constant.
const rowCache = ref(new Map<number, SpeciesRow>())
const ids = computed(() => data.value?.ids ?? [])
const total = computed(() => ids.value.length)
interface LandmarkSpecies {
  taxid: number
  label: string
  sciName: string
  barClass: string
  rowClass: string
  borderClass: string
  textClass: string
  badgeClass: string
  color: string
}

const LANDMARK_SPECIES: LandmarkSpecies[] = [
  {
    taxid: 9606,
    label: 'Human',
    sciName: 'Homo sapiens',
    color: '#ef4444',
    barClass: 'bg-[#ef4444] group-hover:bg-[#dc2626]',
    rowClass: 'bg-[#ef4444]/8',
    borderClass: 'border-l-2 border-l-[#ef4444]',
    textClass: 'text-[#dc2626] dark:text-[#f87171]',
    badgeClass: 'bg-[#ef4444]/15 text-[#dc2626] dark:text-[#f87171]',
  },
  {
    taxid: 10090,
    label: 'Mouse',
    sciName: 'Mus musculus',
    color: '#3b82f6',
    barClass: 'bg-[#3b82f6] group-hover:bg-[#2563eb]',
    rowClass: 'bg-[#3b82f6]/8',
    borderClass: 'border-l-2 border-l-[#3b82f6]',
    textClass: 'text-[#2563eb] dark:text-[#60a5fa]',
    badgeClass: 'bg-[#3b82f6]/15 text-[#2563eb] dark:text-[#60a5fa]',
  },
  {
    taxid: 7227,
    label: 'Drosophila',
    sciName: 'Drosophila melanogaster',
    color: '#f59e0b',
    barClass: 'bg-[#f59e0b] group-hover:bg-[#d97706]',
    rowClass: 'bg-[#f59e0b]/8',
    borderClass: 'border-l-2 border-l-[#f59e0b]',
    textClass: 'text-[#d97706] dark:text-[#fbbf24]',
    badgeClass: 'bg-[#f59e0b]/15 text-[#d97706] dark:text-[#fbbf24]',
  },
  {
    taxid: 6239,
    label: 'C. elegans',
    sciName: 'Caenorhabditis elegans',
    color: '#10b981',
    barClass: 'bg-[#10b981] group-hover:bg-[#059669]',
    rowClass: 'bg-[#10b981]/8',
    borderClass: 'border-l-2 border-l-[#10b981]',
    textClass: 'text-[#059669] dark:text-[#34d399]',
    badgeClass: 'bg-[#10b981]/15 text-[#059669] dark:text-[#34d399]',
  },
  {
    taxid: 4932,
    label: 'Yeast',
    sciName: 'Saccharomyces cerevisiae',
    color: '#a855f7',
    barClass: 'bg-[#a855f7] group-hover:bg-[#9333ea]',
    rowClass: 'bg-[#a855f7]/8',
    borderClass: 'border-l-2 border-l-[#a855f7]',
    textClass: 'text-[#9333ea] dark:text-[#c084fc]',
    badgeClass: 'bg-[#a855f7]/15 text-[#9333ea] dark:text-[#c084fc]',
  },
  {
    taxid: 3702,
    label: 'Arabidopsis',
    sciName: 'Arabidopsis thaliana',
    color: '#84cc16',
    barClass: 'bg-[#84cc16] group-hover:bg-[#65a30d]',
    rowClass: 'bg-[#84cc16]/8',
    borderClass: 'border-l-2 border-l-[#84cc16]',
    textClass: 'text-[#65a30d] dark:text-[#a3e635]',
    badgeClass: 'bg-[#84cc16]/15 text-[#65a30d] dark:text-[#a3e635]',
  },
  {
    taxid: 4530,
    label: 'Rice',
    sciName: 'Oryza sativa',
    color: '#22c55e',
    barClass: 'bg-[#22c55e] group-hover:bg-[#16a34a]',
    rowClass: 'bg-[#22c55e]/8',
    borderClass: 'border-l-2 border-l-[#22c55e]',
    textClass: 'text-[#16a34a] dark:text-[#4ade80]',
    badgeClass: 'bg-[#22c55e]/15 text-[#16a34a] dark:text-[#4ade80]',
  },
  {
    taxid: 4577,
    label: 'Maize',
    sciName: 'Zea mays',
    color: '#0d9488',
    barClass: 'bg-[#0d9488] group-hover:bg-[#0f766e]',
    rowClass: 'bg-[#0d9488]/8',
    borderClass: 'border-l-2 border-l-[#0d9488]',
    textClass: 'text-[#0f766e] dark:text-[#2dd4bf]',
    badgeClass: 'bg-[#0d9488]/15 text-[#0f766e] dark:text-[#2dd4bf]',
  },
  {
    taxid: 252671,
    label: 'Jellyfish',
    sciName: 'Clytia hemisphaerica',
    color: '#06b6d4',
    barClass: 'bg-[#06b6d4] group-hover:bg-[#0891b2]',
    rowClass: 'bg-[#06b6d4]/8',
    borderClass: 'border-l-2 border-l-[#06b6d4]',
    textClass: 'text-[#0891b2] dark:text-[#22d3ee]',
    badgeClass: 'bg-[#06b6d4]/15 text-[#0891b2] dark:text-[#22d3ee]',
  },
]

const LANDMARK_BY_TAXID = new Map<number, LandmarkSpecies>(
  LANDMARK_SPECIES.map(sp => [sp.taxid, sp])
)

const landmarkMarkers = computed(() => {
  const list = ids.value
  const len = total.value
  if (len <= 0) return []
  return LANDMARK_SPECIES.flatMap(sp => {
    const index = list.indexOf(sp.taxid)
    if (index < 0) return []
    return [{ ...sp, index, topPct: ((index + 0.5) / len) * 100 }]
  })
})

const hoveredLandmark = ref<(typeof landmarkMarkers.value)[number] | null>(null)
const hoveredLandmarkRow = computed(() =>
  hoveredLandmark.value ? (rowCache.value.get(hoveredLandmark.value.taxid) ?? null) : null
)

async function prefetchLandmarkRows() {
  const missing = LANDMARK_SPECIES.map(s => s.taxid).filter(id => !rowCache.value.has(id))
  if (!missing.length) return
  try {
    const res = await db.getSpeciesBatch(missing)
    const next = new Map(rowCache.value)
    for (const row of res.species) {
      next.set(row.species_taxid, row)
    }
    rowCache.value = next
  } catch {
    // Ignore transient batch error
  }
}

watch(
  () => hoveredLandmark.value?.taxid,
  taxid => {
    if (taxid != null && !rowCache.value.has(taxid)) {
      void prefetchLandmarkRows()
    }
  }
)

function scrollToIndex(index: number) {
  if (index < 0 || !scrollContainer.value) return
  const targetTop = Math.max(
    0,
    index * ROW_HEIGHT - scrollContainer.value.clientHeight / 2 + ROW_HEIGHT / 2
  )
  scrollContainer.value.scrollTo({ top: targetTop, behavior: 'smooth' })
}

async function selectLandmarkMarker(taxid: number, index: number) {
  let row = rowCache.value.get(taxid)
  if (!row) {
    try {
      const res = await db.getSpeciesBatch([taxid])
      row = res.species[0]
      if (row) {
        const next = new Map(rowCache.value)
        next.set(taxid, row)
        rowCache.value = next
      }
    } catch {
      // Ignore transient batch error
    }
  }
  if (row) {
    selectedTaxon.value = null
    selectedSpecies.value = row
  }
  await nextTick()
  scrollToIndex(index)
}

function handleFilterClade(payload: { taxid: number; name: string } | null) {
  speciesClade.value = payload
}

function selectBreadcrumbCrumb(crumb: { taxid: number; name: string } | null) {
  if (!crumb) {
    speciesClade.value = null
    treeNavTick.value++
    return
  }
  speciesClade.value = crumb
  selectedSpecies.value = null
  selectedTaxon.value = crumb.taxid
  treeNavTick.value++
}

watch(pendingTreeSpeciesSelect, async taxid => {
  if (taxid === null) return
  pendingTreeSpeciesSelect.value = null
  await handleSelectSpeciesFromTree(taxid)
})

async function handleSelectSpeciesFromTree(taxid: number) {
  // Fetch full row if not cached so sidepanel opens immediately
  let row = rowCache.value.get(taxid)
  if (!row) {
    try {
      const res = await db.getSpeciesBatch([taxid])
      const first = res.species[0]
      if (first) {
        row = first
        const nextMap = new Map(rowCache.value)
        nextMap.set(taxid, first)
        rowCache.value = nextMap
      }
    } catch {
      // Ignore transient error
    }
  }
  if (row) {
    selectedSpecies.value = row
  }

  let idx = ids.value.indexOf(taxid)
  if (idx < 0 && (cladeTaxid.value !== null || q.value)) {
    // Clear active filters if the chosen species isn't in the current filtered view
    speciesClade.value = null
    search.value = ''
    await nextTick()
    // Wait briefly for the IDs query to refresh
    await new Promise<void>(resolve => {
      const stop = watch(
        ids,
        nextIds => {
          if (nextIds.includes(taxid)) {
            stop()
            resolve()
          }
        },
        { immediate: true }
      )
      setTimeout(() => {
        stop()
        resolve()
      }, 1500)
    })
    idx = ids.value.indexOf(taxid)
  }

  if (idx >= 0) {
    scrollToIndex(idx)
  }
}
const maxGenomeSize = computed(() => data.value?.maxGenomeSize ?? null)
const fetchingWindow = ref(false)
const inflightIds = new Set<number>()

const scrollContainer = ref<HTMLElement | null>(null)
const visibleStart = ref(0)
const visibleEnd = ref(Math.min(total.value, DEFAULT_VISIBLE_ROWS))

function hasMissingInWindow(start: number, end: number): boolean {
  const list = ids.value
  for (let i = start; i < end; i++) {
    const id = list[i]
    if (id != null && !rowCache.value.has(id) && !inflightIds.has(id)) return true
  }
  return false
}

async function fetchMissingBatch(start: number, end: number) {
  const list = ids.value
  if (list.length === 0) return

  // Collect missing IDs in the visible window + prefetch ahead/behind up to BATCH_SIZE
  const prefetchEnd = Math.min(list.length, end + 80)
  const prefetchStart = Math.max(0, start - 20)
  const missing: number[] = []
  for (let i = prefetchStart; i < prefetchEnd && missing.length < BATCH_SIZE; i++) {
    const id = list[i]
    if (id != null && !rowCache.value.has(id) && !inflightIds.has(id)) {
      missing.push(id)
    }
  }
  if (missing.length === 0) return

  for (const id of missing) inflightIds.add(id)
  fetchingWindow.value = true
  try {
    const res = await db.getSpeciesBatch(missing)
    if (res.species.length > 0) {
      const nextMap = new Map(rowCache.value)
      for (const item of res.species) {
        nextMap.set(item.species_taxid, item)
      }
      rowCache.value = nextMap
    }
  } finally {
    for (const id of missing) inflightIds.delete(id)
    fetchingWindow.value = inflightIds.size > 0
  }
}

const debouncedFetchBatch = useDebounceFn((start: number, end: number) => {
  void fetchMissingBatch(start, end)
}, 50)

function updateVisibleWindow() {
  const el = scrollContainer.value
  const count = total.value
  if (count === 0) {
    visibleStart.value = 0
    visibleEnd.value = 0
    return
  }
  if (!el) {
    visibleStart.value = 0
    visibleEnd.value = Math.min(count, DEFAULT_VISIBLE_ROWS)
    return
  }
  const start = Math.max(0, Math.floor(el.scrollTop / ROW_HEIGHT) - OVERSCAN)
  const visibleCount = Math.ceil(el.clientHeight / ROW_HEIGHT) + OVERSCAN * 2
  const end = Math.min(count, Math.max(start + 1, start + visibleCount))
  visibleStart.value = start
  visibleEnd.value = end

  if (hasMissingInWindow(start, end)) {
    debouncedFetchBatch(start, end)
  }
}

watch(data, async () => {
  if (scrollContainer.value) {
    scrollContainer.value.scrollTop = 0
  }
  await nextTick()
  updateVisibleWindow()
  if (hasMissingInWindow(visibleStart.value, visibleEnd.value)) {
    void fetchMissingBatch(visibleStart.value, visibleEnd.value)
  }
})

onMounted(() => {
  updateVisibleWindow()
  if (hasMissingInWindow(visibleStart.value, visibleEnd.value)) {
    void fetchMissingBatch(visibleStart.value, visibleEnd.value)
  }
  window.addEventListener('resize', updateVisibleWindow)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateVisibleWindow)
})

interface VirtualSlot {
  id: number
  row: SpeciesRow | undefined
}

const visibleSlots = computed<VirtualSlot[]>(() => {
  const list = ids.value
  const slots: VirtualSlot[] = []
  for (let i = visibleStart.value; i < visibleEnd.value; i++) {
    const id = list[i]
    if (id != null) {
      slots.push({ id, row: rowCache.value.get(id) })
    }
  }
  return slots
})

const topSpacerHeight = computed(() => visibleStart.value * ROW_HEIGHT)
const bottomSpacerHeight = computed(() =>
  Math.max(0, (total.value - visibleEnd.value) * ROW_HEIGHT)
)

const SORT_OPTIONS: { value: SpeciesSortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'size', label: 'Genome size' },
  { value: 'gc', label: 'GC %' },
  { value: 'coding', label: 'Coding exons (%)' },
  { value: 'introns_bp', label: 'Introns & UTRs (%)' },
  { value: 'noncoding', label: 'ncRNA & pseudogenes (%)' },
  { value: 'transposons_bp', label: 'Transposons & ERVs (%)' },
  { value: 'repeats_bp', label: 'Repeats (%)' },
  { value: 'intergenic_bp', label: 'Regulatory & intergenic (%)' },
  { value: 'genes', label: 'Total genes' },
  { value: 'coding_pct', label: 'Coding % of genome' },
  { value: 'biomass', label: 'Biomass' },
  { value: 'assembly', label: 'Assembly level' },
  { value: 'domain', label: 'Domain' },
  { value: 'phylum', label: 'Phylum' },
  { value: 'family', label: 'Family' },
  { value: 'accession', label: 'Accession' },
]

const COMPOSITION_LEGEND: {
  key: SpeciesSortKey
  label: string
  dotClass: string
}[] = [
  { key: 'coding', label: 'Coding exons', dotClass: 'rounded-xs bg-[#2383e2]' },
  { key: 'introns_bp', label: 'Introns & UTRs', dotClass: 'rounded-xs bg-[#34a853]' },
  { key: 'noncoding', label: 'ncRNA & pseudogenes', dotClass: 'rounded-xs bg-[#9a6dd7]' },
  { key: 'transposons_bp', label: 'Transposons & ERVs', dotClass: 'rounded-xs bg-[#d9730d]' },
  { key: 'repeats_bp', label: 'Repeats', dotClass: 'rounded-xs bg-[#06b6d4]' },
  { key: 'intergenic_bp', label: 'Regulatory & intergenic', dotClass: 'rounded-xs bg-[#9b9b9b]' },
  { key: 'gc', label: 'GC %', dotClass: 'rounded-full bg-[#6366f1]' },
]
</script>

<template>
  <article class="@container flex h-full min-w-0 flex-col overflow-hidden">
    <PageHeader fluid compact title="Sequenced Genomes" class="shrink-0" />

    <div
      class="mx-auto mt-1 flex min-h-0 w-full max-w-[1280px] min-w-0 flex-1 flex-col px-2 pb-2 sm:px-3 sm:pb-3 md:px-4"
    >
      <div
        class="flex flex-wrap items-center justify-between gap-2 py-2 text-xs text-theme-textmuted"
      >
        <div class="flex flex-wrap items-center gap-2 tabular-nums">
          <template v-if="data">
            <span>
              {{ formatNumber(total) }} species
              <span v-if="status === 'pending' || fetchingWindow" class="ml-1">· loading…</span>
            </span>
            <nav
              v-if="cladeTaxid !== null"
              aria-label="Taxonomy filter breadcrumb"
              class="flex flex-wrap items-center gap-0.5 text-xs"
            >
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text"
                @click="selectBreadcrumbCrumb(null)"
              >
                <span class="i-mdi-earth text-xs" aria-hidden="true" />
                <span>All</span>
              </button>
              <template v-for="(crumb, idx) in cladeBreadcrumbs" :key="crumb.taxid">
                <span class="text-theme-textmuted/50">/</span>
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-theme-hover hover:text-theme-text"
                  :class="
                    idx === cladeBreadcrumbs.length - 1
                      ? 'font-medium text-theme-text'
                      : 'text-theme-textmuted'
                  "
                  @click="selectBreadcrumbCrumb(crumb)"
                >
                  <span
                    v-if="TAXON_ICON_BY_TAXID[crumb.taxid]"
                    :class="TAXON_ICON_BY_TAXID[crumb.taxid]"
                    class="text-xs opacity-80"
                    aria-hidden="true"
                  />
                  <span>{{ crumb.name }}</span>
                </button>
              </template>
            </nav>
          </template>
          <template v-else-if="error">Could not load species.</template>
          <template v-else>Loading…</template>
        </div>
        <span
          v-if="loadingShards.length > 0"
          class="inline-flex items-center gap-1 rounded-full border border-theme-border bg-theme-surface px-2 py-0.5 text-[11px] text-theme-textmuted"
        >
          <span class="i-mdi-loading animate-spin text-xs" aria-hidden="true" />
          <span>Loading {{ loadingShards.join(', ') }} shard…</span>
        </span>
      </div>

      <!-- Live distributions for the current filtered list (1 scrollable row on narrow panes, 3-col grid on wider panes) -->
      <div
        class="flex shrink-0 flex-nowrap gap-2 overflow-x-auto pb-1 scrollbar-thin @[720px]:grid @[720px]:grid-cols-3 @[720px]:overflow-visible"
      >
        <HistogramChart
          class="w-[215px] shrink-0 @[720px]:w-auto"
          compact
          selectable
          :selected-ranges="sizeRanges"
          title="Genome Size"
          glossary-term="genome-size"
          description="Log₁₀-spaced assembly size (100 bp to 100 Gb)"
          :data="histData?.genomeSize"
          :format-stat="formatSizeStat"
          :bar-class="HIST_BAR_CLASS"
          end-tick-label="100 Gb"
          :loading="histLoading"
          @update:selected-ranges="sizeRanges = $event"
        />
        <HistogramChart
          class="w-[215px] shrink-0 @[720px]:w-auto"
          compact
          selectable
          :selected-ranges="codingShareRanges"
          title="Protein-Coding Share"
          glossary-term="protein-coding"
          description="Percentage of annotated genes that are protein-coding"
          :data="histData?.codingGenePercent"
          :format-stat="formatPercentStat"
          :bar-class="HIST_BAR_CLASS"
          end-tick-label="100%"
          :loading="histLoading"
          @update:selected-ranges="codingShareRanges = $event"
        />
        <HistogramChart
          class="w-[215px] shrink-0 @[720px]:w-auto"
          compact
          selectable
          :selected-ranges="geneMetric === 'density' ? geneDensityRanges : bpPerGeneRanges"
          :title="geneMetric === 'density' ? 'Gene Density' : 'bp per Gene'"
          :glossary-term="geneMetric === 'density' ? 'total-genes' : 'protein-coding'"
          :description="
            geneMetric === 'density'
              ? 'Log₁₀-spaced genes per Mb'
              : 'Log₁₀-spaced average genome bp per annotated gene'
          "
          :data="geneMetric === 'density' ? histData?.geneDensity : histData?.geneFootprint"
          :format-stat="geneMetric === 'density' ? formatDensityStat : formatFootprintStat"
          :bar-class="HIST_BAR_CLASS"
          :end-tick-label="geneMetric === 'density' ? '10k' : '1 Mb'"
          :loading="histLoading"
          @update:selected-ranges="
            geneMetric === 'density' ? (geneDensityRanges = $event) : (bpPerGeneRanges = $event)
          "
        >
          <template #header-actions>
            <div
              class="inline-flex shrink-0 rounded border border-theme-border bg-theme-surface p-px text-[9.5px] leading-none"
              role="group"
              aria-label="Gene metric view"
            >
              <button
                type="button"
                class="cursor-pointer rounded-xs px-1 py-0.5 transition-colors"
                :class="
                  geneMetric === 'density'
                    ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                    : 'text-theme-textmuted hover:text-theme-text'
                "
                :aria-pressed="geneMetric === 'density'"
                @click="((geneMetric = 'density'), (bpPerGeneRanges = []))"
              >
                Genes/Mb
              </button>
              <button
                type="button"
                class="cursor-pointer rounded-xs px-1 py-0.5 transition-colors"
                :class="
                  geneMetric === 'footprint'
                    ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                    : 'text-theme-textmuted hover:text-theme-text'
                "
                :aria-pressed="geneMetric === 'footprint'"
                @click="((geneMetric = 'footprint'), (geneDensityRanges = []))"
              >
                bp/Gene
              </button>
            </div>
          </template>
        </HistogramChart>
        <HistogramChart
          class="w-[215px] shrink-0 @[720px]:w-auto"
          compact
          selectable
          :selected-ranges="genePctRanges"
          title="Est. Gene % of Genome"
          glossary-term="genome-composition"
          description="Estimated coding % of genome assuming ~1 kb per gene"
          :data="histData?.estimatedGenomeGenePct"
          :format-stat="formatPercentStat"
          :bar-class="HIST_BAR_CLASS"
          end-tick-label="100%"
          :loading="histLoading"
          @update:selected-ranges="genePctRanges = $event"
        />
        <HistogramChart
          class="w-[215px] shrink-0 @[720px]:w-auto"
          compact
          selectable
          :selected-ranges="gcRanges"
          title="GC Content"
          glossary-term="gc-content"
          description="Genomic GC% distribution"
          :data="histData?.gcContent"
          :format-stat="formatPercentStat"
          :bar-class="HIST_BAR_CLASS"
          end-tick-label="100%"
          :loading="histLoading"
          @update:selected-ranges="gcRanges = $event"
        />
      </div>

      <div
        class="flex min-w-0 flex-nowrap items-center justify-start gap-2 overflow-x-auto py-1.5 text-xs text-theme-textmuted scrollbar-none @[640px]:flex-wrap @[640px]:justify-end @[640px]:overflow-visible @[640px]:py-2"
      >
        <div
          class="flex shrink-0 flex-nowrap items-center gap-3 @[640px]:shrink @[640px]:flex-wrap"
        >
          <div class="flex flex-nowrap items-center gap-1 @[640px]:flex-wrap">
            <button
              v-for="item in COMPOSITION_LEGEND"
              :key="item.key"
              type="button"
              class="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 transition-colors hover:bg-theme-hover hover:text-theme-text"
              :class="sort === item.key ? 'bg-theme-hover font-medium text-theme-text' : ''"
              :title="`Sort by ${item.label}`"
              @click="toggleColumnSort(item.key)"
            >
              <span class="inline-block size-2" :class="item.dotClass" />
              <span>{{ item.label }}</span>
              <span
                v-if="sort === item.key"
                :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                class="text-[10px]"
              />
            </button>
          </div>

          <!-- Sort controls -->
          <div class="inline-flex shrink-0 items-center gap-1">
            <label for="species-sort" class="sr-only">Sort by</label>
            <select
              id="species-sort"
              :value="sort"
              class="cursor-pointer rounded-md border border-theme-border bg-theme-surface px-2 py-0.5 text-[11px] text-theme-text outline-none hover:bg-theme-hover"
              @change="onSelectSort"
            >
              <option v-for="opt in SORT_OPTIONS" :key="opt.value" :value="opt.value">
                Sort: {{ opt.label }}
              </option>
            </select>
            <button
              type="button"
              class="inline-flex cursor-pointer items-center justify-center rounded-md border border-theme-border bg-theme-surface px-1.5 py-0.5 text-[11px] text-theme-text hover:bg-theme-hover"
              :title="
                dir === 'asc' ? 'Ascending (click to reverse)' : 'Descending (click to reverse)'
              "
              :aria-label="dir === 'asc' ? 'Sort ascending' : 'Sort descending'"
              @click="dir = dir === 'asc' ? 'desc' : 'asc'"
            >
              <span
                :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                class="text-xs"
              />
            </button>
          </div>

          <button
            type="button"
            class="shrink-0 cursor-pointer whitespace-nowrap rounded-md border border-theme-border px-2 py-0.5 text-[11px] transition-colors"
            :class="
              excludeOutliers
                ? 'bg-[#2383e2]/15 border-[#2383e2]/40 font-medium text-[#2383e2] dark:text-[#4ea1f3]'
                : 'bg-theme-surface text-theme-textmuted hover:text-theme-text'
            "
            title="Filter out the largest genome-size outliers (≤ P95 per domain)"
            :aria-pressed="excludeOutliers"
            @click="excludeOutliers = !excludeOutliers"
          >
            Hide outliers
          </button>

          <div
            class="inline-flex shrink-0 rounded-md border border-theme-border bg-theme-surface p-0.5 text-[11px]"
            role="group"
            aria-label="Size bar scale"
          >
            <button
              type="button"
              class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
              :class="
                barScale === 'log'
                  ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                  : 'text-theme-textmuted hover:text-theme-text'
              "
              @click="barScale = 'log'"
            >
              Log₁₀
            </button>
            <button
              type="button"
              class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
              :class="
                barScale === 'linear'
                  ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                  : 'text-theme-textmuted hover:text-theme-text'
              "
              @click="barScale = 'linear'"
            >
              Linear
            </button>
          </div>
        </div>
      </div>

      <!-- Virtualized Table (fixed total scrollHeight so scrollbar never jumps) -->
      <div class="relative min-h-0 flex-1">
        <!-- 2px colored scrollbar markers for landmark model organisms -->
        <button
          v-for="marker in landmarkMarkers"
          :key="marker.taxid"
          type="button"
          class="group absolute right-0 z-30 flex h-3 w-3.5 -translate-y-1/2 cursor-pointer items-center justify-end"
          :style="{ top: `${marker.topPct}%` }"
          :aria-label="`Jump to ${marker.sciName} at row ${marker.index + 1}`"
          @mouseenter="hoveredLandmark = marker"
          @mouseleave="hoveredLandmark = null"
          @focus="hoveredLandmark = marker"
          @blur="hoveredLandmark = null"
          @click="selectLandmarkMarker(marker.taxid, marker.index)"
        >
          <span
            class="block w-full transition-all"
            :style="{
              height: hoveredLandmark?.taxid === marker.taxid ? '3px' : '2px',
              backgroundColor: marker.color,
            }"
          />
        </button>

        <!-- Custom hover popup for landmark marker -->
        <div
          v-if="hoveredLandmark"
          class="pointer-events-none absolute right-4 z-30 w-64 -translate-y-1/2 rounded-lg border border-theme-border bg-theme-background/95 p-2.5 text-xs shadow-lg backdrop-blur-sm"
          :style="{ top: `clamp(3.25rem, ${hoveredLandmark.topPct}%, calc(100% - 3.25rem))` }"
          role="tooltip"
        >
          <div class="flex items-center gap-1.5">
            <span
              class="inline-block size-3.5 shrink-0"
              :class="[
                TAXON_ICON_BY_TAXID[hoveredLandmark.taxid] ?? 'i-mdi-dna',
                hoveredLandmark.textClass,
              ]"
              aria-hidden="true"
            />
            <span class="truncate font-medium italic text-theme-text">
              {{ hoveredLandmark.sciName }}
            </span>
            <span
              class="ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
              :class="hoveredLandmark.badgeClass"
            >
              {{ hoveredLandmark.label }}
            </span>
          </div>
          <div
            v-if="hoveredLandmarkRow"
            class="mt-2 grid grid-cols-3 gap-1.5 border-t border-theme-border/60 pt-1.5 text-[11px] tabular-nums"
          >
            <div>
              <div class="text-[10px] text-theme-textmuted">Size</div>
              <div class="font-medium text-theme-text">
                {{ formatGenomeSize(hoveredLandmarkRow.genome_size_bp) }}
              </div>
            </div>
            <div>
              <div class="text-[10px] text-theme-textmuted">Genes</div>
              <div class="font-medium text-theme-text">
                {{ formatNumber(hoveredLandmarkRow.total_gene_count) }}
              </div>
            </div>
            <div>
              <div class="text-[10px] text-theme-textmuted">GC%</div>
              <div class="font-medium text-theme-text">
                {{
                  hoveredLandmarkRow.gc_percent != null
                    ? `${hoveredLandmarkRow.gc_percent.toFixed(1)}%`
                    : '—'
                }}
              </div>
            </div>
          </div>
          <div
            class="mt-1.5 flex items-center justify-between text-[10px] tabular-nums text-theme-textmuted"
          >
            <span v-if="hoveredLandmarkRow?.assembly_level">
              {{ hoveredLandmarkRow.assembly_level }}
            </span>
            <span class="ml-auto">
              Row {{ formatNumber(hoveredLandmark.index + 1) }} / {{ formatNumber(total) }}
            </span>
          </div>
        </div>

        <div
          ref="scrollContainer"
          class="h-full min-h-48 w-full overflow-auto rounded-md border border-theme-border scrollbar-thin transition-opacity"
          :class="{ 'opacity-60': status === 'pending' }"
          @scroll="updateVisibleWindow"
        >
          <table class="w-full min-w-full border-collapse">
            <thead class="sticky top-0 z-10 bg-theme-background">
              <tr>
                <th class="n-th w-[26%] px-3">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleColumnSort('name')"
                  >
                    <span class="i-carbon-text-font" />Name
                    <span
                      v-if="sort === 'name'"
                      :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                      class="text-[10px] text-theme-text"
                    />
                  </button>
                </th>
                <th class="n-th">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleColumnSort('domain')"
                  >
                    <span class="i-carbon-tag" />Domain
                    <span
                      v-if="sort === 'domain'"
                      :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                      class="text-[10px] text-theme-text"
                    />
                  </button>
                </th>
                <th class="n-th hidden @[680px]:table-cell">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleColumnSort('phylum')"
                  >
                    <span class="i-carbon-tree-view" />Phylum
                    <span
                      v-if="sort === 'phylum'"
                      :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                      class="text-[10px] text-theme-text"
                    />
                  </button>
                </th>
                <th class="n-th hidden @[840px]:table-cell">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleColumnSort('family')"
                  >
                    <span class="i-carbon-tree-view" />Family
                    <span
                      v-if="sort === 'family'"
                      :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                      class="text-[10px] text-theme-text"
                    />
                  </button>
                </th>
                <th class="n-th text-center">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleColumnSort('assembly')"
                  >
                    <span class="i-carbon-layers" />Assembly
                    <span
                      v-if="sort === 'assembly'"
                      :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                      class="text-[10px] text-theme-text"
                    />
                  </button>
                </th>
                <th class="n-th w-48">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleColumnSort('size')"
                  >
                    <span class="i-carbon-ruler" />Genome size
                    <span
                      v-if="sort === 'size'"
                      :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                      class="text-[10px] text-theme-text"
                    />
                  </button>
                </th>
                <th class="n-th hidden w-24 pr-3 @[560px]:table-cell">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleColumnSort('gc')"
                  >
                    <span class="i-carbon-hashtag" />GC %
                    <span
                      v-if="sort === 'gc'"
                      :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                      class="text-[10px] text-theme-text"
                    />
                  </button>
                </th>
                <th class="n-th hidden w-28 pr-3 @[720px]:table-cell">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleColumnSort('biomass')"
                  >
                    <span class="i-mdi-sprout-outline" />Biomass
                    <span
                      v-if="sort === 'biomass'"
                      :class="dir === 'asc' ? 'i-carbon-arrow-up' : 'i-carbon-arrow-down'"
                      class="text-[10px] text-theme-text"
                    />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="topSpacerHeight > 0" aria-hidden="true">
                <td
                  :colspan="8"
                  :style="{ height: `${topSpacerHeight}px`, padding: 0, border: 0 }"
                />
              </tr>
              <tr
                v-for="slot in visibleSlots"
                :key="slot.id"
                class="n-hover"
                :class="[
                  slot.row ? 'cursor-pointer' : '',
                  selectedSpecies?.species_taxid === slot.id
                    ? 'bg-theme-hover'
                    : (LANDMARK_BY_TAXID.get(slot.id)?.rowClass ?? ''),
                ]"
                :style="{ height: `${ROW_HEIGHT}px` }"
                @click="slot.row && ((selectedTaxon = null), (selectedSpecies = slot.row))"
              >
                <template v-if="slot.row">
                  <td
                    class="n-td max-w-0 px-3"
                    :class="LANDMARK_BY_TAXID.get(slot.id)?.borderClass ?? ''"
                  >
                    <div class="flex min-w-0 items-center gap-1.5">
                      <span
                        class="truncate font-medium italic"
                        :class="LANDMARK_BY_TAXID.get(slot.id)?.textClass ?? ''"
                        :title="slot.row.scientific_name"
                      >
                        {{ slot.row.scientific_name }}
                      </span>
                      <span
                        v-if="LANDMARK_BY_TAXID.get(slot.id)"
                        class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none"
                        :class="LANDMARK_BY_TAXID.get(slot.id)!.badgeClass"
                      >
                        {{ LANDMARK_BY_TAXID.get(slot.id)!.label }}
                      </span>
                    </div>
                  </td>
                  <td class="n-td text-theme-textmuted">
                    {{ slot.row.domain }}
                  </td>
                  <td
                    class="n-td hidden max-w-36 truncate text-theme-textmuted @[680px]:table-cell"
                    :title="slot.row.phylum ?? ''"
                  >
                    {{ slot.row.phylum ?? '—' }}
                  </td>
                  <td
                    class="n-td hidden max-w-36 truncate text-theme-textmuted @[840px]:table-cell"
                    :title="slot.row.family ?? ''"
                  >
                    {{ slot.row.family ?? '—' }}
                  </td>
                  <td class="n-td text-center">
                    <AssemblyGauge :level="slot.row.assembly_level" />
                  </td>
                  <td class="n-td">
                    <GenomeSizeBar
                      :domain="slot.row.domain"
                      :genome-size-bp="slot.row.genome_size_bp"
                      :max-genome-size-bp="maxGenomeSize"
                      :total-gene-count="slot.row.total_gene_count"
                      :protein-coding-gene-count="slot.row.protein_coding_gene_count"
                      :scale="barScale"
                    />
                  </td>
                  <td class="n-td hidden pr-3 @[560px]:table-cell">
                    <div
                      v-if="slot.row.gc_percent != null"
                      class="flex w-20 items-center gap-1.5"
                      :title="`${slot.row.gc_percent.toFixed(1)}% GC`"
                    >
                      <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-theme-hover">
                        <div
                          class="h-full rounded-full bg-[#6366f1]"
                          :style="{
                            width: `${Math.min(100, Math.max(0, slot.row.gc_percent))}%`,
                          }"
                        />
                      </div>
                      <span
                        class="w-9 shrink-0 text-right font-mono text-[11px] tabular-nums text-theme-textmuted"
                      >
                        {{ slot.row.gc_percent.toFixed(1) }}
                      </span>
                    </div>
                    <span v-else class="text-xs text-theme-textmuted">—</span>
                  </td>
                  <td class="n-td hidden pr-3 @[720px]:table-cell">
                    <div
                      v-if="slot.row.biomass_gtc != null"
                      class="flex w-32 items-center gap-1.5"
                      :title="`${formatGtC(slot.row.biomass_gtc)} global biomass`"
                    >
                      <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-theme-hover">
                        <div
                          class="h-full rounded-full bg-[#10b981]"
                          :style="{
                            width: `${Math.min(
                              100,
                              Math.max(
                                4,
                                ((Math.log10(Math.max(1e-7, slot.row.biomass_gtc)) + 7) /
                                  (Math.log10(SPECIES_BIOMASS_MAX_GTC) + 7)) *
                                  100
                              )
                            )}%`,
                          }"
                        />
                      </div>
                      <span
                        class="shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-theme-textmuted"
                      >
                        {{ formatGtC(slot.row.biomass_gtc) }}
                      </span>
                    </div>
                    <span v-else class="text-xs text-theme-textmuted">—</span>
                  </td>
                </template>
                <template v-else>
                  <td class="n-td px-3"><span class="skeleton block h-3.5 w-40" /></td>
                  <td class="n-td"><span class="skeleton block h-4 w-16" /></td>
                  <td class="n-td"><span class="skeleton block h-3.5 w-24" /></td>
                  <td class="n-td"><span class="skeleton block h-3.5 w-24" /></td>
                  <td class="n-td text-center">
                    <span class="skeleton mx-auto block size-4 rounded-full" />
                  </td>
                  <td class="n-td"><span class="skeleton block h-3 w-40" /></td>
                  <td class="n-td pr-3"><span class="skeleton block h-2 w-16" /></td>
                  <td class="n-td pr-3"><span class="skeleton block h-2 w-20" /></td>
                </template>
              </tr>
              <tr v-if="bottomSpacerHeight > 0" aria-hidden="true">
                <td
                  :colspan="8"
                  :style="{ height: `${bottomSpacerHeight}px`, padding: 0, border: 0 }"
                />
              </tr>
              <tr v-if="data && total === 0">
                <td colspan="8" class="n-td py-10 text-center text-theme-textmuted">
                  No species match your filters.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </article>
</template>
