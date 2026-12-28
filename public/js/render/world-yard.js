// Everything outside: blended grass and path, grass tufts, pond, boundary fence with a gate, clipped hedges.
import * as THREE from '../../vendor/three.module.min.js';
import { CELL, GRID, WORLD, FLOOR, STRUCT, FENCE_H, HEDGE_H, PROPS } from '../shared/constants.js';
import { LAYER } from './world-textures.js';
import { rgb, Geo, STRIDE } from './world-geo.js';
import { slab, greedy } from './world-house.js';

const N = GRID, S = STRUCT;
export const WATER_Y = 0.13;

/**
 * Ground surface as { lawn, path }: two geometries over the same vertices, so that the shader that blends grass and path runs only
 * where there is a path. The sway channel of the path carries that blend (see the GROUND shader branch).
 */
export function buildGround(level, survey) {
  const g = new Geo(16384), { floor } = level, A = [], grass = rgb('#6f9f55'), dry = rgb('#98a657'), mud = rgb('#4a5a48');
  const isAt = (x, z, kind) => x >= 0 && z >= 0 && x < N && z < N && floor[x + z * N] === kind;
  for (let z = 0; z <= N; z++) for (let x = 0; x <= N; x++) {
    let path = 0, wet = 0;
    for (const [a, b] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) { path += isAt(x + a, z + b, FLOOR.PATH) / 4; wet += isAt(x + a, z + b, FLOOR.WATER) / 4; }
    const k = 0.5 + 0.28 * Math.sin(x * 0.21 + Math.cos(z * 0.17) * 2) + 0.22 * Math.sin(z * 0.33 + x * 0.09), lush = grass.map((v, i) => v + (dry[i] - v) * k * 0.55);
    g.paint(lush.map((v, i) => v + (mud[i] - v) * wet), LAYER.GRASS, path);
    A.push(g.vert(x * CELL, 0, z * CELL, 0, 1, 0, x * CELL, -z * CELL));
  }
  // open lawn needs only one square per 2 m; next to finer ground it is a fan that takes in the vertices along that edge
  const B = 4, M = N / B, plain = new Uint8Array(M * M).fill(1), at = (x, z) => A[x + z * (N + 1)];
  for (let i = 0; i < N * N; i++) {
    const x = i % N, z = (i / N) | 0;
    if (survey.comp[i] >= 0 || floor[i] !== FLOOR.GRASS) for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (x + a >= 0 && z + b >= 0 && x + a < N && z + b < N) plain[Math.floor((x + a) / B) + Math.floor((z + b) / B) * M] = 0;
  }
  for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) if (plain[x + z * M]) {
    const ring = [], fine = (a, b) => x + a >= 0 && z + b >= 0 && x + a < M && z + b < M && !plain[x + a + (z + b) * M];
    for (const [ox, oz, dx, dz, a, b] of [[0, 0, 0, 1, -1, 0], [0, B, 1, 0, 0, 1], [B, B, 0, -1, 1, 0], [B, 0, -1, 0, 0, -1]]) for (let k = 0; k < (fine(a, b) ? B : 1); k++) ring.push(at(x * B + ox + dx * k, z * B + oz + dz * k));
    if (ring.length === 4) { g.tri(ring[0], ring[1], ring[2]); g.tri(ring[0], ring[2], ring[3]); } else ring.forEach((v, i) => g.tri(at(x * B + B / 2, z * B + B / 2), v, ring[(i + 1) % ring.length]));
  }
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const i = x + z * N;
    if (survey.comp[i] >= 0 || floor[i] === FLOOR.PATIO || plain[Math.floor(x / B) + Math.floor(z / B) * M]) continue;
    g.tri(at(x, z), at(x, z + 1), at(x + 1, z + 1)); g.tri(at(x, z), at(x + 1, z + 1), at(x + 1, z));
  }
  // meadow beyond the fence, fading into the fog
  g.paint(grass.map(v => v * 0.8), LAYER.GRASS, 0);
  const W = WORLD, R = 90;
  for (const [x0, z0, x1, z1] of [[-R, -R, W + R, 0], [-R, W, W + R, W + R], [-R, 0, 0, W], [W, 0, W + R, W]]) slab(g, x0, z0, x1, z1, 0);
  const buf = g.buffer(), lawn = [], path = [], blend = i => g.v[i * STRIDE + 12];
  for (let t = 0; t < g.ni; t += 3) { const tri = g.idx.subarray(t, t + 3); (tri.some(blend) ? path : lawn).push(...tri); }
  return { lawn: g.geometry(buf, lawn), path: path.length ? g.geometry(buf, path) : null };
}

