// The arsenal on the screen without a GPU: budgets, forms, hands that really hold it, what happens to Tung Tung, disposal.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { ITEM, ARMS, THING } from '../public/js/shared/arms.js';
import { generateLevel } from '../public/js/shared/level.js';
import { ARM_MODELS, ARM_LIMITS, JUNK_KINDS, MUZZLE, ROCKET, armTriangles, buildArm } from '../public/js/render/arms-models.js';
import { createArms } from '../public/js/render/arms.js';
import { KICK_MS, createHider } from '../public/js/render/kids.js';
import { HOLD, SET_DOWN } from '../public/js/render/kid-poses.js';
import { buildWorld } from '../public/js/render/world.js';
import { Ruin, hitCode } from '../public/js/shared/fracture.js';
import { fakeArms } from './helpers/fake-arms.mjs';

const ITEMS = [1, 2, 3, 4, 5, 6, 7, 8], GUNS = [ITEM.GLOCK, ITEM.SHOTGUN, ITEM.BAZOOKA], camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 200);
const see = (x, y, z, tx, ty, tz) => { camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); camera.updateMatrixWorld(); return camera; };
const kid = (color = 0) => createHider(THREE, { color, name: '', lightGrid: null });
const run = (char, pose, seconds = 0.8, dt = 1 / 40) => { for (let t = 0; t < seconds; t += dt) char.update(dt, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, ...(typeof pose === 'function' ? pose(t) : pose) }); return char; };
const at = char => { const m = new THREE.Matrix4(); assert.ok(char.grip(m)); return m; };
const from = m => new THREE.Vector3().setFromMatrixPosition(m);

test('every thing has a model inside its budget, in both qualities, with sound numbers', () => {
  for (const simple of [false, true]) {
    const n = armTriangles(simple);
    for (const id in ARM_MODELS) {
      assert.ok(n[id] <= ARM_LIMITS[id][+simple], `${id} ${simple ? 'low' : 'high'}: ${n[id]} triangles`);
      const g = buildArm(+id, simple).build(); assert.equal(g.index.count / 3, n[id]);
      for (const name in g.attributes) assert.ok(g.attributes[name].array.every(Number.isFinite), `${id} ${name}`);
      assert.ok(Math.max(...g.index.array) < g.attributes.position.count);
      g.dispose();
    }
  }
  for (const id of ITEMS) assert.ok(ARM_MODELS[id], `item ${id}`);
  assert.ok(ARM_MODELS[ROCKET] && ARM_MODELS[ITEM.JUNK] && JUNK_KINDS.length >= 6);
  for (const id of GUNS) assert.ok(MUZZLE[id][2] < -0.2, 'the barrel points ahead');
});

/** The model as it looks with this form: the arithmetic of FORMS in lean.js. */
function posed(kind, simple, form) {
  const g = buildArm(kind, simple).build(), p = g.attributes.position, f = g.attributes.aMove, at = i => { const [x, y, z, w] = [f.getX(i), f.getY(i), f.getZ(i), f.getW(i)], v = new THREE.Vector3().fromBufferAttribute(p, i); return w > 50 ? (Math.abs(w - 100 - form) < 0.5 ? v : null) : v.applyAxisAngle(new THREE.Vector3(1, 0, 0), w * form).add(new THREE.Vector3(x, y, z).multiplyScalar(form)); };
  const out = []; for (let i = 0; i < g.index.count; i += 3) { const t = [0, 1, 2].map(k => at(g.index.getX(i + k))); if (t.every(Boolean)) out.push(new THREE.Triangle(...t)); } g.dispose(); return out;
}
/** What a look from below meets first: 1 = the outside of something, -1 = the inside of something that has no bottom, 0 = nothing. */
function fromBelow(triangles, x, z) {
  const ray = new THREE.Ray(new THREE.Vector3(x, -2, z), new THREE.Vector3(0, 1, 0)), hit = new THREE.Vector3(), n = new THREE.Vector3(); let best = 99, side = 0;
  for (const t of triangles) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.y < best) { best = hit.y; side = -Math.sign(t.getNormal(n).y); } return side;
}

