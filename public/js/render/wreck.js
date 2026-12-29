// Everything that is broken: the wound of every piece, what lies at its foot, what flies and the dust. world.js owns the whole house, this file owns
// a piece from the moment its wound mesh is there: isDrawn(id) then says that the static copy must go, in the same frame (onSwap).
import { CELL, GRID as N, STOREY_H, WORLD } from '../shared/constants.js';
import { U, V, F, WALL_ROWS, REACH_STEP, CODES, SLAM_MM, Ruin, slamCode, decodeImpact } from '../shared/fracture.js';
import { rng } from '../shared/constants.js';
import { STRIDE, Geo } from './world-geo.js';
import { buildPiece, buildPost, postHurt, buildHeap, buildFall, buildRoofPart, heapOf } from './wound.js';
import { createDebris, chunksOf, lay } from './debris.js';
import { createBursts } from './burst.js';
import { createDust } from './dust.js';
import { cutGeo } from './sag.js';
import { Parts, drawThing, innards, doorColor, housePaint, openingRemains, railRemains, hedgeRemains } from './things.js';

export const LIMITS = {
  low: { wounds: 14500, heaps: 2000, debris: 4000, live: 70, dust: 420, ms: 3, near: 8, mid: 8, best: 1 },
  high: { wounds: 90000, heaps: 12000, debris: 14000, live: 260, dust: 1400, ms: 4, near: 8, mid: 18, best: 2 },
};
const HYST = 1.5, WAVE_PAUSE = 0.15, HEAP_WAIT = 0.9, TAG = STRIDE - 1;

/** Free places in a long array: first fit, neighbours melt together. */
class Pool {
  constructor(size) { this.size = size; this.free = [[0, size]]; this.top = 0; }
  take(n) { for (const f of this.free) if (f[1] - f[0] >= n) { const at = f[0]; f[0] += n; if (f[0] === f[1]) this.free.splice(this.free.indexOf(f), 1); this.top = Math.max(this.top, at + n); return at; } return -1; }
  give(at, n) {
    let i = this.free.findIndex(f => f[0] > at); if (i < 0) i = this.free.length; this.free.splice(i, 0, [at, at + n]);
    for (const k of [i, i - 1]) { const a = this.free[k], b = this.free[k + 1]; if (a && b && a[1] === b[0]) { a[1] = b[1]; this.free.splice(k + 1, 1); } }
    const last = this.free.at(-1); if (last[1] === this.size) this.top = last[0];
  }
  grow(size) { this.give(this.size, 0); this.free = this.free.filter(f => f[1] > f[0]); const last = this.free.at(-1); if (last && last[1] === this.size) last[1] = size; else this.free.push([this.size, size]); this.size = size; }
}
/** Many small models in one buffer and one draw call; replacing one uploads only that one. */
class Arena {
  constructor(THREE, material, { order = 0, shadow = false, name }) {
    this.THREE = THREE; this.parts = new Map(); this.triangles = 0; this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material); this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = order; this.mesh.name = name; this.mesh.castShadow = this.mesh.receiveShadow = shadow; this.mesh.visible = false; this.shown = true;
    this.v = new Pool(0); this.i = new Pool(0); this.sphere = new THREE.Sphere(); this.box = new THREE.Box3(); this.rebuild(4096, 12288);
  }
  rebuild(nv, ni) {
    const { THREE } = this, data = new Float32Array(nv * STRIDE), idx = new Uint32Array(ni); if (this.data) { data.set(this.data); idx.set(this.idx); }
    this.data = data; this.idx = idx; this.v.grow(nv); this.i.grow(ni); this.mesh.geometry.dispose();
    const g = new THREE.BufferGeometry(), buf = this.buf = new THREE.InterleavedBuffer(data, STRIDE); buf.setUsage(THREE.DynamicDrawUsage);
    for (const [n, s, o] of [['position', 3, 0], ['normal', 3, 3], ['color', 3, 6], ['aSurf', 4, 9], ['aTag', 1, TAG]]) g.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, s, o));
    this.index = new THREE.BufferAttribute(idx, 1); this.index.setUsage(THREE.DynamicDrawUsage); g.setIndex(this.index); g.boundingSphere = this.sphere; this.mesh.geometry = g; this.fresh = true;
  }
  /** geo null or empty = take it away. tag null = each vertex keeps the storey it was made for. */
  set(key, geo, tag = 0) {
    const old = this.parts.get(key);
    if (old) { this.idx.fill(0, old.i, old.i + old.ni); this.touch(this.index, old.i, old.ni); this.v.give(old.v, old.nv); this.i.give(old.i, old.ni); this.parts.delete(key); this.triangles -= old.ni / 3; }
    if (geo?.ni) {
      const nv = geo.n, ni = geo.ni; let v = this.v.take(nv), i = this.i.take(ni);
      if (v < 0 || i < 0) { if (v >= 0) this.v.give(v, nv); if (i >= 0) this.i.give(i, ni); this.rebuild(v < 0 ? this.v.size * 2 + nv : this.v.size, i < 0 ? this.i.size * 2 + ni : this.i.size); v = this.v.take(nv); i = this.i.take(ni); }
      this.data.set(geo.v.subarray(0, nv * STRIDE), v * STRIDE); if (tag !== null) for (let k = 0, o = v * STRIDE + TAG; k < nv; k++, o += STRIDE) this.data[o] = tag;
      for (let k = 0; k < ni; k++) this.idx[i + k] = geo.idx[k] + v;
      this.touch(this.buf, v * STRIDE, nv * STRIDE); this.touch(this.index, i, ni); this.parts.set(key, { v, nv, i, ni }); this.triangles += ni / 3;
      for (let k = 0; k < nv; k += 3) { const o = k * STRIDE; this.box.expandByPoint(P.set(geo.v[o], geo.v[o + 1], geo.v[o + 2])); } this.box.getBoundingSphere(this.sphere); this.sphere.radius += 0.3;
    }
    this.mesh.geometry.setDrawRange(0, this.i.top); this.show(this.shown);
  }
  show(on) { this.shown = on; this.mesh.visible = on && this.triangles > 0; }
  touch(attribute, at, n) { if (!this.fresh) { if (attribute.updateRanges.length > 60) { attribute.clearUpdateRanges(); attribute.addUpdateRange(0, attribute.array.length); } else attribute.addUpdateRange(at, n); } attribute.needsUpdate = true; }
  settle() { this.fresh = false; }
  dispose() { this.mesh.geometry.dispose(); }
}
let P;