const PLOT = 20;                 // cells per side of one culled chunk of grass
/**
 * Tufts on open grass, denser along edges, as one instanced mesh per 10 m plot. Every tuft shrinks away at its own
 * distance (aFar), and the tufts of a plot are sorted by it, so setting the instance count drops exactly the hidden ones.
 * Returns { meshes, update(cameraPosition, detail) }.
 */
export function buildGrass(level, survey, material, quality, rnd) {
  const { struct, floor } = level, high = quality === 'high', plots = new Map(), perCell = high ? 1.6 : 0.75, reach = high ? 34 : 24, block = new Uint8Array(N * N);
  for (const p of level.props) {
    const k = PROPS[p.type], half = (k.trunk ?? Math.max(k.w, k.d)) / 2;
    if (p.type === 'bush' || p.type === 'flowers') continue;
    for (let z = Math.floor((p.z - half) / CELL); z < Math.ceil((p.z + half) / CELL); z++) for (let x = Math.floor((p.x - half) / CELL); x < Math.ceil((p.x + half) / CELL); x++) {
      const w = p.rot & 1 ? k.d : k.w, d = p.rot & 1 ? k.w : k.d;
      if (Math.abs((x + 0.5) * CELL - p.x) < (k.trunk ?? w) / 2 && Math.abs((z + 0.5) * CELL - p.z) < (k.trunk ?? d) / 2) block[x + z * N] = 1;
    }
  }
  const open = (x, z) => x >= 0 && z >= 0 && x < N && z < N && struct[x + z * N] === S.OPEN && survey.comp[x + z * N] < 0 && floor[x + z * N] === FLOOR.GRASS;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!open(x, z) || block[x + z * N] || level.doors.some(d => d.exterior && Math.hypot((x + 0.5) * CELL - d.x, (z + 0.5) * CELL - d.z) < 1.1)) continue;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => !open(x + a, z + b)).length;
    const clump = 0.5 + 0.5 * Math.sin(x * 0.7 + Math.sin(z * 0.5) * 2) * Math.cos(z * 0.6 - x * 0.2);
    const key = Math.floor(x / PLOT) + Math.floor(z / PLOT) * 100;
    if (!plots.has(key)) plots.set(key, []);
    for (let n = perCell * (0.35 + clump * 0.9 + edge * 0.8); n > rnd(); n--) plots.get(key).push([(x + rnd()) * CELL, (z + rnd()) * CELL, 0.5 + clump * 0.3 + edge * 0.2 + rnd() * 0.4]);
  }
  const g = new Geo(64), blades = high ? 4 : 3;
  for (let i = 0; i < blades; i++) {              // unit tuft: bent blades, dark root to light tip, lit as if facing up
    const a = i / blades * Math.PI * 2 + 0.4, r = 0.05, lean = 0.1 + (i % 2) * 0.07, h = 0.24 - (i % 3) * 0.05, w = 0.018;
    const c = Math.cos(a), s = Math.sin(a), X = c * r, Z = s * r, at = (t, side, y, sway, col) => { g.paint(col, LAYER.FLAT, sway); return g.vert(X + c * lean * t + -s * w * side, y, Z + s * lean * t + c * w * side, c * 0.25, 1, s * 0.25, 0, 0); };
    const lo = [0.42, 0.5, 0.4], mid = [0.86, 0.95, 0.8], hi = [1.35, 1.35, 1.05];
    const foot = high ? [at(0, 1, 0, 0, lo), at(0, -1, 0, 0, lo)] : [at(0, 0, 0, 0, lo)], bend = [1, -1].map(side => at(0.35, side * 0.9, h * 0.58, 0.02, mid)), tip = at(1, 0, h, 0.05, hi);
    if (high) g.tri(foot[0], foot[1], bend[0]);
    g.tri(foot.at(-1), bend[1], bend[0]); g.tri(bend[0], bend[1], tip);
  }
  const tuft = g.build(), green = rgb('#7fb35c'), straw = rgb('#b9b45e');
  const patches = [...plots.entries()].filter(([, spots]) => spots.length).map(([key, spots]) => {
    const count = spots.length, geometry = tuft.clone(), mesh = new THREE.InstancedMesh(geometry, material, count), m = mesh.instanceMatrix.array, col = new Float32Array(count * 3), far = new Float32Array(count);
    spots.forEach(([x, z, s], i) => {
      const a = rnd() * 6.283, c = Math.cos(a) * s, q = Math.sin(a) * s, o = i * 16, k = rnd() ** 2 * 0.7, v = 0.8 + rnd() * 0.35;
      m[o] = c; m[o + 2] = -q; m[o + 5] = s; m[o + 8] = q; m[o + 10] = c; m[o + 12] = x; m[o + 14] = z; m[o + 15] = 1;
      for (let j = 0; j < 3; j++) col[i * 3 + j] = (green[j] + (straw[j] - green[j]) * k) * v;
      far[i] = reach * (1 - 0.75 * Math.sqrt(i / count));
    });
    mesh.instanceColor = new THREE.InstancedBufferAttribute(col, 3);
    geometry.setAttribute('aFar', new THREE.InstancedBufferAttribute(far, 1));
    const x0 = key % 100 * PLOT * CELL, z0 = Math.floor(key / 100) * PLOT * CELL, half = PLOT * CELL / 2;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + half, 0.1, z0 + half), half * 1.45);
    return { mesh, x: x0 + half, z: z0 + half, half, count };
  });
  return {
    meshes: patches.map(p => p.mesh),
    update(cam, detail) {
      for (const p of patches) {
        const d = Math.hypot(Math.max(0, Math.abs(cam.x - p.x) - p.half), cam.y, Math.max(0, Math.abs(cam.z - p.z) - p.half));
        p.mesh.count = Math.ceil(p.count * Math.min(detail, Math.max(0, (1 - d / reach) / 0.75) ** 2, 1));
        p.mesh.visible = p.mesh.count > 0;
      }
    },
  };
}

