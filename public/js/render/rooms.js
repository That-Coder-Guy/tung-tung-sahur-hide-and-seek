// Which rooms can be seen: from the space the camera is in, through doors, windows, stairwells and holes, narrowing the part of the screen
// that is left at every step. Pure maths, no three.js; matrix = projection * view, column major. Spaces are room ids, -1 = outdoors.
import { CELL, GRID as N, STOREY_H, STRUCT, WALL_H, WORLD } from '../shared/constants.js';
import { spaceAt, beside } from './storeys.js';

const A = N * N, NEAR = 0.3, DEPTH = 10, STEPS = 600, EPS = 0.02;

/** Screen rectangle [x0, y0, x1, y1] (-1..1) of a flat polygon, cut at the near plane; null when it is behind the camera. */
export function projectRect(e, poly, out) {
  let x0 = 9e9, y0 = 9e9, x1 = -9e9, y1 = -9e9;
  const n = poly.length, add = (x, y, w) => { x /= w; y /= w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  let px = 0, py = 0, pw = 0;
  for (let k = -1; k < n; k++) {
    const [x, y, z] = poly[k < 0 ? n - 1 : k], cx = e[0] * x + e[4] * y + e[8] * z + e[12], cy = e[1] * x + e[5] * y + e[9] * z + e[13], cw = e[3] * x + e[7] * y + e[11] * z + e[15];
    if (k >= 0) {
      if ((cw > EPS) !== (pw > EPS)) { const t = (EPS - pw) / (cw - pw); add(px + (cx - px) * t, py + (cy - py) * t, EPS); }
      if (cw > EPS) add(cx, cy, cw);
    }
    px = cx; py = cy; pw = cw;
  }
  if (x0 > x1) return null;
  out[0] = x0; out[1] = y0; out[2] = x1; out[3] = y1;
  return out;
}

export class Rooms {
  /** portals: [{ a, b, c: corners, open = true }] */
  constructor(count, portals = []) {
    const lists = () => Array.from({ length: count + 1 }, () => []);
    this.of = lists(); this.rects = lists(); this.onPath = new Uint8Array(count + 1); this.steps = 0; this.keyed = new Map(); this.full = [-1, -1, 1, 1]; this.cut = [0, 0, 0, 0]; this.ways = [];
    for (const p of portals) this.add(p);
  }
  add(p) {
    p.open ??= true;
    const axis = [0, 1, 2].map(k => p.c.map(v => v[k])); p.lo = axis.map(v => Math.min(...v)); p.hi = axis.map(v => Math.max(...v));
    this.of[p.a + 1].push(p); if (p.b !== p.a) this.of[p.b + 1].push(p);
    return p;
  }
  /** Replace the portals known under this key (the holes of one piece); [] or null takes them away. */
  set(key, portals) {
    for (const p of this.keyed.get(key) ?? []) for (const s of new Set([p.a, p.b])) { const l = this.of[s + 1], i = l.indexOf(p); if (i >= 0) l.splice(i, 1); }
    if (portals?.length) this.keyed.set(key, portals.map(p => this.add(p))); else this.keyed.delete(key);
  }
  /** eye = [x, y, z]; seeds: spaces that are seen whatever happens (the camera's and the player's). */
  see(matrix, eye, seeds) {
    this.steps = 0; for (const r of this.rects) r.length = 0;
    const visit = (space, rect, depth) => {
      if (this.steps++ > STEPS) return;
      const own = this.rects[space + 1];
      if (!own.some(r => r[0] <= rect[0] && r[1] <= rect[1] && r[2] >= rect[2] && r[3] >= rect[3])) own.push(rect); else if (depth) return;      // nothing new
      if (depth >= DEPTH) return;
      this.onPath[space + 1] = 1;
      // all openings into the same room count as one: after a slam there are dozens
      const [ways, order] = this.ways[depth] ??= [this.of.map(() => [0, 0, 0, 0]), []]; order.length = 0;
      for (const p of this.of[space + 1]) {
        const next = p.a === space ? p.b : p.a;
        if (!p.open || this.onPath[next + 1]) continue;
        let r = this.cut, d = 0;
        for (let k = 0; k < 3; k++) { const e = Math.max(p.lo[k] - eye[k], 0, eye[k] - p.hi[k]); d += e * e; }
        if (d < NEAR * NEAR) r = rect;                        // standing in it
        else {
          if (!projectRect(matrix, p.c, r)) continue;
          r[0] = Math.max(r[0], rect[0]); r[1] = Math.max(r[1], rect[1]); r[2] = Math.min(r[2], rect[2]); r[3] = Math.min(r[3], rect[3]);
          if (r[0] >= r[2] || r[1] >= r[3]) continue;
        }
        const w = ways[next + 1];
        if (!order.includes(next)) { order.push(next); w[0] = r[0]; w[1] = r[1]; w[2] = r[2]; w[3] = r[3]; } else { w[0] = Math.min(w[0], r[0]); w[1] = Math.min(w[1], r[1]); w[2] = Math.max(w[2], r[2]); w[3] = Math.max(w[3], r[3]); }
      }
      for (const next of order) visit(next, ways[next + 1].slice(), depth + 1);
      this.onPath[space + 1] = 0;
    };
    for (const s of new Set(seeds)) visit(s, this.full, 0);
    if (this.steps > STEPS) for (const r of this.rects) { r.length = 0; r.push(this.full); }      // rather too much than a hole in the picture
  }
  visible(space) { return this.rects[space + 1]?.length > 0; }
  /** Is a box in this space inside one of the parts of the screen through which the space is seen? */
  boxVisible(e, space, b) {
    const rects = this.rects[space + 1];
    if (!rects?.length) return false;
    let x0 = 9e9, y0 = 9e9, x1 = -9e9, y1 = -9e9, behind = 0, far = 0;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? b.max.x : b.min.x, y = i & 2 ? b.max.y : b.min.y, z = i & 4 ? b.max.z : b.min.z, w = e[3] * x + e[7] * y + e[11] * z + e[15];
      if (e[2] * x + e[6] * y + e[10] * z + e[14] > w) far++;
      if (w < EPS) { behind++; continue; }
      const X = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w, Y = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
      if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
    }
    if (behind === 8 || far === 8) return false;
    if (behind) return true;
    for (const r of rects) if (x1 > r[0] && x0 < r[2] && y1 > r[1] && y0 < r[3]) return true;
    return false;
  }
}

