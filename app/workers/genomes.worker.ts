import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import type { SQLite3, SQLiteDatabase, Sqlite3InitFn } from '~/types/sqlite-wasm'
import { DOMAINS, isDomain } from '#shared/types/genomes'
import type {
  AssemblyLevelCount,
  Domain,
  HistogramsResponse,
  Portal,
  SpeciesBatchResponse,
  SpeciesCompareResponse,
  SpeciesCompareRow,
  SpeciesIdsResponse,
  SpeciesResponse,
  SpeciesRow,
  SummaryResponse,
  TaxaResponse,
  TaxonDetailResponse,
  TaxonNode,
} from '#shared/types/genomes'
import {
  ALL_DOMAINS_MASK,
  DOMAIN_MASK_BITS,
  DOMAIN_SHARD_IDS,
  DOMAIN_TO_SHARD,
} from '#shared/types/worker'
import type {
  BootstrapManifest,
  DomainShardId,
  GenomesWorkerRequest,
  GenomesWorkerResponse,
  HistogramsQueryParams,
  ShardId,
  SpeciesIdsQueryParams,
  SpeciesSearchQueryParams,
  TaxaDetailQueryParams,
  TaxaQueryParams,
  TaxaSearchPathsQueryParams,
} from '#shared/types/worker'
import {
  DOMAIN_SQL,
  NCBI_URL_SQL,
  SORT_EXPRESSIONS,
  SPECIES_SELECT_COLUMNS,
  buildSpeciesWhere,
  computeHistogramsFromRows,
  deriveFtpPath,
  parseCladeTaxid,
  parseDir,
  parseDomainParam,
  parseExcludeOutliers,
  parseNotNullColumns,
  parseNumericRanges,
  parseSort,
} from '#shared/utils/speciesSql'
import type { HistogramFilterParams, SpeciesMetricRow } from '#shared/utils/speciesSql'

// ---------------------------------------------------------------------------
// Constants & State
// ---------------------------------------------------------------------------

// SQLite 3 magic header: "SQLite format 3\0" (16 bytes)
const SQLITE_MAGIC = [
  0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00,
] as const

const DB_CACHE_PREFIX = 'tree-of-life-db-v'
const DB_CACHE_NAME = `${DB_CACHE_PREFIX}1`

const DEFAULT_COMPARE_TAXIDS = [9606, 10090, 7955, 7227, 3702, 6239, 4932, 562, 2190]
const MAX_BATCH_IDS = 500
const MAJOR_RANKS = new Set([
  'domain',
  'acellular root',
  'superkingdom',
  'kingdom',
  'phylum',
  'class',
  'order',
  'family',
  'genus',
  'species',
])

let sqlite3: SQLite3 | null = null
let db: SQLiteDatabase | null = null
let baseURL = '/'
let manifest: BootstrapManifest | null = null
let initPromise: Promise<void> | null = null
let hasPrunedOldCaches = false

const attachedShards = new Set<DomainShardId>()
const shardAttachPromises = new Map<DomainShardId, Promise<void>>()

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function normalizeBaseUrl(raw: string): string {
  if (!raw) return '/'
  return raw.endsWith('/') ? raw : `${raw}/`
}

function resolveShardUrl(file: string): string {
  if (file.startsWith('http://') || file.startsWith('https://') || file.startsWith('/')) {
    return file
  }
  const clean = file.replace(/^db\//, '')
  return `${baseURL}db/${clean}`
}

function postWorkerResponse(msg: GenomesWorkerResponse) {
  self.postMessage(msg)
}

function emitShardProgress(shard: ShardId, status: 'loading' | 'ready') {
  postWorkerResponse({ type: 'shard-progress', shard, status })
}

function execAll<T>(database: SQLiteDatabase, sql: string, bind?: (string | number)[]): T[] {
  return database.exec({
    sql,
    ...(bind && bind.length > 0 ? { bind } : {}),
    returnValue: 'resultRows',
    rowMode: 'object',
  }) as T[]
}

function execOne<T>(
  database: SQLiteDatabase,
  sql: string,
  bind?: (string | number)[]
): T | undefined {
  const rows = execAll<T>(database, sql, bind)
  return rows[0]
}

// ---------------------------------------------------------------------------
// Cache API & Gzip Streaming Fetch
// ---------------------------------------------------------------------------

function hasSqliteMagic(bytes: Uint8Array): boolean {
  if (bytes.length < SQLITE_MAGIC.length) return false
  for (let i = 0; i < SQLITE_MAGIC.length; i++) {
    if (bytes[i] !== SQLITE_MAGIC[i]) return false
  }
  return true
}

function buildCanonicalCacheKey(url: string): string {
  try {
    const resolved = new URL(url, self.location.href)
    return `${resolved.origin}${resolved.pathname}${resolved.search}`
  } catch {
    return url
  }
}

async function pruneOldDbCaches(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return
    const keys = await caches.keys()
    await Promise.all(
      keys
        .filter(key => key.startsWith(DB_CACHE_PREFIX) && key !== DB_CACHE_NAME)
        .map(key => caches.delete(key))
    )
  } catch {
    // Ignore cache cleanup errors
  }
}

async function openDbCache(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null
    const cache = await caches.open(DB_CACHE_NAME)
    if (!hasPrunedOldCaches) {
      hasPrunedOldCaches = true
      void pruneOldDbCaches()
    }
    return cache
  } catch {
    return null
  }
}

async function writeDbToCache(
  cache: Cache,
  cacheKey: string,
  bytes: Uint8Array,
  etag: string | null,
  lastModified: string | null,
  encoding: 'gzip' | 'raw'
): Promise<void> {
  try {
    const headers = new Headers({
      'Content-Type': 'application/x-sqlite3',
      'Content-Length': String(bytes.byteLength),
      'X-DB-Encoding': encoding,
    })
    if (etag) headers.set('X-DB-ETag', etag)
    if (lastModified) headers.set('X-DB-Last-Modified', lastModified)

    const body: BodyInit =
      bytes.buffer instanceof ArrayBuffer &&
      bytes.byteOffset === 0 &&
      bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer
        : (bytes as unknown as BodyInit)

    await cache.put(cacheKey, new Response(body, { status: 200, headers }))
  } catch {
    // Ignore Cache API write errors (e.g. quota exceeded)
  }
}

async function readStreamWithMagicCheck(
  body: ReadableStream<Uint8Array>
): Promise<{ isGzip: boolean; isSqlite: boolean; stream: ReadableStream<Uint8Array> }> {
  const reader = body.getReader()
  const firstChunks: Uint8Array[] = []
  let totalRead = 0

  while (totalRead < SQLITE_MAGIC.length) {
    const { done, value } = await reader.read()
    if (done) break
    if (value && value.byteLength > 0) {
      firstChunks.push(value)
      totalRead += value.byteLength
    }
  }

  let header: Uint8Array
  if (firstChunks.length === 1) {
    header = firstChunks[0]!
  } else {
    header = new Uint8Array(totalRead)
    let offset = 0
    for (const chunk of firstChunks) {
      header.set(chunk, offset)
      offset += chunk.byteLength
    }
  }

  const isGzip = header.length >= 2 && header[0] === 0x1f && header[1] === 0x8b
  const isSqlite = hasSqliteMagic(header)

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (header.byteLength > 0) {
        controller.enqueue(header)
      }
    },
    async pull(controller) {
      const { done, value } = await reader.read()
      if (done) {
        controller.close()
      } else if (value) {
        controller.enqueue(value)
      }
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })

  return { isGzip, isSqlite, stream }
}

async function decodeDatabaseResponse(response: Response): Promise<{
  bytes: Uint8Array
  encoding: 'gzip' | 'raw'
}> {
  if (!response.body) {
    throw new Error(`Empty response body from ${response.url}`)
  }

  const { isGzip, isSqlite, stream } = await readStreamWithMagicCheck(response.body)

  if (isGzip) {
    if (typeof DecompressionStream === 'undefined') {
      await stream.cancel()
      throw new Error('DecompressionStream("gzip") is not supported in this browser')
    }
    const decompressed = stream.pipeThrough(
      new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>
    )
    const bytes = new Uint8Array(await new Response(decompressed).arrayBuffer())
    if (!hasSqliteMagic(bytes)) {
      throw new Error('Decompressed response is not a valid SQLite database')
    }
    return { bytes, encoding: 'gzip' }
  }

  if (isSqlite) {
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
    if (!hasSqliteMagic(bytes)) {
      throw new Error('Response is not a valid SQLite database')
    }
    return { bytes, encoding: 'raw' }
  }

  await stream.cancel()
  throw new Error('Response is neither gzipped nor a valid SQLite database')
}

