// What breaks, what it leaves behind, and that everybody gets the same ruin (shared/fracture.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateLevel } from '../public/js/shared/level.js';
import { Ruin, getPieces, hitCode, slamCode, needOf, CODES, MAX_LOG, PLACES, THINGS, BAYS_KEPT, MAX_BOXES, U, V, F } from '../public/js/shared/fracture.js';
import { getOpenings, holdsBoards } from '../public/js/shared/breakables.js';
import { makeWorld, applyChange, setBoxes, overlaps, raycast } from '../public/js/shared/physics.js';
import { rng, STRUCT, GRID as N } from '../public/js/shared/constants.js';
import { testLevel } from './wreck/room.js';

const levels = new Map(), house = seed => { if (!levels.has(seed)) levels.set(seed, generateLevel(seed, () => {})); return levels.get(seed); };
const M = 2 * N, MM = M * M, A = N * N;
const slam = (r, x, z, k, to = 9, step = 0.5) => { let c; for (let d = 0; d <= to; d += step) c = r.slamTo(slamCode(r.pieces, x, z, k), d); return c; };
/** A blow against the point (x, y, z) of a piece from its side s (-1 | 1; slabs: above | below). */
const blow = (r, p, x, y, z, s = 1) => r.hit(hitCode(p, x, y, z, x + (p.axis === 'z' ? s : 0), y + s, z + (p.axis === 'x' ? s : 0)));
/** A random round: n impacts on anything, a slam now and then. */
function wreckIt(r, rnd, n, slams = 1) {
  const { pieces } = r, rooms = r.level.rooms.filter(q => q.kind !== 'shed');
  for (let i = 0; i < n; i++) { const p = pieces[Math.floor(rnd() * pieces.length)]; r.hit(p.code0 + Math.floor(rnd() * p.codes)); }
  for (let i = 0; i < slams; i++) { const o = rooms[Math.floor(rnd() * rooms.length)]; slam(r, o.x ?? 17.6, o.z ?? 20.6, o.storey); }          // the rooms of the test house have no middle
}

test('the order of the impacts never matters and nothing grows back', () => {
  let tried = 0;
  for (const seed of [1, 4, 7, 13]) for (let round = 0; round < 8; round++) {
    const rnd = rng(seed * 100 + round), a = new Ruin(house(seed)), floor = a.floor0.slice(), dead = a.dead.map(d => d?.slice());
    for (let i = 0; i < 4; i++) {
      wreckIt(a, rnd, 12, round > 3 && i === 2 ? 2 : 0);
      a.floor.forEach((v, k) => { assert.ok(!v || floor[k], 'floor grew back'); floor[k] = v; });
      a.dead.forEach((d, k) => d?.forEach((v, c) => { assert.equal(dead[k][c] & ~v, 0, 'wall grew back'); dead[k][c] = v; }));
    }
    for (let w = 0; w < 5; w++) {
      const b = new Ruin(a.level), log = a.log.slice().sort(() => rnd() - 0.5);
      if (w & 1) for (let i = 1; i < log.length; i += 7) b.sync(log.slice(0, i));
      if (w === 2) wreckIt(b, rnd, 9);                                       // knows of things that never happened: starts afresh
      const c = b.sync(log); tried++;
      assert.equal(c.fresh, w === 2);
      assert.equal(b.checksum(), a.checksum());
    }
  }
  assert.equal(tried, 160);
});

