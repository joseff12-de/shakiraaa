// The flooded village: recycled wooded banks and an endless course of obstacles laid around a wandering safe lane.
import { CatmullRomCurve3, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Raycaster, TubeGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { meshOf, models, spawn, twin } from './assets.js'
import { atmosphere } from './sky.js'
import { waveHeight } from './sea.js'

const { clamp, euclideanModulo, lerp, randFloatSpread: spread } = MathUtils
const CHUNK = 64, CHUNKS = 7, BANK = 19.5
export const ROOF = { half: 3.7, run: 5, ridge: 2.35 }

const pick = list => list[Math.random() * list.length | 0]
const scatter = (mesh, spots) => {
  const m = new InstancedMesh(mesh.geometry, mesh.material, spots.length), matrix = new Matrix4()
  spots.forEach(([x, y, z, s, a, tilt = 0], i) => m.setMatrixAt(i, matrix.compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(tilt, 1, 0).normalize(), a), new Vector3(s, s * (1 + spread(.14)), s))))
  m.computeBoundingSphere()
  m.castShadow = m.receiveShadow = true
  return m
}

function wires() {
  const parts = []
  for (const [x, y] of [[-1, 5.65], [-.4, 6.4], [.4, 6.4], [1, 5.65]]) for (let i = 0; i < 2; i++) {
    const z = i * 32
    parts.push(new TubeGeometry(new CatmullRomCurve3([0, .25, .5, .75, 1].map(t => new Vector3(x, y - 4 * t * (1 - t) * 1.1, z + t * 32))), 10, .022, 3))
  }
  return mergeGeometries(parts)
}

/** What each course object does on contact. Circles are [dx, dz, radius]. */
const KINDS = {
  rockA: { model: 'rocks', part: 'rockA', top: 1.7, circles: [[0, 0, 1.75]] },
  rockB: { model: 'rocks', part: 'rockB', top: 1.3, circles: [[0, 0, 1.55]] },
  snag: { model: 'snag', top: 2.4, circles: [[0, 0, 1.0]] },
  pole: { model: 'pole', top: 7, circles: [[0, 0, .3]] },
  wreck: { model: 'wreck', top: 3, circles: [[0, -4, 1.9], [0, 0, 2.1], [0, 4, 1.9]] },
  tower: { model: 'tower', top: 40, circles: [[0, 0, 4.5]] },
  izba: { model: 'izba' },
  buoy: { model: 'buoy', float: .1, circles: [[0, 0, .7]], top: 1.6 },
  mine: { model: 'mine', float: .28, circles: [[0, 0, 1.0]], top: 1.3 },
  carp: { model: 'carp', pickup: 1.7 },
  canister: { model: 'canister', pickup: 1.9, float: .35 },
  ring: { model: 'ring', pickup: 1.9, float: .22 },
}

export class Level {
  root = new Group()
  things = []
  strikes = []
  back = 70 // how far behind the boat the banks reach

  constructor(high) {
    this.chunks = Array.from({ length: CHUNKS * 2 }, (_, i) => this.chunk(i % 2 ? 1 : -1, high ? 1 : .55))
    this.root.add(...this.chunks)
    this.gulls = Array.from({ length: 5 }, () => {
      const g = spawn('gull')
      g.scale.setScalar(1.5)
      g.orbit = { r: 7 + Math.random() * 12, a: Math.random() * 6.28, y: 8 + Math.random() * 8, w: .35 + Math.random() * .3 }
      this.root.add(g)
      return g
    })
    this.reset()
  }

