import {
  defineConfig,
  presetAttributify,
  presetIcons,
  presetTypography,
  transformerDirectives,
  transformerVariantGroup,
} from 'unocss'
import presetWind from '@unocss/preset-wind4'

export default defineConfig({
  presets: [
    presetWind(),
    presetAttributify(),
    presetIcons({
      scale: 1.2,
      warn: true,
      collections: {
        mdi: () => import('@iconify-json/mdi/icons.json').then(i => i.default),
        carbon: () => import('@iconify-json/carbon/icons.json').then(i => i.default),
        'material-symbols-light': () =>
          import('@iconify-json/material-symbols-light/icons.json').then(i => i.default),
      },
    }),
    presetTypography(),
  ],
  transformers: [transformerDirectives(), transformerVariantGroup()],
  shortcuts: {
    // Notion-like primitives
    'page-column': 'mx-auto w-full max-w-[900px] px-6 md:px-24',
    'page-column-wide': 'mx-auto w-full max-w-[1280px] px-6 md:px-24',
    'n-hover': 'transition-colors duration-100 hover:bg-theme-hover',
    'n-btn':
      'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-theme-textmuted n-hover hover:text-theme-text cursor-pointer select-none',
    'n-input':
      'w-full rounded-md border border-theme-border bg-theme-input px-2.5 py-1.5 text-sm text-theme-text outline-none transition-shadow placeholder:text-theme-textmuted/70 focus:(border-theme-accent ring-3 ring-theme-accent/20)',
    'n-chip':
      'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium leading-tight whitespace-nowrap',
    'n-card': 'rounded-lg border border-theme-border bg-theme-background',
    'n-link':
      'text-theme-text underline decoration-theme-textmuted/40 underline-offset-3 hover:decoration-theme-text transition-colors',
    'n-th':
      'h-8 px-2 text-left text-xs font-normal text-theme-textmuted whitespace-nowrap border-b border-theme-border',
    'n-td': 'h-9 px-2 py-1.5 text-sm border-b border-theme-border align-middle',
    'n-divider': 'h-px w-full bg-theme-border',
    skeleton: 'bg-theme-hover animate-pulse rounded',
  },
  preflights: [
    {
      getCSS: () => `
        :root {
          --theme-background: #ffffff;
          --theme-sidebar: #f7f7f5;
          --theme-surface: #f7f7f5;
          --theme-input: #ffffff;
          --theme-text: #37352f;
          --theme-text-muted: #787774;
          --theme-primary: #37352f;
          --theme-secondary: #787774;
          --theme-accent: #2383e2;
          --theme-border: #e9e9e7;
          --theme-hover: rgba(55, 53, 47, 0.06);
          --theme-selection: rgba(35, 131, 226, 0.14);
          /* Keep in sync with HABITAT_PALETTE in app/utils/habitatStyle.ts */
          --habitat-fill-strong: rgba(224, 62, 62, 0.30);
          --habitat-fill-weak: rgba(224, 62, 62, 0.14);
          --habitat-stroke: #c4302b;
          --habitat-point: #b42822;
          color-scheme: light;
        }
        .dark {
          --theme-background: #191919;
          --theme-sidebar: #202020;
          --theme-surface: #252525;
          --theme-input: #202020;
          --theme-text: rgba(255, 255, 255, 0.81);
          --theme-text-muted: #9b9b9b;
          --theme-primary: rgba(255, 255, 255, 0.81);
          --theme-secondary: #9b9b9b;
          --theme-accent: #2383e2;
          --theme-border: #2f2f2f;
          --theme-hover: rgba(255, 255, 255, 0.055);
          --theme-selection: rgba(35, 131, 226, 0.28);
          /* Keep in sync with HABITAT_PALETTE in app/utils/habitatStyle.ts */
          --habitat-fill-strong: rgba(255, 92, 77, 0.34);
          --habitat-fill-weak: rgba(255, 92, 77, 0.16);
          --habitat-stroke: #ff7b6e;
          --habitat-point: #ff8a7e;
          color-scheme: dark;
        }
        ::selection {
          background: var(--theme-selection);
        }
        body {
          scrollbar-width: auto;
          scrollbar-color: var(--theme-border) var(--theme-background);
          line-height: 1.5;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
          background-color: var(--theme-background);
          color: var(--theme-text);
        }
        body::-webkit-scrollbar {
          width: 12px;
        }
        body::-webkit-scrollbar-track {
          background: var(--theme-background);
          border-radius: 6px;
        }
        body::-webkit-scrollbar-thumb {
          background: var(--theme-border);
          border-radius: 6px;
        }
        body::-webkit-scrollbar-thumb:hover {
          background: var(--theme-selection);
        }

        .scrollbar-thin {
          scrollbar-width: thin;
          scrollbar-color: var(--theme-border) transparent;
        }
        .scrollbar-thin::-webkit-scrollbar {
          width: 8px;
          height: 8px;
        }
        .scrollbar-thin::-webkit-scrollbar-track {
          background: transparent;
        }
        .scrollbar-thin::-webkit-scrollbar-thumb {
          background: var(--theme-border);
          border-radius: 4px;
        }
        .scrollbar-thin::-webkit-scrollbar-thumb:hover {
          background: var(--theme-selection);
        }

        .scrollbar-hidden {
          scrollbar-width: none;
          -ms-overflow-style: none;
        }
        .scrollbar-hidden::-webkit-scrollbar {
          display: none;
        }
      `,
    },
  ],
  theme: {
    font: {
      sans: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Helvetica, "Apple Color Emoji", Arial, sans-serif, "Segoe UI Emoji", "Segoe UI Symbol"',
      mono: '"SFMono-Regular", Menlo, Consolas, "PT Mono", "Liberation Mono", Courier, monospace',
    },
    colors: {
      theme: {
        background: 'var(--theme-background)',
        surface: 'var(--theme-surface)',
        text: 'var(--theme-text)',
        textmuted: 'var(--theme-text-muted)',
        primary: 'var(--theme-primary)',
        secondary: 'var(--theme-secondary)',
        accent: 'var(--theme-accent)',
        border: 'var(--theme-border)',
        selection: 'var(--theme-selection)',
        sidebar: 'var(--theme-sidebar)',
        input: 'var(--theme-input)',
        hover: 'var(--theme-hover)',
      },
      primary: '#525252',
      secondary: '#737373',
      gray: {
        50: '#fafafa',
        100: '#f5f5f5',
        200: '#e5e5e5',
        300: '#d4d4d4',
        400: '#a3a3a3',
        500: '#737373',
        600: '#525252',
        700: '#404040',
        800: '#262626',
        900: '#171717',
        950: '#0a0a0a',
      },
    },
  },
  safelist: ['font-sans', 'scrollbar-thin', 'scrollbar-hidden', 'skeleton'],
})