test('integers only, and the same ruin as on the machine that wrote this test', () => {
  const code = readFileSync(new URL('../public/js/shared/fracture.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /Math\.(sin|cos|tan|atan2?|hypot|sqrt|pow|exp|log|random)\b/);
  const r = new Ruin(testLevel()); wreckIt(r, rng(5), 90, 2);         // a fixed house: a new model of the generator must not change this number
  assert.equal(r.checksum(), 3464163680);
});

test('untouched floors never fall; with every breakable floor gone each storey still hangs on its stairs', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const level = house(seed), r = new Ruin(level), none = { touched: new Set(), out: [], broken: [] };
    for (let k = 1; k <= level.storeys; k++) r.settleFloor(k, none);
    assert.equal(none.out.length, 0, `seed ${seed}`);
    r.floorE.fill(999); for (let k = 1; k <= level.storeys; k++) r.settleFloor(k, none);
    for (let k = 1; k < level.storeys; k++) {
      const start = level.links.map(l => l[1]).filter(t => Math.floor(t / A) === k).map(t => t % N * 2 + Math.floor(t % A / N) * 2 * M + k * MM), seen = new Set(start);
      for (const i of seen) for (const j of [i - 1, i + 1, i - M, i + M]) if (r.floor[j]) seen.add(j);
      let all = 0, on = 0; for (let i = k * MM; i < (k + 1) * MM; i++) if (r.floor[i] && level.slab[Math.floor(i % M / 2) + Math.floor(i % MM / M / 2) * N + k * A] && level.cover[Math.floor(i % M / 2) + Math.floor(i % MM / M / 2) * N + k * A]) { all++; if (seen.has(i)) on++; }
      assert.ok(on > all * 0.97, `seed ${seed} storey ${k}: ${on} of ${all} beams joined to the stairs`);
    }
  }
});

test('12 blows for an inner wall, 17 for brick, 8 for the shed, 12 for a floor, also with a hand that wanders; the peephole comes two blows earlier; every blow shows', () => {
  /** Does a body get from one side of the wall to the other somewhere? It may step over 0.3 m. */
  const passes = (w, p, radius, height) => {
    const a = p.axis === 'x', t = p.t / 2 + radius + 0.02;
    for (let u = 0.05; u < p.cols * U; u += 0.07) for (const lift of [0.001, 0.17, 0.3]) {
      let ok = true;
      for (let d = -t; d <= t && ok; d += 0.1) if (overlaps(w, a ? p.box.x0 + u : p.x + d, p.box.y0 + lift, a ? p.z + d : p.box.z0 + u, radius, height, { doors: false })) ok = false;
      if (ok) return true;
    }
    return false;
  };
  const roomy = (w, p, u) => { for (let d = -0.6; d <= 0.6; d += 0.1) for (const e of [-0.4, 0, 0.4]) { const v = Math.max(0.33, Math.min(p.cols * U - 0.33, u + e)); if (overlaps(w, p.axis === 'x' ? p.box.x0 + v : p.x + d, p.box.y0 + 0.001, p.axis === 'x' ? p.z + d : p.box.z0 + v, 0.33, 2.02, { doors: false })) return false; } return true; };
  const rnd = rng(11), blows = {}, need = { stud: 12, brick: 17, plank: 8 }; let n = 0, light = 0;
  for (const seed of [1, 4, 7, 9, 13]) {
    const level = { ...house(seed) }; level.solids = level.solids.filter(s => s.kind !== 'prop'); level.props = [];
    const walls = getPieces(level).filter(p => p.kind === 'wall' && p.cols >= 6 && !p.holes.length);
    for (const like of walls.filter((p, i) => p.core === 'plank' || i % Math.ceil(walls.length / 70) === 0)) {
      const w = makeWorld(level), { ruin } = w, p = ruin.pieces[like.id], a = p.axis === 'x', b = p.box, u0 = 0.05 + rnd() * (p.cols * U - 0.1);
      const bare = makeWorld(level); setBoxes(bare, p.id, []); if (!roomy(bare, p, u0)) continue;           // stairs or another wall right behind it
      let k = 0, seen = 0, last = -1;
      while (k < 20 && !passes(w, p, 0.33, 2.02)) {
        const u = Math.max(0.05, Math.min(p.cols * U - 0.05, u0 + (rnd() - 0.5) * 0.6)), v = 1.25 + (rnd() - 0.5) * 0.4;
        applyChange(w, blow(ruin, p, a ? b.x0 + u : p.x, b.y0 + v, a ? p.z : b.z0 + u, rnd() < 0.5 ? 1 : -1)); k++;
        const [q] = ruin.progress(p.id); assert.ok(q.blows > last && q.need === need[p.core], `a blow without progress: map ${seed} wall ${p.id} ${p.core} ${p.cols} at ${u0.toFixed(2)}: ${JSON.stringify(ruin.progress(p.id))} ${[...ruin.dead[p.id]].map(d => d.toString(16)).join(' ')}`); last = q.blows;
        if (!seen && ruin.dead[p.id].some(Boolean)) seen = k;
      }
      n++; light += seen === need[p.core] - 2; assert.equal(ruin.log.length, 1, 'one place, one entry');
      (blows[p.core] ??= {})[k] = (blows[p.core]?.[k] ?? 0) + 1;
    }
  }
  console.log(`# blows ${JSON.stringify(blows)}, peephole two before: ${light} of ${n}`);
  for (const [core, list] of Object.entries(blows)) assert.deepEqual(Object.keys(list), [`${need[core]}`], core);
  assert.equal(light, n); assert.ok(n >= 100);
  for (const seed of [1, 4]) {
    const level = house(seed);
    for (const like of getPieces(level).filter(p => p.kind === 'slab' && p.storey < level.storeys && p.cells.length === 16).slice(0, 12)) {
      const r = new Ruin(level), p = r.pieces[like.id]; let k = 0;
      while (k < 20 && !r.isSpent(hitCode(p, p.x, p.y, p.z, p.x, p.y - 2, p.z))) { blow(r, p, p.x + (rnd() - 0.5) * 0.4, p.y, p.z + (rnd() - 0.5) * 0.4, -1); k++; }       // up to 20 cm off; from one corner of half a metre to the other, one in a hundred floors counts two places
      assert.equal(k, needOf(p)); assert.ok(r.log.length <= 2);                  // the peephole may be open two blows early: what follows beside it is a second place
    }
  }
});

