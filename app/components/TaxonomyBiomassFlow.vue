<script setup lang="ts">
import { hierarchy, type HierarchyNode } from 'd3-hierarchy'
import { computed, nextTick, onBeforeUnmount, ref } from '#imports'
import { useElementSize, useLocalStorage } from '@vueuse/core'
import { useGlossary } from '~/composables/useGlossary'
import {
  formatGtC,
  getBiomassByTaxid,
  type BiomassNode,
  type BiomassScaleMode,
} from '~/utils/biomass'
import { TAXON_ICON_BY_TAXID } from '~/utils/format'

export interface PhyloTreeNodeData {
  id: string
  taxid: number
  name: string
  rank: string
  species_count: number
  total_species_count: number
  child_count: number
  age_mya?: number | null
  branch_length_mya?: number | null
  isMoreNode?: boolean
  parentTaxid?: number
  remainingCount?: number
  children?: PhyloTreeNodeData[]
}

const props = defineProps<{
  treeData: PhyloTreeNodeData | null
  activeCladeTaxid: number | null
  selectedSpeciesTaxid?: number | null
  searchMatchTaxids: Set<number>
  loadingNodes: Set<number>
  expanded: Set<number>
}>()

const emit = defineEmits<{
  'node-click': [data: PhyloTreeNodeData, ancestorGray: boolean]
  'domain-legend-click': [taxid: number, name: string]
}>()

const { openGlossary } = useGlossary()

const scaleMode = useLocalStorage<BiomassScaleMode>('tree-of-life-biomass-scale', 'sqrt', {
  initOnMounted: true,
})

const DOMAIN_COLORS: Record<number, string> = {
  2: '#6366f1',
  2759: '#10b981',
  2157: '#f59e0b',
  10239: '#a855f7',
}

const DOMAIN_LEGEND = [
  { taxid: 2, name: 'Bacteria', color: DOMAIN_COLORS[2] },
  { taxid: 2759, name: 'Eukaryota', color: DOMAIN_COLORS[2759] },
  { taxid: 2157, name: 'Archaea', color: DOMAIN_COLORS[2157] },
  { taxid: 10239, name: 'Viruses', color: DOMAIN_COLORS[10239] },
]

const PAD_L = 16
const PAD_R = 148
const PAD_T = 20
const PAD_B = 20
const PILL_W = 8
const NODE_GAP = 8
const LABEL_ROW_H = 22
const BASE_ROOT_H = 340
const UNKNOWN_PILL_H = 8
const TOOLTIP_W = 300

interface FlowNode {
  id: string
  data: PhyloTreeNodeData
  depth: number
  parent: FlowNode | null
  children: FlowNode[]
  biomass: BiomassNode | null
  hasBiomass: boolean
  hasFlow: boolean
  projectedGtC: number
  color: string
  weight: number
  x: number
  y: number
  w: number
  h: number
  labelX: number
  labelY: number
  labelSide: 'left' | 'right'
  grayed: boolean
}

interface KnownRibbon {
  id: string
  source: FlowNode
  target: FlowNode
  color: string
  thickness: number
  d: string
  centerLineD: string
}

interface UnknownLink {
  id: string
  source: FlowNode
  target: FlowNode
  color: string
  d: string
}

const scrollEl = ref<HTMLElement | null>(null)
const { width: containerWidth, height: containerHeight } = useElementSize(scrollEl)

const tooltipEl = ref<HTMLElement | null>(null)
const hoveredNodeId = ref<string | null>(null)
let pendingMouse: { clientX: number; clientY: number } | null = null
let hoverRafId: number | null = null
let lastPointer = { x: 0, y: 0 }

function getScaledWeight(gtC: number, mode: BiomassScaleMode): number {
  const safe = Math.max(0.0001, gtC)
  if (mode === 'linear') return safe
  if (mode === 'sqrt') return Math.sqrt(safe)
  return Math.max(0.08, Math.log10(Math.max(0.001, gtC) / 0.001))
}

function getDomainColor(node: HierarchyNode<PhyloTreeNodeData>): string {
  const ownBiomass = getBiomassByTaxid(node.data.taxid)
  if (ownBiomass) return ownBiomass.color
  let cur: HierarchyNode<PhyloTreeNodeData> | null = node
  while (cur) {
    const dc = DOMAIN_COLORS[cur.data.taxid]
    if (dc) return dc
    cur = cur.parent
  }
  return '#64748b'
}

