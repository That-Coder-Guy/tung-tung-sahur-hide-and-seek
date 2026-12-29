// Structure checks of the rendered world without a GPU: budgets, damage tags, light grid, disposal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeLightGrid } from '../public/js/render/lighting.js';
import * as THREE from '../public/vendor/three.module.min.js';
import { buildWorld, buildWorldAsync } from '../public/js/render/world.js';
import { PROP_MODELS, buildProps } from '../public/js/render/props.js';
import { Geo, STRIDE } from '../public/js/render/world-geo.js';
import { createSky } from '../public/js/render/world-sky.js';
import { applyLightGrid } from '../public/js/render/lighting.js';
import { generateLevel } from '../public/js/shared/level.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { Ruin, slamCode } from '../public/js/shared/fracture.js';
import { sliceStorey } from '../public/js/render/storeys.js';
import { surveyLevel, buildWalls, isWallish } from '../public/js/render/world-house.js';
import { planLamps } from '../public/js/render/world-lamps.js';
import { createTags } from '../public/js/render/world-tags.js';
import { PROPS, BOARD, WORLD, STOREY_H, WALL_H } from '../public/js/shared/constants.js';
import { createHider, KIDS, TAUNT_MS } from '../public/js/render/kids.js';
import { kit } from '../public/js/render/clay.js';
import { miniLevel } from './fixtures/mini-level.mjs';

const meshes = w => { const out = []; w.group.traverseVisible(o => { if (o.isMesh) out.push(o); }); return out; };
const triangles = m => Math.min(m.geometry.drawRange.count, m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : m.geometry.instanceCount !== undefined && Number.isFinite(m.geometry.instanceCount) ? m.geometry.instanceCount : 1);
const total = w => meshes(w).reduce((s, m) => s + triangles(m), 0);
const finite = m => { const a = m.geometry.attributes.position, v = a.isInterleavedBufferAttribute ? a.data.array : a.array; return v.every(Number.isFinite); };

test('every prop in the catalogue has a model that fits its footprint', () => {
  assert.deepEqual([...PROP_MODELS].sort(), Object.keys(PROPS).sort());
  const tags = { use() {}, tag: () => 0, prop: [] };
  for (const type of Object.keys(PROPS)) for (const rot of [0, 1]) {
    const g = new Geo(), p = { id: 0, type, storey: 0, x: 10, y: 0, z: 12, rot, spot: PROPS[type].spot ? 0 : -1 };
    buildProps({ seed: 1, size: 80, props: [p], roomId: new Int16Array(6400).fill(-1), rooms: [] }, { g, glow: new Geo(), halo() {}, tags, material: null });
    if (type === 'tree') continue;                 // crowns may spread
    const w = (rot ? PROPS[type].d : PROPS[type].w) / 2 + 0.08, d = (rot ? PROPS[type].w : PROPS[type].d) / 2 + 0.08;
    for (let i = 0; i < g.n; i++) {
      const x = g.v[i * STRIDE] - 10, z = g.v[i * STRIDE + 2] - 12;
      assert.ok(Math.abs(x) <= w && Math.abs(z) <= d, `${type} rot ${rot} sticks out: ${x.toFixed(2)}, ${z.toFixed(2)}`);
    }
  }
});

test('furniture dressed for its room stays inside its footprint and off the ground below, in both qualities', () => {
  const tags = { use() {}, tag: () => 0, prop: [] }, seen = new Set();
  for (const kind of ['kitchen', 'dining', 'living', 'study', 'bedroom', 'bathroom', 'laundry', 'hall']) for (const type of ['table', 'chair', 'coffeetable', 'dresser', 'nightstand', 'washer', 'closet', 'wardrobe', 'bench', 'bookshelf', 'sink', 'counter']) for (const simple of [false, true]) {
    const g = new Geo(4096, simple), level = { seed: 5, size: 80, storeys: 1, props: [{ id: 3, type, storey: 0, x: 10.25, y: 0, z: 12.25, rot: 0, spot: PROPS[type].spot ? 0 : -1 }], roomId: new Int16Array(6400).fill(0), struct: new Uint8Array(6400).fill(1), rooms: [{ id: 0, kind, storey: 0 }] };
    buildProps(level, { g, glow: new Geo(), halo() {}, tags, material: null }); let top = 0;
    for (let i = 0; i < g.n; i++) {
      const x = g.v[i * STRIDE] - 10.25, y = g.v[i * STRIDE + 1], z = g.v[i * STRIDE + 2] - 12.25; top = Math.max(top, y);
      assert.ok(Math.abs(x) <= PROPS[type].w / 2 + 0.08 && Math.abs(z) <= PROPS[type].d / 2 + 0.08 && y > -0.01, `${type} in ${kind}: ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}`);
    }
    assert.ok(top > PROPS[type].h * 0.75 && top < WALL_H + 0.01, `${type} in ${kind} is ${top.toFixed(2)} m high`); assert.ok(g.ni / 3 < (simple ? 1200 : 2500), `${type} in ${kind}: ${g.ni / 3} triangles`); seen.add(type);
  }
  assert.equal(seen.size, 12);
});

