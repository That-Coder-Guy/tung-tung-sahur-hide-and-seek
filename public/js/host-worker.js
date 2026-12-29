// Runs practice games away from the page: rules, bots and the breaking of the house. net/solo.js is the other end.
// In: ['level', seed, level, nav], ['start', game, seed, snapshot | null], ['state', encoded client state], ['pause', on], ['end'], ['stop'].
// Out: 'ready' once, then ['snapshot', game, encoded snapshot].
import { HostRunner } from './net/host.js';
import { generateLevel } from './shared/level.js';
import { adoptNav } from './shared/nav.js';
import { Sim } from './shared/sim.js';

const KEEP = 3, levels = new Map();
const keep = (seed, level) => {
  levels.delete(seed); levels.set(seed, level);
  if (levels.size > KEEP) levels.delete(levels.keys().next().value);
  return level;
};
const getLevel = seed => keep(seed, levels.get(seed) ?? generateLevel(seed));
class WorkerSim extends Sim {
  constructor(options) { super({ ...options, getLevel }); }
  static restore(snapshot, options) { return Sim.restore(snapshot, { ...options, getLevel }); }
}
const clock = { now: () => performance.now(), every: (ms, fn) => { const id = setInterval(fn, ms); return () => clearInterval(id); } };

let runner = null;
const orders = {
  level(seed, level, nav) { if (levels.has(seed)) return; if (nav) adoptNav(level, nav); keep(seed, level); },
  start(game, seed, restore) {
    runner?.stop();
    runner = new HostRunner({ clock, seed, restore, peers: new Set(['me']), SimClass: WorkerSim, onSnapshot: encoded => postMessage(['snapshot', game, encoded]) });
    runner.publish();
  },
  state(cs) { runner?.admit('me', cs); },
  pause(on) { runner?.setPaused(on); },
  end() { runner?.endRound(); },
  stop() { runner?.stop(); runner = null; },
};
onmessage = ({ data: [order, ...args] }) => orders[order](...args);
postMessage('ready');
