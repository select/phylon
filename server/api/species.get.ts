import { defineEventHandler, getQuery } from 'h3'
import { useGenomesDb } from '#server/utils/db'
import {
  SORT_EXPRESSIONS,
  SPECIES_SELECT_COLUMNS,
  buildSpeciesWhere,
  parseDir,
  parseSort,
} from '#server/utils/speciesQuery'
import type { SpeciesResponse, SpeciesRow } from '#shared/types/genomes'

const MAX_LIMIT = 200

function toInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  if (Number.isNaN(parsed)) return fallback
  return Math.min(Math.max(parsed, min), max)
}

export default defineEventHandler((event): SpeciesResponse => {
  const query = getQuery(event)
  const q = typeof query.q === 'string' ? query.q.trim() : ''
  const limit = toInt(query.limit, 50, 1, MAX_LIMIT)
  const offset = toInt(query.offset, 0, 0, Number.MAX_SAFE_INTEGER)
  const sort = parseSort(query.sort)
  const dir = parseDir(query.dir, sort)
  const sortExpr = SORT_EXPRESSIONS[sort]
  const dirSql = dir === 'desc' ? 'DESC' : 'ASC'

  const { whereSql, params } = buildSpeciesWhere(q, query.domain)
  const db = useGenomesDb()

  const { total, maxGenomeSize } = db
    .prepare(
      `SELECT COUNT(*) AS total, MAX(genome_size_bp) AS maxGenomeSize FROM species ${whereSql}`
    )
    .get(...params) as {
    total: number
    maxGenomeSize: number | null
  }

  const items = db
    .prepare(
      `SELECT ${SPECIES_SELECT_COLUMNS}
       FROM species ${whereSql}
       ORDER BY (${sortExpr}) IS NULL ASC, ${sortExpr} ${dirSql}, scientific_name ASC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as SpeciesRow[]

  return { items, total, maxGenomeSize, limit, offset }
})
