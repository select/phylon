import Database from 'better-sqlite3'

interface TaxaRow {
  taxid: number
  parent_taxid: number
  rank: string | null
  name: string | null
  species_count: number
  total_species_count: number
  age_mya: number | null
  branch_length_mya: number | null
  age_source: string | null
}

interface NewickNode {
  id: string
  label: string
  ottId: number | null
  mrcaId: string | null
  cleanName: string
  children: NewickNode[]
  parent: NewickNode | null
}

interface PhyloNode {
  taxid: number
  parent_id: number
  name: string
  rank: string
  species_count: number
  total_species_count: number
  age_mya: number
  branch_length_mya: number
  source: string
  children: PhyloNode[]
}

const OTOL_BASE = 'https://api.opentreeoflife.org/v3'

const BACKBONE_TOP_RANKS = new Set([
  'domain',
  'acellular root',
  'superkingdom',
  'kingdom',
  'phylum',
])
const BACKBONE_MID_RANKS = new Set(['class', 'order'])

async function fetchJsonWithRetry(
  url: string,
  body: unknown,
  retries = 3
): Promise<{ ok: boolean; status: number; data: any }> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok || res.status === 400 || res.status === 404) {
        return { ok: res.ok, status: res.status, data }
      }
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 400 * (attempt + 1)))
      }
    } catch (err) {
      if (attempt === retries) throw err
      await new Promise(r => setTimeout(r, 400 * (attempt + 1)))
    }
  }
  return { ok: false, status: 500, data: {} }
}

function parseNewick(newick: string): NewickNode {
  let pos = 0
  const len = newick.length

  function parseLabel(): string {
    if (pos >= len) return ''
    if (newick[pos] === "'") {
      pos++
      let out = ''
      while (pos < len) {
        if (newick[pos] === "'") {
          if (newick[pos + 1] === "'") {
            out += "'"
            pos += 2
          } else {
            pos++
            break
          }
        } else {
          out += newick[pos++]
        }
      }
      return out
    }
    let out = ''
    while (pos < len && !',():;'.includes(newick[pos]!)) {
      out += newick[pos++]
    }
    return out
  }

  function skipBranchLength() {
    if (newick[pos] === ':') {
      pos++
      while (pos < len && !',();'.includes(newick[pos]!)) pos++
    }
  }

  let autoId = 0
  function makeNode(rawLabel: string, children: NewickNode[]): NewickNode {
    const id = `n${++autoId}`
    let ottId: number | null = null
    let mrcaId: string | null = null
    let cleanName = rawLabel.trim()

    const ottMatch = cleanName.match(/(?:_|\s|^)ott(\d+)$/)
    if (ottMatch) {
      ottId = Number(ottMatch[1])
      cleanName = cleanName.slice(0, ottMatch.index).replace(/_/g, ' ').trim()
    } else if (/^mrcaott\d+ott\d+$/.test(cleanName)) {
      mrcaId = cleanName
      cleanName = ''
    } else {
      cleanName = cleanName.replace(/_/g, ' ').trim()
    }

    // Strip parenthetical disambiguation from OToL labels like "Ciliophora (phylum in subkingdom SAR)"
    cleanName = cleanName
      .replace(/\s*\([^)]*(?:in |subkingdom|phylum|class|order|family|genus)[^)]*\)$/i, '')
      .trim()

    const node: NewickNode = {
      id,
      label: rawLabel,
      ottId,
      mrcaId,
      cleanName,
      children,
      parent: null,
    }
    for (const c of children) c.parent = node
    return node
  }

  function parseSubtree(): NewickNode {
    const children: NewickNode[] = []
    if (newick[pos] === '(') {
      pos++
      children.push(parseSubtree())
      while (newick[pos] === ',') {
        pos++
        children.push(parseSubtree())
      }
      if (newick[pos] === ')') pos++
    }
    const label = parseLabel()
    skipBranchLength()
    return makeNode(label, children)
  }

  return parseSubtree()
}