test('nothing that tumbles or lies on its side is hollow, and the shut trap is empty where his foot is', () => {
  for (const simple of [true, false]) {
    for (const [kind, form] of [[ITEM.FLASH, 0], [ITEM.CLOCK, 0], [ITEM.BRICKS, 0], [ITEM.BRICKS, 1]]) {
      const all = posed(kind, simple, form); let met = 0;
      for (let x = -0.61; x < 0.62; x += 0.0237) for (let z = -0.61; z < 0.62; z += 0.0241) { const s = fromBelow(all, x, z); if (s) met++; assert.ok(s >= 0, `item ${kind} form ${form} simple ${simple}: one looks into it at ${x.toFixed(2)}, ${z.toFixed(2)}`); }
      assert.ok(met > 5, `item ${kind}: ${met}`);
    }
    // scattered: some of them stand on their side, none of them dips into the floor
    const lying = posed(ITEM.BRICKS, simple, 1); assert.ok(Math.min(...lying.flatMap(t => [t.a.y, t.b.y, t.c.y])) > -0.005);
    const shut = posed(ITEM.BEARTRAP, simple, 1), open = posed(ITEM.BEARTRAP, simple, 0); assert.ok(open.length > shut.length + 10);
    assert.ok(shut.every(t => { const c = t.getMidpoint(new THREE.Vector3()); return Math.hypot(c.x, c.z) > 0.1 || c.y > 0.12; }), 'neither plate nor bar between his toes');
  }
});

test('the bricks in somebody\'s arms are a tower, not a heap of bricks in bricks', () => {
  for (const simple of [true, false]) {
    // a line through a layer enters one brick at a time
    const all = posed(ITEM.BRICKS, simple, 0), top = Math.max(...all.flatMap(t => [t.a.y, t.b.y, t.c.y])), dir = new THREE.Vector3(1, 0, 0), hit = new THREE.Vector3(), n = new THREE.Vector3(); assert.ok(top > (simple ? 0.2 : 0.38) && top < 0.46, `${top}`);
    for (let y = 0.035; y < top - 0.03; y += 0.07) for (let z = -0.2; z < 0.2; z += 0.0083) {
      const ray = new THREE.Ray(new THREE.Vector3(-1, y, z), dir), hits = []; for (const t of all) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) hits.push([hit.x, t.getNormal(n).x < 0 ? 1 : -1]);
      let deep = 0; for (const [, d] of hits.sort((a, b) => a[0] - b[0] || a[1] - b[1])) { deep += d; assert.ok(deep < 2, `simple ${simple}: two bricks in one place at height ${y.toFixed(3)}, z ${z.toFixed(3)}`); }
    }
  }
});

test('nine armed kids and 24 things: ten draw calls at most, and one for the marks', () => {
  const level = generateLevel(3), S = fakeArms(level);
  while (S.things.length < 24) S.things.push({ ...S.things[S.things.length % 13], id: S.things.length + 1, x: S.things[0].x + S.things.length * 0.2 });
  for (const simple of [true, false]) {
    const scene = new THREE.Scene(), arms = createArms(THREE, scene, { simple }), m = new THREE.Matrix4(), c = S.things[0];
    for (let i = 0; i < 5; i++) { ITEMS.concat(1).forEach((item, k) => arms.hold(`kid${k}`, item, m.makeTranslation(c.x + k * 0.4, 1, c.z))); arms.things(S.things, S.t); arms.update(1 / 60, S.t, see(c.x + 2, 2, c.z + 9, c.x + 2, 0.5, c.z)); }
    const { calls, triangles } = arms.stats, all = Object.values(ARM_LIMITS);
    assert.ok(calls <= 10, `${calls} calls`); assert.ok(calls >= 8);
    assert.ok(triangles <= (simple ? 5600 : 11500), `${triangles} triangles`); assert.ok(all.length === 10);
    // everything behind the camera costs nothing
    arms.update(1 / 60, S.t, see(c.x, 2, c.z + 9, c.x, 2, c.z + 20)); assert.equal(arms.stats.triangles, 0);
    if (simple) scene.traverse(o => assert.ok(!o.castShadow, 'no shadows from items on phones'));
    arms.dispose();
  }
});

