// What a falling floor does to people, and that it falls for everybody: full log, new host, late joiner, bad connection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID as N, STOREY_H, PHASE, SLAM } from '../public/js/shared/constants.js';
import { generateLevel } from '../public/js/shared/level.js';
import { Sim } from '../public/js/shared/sim.js';
import { COLLAPSE, warningOf, dangerAt, isUnder } from '../public/js/shared/collapse.js';
import { Ruin, slamCode, hitCode, THINGS, MAX_LOG } from '../public/js/shared/fracture.js';
import { makeWorld, applyChange, overlaps, floorUnder } from '../public/js/shared/physics.js';
import { encodeSnapshot, decodeSnapshot } from '../public/js/shared/protocol.js';

const DT = 50, NN = N * N, houses = new Map(), house = seed => houses.get(seed) ?? houses.set(seed, generateLevel(seed)).get(seed);
const wire = S => decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(S))));
function hunt(seed, hiders = ['a', 'b']) {
  const level = house(seed), sim = new Sim({ seed: 1, getLevel: () => level }); for (const id of ['s', ...hiders]) sim.addPlayer(id, { name: id });
  Object.assign(sim.settings, { bots: 0, hideSec: 10, seekSec: 400 }); sim.startMatch(); while (sim.phase !== PHASE.SEEKING) sim.step(DT);
  hiders.forEach((id, i) => sim.place(sim.player(id), 3 + i, 0, 38));
  const events = [];
  return { level, sim, events, p: id => sim.player(id), run: ms => { for (let t = 0; t < ms; t += DT) { const last = sim.eventId; sim.step(DT); events.push(...sim.log.filter(e => e.id > last && !events.some(o => o.id === e.id)).map(e => ({ ...e, seen: sim.t }))); } } };
}
/** A bay over a room with a spot to stand on it and right under it: { bay, x, z, y }. */
function stage(sim, size = 40) {
  const { ruin } = sim.world;
  for (const b of ruin.frame.bays) if (!b.hall && b.storey === 1 && b.n >= size) for (const c of b.cells) {
    const x = (c % N + 0.5) / 2, z = (((c % NN) / N | 0) + 0.5) / 2; if ([[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8], [0, 0]].every(([u, v]) => ruin.frame.bayAt[Math.floor((x + u) * 2) + Math.floor((z + v) * 2) * N + NN] === b.id && !overlaps(sim.world, x + u, STOREY_H + 0.01, z + v, 0.4, 2) && !overlaps(sim.world, x + u, 0.01, z + v, 0.4, 2))) return { bay: b.id, x, z, y: STOREY_H, b };
  }
  return null;
}
/** Beats on the bay, away from (x, z), until it gives way. */
function loosen(sim, { bay, x, z, b }) {
  const { ruin } = sim.world; let n = 0;
  const far = b.cells.map(c => ({ x: (c % N + 0.5) / 2, z: (((c % NN) / N | 0) + 0.5) / 2 })).sort((p, q) => Math.hypot(q.x - x, q.z - z) - Math.hypot(p.x - x, p.z - z))[0], y = STOREY_H, slab = ruin.pieces.find(p => p.kind === 'slab' && p.storey === 1 && p.box.x0 <= far.x && p.box.x1 >= far.x && p.box.z0 <= far.z && p.box.z1 >= far.z);
  while (ruin.phase(bay) < 3 && n < 20) { sim.wreck(ruin.hit(hitCode(slab, far.x, y, far.z, far.x, y + 1, far.z))); n++; }
  assert.equal(ruin.phase(bay), 3); return n;
}

