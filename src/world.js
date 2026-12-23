import * as THREE from 'three';
import { A } from './assets.js';
import { U, ARENA, MASK_SIZE, NOISE, WPOS, patchProp, seeded, lerp, clamp } from './shared.js';

const COL_NIGHT = { fog: new THREE.Color(0x0b1630), hemiS: new THREE.Color(0x3d62b0), hemiG: new THREE.Color(0x141a2c), sun: new THREE.Color(0x7ea6ff) };
const COL_DAWN = { fog: new THREE.Color(0xe39a72), hemiS: new THREE.Color(0xffc9a0), hemiG: new THREE.Color(0x6a4a50), sun: new THREE.Color(0xffb066) };

export class World {
  constructor(scene, q) {
    this.scene = scene; this.q = q; this.colliders = []; this.beacons = []; this.posts = []; this.glows = [];
    this.inst = {}; this.rng = seeded(20260);
    scene.fog = new THREE.FogExp2(COL_NIGHT.fog.clone(), 0.016);
    this.lights(); this.sky(); this.layout(); this.mask(); this.ground(); this.grass(); this.flush(); this.leaves(); this.grid();
    this.setDawn(0);
  }
  lights() {
    const s = this.scene, q = this.q;
    this.hemi = new THREE.HemisphereLight(0x3d62b0, 0x141a2c, 1); s.add(this.hemi);
    const d = this.sun = new THREE.DirectionalLight(0x7ea6ff, 1); d.castShadow = q.shadow > 0; d.shadow.mapSize.setScalar(q.shadow || 512);
    const c = d.shadow.camera; c.left = c.bottom = -24; c.right = c.top = 24; c.near = 1; c.far = 90; d.shadow.bias = -0.0006; d.shadow.normalBias = 0.04; d.shadow.radius = 3; s.add(d, d.target);
    const l = this.lamp = new THREE.SpotLight(0xffa24a, 400, 0, 1.12, 0.9, 1.35); l.castShadow = q.lampShadow > 0; l.shadow.mapSize.setScalar(q.lampShadow || 512); l.shadow.camera.near = 0.6; l.shadow.camera.far = 34; l.shadow.bias = -0.0015; l.shadow.normalBias = 0.05; l.shadow.radius = 4; s.add(l, l.target);
    this.near = new THREE.PointLight(0xff9a40, 20, 14, 1.6); s.add(this.near);
    this.pool = Array.from({ length: q.pool }, () => { const p = new THREE.PointLight(0xff8a30, 0, 20, 1.5); s.add(p); return p; });
  }
  sky() {
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uTime: U.uTime, uDawn: U.uDawn },
      vertexShader: 'varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
      fragmentShader: NOISE + `varying vec3 vD;uniform float uTime,uDawn;
      void main(){ vec3 d=normalize(vD); float h=max(d.y,0.);
        vec3 n=mix(vec3(.035,.085,.2),vec3(.006,.012,.045),pow(h,.45)); n+=vec3(.05,.10,.17)*exp(-h*7.);
        vec3 md=normalize(vec3(.40,.262,-.88)); float m=dot(d,md);
        float disc=smoothstep(.9979,.9985,m); float cr=fbm2(d.xy*46.); n+=vec3(.75,.88,1.1)*disc*(.25+cr*1.25)*.95; n+=vec3(.16,.27,.5)*(pow(max(m,0.),60.)*.9+pow(max(m,0.),8.)*.22);
        vec2 sp=vec2(atan(d.x,-d.z)*sqrt(max(1.-d.y*d.y,.05)),asin(d.y))*34.; vec2 id=floor(sp); float r=h21(id); vec2 f=fract(sp)-.5; float st=step(.965,r)*smoothstep(.09,.0,length(f+(vec2(h21(id+3.),h21(id+9.))-.5)*.5)); n+=st*vec3(.8,.9,1.2)*(.6+.4*sin(uTime*2.+r*90.))*smoothstep(.02,.25,h)*(1.-disc);
        vec2 cp=d.xz/(d.y+.18)*1.4+uTime*.012; float c=smoothstep(.36,.75,fbm2(cp)); vec3 nc=vec3(.05,.085,.17)+vec3(.35,.5,.8)*pow(max(m,0.),12.)*.6; n=mix(n,nc,c*.75*smoothstep(0.,.14,h)*(1.-disc*.6));
        n=mix(vec3(.007,.016,.05),n,smoothstep(.0,.13,d.y)); vec3 g=mix(vec3(1.3,.62,.30),vec3(.30,.40,.68),pow(h,.42)); vec3 sd=normalize(vec3(-.5,.16,-.85)); float s=max(dot(d,sd),0.); g+=vec3(1.7,.8,.28)*(pow(s,350.)*6.+pow(s,14.)*.6); g=mix(g,vec3(1.25,.62,.5)+vec3(.8,.4,.1)*pow(s,8.),c*.6*smoothstep(0.,.1,h));
        gl_FragColor=vec4(mix(n,g,uDawn),1.); }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), m); this.dome.frustumCulled = false; this.dome.renderOrder = -10; this.scene.add(this.dome);
  }
  put(name, x, z, ry = 0, s = 1, col = 0, y = 0, tilt = 0) {
    (this.inst[name] ??= []).push([x, y, z, ry, s, tilt]); if (col) this.colliders.push({ x, z, r: col });
  }
  layout() {
    const R = this.rng, r = (a, b) => a + R() * (b - a), put = this.put.bind(this), P = (a, d) => [Math.cos(a) * d, Math.sin(a) * d];
    // Центр: склеп и аллея
    put('crypt', 0, -13, 0, 1.25, 0); for (let i = -3; i <= 3; i += 1.5) for (let j = -17; j <= -9.5; j += 1.8) this.colliders.push({ x: i, z: j, r: 1.7 });
    for (const s of [-1, 1]) { put('pillar', s * 6.4, -7, 0, 1, .8); put('post_lantern', s * 5, 1.5, s > 0 ? Math.PI : 0, 1, .4); this.posts.push({ x: s * 5, z: 1.5 - 0, y: 2.7, s });
      put('pumpkin_orange_jackolantern', s * 3.9, -6.4, -s * .4, 1, .7); put('pumpkin_yellow_small', s * 5, -5.6, s, 1); put('tree_dead_large_decorated', s * 11, -10, s * 1.4, 1.25, .5);
      for (let k = 0; k < 3; k++) put(k == 1 ? 'fence_broken' : 'fence', s * (9 + k * 4), -5.4 + (k == 2 ? .0 : 0), 0, 1);
      for (let x = 7.5; x < 19; x += .9) if (x < 12 || x > 14) this.colliders.push({ x: s * x, z: -5.4, r: .5 }); }
    put('plaque_candles', 0, -5.6, 0, 1, 1); this.glows.push([0, 1.1, -5.6, .9]);
    put('arch', 0, 14, 0, 1.25); for (const s of [-1, 1]) this.colliders.push({ x: s * 2.15, z: 14, r: .6 });
    // Пять маяков
    this.paths = [];
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 2 + i * Math.PI * 2 / 5 + [0, .12, -.1, .1, -.12][i], d = [42, 40, 44, 41, 43][i], [x, z] = P(a, d);
      const b = { x, z, i, lit: false, p: 0, a }; this.beacons.push(b); this.colliders.push({ x, z, r: 1.15 });
      put('plaque', x, z, a, 1.5); put('shrine', x, z, a, 1.15, 0, .5);
      const mid = P(a + (i % 2 ? .17 : -.17), d * .5), st = P(a, 6); this.paths.push([st, mid, [x, z]]);
      for (let k = 0; k < 6; k++) { const [px, pz] = P(k / 6 * Math.PI * 2 + a, 4.6); put(['column', 'pillar_decorated'][0], x + px, z + pz, r(0, 6), .5 + (k % 3) * .08, .55); if (k % 2) put('candle_triple', x + px * .82, z + pz * .82, r(0, 6), 1); }
      const loc = (dx, dz) => { const c = Math.cos(a), s = Math.sin(a); return [x + dx * c - dz * s, z + dx * s + dz * c]; };
      if (i === 0) for (let k = 0; k < 16; k++) { const [px, pz] = loc(r(-9, 10), (k % 2 ? 1 : -1) * r(6, 13)), n = ['pumpkin_orange', 'pumpkin_yellow', 'pumpkin_orange_jackolantern', 'pumpkin_yellow_jackolantern', 'pumpkin_orange_small'][k % 5]; put(n, px, pz, r(0, 6), r(.9, 1.4), .6); }
      if (i === 1 || i === 3) for (let u = -2; u <= 2; u++) for (const v of [-1, 1]) { const [px, pz] = loc(u * 3.8 + r(-.4, .4), v * r(8, 9)); put(['grave_A', 'grave_B', 'gravestone', 'grave_A_destroyed', 'gravemarker_A'][(u + 2 + (v > 0 ? 2 : 0)) % 5], px, pz, -a + (v > 0 ? Math.PI : 0) + r(-.15, .15) + Math.PI, 1.1, .8); }
      if (i === 2) for (let k = 0; k < 9; k++) { const [px, pz] = P(k / 9 * 6.283 + .3, 10); if (Math.hypot(x + px, z + pz) < 36) continue; put(k % 3 ? 'pillar' : 'rubble_large', x + px, z + pz, k, k % 3 ? r(.8, 1.15) : .8, k % 3 ? .8 : 1.6); }
      if (i === 4) { for (const [dx, dz, n] of [[4, 8, 'coffin'], [-3, -8, 'coffin_decorated'], [6, -8, 'coffin']]) { const [px, pz] = loc(dx, dz); put(n, px, pz, r(0, 6), 1.1, 1.3); } for (let k = 0; k < 8; k++) { const [px, pz] = loc(r(-8, 9), (k % 2 ? 1 : -1) * r(6, 12)); put(['skull', 'ribcage', 'skull_candle', 'bone_A'][k % 4], px, pz, r(0, 6), 1, 0, k % 4 === 1 ? .35 : k % 4 === 3 ? .12 : 0); } }
    }
    // Камни дорожек
    this.pathPts = [];
    for (const [a, b, c] of this.paths) { const cv = new THREE.QuadraticBezierCurve(new THREE.Vector2(...a), new THREE.Vector2(...b), new THREE.Vector2(...c)); const L = cv.getLength(), n = L / 1.9 | 0;
      for (let k = 0; k <= n; k++) { const p = cv.getPointAt(k / n), t = cv.getTangentAt(k / n); this.pathPts.push([p.x, p.y]); if (k < n - 1) { if (R() < .86) put('path_' + 'ABC'[R() * 3 | 0], p.x + r(-.2, .2), p.y + r(-.2, .2), -Math.atan2(t.y, t.x) + (R() * 4 | 0) * Math.PI / 2 + r(-.1, .1), 1, 0, -.02); if (R() < .4) put('path_D', p.x - t.y * 1.7, p.y + t.x * 1.7, r(0, 6), .8, 0, -.03);
        if (k % 7 === 4) { const s = R() < .5 ? 1 : -1, px = p.x - t.y * 2.6 * s, pz = p.y + t.x * 2.6 * s; if (k % 2) { put('post_lantern', px, pz, r(0, 6), 1, .4); this.posts.push({ x: px, z: pz, y: 2.7 }); } else { put('lantern_standing', px, pz, r(0, 6), .9); this.glows.push([px, .45, pz, .8]); } } } } }
    for (let i = 0; i < 26; i++) { const a = i * 2.4, d = Math.sqrt(i) * 1.55, [x, z] = P(a, d); put('path_' + 'ABC'[i % 3], x, z + 1, i, 1, 0, -.02); this.pathPts.push([x, z + 1]); }
    // Лес
    const free = (x, z, m) => this.pathPts.every(p => (p[0] - x) ** 2 + (p[1] - z) ** 2 > m * m) && this.beacons.every(b => Math.hypot(b.x - x, b.z - z) > 11.5 + (m > 3 ? 1 : 0)) && !(Math.abs(x) < 21 && z > -21 && z < 8);
    const pts = []; const far = (x, z, m) => pts.every(p => (p[0] - x) ** 2 + (p[1] - z) ** 2 > m * m);
    for (let i = 0; i < 1500 && pts.length < 190; i++) { const [x, z] = P(r(0, 6.283), Math.sqrt(R()) * (ARENA + 1)); if (!free(x, z, 4.4) || !far(x, z, 4.6)) continue; pts.push([x, z]);
      const k = R(), hue = (Math.sin(x * .07) + Math.cos(z * .06)) > 0 ? 'orange' : 'yellow'; if (k < .3) put('tree_dead_' + ['large', 'medium', 'small'][R() * 3 | 0], x, z, r(0, 6), r(1.2, 1.7), .5); else put(`tree_pine_${hue}_` + ['large', 'medium', 'small'][R() * 3 | 0], x, z, r(0, 6), r(1.05, 1.5), .75); }
    for (let i = 0; i < 230; i++) { const a = i / 230 * 6.283 * 2 + r(-.02, .02), d = ARENA + 3 + (i % 2) * 5 + r(-1.2, 1.5), [x, z] = P(a, d); put(`tree_pine_${R() < .6 ? 'orange' : 'yellow'}_large`, x, z, r(0, 6), r(1.25, 1.9)); }
    for (let i = 0; i < 170; i++) { const [x, z] = P(r(0, 6.283), Math.sqrt(R()) * ARENA); if (!free(x, z, 2.6) || !far(x, z, 1.6)) continue; const k = R();
      if (k < .4) { const n = ['grave_A', 'grave_B', 'gravestone', 'gravemarker_A', 'gravemarker_B', 'grave_A_destroyed'][R() * 6 | 0]; put(n, x, z, r(-.5, .5), r(.9, 1.15), .65, 0, r(-.06, .06)); } else if (k < .6) put(['pumpkin_orange', 'pumpkin_yellow', 'pumpkin_orange_small'][R() * 3 | 0], x, z, r(0, 6), r(.8, 1.2)); else if (k < .75) put('bench', x, z, r(0, 6), 1, .7); else put(['skull', 'bone_A', 'bone_B', 'bone_C'][R() * 4 | 0], x, z, r(0, 6), .9, 0, R() < .5 ? 0 : .1); }
  }
  flush() {
    const mats = new Map(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), p = new THREE.Vector3(), S = new THREE.Vector3();
    for (const [n, list] of Object.entries(this.inst)) { const { geo, map } = A.props[n], tree = n.startsWith('tree_'), glow = /lantern_|post_lantern|decorated$/.test(n) && !/pillar|coffin/.test(n);
      const key = map.uuid + (tree ? 't' : '') + (glow ? 'g' : ''); if (!mats.has(key)) { map.anisotropy = 4; mats.set(key, patchProp(new THREE.MeshStandardMaterial({ map, roughness: .82, metalness: 0 }), { sway: tree && !glow ? .014 : 0, glow })); }
      const flat = /^path_/.test(n), m = new THREE.InstancedMesh(geo, mats.get(key), list.length); list.forEach(([x, y, z, ry, s, tilt], i) => m.setMatrixAt(i, M.compose(p.set(x, y, z), Q.setFromEuler(E.set(tilt, ry, tilt * .7)), S.setScalar(s))));
      m.castShadow = !flat; m.receiveShadow = true; m.computeBoundingSphere(); this.scene.add(m); }
  }
  mask() {
    const N = 1024, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), k = N / MASK_SIZE, X = v => (v + MASK_SIZE / 2) * k;
    g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.filter = 'blur(5px)'; g.strokeStyle = g.fillStyle = '#f00'; g.lineCap = 'round';
    for (const [a, b, d] of this.paths) { g.lineWidth = 3.3 * k; g.beginPath(); g.moveTo(X(a[0]), X(a[1])); g.quadraticCurveTo(X(b[0]), X(b[1]), X(d[0]), X(d[1])); g.stroke(); }
    g.beginPath(); g.arc(X(0), X(1), 7.6 * k, 0, 7); g.fill(); for (const b of this.beacons) { g.beginPath(); g.arc(X(b.x), X(b.z), 5 * k, 0, 7); g.fill(); } g.fillRect(X(-5), X(-19), 10 * k, 14 * k);
    const t = this.maskTex = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; U.uMask.value = t;
  }
  ground() {
    const m = new THREE.MeshStandardMaterial({ map: A.groundC, normalMap: A.groundN, normalScale: new THREE.Vector2(.9, .9), roughness: .95 });
    m.onBeforeCompile = s => { s.uniforms.uMask = U.uMask; s.uniforms.uDawn = U.uDawn;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\n' + WPOS);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;uniform sampler2D uMask;' + NOISE)
        .replace('#include <map_fragment>', `vec2 w=vWP.xz; vec3 tx=texture2D(map,vMapUv).rgb; float lm=dot(tx,vec3(.3,.6,.1)); float n1=fbm2(w*.11),n2=fbm2(w*.55+9.);
          float pt=texture2D(uMask,w/${MASK_SIZE}.+.5).r; pt=smoothstep(.25,.75,pt+(n2-.45)*.7);
          vec3 gr=mix(vec3(.055,.105,.062),vec3(.12,.15,.055),smoothstep(.3,.65,n1)); gr=mix(gr,vec3(.24,.12,.045),smoothstep(.5,.72,n2)*.75);
          vec3 di=mix(vec3(.17,.125,.10),vec3(.27,.205,.16),n2); vec3 c=mix(gr,di,pt)*(.45+lm*2.6); diffuseColor.rgb=c;`); };
    const g = new THREE.PlaneGeometry(260, 260); g.rotateX(-Math.PI / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 58, uv.getY(i) * 58);
    const p = new THREE.Mesh(g, m); p.receiveShadow = true; this.scene.add(p);
  }
  grass() {
    const N = this.q.grass; if (!N) return; const S = this.q.grassArea, blades = 5, pos = [], nor = [], idx = [], tip = []; const R = this.rng;
    for (let b = 0; b < blades; b++) { const a = b / blades * 6.283 + R(), r = .06 + R() * .16, bx = Math.cos(a) * r, bz = Math.sin(a) * r, w = .035 + R() * .03, h = .42 + R() * .42, dx = Math.cos(a) * (.12 + R() * .16), dz = Math.sin(a) * (.12 + R() * .16), tx = -Math.sin(a), tz = Math.cos(a), o = pos.length / 3;
      for (const [t, ww] of [[0, 1], [.55, .8], [1, 0]]) for (const s of ww ? [-1, 1] : [0]) { pos.push(bx + dx * t * t + tx * w * ww * s, h * t, bz + dz * t * t + tz * w * ww * s); nor.push(Math.cos(a) * .35, 1, Math.sin(a) * .35); tip.push(t); }
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(tip, 1)); g.setIndex(idx);
    const off = new Float32Array(N * 4); for (let i = 0; i < N; i++) { off[i * 4] = R() * S; off[i * 4 + 1] = R() * S; off[i * 4 + 2] = R() * 6.283; off[i * 4 + 3] = R(); } g.setAttribute('aO', new THREE.InstancedBufferAttribute(off, 4)); g.instanceCount = N;
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }); this.grassMat = m;
    m.onBeforeCompile = s => { Object.assign(s.uniforms, { uMask: U.uMask, uTime: U.uTime, uHero: U.uHero, uCenter: U.uCenter, uDawn: U.uDawn });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float aT;attribute vec4 aO;uniform sampler2D uMask;uniform float uTime;uniform vec3 uHero;uniform vec2 uCenter;varying float vT;varying vec3 vC;` + NOISE)
        .replace('#include <begin_vertex>', `vec2 gp=uCenter+mod(aO.xy-uCenter+${(S / 2).toFixed(1)},${S.toFixed(1)})-${(S / 2).toFixed(1)};
          float pm=texture2D(uMask,gp/${MASK_SIZE}.+.5).r; float n1=fbm2(gp*.11),n2=fbm2(gp*.55+9.); float dens=1.-smoothstep(.18,.55,pm+(n2-.45)*.6); dens*=smoothstep(.12,.42,n2+aO.w*.35);
          float ed=max(abs(gp.x-uCenter.x),abs(gp.y-uCenter.y))/${(S / 2).toFixed(1)}; dens*=1.-smoothstep(.82,1.,ed);
          float sc=(.55+aO.w*.75)*dens; float ca=cos(aO.z),sa=sin(aO.z); vec3 q=position*vec3(1.15,1.,1.15)*sc; q.xz=mat2(ca,-sa,sa,ca)*q.xz;
          float wv=vn2(gp*.22+uTime*vec2(.9,.55)); q.xz+=vec2(.8,.45)*(wv-.35)*aT*aT*.5*sc; vec2 dh=gp-uHero.xz; float dl=length(dh)+.001; float ps=(1.-smoothstep(.3,1.5,dl))*aT; q.xz+=dh/dl*ps*.5; q.y*=1.-ps*.55;
          vec3 transformed=vec3(gp.x+q.x,q.y-.02,gp.y+q.z); vT=aT; vC=mix(vec3(.045,.12,.075),vec3(.13,.17,.05),smoothstep(.3,.65,n1)); vC=mix(vC,vec3(.36,.17,.045),smoothstep(.48,.7,n2)*.8*step(.3,aO.w)); vC*=.7+wv*.7;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vT;varying vec3 vC;').replace('#include <color_fragment>', 'diffuseColor.rgb=vC*mix(.35,1.75,vT);')
        .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;'); };
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; this.scene.add(mesh); this.grassGeo = g;
  }
  leaves() {
    const N = this.q.leaves, S = 40, H = 11; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.045, 0, 0, 0, .02, -.085, .045, 0, 0, 0, .02, .085], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const o = new Float32Array(N * 4); for (let i = 0; i < o.length; i++) o[i] = Math.random(); g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 4)); g.instanceCount = N;
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, color: 0xffffff });
    m.onBeforeCompile = s => { s.uniforms.uTime = U.uTime; s.uniforms.uCenter = U.uCenter;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aO;uniform float uTime;uniform vec2 uCenter;varying vec3 vC;')
        .replace('#include <begin_vertex>', `float sp=.5+aO.w*.6; float y=${H}.-mod(aO.y*${H}.+uTime*sp,${H + 3}.); float gr=step(y,.03); y=max(y,.03); vec2 b=aO.xz*${S}.+vec2(1.1,.6)*(uTime-gr*0.)*.8; float a=uTime*(1.+aO.w*2.)*(1.-gr)+aO.x*30.;
        vec2 gp=uCenter+mod(b-uCenter+${S / 2}.,${S}.)-${S / 2}.; vec3 q=position*(1.+aO.w*.8)*smoothstep(4.,7.,distance(cameraPosition,vec3(gp.x,y,gp.y))); float c=cos(a),s_=sin(a); q.yz=mat2(c,-s_,s_,c)*q.yz; q.xz=mat2(c,s_,-s_,c)*q.xz; vec3 transformed=vec3(gp.x+q.x+sin(a*.7)*.35,y+q.y,gp.y+q.z)*1.; if(gr>.5) transformed.y=-1.; vC=mix(vec3(.42,.1,.03),vec3(.5,.26,.05),aO.x);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC;').replace('#include <color_fragment>', 'diffuseColor.rgb=vC;'); };
    m.customProgramCacheKey = () => 'leaf'; const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; this.scene.add(mesh);
  }
  grid() { this.cg = new Map(); for (const c of this.colliders) { const x0 = Math.floor((c.x - c.r - 1) / 4), x1 = Math.floor((c.x + c.r + 1) / 4), z0 = Math.floor((c.z - c.r - 1) / 4), z1 = Math.floor((c.z + c.r + 1) / 4); for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x * 1000 + z; (this.cg.get(k) ?? this.cg.set(k, []).get(k)).push(c); } } }
  collide(o, r) { const l = this.cg.get(Math.floor(o.x / 4) * 1000 + Math.floor(o.z / 4)); if (l) for (const c of l) { const dx = o.x - c.x, dz = o.z - c.z, m = c.r + r, d2 = dx * dx + dz * dz; if (d2 < m * m && d2 > 1e-6) { const d = Math.sqrt(d2), k = (m - d) / d; o.x += dx * k; o.z += dz * k; } }
    const d = Math.hypot(o.x, o.z), M = ARENA - .5; if (d > M) { o.x *= M / d; o.z *= M / d; } }
  setDawn(k) {
    this.dawn = k; U.uDawn.value = k; const n = COL_NIGHT, d = COL_DAWN; this.scene.fog.color.lerpColors(n.fog, d.fog, k); this.scene.fog.density = lerp(.0155, .012, k);
    this.hemi.color.lerpColors(n.hemiS, d.hemiS, k); this.hemi.groundColor.lerpColors(n.hemiG, d.hemiG, k); this.hemi.intensity = lerp(1.15, 1.7, k); this.sun.color.lerpColors(n.sun, d.sun, k); this.sun.intensity = lerp(1.15, 4.6, k);
  }
  follow(x, z, cam) {
    const k = this.dawn, d = this.sun, t = 48 / (d.shadow.mapSize.x || 1024); const sx = Math.round(x / t) * t, sz = Math.round(z / t) * t;
    if (this.q.t !== 'high') { d.shadow.autoUpdate = false; if (this.sk = !this.sk) d.shadow.needsUpdate = true; } d.target.position.set(sx, 0, sz); d.position.set(sx + lerp(17, -30, k), lerp(34, 15, k), sz + lerp(-20, -26, k)); U.uCenter.value.set(x, z); this.dome.position.copy(cam.position);
  }
  setLamp(p, power, radius, flick) { // p — позиция фонаря
    const l = this.lamp, h = 6.6, ang = Math.min(1.25, Math.atan(radius * 1.35 / h)); l.position.set(p.x, h, p.z); l.target.position.set(p.x, 0, p.z); l.angle = ang; l.intensity = power * flick; this.near.position.copy(p); this.near.position.y += .25; this.near.intensity = power * .085 * flick; this.near.distance = radius * 1.4;
  }
  poolLights(reqs, x, z) { // ближайшие источники получают настоящие точечные источники
    reqs.sort((a, b) => ((a.x - x) ** 2 + (a.z - z) ** 2) / a.w - ((b.x - x) ** 2 + (b.z - z) ** 2) / b.w);
    this.pool.forEach((p, i) => { const r = reqs[i]; if (r) { p.position.set(r.x, r.y, r.z); p.intensity = r.i * clamp((40 - Math.hypot(r.x - x, r.z - z)) / 8); p.color.setHex(r.c ?? 0xff8a30); p.distance = r.d ?? 18; } else p.intensity = 0; });
  }
}
