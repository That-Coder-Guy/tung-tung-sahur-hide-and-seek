// Where the light comes from: plans every lamp of a level (used by the light bake) and models the fixtures.
import { CELL, GRID, WALL_H, STRUCT, FLOOR, PROPS, rng } from '../shared/constants.js';
import { LAYER } from './world-textures.js';
import { rgb } from './world-geo.js';
import { outerSide } from './world-house.js';

const N = GRID;
const WARM = [1, 0.71, 0.42], CANDLE = [1, 0.6, 0.28];
const ROOM_LIGHT = { living: [WARM, 5.2], kitchen: [[1, 0.8, 0.54], 5.4], bedroom: [[1, 0.67, 0.46], 4.6], bathroom: [[0.92, 0.92, 0.78], 4.8], hall: [WARM, 4.6], study: [[1, 0.72, 0.42], 4.8], shed: [CANDLE, 3.8] };
export const FANOUS = ['#ff5f4a', '#ffb52e', '#38c9a4', '#4aa3ff', '#d06bff'];

/** Ceiling lamp positions: keep adding the spot that lights most still-dark cells, so L-shaped rooms get lamps in every arm. */
function pendantSpots(level, room) {
  const tall = level.props.filter(p => PROPS[p.type].h > 1.5), inRoom = (x, z) => level.roomId[Math.floor(x / CELL) + Math.floor(z / CELL) * N] === room.id, cells = [];
  for (let i = 0; i < N * N; i++) if (level.roomId[i] === room.id) cells.push({ x: (i % N + 0.5) * CELL, z: (((i / N) | 0) + 0.5) * CELL });
  for (const c of cells) for (c.depth = 0; c.depth < 5 && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => inRoom(c.x + a * (c.depth + 1) * CELL, c.z + b * (c.depth + 1) * CELL)); c.depth++);
  const reaches = (a, b) => {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d > 4.2) return false;
    for (let t = CELL; t < d; t += CELL) if (!inRoom(a.x + (b.x - a.x) * t / d, a.z + (b.z - a.z) * t / d)) return false;
    return true;
  };
  const spots = cells.filter(c => !tall.some(p => Math.hypot(p.x - c.x, p.z - c.z) < 1.1)), out = [];
  let dark = cells;
  while (out.length < 6 && dark.length > cells.length * 0.12) {
    let best = null, score = 0;
    for (const s of spots) {
      const lit = dark.filter(c => reaches(s, c)), v = lit.length + s.depth * 3 - lit.reduce((sum, c) => sum + Math.hypot(c.x - s.x, c.z - s.z), 0) / (lit.length || 1) * 4;
      if (lit.length && v > score) { score = v; best = s; }
    }
    if (!best) break;
    out.push([best.x, best.z]); dark = dark.filter(c => !reaches(best, c));
  }
  return out;
}

export function planLamps(level, survey, damage) {
  const lamps = [], add = (kind, x, y, z, color, power, range, extra) => lamps.push({ kind, x, y, z, color, power, range, tag: 0, ...extra });
  const cellOf = (x, z) => Math.floor(x / CELL) + Math.floor(z / CELL) * N;
  for (const room of level.rooms) {
    const [color, power] = ROOM_LIGHT[room.kind] ?? ROOM_LIGHT.hall, spots = pendantSpots(level, room);
    for (const [x, z] of spots) add('pendant', x, 2.28, z, color, power * (spots.length > 1 ? 0.8 : 1), 8.5, { room: room.kind, tag: damage.tag(damage.roofAt[cellOf(x, z)]) });
  }
  for (const d of level.doors) {
    const out = d.exterior ? outerSide(survey, d) : 0;
    if (!out) continue;
    const off = out * 0.42, side = d.w / 2 + 0.42;
    const [wx, wz] = d.axis === 'x' ? [d.x + side, d.z] : [d.x, d.z + side];
    add('sconce', d.axis === 'x' ? wx : wx + off, 1.95, d.axis === 'x' ? wz + off : wz, CANDLE, 3.4, 8, { axis: d.axis, out, tag: damage.tag(damage.at[cellOf(wx, wz)]) });
  }
  for (const p of level.props) {
    const tag = damage.tag(damage.prop[p.id]);
    if (p.type === 'lamp') add('post', p.x, 2.7, p.z, [1, 0.62, 0.3], 4.6, 11, { tag });
    if (p.type === 'tv') add('tv', p.x, 1, p.z, [0.3, 0.55, 1], 1.1, 4, { tag });
  }
  for (const s of patioStrings(level, survey)) {
    const n = Math.max(1, Math.round(s.length / 2.6));
    for (let i = 0; i < n; i++) { const p = s.point((i + 0.5) / n); add('string', p[0], p[1], p[2], CANDLE, 1.5, 6); }
  }
  for (const f of fenceLanterns(level)) add('fence', f.x, 1.95, f.z, rgb(f.color).map((v, i) => v * 0.55 + WARM[i] * 0.45), 2.6, 7, { hex: f.color, dx: f.dx, dz: f.dz });
  return lamps;
}

