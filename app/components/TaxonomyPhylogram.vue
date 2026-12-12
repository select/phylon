<script setup lang="ts">
import { hierarchy } from 'd3-hierarchy'
import { computed, nextTick, onBeforeUnmount, ref } from '#imports'
import { NuxtLink } from '#components'
import { useElementSize } from '@vueuse/core'
import EvolutionaryTimeline from '~/components/EvolutionaryTimeline.vue'
import { useGlossary } from '~/composables/useGlossary'
import { useTimelineLevels, type TimelineLevelKey } from '~/composables/useTimelineLevels'
import { TAXON_ICON_BY_TAXID, formatNumber, formatPercent } from '~/utils/format'
import { GEO_EONS, GEO_ERAS, GEO_PERIODS, type GeoSpan } from '~/utils/geology'
import type { GeoSpanSelection } from '#shared/types/genomes'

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
  selectedSpeciesTaxid: number | null
  searchMatchTaxids: Set<number>
  loadingNodes: Set<number>
  expanded: Set<number>
}>()

const emit = defineEmits<{
  'node-click': [data: PhyloTreeNodeData, ancestorGray: boolean]
  'domain-legend-click': [taxid: number, name: string]
  'select-geo': [span: GeoSpanSelection]
}>()

const DOMAIN_COLORS: Record<number, { stroke: string; fill: string }> = {
  2: { stroke: '#6366f1', fill: '#6366f1' }, // Bacteria
  2759: { stroke: '#10b981', fill: '#10b981' }, // Eukaryota
  2157: { stroke: '#f59e0b', fill: '#f59e0b' }, // Archaea
  10239: { stroke: '#a855f7', fill: '#a855f7' }, // Viruses
}

const ROOT_AGE_MYA = 4200
const ROW_H = 25
const PAD_L = 14
const PAD_T = 16
const PAD_B = 14
const LABEL_PAD = 8

interface PhyloNodeLayout {
  id: string
  data: PhyloTreeNodeData
  x: number
  y: number
  stemX: number | null
  cladeMinY: number
  cladeMaxY: number
  parentX: number | null
  parentY: number | null
  depth: number
  domainTaxid: number | null
  ancestorTaxids: Set<number>
  isLeafVisual: boolean
  isGrayed: boolean
  branchLengthMya: number
  ageMya: number
}

const scrollContainerEl = ref<HTMLElement | null>(null)
const { width: containerWidth, height: containerHeight } = useElementSize(scrollContainerEl)
const svgEl = ref<SVGSVGElement | null>(null)
const nodePopupEl = ref<HTMLElement | null>(null)
const geoPopupEl = ref<HTMLElement | null>(null)
const hoveredNodeId = ref<string | null>(null)
const hoveredGeoSpan = ref<{
  label: string
  kind: 'Period' | 'Era' | 'Eon'
  startMya: number
  endMya: number
  color: string
} | null>(null)

const { levels, activeCount, toggleLevel } = useTimelineLevels()
const { openGlossary } = useGlossary()

const TIMELINE_LEVEL_PILLS: { key: TimelineLevelKey; label: string }[] = [
  { key: 'periods', label: 'Periods' },
  { key: 'eras', label: 'Eras' },
  { key: 'eons', label: 'Eons' },
]

const svgBarHeight = computed(() => Math.max(36, activeCount.value * 14 + 20))
const bottomBarHeight = computed(() => svgBarHeight.value + 29)

const POPUP_W = 288

// Non-reactive pointer state for zero-rerender 60fps popup tracking
let pendingMouseEvent: { clientX: number; clientY: number } | null = null
let hoverRafId: number | null = null
let cachedSvgRect: DOMRect | null = null
let cachedContainerBottom = 0
let lastNodePos = { x: 0, y: 0 }
let lastGeoPos = { x: 0, y: 0 }

function invalidateMetrics() {
  cachedSvgRect = null
}

function getSvgRect(): DOMRect | null {
  if (!svgEl.value) return null
  if (!cachedSvgRect) {
    cachedSvgRect = svgEl.value.getBoundingClientRect()
    cachedContainerBottom =
      scrollContainerEl.value?.getBoundingClientRect().bottom ?? window.innerHeight
  }
  return cachedSvgRect
}

function applyNodePopupTransform() {
  const el = nodePopupEl.value
  if (!el) return
  const maxY = window.innerHeight - 190
  const left = lastNodePos.x >= POPUP_W + 20 ? lastNodePos.x - POPUP_W - 14 : lastNodePos.x + 14
  const top = Math.min(Math.max(12, lastNodePos.y - 36), maxY)
  el.style.transform = `translate3d(${left}px, ${top}px, 0)`
}