function allocatePortHeights(
  children: FlowNode[],
  availPortH: number,
  minHeights: number[]
): number[] {
  if (children.length === 0) return []
  const count = children.length
  const totalMin = minHeights.reduce((sum, m) => sum + m, 0)
  if (availPortH <= totalMin) {
    return [...minHeights]
  }

  const weights = children.map(c => c.weight)
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1
  const heights = weights.map(w => (w / totalWeight) * availPortH)

  const fixed = Array.from({ length: count }, () => false)
  let remainingH = availPortH
  let remainingWeight = totalWeight

  let changed = true
  while (changed) {
    changed = false
    for (let i = 0; i < count; i++) {
      if (fixed[i]) continue
      const floorH = minHeights[i] ?? 0
      const share = remainingWeight > 0 ? (weights[i]! / remainingWeight) * remainingH : floorH
      if (share < floorH) {
        heights[i] = floorH
        fixed[i] = true
        remainingH -= floorH
        remainingWeight -= weights[i]!
        changed = true
      }
    }
  }

  for (let i = 0; i < count; i++) {
    if (!fixed[i]) {
      const floorH = minHeights[i] ?? 0
      heights[i] = remainingWeight > 0 ? (weights[i]! / remainingWeight) * remainingH : floorH
    }
  }

  return heights
}

