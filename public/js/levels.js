// Maps for this page. prepareLevel() makes one in a worker while the game keeps running, getLevel() hands it out. Where
// workers are refused, or one is not finished yet, the map is made right here: the result is the same, it only takes longer.
import { generateLevel } from './shared/level.js';
import { adoptNav } from './shared/nav.js';
import { Sim } from './shared/sim.js';
import { startWorker } from './workers.js';

const KEEP = 4, SILENT_MS = 15000;                           // a worker that has not answered by then never will
const ready = new Map(), waiting = new Map();                // seed -> level; seed -> { promise, done, timer }
const listeners = new Set();
let worker = null;                                           // a promise of one, or of null

/** Tells about every map this page gets hold of, those it has already included. @returns stop() */
export function onLevel(tell) { for (const [seed, level] of ready) tell(seed, level); listeners.add(tell); return () => listeners.delete(tell); }

const hire = () => (worker ??= startWorker('level-worker.js').then(w => {
  if (!w) return null;
  w.onmessage = ({ data: { seed, level, nav } }) => { if (nav && waiting.has(seed)) adoptNav(level, nav); finish(seed, level); };
  w.onerror = e => { e.preventDefault?.(); fire(); };
  return w;
}));
/** It has died or gone quiet: this page takes over its orders. */
function fire() {
  worker?.then(w => w?.terminate());
  worker = Promise.resolve(null);
  for (const seed of waiting.keys()) finish(seed);
}
async function order(seed) {
  const w = await hire();
  if (w) w.postMessage(seed); else finish(seed);
}

function finish(seed, level = ready.get(seed) ?? generateLevel(seed)) {
  const job = waiting.get(seed);
  if (!job) return;
  waiting.delete(seed);
  clearTimeout(job.timer);
  job.done(keep(seed, level));
}
function keep(seed, level) {
  if (ready.get(seed) !== level) for (const tell of listeners) tell(seed, level);
  ready.delete(seed); ready.set(seed, level);
  if (ready.size > KEEP) ready.delete(ready.keys().next().value);
  return level;
}

/** Resolves with the level. Call it as early as the seed is known. */
export function prepareLevel(seed) {
  if (ready.has(seed)) return Promise.resolve(keep(seed, ready.get(seed)));
  const known = waiting.get(seed);
  if (known) return known.promise;
  const job = { timer: setTimeout(fire, SILENT_MS) };
  job.promise = new Promise(done => { job.done = done; });
  waiting.set(seed, job);
  order(seed);
  return job.promise;
}
/** The level, now. */
export const getLevel = seed => keep(seed, ready.get(seed) ?? generateLevel(seed));

/** The simulation for games this page hosts: it takes its maps from here. */
export class PageSim extends Sim {
  constructor(options) { super({ ...options, getLevel }); }
  static restore(snapshot, options) { return Sim.restore(snapshot, { ...options, getLevel }); }
}
