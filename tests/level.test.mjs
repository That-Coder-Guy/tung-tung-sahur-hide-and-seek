import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { generateLevel, getLevel, validateLevel, walkDistance, doorSides, cellAt, propBox, treadBoxes, floorY, LAYERS, SIZE, TARGETS } from '../public/js/shared/level.js';
import { GRID, CELL, WORLD, WALL_H, DOOR_H, STOREY_H, SLAB_H, RAIL_H, STEP_UP, PROPS, STRUCT, FLOOR, ROLE, SPOT, fwd, angDiff } from '../public/js/shared/constants.js';
import { makeWorld, raycast, overlaps, floorUnder } from '../public/js/shared/physics.js';
import { connected, waysDown } from '../public/js/shared/nav.js';
import { kidRooms } from '../public/js/render/storeys.js';

// LEVEL_SEEDS=1-300 checks another range than the default one
const [from, to] = (process.env.LEVEL_SEEDS ?? '').split('-').map(Number);
const N = GRID, SEEDS = to ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : Array.from({ length: 100 }, (_, i) => i + 1);
const levels = SEEDS.map(s => generateLevel(s)), share = f => levels.filter(f).length / levels.length;
const each = f => levels.forEach(l => f(l, `seed ${l.seed}`));
const at = i => [i % N, ((i % SIZE) / N) | 0, (i / SIZE) | 0], DIRS = [1, -1, N, -N];
/** Cells whose area lies inside a box, on storey k. */
const cellsOf = (b, k = 0) => {
  const out = [];
  for (let z = Math.round(b.z0 / CELL); z < Math.round(b.z1 / CELL); z++)
    for (let x = Math.round(b.x0 / CELL); x < Math.round(b.x1 / CELL); x++) out.push(x + z * N + k * SIZE);
  return out;
};
/** Room for a body of radius r that stands at height y. */
const free = (level, x, z, r, y = 0) => level.solids.every(s => {
  if (s.y0 >= y + ROLE.seeker.height - 1e-6 || s.y1 <= y + (s.kind === 'cap' ? 0 : STEP_UP) + 1e-6) return true;          // nobody steps onto a sloping roof
  const dx = Math.max(s.x0 - x, 0, x - s.x1), dz = Math.max(s.z0 - z, 0, z - s.z1);
  return dx * dx + dz * dz >= r * r - 1e-9;
});

test('every sampled seed yields a playable map in a few attempts', () => {
  each((l, m) => {
    assert.deepEqual(l.problems, [], m);
    assert.deepEqual(validateLevel(l), [], m);
    assert.ok(l.attempt < 10, `${m}: attempt ${l.attempt}`);
  });
  assert.ok(share(l => l.attempt === 0) >= 0.75, `only ${share(l => l.attempt === 0)} of the first attempts were good`);
});

