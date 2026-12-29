// Draws what is left of a smashed wall, post, floor or roof, the way American houses are built: torn wallpaper, drywall, studs with pink insulation
// between them, sheathing under the siding, plywood on joists, cracks, cables, rubble at the foot. The hidden units (shared/fracture.js) only say where the core is; every edge that is seen is made
// here, from them and from the points of impact, and never runs along them. Purely visual, so ordinary floating point is fine.
import { CELL, GRID as N, STOREY_H, SLAB_H, WALL_H, rng } from '../shared/constants.js';
import { U, V, F, WALL_ROWS, hash, needOf } from '../shared/fracture.js';
import { LAYER as L } from './world-textures.js';
import { contour, split } from './contour.js';
import { TRIM, WALL_CORE, ATTIC } from './world-look.js';

export const SKIN = 0.025, LAID = 0.012;      // LAID = thickness of carpet and tiles
export { TRIM };
export const PLASTER = WALL_CORE.drywall, PAPER = WALL_CORE.paper, STUD = WALL_CORE.stud, BATT = WALL_CORE.batt, SHEATHING = WALL_CORE.sheathing, JOIST = WALL_CORE.joist, TORN = '#ecc78f';
const DARK = '#4b423b', BRICKS = ['#a87866', '#9a6a5a', '#b58674', '#8f6153'];
const h1 = (a, b, c) => hash(a, b, c) / 255, lerp = (a, b, k) => a + (b - a) * k, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const COS = Array.from({ length: 64 }, (_, i) => Math.cos(i * Math.PI / 32)), SIN = Array.from({ length: 64 }, (_, i) => Math.sin(i * Math.PI / 32));

/** Paint of one side ({ color, layer, wainscot: { color, layer, h }, plinth: { color, layer, h }, trim }) as bands from the floor up. */
export function bandsOf(paint) {
  const low = paint.wainscot ?? paint.plinth, h = low?.h ?? 0.9;
  return paint.bands ??= [...(low ? [[h, low.layer, low.color]] : []), [WALL_H, paint.layer, paint.color]];
}
const railOf = paint => { const b = bandsOf(paint); return b.length > 1 ? b[0][0] : 0; };

/**
 * One piece in its present state. geo[0], geo[1] = its two sides (walls: towards lower and higher x or z; floors: ceiling, floor), geo[2] = everything
 * inside it and what lies at its foot; the three may be one and the same Geo. look = { sides: [Paint, Paint], cell?(cell) -> { sides } (floors),
 * roof? }. detail: 0 far, 1 phone, 2 high; most = triangles it may cost (it gets coarser until it fits). Untouched pieces come out as the plain surfaces of the static world.
 */
export function buildPiece(p, ruin, geo, look, detail, most = MOST[detail]) {
  const from = geo.map(g => [g.n, g.ni]);
  const key = `${p.id} ${most}`; let known = last.get(ruin); if (!known) last.set(ruin, known = new Map());
  for (coarse = known.get(key) ?? 0; ; coarse++) {
    draw(p, ruin, geo, look, detail); let n = 0; geo.forEach((g, i) => { if (geo.indexOf(g) === i) n += (g.ni - from[i][1]) / 3; }); if (n <= most || coarse === 5) break;
    geo.forEach((g, i) => { [g.n, g.ni] = from[i]; });                              // too rich for its distance: the same picture from fewer and larger parts
  }
  known.set(key, coarse); coarse = 0;
}
const last = new WeakMap(), MOST = [200, 700, 1e9]; let coarse = 0;
function draw(p, ruin, geo, look, detail) {
  if (p.kind === 'wall') buildWall(p, ruin, geo, look, detail); else if (p.kind === 'slab') buildSlab(p, ruin, geo, look, detail);
}

// ---- drawing on planes ---------------------------------------------------------------------------------------------
/** A plane to draw on: (u, v) in the plane, d metres behind its surface. */
function plane(g, at, normal, uSign = 1, uvOf = (u, v) => [u * uSign, v]) {
  const [ox, oy, oz] = at(0, 0, 0), [ax, ay, az] = at(1, 0, 0), [bx, by, bz] = at(0, 1, 0);
  const cx = (ay - oy) * (bz - oz) - (az - oz) * (by - oy), cy = (az - oz) * (bx - ox) - (ax - ox) * (bz - oz), cz = (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
  const flip = cx * normal[0] + cy * normal[1] + cz * normal[2] < 0, behind = normal.map(v => -v);
  const self = {
    at, normal, g,
    poly(points, d = 0, back = false, uv = uvOf) {
      const n = back ? behind : normal, turn = flip !== back; let a = 0, b = 0;
      for (let k = 0; k < points.length; k++) { const p = points[k], w = at(p[0], p[1], d), t = uv(p[0], p[1]), i = g.vert(w[0], w[1], w[2], n[0], n[1], n[2], t[0], t[1]); if (!k) a = i; else { if (k > 1) turn ? g.tri(a, i, b) : g.tri(a, b, i); b = i; } }
    },
    rect(u0, v0, u1, v1, d = 0, back = false, uv = uvOf) { self.poly([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], d, back, uv); },
    /** Wall from depth d0 to d1 along a segment whose material lies on the left: faces to the right. */
    rim(u0, v0, u1, v1, d0, d1) {
      const l = Math.hypot(u1 - u0, v1 - v0) || 1, e = at((v1 - v0) / l, -(u1 - u0) / l, 0), nx = e[0] - ox, ny = e[1] - oy, nz = e[2] - oz;
      const a = g.vert(...at(u0, v0, d0), nx, ny, nz, 0, 0), b = g.vert(...at(u1, v1, d0), nx, ny, nz, l, 0), c = g.vert(...at(u1, v1, d1), nx, ny, nz, l, d1 - d0), d = g.vert(...at(u0, v0, d1), nx, ny, nz, 0, d1 - d0);
      if (flip) { g.tri(a, b, c); g.tri(a, c, d); } else { g.tri(a, c, b); g.tri(a, d, c); }
    },
  };
  return self;
}
/** The two faces of a wall piece, side 0 | 1, and the frame everything inside it is measured in: u along it, v up, d from side 0. */
function frameOf(p, g0, g1 = g0) {
  const a = p.axis === 'x', B = p.box, base = a ? B.x0 : B.z0;
  const len = p.cols * U, lap = u => (u < 1e-6 && u > -1e-6 ? -0.002 : Math.abs(u - len) < 1e-6 ? len + 0.002 : u);      // a hair under the neighbour, or its edge shows as a dotted line
  const at = side => (a ? (u, v, d) => [B.x0 + lap(u), B.y0 + v, side ? B.z1 - d : B.z0 + d] : (u, v, d) => [side ? B.x1 - d : B.x0 + d, B.y0 + v, B.z0 + lap(u)]);
  const face = (g, side, uvOf) => { const us = (side ? 1 : -1) * (a ? 1 : -1); return plane(g, at(side), a ? [0, 0, side ? 1 : -1] : [side ? 1 : -1, 0, 0], us, uvOf ? (u, v) => uvOf((base + u) * us, v) : (u, v) => [(base + u) * us, v]); };
  return { a, base, at: at(0), sign: a ? 1 : -1, face, faces: [face(g0, 0), face(g1, 1)] };
}
/** Box with free corners; order of the corners: bit 0 = u, 1 = v, 2 = d. show: letters l r d u f b. sign = handedness of (u, v, d). */
const FACE = { f: [1, 0, 2, 3], b: [4, 5, 7, 6], r: [5, 1, 3, 7], l: [0, 4, 6, 2], u: [6, 7, 3, 2], d: [0, 1, 5, 4] };
function block(g, at, sign, q, show, paintOf, uvOf) {
  const P = q.map(e => at(e[0], e[1], e[2]));
  for (const s of show) {
    const i = FACE[s], uv = paintOf(s) ? i.map(k => uvOf(q[k])) : i.map(k => (s === 'u' || s === 'd' ? [q[k][0], q[k][2]] : [q[k][2], q[k][1]])), [a, b, c, d] = i.map(k => P[k]);
    if (sign > 0) g.quad(a, b, c, d, uv); else g.quad(a, d, c, b, [uv[0], uv[3], uv[2], uv[1]]);
  }
}
const corners = (u0, v0, d0, u1, v1, d1) => [[u0, v0, d0], [u1, v0, d0], [u0, v1, d0], [u1, v1, d0], [u0, v0, d1], [u1, v0, d1], [u0, v1, d1], [u1, v1, d1]];

// ---- skins -----------------------------------------------------------------------------------------------------------
/** Star-shaped distance of a point to an impact: < 0 inside the torn region of size R (metres). */
function star(du, dv, R, seed, spikes = 13, wild = 0.55) {
  const d = Math.hypot(du, dv), a = (Math.atan2(dv, du) / (2 * Math.PI) + 1) * spikes, i = Math.floor(a);
  return d - R * (1 - wild / 2 + wild * lerp(h1(i % spikes, seed, 3), h1((i + 1) % spikes, seed, 3), a - i));
}
const smooth = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j; return lerp(lerp(h1(i, j, s), h1(i + 1, j, s), f), lerp(h1(i, j + 1, s), h1(i + 1, j + 1, s), f), g); };
/** Lattice of the skin of one wall side or ceiling: field, jittered positions. sub = nodes per unit. */
function skinField({ cols, rows, uw, vh, sub, solid, dead, marks, seed, reach, eps, ends = [] }) {
  const C = cols * sub, R = rows * sub, f = new Float32Array((C + 1) * (R + 1)).fill(1), W = C + 1;
  const gone = new Uint8Array(cols * rows), D = new Float32Array((C + 1) * (R + 1)).fill(9), is = (p, q) => p >= 0 && q >= 0 && p < cols && q < rows && gone[p + q * cols] === 1;
  let any = false;
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) if (dead(c, r)) { any = true; gone[c + r * cols] = 1; }
  ends.forEach((torn, e) => { if (torn) { any = true; for (let r = 0; r <= R; r++) for (let c = 0; c <= Math.min(C, 3 * sub); c++) D[(e ? C - c : c) + r * W] = (c / sub * uw) ** 2; } });      // the post it was nailed to has gone
  if (any) {                                             // squared distance of every node to where the core is missing, spread from the rim of the hole
    for (let q = 0; q < rows; q++) for (let p = 0; p < cols; p++) {
      if (!gone[p + q * cols]) continue;
      const inner = is(p - 1, q) && is(p + 1, q) && is(p, q - 1) && is(p, q + 1), k = inner ? 0 : 3 * sub;
      for (let r = Math.max(0, q * sub - k); r <= Math.min(R, (q + 1) * sub + k); r++) for (let c = Math.max(0, p * sub - k); c <= Math.min(C, (p + 1) * sub + k); c++) {
        const du = Math.max(p - c / sub, 0, c / sub - p - 1) * uw, dv = Math.max(q - r / sub, 0, r / sub - q - 1) * vh, d = du * du + dv * dv, i = c + r * W; if (d < D[i]) D[i] = d;
      }
    }
    for (let r = 0, i = 0; r <= R; r++) for (let c = 0; c <= C; c++, i++) if (D[i] < 9) {      // plaster keeps up to the very edge here and is off by a foot there
      const big = smooth(c / sub / 3.1, r / sub / 2.6, seed + 5); f[i] = Math.min(1, (Math.sqrt(D[i]) - reach * (0.12 + 3.0 * big * big + 0.5 * h1(c, r, seed))) / 0.12);
    }
  }
  for (const m of marks) {
    const k = m.R * 1.4, lo = (v, s) => Math.max(0, Math.floor((v - k) / s * sub)), c1 = Math.min(C, Math.ceil((m.u + k) / uw * sub)), r1 = Math.min(R, Math.ceil((m.v + k) / vh * sub));
    for (let r = lo(m.v, vh); r <= r1; r++) for (let c = lo(m.u, uw); c <= c1; c++) { const i = c + r * W, d = star(c / sub * uw - m.u, r / sub * vh - m.v, m.R, m.seed) / 0.12; if (d < f[i]) f[i] = d; }
  }
  const pos = (c, r) => {
    let du = 0, dv = 0; const l = Math.floor((c - 0.5) / sub), e = Math.floor((c + 0.5) / sub), b = Math.floor((r - 0.5) / sub), t = Math.floor((r + 0.5) / sub);
    if (c > 0 && c < C && r > 0 && r < R && solid(l, b) && solid(e, t) && solid(l, t) && solid(e, b)) { du = (h1(c, r, seed + 1) - 0.5) * 0.7; dv = (h1(c, r, seed + 2) - 0.5) * 0.7; }
    return [(c + du) / sub * uw, (r + dv) / sub * vh];
  };
  const cell = (c, r) => solid((c / sub) | 0, (r / sub) | 0);
  return {
    ...contour(C, R, f, cell, pos, eps),
    /** The same outline, moved back unevenly: wallpaper tears further than the plaster under it. */
    behind(k0, k1) { const q = f.map((v, i) => (v < 1 ? v - k0 - k1 * h1(i % W, (i / W) | 0, seed + 8) : v)); return contour(C, R, q, cell, pos, eps); },
    value: (u, v) => f[clamp(Math.round(u / uw * sub), 0, C) + clamp(Math.round(v / vh * sub), 0, R) * W],
    /** Is any corner of this unit without skin? */
    bare(c, r) { for (let q = 0; q <= sub; q++) for (let p = 0; p <= sub; p++) if (f[c * sub + p + (r * sub + q) * W] <= 0) return true; return false; },
  };
}
/** Triangles of a skin in the paint of their height. */
function fillBands(face, tris, paint, d = 0, uv) {
  let rest = tris;
  for (const [to, layer, color] of bandsOf(paint)) { const [below, above] = to >= WALL_H ? [rest, []] : split(rest, to); face.g.paint(color, layer); for (const t of below) face.poly(t, d, false, uv?.(layer)); rest = above; }
}

