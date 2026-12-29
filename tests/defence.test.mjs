// The kids' half of the rules, first part: searching, carrying, shooting, and the bat against bullets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM, ARMS, WOOD, SEARCH, THINGS, JOB, THING, RARE, PICKED_UP, getBoxes, reachesBox, boxDistance, thingNear, woodFor, isTrap } from '../public/js/shared/arms.js';
import { rollLoot } from '../public/js/shared/loot.js';
import { SCORE, SWING, rng } from '../public/js/shared/constants.js';
import { hitCode, slamCode, MAX_LOG, KEPT, BAYS_KEPT, PLACES } from '../public/js/shared/fracture.js';
import { getBreakables, getOpenings } from '../public/js/shared/breakables.js';
import { moveMods } from '../public/js/shared/sim.js';
import { Game, YARD, LANE, getMini } from './helpers/game.mjs';

const { GLOCK, SHOTGUN, BAZOOKA, FLASH, CLAYMORE, BEARTRAP, BRICKS, CLOCK } = ITEM;
const boxes = getBoxes(getMini(1));
/** Puts a kid in front of a box, on its free side. */
const before = (g, box, id = 'kid1') => {
  const { level } = g.sim, cells = [];
  for (let i = 0; i < 6400; i++) { const x = (i % 80 + 0.5) / 2, z = (Math.floor(i / 80) + 0.5) / 2; if (level.walkable[i] && reachesBox(g.sim.world, { x, y: 0, z }, box)) cells.push([boxDistance(box, { x, z }), x, z]); }
  const [, x, z] = cells.sort((p, q) => p[0] - q[0])[0];
  return g.put(id, x, z);
};
const search = (g, box, id = 'kid1') => before(g, box, id).act(id, 'search', box.index).step(SEARCH.ms);
const smash = (g, piece, byBat) => { const b = getBreakables(g.sim.level)[piece]; g.sim.wreck(g.sim.world.ruin.hit(hitCode(b, b.x, b.y, b.z, b.x + 1, b.y, b.z)), undefined, byBat); };

// ---- searching ----------------------------------------------------------------------------

test('searching takes a while, roots the kid, is heard once, and gives a trap the first time', () => {
  for (let secret = 0; secret < 12; secret++) {
    const g = new Game(2, { secret }), box = boxes[secret];
    before(g, box).act('kid1', 'search', box.index);
    assert.deepEqual([g.p().job, g.p().jobId, moveMods(g.sim, g.p()).frozen], [JOB.SEARCH, box.index, true]);
    g.step(SEARCH.ms - 50);
    assert.equal(g.sim.opened[box.index], false);
    g.step(50);
    assert.equal(g.sim.opened[box.index], true);
    assert.deepEqual([g.p().job, g.p().found, isTrap(g.p().bag[0][0]), g.p().bag[1][0]], [JOB.NONE, true, true, 0]);
    assert.equal(g.events('noise').filter(e => e.kind === 'loot').length, 1);
    assert.deepEqual(g.events('loot').map(({ by, box, item }) => [by, box, item]), [['kid1', box.index, g.p().bag[0][0]]]);
    g.act('kid1', 'search', box.index);
    assert.equal(g.p().job, 0, 'it is empty now');
  }
});

test('searching: letting go, walking off, using, swapping and being knocked down give nothing', () => {
  const box = boxes.find(b => b.type === 'fridge');
  for (const stop of [g => g.act('kid1', 'stop'), g => g.uplink('kid1', { x: g.p().x + 0.7 }), g => g.act('kid1', 'swap'), g => g.give('kid1', BEARTRAP).use(),
    g => g.sim.tumble(g.p(), { dx: 1, dz: 0, v: 1, up: 1, ms: 500, kind: 1 }), g => g.sim.catchHider(g.him, g.p())]) {
    const g = new Game(2).hunt();
    g.p().bag = [[CLOCK, 1], [BRICKS, 1]];
    before(g, box).act('kid1', 'search', box.index).step(600);
    assert.equal(g.p().job, JOB.SEARCH);
    stop(g);
    assert.equal(g.p().job, 0, `${stop}`);
    g.step(1500);
    assert.equal(g.sim.opened[box.index], false);
  }
});

