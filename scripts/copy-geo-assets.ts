import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rootDir = resolve(__dirname, '..')
const destDir = resolve(rootDir, 'public/geo')
const srcDir = resolve(rootDir, 'node_modules/world-atlas')

mkdirSync(destDir, { recursive: true })

for (const file of ['land-110m.json', 'land-50m.json']) {
  copyFileSync(resolve(srcDir, file), resolve(destDir, file))
}

console.log('Copied Natural Earth basemap TopoJSON files to public/geo/')