async function revalidateCacheInBackground(
  url: string,
  cacheKey: string,
  cachedResponse: Response
): Promise<void> {
  try {
    const cachedEtag = cachedResponse.headers.get('X-DB-ETag')
    const cachedLastModified = cachedResponse.headers.get('X-DB-Last-Modified')

    const headers = new Headers()
    if (cachedEtag) headers.set('If-None-Match', cachedEtag)
    if (cachedLastModified) headers.set('If-Modified-Since', cachedLastModified)

    const response = await fetch(url, { headers, cache: 'no-cache' })
    if (response.status === 304 || !response.ok) {
      await response.body?.cancel()
      return
    }

    const respEtag = response.headers.get('ETag')
    const respLastModified = response.headers.get('Last-Modified')
    if (
      (cachedEtag && respEtag && respEtag === cachedEtag) ||
      (!cachedEtag && cachedLastModified && respLastModified === cachedLastModified)
    ) {
      await response.body?.cancel()
      return
    }

    const { bytes, encoding } = await decodeDatabaseResponse(response)
    const cache = await openDbCache()
    if (cache) {
      await writeDbToCache(cache, cacheKey, bytes, respEtag, respLastModified, encoding)
    }
  } catch {
    // Silently ignore background revalidation failures
  }
}

async function fetchShardBytesFromNetwork(url: string): Promise<{
  bytes: Uint8Array
  etag: string | null
  lastModified: string | null
  encoding: 'gzip' | 'raw'
}> {
  const response = await fetch(url)
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(
      `Failed to fetch database shard (${url}): ${response.status} ${response.statusText}`
    )
  }

  const { bytes, encoding } = await decodeDatabaseResponse(response)
  return {
    bytes,
    etag: response.headers.get('ETag'),
    lastModified: response.headers.get('Last-Modified'),
    encoding,
  }
}

async function fetchShardBytes(url: string): Promise<{ bytes: Uint8Array; fromCache: boolean }> {
  const cacheKey = buildCanonicalCacheKey(url)
  const cache = await openDbCache()

  if (cache) {
    try {
      const cachedResponse = await cache.match(cacheKey)
      if (cachedResponse) {
        const cachedBytes = new Uint8Array(await cachedResponse.arrayBuffer())
        if (hasSqliteMagic(cachedBytes)) {
          void revalidateCacheInBackground(url, cacheKey, cachedResponse)
          return { bytes: cachedBytes, fromCache: true }
        }
        await cache.delete(cacheKey).catch(() => {})
      }
    } catch {
      // Fall through to network fetch
    }
  }

  const { bytes, etag, lastModified, encoding } = await fetchShardBytesFromNetwork(url)
  if (cache) {
    void writeDbToCache(cache, cacheKey, bytes, etag, lastModified, encoding)
  }
  return { bytes, fromCache: false }
}

// ---------------------------------------------------------------------------
// SQLite WASM Initialization & Shard Deserialization
// ---------------------------------------------------------------------------

async function initSqliteModule(): Promise<SQLite3> {
  if (sqlite3) return sqlite3

  const initFn = sqlite3InitModule as unknown as Sqlite3InitFn
  sqlite3 = await initFn({
    print: (...args: unknown[]) => console.log(...args),
    printErr: (...args: unknown[]) => console.error(...args),
    locateFile: (file: string) => {
      if (file.endsWith('.wasm')) {
        return `${baseURL}sqlite-wasm/${file}`
      }
      return file
    },
  })
  return sqlite3
}

function deserializeIntoSchema(
  sqlite: SQLite3,
  database: SQLiteDatabase,
  schemaName: string,
  bytes: Uint8Array
): void {
  if (typeof sqlite.capi.sqlite3_deserialize !== 'function') {
    throw new Error('sqlite3_deserialize is not available in this SQLite WASM build')
  }
  if (!database.pointer) {
    throw new Error('Database pointer is undefined')
  }

  const pMem = sqlite.capi.sqlite3_malloc(bytes.byteLength)
  if (!pMem) {
    throw new Error(`Failed to allocate ${bytes.byteLength} bytes in WASM for ${schemaName}`)
  }

  try {
    sqlite.wasm.heap8u().set(bytes, pMem)
  } catch (err) {
    sqlite.capi.sqlite3_free(pMem)
    throw err
  }

  const flags = sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite.capi.SQLITE_DESERIALIZE_READONLY

  const rc = sqlite.capi.sqlite3_deserialize(
    database.pointer,
    schemaName,
    pMem,
    bytes.byteLength,
    bytes.byteLength,
    flags
  )

  if (rc !== sqlite.capi.SQLITE_OK) {
    const errMsg = sqlite.capi.sqlite3_errmsg(database.pointer)
    throw new Error(`Failed to deserialize ${schemaName}: ${errMsg}`)
  }
}

function validateCoreSchema(database: SQLiteDatabase): void {
  const tables = execAll<{ name: string }>(
    database,
    "SELECT name FROM sqlite_master WHERE type = 'table'"
  )
  const names = new Set(tables.map(t => t.name))
  for (const required of ['taxa_nodes', 'phylo_nodes', 'portals', 'ftp_overrides']) {
    if (!names.has(required)) {
      throw new Error(`Invalid core.db schema: missing table "${required}"`)
    }
  }
}

function rebuildSpeciesView(): void {
  if (!db) return
  db.exec({ sql: 'DROP VIEW IF EXISTS temp.species' })
  if (attachedShards.size === 0) return

  const selects = Array.from(attachedShards).map(shard => `SELECT * FROM sp_${shard}.species`)
  db.exec({
    sql: `CREATE TEMP VIEW temp.species AS ${selects.join(' UNION ALL ')}`,
  })
}

async function attachSingleShard(shardId: DomainShardId): Promise<void> {
  if (attachedShards.has(shardId)) return
  const existing = shardAttachPromises.get(shardId)
  if (existing) return existing

  const promise = (async () => {
    if (!db || !sqlite3 || !manifest) {
      throw new Error('Worker not initialized. Call init first.')
    }

    const entry = manifest.shards[shardId]
    if (!entry) {
      throw new Error(`Missing manifest entry for shard "${shardId}"`)
    }

    emitShardProgress(shardId, 'loading')
    const url = resolveShardUrl(entry.file)
    const fetchResult = await fetchShardBytes(url)

    const schemaName = `sp_${shardId}`
    const attachAndDeserialize = (bytes: Uint8Array) => {
      if (!db || !sqlite3) throw new Error('Database closed')
      db.exec({ sql: `ATTACH DATABASE ':memory:' AS ${schemaName}` })
      try {
        deserializeIntoSchema(sqlite3, db, schemaName, bytes)
        // Quick sanity check that species table exists in shard
        execOne<{ cnt: number }>(db, `SELECT COUNT(*) AS cnt FROM ${schemaName}.species LIMIT 1`)
      } catch (err) {
        try {
          db.exec({ sql: `DETACH DATABASE ${schemaName}` })
        } catch {
          // Ignore detach cleanup error
        }
        throw err
      }
    }

    try {
      attachAndDeserialize(fetchResult.bytes)
    } catch (err) {
      if (!fetchResult.fromCache) throw err
      // Evict corrupt cache entry and retry from network
      const cacheKey = buildCanonicalCacheKey(url)
      const cache = await openDbCache()
      if (cache) await cache.delete(cacheKey).catch(() => {})
      const networkResult = await fetchShardBytesFromNetwork(url)
      attachAndDeserialize(networkResult.bytes)
      if (cache) {
        void writeDbToCache(
          cache,
          cacheKey,
          networkResult.bytes,
          networkResult.etag,
          networkResult.lastModified,
          networkResult.encoding
        )
      }
    }

    attachedShards.add(shardId)
    emitShardProgress(shardId, 'ready')
  })()

  shardAttachPromises.set(shardId, promise)
  try {
    await promise
  } finally {
    shardAttachPromises.delete(shardId)
  }
}

async function ensureShards(mask: number): Promise<void> {
  const needed = DOMAIN_SHARD_IDS.filter(
    shard => (mask & DOMAIN_MASK_BITS[shard]) !== 0 && !attachedShards.has(shard)
  )
  if (needed.length === 0) return

  await Promise.all(needed.map(shard => attachSingleShard(shard)))
  rebuildSpeciesView()
}

