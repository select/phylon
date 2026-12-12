<script setup lang="ts">
import { hierarchy, type HierarchyNode } from 'd3-hierarchy'
import { computed, nextTick, onBeforeUnmount, ref } from '#imports'
import { useElementSize, useLocalStorage } from '@vueuse/core'
import { useGlossary } from '~/composables/useGlossary'
import {
  formatGtC,
  getBiomassByTaxid,
  getBiomassReference,
  type BiomassNode,
  type BiomassScaleMode,
} from '~/utils/biomass'
import { TAXON_ICON_BY_TAXID, formatNumber } from '~/utils/format'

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
  // Compact phylogram-style X step: up to 108px for shallow trees, shrinking smoothly to 32px for deep trees
  const colStep =
    maxDepth > 0 ? Math.max(32, Math.min(108, Math.floor((rawW - PAD_L - PAD_R) / maxDepth))) : 0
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
      color: biomass?.color ?? getDomainColor(hNode),
      weight: biomass ? getScaledWeight(biomass.gtC, scaleMode.value) : 0,
      x: colX(hNode.depth),
      y: PAD_T,
      w: PILL_W,
      h: hasBiomass ? minRibbonH : UNKNOWN_PILL_H,
      labelX: 0,
      labelY: 0,
      labelSide: 'right',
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

  // Bottom-up minimum height for known-biomass branches
  const minKnownH = new Map<string, number>()
  for (let d = maxDepth; d >= 0; d--) {
    for (const fNode of nodesByDepth.get(d) ?? []) {
      if (!fNode.hasBiomass) {
        minKnownH.set(fNode.id, UNKNOWN_PILL_H)
        continue
      }
      const knownKids = fNode.children.filter(c => c.hasBiomass)
      if (knownKids.length === 0) {
        minKnownH.set(fNode.id, minRibbonH)
      } else {
        const sumMin = knownKids.reduce((s, k) => s + (minKnownH.get(k.id) ?? minRibbonH), 0)
        minKnownH.set(fNode.id, sumMin)
      }
    }
  }

  // Top-down exact flow conservation for known-biomass nodes
  const rootFlow = flowByHierarchy.get(rootH)!
  const rootAvailH = Math.max(BASE_ROOT_H, Math.floor((containerHeight.value || 460) - 96))
  if (rootFlow.hasBiomass) {
    rootFlow.h = Math.max(rootAvailH * 0.72, minKnownH.get(rootFlow.id) ?? minRibbonH)
  }

  const ribbonThicknessByTargetId = new Map<string, number>()
  for (let d = 0; d <= maxDepth; d++) {
    for (const parent of nodesByDepth.get(d) ?? []) {
      if (!parent.hasBiomass) continue
      const knownKids = parent.children.filter(c => c.hasBiomass)
      if (knownKids.length === 0) continue

      const kidMins = knownKids.map(k => minKnownH.get(k.id) ?? minRibbonH)
      const thicknesses = allocatePortHeights(knownKids, parent.h, kidMins)
      knownKids.forEach((kid, idx) => {
        const t = thicknesses[idx] ?? minRibbonH
        ribbonThicknessByTargetId.set(kid.id, t)
        kid.h = t
      })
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
      fNode.labelSide = 'right'
      fNode.labelX = fNode.x + fNode.w + 8
      fNode.labelY = fNode.y + fNode.h / 2
      cursorY += ownSlotH
      return { minY: top, maxY: top + ownSlotH }
    }

    if (kids.length === 1) {
      // Single child: reserve a clean row above if parent label could collide with child label
      const parentTop = cursorY
      if (!fNode.hasBiomass) {
        cursorY += LABEL_ROW_H
      }
      const childSpan = assignSubtreeY(kids[0]!)
      const spanH = childSpan.maxY - childSpan.minY
      if (fNode.hasBiomass && fNode.h >= LABEL_ROW_H) {
        fNode.y = childSpan.minY + (spanH - fNode.h) / 2
      } else {
        fNode.y = parentTop + (LABEL_ROW_H - fNode.h) / 2
      }
      fNode.labelSide = 'right'
      fNode.labelX = fNode.x + fNode.w + 8
      fNode.labelY = fNode.y + fNode.h / 2
      return {
        minY: Math.min(parentTop, childSpan.minY, fNode.y),
        maxY: Math.max(childSpan.maxY, fNode.y + fNode.h + NODE_GAP),
      }
    }

    // 2+ children: split upper & lower halves and reserve a center row for the parent pill/label
    // when the parent is compact (unknown biomass or short pill) so its label never touches kids
    const midIdx = Math.ceil(kids.length / 2)
    let minY = Infinity
    let maxY = -Infinity

    for (let i = 0; i < midIdx; i++) {
      const s = assignSubtreeY(kids[i]!)
      if (s.minY < minY) minY = s.minY
      if (s.maxY > maxY) maxY = s.maxY
    }

    const centerSlotTop = cursorY
    const needsCenterSlot = !fNode.hasBiomass || fNode.h < LABEL_ROW_H * 1.5
    if (needsCenterSlot) {
      cursorY += LABEL_ROW_H
    }

    for (let i = midIdx; i < kids.length; i++) {
      const s = assignSubtreeY(kids[i]!)
      if (s.minY < minY) minY = s.minY
      if (s.maxY > maxY) maxY = s.maxY
    }

    // If this node has known-biomass children, align the parent pill so the main trunk
    // flows straight horizontally into its largest/primary known child (and smaller upper
    // children curve gently upward), rather than offsetting for unknown-biomass leaves!
    const totalSpanH = maxY - minY
    const knownKids = kids.filter(k => k.hasBiomass)
    if (fNode.hasBiomass && knownKids.length === 1) {
      fNode.y = knownKids[0]!.y
    } else if (fNode.hasBiomass && knownKids.length > 1) {
      // Align bottom of parent pill with bottom of the last (largest) known child so the main
      // trunk flows straight and upper branches curve gently upwards
      const lastKnown = knownKids[knownKids.length - 1]!
      fNode.y = lastKnown.y + lastKnown.h - fNode.h
    } else if (needsCenterSlot) {
      fNode.y = centerSlotTop + (LABEL_ROW_H - fNode.h) / 2
    } else {
      fNode.y = minY + (totalSpanH - fNode.h) / 2
    }
    fNode.labelSide = 'right'
    fNode.labelX = fNode.x + fNode.w + 8
    fNode.labelY = fNode.y + fNode.h / 2

    return {
      minY: Math.min(minY, fNode.y),
      maxY: Math.max(maxY, fNode.y + fNode.h + NODE_GAP),
    }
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
    const knownKids = parent.children.filter(c => c.hasBiomass)
    const unknownKids = parent.children.filter(c => !c.hasBiomass)

    if (parent.hasBiomass && knownKids.length > 0) {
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
      const startY =
        parent.hasBiomass && knownKids.length > 0
          ? parent.y + parent.h - 2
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

const hoveredRefs = computed(() => {
  const b = hoveredFlowNode.value?.biomass
  if (!b) return []
  return b.refIds
    .map(id => getBiomassReference(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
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

function isLinkHighlighted(sourceId: string, targetId: string): boolean {
  if (highlightedIds.value.size === 0) return false
  return highlightedIds.value.has(sourceId) && highlightedIds.value.has(targetId)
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

          <g v-for="ribbon in layout.knownRibbons" :key="ribbon.id">
            <path
              :d="ribbon.d"
              :fill="ribbon.color"
              class="transition-[fill-opacity] duration-150"
              :fill-opacity="
                activeHighlightId && isLinkHighlighted(ribbon.source.id, ribbon.target.id)
                  ? 0.68
                  : 0.38
              "
            />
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
              class="transition-[stroke-opacity] duration-150"
              :stroke-opacity="
                activeHighlightId && isLinkHighlighted(link.source.id, link.target.id) ? 0.95 : 0.55
              "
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

        <!-- Vertical pills for known biomass; compact phylogram dots for unknown biomass -->
        <button
          v-for="item in layout.nodes"
          :key="item.id"
          type="button"
          class="absolute cursor-pointer transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent"
          :class="[
            item.hasBiomass ? 'rounded-[2px]' : 'rounded-full',
            hoveredNodeId === item.id ||
            activeCladeTaxid === item.data.taxid ||
            selectedSpeciesTaxid === item.data.taxid
              ? 'z-10 brightness-110'
              : 'hover:brightness-110',
          ]"
          :style="
            item.hasBiomass
              ? {
                  left: `${item.x}px`,
                  top: `${item.y}px`,
                  width: `${item.w}px`,
                  height: `${item.h}px`,
                  backgroundColor: item.color,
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
              : `${item.data.name}: unknown biomass`
          "
          @mouseenter="onNodeEnter(item.id, $event)"
          @mousemove="onHoverMove"
          @mouseleave="onHoverLeave"
          @click="emit('node-click', item.data, item.grayed)"
        />

        <!-- Phylo-tree style icon + label pills -->
        <button
          v-for="item in layout.nodes"
          :key="`label-${item.id}`"
          type="button"
          class="absolute inline-flex -translate-y-1/2 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent"
          :class="[
            item.labelSide === 'left' ? '-translate-x-full' : '',
            activeCladeTaxid === item.data.taxid ||
            selectedSpeciesTaxid === item.data.taxid ||
            searchMatchTaxids.has(item.data.taxid)
              ? 'z-20 border-[#2383e2] bg-[#2383e2]/10 font-semibold text-[#2383e2] dark:text-[#4ea1f3]'
              : hoveredNodeId === item.id
                ? 'z-20 border-theme-text/40 bg-theme-surface shadow-sm'
                : item.hasBiomass
                  ? 'border-theme-border/80 bg-theme-background/90 backdrop-blur-xs hover:border-theme-text/30'
                  : 'border-dashed border-theme-border/70 bg-theme-background/85 text-theme-textmuted hover:border-theme-text/30 hover:text-theme-text',
          ]"
          :style="{
            left: `${item.labelX}px`,
            top: `${item.labelY}px`,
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
          <span v-if="item.biomass" class="font-semibold tabular-nums text-theme-text/90">
            {{ formatGtC(item.biomass.gtC) }}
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

    <!-- Floating tooltip -->
    <Teleport to="body">
      <div
        v-if="hoveredFlowNode"
        ref="tooltipEl"
        role="tooltip"
        class="pointer-events-none fixed left-0 top-0 z-50 w-[300px] rounded-lg border border-theme-border bg-theme-background/95 p-2.5 text-xs shadow-lg backdrop-blur-sm will-change-transform"
      >
        <div class="flex items-center gap-1.5">
          <span
            class="inline-block size-2.5 shrink-0 rounded-full"
            :style="{
              backgroundColor: hoveredFlowNode.hasBiomass ? hoveredFlowNode.color : 'transparent',
              border: hoveredFlowNode.hasBiomass
                ? undefined
                : `1.5px dashed ${hoveredFlowNode.color}`,
            }"
            aria-hidden="true"
          />
          <span class="truncate font-semibold text-theme-text">
            {{ hoveredFlowNode.data.name }}
          </span>
          <span
            v-if="hoveredFlowNode.data.rank && hoveredFlowNode.data.rank !== 'no rank'"
            class="ml-auto shrink-0 rounded bg-theme-surface px-1.5 py-0.5 text-[10px] text-theme-textmuted"
          >
            {{ hoveredFlowNode.data.rank }}
          </span>
        </div>

        <div
          v-if="hoveredFlowNode.biomass"
          class="mt-2 space-y-1.5 border-t border-theme-border/60 pt-2 text-[11px]"
        >
          <div class="flex items-baseline justify-between tabular-nums">
            <span class="font-semibold text-theme-text">
              {{ formatGtC(hoveredFlowNode.biomass.gtC) }}
            </span>
            <span class="text-theme-textmuted">
              {{ hoveredFlowNode.biomass.sharePct }}% of Earth ·
              {{ hoveredFlowNode.biomass.uncertaintyFold }}
            </span>
          </div>
          <p class="leading-relaxed text-theme-textmuted">
            {{ hoveredFlowNode.biomass.uncertaintyNote }}
          </p>
          <div v-if="hoveredRefs.length > 0" class="flex flex-wrap gap-1 pt-0.5">
            <span
              v-for="r in hoveredRefs"
              :key="r.id"
              class="rounded bg-theme-surface px-1.5 py-0.5 text-[10px] text-theme-textmuted"
            >
              {{ r.shortLabel }}
            </span>
          </div>
        </div>

        <div
          v-else
          class="mt-2 border-t border-theme-border/60 pt-2 text-[11px] text-theme-textmuted"
        >
          No global biomass estimate mapped to this taxon (dashed hairline).
          <template v-if="hoveredFlowNode.data.species_count > 0">
            {{ formatNumber(hoveredFlowNode.data.species_count) }} sequenced species.
          </template>
        </div>

        <div class="mt-1.5 text-[10px] text-theme-textmuted/80">
          Click to expand / filter species table
        </div>
      </div>
    </Teleport>
  </div>
</template>
