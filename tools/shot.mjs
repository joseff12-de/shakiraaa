// Headless screenshots: node tools/shot.mjs <out-prefix> <url-query> <w>x<h> <t1,t2,...> [autopilot]
// Steps the game deterministically (30 Hz) so software rendering speed does not matter; draws only the requested moments.
import { chromium } from 'playwright';
const [out, query, size = '960x540', times = '1', pilot = '1'] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number);
const base = process.env.BASE ?? 'http://localhost:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const mobile = h > w || w < 900;
const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: +(process.env.DPR ?? 1), hasTouch: mobile, isMobile: mobile });
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${m.type()}]`, m.text().slice(0, 400)));
p.on('pageerror', (e) => console.log('[pageerror]', String(e.stack ?? e).slice(0, 600)));
await p.goto(`${base}?manual&fixed&seed=7&${query}`, { timeout: 120000 });
await p.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
const err = await p.evaluate(() => window.__error); if (err) console.log('ERROR', err);
let t = 0;
for (const target of times.split(',').map(Number)) {
  const t0 = Date.now();
  const info = await p.evaluate(({ n, pilot }) => {
    const g = window.__game; if (g.race && pilot) g.race.autopilot = true;
    for (let i = 0; i < n; i++) g.tick(1 / 30, i >= n - 3);
    const c = g.race?.cars[0];
    return c ? { time: +g.race.time.toFixed(1), phase: g.race.phase, lap: c.lap, rank: c.rank, speed: +c.speed.toFixed(2), drift: c.driftLevel, boost: +c.boost.toFixed(2), calls: g.stage.renderer.info.render.calls, tris: g.stage.renderer.info.render.triangles } : { screen: g.ui.current };
  }, { n: Math.max(3, Math.round((target - t) * 30)), pilot: pilot === '1' });
  t = target;
  await p.screenshot({ path: `${out}_${target}.png`, timeout: 120000 });
  console.log(target, JSON.stringify(info), `${Date.now() - t0}ms`);
}
await b.close();