// ---------------------------------------------------------------------------
// Domain Mask Routing
// ---------------------------------------------------------------------------

function resolveCladeDomainMask(cladeTaxid: number): number {
  if (!db) return ALL_DOMAINS_MASK
  if (cladeTaxid <= 1) return ALL_DOMAINS_MASK

  if (cladeTaxid < 0) {
    const row = execOne<{ domain_mask: number }>(
      db,
      'SELECT domain_mask FROM phylo_nodes WHERE taxid = ?',
      [cladeTaxid]
    )
    return row?.domain_mask ?? ALL_DOMAINS_MASK
  }

  const taxaRow = execOne<{ domain_mask: number }>(
    db,
    'SELECT domain_mask FROM taxa_nodes WHERE taxid = ?',
    [cladeTaxid]
  )
  if (taxaRow) return taxaRow.domain_mask

  const phyloRow = execOne<{ domain_mask: number }>(
    db,
    'SELECT domain_mask FROM phylo_nodes WHERE taxid = ?',
    [cladeTaxid]
  )
  return phyloRow?.domain_mask ?? ALL_DOMAINS_MASK
}

function resolveDomainMask(domain: Domain | 'all' | undefined, cladeTaxid: number | null): number {
  let mask = ALL_DOMAINS_MASK
  if (domain && domain !== 'all' && isDomain(domain)) {
    mask &= DOMAIN_MASK_BITS[DOMAIN_TO_SHARD[domain]]
  }
  if (cladeTaxid != null && cladeTaxid > 1) {
    mask &= resolveCladeDomainMask(cladeTaxid)
  }
  return mask
}

// ---------------------------------------------------------------------------
// Shared Query Helpers (Parity with server/utils/speciesQuery.ts)
// ---------------------------------------------------------------------------

function applyOutlierCutoff(
  database: SQLiteDatabase,
  whereSql: string,
  params: (string | number)[]
): { whereSql: string; params: (string | number)[]; cutoffBp: number | null } {
  const baseWhere = whereSql ? `${whereSql} AND genome_size_bp > 0` : 'WHERE genome_size_bp > 0'

  const domainCounts = execAll<{ dom: string; cnt: number }>(
    database,
    `SELECT ${DOMAIN_SQL} AS dom, COUNT(*) AS cnt FROM species ${baseWhere} GROUP BY dom`,
    params
  )

  const totalCnt = domainCounts.reduce((sum, r) => sum + r.cnt, 0)
  if (totalCnt < 20) {
    return { whereSql, params, cutoffBp: null }
  }

  let cutoffBp: number | null = null
  if (domainCounts.length <= 1) {
    const offset = Math.max(0, Math.floor(totalCnt * 0.95) - 1)
    const row = execOne<{ genome_size_bp: number }>(
      database,
      `SELECT genome_size_bp FROM species ${baseWhere} ORDER BY genome_size_bp ASC LIMIT 1 OFFSET ?`,
      [...params, offset]
    )
    cutoffBp = row?.genome_size_bp ?? null
  } else {
    // When spanning multiple domains (e.g. Life), use the largest per-domain P95 so
    // small-genome domains (Bacteria/Viruses) do not truncate normal Eukaryote genomes.
    for (const d of domainCounts) {
      if (d.cnt < 20) continue
      const offset = Math.max(0, Math.floor(d.cnt * 0.95) - 1)
      const row = execOne<{ genome_size_bp: number }>(
        database,
        `SELECT genome_size_bp FROM species ${baseWhere} AND (${DOMAIN_SQL}) = ? ORDER BY genome_size_bp ASC LIMIT 1 OFFSET ?`,
        [...params, d.dom, offset]
      )
      if (row && (cutoffBp == null || row.genome_size_bp > cutoffBp)) {
        cutoffBp = row.genome_size_bp
      }
    }
  }

  if (cutoffBp == null) {
    return { whereSql, params, cutoffBp: null }
  }
  const nextWhere = whereSql ? `${whereSql} AND genome_size_bp <= ?` : 'WHERE genome_size_bp <= ?'
  return {
    whereSql: nextWhere,
    params: [...params, cutoffBp],
    cutoffBp,
  }
}

// ---------------------------------------------------------------------------
// Request Handlers
// ---------------------------------------------------------------------------

async function handleInit(
  req: Extract<GenomesWorkerRequest, { type: 'init' }>
): Promise<{ ready: true }> {
  if (initPromise) {
    await initPromise
    return { ready: true }
  }

  baseURL = normalizeBaseUrl(req.baseURL)
  manifest = req.manifest

  initPromise = (async () => {
    emitShardProgress('core', 'loading')
    const coreUrl = resolveShardUrl(manifest!.shards.core.file)
    const [sqlite, fetchResult] = await Promise.all([initSqliteModule(), fetchShardBytes(coreUrl)])

    const loadCore = (bytes: Uint8Array) => {
      if (db) {
        db.close()
        db = null
      }
      db = new sqlite.oo1.DB(':memory:')
      deserializeIntoSchema(sqlite, db, 'main', bytes)
      validateCoreSchema(db)
    }

    try {
      loadCore(fetchResult.bytes)
    } catch (err) {
      if (!fetchResult.fromCache) throw err
      const cacheKey = buildCanonicalCacheKey(coreUrl)
      const cache = await openDbCache()
      if (cache) await cache.delete(cacheKey).catch(() => {})
      const networkResult = await fetchShardBytesFromNetwork(coreUrl)
      loadCore(networkResult.bytes)
      if (cache) {
        void writeDbToCache(
          cache,
          cacheKey,
          networkResult.bytes,
          networkResult.etag,
          networkResult.lastModified,
          networkResult.encoding
        )
      }
    }

    emitShardProgress('core', 'ready')
  })()

  try {
    await initPromise
  } catch (err) {
    initPromise = null
    throw err
  }

  return { ready: true }
}

async function handleSpeciesIds(params: SpeciesIdsQueryParams): Promise<SpeciesIdsResponse> {
  if (!db) throw new Error('Database not initialized')

  const q = typeof params.q === 'string' ? params.q.trim() : ''
  const sort = parseSort(params.sort)
  const dir = parseDir(params.dir, sort)
  const excludeOutliers = parseExcludeOutliers(params.excludeOutliers)
  const cladeTaxid = parseCladeTaxid(params.clade)
  const sortExpr = SORT_EXPRESSIONS[sort]
  const dirSql = dir === 'desc' ? 'DESC' : 'ASC'

  const mask = resolveDomainMask(params.domain, cladeTaxid)
  if (mask === 0) {
    return {
      ids: [],
      total: 0,
      maxGenomeSize: null,
      generatedAt: new Date().toISOString(),
    }
  }

  await ensureShards(mask)

  const base = buildSpeciesWhere(q, params.domain, {
    cladeTaxid,
    shardedSchema: true,
    notNullColumns: parseNotNullColumns(params.notNull),
    histogramFilters: {
      sizeRanges: parseNumericRanges(params.sizeRanges),
      codingShareRanges: parseNumericRanges(params.codingShareRanges),
      geneDensityRanges: parseNumericRanges(params.geneDensityRanges),
      bpPerGeneRanges: parseNumericRanges(params.bpPerGeneRanges),
      genePctRanges: parseNumericRanges(params.genePctRanges),
      gcRanges: parseNumericRanges(params.gcRanges),
      biomassRanges: parseNumericRanges(params.biomassRanges),
      bodyLengthRanges: parseNumericRanges(params.bodyLengthRanges),
      lifespanRanges: parseNumericRanges(params.lifespanRanges),
    },
  })

  const { whereSql, params: whereParams } = excludeOutliers
    ? applyOutlierCutoff(db, base.whereSql, base.params)
    : base

  const rows = execAll<{ species_taxid: number }>(
    db,
    `SELECT species_taxid
     FROM species ${whereSql}
     ORDER BY (${sortExpr}) IS NULL ASC, ${sortExpr} ${dirSql}, scientific_name ASC, species_taxid ASC`,
    whereParams
  )

  const maxRow = execOne<{ maxGenomeSize: number | null }>(
    db,
    `SELECT MAX(genome_size_bp) AS maxGenomeSize FROM species ${whereSql}`,
    whereParams
  )

  const ids = rows.map(r => r.species_taxid)
  return {
    ids,
    total: ids.length,
    maxGenomeSize: maxRow?.maxGenomeSize ?? null,
    generatedAt: new Date().toISOString(),
  }
}

