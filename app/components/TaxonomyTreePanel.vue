<script setup lang="ts">
import { useHoverPreviews } from '~/composables/useHoverPreviews'
import { hierarchy } from 'd3-hierarchy'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from '#imports'
import { refDebounced, useLocalStorage } from '@vueuse/core'
import TaxonomyBiomassFlow from '~/components/TaxonomyBiomassFlow.vue'
import TaxonomyPhylogram from '~/components/TaxonomyPhylogram.vue'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { useSelectedSpecies } from '~/composables/useSelectedSpecies'
import {
  MAJOR_TAXON_RANKS,
  useSpeciesSearch,
  useTreeNavTick,
  useTreeSimplified,
  useTreeViewMode,
  type TreeViewMode,
} from '~/composables/useSpeciesTree'
import { getBiomassByTaxid } from '~/utils/biomass'
import { TAXON_ICON_BY_TAXID as DOMAIN_ICON_BY_TAXID } from '~/utils/format'
import type { GeoSpanSelection, TaxonNode } from '#shared/types/genomes'

const hoverPreviews = useHoverPreviews()

const { getTaxa, getTaxaSearchPaths, getTaxonDetail } = useGenomesDb()

const search = useSpeciesSearch()
const treeNavTick = useTreeNavTick()
const debouncedSearch = refDebounced(search, 350)
const searchMatchTaxids = reactive(new Set<number>())
const selectedSpecies = useSelectedSpecies()
const treeScrollEl = ref<HTMLElement | null>(null)

const hoveredNode = ref<{
  data: TreeNodeData
  x: number
  y: number
} | null>(null)

function coveragePct(sequenced: number, totalKnown: number): number {
  if (totalKnown <= 0 || sequenced <= 0) return 0
  return Math.min(100, (sequenced / totalKnown) * 100)
}

function onNodeEnter(event: MouseEvent, data: TreeNodeData) {
  hoveredNode.value = {
    data,
    x: event.clientX + 14,
    y: event.clientY + 12,
  }
}

function onNodeMove(event: MouseEvent) {
  if (!hoveredNode.value) return
  hoveredNode.value = {
    ...hoveredNode.value,
    x: event.clientX + 14,
    y: event.clientY + 12,
  }
}

function onNodeLeave() {
  hoveredNode.value = null
}

function estimateNameWidthPx(n: { data: TreeNodeData }): number {
  return Math.ceil(n.data.name.length * 7.4)
}

const props = defineProps<{
  activeCladeTaxid: number | null
}>()

const emit = defineEmits<{
  'filter-clade': [payload: { taxid: number; name: string } | null]
  'select-species': [taxid: number]
  'select-taxon': [taxid: number]
  'select-geo': [span: GeoSpanSelection]
}>()

interface TreeNodeData {
  id: string
  taxid: number
  name: string
  rank: string
  species_count: number
  total_species_count: number
  child_count: number
  age_mya?: number | null
  branch_length_mya?: number | null
  biomass_gtc?: number | null
  wikipedia_id?: string | null
  isMoreNode?: boolean
  parentTaxid?: number
  remainingCount?: number
  children?: TreeNodeData[]
}

const INITIAL_LIMIT = 35
const PHYLO_EXTRA_LIMIT = 2
const MAJOR_RANKS = MAJOR_TAXON_RANKS
const simplified = useLocalStorage('tree-of-life-tree-simplified', true, { initOnMounted: true })
const sharedSimplified = useTreeSimplified()
watch(
  simplified,
  val => {
    sharedSimplified.value = val
  },
  { immediate: true }
)
const viewMode = useLocalStorage<TreeViewMode>('tree-of-life-tree-view-mode', 'phylo', {
  initOnMounted: true,
})
const sharedViewMode = useTreeViewMode()
watch(
  viewMode,
  mode => {
    sharedViewMode.value = mode
  },
  { immediate: true }
)
const isPhyloLike = computed(() => viewMode.value === 'phylo' || viewMode.value === 'biomass')
const panelWidth = useLocalStorage<number | null>('tree-of-life-tree-panel-width', null, {
  initOnMounted: true,
})
const asideEl = ref<HTMLElement | null>(null)
const isResizing = ref(false)

function stopResize() {
  if (!isResizing.value) return
  isResizing.value = false
  window.removeEventListener('pointermove', onResizeMove)
  window.removeEventListener('pointerup', stopResize)
  window.removeEventListener('pointercancel', stopResize)
}

function onResizeMove(event: PointerEvent) {
  if (!isResizing.value || !asideEl.value) return
  const rect = asideEl.value.getBoundingClientRect()
  const maxW = Math.max(520, Math.round(window.innerWidth * 0.65))
  const next = Math.round(Math.min(maxW, Math.max(220, event.clientX - rect.left)))
  panelWidth.value = next
}

