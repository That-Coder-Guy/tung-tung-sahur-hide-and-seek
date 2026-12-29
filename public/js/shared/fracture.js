// Everything on the map that can be smashed, and what is left of it. Pure integer arithmetic (millimetres), no Math.sin
// and friends: host and clients get the same result from the same set of impacts, in whatever order they learn of them.
//
//   pieces   what breaks: wall runs between posts, 2 m squares of floor and roof, doors, windows, furniture, hedges, rails
//   units    hidden lattice inside walls (half bricks, 1/6 m x 2.7/16 m) and floors (1/4 m). A unit collects energy; at FULL it is out.
//   impact   one integer. Bat: "hit code" = number of the small square that was hit. Slam: code of the place + CODES * reach.
//   support  after every change units without support fall as well: inside a wall or floor (here), and from one to the next (structure.js).
//            Energy only adds up and support only shrinks, so state = f(set of impacts), independent of their order.
//   log      one entry per place: a blow on a place that has been hit before raises its count (code + CODES * (blows - 1)), a slam its reach.
//            The snap of a bay of floor is an entry as well.
import { CELL, GRID as N, STOREY_H, SLAB_H, WALL_H, HEDGE_H, RAIL_H, RAIL_T, STRUCT as S, BLOWS } from './constants.js';
import { Structure } from './structure.js';
export const WALL_ROWS = 16, U = CELL / 3, V = WALL_H / WALL_ROWS;           // wall unit
export const F = CELL / 2;                                                    // floor unit
export const SILL_ROW = 5, TOP_ROW = 13;                                      // openings start and end on unit rows: sill 0.84 m, door and window head 2.19 m
// The log holds MAX_LOG entries. BAYS_KEPT of them are for bays that snap, KEPT for doors, windows, furniture and slams: no hiding place may ever become unbreakable.
export const FULL = 100, CODES = 1 << 18, REACH_STEP = 0.25, MAX_LOG = 224, KEPT = 40, BAYS_KEPT = 40, MAX_BLOWS = 20, MAX_BOXES = 28;
const LATH = 6;                                          // unit columns, 1 m: a strip of wall that reaches farther into the air than that comes down
export const PLACES = MAX_LOG - BAYS_KEPT - KEPT, THINGS = MAX_LOG - BAYS_KEPT;      // entries, snaps not counted, up to which there is room for new places on walls and floors; for things and slams
const TILE = 4, BUSHES = 4;             // cells per floor piece, longest run of hedge that goes at once
const QU = 100, QV = 150, QF = 200, QS = 250;     // mm: grid of hit points on walls (along, up), floors, and of slam centres
const U_MM = 1000 / 6, V_MM = 2700 / 16, F_MM = 250;
const mm = v => Math.round(v * 1000);

/** 0..255 from three small integers. */
export function hash(a, b, c) {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b) ^ Math.imul(c | 0, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  return (h ^ (h >>> 16)) >>> 24;
}
/** Smooth 0..255 noise in the plane, `size` mm per patch. */
function patches(x, z, size, seed) {
  const cx = Math.floor(x / size), cz = Math.floor(z / size), fx = x - cx * size, fz = z - cz * size;
  const top = hash(cx, cz, seed) * (size - fx) + hash(cx + 1, cz, seed) * fx, low = hash(cx, cz + 1, seed) * (size - fx) + hash(cx + 1, cz + 1, seed) * fx;
  return Math.floor((top * (size - fz) + low * fz) / (size * size));
}

// ---- pieces ------------------------------------------------------------------------------------------------------
const cache = new WeakMap();
export function getPieces(level) { let p = cache.get(level); if (!p) cache.set(level, (p = build(level))); return p; }