/**
 * A wounded face has more corners along its edge than the whole one beside it, and light shines through between them as a dotted line. A narrow strip in the
 * same paint, a millimetre and a half behind the surface and reaching under the neighbour, closes it. on(r) = is there skin at the edge in row r.
 */
function seam(face, u, paint, on, uv) {
  for (let r = 0; r < WALL_ROWS;) { if (!on(r)) { r++; continue; } const r0 = r; while (r < WALL_ROWS && on(r)) r++; let v = r0 * V; for (const [to, layer, color] of bandsOf(paint)) { const e = Math.min(to, r * V); if (e <= v + 1e-6) continue; face.g.paint(color, layer); face.rect(u - 0.014, v, u + 0.014, e, 0.0015, false, uv?.(layer)); v = e; } }
}
/** Jagged cracks running outwards from an impact, as thin dark slivers on the skin. */
function cracks(face, field, m, inside, detail) {
  const { g } = face, rays = detail > 1 ? 8 : 5, seed = m.seed;
  g.paint(DARK);
  const line = (a, u, v, len, w, depth) => {
    const steps = detail > 1 ? 4 + (h1(a, seed, 9) > 0.5) : 3;
    for (let k = 0; k < steps; k++) {
      const turn = a + Math.round((h1(k + a, seed, 11) - 0.5) * 13), l = len / steps * (0.6 + 0.8 * h1(k, a, seed + 12)), U1 = u + COS[turn & 63] * l, V1 = v + SIN[turn & 63] * l, w1 = w * (1 - (k + 1) / steps * 0.8), nu = -SIN[turn & 63], nv = COS[turn & 63];
      if (!inside(U1, V1) || !inside((u + U1) / 2, (v + V1) / 2)) return;
      if (field.value(u, v) > 0 && field.value(U1, V1) > 0) face.poly(k === steps - 1 ? [[u - nu * w, v - nv * w], [U1, V1], [u + nu * w, v + nv * w]] : [[u - nu * w, v - nv * w], [U1 - nu * w1, V1 - nv * w1], [U1 + nu * w1, V1 + nv * w1], [u + nu * w, v + nv * w]], -0.002);
      if (!depth && k === 1 && h1(a, seed, 13) > (detail > 1 ? 0.35 : 0.7)) line(turn + (h1(a, seed, 14) > 0.5 ? 9 : -9), U1, V1, len * 0.45, w1 * 0.8, 1);
      u = U1; v = V1; w = w1;
    }
  };
  for (let k = 0; k < rays; k++) { const a = Math.round((k + h1(k, seed, 15) * 0.8) * 64 / rays), s = m.R * 0.62; line(a, m.u + COS[a & 63] * s, m.v + SIN[a & 63] * s, (m.long ?? m.R) * (0.9 + 1.3 * h1(k, seed, 16)), 0.0075, 0); }
}
/** How far the blows at one place have come, 0..1. Every blow must show: a dent and hair cracks, torn paper, bare drywall, a split stud, the way through. */
const shareOf = (m, p) => Math.min(1, m.blows / needOf(p)), grown = (R, k, from = 0) => R * clamp(0.32 + 0.9 * (k - from) / (0.75 - from), 0, 1);
/** Impacts on a wall as the size of the flake that comes off on this side. The far side only starts to crack when the near one is half gone. */
const dents = (list, side, p) => (list ?? []).filter(m => !m.slam).flatMap(m => {
  const k = shareOf(m, p), near = m.side === side, R = near ? 0.16 + 0.14 * k : k < 0.35 ? 0 : 0.12 + 0.12 * k, seed = m.n + side; if (!R) return [];
  return [{ u: m.u / 1000, v: m.v / 1000, k, near, R, long: (near ? 0.2 : 0.1) + 0.55 * k, seed }, ...chips(m, p, near, seed)];
});
/** After the first blow the skin comes off piece by piece where the way is to be, the next piece always beside the last ones: just before the wall opens all of it is bare. */
function chips(m, p, near, seed) {
  const need = needOf(p), W = p.cols * U, mid = clamp(m.u / 1000, Math.min(0.5, W / 2), Math.max(W - 0.5, W / 2)), from = near ? 1 : Math.ceil(need * 0.4), done = clamp((m.blows - from) / (need - 1 - from), 0, 1), v0 = m.v / 1000, list = [];
  if (!done) return list;
  for (let r = 0; r < 6; r++) for (let c = -1; c <= 1; c++) {
    const n = r * 3 + c + 1, u = mid + c * 0.31 + 0.2 * (h1(n, seed, 93) - 0.5), v = 0.2 + r * 0.37 + 0.12 * (h1(n, seed, 94) - 0.5); list.push({ u, v, d: Math.hypot(u - m.u / 1000, v - v0) + 0.12 * h1(n, seed, 95), chip: true, k: 0, near: false, R: 0.19 + 0.08 * h1(n, seed, 96), seed: seed + n * 131 });
  }
  list.sort((a, b) => a.d - b.d); return list.slice(1, 1 + Math.ceil((near ? 17 : 11) * done));
}
/** The wave of a slam leaves flakes and cracks on walls that stay up: at most two on a side, always at the same places, as deep as the wall is weak there. */
function shaken(ruin, p, side) {
  const wave = ruin.marks[p.id]?.find(m => m.slam), out = []; if (!wave) return out;
  const e = ruin.energy[p.id], at = (p.axis === 'x' ? wave.z : wave.x) / 1000 > (p.axis === 'x' ? p.z : p.x) ? 1 : 0, n = p.cols > 9 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const seed = p.id * 8 + side * 2 + i, c = clamp(Math.floor((i + 0.25 + 0.5 * h1(seed, 3, 91)) * p.cols / n), 1, p.cols - 2), near = side === at, energy = Math.max(...[-1, 0, 1].map(d => (p.open[c + d] ? 0 : e[(c + d) * WALL_ROWS + 7])));
    if (energy < WORN || (!near && energy < 2 * WORN)) continue;
    const k = Math.min(0.6, energy / 100), R = grown(near ? 0.36 : 0.26, k); out.push({ u: (c + 0.5) * U, v: 1 + 0.6 * h1(seed, 4, 92), k, near: false, R, long: (near ? 0.35 : 0.2) + 0.7 * k, seed });
  }
  return out;
}
const WORN = 25, flakes = (ruin, side, p) => [...dents(ruin.marks[p.id], side, p), ...shaken(ruin, p, side)];
/** Torn wood, or loose bricks, around the place that is hit again and again: from a third of the way on. */
function chewed(face, m, brick, detail) {
  if (!m.near || m.k < 0.3) return; const { g } = face, n = detail > 1 ? 9 : 5, wide = 0.5 + 1.1 * (m.k - 0.3);
  for (let i = 0; i < n; i++) {
    const a = Math.round((i + h1(i, m.seed, 51)) * 64 / n), c = COS[a & 63], s = SIN[a & 63], l = (0.1 + 0.13 * h1(i, m.seed, 52)) * wide, w = 0.016 + 0.014 * h1(i, m.seed, 53), u = m.u + c * 0.03, v = m.v + s * 0.05;
    if (brick) { g.paint(BRICKS[i & 3]); const x = m.u + c * l * 1.3, y = m.v + s * l * 1.3; face.poly([[x - 0.055, y - 0.025], [x + 0.055, y - 0.03], [x + 0.05, y + 0.03], [x - 0.05, y + 0.025]], SKIN - 0.012); continue; }
    g.paint(i % 3 ? TORN : DARK, i % 3 ? L.GRAIN : undefined); face.poly([[u - s * w, v + c * w], [u + s * w, v - c * w], [u + c * l * 0.7, v + s * l * 1.5]], SKIN - 0.006 - 0.004 * (i % 3));
  }
}

