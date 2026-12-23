// @ts-nocheck — node-only script, not part of the bundle
/**
 * Headless playtest: `node src/sim/simtest.ts [track|all] [seeds=5] [difficulty|all] [-v]`
 * Full 6-car races with the player slot on autopilot; prints lap times, falls, recoveries, hits, spread, level warnings.
 */
import { readFileSync, readdirSync } from 'node:fs';
import type { GhostData, PropManifest, TrackDef } from '../types.ts';
import { CARS } from '../data/cars.ts';
import { createRace, decodeGhost, encodeGhost } from './race.ts';

const root = new URL('../../', import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(root + 'public/assets/props/manifest.json', 'utf8')) as PropManifest;
const [which = 'all', seeds = '5', diffs = 'all'] = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const verbose = process.argv.includes('-v');
const files = readdirSync(root + 'src/data/tracks').filter((f) => f.endsWith('.json') && (which === 'all' || f.startsWith(which)));
const idle = { steer: 0, throttle: 0, brake: 0, drift: false, reset: false, lookBack: false };
const f2 = (v: number) => v.toFixed(2);

for (const file of files) {
  const def = JSON.parse(readFileSync(root + 'src/data/tracks/' + file, 'utf8')) as TrackDef;
  const probe = await createRace(def, manifest, { mode: 'time', laps: 3, difficulty: 1, seed: 7, grid: [{ carId: 'cigar', color: '#b3170f', isPlayer: true, name: 'You' }] });
  console.log(`\n== ${def.id}: length ${f2(probe.path.length)} u, width ${probe.path.width}`);
  for (const p of probe.debug.line.pinches) console.log(`   PINCH s=${f2(p.s)} (${f2(p.x)}, ${f2(p.z)}) free ${f2(p.width)} u: ${p.assets.join(', ')}`);

  // time trial + ghost round trip
  probe.autopilot = true; probe.start();
  let t = 0;
  while (probe.phase !== 'finished' && t < 200) { probe.step(1 / 60, idle); probe.drainEvents(); t += 1 / 60; }
  const g = probe.bestGhost();
  if (g) {
    const code = encodeGhost(g), d = decodeGhost(code) as GhostData;
    let err = 0; for (let i = 0; i < g.data.length; i++) if (i % 4 !== 3) err = Math.max(err, Math.abs(g.data[i] - d.data[i]));
    console.log(`   time trial laps ${probe.cars[0].lapTimes.map(f2).join(' ')}; ghost ${g.data.length / 4} frames → ${code.length} chars, max error ${(err * 100).toFixed(1)} mm`);
  } else console.log('   time trial did not complete');
  probe.dispose();

  for (const diff of diffs === 'all' ? [0, 1, 2] : [+diffs]) {
    const laps: number[] = [], spread: number[] = [], drift: number[] = [0, 0, 0, 0], where = new Map<string, number>();
    let falls = 0, resets = 0, stuck = 0, hits = 0, bumps = 0, knocks = 0, jumps = 0, unfinished = 0, air = 0, maxAir = 0, cost = 0, first = 0;
    for (let seed = 1; seed <= +seeds; seed++) {
      const race = await createRace(def, manifest, { mode: 'race', laps: def.laps, difficulty: diff as 0 | 1 | 2, seed: seed * 101, grid: CARS.map((c, i) => ({ carId: CARS[(i + seed) % 6].id, color: '#fff', isPlayer: i === 0, name: c.id })) });
      race.autopilot = true; race.start();
      const note = (k: string, x: number, z: number, s: number) => { const key = `${k} s≈${Math.round(s / 2) * 2} (${x.toFixed(0)},${z.toFixed(0)})`; where.set(key, (where.get(key) ?? 0) + 1); };
      const fell = new Set<number>(), done: number[] = []; let T = 0, rec = race.debug.recoveries();
      const t0 = performance.now();
      while (done.length < 6 && T < 200) {
        race.step(1 / 60, idle); T += 1 / 60;
        const now = race.debug.recoveries();
        now.forEach((v, i) => { if (v > rec[i]) { stuck++; const c = race.cars[i]; note('STUCK', c.x, c.z, c.s); } });
        rec = now;
        for (const c of race.cars) { if (!c.grounded) { air += 1 / 60; } }
        for (const e of race.drainEvents()) {
          if (!('car' in e)) continue;
          const c = race.cars[e.car];
          if (e.type === 'fall') { falls++; fell.add(e.car); note('FALL', c.x, c.z, c.s); }
          else if (e.type === 'respawn') { if (!fell.delete(e.car)) { resets++; note('RESET', c.x, c.z, c.s); } }
          else if (e.type === 'hit') { if (e.other < 0) { hits++; if (e.impulse > 1) note('HIT', e.x, e.z, c.s); } else bumps++; }
          else if (e.type === 'knock') knocks++; else if (e.type === 'jump') jumps++;
          else if (e.type === 'driftEnd') drift[e.level]++;
          else if (e.type === 'lap') { if (e.lap <= def.laps) laps.push(e.time); }
          else if (e.type === 'finish') { done.push(e.time); if (e.car === 0) first += e.rank; }
        }
        if (race.phase === 'finished' && done.length < 6) { unfinished += 0; break; }
      }
      cost += (performance.now() - t0) / (T * 60);
      if (race.phase !== 'finished' && done.length < 6) unfinished += 6 - done.length;
      const ts = race.cars.map((c) => c.finishTime).filter((v) => v > 0);
      spread.push(Math.max(...ts) - Math.min(...ts));
      race.dispose();
    }
    void maxAir;
    laps.sort((a, b) => a - b);
    const n = laps.length || 1;
    console.log(`   d${diff}: laps ${f2(laps[0])}/${f2(laps[n >> 1])}/${f2(laps[n - 1])} (min/med/max) spread ${f2(spread.reduce((a, b) => a + b, 0) / spread.length)}s | falls ${falls} resets ${resets} stuck ${stuck} DNF ${unfinished} | per lap: wall ${f2(hits / n)} bump ${f2(bumps / n)} knock ${f2(knocks / n)} jump ${f2(jumps / n)} | drifts L0-3 ${drift.map((d) => f2(d / n)).join('/')} | P0 avg rank ${f2(first / +seeds)} | ${f2(cost / +seeds)} ms/frame`);
    if (verbose) for (const [k, v] of [...where].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`        ${v}× ${k}`);
  }
}
