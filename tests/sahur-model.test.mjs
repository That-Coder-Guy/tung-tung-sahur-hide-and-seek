// Tung Tung's body without a GPU: what a player would notice if it came back.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { EYE, ORIGIN_Y, buildSeekerParts } from '../public/js/render/sahur-model.js';
import { fusedParts } from '../public/js/render/characters.js';

const context = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'getImageData' ? () => ({ data: [243, 235, 224, 255] }) : () => ({ addColorStop() {} }), set: (t, k, v) => (t[k] = v, true) });
const before = globalThis.document;
globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };
const BODY = [true, false].map(detailed => { const g = buildSeekerParts(THREE, detailed); for (let i = 0; i < 4000; i++) g.refine.step(1e4); return g; });
const phone = fusedParts(THREE, BODY[1], { color: new THREE.Color(1.25, 1.2, 0.88) });
globalThis.document = before;
const PARTS = ['log', 'limbs', 'fist', 'hand', 'footL', 'footR', 'bat', 'eye', 'eye', 'lid', 'lid'];

/** How many toes one can count from above: the height of the foot along a line a little behind the tips, with grooves of at least 5 mm. */
function toes(geometry) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  let count = 0, low = -1, high = -1, rising = true;
  for (let x = -0.14; x <= 0.14; x += 0.002) {
    ray.set(new THREE.Vector3(x, 1, -0.275), down);
    const h = ray.intersectObject(mesh)[0]?.point.y ?? -1;
    if (rising) { if (h > high) high = h; else if (h < high - 0.005) { count++; rising = false; low = h; } }
    else if (h < low) low = h; else if (h > low + 0.005) { rising = true; high = h; }
  }
  return count;
}

test('his body keeps its budget, with sound numbers', () => {
  BODY.forEach((g, i) => {
    const n = PARTS.reduce((sum, name) => sum + g[name].index.count / 3, 0);
    assert.ok(n <= [25200, 9600][i], `${n} triangles`);
    for (const name of new Set(PARTS)) {
      for (const key of ['position', 'normal']) assert.ok(g[name].attributes[key].array.every(Number.isFinite), `${name} ${key}`);
      assert.ok(Math.max(...g[name].index.array) < g[name].attributes.position.count, name);
    }
  });
  assert.ok(phone.usual / 3 <= 4300, `${phone.usual / 3} triangles in his fused parts`);
});

test('his back, which the player sees most, is round and closed', () => {
  for (const g of BODY) {
    const P = g.log.attributes.position, I = g.log.index.array, behind = new Set(), ray = new THREE.Raycaster(), log = new THREE.Mesh(g.log, new THREE.MeshBasicMaterial());
    for (const i of I) if (P.getZ(i) > 0 && Math.abs(P.getY(i) + ORIGIN_Y - 0.745) < 0.002 && Math.hypot(P.getX(i), P.getZ(i)) > 0.05) behind.add(Math.atan2(P.getX(i), P.getZ(i)).toFixed(3));
    const angles = [...behind].map(Number).sort((a, b) => a - b), gaps = angles.slice(1).map((a, i) => a - angles[i]);
    assert.ok(Math.max(...gaps) < 0.36, `a corner of ${Math.max(...gaps)} rad`);
    for (let y = 0.78; y < 2.0; y += 0.047) for (let a = -1.45; a <= 1.45; a += 0.29) {
      ray.set(new THREE.Vector3(Math.sin(a) * 2, y - ORIGIN_Y, Math.cos(a) * 2), new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a)));
      const [hit] = ray.intersectObject(log); assert.ok(hit && hit.distance < 1.9, `a hole at ${y.toFixed(2)}, ${a.toFixed(2)}`);
    }
  }
});

test('the lids around his eyes never face into his head: there the varnish would shine white', () => {
  for (const g of BODY) {
    const { position: P, normal: N, uv: U } = g.log.attributes; let seen = 0;
    for (let i = 0; i < P.count; i++) {
      if (U.getX(i) < 0.44 || U.getX(i) > 0.501 || U.getY(i) > 0.045 || Math.abs(P.getY(i) + ORIGIN_Y - EYE.y) > 0.09) continue;
      seen++; assert.ok(N.getX(i) * P.getX(i) + N.getZ(i) * P.getZ(i) > -0.02, `corner ${i}`);
    }
    assert.ok(seen > 100);
  }
});

test('one can count five toes on each foot, on phones as well', () => {
  const { position: P, aBone } = phone.geometry.attributes, I = [...phone.geometry.index.array];
  for (const [name, b] of [['footL', 2], ['footR', 3]]) {
    const small = new THREE.BufferGeometry().setAttribute('position', P).setIndex(I.filter((_, i) => aBone.getX(I[i - i % 3]) === b));
    for (const g of [BODY[0][name], BODY[1][name], small]) assert.equal(toes(g), 5, name);
  }
});

test('his soles are closed: everybody sees them when he lies there', () => {
  for (const g of BODY) for (const name of ['footL', 'footR']) {
    const P = g[name].attributes.position, I = g[name].index.array, key = i => [P.getX(i), P.getY(i), P.getZ(i)].map(v => v.toFixed(4)).join(), edges = new Map();
    for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const a = key(I[t + k]), b = key(I[t + (k + 1) % 3]); if (a !== b) { const e = a < b ? `${a}|${b}` : `${b}|${a}`; edges.set(e, (edges.get(e) ?? 0) + (a < b ? 1 : -1)); } }
    const open = [...edges.values()].filter(n => n).length; assert.ok(open <= 20, `${name}: ${open} open edges`);
  }
});