test('houses have two or three storeys and differ in outline', () => {
  /** Outline of a storey as text, and whether its bounding rectangle lacks a corner. */
  const outline = (l, k) => {
    const cells = []; let x0 = N, z0 = N, x1 = 0, z1 = 0;
    const house = i => l.roomId[i] >= 0 && l.rooms[l.roomId[i]].kind !== 'shed';
    for (let i = k * SIZE; i < (k + 1) * SIZE; i++) if (house(i)) { const [x, z] = at(i); cells.push(`${x},${z}`); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { key: cells.join(' '), cut: [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].some(([x, z]) => !house(x + z * N + k * SIZE)) };
  };
  const cut = l => outline(l, 0).cut, third = l => l.storeys === 3, terrace = l => l.letters.slice(SIZE, 2 * SIZE).split('t').length > 40;
  each((l, m) => assert.ok(l.storeys === 2 || l.storeys === 3, m));
  assert.ok(share(l => cut(l) || third(l) || terrace(l)) >= 0.6, 'plain boxes');
  for (const [what, f, least] of [['a corner cut out', cut, 0.6], ['a terrace upstairs', terrace, 0.4], ['a third storey', third, 0.5]]) assert.ok(share(f) >= least, `${what}: ${share(f)}`);
  assert.ok(share(third) < 0.9);
  assert.ok(new Set(levels.map(l => outline(l, 0).key + outline(l, 1).key)).size >= levels.length * 0.98, 'outlines repeat');
});

test('same seed, same map; other seed, other map', () => {
  for (const seed of [5, 38]) {
    const a = generateLevel(seed), b = generateLevel(seed);
    assert.deepEqual(a, b);
  }
  assert.equal(new Set(levels.map(l => l.cells)).size, SEEDS.length);
  assert.ok(new Set(levels.map(l => l.rooms.map(r => r.cells).join())).size >= SEEDS.length * 0.98, 'floor plans repeat');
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
  assert.equal(l.cells.length, LAYERS * SIZE, m);
  for (const k of ['struct', 'floor', 'roomId', 'walkable', 'rise', 'cover']) assert.equal(l[k].length, l.storeys * SIZE, `${m} ${k}`);
  assert.equal(l.slab.length, (l.storeys + 1) * SIZE, m);
  for (const o of [...l.rooms, ...l.props, ...l.spots, ...l.doors, ...l.windows, ...l.rails]) assert.equal(o.y, o.storey * STOREY_H, m);
  for (const k of ['rooms', 'props', 'spots', 'doors', 'stairs', 'rails']) l[k].forEach((o, i) => assert.equal(o.id, i, `${m} ${k}`));
  assert.equal(l.hiderSpawns.length, 10, m);
  for (let i = 0; i < l.struct.length; i++) {
    const [x, z, k] = at(i), rim = !k && (x === 0 || z === 0 || x === N - 1 || z === N - 1);
    assert.equal(l.struct[i] === STRUCT.FENCE, rim, `${m}: the fence rings the map`);
    if (k && l.slab[i] && l.struct[i] === STRUCT.OPEN) assert.equal(l.roomId[i] < 0, l.floor[i] >= FLOOR.DECK, `${m}: neither room nor terrace at ${x},${z},${k}`);
    if (l.roomId[i] >= 0 && l.struct[i] !== STRUCT.VOID) assert.ok(l.floor[i] >= FLOOR.WOOD && l.floor[i] < FLOOR.DECK, `${m}: indoor floor at ${x},${z}`);
  }
}));

test('solids cover exactly the structures, without overlaps', () => each((l, m) => {
  const T = l.struct.length, kinds = { wall: STRUCT.WALL, fence: STRUCT.FENCE, hedge: STRUCT.HEDGE, sill: STRUCT.WINDOW };
  for (const [kind, id] of Object.entries(kinds)) {
    const hit = new Uint8Array(T);
    for (const s of l.solids) if (s.kind === kind || (kind === 'wall' && s.kind === 'post')) { assert.equal(s.y0, s.storey * STOREY_H); for (const i of cellsOf(s, s.storey)) hit[i]++; }
    for (let i = 0; i < T; i++) assert.equal(hit[i], l.struct[i] === id ? 1 : 0, `${m}: ${kind} at ${at(i)}`);
  }
  const lintel = new Uint8Array(T), slab = new Uint8Array(T + SIZE);
  for (const s of l.solids) {
    if (s.kind === 'lintel') for (const i of cellsOf(s, s.storey)) { lintel[i]++; assert.ok(l.struct[i] !== STRUCT.DOOR || (Math.abs(s.y0 - s.storey * STOREY_H - DOOR_H) < 1e-3 && Math.abs(s.y1 - s.storey * STOREY_H - WALL_H) < 1e-3)); }
    if (s.kind === 'slab') { assert.ok(Math.abs(s.y1 - s.y0 - SLAB_H) < 1e-9); for (const i of cellsOf(s, s.storey)) slab[i]++; }
  }
  for (let i = 0; i < T; i++) {
    const [, , k] = at(i), indoors = l.roomId[i] >= 0;
    assert.equal(lintel[i], l.struct[i] === STRUCT.DOOR || l.struct[i] === STRUCT.WINDOW ? 1 : 0, m);
    if (k) assert.equal(slab[i], l.slab[i], `${m}: slab at ${at(i)}`);
    // something over every room: the next floor, or the stairs that go up through it
    if (indoors) assert.ok(l.slab[i + SIZE] || l.stairs.some(s => s.storey === k && cellsOf(s.hole, k).includes(i)), `${m}: no ceiling at ${at(i)}`);
    // and walls stand on something
    if (k && l.struct[i] >= STRUCT.WALL && l.struct[i] <= STRUCT.DOOR) assert.ok(l.slab[i], `${m}: a wall in the air at ${at(i)}`);
  }
}));

