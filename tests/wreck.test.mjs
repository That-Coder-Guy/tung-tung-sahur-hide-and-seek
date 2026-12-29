// The pictures of the destruction without a browser: budgets, the switch from the static copy, cleaning up.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { generateLevel } from '../public/js/shared/level.js';
import { Ruin, hitCode, slamCode, decodeImpact, CODES } from '../public/js/shared/fracture.js';
import { Geo, STRIDE } from '../public/js/render/world-geo.js';
import { buildPiece, buildPost, buildHeap, heapOf, postHurt, tornEnds } from '../public/js/render/wound.js';
import { createWreck, LIMITS } from '../public/js/render/wreck.js';
import { paints } from './wreck/looks.js';
import { testLevel } from './wreck/room.js';
import { createBoards } from '../public/js/render/world-boards.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { createDebris, plankShape } from '../public/js/render/debris.js';

const mat = () => new THREE.MeshBasicMaterial(), mats = () => ({ surface: mat(), glass: mat(), roof: mat() });
const setup = (level, quality = 'low') => { const ruin = new Ruin(level), looks = paints(level), wreck = createWreck(THREE, { level, ruin, mats: mats(), lightGrid: null, quality, ...looks }); return { level, ruin, looks, wreck }; };
const lookOf = (looks, p) => ({ sides: looks.paintOf(p).sides, cell: c => looks.paintOf(p, c) }), geos = low => [0, 1, 2].map(() => new Geo(1024, low)), sum = g => g.reduce((n, q) => n + q.ni / 3, 0);
const middle = (level, k) => { let best = null; for (const r of level.rooms) { let n = 0, x = 0, z = 0; for (let i = 0; i < 6400; i++) if (level.roomId[i + k * 6400] === r.id) { n++; x += i % 80; z += (i / 80) | 0; } if (n && (!best || n > best.n)) best = { n, x: x / n / 2 + 0.25, z: z / n / 2 + 0.25 }; } return best; };
const sound = (g, what) => { for (let i = 0; i < g.n * STRIDE; i++) if (!Number.isFinite(g.v[i])) assert.fail(`${what}: vertex ${(i / STRIDE) | 0} is not a number`); for (let i = 0; i < g.ni; i++) assert.ok(g.idx[i] < g.n, what); };

test('every piece can be drawn whole and wounded at every detail, numbers are sound, budgets per piece hold', () => {
  const worst = [0, 0, 0], all = [[], [], []]; let perMetre = 0;
  for (const seed of [4, 9]) {
    const { ruin, looks, level } = setup(generateLevel(seed)), { pieces } = ruin, m = middle(level, 0);
    for (const p of pieces) if (p.kind === 'wall' || p.kind === 'slab') { const g = geos(true); buildPiece(p, ruin, g, lookOf(looks, p), 1); assert.ok(sum(g) > 1, `${p.kind} ${p.id} whole`); g.forEach(q => sound(q, 'whole')); }
    ruin.slamTo(slamCode(pieces, m.x, m.z, 0), 9); const top = middle(level, level.storeys - 1); ruin.slamTo(slamCode(pieces, top.x, top.z, level.storeys - 1), 9);
    for (const p of pieces) if (p.kind === 'wall' || p.kind === 'slab') for (const d of [0, 1, 2]) {
      if (!ruin.ver[p.id]) continue;
      const g = geos(d < 2); buildPiece(p, ruin, g, lookOf(looks, p), d); g.forEach(q => sound(q, `${p.kind} ${p.id} detail ${d}`)); worst[d] = Math.max(worst[d], sum(g)); all[d].push(sum(g));
      if (p.kind === 'wall' && heapOf(p, ruin) > 0.12) { const h = new Geo(512, true); buildHeap(p, ruin, h, lookOf(looks, p), d); sound(h, 'heap'); if (d < 2 && p.cols > 3) perMetre = Math.max(perMetre, h.ni / 3 / (p.cols / 6)); }
    }
    pieces.posts.forEach(o => { if (postHurt(ruin, o)) for (const d of [0, 1, 2]) { const g = new Geo(512, true); buildPost(o, ruin, g, looks.postPaint, d); sound(g, 'post'); assert.ok(g.ni > 0 || [1, -1, 80, -80].every(d => [1, 2, 3].includes(level.struct[o.cx + o.cz * 80 + o.storey * 6400 + d])), 'only a post with walls on all four sides shows nothing'); } });
  }
  const mean = all.map(a => Math.round(a.reduce((x, y) => x + y, 0) / a.length)); console.log('triangles per wounded piece, mean', mean, 'worst', worst, 'heap per metre, phone', perMetre.toFixed(0));
  const usual = all.map(a => a.sort((x, y) => x - y)[Math.floor(a.length * 0.97)]);      // a long wall with two windows torn right between them may cost more, the caps of the next test hold all the same
  assert.ok(usual[0] <= 200 && worst[0] <= 350, `detail 0: ${usual[0]}, ${worst[0]}`); assert.ok(usual[1] <= 700 && worst[1] <= 900, `detail 1: ${usual[1]}, ${worst[1]}`); assert.ok(perMetre <= 75, `heap ${perMetre}`);
});

