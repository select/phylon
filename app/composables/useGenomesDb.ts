import { readonly, ref, useRuntimeConfig } from '#imports'
import type {
  HistogramsResponse,
  SpeciesBatchResponse,
  SpeciesCompareResponse,
  SpeciesIdsResponse,
  SpeciesResponse,
  SpeciesRow,
  SummaryResponse,
  TaxaResponse,
  TaxonDetailResponse,
} from '#shared/types/genomes'
import type {
  BootstrapPayload,
  GenomesWorkerRequest,
  GenomesWorkerResponse,
  HistogramsQueryParams,
  ShardId,
  SpeciesGeneLengthResponse,
  SpeciesIdsQueryParams,
  SpeciesSearchQueryParams,
  TaxaDetailQueryParams,
  TaxaQueryParams,
  TaxaSearchPathsQueryParams,
  TaxaSearchPathsResponse,
} from '#shared/types/worker'
import { fetchGeneLengths } from '~/utils/geneLengths'

type WorkerPayload = GenomesWorkerRequest extends infer R
  ? R extends { id: string }
    ? Omit<R, 'id'>
    : never
  : never

const isReady = ref(false)
const loadingShards = ref<ShardId[]>([])

let worker: Worker | null = null
let initPromise: Promise<void> | null = null
let bootstrapPromise: Promise<BootstrapPayload> | null = null
let bootstrapSpeciesMap: Map<number, SpeciesRow> | null = null
let requestCounter = 0

const pending = new Map<
  string,
  { resolve: (value: unknown) => void; reject: (reason?: unknown) => void }
>()

function getNormalizedBaseURL(): string {
  const raw = useRuntimeConfig().app.baseURL || '/'
  return raw.endsWith('/') ? raw : `${raw}/`
}

function loadBootstrap(): Promise<BootstrapPayload> {
  if (!import.meta.client) {
    return Promise.reject(new Error('useGenomesDb bootstrap is only available on the client'))
  }
  if (bootstrapPromise) return bootstrapPromise

  const baseURL = getNormalizedBaseURL()
  bootstrapPromise = fetch(`${baseURL}db/bootstrap.json`)
    .then(async res => {
      if (!res.ok) {
        throw new Error(`Failed to load bootstrap.json (${res.status})`)
      }
      const data = (await res.json()) as BootstrapPayload
      const map = new Map<number, SpeciesRow>()
      for (const row of data.defaultFirstPage) {
        map.set(row.species_taxid, row)
      }
      for (const row of data.landmarkSpecies) {
        map.set(row.species_taxid, row)
      }
      bootstrapSpeciesMap = map
      return data
    })
    .catch(err => {
      bootstrapPromise = null
      throw err
    })

  return bootstrapPromise
}

function postToWorker<T>(payload: WorkerPayload): Promise<T> {
  if (!worker) {
    return Promise.reject(new Error('Genomes worker is not initialized'))
  }
  const id = `req-${++requestCounter}`
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: value => resolve(value as T),
      reject,
    })
    worker!.postMessage({ ...payload, id } as GenomesWorkerRequest)
  })
}

function ensureInitialized(): Promise<void> {
  if (!import.meta.client) {
    return Promise.reject(new Error('useGenomesDb is only available on the client'))
  }
  if (initPromise) return initPromise

  initPromise = (async () => {
    const baseURL = getNormalizedBaseURL()
    const bootstrap = await loadBootstrap()

    worker = new Worker(new URL('../workers/genomes.worker.ts', import.meta.url), {
      type: 'module',
    })

    worker.onmessage = (event: MessageEvent<GenomesWorkerResponse>) => {
      const msg = event.data
      if ('type' in msg && msg.type === 'shard-progress') {
        if (msg.status === 'loading') {
          if (!loadingShards.value.includes(msg.shard)) {
            loadingShards.value = [...loadingShards.value, msg.shard]
          }
        } else {
          loadingShards.value = loadingShards.value.filter(s => s !== msg.shard)
        }
        return
      }

      if ('id' in msg) {
        const entry = pending.get(msg.id)
        if (!entry) return
        pending.delete(msg.id)
        if (msg.ok) {
          entry.resolve(msg.data)
        } else {
          entry.reject(new Error(msg.error))
        }
      }
    }

    worker.onerror = (event: ErrorEvent) => {
      const err = new Error(event.message || 'Genomes worker error')
      for (const [, entry] of pending) {
        entry.reject(err)
      }
      pending.clear()
    }

    await postToWorker<void>({
      type: 'init',
      baseURL,
      manifest: bootstrap.manifest,
    })
    isReady.value = true
  })().catch(err => {
    initPromise = null
    throw err
  })

  return initPromise
}

async function rpc<T>(payload: WorkerPayload): Promise<T> {
  await ensureInitialized()
  return postToWorker<T>(payload)
}