test('stairs: nine equal steps from floor to floor, wide enough for Sahur, with a rail around the hole', () => each((l, m) => {
  assert.equal(l.stairs.length, l.storeys - 1, m);
  const w = makeWorld(l);
  for (const st of l.stairs) {
    const [fx, fz] = fwd(st.dir * Math.PI / 2).map(Math.round), treads = treadBoxes(st);
    assert.equal(treads.length, 9);
    treads.forEach((t, n) => assert.ok(Math.abs(t.y1 - st.y - (n + 1) * 0.3) < 1e-9 && Math.abs((t.x1 - t.x0) * (t.z1 - t.z0) - 0.75) < 1e-9, m));
    for (let n = 0; n < 9; n++) assert.equal(overlaps(w, st.x + fx * (n + 0.5) * CELL, st.y + (n + 2) * 0.3 + 0.01, st.z + fz * (n + 0.5) * CELL, ROLE.seeker.radius, ROLE.seeker.height - 0.3, { doors: false })?.kind ?? 'free', 'free', `${m}: head room on step ${n}`);
    for (const d of [-0.5, 5]) assert.ok(free(l, st.x + fx * d, st.z + fz * d, ROLE.seeker.radius, st.y + (d < 0 ? 0 : STOREY_H)), `${m}: flight ${st.id} blocked`);
  }
  // whoever stands at an edge upstairs has a wall, a rail or the stairs in front of him
  for (let i = SIZE; i < l.walkable.length; i++) if (l.walkable[i] && !l.rise[i]) for (const d of DIRS) {
    const j = i + d, [x, z, k] = at(i), [u, v] = at(j);
    if (l.slab[j] || l.rise[j - SIZE] === 9 || (l.rise[j] && l.rise[j] <= 3)) continue;
    assert.ok(raycast(w, (x + 0.5) * CELL, k * STOREY_H + RAIL_H / 2, (z + 0.5) * CELL, u - x, 0, v - z, CELL), `${m}: open edge at ${at(i)}`);
  }
}));

test('every upper storey has two ways down besides the stairs, flat roofs beside rooms are terraces', () => levels.slice(0, 20).forEach(l => {
  for (let k = 1; k < l.storeys; k++) assert.ok(waysDown(l, k).length >= 2, `seed ${l.seed}, storey ${k}`);
}));

test('Sahur can walk to practically every place a hider can stand at', () => {
  let all = 0, cut = 0;
  for (const l of levels.slice(0, 12)) {
    const w = makeWorld(l), was = [all, cut];
    for (let i = 0; i < l.struct.length; i++) {
      const [cx, cz, k] = at(i), x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL, y = k * STOREY_H;
      if (!l.slab[i] || overlaps(w, x, y + 0.01, z, ROLE.hider.radius, ROLE.hider.crouchHeight) || floorUnder(w, x, y + 0.01, z, 0.1) < y - 0.05) continue;
      all++;
      if (!connected(w, l.seekerSpawn, { x, y, z })) cut++;
    }
    assert.ok(cut - was[1] <= 0.01 * (all - was[0]), `seed ${l.seed}: ${cut - was[1]} of ${all - was[0]} places`);
  }
  assert.ok(all > 40000);
});

