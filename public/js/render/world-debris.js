// Flying debris that becomes the rubble: two pools of instances (blocks and thin flakes). Every bit follows a closed-form
// arc with one small bounce and then stays where it landed, so only bits in motion cost anything.
import * as THREE from '../../vendor/three.module.min.js';
import { CELL, GRID, WALL_H, STRUCT, rng } from '../shared/constants.js';
import { LAYER } from './world-textures.js';
import { Geo } from './world-geo.js';

const G = 12, HOP = 0.34;
const WOOD = ['#c98a54', '#a8714a', '#80624c'], LEAF = ['#4f8f4a', '#74b556', '#8cc05a', '#3d7444'], CERAMIC = ['#f7f5ee', '#e4e8e8'], CLOTH = ['#fff7e8', '#e2604a', '#5d80c9', '#e9a33b'];
/** Per prop: [block colours, blocks, flake colours, flakes, plank share]. */
const PROP_DEBRIS = {
  bed: [WOOD, 9, CLOTH, 12, 0.9], wardrobe: [WOOD, 14, CLOTH, 12, 0.9], bathtub: [CERAMIC, 13, ['#a8dcec'], 6, 0], laundry: [['#d9a566', '#c48c50'], 8, CLOTH, 12, 0.6],
  sofa: [['#e2604a', '#3f9e97', '#80624c'], 11, ['#fffaf0'], 10, 0.3], armchair: [['#e2604a', '#80624c'], 7, ['#fffaf0'], 7, 0.3], table: [WOOD, 9, CERAMIC, 8, 0.9],
  counter: [['#e8d9c4', '#4fa08f', '#80624c'], 5, CERAMIC, 3, 0.5], stove: [['#f1ece2', '#33303d', '#aeb7c2'], 7, ['#33303d'], 3, 0.3], fridge: [['#8fd6c0', '#e8eeee', '#aeb7c2'], 9, ['#ffb42e', '#e2604a', '#fff4c9'], 8, 0.3],
  toilet: [CERAMIC, 8, CERAMIC, 3, 0], sink: [CERAMIC, 7, ['#bcdcea'], 5, 0], bookshelf: [WOOD, 9, ['#c4573a', '#2f7d78', '#e0a13a', '#4c69b0', '#fff5de'], 26, 0.9],
  tv: [['#c4573a', '#80624c', '#2a2430'], 8, ['#8fb6e6', '#33303d'], 8, 0.5], plant: [['#d8704a', '#5a3b2a'], 6, LEAF, 10, 0], bush: [['#5a4232'], 4, LEAF, 34, 1], bin: [['#3d8a5a', '#e9b23f', '#2a2630'], 8, ['#fff4c9', '#d79a55', '#8fd0c4'], 10, 0.3],
  doghouse: [['#f1dfbf', '#e2604a', '#80624c'], 13, ['#fff0d2'], 3, 0.9], tree: [['#8a6148', '#7a5a4a'], 14, LEAF, 60, 0.8], car: [['#e8604a', '#26304a', '#aeb7c2', '#f6ead2'], 18, ['#8fb6e6', '#c4573a'], 16, 0.3],
  bench: [['#b5703f', '#37404f'], 8, [], 0, 1], rock: [['#8d92a2', '#a39c98', '#7d8794'], 14, ['#6fa35a'], 3, 0], lamp: [['#2f3a4c'], 5, ['#ffe2a8'], 7, 0.8], crate: [['#c08a55', '#8f5f3a'], 10, ['#6fa85a'], 3, 1],
};