test('a lamp hangs over every table one eats at in a dining room, and one stands on every nightstand', () => {
  let dining = 0, beds = 0;
  for (const seed of [4, 6, 8, 11]) {
    const level = generateLevel(seed), slices = Array.from({ length: level.storeys }, (_, k) => sliceStorey(level, k)), lamps = planLamps(slices, surveyLevel(level).storeys, createTags(level));
    const near = (p, kind, r) => lamps.some(l => l.kind === kind && l.storey === p.storey && Math.hypot(l.x - p.x, l.z - p.z) < r);
    for (const p of level.props) {
      if (p.type === 'nightstand') { beds++; assert.ok(near(p, 'bedside', 0.1), `seed ${seed}: nightstand ${p.id} is dark`); }
      const kind = level.rooms[level.roomId[Math.floor(p.x * 2) + Math.floor(p.z * 2) * 80 + p.storey * 6400]]?.kind;
      if (p.type === 'table' && kind === 'dining') { dining++; assert.ok(near(p, 'pendant', 0.05), `seed ${seed}: no lamp over table ${p.id}`); }
    }
    for (const r of level.rooms) assert.ok(r.kind === 'shed' || lamps.some(l => l.space === r.id && l.storey === r.storey), `seed ${seed}: no lamp in ${r.kind} ${r.id}`);
  }
  assert.ok(dining > 2 && beds > 8);
});

const look = (x, y, z, tx, ty, tz, fov = 70, aspect = 16 / 9) => { const c = new THREE.PerspectiveCamera(fov, aspect, 0.06, 260); c.position.set(x, y, z); c.lookAt(tx, ty, tz); c.updateMatrixWorld(); return c; };
const drawn = (w, cam) => { const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); return meshes(w).filter(m => !m.frustumCulled || f.intersectsObject(m)); };

test('every side of a wall that faces a room or the open has a face there', () => {
  for (const seed of [1, 7, 13]) {
    const level = generateLevel(seed), survey = surveyLevel(level), tags = createTags(level);
    for (let k = 0; k < level.storeys; k++) {
      const g = new Geo(65536, true), a = sliceStorey(level, k), have = []; tags.track(g); g.storey = k; buildWalls(g, a, survey.storeys[k], tags.slice(k));
      for (let t = 0; t < g.ni; t += 3) { const o = [0, 1, 2].map(q => g.idx[t + q] * STRIDE), of = c => o.map(i => g.v[i + c]), lo = c => Math.min(...of(c)), hi = c => Math.max(...of(c)); have.push({ x0: lo(0), x1: hi(0), y0: lo(1), y1: hi(1), z0: lo(2), z1: hi(2), nx: g.v[o[0] + 3], nz: g.v[o[0] + 5], spaces: [].concat(g.spaces[t / 3]) }); }
      const missing = [];
      for (let i = 81; i < 6400 - 81; i++) if (a.struct[i] === 1) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = i + dx + dz * 80; if (isWallish(a.struct[j])) continue; const x = (i % 80 + 0.5 + dx / 2) / 2, z = (Math.floor(i / 80) + 0.5 + dz / 2) / 2;
        if (!have.some(f => f.nx * dx + f.nz * dz > 0.9 && f.x0 - 0.06 <= x && f.x1 + 0.06 >= x && f.z0 - 0.06 <= z && f.z1 + 0.06 >= z && f.y0 <= 1.6 && f.y1 >= 1.6 && f.spaces.includes(a.roomId[j]))) missing.push([k, x, z]);
      }
      assert.deepEqual(missing.slice(0, 5), [], `seed ${seed}`);
    }
  }
});

test('every pane sits in its window', () => {
  for (const seed of [1, 4]) {
    const level = generateLevel(seed), w = buildWorld(THREE, level, 'low'), P = w.group.getObjectByName('glass').geometry.attributes.position; let far = 0; assert.ok(P.count >= level.windows.length * 4);
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); if (!level.windows.some(o => Math.abs((o.axis === 'x' ? x - o.x : z - o.z)) < o.w / 2 + 0.01 && Math.abs((o.axis === 'x' ? z - o.z : x - o.x)) < 0.3 && y > o.y && y < o.y + 2.7)) far++; }
    assert.equal(far, 0, `seed ${seed}`); w.dispose();
  }
});

test('generated houses stay inside the render budget from everywhere, also after two slams', () => {
  for (const seed of [1, 9, 13]) for (const quality of ['high', 'low']) {
    const level = generateLevel(seed), w = buildWorld(THREE, level, quality), ruin = new Ruin(level), high = quality === 'high'; w.setRuin(ruin, ruin.sync([]));
    const views = []; for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283, r = k % 2 ? 17 : 13; views.push(look(20 + Math.cos(a) * r, 1.8 + k % 3, 20 + Math.sin(a) * r, 20, 2.5, 20)); }
    for (const r of level.rooms) views.push(look(r.x, r.y + 1.6, r.z, r.x + Math.cos(r.id), r.y + 1.5, r.z + Math.sin(r.id)));
    const check = (when, most, calls) => {
      for (const cam of views) {
        w.update(1 / 60, 0, { camera: cam }); const list = drawn(w, cam).filter(m => triangles(m) > 0), t = list.reduce((n, m) => n + triangles(m), 0);
        assert.ok(t <= most && list.length <= calls, `seed ${seed} ${quality} ${when}: ${Math.round(t)} triangles, ${list.length} calls from ${cam.position.toArray().map(v => v.toFixed(1))}`);
      }
      for (const m of meshes(w)) assert.ok(finite(m), 'finite positions');
      const casts = meshes(w).filter(m => m.castShadow); assert.equal(casts.length > 0, high); for (const m of casts) { const n = triangles(m); m.onBeforeShadow(); m.onAfterShadow(); assert.equal(triangles(m), n, 'the shadow pass leaves the draw ranges as they were'); }
    };
    check('whole', high ? 265000 : 95000, high ? 72 : 62);
    const before = total(w);
    for (const storey of [0, 1]) { const at = level.rooms.filter(r => r.storey === storey && r.kind !== 'shed').sort((a, b) => b.cells - a.cells)[0], code = slamCode(ruin.pieces, at.x, at.z, storey); for (let n = 3; n <= 9; n += 3) { w.setRuin(ruin, ruin.slamTo(code, n)); for (let i = 0; i < 6; i++) w.update(1 / 30, 0, { camera: views[0] }); } }
    for (let i = 0; i < 150; i++) w.update(1 / 30, 0, { camera: views[0] });
    check('smashed', high ? 330000 : 112000, high ? 84 : 74);
    const grass = () => meshes(w).filter(m => m.geometry.attributes.aFar).reduce((n, m) => n + m.count, 0), full = grass(); w.detail = 0.3; w.update(1 / 60, 0, { camera: views.at(0) }); assert.ok(grass() < full || !full, 'detail thins it out');
    w.detail = 1; w.setRuin(ruin, ruin.sync([])); w.update(1 / 60, 0, { camera: views.at(-1) }); w.update(1 / 60, 0, { camera: views.at(-1) });
    assert.ok(total(w) <= before * 1.001, 'nothing is left of it in a new round'); w.dispose();
  }
});