test('two slams: the caps of the phone hold in every frame, the queue runs empty, nothing swaps early', () => {
  for (const seed of [4, 9, 13]) {
    const { level, ruin, wreck } = setup(generateLevel(seed)), { pieces } = ruin, first = new Map(); let frame = 0;
    wreck.onSwap = (space, ids) => { for (const id of ids) if (!first.has(id)) first.set(id, frame); };
    for (const k of [0, level.storeys - 1]) {
      const m = middle(level, k), code = slamCode(pieces, m.x, m.z, k), eye = { x: m.x + 1, y: k * 3 + 1.6, z: m.z + 1 };
      for (let i = 0; i < 400; i++) {
        frame++; const before = pieces.map(p => wreck.isDrawn(p.id)); if (i < 46) { const c = ruin.slamTo(code, Math.min(9, (i + 1) * 0.2)); if (c.touched.size || c.broken.length) wreck.change(ruin, c); }
        pieces.forEach((p, n) => { if (wreck.isDrawn(p.id) !== before[n]) assert.fail('a piece was swapped outside update'); });
        wreck.update(1 / 60, { eye }); const s = wreck.stats;
        assert.ok(s.wounds <= LIMITS.low.wounds * 1.01 && s.heaps <= LIMITS.low.heaps && s.debris <= LIMITS.low.debris, `seed ${seed} frame ${frame}: ${JSON.stringify(s)}`);
      }
      const s = wreck.stats; assert.equal(s.queue, 0, 'queue is empty'); assert.ok(s.wounds <= LIMITS.low.wounds, `at rest ${s.wounds}`); assert.ok(s.calls <= 12, `${s.calls} calls`);
    }
    for (const p of pieces) { if (ruin.isGone(p.id)) assert.ok(wreck.isDrawn(p.id), `${p.kind} ${p.id} is gone but its copy still stands`); if ((p.kind === 'wall' && ruin.dead[p.id].some((d, c) => d !== p.open[c]))) assert.ok(wreck.isDrawn(p.id)); if (wreck.isDrawn(p.id)) assert.ok(first.has(p.id), 'onSwap was called'); }
    wreck.dispose();
  }
});

test('a late joiner sees the holes at once and nothing flies; a reset puts the copies back', () => {
  const a = setup(testLevel()), b = setup(testLevel()), wall = a.ruin.pieces.find(p => p.kind === 'wall'), code = hitCode(wall, wall.x, 1.3, wall.z, wall.x + (wall.axis === 'z' ? 2 : 0), 1.3, wall.z + (wall.axis === 'x' ? 2 : 0));
  a.wreck.change(a.ruin, a.ruin.hit(code)); a.wreck.update(0.02); assert.ok(a.wreck.stats.debris > 0, 'pieces fly for the one who is there');
  b.wreck.change(b.ruin, { ...b.ruin.sync([code]), fresh: true }); b.wreck.flush(); assert.equal(b.wreck.stats.debris, 0); assert.ok(b.wreck.isDrawn(wall.id));
  const back = []; b.wreck.onSwap = (s, ids) => back.push(...ids); b.ruin.reset(); b.wreck.change(b.ruin, { fresh: true, touched: new Set(), broken: [], out: [] }); b.wreck.update(0.02);
  assert.ok(back.includes(wall.id) && !b.wreck.isDrawn(wall.id)); assert.equal(b.wreck.stats.triangles, 0);
});