/** Water sheet geometry (or null) plus the stones, reeds and lilies around it. */
export function buildPond(g, level, rnd) {
  const { floor } = level, water = new Geo(256), wet = (x, z) => x >= 0 && z >= 0 && x < N && z < N && floor[x + z * N] === FLOOR.WATER;
  water.paint('#ffffff');
  greedy(i => (floor[i] === FLOOR.WATER ? 1 : null), (x0, z0, x1, z1) => slab(water, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, WATER_Y));
  if (!water.n) return null;
  const stone = (x, z, r) => { g.paint(['#8f94a3', '#a39c98', '#7d8794', '#b3aba0'][Math.floor(rnd() * 4)], LAYER.CONCRETE); g.at(x, 0.03, z, { ry: rnd() * 6 }, () => g.ball(0, 0, 0, r * (1 + rnd() * 0.4), r * (0.7 + rnd() * 0.35), r, 7)); };
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!wet(x, z)) continue;
    const X = x * CELL, Z = z * CELL;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!wet(x + dx, z + dz)) for (const t of [0.12, 0.38]) {
      stone(X + (dx ? (dx > 0 ? CELL : 0) : t) + (rnd() - 0.5) * 0.08, Z + (dz ? (dz > 0 ? CELL : 0) : t) + (rnd() - 0.5) * 0.08, 0.17 + rnd() * 0.07);
    }
    const deep = wet(x + 1, z) && wet(x - 1, z) && wet(x, z + 1) && wet(x, z - 1), r = rnd();
    if (deep && r < 0.3) {
      const px = X + 0.25, pz = Z + 0.25, a = rnd() * 6;
      g.paint('#5fa860'); const c = g.vert(px, WATER_Y + 0.012, pz, 0, 1, 0, 0, 0), v = [];
      for (let k = 0; k <= 9; k++) { const q = a + 0.35 + k / 9 * 5.6; v.push(g.vert(px + Math.cos(q) * 0.2, WATER_Y + 0.02, pz + Math.sin(q) * 0.2, 0, 1, 0, 0, 0)); }
      for (let k = 0; k < 9; k++) g.tri(c, v[k + 1], v[k]);
      if (r < 0.12) { g.paint('#ffb3cf'); for (let k = 0; k < 6; k++) g.leaf(px, WATER_Y + 0.02, pz, Math.cos(k) * 0.4, 1, Math.sin(k) * 0.4, 0.13, () => k / 6); g.paint('#ffd86b'); g.ball(px, WATER_Y + 0.05, pz, 0.03, 0.03, 0.03, 6); }
    } else if (!deep && r < 0.35) for (let k = 0; k < 5; k++) {
      const px = X + 0.1 + rnd() * 0.3, pz = Z + 0.1 + rnd() * 0.3, h = 0.6 + rnd() * 0.5;
      g.paint('#6fa85a', LAYER.FLAT, 0.04); g.tube([[px, 0, pz], [px + 0.03, h * 0.6, pz], [px + 0.08, h, pz + 0.03]], [0.016, 0.012, 0.004], 4);
      if (k < 2) { g.paint('#8a5a3a', LAYER.FLAT, 0.04); g.tube([[px, h * 0.8, pz + 0.02], [px + 0.02, h * 1.05, pz + 0.02]], 0.03, 6); }
    }
  }
  return water.build();
}

