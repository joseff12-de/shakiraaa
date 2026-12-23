// The hunter. Stalks beside the boat, dives, marks a strike on the water, then breaches or leaps onto it.
// Three mines in the mouth and she is caught; `onEvent` reports what happened to the game.
import { Group, MathUtils, MeshDepthMaterial, RGBADepthPacking, Vector3 } from 'three'
import { spawn } from './assets.js'
import { atmosphere } from './sky.js'
import { DROP, MIST, SMOKE, SPRAY } from './fx.js'
import { waveHeight } from './sea.js'

const { damp, clamp, lerp, smoothstep } = MathUtils
const SNOUT = 8.3
export const RING = 3.3

// Head stays rigid (it carries jaw, eyes and fins); everything behind z = -2 swims and curls.
const bodyUniforms = { uCurl: { value: 0 }, uSway: { value: .3 }, uPhase: { value: 0 } }
const bend = shader => {
  Object.assign(shader.uniforms, bodyUniforms)
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
      uniform float uCurl, uSway, uPhase;`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      float nq = max(position.z + 2., 0.), nk = smoothstep(-2., 7., position.z);
      objectNormal = normalize(vec3(objectNormal.x, objectNormal.y, objectNormal.z + uCurl * nq * objectNormal.y - uSway * nk * cos(position.z * .42 - uPhase) * .42 * objectNormal.x));`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      float q = max(position.z + 2., 0.);
      transformed.y -= uCurl * q * q * .5;
      transformed.x += uSway * smoothstep(-2., 7., position.z) * sin(position.z * .42 - uPhase);`)
}

export class Pike {
  root = new Group()

  constructor() {
    const model = spawn('pike'), p = this.parts = model.parts
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
    depth.onBeforeCompile = bend
    p.body.traverse(o => {
      if (!o.isMesh) return
      atmosphere(o.material, bend)
      o.customDepthMaterial = depth
      o.frustumCulled = false
    })
    this.root.add(model)
    this.reset(0)
  }

  reset(stage) {
    this.scale = 1 + stage * .11
    this.root.scale.setScalar(this.scale)
    this.health = 3
    this.state = 'stalk'
    this.t = 0
    this.side = 1
    this.x = 9; this.y = -5; this.z = 8
    this.ring = { x: 0, z: 0, heat: 0 }
    this.jaw = 0; this.curl = 0; this.sway = .35
    this.strike = null
  }

  /** Straight ahead of the snout, in world space. */
  mouth(target) { return target.set(0, -.2, -5.6).applyEuler(this.root.rotation).multiplyScalar(this.scale).add(this.root.position) }

  set(state) { this.state = state; this.t = 0 }

  begin(strike) {
    this.strike = strike
    this.leap = strike.leap
    this.ring.x = strike.boatX
    this.ring.z = strike.z
    this.set('aim')
  }

  /** Puts the snout at (x, y, z) with the given tilt and heading. */
  pose(x, y, z, pitch, yaw, roll = 0) {
    this.root.rotation.set(pitch, yaw, roll, 'YXZ')
    const o = new Vector3(0, 0, -SNOUT * this.scale).applyEuler(this.root.rotation)
    this.root.position.set(x - o.x, y - o.y, z - o.z)
  }

  update(dt, time, boat, fx, sea, onEvent) {
    this.t += dt
    const { t, ring, root, scale: s } = this, distance = boat.z - ring.z, eta = distance / Math.max(boat.speed, 5)
    let jaw = -.04 - .03 * Math.sin(time * 1.7), curl = 0, sway = .55, pace = 7

    if (this.state === 'stalk') {
      // Shadows the boat with her back and fin out of the water, switching flanks now and then.
      if (Math.random() < dt * .12) this.side *= -1
      const tx = clamp(boat.x + this.side * 8.5, -14.5, 14.5), ahead = -7 - 5 * Math.sin(time * .5)
      this.x = damp(this.x, tx, 1.1, dt)
      this.z = t < 2.4 ? lerp(this.z, boat.z + 14, 1 - Math.exp(-dt * 8)) : damp(this.z, boat.z + ahead, 1.6, dt) - boat.speed * dt * .72
      this.z = Math.min(this.z, boat.z + 24)
      this.y = damp(this.y, t < 1.6 || Math.abs(this.x - boat.x) < 4 ? -4 : -.86 * s + Math.sin(time * 1.3) * .14, 1.7, dt)
      root.position.set(this.x, this.y, this.z)
      root.rotation.set(Math.sin(time * 1.3) * .03, -(tx - this.x) * .03, Math.sin(time * 1.9) * .05, 'YXZ')
      if (this.y > -1.6 * s) {
        for (const [dz, r, k] of [[-4, 1.0, .55], [1, .8, .9], [6, .9, .6]]) sea.stamp(this.x, this.z + dz * s, r * s, k)
        if (Math.random() < dt * 26) fx.emit(DROP, this.x, .5, this.z + 1.2, Math.random() * 3 - 1.5, 2 + Math.random() * 2, -boat.speed * .5, .04, .6)
      }
      pace = 9
    } else if (this.state === 'aim') {
      const lock = Math.max(24, boat.speed * 1.12)
      if (distance > lock) {
        const aim = clamp(boat.x + boat.vx * .22, -12.5, 12.5)
        ring.x = damp(ring.x, aim, 5.5, dt)
      } else if (!this.locked) {
        this.locked = true
        this.dir = ring.x > 0 ? -1 : 1
        onEvent('lock', ring)
      }
      ring.heat = damp(ring.heat, this.locked ? 2 : 1, this.locked ? 14 : 5, dt)
      sea.stamp(ring.x + Math.sin(time * 9) * 1.6, ring.z + Math.cos(time * 7) * 1.6, 1.5, -.6)
      // Still visible sinking away beside the boat, then a rising shadow under the mark.
      this.y = damp(this.y, -9, .9, dt)
      root.position.set(this.x, this.y, this.z -= boat.speed * dt * 1.25)
      if (this.locked && eta < (this.leap ? .72 : .40)) {
        this.locked = false
        this.set('strike')
        this.bitten = this.mined = false
        fx.splash(this.leap ? ring.x + this.dir * 17 * s : ring.x, ring.z, this.leap ? 1.3 : 1.5)
        onEvent('breach', ring)
      }
    } else if (this.state === 'strike') {
      const hit = this.leap ? .72 : .40
      ring.heat = damp(ring.heat, 0, 7, dt)
      if (this.leap) {
        // Side-on arc over the river that ends in the mark.
        const u = t / hit, x = ring.x + this.dir * lerp(17 * s, 0, u), y = 1 + 7.4 * s * 4 * u * (1 - u) * .8 - Math.max(0, u - 1) * 9
        const slope = Math.atan2(5.9 * s * 4 * (1 - 2 * u), 17 * s)
        this.pose(x, y, ring.z, clamp(slope, -1.15, .95), this.dir * Math.PI / 2, 0)
        curl = .055 * smoothstep(u, .05, .5)
        jaw = u < .95 ? -.72 : -.05
      } else {
        const up = smoothstep(t, 0, .34), fall = Math.max(0, t - .62)
        const y = lerp(-4, 8.2 * s, up) - fall * fall * 15
        this.pose(ring.x, y, ring.z - .6 + up * 1.4, 1.42 - fall * .85 - up * .10, Math.PI, Math.sin(t * 5) * .12)
        curl = -.03 * up
        jaw = t < hit - .02 ? -.82 : -.06
        if (t < .5) fx.burst(SPRAY, 3, { x: ring.x, y: .4, z: ring.z }, { up: 9, out: 5, size: .5, spread: 1.4 })
      }
      const m = this.mouth(new Vector3())
      if (m.y > .5 && Math.random() < dt * 90) fx.emit(DROP, m.x, m.y, m.z, Math.random() * 6 - 3, Math.random() * 4, Math.random() * 6 - 3, .06)
      if (!this.bitten && t >= hit) {
        this.bitten = true
        if (this.leap) fx.splash(ring.x, ring.z, 1.9)
        onEvent('snap', ring)
      }
      if (t > (this.leap ? hit + .55 : 1.45)) {
        if (!this.leap) fx.splash(ring.x, ring.z + 3, 2)
        this.leave(boat)
      }
      sway = .25
    } else if (this.state === 'hurt') {
      // Blown out of the water and carried along with the boat, tumbling away from it.
      const air = t / 1.35
      root.position.set(this.x += this.dir * 5 * dt, 6 * s * Math.sin(Math.min(1, air) * Math.PI) - Math.max(0, air - .92) * 20, this.z -= boat.speed * dt * 1.12)
      root.rotation.set(1.1 - t * 1.25, this.hurtYaw, t * 3.2 * this.dir, 'YXZ')
      curl = Math.sin(t * 16) * .06
      jaw = -.55 - .25 * Math.sin(t * 22)
      sway = 1; pace = 26
      const m = this.mouth(new Vector3())
      if (Math.random() < dt * 60) fx.emit(SMOKE, m.x, m.y, m.z, 0, 2, 0, .8, .6)
      if (air > 1) { fx.splash(this.x, this.z, 1.8); this.leave(boat) }
    } else if (this.state === 'caught') {
      // One long slow roll ahead of the boat, then she floats belly-up while it goes past.
      const air = Math.min(1, t / 1.7)
      this.x = damp(this.x, this.dir * 7.5, 1.6, dt)
      this.z -= boat.speed * dt * 1.35 * (1 - air ** 6)
      root.position.set(this.x, 8 * s * Math.sin(air * Math.PI) - .35 * s + waveHeight(this.x, this.z) * air, this.z)
      root.rotation.set(1.2 * (1 - air), this.hurtYaw, Math.PI * (1 + 2 * air), 'YXZ')
      curl = air < 1 ? .05 * Math.sin(t * 9) : 0
      jaw = -.6; sway = air < 1 ? 1 : .1; pace = air < 1 ? 20 : 2
      if (air >= 1 && !this.landed) { this.landed = true; fx.splash(this.x, this.z, 2) }
    } else if (this.state === 'swallow') {
      // Final bite: rises with the boat crosswise in her jaws and takes it down.
      const up = smoothstep(t, 0, .8), y = lerp(3, 9.4 * s, up) - Math.max(0, t - 1.5) ** 2 * 9
      this.pose(ring.x, y, ring.z, 1.36, Math.PI + Math.sin(t * .8) * .25, Math.sin(t * 7) * .06)
      jaw = -.62 - .10 * Math.sin(t * 13)
      boat.carry(this.mouth(new Vector3()).add(new Vector3(0, 1.5, 0)), .25 + Math.sin(t * 9) * .1)
      if (y < 12 && Math.random() < dt * 50) fx.burst(SPRAY, 1, { x: ring.x, y: .3, z: ring.z }, { up: 7, out: 5, size: .5, spread: 2 })
      if (t > 1.6 && t - dt <= 1.6) fx.splash(ring.x, ring.z, 2.2)
      if (y < -4) { boat.root.visible = false; if (this.t < 90) { this.t = 100; fx.splash(ring.x, ring.z, 2.6); fx.burst(MIST, 14, { x: ring.x, y: 1, z: ring.z }, { up: 3, out: 5, size: 3, spread: 3 }) } }
    } else if (this.state === 'menu') {
      const rise = smoothstep(t, 2.2, 6.5), breathe = Math.sin(time * .9)
      this.pose(-.1 + Math.sin(time * .37) * .2, lerp(-3.2, 4.7, rise) + breathe * .16, 3.7, lerp(1.1, .60, rise) + breathe * .02, 0, Math.sin(time * .5) * .05)
      jaw = lerp(-.05, -.62 + breathe * .06, smoothstep(t, 4, 8.5)); sway = .2; pace = 1.5
      if (rise > .02) {
        if (Math.random() < dt * 30 * rise) { const m = this.mouth(new Vector3()); fx.emit(DROP, m.x + Math.random() * 1.6 - .8, m.y - .4, m.z + Math.random() * 2, 0, -.5, 0, .035) }
        sea.stamp(root.position.x + Math.sin(time * 3), root.position.z - 2.4, 2.1, rise < .98 ? 1.0 : .30)
      }
    }

    this.jaw = damp(this.jaw, jaw, 22, dt)
    this.curl = damp(this.curl, curl, 14, dt)
    this.sway = damp(this.sway, sway, 6, dt)
    bodyUniforms.uPhase.value += dt * pace
    bodyUniforms.uCurl.value = this.curl
    bodyUniforms.uSway.value = this.sway
    this.parts.jaw.rotation.x = this.jaw
    const flap = Math.sin(time * 5) * .16
    this.parts.finL.rotation.z = flap; this.parts.finR.rotation.z = -flap
    sea.uniforms.uRing.value.set(ring.x, ring.z, RING, ring.heat)
    return root
  }

  leave(boat) {
    this.set('stalk')
    this.side = Math.random() < .5 ? -1 : 1
    this.x = clamp(boat.x + this.side * 9, -13, 13); this.y = -7; this.z = boat.z + 14
    this.strike = null
  }

  /** @param side which way to fly: -1 left, 1 right */
  hurt(side) {
    this.health--
    this.ring.heat = 0
    this.dir = side
    this.x = this.ring.x
    this.z = this.ring.z
    this.hurtYaw = Math.PI + (Math.random() - .5)
    this.landed = false
    this.set(this.health ? 'hurt' : 'caught')
  }
}