function applyGeoPopupTransform() {
  const el = geoPopupEl.value
  if (!el) return
  const left = lastGeoPos.x >= POPUP_W + 20 ? lastGeoPos.x - POPUP_W - 14 : lastGeoPos.x + 14
  const bottom = Math.max(12, window.innerHeight - cachedContainerBottom + 64)
  const top = Math.max(12, window.innerHeight - bottom - (el.offsetHeight || 132))
  el.style.transform = `translate3d(${left}px, ${top}px, 0)`
}

function onGeoHover(span: GeoSpan, kind: 'Period' | 'Era' | 'Eon', event: MouseEvent) {
  if (
    !hoveredGeoSpan.value ||
    hoveredGeoSpan.value.label !== span.label ||
    hoveredGeoSpan.value.kind !== kind
  ) {
    hoveredGeoSpan.value = {
      label: span.label,
      kind,
      startMya: span.startMya,
      endMya: span.endMya,
      color: span.color,
    }
    void nextTick(applyGeoPopupTransform)
  }
  if (!cachedContainerBottom) {
    cachedContainerBottom =
      scrollContainerEl.value?.getBoundingClientRect().bottom ?? window.innerHeight
  }
  lastGeoPos = { x: event.clientX, y: event.clientY }
  applyGeoPopupTransform()
}

function onGeoLeave() {
  hoveredGeoSpan.value = null
}

onBeforeUnmount(() => {
  if (hoverRafId != null) {
    cancelAnimationFrame(hoverRafId)
    hoverRafId = null
  }
})

function isMissingGenomes(d: PhyloTreeNodeData): boolean {
  return !d.isMoreNode && d.species_count === 0
}

