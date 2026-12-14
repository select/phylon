import { computed } from '#imports'
import { useMediaQuery } from '@vueuse/core'

/**
 * Whether hover preview popups (tree nodes, table rows) should be shown.
 * Disabled on small screens and touch-only devices, where a tap would both
 * open the popup and trigger the row/node action, which is confusing.
 */
export function useHoverPreviews() {
  const isSmallScreen = useMediaQuery('(max-width: 767px)')
  const noHover = useMediaQuery('(hover: none)')
  return computed(() => !isSmallScreen.value && !noHover.value)
}
