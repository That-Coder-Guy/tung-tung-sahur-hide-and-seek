// Path finding over several storeys: everything can be reached, ways are walkable, and the lattice keeps up with the ruin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLE, STOREY_H, rng } from '../public/js/shared/constants.js';
import { makeWorld, applyChange, createActor, stepActor, overlaps } from '../public/js/shared/physics.js';
import { hitCode, slamCode } from '../public/js/shared/fracture.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { generateLevel } from '../public/js/shared/level.js';
import * as nav from '../public/js/shared/nav.js';
import { miniLevel } from './fixtures/mini-level.mjs';

const houses = new Map(), house = seed => houses.get(seed) ?? houses.set(seed, generateLevel(seed)).get(seed);
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const pick = (r, list) => list[Math.floor(r() * list.length)];
/** A blow on a random piece that is not a window. */
function blow(w, r) {
  const p = pick(r, w.ruin.pieces.filter(q => q.kind !== 'window' && q.storey < w.level.storeys)), { x0, x1, y0, y1, z0, z1 } = p.box;
  applyChange(w, w.ruin.hit(hitCode(p, x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), z0 + r() * (z1 - z0), p.x + r() - 0.5, p.y + 1, p.z + r() - 0.5)));
}

test('Sahur can walk to every room and every hiding spot, and there are two ways down from every upper storey', () => {
  for (const seed of SEEDS) {
    const level = house(seed), from = level.seekerSpawn;
    for (const room of level.rooms) assert.ok(nav.connected(level, from, room), `${room.kind} on storey ${room.storey} of seed ${seed}`);
    for (const spot of level.spots) assert.ok(nav.connected(level, from, spot.exit), `spot ${spot.id} of seed ${seed}`);
    for (let k = 1; k < level.storeys; k++) assert.ok(nav.waysDown(level, k).length >= 2, `storey ${k} of seed ${seed}`);
  }
});

test('bodies that follow a path arrive, over stairs, drops and window sills', () => {
  let walks = 0, across = 0, drops = 0, late = 0;
  for (const seed of SEEDS.slice(0, 5)) {
    const w = makeWorld(house(seed)), r = rng(seed);
    w.doors.fill(true);
    for (let n = 0; n < 24; n++) {
      const role = n % 3 ? 'hider' : 'seeker', a = nav.randomReachable(w, r), b = nav.randomReachable(w, r), path = nav.findPath(w, a, b, { windows: role === 'hider', drops: role === 'hider' ? true : 'tall' });
      assert.ok(path && path.cost >= Math.hypot(a.x - b.x, a.z - b.z) - 0.5, 'a path');
      const body = Object.assign(createActor(role, a.x, a.z), { y: a.y }), limit = path.cost / ROLE[role].walk * 1.5 + 6;
      drops += path.filter(p => p.drop).length; across += Math.abs(a.y - b.y) > 2; walks++;
      let t = 0;
      for (; t < limit && path.length; t += 1 / 30) {
        const p = path[0], d = Math.hypot(p.x - body.x, p.z - body.z);
        if (d < 0.3 && (!p.drop || body.y < p.y + 1)) { path.shift(); continue; }
        stepActor(w, body, { mz: d > 0.1 ? 1 : 0, yaw: Math.atan2(body.x - p.x, body.z - p.z), jump: !!(p.vault || p.hop) && d < 1.35 }, 1 / 30);
      }
      late += path.length > 0;
    }
  }
  assert.ok(across > 15 && drops > 5, `${across} between storeys, ${drops} drops`);
  assert.ok(late <= walks * 0.03, `${late} of ${walks} did not arrive`);
});

test('fields and random points know the storey they are on', () => {
  const level = house(3), w = makeWorld(level), hall = level.rooms.find(r => r.storey === 1 && r.kind === 'hall'), r = rng(1);
  const field = nav.distanceField(w, level.seekerSpawn), at = p => nav.fieldAt(field, p);
  for (let i = 0; i < 40; i++) {
    const p = nav.randomReachable(w, r), path = nav.findPath(w, level.seekerSpawn, p);
    assert.ok(Math.abs(at(p) - path.cost) < 0.6, `${at(p)} and ${path.cost}`);
  }
  const p = nav.randomReachable(w, r, hall, 4, { storey: 1 });
  assert.ok(Math.abs(p.y - STOREY_H) < 0.05 && Math.hypot(p.x - hall.x, p.z - hall.z) <= 4.5);
  assert.ok(at(p) > at({ ...level.rooms.find(q => q.kind === 'hall' && !q.storey) }) , 'upstairs is further');
});

