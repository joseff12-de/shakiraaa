// The river: one wave function shared by CPU and GPU, a scrolling foam map, and the water surface shader.
import { BufferAttribute, BufferGeometry, HalfFloatType, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector4, WebGLRenderTarget } from 'three'
import { skyGLSL, skyUniforms } from './sky.js'

//             dir x, dir z, wavelength, amplitude, speed
const WAVES = [[.25, .97, 23, .15, 1.0], [-.62, .78, 13, .085, 1.3], [.85, .52, 7.5, .045, 1.7], [-.2, -.98, 4.6, .022, 2.2]]
const FOAM_AREA = 90, FOAM_SIZE = 512, STAMPS = 24

let swell = 1, clock = 0

export function waveHeight(x, z) {
  let y = 0
  for (const [dx, dz, len, amp, speed] of WAVES) y += amp * Math.sin((dx * x + dz * z) * 2 * Math.PI / len + clock * speed)
  return y * swell
}

const waveGLSL = /* glsl */`
  uniform float uClock, uSwell;
  vec3 wave(vec2 p) {                       // x,z slope and height
    vec3 o = vec3(0.); float k, a, s;
    ${WAVES.map(([dx, dz, len, amp, speed]) => {
      const k = 2 * Math.PI / len
      return `s = dot(p, vec2(${(dx * k).toFixed(5)}, ${(dz * k).toFixed(5)})) + uClock * ${speed.toFixed(3)}; k = cos(s) * ${amp.toFixed(4)};
      o += vec3(k * ${(dx * k).toFixed(5)}, k * ${(dz * k).toFixed(5)}, sin(s) * ${amp.toFixed(4)});`
    }).join('\n')}
    return o * uSwell;
  }`

/** Grid that is dense near the camera and reaches the horizon. */
function surfaceGeometry(n) {
  const g = new BufferGeometry(), pos = new Float32Array((n + 1) ** 2 * 3), index = []
  const warp = t => Math.sign(t) * (Math.abs(t) * 26 + Math.abs(t) ** 5 * 700)
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    pos.set([warp(i / n * 2 - 1), 0, warp(j / n * 2 - 1)], (j * (n + 1) + i) * 3)
    if (i < n && j < n) { const a = j * (n + 1) + i; index.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2) }
  }
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setIndex(index)
  return g
}

export class Sea {
  queue = []