const layout = computed(() => {
  if (!props.treeData) return null

  const root = hierarchy<PhyloTreeNodeData>(props.treeData, d => d.children)
  const leaves = root.leaves()
  const leafCount = Math.max(1, leaves.length)

  // Assign vertical Y positions & clade Y spans bottom-up.
  // - 1-child labeled internal nodes get their own row above the child (forming a clean L-branch).
  // - 2+-child labeled internal nodes get a center row between upper and lower child subtrees.
  const yByNode = new Map<typeof root, number>()
  const ySpanByNode = new Map<typeof root, { minY: number; maxY: number }>()
  let cursorY = PAD_T

  function assignY(node: typeof root) {
    if (!node.children || node.children.length === 0) {
      yByNode.set(node, cursorY)
      ySpanByNode.set(node, { minY: cursorY - ROW_H / 2, maxY: cursorY + ROW_H / 2 })
      cursorY += ROW_H
      return
    }
    const kids = node.children
    const hasLabel = node.data.taxid !== 131567

    if (kids.length === 1 && hasLabel) {
      const nodeY = cursorY
      cursorY += ROW_H
      assignY(kids[0]!)
      yByNode.set(node, nodeY)
      const childSpan = ySpanByNode.get(kids[0]!)!
      ySpanByNode.set(node, { minY: nodeY - ROW_H / 2, maxY: childSpan.maxY })
      return
    }

    const midIdx = kids.length >= 2 && hasLabel ? Math.floor(kids.length / 2) : -1
    let centerRowY: number | null = null

    for (let i = 0; i < kids.length; i++) {
      if (i === midIdx) {
        centerRowY = cursorY
        cursorY += ROW_H
      }
      assignY(kids[i]!)
    }

    const firstY = yByNode.get(kids[0]!) ?? PAD_T
    const lastY = yByNode.get(kids[kids.length - 1]!) ?? PAD_T
    yByNode.set(node, centerRowY ?? (firstY + lastY) / 2)
    const minY = Math.min(...kids.map(c => ySpanByNode.get(c)!.minY))
    const maxY = Math.max(...kids.map(c => ySpanByNode.get(c)!.maxY))
    ySpanByNode.set(node, { minY, maxY })
  }

  assignY(root)

  // Fit the phylogram horizontally within containerWidth so it never scrolls horizontally
  let maxLeafTextW = 120
  for (const leaf of leaves) {
    const iconBonus = TAXON_ICON_BY_TAXID[leaf.data.taxid] ? 18 : 0
    const estW = Math.min(180, leaf.data.name.length * 7.2 + 24 + iconBonus)
    if (estW > maxLeafTextW) maxLeafTextW = estW
  }

  const width = Math.max(320, Math.floor(containerWidth.value || 430))
  const plotW = Math.max(160, Math.round(width - PAD_L - maxLeafTextW - 16))
  const tipX = PAD_L + plotW
  const maxAge = Math.max(ROOT_AGE_MYA, props.treeData.age_mya ?? ROOT_AGE_MYA)

  function ageToX(ageMya: number): number {
    const clamped = Math.max(0, Math.min(maxAge, ageMya))
    return PAD_L + ((maxAge - clamped) / maxAge) * plotW
  }

  const nodes: PhyloNodeLayout[] = []
  const nodeById = new Map<string, PhyloNodeLayout>()
  let maxLabelRight = tipX + 80

  root.each(node => {
    const d = node.data
    const parentNode = node.parent
    const ageMya = d.age_mya ?? (node.children?.length ? maxAge * 0.5 : 0)
    const x = d.isMoreNode
      ? parentNode
        ? (nodeById.get(parentNode.data.id)?.x ?? PAD_L) + 18
        : tipX
      : ageToX(ageMya)
    const y = yByNode.get(node) ?? PAD_T

    const ancestorTaxids = new Set<number>()
    let domainTaxid: number | null = DOMAIN_COLORS[d.taxid] ? d.taxid : null
    let isGrayed = isMissingGenomes(d)
    let cur: typeof parentNode | null = parentNode
    while (cur) {
      ancestorTaxids.add(cur.data.taxid)
      if (domainTaxid == null && DOMAIN_COLORS[cur.data.taxid]) {
        domainTaxid = cur.data.taxid
      }
      if (isMissingGenomes(cur.data)) isGrayed = true
      cur = cur.parent
    }

    const parentLayout = parentNode ? (nodeById.get(parentNode.data.id) ?? null) : null
    const parentAge = parentNode?.data.age_mya ?? maxAge
    const branchLengthMya =
      d.branch_length_mya != null ? d.branch_length_mya : Math.max(0, parentAge - ageMya)
    const stemAge = Math.min(maxAge, ageMya + branchLengthMya)
    const stemX = d.isMoreNode ? null : ageToX(stemAge)

    const isLeafVisual = !node.children || node.children.length === 0
    if (isLeafVisual) {
      const iconBonus = TAXON_ICON_BY_TAXID[d.taxid] ? 18 : 0
      const estW = Math.min(200, d.name.length * 7.2 + 32 + iconBonus)
      if (x + LABEL_PAD + estW > maxLabelRight) {
        maxLabelRight = x + LABEL_PAD + estW
      }
    }

    const span = ySpanByNode.get(node) ?? { minY: y - ROW_H / 2, maxY: y + ROW_H / 2 }
    const item: PhyloNodeLayout = {
      id: d.id,
      data: d,
      x,
      y,
      stemX,
      cladeMinY: span.minY,
      cladeMaxY: span.maxY,
      parentX: parentLayout?.x ?? null,
      parentY: parentLayout?.y ?? null,
      depth: node.depth,
      domainTaxid,
      ancestorTaxids,
      isLeafVisual,
      isGrayed,
      branchLengthMya,
      ageMya,
    }
    nodes.push(item)
    nodeById.set(d.id, item)
  })

  // Compute domain band rectangles across leaf spans
  const domainBands: { taxid: number; y1: number; y2: number; fill: string }[] = []
  for (const domId of [2, 2759, 2157, 10239]) {
    const domLeaves = nodes.filter(
      n => n.isLeafVisual && (n.domainTaxid === domId || n.data.taxid === domId)
    )
    if (domLeaves.length > 0) {
      const minY = Math.min(...domLeaves.map(n => n.y)) - ROW_H / 2
      const maxY = Math.max(...domLeaves.map(n => n.y)) + ROW_H / 2
      domainBands.push({
        taxid: domId,
        y1: minY,
        y2: maxY,
        fill: DOMAIN_COLORS[domId]!.fill,
      })
    }
  }

  const contentBottom = Math.max(PAD_T, cursorY - ROW_H)
  const height = Math.max(
    150,
    contentBottom + ROW_H / 2 + PAD_B,
    Math.floor((containerHeight.value || 0) - bottomBarHeight.value - 1)
  )
  const axisY = height
  const ticks = [
    { age: 4000, label: '4B yr', x: ageToX(4000) },
    { age: 3000, label: '3B yr', x: ageToX(3000) },
    { age: 2000, label: '2B yr', x: ageToX(2000) },
    { age: 1000, label: '1B yr', x: ageToX(1000) },
    { age: 0, label: 'Today', x: ageToX(0) },
  ]

  const mapGeoSpans = (spans: GeoSpan[]) =>
    spans.map(s => {
      const x1 = ageToX(s.startMya)
      const x2 = ageToX(s.endMya)
      return { ...s, x: x1, w: Math.max(1, x2 - x1) }
    })

  const geoRows: { kind: 'Period' | 'Era' | 'Eon'; spans: ReturnType<typeof mapGeoSpans> }[] = []
  if (levels.value.periods) geoRows.push({ kind: 'Period', spans: mapGeoSpans(GEO_PERIODS) })
  if (levels.value.eras) geoRows.push({ kind: 'Era', spans: mapGeoSpans(GEO_ERAS) })
  if (levels.value.eons) geoRows.push({ kind: 'Eon', spans: mapGeoSpans(GEO_EONS) })
  const bgGeoRow = geoRows[0] ?? { kind: 'Era' as const, spans: mapGeoSpans(GEO_ERAS) }

  return {
    width,
    height,
    tipX,
    axisY,
    ticks,
    geoRows,
    bgGeoRow,
    geoPeriods: mapGeoSpans(GEO_PERIODS),
    geoEras: mapGeoSpans(GEO_ERAS),
    geoEons: mapGeoSpans(GEO_EONS),
    nodes,
    nodeById,
    domainBands,
  }
})

