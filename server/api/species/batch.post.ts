import { createError, defineEventHandler, readBody } from 'h3'
import { useGenomesDb } from '#server/utils/db'
import { SPECIES_SELECT_COLUMNS } from '#server/utils/speciesQuery'
import type { SpeciesBatchResponse, SpeciesRow } from '#shared/types/genomes'

const MAX_BATCH_IDS = 500

export default defineEventHandler(async (event): Promise<SpeciesBatchResponse> => {
  const body = (await readBody(event)) as { ids?: unknown } | null
  if (!body || !Array.isArray(body.ids)) {
    throw createError({ statusCode: 400, statusMessage: 'Body must contain { ids: number[] }' })
  }

  if (body.ids.length > MAX_BATCH_IDS) {
    throw createError({
      statusCode: 400,
      statusMessage: `Maximum ${MAX_BATCH_IDS} IDs per batch request`,
    })
  }

  if (body.ids.length === 0) {
    return { species: [] }
  }

  const requestedIds: number[] = []
  for (const raw of body.ids) {
    const id = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10)
    if (!Number.isInteger(id) || id <= 0) {
      throw createError({ statusCode: 400, statusMessage: 'All ids must be positive integers' })
    }
    requestedIds.push(id)
  }

  const uniqueIds = Array.from(new Set(requestedIds))
  const db = useGenomesDb()
  const placeholders = uniqueIds.map(() => '?').join(', ')

  const rows = db
    .prepare(
      `SELECT ${SPECIES_SELECT_COLUMNS}
       FROM species
       WHERE species_taxid IN (${placeholders})`
    )
    .all(...uniqueIds) as SpeciesRow[]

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
})