test('two seconds of warning; the rider and whoever is under it lie down for 1.2 s, whoever has left does not; Tung Tung too; nobody is caught', () => {
  let rides = 0, under = 0;
  for (const seed of [1, 2, 4, 6, 7, 9]) {
    const g = hunt(seed, ['a', 'b', 'c']), { sim } = g, at = stage(sim); if (!at) continue;
    const { ruin } = sim.world; loosen(sim, at); const t0 = sim.t, warn = warningOf(at.bay, sim.seed);
    sim.place(g.p('a'), at.x, at.y, at.z); sim.place(g.p('b'), at.x, 0, at.z); sim.place(g.p('s'), at.x + 0.6, at.y, at.z); sim.place(g.p('c'), at.x - 0.6, at.y, at.z);
    assert.ok(warn >= 2000 && warn <= 2700); g.run(1900); assert.ok(!ruin.snapped[at.bay], 'not before'); assert.equal(g.events.filter(e => e.type === 'knock').length, 0);
    sim.place(g.p('c'), 3, 0, 36); g.run(warn - 1900 + 3 * DT); assert.ok(ruin.snapped[at.bay], 'and not later'); const down = sim.t;
    // The players' clients let them fall: here by hand, as their reports would.
    for (const id of ['a', 's']) { const p = g.p(id); p.air = true; } g.run(400); for (const id of ['a', 's']) { const p = g.p(id); Object.assign(p, { y: floorUnder(sim.world, p.x, 1, p.z, 0.3), air: false }); }
    g.run(1000); const knocks = g.events.filter(e => e.type === 'knock');
    for (const id of ['a', 's']) { const k = knocks.filter(e => e.target === id); assert.equal(k.length, 1, `${id} goes down once`); assert.ok(g.p(id).stunUntil >= k[0].seen + 1200 - DT && g.p(id).stunUntil <= down + 800 + 1200 + 2 * DT); rides++; }
    const b = knocks.filter(e => e.target === 'b'); assert.equal(b.length, 1); assert.ok(Math.abs(b[0].seen - down - 600) <= 3 * DT, `${b[0].seen - down} ms after`); under++;
    assert.equal(knocks.filter(e => e.target === 'c').length, 0, 'c was gone in time');
    g.run(4000); assert.equal(sim.players.filter(p => p.role === 'hider' && p.status === 'alive').length, 3); assert.ok(sim.t - t0 < 20000);
    for (const id of ['a', 'b', 's']) { const p = g.p(id); assert.ok(p.stunUntil < sim.t); assert.ok(!overlaps(sim.world, p.x, p.y + 0.25, p.z, 0.2, 1), 'free to move'); }
  }
  assert.ok(rides >= 6 && under >= 3, `${rides} rides, ${under} under it`);
});

test('after a slam nothing falls until the kids have been back on their feet for a second', () => {
  let falls = 0;
  for (const seed of [1, 3, 5, 8]) for (const n of [0, 1]) {
    const g = hunt(seed), { sim } = g, room = g.level.rooms.filter(r => r.kind !== 'shed' && r.storey === 0).sort((a, b) => b.cells - a.cells)[n]; sim.place(g.p('s'), room.x, 0, room.z); sim.place(g.p('a'), room.x + 1.2, 0, room.z); g.p('s').ult = 1; sim.act(g.p('s'), [1, 'slam']);
    let first = Infinity; for (let t = 0; t < SLAM.windupMs + 8000; t += DT) { g.run(DT); if (sim.world.ruin.snapped.some(Boolean)) first = Math.min(first, sim.t); } const impact = g.events.find(e => e.type === 'impact'), knock = g.events.find(e => e.type === 'knock' && e.target === 'a'); assert.ok(impact, 'he slammed');
    if (!isFinite(first)) continue;
    falls++; assert.ok(first >= impact.t + COLLAPSE.afterSlamMs - DT, `${first - impact.t} ms after the impact`);
    if (knock) assert.ok(impact.t + COLLAPSE.afterSlamMs - (knock.t + SLAM.stunMs) >= 1000 - 2 * DT, `${impact.t + COLLAPSE.afterSlamMs - (knock.t + SLAM.stunMs)} ms on its feet`);
  }
  assert.ok(falls >= 4, `${falls}`);
});

test('a snap finds its place in a full log; a late joiner and a new host in the middle of the warning see the same ruin and the same fall', () => {
  let done = 0;
  for (const seed of [1, 4, 7]) {
    const g = hunt(seed), { sim } = g, at = stage(sim); if (!at) continue; const { ruin } = sim.world, wall = ruin.pieces.filter(p => p.kind === 'wall');
    loosen(sim, at); sim.wreck(ruin.sync([...ruin.log, ...wall.flatMap(p => Array.from({ length: 6 }, (_, i) => p.code0 + i * 3))  .slice(0, 143)]));      // one blow each: nothing opens
    while (ruin.entries < THINGS) { const t = ruin.pieces.find(p => p.kind === 'prop' && !ruin.isGone(p.id)) ?? ruin.pieces.find(p => ['rail', 'hedge', 'window'].includes(p.kind) && !ruin.isGone(p.id)); if (!t) break; const k = ruin.entries; sim.wreck(ruin.hit(hitCode(t, t.x, t.y, t.z, t.x, t.y + 1, t.z))); if (ruin.entries === k) break; }
    assert.ok(ruin.entries >= 144); g.run(1000); assert.ok(!ruin.snapped[at.bay]);
    const S = wire(sim.snapshot()), late = makeWorld(g.level); applyChange(late, late.ruin.sync(S.log)); assert.equal(late.ruin.checksum(), ruin.checksum()); assert.equal(late.ruin.phase(at.bay), 3);
    const next = Sim.restore(S, { term: 2, getLevel: () => g.level, peers: new Set(['s', 'a', 'b']) }), took = next.t; assert.equal(next.world.ruin.checksum(), ruin.checksum());
    while (!next.world.ruin.snapped[at.bay] && next.t - took < 5000) next.step(DT); assert.ok(next.t - took >= 1900 && next.t - took <= 2800, `${next.t - took} ms after taking over`);
    g.run(1900); assert.ok(ruin.snapped[at.bay]); assert.ok(ruin.log.length <= MAX_LOG);
    const settle = s => { for (let i = 0; i < 200; i++) s.step(DT); return s.world.ruin; }; assert.equal(settle(next).checksum(), settle(sim).checksum(), 'in the end both have the same house'); applyChange(late, late.ruin.sync(wire(sim.snapshot()).log)); assert.equal(late.ruin.checksum(), ruin.checksum());
    done++;
  }
  assert.ok(done >= 2, `${done}`);
});