function build(level) {
  const { struct } = level, K = level.storeys, NN = N * N, pieces = [], posts = [], wallish = (x, z, k) => x >= 0 && z >= 0 && x < N && z < N && [S.WALL, S.WINDOW, S.DOOR].includes(struct[x + z * N + k * NN]);
  const add = (kind, storey, box, extra) => { const p = { id: pieces.length, kind, storey, box, x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, z: (box.z0 + box.z1) / 2, prop: -1, door: -1, spot: -1, host: -1, ...extra }; pieces.push(p); return p; };
  const at = new Int32Array(NN * K).fill(-1), beam = new Uint8Array(NN * (K + 1));
  for (let k = 0; k < K; k++) for (let i = 0; i < NN; i++) if (wallish(i % N, (i / N) | 0, k)) beam[i + (k + 1) * NN] = 1;       // ring beam on every wall line
  for (let k = 1; k < K; k++) for (let i = 0; i < NN; i++) if (level.beam?.[i + k * NN]) beam[i + k * NN] = 1;

  for (const [, t] of level.links ?? []) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const i = t + dx + dz * N; if (level.slab[i] && !level.beam?.[i]) beam[i] = 1; }       // the landing of a flight and the way to the beams never break: no storey is ever cut off
  for (let k = 0; k < K; k++) {
    const isPost = (x, z) => {
      if (struct[x + z * N + k * NN] !== S.WALL) return false;
      const w = wallish(x - 1, z, k), e = wallish(x + 1, z, k), n = wallish(x, z - 1, k), s = wallish(x, z + 1, k);
      return !(w && e && !n && !s) && !(n && s && !w && !e);
    };
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) if (wallish(x, z, k) && isPost(x, z)) posts.push({ storey: k, cx: x, cz: z });
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const i = x + z * N + k * NN;
      if (!wallish(x, z, k) || at[i] >= 0 || isPost(x, z)) continue;
      const axis = wallish(x - 1, z, k) || wallish(x + 1, z, k) ? 'x' : 'z', dx = axis === 'x' ? 1 : 0, dz = 1 - dx, cells = [];
      const solid = (a, b) => struct[a + b * N + k * NN] === S.WALL;
      for (let a = x, b = z; wallish(a, b, k) && !isPost(a, b) && !(cells.length >= 8 && solid(a, b) && solid(a - dx, b - dz)); a += dx, b += dz) cells.push([a, b]);     // split long runs, never through an opening
      const sideOf = d => { const [a, b] = cells[0], j = a + d * dz + (b + d * dx) * N + k * NN; return level.roomId[j] ?? -1; };
      const sides = [sideOf(-1), sideOf(1)], out = sides[0] < 0 || sides[1] < 0, t = CELL, y0 = k * STOREY_H, h = (CELL - t) / 2;
      const shed = sides.some(r => level.rooms[r]?.kind === 'shed'), cols = cells.length * 3, open = new Uint16Array(cols), [ex, ez] = cells.at(-1);
      const box = { x0: x * CELL + (dx ? 0 : h), z0: z * CELL + (dz ? 0 : h), x1: (ex + 1) * CELL - (dx ? 0 : h), z1: (ez + 1) * CELL - (dz ? 0 : h), y0, y1: y0 + WALL_H };
      const p = add('wall', k, box, { axis, t, cols, rows: WALL_ROWS, open, sides, firm: [isPost(x - dx, z - dz), isPost(ex + dx, ez + dz)], core: shed ? 'plank' : out ? 'brick' : 'stud', holes: [], cells: cells.map(([a, b]) => a + b * N + k * NN) });      // cells of a wall count the storey, those of floors and hedges do not
      cells.forEach(([a, b], c) => {
        const s = struct[a + b * N + k * NN]; at[a + b * N + k * NN] = p.id;
        const mask = s === S.WINDOW ? (1 << TOP_ROW) - (1 << SILL_ROW) : s === S.DOOR ? (1 << TOP_ROW) - 1 : 0;
        for (let q = 0; q < 3; q++) open[c * 3 + q] = mask;
      });
    }
  }
  const span = (list, kind) => { for (const o of list) {
    const k = o.storey ?? 0, host = pieces[at[Math.floor(o.x / CELL - 1e-6) + Math.floor(o.z / CELL - 1e-6) * N + k * NN]], a = o.axis === 'x', c0 = Math.round(((a ? o.x - host.box.x0 : o.z - host.box.z0) - o.w / 2) / U), c1 = c0 + Math.round(o.w / U);
    const rows = kind === 'window' ? [SILL_ROW, TOP_ROW] : [0, TOP_ROW], along = [host.box[a ? 'x0' : 'z0'] + c0 * U, host.box[a ? 'x0' : 'z0'] + c1 * U], y = k * STOREY_H;
    const box = { ...host.box, [a ? 'x0' : 'z0']: along[0], [a ? 'x1' : 'z1']: along[1], y0: y + rows[0] * V, y1: y + rows[1] * V };
    const p = add(kind, k, box, { axis: o.axis, host: host.id, door: kind === 'door' ? o.id : -1, c0, c1, r0: rows[0], r1: rows[1], t: host.t, sides: host.sides });
    host.holes.push(p.id);
  } };
  span(level.doors, 'door'); span(level.windows, 'window');
  // floors and the roof: 2 m squares
  for (let k = 1; k <= K; k++) for (let bz = 0; bz < N; bz += TILE) for (let bx = 0; bx < N; bx += TILE) {
    const cells = [];
    for (let z = bz; z < bz + TILE; z++) for (let x = bx; x < bx + TILE; x++) {
      const i = x + z * N, there = k < K ? level.slab[i + k * NN] : level.slab[i + (k - 1) * NN] && (level.roomId[i + (k - 1) * NN] >= 0 || wallish(x, z, k - 1));
      if (there && !beam[i + k * NN]) cells.push(i);
    }
    if (!cells.length) continue;
    const xs = cells.map(i => i % N), zs = cells.map(i => (i / N) | 0), y1 = k * STOREY_H;
    add('slab', k, { x0: Math.min(...xs) * CELL, z0: Math.min(...zs) * CELL, x1: (Math.max(...xs) + 1) * CELL, z1: (Math.max(...zs) + 1) * CELL, y0: y1 - SLAB_H, y1 }, { cells, core: k === K ? 'roof' : 'joist', bx, bz });
  }
  for (const s of level.solids) if (s.kind === 'prop') {
    const { x0, y0, z0, x1, y1, z1 } = s, p = level.props[s.prop];
    add('prop', p.storey ?? 0, { x0, y0, z0, x1, y1, z1 }, { prop: p.id, spot: p.spot ?? -1 });
  }
  // hedges: runs of at most BUSHES cells; `at` does not know them, they are nobody's wall
  const taken = new Uint8Array(NN), bush = (x, z, k) => x < N && z < N && struct[x + z * N + k * NN] === S.HEDGE && !taken[x + z * N];
  for (let k = 0; k < K; k++) { taken.fill(0); for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!bush(x, z, k)) continue;
    const run = (dx, dz) => { let n = 1; while (n < BUSHES && bush(x + dx * n, z + dz * n, k)) n++; return n; }, nx = run(1, 0), nz = run(0, 1), a = nx >= nz, n = a ? nx : nz, cells = [];
    for (let i = 0; i < n; i++) { const c = x + (a ? i : i * N) + z * N; taken[c] = 1; cells.push(c); }
    add('hedge', k, { x0: x * CELL, z0: z * CELL, x1: (x + (a ? n : 1)) * CELL, z1: (z + (a ? 1 : n)) * CELL, y0: k * STOREY_H, y1: k * STOREY_H + HEDGE_H }, { axis: a ? 'x' : 'z', cells });
  } }
  for (const r of level.rails ?? []) {                                       // lies wholly on the side where the floor is
    const a = r.axis === 'x', edge = a ? r.z0 : r.x0, lo = r.side > 0 ? edge : edge - RAIL_T, y0 = r.storey * STOREY_H;
    add('rail', r.storey, a ? { x0: r.x0, x1: r.x1, z0: lo, z1: lo + RAIL_T, y0, y1: y0 + RAIL_H } : { z0: r.z0, z1: r.z1, x0: lo, x1: lo + RAIL_T, y0, y1: y0 + RAIL_H }, { axis: r.axis, rail: r.id, side: r.side });
  }
  // numbering of all hit points
  let code = 0;
  for (const p of pieces) {
    p.code0 = code;
    if (p.kind === 'wall') { p.nu = Math.ceil(p.cols * U_MM / QU); p.nv = 2700 / QV; p.codes = 2 * p.nu * p.nv; }
    else if (p.kind === 'slab') { p.nu = p.nv = TILE * 500 / QF; p.codes = 2 * p.nu * p.nv; }
    else p.codes = 8;
    code += p.codes;
  }
  pieces.slamBase = code; pieces.at = at; pieces.beam = beam; pieces.posts = posts; pieces.byStorey = Array.from({ length: K + 1 }, (_, k) => pieces.filter(p => p.storey === k));
  pieces.snapBase = code + 160 * 160 * K;
  if (pieces.snapBase + BAYS_KEPT > CODES) throw new Error('too many hit points');
  return pieces;
}

