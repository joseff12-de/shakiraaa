// Time of day: palettes, sky dome, image-based light and the directional fog every material shares.
import { BackSide, Color, DirectionalLight, HemisphereLight, IcosahedronGeometry, Mesh, PMREMGenerator, Scene, ShaderMaterial, Vector3 } from 'three'

const palette = (o) => ({
  ...Object.fromEntries(['zenith', 'horizon', 'glow', 'cloud', 'sun', 'deep', 'shallow', 'ambient'].map(k => [k, new Color(o[k])])),
  dir: new Vector3().setFromSphericalCoords(1, Math.PI / 2 - o.elevation * Math.PI / 180, Math.PI + o.azimuth * Math.PI / 180),
  power: o.power, fog: o.fog, cover: o.cover, swell: o.swell, env: o.env, exposure: o.exposure,
})

export const HOURS = [
  palette({ zenith: '#5d93a6', horizon: '#f0cfa0', glow: '#ffb45e', cloud: '#fff0d8', sun: '#ffcf94', deep: '#0d302e', shallow: '#3f7f6c', ambient: '#a9c4c6', elevation: 17, azimuth: 24, power: 4.6, fog: .0062, cover: .42, swell: 1, env: 1.15, exposure: 1.0 }),
  palette({ zenith: '#5b7378', horizon: '#c6cdb8', glow: '#f4eec2', cloud: '#8f9b98', sun: '#fff2d2', deep: '#10302b', shallow: '#4d7f62', ambient: '#aebfb8', elevation: 38, azimuth: -34, power: 3.1, fog: .0085, cover: .78, swell: 1.9, env: 1.15, exposure: 1.05 }),
  palette({ zenith: '#3b6076', horizon: '#f5a566', glow: '#ff6a2c', cloud: '#ffa777', sun: '#ff9d5c', deep: '#0e2529', shallow: '#4a6350', ambient: '#93909a', elevation: 9, azimuth: 14, power: 5.2, fog: .0060, cover: .55, swell: 1.35, env: 1.2, exposure: 1.05 }),
  palette({ zenith: '#0a1e2c', horizon: '#2f5b64', glow: '#7fb8b4', cloud: '#2a4650', sun: '#a9d6e0', deep: '#041317', shallow: '#14474a', ambient: '#4c7480', elevation: 26, azimuth: -18, power: 1.9, fog: .0095, cover: .5, swell: 1.5, env: 1.3, exposure: 1.4 }),
]

const uniforms = {
  uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uGlow: { value: new Color() }, uCloud: { value: new Color() },
  uSunColor: { value: new Color() }, uSunDir: { value: new Vector3(0, 1, 0) }, uFog: { value: .006 }, uCover: { value: .5 }, uTime: { value: 0 },
  uSkyMap: { value: null }, uDisc: { value: 1 },
}
export const skyUniforms = uniforms

export const skyGLSL = /* glsl */`
  uniform vec3 uZenith, uHorizon, uGlow, uCloud, uSunColor, uSunDir;
  uniform float uFog, uCover, uTime, uDisc;
  uniform sampler2D uSkyMap;
  vec3 haze(vec3 d) {
    float s = max(dot(d, uSunDir), 0.);
    float h = max(d.y, 0.);
    vec3 c = mix(uHorizon, uZenith, 1. - exp(-h * 3.2));
    return c + uGlow * (pow(s, 5.) * .32 + pow(s, 40.) * .55) * exp(-h * 1.6);
  }
  vec3 skyColor(vec3 d) {
    vec3 c = haze(d);
    float s = max(dot(d, uSunDir), 0.);
    if (d.y > .0) {
      vec2 p = d.xz / (d.y + .16);
      float t = uTime * .004;
      float a = texture2D(uSkyMap, p * .11 + t).r * .68 + texture2D(uSkyMap, p * .31 - t * 1.4).b * .32;
      float lit = texture2D(uSkyMap, p * .11 + t + uSunDir.xz * .035).r * .68 + texture2D(uSkyMap, p * .31 - t * 1.4 + uSunDir.xz * .02).b * .32;
      float m = smoothstep(1. - uCover, 1. - uCover + .34, a) * smoothstep(.0, .16, d.y);
      vec3 cl = mix(uCloud * .62 + uZenith * .16, uCloud * 1.12 + uGlow * .35 * pow(s, 3.), smoothstep(-.10, .13, a - lit));
      c = mix(c, cl, m * .86);
      s *= 1. - m * .02;
    }
    c += uSunColor * uDisc * (smoothstep(.99955, .9998, s) * 26. + pow(s, 900.) * 3.);
    return c;
  }
  float fogAmount(float dist, float y) { return 1. - exp(-pow(dist * uFog * exp(-max(y, 0.) * .022), 1.55)); }
`