test('searching: not through walls, from afar, in the air, hidden, twice at once, a broken or occupied box; not for Tung Tung', () => {
  const bed = boxes.find(b => b.type === 'bed'), shed = boxes.find(b => b.type === 'crate' && b.x > 30);
  const refused = (g, id, i, why) => { g.act(id, 'search', i); assert.equal(g.p(id).job, 0, why); };
  const g = new Game(2).hunt();
  refused(g.put('kid1', shed.x1 + 1, shed.z), 'kid1', shed.index, 'wall');
  refused(g.put('kid1', bed.x1 + 4, bed.z), 'kid1', bed.index, 'distance');
  refused(g.put('kid1', bed.x, bed.z1 + 0.5, 0, 3), 'kid1', bed.index, 'another floor');
  refused(before(g, bed), 'kid1', 99, 'no such box');
  g.p().air = true; g.sim.act(g.p(), [0, 'search', bed.index]); assert.equal(g.p().job, 0, 'in the air');
  before(g, bed, 'kid2').act('kid2', 'enter', bed.spot);
  refused(before(g, bed), 'kid1', bed.index, 'somebody sleeps in it');
  refused(g, 'kid2', bed.index, 'from inside');
  g.act('kid2', 'leave');
  refused(before(g, bed, 'tung'), 'tung', bed.index, 'Tung Tung');
  smash(before(g, bed), bed.piece, true);
  refused(g, 'kid1', bed.index, 'in pieces');
});

test('two at one box: whoever is done first gets it', () => {
  const g = new Game(2).hunt(), box = boxes.find(b => b.type === 'fridge');
  before(g, box).act('kid1', 'search', box.index).step(200);
  before(g, box, 'kid2').act('kid2', 'search', box.index).step(1000);
  assert.ok(g.p().bag[0][0] && !g.p('kid2').bag[0][0]);
  g.step(50);
  assert.equal(g.p('kid2').job, 0);
  assert.equal(g.events('loot').length, 1);
});

test('everything is full again when he wakes up; what has been drawn stays drawn, a search goes on', () => {
  const g = new Game(1), [a, b] = boxes;
  search(g, a);
  g.sim.drawn = [2, 1];
  before(g, b).step(g.sim.phaseEnd - g.t - 500).act('kid1', 'search', b.index).step(500);
  assert.deepEqual([g.sim.phase, g.sim.opened.some(Boolean), g.p().job], ['seeking', false, JOB.SEARCH]);
  g.step(700);
  assert.equal(g.sim.opened[b.index], true);
  assert.ok(g.sim.drawn[0] >= 2 && g.sim.drawn[1] >= 1);
});

test('loot: weights, limits, good boxes, first find', () => {
  const count = opts => { const rand = rng(5), n = Array(10).fill(0); for (let i = 0; i < 20000; i++) n[rollLoot(rand, opts)]++; return n.map(v => v / 20000); };
  const plain = count({ kids: 4 });
  for (const [item, share] of [[GLOCK, 0.16], [SHOTGUN, 0.08], [BAZOOKA, 0.02], [FLASH, 0.12], [CLAYMORE, 0.12], [BEARTRAP, 0.14], [BRICKS, 0.14], [CLOCK, 0.1], [ITEM.JUNK, 0.12]]) assert.ok(Math.abs(plain[item] - share) < 0.01, `${item}: ${plain[item]}`);
  const good = count({ kids: 4, good: true });
  assert.ok(good[ITEM.JUNK] === 0 && good[BAZOOKA] > 0.07);
  const first = count({ kids: 4, first: true, good: true });
  assert.ok(Math.abs(first[CLAYMORE] + first[BEARTRAP] + first[BRICKS] - 1) < 1e-9);
  const spent = count({ kids: 4, good: true, drawn: [RARE.shotgun(4), RARE.bazooka(4)] });
  assert.deepEqual([spent[SHOTGUN], spent[BAZOOKA]], [0, 0]);
  assert.deepEqual([1, 4, 5, 9].map(RARE.bazooka), [1, 1, 2, 2]);
});

test('nobody can work out what is in the furniture: it depends on the secret, which is nowhere in the snapshot', () => {
  const finds = secret => { const g = new Game(1, { secret }); return boxes.slice(0, 12).map(b => { search(g, b); return g.events('loot').at(-1)?.item; }).join(''); };
  assert.equal(finds(1), finds(1));
  assert.ok(new Set([1, 2, 3, 4].map(finds)).size > 2);
  const [a, b] = [1, 2 ** 31 + 5].map(secret => JSON.stringify(new Game(1, { secret }).sim.snapshot()));
  assert.equal(a, b);
});

