// Steady clock + timers. Hidden tabs throttle setTimeout/setInterval to >= 1 s, which would freeze a peer-hosted game,
// so in browsers the ticks come from a tiny Worker (blob URL). Falls back to normal timers when workers are not allowed.
// Everything in net/ takes a `clock` with this shape, so tests can drive it with virtual time:
//   now() -> ms (monotonic), every(ms, fn) -> stop(), after(ms, fn) -> cancel()

const WORKER_SRC = `
const timers = new Map();
onmessage = ({ data: [op, id, ms] }) => {
  if (op === 'every') timers.set(id, setInterval(() => postMessage(id), ms));
  else if (op === 'after') timers.set(id, setTimeout(() => { timers.delete(id); postMessage(id); }, ms));
  else if (op === 'stop') { clearInterval(timers.get(id)); clearTimeout(timers.get(id)); timers.delete(id); }
};
postMessage('ready');`;

function plainStart({ op, ms, fire }) {
  const h = op === 'every' ? setInterval(fire, ms) : setTimeout(fire, ms);
  return () => (op === 'every' ? clearInterval(h) : clearTimeout(h));
}

/** Timers driven by a Worker, or null if this environment has none. Timers survive a worker that dies or never starts. */
function createWorkerTimers(WorkerClass) {
  if (!WorkerClass || typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function') return null;
  const jobs = new Map();           // id -> { op, ms, fire, stopPlain? }
  let nextId = 1, failed = false, ready = false, worker;
  const fallBack = () => {
    if (failed) return;
    failed = true;
    try { worker?.terminate(); } catch { /* already gone */ }
    for (const job of jobs.values()) job.stopPlain = plainStart(job);
  };
  try {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    worker = new WorkerClass(url);
    worker.onmessage = ({ data }) => {
      if (data === 'ready') { ready = true; URL.revokeObjectURL(url); } else if (!failed) jobs.get(data)?.fire();
    };
    worker.onerror = e => { e.preventDefault?.(); fallBack(); };
    setTimeout(() => { if (!ready) fallBack(); }, 3000);
  } catch { return null; }

  return (op, ms, fn) => {
    const id = nextId++;
    const job = { op, ms, fire: () => { if (op === 'after') jobs.delete(id); fn(); } };
    jobs.set(id, job);
    if (failed) job.stopPlain = plainStart(job); else worker.postMessage([op, id, ms]);
    return () => {
      if (!jobs.delete(id)) return;
      if (job.stopPlain) job.stopPlain(); else worker.postMessage(['stop', id]);
    };
  };
}

export function createClock({ WorkerClass = globalThis.document ? globalThis.Worker : undefined } = {}) {
  const start = createWorkerTimers(WorkerClass) ?? ((op, ms, fire) => plainStart({ op, ms, fire }));
  return {
    now: () => performance.now(),
    every: (ms, fn) => start('every', ms, fn),
    after: (ms, fn) => start('after', ms, fn),
  };
}

let shared = null;
/** The page-wide clock (one worker, created on first use). */
export const systemClock = () => (shared ??= createClock());

/**
 * Smooth estimate of the host's sim time as seen through a jittery link.
 * push(t) for every snapshot, now() per frame. The estimate sits at the typical arrival time of snapshots (so rendering
 * INTERP_MS behind it has data on both sides), slews instead of jumping, never runs backwards within one timeline, and
 * holds still shortly after the newest snapshot when the host stalls or migrates.
 */
export class SimClock {
  static WINDOW = 30;          // snapshots averaged, about 2 s
  static LATE_OK = 74;         // a snapshot this much later than the estimate still arrives before INTERP_MS runs out
  static MAX_AHEAD = 400;      // how far past the newest snapshot the clock may coast
  static JUMP = 2500;          // larger errors are a new timeline (or a long sleep): snap

  constructor(clock) { this.clock = clock; this.reset(); }

  reset() { this.offsets = []; this.target = null; this.value = 0; this.last = 0; this.newest = 0; }

  push(t) {
    const local = this.clock.now(), o = t - local;
    const mean = this.offsets.length ? this.offsets.reduce((a, b) => a + b, 0) / this.offsets.length : o;
    if (Math.abs(o - mean) > 600) this.offsets.length = 0;       // the host stalled or changed: old samples mislead
    this.offsets.push(o);
    if (this.offsets.length > SimClock.WINDOW) this.offsets.shift();
    const sorted = [...this.offsets].sort((a, b) => a - b);
    const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    this.newest = t;
    const first = this.target === null;
    this.target = Math.min(avg, sorted[Math.floor(sorted.length * 0.1)] + SimClock.LATE_OK);
    if (first || Math.abs(local + this.target - this.value) > SimClock.JUMP) { this.value = local + this.target; this.last = local; }
  }

  now() {
    if (this.target === null) return 0;
    const local = this.clock.now(), dt = local - this.last;
    this.last = local;
    const err = local + this.target - (this.value + dt);
    // up to 2x speed when behind, down to 0.1x when ahead: invisible for jitter-sized errors, always monotonic
    const slew = dt * Math.max(-0.9, Math.min(1, err / 500));
    const step = dt + (Math.abs(slew) > Math.abs(err) ? err : slew);
    this.value = Math.max(this.value, Math.min(this.value + step, this.newest + SimClock.MAX_AHEAD));
    return this.value;
  }
}