  chunk(side, density) {
    const g = new Group(), land = models.bank.body.clone(), ray = new Raycaster(), down = new Vector3(0, -1, 0)
    g.add(land)
    land.updateMatrixWorld(true)
    const groundAt = (x, z) => { ray.set(new Vector3(x, 60, z), down); return ray.intersectObject(land, true)[0]?.point.y ?? 0 }
    const mesh = meshOf('bank'), { min, max } = mesh.geometry.boundingBox, z = () => lerp(min.z, max.z, Math.random())
    const plant = (count, from, to, size, vary, bias = 1) => Array.from({ length: Math.round(count * density) }, () => {
      const x = lerp(from, to, Math.random() ** bias), pz = z()
      return [x, groundAt(x, pz) - .12, pz, size * (1 - vary / 2 + Math.random() * vary), Math.random() * 6.28, spread(.06)]
    })
    const reeds = plant(30, -1.6, 1.6, 1, .6).map(p => [p[0], Math.max(p[1], -.7), ...p.slice(2)])
    const plants = [scatter(meshOf('spruce'), plant(34, 9, 46, 1.15, .7, 1.4)), scatter(meshOf('birch'), plant(11, 4.5, 20, 1.1, .5)), scatter(meshOf('reeds'), reeds)]
    g.add(...plants)
    g.twins = plants.map(twin)
    if (side < 0) {
      this.wire ??= new Mesh(wires(), atmosphere(new MeshStandardMaterial({ color: '#14181a', roughness: .6 })))
      const line = new Group()
      for (const dz of [0, 32]) { const p = spawn('pole'); p.position.z = dz; line.add(p); g.twins.push(...p.twins) }
      line.add(this.wire.clone())
      line.position.set(-3.4, -.4, min.z)
      g.add(line)
    } else if (Math.random() < .75) {
      const house = spawn('izba')
      house.position.set(-1.2, -.5, spread(40))
      house.rotation.set(.05, spread(1.2), spread(.24))
      g.add(house)
      g.twins.push(...house.twins)
    }
    if (side < 0) g.rotation.y = Math.PI
    g.side = side
    return g
  }

  reset() {
    for (const t of this.things) this.root.remove(t.node)
    this.things.length = this.strikes.length = 0
    this.cursor = -70
    this.lane = 0
    this.sinceStrike = 0
    this.count = 0
    this.chunks.forEach((c, i) => { c.position.set(c.side * BANK, 0, 40 - (i >> 1) * CHUNK) })
  }

  add(kind, x, z, extra = {}) {
    const k = KINDS[kind]
    const node = spawn(k.model, k.part && [k.part])
    if (k.part) node.parts[k.part].position.set(0, 0, 0)
    const t = { kind, ...k, node, x, z, y: 0, phase: Math.random() * 6.28, ...extra }
    if (kind === 'rockA' || kind === 'rockB') { node.rotation.y = Math.random() * 6.28; node.scale.setScalar(.95 + Math.random() * .25) }
    if (kind === 'snag') node.rotation.y = Math.random() * 6.28
    if (kind === 'wreck') node.rotation.y = pick([0, Math.PI]) + spread(.2)
    if (kind === 'pole') node.rotation.z = spread(.3)
    if (kind === 'carp') node.scale.setScalar(1.25)
    node.position.set(x, 0, z)
    this.root.add(node)
    this.things.push(t)
    return t
  }

  carps(n, x, z, step, height = () => 0) { for (let i = 0; i < n; i++) this.add('carp', typeof x === 'function' ? x(i / Math.max(1, n - 1)) : x, z - i * step, { lift: height(i / Math.max(1, n - 1)) }) }

  /** Lays the next segment of the course. */
  extend(stage, hunted, hurt) {
    const n = ++this.count, gap = clamp(33 - stage * 2.2 - n * .05, 23, 33), old = this.lane
    this.lane = clamp(old + spread(2 * Math.min(10, gap * .34)), -9.5, 9.5)
    const { lane } = this, z = this.cursor, away = min => { let x; do x = spread(25); while (Math.abs(x - lane) < min); return x }

    if (hunted && ++this.sinceStrike > (n < 6 ? 2 : pick([1, 2, 2, 3]))) {
      this.sinceStrike = 0
      const at = z - 34, x = spread(17), mines = [x]
      if (stage > 1) mines.push(clamp(x + (x > 0 ? -1 : 1) * (8 + Math.random() * 5), -11, 11))
      for (const m of mines) this.add('mine', m, at)
      this.strikes.push({ z: at, leap: n > 5 && Math.random() < .45 })
      this.cursor = at - 26
      return
    }

    const segment = n < 3 ? 'carps' : n === 4 || n % 19 === 0 ? 'roof' : n % 23 === 0 ? 'tower' : pick(['rocks', 'rocks', 'snags', 'poles', 'roof', 'wreck', 'carps', 'buoys', stage ? 'mines' : 'rocks'])
    if (segment === 'roof') {
      const x = lane * .7
      this.add('izba', x, z - 6)
      const speed = 25 + stage * 1.5
      this.carps(7, x, z - 10, speed * .155, u => 3.1 + 12 * u * (1 - u) * 1.05)
      if (Math.random() < .7) this.add(pick(['rockA', 'snag']), x + (x > 0 ? -1 : 1) * (7 + Math.random() * 3), z - 4)
      this.cursor = z - 48
      return
    }
    if (segment === 'tower') {
      const x = pick([-1, 1]) * (1 + Math.random() * 3)
      this.add('tower', x, z - 10)
      this.lane = x > 0 ? -8 : 8
      this.carps(8, u => lerp(old, this.lane, Math.sin(Math.min(1, u * 1.6) * 1.57)), z + 8, 4.2)
      this.cursor = z - 40
      return
    }
    if (segment === 'wreck') {
      this.add('wreck', away(6.2), z - 6)
      if (Math.random() < .5) this.add('buoy', away(4), z + 8)
      this.cursor = z - gap - 6
    } else if (segment === 'carps') {
      this.carps(6, u => lerp(old, lane, u), z, 3.6)
      this.cursor = z - gap
    } else {
      const kinds = { rocks: ['rockA', 'rockB', 'rockA'], snags: ['snag', 'rockB'], poles: ['pole', 'pole', 'snag'], buoys: ['buoy', 'buoy', 'buoy', 'rockB'], mines: ['mine', 'rockA'] }[segment]
      const many = clamp(2 + stage * .5 + Math.random() * 1.6, 2, 5) | 0
      for (let i = 0; i < many; i++) this.add(pick(kinds), away(3.7), z - spread(9))
      if (Math.random() < .55) this.carps(4, u => lerp(old, lane, .5 + u * .5), z + 6, 3.4)
      this.cursor = z - gap
    }
    if (n % 4 === 0) this.add('canister', clamp(lane + spread(9), -11, 11), this.cursor + 12)
    if (hurt && n % 7 === 0) this.add('ring', clamp(lane + spread(12), -11, 11), this.cursor + 14)
  }

