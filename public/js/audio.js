// Every sound in the game, synthesised with WebAudio. Positions are resolved by hand (pan + distance + a
// lowpass behind walls), which is cheaper than PannerNodes and lets the level geometry muffle things.
import { FLOOR, clamp } from './shared/constants.js';
import { Beat, bassHit } from './beat.js';

const REF = 2.2;                                             // metres at which a sound has full level
const MOOD_S = 0.1;                                          // how often the continuous layers follow the game

export class AudioEngine {
  /** light: a phone, which gets fewer sounds at once and a larger buffer */
  constructor(settings, { light = false } = {}) {
    this.settings = settings;                                // live object: { volume, music }
    this.light = light;
    this.maxSources = light ? 44 : 120;
    this.ctx = null;
    this.asleep = false;
    this.ear = { x: 0, y: 1.5, z: 0, yaw: 0 };
    /** (ear, at) => { d, x, z, wall, floors, dl }: the way a sound takes through the house (ui/floors.js route), set by the game. */
    this.route = (ear, at) => ({ d: Math.hypot(at.x - ear.x, at.y - ear.y, at.z - ear.z), x: at.x, z: at.z, wall: false, floors: 0, dl: 0 });
    this.beat = new Beat();
    this.ducked = false;                                     // the narrator is talking
  }

  /** Call from a click, tap or key press. Safe to call repeatedly. Also gets the sound back after a phone call. */
  unlock() {
    if (this.asleep) return;
    try {
      if (!this.ctx) this.build(new (window.AudioContext ?? window.webkitAudioContext)({ latencyHint: this.light ? 'balanced' : 'interactive' }));
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    } catch { this.ctx = null; }                              // no audio device: the game stays silent
  }