test('somebody else\'s bazooka right at the lens is not drawn, the own one always', () => {
  const scene = new THREE.Scene(), arms = createArms(THREE, scene, { simple: true }), m = new THREE.Matrix4(), drawn = (z, own) => { arms.own = own; arms.hold('a', ITEM.BAZOOKA, m.makeTranslation(0.05, 1.3, z)); arms.update(1 / 60, 0, see(0, 1.4, 0, 0, 1.3, -5)); return arms.stats.calls; };
  for (let i = 0; i < 3; i++) drawn(-3, 'me');
  assert.deepEqual([drawn(-3, 'me'), drawn(-0.8, 'me'), drawn(-0.8, 'a')], [1, 0, 1]); arms.dispose();
});

test('things in every mode show up where the host has them, a rocket flies on between two snapshots', () => {
  const scene = new THREE.Scene(), arms = createArms(THREE, scene, { simple: true }), t = 60000, where = kind => { const mesh = scene.getObjectByName(`arms ${kind}`), m = new THREE.Matrix4(); if (!mesh.count || !mesh.visible) return null; mesh.getMatrixAt(0, m); return from(m); };
  see(0, 3, 9, 0, 0, 0);
  for (let i = 0; i < 4; i++) arms.update(0.05, t, camera);
  for (const item of ITEMS) for (const mode of [THING.LYING, THING.SET]) {
    if (mode === THING.SET && ARMS[item].auto !== undefined) continue;
    arms.things([{ id: 7, item, mode, x: 1, y: 0, z: -1, yaw: 0.4, pitch: 0, by: 'a', n: 1, at: t - 5000 }], t); for (let i = 0; i < 40; i++) arms.update(0.05, t, camera);
    const p = where(item); assert.ok(p && Math.hypot(p.x - 1, p.z + 1) < 0.05 && p.y > -0.05 && p.y < 0.6, `item ${item} mode ${mode}: ${p?.toArray()}`);
  }
  const rocket = { id: 9, item: ITEM.BAZOOKA, mode: THING.FLYING, x: 0, y: 1, z: 0, yaw: 0, pitch: 0, by: 'a', n: 1, at: t };
  arms.things([rocket], t); arms.update(0.001, t, camera); const a = arms.rocketAt(9); arms.update(0.05, t + 50, camera); const b = arms.rocketAt(9);
  assert.ok(b.z < a.z - 0.7 && b.z > a.z - 1.6, `${a.z} -> ${b.z}`); assert.equal(arms.rocketAt(8), null);
  arms.things([], t); arms.update(0.05, t, camera); assert.equal(arms.stats.calls, 0);
  arms.pop({ x: 0, y: 0.5, z: 0 }, ITEM.JUNK, 3); arms.update(0.1, t, camera); assert.equal(arms.stats.calls, 1); for (let i = 0; i < 30; i++) arms.update(0.05, t, camera); assert.equal(arms.stats.calls, 0);
  arms.dispose();
});

