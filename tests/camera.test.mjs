// The camera in a house of several storeys: on stairs, under ceilings, over holes, and out of hiding places upstairs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraRig, SHOULDER } from '../public/js/camera.js';
import { getLevel } from '../public/js/shared/level.js';
import { makeWorld, createActor, stepActor, overlaps } from '../public/js/shared/physics.js';
import { ROLE } from '../public/js/shared/constants.js';
import { stairEnds } from '../public/js/ui/floors.js';

const SEEDS = [1, 4, 5, 7, 9, 13];
const lens = aspect => ({ aspect, fov: 66, position: { set(...p) { this.at = p; } }, rotation: { set(...r) { this.at = r; } }, updateProjectionMatrix() {} });

/** Walks a flight and watches the camera: { up, turn = where the view points off the way walked, aspect }. */
function climb(level, flight, role, { up = true, turn = 0, aspect = 16 / 9 } = {}) {
  const world = makeWorld(level), cam = lens(aspect), rig = new CameraRig(cam, { reducedMotion: true }), [foot, head] = stairEnds(flight), [from, to] = up ? [foot, head] : [head, foot];
  const way = Math.atan2(-(to.x - from.x), -(to.z - from.z)), yaw = way + turn, a = createActor(role, from.x, from.z, yaw), R = ROLE[role], out = { near: Infinity, jump: 0, cut: 0, inside: 0, hidden: 0, n: 0, dist: [] };
  a.y = from.y;
  for (let i = 0; i < 40; i++) rig.follow(world, a, role, yaw, -0.1, 1 / 60, {});
  let last = null, prev = null;
  for (let i = 0; i < 400 && (to.x - a.x) * -Math.sin(way) + (to.z - a.z) * -Math.cos(way) > 0.1; i++) {
    stepActor(world, a, { mx: -Math.sin(-turn), mz: Math.cos(turn), yaw, pitch: 0 }, 1 / 60, {});
    out.hidden += rig.follow(world, { ...a, air: !a.grounded }, role, yaw, -0.1, 1 / 60, { moving: true });
    const [x, y, z] = cam.position.at, d = Math.hypot(x - a.x, y - rig.feet - R.eye, z - a.z);
    out.n++; out.near = Math.min(out.near, d); out.dist.push(d);
    if (last) {
      const move = [x - last[0], y - last[1], z - last[2]], j = Math.hypot(move[0] - (a.x - prev[0]), move[1], move[2] - (a.z - prev[1]));
      // back through a wall or a lintel there is no way but a cut, from behind the wall to right behind the player
      if (j > 0.45 && [0.2, 0.4, 0.6, 0.8].some(k => overlaps(world, last[0] + move[0] * k, last[1] + move[1] * k - 0.12, last[2] + move[2] * k, 0.12, 0.24))) out.cut = Math.max(out.cut, j); else out.jump = Math.max(out.jump, j);
    }
    const s = overlaps(world, x, y - 0.05, z, 0.05, 0.1);
    if (s && s.kind !== 'rail' && s.kind !== 'cap') out.inside++;
    last = [x, y, z]; prev = [a.x, a.z];
  }
  out.arrived = Math.abs(a.y - to.y) < 0.05;
  out.dist.sort((p, q) => p - q); out.middle = out.dist[out.dist.length >> 1];
  return out;
}

test('on every flight of six houses the camera stays behind the player, outside the walls, and never jumps', { timeout: 60000 }, () => {
  const rows = [];
  for (const seed of SEEDS) for (const flight of getLevel(seed).stairs) for (const role of ['hider', 'seeker']) for (const up of [true, false]) for (const aspect of [16 / 9, 0.46]) {
    const c = climb(getLevel(seed), flight, role, { up, aspect }), what = `seed ${seed}, flight ${flight.id}, ${role} ${up ? 'up' : 'down'} ${aspect > 1 ? 'wide' : 'tall'}`;
    rows.push({ what, near: c.near.toFixed(2), middle: c.middle.toFixed(2), jump: c.jump.toFixed(2), cut: c.cut.toFixed(2), inside: c.inside, hidden: c.hidden });
    if (process.env.SHOW) continue;
    assert.ok(c.arrived, `${what}: did not arrive`);
    assert.equal(c.inside, 0, `${what}: ${c.inside} of ${c.n} frames inside something`);
    assert.ok(c.jump <= 0.45, `${what}: jumps ${c.jump} m`);
    assert.ok(c.cut < 1.4, `${what}: cuts ${c.cut} m`);
    if (up) assert.ok(c.middle >= 0.8 * SHOULDER[role].back, `${what}: ${c.middle} m away`);
  }
  if (process.env.SHOW) console.table(rows);
});

test('looking aside on the stairs the camera may come close, but not into a wall', () => {
  for (const seed of SEEDS) for (const flight of getLevel(seed).stairs) for (const turn of [0.6, -0.6, Math.PI / 2, -Math.PI / 2]) {
    const c = climb(getLevel(seed), flight, 'hider', { turn });
    assert.equal(c.inside, 0, `seed ${seed} ${turn}`);
  }
});

