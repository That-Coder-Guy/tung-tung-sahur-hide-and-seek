// Faults of the house models that nobody sees in the code: sawn slopes, things on their ends, wood through the ceiling, a shed that turns into a house.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { generateLevel } from '../public/js/shared/level.js';
import { Ruin, slamCode } from '../public/js/shared/fracture.js';
import { GRID as N, CELL, STOREY_H, SLAB_H, WALL_H } from '../public/js/shared/constants.js';
import { Geo, STRIDE } from '../public/js/render/world-geo.js';
import { contour } from '../public/js/render/contour.js';
import { buildPost, postHurt } from '../public/js/render/wound.js';
import { createDebris, soupOf } from '../public/js/render/debris.js';
import { buildWorld } from '../public/js/render/world.js';
import { surveyLevel } from '../public/js/render/world-house.js';

test('a slanting tear is never one long straight line, not even in the plainest picture', () => {
  const cols = 24, rows = 16, u = 1 / 6;
  for (const steep of [0.4, 0.7, 1, 1.6]) {
    const f = Float32Array.from({ length: (cols + 1) * (rows + 1) }, (_, i) => ((i % (cols + 1)) * steep + Math.floor(i / (cols + 1)) - 17.3) * u), { rim } = contour(cols, rows, f, () => true, (i, j) => [i * u, j * u], 0.1);
    const most = Math.max(...rim.map(([a, b, c, d]) => Math.hypot(c - a, d - b)));      // at most nine teeth on 4.4 m, unevenly spaced: 0.85 m can happen, three metres in one line must not
    assert.ok(rim.length > 6 && most < 0.9, `slope ${steep}: ${rim.length} edges, the longest ${most.toFixed(2)} m`);
  }
});

test('nothing that lies about stands on its end: a mattress on its side would fill the picture of whoever walks past', () => {
  const real = Math.random; let seed = 5; Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  try {
    for (const [l, h, d] of [[2, 0.35, 1], [1, 0.9, 0.06], [0.6, 0.6, 0.12], [1.96, 1.16, 1.2]]) {
      const D = createDebris(null, { capacity: 20000, maxLive: 200, floorAt: () => 0, blocked: () => false, storeyTag: () => 0 }), R = Math.random, bodies = [];
      for (let i = 0; i < 80; i++) { const g = new Geo(64, true); g.paint('#ffffff', 0); g.box(0, -h / 2, 0, l, h, d, 0); const q = [R() - 0.5, R() - 0.5, R() - 0.5, R() - 0.5], n = Math.hypot(...q); bodies.push(D.add(soupOf(g, [l / 2, h / 2, d / 2]), [i * 4, 2 + R() * 2, 0], q.map(v => v / n), [R() * 3 - 1.5, R() * 2, 0], [R() * 8 - 4, R() * 8 - 4, R() * 8 - 4])); }
      for (let i = 0; i < 60 * 12; i++) D.update(1 / 60);
      for (const { q: [i, j, k, w], half: H } of bodies) { const tall = Math.abs(2 * (i * j + k * w)) * H[0] + Math.abs(1 - 2 * (i * i + k * k)) * H[1] + Math.abs(2 * (j * k - i * w)) * H[2]; assert.ok(tall <= 1.7 * Math.min(...H) + 0.03 && (tall <= 0.7 || tall <= 1.2 * Math.min(...H)), `${l} x ${h} x ${d}: still ${(tall * 2).toFixed(2)} m high`); }
      assert.equal(D.stats().live, 0);
    }
  } finally { Math.random = real; }
});

test('what comes down on an upper floor stays on it: no joists through the ceiling under it', () => {
  let resting = 0;
  for (const seed of [3, 6]) {
    const level = generateLevel(seed), world = buildWorld(THREE, level, 'low'), ruin = new Ruin(level), show = c => world.setRuin(ruin, c); world.setRuin(ruin, { ...ruin.sync([]), fresh: true });
    const room = level.rooms.filter(r => r.storey === level.storeys - 1 && r.kind !== 'hall').sort((a, b) => b.cells - a.cells)[0]; show(ruin.slamTo(slamCode(ruin.pieces, room.x, room.z, room.storey), 9));
    for (let n = 0; n < 20 && ruin.overdue().length; n++) show(ruin.snap(ruin.overdue()[0]));
    for (let i = 0; i < 240; i++) world.update(1 / 30, 0, { doors: level.doors.map(() => false) });
    const mesh = world.group.getObjectByName('plates'), a = mesh.geometry.attributes.position, n = Math.min(mesh.geometry.drawRange.count, mesh.geometry.index?.count ?? a.count), low = room.storey * STOREY_H - SLAB_H, F = N * 2;
    for (let q = 0; q < n; q++) {
      const i = mesh.geometry.index ? mesh.geometry.index.getX(q) : q, y = a.getY(i), c = Math.floor(a.getX(i) / CELL * 2) + Math.floor(a.getZ(i) / CELL * 2) * F + room.storey * F * F; if (y > low + 0.4) { continue; }
      if (y > low - 0.6 && y < low - 0.001 && ruin.floor[c]) assert.fail(`seed ${seed}: a plate reaches ${(low - y).toFixed(2)} m under the ceiling`); if (y > low) resting++;
    }
    world.dispose();
  }
  assert.ok(resting > 0, 'some plates do lie up there');
});

test('a hurt corner of the shed is still the shed, and a corner of the house keeps its white board', () => {
  let sheds = 0, corners = 0;
  for (const seed of [3, 5]) {
    const level = generateLevel(seed), survey = surveyLevel(level), ruin = new Ruin(level), room = level.rooms.find(r => r.kind === 'shed'); if (!room) continue;
    ruin.slamTo(slamCode(ruin.pieces, (room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2, 0), 9);
    for (const o of ruin.pieces.posts) {
      if (!postHurt(ruin, o) || !survey.storeys[o.storey].shed(o.cx + o.cz * N)) continue; sheds++; const asked = [];
      const g = new Geo(512, true); buildPost(o, ruin, g, (space, k, post) => { assert.equal(post, o, 'the painter has to know which corner it is'); asked.push(space); return survey.wallPaint(space, k, true); }, 1);
      if (asked.filter(s => s === -1).length < 3) continue; let top = 0; for (let i = 0; i < g.n; i++) { const [x, y, z] = [0, 1, 2].map(k => g.v[i * STRIDE + k]); if (Math.min(x - o.cx * CELL, (o.cx + 1) * CELL - x, z - o.cz * CELL, (o.cz + 1) * CELL - z) < -0.02 && y > WALL_H) top++; } if (top) corners++;
    }
  }
  assert.ok(sheds > 0, 'a hurt post of a shed'); assert.ok(corners > 0, 'a board on its corner');
});
