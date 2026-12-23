// Автопилот (?bot=1): используется для проверки баланса и записи роликов
import { clamp } from './shared.js';
export function bot(g, ui) {
  if (ui.cards) { const o = ui.cards; ui.openT = 0; o[Math.random() * o.length | 0].click(); return; } const i = g.inp; if (g.state !== 'play') { i.x = i.z = 0; return; }
  let x = 0, z = 0, near = 0; const melee = ['arc', 'spin'].includes(g.hero.def.kind); for (const e of g.enemies) if (e.st !== 'die') { const dx = g.x - e.x, dz = g.z - e.z, d = Math.hypot(dx, dz) || 1, R = e.type === 'boss' ? 7 : melee ? 3 : 5; if (d < R) { x += dx / d * (R - d) * .9; z += dz / d * (R - d) * .9; near++; } }
  for (const b of g.bolts) { const dx = g.x - b.x, dz = g.z - b.z, d = Math.hypot(dx, dz); if (d < 4) { const c = Math.sign(b.vx * dz - b.vz * dx) || 1; x += -b.vz / 7 * c * 1.4; z += b.vx / 7 * c * 1.4; } }
  const go = (o, w, stop = 0) => { const dx = o.x - g.x, dz = o.z - g.z, d = Math.hypot(dx, dz) || 1; if (d > stop) { x += dx / d * w; z += dz / d * w; } return d; };
  const em = g.embers.reduce((a, e) => { const d = Math.hypot(e.x - g.x, e.z - g.z); return d < a.d ? { d, e } : a; }, { d: 9 }); if (em.e) go(em.e, 1.1); for (const c of g.chests) go(c, 1.2);
  const b = g.w.beacons.filter(b => !b.lit).sort((a, c) => Math.hypot(a.x - g.x, a.z - g.z) - Math.hypot(c.x - g.x, c.z - g.z))[0]; if (b && g.ready) go(b, Math.hypot(b.x - g.x, b.z - g.z) < 6 ? 2.6 : 1.3, 2.5); else if (g.boss) { const a = g.t * .5; go({ x: g.boss.x + Math.cos(a) * 5, z: g.boss.z + Math.sin(a) * 5 }, 1); } else go({ x: 0, z: 2 }, .3, 5);
  const l = Math.hypot(x, z); if (l > .2) { const k = clamp(l, 0, 1) / l; i.x += (x * k - i.x) * .25; i.z += (z * k - i.z) * .25; } else { i.x *= .8; i.z *= .8; } if (near > 5 || g.boss?.st === 'charge' && g.boss.t > .7) i.dash = Math.random() < .2;
}
