// Storeys as the client shows them (ui/floors.js): names, stairs, pins, and the way sounds take through a house.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getLevel } from '../public/js/shared/level.js';
import { makeWorld, stepActor, createActor, applyChange } from '../public/js/shared/physics.js';
import { STOREY_H, ears, storeyAt } from '../public/js/shared/constants.js';
import { hitCode } from '../public/js/shared/fracture.js';
import { floorName, floorDiff, FloorSign, flightAt, stairEnds, stairPins, route, railAhead, floorMask, openings, sameFloor } from '../public/js/ui/floors.js';

const SEEDS = [1, 4, 5, 7, 9, 13], levels = SEEDS.map(getLevel);

test('places have names', () => {
  for (const level of levels) {
    const at = (x, y, z) => floorName(level, x, y, z);
    for (const r of level.rooms) if (r.kind !== 'shed') {
      const i = level.roomId.indexOf(r.id), x = (i % 80 + 0.5) / 2, z = ((i / 80 | 0) % 80 + 0.5) / 2;
      assert.equal(at(x, r.y, z), ['Ground floor', 'Upstairs', 'Attic'][r.storey]);
    }
    assert.equal(at(level.seekerSpawn.x, 0, level.seekerSpawn.z), 'Garden');
    for (const s of level.stairs) for (const p of [[s.x, s.y + 0.3, s.z]]) assert.notEqual(at(...p), 'Garden', 'stairs are inside');
  }
  const terrace = levels[1].slab.findIndex((v, i) => i >= 6400 && v && levels[1].roomId[i] < 0 && levels[1].struct[i] === 0 && i < 12800);
  if (terrace > 0) assert.equal(floorName(levels[1], (terrace % 80 + 0.5) / 2, 3, ((terrace / 80 | 0) % 80 + 0.5) / 2), 'Balcony');
  assert.equal(floorDiff({ y: 0 }, { y: 3 }), 1); assert.equal(floorDiff({ y: 6 }, { y: 0.9 }), -2);
});

test('the sign changes a moment after the player has, and never flickers', () => {
  const level = levels[0], sign = new FloorSign(), s = level.stairs[0], [foot, head] = stairEnds(s);
  assert.equal(sign.update(level, foot, 0).name, 'Ground floor');
  assert.equal(sign.update(level, head, 100).name, 'Ground floor');
  assert.equal(sign.update(level, foot, 200).name, 'Ground floor');
  assert.equal(sign.update(level, head, 300).name, 'Ground floor', 'counts from the last change');
  const up = sign.update(level, head, 560);
  assert.equal(up.name, 'Upstairs'); assert.equal(up.k, 1); assert.equal(up.of, level.storeys);
});

test('flights are found with their direction, and one can walk up to every storey', () => {
  for (const level of levels) for (const s of level.stairs) {
    const world = makeWorld(level), [foot, head] = stairEnds(s), yaw = Math.atan2(-(head.x - foot.x), -(head.z - foot.z)), a = createActor('hider', foot.x, foot.z, yaw);
    a.y = foot.y;
    let on = 0;
    for (let i = 0; i < 240 && a.y < head.y - 0.01; i++) {
      stepActor(world, a, { mx: 0, mz: 1, yaw, pitch: 0 }, 1 / 60, {});
      const f = flightAt(level, a);
      if (f) { on++; assert.equal(f.stair, s); assert.ok(f.slope[0] * (head.x - foot.x) + f.slope[1] * (head.z - foot.z) > 0, 'slope points up'); }
    }
    assert.ok(Math.abs(a.y - head.y) < 0.02, `seed ${level.seed}: climbed to ${a.y}`);
    assert.ok(on > 60);
    assert.equal(flightAt(level, { ...head, y: head.y + STOREY_H }), null);
  }
});

test('stairs show how many free places are on the other floor', () => {
  const level = levels[0], s = level.stairs.find(q => q.storey === 0), [foot, head] = stairEnds(s), up = level.spots.filter(p => p.storey === 1);
  const [pin] = stairPins(level, { ...foot, x: foot.x + 0.6, z: foot.z + 0.6 }, level.spots);
  assert.equal(pin.dl, 1); assert.equal(pin.n, up.length); assert.equal(pin.y, 0);
  assert.equal(stairPins(level, foot, level.spots.filter(p => p.storey !== 1)).filter(p => p.dl === 1).length, 0, 'nothing free, no pin');
  assert.equal(stairPins(level, foot, level.spots.slice(0), 0.1).length, 0, 'too far away');
  const down = stairPins(level, { ...head, y: 3 }, level.spots).find(p => p.dl === -1);
  assert.ok(!down || down.y === 3);
  assert.ok(!sameFloor({ y: 0 }, { y: 3 }) && sameFloor({ y: 0 }, { y: 0.9 }));
});