test('boards close a way, unless one is ready to pay for them', () => {
  const level = miniLevel(), w = makeWorld(level), a = { x: 27.25, y: 0, z: 20 }, b = { x: 27.25, y: 0, z: 17 }, direct = nav.findPath(w, a, b).cost;
  const door = getOpenings(level).find(o => o.kind === 'door' && Math.abs(o.z - 18.75) < 0.1 && o.x > 25);
  assert.ok(direct < 7 && door);
  w.boards[door.index] = 3;
  assert.ok(nav.findPath(w, a, b).cost > direct + 5, 'the long way round');
  const paid = nav.findPath(w, a, b, { boards: 1 }).cost;
  assert.ok(paid > direct + 2.5 && paid < direct + 4, `${paid}`);
  w.boards[door.index] = 0;
  assert.equal(nav.findPath(w, a, b).cost, direct);
});

/** Differences between two lattices: [points that are free in one only, heights, places with other links]. */
function compare(a, b) {
  const name = l => (l ?? []).map(q => q.kind + q.to).sort().join();
  let free = 0, high = 0, links = 0;
  for (let i = 0; i < a.free.length; i++) {
    if (a.free[i] !== b.free[i]) free++;
    else if (a.free[i]) { high += Math.abs(a.high[i] - b.high[i]) > 1e-6; links += name(a.links.get(i)) !== name(b.links.get(i)); }
  }
  return { free, high, links };
}

test('a lattice kept up to date blow by blow equals one built from the ruin', () => {
  for (const seed of [2, 3, 4, 7]) {
    const level = house(seed), w = makeWorld(level), r = rng(seed);
    nav.refresh(w);
    for (let step = 0; step < 6; step++) {
      if (step % 2) {
        const code = slamCode(w.ruin.pieces, 14 + r() * 12, 13 + r() * 9, Math.floor(r() * 2));
        for (let f = 0; f <= 9; f += 1.5) { applyChange(w, w.ruin.slamTo(code, f)); nav.refresh(w); }
      } else for (let i = 0; i < 25; i++) { blow(w, r); nav.refresh(w); }
    }
    const fresh = makeWorld(level);
    applyChange(fresh, fresh.ruin.sync(w.ruin.log));
    const d = compare(nav.refresh(w), nav.scratch(fresh));
    assert.ok(d.free <= 2 && d.high <= 2 && d.links <= 6, `seed ${seed}: ${JSON.stringify(d)}`);
  }
});

test('a host with a clock pays for a slam in portions, one per tick, and ends with the same lattice', () => {
  const level = house(5), w = makeWorld(level), now = makeWorld(level), hall = level.rooms.find(r => r.kind === 'hall' && r.storey === 1), code = slamCode(w.ruin.pieces, hall.x, hall.z, 1);
  w.now = 1000;
  nav.refresh(w); nav.refresh(now);
  let changed = 0;
  for (let f = 0; f <= 9; f += 0.6) {
    applyChange(w, w.ruin.slamTo(code, f)); w.now += 50;
    const before = nav.refresh(w).free.slice();
    assert.deepEqual(nav.refresh(w).free, before, 'once per tick');
    changed++;
  }
  applyChange(w, w.ruin.slamTo(code, 9));                                         // (fifteen times 0.6 is a hair less than 9)
  let ticks = 0;
  while (nav.refresh(w).version !== w.ruin.version) { w.now += 50; ticks++; assert.ok(ticks < 30, 'never catches up'); }
  applyChange(now, now.ruin.slamTo(code, 9));
  const d = compare(nav.refresh(w), nav.refresh(now));
  assert.ok(changed && d.free <= 2 && d.high <= 2, JSON.stringify(d));
});

test('a lattice made in a worker serves the page: same answers, no second build', () => {
  const level = generateLevel(6), sent = structuredClone({ level, nav: nav.prepareNav(level) }), before = performance.now();
  nav.adoptNav(sent.level, sent.nav);
  const a = makeWorld(sent.level), took = performance.now() - before;
  assert.ok(nav.refresh(sent.level).free === sent.nav.free && took < 150, `${took.toFixed(0)} ms`);
  const b = makeWorld(level), r = rng(2);
  for (let i = 0; i < 20; i++) {
    const p = nav.randomReachable(b, r), q = nav.randomReachable(b, r);
    assert.deepEqual(nav.findPath(a, p, q, { windows: true, drops: true }), nav.findPath(b, p, q, { windows: true, drops: true }));
  }
  blow(a, rng(1));
  assert.notEqual(nav.refresh(a).free, sent.nav.free, 'a world has its own copy');
});

test('nobody is sent through solid things', () => {
  const level = house(4), w = makeWorld(level), r = rng(8);
  for (let i = 0; i < 200; i++) {
    const p = nav.randomReachable(w, r);
    assert.equal(overlaps(w, p.x, p.y + 0.31, p.z, ROLE.seeker.radius - 0.01, ROLE.seeker.height - 0.32, { doors: false }), null);
  }
});
