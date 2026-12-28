// The silly beat of the lobby and of the last 30 seconds, and the bass hit. Everything is played by the building blocks of audio.js.
const LOOKAHEAD_S = 0.15;
const hz = note => 440 * 2 ** ((note - 69) / 12);
// sixteen steps a bar, four bars; bass and tune are MIDI notes, 0 = nothing
const KICK = 'x...x...x...x.x.', CLAP = '....x.......x...', HAT = '..x...x...x...xx';
const BASS = [[33, 0, 0, 33, 0, 0, 45, 0, 33, 0, 0, 36, 0, 0, 38, 0], [33, 0, 0, 33, 0, 0, 45, 0, 40, 0, 0, 39, 0, 0, 38, 0], [29, 0, 0, 29, 0, 0, 41, 0, 29, 0, 0, 33, 0, 0, 36, 0], [31, 0, 0, 31, 0, 0, 43, 0, 32, 0, 32, 0, 32, 0, 44, 0]];
const TUNE = [[69, 0, 69, 0, 0, 76, 0, 0, 75, 0, 0, 0, 0, 0, 0, 0], [69, 0, 69, 0, 0, 72, 0, 0, 71, 0, 0, 67, 0, 0, 0, 0], [65, 0, 65, 0, 0, 72, 0, 0, 71, 0, 0, 0, 0, 0, 0, 0], [68, 0, 68, 0, 71, 0, 74, 0, 80, 0, 0, 0, 0, 0, 0, 0]];
const BPM = { lobby: 122, final: 152 };

export class Beat {
  constructor() { this.mode = null; this.next = this.step = 0; }

  /** Keeps the next moments filled. mode: 'lobby' | 'final' | null; thunk(out, t, pitch, level) is the hollow log. */
  update(audio, out, mode, thunk) {
    const now = audio.ctx.currentTime;
    if (mode !== this.mode) { this.mode = mode; this.step = 0; this.next = now + 0.05; }
    if (!mode) return;
    if (this.next < now - 0.3) this.next = now;                // the page was asleep
    for (; this.next < now + LOOKAHEAD_S; this.next += 60 / BPM[mode] / 4) this.play(audio, out, this.next, this.step++, mode === 'final', thunk);
  }

  play(audio, out, t, step, final, thunk) {
    const k = step % 16, bar = (step >> 4) % 4, first = !final && step < 32;         // the lobby starts with two bars of bass and drums
    if (KICK[k] === 'x') audio.tone(out, t, { f: 170, f2: 46, glide: 0.07, dur: 0.2, gain: 0.9 });
    if (CLAP[k] === 'x') for (const late of [0, 0.012, 0.026]) audio.hiss(out, t + late, { f: 1500, q: 0.8, dur: late ? 0.13 : 0.02, gain: 0.45 });
    if (HAT[k] === 'x' || (final && k % 2)) audio.hiss(out, t, { type: 'highpass', f: 7000, dur: 0.035, gain: 0.16 });
    const low = BASS[bar][k], note = TUNE[bar][k];
    if (low) audio.tone(out, t, { type: 'triangle', f: hz(low + (final ? 2 : 0)) * 1.5, f2: hz(low + (final ? 2 : 0)), glide: 0.05, dur: 0.19, gain: 0.8 });      // boing
    if (note && !first) {
      if (bar === 3 && k === 8) audio.voice(out, t, [[0, hz(note - 12), 500, 900, 0], [0.05, hz(note - 12), 800, 1300, 1], [0.3, hz(note - 13), 500, 900, 0.8], [0.62, hz(note - 24), 350, 700, 0]], { gain: 0.9, vibrato: 8 });      // waaah
      else thunk(out, t, hz(note) / 236 / 1.5, 0.34);
    }
  }
}

let shaper = null;
/** The big dumb bass drop. It is driven hard, so that the small speaker of a phone still has something to play. size 0..1 */
export function bassHit(audio, out, t, { size = 1 } = {}) {
  shaper ??= Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 256 - 1) * 5));
  const drive = new WaveShaperNode(audio.ctx, { curve: shaper }), level = new GainNode(audio.ctx, { gain: 0.8 }), dur = 0.7 + size * 1.1;
  drive.connect(level).connect(out);
  audio.tone(drive, t, { f: 165, f2: 41, glide: 0.09, dur, gain: 0.9 });
  audio.tone(drive, t + 0.09, { f: 41, f2: 30, dur: dur * 0.9, gain: 0.7, attack: 0.02 });
  audio.hiss(out, t, { type: 'lowpass', f: 2600, f2: 180, dur: 0.16, gain: 1.1 });
  for (let i = 1; i <= Math.round(size * 3); i++) audio.tone(drive, t + i * 0.19, { f: 98 / (1 + i * 0.12), f2: 38, glide: 0.06, dur: 0.24, gain: 0.55 / i });      // the echo that makes it a joke
}