async function handleSpeciesBatch(ids: number[]): Promise<SpeciesBatchResponse> {
  if (!db) throw new Error('Database not initialized')
  if (ids.length > MAX_BATCH_IDS) {
    throw new Error(`Maximum ${MAX_BATCH_IDS} IDs per batch request`)
  }
  if (ids.length === 0) {
    return { species: [] }
  }

  const requestedIds: number[] = []
  for (const raw of ids) {
    const id = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10)
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('All ids must be positive integers')
    }
    requestedIds.push(id)
  }

  const uniqueIds = Array.from(new Set(requestedIds))
  const placeholders = uniqueIds.map(() => '?').join(', ')

  let rows: SpeciesRow[] = []
  if (attachedShards.size > 0) {
    rows = execAll<SpeciesRow>(
      db,
      `SELECT ${SPECIES_SELECT_COLUMNS}
       FROM species
       WHERE species_taxid IN (${placeholders})`,
      uniqueIds
    )
  }

  if (rows.length < uniqueIds.length && attachedShards.size < DOMAIN_SHARD_IDS.length) {
    await ensureShards(ALL_DOMAINS_MASK)
    rows = execAll<SpeciesRow>(
      db,
      `SELECT ${SPECIES_SELECT_COLUMNS}
       FROM species
       WHERE species_taxid IN (${placeholders})`,
      uniqueIds
    )
  }

  const byId = new Map<number, SpeciesRow>()
  for (const row of rows) {
    byId.set(row.species_taxid, row)
  }

  const species: SpeciesRow[] = []
  for (const id of requestedIds) {
    const row = byId.get(id)
    if (row) species.push(row)
  }

  return { species }
}

async function handleSpeciesSearch(params: SpeciesSearchQueryParams): Promise<SpeciesResponse> {
  if (!db) throw new Error('Database not initialized')

  const q = typeof params.q === 'string' ? params.q.trim() : ''
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? 50), 1), 200)
  const sort = 'name' as const
  const sortExpr = SORT_EXPRESSIONS[sort]

  await ensureShards(ALL_DOMAINS_MASK)

  const { whereSql, params: whereParams } = buildSpeciesWhere(q, undefined, {
    shardedSchema: true,
  })

  const countRow = execOne<{ total: number; maxGenomeSize: number | null }>(
    db,
    `SELECT COUNT(*) AS total, MAX(genome_size_bp) AS maxGenomeSize FROM species ${whereSql}`,
    whereParams
  )

  const items = execAll<SpeciesRow>(
    db,
    `SELECT ${SPECIES_SELECT_COLUMNS}
     FROM species ${whereSql}
     ORDER BY (${sortExpr}) IS NULL ASC, ${sortExpr} ASC, scientific_name ASC
     LIMIT ? OFFSET 0`,
    [...whereParams, limit]
  )

  return {
    items,
    total: countRow?.total ?? 0,
    maxGenomeSize: countRow?.maxGenomeSize ?? null,
    limit,
    offset: 0,
  }
}

interface RawCompareRow {
  species_taxid: number
  scientific_name: string
  domain: Domain
  best_accession: string
  genome_size_bp: number | null
  total_gene_count: number | null
  protein_coding_gene_count: number | null
  gc_percent: number | null
  ncbi_url: string
  wikipedia_id: string | null
  wikipedia_source: string | null
}

async function handleSpeciesCompare(rawTaxids: number[]): Promise<SpeciesCompareResponse> {
  if (!db) throw new Error('Database not initialized')

  const filtered = rawTaxids.filter(n => Number.isInteger(n) && n > 0)
  const taxids = filtered.length
    ? Array.from(new Set(filtered)).slice(0, 25)
    : DEFAULT_COMPARE_TAXIDS

  const placeholders = taxids.map(() => '?').join(', ')
  const sql = `SELECT
    species_taxid,
    scientific_name,
    ${DOMAIN_SQL} AS domain,
    best_accession,
    genome_size_bp,
    total_gene_count,
    protein_coding_gene_count,
    gc_percent,
    ${NCBI_URL_SQL} AS ncbi_url,
    wikipedia_id,
    wikipedia_source
  FROM species
  WHERE species_taxid IN (${placeholders})`

  let rows: RawCompareRow[] = []
  if (attachedShards.size > 0) {
    rows = execAll<RawCompareRow>(db, sql, taxids)
  }

  if (rows.length < taxids.length && attachedShards.size < DOMAIN_SHARD_IDS.length) {
    await ensureShards(ALL_DOMAINS_MASK)
    rows = execAll<RawCompareRow>(db, sql, taxids)
  }

  const byId = new Map<number, RawCompareRow>()
  for (const r of rows) byId.set(r.species_taxid, r)

  const items: SpeciesCompareRow[] = []
  for (const id of taxids) {
    const r = byId.get(id)
    if (!r || !r.genome_size_bp || r.genome_size_bp <= 0) continue
    const hasGenes = r.total_gene_count != null && r.total_gene_count > 0
    const bpPerGene = hasGenes ? r.genome_size_bp / r.total_gene_count! : null
    const genesPerMb = hasGenes ? r.total_gene_count! / (r.genome_size_bp / 1e6) : null
    const estGenomeGenePct = hasGenes
      ? Math.min(100, Math.max(0, ((r.total_gene_count! * 1000) / r.genome_size_bp) * 100))
      : null
    const codingGeneSharePct =
      hasGenes && r.protein_coding_gene_count != null
        ? Math.min(100, Math.max(0, (r.protein_coding_gene_count * 100) / r.total_gene_count!))
        : null

    items.push({
      species_taxid: r.species_taxid,
      scientific_name: r.scientific_name,
      domain: r.domain,
      best_accession: r.best_accession,
      genome_size_bp: r.genome_size_bp,
      total_gene_count: r.total_gene_count,
      protein_coding_gene_count: r.protein_coding_gene_count,
      gc_percent: r.gc_percent,
      bp_per_gene: bpPerGene,
      genes_per_mb: genesPerMb,
      est_genome_gene_pct: estGenomeGenePct,
      coding_gene_share_pct: codingGeneSharePct,
      ncbi_url: r.ncbi_url,
      wikipedia_id: r.wikipedia_id,
      wikipedia_source: r.wikipedia_source,
    })
  }

  return { items }
}

async function handleHistograms(params: HistogramsQueryParams): Promise<HistogramsResponse> {
  if (!db) throw new Error('Database not initialized')

  const domain = parseDomainParam(params.domain)
  const q = typeof params.q === 'string' ? params.q.trim() : ''
  const cladeTaxid = parseCladeTaxid(params.clade)
  const excludeOutliers = parseExcludeOutliers(params.excludeOutliers)

  const filters: HistogramFilterParams = {
    sizeRanges: parseNumericRanges(params.sizeRanges),
    codingShareRanges: parseNumericRanges(params.codingShareRanges),
    geneDensityRanges: parseNumericRanges(params.geneDensityRanges),
    bpPerGeneRanges: parseNumericRanges(params.bpPerGeneRanges),
    genePctRanges: parseNumericRanges(params.genePctRanges),
    gcRanges: parseNumericRanges(params.gcRanges),
    biomassRanges: parseNumericRanges(params.biomassRanges),
    bodyLengthRanges: parseNumericRanges(params.bodyLengthRanges),
    lifespanRanges: parseNumericRanges(params.lifespanRanges),
  }

  const mask = resolveDomainMask(domain === 'all' ? undefined : domain, cladeTaxid)
  if (mask === 0) {
    return computeHistogramsFromRows([], domain, filters)
  }

  await ensureShards(mask)

  const base = buildSpeciesWhere(q, domain === 'all' ? undefined : domain, {
    cladeTaxid,
    shardedSchema: true,
    notNullColumns: parseNotNullColumns(params.notNull),
  })
  const { whereSql, params: whereParams } = excludeOutliers
    ? applyOutlierCutoff(db, base.whereSql, base.params)
    : base

  const rows = execAll<SpeciesMetricRow>(
    db,
    `SELECT genome_size_bp, gc_percent, total_gene_count, protein_coding_gene_count, biomass_gtc, body_length_m, lifespan_years
     FROM species ${whereSql}`,
    whereParams
  )

  return computeHistogramsFromRows(rows, domain, filters)
}

// ---------------------------------------------------------------------------
// Taxonomy & Phylogeny Queries
// ---------------------------------------------------------------------------