// ---- walls ----------------------------------------------------------------------------------------------------------
/** Has the post at the lower and at the higher end of a wall fallen? There it has been torn off, otherwise two clean edges would frame a slit. */
export const tornEnds = (p, ruin) => [-1, 1].map(e => { const q = ruin.frame.postAt[(e < 0 ? p.cells[0] : p.cells.at(-1)) + e * (p.axis === 'x' ? 1 : N)] ?? -1; return q >= 0 && !!ruin.postGone[q]; });
function buildWall(p, ruin, geo, look, detail) {
  const len = p.cols * U, dead = ruin.dead[p.id], T = p.t, seed = p.id * 31 + 7, core = geo[2];
  const inside = (c, r) => c >= 0 && r >= 0 && c < p.cols && r < WALL_ROWS, torn = tornEnds(p, ruin), gap = torn[0] || torn[1];
  const is = (c, r) => inside(c, r) && !(dead[c] >> r & 1), wall = (c, r) => inside(c, r) && !(p.open[c] >> r & 1), beyond = (c, r) => wall(c, r) || (r >= 0 && r < WALL_ROWS && ((c === -1 && torn[0]) || (c === p.cols && torn[1]))), lost = (c, r) => wall(c, r) && !is(c, r);
  const holed = gap || dead.some((d, c) => d !== p.open[c]), damaged = !!ruin.marks[p.id] || holed, fr = frameOf(p, geo[0], geo[1]), fields = [];
  for (const side of [0, 1]) {
    const face = fr.faces[side], { g } = face, paint = look.sides[side], marks = flakes(ruin, side, p), out = p.sides[side] < 0;
    if (out && detail && damaged) { const f = fields[side] = siding(face, p, { wall: beyond, is, lost, marks, paint, seed: seed + side, detail }); for (const c of [0, p.cols - 1]) if (!torn[c ? 1 : 0]) seam(face, c ? len : 0, paint, r => f.on(c, r), sidingUV(fr, side)); continue; }
    const field = fields[side] = skinField({ cols: p.cols, rows: WALL_ROWS, uw: U, vh: V, sub: detail > 1 ? 2 : 1, solid: wall, dead: lost, marks, seed: seed + side, reach: 0.16, eps: [0.1, 0.018, 0.006][detail] * (1 + coarse * 0.7), ends: torn });
    const paper = detail > 1 && damaged && !out ? field.behind(0.12, 0.5) : null;
    fillBands(face, (paper ?? field).tris, paint, 0, out ? sidingUV(fr, side) : undefined);
    if (paper) { g.paint(PLASTER, L.PLASTER); for (const t of field.tris) face.poly(t, 0.004); }
    if (out) band(face, p, paint, (c, r) => wall(c, r) && field.value((c + 0.5) * U, (r + 0.5) * V) > 0 && field.value((c + 0.5) * U, r * V) > 0); else if (detail || coarse < 4) mouldings(face, p.cols, field, paint, beyond, coarse < 3 ? detail : 0);
    if (!damaged) continue;
    if (detail || !coarse) for (const c of [0, p.cols]) seam(face, c * U, paint, r => wall(c ? c - 1 : 0, r) && field.value(c * U, r * V) > 0 && field.value(c * U, (r + 1) * V) > 0, out ? sidingUV(fr, side) : undefined);
    if (!detail) continue;
    g.paint(PLASTER, L.PLASTER);
    if (paper || out) for (const s of field.rim) face.rim(...s, 0, SKIN);
    if (!paper && coarse < 5) for (const [u0, v0, u1, v1] of field.rim) { const l = Math.hypot(u1 - u0, v1 - v0) || 1, k = 0.02 + 0.03 * h1(u0 * 90 | 0, v0 * 90 | 0, seed), nu = (v1 - v0) / l * k, nv = -(u1 - u0) / l * k; if (l > 0.03) face.poly([[u0, v0], [u0 + nu, v0 + nv], [u1 + nu, v1 + nv], [u1, v1]], 0.004); }
    if (paper) tongues(face, paper.rim, bandsOf(paint), seed);
    if (!holed || detail > 1) for (const m of marks) if (!m.chip) cracks(face, field, m, (u, v) => u > 0 && u < len && v > 0 && v < WALL_H && wall(Math.floor(u / U), Math.floor(v / V)), detail);
  }
  // reveals of openings, painted like the frame, as long as the wall is there; a little wider than the wall, so that no light shines between them and the frame
  const LAP = 0.012, f0 = plane(core, fr.at, fr.a ? [0, 0, -1] : [-1, 0, 0]);
  core.paint(look.sides.find((_, s) => p.sides[s] >= 0)?.trim ?? TRIM);
  for (const id of p.holes) {
    const q = ruin.pieces[id], jamb = (c, u, dir) => { for (let r = q.r0; r < q.r1;) { if (!is(c, r)) { r++; continue; } const r0 = r; while (r < q.r1 && is(c, r)) r++; dir > 0 ? f0.rim(u, r0 * V, u, r * V, -LAP, T + LAP) : f0.rim(u, r * V, u, r0 * V, -LAP, T + LAP); } };
    const flat = (r, v, dir) => { for (let c = q.c0; c < q.c1;) { if (!is(c, r)) { c++; continue; } const c0 = c; while (c < q.c1 && is(c, r)) c++; dir > 0 ? f0.rim(c * U, v, c0 * U, v, -LAP, T + LAP) : f0.rim(c0 * U, v, c * U, v, -LAP, T + LAP); } };
    jamb(q.c0 - 1, q.c0 * U, 1); jamb(q.c1, q.c1 * U, -1); flat(q.r1, q.r1 * V, -1); if (q.r0) flat(q.r0 - 1, q.r0 * V, 1);
  }
  if (p.storey) carried(core, p, ruin, fr, is, T, detail);
  if (!holed) { if (damaged) { underSkin(core, p, fr, { is, bare: (s, c, r) => fields[s].bare(c, r) }, detail); if (detail) for (const s of [0, 1]) for (const m of flakes(ruin, s, p)) chewed(fr.face(core, s), m, p.core === 'brick' && p.sides[s] < 0, detail); } return; }
  const bare = (s, c, r) => inside(c, r) && fields[s].bare(c, r), below = c => holdsBeam(ruin, p, c, 0), above = c => holdsBeam(ruin, p, c, 1), ctx = { fr, is, lost, wall, torn, below, above, bare, detail, seed, T, big: dead.reduce((n, d, c) => { for (let m = d & ~p.open[c]; m; m &= m - 1) n++; return n; }, 0) > 110 };
  frame(core, p, ctx);
  ends(core, p, ctx);
  if (detail && coarse < 4) hanging(core, p, ctx);
}
/** What fills the wall right behind its skin: sheathing under the siding, boards in a shed, insulation everywhere else. */
const plateOf = (p, side) => (p.core === 'plank' ? [SHEATHING, L.PLANKS] : p.core === 'brick' && p.sides[side] < 0 ? [SHEATHING, L.GRAIN] : [BATT, L.BATT]);
const STUD_W = 0.09;
/** The core behind flaked drywall of a wall that is still closed. */
function underSkin(g, p, fr, { is, bare }, detail) {
  for (const s of [0, 1]) {
    const f = fr.face(g, s), plate = plateOf(p, s), on = (c, r) => is(c, r) && bare(s, c, r); g.paint(...plate); boxesOf(p.cols, WALL_ROWS, on).forEach(([c0, r0, c1, r1]) => f.rect(c0 * U, r0 * V, c1 * U, r1 * V, SKIN));
    if (plate[0] !== BATT || !detail) continue; g.paint(STUD, L.GRAIN);
    for (let c = 1; c < p.cols; c += 3) for (let r = 0; r < WALL_ROWS;) { if (!on(c, r)) { r++; continue; } const r0 = r; while (r < WALL_ROWS && on(c, r)) r++; const u = (c + 0.5) * U; f.rect(u - STUD_W / 2, r0 * V, u + STUD_W / 2, r * V, SKIN - 0.004); }
  }
}
/** Greedy rectangles over a set of units: [c0, r0, c1, r1]. */
function boxesOf(C, R, on) {
  const left = new Uint8Array(C * R), out = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) left[c + r * C] = on(c, r) ? 1 : 0;
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (!left[c + r * C]) continue;
    let c1 = c, r1 = r + 1; while (c1 < C && left[c1 + r * C]) c1++;
    grow: for (; r1 < R; r1++) for (let x = c; x < c1; x++) if (!left[x + r1 * C]) break grow;
    for (let y = r; y < r1; y++) left.fill(0, c + y * C, c1 + y * C);
    out.push([c, r, c1, r1]);
  }
  return out;
}
/** Outline of one layer of the core around a hole: it follows the units, but tears where it likes. wild = how much of a unit it may be off. */
function layerOf(p, { is, wall, torn, detail }, seed, wild) {
  const C = p.cols, W = C + 1, f = new Float32Array(W * (WALL_ROWS + 1));
  for (let r = 0; r <= WALL_ROWS; r++) for (let c = 0; c < W; c++) { let all = 0, left = 0; for (const [x, y] of [[c, r], [c - 1, r], [c, r - 1], [c - 1, r - 1]]) if (wall(x, y)) { all++; if (is(x, y)) left++; } f[c + r * W] = all ? left / all - 0.5 + (left === all || !left ? 0 : (h1(c, r, seed + 40) - 0.5) * wild) : 1; }
  for (let r = 0; r <= WALL_ROWS; r++) for (const e of [0, 1]) if (torn[e]) f[e * C + r * W] = Math.min(f[e * C + r * W], -0.15 - 0.3 * h1(r, e, seed + 43));
  const pos = (c, r) => { const k = c > 0 && c < C && r > 0 && r < WALL_ROWS && wall(c, r) && wall(c - 1, r) && wall(c, r - 1) && wall(c - 1, r - 1) ? 0.6 : 0; return [(c + (h1(c, r, seed + 41) - 0.5) * k) * U, (r + (h1(c, r, seed + 42) - 0.5) * k) * V]; };
  return contour(C, WALL_ROWS, f, wall, pos, [0.1, 0.05, 0.02][detail] + 0.09 * coarse);
}
/**
 * The core of a frame wall round a hole: a body of insulation (boards in a shed), torn unevenly, a pair of studs every half metre that have snapped
 * where they were hit, and on the outside a sheet of sheathing. The body is closed, so no light falls through a wall that still stands.
 */
function frame(g, p, ctx) {
  const { fr, is, lost, bare, detail, seed, T } = ctx, high = detail > 1, C = p.cols, B = p.box, f0 = fr.face(g, 0), sheet = [0, 1].map(s => p.core === 'brick' && p.sides[s] < 0), body = p.core === 'plank' ? [SHEATHING, L.PLANKS] : [BATT, L.BATT];
  const deep = s => SKIN + (sheet[s] ? 0.016 : detail ? 0.02 : 0), { tris, rim } = layerOf(p, ctx, seed, 0.45);
  g.paint(...body); for (const s of [0, 1]) { const face = fr.face(g, s); if (sheet[s] && !detail) g.paint(SHEATHING, L.GRAIN); else g.paint(...body); for (const t of tris) face.poly(t, deep(s)); }
  const gone = s => s[1] > WALL_H - 0.001 && s[3] > WALL_H - 0.001 && lost(Math.floor((s[0] + s[2]) / 2 / U), WALL_ROWS - 1);         // right under the beam, or in the air where it has fallen
  g.paint(...body); for (const s of rim) if (coarse < 3 || Math.hypot(s[2] - s[0], s[3] - s[1]) > 0.24) {
    if (gone(s)) continue;
    const [a, b, c, d] = s, l = Math.hypot(c - a, d - b) || 1, i = Math.round(a * 60 + b * 90);
    if (!high || l < 0.05 || body[0] !== BATT) { f0.rim(a, b, c, d, deep(0), T - deep(1)); continue; }
    const k = (0.01 + 0.055 * h1(i, 1, seed)) / l, m = [(a + c) / 2 + (d - b) * k, (b + d) / 2 - (c - a) * k], half = lerp(0.3, 0.7, h1(i, 2, seed)) * T;                  // wool bulges out of the break
    const P = [[a, b, deep(0)], [c, d, deep(0)], [c, d, T - deep(1)], [a, b, T - deep(1)]].map(q => fr.at(...q)), M = fr.at(m[0], Math.max(0.01, m[1]), half), N0 = fr.at(d - b, a - c, 0), O = fr.at(0, 0, 0), n = [0, 1, 2].map(j => N0[j] - O[j]);
    for (let e = 0; e < 4; e++) { const A = P[e], E = P[(e + 1) % 4], x = [0, 1, 2].map(j => A[j] - M[j]), y = [0, 1, 2].map(j => E[j] - M[j]), w = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], out = w[0] * n[0] + w[1] * n[1] + w[2] * n[2] > 0, L = Math.hypot(...w) || 1, soft = w.map((z, j) => (out ? z : -z) / L * 0.35 + n[j]), v = [M, A, E].map((q, j) => g.vert(...q, ...(j ? soft.map((z, i) => z + (q[i] - M[i]) * 2.4) : soft), (q[0] + q[2]) + j * 0.01, q[1])); out ? g.tri(...v) : g.tri(v[0], v[2], v[1]); }
  }
  if (detail) for (const s of [0, 1]) if (sheet[s]) {
    const { tris, rim } = layerOf(p, ctx, seed + 300, 0.85), face = fr.face(g, s); g.paint(SHEATHING, L.GRAIN); for (const t of tris) { face.poly(t, SKIN); if (high) face.poly(t, SKIN + 0.014, true); } g.paint(TORN, L.GRAIN); if (coarse < 3) for (const e of rim) if (!gone(e)) face.rim(...e, SKIN, SKIN + 0.014);
  }
  if (coarse > 4) return;
  const NEAR = high ? 2 : 1, near = (c, r) => { for (let q = r - NEAR; q <= r + NEAR; q++) for (let x = c - NEAR; x <= c + NEAR; x++) if (bare(0, x, q) || bare(1, x, q)) return true; return false; };
  const { a } = fr, D = detail ? 0.14 : T - 2 * SKIN - 0.004, w = STUD_W, middle = a ? p.z : p.x, one = !detail || coarse > 2;
  for (let c = 1; c < C; c += 3) for (let r = 0; r < WALL_ROWS;) {
    if (!is(c, r)) { r++; continue; }
    const r0 = r; let seen = false; while (r < WALL_ROWS && is(c, r)) { seen ||= near(c, r); r++; }
    if (!seen) continue;
    const top = lost(c, r), bot = lost(c, r0 - 1), u = (c + 0.5) * U;
    for (const s of one ? [0] : [0, 1]) {
      const y0 = r0 * V - (bot ? 0.16 * h1(c, r0, seed + s) : 0), y1 = r * V + (top ? 0.2 * h1(c, r, seed + s) : 0), d = one ? T - 2 * SKIN - 0.004 : D, off = one ? 0 : (s ? 1 : -1) * (T / 2 - deep(s) - D / 2 + 0.012), X = a ? B.x0 + u : middle + off, Z = a ? middle + off : B.z0 + u, W = a ? w : d, Q = a ? d : w;
      g.paint(STUD, L.GRAIN); g.box(X, B.y0 + y0, Z, W, y1 - y0, Q, 0, `${bot ? '' : 'b'}${top ? '' : 't'}`);
      if (detail && coarse < 4) for (const [on, y, dir] of [[top, y1, 1], [bot, y0, -1]]) if (on) splinters(g, X, B.y0 + y, Z, W, Q, dir, seed + c + r0 + s * 7, high ? 5 : coarse > 1 ? 1 : 2);
    }
  }
}
/** Is the beam over (up = 1) or under (0) column c of a wall still there? Where there never was one, nothing can have fallen. */
export const holdsBeam = (ruin, p, c, up) => { const i = p.cells[Math.floor(c / 3)] + up * N * N; return i < N * N || !ruin.frame.base[i] || ruin.floorCell(i) > 0; };
/**
 * A wall or a door that has stayed where the floor beam under it is counted as fallen: the studs hang from the beam above, but nobody sees that. So the timber
 * it stands on is still drawn under it, broken off where the wall ends.
 */