function startResize(event: PointerEvent) {
  if (!asideEl.value) return
  isResizing.value = true
  onResizeMove(event)
  window.addEventListener('pointermove', onResizeMove)
  window.addEventListener('pointerup', stopResize)
  window.addEventListener('pointercancel', stopResize)
}

onBeforeUnmount(() => {
  stopResize()
})
const nodeMap = reactive(new Map<number, TaxonNode>())
const childrenCache = reactive(new Map<number, TaxonNode[]>())
const expanded = reactive(new Set<number>([1, 131567]))
const showAllChildren = reactive(new Set<number>())
const loadingNodes = reactive(new Set<number>())
const showcaseOnlyNodes = reactive(new Map<number, Set<number>>())
const rootLoaded = ref(false)

async function ensureChildren(taxid: number) {
  if (childrenCache.has(taxid) || loadingNodes.has(taxid)) return
  loadingNodes.add(taxid)
  try {
    const res = await getTaxa({
      parent_taxid: taxid,
      simplified: simplified.value,
      mode: isPhyloLike.value ? 'phylo' : 'taxonomy',
    })
    if (res.parent) {
      nodeMap.set(res.parent.taxid, res.parent)
    }
    for (const c of res.children) {
      nodeMap.set(c.taxid, c)
    }
    childrenCache.set(taxid, res.children)
  } finally {
    loadingNodes.delete(taxid)
  }
}

async function reloadTree() {
  childrenCache.clear()
  showAllChildren.clear()
  showcaseOnlyNodes.clear()
  expanded.clear()
  expanded.add(1)
  if (isPhyloLike.value) {
    expanded.add(2157)
    showcaseOnlyNodes.set(2157, new Set([simplified.value ? 2759 : -100001]))
    if (!simplified.value) {
      expanded.add(-100001)
      showcaseOnlyNodes.set(-100001, new Set([2759]))
      await Promise.all([ensureChildren(1), ensureChildren(2157), ensureChildren(-100001)])
    } else {
      await Promise.all([ensureChildren(1), ensureChildren(2157)])
    }
  } else {
    if (!simplified.value) expanded.add(131567)
    await Promise.all(
      simplified.value ? [ensureChildren(1)] : [ensureChildren(1), ensureChildren(131567)]
    )
  }
  rootLoaded.value = true
  if (search.value.trim()) {
    await expandForSearch(search.value.trim())
  } else if (selectedSpecies.value?.species_taxid) {
    await expandToTaxon(selectedSpecies.value.species_taxid, false)
  } else if (props.activeCladeTaxid != null) {
    await expandToTaxon(props.activeCladeTaxid, true)
  }
}

onMounted(async () => {
  await reloadTree()
})

watch([simplified, viewMode], () => {
  void reloadTree()
})

let searchSeq = 0
async function expandForSearch(q: string) {
  const seq = ++searchSeq
  if (!q) {
    searchMatchTaxids.clear()
    showAllChildren.clear()
    showcaseOnlyNodes.clear()
    expanded.clear()
    expanded.add(1)
    if (isPhyloLike.value) {
      expanded.add(2157)
      showcaseOnlyNodes.set(2157, new Set([simplified.value ? 2759 : -100001]))
      if (!simplified.value) {
        expanded.add(-100001)
        showcaseOnlyNodes.set(-100001, new Set([2759]))
      }
    } else if (!simplified.value) {
      expanded.add(131567)
    }
    return
  }

  try {
    const res = (await getTaxaSearchPaths({
      q,
      simplified: simplified.value,
      mode: isPhyloLike.value ? 'phylo' : 'taxonomy',
    })) as unknown as {
      expandTaxids: number[]
      matchTaxids?: number[]
      results?: { taxid: number }[]
    }
    if (seq !== searchSeq) return

    const matchTaxids = res.matchTaxids ?? res.results?.map(r => r.taxid) ?? []

    await Promise.all(res.expandTaxids.map(id => ensureChildren(id)))
    if (seq !== searchSeq) return

    // Retract all currently open nodes and expand only paths to search matches
    expanded.clear()
    showAllChildren.clear()
    searchMatchTaxids.clear()
    for (const id of matchTaxids) searchMatchTaxids.add(id)
    for (const id of res.expandTaxids) expanded.add(id)

    if (!isPhyloLike.value) {
      const importantSet = new Set([...res.expandTaxids, ...matchTaxids])
      for (const parentId of res.expandTaxids) {
        const kids = childrenCache.get(parentId) ?? []
        if (kids.slice(INITIAL_LIMIT).some(k => importantSet.has(k.taxid))) {
          showAllChildren.add(parentId)
        }
      }
    }
  } catch {
    // Ignore transient search error
  }
}

watch(debouncedSearch, next => {
  void expandForSearch(next.trim())
})