async function main() {
  const db = new Database('data/genomes.db')
  db.pragma('journal_mode = WAL')

  console.log('1. Loading taxa_nodes from data/genomes.db...')
  const allRows = db
    .prepare(
      `SELECT taxid, parent_taxid, rank, name, species_count, total_species_count, age_mya, branch_length_mya, age_source
       FROM taxa_nodes`
    )
    .all() as TaxaRow[]

  const taxaById = new Map<number, TaxaRow>()
  const childrenByParent = new Map<number, TaxaRow[]>()
  for (const r of allRows) {
    taxaById.set(r.taxid, r)
    if (r.parent_taxid !== r.taxid) {
      let arr = childrenByParent.get(r.parent_taxid)
      if (!arr) {
        arr = []
        childrenByParent.set(r.parent_taxid, arr)
      }
      arr.push(r)
    }
  }

  // Determine domain for every taxid
  const domainOf = new Map<number, number>()
  for (const r of allRows) {
    let cur: number | undefined = r.taxid
    const path: number[] = []
    let dom = 0
    while (cur != null && !domainOf.has(cur)) {
      if (cur === 2 || cur === 2157 || cur === 2759 || cur === 10239) {
        dom = cur
        break
      }
      path.push(cur)
      const row = taxaById.get(cur)
      if (!row || row.parent_taxid === cur) break
      cur = row.parent_taxid
    }
    if (cur != null && domainOf.has(cur)) dom = domainOf.get(cur)!
    if (dom) {
      for (const p of path) domainOf.set(p, dom)
      domainOf.set(r.taxid, dom)
    }
  }
  domainOf.set(2, 2)
  domainOf.set(2157, 2157)
  domainOf.set(2759, 2759)
  domainOf.set(10239, 10239)

  // Select target backbone clades
  const targetClades = allRows.filter(r => {
    if (
      r.taxid === 1 ||
      r.taxid === 2 ||
      r.taxid === 2157 ||
      r.taxid === 2759 ||
      r.taxid === 10239
    ) {
      return true
    }
    const rank = r.rank ?? ''
    if (BACKBONE_TOP_RANKS.has(rank) && r.species_count >= 1) return true
    if (BACKBONE_MID_RANKS.has(rank) && r.species_count >= 3) return true
    if (rank === 'family' && r.species_count >= 5) return true
    return false
  })

  const targetTaxids = new Set(targetClades.map(c => c.taxid))
  console.log(`   Selected ${targetClades.length} target backbone clades.`)

  // Partition cellular clades by domain (excluding domain roots themselves)
  const cellularCladesByDomain = new Map<number, TaxaRow[]>([
    [2, []],
    [2157, []],
    [2759, []],
  ])
  for (const c of targetClades) {
    if (
      c.taxid === 1 ||
      c.taxid === 2 ||
      c.taxid === 2157 ||
      c.taxid === 2759 ||
      c.taxid === 10239
    ) {
      continue
    }
    const dom = domainOf.get(c.taxid)
    if (dom === 2 || dom === 2157 || dom === 2759) {
      cellularCladesByDomain.get(dom)!.push(c)
    }
  }

  console.log(
    `   Cellular clades: Bacteria=${cellularCladesByDomain.get(2)!.length}, Archaea=${cellularCladesByDomain.get(2157)!.length}, Eukaryota=${cellularCladesByDomain.get(2759)!.length}`
  )

  // Step 2: Map cellular clades to OToL ott_ids via taxonomy/taxon_info
  console.log('2. Mapping cellular clades to Open Tree of Life OTT IDs...')
  const taxidToOtt = new Map<number, number>()
  const ottToTaxid = new Map<number, number>()
  const suppressedOrMissing: TaxaRow[] = []

  const allCellular = [
    ...cellularCladesByDomain.get(2)!,
    ...cellularCladesByDomain.get(2157)!,
    ...cellularCladesByDomain.get(2759)!,
  ]

  const CONCURRENCY = 20
  for (let i = 0; i < allCellular.length; i += CONCURRENCY) {
    const batch = allCellular.slice(i, i + CONCURRENCY)
    await Promise.all(
      batch.map(async c => {
        const res = await fetchJsonWithRetry(`${OTOL_BASE}/taxonomy/taxon_info`, {
          source_id: `ncbi:${c.taxid}`,
        })
        if (res.ok && res.data?.ott_id && !res.data.is_suppressed_from_synth) {
          taxidToOtt.set(c.taxid, res.data.ott_id)
          if (!ottToTaxid.has(res.data.ott_id)) {
            ottToTaxid.set(res.data.ott_id, c.taxid)
          }
        } else {
          suppressedOrMissing.push(c)
        }
      })
    )
    if ((i + CONCURRENCY) % 300 === 0 || i + CONCURRENCY >= allCellular.length) {
      console.log(
        `   taxon_info progress: ${Math.min(i + CONCURRENCY, allCellular.length)}/${allCellular.length} (direct OTT: ${taxidToOtt.size})`
      )
    }
  }

  // Helper to find a representative sequenced species under a clade
  function getRepSpecies(cladeTaxid: number, limit = 3): number[] {
    const reps: number[] = []
    const queue = [cladeTaxid]
    const seen = new Set<number>([cladeTaxid])
    while (queue.length > 0 && reps.length < limit * 4) {
      const cur = queue.shift()!
      const kids = childrenByParent.get(cur) ?? []
      for (const k of kids) {
        if (seen.has(k.taxid)) continue
        seen.add(k.taxid)
        if (k.rank === 'species' && k.species_count >= 1) {
          reps.push(k.taxid)
        } else if (k.species_count >= 1) {
          queue.push(k.taxid)
        }
      }
    }
    return reps.slice(0, limit)
  }

  // For any suppressed/missing leaf-most clade, find a proxy species OTT ID
  const proxyOttToTaxid = new Map<number, number>()
  const taxidHasTargetChild = new Set<number>()
  for (const c of allCellular) {
    let cur = c.parent_taxid
    while (cur && cur !== 1) {
      if (targetTaxids.has(cur)) {
        taxidHasTargetChild.add(cur)
        break
      }
      const p = taxaById.get(cur)
      if (!p || p.parent_taxid === cur) break
      cur = p.parent_taxid
    }
  }

  const needProxy = suppressedOrMissing.filter(c => !taxidHasTargetChild.has(c.taxid))
  console.log(
    `   Fetching proxy species OTT IDs for ${needProxy.length} suppressed/unmatched leaf clades...`
  )
  for (let i = 0; i < needProxy.length; i += CONCURRENCY) {
    const batch = needProxy.slice(i, i + CONCURRENCY)
    await Promise.all(
      batch.map(async c => {
        const reps = getRepSpecies(c.taxid, 3)
        for (const spTaxid of reps) {
          const res = await fetchJsonWithRetry(`${OTOL_BASE}/taxonomy/taxon_info`, {
            source_id: `ncbi:${spTaxid}`,
          })
          if (res.ok && res.data?.ott_id && !res.data.is_suppressed_from_synth) {
            proxyOttToTaxid.set(res.data.ott_id, c.taxid)
            break
          }
        }
      })
    )
  }
  console.log(`   Found ${proxyOttToTaxid.size} proxy species OTT IDs.`)

  // Step 3: Call induced_subtree per domain
  console.log('3. Fetching induced_subtree from Open Tree of Life per domain...')

  // Also map existing NCBI names in taxa_nodes for naming OToL internal nodes
  const ncbiByNameLower = new Map<string, TaxaRow>()
  for (const r of allRows) {
    if (r.name && !ncbiByNameLower.has(r.name.toLowerCase())) {
      ncbiByNameLower.set(r.name.toLowerCase(), r)
    }
  }

  let nextSyntheticTaxid = -100001
  const phyloMap = new Map<number, PhyloNode>()

  function getOrCreatePhyloNode(taxid: number, defaults: Partial<PhyloNode>): PhyloNode {
    let existing = phyloMap.get(taxid)
    if (existing) return existing
    const row = taxaById.get(taxid)
    existing = {
      taxid,
      parent_id: defaults.parent_id ?? 1,
      name: defaults.name ?? row?.name ?? `Clade ${taxid}`,
      rank: defaults.rank ?? row?.rank ?? 'clade',
      species_count: defaults.species_count ?? row?.species_count ?? 0,
      total_species_count: defaults.total_species_count ?? row?.total_species_count ?? 0,
      age_mya: defaults.age_mya ?? row?.age_mya ?? 0,
      branch_length_mya: 0,
      source: defaults.source ?? (taxid < 0 ? 'otol_synthetic' : 'otol'),
      children: [],
    }
    phyloMap.set(taxid, existing)
    return existing
  }

  // Root & 2-Domain structure
  const lifeNode = getOrCreatePhyloNode(1, {
    parent_id: 1,
    name: 'Life',
    rank: 'no rank',
    age_mya: 4200.0,
    source: 'backbone',
  })
  const bacteriaNode = getOrCreatePhyloNode(2, {
    parent_id: 1,
    name: 'Bacteria',
    rank: 'domain',
    age_mya: 3800.0,
    source: 'backbone',
  })
  const archaeaNode = getOrCreatePhyloNode(2157, {
    parent_id: 1,
    name: 'Archaea',
    rank: 'domain',
    age_mya: 3916.1794,
    source: 'timetree',
  })
  const asgardStemTaxid = nextSyntheticTaxid-- // -100001
  const asgardStemNode = getOrCreatePhyloNode(asgardStemTaxid, {
    parent_id: 2157,
    name: 'Asgard–Eukaryota (Eocyte)',
    rank: 'clade',
    age_mya: 2100.0,
    source: 'backbone_eocyte',
  })
  const eukaryotaNode = getOrCreatePhyloNode(2759, {
    parent_id: asgardStemTaxid,
    name: 'Eukaryota',
    rank: 'domain',
    age_mya: 1455.2615,
    source: 'timetree',
  })
  const virusesNode = getOrCreatePhyloNode(10239, {
    parent_id: 1,
    name: 'Viruses',
    rank: 'acellular root',
    age_mya: 3500.0,
    source: 'timetree',
  })

  async function resolveDomainTree(domainTaxid: number, domainRootPhylo: PhyloNode) {
    const clades = cellularCladesByDomain.get(domainTaxid)!
    const cladeSet = new Set(clades.map(c => c.taxid))
    let ottIds: number[] = []
    for (const c of clades) {
      const oid = taxidToOtt.get(c.taxid)
      if (oid) ottIds.push(oid)
    }
    for (const [pOtt, cTaxid] of proxyOttToTaxid.entries()) {
      if (cladeSet.has(cTaxid)) ottIds.push(pOtt)
    }
    ottIds = Array.from(new Set(ottIds))

    let subData: any = null
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await fetchJsonWithRetry(`${OTOL_BASE}/tree_of_life/induced_subtree`, {
        ott_ids: ottIds,
        label_format: 'name_and_id',
      })
      if (res.ok && res.data?.newick) {
        subData = res.data
        break
      }
      if (res.data?.unknown) {
        const bad = new Set(Object.keys(res.data.unknown).map(k => Number(k.replace('ott', ''))))
        console.log(
          `   Domain ${domainTaxid}: removing ${bad.size} pruned ott_ids (fetching proxies for pruned leaf clades)...`
        )
        ottIds = ottIds.filter(id => !bad.has(id))
        // For any leaf-most target clade whose direct ott_id was pruned, fetch a proxy species ott_id
        const prunedClades: number[] = []
        for (const badOtt of bad) {
          const tid = ottToTaxid.get(badOtt)
          if (tid != null && !taxidHasTargetChild.has(tid)) {
            prunedClades.push(tid)
          }
        }
        for (let i = 0; i < prunedClades.length; i += CONCURRENCY) {
          const batch = prunedClades.slice(i, i + CONCURRENCY)
          await Promise.all(
            batch.map(async tid => {
              const reps = getRepSpecies(tid, 3)
              for (const spTaxid of reps) {
                const info = await fetchJsonWithRetry(`${OTOL_BASE}/taxonomy/taxon_info`, {
                  source_id: `ncbi:${spTaxid}`,
                })
                if (
                  info.ok &&
                  info.data?.ott_id &&
                  !info.data.is_suppressed_from_synth &&
                  !bad.has(info.data.ott_id)
                ) {
                  proxyOttToTaxid.set(info.data.ott_id, tid)
                  ottIds.push(info.data.ott_id)
                  break
                }
              }
            })
          )
        }
        ottIds = Array.from(new Set(ottIds))
      } else {
        throw new Error(
          `induced_subtree failed for domain ${domainTaxid}: ${JSON.stringify(res.data)}`
        )
      }
    }
    if (!subData?.newick) {
      throw new Error(`No newick returned for domain ${domainTaxid}`)
    }

    console.log(
      `   Domain ${domainTaxid}: induced_subtree succeeded with ${ottIds.length} ott_ids, broken=${Object.keys(subData.broken || {}).length}`
    )

    const rootNewick = parseNewick(subData.newick)

    // Index Newick nodes by mrcaId and ottId for resolving `broken` clades
    const newickByMrca = new Map<string, NewickNode>()
    const newickByOtt = new Map<number, NewickNode>()
    function indexNewick(n: NewickNode) {
      if (n.mrcaId) newickByMrca.set(n.mrcaId, n)
      if (n.ottId != null) newickByOtt.set(n.ottId, n)
      for (const c of n.children) indexNewick(c)
    }
    indexNewick(rootNewick)

    // Assign taxid to Newick nodes that match our target clades or proxies
    const newickToTaxid = new Map<NewickNode, number>()
    const usedTaxids = new Set<number>([1, 2, 2157, 2759, 10239])

    function assignInitialTaxids(n: NewickNode) {
      if (n.ottId != null) {
        const direct = ottToTaxid.get(n.ottId)
        if (direct && cladeSet.has(direct) && !usedTaxids.has(direct)) {
          newickToTaxid.set(n, direct)
          usedTaxids.add(direct)
        } else {
          const proxy = proxyOttToTaxid.get(n.ottId)
          if (proxy && cladeSet.has(proxy) && !usedTaxids.has(proxy)) {
            newickToTaxid.set(n, proxy)
            usedTaxids.add(proxy)
          }
        }
      }
      for (const c of n.children) assignInitialTaxids(c)
    }
    assignInitialTaxids(rootNewick)

    // Also resolve `broken` clades onto their MRCA node in the Newick if that MRCA node is unassigned
    for (const [brokenKey, targetKey] of Object.entries(subData.broken || {})) {
      const brokenOtt = Number(brokenKey.replace('ott', ''))
      const tid = ottToTaxid.get(brokenOtt)
      if (!tid || !cladeSet.has(tid) || usedTaxids.has(tid)) continue
      const targetStr = String(targetKey)
      let targetNode: NewickNode | undefined
      if (targetStr.startsWith('mrca')) {
        targetNode = newickByMrca.get(targetStr)
      } else if (targetStr.startsWith('ott')) {
        targetNode = newickByOtt.get(Number(targetStr.replace('ott', '')))
      }
      if (targetNode && !newickToTaxid.has(targetNode)) {
        newickToTaxid.set(targetNode, tid)
        usedTaxids.add(tid)
      }
    }

    // Collapse unary chains (nodes with 1 child that don't have an assigned target taxid)
    function collapseUnary(n: NewickNode): NewickNode {
      n.children = n.children.map(collapseUnary)
      if (n.children.length === 1 && !newickToTaxid.has(n)) {
        const only = n.children[0]!
        // Preserve clean name if child is unnamed mrcaott and parent has a real name
        if (!only.cleanName && n.cleanName && !newickToTaxid.has(only)) {
          only.cleanName = n.cleanName
          only.ottId = n.ottId
        }
        return only
      }
      return n
    }
    const collapsedRoot = collapseUnary(rootNewick)

    // Helper to get a descriptive name for an internal node
    function getFirstLeafLabel(n: NewickNode): string {
      const tid = newickToTaxid.get(n)
      if (tid != null) {
        const row = taxaById.get(tid)
        if (row?.name) return row.name
      }
      if (n.children.length === 0) return n.cleanName || n.label || 'Clade'
      return getFirstLeafLabel(n.children[0]!)
    }
    function getLastLeafLabel(n: NewickNode): string {
      const tid = newickToTaxid.get(n)
      if (tid != null) {
        const row = taxaById.get(tid)
        if (row?.name) return row.name
      }
      if (n.children.length === 0) return n.cleanName || n.label || 'Clade'
      return getLastLeafLabel(n.children[n.children.length - 1]!)
    }

    // Build PhyloNode tree from collapsed Newick
    function buildPhyloFromNewick(n: NewickNode, parentPhylo: PhyloNode): void {
      let tid = newickToTaxid.get(n)
      if (tid == null && n.cleanName) {
        // Check if OToL named internal node matches an unused NCBI taxon in this domain
        const ncbiMatch = ncbiByNameLower.get(n.cleanName.toLowerCase())
        if (
          ncbiMatch &&
          domainOf.get(ncbiMatch.taxid) === domainTaxid &&
          !usedTaxids.has(ncbiMatch.taxid)
        ) {
          tid = ncbiMatch.taxid
          usedTaxids.add(tid)
        }
      }

      let pNode: PhyloNode
      if (tid != null) {
        pNode = getOrCreatePhyloNode(tid, {
          parent_id: parentPhylo.taxid,
          source: 'otol',
        })
      } else {
        const synthId = nextSyntheticTaxid--
        let name = n.cleanName
        if (!name) {
          const left = getFirstLeafLabel(n.children[0] ?? n)
          const right = getLastLeafLabel(n.children[n.children.length - 1] ?? n)
          name = left === right ? `Clade (${left})` : `Clade (${left}–${right})`
        }
        pNode = getOrCreatePhyloNode(synthId, {
          parent_id: parentPhylo.taxid,
          name,
          rank: 'clade',
          source: n.cleanName ? 'otol_clade' : 'otol_synthetic',
        })
      }

      pNode.parent_id = parentPhylo.taxid
      if (!parentPhylo.children.includes(pNode)) {
        parentPhylo.children.push(pNode)
      }

      for (const c of n.children) {
        buildPhyloFromNewick(c, pNode)
      }
    }

    // If collapsedRoot itself has no taxid and is just the domain wrapper, attach its children directly to domainRootPhylo
    if (!newickToTaxid.has(collapsedRoot) && collapsedRoot.children.length > 0) {
      for (const c of collapsedRoot.children) {
        buildPhyloFromNewick(c, domainRootPhylo)
      }
    } else {
      buildPhyloFromNewick(collapsedRoot, domainRootPhylo)
    }

    // Attach any remaining leaf-most target clades in this domain that were NOT placed in OToL
    // (Skip internal NCBI clades whose descendants are already placed in OToL, e.g. broken/paraphyletic ranks like Pseudomonadati/Bacillati)
    const unplacedLeafClades = clades.filter(
      c => !phyloMap.has(c.taxid) && !taxidHasTargetChild.has(c.taxid)
    )
    let unplacedCount = 0
    for (const c of unplacedLeafClades) {
      // Find nearest ancestor in taxa_nodes that IS in phyloMap
      let anc = c.parent_taxid
      while (anc && anc !== 1 && !phyloMap.has(anc)) {
        const row = taxaById.get(anc)
        if (!row || row.parent_taxid === anc) break
        anc = row.parent_taxid
      }
      const parentPhylo = phyloMap.get(anc) ?? domainRootPhylo
      const node = getOrCreatePhyloNode(c.taxid, {
        parent_id: parentPhylo.taxid,
        source: 'ncbi_fallback',
      })
      parentPhylo.children.push(node)
      unplacedCount++
    }
    console.log(
      `   Domain ${domainTaxid}: attached ${unplacedCount} unplaced leaf clades via NCBI parent fallback.`
    )
  }

  await resolveDomainTree(2, bacteriaNode)
  await resolveDomainTree(2157, archaeaNode)
  await resolveDomainTree(2759, eukaryotaNode)

  // Special handling: move Promethearchaeati (1935183) under Asgard–Eukaryota (-100001) if it is under Archaea
  const promethe = phyloMap.get(1935183)
  if (promethe && promethe.parent_id !== asgardStemTaxid) {
    const oldParent = phyloMap.get(promethe.parent_id)
    if (oldParent) {
      oldParent.children = oldParent.children.filter(c => c.taxid !== 1935183)
    }
    promethe.parent_id = asgardStemTaxid
    if (!asgardStemNode.children.includes(promethe)) {
      asgardStemNode.children.push(promethe)
    }
  }
  // Keep Asgard–Eukaryota stem at ~2100 Ma (clamp Promethearchaeati crown below 2100 Ma)
  if (promethe) {
    function clampSubtreeBelow(n: PhyloNode, maxAllowed: number) {
      if (n.age_mya >= maxAllowed) {
        n.age_mya = Number((maxAllowed * 0.9).toFixed(4))
      }
      for (const c of n.children) clampSubtreeBelow(c, n.age_mya)
    }
    clampSubtreeBelow(promethe, 2100.0)
  }

  // Link top-level 2-domain structure
  lifeNode.children.push(bacteriaNode, archaeaNode, virusesNode)
  if (!archaeaNode.children.includes(asgardStemNode)) {
    archaeaNode.children.push(asgardStemNode)
  }
  asgardStemNode.children.push(eukaryotaNode)

  // Step 4: Attach Viruses backbone from taxa_nodes
  const virusClades = targetClades.filter(c => domainOf.get(c.taxid) === 10239 && c.taxid !== 10239)
  for (const vc of virusClades) {
    let anc = vc.parent_taxid
    while (anc && anc !== 1 && anc !== 10239 && !targetTaxids.has(anc)) {
      const row = taxaById.get(anc)
      if (!row || row.parent_taxid === anc) break
      anc = row.parent_taxid
    }
    const parentPhylo = phyloMap.get(anc) ?? virusesNode
    const vNode = getOrCreatePhyloNode(vc.taxid, {
      parent_id: parentPhylo.taxid,
      source: 'ncbi_virus',
    })
    parentPhylo.children.push(vNode)
  }
  // Re-link any virus clades whose parent was created after them
  for (const vc of virusClades) {
    const node = phyloMap.get(vc.taxid)!
    let anc = vc.parent_taxid
    while (anc && anc !== 1 && anc !== 10239 && !phyloMap.has(anc)) {
      const row = taxaById.get(anc)
      if (!row || row.parent_taxid === anc) break
      anc = row.parent_taxid
    }
    const correctParent = phyloMap.get(anc) ?? virusesNode
    if (node.parent_id !== correctParent.taxid) {
      const oldP = phyloMap.get(node.parent_id)
      if (oldP) oldP.children = oldP.children.filter(c => c.taxid !== node.taxid)
      node.parent_id = correctParent.taxid
      if (!correctParent.children.includes(node)) correctParent.children.push(node)
    }
  }

  // Step 5: Compute species_count and total_species_count bottom-up for synthetic nodes
  console.log('4. Computing species_count and total_species_count...')
  function computeCounts(n: PhyloNode): { sp: number; tot: number } {
    if (n.children.length === 0) {
      return { sp: n.species_count, tot: n.total_species_count }
    }
    let sumSp = 0
    let sumTot = 0
    for (const c of n.children) {
      const res = computeCounts(c)
      sumSp += res.sp
      sumTot += res.tot
    }
    if (n.taxid < 0) {
      n.species_count = sumSp
      n.total_species_count = sumTot
    } else if (n.species_count === 0 && sumSp > 0) {
      n.species_count = sumSp
      n.total_species_count = Math.max(n.total_species_count, sumTot)
    }
    return { sp: n.species_count, tot: n.total_species_count }
  }
  computeCounts(lifeNode)

  // Step 6: Enforce strict ultrametric ages (parent.age_mya > child.age_mya for every internal edge)
  console.log('5. Enforcing strict ultrametric ages & computing branch_length_mya...')
  // Bottom-up: find max descendant age for every node
  const maxDescAge = new Map<number, number>()
  function computeMaxDescAge(n: PhyloNode): number {
    let maxChild = 0
    for (const c of n.children) {
      const ca = computeMaxDescAge(c)
      if (ca > maxChild) maxChild = ca
    }
    maxDescAge.set(n.taxid, maxChild)
    return Math.max(n.age_mya ?? 0, maxChild)
  }
  computeMaxDescAge(lifeNode)

  // Top-down: ensure parent.age_mya > child.age_mya, smoothly interpolating synthetic nodes
  function enforceAges(n: PhyloNode, parentAge: number | null) {
    if (parentAge !== null) {
      const maxChild = maxDescAge.get(n.taxid) ?? 0
      if (n.taxid < 0 && n.taxid !== asgardStemTaxid) {
        // Synthetic internal node: smoothly interpolate between parentAge and maxChild
        // Count longest chain of synthetic nodes down to a dated node
        let synthChainLen = 1
        let cur: PhyloNode = n
        while (cur.children.length > 0) {
          const oldestChild = cur.children.reduce((a, b) =>
            Math.max(a.age_mya, maxDescAge.get(a.taxid) ?? 0) >=
            Math.max(b.age_mya, maxDescAge.get(b.taxid) ?? 0)
              ? a
              : b
          )
          if (oldestChild.taxid < 0) {
            synthChainLen++
            cur = oldestChild
          } else {
            break
          }
        }
        const span = Math.max(0.01, parentAge - maxChild)
        n.age_mya = Number((maxChild + (span * synthChainLen) / (synthChainLen + 1)).toFixed(4))
      } else {
        // Real NCBI clade (or Asgard stem): preserve TimeTree age unless >= parentAge
        if (n.age_mya >= parentAge) {
          n.age_mya = Number(
            Math.max(maxChild + 0.01, parentAge - Math.min(10.0, parentAge * 0.02)).toFixed(4)
          )
          if (n.age_mya >= parentAge) {
            n.age_mya = Number(Math.max(0, parentAge - 0.01).toFixed(4))
          }
        }
        // If internal node has children and age_mya <= maxChild, ensure it's above maxChild if possible
        if (n.children.length > 0 && n.age_mya <= maxChild && maxChild < parentAge - 0.02) {
          n.age_mya = Number(((parentAge + maxChild) / 2).toFixed(4))
        }
      }
      n.branch_length_mya = Number(Math.max(0, parentAge - n.age_mya).toFixed(4))
    } else {
      n.branch_length_mya = 0.0
    }

    for (const c of n.children) {
      enforceAges(c, n.age_mya)
    }
  }
  enforceAges(lifeNode, null)

  // Verify strict ultrametricity
  let violations = 0
  function checkUltrametric(n: PhyloNode) {
    for (const c of n.children) {
      if (n.age_mya <= c.age_mya) {
        violations++
        // Final safety clamp if needed
        c.age_mya = Number(Math.max(0, n.age_mya - 0.001).toFixed(4))
        c.branch_length_mya = Number(Math.max(0, n.age_mya - c.age_mya).toFixed(4))
      }
      checkUltrametric(c)
    }
  }
  checkUltrametric(lifeNode)
  console.log(`   Ultrametricity check: ${violations} edge adjustments needed.`)

  // Step 7: Write phylo_nodes table to data/genomes.db
  console.log('6. Writing phylo_nodes table to data/genomes.db...')
  db.exec(`
    DROP TABLE IF EXISTS phylo_nodes;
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
      source TEXT
    );
    CREATE INDEX idx_phylo_parent ON phylo_nodes(parent_id);
    CREATE INDEX idx_phylo_taxid ON phylo_nodes(taxid);
  `)

  const insertStmt = db.prepare(`
    INSERT INTO phylo_nodes (id, taxid, parent_id, name, rank, species_count, total_species_count, age_mya, branch_length_mya, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const allNodes: PhyloNode[] = []
  const visited = new Set<number>()
  function collect(n: PhyloNode) {
    if (visited.has(n.taxid)) return
    visited.add(n.taxid)
    allNodes.push(n)
    for (const c of n.children) collect(c)
  }
  collect(lifeNode)

  const tx = db.transaction(() => {
    let rowId = 1
    for (const n of allNodes) {
      insertStmt.run(
        rowId++,
        n.taxid,
        n.parent_id,
        n.name,
        n.rank,
        n.species_count,
        n.total_species_count,
        n.age_mya,
        n.branch_length_mya,
        n.source
      )
    }
  })
  tx()

  const synthCount = allNodes.filter(n => n.taxid < 0).length
  console.log(
    `Done! Inserted ${allNodes.length} rows into phylo_nodes (${synthCount} synthetic internal nodes, ${allNodes.length - synthCount} NCBI clades).`
  )
  db.close()
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
