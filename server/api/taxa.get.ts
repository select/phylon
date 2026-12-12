import { createError, defineEventHandler, getQuery } from 'h3'
import { useGenomesDb } from '#server/utils/db'
import type { TaxaResponse, TaxonNode } from '#shared/types/genomes'

const NODE_SQL = `SELECT t.taxid, t.parent_taxid, t.rank, t.name, t.species_count, t.total_species_count,
  t.age_mya, t.branch_length_mya,
  (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = t.taxid AND c.taxid != t.taxid) AS child_count
  FROM taxa_nodes t`

const SIMPLIFIED_CHILDREN_SQL = `
WITH RECURSIVE walk(taxid, parent_taxid, rank, name, species_count, total_species_count, age_mya, branch_length_mya, is_major) AS (
  SELECT t.taxid, t.parent_taxid, t.rank, t.name, t.species_count, t.total_species_count,
         t.age_mya, t.branch_length_mya,
         t.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species')
  FROM taxa_nodes t
  WHERE t.parent_taxid = ? AND t.taxid != ?
  UNION ALL
  SELECT c.taxid, c.parent_taxid, c.rank, c.name, c.species_count, c.total_species_count,
         c.age_mya, c.branch_length_mya,
         c.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species')
  FROM taxa_nodes c
  JOIN walk w ON c.parent_taxid = w.taxid
  WHERE w.is_major = 0 AND c.taxid != c.parent_taxid
)
SELECT w.taxid, w.parent_taxid, w.rank, w.name, w.species_count, w.total_species_count,
  w.age_mya, w.branch_length_mya,
  CASE
    WHEN w.rank = 'species' THEN 0
    ELSE (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = w.taxid AND c.taxid != w.taxid)
  END AS child_count
FROM walk w
WHERE w.is_major = 1
ORDER BY w.species_count DESC, w.total_species_count DESC, w.name`

const PHYLO_NODE_SQL = `SELECT p.taxid, p.parent_id AS parent_taxid, p.rank, p.name, p.species_count, p.total_species_count,
  p.age_mya, p.branch_length_mya,
  CASE
    WHEN (SELECT COUNT(*) FROM phylo_nodes c WHERE c.parent_id = p.taxid AND c.taxid != p.taxid) > 0
      THEN (SELECT COUNT(*) FROM phylo_nodes c WHERE c.parent_id = p.taxid AND c.taxid != p.taxid)
    WHEN p.taxid > 0 AND p.rank != 'species'
      THEN (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = p.taxid AND c.taxid != p.taxid)
    ELSE 0
  END AS child_count
  FROM phylo_nodes p`

const SIMPLIFIED_PHYLO_CHILDREN_SQL = `
WITH RECURSIVE walk(taxid, parent_taxid, rank, name, species_count, total_species_count, age_mya, branch_length_mya, is_major) AS (
  SELECT p.taxid, p.parent_id, p.rank, p.name, p.species_count, p.total_species_count,
         p.age_mya, p.branch_length_mya,
         p.taxid > 0 AND p.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species')
  FROM phylo_nodes p
  WHERE p.parent_id = ? AND p.taxid != ?
  UNION ALL
  SELECT c.taxid, c.parent_id, c.rank, c.name, c.species_count, c.total_species_count,
         c.age_mya, c.branch_length_mya,
         c.taxid > 0 AND c.rank IN ('domain','acellular root','superkingdom','kingdom','phylum','class','order','family','genus','species')
  FROM phylo_nodes c
  JOIN walk w ON c.parent_id = w.taxid
  WHERE w.is_major = 0 AND c.taxid != c.parent_id
)
SELECT w.taxid, w.parent_taxid, w.rank, w.name, w.species_count, w.total_species_count,
  w.age_mya, w.branch_length_mya,
  CASE
    WHEN w.rank = 'species' THEN 0
    WHEN (SELECT COUNT(*) FROM phylo_nodes c WHERE c.parent_id = w.taxid AND c.taxid != w.taxid) > 0
      THEN (SELECT COUNT(*) FROM phylo_nodes c WHERE c.parent_id = w.taxid AND c.taxid != w.taxid)
    ELSE (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = w.taxid AND c.taxid != w.taxid)
  END AS child_count
FROM walk w
WHERE w.is_major = 1
ORDER BY w.species_count DESC, w.total_species_count DESC, w.name`

