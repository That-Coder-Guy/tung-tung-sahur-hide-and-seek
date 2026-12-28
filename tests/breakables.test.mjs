import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../public/js/shared/level.js';
import { getBreakables, collisionBoxes, encodeDamage, decodeDamage } from '../public/js/shared/breakables.js';
import { STRUCT, rng } from '../public/js/shared/constants.js';

const seeds = [1, 2, 3, 42, 777];

test('every wall, window, hedge, door and solid prop belongs to exactly one piece', () => {
  for (const seed of seeds) {
    const level = generateLevel(seed), list = getBreakables(level);
    const owner = new Map();
    for (const b of list) {
      assert.equal(list[b.id], b);
      if (['wall', 'window', 'hedge'].includes(b.kind)) for (const c of b.cells) { assert.ok(!owner.has(c)); owner.set(c, b.kind); }
    }
    const kinds = { wall: STRUCT.WALL, window: STRUCT.WINDOW, hedge: STRUCT.HEDGE };
    for (const [kind, code] of Object.entries(kinds))
      assert.equal([...owner.values()].filter(k => k === kind).length, level.struct.filter(s => s === code).length, `${kind} seed ${seed}`);
    assert.equal(list.filter(b => b.kind === 'door').length, level.doors.length);
    assert.deepEqual(new Set(list.filter(b => b.spot >= 0).map(b => b.spot)).size, level.spots.length);
  }
});

test('the split collision boxes fill exactly the space of the merged solids', () => {
  const volume = (list, kinds) => list.filter(s => kinds.includes(s.kind)).reduce((v, s) => v + (s.x1 - s.x0) * (s.y1 - s.y0) * (s.z1 - s.z0), 0);
  for (const seed of seeds) {
    const level = generateLevel(seed), boxes = collisionBoxes(level);
    for (const kinds of [['wall'], ['sill'], ['lintel'], ['hedge'], ['prop'], ['fence'], ['roof']])
      assert.ok(Math.abs(volume(boxes, kinds) - volume(level.solids, kinds)) < 1e-6, `${kinds} seed ${seed}: ${volume(boxes, kinds)} vs ${volume(level.solids, kinds)}`);
    assert.ok(boxes.every(b => (b.kind === 'fence' || b.kind === 'roof') === (b.brk < 0)));
  }
});

test('damage survives the wire, stays small and rejects garbage', () => {
  const n = getBreakables(generateLevel(1)).length, r = rng(5);
  const d = Uint8Array.from({ length: n }, () => Math.floor(r() * 3));
  assert.deepEqual(decodeDamage(encodeDamage(d), n), d);
  assert.equal(encodeDamage(new Uint8Array(n)), '.');
  assert.ok(encodeDamage(d).length < 260);
  for (const bad of [null, 5, '', 'x', '.'.repeat(3), '$.', `${'_'.repeat(999)}.`, {}]) assert.equal(decodeDamage(bad, n), null);
});