test('one blow on a door, a window, a table, a rail and a hedge: something flies, something stays, the copy goes', () => {
  for (const kind of ['door', 'window', 'prop', 'rail', 'hedge']) for (const quality of ['low', 'high']) {
    const { ruin, wreck } = setup(testLevel(), quality), p = ruin.pieces.find(q => q.kind === kind), eye = { x: p.x + 1.5, y: p.y, z: p.z + 1.5 };
    wreck.update(0.5, { eye }); wreck.change(ruin, ruin.hit(hitCode(p, p.x, p.y, p.z, p.x + 1, p.y, p.z + 1))); assert.ok(ruin.isGone(p.id)); assert.ok(wreck.isDrawn(p.id)); assert.ok(wreck.stats.debris > 20, `${kind}: ${wreck.stats.debris}`);
    for (let i = 0; i < 90; i++) wreck.update(1 / 60, { eye }); assert.ok(wreck.stats.triangles > 5, `${kind} leaves nothing`);
  }
});

test('every new blow on a wall or floor is reported, so that a picture or a lamp falls when its place goes, not only with the first blow', () => {
  for (const quality of ['low', 'high']) for (const kind of ['wall', 'slab']) {
    const { ruin, wreck } = setup(testLevel(), quality), p = ruin.pieces.find(q => q.kind === kind && q.storey === 1 && !q.holes?.length && ruin.isWhole(q.id)), eye = { x: p.x + 1, y: p.y + 1, z: p.z + 1 }; let told = 0; wreck.onSwap = (_, ids) => { if (ids.includes(p.id)) told++; };
    for (const u of [-0.4, 0, 0.4]) { const before = told, a = p.axis === 'z'; wreck.change(ruin, ruin.hit(kind === 'wall' ? hitCode(p, p.x + (a ? 0 : u), p.y, p.z + (a ? u : 0), p.x + (a ? 1 : u), p.y, p.z + (a ? u : 1)) : hitCode(p, p.x + u, p.box.y1, p.z, p.x + u, p.box.y1 + 1, p.z))); for (let i = 0; i < 40; i++) wreck.update(1 / 60, { eye }); assert.ok(told > before, `${quality} ${kind} at ${u}`); }
  }
});

test('where a post has fallen the whole walls beside it are drawn torn, and a broken rail loses its stumps with the floor under them', () => {
  let ends = 0, stumps = 0;
  for (const seed of [3105, 3107, 2201]) {
    const level = generateLevel(seed), { ruin, wreck, looks } = setup(level, 'low'), { pieces } = ruin, eye = { x: 20, y: 1.6, z: 20 }, settle = () => { for (let i = 0; i < 400 && (wreck.busy || i < 5); i++) wreck.update(1 / 30, { eye }); };
    const low = level.rooms.filter(r => r.kind !== 'shed' && !r.storey), mx = low.reduce((a, r) => a + r.x / low.length, 0), mz = low.reduce((a, r) => a + r.z / low.length, 0); low.sort((a, b) => Math.hypot(a.x - mx, a.z - mz) - Math.hypot(b.x - mx, b.z - mz));
    for (const p of pieces) if (p.kind === 'rail' && p.storey) wreck.change(ruin, ruin.hit(p.code0)); settle();
    const rails = pieces.filter(p => p.kind === 'rail' && p.storey), before = rails.map(p => wreck.piece(p.id).tris);
    for (const r of [low[0], low[low.length >> 1], low.at(-1)]) { wreck.change(ruin, ruin.slamTo(slamCode(pieces, r.x, r.z, 0), 9)); for (let due; (due = ruin.overdue()).length;) wreck.change(ruin, ruin.snap(due[0])); settle(); }
    for (const p of pieces) if (p.kind === 'wall' && tornEnds(p, ruin).some(Boolean) && ruin.dead[p.id].every((d, c) => d === p.open[c])) {
      ends++; assert.ok(wreck.isDrawn(p.id), `seed ${seed}: wall ${p.id} beside a fallen post is still the clean copy`);
      const g = geos(false), sound = new Ruin(level), h = geos(false); buildPiece(p, ruin, g, lookOf(looks, p), 1); buildPiece(p, sound, h, lookOf(looks, p), 1); assert.ok(sum(g) > sum(h) + 8, `${sum(g)} against ${sum(h)}`);
    }
    rails.forEach((p, i) => { const M = 160, a = p.axis === 'x', n = Math.round((a ? p.box.x1 - p.box.x0 : p.box.z1 - p.box.z0) * 4), left = Array.from({ length: n }, (_, t) => ruin.floor[Math.floor((a ? p.box.x0 + (t + 0.5) / 4 : p.x) * 4) + Math.floor((a ? p.z : p.box.z0 + (t + 0.5) / 4) * 4) * M + p.storey * M * M]).filter(Boolean).length; if (!left && before[i]) { stumps++; assert.equal(wreck.piece(p.id).tris, 0, `seed ${seed}: stumps of rail ${p.id} in the air`); } });
    wreck.dispose();
  }
  assert.ok(ends > 4 && stumps > 0, `${ends} ends, ${stumps} rails`);
});