test('boxes, holdsAt, holes, cellOpen and slabOpen tell the same story', () => {
  for (const seed of [4, 7]) {
    const r = new Ruin(house(seed)), { pieces } = r;
    for (let i = 0; i < A * r.level.storeys; i += 7) { assert.equal(r.cellOpen(0, i), 0); assert.equal(r.slabOpen(0, i), 0); }
    for (const p of pieces) { assert.equal(r.boxes(p.id), null); assert.equal(r.holes(p).length, 0); }
    wreckIt(r, rng(seed), 110, 2);
    let standing = 0, bare = 0;
    for (const p of pieces) {
      const boxes = r.boxes(p.id), holes = r.holes(p); if (!boxes) { if (!r.isGone(p.id)) assert.equal(holes.length, 0); continue; }
      assert.ok(boxes.length <= MAX_BOXES && holes.length <= 4);
      if (p.kind !== 'wall') continue;
      const a = p.axis === 'x';
      for (let c = 0; c < p.cols; c++) for (let q = 0; q < 16; q++) {
        const u = (a ? p.box.x0 : p.box.z0) + (c + 0.5) * U, y = p.box.y0 + (q + 0.5) * V, there = r.holdsAt(p, a ? u : p.x, y, a ? p.z : u), boxed = boxes.some(b => y > b.y0 && y < b.y1 && u > (a ? b.x0 : b.z0) && u < (a ? b.x1 : b.z1));
        assert.equal(there, !(r.dead[p.id][c] >> q & 1)); assert.ok(there || !boxed, 'no box over a hole');
        if (there) { standing++; if (!boxed) bare++; continue; }
        if (p.open[c] >> q & 1) continue;
        assert.ok(holes.some(({ corners: k }) => { const us = k.map(o => o[a ? 0 : 2]), ys = k.map(o => o[1]); return u - U / 2 >= Math.min(...us) && u + U / 2 <= Math.max(...us) && y - V / 2 >= Math.min(...ys) - 1e-6 && y + V / 2 <= Math.max(...ys) + 1e-6; }), 'the portal covers the hole');
      }
    }
    assert.ok(bare < standing * 0.06, `${bare} of ${standing} standing units without a box`);
    const cells = Array.from({ length: A * r.level.storeys }, (_, i) => i);
    assert.ok(cells.some(i => r.cellOpen(Math.floor(i / A), i % A) === 1) && cells.some(i => { const s = r.cellOpen(Math.floor(i / A), i % A); return s > 0 && s < 1; }));
    for (const i of cells) { const s = r.slabOpen(Math.floor(i / A), i % A); assert.ok(s >= 0 && s <= 1); }
  }
});