// ---- impacts <-> integers ------------------------------------------------------------------------------------------
/** The impact for a blow at (x, y, z) on a piece, coming from (fx, fy, fz). Wall: which side; furniture: which of 8 directions. */
export function hitCode(piece, x, y, z, fx, fy, fz) {
  const q = (v, step, n) => Math.max(0, Math.min(n - 1, Math.floor(v / step)));
  if (piece.kind === 'wall') {
    const a = piece.axis === 'x', side = (a ? fz - piece.z : fx - piece.x) > 0 ? 1 : 0;
    return piece.code0 + side * piece.nu * piece.nv + q(mm(a ? x - piece.box.x0 : z - piece.box.z0), QU, piece.nu) + piece.nu * q(mm(y - piece.box.y0), QV, piece.nv);
  }
  if (piece.kind === 'slab') return piece.code0 + (fy > piece.y ? 1 : 0) * 100 + q(mm(x - piece.bx * CELL), QF, piece.nu) + piece.nu * q(mm(z - piece.bz * CELL), QF, piece.nv);
  const dx = piece.x - fx, dz = piece.z - fz;                      // octant of the direction of the blow
  return piece.code0 + (dx > 0 ? 1 : 0) + (dz > 0 ? 2 : 0) + (Math.abs(dx) > Math.abs(dz) ? 4 : 0);
}
const slamCell = v => Math.max(0, Math.min(159, Math.floor(mm(v) / QS)));
/** From above the roof it is the top storey: the numbers after that belong to the bays. */
export const slamCode = (pieces, x, z, storey, reach = 0) => pieces.slamBase + slamCell(x) + 160 * slamCell(z) + 25600 * Math.max(0, Math.min(pieces.byStorey.length - 2, storey)) + CODES * Math.floor(reach / REACH_STEP);
export const snapCode = (pieces, bay) => pieces.snapBase + bay;
export const needOf = p => (p.kind === 'slab' ? BLOWS[p.core] : BLOWS[p.core] ?? 1);          // blows until there is a way through
/** Inverse, in mm: { slam, x, z, storey, reach (steps) } or { snap: bay } or { piece, side, u, v, blows } or { piece, dir }. */
export function decodeImpact(pieces, n) {
  const code = n % CODES;
  if (code >= pieces.snapBase) return { snap: code - pieces.snapBase };
  if (code >= pieces.slamBase) { const c = code - pieces.slamBase; return { slam: true, x: (c % 160) * QS + QS / 2, z: (Math.floor(c / 160) % 160) * QS + QS / 2, storey: Math.floor(c / 25600), reach: Math.floor(n / CODES) }; }
  let lo = 0, hi = pieces.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pieces[m].code0 <= code) lo = m; else hi = m - 1; }
  const piece = pieces[lo], c = code - piece.code0;
  if (piece.kind !== 'wall' && piece.kind !== 'slab') return { piece, dir: c };
  const half = piece.nu * piece.nv, qu = piece.kind === 'wall' ? QU : QF, qv = piece.kind === 'wall' ? QV : QF, r = c % half;
  return { piece, blows: Math.min(MAX_BLOWS, Math.floor(n / CODES) + 1), side: c >= half ? 1 : 0, u: (r % piece.nu) * qu + qu / 2, v: Math.floor(r / piece.nu) * qv + qv / 2 };
}

// ---- the ruin --------------------------------------------------------------------------------------------------------
export const SLAM_MM = 9000;
const FLAT_MM = 1500, POST_MM = 2500;                    // a slam has its full force up to here; posts within this distance go
const SHOCK = 40, SHOCK_FROM = 2000;                     // strain that a slam takes from the bays over it, 5 less per metre. It shakes the house only once it has come this far: a kid's blast never does
const KEEP = Object.assign(Array(99).fill(0), [75, 66, 54, 40, 26, 14, 6]);              // the corners of a house are its strongest parts
const PEEP = { brick: 170, stud: 210, plank: 190 }, WIDE = 640, CORE = 500, CORE_TOP = 12, RIM = 5;          // mm: where the peephole comes, how far the way reaches; energy that a blow leaves around it
const AIM = 750, WAY = 0x1ffe;                           // mm: blows this close belong to one place; rows that must be out for somebody to walk through
/** Energy of one blow where the way is to be, and where the peephole comes two blows earlier. */
const perBlow = need => [Math.ceil(FULL / need), Math.ceil(FULL / Math.max(1, need - 2))];
/** Whole root of a whole number. */
function isqrt(v) { let r = v, q = r + 1 >> 1; while (q < r) { r = q; q = r + Math.floor(v / r) >> 1; } return r; }

export class Ruin extends Structure() {
  constructor(level) {
    super(); this.level = level; this.pieces = getPieces(level); this.version = 0;
    this.dead = this.pieces.map(p => p.kind === 'wall' ? p.open.slice() : null);        // bit r of dead[piece][col] = unit is out
    this.energy = this.pieces.map(p => p.kind === 'wall' ? new Uint16Array(p.cols * WALL_ROWS) : null);
    const M = 2 * N, K = level.storeys;
    this.floorE = new Uint16Array(M * M * (K + 1)); this.floor = new Uint8Array(M * M * (K + 1));        // floor: 0 nothing, 1 there, 2 beam
    const { beam } = this.pieces;
    for (const p of this.pieces) if (p.kind === 'slab') for (const c of p.cells) this.quad(c, p.storey, i => { this.floor[i] = 1; });
    for (let i = N * N; i < beam.length; i++) if (beam[i]) this.quad(i % (N * N), Math.floor(i / N / N), j => { this.floor[j] = 2; });
    this.floor0 = this.floor.slice();
    this.gone = new Uint8Array(this.pieces.length); this.ver = new Uint32Array(this.pieces.length); this.boxCache = [];
    this.marks = this.pieces.map(() => null);                                  // impacts per piece, for drawing: plaster, cracks
    this.log = []; this.places = new Map();                                    // code -> its mark: { ..., blows }
    this.setUp(level);
  }
  quad(cell, k, fn) { const M = 2 * N, x = (cell % N) * 2, z = ((cell / N) | 0) * 2, o = M * M * k; fn(x + z * M + o); fn(x + 1 + z * M + o); fn(x + (z + 1) * M + o); fn(x + 1 + (z + 1) * M + o); }

  /** Back to the untouched house. Returns the pieces that were damaged: bodies, nav and pictures must hear that they are whole again. */
  reset() {
    const f = new Ruin(this.level), hurt = this.pieces.filter(p => this.ver[p.id] || this.gone[p.id] || this.marks[p.id]).map(p => p.id);
    f.version = this.version + 1; f.ver = this.ver; for (const id of hurt) f.ver[id]++;
    Object.assign(this, f); return hurt;
  }

