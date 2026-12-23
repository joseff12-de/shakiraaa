import type { L10n } from '../types';

export type Lang = 'en' | 'ru';

const en = {
  tagline: 'Toy car racing while the house sleeps',
  play: 'Race', timeTrial: 'Time trial', settings: 'Settings', language: 'Language', howTo: 'How to drive',
  back: 'Back', close: 'Close',
  pickTable: 'Pick a table', pickTableTime: 'Pick a table to time', lapsN: (n: number) => `${n} laps`, bestLap: 'Best lap', noBest: 'no lap yet',
  medalsOf: (n: number, m: number) => `Medals: ${n} of ${m}`,
  garage: 'Garage', speed: 'Top speed', accel: 'Pick-up', grip: 'Grip', drift: 'Drift', weight: 'Weight',
  prevCar: 'Previous car', nextCar: 'Next car', carOf: (i: number, n: number) => `No. ${i} of ${n}`,
  paint: 'Paint', paintN: (i: number) => `Paint ${i}`,
  locked: 'Locked', needMedals: (n: number, have: number) => `Opens at ${n} medals. You have ${have}.`,
  mode: 'Mode', modeRace: 'Race', modeTime: 'Time trial', rivals: 'Rivals', diff: ['Drowsy', 'Awake', 'Wired'],
  modeTimeNote: 'You against your best lap', modeGhostNote: (n: string) => `You against ${n}`,
  start: 'Start', changeTable: 'Change table',
  lap: 'Lap', pos: 'Place', best: 'Best', time: 'Time', ghost: 'Ghost', speedUnit: 'cm/s',
  go: 'Go!', finalLap: 'Final lap', wrongWay: 'Wrong way', lapN: (n: number) => `Lap ${n}`, newBest: 'Best lap', isNew: 'new',
  driftLevels: ['Nice slide', 'Big slide', 'Full spring'], boostStart: 'Perfect start', draft: 'Slipstream', fell: 'Off the table',
  up: 'Up a place', finish: 'Finish',
  pause: 'Paused', resume: 'Resume', restart: 'Start over', quit: 'Leave race',
  quality: 'Picture', q: { low: 'Fast', medium: 'Balanced', high: 'Finest' }, blur: 'Background blur', music: 'Music', sfx: 'Sounds', shake: 'Camera shake', on: 'On', off: 'Off',
  touch: 'Touch controls', touchAuto: 'Auto', name: 'Your name', namePlaceholder: 'Racer',
  resultRace: 'Race slip', resultTime: 'Time slip', table: 'Table', place: (n: number) => (['', '1st', '2nd', '3rd'][n] ?? `${n}th`),
  won: 'First, and nobody woke up', second: 'Second, by half a bumper', third: 'Third, with all four wheels', lost: 'The night is not over yet',
  timeDone: 'Lap recorded', timeBest: 'New best lap',
  beat: (n: string, d: string) => `Beat ${n} by ${d}`, lostTo: (n: string, d: string) => `${n} was ${d} faster`,
  unlocked: 'New in the garage', medalsWon: (n: number) => (n === 1 ? '1 medal' : `${n} medals`), noMedal: 'Top three win medals',
  next: 'Next table', retry: 'Race again', retryTime: 'Try again', toGarage: 'Garage',
  share: 'Share challenge', shareHint: 'Your friend gets a link with your ghost', copied: 'Link copied', shareText: (t: string, tr: string) => `I did ${tr} in ${t}. Race my ghost:`,
  shareFail: 'Finish a lap first', copyThis: 'Copy this link',
  challengeFrom: (n: string) => `Challenge from ${n}`, challengeBody: (t: string, tr: string) => `${tr}, one lap in ${t}`, accept: 'Race the ghost', dismiss: 'Not now',
  loading: 'Winding up', loadingDone: 'Fully wound',
  howTitle: 'Before you drive', gotIt: 'Drive',
  howSteer: 'Steer', howGas: 'Throttle and brake', howDrift: 'Hold in a corner to slide. Let go for a burst of speed.', howReset: 'Put the car back on the road', howPause: 'Pause',
  howTouchSteer: 'Slide your left thumb to steer. The throttle is automatic.', howTouchDrift: 'Hold Drift in a corner. Let go for a burst of speed.', howTouchBrake: 'Brake for the tight turns.',
  howLonger: 'The longer the slide, the stronger the burst.',
  rotate: 'Turn the phone sideways for a wider view', drift_btn: 'Drift', brake_btn: 'Brake',
  key: { arrows: 'arrows', space: 'Space', or: 'or', stick: 'left stick' },
};
export type Dict = typeof en;

