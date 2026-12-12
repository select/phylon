<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from '#imports'
import { useElementSize } from '@vueuse/core'
import {
  formatGtC,
  getBiomassReference,
  type BiomassNode,
  type BiomassScaleMode,
} from '~/utils/biomass'

const props = defineProps<{
  nodes: BiomassNode[]
  scaleMode: BiomassScaleMode
  focusRootId: string
  selectedNodeId: string | null
}>()

const emit = defineEmits<{
  'select-node': [id: string | null]
}>()

const COLUMN_TITLES: Record<number, string> = {
  0: 'Earth Total',
  1: 'Domains',
  2: 'Kingdoms & Habitats',
  3: 'Major Clades',
}

const PAD_L = 195
const PAD_R = 235
const PAD_T = 48
const PAD_B = 24
const PILL_W = 10
const NODE_GAP = 14
const LABEL_ROW_H = 24
const BASE_ROOT_H = 440
const TOOLTIP_W = 320

interface PositionedNode {
  node: BiomassNode
  displayCol: number
  x: number
  y: number
  w: number
  h: number
  weight: number
  labelX: number
  labelY: number
  labelSide: 'left' | 'right'
}

interface FlowRibbon {
  id: string
  source: PositionedNode
  target: PositionedNode
  color: string
  thickness: number
  d: string
  centerLineD: string
}

const scrollContainerEl = ref<HTMLElement | null>(null)
const { width: containerWidth } = useElementSize(scrollContainerEl)

const tooltipEl = ref<HTMLElement | null>(null)
const hoveredNodeId = ref<string | null>(null)
const hoveredRibbonId = ref<string | null>(null)

// Non-reactive pointer state for 60fps RAF-throttled tooltip positioning
let pendingMouse: { clientX: number; clientY: number } | null = null
let hoverRafId: number | null = null
let lastPointer = { x: 0, y: 0 }

function getScaledWeight(gtC: number, mode: BiomassScaleMode): number {
  const safe = Math.max(0.0001, gtC)
  if (mode === 'linear') return safe
  if (mode === 'sqrt') return Math.sqrt(safe)
  return Math.max(0.08, Math.log10(Math.max(0.001, gtC) / 0.001))
}

function formatSharePct(pct: number): string {
  if (pct >= 10) return `${pct.toFixed(1)}%`
  if (pct >= 1) return `${pct.toFixed(2).replace(/\.?0+$/, '')}%`
  if (pct >= 0.01) return `${pct.toFixed(3).replace(/\.?0+$/, '')}%`
  return `${pct.toFixed(4).replace(/\.?0+$/, '')}%`
}