let selectSeq = 0
async function expandToTaxon(taxid: number, expandSelf: boolean) {
  const seq = ++selectSeq
  try {
    const detail = await getTaxonDetail({
      taxid,
      mode: isPhyloLike.value ? 'phylo' : 'taxonomy',
    })
    if (seq !== selectSeq) return

    const ancestorIds = detail.ancestors
      .filter(a => !simplified.value || a.taxid === 1 || MAJOR_RANKS.has(a.rank))
      .map(a => a.taxid)
    const toLoad = expandSelf ? [...ancestorIds, taxid] : ancestorIds
    await Promise.all(toLoad.map(id => ensureChildren(id)))
    if (seq !== selectSeq) return

    expanded.clear()
    showAllChildren.clear()
    showcaseOnlyNodes.clear()
    for (const id of ancestorIds) {
      expanded.add(id)
    }
    if (expandSelf) {
      expanded.add(taxid)
    }

    if (!isPhyloLike.value) {
      const pathSet = new Set([...ancestorIds, taxid])
      for (const parentId of ancestorIds) {
        const kids = childrenCache.get(parentId) ?? []
        if (kids.slice(INITIAL_LIMIT).some(k => pathSet.has(k.taxid))) {
          showAllChildren.add(parentId)
        }
      }
    }

    await nextTick()
    if (seq !== selectSeq || !treeScrollEl.value || !layout.value) return
    const targetNode = layout.value.nodes.find(n => n.data.taxid === taxid)
    if (targetNode) {
      const nodeY = targetNode.x + layout.value.offsetX
      const viewH = treeScrollEl.value.clientHeight
      treeScrollEl.value.scrollTo({
        top: Math.max(0, nodeY - viewH / 2),
        behavior: 'smooth',
      })
    }
  } catch {
    // Ignore transient fetch errors
  }
}

watch(
  () => selectedSpecies.value?.species_taxid ?? null,
  taxid => {
    if (!taxid) return
    void expandToTaxon(taxid, false)
  }
)

let skipNextCladeWatch = false

function findTreeParent(node: TreeNodeData | null, targetTaxid: number): TreeNodeData | null {
  if (!node?.children) return null
  for (const child of node.children) {
    if (child.taxid === targetTaxid) return node
    const found = findTreeParent(child, targetTaxid)
    if (found) {
      return found.taxid < 0 && node.taxid > 0 ? node : found
    }
  }
  return null
}

function collapseSubtree(taxid: number) {
  expanded.delete(taxid)
  const kids = childrenCache.get(taxid) ?? []
  for (const k of kids) {
    if (expanded.has(k.taxid)) {
      collapseSubtree(k.taxid)
    }
  }
}

watch([() => props.activeCladeTaxid, treeNavTick], ([taxid, tick], [, prevTick]) => {
  const fromNavClick = tick !== prevTick
  if (skipNextCladeWatch && !fromNavClick) {
    skipNextCladeWatch = false
    return
  }
  skipNextCladeWatch = false
  if (taxid === null) {
    if (!search.value.trim()) {
      showAllChildren.clear()
      expanded.clear()
      expanded.add(1)
      if (isPhyloLike.value) {
        expanded.add(2157)
        expanded.add(-100001)
      } else if (!simplified.value) {
        expanded.add(131567)
      }
    }
    return
  }
  void expandToTaxon(taxid, true)
})

// If a domain filter is active, check whether a top-level domain branch is active
function isDomainRootActive(taxid: number): boolean {
  return taxid === props.activeCladeTaxid
}

function isBranchMissingGenomes(node: TreeNodeData, ancestorGray = false): boolean {
  if (node.isMoreNode) return false
  if (node.species_count === 0) return true
  if (ancestorGray) return true
  return false
}