test('hedges and rails: every cell once, one blow or one wave, and no rail over nothing', () => {
  for (const seed of [1, 4, 5, 7, 9, 13]) {
    const level = house(seed), pieces = getPieces(level), hedges = pieces.filter(p => p.kind === 'hedge'), rails = pieces.filter(p => p.kind === 'rail'), cells = hedges.flatMap(p => p.cells.map(c => c + p.storey * A));
    assert.ok(pieces.slamBase < CODES / 1.5, `${pieces.slamBase} codes`);
    assert.deepEqual(cells.slice().sort((a, b) => a - b), [...level.struct.keys()].filter(i => level.struct[i] === STRUCT.HEDGE));
    assert.ok(hedges.every(p => p.cells.length <= 4 && Math.abs((p.box.x1 - p.box.x0) * (p.box.z1 - p.box.z0) * 4 - p.cells.length) < 1e-9));
    assert.equal(rails.length, level.rails.length);
    for (const p of rails) {
      const s = level.solids.find(q => q.kind === 'rail' && q.rail === p.rail);
      for (const k of ['x0', 'x1', 'y0', 'y1', 'z0', 'z1']) assert.ok(Math.abs(s[k] - p.box[k]) < 1e-6, 'the box of the level');
      const r = new Ruin(level), c = r.hit(p.code0 + 3); assert.deepEqual(c.broken, [p.id]); assert.deepEqual(r.boxes(p.id), []);
      const f = new Ruin(level), k = p.storey, end = { touched: new Set(), out: [], broken: [] };
      for (let z = Math.floor(p.box.z0 / F + 1e-6); z < p.box.z1 / F - 1e-6; z++) for (let x = Math.floor(p.box.x0 / F + 1e-6); x < p.box.x1 / F - 1e-6; x++) { assert.ok(f.floor[x + z * M + k * MM], `seed ${seed}: rail ${p.rail} stands on a floor`); f.floorE[x + z * M + k * MM] = 999; f.floor[x + z * M + k * MM] = Math.min(1, f.floor[x + z * M + k * MM]); }
      f.settleFloor(k, end); f.dropThings(k, end); assert.ok(end.broken.includes(p.id), 'falls with the floor');
    }
    const r = new Ruin(level), h = hedges[0]; blow(r, h, h.x, 1, h.z); assert.ok(r.isGone(h.id));
    const w = new Ruin(level); slam(w, h.x, h.z, 0, 3); assert.ok(w.isGone(h.id) && !w.isGone(rails[0].id));
  }
});

test('when the log is full hiding places still break, and doors keep their boards only as long as there is a frame', () => {
  const r = new Ruin(house(1)), walls = r.pieces.filter(p => p.kind === 'wall'), slabs = r.pieces.filter(p => p.kind === 'slab'), rnd = rng(2);
  while (r.entries < PLACES) { const p = slabs[Math.floor(rnd() * slabs.length)]; r.hit(p.code0 + Math.floor(rnd() * p.codes)); }
  const full = r.log.join(); assert.equal(r.hit(walls[0].code0).touched.size, 0); assert.equal(r.log.join(), full);
  slam(r, r.level.rooms[0].x, r.level.rooms[0].z, 0); assert.equal(r.entries, PLACES + 1, 'there is always room for a slam');
  const spots = r.pieces.filter(p => p.spot >= 0 && !r.isGone(p.id)); for (const p of spots) { r.hit(p.code0); assert.ok(r.isGone(p.id)); }
  assert.ok(r.entries <= THINGS && r.frame.bays.length <= BAYS_KEPT);
  for (const b of r.frame.bays) { r.snap(b.id); assert.equal(r.phase(b.id), 4); } assert.ok(r.log.length <= MAX_LOG);
  const q = new Ruin(house(1)), o = getOpenings(q.level).find(e => e.kind === 'door' && !e.storey), p = q.pieces[o.piece], host = q.pieces[p.host], side = p.c0 > 2 ? p.c0 - 1 : p.c1 + 1;
  assert.ok(holdsBoards(o, q));
  q.dead[host.id][p.c0 - 1] = q.dead[host.id][p.c1] = 0xffff; assert.ok(!holdsBoards(o, q)); assert.ok(side >= 0);
});

