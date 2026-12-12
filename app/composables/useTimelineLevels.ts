import { computed } from '#imports'
import { useStorage } from '@vueuse/core'

export type TimelineLevelKey = 'periods' | 'eras' | 'eons'

export interface TimelineLevelsState {
  periods: boolean
  eras: boolean
  eons: boolean
}

const STORAGE_KEY = 'tree-of-life-timeline-levels'

const DEFAULT_LEVELS: TimelineLevelsState = {
  periods: false,
  eras: true,
  eons: false,
}

export function useTimelineLevels() {
  const levels = useStorage<TimelineLevelsState>(STORAGE_KEY, { ...DEFAULT_LEVELS })

  function toggleLevel(key: TimelineLevelKey) {
    const next: TimelineLevelsState = {
      ...levels.value,
      [key]: !levels.value[key],
    }
    // Always keep at least one timescale level visible
    if (!next.periods && !next.eras && !next.eons) {
      return
    }
    levels.value = next
  }

  function resetLevels() {
    levels.value = { ...DEFAULT_LEVELS }
  }

  const activeCount = computed(
    () => (levels.value.periods ? 1 : 0) + (levels.value.eras ? 1 : 0) + (levels.value.eons ? 1 : 0)
  )

  return {
    levels,
    activeCount,
    toggleLevel,
    resetLevels,
  }
}