test('props: right footprint, on open floor, not overlapping, backs to the wall', () => each((l, m) => {
  const used = new Map(), floorOnly = p => PROPS[p.type].solid === false;
  for (const p of l.props) {
    if (p.type === 'cupboard') { assert.ok(l.stairs.some(s => s.solid && Math.hypot(s.x - p.x, s.z - p.z) < 4.6), m); continue; }        // under the stairs
    const box = propBox(p), cells = cellsOf(box, p.storey), { w, d } = PROPS[p.type];
    assert.equal(cells.length, (w * d) / CELL ** 2, `${m}: ${p.type} sits on whole cells`);
    for (const i of cells) {
      assert.equal(l.struct[i], STRUCT.OPEN, `${m}: ${p.type} in a structure`);
      assert.equal(l.floor[i] >= FLOOR.WOOD && l.floor[i] < FLOOR.DECK, l.roomId[i] >= 0 || l.floor[i] === FLOOR.CONCRETE, `${m}: ${p.type}`);
      if (floorOnly(p)) continue;
      assert.ok(!used.has(i), `${m}: ${p.type} overlaps ${used.get(i)}`);
      used.set(i, p.type);
    }
    const back = [[0, 1], [1, 0], [0, -1], [-1, 0]][p.rot], reach = (p.rot & 1 ? box.x1 - box.x0 : box.z1 - box.z0) / 2 + CELL / 2;
    const behind = l.struct[cellAt(p.x + back[0] * reach, p.z + back[1] * reach, p.storey)];
    if (['bed', 'wardrobe', 'closet', 'dresser', 'nightstand', 'washer', 'bookshelf', 'bathtub', 'laundry', 'fridge', 'stove', 'toilet', 'tv', 'counter', 'sink', 'bin', 'doghouse'].includes(p.type))
      assert.ok(behind === STRUCT.WALL || (p.type === 'doghouse' && behind === STRUCT.FENCE), `${m}: ${p.type} ${p.id} has nothing behind it`);
  }
}));

