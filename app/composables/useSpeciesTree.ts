import { useState } from '#imports'

export interface CladeSelection {
  taxid: number
  name: string
}

export function useSpeciesTreeOpen() {
  return useState<boolean>('species-tree-open', () => true)
}

export function useSpeciesClade() {
  return useState<CladeSelection | null>('species-tree-clade', () => null)
}

export function usePendingTreeSpeciesSelect() {
  return useState<number | null>('species-tree-select-taxid', () => null)
}

export function useSelectedTaxon() {
  return useState<number | null>('selected-taxon-id', () => null)
}

export function useSpeciesSearch() {
  return useState<string>('species-search', () => '')
}

export function useTreeNavTick() {
  return useState<number>('species-tree-nav-tick', () => 0)
}

export type TreeViewMode = 'tree' | 'phylo' | 'biomass'

export function useTreeViewMode() {
  return useState<TreeViewMode>('species-tree-view-mode', () => 'phylo')
}

export const MAJOR_TAXON_RANKS = new Set([
  'domain',
  'acellular root',
  'superkingdom',
  'kingdom',
  'phylum',
  'class',
  'order',
  'family',
  'genus',
  'species',
])

export function useTreeSimplified() {
  return useState<boolean>('species-tree-simplified', () => true)
}