/**
 * Picket fence. Boundary cells get their boards near the inner face so nothing can be hidden behind them; nobody ever
 * sees those from outside, so they have no backs.
 */
export function buildFence(g, level, rnd) {
  const { struct } = level, is = (x, z) => x >= 0 && z >= 0 && x < N && z < N && struct[x + z * N] === S.FENCE;
  const wood = ['#94735b', '#8a6a55', '#9c7a60', '#8f7159'], gate = gatePlace(level), gone = (x, z) => gate && Math.hypot((x + 0.5) * CELL - gate.x, (z + 0.5) * CELL - gate.z) < 1.3;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!is(x, z)) continue;
    const alongX = is(x - 1, z) || is(x + 1, z), alongZ = is(x, z - 1) || is(x, z + 1), X = (x + 0.5) * CELL, Z = (z + 0.5) * CELL;
    const ox = x === 0 ? 0.12 : x === N - 1 ? -0.12 : 0, oz = z === 0 ? 0.12 : z === N - 1 ? -0.12 : 0;
    if (gone(x, z)) continue;
    const corner = alongX && alongZ || !(alongX || alongZ);
    if (corner || (x + z) % 5 === 0) {
      g.paint('#765844', LAYER.GRAIN); g.box(X + ox, 0, Z + oz, 0.17, FENCE_H + 0.12, 0.17, 0, 'bt');
      g.paint('#e0b080'); g.box(X + ox, FENCE_H + 0.1, Z + oz, 0.23, 0.06, 0.23, 0); g.ball(X + ox, FENCE_H + 0.2, Z + oz, 0.07, 0.07, 0.07, 8);
    }
    for (const dir of [alongX && 'x', alongZ && 'z']) if (dir) {
      const inner = dir === 'x' ? oz || 0.01 : ox || 0.01, s = Math.sign(inner), open = Math.abs(inner) < 0.1, along = dir === 'x' ? x : z;
      g.at(X + (dir === 'x' ? 0 : ox), 0, Z + (dir === 'x' ? oz : 0), { ry: dir === 'x' ? (s > 0 ? 0 : Math.PI) : (s > 0 ? Math.PI / 2 : -Math.PI / 2) }, () => {
        for (const t of [-0.125, 0.125]) {
          const h = FENCE_H - 0.06 + rnd() * 0.08, w = g.simple ? 0.238 : 0.215;
          const u = rnd(), y = h - 0.062, side = [[t - w / 2, 0.06], [t + w / 2, 0.06], [t + w / 2, y], [t, y + 0.11], [t - w / 2, y]];       // outline, pointed at the top
          g.paint(wood[Math.floor(rnd() * 4)], LAYER.GRAIN);
          for (const nz of open ? [1, -1] : [1]) {
            const v = side.map(p => g.vert(p[0], p[1], nz > 0 ? 0.0375 : 0.0025, 0, 0, nz, p[0] + u, p[1]));
            for (let k = 1; k < 4; k++) g.tri(v[0], v[nz > 0 ? k : k + 1], v[nz > 0 ? k + 1 : k]);
          }
          if (!g.simple) for (const k of [1, 2, 3, 4]) { const [p, q] = [side[k], side[(k + 1) % 5]]; g.quad([...p, 0.0375], [...p, 0.0025], [...q, 0.0025], [...q, 0.0375]); }
        }
        // rails are nailed on in lengths of up to 2 m
        const next = k => { const at = dir === 'x' ? [k, z] : [x, k]; return is(...at) && !gone(...at); }, run = 4, first = along % run === 0 || !next(along - 1);
        let len = 1;
        while ((along + len) % run && next(along + len)) len++;
        const flip = (dir === 'x') === (s > 0) ? 1 : -1;
        g.paint('#765844', LAYER.GRAIN); if (first) for (const y of [0.42, 1.45]) g.box(flip * (len - 1) * CELL / 2, y, 0.06, len * CELL, 0.1, 0.045, 0, open ? '' : 'f');
      });
    }
  }
  if (gate) buildGate(g, gate);
}
/** The gate sits in the boundary fence at the point closest to where Sahur starts. */
function gatePlace(level) {
  const { x, z } = level.seekerSpawn, W = WORLD, c = CELL / 2, clampT = t => Math.max(2, Math.min(W - 2, t));
  const sides = [{ d: x, x: c, z: clampT(z), nx: 1, nz: 0 }, { d: W - x, x: W - c, z: clampT(z), nx: -1, nz: 0 }, { d: z, x: clampT(x), z: c, nx: 0, nz: 1 }, { d: W - z, x: clampT(x), z: W - c, nx: 0, nz: -1 }];
  const best = sides.sort((a, b) => a.d - b.d)[0];
  return level.struct[Math.floor(best.x / CELL) + Math.floor(best.z / CELL) * N] === S.FENCE ? best : null;
}
function buildGate(g, p) {
  g.at(p.x + p.nx * 0.05, 0, p.z + p.nz * 0.05, { ry: Math.atan2(p.nx, p.nz) }, () => {       // local +z = into the yard
    g.paint('#8f8797', LAYER.BRICK);
    for (const s of [-1, 1]) {
      g.paint('#a98f86', LAYER.BRICK); g.box(s * 1.35, 0, 0, 0.42, 2.45, 0.42, 0.03, 'bt');
      g.paint('#e6cfae'); g.box(s * 1.35, 2.43, 0, 0.54, 0.1, 0.54, 0.02); g.ball(s * 1.35, 2.66, 0, 0.16, 0.16, 0.16, 12);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
      const x = s * (0.12 + i * 0.235), h = 1.9 + Math.cos((0.12 + i * 0.235) * 1.2) * 0.32;
      g.paint(i % 2 ? '#2f7d78' : '#37908a', LAYER.GRAIN); g.box(x, 0.08, 0, 0.225, h, 0.05, 0.012);
    }
    g.paint('#235e5c', LAYER.GRAIN); for (const s of [-1, 1]) for (const y of [0.4, 1.5]) g.box(s * 0.59, y, 0.04, 1.12, 0.12, 0.04, 0.01);
    g.paint('#e8a93a'); for (const s of [-1, 1]) g.ball(s * 0.12, 1.05, 0.07, 0.045, 0.045, 0.045, 8);
    const arch = []; for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI; arch.push([Math.cos(a) * 1.35, 2.55 + Math.sin(a) * 0.62, 0]); }
    g.paint('#c9923a'); g.tube(arch, 0.045, 7);
    crescent(g, 0, 3.42, 0, 0.24);
  });
}
/** Gold crescent with a star, facing +-z. */
export function crescent(g, x, y, z, r) {
  const pts = [], rad = [];
  for (let i = 0; i <= 14; i++) { const a = -2.4 + i / 14 * 4.8 + Math.PI; pts.push([x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, z]); rad.push(0.012 + 0.2 * r * Math.sin(i / 14 * Math.PI)); }
  g.paint('#f0b840'); g.tube(pts, rad, 6); g.ball(x + r * 0.35, y, z, r * 0.2, r * 0.2, r * 0.12, 5);
}

