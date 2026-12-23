import * as THREE from 'three';
import { U, NOISE, rnd, clamp } from './shared.js';
const SHAPE = { glow: 0, spark: 1, smoke: 2, flame: 3, ring: 4 };
export class FX {
  constructor(scene, q) {
    this.scene = scene; const N = this.N = q.particles; this.P = []; this.free = [];
    const g = new THREE.InstancedBufferGeometry(), b = new THREE.PlaneGeometry(1, 1); g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('uv', b.attributes.uv);
    const at = (n, s) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * s), s).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    this.a0 = at('i0', 4); this.a1 = at('i1', 4); this.a2 = at('i2', 4); this.geo = g;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      vertexShader: `attribute vec4 i0,i1,i2;varying vec2 vU;varying vec4 vC;varying vec3 vK;varying float vY;
        void main(){vU=uv*2.-1.;vC=i1;vK=i2.xyz;float c=cos(i2.w),s=sin(i2.w);vec2 p=mat2(c,s,-s,c)*(position.xy*vec2(1.,1.)*i0.w);vec4 mv=viewMatrix*vec4(i0.xyz,1.);
        vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);vY=(i0.xyz+r*p.x+u*p.y).y;mv.xy+=p;gl_Position=projectionMatrix*mv;}`,
      fragmentShader: `varying vec2 vU;varying vec4 vC;varying vec3 vK;varying float vY;${NOISE}
        void main(){float d=length(vU),a=0.;float s=vK.x;
        if(s<.5){a=max(0.,1.-d);a=a*a*(.55+.45*a)+smoothstep(.28,.0,d)*.6;}
        else if(s<1.5){a=smoothstep(1.,.0,abs(vU.x)*5.+abs(vU.y));}
        else if(s<2.5){float n=fbm2(vU*1.6+vK.y*17.);a=smoothstep(1.,.1,d)*smoothstep(.12,.62,n)*smoothstep(-.1,1.5,vY);}
        else if(s<3.5){vec2 q=vU;q.x*=1.25+q.y*.55;float n=vn2(vec2(q.x*2.5+vK.y*31.,q.y*2.-vK.y*50.));a=smoothstep(.95,.15,length(q)+n*.42-.1);a*=a;}
        else{a=smoothstep(.16,.0,abs(d-.8));}
        if(a<.003)discard;a*=vC.a;gl_FragColor=vec4(vC.rgb*a,a*vK.z);}` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; scene.add(this.mesh);
    this.slashes = Array.from({ length: 6 }, () => this.mkSlash()); this.decals = Array.from({ length: 14 }, () => this.mkDecal()); this.beams = Array.from({ length: 13 }, () => this.mkBeam());
    this.lights = []; this.nums = [];
  }
  // shape,x,y,z,size,color[3],life,opts
  add(shape, x, y, z, size, c, life, o = {}) {
    if (this.P.length >= this.N) { if (o.low) return; this.P.splice(0, 1); }
    this.P.push({ s: SHAPE[shape], x, y, z, s0: size, s1: o.end ?? size * .2, r: c[0], g: c[1], b: c[2], a: o.a ?? 1, t: 0, l: life, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, gr: o.g || 0, dr: o.drag || 0, rot: o.rot ?? (shape === 'flame' ? rnd(-.4, .4) : rnd(6.28)), rv: o.rv || 0, k: o.solid || 0, seed: Math.random(), inn: o.fadeIn || 0, floor: o.floor });
  }
  burst(x, y, z, n, c, { sp = 6, size = .22, life = .5, up = 3, shape = 'spark', g = -12, end } = {}) { for (let i = 0; i < n; i++) { const a = rnd(6.28), s = sp * rnd(.35, 1); this.add(shape, x, y, z, size * rnd(.6, 1.3), c, life * rnd(.6, 1.2), { vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: rnd(.2, 1) * up, g, drag: 2.5, low: true, end }); } }
  flame(x, y, z, s, dt, rate = 26, c = [2.2, .62, .1]) { if (Math.random() < rate * dt) this.add('flame', x + rnd(-.13, .13) * s, y, z + rnd(-.13, .13) * s, rnd(.55, .95) * s, c, rnd(.35, .65), { vy: rnd(1.1, 2) * s, end: .1 * s, a: .8, low: true, fadeIn: .1 }); if (Math.random() < rate * dt * .12) this.add('spark', x, y, z, .12, [5, 2, .4], rnd(.7, 1.4), { vx: rnd(-.7, .7), vz: rnd(-.7, .7), vy: rnd(1.5, 3.2), end: .02, low: true }); }
  light(x, y, z, i, c, life = .25, d = 14) { this.lights.push({ x, y, z, i0: i, i, c, l: life, t: 0, d, w: 3 }); }
  mkSlash() {
    const g = new THREE.RingGeometry(.42, 1, 48, 1, 0, Math.PI * 2); g.rotateX(-Math.PI / 2); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { p: { value: 0 }, c: { value: new THREE.Color() }, arc: { value: 2 } },
      vertexShader: 'varying vec2 vP;void main(){vP=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 vP;uniform float p,arc;uniform vec3 c;${NOISE} void main(){float r=length(vP),a=atan(vP.x,vP.y);float h=mix(-arc,arc,smoothstep(0.,.62,p));float d=(h-a);float tail=mix(1.9,.9,p)*max(arc*.6,.8);float k=smoothstep(0.,.06,d)*smoothstep(tail,0.,d)*step(-arc,a);k*=smoothstep(.55,.96,r)*smoothstep(1.,.96,r);k*=1.-smoothstep(.55,1.,p);float n=vn2(vec2(a*5.,r*16.));k*=.55+.75*n;gl_FragColor=vec4(c*k*(1.+3.*smoothstep(.8,.97,r)),1.);}` });
    const o = new THREE.Mesh(g, m); o.visible = false; o.renderOrder = 15; this.scene.add(o); return { o, m, t: 0, l: 0 };
  }
  slash(x, y, z, yaw, R, arc, c = [2.4, 1.1, .35], life = .32, flip = 1) { const s = this.slashes.reduce((a, b) => (a.l - a.t < b.l - b.t ? a : b)); s.t = 0; s.l = life; s.o.visible = true; s.o.position.set(x, y, z); s.o.rotation.set(0, yaw, flip * .12); s.o.scale.set(R * flip, 1, R); s.m.uniforms.c.value.setRGB(...c); s.m.uniforms.arc.value = arc; }
  mkDecal() {
    const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { p: { value: 0 }, c: { value: new THREE.Color() }, k: { value: 0 }, uTime: U.uTime },
      vertexShader: 'varying vec2 vU;void main(){vU=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 vU;uniform float p,k,uTime;uniform vec3 c;${NOISE} void main(){float d=length(vU);float a=0.;
        if(k<.5){a=smoothstep(.03,.0,abs(d-.96))+step(d,.96)*(.12+.28*smoothstep(p-.12,p,d)*step(d,p))+smoothstep(.03,0.,abs(d-p*.96))*.6;a*=smoothstep(0.,.08,p);}
        else if(k<1.5){float w=smoothstep(p-.32,p,d)*smoothstep(p+.02,p-.02,d);float n=fbm2(vU*7.);a=w*(.5+n*1.4)*(1.-p*p);a*=1.6;}
        else if(k<2.5){float an=atan(vU.y,vU.x);a=smoothstep(.05,0.,abs(d-.93))*step(fract(an/6.2832+.5),p)*1.6+smoothstep(.025,0.,abs(d-.93))*.35+smoothstep(.02,0.,abs(d-.8))*.12;}
        else{float n=fbm2(vU*3.+uTime*.25);a=smoothstep(1.,.2,d)*smoothstep(.25,.6,n)*(1.-p);}
        gl_FragColor=vec4(c*a,1.);}` });
    const o = new THREE.Mesh(g, m); o.visible = false; o.renderOrder = 5; this.scene.add(o); return { o, m, t: 0, l: 0 };
  }
  decal(kind, x, z, R, c, life, hold) { const d = this.decals.find(d => !d.o.visible) || this.decals[0]; d.t = 0; d.l = life; d.hold = hold; d.o.visible = true; d.o.position.set(x, .06 + kind * .012, z); d.o.scale.set(R, 1, R); d.m.uniforms.c.value.setRGB(...c); d.m.uniforms.k.value = kind; d.m.uniforms.p.value = 0; return d; }
  mkBeam() {
    const g = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true); g.translate(0, .5, 0); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { a: { value: 1 }, c: { value: new THREE.Color() }, uTime: U.uTime },
      vertexShader: 'varying vec2 vU;varying float vF;void main(){vU=uv;vec4 mv=modelViewMatrix*vec4(position,1.);vec3 n=normalize(normalMatrix*normal);vF=abs(dot(n,normalize(-mv.xyz)));gl_Position=projectionMatrix*mv;}',
      fragmentShader: `varying vec2 vU;varying float vF;uniform float a,uTime;uniform vec3 c;${NOISE} void main(){float n=vn2(vec2(vU.x*18.,vU.y*5.-uTime*1.6));float k=pow(vF,2.2)*pow(1.-vU.y,1.6)*(.55+n*.7);gl_FragColor=vec4(c*k*a,1.);}` });
    const o = new THREE.Mesh(g, m); o.visible = false; o.frustumCulled = false; o.renderOrder = 12; this.scene.add(o); return { o, m, t: 0, l: 0 };
  }
  beam(x, z, r, h, c, life, hold = false) { const b = this.beams.find(b => !b.o.visible); if (!b) return; b.t = 0; b.l = life; b.hold = hold; b.r = r; b.h = h; b.o.visible = true; b.o.position.set(x, 0, z); b.o.scale.set(r, h, r); b.m.uniforms.c.value.setRGB(...c); b.m.uniforms.a.value = 1; return b; }
  num(x, y, z, v, crit, col) { if (this.nums.length > 60) this.nums.shift(); this.nums.push({ x: x + rnd(-.4, .4), y, z, v, crit, t: 0, col }); }
  update(dt) {
    const P = this.P; let n = 0; const a = this.a0.array, b = this.a1.array, c = this.a2.array;
    for (let i = 0; i < P.length; i++) { const p = P[i]; p.t += dt; if (p.t >= p.l) continue; P[n] = p; const k = p.t / p.l, dr = Math.max(0, 1 - p.dr * dt); p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr + p.gr * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < .05 && p.gr < 0) { p.y = .05; p.vy *= -.35; } p.rot += p.rv * dt;
      const o = n * 4; a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = p.s0 + (p.s1 - p.s0) * k; b[o] = p.r; b[o + 1] = p.g; b[o + 2] = p.b; b[o + 3] = p.a * (p.inn ? clamp(p.t / p.l / p.inn) : 1) * (1 - k * k); c[o] = p.s; c[o + 1] = p.seed; c[o + 2] = p.k; c[o + 3] = p.rot; n++; }
    P.length = n; this.geo.instanceCount = n; this.mesh.visible = n > 0; for (const x of [this.a0, this.a1, this.a2]) { x.clearUpdateRanges(); x.addUpdateRange(0, n * 4); x.needsUpdate = true; }
    for (const s of this.slashes) if (s.o.visible) { s.t += dt; s.m.uniforms.p.value = s.t / s.l; if (s.t > s.l) s.o.visible = false; }
    for (const d of this.decals) if (d.o.visible && !d.hold) { d.t += dt; d.m.uniforms.p.value = Math.min(1, d.t / d.l); if (d.t > d.l) d.o.visible = false; }
    for (const d of this.beams) if (d.o.visible && !d.hold) { d.t += dt; const k = d.t / d.l; d.m.uniforms.a.value = Math.min(1, k * 8) * (1 - k); d.o.scale.set(d.r * (1 - k * .75), d.h, d.r * (1 - k * .75)); if (k > 1) d.o.visible = false; }
    this.lights = this.lights.filter(l => (l.t += dt) < l.l); for (const l of this.lights) l.i = l.i0 * (1 - l.t / l.l);
    this.nums = this.nums.filter(q => (q.t += dt) < .75);
  }
  reset() { this.P.length = 0; this.nums.length = 0; this.lights.length = 0; for (const l of [this.slashes, this.decals, this.beams]) for (const x of l) { x.o.visible = false; x.hold = false; } }
}
