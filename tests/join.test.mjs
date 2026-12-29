// The house that comes down meets the kids who defend it: what a falling ceiling costs Tung Tung, and what becomes of traps, loot, blasts and bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID as N, STOREY_H, PHASE, rng } from '../public/js/shared/constants.js';
import { ARMS, CRUSH, ITEM, SEARCH, STUN, THING, WOOD, getBoxes, isDown, woodFor } from '../public/js/shared/arms.js';
import { COLLAPSE, warningOf } from '../public/js/shared/collapse.js';
import { generateLevel } from '../public/js/shared/level.js';
import { Ruin, slamCode, hitCode, PLACES, REACH_STEP } from '../public/js/shared/fracture.js';
import { floorUnder, overlaps } from '../public/js/shared/physics.js';
import { Game } from './helpers/game.mjs';

const NN = N * N, houses = new Map(), house = seed => houses.get(seed) ?? houses.set(seed, generateLevel(seed)).get(seed);
const cell = c => ({ x: (c % N + 0.5) / 2, z: (((c % NN) / N | 0) + 0.5) / 2 });
/** A round in a real house, everybody out of the way. */
const hunt = (seed, kids = 4) => { const g = new Game(kids, { get: house, seed }).hunt(); g.ids.forEach((id, i) => g.put(id, 2 + i, 38)); return g; };
/** Bays of the first floor with a free place above and below. */
function stages(g) {
  const { world } = g.sim, { ruin } = world, list = [];
  for (const b of ruin.frame.bays) if (!b.hall && b.storey === 1) {
    const c = b.cells.map(cell).find(({ x, z }) => [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].every(([u, v]) => ruin.frame.bayAt[Math.floor((x + u) * 2) + Math.floor((z + v) * 2) * N + NN] === b.id
      && !overlaps(world, x + u, STOREY_H + 0.01, z + v, 0.35, 2) && !overlaps(world, x + u, 0.01, z + v, 0.35, 2)));
    if (c) list.push({ ...c, bay: b.id, b });
  }
  return list;
}
/** Beats on a bay, as far from (x, z) as it goes, until it is in `phase`. */
function loosen(g, { bay, b, x, z }, phase = 3) {
  const { sim } = g, { ruin } = sim.world, far = b.cells.map(cell).sort((p, q) => Math.hypot(q.x - x, q.z - z) - Math.hypot(p.x - x, p.z - z))[0];
  const slab = ruin.pieces.find(p => p.kind === 'slab' && p.storey === 1 && p.box.x0 <= far.x && p.box.x1 >= far.x && p.box.z0 <= far.z && p.box.z1 >= far.z);
  for (let n = 0; ruin.phase(bay) < phase && n < 20; n++) sim.wreck(ruin.hit(hitCode(slab, far.x, STOREY_H, far.z, far.x, STOREY_H + 1, far.z)));
  assert.ok(ruin.phase(bay) >= phase);
}
const first = (seeds, f) => { let n = 0; for (const seed of seeds) { const g = hunt(seed), [at] = stages(g); if (at) { f(g, at, seed); n++; } } assert.ok(n >= 2, `${n} houses`); };

test('a ceiling on his head costs Tung Tung wood and 1.2 s, once in 3 s, and nothing while he is guarded; whatever he was up to is off', () => {
  first([1, 2, 4], (g, at) => {
    const { sim } = g, full = woodFor(4); g.put('tung', at.x, at.z); g.him.ult = 0.5;
    sim.crush(g.him, { bay: at.bay, how: 'under' });
    assert.deepEqual([g.wood.hp, g.him.stunKind], [full - CRUSH.under, STUN.CRUSH]); assert.ok(g.him.stunUntil === g.t + COLLAPSE.stunMs && g.wood.calmUntil >= g.him.stunUntil + WOOD.calmMs);
    assert.equal(g.events('knock').filter(e => e.target === 'tung').length, 1); assert.ok(g.S);
    const lies = g.him.stunUntil; g.step(500); sim.crush(g.him, { bay: at.bay, how: 'ride' });
    assert.deepEqual([g.wood.hp, g.him.stunUntil], [full - CRUSH.under - CRUSH.ride, lies], 'in his rest it takes wood, but his feet stay his own');
    g.wood.guardUntil = g.t + 2000; sim.crush(g.him, { bay: at.bay, how: 'under' }); assert.equal(g.wood.hp, full - CRUSH.under - CRUSH.ride);
  });
});

