// Where the light comes from: plans every lamp of a level (used by the light bake) and models the fixtures.
import { CELL, GRID, STOREY_H, WALL_H, STRUCT, FLOOR, PROPS, rng } from '../shared/constants.js';
import { rgb } from './world-geo.js';
import { BULBS, TRIM, INK, ROOM_LIGHT } from './world-look.js';
import { ceilingLamp, coachLamp, floorLamp } from './house-parts.js';
import { lampHue, LANTERN_Y } from './props-yard.js';
import { LAMP_AT } from './props-home.js';
import { outerSide } from './world-house.js';

const N = GRID;
/** Points of the ceiling round the mount of a lamp: where one of them is gone, nothing holds it any more. The plaster is torn a little wider than the boards. */
const MOUNT = [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]];
const WARM = [1, 0.8, 0.56], PORCH = [1, 0.78, 0.5];

/**
 * Ceiling lamp positions: keep adding the spot that lights most still-dark cells, so L-shaped rooms get lamps in every arm; halls get one every 4 m.
 * Never over or in a flight, or where there is no ceiling to hang from. The first one hangs over the table, where there is one to eat at.
 */
function pendantSpots(level, room) {
  const { roomId, above, storey } = level, tall = level.props.filter(p => PROPS[p.type].h > 1.5 && p.type !== 'cupboard'), hall = room.kind === 'hall' || room.kind === 'landing', far = hall ? 3.4 : 4.2, cells = [];
  const inRoom = (x, z) => roomId[Math.floor(x / CELL) + Math.floor(z / CELL) * N] === room.id;
  for (let i = 0; i < N * N; i++) if (roomId[i] === room.id) cells.push({ i, x: (i % N + 0.5) * CELL, z: (((i / N) | 0) + 0.5) * CELL });
  for (const c of cells) for (c.depth = 0; c.depth < 5 && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => inRoom(c.x + a * (c.depth + 1) * CELL, c.z + b * (c.depth + 1) * CELL)); c.depth++);
  const flights = level.stairs.filter(s => s.storey === storey || s.storey + 1 === storey).map(s => s.box), near = (c, b, m) => c.x > b.x0 - m && c.x < b.x1 + m && c.z > b.z0 - m && c.z < b.z1 + m;
  const reaches = (a, b) => {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d > far) return false;
    for (let t = CELL; t < d; t += CELL) if (!inRoom(a.x + (b.x - a.x) * t / d, a.z + (b.z - a.z) * t / d)) return false;
    return true;
  };
  const free = m => cells.filter(c => above[c.i] && !flights.some(b => near(c, b, m)) && !tall.some(p => Math.hypot(p.x - c.x, p.z - c.z) < 1.1)), out = [];
  let spots = free(0.45), dark = cells; if (!spots.length) spots = free(0.1);
  if (room.kind === 'dining' || room.kind === 'kitchen') for (const p of level.props) if (p.type === 'table' && inRoom(p.x, p.z) && spots.some(s => Math.hypot(s.x - p.x, s.z - p.z) < 0.4)) { out.push([p.x, p.z, true]); dark = dark.filter(c => !reaches(p, c)); break; }
  while (out.length < 6 && dark.length > Math.min(8, cells.length * (hall ? 0.06 : 0.12))) {
    let best = null, score = 0;
    for (const s of spots) {
      if (out.some(o => Math.hypot(o[0] - s.x, o[1] - s.z) < 2)) continue;
      const lit = dark.filter(c => reaches(s, c)), v = lit.length + s.depth * 3 - lit.reduce((sum, c) => sum + Math.hypot(c.x - s.x, c.z - s.z), 0) / (lit.length || 1) * 4;
      if (lit.length && v > score) { score = v; best = s; }
    }
    if (!best) break;
    out.push([best.x, best.z]); dark = dark.filter(c => !reaches(best, c));
  }
  return out;
}

