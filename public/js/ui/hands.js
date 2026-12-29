// The slow jobs of the local player: search, nail up, pull boards off. One tap (or one press of E or B) starts one and it goes on by itself.
// It begins on the screen at once; the host confirms or refuses it a moment later. Pure logic, no DOM.
import { BOARD, clamp } from '../shared/constants.js';
import { JOB, SEARCH } from '../shared/arms.js';

const UNHEARD_MS = 1200, GONE_MS = 500;      // the host said no if it has not begun by then, or no longer reports the job for so long (it may be the previous one)
const QUIET_MS = 1000;                       // time for a 'stop' to reach the host and come back
const WANT_MS = 900;                         // tapped in the middle of a jump: it begins when he has landed
const LATE_MS = 900;                         // the ring is full: the host only needs a moment longer
export const REST = 0.3;                     // a stick pushed less than this is at rest
const lasts = job => (job.kind === 'search' ? SEARCH.ms : job.pry ? BOARD.pryMs : BOARD.buildMs);
const codeOf = job => (job.kind === 'search' ? JOB.SEARCH : JOB.BOARD);

export class Hands {
  /** act(type, ...args) sends an action to the host. */
  constructor(act) { this.act = act; this.reset(); }
  reset() { this.job = this.last = this.want = null; this.quietUntil = 0; }

  /** Tapped: { kind: 'search' | 'board', id, pry }. Another job under way is dropped, the same one goes on. */
  begin({ kind, id, pry = false }, t) {
    if (this.job?.kind === kind && this.job.id === id) return;
    if (this.job) this.stop(t);
    this.want = { kind, id, pry, until: t + WANT_MS };
  }

  /**
   * Once per frame. s = { t, me, S, move (0..1 how far the stick is pushed), able (may use the hands), grounded (slow jobs need that), blocked (somebody stands in that opening) }.
   * Walking stops a job only after the stick was at rest once, so one can run up to a door and nail it shut.
   * @returns 'start' | 'knock' | 'done' | 'lost' | null
   */
  step(s) {
    const { t, me } = s;
    if (this.job) return this.work(s);
    if (this.want && (t > this.want.until || !s.able)) this.want = null;
    if (this.want && s.grounded !== false) return this.start(this.want, t);
    if (me.job && t > this.quietUntil) this.stop(t);                        // the host thinks we are still at it
    return null;
  }
  start({ kind, id, pry }, t) {
    this.want = null;
    this.job = { kind, id, pry, at: t, seen: t, patience: UNHEARD_MS, rested: false, knocks: 0, full: false };
    this.act(kind, id);
    return 'start';
  }

  work(s) {
    const { t, me, S } = s, { job } = this, search = job.kind === 'search', left = search ? null : S.boards[job.id];
    if (search ? S.opened[job.id] : left > 0 !== job.pry) return this.end('done');
    if (me.job === codeOf(job) && me.jobId === job.id) { job.seen = t; job.patience = GONE_MS; job.at += (me.jobAt - job.at) * 0.2; }
    if (s.move < REST) job.rested = true;
    job.full ||= t - job.at >= lasts(job);
    if (!s.able || s.grounded === false || (job.rested && s.move >= REST && !job.full) || t - job.seen > job.patience || t - job.at > lasts(job) + LATE_MS || (job.patience === UNHEARD_MS && s.blocked)) { this.stop(t); return 'lost'; }
    const knocks = search || job.pry ? 0 : Math.min(Math.floor((t - job.at) / BOARD.knockEveryMs), Math.ceil(BOARD.buildMs / BOARD.knockEveryMs) - 1);
    if (knocks <= job.knocks) return null;
    job.knocks = knocks;
    return 'knock';
  }

  end(how) { this.last = this.job; this.job = null; return how; }
  /** Let go of it, e.g. to jump or to shoot. */
  stop(t) { this.act('stop'); this.quietUntil = t + QUIET_MS; this.want = null; if (this.job) this.end(); }
  /** 0..1 of the job under way. */
  progress(t) { return this.job ? jobProgress(this.job, t) : 0; }
}

/** 0..1 for { kind, at, pry }. */
export const jobProgress = (job, t) => clamp((t - job.at) / lasts(job), 0, 1);