function carried(g, p, ruin, fr, is, T, detail) {
  const C = p.cols, on = Array.from({ length: C }, (_, c) => is(c, 0)), bare = c => !holdsBeam(ruin, p, c, 0);
  for (const id of p.holes) { const q = ruin.pieces[id]; if (q.r0 === 0 && (!ruin.isGone(id) || (on[q.c0 - 1] ?? true) && (on[q.c1] ?? true))) on.fill(true, q.c0, q.c1); }
  for (let c = 0; c < C;) {
    if (!on[c] || !bare(c)) { c++; continue; } const c0 = c; while (c < C && on[c] && bare(c)) c++;
    g.paint(JOIST, L.PLANKS); block(g, fr.at, fr.sign, corners(c0 * U, 0.012 - SLAB_H, 0, c * U, -0.002, T), 'lrdfbu', () => false);
    if (detail) for (const [e, dir] of [[c0, -1], [c, 1]]) if (e > 0 && e < C && !on[dir > 0 ? e : e - 1]) { const [x, y, z] = fr.at(e * U, -SLAB_H / 2, T / 2); g.at(x, y, z, fr.a ? { rz: -dir * Math.PI / 2 } : { rx: dir * Math.PI / 2 }, () => splinters(g, 0, 0, 0, fr.a ? SLAB_H - 0.04 : T, fr.a ? T : SLAB_H - 0.04, 1, p.id + e, detail > 1 ? 7 : 3)); }
  }
}
/** Under the beam and on the floor, where the wall used to stand: nobody has painted that. Where the beam itself has fallen there is nothing left to see. */
function ends(g, p, { fr, lost, below, above, detail, seed, T }) {
  const run = (r, fn) => { const on = r ? above : below, bare = c => lost(c, r) && on(c); for (let c = 0; c < p.cols;) { if (!bare(c)) { c++; continue; } const c0 = c; while (c < p.cols && bare(c)) c++; fn(c0 * U, c * U, c0); } }, { at, sign } = fr;
  const flat = (u0, u1, v, up) => block(g, at, sign, corners(u0, v, 0, u1, v, T), up ? 'u' : 'd', () => false);
  run(WALL_ROWS - 1, (u0, u1, c) => {
    g.paint(STUD, L.GRAIN); flat(u0, u1, WALL_H - 0.004, false);
    if (detail) for (let k = 0; k < (u1 - u0) / 0.45; k++) {                      // crumbs of drywall and stumps of studs that stay up there
      const u = u0 + (k + h1(k, c, seed + 50)) * 0.45, w = 0.05 + 0.13 * h1(k, c, seed + 51), h = 0.02 + 0.06 * h1(k, c, seed + 52), d = 0.06 + 0.3 * h1(k, c, seed + 53), l = 0.06 + 0.12 * h1(k, c, seed + 54); if (u + w > u1) break;
      const q = corners(u, WALL_H - h, d, u + w, WALL_H, d + l); q[0][0] += 0.03; q[5][0] -= 0.04; q[1][2] += 0.03;
      if (h1(k, c, 55) > 0.6) g.paint(STUD, L.GRAIN); else g.paint(PLASTER, L.PLASTER); block(g, at, sign, q, 'lrdfb', () => false);
    }
  });
  run(0, (u0, u1, c) => {                                                        // the sole plate stays nailed to the floor between two dusty strips
    g.paint('#b8ab98', L.CONCRETE); flat(u0, u1, 0.006, true); if (!detail || coarse > 2) return;
    for (const [d, k] of [[0.1, 1], [T - 0.1, 2]]) { const a = u0 + 0.12 * h1(c, k, seed + 56), b = u1 - 0.12 * h1(c, k, seed + 57); if (b - a < 0.1) continue; g.paint(STUD, L.GRAIN); block(g, at, sign, corners(a, 0, d - 0.045, b, 0.035, d + 0.045), 'lrufb', () => false); }
  });
}

/** Torn wood fibres standing up (dir 1) or hanging down (-1) from the broken end of a beam of w x d. */
export function splinters(g, x, y, z, w, d, dir, seed, n) {
  g.paint(TORN, L.GRAIN);
  for (let i = 0; i < n; i++) {
    const l = (0.05 + 0.17 * h1(i, seed, 31)) * dir, u = (i + 0.5) / n - 0.5, big = w > d, cx = x + (big ? u * w : (h1(i, seed, 32) - 0.5) * w * 0.3), cz = z + (big ? (h1(i, seed, 32) - 0.5) * d * 0.3 : u * d), r = Math.max(w, d) / n * 0.62, r2 = Math.min(w, d) * 0.45;
    const P = big ? [[cx - r, cz - r2], [cx + r, cz - r2], [cx, cz + r2]] : [[cx - r2, cz - r], [cx + r2, cz], [cx - r2, cz + r]], tip = [cx + (h1(i, seed, 33) - 0.5) * 0.05, y + l, cz + (h1(i, seed, 34) - 0.5) * 0.05];
    for (let k = 0; k < 3; k++) {
      const A = P[k], C = P[(k + 1) % 3], nx = (A[0] + C[0]) / 2 - cx, nz = (A[1] + C[1]) / 2 - cz, q = [g.vert(A[0], y, A[1], nx, 0.1 * dir, nz, 0, 0), g.vert(C[0], y, C[1], nx, 0.1 * dir, nz, 0.05, 0), g.vert(...tip, nx, 0.1 * dir, nz, 0.02, 0.2)];
      const ux = C[0] - A[0], uz = C[1] - A[1], vy = tip[1] - y;
      -uz * vy * nx + ux * vy * nz > 0 ? g.tri(q[0], q[1], q[2]) : g.tri(q[0], q[2], q[1]);
    }
  }
}
/** A board that still hangs from its last nail at (u, v); dir = the way it used to run. */
function dangling(face, u, v, dir, len, w, d, seed) {
  const k = 38 + Math.floor(20 * h1(seed, 1, 41)), a = [Math.abs(COS[k & 63]) * dir * len, -Math.abs(SIN[k & 63]) * len], n = [-a[1] / len * w / 2, a[0] / len * w / 2], tip = 0.05 + 0.08 * h1(seed, 2, 42);
  const pts = [[u - n[0], v - n[1]], [u + a[0] - n[0], v + a[1] - n[1]], [u + a[0] * (1 + tip), v + a[1] * (1 + tip)], [u + a[0] + n[0], v + a[1] + n[1]], [u + n[0], v + n[1]]]; if (dir < 0) pts.reverse();
  if (pts.some(p => p[1] < 0.03)) return;
  face.poly(pts, d - 0.012); face.poly(pts, d, true); for (let i = 0; i < pts.length; i++) face.rim(...pts[i], ...pts[(i + 1) % pts.length], d - 0.012, d);
}
const WIRE = ['#ece7da', '#dcb23e', '#ece7da', '#a9a49a'];                      // house cable: white, yellow, now and then grey; a black one looks like a crack in the air
/** Wires that come out of the ceiling, and a pipe that ends in the air. They hang at the edges of a hole, never in the middle of the way. */
function hanging(g, p, { fr, is, lost, below, above, detail, seed, T }) {
  const at = (u, v, d) => fr.at(u, v, d); let wires = detail > 1 ? 3 : 1, pipes = p.cols > 5 ? 1 : 0;
  for (let c = 0; c < p.cols && wires + pipes; c++) {
    const side = lost(c + 1, 14) && !lost(c - 1, 14) ? 1 : lost(c - 1, 14) && !lost(c + 1, 14) ? -1 : 0;
    if (!lost(c, 14) || !lost(c, 15) || !above(c) || (!side && h1(c, 5, seed) > 0.12)) continue;
    if (pipes && side && below(c) && lost(c, 9) && lost(c, 5) && h1(c, 6, seed) < 0.55 && lost(c, 2)) {
      pipes = 0; const u = (c + 0.5) * U, d = T * 0.5, bend = 0.05 + 0.06 * h1(c, 7, seed), low = 0.45 + 0.6 * h1(c, 8, seed), seg = detail > 1 ? 6 : 4; g.paint('#b9784f');
      g.tube([at(u, 0, d), at(u, low, d), at(u - side * bend, low + 0.14, d + 0.05)], 0.024, seg); g.paint('#8f98a0'); g.tube([at(u, low - 0.05, d), at(u, low + 0.01, d)], 0.034, seg); g.paint('#b9784f'); g.tube([at(u, WALL_H, d), at(u, WALL_H - 0.2 - 0.3 * h1(c, 9, seed), d)], 0.024, seg);
    } else if (wires && h1(c, 11, seed) < 0.75) {
      wires--; const n = detail > 1 ? 5 : 3, len = 0.45 + 0.75 * h1(c, 12, seed), bow = (h1(c, 13, seed) - 0.5) * 0.35, pts = []; g.paint(WIRE[hash(c, 14, seed) & 3]);
      for (let i = 0; i <= n; i++) { const t = i / n; pts.push(at((c + 0.5) * U + bow * t * t + 0.03 * Math.sin(t * 9 + c), WALL_H - len * t, T * (0.3 + 0.4 * h1(c, 15, seed)) + 0.09 * Math.sin(t * 5 + c))); }
      g.tube(pts, 0.009, 3);
    }
  }
}

