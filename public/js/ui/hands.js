// The key E (and B) as the local player feels it. One rule for every thing in the house: a tap is quick (open, hide, pick up), holding
// is slow (search, nail up, pull boards off). A slow job starts on the screen at once; the host confirms or refuses it a moment later.
// Pure logic, no DOM.
import { BOARD, clamp } from '../shared/constants.js';
import { HOLD_MS, JOB, SEARCH } from '../shared/arms.js';

const UNHEARD_MS = 1200, GONE_MS = 500;      // the host said no if it has not begun by then, or no longer reports the job for so long (it may be the previous one)
const QUIET_MS = 1000;                       // time for a 'stop' to reach the host and come back
const FAR_MS = 700;                          // held for so long and nothing has happened: he has to know why
const LATE_MS = 900;                         // let go when the ring is full: the host only needs a moment longer
const lasts = job => (job.kind === 'search' ? SEARCH.ms : job.pry ? BOARD.pryMs : BOARD.buildMs);
const codeOf = job => (job.kind === 'search' ? JOB.SEARCH : JOB.BOARD);

export class Hands {
  /** act(type, ...args) sends an action to the host. */
  constructor(act) { this.act = act; this.reset(); }
  reset() { this.job = this.press = this.tapped = null; this.spent = { e: false, b: false }; this.quietUntil = 0; }

  /**
   * Once per frame. s = { t, me, S, held (E is down), pressed (it went down since the last frame, however briefly), move (0..1 how far the
   * stick is pushed), rest (what still counts as resting), able (may use the hands), grounded
   * (stands on something: slow jobs need that), target (findTarget), panic (Tung Tung is close: quick
   * things only), board (B is down), opening (findOpening, for B) }.
   * Every job needs a new key press, and movement only stops it after the stick was at rest once, so one can run up to a door and nail it shut.
   * @returns 'tap' (this.tapped = what to do) | 'start' | 'knock' | 'done' | 'lost' | 'far' (held at a full box out of reach) | null
   */
  step(s) {
    const { t, me } = s;
    if (!s.held || s.pressed) this.spent.e = false;                            // pressed anew counts even if no frame came between the two
    if (!s.board) this.spent.b = false;
    if (this.job) return this.work(s);
    if (me.job && t > this.quietUntil) this.stop(t);                        // the host thinks we are still at it
    const tap = this.finger(s);
    if (tap) return tap;
    if (s.board && !this.spent.b && s.able && s.grounded !== false) {
      const { opening } = s;
      if (opening && !opening.blocked && (opening.pry || me.planks > 0)) return this.start({ kind: 'board', id: opening.o.index, pry: opening.pry }, 'b', t);
    }
    return null;
  }

  /** E without a job under way. */
  finger({ t, S, held, pressed, able, target, panic, grounded }) {
    const { press } = this;
    if (!press) {
      if (!pressed || this.spent.e) return null;
      if (!able) return null;
      const tap = target?.tap ?? null, hold = this.slow(target, panic, grounded);
      // a hiding place that can be searched as well hides whoever taps, never whoever holds, even if his hands do not get into it from here
      const full = tap?.kind === 'spot' && !panic && target.box && !S.opened[target.box.index];
      if (tap && !hold && !full) return this.tap(tap);
      if (!held) return tap ? this.tap(tap) : null;                          // down and up again within a frame
      if (hold && !tap) return this.start(hold, 'e', t);
      this.press = { at: t, tap, full };
      return null;
    }
    if (!able) { this.press = null; return null; }
    if (!held) { this.press = null; return press.tap && t - press.at < HOLD_MS ? this.tap(press.tap) : null; }
    if (t - press.at < HOLD_MS) return null;
    const hold = this.slow(target, panic, grounded);                                   // pressed on the way there: it begins on arrival
    if (hold) return this.start(hold, 'e', t);
    if (!press.full || press.told || t - press.at < FAR_MS || !target?.box) return null;
    press.told = true;
    return 'far';
  }
  /** What holding would do: nothing while he is close, except at a window, where there is nothing quicker to do. */
  slow(target, panic, grounded = true) { const hold = (grounded && target?.hold) || null; return panic && hold && !(hold.kind === 'board' && !target.tap) ? null : hold; }
  tap(what) { this.tapped = what; this.press = null; this.spent.e = true; return 'tap'; }
  /** The press was for something else, e.g. to answer the call. */
  swallow() { this.press = null; this.spent.e = true; }

  start({ kind, id, pry = false }, key, t) {
    this.press = null;
    this.job = { kind, id, pry, key, at: t, seen: t, patience: UNHEARD_MS, rested: false, knocks: 0, full: false };
    this.act(kind, id);
    return 'start';
  }

  work(s) {
    const { t, me, S } = s, { job } = this, search = job.kind === 'search', left = search ? null : S.boards[job.id];
    if (search ? S.opened[job.id] : left > 0 !== job.pry) return this.end('done');
    if (me.job === codeOf(job) && me.jobId === job.id) { job.seen = t; job.patience = GONE_MS; job.at += (me.jobAt - job.at) * 0.2; }
    if (s.move < s.rest) job.rested = true;
    job.full ||= t - job.at >= lasts(job);
    const down = job.key === 'b' ? s.board : s.held;
    if ((!down && !job.full) || !s.able || s.grounded === false || (job.rested && s.move >= s.rest && !job.full) || t - job.seen > job.patience || t - job.at > lasts(job) + LATE_MS
      || (job.patience === UNHEARD_MS && job.key === 'b' && s.opening?.blocked)) { this.stop(t); return 'lost'; }
    const knocks = search || job.pry ? 0 : Math.min(Math.floor((t - job.at) / BOARD.knockEveryMs), Math.ceil(BOARD.buildMs / BOARD.knockEveryMs) - 1);
    if (knocks <= job.knocks) return null;
    job.knocks = knocks;
    return 'knock';
  }

  end(how) { this.last = this.job; this.job = null; this.spent[this.last.key] = true; return how; }
  /** Let go of it, e.g. to jump or to shoot. */
  stop(t) { this.act('stop'); this.quietUntil = t + QUIET_MS; if (this.job) this.end(); }
  /** 0..1 of the job under way. */
  progress(t) { return this.job ? jobProgress(this.job, t) : 0; }
}

/** 0..1 for { kind, at, pry }. */
export const jobProgress = (job, t) => clamp((t - job.at) / lasts(job), 0, 1);