const CORE_NODE_SQL = `SELECT t.taxid, t.parent_taxid, t.rank, t.name, t.species_count, t.total_species_count,
  t.child_count, t.age_mya, t.branch_length_mya, t.biomass_gtc, t.wikipedia_id
  FROM taxa_nodes t`

const CORE_SIMPLIFIED_CHILDREN_SQL = `
WITH RECURSIVE walk(taxid, parent_taxid, rank, name, species_count, total_species_count, child_count, age_mya, branch_length_mya, biomass_gtc, wikipedia_id, is_major) AS (
  SELECT t.taxid, t.parent_taxid, t.rank, t.name, t.species_count, t.total_species_count,
         t.child_count, t.age_mya, t.branch_length_mya, t.biomass_gtc, t.wikipedia_id,
         t.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species')
  FROM taxa_nodes t
  WHERE t.parent_taxid = ? AND t.taxid != ?
  UNION ALL
  SELECT c.taxid, c.parent_taxid, c.rank, c.name, c.species_count, c.total_species_count,
         c.child_count, c.age_mya, c.branch_length_mya, c.biomass_gtc, c.wikipedia_id,
         c.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species')
  FROM taxa_nodes c
  JOIN walk w ON c.parent_taxid = w.taxid
  WHERE w.is_major = 0 AND c.taxid != c.parent_taxid
)
SELECT w.taxid, w.parent_taxid, w.rank, w.name, w.species_count, w.total_species_count,
  w.child_count, w.age_mya, w.branch_length_mya, w.biomass_gtc, w.wikipedia_id
FROM walk w
WHERE w.is_major = 1
ORDER BY w.species_count DESC, w.total_species_count DESC, w.name`

const CORE_SIMPLIFIED_NON_MAJOR_WITH_SPECIES_SQL = `
WITH RECURSIVE walk(taxid, is_major, child_count) AS (
  SELECT t.taxid,
         t.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species'),
         t.child_count
  FROM taxa_nodes t
  WHERE t.parent_taxid = ? AND t.taxid != ?
  UNION ALL
  SELECT c.taxid,
         c.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species'),
         c.child_count
  FROM taxa_nodes c
  JOIN walk w ON c.parent_taxid = w.taxid
  WHERE w.is_major = 0 AND c.taxid != c.parent_taxid
)
SELECT w.taxid
FROM walk w
WHERE w.is_major = 0
  AND w.child_count > (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = w.taxid AND c.taxid != w.taxid)`

const PHYLO_NODE_SQL = `SELECT p.taxid, p.parent_id AS parent_taxid, p.rank, p.name, p.species_count, p.total_species_count,
  p.child_count, p.age_mya, p.branch_length_mya, p.biomass_gtc,
  (SELECT t.wikipedia_id FROM taxa_nodes t WHERE t.taxid = p.taxid) AS wikipedia_id
  FROM phylo_nodes p`

const SIMPLIFIED_PHYLO_CHILDREN_SQL = `
WITH RECURSIVE walk(taxid, parent_taxid, rank, name, species_count, total_species_count, child_count, age_mya, branch_length_mya, biomass_gtc, wikipedia_id, is_major) AS (
  SELECT p.taxid, p.parent_id, p.rank, p.name, p.species_count, p.total_species_count,
         p.child_count, p.age_mya, p.branch_length_mya, p.biomass_gtc,
         (SELECT t.wikipedia_id FROM taxa_nodes t WHERE t.taxid = p.taxid),
         p.taxid > 0 AND p.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species')
  FROM phylo_nodes p
  WHERE p.parent_id = ? AND p.taxid != ?
  UNION ALL
  SELECT c.taxid, c.parent_id, c.rank, c.name, c.species_count, c.total_species_count,
         c.child_count, c.age_mya, c.branch_length_mya, c.biomass_gtc,
         (SELECT t.wikipedia_id FROM taxa_nodes t WHERE t.taxid = c.taxid),
         c.taxid > 0 AND c.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species')
  FROM phylo_nodes c
  JOIN walk w ON c.parent_id = w.taxid
  WHERE w.is_major = 0 AND c.taxid != c.parent_id
)
SELECT w.taxid, w.parent_taxid, w.rank, w.name, w.species_count, w.total_species_count,
  w.child_count, w.age_mya, w.branch_length_mya, w.biomass_gtc, w.wikipedia_id
FROM walk w
WHERE w.is_major = 1
ORDER BY w.species_count DESC, w.total_species_count DESC, w.name`

async function fetchLeafSpeciesChildren(
  parentTaxids: number[],
  domainMask: number,
  excludeTaxids: Set<number>
): Promise<TaxonNode[]> {
  if (!db || parentTaxids.length === 0 || domainMask === 0) return []
  await ensureShards(domainMask)

  const placeholders = parentTaxids.map(() => '?').join(', ')
  const rows = execAll<TaxonNode>(
    db,
    `SELECT
       species_taxid AS taxid,
       parent_taxid,
       'species' AS rank,
       scientific_name AS name,
       1 AS species_count,
       1 AS total_species_count,
       0 AS child_count,
       age_mya,
       branch_length_mya,
       biomass_gtc,
       wikipedia_id
     FROM species
     WHERE parent_taxid IN (${placeholders})`,
    parentTaxids
  )

  return rows.filter(r => !excludeTaxids.has(r.taxid))
}

async function getTaxonomyChildren(
  parentTaxid: number,
  simplified: boolean,
  limit?: number
): Promise<TaxonNode[]> {
  if (!db) return []

  const coreChildren = simplified
    ? execAll<TaxonNode>(db, CORE_SIMPLIFIED_CHILDREN_SQL, [parentTaxid, parentTaxid])
    : execAll<TaxonNode>(
        db,
        `${CORE_NODE_SQL} WHERE t.parent_taxid = ? AND t.taxid != ? ORDER BY t.species_count DESC, t.name`,
        [parentTaxid, parentTaxid]
      )

  const parentMeta = execOne<{ child_count: number; domain_mask: number }>(
    db,
    'SELECT child_count, domain_mask FROM taxa_nodes WHERE taxid = ?',
    [parentTaxid]
  )

  if (!parentMeta) return limit ? coreChildren.slice(0, limit) : coreChildren

  const directCoreCountRow = execOne<{ cnt: number }>(
    db,
    'SELECT COUNT(*) AS cnt FROM taxa_nodes WHERE parent_taxid = ? AND taxid != ?',
    [parentTaxid, parentTaxid]
  )
  const parentHasDirectSpecies = (directCoreCountRow?.cnt ?? 0) < parentMeta.child_count

  const leafParentIds: number[] = []
  if (parentHasDirectSpecies) {
    leafParentIds.push(parentTaxid)
  }
  if (simplified) {
    const nonMajorParents = execAll<{ taxid: number }>(
      db,
      CORE_SIMPLIFIED_NON_MAJOR_WITH_SPECIES_SQL,
      [parentTaxid, parentTaxid]
    )
    for (const p of nonMajorParents) {
      leafParentIds.push(p.taxid)
    }
  }

  let children = coreChildren
  if (leafParentIds.length > 0 && parentMeta.domain_mask > 0) {
    const seen = new Set(coreChildren.map(c => c.taxid))
    const leafChildren = await fetchLeafSpeciesChildren(leafParentIds, parentMeta.domain_mask, seen)
    if (leafChildren.length > 0) {
      children = [...coreChildren, ...leafChildren].sort(
        (a, b) =>
          b.species_count - a.species_count ||
          b.total_species_count - a.total_species_count ||
          (a.name ?? '').localeCompare(b.name ?? '')
      )
    }
  }

  return limit ? children.slice(0, limit) : children
}