const sidingUV = (fr, side) => layer => (layer === L.SIDING || layer === L.PLANKS ? (u, v) => [(fr.base + u) * (side ? 1 : -1) * (fr.a ? 1 : -1), v / V / 5] : undefined);
/** Outer skin of nailed-on boards, one per row of units: they snap one by one, some jut out over the hole. */
function siding(face, p, { wall, is, lost, marks, paint, seed, detail }) {
  const { g } = face, C = p.cols, high = detail > 1, bands = bandsOf(paint), torn = (c, r) => marks.some(m => star((c + 0.5) * U - m.u, (r + 0.5) * V - m.v, m.R * 1.1, m.seed) < 0), has = new Uint8Array(C * WALL_ROWS);
  for (let r = 0; r < WALL_ROWS; r++) for (let c = 0; c < C; c++) has[c + r * C] = is(c, r) && !torn(c, r) ? 1 : 0;
  for (let r = 0; r < WALL_ROWS; r++) for (let c = 0; c < C;) {        // the core ends here; the board may have gone further back
    if (!has[c + r * C]) { c++; continue; }
    const c0 = c; while (c < C && has[c + r * C]) c++;
    const back = (from, dir, k) => { const n = Math.floor(3.4 * h1(r, k, seed) ** 2.2); for (let i = 0; i < n && i < c - c0; i++) has[from + dir * i + r * C] = 0; };
    if (wall(c0 - 1, r)) back(c0, 1, c0); if (wall(c, r)) back(c - 1, -1, c + 50);
  }
  const on = (c, r) => c >= 0 && r >= 0 && c < C && r < WALL_ROWS && has[c + r * C] === 1, broken = (c, r) => wall(c, r) && !on(c, r), some = (c0, c1, r) => { for (let c = c0; c < c1; c++) if (broken(c, r)) return true; return false; }, all = (c0, c1, r) => { for (let c = c0; c < c1; c++) if (!on(c, r)) return false; return true; };
  const band = r => bands.findIndex(b => (r + 0.5) * V <= b[0]), done = new Uint8Array(C * WALL_ROWS), base = p.axis === 'x' ? p.box.x0 : p.box.z0, dir = face.normal[0] + face.normal[2] > 0 ? 1 : -1, us = dir * (p.axis === 'x' ? 1 : -1);
  for (let r = 0; r < WALL_ROWS; r++) for (let c = 0; c < C;) {
    if (!on(c, r) || done[c + r * C]) { c++; continue; }
    const c0 = c, b = band(r), [, layer, color] = bands[b]; while (c < C && on(c, r) && !done[c + r * C]) c++;
    const e0 = broken(c0 - 1, r), e1 = broken(c, r); let r1 = r + 1;
    if (!e0 && !e1) while (r1 < WALL_ROWS && band(r1) === b && !on(c0 - 1, r1) && !on(c, r1) && !broken(c0 - 1, r1) && !broken(c, r1) && all(c0, c, r1)) r1++;
    for (let q = r; q < r1; q++) done.fill(1, c0 + q * C, c + q * C);
    const j = k => 0.22 * h1(r, k, seed + 3) - 0.07, u0 = c0 * U - (e0 ? j(c0) : 0), u1 = c * U + (e1 ? j(c) : 0), v0 = r * V, v1 = r1 * V, pts = [[u0, v0], [u1, v0]];          // boards stay level: a leaning one would open a slit the whole length of the wall
    if (e1) pts.push([u1 + 0.02 + 0.1 * h1(r, c, seed + 4), v0 + V * (0.15 + 0.7 * h1(r, c, seed + 5))]); pts.push([u1, v1], [u0, v1]); if (e0) pts.push([u0 - 0.02 - 0.1 * h1(r, c0, seed + 6), v0 + V * (0.15 + 0.7 * h1(r, c0, seed + 7))]);
    const lift = layer === L.SIDING && (e0 || e1) ? 0.006 : 0; g.paint(color, layer); face.poly(pts, -lift, false, layer === L.SIDING || layer === L.PLANKS ? (u, v) => [(base + u) * us, v / V / 5] : undefined);
    if (e0 || e1 || some(c0, c, r1) || some(c0, c, r - 1)) {
      const up = some(c0, c, r1), low = some(c0, c, r - 1); g.paint(TORN, L.GRAIN);
      for (let i = 0; i < pts.length; i++) { const A = pts[i], E = pts[(i + 1) % pts.length], right = Math.min(A[0], E[0]) >= u1 - 1e-6, left = Math.max(A[0], E[0]) <= u0 + 1e-6; if (right ? !e1 : left ? !e0 : i === 0 ? !low : !up) continue; if (coarse && (right || left)) continue; face.rim(...A, ...E, -lift, SKIN); }
      if ((e0 || e1) && high) face.poly(pts, SKIN, true);
    }
    if (r > 4 && e1 && coarse < 2 && h1(r, c, seed + 64) < 0.075 * detail) { g.paint(color, layer); dangling(face, u1 - 0.05, v0 + V / 2, 1, 0.35 + 0.4 * h1(r, c, 65), V * 0.94, -0.012, r * 7 + c); }
    if (r > 4 && e0 && coarse < 2 && h1(r, c0, seed + 66) < 0.075 * detail) { g.paint(color, layer); dangling(face, u0 + 0.05, v0 + V / 2, -1, 0.35 + 0.4 * h1(r, c0, 67), V * 0.94, -0.012, r * 7 + c0); }
  }
  bandRail(face, p.cols, paint, on);
  return { on, bare: (c, r) => { for (let q = -1; q <= 1; q++) for (let x = -1; x <= 1; x++) if (broken(c + x, r + q)) return true; return false; } };
}
const band = (face, p, paint, wall) => bandRail(face, p.cols, paint, wall);
/** Strip over the plinth outside. */
function bandRail(face, C, paint, on) {
  const y = railOf(paint); if (!y || coarse > 3) return; const { g } = face, r = Math.floor(y / V + 1e-6); g.paint(paint.trim ?? TRIM);
  for (let c = 0; c < C;) { if (!on(c, r)) { c++; continue; } const c0 = c; while (c < C && on(c, r)) c++; face.rect(c0 * U, y, c * U, y + 0.06, -0.035); face.rim(c * U, y + 0.06, c0 * U, y + 0.06, -0.035, 0); if (c0) face.rim(c0 * U, y + 0.06, c0 * U, y, -0.035, 0); if (c < C) face.rim(c * U, y, c * U, y + 0.06, -0.035, 0); }
}
/** Skirting, chair rail and cornice, wherever the skin behind them is whole; their ends are torn, not sawn. */
function mouldings(face, C, field, paint, wall, detail) {
  const { g } = face, strip = (y, h, t) => {
    const r = Math.min(WALL_ROWS - 1, Math.floor((y + h / 2) / V)), ok = c => c >= 0 && c < C && wall(c, r) && field.value((c + 0.5) * U, y + h / 2) > 0 && field.value((c + 0.5) * U, y) > 0 && (y < 0.05 || y > 2 || [-0.12, h + 0.12].some(e => field.value((c + 0.5) * U, y + e) > 0));
    for (let c = 0; c < C;) {
      if (!ok(c)) { c++; continue; }
      const c0 = c; while (ok(c)) c++;
      const rip = (c, dir) => (wall(dir > 0 ? c : c - 1, r) ? dir * (h1(c, r, 71) * 0.14 - 0.04) : 0), u0 = c0 * U + rip(c0, -1), u1 = c * U + rip(c, 1), k0 = rip(c0, -1) ? 0.04 : 0, k1 = rip(c, 1) ? 0.04 : 0;
      face.poly([[u0, y], [u1 + k1, y], [u1, y + h], [u0 - k0, y + h]], -t);
      if (!detail) continue;
      face.rim(u1, y + h, u0 - k0, y + h, -t, 0); if (y > 0.05) face.rim(u0, y, u1 + k1, y, -t, 0);
      { if (c0 > 0 || k0) face.rim(u0 - k0, y + h, u0, y, -t, 0); if (c < C || k1) face.rim(u1 + k1, y, u1, y + h, -t, 0); }
    }
  };
  g.paint(paint.trim ?? TRIM); strip(0, 0.13, 0.022); if (railOf(paint)) strip(railOf(paint), 0.05, 0.03); strip(WALL_H - 0.09, 0.09, 0.05);
}
/** Torn wallpaper: tongues that hang from the edge and curl outwards. */
function tongues(face, rim, bands, seed) {
  const { g, normal: n } = face;
  g.thin(() => rim.forEach(([u0, v0, u1, v1], i) => {
    if (h1(i, seed, 21) > 0.2) return;
    const l = 0.07 + 0.14 * h1(i, seed, 22), mu = (u0 + u1) / 2 + (h1(i, seed, 23) - 0.5) * 0.1, mv = Math.max(0.02, (v0 + v1) / 2 - l), out = 0.03 + 0.05 * h1(i, seed, 24), A = face.at(u0, v0, -0.002), C = face.at(u1, v1, -0.002), D = face.at(mu, mv, -out);
    g.paint(i & 1 ? PLASTER : (bands.find(b => v0 < b[0]) ?? bands.at(-1))[2]); g.tri(g.vert(...A, ...n, 0, 0), g.vert(...C, ...n, 0.1, 0), g.vert(...D, ...n, 0.05, 0.1));
  }));
}

// ---- posts ----------------------------------------------------------------------------------------------------------
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
/** The wall unit column of a neighbouring wall that touches this post, as a mask of missing rows; 0 if there is no breakable wall. */
function neighbour(ruin, o, dx, dz) {
  const { pieces } = ruin, id = pieces.at[o.cx + dx + (o.cz + dz) * N + o.storey * N * N] ?? -1; if (id < 0) return null;
  const p = pieces[id], c = dx + dz > 0 ? 0 : p.cols - 1; return { p, lost: ruin.dead[id][c] & ~p.open[c], open: p.open[c], wave: ruin.marks[id]?.find(m => m.slam) };
}
/** Is anything to be seen on this post? */
export const postHurt = (ruin, o) => DIR.some(([dx, dz]) => { const n = neighbour(ruin, o, dx, dz); return n && (n.lost || n.wave); });
/**
 * A post never breaks, but it loses its plaster next to a broken wall and on the side from which the wave came. paintAt(space, storey) -> Paint.
 * All of it goes into one Geo.
 */
