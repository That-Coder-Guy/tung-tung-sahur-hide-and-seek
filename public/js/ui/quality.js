// Picks a graphics level for this device and lowers the resolution while frames stay slow. Pure logic, no DOM.
export const SCALES = [1, 0.85, 0.7, 0.55];
const WINDOW_MS = 1000, SLOW_MS = 24, AWFUL_MS = 40, SMOOTH_MS = 18, CLIMB_AFTER = 20, HELPS = 0.93;

/** First guess before anything was measured. gpu = unmasked renderer name, or ''. @returns { low, step } */
export function guessQuality({ touch = false, gpu = '', memory = 8, cores = 8 } = {}) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) return { low: true, step: SCALES.length - 1 };
  const weak = /intel.*\bhd graphics|mali-[gt]?[4-7]\d\b|adreno.* [3-5]\d\d|powervr/i.test(gpu);
  return { low: touch || weak || memory <= 4 || cores <= 2, step: touch && weak ? 1 : 0 };
}

/**
 * Feed it every frame time. Steps down when a second and a half of frames is slow. A step up is tried once per rung, so
 * the total number of changes is bounded and it can never swing back and forth. If a lower resolution does not help
 * (busy processor, a display capped at 30 Hz), it gives the pixels back and stops.
 */
export class Governor {
  constructor(step = 0) { Object.assign(this, { step, floor: 0, tried: new Set(), useless: 0, exhausted: false, frozen: false, avg: 16 }); this.settle(); }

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
    this.slow = this.avg > SLOW_MS ? this.slow + (this.avg > AWFUL_MS ? 2 : 1) : 0;
    this.smooth = this.avg < SMOOTH_MS ? this.smooth + 1 : 0;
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
