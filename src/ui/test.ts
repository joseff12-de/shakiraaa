/** Dev page: ui-test.html?screen=…&lang=ru&touch=on. Fake data only; nothing here ships. */
import { UI, type ScreenName } from './ui';
import { defaultSave } from './storage';
import { CARS } from '../data/cars';
import { createPath } from '../sim/path';
import workbench from '../data/tracks/workbench.json';
import kitchen from '../data/tracks/kitchen.json';
import study from '../data/tracks/study.json';
import type { CarState, Race, RaceResult, TrackDef } from '../types';

const q = new URLSearchParams(location.search), scr = q.get('screen') ?? 'title';
const T = [workbench, kitchen, study] as unknown as TrackDef[], ru = q.get('lang') === 'ru';
const save = defaultSave();
save.settings.lang = ru ? 'ru' : 'en'; save.settings.touch = (q.get('touch') as 'on') ?? 'auto';
save.medals = { workbench: 3, kitchen: 1 }; save.best = { workbench: 22.84, kitchen: 26.07 }; save.seenHowTo = !q.has('first');
const say = (k: string) => (...a: unknown[]) => { (window as any).__calls = [...((window as any).__calls ?? []), k]; console.log(k, ...a); };
const mode = (q.get('mode') as 'race' | 'time') ?? 'race', track = T[+(q.get('t') ?? 1)];
const path = createPath(track), names = ru ? ['Вы', 'Гайка', 'Шайба', 'Пружина', 'Заклёпка', 'Напёрсток'] : ['You', 'Cog', 'Washer', 'Spring', 'Rivet', 'Thimble'];
const ghost = { track: 'kitchen' as const, carId: 'loaf', color: '#6f8a72', name: ru ? 'Маша' : 'Masha', time: 24.31, hz: 10, data: new Float32Array(4) };
let clock = 0;
const cars = names.slice(0, mode === 'time' ? 1 : 6).map((name, i) => ({ index: i, carId: CARS[i].id, color: CARS[i].colors[0].paint, isPlayer: !i, isGhost: false, name, x: 0, z: 0, speed: 0, lap: 2, rank: 1, drifting: false, driftLevel: 0, driftCharge: 0, boost: 0, lapTimes: [24.9], wrongWay: false, finished: false, finishTime: 0 }) as unknown as CarState);
const race = { def: track, path, mode, laps: 3, cars, debris: [], phase: 'running', get time() { return clock; } } as unknown as Race;
const ui = new UI(document.getElementById('ui')!, T, CARS, save, {
  start: (o) => { say('start')(o); ui.screen('race', { mode: o.mode, laps: 3, track, race }); }, pause: () => { say('pause')(); ui.screen('pause'); }, resume: () => { say('resume')(); ui.screen('race', { resume: true }); },
  restart: say('restart'), quit: () => { say('quit')(); ui.screen('title'); }, previewCar: say('previewCar'), previewTrack: say('previewTrack'), settings: say('settings'), sfx: () => {}, share: async () => 'https://example.org/#g=abc', touch: (i) => { (window as any).__touch = { ...((window as any).__touch ?? {}), ...i }; },
});
const res: RaceResult = { track: track.id, mode, rank: +(q.get('rank') ?? 1), time: 76.42, bestLap: 24.31, newBest: true, medal: 3, unlocked: q.has('unlock') ? ['kopek'] : [], beatGhost: mode === 'time' ? { name: ghost.name, delta: -0.42 } : undefined,
  standings: names.map((name, i) => ({ name, carId: CARS[i].id, time: i === 5 ? Infinity : 76.42 + i * 1.37, isPlayer: i === +(q.get('rank') ?? 1) - 1 })).map((s, _i, all) => ({ ...s, name: s.isPlayer ? names[0] : s.name === names[0] ? names[all.findIndex((x) => x.isPlayer)] : s.name })) };
if (res.rank > 3) res.medal = 0;
if (scr === 'settings') { ui.screen('title'); (document.querySelector('[data-id=settings]') as HTMLElement).click(); }
else if (scr === 'how') { ui.screen('title'); (document.querySelector('[data-id=how]') as HTMLElement).click(); }
else if (scr === 'challenge') { ui.screen('title'); ui.challenge(ghost); }
else if (scr === 'locked') { ui.screen('garage'); for (let i = 0; i < 4; i++) (document.querySelector('[data-id=next]') as HTMLElement).click(); }
else if (scr === 'loading') { ui.screen('loading'); ui.loading(0.64); }
else if (scr === 'race' || scr === 'count' || scr === 'wrong') {
  ui.screen('race', { mode, laps: 3, track, race, ghost: mode === 'time' ? ghost : null });
  clock = 38.27;
  const tick = () => {
    clock += 1 / 60;
    cars.forEach((c, i) => { const s = clock * 3.2 - i * 2.4 + 5, p = path.at(s % path.length); c.x = p.x; c.z = p.z; c.speed = 4.6; c.rank = i === 0 ? 3 : i < 3 ? i : i + 1; });
    const me = cars[0]; me.drifting = true; me.driftLevel = 1; me.driftCharge = 0.6; me.boost = 0.5; me.wrongWay = scr === 'wrong';
    ui.hud(race, 1 / 60);
  };
  setInterval(tick, 100); tick();
  if (scr === 'count') ui.onEvent({ type: 'countdown', n: +(q.get('n') ?? 2) as 2 }, race);
  else setInterval(() => { ui.onEvent({ type: 'lap', car: 0, lap: 1, time: 25.61, best: false }, race); ui.onEvent({ type: 'driftLevel', car: 0, level: 2 }, race); }, 700);
} else ui.screen(scr as ScreenName, scr === 'results' ? res : undefined);
(window as any).__ui = ui;