test('a family could live here: rooms, ways and furniture of an American house', () => {
  const some = { suite: 0, washer: 0, closets: 0, bedrooms: 0, nightstand: 0, chairs: 0, places: 0, ends: 0 };
  each((l, m) => {
    const { rooms } = l, room = p => rooms[l.roomId[cellAt(p.x, p.z, p.storey)]], next = rooms.map(() => new Set()), kinds = k => rooms.filter(r => r.kind === k);
    const things = rooms.map(() => ({})), has = (r, type) => things[r.id][type] ?? 0;
    for (const p of l.props) { const r = room(p); if (r) things[r.id][p.type] = (things[r.id][p.type] ?? 0) + 1; }
    for (const d of l.doors) { const [a, b] = doorSides(l, d); for (const [p, q] of [[a, b], [b, a]]) if (p >= 0 && q >= 0) next[p].add(rooms[q]); }
    for (const kind of ['living', 'kitchen', 'dining']) assert.ok(kinds(kind).length === 1 && !kinds(kind)[0].storey, `${m}: ${kind}`);
    assert.ok(kinds('study').length <= 1 && kinds('laundry').length <= 1, `${m}: one study, one laundry at most`);
    const baths = kinds('bathroom'), beds = kinds('bedroom');
    for (const b of baths) {
      assert.ok(has(b, 'toilet') === 1 && has(b, 'sink') === 1, `${m}: toilet and basin in bathroom ${b.id}`);
      const to = [...next[b.id]].map(r => r.kind); assert.ok(to.length === 1 || to.filter(k => k === 'hall').length === 1 && to.length <= 3 && to.every(k => k === 'hall' || k === 'bedroom'), `${m}: bathroom ${b.id} leads to ${to}`);          // a way through only between the hall and bedrooms
    }
    for (let k = 0; k < l.storeys; k++) assert.ok(baths.some(b => b.storey === k && [...next[b.id]].some(r => r.kind === 'hall')), `${m}: no bathroom off the hall on storey ${k}`);
    const own = baths.filter(b => ![...next[b.id]].some(r => r.kind === 'hall'));
    assert.ok(own.length <= 1 && own.every(b => has(b, 'bathtub') === 1), `${m}: one bathroom at most belongs to a bedroom, and it has the tub`);
    assert.ok(baths.some(b => has(b, 'bathtub')), `${m}: nowhere to have a bath`);
    for (const b of beds) assert.ok([...next[b.id]].some(r => r.kind === 'hall') && has(b, 'bed') === 1, `${m}: bedroom ${b.id}`);
    assert.ok(beds.filter(b => !b.storey).length <= 1 && beds.filter(b => b.storey).length >= 2, `${m}: bedrooms are upstairs, one guest room at most below`);
    for (const k of kidRooms(l)) assert.ok(rooms[k].kind === 'bedroom' && rooms[k].storey > 0 && !own.some(b => [...next[b.id]][0].id === k), `${m}: children sleep in room ${k}`);
    assert.ok(has(kinds('dining')[0], 'table') === 1 && has(kinds('dining')[0], 'chair') >= 2, `${m}: a table to dine at, with chairs`);
    assert.ok(['fridge', 'stove', 'sink', 'counter'].every(t => has(kinds('kitchen')[0], t)), `${m}: kitchen`);
    assert.ok(has(kinds('living')[0], 'sofa') === 1 && !has(kinds('living')[0], 'wardrobe'), `${m}: living room`);
    for (const r of rooms) {
      if (r.kind !== 'bedroom') assert.ok(!has(r, 'wardrobe') && !has(r, 'dresser') && !has(r, 'bed'), `${m}: bedroom furniture in the ${r.kind}`);
      if (['kitchen', 'bathroom', 'laundry'].includes(r.kind)) assert.ok(!has(r, 'bookshelf'), `${m}: books in the ${r.kind}`);
      if (r.kind === 'hall') assert.ok((has(r, 'bookshelf') + has(r, 'bench')) <= 1, `${m}: the hall is no store room`);
    }
    assert.ok(l.props.some(p => p.type === 'closet'), `${m}: no closet`);
    const places = Array.from({ length: l.storeys }, (_, k) => l.spots.filter(s => s.storey === k && room(s) && room(s).kind !== 'shed').length);
    places.forEach((n, k) => assert.ok(n >= [3, 4, 1][k], `${m}: ${places.join('/')} places to hide`));
    some.suite += own.length; some.washer += l.props.some(p => p.type === 'washer'); some.chairs += has(kinds('dining')[0], 'chair') >= 4;
    const open = new Set(); l.roomId.forEach((r, i) => { for (const d of [1, N]) { const q = l.roomId[i + d]; if (r >= 0 && q >= 0 && q !== r && i % SIZE < SIZE - d) open.add(r).add(q); } });          // rooms with an archway
    for (const s of l.spots) { const r = room(s); if (r && r.kind !== 'shed') { some.places++; some.ends += !open.has(r.id) && l.doors.filter(d => doorSides(l, d).includes(r.id)).length === 1; } }
    some.bedrooms += beds.length; some.closets += beds.filter(b => has(b, 'closet') || has(b, 'wardrobe') || has(b, 'dresser')).length; some.nightstand += beds.filter(b => has(b, 'nightstand')).length;
  });
  const n = levels.length, text = JSON.stringify(some);
  assert.ok(some.suite >= n * 0.95 && some.washer >= n * 0.95 && some.chairs >= n * 0.6, text);
  assert.ok(some.ends <= some.places * 0.34, `hiding places in rooms with one door: ${text}`);          // 44 % of them were before bedrooms had a second door
  assert.ok(some.closets >= some.bedrooms * 0.85 && some.nightstand >= some.bedrooms * 0.9, text);
  assert.ok(levels.reduce((q, l) => q + l.spots.length, 0) / n >= 25, 'enough places to hide in the mean');
});

