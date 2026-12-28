// Maps for this page. prepareLevel() makes one in a worker while the game keeps running, getLevel() hands it out. Where
// workers are refused, or one is not finished yet, the map is made right here: the result is the same, it only takes longer.
import { generateLevel } from './shared/level.js';
import { Sim } from './shared/sim.js';

const KEEP = 4, SILENT_MS = 12000;                           // a worker that has not answered by then never will
const ready = new Map(), waiting = new Map();                // seed -> level; seed -> { promise, done, timer }
let worker = null, attempt = 0;

/** From a file next to this one, or from a blob that loads it: pages without an origin may only do the latter. */
const STARTS = [
  url => new Worker(url, { type: 'module' }),
  url => {
    const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(url)};`], { type: 'text/javascript' }));
    return Object.assign(new Worker(blob, { type: 'module' }), { blob });
  },
];

function hire() {
  while (!worker && attempt < STARTS.length) {
    try {
      worker = STARTS[attempt](new URL('./level-worker.js', import.meta.url).href);
      worker.onmessage = ({ data: { seed, level } }) => finish(seed, level);
      worker.onerror = e => { e.preventDefault?.(); fire(); };
    } catch { attempt++; }
  }
  return worker;
}
/** This way of starting a worker does not work: the next one, or in the end this page, takes over its orders. */
function fire() {
  worker?.terminate();
  if (worker?.blob) URL.revokeObjectURL(worker.blob);
  worker = null; attempt++;
  for (const seed of waiting.keys()) order(seed);
}
function order(seed) { if (hire()) worker.postMessage(seed); else finish(seed); }

function finish(seed, level = ready.get(seed) ?? generateLevel(seed)) {
  const job = waiting.get(seed);
  if (!job) return;
  waiting.delete(seed);
  clearTimeout(job.timer);
  job.done(keep(seed, level));
}
function keep(seed, level) {
  ready.delete(seed); ready.set(seed, level);
  if (ready.size > KEEP) ready.delete(ready.keys().next().value);
  return level;
}

/** Resolves with the level. Call it as early as the seed is known. */
export function prepareLevel(seed) {
  if (ready.has(seed)) return Promise.resolve(keep(seed, ready.get(seed)));
  const known = waiting.get(seed);
  if (known) return known.promise;
  const job = { timer: setTimeout(() => { attempt = STARTS.length; fire(); }, SILENT_MS) };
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