test('buffers are used again: a hundred changes do not leak triangles', () => {
  const { ruin, wreck } = setup(testLevel(), 'high'), walls = ruin.pieces.filter(p => p.kind === 'wall' && !p.storey), eye = { x: 18, y: 1.6, z: 20 }; let codes = new Set();
  for (let i = 0; i < 60; i++) { const p = walls[i % walls.length], n = p.code0 + (i * 977) % p.codes; if (codes.has(n)) continue; codes.add(n); assert.equal(decodeImpact(ruin.pieces, n % CODES).piece, p); wreck.change(ruin, ruin.hit(n)); for (let k = 0; k < 6; k++) wreck.update(1 / 60, { eye }); }
  for (let i = 0; i < 300; i++) wreck.update(1 / 60, { eye });
  for (const m of wreck.group.children) if (/^wounds|glass|roofs/.test(m.name) && m.visible) { const { index, attributes } = m.geometry, n = m.geometry.drawRange.count; let used = 0; for (let i = 0; i < n; i += 3) { const a = index.array[i], b = index.array[i + 1], c = index.array[i + 2]; assert.ok(Math.max(a, b, c) < attributes.position.count); if (a !== b && b !== c && a !== c) used++; } assert.ok(used * 3 > n * 0.4, `${m.name}: ${used * 3} of ${n} indices in use`); }
});

test('boards on every storey: they go one after the other, half of them at the first blow, all at the second', () => {
  const level = generateLevel(4), { ruin, wreck } = setup(level, 'high'), ops = getOpenings(level), up = ops.find(o => o.storey === level.storeys - 1), boards = createBoards(level, mat(), { ruin, wreck, high: true }), digits = ops.map(() => 0), eye = { x: up.x + 1.5, y: up.y + 1.6, z: up.z + 1.5 };
  const shown = () => boards.group.children.reduce((n, m) => n + (m.visible ? m.count : 0), 0), tick = () => { wreck.update(1 / 60, { eye }); boards.update(1 / 60); };
  boards.set(digits, null); digits[up.index] = 2; boards.set(digits, null); for (let i = 0; i < 90; i++) tick(); const all = shown(); assert.ok(all >= 8);
  const y = new THREE.Vector3(), at = new THREE.Matrix4(); boards.group.children[0].getMatrixAt(0, at); y.setFromMatrixPosition(at); assert.ok(y.y > up.y + 0.2 && y.y < up.y + 2.5, 'nailed on at the height of its storey');
  digits[up.index] = 1; boards.set(digits, eye); const steps = new Set(); for (let i = 0; i < 60; i++) { tick(); steps.add(wreck.debris.stats().bodies); } assert.ok(steps.size >= 2 && wreck.debris.stats().bodies >= 2); const half = shown(); assert.ok(half >= 8);
  digits[up.index] = 0; boards.set(digits, eye); const count = new Set(); for (let i = 0; i < 60; i++) { tick(); count.add(shown()); } assert.equal(shown(), 0); assert.ok(count.size >= 5, `one by one: ${[...count]}`);
});

test('a storey nobody can see is neither drawn nor counted, and comes back as it was left', () => {
  const level = generateLevel(9), { ruin, wreck } = setup(level), top = level.storeys - 1, m = middle(level, 0), eye = { x: m.x, y: 1.6, z: m.z }, below = (space, k) => k === 0, all = () => true;
  wreck.change(ruin, ruin.slamTo(slamCode(ruin.pieces, m.x, m.z, 0), 9)); const u = middle(level, top); wreck.change(ruin, ruin.slamTo(slamCode(ruin.pieces, u.x, u.z, top), 9));
  for (let i = 0; i < 500; i++) wreck.update(1 / 60, { eye, visible: all }); const both = wreck.stats; assert.ok(both.wounds <= LIMITS.low.wounds);
  for (let i = 0; i < 300; i++) wreck.update(1 / 60, { eye, visible: below }); const one = wreck.stats; assert.ok(one.triangles < both.triangles * 0.95 || one.calls < both.calls, JSON.stringify([both, one])); assert.ok(!wreck.shows(top) && !wreck.group.children.find(o => o.name === `wounds${top}`).visible); if (top === 1) assert.ok(wreck.group.children.find(o => o.name === 'wounds-floor1').visible, 'the ceiling over the player stays');
  let worst = 0; for (let i = 0; i < 300; i++) { wreck.update(1 / 60, { eye, visible: all }); if (i > 30) worst = Math.max(worst, wreck.stats.wounds); } assert.ok(worst <= LIMITS.low.wounds, `${worst}`); assert.ok(wreck.shows(top));
});

