// The player: motorboat «Карась» with the old man at the tiller. Owns handling, jumps and character animation.
import { Color, Group, MathUtils } from 'three'
import { boatPaint, spawn } from './assets.js'
import { waveHeight } from './sea.js'
import { DROP, SPRAY } from './fx.js'

const { damp, clamp } = MathUtils
export const LIMIT = 13

/** Hull liveries: the paint mask is multiplied by `color`. */
export const LIVERIES = [
  { id: 'karas', color: '#1d6f86', price: 0 },
  { id: 'brick', color: '#c23a1e', price: 60 },
  { id: 'reed', color: '#6f8a2c', price: 120 },
  { id: 'milk', color: '#f2e6cb', price: 200 },
  { id: 'night', color: '#17212b', price: 320 },
  { id: 'gold', color: '#e0a21c', price: 500 },
]
export const paintBoat = ({ color }) => { boatPaint.value = new Color(color) }

export class Boat {
  root = new Group()

  constructor() {
    const model = this.model = spawn('boat'), p = this.parts = model.parts
    model.updateMatrixWorld(true)
    for (const name of ['head', 'armL']) p.ded.attach(p[name])
    for (const name of ['earL', 'earR']) p.head.attach(p[name])
    p.motor.attach(p.prop)
    this.rest = { ded: p.ded.position.y, head: p.head.position.y }
    this.root.add(model)
    this.reset()
  }

  reset() {
    Object.assign(this, { x: 0, y: waveHeight(0, 0), z: 0, vx: 0, vy: 0, speed: 0, yaw: 0, pitch: 0, roll: 0, spin: 0, air: false, airTime: 0, steer: 0, boost: 0, kick: 0, look: 0, ear: 0, earV: 0, climb: 0 })
    this.root.visible = true
    this.root.scale.setScalar(1)
  }

  /** @param input {steer: -1..1, boost: boolean} @param ramp height of whatever roof lies under a point, or -Infinity */
  update(dt, time, { steer, boost }, topSpeed, ramp, fx, sea) {
    this.steer = damp(this.steer, steer, 11, dt)
    this.boost = damp(this.boost, boost ? 1 : 0, 6, dt)
    this.speed = damp(this.speed, topSpeed * (1 + .42 * this.boost), 1.9, dt)
    this.vx = damp(this.vx, steer * (13.5 + this.speed * .12), this.air ? 2.2 : 7.5, dt)
    this.x += this.vx * dt
    this.z -= this.speed * dt
    if (Math.abs(this.x) > LIMIT) { this.x = Math.sign(this.x) * LIMIT; this.vx *= -.2 }

    const water = waveHeight(this.x, this.z), roof = ramp(this.x, this.z), ground = Math.max(water, roof), before = this.y
    let landed = 0
    if (this.air) {
      this.vy -= 19 * dt
      this.y += this.vy * dt
      this.airTime += dt
      if (this.y <= ground) {
        landed = -this.vy
        this.y = ground
        this.air = false
        this.vy = 0
      }
    } else {
      const next = roof > water ? Math.min(ground, this.y + 26 * dt) : damp(this.y, ground, 14, dt)
      const rise = (next - before) / Math.max(dt, 1e-4)
      if (this.climb > 3 && rise < this.climb - 2) {
        this.air = true
        this.airTime = 0
        this.vy = Math.min(this.climb * 1.02, 11.5)
        this.y += this.vy * dt
      } else this.y = next
      this.climb = rise
    }

    const slope = Math.atan2(waveHeight(this.x, this.z - 2) - waveHeight(this.x, this.z + 2), 4)
    const plane = .05 + .06 * this.boost + Math.min(this.speed / 30, 1) * .035
    this.pitch = damp(this.pitch, this.air ? clamp(this.vy * .04, -.32, .42) : roof > water ? .40 : slope + plane + Math.sin(time * 9.5) * .012 * this.speed / 25, this.air ? 5 : 11, dt)
    this.yaw = damp(this.yaw, -this.vx / Math.max(this.speed, 12) * .85, 9, dt)
    this.roll = damp(this.roll, -this.steer * .27 * (this.air ? 1.5 : 1) + Math.sin(time * 2.3) * .025, 7, dt)
    this.kick = damp(this.kick, 0, 3.4, dt)

    const { root } = this
    root.position.set(this.x, this.y + .06, this.z)
    root.rotation.set(this.pitch, this.yaw + this.spin, this.roll + Math.sin(time * 31) * this.kick * .22, 'YXZ')
    this.spin = damp(this.spin, 0, 2.6, dt)

    this.animate(dt, time)
    if (!this.air && roof <= water) this.spray(dt, fx, sea)
    return landed
  }

