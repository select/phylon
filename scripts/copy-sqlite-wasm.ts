/**
 * Copy SQLite WASM assets into public/sqlite-wasm/ so the Web Worker can load them.
 * Runs automatically on postinstall and can be invoked directly via `tsx scripts/copy-sqlite-wasm.ts`.
 */

import { existsSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const CANDIDATE_SOURCE_DIRS = [
  join(process.cwd(), 'node_modules/@sqlite.org/sqlite-wasm/sqlite-wasm/jswasm'),
  join(process.cwd(), 'node_modules/@sqlite.org/sqlite-wasm/dist'),
]
const TARGET_DIR = join(process.cwd(), 'public/sqlite-wasm')

const REQUIRED_FILES = ['sqlite3.wasm'] as const
const OPTIONAL_FILES = ['sqlite3.js', 'sqlite3-opfs-async-proxy.js'] as const

async function copyWasmFiles() {
  const sourceDir = CANDIDATE_SOURCE_DIRS.find(dir => existsSync(join(dir, 'sqlite3.wasm')))
  if (!sourceDir) {
    throw new Error(
      `Could not find sqlite3.wasm in any expected location:\n${CANDIDATE_SOURCE_DIRS.join('\n')}`
    )
  }

  await mkdir(TARGET_DIR, { recursive: true })

  for (const file of REQUIRED_FILES) {
    const src = join(sourceDir, file)
    const dst = join(TARGET_DIR, file)
    await copyFile(src, dst)
    console.log(`Copied required asset: ${file}`)
  }

  for (const file of OPTIONAL_FILES) {
    const src = join(sourceDir, file)
    if (!existsSync(src)) continue
    const dst = join(TARGET_DIR, file)
    await copyFile(src, dst)
    console.log(`Copied optional asset: ${file}`)
  }

  console.log(`SQLite WASM assets staged in ${TARGET_DIR}`)
}

copyWasmFiles().catch(error => {
  console.error('Failed to copy SQLite WASM files:', error)
  process.exit(1)
})
