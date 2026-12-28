// Procedural surface textures, painted per pixel into one 2D texture array (works without a DOM). Most layers are
// near-white "detail" that multiplies the vertex colour, so one material covers every painted, wooden or tiled thing. The loud
// ones have two tones: white leaves the paint as it is, the second tone shifts it to a darker, warmer or colder neighbour.
import * as THREE from '../../vendor/three.module.min.js';
import { rng } from '../shared/constants.js';

export const LAYER = {
  FLAT: 0, FLOORBOARDS: 1, TILES: 2, CARPET: 3, CONCRETE: 4, GRASS: 5, PATH: 6, PATIO: 7, SIDING: 8, BRICK: 9, ROOF: 10,
  PLASTER: 11, STRIPES: 12, BLOBS: 13, WAVES: 14, WALLTILE: 15, GRAIN: 16, FABRIC: 17, LEAVES: 18, PLANKS: 19, CRACKS: 20,
};
/** Metres covered by one repeat of each layer. */
export const LAYER_SIZE = [1, 2, 1, 2, 2, 4, 2, 2, 1, 1, 1, 2, 1, 2, 1.8, 1, 1, 0.4, 0.8, 1, 1.4];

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
/** Horizontal boards: rows with staggered joints, each with its own tone and stretched grain. */
function boards(u, v, rows, joints, seed, o) {
  const y = v * rows, r = Math.floor(y), x = u * joints + hash(r, 3, seed), b = ((Math.floor(x) % joints) + joints) % joints;
  const tone = hash(r, b, seed + 1), g = noise(u, v, 6, rows * 8, seed + 2) * 0.6 + noise(u, v, 24, rows * 16, seed + 3) * 0.4;
  const k = (0.8 + tone * 0.16 + (g - 0.5) * 0.16) * (0.55 + 0.45 * seam(frac(y), 0.05)) * (0.7 + 0.3 * seam(frac(x), 0.012));
  tint(o, 1.03, 1 - tone * 0.03, 0.97 - tone * 0.06, k);
}
/** Two tones: k = 1 keeps the paint, 0 multiplies it by the second tone c. */
const duo = (o, c, k, shade = 1) => { for (let i = 0; i < 3; i++) o[i] = (c[i] + (1 - c[i]) * k) * shade; };
const PAINT = [];
PAINT[LAYER.FLAT] = (u, v, o) => grey(o, 0.97 + 0.03 * noise(u, v, 16, 16, 1));
PAINT[LAYER.FLOORBOARDS] = (u, v, o) => boards(u, v, 10, 2, 11, o);
PAINT[LAYER.TILES] = (u, v, o) => {         // checkerboard, high gloss: a soft studio light painted on every tile
  const x = u * 2, y = v * 2, fx = frac(x), fy = frac(y), s = Math.min(seam(fx, 0.022), seam(fy, 0.022)), shine = 0.93 + 0.07 * step(0.75, 0.15, Math.hypot(fx - 0.28, fy - 0.72));
  if ((Math.floor(x) + Math.floor(y)) & 1) tint(o, 1, 1, 1, shine * (0.72 + 0.28 * s)); else tint(o, 0.36, 0.25, 0.62, (shine + (shine - 0.93) * 2) * (0.72 + 0.28 * s));
};
PAINT[LAYER.CARPET] = (u, v, o) => {        // shag with fat worms of a second tone
  const w = noise(u, v, 4, 4, 33) + 0.35 * noise(u, v, 9, 9, 34), worm = step(0.075, 0.05, Math.abs(w - 0.66));
  duo(o, [0.8, 0.72, 0.9], 1 - worm, 0.82 + 0.13 * noise(u, v, 90, 90, 31) + 0.05 * noise(u, v, 12, 12, 32));
};
PAINT[LAYER.CONCRETE] = (u, v, o) => { cells(u, v, 3, 44, C); grey(o, (0.8 + 0.14 * fbm(u, v, 8, 41) + 0.05 * noise(u, v, 80, 80, 42)) * (0.86 + 0.14 * step(0, 0.02, C[1]))); };
PAINT[LAYER.GRASS] = (u, v, o) => {         // mown in stripes two metres wide, as every proper garden is
  const patch = fbm(u, v, 5, 51), blade = noise(u, v, 128, 48, 53) * 0.55 + noise(u, v, 48, 128, 54) * 0.45, mown = step(0, 0.012, u) * step(0.512, 0.5, u) * 0.17;
  tint(o, 0.8 + patch * 0.2 + mown * 0.3, 1, 0.66 + 0.1 * blade, 0.63 + patch * 0.16 + mown + (blade - 0.5) * 0.36);
};
PAINT[LAYER.PATH] = (u, v, o) => {
  cells(u, v, 7, 61, C);
  const slab = step(0.04, 0.12, C[1]), g = fbm(u, v, 16, 62), grit = noise(u, v, 100, 100, 63);
  const stone = 0.74 + C[2] * 0.2 + (g - 0.5) * 0.14, dirt = 0.4 + g * 0.16 + grit * 0.1;
  tint(o, 1, 0.95 + 0.03 * slab, 0.84 + 0.13 * slab, dirt * (1 - slab) + stone * slab);
};
PAINT[LAYER.PATIO] = (u, v, o) => {         // terrazzo: chips of three colours in slabs of one metre
  const s = Math.min(seam(frac(u * 2), 0.012), seam(frac(v * 2), 0.012));
  o[0] = o[1] = o[2] = 0.95 - 0.03 * noise(u, v, 20, 20, 72);
  for (const [p, seed, size] of [[7, 73, 0.3], [13, 74, 0.27]]) {
    cells(frac(u + 0.03 * noise(u, v, 16, 16, 75)), frac(v + 0.03 * noise(u, v, 16, 16, 76)), p, seed, C);
    if (C[2] > 0.72) continue;
    const c = C[2] < 0.24 ? [1, 0.42, 0.62] : C[2] < 0.48 ? [0.28, 0.75, 0.76] : [0.45, 0.32, 0.72], k = step(size + 0.03, size - 0.03, C[0] + 0.1 * noise(u, v, 40, 40, 77));
    for (let i = 0; i < 3; i++) o[i] += (c[i] - o[i]) * k;
  }
  for (let i = 0; i < 3; i++) o[i] *= 0.62 + 0.38 * s;
};
PAINT[LAYER.SIDING] = (u, v, o) => {
  const y = v * 5, f = frac(y), k = 0.88 + 0.12 * f;
  duo(o, [0.55, 0.42, 0.66], step(0, 0.13, f), k);
};
PAINT[LAYER.BRICK] = (u, v, o) => {
  const row = Math.floor(v * 6), x = u * 3 + (row & 1) * 0.5, col = ((Math.floor(x) % 3) + 3) % 3, s = Math.min(seam(frac(x), 0.035), seam(frac(v * 6), 0.08));
  grey(o, (0.72 + hash(row, col, 91) * 0.24 + (noise(u, v, 40, 40, 92) - 0.5) * 0.1) * s + 0.6 * (1 - s));
};
PAINT[LAYER.ROOF] = (u, v, o) => {          // glazed scales, a few of them in the second tone
  const row = Math.floor(v * 4), x = u * 4 + (row & 1) * 0.5, col = ((Math.floor(x) % 4) + 4) % 4, f = frac(v * 4), c = frac(x) - 0.5, t = hash(row, col, 101);
  const lip = f - 0.62 + 2 * c * c, k = 0.84 + t * 0.1 + 0.1 * step(0.36, 0.05, Math.hypot(c + 0.12, f - 0.66));
  duo(o, [0.5, 0.36, 0.62], step(-0.46, -0.34, lip) * (t > 0.8 ? 0.55 : 1), Math.min(1, k) * (0.85 + 0.15 * seam(frac(x), 0.05)));
};
PAINT[LAYER.PLASTER] = (u, v, o) => grey(o, 0.92 + 0.07 * fbm(u, v, 8, 111));
PAINT[LAYER.STRIPES] = (u, v, o) => {       // two fat stripes per metre
  const f = frac(u * 2); duo(o, [0.93, 0.66, 0.8], step(0, 0.02, f) * step(0.52, 0.5, f), 0.97);
};
PAINT[LAYER.BLOBS] = (u, v, o) => {         // big lava-lamp blobs with a hole here and there
  cells(frac(u + 0.16 * noise(u, v, 4, 4, 131)), frac(v + 0.16 * noise(u, v, 4, 4, 132)), 3, 135, C);
  const r = 0.2 + C[2] * 0.2, k = step(r + 0.02, r - 0.02, C[0]) * (C[2] > 0.82 ? step(0.1, 0.14, C[0]) : 1);
  duo(o, [0.9, 0.72, 0.9], 1 - k, 0.97);
};
PAINT[LAYER.WAVES] = (u, v, o) => {         // seventies waves: two tones and a thin light line between them
  const f = frac(u * 2 + 0.17 * Math.sin(v * Math.PI * 2)), a = step(0, 0.025, f) * step(0.5, 0.475, f), line = step(0.6, 0.625, f) * step(0.72, 0.695, f);
  duo(o, [0.97, 0.74, 0.62], Math.max(a, line * 0.8), 0.97);
};
PAINT[LAYER.WALLTILE] = (u, v, o) => {      // stacked glossy tiles, each a little different, some quite different
  const x = u * 5, y = v * 5, fx = frac(x), fy = frac(y), s = Math.min(seam(fx, 0.05), seam(fy, 0.05)), t = hash(Math.floor(x), Math.floor(y), 151), k = 0.88 + t * 0.06 + 0.06 * step(0.6, 0.1, Math.hypot(fx - 0.3, fy - 0.72));
  duo(o, [0.72, 0.62, 0.95], t > 0.78 ? 0.35 : 1, k * s + 0.98 * (1 - s));
};
PAINT[LAYER.GRAIN] = (u, v, o) => {
  const w = noise(u, v, 4, 2, 161) * 0.09, g = noise(frac(u + w), v, 26, 3, 162) * 0.6 + noise(u, v, 90, 6, 163) * 0.4;
  tint(o, 1.02, 0.99, 0.95, 0.78 + 0.22 * g);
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
PAINT[LAYER.PLANKS] = (u, v, o) => boards(v, u, 5, 1, 191, o);
PAINT[LAYER.CRACKS] = (u, v, o) => {          // a few jagged cracks with hairline branches, and chipped plaster along them
  const wu = frac(u + 0.09 * (noise(u, v, 6, 6, 201) - 0.5) + 0.03 * noise(u, v, 24, 24, 206)), wv = frac(v + 0.09 * (noise(u, v, 6, 6, 202) - 0.5) + 0.03 * noise(u, v, 24, 24, 207));
  cells(wu, wv, 2, 203, C); const main = C[1] * (0.6 + noise(u, v, 5, 5, 208));
  let k = 0.2 + 0.8 * step(0.003, 0.022, main);
  cells(wv, wu, 5, 204, C); if (C[2] > 0.62) k *= 0.55 + 0.45 * step(0, 0.02, C[1]);
  const chip = noise(u, v, 9, 9, 205) * 0.6 + noise(u, v, 22, 22, 209) * 0.4 - main * 1.6, bare = step(0.52, 0.55, chip), rim = bare * (1 - step(0.55, 0.6, chip));
  tint(o, 1 - bare * 0.2, 1 - bare * 0.36, 1 - bare * 0.42, k * (1 - rim * 0.3));
};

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