function hasRangeFilters(
  params: Pick<
    HistogramsQueryParams,
    | 'sizeRanges'
    | 'codingShareRanges'
    | 'geneDensityRanges'
    | 'bpPerGeneRanges'
    | 'genePctRanges'
    | 'gcRanges'
    | 'biomassRanges'
    | 'bodyLengthRanges'
    | 'lifespanRanges'
  >
): boolean {
  return Boolean(
    params.sizeRanges ||
    params.codingShareRanges ||
    params.geneDensityRanges ||
    params.bpPerGeneRanges ||
    params.genePctRanges ||
    params.gcRanges ||
    params.biomassRanges ||
    params.bodyLengthRanges ||
    params.lifespanRanges
  )
}

function isDefaultLifeFilter(params: HistogramsQueryParams): boolean {
  return (
    (!params.q || params.q.trim() === '') &&
    (!params.domain || params.domain === 'all') &&
    (params.clade == null || params.clade <= 1) &&
    !params.notNull &&
    !hasRangeFilters(params)
  )
}

export function useGenomesDb() {
  if (import.meta.client) {
    void loadBootstrap()
    void ensureInitialized()
  }

  async function getSpeciesIds(params: SpeciesIdsQueryParams = {}): Promise<SpeciesIdsResponse> {
    if (
      isDefaultLifeFilter(params) &&
      (!params.sort || params.sort === 'name') &&
      (!params.dir || params.dir === 'asc')
    ) {
      const bootstrap = await loadBootstrap()
      return params.excludeOutliers ? bootstrap.defaultIds.noOutliers : bootstrap.defaultIds.all
    }
    return rpc<SpeciesIdsResponse>({ type: 'species-ids', params })
  }

  async function getSpeciesBatch(ids: number[]): Promise<SpeciesBatchResponse> {
    if (ids.length === 0) {
      return { species: [] }
    }
    await loadBootstrap()
    if (bootstrapSpeciesMap && ids.every(id => bootstrapSpeciesMap!.has(id))) {
      return { species: ids.map(id => bootstrapSpeciesMap!.get(id)!) }
    }
    return rpc<SpeciesBatchResponse>({ type: 'species-batch', ids })
  }

  async function searchSpecies(params: SpeciesSearchQueryParams = {}): Promise<SpeciesResponse> {
    return rpc<SpeciesResponse>({ type: 'species-search', params })
  }

  async function getSpeciesCompare(taxids: number[] = []): Promise<SpeciesCompareResponse> {
    const bootstrap = await loadBootstrap()
    if (taxids.length === 0) {
      return bootstrap.defaultCompare
    }
    const defaultMap = new Map(
      bootstrap.defaultCompare.items.map(item => [item.species_taxid, item])
    )
    if (taxids.every(id => defaultMap.has(id))) {
      return { items: taxids.map(id => defaultMap.get(id)!) }
    }
    return rpc<SpeciesCompareResponse>({ type: 'species-compare', taxids })
  }

  async function getHistograms(params: HistogramsQueryParams = {}): Promise<HistogramsResponse> {
    if (isDefaultLifeFilter(params)) {
      const bootstrap = await loadBootstrap()
      return params.excludeOutliers
        ? bootstrap.defaultHistograms.noOutliers
        : bootstrap.defaultHistograms.all
    }
    return rpc<HistogramsResponse>({ type: 'histograms', params })
  }

  async function getTaxa(params: TaxaQueryParams = {}): Promise<TaxaResponse> {
    return rpc<TaxaResponse>({ type: 'taxa', params })
  }

  async function getTaxonDetail(params: TaxaDetailQueryParams): Promise<TaxonDetailResponse> {
    return rpc<TaxonDetailResponse>({ type: 'taxa-detail', params })
  }

  async function getTaxaSearchPaths(
    params: TaxaSearchPathsQueryParams
  ): Promise<TaxaSearchPathsResponse> {
    return rpc<TaxaSearchPathsResponse>({ type: 'taxa-search-paths', params })
  }

  async function getSummary(): Promise<SummaryResponse> {
    const bootstrap = await loadBootstrap()
    return bootstrap.summary
  }

  async function getGeneLengths(taxid: number): Promise<SpeciesGeneLengthResponse> {
    const res = await rpc<string | { ftpPath: string | null } | null>({
      type: 'species-ftp-path',
      taxid,
    })
    const ftpPath = typeof res === 'string' ? res : (res?.ftpPath ?? null)
    return fetchGeneLengths(taxid, ftpPath)
  }

  return {
    isReady: readonly(isReady),
    loadingShards: readonly(loadingShards),
    getSpeciesIds,
    getSpeciesBatch,
    searchSpecies,
    getSpeciesCompare,
    getHistograms,
    getTaxa,
    getTaxonDetail,
    getTaxaSearchPaths,
    getSummary,
    getGeneLengths,
  }
}