/** Ramadan lanterns on the inside of the boundary fence, roughly every 9 m. */
function fenceLanterns(level) {
  const out = [], M = N - 1;
  let c = level.seed & 3;
  for (const [dx, dz] of [[0, 1], [-1, 0], [0, -1], [1, 0]]) for (let k = 9; k < N - 6; k += 18) {
    const x = dx ? (dx > 0 ? 0 : M) : k, z = dz ? (dz > 0 ? 0 : M) : k;
    if (level.struct[x + z * N] !== STRUCT.FENCE || Math.hypot(x * CELL - level.seekerSpawn.x, z * CELL - level.seekerSpawn.z) < 4) continue;
    out.push({ x: (x + 0.5 + dx * 0.62) * CELL, z: (z + 0.5 + dz * 0.62) * CELL, dx, dz, color: FANOUS[c++ % FANOUS.length] });
  }
  return out;
}

/** Light strings over each patio, around and across the largest rectangle that fits it. [{ a, b, length, point(t) }] */
export function patioStrings(level, survey) {
  const free = Uint8Array.from(level.floor, (f, i) => (f === FLOOR.PATIO && survey.comp[i] < 0 && level.struct[i] === STRUCT.OPEN ? 1 : 0)), out = [];
  for (let patio = 0; patio < 3; patio++) {
    let best = { area: 15 };
    const run = new Uint8Array(N * N);             // free cells in a row up to and including this one
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const i = x + z * N;
      run[i] = free[i] ? (x ? run[i - 1] : 0) + 1 : 0;
      for (let w = run[i], h = 1; w && z - h + 1 >= 0; h++) {
        w = Math.min(w, run[i - (h - 1) * N]);
        if (w > 3 && h > 3 && w * h > best.area) best = { area: w * h, x0: x - w + 1, x1: x, z0: z - h + 1, z1: z };
      }
    }
    if (best.x0 === undefined) break;
    const { x0, x1, z0, z1 } = best;
    for (let z = z0; z <= z1; z++) free.fill(0, x0 + z * N, x1 + 1 + z * N);
    const X0 = x0 * CELL + 0.1, X1 = (x1 + 1) * CELL - 0.1, Z0 = z0 * CELL + 0.1, Z1 = (z1 + 1) * CELL - 0.1, y = 2.55;
    const P = [[X0, y, Z0], [X1, y, Z0], [X1, y, Z1], [X0, y, Z1]];
    for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2]]) {
      const A = P[a], B = P[b], length = Math.hypot(B[0] - A[0], B[2] - A[2]), sag = Math.min(0.32, length * 0.06);
      out.push({ a: A, b: B, length, point: t => [A[0] + (B[0] - A[0]) * t, y - sag * 4 * t * (1 - t), A[2] + (B[2] - A[2]) * t] });
    }
  }
  return out;
}

