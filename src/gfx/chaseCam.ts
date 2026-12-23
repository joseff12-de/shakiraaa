import * as THREE from 'three';
import type { CarState, PropManifest, Race, TrackDef, TrackPath } from '../types';

interface Blocker { poly: [number, number][]; top: number; cx: number; cz: number; r: number }
export type CamMode = 'showcase' | 'title' | 'intro' | 'chase' | 'finish';

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Low, wide, spring-damped toy-scale chase camera plus the menu, intro and finish shots. */
export class ChaseCam {
  mode: CamMode = 'title';
  readonly focus = new THREE.Vector3();
  focusStrength = 1;
  lookBack = false;
  shakeEnabled = true;
  /** Horizontal framing offset for menus, in fractions of the screen width (+ = subject moves right). */
  frameX = 0;
  frameY = 0;

  private blockers: Blocker[] = [];
  private yaw = 0; private dist = 1.45; private height = 0.52; private fov = 56;
  private t = 0; private shake = 0; private frameXs = 0; private frameYs = 0;
  private anchor = new THREE.Vector3(); private anchorYaw = 0;
  private pos = new THREE.Vector3(); private look = new THREE.Vector3();
  private snap = true;

  constructor(private camera: THREE.PerspectiveCamera) {}

  setTrack(def: TrackDef, manifest: PropManifest) {
    this.blockers = [];
    for (const p of def.props) {
      const info = manifest[p.asset];
      if (!info) continue;
      const s = p.scale ?? 1;
      const e = new THREE.Euler(...((p.rot ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180) as [number, number, number]));
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ((p.rotY ?? 0) * Math.PI) / 180).multiply(new THREE.Quaternion().setFromEuler(e));
      const [w, h, d] = info.size;
      const pts: [number, number][] = []; let top = -Infinity, bottom = Infinity;
      for (const x of [-w / 2, w / 2]) for (const y of [0, h]) for (const z of [-d / 2, d / 2]) {
        const v = new THREE.Vector3(x, y, z).multiplyScalar(s).applyQuaternion(q);
        top = Math.max(top, v.y + p.pos[1]); bottom = Math.min(bottom, v.y + p.pos[1]);
        pts.push([v.x + p.pos[0], v.z + p.pos[2]]);
      }
      if (top < 0.35 || bottom > 1.2) continue;
      const tilted = p.rot && (p.rot[0] || p.rot[2]);
      const c = Math.cos(((p.rotY ?? 0) * Math.PI) / 180), n = Math.sin(((p.rotY ?? 0) * Math.PI) / 180);
      const poly = tilted ? hull(pts) : info.hull.map(([x, z]) => [x * s * c + z * s * n + p.pos[0], -x * s * n + z * s * c + p.pos[2]] as [number, number]);
      const cx = poly.reduce((a, b) => a + b[0], 0) / poly.length, cz = poly.reduce((a, b) => a + b[1], 0) / poly.length;
      this.blockers.push({ poly, top, cx, cz, r: Math.max(...poly.map(([x, z]) => Math.hypot(x - cx, z - cz))) });
    }
  }

  setAnchor(x: number, y: number, z: number, yaw: number) { this.anchor.set(x, y, z); this.anchorYaw = yaw; }
  setMode(m: CamMode) { if (m !== this.mode) { this.t = 0; this.snap = m === 'title' || m === 'intro' || this.mode === 'finish'; } this.mode = m; }
  cut() { this.snap = true; }
  kick(amount: number) { this.shake = Math.min(1, this.shake + amount); }

  private inside(x: number, z: number, y: number, pad: number) {
    for (const b of this.blockers) {
      if (y > b.top + 0.05) continue;
      const dx = x - b.cx, dz = z - b.cz;
      if (dx * dx + dz * dz > (b.r + pad) ** 2) continue;
      if (polyDist(b.poly, x, z) < pad) return true;
    }
    return false;
  }

  update(dt: number, race: Race | null, path: TrackPath | null) {
    this.t += dt;
    this.frameXs = this.snap ? this.frameX : damp(this.frameXs, this.frameX, 5, dt);
    this.frameYs = this.snap ? this.frameY : damp(this.frameYs, this.frameY, 5, dt);
    const car = race?.cars[0];
    if (this.mode === 'chase' && car) this.chase(dt, car, race!);
    else if (this.mode === 'intro' && car) this.intro(dt, car, race!);
    else if (this.mode === 'finish' && car) this.orbit(dt, car.x, car.y, car.z, car.yaw, 1.9, 0.55, 0.28, 46);
    else if (this.mode === 'showcase') this.orbit(dt, this.anchor.x, this.anchor.y, this.anchor.z, this.anchorYaw, 1.5, 0.42, 0.22, 34);
    else this.title(dt, path);
    this.applyFrame(dt);
    this.snap = false;
  }

  private chase(dt: number, c: CarState, race: Race) {
    const sp = Math.max(0, c.speed);
    const vel = Math.hypot(c.vx, c.vz) > 0.6 ? Math.atan2(c.vx, c.vz) : c.yaw;
    let want = c.yaw + wrap(vel - c.yaw) * (c.drifting ? 0.62 : 0.3);
    if (this.lookBack) want += Math.PI;
    if (this.snap) this.yaw = want;
    const lag = this.lookBack ? 30 : c.drifting ? 5.2 : 7.5;
    this.yaw += wrap(want - this.yaw) * (1 - Math.exp(-lag * dt));
    const portrait = this.camera.aspect < 0.9;
    const wantDist = (portrait ? 1.75 : 1.32) + sp * 0.045 + c.boost * 0.16;
    this.dist = this.snap ? wantDist : damp(this.dist, wantDist, 4, dt);
    this.height = damp(this.height, (portrait ? 0.78 : 0.5) + (c.grounded ? 0 : 0.1), 4, dt);
    this.fov = damp(this.fov, (portrait ? 68 : 56) + sp * 1.3 + c.boost * 9, 4.5, dt);

    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw);
    let d = this.dist;
    const camY = c.y + this.height;
    for (; d > 0.55 && this.inside(c.x - sx * d, c.z - sz * d, camY, 0.14); d -= 0.08);
    this.free = this.snap ? d : d < this.free ? damp(this.free, d, 16, dt) : damp(this.free, d, 3, dt);
    d = Math.min(this.dist, this.free);
    const lift = (this.dist - d) * 0.42;
    const px = c.x - sx * d, pz = c.z - sz * d;
    const ground = race.heightAt(px, pz);
    let py = camY + lift;
    if (ground > -100) py = Math.max(py, ground + 0.24);
    if (c.y < -0.6) py = Math.max(py, 0.5);           // stay on the table and watch the toy drop
    this.pos.set(px, this.snap ? py : damp(this.pos.y, py, 9, dt), pz);
    this.look.set(c.x + sx * 0.75, c.y + 0.17, c.z + sz * 0.75);
    this.focus.set(c.x, c.y + 0.1, c.z);
    this.focusStrength = 1;
    if (c.boost > 0.4) this.shake = Math.max(this.shake, 0.12);
  }
  private free = 1.4;

  private intro(dt: number, c: CarState, race: Race) {
    // One continuous crane move that lands exactly on the chase framing.
    const k = smooth(Math.min(1, this.t / 3.1));
    const a = c.yaw + Math.PI * (1 - k) * 0.92 + 0.0;
    const r = THREE.MathUtils.lerp(2.7, 1.32, k), h = THREE.MathUtils.lerp(0.34, 0.5, k) + Math.sin(k * Math.PI) * 0.75;
    this.pos.set(c.x - Math.sin(a) * r, c.y + h, c.z - Math.cos(a) * r);
    for (let i = 0; i < 12 && this.inside(this.pos.x, this.pos.z, this.pos.y, 0.15); i++) this.pos.y += 0.12;
    this.look.set(c.x + Math.sin(c.yaw) * 0.75 * k, c.y + 0.15, c.z + Math.cos(c.yaw) * 0.75 * k);
    this.fov = THREE.MathUtils.lerp(38, 56, k);
    this.focus.set(c.x, c.y + 0.1, c.z);
    this.focusStrength = 1;
    this.yaw = c.yaw; this.dist = 1.32; this.free = 1.32; this.height = 0.5;
    void dt; void race;
  }

  private orbit(dt: number, x: number, y: number, z: number, yaw: number, r: number, h: number, speed: number, fov: number) {
    const a = yaw + 0.62 + Math.sin(this.t * speed) * 0.55 + (this.mode === 'finish' ? this.t * 0.22 : 0);
    const portrait = this.camera.aspect < 0.9 ? 1.55 : 1;
    const px = x + Math.sin(a) * r * portrait, pz = z + Math.cos(a) * r * portrait; let py = y + h;
    for (let i = 0; i < 14 && this.inside(px, pz, py, 0.12); i++) py += 0.12;
    const k = this.snap ? 1 : 1 - Math.exp(-3.2 * dt);
    this.pos.lerp(TMP.set(px, py, pz), k);
    this.look.lerp(TMP.set(x, y + 0.11, z), this.snap ? 1 : 1 - Math.exp(-6 * dt));
    this.fov = this.snap ? fov : damp(this.fov, fov, 3, dt);
    this.focus.set(x, y + 0.1, z); this.focusStrength = 1;
  }

  private title(dt: number, _path: TrackPath | null) {
    this.orbit(dt, this.anchor.x, this.anchor.y, this.anchor.z, this.anchorYaw, 1.75, 0.3, 0.12, 38);
  }

  private applyFrame(dt: number) {
    const cam = this.camera;
    cam.position.copy(this.pos);
    cam.lookAt(this.look);
    this.shake = Math.max(0, this.shake - dt * 2.6);
    if (this.shakeEnabled && this.shake > 0) {
      const s = this.shake * this.shake, t = performance.now() * 0.001;
      cam.rotateZ((Math.sin(t * 71) + Math.sin(t * 43)) * 0.012 * s);
      cam.rotateX(Math.sin(t * 59 + 1.3) * 0.012 * s);
      cam.rotateY(Math.sin(t * 67 + 2.1) * 0.01 * s);
    }
    if (Math.abs(cam.fov - this.fov) > 0.01) cam.fov = this.fov;
    const w = innerWidth, h = innerHeight;
    if (Math.abs(this.frameXs) > 0.002 || Math.abs(this.frameYs) > 0.002) cam.setViewOffset(w, h, -this.frameXs * w, -this.frameYs * h, w, h);
    else if (cam.view?.enabled) cam.clearViewOffset();
    cam.updateProjectionMatrix();
  }
}

const TMP = new THREE.Vector3();

/** Signed distance to a convex or simple polygon (negative inside). */
function polyDist(p: [number, number][], x: number, z: number) {
  let d = Infinity, inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[j], [bx, bz] = p[i];
    const ex = bx - ax, ez = bz - az, wx = x - ax, wz = z - az;
    const t = Math.max(0, Math.min(1, (wx * ex + wz * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(wx - ex * t, wz - ez * t));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside ? -d : d;
}

function hull(pts: [number, number][]) {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (ps: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of ps) {
      while (h.length > 1) {
        const a = h[h.length - 2], b = h[h.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(p);
    }
    h.pop(); return h;
  };
  return [...half(s), ...half([...s].reverse())];
}
