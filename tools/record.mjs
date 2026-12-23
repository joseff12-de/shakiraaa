// Deterministic gameplay capture: node tools/record.mjs <out.mp4> <url-query> <w>x<h> <from> <to> [fps]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const [out, query, size = '960x540', from = '0', to = '12', fps = '30'] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number);
const base = process.env.BASE ?? 'http://localhost:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: w, height: h } });
p.on('pageerror', (e) => console.log('[pageerror]', String(e.stack ?? e).slice(0, 600)));
await p.goto(`${base}?manual&fixed&seed=7&${query}`, { timeout: 120000 });
await p.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
const step = 1 / +fps;
await p.evaluate(({ n, step }) => { const g = window.__game; if (g.race) g.race.autopilot = true; for (let i = 0; i < n; i++) g.tick(step, false); }, { n: Math.round(+from * +fps), step });
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', fps, '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const n = Math.round((+to - +from) * +fps);
for (let i = 0; i < n; i++) {
  await p.evaluate((step) => window.__game.tick(step), step);
  const buf = await p.screenshot({ type: 'jpeg', quality: 92, timeout: 120000 });
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  if (i % 30 === 0) console.log(`${i}/${n}`);
}
ff.stdin.end();
await new Promise((r) => ff.on('close', r));
await b.close();
