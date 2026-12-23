// Everything audible is synthesised with WebAudio: outboard, water, impacts and a small folk-surf band.
const midi = n => 440 * 2 ** ((n - 69) / 12)

// A minor with a raised seventh. One string per bar, eighth notes; "." holds, "-" rests.
const LEAD = [
  'A4 . C5 E5 . D5 C5 B4', 'C5 . B4 A4 . . - E4', 'A4 . C5 E5 . F5 E5 D5', 'E5 . . . - E5 E5 E5',
  'F5 . E5 D5 . C5 D5 .', 'E5 . D5 C5 . B4 C5 .', 'D5 . C5 B4 . A4 G#4 .', 'A4 . . . - - E4 G#4',
].map(bar => bar.split(' '))
const CHORDS = ['A2 C3 E3', 'A2 C3 E3', 'D2 F3 A3', 'E2 G#3 B3', 'D2 F3 A3', 'A2 C3 E3', 'E2 G#3 B3', 'A2 C3 E3'].map(c => c.split(' '))
const STEP = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 }
const pitch = name => midi(STEP[name.slice(0, -1)] + 12 * (+name.at(-1) + 1))

export class Audio {
  muted = false
  intensity = 0

  /** Must be called from a user gesture. */
  start(context = new AudioContext()) {
    if (this.ctx) return this.ctx.resume?.()
    const ctx = this.ctx = context
    this.master = ctx.createGain()
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -14
    limiter.ratio.value = 5
    this.master.connect(limiter).connect(ctx.destination)
    this.master.gain.value = this.muted ? 0 : .8

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1

    this.music = ctx.createGain()
    this.music.gain.value = .34
    this.music.connect(this.master)
    const echo = ctx.createDelay(1), feedback = ctx.createGain()
    echo.delayTime.value = .19
    feedback.gain.value = .28
    this.music.connect(echo).connect(feedback).connect(echo)
    feedback.connect(this.master)

    // Outboard: two detuned saws chopped by the firing rate, through a throaty low-pass.
    this.engine = ctx.createGain()
    this.engine.gain.value = 0
    this.tone = ctx.createBiquadFilter()
    this.tone.type = 'lowpass'
    this.tone.Q.value = 3
    this.saws = [1, 1.013, .5].map((ratio, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.type = i === 2 ? 'square' : 'sawtooth'
      g.gain.value = .3
      o.connect(g).connect(this.tone)
      o.start()
      return { o, ratio }
    })
    this.tone.connect(this.engine).connect(this.master)
    this.wash = this.loop('bandpass', 900, .6)
    this.next = ctx.currentTime + .1
    this.beat = 0
  }

