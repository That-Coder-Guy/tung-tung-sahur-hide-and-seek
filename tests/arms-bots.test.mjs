// Bots and the arsenal, and the host's secret.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM, JOB, THING, getBoxes, isTrap } from '../public/js/shared/arms.js';
import { PHASE } from '../public/js/shared/constants.js';
import { Sim } from '../public/js/shared/sim.js';
import { generateLevel } from '../public/js/shared/level.js';
import { HostRunner } from '../public/js/net/host.js';
import { getMini, LANE } from './helpers/game.mjs';

const { GLOCK, SHOTGUN, FLASH, BEARTRAP, CLAYMORE, CLOCK } = ITEM, [X, Z] = LANE;

/** Two or more bots and nobody else, in the round, with whatever the test wants them to have. */
function party(seed, { kids = 1, get = getMini } = {}) {
  const sim = new Sim({ seed, getLevel: get, secret: seed });
  sim.addPlayer('human', { name: 'Tester' });
  sim.act(sim.player('human'), [1, 'settings', { bots: kids + 1, seekerMode: 'bot', hideSec: 10 }]);
  sim.startMatch(); sim.removePlayer('human');
  return sim;
}
function meeting(seed, d, kid = {}) {
  const sim = party(seed);
  while (sim.phase === PHASE.HIDING) sim.step(50);
  sim.step(2000);
  const him = sim.seeker, p = sim.players.find(q => q.role === 'hider');
  p.spot = -1; sim.things = [];
  sim.place(him, X, 0, Z); sim.place(p, X, 0, Z + d);
  for (const [q, yaw] of [[him, Math.PI], [p, 0]]) { q.yaw = sim.aux.get(q.id).actor.yaw = yaw; sim.aux.get(q.id).brain.yaw = null; sim.aux.get(q.id).brain.reset(sim.aux.get(q.id).brain.round); }
  Object.assign(p, { bag: [[0, 0], [0, 0]], useReadyAt: 0, stunUntil: 0 }, kid);
  return { sim, him, p, brain: sim.aux.get(p.id).brain, his: sim.aux.get(him.id).brain };
}
const until = (sim, ms, done) => { for (let t = 0; t < ms && !done(); t += 50) sim.step(50); return done(); };

test('get ready: kid bots search, set traps on his way, and are hidden in time', () => {
  let searched = 0, traps = 0, hidden = 0, kids = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const level = generateLevel(seed), sim = party(seed, { kids: 5, get: () => level });
    sim.settings.hideSec = 25; sim.phaseEnd = sim.t + 25000;
    while (sim.phase === PHASE.HIDING) { sim.step(50); if (sim.phase === PHASE.HIDING) { searched = Math.max(searched, 0); sim.opened.count = sim.opened.filter(Boolean).length; } }
    searched += sim.opened.count;
    traps += sim.things.filter(d => d.mode === THING.SET && isTrap(d.item)).length;
    const free = sim.players.filter(p => p.role === 'hider'); kids += free.length;
    hidden += free.filter(p => p.spot >= 0 || Math.hypot(p.x - sim.seeker.x, p.z - sim.seeker.z) > 6 || Math.abs(p.y - sim.seeker.y) > 2).length;
  }
  assert.ok(searched >= kids, `${searched} boxes for ${kids} kids`);
  assert.ok(traps >= kids * 0.3, `${traps} traps from ${kids} kids`);
  assert.ok(hidden >= kids * 0.85, `${hidden} of ${kids} out of his way`);
});

test('kid bots shoot in short bursts, hit about half, and then run', () => {
  let shots = 0, wood = 0, fights = 0, ran = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { sim, p, him, brain } = meeting(seed, 8, { bag: [[GLOCK, 15], [0, 0]] });
    sim.aux.get(him.id).brain.seek = () => {};
    brain.nerve = 1;
    const hp = sim.wood.hp;
    until(sim, 1900, () => false);
    const n = 15 - p.bag[0][1]; shots += n; fights += n > 0;
    wood += hp - sim.wood.hp;
    assert.ok(n <= 8, `${n} shots without a rest`);
    until(sim, 1500, () => false); ran += Math.hypot(p.x - X, p.z - Z - 8) > 1;
  }
  assert.ok(fights >= 10 && ran >= 8, `${fights} fought, ${ran} ran`);
  assert.ok(wood / 4 > shots * 0.3 && wood / 4 < shots * 0.95, `${wood / 4} of ${shots} shots hit`);
});