test('kids hold everything at arm\'s length in front of them, the gun follows the look', () => {
  for (const item of ITEMS) {
    const char = run(kid(item % 9), { held: item }); assert.equal(char.item, item);
    const p = from(at(char)); assert.ok(p.z < 0.02 && p.y > 0.3 && p.y < 0.95 && Math.hypot(p.x, p.z) < 0.6, `${item}: ${p.toArray().map(v => v.toFixed(2))}`);
    const { right, left } = HOLD[item], shoulders = [1, -1].map(s => new THREE.Vector3(s * 0.136, 0.588, 0));
    [right, left].forEach((g, i) => { if (!i || HOLD[item].ready.free < 0.5) { const hand = new THREE.Vector3(...g).applyMatrix4(at(char)), far = Math.min(...shoulders.map(v => v.distanceTo(hand))); assert.ok(far < 0.47, `${item}: a hand would have to reach ${far.toFixed(2)} m`); } });
    if (GUNS.includes(item)) {
      const dir = m => new THREE.Vector3(0, 0, -1).transformDirection(m); assert.ok(dir(at(char)).z < -0.97, 'it points ahead');
      const up = dir(at(run(char, { held: item, pitch: 0.6 }))); assert.ok(up.y > 0.4, `${item} looks up: ${up.y}`);
      const tip = char.muzzle(new THREE.Vector3()); assert.ok(tip.z < -0.3 && tip.y > 0.5, 'the muzzle is in front');
    }
    run(char, { held: 0 }); assert.equal(char.item, 0); assert.equal(char.grip(new THREE.Matrix4()), false); char.dispose();
  }
});

test('a kid that crouches holds a trap lower, so that no arm lies over the eyes', () => {
  for (const color of [0, 3, 7]) for (const item of [ITEM.CLAYMORE, ITEM.CLOCK]) {
    const char = kid(color), high = from(at(run(char, { held: item }))).y, low = from(at(run(char, { held: item, crouch: true }))).y;
    assert.ok(high - low > 0.25, `kid ${color}, item ${item}: ${(high - low).toFixed(3)} m lower`); char.dispose();
  }
});

test('a use plays to its end: recoil lifts the barrel, a trap leaves the hands, and afterwards all is as before', () => {
  for (const item of ITEMS) {
    const char = run(kid(2), { held: item }), before = at(char).clone(), ms = KICK_MS[item]; assert.ok(ms >= 250 && ms <= 1000);
    let gone = 0, highest = -9;
    run(char, t => { const kick = t * 1000 / ms; return { held: item, shot: item, kick: kick < 1 ? kick : -1 }; }, ms / 1000, 1 / 60);
    for (let k = 0; k < 1; k += 0.05) { char.update(0.01, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, held: item, shot: item, kick: k }); if (!char.item) gone++; else highest = Math.max(highest, new THREE.Vector3(0, 0, -1).transformDirection(at(char)).y); }
    if (SET_DOWN.has(item)) assert.ok(gone > 15, `${item} is on the floor now`); else if (item === ITEM.FLASH) assert.ok(gone > 5); else assert.ok(gone === 0 && highest > 0.12, `${item}: ${highest}`);
    const after = from(at(run(char, { held: item }, 1.5))); assert.ok(after.distanceTo(from(before)) < 0.05, `${item} back in place`); char.dispose();
  }
  const empty = run(kid(3), t => ({ held: 0, shot: ITEM.BAZOOKA, kick: Math.min(0.99, t) }), 0.5); assert.equal(empty.item, ITEM.BAZOOKA, 'the last shot is still seen when the slot is empty'); assert.equal(empty.form, 1); empty.dispose();
});

test('no weapon while he digs, tumbles, boards, taunts, is knocked down or asleep', () => {
  for (const pose of [{ search: 0.5 }, { tumble: 0.4 }, { board: 0.5 }, { stun: true }]) { const char = run(kid(4), { held: 1, ...pose }, 1); assert.equal(char.item, 0, JSON.stringify(pose)); char.dispose(); }
  const calls = [], fx = { rummage: () => calls.push('rummage'), capOff: () => calls.push('cap') }, char = createHider(THREE, { color: 1, name: '', lightGrid: null, fx });
  run(char, t => ({ search: t }), 0.9); run(char, t => ({ tumble: t }), 0.9); assert.ok(calls.filter(c => c === 'rummage').length > 3); assert.equal(calls.filter(c => c === 'cap').length, 1); char.dispose();
});

