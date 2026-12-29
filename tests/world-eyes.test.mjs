// A normal home: nothing in it has a face, and the hiding places are told apart by a sign of their own and the light round their feet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from '../public/vendor/three.module.min.js';
import { buildWorld } from '../public/js/render/world.js';
import { generateLevel } from '../public/js/shared/level.js';
import { Ruin, hitCode, slamCode } from '../public/js/shared/fracture.js';
import { PROPS } from '../public/js/shared/constants.js';
import { SPOT_SIGNS, SPOT_MODELS, SPOT_MOVERS } from '../public/js/render/props-spots.js';
import { ICONS } from '../public/js/ui/icons.js';
import { SPOT_NAMES } from '../public/js/ui/copy.js';

const TYPES = ['bathtub', 'bed', 'bin', 'bush', 'closet', 'cupboard', 'doghouse', 'laundry', 'wardrobe'];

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
    const owner = [...Array(aFoot.count).keys()].map(i => level.props.find(p => p.spot >= 0 && Math.hypot(p.x - aFoot.getX(i), p.y - aFoot.getY(i), p.z - aFoot.getZ(i)) < 0.01));
    assert.equal(new Set(owner.map(p => p.spot)).size, level.spots.length);
    for (const [i, p] of owner.entries()) { assert.ok(TYPES.includes(p.type)); assert.ok(Math.abs(aSize.getX(i) - PROPS[p.type].w) < 1e-6 && Math.abs(aSize.getY(i) - PROPS[p.type].d) < 1e-6 && aSize.getZ(i) === 1); }
    w.update(1 / 60, 0, { focus: { x: 20, y: 0, z: 21 } }); const look = material.uniforms.uLook.value; assert.deepEqual([look.x, look.z], [20, 21]);
    // somebody hides: only the door moves
    const state = () => JSON.stringify([[...aFoot.array], [...aSize.array], look.toArray()]), before = state();
    for (const s of level.spots) w.spotOpen(s.id, false); for (let i = 0; i < 30; i++) w.update(1 / 60, 0, { focus: { x: 20, y: 0, z: 21 } }); assert.equal(state(), before);
    const ruin = new Ruin(level), props = ruin.pieces.filter(q => q.kind === 'prop' && level.props[q.prop].spot >= 0).slice(0, 12); w.setRuin(ruin, ruin.sync([]));
    for (const q of props) for (let n = 0; n < 9 && !ruin.isGone(q.id); n++) w.setRuin(ruin, ruin.hit(hitCode(q, q.x, q.y, q.z + 0.5, 0, 0, -1)));
    for (let i = 0; i < 240; i++) w.update(1 / 60, 0, {}); const gone = new Set(props.map(q => q.prop)); assert.ok(gone.size); for (const [i, p] of owner.entries()) assert.equal(aSize.getZ(i), gone.has(p.id) ? 0 : 1);
    w.setRuin(ruin, ruin.sync([])); w.update(1 / 60, 0, {}); w.update(1 / 60, 0, {}); for (const i of owner.keys()) assert.equal(aSize.getZ(i), 1);
    w.dispose();
  }
});

test('nothing in the house or the garden has a face', () => {
  const dir = new URL('../public/js/render/', import.meta.url), files = readdirSync(dir).filter(f => /^(props|things)/.test(f)); assert.ok(files.length >= 6);
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /googly|eyeball|eyelid|moustache|tongue|sneaker|spaghetti|baguette|\bgrin\b/i, f);
  assert.doesNotMatch(readFileSync(new URL('../ui/copy.js', dir), 'utf8'), /has eyes/);
});

test('no light floats round a hiding place where the floor beside it has fallen', () => {
  const level = generateLevel(3), w = buildWorld(THREE, level, 'low'); let mesh; w.group.traverse(o => { if (o.name === 'spots') mesh = o; });
  const { aFoot, aFloor } = mesh.geometry.attributes, sides = i => [...aFloor.array.slice(i * 4, i * 4 + 4)], up = [...Array(aFoot.count).keys()].filter(i => aFoot.getY(i) > 1); assert.ok(up.length > 3);
  const ruin = new Ruin(level); w.setRuin(ruin, ruin.sync([])); w.update(1 / 60, 0, {}); for (const i of up) assert.deepEqual(sides(i), [1, 1, 1, 1], 'a whole house');
  let dark = 0, lit = 0; const at = level.spots.find(s => s.storey === 1);
  w.setRuin(ruin, ruin.slamTo(slamCode(ruin.pieces, at.x, at.z, 0), 9)); for (let i = 0; i < 400; i++) w.update(1 / 30, 0, {});
  for (const i of up) for (const [n, [ax, az]] of [[1, 0], [-1, 0], [0, 1], [0, -1]].entries()) {       // right beside the middle of this side
    const p = level.props.find(q => q.spot >= 0 && Math.hypot(q.x - aFoot.getX(i), q.y - aFoot.getY(i), q.z - aFoot.getZ(i)) < 0.01), a = aFoot.getW(i), lx = ax * (PROPS[p.type].w / 2 + 0.06), lz = az * (PROPS[p.type].d / 2 + 0.06);
    const x = p.x + Math.cos(a) * lx + Math.sin(a) * lz, z = p.z - Math.sin(a) * lx + Math.cos(a) * lz, k = Math.floor(x * 4) + Math.floor(z * 4) * 160 + p.storey * 25600, gone = ruin.floor0[k] && !ruin.floor[k];
    if (gone) { dark++; assert.equal(sides(i)[n], 0); } else lit += sides(i)[n];
  }
  assert.ok(dark > 0 && lit > 0, `${dark} dark, ${lit} lit`);
  w.setRuin(ruin, ruin.sync([])); w.update(1 / 60, 0, {}); for (const i of up) assert.deepEqual(sides(i), [1, 1, 1, 1], 'the next round'); w.dispose();
});