  /**
   * Adopt the log of a snapshot. Returns { fresh, touched: Set of piece ids, broken: [ids of whole things newly gone], out: [[piece, col, row]] walls, [[piece, ux, uz]] floors,
   * snapped: [bay], fallen: [{ kind: 'beam' | 'post', storey, cx, cz, box }] }. Everything new is taken in first, then the house settles once.
   */
  sync(log) {
    let same = this.log.length <= log.length;
    for (let i = 0; same && i < this.log.length; i++) same = log[i] % CODES === this.log[i] % CODES && log[i] >= this.log[i];
    const c = { fresh: !same, touched: new Set(), broken: [], out: [], snapped: [], fallen: [] };
    if (!same) for (const id of this.reset()) c.touched.add(id);
    let news = false; for (let i = 0; i < log.length; i++) if (log[i] !== this.log[i]) { this.apply(log[i], this.log[i], c); news = true; }
    if (news) this.settle(c);
    this.log = log.slice();
    if (c.touched.size || c.snapped.length || c.fallen.length) this.version++;
    return c;
  }
  /** Entries that are not snaps. */
  get entries() { let n = 0; for (const e of this.log) if (e % CODES < this.pieces.snapBase) n++; return n; }
  /** Host side: one more blow. */
  hit(code) {
    const aimed = this.aim(code), i = this.log.findIndex(n => n % CODES === aimed), { kind } = decodeImpact(this.pieces, code).piece, wide = kind === 'wall' || kind === 'slab', log = this.log.slice();
    if (i >= 0) { if (wide && log[i] < CODES * (MAX_BLOWS - 1)) log[i] += CODES; } else if (this.entries < (wide ? PLACES : THINGS)) log.push(aimed);
    return this.sync(log);
  }
  /** Blows at about the same place add up: the oldest place within 0.75 m, on either side, until a way is open there; beside a doorway until the place has had all its blows. */
  aim(code) {
    const h = decodeImpact(this.pieces, code), p = h.piece; if (p?.kind !== 'wall' && p?.kind !== 'slab') return code;
    const near = m => (p.kind === 'wall' ? Math.abs(m.u - h.u) < AIM : (m.x - p.bx * 500 - h.u) ** 2 + (m.z - p.bz * 500 - h.v) ** 2 < AIM * AIM);      // floors: also on the square next to it
    for (const m of this.marks[p.id] ?? []) if (!m.slam && m.blows < MAX_BLOWS && near(m) && (m.blows < needOf(m.piece) || !this.isOpen(m.piece, m))) return m.n;
    return code;
  }
  /** Is there a way through at { u, v } (mm) of a wall or floor? Nothing more to be done with a bat there. */
  isOpen(p, { u, v }) {
    if (p.kind === 'slab') { for (const [a, b] of [[0, 0], [-300, 0], [300, 0], [0, -300], [0, 300]]) if (this.floor[Math.floor((p.bx * 500 + u + a) / F_MM) + Math.floor((p.bz * 500 + v + b) / F_MM) * 2 * N + p.storey * 4 * N * N] === 1) return false; return true; }
    const d = this.dead[p.id], wide = Math.min(5, p.cols);
    for (let c = 0; c + wide <= p.cols; c++) if (Math.abs((c + wide / 2) * U_MM - u) < 700) { let all = WAY; for (let i = 0; i < wide; i++) all &= d[c + i]; if (all === WAY) return true; }
    return false;
  }
  /** Would a blow with this code do anything? */
  isSpent(code) { const h = decodeImpact(this.pieces, code); return h.piece.kind === 'wall' || h.piece.kind === 'slab' ? this.isOpen(h.piece, h) : this.isGone(h.piece.id); }
  /** How many more blows a place takes, m = one of `marks`: on a wall that a slam or a blast has hit already it is fewer than BLOWS says. */
  left(m) {
    const p = m.piece, need = needOf(p), rest = Math.max(0, need - m.blows); if (p.kind !== 'wall' || !rest) return rest;
    const d = this.dead[p.id], e = this.energy[p.id], W = p.cols * U_MM, mid = Math.max(Math.min(CORE, W >> 1), Math.min(W - Math.min(CORE, W >> 1), m.u)), [way] = perBlow(need), wide = Math.min(5, p.cols); let least = rest;
    for (let c = 0; c + wide <= p.cols; c++) {
      if (Math.abs((c + wide / 2) * U_MM - m.u) >= 700) continue; let most = 0;
      for (let i = c; i < c + wide; i++) for (let r = 1; r <= CORE_TOP; r++) if (!(d[i] >> r & 1)) most = Math.max(most, Math.abs((i + 0.5) * U_MM - mid) <= CORE ? Math.ceil((FULL - e[i * WALL_ROWS + r]) / way) : rest);
      least = Math.min(least, most);
    }
    return least || rest;                                                      // 0: right beside a doorway, where there has always been a way
  }
  /** How far each place on a wall or floor has got: [{ u, v (mm), side, blows, need }]. */
  progress(id) { const need = needOf(this.pieces[id]); return (this.marks[id] ?? []).filter(m => !m.slam).map(({ u, v, side, blows }) => ({ u, v, side, blows, need })); }
  /** The wave of a slam has come `reach` metres far, or a blast reaches that far at once. A new place needs room in the log: `room` = entries it may hold, snaps not counted. */
  slamTo(code, reach, room = THINGS) {
    const k = this.log.findIndex(n => n % CODES === code % CODES), log = this.log.slice(), n = code % CODES + CODES * Math.floor(reach / REACH_STEP);
    if (k >= 0) log[k] = Math.max(n, log[k]); else if (this.entries < room) log.push(n); return this.sync(log);
  }
  /** Host side: a bay that gives way comes down. */
  snap(bay) { const n = snapCode(this.pieces, bay); return this.sync(this.log.includes(n) || this.log.length >= MAX_LOG ? this.log : [...this.log, n]); }

  apply(n, was, c) {
    const h = decodeImpact(this.pieces, n), p = h.piece;
    if (h.snap !== undefined) this.drop(this.frame.bays[h.snap], c);
    else if (h.slam) this.slam(h, was === undefined ? -1 : Math.floor(was / CODES), c);
    else if (p.kind !== 'wall' && p.kind !== 'slab') this.kill(p, c, n);
    else {
      const code = n % CODES, times = h.blows - (was === undefined ? 0 : Math.min(MAX_BLOWS, Math.floor(was / CODES) + 1)); let m = this.places.get(code);
      if (!m) { this.places.set(code, m = { ...h, n: code }); if (p.kind === 'wall') this.mark(p.id, m); else this.markFloor(m); }
      m.blows = h.blows;
      if (p.kind === 'wall') { this.batWall(h, code, times); c.touched.add(p.id); this.stale.walls.add(p.id); } else this.batFloor(h, code, times, c);
    }
  }
  mark(id, m) { (this.marks[id] ??= []).push(m); }
  kill(p, c, n = 0) { if (this.gone[p.id]) return; this.gone[p.id] = 1; this.blow ??= {}; this.blow[p.id] = n; c.broken.push(p.id); c.touched.add(p.id); if (p.host >= 0) c.touched.add(p.host); }

