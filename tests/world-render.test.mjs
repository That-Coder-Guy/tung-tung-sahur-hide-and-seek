// Structure checks of the rendered world without a GPU: budgets, damage tags, light grid, disposal.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { buildWorld, buildWorldAsync } from '../public/js/render/world.js';
import { PROP_MODELS, buildProps } from '../public/js/render/props.js';
import { Geo, STRIDE } from '../public/js/render/world-geo.js';
import { createSky } from '../public/js/render/world-sky.js';
import { applyLightGrid } from '../public/js/render/lighting.js';
import { generateLevel } from '../public/js/shared/level.js';
import { getBreakables, getOpenings, breakDistance } from '../public/js/shared/breakables.js';
import { createHider, KIDS, TAUNT_MS } from '../public/js/render/kids.js';
import { PROPS, BOARD, DAMAGE, SLAM, WORLD, CELL, WALL_H } from '../public/js/shared/constants.js';
import { miniLevel } from './fixtures/mini-level.mjs';

const meshes = w => { const out = []; w.group.traverse(o => { if (o.isMesh && o.visible) out.push(o); }); return out; };
const triangles = m => Math.min(m.geometry.drawRange.count, m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : m.geometry.instanceCount !== undefined && Number.isFinite(m.geometry.instanceCount) ? m.geometry.instanceCount : 1);
const total = w => meshes(w).reduce((s, m) => s + triangles(m), 0);
const finite = m => { const a = m.geometry.attributes.position, v = a.isInterleavedBufferAttribute ? a.data.array : a.array; return v.every(Number.isFinite); };

test('every prop in the catalogue has a model that fits its footprint', () => {
  assert.deepEqual([...PROP_MODELS].sort(), Object.keys(PROPS).sort());
  const damage = { use() {}, tag: () => 0, prop: [] };
  for (const type of Object.keys(PROPS)) for (const rot of [0, 1]) {
    const g = new Geo(), p = { id: 0, type, x: 10, z: 12, rot, spot: PROPS[type].spot ? 0 : -1 };
    buildProps({ seed: 1, size: 80, props: [p], roomId: new Int16Array(6400).fill(-1), rooms: [] }, { g, glow: new Geo(), halo() {}, damage, material: null });
    if (type === 'tree') continue;                 // crowns may spread
    const w = (rot ? PROPS[type].d : PROPS[type].w) / 2 + 0.08, d = (rot ? PROPS[type].w : PROPS[type].d) / 2 + 0.08;
    for (let i = 0; i < g.n; i++) {
      const x = g.v[i * STRIDE] - 10, z = g.v[i * STRIDE + 2] - 12;
      assert.ok(Math.abs(x) <= w && Math.abs(z) <= d, `${type} rot ${rot} sticks out: ${x.toFixed(2)}, ${z.toFixed(2)}`);
    }
  }
});