function allocatePortHeights(
  children: PositionedNode[],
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

  // Water-filling floor: clamp items below their individual minHeight and redistribute remaining space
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
  const allById = new Map(props.nodes.map(n => [n.id, n]))

  let visibleNodes: BiomassNode[]
  const focusRoot = allById.get(props.focusRootId)
  if (focusRoot && props.focusRootId !== 'life') {
    const allowed = new Set<string>([focusRoot.id])
    const queue = [focusRoot.id]
    while (queue.length > 0) {
      const cur = queue.shift()
      if (!cur) continue
      for (const n of props.nodes) {
        if (n.parentId === cur && !allowed.has(n.id)) {
          allowed.add(n.id)
          queue.push(n.id)
        }
      }
    }
    visibleNodes = props.nodes.filter(n => allowed.has(n.id))
  } else {
    visibleNodes = props.nodes
  }

  if (visibleNodes.length === 0) {
    return null
  }

  const activeColumns = Array.from(new Set(visibleNodes.map(n => n.column))).sort((a, b) => a - b)
  const colCount = activeColumns.length
  const colToDisplay = new Map(activeColumns.map((col, idx) => [col, idx]))

  const rawContainerW = Math.floor(containerWidth.value || 960)
  const canvasW =
    rawContainerW < 768 ? Math.max(rawContainerW, colCount * 240) : Math.max(820, rawContainerW)

  const padL = colCount === 1 ? Math.floor(canvasW / 2) - 40 : PAD_L
  const padR = colCount === 1 ? 80 : PAD_R
  const spanW = Math.max(260, canvasW - padL - padR)
  const colStep = colCount > 1 ? Math.floor(spanW / (colCount - 1)) : 0
  const colX = (displayCol: number) => padL + displayCol * colStep

  const firstColNodes = visibleNodes.filter(n => n.column === activeColumns[0])
  const minRibbonH = props.scaleMode === 'linear' ? 4 : 6

  // Build positioned node stubs
  const positionedById = new Map<string, PositionedNode>()
  const childrenByParent = new Map<string, PositionedNode[]>()

  for (const node of visibleNodes) {
    const displayCol = colToDisplay.get(node.column) ?? 0
    const weight = getScaledWeight(node.gtC, props.scaleMode)
    const pNode: PositionedNode = {
      node,
      displayCol,
      x: colX(displayCol),
      y: PAD_T,
      w: PILL_W,
      h: minRibbonH,
      weight,
      labelX: 0,
      labelY: 0,
      labelSide: displayCol === 0 && colCount > 1 ? 'left' : 'right',
    }
    positionedById.set(node.id, pNode)
    if (node.parentId) {
      const list = childrenByParent.get(node.parentId) ?? []
      list.push(pNode)
      childrenByParent.set(node.parentId, list)
    }
  }

  // Bottom-up pass: compute minimum required height for every node so all descendants fit
  const minHeightById = new Map<string, number>()
  for (let cIdx = activeColumns.length - 1; cIdx >= 0; cIdx--) {
    const col = activeColumns[cIdx]!
    for (const node of visibleNodes.filter(n => n.column === col)) {
      const kids = childrenByParent.get(node.id)
      if (!kids || kids.length === 0) {
        minHeightById.set(node.id, minRibbonH)
      } else {
        const sumChildMins = kids.reduce(
          (s, k) => s + (minHeightById.get(k.node.id) ?? minRibbonH),
          0
        )
        minHeightById.set(node.id, sumChildMins)
      }
    }
  }

  // Top-down flow conservation pass:
  // Root starts at max(BASE_ROOT_H, sum of root mins), and EVERY parent's height is partitioned
  // exact-sum across its children -> incoming ribbon thickness === kid.h === sum(outgoing ribbons)!
  const rootMinTotal = firstColNodes.reduce(
    (s, n) => s + (minHeightById.get(n.id) ?? minRibbonH),
    0
  )
  const rootTotalH = Math.max(BASE_ROOT_H, rootMinTotal)
  const firstColPositioned = firstColNodes.map(n => positionedById.get(n.id)!).filter(Boolean)
  const firstColHeights = allocatePortHeights(
    firstColPositioned,
    rootTotalH,
    firstColPositioned.map(n => minHeightById.get(n.node.id) ?? minRibbonH)
  )
  firstColPositioned.forEach((p, idx) => {
    p.h = firstColHeights[idx] ?? minRibbonH
  })

  const ribbonThicknessByTargetId = new Map<string, number>()
  for (const col of activeColumns) {
    for (const node of visibleNodes.filter(n => n.column === col)) {
      const parent = positionedById.get(node.id)
      const kids = childrenByParent.get(node.id)
      if (!parent || !kids || kids.length === 0) continue
      const kidMins = kids.map(k => minHeightById.get(k.node.id) ?? minRibbonH)
      const thicknesses = allocatePortHeights(kids, parent.h, kidMins)
      kids.forEach((kid, idx) => {
        const t = thicknesses[idx] ?? minRibbonH
        ribbonThicknessByTargetId.set(kid.node.id, t)
        kid.h = t
      })
    }
  }

  // Compute each column's total stacked height so all columns center around the vertical middle
  const colStacks = activeColumns.map(col => {
    const colNodes = visibleNodes
      .filter(n => n.column === col)
      .map(n => positionedById.get(n.id)!)
      .filter(Boolean)

    // For columns with many compact leaf nodes (e.g. Animal clades), ensure enough label room
    const isLastCol = col === activeColumns[activeColumns.length - 1]
    const totalPillH = colNodes.reduce((sum, n) => sum + n.h, 0)
    const totalGapH = Math.max(0, colNodes.length - 1) * NODE_GAP
    const minLabelStackH = isLastCol ? colNodes.length * LABEL_ROW_H : 0
    const stackH = Math.max(totalPillH + totalGapH, minLabelStackH)
    return { col, colNodes, totalPillH, totalGapH, stackH }
  })

  const maxStackH = Math.max(BASE_ROOT_H, ...colStacks.map(s => s.stackH))
  const midY = PAD_T + maxStackH / 2
  const canvasH = Math.ceil(PAD_T + maxStackH + PAD_B)

  // Center every column vertically around midY so branches fan UP and DOWN symmetrically
  const positionedNodes: PositionedNode[] = []
  for (const stack of colStacks) {
    const { col, colNodes, totalPillH, totalGapH } = stack
    const isLastCol = col === activeColumns[activeColumns.length - 1]
    const usedH = totalPillH + totalGapH
    let cursorY = midY - usedH / 2

    for (const pNode of colNodes) {
      pNode.y = cursorY
      pNode.labelSide = pNode.displayCol === 0 && colCount > 1 ? 'left' : 'right'
      pNode.labelX = pNode.labelSide === 'left' ? pNode.x - 8 : pNode.x + pNode.w + 8
      pNode.labelY = pNode.y + pNode.h / 2
      positionedNodes.push(pNode)
      cursorY += pNode.h + NODE_GAP
    }

    // 1D collision-avoidance pass on labelY so tiny clades (e.g. Wild Birds) never overlap labels
    if (colNodes.length > 1) {
      const targetCenters = colNodes.map(n => n.y + n.h / 2)
      const adjusted = [...targetCenters]

      // Forward push down
      for (let i = 1; i < adjusted.length; i++) {
        const minAllowed = adjusted[i - 1]! + LABEL_ROW_H
        if (adjusted[i]! < minAllowed) {
          adjusted[i] = minAllowed
        }
      }

      // Re-center adjusted label group around original median/midY if it overflowed downward
      const firstAdj = adjusted[0]!
      const lastAdj = adjusted[adjusted.length - 1]!
      const adjCenter = (firstAdj + lastAdj) / 2
      const origCenter = (targetCenters[0]! + targetCenters[targetCenters.length - 1]!) / 2
      const shift = isLastCol ? origCenter - adjCenter : 0

      for (let i = 0; i < colNodes.length; i++) {
        const clamped = Math.max(
          PAD_T + 8,
          Math.min(canvasH - PAD_B - 8, (adjusted[i] ?? 0) + shift)
        )
        colNodes[i]!.labelY = clamped
      }

      // Final forward pass after clamping to guarantee zero overlap
      for (let i = 1; i < colNodes.length; i++) {
        const prev = colNodes[i - 1]!
        const cur = colNodes[i]!
        if (cur.labelY < prev.labelY + LABEL_ROW_H) {
          cur.labelY = prev.labelY + LABEL_ROW_H
        }
      }
    }
  }

  // Build continuous cubic-bezier ribbons flush with parent & child pill edges
  const ribbons: FlowRibbon[] = []
  for (const [parentId, kids] of childrenByParent.entries()) {
    const parent = positionedById.get(parentId)
    if (!parent) continue

    let exitCursorY = parent.y
    for (const kid of kids) {
      const thickness = ribbonThicknessByTargetId.get(kid.node.id) ?? minRibbonH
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

      ribbons.push({
        id: `${parent.node.id}->${kid.node.id}`,
        source: parent,
        target: kid,
        color: kid.node.color,
        thickness,
        d,
        centerLineD,
      })
    }
  }

  const headers = activeColumns.map((col, idx) => ({
    col,
    title: COLUMN_TITLES[col] ?? `Level ${col + 1}`,
    x: colX(idx),
  }))

  return {
    canvasW,
    canvasH,
    midY,
    headers,
    nodes: positionedNodes,
    nodeById: positionedById,
    ribbons,
  }
})

