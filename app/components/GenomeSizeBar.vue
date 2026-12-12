<script setup lang="ts">
import { computed } from '#imports'
import { formatGenomeSize, formatNumber } from '~/utils/format'
import type { Domain } from '#shared/types/genomes'

const props = withDefaults(
  defineProps<{
    domain?: Domain
    genomeSizeBp: number | null
    maxGenomeSizeBp: number | null
    totalGeneCount: number | null
    proteinCodingGeneCount: number | null
    scale?: 'log' | 'linear'
  }>(),
  {
    domain: 'Bacteria',
    scale: 'log',
  }
)

const outerWidthPct = computed(() => {
  if (!props.genomeSizeBp || props.genomeSizeBp <= 0 || !props.maxGenomeSizeBp) return 0
  if (props.scale === 'linear') {
    return Math.min(100, Math.max(4, (props.genomeSizeBp / props.maxGenomeSizeBp) * 100))
  }
  const minExp = 2 // 100 bp
  const maxExp = Math.max(4, Math.log10(props.maxGenomeSizeBp))
  const curExp = Math.max(minExp, Math.log10(props.genomeSizeBp))
  const pct = ((curExp - minExp) / (maxExp - minExp)) * 100
  return Math.min(100, Math.max(6, pct))
})

const segments = computed(() => {
  const size = props.genomeSizeBp ?? 0
  if (size <= 0 || !props.totalGeneCount || props.totalGeneCount <= 0) {
    return {
      proteinPct: 0,
      intronsPct: 0,
      nonCodingPct: 0,
      transposonsPct: 0,
      repeatsPct: 0,
      intergenicPct: 100,
      hasGenes: false,
    }
  }
  const protGenes = Math.max(0, props.proteinCodingGeneCount ?? 0)
  const otherGenes = Math.max(0, props.totalGeneCount - protGenes)

  // Estimate ~1,000 bp coding sequence per annotated gene, capped at genome size
  const protBp = Math.min(size, protGenes * 1000)
  const otherBp = Math.min(Math.max(0, size - protBp), otherGenes * 1000)
  const restBp = Math.max(0, size - protBp - otherBp)
  const restPct = (restBp / size) * 100

  // Domain-calibrated split of the non-coding / intergenic fraction
  const isEukaryote = props.domain === 'Eukaryota'
  const intronsPct = isEukaryote ? restPct * 0.28 : 0
  const transposonsPct = isEukaryote ? restPct * 0.42 : restPct * 0.15
  const repeatsPct = isEukaryote ? restPct * 0.1 : restPct * 0.05
  const intergenicPct = Math.max(0, restPct - intronsPct - transposonsPct - repeatsPct)

  return {
    proteinPct: (protBp / size) * 100,
    intronsPct,
    nonCodingPct: (otherBp / size) * 100,
    transposonsPct,
    repeatsPct,
    intergenicPct,
    hasGenes: true,
  }
})

const tooltipText = computed(() => {
  const s = segments.value
  const parts: string[] = [`Size: ${formatGenomeSize(props.genomeSizeBp)}`]
  if (s.hasGenes) {
    parts.push(
      `Coding exons: ${formatNumber(props.proteinCodingGeneCount)} (~${s.proteinPct.toFixed(1)}%)`
    )
    const nonCoding = Math.max(0, (props.totalGeneCount ?? 0) - (props.proteinCodingGeneCount ?? 0))
    if (nonCoding > 0) {
      parts.push(`ncRNA/pseudogenes: ${formatNumber(nonCoding)} (~${s.nonCodingPct.toFixed(1)}%)`)
    }
    if (s.intronsPct > 0) parts.push(`Introns & UTRs (est.): ~${s.intronsPct.toFixed(1)}%`)
    parts.push(`Transposons & ERVs (est.): ~${s.transposonsPct.toFixed(1)}%`)
    parts.push(`Repeats (est.): ~${s.repeatsPct.toFixed(1)}%`)
    parts.push(`Regulatory & intergenic (est.): ~${s.intergenicPct.toFixed(1)}%`)
  }
  return parts.join(' · ')
})
</script>

<template>
  <div class="flex min-w-40 items-center gap-2" :title="tooltipText">
    <div class="h-2.5 flex-1 overflow-hidden rounded-sm bg-theme-hover/60">
      <div
        v-if="outerWidthPct > 0"
        class="flex h-full overflow-hidden rounded-sm"
        :style="{ width: `${outerWidthPct}%` }"
      >
        <div
          v-if="segments.proteinPct > 0"
          class="h-full bg-[#2383e2]"
          :style="{ width: `${segments.proteinPct}%` }"
        />
        <div
          v-if="segments.intronsPct > 0"
          class="h-full bg-[#34a853]"
          :style="{ width: `${segments.intronsPct}%` }"
        />
        <div
          v-if="segments.nonCodingPct > 0"
          class="h-full bg-[#9a6dd7]"
          :style="{ width: `${segments.nonCodingPct}%` }"
        />
        <div
          v-if="segments.transposonsPct > 0"
          class="h-full bg-[#d9730d]"
          :style="{ width: `${segments.transposonsPct}%` }"
        />
        <div
          v-if="segments.repeatsPct > 0"
          class="h-full bg-[#06b6d4]"
          :style="{ width: `${segments.repeatsPct}%` }"
        />
        <div
          v-if="segments.intergenicPct > 0"
          class="h-full bg-[#9b9b9b]"
          :style="{ width: `${segments.intergenicPct}%` }"
        />
      </div>
    </div>
    <span
      class="w-20 shrink-0 whitespace-nowrap text-right font-mono text-xs tabular-nums text-theme-text"
    >
      {{ formatGenomeSize(genomeSizeBp) }}
    </span>
  </div>
</template>
