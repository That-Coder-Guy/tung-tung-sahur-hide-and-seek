import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, getLevel, validateLevel, walkDistance, doorSides, cellAt, propBox, TARGETS } from '../public/js/shared/level.js';
import { GRID, CELL, WORLD, WALL_H, DOOR_H, PROPS, STRUCT, FLOOR, ROLE, SPOT, fwd, angDiff } from '../public/js/shared/constants.js';
import { makeWorld, raycast } from '../public/js/shared/physics.js';

// LEVEL_SEEDS=1-50 checks a range instead of the default sample
const [from, to] = (process.env.LEVEL_SEEDS ?? '').split('-').map(Number);
const N = GRID, SEEDS = to ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : Array.from({ length: 24 }, (_, i) => i * 37 + 1);
const levels = SEEDS.map(s => generateLevel(s));
const each = f => levels.forEach(l => f(l, `seed ${l.seed}`));
/** Cells whose area lies inside a box. */
const cellsOf = b => {
  const out = [];
  for (let z = Math.round(b.z0 / CELL); z < Math.round(b.z1 / CELL); z++)
    for (let x = Math.round(b.x0 / CELL); x < Math.round(b.x1 / CELL); x++) out.push(x + z * N);
  return out;
};
const free = (level, x, z, r) => level.solids.every(s => {
  if (s.y0 >= ROLE.seeker.height) return true;
  const dx = Math.max(s.x0 - x, 0, x - s.x1), dz = Math.max(s.z0 - z, 0, z - s.z1);
  return dx * dx + dz * dz >= r * r - 1e-9;
});

test('every sampled seed yields a playable map in a few attempts', () => {
  each((l, m) => {
    assert.deepEqual(l.problems, [], m);
    assert.deepEqual(validateLevel(l), [], m);
    assert.ok(l.attempt <= 8, `${m}: attempt ${l.attempt}`);
  });
  const first = levels.filter(l => l.attempt === 0).length;
  assert.ok(first >= SEEDS.length / 2, `only ${first} of ${SEEDS.length} first attempts were good`);
});

test('same seed, same map; other seed, other map', () => {
  for (const seed of [5, 38]) {
    const a = generateLevel(seed), b = generateLevel(seed);
    assert.deepEqual(a, b);
  }
  assert.equal(new Set(levels.map(l => l.cells)).size, SEEDS.length);
  assert.ok(new Set(levels.map(l => l.rooms.map(r => r.cells).join())).size === SEEDS.length, 'floor plans repeat');
});

test('odd seeds are accepted, getLevel caches three maps', () => {
  for (const seed of [0, 2147483647, 4294967295, -3]) assert.deepEqual(generateLevel(seed).problems, []);
  const a = getLevel(1);
  assert.equal(getLevel(1), a);
  getLevel(2); getLevel(3); getLevel(1); getLevel(4);
  assert.equal(getLevel(1), a, 'recently used map was evicted');
  getLevel(5); getLevel(6); getLevel(7);
  assert.notEqual(getLevel(1), a, 'cache never evicts');
});

test('shape of the data', () => each((l, m) => {
  assert.equal(l.size, N, m);
  assert.equal(l.cells.length, N * N, m);
  for (const k of ['struct', 'floor', 'roomId', 'walkable']) assert.equal(l[k].length, N * N, `${m} ${k}`);
  for (const k of ['rooms', 'props', 'spots', 'doors']) l[k].forEach((o, i) => assert.equal(o.id, i, `${m} ${k}`));
  assert.equal(l.hiderSpawns.length, 10, m);
  for (let i = 0; i < N * N; i++) {
    const [x, z] = [i % N, (i / N) | 0], rim = x === 0 || z === 0 || x === N - 1 || z === N - 1;
    assert.equal(l.struct[i] === STRUCT.FENCE, rim, `${m}: the fence rings the map`);
    if (l.roomId[i] >= 0) assert.ok(l.floor[i] >= FLOOR.WOOD, `${m}: indoor floor at ${x},${z}`);
  }
}));