const activeHighlightId = computed(() => hoveredNodeId.value ?? props.selectedNodeId)

const highlightedIds = computed(() => {
  const id = activeHighlightId.value
  const set = new Set<string>()
  if (!id || !layout.value) return set

  const nodeById = layout.value.nodeById
  if (!nodeById.has(id)) return set

  set.add(id)

  let cur = nodeById.get(id)?.node
  while (cur?.parentId && nodeById.has(cur.parentId)) {
    if (set.has(cur.parentId)) break
    set.add(cur.parentId)
    cur = nodeById.get(cur.parentId)?.node
  }

  const queue = [id]
  while (queue.length > 0) {
    const nextId = queue.shift()
    if (!nextId) continue
    for (const pNode of layout.value.nodes) {
      if (pNode.node.parentId === nextId && !set.has(pNode.node.id)) {
        set.add(pNode.node.id)
        queue.push(pNode.node.id)
      }
    }
  }

  return set
})

const hoveredNode = computed(() => {
  if (!hoveredNodeId.value || !layout.value) return null
  return layout.value.nodeById.get(hoveredNodeId.value)?.node ?? null
})

const hoveredParentNode = computed(() => {
  const parentId = hoveredNode.value?.parentId
  if (!parentId || !layout.value) return null
  return layout.value.nodeById.get(parentId)?.node ?? null
})