test('no single fall of the house fells him from whole, and it can end a ring of wood: that is a fall like any other', () => {
  for (let kids = 1; kids <= 9; kids++) assert.ok(CRUSH.under + CRUSH.ride < woodFor(kids) / 1.9);
  const g = hunt(1), [at] = stages(g); g.wood.hp = 10; g.sim.crush(g.him, { bay: at.bay, how: 'under' });
  assert.deepEqual([g.wood.falls, isDown(g.wood, g.t), g.events('timber').length], [1, true, 1]);
  g.wood.falls = WOOD.falls - 1; g.wood.guardUntil = 0; g.wood.hp = 5; g.sim.crush(g.him, { bay: at.bay, how: 'under' }); g.step(WOOD.timberMs);
  assert.deepEqual([g.sim.phase, g.sim.results.reason], [PHASE.RESULTS, 'timber']);
});

test('the kid whose blast brings a sagging ceiling down gets the wood; what comes down by itself is nobody\'s', () => {
  let mine = 0;
  for (const seed of [1, 2, 4, 6, 7, 9, 11, 12]) {
    const g = hunt(seed), { sim } = g, { ruin } = sim.world;
    for (const at of stages(g)) {
      if (ruin.snapped[at.bay] || ruin.phase(at.bay) > 2) continue; loosen(g, at, 2); if (ruin.phase(at.bay) !== 2) continue;
      for (let i = 0; i < 4 && ruin.phase(at.bay) < 3; i++) sim.defence.blast({ x: at.x + i % 2, y: 0.5, z: at.z + (i >> 1) }, ARMS[ITEM.BAZOOKA].reach, g.p('kid1'));
      if (ruin.phase(at.bay) < 3) continue;
      g.put('tung', at.x, at.z); g.put('kid1', 3, 38); const score = g.p('kid1').score, hp = g.wood.hp; let took = 0;
      for (let ms = 0; ms < 4500 && !took; ms += 50) { g.put('tung', at.x, at.z); g.step(50); took = hp - g.wood.hp; }
      if (!took) continue;
      assert.equal(took, CRUSH.under); assert.equal(sim.collapse.blame.get(at.bay), 'kid1'); assert.ok(g.p('kid1').score - score >= CRUSH.under, `${g.p('kid1').score - score} points`); mine++; break;
    }
  }
  assert.ok(mine >= 3, `${mine}`);
  first([1, 2, 4], (g, at) => { loosen(g, at); g.put('tung', at.x, at.z); const was = g.ids.slice(1).map(id => g.p(id).score); g.step(3600); assert.ok(g.sim.world.ruin.snapped[at.bay]); assert.equal(g.sim.collapse.blame.size, 0); assert.ok(g.ids.slice(1).every((id, i) => g.p(id).score - was[i] <= 4), 'only the seconds they are awake'); });
});

test('a blast strains the house but seldom brings anything down alone, even right beside a wall: claymore under 10 %, bazooka under 25 %', () => {
  for (const [item, most] of [[ITEM.CLAYMORE, 0.1], [ITEM.BAZOOKA, 0.25]]) {
    let runs = 0, fell = 0, worn = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const level = house(seed), r = rng(seed * 31), blank = new Ruin(level), walls = blank.pieces.filter(p => p.kind === 'wall' && p.storey === 0 && p.core === 'stud');
      for (let i = 0; i < 12; i++) {
        const w = walls[Math.floor(r() * walls.length)], ruin = new Ruin(level); if (!w) continue;
        ruin.slamTo(slamCode(ruin.pieces, w.x + 0.3, w.z + 0.3, 0), ARMS[item].reach * REACH_STEP, PLACES); runs++; fell += ruin.overdue().length > 0; worn += ruin.frame.bays.some((_, b) => ruin.phase(b) > 0);
      }
    }
    assert.ok(runs > 50); assert.ok(fell / runs <= most, `${ITEM.CLAYMORE === item ? 'claymore' : 'bazooka'}: ${fell} of ${runs}`); assert.ok(worn / runs > 0.3, `${worn} of ${runs} leave something sagging`);
  }
});

