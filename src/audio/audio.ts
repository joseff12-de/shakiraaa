/**
 * SMALL HOURS audio. Everything is recorded CC0 material (docs/credits/audio.md); oscillators only support the motor loop.
 * Missing files, a blocked context or odd race data must never break the game: every public method is guarded.
 */
import type { CarState, GameEvent, Race, TrackId } from '../types';

/** Loop lengths in seconds. Files carry 0.6 s of periodic tail, so any decoder delay leaves the seam closed. */
const LOOPS: Record<string, number> = {
  music_menu: 90.3529, music_workbench: 99.0968, music_kitchen: 112.34041, music_study: 101.4634,
  roll: 2.2, motor: 5, clockwork: 3.2, skid: 3.2, amb_clock: 16, amb_fridge: 9.5, amb_birds: 24,
};
const LOOP_IN = 0.1;
const UI_FILES = ['switch', 'click', 'tick2', 'paper', 'flip', 'stamp', 'winding', 'wood4', 'ceramic1', 'ceramic2', 'bellshort'];
const RACE_FILES = ['motor', 'roll', 'clockwork', 'skid', 'whoosh', 'flint', 'ignite', 'spring', 'thud', 'bell', 'tick1',
  'wood1', 'wood2', 'wood3', 'wood5', 'metal1', 'metal2', 'metal3', 'ceramic3', 'plastic1', 'plastic2', 'plastic3'];
const AMBIENCE: Record<TrackId | 'menu', [string, number][]> = {
  menu: [['amb_clock', 0.3]],
  workbench: [['amb_clock', 0.5]],
  kitchen: [['amb_fridge', 0.5], ['amb_clock', 0.22]],
  study: [['amb_birds', 0.34], ['amb_clock', 0.25]],
};
const MIX = { music: 0.95, sfx: 1, engine: 0.68, rivals: 0.8, ambience: 0.42, reverb: 0.5 };
const TOP = 5.5;

type Material = 'wood' | 'metal' | 'ceramic' | 'plastic' | 'paper';
const HITS: Record<Material, string[]> = {
  wood: ['wood1', 'wood2', 'wood3', 'wood4', 'wood5'], metal: ['metal1', 'metal2', 'metal3'],
  ceramic: ['ceramic1', 'ceramic2', 'ceramic3'], plastic: ['plastic1', 'plastic2', 'plastic3'], paper: ['thud', 'stamp', 'paper'],
};
const materialOf = (asset: string): Material =>
  /nut|bolt|screw|wrench|spanner|plier|spoon|fork|knife|coin|key|(^|_)can|tin|brass|steel|metal|vise|lighter|clock/i.test(asset) ? 'metal'
    : /cup|mug|glass|ceramic|plate|bowl|vase|jar|bottle|bulb|sugar|salt|tea|porcelain/i.test(asset) ? 'ceramic'
      : /book|note|paper|card|envelope|box|eraser/i.test(asset) ? 'paper'
        : /dice|die_|lego|cap|cassette|camera|plastic|pen(_|$)|tape|toy/i.test(asset) ? 'plastic' : 'wood';

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v) || 0;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface PlayOpts { gain?: number; rate?: number; pan?: number; delay?: number; send?: number; lowpass?: number; offset?: number; dur?: number; out?: AudioNode }
interface LoopVoice { src: AudioBufferSourceNode; gain: GainNode }
interface PlayerVoice {
  out: GainNode; motor: LoopVoice | null; clock: LoopVoice | null; roll: LoopVoice | null; rough: LoopVoice | null; skid: LoopVoice | null;
  rollLp: BiquadFilterNode; skidBp: BiquadFilterNode; body: GainNode;
  saw: OscillatorNode; pulse: OscillatorNode; synth: GainNode; synthLp: BiquadFilterNode;
  whine: OscillatorNode; whineGain: GainNode; wind: GainNode; windBp: BiquadFilterNode;
  gear: number; rpm: number; load: number; bump: number;
}
interface RivalVoice { out: GainNode; pan: StereoPannerNode; lp: BiquadFilterNode; motor: LoopVoice | null; roll: LoopVoice | null; car: number; rpm: number; fade: number }

export class AudioSys {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode; private musicVol!: GainNode; private duckGain!: GainNode; private musicLp!: BiquadFilterNode;
  private sfxVol!: GainNode; private raceBus!: GainNode; private uiBus!: GainNode; private ambBus!: GainNode; private room!: GainNode; private uiRoom!: GainNode;
  private noise!: AudioBuffer;
  private bytes = new Map<string, Promise<ArrayBuffer | null>>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private buf = new Map<string, AudioBuffer>();
  private last = new WeakMap<AudioParam, number>();
  private recent = new Map<string, number>();
  private pick: Record<string, number> = {};
  private live = 0;
  private vol = { music: 0.7, sfx: 0.8 };
  private want: string | null = null;
  private song: { id: string; src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private race: Race | null = null;
  private player: PlayerVoice | null = null;
  private rivals: RivalVoice[] = [];
  private amb: { name: string; v: LoopVoice }[] = [];
  private ambId = '';
  private paused = false;
  private lis = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, seen: false };
  private held = false; // music held back during the countdown

