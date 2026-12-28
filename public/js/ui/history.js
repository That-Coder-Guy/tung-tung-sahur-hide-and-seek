// Interpolation buffer: remote players are drawn from the two snapshots around the render time.
import { angDiff } from '../shared/constants.js';

const KEEP_MS = 1500, MAX_AHEAD_MS = 120;

export class History {
  constructor() { this.clear(); }
  clear() { this.frames = []; }

  push(S) {
    if (this.frames.length && S.t <= this.frames.at(-1).t) {
      if (S.t > this.frames.at(-1).t - 1000) return;         // late or duplicate
      this.clear();                                          // a different timeline
    }
    this.frames.push({ t: S.t, players: new Map(S.players.map(p => [p.id, p])) });
    while (this.frames[0].t < S.t - KEEP_MS) this.frames.shift();
  }

  /** State of a player at sim time t; briefly extrapolated when snapshots are late. Never blends across a teleport. */
  sample(id, t) {
    const { frames } = this;
    let i = frames.length - 1;
    while (i > 0 && frames[i].t > t) i--;
    const a = frames[i]?.players.get(id), b = frames[i + 1]?.players.get(id);
    if (!a) return b ?? null;
    if (b && a.ep === b.ep) return blend(a, b, (t - frames[i].t) / (frames[i + 1].t - frames[i].t));
    const prev = frames[i - 1]?.players.get(id), late = t - frames[i].t;
    if (!b && late > 0 && prev && prev.ep === a.ep && a.moving) return blend(prev, a, 1 + Math.min(late, MAX_AHEAD_MS) / (frames[i].t - frames[i - 1].t));
    return a;
  }
}

function blend(a, b, k) {
  k = Math.max(0, k);
  const mix = key => a[key] + (b[key] - a[key]) * k;
  return { ...(k < 0.5 ? a : b), x: mix('x'), y: Math.max(0, mix('y')), z: mix('z'), yaw: a.yaw + angDiff(b.yaw, a.yaw) * Math.min(k, 1), pitch: mix('pitch') };
}
