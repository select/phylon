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

const PAD_X = 16
const PAD_T = 10
const PAD_B = 18
const HEADER_H = 38
const NODE_GAP = 10
const MIN_CARD_H = 52
const BASE_ROOT_H = 420
const TOOLTIP_W = 320

interface PositionedNode {
  node: BiomassNode
  displayCol: number
  x: number
  y: number
  w: number
  h: number
  weight: number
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
  minRibbonH: number
): number[] {
  if (children.length === 0) return []
  const count = children.length
  const totalMin = count * minRibbonH
  if (availPortH <= totalMin) {
    return children.map(() => minRibbonH)
  }

  const weights = children.map(c => c.weight)
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1
  const heights = weights.map(w => (w / totalWeight) * availPortH)

  // Water-filling floor: clamp items below minRibbonH and redistribute remaining space
  const fixed = Array.from({ length: count }, () => false)
  let remainingH = availPortH
  let remainingWeight = totalWeight

  let changed = true
  while (changed) {
    changed = false
    for (let i = 0; i < count; i++) {
      if (fixed[i]) continue
      const share = remainingWeight > 0 ? (weights[i]! / remainingWeight) * remainingH : minRibbonH
      if (share < minRibbonH) {
        heights[i] = minRibbonH
        fixed[i] = true
        remainingH -= minRibbonH
        remainingWeight -= weights[i]!
        changed = true
      }
    }
  }

  for (let i = 0; i < count; i++) {
    if (!fixed[i]) {
      heights[i] = remainingWeight > 0 ? (weights[i]! / remainingWeight) * remainingH : minRibbonH
    }
  }

  return heights
}