const hoveredNode = computed(() =>
  hoveredNodeId.value && layout.value
    ? (layout.value.nodeById.get(hoveredNodeId.value) ?? null)
    : null
)

const hoveredSubtreeIds = computed(() => {
  const set = new Set<string>()
  const h = hoveredNode.value
  if (!h || !layout.value) return set
  for (const n of layout.value.nodes) {
    if (n.id === h.id || n.ancestorTaxids.has(h.data.taxid)) {
      set.add(n.id)
    }
  }
  return set
})

function branchPath(n: PhyloNodeLayout): string {
  if (n.parentX == null || n.parentY == null) return ''
  const dx = n.x - n.parentX
  const dy = n.y - n.parentY
  if (Math.abs(dy) < 2 || dx < 3) {
    return `M ${n.parentX} ${n.parentY} V ${n.y} H ${n.x}`
  }
  const r = Math.min(10, dx * 0.45, Math.abs(dy) * 0.48)
  const sign = dy > 0 ? 1 : -1
  return `M ${n.parentX} ${n.parentY} V ${n.y - sign * r} Q ${n.parentX} ${n.y} ${n.parentX + r} ${n.y} H ${n.x}`
}

function findNodeAtSvgPoint(svgX: number, svgY: number): PhyloNodeLayout | null {
  if (!layout.value) return null
  if (svgY < 0 || svgY > layout.value.height || svgX < 0 || svgX > layout.value.width) {
    return null
  }
  let best: PhyloNodeLayout | null = null
  for (const n of layout.value.nodes) {
    if (svgY < n.cladeMinY || svgY > n.cladeMaxY) continue
    if (svgX < n.x - 6) continue
    if (
      !best ||
      n.depth > best.depth ||
      (n.depth === best.depth && Math.abs(svgY - n.y) < Math.abs(svgY - best.y))
    ) {
      best = n
    }
  }
  return best
}

function processHoverFrame() {
  hoverRafId = null
  const pt = pendingMouseEvent
  if (!pt || !layout.value) return
  const rect = getSvgRect()
  if (!rect) return
  const svgX = pt.clientX - rect.left
  const svgY = pt.clientY - rect.top
  const hit = findNodeAtSvgPoint(svgX, svgY)
  if (hit) {
    lastNodePos = { x: pt.clientX, y: pt.clientY }
    if (hoveredNodeId.value !== hit.id) {
      hoveredNodeId.value = hit.id
      hoveredGeoSpan.value = null
      void nextTick(applyNodePopupTransform)
    } else {
      applyNodePopupTransform()
    }
    return
  }
  if (hoveredNodeId.value !== null) {
    hoveredNodeId.value = null
  }
  const bgRow = layout.value.bgGeoRow
  const span = bgRow.spans.find(e => svgX >= e.x && svgX <= e.x + e.w)
  if (span) {
    lastGeoPos = { x: pt.clientX, y: pt.clientY }
    if (
      !hoveredGeoSpan.value ||
      hoveredGeoSpan.value.label !== span.label ||
      hoveredGeoSpan.value.kind !== bgRow.kind
    ) {
      hoveredGeoSpan.value = {
        label: span.label,
        kind: bgRow.kind,
        startMya: span.startMya,
        endMya: span.endMya,
        color: span.color,
      }
      void nextTick(applyGeoPopupTransform)
    } else {
      applyGeoPopupTransform()
    }
  } else if (hoveredGeoSpan.value !== null) {
    hoveredGeoSpan.value = null
  }
}

function onSvgMouseMove(event: MouseEvent) {
  pendingMouseEvent = { clientX: event.clientX, clientY: event.clientY }
  if (hoverRafId == null) {
    hoverRafId = requestAnimationFrame(processHoverFrame)
  }
}

function onSvgClick() {
  if (hoveredNode.value) {
    emit('node-click', hoveredNode.value.data, hoveredNode.value.isGrayed)
    return
  }
  if (hoveredGeoSpan.value) {
    emit('select-geo', {
      label: hoveredGeoSpan.value.label,
      kind: hoveredGeoSpan.value.kind,
      startMya: hoveredGeoSpan.value.startMya,
      endMya: hoveredGeoSpan.value.endMya,
      color: hoveredGeoSpan.value.color,
      wikipediaTitle: hoveredGeoSpan.value.label,
    })
  }
}