test('sound: straight in sight, dull through a wall, from the stairs, and faint through the boards', () => {
  const kinds = { stairs: 0, boards: 0 };
  for (const level of levels) {
    const world = makeWorld(level), s = level.stairs[0], [foot, head] = stairEnds(s), ear = { x: foot.x, y: 1.2, z: foot.z };
    const near = route(world, ear, { x: foot.x + 0.3, y: 0.3, z: foot.z });
    assert.deepEqual([near.wall, near.floors], [false, 0]);
    for (const r of level.rooms) for (const q of level.rooms) if (r.storey === 0 && q.storey === 1) {
      const a = { x: r.x, y: 1.2, z: r.z }, b = { x: q.x, y: 3.4, z: q.z }, w = route(world, a, b), d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      assert.equal(w.dl, 1);
      assert.ok(w.d >= d - 1e-6, 'never nearer than it is');
      if (w.floors) { kinds.boards++; assert.ok(w.d >= ears(a, b) - 1e-6); assert.equal(w.x, b.x); } else if (w.x !== b.x) { kinds.stairs++; assert.ok(w.d < 12); assert.ok(openings(world, 0).some(p => p.x === w.x && p.z === w.z)); }
    }
  }
  assert.ok(kinds.boards > 20 && kinds.stairs >= 1, JSON.stringify(kinds));
});

test('a hole in the floor lets sound through and is missing in the mask', () => {
  const level = levels[0], world = makeWorld(level), before = floorMask(level, world.ruin);
  const slab = world.ruin.pieces.find(p => p.kind === 'slab' && p.storey === 1 && p.cells.length === 16 && p.cells.every(c => level.roomId[c % 6400] >= 0 && level.struct[c % 6400] === 0));
  assert.ok(slab, 'a tile above a room');
  const code = hitCode(slab, slab.x, slab.y - 0.15, slab.z, slab.x, 1, slab.z), n = openings(world, 0).length;
  applyChange(world, world.ruin.sync([code])); applyChange(world, world.ruin.sync([code, code + 1]));  applyChange(world, world.ruin.sync([code, code + 1, code + 10]));
  assert.equal(openings(world, 0).length, n + 1);
  const after = floorMask(level, world.ruin);
  assert.ok(after.reduce((s, v) => s + (v ? 1 : 0), 0) < before.reduce((s, v) => s + (v ? 1 : 0), 0));
  const w = route(world, { x: slab.x, y: 1.2, z: slab.z }, { x: slab.x + 0.9, y: 3.3, z: slab.z });
  assert.equal(w.floors, 0);
});

test('railings are noticed only from the floor they stand on', () => {
  let seen = 0;
  for (const level of levels) for (const r of level.rails) {
    const world = makeWorld(level), a = r.axis === 'x', x = (r.x0 + r.x1) / 2 + (a ? 0 : r.side * 0.6), z = (r.z0 + r.z1) / 2 + (a ? r.side * 0.6 : 0), yaw = Math.atan2(-((r.x0 + r.x1) / 2 - x), -((r.z0 + r.z1) / 2 - z));
    assert.ok(railAhead(world, { x, y: r.y, z }, yaw)); seen++;
    assert.ok(!railAhead(world, { x, y: r.y, z }, yaw + Math.PI));
    assert.ok(!railAhead(world, { x, y: r.y - STOREY_H, z }, yaw));
    assert.equal(storeyAt(r.y), r.storey);
    break;
  }
  assert.ok(seen >= 5);
});

test('high on a lamp or a car one is still in the garden', () => {
  const level = getLevel(1), sign = new FloorSign(); let n = 0;
  for (let i = 0; i < 6400; i++) if (!level.struct[i] && level.roomId[i] < 0 && !level.slab[i + 6400]) { n++; const p = { x: (i % 80 + 0.5) / 2, y: 2.9, z: ((i / 80 | 0) + 0.5) / 2 }; assert.equal(floorName(level, p.x, p.y, p.z), 'Garden'); if (n % 500 === 1) { sign.reset(); assert.equal(sign.update(level, p, 0).k, 0); } }
  assert.ok(n > 1000);
});
