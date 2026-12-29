// What holds the storeys together: the edges of the floors, flights of stairs, banisters, roofs of any shape with their eaves. Everything is
// in world coordinates; g.storey says whose light falls on it, g.space from where it is seen, g.tag with which piece it goes.
import { CELL, GRID, STOREY_H, SLAB_H, WALL_H, STRUCT, FLOOR } from '../shared/constants.js';
import { LAYER as L } from './world-textures.js';
import { TRIM, SHED, WHITE, STAIR, DOORWAY, CEILING, SOFFIT, EAVES, WALL_CORE, TERRACOTTA, CLOTH, FLOOR_PAINT } from './world-look.js';
import { greedy, slab, sidingV, isWallish } from './world-house.js';

const N = GRID, A = N * N, SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]], uniq = l => [...new Set(l)];

/** Quad through four points in order, turned so that it faces (nx, ny, nz). */
function facing(g, p, n, uv) {
  const [a, b, c, d] = p, u = c.map((v, i) => v - a[i]), w = d.map((v, i) => v - b[i]);
  const dot = (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2];
  if (dot >= 0) g.quad(...p, uv); else g.quad(a, d, p[2], b, uv && [uv[0], uv[3], uv[2], uv[1]]);
}
/** Joins equal neighbours along the rims of cells: key(i, dx, dz) null = nothing here; cb(P, Q, [nx, nz], key) with P, Q = ends of the run on the grid (x, z in metres). */
function rims(key, cb) {
  for (const [dx, dz] of SIDES) for (let line = 0; line < N; line++) {
    let run = null, start = 0;
    for (let k = 0; k <= N; k++) {
      const v = k < N ? key(dz ? k + line * N : line + k * N, dx, dz) : null;
      if (v === run) continue;
      if (run !== null) { const e = (line + (dx + dz > 0 ? 1 : 0)) * CELL, p = t => (dz ? [t * CELL, e] : [e, t * CELL]); cb(p(start), p(k), [dx, dz], run); }
      run = v; start = k;
    }
  }
}

/**
 * The 30 cm between two storeys, for every slab from k = 1 up: boards and a white moulding on the facade (never brick), a white board round stairwells,
 * raw wood where a beam shows once the floor beside it is gone.
 */
export function buildSlabEdges(g, level, survey, tags) {
  const { struct, roomId, cover } = level, K = level.storeys, looks = [];
  for (let k = 1; k <= K; k++) {
    const on = level.slab.subarray(k * A, k * A + A), o = (k - 1) * A, room = i => roomId[i + o], above = i => (k < K ? roomId[i + k * A] : -1), y0 = k * STOREY_H - SLAB_H, y1 = k * STOREY_H, id = look => { const s = JSON.stringify(look); let i = looks.findIndex(l => l.s === s); if (i < 0) i = looks.push({ s, ...look }) - 1; return i; };
    g.storey = k - 1;
    rims((i, dx, dz) => {
      if (!on[i]) return null;
      const j = i + dx + dz * N, own = tags.under(i, k), tag = tags.tag(tags.run(i, k));
      if (on[j]) return (own < 0 || tags.isBeam(own)) && tags.under(j, k) >= 0 && !tags.isBeam(tags.under(j, k)) ? id({ kind: 'beam', tag, space: uniq([room(j), above(j)]) }) : null;
      if (room(j) >= 0) return id({ kind: 'well', tag, space: uniq([room(j), above(j)]) });
      const shed = k === 1 && survey.storeys[0].shed(i), deck = room(i) < 0 && !isWallish(struct[i + o]);
      return id({ kind: shed ? 'shed' : deck ? 'deck' : cover[i + o] === 2 ? 'eaves' : 'band', tag, space: [-1] });
    }, (P, Q, [nx, nz], key) => {
      const { kind, tag, space } = looks[key], n = [nx, 0, nz], out = d => [P, Q].map(p => [p[0] + nx * d, p[1] + nz * d]);
      const plate = (a, b, d, color, layer = L.FLAT, v = y => y) => { const [p, q] = out(d), u = t => (nx ? t[1] * -nx : t[0] * nz); g.paint(color, layer); facing(g, [[p[0], a, p[1]], [q[0], a, q[1]], [q[0], b, q[1]], [p[0], b, p[1]]], n, [[u(p), v(a)], [u(q), v(a)], [u(q), v(b)], [u(p), v(b)]]); };
      const shelf = (y, up, d) => { const [p, q] = out(d); facing(g, [[P[0], y, P[1]], [Q[0], y, Q[1]], [q[0], y, q[1]], [p[0], y, p[1]]], [0, up, 0]); };
      g.tag = tag; g.space = space.length > 1 ? space : space[0];
      if (kind === 'beam') plate(y0 + 0.012, y1 - 0.004, 0, WALL_CORE.joist, L.PLANKS);       // flush with the ceiling it would show through it as a dotted line
      else if (kind === 'well') { plate(y0 - 0.02, y1 + 0.005, 0.02, TRIM); shelf(y1 + 0.005, 1, 0.02); shelf(y0 - 0.02, -1, 0.02); }
      else if (kind === 'deck') plate(y0, y1 + 0.005, 0, TRIM);
      else if (kind === 'shed') plate(y0, y1, 0, SHED.wall, L.PLANKS, y => sidingV(WALL_H + (y - y0) * 1.125));
      else { plate(y0, y1, 0, survey.paint.wall, L.SIDING, y => sidingV(WALL_H + (y - y0) * 1.125)); if (kind === 'band') { plate(y1 - 0.12, y1 + 0.01, 0.035, TRIM); shelf(y1 + 0.01, 1, 0.035); shelf(y1 - 0.12, -1, 0.035); } }
    });
  }
  g.tag = 0; g.space = -1;
}

