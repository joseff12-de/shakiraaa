// Raw Blender exports (blender/out) -> compact game assets (src/assets).
import { readdir, stat, writeFile } from 'node:fs/promises'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, listTextureSlots, meshopt, prune, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const src = 'blender/out', dst = 'src/assets'
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const HERO = new Set(['boat.glb', 'pike.glb'])

// Quantisation rewrites the transform of the node that owns the mesh, so move every
// mesh into a child and leave the named parent as a clean animation pivot.
const keepPivots = doc => {
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (mesh) node.setMesh(null).addChild(doc.createNode(`${node.getName()}_mesh`).setMesh(mesh))
  }
}

const textures = hero => async doc => {
  doc.createExtension(EXTTextureWebP).setRequired(true)
  for (const t of doc.getRoot().listTextures()) {
    const slot = listTextureSlots(t).join()
    const color = /baseColor/.test(slot), normal = /normal/.test(slot)
    const image = sharp(t.getImage()).resize({ width: hero && (color || normal) ? 2048 : 1024, withoutEnlargement: true })
    // The repaint mask lives in alpha. Keep it off zero, or encoders and browsers discard the colour below it.
    if (color && !(await image.stats()).isOpaque) image.linear([1, 1, 1, .5], [0, 0, 0, 127])
    t.setImage(await image.webp({ quality: color ? 82 : normal ? 80 : 68 }).toBuffer()).setMimeType('image/webp')
  }
}

await MeshoptEncoder.ready
let total = 0
for (const file of (await readdir(src)).filter(f => f.endsWith('.glb'))) {
  const doc = await io.read(`${src}/${file}`)
  await doc.transform(
    dedup(), weld(), prune({ keepAttributes: false }), textures(HERO.has(file)), keepPivots,
    meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 13 }),
  )
  await writeFile(`${dst}/${file}`, await io.writeBinary(doc))
  const { size } = await stat(`${dst}/${file}`)
  console.log(file, (size / 1e6).toFixed(2), 'MB')
  total += size
}
for (const name of ['sea', 'sky']) await sharp(`${src}/${name}.png`).webp({ quality: 88 }).toFile(`${dst}/${name}.webp`)
console.log('total', (total / 1e6).toFixed(2), 'MB')