export function buildPost(o, ruin, g, paintAt, detail) {
  const { struct, roomId } = ruin.level, X = o.cx * CELL, Z = o.cz * CELL, Y = o.storey * STOREY_H, cell = (dx, dz) => o.cx + dx + (o.cz + dz) * N + o.storey * N * N, seed = o.cx * 131 + o.cz * 17 + o.storey, T = CELL;
  const side = DIR.map(([dx, dz]) => neighbour(ruin, o, dx, dz)), wallish = ([dx, dz]) => { const s = struct[cell(dx, dz)]; return s >= 1 && s <= 3; }, wave = side.find(n => n?.wave)?.wave;
  DIR.forEach(([dx, dz], i) => {
    const along = dx ? Z : X, nrm = [dx, 0, dz], face = plane(g, dx ? (u, v, d) => [dx > 0 ? X + T - d : X + d, Y + v, Z - U + u] : (u, v, d) => [X - U + u, Y + v, dz > 0 ? Z + T - d : Z + d], nrm, dx ? -dx : dz, (u, v) => [(along - U + u) * (dx ? -dx : dz), v]);
    const n = side[i];
    if (n || wallish([dx, dz])) {                                                    // a wall was keyed in here
      if (!n?.lost) return;
      { const r0 = Math.max(0, Math.log2(n.lost & -n.lost) - 1), r = Math.min(WALL_ROWS, 33 - Math.clz32(n.lost)); g.paint(STUD, L.GRAIN); for (const [a, b, d] of detail ? [[0, 0.24, 0.004], [0.26, 0.5, 0.004], [0.24, 0.26, 0.012]] : [[0, 0.5, 0.004]]) { if (d > 0.01) g.paint(DARK); face.rect(U + a, r0 * V, U + b, r * V, d); } }          // a pair of timbers, in one go: where a scrap of the wall is left between two holes its torn skin does not cover them
      return;
    }
    const space = roomId[cell(dx, dz)], paint = paintAt(space, o.storey, o), near = [DIR.findIndex(d => (dx ? d[1] : d[0]) === -1), DIR.findIndex(d => (dx ? d[1] : d[0]) === 1)].map(q => side[q]?.lost ?? 0), marks = [];
    if (wave) {
      const vx = wave.x / 1000 - X - T / 2, vz = wave.z / 1000 - Z - T / 2, l = Math.hypot(vx, vz) || 1, hit = (vx * dx + vz * dz) / l;          // 1: looks at him, -1: turned away
      for (let k = 0; k < 4; k++) if (h1(k, i, seed + 5) < 0.55 + 0.45 * hit) marks.push({ u: U + T * h1(k, i, seed + 6), v: 0.15 + 0.66 * k + 0.5 * h1(k, i, seed + 7), R: (0.16 + 0.3 * h1(k, i, seed + 8)) * (1 + 0.4 * hit), seed: seed + k * 7 + i });
    }
    const field = skinField({ cols: 5, rows: WALL_ROWS, uw: U, vh: V, sub: detail > 1 ? 2 : 1, solid: (c, r) => c > 0 && c < 4 && r >= 0 && r < WALL_ROWS, dead: (c, r) => (c === 0 ? near[0] : c === 4 ? near[1] : 0) >> r & 1, marks, seed: seed + i, reach: 0.12, eps: [0.045, 0.014, 0.006][detail] });
    fillBands(face, field.tris, paint, 0, space < 0 ? layer => (layer === L.SIDING || layer === L.PLANKS ? (u, v) => [(along + u) * (dx ? -dx : dz), v / V / 5] : undefined) : undefined);
    if (space < 0) bandRail(face, 5, paint, (c, r) => c > 0 && c < 4 && field.value((c + 0.5) * U, (r + 0.5) * V) > 0); else mouldings(face, 5, field, paint, (c, r) => c > 0 && c < 4, detail);
    const beside = [-1, 1].map(e => DIR.findIndex(d => (dx ? d[1] : d[0]) === e)).map(q => !!side[q] || wallish(DIR[q]));      // a corner of the house has no neighbour to reach under
    for (const c of [1, 4]) if (beside[c === 1 ? 0 : 1]) seam(face, c * U, paint, r => field.value(c * U, r * V) > 0 && field.value(c * U, (r + 1) * V) > 0, space < 0 ? layer => (layer === L.SIDING || layer === L.PLANKS ? (u, v) => [(along + u) * (dx ? -dx : dz), v / V / 5] : undefined) : undefined);
    if (!field.rim.length) return;
    if (detail) { g.paint(PLASTER, L.PLASTER); for (const s of field.rim) face.rim(...s, 0, SKIN); }
    g.paint(space < 0 ? SHEATHING : STUD, L.GRAIN); face.rect(U + 0.004, 0, U + T - 0.004, WALL_H, SKIN);
  });
  // the white corner board of the house stays on a corner that still stands
  const open = DIR.map((d, i) => !side[i] && !wallish(d) && roomId[cell(...d)] < 0);
  DIR.forEach(([dx], i) => { if (dx && open[i]) DIR.forEach(([, dz], j) => { if (dz && open[j] && roomId[cell(dx, dz)] < 0) { g.paint(paintAt(-1, o.storey, o).trim ?? TRIM); g.box(X + (dx > 0 ? T : 0) - dx * 0.05, Y, Z + (dz > 0 ? T : 0) - dz * 0.05, 0.16, STOREY_H - 0.002, 0.16, 0, 'b'); } }); });
}

// ---- rubble that stays ------------------------------------------------------------------------------------------------
/** How much of a wall lies at its feet: metres of heap, 0 = nothing. */
export const heapOf = (p, ruin) => { let n = 0; const d = ruin.dead[p.id]; for (let c = 0; c < p.cols; c++) for (let m = d[c] & ~p.open[c]; m; m &= m - 1) n++; return n / WALL_ROWS * U; };
/** A lump of drywall with the paint of the room on its upper side: jagged, k corners, both layers seen at the edge. back = colour below, null: nothing below. */
export function flake(g, r, t, [color, layer], back, k, n) {
  const p = Array.from({ length: k }, (_, i) => { const a = (i + 0.15 + 0.7 * h1(i, n, 81)) / k * 6.283, q = r * (0.62 + 0.55 * h1(i, n, 82)); return [Math.cos(a) * q * 1.2, Math.sin(a) * q]; });
  g.paint(color, layer); const i0 = p.map(([x, z]) => g.vert(x, t, z, 0, 1, 0, x, z)); for (let i = 2; i < k; i++) g.tri(i0[0], i0[i], i0[i - 1]);
  g.paint(back ?? PLASTER, L.PLASTER); for (let i = 0; i < k; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % k]; g.quad([a, t, b], [c, t, d], [c * 1.07, 0, d * 1.07], [a * 1.07, 0, b * 1.07]); }
}
/** The heap at the foot of a wall that went: drywall with its paint, studs, siding and sheathing, clumps of insulation lying on one another, higher on the lee side. */
export function buildHeap(p, ruin, g, look, detail) {
  const d = ruin.dead[p.id], C = p.cols, { a, at } = frameOf(p, g), seed = p.id * 13 + 5, load = new Float32Array(C + 2), outer = p.core === 'brick', shed = p.core === 'plank', veneer = p.sides.some((q, i) => q < 0 && bandsOf(look.sides[i])[0][1] === L.BRICK), M = 2 * N, k = p.storey, B = p.box;
  for (let c = 0; c < C; c++) { let n = 0; for (let m = d[c] & ~p.open[c]; m; m &= m - 1) n++; load[c + 1] = n / WALL_ROWS; }
  const amount = u => { const c = clamp(Math.floor(u / U), 0, C - 1) + 1; return (load[c - 1] + 2 * load[c] + load[c + 1]) / 4; }, floor = (x, z) => !k || !!ruin.floor[Math.floor(x / F) + Math.floor(z / F) * M + k * M * M];
  const m = ruin.marks[p.id]?.at(-1), lee = !m ? 0 : m.slam ? Math.sign(a ? p.z * 1000 - m.z : p.x * 1000 - m.x) : m.side ? -1 : 1, len = C * U, metres = heapOf(p, ruin);      // which way it fell
  const S = 0.25, W = Math.ceil(len / S), tall = new Float32Array(W * 12), paints = [0, 1].map(s => { const b = bandsOf(look.sides[s]); return b.map(([, layer, color]) => [color, layer]); });
  /** n things of one kind; make(i, side) draws one around the origin with its underside at y = 0 and returns its thickness. wide = how far they spread. */
  const strew = (per, kind, wide, tip, make) => {
    const r = rng(seed * 977 + kind), n = Math.floor(per * metres + r()), h = () => r();
    for (let i = 0; i < n; i++) {
      let u = 0, q = 0; for (let t = 0; t < 4 && q < h() * 0.8 + 0.1; t++) { u = len * r(); q = amount(u); } if (q < 0.12) continue;
      const s = h() < 0.5 + 0.22 * lee ? 1 : -1, off = s * h() ** 1.3 * (T2 * 0.6 + wide * (s === lee ? 1 : 0.6) * (0.4 + 0.6 * q)), [x, , z] = at(u, 0, T2 + off); if (!floor(x, z)) continue;
      const i0 = clamp(Math.floor(u / S), 0, W - 1) + clamp(Math.floor((off + 1.5) / S), 0, 11) * W, y = Math.min(0.34, tall[i0]), up = y > 0.02 ? 1 : 0.25;
      let t = 0; g.at(x, B.y0 + y, z, { ry: h() * 6.283, rx: (h() - 0.5) * tip * up, rz: (h() - 0.5) * tip * up }, () => { t = make(i, h() < 0.5 ? 0 : 1, h); });
      for (const [e, f] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = (i0 % W) + e, r = Math.floor(i0 / W) + f; if (c >= 0 && r >= 0 && c < W && r < 12) tall[c + r * W] = Math.max(tall[c + r * W], y + t * (e || f ? 0.45 : 0.85)); }
    }
  };
  const high = detail > 1, skin = (s, h) => (p.sides[s] >= 0 ? paints[s][h() < 0.4 ? 0 : paints[s].length - 1] : [PLASTER, L.PLASTER]), few = detail ? 1 : 0.5;
  const plank = (l, w, t, color, n) => { g.paint(color, L.GRAIN); g.box(0, 0, 0, l, t, w, 0, high ? '' : 'b'); if (detail) for (const e of high ? [1, -1] : [1]) g.at(e * l / 2, t / 2, 0, { rz: -e * Math.PI / 2 }, () => splinters(g, 0, 0, 0, t, w, 1, n, high ? 3 : 1)); return t; };
  const wool = (r, i) => { g.paint(BATT, L.BATT); const e = k => 0.75 + 0.5 * h1(i, k, 91); if (high) g.ball(0, r * 0.4, 0, r * 1.5 * e(1), r * 0.55, r * e(2), 7, 5); else g.box(0, 0, 0, r * 2.4 * e(1), r * 0.8, r * 1.7 * e(2), 0, 'b'); return r * 0.7; };
  strew(high ? 5 : 1.5 * few, 1, 0.45, 0.35, (i, s, h) => { flake(g, 0.2 + 0.14 * h(), 0.03, skin(s, h), h() < 0.5 ? PAPER : null, high ? 7 : 5, i + seed); return 0.03; });
  strew(high ? 2.4 : 0.8 * few, 2, 0.4, 0.4, (i, s, h) => plank(0.5 + 0.6 * h(), 0.14, 0.085, STUD, i + seed));
  if (!shed) strew(high ? 3 : 0.9 * few, 3, 0.5, 0.3, (i, s, h) => wool(0.12 + 0.1 * h(), i + seed));
  if (outer || shed) { const wall = bandsOf(look.sides[p.sides[0] < 0 ? 0 : 1]).at(-1)[2]; strew(high ? 5 : 1.2 * few, 6, 0.6, 0.3, (i, s, h) => (i % 3 ? plank(0.4 + 0.6 * h(), 0.16, 0.02, wall, i + seed) : plank(0.3 + 0.25 * h(), 0.26, 0.016, SHEATHING, i + seed))); }
  if (veneer && !k) strew(high ? 3 : 0.5 * few, 7, 0.62, 1.1, (i, s, h) => { g.paint(BRICKS[i & 3], L.CONCRETE); g.box(0, 0, 0, h() < 0.5 ? 0.23 : 0.13, 0.075, 0.11, 0, 'b'); return 0.075; });
  strew(high ? 3.5 : 0.9 * few, 4, 0.66, 0.3, (i, s, h) => { flake(g, 0.1 + 0.12 * h(), 0.024, skin(s, h), null, high ? 6 : 4, i + seed + 40); return 0.024; });
  if (detail) strew(high ? 16 : 1, 5, 0.85, 0, (i, s, h) => { const r = 0.025 + 0.035 * h(); g.paint(h() < 0.7 ? PLASTER : h() < 0.6 ? BATT : TORN, L.CONCRETE); const P = [[-r, 0, -r], [r, 0, -r * 0.6], [r * 0.7, 0, r], [-r * 0.8, 0, r * 0.9]], T = [r * 0.3 * h(), r * 1.1, 0]; for (let e = 0; e < 4; e++) { const A = P[(e + 1) % 4], B = P[e], n = [A[2] - B[2], r, B[0] - A[0]]; g.tri(g.vert(...A, ...n, 0, 0), g.vert(...B, ...n, r, 0), g.vert(...T, ...n, 0, r)); } return 0; });      // crumbs
}
const T2 = CELL / 2;
/** Boards, joist ends and plaster on the floor under a hole. floorAt(x, y, z) -> height. Returns nothing where that floor is gone too. */
export function buildFall(p, ruin, g, look, detail) {
  const M = 2 * N, o = p.storey * M * M, below = p.storey - 1, list = [];
  for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) { const i = p.bx * 2 + x + (p.bz * 2 + z) * M; if (ruin.floor0[i + o] && !ruin.floor[i + o] && (!below || ruin.floor[i + below * M * M])) list.push([(p.bx * 2 + x + 0.5) * F, (p.bz * 2 + z + 0.5) * F, x + z * 8]); }
  const n = Math.min(list.length * 0.6, detail > 1 ? 26 : detail ? 11 : 5), y = below * STOREY_H, seed = p.id * 5, sides = look.cell?.(list[0]?.[2]) ?? look;
  for (let i = 0; i < n; i++) {
    const [x, z, c] = list[hash(i, 1, seed) * list.length >> 8], k = h1(i, 2, seed), big = 0.7 + 0.8 * h1(i, 3, seed), paint = (look.cell?.((x / CELL | 0) + (z / CELL | 0) * N) ?? sides).sides;
    g.at(x + h1(i, c, seed) * 0.3 - 0.15, y + 0.01 + 0.07 * h1(i, 4, seed), z + h1(c, i, seed) * 0.3 - 0.15, { ry: h1(i, 5, seed) * 6.28, rz: (h1(i, 6, seed) - 0.5) * 0.3 }, () => {
      if (k < 0.45) { g.paint(paint[1].color, paint[1].layer); g.box(0, 0, 0, 0.6 * big, 0.034, 0.12, 0, 'b'); if (detail) g.at(0.3 * big, 0.017, 0, { rz: -Math.PI / 2 }, () => splinters(g, 0, 0, 0, 0.034, 0.12, 1, i + seed, 2)); }
      else if (k < 0.6) { g.paint(JOIST, L.GRAIN); g.box(0, 0, 0, 0.7 * big, 0.08, 0.17, 0, 'b'); }
      else { const e = 0.16 * big; g.paint(k < 0.85 ? paint[0].color : PLASTER, L.PLASTER); g.quad([-e, 0.03, e * 0.8], [e * 0.7, 0.03, e], [e, 0.035, -e * 0.6], [-e * 0.6, 0.03, -e]); g.quad([-e, 0, e * 0.8], [e * 0.7, 0, e], [e * 0.7, 0.03, e], [-e, 0.03, e * 0.8]); }
    });
  }
}