/** Nine treads of half a metre. The lowest flight is massive (a cupboard hides in its tall end), the others are open underneath. */
export function buildStairs(g, level, survey) {
  const D = 0.5, R = STOREY_H / 10, W = 1.5, n = 9;
  for (const s of level.stairs) {
    const mx = (s.box.x0 + s.box.x1) / 2, mz = (s.box.z0 + s.box.z1) / 2, cell = Math.floor(mx / CELL) + Math.floor(mz / CELL) * N, low = level.roomId[cell + s.storey * A], high = level.roomId[cell + (s.storey + 1) * A], ry = s.dir * Math.PI / 2;
    const solidAt = (lx, lz) => { const c = Math.cos(ry), q = Math.sin(ry), x = s.x + lx * c + lz * q, z = s.z - lx * q + lz * c, i = Math.floor(x / CELL) + Math.floor(z / CELL) * N; return isWallish(level.struct[i + s.storey * A]); };
    const wall = survey.wallPaint(low, s.storey).bands.at(-1), lower = () => g.paint(wall[2], wall[1]), white = () => g.paint(STAIR.side), runner = [CLOTH.navy, '#7d3f38', CLOTH.forest, '#8d7f6a'][level.seed & 3];
    g.storey = s.storey; g.space = uniq([low, high]); g.tag = 0;
    g.at(s.x, s.y, s.z, { ry }, () => {          // local: x across, climbing towards -z
      for (let i = 0; i < n; i++) {
        const z = -i * D, y = (i + 1) * R, x = W / 2;
        g.paint(STAIR.tread, L.GRAIN); g.box(0, y - 0.05, z - D / 2 + 0.02, W, 0.05, D + 0.04, 0, s.solid ? 'b' : '');
        g.paint(STAIR.riser); g.quad([-x, y - R, z], [x, y - R, z], [x, y - 0.05, z], [-x, y - 0.05, z]);
        g.paint(runner, L.FABRIC); g.quad([-0.42, y + 0.004, z + 0.044], [0.42, y + 0.004, z + 0.044], [0.42, y + 0.004, z - D], [-0.42, y + 0.004, z - D]); g.quad([-0.42, y - R, z + 0.006], [0.42, y - R, z + 0.006], [0.42, y + 0.004, z + 0.044], [-0.42, y + 0.004, z + 0.044]);       // a carpet runner; its front shows where to step
        for (const q of [-1, 1]) {               // white stringer, under the massive flight the wall of the room
          const X = q * (x - 0.015), a0 = Math.max(0, y - R - 0.24), a1 = y - 0.24, side = p => facing(g, p, [q, 0, 0], p.map(v => [v[2], v[1]]));
          white(); side([[X, a0, z], [X, a1, z - D], [X, y - 0.05, z - D], [X, y - 0.05, z]]);
          if (s.solid) { lower(); side([[X, 0, z], [X, 0, z - D], [X, a1, z - D], [X, a0, z]]); }
        }
        if (!s.solid) { const b0 = Math.max(0, y - R - 0.24), b1 = y - 0.24; g.paint(CEILING, L.PLASTER); facing(g, [[-x, b0, z], [x, b0, z], [x, b1, z - D], [-x, b1, z - D]], [0, -1, 0]); }
      }
      const end = -n * D, top = n * R - 0.05;
      if (!s.solid) { white(); facing(g, [[-W / 2, n * R - 0.24, end], [W / 2, n * R - 0.24, end], [W / 2, top, end], [-W / 2, top, end]], [0, 0, -1]); } else {
        // the tall end: wall round the cupboard door, a dark closet behind it
        const w = 0.55, h = 2.1, back = end + 0.95, q = (p, m) => facing(g, p, m);
        lower(); for (const k of [-1, 1]) q([[k * w, 0, end], [k * W / 2, 0, end], [k * W / 2, h, end], [k * w, h, end]], [0, 0, -1]); q([[-W / 2, h, end], [W / 2, h, end], [W / 2, top, end], [-W / 2, top, end]], [0, 0, -1]);
        g.paint(STAIR.closet, L.PLASTER); for (const k of [-1, 1]) q([[k * w, 0, end], [k * w, 0, back], [k * w, h, back], [k * w, h, end]], [-k, 0, 0]);
        q([[-w, 0, back], [w, 0, back], [w, h, back], [-w, h, back]], [0, 0, -1]); q([[-w, h, end], [w, h, end], [w, h, back], [-w, h, back]], [0, -1, 0]); q([[-w, 0.01, end], [w, 0.01, end], [w, 0.01, back], [-w, 0.01, back]], [0, 1, 0]);
        g.paint(DOORWAY); for (const k of [-1, 1]) g.box(k * (w + 0.05), 0, end - 0.015, 0.1, h + 0.1, 0.05, 0, 'b'); g.box(0, h, end - 0.015, 1.1, 0.1, 0.05, 0);
      }
      for (const q of [-1, 1]) {                 // a banister on every side without a wall
        let open = 0; for (let i = 0; i < n; i++) if (!solidAt(q * (W / 2 + 0.25), -(i + 0.5) * D)) open++;
        if (open < 5) continue;
        const X = q * (W / 2 - 0.05), rail = i => i * R + 0.9 + R / 2, lo = 0, hi = n - 0.6;
        g.paint(TRIM); for (let i = 0; i < n; i++) for (const t of g.simple ? [0.5] : [0.25, 0.75]) g.box(X, (i + 1) * R, -(i + t) * D, 0.035, rail(i + t) - (i + 1) * R, 0.035, 0, 'tb');
        g.paint(STAIR.rail, L.GRAIN); const z0 = -lo * D, z1 = -hi * D, y0 = rail(lo), y1 = rail(hi), a = 0.035, h = 0.06, c = (sx, y, z) => [X + sx * a, y, z];
        facing(g, [c(-1, y0 + h, z0), c(1, y0 + h, z0), c(1, y1 + h, z1), c(-1, y1 + h, z1)], [0, 1, 0]); facing(g, [c(-1, y0, z0), c(1, y0, z0), c(1, y1, z1), c(-1, y1, z1)], [0, -1, 0]);
        for (const k of [-1, 1]) facing(g, [c(k, y0, z0), c(k, y1, z1), c(k, y1 + h, z1), c(k, y0 + h, z0)], [k, 0, 0]); facing(g, [c(-1, y1, z1), c(1, y1, z1), c(1, y1 + h, z1), c(-1, y1 + h, z1)], [0, 0, -1]);
        g.paint(TRIM); g.box(X, 0, 0.02, 0.11, 1.12, 0.11, 0, 'b'); g.paint(STAIR.rail, L.GRAIN); g.box(X, 1.12, 0.02, 0.15, 0.035, 0.15, 0); g.ball(X, 1.2, 0.02, 0.055, 0.055, 0.055, 8);          // newel post
      }
    });
  }
  g.storey = 0; g.space = -1;
}