  constructor(renderer, map) {
    this.renderer = renderer
    const target = () => new WebGLRenderTarget(FOAM_SIZE, FOAM_SIZE, { type: HalfFloatType, depthBuffer: false })
    this.foam = [target(), target()]
    this.center = new Vector2()
    this.foamPass = new ShaderMaterial({
      uniforms: { uPrev: { value: null }, uShift: { value: new Vector2() }, uCenter: { value: this.center }, uStamps: { value: Array.from({ length: STAMPS }, () => new Vector4()) }, uDt: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform sampler2D uPrev; uniform vec2 uShift, uCenter; uniform vec4 uStamps[${STAMPS}]; uniform float uDt;
        void main() {
          vec2 uv = vUv + uShift, e = vec2(1.1 / ${FOAM_SIZE}., 0.);
          vec2 c = texture2D(uPrev, uv).rg;
          vec2 blur = (texture2D(uPrev, uv + e).rg + texture2D(uPrev, uv - e).rg + texture2D(uPrev, uv + e.yx).rg + texture2D(uPrev, uv - e.yx).rg) * .25;
          c = mix(c, blur, vec2(.10, .30));
          c *= exp(-uDt * vec2(.62, 1.5));
          if (any(greaterThan(abs(uv - .5), vec2(.498)))) c = vec2(0.);
          vec2 p = uCenter + (vUv - .5) * ${FOAM_AREA}.;
          for (int i = 0; i < ${STAMPS}; i++) {
            vec4 s = uStamps[i];
            float d = length(p - s.xy) / max(s.z, .01);
            c += abs(s.w) * vec2(s.w > 0. ? 1. : 0., 1.) * smoothstep(1., .25, d) * uDt * 9.;
          }
          gl_FragColor = vec4(min(c, 1.6), 0., 1.);
        }`,
    })
    this.quad = new Scene().add(new Mesh(new PlaneGeometry(2, 2), this.foamPass))
    this.camera = new OrthographicCamera()

    this.uniforms = {
      ...skyUniforms, uClock: { value: 0 }, uSwell: { value: 1 }, uSea: { value: map }, uFoam: { value: null }, uFoamCenter: { value: this.center },
      uScene: { value: null }, uDepth: { value: null }, uMirror: { value: null }, uMirrorMatrix: { value: null }, uResolution: { value: new Vector2() },
      uNear: { value: .3 }, uFar: { value: 900 }, uDeep: { value: null }, uShallow: { value: null }, uRing: { value: new Vector4(0, 0, 0, 0) },
    }
    this.mesh = new Mesh(surfaceGeometry(190), new ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false,
      vertexShader: /* glsl */`
        ${waveGLSL}
        varying vec3 vWorld; varying float vViewZ;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.);
          w.y = wave(w.xz).z * smoothstep(300., 60., length(position.xz));
          vWorld = w.xyz;
          vec4 v = viewMatrix * w; vViewZ = -v.z;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */`
        ${skyGLSL} ${waveGLSL}
        varying vec3 vWorld; varying float vViewZ;
        uniform sampler2D uSea, uFoam, uScene, uDepth, uMirror;
        uniform mat4 uMirrorMatrix;
        uniform vec2 uResolution, uFoamCenter;
        uniform vec3 uDeep, uShallow;
        uniform vec4 uRing;
        uniform float uNear, uFar;
        float sceneZ(vec2 uv) { float d = texture2D(uDepth, uv).x * 2. - 1.; return 2. * uNear * uFar / (uFar + uNear - d * (uFar - uNear)); }
        void main() {
          vec2 uv = gl_FragCoord.xy / uResolution;
          float z = sceneZ(uv);
          if (z < vViewZ - .02) discard;
          vec3 ray = vWorld - cameraPosition; float dist = length(ray); vec3 V = -ray / dist;
          vec2 p = vWorld.xz;
          vec3 w = wave(p);

          // ripples: three drifting layers, faded with distance to avoid shimmer
          vec2 r = (texture2D(uSea, p * .042 + uClock * vec2(.010, .016)).rg - .5) * 1.0
                 + (texture2D(uSea, p.yx * .115 - uClock * vec2(.021, .013)).rg - .5) * .75
                 + (texture2D(uSea, p * .31 + uClock * vec2(-.04, .05)).rg - .5) * .42 * smoothstep(60., 8., dist);
          float calm = .55 + .45 * uSwell;
          vec2 slope = w.xy * smoothstep(260., 60., dist) + r * .34 * calm * mix(1., .35, smoothstep(20., 200., dist));

          // wake
          vec2 fuv = (p - uFoamCenter) / ${FOAM_AREA}. + .5, e = vec2(1.5 / ${FOAM_SIZE}., 0.);
          vec2 f = texture2D(uFoam, fuv).rg;
          float inside = step(max(abs(fuv.x - .5), abs(fuv.y - .5)), .495);
          f *= inside;
          vec2 fg = vec2(texture2D(uFoam, fuv + e).g - texture2D(uFoam, fuv - e).g, texture2D(uFoam, fuv + e.yx).g - texture2D(uFoam, fuv - e.yx).g) * inside;
          slope -= fg * .9;
          vec3 N = normalize(vec3(-slope.x, 1., -slope.y));

          // refraction with absorption
          float thick = max(z - vViewZ, 0.) * dist / vViewZ;
          vec2 bent = uv + N.xz * .045 * min(thick, 2.) / (1. + dist * .08);
          float bz = sceneZ(bent);
          if (bz > vViewZ) thick = max(bz - vViewZ, 0.) * dist / vViewZ; else bent = uv;
          float path = min(thick, 60.);
          vec3 absorb = exp(-path * vec3(.62, .26, .30));
          vec3 L = uSunDir;
          float through = pow(max(dot(-V, normalize(L + vec3(0., -.25, 0.))), 0.), 3.);
          vec3 body = uDeep * (1. + .35 * w.z) + uShallow * (max(w.z + .10, 0.) * .55 + f.g * .16) * (.35 + through * 1.6);
          vec3 color = mix(body, texture2D(uScene, bent).rgb, absorb);

          // reflection
          vec3 R = reflect(-V, N); R.y = abs(R.y) + .015; R = normalize(R);
          vec4 m = uMirrorMatrix * vec4(vWorld.x, 0., vWorld.z, 1.);
          vec2 muv = m.xy / m.w + slope * vec2(.10, .16) * (.25 + 1. / (1. + dist * .06));
          vec4 mir = texture2D(uMirror, clamp(muv, .002, .998));
          vec3 refl = mix(skyColor(R), mir.rgb / max(mir.a, .001), mir.a);
          float F = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
          F = min(F, .82);
          color = mix(color, refl, F);

          // sun glitter
          vec3 H = normalize(L + V);
          float nh = max(dot(N, H), 0.);
          color += uSunColor * (pow(nh, 900.) * 22. + pow(nh, 160.) * 1.1) * smoothstep(0., .08, L.y);

          // foam: wake, shoreline and crests, all cut out of the same lace
          float lace = texture2D(uSea, p * .16 + r * .02).b * .62 + texture2D(uSea, p * .47 - r * .03).b * .38;
          float edge = smoothstep(.55, .0, thick * V.y * 1.6) * (.62 + .25 * sin(uClock * 1.7 + p.x * .7 + p.y * .9));
          float crest = smoothstep(.17, .30, w.z / max(uSwell, 1.) * (.5 + .5 * uSwell) + r.x * .1) * .30 * (uSwell - 1.);
          float amount = clamp(f.r + edge + crest, 0., 1.35);
          float foam = smoothstep(1.02 - amount, 1.34 - amount, lace + .12);
          foam = max(foam, smoothstep(.95, 1.6, f.r) * smoothstep(.12, .5, lace) * .9);
          vec3 foamLit = (haze(vec3(0., 1., 0.)) * .42 + uSunColor * max(dot(N, L) * .75 + .15, 0.) + uHorizon * .22) * .82;
          color = mix(color, foamLit, foam * .92);

          // the pike's strike marker: boiling water, not a UI decal
          if (uRing.w > 0.) {
            float d = length(p - uRing.xy), R0 = uRing.z;
            float boil = texture2D(uSea, p * .22 + uClock * vec2(.0, .35)).b;
            float ring = smoothstep(.5 + dist * .009, .0, abs(d - R0 - (boil - .5) * .5));
            float disc = smoothstep(R0, R0 * .2, d) * (.25 + .5 * boil);
            float ticks = smoothstep(.2, .6, sin(atan(p.y - uRing.y, p.x - uRing.x) * 9. + uClock * 3.));
            vec3 hot = mix(vec3(1., .72, .25), vec3(1., .13, .04), clamp(uRing.w - 1., 0., 1.));
            float on = min(uRing.w, 1.);
            color = mix(color, hot * 3.2, clamp(ring * (.45 + .55 * ticks), 0., 1.) * on);
            color = mix(color, mix(uDeep * .25, hot, .30), disc * .75 * on);
          }

          color = mix(color, haze(normalize(vec3(-V.x, max(-V.y, .02), -V.z))), fogAmount(dist, 0.));
          gl_FragColor = vec4(color, 1.);
        }`,
    }))
    this.mesh.frustumCulled = false
  }

  /** Foam puff at world x,z. Negative strength ruffles the water without foam. */
  stamp(x, z, radius, strength) { this.queue.push([x, z, radius, strength]) }

  update(dt, time, focus, sky) {
    clock = this.uniforms.uClock.value = time
    swell = this.uniforms.uSwell.value = sky.now.swell
    this.uniforms.uDeep.value = sky.colors.deep
    this.uniforms.uShallow.value = sky.colors.shallow
    this.mesh.position.set(focus.x, 0, focus.z)

    const texel = FOAM_AREA / FOAM_SIZE, u = this.foamPass.uniforms
    const x = Math.round(focus.x / texel) * texel, z = Math.round((focus.z - FOAM_AREA * .22) / texel) * texel
    u.uShift.value.set((x - this.center.x) / FOAM_AREA, (z - this.center.y) / FOAM_AREA)
    this.center.set(x, z)
    u.uStamps.value.forEach((v, i) => v.set(...(this.queue[i] ?? [0, 1e6, 1, 0])))
    this.queue.splice(0, STAMPS)
    if (this.queue.length > 60) this.queue.length = 60
    u.uDt.value = dt
    u.uPrev.value = this.foam[0].texture
    this.renderer.setRenderTarget(this.foam[1])
    this.renderer.render(this.quad, this.camera)
    this.foam.reverse()
    this.uniforms.uFoam.value = this.foam[0].texture
  }
}
