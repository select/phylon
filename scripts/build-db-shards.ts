/**
 * Build sharded gzipped SQLite databases and bootstrap.json from data/genomes.db.
 * Outputs:
 *   - public/db/core.db.gz
 *   - public/db/species-{eukaryota,archaea,viruses,bacteria}.db.gz
 *   - public/db/bootstrap.json
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import Database from 'better-sqlite3'
import { DOMAINS, isDomain } from '#shared/types/genomes'
import type {
  AssemblyLevelCount,
  Domain,
  Portal,
  SpeciesCompareResponse,
  SpeciesCompareRow,
  SpeciesIdsResponse,
  SpeciesRow,
  SummaryResponse,
} from '#shared/types/genomes'
import { DOMAIN_MASK_BITS, DOMAIN_SHARD_IDS, DOMAIN_TO_SHARD } from '#shared/types/worker'
import type {
  BootstrapManifest,
  BootstrapPayload,
  DomainShardId,
  ShardId,
  ShardManifestEntry,
} from '#shared/types/worker'
import {
  DOMAIN_GROUPS,
  DOMAIN_SQL,
  SPECIES_SELECT_COLUMNS,
  computeHistogramsFromRows,
  deriveFtpPath,
} from '#shared/utils/speciesSql'
import type { SpeciesMetricRow } from '#shared/utils/speciesSql'

const SOURCE_DB_PATH = join(process.cwd(), 'data/genomes.db')
const OUTPUT_DIR = join(process.cwd(), 'public/db')

const DEFAULT_COMPARE_TAXIDS = [9606, 10090, 7955, 7227, 3702, 6239, 4932, 562, 2190]
const LANDMARK_TAXIDS = [9606, 10090, 7227, 6239, 4932, 3702, 4530, 4577, 252671]

interface SourceSpeciesRow {
  species_taxid: number
  scientific_name: string
  phylum: string | null
  class: string | null
  family: string | null
  genus: string | null
  ncbi_group: string | null
  best_accession: string
  assembly_name: string | null
  assembly_level: string | null
  refseq_category: string | null
  assembly_count: number
  genome_size_bp: number | null
  gc_percent: number | null
  total_gene_count: number | null
  protein_coding_gene_count: number | null
  release_date: string | null
  ncbi_url: string
  ftp_path: string | null
  wikipedia_id: string | null
  wikipedia_source: string | null
  biomass_gtc: number | null
  biomass_low_gtc: number | null
  biomass_high_gtc: number | null
  biomass_wet_mt: number | null
  biomass_kind: string | null
  body_length_m: number | null
  body_width_m: number | null
  body_mass_g: number | null
  body_volume_m3: number | null
  size_basis: string | null
  size_source: string | null
  lifespan_years: number | null
  lifespan_basis: string | null
  lifespan_source: string | null
}

interface SourceTaxaRow {
  taxid: number
  parent_taxid: number | null
  rank: string | null
  name: string | null
  species_count: number
  wikipedia_id: string | null
  total_species_count: number
  age_mya: number | null
  branch_length_mya: number | null
  age_source: string | null
  biomass_gtc: number | null
}

interface SourcePhyloRow {
  id: number
  taxid: number
  parent_id: number | null
  name: string | null
  rank: string | null
  species_count: number | null
  total_species_count: number | null
  age_mya: number | null
  branch_length_mya: number | null
  source: string | null
  biomass_gtc: number | null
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

function shardForNcbiGroup(ncbiGroup: string | null): DomainShardId {
  for (const domain of DOMAINS) {
    const groups = DOMAIN_GROUPS[domain]
    if (ncbiGroup && groups.includes(ncbiGroup)) {
      return DOMAIN_TO_SHARD[domain]
    }
  }
  return 'eukaryota'
}

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function compressAndWriteShard(
  tmpDbPath: string,
  outGzFileName: string
): { entry: ShardManifestEntry; rawBytes: number; gzBytes: number } {
  const rawBuf = readFileSync(tmpDbPath)
  const gzBuf = gzipSync(rawBuf, { level: 9 })
  const outPath = join(OUTPUT_DIR, outGzFileName)
  writeFileSync(outPath, gzBuf)
  const sha256 = sha256Hex(gzBuf)
  return {
    entry: {
      file: outGzFileName,
      rawBytes: rawBuf.byteLength,
      gzBytes: gzBuf.byteLength,
      sha256,
    },
    rawBytes: rawBuf.byteLength,
    gzBytes: gzBuf.byteLength,
  }
}

function computeGlobalOutlierCutoffBp(db: Database.Database): number | null {
  const domainCounts = db
    .prepare(
      `SELECT ${DOMAIN_SQL} AS dom, COUNT(*) AS cnt FROM species WHERE genome_size_bp > 0 GROUP BY dom`
    )
    .all() as { dom: string; cnt: number }[]

  const totalCnt = domainCounts.reduce((sum, r) => sum + r.cnt, 0)
  if (totalCnt < 20) return null

  let cutoffBp: number | null = null
  const stmt = db.prepare(
    `SELECT genome_size_bp FROM species WHERE genome_size_bp > 0 AND (${DOMAIN_SQL}) = ? ORDER BY genome_size_bp ASC LIMIT 1 OFFSET ?`
  )
  for (const d of domainCounts) {
    if (d.cnt < 20) continue
    const offset = Math.max(0, Math.floor(d.cnt * 0.95) - 1)
    const row = stmt.get(d.dom, offset) as { genome_size_bp: number } | undefined
    if (row && (cutoffBp == null || row.genome_size_bp > cutoffBp)) {
      cutoffBp = row.genome_size_bp
    }
  }
  return cutoffBp
}

function buildDefaultSummary(db: Database.Database): SummaryResponse {
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM species').get() as { total: number }
  const domainRows = db
    .prepare(`SELECT ${DOMAIN_SQL} AS domain, COUNT(*) AS count FROM species GROUP BY 1`)
    .all() as { domain: string; count: number }[]
  const domains = DOMAINS.map(domain => ({
    domain,
    count: domainRows.find(row => isDomain(row.domain) && row.domain === domain)?.count ?? 0,
  }))
  const assemblyLevels = db
    .prepare(
      `SELECT COALESCE(assembly_level, 'Unknown') AS level, COUNT(*) AS count
       FROM species GROUP BY 1 ORDER BY count DESC`
    )
    .all() as AssemblyLevelCount[]
  const portals = db
    .prepare('SELECT id, name, category, url, coverage, description FROM portals ORDER BY id')
    .all() as Portal[]

  return { totalSpecies: total, domains, assemblyLevels, portals }
}

function buildDefaultCompare(db: Database.Database): SpeciesCompareResponse {
  const placeholders = DEFAULT_COMPARE_TAXIDS.map(() => '?').join(', ')
  const rows = db
    .prepare(
      `SELECT
        species_taxid,
        scientific_name,
        ${DOMAIN_SQL} AS domain,
        best_accession,
        genome_size_bp,
        total_gene_count,
        protein_coding_gene_count,
        gc_percent,
        ncbi_url,
        wikipedia_id,
        wikipedia_source
      FROM species
      WHERE species_taxid IN (${placeholders})`
    )
    .all(...DEFAULT_COMPARE_TAXIDS) as RawCompareRow[]

  const byId = new Map<number, RawCompareRow>()
  for (const r of rows) byId.set(r.species_taxid, r)

  const items: SpeciesCompareRow[] = []
  for (const id of DEFAULT_COMPARE_TAXIDS) {
    const r = byId.get(id)
    if (!r || !r.genome_size_bp || r.genome_size_bp <= 0) continue
    const hasGenes = r.total_gene_count != null && r.total_gene_count > 0
    items.push({
      species_taxid: r.species_taxid,
      scientific_name: r.scientific_name,
      domain: r.domain,
      best_accession: r.best_accession,
      genome_size_bp: r.genome_size_bp,
      total_gene_count: r.total_gene_count,
      protein_coding_gene_count: r.protein_coding_gene_count,
      gc_percent: r.gc_percent,
      bp_per_gene: hasGenes ? r.genome_size_bp / r.total_gene_count! : null,
      genes_per_mb: hasGenes ? r.total_gene_count! / (r.genome_size_bp / 1e6) : null,
      est_genome_gene_pct: hasGenes
        ? Math.min(100, Math.max(0, ((r.total_gene_count! * 1000) / r.genome_size_bp) * 100))
        : null,
      coding_gene_share_pct:
        hasGenes && r.protein_coding_gene_count != null
          ? Math.min(100, Math.max(0, (r.protein_coding_gene_count * 100) / r.total_gene_count!))
          : null,
      ncbi_url: r.ncbi_url,
      wikipedia_id: r.wikipedia_id,
      wikipedia_source: r.wikipedia_source,
    })
  }
  return { items }
}

function buildDefaultIds(
  db: Database.Database,
  cutoffBp: number | null,
  generatedAt: string
): { all: SpeciesIdsResponse; noOutliers: SpeciesIdsResponse } {
  const orderSql = 'ORDER BY (scientific_name) IS NULL ASC, scientific_name ASC, species_taxid ASC'

  const allRows = db.prepare(`SELECT species_taxid FROM species ${orderSql}`).all() as {
    species_taxid: number
  }[]
  const { maxAll } = db.prepare('SELECT MAX(genome_size_bp) AS maxAll FROM species').get() as {
    maxAll: number | null
  }

  const noOutlierWhere = cutoffBp != null ? 'WHERE genome_size_bp <= ?' : ''
  const noOutlierParams = cutoffBp != null ? [cutoffBp] : []
  const noOutlierRows = db
    .prepare(`SELECT species_taxid FROM species ${noOutlierWhere} ${orderSql}`)
    .all(...noOutlierParams) as { species_taxid: number }[]
  const { maxNoOutliers } = db
    .prepare(`SELECT MAX(genome_size_bp) AS maxNoOutliers FROM species ${noOutlierWhere}`)
    .get(...noOutlierParams) as { maxNoOutliers: number | null }

  return {
    all: {
      ids: allRows.map(r => r.species_taxid),
      total: allRows.length,
      maxGenomeSize: maxAll,
      generatedAt,
    },
    noOutliers: {
      ids: noOutlierRows.map(r => r.species_taxid),
      total: noOutlierRows.length,
      maxGenomeSize: maxNoOutliers,
      generatedAt,
    },
  }
}

function querySpeciesRowsByIds(db: Database.Database, ids: number[]): SpeciesRow[] {
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(', ')
  const rows = db
    .prepare(
      `SELECT ${SPECIES_SELECT_COLUMNS}
       FROM species
       LEFT JOIN (SELECT taxid, age_mya, branch_length_mya FROM taxa_nodes) tn ON tn.taxid = species.species_taxid
       WHERE species.species_taxid IN (${placeholders})`
    )
    .all(...ids) as SpeciesRow[]
  const byId = new Map<number, SpeciesRow>()
  for (const r of rows) byId.set(r.species_taxid, r)
  return ids.map(id => byId.get(id)).filter((r): r is SpeciesRow => r != null)
}

function main() {
  if (!existsSync(SOURCE_DB_PATH)) {
    throw new Error(`Source database not found: ${SOURCE_DB_PATH}`)
  }

  mkdirSync(OUTPUT_DIR, { recursive: true })
  const tmpDir = mkdtempSync(join(tmpdir(), 'tol-shards-'))

  const src = new Database(SOURCE_DB_PATH, { readonly: true })
  try {
    const generatedAt = new Date().toISOString()

    // 1. Load source tables
    const allSpecies = src
      .prepare(
        `SELECT
          species_taxid, scientific_name, phylum, class, family, genus, ncbi_group,
          best_accession, assembly_name, assembly_level, refseq_category, assembly_count,
          genome_size_bp, gc_percent, total_gene_count, protein_coding_gene_count,
          release_date, ncbi_url, ftp_path, wikipedia_id, wikipedia_source,
          biomass_gtc, biomass_low_gtc, biomass_high_gtc, biomass_wet_mt, biomass_kind,
          body_length_m, body_width_m, body_mass_g, body_volume_m3, size_basis, size_source,
          lifespan_years, lifespan_basis, lifespan_source
        FROM species`
      )
      .all() as SourceSpeciesRow[]

    const allTaxa = src
      .prepare(
        `SELECT
          taxid, parent_taxid, rank, name, species_count, wikipedia_id,
          total_species_count, age_mya, branch_length_mya, age_source, biomass_gtc
        FROM taxa_nodes`
      )
      .all() as SourceTaxaRow[]

    const allPhylo = src
      .prepare(
        `SELECT
          id, taxid, parent_id, name, rank, species_count, total_species_count,
          age_mya, branch_length_mya, source, biomass_gtc
        FROM phylo_nodes`
      )
      .all() as SourcePhyloRow[]

    const allPortals = src
      .prepare('SELECT id, name, category, url, coverage, description FROM portals ORDER BY id')
      .all() as Portal[]

    // 2. Validate ncbi_url formula (100% match) and compute ftp_overrides
    let ncbiUrlMismatch = 0
    const ftpOverrides: { species_taxid: number; ftp_path: string }[] = []
    const speciesByShard: Record<DomainShardId, SourceSpeciesRow[]> = {
      eukaryota: [],
      archaea: [],
      viruses: [],
      bacteria: [],
    }

    for (const sp of allSpecies) {
      const expectedNcbiUrl = sp.best_accession
        ? `https://www.ncbi.nlm.nih.gov/datasets/genome/${sp.best_accession}/`
        : `https://www.ncbi.nlm.nih.gov/datasets/taxonomy/${sp.species_taxid}/`
      if (sp.ncbi_url !== expectedNcbiUrl) {
        ncbiUrlMismatch++
      }
      const derivedFtp = deriveFtpPath(sp.best_accession, sp.assembly_name)
      if (sp.ftp_path && derivedFtp !== sp.ftp_path) {
        ftpOverrides.push({ species_taxid: sp.species_taxid, ftp_path: sp.ftp_path })
      }
      const shardId = shardForNcbiGroup(sp.ncbi_group)
      speciesByShard[shardId].push(sp)
    }

    if (ncbiUrlMismatch > 0) {
      throw new Error(`ncbi_url formula mismatch on ${ncbiUrlMismatch} rows`)
    }

    // 3. Index taxa_nodes for child_count, domain_mask, and species metadata
    const taxaById = new Map<number, SourceTaxaRow>()
    const taxaChildCount = new Map<number, number>()
    for (const t of allTaxa) {
      taxaById.set(t.taxid, t)
      if (t.parent_taxid != null && t.parent_taxid !== t.taxid) {
        taxaChildCount.set(t.parent_taxid, (taxaChildCount.get(t.parent_taxid) ?? 0) + 1)
      }
    }

    const taxaDomainMask = new Map<number, number>()
    for (const sp of allSpecies) {
      const shardId = shardForNcbiGroup(sp.ncbi_group)
      const bit = DOMAIN_MASK_BITS[shardId]
      let cur: number | null = sp.species_taxid
      const visited = new Set<number>()
      while (cur != null && !visited.has(cur)) {
        visited.add(cur)
        const node = taxaById.get(cur)
        if (!node) break
        taxaDomainMask.set(cur, (taxaDomainMask.get(cur) ?? 0) | bit)
        if (node.parent_taxid == null || node.parent_taxid === cur) break
        cur = node.parent_taxid
      }
    }

    const higherTaxa = allTaxa.filter(
      t => t.rank !== 'species' || (taxaChildCount.get(t.taxid) ?? 0) > 0
    )

    // 4. Compute phylo_nodes child_count and domain_mask
    const phyloDirectChildCount = new Map<number, number>()
    const phyloParentByTaxid = new Map<number, number | null>()
    for (const p of allPhylo) {
      phyloParentByTaxid.set(p.taxid, p.parent_id)
      if (p.parent_id != null && p.parent_id !== p.taxid) {
        phyloDirectChildCount.set(p.parent_id, (phyloDirectChildCount.get(p.parent_id) ?? 0) + 1)
      }
    }

    const phyloDomainMask = new Map<number, number>()
    for (const p of allPhylo) {
      const seedMask = p.taxid > 0 ? (taxaDomainMask.get(p.taxid) ?? 0) : 0
      if (seedMask === 0) continue
      let cur: number | null = p.taxid
      const visited = new Set<number>()
      while (cur != null && !visited.has(cur)) {
        visited.add(cur)
        phyloDomainMask.set(cur, (phyloDomainMask.get(cur) ?? 0) | seedMask)
        const parent = phyloParentByTaxid.get(cur) ?? null
        if (parent == null || parent === cur) break
        cur = parent
      }
    }

    // 5. Build core.db
    const coreTmpPath = join(tmpDir, 'core.db')
    const coreDb = new Database(coreTmpPath)
    coreDb.exec(`
      CREATE TABLE taxa_nodes (
        taxid INTEGER PRIMARY KEY,
        parent_taxid INTEGER,
        rank TEXT,
        name TEXT,
        species_count INTEGER NOT NULL,
        wikipedia_id TEXT,
        total_species_count INTEGER NOT NULL DEFAULT 0,
        age_mya REAL,
        branch_length_mya REAL,
        age_source TEXT,
        biomass_gtc REAL,
        child_count INTEGER NOT NULL,
        domain_mask INTEGER NOT NULL
      );
      CREATE TABLE phylo_nodes (
        id INTEGER PRIMARY KEY,
        taxid INTEGER,
        parent_id INTEGER,
        name TEXT,
        rank TEXT,
        species_count INTEGER,
        total_species_count INTEGER,
        age_mya REAL,
        branch_length_mya REAL,
        source TEXT,
        biomass_gtc REAL,
        child_count INTEGER NOT NULL,
        domain_mask INTEGER NOT NULL
      );
      CREATE TABLE portals (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        url TEXT NOT NULL,
        coverage TEXT,
        description TEXT
      );
      CREATE TABLE ftp_overrides (
        species_taxid INTEGER PRIMARY KEY,
        ftp_path TEXT NOT NULL
      );
      CREATE TABLE meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)

    const insertTaxa = coreDb.prepare(`
      INSERT INTO taxa_nodes (
        taxid, parent_taxid, rank, name, species_count, wikipedia_id,
        total_species_count, age_mya, branch_length_mya, age_source, biomass_gtc, child_count, domain_mask
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertPhylo = coreDb.prepare(`
      INSERT INTO phylo_nodes (
        id, taxid, parent_id, name, rank, species_count, total_species_count,
        age_mya, branch_length_mya, source, biomass_gtc, child_count, domain_mask
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertPortal = coreDb.prepare(
      'INSERT INTO portals (id, name, category, url, coverage, description) VALUES (?, ?, ?, ?, ?, ?)'
    )
    const insertFtpOverride = coreDb.prepare(
      'INSERT INTO ftp_overrides (species_taxid, ftp_path) VALUES (?, ?)'
    )
    const insertMeta = coreDb.prepare('INSERT INTO meta (key, value) VALUES (?, ?)')

    coreDb.transaction(() => {
      for (const t of higherTaxa) {
        insertTaxa.run(
          t.taxid,
          t.parent_taxid,
          t.rank,
          t.name,
          t.species_count,
          t.wikipedia_id,
          t.total_species_count,
          t.age_mya,
          t.branch_length_mya,
          t.age_source,
          t.biomass_gtc,
          taxaChildCount.get(t.taxid) ?? 0,
          taxaDomainMask.get(t.taxid) ?? 0
        )
      }
      for (const p of allPhylo) {
        const direct = phyloDirectChildCount.get(p.taxid) ?? 0
        const childCount =
          direct > 0
            ? direct
            : p.taxid > 0 && p.rank !== 'species'
              ? (taxaChildCount.get(p.taxid) ?? 0)
              : 0
        insertPhylo.run(
          p.id,
          p.taxid,
          p.parent_id,
          p.name,
          p.rank,
          p.species_count,
          p.total_species_count,
          p.age_mya,
          p.branch_length_mya,
          p.source,
          p.biomass_gtc,
          childCount,
          phyloDomainMask.get(p.taxid) ?? 0
        )
      }
      for (const portal of allPortals) {
        insertPortal.run(
          portal.id,
          portal.name,
          portal.category,
          portal.url,
          portal.coverage,
          portal.description
        )
      }
      for (const ov of ftpOverrides) {
        insertFtpOverride.run(ov.species_taxid, ov.ftp_path)
      }
      insertMeta.run('schema_version', '1')
      insertMeta.run('generated_at', generatedAt)
      insertMeta.run('total_species', String(allSpecies.length))
    })()

    coreDb.exec(`
      CREATE INDEX idx_taxa_parent ON taxa_nodes(parent_taxid);
      CREATE INDEX idx_taxa_rank ON taxa_nodes(rank);
      CREATE INDEX idx_taxa_name ON taxa_nodes(name);
      CREATE INDEX idx_phylo_parent ON phylo_nodes(parent_id);
      CREATE INDEX idx_phylo_taxid ON phylo_nodes(taxid);
      VACUUM;
    `)
    coreDb.close()

    const shards = {} as Record<ShardId, ShardManifestEntry>
    const summaryRows: { name: string; rows: number; rawBytes: number; gzBytes: number }[] = []

    const coreCompressed = compressAndWriteShard(coreTmpPath, 'core.db.gz')
    shards.core = coreCompressed.entry
    summaryRows.push({
      name: 'core.db.gz',
      rows: higherTaxa.length + allPhylo.length + allPortals.length + ftpOverrides.length,
      rawBytes: coreCompressed.rawBytes,
      gzBytes: coreCompressed.gzBytes,
    })

    // 6. Build domain species shards
    let totalShardedSpecies = 0
    for (const shardId of DOMAIN_SHARD_IDS) {
      const shardRows = speciesByShard[shardId]
      totalShardedSpecies += shardRows.length
      const dbFile = `species-${shardId}.db`
      const gzFile = `${dbFile}.gz`
      const shardTmpPath = join(tmpDir, dbFile)
      const shardDb = new Database(shardTmpPath)

      shardDb.exec(`
        CREATE TABLE species (
          species_taxid INTEGER PRIMARY KEY,
          scientific_name TEXT NOT NULL,
          phylum TEXT,
          class TEXT,
          family TEXT,
          genus TEXT,
          ncbi_group TEXT,
          best_accession TEXT NOT NULL,
          assembly_name TEXT,
          assembly_level TEXT,
          refseq_category TEXT,
          assembly_count INTEGER NOT NULL,
          genome_size_bp INTEGER,
          gc_percent REAL,
          total_gene_count INTEGER,
          protein_coding_gene_count INTEGER,
          release_date TEXT,
          wikipedia_id TEXT,
          wikipedia_source TEXT,
          biomass_gtc REAL,
          biomass_low_gtc REAL,
          biomass_high_gtc REAL,
          biomass_wet_mt REAL,
          biomass_kind TEXT,
          body_length_m REAL,
          body_width_m REAL,
          body_mass_g REAL,
          body_volume_m3 REAL,
          size_basis TEXT,
          size_source TEXT,
          lifespan_years REAL,
          lifespan_basis TEXT,
          lifespan_source TEXT,
          parent_taxid INTEGER,
          age_mya REAL,
          branch_length_mya REAL
        );
      `)

      const insertSp = shardDb.prepare(`
        INSERT INTO species (
          species_taxid, scientific_name, phylum, class, family, genus, ncbi_group,
          best_accession, assembly_name, assembly_level, refseq_category, assembly_count,
          genome_size_bp, gc_percent, total_gene_count, protein_coding_gene_count,
          release_date, wikipedia_id, wikipedia_source,
          biomass_gtc, biomass_low_gtc, biomass_high_gtc, biomass_wet_mt, biomass_kind,
          body_length_m, body_width_m, body_mass_g, body_volume_m3, size_basis, size_source,
          lifespan_years, lifespan_basis, lifespan_source,
          parent_taxid, age_mya, branch_length_mya
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)

      shardDb.transaction(() => {
        for (const sp of shardRows) {
          const tn = taxaById.get(sp.species_taxid)
          insertSp.run(
            sp.species_taxid,
            sp.scientific_name,
            sp.phylum,
            sp.class,
            sp.family,
            sp.genus,
            sp.ncbi_group,
            sp.best_accession,
            sp.assembly_name,
            sp.assembly_level,
            sp.refseq_category,
            sp.assembly_count,
            sp.genome_size_bp,
            sp.gc_percent,
            sp.total_gene_count,
            sp.protein_coding_gene_count,
            sp.release_date,
            sp.wikipedia_id,
            sp.wikipedia_source,
            sp.biomass_gtc,
            sp.biomass_low_gtc,
            sp.biomass_high_gtc,
            sp.biomass_wet_mt,
            sp.biomass_kind,
            sp.body_length_m,
            sp.body_width_m,
            sp.body_mass_g,
            sp.body_volume_m3,
            sp.size_basis,
            sp.size_source,
            sp.lifespan_years,
            sp.lifespan_basis,
            sp.lifespan_source,
            tn?.parent_taxid ?? null,
            tn?.age_mya ?? null,
            tn?.branch_length_mya ?? null
          )
        }
      })()

      shardDb.exec(`
        CREATE INDEX idx_sp_parent ON species(parent_taxid);
        CREATE INDEX idx_sp_group ON species(ncbi_group);
        CREATE INDEX idx_sp_name ON species(scientific_name);
        VACUUM;
      `)
      shardDb.close()

      const compressed = compressAndWriteShard(shardTmpPath, gzFile)
      shards[shardId] = compressed.entry
      summaryRows.push({
        name: gzFile,
        rows: shardRows.length,
        rawBytes: compressed.rawBytes,
        gzBytes: compressed.gzBytes,
      })
    }

    if (totalShardedSpecies !== allSpecies.length) {
      throw new Error(
        `Sharded species count (${totalShardedSpecies}) != source count (${allSpecies.length})`
      )
    }

    // 7. Build bootstrap.json
    const combinedHash = sha256Hex(
      Buffer.from(
        [shards.core, ...DOMAIN_SHARD_IDS.map(id => shards[id])].map(s => s.sha256).join(':')
      )
    )
    const manifest: BootstrapManifest = {
      version: `v1-${combinedHash.slice(0, 8)}`,
      generatedAt,
      shards,
    }

    const cutoffBp = computeGlobalOutlierCutoffBp(src)
    const allMetricRows = src
      .prepare(
        'SELECT genome_size_bp, gc_percent, total_gene_count, protein_coding_gene_count, biomass_gtc FROM species'
      )
      .all() as SpeciesMetricRow[]
    const noOutlierMetricRows = (
      cutoffBp != null
        ? src
            .prepare(
              'SELECT genome_size_bp, gc_percent, total_gene_count, protein_coding_gene_count, biomass_gtc FROM species WHERE genome_size_bp IS NULL OR genome_size_bp <= ?'
            )
            .all(cutoffBp)
        : allMetricRows
    ) as SpeciesMetricRow[]

    const defaultIds = buildDefaultIds(src, cutoffBp, generatedAt)
    const firstPageIds = defaultIds.all.ids.slice(0, 200)

    const bootstrap: BootstrapPayload = {
      manifest,
      summary: buildDefaultSummary(src),
      defaultHistograms: {
        all: computeHistogramsFromRows(allMetricRows, 'all', {}),
        noOutliers: computeHistogramsFromRows(noOutlierMetricRows, 'all', {}),
      },
      defaultIds,
      defaultFirstPage: querySpeciesRowsByIds(src, firstPageIds),
      landmarkSpecies: querySpeciesRowsByIds(src, LANDMARK_TAXIDS),
      defaultCompare: buildDefaultCompare(src),
    }

    const bootstrapPath = join(OUTPUT_DIR, 'bootstrap.json')
    const bootstrapBuf = Buffer.from(JSON.stringify(bootstrap))
    writeFileSync(bootstrapPath, bootstrapBuf)
    const bootstrapGzBytes = gzipSync(bootstrapBuf, { level: 9 }).byteLength

    // 8. Print summary table
    console.log('\nShard build complete:')
    console.log(`  ftp_overrides: ${ftpOverrides.length} rows`)
    console.log(`  higher taxa_nodes: ${higherTaxa.length} rows`)
    console.log(`  phylo_nodes: ${allPhylo.length} rows`)
    console.log(`  total species: ${totalShardedSpecies} rows\n`)
    console.log('Artifact                      Rows      Raw Size    Gzipped')
    console.log('-------------------------------------------------------------')
    let totalRaw = 0
    let totalGz = 0
    for (const row of summaryRows) {
      totalRaw += row.rawBytes
      totalGz += row.gzBytes
      console.log(
        `${row.name.padEnd(28)} ${String(row.rows).padStart(7)}  ${formatBytes(row.rawBytes).padStart(10)}  ${formatBytes(row.gzBytes).padStart(9)}`
      )
    }
    console.log(
      `${'bootstrap.json'.padEnd(28)} ${'-'.padStart(7)}  ${formatBytes(bootstrapBuf.byteLength).padStart(10)}  ${formatBytes(bootstrapGzBytes).padStart(9)}`
    )
    console.log('-------------------------------------------------------------')
    console.log(
      `${'TOTAL (5 DBs)'.padEnd(28)} ${String(totalShardedSpecies).padStart(7)}  ${formatBytes(totalRaw).padStart(10)}  ${formatBytes(totalGz).padStart(9)}\n`
    )
  } finally {
    src.close()
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

main()