/** Places for dormers: where a side of the roof runs straight for 2.5 m and climbs for as long. put(x, z, dx, dz): middle of the eave, the way out. At most two a side, four a roof. */
function dormers(H, exposed, own, put) {
  let left = 4;
  for (const [dx, dz] of SIDES) for (let line = 0; line < N; line++) {
    const cell = t => (dz ? t + line * N : line + t * N), e = line + (dx + dz > 0 ? 1 : 0), high = (t, d) => (dz ? H(t, e - dz * d) : H(e - dx * d, t));
    const fits = t => { for (let q = -2; q < 2; q++) { if (t + q < 0 || t + q >= N || !exposed(cell(t + q), dx, dz)) return false; for (let d = 0; d < 5; d++) if (!own[cell(t + q) - (dx + dz * N) * d]) return false; } for (let q = -2; q <= 2; q++) for (let d = 0; d < 6; d++) if (Math.abs(high(t + q, d) - d * 0.25) > 1e-6) return false; return true; };
    for (let t = 0; t < N; t++) {
      if (!fits(t)) continue;
      const t0 = t; while (fits(t + 1)) t++;
      for (const m of t - t0 > 8 ? [t0 + 1, t - 1] : [Math.round((t0 + t) / 2)]) if (left-- > 0) put(...(dz ? [m * CELL, e * CELL] : [e * CELL, m * CELL]), dx, dz);
    }
  }
}
/** Gabled dormer with a lit window; origin on the eave line, -z = outdoors, the roof climbs one in two behind it. */
function dormer(g, tiles, paint) {
  const w = 0.56, z = 0.5, eave = 0.86, pitch = 0.6, ridge = eave + w * pitch, wall = () => g.paint(paint.wall, L.SIDING), uv = (u, y) => [u, sidingV(y)];
  wall(); g.quad([w, 0.2, z], [-w, 0.2, z], [-w, eave, z], [w, eave, z], [uv(-w, 0.2), uv(w, 0.2), uv(w, eave), uv(-w, eave)]);
  g.quad([w, eave, z], [-w, eave, z], [0, ridge, z], [0, ridge, z], [uv(-w, eave), uv(w, eave), uv(0, ridge), uv(0, ridge)]);
  for (const s of [-1, 1]) facing(g, [[s * w, z / 2, z], [s * w, eave, z], [s * w, eave, eave * 2], [s * w, eave, eave * 2]], [s, 0, 0], [uv(z, z / 2), uv(z, eave), uv(eave * 2, eave), uv(eave * 2, eave)]);
  g.paint(TRIM); g.box(0, 0.3, z - 0.02, 0.74, 0.56, 0.05, 0, 'k'); g.box(0, 0.27, z - 0.05, 0.84, 0.05, 0.1, 0, 'k'); g.paint([0.8, 0.6, 0.34]); for (const s of [-1, 1]) g.box(s * 0.155, 0.35, z - 0.047, 0.27, 0.46, 0.006, 0, 'lrtbk'); g.paint(TRIM); g.box(0, 0.565, z - 0.053, 0.6, 0.03, 0.01, 0, 'lrk');
  const out = w + 0.13, low = eave - 0.13 * pitch, z0 = z - 0.16;
  for (const s of [-1, 1]) {
    const len = Math.hypot(out, ridge - low); tiles.paint(paint.roof, L.ROOF); facing(tiles, [[s * out, low + 0.02, z0], [0, ridge + 0.02, z0], [0, ridge + 0.02, ridge * 2 + 0.05], [s * out, low + 0.02, low * 2 + 0.05]], [s * pitch, 1, 0], [[z0, 0], [z0, len], [ridge * 2, len], [low * 2, 0]]);
    g.paint(EAVES); facing(g, [[s * out, low - 0.07, z0], [0, ridge - 0.07, z0], [0, ridge + 0.025, z0], [s * out, low + 0.025, z0]], [0, 0, -1]); g.paint(SOFFIT, L.PLANKS); facing(g, [[s * out, low - 0.07, z0], [0, ridge - 0.07, z0], [0, ridge - 0.07, z + 0.02], [s * out, low - 0.07, low * 2 - 0.1]], [0, -1, 0]);
    g.paint(EAVES); facing(g, [[s * out, low - 0.07, z0], [s * out, low + 0.025, z0], [s * out, low + 0.025, low * 2 + 0.05], [s * out, low - 0.07, low * 2 - 0.1]], [s, 0, 0]);
  }
}
/** Handrail: oak indoors, white on balconies and terraces. */
export const railTop = kind => (kind === 'well' ? STAIR.rail : TRIM);
/** Banisters round stairwells, on balconies and terraces: the shape things.js throws about when they break. */
export function buildRails(g, level, survey, tags) {
  for (const r of level.rails) {
    const p = tags.pieces[tags.rail[r.id]]; if (!p) continue;
    const x = r.axis === 'x', b = p.box, len = x ? b.x1 - b.x0 : b.z1 - b.z0, X = (b.x0 + b.x1) / 2, Z = (b.z0 + b.z1) / 2, at = k => [-0.3, 0.3].map(d => level.roomId[Math.floor((X + (x ? 0 : d)) / CELL) + Math.floor((Z + (x ? d : 0)) / CELL) * N + k * A]);
    g.storey = r.storey; g.tag = tags.tag(p.id); g.space = r.kind === 'well' ? uniq([...at(r.storey), ...at(r.storey - 1)].filter(v => v >= 0)) : -1;
    g.at(X, b.y0, Z, { ry: x ? 0 : -Math.PI / 2 }, () => {
      g.paint(railTop(r.kind)); g.box(0, 0.84, 0, len, 0.06, 0.07, 0);
      g.paint(TRIM); for (let t = 0.125; t < len; t += 0.25) g.box(t - len / 2, 0, 0, 0.035, 0.84, 0.035, 0, 'tb');
      for (const e of [-1, 1]) g.box(e * (len / 2 - 0.03), 0, 0, 0.06, 0.94, 0.06, 0, 'b');
    });
  }
  g.tag = 0; g.storey = 0; g.space = -1;
}

