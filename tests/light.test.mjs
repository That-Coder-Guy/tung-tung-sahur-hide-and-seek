// The baked light with one layer per storey (render/lighting.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeLightGrid, bake, lightGridSteps } from '../public/js/render/lighting.js';
import { generateLevel } from '../public/js/shared/level.js';
import { STRUCT } from '../public/js/shared/constants.js';

const level = generateLevel(4), A = 6400, lum = s => s.r * 0.3 + s.g * 0.6 + s.b * 0.1, whole = { gone: () => false, slabGone: () => false, propGone: () => false };
const lampIn = (r, power = 5) => ({ x: r.x, y: r.y + 2.2, z: r.z, storey: r.storey, color: [1, 1, 1], power, range: 8.5 });
const closed = level.rooms.find(r => r.storey === 1 && r.kind === 'bedroom') ?? level.rooms.find(r => r.storey === 1), halls = level.rooms.filter(r => r.kind === 'hall');

test('a lamp upstairs lights its room and not the one below; a hole in the floor lets the light down', () => {
  const lamps = [lampIn(closed)], g = bakeLightGrid(level, lamps), cell = Math.floor(closed.x * 2) + Math.floor(closed.z * 2) * 80, near = y => lum(g.sample(closed.x, closed.z, y)); assert.ok(near(4) > 1); assert.ok(near(1) < 0.01, `${near(1)}`);
  const holes = { ...whole, slabGone: (c, k) => k === 1 && Math.abs(c % 80 - cell % 80) < 3 && Math.abs(Math.floor(c / 80) - Math.floor(cell / 80)) < 3 }; g.rebake(lamps, holes, true); assert.ok(near(1) > 0.15, `${near(1)}`);
});

test('a stairwell gets light from the storey above and from the one below', () => {
  const s = level.stairs[0], x = (s.box.x0 + s.box.x1) / 2, z = (s.box.z0 + s.box.z1) / 2, at = k => ({ x: x + 0.2, y: k * 3 + 2.2, z, storey: k, color: [1, 1, 1], power: 5, range: 8.5 });
  for (const [lit, dark] of [[0, 1], [1, 0]]) assert.ok(lum(bakeLightGrid(level, [at(lit)]).sample(x, z, dark * 3 + 1)) > 0.2, `from ${lit} to ${dark}`);
});

test('outside: open sky upstairs too, but not in a room; walls stop a lamp', () => {
  const g = bakeLightGrid(level, [lampIn(halls[0])]); for (const y of [1, 4]) assert.equal(g.sample(2, 2, y).sky, 1); assert.ok(g.sample(closed.x, closed.z, 4).sky < 0.5);
  const wall = level.struct.findIndex((s, i) => i >= A && s === STRUCT.WALL && level.roomId[i - 1] < 0 && level.struct[i - 1] === STRUCT.VOID && level.roomId[i + 1] >= 0); assert.ok(wall > 0);
  const x = (wall % 80) / 2, z = (Math.floor(wall % A / 80) + 0.5) / 2, h = bakeLightGrid(level, [{ x: x - 0.4, y: 5, z, storey: 1, color: [1, 1, 1], power: 4, range: 8 }]); assert.ok(lum(h.sample(x - 0.3, z, 4)) > 20 * lum(h.sample(x + 0.9, z, 4)));
});

test('working out only the storeys that changed gives the same as all of it, in slices and with a fade', () => {
  const lamps = level.rooms.map(r => lampIn(r)), run = job => { let n = 0; while (!job.next().done) n++; return n; }, holes = { ...whole, gone: (c, k) => k === 1 && c % 7 === 0, slabGone: (c, k) => k === 1 && c % 11 === 0 }, all = { layers: [] }, some = { layers: [] };
  assert.ok(run(bake(level, lamps, whole, some)) > 30); run(bake(level, lamps, holes, all)); run(bake(level, lamps, holes, some, new Set([0, 1])));
  let worst = 0; for (let k = 0; k < level.storeys; k++) for (const key of ['rad', 'dir', 'shade']) for (let i = 0; i < all.layers[k][key].length; i++) worst = Math.max(worst, Math.abs(all.layers[k][key][i] - some.layers[k][key][i])); assert.ok(worst < 0.01, `${worst}`);
  const g = bakeLightGrid(level, lamps), full = bakeLightGrid(level, lamps); full.rebake(lamps, holes, true); g.rebake(lamps, holes, false, [0, 1]); let frames = 0, slow = 0; while (g.busy) { const t = performance.now(); g.update(); slow = Math.max(slow, performance.now() - t); frames++; assert.ok(frames < 3000); }
  let off = 0; for (let i = 0; i < g.data.length; i++) off = Math.max(off, Math.abs(g.data[i] - full.data[i])); assert.ok(off < 0.01, `${off}`); assert.ok(frames > 24 && slow < 60, `${frames} frames, ${slow.toFixed(1)} ms`);
});

test('the build pauses often, every layer is uploaded, only layers with a change go up again', () => {
  let n = 0; for (const _ of lightGridSteps(level, [lampIn(closed)])) n++; assert.ok(n > 60, `${n}`);
  const lamps = [lampIn(halls[0]), lampIn(closed)], g = bakeLightGrid(level, lamps); assert.equal(g.texture.image.depth, level.storeys); assert.ok(g.data.every(Number.isFinite));
  const again = l => { g.rebake(l, whole, false, [0]); while (g.busy) g.update(); return g.texture.layerUpdates.size; };
  assert.equal(again(lamps.slice(1)), 0, 'nothing is on the card yet: everything goes up'); g.texture.onUpdate(); const n2 = again(lamps); assert.ok(n2 > 0 && n2 <= level.storeys);
});