function buildTreeData(taxid: number, ancestorGray = false): TreeNodeData {
  const meta = nodeMap.get(taxid)
  const name = meta?.name ?? (taxid === 1 ? 'Tree of Life' : `Taxon ${taxid}`)
  const rank = meta?.rank ?? 'no rank'
  const speciesCount = meta?.species_count ?? 0
  const totalSpeciesCount = meta?.total_species_count ?? speciesCount
  const childCount = meta?.child_count ?? 0

  const node: TreeNodeData = {
    id: String(taxid),
    taxid,
    name: taxid === 1 ? 'Life' : taxid === 131567 ? 'Cellular organisms' : name,
    rank,
    species_count: speciesCount,
    total_species_count: totalSpeciesCount,
    child_count: childCount,
    age_mya: meta?.age_mya ?? null,
    branch_length_mya: meta?.branch_length_mya ?? null,
    biomass_gtc: meta?.biomass_gtc ?? null,
    wikipedia_id: meta?.wikipedia_id ?? null,
  }

  const selfGray = isBranchMissingGenomes(node, ancestorGray)

  if (expanded.has(taxid)) {
    const allKids = childrenCache.get(taxid) ?? []
    const showAll = showAllChildren.has(taxid)
    const showcaseSet = !showAll ? showcaseOnlyNodes.get(taxid) : undefined
    let visibleKids = allKids
    if (!showAll) {
      if (showcaseSet) {
        visibleKids = allKids.filter(k => showcaseSet.has(k.taxid))
      } else if (isPhyloLike.value) {
        const isImportant = (k: (typeof allKids)[number]) =>
          expanded.has(k.taxid) ||
          k.taxid === props.activeCladeTaxid ||
          k.taxid === selectedSpecies.value?.species_taxid ||
          searchMatchTaxids.has(k.taxid) ||
          (viewMode.value === 'biomass' &&
            (getBiomassByTaxid(k.taxid) != null || (k.biomass_gtc ?? 0) > 0))
        const extraCount = allKids.filter(k => !isImportant(k)).length
        if (extraCount <= 3) {
          visibleKids = allKids
        } else {
          let extraUsed = 0
          visibleKids = allKids.filter(k => {
            if (isImportant(k)) return true
            if (extraUsed < PHYLO_EXTRA_LIMIT) {
              extraUsed++
              return true
            }
            return false
          })
        }
      } else {
        visibleKids =
          allKids.length <= INITIAL_LIMIT + 1 ? allKids : allKids.slice(0, INITIAL_LIMIT)
      }
    }
    node.children = visibleKids.map(k => buildTreeData(k.taxid, selfGray))
    const hiddenCount = allKids.length - visibleKids.length
    if (!showAll && hiddenCount > 0) {
      node.children.push({
        id: `more-${taxid}`,
        taxid: -1000000 - Math.abs(taxid),
        name: `+${hiddenCount} more…`,
        rank: 'more',
        species_count: 0,
        total_species_count: 0,
        child_count: 0,
        isMoreNode: true,
        parentTaxid: taxid,
        remainingCount: hiddenCount,
      })
    }
  }
  return node
}

const rootTreeData = computed(() => (rootLoaded.value ? buildTreeData(1) : null))

const layout = computed(() => {
  if (!rootTreeData.value) return null
  const root = hierarchy<TreeNodeData>(rootTreeData.value)

  // Condensed file-tree / indented cladogram layout:
  // each node sits on its own row (26px) and indents 18px per depth level.
  const ROW_H = 26
  const INDENT = 18
  let rowIdx = 0
  const nodes: (typeof root & { x: number; y: number })[] = []
  root.eachBefore(n => {
    const positioned = n as typeof root & { x: number; y: number }
    positioned.x = rowIdx * ROW_H
    positioned.y = n.depth * INDENT
    nodes.push(positioned)
    rowIdx++
  })

  const links = root.links() as {
    source: typeof root & { x: number; y: number }
    target: typeof root & { x: number; y: number }
  }[]

  let maxRight = 0
  for (const n of nodes) {
    const hasBar = !n.data.isMoreNode && n.data.child_count > 0
    const barBonus = hasBar ? 40 : 0
    const iconBonus = DOMAIN_ICON_BY_TAXID[n.data.taxid] ? 20 : 0
    const rightEdge = n.y + estimateNameWidthPx(n) + 18 + iconBonus + barBonus
    if (rightEdge > maxRight) maxRight = rightEdge
  }

  const padTop = 16
  const padBottom = 16
  const padLeft = 14
  const padRight = 24
  const width = Math.max(220, maxRight + padLeft + padRight)
  const height = Math.max(120, Math.max(0, rowIdx - 1) * ROW_H + padTop + padBottom)

  return {
    width,
    height,
    offsetX: padTop,
    offsetY: padLeft,
    nodes,
    links,
  }
})

function linkPath(sx: number, sy: number, tx: number, ty: number) {
  const r = 8
  const startX = sx + 5.5
  const endY = ty - 5.5
  if (tx - startX <= r) {
    return `M ${sy} ${startX} V ${tx} H ${endY}`
  }
  return `M ${sy} ${startX} V ${tx - r} Q ${sy} ${tx} ${sy + r} ${tx} H ${endY}`
}

const SHOWCASE_EUKARYOTA_KINGDOMS = [33208, 4751, 33090, 2763] // Metazoa, Fungi, Viridiplantae, Rhodophyta

