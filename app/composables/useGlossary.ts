import { useState } from '#imports'
import type { GlossaryTermId } from '~/utils/glossary'

export function useGlossaryOpen() {
  return useState<boolean>('glossary-open', () => false)
}

export function useGlossaryTerm() {
  return useState<GlossaryTermId | null>('glossary-term', () => null)
}

export function useGlossary() {
  const glossaryOpen = useGlossaryOpen()
  const selectedGlossaryTerm = useGlossaryTerm()

  function openGlossary(termId: GlossaryTermId | null = null) {
    selectedGlossaryTerm.value = termId
    glossaryOpen.value = true
  }

  function closeGlossary() {
    glossaryOpen.value = false
    selectedGlossaryTerm.value = null
  }

  return {
    glossaryOpen,
    selectedGlossaryTerm,
    openGlossary,
    closeGlossary,
  }
}