test('dispose gives everything back', () => {
  const scene = new THREE.Scene(), arms = createArms(THREE, scene, { simple: false }), left = new Set(), fx = {}; let n = 0;
  scene.traverse(o => { for (const x of [o.geometry, o.material, o.customDepthMaterial]) if (x && !left.has(x)) { left.add(x); x.addEventListener('dispose', () => left.delete(x)); n++; } });
  assert.ok(n > 10); arms.dispose(); assert.equal(left.size, 0, `${left.size} of ${n} left`); assert.equal(scene.children.length, 0);
  const other = createArms(THREE, scene, { simple: true, fx }); assert.equal(typeof fx.pop, 'function'); other.dispose(); assert.equal(fx.pop, null);
});

// ---- searched furniture ----
const shown = w => { const out = []; w.group.traverseVisible(o => { if (o.isMesh) out.push(o); }); return out; };
const size = m => Math.min(m.geometry.drawRange.count, m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : Number.isFinite(m.geometry.instanceCount) ? m.geometry.instanceCount : 1);
const beside = (level, b, high = 1.5) => see(b.x - Math.sin(b.yaw) * (b.h > 1.2 || b.type === 'car' ? 1.4 : 0.9) * (b.type === 'car' ? -2 : 1), b.y + high, b.z - Math.cos(b.yaw) * (b.h > 1.2 || b.type === 'car' ? 1.4 : 0.9) * (b.type === 'car' ? -2 : 1), b.x, b.y + 0.4, b.z);
const corners = (w, b) => { const { mesh } = w.boxes, a = mesh.geometry.attributes.position.data.array, out = []; for (let v = b.v0; v < b.v1; v++) out.push([a[v * 14], a[v * 14 + 1], a[v * 14 + 2]]); return out; };

test('every piece of furniture that can be searched opens, stays in its place and closes again without a trace', () => {
  const kinds = new Set();
  for (const [seed, quality] of [[1, 'low'], [5, 'high'], [8, 'low']]) {
    const level = generateLevel(seed), w = buildWorld(THREE, level, quality), all = w.boxes.boxes; w.setRuin(new Ruin(level), new Ruin(level).sync([]));
    for (const b of all) {
      kinds.add(b.type); assert.ok(b.parts.length >= 2 && w.boxes.triangles(b.index) > 40, `${b.type} ${b.index} has something to show`); assert.ok(w.boxes.triangles(b.index) < (quality === 'low' ? 1150 : 2100), `${b.type}: ${w.boxes.triangles(b.index)} triangles`);
      const cam = beside(level, b), step = (n, more) => { for (let i = 0; i < n; i++) w.update(1 / 30, 0, { camera: cam, focus: { x: cam.position.x, y: b.y, z: cam.position.z }, ...more }); };
      step(1); const before = shown(w).reduce((n, m) => n + size(m), 0), digs = { searching: [[b.index, 0.5]] };
      step(8, digs); assert.ok(b.state && w.boxes.mesh.visible, `${b.type} moves while somebody digs`); assert.equal(b.open, 0);
      step(12); assert.equal(b.state, 0, 'given up: shut'); assert.equal(shown(w).reduce((n, m) => n + size(m), 0), before, `${b.type}: the same triangles as before`);
      const list = all.map(o => o === b); w.setOpened(list); step(4); assert.ok(b.open > 0 && b.open < 1, 'one sees it open'); step(20); assert.equal(b.open, 1);
      for (const [x, y, z] of corners(w, b)) { assert.ok(y > b.y - 0.03 && y < b.y + 2.75 && Math.hypot(x - b.x, z - b.z) < (b.type === 'car' ? 3.4 : 2.2), `${b.type} ${b.index}: ${[x - b.x, y - b.y, z - b.z].map(v => v.toFixed(2))}`); }
      const still = corners(w, b); step(5); assert.deepEqual(corners(w, b), still, 'then it rests'); const mouth = w.boxMouth(b.index); assert.ok(Math.hypot(mouth.x - b.x, mouth.z - b.z) < 2.5);
      w.setOpened([]); step(14); assert.equal(b.state, 0); assert.equal(shown(w).reduce((n, m) => n + size(m), 0), before, 'the refill leaves nothing behind');
    }
    w.dispose();
  }
  assert.ok(kinds.size >= 18, [...kinds].join());
});

