// Entry point: wires the modules together, runs the rules and drives the camera.
import './style.css'
import { MathUtils, PerspectiveCamera, Scene, Vector3 } from 'three'
import { loadAssets, textures, VIEW } from './assets.js'
import { Audio } from './audio.js'
import { Boat, LIVERIES, paintBoat } from './boat.js'
import { DROP, Effects, GOLD, MIST, SPRAY } from './fx.js'
import { Level } from './level.js'
import { Pike, RING } from './pike.js'
import { Renderer } from './render.js'
import { Sea } from './sea.js'
import { HOURS, Sky } from './sky.js'
import { UI } from './ui.js'

const { clamp, damp, lerp, smoothstep } = MathUtils
const canvas = document.getElementById('view')
const touch = matchMedia('(pointer: coarse)').matches
const high = !touch

const save = { best: 0, carps: 0, owned: ['karas'], livery: 'karas', lang: navigator.language.startsWith('ru') || !navigator.language ? 'ru' : 'en', muted: false, taught: false }
try { Object.assign(save, JSON.parse(localStorage.shchuka)) } catch { /* first visit */ }
const persist = () => { try { localStorage.shchuka = JSON.stringify(save) } catch { /* private mode */ } }

const audio = new Audio()
audio.muted = save.muted
const ui = new UI({
  play: () => { audio.start(); if (game.screen === 'paused') game.go('run'); else game.start() },
  pause: () => game.pause(),
  quit: () => { audio.play('click'); game.menu() },
  share: () => ui.share(game.metres, game.caught),
  language: () => { save.lang = save.lang === 'ru' ? 'en' : 'ru'; ui.translate(save.lang); ui.menu(save); persist() },
  sound: () => { audio.start(); audio.mute(save.muted = !save.muted); ui.sound(save.muted); persist() },
  paint: livery => {
    if (!save.owned.includes(livery.id)) { save.carps -= livery.price; save.owned.push(livery.id) }
    save.livery = livery.id
    paintBoat(livery)
    audio.start(); audio.play('heal')
    persist(); ui.menu(save)
  },
})
ui.translate(save.lang)
ui.sound(save.muted)

const keys = new Set()
const drag = { id: null, from: 0, x: 0, target: null }
const boosting = { held: false }

class Game {
  screen = 'loading'
  time = 0
  scale = 1 // time scale, for the slow-motion beats
  shake = 0
  swing = 0
  eye = new Vector3()
  look = new Vector3()

  constructor() {
    paintBoat(LIVERIES.find(l => l.id === save.livery) ?? LIVERIES[0])
    this.view = new Renderer(canvas, { high })
    this.camera = new PerspectiveCamera(60, 1, .3, 900)
    this.camera.layers.enable(VIEW)
    this.scene = new Scene()
    this.overlay = new Scene()
    this.sky = new Sky(this.view.gl, this.scene, textures.sky)
    this.sea = new Sea(this.view.gl, textures.sea)
    this.fx = new Effects(this.sea)
    this.boat = new Boat()
    this.pike = new Pike()
    this.level = new Level(high)
    this.scene.add(this.boat.root, this.pike.root, this.level.root, this.fx.flash)
    this.overlay.add(this.sea.mesh, this.fx.group)
    this.resize()
    this.menu()
    this.step(1 / 60) // fills every uniform before the first draw
  }

  resize() {
    const { innerWidth: w, innerHeight: h } = window
    this.camera.aspect = w / h
    this.view.resize(w, h, Math.min(devicePixelRatio, high ? 1.75 : 1.5))
  }

  go(screen) {
    this.screen = screen
    ui.screen(screen)
  }

  clearRun() {
    Object.assign(this, { stage: 0, health: 3, fuel: 60, score: 0, combo: 1, comboTime: 0, carps: 0, caught: 0, safe: 0, elapsed: 0, end: null, trophy: 0, slow: 0, hinted: {}, hintUntil: 0, lastCarp: -9, run: 0, fuse: null, swing: 0 })
    this.boat.reset()
    this.level.reset()
    this.fx.clear()
    this.pike.reset(0)
    this.sky.set(0)
    ui.hint()
  }