test('solids cover exactly the structures, without overlaps', () => each((l, m) => {
  const kinds = { wall: STRUCT.WALL, fence: STRUCT.FENCE, hedge: STRUCT.HEDGE, sill: STRUCT.WINDOW };
  for (const [kind, id] of Object.entries(kinds)) {
    const hit = new Uint8Array(N * N);
    for (const s of l.solids) if (s.kind === kind) { assert.equal(s.y0, 0); for (const i of cellsOf(s)) hit[i]++; }
    for (let i = 0; i < N * N; i++) assert.equal(hit[i], l.struct[i] === id ? 1 : 0, `${m}: ${kind} at ${i % N},${(i / N) | 0}`);
  }
  const lintel = new Uint8Array(N * N), roof = new Uint8Array(N * N);
  for (const s of l.solids) {
    if (s.kind === 'lintel') for (const i of cellsOf(s)) { lintel[i]++; assert.ok(l.struct[i] !== STRUCT.DOOR || (s.y0 === DOOR_H && s.y1 === WALL_H)); }
    if (s.kind === 'roof') for (const i of cellsOf(s)) roof[i]++;
  }
  for (let i = 0; i < N * N; i++) {
    const opening = l.struct[i] === STRUCT.DOOR || l.struct[i] === STRUCT.WINDOW;
    assert.equal(lintel[i], opening ? 1 : 0, m);
    assert.equal(roof[i], opening || l.struct[i] === STRUCT.WALL || l.roomId[i] >= 0 ? 1 : 0, m);
  }
}));

test('props: right footprint, on open floor, not overlapping, backs to the wall', () => each((l, m) => {
  const used = new Map(), floorOnly = p => PROPS[p.type].solid === false;
  for (const p of l.props) {
    const box = propBox(p), cells = cellsOf(box), { w, d } = PROPS[p.type];
    assert.equal(cells.length, (w * d) / CELL ** 2, `${m}: ${p.type} sits on whole cells`);
    for (const i of cells) {
      assert.equal(l.struct[i], STRUCT.OPEN, `${m}: ${p.type} in a structure`);
      assert.equal(l.floor[i] >= FLOOR.WOOD, l.roomId[i] >= 0 || l.floor[i] === FLOOR.CONCRETE, `${m}: ${p.type}`);
      if (floorOnly(p)) continue;
      assert.ok(!used.has(i), `${m}: ${p.type} overlaps ${used.get(i)}`);
      used.set(i, p.type);
    }
    const back = [[0, 1], [1, 0], [0, -1], [-1, 0]][p.rot], reach = (p.rot & 1 ? box.x1 - box.x0 : box.z1 - box.z0) / 2 + CELL / 2;
    const behind = l.struct[cellAt(p.x + back[0] * reach, p.z + back[1] * reach)];
    if (['bed', 'wardrobe', 'bathtub', 'laundry', 'fridge', 'stove', 'toilet', 'tv', 'counter', 'sink', 'bin', 'doghouse'].includes(p.type))
      assert.ok(behind === STRUCT.WALL || (p.type === 'doghouse' && behind === STRUCT.FENCE), `${m}: ${p.type} ${p.id} has nothing behind it`);
  }
}));

test('doors: 1 m wide, framed by walls, clear on both sides', () => each((l, m) => {
  assert.equal(l.doors.length * 2, l.struct.filter(s => s === STRUCT.DOOR).length, m);
  for (const d of l.doors) {
    assert.equal(d.w, 1, m);
    const i = cellAt(d.x - (d.axis === 'x' ? 0.25 : 0), d.z - (d.axis === 'z' ? 0.25 : 0)), along = d.axis === 'x' ? 1 : N, across = d.axis === 'x' ? N : 1;
    assert.equal(l.struct[i - along], STRUCT.WALL, m);
    assert.equal(l.struct[i + 2 * along], STRUCT.WALL, m);
    const [a, b] = doorSides(l, d);
    assert.equal(d.exterior, a < 0 || b < 0, m);
    assert.notEqual(a, b, `${m}: door inside one room`);
    // an actor can walk straight through the middle for 1 m on either side
    for (let t = -1; t <= 1; t += 0.25)
      assert.ok(free(l, d.x + (d.axis === 'x' ? 0 : t), d.z + (d.axis === 'x' ? t : 0), ROLE.seeker.radius), `${m}: door ${d.id} blocked at ${t}`);
    for (const k of [-2, -1, 1, 2]) for (const c of [0, along]) assert.ok(l.walkable[i + c + k * across], `${m}: door ${d.id} not walkable`);
  }
}));

test('windows lead outside and are free on both sides, so hiders can vault', () => each((l, m) => {
  for (const w of l.windows) {
    const [dx, dz] = w.axis === 'x' ? [0, 1] : [1, 0], rooms = [];
    for (const s of [-1, 1]) {
      rooms.push(l.roomId[cellAt(w.x + s * dx * 0.5, w.z + s * dz * 0.5)] >= 0);
      assert.ok(free(l, w.x + s * dx * 0.6, w.z + s * dz * 0.6, ROLE.hider.radius), `${m}: window at ${w.x},${w.z} blocked`);
    }
    assert.deepEqual(rooms.sort(), [false, true], `${m}: window at ${w.x},${w.z}`);
    assert.ok(w.w >= 1, m);
  }
}));