async function handleTaxa(params: TaxaQueryParams): Promise<TaxaResponse> {
  if (!db) throw new Error('Database not initialized')

  const parentTaxid = params.parent_taxid ?? 1
  const simplified = Boolean(params.simplified)
  const isPhylo = params.mode === 'phylo'

  if (!Number.isSafeInteger(parentTaxid) || parentTaxid === 0 || (!isPhylo && parentTaxid < 1)) {
    throw new Error(
      isPhylo
        ? 'parent_taxid must be a non-zero integer'
        : 'parent_taxid must be a positive integer'
    )
  }

  if (isPhylo) {
    const parent =
      execOne<TaxonNode>(db, `${PHYLO_NODE_SQL} WHERE p.taxid = ?`, [parentTaxid]) ??
      (parentTaxid > 0
        ? execOne<TaxonNode>(db, `${CORE_NODE_SQL} WHERE t.taxid = ?`, [parentTaxid])
        : undefined) ??
      null

    const phyloChildren = simplified
      ? execAll<TaxonNode>(db, SIMPLIFIED_PHYLO_CHILDREN_SQL, [parentTaxid, parentTaxid])
      : execAll<TaxonNode>(
          db,
          `${PHYLO_NODE_SQL} WHERE p.parent_id = ? AND p.taxid != ? ORDER BY p.species_count DESC, p.name`,
          [parentTaxid, parentTaxid]
        )

    if (parentTaxid < 0) {
      return { parent, children: phyloChildren }
    }

    const fallbackChildren = await getTaxonomyChildren(parentTaxid, simplified)
    if (phyloChildren.length === 0) {
      return { parent, children: fallbackChildren }
    }

    const phyloTaxids = new Set(
      execAll<{ taxid: number }>(db, 'SELECT taxid FROM phylo_nodes').map(r => r.taxid)
    )
    const merged = [...phyloChildren]
    const seen = new Set(phyloChildren.map(c => c.taxid))
    for (const c of fallbackChildren) {
      if (seen.has(c.taxid) || phyloTaxids.has(c.taxid)) continue
      seen.add(c.taxid)
      merged.push(c)
    }
    merged.sort(
      (a, b) => b.species_count - a.species_count || (a.name ?? '').localeCompare(b.name ?? '')
    )
    return { parent, children: merged }
  }

  const parent = execOne<TaxonNode>(db, `${CORE_NODE_SQL} WHERE t.taxid = ?`, [parentTaxid]) ?? null
  const children = await getTaxonomyChildren(parentTaxid, simplified)

  return { parent, children }
}

