// Spray, smoke, fire and the water crowns thrown up by the pike and the mines.
import { AddEquation, BufferAttribute, CustomBlending, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PointLight, ShaderMaterial } from 'three'
import { skyGLSL } from './sky.js'

const MAX = 1500
export const SPRAY = 0, DROP = 1, SMOKE = 2, FIRE = 3, SPARK = 4, MIST = 5, GOLD = 6
//               life  gravity drag growth
const TRAITS = [[1.0, 15, .9, 1.9], [1.1, 16, .2, 0], [2.4, -1.6, 1.7, 2.6], [.62, -3, 2.6, 2.4], [1.0, 13, .5, 0], [2.0, .6, 1.4, 2.2], [.75, 5, 1.6, 0]]

const premultiplied = { transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }
const depthGLSL = /* glsl */`
  uniform sampler2D uDepth, uSea; uniform vec2 uResolution; uniform float uNear, uFar;
  float gap(float viewZ) { float d = texture2D(uDepth, gl_FragCoord.xy / uResolution).x * 2. - 1.; return 2. * uNear * uFar / (uFar + uNear - d * (uFar - uNear)) - viewZ; }
  // Light scattered through airborne water, dimmed after dark.
  vec3 waterLight(vec3 eye) { return haze(vec3(0., 1., 0.)) * .55 + uHorizon * .35 + uSunColor * min(1., .12 + uHorizon.g * 2.4) * (.62 + 1.2 * pow(max(dot(eye, uSunDir), 0.), 6.)); }`

export class Effects {
  group = new Group()
  crowns = []

