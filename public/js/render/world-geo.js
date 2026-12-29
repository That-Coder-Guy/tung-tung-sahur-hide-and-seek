// Tiny modelling kit: everything static in the world is pushed into a few `Geo` builders and becomes a handful of
// meshes. One interleaved buffer: position 3, normal 3, colour 3 (linear), surf 4 (u, v, texture layer, wind sway),
// tag 1 (which breakable piece the vertex belongs to, plus 4096 times its storey, see world-tags.js). Detail follows the size of a thing: small
// round parts get few segments, bevels too thin to see are left out, and nothing is modelled twice for its back side.
import * as THREE from '../../vendor/three.module.min.js';
import { LAYER, LAYER_SIZE } from './world-textures.js';

export const STRIDE = 14;
const colorCache = new Map();
/** '#rrggbb' -> linear [r, g, b] */
export function rgb(hex) {
  let c = colorCache.get(hex);
  if (!c) { const k = new THREE.Color(hex); c = [k.r, k.g, k.b]; colorCache.set(hex, c); }
  return c;
}

// Chamfered box as 24 vertices (corner * 3 + axis). The bevels reuse the face normals, so they shade as if rounded.
export const CORNERS = [];
for (let i = 0; i < 8; i++) CORNERS.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]);
export const BOX_INDEX = (() => {
  const out = [], P = (c, a) => CORNERS[c].map((s, k) => s * (k === a ? 1 : 0.8));
  const tri = (a, b, c) => {     // [corner, axis] triples, flipped to face outwards
    const [p, q, r] = [a, b, c].map(v => P(...v));
    const u = q.map((v, i) => v - p[i]), w = r.map((v, i) => v - p[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const idx = [a, b, c].map(v => v[0] * 3 + v[1]);
    out.push(...(n[0] * p[0] + n[1] * p[1] + n[2] * p[2] > 0 ? idx : [idx[0], idx[2], idx[1]]));
  };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  const axes = [0, 1, 2].map(a => [a, (a + 1) % 3, 1 << a, 1 << (a + 1) % 3, 1 << (a + 2) % 3]);
  for (const [a, , A, B, C] of axes) for (const s of [0, A]) quad([s, a], [s | B, a], [s | B | C, a], [s | C, a]);       // 6 faces first
  for (const [a, b, A, B, C] of axes) {
    for (const s of [0, A, B, A | B]) quad([s, a], [s | C, a], [s | C, b], [s, b]);
  }
  for (let c = 0; c < 8; c++) tri([c, 0], [c, 1], [c, 2]);
  return out;
})();

/** The six faces come first in BOX_INDEX; as [axis, four corners, two triangles over them], named by HIDE letters. */
const HIDE = 'lrbtfk';           // left -x, right +x, bottom, top, front -z, back +z
const FACES = [0, 1, 2, 3, 4, 5].map(f => {
  const ids = BOX_INDEX.slice(f * 6, f * 6 + 6), own = [...new Set(ids)];
  return [own[0] % 3, own.map(v => Math.floor(v / 3)), ids.map(v => own.indexOf(v))];
});
const point = new THREE.Vector3();
const CAST = 1, TWO_SIDED = 2, STUFF = 4;   // triangle flags

export class Geo {
  /** simple = fewer round segments, bevels and leaves (quality 'low'). */
  constructor(capacity = 4096, simple = false) {
    this.simple = simple;
    this.v = new Float32Array(capacity * STRIDE); this.n = 0;
    this.idx = new Uint32Array(capacity * 3); this.flags = new Uint8Array(capacity); this.ni = 0;
    this.cast = true; this.twoSided = false; this.stuff = false;      // apply to the triangles that follow, see chunks(); stuff = furniture, left out from afar
    this.space = -1; this.spaces = [];            // space (or list of spaces) from which these triangles are seen: a room id, -1 = outdoors
    this.m = new THREE.Matrix4(); this.stack = []; this.tag = 0; this.storey = 0;
    this.paint('#ffffff');
  }
  seg(n) { return this.simple ? Math.max(4, Math.round(n * 0.6)) : n; }
  get triangles() { return this.ni / 3; }

  /** Set colour ('#hex' or linear [r,g,b]), texture layer and wind sway (metres) for what follows. */
  paint(color, layer = LAYER.FLAT, sway = 0) {
    this.c = typeof color === 'string' ? rgb(color) : color;
    this.layer = layer; this.size = LAYER_SIZE[layer]; this.sway = sway;
    return this;
  }
  /** Run fn with a nested transform: translate, then rotate Y, X, Z, then scale (s, a number or [x, y, z]). */
  at(x, y, z, opt, fn) {
    if (typeof opt === 'function') { fn = opt; opt = {}; }
    const { ry = 0, rx = 0, rz = 0, s = 1 } = opt;
    const local = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
    this.stack.push(this.m); this.m = this.m.clone().multiply(local);
    fn(this);
    this.m = this.stack.pop();
    return this;
  }
  vert(x, y, z, nx, ny, nz, u, v) {
    if ((this.n + 1) * STRIDE > this.v.length) { const a = new Float32Array(this.v.length * 2); a.set(this.v); this.v = a; }
    const e = this.m.elements, a = this.v, i = this.n * STRIDE, c = this.c;
    a[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    a[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    a[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    const X = e[0] * nx + e[4] * ny + e[8] * nz, Y = e[1] * nx + e[5] * ny + e[9] * nz, Z = e[2] * nx + e[6] * ny + e[10] * nz;
    const l = 1 / (Math.hypot(X, Y, Z) || 1);
    a[i + 3] = X * l; a[i + 4] = Y * l; a[i + 5] = Z * l;
    a[i + 6] = c[0]; a[i + 7] = c[1]; a[i + 8] = c[2];
    a[i + 9] = u / this.size; a[i + 10] = v / this.size; a[i + 11] = this.layer; a[i + 12] = this.sway; a[i + 13] = this.tag + this.storey * 4096;
    return this.n++;
  }
  tri(a, b, c) {
    if (this.ni + 3 > this.idx.length) {
      const k = new Uint32Array(this.idx.length * 2), f = new Uint8Array(this.flags.length * 2);
      k.set(this.idx); f.set(this.flags); this.idx = k; this.flags = f;
    }
    this.flags[this.ni / 3] = (this.cast ? CAST : 0) | (this.twoSided ? TWO_SIDED : 0) | (this.stuff ? STUFF : 0); this.spaces[this.ni / 3] = this.space;
    this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c;
  }
  /** Leaves, cloth and other thin things made in fn are visible from both sides without a second layer of faces. */
  thin(fn) { const was = this.twoSided; this.twoSided = true; fn(); this.twoSided = was; return this; }
  /** Flat quad, corners counter-clockwise seen from the front. uv = optional [[u,v] x4] in metres. */
  quad(a, b, c, d, uv) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
    const px = c[0] - a[0], py = c[1] - a[1], pz = c[2] - a[2], qx = d[0] - b[0], qy = d[1] - b[1], qz = d[2] - b[2];
    const nx = py * qz - pz * qy, ny = pz * qx - px * qz, nz = px * qy - py * qx;           // from the diagonals: two corners may be one
    const lu = Math.hypot(ux, uy, uz), lw = Math.hypot(wx, wy, wz);
    uv ??= [[0, 0], [lu, 0], [lu, lw], [0, lw]];
    const i = this.vert(...a, nx, ny, nz, ...uv[0]);
    this.vert(...b, nx, ny, nz, ...uv[1]); this.vert(...c, nx, ny, nz, ...uv[2]); this.vert(...d, nx, ny, nz, ...uv[3]);
    this.tri(i, i + 1, i + 2); this.tri(i, i + 2, i + 3);
  }
  /**
   * Box with soft edges (44 triangles) or sharp ones (12, less those named in hide, see HIDE). (x, z) = centre, y = bottom.
   */
  box(x, y, z, w, h, d, bevel = 0.025, hide = '') {
    const H = [w / 2, h / 2, d / 2], C = [x, y + h / 2, z], b = Math.min(bevel, w * 0.45, h * 0.45, d * 0.45), soft = b >= (this.simple ? 0.045 : 0.016);
    const lay = this.layer === LAYER.GRAIN, p = [0, 0, 0], q = [0, 0, 0];
    const shift = lay ? (x * 3.7 + y * 5.3 + z * 1.9) % 1 : 0;      // neighbouring boards get different grain
    const corner = (c, a) => {
      for (let k = 0; k < 3; k++) { q[k] = CORNERS[c][k] * (k === a || !soft ? H[k] : H[k] - b); p[k] = C[k] + q[k]; }
      let U = a === 0 ? 2 : 0, V = a === 1 ? 2 : 1;
      if (lay && H[U] > H[V]) [U, V] = [V, U];                      // grain runs along the longer side
      return this.vert(p[0], p[1], p[2], a === 0 ? CORNERS[c][0] : 0, a === 1 ? CORNERS[c][1] : 0, a === 2 ? CORNERS[c][2] : 0, q[U] + shift, q[V] + shift);
    };
    if (soft) {
      const base = this.n;
      for (let c = 0; c < 8; c++) for (let a = 0; a < 3; a++) corner(c, a);
      for (let k = 0; k < BOX_INDEX.length; k += 3) this.tri(base + BOX_INDEX[k], base + BOX_INDEX[k + 1], base + BOX_INDEX[k + 2]);
    } else FACES.forEach(([axis, corners, t], f) => {
      if (hide.includes(HIDE[f])) return;
      const base = this.n;
      for (const c of corners) corner(c, axis);
      this.tri(base + t[0], base + t[1], base + t[2]); this.tri(base + t[3], base + t[4], base + t[5]);
    });
    return this;
  }
  /**
   * Skin a list of rings (arrays of [x,y,z], same length) with smooth normals. Outside = left of the ring direction
   * when the rings advance along +y with points going x -> z. Repeating a ring makes a hard crease.
   */
  skin(rings, { closed = true, capStart = false, capEnd = false, flip = false } = {}) {
    const m = rings[0].length, cols = closed ? m + 1 : m, N = rings.length, base = this.n;
    const nor = new Float64Array(N * m * 3), same = [];
    const pole = rings.map(r => closed && Math.hypot(...r[0].map((p, i) => p - r[m >> 1][i])) < 0.012);      // a ring shrunk to a point
    rings = rings.map((r, j) => (pole[j] ? (c => r.map(() => c))([0, 1, 2].map(k => r.reduce((v, p) => v + p[k], 0) / m)) : r));          // really one, or light shines through the cracks
    const face = (a, b, c, ia, ib, ic) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      const s = flip ? -1 : 1, x = (uy * wz - uz * wy) * s, y = (uz * wx - ux * wz) * s, z = (ux * wy - uy * wx) * s;
      for (const i of [ia, ib, ic]) { nor[i * 3] += x; nor[i * 3 + 1] += y; nor[i * 3 + 2] += z; }
    };
    for (let j = 0; j + 1 < N; j++) {
      const A = rings[j], B = rings[j + 1];
      same[j] = A.every((p, i) => p[0] === B[i][0] && p[1] === B[i][1] && p[2] === B[i][2]);
      if (same[j]) continue;
      for (let i = 0; i < (closed ? m : m - 1); i++) {
        const k = (i + 1) % m;
        face(A[i], B[i], A[k], j * m + i, (j + 1) * m + i, j * m + k);
        face(A[k], B[i], B[k], j * m + k, (j + 1) * m + i, (j + 1) * m + k);
      }
    }
    let v = 0;
    for (let j = 0; j < N; j++) {
      if (j) v += Math.hypot(...rings[j][0].map((p, i) => p - rings[j - 1][0][i]));
      let u = 0;
      for (let i = 0; i < cols; i++) {
        const k = i % m, p = rings[j][k], o = (j * m + k) * 3;
        if (i) { const q = rings[j][i - 1]; u += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
        this.vert(p[0], p[1], p[2], nor[o], nor[o + 1], nor[o + 2], u, v);
      }
    }
    for (let j = 0; j + 1 < N; j++) if (!same[j]) for (let i = 0; i + 1 < cols; i++) {
      const a = base + j * cols + i, b = a + cols, c = a + 1, d = b + 1, tip = pole[j] !== pole[j + 1];
      if (!(tip && pole[j])) this.tri(a, flip ? c : b, flip ? b : c);
      if (!(tip && pole[j + 1])) this.tri(c, flip ? d : b, flip ? b : d);
    }
    if (capStart) this.cap(rings[0], !flip);
    if (capEnd) this.cap(rings[N - 1], flip);
    return this;
  }
  cap(ring, down) {
    const m = ring.length, c = [0, 1, 2].map(k => ring.reduce((s, p) => s + p[k], 0) / m);
    const a = ring[0], b = ring[Math.floor(m / 3)], s = down ? 1 : -1;
    const u = a.map((p, i) => p - c[i]), w = b.map((p, i) => p - c[i]);
    const n = [(u[1] * w[2] - u[2] * w[1]) * s, (u[2] * w[0] - u[0] * w[2]) * s, (u[0] * w[1] - u[1] * w[0]) * s];
    const i0 = this.n;
    for (const p of ring) this.vert(...p, ...n, p[0], p[2]);
    for (let i = i0 + 1; i < i0 + m - 1; i++) this.tri(i0, down ? i : i + 1, down ? i + 1 : i);
  }
  /** Solid of revolution; profile = [[radius, y], ...] bottom to top. */
  lathe(x, y, z, profile, seg = 12, opt) {
    if (seg > 6) seg = Math.max(...profile.map(p => p[0])) < 0.06 ? Math.min(seg, this.simple ? 5 : 8) : this.seg(seg);
    return this.skin(profile.map(([r, h]) => circle(x, y + h, z, r, r, seg)), opt);
  }
  /** Upright (tapered) cylinder, rims softly bevelled if it is big enough to notice. y = bottom. */
  cyl(x, y, z, r0, r1, h, seg = 12) {
    const b = Math.min(0.02, h * 0.2, r0 * 0.3 + 0.002, r1 * 0.3 + 0.002), sharp = this.simple || b < 0.016;
    return this.lathe(x, y, z, sharp ? [[r0, 0], [r1, h]] : [[r0 - b, 0], [r0, b], [r0, b], [r1, h - b], [r1, h - b], [r1 - b, h]], seg, { capStart: true, capEnd: true });
  }
  /** Cylinder between two arbitrary points, or a bent pipe through several. */
  tube(pts, r, seg = 6) {
    const thick = Array.isArray(r) ? Math.max(...r) : r;
    seg = this.simple ? (thick < 0.03 ? 3 : Math.min(seg, 5)) : thick < 0.012 ? Math.min(seg, 4) : seg;
    const P = pts.map(p => new THREE.Vector3(...p)), rings = [];
    let N = null;
    P.forEach((p, i) => {
      const T = new THREE.Vector3().subVectors(P[Math.min(i + 1, P.length - 1)], P[Math.max(i - 1, 0)]).normalize();
      if (!N) N = Math.abs(T.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      N = N.clone().addScaledVector(T, -N.dot(T)).normalize();
      const B = new THREE.Vector3().crossVectors(N, T), ring = [];
      const R = Array.isArray(r) ? r[i] : r;
      for (let k = 0; k < seg; k++) {
        const a = k / seg * Math.PI * 2, c = Math.cos(a) * R, s = Math.sin(a) * R;
        ring.push([p.x + N.x * c + B.x * s, p.y + N.y * c + B.y * s, p.z + N.z * c + B.z * s]);
      }
      rings.push(ring);
    });
    return this.skin(rings, { capStart: thick >= 0.02, capEnd: thick >= 0.02 });
  }
  /** Ellipsoid; (x, y, z) = centre. Tiny ones get no more than `tiny` segments. */
  ball(x, y, z, rx, ry = rx, rz = rx, seg = 10, tiny = this.simple ? 4 : 6) {
    const r = Math.max(rx, ry, rz);
    seg = r < 0.06 ? tiny : r < 0.11 ? Math.min(seg, this.simple ? 5 : 8) : this.seg(seg);
    const rows = Math.max(seg < 5 ? 2 : 3, Math.round(seg * 0.6)), rings = [];
    for (let j = 0; j <= rows; j++) {
      const a = -Math.PI / 2 + Math.PI * j / rows, c = Math.max(Math.cos(a), 0.002);
      rings.push(circle(x, y + Math.sin(a) * ry, z, rx * c, rz * c, seg));
    }
    return this.skin(rings);
  }
  /** Stack of rounded rectangles: levels = [[y, width, depth, cornerRadius], ...] centred on (x, z). */
  loft(x, y, z, levels, opt = { capStart: true, capEnd: true }) {
    const r = Math.max(...levels.map(l => l[3])), steps = this.simple ? (r < 0.15 ? 1 : 2) : r < 0.05 ? 1 : r < 0.2 ? 2 : 3, kept = [];
    levels.forEach((l, i) => {                   // without fine rims when simple
      const last = kept.at(-1);
      if (!this.simple || !i || i === levels.length - 1 || Math.abs(l[0] - last[0]) > 0.045 || Math.abs(l[1] - last[1]) > 0.08) kept.push(l);
    });
    return this.skin(kept.map(([h, w, d, r]) => roundRect(x, y + h, z, w, d, r, steps)), opt);
  }
  /** Lumpy foliage ball plus loose leaf cards; colours = [dark, light]. */
  foliage(x, y, z, rx, ry, rz, colors, rnd, { leaves = 40, leaf = 0.16, sway = 0.03, seg = 9 } = {}) {
    if (this.simple) { leaves *= 0.25; seg = Math.min(seg, 8); }
    const [lo, hi] = colors.map(c => (typeof c === 'string' ? rgb(c) : c)), rows = this.simple ? 2 : Math.max(2, Math.round(seg * 0.32));
    const p1 = rnd() * 6, p2 = rnd() * 6;
    const lump = (a, e) => 1 + 0.11 * Math.sin(a * 3 + p1) * Math.cos(e * 2 + p2) + 0.07 * Math.sin(a * 5 + e * 4 + p2);
    for (const half of [1, -1]) {                // two caps, each textured outwards from its pole so nothing is pinched
      const ids = [];
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) {
        const q = j / rows * Math.PI / 2, e = half * (Math.PI / 2 - q), a = i / seg * Math.PI * 2, k = lump(i === seg ? 0 : a, j ? e : e + p1);
        const c = Math.cos(e), nx = Math.cos(a) * c, ny = Math.sin(e), nz = Math.sin(a) * c, f = (ny * 0.5 + 0.5) ** 2;
        this.paint(lo.map((v, m) => v + (hi[m] - v) * f), LAYER.LEAVES, sway);
        ids.push(this.vert(x + nx * rx * k, y + ny * ry * k, z + nz * rz * k, nx / rx, ny / ry, nz / rz, Math.cos(a) * q * rx + p1, Math.sin(a) * q * rz));
      }
      for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
        const a = ids[j * (seg + 1) + i], b = a + 1, c = a + seg + 1, d = c + 1;
        if (half > 0) { this.tri(a, d, c); if (j) this.tri(a, b, d); } else { this.tri(a, c, d); if (j) this.tri(a, d, b); }
      }
    }
    for (let i = 0; i < leaves; i++) {
      const s = rnd() * 1.75 - 0.75, a = rnd() * Math.PI * 2, c = Math.sqrt(Math.max(0, 1 - s * s)), k = lump(a, Math.asin(s)) * (0.93 + rnd() * 0.08);
      const nx = Math.cos(a) * c, nz = Math.sin(a) * c, f = Math.max(0, Math.min(1, s * 0.5 + 0.45 + rnd() * 0.3 - 0.1));
      this.paint(lo.map((v, q) => (v + (hi[q] - v) * f) * 0.78), LAYER.FLAT, sway * 1.6);
      this.leaf(x + nx * rx * k, y + s * ry * k, z + nz * rz * k, nx, s, nz, leaf * (0.7 + rnd() * 0.6), rnd);
    }
    return this;
  }
  /** One thin leaf lying roughly along the surface normal (nx, ny, nz). */
  leaf(x, y, z, nx, ny, nz, size, rnd) {
    const a = rnd() * Math.PI * 2, tilt = 0.25 + rnd() * 0.5;
    let tx = Math.cos(a), ty = rnd() - 0.5, tz = Math.sin(a);
    const d = tx * nx + ty * ny + tz * nz;
    tx += nx * (tilt - d); ty += ny * (tilt - d); tz += nz * (tilt - d);
    const l = size / (Math.hypot(tx, ty, tz) || 1); tx *= l; ty *= l; tz *= l;
    const bx = (ty * nz - tz * ny) * 0.32, by = (tz * nx - tx * nz) * 0.32, bz = (tx * ny - ty * nx) * 0.32;
    const i = this.vert(x, y, z, nx, ny, nz, 0, 0);
    this.vert(x + tx * 0.5 + bx, y + ty * 0.5 + by, z + tz * 0.5 + bz, nx, ny, nz, 0, 0);
    this.vert(x + tx, y + ty, z + tz, nx, ny, nz, 0, 0);
    this.vert(x + tx * 0.5 - bx, y + ty * 0.5 - by, z + tz * 0.5 - bz, nx, ny, nz, 0, 0);
    this.thin(() => { this.tri(i, i + 1, i + 2); this.tri(i, i + 2, i + 3); });
  }
  /** Finish into one BufferGeometry. */
  build() { return this.geometry(this.buffer(), this.idx.subarray(0, this.ni)); }
  buffer() { return new THREE.InterleavedBuffer(this.v.slice(0, this.n * STRIDE), STRIDE); }
  geometry(buf, index, n = this.n) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(buf, 3, 3));
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(buf, 3, 6));
    g.setAttribute('aSurf', new THREE.InterleavedBufferAttribute(buf, 4, 9));
    g.setAttribute('aTag', new THREE.InterleavedBufferAttribute(buf, 1, 13));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? Uint32Array.from(index) : Uint16Array.from(index), 1));
    return g;
  }
  /**
   * Finish into chunks that share one vertex buffer: one per room and side, outdoors one per square of `size` metres (leaves: twice as wide).
   * [{ geometry, twoSided, space, box, shell, twins }]: the first `shell` indices are the house, the rest is what stands in it. What is seen from
   * several spaces is in the chunk of each; the first `twins` indices of a room are in a chunk of the outdoors, too. Leaves and cloth indoors are one chunk of space null. Undersides lying on the ground are dropped.
   */
  chunks(size) {
    const { v, idx } = this, buf = this.buffer(), parts = new Map(), add = (key, two, space, f, t, twin = false) => {
      let p = parts.get(key);
      if (!p) parts.set(key, p = { two, space, twins: [], shell: [], rest: [], box: new THREE.Box3() });
      (f & STUFF ? p.rest : twin ? p.twins : p.shell).push(idx[t], idx[t + 1], idx[t + 2]);
      for (let q = 0; q < 3; q++) { const i = idx[t + q] * STRIDE; p.box.expandByPoint(point.set(v[i], v[i + 1], v[i + 2])); }
    };
    for (let t = 0; t < this.ni; t += 3) {
      const a = idx[t] * STRIDE, b = idx[t + 1] * STRIDE, c = idx[t + 2] * STRIDE, f = this.flags[t / 3], two = f & TWO_SIDED, w = (two ? 6 : 3) * size;
      if (v[a + 4] < -0.9 && v[a + 1] < 0.05 && v[b + 1] < 0.05 && v[c + 1] < 0.05) continue;
      const one = (s, twin) => {
        if (s < 0) add(-2 - (Math.floor((v[a] + v[b] + v[c]) / w) * 64 + Math.floor((v[a + 2] + v[b + 2] + v[c + 2]) / w)) * 2 - (two ? 1 : 0), two, -1, f, t);
        else if (two) add('cloth', two, null, f, t); else add(s, two, s, f, t, twin);
      }, s = this.spaces[t / 3];
      if (typeof s === 'number') one(s); else if (two) one(Math.max(...s)); else for (const q of s) one(q, s.includes(-1));
    }
    return [...parts.values()].map(p => {
      const geometry = this.geometry(buf, p.twins.concat(p.shell, p.rest));
      geometry.boundingBox = p.box.expandByScalar(0.02); geometry.boundingSphere = p.box.getBoundingSphere(new THREE.Sphere());
      return { geometry, twoSided: !!p.two, space: p.space, box: p.box, shell: p.twins.length + p.shell.length, twins: p.twins.length };
    });
  }
  /** Everything that throws a shadow, over the buffer of another geometry of this builder. */
  casters(geometry) {
    const out = []; for (let t = 0; t < this.ni; t += 3) if (this.flags[t / 3] & CAST) out.push(this.idx[t], this.idx[t + 1], this.idx[t + 2]);
    const g = new THREE.BufferGeometry(); for (const k of ['position', 'aTag']) g.setAttribute(k, geometry.attributes[k]);
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(out), 1)); return g;
  }
}

export function circle(x, y, z, rx, rz, seg) {
  const out = [];
  for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; out.push([x + Math.cos(a) * rx, y, z + Math.sin(a) * rz]); }
  return out;
}
export function roundRect(x, y, z, w, d, r, steps = 3) {
  r = Math.min(r, w / 2, d / 2);                  // or thin things turn inside out at their corners
  const out = [], hw = w / 2 - r, hd = d / 2 - r;
  for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= steps; i++) {
    const a = (a0 + i / steps) * Math.PI / 2;
    out.push([x + sx * hw + Math.cos(a) * r, y, z + sz * hd + Math.sin(a) * r]);
  }
  return out;
}