async function expandShowcaseEukaryota() {
  try {
    const details = await Promise.all(
      SHOWCASE_EUKARYOTA_KINGDOMS.map(id =>
        getTaxonDetail({
          taxid: id,
          mode: isPhyloLike.value ? 'phylo' : 'taxonomy',
        }).catch(() => null)
      )
    )
    const toExpand = new Set<number>()
    for (const detail of details) {
      if (!detail) continue
      const idx = detail.ancestors.findIndex(a => a.taxid === 2759)
      if (idx < 0) continue
      for (let i = idx; i < detail.ancestors.length; i++) {
        const anc = detail.ancestors[i]!
        if (
          !simplified.value ||
          isPhyloLike.value ||
          anc.taxid === 2759 ||
          MAJOR_RANKS.has(anc.rank)
        ) {
          toExpand.add(anc.taxid)
        }
      }
    }
    await Promise.all(Array.from(toExpand).map(id => ensureChildren(id)))
    for (const id of toExpand) {
      expanded.add(id)
    }
  } catch {
    // Ignore transient expansion error
  }
}

async function handleNodeClick(data: TreeNodeData, ancestorGray = false) {
  if (data.isMoreNode && data.parentTaxid) {
    showcaseOnlyNodes.delete(data.parentTaxid)
    showAllChildren.add(data.parentTaxid)
    return
  }

  const isLeaf = data.child_count === 0
  const grayed = isBranchMissingGenomes(data, ancestorGray)

  if (isLeaf) {
    if (!grayed && data.rank === 'species') {
      emit('select-species', data.taxid)
    } else {
      emit('select-taxon', data.taxid)
    }
    return
  }

  // Clicking Life always shows the 4 showcase domains (Bacteria, Viruses, Archaea, Eukaryota)
  if (data.taxid === 1) {
    expanded.clear()
    showAllChildren.clear()
    showcaseOnlyNodes.clear()
    expanded.add(1)
    if (isPhyloLike.value) {
      await ensureChildren(1)
      await ensureChildren(2157)
      expanded.add(2157)
      showcaseOnlyNodes.set(2157, new Set([simplified.value ? 2759 : -100001]))
      if (!simplified.value) {
        await ensureChildren(-100001)
        expanded.add(-100001)
        showcaseOnlyNodes.set(-100001, new Set([2759]))
      }
    } else {
      await ensureChildren(1)
      await ensureChildren(131567)
      expanded.add(131567)
    }
    if (props.activeCladeTaxid !== null) {
      skipNextCladeWatch = true
      emit('filter-clade', null)
      await nextTick()
    }
    emit('select-taxon', data.taxid)
    return
  }

  showcaseOnlyNodes.delete(data.taxid)

  const kids = childrenCache.get(data.taxid) ?? []
  const hasOpenDescendants = kids.some(k => expanded.has(k.taxid))

  // If deeper descendants are open under this node, retract them and keep this node open.
  // Otherwise toggle open/closed.
  if (expanded.has(data.taxid) && hasOpenDescendants) {
    for (const k of kids) {
      if (expanded.has(k.taxid)) {
        collapseSubtree(k.taxid)
      }
    }
    if (!grayed && data.taxid !== 1) {
      skipNextCladeWatch = true
      emit('filter-clade', { taxid: data.taxid, name: data.name })
      await nextTick()
    }
    emit('select-taxon', data.taxid)
    return
  }

  if (expanded.has(data.taxid)) {
    const parentNode = findTreeParent(rootTreeData.value, data.taxid)
    collapseSubtree(data.taxid)
    if (parentNode) {
      if (parentNode.taxid !== 1 && !isBranchMissingGenomes(parentNode)) {
        skipNextCladeWatch = true
        emit('filter-clade', { taxid: parentNode.taxid, name: parentNode.name })
        await nextTick()
      } else if (props.activeCladeTaxid !== null) {
        skipNextCladeWatch = true
        emit('filter-clade', null)
        await nextTick()
      }
      emit('select-taxon', parentNode.taxid)
    } else if (props.activeCladeTaxid !== null) {
      skipNextCladeWatch = true
      emit('filter-clade', null)
      await nextTick()
    }
    return
  } else {
    if (isPhyloLike.value && data.taxid === 2759 && !expanded.has(2157)) {
      await ensureChildren(2157)
      expanded.add(2157)
      showcaseOnlyNodes.set(2157, new Set([simplified.value ? 2759 : -100001]))
      if (!simplified.value) {
        await ensureChildren(-100001)
        expanded.add(-100001)
        showcaseOnlyNodes.set(-100001, new Set([2759]))
      }
    }
    await ensureChildren(data.taxid)
    expanded.add(data.taxid)
    if (data.taxid === 2759) {
      await expandShowcaseEukaryota()
    }
  }

  // Filter table if node has genomes and isn't grayed out
  if (!grayed && data.taxid !== 1) {
    skipNextCladeWatch = true
    emit('filter-clade', { taxid: data.taxid, name: data.name })
    await nextTick()
  } else if (data.taxid === 1 && props.activeCladeTaxid !== null) {
    skipNextCladeWatch = true
    emit('filter-clade', null)
    await nextTick()
  }
  emit('select-taxon', data.taxid)
}