test('stairs tilt the picture a little, and level ground does not', () => {
  const level = getLevel(1), world = makeWorld(level), cam = lens(1.6), rig = new CameraRig(cam), s = level.stairs[0], [foot, head] = stairEnds(s), yaw = Math.atan2(-(head.x - foot.x), -(head.z - foot.z));
  const mid = { x: (foot.x + head.x) / 2, y: s.y + 1.5, z: (foot.z + head.z) / 2 };
  for (let i = 0; i < 120; i++) rig.follow(world, mid, 'hider', yaw, 0, 1 / 60);
  assert.ok(rig.pitch > 0.15 && rig.pitch < 0.25, `up: ${rig.pitch}`);
  for (let i = 0; i < 120; i++) rig.follow(world, mid, 'hider', yaw + Math.PI, 0, 1 / 60);
  assert.ok(rig.pitch < 0.02, `down: ${rig.pitch}`);
  for (let i = 0; i < 180; i++) rig.follow(world, { ...level.seekerSpawn, y: 0 }, 'hider', 0, 0, 1 / 60);
  assert.ok(Math.abs(rig.pitch) < 0.31 * rig.lift + 1e-3);
});

test('whoever hides upstairs looks out upstairs', () => {
  for (const seed of SEEDS) {
    const level = getLevel(seed), cam = lens(1), rig = new CameraRig(cam, { reducedMotion: true });
    for (const spot of level.spots) {
      rig.peek(spot, 0, 0, 0.016);
      const y = cam.position.at[1] - spot.y;
      assert.ok(y > 0.2 && y < 1.3, `${spot.type} on storey ${spot.storey}: ${y}`);
    }
  }
});

test('a kid that walks away from the wall at its back stays in the picture', () => {
  let tried = 0; const lost = [];
  for (const seed of SEEDS.slice(0, 4)) {
    const level = getLevel(seed), world = makeWorld(level), N = level.size;
    for (let i = 0; i < N * N * level.storeys && tried < 240; i += 3) {
      const k = Math.floor(i / (N * N)), cell = i % (N * N), cx = cell % N, cz = Math.floor(cell / N); if (level.roomId[i] < 0 || level.struct[i]) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const free = n => Array.from({ length: n }, (_, q) => level.walkable[i + (dx + dz * N) * (q + 1)]).every(Boolean); if (level.struct[i - dx - dz * N] !== 1 || !free(5)) continue; tried++;
        const x = cx * 0.5 + 0.25 - dx * 0.1, z = cz * 0.5 + 0.25 - dz * 0.1, yaw = Math.atan2(-dx, -dz), a = createActor('hider', x, z, yaw), rig = new CameraRig(lens(16 / 9), { reducedMotion: true }); a.y = k * 3;
        let was = true; for (let n = 0; n < 60; n++) was = rig.follow(world, a, 'hider', yaw, -0.1, 1 / 60, {});
        for (let n = 0; n < 70; n++) { stepActor(world, a, { mx: 0, mz: 1, yaw, pitch: 0 }, 1 / 60, {}); const gone = rig.follow(world, a, 'hider', yaw, -0.1, 1 / 60, { moving: true }); if (gone && !was) { lost.push(`${seed}: ${x},${z} storey ${k}, step ${n}`); break; } was = gone; }
      }
    }
  }
  assert.ok(tried > 60, `${tried} places`); assert.ok(lost.length <= tried * 0.02, `${lost.length} of ${tried}: ${lost.slice(0, 5).join('; ')}`);
});

test('on a phone held upright Sahur comes into the picture after a cut, and a door frame does not make him blink', () => {
  const open = makeWorld(getLevel(1)), s = open.level.seekerSpawn;
  for (const aspect of [0.46, 16 / 9]) {
    const rig = new CameraRig(lens(aspect), { reducedMotion: true }), a = { x: s.x, y: 0, z: s.z }; rig.cut();
    let hidden = true; for (let i = 0; i < 180; i++) hidden = rig.follow(open, a, 'seeker', s.yaw, -0.1, 1 / 60, {});
    assert.equal(hidden, false, `${aspect}: ${rig.dist.toFixed(2)} m behind him`);
    if (aspect < 1) continue;
    const seen = Array.from({ length: 6 }, () => { rig.dist = 0.7; return rig.follow(open, a, 'seeker', s.yaw, -0.1, 1 / 60, {}); }); assert.ok(!seen.includes(true), `${seen}`);
  }
});
test('with a wall close on the right the camera looks over the left shoulder, and goes back later', () => {
  const rig = new CameraRig(lens(16 / 9), { reducedMotion: true }), wall = { on: true }; rig.probe = (_w, _x, _y, _z, dx, dy, dz, max) => (wall.on && dx > 0.9 ? Math.min(max, 0.5) : max);
  let last = null, jump = 0;
  const run = n => { for (let i = 0; i < n; i++) { rig.chooseShoulder(null, 0, 1, 0, 1, 0, 0.42, 1 / 60); if (last !== null) jump = Math.max(jump, Math.abs(rig.over - last)); last = rig.over; } };
  run(90); assert.equal(rig.over, -1); wall.on = false; run(120); assert.equal(rig.over, 1); assert.ok(jump < 0.1);
});
