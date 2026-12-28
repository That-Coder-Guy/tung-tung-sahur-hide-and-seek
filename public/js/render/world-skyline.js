// What stands on the horizon and minds its own business: a banana for a moon, rounded clouds, and among the hills an espresso
// cup the size of a tower, one enormous sneaker, a rubber duck, a fork in its spaghetti and an egg. Modelled once with Geo, lit
// here once and for all, and returned as plain coloured triangles for either kind of sky.
import * as THREE from '../../vendor/three.module.min.js';
import { WORLD, rng } from '../shared/constants.js';
import { MOON_DIR, MAGENTA_DIR } from './lighting.js';
import { SKY, LOUD } from './world-look.js';
import { Geo, STRIDE, rgb } from './world-geo.js';

const WHITE = '#fff8f2', INK = '#2a1b3d';          // the giants keep their own white and black

const C = WORLD / 2, EAST = Math.atan2(MAGENTA_DIR.z, MAGENTA_DIR.x), step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => a + (b - a) * k;
/** Colour of the sky right above the hills; a = cosine of the angle between the view and the middle of the magenta side. */
export const horizon = (a, k) => { const m = step(-0.1, 0.95, a), t = step(-0.1, 0.95, -a); return SKY.between[k] * (1 - m) * (1 - t) + SKY.magenta[k] * m + SKY.turquoise[k] * t; };
/** The banana hangs lower than the light comes from, so it is actually in view for a player on the ground. */
export const BANANA_DIR = new THREE.Vector3(MOON_DIR.x, 0.3, MOON_DIR.z).normalize();