const layout = computed(() => {
  if (!props.treeData) return null
  const rootH = hierarchy<PhyloTreeNodeData>(props.treeData, d => d.children)
  const allHierarchyNodes = rootH.descendants()
  if (allHierarchyNodes.length === 0) return null

  const maxDepth = Math.max(0, ...allHierarchyNodes.map(n => n.depth))
  const rawW = Math.floor(containerWidth.value || 460)
  // Compact phylogram-style X step: up to 124px for shallow trees, shrinking smoothly to 32px for deep trees
  const colStep =
    maxDepth > 0 ? Math.max(32, Math.min(124, Math.floor((rawW - PAD_L - PAD_R) / maxDepth))) : 0
  const canvasW = Math.max(rawW, PAD_L + PAD_R + maxDepth * colStep)
  const colX = (depth: number) => PAD_L + depth * colStep

  const minRibbonH = scaleMode.value === 'linear' ? 4 : 6

  // Build FlowNode tree
  const flowByHierarchy = new Map<HierarchyNode<PhyloTreeNodeData>, FlowNode>()
  const flowById = new Map<string, FlowNode>()
  const nodesByDepth = new Map<number, FlowNode[]>()

  for (const hNode of allHierarchyNodes) {
    const biomass = hNode.data.isMoreNode ? null : (getBiomassByTaxid(hNode.data.taxid) ?? null)
    const hasBiomass = biomass != null
    const parentFlow = hNode.parent ? (flowByHierarchy.get(hNode.parent) ?? null) : null
    const grayed =
      !hNode.data.isMoreNode && hNode.data.species_count === 0 && hNode.data.total_species_count > 0

    const fNode: FlowNode = {
      id: hNode.data.id,
      data: hNode.data,
      depth: hNode.depth,
      parent: parentFlow,
      children: [],
      biomass,
      hasBiomass,
      hasFlow: hasBiomass,
      projectedGtC: biomass?.gtC ?? 0,
      color: biomass?.color ?? getDomainColor(hNode),
      weight: biomass ? getScaledWeight(biomass.gtC, scaleMode.value) : 0,
      x: colX(hNode.depth),
      y: PAD_T,
      w: PILL_W,
      h: hasBiomass ? minRibbonH : UNKNOWN_PILL_H,
      labelX: 0,
      labelY: 0,
      labelSide: hNode.depth === 0 || !hasBiomass ? 'right' : 'left',
      grayed,
    }

    flowByHierarchy.set(hNode, fNode)
    flowById.set(fNode.id, fNode)
    if (parentFlow) {
      parentFlow.children.push(fNode)
    }
    const colList = nodesByDepth.get(hNode.depth) ?? []
    colList.push(fNode)
    nodesByDepth.set(hNode.depth, colList)
  }

  // Bottom-up effective Gt C & minimum height:
  // 1. Direct biomass nodes propagate upward even through intermediate taxa without direct
  //    entries (e.g. Chordata -> Mammalia -> Primates -> Hominidae -> Homo -> Homo sapiens),
  //    so Sankey flow ribbons stay continuous from Life down to every known species/clade.
  // 2. In phylo mode, Eukaryota (468 Gt C) is a child of Archaea (domain 7 Gt C), so the
  //    Archaea clade carries 7 + 468 = 475 Gt C (leaving a 7 Gt C remainder step on Archaea).
  const effectiveGtCById = new Map<string, number>()
  const restGtCById = new Map<string, number>()
  const minKnownH = new Map<string, number>()

  for (let d = maxDepth; d >= 0; d--) {
    for (const fNode of nodesByDepth.get(d) ?? []) {
      const flowKids = fNode.children.filter(c => c.hasFlow)
      if (!fNode.hasBiomass && flowKids.length === 0) {
        fNode.hasFlow = false
        effectiveGtCById.set(fNode.id, 0)
        minKnownH.set(fNode.id, UNKNOWN_PILL_H)
        continue
      }

      fNode.hasFlow = true
      if (flowKids.length === 0 && fNode.biomass) {
        fNode.projectedGtC = fNode.biomass.gtC
        effectiveGtCById.set(fNode.id, fNode.biomass.gtC)
        minKnownH.set(fNode.id, minRibbonH)
      } else {
        const sumKidGtC = flowKids.reduce((s, k) => s + (effectiveGtCById.get(k.id) ?? 0), 0)
        const ownGtC = fNode.biomass?.gtC ?? 0
        const isInclusiveRemainder = fNode.hasBiomass && fNode.data.taxid === 2157
        const effGtC = fNode.hasBiomass
          ? isInclusiveRemainder
            ? ownGtC + sumKidGtC
            : Math.max(ownGtC, sumKidGtC)
          : sumKidGtC
        const restGtC = fNode.hasBiomass
          ? isInclusiveRemainder
            ? ownGtC
            : Math.max(0, effGtC - sumKidGtC)
          : 0

        fNode.projectedGtC = effGtC
        if (!fNode.hasBiomass && flowKids.length === 1) {
          fNode.color = flowKids[0]!.color
        }
        effectiveGtCById.set(fNode.id, effGtC)
        if (restGtC > 0.5) {
          restGtCById.set(fNode.id, restGtC)
        }
        const sumMin = flowKids.reduce((s, k) => s + (minKnownH.get(k.id) ?? minRibbonH), 0)
        minKnownH.set(fNode.id, sumMin + (restGtC > 0.5 ? minRibbonH : 0))
      }
    }
  }

  for (let d = 0; d <= maxDepth; d++) {
    for (const fNode of nodesByDepth.get(d) ?? []) {
      if (fNode.hasFlow) {
        fNode.weight = getScaledWeight(effectiveGtCById.get(fNode.id) ?? 0.0001, scaleMode.value)
        fNode.h = minRibbonH
      }
    }
  }

  // Top-down exact flow conservation for flow-carrying nodes (including remainder step)
  const rootFlow = flowByHierarchy.get(rootH)!
  const rootAvailH = Math.max(BASE_ROOT_H, Math.floor((containerHeight.value || 460) - 96))
  if (rootFlow.hasFlow) {
    rootFlow.h = Math.max(rootAvailH * 0.72, minKnownH.get(rootFlow.id) ?? minRibbonH)
  }

  const ribbonThicknessByTargetId = new Map<string, number>()
  const restThicknessByParentId = new Map<string, number>()
  for (let d = 0; d <= maxDepth; d++) {
    for (const parent of nodesByDepth.get(d) ?? []) {
      if (!parent.hasFlow) continue
      const knownKids = parent.children.filter(c => c.hasFlow)
      if (knownKids.length === 0) continue

      const restGtC = restGtCById.get(parent.id) ?? 0
      const hasRest = restGtC > 0.5
      if (hasRest) {
        const restDummy: FlowNode = {
          ...parent,
          id: `${parent.id}__rest`,
          weight: getScaledWeight(restGtC, scaleMode.value),
        }
        const items = [...knownKids, restDummy]
        const mins = [...knownKids.map(k => minKnownH.get(k.id) ?? minRibbonH), minRibbonH]
        const thicknesses = allocatePortHeights(items, parent.h, mins)
        knownKids.forEach((kid, idx) => {
          const t = thicknesses[idx] ?? minRibbonH
          ribbonThicknessByTargetId.set(kid.id, t)
          kid.h = t
        })
        restThicknessByParentId.set(parent.id, thicknesses[knownKids.length] ?? minRibbonH)
      } else {
        const kidMins = knownKids.map(k => minKnownH.get(k.id) ?? minRibbonH)
        const thicknesses = allocatePortHeights(knownKids, parent.h, kidMins)
        knownKids.forEach((kid, idx) => {
          const t = thicknesses[idx] ?? minRibbonH
          ribbonThicknessByTargetId.set(kid.id, t)
          kid.h = t
        })
      }
    }
  }

  // Post-order Y assignment (matching TaxonomyPhylogram.vue):
  // Every subtree gets its own non-overlapping vertical span, and internal nodes sit centered
  // between their upper & lower child subtrees so labels NEVER collide even on 100+ leaf clades!
  let cursorY = PAD_T

  function assignSubtreeY(fNode: FlowNode): { minY: number; maxY: number } {
    const kids = fNode.children
    const ownSlotH = Math.max(fNode.h + NODE_GAP, LABEL_ROW_H)

    if (kids.length === 0) {
      const top = cursorY
      fNode.y = top + (ownSlotH - fNode.h) / 2
      fNode.labelSide = fNode.depth === 0 || !fNode.hasFlow ? 'right' : 'left'
      fNode.labelX = fNode.labelSide === 'right' ? fNode.x + fNode.w + 6 : fNode.x + fNode.w
      fNode.labelY = fNode.y + fNode.h / 2
      cursorY = Math.max(cursorY + ownSlotH, fNode.y + fNode.h + NODE_GAP)
      return { minY: top, maxY: cursorY }
    }

    const knownKids = kids.filter(k => k.hasFlow)
    const unknownKids = kids.filter(k => !k.hasFlow)
    const startY = cursorY
    let minY = Infinity
    let maxY = -Infinity

    if (knownKids.length > 0) {
      // 1. Lay out known-biomass children first (top)
      for (const k of knownKids) {
        const s = assignSubtreeY(k)
        if (s.minY < minY) minY = s.minY
        if (s.maxY > maxY) maxY = s.maxY
      }

      // 2. Align parent pill cleanly with known-biomass children (+ remainder step at bottom)
      if (knownKids.length === 1) {
        fNode.y = knownKids[0]!.y
      } else {
        const restT = restThicknessByParentId.get(fNode.id) ?? 0
        const lastKnown = knownKids[knownKids.length - 1]!
        fNode.y = lastKnown.y + lastKnown.h + restT - fNode.h
      }
      if (fNode.y < startY) {
        const delta = startY - fNode.y
        const shiftSubtree = (n: FlowNode) => {
          n.y += delta
          n.labelY += delta
          for (const c of n.children) shiftSubtree(c)
        }
        for (const k of knownKids) shiftSubtree(k)
        fNode.y += delta
        minY += delta
        maxY += delta
        cursorY += delta
      }

      minY = Math.min(minY, fNode.y)
      maxY = Math.max(maxY, fNode.y + fNode.h + NODE_GAP)
      cursorY = Math.max(cursorY, fNode.y + fNode.h + NODE_GAP)

      // 3. Lay out unknown-biomass children cleanly BELOW the parent bar (like Screenshot 2)
      for (const k of unknownKids) {
        const s = assignSubtreeY(k)
        if (s.minY < minY) minY = s.minY
        if (s.maxY > maxY) maxY = s.maxY
      }
    } else {
      // Only unknown-biomass children (e.g. Bacteria): lay out children, center parent, advance cursorY
      for (const k of unknownKids) {
        const s = assignSubtreeY(k)
        if (s.minY < minY) minY = s.minY
        if (s.maxY > maxY) maxY = s.maxY
      }
      const totalSpanH = maxY - minY
      fNode.y = Math.max(startY, minY + (totalSpanH - fNode.h) / 2)
      minY = Math.min(minY, fNode.y)
      maxY = Math.max(maxY, fNode.y + fNode.h + NODE_GAP)
      cursorY = Math.max(cursorY, maxY)
    }

    fNode.labelSide = fNode.depth === 0 || !fNode.hasFlow ? 'right' : 'left'
    fNode.labelX = fNode.labelSide === 'right' ? fNode.x + fNode.w + 6 : fNode.x + fNode.w
    fNode.labelY = fNode.y + fNode.h / 2

    return { minY, maxY }
  }

  const rootSpan = assignSubtreeY(rootFlow)

  const allNodes: FlowNode[] = []
  function collectNodes(fNode: FlowNode) {
    allNodes.push(fNode)
    for (const kid of fNode.children) {
      collectNodes(kid)
    }
  }
  collectNodes(rootFlow)

  const availH = Math.max(BASE_ROOT_H, Math.floor((containerHeight.value || 460) - 96))
  const usedSpanH = rootSpan.maxY - rootSpan.minY
  if (usedSpanH < availH) {
    const centerShift = (availH - usedSpanH) / 2
    for (const n of allNodes) {
      n.y += centerShift
      n.labelY += centerShift
    }
  }

  const maxBottomY = Math.max(
    availH,
    ...allNodes.map(n => Math.max(n.y + n.h, n.labelY + LABEL_ROW_H / 2))
  )
  const canvasH = Math.ceil(maxBottomY + PAD_B)
  const effectiveMidY = rootFlow.y + rootFlow.h / 2

  // Build known-biomass flush cubic-bezier ribbons & unknown-biomass thin dashed hairlines
  const knownRibbons: KnownRibbon[] = []
  const unknownLinks: UnknownLink[] = []

  for (const parent of allNodes) {
    const knownKids = parent.children.filter(c => c.hasFlow)
    const unknownKids = parent.children.filter(c => !c.hasFlow)

    if (parent.hasFlow && knownKids.length > 0) {
      let exitCursorY = parent.y
      for (const kid of knownKids) {
        const thickness = ribbonThicknessByTargetId.get(kid.id) ?? minRibbonH
        const x0 = parent.x + parent.w
        const y0Top = exitCursorY
        const y0Bot = exitCursorY + thickness
        exitCursorY = y0Bot

        const x1 = kid.x
        const kidCenterY = kid.y + kid.h / 2
        const y1Top = kidCenterY - thickness / 2
        const y1Bot = kidCenterY + thickness / 2
        const midX = (x0 + x1) / 2

        const d = `M ${x0} ${y0Top} C ${midX} ${y0Top}, ${midX} ${y1Top}, ${x1} ${y1Top} L ${x1} ${y1Bot} C ${midX} ${y1Bot}, ${midX} ${y0Bot}, ${x0} ${y0Bot} Z`
        const y0Mid = (y0Top + y0Bot) / 2
        const centerLineD = `M ${x0} ${y0Mid} C ${midX} ${y0Mid}, ${midX} ${kidCenterY}, ${x1} ${kidCenterY}`

        knownRibbons.push({
          id: `${parent.id}->${kid.id}`,
          source: parent,
          target: kid,
          color: kid.color,
          thickness,
          d,
          centerLineD,
        })
      }
    }

    // Unknown-biomass children use crisp phylogram elbow edges (vertical drop + 4px rounded corner + horizontal)
    if (unknownKids.length > 0) {
      const restT = restThicknessByParentId.get(parent.id) ?? 0
      const startY =
        parent.hasBiomass && knownKids.length > 0
          ? parent.y + parent.h - Math.max(2, restT / 2)
          : parent.y + parent.h / 2
      const x0 = parent.x + parent.w / 2
      const cornerR = 4
      for (const kid of unknownKids) {
        const x1 = kid.x + kid.w / 2
        const y1 = kid.y + kid.h / 2
        const dy = y1 - startY
        let d: string
        if (Math.abs(dy) < 1) {
          d = `M ${x0} ${startY} L ${x1} ${y1}`
        } else {
          const signY = dy > 0 ? 1 : -1
          const r = Math.min(cornerR, Math.abs(dy) / 2, Math.max(0, (x1 - x0) / 2))
          d = `M ${x0} ${startY} L ${x0} ${y1 - signY * r} Q ${x0} ${y1} ${x0 + r} ${y1} L ${x1} ${y1}`
        }
        unknownLinks.push({
          id: `${parent.id}->${kid.id}`,
          source: parent,
          target: kid,
          color: kid.color,
          d,
        })
      }
    }
  }

  return {
    canvasW,
    canvasH,
    midY: effectiveMidY,
    nodes: allNodes,
    flowById,
    knownRibbons,
    unknownLinks,
  }
})