export function createDebris(material, { high, blocked, looks }) {
  const box = new Geo(64), leaf = new Geo(16), r0 = rng(3);
  box.paint('#ffffff', LAYER.CONCRETE); box.box(0, -0.5, 0, 1, 1, 1, 0);
  leaf.paint('#ffffff'); leaf.leaf(-0.5, 0, 0, 0, 1, 0, 1, () => r0() * 0.02); const flat = leaf.build();
  const pools = [[box.build(), high ? 2400 : 900], [flat, high ? 1900 : 600]].map(([geometry, cap], flake) => {
    const mesh = new THREE.InstancedMesh(geometry, material, cap);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = high && !flake; mesh.receiveShadow = high; mesh.visible = false;
    if (!flake) { mesh.onBeforeShadow = () => geometry.setDrawRange(12, 6); mesh.onAfterShadow = () => geometry.setDrawRange(0, Infinity); }      // the underside is shadow enough
    return { mesh, cap, next: 0, bits: new Array(cap), live: new Set() };
  });
  const group = new THREE.Group(); group.name = 'debris'; group.add(...pools.map(p => p.mesh));
  const color = new THREE.Color(), pos = new THREE.Vector3(), scale = new THREE.Vector3(), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), m = new THREE.Matrix4(), e = new THREE.Euler();

  function place(pool, i, b) {
    const t = Math.min(b.t, b.land), over = Math.min(HOP, Math.max(0, b.t - b.land)), h = over / HOP, slide = t + over * 0.3;
    pos.set(b.x + b.vx * slide, b.t < b.land ? b.y + b.vy * t - G * t * t / 2 : b.rest + 0.5 * h * (1 - h), b.z + b.vz * slide);
    q.setFromEuler(e.set(b.tilt, b.yaw, b.tilt * 0.6, 'YXZ'));
    const left = Math.max(0, b.land + HOP - b.t);
    if (left) q.multiply(spin.setFromAxisAngle(b.axis, left * b.spin));
    pool.mesh.setMatrixAt(i, m.compose(pos, q, scale.set(b.sx, b.sy, b.sz)));
  }
  /** kind 0 = block, 1 = flake; from = [x, y, z]; dir = unit push on the ground; silent = already lying there. */
  function add(kind, rnd, from, push, up, size, hex, silent) {
    const pool = pools[kind], i = pool.next; pool.next = (i + 1) % pool.cap;
    const rest = kind ? 0.03 + rnd() * 0.02 : size[1] / 2 + 0.004, land = (up + Math.sqrt(up * up + 2 * G * Math.max(0, from[1] - rest))) / G;
    let [vx, vz] = push;
    for (let k = 0; k < 4 && blocked(from[0] + vx * (land + 0.1), from[2] + vz * (land + 0.1)); k++) { vx *= 0.45; vz *= 0.45; }
    const b = { x: from[0], y: from[1], z: from[2], vx, vy: up, vz, land, rest, t: silent ? 99 : 0, sx: size[0], sy: kind ? size[0] : size[1], sz: size[2], yaw: rnd() * 6.283,
      tilt: (rnd() - 0.5) * (kind ? 0.5 : 0.24), spin: 4 + rnd() * 9, axis: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize() };
    pool.bits[i] = b; color.set(hex).multiplyScalar(0.82 + rnd() * 0.3).toArray(pool.mesh.instanceColor.array, i * 3);
    pool.mesh.count = Math.max(pool.mesh.count, i + 1); pool.mesh.visible = true; pool.mesh.instanceColor.needsUpdate = true;
    place(pool, i, b); pool.mesh.instanceMatrix.needsUpdate = true;
    if (!silent) pool.live.add(i);
  }
  const block = (rnd, plank) => (plank ? [0.3 + rnd() * 0.42, 0.03 + rnd() * 0.02, 0.07 + rnd() * 0.07] : [0.1 + rnd() * 0.17, 0.06 + rnd() * 0.08, 0.09 + rnd() * 0.12]);

  return {
    group,
    /** Burst a whole piece, or with chips = true only knock a few flakes off it. */
    burst(piece, origin, { silent = false, chips = false } = {}) {
      const rnd = rng(piece.id * 7919 + 13), { box: B, kind } = piece, pick = a => a[Math.floor(rnd() * a.length)];
      const look = kind === 'prop' ? PROP_DEBRIS[looks.propType(piece)] ?? PROP_DEBRIS.crate : looks[kind](piece), [blocks, nb, flakes, nf, planks] = look;
      const lowY = kind === 'roof' ? WALL_H : 0.1, highY = kind === 'roof' ? WALL_H + 0.7 : B.y1, amount = high ? 1 : 0.5;
      const dx = origin ? piece.x - origin.x : 0, dz = origin ? piece.z - origin.z : 0, d = Math.hypot(dx, dz), wild = d < 0.05;
      for (const [type, count, colors] of [[0, nb, blocks], [1, nf, flakes]]) for (let k = 0; k < (chips ? 3 : Math.ceil(count * amount)) && colors.length; k++) {
        const from = [B.x0 + rnd() * (B.x1 - B.x0), lowY + rnd() * (highY - lowY), B.z0 + rnd() * (B.z1 - B.z0)];
        const a = wild ? rnd() * 6.283 : Math.atan2(dz, dx) + (rnd() - 0.5) * 1.5, v = (chips ? 0.8 : kind === 'roof' ? 0.9 : silent ? 0.7 : 1.5) * (0.35 + rnd() * 1.1) * (type ? 0.8 : 1);
        const size = type ? [0.15 + rnd() * 0.13, 0, 0.2 + rnd() * 0.12] : block(rnd, rnd() < planks).map(s => (chips ? s * 0.5 : s));
        add(type, rnd, from, [Math.cos(a) * v, Math.sin(a) * v], chips ? 0.8 : (kind === 'roof' ? 1 : 2.2) * (0.3 + rnd()), size, pick(colors), silent);
      }
    },
    /**
     * One nailed-up plank comes off at `at` (its look = { len, h, color }): push = vector away from the blow breaks it into
     * pieces, null just drops it, chips = true only knocks splinters off it.
     */
    plank(id, at, axis, look, push, chips = false) {
      const rnd = rng(id * 6151 + 29), d = push && Math.hypot(push.x, push.z), hex = `#${look.color.getHexString()}`, pieces = chips ? 1 : push ? 2 : 1;
      const speed = () => (push ? (d < 0.05 ? 0 : 1 / d) : 0) * (chips ? 0.7 : 1.3 + rnd() * 1.6), off = () => (rnd() - 0.5) * look.len * 0.6, jitter = () => (rnd() - 0.5) * 0.7;
      const spot = () => { const o = off(); return [at.x + (axis === 'x' ? o : 0), Math.max(0.1, at.y + jitter() * 0.2), at.z + (axis === 'x' ? 0 : o)]; };
      const toss = () => { const v = speed(); return [(push?.x ?? 0) * v + jitter(), (push?.z ?? 0) * v + jitter()]; };
      for (let k = 0; k < pieces; k++) add(0, rnd, spot(), toss(), push ? 0.8 + rnd() * 1.8 : 0.3, [chips ? 0.16 : look.len * (push ? 0.3 + rnd() * 0.25 : 0.9), 0.035, chips ? 0.05 : look.h * (push ? 0.6 : 0.8)], hex, false);
      if (push) for (let k = 0; k < (high ? 3 : 1); k++) add(1, rnd, spot(), toss(), 1 + rnd() * 1.5, [0.05 + rnd() * 0.05, 0, 0.12 + rnd() * 0.12], '#e8c48c', false);
    },
    update(dt) {
      for (const pool of pools) {
        if (!pool.live.size) continue;
        for (const i of pool.live) { const b = pool.bits[i]; b.t += dt; place(pool, i, b); if (b.t >= b.land + HOP) pool.live.delete(i); }
        pool.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    clear() { for (const p of pools) { p.next = 0; p.mesh.count = 0; p.mesh.visible = false; p.live.clear(); } },
    dispose() { for (const p of pools) { p.mesh.geometry.dispose(); p.mesh.dispose(); } },
  };
}

/** Is there a standing wall at (x, z)? Rubble must not end up inside one. */
export const wallTest = (level, damage) => (x, z) => {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  if (cx < 1 || cz < 1 || cx >= GRID - 1 || cz >= GRID - 1) return true;
  const i = cx + cz * GRID, s = level.struct[i];
  return (s === STRUCT.WALL || s === STRUCT.WINDOW || s === STRUCT.HEDGE) && !damage.gone(i);
};
