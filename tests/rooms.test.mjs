// Which rooms are drawn (render/rooms.js): whatever a line of sight passes through has to be among them, also through holes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { houseRooms, Rooms } from '../public/js/render/rooms.js';
import { spaceAt } from '../public/js/render/storeys.js';
import { generateLevel } from '../public/js/shared/level.js';
import { makeWorld, applyChange, raycast } from '../public/js/shared/physics.js';
import { slamCode } from '../public/js/shared/fracture.js';
import { rng } from '../public/js/shared/constants.js';

const cam = new THREE.PerspectiveCamera(74, 16 / 9, 0.06, 140), M = new THREE.Matrix4(), v = new THREE.Vector3();
/** Looks around from `views` places inside and outside; returns what was missed. */
function survey(level, world, house, views, rnd, rays = 60) {
  const missed = new Map(); let steps = 0, ms = 0, n = 0;
  while (n < views) {
    const out = n % 3 === 0, k = out ? 0 : Math.floor(rnd() * level.storeys), x = 2 + rnd() * 36, z = 2 + rnd() * 36, y = k * 3 + 0.8 + rnd() * 1.4, s = spaceAt(level, x, y, z);
    if (s === null || (out ? s !== -1 : s < 0)) continue; n++;
    cam.aspect = n % 2 ? 16 / 9 : 390 / 844; cam.updateProjectionMatrix(); cam.position.set(x, y, z); cam.rotation.set((rnd() - 0.5) * 1.2, rnd() * 6.283, 0, 'YXZ'); cam.updateMatrixWorld(); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    house.doors(p => world.doors[p.door] || world.ruin.isGone(p.id));
    const t0 = performance.now(); house.rooms.see(M.elements, [x, y, z], house.spacesAt({ x, y, z })); ms += performance.now() - t0; steps = Math.max(steps, house.rooms.steps);
    for (let r = 0; r < rays; r++) {
      v.set(rnd() * 2 - 1, rnd() * 2 - 1, 0.5).unproject(cam).sub(cam.position).normalize(); const far = raycast(world, x, y, z, v.x, v.y, v.z, 40, { skip: 'rail' })?.dist ?? 40;
      for (let t = 0; t < far - 0.05 && y + v.y * t > 0; t += 0.2) { const X = x + v.x * t, Y = y + v.y * t, Z = z + v.z * t, top = level.storeys, cell = Math.floor(X * 2) + Math.floor(Z * 2) * 80; if (Math.abs(Y - top * 3 + 0.15) < 0.16 && level.slab[cell + top * 6400] && !world.ruin.slabOpen(top, cell)) break;       // the roof is no solid of its own
        const q = spaceAt(level, X, Y, Z); if (q !== null && !house.rooms.visible(q)) { missed.set(`${s} -> ${q} from ${[x, y, z].map(c => c.toFixed(1))} at ${[x + v.x * t, y + v.y * t, z + v.z * t].map(c => c.toFixed(1))}`, 1); break; } }
    }
  }
  return { missed: [...missed.keys()], steps, ms: ms / views };
}

test('no room is missing on any line of sight: doors shut, doors open, and with holes in walls and floors', () => {
  for (const seed of [1, 4, 5, 7, 9, 13, 21, 34]) {
    const level = generateLevel(seed), world = makeWorld(level), { ruin } = world, house = houseRooms(level, ruin.pieces), rnd = rng(seed), views = 60;
    for (const when of ['shut', 'open', 'slam', 'more']) {
      if (when === 'open') world.doors.fill(true);
      if (when === 'slam' || when === 'more') {
        const at = level.rooms.filter(r => r.storey === (when === 'slam' ? 1 : 0) && r.kind !== 'shed')[1], change = ruin.slamTo(slamCode(ruin.pieces, at.x, at.z, at.storey), 9); applyChange(world, change); assert.ok(change.touched.size ?? change.touched.length);
        for (const id of change.touched) house.pierce(id, ruin);
      }
      const { missed, steps, ms } = survey(level, world, house, views, rnd);
      assert.deepEqual(missed.slice(0, 5), [], `seed ${seed} ${when}`); assert.ok(ms < 1.5, `${ms.toFixed(2)} ms`); if (process.env.SHOW) console.log(seed, when, steps, ms.toFixed(3));
    }
  }
});

test('a closed door hides the room behind it, a hole in the wall shows it, set() takes it away again', () => {
  const door = { a: 0, b: 1, c: [[1, 0, 5], [2, 0, 5], [2, 2, 5], [1, 2, 5]], open: false }, rooms = new Rooms(3, [door]);
  cam.aspect = 1; cam.updateProjectionMatrix(); cam.position.set(1.5, 1, 1); cam.rotation.set(0, Math.PI, 0); cam.updateMatrixWorld(); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const see = () => { rooms.see(M.elements, [1.5, 1, 1], [0]); return [0, 1, 2].map(s => rooms.visible(s)); };
  assert.deepEqual(see(), [true, false, false]); door.open = true; assert.deepEqual(see(), [true, true, false]);
  door.open = false; rooms.set('piece', [{ a: 0, b: 2, c: [[1, 1, 5], [1.4, 1, 5], [1.4, 1.4, 5], [1, 1.4, 5]] }]); assert.deepEqual(see(), [true, false, true]);
  const box = x => ({ min: { x, y: 0, z: 8 }, max: { x: x + 1, y: 2, z: 9 } }); assert.ok(rooms.boxVisible(M.elements, 2, box(1)) && !rooms.boxVisible(M.elements, 2, box(-6)), 'only what lies behind the hole');
  rooms.set('piece', null); assert.deepEqual(see(), [true, false, false]);
});
