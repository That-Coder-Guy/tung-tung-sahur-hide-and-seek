// Where the light comes from: plans every lamp of a level (used by the light bake) and models the fixtures.
import { CELL, GRID, WALL_H, STRUCT, FLOOR, PROPS, rng } from '../shared/constants.js';
import { rgb } from './world-geo.js';
import { BULBS, LOUD, WHITE, INK, ROOM_LIGHT } from './world-look.js';
import { lampHue } from './props-yard.js';
import { outerSide } from './world-house.js';

const N = GRID;
const WARM = [1, 0.78, 0.55], PORCH = [1, 0.74, 0.4];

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
    add('sconce', d.axis === 'x' ? wx : wx + off, 1.95, d.axis === 'x' ? wz + off : wz, PORCH, 3.4, 8, { axis: d.axis, out, tag: damage.tag(damage.at[cellOf(wx, wz)]) });
  }
  for (const p of level.props) {
    const tag = damage.tag(damage.prop[p.id]);
    if (p.type === 'lamp') add('post', p.x, 2.7, p.z, lampHue(p.id), 4.4, 11, { tag });
    if (p.type === 'tv') add('tv', p.x, 1, p.z, [0.3, 0.55, 1], 1.1, 4, { tag });
  }
  for (const s of patioStrings(level, survey)) {
    const n = Math.max(1, Math.round(s.length / 2.6));
    for (let i = 0; i < n; i++) { const p = s.point((i + 0.5) / n); add('string', p[0], p[1], p[2], WARM, 1.5, 6); }
  }
  for (const f of fenceLamps(level)) add('fence', f.x, 1.95, f.z, rgb(f.color).map((v, i) => v * 0.62 + WARM[i] * 0.38), 2.8, 7.5, { hex: f.color, dx: f.dx, dz: f.dz });
  return lamps;
}

