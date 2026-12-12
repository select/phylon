import { useState } from '#imports'
import type { SpeciesRow } from '#shared/types/genomes'

export function useSelectedSpecies() {
  return useState<SpeciesRow | null>('selected-species', () => null)
}