  menu() {
    this.clearRun()
    this.pike.set('menu')
    this.level.back = 330
    ui.menu(save)
    this.go('menu')
  }

  start() {
    const fresh = this.screen !== 'menu'
    if (fresh) this.clearRun()
    this.swing = fresh ? 1 : 0
    this.level.back = fresh ? 70 : 330
    if (!fresh) { this.fx.splash(this.pike.root.position.x, 6, 1.6); audio.play('splash') }
    this.pike.leave(this.boat)
    this.pike.t = -3
    audio.play('start')
    this.go('run')
  }

  pause() { if (this.screen === 'run' && !this.end) this.go('paused') }

  get metres() { return -this.boat.z }
  get weight() { return Math.round(64 * 1.45 ** this.stage) * 10 }

  hintOnce(key, seconds = 3.2) {
    if (save.taught || this.hinted[key]) return
    this.hinted[key] = true
    ui.hint(key)
    this.hintUntil = this.elapsed + seconds
  }

  /** Scores at the current combo, then raises it. Returns the points awarded. */
  reward(points, combo = 0) {
    const won = points * this.combo
    this.score += won
    if (combo) { this.combo = Math.min(5, this.combo + combo); this.comboTime = 6 }
    return won
  }

  damage(x, eaten) {
    if (this.safe > 0 || this.end) return
    this.health--
    this.safe = 1.7
    this.combo = 1
    this.view.hurt = 1
    this.shake = Math.max(this.shake, .9)
    this.boat.kick = 1
    if (this.health > 0) return
    this.end = { eaten, t: 0, x }
    ui.hint()
    audio.play('over')
    if (eaten) { this.pike.set('swallow'); this.scale = .45; audio.play('roar') }
  }

  /** Reactions to what the pike did. */
  onPike = (event, ring) => {
    const { boat, fx, level, pike } = this
    const mine = () => level.things.find(t => t.kind === 'mine' && Math.abs(t.x - ring.x) < RING + .5 && Math.abs(t.z - ring.z) < 4)
    const boom = m => {
      level.drop(m)
      this.explode(m.x, m.z)
      pike.hurt(m.x > boat.x ? 1 : -1)
      const won = this.reward(150, 1)
      this.slow = .55
      audio.play('roar')
      if (pike.health) { ui.shout('boom', ` +${won}`); this.hintOnce('hintAgain'); return }
      this.caught++
      this.trophy = 4.6
      this.slow = 1.5
      save.taught = true
      ui.shout('trophy', '', 'big')
      ui.shout('next', '', 'note')
      this.reward(1000)
      audio.play('heal')
    }
    if (event === 'lock') { audio.play('lock'); this.hintOnce('hintLock', 1.6) }
    if (event === 'breach') {
      audio.play('splash', 1.2)
      audio.play('roar')
      this.shake = Math.max(this.shake, .45)
      if (!pike.leap && mine()) this.fuse = { t: .15, go: () => { const m = mine(); if (m) boom(m) } }
    }
    if (event === 'snap') {
      audio.play('snap')
      const m = pike.leap && mine()
      if (pike.leap) { audio.play('splash', 1.4); this.shake = Math.max(this.shake, .5) }
      const dx = Math.abs(boat.x - ring.x), inside = dx < RING - .5 && Math.abs(boat.z - ring.z) < 4.5 && boat.y < 3.2
      if (m) boom(m)
      else if (inside && this.safe <= 0) {
        this.damage(ring.x, true)
        if (!this.end) { ui.shout('bite', '', 'bad'); this.toss(boat.x < ring.x ? -1 : 1, 9) }
      } else if (dx < RING + 2.2) {
        this.fuel = Math.min(100, this.fuel + 10)
        this.slow = .5
        ui.shout('dodge', ` +${this.reward(50, 1)}`)
        audio.play('near')
      }
    }
  }