/** Lamps of the whole house: { kind, x, y, z, storey, space, tag, ... }; slices and surveys by storey, y in world coordinates. */
export function planLamps(slices, surveys, tags) {
  const lamps = [];
  slices.forEach((level, k) => {
    const survey = surveys[k], y0 = k * STOREY_H, on = tags.slice(k), add = (kind, x, y, z, color, power, range, extra) => lamps.push({ kind, x, y: y + y0, z, color, power, range, storey: k, space: -1, tag: 0, ...extra });
    for (const room of level.rooms) if (room.storey === k) {
      const [color, power] = ROOM_LIGHT[room.kind] ?? ROOM_LIGHT.hall, spots = pendantSpots(level, room);
      for (const [x, z, table] of spots) add('pendant', x, table && room.kind === 'dining' ? 1.95 : room.kind === 'laundry' ? 2.55 : 2.28, z, color, power * (spots.length > 1 ? 0.8 : 1), 8.5, { room: room.kind === 'dining' && !table ? 'bedroom' : room.kind, space: room.id, tag: tags.any(MOUNT.map(([a, b]) => on.ceilingPoint(x + a, z + b))) });
    }
    for (const [x, z, id] of lampCorners(level)) add('floor', x, 1.45, z, (ROOM_LIGHT[level.rooms[id].kind] ?? ROOM_LIGHT.hall)[0], 1.5, 4.5, { space: id, tag: tags.any([tags.slabPoint(x, z, k)]) });
    for (const d of level.doors) {
      const out = d.exterior ? outerSide(survey, d) : 0;
      if (!out) continue;
      // beside the door, on whichever side there is a wall to hold it
      const off = out * 0.42, ok = s => { const t = s * (d.w / 2 + 0.42), x = d.x + (d.axis === 'x' ? t : 0), z = d.z + (d.axis === 'x' ? 0 : t); return level.struct[Math.floor(x / CELL) + Math.floor(z / CELL) * N] === STRUCT.WALL; }, side = (ok(1) || !ok(-1) ? 1 : -1) * (d.w / 2 + 0.42);
      const [wx, wz] = d.axis === 'x' ? [d.x + side, d.z] : [d.x, d.z + side];
      add('sconce', d.axis === 'x' ? wx : wx + off, 1.95, d.axis === 'x' ? wz + off : wz, PORCH, 3.4, 8, { axis: d.axis, out, tag: tags.any([on.wallPoint(wx, 1.8, wz)]) });
    }
    for (const p of level.props) {
      const tag = tags.tag(tags.prop[p.id]);
      if (p.type === 'lamp') add('post', p.x, LANTERN_Y, p.z, lampHue(p.id), 3.8, 10, { tag });
      if (p.type === 'nightstand') add('bedside', p.x, LAMP_AT, p.z, ROOM_LIGHT.bedroom[0], 0.8, 3.2, { tag });
      if (p.type === 'tv') add('tv', p.x, 1, p.z, [0.3, 0.55, 1], 1.1, 4, { tag });
    }
    if (k) return;
    for (const s of patioStrings(level, survey)) {
      const n = Math.max(1, Math.round(s.length / 2.6));
      for (let i = 0; i < n; i++) { const p = s.point((i + 0.5) / n); add('string', p[0], p[1], p[2], WARM, 1.5, 6); }
    }
    for (const f of fenceLamps(level)) add('fence', f.x, 1.95, f.z, WARM, 2.8, 7.5, { dx: f.dx, dz: f.dz });
  });
  return lamps;
}

