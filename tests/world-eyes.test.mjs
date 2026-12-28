// A normal home: nothing in it has a face, and the hiding places are told apart by a sign of their own and the light round their feet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from '../public/vendor/three.module.min.js';
import { buildWorld } from '../public/js/render/world.js';
import { generateLevel } from '../public/js/shared/level.js';
import { DAMAGE, PROPS } from '../public/js/shared/constants.js';
import { getBreakables } from '../public/js/shared/breakables.js';
import { SPOT_SIGNS, SPOT_MODELS, SPOT_MOVERS } from '../public/js/render/props-spots.js';
import { ICONS } from '../public/js/ui/icons.js';
import { SPOT_NAMES } from '../public/js/ui/copy.js';

const TYPES = ['bathtub', 'bed', 'bin', 'bush', 'doghouse', 'laundry', 'wardrobe'];

test('every kind of hiding place has a sign, a moving part, a name and a picture of its own', () => {
  for (const table of [SPOT_SIGNS, SPOT_MODELS, SPOT_MOVERS, SPOT_NAMES]) assert.deepEqual(Object.keys(table).sort(), TYPES);
  assert.equal(new Set(TYPES.map(t => ICONS[t])).size, TYPES.length); for (const t of TYPES) assert.match(ICONS[t], /^<svg/);
});

test('one light round the foot of every hiding place, off when it is smashed, silent about who is inside', () => {
  for (const quality of ['high', 'low']) for (const seed of [1, 2]) {
    const level = generateLevel(seed), w = buildWorld(THREE, level, quality), found = [];
    w.group.traverse(o => { if (o.name === 'spots') found.push(o); });
    assert.equal(found.length, 1, 'one draw call'); const { geometry: g, material } = found[0], { aFoot, aSize } = g.attributes;
    assert.equal(g.instanceCount, level.spots.length); assert.equal(aFoot.count, level.spots.length);
    const owner = [...Array(aFoot.count).keys()].map(i => level.props.find(p => p.spot >= 0 && Math.hypot(p.x - aFoot.getX(i), p.z - aFoot.getZ(i)) < 0.01));
    assert.equal(new Set(owner.map(p => p.spot)).size, level.spots.length);
    for (const [i, p] of owner.entries()) { assert.ok(TYPES.includes(p.type)); assert.ok(Math.abs(aSize.getX(i) - PROPS[p.type].w) < 1e-6 && Math.abs(aSize.getY(i) - PROPS[p.type].d) < 1e-6 && aSize.getZ(i) === 1); }
    w.update(1 / 60, 0, { focus: { x: 20, y: 0, z: 21 } }); const look = material.uniforms.uLook.value; assert.deepEqual([look.x, look.z], [20, 21]);
    // somebody hides: only the door moves
    const state = () => JSON.stringify([[...aFoot.array], [...aSize.array], look.toArray()]), before = state();
    for (const s of level.spots) w.spotOpen(s.id, false); for (let i = 0; i < 30; i++) w.update(1 / 60, 0, { focus: { x: 20, y: 0, z: 21 } }); assert.equal(state(), before);
    const pieces = getBreakables(level), damage = new Uint8Array(pieces.length), broken = new Set();
    for (const q of pieces) if (q.kind === 'prop' && level.props[q.prop].spot >= 0 && q.id % 2) { damage[q.id] = DAMAGE.BROKEN; broken.add(q.prop); }
    w.setDamage(damage); w.update(1 / 60, 0, {}); assert.ok(broken.size); for (const [i, p] of owner.entries()) assert.equal(aSize.getZ(i), broken.has(p.id) ? 0 : 1);
    w.setDamage(new Uint8Array(pieces.length)); w.update(1 / 60, 0, {}); for (const i of owner.keys()) assert.equal(aSize.getZ(i), 1);
    w.dispose();
  }
});

test('nothing in the house or the garden has a face', () => {
  const dir = new URL('../public/js/render/', import.meta.url), files = readdirSync(dir).filter(f => /^(props|house-parts|world-(house|lamps|yard|boards))/.test(f)); assert.ok(files.length >= 8);
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /googly|eyeball|eyelid|moustache|tongue|sneaker|spaghetti|baguette|\bgrin\b/i, f);
  assert.doesNotMatch(readFileSync(new URL('../ui/copy.js', dir), 'utf8'), /has eyes/);
});
