// The eyes of the hiding places (render/eyes.js): two for every place, on nothing else, and gone with a smashed one.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { buildWorld } from '../public/js/render/world.js';
import { generateLevel } from '../public/js/shared/level.js';
import { DAMAGE } from '../public/js/shared/constants.js';
import { getBreakables } from '../public/js/shared/breakables.js';
import { SPOT_EYES } from '../public/js/render/props-spots.js';

test('every hiding place has two eyes that sit on it and vanish with it', () => {
  for (const quality of ['high', 'low']) {
    const level = generateLevel(1), w = buildWorld(THREE, level, quality), all = [], m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3();
    w.group.traverse(o => { if (o.isInstancedMesh && o.geometry.attributes.aMood) all.push(o); });
    assert.equal(all.length, 1, 'one draw call'); const eyes = all[0], at = eyes.geometry.attributes.aAt;
    assert.equal(eyes.count, level.spots.length * 2);
    const size = i => { eyes.getMatrixAt(i, m); return s.setFromMatrixScale(m).x; };
    w.update(1 / 60, 0, { focus: { x: 20, y: 0, z: 20 } });
    for (let i = 0; i < eyes.count; i++) {
      eyes.getMatrixAt(i, m); p.set(at.getX(i), at.getY(i), at.getZ(i)).applyMatrix4(m);
      assert.ok(size(i) > 0.9 && level.spots.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 1.4), `eye ${i}`);
    }
    // somebody hides: only the door moves, nothing about the eyes is told
    const before = JSON.stringify(eyes.material.uniforms.uLook.value); w.spotOpen(level.spots[0].id, false); w.update(1 / 60, 0, {}); assert.equal(JSON.stringify(eyes.material.uniforms.uLook.value), before);
    const pieces = getBreakables(level), damage = new Uint8Array(pieces.length), props = pieces.filter(q => q.kind === 'prop');
    for (const q of props) damage[q.id] = DAMAGE.BROKEN;
    w.setDamage(damage); w.update(1 / 60, 0, {});
    let gone = 0; for (let i = 0; i < eyes.count; i++) if (size(i) < 0.01) gone++;
    assert.equal(gone, props.filter(q => level.props[q.prop]?.spot >= 0).length * 2);
    w.setDamage(new Uint8Array(pieces.length)); w.update(1 / 60, 0, {});
    for (let i = 0; i < eyes.count; i++) assert.ok(size(i) > 0.9);
    w.dispose();
  }
  assert.deepEqual(Object.keys(SPOT_EYES).sort(), ['bathtub', 'bed', 'bin', 'bush', 'doghouse', 'laundry', 'wardrobe']);
});
