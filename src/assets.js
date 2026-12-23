// Loads the packed Blender models. `models.boat.body` is a clone-ready node, keyed by file and node name;
// `spawn(file)` returns a fresh copy of the whole model with its named parts.
import { BufferAttribute, Group, RepeatWrapping, TextureLoader } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { atmosphere } from './sky.js'

const urls = import.meta.glob('./assets/*.glb', { eager: true, query: '?url', import: 'default' })
const maps = import.meta.glob('./assets/*.webp', { eager: true, query: '?url', import: 'default' })
const base = path => path.match(/(\w+)\.\w+$/)[1]

export const models = {}
export const textures = {}

const GLOW = { lampglass: ['#ffb866', 6], buoylamp: ['#ff3b1c', 7], eye: ['#ffb01c', .45] }

const sway = shader => {
  shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
    #include <begin_vertex>
    float phase = uTime * 1.4 + instanceMatrix[3].x + instanceMatrix[3].z * .7;
    transformed.x += (sin(phase) + .4 * sin(phase * 2.7 + position.y)) * .0035 * position.y * position.y;`)
}
const paint = shader => {
  shader.uniforms.uPaint = boatPaint
  shader.fragmentShader = 'uniform vec3 uPaint;\n' + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */`
    #include <map_fragment>
    diffuseColor = vec4(mix(diffuseColor.rgb, diffuseColor.rgb * uPaint, clamp(diffuseColor.a * 2. - 1., 0., 1.)), 1.);`)
}
const PATCHES = { spruce: sway, birch: sway, reeds: sway, boat: paint }

/** Livery colour, shared by every boat material. */
export const boatPaint = { value: null }

function dress(material, file) {
  const [color, power] = GLOW[material.name] ?? []
  if (color) {
    material.emissive.set(color)
    material.emissiveIntensity = power
  }
  if (material.map) {
    material.map.anisotropy = 8
    material.transparent = false
    material.depthWrite = true
  }
  return atmosphere(material, material.map && PATCHES[file])
}

// Undo quantisation so vertex shaders can work in metres.
function flatten(mesh) {
  mesh.updateMatrix()
  const { position } = mesh.geometry.attributes
  const metres = new BufferAttribute(new Float32Array(position.count * 3), 3)
  for (let i = 0; i < position.count; i++) metres.setXYZ(i, position.getX(i), position.getY(i), position.getZ(i))
  mesh.geometry.setAttribute('position', metres.applyMatrix4(mesh.matrix))
  mesh.geometry.computeBoundingSphere()
  mesh.geometry.computeBoundingBox()
  mesh.position.set(0, 0, 0)
  mesh.scale.set(1, 1, 1)
}

export async function loadAssets(onProgress) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const jobs = [
    ...Object.entries(urls).map(async ([path, url]) => {
      const file = base(path), { scene } = await loader.loadAsync(url), seen = new Set()
      scene.traverse(o => {
        if (!o.isMesh) return
        flatten(o)
        o.castShadow = o.receiveShadow = true
        if (!seen.has(o.material)) seen.add(dress(o.material, file))
      })
      models[file] = Object.fromEntries(scene.children.map(node => [node.name, node]))
    }),
    ...Object.entries(maps).map(async ([path, url]) => {
      const t = textures[base(path)] = await new TextureLoader().loadAsync(url)
      t.wrapS = t.wrapT = RepeatWrapping
      t.anisotropy = 8
    }),
  ]
  let done = 0
  await Promise.all(jobs.map(j => j.then(() => onProgress(++done / jobs.length))))
}

export function spawn(file) {
  const g = new Group()
  g.parts = {}
  for (const [key, node] of Object.entries(models[file])) g.add(g.parts[key] = node.clone())
  return g
}

/** The mesh behind a single-part model, for instancing. */
export const meshOf = file => {
  let mesh
  models[file].body.traverse(o => { mesh ??= o.isMesh ? o : undefined })
  return mesh
}
