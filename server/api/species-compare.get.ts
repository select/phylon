import { createError, defineEventHandler, getQuery } from 'h3'
import { DOMAIN_SQL, useGenomesDb } from '#server/utils/db'
import type { Domain, SpeciesCompareResponse, SpeciesCompareRow } from '#shared/types/genomes'

const DEFAULT_TAXIDS = [9606, 10090, 7955, 7227, 3702, 6239, 4932, 562, 2190]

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

function parseTaxids(raw: unknown): number[] {
  const str = (Array.isArray(raw) ? raw[0] : raw)?.toString().trim()
  if (!str) return DEFAULT_TAXIDS
  const parts = str
    .split(',')
    .map((s: string) => Number(s.trim()))
    .filter((n: number) => Number.isInteger(n) && n > 0)
  if (!parts.length) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid taxids parameter' })
  }
  return Array.from(new Set<number>(parts)).slice(0, 25)
}

export default defineEventHandler((event): SpeciesCompareResponse => {
  const query = getQuery(event)
  const taxids = parseTaxids(query.taxids)
  const db = useGenomesDb()

  const placeholders = taxids.map(() => '?').join(', ')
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
    .all(...taxids) as RawCompareRow[]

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
})
