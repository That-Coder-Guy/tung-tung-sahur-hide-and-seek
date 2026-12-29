// What holds the house up. Floors and roofs are cut into bays, each lying on the ring beams around it; the beams lie on walls and posts.
// Everything here is a pure integer function of the ruin (fracture.js), and more damage only ever takes support away. So every peer finds
// the same strain in every bay without a byte on the wire, in whatever order it learns of the blows.
//
//   strain   256 = as built, 0 = nothing holds it. The weakest of eight directions decides: a floor tips to the side where its wall is gone.
//   phase    0 fine, 1 sagging, 2 critical, 3 giving way (the host lets it snap two seconds later, see collapse.js), 4 down
//   hall     the bays round the stairs crack and sag, but they never come down: no storey is ever cut off, no child has nowhere to go
import { CELL, GRID as N, STOREY_H, SLAB_H, WALL_H, STRUCT as S } from './constants.js';
import { getPieces, hash, WALL_ROWS, F } from './fracture.js';

export const STRAIN = { WHOLE: 256, SAGGING: 160, CRITICAL: 96, GIVES: 48, BLOW: 16 };       // BLOW: what a blow against a floor or ceiling takes, wherever on the bay it lands
export const PHASE_OF = { FINE: 0, SAGGING: 1, CRITICAL: 2, GIVING: 3, DOWN: 4 };
const POST = 9, SOFT = 1, RUBBLE = 6;                    // what a post bears (a cell of whole wall: 3) and a neighbouring floor; weight of a cell of rubble
const MAX_CELLS = 96, MAX_LONG = 10, MAX_HALL = 120;     // cells: longer rooms have a girder in the middle; more hall than this is not needed
const PLATE = 16, PLATE_LONG = 6;                        // cells: the pieces a floor breaks into
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const NN = N * N, M = 2 * N, MM = M * M;
const cx = i => i % N, cz = i => (i % NN) / N | 0;

// ---- the untouched house -------------------------------------------------------------------------------------------
const cache = new WeakMap();
/**
 * { bays, bayAt, base, postAt, safe }. Cells are numbered x + z * 80 + storey * 6400, where storey k (1 .. K) is the floor on top of storey k - 1; K is the roof.
 * bay = { id, storey, cells, n, box (m), rect [x0, z0, x1, z1] (cells), edge, soft, next, under, things, ring, load, S0, hall, plates }
 */
export function getFrame(level) { let f = cache.get(level); if (!f) cache.set(level, f = build(level)); return f; }