test('smashed furniture takes what hangs out of it along, and is whole and shut in a new round', () => {
  const level = generateLevel(5), w = buildWorld(THREE, level, 'low'), ruin = new Ruin(level), b = w.boxes.boxes.find(o => o.type === 'counter'), cam = beside(level, b); w.setRuin(ruin, ruin.sync([]));
  const step = n => { for (let i = 0; i < n; i++) w.update(1 / 30, 0, { camera: cam, focus: { x: cam.position.x, y: b.y, z: cam.position.z } }); };
  w.setOpened(w.boxes.boxes.map(o => o === b), false); step(2); assert.equal(w.boxes.triangles(), w.boxes.triangles(b.index));
  const p = ruin.pieces.list?.[b.piece] ?? ruin.pieces[b.piece]; w.setRuin(ruin, ruin.hit(hitCode(p, p.x, p.y, p.z, p.x + 1, p.y, p.z))); assert.ok(ruin.isGone(b.piece)); step(20); assert.equal(w.boxes.triangles(), 0, 'nothing hangs in the air');
  w.setOpened([]); w.setRuin(ruin, ruin.sync([])); step(3); assert.equal(b.state, 0); assert.equal(w.boxes.triangles(), 0); w.setOpened(w.boxes.boxes.map(o => o === b)); step(25); assert.equal(w.boxes.triangles(), w.boxes.triangles(b.index)); w.dispose();
});

test('a hiding place that was searched looks the same with and without a kid in it: nobody tells the world', () => {
  const level = generateLevel(1), looks = [0, 1].map(() => { const w = buildWorld(THREE, level, 'low'), spots = w.boxes.boxes.filter(b => b.spot !== undefined && b.spot !== null && b.spot >= 0); assert.ok(spots.length >= 5); w.setOpened(w.boxes.boxes.map(() => true), false); w.update(0.1, 0, { camera: see(20, 40, 20, 20, 0, 20.1) }); const out = spots.map(b => corners(w, b)); w.dispose(); return out; });
  assert.deepEqual(looks[0], looks[1]);
});

test('with everything open, nine armed kids and 24 things a weak phone still draws less than 130 000 triangles in 90 calls', () => {
  for (const seed of [3, 7]) {
    const level = generateLevel(seed), w = buildWorld(THREE, level, 'low'), ruin = new Ruin(level); w.setRuin(ruin, ruin.sync([])); w.setOpened(w.boxes.boxes.map(() => true), false); let most = 0, calls = 0;
    for (const r of level.rooms) for (let a = 0; a < 6.2; a += 0.785) {
      see(r.x, r.y + 1.5, r.z, r.x + Math.sin(a), r.y + 1.35, r.z + Math.cos(a)); w.update(1 / 60, 0, { camera }); const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const list = shown(w).filter(m => size(m) > 0 && (!m.frustumCulled || f.intersectsObject(m))); most = Math.max(most, list.reduce((n, m) => n + size(m), 0)); calls = Math.max(calls, list.length);
    }
    assert.ok(most <= 108000 && calls <= 63, `seed ${seed}: ${Math.round(most)} triangles, ${calls} calls`); w.dispose();          // measured with everybody in the picture: 12 000 and 17 more
  }
});