  animate(dt, time) {
    const { ded, head, armL, earL, earR, motor, prop, flag } = this.parts, v = this.speed / 28
    motor.rotation.y = damp(motor.rotation.y, this.steer * .42, 10, dt)
    prop.rotation.z += dt * (12 + this.speed * 2.2)
    const hop = this.air ? Math.min(.16, this.airTime * .5) : 0
    ded.position.y = damp(ded.position.y, this.rest.ded + hop + Math.sin(time * 21) * .008 * v, 16, dt)
    ded.rotation.set(-.05 * v - .10 * this.boost + this.pitch * -.35, this.steer * -.10, -this.roll * .75 + this.steer * .10)
    head.rotation.set(-this.pitch * .5 + Math.sin(time * 2.1) * .03, damp(head.rotation.y, this.look, 7, dt), -ded.rotation.z * .5)
    armL.rotation.x = Math.sin(time * 3.1) * .05 + (this.air ? -1.5 : 0) * Math.min(1, this.airTime * 4)
    // The hat's ears are a damped spring driven by speed and vertical motion.
    const pull = (this.air ? clamp(-this.vy * .10, -.4, 1.5) : .25 * v) + .35 * this.boost
    this.earV += ((pull + Math.sin(time * 17) * .12 * v - this.ear) * 130 - this.earV * 9) * dt
    this.ear += this.earV * dt
    earL.rotation.z = -Math.abs(this.ear) * .9
    earR.rotation.z = Math.abs(this.ear) * .9
    earL.rotation.x = earR.rotation.x = -this.ear * .5
    flag.rotation.y = Math.sin(time * 11) * .16 * v + Math.sin(time * 6.3) * .12 - this.steer * .3
  }

  spray(dt, fx, sea) {
    const v = this.speed / 28, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw)
    const at = (side, forward) => [this.x + side * cos - forward * sin, this.z - side * sin - forward * cos]
    if (v < .15) return
    for (const side of [-1, 1]) {
      const lean = 1 + clamp(this.steer * side, -.6, 1) * .9, [bx, bz] = at(side * .8, 1.1), [sx, sz] = at(side * .95, -2.2)
      sea.stamp(bx + side * .3, bz, .75, .75 * v * lean)
      sea.stamp(sx, sz, .8, .8 * v)
      this.owed = (this.owed ?? 0) + dt * 34 * v * lean
      for (; this.owed > 1; this.owed--) {
        const drop = Math.random() < .45, [x, z] = at(side * (.85 + Math.random() * .2), Math.random() * 2.4 - .8), w = 3.2 + Math.random() * 3.6 * lean
        fx.emit(drop ? DROP : SPRAY, x, .15, z, side * w * v + this.vx * .4, (1.8 + Math.random() * 2.8) * v * lean, -this.speed * (.42 + Math.random() * .2), drop ? .035 : .16 + .2 * v * lean, .55)
      }
    }
    const [px, pz] = at(0, -3.5)
    sea.stamp(px, pz, .9, (1.5 + this.boost * 2.2) * v)
    if (Math.random() < dt * (26 + this.boost * 60) * v) fx.emit(SPRAY, px + Math.random() * .6 - .3, .1, pz, Math.random() * 2 - 1, 2.2 + Math.random() * (2.5 + 4 * this.boost), -this.speed * .35, .3 + .25 * this.boost, .7)
  }

  /** Riding inside the pike's mouth: everything but the pose is suspended. */
  carry(position, tilt) {
    this.root.position.copy(position)
    this.root.rotation.set(tilt, this.root.rotation.y + .02, tilt * .4)
  }

}