  /** `times` blows at one place. All land where the first one did: after BLOWS of them there is a way from the floor to above his head, two blows before that a peephole. */
  batWall(h, n, times) {
    const p = h.piece, e = this.energy[p.id], peep = PEEP[p.core], W = p.cols * U_MM, mid = Math.max(Math.min(CORE, W >> 1), Math.min(W - Math.min(CORE, W >> 1), h.u)), [way, hole] = perBlow(needOf(p));
    const c0 = Math.min(p.cols - 1, Math.floor(h.u / U_MM)), r0 = Math.min(WALL_ROWS - 1, Math.floor(h.v / V_MM));
    const c1 = c0 + (c0 === 0 ? 1 : c0 === p.cols - 1 ? -1 : hash(c0, r0, n) & 1 ? 1 : -1), r2 = r0 + (r0 === 0 ? 1 : r0 === WALL_ROWS - 1 ? -1 : hash(r0, c0, n) & 2 ? 1 : -1), c2 = hash(c0 + r0, 5, n) & 1 ? c0 : c1;      // never one tidy brick: three halves around the corner
    for (let c = 0; c < p.cols; c++) for (let r = 0; r < WALL_ROWS; r++) {
      const brick = p.core === 'brick' ? c + (r & 1) >> 1 : c, x = (c + 0.5) * U_MM, du = Math.abs(x - h.u), dv = (r + 0.5) * V_MM - h.v;
      const k = 190 + (hash(brick, r, n) >> 1), near = (du * du + dv * dv) * k / 256, w = dv < 0 ? dv * 0.42 : dv * 0.52, rough = 150 + (patches(Math.round(x), Math.round((r + 0.5) * V_MM), 420, p.id * 64 + (n & 63)) * 5 >> 3), wide = (du * du + w * w) * rough / 256;
      e[c * WALL_ROWS + r] += times * (near < peep * peep || (r === r0 && (c === c0 || c === c1)) || (r === r2 && c === c2) ? hole : wide < WIDE * WIDE || (r <= CORE_TOP && Math.abs(x - mid) <= CORE) ? way : wide < WIDE * WIDE * 1.8 ? RIM : 0);
    }
  }
  batFloor(h, n, times, c) {
    const p = h.piece, M = 2 * N, k = p.storey, x = p.bx * 500 + h.u, z = p.bz * 500 + h.v, [way, hole] = perBlow(needOf(p));
    for (let uz = Math.floor((z - 1000) / F_MM); uz <= (z + 1000) / F_MM; uz++) for (let ux = Math.floor((x - 1000) / F_MM); ux <= (x + 1000) / F_MM; ux++) {
      if (ux < 0 || uz < 0 || ux >= M || uz >= M) continue;
      const dx = (ux + 0.5) * F_MM - x, dz = (uz + 0.5) * F_MM - z, d = (dx * dx + dz * dz) * (170 + (hash(ux, uz, n) >> 1)) / 256;
      this.floorE[ux + uz * M + k * M * M] += times * (d < 230 * 230 ? hole : d < 780 * 780 ? way : 0);
    }
    const bay = this.frame.bayAt[Math.floor(x / 500) + Math.floor(z / 500) * N + k * N * N]; if (bay >= 0) this.blows[bay] += times;
    this.stale.floors[k] ||= 1; for (const q of this.around(k, x, z)) c.touched.add(q.id);
  }
  /** The squares of floor that show a blow at (x, z). */
  around(k, x, z) { return this.pieces.byStorey[k].filter(q => q.kind === 'slab' && q.box.x0 * 1000 < x + 900 && q.box.x1 * 1000 > x - 900 && q.box.z0 * 1000 < z + 900 && q.box.z1 * 1000 > z - 900); }
  markFloor(m) { const { piece: p } = m; m.x = p.bx * 500 + m.u; m.z = p.bz * 500 + m.v; for (const q of this.around(p.storey, m.x, m.z)) this.mark(q.id, m); }
  /** The wave has come from step `was` to step h.reach. */
  slam(h, was, c) {
    const r0 = was * 250, r1 = h.reach * 250, seed = h.x / QS + h.z / QS * 160 | 0, R = SLAM_MM, reached = d2 => d2 <= r1 * r1 && (was < 0 || d2 > r0 * r0);
    const boxD2 = b => { const dx = Math.max(mm(b.x0) - h.x, 0, h.x - mm(b.x1)), dz = Math.max(mm(b.z0) - h.z, 0, h.z - mm(b.z1)); return dx * dx + dz * dz; };
    const farD2 = b => { const dx = Math.max(h.x - mm(b.x0), mm(b.x1) - h.x), dz = Math.max(h.z - mm(b.z0), mm(b.z1) - h.z); return dx * dx + dz * dz; };
    if (r1 > R || (was >= 0 && r0 >= R) || h.storey >= this.level.storeys) return;             // the log comes from another machine: it may name places this map does not have
    for (const p of this.pieces.byStorey[h.storey]) {
      const d2 = boxD2(p.box);
      if (d2 > r1 * r1) continue;
      if (p.kind === 'wall') {
        if (was >= 0 && farD2(p.box) <= r0 * r0) continue;
        const a = p.axis === 'x', e = this.energy[p.id], first = was < 0 || d2 > r0 * r0;
        if (first) this.mark(p.id, { slam: true, x: h.x, z: h.z, n: seed });
        for (let col = 0; col < p.cols; col++) {
          const u = Math.round((col + 0.5) * U_MM), x = a ? mm(p.box.x0) + u : mm(p.x), z = a ? mm(p.z) : mm(p.box.z0) + u, D = (x - h.x) ** 2 + (z - h.z) ** 2;
          if (!reached(D)) continue;
          const force = 165 - Math.floor(Math.max(0, isqrt(D) - FLAT_MM) * 42 / 1000);           // ways to about 3 m, holes and cracks beyond
          for (let r = 0; r < WALL_ROWS; r++) {
            const rough = patches(x + z, r * 169 + 9000, 520, seed + p.id) + (hash(col >> 1, r, seed) >> 2), stub = r === 0 && hash(col >> 1, p.id, seed + 7) < 120;             // one row: 0.17 m, bodies step over it
            e[col * WALL_ROWS + r] += stub ? 40 : Math.max(0, force + ((rough - 160) >> 1) - (r > 11 ? 14 : 0) - KEEP[Math.min(col, p.cols - 1 - col)] - (p.open[col - 1] || p.open[col + 1] ? 25 : 0));
          }
        }
        c.touched.add(p.id); this.stale.walls.add(p.id);
      } else if (p.kind !== 'slab' && reached(d2)) this.kill(p, c, -1);
    }
    const shaken = d2 => reached(Math.max(d2, SHOCK_FROM * SHOCK_FROM));
    for (const b of this.frame.bays) if (b.storey === h.storey + 1) { const d2 = boxD2(b.box); if (shaken(d2)) this.shock[b.id] += Math.max(0, SHOCK - Math.floor(isqrt(d2) * 5 / 1000)); }
    const near = Math.min(POST_MM, r1);
    this.pieces.posts.forEach((o, i) => { if (o.storey === h.storey && ((o.cx + 0.5) * 500 - h.x) ** 2 + ((o.cz + 0.5) * 500 - h.z) ** 2 <= near * near) this.losePost(i, c); });
    // his own floor and the ceiling over him suffer in patches
    const M = 2 * N, { bays, bayAt } = this.frame;                            // the floor round the stairs only cracks
    for (const k of [h.storey, h.storey + 1]) {
      if (k < 1 || k >= this.pieces.byStorey.length) continue;
      const share = 90, lim = Math.min(r1, R * 0.7), hit = k => Math.floor((k + 0.5) * F_MM);
      for (let uz = Math.floor((h.z - lim) / F_MM); uz <= (h.z + lim) / F_MM; uz++) for (let ux = Math.floor((h.x - lim) / F_MM); ux <= (h.x + lim) / F_MM; ux++) {
        const x = hit(ux), z = hit(uz), D = (x - h.x) ** 2 + (z - h.z) ** 2;
        if (!reached(D) || D > (R * 0.7) ** 2 || (k === h.storey && D < 1100 * 1100)) continue;
        const bay = ux < 0 || uz < 0 || ux >= M || uz >= M ? -1 : bayAt[(ux >> 1) + (uz >> 1) * N + k * N * N]; if (bay < 0 || bays[bay].hall) continue;
        this.floorE[ux + uz * M + k * M * M] += patches(x, z, 1100, seed + k) + (hash(ux, uz, seed) >> 3) - 16 + Math.floor(60 * D / (R * R * 0.49)) < share ? 110 : 20;
      }
      for (const p of this.pieces.byStorey[k]) if (p.kind === 'slab') { const d2 = boxD2(p.box); if (d2 <= (R * 0.7) ** 2 && reached(d2)) { this.mark(p.id, { slam: true, x: h.x, z: h.z, n: seed }); c.touched.add(p.id); } }
      this.stale.floors[k] ||= 1;
    }
  }