test('chased kid bots use a flash or drop a trap behind themselves', () => {
  let flashes = 0, traps = 0;
  for (let seed = 1; seed <= 8; seed++) for (const item of [FLASH, BEARTRAP]) {
    const { sim, p, brain } = meeting(seed, 5, { bag: [[item, 1], [0, 0]] });
    brain.threat = { x: X, y: 0, z: Z, t: sim.t, seen: true, spotted: true, d: 5, seenT: sim.t };
    const used = until(sim, 3000, () => sim.things.some(d => d.by === p.id) || p.status !== 'alive') && p.bag[0][0] !== item && p.status === 'alive';
    if (item === FLASH) flashes += used; else traps += used;
  }
  assert.ok(flashes >= 5 && traps >= 4, `${flashes} flashes, ${traps} traps of 8`);
});

test('a kid bot with its hands in a drawer lets go when he comes in', () => {
  const box = getBoxes(getMini(1)).find(b => b.type === 'crate' && b.x > 30);
  const { sim, p, him, brain } = meeting(3, 8);
  sim.place(p, box.x0 - 0.6, 0, box.z); sim.place(him, box.x0 - 5.5, 0, box.z);
  p.yaw = sim.aux.get(p.id).actor.yaw = Math.PI / 2; him.yaw = sim.aux.get(him.id).actor.yaw = -Math.PI / 2;
  brain.yaw = null;
  sim.act(p, [0, 'search', box.index]);
  assert.equal(p.job, JOB.SEARCH);
  sim.step(600);
  assert.ok(!sim.opened[box.index] && !p.job);
});

test('the Tung Tung bot notices more than half of the traps, and walks round those', () => {
  let noticed = 0, sprung = 0, both = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const { sim, p, him, his } = meeting(seed, 25);
    sim.place(p, 3, 0, 3); sim.aux.get(p.id).brain.hide = () => {};
    const d = sim.defence.set(p, BEARTRAP, { x: X, y: 0, z: Z + 5, yaw: 0 }, sim.t);
    his.seek = function () { this.watchTraps(); this.goTo({ x: X, y: 0, z: Z + 10 }, { sprint: true }); };
    until(sim, 5000, () => sim.wood.holdUntil > 0 || him.z > Z + 9);
    const seen = his.judged.get(d.id), caught = sim.wood.holdUntil > 0;
    noticed += seen; sprung += caught; both += seen && caught;
  }
  assert.ok(noticed >= 9 && noticed <= 20, `${noticed} of 24 noticed`);
  assert.ok(both <= 1 && sprung >= 24 - noticed - 2, `${sprung} sprung, ${both} of them known`);
});

test('the Tung Tung bot: bats bullets back now and then, hunts who shot, stumbles about blind', () => {
  let parried = 0, hunted = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { sim, p, him, his, brain } = meeting(seed, 5, { bag: [[GLOCK, 15], [0, 0]] });
    brain.hide = () => {}; his.lookForHiders = () => {};
    sim.act(p, [0, 'use', GLOCK, 0, 0.05, sim.t]); sim.step(100);
    parried += him.swingAt > 0;
    hunted += his.lead?.kind === 'shot';
  }
  assert.ok(parried >= 4 && parried <= 19, `${parried} of 30`);
  assert.ok(hunted >= 20, `${hunted} of 30`);
  const { sim, him, his, p } = meeting(5, 3);
  sim.aux.get(p.id).brain.hide = () => {};
  sim.wood.blindUntil = sim.t + 3000;
  sim.step(1500);
  assert.equal(his.target, null);
  assert.ok(Math.hypot(him.x - X, him.z - Z) > 0.5, 'he walks on');
});

test('every host makes up a secret of its own, and hands it on to a simulation it has to start again', () => {
  const seen = [], clock = { now: () => 0, every: () => () => {} };
  class Fake extends Sim { constructor(o) { super(o); seen.push(o.secret); } }
  const opts = { clock, seed: 1, SimClass: Fake }, runner = new HostRunner(opts), other = new HostRunner(opts);
  assert.ok(Number.isInteger(runner.secret) && runner.secret !== other.secret);
  assert.deepEqual(seen, [runner.secret, other.secret]);
  const text = JSON.stringify([runner.encoded, runner.sim.snapshot()]);
  assert.ok(!text.includes(String(runner.secret)));
  let handed; const { restore } = Sim;
  class Again extends Sim { static restore(S, o) { handed = o.secret; return restore.call(this, S, o); } }
  const next = new HostRunner({ clock, restore: runner.sim.snapshot(), term: 2, SimClass: Again });
  assert.equal(handed, next.secret);
  for (const r of [runner, other, next]) r.stop?.();
});
