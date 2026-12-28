// Procedural surface textures, painted per pixel into one 2D texture array (works without a DOM). All layers are near-white
// "detail" that multiplies the vertex colour, so one material covers every painted, wooden or tiled thing.
import * as THREE from '../../vendor/three.module.min.js';
import { rng } from '../shared/constants.js';

/**
 * STRIPES, STARS and SPRIGS are quiet wallpapers in the tone of the paint, WAINSCOT is two framed panels per metre up to 0.9 m, TILES ceramic
 * floor tiles, MOSAIC small hexagons, WALLTILE subway tiles, PATIO concrete slabs, STONE polished granite for worktops, QUILT stitched
 * diamonds for beds, WICKER basketwork, BATT insulation in a wall.
 */
export const LAYER = {
  FLAT: 0, FLOORBOARDS: 1, TILES: 2, CARPET: 3, CONCRETE: 4, GRASS: 5, PATH: 6, PATIO: 7, SIDING: 8, BRICK: 9, ROOF: 10,
  PLASTER: 11, STRIPES: 12, STARS: 13, SPRIGS: 14, WALLTILE: 15, GRAIN: 16, FABRIC: 17, LEAVES: 18, PLANKS: 19, CRACKS: 20,
  WAINSCOT: 21, MOSAIC: 22, STONE: 23, QUILT: 24, WICKER: 25, BATT: 26,
};
/** Metres covered by one repeat of each layer. */
export const LAYER_SIZE = [1, 2, 1, 1, 2, 4, 2, 2, 1, 1, 1, 2, 1, 1, 1, 1, 1, 0.22, 0.8, 1, 1.4, 1, 0.8, 1, 0.8, 0.4, 0.6];

// ---- tileable noise --------------------------------------------------------------------
const LATTICE = (() => { const r = rng(77), a = new Float32Array(4096); for (let i = 0; i < 4096; i++) a[i] = r(); return a; })();
const hash = (x, y, s) => LATTICE[(x * 73 + y * 1237 + s * 409 + ((x * y) << 2)) & 4095];
/** Value noise over the unit square, repeating, with px * py lattice cells. */
export function noise(u, v, px, py, seed) {
  const x = u * px, y = v * py, x0 = Math.floor(x), y0 = Math.floor(y);
  let fx = x - x0, fy = y - y0;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = ((x0 % px) + px) % px, b = ((y0 % py) + py) % py, a1 = (a + 1) % px, b1 = (b + 1) % py;
  const n0 = hash(a, b, seed) * (1 - fx) + hash(a1, b, seed) * fx, n1 = hash(a, b1, seed) * (1 - fx) + hash(a1, b1, seed) * fx;
  return n0 * (1 - fy) + n1 * fy;
}
const fbm = (u, v, p, seed) => noise(u, v, p, p, seed) * 0.55 + noise(u, v, p * 2, p * 2, seed + 1) * 0.3 + noise(u, v, p * 4, p * 4, seed + 2) * 0.15;
/** Cellular noise: [distance to nearest point, distance to the cell border, cell random]. */
function cells(u, v, p, seed, out) {
  const x = u * p, y = v * p, x0 = Math.floor(x), y0 = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = (x0 + i + p) % p, cy = (y0 + j + p) % p;
    const dx = x0 + i + 0.15 + 0.7 * hash(cx, cy, seed) - x, dy = y0 + j + 0.15 + 0.7 * hash(cx, cy, seed + 5) - y, d = Math.sqrt(dx * dx + dy * dy);
    if (d < d1) { d2 = d1; d1 = d; id = hash(cx, cy, seed + 9); } else if (d < d2) d2 = d;
  }
  out[0] = d1; out[1] = d2 - d1; out[2] = id;
}
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const frac = x => x - Math.floor(x);
/** 1 inside, falling to 0 within `w` of the border of the unit cell coordinate f. */
const seam = (f, w) => step(0, w, Math.min(f, 1 - f));