function getSubtreeBox(nodes: FlowNode[], taxid: number | null | undefined, canvasW: number) {
  if (taxid == null) return null
  const root = nodes.find(n => n.data.taxid === taxid)
  if (!root) return null

  let minY = root.y
  let maxY = root.y + root.h
  const queue: FlowNode[] = [root]
  while (queue.length > 0) {
    const cur = queue.shift()
    if (!cur) continue
    minY = Math.min(minY, cur.y, cur.labelY - LABEL_ROW_H / 2)
    maxY = Math.max(maxY, cur.y + cur.h, cur.labelY + LABEL_ROW_H / 2)
    for (const kid of cur.children) {
      queue.push(kid)
    }
  }

  const x = Math.max(2, root.x - 8)
  const y = Math.max(2, minY - 4)
  const width = Math.max(24, canvasW - x - 8)
  const height = Math.max(LABEL_ROW_H, maxY - minY + 8)
  return { x, y, width, height }
}

const activeCladeBox = computed(() => {
  if (!layout.value) return null
  return getSubtreeBox(layout.value.nodes, props.activeCladeTaxid, layout.value.canvasW)
})

const selectedSpeciesBox = computed(() => {
  if (!layout.value) return null
  return getSubtreeBox(layout.value.nodes, props.selectedSpeciesTaxid, layout.value.canvasW)
})