/** Coloured globes on the inside of the boundary fence, roughly every 9 m. */
function fenceLamps(level) {
  const out = [], M = N - 1;
  let c = level.seed & 3;
  for (const [dx, dz] of [[0, 1], [-1, 0], [0, -1], [1, 0]]) for (let k = 9; k < N - 6; k += 18) {
    const x = dx ? (dx > 0 ? 0 : M) : k, z = dz ? (dz > 0 ? 0 : M) : k;
    if (level.struct[x + z * N] !== STRUCT.FENCE || Math.hypot(x * CELL - level.seekerSpawn.x, z * CELL - level.seekerSpawn.z) < 4) continue;
    out.push({ x: (x + 0.5 + dx * 0.62) * CELL, z: (z + 0.5 + dz * 0.62) * CELL, dx, dz, color: BULBS[c++ % BULBS.length] });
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
      g.paint(WHITE); g.box(l.x + wx * 0.16, 1.72, l.z + wz * 0.16, 0.12, 0.34, 0.12, 0.02);
      g.tube([[l.x + wx * 0.14, 1.8, l.z + wz * 0.14], [l.x + wx * 0.04, 1.76, l.z + wz * 0.04], [l.x, 1.82, l.z]], 0.022, 5);
      globe(g, glow, l.x, 1.96, l.z, '#ffc53d', 0.13);
    }
    if (l.kind === 'fence') {
      g.paint(WHITE); g.tube([[l.x - l.dx * 0.26, 1.62, l.z - l.dz * 0.26], [l.x - l.dx * 0.06, 1.62, l.z - l.dz * 0.06], [l.x, 1.72, l.z]], 0.024, 5);
      globe(g, glow, l.x, 1.9, l.z, l.hex, 0.17);
    }
    if (l.kind !== 'tv') {
      const size = { pendant: 0.9, sconce: 1.5, post: 2.3, string: 0, fence: 1.3 }[l.kind];
      if (size) halo(l.x, l.kind === 'pendant' ? l.y - 0.02 : l.y, l.z, size, hot(l.color, { pendant: 0.16, post: 0.09 }[l.kind] ?? 0.2));
    }
  }
  damage.use(0);
  for (const s of patioStrings(level, survey)) {
    const n = Math.max(4, Math.round(s.length / (g.simple ? 0.55 : 0.42))), pts = [];
    for (let i = 0; i <= n; i++) pts.push(s.point(i / n));
    g.paint(INK); g.tube(pts, 0.008, 3);
    pts.slice(1, -1).forEach((p, i) => {
      const hex = BULBS[(i + Math.floor(rnd() * 2)) % BULBS.length];
      if (i % 5 === 2) { globe(g, glow, p[0], p[1] - 0.16, p[2], hex, 0.12); halo(p[0], p[1] - 0.16, p[2], 0.9, rgb(hex).map(v => v * 0.22 + 0.03)); return; }
      if (!g.simple) { g.paint(INK); g.box(p[0], p[1] - 0.05, p[2], 0.03, 0.04, 0.03, 0, 'tb'); }
      glow.paint(rgb(hex).map(v => v * 1.35 + 0.03)); glow.ball(p[0], p[1] - 0.09, p[2], 0.045, 0.055, 0.045, 6, 5);
    });
    const c = s.a, dx = Math.sign(s.b[0] - c[0]), dz = Math.sign(s.b[2] - c[2]);
    if (dx === 0 || dz === 0) {                    // one post per corner, skipped for the diagonal
      g.paint(WHITE); g.cyl(c[0], 0, c[2], 0.05, 0.05, 2.6, 8);
      g.paint(LOUD.pink); g.ball(c[0], 2.66, c[2], 0.09, 0.09, 0.09, 8);
    }
  }
}
/** One per kind of room, so that a look at the ceiling tells where you are. */
function pendant(g, glow, l, hot) {
  const { x, y, z } = l, hang = (top, X = x, Z = z) => g.tube([[X, WALL_H, Z], [X, top, Z]], 0.01, 4), dome = (color, seg = 18) => {
    g.paint(color); g.lathe(x, y, z, [[0.29, 0], [0.275, 0.07], [0.2, 0.18], [0.07, 0.25], [0.03, 0.29]], seg); g.paint(WHITE); g.lathe(x, y, z, [[0.29, 0], [0.265, 0.065], [0.19, 0.17], [0.05, 0.23]], seg, { flip: true });
    glow.paint(hot); glow.ball(x, y + 0.05, z, 0.085, 0.085, 0.085, 10);
  };
  g.paint(INK);
  if (l.room === 'living') {                      // a doughnut
    const ring = (r, h) => Array.from({ length: g.simple ? 11 : 19 }, (_, i) => { const a = i / (g.simple ? 10 : 18) * 6.283; return [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r]; });
    for (const a of [0.5, 2.6, 4.7]) g.tube([[x, WALL_H, z], [x + Math.cos(a) * 0.26, y + 0.12, z + Math.sin(a) * 0.26]], 0.006, 3);
    glow.paint(hot.map((v, i) => v * [0.62, 0.52, 0.42][i])); glow.tube(ring(0.26, 0.06), 0.105, 8); g.paint(LOUD.pink); g.tube(ring(0.262, 0.085), 0.104, 8);
    if (!g.simple) for (let i = 0; i < 22; i++) { const a = i * 2.4, b = (i % 5) / 5 * 2.2 - 0.6, r = 0.262 + Math.cos(b) * 0.107; g.paint([WHITE, LOUD.yellow, LOUD.aqua][i % 3]); g.at(x + Math.cos(a) * r, y + 0.085 + Math.sin(b) * 0.107, z + Math.sin(a) * r, { ry: i, rz: i }, () => g.box(0, 0, 0, 0.032, 0.012, 0.012, 0)); }
  } else if (l.room === 'bedroom') {              // a cloud
    hang(y + 0.18); for (const [a, h, b, r] of [[0, 0.09, 0, 0.17], [-0.17, 0.05, 0.03, 0.12], [0.17, 0.05, -0.03, 0.13], [0.02, 0.04, 0.14, 0.12], [-0.02, 0.04, -0.14, 0.12]]) { glow.paint(hot.map((v, i) => v * [0.6, 0.58, 0.66][i] * (r > 0.15 ? 1.1 : 0.95))); glow.ball(x + a, y + h, z + b, r, r * 0.85, r, 10); }
  } else if (l.room === 'bathroom') for (const [a, h, b, r] of [[0, 0, 0, 0.15], [0.2, 0.14, 0.05, 0.1], [-0.14, 0.18, -0.08, 0.075]]) { g.paint(INK); hang(y + h + r, x + a, z + b); glow.paint(hot.map((v, i) => v * [0.6, 0.64, 0.72][i])); glow.ball(x + a, y + h, z + b, r, r, r, 12); }        // bubbles
  else if (l.room === 'shed') { hang(y + 0.18); g.cyl(x, y + 0.08, z, 0.045, 0.035, 0.12, 8); glow.paint(hot); glow.ball(x, y + 0.03, z, 0.085, 0.1, 0.085, 10); } else { hang(y + 0.28); dome({ kitchen: LOUD.yellow, hall: LOUD.aqua, study: LOUD.violet }[l.room] ?? LOUD.pink); }
}
/** Ball of coloured glass with a light in it; (x, y, z) = centre. */
export function globe(g, glow, x, y, z, color, r) {
  glow.paint(rgb(color).map(v => v * 1.15 + 0.05)); glow.ball(x, y, z, r, r, r, g.simple ? 14 : 12);          // close to the camera at times, so not too few corners
  g.paint(WHITE); g.lathe(x, y - r * 1.12, z, [[r * 0.3, 0], [r * 0.62, r * 0.32]], 8, { capStart: true });
}
