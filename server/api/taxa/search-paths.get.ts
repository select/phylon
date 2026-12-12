import { defineEventHandler, getQuery } from 'h3'
import { useGenomesDb } from '#server/utils/db'

export interface TaxaSearchPathsResponse {
  expandTaxids: number[]
  matchTaxids: number[]
}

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

export default defineEventHandler((event): TaxaSearchPathsResponse => {
  const query = getQuery(event)
  const rawQ = query.q
  const q = typeof rawQ === 'string' ? rawQ.trim() : ''
  const simplified = query.simplified === '1' || query.simplified === 'true'
  const isPhylo = query.mode === 'phylo'

  if (!q) {
    if (isPhylo) {
      return { expandTaxids: [1, 2157, -100001], matchTaxids: [] }
    }
    return { expandTaxids: simplified ? [1] : [1, 131567], matchTaxids: [] }
  }

  const db = useGenomesDb()
  const escaped = q.replace(/[\\\\%_]/g, match => `\\${match}`)
  const pattern = `%${escaped}%`

  if (isPhylo) {
    // Search both phylo_nodes (including synthetic clades) and taxa_nodes/species
    const matches = db
      .prepare(
        `SELECT taxid, MAX(species_count) AS sc, MIN(length(name)) AS nl
         FROM (
           SELECT p.taxid, p.species_count, p.name
           FROM phylo_nodes p
           WHERE p.name LIKE ? ESCAPE '\\'
           UNION ALL
           SELECT t.taxid, t.species_count, t.name
           FROM taxa_nodes t
           LEFT JOIN species s ON s.species_taxid = t.taxid
           WHERE t.name LIKE ? ESCAPE '\\' OR s.best_accession LIKE ? ESCAPE '\\'
         )
         GROUP BY taxid
         ORDER BY sc DESC, nl ASC
         LIMIT 12`
      )
      .all(pattern, pattern, `${escaped}%`) as { taxid: number }[]

    const getPhyloParent = db.prepare('SELECT parent_id, rank FROM phylo_nodes WHERE taxid = ?')
    const getTaxaParent = db.prepare('SELECT parent_taxid, rank FROM taxa_nodes WHERE taxid = ?')
    const expandSet = new Set<number>([1])
    const matchTaxids: number[] = []

    for (const m of matches) {
      matchTaxids.push(m.taxid)
      let cur = m.taxid
      const visited = new Set<number>()
      let inPhylo = Boolean(getPhyloParent.get(cur))

      // If match is below the resolved backbone in taxa_nodes, walk up taxa_nodes until reaching phylo_nodes
      while (!inPhylo && cur > 0 && !visited.has(cur)) {
        visited.add(cur)
        const row = getTaxaParent.get(cur) as { parent_taxid: number; rank: string } | undefined
        if (!row) break
        if (cur !== m.taxid && (!simplified || MAJOR_RANKS.has(row.rank))) {
          expandSet.add(cur)
        }
        if (row.parent_taxid === cur || cur === 1) break
        cur = row.parent_taxid
        if (getPhyloParent.get(cur)) {
          inPhylo = true
          if (cur !== m.taxid) expandSet.add(cur)
        }
      }

      // Walk up phylo_nodes to root (1)
      visited.clear()
      while (cur && !visited.has(cur)) {
        visited.add(cur)
        const row = getPhyloParent.get(cur) as { parent_id: number; rank: string } | undefined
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

  // Find top matching taxa/species in taxa_nodes (plus accession matches in species)
  const matches = db
    .prepare(
      `SELECT DISTINCT t.taxid
       FROM taxa_nodes t
       LEFT JOIN species s ON s.species_taxid = t.taxid
       WHERE t.name LIKE ? ESCAPE '\\' OR s.best_accession LIKE ? ESCAPE '\\'
       ORDER BY t.species_count DESC, length(t.name) ASC
       LIMIT 12`
    )
    .all(pattern, `${escaped}%`) as { taxid: number }[]

  const getParent = db.prepare('SELECT parent_taxid, rank FROM taxa_nodes WHERE taxid = ?')
  const expandSet = new Set<number>([1])
  const matchTaxids: number[] = []

  for (const m of matches) {
    matchTaxids.push(m.taxid)
    let cur = m.taxid
    const visited = new Set<number>()
    while (cur && !visited.has(cur)) {
      visited.add(cur)
      const row = getParent.get(cur) as { parent_taxid: number; rank: string } | undefined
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
})