// ---- the giants: metres, front = -Z = towards the garden, feet on the ground ---------------------
const LIT = 1;                                    // in place of wind sway: shines by itself
function cup(g) {
  g.paint(WHITE); g.lathe(0, 1, 0, [[7, 0], [15, 1.6], [17, 3.2], [16.4, 3.4], [8, 2.6]], 26);
  g.paint('#12d6c4'); g.lathe(0, 2, 0, [[6, 0], [7.4, 1], [10.6, 8], [12, 16], [12.4, 24], [12.1, 24.3], [11.4, 24], [11, 21]], 26);
  g.paint(WHITE); g.lathe(0, 2, 0, [[11.5, 13], [12.15, 15.6], [12.25, 16.4]], 26);
  g.paint('#5a2c22'); g.cyl(0, 22.4, 0, 11.3, 11.3, 0.3, 26); g.paint('#e8a35a'); g.lathe(-1, 22.75, -1, [[7.5, 0], [0.02, 0.05]], 14);
  g.paint('#12d6c4'); const h = []; for (let i = 0; i <= 9; i++) { const a = -1.35 + i / 9 * 2.9; h.push([10.6 + Math.cos(a) * 7.4, 16.4 + Math.sin(a) * 6.4, 0]); } g.tube(h, 1.7, 8);
  g.paint('#ffd873', undefined, LIT);             // people live in it
  const wall = (a, y, r, w, t) => { const c = Math.cos(a), s = Math.sin(a), at = (q, v, R) => [s * R + c * q, v, -c * R + s * q]; g.quad(at(w, y, r + 0.25), at(-w, y, r + 0.25), at(-w, y + t, r + 0.6), at(w, y + t, r + 0.6)); };
  for (const [y, r] of [[8, 10], [12, 11.3], [19.4, 12.4]]) for (let i = -3; i <= 3; i++) if ((i * 7 + Math.round(y)) % 4) wall(i * 0.3, y, r, 0.75, 1.9);
  steam(g, 0, 26, 0);
}
function steam(g, x, y, z) {
  g.paint('#f3c9ff', undefined, 0.35);
  for (const s of [-1, 1]) { const p = []; for (let i = 0; i <= 8; i++) p.push([x + s * 3 + Math.sin(i * 0.95 + s) * 1.7, y + i * 1.75, z]); g.tube(p, p.map((_, i) => 0.25 + 1.05 * Math.sin(Math.min(1, (i + 0.4) / 8.4) * Math.PI)), 6); }
}
function sneaker(g) {
  g.paint(WHITE); g.loft(0, 1, 0, [[0, 45, 15.5, 7], [0.8, 47, 17.5, 8], [3.6, 46.4, 17, 7.8], [4, 45, 15.6, 7]]);
  g.paint('#19d3c2'); g.loft(0, 2.4, 0, [[0, 47.1, 17.8, 8.1], [1, 47.1, 17.8, 8.1]], {});
  const S = [[-21.5, 6, 1.2, 3.4], [-20, 6.6, 3.4, 6.2], [-15, 7, 4.8, 7.6], [-8, 8.2, 6.2, 7.7], [-2, 10.4, 8.4, 6.9], [4, 13.4, 11, 6.3], [9, 15.4, 12.8, 6.1], [18, 15.2, 12.6, 5.9], [21, 12.6, 9.6, 4.8], [22, 9, 5, 3]], n = g.simple ? 9 : 14;
  g.paint('#ff4a3d'); g.at(0, 0, 0, { rz: -Math.PI / 2 }, () => g.skin(S.map(([l, y, h, w]) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; return [-y + Math.cos(a) * h, l, Math.sin(a) * w]; }))));
  g.paint(WHITE); g.ball(-18, 5.6, 0, 6.1, 5, 7.9, 14); g.ball(13.5, 12.5, -5.1, 4.6, 4.6, 1.7, 14); g.paint('#ffd21f'); g.ball(13.5, 12.5, -5.7, 3, 3, 1.7, 12);
  g.paint(INK); g.ball(13.4, 26.8, 0, 6.2, 1.8, 4.3, 14);
  g.paint('#ffd21f'); const rim = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * 6.283; rim.push([13.4 + Math.cos(a) * 6.8, 27.2 + Math.cos(a) * 0.7, Math.sin(a) * 4.8]); } g.tube(rim, 1.1, 6);
  g.paint(WHITE); for (let i = 0; i < 5; i++) { const x = -10 + i * 3.7, y = 14.2 + i * 2.35 + (i > 2 ? (i - 2) * 0.8 : 0); g.tube([[x - 0.6, y - 1.4, -5.4], [x, y + 0.9, -2.4], [x + 0.4, y + 0.9, 2.4]], 0.75, 5); }
}
function duck(g) {
  g.paint('#ffd21f'); g.ball(0, 10, 0, 15, 9.6, 11, 18); g.ball(12.5, 15.5, 0, 6.5, 4.6, 6, 12); g.ball(-6.5, 24.5, 0, 8.6, 8.2, 8, 16);
  g.paint('#ffb400'); g.ball(3.4, 11.5, -9.6, 7.6, 4.6, 2.6, 12);
  g.paint('#ff7a1f'); g.ball(-15.2, 23.6, -0.6, 4.8, 1.5, 4.2, 12); g.ball(-14.6, 21.8, -0.6, 3.6, 1.1, 3.4, 10);
  g.paint(INK); g.tube([[-11.8, 26.6, -6.4], [-10, 25.6, -7.6], [-7.8, 26.2, -8]], 0.55, 5);          // it is asleep
}
function spaghetti(g) {
  g.paint('#ff3d92'); g.lathe(0, 1, 0, [[9, 0], [17, 3], [18.5, 5], [17.6, 5], [8, 3]], 24);
  g.paint('#ffcf5a'); for (let k = 0; k < 6; k++) { const y = 5 + k * 2.5, r = 12.5 - k * 1.25 - (k > 3 ? 1.4 * (k - 3) : 0), p = []; for (let i = 0; i <= 12; i++) { const a = i / 12 * 6.283; p.push([Math.cos(a) * r, y + Math.sin(a * 2 + k) * 0.7, Math.sin(a) * r]); } g.tube(p, 1.75, 6); }
  g.ball(0, 9, 0, 10, 8, 10, 12); g.paint('#c4472f'); g.ball(-6.5, 18.6, -5, 3.2, 3, 3.2, 10); g.ball(6, 15.4, -8, 3, 2.8, 3, 10);
  g.at(0, 16, 0, { rz: -0.13 }, () => { g.paint('#cdd3ff'); g.tube([[0, 0, 0], [0, 7, 0], [0, 16, 0], [0, 31, 0], [0, 33, 0]], [1.2, 1.3, 1.2, 2.2, 1.2], 8); g.box(0, 3, 0, 8, 2.4, 1.2, 0.4); for (const x of [-3.4, -1.1, 1.1, 3.4]) g.box(x, -5, 0, 1.1, 9, 1, 0.3); });
}
function egg(g) {
  g.paint('#ff3d92'); g.lathe(0, 0, 0, [[8, 0], [8.4, 1.2], [3, 3.4], [2.6, 7], [7, 10.5], [9.4, 15], [9.2, 15.4]], 20); g.paint(WHITE); g.lathe(0, 0, 0, [[8.35, 12.2], [9.35, 14.2]], 20);
  g.paint('#ffc49a'); g.lathe(0, 12, 0, [[7.4, 0], [8.8, 4], [8.7, 8], [7.2, 13], [4.4, 16.6], [2, 17.9], [0.02, 18.2]], 20);
}
function banana(g) {
  const p = [], r = [], n = g.simple ? 12 : 20;
  for (let i = 0; i <= n; i++) { const t = i / n, a = -2.62 + t * 2.7; p.push([Math.cos(a) * 15.5 * (1 + 0.12 * t) - 4.5, Math.sin(a) * 15.5 + 10.5, 0]); r.push(0.7 + 4.9 * Math.sin(Math.PI * (0.04 + 0.92 * t)) ** 0.75); }
  g.paint('#ffd21f', undefined, 0.55); g.tube(p, r, 5 + !g.simple);              // five edges, like the real thing
  g.paint('#7a5a1c'); const [a, b] = [p[n], p[n - 1]], e = [a[0] - b[0], a[1] - b[1]], l = Math.hypot(...e); g.tube([a, [a[0] + e[0] / l * 2, a[1] + e[1] / l * 2, 0], [a[0] + e[0] / l * 4.6 - 0.8, a[1] + e[1] / l * 4.6, 0]], [1.05, 0.8, 1.05], 5);
  g.ball(...p[0], 1, 1, 1, 5);
}