test('destruction: the static copy goes in the frame in which its remains are there, light follows, a new round heals', () => {
  for (const quality of ['high', 'low']) {
    const level = generateLevel(4), w = buildWorld(THREE, level, quality), ruin = new Ruin(level), room = level.rooms.find(r => r.storey === 1 && r.kind !== 'hall'), cam = look(room.x, room.y + 1.6, room.z, room.x + 1, room.y + 1.4, room.z); w.setRuin(ruin, ruin.sync([]));
    const lum = (x, y, z) => { const s = w.lightGrid.sample(x, z, y); return s.r + s.g + s.b; }, before = w.lightGrid.data.slice(), code = slamCode(ruin.pieces, room.x, room.z, 1); w.update(1 / 60, 0, { camera: cam });
    for (let n = 1; n <= 9; n++) { w.setRuin(ruin, ruin.slamTo(code, n)); w.slam({ x: room.x, y: room.y, z: room.z, storey: 1, age: n * 0.05 }); for (let i = 0; i < 4; i++) w.update(1 / 60, 0, { camera: cam }); }
    assert.ok(w.lightGrid.uniforms.uLgPower.value < 1, 'the lamps flicker'); for (let i = 0; i < 260; i++) w.update(1 / 60, 0, { camera: cam }); assert.ok(w.lightGrid.uniforms.uLgPower.value > 0.99);
    assert.ok(!w.lightGrid.busy && w.lightGrid.data.some((v, i) => Math.abs(v - before[i]) > 0.1), 'light went through the holes'); assert.ok(Number.isFinite(lum(room.x, room.y, room.z)));
    const gone = ruin.pieces.filter(p => ruin.isGone(p.id)), tag = p => w.wreck.isDrawn(p.id); assert.ok(gone.length > 5 && gone.every(tag), 'each has its remains'); assert.ok(ruin.pieces.every(p => !tag(p) || ruin.ver[p.id] || !ruin.isWhole(p.id)), 'and nothing else has');
    w.setRuin(ruin, ruin.sync([])); assert.deepEqual(w.lightGrid.data, before, 'a new round starts in the old light'); assert.ok(!ruin.pieces.some(tag)); w.update(1 / 60, 0, { camera: cam }); w.dispose();
    // a late joiner sees the ruin at once, without anything flying
    const late = buildWorld(THREE, level, quality), old = new Ruin(level); const log = [code % 1e9 && slamCode(old.pieces, room.x, room.z, 1)]; old.slamTo(log[0], 9); const seen = new Ruin(level); late.setRuin(seen, seen.sync(old.log)); late.update(1 / 60, 0, { camera: cam });
    assert.ok(seen.pieces.filter(p => seen.isGone(p.id)).every(p => late.wreck.isDrawn(p.id)) && late.wreck.stats.live === 0); late.dispose();
  }
});

test('one sees who is in the room, not who is upstairs or behind a closed door', () => {
  const level = generateLevel(1), w = buildWorld(THREE, level, 'low'), a = level.rooms.find(r => r.kind === 'bedroom'), b = level.rooms.find(r => r.storey === 0 && r.kind !== 'shed' && r.kind !== 'hall'); assert.ok(w.sees(1, 1, 1), 'before the first picture everything');
  w.update(1 / 60, 0, { camera: look(a.x, a.y + 1.6, a.z, a.x + 1, a.y + 1.2, a.z + 0.2) }); assert.ok(w.sees(a.x + 1.2, a.y + 0.9, a.z + 0.2)); assert.ok(!w.sees(b.x, b.y + 0.9, b.z)); w.dispose();
});

