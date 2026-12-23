import './ui/ui.css';
import type { GameEvent, GhostData, GridSlot, Mode, PropManifest, Race, RaceResult, Settings, TrackDef, TrackId, TrackPath } from './types';
import { CARS } from './data/cars';
import workbench from './data/tracks/workbench.json';
import kitchen from './data/tracks/kitchen.json';
import study from './data/tracks/study.json';
import { Stage } from './gfx/stage';
import { CarViews } from './gfx/cars';
import { Vfx } from './gfx/vfx';
import { ChaseCam } from './gfx/chaseCam';
import { createRace, encodeGhost, decodeGhost } from './sim/race';
import { createPath } from './sim/path';
import { Input } from './sim/input';
import { UI } from './ui/ui';
import { loadSave, persist, medalFor } from './ui/storage';
import { AudioSys } from './audio/audio';

const TRACKS = [workbench, kitchen, study] as unknown as TrackDef[];
const trackById = (id: string) => TRACKS.find((t) => t.id === id) ?? TRACKS[0];
const params = new URLSearchParams(location.search);
const NAMES = { en: ['Cog', 'Washer', 'Spring', 'Button', 'Rivet', 'Clip', 'Thimble'], ru: ['Гайка', 'Шайба', 'Пружина', 'Кнопка', 'Заклёпка', 'Скрепка', 'Напёрсток'] };

type Mood = 'menu' | 'loading' | 'race' | 'paused' | 'results';
interface StartOpts { track: TrackId; carId: string; color: string; mode: Mode; difficulty: 0 | 1 | 2; ghost?: GhostData | null }

class Game {
  save = loadSave();
  canvas = document.getElementById('view') as HTMLCanvasElement;
  stage = new Stage(this.canvas, this.save.settings.quality);
  cars = new CarViews(this.stage);
  vfx = new Vfx(this.stage);
  cam = new ChaseCam(this.stage.camera);
  audio = new AudioSys();
  input = new Input();
  ui: UI;
  manifest!: PropManifest;
  race: Race | null = null;
  path: TrackPath | null = null;
  mood: Mood = 'loading';
  last: StartOpts | null = null;
  track: TrackDef | null = null;
  challenge: GhostData | null = null;
  shareCode: string | null = null;
  private trackJob: Promise<void> = Promise.resolve();
  private wanted: TrackId | null = null;
  private prev = 0;
  private finishAt = 0;
  private slow = 1;
  private showToken = 0;