/** What is left of the plaster under a floor and of what one walks on, as flat triangles x, z, x, z, x, z: cracks end where it ends (collapse.js). */
function skinOf(g, { y0, y1 }) {
  const under = [], top = [], at = (l, t) => { for (let k = 0; k < 3; k++) { const o = g.idx[t + k] * STRIDE; l.push(g.v[o], g.v[o + 2]); } };
  for (let t = 0; t < g.ni; t += 3) { const o = g.idx[t] * STRIDE, y = g.v[o + 1], up = g.v[o + 4]; if (up < -0.9 && Math.abs(y - y0) < 0.001) at(under, t); else if (up > 0.9 && Math.abs(y - y1 - 0.005) < 0.001) at(top, t); }
  return { under, top };
}
/**
 * opts: level, ruin, mats, lightGrid, quality 'low' | 'high',
 *   paintOf(piece, cell?) -> { sides: [Paint, Paint] }   floors: [ceiling below, floor above], asked per cell
 *   postPaint(space, storey) -> Paint                    optional; otherwise taken from the walls that meet there
 *   floorUnder(x, y, z) -> height                        optional, for rubble on stairs and furniture
 *   modelOf(piece, geo) -> true                          optional: another model for an unbroken door, prop or rail, in world coordinates; without it the
 *                                                        models of props.js and world.js are drawn with the same dice. It breaks into its own parts
 *   roofPaint(roof) -> { color, layer }, storeyTag(storey) -> number put into aTag
 */
