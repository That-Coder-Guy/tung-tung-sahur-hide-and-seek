// Houses for all rooms of this server, made in a thread of their own: on a small machine one takes seconds, and until it stood no game on the
// server would go on. The result does not depend on who made it. The thread shares the machine with the games, so it only works when there is a
// reason to: when there is no room at all, when somebody asks for one, and for the next round while everybody looks at the results.
import { Worker } from 'node:worker_threads';
import { FIRST_HOUSES } from '../public/js/first-houses.js';
import { PHASE } from '../public/js/shared/constants.js';
import { generateLevel } from '../public/js/shared/level.js';
import { adoptNav } from '../public/js/shared/nav.js';
import { Sim, nextSeed } from '../public/js/shared/sim.js';

const pick = n => Math.floor(Math.random() * n), any = () => pick(0x7fffffff);

/** max: how many houses to keep. @returns { SimClass (takes its houses from here), stock(), isBusy(): none for a new room yet, but soon, seed(): of the one for it, close() } */
export function createHouses(max) {
  const ready = new Map(), ordered = new Set();       // seed -> level, longest unused first; seeds the thread is busy with
  const quick = Object.keys(FIRST_HOUSES).map(Number), spares = [quick[pick(quick.length)], any()];       // the first is made in no time; the second gets the thread going
  let thread = new Worker(new URL('./house-thread.js', import.meta.url));
  thread.unref();
  const giveUp = err => { console.error('No thread for houses:', err); thread?.terminate(); thread = null; ordered.clear(); };       // then they are made right here
  thread.on('error', giveUp);
  thread.on('message', ({ seed, level, nav, error }) => {
    if (error) { giveUp(error); return; }
    if (!ordered.delete(seed)) return;                // it was just 'ready'
    adoptNav(level, nav); keep(seed, level);
  });

  function keep(seed, level) {
    ready.delete(seed); ready.set(seed, level);
    if (ready.size > max) ready.delete(ready.keys().next().value);
    return level;
  }
  const getLevel = seed => keep(seed, ready.get(seed) ?? generateLevel(seed));
  function order(seed) {
    if (!thread || ready.has(seed) || ordered.has(seed)) return;
    ordered.add(seed);
    thread.postMessage(seed);
  }
  const isComing = seed => { order(seed); return ordered.has(seed); };
  const stock = () => spares.forEach(order);
  stock();

  /** Until the next house stands, everything goes on as it is: the results stay up, or the round is played on. */
  class HouseSim extends Sim {
    constructor(options) { super({ ...options, getLevel }); }
    static restore(snapshot, options) { return Sim.restore(snapshot, { ...options, getLevel }); }
    setPhase(phase, ms) {
      super.setPhase(phase, ms);
      if (phase === PHASE.RESULTS) this.nextLevelReady = isComing(nextSeed(this.seed));             // if so, the simulation need not make it
    }
    tick(dt) {
      if (this.then && !isComing(nextSeed(this.seed))) { const go = this.then; this.then = null; this[go](); }
      super.tick(dt);
    }
    leaveResults() { if (isComing(nextSeed(this.seed))) this.then = 'leaveResults'; else super.leaveResults(); }
    toLobby() { if (isComing(nextSeed(this.seed))) this.then = 'toLobby'; else super.toLobby(); }
  }

  return {
    SimClass: HouseSim, stock,
    isBusy: () => isComing(spares[0]),
    seed() { spares.push(any()); return spares.shift(); },
    close: () => thread?.terminate(),
  };
}