async function handleTaxaDetail(params: TaxaDetailQueryParams): Promise<TaxonDetailResponse> {
  if (!db) throw new Error('Database not initialized')

  const taxid = params.taxid
  const isPhylo = params.mode === 'phylo' || taxid < 0
  if (!Number.isSafeInteger(taxid) || taxid === 0 || (!isPhylo && taxid < 1)) {
    throw new Error(
      isPhylo ? 'taxid must be a non-zero integer' : 'taxid must be a positive integer'
    )
  }

  type DetailNodeRow = TaxonNode & { wikipedia_id: string | null; domain_mask?: number }

  const phyloNode = isPhylo
    ? execOne<DetailNodeRow>(
        db,
        `SELECT p.taxid, p.parent_id AS parent_taxid, p.rank, p.name, p.species_count, p.total_species_count,
           NULL AS wikipedia_id, p.age_mya, p.branch_length_mya, p.child_count, p.domain_mask
         FROM phylo_nodes p WHERE p.taxid = ?`,
        [taxid]
      )
    : undefined

  let taxaNode =
    taxid > 0
      ? execOne<DetailNodeRow>(
          db,
          `SELECT t.taxid, t.parent_taxid, t.rank, t.name, t.species_count, t.total_species_count,
             t.wikipedia_id, t.age_mya, t.branch_length_mya, t.child_count, t.domain_mask
           FROM taxa_nodes t WHERE t.taxid = ?`,
          [taxid]
        )
      : undefined

  let leafSpeciesDomainMask: number | null = null

  // If not found in core.db and taxid > 0, it may be a leaf species in a domain shard
  if (!phyloNode && !taxaNode && taxid > 0) {
    const lookupSql = `SELECT species_taxid, parent_taxid, scientific_name, ncbi_group, wikipedia_id, age_mya, branch_length_mya
      FROM species WHERE species_taxid = ?`
    interface LeafRow {
      species_taxid: number
      parent_taxid: number | null
      scientific_name: string
      ncbi_group: string
      wikipedia_id: string | null
      age_mya: number | null
      branch_length_mya: number | null
    }
    let leafRow = attachedShards.size > 0 ? execOne<LeafRow>(db, lookupSql, [taxid]) : undefined
    if (!leafRow && attachedShards.size < DOMAIN_SHARD_IDS.length) {
      await ensureShards(ALL_DOMAINS_MASK)
      leafRow = execOne<LeafRow>(db, lookupSql, [taxid])
    }
    if (leafRow) {
      const dom =
        leafRow.ncbi_group === 'bacteria'
          ? 'bacteria'
          : leafRow.ncbi_group === 'archaea'
            ? 'archaea'
            : leafRow.ncbi_group === 'viral'
              ? 'viruses'
              : 'eukaryota'
      leafSpeciesDomainMask = DOMAIN_MASK_BITS[dom]
      taxaNode = {
        taxid: leafRow.species_taxid,
        parent_taxid: leafRow.parent_taxid ?? 1,
        rank: 'species',
        name: leafRow.scientific_name,
        species_count: 1,
        total_species_count: 1,
        wikipedia_id: leafRow.wikipedia_id,
        age_mya: leafRow.age_mya,
        branch_length_mya: leafRow.branch_length_mya,
        child_count: 0,
        domain_mask: leafSpeciesDomainMask,
      }
    }
  }

  const rawNode = phyloNode
    ? { ...phyloNode, wikipedia_id: taxaNode?.wikipedia_id ?? null }
    : taxaNode

  if (!rawNode) {
    throw new Error('Taxon not found')
  }

  const domainMask =
    rawNode.domain_mask ?? leafSpeciesDomainMask ?? (taxid === 1 ? ALL_DOMAINS_MASK : 0)
  const node: TaxonNode & { wikipedia_id: string | null } = {
    taxid: rawNode.taxid,
    parent_taxid: rawNode.parent_taxid,
    rank: rawNode.rank,
    name: rawNode.name,
    species_count: rawNode.species_count,
    total_species_count: rawNode.total_species_count,
    child_count: rawNode.child_count,
    age_mya: rawNode.age_mya,
    branch_length_mya: rawNode.branch_length_mya,
    wikipedia_id: rawNode.wikipedia_id,
  }

  // Walk up parent_taxid to build ancestry breadcrumb (root -> parent)
  const ancestors: { taxid: number; name: string; rank: string }[] = []
  let curParent = node.parent_taxid
  const visited = new Set<number>([node.taxid])

  const getPhyloParent = (id: number) =>
    execOne<{ taxid: number; parent_taxid: number; name: string; rank: string }>(
      db!,
      'SELECT taxid, parent_id AS parent_taxid, name, rank FROM phylo_nodes WHERE taxid = ?',
      [id]
    )
  const getTaxaParent = (id: number) =>
    execOne<{ taxid: number; parent_taxid: number; name: string; rank: string }>(
      db!,
      'SELECT taxid, parent_taxid, name, rank FROM taxa_nodes WHERE taxid = ?',
      [id]
    )

  if (isPhylo) {
    let inPhylo = Boolean(phyloNode)
    while (curParent && !visited.has(curParent)) {
      visited.add(curParent)
      if (!inPhylo) {
        const phyloHit = getPhyloParent(curParent)
        if (phyloHit) {
          inPhylo = true
          ancestors.unshift({ taxid: phyloHit.taxid, name: phyloHit.name, rank: phyloHit.rank })
          if (phyloHit.parent_taxid === phyloHit.taxid) break
          curParent = phyloHit.parent_taxid
          continue
        }
      }
      const p = inPhylo ? getPhyloParent(curParent) : getTaxaParent(curParent)
      if (!p) break
      ancestors.unshift({ taxid: p.taxid, name: p.name, rank: p.rank })
      if (p.parent_taxid === p.taxid) break
      curParent = p.parent_taxid
    }
  } else {
    while (curParent && !visited.has(curParent)) {
      visited.add(curParent)
      const p = getTaxaParent(curParent)
      if (!p) break
      ancestors.unshift({ taxid: p.taxid, name: p.name, rank: p.rank })
      if (p.parent_taxid === p.taxid) break
      curParent = p.parent_taxid
    }
  }

  const phyloChildren = isPhylo
    ? execAll<TaxonNode>(
        db,
        `${PHYLO_NODE_SQL}
         WHERE p.parent_id = ? AND p.taxid != ?
         ORDER BY p.species_count DESC, p.name
         LIMIT 12`,
        [taxid, taxid]
      )
    : []

  const children =
    phyloChildren.length > 0 || taxid < 0
      ? phyloChildren
      : await getTaxonomyChildren(taxid, false, 12)

  if (node.species_count === 0 || domainMask === 0) {
    return {
      node,
      ancestors,
      children,
      stats: {
        sequencedSpecies: 0,
        minGenomeSizeBp: null,
        maxGenomeSizeBp: null,
        medianGenomeSizeBp: null,
        medianGcPercent: null,
        medianGeneCount: null,
        assemblyLevels: [],
        sizedSpecies: 0,
        minBodyLengthM: null,
        maxBodyLengthM: null,
        medianBodyLengthM: null,
        minBodyVolumeM3: null,
        maxBodyVolumeM3: null,
        medianBodyVolumeM3: null,
        lifespanSpecies: 0,
        minLifespanYears: null,
        maxLifespanYears: null,
        medianLifespanYears: null,
      },
    }
  }

  await ensureShards(domainMask)

  let rows: {
    genome_size_bp: number | null
    gc_percent: number | null
    total_gene_count: number | null
    assembly_level: string | null
    body_length_m: number | null
    body_volume_m3: number | null
    lifespan_years: number | null
  }[]

  if (taxid === 1) {
    rows = execAll(
      db,
      'SELECT genome_size_bp, gc_percent, total_gene_count, assembly_level, body_length_m, body_volume_m3, lifespan_years FROM species'
    )
  } else if (leafSpeciesDomainMask !== null) {
    rows = execAll(
      db,
      'SELECT genome_size_bp, gc_percent, total_gene_count, assembly_level, body_length_m, body_volume_m3, lifespan_years FROM species WHERE species_taxid = ?',
      [taxid]
    )
  } else if (taxid < 0) {
    rows = execAll(
      db,
      `WITH RECURSIVE phylo_desc(tid) AS (
         SELECT ?
         UNION ALL
         SELECT p.taxid FROM phylo_nodes p JOIN phylo_desc d ON p.parent_id = d.tid WHERE p.taxid != d.tid
       ),
       clade(tid) AS (
         SELECT tid FROM phylo_desc WHERE tid > 0
         UNION ALL
         SELECT t.taxid FROM taxa_nodes t JOIN clade c ON t.parent_taxid = c.tid WHERE t.taxid != c.tid
       )
       SELECT genome_size_bp, gc_percent, total_gene_count, assembly_level, body_length_m, body_volume_m3, lifespan_years
       FROM species
       WHERE species_taxid IN (SELECT tid FROM clade)
          OR parent_taxid IN (SELECT tid FROM clade)`,
      [taxid]
    )
  } else {
    rows = execAll(
      db,
      `WITH RECURSIVE clade(tid) AS (
         SELECT ?
         UNION ALL
         SELECT t.taxid FROM taxa_nodes t JOIN clade c ON t.parent_taxid = c.tid WHERE t.taxid != c.tid
       )
       SELECT genome_size_bp, gc_percent, total_gene_count, assembly_level, body_length_m, body_volume_m3, lifespan_years
       FROM species
       WHERE species_taxid = ? OR parent_taxid IN (SELECT tid FROM clade)`,
      [taxid, taxid]
    )
  }

  function medianOf(nums: number[]): number | null {
    if (!nums.length) return null
    nums.sort((a, b) => a - b)
    const mid = Math.floor(nums.length / 2)
    return nums.length % 2 === 1 ? nums[mid]! : (nums[mid - 1]! + nums[mid]!) / 2
  }

  const sizes: number[] = []
  const gcs: number[] = []
  const genes: number[] = []
  const bodyLengths: number[] = []
  const bodyVolumes: number[] = []
  const lifespans: number[] = []
  let sizedSpecies = 0
  let lifespanSpecies = 0
  const levelMap = new Map<string, number>()

  for (const r of rows) {
    if (r.genome_size_bp != null && r.genome_size_bp > 0) sizes.push(r.genome_size_bp)
    if (r.gc_percent != null) gcs.push(r.gc_percent)
    if (r.total_gene_count != null && r.total_gene_count > 0) genes.push(r.total_gene_count)
    const hasLen = r.body_length_m != null && r.body_length_m > 0
    const hasVol = r.body_volume_m3 != null && r.body_volume_m3 > 0
    if (hasLen) bodyLengths.push(r.body_length_m!)
    if (hasVol) bodyVolumes.push(r.body_volume_m3!)
    if (hasLen || hasVol) sizedSpecies++
    if (r.lifespan_years != null && r.lifespan_years > 0) {
      lifespans.push(r.lifespan_years)
      lifespanSpecies++
    }
    const lvl = r.assembly_level ?? 'Unknown'
    levelMap.set(lvl, (levelMap.get(lvl) ?? 0) + 1)
  }

  let minGenomeSizeBp: number | null = null
  let maxGenomeSizeBp: number | null = null
  for (const s of sizes) {
    if (minGenomeSizeBp === null || s < minGenomeSizeBp) minGenomeSizeBp = s
    if (maxGenomeSizeBp === null || s > maxGenomeSizeBp) maxGenomeSizeBp = s
  }

  let minBodyLengthM: number | null = null
  let maxBodyLengthM: number | null = null
  for (const l of bodyLengths) {
    if (minBodyLengthM === null || l < minBodyLengthM) minBodyLengthM = l
    if (maxBodyLengthM === null || l > maxBodyLengthM) maxBodyLengthM = l
  }

  let minBodyVolumeM3: number | null = null
  let maxBodyVolumeM3: number | null = null
  for (const v of bodyVolumes) {
    if (minBodyVolumeM3 === null || v < minBodyVolumeM3) minBodyVolumeM3 = v
    if (maxBodyVolumeM3 === null || v > maxBodyVolumeM3) maxBodyVolumeM3 = v
  }

  let minLifespanYears: number | null = null
  let maxLifespanYears: number | null = null
  for (const y of lifespans) {
    if (minLifespanYears === null || y < minLifespanYears) minLifespanYears = y
    if (maxLifespanYears === null || y > maxLifespanYears) maxLifespanYears = y
  }

  const medSize = medianOf(sizes)
  const medGc = medianOf(gcs)
  const medGenes = medianOf(genes)
  const medBodyLengthM = medianOf(bodyLengths)
  const medBodyVolumeM3 = medianOf(bodyVolumes)
  const medLifespanYears = medianOf(lifespans)

  const assemblyLevels: AssemblyLevelCount[] = Array.from(levelMap.entries())
    .map(([level, count]) => ({ level, count }))
    .sort((a, b) => b.count - a.count)

  return {
    node,
    ancestors,
    children,
    stats: {
      sequencedSpecies: rows.length,
      minGenomeSizeBp,
      maxGenomeSizeBp,
      medianGenomeSizeBp: medSize != null ? Math.round(medSize) : null,
      medianGcPercent: medGc != null ? Math.round(medGc * 10) / 10 : null,
      medianGeneCount: medGenes != null ? Math.round(medGenes) : null,
      assemblyLevels,
      sizedSpecies,
      minBodyLengthM,
      maxBodyLengthM,
      medianBodyLengthM: medBodyLengthM,
      minBodyVolumeM3,
      maxBodyVolumeM3,
      medianBodyVolumeM3: medBodyVolumeM3,
      lifespanSpecies,
      minLifespanYears,
      maxLifespanYears,
      medianLifespanYears: medLifespanYears,
    },
  }
}