/** Model all fixtures. halo(x, y, z, size, color) adds an additive glow. */
export function buildLamps(g, glow, halo, level, survey, damage, lamps) {
  const rnd = rng(level.seed + 5), hot = (c, k) => c.map(v => v * k);
  for (const l of lamps) {
    damage.use(l.tag);
    if (l.kind === 'pendant') pendant(g, glow, l, hot(l.color, 2.6));
    if (l.kind === 'sconce') {
      const [wx, wz] = l.axis === 'x' ? [0, -l.out] : [-l.out, 0];
      g.paint('#3b3240'); g.box(l.x + wx * 0.16, 1.78, l.z + wz * 0.16, 0.1, 0.3, 0.1, 0);
      g.tube([[l.x + wx * 0.12, 2.06, l.z + wz * 0.12], [l.x + wx * 0.06, 2.17, l.z + wz * 0.06], [l.x, 2.17, l.z]], 0.014, 5);
      fanous(g, glow, l.x, 1.78, l.z, '#ffb52e', 0.8);
    }
    if (l.kind === 'fence') {
      g.paint('#3b3240'); g.box(l.x - l.dx * 0.12, 2.2, l.z - l.dz * 0.12, l.dx ? 0.34 : 0.03, 0.03, l.dz ? 0.34 : 0.03, 0);
      fanous(g, glow, l.x, 1.76, l.z, l.hex, 0.85);
    }
    if (l.kind !== 'tv') {
      const size = { pendant: 0.9, sconce: 1.5, post: 2.3, string: 0, fence: 1.3 }[l.kind];
      if (size) halo(l.x, l.kind === 'pendant' ? l.y - 0.02 : l.y, l.z, size, hot(l.color, l.kind === 'pendant' ? 0.16 : 0.42));
    }
  }
  damage.use(0);
  for (const s of patioStrings(level, survey)) {
    const n = Math.max(4, Math.round(s.length / (g.simple ? 0.55 : 0.42))), pts = [];
    for (let i = 0; i <= n; i++) pts.push(s.point(i / n));
    g.paint('#2c2433'); g.tube(pts, 0.008, 3);
    pts.slice(1, -1).forEach((p, i) => {
      if (i % 5 === 2) { fanous(g, glow, p[0], p[1] - 0.36, p[2], FANOUS[Math.floor(rnd() * FANOUS.length)], 0.72); halo(p[0], p[1] - 0.18, p[2], 0.9, [0.26, 0.15, 0.07]); return; }
      if (!g.simple) { g.paint('#2c2433'); g.box(p[0], p[1] - 0.05, p[2], 0.03, 0.04, 0.03, 0, 'tb'); }
      glow.paint([2.6, 1.55, 0.62]); glow.ball(p[0], p[1] - 0.085, p[2], 0.036, 0.045, 0.036, 6, 5);
    });
    const c = s.a, dx = Math.sign(s.b[0] - c[0]), dz = Math.sign(s.b[2] - c[2]);
    if (dx === 0 || dz === 0) {                    // one post per corner, skipped for the diagonal
      g.paint('#7a4f37', LAYER.GRAIN); g.cyl(c[0], 0, c[2], 0.05, 0.04, 2.6, 8);
      g.paint('#e8a93a'); g.ball(c[0], 2.64, c[2], 0.06, 0.06, 0.06, 8);
    }
  }
}
function pendant(g, glow, l, hot) {
  g.paint('#3b3240'); g.tube([[l.x, WALL_H, l.z], [l.x, l.y + 0.2, l.z]], 0.01, 4); g.cyl(l.x, WALL_H - 0.04, l.z, 0.07, 0.05, 0.04, 10);
  if (l.room === 'shed') { g.cyl(l.x, l.y + 0.08, l.z, 0.04, 0.035, 0.12, 8); }
  else {
    const color = { living: '#e4573d', kitchen: '#48b59c', bedroom: '#fff0d2', bathroom: '#dff2f2', hall: '#f0a63c', study: '#2f7d5b' }[l.room] ?? '#e4573d';
    const round = l.room === 'bedroom' || l.room === 'bathroom';
    if (round) { glow.paint(hot.map((v, i) => v * [0.62, 0.66, 0.78][i])); glow.ball(l.x, l.y + 0.06, l.z, 0.19, 0.15, 0.19, 14); g.paint('#d9a54a'); g.cyl(l.x, l.y + 0.18, l.z, 0.06, 0.04, 0.05, 10); return; }
    g.paint(color); g.lathe(l.x, l.y, l.z, [[0.27, 0], [0.255, 0.05], [0.17, 0.14], [0.06, 0.2], [0.03, 0.24]], 18);
    g.paint('#fff0d2'); g.lathe(l.x, l.y, l.z, [[0.27, 0], [0.245, 0.045], [0.16, 0.13], [0.05, 0.19]], 18, { flip: true });
  }
  glow.paint(hot); glow.ball(l.x, l.y + 0.045, l.z, 0.07, 0.075, 0.07, 10);
}
/** Little six-sided glass lantern, y = bottom, about 0.36 m tall at scale 1. */
export function fanous(g, glow, x, y, z, color, s = 1) {
  const c = rgb(color);
  g.paint('#c9923a');
  g.lathe(x, y, z, [[0.07, 0], [0.09, 0.03], [0.075, 0.05]].map(p => p.map(v => v * s)), 6, { capStart: true, capEnd: true });
  g.lathe(x, y + 0.24 * s, z, (g.simple ? [[0.115, 0], [0.05, 0.08], [0.004, 0.16]] : [[0.115, 0], [0.1, 0.03], [0.05, 0.08], [0.02, 0.1], [0.022, 0.13], [0.004, 0.16]]).map(p => p.map(v => v * s)), 6, { capStart: true });
  glow.paint([c[0] * 1.5 + 0.35, c[1] * 1.5 + 0.2, c[2] * 1.5 + 0.06]);
  glow.lathe(x, y + 0.05 * s, z, [[0.075, 0], [0.105, 0.19]].map(p => p.map(v => v * s)), 6);
  g.paint('#8a5f2a');
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, X = Math.cos(a) * s, Z = Math.sin(a) * s; g.tube([[x + X * 0.078, y + 0.05 * s, z + Z * 0.078], [x + X * 0.109, y + 0.24 * s, z + Z * 0.109]], 0.006 * s, 3); }
}