  build(ctx) {
    this.ctx = ctx;
    this.nextMood = this.nextHeart = this.nextCricket = 0;      // in the time of this context
    this.ends = [];                                          // when each running oscillator or noise stops
    const squash = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 5, attack: 0.003, release: 0.18 });
    this.master = new GainNode(ctx, { gain: this.settings.volume });
    this.master.connect(squash).connect(ctx.destination);
    this.sfx = new GainNode(ctx, { gain: 1 }); this.dullness = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.3 }); this.sfx.connect(this.dullness).connect(this.master);
    this.bed = new GainNode(ctx, { gain: 0 }); this.bed.connect(this.master);
    this.music = new GainNode(ctx, { gain: 0 }); this.music.connect(this.master);
    this.beat = new Beat();
    const n = ctx.sampleRate * 2;
    this.noise = new AudioBuffer({ length: n, sampleRate: ctx.sampleRate });
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // distant wind: slowly breathing filtered noise
    const wind = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true, playbackRate: 0.4 });
    const windTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 260, Q: 1.5 });
    const windLevel = new GainNode(ctx, { gain: 0.1 });
    const breathe = new OscillatorNode(ctx, { frequency: 0.07 }), depth = new GainNode(ctx, { gain: 0.05 });
    breathe.connect(depth).connect(windLevel.gain);
    wind.connect(windTone).connect(windLevel).connect(this.bed);
    wind.start(); breathe.start();
    // Sahur's slam charging: two beating saws behind a lowpass that opens as the bar fills
    this.humTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 120, Q: 4 });
    this.humLevel = new GainNode(ctx, { gain: 0 });
    this.hums = [0, 9].map(detune => new OscillatorNode(ctx, { type: 'sawtooth', frequency: 48, detune }));
    for (const o of this.hums) { o.connect(this.humTone); o.start(); }
    this.humTone.connect(this.humLevel).connect(this.sfx);
  }

  setVolume(v) { this.settings.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
  duck(on) { this.ducked = on; }
  /** After a flashbang: everything sounds far away and the ears ring, for that many ms. */
  deafen(ms) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, end = t + ms / 1000, { frequency } = this.dullness;
    frequency.cancelScheduledValues(t); frequency.setValueAtTime(320, t); frequency.setValueAtTime(420, end - 0.4); frequency.exponentialRampToValueAtTime(20000, end + 0.6);
    const out = new GainNode(this.ctx, { gain: 0.09 });
    out.connect(this.master);                                 // beside the filter: it is in his own ears
    for (const f of [3150, 3178]) this.tone(out, t + 0.05, { f, dur: ms / 1000 + 0.5, attack: 0.15 });
  }
  /** The page went out of sight, or came back. */
  suspend(yes) {
    const { ctx } = this;
    this.asleep = yes;
    if (!ctx) return;
    (yes ? ctx.suspend() : ctx.resume()).catch(() => {});
    if (yes) return;
    // iOS sometimes brings a context back that claims to run while its clock stands still: the next tap builds a new one
    setTimeout(() => {
      const t = ctx.currentTime;
      setTimeout(() => { if (!this.asleep && this.ctx === ctx && ctx.state === 'running' && ctx.currentTime === t) { ctx.close().catch(() => {}); this.ctx = null; } }, 300);
    }, 700);
  }

  /** Whether one more sound of this loudness (0..1) fits. The quieter ones give way first. */
  hasRoom(level) {
    const now = this.ctx.currentTime;
    this.ends = this.ends.filter(end => end > now);
    return this.ends.length < this.maxSources * (level > 0.5 ? 1.6 : level > 0.15 ? 1 : 0.6);
  }

  /** Play a recipe. With at:{x,y,z} it is positional: full level up to `ref` metres, silent at `range`. way = what route() said about it,
      through = how much of its level one floor in between lets pass. */
  play(name, { at, gain = 1, range = 22, ref = REF, delay = 0, way = null, through = 0.6, ...opts } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    let level = gain, place = null;
    if (at) {
      const from = { x: at.x, y: at.y ?? this.ear.y, z: at.z }, { d, x, z, wall, floors } = way ?? this.route(this.ear, from);
      if (d > range) return;
      const dx = x - this.ear.x, dz = z - this.ear.z, flat = Math.hypot(dx, dz), side = flat < 0.3 ? 0 : (dx * Math.cos(this.ear.yaw) - dz * Math.sin(this.ear.yaw)) / Math.max(flat, d);
      level = gain * (ref / Math.max(ref, d)) * (1 - d / range) ** 0.6 * (floors ? through ** floors : wall ? 0.7 : 1);
      place = { frequency: floors ? (floors > 1 ? 200 : 380) : wall ? 750 : clamp(16000 - d * 420, 3000, 16000), pan: clamp(side * (floors ? 0.42 : 0.85), -1, 1) };
    }
    if (!this.hasRoom(level)) return;
    const t = this.ctx.currentTime + 0.005 + Math.max(0, delay), out = new GainNode(this.ctx, { gain: level });
    (place ? out.connect(new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: place.frequency })).connect(new StereoPannerNode(this.ctx, { pan: place.pan })) : out).connect(this.sfx);
    RECIPES[name](this, out, t, opts);
  }

  // --- building blocks ---
  /** Oscillator with a pluck envelope and optional pitch glide. */
  tone(out, t, { type = 'sine', f, f2 = f, dur, gain = 1, attack = 0.002, glide = dur }) {
    const o = new OscillatorNode(this.ctx, { type, frequency: f }), g = new GainNode(this.ctx, { gain: 0 });
    if (f2 !== f) { o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + glide); }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02); this.ends.push(t + dur);
    return { o, g };
  }
  /** Filtered noise burst, filter sweeping f -> f2. */
  hiss(out, t, { type = 'bandpass', f, f2 = f, q = 1, dur, gain = 1, attack = 0.002 }) {
    const s = new AudioBufferSourceNode(this.ctx, { buffer: this.noise, loop: true }), b = new BiquadFilterNode(this.ctx, { type, frequency: f, Q: q }), g = new GainNode(this.ctx, { gain: 0 });
    if (f2 !== f) { b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(f2, t + dur); }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(b).connect(g).connect(out); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.02); this.ends.push(t + dur);
  }
  /** Sung vowel: a buzzy source through moving formants. keys = [[time, pitch, formant1, formant2, level], ...] */
  voice(out, t, keys, { type = 'sawtooth', gain = 1, vibrato = 0 } = {}) {
    const { ctx } = this, end = keys.at(-1)[0], src = new OscillatorNode(ctx, { type }), level = new GainNode(ctx, { gain: 0 });
    const f1 = new BiquadFilterNode(ctx, { type: 'bandpass', Q: 5 }), f2 = new BiquadFilterNode(ctx, { type: 'bandpass', Q: 8 }), g2 = new GainNode(ctx, { gain: 0.6 });
    keys.forEach(([at, pitch, a, b, v], i) => {
      for (const [param, value] of [[src.frequency, pitch], [f1.frequency, a], [f2.frequency, b], [level.gain, v * gain]]) param[i ? 'linearRampToValueAtTime' : 'setValueAtTime'](value, t + at);
    });
    if (vibrato) { const lfo = new OscillatorNode(ctx, { frequency: 5.5 }), d = new GainNode(ctx, { gain: vibrato }); lfo.connect(d).connect(src.frequency); lfo.start(t); lfo.stop(t + end); }
    src.connect(f1).connect(level); src.connect(f2).connect(g2).connect(level); level.connect(out);
    src.start(t); src.stop(t + end + 0.05); this.ends.push(t + end);
  }

  /** Continuous layers. mood = { outdoors 0..1, danger 0..1, final: bool, lobby: bool, charge 0..1 (own slam, silent below half) } */
  update(mood) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (t < this.nextMood) return;
    this.nextMood = t + MOOD_S;
    this.bed.gain.setTargetAtTime(0.25 + 0.75 * mood.outdoors, t, 0.4);
    const k = Math.max(0, (mood.charge ?? 0) * 2 - 1), full = mood.charge >= 1;
    this.humLevel.gain.setTargetAtTime(full ? 0.05 + 0.035 * Math.sin(t * 7) : 0.07 * k ** 2, t, 0.08);
    this.humTone.frequency.setTargetAtTime(120 + 520 * k ** 2, t, 0.1);
    for (const o of this.hums) o.frequency.setTargetAtTime(48 * 2 ** (k * 1.2), t, 0.1);
    if (t > this.nextCricket) {                               // two or three chirps, then a pause
      const f = 3900 + Math.random() * 900, pan = Math.random() * 1.6 - 0.8, out = new GainNode(this.ctx, { gain: 0.028 + 0.02 * Math.random() });
      out.connect(new StereoPannerNode(this.ctx, { pan })).connect(this.bed);
      const chirps = 2 + (Math.random() * 3 | 0);
      for (let c = 0; c < chirps; c++) for (let p = 0; p < 4; p++) this.tone(out, t + c * 0.26 + p * 0.026, { f, dur: 0.022, attack: 0.006 });
      this.nextCricket = t + chirps * 0.26 + 0.2 + Math.random() * 1.3;
    }
    if (mood.danger > 0.02 && t > this.nextHeart) {
      const fear = mood.danger, out = this.sfx;
      this.tone(out, t, { f: 62, f2: 40, dur: 0.16, gain: 0.25 + 0.65 * fear });
      this.tone(out, t + 0.17, { f: 54, f2: 36, dur: 0.18, gain: 0.18 + 0.45 * fear });
      if (fear > 0.45) RECIPES.tung(this, out, t + 0.34, { pitch: 0.62, level: (fear - 0.45) * 0.5 });
      this.nextHeart = t + 1.15 - 0.6 * fear;
    }
    const mode = this.settings.music === false ? null : mood.final ? 'final' : mood.lobby ? 'lobby' : null;
    this.music.gain.setTargetAtTime((mood.final ? 0.45 : 0.4) * (this.ducked ? 0.35 : 1), t, 0.08);
    this.beat.update(this, this.music, mode, (out, at, pitch, level) => RECIPES.tung(this, out, at, { pitch, level }));
  }
}