/** { pos, col } of the triangles, colours in linear light with the air in between already mixed in. */
export function skyline(seed, simple) {
  const pos = [], col = [], rnd = rng(seed ^ 0x9e37), n = new THREE.Vector3(), half = new THREE.Vector3();
  const put = (p, c) => { pos.push(...p); col.push(...c); };
  const ring = (a, r, x, y) => [C + Math.cos(a) * r - Math.sin(a) * x, y, C + Math.sin(a) * r + Math.cos(a) * x];       // x = along the horizon in metres
  /** What the air does to a colour: more of it low down and far away. */
  const air = (c, a, y, far) => { const k = Math.min(0.92, far + 0.5 * Math.exp(-Math.max(0, y) / 10)); return [0, 1, 2].map(i => mix(c[i], horizon(Math.cos(a - EAST), i) * 0.75, k)); };

  const hill = (r, base, amp, f, color, far) => {
    const N = 64, h = i => base + amp * (Math.sin(i * f + r) * 0.6 + Math.sin(i / N * Math.PI * 6 + 2) * 0.7), w = Math.PI * 2 / N;
    for (let i = 0; i < N; i++) {
      const q = i * w, e = q + w, [y0, y1] = [h(i), h((i + 1) % N)], P = [ring(q, r, 0, -3), ring(e, r, 0, -3), ring(e, r, 0, y1), ring(q, r, 0, y0)], K = [[q, 0], [e, 0], [e, y1], [q, y0]].map(([a, y]) => air(color, a, y, far));
      for (const k of [0, 1, 2, 0, 2, 3]) put(P[k], K[k]);
    }
  };
  hill(106, 7.5, 3, Math.PI * 2 / 64 * 9, [0.075, 0.05, 0.24], 0.32); hill(98, 4.4, 1.6, Math.PI * 2 / 64 * 17, [0.03, 0.09, 0.13], 0.14);

  // clouds: overlapping puffs with a flat bottom, light above and dark below
  const cloud = (a, y, size, k) => {
    const lobes = [[0, 0.35, 1], [-1.05, 0.12, 0.72], [1.1, 0.16, 0.78], [-1.85, 0, 0.45], [1.95, 0, 0.5], [0.45, 0.75, 0.68]].slice(0, k), top = [0.86, 0.5, 0.95], low = [0.2, 0.1, 0.46], N = simple ? 9 : 14;
    lobes.forEach(([lx, ly, lr], i) => {
      const r = lr * size, x = lx * size, Y = y + ly * size, R = 101 - i * 0.25, floor = y - 0.22 * size;
      const at = q => [x + Math.cos(q) * r, Math.max(floor, Y + Math.sin(q) * r)], tone = (Py, k) => { const f = step(-0.5, 1.5, (Py - y) / size) * k; return air([0, 1, 2].map(c => mix(low[c], top[c], f)), a, Py, 0.2); };
      for (let j = 0; j < N; j++) { const [p, q] = [at(j / N * 6.283), at((j + 1) / N * 6.283)]; put(ring(a, R, x - r * 0.25, Y + r * 0.35), tone(Y + r * 0.5, 1.15)); put(ring(a, R, ...p), tone(p[1], 0.8)); put(ring(a, R, ...q), tone(q[1], 0.8)); }
    });
  };
  for (let i = 0; i < 9; i++) cloud(EAST + 0.35 + (i + rnd() * 0.5) / 9 * Math.PI * 2, 24 + rnd() * 16, 4.5 + rnd() * 4, 4 + Math.floor(rnd() * 3));

  const giants = [[cup, 0.06, 84, 1], [sneaker, 1.42, 86, 0.95], [duck, -1.2, 80, 0.95], [spaghetti, 2.35, 88, 1], [egg, -2.3, 82, 0.95]], turn = (Math.floor(rnd() * 5) - 2) * 0.05;
  const bake = (g, a, far) => {
    const P = [0, 1, 2].map(() => new THREE.Vector3());
    for (let t = 0; t < g.ni; t++) {
      if (t % 3 === 0) {                          // what faces away from the whole garden is left out
        P.forEach((p, k) => p.fromArray(g.v, g.idx[t + k] * STRIDE)); half.set(C, 2, C).sub(P[0]).normalize();
        if (P[1].sub(P[0]).cross(P[2].sub(P[0])).normalize().dot(half) < -0.42) { t += 2; continue; }
      }
      const o = g.idx[t] * STRIDE, v = g.v, y = v[o + 1], own = v[o + 12];
      n.set(v[o + 3], v[o + 4], v[o + 5]); half.set(C - v[o], 2 - y, C - v[o + 2]).normalize().add(MOON_DIR).normalize();
      const moon = Math.max(0, n.dot(MOON_DIR)), up = n.y * 0.5 + 0.5, glow = Math.max(0, n.x * MAGENTA_DIR.x + n.z * MAGENTA_DIR.z) ** 2, shine = Math.max(0, n.dot(half)) ** 24 * 0.5;
      const c = [0, 1, 2].map(k => v[o + 6 + k] * (own + (1 - own) * ([0.12, 0.09, 0.26][k] + up * [0.14, 0.13, 0.26][k] + moon * [0.95, 0.86, 0.98][k] + glow * SKY.magenta[k] * 0.5)) + shine * (1 - own));
      put([v[o], y, v[o + 2]], own === LIT ? c : air(c, a, y, far));
    }
  };
  for (const [model, turned, r, s] of giants) { const g = new Geo(4096, simple), a = EAST + turned + turn; g.at(C + Math.cos(a) * r, 0, C + Math.sin(a) * r, { ry: Math.PI / 2 - a, s }, () => model(g)); bake(g, a, 0.12); }
  const g = new Geo(1024, simple), a = Math.atan2(BANANA_DIR.z, BANANA_DIR.x), R = 104;
  g.at(C + BANANA_DIR.x * R, BANANA_DIR.y * R, C + BANANA_DIR.z * R, { ry: Math.PI / 2 - a, rz: 0.35, rx: 0.3 }, () => banana(g)); bake(g, a, 0);
  return { pos, col };
}