// ---- painters: (u, v, out) -> out = sRGB 0..1 ------------------------------------------
const C = [0, 0, 0];
const grey = (o, k) => { o[0] = o[1] = o[2] = k; };
const tint = (o, r, g, b, k) => { o[0] = r * k; o[1] = g * k; o[2] = b * k; };
/** Horizontal boards: rows with staggered joints (0 = they run through), each with its own tone and stretched grain. gap = how dark the joints are. */
function boards(u, v, rows, joints, seed, o, gap = 0.45) {
  const y = v * rows, r = Math.floor(y), x = u * joints + hash(r, 3, seed), b = joints ? ((Math.floor(x) % joints) + joints) % joints : 0;
  const tone = hash(r, b, seed + 1), g = noise(u, v, 6, rows * 6, seed + 2) * 0.6 + noise(u, v, 24, rows * 12, seed + 3) * 0.4;
  const k = (0.84 + tone * 0.13 + (g - 0.5) * 0.13) * (1 - gap + gap * seam(frac(y), 0.06)) * (joints ? 1 - gap * 0.7 + gap * 0.7 * seam(frac(x), 0.012) : 1);
  tint(o, 1.03, 1 - tone * 0.03, 0.97 - tone * 0.06, k);
}
/** Two tones: k = 1 keeps the paint, 0 multiplies it by the second tone c. */
const duo = (o, c, k, shade = 1) => { for (let i = 0; i < 3; i++) o[i] = (c[i] + (1 - c[i]) * k) * shade; };
const PAINT = [];
PAINT[LAYER.FLAT] = (u, v, o) => grey(o, 0.97 + 0.03 * noise(u, v, 16, 16, 1));
PAINT[LAYER.FLOORBOARDS] = (u, v, o) => boards(u, v, 16, 2, 11, o, 0.34);
PAINT[LAYER.TILES] = (u, v, o) => {         // three ceramic tiles a metre, each a touch lighter or darker, pale grout
  const x = u * 3, y = v * 3, s = Math.min(seam(frac(x), 0.03), seam(frac(y), 0.03)), t = hash(Math.floor(x), Math.floor(y), 21), k = 0.9 + t * 0.06 + 0.05 * (fbm(u, v, 6, 22) - 0.5);
  tint(o, 1, 0.995, 0.985, k * s + 0.72 * (1 - s));
};
PAINT[LAYER.CARPET] = (u, v, o) => grey(o, 0.8 + 0.16 * noise(u, v, 64, 64, 31) + 0.06 * noise(u, v, 5, 5, 32));      // short pile
PAINT[LAYER.CONCRETE] = (u, v, o) => grey(o, 0.82 + 0.13 * fbm(u, v, 8, 41) + 0.05 * noise(u, v, 80, 80, 42));
PAINT[LAYER.GRASS] = (u, v, o) => {         // mown in stripes two metres wide, as every proper garden is
  const patch = fbm(u, v, 5, 51), blade = noise(u, v, 128, 48, 53) * 0.55 + noise(u, v, 48, 128, 54) * 0.45, mown = step(0, 0.012, u) * step(0.512, 0.5, u) * 0.07;
  tint(o, 0.8 + patch * 0.16 + mown * 0.3, 1, 0.7 + 0.1 * blade, 0.66 + patch * 0.16 + mown + (blade - 0.5) * 0.36);
};
PAINT[LAYER.PATH] = (u, v, o) => {          // concrete slabs of half a metre, soil in the joints; bluish, because the ground shader adds the warmth
  const x = u * 4, y = v * 4, s = Math.min(seam(frac(x), 0.05), seam(frac(y), 0.05)), t = hash(Math.floor(x), Math.floor(y), 61), g = fbm(u, v, 16, 62), grit = noise(u, v, 100, 100, 63);
  const k = s * (0.86 + t * 0.09 + (g - 0.5) * 0.12 + (grit - 0.5) * 0.05) + (1 - s) * (0.42 + g * 0.16);
  tint(o, 0.88 + 0.06 * (1 - s), 0.94, 1 - 0.18 * (1 - s), k);
};
PAINT[LAYER.PATIO] = (u, v, o) => {         // concrete slabs, 50 cm
  const x = u * 4, y = v * 4, s = Math.min(seam(frac(x), 0.03), seam(frac(y), 0.03)), t = hash(Math.floor(x), Math.floor(y), 71);
  tint(o, 1, 0.99 - t * 0.02, 0.98 - t * 0.04, (0.84 + t * 0.09 + 0.1 * (fbm(u, v, 10, 72) - 0.5) + 0.04 * noise(u, v, 90, 90, 73)) * (0.6 + 0.4 * s));
};
PAINT[LAYER.SIDING] = (u, v, o) => {        // lapped boards: each throws a thin shadow on the one below
  const f = frac(v * 5); grey(o, (0.93 + 0.06 * (1 - f) + 0.012 * noise(u, v, 3, 60, 81)) * (1 - 0.34 * step(0.86, 0.97, f)));
};
PAINT[LAYER.BRICK] = (u, v, o) => {
  const y = v * 12, row = Math.floor(y), x = u * 4 + (row & 1) * 0.5, col = ((Math.floor(x) % 4) + 4) % 4, s = Math.min(seam(frac(x), 0.08), seam(frac(y), 0.2)), t = hash(row, col, 91);
  tint(o, 1, 0.97 - t * 0.06, 0.95 - t * 0.08, (0.78 + t * 0.16 + (noise(u, v, 40, 40, 92) - 0.5) * 0.1) * s + 0.92 * (1 - s));
};
PAINT[LAYER.ROOF] = (u, v, o) => {          // asphalt shingles: tabs of slightly different greys, grit, a shadow under every row
  const row = Math.floor(v * 4), x = u * 4 + (row & 1) * 0.5 + (row & 2) * 0.125, col = ((Math.floor(x) % 4) + 4) % 4, f = frac(v * 4), t = hash(row, col, 101);
  grey(o, (0.76 + t * 0.2 + (noise(u, v, 110, 110, 102) - 0.5) * 0.14) * (1 - 0.42 * step(0.86, 0.98, f)) * (0.72 + 0.28 * seam(frac(x), 0.035)));
};
PAINT[LAYER.PLASTER] = (u, v, o) => grey(o, 0.955 + 0.03 * fbm(u, v, 8, 111) + 0.012 * noise(u, v, 100, 100, 112));
PAINT[LAYER.STRIPES] = (u, v, o) => {       // two stripes in every 20 cm
  const f = frac(u * 5), a = step(0, 0.05, f) * step(0.5, 0.45, f), line = step(0.68, 0.7, f) * step(0.82, 0.8, f); grey(o, 0.98 - 0.075 * a - 0.035 * line);
};
PAINT[LAYER.STARS] = (u, v, o) => {         // small five-pointed stars for a child's room
  const y = v * 4, row = Math.floor(y), x = u * 4 + (row & 1) * 0.5, col = Math.floor(x) & 3, dx = frac(x) - 0.5, dy = frac(y) - 0.5, big = 0.17 + 0.07 * hash(col, row, 131), a = Math.atan2(dx, dy) + hash(col, row, 132) * 0.7;
  const q = Math.abs(frac(a / 1.2566) - 0.5) * 2, r = Math.hypot(dx, dy) / big, edge = 0.46 + 0.54 * q ** 1.6;
  grey(o, 0.86 + 0.13 * step(edge + 0.09, edge - 0.09, r));
};
PAINT[LAYER.SPRIGS] = (u, v, o) => {        // a twig with two leaves and a flower, over and over
  const y = v * 6, row = Math.floor(y), x = u * 6 + (row & 1) * 0.5, m = row & 1 ? -1 : 1, X = (frac(x) - 0.5) * m, Y = frac(y) - 0.5;
  const stem = step(0.03, 0.012, Math.abs(X - 0.07 * Math.sin(Y * 6))) * step(0.27, 0.23, Math.abs(Y)), leaf = (cx, cy, t) => { const c = Math.cos(t), s = Math.sin(t), p = (X - cx) * c + (Y - cy) * s, q = (Y - cy) * c - (X - cx) * s; return step(1.2, 0.8, (p / 0.12) ** 2 + (q / 0.05) ** 2); };
  const green = Math.max(stem, leaf(0.09, 0.02, 0.6), leaf(-0.1, -0.1, 2.5)), bud = step(0.075, 0.055, Math.hypot(X - 0.04, Y - 0.26));
  tint(o, 1 - 0.13 * green, 1 - 0.07 * green - 0.11 * bud, 1 - 0.13 * green - 0.1 * bud, 0.98);
};
PAINT[LAYER.WALLTILE] = (u, v, o) => {      // subway tile, 20 x 10 cm, half a tile apart, a soft light on each
  const y = v * 10, row = Math.floor(y), x = u * 5 + (row & 1) * 0.5, fx = frac(x), fy = frac(y), s = Math.min(seam(fx, 0.03), seam(fy, 0.06)), t = hash(Math.floor(x) % 5, row, 151);
  grey(o, (0.93 + t * 0.03 + 0.04 * step(0.5, 0.95, fy)) * s + 0.74 * (1 - s));
};
PAINT[LAYER.GRAIN] = (u, v, o) => {
  const w = noise(u, v, 4, 2, 161) * 0.09, g = noise(frac(u + w), v, 22, 3, 162) * 0.6 + noise(u, v, 80, 6, 163) * 0.4;
  tint(o, 1.02, 0.99, 0.95, 0.83 + 0.17 * g);
};
PAINT[LAYER.FABRIC] = (u, v, o) => {
  const x = u * 24, y = v * 24, over = (Math.floor(x) + Math.floor(y)) & 1, f = over ? frac(x) : frac(y);
  grey(o, 0.86 + 0.1 * Math.sin(f * Math.PI) - 0.04 * noise(u, v, 30, 30, 171));
};
PAINT[LAYER.LEAVES] = (u, v, o) => {          // overlapping pointed leaves, the topmost one wins
  const P = 6, x = u * P, y = v * P, x0 = Math.floor(x), y0 = Math.floor(y);
  let top = -1, k = 0.42;
  for (let q = 0; q < 2; q++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = (x0 + i + P) % P, cy = (y0 + j + P) % P, s = 181 + q * 11, order = hash(cx, cy, s);
    if (order <= top) continue;
    const dx = x - x0 - i - hash(cx, cy, s + 1), dy = y - y0 - j - hash(cx, cy, s + 2), a = hash(cx, cy, s + 3) * 6.283, c = Math.cos(a), n = Math.sin(a);
    const l = dx * c + dy * n, w = Math.abs(dy * c - dx * n), t = (l + 0.75) / 1.5;
    if (t <= 0 || t >= 1 || w > 0.36 * Math.sin(t * Math.PI) ** 0.8 * (1.25 - t * 0.5)) continue;
    top = order; k = 0.58 + order * 0.22 + t * 0.2 - (w < 0.022 ? 0.09 : 0) + (dy * c - dx * n > 0 ? 0.05 : 0);
  }
  tint(o, 0.96, 1, 0.86, k);
};
PAINT[LAYER.PLANKS] = (u, v, o) => boards(v, u, 8, 0, 191, o, 0.3);
PAINT[LAYER.CRACKS] = (u, v, o) => {          // a few jagged cracks with hairline branches, and chipped plaster along them
  const wu = frac(u + 0.09 * (noise(u, v, 6, 6, 201) - 0.5) + 0.03 * noise(u, v, 24, 24, 206)), wv = frac(v + 0.09 * (noise(u, v, 6, 6, 202) - 0.5) + 0.03 * noise(u, v, 24, 24, 207));
  cells(wu, wv, 2, 203, C); const main = C[1] * (0.6 + noise(u, v, 5, 5, 208));
  let k = 0.2 + 0.8 * step(0.003, 0.022, main);
  cells(wv, wu, 5, 204, C); if (C[2] > 0.62) k *= 0.55 + 0.45 * step(0, 0.02, C[1]);
  const chip = noise(u, v, 9, 9, 205) * 0.6 + noise(u, v, 22, 22, 209) * 0.4 - main * 1.6, bare = step(0.52, 0.55, chip), rim = bare * (1 - step(0.55, 0.6, chip));
  tint(o, 1 - bare * 0.12, 1 - bare * 0.2, 1 - bare * 0.3, k * (1 - rim * 0.3));
};
PAINT[LAYER.WAINSCOT] = (u, v, o) => {       // framed panels: bevel dark above and on one side, light on the others
  const x = Math.abs(frac(u * 2) - 0.5), y = v, inX = 0.36 - x, d = Math.min(inX * 0.5, y - 0.23, 0.79 - y), top = 0.79 - y < Math.min(inX * 0.5, y - 0.23) + 1e-6, rim = step(-0.004, 0.002, d) * step(0.028, 0.02, d);
  grey(o, 0.965 + rim * (top ? -0.2 : y - 0.23 < inX * 0.5 ? 0.035 : -0.1) + 0.01 * noise(u, v, 40, 8, 211));
};
PAINT[LAYER.MOSAIC] = (u, v, o) => {         // hexagons, 10 cm across
  const x = u * 8, y = v * 8; let best = 9, next = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const r = Math.floor(y) + j, c = Math.floor(x) + i, dx = c + 0.5 + ((r % 2 + 2) % 2) * 0.5 - x, dy = r + 0.5 - y, d = Math.hypot(dx, dy);
    if (d < best) { next = best; best = d; id = hash((c % 8 + 8) % 8, (r % 8 + 8) % 8, 221); } else if (d < next) next = d;
  }
  const s = step(0.03, 0.12, next - best); grey(o, (0.91 + id * 0.07) * s + 0.66 * (1 - s));
};
PAINT[LAYER.STONE] = (u, v, o) => {          // speckled granite
  const a = noise(u, v, 60, 60, 231), b = noise(u, v, 34, 34, 232), c = noise(u, v, 90, 90, 233); grey(o, Math.min(1, 0.8 + 0.12 * (b - 0.5) - 0.3 * step(0.72, 0.86, a) + 0.24 * step(0.76, 0.88, c)));
};
PAINT[LAYER.QUILT] = (u, v, o) => {          // puffed diamonds between two sets of seams
  const a = frac(u * 4 + v * 4), b = frac(u * 4 - v * 4), s = Math.min(a, 1 - a, b, 1 - b); grey(o, 0.84 + 0.14 * step(0, 0.3, s) - 0.03 * noise(u, v, 60, 60, 241));
};
PAINT[LAYER.WICKER] = (u, v, o) => {         // over one, under one
  const x = u * 8, y = v * 12, over = (Math.floor(x) + Math.floor(y)) & 1, h = Math.sin(frac(y) * Math.PI), w = Math.sin(frac(x) * Math.PI);
  grey(o, 0.66 + (over ? 0.28 * h * (0.55 + 0.45 * w) : 0.2 * h * (1 - 0.6 * w)) + 0.08 * hash(Math.floor(x) & 7, Math.floor(y) % 12, 251));
};
PAINT[LAYER.BATT] = (u, v, o) => { const f = fbm(u, v, 6, 261) * 0.6 + noise(u, v, 40, 14, 262) * 0.4; tint(o, 1, 0.94 + 0.06 * f, 0.92 + 0.08 * f, 0.66 + 0.36 * f); };

