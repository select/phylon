/**
 * One-off pipeline for the 3D scale comparison models in public/models/scale/.
 * Downloads the source GLBs from Poly Pizza (see public/models/scale/CREDITS.md),
 * strips textures and unused animations, then prunes, welds and meshopt-compresses them.
 *
 * The gltf-transform tooling is intentionally not a project dependency. Run in a scratch dir:
 *   npm i @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer
 *   node /path/to/tree-of-life/scripts/optimize-scale-models.mjs /path/to/tree-of-life/public/models/scale
 */
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

const SOURCES = {
  human: 'https://static.poly.pizza/3746be88-6799-4817-929b-6bc067c47caa.glb',
  rat: 'https://static.poly.pizza/64cb7150-8031-44ab-a0c9-e1529a572b23.glb',
  ant: 'https://static.poly.pizza/9827a610-80a9-4fb9-b04d-8cbab017449d.glb',
  elephant: 'https://static.poly.pizza/2bc73032-37c9-4276-a620-437df45db428.glb',
  whale: 'https://static.poly.pizza/7300e697-2543-4a9a-a77d-dedf29251fd7.glb',
  sequoia: 'https://static.poly.pizza/76766a23-4768-458f-8010-0fb75d1e1325.glb',
  car: 'https://static.poly.pizza/59a67a6c-490e-472e-bae6-5a4d2541f1c7.glb',
  house: 'https://static.poly.pizza/81ce2988-6651-473c-bc27-b826c4cfcc07.glb',
  'building-large': 'https://static.poly.pizza/33f4df33-3385-452c-8f8a-d82cd8f02842.glb',
  'building-small': 'https://static.poly.pizza/23f5c878-1de4-4816-b227-9fc79adb6216.glb',
  'building-low': 'https://static.poly.pizza/515a241c-95c3-4d36-a603-7fa1b127590f.glb',
  skyscraper: 'https://static.poly.pizza/71ba3a39-2aab-44e8-92f2-99bf5d0ba4f7.glb',
  'skyscraper-slim': 'https://static.poly.pizza/ae25e8bd-e0f7-4831-accd-190ae8ce6439.glb',
  mountain: 'https://static.poly.pizza/fdad940c-9adb-404a-acd0-bd728e8e3159.glb',
}

/** Animation clip to keep (renamed to "Idle"); everything else is dropped. */
const KEEP_ANIMATION = { human: 'Man_Idle', rat: 'Rat_Idle', whale: 'Swim' }

/** Building kit pieces stay uncompressed so the scene can merge them into city blocks. */
const UNCOMPRESSED = /^(building|skyscraper)/

const outDir = process.argv[2] ?? 'public/models/scale'
fs.mkdirSync(outDir, { recursive: true })
await MeshoptEncoder.ready
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })

for (const [name, url] of Object.entries(SOURCES)) {
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer())
  const doc = await io.readBinary(buf)
  const root = doc.getRoot()
  for (const anim of root.listAnimations()) {
    const keep = KEEP_ANIMATION[name]
    if (keep && anim.getName().endsWith(keep)) anim.setName('Idle')
    else anim.dispose()
  }
  for (const mat of root.listMaterials()) {
    mat.setBaseColorTexture(null)
    mat.setNormalTexture(null)
    mat.setEmissiveTexture(null)
    mat.setMetallicRoughnessTexture(null)
    mat.setOcclusionTexture(null)
  }
  for (const tex of root.listTextures()) tex.dispose()
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives())
      for (const sem of prim.listSemantics())
        if (/^(TEXCOORD|COLOR|TANGENT)/.test(sem)) prim.setAttribute(sem, null)
  await doc.transform(prune(), dedup(), weld())
  if (!UNCOMPRESSED.test(name))
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  await io.write(`${outDir}/${name}.glb`, doc)
  console.log(name.padEnd(16), fs.statSync(`${outDir}/${name}.glb`).size)
}
