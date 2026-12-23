import type { CarSpec } from '../types';

export const CARS: CarSpec[] = [
  { id: 'cigar', file: 'cigar.glb', name: { en: 'Cigar', ru: 'Сигара' }, blurb: { en: 'Tin grand-prix racer. Wound tight since 1936.', ru: 'Жестяной гоночный болид. Заведён с 1936 года.' },
    stats: { speed: 0.7, accel: 0.6, grip: 0.65, drift: 0.6, weight: 0.35 }, unlock: 0,
    colors: [{ id: 'red', paint: '#b3170f' }, { id: 'green', paint: '#0f4a2c' }, { id: 'blue', paint: '#12386b' }, { id: 'silver', paint: '#a9adb0' }] },
  { id: 'loaf', file: 'loaf.glb', name: { en: 'Loaf', ru: 'Буханка' }, blurb: { en: 'A little van that refuses to be overtaken politely.', ru: 'Маленький фургон, который не уступает дорогу из вежливости.' },
    stats: { speed: 0.5, accel: 0.75, grip: 0.7, drift: 0.45, weight: 0.85 }, unlock: 0,
    colors: [{ id: 'sage', paint: '#6f8a72' }, { id: 'cream', paint: '#d8c49a' }, { id: 'orange', paint: '#c8541b' }, { id: 'sky', paint: '#5d8fae' }] },
  { id: 'brute', file: 'brute.glb', name: { en: 'Brute', ru: 'Бугай' }, blurb: { en: 'Hot-rod pickup. Mostly engine.', ru: 'Хот-род-пикап. В основном мотор.' },
    stats: { speed: 0.8, accel: 0.85, grip: 0.4, drift: 0.8, weight: 0.7 }, unlock: 2,
    colors: [{ id: 'mustard', paint: '#d39a17' }, { id: 'black', paint: '#15161a' }, { id: 'oxblood', paint: '#5e1316' }, { id: 'teal', paint: '#176063' }] },
  { id: 'kopek', file: 'kopek.glb', name: { en: 'Kopek', ru: 'Копейка' }, blurb: { en: 'Boxy sedan with a loaded roof rack. Goes sideways to work.', ru: 'Угловатый седан с багажником на крыше. На дачу — только боком.' },
    stats: { speed: 0.6, accel: 0.6, grip: 0.45, drift: 1.0, weight: 0.5 }, unlock: 3,
    colors: [{ id: 'cherry', paint: '#8e1420' }, { id: 'ivory', paint: '#d9d2bd' }, { id: 'navy', paint: '#1c2c4c' }, { id: 'olive', paint: '#5f6434' }] },
  { id: 'comet', file: 'comet.glb', name: { en: 'Comet', ru: 'Комета' }, blurb: { en: 'Streamlined record-breaker with a tail fin.', ru: 'Обтекаемый рекордсмен с хвостовым килем.' },
    stats: { speed: 1.0, accel: 0.45, grip: 0.6, drift: 0.55, weight: 0.45 }, unlock: 5,
    colors: [{ id: 'sky', paint: '#3f86b5' }, { id: 'pearl', paint: '#dcd6c8' }, { id: 'red', paint: '#a81616' }, { id: 'graphite', paint: '#2b2f36' }] },
  { id: 'heirloom', file: 'heirloom.glb', name: { en: 'Heirloom', ru: 'Реликвия' }, blurb: { en: 'The one kept in velvet. Until tonight.', ru: 'Та самая, что хранилась в бархате. До этой ночи.' },
    stats: { speed: 0.9, accel: 0.8, grip: 0.8, drift: 0.75, weight: 0.6 }, unlock: 8,
    colors: [{ id: 'original', paint: '#ffffff' }] },
];