test('generated levels stay inside the render budget, also after the biggest slam', () => {
  for (const seed of [1, 2, 3]) for (const quality of ['high', 'low']) {
    const level = generateLevel(seed), w = buildWorld(THREE, level, quality), pieces = getBreakables(level), damage = new Uint8Array(pieces.length), high = quality === 'high';
    const shadow = m => { m.onBeforeShadow(); const n = triangles(m); m.onAfterShadow(); return n; };
    const check = when => {
      const all = meshes(w), t = total(w), s = all.filter(m => m.castShadow).reduce((n, m) => n + shadow(m), 0);
      assert.ok(all.length < 75, `${all.length} meshes`);
      assert.ok(t <= (high ? 265000 : 125000), `seed ${seed} ${quality} ${when}: ${t} triangles`);
      assert.ok(high ? s < 90000 : s === 0, `seed ${seed} ${quality} ${when}: ${s} triangles in the shadow pass`);
      assert.equal(total(w), t, 'the shadow pass leaves the draw ranges as they were');
      for (const m of all) assert.ok(finite(m), 'finite positions');
      return t;
    };
    w.setDamage(damage);
    const before = check('intact'), at = level.rooms.filter(r => r.kind !== 'shed').sort((a, b) => b.cells - a.cells)[0];
    for (const p of pieces) if (breakDistance(p, at.x, at.z) <= SLAM.radius) damage[p.id] = DAMAGE.BROKEN;
    w.setDamage(damage, at);
    for (let i = 0; i < 200; i++) w.update(1 / 60, 0, {});
    check('smashed');
    const eye = { position: new THREE.Vector3(at.x, 1.7, at.z) }, grass = () => meshes(w).filter(m => m.geometry.attributes.aFar).reduce((n, m) => n + m.count, 0), full = grass();
    w.update(1 / 60, 0, { camera: eye }); const near = grass();
    assert.ok(near < full * 0.8, `far grass is dropped: ${near} of ${full}`);
    w.detail = 0.3; w.update(1 / 60, 0, { camera: eye });
    assert.ok(grass() < near, 'detail thins it out further');
    w.setDamage(new Uint8Array(pieces.length)); w.detail = 1; w.update(1 / 60, 0, { camera: { position: new THREE.Vector3(20, 1, 20) } });
    assert.ok(total(w) <= before, 'no debris is left after a reset');
    w.dispose();
  }
});

test('destruction: tags follow pieces, debris settles, state can be reset', () => {
  const level = miniLevel(), w = buildWorld(THREE, level, 'high'), pieces = getBreakables(level), damage = new Uint8Array(pieces.length), before = meshes(w).length;
  w.setDamage(null); w.setDamage(damage);
  assert.equal(meshes(w).length, before, 'an intact map adds nothing');
  const at = { x: 16, z: 18.5 };
  for (const p of pieces) if (breakDistance(p, at.x, at.z) < 5) damage[p.id] = DAMAGE.BROKEN;
  w.setDamage(damage, at); w.setDamage(damage, at);
  for (let i = 0; i < 200; i++) w.update(1 / 60, 0, { doors: level.doors.map(() => true), camera: { position: { x: 16, y: 2, z: 20 } }, focus: at });
  const ruined = total(w);
  assert.ok(meshes(w).length > before && ruined > 0);
  for (const m of meshes(w)) if (m.isInstancedMesh) assert.ok(m.instanceMatrix.array.slice(0, m.count * 16).every(Number.isFinite));
  // the lit room lost its roof, so it now sees the sky
  const sky = w.lightGrid.sample(at.x, at.z).sky;
  assert.ok(sky > 0.95, `sky ${sky}`);
  w.setDamage(new Uint8Array(pieces.length));
  assert.equal(meshes(w).length, before, 'reset removes rubble and ruins');
  assert.ok(w.lightGrid.sample(at.x, at.z).sky < 0.5);
  w.dispose();
});

const part = (w, name) => w.group.getObjectByName(name).children;
const corners = (mesh, i) => {                    // bounding box corners of one instance in the world
  const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox;
  return [0, 1, 2, 3, 4, 5, 6, 7].map(k => new THREE.Vector3(k & 1 ? max.x : min.x, k & 2 ? max.y : min.y, k & 4 ? max.z : min.z).applyMatrix4(m));
};