const pixelCache = new Map();
/** Paints all layers once per size, as a generator that pauses after every layer. createSurfaceTexture finds the result in the cache. */
export function* paintSurfaces(size) {
  if (pixelCache.has(size)) return;
  const data = new Uint8Array(size * size * 4 * PAINT.length);
  const o = [0, 0, 0];
  let i = 0;
  for (const paint of PAINT) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      paint((x + 0.5) / size, (y + 0.5) / size, o);
      data[i++] = Math.max(0, Math.min(255, o[0] * 255)); data[i++] = Math.max(0, Math.min(255, o[1] * 255)); data[i++] = Math.max(0, Math.min(255, o[2] * 255));
      data[i++] = 255;
    }
    yield;
  }
  pixelCache.set(size, data);
}

/** Texture array for the surface shader. Pixels are cached per size, the GPU texture belongs to the caller. */
export function createSurfaceTexture(size, anisotropy) {
  for (const _ of paintSurfaces(size));
  const t = new THREE.DataArrayTexture(pixelCache.get(size), size, size, PAINT.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.anisotropy = anisotropy; t.needsUpdate = true;
  return t;
}

/** Soft round falloff used by glows. */
export function createGlowTexture() {
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.min(1, Math.hypot(x - 31.5, y - 31.5) / 31.5), k = (1 - r) ** 2.6 * 255, i = (y * n + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = d[i + 3] = k;
  }
  const t = new THREE.DataTexture(d, n, n);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** Slopes of small waves (red = along x, green = along y, 0.5 = level), tiling. */
export function createRippleTexture() {
  const n = 64, d = new Uint8Array(n * n * 4), h = (x, y) => fbm(frac(x / n), frac(y / n), 4, 221);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set([128 + 900 * (h(x - 1, y) - h(x + 1, y)), 128 + 900 * (h(x, y - 1) - h(x, y + 1)), 0, 255].map(v => Math.max(0, Math.min(255, v))), (y * n + x) * 4);
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = t.needsUpdate = true;
  return t;
}