test('no lump of wall hangs in the air: every one reaches the floor, the beam above or a post', () => {
  for (const seed of [1, 4, 9]) {
    const r = new Ruin(house(seed)); wreckIt(r, rng(seed), 40, 2);
    for (const p of r.pieces) {
      if (p.kind !== 'wall') continue;
      const C = p.cols, on = i => !(r.dead[p.id][i >> 4] >> (i & 15) & 1), seen = new Set();
      for (let s = 0; s < C * 16; s++) {
        if (seen.has(s) || !on(s)) continue;
        const q = [s]; let held = false; seen.add(s);
        for (const i of q) { const c = i >> 4, w = i & 15; held ||= w === 0 || w === 15 || (c === 0 && p.firm[0]) || (c === C - 1 && p.firm[1]); for (const j of [i - 16, i + 16, w ? i - 1 : -1, w < 15 ? i + 1 : -1]) if (j >= 0 && j < C * 16 && on(j) && !seen.has(j)) { seen.add(j); q.push(j); } }
        assert.ok(held, `seed ${seed}, wall ${p.id}: ${q.length} units in the air`);
      }
    }
  }
});

test('what still stands of a wall can be bumped into: no gap a camera could get into, also after two slams', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const r = new Ruin(house(seed)), rooms = r.level.rooms.filter(q => q.kind !== 'shed' && !q.storey); let bare = 0;
    for (const o of [rooms[0], rooms[3 % rooms.length]]) slam(r, o.x, o.z, 0);
    for (const p of r.pieces) {
      if (p.kind !== 'wall' || !r.ver[p.id] || r.gone[p.id]) continue;
      const boxes = r.boxes(p.id), x = p.axis === 'x', at = x ? p.box.x0 : p.box.z0, [a, b] = x ? ['x0', 'x1'] : ['z0', 'z1']; let n = 0;
      for (let c = 0; c < p.cols; c++) for (let q = 0; q < 16; q++) if (!(r.dead[p.id][c] >> q & 1)) { const u = at + (c + 0.5) * U, y = p.box.y0 + (q + 0.5) * V; if (!boxes.some(o => y > o.y0 && y < o.y1 && u > o[a] && u < o[b])) n++; }
      bare = Math.max(bare, n);
    }
    assert.ok(bare < 9, `seed ${seed}: ${bare} units of one wall without a body`);
  }
});

test('how many blows are left: never more than it says, also on a wall that a wave has torn already', () => {
  let torn = 0, all = 0;
  for (const seed of [2, 5, 8, 11]) for (const reach of [0, 9]) {
    const r = new Ruin(house(seed)), o = r.level.rooms.find(q => q.kind !== 'shed' && !q.storey); if (reach) slam(r, o.x, o.z, 0, reach);
    for (const p of r.pieces.filter(q => q.kind === 'wall' && !q.storey && !r.gone[q.id]).sort((a, b) => Math.hypot(a.x - o.x, a.z - o.z) - Math.hypot(b.x - o.x, b.z - o.z)).slice(0, 12)) {
      const code = hitCode(p, p.x, 1.35, p.z, p.x + 1, 1.35, p.z + 1); if (r.isSpent(code)) continue;
      r.hit(code); const m = r.marks[p.id].find(q => !q.slam && r.places.get(r.aim(code)) === q); if (!m) continue;
      const said = r.left(m); let n = 0; while (!r.isSpent(code) && n < 20) { r.hit(code); n++; if (!r.isSpent(code)) assert.ok(r.left(m) <= said, 'it never goes up'); }
      all++; if (reach && said < needOf(p) - 1) torn++; assert.ok(n <= said, `seed ${seed} wall ${p.id}: said ${said}, took ${n}`); if (!reach) assert.equal(n, said);
    }
  }
  assert.ok(all > 40 && torn > 2, `${all} walls, ${torn} torn`);
});