  constructor(sea) {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    this.pos = new Float32Array(MAX * 3)
    this.vel = new Float32Array(MAX * 3)
    this.data = new Float32Array(MAX * 4) // size, age, seed, kind
    this.life = new Float32Array(MAX)
    for (const [name, array, size] of [['iPos', this.pos, 3], ['iVel', this.vel, 3], ['iData', this.data, 4]])
      g.setAttribute(name, new InstancedBufferAttribute(array, size).setUsage(DynamicDrawUsage))
    this.count = 0
    this.geometry = g

    this.particles = new Mesh(g, new ShaderMaterial({
      ...premultiplied, uniforms: sea.uniforms,
      vertexShader: /* glsl */`
        attribute vec3 iPos, iVel; attribute vec4 iData;
        varying vec2 vUv; varying vec4 vData; varying float vZ; varying vec3 vWorld;
        void main() {
          vUv = position.xy; vData = iData; vWorld = iPos;
          vec4 v = viewMatrix * vec4(iPos, 1.);
          bool streak = iData.w == ${DROP}. || iData.w == ${SPARK}. || iData.w == ${GOLD}.;
          vec2 c;
          if (streak) {
            vec2 along = (viewMatrix * vec4(iVel, 0.)).xy; float l = length(along); along = l > .01 ? along / l : vec2(0., 1.);
            c = (along * position.y * (1. + min(l * .16, 3.5)) + vec2(along.y, -along.x) * position.x) * iData.x;
          } else {
            float a = iData.z * 6.283 + (iData.z - .5) * iData.y * 2.; 
            c = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * iData.x;
          }
          v.xy += c; vZ = -v.z;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */`
        ${skyGLSL} ${depthGLSL}
        varying vec2 vUv; varying vec4 vData; varying float vZ; varying vec3 vWorld;
        void main() {
          float r = length(vUv), age = vData.y, kind = floor(vData.w + .5);
          if (r > 1.) discard;
          float soft = clamp(gap(vZ) / (.12 + vData.x * .4), 0., 1.) * smoothstep(.4, 1.6, vZ) * (kind == ${FIRE}. || kind == ${SMOKE}. || kind == ${MIST}. ? smoothstep(5., 15., vZ) : kind == ${SPRAY}. ? smoothstep(3., 11., vZ + 6. - vData.x * 8.) : 1.);
          if (soft <= 0.) discard;
          vec3 eye = normalize(vWorld - cameraPosition);
          vec3 day = waterLight(eye);
          float noise = texture2D(uSea, vUv * .13 + vData.z * 7.3).b * .6 + texture2D(uSea, vUv * .36 + vData.z * 3.1).b * .4;
          vec3 c; float a; float glow = 0.;
          if (kind == ${SPRAY}.) {
            float cut = .16 + age * .5 + r * r * .75;
            a = smoothstep(cut, cut + .12, noise) * smoothstep(0., .06, age);
            c = day * mix(.6, 1.08, smoothstep(cut, cut + .4, noise)) * (.9 + .15 * vUv.y);
          } else if (kind == ${DROP}.) {
            a = smoothstep(1., .4, r) * .9; c = day * 1.05;
          } else if (kind == ${MIST}.) {
            a = smoothstep(1., .1, r) * noise * .42 * (1. - age) * smoothstep(0., .15, age); c = day * .95;
          } else if (kind == ${SMOKE}.) {
            float cut = .08 + age * .42 + r * r * .7;
            a = smoothstep(cut, cut + .32, noise) * .82 * smoothstep(1., .5, age);
            c = day * mix(.05, .30, age) * (.8 + .4 * vUv.y) + vec3(1., .22, .03) * smoothstep(.3, .0, age) * noise * 2.;
          } else if (kind == ${FIRE}.) {
            float cut = age * .72 + r * r * .75;
            a = smoothstep(cut, cut + .22, noise); glow = .7;
            c = mix(vec3(5.2, 2.5, .62), vec3(2.6, .30, .02), smoothstep(.0, .75, age + r * .5 - (noise - .4)));
          } else if (kind == ${SPARK}.) {
            a = smoothstep(1., .2, r) * (1. - age); glow = 1.; c = vec3(9., 3.4, .7);
          } else {
            a = smoothstep(1., .1, r) * (1. - age); glow = .8; c = vec3(4.2, 2.3, .5);
          }
          a *= soft;
          c = mix(c, haze(eye), fogAmount(vZ, vWorld.y));
          gl_FragColor = vec4(c * a, a * (1. - glow));
        }`,
    }))
    this.particles.frustumCulled = false
    this.particles.renderOrder = 3

    const tube = new CylinderGeometry(1, .62, 1, 48, 14, true).translate(0, .5, 0)
    for (let i = 0; i < 7; i++) {
      const crown = new Mesh(tube, new ShaderMaterial({
        ...premultiplied, side: DoubleSide, uniforms: { ...sea.uniforms, uAge: { value: 1 }, uSeed: { value: 0 } },
        vertexShader: /* glsl */`
          uniform sampler2D uSea; uniform float uAge, uSeed; varying vec2 vUv; varying float vZ; varying vec3 vWorld;
          void main() {
            vUv = uv; vec3 p = position;
            float jag = texture2D(uSea, vec2(uv.x * 1.2 + uSeed, uSeed)).b;
            float up = 1.15 * sin(min(uAge * 1.15, 1.) * 3.14159) * (.45 + 1.1 * jag);
            p.xz *= mix(1., .55 + uAge * 1.7, uv.y * uv.y) * (.75 + uAge * .5);
            p.y *= up;
            vec4 w = modelMatrix * vec4(p, 1.); vWorld = w.xyz;
            vec4 v = viewMatrix * w; vZ = -v.z; gl_Position = projectionMatrix * v;
          }`,
        fragmentShader: /* glsl */`
          ${skyGLSL} ${depthGLSL}
          uniform float uAge, uSeed; varying vec2 vUv; varying float vZ; varying vec3 vWorld;
          void main() {
            vec2 q = vec2(vUv.x * 4. + uSeed, vUv.y * .42 - uAge * .9);
            float n = texture2D(uSea, q).b * .55 + texture2D(uSea, q * 2.7).b * .45;
            float cut = .30 + uAge * .50 + pow(vUv.y, 1.6) * .34;
            float a = smoothstep(cut, cut + .16, n + .12) * smoothstep(1., .82, uAge) * smoothstep(1., .9, vUv.y) * clamp(gap(vZ) * 1.5, 0., 1.) * smoothstep(5., 17., vZ);
            vec3 eye = normalize(vWorld - cameraPosition);
            vec3 c = waterLight(eye) * mix(.62, 1.1, n);
            a *= .94; c = mix(c, haze(eye), fogAmount(vZ, vWorld.y));
            gl_FragColor = vec4(c * a, a);
          }`,
      }))
      crown.visible = false
      crown.frustumCulled = false
      crown.renderOrder = 2
      this.crowns.push(crown)
    }
    this.group.add(this.particles, ...this.crowns)
    this.flash = new PointLight('#ff9a3c', 0, 60, 1.6)
    this.sea = sea
  }

  emit(kind, x, y, z, vx, vy, vz, size, life = 1) {
    const i = this.count < MAX ? this.count++ : Math.random() * MAX | 0
    this.pos.set([x, y, z], i * 3)
    this.vel.set([vx, vy, vz], i * 3)
    this.data.set([size, 0, Math.random(), kind], i * 4)
    this.life[i] = TRAITS[kind][0] * life * (.7 + Math.random() * .6)
  }

  /** `n` particles thrown from a point into an upward cone. */
  burst(kind, n, { x, y = 0, z }, { up = 6, out = 4, size = .4, spread = .3, life = 1, vz = 0 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()), s = size * (.5 + Math.random())
      this.emit(kind, x + Math.cos(a) * r * spread, y, z + Math.sin(a) * r * spread, Math.cos(a) * out * r, up * (.35 + Math.random() * .8), Math.sin(a) * out * r + vz, s, life)
    }
  }

  crown(x, z, radius, height, duration = 1.1) {
    const c = this.crowns.reduce((a, b) => b.material.uniforms.uAge.value > a.material.uniforms.uAge.value ? b : a)
    c.position.set(x, -.25, z)
    c.scale.set(radius, height, radius)
    c.duration = duration
    c.material.uniforms.uAge.value = 0
    c.material.uniforms.uSeed.value = Math.random()
    c.visible = true
  }

  splash(x, z, power = 1) {
    this.crown(x, z, 1.5 * power, 3.4 * power)
    this.burst(SPRAY, 26 * power, { x, z }, { up: 9 * Math.sqrt(power), out: 6 * power, size: .55 * power, spread: 1.4 * power })
    this.burst(DROP, 34 * power, { x, y: .4, z }, { up: 12 * Math.sqrt(power), out: 8 * power, size: .05, spread: 1.2 * power })
    this.burst(MIST, 6 * power, { x, y: .6, z }, { up: 2, out: 3 * power, size: 1.7 * power, spread: 1.5 * power })
    this.sea.stamp(x, z, 3 * power, 5)
  }

  explosion(x, z) {
    this.splash(x, z, 1.7)
    this.crown(x, z, 1.3, 11, 1.5)
    this.burst(FIRE, 34, { x, y: .8, z }, { up: 10, out: 8, size: 1.15, spread: 1.2 })
    this.burst(SMOKE, 26, { x, y: 1.5, z }, { up: 9, out: 5, size: 1.5, spread: 1.4 })
    this.burst(SPARK, 46, { x, y: .8, z }, { up: 17, out: 15, size: .05, spread: .5 })
    this.sea.stamp(x, z, 7, 5)
    this.flash.position.set(x, 3, z)
    this.flash.intensity = 900
  }

  clear() {
    this.count = 0
    for (const c of this.crowns) c.visible = false
  }

  update(dt) {
    const { pos, vel, data, life } = this
    for (let i = 0; i < this.count; i++) {
      const kind = data[i * 4 + 3], [, gravity, drag, growth] = TRAITS[kind], k = Math.exp(-drag * dt), p = i * 3
      data[i * 4 + 1] += dt / life[i]
      vel[p] *= k; vel[p + 1] = vel[p + 1] * k - gravity * dt; vel[p + 2] *= k
      pos[p] += vel[p] * dt; pos[p + 1] += vel[p + 1] * dt; pos[p + 2] += vel[p + 2] * dt
      data[i * 4] += growth * dt * data[i * 4] * (1 - data[i * 4 + 1])
      if (data[i * 4 + 1] < 1 && pos[p + 1] > -.4) continue
      const last = --this.count
      if (last !== i) {
        pos.copyWithin(p, last * 3, last * 3 + 3); vel.copyWithin(p, last * 3, last * 3 + 3)
        data.copyWithin(i * 4, last * 4, last * 4 + 4); life[i] = life[last]
        i--
      }
    }
    this.geometry.instanceCount = this.count
    for (const name of ['iPos', 'iVel', 'iData']) this.geometry.attributes[name].needsUpdate = true
    for (const c of this.crowns) if (c.visible) c.visible = (c.material.uniforms.uAge.value += dt / c.duration) < 1
    this.flash.intensity *= Math.exp(-dt * 7)
  }
}