test('the limits of rare finds hold on after a change of the host', () => {
  const g = new Game(1).hunt();
  g.sim.drawn = [3, 1];
  g.migrate();
  for (const b of boxes) { g.give('kid1', 0, 0); search(g, b); assert.ok(![SHOTGUN, BAZOOKA].includes(g.p().bag[0][0])); }
  assert.deepEqual(g.sim.drawn, [3, 1]);
  const h = new Game(9).hunt();
  for (let i = 0; i < 400; i++) h.sim.defence.roll({ good: true }, false);
  assert.deepEqual(h.sim.drawn, [3, 2]);
});

test('furniture in pieces: the bat takes the loot along, a blast spills it, but never onto a full floor', () => {
  const g = new Game(1).hunt(), indoors = boxes.filter(b => b.piece >= 0);
  smash(g, indoors[0].piece, true);
  assert.deepEqual([g.sim.opened[indoors[0].index], g.things().length], [true, 0]);
  for (const b of indoors.slice(1)) { smash(g, b.piece, false); assert.ok(g.sim.opened[b.index]); }
  assert.equal(g.things(THING.LYING).length, THINGS.lying);
  assert.ok(g.things().every(d => d.item >= 1 && d.item <= 8 && d.n === ARMS[d.item].n));
  const h = new Game(1).hunt(), box = boxes.find(b => b.type === 'sofa');
  search(h, box);
  const lay = h.things().length;
  smash(h, box.piece, false);
  assert.equal(h.things().length, lay, 'it was empty');
});

test('the slam spills loot as well', () => {
  const g = new Game(1).hunt();
  g.put('kid1', 2, 2).put('tung', 15, 17).him.ult = 1;
  g.act('tung', 'slam').step(2500);
  const gone = boxes.filter(b => b.piece >= 0 && g.sim.isBroken(b.piece));
  assert.ok(gone.length > 5 && gone.every(b => g.sim.opened[b.index]));
  assert.ok(g.things(THING.LYING).length > 3 && g.things(THING.LYING).length <= THINGS.lying);
});

// ---- carrying -------------------------------------------------------------------------------

test('bag: more of the same, a free slot, or a swap with the floor; new things go to the hand, what does not fit stays on the floor', () => {
  const g = new Game(1).hunt(), { defence } = g.sim, p = g.p();
  g.put('kid1', ...YARD);
  defence.give(p, GLOCK, 8); assert.deepEqual(p.bag, [[GLOCK, 8], [0, 0]]);
  defence.give(p, SHOTGUN, 2); assert.deepEqual(p.bag, [[SHOTGUN, 2], [GLOCK, 8]]);
  defence.give(p, GLOCK, 8); assert.deepEqual([p.bag, g.things().map(d => [d.item, d.n])], [[[SHOTGUN, 2], [GLOCK, 15]], [[GLOCK, 1]]]);
  g.act('kid1', 'take', g.things()[0].id); assert.equal(g.things().length, 1, 'fifteen is all he can carry');
  g.sim.things = [];
  defence.give(p, ITEM.JUNK, 1); assert.deepEqual(p.bag, [[SHOTGUN, 2], [GLOCK, 15]]);
  defence.give(p, CLOCK, 1); assert.deepEqual(p.bag, [[CLOCK, 1], [GLOCK, 15]]);
  assert.deepEqual(g.things().map(d => [d.item, d.n, d.mode]), [[SHOTGUN, 2, 0]]);
  g.step(1000); assert.equal(g.things().length, 1, 'both hands full: walking over it changes nothing');
  g.act('kid1', 'take', g.things()[0].id);
  assert.deepEqual([p.bag, g.things().map(d => d.item)], [[[SHOTGUN, 2], [GLOCK, 15]], [CLOCK]]);
  g.act('kid1', 'swap'); assert.deepEqual(p.bag, [[GLOCK, 15], [SHOTGUN, 2]]);
  g.act('kid1', 'swap'); assert.deepEqual(p.bag, [[GLOCK, 15], [SHOTGUN, 2]], 'too soon');
  g.step(250).act('kid1', 'swap'); assert.deepEqual(p.bag, [[SHOTGUN, 2], [GLOCK, 15]]);
  p.bag = [[SHOTGUN, 1], [GLOCK, 15]];
  g.step(1000).put('tung', 2, 2).use('kid1', { yaw: 1 });
  assert.deepEqual(p.bag, [[GLOCK, 15], [0, 0]], 'the other one moves up');
  g.act('kid1', 'swap'); assert.deepEqual(p.bag, [[GLOCK, 15], [0, 0]]);
});