// ---- floors and roofs -------------------------------------------------------------------------------------------------
/**
 * One 2 m square of floor: boards or tiles on top, joists (along z, every 0.5 m) and the ceiling below. The top follows the units, the ceiling comes
 * down further. look.cell(cell) gives the paint of every cell, because a square may lie in several rooms.
 */
function buildSlab(p, ruin, [under_, over, g], look, detail) {
  const M = 2 * N, o = p.storey * M * M, X = p.bx * 2, Z = p.bz * 2, B = p.box, y1 = B.y1 + 0.005, yc = B.y0, n = 8, seed = p.id * 17 + 3;            // its top lies where buildFloors() lays the floor
  const get = (list, x, z) => { const i = X + x + (Z + z) * M + o; return X + x < 0 || Z + z < 0 || X + x >= M || Z + z >= M ? 0 : list[i]; };
  const had = (x, z) => get(ruin.floor0, x, z) === 1, is = (x, z) => get(ruin.floor, x, z) >= 1, lost = (x, z) => had(x, z) && !is(x, z), own = (x, z) => x >= 0 && z >= 0 && x < n && z < n && had(x, z);
  const damaged = !!ruin.marks[p.id] || ruin.ver[p.id] > 0, lap = t => (t < 1e-6 ? t - 0.002 : t > n * F - 1e-6 ? t + 0.002 : t), wx = u => X * F + u, wz = v => Z * F + v, looks = new Map(), sideOf = (x, z, s) => { const c = p.bx + (x >> 1) + (p.bz + (z >> 1)) * N; let q = looks.get(c); if (!q) looks.set(c, q = (look.cell?.(c) ?? look).sides); return q[s]; };
  const top = plane(over, (u, v, d) => [wx(lap(u)), y1 - d, wz(lap(v))], [0, 1, 0], 1, (u, v) => [wx(u), -wz(v)]), low = plane(g, top.at, [0, 1, 0]), under = plane(under_, (u, v, d) => [wx(lap(u)), yc + d, wz(lap(v))], [0, -1, 0], 1, (u, v) => [wx(u), wz(v)]);
  const marks = (ruin.marks[p.id] ?? []).filter(m => !m.slam).map(m => { const k = shareOf(m, p); return { u: m.x / 1000 - X * F, v: m.z / 1000 - Z * F, R: grown(0.52, k), long: 0.25 + 0.6 * k, seed: m.n }; });
  const lit = k => { for (const q of [under_, over, g]) q.storey = Math.max(0, k); }, BELOW = p.storey - 1, ABOVE = p.storey;      // whose light falls on what follows: the ceiling belongs to the room under it
  // ceiling: one outline per paint
  lit(BELOW);
  const paints = new Set(); for (let z = 0; z < n; z += 2) for (let x = 0; x < n; x += 2) if (own(x, z)) paints.add(sideOf(x, z, 0));
  let field = null;
  for (const paint of paints) {
    const mine = (x, z) => own(x, z) && sideOf(x, z, 0) === paint;
    field = skinField({ cols: n, rows: n, uw: F, vh: F, sub: detail > 1 ? 2 : 1, solid: mine, dead: (x, z) => own(x, z) && lost(x, z), marks, seed, reach: 0.17, eps: [0.06, 0.014, 0.006][detail] });
    under_.paint(paint.color, paint.layer); for (const t of field.tris) under.poly(t);
    if (damaged && detail) { under_.paint(PLASTER, L.PLASTER); for (const s of field.rim) under.rim(...s, 0, SKIN); for (const m of marks) cracks(under, field, m, (u, v) => mine(Math.floor(u / F), Math.floor(v / F)), detail); }
  }
  const same = (a, b) => a === b || (a.color === b.color && a.layer === b.layer);
  if (!damaged) {
    lit(ABOVE); for (const [x0, z0, x1, z1] of paintedBoxes(n, own, (x, z) => sideOf(x, z, 1), same)) { const q = sideOf(x0, z0, 1); over.paint(q.color, q.layer); top.rect(x0 * F, z0 * F, x1 * F, z1 * F); }
  }
  // carpet and tiles tear in an outline of their own, like the ceiling, and show the boards they lay on
  const covers = [];
  if (damaged && detail) for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    if (!own(x, z)) continue; const paint = sideOf(x, z, 1); if (paint.layer === L.FLOORBOARDS || paint.layer === L.PLANKS || covers.some(c => same(c.paint, paint))) continue;
    const mine = (a, b) => own(a, b) && same(sideOf(a, b, 1), paint); covers.push({ paint, mine, ...skinField({ cols: n, rows: n, uw: F, vh: F, sub: detail > 1 ? 2 : 1, solid: mine, dead: (a, b) => mine(a, b) && lost(a, b), marks: marks.map(m => ({ ...m, R: m.R * 0.6 })), seed: seed + 60, reach: 0.12, eps: [0.06, 0.014, 0.006][detail] }) });
  }
  const coverAt = (x, z) => covers.find(c => c.mine(x, z)); lit(ABOVE);
  for (const c of covers) { over.paint(c.paint.color, c.paint.layer); for (const t of c.tris) top.poly(t); if (detail > 1 || !coarse) { over.paint(over.c.map(v => v * 0.72), L.FLAT); for (const s of c.rim) top.rim(...s, 0, LAID); } }
  if (detail || !damaged) for (let e = 0; e < 4; e++) for (const up of [0, 1]) for (let i = 0; i < n;) {      // the same strips along the four edges, above and below
    const cell = i => (e & 1 ? [e & 2 ? n - 1 : 0, i] : [i, e & 2 ? n - 1 : 0]), ok = i => { const [x, z] = cell(i); return own(x, z) && is(x, z) && !(up && coverAt(x, z)?.bare(x, z)); }; if (!ok(i)) { i++; continue; }
    const paint = sideOf(...cell(i), up), i0 = i; while (i < n && ok(i) && sideOf(...cell(i), up) === paint) i++; const g = up ? over : under_, w = e & 2 ? n * F : 0, f = up ? top : under; lit(up ? ABOVE : BELOW); g.paint(paint.color, paint.layer);
    if (!up && (field?.value(...(e & 1 ? [w, i0 * F] : [i0 * F, w])) <= 0 || field?.value(...(e & 1 ? [w, i * F] : [i * F, w])) <= 0)) continue;
    e & 1 ? f.rect(w - 0.014, i0 * F, w + 0.014, i * F, 0.0015) : f.rect(i0 * F, w - 0.014, i * F, w + 0.014, 0.0015);
  }
  if (!damaged) return;
  lit(ABOVE); if (!detail) {                                                         // from afar: a ragged plate, floor above, wood at the edge
    const kinds = []; for (let z = 0; z < n; z += 2) for (let x = 0; x < n; x += 2) if (own(x, z) && !kinds.some(k => same(k, sideOf(x, z, 1)))) kinds.push(sideOf(x, z, 1));
    for (const paint of kinds) {
      const mine = (x, z) => own(x, z) && same(sideOf(x, z, 1), paint), f = skinField({ cols: n, rows: n, uw: F, vh: F, sub: 1, solid: mine, dead: lost, marks, seed, reach: 0.06, eps: 0.06 });
      over.paint(paint.color, paint.layer); for (const t of f.tris) top.poly(t); g.paint(JOIST, L.GRAIN); for (const s of f.rim) low.rim(...s, 0, SLAB_H);
      f.rim.forEach(([u0, v0, u1, v1], i) => {                                     // a few snapped boards, otherwise the plate looks cut with scissors
        const du = u1 - u0, dv = v1 - v0, out = Math.sign(dv), k = Math.min(4, Math.round(Math.abs(dv) / 0.13));
        for (let j = 0; j < k; j++) { const a = j / k, b = (j + 1) / k, r = h1(j, i, seed + 40), t = a + (b - a) * (0.2 + 0.6 * h1(i, j, seed + 41)), pts = [[u0 + du * a, v0 + dv * a], [u0 + du * t + out * (0.08 + 0.26 * r), v0 + dv * t], [u0 + du * b, v0 + dv * b]]; over.paint(paint.color, paint.layer); top.poly(pts); g.paint(WALL_CORE.ply, L.GRAIN); low.poly(pts, 0.03, true); }
      });
    }
    return;
  }
  // carpet torn along the edge: the seam between the boards shows, closed like the others
  if (covers.length) for (let e = 0; e < 4; e++) for (let i = 0; i < n; i++) {
    const w = e & 2 ? n * F : 0, [x, z] = e & 1 ? [e & 2 ? n - 1 : 0, i] : [i, e & 2 ? n - 1 : 0]; if (!own(x, z) || !is(x, z) || !coverAt(x, z)?.bare(x, z)) continue;
    over.paint(WALL_CORE.ply, L.GRAIN); e & 1 ? top.rect(w - 0.014, i * F, w + 0.014, (i + 1) * F, LAID + 0.0015) : top.rect(i * F, w - 0.014, (i + 1) * F, w + 0.014, LAID + 0.0015);
  }
  // where the floor next door still stands the hole would end in a straight line: its edge, and what sticks out of it
  for (let e = 0; e < 4; e++) for (let i = 0; i < n; i++) {
    const far = e & 2, w = far ? n * F : 0, s = far ? -1 : 1, [x, z] = e & 1 ? [far ? n - 1 : 0, i] : [i, far ? n - 1 : 0], [X1, Z1] = e & 1 ? [x - s, z] : [x, z - s]; if (!own(x, z) || !lost(x, z) || !had(X1, Z1) || !is(X1, Z1)) continue;
    const P = (t, d) => (e & 1 ? [w + s * d, t] : [t, w + s * d]), turn = (e & 1 ? 1 : -1) * s > 0, a = i * F, b = a + F, [q, r] = turn ? [P(a, 0), P(b, 0)] : [P(b, 0), P(a, 0)], teeth = detail > 1 && coarse < 2 ? 2 : 1, paint = sideOf(x, z, 1), bed = !!coverAt(x, z);
    lit(BELOW); g.paint(JOIST, L.GRAIN); low.rim(...q, ...r, 0, SLAB_H);
    for (let k = 0; k < teeth; k++) {
      const t0 = a + F * k / teeth, t1 = t0 + F / teeth, tooth = (len, m) => { const c = [P(t0, -0.002), P(t0 + (t1 - t0) * (0.2 + 0.6 * h1(i, k, seed + e * 9 + m)), len), P(t1, -0.002)]; return turn ? c : c.reverse(); }, wood = tooth(0.05 + 0.2 * h1(i, k, seed + e * 9 + 50), 51);
      lit(ABOVE); g.paint(WALL_CORE.ply, L.GRAIN); if (!bed) g.paint(paint.color, paint.layer); top.poly(wood, bed ? LAID : 0); if (bed && coarse < 3) { over.paint(paint.color, paint.layer); top.poly(tooth(0.02 + 0.05 * h1(i, k, seed + e * 9 + 52), 53)); }
      lit(BELOW); g.paint(WALL_CORE.ply, L.GRAIN); low.poly(wood, 0.035, true); if (coarse < 3) { const c = sideOf(x, z, 0); under_.paint(c.color, c.layer); under.poly(tooth(0.02 + 0.11 * h1(i, k, seed + e * 9 + 54), 55)); }
    }
  }
  lit(ABOVE);
  // boards, each snapped at its own place
  const per = detail ? 2 : 1, bw = F / per, th = 0.035, wood = WALL_CORE.ply;
  for (let z = 0; z < n; z++) {
    let split_ = false, beside = false; for (let x = 0; x < n; x++) { split_ ||= lost(x, z); beside ||= lost(x, z - 1) || lost(x, z + 1); }
    const parts = split_ ? per : 1;
    for (let q = 0; q < parts; q++) for (let x = 0; x < n;) {
      if (!own(x, z) || !is(x, z)) { x++; continue; }
      const x0 = x, paint = sideOf(x, z, 1); while (x < n && own(x, z) && is(x, z) && same(sideOf(x, z, 1), paint)) x++;
      const bed = coverAt(x0, z); if (bed && !split_ && !beside) { let open = false; for (let c = x0; c < x; c++) open ||= bed.bare(c, z); if (!open) continue; }
      const v0 = z * F + q * bw, v1 = parts > 1 ? v0 + bw : (z + 1) * F, k = z * 2 + q, cut0 = lost(x0 - 1, z), cut1 = lost(x, z), wild = (i, e) => 0.34 * h1(k, i, seed + e) - 0.2 + 0.12 * (smooth(k / 2.7, i, seed + e) - 0.5);
      const u0 = x0 * F + (cut0 ? wild(x0, 0) : 0), u1 = x * F - (cut1 ? wild(x, 1) : 0); if (u1 - u0 < 0.03) continue;
      const e = i => 0.02 + 0.13 * h1(k, i, seed + 2), tone = split_ ? 0.92 + 0.12 * h1(k, x0, seed + 5) : 1, pts = [[u0, v0], [u1, v0]];
      if (cut1) pts.push([u1 + e(1), v0 + (v1 - v0) * (0.2 + 0.6 * h1(k, 3, seed))]); pts.push([u1, v1], [u0, v1]); if (cut0) pts.push([u0 - e(2), v0 + (v1 - v0) * (0.2 + 0.6 * h1(k, 4, seed))]);
      bed ? over.paint(wood, L.GRAIN) : over.paint(paint.color, paint.layer); if (tone !== 1) over.paint(over.c.map(v => v * tone), over.layer);
      top.poly(pts, bed ? LAID : 0);
      if (!split_ && !beside) continue;
      g.paint(wood, L.GRAIN); let hangs = false;
      for (let i = 0; i < pts.length; i++) {
        const A = pts[i], E = pts[(i + 1) % pts.length]; if (A[1] === E[1]) { const b = A[1] === v0 ? (q ? z : z - 1) : (q === parts - 1 ? z + 1 : z); let gap = false; for (let c = x0; c < x; c++) gap ||= lost(c, b); if (!gap && !(q && split_)) continue; if (b === z && !(cut0 || cut1)) continue; }
        else if (A[0] <= u0 + 1e-6 && E[0] <= u0 + 1e-6 ? !cut0 : !cut1) continue;
        hangs = true; low.rim(...A, ...E, bed ? LAID : 0, th);
      }
      if (hangs && detail) { lit(BELOW); low.poly(pts, th, true); lit(ABOVE); }
    }
  }
  // joists under them; a broken one juts out further than the boards
  const beam = SLAB_H - th - SKIN; lit(BELOW);
  for (let x = 1; x < n; x += 2) for (let z = 0; z < n;) {
    if (!own(x, z) || !is(x, z)) { z++; continue; }
    const z0 = z; let seen = false; while (z < n && own(x, z) && is(x, z)) { seen ||= field.bare(x, z) || lost(x - 1, z) || lost(x + 1, z); z++; }
    const c0 = lost(x, z0 - 1), c1 = lost(x, z); if (!seen && !c0 && !c1) continue;
    const v0 = z0 * F - (c0 ? 0.2 * h1(x, z0, seed + 7) : 0), v1 = z * F + (c1 ? 0.2 * h1(x, z, seed + 8) : 0), cx = wx(x * F);
    g.paint(JOIST, L.GRAIN); g.box(cx, yc + SKIN, wz((v0 + v1) / 2), 0.08, beam, v1 - v0, 0);
    if (detail) for (const [on, v, d] of [[c0, v0, -1], [c1, v1, 1]]) if (on) g.at(cx, yc + SKIN + beam / 2, wz(v), { rx: d * Math.PI / 2 }, () => splinters(g, 0, 0, 0, 0.08, beam, 1, seed + x + z0, detail > 1 ? 5 : 3));
  }
  if (p.storey === ruin.level.storeys && coarse < 3) for (let x = -1; x < n; x += 2) for (let z = 0; z < n;) {      // insulation between them, only under a roof
    const cols = [x, x + 1].filter(c => c >= 0 && c < n), on = z => cols.every(c => own(c, z) && is(c, z)), open = z => cols.some(c => lost(c, z)); if (!on(z)) { z++; continue; }
    const z0 = z; let seen = false; while (z < n && on(z)) { seen ||= cols.some(c => field.bare(c, z)); z++; }
    const c0 = open(z0 - 1), c1 = open(z); if (!seen && !c0 && !c1) continue;
    const v0 = z0 * F - (c0 ? 0.3 * h1(x + 9, z0, seed + 9) - 0.05 : 0), v1 = z * F + (c1 ? 0.3 * h1(x + 9, z, seed + 10) - 0.05 : 0), u0 = Math.max(0, x * F + 0.045), u1 = Math.min(n * F, (x + 2) * F - 0.045);
    g.paint(BATT, L.BATT); g.box(wx((u0 + u1) / 2), yc + SKIN + 0.012, wz((v0 + v1) / 2), u1 - u0, 0.17, v1 - v0, detail > 1 ? 0.04 : 0, detail > 1 ? '' : 't');
  }
  if (detail > 1) for (let x = 0; x < n; x++) for (let z = 0; z < n; z++) if (lost(x, z) && had(x, z) && (is(x - 1, z) || is(x + 1, z)) && h1(x, z, seed + 30) < 0.12) {      // a cable that ran between the joists: it comes out of the broken edge
    const len = 0.3 + 0.6 * h1(x, z, seed + 31), side = is(x - 1, z) ? 1 : -1, from = wx((side > 0 ? x : x + 1) * F) - side * 0.2, pts = Array.from({ length: 6 }, (_, i) => [from + side * (0.24 + 0.1 * h1(x, z, seed + 32)) * Math.min(1, i * 0.8), y1 - 0.06 - len * i / 5, wz((z + 0.5) * F) + 0.05 * Math.sin(i * 1.7 + x)]); g.paint(WIRE[hash(x, z, seed) & 3]); g.tube(pts, 0.009, 3);
  }
}
/** Rectangles of equal paint. */
function paintedBoxes(n, own, paint, same) {
  const list = [], done = new Uint8Array(n * n), kinds = []; for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) if (own(x, z) && !kinds.some(k => same(k, paint(x, z)))) kinds.push(paint(x, z));
  for (const k of kinds) list.push(...boxesOf(n, n, (x, z) => !done[x + z * n] && own(x, z) && same(k, paint(x, z))));
  return list;
}