export function createWreck(THREE, { level, ruin: start, mats, lightGrid, quality = 'high', paintOf, postPaint, floorUnder, modelOf, roofPaint = () => ({ color: housePaint(level).roof, layer: 10 }), storeyTag = () => 0, bends = () => false }) {
  P = new THREE.Vector3();
  let ruin = start, clock = 0, waveAt = -9, log = new Map(ruin.log.map(n => [n % CODES, n]));
  const low = quality === 'low', LIM = LIMITS[low ? 'low' : 'high'], pieces = ruin.pieces, posts = pieces.posts ?? [], NP = pieces.length, K = level.storeys, group = new THREE.Group(), M = 2 * N; group.name = 'wreck';
  const arenas = Array.from({ length: K + 1 }, (_, k) => new Arena(THREE, mats.surface, { shadow: !low, name: `wounds${k}` })), floors = Array.from({ length: K }, (_, k) => new Arena(THREE, mats.surface, { shadow: !low, name: `wounds-floor${k + 1}` })), glass = new Arena(THREE, mats.glass, { order: 3, name: 'glass' }), roofs = new Arena(THREE, mats.roof ?? mats.surface, { shadow: !low, name: 'roofs' }), all = [...arenas, ...floors, glass, roofs];
  for (const a of all) group.add(a.mesh);

  // ---- looks ----
  const looks = new Map(), lookOf = p => { let l = looks.get(p.id); if (!l) { l = { sides: paintOf(p).sides }; if (p.kind === 'slab') { const cells = new Map(); l.cell = c => { let q = cells.get(c); if (!q) cells.set(c, q = paintOf(p, c)); return q; }; } looks.set(p.id, l); } return l; };
  const bySpace = new Map(), postLook = postPaint ?? ((space, storey) => {
    if (!bySpace.size) for (const p of pieces) if (p.kind === 'wall') p.sides.forEach((s, i) => { const key = s < 0 ? `out${p.storey}` : s; if (!bySpace.has(key)) bySpace.set(key, lookOf(p).sides[i]); });
    return bySpace.get(space < 0 ? `out${storey}` : space) ?? bySpace.values().next().value ?? { color: '#ece8df', layer: 11 };
  });
  const roofAt = new Map(); (level.roofs ?? []).forEach(r => { if (r.kind !== 'flat') for (const c of r.cells) roofAt.set(c % (N * N) + (r.storey + 1) * N * N, r); });

  const squares = new Map(); for (const p of pieces) if (p.kind === 'slab') squares.set(`${p.storey},${p.bx >> 2},${p.bz >> 2}`, p.id);

  // ---- things in the air ----
  const at = pieces.at, solid = level.struct;
  /** Is there still a wall at this point? */
  const blocked = (x, y, z) => {
    const k = Math.floor(y / STOREY_H); if (k < 0 || k >= K || x < 0 || z < 0 || x >= WORLD || z >= WORLD) return false;
    const i = Math.floor(x / CELL) + Math.floor(z / CELL) * N + k * N * N, id = at[i] ?? -1; if (id < 0) return solid[i] === 1;
    const p = pieces[id], c = Math.floor((p.axis === 'x' ? x - p.box.x0 : z - p.box.z0) / U), r = Math.floor((y - p.box.y0) / V); return r < WALL_ROWS && !(ruin.dead[id][c] >> r & 1);
  };
  const plainFloor = (x, y, z) => { for (let k = Math.min(K, Math.floor(y / STOREY_H + 0.12)); k > 0; k--) if (ruin.floor[Math.floor(x / F) + Math.floor(z / F) * M + k * M * M]) return k * STOREY_H; return 0; };
  let bursts = null; const tagAt = y => storeyTag(Math.max(0, Math.min(K, Math.floor(y / STOREY_H + 0.03))));
  const debris = createDebris(mats.surface, { capacity: LIM.debris, maxLive: LIM.live, floorAt: floorUnder ?? plainFloor, blocked, storeyTag: tagAt, onThud: (b, v) => bursts.thud(b, v) }), dust = createDust(lightGrid, { capacity: LIM.dust, low });
  if (!low) debris.mesh.castShadow = debris.mesh.receiveShadow = true; group.add(debris.mesh, dust.veil, dust.points); bursts = createBursts(debris, dust, { lookOf, low });

  // ---- state of the pictures ----
  const state = Array.from({ length: NP + posts.length }, () => null);                  // { detail, tris, heap, heapDetail, est: [n0, n1, n2] }
  const smashes = [], flights = [], drawn = new Uint8Array(NP + posts.length), queue = new Set(), heaps = new Map(), builtAt = new Float32Array(NP + posts.length).fill(-9), postsAt = new Map(), scratch = [new Geo(4096, low), new Geo(256, true), new Geo(1024, true)], swaps = new Map();
  const beside = posts.map(() => []), rails = pieces.filter(p => p.kind === 'rail' && p.storey > 0);
  posts.forEach((o, i) => { for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const id = at[o.cx + dx + (o.cz + dz) * N + o.storey * N * N] ?? -1; if (id >= 0) { let l = postsAt.get(id); if (!l) postsAt.set(id, l = []); l.push(i); if (pieces[id].kind === 'wall' && (pieces[id].axis === 'x') === !dz) beside[i].push(id); } } });
  const roomOf = (cx, cz, k) => (k < 0 || k >= K ? -1 : level.roomId[cx + cz * N + k * N * N] ?? -1), spaces = new Map();
  const spacesOf = id => {
    let s = spaces.get(id); if (s) return s; s = new Set();
    if (id >= NP) { const o = posts[id - NP]; for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) if (solid[o.cx + dx + (o.cz + dz) * N + o.storey * N * N] !== 1) s.add(roomOf(o.cx + dx, o.cz + dz, o.storey)); }
    else { const p = pieces[id], w = p.kind === 'wall' ? p : p.host >= 0 ? pieces[p.host] : null; if (w) w.sides.forEach(v => s.add(v)); else if (p.kind === 'slab') for (let z = 0; z < 4; z++) for (let x = 0; x < 4; x++) { s.add(roomOf(p.bx + x, p.bz + z, p.storey)); s.add(roomOf(p.bx + x, p.bz + z, p.storey - 1)); } else s.add(roomOf(Math.floor(p.x / CELL), Math.floor(p.z / CELL), p.storey)); }
    if (!s.size) s.add(-1); s = [...s]; spaces.set(id, s); return s;
  };
  // ---- which storeys can be seen: a floor belongs to the two rooms it parts ----
  let eyes = null; const storeyShown = new Uint8Array(K + 1).fill(1), onStorey = Array.from({ length: K }, (_, k) => [...new Set(level.roomId.subarray(k * N * N, (k + 1) * N * N))].filter(s => s >= 0));
  const seen = (space, k) => !eyes || !!eyes(space, Math.max(0, Math.min(K - 1, k)));
  const seesPiece = id => { const p = place(id); if (!eyes || !shownOf(id)) return !eyes; return spacesOf(id).some(s => seen(s, p.storey) || (p.kind === 'slab' && seen(s, p.storey - 1))); };
  const arenaOf = id => { const p = place(id); return p.kind === 'slab' && p.storey > 0 ? floors[Math.min(p.storey, K) - 1] : arenas[Math.min(p.storey, K)]; }, shownOf = id => arenaOf(id).shown;
  function look(visible) {
    eyes = visible; let change = false; for (let k = 0; k < K; k++) { const on = seen(-1, k) || onStorey[k].some(s => seen(s, k)) ? 1 : 0; if (on !== storeyShown[k]) { storeyShown[k] = on; change = true; } } storeyShown[K] = storeyShown[K - 1];
    if (!change) return false; for (let k = 0; k <= K; k++) arenas[k].show(!!storeyShown[k]); for (let k = 1; k <= K; k++) floors[k - 1].show(!!(storeyShown[k - 1] || (k < K && storeyShown[k]))); return true;
  }
  const place = id => (id < NP ? pieces[id] : (o => ({ x: (o.cx + 0.5) * CELL, y: o.storey * STOREY_H + 1.35, z: (o.cz + 0.5) * CELL, storey: o.storey }))(posts[id - NP]));
  const dist = (id, e) => { const p = place(id), b = p.box; if (!b) return Math.hypot(p.x - e.x, (p.y - e.y) * 0.7, p.z - e.z); return Math.hypot(Math.max(b.x0 - e.x, 0, e.x - b.x1), Math.max(b.y0 - e.y, 0, e.y - b.y1), Math.max(b.z0 - e.z, 0, e.z - b.z1)); };
  const swap = (id, again = false) => { if (drawn[id] && !again) return; drawn[id] = 1; for (const s of spacesOf(id)) { let l = swaps.get(s); if (!l) swaps.set(s, l = []); l.push(id); } };
  const store = id => (state[id] ??= { detail: 0, want: LIM.best, tris: 0, est: [-1, -1, -1], heapTris: 0, roofTris: 0 });

  /** Draw what is left of a piece or post. */
  function build(id) {
    if (!shownOf(id) && store(id).want > 0) store(id).want = 0;
    const now = woundSum(), s0 = store(id); if (s0.want > 0 && now - s0.tris + (s0.est[s0.want] >= 0 ? s0.est[s0.want] : 300) > LIM.wounds) s0.want = 0; if (s0.want === 0 && s0.est[0] > 0 && now - s0.tris + s0.est[0] > LIM.wounds && id < NP && pieces[id].kind !== 'wall' && pieces[id].kind !== 'slab') s0.want = -1;
    const s = s0, d = s.detail = s.want, bent = s.bent = bends(place(id)), p = pieces[id], k = place(id).storey, tag = storeyTag(Math.min(k, K)), [g, pane, tiles] = scratch, arena = arenaOf(id); for (const q of scratch) { q.n = q.ni = 0; q.tag = 0; } g.storey = k;
    if (id >= NP) { if (!ruin.postGone[id - NP]) buildPost(posts[id - NP], ruin, g, postLook, d); }
    else if (p.kind === 'wall') { s.rough = low && d === 1 && spare < 3500 && dist(id, seenFrom) > 3.5; buildPiece(p, ruin, [g, g, g], lookOf(p), d, s.rough ? 420 : undefined); }
    else if (p.kind === 'slab') {
      buildPiece(p, ruin, [g, g, g], lookOf(p), d); s.skin = skinOf(g, p.box); if (bent || s.skinOf !== ruin.ver[id]) self.slabs++; s.skinOf = ruin.ver[id];
      const over = new Set(); for (let z = 0; z < 4; z++) for (let x = 0; x < 4; x++) { const r = roofAt.get(p.bx + x + (p.bz + z) * N + p.storey * N * N); if (r) over.add(r); } for (const r of over) buildRoofPart(p, ruin, r, tiles, g, roofPaint(r), d);
      if (over.size || roofs.parts.has(id)) { if (bent) cutGeo(tiles, STRIDE); roofs.set(id, tiles, tag); } s.roofTris = tiles.ni / 3;
    } else if (ruin.isGone(id) && d >= 0) {
      if (p.kind === 'door' || p.kind === 'window') { openingRemains(g, pane, p, ruin, d, { leaf: p.kind === 'door' ? doorColor(level, p.door) : undefined }); glass.set(id, pane, tag); }
      else if (p.kind === 'hedge') hedgeRemains(g, p, d); else if (p.kind === 'rail') railRemains(g, p, ruin, d);
    }
    if (bent && (id >= NP || p.kind === 'wall' || p.kind === 'slab')) cutGeo(g, STRIDE);
    arena.set(id, g, id < NP && p.kind === 'slab' ? null : tag); s.tris = g.ni / 3 + s.roofTris; if (d >= 0) s.est[d] = s.tris; builtAt[id] = clock; swap(id, true);               // each time: what hangs there may have lost its hold only now
    if (woundSum() <= LIM.wounds) return;
    if (d > 0) { s.want = 0; return build(id); }
    let far = -1, most = -1; for (let i = 0; i < state.length; i++) if (state[i]?.detail > 0 && state[i].tris > 150 && shownOf(i)) { const e = dist(i, seenFrom); if (e > most) { most = e; far = i; } }       // no room: the furthest detailed one pays
    if (far >= 0) { state[far].want = 0; build(far); }
  }
  // only what is drawn counts
  const woundSum = () => { let n = 0; for (const a of all) if (a.shown) n += a.triangles; return n - heapSum(true); };
  const heapSum = shown => { let n = 0; for (const s of state) if (s?.heapTris && (!shown || arenas[s.heapK].shown)) n += s.heapTris; return n; };
  function heap(id, e) {
    const p = pieces[id], s = store(id), g = scratch[0], k = p.kind === 'slab' ? p.storey - 1 : p.storey; g.n = g.ni = 0; const d = dist(id, e) < LIM.near ? LIM.best : dist(id, e) < LIM.mid ? 1 : 0;
    const amount = p.kind === 'wall' ? heapOf(p, ruin) : 1; if (amount > 0.12) { const draw = d => { g.n = g.ni = 0; p.kind === 'wall' ? buildHeap(p, ruin, g, lookOf(p), d) : p.kind === 'slab' ? buildFall(p, ruin, g, lookOf(p), d) : pile(p, g, d); }; draw(d); s.mound = clock; const K0 = Math.max(0, Math.min(k, K)); let room = LIM.heaps + s.heapTris; for (const q of state) if (q?.heapTris && (q.heapK === K0 || arenas[q.heapK].shown)) room -= q.heapTris;
      while (g.ni / 3 > room) {                                                      // no room: the furthest heap goes, if it lies well behind this one
        let far = -1, most = dist(id, e) + 3; for (let i = 0; i < state.length; i++) if (state[i]?.heapTris && i !== id && (state[i].heapK === K0 || arenas[state[i].heapK].shown)) { const q = dist(i, e); if (q > most) { most = q; far = i; } }
        if (far < 0) break; room += state[far].heapTris; state[far].heapTris = 0; arenas[state[far].heapK].set(`h${far}`, null);
      }
      if (d && g.ni / 3 > room) draw(0); if (g.ni / 3 > room) g.n = g.ni = 0; }
    s.heapTris = g.ni / 3; s.heapAt = d; s.heapK = Math.max(0, Math.min(k, K)); arenas[s.heapK].set(`h${id}`, g, storeyTag(Math.max(0, k)));
  }

  // ---- blows ----
  /** What is new in the log, as places and directions. */
  function blows(next) {
    const out = [];
    for (const n of next) {
      const code = n % CODES, was = log.get(code); if (was === n || code >= pieces.snapBase) continue;
      const h = decodeImpact(pieces, n), p = h.piece;
      if (h.slam) out.push({ wave: true, key: code, x: h.x / 1000, y: h.storey * STOREY_H + 0.2, z: h.z / 1000, storey: h.storey, r: h.reach * REACH_STEP, dx: 0, dz: 0 });
      else if (p.kind === 'wall') { const a = p.axis === 'x', s = h.side ? 1 : -1; out.push({ piece: p, x: a ? p.box.x0 + h.u / 1000 : h.side ? p.box.x1 : p.box.x0, y: p.box.y0 + h.v / 1000, z: a ? (h.side ? p.box.z1 : p.box.z0) : p.box.z0 + h.u / 1000, dx: a ? 0 : -s, dz: a ? -s : 0, storey: p.storey }); }
      else if (p.kind === 'slab') out.push({ piece: p, x: p.bx * CELL + h.u / 1000, y: h.side ? p.box.y1 : p.box.y0, z: p.bz * CELL + h.v / 1000, dx: 0, dz: 0, storey: p.storey });
      else { const sx = h.dir & 1 ? 1 : -1, sz = h.dir & 2 ? 1 : -1, wide = h.dir & 4, dx = sx * (wide ? 0.92 : 0.38), dz = sz * (wide ? 0.38 : 0.92), flat = p.axis === 'x' ? [0, sz] : [sx, 0], on = p.axis && p.kind !== 'hedge' ? flat : [dx, dz]; out.push({ piece: p, x: p.x - on[0] * 0.3, y: Math.min(p.y, p.box.y0 + 1.1), z: p.z - on[1] * 0.3, dx: on[0], dz: on[1], storey: p.storey }); }
    }
    log = new Map(next.map(n => [n % CODES, n])); return out;
  }
  const blowFor = (p, list) => { let best = null, d = 1e9; for (const h of list) { const e = h.piece === p ? -1 : Math.hypot(p.x - h.x, p.y - h.y, p.z - h.z); if (e < d) { d = e; best = h; } } return best; };
  /** A door, window, rail, hedge or piece of furniture flies as the parts it is made of. */
  function smash(p, h) {
    if (h.wave) { const dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx, dz) || 1; h = { x: p.x - dx / d, y: p.box.y0 + 0.3, z: p.z - dz / d, dx: dx / d * 0.7, dz: dz / d * 0.7 }; }
    else if (h.piece !== p) h = { ...h, x: p.x - h.dx * 0.6, y: p.y, z: p.z - h.dz * 0.6 };
    if (p.kind === 'window') return bursts.pane(p, h); if (p.kind === 'hedge') return bursts.leaves(p, h);
    const list = chunks(p), n = h.wave ? (low ? 7 : 26) : list.length; bursts.scatter(n < list.length ? list.slice(0, n) : list, h); heaps.set(p.id, clock + 0.7);
  }
  const broken = new Map(), lastWave = new Map();
  /** The parts a thing breaks into, made once. */
  function chunks(p) { while (!prepare(p)); return broken.get(p.id); }
  /** One step towards the parts of a thing: first its shape, then the cuts. True once they are there. Both together are too much for one frame of a phone. */
  const shapes = new Map(), CUT = new Set(['prop', 'door', 'rail']);
  function prepare(p) {
    if (broken.has(p.id)) return true;
    let g = shapes.get(p.id); if (!g) { g = new Parts(1024, low); if (!modelOf?.(p, g)) drawThing(level, pieces, p, g, false); shapes.set(p.id, g); return false; }
    shapes.delete(p.id);
    let l; const type = level.props[p.prop]?.type, look = p.kind === 'prop' ? innards(type) : { inside: '#ecc78f', wood: true };
    l = chunksOf(g, { ...look, rnd: rng(p.id * 131 + 7), ...(low ? { most: 18, tris: 900, rounds: 2, maxLen: 0.95 } : { most: 70, tris: 5000 }) }); broken.set(p.id, l); return true;
  }
  /** Can something lie here? On a floor that is still there, not on a beam and not in the line of a wall. */
  const lies = (x, z, k) => { const c = Math.floor(x / CELL) + Math.floor(z / CELL) * N; return (at[c + k * N * N] ?? -1) < 0 && solid[c + k * N * N] !== 1 && (!k || ruin.floor[Math.floor(x / F) + Math.floor(z / F) * M + k * M * M] === 1); };
  /** What remains of it on the floor until the round ends: some of its own parts, flat, on top of one another. */
  function pile(p, g, d) {
    const r = rng(p.id * 77 + 5), B = p.box, W = B.x1 - B.x0, D = B.z1 - B.z0, list = chunks(p).filter(c => !c.shape.round && c.shape.n < (d > 1 ? 400 : 70)), most = d > 1 ? 12 : d ? 5 : 2, step = Math.max(1, Math.floor(list.length / most)), tall = [];
    for (let i = r() * Math.min(2, list.length - 1) | 0, n = 0; i < list.length && n < most; i += step, n++) {
      const { shape } = list[i], flat = Math.min(...shape.half), x = p.x + (r() - 0.5) * W * 0.95, z = p.z + (r() - 0.5) * D * 0.95; const wide = Math.min(0.6, Math.max(...shape.half)) * 0.7; if (![[0, 0], [wide, 0], [-wide, 0], [0, wide], [0, -wide]].every(([a, b]) => lies(x + a, z + b, p.storey))) continue;
      let y = 0; for (const [a, b, h] of tall) if (Math.hypot(a - x, b - z) < 0.42) y = Math.max(y, h); if (y > 0.35) continue; lay(g, shape, x, B.y0 + y, z, r() * 6.28, y ? 0.18 * (r() - 0.3) : 0); tall.push([x, z, y + flat * 2 * 0.9]);
    }
  }

  // ---- order of work ----
  let planAt = -9, seenFrom = { x: WORLD / 2, y: 1.6, z: WORLD / 2 }, spare = 1, tight = false;
  /** Which detail every piece may have: nearest first, as long as the budget lasts. */
  function plan(eye) {
    planAt = clock; seenFrom = eye; const list = [];
    for (let id = 0; id < state.length; id++) if (state[id] && shownOf(id) && (drawn[id] || queue.has(id))) list.push([dist(id, eye), id]);
    // walls and posts at eye level first: they stand in front of the sky; then floors, ceilings, other storeys, and last what the camera cannot see
    const rank = ([d, id]) => d + (id >= NP ? -2 : pieces[id].kind === 'slab' ? (pieces[id].y > eye.y ? 3.5 : 2.5) : 0) + (Math.abs(place(id).y - eye.y) > STOREY_H ? 4 : 0) + (eyes && !seesPiece(id) ? 6 : 0);
    for (const e of list) e[2] = rank(e); list.sort((a, b) => a[2] - b[2]); let left = LIM.wounds; const guess = [70, 420, 1300], small = id => (state[id].est[0] >= 0 ? state[id].est[0] : state[id].est[1] >= 0 ? Math.min(guess[0], state[id].est[1]) : guess[0]); for (const [, id] of list) left -= small(id);
    for (const [d, id] of list) {
      const s = state[id], pull = b => (s.detail >= b && s.tris ? HYST : 0); let want = d < LIM.near + pull(LIM.best) ? LIM.best : d < LIM.mid + pull(1) && LIM.mid > LIM.near ? 1 : 0;
      for (; want > 0; want--) { const more = (s.est[want] >= 0 ? s.est[want] : guess[want]) - small(id); if (more <= left) { left -= Math.max(0, more); break; } }
      if (want !== Math.max(0, s.want) || (s.want < 0 && spare > 200) || (want === 1 && s.rough && d < 2.8 && left > 300)) { s.want = want; if (drawn[id]) queue.add(id); }
      if (s.mound !== undefined && !s.heapTris && d < 6 && clock - s.mound > 1.5 && !heaps.has(id)) heaps.set(id, clock);      // it had to give way before
      if (s.heapTris && heaps.get(id) === undefined && (s.heapAt >= LIM.best) !== d < LIM.near + (s.heapAt >= LIM.best ? HYST : 0)) heaps.set(id, clock);
    }
    tight = woundSum() > LIM.wounds * 0.85; spare = left;                                                                     // the cap is hard: when even the plainest pictures are too many, the furthest small things go
    for (let i = list.length - 1; i >= 0; i--) { const id = list[i][1], s = state[id], small_ = id < NP && pieces[id].kind !== 'wall' && pieces[id].kind !== 'slab' && s.est[0] > 0; if (!small_) continue; if (left < 0 && s.want <= 0) { left += s.est[0]; if (s.want === 0) { s.want = -1; queue.add(id); } } }
  }
  /** In quiet moments the furniture nearby is cut, so that nothing has to be when it breaks. */
  let idleAt = 0; const uncut = pieces.filter(p => CUT.has(p.kind));
  function idle(eye) {
    if (clock < idleAt || clock - waveAt < 1.5 || !uncut.length) return; idleAt = clock + 0.12;
    let best = -1, d = 1e9; for (let i = uncut.length - 1; i >= 0; i--) { const p = uncut[i]; if (broken.has(p.id)) { uncut.splice(i, 1); best = -1; d = 1e9; i = uncut.length; continue; } const e = dist(p.id, eye); if (e < d) { d = e; best = i; } }
    if (best >= 0) prepare(uncut[best]);
  }
  function work(eye) {
    if (rush.size) {                                                       // a floor falls: its hole before anything else, however much there is to do
      const t0 = performance.now(); let n = 0;
      for (const id of rush) { rush.delete(id); if (!queue.delete(id)) continue; fresh.delete(id); build(id); n++; if (performance.now() - t0 > LIM.ms * 2) break; }
      if (n) return;
    }
    if (smashes.length) { const t0 = performance.now(); do { const [p, h] = smashes[0]; if (CUT.has(p.kind) && !prepare(p)) return; smashes.shift(); swap(p.id); smash(p, h); } while (smashes.length && performance.now() - t0 < LIM.ms * 0.6); if (performance.now() - t0 > LIM.ms) return; }
    if (flights.length) { const t0 = performance.now(); do { const [out, h, crowd] = flights.shift(); bursts.play(ruin, { out }, h, true, crowd); } while (flights.length && performance.now() - t0 < LIM.ms * 0.4); if (performance.now() - t0 > LIM.ms) return; }
    if (queue.size) {
      const wave = clock - waveAt < 0.3, list = [...queue].filter(id => !(smashes.length && id < NP && smashes.some(s => s[0].id === id))).filter(id => !wave || clock - builtAt[id] > WAVE_PAUSE).map(id => [dist(id, eye) + (eyes && !seesPiece(id) ? 40 : 0) + (drawn[id] && !fresh.has(id) ? (state[id].want < state[id].detail && tight ? -99 : 12) : 0), id]).sort((a, b) => a[0] - b[0]), t0 = performance.now();
      for (const [, id] of list) { queue.delete(id); fresh.delete(id); build(id); if (performance.now() - t0 > LIM.ms) break; }
      return;
    }
    if (heaps.size) { const t0 = performance.now(); for (const [id, t] of heaps) if (clock >= t) { heaps.delete(id); heap(id, eye); if (performance.now() - t0 > LIM.ms * 0.6) break; } }
  }
  const fresh = new Set(), rush = new Set(), gonePosts = new Set();
  const need = id => { if (!state[id]) { const d = dist(id, seenFrom); store(id).want = spare < 400 || !shownOf(id) ? 0 : d < LIM.near ? LIM.best : d < LIM.mid ? 1 : 0; } queue.add(id); fresh.add(id); };

  const self = {
    group, onSwap: null, debris, dust, bursts, LIM,
    isDrawn: id => drawn[id] === 1,
    /** Outline of a drawn piece of floor, null while the whole one is there; `slabs` counts how often one that sags or has just been hit was drawn. */
    skin: id => (drawn[id] ? state[id]?.skin : null) ?? null, slabs: 0,
    /** The picture of this piece is not up to date yet. hurry: these first, a floor falls (said before `change`, which queues them). */
    waits: id => queue.has(id), hurry(ids) { for (const id of ids) rush.add(id); },
    /** ms that drawing has taken in this frame: other work that can wait does so when it was a lot. */
    spent: 0,
    /** Floors have begun to sag: what lies near them needs corners where it bends (sag.js). */
    bend() { for (const [id, s] of state.entries()) if (s && drawn[id] && !s.bent && bends(place(id))) queue.add(id); },
    get busy() { return !!(queue.size || heaps.size || smashes.length || flights.length); },
    get stats() { let triangles = 0, calls = 0; for (const a of all) if (a.mesh.visible) { triangles += a.triangles; calls++; } const h = heapSum(true); return { triangles, wounds: triangles - h, heaps: h, calls: calls + debris.mesh.visible + dust.points.visible + dust.veil.visible, debris: debris.stats().triangles, live: debris.stats().live, queue: queue.size + heaps.size + smashes.length }; },
    /** Only pictures of the pieces; for tests: { triangles, detail } of one. */
    piece: id => state[id],
    change(next, c) {
      ruin = next; const list = blows(ruin.log); const waves = list.filter(h => h.wave); if (waves.length) waveAt = clock;
      if (c.fresh) { gonePosts.clear(); for (const a of all) for (const key of [...a.parts.keys()]) a.set(key, null); debris.clear(); const back = []; for (let id = 0; id < drawn.length; id++) if (drawn[id]) { drawn[id] = 0; back.push(id); } for (const id of back) for (const s of spacesOf(id)) { let l = swaps.get(s); if (!l) swaps.set(s, l = []); l.push(id); } state.fill(null); queue.clear(); fresh.clear(); rush.clear(); heaps.clear(); smashes.length = flights.length = 0; lastWave.clear(); dust.clear(); }
      for (const id of c.touched) {
        const p = pieces[id];
        if (c.fresh && ruin.isWhole(id)) continue;                          // a new host has lost this blow: the static copy is back, nothing to draw
        if (p.kind === 'wall') { need(id); for (const h of p.holes) if (ruin.isGone(h)) need(h); for (const i of postsAt.get(id) ?? []) if (postHurt(ruin, posts[i])) need(NP + i); if (heapOf(p, ruin) > 0.12) heaps.set(id, c.fresh ? clock : clock + HEAP_WAIT); }
        else if (p.kind === 'slab') { need(id); if (p.storey > 0 && ruin.ver[id]) heaps.set(id, c.fresh ? clock : clock + HEAP_WAIT); }
        else if (ruin.isGone(id)) { need(id); if (c.fresh || !c.broken.includes(id)) swap(id); if (c.fresh && (p.kind === 'prop' || p.kind === 'door')) heaps.set(id, clock); }
      }
      posts.forEach((o, i) => { if (ruin.postGone[i] && !gonePosts.has(i)) { gonePosts.add(i); need(NP + i); for (const id of beside[i]) need(id); } });      // the walls that were nailed to it get torn ends
      // a beam that has fallen takes what was nailed to it along, the wounds of the walls under it and over it are drawn again; and a whole wall over it needs something to stand on (wound.js, carried)
      for (const o of (c.fresh ? ruin.fallen : c.fallen) ?? []) if (o.kind === 'beam') for (const k of [o.storey - 1, o.storey]) { const id = k < K ? at[o.cx + o.cz * N + k * N * N] ?? -1 : -1; if (id >= 0 && (state[id] || k === o.storey && pieces[id].kind === 'wall')) need(id); }
      if (!c.fresh) for (const [id, x, z] of c.out) if (pieces[id].kind === 'slab') for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = squares.get(`${pieces[id].storey},${(x + dx) >> 3},${(z + dz) >> 3}`); if (q !== undefined && q !== id && !c.touched.has(q) && ruin.ver[q]) need(q); }       // splinters of this floor stick out over the hole of the next
      const gone = c.out.filter(o => pieces[o[0]].kind === 'slab'), beams = (c.fallen ?? []).filter(o => o.kind === 'beam');                     // stumps of a rail stand on the floor that is left
      if (gone.length || beams.length) for (const p of rails) if (state[p.id] && ruin.isGone(p.id)) { const { x0, x1, z0, z1 } = p.box, by = (k, x, z, w) => k === p.storey && x < x1 + 0.05 && x + w > x0 - 0.05 && z < z1 + 0.05 && z + w > z0 - 0.05; if (gone.some(([id, x, z]) => by(pieces[id].storey, x * F, z * F, F)) || beams.some(o => by(o.storey, o.cx * CELL, o.cz * CELL, CELL))) need(p.id); }
      const holes = [...new Set(c.out.map(o => o[0]))].map(id => pieces[id]).filter(p => p.kind === 'slab');
      if (holes.length) for (const [id, s] of state.entries()) if (s?.heapTris && id < NP) { const b = pieces[id].box; if (holes.some(p => p.storey === pieces[id].storey - (pieces[id].kind === 'slab' ? 1 : 0) && p.box.x1 > b.x0 - 0.8 && p.box.x0 < b.x1 + 0.8 && p.box.z1 > b.z0 - 0.8 && p.box.z0 < b.z1 + 0.8)) heaps.set(id, clock); }
      if (c.fresh) return;
      for (const h of waves) if (h.r - (lastWave.get(h.key) ?? -9) > 0) { if (!lastWave.has(h.key)) dust.slam(h.x, h.storey * STOREY_H, h.z, SLAM_MM / 1000); lastWave.set(h.key, h.r); bursts.haze(h.x, h.y + 1.1, h.z, h.storey * STOREY_H, low ? 1 : 2, 2 + 1.2 * h.r); }                 // the whole room goes grey and clears within some seconds
      const groups = new Map(); for (const o of c.fly ?? c.out) { const h = blowFor(pieces[o[0]], list); let l = groups.get(h); if (!l) groups.set(h, l = []); l.push(o); } for (const h of list) if (!h.wave && h.piece.kind === 'wall' && !groups.has(h)) groups.set(h, []);
      for (const [h, out] of groups) {
        if (h && !h.wave) { bursts.play(ruin, { out }, h); continue; }
        const by = new Map(); for (const o of out) { let l = by.get(o[0]); if (!l) by.set(o[0], l = []); l.push(o); }           // the wave breaks a dozen pieces at once: what flies there comes over the next frames
        for (const [, l] of by) flights.push([l, h, Math.min(1, 14 / by.size)]);
      }
      for (const id of c.broken) { const p = pieces[id]; if (p.kind !== 'wall' && p.kind !== 'slab') { const h = blowFor(p, list) ?? { x: p.x, y: p.y, z: p.z, dx: 0, dz: 0, piece: p }; if (h.wave || c.snapped?.length) smashes.push([p, h]); else { swap(id); smash(p, h); } } }      // whatever breaks as a whole goes in the moment its parts are in the air
      for (const p of holes) debris.wake(p.box.x0, p.box.z0, p.box.x1, p.box.z1);
      for (const { box } of c.fallen ?? []) debris.wake(box.x0, box.z0, box.x1, box.z1);
    },
    /** dt in seconds, eye = camera position; visible(space, storey) -> can that room be seen; space -1 = outdoors at the height of that
     *  storey. What can be seen comes first; storeys and floors of which nothing can be seen are neither drawn nor counted. */
    update(dt, { eye, visible } = {}) {
      clock += dt; eye ??= { x: WORLD / 2, y: 1.6, z: WORLD / 2 };
      if (look(visible ?? null) || clock - planAt > (queue.size ? 0.1 : 0.4)) plan(eye);
      const t0 = performance.now(); if (self.busy) work(eye); else idle(eye); self.spent = performance.now() - t0;
      if (swaps.size) { if (self.onSwap) for (const [s, ids] of swaps) self.onSwap(s, ids); swaps.clear(); }
      debris.update(dt, eye); dust.update(dt, eye, roomOf(Math.floor(eye.x / CELL), Math.floor(eye.z / CELL), Math.floor(eye.y / STOREY_H)) >= 0); for (const a of all) a.settle();
    },
    /** Finish everything that waits, without regard for time (start of a round, tests). */
    flush(eye) { for (let i = 0; i < 4000 && self.busy; i++) self.update(0.05, { eye }); },
    /** While the map loads: draws some wounds for nobody, so that the browser has translated all this before the first blow. */
    warmUp(ms = 150) {
      const real = ruin, t0 = performance.now(), mid = pieces.find(p => p.kind === 'prop' && !p.storey) ?? pieces[0], left = () => performance.now() - t0 < ms; ruin = new Ruin(level); ruin.slamTo(slamCode(pieces, mid.x, mid.z, 0), 9);
      const list = pieces.filter(p => ruin.ver[p.id] && (p.kind === 'wall' || p.kind === 'slab')), g = scratch[0];
      for (let round = 0; round < 3 && left(); round++) for (const p of list) { if (!left()) break; for (const d of [LIM.best, 0]) { g.n = g.ni = 0; buildPiece(p, ruin, [g, g, g], lookOf(p), d); } if (p.kind === 'wall') { g.n = g.ni = 0; buildHeap(p, ruin, g, lookOf(p), LIM.best); } }
      for (const o of posts) { if (!left()) break; if (postHurt(ruin, o)) { g.n = g.ni = 0; buildPost(o, ruin, g, postLook, LIM.best); } }
      for (const p of pieces) { if (!left()) break; if (p.kind !== 'prop') continue; chunks(p); }
      ruin = real;
    },
    /** Can anything on this storey be seen? */
    shows: k => !!storeyShown[k],
    /** One nailed-on plank breaks: m = its place (x along it), { len, h, thick, color, half }: half = one end stays; push = { x, z } away from the blow, or null: it drops. */
    plank(m, { len, h, thick, color, half }, push) { bursts.plank(new THREE.Matrix4().copy(m), len, h, thick, color, half, push); },
    dispose() { for (const a of all) a.dispose(); debris.dispose(); dust.dispose(); group.clear(); state.fill(null); queue.clear(); heaps.clear(); smashes.length = 0; },
  };
  for (const a of all) a.settle();
  return self;
}