  settleWall(p, c) {
    const e = this.energy[p.id], dead = this.dead[p.id], C = p.cols, was = dead.slice(), { cells, firm } = this.footing(p), foot = col => cells[col / 3 | 0] & 1, top = col => cells[col / 3 | 0] & 2, sound = cells.every(v => v & 1);
    for (let col = 0; col < C; col++) for (let r = 0; r < WALL_ROWS; r++) if (e[col * WALL_ROWS + r] >= FULL) dead[col] |= 1 << r;
    const has = (col, r) => col >= 0 && col < C && r >= 0 && !(dead[col] >> r & 1), ok = new Uint16Array(C);
    if (p.core === 'brick') for (let again = true; again;) {                 // until nothing more falls: only then is the result independent of the order of the blows
      ok.fill(0);
      for (let r = 0; r < WALL_ROWS; r++) {
        for (let col = 0; col < C; col++) {                                  // every brick rests on the one or two bricks under it, or is keyed into a post
          const first = col - (col + r & 1), a = first, b = first + 1;
          if (has(col, r) && ((r === 0 && foot(col)) || (r > 0 && [a, b].some(q => has(q, r) && (ok[q] >> r - 1 & 1))) || (firm[0] && first <= 0 && has(0, r) && col <= 1) || (firm[1] && first + 1 >= C - 1 && has(C - 1, r) && col >= C - 2))) ok[col] |= 1 << r;
        }
        if (r === TOP_ROW) this.span(p, firm, r, has, ok);                    // lintels carry what is over an opening
        if (r === 0 && !sound) this.bridge(p, firm, has, ok, foot);
      }
      again = false; for (let col = 0; col < C; col++) { const d = ~ok[col] & 0xffff; if (d !== dead[col]) { dead[col] = d; again = true; } }
    } else {
      const post = new Uint16Array(C);                                         // studs (one per cell) hold as long as they reach the floor or the beam above
      for (let col = 0; col < C; col++) {
        if (p.core === 'stud' ? col % 3 !== 1 : false) continue;
        if (foot(col)) for (let r = 0; r < WALL_ROWS && has(col, r); r++) post[col] |= 1 << r;
        if (top(col)) for (let r = WALL_ROWS - 1; r >= 0 && has(col, r); r--) post[col] |= 1 << r;
      }
      // Laths and boards hang on them, and on the posts at the ends (a long wall is made of several pieces: the piece next door holds nothing), but reach only so far beyond.
      for (let r = 0; r < WALL_ROWS; r++) for (const d of [1, -1]) for (let i = 0, far = LATH; i < C; i++) {
        const col = d > 0 ? i : C - 1 - i; if (!has(col, r)) { far = LATH; continue; }
        far = post[col] >> r & 1 || (!i && firm[d > 0 ? 0 : 1]) ? 0 : far + 1; if (far < LATH) ok[col] |= 1 << r;
      }
    }
    let gone = 0;
    for (let col = 0; col < C; col++) {
      dead[col] = ~ok[col] & 0xffff;
      for (let r = 0, d = dead[col] & ~was[col]; d; r++, d >>= 1) if (d & 1) { c.out.push([p.id, col, r]); gone++; }
    }
    if (gone) { this.boxCache[p.id] = null; this.ver[p.id]++; }
    for (const id of p.holes) {                                               // doors and windows fall out of a wall that has gone around them
      const q = this.pieces[id]; if (this.gone[id]) continue;
      let all = 0, left = 0;
      for (const col of [q.c0 - 1, q.c1]) for (let r = q.r0; r < q.r1; r++) { all++; if (col < 0 || col >= C || !(dead[col] >> r & 1)) left++; }
      if (left * 2 < all) this.kill(q, c);
    }
  }
  /** Bricks over a missing footing stay up as long as they are within 6 half bricks of one that is still there. */
  bridge(p, firm, has, ok, foot) {
    for (let col = 0; col < p.cols;) {
      if (!has(col, 0)) { col++; continue; }
      let end = col, held = firm[0] && col === 0; while (has(end, 0)) { held ||= ok[end] & 1; end++; } held ||= firm[1] && end === p.cols;
      for (; col < end; col++) if (held) for (let d = 1; d <= 6; d++) if ((has(col - d, 0) && foot(col - d)) || (has(col + d, 0) && foot(col + d))) { ok[col] |= 1; break; }
    }
  }
  span(p, firm, r, has, ok) {
    for (let col = 0; col < p.cols;) {
      if (!has(col, r)) { col++; continue; }
      let end = col, held = firm[0] && col === 0; while (has(end, r)) { held ||= ok[end] >> r & 1; end++; } held ||= firm[1] && end === p.cols;
      const over = Array.from({ length: end - col }, (_, i) => p.open[col + i] >> r - 1 & 1);
      for (let i = 0; col < end; col++, i++) if (held && over[i]) ok[col] |= 1 << r;
    }
  }
  /** How far from its nearest beam (in units, through the floor itself) a unit may hang: 2.5 m, or 1 m more than in the whole house. */
  reach(k) {
    const M = 2 * N, o = k * M * M, f = this.floor0, lim = new Uint8Array(M * M).fill(255); let edge = [];
    for (let i = 0; i < M * M; i++) if (f[o + i] === 2) { lim[i] = 0; edge.push(i); }
    for (let d = 2; edge.length; d++) { const next = []; for (const i of edge) for (const j of [i - 1, i + 1, i - M, i + M]) if (f[o + j] === 1 && lim[j] === 255) { lim[j] = Math.min(250, Math.max(11, d + 4)); next.push(j); } edge = next; }
    return lim;
  }
  /** A floor holds as long as a short enough way to a beam is left. Units beyond their limit do not carry others, so the result depends only on what was broken. */
  settleFloor(k, c, hard = false) {
    const M = 2 * N, o = k * M * M, { floor, floorE } = this, fell = [];
    let b = this.bounds?.[k];
    if (!b) { b = { x0: M, z0: M, x1: 0, z1: 0 }; for (let i = 0; i < M * M; i++) if (this.floor0[o + i]) { const x = i % M, z = (i / M) | 0; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z); } (this.bounds ??= [])[k] = b; }
    for (let z = b.z0; z <= b.z1; z++) for (let i = b.x0 + z * M, end = b.x1 + z * M; i <= end; i++) if (floorE[o + i] >= FULL && floor[o + i] === 1) { floor[o + i] = 0; fell.push(i); }
    if (!fell.length && !hard) return;                                         // what held before still holds
    const dist = (this.dist ??= new Uint8Array(M * M)).fill(0), edge = (this.edge ??= new Int32Array(M * M)); let n = 0;
    for (let z = b.z0; z <= b.z1; z++) for (let i = b.x0 + z * M, end = b.x1 + z * M; i <= end; i++) if (floor[o + i] === 2) { dist[i] = 1; edge[n++] = i; }
    const lim = (this.lims ??= [])[k] ??= this.reach(k);
    for (let q = 0; q < n; q++) { const i = edge[q], d = dist[i] + 1; for (let s = 0; s < 4; s++) { const j = s === 0 ? i - 1 : s === 1 ? i + 1 : s === 2 ? i - M : i + M; if (floor[o + j] === 1 && !dist[j] && d <= lim[j]) { dist[j] = d; edge[n++] = j; } } }
    for (let z = b.z0; z <= b.z1; z++) for (let x = b.x0; x <= b.x1; x++) { const i = x + z * M; if (floor[o + i] === 1 && !dist[i] && lim[i] !== 255) { floor[o + i] = 0; fell.push(i); } }
    if (!fell.length) return;
    const cells = new Set(); for (const i of fell) { this.lose(i, k, c); cells.add((i % M >> 1) + (((i / M) | 0) >> 1) * N); }
    this.stale.fell[k] = 1; for (const i of cells) this.touchCell(i + k * N * N);
  }
  /** Unit i of storey k has fallen. */
  lose(i, k, c) {
    const M = 2 * N, owner = this.owner ??= (() => { const m = new Map(); for (const p of this.pieces) if (p.kind === 'slab') m.set(p.storey * 10000 + (p.bx / TILE) + (p.bz / TILE) * 100, p.id); return m; })();
    const x = i % M, z = (i / M) | 0, id = owner.get(k * 10000 + (x >> 3) + (z >> 3) * 100); c.out.push([id, x, z]); c.touched.add(id); this.boxCache[id] = null; this.ver[id]++;
  }
  /** Furniture and rails go down when a third of the floor under them has gone, rails also when they stick out more than a metre. The beam at the wall does not count for furniture: what stands on nothing else needs the floor beside it. */
  dropThings(k, c) {
    const M = 2 * N, o = k * M * M;
    for (const p of this.pieces.byStorey[k] ?? []) {
      const prop = p.kind === 'prop'; if ((!prop && p.kind !== 'rail') || this.gone[p.id]) continue;
      let all = 0, left = 0;
      for (let m = 0; !all && m <= (prop ? 2 : 0); m += 2) for (let z = Math.floor(p.box.z0 / F + 1e-6) - m; z < p.box.z1 / F + m - 1e-6; z++) for (let x = Math.floor(p.box.x0 / F + 1e-6) - m; x < p.box.x1 / F + m - 1e-6; x++) {
        const f = this.floor[o + x + z * M]; if (prop && (f === 2 || !this.floor0[o + x + z * M])) continue; all++; if (f) left++;
      }
      if (left * 3 < all * 2 || (!prop && all - left > 4)) this.kill(p, c);     // with half of it over the hole it would hang in the air, and a long rail with more than a metre
    }
  }

  isGone(id) { return !!this.gone[id]; }
  /** Nothing has ever hit it, or a shorter log has made it whole again. */
  isWhole(id) {
    const p = this.pieces[id];
    if (this.marks[id] || this.gone[id]) return false;
    if (p.kind === 'wall') return p.open.every((v, c) => v === this.dead[id][c]);
    return p.kind !== 'slab' || p.cells.every(c => !this.slabOpen(p.storey, c));
  }
  /** What bodies and rays collide with: null = untouched, [] = gone, else at most MAX_BOXES boxes. */
  boxes(id) {
    const p = this.pieces[id];
    if (p.kind !== 'wall' && p.kind !== 'slab') return this.gone[id] ? [] : null;
    if (!this.ver[id]) return null;
    return (this.boxCache[id] ??= p.kind === 'wall' ? this.wallBoxes(p) : this.floorBoxes(p));
  }
  wallBoxes(p) {
    const dead = this.dead[p.id], a = p.axis === 'x', B = p.box;
    return rects(p.cols, WALL_ROWS, (c, r) => !(dead[c] >> r & 1)).map(([c0, r0, c1, r1]) => (a
      ? { x0: B.x0 + c0 * U, x1: B.x0 + c1 * U, z0: B.z0, z1: B.z1, y0: B.y0 + r0 * V, y1: B.y0 + r1 * V }
      : { z0: B.z0 + c0 * U, z1: B.z0 + c1 * U, x0: B.x0, x1: B.x1, y0: B.y0 + r0 * V, y1: B.y0 + r1 * V }));
  }
  floorBoxes(p) {
    const M = 2 * N, o = p.storey * M * M, X = p.bx * 2, Z = p.bz * 2;
    return rects(TILE * 2, TILE * 2, (x, z) => this.floor[o + X + x + (Z + z) * M] === 1).map(([x0, z0, x1, z1]) => ({ x0: (X + x0) * F, x1: (X + x1) * F, z0: (Z + z0) * F, z1: (Z + z1) * F, y0: p.box.y0, y1: p.box.y1 }));
  }
  /** Is the piece still there at this point? */
  holdsAt(p, x, y, z) {
    const b = p.box; if (x < b.x0 || x >= b.x1 || y < b.y0 || y >= b.y1 || z < b.z0 || z >= b.z1) return false;
    if (p.kind === 'slab') return this.floor[Math.floor(x / F) + Math.floor(z / F) * 2 * N + p.storey * 4 * N * N] >= 1;
    if (p.kind !== 'wall') return !this.gone[p.id];
    return !(this.dead[p.id][Math.min(p.cols - 1, Math.floor((p.axis === 'x' ? x - b.x0 : z - b.z0) / U))] >> Math.min(WALL_ROWS - 1, Math.floor((y - b.y0) / V)) & 1);
  }
  /** How much of a wall cell between 0.34 and 2.4 m has been broken open: 0 = as built (also for doors and windows), 1 = nothing left. */
  cellOpen(storey, cell) {
    const i = cell % (N * N) + storey * N * N, id = this.pieces.at[i] ?? -1; if (id < 0) return 0;
    const p = this.pieces[id], d = this.dead[id], c0 = (p.axis === 'x' ? i % N - Math.round(p.box.x0 / CELL) : Math.floor(i % (N * N) / N) - Math.round(p.box.z0 / CELL)) * 3; let n = 0;
    for (let c = c0; c < c0 + 3; c++) {
      const hole = p.holes.find(h => c >= this.pieces[h].c0 && c < this.pieces[h].c1), free = hole !== undefined && this.gone[hole] ? 0 : p.open[c];
      for (let r = 2; r < 14; r++) if ((d[c] & ~free) >> r & 1) n++;
    }
    return n / 36;
  }
  /** Share of the floor of a cell that has fallen. */
  slabOpen(storey, cell) { let had = 0, left = 0; this.quad(cell % (N * N), storey, i => { if (this.floor0[i]) had++; if (this.floor[i]) left++; }); return had ? 1 - left / had : 0; }
  /** What one can see through, as at most 4 rectangles in the middle of the wall or floor, each a little larger than the real hole. Doors and windows are not in it. */
  holes(p) {
    const M = 2 * N, B = p.box, R = 0.1;
    if (p.kind === 'slab') {
      let x0 = 99, z0 = 99, x1 = -1, z1 = -1; const o = p.storey * M * M + p.bx * 2 + p.bz * 2 * M;
      for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) { const i = o + x + z * M; if (this.floor0[i] === 1 && !this.floor[i]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); z0 = Math.min(z0, z); z1 = Math.max(z1, z + 1); } }
      if (x1 < 0) return [];
      const X = p.bx * CELL, Z = p.bz * CELL, y = (B.y0 + B.y1) / 2, a = X + x0 * F - R, b = X + x1 * F + R, c = Z + z0 * F - R, d = Z + z1 * F + R;
      return [{ corners: [[a, y, c], [b, y, c], [b, y, d], [a, y, d]] }];
    }
    if (p.kind !== 'wall') return [];
    const d = this.dead[p.id], list = [];                                       // [c0, r0, c1, r1]
    for (let c = 0; c < p.cols; c++) {
      const lost = d[c] & ~p.open[c]; if (!lost) continue;
      const r0 = 31 - Math.clz32(lost & -lost), r1 = 32 - Math.clz32(lost), last = list.at(-1);
      if (last && last[2] === c) { last[1] = Math.min(last[1], r0); last[2]++; last[3] = Math.max(last[3], r1); } else list.push([c, r0, c + 1, r1]);
    }
    while (list.length > 4) { let k = 1; for (let i = 2; i < list.length; i++) if (list[i][0] - list[i - 1][2] < list[k][0] - list[k - 1][2]) k = i; const [q] = list.splice(k, 1), a = list[k - 1]; a[2] = q[2]; a[1] = Math.min(a[1], q[1]); a[3] = Math.max(a[3], q[3]); }
    return list.map(([c0, r0, c1, r1]) => { const a = p.axis === 'x', u0 = c0 * U - R, u1 = c1 * U + R, y0 = Math.max(B.y0, B.y0 + r0 * V - R), y1 = Math.min(B.y1, B.y0 + r1 * V + R); return { corners: [[u0, y0], [u1, y0], [u1, y1], [u0, y1]].map(([u, y]) => (a ? [B.x0 + u, y, p.z] : [p.x, y, B.z0 + u])) }; });
  }
  /** Small number that must be equal on all machines. */
  checksum() {
    let h = 7;
    const add = v => { h = Math.imul(h ^ v, 0x01000193) >>> 0; };
    for (const d of this.dead) if (d) d.forEach(add);
    this.floor.forEach((v, i) => { if (v !== this.floor0[i]) add(i); }); this.gone.forEach((g, i) => { if (g) add(i); }); this.postGone.forEach((g, i) => { if (g) add(i); });
    for (const b of this.frame.bays) add(this.strain(b.id));
    return h;
  }
}

/** Covers a bit pattern with few rectangles, biggest first; what is left over when MAX_BOXES are used up is crumbs. */
export function rects(W, H, on) {
  const left = new Uint8Array(W * H), out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) left[x + y * W] = on(x, y) ? 1 : 0;
  const high = new Uint8Array(W);
  while (out.length < MAX_BOXES) {
    let best = 0, rect = null;
    high.fill(0);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      high[x] = left[x + y * W] ? high[x] + 1 : 0;
      for (let w = 1, h = high[x]; h && w <= x + 1; w++) { h = Math.min(h, high[x - w + 1]); if (w * h > best) { best = w * h; rect = [x - w + 1, y - h + 1, x + 1, y + 1]; } }
    }
    if (!rect) break;
    out.push(rect);
    for (let y = rect[1]; y < rect[3]; y++) for (let x = rect[0]; x < rect[2]; x++) left[x + y * W] = 0;
  }
  return out;
}