const hoveredSubtreeBox = computed(() => {
  if (!layout.value || !hoveredFlowNode.value) return null
  return getSubtreeBox(layout.value.nodes, hoveredFlowNode.value.data.taxid, layout.value.canvasW)
})

const activeHighlightId = computed(() => hoveredNodeId.value)

const highlightedIds = computed(() => {
  const id = activeHighlightId.value
  const set = new Set<string>()
  if (!id || !layout.value) return set
  const start = layout.value.flowById.get(id)
  if (!start) return set

  set.add(id)
  let cur = start.parent
  while (cur) {
    set.add(cur.id)
    cur = cur.parent
  }
  const queue = [start]
  while (queue.length > 0) {
    const next = queue.shift()
    if (!next) continue
    for (const kid of next.children) {
      if (!set.has(kid.id)) {
        set.add(kid.id)
        queue.push(kid)
      }
    }
  }
  return set
})

const hoveredFlowNode = computed(() => {
  if (!hoveredNodeId.value || !layout.value) return null
  return layout.value.flowById.get(hoveredNodeId.value) ?? null
})

function parseUncertaintyFold(foldStr: string): number {
  const m = foldStr.match(/([\d.]+)/)
  const val = m ? Number(m[1]) : 1
  return Number.isFinite(val) && val > 1 ? val : 1
}

const hoveredProgress = computed(() => {
  const b = hoveredFlowNode.value?.biomass
  if (!b) return null
  const fold = parseUncertaintyFold(b.uncertaintyFold)
  const pct = Math.min(100, Math.max(0, b.sharePct))
  const lowPct = Math.min(100, Math.max(0, pct / fold))
  const highPct = Math.min(100, Math.max(pct, pct * fold))
  return {
    pct,
    lowPct,
    highPct,
    fold,
    lowGtC: b.gtC / fold,
    highGtC: Math.min(550, b.gtC * fold),
  }
})

function applyTooltipTransform() {
  const el = tooltipEl.value
  if (!el) return
  const elH = el.offsetHeight || 180
  const maxX = window.innerWidth - TOOLTIP_W - 12
  const maxY = window.innerHeight - elH - 12
  const left =
    lastPointer.x + 16 + TOOLTIP_W <= window.innerWidth - 12
      ? lastPointer.x + 16
      : Math.max(12, lastPointer.x - TOOLTIP_W - 14)
  const top = Math.min(Math.max(12, lastPointer.y - 24), Math.max(12, maxY))
  el.style.transform = `translate3d(${Math.min(left, Math.max(12, maxX))}px, ${top}px, 0)`
}