  toss(side, up) {
    const { boat } = this
    Object.assign(boat, { air: true, airTime: 0, vy: up, climb: 0, spin: side * 5.8 })
    boat.vx += side * 9
    this.fx.splash(boat.x, boat.z, 1.1)
  }

  explode(x, z) {
    this.fx.explosion(x, z)
    audio.play('boom')
    this.shake = Math.max(this.shake, clamp(1.6 - Math.hypot(x - this.boat.x, z - this.boat.z) * .022, .3, 1.4))
  }

  collide() {
    const { boat, level, fx } = this
    for (const t of level.things) {
      const dz = t.z - boat.z
      if (dz < -14 || dz > 14) continue
      if (t.pickup) {
        if (Math.abs(dz) < t.pickup + .8 && Math.abs(t.x - boat.x) < t.pickup && Math.abs(t.y - boat.y - .6) < 2.3) this.collect(t)
        continue
      }
      if (!t.circles || t.hit) continue
      const clearance = Math.min(...t.circles.map(([cx, cz, r]) => Math.min(
        Math.hypot(t.x + cx - boat.x, t.z + cz - (boat.z - 1.6)) - r - .72,
        Math.hypot(t.x + cx - boat.x, t.z + cz - (boat.z + 1.2)) - r - .92)))
      if (boat.y > t.top) {
        if (Math.abs(t.x - boat.x) < 2 && Math.abs(dz) < 1.5 && !t.near) { t.near = true; ui.shout('jump', ` +${this.reward(40, 1)}`) }
        continue
      }
      if (clearance < 0) this.crash(t)
      else if (!t.near && clearance < .95 && dz > 1.5 && t.kind !== 'buoy') {
        t.near = true
        this.fuel = Math.min(100, this.fuel + 5)
        ui.shout('near', ` +${this.reward(25, 1)}`)
        audio.play(t.kind === 'tower' ? 'bell' : 'near')
        fx.burst(SPRAY, 8, { x: (t.x + boat.x) / 2, y: .3, z: boat.z }, { up: 5, out: 3 })
      }
    }
  }

  crash(t) {
    const { boat, fx } = this, side = boat.x < t.x ? -1 : 1
    t.hit = true
    if (t.kind === 'buoy') { Object.assign(t, { knocked: true, vy: 7, vx: -side * 5 }); this.reward(10); audio.play('land'); fx.burst(SPRAY, 10, t); return }
    if (t.kind === 'mine') { this.level.drop(t); this.explode(t.x, t.z); this.toss(side, 7.5); this.damage(t.x) } else {
      this.damage(t.x)
      boat.vx = side * 14
      boat.speed *= .62
      audio.play('hit')
      fx.burst(DROP, 40, { x: (t.x + boat.x) / 2, y: .6, z: boat.z - 2 }, { up: 9, out: 7, size: .06 })
      fx.burst(SPRAY, 14, { x: (t.x + boat.x) / 2, y: .3, z: boat.z - 2 }, { up: 7, out: 5, size: .5 })
    }
  }

  collect(t) {
    this.level.drop(t)
    if (t.kind === 'carp') {
      this.carps++
      this.run = this.elapsed - this.lastCarp < 1 ? this.run + 1 : 0
      this.lastCarp = this.elapsed
      this.reward(10)
      audio.play('carp', this.run)
      this.fx.burst(GOLD, 9, { x: t.x, y: t.y, z: t.z }, { up: 3, out: 3.4, size: .07, vz: -this.boat.speed * .8 })
      this.fx.burst(DROP, 6, { x: t.x, y: t.y, z: t.z }, { up: 4, out: 3, size: .05, vz: -this.boat.speed * .6 })
    } else if (t.kind === 'canister') { this.fuel = Math.min(100, this.fuel + 45); ui.shout('fuel'); audio.play('fuel') }
    else { this.health = Math.min(3, this.health + 1); ui.shout('heal'); audio.play('heal') }
  }