const hoveredRefs = computed(() => {
  if (!hoveredNode.value) return []
  return hoveredNode.value.refIds
    .map(id => getBiomassReference(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
})

function applyTooltipTransform() {
  const el = tooltipEl.value
  if (!el) return
  const elH = el.offsetHeight || 220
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
  hoveredRibbonId.value = null
  if (hoveredNodeId.value !== nodeId) {
    hoveredNodeId.value = nodeId
    lastPointer = { x: event.clientX, y: event.clientY }
    void nextTick(applyTooltipTransform)
  } else {
    scheduleTooltipPosition(event)
  }
}

function onRibbonEnter(ribbon: FlowRibbon, event: MouseEvent) {
  hoveredRibbonId.value = ribbon.id
  if (hoveredNodeId.value !== ribbon.target.node.id) {
    hoveredNodeId.value = ribbon.target.node.id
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
  hoveredRibbonId.value = null
}

function onSelectNode(nodeId: string) {
  emit('select-node', props.selectedNodeId === nodeId ? null : nodeId)
}

function isRibbonHighlighted(ribbon: FlowRibbon): boolean {
  if (highlightedIds.value.size === 0) return false
  return (
    highlightedIds.value.has(ribbon.source.node.id) &&
    highlightedIds.value.has(ribbon.target.node.id)
  )
}

onBeforeUnmount(() => {
  if (hoverRafId != null) {
    cancelAnimationFrame(hoverRafId)
    hoverRafId = null
  }
})
</script>

<template>
  <div
    ref="scrollContainerEl"
    class="relative w-full overflow-x-auto overflow-y-hidden rounded-xl border border-theme-border bg-theme-background scrollbar-thin"
  >
    <div v-if="!layout" class="flex h-64 items-center justify-center text-sm text-theme-textmuted">
      No biomass nodes available for this filter.
    </div>

    <div
      v-else
      class="relative select-none"
      :style="{ width: `${layout.canvasW}px`, height: `${layout.canvasH}px` }"
    >
      <!-- Column header pills centered on each thin vertical node column -->
      <div
        v-for="header in layout.headers"
        :key="header.col"
        class="pointer-events-none absolute top-2.5 -translate-x-1/2"
        :style="{ left: `${header.x + PILL_W / 2}px` }"
      >
        <span
          class="inline-flex items-center whitespace-nowrap rounded-full border border-theme-border bg-theme-surface px-2.5 py-0.5 text-[11px] font-medium tracking-tight text-theme-textmuted"
        >
          {{ header.title }}
        </span>
      </div>

      <!-- Subtle vertical-center axis guideline -->
      <div
        class="pointer-events-none absolute inset-x-4 border-t border-dashed border-theme-border/45"
        :style="{ top: `${layout.midY}px` }"
      />

      <!-- SVG cubic-bezier flow ribbons + label leader ticks -->
      <svg
        :width="layout.canvasW"
        :height="layout.canvasH"
        class="pointer-events-none absolute inset-0 block"
      >
        <g v-for="ribbon in layout.ribbons" :key="ribbon.id">
          <path
            :d="ribbon.d"
            :fill="ribbon.color"
            class="transition-[fill-opacity] duration-150"
            :fill-opacity="
              activeHighlightId
                ? isRibbonHighlighted(ribbon) || hoveredRibbonId === ribbon.id
                  ? 0.72
                  : 0.1
                : 0.36
            "
          />
          <path
            :d="ribbon.centerLineD"
            fill="none"
            stroke="transparent"
            :stroke-width="Math.max(14, ribbon.thickness)"
            class="pointer-events-auto cursor-pointer"
            @mouseenter="onRibbonEnter(ribbon, $event)"
            @mousemove="onHoverMove"
            @mouseleave="onHoverLeave"
            @click="onSelectNode(ribbon.target.node.id)"
          />
        </g>

        <!-- Leader line when collision-avoidance shifts a tiny leaf label away from its pill -->
        <g v-for="item in layout.nodes" :key="`leader-${item.node.id}`">
          <path
            v-if="Math.abs(item.labelY - (item.y + item.h / 2)) > 2"
            :d="`M ${item.labelSide === 'left' ? item.x : item.x + item.w} ${item.y + item.h / 2} L ${item.labelX} ${item.labelY}`"
            fill="none"
            :stroke="item.node.color"
            stroke-width="1"
            :stroke-opacity="activeHighlightId && !highlightedIds.has(item.node.id) ? 0.15 : 0.45"
          />
        </g>
      </svg>

      <!-- Thin continuous vertical pill nodes -->
      <button
        v-for="item in layout.nodes"
        :key="item.node.id"
        type="button"
        class="absolute cursor-pointer rounded-[2px] transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent"
        :class="[
          selectedNodeId === item.node.id || hoveredNodeId === item.node.id
            ? 'z-10 brightness-110'
            : 'hover:brightness-110',
          activeHighlightId && !highlightedIds.has(item.node.id) ? 'opacity-35' : 'opacity-100',
        ]"
        :style="{
          left: `${item.x}px`,
          top: `${item.y}px`,
          width: `${item.w}px`,
          height: `${item.h}px`,
          backgroundColor: item.node.color,
          boxShadow:
            selectedNodeId === item.node.id
              ? `0 0 0 2px var(--color-theme-background, #fff), 0 0 0 4px ${item.node.color}`
              : undefined,
        }"
        :aria-label="`${item.node.label}: ${formatGtC(item.node.gtC)}`"
        @mouseenter="onNodeEnter(item.node.id, $event)"
        @mousemove="onHoverMove"
        @mouseleave="onHoverLeave"
        @click="onSelectNode(item.node.id)"
      />

      <!-- Phylo-tree style icon + label pills anchored to each thin vertical node -->
      <button
        v-for="item in layout.nodes"
        :key="`label-${item.node.id}`"
        type="button"
        class="absolute inline-flex -translate-y-1/2 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent"
        :class="[
          item.labelSide === 'left' ? '-translate-x-full' : '',
          selectedNodeId === item.node.id || hoveredNodeId === item.node.id
            ? 'z-20 border-theme-text/45 bg-theme-surface shadow-sm'
            : 'border-theme-border/80 bg-theme-background/90 backdrop-blur-xs hover:border-theme-text/30 hover:bg-theme-surface/90',
          activeHighlightId && !highlightedIds.has(item.node.id) ? 'opacity-40' : 'opacity-100',
        ]"
        :style="{
          left: `${item.labelX}px`,
          top: `${item.labelY}px`,
        }"
        @mouseenter="onNodeEnter(item.node.id, $event)"
        @mousemove="onHoverMove"
        @mouseleave="onHoverLeave"
        @click="onSelectNode(item.node.id)"
      >
        <span
          class="inline-block size-3.5 shrink-0"
          :class="item.node.icon"
          :style="{ color: item.node.color }"
          aria-hidden="true"
        />
        <span class="font-medium text-theme-text">
          {{ item.node.shortLabel ?? item.node.label }}
        </span>
        <span class="font-semibold tabular-nums text-theme-text/90">
          {{ formatGtC(item.node.gtC) }}
        </span>
        <span class="text-[10.5px] tabular-nums text-theme-textmuted">
          {{ formatSharePct(item.node.sharePct) }}
        </span>
      </button>
    </div>

    <!-- Floating viewport-clamped tooltip -->
    <Teleport to="body">
      <div
        v-if="hoveredNode"
        ref="tooltipEl"
        role="tooltip"
        class="pointer-events-none fixed left-0 top-0 z-50 w-80 rounded-lg border border-theme-border bg-theme-background/95 p-3 text-xs shadow-lg backdrop-blur-sm will-change-transform"
      >
        <div class="flex items-center gap-1.5">
          <span
            class="inline-block size-2.5 shrink-0 rounded-full"
            :style="{ backgroundColor: hoveredNode.color }"
            aria-hidden="true"
          />
          <span
            class="inline-block size-3.5 shrink-0 text-theme-textmuted"
            :class="hoveredNode.icon"
            aria-hidden="true"
          />
          <span class="truncate font-semibold text-theme-text">
            {{ hoveredNode.label }}
          </span>
          <span
            class="ml-auto shrink-0 rounded bg-theme-surface px-1.5 py-0.5 text-[10px] font-medium text-theme-textmuted"
          >
            {{ hoveredNode.domain }}
          </span>
        </div>

        <div class="mt-2 grid grid-cols-3 gap-2 border-t border-theme-border/60 pt-2 tabular-nums">
          <div>
            <div class="text-[10px] text-theme-textmuted">Biomass</div>
            <div class="font-semibold text-theme-text">{{ formatGtC(hoveredNode.gtC) }}</div>
          </div>
          <div>
            <div class="text-[10px] text-theme-textmuted">% of Earth</div>
            <div class="font-semibold text-theme-text">
              {{ formatSharePct(hoveredNode.sharePct) }}
            </div>
          </div>
          <div>
            <div class="text-[10px] text-theme-textmuted">
              {{
                hoveredParentNode
                  ? `% of ${hoveredParentNode.shortLabel ?? hoveredParentNode.label}`
                  : '% of Parent'
              }}
            </div>
            <div class="font-semibold text-theme-text">
              {{ hoveredNode.parentId ? formatSharePct(hoveredNode.parentSharePct) : '100%' }}
            </div>
          </div>
        </div>

        <div class="mt-2 border-t border-theme-border/60 pt-2 text-[11px] leading-relaxed">
          <div class="flex items-center gap-1.5">
            <span class="font-medium text-theme-text">Uncertainty:</span>
            <span
              class="rounded bg-theme-surface px-1.5 py-0.5 font-mono text-[10px] text-theme-text"
            >
              {{ hoveredNode.uncertaintyFold }}
            </span>
          </div>
          <p class="mt-1 text-theme-textmuted">
            {{ hoveredNode.uncertaintyNote }}
          </p>
        </div>

        <div
          v-if="hoveredRefs.length > 0"
          class="mt-2 flex flex-wrap gap-1 border-t border-theme-border/60 pt-2"
        >
          <span
            v-for="refItem in hoveredRefs"
            :key="refItem.id"
            class="inline-flex items-center gap-1 rounded bg-theme-surface px-1.5 py-0.5 text-[10px] text-theme-textmuted"
          >
            <span class="i-mdi-book-open-page-variant-outline size-2.5" aria-hidden="true" />
            {{ refItem.shortLabel }}
          </span>
        </div>

        <div class="mt-2 text-[10px] text-theme-textmuted/80">
          {{
            selectedNodeId === hoveredNode.id
              ? 'Click to clear pinned flow path'
              : 'Click to pin ancestor & descendant flow'
          }}
        </div>
      </div>
    </Teleport>
  </div>
</template>