/** What is left of a pitched roof over a wounded square: the tiles over missing units are gone, their neighbours snapped, rafters show. roof = level.roofs[i]. */
export function buildRoofPart(p, ruin, roof, g, inner, paint, detail) {
  const M = 2 * N, o = p.storey * M * M, W = roof.w + 1, cells = roof.set ??= new Set(roof.cells.map(i => i % (N * N))), x0 = Math.round((roof.x - 0) / CELL), z0 = Math.round(roof.z / CELL), seed = p.id * 7 + 1, H = (cx, cz) => { const x = cx - x0, z = cz - z0, h = x < 0 || z < 0 || x > roof.w || z > roof.d ? 0 : roof.h[x + z * W]; return h > 250 ? 0 : h * 0.25; };
  const own = (x, z) => cells.has(p.bx + (x >> 1) + (p.bz + (z >> 1)) * N), gone = (x, z) => { const i = p.bx * 2 + x + (p.bz * 2 + z) * M + o; return ruin.floor0[i] && !ruin.floor[i]; };
  const height = (u, v) => {                                                       // the diagonal of a cell runs towards its higher corner
    const fx = clamp(p.bx + u / CELL, p.bx, p.bx + 3.9999), fz = clamp(p.bz + v / CELL, p.bz, p.bz + 3.9999), cx = Math.floor(fx), cz = Math.floor(fz), s = fx - cx, t = fz - cz, a = H(cx, cz), b = H(cx + 1, cz), c = H(cx, cz + 1), d = H(cx + 1, cz + 1);
    return Math.abs(a - d) >= Math.abs(b - c) ? (s > t ? a + (b - a) * s + (d - b) * t : a + (d - c) * s + (c - a) * t) : (s + t < 1 ? a + (b - a) * s + (c - a) * t : d + (c - d) * (1 - s) + (b - d) * (1 - t));
  };
  const s = detail > 1 ? 1 : 2, n = 8 / s, Q = n + 1, field = new Float32Array(Q * Q);                    // nodes; from afar only the corners of the cells
  for (let z = 0; z <= n; z++) for (let x = 0; x <= n; x++) { let all = 0, left = 0; for (const [a, b] of [[x * s, z * s], [x * s - 1, z * s], [x * s, z * s - 1], [x * s - 1, z * s - 1]]) if (a >= 0 && b >= 0 && a < 8 && b < 8 && own(a, b)) { all++; if (!gone(a, b)) left++; } field[x + z * Q] = all ? left / all - 0.55 + (left < all && left ? (h1(x, z, seed) - 0.5) * 0.4 : 0) : 1; }
  const pos = (x, z) => { const k = x > 0 && z > 0 && x < n && z < n && (field[x + z * Q] < 0.4) ? 0.5 : 0; return [(x + (h1(x, z, seed + 1) - 0.5) * k) * F * s, (z + (h1(x, z, seed + 2) - 0.5) * k) * F * s]; };
  const { tris, rim } = contour(n, n, field, (x, z) => own(x * s, z * s), pos, 0, true), at = ([u, v], d) => [p.bx * CELL + u, p.box.y1 + height(u, v) - d, p.bz * CELL + v];
  g.paint(paint.color, paint.layer);
  for (const [a, b, c] of tris) for (const back of [0, 1]) {
    const [A, B, C] = [a, b, c].map(q => at(q, back ? 0.09 : 0)), n = [(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])], s = n[1] > 0 ? 1 : -1, k = back ? -s : s, steep = Math.abs(n[0]) > Math.abs(n[2]);
    const t = back ? inner : g; if (back) t.paint(ATTIC, L.PLANKS); else t.paint(paint.color, paint.layer); const i = [A, B, C].map(q => t.vert(...q, n[0] * k, n[1] * k, n[2] * k, steep ? q[2] : q[0], (steep ? q[0] : q[2]) * 1.12)); k > 0 ? t.tri(i[0], i[1], i[2]) : t.tri(i[0], i[2], i[1]);
  }
  inner.paint(TORN, L.GRAIN); for (const [u0, v0, u1, v1] of rim) { const A = at([u0, v0], 0), E = at([u1, v1], 0), G = at([u1, v1], 0.09), K = at([u0, v0], 0.09); inner.quad(A, E, G, K); inner.quad(K, G, E, A); }
}