  input() {
    let steer = (keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft'))
    if (drag.id !== null) steer = clamp((drag.target - this.boat.x) * .55, -1, 1)
    return { steer, boost: (boosting.held || keys.has('Space') || keys.has('ShiftLeft') || keys.has('KeyW') || keys.has('ArrowUp')) && this.fuel > 0 }
  }

  step(raw) {
    const { boat, pike, level, fx, sea, sky } = this
    this.slow = Math.max(0, this.slow - raw)
    this.scale = damp(this.scale, this.end?.eaten ? .55 : this.slow > 0 ? .34 : 1, this.slow > 0 ? 18 : 5, raw)
    const dt = raw * this.scale
    this.time += dt
    const { time, screen } = this, running = screen === 'run'
    if (running) this.elapsed += dt
    this.view.hurt = damp(this.view.hurt, 0, 2.4, raw)
    this.shake = damp(this.shake, 0, 3.2, raw)
    this.safe -= dt

    if (running && !this.end) {
      const input = this.input(), before = boat.z
      if (input.boost) this.fuel = Math.max(0, this.fuel - 24 * dt)
      const landed = boat.update(dt, time, input, Math.min(35, 21.5 + this.stage * 2 + this.elapsed * .035) * smoothstep(this.swing, -.4, 1), level.ramp, fx, sea)
      if (landed > 5) {
        fx.splash(boat.x, boat.z, clamp(landed / 11, .5, 1.1))
        audio.play('land', clamp(landed / 10, .4, 1))
        this.shake = Math.max(this.shake, landed * .035)
      }
      this.score += (before - boat.z) * (input.boost ? 2 : 1) * this.combo * .5
      this.comboTime -= dt
      if (this.comboTime < 0 && this.combo > 1) { this.combo--; this.comboTime = 2.5 }
      this.collide()
      if (this.fuse && (this.fuse.t -= dt) < 0) { const { go } = this.fuse; this.fuse = null; go() }
      this.hunt(dt)
      if (this.elapsed > 1.8) this.hintOnce('hintSteer')
      if (this.elapsed > 6) this.hintOnce('hintBoost')
      if (this.hintUntil && this.elapsed > this.hintUntil) { ui.hint(); this.hintUntil = 0 }
    } else if (this.end) this.finish(dt)
    else boat.update(dt, time, { steer: Math.sin(time * .6) * .04, boost: false }, 0, level.ramp, fx, sea)

    pike.update(dt, time, boat, fx, sea, this.onPike)
    const px = pike.root.position.x - boat.x, pz = pike.root.position.z - boat.z
    boat.look = screen === 'menu' ? .25 + Math.sin(time * .5) * .3 : pike.state === 'aim' ? clamp((boat.x - pike.ring.x) * .10, -.6, .6) : pz < 6 ? clamp(Math.atan2(-px, -pz), -1.1, 1.1) * .8 : 0
    level.update(dt, time, boat, this.stage, this.stage || this.elapsed > 8, this.health < 3)
    fx.update(dt)
    sky.update(dt, time, boat.root.position)
    sea.update(dt, time, boat.root.position, sky)
    audio.update(boat.speed, boat.boost, boat.air, running && !this.end)
    this.film(raw)
    if (running) ui.hud({ score: this.score, combo: this.combo, carps: this.carps, health: this.health, pike: pike.health, weight: this.weight, fuel: this.fuel, hunted: !this.trophy })
  }

  /** Feeds strikes to the pike and brings on the next, heavier one after a catch. */
  hunt(dt) {
    const { boat, pike, level } = this, [strike] = level.strikes
    if (this.trophy) {
      this.trophy = Math.max(0, this.trophy - dt)
      level.strikes = level.strikes.filter(s => s.z < boat.z - 150)
      if (!this.trophy) {
        this.stage++
        this.sky.fadeTo(this.stage % HOURS.length)
        pike.reset(this.stage)
        pike.leave(boat)
        this.fuel = Math.min(100, this.fuel + 40)
      }
      return
    }
    if (!strike) return
    const distance = boat.z - strike.z
    if (distance < 34) level.strikes.shift()
    else if (distance < 84 && pike.state === 'stalk' && pike.t > .5) {
      level.strikes.shift()
      pike.begin({ ...strike, boatX: boat.x })
      this.hintOnce('hintRing', 2.4)
    }
  }

  finish(dt) {
    const { end, boat, fx, pike } = this
    end.t += dt
    if (!end.eaten) {
      boat.speed = damp(boat.speed, 0, 1.6, dt)
      boat.z -= boat.speed * dt
      boat.root.position.set(boat.x, boat.root.position.y = lerp(.1, -3.4, smoothstep(end.t, .5, 3)), boat.z)
      boat.root.rotation.x = damp(boat.root.rotation.x, .75, .9, dt)
      if (Math.random() < dt * 16) fx.emit(MIST, boat.x + Math.random() * 2 - 1, .3, boat.z + Math.random() * 2, 0, 1, 0, .7)
      this.sea.stamp(boat.x, boat.z, 2, .8)
    }
    if (end.t < (end.eaten ? 2.6 : 2.4) || this.screen !== 'run') return
    boat.speed = 0 // the distance is final from here on
    const record = this.score > save.best
    save.best = Math.max(save.best, Math.floor(this.score))
    save.carps += this.carps
    persist()
    ui.results({ eaten: end.eaten, metres: this.metres, carps: this.carps, caught: this.caught, score: this.score, record, best: save.best })
    this.go('over')
    if (pike.state !== 'swallow') pike.leave(boat)
  }

  film(dt) {
    const { boat, camera, pike } = this, tall = camera.aspect < 1, t = this.time
    const base = boat.root.position
    if (this.screen === 'run' && this.swing < 1) {
      this.swing = Math.min(1, this.swing + dt / 1.9)
      if (this.swing > .5) this.level.back = 70
    }
    const s = this.screen === 'menu' ? 0 : smoothstep(this.swing, 0, 1)

    // Menu: low on the water ahead of the bow, looking back past the old man at what rises behind him.
    const angle = lerp(Math.PI + (tall ? .10 : .42), 0, s) + (1 - s) * Math.sin(t * .22) * .05
    const reach = lerp(tall ? 9.4 : 7.4, tall ? 13.4 : 10.4, s), height = lerp(1.05, tall ? 7.2 : 4.9, s)
    const eye = new Vector3(base.x * lerp(1, .86, s) + Math.sin(angle) * reach, height + (1 - s) * Math.sin(t * .7) * .08 + Math.max(0, boat.y) * .55, boat.z + Math.cos(angle) * reach)
    const look = new Vector3(lerp(tall ? .2 : 1.5, base.x * .9 + boat.vx * .10, s), lerp(tall ? 3.1 : 2.5, tall ? .4 : .9, s) + Math.max(0, boat.y) * .5 * s, boat.z + lerp(2, tall ? -11 : -12, s))
    if (this.end?.eaten) {
      const k = smoothstep(this.end.t, 0, .8), away = .5 + this.end.t * .22
      eye.lerp(new Vector3(pike.ring.x + Math.sin(away) * 17, 3.2, pike.ring.z + Math.cos(away) * 17), k)
      look.lerp(new Vector3(pike.ring.x, 5.2, pike.ring.z), k)
    } else if (this.trophy) {
      const k = smoothstep(4.6 - this.trophy, 0, .7) * smoothstep(this.trophy, .3, 1.2)
      look.lerp(pike.root.position.clone().setY(2.4), k * .45)
    }
    const follow = this.screen === 'run' && s === 1 && !this.end?.eaten
    if (follow) {
      this.eye.set(damp(this.eye.x, eye.x, 7, dt), damp(this.eye.y, eye.y, 6, dt), eye.z)
      this.look.set(damp(this.look.x, look.x, 8, dt), damp(this.look.y, look.y, 7, dt), look.z)
    } else { this.eye.copy(eye); this.look.copy(look) }

    camera.position.copy(this.eye)
    camera.position.y = Math.max(camera.position.y, .7)
    const j = this.shake ** 2 * .5
    camera.position.x += Math.sin(t * 83) * j; camera.position.y += Math.sin(t * 97 + 2) * j
    camera.lookAt(this.look)
    camera.rotateZ(-boat.vx * .0035 * s + Math.sin(t * 71) * j * .06)
    this.rush = damp(this.rush ?? 0, boat.boost * s, 5, dt)
    this.view.rush = this.end ? 0 : this.rush
    camera.fov = lerp(tall ? 62 : 47, tall ? 72 : 60, s) + this.rush * (tall ? 7 : 12)
    camera.updateProjectionMatrix()
  }

  draw() {
    const { scene, overlay, camera, sky, sea, time } = this
    this.view.frame({ scene, overlay, camera, sky, sea, time })
  }

  /** Advances by `dt` seconds in bounded steps, then draws. */
  tick(dt) {
    if (this.screen !== 'paused') for (let left = Math.min(dt, .12); left > 1e-5; left -= 1 / 60) this.step(Math.min(left, 1 / 60))
    this.draw()
  }

  /** Lowers the internal resolution when frames run long and restores it when there is headroom. */
  adapt(ms) {
    this.load = lerp(this.load ?? 16, ms, .04)
    if ((this.sinceFit = (this.sinceFit ?? 0) + 1) < 90) return
    const { view } = this, next = this.load > 21 ? view.scale * .85 : this.load < 13.5 ? view.scale * 1.1 : view.scale
    const scale = clamp(next, .45, 1)
    this.sinceFit = 0
    if (Math.abs(scale - view.scale) > .03) { view.scale = scale; view.fit() }
  }
}

let game
await Promise.all([loadAssets(k => ui.progress(k)), document.fonts.load('400 20px "Dela Gothic One"', 'Щука'), document.fonts.load('500 16px "Golos Text Variable"', 'Щука')])
game = new Game()
if (import.meta.env.DEV) window.game = game

addEventListener('resize', () => game.resize())
addEventListener('blur', () => { keys.clear(); game.pause() })
document.addEventListener('visibilitychange', () => { if (document.hidden) game.pause() })
addEventListener('keydown', e => {
  if (e.repeat) return
  keys.add(e.code)
  if (e.code === 'KeyP' || e.code === 'Escape') game.screen === 'paused' ? ui.on.play() : game.pause()
  if (e.code === 'KeyM') ui.on.sound()
  if ((e.code === 'Space' || e.code === 'Enter') && e.target === document.body && game.screen !== 'run') ui.on.play()
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
})
addEventListener('keyup', e => keys.delete(e.code))

const metresPerPixel = () => 26 / Math.min(innerWidth * .8, 620)
canvas.addEventListener('pointerdown', e => {
  if (drag.id !== null) return
  Object.assign(drag, { id: e.pointerId, from: e.clientX, x: game.boat.x, target: game.boat.x })
  canvas.setPointerCapture(e.pointerId)
})
canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== drag.id) return
  drag.target = drag.x + (e.clientX - drag.from) * metresPerPixel()
  if (Math.abs(drag.target) > 13) { drag.target = Math.sign(drag.target) * 13; drag.x = drag.target; drag.from = e.clientX } // re-anchor so reversing is instant
})
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, e => { if (e.pointerId === drag.id) drag.id = null })
const button = document.getElementById('boost')
button.addEventListener('pointerdown', e => { boosting.held = true; button.setPointerCapture(e.pointerId) })
for (const type of ['pointerup', 'pointercancel']) button.addEventListener(type, () => { boosting.held = false })

let last = performance.now()
game.view.gl.setAnimationLoop(now => {
  const ms = now - last
  last = now
  if (game.manual) return // frame-by-frame capture in development
  game.tick(ms / 1000)
  if (!document.hidden && ms < 250) game.adapt(ms)
})
