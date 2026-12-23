import type { CarSpec, SaveData } from '../types';

const KEY = 'small-hours/save-1';

const media = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;

export function defaultSave(): SaveData {
  const ru = typeof navigator !== 'undefined' && /^(ru|be|kk)\b/i.test(navigator.language || '');
  const coarse = media('(pointer: coarse)');
  return {
    medals: {}, best: {}, ghosts: {}, car: 'cigar', color: '#b3170f', name: '', difficulty: 1, seenHowTo: false,
    settings: { quality: coarse ? 'medium' : 'high', music: 0.7, sfx: 0.9, blur: 0.2, shake: !media('(prefers-reduced-motion: reduce)'), lang: ru ? 'ru' : 'en', touch: 'auto' },
  };
}

const obj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const oneOf = <T>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const unit = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(1, Math.max(0, v)) : d);

export function loadSave(): SaveData {
  const d = defaultSave();
  let raw: unknown;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { raw = null; }
  if (!obj(raw)) return d;
  const s = obj(raw.settings) ? raw.settings : {};
  const map = <T>(v: unknown, ok: (x: any) => boolean): Record<string, T> => (obj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => ok(x))) as Record<string, T> : {});
  return {
    medals: map(raw.medals, (x) => [0, 1, 2, 3].includes(x)),
    best: map(raw.best, (x) => typeof x === 'number' && x > 0 && isFinite(x)),
    ghosts: map(raw.ghosts, (x) => typeof x === 'string'),
    car: typeof raw.car === 'string' ? raw.car : d.car,
    color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : d.color,
    name: typeof raw.name === 'string' ? raw.name.slice(0, 14) : '',
    difficulty: oneOf(raw.difficulty, [0, 1, 2] as const, d.difficulty),
    seenHowTo: raw.seenHowTo === true,
    settings: {
      quality: oneOf(s.quality, ['low', 'medium', 'high'] as const, d.settings.quality),
      music: unit(s.music, d.settings.music), sfx: unit(s.sfx, d.settings.sfx), blur: unit(s.blur, d.settings.blur),
      shake: typeof s.shake === 'boolean' ? s.shake : d.settings.shake,
      lang: oneOf(s.lang, ['en', 'ru'] as const, d.settings.lang),
      touch: oneOf(s.touch, ['auto', 'on', 'off'] as const, d.settings.touch),
    },
  };
}

export function persist(save: SaveData): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode or full storage: play on without saving */ }
}

/** Medals a race finish is worth: win 3, second 2, third 1. */
export const medalFor = (rank: number): 0 | 1 | 2 | 3 => (rank >= 1 && rank <= 3 ? ((4 - rank) as 1 | 2 | 3) : 0);
/** Total medals across tables (max 9); compared with CarSpec.unlock. */
export const medalCount = (save: SaveData) => Object.values(save.medals).reduce<number>((a, b) => a + b, 0);
export const isUnlocked = (car: CarSpec, save: SaveData) => medalCount(save) >= car.unlock;
