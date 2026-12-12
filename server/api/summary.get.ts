import { defineEventHandler } from 'h3'
import { DOMAIN_SQL, useGenomesDb } from '#server/utils/db'
import { DOMAINS, isDomain } from '#shared/types/genomes'
import type { AssemblyLevelCount, Portal, SummaryResponse } from '#shared/types/genomes'

export default defineEventHandler((): SummaryResponse => {
  const db = useGenomesDb()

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
})
