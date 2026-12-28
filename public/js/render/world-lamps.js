// Where the light comes from: plans every lamp of a level (used by the light bake) and models the fixtures.
import { CELL, GRID, WALL_H, STRUCT, FLOOR, PROPS, rng } from '../shared/constants.js';
import { rgb } from './world-geo.js';
import { BULBS, TRIM, INK, ROOM_LIGHT } from './world-look.js';
import { ceilingLamp, coachLamp, floorLamp } from './house-parts.js';
import { lampHue, LANTERN_Y } from './props-yard.js';
import { outerSide } from './world-house.js';

const N = GRID;
const WARM = [1, 0.8, 0.56], PORCH = [1, 0.78, 0.5];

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
  for (const [x, z, room] of lampCorners(level)) add('floor', x, 1.45, z, ROOM_LIGHT[room][0], 1.5, 4.5, { tag: 0 });
  for (const d of level.doors) {
    const out = d.exterior ? outerSide(survey, d) : 0;
    if (!out) continue;
    const off = out * 0.42, side = d.w / 2 + 0.42;
    const [wx, wz] = d.axis === 'x' ? [d.x + side, d.z] : [d.x, d.z + side];
    add('sconce', d.axis === 'x' ? wx : wx + off, 1.95, d.axis === 'x' ? wz + off : wz, PORCH, 3.4, 8, { axis: d.axis, out, tag: damage.tag(damage.at[cellOf(wx, wz)]) });
  }
  for (const p of level.props) {
    const tag = damage.tag(damage.prop[p.id]);
    if (p.type === 'lamp') add('post', p.x, LANTERN_Y, p.z, lampHue(p.id), 3.8, 10, { tag });
    if (p.type === 'tv') add('tv', p.x, 1, p.z, [0.3, 0.55, 1], 1.1, 4, { tag });
  }
  for (const s of patioStrings(level, survey)) {
    const n = Math.max(1, Math.round(s.length / 2.6));
    for (let i = 0; i < n; i++) { const p = s.point((i + 0.5) / n); add('string', p[0], p[1], p[2], WARM, 1.5, 6); }
  }
  for (const f of fenceLamps(level)) add('fence', f.x, 1.95, f.z, WARM, 2.8, 7.5, { dx: f.dx, dz: f.dz });
  return lamps;
}

/** Corners of living rooms, studies and bedrooms that nobody can reach because furniture stands in front: room for a floor lamp. One per room at most. */
export function lampCorners(level) {
  const { struct, roomId, rooms, walkable } = level, out = [], taken = new Set(), wall = i => struct[i] === STRUCT.WALL;
  const box = level.props.filter(p => PROPS[p.type].solid !== false).map(p => { const k = PROPS[p.type], w = p.rot & 1 ? k.d : k.w, d = p.rot & 1 ? k.w : k.d; return [p.x - w / 2, p.x + w / 2, p.z - d / 2, p.z + d / 2]; });
  for (let i = 0; i < N * N; i++) {
    const id = roomId[i], kind = rooms[id]?.kind;
    if (!['living', 'study', 'bedroom'].includes(kind) || taken.has(id) || walkable[i] || !(wall(i - 1) || wall(i + 1)) || !(wall(i - N) || wall(i + N)) || walkable[i + (wall(i - 1) ? 1 : -1) + (wall(i - N) ? N : -N)]) continue;
    const x = (i % N + 0.5) * CELL, z = (Math.floor(i / N) + 0.5) * CELL;
    if (box.some(b => x + 0.2 > b[0] && x - 0.2 < b[1] && z + 0.2 > b[2] && z - 0.2 < b[3])) continue;
    taken.add(id); out.push([x, z, kind]);
  }
  return out;
}

/** Coach lamps on the inside of the boundary fence, roughly every 9 m. */
function fenceLamps(level) {
  const out = [], M = N - 1;
  for (const [dx, dz] of [[0, 1], [-1, 0], [0, -1], [1, 0]]) for (let k = 9; k < N - 6; k += 18) {
    const x = dx ? (dx > 0 ? 0 : M) : k, z = dz ? (dz > 0 ? 0 : M) : k;
    if (level.struct[x + z * N] !== STRUCT.FENCE || Math.hypot(x * CELL - level.seekerSpawn.x, z * CELL - level.seekerSpawn.z) < 4) continue;
    out.push({ x: (x + 0.5 + dx * 0.62) * CELL, z: (z + 0.5 + dz * 0.62) * CELL, dx, dz });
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
    if (l.kind === 'pendant') ceilingLamp(g, glow, l.room, l.x, l.y, l.z, hot(l.color, 2.6));
    if (l.kind === 'sconce') coachLamp(g, glow, l.x, 1.96, l.z, l.axis === 'x' ? 0 : l.out, l.axis === 'x' ? l.out : 0, 0.17, hot(l.color, 1.6));
    if (l.kind === 'fence') coachLamp(g, glow, l.x, 1.8, l.z, l.dx, l.dz, 0.23, hot(l.color, 1.5), 0.11);
    if (l.kind === 'floor') floorLamp(g, glow, l.x, l.z, hot(l.color, 2.6));
    if (l.kind !== 'tv') {
      const size = { pendant: 0.9, floor: 0.8, sconce: 1.5, post: 1.6, string: 0, fence: 1.2 }[l.kind];
      if (size) halo(l.x, l.kind === 'pendant' ? l.y - 0.02 : l.y, l.z, size, hot(l.color, { pendant: 0.14, floor: 0.12, post: 0.09 }[l.kind] ?? 0.16));
    }
  }
  damage.use(0);
  for (const s of patioStrings(level, survey)) {
    const n = Math.max(4, Math.round(s.length / (g.simple ? 0.55 : 0.42))), pts = [];
    for (let i = 0; i <= n; i++) pts.push(s.point(i / n));
    g.paint(INK); g.tube(pts, 0.008, 3);
    pts.slice(1, -1).forEach((p, i) => {
      const hex = BULBS[(i + Math.floor(rnd() * 2)) % BULBS.length];
      if (!g.simple) { g.paint(INK); g.box(p[0], p[1] - 0.05, p[2], 0.03, 0.04, 0.03, 0, 'tb'); }
      glow.paint(rgb(hex).map(v => v * 1.35 + 0.03)); glow.ball(p[0], p[1] - 0.09, p[2], 0.045, 0.055, 0.045, 6, 5);
    });
    const c = s.a, dx = Math.sign(s.b[0] - c[0]), dz = Math.sign(s.b[2] - c[2]);
    if (dx === 0 || dz === 0) {                    // one post per corner, skipped for the diagonal
      g.paint(TRIM); g.box(c[0], 0, c[2], 0.11, 2.6, 0.11, 0, 'b'); g.box(c[0], 0, c[2], 0.17, 0.2, 0.17, 0, 'b'); g.box(c[0], 2.6, c[2], 0.18, 0.05, 0.18, 0);
    }
  }
}