function onDomainLegendClick(taxid: number, name: string) {
  emit('domain-legend-click', taxid, name)
}

function onHoverLeave() {
  pendingMouseEvent = null
  if (hoverRafId != null) {
    cancelAnimationFrame(hoverRafId)
    hoverRafId = null
  }
  hoveredNodeId.value = null
  hoveredGeoSpan.value = null
}

const activeCladeNode = computed(() => {
  if (!layout.value || props.activeCladeTaxid == null) return null
  return layout.value.nodeById.get(String(props.activeCladeTaxid)) ?? null
})

const selectedSpeciesNode = computed(() => {
  if (!layout.value || props.selectedSpeciesTaxid == null) return null
  return layout.value.nodeById.get(String(props.selectedSpeciesTaxid)) ?? null
})
</script>

<template>
  <div
    ref="scrollContainerEl"
    class="relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto scrollbar-thin"
    @scroll.passive="invalidateMetrics"
  >
    <div v-if="!layout" class="my-auto space-y-2 p-3">
      <div class="skeleton h-4 w-32" />
      <div class="skeleton ml-6 h-4 w-40" />
      <div class="skeleton ml-6 h-4 w-36" />
    </div>

    <svg
      v-else
      ref="svgEl"
      :width="layout.width"
      :height="layout.height"
      class="block shrink-0 cursor-pointer select-none text-xs"
      @mouseenter="invalidateMetrics"
      @mousemove="onSvgMouseMove"
      @mouseleave="onHoverLeave"
      @click="onSvgClick"
    >
      <!-- Geological time vertical background bands (matches finest active timescale level) -->
      <rect
        v-for="span in layout.bgGeoRow.spans"
        :key="`geoband-${layout.bgGeoRow.kind}-${span.label}`"
        :x="span.x"
        :y="0"
        :width="span.w"
        :height="layout.height"
        :fill="span.color"
        fill-opacity="0.11"
      />

      <!-- Domain horizontal highlight bands (compact 1/4-width color strip separated from timeline) -->
      <rect
        v-for="band in layout.domainBands"
        :key="`band-${band.taxid}`"
        :x="layout.tipX + 16"
        :y="band.y1"
        :width="48"
        :height="Math.max(0, band.y2 - band.y1)"
        rx="3"
        :fill="band.fill"
        fill-opacity="0.14"
      />

      <!-- Vertical geological time gridlines -->
      <line
        v-for="tick in layout.ticks"
        :key="`grid-${tick.age}`"
        :x1="tick.x"
        :x2="tick.x"
        :y1="0"
        :y2="layout.height"
        stroke="currentColor"
        class="text-theme-border"
        stroke-width="1"
        stroke-dasharray="2 3"
        stroke-opacity="0.55"
      />

      <!-- Active selected clade overlay (lower opacity so user sees what the table is filtered to) -->
      <rect
        v-if="activeCladeNode"
        :x="Math.max(2, activeCladeNode.x - 10)"
        :y="activeCladeNode.cladeMinY"
        :width="Math.max(16, layout.width - Math.max(2, activeCladeNode.x - 10) - 12)"
        :height="Math.max(ROW_H, activeCladeNode.cladeMaxY - activeCladeNode.cladeMinY)"
        rx="4"
        fill="#2383e2"
        fill-opacity="0.07"
        stroke="#2383e2"
        stroke-opacity="0.28"
        stroke-width="1"
        class="pointer-events-none"
      />

      <!-- Selected species row highlight -->
      <rect
        v-if="selectedSpeciesNode"
        :x="Math.max(2, selectedSpeciesNode.x - 10)"
        :y="selectedSpeciesNode.cladeMinY"
        :width="Math.max(16, layout.width - Math.max(2, selectedSpeciesNode.x - 10) - 12)"
        :height="Math.max(ROW_H, selectedSpeciesNode.cladeMaxY - selectedSpeciesNode.cladeMinY)"
        rx="4"
        fill="#2383e2"
        fill-opacity="0.12"
        stroke="#2383e2"
        stroke-opacity="0.42"
        stroke-width="1"
        class="pointer-events-none"
      />

      <!-- Hovered clade overlay (iTOL-style shaded rectangle, no dimming of other branches) -->
      <rect
        v-if="hoveredNode"
        :x="Math.max(2, hoveredNode.x - 10)"
        :y="hoveredNode.cladeMinY"
        :width="Math.max(16, layout.width - Math.max(2, hoveredNode.x - 10) - 12)"
        :height="Math.max(ROW_H, hoveredNode.cladeMaxY - hoveredNode.cladeMinY)"
        rx="4"
        fill="#6366f1"
        fill-opacity="0.14"
        stroke="#6366f1"
        stroke-opacity="0.28"
        stroke-width="1"
        class="pointer-events-none"
      />

      <!-- Rectangular phylogram branches -->
      <g v-for="n in layout.nodes" :key="`branch-${n.id}`">
        <template v-if="n.parentX != null">
          <!-- Visible branch -->
          <path
            :d="branchPath(n)"
            fill="none"
            class="transition-colors duration-100"
            :stroke="
              hoveredSubtreeIds.has(n.id)
                ? '#2383e2'
                : n.isGrayed
                  ? 'currentColor'
                  : (DOMAIN_COLORS[n.domainTaxid ?? -1]?.stroke ?? 'currentColor')
            "
            :class="
              n.isGrayed && !hoveredSubtreeIds.has(n.id)
                ? 'text-theme-border'
                : 'text-theme-textmuted'
            "
            :stroke-width="
              hoveredSubtreeIds.has(n.id) ? 2 : n.data.taxid === activeCladeTaxid ? 2 : 1.3
            "
            :stroke-opacity="hoveredSubtreeIds.has(n.id) ? 1 : n.isGrayed ? 0.45 : 0.85"
          />
        </template>
      </g>

      <!-- Nodes & tip labels -->
      <g
        v-for="n in layout.nodes"
        :key="`node-${n.id}`"
        class="cursor-pointer"
        @click.stop="emit('node-click', n.data, n.isGrayed)"
      >
        <circle
          :cx="n.x"
          :cy="n.y"
          :r="
            hoveredNode?.id === n.id
              ? 4.4
              : n.data.taxid === activeCladeTaxid || n.data.taxid === selectedSpeciesTaxid
                ? 3.8
                : n.isLeafVisual
                  ? 2.5
                  : 2.8
          "
          :fill="
            hoveredSubtreeIds.has(n.id)
              ? '#2383e2'
              : n.isGrayed
                ? 'var(--theme-background)'
                : (DOMAIN_COLORS[n.domainTaxid ?? -1]?.fill ?? '#6366f1')
          "
          :stroke="n.isGrayed ? 'currentColor' : 'var(--theme-background)'"
          :class="n.isGrayed ? 'text-theme-textmuted' : ''"
          stroke-width="1"
        />

        <!-- Labels for leaves AND expanded internal nodes (except hidden Life when Cellular organisms is unexpanded) -->
        <foreignObject
          v-if="
            n.isLeafVisual ||
            (n.data.taxid === 1 && !layout.nodeById.get('131567')?.isLeafVisual) ||
            (!n.isLeafVisual && n.data.taxid !== 1 && n.data.taxid !== 131567)
          "
          :x="n.x + LABEL_PAD - 4"
          :y="n.y - 11"
          width="320"
          height="22"
          class="pointer-events-none overflow-visible"
        >
          <div
            class="inline-flex h-[22px] w-fit items-center gap-1 rounded bg-theme-background/15 px-1 whitespace-nowrap drop-shadow-[0_0_4px_rgba(255,255,255,0.9)] dark:drop-shadow-[0_0_4px_rgba(18,18,18,0.9)]"
          >
            <span
              v-if="TAXON_ICON_BY_TAXID[n.data.taxid]"
              class="inline-block size-3.5 shrink-0 text-theme-textmuted"
              :class="[
                TAXON_ICON_BY_TAXID[n.data.taxid],
                n.isGrayed ? 'opacity-50' : '',
                n.data.taxid === activeCladeTaxid || n.data.taxid === selectedSpeciesTaxid
                  ? 'text-[#2383e2] dark:text-[#4ea1f3]'
                  : '',
              ]"
            />
            <span
              class="leading-none"
              :class="[
                n.isLeafVisual || n.data.taxid === 1 ? 'text-[13px]' : 'text-[11.5px] font-medium',
                n.data.isMoreNode
                  ? 'font-medium text-[#2383e2] dark:text-[#4ea1f3]'
                  : n.data.taxid === activeCladeTaxid || n.data.taxid === selectedSpeciesTaxid
                    ? 'font-semibold text-[#2383e2] dark:text-[#4ea1f3]'
                    : n.isGrayed
                      ? 'text-theme-textmuted opacity-60'
                      : !n.isLeafVisual && n.data.taxid < 0
                        ? 'text-theme-textmuted'
                        : 'text-theme-text',
              ]"
            >
              {{ n.data.taxid === 1 ? 'Life' : n.data.name }}
            </span>
          </div>
        </foreignObject>
      </g>
    </svg>

    <!-- Sticky bottom geological timescale legend + uncropped settings footer -->
    <div
      v-if="layout"
      class="sticky bottom-0 z-10 mt-auto shrink-0 border-t border-theme-border/60 bg-theme-background/95 select-none backdrop-blur-sm"
    >
      <svg :width="layout.width" :height="svgBarHeight" class="block">
        <template v-for="(row, rowIdx) in layout.geoRows" :key="row.kind">
          <g
            v-for="span in row.spans"
            :key="`${row.kind}-${span.label}`"
            class="cursor-pointer"
            @mouseenter="onGeoHover(span, row.kind, $event)"
            @mousemove="onGeoHover(span, row.kind, $event)"
            @mouseleave="onGeoLeave"
            @click="
              emit('select-geo', {
                label: span.label,
                kind: row.kind,
                startMya: span.startMya,
                endMya: span.endMya,
                color: span.color,
                wikipediaTitle: span.label,
              })
            "
          >
            <rect
              :x="span.x"
              :y="3 + rowIdx * 14"
              :width="span.w"
              height="14"
              :fill="span.color"
              stroke="var(--theme-background)"
              stroke-width="0.6"
            />
            <text
              v-if="span.w >= 18"
              :x="span.x + span.w / 2"
              :y="13 + rowIdx * 14"
              text-anchor="middle"
              :fill="span.darkText ? '#1f2937' : '#ffffff'"
              class="pointer-events-none text-[8.5px] font-medium"
            >
              {{ span.w >= 46 ? span.label : span.shortLabel }}
            </text>
          </g>
        </template>

        <!-- Time ticks below bars -->
        <g v-for="tick in layout.ticks" :key="`axis-${tick.age}`">
          <line
            :x1="tick.x"
            :x2="tick.x"
            :y1="3 + layout.geoRows.length * 14"
            :y2="7 + layout.geoRows.length * 14"
            stroke="currentColor"
            class="text-theme-textmuted"
            stroke-width="1"
          />
          <text
            :x="tick.x"
            :y="16 + layout.geoRows.length * 14"
            text-anchor="middle"
            fill="currentColor"
            class="text-[9.5px] tabular-nums text-theme-textmuted"
          >
            {{ tick.label }}
          </text>
        </g>

        <!-- Domain color strip legend (compact 2x2 grid aligned on the right) -->
        <foreignObject
          :x="layout.tipX + 16"
          y="2"
          :width="Math.max(124, layout.width - (layout.tipX + 16) - 8)"
          :height="svgBarHeight - 4"
          class="overflow-visible"
        >
          <div
            class="grid h-full grid-cols-2 content-center gap-x-2 gap-y-0.5 text-[10px] text-theme-textmuted"
          >
            <button
              v-for="dom in [
                { taxid: 2, label: 'Bacteria', dotClass: 'bg-[#6366f1]' },
                { taxid: 2759, label: 'Eukaryota', dotClass: 'bg-[#10b981]' },
                { taxid: 2157, label: 'Archaea', dotClass: 'bg-[#f59e0b]' },
                { taxid: 10239, label: 'Viruses', dotClass: 'bg-[#a855f7]' },
              ]"
              :key="dom.taxid"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1 rounded px-0.5 py-px text-left transition-colors hover:bg-theme-hover hover:text-theme-text"
              :class="
                activeCladeTaxid === dom.taxid
                  ? 'font-semibold text-[#2383e2] dark:text-[#4ea1f3]'
                  : ''
              "
              @click="onDomainLegendClick(dom.taxid, dom.label)"
            >
              <span class="inline-block size-2 shrink-0 rounded-xs" :class="dom.dotClass" />
              <span>{{ dom.label }}</span>
            </button>
          </div>
        </foreignObject>
      </svg>

      <!-- Timescale glossary link, level toggles & Biomass link -->
      <div
        class="flex items-center justify-between gap-2 border-t border-theme-border/40 py-1 pr-2 text-[11px] text-theme-textmuted"
      >
        <div
          class="flex shrink-0 items-center justify-between gap-2"
          :style="{ marginLeft: `${PAD_L}px`, width: `${Math.max(160, layout.tipX - PAD_L)}px` }"
        >
          <button
            type="button"
            class="cursor-pointer truncate transition-colors hover:text-theme-text hover:underline"
            title="About Geologic Timescale"
            @click="openGlossary('geologic-timescale')"
          >
            Timescale
          </button>
          <div class="flex shrink-0 items-center gap-0.5 rounded bg-theme-surface p-0.5">
            <button
              v-for="pill in TIMELINE_LEVEL_PILLS"
              :key="pill.key"
              type="button"
              class="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] leading-none transition-colors"
              :class="
                levels[pill.key]
                  ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                  : 'text-theme-textmuted hover:text-theme-text'
              "
              :aria-pressed="levels[pill.key]"
              :title="`Toggle ${pill.label}`"
              @click="toggleLevel(pill.key)"
            >
              {{ pill.label }}
            </button>
          </div>
        </div>

        <NuxtLink
          to="/biomass"
          class="inline-flex shrink-0 items-center gap-1 rounded border border-theme-border/60 bg-theme-surface/70 px-1.5 py-0.5 text-[10.5px] leading-none text-theme-textmuted transition-colors hover:border-[#2383e2]/50 hover:bg-theme-hover hover:text-theme-text"
          title="Explore Earth Biomass Flow (~550 Gt C)"
        >
          <span class="i-mdi-chart-sankey text-xs" aria-hidden="true" />
          <span>Biomass</span>
        </NuxtLink>
      </div>
    </div>

    <!-- Geological Era/Eon hover popup -->
    <Teleport to="body">
      <div
        v-if="hoveredGeoSpan"
        ref="geoPopupEl"
        class="pointer-events-none fixed left-0 top-0 z-50 w-72 rounded-lg border border-theme-border bg-theme-background/95 p-2.5 text-xs shadow-lg backdrop-blur-sm will-change-transform"
        role="tooltip"
      >
        <div class="flex items-center gap-1.5">
          <span
            class="inline-block size-3 shrink-0 rounded-xs"
            :style="{ backgroundColor: hoveredGeoSpan.color }"
            aria-hidden="true"
          />
          <span class="truncate font-semibold text-theme-text">
            {{ hoveredGeoSpan.label }}
          </span>
          <span
            class="ml-auto shrink-0 rounded bg-theme-surface px-1.5 py-0.5 text-[10px] text-theme-textmuted"
          >
            {{ hoveredGeoSpan.kind }}
          </span>
        </div>

        <div class="mt-2 border-t border-theme-border/60 pt-2">
          <EvolutionaryTimeline
            hide-post-segment
            :age-mya="hoveredGeoSpan.endMya"
            :branch-length-mya="hoveredGeoSpan.startMya - hoveredGeoSpan.endMya"
          />
        </div>
      </div>
    </Teleport>

    <!-- iTOL-style Clade Information hover popup -->
    <Teleport to="body">
      <div
        v-if="hoveredNode && !hoveredNode.data.isMoreNode"
        ref="nodePopupEl"
        class="pointer-events-none fixed left-0 top-0 z-50 w-72 rounded-lg border border-theme-border bg-theme-background/95 p-2.5 text-xs shadow-lg backdrop-blur-sm will-change-transform"
        role="tooltip"
      >
        <div class="flex items-center gap-1.5">
          <span
            class="inline-block size-3.5 shrink-0 text-theme-textmuted"
            :class="TAXON_ICON_BY_TAXID[hoveredNode.data.taxid] ?? 'i-mdi-family-tree'"
            aria-hidden="true"
          />
          <span class="truncate font-semibold text-theme-text">
            {{ hoveredNode.data.taxid === 1 ? 'Life' : hoveredNode.data.name }}
          </span>
          <span
            v-if="hoveredNode.data.rank && hoveredNode.data.rank !== 'no rank'"
            class="ml-auto shrink-0 rounded bg-theme-surface px-1.5 py-0.5 text-[10px] capitalize text-theme-textmuted"
          >
            {{ hoveredNode.data.rank }}
          </span>
        </div>

        <div class="mt-2 space-y-2 border-t border-theme-border/60 pt-2 text-[11px] tabular-nums">
          <EvolutionaryTimeline
            :age-mya="hoveredNode.ageMya"
            :branch-length-mya="hoveredNode.branchLengthMya"
          />

          <div
            v-if="hoveredNode.data.total_species_count > 0"
            class="border-t border-theme-border/50 pt-1.5"
          >
            <div class="flex items-center justify-between text-[11px]">
              <span class="text-theme-textmuted">Genome coverage</span>
              <span class="font-mono font-medium tabular-nums text-theme-text">
                {{ formatNumber(hoveredNode.data.species_count) }} /
                {{ formatNumber(hoveredNode.data.total_species_count) }}
                <span class="text-theme-textmuted">
                  ({{
                    formatPercent(
                      hoveredNode.data.species_count,
                      hoveredNode.data.total_species_count
                    )
                  }})
                </span>
              </span>
            </div>
            <div
              class="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#e4e4e7] dark:bg-white/15"
            >
              <div
                v-if="hoveredNode.data.species_count > 0"
                class="h-full rounded-full bg-[#6366f1]"
                :style="{
                  width: `${Math.max(
                    2,
                    (hoveredNode.data.species_count / hoveredNode.data.total_species_count) * 100
                  )}%`,
                }"
              />
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
