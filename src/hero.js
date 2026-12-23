import * as THREE from 'three';
import { A } from './assets.js';
import { damp, angDamp, clamp, patchProp, NOISE } from './shared.js';
export const HEROES = {
  knight: { atk: ['1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal'], kind: 'arc', dmg: 17, cd: .72, range: 4.3, arc: 1.25, hit: .3, speed: 6.3, light: 110, cost: 0 },
  mage: { atk: ['Spellcast_Shoot'], kind: 'bolt', dmg: 17, cd: .62, range: 13, hit: .38, speed: 6.1, light: 95, cost: 0 },
  rogue: { atk: ['1H_Ranged_Shoot'], kind: 'arrow', dmg: 10, cd: .4, range: 13, hit: .2, speed: 7.1, light: 90, cost: 150 },
  barbarian: { atk: ['2H_Melee_Attack_Spin'], kind: 'spin', dmg: 27, cd: 1.05, range: 3.9, arc: Math.PI, hit: .4, speed: 6.0, light: 125, cost: 300 },
};
const san = s => THREE.PropertyBinding.sanitizeNodeName(s);
const LEFT = ['upperarm.l', 'lowerarm.l', 'wrist.l', 'hand.l', 'handslot.l'].map(san), UP = ['spine', 'chest', 'head', 'upperarm.r', 'lowerarm.r', 'wrist.r', 'hand.r', 'handslot.r'].map(san);
const part = (clip, f, n) => new THREE.AnimationClip(clip.name + n, clip.duration, clip.tracks.filter(t => f(t.name.split('.')[0])));
export class Hero {
  constructor(scene, id) {
    this.id = id; this.def = HEROES[id]; const g = this.g = A.heroes[id].scene; g.visible = true; this.mats = [];
    g.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; if (!o.material.userData.p) { const m = o.material; m.userData.p = m.userData.u = { uHit: { value: 0 } }; m.roughness = .62; m.map.anisotropy = 8;
      m.onBeforeCompile = s => { s.uniforms.uHit = m.userData.u.uHit; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uHit;').replace('#include <opaque_fragment>', `{float mx=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));outgoingLight*=1./(1.+.42*mx);}float rm=pow(1.-saturate(dot(normal,normalize(vViewPosition))),2.6)*(.6+.4*normal.y);outgoingLight+=vec3(1.05,.62,.3)*rm*.55+diffuseColor.rgb*.05;outgoingLight=mix(outgoingLight,vec3(3.,.25,.12),uHit*(.25+rm));\n#include <opaque_fragment>`); }; }
      this.mats.push(o.material); } });
    scene.add(g); this.mixer = new THREE.AnimationMixer(g); this.act = {}; const C = Object.fromEntries(A.heroAnims.map(c => [c.name, c])), mk = (n, c, w = 0) => { const a = this.act[n] = this.mixer.clipAction(c); a.enabled = true; a.setEffectiveWeight(w); a.play(); return a; };
    const isL = n => LEFT.includes(n), isU = n => UP.includes(n), isD = n => !isL(n) && !isU(n);
    for (const n of ['Idle', 'Running_A']) { mk('d' + n, part(C[n], isD, '_d')); mk('u' + n, part(C[n], isU, '_u')); }
    mk('left', part(C.Blocking, isL, '_l'), 1); this.act.left.timeScale = .3;
    this.atk = this.def.atk.map((n, i) => { const spin = this.def.kind === 'spin'; const a = mk('a' + i, spin ? part(C[n], x => !isL(x), '_s') : part(C[n], isU, '_a')); a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; return a; });
    for (const n of ['Dodge_Forward', 'Death_A', 'Cheer', 'Interact']) { const a = mk('f' + n, n === 'Death_A' || n === 'Cheer' ? C[n] : part(C[n], x => !isL(x), '_f')); if (n !== 'Cheer') { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; } }
    this.w = { run: 0, atk: 0, full: 0 }; this.fullName = null; this.ai = 0; this.yaw = 0; this.hitT = 0;
    // Фонарь висит на руке и раскачивается
    const L = A.props.lantern_hanging; this.lan = new THREE.Mesh(L.geo, patchProp(new THREE.MeshStandardMaterial({ map: L.map, roughness: .5 }), { fade: false, glow: true, rim: .3 })); this.lan.scale.setScalar(.82); scene.add(this.lan);
    this.hand = g.getObjectByName(san('handslot.l')); this.weapon = g.getObjectByName(san('handslot.r')); this.sw = { x: 0, z: 0, vx: 0, vz: 0 }; this.hp = new THREE.Vector3(); this.pp = new THREE.Vector3(); this.lp = new THREE.Vector3(0, 1, 0);
  }
  attack(dur) { this.ai = (this.ai + 1) % this.atk.length; this.cur = this.atk[this.ai]; this.atk.forEach(a => a.setEffectiveWeight(0)); const a = this.cur; a.reset(); a.play(); a.timeScale = a.getClip().duration / dur; this.atkT = dur; }
  full(name, dur) { if (this.fullName) this.act['f' + this.fullName].setEffectiveWeight(0); this.fullName = name; if (!name) return; const a = this.act['f' + name]; a.reset(); a.play(); a.timeScale = dur ? a.getClip().duration / dur : 1; this.fullT = dur || 1e9; }
  update(dt, x, z, speed, yaw) {
    this.yaw = angDamp(this.yaw, yaw, 16, dt); this.g.position.set(x, 0, z); this.g.rotation.y = this.yaw; const w = this.w, A_ = this.act;
    if (this.fullName && (this.fullT -= dt) <= 0) this.full(null); this.atkT = (this.atkT || 0) - dt;
    w.run = damp(w.run, clamp(speed / 4), 14, dt); w.atk = damp(w.atk, this.atkT > .06 ? 1 : 0, this.atkT > .06 ? 30 : 10, dt); w.full = damp(w.full, this.fullName ? 1 : 0, 22, dt); const nf = 1 - w.full;
    const spin = this.def.kind === 'spin', dk = spin ? 1 - w.atk : 1; const e = 1e-4; A_.dRunning_A.setEffectiveWeight(w.run * nf * dk + e); A_.dIdle.setEffectiveWeight((1 - w.run) * nf * dk + e); A_.uRunning_A.setEffectiveWeight(w.run * nf * (1 - w.atk) + e); A_.uIdle.setEffectiveWeight((1 - w.run) * nf * (1 - w.atk) + e);
    A_.dRunning_A.timeScale = A_.uRunning_A.timeScale = clamp(speed / 5.6, .7, 1.5); if (this.cur) this.cur.setEffectiveWeight(w.atk * nf); if (this.fullName) A_['f' + this.fullName].setEffectiveWeight(w.full); A_.left.setEffectiveWeight(this.fullName === 'Death_A' || this.fullName === 'Cheer' ? nf : 1);
    this.mixer.update(dt); this.g.updateMatrixWorld(true); this.hand.getWorldPosition(this.hp); const d = Math.max(dt, .001), s = this.sw, vx = (this.hp.x - this.pp.x) / d, vz = (this.hp.z - this.pp.z) / d; this.pp.copy(this.hp);
    if (Math.abs(vx) < 40 && Math.abs(vz) < 40) { s.vx += (-s.x * 60 - s.vx * 5 - vx * 3.2) * dt; s.vz += (-s.z * 60 - s.vz * 5 - vz * 3.2) * dt; } s.x = clamp(s.x + s.vx * dt, -.9, .9); s.z = clamp(s.z + s.vz * dt, -.9, .9);
    this.lan.position.copy(this.hp); this.lan.rotation.set(-s.z, this.yaw, s.x, 'XZY'); this.lp.set(0, -.75, 0).applyEuler(this.lan.rotation).add(this.hp);
    if (this.hp.y < .9) this.lan.position.y = Math.max(this.lan.position.y, 1.05); this.hitT = Math.max(0, this.hitT - dt * 5); for (const m of this.mats) m.userData.u.uHit.value = this.hitT;
  }
  dispose(scene) { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.g); scene.remove(this.g, this.lan); }
}
