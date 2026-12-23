import './ui.css';
import type { CarSpec, GameEvent, GhostData, InputState, Mode, Race, RaceResult, SaveData, Settings, TrackDef, TrackId } from '../types';
import { DICT, fmt, fmtDelta, loc, type Dict } from './i18n';
import { isUnlocked, medalCount, persist } from './storage';
import { how, icon, logo, mapInk, medalPip, sectorPath, stamp, trackArt, windClock, windKey } from './art';

export interface UiCallbacks {
  start(o: { track: TrackId; carId: string; color: string; mode: Mode; difficulty: 0 | 1 | 2; ghost?: GhostData | null }): void;
  pause(): void; resume(): void; restart(): void; quit(): void;
  previewCar(carId: string, color: string): void; previewTrack(id: TrackId): void; settings(s: Settings): void;
  sfx(k: 'hover' | 'click' | 'back' | 'start' | 'locked' | 'medal' | 'unlock'): void;
  share(): Promise<string | null>; touch(i: Partial<InputState>): void;
}
export type ScreenName = 'loading' | 'title' | 'track' | 'garage' | 'race' | 'pause' | 'results';

type Kid = Node | string | null | undefined | false;
type Props = Record<string, any>;
/** Tiny DOM builder. `html` is only ever fed our own SVG markup. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, p: Props = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(p)) {
    if (v == null || v === false) continue;
    if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k.startsWith('--')) e.style.setProperty(k, v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c || c === '') e.append(c as Node | string);
  return e;
}

const FOCUSABLE = 'button:not([disabled]),input,a[href]';

interface Hud {
  el: HTMLElement; mode: Mode; laps: number; ghost: GhostData | null; race: Race | null;
  pos: HTMLElement; posOf: HTMLElement; lap: HTMLElement; digits: HTMLElement[]; best: HTMLElement; speed: HTMLElement; segs: HTMLElement[]; meter: HTMLElement; boost: HTMLElement;
  map: HTMLElement; dots: SVGElement[]; tx: (x: number) => number; ty: (z: number) => number;
  list: HTMLElement; rows: HTMLElement[]; toast: HTMLElement; drift: HTMLElement; count: HTMLElement; wrong: HTMLElement; hint: HTMLElement;
  last: Record<string, unknown>; bestLap: number;
}

export class UI {
  current: ScreenName | '' = '';
  private el: HTMLElement; private hudBox: HTMLElement; private box: HTMLElement; private over: HTMLElement; private live: HTMLElement;
  private data: any = null;
  private h: Hud | null = null;
  private sel: { track: TrackId; mode: Mode; car: number; color: string };
  private ghost: GhostData | null = null;
  private invite: GhostData | null = null;
  private overlay: { kind: 'settings' | 'how'; done?: () => void; from?: HTMLElement | null } | null = null;
  private touchSeen = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  private padSeen = false;
  private lastPreview: TrackId | null = null;
  private previewTimer = 0;
  private timers: Record<string, number> = {};
  private hinted = false;
  private padPrev: Record<string, boolean> = {};
  private padRepeat = 0;

  constructor(root: HTMLElement, private tracks: TrackDef[], private cars: CarSpec[], private save: SaveData, private cb: UiCallbacks) {
    root.style.pointerEvents = 'none';
    this.hudBox = h('div', { class: 'sh-hud', hidden: true });
    this.box = h('main', { class: 'sh-box' });
    this.over = h('div', { class: 'sh-over', hidden: true });
    this.live = h('div', { class: 'sh-live', 'aria-live': 'polite' });
    this.el = h('div', { class: 'sh', 'data-nav': 'pointer' }, this.hudBox, this.box, this.over, this.live);
    root.replaceChildren(this.el);
    const i = Math.max(0, cars.findIndex((c) => c.id === save.car && isUnlocked(c, save)));
    this.sel = { track: tracks[0].id, mode: 'race', car: i, color: cars[i].colors.some((c) => c.paint === save.color) ? save.color : cars[i].colors[0].paint };
    addEventListener('keydown', this.onKey);
    addEventListener('pointerdown', this.onPointer, { capture: true, passive: true });
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) this.nav('pointer'); }, { passive: true });
    const poll = () => { requestAnimationFrame(poll); this.pollPad(); };
    requestAnimationFrame(poll);
    this.syncTouch();
  }

  private get t(): Dict { return DICT[this.save.settings.lang]; }
  private get lang() { return this.save.settings.lang; }
  private track(id: string) { return this.tracks.find((t) => t.id === id) ?? this.tracks[0]; }

  // ---------------------------------------------------------------- screens

  screen(name: ScreenName, data?: any): void {
    const same = this.current === name;
    this.current = name;
    this.data = data ?? null;
    this.closeOverlay(false);
    if (name === 'race') {
      if (!data?.resume || !this.h) this.buildHud(data ?? {});
      this.showRotateHint();
    }
    if (name === 'results' || name === 'title' || name === 'loading') { this.h = null; this.hudBox.replaceChildren(); }
    if (name === 'results') {
      const r = data as RaceResult;
      if (r?.medal) window.setTimeout(() => this.current === 'results' && this.cb.sfx('medal'), 420);
      if (r?.unlocked?.length) window.setTimeout(() => this.current === 'results' && this.cb.sfx('unlock'), 1000);
    }
    this.render(!same);
    this.syncTouch();
    if (name === 'track') this.preview(this.sel.track, 0);
    if (name === 'garage') { this.preview(this.sel.track, 0); this.cb.previewCar(this.car.id, this.sel.color); }
  }

  loading(p: number, label?: string): void {
    const c = this.box.querySelector<HTMLElement>('.loading'); if (!c) return;
    const q = Math.min(1, Math.max(0, p));
    c.querySelector('.sector')!.setAttribute('d', sectorPath(q));
    (c.querySelector('.hand') as SVGElement).style.transform = `rotate(${q * 360}deg)`;
    (c.querySelector('.turn') as SVGElement).style.transform = `scaleX(${Math.cos(q * Math.PI * 7).toFixed(3)})`;
    c.querySelector('.loading-n')!.textContent = `${Math.round(q * 100)}%`;
    c.querySelector('.loading-t')!.textContent = label ?? (q >= 1 ? this.t.loadingDone : this.t.loading);
    c.setAttribute('aria-valuenow', String(Math.round(q * 100)));
  }

  challenge(g: GhostData | null): void {
    this.invite = g;
    if (this.current === 'title') this.render(true);
  }

  private render(enter = false) {
    const keep = !enter && this.box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.id : undefined;
    this.el.dataset.screen = this.current;
    this.hudBox.hidden = !(this.current === 'race' || this.current === 'pause');
    const make: Record<string, () => HTMLElement | null> = {
      loading: () => this.loadingScreen(), title: () => this.titleScreen(), track: () => this.trackScreen(), garage: () => this.garageScreen(),
      race: () => null, pause: () => this.pauseScreen(), results: () => this.resultsScreen(),
    };
    const s = make[this.current]?.() ?? null;
    if (s) { s.classList.add('scr'); if (enter) s.classList.add('enter'); this.box.replaceChildren(s); } else this.box.replaceChildren();
    if (s && !this.overlay) (((keep && s.querySelector(`[data-id="${keep}"]`)) || s.querySelector('[data-auto]')) as HTMLElement | null)?.focus({ preventScroll: true });
  }

  private btn(label: Kid | Kid[], act: () => void, o: { cls?: string; id?: string; auto?: boolean; aria?: string; sfx?: 'click' | 'back' | null; pressed?: boolean; key?: string } = {}) {
    return h('button', {
      type: 'button', class: `b ${o.cls ?? ''}`, 'data-id': o.id ?? (typeof label === 'string' ? label : o.aria), 'data-auto': o.auto, 'aria-label': o.aria,
      'aria-pressed': o.pressed == null ? null : String(o.pressed),
      onclick: () => { if (o.sfx !== null) this.cb.sfx(o.sfx ?? 'click'); act(); },
      onpointerenter: (e: PointerEvent) => { if (e.pointerType === 'mouse') this.cb.sfx('hover'); },
    }, ...(Array.isArray(label) ? label : [label]));
  }

  private seg<T extends string | number | boolean>(label: string, opts: [T, string][], value: T, pick: (v: T) => void, id: string) {
    return h('div', { class: 'seg', role: 'group', 'aria-label': label },
      h('span', { class: 'seg-l' }, label),
      h('div', { class: 'seg-o' }, ...opts.map(([v, t]) => this.btn(t, () => pick(v), { cls: 'seg-b', id: `${id}-${v}`, pressed: v === value }))));
  }

  private head(title: string, back: () => void, extra?: Kid) {
    return h('header', { class: 'head' }, this.btn([h('i', { html: icon.prev, class: 'ico' }), h('span', {}, this.t.back)], back, { cls: 'b-back', id: 'back', sfx: 'back', aria: this.t.back }), h('h2', { class: 'head-t' }, title), extra);
  }
  private medalsRow(n: number, of = 3) { return h('span', { class: 'pips', role: 'img', 'aria-label': this.t.medalsOf(n, of), html: Array.from({ length: of }, (_, i) => medalPip(i < n)).join('') }); }

  private loadingScreen() {
    const s = h('section', { class: 'loading', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': this.t.loading },
      h('div', { html: windClock(), class: 'loading-c' }), h('p', { class: 'loading-p' }, h('span', { class: 'loading-t' }, this.t.loading), h('b', { class: 'loading-n' }, '0%')));
    queueMicrotask(() => this.current === 'loading' && this.loading(0));
    return s;
  }

  private titleScreen() {
    const t = this.t, g = this.invite;
    const go = (mode: Mode) => { this.sel.mode = mode; this.ghost = null; this.screen('track'); };
    const other = this.lang === 'en' ? 'ru' : 'en';
    return h('section', { class: g ? 'title has-invite' : 'title' },
      h('div', { class: 'title-top' }, h('h1', { class: 'title-logo', html: logo() }), h('p', { class: 'title-tag' }, t.tagline)),
      h('nav', { class: 'title-nav' },
        g && h('div', { class: 'invite paper' }, h('strong', {}, t.challengeFrom(g.name || t.namePlaceholder)), h('span', {}, t.challengeBody(fmt(g.time), loc(this.track(g.track).name, this.lang))),
          h('div', { class: 'invite-a' }, this.btn(t.accept, () => { this.sel.track = g.track; this.sel.mode = 'time'; this.ghost = g; this.screen('garage'); }, { cls: 'b-red', id: 'accept', auto: true }),
            this.btn(t.dismiss, () => { this.invite = null; this.render(); }, { cls: 'b-line', id: 'dismiss', sfx: 'back' }))),
        this.btn([h('i', { html: windKey(), class: 'b-key' }), h('span', {}, t.play)], () => go('race'), { cls: 'b-red b-xl', id: 'play', auto: !g, aria: t.play }),
        this.btn(t.timeTrial, () => go('time'), { cls: 'b-l', id: 'time' }),
        h('div', { class: 'title-row' },
          this.btn(t.settings, () => this.openOverlay('settings'), { cls: 'b-ink', id: 'settings' }),
          this.btn(t.howTo, () => this.openOverlay('how'), { cls: 'b-ink', id: 'how' }),
          this.btn(other === 'ru' ? 'Рус' : 'Eng', () => this.set({ lang: other }), { cls: 'b-ink b-lang', id: 'lang', aria: other === 'ru' ? 'Русский язык' : 'English language' }))));
  }

  private preview(id: TrackId, delay: number) {
    clearTimeout(this.previewTimer);
    if (this.lastPreview === id) return;
    this.previewTimer = window.setTimeout(() => { this.lastPreview = id; this.cb.previewTrack(id); }, delay);
  }

  private trackScreen() {
    const t = this.t, time = this.sel.mode === 'time';
    return h('section', { class: 'tracks' }, this.head(time ? t.pickTableTime : t.pickTable, () => this.screen('title')),
      h('div', { class: 'labels' }, ...this.tracks.map((d) => {
        const best = this.save.best[d.id], medal = this.save.medals[d.id] ?? 0;
        return h('button', {
          type: 'button', class: `label label-${d.id}`, 'data-id': d.id, 'data-auto': d.id === this.sel.track,
          'aria-label': `${loc(d.name, this.lang)}, ${d.time}. ${loc(d.blurb, this.lang)} ${t.medalsOf(medal, 3)}. ${t.bestLap}: ${best ? fmt(best) : t.noBest}`,
          onclick: () => { this.cb.sfx('click'); this.sel.track = d.id; this.screen('garage'); },
          onpointerenter: (e: PointerEvent) => { if (e.pointerType === 'mouse') this.cb.sfx('hover'); },
          onfocus: () => { if (this.current === 'track' && this.el.dataset.nav === 'keys') { this.sel.track = d.id; this.preview(d.id, 350); } },
        }, h('span', { class: 'label-art', html: trackArt(d.id) }, h('span', { class: 'label-time' }, d.time)),
        h('span', { class: 'label-txt' },
          h('span', { class: 'label-name' }, loc(d.name, this.lang)), h('span', { class: 'label-blurb' }, loc(d.blurb, this.lang)),
          h('span', { class: 'label-foot' }, this.medalsRow(medal), h('span', { class: 'label-best' }, h('small', {}, t.bestLap), best ? h('b', {}, fmt(best)) : h('em', {}, t.noBest)))));
      })));
  }

  private get car() { return this.cars[this.sel.car]; }
  private cycle(d: number) {
    this.sel.car = (this.sel.car + d + this.cars.length) % this.cars.length;
    this.sel.color = this.car.id === this.save.car && this.car.colors.some((c) => c.paint === this.save.color) ? this.save.color : this.car.colors[0].paint;
    this.keepCar();
    this.cb.previewCar(this.car.id, this.sel.color);
    this.render();
    this.box.querySelector('.leaf')?.classList.add(d > 0 ? 'flip-r' : 'flip-l');
  }
  private keepCar() { if (isUnlocked(this.car, this.save)) { this.save.car = this.car.id; this.save.color = this.sel.color; persist(this.save); } }

  private gauge(label: string, v: number) {
    return h('div', { class: 'gauge', role: 'img', 'aria-label': `${label}: ${Math.round(v * 10)}/10` }, h('span', { class: 'gauge-l' }, label),
      h('span', { class: 'gauge-b', '--v': v.toFixed(3) }, h('i')));
  }

  private garageScreen() {
    const t = this.t, c = this.car, open = isUnlocked(c, this.save), d = this.track(this.sel.track), time = this.sel.mode === 'time', st = c.stats;
    const g = this.ghost && this.ghost.track === d.id ? this.ghost : null;
    return h('section', { class: `garage ${open ? '' : 'is-locked'}` },
      this.head(t.garage, () => this.screen('track')),
      h('div', { class: 'leaf paper' },
        h('span', { class: 'leaf-no' }, t.carOf(this.sel.car + 1, this.cars.length)),
        h('h3', { class: 'leaf-name' }, loc(c.name, this.lang)), h('p', { class: 'leaf-blurb' }, loc(c.blurb, this.lang)),
        h('div', { class: 'gauges' }, this.gauge(t.speed, st.speed), this.gauge(t.accel, st.accel), this.gauge(t.grip, st.grip), this.gauge(t.drift, st.drift), this.gauge(t.weight, st.weight)),
        !open && h('span', { class: 'leaf-lock' }, t.locked)),
      h('div', { class: 'picker' },
        this.btn(h('i', { html: icon.prev, class: 'ico' }), () => this.cycle(-1), { cls: 'b-arrow', id: 'prev', aria: t.prevCar }),
        h('div', { class: 'chips', role: 'group', 'aria-label': t.paint }, ...c.colors.map((k, i) => h('button', {
          type: 'button', class: 'chip', 'data-id': `chip${i}`, 'aria-label': t.paintN(i + 1), 'aria-pressed': String(k.paint === this.sel.color), '--c': k.paint,
          onclick: () => { this.cb.sfx('click'); this.sel.color = k.paint; this.keepCar(); this.cb.previewCar(c.id, k.paint); this.render(); },
        }, h('i')))),
        this.btn(h('i', { html: icon.next, class: 'ico' }), () => this.cycle(1), { cls: 'b-arrow', id: 'next', aria: t.nextCar })),
      h('div', { class: 'order paper' },
        h('button', { type: 'button', class: 'order-t', 'data-id': 'table', 'aria-label': `${t.changeTable}: ${loc(d.name, this.lang)}`, onclick: () => { this.cb.sfx('back'); this.screen('track'); } },
          h('b', {}, d.time), h('span', {}, loc(d.name, this.lang)), h('small', {}, t.lapsN(d.laps))),
        this.seg<Mode>(t.mode, [['race', t.modeRace], ['time', t.modeTime]], this.sel.mode, (v) => { this.sel.mode = v; if (v === 'race') this.ghost = null; this.render(); }, 'mode'),
        time ? h('p', { class: 'order-n' }, g ? t.modeGhostNote(`${g.name || t.namePlaceholder}, ${fmt(g.time)}`) : t.modeTimeNote)
          : this.seg<number>(t.rivals, t.diff.map((n, i) => [i, n] as [number, string]), this.save.difficulty, (v) => { this.save.difficulty = v as 0 | 1 | 2; persist(this.save); this.render(); }, 'diff'),
        open ? this.btn([h('i', { html: windKey(), class: 'b-key' }), h('span', {}, t.start)], () => this.go(), { cls: 'b-red b-xl b-start', id: 'start', auto: true, aria: t.start, sfx: null })
          : h('button', { type: 'button', class: 'b b-xl b-start b-locked', 'data-id': 'start', 'data-auto': true, onclick: (e: Event) => { this.cb.sfx('locked'); this.pulse(e.currentTarget as HTMLElement, 'nope'); } },
            h('i', { html: icon.lock, class: 'ico' }), h('span', {}, t.needMedals(c.unlock, medalCount(this.save))))));
  }

  private go() {
    this.keepCar();
    const run = () => { this.cb.sfx('start'); this.cb.start({ track: this.sel.track, carId: this.car.id, color: this.sel.color, mode: this.sel.mode, difficulty: this.save.difficulty, ghost: this.sel.mode === 'time' ? this.ghost : null }); };
    if (this.save.seenHowTo) run();
    else this.openOverlay('how', () => { this.save.seenHowTo = true; persist(this.save); run(); });
  }

  private pauseScreen() {
    const t = this.t;
    return h('section', { class: 'pause' }, h('div', { class: 'pause-c paper' }, h('h2', { class: 'pause-t' }, t.pause),
      this.btn(t.resume, () => this.cb.resume(), { cls: 'b-red b-l', id: 'resume', auto: true }),
      this.btn(t.restart, () => this.cb.restart(), { cls: 'b-line', id: 'restart' }),
      this.btn(t.settings, () => this.openOverlay('settings'), { cls: 'b-line', id: 'settings' }),
      this.btn(t.howTo, () => this.openOverlay('how'), { cls: 'b-line', id: 'how' }),
      this.btn(t.quit, () => { this.cb.quit(); if (this.current !== 'title') this.screen('title'); }, { cls: 'b-line', id: 'quit', sfx: 'back' })));
  }

  private resultsScreen() {
    const t = this.t, r = this.data as RaceResult, d = this.track(r.track), time = r.mode === 'time', L = this.lang;
    const head = time ? (r.newBest ? t.timeBest : t.timeDone) : [t.won, t.second, t.third][r.rank - 1] ?? t.lost;
    const next = this.tracks[(this.tracks.indexOf(d) + 1) % this.tracks.length];
    const garage = () => { this.cb.quit(); this.screen('garage'); };
    const start = (track: TrackId) => { this.sel.track = track; this.lastPreview = track; this.go(); };
    const status = h('span', { class: 'share-s', 'aria-live': 'polite' }, t.shareHint);
    const rows = time
      ? h('dl', { class: 'slip-time' }, h('dt', {}, t.bestLap), h('dd', { class: 'slip-big' }, fmt(r.bestLap)), h('dt', {}, t.time), h('dd', {}, fmt(r.time)))
      : h('ol', { class: 'slip-list' }, ...r.standings.map((s, i) => h('li', { class: s.isPlayer ? 'me' : '', '--i': i }, h('b', {}, String(i + 1)), h('span', {}, s.name), h('i'), h('em', {}, fmt(s.time)))));
    const showStamp = time ? r.newBest : r.rank <= 3;
    return h('section', { class: 'results' },
      h('div', { class: 'slip' }, h('div', { class: 'slip-in' },
        h('div', { class: 'slip-h' }, h('span', {}, time ? t.resultTime : t.resultRace), h('span', {}, `${loc(d.name, L)}, ${d.time}`)),
        h('h2', { class: 'slip-t' }, head), rows,
        h('div', { class: 'slip-f' },
          !time && h('span', {}, t.bestLap, h('b', {}, fmt(r.bestLap)), r.newBest && h('u', {}, t.isNew)),
          r.beatGhost && h('span', { class: 'slip-g' }, r.beatGhost.delta < 0 ? t.beat(r.beatGhost.name, Math.abs(r.beatGhost.delta).toFixed(2)) : t.lostTo(r.beatGhost.name, r.beatGhost.delta.toFixed(2))),
          !time && h('span', { class: 'slip-m' }, r.medal ? this.medalsRow(r.medal) : null, r.medal ? t.medalsWon(r.medal) : t.noMedal)),
        showStamp && h('div', { class: 'slip-stamp', html: stamp(time ? d.time : t.place(r.rank), time ? `Small Hours ${loc(d.name, L)}` : `Small Hours ${d.time}`, r.rank === 2 && !time ? '#17213a' : '#c8381f') }))),
      h('nav', { class: 'results-a' },
        ...r.unlocked.map((id) => { const c = this.cars.find((x) => x.id === id)!; return h('button', { type: 'button', class: 'ticket', 'data-id': `new-${id}`, onclick: () => { this.cb.sfx('click'); this.sel.car = this.cars.indexOf(c); this.sel.color = c.colors[0].paint; this.keepCar(); garage(); } }, h('small', {}, t.unlocked), h('b', {}, loc(c.name, L)), h('i', { html: windKey() })); }),
        time ? h('div', { class: 'share' }, this.btn(t.share, () => void this.share(status, d, r), { cls: 'b-red b-l', id: 'share', auto: true }), status)
          : this.btn([h('span', {}, t.next), h('small', {}, `${next.time} ${loc(next.name, L)}`)], () => start(next.id), { cls: 'b-red b-l b-two', id: 'next', auto: r.rank <= 3, aria: t.next }),
        h('div', { class: 'results-r' },
          this.btn(time ? t.retryTime : t.retry, () => { this.cb.sfx('start'); this.cb.restart(); }, { id: 'retry', auto: !time && r.rank > 3, sfx: null }),
          this.btn(t.toGarage, garage, { id: 'garage', sfx: 'back' }))));
  }

  private async share(status: HTMLElement, d: TrackDef, r: RaceResult) {
    const t = this.t, url = await this.cb.share().catch(() => null);
    if (!url) { status.textContent = t.shareFail; return; }
    const text = t.shareText(fmt(r.bestLap), loc(d.name, this.lang));
    if (this.touchSeen && navigator.share) {
      try { await navigator.share({ title: 'SMALL HOURS', text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); status.textContent = t.copied; status.classList.add('ok'); } catch {
      const f = h('input', { class: 'share-u', readonly: true, value: url, 'aria-label': t.copyThis });
      status.replaceChildren(t.copyThis, f); f.focus(); f.select();
    }
  }

  // ---------------------------------------------------------------- overlays

  private openOverlay(kind: 'settings' | 'how', done?: () => void) {
    this.overlay = { kind, done, from: document.activeElement as HTMLElement };
    this.renderOverlay(true);
  }
  private closeOverlay(refocus = true) {
    if (!this.overlay) return;
    const o = this.overlay; this.overlay = null;
    this.over.hidden = true; this.over.replaceChildren(); this.box.inert = false;
    if (refocus) (o.from?.isConnected ? o.from : this.box.querySelector<HTMLElement>(`[data-id="${o.kind === 'how' ? 'how' : 'settings'}"],[data-auto]`))?.focus({ preventScroll: true });
  }
  private renderOverlay(enter = false) {
    const o = this.overlay; if (!o) return;
    const keep = this.over.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.id : undefined;
    const s = o.kind === 'settings' ? this.settingsSheet() : this.howSheet();
    if (enter) s.classList.add('enter');
    this.over.hidden = false; this.box.inert = true;
    this.over.replaceChildren(s);
    ((keep && s.querySelector<HTMLElement>(`[data-id="${keep}"]`)) || s.querySelector<HTMLElement>('[data-auto]'))?.focus({ preventScroll: true });
  }

  private set(p: Partial<Settings>) {
    const s = { ...this.save.settings, ...p };
    this.save.settings = s;
    persist(this.save);
    this.cb.settings(s);
    document.documentElement.lang = s.lang;
    this.syncTouch();
    if (p.lang) this.render();
    if (p.lang || p.quality || p.shake != null || p.touch) this.renderOverlay();
  }

  private slider(label: string, id: 'music' | 'sfx' | 'blur') {
    const out = h('output', {}, String(Math.round(this.save.settings[id] * 10)));
    const inp = h('input', { type: 'range', min: 0, max: 10, step: 1, value: Math.round(this.save.settings[id] * 10), 'data-id': id, 'aria-label': label });
    inp.addEventListener('input', () => { out.textContent = inp.value; this.set({ [id]: +inp.value / 10 }); if (id === 'sfx') this.cb.sfx('click'); });
    return h('label', { class: 'seg' }, h('span', { class: 'seg-l' }, label), h('span', { class: 'slide' }, inp, out));
  }

  private settingsSheet() {
    const t = this.t, s = this.save.settings;
    const name = h('input', { class: 'name', type: 'text', maxlength: 14, value: this.save.name, placeholder: t.namePlaceholder, 'data-id': 'name', 'aria-label': t.name, autocomplete: 'nickname', spellcheck: 'false' });
    name.addEventListener('input', () => { this.save.name = name.value.replace(/\s+/g, ' ').trimStart(); persist(this.save); });
    return h('section', { class: 'sheet sheet-set paper', role: 'dialog', 'aria-modal': 'true', 'aria-label': t.settings },
      h('header', { class: 'sheet-h' }, h('h2', {}, t.settings), this.btn(t.close, () => this.closeOverlay(), { cls: 'b-line', id: 'close', sfx: 'back', auto: true })),
      h('div', { class: 'sheet-b' },
        this.seg(t.quality, [['low', t.q.low], ['medium', t.q.medium], ['high', t.q.high]], s.quality, (v) => this.set({ quality: v }), 'q'),
        this.slider(t.blur, 'blur'), this.slider(t.music, 'music'), this.slider(t.sfx, 'sfx'),
        this.seg(t.shake, [[true, t.on], [false, t.off]], s.shake, (v) => this.set({ shake: v }), 'shake'),
        this.seg(t.touch, [['auto', t.touchAuto], ['on', t.on], ['off', t.off]], s.touch, (v) => this.set({ touch: v }), 'touch'),
        this.seg(t.language, [['en', 'English'], ['ru', 'Русский']], s.lang, (v) => this.set({ lang: v }), 'lang'),
        h('label', { class: 'seg' }, h('span', { class: 'seg-l' }, t.name), name)));
  }

  private howSheet() {
    const t = this.t, kind = this.touchOn ? 'touch' : this.padSeen ? 'pad' : 'keys';
    const fig = (svg: string, title: string, txt: string) => h('li', {}, h('div', { class: 'how-f', html: svg }), h('h3', {}, title), h('p', {}, txt));
    const list = kind === 'touch'
      ? [fig(how.touchSteer(), t.howSteer, t.howTouchSteer), fig(how.touchDrift(t.drift_btn), t.drift_btn, t.howTouchDrift), fig(how.touchBrake(t.brake_btn), t.brake_btn, t.howTouchBrake)]
      : kind === 'pad' ? [fig(how.padSteer(), t.howSteer, t.key.stick), fig(how.padGas(), t.howGas, 'RT, LT'), fig(how.padDrift(), t.drift, t.howDrift)]
        : [fig(how.keysSteer(), t.howSteer, `${t.key.arrows} ${t.key.or} A, D`), fig(how.keysGas(), t.howGas, `${t.key.arrows} ${t.key.or} W, S`), fig(how.keysDrift(t.key.space), t.drift, t.howDrift)];
    const done = () => { const f = this.overlay?.done; this.closeOverlay(); f?.(); };
    return h('section', { class: 'sheet sheet-how paper', role: 'dialog', 'aria-modal': 'true', 'aria-label': t.howTitle },
      h('header', { class: 'sheet-h' }, h('h2', {}, t.howTitle)), h('ol', { class: 'how' }, ...list),
      h('footer', { class: 'how-foot' }, h('p', {}, t.howLonger, kind === 'keys' && h('span', { class: 'how-keys' }, h('kbd', {}, 'R'), t.howReset, h('kbd', {}, 'Esc'), t.howPause)),
        this.btn(this.overlay?.done ? t.gotIt : t.close, done, { cls: 'b-red b-l', id: 'gotit', auto: true })));
  }

  // ---------------------------------------------------------------- race HUD

  private buildHud(d: { mode?: Mode; laps?: number; track?: TrackDef; ghost?: GhostData | null; race?: Race }) {
    const t = this.t, mode = d.mode ?? d.race?.mode ?? 'race', laps = d.laps ?? d.race?.laps ?? 3;
    const tile = () => h('span', { class: 'fl' }, '0');
    const digits = Array.from({ length: 5 }, tile);
    const segs = [0, 1, 2].map((i) => h('i', { class: `ms ms${i}` }, h('b')));
    const q = <E extends HTMLElement>(cls: string, ...k: Kid[]) => h('div', { class: cls }, ...k) as unknown as E;
    const pos = h('b', { class: 'pos-n' }, '1'), posOf = h('span', { class: 'pos-of' }), lap = h('b'), best = q('best'), speed = h('b', {}, '0'), boost = h('i', { class: 'boost' });
    const meter = q('meter', q('meter-s', speed, h('small', {}, t.speedUnit)), q('meter-b', ...segs), boost);
    const list = q('stand'), toast = q('toast'), drift = q('dtoast'), count = q('count'), wrong = q('wrong', h('span', {}, t.wrongWay)), hint = q('hint'), map = q('map');
    wrong.hidden = hint.hidden = true;
    const el = q('hud',
      q('hud-l', mode === 'race' ? q('pos', pos, posOf) : null, q('lapc', h('small', {}, t.lap), lap), list),
      q('hud-c', q('timer', digits[0], h('u', {}, ':'), digits[1], digits[2], h('u', {}, '.'), digits[3], digits[4]), best, toast),
      q('hud-r', map, this.btn(h('i', { html: icon.pause, class: 'ico' }), () => this.cb.pause(), { cls: 'b-pause', aria: t.pause, id: 'hud-pause' })),
      meter, drift, wrong, count, hint, this.touchPad());
    el.dataset.mode = mode;
    this.hudBox.replaceChildren(el);
    const id = d.track?.id ?? d.race?.def.id ?? this.sel.track;
    this.sel.track = id; this.lastPreview = id;
    this.h = { el, mode, laps, ghost: d.ghost ?? null, race: null, pos, posOf, lap, digits, best, speed, segs, meter, boost, map, dots: [], tx: (x) => x, ty: (z) => z, list, rows: [], toast, drift, count, wrong, hint, last: {}, bestLap: this.save.best[id] ?? 0 };
    if (d.race) this.bindRace(d.race);
    this.showBest();
  }

  private bindRace(race: Race) {
    const H = this.h!; H.race = race;
    const W = 200, HH = 118, m = mapInk(race.path, W, HH, 17); H.tx = m.tx; H.ty = m.ty;
    H.map.innerHTML = `<svg viewBox="-6 -20 212 144" aria-hidden="true"><path d="M8 0H78L92 -14H108L122 0H192L200 8V110L192 118H8L0 110V8Z" class="tag"/><circle cx="100" cy="-5" r="3.600" class="tag-h"/>
      <path d="${m.d}" class="ink-u"/><path d="${m.d}" class="ink"/><path d="${m.start}" class="ink-s"/>
      ${race.cars.map((c) => `<circle r="${c.isPlayer ? 6.5 : 4.4}" class="dot${c.isPlayer ? ' me' : c.isGhost ? ' gh' : ''}" ${c.isPlayer || c.isGhost ? '' : `style="fill:${c.color}"`}/>`).reverse().join('')}</svg>`;
    H.dots = [...H.map.querySelectorAll<SVGElement>('.dot')].reverse();
    if (H.mode === 'race') {
      H.rows = race.cars.filter((c) => !c.isGhost).map((c) => h('div', { class: `row${c.isPlayer ? ' me' : ''}` }, h('b', {}, ''), h('i', { '--c': c.color }), h('span', {}, c.name)));
      H.list.replaceChildren(...H.rows);
      H.posOf.textContent = `/${H.rows.length}`;
    }
  }

  private showBest() {
    const H = this.h!, t = this.t, g = H.ghost;
    H.best.replaceChildren(...(g && g.name && this.ghost ? [h('small', {}, g.name), h('b', {}, fmt(g.time))] : H.bestLap ? [h('small', {}, t.best), h('b', {}, fmt(H.bestLap))] : []));
  }

  hud(race: Race, _dt: number): void {
    const H = this.h; if (!H) return;
    if (H.race !== race) this.bindRace(race);
    const me = race.cars[0], L = H.last;
    const put = (k: string, v: unknown, f: () => void) => { if (L[k] !== v) { L[k] = v; f(); } };
    const lap = Math.min(H.laps, Math.max(1, me.lap));
    put('lap', lap, () => { H.lap.textContent = `${lap}/${H.laps}`; });
    // The race clock; in time trials it restarts every lap.
    const done = me.lapTimes.reduce((a, b) => a + b, 0);
    const clock = me.finished ? (H.mode === 'time' ? me.lapTimes.at(-1) ?? 0 : me.finishTime) : H.mode === 'time' ? race.time - done : race.time;
    const cs = Math.max(0, Math.min(59999, Math.floor(clock * 100))), s = `${Math.floor(cs / 6000)}${String(Math.floor(cs / 100) % 60).padStart(2, '0')}${String(cs % 100).padStart(2, '0')}`;
    for (let i = 0; i < 5; i++) put(`d${i}`, s[i], () => { H.digits[i].textContent = s[i]; });
    const sp = Math.round(Math.abs(me.speed) * 10);
    put('sp', sp, () => { H.speed.textContent = String(sp); });
    for (let i = 0; i < 3; i++) {
      const f = !me.drifting ? 0 : i < me.driftLevel ? 1 : i === me.driftLevel ? Math.round(me.driftCharge * 50) / 50 : 0;
      put(`m${i}`, f, () => { (H.segs[i].firstChild as HTMLElement).style.transform = `scaleX(${f})`; });
    }
    put('dr', me.drifting, () => H.meter.classList.toggle('on', me.drifting));
    const b = Math.round(me.boost * 40) / 40;
    put('b', b, () => { H.boost.style.transform = `scaleX(${b})`; });
    put('ww', me.wrongWay && !me.finished, () => { H.wrong.hidden = !(me.wrongWay && !me.finished); if (me.wrongWay) this.live.textContent = this.t.wrongWay; });
    for (let i = 0; i < H.dots.length; i++) { const c = race.cars[i]; if (c) H.dots[i].style.transform = `translate(${H.tx(c.x).toFixed(1)}px,${H.ty(c.z).toFixed(1)}px)`; }
    if (H.mode === 'race') {
      put('rank', me.rank, () => { H.pos.textContent = String(me.rank); if (L.rankSeen) this.pulse(H.pos, 'bump'); L.rankSeen = 1; });
      const small = innerHeight < 560 || innerWidth < 640, n = H.rows.length, first = small ? Math.max(1, Math.min(n - 2, me.rank - 1)) : 1, lastR = small ? first + 2 : n;
      race.cars.forEach((c, i) => {
        const row = H.rows[i]; if (!row) return;
        put(`r${i}`, c.rank * 100 + first * 10 + (small ? 1 : 0), () => {
          row.style.transform = `translateY(${(c.rank - first) * 100}%)`; row.classList.toggle('off', c.rank < first || c.rank > lastR);
          row.firstChild!.textContent = String(c.rank);
        });
      });
    }
  }

  onEvent(e: GameEvent, race: Race): void {
    const H = this.h; if (!H) return;
    const t = this.t;
    if (e.type === 'countdown') {
      H.count.innerHTML = ''; const s = e.n === 0 ? t.go : String(e.n);
      H.count.append(h('b', { class: e.n === 0 ? 'go' : '', 'data-t': s }, s));
      this.live.textContent = s;
      this.after('count', e.n === 0 ? 800 : 1100, () => { H.count.innerHTML = ''; });
      return;
    }
    if (!('car' in e) || e.car !== 0) return;
    if (e.type === 'lap') {
      const prev = H.bestLap, delta = prev ? e.time - prev : 0;
      if (!prev || e.time < prev) { H.bestLap = e.time; this.showBest(); }
      this.toast(fmt(e.time), prev ? fmtDelta(delta) : t.lapN(e.lap), !prev || delta < 0 ? 'good' : 'plain');
      if (H.mode === 'time') { H.list.prepend(h('div', { class: 'lapt' }, h('small', {}, t.lapN(e.lap)), h('b', {}, fmt(e.time)))); while (H.list.childElementCount > 3) H.list.lastElementChild!.remove(); }
    } else if (e.type === 'finalLap') this.after('final', 1300, () => this.toast(t.finalLap, '', 'red'));
    else if (e.type === 'finish') {
      clearTimeout(this.timers.final);
      H.count.replaceChildren(h('b', { class: 'go fin', 'data-t': t.finish }, t.finish));
      this.live.textContent = `${t.finish}. ${H.mode === 'race' ? t.place(e.rank) : fmt(e.time)}`;
      this.syncTouch(true);
    } else if (e.type === 'driftLevel') this.driftToast(t.driftLevels[e.level - 1], e.level);
    else if (e.type === 'boost' && e.source === 'start') this.driftToast(t.boostStart, 2);
    else if (e.type === 'boost' && e.source === 'draft') this.driftToast(t.draft, 1);
    else if (e.type === 'fall') this.toast(t.fell, '', 'plain');
    else if (e.type === 'rank' && race.time > 2) this.pulse(H.pos.parentElement!, e.to < e.from ? 'gain' : 'loss');
  }

  private after(k: string, ms: number, f: () => void) { clearTimeout(this.timers[k]); this.timers[k] = window.setTimeout(f, ms); }
  private pulse(el: HTMLElement, cls: string) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  private toast(a: string, b: string, kind: 'good' | 'plain' | 'red') {
    const H = this.h; if (!H) return;
    H.toast.replaceChildren(h('div', { class: `slipt ${kind}` }, h('b', {}, a), b ? h('span', {}, b) : null));
    this.live.textContent = `${a} ${b}`;
    this.after('toast', 2100, () => H.toast.replaceChildren());
  }
  private driftToast(a: string, lv: number) {
    const H = this.h; if (!H) return;
    H.drift.replaceChildren(h('b', { class: `lv${lv}` }, a));
    this.after('drift', 900, () => H.drift.replaceChildren());
  }
  private showRotateHint() {
    const H = this.h; if (!H || this.hinted || !this.touchOn || innerWidth >= innerHeight) return;
    this.hinted = true;
    H.hint.replaceChildren(h('i', { html: icon.phone }), h('span', {}, this.t.rotate)); H.hint.hidden = false;
    this.after('hint', 5000, () => { H.hint.hidden = true; });
  }

  // ---------------------------------------------------------------- touch driving

  private get touchOn() { const m = this.save.settings.touch; return m === 'on' || (m === 'auto' && this.touchSeen); }
  private syncTouch(release = false) {
    const on = this.touchOn, drive = on && this.current === 'race' && !release;
    this.el.dataset.touch = on ? 'on' : 'off';
    this.cb.touch(drive ? { throttle: 1, steer: 0, brake: 0, drift: false } : { throttle: 0, steer: 0, brake: 0, drift: false });
  }
  private touchPad() {
    const knob = h('i', { class: 'tk' }), rail = h('div', { class: 'tr' }, knob), zone = h('div', { class: 'tz', 'aria-hidden': 'true' }, rail);
    let id = -1, x0 = 0;
    const R = () => rail.offsetWidth * 0.36;
    const move = (e: PointerEvent) => { if (e.pointerId !== id) return; const r = R(), raw = (e.clientX - x0) / r; if (Math.abs(raw) > 1.15) x0 = e.clientX - Math.sign(raw) * 1.15 * r; const v = Math.max(-1, Math.min(1, raw)); knob.style.transform = `translateX(${v * r}px)`; this.cb.touch({ steer: Math.sign(v) * Math.pow(Math.abs(v), 1.25) }); };
    const up = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; knob.style.transform = ''; rail.style.transform = ''; zone.classList.remove('on'); this.cb.touch({ steer: 0 }); };
    zone.addEventListener('pointerdown', (e) => {
      if (id >= 0) return; id = e.pointerId; x0 = e.clientX; zone.setPointerCapture(id); zone.classList.add('on');
      const b = zone.getBoundingClientRect(), w = rail.offsetWidth / 2, dx = Math.max(w, Math.min(b.width - w, e.clientX - b.left)) - (rail.offsetLeft + w);
      rail.style.transform = `translate(${dx}px,0)`;
    });
    zone.addEventListener('pointermove', move); zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
    const hold = (cls: string, label: string, on: Partial<InputState>, off: Partial<InputState>) => {
      const b = h('button', { type: 'button', class: `tb ${cls}`, tabindex: -1 }, h('span', {}, label));
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); b.classList.add('on'); this.cb.touch(on); });
      const end = () => { b.classList.remove('on'); this.cb.touch(off); };
      b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end); b.addEventListener('contextmenu', (e) => e.preventDefault());
      return b;
    };
    return h('div', { class: 'tp' }, zone, hold('tb-brake', this.t.brake_btn, { brake: 1, throttle: 0 }, { brake: 0, throttle: 1 }), hold('tb-drift', this.t.drift_btn, { drift: true }, { drift: false }));
  }

  // ---------------------------------------------------------------- navigation

  private nav(m: 'keys' | 'pointer') { if (this.el.dataset.nav !== m) this.el.dataset.nav = m; }
  private onPointer = (e: PointerEvent) => {
    this.nav('pointer');
    const touch = e.pointerType === 'touch';
    if (touch !== this.touchSeen && (touch || e.pointerType === 'mouse')) { this.touchSeen = touch; if (touch || this.current !== 'race') this.syncTouch(); }
  };
  private scope(): HTMLElement { return this.overlay ? this.over : this.box; }

  private back() {
    if (this.overlay) { this.cb.sfx('back'); this.closeOverlay(); return; }
    if (this.current === 'race') this.cb.pause();
    else if (this.current === 'pause') { this.cb.sfx('back'); this.cb.resume(); }
    else if (this.current === 'track') { this.cb.sfx('back'); this.screen('title'); }
    else if (this.current === 'garage') { this.cb.sfx('back'); this.screen('track'); }
    else if (this.current === 'results') { this.cb.sfx('back'); this.cb.quit(); this.screen('garage'); }
  }

  private onKey = (e: KeyboardEvent) => {
    const a = document.activeElement as HTMLInputElement | null, typing = a?.tagName === 'INPUT' && a.type === 'text';
    if (e.code === 'Escape' || (e.code === 'KeyP' && !typing && (this.current === 'race' || this.current === 'pause'))) { if (!e.repeat) { e.preventDefault(); this.nav('keys'); this.back(); } return; }
    if (this.current === 'race' && !this.overlay) {
      if (this.touchSeen && /^(Arrow|Key[WASD]|Space)/.test(e.code)) { this.touchSeen = false; this.syncTouch(); }
      return;
    }
    if (typing && !/^(ArrowUp|ArrowDown)$/.test(e.code)) return;
    const dir = ({ ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd' } as Record<string, string>)[e.code];
    if (dir) {
      if (a?.tagName === 'INPUT' && a.type === 'range' && (dir === 'l' || dir === 'r')) { this.nav('keys'); return; }
      e.preventDefault(); this.move(dir);
    } else if (e.code === 'Tab') this.nav('keys');
    else if (this.current === 'garage' && !this.overlay && (e.code === 'KeyQ' || e.code === 'KeyE')) this.cycle(e.code === 'KeyQ' ? -1 : 1);
  };

  private move(dir: string) {
    this.nav('keys');
    const root = this.scope(), all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent && x.tabIndex >= 0);
    const cur = document.activeElement as HTMLElement;
    if (!all.length) return;
    if (!all.includes(cur)) { (root.querySelector<HTMLElement>('[data-auto]') ?? all[0]).focus({ preventScroll: true }); return; }
    const a = cur.getBoundingClientRect(), hz = dir === 'l' || dir === 'r', sg = dir === 'r' || dir === 'd' ? 1 : -1;
    let best: HTMLElement | null = null, bs = Infinity;
    for (const x of all) {
      if (x === cur) continue;
      const b = x.getBoundingClientRect();
      const main = hz ? (sg > 0 ? b.left - a.right : a.left - b.right) : sg > 0 ? b.top - a.bottom : a.top - b.bottom;
      if (main < -Math.min(hz ? a.width : a.height, hz ? b.width : b.height) * 0.5) continue;
      const cross = hz ? Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) : Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
      const off = hz ? Math.abs(a.top + a.bottom - b.top - b.bottom) / 2 : Math.abs(a.left + a.right - b.left - b.right) / 2;
      const score = Math.max(0, main) + cross * 3 + off * 0.25;
      if (score < bs) { bs = score; best = x; }
    }
    if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); this.cb.sfx('hover'); }
  }

  private pollPad() {
    if (!navigator.getGamepads) return;
    let p: Gamepad | null = null;
    try { p = navigator.getGamepads().find((g) => g?.connected) ?? null; } catch { return; }
    if (!p) return;
    const b = (i: number) => !!p!.buttons[i]?.pressed, ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
    const now: Record<string, boolean> = { a: b(0), b: b(1), lb: b(4), rb: b(5), start: b(9), l: b(14) || ax < -0.55, r: b(15) || ax > 0.55, u: b(12) || ay < -0.55, d: b(13) || ay > 0.55 };
    const hit = (k: string) => now[k] && !this.padPrev[k], any = Object.values(now).some(Boolean);
    if (any) { this.padSeen = true; if (this.touchSeen) { this.touchSeen = false; this.syncTouch(); } }
    const race = this.current === 'race' && !this.overlay;
    if (race) { if (hit('start')) this.cb.pause(); }
    else {
      if (any) this.nav('keys');
      const t = performance.now(), dir = ['l', 'r', 'u', 'd'].find((k) => now[k]);
      if (dir && (hit(dir) || t > this.padRepeat)) {
        this.padRepeat = t + (hit(dir) ? 380 : 130);
        const f = document.activeElement as HTMLInputElement;
        if (f?.type === 'range' && (dir === 'l' || dir === 'r')) { if (dir === 'r') f.stepUp(); else f.stepDown(); f.dispatchEvent(new Event('input')); } else this.move(dir);
      }
      if (hit('a')) { const f = document.activeElement as HTMLElement; if (this.scope().contains(f)) f.click(); else this.move('d'); }
      if (hit('b')) this.back();
      if (hit('start') && this.current === 'pause' && !this.overlay) this.cb.resume();
      if (this.current === 'garage' && !this.overlay) { if (hit('lb')) this.cycle(-1); if (hit('rb')) this.cycle(1); }
    }
    this.padPrev = now;
  }
}