/**
 * The rooms of a house with everything one can look through: doors, windows, archways, stairwells, and holes once pierce() is told of them.
 * Returns { rooms, doors(isOpen(piece)), pierce(id, ruin), spacesAt(point) -> Set }.
 */
export function houseRooms(level, pieces) {
  const K = level.storeys, rooms = new Rooms(level.rooms.length), gates = [], cellOf = (x, z, k) => Math.floor(x / CELL) + Math.floor(z / CELL) * N + k * A;
  for (const p of pieces) if (p.kind === 'door' || p.kind === 'window') {
    const b = p.box, spaces = beside(level, cellOf(p.x, p.z, p.storey)), a = spaces[0] ?? -1, to = spaces[1] ?? a; if (a === to) continue;
    const c = p.axis === 'x' ? [[b.x0, b.y0, p.z], [b.x1, b.y0, p.z], [b.x1, b.y1, p.z], [b.x0, b.y1, p.z]] : [[p.x, b.y0, b.z0], [p.x, b.y0, b.z1], [p.x, b.y1, b.z1], [p.x, b.y1, b.z0]], gate = rooms.add({ a, b: to, c, open: p.kind === 'window' });
    if (p.kind === 'door') gates.push([gate, p]);
  }
  for (const s of level.stairs) {                 // up the stairs one looks through the opening in the floor above
    const pairs = new Map(), b = s.box, y = (s.storey + 1) * STOREY_H - 0.15; for (let z = Math.floor(b.z0 / CELL); z < Math.ceil(b.z1 / CELL); z++) for (let x = Math.floor(b.x0 / CELL); x < Math.ceil(b.x1 / CELL); x++) { const i = x + z * N + s.storey * A, a = level.roomId[i], c = level.roomId[i + A] ?? -1; if (!level.slab[i + A] && a !== c) pairs.set(`${a},${c}`, [a, c]); }
    for (const [a, c] of pairs.values()) rooms.add({ a, b: c, c: [[b.x0, y, b.z0], [b.x1, y, b.z0], [b.x1, y, b.z1], [b.x0, y, b.z1]] });
  }
  // archways: two rooms with nothing between them
  const spaceIn = i => (level.struct[i] === STRUCT.WALL || level.struct[i] === STRUCT.WINDOW || level.struct[i] === STRUCT.DOOR ? null : level.roomId[i] ?? -1);
  for (let k = 0; k < K; k++) for (const [d, e] of [[1, N], [N, 1]]) for (let line = 0; line + 1 < N; line++) for (let t = 0, run = null; t <= N; t++) {
    const i = line * d + t * e + k * A, a = t < N ? spaceIn(i) : null, b = a === null ? null : spaceIn(i + d), key = b === null || a === b ? '' : `${a},${b}`;
    if (run && run.key !== key) { const f = (line + 1) * CELL, y = k * STOREY_H, p = run.t * CELL, q = t * CELL, at = (u, h) => (d === 1 ? [f, h, u] : [u, h, f]); rooms.add({ a: run.a, b: run.b, c: [at(p, y), at(q, y), at(q, y + WALL_H), at(p, y + WALL_H)] }); run = null; }
    if (key && !run) run = { key, a, b, t };
  }
  return {
    rooms,
    doors(isOpen) { for (const [gate, p] of gates) gate.open = isOpen(p); },
    /** Holes in this wall or floor are windows too. */
    pierce(id, ruin) {
      const p = pieces[id]; if (p.kind !== 'wall' && p.kind !== 'slab') return;
      const holes = ruin.holes(p), pairs = new Map(), pair = (a, b) => { if (a !== b) pairs.set(`${a},${b}`, [a, b]); };
      if (holes.length && p.kind === 'wall') { const c = p.cells[0] + (p.cells[0] < A ? p.storey * A : 0), s = beside(level, c); pair(...p.sides); if (s.length > 1) pair(s[0], s[1]); }
      if (holes.length && p.kind === 'slab') for (const c of p.cells) { const i = c + p.storey * A; pair(level.roomId[i - A] ?? -1, p.storey < K ? level.roomId[i] : -1); }
      const list = []; for (const [a, b] of pairs.values()) for (const h of holes) list.push({ a, b, c: h.corners });
      rooms.set(id, list);
    },
    /** In an opening, or in a hole in the floor, one is in the rooms on both sides. */
    spacesAt(p) {
      const out = new Set(), x = Math.min(WORLD - 0.01, Math.max(0, p.x)), z = Math.min(WORLD - 0.01, Math.max(0, p.z));
      for (const y of p.y % STOREY_H > STOREY_H - 0.4 ? [p.y - 0.3, p.y + 0.4] : [p.y]) { const s = spaceAt(level, x, y, z); if (s !== null) out.add(s); else for (const q of beside(level, cellOf(x, z, Math.max(0, Math.min(K - 1, Math.floor((y + 0.15) / STOREY_H)))))) out.add(q); }
      return out;
    },
  };
}