const STEP_TONE = { [FLOOR.GRASS]: [1100, 0.5, 0.09], [FLOOR.PATH]: [2100, 0.7, 0.06], [FLOOR.PATIO]: [1700, 0.7, 0.05], [FLOOR.WATER]: [700, 1.1, 0.2], [FLOOR.WOOD]: [420, 1, 0.07], [FLOOR.TILE]: [2600, 0.6, 0.035], [FLOOR.CARPET]: [300, 0.7, 0.07], [FLOOR.CONCRETE]: [1500, 0.6, 0.04], [FLOOR.DECK]: [520, 1.1, 0.06], [FLOOR.GRAVEL]: [2300, 0.5, 0.08] };
// hollow log: inharmonic partials that die quickly over a longer round body
const TUNG = [[1, 1, 0.34], [2.42, 0.42, 0.13], [4.05, 0.2, 0.06]];

const RECIPES = {
  tung(a, out, t, { pitch = 1, level = 1 }) {
    for (const [ratio, gain, dur] of TUNG) a.tone(out, t, { f: 236 * pitch * ratio * 1.06, f2: 236 * pitch * ratio, glide: 0.05, dur, gain: gain * 0.8 * level });
    a.hiss(out, t, { f: 1500 * pitch, q: 2, dur: 0.03, gain: 0.9 * level });
    a.hiss(out, t, { f: 480 * pitch, q: 9, dur: 0.16, gain: 1.1 * level });
  },
  /** One "tung" per beat, then a low sung "sahuuur". */
  call(a, out, t, { beat = 0.52, skip = 0 }) {
    for (let i = 0; i < 3; i++) if (i * beat >= skip - 0.05) { RECIPES.tung(a, out, t + Math.max(0, i * beat - skip), { pitch: [1, 1, 0.84][i], level: 1.25 }); }
    const v = t + Math.max(0, 2 * beat + 0.24 - skip);
    a.hiss(out, v, { type: 'highpass', f: 5200, dur: 0.17, gain: 0.16, attack: 0.05 });
    a.voice(out, v + 0.1, [[0, 98, 700, 1150, 0], [0.07, 104, 760, 1200, 1], [0.27, 106, 740, 1150, 0.9], [0.35, 104, 420, 900, 0.35], [0.45, 112, 330, 720, 1], [0.95, 92, 310, 680, 0.85], [1.35, 72, 420, 1100, 0]], { gain: 1.3, vibrato: 3 });
  },
  whoosh(a, out, t) {
    a.hiss(out, t + 0.05, { f: 260, f2: 1500, q: 1.4, dur: 0.24, gain: 0.9, attack: 0.12 });
    a.hiss(out, t + 0.17, { f: 1300, f2: 320, q: 1.2, dur: 0.2, gain: 0.5, attack: 0.03 });
  },
  crack(a, out, t) {
    a.hiss(out, t, { type: 'highpass', f: 1800, dur: 0.05, gain: 1 });
    a.tone(out, t, { f: 150, f2: 48, dur: 0.24, gain: 1.1 });
    RECIPES.tung(a, out, t, { pitch: 1.5, level: 1 });
    a.tone(out, t + 0.12, { type: 'triangle', f: 760, f2: 250, dur: 0.4, gain: 0.25, attack: 0.02 });   // comic falling "bonk"
  },
  /** What the bat does to things. kind: wall | slab | window | door | hedge | prop | rail. */
  smash(a, out, t, { kind = 'prop' }) {
    if (kind === 'hedge') return RECIPES.rustle(a, out, t);
    const stone = kind === 'wall' || kind === 'roof' || kind === 'slab';
    a.tone(out, t, { f: stone ? 95 : 150, f2: stone ? 36 : 62, dur: stone ? 0.4 : 0.25, gain: 1 });
    a.hiss(out, t, { type: 'lowpass', f: stone ? 1500 : 3200, f2: 260, dur: stone ? 0.55 : 0.28, gain: 1 });
    for (let i = 0; i < 7; i++) {                              // pieces landing
      const at = t + 0.08 + i * 0.055 + Math.random() * 0.05;
      if (kind === 'window') a.tone(out, at - 0.06, { f: 2300 + Math.random() * 3800, dur: 0.16, gain: 0.2 });
      else a.hiss(out, at, { f: stone ? 500 + Math.random() * 700 : 1100 + Math.random() * 900, q: 5, dur: 0.05, gain: 0.7 - i * 0.07 });
    }
  },
  /** A mallet on a plank; the last blow drives the nail home. */
  hammer(a, out, t, { last = false }) {
    const k = 0.94 + Math.random() * 0.12;
    a.hiss(out, t, { f: 2600, q: 1.5, dur: 0.025, gain: 1.3 });
    for (const [ratio, gain, dur] of [[1, 1, 0.13], [2.7, 0.45, 0.06]]) a.tone(out, t, { f: 300 * k * ratio * 1.08, f2: 300 * k * ratio, glide: 0.03, dur, gain });
    a.tone(out, t, { type: 'triangle', f: 2350 * k, dur: 0.07, gain: 0.12 });
    if (last) { a.tone(out, t, { f: 130, f2: 62, dur: 0.24, gain: 1 }); a.hiss(out, t, { f: 520, q: 4, dur: 0.14, gain: 1 }); }
  },
  /** The bat splits a plank; with the last one everything comes down. */
  planks(a, out, t, { last = false }) {
    a.tone(out, t, { f: 190, f2: 74, dur: 0.22, gain: 1 });
    for (let i = 0; i < 4; i++) a.hiss(out, t + i * 0.022 * (1 + Math.random()), { f: 1500 + Math.random() * 1600, q: 2.5, dur: 0.05, gain: 1.4 - i * 0.25 });
    a.hiss(out, t + 0.03, { f: 900, f2: 380, q: 2, dur: 0.24, gain: 0.7 });
    RECIPES.clatter(a, out, t + 0.12, { pieces: last ? 9 : 3 });
  },
  /** Nails squeal, then the boards drop. */
  pry(a, out, t) {
    a.voice(out, t, [[0, 210, 1300, 2700, 0], [0.03, 240, 1400, 2800, 0.5], [0.14, 330, 1700, 3100, 0.4], [0.2, 300, 1500, 2900, 0]], { gain: 1.1 });
    RECIPES.clatter(a, out, t + 0.16, { pieces: 6 });
  },
  clatter(a, out, t, { pieces }) {
    for (let i = 0; i < pieces; i++) {
      const at = t + i * 0.07 + Math.random() * 0.05, f = 260 + Math.random() * 260, k = 1 - i / pieces * 0.6;
      a.tone(out, at, { type: 'triangle', f, f2: f * 0.8, dur: 0.09, gain: 0.6 * k });
      a.hiss(out, at, { f: f * 4, q: 3, dur: 0.04, gain: 0.8 * k });
    }
  },
  /** Wind-up of the slam: a rising roar that stops dead just before the impact. */
  leap(a, out, t) {
    a.hiss(out, t, { f: 180, f2: 1900, q: 1.2, dur: 0.85, gain: 0.8, attack: 0.6 });
    a.tone(out, t, { type: 'sawtooth', f: 46, f2: 220, dur: 0.88, gain: 0.35, attack: 0.7 });
    a.voice(out, t, [[0, 85, 500, 900, 0], [0.12, 95, 620, 1000, 0.8], [0.7, 190, 800, 1300, 1], [0.86, 210, 850, 1400, 0]], { gain: 1.2, vibrato: 5 });
  },
  /** The slam: one enormous hollow TUNG, a long ground rumble, and timber coming down behind the wave. */
  boom(a, out, t) {
    a.hiss(out, t, { type: 'highpass', f: 1400, dur: 0.06, gain: 1.2 });
    a.tone(out, t, { f: 96, f2: 26, dur: 1.9, gain: 1.4 });
    for (const [ratio, gain, dur] of [[1, 1.1, 1.1], [2.42, 0.5, 0.5], [4.05, 0.25, 0.22]]) a.tone(out, t, { f: 118 * ratio * 1.08, f2: 118 * ratio, glide: 0.07, dur, gain });
    a.hiss(out, t, { f: 240, q: 8, dur: 0.6, gain: 1.8 });
    a.hiss(out, t + 0.03, { type: 'lowpass', f: 700, f2: 70, dur: 3.2, gain: 2.6, attack: 0.5 });
    for (let i = 0; i < 16; i++) {
      const at = t + 0.12 + i * 0.075 + Math.random() * 0.06, k = 1 - i / 20;
      a.hiss(out, at, { f: 500 + Math.random() * 1900, q: 4, dur: 0.09, gain: 1.5 * k });
      if (i % 3 === 0) a.tone(out, at, { type: 'triangle', f: 190 + Math.random() * 170, f2: 90, dur: 0.16, gain: 0.8 * k });
    }
  },
  oof(a, out, t) { a.voice(out, t, [[0, 420, 600, 1000, 0], [0.03, 430, 600, 1000, 1], [0.2, 220, 350, 800, 0]], { type: 'triangle', gain: 2 }); a.tone(out, t, { f: 140, f2: 50, dur: 0.2, gain: 0.8 }); },
  charged(a, out, t) { [220, 330, 440, 660].forEach((f, i) => RECIPES.bell(a, out, t + i * 0.07, { f, level: 0.9 })); },
  knock(a, out, t) { RECIPES.tung(a, out, t, { pitch: 0.75, level: 0.6 }); a.hiss(out, t, { f: 900, q: 1, dur: 0.12, gain: 0.5 }); },
  step(a, out, t, { floor = FLOOR.GRASS, heavy = false }) {
    const [f, q, dur] = STEP_TONE[floor] ?? STEP_TONE[0], jitter = 0.88 + Math.random() * 0.24;
    a.hiss(out, t, { f: f * jitter * (heavy ? 0.65 : 1), q, dur: dur * (heavy ? 1.5 : 1), gain: 1.4 });
    if (heavy) RECIPES.tung(a, out, t, { pitch: 0.42 * jitter, level: 0.8 });
    else if (floor === FLOOR.WOOD || floor === FLOOR.DECK) a.tone(out, t, { f: 170 * jitter, f2: 95, dur: 0.07, gain: 0.7 });
    if (floor === FLOOR.WATER) a.hiss(out, t + 0.04, { f: 900, f2: 2200, q: 2, dur: 0.2, gain: 0.9 });
  },
  land(a, out, t, { heavy = false }) {
    a.tone(out, t, { f: 120, f2: 55, dur: 0.14, gain: 0.8 }); a.hiss(out, t, { f: 500, dur: 0.1, gain: 0.5 });
    if (heavy) { a.tone(out, t, { f: 82, f2: 34, dur: 0.38, gain: 1.1 }); a.hiss(out, t + 0.02, { type: 'lowpass', f: 1200, f2: 240, dur: 0.3, gain: 0.8 }); }
  },
  /** Somebody comes down a whole storey: a thud and the boards complaining about it. */
  crash(a, out, t) {
    RECIPES.land(a, out, t, { heavy: true });
    for (let i = 0; i < 5; i++) a.hiss(out, t + 0.05 + i * 0.06 + Math.random() * 0.04, { f: 700 + Math.random() * 1100, q: 5, dur: 0.05, gain: 0.7 - i * 0.1 });
  },
  /** Timber under more than it was made for: one long complaint; deep = two of them, lower. */
  creak(a, out, t, { deep = false }) {
    const f = (deep ? 58 : 82) * (0.85 + 0.35 * Math.random()), one = (at, p, dur) => {
      a.voice(out, at, [[0, p, p * 5, p * 13, 0], [dur * 0.15, p * 1.08, p * 6, p * 15, 0.7], [dur * 0.45, p * 0.92, p * 8, p * 19, 0.35], [dur * 0.7, p * 1.2, p * 10, p * 24, 0.8], [dur, p * 0.96, p * 7, p * 16, 0]], { gain: deep ? 1.5 : 1.1, vibrato: p * 0.16 });
      for (let i = 0; i < 5; i++) a.hiss(out, at + dur * (0.1 + 0.8 * Math.random()), { f: 900 + Math.random() * 1200, q: 9, dur: 0.02, gain: 0.5 });
    };
    one(t, f, 0.8); if (deep) one(t + 0.95, f * 0.84, 0.6);
  },
  /** The last two seconds: it rises until something has to break. */
  groan(a, out, t, { dur = 2 }) {
    const keys = f => [[0, f, f * 5, f * 11, 0], [dur * 0.2, f * 1.1, f * 6, f * 13, 0.5], [dur * 0.6, f * 1.5, f * 8, f * 17, 0.8], [dur * 0.97, f * 2.4, f * 13, f * 26, 1], [dur, f * 2.5, f * 13, f * 26, 0]];
    a.voice(out, t, keys(46), { gain: 1.5, vibrato: 7 }); a.voice(out, t, keys(61), { gain: 0.8, vibrato: 11 }); a.hiss(out, t, { type: 'lowpass', f: 90, f2: 420, dur, gain: 1.2, attack: dur * 0.85 });
    for (let i = 0; i < 9; i++) a.hiss(out, t + dur * (1 - (i / 9) ** 1.7), { f: 1300 + Math.random() * 1500, q: 6, dur: 0.03, gain: 0.8 });
  },
  /** A joist breaks. */
  joist(a, out, t) {
    a.hiss(out, t, { type: 'highpass', f: 1500, dur: 0.05, gain: 1.4 }); a.tone(out, t, { type: 'triangle', f: 210 + Math.random() * 60, f2: 70, dur: 0.2, gain: 1 });
    for (let i = 0; i < 4; i++) a.hiss(out, t + 0.02 + i * 0.03 * (1 + Math.random()), { f: 1200 + Math.random() * 1800, q: 3, dur: 0.04, gain: 0.9 - i * 0.18 });
  },
  /** A floor lets go: crack, roar, glass and what still trickles down after it. wide 0..1 = how big it is. */
  cavein(a, out, t, { wide = 1 }) {
    RECIPES.joist(a, out, t); a.tone(out, t + 0.05, { f: 70, f2: 24, dur: 1.5, gain: 1.1 + 0.5 * wide });
    a.hiss(out, t + 0.05, { type: 'lowpass', f: 340, f2: 1100, dur: 0.6, gain: 1.6, attack: 0.45 }); a.hiss(out, t + 0.55, { type: 'lowpass', f: 1500, f2: 90, dur: 1.6 + wide, gain: 2.4, attack: 0.04 }); a.tone(out, t + 0.62, { f: 88, f2: 28, dur: 0.9, gain: 1.4 });
    for (let i = 0; i < 5; i++) a.tone(out, t + 0.6 + Math.random() * 0.5, { f: 2200 + Math.random() * 3600, dur: 0.14, gain: 0.12 });
    for (let i = 0, at = t + 0.9; i < 9 + 5 * wide; i++) { at += 0.06 + Math.random() * 0.05 * (i + 1) * 0.6; a.hiss(out, at, { f: 500 + Math.random() * 1700, q: 5, dur: 0.05, gain: 0.8 * (1 - i / 16) }); }
  },
  /** A piece of floor or wall lands. */
  slab(a, out, t) { a.tone(out, t, { f: 92, f2: 32, dur: 0.3, gain: 1.2 }); a.hiss(out, t, { type: 'lowpass', f: 1300, f2: 220, dur: 0.24, gain: 1 }); a.hiss(out, t + 0.05, { f: 800 + Math.random() * 900, q: 4, dur: 0.06, gain: 0.6 }); },
  /** A leaf flies open and hits the wall. */
  bang(a, out, t) {
    a.hiss(out, t, { type: 'lowpass', f: 900, dur: 0.09, gain: 1.2 }); a.tone(out, t, { f: 140, f2: 60, dur: 0.16, gain: 1.1 });
    a.hiss(out, t + 0.12, { f: 1700, q: 1.4, dur: 0.05, gain: 1.5 }); a.tone(out, t + 0.12, { type: 'triangle', f: 230, f2: 88, dur: 0.24, gain: 1.3 }); a.tone(out, t + 0.17, { type: 'triangle', f: 310, f2: 250, dur: 0.1, gain: 0.3 });
  },
  /** Sahur walks about upstairs: a dull thud in the ceiling, then one of four boards creaks. */
  stepAbove(a, out, t) {
    const creak = 300 + 62 * (Math.random() * 4 | 0), up = Math.random() < 0.5 ? 1.22 : 0.86, at = t + 0.09 + Math.random() * 0.05;
    a.tone(out, t, { f: 74, f2: 42, dur: 0.24, gain: 1.3 });
    a.hiss(out, t, { type: 'lowpass', f: 240, dur: 0.1, gain: 1.1 });
    a.voice(out, at, [[0, creak, creak * 1.5, creak * 3.1, 0], [0.03, creak, creak * 1.5, creak * 3.1, 0.5], [0.13, creak * (1 + up) / 2, creak * 1.6, creak * 3, 0.22], [0.2, creak * up, creak * 1.4, creak * 2.8, 0]], { gain: 0.55 });
  },
  jump(a, out, t) { a.tone(out, t, { type: 'triangle', f: 330, f2: 560, dur: 0.12, gain: 0.3, attack: 0.02 }); },
  door(a, out, t, { open = true }) {
    const f = open ? [140, 230] : [230, 120];
    a.voice(out, t, [[0, f[0], 900, 1900, 0], [0.04, f[0], 900, 1900, 0.5], [0.16, (f[0] + f[1]) / 2 * 1.2, 1200, 2300, 0.28], [0.3, f[1], 1000, 2100, 0.45], [0.36, f[1], 1000, 2100, 0]], { gain: 1.3 });
    if (!open) { a.tone(out, t + 0.3, { f: 120, f2: 60, dur: 0.16, gain: 0.45 }); a.hiss(out, t + 0.3, { f: 700, dur: 0.06, gain: 0.7 }); }
    else a.hiss(out, t, { f: 2200, q: 3, dur: 0.03, gain: 0.6 });
  },
  rustle(a, out, t) { for (let i = 0; i < 6; i++) a.hiss(out, t + i * 0.075 + Math.random() * 0.04, { f: 2600 + Math.random() * 2600, q: 1.2, dur: 0.05 + Math.random() * 0.07, gain: 0.2 + Math.random() * 0.3, attack: 0.015 }); },
  cough(a, out, t) {
    for (const [at, k] of [[0, 1], [0.24, 0.8]]) {
      a.hiss(out, t + at, { f: 1300, f2: 700, q: 1.2, dur: 0.13, gain: 0.8 * k, attack: 0.008 });
      a.voice(out, t + at, [[0, 330, 800, 1500, 0], [0.02, 320, 800, 1500, 1], [0.13, 210, 600, 1200, 0]], { gain: 0.9 * k });
    }
  },
  giggle(a, out, t) { [0, 0.12, 0.24, 0.36, 0.5].forEach((at, i) => a.voice(out, t + at, [[0, 520 + i * 26, 500, 2300, 0], [0.03, 600 + (i % 2) * 90, 480, 2400, 1], [0.1, 480, 420, 2100, 0]], { type: 'triangle', gain: 1.4 })); },
  answer(a, out, t) { a.voice(out, t, [[0, 420, 750, 1300, 0], [0.04, 460, 800, 1400, 1], [0.16, 520, 420, 2300, 0.8], [0.34, 610, 780, 1500, 0.9], [0.44, 560, 780, 1500, 0]], { type: 'triangle', gain: 0.8 }); },
  tick(a, out, t) { a.hiss(out, t, { f: 3400, q: 6, dur: 0.02, gain: 3 }); },
  alarm(a, out, t) { for (let i = 0; i < 9; i++) for (const f of [2093, 2790]) a.tone(out, t + i * 0.052, { type: 'square', f, dur: 0.05, gain: 0.13 }); },
  click(a, out, t) { a.tone(out, t, { f: 720, f2: 540, dur: 0.06, gain: 0.5 }); a.hiss(out, t, { f: 2400, q: 2, dur: 0.02, gain: 0.7 }); },
  alert(a, out, t) { for (const [at, f] of [[0, 311], [0.13, 293], [0.26, 220]]) a.tone(out, t + at, { type: 'triangle', f, dur: 0.3, gain: 0.4, attack: 0.01 }); },
  bell(a, out, t, { f, level = 1 }) { for (const [r, g, d] of [[1, 1, 1.1], [2.76, 0.35, 0.5], [5.4, 0.12, 0.2]]) a.tone(out, t, { f: f * r, dur: d, gain: 0.32 * g * level }); },
  // ---- the arsenal: louder than it needs to be, and about as dangerous as a door that slams ----
  /** A dry double snap over a small thump, and the slide of the pistol. */
  glock(a, out, t) {
    const k = 0.95 + Math.random() * 0.1;
    a.hiss(out, t, { type: 'highpass', f: 1500, dur: 0.05, gain: 1.5 });
    a.hiss(out, t, { f: 950 * k, f2: 380, q: 1.1, dur: 0.13, gain: 1.5 });
    a.tone(out, t, { f: 210 * k, f2: 62, dur: 0.12, gain: 1.1 });
    a.hiss(out, t + 0.075, { f: 3600, q: 5, dur: 0.02, gain: 0.7 }); a.hiss(out, t + 0.115, { f: 2700, q: 5, dur: 0.02, gain: 0.6 });
  },
  /** A door being kicked in by a giant, then the pump: clack-clack. */
  shotgun(a, out, t) {
    a.hiss(out, t, { type: 'highpass', f: 900, dur: 0.07, gain: 1.6 });
    a.hiss(out, t, { type: 'lowpass', f: 2600, f2: 200, dur: 0.42, gain: 1.8 });
    a.tone(out, t, { f: 128, f2: 34, dur: 0.36, gain: 1.4 });
    RECIPES.pump(a, out, t + 0.46);
  },
  pump(a, out, t) { for (const [at, f] of [[0, 1500], [0.15, 1150]]) { a.hiss(out, t + at, { f, q: 3, dur: 0.05, gain: 1.6 }); a.tone(out, t + at, { type: 'triangle', f: f / 5, f2: f / 8, dur: 0.06, gain: 0.7 }); a.hiss(out, t + at + 0.02, { f: f * 2.4, q: 6, dur: 0.02, gain: 0.8 }); } },
  /** The tube coughs, and something large leaves in a hurry. */
  bazooka(a, out, t) {
    a.tone(out, t, { f: 92, f2: 30, dur: 0.5, gain: 1.5 });
    a.hiss(out, t, { type: 'lowpass', f: 1800, f2: 160, dur: 0.6, gain: 1.7 });
    a.hiss(out, t + 0.04, { f: 700, f2: 3400, q: 1.6, dur: 0.75, gain: 1, attack: 0.05 });
  },
  /** The rocket passes by. */
  whizz(a, out, t) {
    a.hiss(out, t, { f: 2900, f2: 900, q: 2.4, dur: 0.6, gain: 0.8, attack: 0.05 });
    a.tone(out, t, { type: 'sawtooth', f: 760, f2: 290, dur: 0.6, gain: 0.12, attack: 0.05 });
  },
  /** Claymore and rocket: a thump, a cloud, and somebody's crockery. Shorter and lighter than the slam ('boom'). */
  blast(a, out, t) {
    a.hiss(out, t, { type: 'highpass', f: 1100, dur: 0.06, gain: 1.4 });
    a.tone(out, t, { f: 112, f2: 27, dur: 0.95, gain: 1.6 });
    a.hiss(out, t, { type: 'lowpass', f: 1500, f2: 90, dur: 1.2, gain: 2.1, attack: 0.01 });
    for (let i = 0; i < 9; i++) a.hiss(out, t + 0.16 + i * 0.06 + Math.random() * 0.05, { f: 800 + Math.random() * 1800, q: 5, dur: 0.06, gain: 1 - i * 0.09 });
    a.tone(out, t + 0.5, { f: 1480, dur: 0.5, gain: 0.07 });
  },
  flashpop(a, out, t) {
    a.hiss(out, t, { type: 'highpass', f: 2400, dur: 0.09, gain: 1.8 });
    a.tone(out, t, { f: 320, f2: 70, dur: 0.16, gain: 1.2 });
    for (const f of [2637, 3951]) a.tone(out, t + 0.02, { f, dur: 0.9, gain: 0.12 });
  },
  /** The jaws of the bear trap. */
  snap(a, out, t) {
    a.hiss(out, t, { f: 2600, q: 1.4, dur: 0.05, gain: 1.8 });
    for (const [f, g, d] of [[1180, 0.5, 0.5], [1730, 0.32, 0.36], [2890, 0.2, 0.22]]) a.tone(out, t, { f: f * 1.03, f2: f, glide: 0.03, dur: d, gain: g });
    a.tone(out, t, { f: 170, f2: 80, dur: 0.12, gain: 1 });
    for (let i = 0; i < 4; i++) a.hiss(out, t + 0.12 + i * 0.05, { f: 3300 - i * 200, q: 7, dur: 0.02, gain: 0.7 - i * 0.12 });       // the chain
  },
  /** A bare wooden foot, and forty small corners. */
  bricks(a, out, t) {
    for (let i = 0; i < 11; i++) { const at = t + i * 0.032 + Math.random() * 0.03, f = 1500 + Math.random() * 1500; a.tone(out, at, { type: 'triangle', f, f2: f * 0.92, dur: 0.035, gain: 0.55 - i * 0.03 }); a.hiss(out, at, { f: f * 2, q: 5, dur: 0.018, gain: 0.8 }); }
    a.voice(out, t + 0.06, [[0, 150, 620, 1050, 0], [0.04, 260, 780, 1250, 1], [0.2, 330, 820, 1300, 1], [0.42, 170, 480, 900, 0]], { gain: 1.5, vibrato: 12 });
  },
  /** The bat sends a bullet home. */
  clang(a, out, t) {
    a.hiss(out, t, { f: 4200, q: 1.2, dur: 0.03, gain: 1.4 });
    for (const [f, g, d] of [[932, 0.55, 0.8], [1490, 0.35, 0.6], [2510, 0.22, 0.4]]) a.tone(out, t, { f, dur: d, gain: g });
    RECIPES.tung(a, out, t, { pitch: 1.35, level: 0.7 });
    a.tone(out, t + 0.05, { f: 2900, f2: 700, dur: 0.4, gain: 0.12 });
  },
  /** One step with the bear trap still on the foot. */
  clank(a, out, t) { const k = 0.93 + Math.random() * 0.14; for (const [f, g] of [[640, 0.5], [1540, 0.3]]) a.tone(out, t, { f: f * k, dur: 0.16, gain: g }); a.hiss(out, t, { f: 2700, q: 4, dur: 0.03, gain: 0.8 }); },
  /** A bullet, or worse, in dry wood. */
  woodhit(a, out, t, { heavy = false }) {
    const k = 0.9 + Math.random() * 0.2;
    RECIPES.tung(a, out, t, { pitch: (heavy ? 0.9 : 1.25) * k, level: heavy ? 1.2 : 0.8 });
    a.hiss(out, t, { f: 1700 * k, q: 2, dur: 0.05, gain: 1.1 });
    for (let i = 0; i < (heavy ? 5 : 2); i++) a.hiss(out, t + 0.05 + i * 0.04, { f: 2200 + Math.random() * 1500, q: 5, dur: 0.03, gain: 0.5 });
  },
  /** A long creak, a moment of silence, and then all of him. last = he stays there. */
  timber(a, out, t, { last = false }) {
    const long = last ? 1.35 : 0.72;
    a.voice(out, t, [[0, 96, 520, 1500, 0], [0.08, 104, 640, 1700, 0.8], [long * 0.55, 168, 900, 2100, 0.7], [long * 0.9, 262, 1300, 2700, 0.9], [long, 240, 1200, 2500, 0]], { gain: 1.4, vibrato: 14 });
    for (let i = 0; i < 6; i++) a.hiss(out, t + long * (0.25 + i * 0.12), { f: 1100 + i * 180, q: 7, dur: 0.03, gain: 0.5 + i * 0.1 });
    const at = t + long + 0.3;
    a.tone(out, at, { f: 84, f2: 25, dur: 1.1, gain: 1.7 });
    RECIPES.tung(a, out, at, { pitch: 0.5, level: 1.8 });
    a.hiss(out, at, { type: 'lowpass', f: 900, f2: 90, dur: 0.9, gain: 1.8 });
    RECIPES.tung(a, out, at + 0.24, { pitch: 0.62, level: 0.8 });
    RECIPES.clatter(a, out, at + 0.12, { pieces: last ? 9 : 5 });
  },
  /** Head first in a drawer. */
  rummage(a, out, t) {
    for (let i = 0; i < 9; i++) { const at = t + i * 0.12 + Math.random() * 0.05; a.hiss(out, at, { f: 1300 + Math.random() * 2200, q: 1.3, dur: 0.07, gain: 0.5 + Math.random() * 0.4, attack: 0.012 }); if (i % 3 === 1) RECIPES.clatter(a, out, at, { pieces: 1 }); }
  },
  /** Ta-daa. */
  found(a, out, t) { [[0, 523], [0.08, 659], [0.16, 784], [0.26, 1047]].forEach(([at, f], i) => { a.tone(out, t + at, { type: 'triangle', f, dur: i === 3 ? 0.5 : 0.14, gain: 0.45 }); a.tone(out, t + at, { type: 'square', f: f * 2, dur: 0.07, gain: 0.05 }); }); },
  /** And nothing. */
  junk(a, out, t) { for (const [at, f, f2] of [[0, 392, 370], [0.2, 330, 233]]) a.tone(out, t + at, { type: 'triangle', f, f2, dur: 0.24, gain: 0.45, attack: 0.01 }); RECIPES.rustle(a, out, t + 0.05); },
  dry(a, out, t) { a.hiss(out, t, { f: 2300, q: 6, dur: 0.02, gain: 1.6 }); a.tone(out, t, { type: 'triangle', f: 420, f2: 300, dur: 0.05, gain: 0.35 }); },
  swap(a, out, t) { a.hiss(out, t, { f: 900, f2: 2600, q: 1.6, dur: 0.12, gain: 0.7, attack: 0.03 }); a.hiss(out, t + 0.12, { f: 2100, q: 5, dur: 0.02, gain: 1.2 }); },
  /** Something is put down with great care. */
  set(a, out, t) { a.tone(out, t, { f: 190, f2: 95, dur: 0.1, gain: 0.8 }); a.hiss(out, t, { f: 700, q: 1.5, dur: 0.07, gain: 0.8 }); for (const at of [0.14, 0.24]) a.hiss(out, t + at, { f: 3100, q: 7, dur: 0.018, gain: 1.3 }); a.tone(out, t + 0.3, { f: 1320, dur: 0.09, gain: 0.16 }); },
  bass: bassHit,
  win(a, out, t) {
    [[0, 392], [0.12, 392], [0.24, 392], [0.36, 523], [0.62, 494], [0.78, 523]].forEach(([at, f], i) => { for (const k of [1, 1.26, 1.5]) a.tone(out, t + at, { type: 'sawtooth', f: f * k * 0.97, f2: f * k, glide: 0.03, dur: i === 5 ? 0.9 : 0.16, gain: 0.13, attack: 0.012 }); });
    bassHit(a, out, t + 0.78, { size: 0.5 });
  },
  /** A trombone that has given up. */
  lose(a, out, t) {
    [[0, 233], [0.36, 220], [0.72, 208]].forEach(([at, f]) => a.voice(out, t + at, [[0, f, 420, 900, 0], [0.05, f, 700, 1300, 1], [0.2, f, 480, 950, 0.7], [0.31, f * 0.985, 400, 800, 0]], { gain: 1.1 }));
    a.voice(out, t + 1.08, [[0, 196, 420, 900, 0], [0.06, 196, 720, 1300, 1], [0.8, 190, 520, 1000, 0.8], [1.3, 131, 380, 760, 0]], { gain: 1.2, vibrato: 9 });
    bassHit(a, out, t + 1.12, { size: 0.3 });
  },
};