function build(level) {
  const pieces = getPieces(level), K = level.storeys, { beam, at, posts } = pieces;
  const base = new Uint8Array(NN * (K + 1)), postAt = new Int32Array(NN * K).fill(-1), safe = new Uint8Array(NN * (K + 1)), bayAt = new Int32Array(NN * (K + 1)).fill(-1);
  posts.forEach((o, i) => { postAt[o.cx + o.cz * N + o.storey * NN] = i; });
  for (const p of pieces) if (p.kind === 'slab') for (const c of p.cells) base[c + p.storey * NN] = 1;
  for (let i = NN; i < beam.length; i++) if (beam[i]) base[i] = 2;
  for (const [, t] of level.links ?? []) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const i = t + dx + dz * N; if (level.slab[i]) safe[i] = 1; }

  const bays = [], taken = new Uint8Array(base.length), near4 = [1, -1, N, -N];
  const cut = (storey, cells) => {
    let x0 = N, z0 = N, x1 = 0, z1 = 0; for (const c of cells) { x0 = Math.min(x0, cx(c)); x1 = Math.max(x1, cx(c) + 1); z0 = Math.min(z0, cz(c)); z1 = Math.max(z1, cz(c) + 1); }
    const w = x1 - x0, d = z1 - z0;
    if (cells.length > MAX_CELLS && Math.max(w, d) >= MAX_LONG) { const of = w >= d ? cx : cz, m = w >= d ? x0 + (w >> 1) : z0 + (d >> 1); cut(storey, cells.filter(c => of(c) < m)); cut(storey, cells.filter(c => of(c) >= m)); return; }
    const id = bays.length, y1 = storey * STOREY_H; for (const c of cells) bayAt[c] = id;
    bays.push({ id, storey, cells, n: cells.length, rect: [x0, z0, x1, z1], box: { x0: x0 * CELL, z0: z0 * CELL, x1: x1 * CELL, z1: z1 * CELL, y0: y1 - SLAB_H, y1 }, edge: [], soft: [], hall: false });
  };
  for (let i = NN; i < base.length; i++) {
    if (base[i] !== 1 || taken[i]) continue;
    const cells = [i], k = i / NN | 0, room = level.roomId[i - NN]; taken[i] = 1;
    for (const c of cells) for (const d of near4) { const j = c + d; if (base[j] === 1 && !taken[j] && (j / NN | 0) === k && level.roomId[j - NN] === room) { taken[j] = 1; cells.push(j); } }
    cut(k, cells);
  }

  const halls = new Set(); for (let i = NN; i < NN * K; i++) if (safe[i] && level.roomId[i] >= 0) halls.add(level.roomId[i]);
  const spread = b => b.cells.some(c => { for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (safe[c + dx + dz * N]) return true; return false; });
  const hall = bays.filter(b => b.storey < K && b.cells.some(c => halls.has(level.roomId[c]))), roomy = hall.reduce((n, b) => n + b.n, 0) > MAX_HALL;
  for (const b of hall) b.hall = !roomy || spread(b);

  for (const b of bays) {
    let sx = 0, sz = 0; for (const c of b.cells) { sx += cx(c); sz += cz(c); }
    const { n, storey: k } = b, edges = new Map(), ring = new Set(), next = new Set(), under = new Map(), way = (x, z) => DIRS.map(([a, c]) => Math.max(0, (x * n - sx) * a + (z * n - sz) * c));      // lever arms, times n: whole numbers
    let walls = 0;
    for (const c of b.cells) {
      if (k < K && [S.WALL, S.WINDOW, S.DOOR].includes(level.struct[c])) walls++;
      const q = k > 1 ? bayAt[c - NN] : -1; if (q >= 0) under.set(q, (under.get(q) ?? 0) + 1);
      for (const d of near4) {
        const e = c + d; if ((e / NN | 0) !== k) continue;
        if (base[e] === 2) { const o = edges.get(e); if (o) o.by.push(c); else { edges.set(e, { cell: e, by: [c], arm: way(cx(e), cz(e)) }); b.edge.push(edges.get(e)); } }
        if (bayAt[e] >= 0 && bayAt[e] !== b.id) { next.add(bayAt[e]); b.soft.push({ bay: bayAt[e], arm: way(cx(c), cz(c)) }); }
      }
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const e = c + dx + dz * N; if (base[e] === 2) ring.add(e); }
    }
    for (const e of edges.keys()) for (const d of near4) { const q = bayAt[e + d]; if (q >= 0 && q !== b.id && (e + d) / NN >= k && (e + d) / NN < k + 1) next.add(q); }
    b.next = [...next]; b.ring = [...ring]; b.under = [...under]; b.load = 8 * n + 16 * walls;
    const own = (x0, z0, x1, z1) => { let all = 0, mine = 0; for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { all++; if (bayAt[x + z * N + k * NN] === b.id) mine++; } return [mine, all]; };
    b.things = []; for (const p of pieces) if (p.kind === 'prop' && p.storey === k - 1) { const [mine, all] = own(Math.floor(p.box.x0 / CELL + 1e-6), Math.floor(p.box.z0 / CELL + 1e-6), Math.ceil(p.box.x1 / CELL - 1e-6), Math.ceil(p.box.z1 / CELL - 1e-6)); if (mine * 2 >= all) b.things.push(p.id); }
    b.plates = plates(b, own);
  }
  const f = { bays, bayAt, base, postAt, safe };
  for (const b of bays) { b.S0 = sides(f, pieces, b, i => (i < 0 ? 0 : pieces[i].open), () => true, () => false, () => false); b.most = Math.max(...b.S0); }
  return f;
}