function scheduleTooltipPosition(event: MouseEvent) {
  pendingMouse = { clientX: event.clientX, clientY: event.clientY }
  if (hoverRafId == null) {
    hoverRafId = requestAnimationFrame(() => {
      hoverRafId = null
      if (!pendingMouse) return
      lastPointer = { x: pendingMouse.clientX, y: pendingMouse.clientY }
      applyTooltipTransform()
    })
  }
}

function onNodeEnter(nodeId: string, event: MouseEvent) {
  if (hoveredNodeId.value !== nodeId) {
    hoveredNodeId.value = nodeId
    lastPointer = { x: event.clientX, y: event.clientY }
    void nextTick(applyTooltipTransform)
  } else {
    scheduleTooltipPosition(event)
  }
}

function onHoverMove(event: MouseEvent) {
  scheduleTooltipPosition(event)
}

function onHoverLeave() {
  pendingMouse = null
  if (hoverRafId != null) {
    cancelAnimationFrame(hoverRafId)
    hoverRafId = null
  }
  hoveredNodeId.value = null
}

function getNodeIcon(fNode: FlowNode): string | undefined {
  return fNode.biomass?.icon ?? TAXON_ICON_BY_TAXID[fNode.data.taxid]
}

onBeforeUnmount(() => {
  if (hoverRafId != null) {
    cancelAnimationFrame(hoverRafId)
    hoverRafId = null
  }
})
</script>

