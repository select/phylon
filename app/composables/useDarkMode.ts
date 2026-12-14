import { onMounted, useState } from '#imports'

const STORAGE_KEY = 'tree-of-life-theme-dark'
const BACKGROUND = { dark: '#191919', light: '#ffffff' } as const

/**
 * Dark/light mode state. The initial class is applied by an inline head script
 * (see nuxt.config.ts) to avoid a flash; this composable syncs with it on mount.
 */
export function useDarkMode() {
  const isDark = useState<boolean>('dark-mode', () => true)

  onMounted(() => {
    isDark.value = document.documentElement.classList.contains('dark')
  })

  function apply(dark: boolean) {
    isDark.value = dark
    const root = document.documentElement
    root.classList.toggle('dark', dark)
    root.style.backgroundColor = dark ? BACKGROUND.dark : BACKGROUND.light
    localStorage.setItem(STORAGE_KEY, String(dark))
  }

  function toggle() {
    apply(!isDark.value)
  }

  return { isDark, toggle, setDark: apply }
}