/** The slabs a bay breaks into: its box cut in halves with a little chance, until they are small. { x0, z0, x1, z1 } in cells, n = how many of them are floor. */
function plates(b, own) {
  const out = [], cut = (x0, z0, x1, z1) => {
    const w = x1 - x0, d = z1 - z0, [n, all] = own(x0, z0, x1, z1); if (!n) return;
    if (n <= PLATE && Math.max(w, d) <= PLATE_LONG) { if (n * 2 >= all) out.push({ x0, z0, x1, z1, n }); return; }
    const at = size => Math.max(1, Math.min(size - 1, (size >> 1) + hash(x0, z0, b.id) % 3 - 1));
    if (w >= d) { const m = x0 + at(w); cut(x0, z0, m, z1); cut(m, z0, x1, z1); } else { const m = z0 + at(d); cut(x0, z0, x1, m); cut(x0, m, x1, z1); }
  };
  cut(...b.rect); return out;
}

// ---- strain ----------------------------------------------------------------------------------------------------------
/** What the wall cell or post under the beam cell i still bears: 0 .. 3 = its narrowest row, POST for posts and for the landings of the stairs. */
function bears(f, pieces, i, deadOf, postGone) {
  if (f.safe[i]) return POST;
  const u = i - NN, p = f.postAt[u]; if (p >= 0) return postGone(p) ? 0 : POST;
  const id = pieces.at[u]; if (id < 0) return 0;
  const d = deadOf(id), q = column(pieces[id], u), a = ~d[q] & 0xffff, b = ~d[q + 1] & 0xffff, c = ~d[q + 2] & 0xffff;
  return !(a | b | c) || (a | b | c) !== 0xffff ? 0 : (a & b | a & c | b & c) !== 0xffff ? 1 : (a & b & c) !== 0xffff ? 2 : 3;
}
/** First unit column of a cell in its wall. */
export const column = (p, cell) => (p.axis === 'x' ? cx(cell) - cx(p.cells[0]) : cz(cell) - cz(p.cells[0])) * 3;

function sides(f, pieces, b, deadOf, holds, postGone, snapped) {
  const out = new Array(8).fill(0);
  for (const e of b.edge) { const w = holds(e) ? bears(f, pieces, e.cell, deadOf, postGone) : 0; if (w) for (let d = 0; d < 8; d++) out[d] += w * e.arm[d]; }
  for (const e of b.soft) if (!snapped(e.bay)) for (let d = 0; d < 8; d++) out[d] += SOFT * e.arm[d];
  return out;
}

