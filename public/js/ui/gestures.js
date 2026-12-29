// What fingers mean, before anybody knows what lies under them: a tap or a look, how far the stick is pushed, sneaking with it, and
// climbing out of a hiding place. Pure logic, no DOM. All times are the `timeStamp` of the event, never the time it was handled.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const TAP = { slop: 12, openMs: 300, restMs: 300 };       // px a tap may wander, how long a tap on nothing in particular may take, after how long a sign goes off by itself
export const STICK = { radius: 50, dead: 8, least: 20, edge: 70, run: 0.97, walk: 0.85, reach: 75 };      // px; run and walk: how far pushed he starts and stops running
const SNEAK = { to: 0.5, off: 0.6, ms: 180 }, OUT = { push: 0.6, rest: 0.3, ms: 250 };

/** Every finger (or the mouse) on the picture. What it landed on is kept with it: that is what it means, wherever the picture has gone since. */
export class Taps {
  constructor() { this.fingers = new Map(); }
  /** half: 'stick' | 'look'. Set by whoever looks up what is there: pick, sure (no hurry: a sign, a thing, him), quick (a sign: does not wait for the lift). */
  down(id, x, y, at, half) { const f = { id, x, y, at, half, nx: x, ny: y, far: 0, pick: null, sure: false, quick: false, done: false }; this.fingers.set(id, f); return f; }
  /** -> the finger if it has just become a drag */
  move(id, x, y) {
    const f = this.fingers.get(id); if (!f) return null;
    f.nx = x; f.ny = y;
    const was = f.far; f.far = Math.max(was, Math.hypot(x - f.x, y - f.y));
    return was <= TAP.slop && f.far > TAP.slop ? f : null;
  }
  /** -> the finger if that was a tap which has not done its work yet, otherwise null */
  up(id, at) {
    const f = this.fingers.get(id); this.fingers.delete(id);
    return f && !f.done && f.far <= TAP.slop && (f.sure || at - f.at <= TAP.openMs) ? f : null;
  }
  cancel(id) { this.fingers.delete(id); }
  clear() { this.fingers.clear(); }
  /** Fingers that press a sign long enough. Each comes once; lifting it does nothing more. */
  held(t) { const out = []; for (const f of this.fingers.values()) if (f.quick && !f.done && f.far <= TAP.slop && t - f.at >= TAP.restMs) { f.done = true; out.push(f); } return out; }
}

/** The finger that looks around. Its first `slack` px turn nothing, so that a tap never moves the picture; they are paid back over the next ones, so that nothing is lost and nothing jumps. */
export const looker = (x, y, at, slack = TAP.slop) => ({ x, y, at, slack, owed: 0 });
/** -> [dx, dy, speed in px per ms] to turn by, or null */
export function lookBy(look, x, y, at) {
  const dx = x - look.x, dy = y - look.y, far = Math.hypot(dx, dy), speed = far / Math.max(4, at - look.at);
  if (far <= look.slack || !far) return null;
  const first = look.slack > 0, pay = first ? 0 : Math.min(look.owed, far), k = first ? 0 : (far + pay) / far;
  Object.assign(look, { x, y, at, slack: 0, owed: first ? far : look.owed - pay });
  return first ? null : [dx * k, dy * k, speed];
}

/** The stick. It begins where the thumb lands and does nothing for 8 px. Near the edge of the screen a shorter way is a full push. */
export class Stick {
  constructor(id, x, y, w, h) { Object.assign(this, { id, ox: x, oy: y, w, h, x: 0, y: 0, push: 0, run: false }); }
  move(x, y) {
    let dx = x - this.ox, dy = y - this.oy; const px = Math.hypot(dx, dy);
    if (px < STICK.dead) { this.x = this.y = this.push = 0; this.run = false; return this; }
    if (px > STICK.reach) { const k = 1 - STICK.reach / px; this.ox += dx * k; this.oy += dy * k; dx -= dx * k; dy -= dy * k; }      // follows a thumb that wanders off, so turning back is quick
    const full = (d, room) => (d ? Math.abs(d) / clamp(room - 6, STICK.least, STICK.radius) : 0), sx = full(dx, dx < 0 ? this.ox : this.w - this.ox), sy = full(dy, dy < 0 ? this.oy : this.h - this.oy);
    const p = Math.hypot(sx, sy), len = Math.hypot(dx, dy);
    this.push = Math.min(1, p); this.run = p > (this.run ? STICK.walk : STICK.run);
    this.x = dx / len * this.push; this.y = dy / len * this.push;
    return this;
  }
  /** Where to draw it: the ring stays clear of the edges, the knob is in it. */
  get ring() { const at = (v, size) => clamp(v, STICK.edge, size - STICK.edge); return { x: at(this.ox, this.w), y: at(this.oy, this.h), dx: this.x * STICK.radius, dy: this.y * STICK.radius }; }
}

/** A kid whose stick is pushed only a little for a moment sneaks, also after letting go, until it is pushed further. */
export class Sneaker {
  constructor() { this.clear(); }
  clear() { this.on = false; this.since = null; }
  step(push, t) {
    if (push > SNEAK.off) this.clear();
    else if (push > 0 && push <= SNEAK.to) { this.since ??= t; if (t - this.since >= SNEAK.ms) this.on = true; } else this.since = null;
    return this.on;
  }
}

/** Out of a hiding place: the stick has been at rest since he got in, and is then pushed for a moment. */
export class PushOut {
  constructor() { this.clear(); }
  clear() { this.rested = false; this.since = null; }
  /** -> true once */
  step(push, t) {
    if (push < OUT.rest) this.rested = true;
    if (!this.rested || push < OUT.push) { this.since = null; return false; }
    this.since ??= t;
    if (t - this.since < OUT.ms) return false;
    this.clear(); return true;
  }
}