test('traps, bags and clocks on a floor that falls end up on what is there then: none floats, none is lost or doubled, and the trap still bites', () => {
  first([1, 2, 4, 6], (g, at) => {
    const { sim } = g, d = sim.defence, { world } = sim;
    d.add({ item: ITEM.BEARTRAP, mode: THING.SET, x: at.x, y: STOREY_H, z: at.z, by: 'kid1' }); d.lay(ITEM.GLOCK, 9, { x: at.x + 0.5, y: STOREY_H, z: at.z });
    const ids = sim.things.map(t => t.id); g.step(50); assert.ok(ids.length === 2 && sim.things.every(t => Math.abs(t.y - STOREY_H) < 0.1)); loosen(g, at); g.step(warningOf(at.bay, sim.seed) + 200);
    assert.ok(world.ruin.snapped[at.bay]); const ours = sim.things.filter(t => ids.includes(t.id)); assert.deepEqual(ours.map(t => [t.item, t.n]).sort(), [[ITEM.GLOCK, 9], [ITEM.BEARTRAP, 1]].sort());
    for (const t of sim.things) { assert.ok(t.y < STOREY_H - 1, `${t.y}`); assert.ok(Math.abs(t.y - floorUnder(world, t.x, t.y + 0.1, t.z, 0.1)) < 0.01, 'on the floor'); }
    const trap = ours.find(t => t.item === ITEM.BEARTRAP); g.step(3000); g.put('tung', trap.x, trap.z + 0.2, 0, trap.y).step(100); assert.ok(g.events('snap').length === 1 && g.wood.foot, 'it bites');
  });
});

test('furniture on a floor that falls: nobody searches it in mid-air, what was in it comes out once at the most, and what had been emptied stays empty', () => {
  let full = 0, empty = 0, cut = 0;
  for (let seed = 1; seed <= 14; seed++) {
    const g = hunt(seed), { sim } = g, { ruin } = sim.world, boxes = getBoxes(sim.level).filter(b => b.y > 1 && b.y < 4);
    for (const at of stages(g)) {
      const on = boxes.filter(b => !ruin.isGone(b.piece) && ruin.frame.bayAt[Math.floor(b.x * 2) + Math.floor(b.z * 2) * N + NN] === at.bay); if (on.length < 1 || ruin.snapped[at.bay]) continue;
      const [a, b] = on; if (b) sim.opened[b.index] = true;
      const things = sim.things.length, shut = getBoxes(sim.level).filter(q => !sim.opened[q.index] && !ruin.isGone(q.piece)); loosen(g, at); g.step(warningOf(at.bay, sim.seed) - 400);
      g.put('kid2', a.x, a.z, 0, a.y); Object.assign(g.p('kid2'), { job: 1, jobId: a.index, jobAt: g.t }); g.step(900);
      assert.ok(ruin.snapped[at.bay]); if (!ruin.isGone(a.piece)) continue;                                              // it stood across the edge
      const found = () => g.events('loot').filter(e => e.box === a.index).length;
      assert.deepEqual([g.p('kid2').job, found(), sim.opened[a.index]], [0, 0, true]); cut++;
      const spilled = shut.filter(q => ruin.isGone(q.piece)).length; assert.ok(sim.things.length - things <= spilled, `${sim.things.length - things} things from ${spilled}`); full += sim.things.length > things; if (b && ruin.isGone(b.piece)) empty++;
      g.act('kid2', 'search', a.index).step(SEARCH.ms + 100); assert.equal(found(), 0, 'nothing is left in it');
      for (const t of sim.things) assert.ok(Math.abs(t.y - floorUnder(sim.world, t.x, t.y + 0.1, t.z, 0.1)) < 0.01); break;
    }
  }
  assert.ok(cut >= 5 && full >= 3 && empty >= 2, `${cut} cut short, ${full} spilled, ${empty} empty ones`);
});

test('whoever is held, dazed or lying goes down with the floor under him, and only down', () => {
  first([1, 2, 4], (g, at) => {
    const { sim } = g; loosen(g, at); g.put('tung', at.x, at.z, 0, STOREY_H); g.step(100); g.wood.holdUntil = g.t + 9000;
    g.uplink('tung', { x: at.x + 0.3, y: 1, z: at.z }); assert.equal(g.him.y, STOREY_H, 'there is still a floor');
    while (!sim.world.ruin.snapped[at.bay]) g.step(50);
    const floor = floorUnder(sim.world, at.x, STOREY_H - 0.5, at.z, 0.3); g.uplink('tung', { x: at.x + 3, y: floor }); assert.equal(g.him.y, STOREY_H, 'not three metres to the side');
    g.uplink('tung', { y: floor - 0.4 }); assert.ok(Math.abs(g.him.y - floor) < 0.3 && g.him.x === at.x, `${g.him.y}`);
  });
});