export default defineEventHandler((event): TaxaResponse => {
  const query = getQuery(event)
  const raw = query.parent_taxid
  const parentTaxid = raw === undefined ? 1 : Number(raw)
  const simplified = query.simplified === '1' || query.simplified === 'true'
  const isPhylo = query.mode === 'phylo'

  if (!Number.isSafeInteger(parentTaxid) || parentTaxid === 0 || (!isPhylo && parentTaxid < 1)) {
    throw createError({
      statusCode: 400,
      statusMessage: isPhylo
        ? 'parent_taxid must be a non-zero integer'
        : 'parent_taxid must be a positive integer',
    })
  }

  const db = useGenomesDb()

  if (isPhylo) {
    const parent =
      (db.prepare(`${PHYLO_NODE_SQL} WHERE p.taxid = ?`).get(parentTaxid) as
        | TaxonNode
        | undefined) ??
      (parentTaxid > 0
        ? (db.prepare(`${NODE_SQL} WHERE t.taxid = ?`).get(parentTaxid) as TaxonNode | undefined)
        : undefined) ??
      null

    const phyloChildren = simplified
      ? (db.prepare(SIMPLIFIED_PHYLO_CHILDREN_SQL).all(parentTaxid, parentTaxid) as TaxonNode[])
      : (db
          .prepare(
            `${PHYLO_NODE_SQL} WHERE p.parent_id = ? AND p.taxid != ?
             ORDER BY p.species_count DESC, p.name`
          )
          .all(parentTaxid, parentTaxid) as TaxonNode[])

    if (parentTaxid < 0) {
      return { parent, children: phyloChildren }
    }

    const fallbackChildren = simplified
      ? (db.prepare(SIMPLIFIED_CHILDREN_SQL).all(parentTaxid, parentTaxid) as TaxonNode[])
      : (db
          .prepare(
            `${NODE_SQL} WHERE t.parent_taxid = ? AND t.taxid != ?
             ORDER BY t.species_count DESC, t.name`
          )
          .all(parentTaxid, parentTaxid) as TaxonNode[])

    if (phyloChildren.length === 0) {
      return { parent, children: fallbackChildren }
    }

    // Merge lower-rank taxa_nodes children (e.g. genera under Hominidae) that aren't in phylo_nodes
    const inPhyloStmt = db.prepare('SELECT 1 FROM phylo_nodes WHERE taxid = ? LIMIT 1')
    const merged = [...phyloChildren]
    const seen = new Set(phyloChildren.map(c => c.taxid))
    for (const c of fallbackChildren) {
      if (seen.has(c.taxid)) continue
      if (inPhyloStmt.get(c.taxid)) continue
      seen.add(c.taxid)
      merged.push(c)
    }
    merged.sort(
      (a, b) => b.species_count - a.species_count || (a.name ?? '').localeCompare(b.name ?? '')
    )
    return { parent, children: merged }
  }

  const parent =
    (db.prepare(`${NODE_SQL} WHERE t.taxid = ?`).get(parentTaxid) as TaxonNode | undefined) ?? null

  const children = simplified
    ? (db.prepare(SIMPLIFIED_CHILDREN_SQL).all(parentTaxid, parentTaxid) as TaxonNode[])
    : (db
        .prepare(
          `${NODE_SQL} WHERE t.parent_taxid = ? AND t.taxid != ?
           ORDER BY t.species_count DESC, t.name`
        )
        .all(parentTaxid, parentTaxid) as TaxonNode[])

  return { parent, children }
})
