export interface NavItem {
  to: string
  label: string
  emoji: string
  description: string
}

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Species',
    emoji: 'i-mdi-microscope',
    description: 'Database of every RefSeq species with a genome assembly',
  },
]

export function findNavItem(path: string): NavItem | undefined {
  if (path === '/' || path.startsWith('/species')) return NAV_ITEMS[0]
  return NAV_ITEMS.find(item => path.startsWith(item.to))
}
