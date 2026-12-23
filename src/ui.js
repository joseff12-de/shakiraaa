// DOM layer: menu, HUD, results and both languages. Holds no game state, only renders what it is given.
import { LIVERIES } from './boat.js'

const icon = (d, box = 24) => `<svg viewBox="0 0 ${box} ${box}" aria-hidden="true">${d}</svg>`
export const ICONS = {
  carp: icon('<path d="M2 12c3-5 8-6.5 12-4.5 1.6.8 2.9 1.9 3.9 3.1L22 7.5c-.7 3-.7 6 0 9l-4.1-3.1c-1 1.2-2.3 2.3-3.9 3.1C10 18.5 5 17 2 12Z"/><circle cx="6.6" cy="11" r="1" fill="var(--ink)"/>'),
  buoy: icon('<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 6a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z"/><path d="M9.5 2.4h5v5.4h-5zM9.5 16.2h5v5.4h-5zM2.4 9.5h5.4v5H2.4zM16.2 9.5h5.4v5h-5.4z" fill="var(--red)"/>'),
  mine: icon('<circle cx="12" cy="12" r="6.5"/><path d="M11 1h2v5h-2zM11 18h2v5h-2zM1 11h5v2H1zM18 11h5v2h-5zM4 5.4 5.4 4l3 3L7 8.4zM15.6 17 17 15.6l3 3-1.4 1.4zM4 18.6l3-3L8.4 17l-3 3zM15.6 7l3-3L20 5.4l-3 3z"/>'),
  sound: icon('<path d="M3 9v6h4l6 5V4L7 9H3Zm13-1v8c1.8-.8 3-2.3 3-4s-1.2-3.2-3-4Z"/>'),
  muted: icon('<path d="M3 9v6h4l6 5V4L7 9H3Zm12.5 1 1.4-1.4L19 10.6l2.1-2L22.5 10l-2.1 2 2.1 2-1.4 1.4-2.1-2-2.1 2-1.4-1.4 2.1-2z"/>'),
  pause: icon('<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>'),
  boost: icon('<path d="m4 20 8-7 8 7v-5l-8-7-8 7zM4 12l8-7 8 7V7l-8-7-8 7z"/>'),
  lock: icon('<path d="M6 10V7a6 6 0 0 1 12 0v3h1v11H5V10Zm3 0h6V7a3 3 0 0 0-6 0Z"/>'),
}

const STRINGS = {
  ru: {
    title: 'Щука', tagline: 'Ты — наживка.', start: 'Завести мотор', loading: 'Прогреваем мотор', best: 'Рекорд', paint: 'Покрасить лодку',
    keys: '<kbd>A</kbd><kbd>D</kbd> или <kbd>←</kbd><kbd>→</kbd> рулить · <kbd>Пробел</kbd> газ · <kbd>P</kbd> пауза · <kbd>M</kbd> звук', touch: 'Веди пальцем — лодка пойдёт следом',
    pause: 'Перекур', resume: 'Поехали', quit: 'На берег', eaten: ['Съела', 'Не жуя', 'И лодку тоже', 'Клюнуло'], wrecked: ['Приплыли', 'Дно пробито', 'Хорошо сидели'],
    again: 'Ещё раз', share: 'Похвастаться', copied: 'Скопировано', distance: 'Проплыл', carps: 'Карасей', caught: 'Поймал щук', record: 'Новый рекорд!', metres: 'м', kg: 'кг', boost: 'Газ',
    near: 'Впритирку', dodge: 'Увернулся', jump: 'Перелетел', trophy: 'Поймана!', next: 'Эту звали Маша. А вот мама.', bite: 'Укусила!', boom: 'Мина!', heal: 'Живём', fuel: 'Бензин',
    hintSteer: 'Рули между камней, собирай карасей', hintBoost: 'Газ удваивает очки. Бензин — в канистрах', hintRing: 'Кольцо — сюда ударит щука. Подведи его к мине…', hintLock: '…и уходи в сторону!', hintAgain: 'Ещё две мины — и щука твоя',
    boast: (d, n) => n ? `Поймал щук: ${n}. Проплыл ${d} м. А тебя съедят раньше.` : `Щука съела меня на ${d}-м метре. Продержишься дольше?`,
  },
  en: {
    title: 'Pike', tagline: 'You are the bait.', start: 'Start the motor', loading: 'Warming up', best: 'Best', paint: 'Paint the boat',
    keys: '<kbd>A</kbd><kbd>D</kbd> or <kbd>←</kbd><kbd>→</kbd> steer · <kbd>Space</kbd> boost · <kbd>P</kbd> pause · <kbd>M</kbd> sound', touch: 'Drag anywhere to steer',
    pause: 'Smoke break', resume: 'Go on', quit: 'Back ashore', eaten: ['Swallowed', 'Whole', 'Boat and all', 'Got a bite'], wrecked: ['Wrecked', 'Sprung a leak', 'End of the line'],
    again: 'Again', share: 'Brag', copied: 'Copied', distance: 'Distance', carps: 'Carp', caught: 'Pikes caught', record: 'New record!', metres: 'm', kg: 'kg', boost: 'Boost',
    near: 'Close shave', dodge: 'Dodged', jump: 'Cleared it', trophy: 'Caught!', next: 'That was the daughter. Meet mum.', bite: 'Bitten!', boom: 'Mine!', heal: 'Patched up', fuel: 'Fuel',
    hintSteer: 'Steer between the rocks, grab the carp', hintBoost: 'Boost doubles your score. Fuel is in the canisters', hintRing: 'The pike strikes inside the ring. Drag it onto the mine…', hintLock: '…and get out of there!', hintAgain: 'Two more mines and she is yours',
    boast: (d, n) => n ? `Caught ${n} giant pike over ${d} m. You will be lunch sooner.` : `A giant pike ate me at ${d} m. Can you last longer?`,
  },
}