const SHED_OUT = 0.3;
/** Roofs. Tiles go into `tiles` (one mesh, the shape of buildRoofPart in wound.js), eaves, gables and flat roofs into g. */
export function buildRoofs(g, tiles, level, survey, tags, rnd) {
  let best = null;
  g.space = tiles.space = -1;
  for (const r of level.roofs) {
    const k = r.storey + 1, y1 = k * STOREY_H + (r.kind === 'flat' ? 0 : 0.02), own = new Uint8Array(A), shed = r.storey === 0 && survey.storeys[0].shed(r.cells[0] % A), x0 = Math.round(r.x / CELL), z0 = Math.round(r.z / CELL), tagOf = i => tags.tag(tags.tile(i, k));
    for (const c of r.cells) own[c % A] = 1;
    const higher = i => k < level.storeys && (isWallish(level.struct[i + k * A]) || level.roomId[i + k * A] >= 0), top = k < level.storeys ? k : r.storey;
    g.storey = tiles.storey = Math.min(top, level.storeys - 1);
    if (r.kind === 'flat') {
      if (k === level.storeys) { const [layer, color] = FLOOR_PAINT[FLOOR.GRAVEL]; g.paint(shed ? SHED.roof : color, layer); greedy(i => (own[i] ? tagOf(i) : null), (a, b, c, d, tag) => { g.tag = tag; slab(g, a * CELL, b * CELL, c * CELL, d * CELL, y1 + 0.005); }); }
      rims((i, dx, dz) => (own[i] && !own[i + dx + dz * N] && !higher(i + dx + dz * N) ? tagOf(i) : null), (P, Q, [nx, nz], tag) => {       // a kerb all round
        g.tag = tag;
        if (shed) {                              // the shed gets a felt roof that stands out over its walls on a white board, or it would be a crate
          const len = (nx ? Q[1] - P[1] : Q[0] - P[0]) + 2 * SHED_OUT, box = (t, out, y, h, open) => g.box((P[0] + Q[0]) / 2 - nx * (t / 2 - out), y, (P[1] + Q[1]) / 2 - nz * (t / 2 - out), nx ? t : len, h, nx ? len : t, 0, open);
          g.paint(SHED.post); box(SHED_OUT + 0.1, SHED_OUT - 0.03, y1 - 0.1, 0.14, 't'); g.paint(SHED.roof); box(SHED_OUT + 0.2, SHED_OUT, y1 + 0.04, 0.07, ''); return;
        }
        g.paint(TRIM); g.box((P[0] + Q[0]) / 2 - nx * 0.06, y1 - 0.06, (P[1] + Q[1]) / 2 - nz * 0.06, nx ? 0.2 : Q[0] - P[0] + 0.12, 0.22, nx ? Q[1] - P[1] + 0.12 : 0.2, 0);
      });
      continue;
    }
    const W = r.w + 1, H = (x, z) => { const a = x - x0, b = z - z0, h = a < 0 || b < 0 || a > r.w || b > r.d ? 0 : r.h[a + b * W]; return h > 250 ? 0 : h * 0.25; };
    if (!shed) for (const c of r.cells) { const i = c % A, x = i % N, z = (i / N) | 0, h = H(x, z); if (own[i - 1] && own[i - N] && (!best || y1 + h > best.y)) best = { y: y1 + h, x: x * CELL, z: z * CELL, i, k, tag: tagOf(i), storey: g.storey }; }
    // tiles: as few triangles as the slopes allow, never across two squares that break on their own
    tiles.paint(shed ? SHED.roof : survey.paint.roof, L.ROOF);
    const face = (...c) => {
      const p = c.map(([x, z]) => [x * CELL, y1 + H(x, z), z * CELL]), u = p[1].map((v, i) => v - p[0][i]), w = p[2].map((v, i) => v - p[0][i]);
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; if (n[1] < 0) { n = n.map(v => -v); p.reverse(); }
      const steep = Math.abs(n[0]) > Math.abs(n[2]), ids = p.map(q => tiles.vert(...q, ...n, steep ? q[2] : q[0], (steep ? q[0] : q[2]) * 1.12)); tiles.tri(ids[0], ids[1], ids[2]); if (ids.length > 3) tiles.tri(ids[0], ids[2], ids[3]);
    };
    const done = new Uint8Array(A);
    for (const c of r.cells) {
      const i = c % A, x = i % N, z = (i / N) | 0; if (done[i]) continue;
      const a = H(x, z), sx = H(x + 1, z) - a, sz = H(x, z + 1) - a, flat = (X, Z) => Math.abs(H(X, Z) - a - (X - x) * sx - (Z - z) * sz) < 1e-6, free = (X, Z) => { const j = X + Z * N; return own[j] && !done[j] && X >> 2 === x >> 2 && Z >> 2 === z >> 2 && flat(X, Z) && flat(X + 1, Z) && flat(X, Z + 1) && flat(X + 1, Z + 1); };
      tiles.tag = tagOf(i);
      if (free(x, z)) {
        let w = 1, d = 1; while (free(x + w, z)) w++;
        grow: for (;; d++) for (let q = 0; q < w; q++) if (!free(x + q, z + d)) break grow;
        for (let b = 0; b < d; b++) for (let q = 0; q < w; q++) done[x + q + (z + b) * N] = 1;
        face([x, z], [x, z + d], [x + w, z + d], [x + w, z]);
      } else {
        const b = H(x + 1, z), e = H(x, z + 1), f = H(x + 1, z + 1); done[i] = 1;
        if (Math.abs(a - f) >= Math.abs(b - e)) { face([x, z], [x, z + 1], [x + 1, z + 1]); face([x, z], [x + 1, z + 1], [x + 1, z]); } else { face([x, z], [x, z + 1], [x + 1, z]); face([x + 1, z], [x, z + 1], [x + 1, z + 1]); }
      }
    }
    // eaves: 40 cm of roof beyond the wall, mitred at the corners, a white board on their edge, planks underneath; gables are closed with clapboards
    const rim = new Map(), OUT = shed ? 0.25 : 0.4, exposed = (i, dx, dz) => own[i] && !own[i + dx + dz * N] && !higher(i + dx + dz * N), ends = (i, dx, dz) => { const x = i % N, z = (i / N) | 0; return dx ? [[x + (dx > 0), z], [x + (dx > 0), z + 1]] : [[x, z + (dz > 0)], [x + 1, z + (dz > 0)]]; };
    for (let i = 0; i < A; i++) if (own[i]) for (const [dx, dz] of SIDES) if (exposed(i, dx, dz)) for (const [x, z] of ends(i, dx, dz)) { const q = x + z * 256; let o = rim.get(q); if (!o) rim.set(q, o = [0, 0]); if (dx) o[0] = dx * OUT; else o[1] = dz * OUT; }
    const slope = (i, dx, dz) => { const [p, q] = ends(i, dx, dz); return H(...q) - H(...p); };
    rims((i, dx, dz) => (exposed(i, dx, dz) ? tagOf(i) * 16 + slope(i, dx, dz) * 4 + 4 : null), (P, Q, [nx, nz], key) => {
      const ends = [P, Q].map(p => { const x = Math.round(p[0] / CELL), z = Math.round(p[1] / CELL), h = H(x, z), o = rim.get(x + z * 256) ?? [nx * OUT, nz * OUT]; return { x: p[0], z: p[1], h, X: p[0] + o[0], Z: p[1] + o[1], y: y1 + h - (h ? 0 : OUT / 2) }; }), [a, b] = ends, n = [nx, 0, nz];
      tiles.tag = g.tag = Math.floor(key / 16); tiles.paint(shed ? SHED.roof : survey.paint.roof, L.ROOF);
      const uv = (x, z) => (nx ? [z, x * 1.12] : [x, z * 1.12]);
      facing(tiles, [[a.x, y1 + a.h, a.z], [b.x, y1 + b.h, b.z], [b.X, b.y, b.Z], [a.X, a.y, a.Z]], [0, 1, 0], [uv(a.x, a.z), uv(b.x, b.z), uv(b.X, b.Z), uv(a.X, a.Z)]);
      g.paint(shed ? SHED.post : EAVES); facing(g, [[a.X, a.y - 0.17, a.Z], [b.X, b.y - 0.17, b.Z], [b.X, b.y + 0.015, b.Z], [a.X, a.y + 0.015, a.Z]], n);
      g.paint(shed ? SHED.soffit : SOFFIT, L.PLANKS); facing(g, [[a.x, a.y - 0.17, a.z], [b.x, b.y - 0.17, b.z], [b.X, b.y - 0.17, b.Z], [a.X, a.y - 0.17, a.Z]], [0, -1, 0], [a, b].flatMap(q => [[q.x, q.z]]).concat([[b.X, b.Z], [a.X, a.Z]]));
      if (a.h || b.h) { g.tag = 0; g.paint(shed ? SHED.wall : survey.paint.wall, shed ? L.PLANKS : L.SIDING); const u = q => (nx ? q.z * -nx : q.x * nz), low = 0.03; facing(g, [[a.x, y1 - low, a.z], [b.x, y1 - low, b.z], [b.x, y1 + b.h, b.z], [a.x, y1 + a.h, a.z]], n, [[u(a), sidingV(-low)], [u(b), sidingV(-low)], [u(b), sidingV(b.h)], [u(a), sidingV(a.h)]]); }
    });
    if (!shed) dormers(H, exposed, own, (x, z, dx, dz) => {
      const i = Math.floor(x / CELL) + Math.floor(z / CELL) * N, at = d => { const X = x - dx * d, Z = z - dz * d; return { piece: tags.tile(Math.floor(X / CELL) + Math.floor(Z / CELL) * N, k), x: X, y: k * STOREY_H - 0.15, z: Z }; };
      if (best && best.k === k && Math.hypot(best.x - x + dx * 1.5, best.z - z + dz * 1.5) < 1.7) return;
      g.tag = tiles.tag = own[i - dx - dz * N] ? tags.any([at(0.7), at(1.4), at(2.1)]) : 0; const turn = { ry: dx ? (dx > 0 ? -Math.PI / 2 : Math.PI / 2) : dz > 0 ? Math.PI : 0 };
      g.at(x, y1, z, turn, () => tiles.at(x, y1, z, turn, () => dormer(g, tiles, survey.paint)));
    });
  }
  if (best) {                                    // chimney by the ridge of the highest roof
    const cx = best.x + (rnd() < 0.5 ? 0.25 : -0.25), cz = best.z + 0.25, y = best.y; tiles.tag = best.tag; tiles.storey = best.storey;
    tiles.paint(WALL_CORE.brick, L.BRICK); tiles.box(cx, y - 1, cz, 0.75, 2.0, 0.75, 0.03, 'b'); tiles.paint(WHITE, L.CONCRETE); tiles.box(cx, y + 1, cz, 0.92, 0.14, 0.92, 0.03);
    tiles.paint(TERRACOTTA); for (const s of [-0.17, 0.17]) tiles.cyl(cx + s, y + 1.12, cz, 0.12, 0.1, 0.28, 8);
  }
  g.tag = tiles.tag = 0; g.storey = tiles.storey = 0;
}
