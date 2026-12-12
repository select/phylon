import { defineEventHandler, getQuery } from 'h3'
import { useGenomesDb } from '#server/utils/db'
import {
  SORT_EXPRESSIONS,
  applyOutlierCutoff,
  buildSpeciesWhere,
  parseCladeTaxid,
  parseDir,
  parseExcludeOutliers,
  parseNumericRanges,
  parseSort,
} from '#server/utils/speciesQuery'
import type { SpeciesIdsResponse } from '#shared/types/genomes'

export default defineEventHandler((event): SpeciesIdsResponse => {
  const query = getQuery(event)
  const q = typeof query.q === 'string' ? query.q.trim() : ''
  const sort = parseSort(query.sort)
  const dir = parseDir(query.dir, sort)
  const excludeOutliers = parseExcludeOutliers(query.excludeOutliers)
  const cladeTaxid = parseCladeTaxid(query.clade)
  const sortExpr = SORT_EXPRESSIONS[sort]
  const dirSql = dir === 'desc' ? 'DESC' : 'ASC'

  const base = buildSpeciesWhere(q, query.domain, {
    cladeTaxid,
    histogramFilters: {
      sizeRanges: parseNumericRanges(query.sizeRanges),
      codingShareRanges: parseNumericRanges(query.codingShareRanges),
      geneDensityRanges: parseNumericRanges(query.geneDensityRanges),
      bpPerGeneRanges: parseNumericRanges(query.bpPerGeneRanges),
      genePctRanges: parseNumericRanges(query.genePctRanges),
      gcRanges: parseNumericRanges(query.gcRanges),
    },
  })
  const db = useGenomesDb()
  const { whereSql, params } = excludeOutliers
    ? applyOutlierCutoff(db, base.whereSql, base.params)
    : base

  const rows = db
    .prepare(
      `SELECT species_taxid
       FROM species ${whereSql}
       ORDER BY (${sortExpr}) IS NULL ASC, ${sortExpr} ${dirSql}, scientific_name ASC, species_taxid ASC`
    )
    .all(...params) as { species_taxid: number }[]

  const { maxGenomeSize } = db
    .prepare(`SELECT MAX(genome_size_bp) AS maxGenomeSize FROM species ${whereSql}`)
    .get(...params) as { maxGenomeSize: number | null }

  const ids = rows.map(r => r.species_taxid)
  return {
    ids,
    total: ids.length,
    maxGenomeSize,
    generatedAt: new Date().toISOString(),
  }
})
