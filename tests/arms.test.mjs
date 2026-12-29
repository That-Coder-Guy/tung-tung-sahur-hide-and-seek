// shared/arms.js: which furniture can be searched, and from where.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../public/js/shared/level.js';
import { makeWorld } from '../public/js/shared/physics.js';
import { getBoxes, boxNear, boxDistance, reachesBox, thingNear, goalFor, woodFor, dirOf, yawOf, ITEM, ARMS, SEARCH, BOX_TYPES } from '../public/js/shared/arms.js';
import { angDiff } from '../public/js/shared/constants.js';
import { hitCode } from '../public/js/shared/fracture.js';
import { applyChange, roomAt } from '../public/js/shared/physics.js';
import { reachesSpot } from '../public/js/ui/target.js';
import { getBreakables } from '../public/js/shared/breakables.js';
import { miniLevel } from './helpers/house.mjs';
import { fakeArms } from './helpers/fake-arms.mjs';

test('every house has plenty to search, on every storey', () => {
  for (const seed of [1, 2, 3]) {
    const level = generateLevel(seed), boxes = getBoxes(level);
    assert.ok(boxes.length >= 25 && boxes.length <= SEARCH.maxBoxes, `${boxes.length} boxes`);
    assert.equal(getBoxes(level), boxes, 'cached');
    boxes.forEach((b, i) => { assert.equal(b.index, i); assert.ok(b.type in BOX_TYPES); assert.equal(level.props[b.prop].type, b.type); assert.ok(b.piece >= 0, `${b.type} can be broken`); });
    for (let k = 0; k < level.storeys; k++) assert.ok(boxes.filter(b => b.storey === k).length >= 3, `seed ${seed}, storey ${k}`);
    const N = level.size, room = b => level.roomId[Math.floor(b.x * 2) + Math.floor(b.z * 2) * N + b.storey * N * N];
    for (const r of level.rooms) if (r.kind !== 'hall' && r.kind !== 'study') assert.ok(boxes.some(b => room(b) === r.id), `seed ${seed}: nothing to search in the ${r.kind} of storey ${r.storey}`);
  }
});

test('types nobody knows are no containers, and never more than the wire has room for', () => {
  const level = miniLevel(), n = getBoxes(miniLevel()).length;
  level.props = [...level.props, { id: level.props.length, type: 'waffle-iron', x: 5, y: 0, z: 5, storey: 0, rot: 0, spot: -1 }, { id: level.props.length + 1, type: 'toString', x: 5, y: 0, z: 5, storey: 0, rot: 0, spot: -1 }];
  assert.equal(getBoxes(level).length, n);
  const full = miniLevel(), crate = full.props.find(p => p.type === 'crate');
  full.props = [...full.props, ...Array.from({ length: 100 }, (_, i) => ({ ...crate, id: full.props.length + i }))];
  assert.equal(getBoxes(full).length, SEARCH.maxBoxes);
});

test('the furniture of the new floor plans: closets are good and hide a kid, the rest is as usual, chairs and coffee tables are nothing', () => {
  assert.deepEqual(['closet', 'dresser', 'nightstand', 'washer'].map(type => BOX_TYPES[type]?.good), [true, false, false, false]);
  assert.ok(!('chair' in BOX_TYPES) && !('coffeetable' in BOX_TYPES));
  const seen = new Set();
  for (const seed of [1, 2, 3, 4]) {
    const level = generateLevel(seed), world = makeWorld(level), boxes = getBoxes(level), S = { opened: [], players: [] };
    for (const b of boxes) {
      seen.add(b.type);
      if (b.type !== 'closet') continue;
      const spot = level.spots[b.spot], { exit } = spot;
      assert.equal(spot.prop, b.prop);
      assert.equal(boxNear(world, S, exit, Math.atan2(exit.x - b.x, exit.z - b.z)), b, 'searched from where one gets out');
    }
    const N = level.size, at = [];
    for (let i = 0; i < level.walkable.length; i++) if (level.walkable[i]) at.push({ x: (i % N + 0.5) / 2, y: Math.floor(i / N / N) * 3, z: (Math.floor(i / N) % N + 0.5) / 2 });
    for (const b of boxes) assert.ok(at.some(a => boxDistance(b, a) <= b.reach && reachesBox(world, a, b)), `seed ${seed}: hands do not get into the ${b.type} at ${b.x}, ${b.z}, storey ${b.storey}`);
  }
  for (const type of ['closet', 'dresser', 'nightstand', 'washer']) assert.ok(seen.has(type), type);
});