  /** Height of the roof under a point, or -Infinity. Slopes run along the direction of travel. */
  ramp = (x, z) => {
    for (const t of this.things) if (t.kind === 'izba' && Math.abs(x - t.x) < ROOF.half && Math.abs(z - t.z) < ROOF.run) return ROOF.ridge * (1 - Math.abs(z - t.z) / ROOF.run)
    return -Infinity
  }

  drop(thing) {
    thing.gone = true
    this.root.remove(thing.node)
  }

  update(dt, time, boat, stage, hunted, hurt) {
    while (this.cursor > boat.z - 330) this.extend(stage, hunted, hurt)
    for (const { position, twins } of this.chunks) {
      while (position.z > boat.z + this.back) position.z -= CHUNK * CHUNKS
      while (position.z < boat.z + this.back - CHUNK * CHUNKS) position.z += CHUNK * CHUNKS
      for (const near of twins) near(Math.abs(position.z - boat.z) < 75)
    }
    for (const t of this.things) {
      if (t.z > boat.z + 26) this.drop(t)
      if (t.gone) continue
      const { node } = t
      for (const near of node.twins) near(boat.z - t.z < 60)
      if (t.float !== undefined) {
        node.position.y = waveHeight(t.x, t.z) + t.float
        node.rotation.set(Math.sin(time * 1.3 + t.phase) * .10, t.phase + time * (t.pickup ? 1.4 : .1), Math.cos(time * 1.1 + t.phase) * .10)
        t.y = node.position.y
      }
      if (t.kind === 'carp') {
        // Little leaps in place on the water; a steady spin when strung above a roof.
        const u = euclideanModulo(time * 1.25 + t.z * .06, 1), leap = t.lift ? t.lift : .25 + 3.2 * u * (1 - u)
        node.position.y = t.y = leap
        node.rotation.set(t.lift ? .2 : (1 - 2 * u) * .9, t.lift ? time * 2.4 + t.z * .2 : 0, 0)
      }
      if (t.knocked) {
        t.vy -= 14 * dt
        t.lift = (t.lift ?? 0) + t.vy * dt
        t.x += t.vx * dt; t.z -= boat.speed * .8 * dt
        node.position.set(t.x, Math.max(t.lift, 0) + .1, t.z)
        node.rotation.x += dt * 9
      }
    }
    this.things = this.things.filter(t => !t.gone)
    for (const g of this.gulls) {
      const o = g.orbit, a = o.a + time * o.w
      g.position.set(Math.cos(a) * o.r, o.y + Math.sin(time * .7 + o.a), boat.z - 42 + Math.sin(a) * o.r * 1.6)
      g.rotation.y = -a + Math.PI
      const flap = Math.sin(time * 7 + o.a * 5) * (.25 + .35 * Math.max(0, Math.sin(time * .6 + o.a)))
      g.parts.wingL.rotation.z = -flap; g.parts.wingR.rotation.z = flap
    }
  }
}
