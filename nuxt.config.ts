// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  ssr: false,

  // TypeScript configuration
  typescript: {
    typeCheck: false, // Disable during dev for performance, use pnpm typecheck manually
    tsConfig: {
      compilerOptions: {
        strict: true,
        useUnknownInCatchVariables: true,
      },
    },
  },

  // Modules
  modules: ['@unocss/nuxt', '@pinia/nuxt', '@vueuse/nuxt', 'nuxt-explicit-imports'],

  explicitImports: {
    mode: 'strict',
  },

  css: ['@unocss/reset/tailwind.css'],

  app: {
    baseURL: process.env.NUXT_APP_BASE_URL || '/',
    head: {
      title: 'Tree of Life',
      bodyAttrs: {
        class: 'font-sans',
      },
      script: [
        {
          // Apply dark mode immediately to prevent flash
          innerHTML: `
            (function() {
              const isDark = localStorage.getItem('tree-of-life-theme-dark');
              const prefersDark = isDark === null ? true : isDark === 'true';
              if (prefersDark) {
                document.documentElement.classList.add('dark');
                document.documentElement.style.backgroundColor = '#191919';
              } else {
                document.documentElement.style.backgroundColor = '#ffffff';
              }
            })();
          `,
          type: 'text/javascript',
        },
      ],
      style: [
        {
          innerHTML: `
            html {
              background-color: inherit;
            }
            body {
              margin: 0;
              padding: 0;
              background-color: inherit;
            }
          `,
        },
      ],
    },
  },

  vite: {
    optimizeDeps: {
      exclude: ['@sqlite.org/sqlite-wasm'],
    },
    worker: {
      format: 'es',
    },
  },

  ignore: ['.output', 'dist', 'data'],

  nitro: {
    ...(process.env.NITRO_OUTPUT_DIR ? { output: { dir: process.env.NITRO_OUTPUT_DIR } } : {}),
    routeRules: {
      '/**/*.wasm': {
        headers: {
          'Content-Type': 'application/wasm',
        },
      },
    },
  },
})