/** Clipped hedges: displaced leafy faces that share their corner positions, so there are no gaps. */
const LO = rgb('#2f6b3f'), HI = rgb('#74b556'), shade = f => LO.map((c, k) => c + (HI[k] - c) * f);
const bump = (x, y, z) => Math.sin(x * 5.1 + y * 3.3) * 0.5 + Math.sin(z * 4.7 - y * 4.1 + x) * 0.5;
function place(x, y, z, nx, ny, nz) {             // soften the rim, wobble the faces
  const k = bump(x, y, z) * 0.05 - (y > HEDGE_H - 0.01 && !ny ? 0.07 : 0) + 0.02;
  return [x + nx * k, y + ny * k, z + nz * k];
}
function patch(g, o, u, v, n, nu, nv) {
  const ids = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = [0, 1, 2].map(k => o[k] + u[k] * i / nu + v[k] * j / nv), q = place(...p, ...n), b = bump(q[1] * 2, q[0], q[2]) * 0.35;
    g.paint(shade(Math.max(0, p[1] / HEDGE_H) ** 1.5 * 0.7 + (n[1] ? 0.3 : 0)), LAYER.LEAVES);
    ids.push(g.vert(...q, n[0] + b * n[2], n[1] + 0.25 + b * 0.5, n[2] + b * n[0], n[0] ? p[2] : p[0], n[1] ? p[2] : p[1]));
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = ids[j * (nu + 1) + i], b = ids[j * (nu + 1) + i + 1], c = ids[(j + 1) * (nu + 1) + i], d = ids[(j + 1) * (nu + 1) + i + 1]; g.tri(a, b, d); g.tri(a, d, c); }
}
/** Side face of hedge cell (x, z) towards (dx, dz), with loose leaves. */
export function hedgeSide(g, x, z, dx, dz, rnd) {
  const X = x * CELL, Z = z * CELL, C = CELL, H = HEDGE_H;
  const [o, u] = dx > 0 ? [[X + C, 0, Z + C], [0, 0, -C]] : dx < 0 ? [[X, 0, Z], [0, 0, C]] : dz > 0 ? [[X, 0, Z + C], [C, 0, 0]] : [[X + C, 0, Z], [-C, 0, 0]];
  patch(g, o, u, [0, H, 0], [dx, 0, dz], g.simple ? 1 : 2, g.simple ? 3 : 5);
  for (let k = 0; k < (g.simple ? 3 : 5); k++) {
    const t = rnd(), y = 0.15 + rnd() * (H - 0.15), p = place(o[0] + u[0] * t, y, o[2] + u[2] * t, dx, 0, dz);
    g.paint(shade(y / H * 0.8 + rnd() * 0.3), LAYER.FLAT, 0.02); g.leaf(...p, dx, 0.4, dz, 0.11 + rnd() * 0.06, rnd);
  }
}
export function buildHedges(g, level, damage, rnd) {
  const is = (x, z) => x >= 0 && z >= 0 && x < N && z < N && level.struct[x + z * N] === S.HEDGE;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!is(x, z)) continue;
    g.tag = damage.tag(damage.at[x + z * N]);
    patch(g, [x * CELL, HEDGE_H, (z + 1) * CELL], [CELL, 0, 0], [0, 0, -CELL], [0, 1, 0], g.simple ? 1 : 2, g.simple ? 1 : 2);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!is(x + dx, z + dz)) hedgeSide(g, x, z, dx, dz, rnd);
    for (let k = 0; k < (g.simple ? 2 : 4); k++) { g.paint(HI.map(c => c * (0.8 + rnd() * 0.4)), LAYER.FLAT, 0.025); g.leaf((x + rnd()) * CELL, HEDGE_H - 0.01, (z + rnd()) * CELL, rnd() - 0.5, 1, rnd() - 0.5, 0.11 + rnd() * 0.06, rnd); }
  }
  g.tag = 0;
}