const layout = computed(() => {
  const allById = new Map(props.nodes.map(n => [n.id, n]))

  // Filter visible nodes when focused on a subtree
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
  const minCanvasW =
    rawContainerW < 768 ? Math.max(rawContainerW, colCount * 220) : Math.max(720, rawContainerW)
  const canvasW = minCanvasW
  const innerW = Math.max(300, canvasW - PAD_X * 2)

  const cardW =
    colCount === 1
      ? Math.min(280, innerW)
      : Math.max(150, Math.min(220, Math.floor((innerW * 0.56) / colCount)))
  const colGap =
    colCount > 1 ? Math.max(48, Math.floor((innerW - cardW * colCount) / (colCount - 1))) : 0

  const colX = (displayCol: number) => PAD_X + displayCol * (cardW + colGap)

  // Determine root reference weight for vertical scaling
  const firstColNodes = visibleNodes.filter(n => n.column === activeColumns[0])
  const rootWeightSum =
    firstColNodes.reduce((sum, n) => sum + getScaledWeight(n.gtC, props.scaleMode), 0) || 1

  const minRibbonH = props.scaleMode === 'linear' ? 1.5 : 2.5

  // Build positioned node stubs with initial heights
  const positionedById = new Map<string, PositionedNode>()
  const childrenByParent = new Map<string, PositionedNode[]>()

  for (const node of visibleNodes) {
    const displayCol = colToDisplay.get(node.column) ?? 0
    const weight = getScaledWeight(node.gtC, props.scaleMode)
    const scaledH = Math.round((weight / rootWeightSum) * BASE_ROOT_H)
    const pNode: PositionedNode = {
      node,
      displayCol,
      x: colX(displayCol),
      y: HEADER_H + PAD_T,
      w: cardW,
      h: Math.max(MIN_CARD_H, scaledH),
      weight,
    }
    positionedById.set(node.id, pNode)
    if (node.parentId) {
      const list = childrenByParent.get(node.parentId) ?? []
      list.push(pNode)
      childrenByParent.set(node.parentId, list)
    }
  }

  // Ensure every parent card is tall enough to hold all child exit ports
  for (const [parentId, kids] of childrenByParent.entries()) {
    const parent = positionedById.get(parentId)
    if (!parent) continue
    const minNeededH = Math.ceil(kids.length * minRibbonH + 14)
    if (parent.h < minNeededH) {
      parent.h = minNeededH
    }
  }

  // Allocate ribbon thicknesses and ensure child cards are at least as tall as their incoming ribbon
  const ribbonThicknessByTargetId = new Map<string, number>()
  for (const [parentId, kids] of childrenByParent.entries()) {
    const parent = positionedById.get(parentId)
    if (!parent) continue
    const availPortH = Math.max(kids.length * minRibbonH, parent.h - 14)
    const thicknesses = allocatePortHeights(kids, availPortH, minRibbonH)
    kids.forEach((kid, idx) => {
      const t = thicknesses[idx] ?? minRibbonH
      ribbonThicknessByTargetId.set(kid.node.id, t)
      if (kid.h < Math.ceil(t + 10)) {
        kid.h = Math.ceil(t + 10)
      }
    })
  }

  // Stack nodes vertically in each column
  let maxBottomY = HEADER_H + PAD_T + MIN_CARD_H
  const positionedNodes: PositionedNode[] = []

  for (const col of activeColumns) {
    const colNodes = visibleNodes
      .filter(n => n.column === col)
      .map(n => positionedById.get(n.id)!)
      .filter(Boolean)

    let cursorY = HEADER_H + PAD_T
    for (const pNode of colNodes) {
      pNode.y = cursorY
      positionedNodes.push(pNode)
      cursorY += pNode.h + NODE_GAP
    }
    const colBottom = cursorY - NODE_GAP
    if (colBottom > maxBottomY) {
      maxBottomY = colBottom
    }
  }

  const canvasH = maxBottomY + PAD_B

  // Build smooth cubic-bezier ribbons from parent exit ports to child entry ports
  const ribbons: FlowRibbon[] = []
  for (const [parentId, kids] of childrenByParent.entries()) {
    const parent = positionedById.get(parentId)
    if (!parent) continue

    const totalPortH = kids.reduce(
      (sum, k) => sum + (ribbonThicknessByTargetId.get(k.node.id) ?? minRibbonH),
      0
    )
    const portStartY = parent.y + 3 + Math.max(4, (parent.h - 3 - totalPortH) / 2)
    let exitCursorY = portStartY

    for (const kid of kids) {
      const thickness = ribbonThicknessByTargetId.get(kid.node.id) ?? minRibbonH
      const x0 = parent.x + parent.w
      const y0Top = exitCursorY
      const y0Bot = exitCursorY + thickness
      exitCursorY = y0Bot

      const x1 = kid.x
      const kidCenterY = kid.y + 3 + (kid.h - 3) / 2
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
    w: cardW,
  }))

  return {
    canvasW,
    canvasH,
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

  // Walk ancestors within visible nodes
  let cur = nodeById.get(id)?.node
  while (cur?.parentId && nodeById.has(cur.parentId)) {
    if (set.has(cur.parentId)) break
    set.add(cur.parentId)
    cur = nodeById.get(cur.parentId)?.node
  }

  // Walk descendants within visible nodes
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
      <!-- Column header pills -->
      <div
        v-for="header in layout.headers"
        :key="header.col"
        class="pointer-events-none absolute top-2.5 flex items-center"
        :style="{ left: `${header.x}px`, width: `${header.w}px` }"
      >
        <span
          class="inline-flex items-center rounded-full border border-theme-border bg-theme-surface px-2.5 py-0.5 text-[11px] font-medium tracking-tight text-theme-textmuted"
        >
          {{ header.title }}
        </span>
      </div>

      <!-- SVG cubic-bezier flow ribbons -->
      <svg
        :width="layout.canvasW"
        :height="layout.canvasH"
        class="pointer-events-none absolute inset-0 block"
      >
        <g v-for="ribbon in layout.ribbons" :key="ribbon.id">
          <!-- Visible proportional flow ribbon -->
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
          <!-- Invisible wider hit target for thin/hairline ribbons -->
          <path
            :d="ribbon.centerLineD"
            fill="none"
            stroke="transparent"
            :stroke-width="Math.max(12, ribbon.thickness)"
            class="pointer-events-auto cursor-pointer"
            @mouseenter="onRibbonEnter(ribbon, $event)"
            @mousemove="onHoverMove"
            @mouseleave="onHoverLeave"
            @click="onSelectNode(ribbon.target.node.id)"
          />
        </g>
      </svg>

      <!-- Crisp Goal-Flow node cards -->
      <button
        v-for="item in layout.nodes"
        :key="item.node.id"
        type="button"
        class="group absolute flex cursor-pointer flex-col justify-between overflow-hidden rounded-lg border bg-theme-background text-left transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent"
        :class="[
          selectedNodeId === item.node.id || hoveredNodeId === item.node.id
            ? 'z-10 border-theme-text/40 shadow-md'
            : 'border-theme-border shadow-2xs hover:border-theme-text/30',
          activeHighlightId && !highlightedIds.has(item.node.id) ? 'opacity-45' : 'opacity-100',
        ]"
        :style="{
          left: `${item.x}px`,
          top: `${item.y}px`,
          width: `${item.w}px`,
          height: `${item.h}px`,
          boxShadow: selectedNodeId === item.node.id ? `0 0 0 2px ${item.node.color}55` : undefined,
        }"
        @mouseenter="onNodeEnter(item.node.id, $event)"
        @mousemove="onHoverMove"
        @mouseleave="onHoverLeave"
        @click="onSelectNode(item.node.id)"
      >
        <!-- Top 3px colored accent bar -->
        <div class="h-[3px] w-full shrink-0" :style="{ backgroundColor: item.node.color }" />

        <!-- Subtle parent share fill strip -->
        <div v-if="item.node.parentId" class="h-[3px] w-full shrink-0 bg-theme-surface">
          <div
            class="h-full transition-all duration-200"
            :style="{
              width: `${Math.min(100, Math.max(2, item.node.parentSharePct))}%`,
              backgroundColor: item.node.color,
              opacity: 0.42,
            }"
          />
        </div>

        <!-- Card content -->
        <div class="flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2.5 py-1.5">
          <div class="flex items-center gap-1.5">
            <span
              class="inline-block size-3.5 shrink-0"
              :class="item.node.icon"
              :style="{ color: item.node.color }"
              aria-hidden="true"
            />
            <span class="truncate text-xs font-medium leading-tight text-theme-text">
              {{ item.node.shortLabel ?? item.node.label }}
            </span>
          </div>

          <div class="flex items-baseline justify-between gap-1.5 tabular-nums">
            <span class="text-xs font-bold leading-tight text-theme-text">
              {{ formatGtC(item.node.gtC) }}
            </span>
            <span class="truncate text-[10.5px] leading-tight text-theme-textmuted">
              <template v-if="item.node.parentId">
                {{ formatSharePct(item.node.sharePct) }} ·
                {{ formatSharePct(item.node.parentSharePct) }}p
              </template>
              <template v-else> {{ formatSharePct(item.node.sharePct) }} of Earth </template>
            </span>
          </div>
        </div>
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