test('with 40 % of the snapshots lost and all of them late, everybody sees the same house in the end, on both machines the same pieces lie on the floor', () => {
  for (const seed of [2, 5]) {
    const g = hunt(seed), { sim } = g, falls = r => { const q = new Ruin(g.level); q.slamTo(slamCode(q.pieces, r.x, r.z, 0), 9); return q.overdue().length > 0; }, room = g.level.rooms.find(r => r.kind !== 'shed' && r.storey === 0 && falls(r)), far = makeWorld(g.level), box = w => w.rubble.map(b => [b.x0, b.z0, b.y0, b.x1, b.z1, b.y1].map(v => v.toFixed(4)).join()).sort(); let f = 0, seen = 0;
    sim.wreck(sim.world.ruin.slamTo(slamCode(sim.pieces, room.x, room.z, 0), 9)); const mail = [];
    for (; f < 400; f++) { sim.step(DT); if ((f * 7919) % 100 >= 40) mail.push([sim.t + 150, JSON.stringify(encodeSnapshot(sim.snapshot()))]); while (mail.length && mail[0][0] <= sim.t) { const c = far.ruin.sync(decodeSnapshot(JSON.parse(mail.shift()[1])).log); assert.ok(!c.fresh); seen += c.snapped.length; applyChange(far, c); } }
    assert.equal(far.ruin.checksum(), sim.world.ruin.checksum()); assert.deepEqual(box(far), box(sim.world)); assert.equal(seen, sim.world.ruin.snapped.filter(Boolean).length, 'every fall is reported exactly once'); assert.ok(seen > 0);
  }
});

test('danger is told by the phase of the bays under and over a body; pieces only land on whoever is really under them', () => {
  const g = hunt(1), { sim } = g, at = stage(sim), { ruin } = sim.world; assert.deepEqual(dangerAt(ruin, at.x, at.y, at.z), { on: 0, over: dangerAt(ruin, at.x, at.y, at.z).over }); assert.ok(isUnder(ruin, at.bay, { x: at.x, y: 0, z: at.z }) && !isUnder(ruin, at.bay, { x: at.x, y: at.y, z: at.z }) && !isUnder(ruin, at.bay, { x: 1, y: 0, z: 1 }));
  loosen(sim, at); assert.equal(dangerAt(ruin, at.x, at.y, at.z).on, 3); assert.equal(dangerAt(ruin, at.x, 0, at.z).over, 3);
});

test('windows beside a bay that gives way burst before it falls, two at most, not behind boards; everybody has the same ruin', () => {
  let burst = 0, held = 0;
  for (const seed of [1, 2, 4, 6, 7, 9, 11, 12]) {
    const g = hunt(seed), { sim } = g, { ruin } = sim.world; const at = stage(sim); if (!at) continue; const near = ruin.pieces.filter(p => p.kind === 'window' && p.storey === at.b.storey - 1 && p.x > at.b.box.x0 - 0.5 && p.x < at.b.box.x1 + 0.5 && p.z > at.b.box.z0 - 0.5 && p.z < at.b.box.z1 + 0.5);
    if (!near.length) continue; const op = sim.openings.find(o => o.piece === near[0].id); if (seed % 2) { sim.world.boards[op.index] = 2; held++; }
    loosen(sim, at); const whole = near.filter(p => !ruin.isGone(p.id)), left = () => whole.filter(p => ruin.isGone(p.id)); g.run(700); assert.equal(left().length, 0, 'not at once'); g.run(700); assert.ok(!ruin.snapped[at.bay]);
    const gone = left(); assert.equal(gone.length, Math.min(2, whole.length - (seed % 2 ? 1 : 0))); if (seed % 2) assert.ok(!gone.includes(near[0])); burst += gone.length; assert.equal(g.events.filter(e => e.type === 'break').length, gone.length);
    const late = makeWorld(g.level); applyChange(late, late.ruin.sync(wire(sim.snapshot()).log)); assert.equal(late.ruin.checksum(), ruin.checksum());
  }
  assert.ok(burst >= 3 && held, `${burst} burst, ${held} boarded`);
});