test('a house with too much of it does without the dullest: counters first, never a closet', () => {
  const level = generateLevel(1), some = type => level.props.find(p => p.type === type), clones = (type, n) => Array.from({ length: n }, () => ({ ...some(type) }));
  const full = { ...level, props: [...level.props, ...clones('closet', 10), ...clones('dresser', 10), ...clones('counter', 5)].map((p, id) => ({ ...p, id })) }, count = list => type => list.filter(p => p.type === type).length;
  const boxes = getBoxes(full), before = count(full.props), after = count(boxes);
  assert.equal(boxes.length, SEARCH.maxBoxes);
  for (const type of ['closet', 'dresser', 'fridge', 'bed', 'crate']) assert.equal(after(type), before(type), type);
  assert.ok(after('counter') < before('counter'));
  assert.deepEqual(boxes.map(b => b.index), boxes.map((_, i) => i));
});

test('boxNear: the one in front, not through walls, not opened, broken or occupied ones', () => {
  const level = miniLevel(), world = makeWorld(level), boxes = getBoxes(level), fridge = boxes.find(b => b.type === 'fridge');
  const a = { x: fridge.x, y: 0, z: fridge.z1 + 0.6 }, S = { opened: [], players: [] };
  assert.equal(boxNear(world, S, a, 0), fridge);
  assert.equal(boxNear(world, S, { ...a, y: 3 }, 0), null, 'another floor');
  S.opened[fridge.index] = true;
  assert.notEqual(boxNear(world, S, a, 0), fridge);
  assert.equal(boxNear(world, S, a, 0, true), fridge);
  S.opened = [];
  const piece = getBreakables(level)[fridge.piece];
  applyChange(world, world.ruin.hit(hitCode(piece, piece.x, 1, piece.z, a.x, 1, a.z)));
  assert.notEqual(boxNear(world, S, a, 0), fridge, 'broken');
  const bed = boxes.find(b => b.type === 'bed'), by = { x: bed.x, y: 0, z: bed.z1 + 0.4 };
  assert.equal(boxNear(world, S, by, 0), bed);
  assert.notEqual(boxNear(world, { ...S, players: [{ spot: bed.spot }] }, by, 0), bed, 'somebody lies under it');
  const crate = boxes.find(b => b.type === 'crate' && b.x > 30);        // in the shed, against the wall
  assert.equal(boxNear(world, S, { x: crate.x1 + 1, y: 0, z: crate.z }, Math.PI / 2), null, 'through a wall');
});

test('thingNear, goals, wood, directions', () => {
  const S = fakeArms(miniLevel()), { x, y, z } = S.things[0];
  assert.equal(thingNear(S, { x, y, z }).id, S.things[0].id);
  assert.equal(thingNear(S, { x: x + 20, y, z }), null);
  assert.equal(thingNear({ things: S.things.filter(d => d.mode) }, S.things[9], 0.2), null, 'set things stay where they are');
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(goalFor), [1, 2, 3, 3, 3, 4, 4, 5, 5]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(woodFor), [56, 56, 56, 56, 60, 72, 84, 96, 108]);
  assert.ok(woodFor(1) > ARMS[ITEM.CLAYMORE].dmg, 'no single claymore fells him');
  for (let a = -3; a < 3; a += 0.37) assert.ok(Math.abs(angDiff(yawOf(dirOf(-Math.sin(a), -Math.cos(a))), a)) < 0.06);
  for (const [key, i] of Object.entries(ITEM)) if (i && i < 9) assert.equal(ARMS[i].id, key.toLowerCase());
});

test('hands do not go through a whole window, neither into furniture nor into a hiding place; once it is broken they do', () => {
  let boxes = 0, spots = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const level = generateLevel(seed), world = makeWorld(level), broken = makeWorld(level), panes = getBreakables(level).filter(b => b.kind === 'window');
    for (const b of panes) applyChange(broken, broken.ruin.hit(hitCode(b, b.x, b.y, b.z, b.x + 1, b.y, b.z)));
    for (const w of panes) for (const side of [-0.5, 0.5]) for (const along of [-0.5, 0, 0.5]) {
      const p = { x: w.x + (w.axis === 'x' ? along : side), y: w.storey * 3, z: w.z + (w.axis === 'x' ? side : along) };
      if (roomAt(level, p.x, p.y, p.z) >= 0) continue;                            // from outside
      const inside = q => (w.axis === 'x' ? (q.z - w.z) * side : (q.x - w.x) * side) < 0;
      for (const box of getBoxes(level)) if (Math.abs(box.y - p.y) < 1 && inside(box) && roomAt(level, box.x, box.y, box.z) >= 0 && reachesBox(broken, p, box)) { boxes++; assert.ok(!reachesBox(world, p, box), `house ${seed}: ${box.type}`); }
      for (const s of level.spots) if (Math.abs(s.y - p.y) < 1 && inside(s) && Math.hypot(s.x - p.x, s.z - p.z) < 2 && reachesSpot(broken, p, s)) { spots++; assert.ok(!reachesSpot(world, p, s), `house ${seed}: ${s.type}`); }
    }
  }
  assert.ok(boxes >= 10 && spots >= 3, `${boxes} pieces and ${spots} hiding places at a window`);
});
