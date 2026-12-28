// Fits the picture to the device: a first guess, then lower resolution while frames stay slow, and on phones a lower but
// steady frame rate when that is not enough. Pure logic, no DOM.
export const SCALES = [1, 0.85, 0.7, 0.55];
const WINDOW_MS = 1000, SLOW_MS = 24, AWFUL_MS = 40, SMOOTH_MS = 18, CLIMB_AFTER = 20, HELPS = 0.93;
const MIN_FRAME_MS = 10, CALM_MS = 33, LATE = 1.15;          // phones: never faster than this, never slower on purpose, and what counts as late
const HZ60 = 1000 / 60;

/**
 * First guess before anything was measured. gpu = unmasked renderer name, or ''.
 * @returns { low, step, pixels } pixels = how many to draw at most, for touch devices; their screens have three times as many
 */
export function guessQuality({ touch = false, gpu = '', memory = 8, cores = 8 } = {}) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) return { low: true, step: SCALES.length - 1, pixels: 6e5 };
  const weak = /intel.*\bhd graphics|mali-[gt]?[4-7]\d\b|adreno.* ([3-5]\d\d|6[01]\d)\b|powervr/i.test(gpu) || (touch && memory <= 3);
  return { low: touch || weak || memory <= 4 || cores <= 2, step: 0, pixels: weak ? 6e5 : 1e6 };
}

/** Canvas pixels per CSS pixel. */
export function pixelRatio({ w, h, dpr, step, high, touch, pixels }) {
  const cap = touch ? Math.max(1, Math.sqrt(pixels / (w * h))) : high ? 1.75 : 1.25;
  return Math.min(dpr, cap) * SCALES[step];
}

/**
 * Picks the display refreshes to draw on. A phone that draws every second one looks calmer, and stays cooler, than one that
 * misses every third. Set `calm` (battery nearly empty) or `resting` (menus) to have it at 30 frames a second. Elsewhere
 * than on touch devices every refresh is drawn.
 */
export class Pacer {
  constructor(touch = false) { Object.assign(this, { touch, calm: false, resting: false, every: 1, period: HZ60, last: -Infinity, tick: 0, gaps: [], tries: 1 }); }

  /** Time between two drawn frames when nothing is late. */
  get interval() { return this.period * (this.touch && (this.calm || this.resting) ? Math.max(this.every, Math.ceil((CALM_MS - 1) / this.period)) : this.every); }

  /** Once per animation frame. @returns whether to draw */
  due(now) {
    this.gaps.push(now - this.tick);
    this.tick = now;
    if (this.gaps.length === 40) {                                 // missed refreshes only make gaps longer, so look at the short ones
      this.period = Math.min(HZ60, Math.max(4, this.gaps.sort((a, b) => a - b)[8]));
      this.gaps = [];
      while (this.touch && this.period * this.every < MIN_FRAME_MS) this.every++;
    }
    if (now - this.last < this.interval - this.period / 2) return false;
    this.last = now;
    return true;
  }

  /** Goes to the next lower steady rate. False when there is none that still feels right. */
  slower() {
    if (!this.touch || this.interval > CALM_MS - 1) return false;
    this.every++;
    return true;
  }
  /** One more chance for the full rate, e.g. in the next round. */
  retry() { if (this.every > 1 && this.tries > 0) { this.tries--; this.every = 1; } }
}

/**
 * Feed it every frame time. Steps down when a second and a half of frames is slow. A step up is tried once per rung, so
 * the total number of changes is bounded and it can never swing back and forth. If a lower resolution does not help
 * (busy processor, a display capped at 30 Hz), it gives the pixels back and stops.
 */
export class Governor {
  constructor(step = 0) { this.start = step; this.avg = 16; this.restart(); }

  /** Start over. interval = the pace that is meant to be kept on a phone; elsewhere anything above 40 a second will do. */
  restart(interval = null) {
    Object.assign(this, { interval, step: this.start, floor: 0, tried: new Set(), useless: 0, exhausted: false, frozen: false });
    this.slowMs = interval ? interval * LATE : SLOW_MS; this.awfulMs = Math.max(AWFUL_MS, this.slowMs * 1.3); this.smoothMs = interval ? interval * 1.05 : SMOOTH_MS;
    this.settle();
  }
  /** Forget the current measurement, e.g. after a level load. */
  settle() { this.time = this.frames = this.slow = this.smooth = 0; this.skip = 5; this.before = null; }

  /** @returns true when `step` changed */
  frame(ms) {
    if (this.skip > 0) { this.skip--; return false; }
    this.time += ms; this.frames++;
    if (this.time < WINDOW_MS || this.frames < 4) return false;
    this.avg = this.time / this.frames;
    this.time = this.frames = 0;
    if (this.before !== null) {                                    // did the last step down pay off?
      this.useless = this.avg > this.before * HELPS ? this.useless + 1 : 0;
      this.before = null;
      if (this.useless >= 2) { this.useless = 0; this.exhausted = this.frozen = true; return this.go(Math.max(this.floor, this.step - 2)); }
    }
    this.slow = this.avg > this.slowMs ? this.slow + (this.avg > this.awfulMs ? 2 : 1) : 0;
    this.smooth = this.avg < this.smoothMs ? this.smooth + 1 : 0;
    if (this.slow >= 2) {
      this.slow = 0;
      if (this.step === SCALES.length - 1 || this.frozen) { this.exhausted = true; return false; }
      const was = this.avg;
      this.go(this.step + 1);
      this.before = was;
      return true;
    }
    if (this.smooth >= CLIMB_AFTER && this.step > this.floor && !this.frozen && !this.tried.has(this.step - 1)) {
      this.tried.add(this.step - 1);
      return this.go(this.step - 1);
    }
    return false;
  }

  go(step) { const changed = step !== this.step; this.step = step; this.settle(); return changed; }
}