const $ = id => document.getElementById(id)
const number = n => Math.floor(n).toString().replace(/\B(?=(\d{3})+$)/g, ' ')

export class UI {
  constructor(handlers) {
    this.on = handlers
    this.touch = matchMedia('(pointer: coarse)').matches
    document.body.classList.toggle('touch', this.touch)
    for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = ICONS[el.dataset.icon]
    for (const el of document.querySelectorAll('[data-do]')) el.addEventListener('click', () => this.on[el.dataset.do]())
    $('lives').innerHTML = ICONS.buoy.repeat(3)
    $('hunter').querySelector('i').innerHTML = ICONS.mine.repeat(3)
    this.cache = {}
  }

  translate(lang) {
    this.t = STRINGS[lang]
    document.documentElement.lang = lang
    document.title = lang === 'ru' ? 'Щука. Ты — наживка' : 'Pike. You are the bait'
    for (const el of document.querySelectorAll('[data-t]')) el.innerHTML = this.t[el.dataset.t]
    for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', this.t[el.dataset.label])
    $('lang').textContent = lang === 'ru' ? 'EN' : 'RU'
    $('help').innerHTML = this.touch ? this.t.touch : this.t.keys
  }

  screen(name) { document.body.dataset.screen = name }
  progress(k) { $('bar').style.transform = `scaleX(${k})` }
  sound(muted) { $('sound').innerHTML = muted ? ICONS.muted : ICONS.sound }

  menu({ best, carps, owned, livery }) {
    $('best').hidden = !best
    $('best').lastElementChild.textContent = number(best)
    $('purse').lastElementChild.textContent = number(carps)
    $('paints').replaceChildren(...LIVERIES.map(l => {
      const b = document.createElement('button'), mine = owned.includes(l.id)
      b.style.setProperty('--paint', l.color)
      b.ariaPressed = l.id === livery
      b.disabled = !mine && carps < l.price
      b.ariaLabel = `${this.t.paint}: ${l.id}${mine ? '' : `, ${l.price}`}`
      b.innerHTML = mine ? '' : `<small>${ICONS.carp}${l.price}</small>`
      b.onclick = () => this.on.paint(l)
      return b
    }))
  }

  /** Writes only what changed since the last frame. */
  hud(state) {
    const { cache } = this, put = (key, value, write) => { if (cache[key] !== value) write(cache[key] = value, key) }
    put('score', number(state.score), v => { $('score').textContent = v })
    put('combo', state.combo, v => { $('combo').textContent = `×${v}`; $('combo').dataset.level = v })
    put('carps', state.carps, v => { $('catch').lastElementChild.textContent = v })
    put('health', state.health, v => [...$('lives').children].forEach((el, i) => el.classList.toggle('lost', i >= v)))
    put('pike', state.pike, v => [...$('hunter').querySelector('i').children].forEach((el, i) => el.classList.toggle('lost', i >= v)))
    put('weight', `${number(state.weight)} ${this.t.kg}`, v => { $('hunter').querySelector('b').textContent = v })
    put('fuel', Math.round(state.fuel), v => { $('fuel').style.setProperty('--fuel', v / 100); $('fuel').classList.toggle('low', v < 15) })
    $('hunter').classList.toggle('gone', !state.hunted)
  }

  /** Short shout in the middle of the screen. */
  shout(key, extra = '', tone = '') {
    const el = document.createElement('p')
    el.className = tone
    el.textContent = `${this.t[key]}${extra}`
    el.onanimationend = () => el.remove()
    $('shouts').append(el)
    while ($('shouts').childElementCount > 2) $('shouts').firstChild.remove()
  }

  hint(key) {
    if (key) $('hint').textContent = this.t[key]
    $('hint').classList.toggle('on', !!key)
  }

  results({ eaten, metres, carps, caught, score, record, best }) {
    const list = this.t[eaten ? 'eaten' : 'wrecked']
    $('verdict').textContent = list[Math.random() * list.length | 0]
    $('total').textContent = number(score)
    $('newbest').textContent = record ? this.t.record : `${this.t.best} ${number(best)}`
    $('newbest').classList.toggle('record', record)
    $('ledger').innerHTML = [[this.t.distance, `${number(metres)} ${this.t.metres}`], [this.t.carps, carps], [this.t.caught, caught]].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')
  }

  async share(metres, caught) {
    const text = this.t.boast(Math.floor(metres), caught), url = location.href
    if (navigator.share) return navigator.share({ title: document.title, text, url }).catch(() => {})
    await navigator.clipboard.writeText(`${text} ${url}`)
    const el = document.querySelector('[data-do=share]')
    el.textContent = this.t.copied
    setTimeout(() => { el.textContent = this.t.share }, 1600)
  }
}
