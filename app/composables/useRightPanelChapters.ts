import { computed } from '#imports'
import { useLocalStorage } from '@vueuse/core'

const STORAGE_KEY = 'tree-of-life-right-panel-folded-chapters'

export function useRightPanelChapters() {
  const foldedMap = useLocalStorage<Record<string, boolean>>(
    STORAGE_KEY,
    {},
    { initOnMounted: true }
  )

  function isFolded(key: string): boolean {
    return Boolean(foldedMap.value[key])
  }

  function setFolded(key: string, folded: boolean) {
    if (folded) {
      foldedMap.value = { ...foldedMap.value, [key]: true }
    } else if (key in foldedMap.value) {
      const next = { ...foldedMap.value }
      delete next[key]
      foldedMap.value = next
    }
  }

  function toggleFolded(key: string) {
    setFolded(key, !isFolded(key))
  }

  return {
    foldedMap: computed(() => foldedMap.value),
    isFolded,
    setFolded,
    toggleFolded,
  }
}
