// The camera in a house of several storeys: on stairs, under ceilings, over holes, and out of hiding places upstairs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraRig, SHOULDER } from '../public/js/camera.js';
import { getLevel } from '../public/js/shared/level.js';
import { makeWorld, createActor, stepActor, overlaps, floorUnder } from '../public/js/shared/physics.js';
import { ROLE, fwd } from '../public/js/shared/constants.js';
import { stairEnds, handrails } from '../public/js/ui/floors.js';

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

test('beside the stairs no handrail lies right in front of the lens', () => {
  let n = 0, near = 0;
  for (const seed of [1, 4, 7]) {
    const level = getLevel(seed), world = makeWorld(level), rails = handrails(level);
    assert.ok(rails.length > level.rails.length, 'the banisters of the flights, too');
    for (const s of level.stairs) for (let out = -2; out <= 2; out += 0.35) for (let on = -1.5; on <= 6; on += 0.5) {
      const [fx, fz] = fwd(s.dir * Math.PI / 2), x = s.x + fx * on - fz * out, z = s.z + fz * on + fx * out, y = floorUnder(world, x, s.y + 1.2, z, 0.2);
      if (y < s.y - 0.1 || overlaps(world, x, y + 0.02, z, 0.27, 1.2)) continue;
      for (let k = 0; k < 12; k++) {
        const cam = lens(16 / 9); new CameraRig(cam, { reducedMotion: true }).follow(world, { x, y, z }, 'hider', k * Math.PI / 6, 0, 1 / 60, {}); n++;
        for (const { a, b } of rails) {
          const p = cam.position.at, d = b.map((v, i) => v - a[i]), t = Math.min(1, Math.max(0, d.reduce((sum, v, i) => sum + v * (p[i] - a[i]), 0) / d.reduce((sum, v) => sum + v * v, 0)));
          if (Math.hypot(...d.map((v, i) => a[i] + v * t - p[i])) < 0.15) near++;
        }
      }
    }
  }
  assert.ok(n > 1000, `${n} views`); assert.ok(near <= n * 0.001, `${near} of ${n} views`);         // only where a wall on the other side leaves no room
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

test('a kid stays in the picture with his back to the wall, also in the very first frame', () => {
  let n = 0, hidden = 0, first = 0;
  for (const seed of SEEDS) {
    const level = getLevel(seed), world = makeWorld(level);
    for (const r of level.rooms) for (let k = 0; k < 8; k++) {
      const yaw = k * Math.PI / 4, dx = Math.sin(yaw), dz = Math.cos(yaw);
      let x = r.x, z = r.z;
      if (overlaps(world, x, r.y + 0.05, z, 0.3, 1.2)) continue;
      for (let i = 0; i < 60 && !overlaps(world, x + dx * 0.05, r.y + 0.05, z + dz * 0.05, 0.3, 1.2); i++) { x += dx * 0.05; z += dz * 0.05; }      // backwards until something is there
      const rig = new CameraRig(lens(16 / 9), { reducedMotion: true }); n++;
      rig.cut(); first += rig.follow(world, { x, y: r.y, z }, 'hider', yaw, -0.12, 1 / 60, {});
      let last; for (let i = 0; i < 60; i++) last = rig.follow(world, { x, y: r.y, z }, 'hider', yaw, -0.12, 1 / 60, {});
      hidden += last;
    }
  }
  assert.ok(n > 200, `${n}`); assert.ok(first <= n * 0.05 && hidden <= n * 0.05, `${first} and ${hidden} of ${n} without the kid`);
});

test('with a trap in hand the camera sees the floor in front of the kid past his cap', () => {
  const world = makeWorld(getLevel(1)), s = world.level.seekerSpawn, cam = lens(16 / 9), rig = new CameraRig(cam, { reducedMotion: true });
  for (let i = 0; i < 90; i++) rig.follow(world, { x: s.x, y: 0, z: s.z }, 'hider', s.yaw, -0.1, 1 / 60, { floor: 1 });
  const [x, y, z] = cam.position.at, fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), to = [s.x + fx * 0.8 - x, -y, s.z + fz * 0.8 - z], k = Math.atan2(-to[1], Math.hypot(to[0], to[2]));
  assert.ok(rig.pitch < -0.4 && Math.abs(k + rig.pitch) < 0.5, `looks ${rig.pitch}, the place is at ${-k}`);
  // nearest the line from the lens to that place comes to the middle of his head
  const head = [s.x - x, 1.05 - y, s.z - z], len = Math.hypot(...to), t = (head[0] * to[0] + head[1] * to[1] + head[2] * to[2]) / len ** 2, off = Math.hypot(...head.map((h, i) => h - to[i] * t));
  assert.ok(off > 0.3, `${off.toFixed(2)} m past his head`);
  for (let i = 0; i < 90; i++) rig.follow(world, { x: s.x, y: 0, z: s.z }, 'hider', s.yaw, -0.1, 1 / 60, {});
  assert.ok(Math.abs(rig.pitch + 0.1) < 0.05, 'and back');
});

test('with a gun in hand a wall behind the kid lifts the camera, but does not tip the aim', () => {
  const world = makeWorld(getLevel(1)), hits = (r, z) => overlaps(world, r.x, r.y + 0.05, z, 0.3, 1.2);
  const back = r => { let z = r.z; while (!hits(r, z + 0.05)) z += 0.05; return z; };                                    // to the first thing behind the middle of the room
  const r = world.level.rooms.find(q => !hits(q, q.z) && hits(q, back(q) + 0.05).kind === 'wall'), z = back(r);
  for (const aims of [true, false]) {
    const rig = new CameraRig(lens(16 / 9), { reducedMotion: true });
    for (let i = 0; i < 90; i++) rig.follow(world, { x: r.x, y: r.y, z }, 'hider', 0, -0.05, 1 / 60, { aims });
    assert.ok(rig.lift > 0.5, 'close to the wall'); assert.equal(Math.abs(rig.pitch + 0.05) < 1e-3, aims);
  }
});

test('on the stairs with a gun in hand he looks past the kid, not at the back of his cap', () => {
  for (const seed of SEEDS) for (const flight of getLevel(seed).stairs) for (const aspect of [16 / 9, 0.46]) {
    const level = getLevel(seed), world = makeWorld(level), [foot, head] = stairEnds(flight), yaw = Math.atan2(foot.x - head.x, foot.z - head.z), off = aims => {
      const cam = lens(aspect), rig = new CameraRig(cam, { reducedMotion: true }), x = (foot.x + head.x) / 2, z = (foot.z + head.z) / 2, y = floorUnder(world, x, (foot.y + head.y) / 2 + 0.4, z, 0.1);
      for (let i = 0; i < 90; i++) rig.follow(world, { x, y, z }, 'hider', yaw, 0.2, 1 / 60, { aims });
      const [cx, , cz] = cam.position.at;
      return Math.abs((cx - x) * Math.cos(yaw) - (cz - z) * Math.sin(yaw));                      // how far beside him the lens is
    };
    assert.ok(off(true) > 0.25 && off(true) > off(false) + 0.1, `seed ${seed}, ${aspect}: ${off(true).toFixed(2)} m beside him, ${off(false).toFixed(2)} without a gun`);
  }
});

test('whoever watches him lie there has him in the middle of the picture', () => {
  const world = makeWorld(getLevel(1)), s = world.level.seekerSpawn, cam = lens(16 / 9), rig = new CameraRig(cam, { reducedMotion: true });
  const yaw = rig.roomiest(world, s, s.yaw);
  for (let i = 0; i < 60; i++) rig.follow(world, s, 'seeker', yaw, -0.5, 1 / 60, { asleep: true, lies: true });
  const [x, y, z] = cam.position.at, d = Math.hypot(s.x - x, s.z - z), down = Math.atan2(y - s.y - 0.35, d);
  assert.ok(d > 1.5 && Math.abs(down + rig.pitch) < 0.2, `he is ${down.toFixed(2)} down, the view ${(-rig.pitch).toFixed(2)}`);
});