const ru: Dict = {
  tagline: 'Игрушечные гонки, пока все спят',
  play: 'Гонка', timeTrial: 'На время', settings: 'Настройки', language: 'Язык', howTo: 'Как ездить',
  back: 'Назад', close: 'Закрыть',
  pickTable: 'Выберите стол', pickTableTime: 'Стол для заезда', lapsN: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'круг' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'круга' : 'кругов'}`, bestLap: 'Лучший круг', noBest: 'ещё не ездили',
  medalsOf: (n, m) => `Медали: ${n} из ${m}`,
  garage: 'Гараж', speed: 'Скорость', accel: 'Разгон', grip: 'Сцепление', drift: 'Занос', weight: 'Вес',
  prevCar: 'Предыдущая машинка', nextCar: 'Следующая машинка', carOf: (i, n) => `№ ${i} из ${n}`,
  paint: 'Краска', paintN: (i) => `Краска ${i}`,
  locked: 'Закрыто', needMedals: (n, have) => `Откроется за ${n} ${n >= 2 && n <= 4 ? 'медали' : 'медалей'}. У вас ${have}.`,
  mode: 'Режим', modeRace: 'Гонка', modeTime: 'На время', rivals: 'Соперники', diff: ['Сонные', 'Бодрые', 'Злые'],
  modeTimeNote: 'Вы против своего лучшего круга', modeGhostNote: (n) => `Соперник: ${n}`,
  start: 'Старт', changeTable: 'Другой стол',
  lap: 'Круг', pos: 'Место', best: 'Лучший', time: 'Время', ghost: 'Призрак', speedUnit: 'см/с',
  go: 'Марш!', finalLap: 'Последний круг', wrongWay: 'Не в ту сторону', lapN: (n) => `Круг ${n}`, newBest: 'Лучший круг', isNew: 'новый',
  driftLevels: ['Хороший занос', 'Мощный занос', 'Пружина до упора'], boostStart: 'Отличный старт', draft: 'В хвосте', fell: 'Упали со стола',
  up: 'Обгон', finish: 'Финиш',
  pause: 'Пауза', resume: 'Продолжить', restart: 'Начать заново', quit: 'Выйти из гонки',
  quality: 'Графика', q: { low: 'Быстрая', medium: 'Средняя', high: 'Лучшая' }, blur: 'Размытие фона', music: 'Музыка', sfx: 'Звуки', shake: 'Тряска камеры', on: 'Вкл.', off: 'Выкл.',
  touch: 'Кнопки на экране', touchAuto: 'Авто', name: 'Ваше имя', namePlaceholder: 'Гонщик',
  resultRace: 'Протокол гонки', resultTime: 'Протокол заезда', table: 'Стол', place: (n) => `${n}-е`,
  won: 'Первое место, и никто не проснулся', second: 'Второе место, не хватило полбампера', third: 'Третье место, и все колёса целы', lost: 'Ночь ещё не кончилась',
  timeDone: 'Круг записан', timeBest: 'Новый лучший круг',
  beat: (n, d) => `${n} позади на ${d}`, lostTo: (n, d) => `${n} быстрее на ${d}`,
  unlocked: 'Новое в гараже', medalsWon: (n) => (n === 1 ? '1 медаль' : `${n} медали`), noMedal: 'Медали дают за первые три места',
  next: 'Следующий стол', retry: 'Ещё раз', retryTime: 'Ещё раз', toGarage: 'В гараж',
  share: 'Бросить вызов', shareHint: 'Друг получит ссылку с вашим призраком', copied: 'Ссылка скопирована', shareText: (t, tr) => `${tr}: мой круг ${t}. Догони моего призрака:`,
  shareFail: 'Сначала проедьте круг', copyThis: 'Скопируйте ссылку',
  challengeFrom: (n) => `${n} бросает вам вызов`, challengeBody: (t, tr) => `${tr}, круг за ${t}`, accept: 'Принять вызов', dismiss: 'Не сейчас',
  loading: 'Заводим пружину', loadingDone: 'Завели до упора',
  howTitle: 'Перед заездом', gotIt: 'Поехали',
  howSteer: 'Руль', howGas: 'Газ и тормоз', howDrift: 'Держите в повороте, чтобы пустить машинку боком. Отпустите, и она рванёт вперёд.', howReset: 'Вернуть машинку на трассу', howPause: 'Пауза',
  howTouchSteer: 'Рулите левым большим пальцем. Газ нажимается сам.', howTouchDrift: 'Держите «Занос» в повороте. Отпустите, и машинка рванёт вперёд.', howTouchBrake: 'Перед крутым поворотом притормозите.',
  howLonger: 'Чем дольше занос, тем сильнее рывок.',
  rotate: 'Поверните телефон боком, так видно больше', drift_btn: 'Занос', brake_btn: 'Тормоз',
  key: { arrows: 'стрелки', space: 'Пробел', or: 'или', stick: 'левый стик' },
};

export const DICT: Record<Lang, Dict> = { en, ru };
export const loc = (l: L10n, lang: Lang) => l[lang];

/** 83.456 -> "1:23.46", 24.3 -> "24.30" */
export function fmt(t: number, digits = 2): string {
  if (!isFinite(t) || t <= 0) return '–';
  const k = 10 ** digits, c = Math.round(t * k), m = Math.floor(c / (60 * k)), s = (c - m * 60 * k) / k;
  return m ? `${m}:${s.toFixed(digits).padStart(3 + digits, '0')}` : s.toFixed(digits);
}
export const fmtDelta = (d: number) => `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;
