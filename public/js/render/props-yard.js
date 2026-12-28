// What stands in the garden besides the hiding places. Same rules as in props.js.
import { LAYER as L } from './world-textures.js';
import { STRIDE, rgb } from './world-geo.js';
import { BULBS } from './world-look.js';
import { pick, sneaker, LOUD, WHITE, INK, CHROME, CARDBOARD } from './props-kit.js';

function tree(g, { rnd }) {
  const bark = pick(rnd, ['#9a5f7a', '#8a567a', '#a5687a']), fruit = rnd() < 0.5, tall = 0.9 + rnd() * 0.25, lean = (rnd() - 0.5) * 0.3;
  g.paint(bark); g.lathe(0, 0, 0, [[0.34, 0], [0.24, 0.12], [0.19, 0.5], [0.165, 1.3], [0.15, 2.1 * tall]], 10);
  if (!g.simple) for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 0.4; g.tube([[Math.cos(a) * 0.12, 0.16, Math.sin(a) * 0.12], [Math.cos(a) * 0.3, 0.04, Math.sin(a) * 0.3], [Math.cos(a) * 0.46, -0.03, Math.sin(a) * 0.46]], [0.09, 0.06, 0.02], 6); }
  const top = 2.05 * tall, clumps = [[lean, top + 1.35, 0, 1.05]];
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + rnd() * 0.7, r = 0.75 + rnd() * 0.3; clumps.push([Math.cos(a) * r + lean, top + 0.62 + rnd() * 0.5, Math.sin(a) * r, 0.68 + rnd() * 0.2]); }
  for (const [x, y, z] of clumps.slice(1, 5)) { g.paint(bark); g.tube([[0, top * 0.82, 0], [x * 0.45, top + 0.1, z * 0.45], [x * 0.85, y - 0.1, z * 0.85]], [0.1, 0.07, 0.04], 6); }
  const greens = pick(rnd, [['#1f7f5a', '#7fe04a'], ['#1c7a70', '#5fe08a'], ['#2f8a45', '#b4ec4a']]);
  for (const [x, y, z, r] of clumps) g.foliage(x, y, z, r, r * 0.76, r, greens, rnd, { leaves: 34, leaf: 0.185, sway: 0.05, seg: 11 });
  if (fruit) for (let i = 0; i < (g.simple ? 6 : 9); i++) { const c = clumps[1 + i % 5], a = rnd() * 6.283; g.paint(pick(rnd, [LOUD.orange, LOUD.pink, LOUD.yellow]), L.FLAT, 0.06); g.ball(c[0] + Math.cos(a) * c[3] * 0.8, c[1] - c[3] * (0.45 + rnd() * 0.15), c[2] + Math.sin(a) * c[3] * 0.8, 0.095, 0.095, 0.095, 6); }
  else if (rnd() < 0.7) {                         // somebody's shoes, up there since last summer
    const c = clumps[1], x = c[0] * 1.1, z = c[2] * 1.1, y = 1.75, color = pick(rnd, [LOUD.red, LOUD.blue, LOUD.pink]);
    for (const s of [-1, 1]) { const Y = y + s * 0.12; g.paint(WHITE); g.tube([[x, c[1] - 0.3, z], [x + s * 0.07, Y + 0.3, z]], 0.008, 3); g.at(x + s * 0.09, Y, z, { rx: -1.0 }, () => sneaker(g, 0, 0, 0, color, 1.05)); }
  }
}
/** A small car, and the baguette it was built to carry. */
function car(g, { rnd, glow, halo }) {
  const c = pick(rnd, [LOUD.pink, LOUD.yellow, LOUD.aqua, LOUD.orange]), body = rgb(c);
  g.paint(INK); g.box(0, 0.24, 0, 1.6, 0.2, 3.5, 0.04);
  g.paint(body); g.loft(0, 0.3, 0, [[0, 1.78, 3.72, 0.22], [0.06, 1.88, 3.84, 0.28], [0.3, 1.9, 3.86, 0.3], [0.3, 1.9, 3.86, 0.3], [0.33, 1.93, 3.88, 0.31], [0.36, 1.9, 3.86, 0.3], [0.44, 1.84, 3.76, 0.32], [0.5, 1.7, 3.6, 0.34]]);
  g.paint(WHITE); g.loft(0, 0.62, 0, [[0, 1.915, 3.875, 0.3], [0.035, 1.915, 3.875, 0.3]], {});
  // cabin: dark glass block, then painted roof and pillars over it
  const cabin = (y, w, d, z, r) => [y, w, d, r, z], levels = [cabin(0.78, 1.6, 2.3, 0.22, 0.28), cabin(1.28, 1.34, 1.72, 0.26, 0.24)];
  const ring = ([y, w, d, r, z], s = 1) => { const p = []; const hw = w / 2 * s - r, hd = d / 2 * s - r; for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 3; i++) { const a = (a0 + i / 3) * Math.PI / 2; p.push([sx * hw + Math.cos(a) * r, y, z + sz * hd + Math.sin(a) * r]); } return p; };
  g.paint('#2a2258'); g.skin(levels.map(l => ring(l)));
  g.paint(WHITE); g.skin([ring([1.26, 1.4, 1.78, 0.25, 0.26]), ring([1.33, 1.42, 1.8, 0.26, 0.26]), ring([1.39, 1.3, 1.66, 0.26, 0.26]), ring([1.41, 1.0, 1.3, 0.24, 0.26])], { capStart: true, capEnd: true });
  g.paint(body); for (const sx of [-1, 1]) for (const [z0, z1] of [[-0.86, -0.54], [0.3, 0.27], [1.3, 1.06]]) g.tube([[sx * 0.77, 0.78, z0], [sx * 0.665, 1.29, z1]], 0.035, 6);
  g.paint('#9f9cff'); for (const s of [-1, 1]) g.quad(...(s > 0 ? [[0.62, 0.85, -0.925], [0.2, 0.85, -0.925], [0.26, 1.22, -0.655], [0.44, 1.22, -0.655]] : [[-0.1, 0.85, -0.925], [-0.3, 0.85, -0.925], [-0.14, 1.22, -0.655], [0.02, 1.22, -0.655]]));
  for (const sx of [-1, 1]) for (const z of [-1.18, 1.18]) {
    g.at(sx * 0.82, 0.32, z, { rz: Math.PI / 2 }, () => { g.paint(INK); g.cyl(0, -0.13, 0, 0.32, 0.32, 0.26, 18); g.paint(WHITE); g.cyl(0, sx > 0 ? -0.155 : 0.125, 0, 0.2, 0.2, 0.03, 16); g.paint(LOUD.yellow); g.cyl(0, sx > 0 ? -0.17 : 0.13, 0, 0.09, 0.09, 0.04, 10); });
    g.paint(body.map(v => v * 0.8)); const arch = []; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; arch.push([sx * 0.94, 0.34 + Math.sin(a) * 0.4, z + Math.cos(a) * 0.4]); } g.tube(arch, 0.045, 6);
  }
  for (const s of [-1, 1]) {
    g.at(s * 0.64, 0.62, -1.88, { rx: -Math.PI / 2 }, () => { g.paint(CHROME); g.cyl(0, 0, 0, 0.17, 0.16, 0.06, 16); }); glow.paint([1.15, 1.0, 0.68]); glow.ball(s * 0.64, 0.62, -1.93, 0.125, 0.125, 0.035, 12);
    glow.paint([0.75, 0.07, 0.05]); glow.ball(s * 0.7, 0.62, 1.9, 0.1, 0.1, 0.04, 10); halo(s * 0.64, 0.62, -1.99, 0.55, [0.12, 0.1, 0.06]);
    g.paint(CHROME); g.box(s * 0.97, 0.62, 0.25, 0.03, 0.03, 0.16, 0.01); g.paint(body); g.at(s * 0.93, 0.86, -0.72, () => g.ball(0, 0, 0, 0.06, 0.055, 0.09, 8));
  }
  g.paint(CHROME); for (const s of [-1, 1]) g.box(0, 0.3, s * 1.93, 1.7, 0.12, 0.09, 0.03); for (let i = 0; i < 3; i++) g.box(0, 0.5 + i * 0.06, -1.94, 0.7, 0.025, 0.02, 0.006); g.paint(WHITE); g.box(0, 0.36, -1.985, 0.4, 0.1, 0.012, 0.004); g.box(0, 0.36, 1.985, 0.4, 0.1, 0.012, 0.004);
  g.paint(INK); for (const z of [-0.25, 0.78]) g.box(0, 1.4, z, 1.16, 0.05, 0.05, 0.01);
  g.at(0, 1.64, 0.2, { ry: 0.05 }, () => {
    g.paint('#e8a457'); g.tube([[0, -0.02, -1.62], [0, 0, -1.45], [0, 0.02, -0.8], [0, 0.03, 0], [0, 0.02, 0.8], [0, 0, 1.45], [0, -0.02, 1.62]], [0.05, 0.16, 0.225, 0.235, 0.225, 0.16, 0.05], 10);
    g.paint('#ffe3b0'); for (let i = -3; i <= 3; i++) g.at(0, 0.2 - Math.abs(i) * 0.008, i * 0.4, { ry: 0.75 }, () => g.ball(0, 0, 0, 0.17, 0.05, 0.05, 8));
    g.paint(LOUD.red); for (const z of [-0.45, 0.58]) { const p = []; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; p.push([Math.cos(a) * 0.25, Math.sin(a) * 0.255 - 0.02, z]); } g.tube([[0.42, -0.2, z], ...p, [-0.42, -0.2, z]], 0.02, 4); }
  });
}
function bench(g) {
  g.paint(LOUD.pink); for (const z of [-0.17, 0, 0.17]) g.box(0, 0.42, z, 1.46, 0.045, 0.145, 0.018); for (const y of [0.62, 0.8]) g.at(0, y, 0.235, { rx: 0.12 }, () => g.box(0, 0, 0, 1.46, 0.13, 0.035, 0.016));
  g.paint(WHITE); for (const s of [-1, 1]) { g.box(s * 0.58, 0, -0.17, 0.06, 0.43, 0.06, 0.012); g.at(s * 0.58, 0, 0.19, { rx: 0.08 }, () => g.box(0, 0, 0, 0.06, 0.92, 0.05, 0.012)); g.box(s * 0.58, 0.37, 0, 0.055, 0.05, 0.42, 0.01); }
}
function rock(g, { rnd }) {
  const lump = (x, z, r, h, c) => { g.paint(c, L.CONCRETE); const p = rnd() * 6, rows = [], first = g.n, moss = rgb('#5fd06a');
    for (let j = 0; j <= 5; j++) { const e = -0.35 + (j / 5) * (Math.PI / 2 + 0.35), ring = []; for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, k = 1 + 0.16 * Math.sin(a * 2 + p) + 0.1 * Math.sin(a * 5 + j * 1.7 + p); ring.push([x + Math.cos(a) * r * Math.max(0.01, Math.cos(e)) * k, Math.sin(e) * h, z + Math.sin(a) * r * Math.max(0.01, Math.cos(e)) * k]); } rows.push(ring); } g.skin(rows);
    for (let i = first; i < g.n; i++) { const v = g.v, o = i * STRIDE, k = Math.max(0, Math.min(1, (v[o + 4] - 0.55) * 2.2 + 0.35 * Math.sin(v[o] * 9 + v[o + 2] * 7))); for (let q = 0; q < 3; q++) v[o + 6 + q] += (moss[q] - v[o + 6 + q]) * k; } };     // mossy tops
  lump(-0.04, 0.03, 0.42, 0.7, '#9a92c4'); lump(0.28, -0.24, 0.2, 0.3, '#b3a6cc'); lump(-0.3, -0.3, 0.15, 0.2, '#837cae');
}
/** A candy cane with a moon on it; world-lamps.js puts the light into the globe, coloured by lampHue. */
function lamp(g, { glow, hue }) {
  g.paint(LOUD.violet); g.lathe(0, 0, 0, [[0.17, 0], [0.17, 0.07], [0.09, 0.13], [0.06, 0.2]], 12);
  for (let i = 0; i < 6; i++) { g.paint(i % 2 ? WHITE : LOUD.pink); g.lathe(0, 0.2 + i * 0.36, 0, [[0.052, 0], [0.052, 0.36]], 8); }
  g.paint(LOUD.violet); g.lathe(0, 2.34, 0, [[0.05, 0], [0.13, 0.05], [0.14, 0.1]], 12, { capEnd: true });
  glow.paint(hue.map(v => Math.max(0, v - 0.28) * 1.5 + 0.06)); glow.ball(0, 2.64, 0, 0.24, 0.24, 0.24, 14); g.paint(LOUD.violet); g.lathe(0, 2.86, 0, [[0.1, 0], [0.05, 0.05], [0.004, 0.08]], 8);
}
/** Parcels. Nobody ordered anything. */
function crate(g, { rnd }) {
  const one = (x, y, z, w, h, ry, tape) => g.at(x, y, z, { ry }, () => {
    g.paint(CARDBOARD); g.box(0, 0, 0, w, h, w, 0.012); g.paint(tape); g.box(0, 0.001, 0, w * 0.16, h + 0.004, w + 0.008, 0); g.paint('#8a4f2a');
    for (const a of [0, Math.PI]) g.at(0, 0, 0, { ry: a }, () => { for (const s of [-1, 1]) { const X = -w * 0.32 + s * 0.055, z = -w / 2 - 0.003; g.box(X, h * 0.62, z, 0.022, h * 0.16, 0.004, 0, 'k'); g.quad([X + 0.04, h * 0.76, z - 0.002], [X - 0.04, h * 0.76, z - 0.002], [X, h * 0.88, z - 0.002], [X, h * 0.88, z - 0.002]); } });       // this way up
  });
  const tape = pick(rnd, [LOUD.pink, LOUD.aqua, LOUD.violet]);
  one(0, 0, 0, 0.86, 0.62, 0.05 - rnd() * 0.1, tape); one(-0.12, 0.62, 0.06, 0.46, 0.3, 0.35 * rnd(), tape);
}
function flowers(g, { rnd }) {
  for (let i = 0; i < (g.simple ? 5 : 6); i++) {
    const a = i * 2.4, r = 0.08 * Math.sqrt(i), x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.2 + rnd() * 0.17, c = pick(rnd, [LOUD.pink, LOUD.yellow, '#ff9ad0', WHITE, LOUD.violet]);
    g.paint('#3fae5a', L.FLAT, 0.02); g.thin(() => g.quad([x - 0.007, 0, z], [x + 0.007, 0, z], [x + 0.015, h, z], [x + 0.005, h, z])); for (let k = 0; k < (g.simple ? 1 : 2); k++) g.leaf(x, h * 0.3, z, Math.cos(a + k * 3), 0.8, Math.sin(a + k * 3), 0.13, rnd);
    g.paint(c, L.FLAT, 0.03); for (let k = 0; k < 5; k++) {               // five flat petals
      const at = (b, r, y) => [x + 0.01 + Math.cos(b) * r, h + y, z + Math.sin(b) * r], b = k / 5 * 6.283, p = [at(b, 0.008, 0), at(b + 0.55, 0.045, 0.012), at(b, 0.07, 0.004), at(b - 0.55, 0.045, 0.012)];
      g.thin(() => g.quad(...p));
    }
    g.paint(c === LOUD.yellow ? LOUD.orange : LOUD.yellow, L.FLAT, 0.03); g.box(x + 0.01, h, z, 0.03, 0.016, 0.03, 0, g.simple ? 'blrfk' : 'b');
  }
}
export const YARD_MODELS = { tree, car, bench, rock, lamp, crate, flowers };
/** Colour of street lamp number i, linear and pale enough to see by. */
export const lampHue = i => rgb(BULBS[i % BULBS.length]).map((v, k) => v * 0.55 + [0.45, 0.36, 0.3][k]);
