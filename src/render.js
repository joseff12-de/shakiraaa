// Frame pipeline: planar mirror -> opaque scene -> water and spray on top -> bloom and light shafts -> grade -> FXAA.
import {
  BufferAttribute, BufferGeometry, Color, DepthTexture, FloatType, HalfFloatType, LinearSRGBColorSpace, Matrix4, Mesh, NoBlending, OrthographicCamera, PCFShadowMap,
  PerspectiveCamera, Plane, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { ECHO } from './assets.js'
import { skyUniforms } from './sky.js'

const triangle = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
const flat = new OrthographicCamera()

class Pass {
  constructor(fragment, uniforms) {
    this.uniforms = Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }]))
    this.mesh = new Mesh(triangle, new ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false, blending: NoBlending,
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 vUv; ${fragment}`,
    }))
    this.mesh.frustumCulled = false
    this.scene = new Scene().add(this.mesh)
  }
  render(gl, target, values) {
    for (const k in values) this.uniforms[k].value = values[k]
    gl.setRenderTarget(target)
    gl.render(this.scene, flat)
  }
}

const DOWN = /* glsl */`
  uniform sampler2D tMap; uniform vec2 uTexel; uniform float uKnee;
  void main() {
    vec3 c = texture2D(tMap, vUv).rgb * 4.;
    c += texture2D(tMap, vUv + uTexel).rgb + texture2D(tMap, vUv - uTexel).rgb + texture2D(tMap, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(tMap, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
    c /= 8.;
    float l = max(c.r, max(c.g, c.b));
    if (uKnee > 0.) c = min(c * max(l - uKnee, 0.) / max(l, 1e-4), vec3(14.));
    gl_FragColor = vec4(c, 1.);
  }`
const UP = /* glsl */`
  uniform sampler2D tMap, tAdd; uniform vec2 uTexel;
  void main() {
    vec3 c = vec3(0.);
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += texture2D(tMap, vUv + vec2(i, j) * uTexel).rgb * float((2 - abs(i)) * (2 - abs(j))) / 16.;
    gl_FragColor = vec4(c * .82 + texture2D(tAdd, vUv).rgb, 1.);
  }`
const SHAFTS = /* glsl */`
  uniform sampler2D tMap; uniform vec2 uSun;
  void main() {
    vec2 step = (uSun - vUv) / 28. * .8, p = vUv + step * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00583))));
    vec3 sum = vec3(0.); float w = 1.;
    for (int i = 0; i < 28; i++) {
      vec4 s = texture2D(tMap, clamp(p, .001, .999));
      sum += min(s.rgb, vec3(3.)) * (1. - s.a) * w * smoothstep(.75, .0, distance(p, uSun));
      p += step; w *= .955;
    }
    gl_FragColor = vec4(sum / 28., 1.);
  }`
const GRADE = /* glsl */`
  uniform sampler2D tMap, tBloom, tShafts; uniform float uExposure, uRush, uHurt, uTime, uAspect; uniform vec3 uShaftColor;
  vec3 aces(vec3 v) {
    v = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * v;
    vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .4329510) + .238081;
    return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.);
  }
  void main() {
    vec2 c = vUv - vec2(.5, .46); float r = dot(c * vec2(min(uAspect, 1.4), 1.), c * vec2(min(uAspect, 1.4), 1.));
    vec3 col = texture2D(tMap, vUv).rgb;
    if (uRush > .01) {
      float n = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00583))));
      for (int i = 1; i < 8; i++) col += texture2D(tMap, vUv - c * (float(i) + n) * .011 * uRush * smoothstep(.02, .3, r)).rgb;
      col /= 8.;
    }
    col += texture2D(tBloom, vUv).rgb * .085 + texture2D(tShafts, vUv).rgb * uShaftColor;
    col *= uExposure * (1. - r * .62);
    col = aces(col * 1.18);
    float l = dot(col, vec3(.2126, .7152, .0722));
    col = mix(vec3(l), col, 1.10);
    col = mix(col, col * vec3(.90, 1.02, 1.06), (1. - l) * .55);
    col = mix(col, vec3(l * .9, l * .16, l * .08), uHurt * smoothstep(.02, .42, r));
    col = pow(col, vec3(1. / 2.2));
    col += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .022;
    gl_FragColor = vec4(col, dot(col, vec3(.299, .587, .114)));
  }`
const FXAA = /* glsl */`
  uniform sampler2D tMap; uniform vec2 uTexel;
  void main() {
    vec4 m = texture2D(tMap, vUv);
    float nw = texture2D(tMap, vUv - uTexel).a, ne = texture2D(tMap, vUv + vec2(uTexel.x, -uTexel.y)).a, sw = texture2D(tMap, vUv + vec2(-uTexel.x, uTexel.y)).a, se = texture2D(tMap, vUv + uTexel).a;
    float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se)));
    vec2 d = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
    d = clamp(d / (min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se) * .03125, .0078)), -8., 8.) * uTexel;
    vec3 a = .5 * (texture2D(tMap, vUv - d / 6.).rgb + texture2D(tMap, vUv + d / 6.).rgb);
    vec3 b = a * .5 + .25 * (texture2D(tMap, vUv - d * .5).rgb + texture2D(tMap, vUv + d * .5).rgb);
    float l = dot(b, vec3(.299, .587, .114));
    gl_FragColor = vec4(hi - lo < .06 ? m.rgb : l < lo || l > hi ? a : b, 1.);
  }`

export class Renderer {
  size = new Vector2()
  scale = 1
  rush = 0
  hurt = 0

  constructor(canvas, { high }) {
    this.high = high
    const gl = this.gl = new WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
    gl.outputColorSpace = LinearSRGBColorSpace // GRADE encodes to sRGB itself
    gl.autoClear = false
    gl.shadowMap.enabled = true
    gl.shadowMap.type = PCFShadowMap
    gl.shadowMap.autoUpdate = false
    gl.setClearColor(new Color(0), 0)

    const hdr = (options = {}) => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, ...options })
    this.opaque = hdr({ depthBuffer: true, depthTexture: new DepthTexture(4, 4, FloatType), samples: high ? 4 : 0 })
    this.lit = hdr()
    this.mirror = hdr({ depthBuffer: true })
    this.graded = new WebGLRenderTarget(4, 4, { depthBuffer: false })
    this.mips = Array.from({ length: 6 }, () => hdr())
    this.ups = Array.from({ length: 5 }, () => hdr())
    this.shafts = hdr()

    const v = () => new Vector2()
    this.copy = new Pass('uniform sampler2D tMap; void main() { gl_FragColor = texture2D(tMap, vUv); }', { tMap: null })
    this.down = new Pass(DOWN, { tMap: null, uTexel: v(), uKnee: 0 })
    this.up = new Pass(UP, { tMap: null, tAdd: null, uTexel: v() })
    this.beams = new Pass(SHAFTS, { tMap: null, uSun: v() })
    this.grade = new Pass(GRADE, { tMap: null, tBloom: null, tShafts: null, uExposure: 1, uRush: 0, uHurt: 0, uTime: 0, uAspect: 1, uShaftColor: new Color() })
    this.fxaa = new Pass(FXAA, { tMap: null, uTexel: v() })

    this.mirrorCamera = new PerspectiveCamera()
    this.mirrorCamera.layers.enable(ECHO)
    this.mirrorMatrix = new Matrix4()
  }

  resize(width, height, dpr) {
    this.gl.setPixelRatio(dpr)
    this.gl.setSize(width, height, false)
    this.gl.getDrawingBufferSize(this.size)
    this.fit()
  }

  /** Re-allocates the internal targets; `scale` trades resolution for frame rate. */
  fit() {
    const w = Math.round(this.size.x * this.scale), h = Math.round(this.size.y * this.scale)
    for (const t of [this.opaque, this.lit, this.graded]) t.setSize(w, h)
    const at = d => [Math.max(2, w >> d), Math.max(2, h >> d)]
    this.mirror.setSize(...at(this.high ? 1 : 2))
    this.shafts.setSize(...at(2))
    this.mips.forEach((t, i) => t.setSize(...at(i + 1)))
    this.ups.forEach((t, i) => t.setSize(...at(i + 1)))
  }

  /** Camera reflected in y = 0, with the near plane laid onto the water so nothing below it is drawn. */
  reflect(camera) {
    const m = this.mirrorCamera, eye = new Vector3().setFromMatrixPosition(camera.matrixWorld)
    const look = new Vector3(0, 0, -1).transformDirection(camera.matrixWorld)
    m.position.set(eye.x, -eye.y, eye.z)
    m.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    m.up.y *= -1
    m.lookAt(eye.x + look.x, -eye.y - look.y, eye.z + look.z)
    m.updateMatrixWorld()
    m.projectionMatrix.copy(camera.projectionMatrix)
    this.mirrorMatrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse)

    const plane = new Plane(new Vector3(0, 1, 0), .06).applyMatrix4(m.matrixWorldInverse), p = m.projectionMatrix, e = p.elements
    const clip = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
    const q = new Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14])
    clip.multiplyScalar(2 / clip.dot(q))
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w
    return m
  }

  frame({ scene, overlay, camera, sky, sea, time }) {
    const { gl } = this, dome = sky.dome, u = sea.uniforms
    gl.shadowMap.needsUpdate = true // redrawn by the mirror pass, so from coarse twins
    camera.updateMatrixWorld()

    dome.visible = false
    gl.setRenderTarget(this.mirror)
    gl.clear()
    gl.render(scene, this.reflect(camera))
    dome.visible = true

    gl.setRenderTarget(this.opaque)
    gl.clear()
    gl.render(scene, camera)

    this.copy.render(gl, this.lit, { tMap: this.opaque.texture })
    u.uScene.value = this.opaque.texture
    u.uDepth.value = this.opaque.depthTexture
    u.uMirror.value = this.mirror.texture
    u.uMirrorMatrix.value = this.mirrorMatrix
    u.uResolution.value.set(this.lit.width, this.lit.height)
    gl.render(overlay, camera)

    const texel = t => new Vector2(1 / t.width, 1 / t.height)
    let from = this.lit
    this.mips.forEach((to, i) => { this.down.render(gl, to, { tMap: from.texture, uTexel: texel(from), uKnee: i ? 0 : 1.1 }); from = to })
    for (let i = this.ups.length - 1; i >= 0; i--) {
      this.up.render(gl, this.ups[i], { tMap: from.texture, tAdd: this.mips[i].texture, uTexel: texel(from) })
      from = this.ups[i]
    }

    const sun = skyUniforms.uSunDir.value.clone().multiplyScalar(500).add(camera.position).project(camera)
    const facing = sun.z < 1 ? Math.max(0, 1 - Math.max(Math.abs(sun.x), Math.abs(sun.y)) * .55) : 0
    if (facing) this.beams.render(gl, this.shafts, { tMap: this.lit.texture, uSun: new Vector2(sun.x, sun.y).multiplyScalar(.5).addScalar(.5) })

    this.grade.render(gl, this.graded, {
      tMap: this.lit.texture, tBloom: from.texture, tShafts: this.shafts.texture, uExposure: sky.now.exposure, uRush: this.rush, uHurt: this.hurt,
      uTime: time, uAspect: camera.aspect, uShaftColor: skyUniforms.uSunColor.value.clone().multiplyScalar(.42 * facing),
    })
    this.fxaa.render(gl, null, { tMap: this.graded.texture, uTexel: texel(this.graded) })
  }
}