/** Gives a stock three.js material the shared fog. `patch(shader)` may extend it further. */
export function atmosphere(material, patch) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${skyGLSL}`)
      .replace('#include <fog_fragment>', /* glsl */`
        vec3 eyeDir = inverseTransformDirection(normalize(-vViewPosition), viewMatrix);
        float eyeDist = length(vViewPosition);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, haze(normalize(vec3(eyeDir.x, max(eyeDir.y, .02), eyeDir.z))), fogAmount(eyeDist, cameraPosition.y + eyeDir.y * eyeDist));`)
    patch?.(shader)
  }
  if (patch) material.customProgramCacheKey = () => patch.toString()
  return material
}

export class Sky {
  now = {}

  constructor(renderer, scene, map) {
    uniforms.uSkyMap.value = map
    this.scene = scene
    this.pmrem = new PMREMGenerator(renderer)
    this.dome = new Mesh(new IcosahedronGeometry(1, 5), new ShaderMaterial({
      uniforms, side: BackSide, depthWrite: false, depthTest: false, toneMapped: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 vDir; ${skyGLSL} void main() { gl_FragColor = vec4(skyColor(normalize(vDir)), 0.); }`,
    }))
    this.dome.frustumCulled = false
    this.dome.renderOrder = -10
    this.probe = new Scene().add(this.dome.clone())
    this.sun = new DirectionalLight('#fff', 1)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -.0004
    this.sun.shadow.normalBias = .045
    Object.assign(this.sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 160 })
    this.hemi = new HemisphereLight('#fff', '#2c2a20', .35)
    scene.add(this.dome, this.sun, this.sun.target, this.hemi)
    this.colors = { deep: new Color(), shallow: new Color() }
    this.set(0)
  }

  set(hour) {
    this.from = this.to = HOURS[hour % HOURS.length]
    this.apply(1)
  }

  fadeTo(hour, seconds = 5) {
    this.from = this.to
    this.to = HOURS[hour % HOURS.length]
    this.t = 0
    this.rate = 1 / seconds
  }

  apply(k) {
    const { from, to, now } = this
    for (const key of ['power', 'fog', 'cover', 'swell', 'env', 'exposure']) now[key] = from[key] + (to[key] - from[key]) * k
    const mix = (target, key) => target.lerpColors(from[key], to[key], k)
    mix(uniforms.uZenith.value, 'zenith'); mix(uniforms.uHorizon.value, 'horizon'); mix(uniforms.uGlow.value, 'glow')
    mix(uniforms.uCloud.value, 'cloud'); mix(uniforms.uSunColor.value, 'sun')
    mix(this.colors.deep, 'deep'); mix(this.colors.shallow, 'shallow')
    mix(this.hemi.color, 'ambient')
    uniforms.uSunDir.value.lerpVectors(from.dir, to.dir, k).normalize()
    uniforms.uFog.value = now.fog
    uniforms.uCover.value = now.cover
    this.sun.color.copy(uniforms.uSunColor.value)
    this.sun.intensity = now.power
    this.scene.environmentIntensity = now.env
    this.env?.dispose()
    uniforms.uDisc.value = 0 // the sun is a real light, keep it out of the ambient probe
    this.env = this.pmrem.fromScene(this.probe, .02)
    uniforms.uDisc.value = 1
    this.scene.environment = this.env.texture
  }

  update(dt, time, focus) {
    uniforms.uTime.value = time
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt * this.rate)
      // The environment probe is the expensive part, so refresh it in steps.
      const step = Math.ceil(this.t * 24) / 24
      if (step !== this.step) this.apply(this.step = step)
    }
    this.sun.target.position.set(focus.x, 0, focus.z - 14)
    this.sun.position.copy(uniforms.uSunDir.value).multiplyScalar(70).add(this.sun.target.position)
  }
}