test('hiding spots: inside and outside, each with a reachable exit within arm\'s reach', () => each((l, m) => {
  const dist = walkDistance(l, [cellAt(l.seekerSpawn.x, l.seekerSpawn.z)]);
  assert.equal(l.spots.length, l.props.filter(p => PROPS[p.type].spot).length, m);
  for (const s of l.spots) {
    const p = l.props[s.prop];
    assert.equal(p.spot, s.id, m);
    assert.equal(p.type, s.type, m);
    assert.ok(dist[cellAt(s.exit.x, s.exit.z)] >= 0, `${m}: ${s.type} exit unreachable`);
    assert.ok(free(l, s.exit.x, s.exit.z, ROLE.seeker.radius), `${m}: ${s.type} exit blocked`);
    assert.ok(Math.hypot(s.exit.x - s.x, s.exit.z - s.z) <= SPOT.reach, `${m}: ${s.type} exit too far`);
    assert.equal(l.roomId[cellAt(s.exit.x, s.exit.z)], l.roomId[cellAt(s.x, s.z)], `${m}: ${s.type} exits into another room`);
  }
  const inside = l.spots.filter(s => l.roomId[cellAt(s.x, s.z)] >= 0).length;
  assert.ok(inside >= TARGETS.spotsInside && l.spots.length - inside >= TARGETS.spotsOutside, m);
}));

test('walkable matches the geometry and is one connected area', () => each((l, m) => {
  const dist = walkDistance(l, [cellAt(l.seekerSpawn.x, l.seekerSpawn.z)]);
  let crumbs = 0;
  for (let i = 0; i < N * N; i++) {
    const x = ((i % N) + 0.5) * CELL, z = (((i / N) | 0) + 0.5) * CELL;
    if (l.walkable[i]) assert.ok(dist[i] >= 0, `${m}: ${x},${z} cut off`);
    if (l.struct[i] === STRUCT.DOOR) { assert.equal(l.walkable[i], 1, m); continue; }
    const fits = free(l, x, z, ROLE.seeker.radius);
    if (l.walkable[i]) assert.ok(fits, `${m}: ${x},${z} is not free`);
    else if (fits) crumbs++;
  }
  assert.ok(crumbs <= 24, `${m}: ${crumbs} cells dropped`);
}));

test('spawns: seeker at the gate, hiders apart from each other and from the seeker', () => each((l, m) => {
  const s = l.seekerSpawn, gate = l.gates.find(g => g.kind === 'gate');
  assert.ok(free(l, s.x, s.z, ROLE.seeker.radius) && l.walkable[cellAt(s.x, s.z)], m);
  assert.ok(Math.abs(s.x - gate.x) < 1.5 && gate.z - s.z > 2.3 && gate.z - s.z < 3.2, `${m}: seeker is not at the gate, with room for a camera behind him`);
  assert.ok(gate.z > WORLD - 1 && gate.w <= 3, m);
  l.hiderSpawns.forEach((h, i) => {
    assert.ok(l.walkable[cellAt(h.x, h.z)] && free(l, h.x, h.z, ROLE.hider.radius), `${m}: hider ${i}`);
    assert.ok(Math.hypot(h.x - s.x, h.z - s.z) >= 8, `${m}: hider ${i} next to the seeker`);
    for (const o of l.hiderSpawns.slice(0, i)) assert.ok(Math.hypot(h.x - o.x, h.z - o.z) >= 2 * ROLE.hider.radius, `${m}: hiders overlap`);
  });
  assert.ok(l.doors[l.frontDoor].exterior, m);
}));

test('Sahur starts with nothing right in his face, looking roughly at the front door', () => {
  for (const l of [...levels, ...[42011, 73275, 80114, 91838, 77186].map(s => generateLevel(s))]) {
    const s = l.seekerSpawn, world = makeWorld(l), [fx, fz] = fwd(s.yaw), door = l.doors[l.frontDoor];
    for (const y of [0.6, 1.2, 1.75]) for (const side of [-0.3, 0, 0.3]) {
      const hit = raycast(world, s.x - fz * side, y, s.z + fx * side, fx, 0, fz, 1.9);
      assert.equal(hit, null, `seed ${l.seed}: ${hit?.solid.kind} ${hit?.dist.toFixed(2)} m ahead`);
    }
    assert.ok(Math.abs(angDiff(s.yaw, Math.atan2(s.x - door.x, s.z - door.z))) < 1.45, `seed ${l.seed}: looks away from the house`);
  }
});

test('generation is quick', () => {
  const t0 = performance.now();
  for (let s = 5000; s < 5010; s++) generateLevel(s);
  const ms = (performance.now() - t0) / 10;
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms per level`);
});
