import { defineEventHandler, getQuery } from 'h3'
import { DOMAIN_SQL, useGenomesDb } from '#server/utils/db'
import { buildSpeciesWhere, parseCladeTaxid } from '#server/utils/speciesQuery'
import type { Domain, SpeciesFacetsResponse } from '#shared/types/genomes'

export default defineEventHandler((event): SpeciesFacetsResponse => {
  const query = getQuery(event)
  const q = typeof query.q === 'string' ? query.q.trim() : ''
  const cladeTaxid = parseCladeTaxid(query.clade)
  const db = useGenomesDb()

  // Self-excluding domain facet: apply search `q` & `clade`, exclude `domain`
  const noDomain = buildSpeciesWhere(q, query.domain, { includeDomain: false, cladeTaxid })
  const domainRows = db
    .prepare(
      `SELECT ${DOMAIN_SQL} AS value, COUNT(*) AS count
       FROM species ${noDomain.whereSql}
       GROUP BY value
       ORDER BY count DESC`
    )
    .all(...noDomain.params) as { value: Domain; count: number }[]

  // Assembly level & numeric ranges apply all active filters
  const allFilters = buildSpeciesWhere(q, query.domain, { cladeTaxid })
  const assemblyRows = db
    .prepare(
      `SELECT COALESCE(assembly_level, 'Unknown') AS value, COUNT(*) AS count
       FROM species ${allFilters.whereSql}
       GROUP BY value
       ORDER BY count DESC`
    )
    .all(...allFilters.params) as { value: string; count: number }[]

  const ranges = db
    .prepare(
      `SELECT
        MIN(genome_size_bp) AS minSize,
        MAX(genome_size_bp) AS maxSize,
        MIN(gc_percent) AS minGc,
        MAX(gc_percent) AS maxGc
       FROM species ${allFilters.whereSql}`
    )
    .get(...allFilters.params) as {
    minSize: number | null
    maxSize: number | null
    minGc: number | null
    maxGc: number | null
  }

  return {
    domain: { options: domainRows },
    assemblyLevel: { options: assemblyRows },
    genomeSize: { min: ranges.minSize, max: ranges.maxSize },
    gcPercent: { min: ranges.minGc, max: ranges.maxGc },
  }
})