/** Corners of living rooms, studies and bedrooms that nobody can reach because furniture stands in front: room for a floor lamp. One per room at most: [x, z, room id]. level = slice of a storey. */
export function lampCorners(level) {
  const { struct, roomId, rooms, walkable } = level, out = [], taken = new Set(), wall = i => struct[i] === STRUCT.WALL;
  const box = level.props.filter(p => PROPS[p.type].solid !== false).map(p => { const k = PROPS[p.type], w = p.rot & 1 ? k.d : k.w, d = p.rot & 1 ? k.w : k.d; return [p.x - w / 2, p.x + w / 2, p.z - d / 2, p.z + d / 2]; });
  for (let i = 0; i < N * N; i++) {
    const id = roomId[i], kind = rooms[id]?.kind;
    if (!['living', 'study', 'bedroom'].includes(kind) || taken.has(id) || walkable[i] || !(wall(i - 1) || wall(i + 1)) || !(wall(i - N) || wall(i + N)) || walkable[i + (wall(i - 1) ? 1 : -1) + (wall(i - N) ? N : -N)]) continue;
    const x = (i % N + 0.5) * CELL, z = (Math.floor(i / N) + 0.5) * CELL;
    if (box.some(b => x + 0.2 > b[0] && x - 0.2 < b[1] && z + 0.2 > b[2] && z - 0.2 < b[3])) continue;
    taken.add(id); out.push([x, z, id]);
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
  const free = Uint8Array.from(level.floor, (f, i) => (f === FLOOR.PATIO && survey.outdoor(i) && !level.cover[i] && level.struct[i] === STRUCT.OPEN ? 1 : 0)), out = [];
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

/** Model all fixtures. halo(x, y, z, size, color) adds an additive glow. ground, survey: of the ground floor. */
export function buildLamps(g, glow, halo, ground, survey, tags, lamps) {
  const rnd = rng(ground.seed + 5), hot = (c, k) => c.map(v => v * k);
  for (const l of lamps) {
    tags.use(l.tag); g.storey = l.storey; g.space = l.space; const up = l.storey * STOREY_H, y = l.y - up;
    g.at(0, up, 0, {}, () => glow.at(0, up, 0, {}, () => {
      if (l.kind === 'pendant') ceilingLamp(g, glow, l.room, l.x, y, l.z, hot(l.color, 2.6));
      if (l.kind === 'sconce') coachLamp(g, glow, l.x, 1.96, l.z, l.axis === 'x' ? 0 : l.out, l.axis === 'x' ? l.out : 0, 0.17, hot(l.color, 1.6));
      if (l.kind === 'fence') coachLamp(g, glow, l.x, 1.8, l.z, l.dx, l.dz, 0.23, hot(l.color, 1.5), 0.11);
      if (l.kind === 'floor') floorLamp(g, glow, l.x, l.z, hot(l.color, 2.6));
    }));
    if (l.kind !== 'tv') {
      const size = { pendant: 0.9, floor: 0.8, sconce: 1.5, post: 1.6, string: 0, fence: 1.2 }[l.kind];
      if (size) halo(l.x, l.kind === 'pendant' ? l.y - 0.02 : l.y, l.z, size, hot(l.color, { pendant: 0.14, floor: 0.12, post: 0.09 }[l.kind] ?? 0.16));
    }
  }
  tags.use(0); g.storey = 0; g.space = -1;
  for (const s of patioStrings(ground, survey)) {
    const n = Math.max(4, Math.round(s.length / (g.simple ? 0.55 : 0.42))), pts = [];
    for (let i = 0; i <= n; i++) pts.push(s.point(i / n));
    g.paint(INK); g.tube(pts, 0.008, 3);
    pts.slice(1, -1).forEach((p, i) => {
      const hex = BULBS[(i + Math.floor(rnd() * 2)) % BULBS.length];
      if (!g.simple) { g.paint(INK); g.box(p[0], p[1] - 0.05, p[2], 0.03, 0.04, 0.03, 0, 'tb'); }
      glow.paint(rgb(hex).map(v => v * 1.35 + 0.03)); glow.ball(p[0], p[1] - (g.simple ? 0.05 : 0.09), p[2], 0.045, 0.055, 0.045, 6, g.simple ? 4 : 5);
    });
    const c = s.a, dx = Math.sign(s.b[0] - c[0]), dz = Math.sign(s.b[2] - c[2]);
    if (dx === 0 || dz === 0) {                    // one post per corner, skipped for the diagonal
      g.paint(TRIM); g.box(c[0], 0, c[2], 0.11, 2.6, 0.11, 0, 'b'); g.box(c[0], 0, c[2], 0.17, 0.2, 0.17, 0, 'b'); g.box(c[0], 2.6, c[2], 0.18, 0.05, 0.18, 0);
    }
  }
}