test('walking over something picks it up, but not before it has landed, nor from afar', () => {
  const g = new Game(1).hunt().put('kid1', ...YARD).put('tung', 2, 38);
  g.sim.defence.lay(GLOCK, 8, { x: YARD[0], y: 0, z: YARD[1] + 0.5 });
  g.step(250); assert.equal(g.things().length, 1);
  g.step(100); assert.deepEqual([g.things().length, g.p().bag[0]], [0, [GLOCK, 8]]);
  assert.deepEqual(g.events('loot').map(e => [e.box, e.item]), [[127, GLOCK]]);
  g.sim.defence.lay(GLOCK, 8, { x: YARD[0], y: 0, z: YARD[1] + 0.8 });
  g.step(1000); assert.equal(g.things().length, 1);
  g.act('kid1', 'take', g.things()[0].id); assert.deepEqual([g.p().bag[0], g.things().map(d => d.n)], [[GLOCK, 15], [1]]);
  g.sim.things = []; g.step(250);
  g.sim.defence.lay(CLOCK, 1, { x: YARD[0], y: 0, z: YARD[1] + 3 });
  g.act('kid1', 'take', g.things()[0].id).act('kid1', 'take', 200); assert.equal(g.things().length, 1);
});

test('what fits nowhere cannot be taken, and is not offered', () => {
  const g = new Game(1).hunt().put('kid1', ...YARD).give('kid1', CLAYMORE, 2, [GLOCK, 15]), { bag } = g.p();
  g.sim.defence.lay(CLAYMORE, 1, { x: YARD[0], y: 0, z: YARD[1] + 0.4 });
  assert.equal(thingNear(g.S, g.p()), null);
  g.act('kid1', 'take', g.things()[0].id).step(500);
  assert.deepEqual([g.p().bag, g.things().length], [bag, 1]);
  g.p().bag = [[CLAYMORE, 1], [GLOCK, 15]];
  assert.equal(thingNear(g.S, g.p()).item, CLAYMORE);
  g.step(50); assert.deepEqual([g.p().bag[0], g.things().length], [[CLAYMORE, 2], 0]);
});

test('juggling things on the floor has a pace, and never pushes other news out of the list', () => {
  const g = new Game(1).hunt().put('kid1', ...YARD).give('kid1', GLOCK, 8, [CLOCK, 1]);
  g.sim.defence.lay(BRICKS, 1, { x: YARD[0], y: 0, z: YARD[1] + 0.4 });
  let seq = g.p().ack;
  for (let n = 0; n < 3; n++) g.uplink('kid1', { actions: Array.from({ length: 8 }, () => [++seq, 'take', g.things()[0].id]) });
  assert.equal(g.events('loot').length, 1);
  g.sim.emit('hit', { by: 'tung', target: 'kid1', x: 1, y: 0, z: 1 });
  for (let i = 0; i < 40; i++) g.sim.emit('loot', { by: 'kid1', box: PICKED_UP, item: GLOCK });
  assert.ok(g.S.events.length === 16 && g.S.events.some(e => e.type === 'hit'));
});

test('whoever leaves the game leaves his things, also from a hiding place', () => {
  const g = new Game(5).hunt().put('kid1', ...YARD).give('kid1', BAZOOKA, 1, [GLOCK, 8]);
  g.sim.removePlayer('kid1');
  assert.deepEqual(g.things().map(d => [d.item, d.n]), [[BAZOOKA, 1], [GLOCK, 8]]);
  const { exit } = g.sim.level.spots[0]; g.sim.things = [];
  g.put('kid2', exit.x, exit.z).give('kid2', FLASH).act('kid2', 'enter', 0); assert.equal(g.p('kid2').spot, 0);
  g.sim.removePlayer('kid2');
  g.put('kid3', exit.x, exit.z).step(500); assert.equal(g.p('kid3').bag[0][0], FLASH, 'beside the bed, not in it');
  g.sim.catchHider(g.him, g.p('kid4')); g.sim.things = []; g.sim.removePlayer('kid4'); assert.equal(g.things().length, 0);
});

