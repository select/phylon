# Tree of Life — Agent Guidelines

## Verification & Checks

- **Fast incremental check (~7s):** Run `pnpm check` (`oxfmt && oxlint && vue-tsc --noEmit`) after edits instead of running a full production build every turn.
- **Full production build check (~25s):** Run `pnpm build:check` (outputs to `/tmp/tree-of-life-build` and cleans up) only once at the end of a feature or when changing `nuxt.config.ts`, `server/`, or routing/build configuration.
- **If `.nuxt` types are stale** (e.g. after adding new pages/composables/auto-imports or fresh install): run `pnpm typecheck` (`nuxt typecheck`) once to regenerate `.nuxt/` before using `pnpm check`.
- Do not modify `eslint.config.ts` without explicit user approval.

## Code & UI Conventions

- **Explicit imports:** `nuxt-explicit-imports` is in `strict` mode—import `#imports`, components, and `globalThis.$fetch` explicitly.
- **Icons:** Zero emojis in `app/`; use Iconify classes (`i-mdi-*`, `i-carbon-*`).
- **Database & ignored data:** `data/genomes.db` and `data/human-pdb/` are gitignored.