async function handleDomainLegendClick(taxid: number, name: string) {
  if (isPhyloLike.value && taxid === 2759 && !expanded.has(2157)) {
    await ensureChildren(2157)
    expanded.add(2157)
    showcaseOnlyNodes.set(2157, new Set([simplified.value ? 2759 : -100001]))
    if (!simplified.value) {
      await ensureChildren(-100001)
      expanded.add(-100001)
      showcaseOnlyNodes.set(-100001, new Set([2759]))
    }
  }
  await ensureChildren(taxid)
  expanded.add(taxid)
  if (taxid === 2759) {
    await expandShowcaseEukaryota()
  }
  skipNextCladeWatch = true
  emit('filter-clade', { taxid, name })
  await nextTick()
  emit('select-taxon', taxid)
}

function isNodeGrayed(d: {
  data: TreeNodeData
  parent: { data: TreeNodeData; parent?: unknown } | null
}): boolean {
  let cur: { data: TreeNodeData; parent?: unknown } | null = d
  while (cur) {
    if (isBranchMissingGenomes(cur.data)) return true
    cur = (cur.parent as { data: TreeNodeData; parent?: unknown } | null) ?? null
  }
  return false
}
</script>

<template>
  <aside
    ref="asideEl"
    class="relative flex h-full shrink-0 flex-col overflow-hidden bg-theme-background"
    :class="[
      !isResizing ? 'transition-[min-width] duration-150' : '',
      panelWidth != null
        ? ''
        : isPhyloLike
          ? 'w-fit min-w-[440px] max-w-[48vw]'
          : 'w-fit min-w-[260px] max-w-[40vw]',
    ]"
    :style="panelWidth != null ? { width: `${panelWidth}px` } : undefined"
    aria-label="Taxonomy tree"
  >
    <div class="flex shrink-0 flex-col gap-2 px-3 pt-2.5 pb-2 text-xs">
      <div
        class="grid w-full grid-cols-2 rounded-lg border border-theme-border bg-theme-surface p-1 text-sm"
        role="group"
        aria-label="Tree visualization mode"
      >
        <button
          type="button"
          class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 transition-colors"
          :class="
            viewMode === 'phylo'
              ? 'bg-theme-background font-semibold text-theme-text shadow-xs'
              : 'text-theme-textmuted hover:text-theme-text'
          "
          title="Time-scaled rectangular phylogram (branch lengths in years/Ma)"
          @click="viewMode = 'phylo'"
        >
          <span class="i-mdi-family-tree size-4" aria-hidden="true" />
          Evolution
        </button>
        <button
          type="button"
          class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 transition-colors"
          :class="
            viewMode === 'biomass'
              ? 'bg-theme-background font-semibold text-theme-text shadow-xs'
              : 'text-theme-textmuted hover:text-theme-text'
          "
          title="Earth biomass flow view (edge width by Gt C; dashed for unknown biomass)"
          @click="viewMode = 'biomass'"
        >
          <span class="i-mdi-sprout-outline size-4" aria-hidden="true" />
          Biomass
        </button>
      </div>

      <div class="flex items-center justify-between gap-2 text-[11px] text-theme-textmuted">
        <div class="flex items-center gap-1.5">
          <div
            class="inline-flex rounded-md border border-theme-border bg-theme-surface p-0.5 text-[11px]"
            role="group"
            aria-label="Tree depth mode"
          >
            <button
              type="button"
              class="cursor-pointer rounded px-2 py-0.5 transition-colors"
              :class="
                simplified
                  ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                  : 'text-theme-textmuted hover:text-theme-text'
              "
              title="Show major ranks only (Domain → Kingdom → Phylum → Class → Order → Family → Genus → Species)"
              @click="simplified = true"
            >
              Simple
            </button>
            <button
              type="button"
              class="cursor-pointer rounded px-2 py-0.5 transition-colors"
              :class="
                !simplified
                  ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                  : 'text-theme-textmuted hover:text-theme-text'
              "
              title="Show full NCBI taxonomy including intermediate clades"
              @click="simplified = false"
            >
              Full
            </button>
          </div>
          <button
            type="button"
            class="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors"
            :class="
              viewMode === 'tree'
                ? 'border-theme-border bg-theme-background font-medium text-theme-text shadow-xs'
                : 'border-transparent text-theme-textmuted hover:border-theme-border hover:bg-theme-surface hover:text-theme-text'
            "
            title="Indented file-tree view"
            @click="viewMode = 'tree'"
          >
            <span class="i-mdi-file-tree-outline size-3" aria-hidden="true" />
            Tree
          </button>
        </div>
        <button
          v-if="activeCladeTaxid !== null"
          type="button"
          class="ml-auto cursor-pointer rounded px-1.5 py-0.5 font-medium text-[#2383e2] hover:bg-[#2383e2]/10 dark:text-[#4ea1f3]"
          @click="emit('filter-clade', null)"
        >
          Clear
        </button>
      </div>
    </div>

    <div class="shrink-0 px-3 pb-2">
      <div class="relative">
        <span
          class="i-carbon-search pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-theme-textmuted"
        />
        <input
          v-model="search"
          type="search"
          class="n-input pl-8 text-xs"
          placeholder="Search name, genus, accession…"
          aria-label="Search species"
        />
      </div>
    </div>

    <TaxonomyPhylogram
      v-if="viewMode === 'phylo'"
      :tree-data="rootTreeData"
      :active-clade-taxid="activeCladeTaxid"
      :selected-species-taxid="null"
      :search-match-taxids="searchMatchTaxids"
      :loading-nodes="loadingNodes"
      :expanded="expanded"
      @node-click="handleNodeClick"
      @domain-legend-click="handleDomainLegendClick"
      @select-geo="emit('select-geo', $event)"
    />

    <TaxonomyBiomassFlow
      v-else-if="viewMode === 'biomass'"
      :tree-data="rootTreeData"
      :active-clade-taxid="activeCladeTaxid"
      :selected-species-taxid="null"
      :search-match-taxids="searchMatchTaxids"
      :loading-nodes="loadingNodes"
      :expanded="expanded"
      @node-click="handleNodeClick"
      @domain-legend-click="handleDomainLegendClick"
    />

    <div
      v-else
      ref="treeScrollEl"
      class="relative flex min-h-0 flex-1 flex-col overflow-auto scrollbar-thin"
    >
      <div v-if="!layout" class="my-auto space-y-2 p-3">
        <div class="skeleton h-4 w-32" />
        <div class="skeleton ml-6 h-4 w-40" />
        <div class="skeleton ml-6 h-4 w-36" />
      </div>

      <svg
        v-else
        :width="layout.width"
        :height="layout.height"
        class="my-auto block shrink-0 select-none text-xs"
      >
        <g :transform="`translate(${layout.offsetY}, ${layout.offsetX})`">
          <!-- Links -->
          <path
            v-for="link in layout.links"
            :key="`${link.source.data.id}->${link.target.data.id}`"
            :d="linkPath(link.source.x, link.source.y, link.target.x, link.target.y)"
            fill="none"
            class="transition-colors"
            :class="
              isNodeGrayed(link.target)
                ? 'stroke-theme-border/50'
                : isDomainRootActive(link.target.data.taxid)
                  ? 'stroke-[#2383e2]'
                  : 'stroke-theme-border'
            "
            :stroke-width="isDomainRootActive(link.target.data.taxid) ? 1.75 : 1.25"
            :stroke-dasharray="isNodeGrayed(link.target) ? '3 2' : undefined"
          />

          <!-- Nodes -->
          <g
            v-for="node in layout.nodes"
            :key="node.data.id"
            :transform="`translate(${node.y}, ${node.x})`"
            class="cursor-pointer"
            :class="isNodeGrayed(node) ? 'opacity-45' : ''"
            @click="handleNodeClick(node.data, isNodeGrayed(node))"
            @mouseenter="onNodeEnter($event, node.data)"
            @mousemove="onNodeMove($event)"
            @mouseleave="onNodeLeave"
          >
            <circle
              :r="node.data.isMoreNode ? 4 : node.data.child_count === 0 ? 4.5 : 5.5"
              :class="[
                isDomainRootActive(node.data.taxid)
                  ? 'fill-[#2383e2] stroke-[#2383e2]'
                  : isNodeGrayed(node)
                    ? 'fill-theme-bg stroke-theme-textmuted'
                    : node.data.child_count > 0
                      ? expanded.has(node.data.taxid)
                        ? 'fill-theme-bg stroke-[#2383e2]'
                        : 'fill-[#2383e2]/20 stroke-[#2383e2]'
                      : 'fill-emerald-500 stroke-emerald-600',
              ]"
              stroke-width="1.75"
            />
            <foreignObject
              v-if="DOMAIN_ICON_BY_TAXID[node.data.taxid]"
              x="10"
              y="-8"
              width="16"
              height="16"
              class="pointer-events-none"
            >
              <span
                class="inline-block size-4"
                :class="[
                  DOMAIN_ICON_BY_TAXID[node.data.taxid],
                  isDomainRootActive(node.data.taxid)
                    ? 'text-[#2383e2] dark:text-[#4ea1f3]'
                    : 'text-theme-textmuted',
                ]"
                aria-hidden="true"
              />
            </foreignObject>
            <text
              :x="DOMAIN_ICON_BY_TAXID[node.data.taxid] ? 29 : 11"
              text-anchor="start"
              dy="0.32em"
              class="text-[13px]"
              :class="[
                node.data.isMoreNode
                  ? 'fill-[#2383e2] font-medium'
                  : isDomainRootActive(node.data.taxid) || searchMatchTaxids.has(node.data.taxid)
                    ? 'fill-[#2383e2] font-semibold dark:fill-[#4ea1f3]'
                    : node.data.rank === 'species'
                      ? 'fill-theme-text italic hover:fill-[#2383e2]'
                      : 'fill-theme-text font-medium hover:fill-[#2383e2]',
              ]"
            >
              {{ node.data.name }}
              <tspan v-if="loadingNodes.has(node.data.taxid)" class="fill-theme-textmuted">
                …
              </tspan>
            </text>
            <!-- Mini genome-coverage pill bar (sequenced / known NCBI species in clade) -->
            <g
              v-if="!node.data.isMoreNode && node.data.child_count > 0"
              :transform="`translate(${(DOMAIN_ICON_BY_TAXID[node.data.taxid] ? 29 : 11) + estimateNameWidthPx(node) + 6}, -3)`"
            >
              <rect
                width="30"
                height="6"
                rx="3"
                class="fill-[#e4e4e7] stroke-[#d4d4d8] dark:fill-white/15 dark:stroke-white/20"
                stroke-width="0.75"
              />
              <rect
                v-if="node.data.species_count > 0"
                :width="
                  Math.max(
                    2,
                    (coveragePct(node.data.species_count, node.data.total_species_count) / 100) * 30
                  )
                "
                height="6"
                rx="3"
                class="fill-[#6366f1]"
              />
            </g>
          </g>
        </g>
      </svg>
    </div>

    <!-- Hover stat & legend popup -->
    <Teleport to="body">
      <div
        v-if="hoverPreviews && hoveredNode && !hoveredNode.data.isMoreNode"
        class="pointer-events-none fixed z-50 w-60 rounded-lg border border-theme-border bg-theme-background/95 p-2.5 text-xs shadow-lg backdrop-blur"
        :style="{ left: `${hoveredNode.x}px`, top: `${hoveredNode.y}px` }"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="truncate font-semibold text-theme-text">
            {{ hoveredNode.data.name }}
          </span>
          <span
            class="shrink-0 rounded bg-theme-hover px-1.5 py-0.5 text-[10px] text-theme-textmuted"
          >
            {{ hoveredNode.data.rank !== 'no rank' ? hoveredNode.data.rank : 'clade' }}
          </span>
        </div>

        <div class="mt-2">
          <div class="flex items-center justify-between text-[11px]">
            <span class="text-theme-textmuted">Genome coverage</span>
            <span class="font-mono font-medium tabular-nums text-theme-text">
              {{ hoveredNode.data.species_count.toLocaleString() }} /
              {{ hoveredNode.data.total_species_count.toLocaleString() }}
              <span class="text-theme-textmuted">
                ({{
                  coveragePct(
                    hoveredNode.data.species_count,
                    hoveredNode.data.total_species_count
                  ).toFixed(1)
                }}%)
              </span>
            </span>
          </div>
          <div class="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15">
            <div
              v-if="hoveredNode.data.species_count > 0"
              class="h-full rounded-full bg-[#6366f1]"
              :style="{
                width: `${Math.max(
                  2,
                  coveragePct(hoveredNode.data.species_count, hoveredNode.data.total_species_count)
                )}%`,
              }"
            />
          </div>
        </div>

        <div
          class="mt-2 space-y-1 border-t border-theme-border pt-1.5 text-[10px] text-theme-textmuted"
        >
          <div class="flex items-center gap-1.5">
            <span class="inline-block h-1.5 w-3 rounded-full bg-[#6366f1]" />
            <span>Sequenced / known NCBI species in clade</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="inline-flex items-center gap-1">
              <span class="inline-block size-2 rounded-full bg-emerald-500" />
              Species
            </span>
            <span class="inline-flex items-center gap-1">
              <span class="inline-block size-2 rounded-full border border-theme-textmuted" />
              No genomes
            </span>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Right-edge resize handle -->
    <div
      class="group absolute inset-y-0 right-0 z-20 flex w-1.5 cursor-col-resize items-center justify-center hover:bg-[#2383e2]/20"
      :class="isResizing ? 'bg-[#2383e2]/30' : ''"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize taxonomy tree panel"
      title="Drag to resize · Double-click to reset"
      @pointerdown.prevent="startResize"
      @dblclick="panelWidth = null"
    >
      <div
        class="h-8 w-0.5 rounded-full bg-theme-border transition-colors group-hover:bg-[#2383e2]"
        :class="isResizing ? 'bg-[#2383e2]' : ''"
      />
    </div>
  </aside>
</template>
