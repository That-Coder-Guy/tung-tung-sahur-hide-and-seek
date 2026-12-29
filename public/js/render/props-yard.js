// What stands in the garden besides the hiding places. Same rules as in props.js.
import { LAYER as L } from './world-textures.js';
import { STRIDE, rgb } from './world-geo.js';
import { BULBS, WOOD, METAL, CERAMIC, CLOTH, RUBBER, TERRACOTTA, SOIL, PAPER } from './world-look.js';
import { pick, DEEP, well, rear, lump, garment, sheet } from './props-kit.js';
import { shoeBench } from './props-home.js';

function tree(g, { rnd }) {
  const bark = pick(rnd, ['#6f5644', '#7a6350', '#5f4c3f']), apples = rnd() < 0.25, tall = 0.9 + rnd() * 0.25, lean = (rnd() - 0.5) * 0.3, S = g.simple;
  g.paint(bark, L.GRAIN); g.lathe(0, 0, 0, [[0.33, 0], [0.24, 0.12], [0.19, 0.5], [0.165, 1.3], [0.15, 2.1 * tall]], 10);
  if (!S) for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 0.4; g.tube([[Math.cos(a) * 0.12, 0.16, Math.sin(a) * 0.12], [Math.cos(a) * 0.3, 0.04, Math.sin(a) * 0.3], [Math.cos(a) * 0.46, -0.03, Math.sin(a) * 0.46]], [0.09, 0.06, 0.02], 6); }
  const top = 2.05 * tall, clumps = [[lean, top + 1.35, 0, 1.05]];
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + rnd() * 0.7, r = 0.75 + rnd() * 0.3; clumps.push([Math.cos(a) * r + lean, top + 0.62 + rnd() * 0.5, Math.sin(a) * r, 0.68 + rnd() * 0.2]); }
  for (const [x, y, z] of clumps.slice(1, 5)) { g.paint(bark, L.GRAIN); g.tube([[0, top * 0.82, 0], [x * 0.45, top + 0.1, z * 0.45], [x * 0.85, y - 0.1, z * 0.85]], [0.1, 0.07, 0.04], S ? 4 : 6); }
  const greens = pick(rnd, [['#2c4f2e', '#6f9a4a'], ['#2a4a38', '#5f8f58'], ['#3a5630', '#8aa84e'], ['#4f4a26', '#a89a48']]);
  for (const [x, y, z, r] of clumps) g.foliage(x, y, z, r, r * 0.76, r, greens, rnd, { leaves: 34, leaf: 0.185, sway: 0.05, seg: 11 });
  if (apples) for (let i = 0; i < (S ? 4 : 9); i++) { const c = clumps[1 + i % 5], a = rnd() * 6.283; g.paint('#a63a30', L.FLAT, 0.06); g.ball(c[0] + Math.cos(a) * c[3] * 0.8, c[1] - c[3] * (0.45 + rnd() * 0.15), c[2] + Math.sin(a) * c[3] * 0.8, 0.033, 0.033, 0.033, 6); }
  else if (rnd() < 0.3) g.at(0, 1.62, 0, { ry: rnd() * 6 }, () => {          // nesting box
    g.paint(WOOD.painted, L.GRAIN); g.box(0, 0, -0.24, 0.17, 0.22, 0.15, 0); g.paint('#8f3b30', L.GRAIN); g.at(0, 0.22, -0.25, { rx: 0.25 }, () => g.box(0, 0, 0, 0.22, 0.02, 0.22, 0)); g.paint('#1d1a1c'); g.at(0, 0.13, -0.316, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.026, 0.026, 0.003, 8)); });
}
/** A family saloon that has seen a few winters. */
function car(g, { rnd, glow, halo, part, loot, bare }) {
  const c = rgb(pick(rnd, ['#7d2a26', '#2f4a6b', '#a7acb0', '#3f5a48', '#d9d6cd', '#5b6f85'])), dark = '#1f2126', glass = '#2b3846', S = g.simple;
  g.paint(dark); g.box(0, 0.2, 0, 1.56, 0.16, 3.5, 0, 't');
  // body: cross-sections from the nose to the tail, [z, half width, height of the bonnet, of its edge, bottom]
  const cut = [[-1.93, 0.74, 0.58, 0.52, 0.36], [-1.88, 0.83, 0.66, 0.6, 0.28], [-1.6, 0.9, 0.74, 0.69, 0.24], [-0.88, 0.93, 0.83, 0.78, 0.24], [0.3, 0.94, 0.86, 0.81, 0.24], [1.22, 0.93, 0.89, 0.83, 0.24], [1.72, 0.89, 0.88, 0.81, 0.26], [1.88, 0.84, 0.82, 0.74, 0.3], [1.93, 0.77, 0.74, 0.66, 0.38]];
  const ring = ([z, w, top, edge, low]) => { const half = [[w * 0.93, low], [w * 0.985, low + 0.1], [w, 0.56 * edge + 0.44 * low + 0.06], [w * 0.975, edge], [w * 0.88, top], [w * 0.45, top + 0.02]]; return [...half, ...half.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => [x, y, z]); };
  g.paint(c); g.skin(cut.map(ring), { capStart: true, capEnd: true, flip: true });
  // the boot: a lid with a gap round it; searched, it is up and somebody's holiday is in the way
  const lid = (z, y) => [[0.7, y, z], [-0.7, y, z]], deck = [lid(1.4, 0.912), lid(1.7, 0.905), lid(1.885, 0.838), lid(1.945, 0.7)];
  part({ at: [0, 0.905, 1.4], turn: [-1.12, 0, 0.02] }, g => {
    g.paint(c.map(v => v * 0.35)); for (const s of [-1, 1]) deck.slice(1).forEach(([, ], i) => { const [y0, z0] = [deck[i][0][1], deck[i][0][2]], [y1, z1] = [deck[i + 1][0][1], deck[i + 1][0][2]], a = s * 0.7, b = s * 0.712, q = [[a, y0 + 0.002, z0], [b, y0 + 0.002, z0], [b, y1 + 0.002, z1], [a, y1 + 0.002, z1]]; if (s > 0) q.reverse(); g.quad(...q); });
    g.paint(c); for (let i = 0; i < 3; i++) g.quad(deck[i + 1][0], deck[i][0], deck[i][1], deck[i + 1][1]); g.paint(METAL.chrome); g.box(0, 0.79, 1.925, 0.16, 0.022, 0.02, 0, 'f');
  }, g => { g.paint('#3a3d42'); for (let i = 0; i < 3; i++) g.quad(...[deck[i + 1][1], deck[i][1], deck[i][0], deck[i + 1][0]].map(([x, y, z]) => [x * 0.98, y - 0.03, z - 0.01])); g.paint(CERAMIC); g.box(0, 0.85, 1.75, 0.3, 0.02, 0.05, 0); });
  bare(g => {
    g.paint('#121316'); g.quad([0.68, 0.915, 1.42], [-0.68, 0.915, 1.42], [-0.68, 0.911, 1.72], [0.68, 0.911, 1.72]); g.quad([0.68, 0.911, 1.72], [-0.68, 0.911, 1.72], [-0.68, 0.72, 1.952], [0.68, 0.72, 1.952]);
  }); bare(g => {
    g.paint('#7b4e35'); g.at(-0.32, 0.8, 1.64, { ry: 0.2, rz: 0.1 }, () => { g.box(0, 0, 0, 0.52, 0.3, 0.26, 0.02); g.paint(METAL.brass); g.box(0, 0.12, 0.135, 0.1, 0.05, 0.014, 0); }); g.paint(RUBBER); g.at(0.36, 0.84, 1.62, { rx: 0.35 }, () => g.lathe(0, 0, 0, [[0.14, 0], [0.24, 0.02], [0.25, 0.09], [0.16, 0.12], [0.13, 0.08]], 14, { capEnd: true })); lump(g, 0.05, 0.94, 1.7, 0.4, 0.2, 0.26, '#d9493c', 0.4, L.QUILT); g.paint('#f7c62f'); g.box(0.1, 0.9, 1.5, 0.07, 0.34, 0.07, 0);
  }, [0, 0.72, 1.6]);
  loot({ at: [0.45, 0, 2.3], from: [0, 0.9, 1.6], ry: 0.5, hop: 0.4, late: 0.3 }, g => garment(g, CLOTH.sky, { r: 0.6 })); loot({ at: [-0.4, 0, 2.28], from: [0, 0.9, 1.6], ry: 0.3, hop: 0.5, late: 0.45 }, g => { g.paint('#d9493c'); g.ball(0, 0.12, 0, 0.12, 0.12, 0.12, 9); g.paint(PAPER); g.at(0, 0.12, 0, { rz: 0.5 }, () => g.lathe(0, 0, 0, [[0.1205, -0.015], [0.1215, 0], [0.1205, 0.015]], 12)); });
  // cabin: glass all round, then roof and pillars
  const box = ([y, w, z0, z1, r]) => { const p = [], hw = w / 2 - r, hd = (z1 - z0) / 2 - r, m = (z0 + z1) / 2; for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 2; i++) { const a = (a0 + i / 2) * Math.PI / 2; p.push([sx * hw + Math.cos(a) * r, y, m + sz * hd + Math.sin(a) * r]); } return p; };
  g.paint(glass); g.skin([box([0.82, 1.62, -0.98, 1.36, 0.12]), box([1.3, 1.24, -0.22, 0.86, 0.12])]);
  g.paint(c); g.skin([box([1.285, 1.29, -0.28, 0.92, 0.13]), box([1.33, 1.3, -0.28, 0.92, 0.13]), box([1.385, 1.18, -0.16, 0.8, 0.14]), box([1.4, 0.9, 0.02, 0.62, 0.14])], { capStart: true, capEnd: true });
  for (const s of [-1, 1]) for (const [z0, z1, r] of [[-0.9, -0.2, 0.032], [0.22, 0.28, 0.034], [1.26, 0.84, 0.045]]) g.tube([[s * 0.785, 0.83, z0], [s * 0.6, 1.31, z1]], r, S ? 4 : 5);
  g.paint('#8fa6b8'); g.quad([0.48, 0.92, -0.845], [0.12, 0.92, -0.845], [0.2, 1.22, -0.355], [0.4, 1.22, -0.355]); g.quad([0.02, 0.92, -0.845], [-0.08, 0.92, -0.845], [0.03, 1.22, -0.355], [0.1, 1.22, -0.355]);          // streaks of light on the windscreen
  for (const s of [-1, 1]) {
    for (const z of [-1.2, 1.18]) g.at(s * 0.79, 0.32, z, { rz: -s * Math.PI / 2 }, () => {                                  // wheel, looking up the axle outwards
      g.paint('#141518'); g.cyl(0, 0.118, 0, 0.385, 0.385, 0.02, 16); g.paint(RUBBER); g.lathe(0, 0, 0, [[0.27, 0], [0.31, 0.03], [0.32, 0.12], [0.3, 0.165], [0.22, 0.17], [0.21, 0.15]], 18, { capEnd: true });
      g.paint(METAL.steel); g.lathe(0, 0.15, 0, [[0.205, 0], [0.19, 0.018], [0.08, 0.008], [0.06, 0.022], [0.002, 0.024]], 14); if (!S) { g.paint('#3a3d42'); for (let i = 0; i < 5; i++) g.at(0, 0.163, 0, { ry: i * 1.2566 }, () => g.box(0.125, 0, 0, 0.055, 0.004, 0.036, 0, 'b')); }
    });
    g.paint(c.map(v => v * 0.35)); for (const [z, h] of [[-0.82, 0.48], [0.25, 0.5], [1.0, 0.42]]) g.box(s * 0.942, 0.3, z, 0.008, h, 0.012, 0, 'tb'); g.box(s * 0.938, 0.27, 0.1, 0.014, 0.05, 1.8, 0);          // door gaps, sill
    g.paint(METAL.chrome); for (const z of [0.1, 0.86]) g.box(s * 0.95, 0.69, z, 0.022, 0.026, 0.13, 0); g.paint(c); g.box(s * 0.89, 0.86, -0.72, 0.13, 0.09, 0.075, 0.016); g.paint('#b9cbd6'); g.box(s * 0.89, 0.875, -0.681, 0.1, 0.06, 0.002, 0, 'f');
    g.paint(METAL.chrome); g.at(s * 0.62, 0.545, -1.905, { ry: s * 0.12 }, () => g.box(0, 0, 0, 0.34, 0.14, 0.05, 0)); glow.paint([1.15, 1.0, 0.72]); glow.at(s * 0.62, 0.56, -1.933, { ry: s * 0.12 }, () => glow.box(0, 0, 0, 0.29, 0.11, 0.012, 0, 'k'));
    glow.paint([0.55, 0.045, 0.035]); glow.at(s * 0.64, 0.6, 1.915, { ry: s * -0.1 }, () => glow.box(0, 0, 0, 0.27, 0.13, 0.03, 0, 'f')); glow.paint([0.7, 0.36, 0.08]); glow.at(s * 0.79, 0.45, -1.88, { ry: s * 0.4 }, () => glow.box(0, 0, 0, 0.09, 0.05, 0.02, 0, 'k')); halo(s * 0.62, 0.6, -2.0, 0.6, [0.11, 0.095, 0.06]);
  }
  g.paint(dark); g.box(0, 0.5, -1.925, 0.8, 0.15, 0.03, 0); g.paint(METAL.chrome); for (let i = 0; i < 3; i++) g.box(0, 0.525 + i * 0.045, -1.945, 0.78, 0.012, 0.012, 0, 'k');
  g.paint(METAL.steel); for (const s of [-1, 1]) g.box(0, 0.33, s * 1.94, 1.62, 0.12, 0.09, 0.025); g.paint(CERAMIC); for (const s of [-1, 1]) { g.box(0, s < 0 ? 0.335 : 0.54, s * (s < 0 ? 1.99 : 1.935), 0.36, 0.11, 0.014, 0); } g.paint(dark); g.box(-0.45, 0.27, 1.92, 0.06, 0.06, 0.14, 0);
}
function bench(g, o) {
  if (o.room && o.room !== 'shed') return shoeBench(g, o);
  const w = '#a67c50'; g.paint(w, L.GRAIN); for (const z of [-0.18, -0.06, 0.06]) g.box(0, 0.42, z, 1.42, 0.03, 0.1, 0); for (const y of [0.55, 0.67, 0.79]) g.at(0, y, 0.165 + (y - 0.5) * 0.18, { rx: 0.18 }, () => g.box(0, 0, 0, 1.42, 0.09, 0.025, 0));
  g.paint(METAL.iron); for (const s of [-1, 1]) { const x = s * 0.6; g.tube([[x, 0, -0.22], [x, 0.2, -0.17], [x, 0.4, -0.2]], 0.02, 5); g.tube([[x, 0, 0.23], [x, 0.4, 0.13], [x, 0.9, 0.24]], 0.02, 5); g.tube([[x, 0.4, -0.2], [x, 0.405, 0.13]], 0.018, 4); g.tube([[x, 0.4, -0.2], [x, 0.6, -0.2], [x, 0.63, -0.14], [x, 0.63, 0.16]], 0.017, 5); }
}
function rock(g, { rnd }) {
  const lump = (x, z, r, h, c) => { g.paint(c, L.CONCRETE); const p = rnd() * 6, rows = [], first = g.n, moss = rgb('#6d8a55');
    for (let j = 0; j <= 5; j++) { const e = -0.35 + (j / 5) * (Math.PI / 2 + 0.35), ring = []; for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, k = 1 + 0.16 * Math.sin(a * 2 + p) + 0.1 * Math.sin(a * 5 + j * 1.7 + p); ring.push([x + Math.cos(a) * r * Math.max(0.01, Math.cos(e)) * k, Math.sin(e) * h, z + Math.sin(a) * r * Math.max(0.01, Math.cos(e)) * k]); } rows.push(ring); } g.skin(rows);
    for (let i = first; i < g.n; i++) { const v = g.v, o = i * STRIDE, k = Math.max(0, Math.min(1, (v[o + 4] - 0.6) * 1.6 + 0.35 * Math.sin(v[o] * 9 + v[o + 2] * 7))) * 0.7; for (let q = 0; q < 3; q++) v[o + 6 + q] += (moss[q] - v[o + 6 + q]) * k; } };     // mossy tops
  lump(-0.04, 0.03, 0.42, 0.7, '#8d8a85'); lump(0.28, -0.24, 0.2, 0.3, '#a19d96'); lump(-0.3, -0.3, 0.15, 0.2, '#75736f');
}
/** Garden lantern on a slim iron post, 2.1 m; world-lamps.js puts the light into it (at LANTERN_Y), coloured by lampHue. */
export const LANTERN_Y = 1.87;
function lamp(g, { glow, hue }) {
  const c = METAL.iron, y = 1.72; g.paint(c); g.lathe(0, 0, 0, [[0.1, 0], [0.1, 0.03], [0.055, 0.06], [0.045, 0.2], [0.028, 0.25]], 10); g.lathe(0, 0.25, 0, [[0.026, 0], [0.022, y - 0.35]], 8); g.lathe(0, y - 0.1, 0, [[0.022, 0], [0.045, 0.02], [0.027, 0.045], [0.09, 0.085], [0.09, 0.1]], 8, { capEnd: true });
  const sq = (r, y) => [[r, y, r], [-r, y, r], [-r, y, -r], [r, y, -r]]; glow.paint(hue.map(v => v * 1.0)); glow.skin([sq(0.062, y + 0.01), sq(0.1, y + 0.25)]);
  g.paint(c); for (const [x, z] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) g.tube([[x * 0.066, y, z * 0.066], [x * 0.106, y + 0.26, z * 0.106]], 0.009, 4); g.skin([sq(0.127, y + 0.245), sq(0.127, y + 0.26), sq(0.127, y + 0.26), sq(0.038, y + 0.34), sq(0.038, y + 0.34), sq(0.034, y + 0.36)], { capStart: true, capEnd: true }); g.ball(0, y + 0.38, 0, 0.022, 0.026, 0.022, 6);
}
/** Slatted wooden crates in the garden, removal boxes and a toolbox in the shed. */
function crate(g, { rnd, room, part, loot, shut, bare }) {
  if (room) {
    const one = (x, y, z, w, h, d, ry) => g.at(x, y, z, { ry }, () => { g.paint('#b98f5e'); g.box(0, 0, 0, w, h, d, 0); g.paint('#d9c39a'); g.box(0, 0.001, 0, w * 0.14, h + 0.003, d + 0.006, 0, 'blr'); g.paint(PAPER); g.box(-w * 0.27, h * 0.55, -d / 2 - 0.002, w * 0.26, h * 0.24, 0.002, 0, 'kbtlr'); });
    one(0, 0, 0.02, 0.86, 0.5, 0.8, 0.05 - rnd() * 0.1); const ry = 0.35 * rnd(); one(-0.14, 0.5, 0.06, 0.52, 0.36, 0.5, ry);
    bare(g => g.at(-0.14, 0.86, 0.06, { ry }, () => { g.paint('#d8b684'); for (const s of [-1, 1]) { g.at(s * 0.26, 0, 0, { rz: s * (s > 0 ? -0.75 : -0.35) }, () => g.box(s * 0.13, 0, 0, 0.26, 0.012, 0.48, 0)); g.at(0, 0, s * 0.25, { rx: s * (s > 0 ? -0.9 : 0.75) }, () => g.box(0, 0, s * 0.12, 0.5, 0.012, 0.24, 0)); } well(g, 0, 0.004, 0, 0.49, 0.47, '#2a1c12'); lump(g, -0.08, 0.03, 0.04, 0.32, 0.16, 0.3, PAPER, 0.4, L.FLAT); g.paint('#3f7fc4'); g.at(0.12, 0.0, -0.08, { rz: -0.3, rx: 0.2 }, () => g.box(0, 0, 0, 0.14, 0.18, 0.1, 0)); g.paint('#e3b23c'); g.ball(-0.02, 0.1, -0.13, 0.08, 0.08, 0.08, 8); }), [-0.14, 0.84, 0.06]);
    bare(g => { g.paint('#8a6238'); g.at(0.1, 0.18, -0.41, {}, () => { g.quad([0.26, 0, 0], [-0.12, 0.02, 0], [-0.2, 0.24, 0], [0.22, 0.27, 0]); }); g.paint(PAPER); lump(g, 0.12, 0.32, -0.4, 0.3, 0.18, 0.12, PAPER, 0.2, L.FLAT); lump(g, 0.02, 0.27, -0.41, 0.16, 0.12, 0.1, '#e9dcc0', 0.2, L.FLAT); });          // somebody was in a hurry
    const F = [0.28, 0.5, -0.05]; g.at(...F, { ry: 1.3 }, () => {
      g.paint('#a23327'); g.box(0, 0, 0, 0.4, 0.15, 0.2, 0.016);
      part({ at: [0, 0.15, 0.09], by: [0, 0.01, 0], turn: [1.75, 0, 0] }, g => { g.paint(DEEP('#a23327', 0.7)); g.box(0, 0.15, 0, 0.38, 0.03, 0.18, 0); g.paint(METAL.steel); g.tube([[-0.12, 0.17, 0], [-0.1, 0.24, 0], [0.1, 0.24, 0], [0.12, 0.17, 0]], 0.011, 4); });
      bare(g => { well(g, 0, 0.152, 0, 0.36, 0.17); g.paint(METAL.steel); g.at(-0.05, 0.15, 0, { rz: 0.35 }, () => g.box(0, 0, 0, 0.03, 0.02, 0.15, 0)); g.paint('#e3b23c'); g.at(0.08, 0.13, 0.01, { rz: -0.4 }, () => g.box(0, 0, 0, 0.03, 0.16, 0.03, 0)); g.paint('#a8743f', L.GRAIN); g.at(0.0, 0.14, -0.03, { rz: 1.1 }, () => g.box(0, 0, 0, 0.025, 0.2, 0.025, 0)); });
    });
    for (let i = 0; i < 2; i++) loot({ at: [-0.3 + i * 0.5, 0, -0.68 - i * 0.12], from: [-0.1, 0.8, 0], ry: 0.6 + i * 2, late: 0.3 + i * 0.2 }, g => (i ? lump(g, 0, 0.06, 0, 0.18, 0.12, 0.15, PAPER, 0, L.FLAT) : sheet(g, '#d9c39a', 0.3, 0.3)));
    return;
  }
  const S = g.simple, one = (g, x, y, z, w, h, ry, c, lid) => g.at(x, y, z, { ry }, () => {
    g.paint(DEEP(c, 0.4)); g.box(0, 0.02, 0, w - 0.06, h - 0.04, w - 0.06, 0, 'b'); g.paint(c, L.GRAIN); const n = 4, H = h / n;
    for (let i = 0; i < n; i++) { for (const s of [-1, 1]) { g.box(0, i * H + 0.01, s * (w / 2 - 0.012), w, H - 0.022, 0.024, 0, s > 0 ? 'f' : 'k'); g.box(s * (w / 2 - 0.012), i * H + 0.01, 0, 0.024, H - 0.022, w - 0.04, 0, s > 0 ? 'lfk' : 'rfk'); } }
    for (const a of [-1, 1]) for (const b of [-1, 1]) g.box(a * (w / 2 - 0.045), 0, b * (w / 2 - 0.045), 0.05, h, 0.05, 0, 'b'); lid(w, h, c);
  }), top = (g, w, h, c) => { g.paint(c, L.GRAIN); if (!S) for (let i = 0; i < 5; i++) g.box(0, h - 0.02, (i - 2) * w * 0.192, w - 0.02, 0.018, w * 0.172, 0); else g.box(0, h - 0.02, 0, w - 0.02, 0.018, w - 0.03, 0); };
  const straw = (g, w, h, q) => { well(g, 0, h - 0.045, 0, w - 0.05, w - 0.05, '#2a1c12'); lump(g, -w * 0.14, h - 0.05, 0, w * 0.6, 0.16, w * 0.7, '#e0b95a', 0.3); lump(g, w * 0.2, h - 0.05, -w * 0.12, w * 0.5, 0.14, w * 0.5, '#c99a3c', 0.9); g.paint('#e9c76a'); for (let i = 0; i < (S ? 6 : 12); i++) { const a = i * 2.4; g.at(Math.cos(a) * w * 0.28, h - 0.03, Math.sin(a) * w * 0.28, { rz: Math.cos(a) * -0.8, rx: Math.sin(a) * 0.8 }, () => g.box(0, 0, 0, 0.012, 0.16, 0.004, 0, 'btlr')); } g.paint(q); g.ball(w * 0.08, h + 0.01, w * 0.12, w * 0.12, w * 0.12, w * 0.12, 8); };
  // the lid of the big one has been pushed aside with everything on it
  const tip = { at: [0, 0.55, 0], by: [-0.33, 0.012, 0.13], turn: [0, 0.32, 0.05], loose: 0.6 };
  one(g, 0, 0, 0, 0.84, 0.56, 0.05 - rnd() * 0.1, '#b08a5c', (w, h, c) => { part(tip, g => top(g, w, h, c)); bare(g => straw(g, w, h, '#d9493c'), [0, 0.4, 0]); });
  if (rnd() < 0.5) { const ry = 0.35 * rnd(); part(tip, g => one(g, -0.14, 0.56, 0.08, 0.5, 0.34, ry, '#c39a66', (w, h, c) => top(g, w, h, c))); }
  else { const bag = Array.from({ length: 64 }, rnd); part(tip, g => { let next = 0; const dice = () => bag[next++ % 64]; for (const [x, z, s] of [[-0.18, 0.1, 1], [0.2, -0.1, 0.8]]) { g.paint(TERRACOTTA); g.lathe(x, 0.56, z, [[0.09 * s, 0], [0.13 * s, 0.17 * s], [0.15 * s, 0.17 * s], [0.15 * s, 0.22 * s], [0.12 * s, 0.22 * s], [0.115 * s, 0.18 * s]], 12); g.paint(SOIL); g.cyl(x, 0.56 + 0.16 * s, z, 0.12 * s, 0.12 * s, 0.02, 8); for (let i = 0; i < (S ? 6 : 12); i++) { const a = i * 2.4; g.paint(i % 4 ? ['#3f7a45', '#56904b', '#75a656'][i % 3] : '#c2574a', L.FLAT, 0.012); g.leaf(x, 0.56 + 0.18 * s, z, Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5, 0.2 * s, dice); } } }); }
}
function flowers(g, { rnd }) {
  const kind = pick(rnd, [['#c94f5a', '#d9a441'], ['#f2ede0', '#d9a441'], ['#d9a53a', '#8a5a2c'], ['#8c6fa8', '#e4d28a'], ['#e3a3ad', '#d9a441']]);
  for (let i = 0; i < (g.simple ? 5 : 6); i++) {
    const a = i * 2.4, r = 0.08 * Math.sqrt(i), x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.17 + rnd() * 0.15, c = i % 4 === 3 ? '#f2ede0' : kind[0];
    g.paint('#4f7f45', L.FLAT, 0.02); g.thin(() => g.quad([x - 0.007, 0, z], [x + 0.007, 0, z], [x + 0.015, h, z], [x + 0.005, h, z])); for (let k = 0; k < (g.simple ? 1 : 2); k++) g.leaf(x, h * 0.3, z, Math.cos(a + k * 3), 0.8, Math.sin(a + k * 3), 0.13, rnd);
    g.paint(c, L.FLAT, 0.03); for (let k = 0; k < 5; k++) {               // five flat petals
      const at = (b, r, y) => [x + 0.01 + Math.cos(b) * r, h + y, z + Math.sin(b) * r], b = k / 5 * 6.283, p = [at(b, 0.006, 0), at(b + 0.5, 0.034, 0.012), at(b, 0.052, 0.006), at(b - 0.5, 0.034, 0.012)];
      g.thin(() => g.quad(...p));
    }
    g.paint(kind[1], L.FLAT, 0.03); g.box(x + 0.01, h, z, 0.022, 0.012, 0.022, 0, g.simple ? 'blrfk' : 'b');
  }
}
export const YARD_MODELS = { tree, car, bench, rock, lamp, crate, flowers };
/** Colour of street lamp number i, linear and pale enough to see by. */
export const lampHue = i => rgb(BULBS[i % BULBS.length]).map((v, k) => v * 0.55 + [0.45, 0.36, 0.3][k]);