<template>
  <div class="relative flex min-h-0 flex-1 flex-col">
    <div ref="scrollEl" class="relative min-h-0 flex-1 overflow-auto scrollbar-thin">
      <div v-if="!layout" class="my-auto space-y-2 p-3">
        <div class="skeleton h-4 w-32" />
        <div class="skeleton ml-6 h-4 w-40" />
      </div>

      <div
        v-else
        class="relative select-none"
        :style="{ width: `${layout.canvasW}px`, height: `${layout.canvasH}px` }"
      >
        <!-- Subtle vertical center axis -->
        <div
          class="pointer-events-none absolute inset-x-3 border-t border-dashed border-theme-border/45"
          :style="{ top: `${layout.midY}px` }"
        />

        <!-- SVG ribbons (solid proportional for known biomass, thin dashed hairlines for unknown) -->
        <svg
          :width="layout.canvasW"
          :height="layout.canvasH"
          class="pointer-events-none absolute inset-0 block"
        >
          <!-- Active clade & selected species subtree highlight boxes (matching Phylogram) -->
          <rect
            v-if="activeCladeBox"
            :x="activeCladeBox.x"
            :y="activeCladeBox.y"
            :width="activeCladeBox.width"
            :height="activeCladeBox.height"
            rx="4"
            fill="#2383e2"
            fill-opacity="0.07"
            stroke="#2383e2"
            stroke-opacity="0.28"
            stroke-width="1"
          />
          <rect
            v-if="selectedSpeciesBox"
            :x="selectedSpeciesBox.x"
            :y="selectedSpeciesBox.y"
            :width="selectedSpeciesBox.width"
            :height="selectedSpeciesBox.height"
            rx="4"
            fill="#2383e2"
            fill-opacity="0.12"
            stroke="#2383e2"
            stroke-opacity="0.42"
            stroke-width="1"
          />

          <!-- Hover subtree box (matching Phylogram hover feel) -->
          <rect
            v-if="hoveredSubtreeBox"
            :x="hoveredSubtreeBox.x"
            :y="hoveredSubtreeBox.y"
            :width="hoveredSubtreeBox.width"
            :height="hoveredSubtreeBox.height"
            rx="4"
            fill="#2383e2"
            fill-opacity="0.05"
            stroke="#2383e2"
            stroke-opacity="0.22"
            stroke-width="1"
          />

          <g v-for="ribbon in layout.knownRibbons" :key="ribbon.id">
            <path :d="ribbon.d" :fill="ribbon.color" fill-opacity="0.38" />
            <path
              :d="ribbon.centerLineD"
              fill="none"
              stroke="transparent"
              :stroke-width="Math.max(12, ribbon.thickness)"
              class="pointer-events-auto cursor-pointer"
              @mouseenter="onNodeEnter(ribbon.target.id, $event)"
              @mousemove="onHoverMove"
              @mouseleave="onHoverLeave"
              @click="emit('node-click', ribbon.target.data, ribbon.target.grayed)"
            />
          </g>

          <!-- Phylogram-style elbow edges for taxa without global biomass estimates -->
          <g v-for="link in layout.unknownLinks" :key="link.id">
            <path
              :d="link.d"
              fill="none"
              :stroke="link.color"
              stroke-width="1.25"
              stroke-opacity="0.6"
            />
            <path
              :d="link.d"
              fill="none"
              stroke="transparent"
              stroke-width="12"
              class="pointer-events-auto cursor-pointer"
              @mouseenter="onNodeEnter(link.target.id, $event)"
              @mousemove="onHoverMove"
              @mouseleave="onHoverLeave"
              @click="emit('node-click', link.target.data, link.target.grayed)"
            />
          </g>

          <!-- Leader line when collision-avoidance shifts a label away from its pill -->
          <g v-for="item in layout.nodes" :key="`leader-${item.id}`">
            <path
              v-if="Math.abs(item.labelY - (item.y + item.h / 2)) > 2"
              :d="`M ${item.labelSide === 'left' ? item.x : item.x + item.w} ${item.y + item.h / 2} L ${item.labelX} ${item.labelY}`"
              fill="none"
              :stroke="item.color"
              stroke-width="1"
              :stroke-dasharray="item.hasBiomass ? undefined : '2 2'"
              :stroke-opacity="0.45"
            />
          </g>
        </svg>

        <!-- Vertical pills for flow-carrying nodes; compact phylogram dots for unknown biomass -->
        <button
          v-for="item in layout.nodes"
          :key="item.id"
          type="button"
          class="absolute cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent"
          :class="item.hasFlow ? 'rounded-[2px]' : 'rounded-full'"
          :style="
            item.hasFlow
              ? {
                  left: `${item.x}px`,
                  top: `${item.y}px`,
                  width: `${item.w}px`,
                  height: `${item.h}px`,
                  backgroundColor: item.color,
                  opacity: item.hasBiomass ? 1 : 0.65,
                }
              : {
                  left: `${item.x + item.w / 2 - 2.5}px`,
                  top: `${item.y + item.h / 2 - 2.5}px`,
                  width: '5px',
                  height: '5px',
                  backgroundColor: item.color,
                }
          "
          :aria-label="
            item.biomass
              ? `${item.data.name}: ${formatGtC(item.biomass.gtC)}`
              : item.hasFlow
                ? `${item.data.name}: at least ${formatGtC(item.projectedGtC)} (projected)`
                : `${item.data.name}: unknown biomass`
          "
          @mouseenter="onNodeEnter(item.id, $event)"
          @mousemove="onHoverMove"
          @mouseleave="onHoverLeave"
          @click="emit('node-click', item.data, item.grayed)"
        />

        <!-- Phylo-tree style icon + label pills (known-biomass & flow-projected labels get node-colored border) -->
        <button
          v-for="item in layout.nodes"
          :key="`label-${item.id}`"
          type="button"
          class="absolute inline-flex -translate-y-1/2 cursor-pointer items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent"
          :class="[
            item.labelSide === 'left' ? '-translate-x-full' : '',
            activeCladeTaxid === item.data.taxid ||
            selectedSpeciesTaxid === item.data.taxid ||
            searchMatchTaxids.has(item.data.taxid)
              ? 'z-20 border-[#2383e2]/60 bg-[#2383e2]/12 font-semibold text-[#2383e2] dark:text-[#4ea1f3]'
              : item.hasFlow
                ? 'bg-theme-background/85 text-theme-text backdrop-blur-[1px]'
                : 'border-transparent bg-theme-background/75 text-theme-text backdrop-blur-[1px]',
          ]"
          :style="{
            left: `${item.labelX}px`,
            top: `${item.labelY}px`,
            borderColor:
              item.hasFlow &&
              activeCladeTaxid !== item.data.taxid &&
              selectedSpeciesTaxid !== item.data.taxid &&
              !searchMatchTaxids.has(item.data.taxid)
                ? item.hasBiomass
                  ? `${item.color}88`
                  : `${item.color}55`
                : undefined,
            borderStyle: item.hasFlow && !item.hasBiomass ? 'dashed' : undefined,
          }"
          @mouseenter="onNodeEnter(item.id, $event)"
          @mousemove="onHoverMove"
          @mouseleave="onHoverLeave"
          @click="emit('node-click', item.data, item.grayed)"
        >
          <span
            v-if="getNodeIcon(item)"
            class="inline-block size-3 shrink-0"
            :class="getNodeIcon(item)"
            :style="{ color: item.hasBiomass ? item.color : undefined }"
            aria-hidden="true"
          />
          <span :class="item.data.isMoreNode ? 'text-[#2383e2] dark:text-[#4ea1f3]' : ''">
            {{ item.data.name }}
          </span>
          <span v-if="loadingNodes.has(item.data.taxid)" class="text-[10px] text-theme-textmuted">
            …
          </span>
        </button>
      </div>
    </div>

    <!-- Compact footer legend & scale toggle (matching Phylogram footer) -->
    <div
      class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-theme-border px-3 py-1.5 text-[10px] text-theme-textmuted"
    >
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="dom in DOMAIN_LEGEND"
          :key="dom.taxid"
          type="button"
          class="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 hover:bg-theme-hover"
          :class="
            activeCladeTaxid === dom.taxid ? 'bg-theme-hover font-semibold text-theme-text' : ''
          "
          @click="emit('domain-legend-click', dom.taxid, dom.name)"
        >
          <span class="size-2 rounded-full" :style="{ backgroundColor: dom.color }" />
          {{ dom.name }}
        </button>

        <span
          class="inline-flex items-center gap-1 pl-1"
          title="Dashed line = no global biomass estimate"
        >
          <span class="inline-block w-3 border-t border-dashed border-theme-textmuted" />
          No biomass data
        </span>
      </div>

      <div class="flex items-center gap-2">
        <div
          class="inline-flex rounded border border-theme-border bg-theme-surface p-0.5 text-[9.5px]"
          role="group"
          aria-label="Biomass width scale"
        >
          <button
            type="button"
            class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
            :class="
              scaleMode === 'sqrt'
                ? 'bg-theme-background font-medium text-theme-text shadow-2xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="scaleMode = 'sqrt'"
          >
            Sqrt
          </button>
          <button
            type="button"
            class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
            :class="
              scaleMode === 'linear'
                ? 'bg-theme-background font-medium text-theme-text shadow-2xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="scaleMode = 'linear'"
          >
            Linear
          </button>
          <button
            type="button"
            class="cursor-pointer rounded px-1.5 py-0.5 transition-colors"
            :class="
              scaleMode === 'log'
                ? 'bg-theme-background font-medium text-theme-text shadow-2xs'
                : 'text-theme-textmuted hover:text-theme-text'
            "
            @click="scaleMode = 'log'"
          >
            Log
          </button>
        </div>

        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-theme-textmuted hover:bg-theme-hover hover:text-theme-text"
          title="Open Biomass Breakdown & References in Glossary"
          @click="openGlossary('biomass')"
        >
          <span class="i-mdi-book-open-page-variant-outline size-3" aria-hidden="true" />
          Breakdown &amp; refs
        </button>
      </div>
    </div>

    <!-- Floating tooltip (only for known-biomass nodes, matching Phylogram tooltip style) -->
    <Teleport to="body">
      <div
        v-if="hoveredFlowNode?.hasBiomass && hoveredFlowNode.biomass && hoveredProgress"
        ref="tooltipEl"
        role="tooltip"
        class="pointer-events-none fixed left-0 top-0 z-50 w-72 rounded-lg border border-theme-border bg-theme-background/95 p-2.5 text-xs shadow-lg backdrop-blur-sm will-change-transform"
      >
        <div class="flex items-center gap-1.5">
          <span
            class="inline-block size-2.5 shrink-0 rounded-full"
            :style="{ backgroundColor: hoveredFlowNode.color }"
            aria-hidden="true"
          />
          <span class="truncate font-semibold text-theme-text">
            {{ hoveredFlowNode.data.name }}
          </span>
          <span
            v-if="hoveredFlowNode.data.rank && hoveredFlowNode.data.rank !== 'no rank'"
            class="ml-auto shrink-0 rounded bg-theme-surface px-1.5 py-0.5 text-[10px] capitalize text-theme-textmuted"
          >
            {{ hoveredFlowNode.data.rank }}
          </span>
        </div>

        <div class="mt-2 border-t border-theme-border/60 pt-2 text-[11px] tabular-nums">
          <div class="flex items-center justify-between gap-2">
            <span class="text-theme-textmuted">Earth biomass</span>
            <span class="font-mono font-medium tabular-nums text-theme-text">
              {{ formatGtC(hoveredFlowNode.biomass.gtC) }} / 550 Gt C
              <span class="text-theme-textmuted">({{ hoveredFlowNode.biomass.sharePct }}%)</span>
            </span>
          </div>

          <!-- Global vs node progress bar with uncertainty error bar -->
          <div class="relative mt-1.5 h-1.5 w-full rounded-full bg-[#e4e4e7] dark:bg-white/15">
            <div
              class="h-full rounded-full"
              :style="{
                width: `${Math.max(2, hoveredProgress.pct)}%`,
                backgroundColor: hoveredFlowNode.color,
              }"
            />
            <div
              v-if="hoveredProgress.fold > 1"
              class="absolute top-1/2 -translate-y-1/2"
              :style="{
                left: `${hoveredProgress.lowPct}%`,
                width: `${Math.max(1, hoveredProgress.highPct - hoveredProgress.lowPct)}%`,
              }"
            >
              <div class="relative h-px w-full bg-theme-text/80">
                <span class="absolute left-0 top-1/2 h-2 w-px -translate-y-1/2 bg-theme-text/80" />
                <span class="absolute right-0 top-1/2 h-2 w-px -translate-y-1/2 bg-theme-text/80" />
              </div>
            </div>
          </div>

          <div class="mt-1 flex items-center justify-between text-[10px] text-theme-textmuted">
            <span>{{ hoveredFlowNode.biomass.uncertaintyFold }} uncertainty</span>
            <span class="font-mono tabular-nums">
              {{ formatGtC(hoveredProgress.lowGtC) }} – {{ formatGtC(hoveredProgress.highGtC) }}
            </span>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
