import '@fontsource/forum/cyrillic-400.css'; import '@fontsource/forum/latin-400.css';
import '@fontsource/alegreya-sans/cyrillic-500.css'; import '@fontsource/alegreya-sans/latin-500.css'; import '@fontsource/alegreya-sans/cyrillic-700.css'; import '@fontsource/alegreya-sans/latin-700.css';
import './style.css';
import { loadAll } from './assets.js'; import { quality, Renderer } from './render.js'; import { World } from './world.js'; import { FX } from './fx.js'; import { Sound } from './audio.js'; import { UI } from './ui.js'; import { Game } from './game.js'; import { t } from './i18n.js'; import { bot } from './bot.js';
const P = new URLSearchParams(location.search), L = document.getElementById('load'); L.querySelector('.lname').textContent = t('title'); L.querySelector('.ltxt').textContent = t('loading');
async function boot() {
  const q = quality(), R = new Renderer(document.getElementById('gl'), q); await loadAll(k => { L.querySelector('.lbar i').style.width = k * 100 + '%'; }); await document.fonts.load('40px Forum', 'Ночь Night').catch(() => {});
  const w = new World(R.scene, q), fx = new FX(R.scene, q), snd = new Sound(), ui = new UI(R, snd, q), g = new Game(R, w, fx, snd, ui); ui.g = g; g.setHero(ui.pick); ui.sync(); snd.want = 'mus_menu'; addEventListener('pointerdown', () => snd.init(), { once: true }); addEventListener('keydown', () => snd.init(), { once: true });
  const auto = P.get('bot') === '1'; let acc = 0;
  const step = dt => { if (auto) bot(g, ui); else ui.read(); if (g.inp.dash) { g.inp.dash = false; if (!ui.ov) g.doDash(); } if (!ui.ov || ui.ov.classList.contains('end')) g.update(dt); g.camera(dt); ui.frame(dt); };
  const draw = dt => R.render(dt); window.__game = { g, ui, R, w, fx, step, draw, manual: false };
  // Прогрев шейдеров, чтобы не было рывка на старте
  document.fonts?.load('700 20px "Alegreya Sans"', '0123456789').catch(() => {}); g.camera(0); g.update(1 / 60); for (const h of Object.values(g.h)) h.warm?.(); await R.r.compileAsync(R.scene, R.cam).catch(() => {}); draw(0); L.classList.add('off'); setTimeout(() => L.remove(), 1000); window.__ready = true;
  let last = performance.now(); const loop = now => { requestAnimationFrame(loop); if (window.__game.manual) return; const raw = (now - last) / 1000; last = now; if (document.hidden) return; const dt = Math.max(0, Math.min(raw, .05)); acc = dt; step(acc); draw(dt); R.adapt(raw); }; requestAnimationFrame(loop);
}
boot().catch(e => { console.error(e); L.querySelector('.ltxt').textContent = 'WebGL 2: ' + e.message; });