/** The part of a Ruin that knows about support; Ruin (fracture.js) is built on it. A function, because the two files import each other and either may be loaded first. */
export function Structure() { return class {
  setUp(level) {
    this.frame = getFrame(level); const { bays } = this.frame;
    this.snapped = new Uint8Array(bays.length); this.postGone = new Uint8Array(this.pieces.posts.length); this.fallen = [];
    this.extra = new Int32Array(bays.length); this.blows = new Int32Array(bays.length); this.shock = new Int32Array(bays.length); this.strains = { version: -1, list: [] };
    this.stale = { floors: new Uint8Array(level.storeys + 1), fell: new Uint8Array(level.storeys + 1), posts: new Set(), walls: new Set(), beams: new Set() };
  }
  /** Is anything left of the floor or beam in this cell (storey included)? */
  floorCell(i) { const o = (i / NN | 0) * MM + (i % N) * 2 + ((i % NN) / N | 0) * 2 * M, f = this.floor; return f[o] | f[o + 1] | f[o + M] | f[o + M + 1]; }
  /** What stands under a beam cell of level k (1 .. K): 0 .. 3 columns of wall, 9 a post. */
  bearing(k, cell) { return bears(this.frame, this.pieces, cell % NN + k * NN, id => this.dead[id], p => this.postGone[p]); }
  /** 256 = as built. */
  strain(bay) {
    if (this.strains.version !== this.version) this.strains = { version: this.version, list: [] };
    return this.strains.list[bay] ??= this.reckon(this.frame.bays[bay]);
  }
  reckon(b) {
    if (this.snapped[b.id]) return 0;
    const s = sides(this.frame, this.pieces, b, id => this.dead[id], e => this.floorCell(e.cell) && e.by.some(i => this.floorCell(i)), p => this.postGone[p], q => this.snapped[q]);
    let least = STRAIN.WHOLE; for (let d = 0; d < 8; d++) if (b.S0[d] * 5 > b.most) least = Math.min(least, Math.floor(256 * s[d] / b.S0[d]));       // a side that never carried much does not count
    return Math.max(0, Math.floor(least * b.load / (b.load + this.extra[b.id])) - STRAIN.BLOW * this.blows[b.id] - this.shock[b.id]);
  }
  phase(bay) {
    if (this.snapped[bay]) return 4;
    const s = this.strain(bay); return s > STRAIN.SAGGING ? 0 : s > STRAIN.CRITICAL || this.frame.bays[bay].hall ? 1 : s > STRAIN.GIVES ? 2 : 3;
  }
  /** Bays that are giving way: the host lets them snap when their time is up. */
  overdue() { const out = []; for (const b of this.frame.bays) if (this.phase(b.id) === 3) out.push(b.id); return out; }
  /** The bay a body at (x, y, z) stands on, and the one over its head; -1 if there is none, or it has come down. */
  baysAt(x, y, z) {
    const c = Math.floor(x / CELL) + Math.floor(z / CELL) * N, k = Math.floor((y + 0.35) / STOREY_H), get = q => { const b = q > 0 && q <= this.level.storeys && c >= 0 && c < NN ? this.frame.bayAt[c + q * NN] : -1; return b >= 0 && !this.snapped[b] ? b : -1; };
    return { on: Math.abs(y - k * STOREY_H) < 0.35 ? get(k) : -1, over: get(k + 1) };
  }

  // ---- falling ----
  /** What a bay does when it comes down; depends on nothing but the bay. The rest follows from the rules of support. */
  drop(b, c) {
    if (!b || this.snapped[b.id]) return;
    this.snapped[b.id] = 1; c.snapped.push(b.id); const { stale, frame, pieces } = this, k = b.storey, o = k * MM;
    for (const i of b.cells) { this.quad(i % NN, k, j => { if (this.floor[j] === 1) { this.floor[j] = 0; this.lose(j - o, k, c); } }); this.touchCell(i); }
    stale.fell[k] = 1; stale.floors[k] = 2;                      // pieces of other bays may have hung on these
    const pull = (i, r0, r1) => { const id = pieces.at[i] ?? -1; if (id < 0) return; const e = this.energy[id], q = column(pieces[id], i); for (let col = q; col < q + 3; col++) for (let r = r0; r < r1; r++) e[col * WALL_ROWS + r] += PULL; c.touched.add(id); stale.walls.add(id); };
    for (const { cell } of b.edge) { pull(cell - NN, 6, WALL_ROWS); if (k < this.level.storeys) pull(cell, 0, 5); }
    for (const [q, n] of b.under) this.extra[q] += RUBBLE * n;
    for (const q of b.next) this.extra[q] += b.n;
    for (const e of b.ring) { stale.beams.add(e); const id = pieces.at[e - NN]; if (id >= 0) stale.walls.add(id); }
    for (const id of b.things) this.kill(pieces[id], c, -1);
  }
  /** The floor of cell i has changed: whoever stands on it or hangs from it has to be looked at. */
  touchCell(i) {
    if (this.floorCell(i)) return; const { pieces, frame, stale } = this, a = i < NN * this.level.storeys;
    if (a && frame.postAt[i] >= 0) stale.posts.add(frame.postAt[i]); if (a && pieces.at[i] >= 0) stale.walls.add(pieces.at[i]);
    if (i >= NN && pieces.at[i - NN] >= 0) stale.walls.add(pieces.at[i - NN]);
  }
  losePost(p, c) {
    if (this.postGone[p]) return; this.postGone[p] = 1; const o = this.pieces.posts[p], i = o.cx + o.cz * N + o.storey * NN, y0 = o.storey * STOREY_H, { stale, pieces } = this;
    this.fell(c, 'post', o, y0, y0 + WALL_H);
    for (const d of [1, -1, N, -N]) { const id = pieces.at[i + d] ?? -1; if (id >= 0) { stale.walls.add(id); c.touched.add(id); } }
    stale.beams.add(i + NN);
  }
  fell(c, kind, { storey, cx, cz }, y0, y1) { const o = { kind, storey, cx, cz, box: { x0: cx * CELL, z0: cz * CELL, x1: (cx + 1) * CELL, z1: (cz + 1) * CELL, y0, y1 } }; this.fallen.push(o); c.fallen.push(o); }

  /**
   * The rules of support, until nothing changes any more: floors hang on beams, posts and walls stand on floors, studs also hang from a beam that a floor holds,
   * beams lie on posts and walls or are held by the floor beside them. Each rule only takes away when more is broken, so the end is the same in every order.
   */
  settle(c) {
    const { stale, frame, pieces } = this, K = this.level.storeys;
    for (;;) {
      let busy = false;
      for (let k = 1; k <= K; k++) if (stale.floors[k]) { const hard = stale.floors[k] === 2; stale.floors[k] = 0; this.settleFloor(k, c, hard); }
      if (stale.posts.size) { busy = true; const list = [...stale.posts]; stale.posts.clear(); for (const p of list) { const o = pieces.posts[p]; if (o.storey && !this.floorCell(o.cx + o.cz * N + o.storey * NN)) this.losePost(p, c); } }
      if (stale.walls.size) {
        busy = true; const list = [...stale.walls]; stale.walls.clear();
        for (const id of list) { const p = pieces[id], v = this.ver[id]; this.settleWall(p, c); if (this.ver[id] !== v) { c.touched.add(id); for (const i of p.cells) stale.beams.add(i + NN); } }
      }
      if (stale.beams.size) {
        busy = true; const list = [...stale.beams]; stale.beams.clear();
        for (const i of list) {
          if (frame.base[i] !== 2 || frame.safe[i] || !this.floorCell(i) || this.isHeld(i)) continue;
          const u = i - NN, k = i / NN | 0, id = pieces.at[u];
          if (frame.postAt[u] >= 0 ? !this.postGone[frame.postAt[u]] : id >= 0 && this.topOf(id, u)) continue;
          this.quad(i % NN, k, j => { this.floor[j] = 0; }); stale.floors[k] = 2; stale.fell[k] = 1; this.touchCell(i);
          this.fell(c, 'beam', { storey: k, cx: cx(i), cz: cz(i) }, k * STOREY_H - SLAB_H, k * STOREY_H);
        }
      }
      if (!busy && !stale.floors.some(Boolean)) break;
    }
    for (let k = 1; k <= K; k++) if (stale.fell[k]) { stale.fell[k] = 0; this.dropThings(k, c); }
  }
  /** Does a bay that is still up hold this beam cell from the side? */
  isHeld(i) { const { bayAt } = this.frame; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const b = bayAt[i + dx + dz * N]; if (b >= 0 && !this.snapped[b]) return true; } return false; }
  topOf(id, u) { const p = this.pieces[id], d = this.dead[id], q = column(p, u); return (~(d[q] & d[q + 1] & d[q + 2]) >> WALL_ROWS - 1 & 1) === 1; }
  /** What a wall has under and over it. Per cell: bit 0 a floor to stand on, bit 1 something to hang from; and whether the posts at its ends still stand. */
  footing(p) {
    const { safe, postAt } = this.frame, d = p.axis === 'x' ? 1 : N, ends = [p.cells[0] - d, p.cells.at(-1) + d];
    const cells = p.cells.map(i => (i < NN || this.floorCell(i) ? 1 : 0) | (this.floorCell(i + NN) && (safe[i + NN] || this.isHeld(i + NN)) ? 2 : 0));
    return { cells, firm: p.firm.map((v, e) => v && !(postAt[ends[e]] >= 0 && this.postGone[postAt[ends[e]]])) };
  }
}; }
const PULL = 48;                                         // of 100: a falling floor tears at the walls it hung on