async function handleTaxaSearchPaths(
  params: TaxaSearchPathsQueryParams
): Promise<{ expandTaxids: number[]; matchTaxids: number[] }> {
  if (!db) throw new Error('Database not initialized')

  const q = typeof params.q === 'string' ? params.q.trim() : ''
  const simplified = Boolean(params.simplified)
  const isPhylo = params.mode === 'phylo'

  if (!q) {
    if (isPhylo) {
      return { expandTaxids: [1, 2157, -100001], matchTaxids: [] }
    }
    return { expandTaxids: simplified ? [1] : [1, 131567], matchTaxids: [] }
  }

  await ensureShards(ALL_DOMAINS_MASK)

  const escaped = q.replace(/[\\\\%_]/g, match => `\\${match}`)
  const pattern = `%${escaped}%`
  const accPattern = `${escaped}%`

  const getSpeciesParent = (speciesTaxid: number) =>
    execOne<{ parent_taxid: number | null }>(
      db!,
      'SELECT parent_taxid FROM species WHERE species_taxid = ?',
      [speciesTaxid]
    )?.parent_taxid ?? null

  if (isPhylo) {
    const matches = execAll<{ taxid: number }>(
      db,
      `SELECT taxid, MAX(species_count) AS sc, MIN(length(name)) AS nl
       FROM (
         SELECT p.taxid, p.species_count, p.name
         FROM phylo_nodes p
         WHERE p.name LIKE ? ESCAPE '\\'
         UNION ALL
         SELECT t.taxid, t.species_count, t.name
         FROM taxa_nodes t
         WHERE t.name LIKE ? ESCAPE '\\'
         UNION ALL
         SELECT s.species_taxid AS taxid, 1 AS species_count, s.scientific_name AS name
         FROM species s
         WHERE s.scientific_name LIKE ? ESCAPE '\\' OR s.best_accession LIKE ? ESCAPE '\\'
       )
       GROUP BY taxid
       ORDER BY sc DESC, nl ASC
       LIMIT 12`,
      [pattern, pattern, pattern, accPattern]
    )

    const expandSet = new Set<number>([1])
    const matchTaxids: number[] = []

    const getPhyloParent = (id: number) =>
      execOne<{ parent_id: number; rank: string }>(
        db!,
        'SELECT parent_id, rank FROM phylo_nodes WHERE taxid = ?',
        [id]
      )
    const getTaxaParent = (id: number) =>
      execOne<{ parent_taxid: number; rank: string }>(
        db!,
        'SELECT parent_taxid, rank FROM taxa_nodes WHERE taxid = ?',
        [id]
      )

    for (const m of matches) {
      matchTaxids.push(m.taxid)
      let cur = m.taxid
      const visited = new Set<number>()
      let inPhylo = Boolean(getPhyloParent(cur))

      // If leaf species not in taxa_nodes or phylo_nodes, step to its parent_taxid first
      if (!inPhylo && cur > 0 && !getTaxaParent(cur)) {
        const spParent = getSpeciesParent(cur)
        if (!spParent) continue
        cur = spParent
        if (getPhyloParent(cur)) {
          inPhylo = true
          expandSet.add(cur)
        }
      }

      while (!inPhylo && cur > 0 && !visited.has(cur)) {
        visited.add(cur)
        const row = getTaxaParent(cur)
        if (!row) break
        if (cur !== m.taxid && (!simplified || MAJOR_RANKS.has(row.rank))) {
          expandSet.add(cur)
        }
        if (row.parent_taxid === cur || cur === 1) break
        cur = row.parent_taxid
        if (getPhyloParent(cur)) {
          inPhylo = true
          if (cur !== m.taxid) expandSet.add(cur)
        }
      }

      visited.clear()
      while (cur && !visited.has(cur)) {
        visited.add(cur)
        const row = getPhyloParent(cur)
        if (!row) break
        if (cur !== m.taxid) {
          expandSet.add(cur)
        }
        if (row.parent_id === cur || cur === 1) break
        cur = row.parent_id
      }
    }

    return {
      expandTaxids: Array.from(expandSet),
      matchTaxids,
    }
  }

  const matches = execAll<{ taxid: number }>(
    db,
    `SELECT taxid
     FROM (
       SELECT t.taxid, t.species_count, length(t.name) AS nl
       FROM taxa_nodes t
       WHERE t.name LIKE ? ESCAPE '\\'
       UNION ALL
       SELECT s.species_taxid AS taxid, 1 AS species_count, length(s.scientific_name) AS nl
       FROM species s
       WHERE s.scientific_name LIKE ? ESCAPE '\\' OR s.best_accession LIKE ? ESCAPE '\\'
     )
     GROUP BY taxid
     ORDER BY MAX(species_count) DESC, MIN(nl) ASC
     LIMIT 12`,
    [pattern, pattern, accPattern]
  )

  const expandSet = new Set<number>([1])
  const matchTaxids: number[] = []

  const getParent = (id: number) =>
    execOne<{ parent_taxid: number; rank: string }>(
      db!,
      'SELECT parent_taxid, rank FROM taxa_nodes WHERE taxid = ?',
      [id]
    )

  for (const m of matches) {
    matchTaxids.push(m.taxid)
    let cur = m.taxid
    const visited = new Set<number>()

    if (cur > 0 && !getParent(cur)) {
      const spParent = getSpeciesParent(cur)
      if (!spParent) continue
      cur = spParent
    }

    while (cur && !visited.has(cur)) {
      visited.add(cur)
      const row = getParent(cur)
      if (!row) break
      if (cur !== m.taxid && (!simplified || MAJOR_RANKS.has(row.rank))) {
        expandSet.add(cur)
      }
      if (row.parent_taxid === cur || cur === 1) break
      cur = row.parent_taxid
    }
  }

  return {
    expandTaxids: Array.from(expandSet),
    matchTaxids,
  }
}

async function handleSummary(): Promise<SummaryResponse> {
  if (!db) throw new Error('Database not initialized')

  await ensureShards(ALL_DOMAINS_MASK)

  const totalRow = execOne<{ total: number }>(db, 'SELECT COUNT(*) AS total FROM species')
  const domainRows = execAll<{ domain: string; count: number }>(
    db,
    `SELECT ${DOMAIN_SQL} AS domain, COUNT(*) AS count FROM species GROUP BY 1`
  )
  const domains = DOMAINS.map(domain => ({
    domain,
    count: domainRows.find(row => isDomain(row.domain) && row.domain === domain)?.count ?? 0,
  }))

  const assemblyLevels = execAll<AssemblyLevelCount>(
    db,
    `SELECT COALESCE(assembly_level, 'Unknown') AS level, COUNT(*) AS count
     FROM species GROUP BY 1 ORDER BY count DESC`
  )

  const portals = execAll<Portal>(
    db,
    'SELECT id, name, category, url, coverage, description FROM portals ORDER BY id'
  )

  return {
    totalSpecies: totalRow?.total ?? 0,
    domains,
    assemblyLevels,
    portals,
  }
}

async function handleSpeciesFtpPath(taxid: number): Promise<{ ftpPath: string | null }> {
  if (!db) throw new Error('Database not initialized')
  if (!Number.isSafeInteger(taxid) || taxid < 1) {
    throw new Error('taxid must be a positive integer')
  }

  const overrideRow = execOne<{ ftp_path: string }>(
    db,
    'SELECT ftp_path FROM ftp_overrides WHERE species_taxid = ?',
    [taxid]
  )
  if (overrideRow?.ftp_path) {
    return { ftpPath: overrideRow.ftp_path }
  }

  const sql = 'SELECT best_accession, assembly_name FROM species WHERE species_taxid = ?'
  let row =
    attachedShards.size > 0
      ? execOne<{ best_accession: string | null; assembly_name: string | null }>(db, sql, [taxid])
      : undefined

  if (!row && attachedShards.size < DOMAIN_SHARD_IDS.length) {
    await ensureShards(ALL_DOMAINS_MASK)
    row = execOne<{ best_accession: string | null; assembly_name: string | null }>(db, sql, [taxid])
  }

  return {
    ftpPath: row ? deriveFtpPath(row.best_accession, row.assembly_name, null) : null,
  }
}

// ---------------------------------------------------------------------------
// FIFO Message Queue
// ---------------------------------------------------------------------------

const messageQueue: GenomesWorkerRequest[] = []
let isProcessing = false

async function processQueue(): Promise<void> {
  if (isProcessing) return
  isProcessing = true

  while (messageQueue.length > 0) {
    const req = messageQueue.shift()
    if (req) {
      await handleMessage(req)
    }
  }

  isProcessing = false
}

self.onmessage = (e: MessageEvent<GenomesWorkerRequest>) => {
  messageQueue.push(e.data)
  void processQueue()
}

async function handleMessage(req: GenomesWorkerRequest): Promise<void> {
  try {
    let data: unknown
    switch (req.type) {
      case 'init':
        data = await handleInit(req)
        break
      case 'species-ids':
        data = await handleSpeciesIds(req.params)
        break
      case 'species-batch':
        data = await handleSpeciesBatch(req.ids)
        break
      case 'species-search':
        data = await handleSpeciesSearch(req.params)
        break
      case 'species-compare':
        data = await handleSpeciesCompare(req.taxids)
        break
      case 'histograms':
        data = await handleHistograms(req.params)
        break
      case 'taxa':
        data = await handleTaxa(req.params)
        break
      case 'taxa-detail':
        data = await handleTaxaDetail(req.params)
        break
      case 'taxa-search-paths':
        data = await handleTaxaSearchPaths(req.params)
        break
      case 'summary':
        data = await handleSummary()
        break
      case 'species-ftp-path':
        data = await handleSpeciesFtpPath(req.taxid)
        break
    }

    postWorkerResponse({ id: req.id, ok: true, data })
  } catch (err) {
    postWorkerResponse({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}