test('whoever is bonked drops both things; a new round starts empty', () => {
  const g = new Game(2, { settings: { rounds: 2 } }).hunt().put('kid1', ...YARD);
  g.p().bag = [[GLOCK, 3], [CLAYMORE, 2]];
  g.sim.catchHider(g.him, g.p());
  assert.deepEqual([g.p().bag, g.things().map(d => [d.item, d.n])], [[[0, 0], [0, 0]], [[GLOCK, 3], [CLAYMORE, 2]]]);
  g.step(500).put('kid2', ...YARD).step(100);
  assert.ok(g.p('kid2').bag.every(s => s[0]), 'a present for the next one');
  g.sim.opened[3] = true; g.p('kid2').found = true; g.wood.falls = 1;
  g.sim.endRound('hiders', 'time'); g.sim.leaveResults();
  assert.deepEqual([g.sim.things, g.sim.opened.some(Boolean), g.sim.drawn, g.wood.falls, g.wood.hp], [[], false, [0, 0], 0, woodFor(2)]);
  assert.ok(g.sim.players.every(p => !p.found && p.bag.every(s => !s[0])));
});

test('at most 14 things set up and 10 lying: the oldest one of whoever has the most goes', () => {
  const g = new Game(3).hunt(), { defence } = g.sim;
  const set = (id, n) => { for (let i = 0; i < n; i++) defence.set(g.p(id), BRICKS, { x: 3 + i, y: 0, z: 3, yaw: 0 }, g.t + 1e6); };
  set('kid1', 6); set('kid2', 8); assert.equal(g.things().length, 14);
  const oldest = g.things().find(d => d.by === 'kid2').id;
  set('kid3', 1);
  assert.deepEqual([g.things().length, g.things().some(d => d.id === oldest)], [14, false]);
  for (let i = 0; i < 12; i++) defence.lay(GLOCK, 1 + i, { x: 30, y: 0, z: 3 });
  assert.deepEqual(g.things(THING.LYING).map(d => d.n), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(new Set(g.things().map(d => d.id)).size, 24);
  assert.ok(g.S);
});

// ---- shooting ---------------------------------------------------------------------------------

test('a Glock knocks four units of wood off him, slows him, and is heard; points for the wood', () => {
  const g = new Game(4).hunt().duel(8).give('kid1', GLOCK, 8), score = g.p().score;
  g.use();
  assert.deepEqual([g.wood.hp, g.p().bag[0][1], g.p().score - score], [woodFor(4) - 4, 7, 4 * SCORE.wood]);
  assert.equal(moveMods(g.sim, g.him).speed, 0.8);
  assert.ok(g.events('noise').some(e => e.kind === 'shot' && e.r === 18));
  assert.deepEqual([g.p().shotAt, g.p().shotItem], [g.t, GLOCK]);
  g.step(350).use();
  assert.equal(moveMods(g.sim, g.him).speed, 0.8, 'no stacking');
  assert.equal(g.events('noise').filter(e => e.kind === 'shot').length, 1, 'one noise in a while');
  g.step(650); assert.equal(moveMods(g.sim, g.him).speed, 1);
  assert.equal(g.p().status, 'alive');
});

test('every reason not to fire', () => {
  const fires = (g, over) => { const n = g.p().bag[0][1], at = g.p().shotAt; g.use('kid1', over); return g.p().shotAt !== at || g.p().bag[0][1] !== n; };
  const ready = () => new Game(2).hunt().duel(5).give('kid1', GLOCK, 8);
  assert.ok(fires(ready()));
  assert.ok(!fires(ready(), { item: SHOTGUN }), 'something else is in the hand');
  const g = ready().give('kid1', FLASH, 2); g.use(); assert.ok(!fires(g.step(300)), 'too early'); assert.ok(fires(g.step(50)), 'in time, given a bad line');
  const spot = ready(), { spots } = spot.sim.level; spot.put('kid1', spots[0].exit.x, spots[0].exit.z).act('kid1', 'enter', 0); assert.equal(spot.p().spot, 0); assert.ok(!fires(spot), 'from a hiding place');
  const down = ready(); down.p().stunUntil = down.t + 500; assert.ok(!fires(down), 'flat on his back');
  const bed = ready(); bed.sim.catchHider(bed.him, bed.p()); bed.give('kid1', GLOCK, 8); assert.ok(!fires(bed), 'in bed');
  const early = new Game(1).give('kid1', GLOCK, 8).put('kid1', ...YARD); assert.ok(!fires(early), 'before he has woken up');
  const him = ready(); him.give('tung', GLOCK, 8).act('tung', 'use', GLOCK, 0, 0, 0); assert.equal(him.p('tung').bag[0][1], 8);
  assert.ok(!fires(new Game(1).hunt().give('kid1', 0, 0), { item: GLOCK }), 'empty hands');
});

test('the rate of fire holds over a jittery line: early shots count, but run up a debt', () => {
  const g = new Game(4).hunt().duel(20).give('kid1', GLOCK, 15), t0 = g.t;
  for (let i = 0; i < 100; i++) { g.use(); g.step(50); }
  const fired = 15 - g.p().bag[0][1] || 15;
  assert.ok(fired <= Math.ceil((g.t - t0) / ARMS[GLOCK].cool) + 1);
  const h = new Game(4).hunt().duel(20).give('kid1', GLOCK, 15);
  h.use().step(50).use(); assert.equal(h.p().bag[0][1], 13, 'the second one was only early on the way');
  h.step(50).use(); assert.equal(h.p().bag[0][1], 13);
});

test('walls, floors, closed doors, boards and furniture stop bullets; open doors, glass, rails and other kids do not', () => {
  const g = new Game(2).hunt(), { level } = g.sim, door = level.doors[0], op = getOpenings(level).find(o => o.door === 0);
  const hits = (id = 'kid1') => { const { hp } = g.wood; g.give(id, GLOCK, 8).use(id); return g.wood.hp < hp; };
  assert.equal(door.axis, 'x');
  g.duel(4, { x: door.x, z: door.z - 2 });
  assert.ok(!hits(), 'closed door');
  g.sim.world.doors[0] = true; assert.ok(hits(), 'open door');
  g.sim.world.boards[op.index] = 2; assert.ok(!hits(), 'boards');
  g.sim.world.boards[op.index] = 0;
  g.duel(4, { x: door.x - 2, z: door.z - 2 }); assert.ok(!hits(), 'wall');
  g.duel(6).put('kid2', LANE[0], LANE[1] + 3); assert.ok(hits(), 'through the pyjamas of a friend'); assert.equal(g.p('kid2').status, 'alive'); assert.equal(g.p('kid2').stunUntil, 0);
  const pane = level.windows[0], glass = getBreakables(level).filter(b => b.kind === 'window')[0];
  g.duel(4, { x: pane.x, z: pane.z - 2 });
  g.p().yaw = 0; assert.ok(hits(), 'through the window');
  assert.ok(g.sim.isBroken(glass.id) && g.events('break').some(e => e.piece === glass.id && e.by === 'kid1'), 'which is gone now');
  g.duel(26.5, { z: 2, x: 37.5 }); assert.ok(!hits(), 'out of range');
});

test('glass breaks only while the list of impacts is short, bullets fly anyway', () => {
  const g = new Game(4).hunt(), pane = g.sim.level.windows[0], glass = getBreakables(g.sim.level).find(b => b.kind === 'window'), wall = getBreakables(g.sim.level).find(b => b.kind === 'wall' && b.box.x1 < 20);
  g.sim.world.ruin.log = Array.from({ length: 240 }, (_, i) => wall.code0 + i % wall.codes);
  g.duel(4, { x: pane.x, z: pane.z - 2 }).give('kid1', GLOCK, 8).use();
  assert.deepEqual([g.wood.hp, g.sim.isBroken(glass.id)], [woodFor(4) - 4, false]);
});

test('shotgun: strong up close, weak far away; three pellets push him, and the kid sits down', () => {
  const g = new Game(9).hunt().duel(2.5).give('kid1', SHOTGUN, 2), x = g.p().z;
  g.use('kid1', { pitch: 0.1 });
  assert.equal(woodFor(9) - g.wood.hp, 30);
  assert.deepEqual([g.wood.jolt.n, g.wood.jolt.kind, g.wood.joltUntil], [1, 0, g.t + 350]);
  assert.ok(moveMods(g.sim, g.him).frozen);
  assert.deepEqual([g.p().stunUntil, g.p().stunKind, g.p().stunDir], [g.t + 700, 2, 32]);
  assert.equal(g.p().z, x, 'his own page slides him');
  const h = new Game(9).hunt().duel(8.5).give('kid1', SHOTGUN, 2);
  h.use('kid1', { pitch: 0.03 });
  assert.ok(woodFor(9) - h.wood.hp > 0 && woodFor(9) - h.wood.hp <= 6 && !h.wood.jolt.n, `${woodFor(9) - h.wood.hp}`);
});

test('lag: a shot counts where the kid saw him, up to 600 ms back, also in the first message to a new host', () => {
  const run = (back, change) => {
    const g = new Game(4).hunt().duel(6).give('kid1', GLOCK, 8), rt = g.t;
    g.act('tung', 'none');
    for (let ms = 0; ms < back; ms += 50) { g.uplink('tung', { x: g.him.x + 0.25, moving: true }); g.step(50); }
    if (change) g.migrate();
    g.use('kid1', { rt });
    return g.wood.hp < woodFor(4);
  };
  assert.ok(run(200) && run(400) && run(550));
  assert.ok(!run(900), 'not for ever');
  const g = new Game(4).hunt().duel(6).give('kid1', GLOCK, 8).migrate();
  g.use('kid1', { rt: g.t - 200 });
  assert.equal(g.wood.hp, woodFor(4) - 4, 'no history yet');
});

test('the bat sends bullets away: from the front, while it is up, once a swing', () => {
  const g = new Game(4).hunt().duel(8, { yaw: Math.PI }).give('kid1', GLOCK, 15);
  g.act('tung', 'swing', Math.PI, 0, g.t).step(50).use();
  assert.deepEqual([g.wood.hp, g.events('clang').length], [woodFor(4), 1]);
  g.step(250).use(); assert.equal(g.wood.hp, woodFor(4)); assert.equal(g.events('clang').length, 1);
  g.step(350).use(); assert.equal(g.wood.hp, woodFor(4) - 4, 'the bat is down');
  const h = new Game(4).hunt().duel(8, { yaw: 0 }).give('kid1', GLOCK, 15);
  h.act('tung', 'swing', 0, 0, h.t).step(50).use();
  assert.equal(h.wood.hp, woodFor(4) - 4, 'from behind');
});

test('guns never touch a kid: everybody is still awake, unhurt and where he was', () => {
  const g = new Game(3).hunt().duel(6).put('kid2', LANE[0], LANE[1] + 4).put('kid3', LANE[0], LANE[1] + 5), was = JSON.stringify(['kid2', 'kid3'].map(id => { const { x, z, status, stunUntil } = g.p(id); return [x, z, status, stunUntil]; }));
  for (const item of [GLOCK, SHOTGUN]) { g.p().stunUntil = 0; g.give('kid1', item, 1).use(); }
  assert.equal(JSON.stringify(['kid2', 'kid3'].map(id => { const { x, z, status, stunUntil } = g.p(id); return [x, z, status, stunUntil]; })), was);
});

test('a full list of impacts refuses blasts, keeps room for furniture and still fits the wire', () => {
  const g = new Game(1).hunt(), { ruin, level } = g.sim.world, walls = getBreakables(level).filter(b => b.kind === 'wall');
  const log = []; for (const w of walls) for (let i = 0; i < 12 && log.length < PLACES; i++) log.push(w.code0 + i * 3);
  g.sim.wreck(ruin.sync(log));
  assert.equal(ruin.log.length, PLACES);
  g.sim.defence.blast({ x: 15, y: 0, z: 15 }, 4); assert.equal(ruin.log.length, PLACES);
  smash(g, boxes[0].piece, true); assert.equal(ruin.log.length, PLACES + 1);
  ruin.sync([...ruin.log, ...Array.from({ length: KEPT - 1 }, (_, i) => walls.at(-1).code0 + 50 + i)]);
  assert.equal(ruin.slamTo(slamCode(getBreakables(level), 3, 3, 0), 9).touched.size, 0);
  assert.equal(ruin.log.length, MAX_LOG - BAYS_KEPT, 'what is left is for bays that come down');
  assert.ok(g.S);
});