  /** `ext` is only for offline rendering in audio-test.html. */
  constructor(private ext?: BaseAudioContext, private base = `${import.meta.env?.BASE_URL ?? './'}assets/audio/`) {}

  // ---------------------------------------------------------------- lifecycle

  /** Call from any user gesture, as often as you like. */
  async unlock(): Promise<void> {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!this.ext && !AC) return;
        this.ctx = this.ext ?? new AC({ latencyHint: 'interactive' });
        this.build(this.ctx);
        if (!this.ext) document.addEventListener('visibilitychange', () => { void this.wake(); });
        for (const f of UI_FILES) void this.load(f);
        if (this.race) for (const f of RACE_FILES) void this.load(f);
        this.syncAmbience();
        void this.syncMusic();
      }
      await this.wake();
    } catch (e) { this.warn(e); }
  }

  private async wake(): Promise<void> {
    const c = this.ctx as AudioContext | null;
    if (!c || this.ext) return;
    try {
      if (document.hidden) { if (c.state === 'running') await c.suspend(); }
      else if (c.state !== 'running' && c.state !== 'closed') await c.resume(); // also covers iOS "interrupted"
    } catch (e) { this.warn(e); }
  }

  private build(c: BaseAudioContext): void {
    const gain = (v: number, to: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -7; limiter.knee.value = 4; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.14;
    // The compressor adds ~3.5 dB make-up gain by spec; take it back out here.
    limiter.connect(gain(0.7, c.destination));
    this.master = gain(1, limiter);
    this.musicVol = gain(this.curve(this.vol.music) * MIX.music, this.master);
    this.musicLp = c.createBiquadFilter(); this.musicLp.type = 'lowpass'; this.musicLp.frequency.value = 19000; this.musicLp.Q.value = 0.4;
    this.musicLp.connect(this.musicVol);
    this.duckGain = gain(1, this.musicLp);
    this.sfxVol = gain(this.curve(this.vol.sfx) * MIX.sfx, this.master);
    this.raceBus = gain(1, this.sfxVol); this.uiBus = gain(0.8, this.sfxVol);
    this.ambBus = gain(MIX.ambience, this.sfxVol);
    // Small furnished room: a few early taps off table and walls, then a short dark tail.
    const n = Math.floor(c.sampleRate * 0.55), ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate, k = lerp(0.6, 0.12, Math.min(1, t / 0.3));
        lp += k * ((Math.random() * 2 - 1) - lp);
        d[i] = t < 0.006 ? 0 : lp * Math.exp(-t / 0.095) * 0.8;
      }
      for (const [t, g] of [[0.007, 0.5], [0.013, -0.36], [0.021, 0.3], [0.034, -0.2]]) d[Math.floor((t + ch * 0.0017) * c.sampleRate)] += g;
    }
    const conv = (to: AudioNode) => { const v = c.createConvolver(); v.buffer = ir; v.connect(gain(MIX.reverb, to)); return gain(1, v); };
    this.room = conv(this.raceBus); this.uiRoom = conv(this.uiBus);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const nd = this.noise.getChannelData(0); let p = 0;
    for (let i = 0; i < nd.length; i++) { p = p * 0.86 + (Math.random() * 2 - 1) * 0.3; nd[i] = p; }
  }

  setVolumes(music: number, sfx: number): void {
    this.vol = { music: clamp(music), sfx: clamp(sfx) };
    if (!this.ctx) return;
    this.to(this.musicVol.gain, this.curve(this.vol.music) * MIX.music, 0.05);
    this.to(this.sfxVol.gain, this.curve(this.vol.sfx) * MIX.sfx, 0.05);
  }
  private curve(v: number): number { return Math.pow(v, 1.6); }

  // ---------------------------------------------------------------- files

  private fetchBytes(name: string): Promise<ArrayBuffer | null> {
    let p = this.bytes.get(name);
    if (!p) {
      p = fetch(`${this.base}${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
      this.bytes.set(name, p);
    }
    return p;
  }

  private load(name: string): Promise<AudioBuffer | null> {
    const c = this.ctx;
    if (!c) { void this.fetchBytes(name); return Promise.resolve(null); }
    let p = this.loading.get(name);
    if (!p) {
      p = this.fetchBytes(name)
        .then((b) => (b && b.byteLength > 256 ? c.decodeAudioData(b) : null))
        .then((b) => { this.bytes.delete(name); if (b) this.buf.set(name, b); return b; })
        .catch(() => null);
      this.loading.set(name, p);
      // A network hiccup should not silence a sound for the whole session.
      void p.then((b) => { if (!b) { this.bytes.delete(name); setTimeout(() => this.loading.delete(name), 8000); } });
    }
    return p;
  }

  // ---------------------------------------------------------------- music

  /** 'menu' | 'workbench' | 'kitchen' | 'study' | null */
  music(id: string | null): void {
    this.want = id;
    if (!this.ctx) { if (id) void this.fetchBytes(`music_${id}`); return; }
    void this.syncMusic();
  }

  private async syncMusic(): Promise<void> {
    const c = this.ctx, id = this.want;
    if (!c || (this.song && this.song.id === id)) return;
    try {
      if (this.song) {
        const old = this.song; this.song = null;
        old.gain.gain.setTargetAtTime(0, c.currentTime, 0.22); old.src.stop(c.currentTime + 1.6);
      }
      if (!id) return;
      const name = `music_${id}`, b = await this.load(name);
      if (!b || this.want !== id || (this.song as { id: string } | null)?.id === id) return;
      const v = this.loop(name, this.duckGain, 0);
      if (!v) return;
      v.gain.gain.setTargetAtTime(1, c.currentTime, id === 'menu' ? 0.7 : 0.12);
      this.song = { id, ...v };
      // Decoded music is ~35–45 MB a track: keep only what is playing plus the menu theme.
      for (const k of [...this.buf.keys()]) if (k.startsWith('music_') && k !== name && k !== 'music_menu') { this.buf.delete(k); this.loading.delete(k); }
    } catch (e) { this.warn(e); }
  }

  /** Dip the music, then let it back after `hold` seconds. */
  private duck(level: number, hold: number, release = 0.5): void {
    const c = this.ctx; if (!c) return;
    const g = this.duckGain.gain, t = c.currentTime;
    this.last.delete(g);
    g.cancelScheduledValues(t); g.setTargetAtTime(level, t, 0.04);
    if (Number.isFinite(hold)) g.setTargetAtTime(1, t + hold, release);
  }

  private musicTone(): void {
    if (!this.ctx) return;
    this.to(this.musicLp.frequency, this.paused ? 480 : this.held ? 900 : 19000, this.paused || this.held ? 0.09 : 0.14);
  }

  // ---------------------------------------------------------------- voices

  private to(p: AudioParam, v: number, tau = 0.03): void {
    if (!Number.isFinite(v)) return;
    const l = this.last.get(p);
    if (l !== undefined && Math.abs(l - v) <= Math.abs(l) * 0.004 + 1e-5) return;
    this.last.set(p, v);
    p.setTargetAtTime(v, this.ctx!.currentTime, tau);
  }

  private loop(name: string, out: AudioNode, level = 0): LoopVoice | null {
    const c = this.ctx, b = this.buf.get(name);
    if (!c || !b) return null;
    const src = c.createBufferSource(), gain = c.createGain(), len = LOOPS[name] ?? b.duration - LOOP_IN;
    src.buffer = b; src.loop = true;
    if (LOOP_IN + len <= b.duration) { src.loopStart = LOOP_IN; src.loopEnd = LOOP_IN + len; }
    gain.gain.value = level;
    src.connect(gain).connect(out);
    const seek = name.startsWith('music_') ? 0 : Math.random() * len * 0.9;
    src.start(0, LOOP_IN + seek);
    return { src, gain };
  }

  private play(name: string, o: PlayOpts = {}): void {
    const c = this.ctx; if (!c) return;
    const b = this.buf.get(name);
    if (!b) { void this.load(name); return; }
    const g = o.gain ?? 1;
    if (g < 0.004 || this.live > 30) return;
    const src = c.createBufferSource(), gain = c.createGain(), t = c.currentTime + (o.delay ?? 0);
    src.buffer = b; src.playbackRate.value = clamp(o.rate ?? 1, 0.2, 4); gain.gain.value = g;
    let node: AudioNode = src;
    if (o.lowpass) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lowpass; node = node.connect(f); }
    node = node.connect(gain);
    if (o.pan) { const p = c.createStereoPanner(); p.pan.value = clamp(o.pan, -0.9, 0.9); node = node.connect(p); }
    const out = o.out ?? this.raceBus;
    node.connect(out);
    if (o.send !== 0) { const s = c.createGain(); s.gain.value = o.send ?? 0.35; node.connect(s); s.connect(out === this.uiBus ? this.uiRoom : this.room); }
    if (o.dur) { gain.gain.setTargetAtTime(0, t + o.dur * 0.6, o.dur * 0.15); src.start(t, o.offset ?? 0, o.dur * 1.6); } else src.start(t, o.offset ?? 0);
    this.live++;
    src.onended = () => { this.live--; src.disconnect(); node.disconnect(); };
  }

  /** Random variation that never repeats the previous sample. */
  private hitSample(m: Material): string {
    const list = HITS[m]; let i = Math.floor(Math.random() * list.length);
    if (i === this.pick[m]) i = (i + 1) % list.length;
    this.pick[m] = i; return list[i];
  }

  private limit(key: string, gap: number): boolean {
    const t = this.ctx!.currentTime, l = this.recent.get(key);
    if (l !== undefined && t - l < gap) return false;
    this.recent.set(key, t); return true;
  }

  /** Distance gain, pan and air absorption for a point on the table. */
  private place(x: number, y: number, z: number): { gain: number; pan: number; lp: number; d: number } {
    const l = this.lis, dx = x - l.x, dz = z - l.z, dy = y - l.y, d = Math.hypot(dx, dy, dz) || 0.001;
    const right = -dx * Math.cos(l.yaw) + dz * Math.sin(l.yaw);
    return { gain: 1 / (1 + (d / 3.4) ** 2), pan: clamp(right / (Math.hypot(dx, dz) + 0.9), -1, 1) * 0.8, lp: clamp(16000 / (1 + d * 0.28), 900, 16000), d };
  }

  private synthOsc(type: OscillatorType, f: number, out: AudioNode): OscillatorNode {
    const o = this.ctx!.createOscillator(); o.type = type; o.frequency.value = f; o.connect(out); o.start(); return o;
  }

  private makePlayer(): PlayerVoice {
    const c = this.ctx!, out = c.createGain(); out.gain.value = MIX.engine; out.connect(this.raceBus);
    const send = c.createGain(); send.gain.value = 0.16; out.connect(send); send.connect(this.room);
    const filt = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    const g0 = (to: AudioNode) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); return g; };
    const rollLp = filt('lowpass', 2500, 0.5, out), skidBp = filt('peaking', 1500, 1.1, out);
    skidBp.gain.value = 5;
    // Off-road: the same wheels heard through the table top - two wooden body resonances.
    const body = c.createGain(); body.gain.value = 1; const r1 = filt('bandpass', 170, 3, out), r2 = filt('bandpass', 390, 4, out); body.connect(r1); body.connect(r2);
    const synth = g0(out), synthLp = filt('lowpass', 500, 1.2, synth);
    const pg = c.createGain(); pg.gain.value = 0.5; pg.connect(synthLp);
    const whineGain = g0(out), wind = g0(out), windBp = filt('bandpass', 700, 0.7, wind);
    const ws = c.createBufferSource(); ws.buffer = this.noise; ws.loop = true; ws.connect(windBp); ws.start();
    return {
      out, rollLp, skidBp, body, synth, synthLp, whineGain, wind, windBp,
      motor: this.loop('motor', out), clock: this.loop('clockwork', out), roll: this.loop('roll', rollLp), rough: this.loop('roll', body), skid: this.loop('skid', skidBp),
      saw: this.synthOsc('sawtooth', 70, synthLp), pulse: this.synthOsc('square', 35, pg), whine: this.synthOsc('triangle', 600, whineGain),
      gear: 0, rpm: 0.2, load: 0, bump: 0,
    };
  }

  private makeRival(): RivalVoice {
    const c = this.ctx!, pan = c.createStereoPanner(), lp = c.createBiquadFilter(), out = c.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 6000; out.gain.value = 0;
    lp.connect(out).connect(pan).connect(this.raceBus);
    const s = c.createGain(); s.gain.value = 0.3; pan.connect(s); s.connect(this.room);
    return { out, pan, lp, motor: this.loop('motor', lp), roll: this.loop('roll', lp), car: -1, rpm: 0.3, fade: 0 };
  }

  private stopVoices(): void {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, end = (n: AudioScheduledSourceNode | undefined) => { try { n?.stop(t + 0.4); } catch { /* already stopped */ } };
    const p = this.player;
    if (p) { p.out.gain.setTargetAtTime(0, t, 0.06); for (const v of [p.motor, p.clock, p.roll, p.rough, p.skid]) end(v?.src); end(p.saw); end(p.pulse); end(p.whine); }
    for (const r of this.rivals) { r.out.gain.setTargetAtTime(0, t, 0.06); end(r.motor?.src); end(r.roll?.src); }
    this.player = null; this.rivals = [];
  }

  // ---------------------------------------------------------------- race

  setRace(race: Race | null): void {
    try {
      this.stopVoices();
      this.race = race; this.lis.seen = false; this.recent.clear();
      this.paused = false; this.held = !!race && race.phase !== 'running';
      for (const f of race ? RACE_FILES : []) void this.load(f);
      if (!this.ctx) return;
      this.to(this.raceBus.gain, 1, 0.05);
      this.duck(race && this.held ? 0.5 : 1, Infinity);
      this.musicTone(); this.syncAmbience();
    } catch (e) { this.warn(e); }
  }

  private syncAmbience(): void {
    const c = this.ctx; if (!c) return;
    const id = this.race?.def.id ?? 'menu';
    if (id === this.ambId) return;
    this.ambId = id;
    for (const a of this.amb) { a.v.gain.gain.setTargetAtTime(0, c.currentTime, 0.5); a.v.src.stop(c.currentTime + 3); }
    this.amb = [];
    for (const [name, g] of AMBIENCE[id] ?? AMBIENCE.menu) void this.load(name).then((b) => {
      if (!b || this.ambId !== id) return;
      const v = this.loop(name, this.ambBus); if (!v) return;
      v.gain.gain.setTargetAtTime(g, c.currentTime, 1.2); this.amb.push({ name, v });
    });
  }

  update(race: Race, listener: { x: number; y: number; z: number; yaw: number }, dt: number): void {
    if (!this.ctx || this.paused) return;
    try {
      const l = this.lis, h = Math.max(dt, 1 / 240);
      if (l.seen) { const k = Math.min(1, h * 8); l.vx = lerp(l.vx, clamp((listener.x - l.x) / h, -12, 12), k); l.vz = lerp(l.vz, clamp((listener.z - l.z) / h, -12, 12), k); }
      l.x = listener.x; l.y = listener.y; l.z = listener.z; l.yaw = listener.yaw; l.seen = true;
      if (this.held && race.phase === 'running') this.release();
      const me = race.cars[0];
      if (!me) return;
      this.player ??= this.makePlayer();
      this.lateLoops();
      this.drivePlayer(this.player, me, race, h);
      this.driveRivals(race, h);
    } catch (e) { this.warn(e); }
  }

  /** Attach loops whose files finished decoding after the voice was built. */
  private lateLoops(): void {
    const p = this.player!;
    p.motor ??= this.loop('motor', p.out); p.clock ??= this.loop('clockwork', p.out);
    p.roll ??= this.loop('roll', p.rollLp); p.skid ??= this.loop('skid', p.skidBp); p.rough ??= this.loop('roll', p.body);
    for (const r of this.rivals) r.roll ??= this.loop('roll', r.lp);
  }

  private release(): void {
    this.held = false; this.duck(1, Infinity); this.musicTone();
  }

  private drivePlayer(p: PlayerVoice, c: CarState, race: Race, dt: number): void {
    const k = (r: number) => 1 - Math.exp(-dt * r);
    const v = clamp(Math.abs(c.speed) / TOP, 0, 1.6), moving = clamp(v * 6), boost = clamp(c.boost), out = c.respawn > 0;
    const waiting = race.phase === 'grid' || race.phase === 'countdown';
    // Gears: three clicks up the range with hysteresis; each change drops the revs.
    const EDGE = [0.3, 0.58, 0.86];
    while (p.gear < 3 && v > EDGE[p.gear] + 0.02) { p.gear++; if (this.limit('gear', 0.18)) this.play('click', { gain: 0.07, rate: rand(0.62, 0.7), send: 0.1 }); }
    while (p.gear > 0 && v < EDGE[p.gear - 1] - 0.05) p.gear--;
    const lo = p.gear ? EDGE[p.gear - 1] : 0, hi = p.gear < 3 ? EDGE[p.gear] : 1.45;
    let rpm = 0.26 + (p.gear ? 0.2 : 0) + p.gear * 0.05 + clamp((v - lo) / (hi - lo)) * (p.gear ? 0.42 : 0.56);
    if (waiting) rpm = 0.24 + c.throttle * (0.42 + Math.sin(race.cars.length + this.ctx!.currentTime * 21) * 0.03);
    else if (!c.grounded) rpm += 0.22 * c.throttle;
    rpm += boost * 0.16;
    p.rpm += (rpm - p.rpm) * k(rpm > p.rpm ? 11 : 16);
    p.load += ((c.throttle * (c.brake > 0.1 ? 0.3 : 1)) - p.load) * k(9);
    const r = p.rpm, load = p.load, alive = out ? 0.25 : c.finished ? 0.55 : 1;
    // Motor: recorded toy motor + clockwork, the synth pair only adds a body underneath.
    if (p.motor) { this.to(p.motor.src.playbackRate, 0.5 + r * 1.05 + load * 0.05); this.to(p.motor.gain.gain, (0.1 + r * 0.13 + load * 0.09 + boost * 0.04) * alive); }
    if (p.clock) { this.to(p.clock.src.playbackRate, 0.62 + r * 0.95); this.to(p.clock.gain.gain, (0.05 + (1 - load) * 0.05 * moving + r * 0.05) * alive); }
    const f = 46 + r * 118;
    this.to(p.saw.frequency, f, 0.02); this.to(p.pulse.frequency, f * 0.5 + 0.4, 0.02);
    this.to(p.synthLp.frequency, 190 + r * 620 + load * 560 + boost * 900); this.to(p.synth.gain, (0.022 + load * 0.055 + boost * 0.03) * alive, 0.05);
    // Tyres on tape / bare table.
    const ground = c.grounded && !out ? 1 : 0, rv = Math.pow(clamp(v, 0, 1.3), 1.15);
    if (p.roll) { this.to(p.roll.src.playbackRate, 0.55 + v * 0.75); this.to(p.roll.gain.gain, ground * rv * (c.onRoad ? 0.16 : 0.24), ground ? 0.04 : 0.015); }
    this.to(p.rollLp.frequency, 900 + v * 3600 + (c.onRoad ? 0 : 1600));
    if (p.rough) { this.to(p.rough.src.playbackRate, 0.42 + v * 0.4); this.to(p.rough.gain.gain, ground * rv * (c.onRoad ? 0.12 : 0.95), 0.05); }
    if (ground && !c.onRoad && v > 0.15 && (p.bump -= dt * (0.4 + v)) < 0) { p.bump = rand(0.07, 0.2); this.play(this.hitSample('wood'), { gain: rand(0.03, 0.09) * v, rate: rand(0.55, 0.8), lowpass: 1400, send: 0.2, pan: rand(-0.2, 0.2) }); }
    // Skid: amount from slip, pitch climbs with the charge.
    const slip = clamp((Math.abs(c.slip) - 0.45) / 2.1), stage = clamp((c.driftLevel + clamp(c.driftCharge)) / 3);
    const locked = c.brake > 0.5 && v > 0.35 ? 0.25 : 0;
    if (p.skid) {
      this.to(p.skid.src.playbackRate, 1.02 + stage * 0.42 + slip * 0.1, 0.05);
      this.to(p.skid.gain.gain, ground * Math.min(1, moving) * clamp((c.drifting ? 0.28 : 0) + slip * 0.62 + locked) * 0.27, 0.035);
    }
    this.to(p.skidBp.frequency, 1300 + stage * 1500);
    this.to(p.whine.frequency, 340 + stage * 760 + Math.sin(this.ctx!.currentTime * 34) * (6 + stage * 14), 0.02);
    this.to(p.whineGain.gain, c.drifting && !out ? 0.008 + stage * 0.024 : 0, 0.05);
    this.to(p.windBp.frequency, 420 + v * 700 + boost * 700); this.to(p.wind.gain, clamp(v - 0.45) * 0.09 + boost * 0.22, 0.08);
    this.to(p.out.gain, MIX.engine, 0.05);
  }

  private driveRivals(race: Race, dt: number): void {
    const near: { c: CarState; d: number; p: ReturnType<AudioSys['place']> }[] = [];
    for (const c of race.cars) {
      if (c.isPlayer || c.isGhost || c.index === 0) continue;
      const p = this.place(c.x, c.y, c.z);
      // A car that already owns a voice keeps it unless clearly beaten.
      near.push({ c, p, d: p.d - (this.rivals.some((r) => r.car === c.index) ? 0.8 : 0) });
    }
    near.sort((a, b) => a.d - b.d); near.length = Math.min(3, near.length);
    while (this.rivals.length < near.length && this.buf.has('motor')) this.rivals.push(this.makeRival());
    for (const r of this.rivals) if (!near.some((n) => n.c.index === r.car)) {
      this.to(r.out.gain, 0, 0.05); r.fade += dt;
      if (r.fade < 0.2 && r.car >= 0) continue;
      const free = near.find((n) => !this.rivals.some((q) => q.car === n.c.index));
      r.car = free ? free.c.index : -1; r.fade = 0;
    }
    for (const { c, p } of near) {
      const r = this.rivals.find((q) => q.car === c.index); if (!r) continue;
      const v = clamp(Math.abs(c.speed) / TOP, 0, 1.5), g = Math.min(3, Math.floor(v / 0.29));
      const rpm = 0.28 + (v - g * 0.29) * 1.25 + g * 0.1 + clamp(c.boost) * 0.15;
      r.rpm += (rpm - r.rpm) * (1 - Math.exp(-dt * 10));
      const dx = (c.x - this.lis.x) / p.d, dz = (c.z - this.lis.z) / p.d;
      const dop = clamp(1 - ((c.vx - this.lis.vx) * dx + (c.vz - this.lis.vz) * dz) / 42, 0.84, 1.16);
      const tone = 0.93 + ((c.index * 37) % 11) * 0.016; // each rival sits at its own pitch
      if (r.motor) { this.to(r.motor.src.playbackRate, (0.52 + r.rpm * 1.0) * tone * dop); this.to(r.motor.gain.gain, 0.17 + r.rpm * 0.14); }
      if (r.roll) { this.to(r.roll.src.playbackRate, (0.6 + v * 0.65) * dop); this.to(r.roll.gain.gain, c.grounded ? v * 0.24 : 0); }
      this.to(r.pan.pan, p.pan, 0.05); this.to(r.lp.frequency, p.lp * 0.7, 0.06);
      this.to(r.out.gain, c.respawn > 0 ? 0 : p.gain * MIX.rivals, 0.05);
    }
  }

  // ---------------------------------------------------------------- events

  onEvent(e: GameEvent, race: Race): void {
    if (!this.ctx) return;
    try { this.handle(e, race); } catch (err) { this.warn(err); }
  }

  private impact(m: Material, impulse: number, at: { gain: number; pan: number; lp: number }, own: boolean, boost = 1): void {
    const s = clamp(impulse / 4.5), g = (0.08 + Math.pow(s, 0.8) * 0.72) * boost * (own ? 1 : at.gain);
    // Harder hits are brighter and a touch lower.
    this.play(this.hitSample(m), { gain: g, rate: rand(0.92, 1.12) - s * 0.1, pan: own ? at.pan * 0.5 : at.pan, lowpass: Math.min(at.lp, 2600 + s * 13000), send: 0.3 + s * 0.2 });
  }

  private handle(e: GameEvent, race: Race): void {
    const n = 'car' in e ? race.cars[e.car] : undefined;
    if (n?.isGhost) return;
    const own = !!n && (n.isPlayer || n.index === 0);
    const at = n ? this.place(n.x, n.y, n.z) : { gain: 1, pan: 0, lp: 16000, d: 0 };
    const near = own ? 1 : at.gain, pan = own ? 0 : at.pan;
    switch (e.type) {
      case 'countdown':
        if (e.n > 0) {
          this.held = true; this.duck(0.42, Infinity); this.musicTone();
          this.play('tick1', { gain: 0.8, rate: 1, send: 0.5 }); this.play('wood1', { gain: 0.3, rate: 0.9 + (3 - e.n) * 0.09, send: 0.5 });
          this.play('tick1', { gain: 0.34, rate: 0.84, delay: 0.5, send: 0.4 });
          if (e.n < 3) this.play('winding', { gain: 0.3, rate: 0.95 + (3 - e.n) * 0.12, delay: 0.12, dur: 0.6, send: 0.2 });
        } else { this.release(); this.play('bellshort', { gain: 0.5, send: 0.4 }); this.play('stamp', { gain: 0.4, send: 0.4 }); }
        break;
      case 'lap':
        if (!own) break;
        this.play('ceramic1', { gain: 0.34, rate: 1, send: 0.7 });
        if (e.best) { this.play('ceramic1', { gain: 0.34, rate: 1.335, delay: 0.11, send: 0.7 }); this.play('stamp', { gain: 0.3, delay: 0.02 }); }
        break;
      case 'finalLap':
        if (!own) break;
        this.duck(0.5, 0.75, 0.3);
        this.play('bellshort', { gain: 0.3, rate: 1.12, dur: 0.32, send: 0.5 }); this.play('bellshort', { gain: 0.34, rate: 1.12, dur: 0.5, delay: 0.36, send: 0.5 });
        break;
      case 'finish':
        if (own) { this.duck(0.25, 2.3, 0.8); this.play('bell', { gain: 0.62, send: 0.5 }); this.play('stamp', { gain: 0.5, send: 0.5 }); }
        else this.play('ceramic2', { gain: 0.24 * near, pan, send: 0.6 });
        break;
      case 'hit': {
        const mine = own || e.other === 0, p = this.place(e.x, e.y, e.z), i = e.impulse;
        if (i < 0.25 || !this.limit(`hit${Math.min(e.car, e.other)}_${Math.max(e.car, e.other)}`, i > 2 ? 0.07 : 0.14)) break;
        if (e.other >= 0) { this.impact('metal', i, p, mine, 0.55); this.impact('plastic', i, p, mine, 0.8); }
        else { this.impact('plastic', i, p, mine, 0.75); this.impact('wood', i, p, mine, 0.7); }
        if (i > 2.6) this.play('thud', { gain: clamp(i / 6) * 0.6 * (mine ? 1 : p.gain), rate: rand(0.85, 1), pan: p.pan * 0.5 });
        break;
      }
      case 'knock': {
        if (e.impulse < 0.12 || !this.limit(`k${e.asset}`, 0.05)) break;
        this.impact(materialOf(e.asset), e.impulse * 1.3, this.place(e.x, e.y, e.z), own, 0.8);
        break;
      }
      case 'land': {
        const s = clamp(e.impulse / 4);
        this.play('thud', { gain: (0.2 + s * 0.6) * near, rate: rand(0.9, 1.05), pan }); this.play(this.hitSample('plastic'), { gain: (0.08 + s * 0.26) * near, rate: rand(0.9, 1.1), delay: 0.025, pan });
        if (own) this.play('spring', { gain: 0.1 + s * 0.16, rate: 1.25, delay: 0.03 });
        break;
      }
      case 'jump':
        this.play('spring', { gain: 0.5 * near, rate: rand(0.95, 1.05), pan }); this.play('wood2', { gain: 0.22 * near, rate: 0.8, pan });
        break;
      case 'driftStart':
        if (own) this.play('skid', { gain: 0.26, rate: 1.4, offset: rand(0.2, 2), dur: 0.16, send: 0.3 });
        break;
      case 'driftLevel': {
        if (!own) break;
        // Same glass, a fourth and a sixth higher; the last level adds a flint strike.
        const rate = [1, 1.335, 1.682][e.level - 1] ?? 1;
        this.play('ceramic1', { gain: 0.3 + e.level * 0.05, rate, send: 0.6 }); this.play('switch', { gain: 0.24, rate: 0.9 + e.level * 0.12, send: 0.3 });
        if (e.level > 1) this.play('ceramic1', { gain: 0.22, rate: rate * 1.26, delay: 0.07, send: 0.6 });
        if (e.level > 2) { this.play('ceramic1', { gain: 0.22, rate: rate * 1.498, delay: 0.14, send: 0.6 }); this.play('flint', { gain: 0.4, delay: 0.03 }); }
        break;
      }
      case 'driftEnd':
        if (own && e.level === 0) this.play('plastic2', { gain: 0.07, rate: 1.3 });
        break;
      case 'boost': {
        const s = e.source === 'draft' ? 0.45 : e.source === 'pad' ? 0.85 : 0.55 + clamp(e.level / 3) * 0.45;
        if (!this.limit(`b${e.car}`, 0.15)) break;
        if (own && e.source !== 'draft') { this.play('flint', { gain: 0.45 * s }); this.play('ignite', { gain: 0.4 * s, rate: 1.1 }); }
        this.play('whoosh', { gain: 0.75 * s * near, rate: 1.35 - s * 0.25 + rand(-0.04, 0.04), pan, send: 0.4, lowpass: own ? undefined : at.lp });
        if (own && e.source === 'pad') this.play('winding', { gain: 0.3, rate: 1.7, dur: 0.3 });
        break;
      }
      case 'fall':
        if (own) this.play('whoosh', { gain: 0.3, rate: 0.7, dur: 0.7 });
        this.play('thud', { gain: 0.5 * near, rate: 0.7, delay: own ? 0.42 : 0.3, pan, lowpass: 900, send: 0.9 }); this.play('plastic1', { gain: 0.3 * near, rate: 0.8, delay: own ? 0.46 : 0.34, pan, lowpass: 2200, send: 0.9 });
        break;
      case 'respawn':
        if (own) { this.play('winding', { gain: 0.36, rate: 1.25, dur: 0.45 }); this.play('wood2', { gain: 0.3, rate: 0.9, delay: 0.05 }); }
        break;
      case 'rank':
        if (!own || race.phase !== 'running' || !this.limit('rank', 0.6)) break;
        if (e.to < e.from) this.play('flip', { gain: 0.3, rate: 1.15, send: 0.3 }); else this.play('wood4', { gain: 0.14, rate: 0.7, send: 0.3 });
        break;
    }
  }

  // ---------------------------------------------------------------- ui

  ui(k: string): void {
    if (!this.ctx) return;
    try {
      const p = (name: string, gain: number, rate = 1, delay = 0, dur?: number) => this.play(name, { gain, rate, delay, dur, out: this.uiBus, send: 0.25 });
      switch (k) {
        case 'hover': if (this.limit('hover', 0.04)) p('tick2', 0.13, rand(1.3, 1.45)); break;
        case 'back': p('paper', 0.42, 1.05); p('switch', 0.2, 0.8); break;
        case 'start': p('stamp', 0.8); p('winding', 0.45, 1.05, 0.12); break;
        case 'locked': p('wood4', 0.4, 0.62); p('wood4', 0.32, 0.58, 0.09); break;
        case 'medal': p('stamp', 0.7); p('ceramic1', 0.4, 1, 0.08); p('ceramic1', 0.36, 1.26, 0.2); p('ceramic1', 0.4, 1.498, 0.32); break;
        case 'unlock': p('winding', 0.5, 1.2, 0, 0.6); p('bellshort', 0.3, 1.2, 0.55, 0.4); p('ceramic2', 0.4, 1.1, 0.6); break;
        case 'stamp': p('stamp', 0.7); break;
        case 'paper': p('flip', 0.5); break;
        default: p('switch', 0.5, rand(0.97, 1.04)); p('stamp', 0.16, 1.3);
      }
    } catch (e) { this.warn(e); }
  }

  pause(on: boolean): void {
    if (on === this.paused) return;
    this.paused = on;
    if (!this.ctx) return;
    try {
      this.to(this.raceBus.gain, on ? 0 : 1, on ? 0.04 : 0.08);
      this.duck(on ? 0.55 : this.held ? 0.42 : 1, Infinity); this.musicTone();
    } catch (e) { this.warn(e); }
  }

  private warned = false;
  private warn(e: unknown): void { if (!this.warned) { this.warned = true; console.warn('[audio]', e); } }
}