test('furniture falls apart into parts one knows: a lost ball rolls, the budget of the phone holds', () => {
  const level = generateLevel(4), { ruin, wreck } = setup(level, 'low'), spots = ruin.pieces.filter(p => p.kind === 'prop' && ['wardrobe', 'bed'].includes(level.props[p.prop].type)).slice(0, 4); assert.ok(spots.length);
  for (const p of spots) { wreck.debris.clear(); const n = p.code0; wreck.change(ruin, ruin.hit(n)); wreck.update(1 / 60, { eye: p }); const s = wreck.debris.stats(); assert.ok(s.bodies >= 8, `${level.props[p.prop].type}: ${s.bodies} parts`); assert.ok(s.triangles <= 1000, `${s.triangles} triangles`); assert.ok(s.round >= 1, 'a ball'); }
});

test('the ceiling side of a wounded floor belongs to the room below, its top to the one above, on every storey', () => {
  const { ruin, looks, level } = setup(generateLevel(4)), m = middle(level, 0); let ceilings = 0, floors = 0; ruin.slamTo(slamCode(ruin.pieces, m.x, m.z, 0), 9);
  for (const p of ruin.pieces) if (p.kind === 'slab' && ruin.ver[p.id]) for (const d of [0, 1, 2]) {
    const g = new Geo(1024, d < 2); buildPiece(p, ruin, [g, g, g], lookOf(looks, p), d);
    for (let i = 0; i < g.n; i++) { const o = i * STRIDE, y = g.v[o + 1], up = g.v[o + 4], storey = Math.floor((g.v[o + 13] + 0.5) / 4096); if (up < -0.9 && y < p.box.y0 + 0.004) { ceilings++; assert.equal(storey, p.storey - 1); } if (up > 0.9 && y > p.box.y1 - 0.004) { floors++; assert.equal(storey, p.storey); } }
  }
  assert.ok(ceilings > 100 && floors > 100, `${ceilings} ${floors}`);
});

test('a floor that falls is drawn as a hole in the very next frame, however much else there is to draw', () => {
  const { ruin, wreck, level } = setup(generateLevel(4)), m = middle(level, 0), eye = { x: m.x, y: 1.6, z: m.z };
  wreck.change(ruin, ruin.slamTo(slamCode(ruin.pieces, m.x, m.z, 0), 9)); wreck.update(0.016, { eye });
  const bay = ruin.frame.bays.filter(b => !b.hall && !ruin.snapped[b.id])[0], change = ruin.snap(bay.id), ids = [...change.touched].filter(id => ruin.pieces[id].kind === 'slab' && ruin.pieces[id].storey === bay.storey);
  assert.ok(ids.length); wreck.hurry(ids); wreck.change(ruin, change);                       // the order in which render/collapse.js and game.js say it
  for (let i = 0; i < 4 && ids.some(id => wreck.waits(id)); i++) wreck.update(0.016, { eye });
  assert.deepEqual(ids.filter(id => wreck.waits(id)), [], 'after four frames'); assert.ok(wreck.busy, 'the rest still waits');
});

test('a board that flies past right in front of the lens is left out for that moment, and is there again at rest', () => {
  const debris = createDebris(new THREE.MeshBasicMaterial(), { capacity: 400, maxLive: 9, floorAt: () => 0, blocked: () => false, storeyTag: () => 0 }), lens = { x: 0, y: 1.5, z: 0 };
  debris.add(plankShape(() => 0.5, 1.2, 0.3, 0.03, '#c89a60'), [0, 1.6, -0.4], null, [0, 0, 0], [0, 0, 0]);
  const wide = () => { const P = debris.mesh.geometry.attributes.position; let lo = 9, hi = -9; for (let i = 0; i < debris.mesh.geometry.drawRange.count; i++) { lo = Math.min(lo, P.getX(i)); hi = Math.max(hi, P.getX(i)); } return hi - lo; };
  debris.update(0.02, lens); assert.ok(wide() < 0.01, `${wide()}`);
  for (let i = 0; i < 400; i++) debris.update(0.02, lens); assert.equal(debris.stats().live, 0); assert.ok(wide() > 1, `${wide()}`); debris.dispose();
});
