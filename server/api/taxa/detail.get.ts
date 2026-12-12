import { createError, defineEventHandler, getQuery } from 'h3'
import { useGenomesDb } from '#server/utils/db'
import type { TaxonDetailResponse, TaxonNode } from '#shared/types/genomes'

export default defineEventHandler((event): TaxonDetailResponse => {
  const query = getQuery(event)
  const taxid = Number(query.taxid)
  const isPhylo = query.mode === 'phylo' || taxid < 0
  if (!Number.isSafeInteger(taxid) || taxid === 0 || (!isPhylo && taxid < 1)) {
    throw createError({
      statusCode: 400,
      statusMessage: isPhylo
        ? 'taxid must be a non-zero integer'
        : 'taxid must be a positive integer',
    })
  }

  const db = useGenomesDb()
  const phyloNode = isPhylo
    ? (db
        .prepare(
          `SELECT p.taxid, p.parent_id AS parent_taxid, p.rank, p.name, p.species_count, p.total_species_count,
            NULL AS wikipedia_id, p.age_mya, p.branch_length_mya,
            CASE
              WHEN (SELECT COUNT(*) FROM phylo_nodes c WHERE c.parent_id = p.taxid AND c.taxid != p.taxid) > 0
                THEN (SELECT COUNT(*) FROM phylo_nodes c WHERE c.parent_id = p.taxid AND c.taxid != p.taxid)
              WHEN p.taxid > 0 AND p.rank != 'species'
                THEN (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = p.taxid AND c.taxid != p.taxid)
              ELSE 0
            END AS child_count
           FROM phylo_nodes p WHERE p.taxid = ?`
        )
        .get(taxid) as (TaxonNode & { wikipedia_id: string | null }) | undefined)
    : undefined

  const taxaNode =
    taxid > 0
      ? (db
          .prepare(
            `SELECT t.taxid, t.parent_taxid, t.rank, t.name, t.species_count, t.total_species_count, t.wikipedia_id,
              t.age_mya, t.branch_length_mya,
              (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = t.taxid AND c.taxid != t.taxid) AS child_count
             FROM taxa_nodes t WHERE t.taxid = ?`
          )
          .get(taxid) as (TaxonNode & { wikipedia_id: string | null }) | undefined)
      : undefined

  const node = phyloNode ? { ...phyloNode, wikipedia_id: taxaNode?.wikipedia_id ?? null } : taxaNode

  if (!node) {
    throw createError({ statusCode: 404, statusMessage: 'Taxon not found' })
  }

  // Walk up parent_taxid to build ancestry breadcrumb (root -> parent)
  const ancestors: { taxid: number; name: string; rank: string }[] = []
  let curParent = node.parent_taxid
  const visited = new Set<number>([node.taxid])
  const getPhyloParentStmt = db.prepare(
    'SELECT taxid, parent_id AS parent_taxid, name, rank FROM phylo_nodes WHERE taxid = ?'
  )
  const getTaxaParentStmt = db.prepare(
    'SELECT taxid, parent_taxid, name, rank FROM taxa_nodes WHERE taxid = ?'
  )

  if (isPhylo) {
    let inPhylo = Boolean(phyloNode)
    while (curParent && !visited.has(curParent)) {
      visited.add(curParent)
      if (!inPhylo) {
        const phyloHit = getPhyloParentStmt.get(curParent) as
          | { taxid: number; parent_taxid: number; name: string; rank: string }
          | undefined
        if (phyloHit) {
          inPhylo = true
          ancestors.unshift({ taxid: phyloHit.taxid, name: phyloHit.name, rank: phyloHit.rank })
          if (phyloHit.parent_taxid === phyloHit.taxid) break
          curParent = phyloHit.parent_taxid
          continue
        }
      }
      const p = (inPhylo ? getPhyloParentStmt.get(curParent) : getTaxaParentStmt.get(curParent)) as
        | { taxid: number; parent_taxid: number; name: string; rank: string }
        | undefined
      if (!p) break
      ancestors.unshift({ taxid: p.taxid, name: p.name, rank: p.rank })
      if (p.parent_taxid === p.taxid) break
      curParent = p.parent_taxid
    }
  } else {
    while (curParent && !visited.has(curParent)) {
      visited.add(curParent)
      const p = getTaxaParentStmt.get(curParent) as
        | { taxid: number; parent_taxid: number; name: string; rank: string }
        | undefined
      if (!p) break
      ancestors.unshift({ taxid: p.taxid, name: p.name, rank: p.rank })
      if (p.parent_taxid === p.taxid) break
      curParent = p.parent_taxid
    }
  }

  const phyloChildren = isPhylo
    ? (db
        .prepare(
          `SELECT p.taxid, p.parent_id AS parent_taxid, p.rank, p.name, p.species_count, p.total_species_count,
            p.age_mya, p.branch_length_mya,
            CASE
              WHEN (SELECT COUNT(*) FROM phylo_nodes c WHERE c.parent_id = p.taxid AND c.taxid != p.taxid) > 0
                THEN (SELECT COUNT(*) FROM phylo_nodes c WHERE c.parent_id = p.taxid AND c.taxid != p.taxid)
              WHEN p.taxid > 0 AND p.rank != 'species'
                THEN (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = p.taxid AND c.taxid != p.taxid)
              ELSE 0
            END AS child_count
           FROM phylo_nodes p
           WHERE p.parent_id = ? AND p.taxid != ?
           ORDER BY p.species_count DESC, p.name
           LIMIT 12`
        )
        .all(taxid, taxid) as TaxonNode[])
    : []

  const children =
    phyloChildren.length > 0 || taxid < 0
      ? phyloChildren
      : (db
          .prepare(
            `SELECT t.taxid, t.parent_taxid, t.rank, t.name, t.species_count, t.total_species_count,
              t.age_mya, t.branch_length_mya,
              (SELECT COUNT(*) FROM taxa_nodes c WHERE c.parent_taxid = t.taxid AND c.taxid != t.taxid) AS child_count
             FROM taxa_nodes t
             WHERE t.parent_taxid = ? AND t.taxid != ?
             ORDER BY t.species_count DESC, t.name
             LIMIT 12`
          )
          .all(taxid, taxid) as TaxonNode[])

  if (node.species_count === 0) {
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
      },
    }
  }

  const cladeCte =
    taxid === 1
      ? 'SELECT species_taxid FROM species'
      : taxid < 0
        ? `WITH RECURSIVE phylo_desc(tid) AS (
             SELECT ?
             UNION ALL
             SELECT p.taxid FROM phylo_nodes p JOIN phylo_desc d ON p.parent_id = d.tid WHERE p.taxid != d.tid
           ),
           clade(tid) AS (
             SELECT tid FROM phylo_desc WHERE tid > 0
             UNION ALL
             SELECT t.taxid FROM taxa_nodes t JOIN clade c ON t.parent_taxid = c.tid WHERE t.taxid != c.tid
           )
           SELECT tid FROM clade`
        : `WITH RECURSIVE clade(tid) AS (
             SELECT ?
             UNION ALL
             SELECT t.taxid FROM taxa_nodes t JOIN clade c ON t.parent_taxid = c.tid WHERE t.taxid != c.tid
           )
           SELECT tid FROM clade`
  const cladeParams = taxid === 1 ? [] : [taxid]

  const rows = db
    .prepare(
      `SELECT genome_size_bp, gc_percent, total_gene_count
       FROM species
       WHERE species_taxid IN (${cladeCte})`
    )
    .all(...cladeParams) as {
    genome_size_bp: number | null
    gc_percent: number | null
    total_gene_count: number | null
  }[]

  function medianOf(nums: number[]): number | null {
    if (!nums.length) return null
    nums.sort((a, b) => a - b)
    const mid = Math.floor(nums.length / 2)
    return nums.length % 2 === 1 ? nums[mid]! : (nums[mid - 1]! + nums[mid]!) / 2
  }

  const sizes = rows.map(r => r.genome_size_bp).filter((v): v is number => v != null && v > 0)
  const gcs = rows.map(r => r.gc_percent).filter((v): v is number => v != null)
  const genes = rows.map(r => r.total_gene_count).filter((v): v is number => v != null && v > 0)

  const minGenomeSizeBp = sizes.length ? Math.min(...sizes) : null
  const maxGenomeSizeBp = sizes.length ? Math.max(...sizes) : null
  const medSize = medianOf(sizes)
  const medGc = medianOf(gcs)
  const medGenes = medianOf(genes)

  const assemblyLevels = db
    .prepare(
      `SELECT COALESCE(assembly_level, 'Unknown') AS level, COUNT(*) AS count
       FROM species
       WHERE species_taxid IN (${cladeCte})
       GROUP BY level
       ORDER BY count DESC`
    )
    .all(...cladeParams) as { level: string; count: number }[]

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
    },
  }
})
