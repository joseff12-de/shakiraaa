import { clamp } from './shared.js';
const VAR = { swing: 4, bones: 4, hit: 4, fire: 4, step: 4, clash: 3, gem: 3 }, ONE = ['arrow', 'roar1', 'roar2', 'monster', 'hurt1', 'slam', 'glass', 'spell', 'ignite', 'coin', 'level', 'ui', 'click', 'bong', 'pick', 'dash'];
const GAIN = { swing: .28, bones: .3, hit: .3, fire: 1.4, step: .12, clash: .3, gem: .1, arrow: .22, roar1: .8, roar2: .9, monster: .4, hurt1: .6, slam: .9, spell: .4, ignite: 1.5, level: .5, ui: .25, click: .3, bong: .5, pick: .5, dash: .7, coin: .5, glass: .5 };
export class Sound {
  constructor() { this.b = {}; this.last = {}; this.on = localStorage.getItem('btn_mute') !== '1'; this.mus = {}; }
  init() {
    if (this.c) { this.c.resume(); return; } const c = this.c = new (window.AudioContext || window.webkitAudioContext)(); this.m = c.createGain(); this.m.gain.value = this.on ? .9 : 0; const k = c.createDynamicsCompressor(); this.m.connect(k).connect(c.destination);
    this.sg = c.createGain(); this.sg.connect(this.m); this.mg = c.createGain(); this.mg.gain.value = .42; this.mg.connect(this.m);
    const L = async n => { try { this.b[n] = await c.decodeAudioData(await (await fetch(`audio/${n}.mp3`)).arrayBuffer()); } catch (e) { console.warn('audio', n, e); } };
    for (const [k2, n] of Object.entries(VAR)) for (let i = 1; i <= n; i++) L(k2 + i); ONE.forEach(L); (async () => { await L('mus_menu'); if (this.want) this.music(this.want); for (const n of ['mus_night', 'mus_battle', 'mus_boss', 'mus_dawn', 'amb_fire']) { await L(n); if (this.want === n) this.music(n); } })();
  }
  mute(v) { this.on = !v; localStorage.setItem('btn_mute', v ? '1' : '0'); if (this.c) this.m.gain.setTargetAtTime(v ? 0 : .9, this.c.currentTime, .05); }
  play(n, { v = 1, r = 1, gap = .04 } = {}) { const c = this.c; if (!c || !this.on) return; const t = c.currentTime; if (t - (this.last[n] || 0) < gap) return; this.last[n] = t; const b = this.b[VAR[n] ? n + (1 + Math.random() * VAR[n] | 0) : n]; if (!b) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = r * (.92 + Math.random() * .16); g.gain.value = v * (GAIN[n] ?? .4); s.connect(g).connect(this.sg); s.start(); }
  music(n, fade = 1.6) { // бесшовное зацикливание с перекрытием
    this.want = n; const c = this.c; if (!c || !this.b[n] || this.cur?.n === n) return; const t = c.currentTime; if (this.cur) { const o = this.cur; o.stop = true; clearTimeout(o.tm); o.g.gain.setTargetAtTime(0, t, fade / 3); setTimeout(() => o.s.forEach(s => { try { s.stop(); } catch {} }), fade * 2500); }
    const o = this.cur = { n, s: [], g: c.createGain() }; o.g.gain.value = 0; o.g.gain.setTargetAtTime(1, t, fade / 3); o.g.connect(this.mg); const buf = this.b[n], X = 2.2;
    const go = first => { if (o.stop) return; const s = c.createBufferSource(), g = c.createGain(), t0 = c.currentTime, D = buf.duration; s.buffer = buf; g.gain.setValueAtTime(first ? 1 : 0, t0); if (!first) g.gain.linearRampToValueAtTime(1, t0 + X); g.gain.setValueAtTime(1, t0 + D - X); g.gain.linearRampToValueAtTime(0, t0 + D); s.connect(g).connect(o.g); s.start(); o.s = [...o.s.slice(-1), s]; o.tm = setTimeout(() => go(false), (D - X) * 1000); }; go(true);
  }
  duck(v) { if (this.c) this.mg.gain.setTargetAtTime(.42 * clamp(v), this.c.currentTime, .15); }
}