test('boards: on both faces of intact and smashed openings, plank by plank, split, fall, reset', () => {
  for (const quality of ['high', 'low']) {
    const level = generateLevel(2), w = buildWorld(THREE, level, quality), pieces = getBreakables(level), ops = getOpenings(level), damage = new Uint8Array(pieces.length), none = new Uint8Array(ops.length);
    const [whole, halves] = part(w, 'boards'), run = (s, opt = {}) => { for (let i = 0; i < s * 60; i++) w.update(1 / 60, 0, opt); }, clean = total(w), full = none.map(() => BOARD.hp);
    const shown = () => [whole, halves].map(m => (m.visible ? m.count : 0)), debris = () => part(w, 'debris').reduce((n, m) => n + m.count, 0);
    const fits = () => {
      for (const o of ops) {
        const faces = [0, 0], half = (o.axis === 'x' ? o.box.x1 - o.box.x0 : o.box.z1 - o.box.z0) / 2;
        for (let i = 0; i < whole.count; i++) {
          const c = corners(whole, i), along = c.map(p => (o.axis === 'x' ? p.x - o.x : p.z - o.z)), across = c.map(p => (o.axis === 'x' ? p.z - o.z : p.x - o.x));
          if (Math.abs(along.reduce((a, b) => a + b) / 8) > half || Math.abs(across.reduce((a, b) => a + b) / 8) > 0.5) continue;
          assert.ok(across.every(a => Math.abs(a) > CELL / 2 && Math.abs(a) < 0.5), `opening ${o.index}: outside the wall and close to it`);
          assert.ok(along.every(a => Math.abs(a) < half + 0.35) && c.every(p => p.y > 0 && p.y < WALL_H + 0.05), `opening ${o.index}: covers the hole and little more`);
          faces[across[0] > 0 ? 1 : 0]++;
        }
        assert.deepEqual(faces, [4, 4], `opening ${o.index} has its planks on both faces`);
      }
    };
    w.setDamage(damage); w.setBoards(null); w.setBoards(none); run(0.1);
    assert.deepEqual(shown(), [0, 0]);
    // someone nails: the planks come one by one, the leaf stays shut, giving up takes them down again
    const door = ops.find(o => o.kind === 'door'), counts = [0.2, 0.4, 0.6, 0.8, 1].map(k => { run(0.3, { building: [[door.index, k]] }); return whole.count; });
    assert.deepEqual(counts, [0, 2, 4, 6, 8]);
    run(0.1);
    assert.deepEqual(shown(), [0, 0]); assert.ok(debris() > 0, 'they drop');
    // finished ones appear in turn, and fit
    w.setBoards(full); run(0.1); assert.ok(whole.count > 0 && whole.count <= ops.length * 2);
    run(1.5); assert.deepEqual(shown(), [ops.length * 8, 0]); fits();
    assert.ok(total(w) - clean < 25000, `${total(w) - clean} triangles for boards everywhere`);
    // every hit splits one plank per face
    w.setBoards(none.map(() => BOARD.hp - 1), { x: 20, z: 20 }); run(2);
    assert.deepEqual(shown(), [ops.length * 6, ops.length * 4]);
    // the last one clears the way, together with the piece
    for (const o of ops) damage[o.piece] = DAMAGE.BROKEN;
    const before = debris(); w.setDamage(damage, { x: 20, z: 20 }); w.setBoards(none, { x: 20, z: 20 }); run(3);
    assert.deepEqual(shown(), [0, 0]); assert.ok(debris() > before);
    w.setBoards(full); run(1.5); fits();
    // a wall beside the hole goes too: posts take its place
    for (const p of pieces) if (p.kind === 'wall' && breakDistance(p, door.x, door.z) < 1.2) damage[p.id] = DAMAGE.BROKEN;
    w.setDamage(damage, door); run(0.1); assert.ok(whole.count >= ops.length * 8 + 4, 'posts');
    for (const m of [whole, halves]) assert.ok(m.instanceMatrix.array.slice(0, m.count * 16).every(Number.isFinite));
    // next round
    w.setDamage(new Uint8Array(pieces.length)); w.setBoards(none); run(0.1);
    assert.deepEqual(shown(), [0, 0]); assert.equal(debris(), 0, 'no rubble in a new round');
    w.dispose();
    // a late joiner sees them at once
    const late = buildWorld(THREE, level, quality); late.setBoards(full); late.update(1 / 60, 0, {});
    assert.equal(part(late, 'boards')[0].count, ops.length * 8); late.dispose();
  }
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
  const p = { id: 0, type: 'bathtub', x: 0, z: 0, rot: 0, spot: 0 }, damage = { use() {}, tag: () => 0, prop: [] }, material = new THREE.MeshBasicMaterial();
  const props = buildProps({ seed: 1, size: 80, props: [p], roomId: new Int16Array(6400).fill(-1), rooms: [] }, { g: new Geo(), glow: new Geo(), halo() {}, damage, material, leafy: material });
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

const kidMesh = kid => { let mesh; kid.group.traverse(o => { if (o.isMesh) mesh = o; }); return mesh; };
/** Runs a kid for `ms` with pose(t) and returns its corners as the shader places them: [[x, y, z, bone], ...]; from = seen from this bone. */
function posed(kid, pose, ms, from) {
  const mesh = kidMesh(kid), shader = { uniforms: {}, vertexShader: '' }, { position, aBone } = mesh.geometry.attributes, v = new THREE.Vector3(), m = new THREE.Matrix4();
  for (let t = 0; t <= ms; t += 16) kid.update(0.016, { x: 0, y: 0, z: 0, yaw: 0, speed: 0, ...pose(t) });
  mesh.customDepthMaterial.onBeforeCompile(shader);
  const seen = new THREE.Matrix4(); if (from !== undefined) seen.fromArray(shader.uniforms.uBones.value, from * 16).invert();
  return Array.from({ length: position.count }, (_, i) => { const b = aBone.getX(i); v.fromBufferAttribute(position, i).applyMatrix4(m.fromArray(shader.uniforms.uBones.value, b * 16)).applyMatrix4(seen); return [v.x, v.y, v.z, b]; });
}
const HEAD = 1, CAP = 10, FEET = [24, 25];
const top = corners => corners.reduce((s, c) => Math.max(s, c[1]), -9);

test('ten different kids, each one mesh inside the triangle budget', () => {
  assert.equal(KIDS.length, 10);
  for (const [lightGrid, all, one] of [[null, 5130, 5900], [{ lean: m => m }, 3980, 4700]]) {
    const counts = KIDS.map((_, color) => {
      const kid = createHider(THREE, { color, name: '', lightGrid }), mesh = kidMesh(kid), n = triangles(mesh);
      let drawn = 0; kid.group.traverse(o => { if ((o.isMesh || o.isSprite) && o.visible) drawn++; });
      assert.ok(finite(mesh) && n < one && drawn === 1, `kid ${color}: ${n} triangles, ${drawn} meshes`);
      kid.dispose(); return n;
    });
    assert.ok(counts.reduce((s, n) => s + n, 0) / 10 <= all, counts.join());
    assert.equal(new Set(counts).size, 10);
  }
});

test('kids keep their size, and the tail of the nightcap hangs behind or on the left', () => {
  for (let color = 0; color < 10; color++) {
    const kid = createHider(THREE, { color, name: '', lightGrid: null });
    const stand = posed(kid, () => ({}), 800), worn = posed(kid, () => ({}), 16, HEAD), tip = worn.filter(c => c[3] === CAP + 1), mean = i => tip.reduce((s, c) => s + c[i], 0) / tip.length;
    assert.ok(top(stand) > 1.2 && top(stand) < 1.35, `kid ${color} stands ${top(stand).toFixed(3)} high`);
    assert.ok(tip.length > 20 && (mean(0) < -0.15 || mean(2) > 0.2) && mean(0) < 0.05, `kid ${color}: tip at ${mean(0).toFixed(2)}, ${mean(2).toFixed(2)}`);
    assert.ok(mean(1) < top(worn.filter(c => c[3] === HEAD)) - 0.08, `kid ${color}: the tail points up`);
    const down = posed(kid, () => ({ crouch: true }), 900);
    assert.ok(top(down) < 0.95, `kid ${color} crouches ${top(down).toFixed(3)} high`);
    kid.dispose();
  }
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