// ---- where the pieces of a fallen bay lie -------------------------------------------------------------------------------
const NEAR_DOOR = 0.9, NEAR_STAIRS = 1, NEAR_EXIT = 0.5, SHRINK = 0.15, LAYER = 0.12, STEPPABLE = 0.24;
/**
 * { x, z, yaw, tilt, level, top, box }: centre in metres, turned by yaw, leaning by tilt (radians), on the floor of storey `level`, `top` metres high.
 * box: what bodies step on (never higher than 0.24 m), or null where it would bar a way or lie on something else. A pure function of the ruin.
 */
export function restOf(ruin, bay, plate) {
  const { level, floor, pieces } = ruin, b = ruin.frame.bays[bay], { x0, z0, x1, z1 } = plate, r = n => hash(x0 + z0 * N, bay, n) / 255, w = (x1 - x0) * CELL, d = (z1 - z0) * CELL;
  const mx = (b.box.x0 + b.box.x1) / 2, mz = (b.box.z0 + b.box.z1) / 2, px = (x0 + x1) * CELL / 2, pz = (z0 + z1) * CELL / 2, far = Math.max(Math.abs(mx - px), Math.abs(mz - pz)) || 1, pull = Math.min(0.35, far) * (0.4 + 0.6 * r(1));
  const x = px + (mx - px) / far * pull, z = pz + (mz - pz) / far * pull, yaw = (r(2) - 0.5) * 0.42, tilt = (r(3) - 0.5) * 0.16;
  const units = (k, a0, c0, a1, c1) => { let all = 0, left = 0; for (let v = Math.floor(c0 / F + 1e-6); v < c1 / F - 1e-6; v++) for (let u = Math.floor(a0 / F + 1e-6); u < a1 / F - 1e-6; u++) { all++; if (floor[u + v * M + k * MM]) left++; } return [left, all]; };
  let k = b.storey - 1; for (; k > 0; k--) { const [left, all] = units(k, x - w / 2, z - d / 2, x + w / 2, z + d / 2); if (left * 2 >= all) break; }
  const fell = b.storey - k, top = Math.min(3, fell) * LAYER, y0 = k * STOREY_H, out = { x, z, yaw, tilt, level: k, top, box: null };
  const box = { x0: x - w / 2 + SHRINK, x1: x + w / 2 - SHRINK, z0: z - d / 2 + SHRINK, z1: z + d / 2 - SHRINK, y0, y1: y0 + top };
  if (top > STEPPABLE + 1e-6) return out;                                                // three storeys down: only a picture
  if (k > 0) { const [left, all] = units(k, box.x0, box.z0, box.x1, box.z1); if (left < all) return out; }
  const gap = (q, X, Z) => Math.max(q.x0 - X, X - q.x1, q.z0 - Z, Z - q.z1), apart = (q, o) => Math.max(q.x0 - o.x1, o.x0 - q.x1, q.z0 - o.z1, o.z0 - q.z1);
  const at = o => o.storey === k;
  if (level.doors.some(o => at(o) && gap(box, o.x, o.z) < NEAR_DOOR) || level.windows.some(o => at(o) && gap(box, o.x, o.z) < NEAR_DOOR)) return out;
  if (level.stairs.some(s => (at(s) || s.storey + 1 === k) && [s.box, s.hole].some(q => q && apart(box, q) < NEAR_STAIRS))) return out;
  if (level.spots.some(s => at(s) && gap(box, s.exit.x, s.exit.z) < NEAR_EXIT)) return out;
  for (const p of pieces.byStorey[k]) if ((p.kind === 'prop' || p.kind === 'rail' || p.kind === 'hedge') && !ruin.isGone(p.id) && apart(box, p.box) < 0) return out;
  for (let v = Math.floor(box.z0 / CELL); v < box.z1 / CELL; v++) for (let u = Math.floor(box.x0 / CELL); u < box.x1 / CELL; u++) {
    const i = u + v * N + k * NN, id = pieces.at[i], post = ruin.frame.postAt[i];
    if ((post >= 0 && !ruin.postGone[post]) || level.struct[i] === S.STAIR || level.struct[i] === S.FENCE) return out;
    if (id >= 0) { const q = column(pieces[id], i), dead = ruin.dead[id]; if ((dead[q] & dead[q + 1] & dead[q + 2]) !== 0xffff) return out; }
  }
  out.box = box; return out;
}
/** All plates that lie about: [{ bay, plate (index), ...restOf }]. */
export function rubbleOf(ruin) { const out = []; ruin.frame.bays.forEach(b => { if (ruin.snapped[b.id]) b.plates.forEach((p, plate) => out.push({ bay: b.id, plate, ...restOf(ruin, b.id, p) })); }); return out; }