test('doors: 1 m wide, framed by walls, clear on both sides', () => each((l, m) => {
  assert.equal(l.doors.length * 2, l.struct.filter(s => s === STRUCT.DOOR).length, m);
  for (const d of l.doors) {
    assert.equal(d.w, 1, m);
    const i = cellAt(d.x - (d.axis === 'x' ? 0.25 : 0), d.z - (d.axis === 'z' ? 0.25 : 0), d.storey), along = d.axis === 'x' ? 1 : N, across = d.axis === 'x' ? N : 1;
    assert.equal(l.struct[i - along], STRUCT.WALL, m);
    assert.equal(l.struct[i + 2 * along], STRUCT.WALL, m);
    const [a, b] = doorSides(l, d);
    assert.equal(d.exterior, a < 0 || b < 0, m);
    assert.notEqual(a, b, `${m}: door inside one room`);
    // an actor can walk straight through the middle, for 1 m on either side
    const deep = d.storey ? (d.exterior ? 0.5 : 0.75) : 1;                          // a balcony has a rail
    for (let t = -deep; t <= deep; t += 0.25)
      assert.ok(free(l, d.x + (d.axis === 'x' ? 0 : t), d.z + (d.axis === 'x' ? t : 0), ROLE.seeker.radius, d.y), `${m}: door ${d.id} blocked at ${t}`);
    for (const k of deep < 1 ? [-1, 1] : [-2, -1, 1, 2]) assert.ok(l.walkable[i + k * across] || l.walkable[i + along + k * across], `${m}: door ${d.id} not walkable`);
  }
}));

test('windows lead outside and are free on both sides, so hiders can vault', () => {
  let blocked = 0, all = 0;
  each((l, m) => {
    for (const w of l.windows) {
      const [dx, dz] = w.axis === 'x' ? [0, 1] : [1, 0], rooms = [];
      for (const s of [-1, 1]) {
        rooms.push(l.roomId[cellAt(w.x + s * dx * 0.5, w.z + s * dz * 0.5, w.storey)] >= 0);
        all++;
        blocked += !free(l, w.x + s * dx * 0.6, w.z + s * dz * 0.6, ROLE.hider.radius, w.y);
      }
      assert.deepEqual(rooms.sort(), [false, true], `${m}: window at ${w.x},${w.z}`);
      assert.ok(w.w >= 1, m);
    }
  });
  assert.ok(blocked <= 0.01 * all, `${blocked} windows with a rail, a plant or a lamp post right behind them`);
});

test('hiding spots: inside and outside, each with a reachable exit within arm\'s reach', () => each((l, m) => {
  const dist = walkDistance(l, [cellAt(l.seekerSpawn.x, l.seekerSpawn.z)]);
  assert.equal(l.spots.length, l.props.filter(p => PROPS[p.type].spot).length, m);
  for (const s of l.spots) {
    const p = l.props[s.prop];
    assert.equal(p.spot, s.id, m);
    assert.equal(p.type, s.type, m);
    assert.ok(dist[cellAt(s.exit.x, s.exit.z, s.storey)] >= 0, `${m}: ${s.type} exit unreachable`);
    assert.ok(free(l, s.exit.x, s.exit.z, ROLE.seeker.radius, s.exit.y), `${m}: ${s.type} exit blocked`);
    assert.ok(Math.hypot(s.exit.x - s.x, s.exit.z - s.z) <= SPOT.reach, `${m}: ${s.type} exit too far`);
    assert.equal(l.roomId[cellAt(s.exit.x, s.exit.z, s.storey)], l.roomId[cellAt(s.x, s.z, s.storey)], `${m}: ${s.type} exits into another room`);
  }
  const inside = l.spots.filter(s => l.roomId[cellAt(s.x, s.z, s.storey)] >= 0).length;
  assert.ok(inside >= TARGETS.spotsInside && l.spots.length - inside >= TARGETS.spotsOutside, m);
}));

