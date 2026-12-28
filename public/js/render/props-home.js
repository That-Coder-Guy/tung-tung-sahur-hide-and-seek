// Furniture: a normal modern home, in loud colours. Same rules as in props.js. No eyes on anything here, those belong to hiding places.
// `colors` = [main, second, third] of the room a thing stands in (world-look.js FURNITURE).
import { LAYER as L } from './world-textures.js';
import { rgb } from './world-geo.js';
import { pick, lavaLamp, rubberDuck, LOUD, WHITE, INK, CHROME } from './props-kit.js';

const LIGHT = c => rgb(c).map(v => Math.min(1, v * 1.15 + 0.05)), DEEP = c => rgb(c).map(v => v * 0.62);

function sofa(g, o) { couch(g, 2.0, 2, o); }
function armchair(g, o) { couch(g, 1.0, 1, o); }
/** Fat and round, like a row of marshmallows. */
function couch(g, w, seats, { rnd, colors }) {
  const c = pick(rnd, colors), rest = colors.filter(q => q !== c), inner = w - 0.42;
  g.paint(INK); for (const x of [-w / 2 + 0.16, w / 2 - 0.16]) for (const z of [-0.32, 0.32]) g.cyl(x, 0, z, 0.035, 0.035, 0.1, 6);
  g.paint(DEEP(c)); g.box(0, 0.08, 0.02, w - 0.08, 0.2, 0.88, 0.06);
  g.paint(c); g.loft(0, 0.14, 0.34, [[0, w - 0.1, 0.22, 0.1], [0.08, w - 0.02, 0.28, 0.13], [0.52, w - 0.02, 0.28, 0.13], [0.63, w - 0.1, 0.2, 0.09], [0.66, w - 0.22, 0.09, 0.04]]);
  for (const s of [-1, 1]) g.loft(s * (w / 2 - 0.12), 0.12, -0.03, [[0, 0.2, 0.86, 0.09], [0.08, 0.24, 0.9, 0.11], [0.36, 0.24, 0.9, 0.11], [0.45, 0.18, 0.82, 0.08], [0.47, 0.08, 0.7, 0.03]]);
  for (let i = 0; i < seats; i++) { const x = (i - (seats - 1) / 2) * inner / seats, W = inner / seats; g.paint(LIGHT(c)); g.loft(x, 0.26, -0.12, [[0, W - 0.06, 0.66, 0.08], [0.06, W - 0.01, 0.72, 0.1], [0.14, W - 0.01, 0.72, 0.1], [0.2, W - 0.1, 0.62, 0.08]]); }
  for (const s of seats === 1 ? [0] : [-1, 1]) g.at(s * inner * 0.36, 0.6, 0.06, { rx: 0.42, rz: (rnd() - 0.5) * 0.5 }, () => { g.paint(s < 0 ? rest[0] : rest.at(-1), pick(rnd, [L.TILES, L.STRIPES, L.BLOBS])); g.ball(0, 0, 0, 0.18, 0.17, 0.07, 10); });
}
function table(g, o) {
  const { rnd, room, glow, halo, outdoor, colors } = o, desk = room === 'study' || room === 'bedroom';
  g.paint(WHITE); g.loft(0, 0.68, 0, [[0, 1.9, 0.9, 0.18], [0.015, 1.96, 0.96, 0.2], [0.055, 1.96, 0.96, 0.2], [0.07, 1.9, 0.9, 0.18]]);
  for (const x of [-0.78, 0.78]) for (const z of [-0.3, 0.3]) { g.paint(colors[(x > 0) ^ (z > 0) ? 0 : 1]); g.cyl(x, 0, z, 0.055, 0.075, 0.69, 10); }
  if (desk) {
    g.paint(colors[0]); g.box(0.6, 0.24, 0.02, 0.46, 0.43, 0.7, 0.03); g.paint(WHITE); for (const y of [0.34, 0.54]) g.box(0.6, y, -0.335, 0.16, 0.025, 0.02, 0.006);
    g.paint(CHROME); g.at(0, 0.752, -0.02, { ry: 0.12 }, () => {      // laptop, still busy
      g.box(0, 0, 0, 0.42, 0.018, 0.28, 0.006); g.paint(INK); g.box(0, 0.018, 0.02, 0.36, 0.003, 0.15, 0, 'b'); g.at(0, 0.018, 0.14, { rx: 0.28 }, () => { g.paint(CHROME); g.box(0, 0, 0.008, 0.42, 0.28, 0.014, 0.006); screen(glow, 0.19, 0.02, 0.26, -0.003, rnd); });
    });
    lavaLamp(g, glow, halo, -0.72, 0.75, 0.2, pick(rnd, [LOUD.pink, LOUD.lime, LOUD.orange]), 1.1); bookStack(g, 0.68, 0.75, 0.18, 4, rnd, colors);
    g.paint(colors[1]); g.cyl(0.36, 0.75, -0.26, 0.04, 0.045, 0.1, 10); g.paint('#5a2c22'); g.cyl(0.36, 0.845, -0.26, 0.036, 0.036, 0.006, 8);
    return;
  }
  // dinner for two: a mountain of spaghetti, with the fork standing in it
  const y = 0.755;
  g.paint(WHITE); g.lathe(0, y, 0, [[0.12, 0], [0.26, 0.02], [0.28, 0.035], [0.24, 0.03], [0.05, 0.015]], 16);
  g.paint('#ffcf5a'); for (let k = 0; k < (g.simple ? 2 : 4); k++) { const r = g.simple ? 0.17 - k * 0.07 : 0.19 - k * 0.045, p = []; for (let i = 0; i <= 8; i++) { const a = i / 8 * 6.283; p.push([Math.cos(a) * r, y + 0.05 + k * (g.simple ? 0.07 : 0.04), Math.sin(a) * r]); } g.tube(p, g.simple ? 0.05 : 0.036, 5); }
  g.ball(0, y + 0.07, 0, 0.14, 0.1, 0.14, 8); g.paint('#d8432f'); g.ball(0, y + 0.17, 0, 0.09, 0.04, 0.09, 8); g.paint('#8a3a24'); g.ball(0.04, y + 0.21, -0.03, 0.045, 0.042, 0.045, 7);
  g.paint(CHROME); g.at(-0.05, y + 0.12, 0.03, { rz: 0.2 }, () => { g.tube([[0, 0, 0], [0, 0.3, 0], [0, 0.38, 0]], [0.008, 0.01, 0.016], 5); });
  for (const s of [-1, 1]) {
    g.paint(colors[s > 0 ? 0 : 2]); g.lathe(s * 0.62, y, -0.05, [[0.07, 0], [0.14, 0.015], [0.15, 0.022], [0.02, 0.012]], 14); g.paint(WHITE); g.cyl(s * 0.62, y + 0.012, 0.24, 0.05, 0.058, 0.075, 10); g.paint('#5a2c22'); g.cyl(s * 0.62, y + 0.08, 0.24, 0.05, 0.05, 0.004, 8);
    if (outdoor) continue;
    g.paint(colors[s > 0 ? 1 : 2]); g.cyl(s * 0.5, 0.42, -0.02, 0.18, 0.18, 0.06, 14); g.paint(WHITE); g.cyl(s * 0.5, 0.02, -0.02, 0.03, 0.03, 0.4, 7); g.cyl(s * 0.5, 0, -0.02, 0.15, 0.13, 0.025, 12);
  }
}
function bookStack(g, x, y, z, n, rnd, colors) {
  for (let i = 0; i < n; i++) { const h = 0.03 + rnd() * 0.025; g.at(x, y, z, { ry: (rnd() - 0.5) * 0.6 }, () => { g.paint([...colors, WHITE][i % 4]); g.box(0, 0, 0, 0.27, h, 0.19, 0.006); }); y += h; }
}
/** Something is on: half-width w, from y0 to y1, facing -Z at z. */
function screen(glow, w, y0, y1, z, rnd) {
  const q = (c, a, b, u, v, k = 0) => { glow.paint(rgb(c).map(n => n * 1.1 + 0.015)); glow.quad([a, u, z - k * 0.0015], [b, u, z - k * 0.0015], [b, v, z - k * 0.0015], [a, v, z - k * 0.0015]); };
  const kind = Math.floor(rnd() * 3), h = y1 - y0, dot = (c, x, y, r, k, ry = r) => { glow.paint(rgb(c).map(n => n * 1.15 + 0.015)); const at = i => [x + Math.cos(i) * r, y + Math.sin(i) * ry, z - k * 0.0015]; for (let i = 0; i < 10; i += 1) glow.tri(...[[x, y, z - k * 0.0015], at((i + 1) / 10 * 6.283), at(i / 10 * 6.283)].map(p => glow.vert(...p, 0, 0, -1, 0, 0))); };
  if (kind === 0) ['#ffd21f', '#19d3c2', '#8fe02a', '#ff3d92', '#ff4a3d', '#3f78ff'].forEach((c, i) => q(c, w - i * w / 3, w - (i + 1) * w / 3, y0, y1));       // test card
  else if (kind === 1) { q('#ff3d92', w, -w, y0, y1); dot('#ffd21f', 0, y0 + h * 0.55, h * 0.34, 1); q('#7a1fd0', w, -w, y0, y0 + h * 0.36, 2); dot('#ffffff', 0, y0 + h * 0.36, h * 0.16, 3, h * 0.09); dot('#ff8a1f', 0, y0 + h * 0.38, h * 0.07, 4, h * 0.05); }   // egg, sunset, nobody knows
  else { q('#1f9fe8', w, -w, y0, y1); dot('#ff8a1f', w * 0.1, y0 + h * 0.52, h * 0.27, 1, h * 0.19); dot('#ff8a1f', -w * 0.42, y0 + h * 0.52, h * 0.1, 1, h * 0.17); q('#ffd98a', w, -w, y0, y0 + h * 0.14, 2); }                                             // the fish channel
}
function counter(g, { rnd, room, colors }) {
  g.paint(INK); g.box(0, 0, 0.03, 0.5, 0.09, 0.42, 0);
  g.paint(colors[0]); g.box(0, 0.08, 0.02, 0.5, 0.76, 0.44, 0.004); g.paint(LIGHT(colors[0])); g.box(0, 0.11, -0.21, 0.46, 0.48, 0.03, 0.01); g.box(0, 0.62, -0.21, 0.46, 0.19, 0.03, 0.01);
  g.paint(LOUD.yellow); g.box(0, 0.7, -0.24, 0.16, 0.025, 0.025, 0.008); g.box(0.17, 0.38, -0.24, 0.025, 0.16, 0.025, 0.008);
  g.paint(WHITE, L.PATIO); g.box(0, 0.84, -0.005, 0.5, 0.06, 0.49, 0.008);
  if (room !== 'kitchen') return;
  const k = rnd(), y = 0.9;
  if (k < 0.2) { g.paint(LOUD.red); g.lathe(0, y, 0.03, [[0.09, 0], [0.1, 0.03], [0.075, 0.13], [0.085, 0.14], [0.1, 0.26], [0.03, 0.29], [0.02, 0.32], [0.002, 0.33]], 8); g.paint(INK); g.tube([[0.09, y + 0.24, 0.03], [0.17, y + 0.22, 0.03], [0.16, y + 0.1, 0.03]], 0.014, 5); }                                                           // moka pot
  else if (k < 0.4) { g.paint('#e8a457'); for (const [x, a] of [[-0.06, 0.12], [0.08, -0.1]]) g.at(x, y + 0.05, 0, { ry: a }, () => { g.ball(0, 0, 0, 0.055, 0.05, 0.21, 9); g.paint('#ffe0a8'); for (const z of [-0.1, 0, 0.1]) g.at(0, 0.045, z, { ry: 0.6 }, () => g.box(0, -0.004, 0, 0.07, 0.008, 0.016, 0, 'b')); g.paint('#e8a457'); }); }      // bread
  else if (k < 0.6) { g.paint(LOUD.aqua); g.lathe(0, y, 0, [[0.06, 0], [0.16, 0.08], [0.17, 0.1], [0.14, 0.08], [0.03, 0.04]], 14); g.paint(LOUD.orange); for (let i = 0; i < 4; i++) g.ball(Math.cos(i * 1.6) * 0.07, y + 0.1, Math.sin(i * 1.6) * 0.07, 0.052, 0.05, 0.052, 8); g.paint(LOUD.yellow); g.tube([[-0.1, y + 0.17, 0.05], [-0.02, y + 0.13, 0], [0.09, y + 0.15, -0.04]], [0.012, 0.03, 0.012], 5); }
  else if (k < 0.72) blender(g, y);
}
/** Blender with something pink in it. */
function blender(g, y) { g.paint(WHITE); g.cyl(0, y, 0, 0.08, 0.07, 0.1, 10); g.paint(LOUD.pink); g.lathe(0, y + 0.1, 0, [[0.055, 0], [0.08, 0.16], [0.01, 0.17]], 10); g.paint('#d9e8ff'); g.lathe(0, y + 0.1, 0, [[0.082, 0.16], [0.09, 0.22]], 10); g.paint(INK); g.cyl(0, y + 0.32, 0, 0.09, 0.07, 0.03, 10); }
function stove(g, { rnd, glow, halo }) {
  g.paint(WHITE); g.box(0, 0.05, 0.02, 0.98, 0.8, 0.45, 0.02); g.paint(INK); g.box(0, 0, 0.03, 0.9, 0.07, 0.38, 0); g.box(0, 0.85, 0.0, 0.98, 0.035, 0.48, 0.012);
  g.paint(INK); g.box(0, 0.13, -0.215, 0.82, 0.48, 0.03, 0.03); g.paint(CHROME); g.box(0, 0.6, -0.245, 0.72, 0.03, 0.03, 0.01);
  glow.paint([1.5, 0.5, 0.1]); glow.quad([0.3, 0.2, -0.2315], [-0.3, 0.2, -0.2315], [-0.3, 0.52, -0.2315], [0.3, 0.52, -0.2315]);
  g.paint('#7a2c10'); g.box(0, 0.28, -0.236, 0.36, 0.1, 0.006, 0, 'k'); g.at(0, 0.38, -0.236, () => g.ball(0, 0, 0, 0.18, 0.06, 0.006, 10));                 // tonight: a loaf
  [LOUD.pink, LOUD.yellow, LOUD.aqua, LOUD.pink].forEach((c, i) => { g.paint(c); g.at(-0.33 + i * 0.22, 0.74, -0.215, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.042, 0.036, 0.035, 10)); });
  for (const x of [-0.25, 0.25]) for (const z of [-0.11, 0.12]) { g.paint('#120a1c'); g.cyl(x, 0.882, z, 0.085, 0.085, 0.014, 12); }
  g.paint(LOUD.yellow); g.cyl(-0.25, 0.9, 0.09, 0.13, 0.135, 0.15, 16); g.lathe(-0.25, 1.05, 0.09, [[0.14, 0], [0.11, 0.03], [0.02, 0.05], [0.025, 0.075], [0.003, 0.085]], 16); g.paint(INK); for (const s of [-1, 1]) g.box(-0.25 + s * 0.15, 0.99, 0.09, 0.05, 0.02, 0.06, 0.006);
  if (rnd() < 0.6) { g.paint(LOUD.pink); g.lathe(0.25, 0.9, -0.08, [[0.09, 0], [0.12, 0.035], [0.11, 0.035], [0.02, 0.012]], 14); g.tube([[0.35, 0.93, -0.12], [0.46, 0.95, -0.2]], 0.014, 5); g.paint('#ffffff'); g.ball(0.25, 0.918, -0.08, 0.075, 0.01, 0.068, 9); g.paint('#ffb400'); g.ball(0.26, 0.93, -0.08, 0.03, 0.016, 0.03, 7); }
  halo(0, 0.37, -0.28, 0.7, [0.16, 0.05, 0.015]);
}
function fridge(g, { rnd, colors }) {
  const c = pick(rnd, [colors[0], colors[1]]);
  g.paint(c); g.loft(0, 0.06, 0.03, [[0, 0.86, 0.82, 0.05], [0.04, 0.92, 0.88, 0.1], [1.72, 0.92, 0.88, 0.12], [1.8, 0.86, 0.82, 0.12], [1.84, 0.7, 0.66, 0.1]]);
  g.paint(INK); g.box(0, 0, 0.03, 0.8, 0.08, 0.76, 0);
  g.paint(LIGHT(c)); for (const [y, h] of [[0.14, 1.05], [1.22, 0.55]]) g.box(0, y, -0.45, 0.87, h, 0.07, 0.05);
  g.paint(CHROME); g.box(-0.34, 0.76, -0.505, 0.04, 0.36, 0.04, 0.014); g.box(-0.34, 1.29, -0.505, 0.04, 0.24, 0.04, 0.014);
  g.at(0.08, 0.86, -0.488, { rz: 0.06 }, () => { g.paint(WHITE); g.box(0, 0, 0, 0.26, 0.2, 0.006, 0, 'k'); g.paint(LOUD.yellow); g.ball(0, 0.1, -0.003, 0.07, 0.06, 0.004, 8); g.paint(INK); g.box(0, 0.02, -0.004, 0.2, 0.008, 0.002, 0, 'k'); });            // a child has drawn an egg
  [LOUD.pink, LOUD.aqua, LOUD.lime, LOUD.orange].forEach((q, i) => { g.paint(q); g.ball([-0.03, 0.19, 0.3, 0.25][i], [1.07, 1.075, 0.7, 1.45][i], -0.49, 0.028, 0.028, 0.014, 7); });
}
function toilet(g) {
  g.paint(WHITE);
  g.loft(0, 0, -0.03, [[0, 0.22, 0.28, 0.1], [0.05, 0.2, 0.26, 0.09], [0.2, 0.22, 0.28, 0.1], [0.33, 0.36, 0.4, 0.17], [0.38, 0.38, 0.42, 0.18]]);
  g.paint(LOUD.pink); g.loft(0, 0.38, -0.03, [[0, 0.38, 0.42, 0.18], [0.03, 0.39, 0.43, 0.185], [0.05, 0.35, 0.39, 0.17]]);
  g.paint(WHITE); g.box(0, 0.36, 0.17, 0.44, 0.36, 0.15, 0.03); g.box(0, 0.71, 0.17, 0.47, 0.045, 0.17, 0.02); g.paint(LOUD.yellow); g.cyl(0, 0.755, 0.17, 0.035, 0.035, 0.015, 10);
}
function sink(g) {
  g.paint(WHITE); g.lathe(0, 0, 0.05, [[0.12, 0], [0.12, 0.03], [0.065, 0.12], [0.06, 0.55], [0.12, 0.68]], 14);
  g.paint(LOUD.aqua); g.loft(0, 0.66, 0, [[0, 0.24, 0.24, 0.1], [0.12, 0.46, 0.44, 0.16], [0.19, 0.49, 0.48, 0.17], [0.19, 0.49, 0.48, 0.17], [0.185, 0.4, 0.36, 0.13], [0.09, 0.26, 0.22, 0.09]], { capStart: true, capEnd: true });
  g.paint(CHROME); g.tube([[0, 0.84, 0.18], [0, 0.98, 0.17], [0, 1.0, 0.12], [0, 0.96, 0.05]], 0.016, 6); g.paint(LOUD.pink); for (const s of [-0.09, 0.09]) g.ball(s, 0.87, 0.18, 0.026, 0.026, 0.026, 6);
  // mirror in the shape of a puddle on the wall behind
  g.at(0, 1.5, 0.235, { rx: -Math.PI / 2 }, () => { g.paint(LOUD.yellow); g.loft(0, 0, 0, [[0, 0.46, 0.62, 0.2], [0.02, 0.46, 0.62, 0.2]], { capEnd: true }); g.paint('#c9ecff'); g.loft(0, 0.02, 0, [[0, 0.38, 0.54, 0.17], [0.002, 0.38, 0.54, 0.17]], { capEnd: true }); });
}
function bookshelf(g, { rnd, glow, halo, colors }) {
  g.paint(pick(rnd, [WHITE, colors[0], colors[1]])); const frame = g.c;
  g.box(0, 0.04, 0.22, 1.44, 1.92, 0.03, 0); for (const s of [-1, 1]) g.box(s * 0.715, 0, 0, 0.07, 1.96, 0.48, 0.02); g.box(0, 1.92, 0, 1.5, 0.07, 0.49, 0.02);
  const shelves = [0.06, 0.44, 0.82, 1.2, 1.57]; for (const y of shelves) g.box(0, y, 0, 1.38, 0.04, 0.44, 0);
  const row = [...colors, WHITE, LOUD.yellow, LOUD.violet]; let lamp = rnd() < 0.5;
  shelves.forEach((y0, k) => {                    // rows of books in runs of one colour, with room for the finer things in life
    const y = y0 + 0.04, max = k === 4 ? 0.29 : 0.31, gap = k === 4 ? -9 : Math.floor(rnd() * 5);
    for (let x = -0.67, n = 0, c = pick(rnd, row); x < 0.6; n++) {
      if (n === gap) { const t = rnd(), X = x + 0.12; if (lamp && k < 4) { lavaLamp(g, glow, halo, X, y, -0.04, pick(rnd, [LOUD.pink, LOUD.lime, LOUD.orange]), 0.62); lamp = false; } else if (t < 0.4) { rubberDuck(g, X, y, -0.03, 0.4); } else if (t < 0.7) { g.paint(LOUD.pink); g.cyl(X, y, 0, 0.06, 0.06, 0.09, 8); g.paint('#3fae5a'); g.ball(X, y + 0.15, 0, 0.055, 0.09, 0.055, 7); g.paint(LOUD.yellow); g.ball(X, y + 0.25, 0, 0.025, 0.02, 0.025, 5); } else { g.paint(LOUD.yellow); g.box(X, y, 0, 0.1, 0.03, 0.1, 0, 'b'); g.lathe(X, y + 0.03, 0, [[0.02, 0], [0.015, 0.08], [0.06, 0.16], [0.055, 0.17]], 8); } x += 0.25; continue; }
      const w = (g.simple ? 0.085 : 0.05) + rnd() * 0.045, h = max * (0.7 + rnd() * 0.28), d = 0.3; if (rnd() < 0.35) c = pick(rnd, row);
      if (x + w > 0.68) break;
      g.paint(rgb(c).map(v => v * (0.72 + rnd() * 0.32))); g.box(x + w / 2, y, 0.03, w - 0.004, h, d, 0, 'bk'); x += w + (rnd() < 0.1 ? 0.06 : 0.002);
    }
  });
  g.paint(frame);
}
function tv(g, { rnd, glow, colors }) {
  g.paint(WHITE); g.loft(0, 0.1, 0.01, [[0, 1.42, 0.4, 0.1], [0.02, 1.48, 0.46, 0.12], [0.32, 1.48, 0.46, 0.12], [0.34, 1.42, 0.4, 0.1]]); g.paint(colors[0]); for (const x of [-0.55, 0.55]) g.cyl(x, 0, 0, 0.07, 0.09, 0.11, 8);
  g.paint(colors[1]); for (const s of [-1, 1]) g.box(s * 0.36, 0.15, -0.222, 0.68, 0.22, 0.016, 0.006);
  g.paint(INK); g.box(0, 0.44, 0.05, 0.5, 0.025, 0.24, 0.01); g.box(0, 0.46, 0.08, 0.12, 0.12, 0.05, 0.01); g.box(0, 0.54, 0.03, 1.36, 0.8, 0.07, 0.03);
  screen(glow, 0.64, 0.59, 1.29, -0.0075, rnd); rubberDuck(g, 0.6, 0.44, -0.06, 0.5);
}
function plant(g, { rnd, colors }) {
  g.paint(pick(rnd, colors)); g.loft(0, 0, 0, [[0, 0.26, 0.26, 0.12], [0.03, 0.32, 0.32, 0.15], [0.22, 0.4, 0.4, 0.19], [0.31, 0.36, 0.36, 0.17], [0.31, 0.3, 0.3, 0.14], [0.27, 0.28, 0.28, 0.13]], { capStart: true });
  g.paint('#5a3b4a'); g.cyl(0, 0.26, 0, 0.15, 0.15, 0.03, 10);
  for (let i = 0; i < 9; i++) {                   // big paddles of leaves
    const a = i * 2.4, up = 0.42 + (i % 3) * 0.17, out = 0.17 - (i % 3) * 0.04 + rnd() * 0.03, c = Math.cos(a), s = Math.sin(a), rows = [], n = g.simple ? 3 : 5;
    for (let k = 0; k <= n; k++) { const t = k / n, r = 0.02 + out * t ** 1.3, y = 0.29 + up * Math.sin(t * 1.9) * 0.98, w = t < 0.3 ? 0.012 : 0.1 * Math.sin(Math.min(1, (t - 0.25) / 0.75) * 2.75) + 0.006; rows.push([[c * r - s * w, y, s * r + c * w], [c * (r - 0.012), y - 0.016, s * (r - 0.012)], [c * r + s * w, y, s * r - c * w]].map(([x, h, z]) => [Math.max(-0.31, Math.min(0.31, x)), h, Math.max(-0.31, Math.min(0.31, z))])); }
    g.paint(['#1fa870', '#3fc85f', '#7ddc3a'][i % 3], L.FLAT, 0.008); g.thin(() => g.skin(rows, { closed: false }));
  }
}
/** A fried egg, a checkerboard or a target. */
function rug(g, { rnd, colors }) {
  const kind = Math.floor(rnd() * 3), blob = (c, rx, rz, y, wob, layer = L.CARPET, x = 0) => {
    g.paint(c, layer); const n = g.simple ? 20 : 32, o = g.vert(x, y, 0, 0, 1, 0, x, 0), first = g.n;
    for (let i = 0; i < n; i++) { const a = i / n * 6.283, k = 1 - wob * (0.5 + 0.5 * Math.sin(a * 3 + 1.2)) - wob * 0.6 * (0.5 + 0.5 * Math.sin(a * 5 + 0.4)), X = x + Math.cos(a) * rx * k, Z = Math.sin(a) * rz * k; g.vert(X, y, Z, 0, 1, 0, X, -Z); }
    for (let i = 0; i < n; i++) g.tri(o, first + (i + 1) % n, first + i);
  };
  if (kind === 0) { blob('#fff4e6', 0.99, 0.74, 0.012, 0.16, L.FABRIC); blob('#ffb81f', 0.34, 0.32, 0.018, 0.02, L.FABRIC, 0.08); blob('#ffd86a', 0.1, 0.07, 0.022, 0, L.FABRIC, -0.03); }
  else if (kind === 1) { g.paint(colors[1], L.FABRIC); g.loft(0, 0, 0, [[0, 1.96, 1.46, 0.22], [0.012, 1.96, 1.46, 0.22]]); g.paint(WHITE, L.TILES); g.box(0, 0.002, 0, 1.76, 0.014, 1.26, 0, 'blrfk'); }
  else [[colors[0], 1], [WHITE, 0.82], [colors[1], 0.62], [WHITE, 0.42], [colors[2], 0.23]].forEach(([c, k], i) => blob(c, 0.98 * k, 0.74 * k, 0.01 + i * 0.003, 0.05, L.FABRIC));
}
export const HOME_MODELS = { sofa, armchair, table, counter, stove, fridge, toilet, sink, bookshelf, tv, plant, rug };