  constructor() {
    this.ui = new UI(document.getElementById('ui')!, TRACKS, CARS, this.save, {
      start: (o) => void this.start(o),
      pause: () => this.pause(),
      resume: () => this.resume(),
      restart: () => { if (this.last) void this.start(this.last); },
      quit: () => void this.toMenu(),
      previewCar: (id, color) => void this.showCar(id, color),
      previewTrack: (id) => void this.ensureTrack(id).then(() => this.showCar(this.save.car, this.save.color)),
      settings: (s) => this.applySettings(s),
      sfx: (k) => this.audio.ui(k),
      share: async () => (this.shareCode ? `${location.origin}${location.pathname}#g=${this.shareCode}` : null),
      touch: (i) => Object.assign(this.input.touch, i),
    });
    this.input.attach(this.canvas);
    addEventListener('resize', () => this.stage.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.stage.resize(), 200));
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.mood === 'race' && !params.has('auto')) this.pause(); });
    const unlock = () => { void this.audio.unlock(); };
    for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, unlock, { passive: true });
  }

  async boot() {
    this.ui.screen('loading');
    this.applySettings(this.save.settings);
    this.manifest = await (await fetch('./assets/props/manifest.json')).json();
    const code = /[#&]g=([\w-]+)/.exec(location.hash)?.[1];
    if (code) this.challenge = decodeGhost(code);
    requestAnimationFrame(this.frame);
    const id = (params.get('track') ?? this.challenge?.track ?? 'workbench') as TrackId;
    await this.ensureTrack(id, (p) => this.ui.loading(p * 0.85));
    await this.showCar(this.save.car, this.save.color);
    this.ui.loading(1);
    if (params.has('auto')) {
      await this.start({ track: id, carId: params.get('car') ?? this.save.car, color: params.get('color') ?? this.save.color, mode: (params.get('mode') as Mode) ?? 'race', difficulty: 1 });
    } else {
      this.mood = 'menu';
      this.audio.music('menu');
      this.ui.screen('title');
      if (this.challenge) this.ui.challenge(this.challenge);
    }
    (window as any).__ready = true;
  }

  /** Track loads are serialised; only the most recently requested one is actually built. */
  ensureTrack(id: TrackId, onProgress?: (p: number) => void): Promise<void> {
    this.wanted = id;
    this.trackJob = this.trackJob.then(async () => {
      if (this.wanted !== id || this.track?.id === id) return;
      const def = trackById(id);
      this.endRace();
      this.cars.clear();
      this.vfx.clear();
      await this.stage.loadTrack(def, this.manifest, onProgress);
      this.track = def;
      this.path = createPath(def);
      this.cam.setTrack(def, this.manifest);
      const p = this.path.at(0);
      this.cam.setAnchor(p.x, 0, p.z, Math.atan2(p.tx, p.tz));
      this.cam.cut();
    }).catch((e) => { console.error(e); });
    return this.trackJob;
  }

  async showCar(id: string, color: string) {
    if (this.race || !this.path) return;
    const token = ++this.showToken;
    const p = this.path.at(0);
    await this.cars.showcase(id, color, [p.x, 0, p.z], Math.atan2(p.tx, p.tz));
    if (token !== this.showToken) return;
  }

  async start(o: StartOpts) {
    this.last = o;
    this.shareCode = null;
    this.mood = 'loading';
    this.ui.screen('loading');
    this.ui.loading(0.02);
    await this.ensureTrack(o.track, (p) => this.ui.loading(p * 0.7));
    this.endRace();
    const def = this.track!;
    const ghost = o.mode === 'time' ? o.ghost ?? (this.challenge?.track === o.track ? this.challenge : null) ?? this.savedGhost(o.track) : null;
    const grid = this.makeGrid(o);
    await this.cars.preload([...new Set([...grid.map((g) => g.carId), ...(ghost ? [ghost.carId] : [])])], (p) => this.ui.loading(0.7 + p * 0.25));
    const race = await createRace(def, this.manifest, { mode: o.mode, laps: def.laps, grid, difficulty: o.difficulty, ghost, seed: params.has('seed') ? +params.get('seed')! : (Math.random() * 1e9) | 0 });
    this.race = race;
    this.showToken++;
    this.cars.clear();
    this.cars.setRace(race);
    this.vfx.clear();
    this.vfx.setRace(race);
    this.audio.setRace(race);
    this.audio.music(def.music);
    this.ui.loading(1);
    this.cam.frameX = this.cam.frameY = 0;
    this.cam.setMode('intro');
    this.cam.cut();
    this.mood = 'race';
    this.finishAt = 0; this.slow = 1;
    this.ui.screen('race', { mode: o.mode, laps: def.laps, track: def, ghost, race });
    race.start();
    this.canvas.focus({ preventScroll: true });
  }

  private makeGrid(o: StartOpts): GridSlot[] {
    const lang = this.save.settings.lang;
    const me: GridSlot = { carId: o.carId, color: o.color, isPlayer: true, name: this.save.name || (lang === 'ru' ? 'Вы' : 'You') };
    if (o.mode === 'time') return [me];
    const names = [...NAMES[lang]].sort(() => Math.random() - 0.5);
    const rivals = CARS.filter((c) => c.id !== o.carId);
    while (rivals.length < 5) rivals.push(CARS[(Math.random() * CARS.length) | 0]);
    return [me, ...rivals.slice(0, 5).map((c, i) => ({ carId: c.id, color: c.colors[(Math.random() * c.colors.length) | 0].paint, isPlayer: false, name: names[i] }))];
  }

  private savedGhost(id: string) { const g = this.save.ghosts[id]; return g ? decodeGhost(g) : null; }

  private endRace() {
    if (!this.race) return;
    this.audio.setRace(null);
    this.cars.clear();
    this.vfx.clear();
    this.race.dispose();
    this.race = null;
  }

  pause() { if (this.mood !== 'race' || !this.race || this.finishAt) return; this.mood = 'paused'; this.audio.pause(true); this.ui.screen('pause'); }
  resume() { if (this.mood !== 'paused') return; this.mood = 'race'; this.audio.pause(false); this.ui.screen('race', { resume: true }); this.canvas.focus({ preventScroll: true }); }

  async toMenu() {
    this.audio.pause(false);
    this.endRace();
    this.mood = 'menu';
    this.audio.music('menu');
    this.cam.setMode('title');
    this.cam.cut();
    this.ui.screen('title');
    await this.showCar(this.save.car, this.save.color);
  }

  applySettings(s: Settings) {
    this.save.settings = s;
    persist(this.save);
    this.stage.setQuality(s.quality);
    this.stage.blur = s.blur;
    this.audio.setVolumes(s.music, s.sfx);
    this.cam.shakeEnabled = s.shake;
    document.documentElement.lang = s.lang;
  }

  private results(race: Race) {
    const o = this.last!, me = race.cars[0], id = race.def.id;
    const bestLap = Math.min(...me.lapTimes, Infinity);
    const old = this.save.best[id] ?? Infinity;
    const newBest = bestLap < old;
    const before = sum(this.save.medals);
    const medal = o.mode === 'race' ? medalFor(me.rank) : 0;
    if (newBest && Number.isFinite(bestLap)) this.save.best[id] = bestLap;
    if (medal > (this.save.medals[id] ?? 0)) this.save.medals[id] = medal;
    const after = sum(this.save.medals);
    const res: RaceResult = {
      track: id, mode: o.mode, rank: me.rank, time: me.finishTime, bestLap, newBest, medal,
      unlocked: CARS.filter((c) => c.unlock > before && c.unlock <= after).map((c) => c.id),
      standings: race.cars.filter((c) => !c.isGhost).sort((a, b) => a.rank - b.rank).map((c) => ({ name: c.name, carId: c.carId, time: c.finishTime, isPlayer: c.isPlayer })),
    };
    if (o.mode === 'time') {
      const g = race.bestGhost();
      if (g) {
        const code = encodeGhost(g);
        this.shareCode = code;
        if (newBest) this.save.ghosts[id] = code;
        const rival = race.cars.find((c) => c.isGhost);
        const target = o.ghost ?? this.challenge;
        if (rival && target && target.track === id) res.beatGhost = { name: target.name, delta: g.time - target.time };
      }
    }
    persist(this.save);
    this.mood = 'results';
    this.audio.music('menu');
    this.ui.screen('results', res);
  }

  private onEvent(e: GameEvent, race: Race) {
    this.cars.onEvent?.(e, race);
    this.vfx.onEvent(e, race);
    this.audio.onEvent(e, race);
    this.ui.onEvent(e, race);
    if (!('car' in e)) { if (e.type === 'countdown' && e.n === 0) this.cam.setMode('chase'); return; }
    if (e.car !== 0) return;
    if (e.type === 'hit') this.cam.kick(Math.min(0.75, e.impulse * 0.16));
    if (e.type === 'land') this.cam.kick(Math.min(0.6, e.impulse * 0.14));
    if (e.type === 'boost') this.cam.kick(0.18 + e.level * 0.06);
    if (e.type === 'respawn') this.cam.cut();
    if (e.type === 'finish') { this.finishAt = performance.now(); this.slow = 0.35; this.cam.setMode('finish'); }
  }

  frame = (now: number) => {
    if (params.has('manual') && (window as any).__ready) return; // frames are stepped from the outside (recording, tests)
    requestAnimationFrame(this.frame);
    const raw = Math.min(0.25, (now - (this.prev || now)) / 1000);
    this.prev = now;
    const dt = params.has('step') ? +params.get('step')! : Math.min(0.05, raw);
    this.tick(dt);
  };

  tick(dt: number, draw = true) {
    const race = this.race;
    this.input.enabled = !!race && this.mood === 'race';
    if (race && this.mood !== 'paused') {
      if (this.finishAt) this.slow = Math.min(1, this.slow + dt * 0.55);
      const sdt = dt * this.slow;
      this.input.update?.(dt);
      const inp = this.input.state;
      this.cam.lookBack = inp.lookBack && this.cam.mode === 'chase';
      race.step(sdt, inp);
      for (const e of race.drainEvents()) this.onEvent(e, race);
      this.cars.update(race, sdt);
      this.vfx.update(race, sdt);
      const me = race.cars[0];
      this.stage.fx.boost = me.boost;
      if (this.mood === 'race') this.ui.hud(race, dt);
      if (this.finishAt && performance.now() - this.finishAt > (race.mode === 'race' ? 3200 : 2200) && this.mood === 'race') this.results(race);
    } else if (!race) {
      const name = this.ui.current;
      const wide = innerWidth / innerHeight > 1.05;
      this.cam.setMode(name === 'garage' ? 'showcase' : 'title');
      this.cam.frameX = wide ? (name === 'garage' ? 0 : name === 'title' ? 0.2 : 0) : 0;
      this.cam.frameY = wide ? (name === 'track' ? -0.16 : 0) : name === 'garage' ? -0.12 : -0.05;
      this.stage.fx.boost = 0;
      this.cars.idle?.(dt);
    }
    if (this.mood !== 'paused' || draw) {
      this.cam.update(this.mood === 'paused' ? 0 : dt, race, this.path);
      this.stage.setFocus(this.cam.focus, this.cam.focusStrength);
      const c = this.stage.camera;
      if (race) this.audio.update(race, { x: c.position.x, y: c.position.y, z: c.position.z, yaw: Math.atan2(this.cam.focus.x - c.position.x, this.cam.focus.z - c.position.z) }, dt);
      if (draw) this.stage.render(dt);
    }
  }
}

const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);

function unsupported() {
  const ru = navigator.language.startsWith('ru');
  document.getElementById('ui')!.innerHTML = `<p style="position:absolute;inset:40% 10%;text-align:center;color:#efe4cc;font:20px/1.4 Georgia,serif">${ru ? 'Игре нужен WebGL 2. Обновите браузер или включите аппаратное ускорение.' : 'This game needs WebGL 2. Please update your browser or enable hardware acceleration.'}</p>`;
}

if (!document.createElement('canvas').getContext('webgl2')) unsupported();
else {
  const game = new Game();
  (window as any).__game = game;
  game.boot().catch((e) => { console.error(e); (window as any).__error = String(e?.stack ?? e); });
}