test('walkable matches the geometry and is one connected area', () => each((l, m) => {
  const dist = walkDistance(l, [cellAt(l.seekerSpawn.x, l.seekerSpawn.z)]);
  let crumbs = 0;
  for (let i = 0; i < l.walkable.length; i++) {
    const [cx, cz] = at(i), x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL;
    if (!l.slab[i] && !l.rise[i]) { assert.equal(l.walkable[i], 0, `${m}: ${at(i)} is in the air`); continue; }
    if (l.walkable[i]) assert.ok(dist[i] >= 0, `${m}: ${at(i)} cut off`);
    if (l.struct[i] === STRUCT.DOOR) { assert.equal(l.walkable[i], 1, m); continue; }
    const fits = l.letters[i] !== '^' && free(l, x, z, ROLE.seeker.radius, floorY(l, i));
    if (l.walkable[i]) assert.ok(fits, `${m}: ${x},${z} is not free`);
    else if (fits) crumbs++;
  }
  assert.ok(crumbs <= 24, `${m}: ${crumbs} cells dropped`);
}));

test('spawns: seeker at the gate, hiders apart from each other and from the seeker', () => each((l, m) => {
  const s = l.seekerSpawn, gate = l.gates.find(g => g.kind === 'gate');
  assert.ok(free(l, s.x, s.z, ROLE.seeker.radius) && l.walkable[cellAt(s.x, s.z)], m);
  assert.ok(Math.abs(s.x - gate.x) < 2.3 && gate.z - s.z > 2.3 && gate.z - s.z < 4.6, `${m}: seeker is not at the gate, with room for a camera behind him`);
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

test('generation is quick, also the first map of a fresh process', () => {
  const cpu = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000; }, t0 = cpu();
  for (let s = 5000; s < 5010; s++) generateLevel(s);
  assert.ok((cpu() - t0) / 10 < 400, `${((cpu() - t0) / 10).toFixed(0)} ms per level`);
  const script = `const t = performance.now(); const { generateLevel } = await import(${JSON.stringify(new URL('../public/js/shared/level.js', import.meta.url).href)}); generateLevel(1); const c = process.cpuUsage();
    console.log(JSON.stringify([performance.now() - t, (c.user + c.system) / 1000, process.memoryUsage().rss / 1e6]))`;
  const runs = [1, 2, 3].map(() => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' })));
  assert.ok(Math.min(...runs.map(r => r[0])) < 1200, `first map after ${runs.map(r => r[0].toFixed(0))} ms`);
  assert.ok(runs[0][2] < 260, `${runs[0][2]} MB`);
});

test('the houses behind the title come ready written, exactly as the model writes them', async () => {
  const { FIRST_HOUSES } = await import('../public/js/first-houses.js');
  const { adoptGrids, packGrid, runModel } = await import('../public/js/shared/level.js');
  const seeds = Object.keys(FIRST_HOUSES).map(Number), main = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  assert.deepEqual(seeds, /TITLE_SEEDS = \[([\d, ]+)\]/.exec(main)[1].split(',').map(Number).sort((a, b) => a - b), 'run tools/first-houses.mjs');
  for (const seed of seeds) assert.ok(packGrid(runModel(seed, FIRST_HOUSES[seed][0])) === FIRST_HOUSES[seed][1], `${seed}: run tools/first-houses.mjs`);
  const some = [39, 57], fresh = some.map(s => generateLevel(s));
  adoptGrids(FIRST_HOUSES);
  assert.deepEqual(some.map(s => generateLevel(s)), fresh);
});

test('the hiders do not start with their nose to a wall', () => {
  let near = 0, all = 0;
  each(l => { const w = makeWorld(l); for (const h of l.hiderSpawns) { const [fx, fz] = fwd(h.yaw); all++; if ((raycast(w, h.x, h.y + 1.1, h.z, fx, 0, fz, 3)?.dist ?? 3) < 1.3) near++; } });
  assert.ok(near < all * 0.08, `${near} of ${all}`);
});
