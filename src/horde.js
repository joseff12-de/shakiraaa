import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, NOISE, WPOS } from './shared.js';
// GPU-инстансинг анимированных скелетов: позы костей запечены в текстуру,
// вся орда одного типа рисуется одним вызовом.
const FPS = 40;
export function bakeClips(gltf, clips) {
  const root = gltf.scene, mixer = new THREE.AnimationMixer(root); let skin; root.traverse(o => { if (o.isSkinnedMesh && !skin) skin = o; });
  const { bones, boneInverses } = skin.skeleton, nb = bones.length, info = {}; let rows = 0;
  for (const c of clips) { const n = Math.max(2, Math.ceil(c.duration * FPS)); info[c.name] = { row: rows, n, dur: c.duration }; rows += n; }
  const data = new Float32Array(nb * 3 * rows * 4), m = new THREE.Matrix4(); let p = 0;
  for (const c of clips) { mixer.stopAllAction(); const a = mixer.clipAction(c); a.play(); const n = info[c.name].n;
    for (let f = 0; f < n; f++) { mixer.setTime(Math.min(c.duration * f / n, c.duration - 1e-4)); root.updateMatrixWorld(true);
      for (let b = 0; b < nb; b++) { m.multiplyMatrices(bones[b].matrixWorld, boneInverses[b]); const e = m.elements;
        data[p++] = e[0]; data[p++] = e[4]; data[p++] = e[8]; data[p++] = e[12]; data[p++] = e[1]; data[p++] = e[5]; data[p++] = e[9]; data[p++] = e[13]; data[p++] = e[2]; data[p++] = e[6]; data[p++] = e[10]; data[p++] = e[14]; } } }
  mixer.stopAllAction(); skin.skeleton.pose(); root.updateMatrixWorld(true);
  const tex = new THREE.DataTexture(data, nb * 3, rows, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
  return { tex, info };
}
function buildGeo(gltf, weapons) {
  const root = gltf.scene; root.updateMatrixWorld(true); let skel; root.traverse(o => { if (o.isSkinnedMesh) skel ??= o.skeleton; });
  const bi = n => skel.bones.findIndex(b => b.name === n), out = []; let map;
  const add = (g, mtx, bone, mat, skinned) => { const n = g.attributes.position.count, q = new THREE.BufferGeometry(), src = g.clone(); if (mtx) src.applyMatrix4(mtx);
    q.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => src.attributes.position.getComponent(i / 3 | 0, i % 3)), 3));
    const nn = new Float32Array(n * 3), uv = new Float32Array(n * 2), J = new Float32Array(n * 4), W = new Float32Array(n * 4), G = new Float32Array(n);
    const glow = !mat.map; if (!glow) map ??= mat.map;
    for (let i = 0; i < n; i++) { nn[i * 3] = src.attributes.normal.getX(i); nn[i * 3 + 1] = src.attributes.normal.getY(i); nn[i * 3 + 2] = src.attributes.normal.getZ(i);
      if (src.attributes.uv) { uv[i * 2] = src.attributes.uv.getX(i); uv[i * 2 + 1] = src.attributes.uv.getY(i); }
      if (skinned) { J[i * 4] = g.attributes.skinIndex.getX(i); J[i * 4 + 1] = g.attributes.skinIndex.getY(i); W[i * 4] = g.attributes.skinWeight.getX(i); W[i * 4 + 1] = g.attributes.skinWeight.getY(i);
        const s = W[i * 4] + W[i * 4 + 1] || 1; W[i * 4] /= s; W[i * 4 + 1] /= s; } else { J[i * 4] = bone; W[i * 4] = 1; } G[i] = glow ? 1 : 0; }
    q.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); q.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    q.setAttribute('aJ', new THREE.BufferAttribute(J, 4)); q.setAttribute('aW', new THREE.BufferAttribute(W, 4)); q.setAttribute('aG', new THREE.BufferAttribute(G, 1));
    q.setIndex(src.index ? Array.from(src.index.array) : [...Array(n).keys()]); out.push(q); };
  root.traverse(o => { if (!o.isMesh) return;
    if (o.isSkinnedMesh) add(o.geometry, o.bindMatrix, 0, o.material, true);
    else { let b = o.parent; const rel = o.matrix.clone(); while (b && !skel.bones.includes(b)) { rel.premultiply(b.matrix); b = b.parent; } if (!b) return;
      const k = skel.bones.indexOf(b); add(o.geometry, rel.premultiply(skel.boneInverses[k].clone().invert()), k, o.material, false); } });
  for (const [w, slot, s = 1] of weapons) { const k = bi(slot); w.updateMatrixWorld(true); w.traverse(o => { if (o.isMesh) add(o.geometry, new THREE.Matrix4().makeScale(s, s, s).premultiply(skel.boneInverses[k].clone().invert()), k, o.material, false); }); }
  return { geo: mergeGeometries(out), map };
}
const VERT = /* glsl */`
uniform highp sampler2D uBones; attribute vec4 aJ,aW; attribute float aG; attribute vec4 aAnim,aFx;
varying float vG; varying vec4 vFx; varying float vFl; varying vec3 vWP,vLP;
mat4 bAt(float j,float r){ ivec2 c=ivec2(int(j)*3,int(r)); vec4 a=texelFetch(uBones,c,0),b=texelFetch(uBones,c+ivec2(1,0),0),d=texelFetch(uBones,c+ivec2(2,0),0);
 return mat4(a.x,b.x,d.x,0.,a.y,b.y,d.y,0.,a.z,b.z,d.z,0.,a.w,b.w,d.w,1.); }
mat4 pose(float r){ mat4 m=bAt(aJ.x,r)*aW.x; if(aW.y>.01) m+=bAt(aJ.y,r)*aW.y; return m; }
mat4 skinM(){ mat4 m=pose(aAnim.x); if(aAnim.z>.01) m=m*(1.-aAnim.z)+pose(aAnim.y)*aAnim.z; return m; }
`;
const SET = 'vG=aG;vFx=aFx;vFl=aAnim.w;vLP=position;';
const DISS = 'if(vFx.x>0.){ float dn=vn3(vLP*5.)*.65+vn3(vLP*13.)*.35; if(dn<vFx.x) discard; }';
export class Horde {
  constructor(scene, gltf, bake, cap, { weapons = [], eye = [0.25, 1.5, 1.35], shadow = true, tint = [1, 1, 1] } = {}) {
    const { geo, map } = buildGeo(gltf, weapons); this.cap = cap; this.info = bake.info; this.n = 0;
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.72, metalness: 0.02, color: new THREE.Color(...tint) }); map.anisotropy = 4;
    const uni = { uBones: { value: bake.tex }, uEye: { value: new THREE.Color(...eye) }, uDawn: U.uDawn };
    mat.onBeforeCompile = s => { Object.assign(s.uniforms, uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT)
        .replace('#include <beginnormal_vertex>', 'mat4 sk_=skinM(); vec3 objectNormal=mat3(sk_)*normal;' + SET)
        .replace('#include <begin_vertex>', 'vec3 transformed=(sk_*vec4(position,1.)).xyz;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n' + WPOS);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uEye;uniform float uDawn;varying float vG,vFl;varying vec4 vFx;varying vec3 vWP,vLP;' + NOISE)
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfloat edge_=0.; if(vFx.x>0.){ float dn=vn3(vLP*5.)*.65+vn3(vLP*13.)*.35; if(dn<vFx.x) discard; edge_=1.-smoothstep(0.,.13,dn-vFx.x);}')
        .replace('#include <opaque_fragment>', `
          vec3 ec=mix(uEye,vec3(2.2,.25,.2),vFx.y);
          float rm=pow(1.-saturate(dot(normal,normalize(vViewPosition))),2.6)*(.65+.35*normal.y);
          outgoingLight+=mix(mix(vec3(.13,.42,.55),vec3(1.1,.12,.1),vFx.y),vec3(1.,.5,.25),uDawn)*rm*(.5+vFx.y*.7);
          outgoingLight+=vec3(1.6,1.15,.7)*vFl*(.35+rm);
          outgoingLight=mix(outgoingLight,ec*vFx.z*4.5,vG);
          outgoingLight+=vec3(7.,2.1,.35)*edge_; if(any(isnan(outgoingLight))) outgoingLight=vec3(0.);
          #include <opaque_fragment>`); };
    mat.customProgramCacheKey = () => 'horde';
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    dm.onBeforeCompile = s => { Object.assign(s.uniforms, uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT).replace('#include <begin_vertex>', 'vec3 transformed=(skinM()*vec4(position,1.)).xyz;' + SET);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vFx;varying vec3 vLP;' + NOISE).replace('#include <clipping_planes_fragment>', DISS); };
    dm.customProgramCacheKey = () => 'hordeD';
    const m = this.mesh = new THREE.InstancedMesh(geo, mat, cap); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; m.customDepthMaterial = dm;
    this.aAnim = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aFx = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aAnim', this.aAnim); geo.setAttribute('aFx', this.aFx); m.count = 0; scene.add(m);
  }
  begin() { this.n = 0; }
  row(clip, t, loop) { const c = this.info[clip]; let f = t / c.dur * c.n; f = loop ? f % c.n : Math.min(f, c.n - 1); return c.row + (f | 0); }
  put(e) { if (this.n >= this.cap) return; const i = this.n++, M = this.mesh.instanceMatrix.array, o = i * 16, s = e.scale, c = Math.cos(e.yaw) * s, n = Math.sin(e.yaw) * s;
    M[o] = c; M[o + 1] = 0; M[o + 2] = -n; M[o + 3] = 0; M[o + 4] = 0; M[o + 5] = s; M[o + 6] = 0; M[o + 7] = 0; M[o + 8] = n; M[o + 9] = 0; M[o + 10] = c; M[o + 11] = 0; M[o + 12] = e.x; M[o + 13] = e.y || 0; M[o + 14] = e.z; M[o + 15] = 1;
    const a = this.aAnim.array, f = this.aFx.array, k = i * 4;
    a[k] = this.row(e.clip, e.ct, e.loop); a[k + 1] = e.pclip ? this.row(e.pclip, e.pt, e.ploop) : 0; a[k + 2] = e.pclip ? Math.max(0, 1 - e.ct0 / 0.16) : 0; a[k + 3] = e.flash; f[k] = e.diss; f[k + 1] = e.elite; f[k + 2] = e.eye; }
  end() { const m = this.mesh; m.count = this.n; m.visible = this.n > 0; m.instanceMatrix.needsUpdate = this.aAnim.needsUpdate = this.aFx.needsUpdate = true; }
}