test('stairs: treads and risers without a gap, a face on the cupboard under them, no lamp over a flight', async () => {
  const { buildStairs } = await import('../public/js/render/world-structure.js'), { planLamps } = await import('../public/js/render/world-lamps.js');
  for (const seed of [1, 4, 5, 7, 9, 13]) {
    const level = generateLevel(seed), survey = surveyLevel(level), g = new Geo(8192, true), tags = createTags(level); buildStairs(g, level, survey);
    const m = new THREE.Mesh(g.build(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
    for (const s of level.stairs) { const mx = (s.box.x0 + s.box.x1) / 2, mz = (s.box.z0 + s.box.z1) / 2, dx = mx - s.x, dz = mz - s.z, l = Math.hypot(dx, dz); let last = 0; for (let t = 0.05; t < 4.45; t += 0.1) { ray.set(new THREE.Vector3(s.x + dx / l * t, s.y + 2.99, s.z + dz / l * t), new THREE.Vector3(0, -1, 0)); const y = s.y + 2.99 - ray.intersectObject(m)[0].distance - s.y; assert.ok(y >= last - 0.01 && y <= last + 0.31 && y > 0.25, `seed ${seed}: ${y} after ${last}`); last = y; } assert.ok(last > 2.6); }
    const lamps = planLamps(Array.from({ length: level.storeys }, (_, k) => sliceStorey(level, k)), survey.storeys, tags).filter(q => q.kind === 'pendant');
    for (const q of lamps) assert.ok(!level.stairs.some(s => (s.storey === q.storey || s.storey + 1 === q.storey) && q.x > s.box.x0 && q.x < s.box.x1 && q.z > s.box.z0 && q.z < s.box.z1), `seed ${seed}: over a flight`);
    for (const r of level.rooms) assert.ok(lamps.some(q => q.space === r.id), `seed ${seed}: no lamp in ${r.kind} ${r.id}`);
    assert.ok(Math.max(...lamps.map(q => q.y - q.storey * STOREY_H)) < WALL_H);
    const light = bakeLightGrid(level, planLamps(Array.from({ length: level.storeys }, (_, k) => sliceStorey(level, k)), survey.storeys, tags)); let dark = 0;       // no black corner in any room
    level.roomId.forEach((r, i) => { if (r < 0 || level.struct[i]) return; const k = Math.floor(i / 6400), q = light.sample((i % 80 + 0.5) / 2, (Math.floor(i % 6400 / 80) + 0.5) / 2, k * STOREY_H + 1); if (q.r * 0.3 + q.g * 0.6 + q.b * 0.1 < 0.25) dark++; }); assert.ok(dark < 4, `seed ${seed}: ${dark} dark squares`); light.dispose();
  }
});

const part = (w, name) => w.group.getObjectByName(name).children;
const corners = (mesh, i) => {                    // bounding box corners of one instance in the world
  const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox;
  return [0, 1, 2, 3, 4, 5, 6, 7].map(k => new THREE.Vector3(k & 1 ? max.x : min.x, k & 2 ? max.y : min.y, k & 4 ? max.z : min.z).applyMatrix4(m));
};

test('boards hold a door shut on the storey it is on', () => {
  const level = generateLevel(2), w = buildWorld(THREE, level, 'low'), ruin = new Ruin(level), ops = getOpenings(level), door = ops.find(o => o.kind === 'door' && o.storey === 1), boards = new Uint8Array(ops.length); w.setRuin(ruin, ruin.sync([])); w.setBoards(boards);
  const run = opened => { for (let i = 0; i < 60; i++) w.update(1 / 60, 0, { doors: level.doors.map(d => opened && d.id === door.door) }); }, leaves = () => { let a = 0; for (const n of ['doors', 'house doors', 'patio doors']) { const m = w.group.getObjectByName(n); if (m) for (const v of m.instanceMatrix.array) a += v; } return a; }, shut = (run(false), leaves());
  run(true); assert.notEqual(leaves(), shut); run(false); boards[door.index] = BOARD.hp; w.setBoards(boards); run(true); assert.ok(Math.abs(leaves() - shut) < 1e-6);
  const [whole] = part(w, 'boards'); assert.ok(whole.count === 8 && corners(whole, 0).every(p => p.y > STOREY_H && p.y < 2 * STOREY_H)); w.dispose();
});

test('phone sky: no corner of the dome has clip w = 0, whichever way one looks', () => {
  // such a corner makes software GL (and maybe others) draw the sky over the ground; the nadir has it in every level view
  const sky = createSky(3, { value: 0 }, true), { geometry, material } = sky.group.children[0], at = geometry.attributes.position, star = geometry.attributes.aStar;
  const tail = material.vertexShader.match(/vec4\(position, aStar\.z\);([\s\S]*)\}/)[1];      // what the shader does after projecting is valid JavaScript too
  const finish = new Function('gl_Position', 'abs', 'min', tail);
  const cam = new THREE.PerspectiveCamera(70, 0.5, 0.1, 260), m = new THREE.Matrix4(), v = new THREE.Vector4(), corners = new Map();
  for (let i = 0; i < at.count; i++) if (star.getZ(i) === 0) corners.set(`${at.getX(i)} ${at.getY(i)} ${at.getZ(i)}`, i);
  let zeros = 0, wrong = 0;
  const look = (yaw, pitch) => {
    cam.position.set(20, 1, 20); cam.rotation.set(pitch, yaw, 0, 'YXZ'); cam.updateMatrixWorld();
    m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    for (const i of corners.values()) {
      v.set(at.getX(i), at.getY(i), at.getZ(i), 0).applyMatrix4(m); for (const k of 'xyzw') v[k] = Math.fround(v[k]);
      if (v.w === 0) zeros++;
      finish(v, Math.abs, Math.min);
      if (v.w === 0 || v.z > v.w) wrong++;
    }
  };
  for (let k = 0; k < 8; k++) for (const y of [0, 0.12, 0.999, 1, 0.4]) for (const s of [-1, 1]) look(k * Math.PI / 4, s * Math.asin(Math.sqrt(1 - y * y)));
  for (let k = 0; k < 40; k++) look(k * 0.37, Math.sin(k * 1.7) * 1.5);
  assert.ok(zeros > 0, 'the views include the dangerous ones');
  assert.equal(wrong, 0);
  sky.dispose();
});

test('the shower curtain hangs at the wall, not between the camera and somebody beside the tub', () => {
  const p = { id: 0, type: 'bathtub', storey: 0, x: 0, y: 0, z: 0, rot: 0, spot: 0 }, tags = { use() {}, tag: () => 0, prop: [] }, material = new THREE.MeshBasicMaterial();
  const props = buildProps({ seed: 1, size: 80, props: [p], roomId: new Int16Array(6400).fill(-1), rooms: [] }, { g: new Geo(), glow: new Geo(), halo() {}, tags, material, leafy: material });
  props.shake(0, true);
  for (let i = 0; i < 60; i++) {
    props.update(1 / 60);
    for (const c of corners(props.group.children[0], 0)) assert.ok(c.z > -0.1 && c.z < 0.5 && c.x < -0.7 && c.x > -1.2, `${c.x.toFixed(2)}, ${c.z.toFixed(2)}`);
  }
  props.dispose();
});

test('glows of lamps are screened onto the picture, so that several of them do not add up to white', () => {
  for (const quality of ['high', 'low']) {
    const w = buildWorld(THREE, miniLevel(), quality), { material } = meshes(w).find(m => m.geometry.attributes.aWander);
    assert.deepEqual([material.blending, material.blendSrc, material.blendDst], [THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcColorFactor]);
    w.dispose();
  }
});

test('light grid: rooms are lit, walls keep light in, edges are safe', () => {
  const level = miniLevel(), w = buildWorld(THREE, level, 'low'), lum = (x, z) => { const s = w.lightGrid.sample(x, z); return s.r * 0.3 + s.g * 0.6 + s.b * 0.1; };
  let dark = 0, cells = 0;
  for (let i = 0; i < 6400; i++) if (level.roomId[i] >= 0) { cells++; if (lum((i % 80 + 0.5) / 2, (Math.floor(i / 80) + 0.5) / 2) < 0.35) dark++; }
  assert.ok(dark / cells < 0.02, `${dark} of ${cells} indoor cells are dark`);
  assert.ok(w.lightGrid.data.every(Number.isFinite));
  for (const [x, z] of [[-5, -5], [0, 0], [WORLD, WORLD], [99, 3]]) assert.ok(Number.isFinite(lum(x, z)));
  assert.equal(w.lightGrid.sample(4, 20).sky, 1);
  w.dispose();
});

test('applyLightGrid keeps an existing onBeforeCompile and tolerates a missing grid', () => {
  const w = buildWorld(THREE, miniLevel(), 'high'), m = new THREE.MeshStandardMaterial();
  let called = 0;
  m.onBeforeCompile = () => { called++; };
  assert.equal(applyLightGrid(m, null), m);
  applyLightGrid(m, w.lightGrid);
  const shader = { uniforms: {}, vertexShader: 'void main(){\n#include <project_vertex>\n}', fragmentShader: 'void main(){\n#include <lights_fragment_begin>\n}' };
  m.onBeforeCompile(shader, null);
  assert.equal(called, 1);
  assert.ok(shader.uniforms.uLgRadiance.value && shader.fragmentShader.includes('uLgShape'));
  assert.match(m.customProgramCacheKey(), /lightgrid/);
  w.dispose();
});

test('low quality swaps whole shaders: short, own tone mapping, one program per kind of use', () => {
  const w = buildWorld(THREE, miniLevel(), 'low'), m = applyLightGrid(new THREE.MeshStandardMaterial({ color: '#fff' }), w.lightGrid), shader = { uniforms: {}, vertexShader: 'old', fragmentShader: 'old' };
  m.onBeforeCompile(shader);
  assert.equal(m.toneMapped, false);
  assert.ok(shader.uniforms.uLgRadiance.value && shader.fragmentShader.includes('uLgShape') && !/old|#include/.test(shader.vertexShader + shader.fragmentShader));
  assert.match(shader.fragmentShader, /^precision mediump float;/);
  // a material that serves both kinds of mesh makes three.js look up its program on every change
  const kinds = new Map();
  for (const o of [...meshes(w)]) { const kind = `${!!o.isInstancedMesh}${!!o.instanceColor}`; assert.equal(kinds.get(o.material) ?? kind, kind, 'one kind of mesh per material'); kinds.set(o.material, kind); }
  assert.ok(![...kinds.keys()].some(x => x.isMeshStandardMaterial || x.isMeshLambertMaterial || x.isMeshPhongMaterial), 'no lit material of three.js is left');
  w.dispose();
});

test('the sliced build gives the same world and lets others work in between', async () => {
  const level = generateLevel(1);
  for (const quality of ['high', 'low']) {
    let slices = 0, turns = 0, done = false;
    const count = () => { if (!done) { turns++; setImmediate(count); } }; setImmediate(count);
    const a = buildWorld(THREE, level, quality), b = await buildWorldAsync(THREE, level, quality, () => slices++);
    done = true;
    assert.ok(slices > 5 && turns >= slices, `${slices} slices, ${turns} turns`);
    assert.deepEqual(meshes(b).map(m => [m.count, triangles(m)]), meshes(a).map(m => [m.count, triangles(m)]));
    assert.deepEqual(b.lightGrid.texture.image.data, a.lightGrid.texture.image.data);
    a.dispose(); b.dispose();
  }
});

test('dispose releases every geometry, material and texture', () => {
  for (const quality of ['high', 'low']) {
    const w = buildWorld(THREE, miniLevel(), quality), alive = new Set();
    w.group.traverse(o => {
      for (const r of [o.geometry, o.material, o.isInstancedMesh ? o : null, o.customDepthMaterial]) if (r && !alive.has(r)) { alive.add(r); r.addEventListener('dispose', () => alive.delete(r)); }
    });
    for (const t of [w.lightGrid.texture, w.lightGrid.shape]) { alive.add(t); t.addEventListener('dispose', () => alive.delete(t)); }
    w.dispose();
    assert.deepEqual([...alive].map(r => r.type ?? r.constructor.name), []);
  }
});

// ---- the kids ----------------------------------------------------------------------------------

const kidMesh = kid => { let mesh; kid.group.traverse(o => { if (o.isMesh && o.name !== 'depth') mesh = o; }); return mesh; };
/** Runs a kid for `ms` with pose(t) and returns its corners as the shader places them: [[x, y, z, bone], ...]; from = seen from this bone. */
function posed(kid, pose, ms, from) {
  const mesh = kidMesh(kid), shader = { uniforms: {}, vertexShader: '' }, { position, aBone } = mesh.geometry.attributes, v = new THREE.Vector3(), m = new THREE.Matrix4();
  for (let t = 0; t <= ms; t += 16) kid.update(0.016, { x: 0, y: 0, z: 0, yaw: 0, speed: 0, ...pose(t) });
  mesh.customDepthMaterial.onBeforeCompile(shader);
  const seen = new THREE.Matrix4(); if (from !== undefined) seen.fromArray(shader.uniforms.uBones.value, from * 16).invert();
  return Array.from({ length: position.count }, (_, i) => { const b = aBone.getX(i); v.fromBufferAttribute(position, i).applyMatrix4(m.fromArray(shader.uniforms.uBones.value, b * 16)).applyMatrix4(seen); return [v.x, v.y, v.z, b]; });
}
const HEAD = 1, CROWN = 30, CAP = 10, FEET = [24, 25];
const top = corners => corners.reduce((s, c) => Math.max(s, c[1]), -9);

test('ten different kids, each one mesh inside the triangle budget', () => {
  assert.equal(KIDS.length, 10);
  for (const [lightGrid, all, one] of [[null, 6600, 7500], [{ lean: m => m }, 4540, 5200]]) {
    const counts = KIDS.map((_, color) => {
      const kid = createHider(THREE, { color, name: '', lightGrid }), mesh = kidMesh(kid); mesh.onBeforeRender(); const n = triangles(mesh);
      let drawn = 0; kid.group.traverse(o => { if ((o.isMesh || o.isSprite) && o.visible) drawn++; });
      assert.ok(finite(mesh) && n < one && drawn === 1, `kid ${color}: ${n} triangles, ${drawn} meshes`);
      kid.dispose(); return n;
    });
    assert.ok(counts.reduce((s, n) => s + n, 0) / 10 <= all, counts.join());
    assert.equal(new Set(counts).size, 10);
  }
});

test('from far away a kid has the same bones, size and eyes with a quarter of the triangles', () => {
  KIDS.forEach((_, color) => {
    const kid = createHider(THREE, { color, name: '', lightGrid: null }), size = () => { const all = posed(kid, () => ({}), 100); return { top: top(all), bones: new Set(all.map(c => c[3])) }; }, near = size();
    kid.setFar(true);
    const mesh = kidMesh(kid), far = size(); mesh.onBeforeRender(); const n = triangles(mesh);
    assert.ok(kid.far && finite(mesh) && n <= 1300, `kid ${color}: ${n} triangles`);
    assert.ok(Math.abs(far.top - near.top) < 0.04, `kid ${color}: ${far.top} high instead of ${near.top}`);
    assert.deepEqual([...near.bones].filter(b => !far.bones.has(b) && b < 26), [], `kid ${color} lost parts`);
    const N = mesh.geometry.attributes.normal; let flat = 0;
    for (let i = 0; i < N.count; i++) if (!(Math.hypot(N.getX(i), N.getY(i), N.getZ(i)) > 0.9)) flat++;
    assert.equal(flat, 0, `kid ${color}: ${flat} corners without a normal`);
    kid.setFar(false); mesh.onBeforeRender(); assert.ok(triangles(mesh) > 3 * n);
    kid.dispose();
  });
});

test('one looks through a see-through kid, not into it: its depth goes first, near and far, and is gone when it is solid again', () => {
  const kid = createHider(THREE, { color: 0, name: '', lightGrid: null }), mesh = kidMesh(kid), show = alpha => { posed(kid, () => ({ alpha }), 30); return mesh.children.filter(o => o.isMesh); };
  assert.equal(show(1).length, 0);
  for (const far of [false, true]) {
    kid.setFar(far); const [first, ...more] = show(0.5);
    assert.ok(first && !more.length && first.geometry === mesh.geometry && first.renderOrder < mesh.renderOrder && mesh.material.transparent && mesh.material.opacity === 0.5);
    assert.ok(first.material.depthWrite && !first.material.colorWrite && first.material.transparent, 'transparent, or it would be drawn before the room behind it');
  }
  assert.equal(show(1).length, 0); assert.ok(!mesh.material.transparent && mesh.renderOrder === 0); kid.dispose();
});

test('kids keep their size, and the tail of the nightcap hangs behind or on the left', () => {
  for (let color = 0; color < 10; color++) {
    const kid = createHider(THREE, { color, name: '', lightGrid: null });
    const stand = posed(kid, () => ({}), 800), worn = posed(kid, () => ({}), 16, HEAD), tip = worn.filter(c => c[3] === CAP + 1), mean = i => tip.reduce((s, c) => s + c[i], 0) / tip.length;
    assert.ok(top(stand) > 1.2 && top(stand) < 1.35, `kid ${color} stands ${top(stand).toFixed(3)} high`);
    assert.ok(tip.length > 20 && (mean(0) < -0.15 || mean(2) > 0.2) && mean(0) < 0.05, `kid ${color}: tip at ${mean(0).toFixed(2)}, ${mean(2).toFixed(2)}`);
    assert.ok(mean(1) < top(worn.filter(c => c[3] === CROWN)) - 0.08, `kid ${color}: the tail points up`);
    const down = posed(kid, () => ({ crouch: true }), 900);
    assert.ok(top(down) < 0.95, `kid ${color} crouches ${top(down).toFixed(3)} high`);
    kid.dispose();
  }
});

test('what is seldom seen of a kid is drawn only when it is there', () => {
  const kid = createHider(THREE, { color: 4, name: '', lightGrid: null }), mesh = kidMesh(kid), seldom = new Set([9, 26, 27, 28, 29, CROWN + 2]);
  const drawn = pose => { posed(kid, pose, 200); mesh.onBeforeRender(); const { index: { array }, attributes: { aBone } } = mesh.geometry, n = Math.min(array.length, mesh.geometry.drawRange.count); return { n, whole: n === array.length, bones: new Set(Array.from(array.subarray(0, n), i => aBone.getX(i))), left: new Set(Array.from(array.subarray(n), i => aBone.getX(i))) }; };
  const calm = drawn(() => ({})), held = Object.entries({ stun: () => ({ stun: true }), board: t => ({ board: t }), blast: t => ({ tumble: t / 1000 }), caught: t => ({ caughtT: t }), ghost: () => ({ ghost: true }) });
  assert.ok(!calm.whole && [...calm.left].every(b => !calm.bones.has(b)), 'a part is cut in two');
  assert.equal(calm.left.size, seldom.size);
  for (const [name, pose] of held) assert.ok(drawn(pose).whole, name);
  kid.dispose();
});

test('no pose close to the floor puts a gown, a toy or a hand through it', () => {
  const shot = held => t => ({ held, shot: held, kick: t < 200 ? -1 : Math.min(0.5, (t - 200) / 600) });
  for (const [name, pose] of Object.entries({ crouch: () => ({ crouch: true }), 'sits after the shotgun': shot(2), 'sits after a blast': t => ({ tumble: Math.min(0.75, t / 1000) }), 'puts a trap down': shot(6) })) for (let color = 0; color < 10; color++) {
    const kid = createHider(THREE, { color, name: '', lightGrid: null }), low = posed(kid, pose, 900).filter(c => c[3] < 26).reduce((a, b) => (b[1] < a[1] ? b : a));
    assert.ok(low[1] > -0.03, `kid ${color} ${name}: part ${low[3]} at ${low[1].toFixed(3)}`);
    kid.dispose();
  }
});

test('a kid that is knocked down sits on the floor and is up again in time', () => {
  for (let color = 0; color < 10; color++) {
    const kid = createHider(THREE, { color, name: '', lightGrid: null }), ms = 1500, fall = t => ({ stun: t < ms, stunLeft: ms - t }), stand = top(posed(kid, () => ({}), 500).filter(c => c[3] === CROWN));
    for (const at of [500, 1100]) {
      const all = posed(kid, () => fall(at), 600).filter(c => c[3] < 26), feet = all.filter(c => FEET.includes(c[3])), low = Math.min(...all.map(c => c[1])), crown = top(all.filter(c => c[3] === CROWN));
      assert.ok(crown < stand - 0.12, `kid ${color}: cap ${crown.toFixed(2)} high instead of ${stand.toFixed(2)}`);
      assert.ok(low > -0.035 && low < 0.05, `kid ${color}: lowest corner at ${low.toFixed(3)}`);
      assert.ok(feet.every(c => c[2] < -0.1 && c[1] < 0.3), `kid ${color}: feet not in front`);
    }
    const up = top(posed(kid, t => fall(1200 + t), 300).filter(c => c[3] === CROWN));
    assert.ok(up > stand - 0.1, `kid ${color}: still ${up.toFixed(2)} high when it may run`);
    kid.dispose();
  }
});

test('what kids are made of faces outwards, also a tube that bends and a cuff that turns back', () => {
  const k = kit(THREE, 1), up = { up: [0, 0, 1] }, a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  const volume = g => { const P = g.attributes.position, I = g.index?.array ?? Array.from({ length: P.count }, (_, i) => i); let v = 0; for (let i = 0; i < I.length; i += 3) v += a.fromBufferAttribute(P, I[i]).dot(b.fromBufferAttribute(P, I[i + 1]).cross(c.fromBufferAttribute(P, I[i + 2]))) / 6; return v; };
  const shapes = { ball: k.ball(), torus: k.torus(1, 0.2), down: k.sweep([[0, 1, 0], [0, 0, 0], [0, -1, 0]], 0.2, up), across: k.sweep([[0, 0, 0], [0.5, 0.2, 0], [1, 0, 0]], 0.2, up), tube: k.cloth([[0, 0, 0, 0.01], [0, 0.02, 0, 0.2], [0, 1, 0, 0.2], [0, 1.02, 0, 0.01]]).g };
  for (const [name, g] of Object.entries(shapes)) assert.ok(volume(g) > 0, `${name} is inside out`);
  const sides = 12, sleeve = k.cloth([[0, 0, 0, 0.2], [0, 1, 0, 0.2], [0, 1.1, 0, 0.3], [0, 1.2, 0, 0.3], [0, 1.15, 0, 0.1], [0, 1.0, 0, 0.05]], { sides, sub: 1 }).g.attributes.position;
  for (let i = sides; i < sleeve.count; i++) assert.ok(sleeve.getX(i) * sleeve.getX(i % sides) + sleeve.getZ(i) * sleeve.getZ(i % sides) > 0, `ring ${Math.floor(i / sides)} is turned over`);
});

test('kids hold together in every pose', () => {
  const poses = {
    sprint: () => ({ speed: 4.8, sprint: true }), sneak: () => ({ speed: 1.5, crouch: true }), jump: t => ({ air: t > 200, y: t > 200 ? 0.5 : 0 }), stun: () => ({ stun: true }),
    board: t => ({ board: t }), pry: t => ({ board: t, pry: true }), taunt: t => ({ taunt: Math.min(t, TAUNT_MS) }), caught: t => ({ caughtT: t }),
  };
  for (let color = 0; color < 10; color++) for (const [name, pose] of Object.entries(poses)) {
    const kid = createHider(THREE, { color, name: '', lightGrid: null });
    for (const ms of name === 'caught' ? [60, 350, 900, 2000] : [500, 900]) {
      const corners = posed(kid, pose, ms);
      assert.ok(corners.every(c => Number.isFinite(c[0] + c[1] + c[2]) && Math.hypot(c[0], c[2]) < 1.2 && c[1] > -0.2 && c[1] < 2.6), `kid ${color}, ${name} at ${ms} ms`);
    }
    kid.dispose();
  }
});

test('a caught kid ends up asleep: lying down, off the floor, with letters above', () => {
  const kid = createHider(THREE, { color: 3, name: '', lightGrid: null }), corners = posed(kid, t => ({ caughtT: t }), 1900);
  const height = bone => { const of = corners.filter(c => bone.includes(c[3])); return of.reduce((s, c) => s + c[1], 0) / of.length; };
  assert.ok(Math.abs(height([HEAD]) - height(FEET)) < 0.35 && height(FEET) > 0.2, `head ${height([HEAD]).toFixed(2)}, feet ${height(FEET).toFixed(2)}`);
  assert.ok(height([29]) > height([HEAD]) && height([9]) < height([HEAD]));
  kid.dispose();
});

test('an open door between the camera and the player is not drawn, and comes back', () => {
  const level = generateLevel(7), w = buildWorld(THREE, level, 'low'), ruin = new Ruin(level); w.setRuin(ruin, ruin.sync([]));
  const leaves = () => { let n = 0; w.group.traverse(o => { if (/doors$/.test(o.name)) n += o.visible ? o.count : 0; }); return n; }; let hid = 0, tried = 0;
  for (const d of level.doors.filter(d => !d.exterior && !d.storey).slice(0, 6)) {
    const open = level.doors.map(q => q.id === d.id), [ax, az] = d.axis === 'x' ? [0, 1] : [1, 0]; tried++; let less = 0;
    for (const s of [1, -1]) for (const side of [-1.2, 1.2]) {
      const p = { x: d.x + ax * s * 0.5, y: d.y, z: d.z + az * s * 0.5 }, cam = look(p.x + ax * s * 0.7 + az * side, d.y + 1.7, p.z + az * s * 0.7 + ax * side, p.x, d.y + 1, p.z);
      for (let i = 0; i < 60; i++) w.update(1 / 30, 0, { camera: cam, doors: open }); const shut = leaves();
      for (let i = 0; i < 60; i++) w.update(1 / 30, 0, { camera: cam, focus: p, doors: open }); const now = leaves(); less += Math.max(0, shut - now);
    }
    hid += less > 0;
  }
  assert.ok(hid === tried, `${hid} of ${tried}`); w.dispose();
});

test('a frame that belongs to a room and to the outdoors is drawn once, and nothing gets lost by it', () => {
  const level = generateLevel(6), w = buildWorld(THREE, level, 'low'), ruin = new Ruin(level); w.setRuin(ruin, ruin.sync([])); let saved = 0; const tri = k => k.split(' ').map(v => new THREE.Vector3(...v.split(',').map(Number)));
  const check = stage => { for (const r of level.rooms) for (const [dx, dz] of [[1, 0], [-1, 0.2], [0.1, 1], [0, -1]]) {
    const cam = new THREE.PerspectiveCamera(66, 2, 0.05, 200); cam.position.set(r.x, r.storey * STOREY_H + 1.5, r.z); cam.lookAt(r.x + dx, r.storey * STOREY_H + 1.4, r.z + dz); w.update(0.02, 0, { camera: cam, focus: cam.position });
    const covered = k => { const p = tri(k).reduce((s, v) => s.addScaledVector(v, 1 / 3), new THREE.Vector3()); return [...outside].some(o => { const t = new THREE.Triangle(...tri(o)); return t.getArea() > 1e-7 && Math.abs(t.getPlane(new THREE.Plane()).distanceToPoint(p)) < 2e-3 && t.containsPoint(p); }); };          // it has been cut up
    const outside = new Set(), rooms = [], P = [0, 1, 2], key = (m, t) => P.map(k => { const i = m.geometry.index.array[t + k], a = m.geometry.attributes.position; return [a.getX(i), a.getY(i), a.getZ(i)].map(v => v.toFixed(3)).join(); }).join(' ');
    for (const m of meshes(w)) if (m.name === 'garden') for (let t = 0; t < m.geometry.drawRange.count; t += 3) outside.add(key(m, t)); else if (m.name.startsWith('room ')) rooms.push(m);
    for (const m of rooms) { const { start, count } = m.geometry.drawRange; assert.equal(start % 3, 0); assert.ok(Number.isFinite(count) && count >= 0); saved += start / 3; for (let t = 0; t < start; t += 3) { const k = key(m, t); assert.ok(outside.has(k) || covered(k), `${stage}: ${r.kind} lost a triangle of ${m.name}`); } }
  } };
  check('whole'); assert.ok(saved > 2000, `${saved}`);
  const mid = level.rooms.find(r => r.kind === 'living'); w.setRuin(ruin, ruin.slamTo(slamCode(ruin.pieces, mid.x, mid.z, 0), 9)); for (let i = 0; i < 90; i++) w.update(1 / 30, 0, {}); check('after a slam'); w.dispose();
});
