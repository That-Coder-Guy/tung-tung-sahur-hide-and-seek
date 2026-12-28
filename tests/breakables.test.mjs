import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../public/js/shared/level.js';
import { getBreakables, getOpenings, holdsBoards, collisionBoxes, encodeDamage, decodeDamage } from '../public/js/shared/breakables.js';
import { STRUCT, WALL_H, DAMAGE, rng } from '../public/js/shared/constants.js';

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

test('openings: every door and every whole window, once each, in piece order', () => {
  for (const seed of seeds) {
    const level = generateLevel(seed), pieces = getBreakables(level), list = getOpenings(level);
    assert.equal(getOpenings(level), list);
    assert.equal(list.length, level.doors.length + level.windows.length);
    list.forEach((o, i) => {
      const piece = pieces[o.piece], along = o.axis === 'x' ? o.box.x1 - o.box.x0 : o.box.z1 - o.box.z0, across = o.axis === 'x' ? o.box.z1 - o.box.z0 : o.box.x1 - o.box.x0;
      assert.ok(o.index === i && (!i || o.piece > list[i - 1].piece) && o.kind === piece.kind && o.door === piece.door);
      assert.ok(o.box.y0 === 0 && o.box.y1 === WALL_H && across === 0.5);
      const from = o.kind === 'door' ? level.doors[o.door] : level.windows.find(w => w.x === o.x && w.z === o.z);
      assert.ok(from && from.axis === o.axis && from.w === along, `seed ${seed}, opening ${i}`);
      const damage = new Uint8Array(pieces.length), smash = id => { damage[id] = DAMAGE.BROKEN; return holdsBoards(o, damage); };
      assert.ok(o.sides.length === 2 && o.sides.every(id => pieces[id].kind === 'wall'), `seed ${seed}, opening ${i}: between ${o.sides.map(id => pieces[id].kind)}`);
      assert.deepEqual([smash(o.piece), smash(o.sides[0]), smash(o.sides[1])], [true, true, false], 'one wall is enough to nail boards to');
    });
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