  loop(type, frequency, q) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain()
    s.buffer = this.noise
    s.loop = true
    Object.assign(f, { type })
    f.frequency.value = frequency
    f.Q.value = q
    g.gain.value = 0
    s.connect(f).connect(g).connect(this.master)
    s.start()
    return { f, g }
  }

  mute(on) {
    this.muted = on
    this.master?.gain.setTargetAtTime(on ? 0 : .8, this.ctx.currentTime, .05)
  }

  env(peak, attack, decay, at = this.ctx.currentTime, out = this.master) {
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(.0001, at)
    g.gain.exponentialRampToValueAtTime(peak, at + attack)
    g.gain.exponentialRampToValueAtTime(.0001, at + attack + decay)
    g.connect(out)
    return g
  }

  hiss(type, from, to, peak, attack, decay, at = this.ctx.currentTime, out) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter()
    s.buffer = this.noise
    f.type = type
    f.frequency.setValueAtTime(from, at)
    f.frequency.exponentialRampToValueAtTime(to, at + attack + decay)
    s.connect(f).connect(this.env(peak, attack, decay, at, out))
    s.start(at, Math.random())
    s.stop(at + attack + decay + .05)
  }

  note(type, from, to, peak, attack, decay, at = this.ctx.currentTime, out) {
    const o = this.ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(from, at)
    o.frequency.exponentialRampToValueAtTime(to, at + attack + decay)
    o.connect(this.env(peak, attack, decay, at, out))
    o.start(at)
    o.stop(at + attack + decay + .05)
  }

  /** Plucked string: triangle body with a bright saw attack. */
  pluck(frequency, peak, decay, at, out = this.music) {
    this.note('triangle', frequency, frequency, peak, .004, decay, at, out)
    this.note('sawtooth', frequency * 2.004, frequency * 2, peak * .22, .002, decay * .3, at, out)
  }

  play(name, value = 1) {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    ;({
      carp: () => { const f = midi(76 + Math.min(value, 12) % 13); this.pluck(f, .20, .22, now, this.master); this.pluck(f * 1.5, .13, .3, now + .055, this.master) },
      fuel: () => { this.note('sine', 180, 420, .3, .02, .16); this.note('sine', 210, 520, .3, .02, .2, now + .11) },
      heal: () => [69, 73, 76, 81].forEach((n, i) => this.pluck(midi(n), .22, .5, now + i * .07, this.master)),
      near: () => { this.hiss('bandpass', 700, 3200, .35, .05, .22); this.pluck(midi(81), .12, .2, now, this.master) },
      splash: () => { this.hiss('lowpass', 2600, 260, .7 * value, .015, .9); this.note('sine', 95, 38, .6 * value, .01, .35) },
      hit: () => { this.note('square', 130, 46, .35, .004, .22); this.hiss('bandpass', 1900, 300, .8, .003, .28); this.note('triangle', 310, 90, .4, .004, .12) },
      boom: () => { this.note('sine', 120, 26, 1.1, .005, 1.1); this.hiss('lowpass', 3400, 70, 1.2, .004, 1.5); this.hiss('highpass', 1800, 5000, .25, .3, 1.2, now + .15) },
      lock: () => { for (let i = 0; i < 2; i++) this.note('square', midi(57), midi(56), .12, .005, .12, now + i * .14) },
      snap: () => { this.hiss('highpass', 2500, 900, .8, .002, .07); this.note('triangle', 190, 60, .7, .002, .14) },
      roar: () => { this.note('sawtooth', 74, 38, .34, .08, .9); this.note('sawtooth', 79, 33, .3, .1, .8); this.hiss('bandpass', 420, 130, .7, .06, .9) },
      bell: () => [1, 2.02, 2.71, 3.9, 5.4].forEach((r, i) => this.note('sine', 146 * r, 145.6 * r, .26 / (i + 1), .004, 3.4 / (i * .5 + 1))),
      land: () => { this.hiss('lowpass', 1900, 300, .5 * value, .008, .45); this.note('sine', 120, 50, .45 * value, .005, .2) },
      click: () => this.pluck(midi(69), .16, .12, now, this.master),
      over: () => [69, 68, 64, 57].forEach((n, i) => this.pluck(midi(n - 12), .4, .9, now + i * .22, this.master)),
      start: () => { for (let i = 0; i < 3; i++) this.hiss('bandpass', 260, 900, .5, .05, .13, now + i * .17); this.note('sawtooth', 40, 110, .25, .1, .5, now + .5) },
    })[name]?.()
  }

  update(speed, boost, air, running) {
    if (!this.ctx) return
    const { currentTime: now } = this.ctx, rpm = 46 + speed * 2.3 + boost * 26 + (air ? 34 : 0)
    for (const { o, ratio } of this.saws) o.frequency.setTargetAtTime(rpm * ratio, now, .06)
    this.tone.frequency.setTargetAtTime(260 + speed * 13 + boost * 520 + (air ? 300 : 0), now, .08)
    this.engine.gain.setTargetAtTime(running ? .15 + boost * .06 : .035, now, .1)
    this.wash.g.gain.setTargetAtTime(running && !air ? .02 + speed * .0032 : .012, now, .08)
    this.wash.f.frequency.setTargetAtTime(600 + speed * 28, now, .1)
    if (now > this.next + 1) this.next = now + .05
    for (; this.next < now + .16; this.next += 60 / 152 / 2) this.band(this.beat++, this.next, running)
  }

  band(beat, at, running) {
    const step = beat % 8, bar = (beat >> 3) % 8, note = LEAD[bar][step], [root, ...chord] = CHORDS[bar], out = this.music
    if (!running) { // the menu gets a slow, sparse version of the same tune
      if (step % 4 === 0) this.pluck(pitch(step ? chord[bar % 2] : root) , .34, 1.3, at)
      if (step === 2 && note.length > 1) this.pluck(pitch(note), .22, 1.2, at)
      return
    }
    if (note.length > 1) for (let i = 0; i < 2; i++) this.pluck(pitch(note), i ? .16 : .34, .24, at + i * 60 / 152 / 4) // balalaika double stroke
    if (step % 2 === 0) this.note('triangle', pitch(root) * (step === 4 ? 1.5 : 1), pitch(root) * (step === 4 ? 1.5 : 1), .55, .008, .24, at, out)
    else for (const c of chord) this.pluck(pitch(c), .10, .1, at)
    if (step % 4 === 0) this.note('sine', 130, 44, .8, .003, .15, at, out)
    if (step % 4 === 2) this.hiss('bandpass', 1900, 1200, .42, .002, .12, at, out)
    if (this.intensity || step % 2) this.hiss('highpass', 8000, 9000, .10, .001, .035, at, out)
  }
}
