// Loads the packed Blender models. `models.boat.body` is a clone-ready node, keyed by file and node name;
// `spawn(file)` returns a fresh copy of the whole model with its named parts. Scenery also gets a coarse
// `twin` that shares its vertices and stands in for it in reflections, in shadows and far away.
import { BufferAttribute, BufferGeometry, Group, RepeatWrapping, TextureLoader } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js'
import { atmosphere } from './sky.js'

const urls = import.meta.glob('./assets/*.glb', { eager: true, query: '?url', import: 'default' })
const maps = import.meta.glob('./assets/*.webp', { eager: true, query: '?url', import: 'default' })
const base = path => path.match(/(\w+)\.\w+$/)[1]

/** Render layers: the camera adds VIEW to the default layer, the mirror and the shadow map add ECHO. */
export const VIEW = 1, ECHO = 2

export const models = {}
export const textures = {}

const HEROES = new Set(['boat', 'pike'])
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

// A quarter of the triangles over the same vertices.
function coarsen(geometry) {
  const { index, attributes, boundingBox, boundingSphere } = geometry, target = Math.floor(index.count / 12) * 3
  const [indices] = MeshoptSimplifier.simplify(new Uint32Array(index.array), attributes.position.array, 3, target, .01, ['Permissive'])
  geometry.coarse = Object.assign(new BufferGeometry(), { attributes, boundingBox, boundingSphere }).setIndex(new BufferAttribute(indices, 1))
}

/** Pairs a parented mesh with its coarse twin. Returns the switch between near and far detail. */
export function twin(mesh) {
  const far = mesh.clone()
  far.geometry = mesh.geometry.coarse
  mesh.layers.set(VIEW)
  far.layers.set(ECHO)
  mesh.parent.add(far)
  return near => {
    mesh.visible = near
    near ? far.layers.disable(VIEW) : far.layers.enable(VIEW)
  }
}

export async function loadAssets(onProgress) {
  await MeshoptSimplifier.ready
  MeshoptSimplifier.useExperimentalFeatures = true // 'Permissive'
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const jobs = [
    ...Object.entries(urls).map(async ([path, url]) => {
      const file = base(path), { scene } = await loader.loadAsync(url), seen = new Set()
      scene.traverse(o => {
        if (!o.isMesh) return
        flatten(o)
        if (!HEROES.has(file)) coarsen(o.geometry)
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

export function spawn(file, names = Object.keys(models[file])) {
  const g = new Group(), meshes = []
  g.parts = {}
  for (const name of names) g.add(g.parts[name] = models[file][name].clone())
  g.traverse(o => { if (o.geometry?.coarse) meshes.push(o) })
  g.twins = meshes.map(twin)
  return g
}

/** The mesh behind a single-part model, for instancing. */
export const meshOf = file => {
  let mesh
  models[file].body.traverse(o => { mesh ??= o.isMesh ? o : undefined })
  return mesh
}
