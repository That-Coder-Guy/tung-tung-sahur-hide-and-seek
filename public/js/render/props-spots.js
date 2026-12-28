// The seven hiding places. Each keeps its shape and size but is somebody: eyes (eyes.js), a mouth where it opens, some have shoes.
// Local space as in props.js: front = -Z, y = 0 on the ground. Nothing else in the house has eyes, that is how players know them.
import { rng } from '../shared/constants.js';
import { LAYER as L } from './world-textures.js';
import { curtain } from './world-house.js';
import { pick, sneaker, grin, moustache, rubberDuck, LOUD, WHITE, INK, CHROME, TONGUE, GUMS } from './props-kit.js';

// ---- a bed that lies there with its tongue out --------------------------------------------------
function bed(g, { tone }) {
  g.paint(tone); g.box(0, 0.12, 0, 1.44, 0.2, 1.92, 0.05);
  for (const x of [-0.62, 0.62]) for (const z of [-0.85, 0.85]) g.cyl(x, 0, z, 0.05, 0.05, 0.14, 8);
  g.loft(0, 0.12, 0.92, [[0, 1.5, 0.14, 0.06], [0.72, 1.5, 0.14, 0.06], [0.84, 1.42, 0.13, 0.06], [0.9, 1.24, 0.1, 0.04]]);
  g.loft(0, 0.12, -0.93, [[0, 1.48, 0.1, 0.045], [0.34, 1.48, 0.1, 0.045], [0.4, 1.4, 0.06, 0.02]]);
  for (const s of [-1, 1]) g.ball(s * 0.33, 0.98, 0.93, 0.25, 0.25, 0.1, 14);
  g.paint(GUMS); g.box(0, 0.3, 0.7, 1.38, 0.38, 0.3, 0.03);                     // the mouth: pillows are its two front teeth
  g.paint('#ff9ab8', L.FABRIC); g.loft(0, 0.3, -0.06, [[0, 1.36, 1.64, 0.1], [0.03, 1.4, 1.68, 0.12], [0.17, 1.4, 1.68, 0.12], [0.21, 1.3, 1.58, 0.12]]);
  g.paint('#ffffff'); for (const s of [-1, 1]) g.at(s * 0.32, 0.47, 0.71, { rx: -0.5, rz: s * -0.03 }, () => g.loft(0, 0, 0, [[0, 0.52, 0.1, 0.045], [0.07, 0.6, 0.19, 0.08], [0.3, 0.6, 0.17, 0.08], [0.37, 0.5, 0.07, 0.03]]));
}
// ---- a gentleman of a wardrobe --------------------------------------------------------------------
function wardrobe(g, { rnd, tone, colors }) {
  g.paint(tone);
  g.box(0, 0.08, 0.45, 1.44, 1.94, 0.06, 0.01);
  for (const s of [-1, 1]) g.box(s * 0.7, 0.08, 0.02, 0.06, 1.94, 0.88, 0.012);
  g.box(0, 0.08, 0.02, 1.4, 0.06, 0.88, 0.012);
  g.loft(0, 1.97, 0.0, [[0, 1.46, 0.94, 0.08], [0.03, 1.5, 0.98, 0.1], [0.09, 1.5, 0.98, 0.1], [0.12, 1.42, 0.9, 0.08]]);
  g.paint(INK); g.box(0, 0.14, 0.4, 1.34, 1.82, 0.02, 0);
  g.paint(CHROME); g.tube([[-0.68, 1.78, 0.02], [0.68, 1.78, 0.02]], 0.015, 6);
  for (let i = 0; i < 6; i += g.simple ? 2 : 1) { // clothes, visible when the doors open
    const x = -0.55 + i * 0.21, h = 0.75 + rnd() * 0.45;
    g.paint(pick(rnd, [...colors, WHITE]), pick(rnd, [L.FABRIC, L.STRIPES])); g.loft(x, 1.72 - h, 0.02, [[0, 0.1, 0.56, 0.04], [h * 0.8, 0.09, 0.5, 0.04], [h, 0.04, 0.2, 0.015]]);
  }
  for (const x of [-0.6, 0.6]) g.box(x, 0, 0.36, 0.09, 0.1, 0.09, 0.01);
  const shoe = pick(rnd, [LOUD.red, LOUD.lime, LOUD.blue]); for (const s of [-1, 1]) sneaker(g, s * 0.36, 0, -0.27, shoe, 0.95, s * -0.12);
  if (rnd() < 0.6) { const hat = -0.32 + rnd() * 0.64; g.at(hat, 2.08, -0.05, { rz: hat * -0.22 }, () => { g.paint(INK); g.lathe(0, 0, 0, [[0.2, 0.01], [0.33, 0], [0.35, 0.03], [0.2, 0.035], [0.2, 0.12], [0.18, 0.22], [0.1, 0.28], [0.01, 0.29]], 18); g.paint(LOUD.pink); g.lathe(0, 0, 0, [[0.206, 0.035], [0.206, 0.085]], 18); }); }
}
// ---- a hippo of a bathtub --------------------------------------------------------------------------
const TUB = '#ff7fb2';
function bathtub(g, { rnd }) {
  g.paint(TUB);
  g.loft(0, 0.09, 0, [[0, 1.5, 0.52, 0.24], [0.08, 1.66, 0.68, 0.32], [0.42, 1.84, 0.84, 0.4], [0.5, 1.94, 0.94, 0.45], [0.54, 1.96, 0.96, 0.46], [0.56, 1.92, 0.92, 0.44], [0.53, 1.8, 0.8, 0.38], [0.2, 1.6, 0.64, 0.3], [0.1, 1.4, 0.5, 0.23]], { capStart: true, capEnd: true });
  for (const x of [0.36, 0.74]) g.ball(x, 0.64, -0.33, 0.17, 0.17, 0.13, 12);
  g.at(0.55, 0.47, -0.449, { rx: -0.2 }, () => { grin(g, 0, 0, 0, 0.66, 0.19, 5, { bend: 0.05 }); g.paint(TUB); });
  g.paint('#7fe6f0'); g.loft(0, 0.36, 0, [[0, 1.68, 0.7, 0.33], [0.001, 1.68, 0.7, 0.33]], { capEnd: true });
  g.paint('#ffffff'); for (let i = 0; i < (g.simple ? 6 : 9); i++) g.ball(-0.62 + rnd() * 0.75, 0.37, (rnd() - 0.5) * 0.42, 0.07 + rnd() * 0.07, 0.05 + rnd() * 0.05, 0.08, 7);
  rubberDuck(g, 0.1, 0.38, 0.12);
  g.paint(LOUD.yellow); for (const x of [-0.62, 0.62]) for (const z of [-0.24, 0.24]) { g.ball(x, 0.05, z, 0.07, 0.055, 0.07, 7); if (z < 0 && !g.simple) for (const k of [-1, 0, 1]) g.ball(x + k * 0.045, 0.028, z - 0.07, 0.024, 0.026, 0.04, 6); }
  g.paint(CHROME); g.tube([[0.9, 0.62, 0.3], [0.9, 0.86, 0.3], [0.84, 0.92, 0.28], [0.72, 0.92, 0.22], [0.68, 0.86, 0.2]], 0.026, 7);
  for (const z of [0.18, 0.42]) g.ball(0.92, 0.7, z, 0.035, 0.035, 0.035, 7);
  // curtain rail, held by two posts at the back
  g.paint(WHITE); g.tube([[-0.97, 2.02, 0.46], [-0.97, 2.02, -0.46], [0.97, 2.02, -0.46], [0.97, 2.02, 0.46]], 0.014, 6);
  for (const s of [-0.97, 0.97]) g.tube([[s, 0.05, 0.46], [s, 2.02, 0.46]], 0.016, 6);
}
// ---- a laundry basket that swallowed a sock ---------------------------------------------------------
const BASKET = '#ffcf1f', BASKET_DARK = '#e39a00';
function laundry(g, { rnd }) {
  g.paint(BASKET); g.loft(0, 0, 0, [[0, 0.7, 0.7, 0.16], [0.03, 0.76, 0.76, 0.18], [0.7, 0.9, 0.9, 0.22], [0.72, 0.95, 0.95, 0.24], [0.79, 0.95, 0.95, 0.24], [0.79, 0.84, 0.84, 0.2], [0.68, 0.82, 0.82, 0.2]], { capStart: false, capEnd: false });
  g.paint(GUMS); g.loft(0, 0.7, 0, [[0, 0.84, 0.84, 0.2], [0.02, 0.84, 0.84, 0.2]], { capEnd: true });
  g.paint(BASKET_DARK); for (const [ry, front] of [[0, 1], [Math.PI / 2, 0], [Math.PI, 0], [-Math.PI / 2, 0]]) g.at(0, 0, 0, { ry }, () => { for (let i = -2; i <= 2; i++) for (const y of front ? [0.12] : [0.14, 0.42]) g.at(i * 0.13, y, -0.392 - y * 0.098, { rx: -0.1 }, () => g.box(0, 0, 0, 0.055, 0.2, 0.012, 0, 'kb')); });
  for (const s of [-1, 1]) { g.paint(BASKET_DARK); g.tube([[s * 0.44, 0.5, -0.12], [s * 0.5, 0.55, -0.08], [s * 0.5, 0.55, 0.08], [s * 0.44, 0.5, 0.12]], 0.022, 6); }
  const sock = pick(rnd, [LOUD.pink, LOUD.blue, LOUD.red]);                     // hangs out like a tongue
  g.thin(() => { g.paint(sock, L.STRIPES); const w = 0.09, x = 0.06; g.skin([[0.74, -0.38], [0.81, -0.46], [0.74, -0.5], [0.5, -0.487], [0.38, -0.475]].map(([y, z], i) => Array.from({ length: 5 }, (_, k) => { const t = k / 4 - 0.5; return [x + t * 2 * w * (i === 4 ? 0.7 : 1), y - (i > 2 ? 0.02 * Math.cos(t * 5) : 0), z - 0.02 * Math.cos(t * 3)]; })), { closed: false, flip: true }); });
  for (let i = 0; i < (g.simple ? 1 : 2); i++) { g.paint(pick(rnd, [LOUD.aqua, WHITE, LOUD.violet]), L.FABRIC); const a = i * 2.4 + 0.6; g.at(Math.cos(a) * 0.36, 0.79, Math.sin(a) * 0.36, { ry: -a, rz: -0.5 }, () => g.ball(0.04, -0.03, 0, 0.13, 0.05, 0.11, 8)); }
}
// ---- a bin on foot -------------------------------------------------------------------------------------
const BIN = '#16b4dc', BIN_LID = '#ff4f9e';
function bin(g) {
  g.paint(BIN); g.loft(0, 0.1, 0, [[0, 0.62, 0.64, 0.08], [0.02, 0.64, 0.66, 0.08], [0.93, 0.84, 0.84, 0.1], [0.94, 0.9, 0.9, 0.1], [1.0, 0.9, 0.9, 0.1], [1.0, 0.82, 0.82, 0.08], [0.7, 0.78, 0.78, 0.08]], { capStart: true, capEnd: true });
  g.at(0, 0.94, -0.436, { rx: -0.1 }, () => grin(g, 0, 0, 0, 0.6, 0.22, 6, { bend: 0.05, lower: true, tooth: 0.36 }));
  g.at(0.17, 0.75, -0.44, { rx: 0.1, rz: 0.2 }, () => { g.paint(TONGUE); g.loft(0, -0.2, 0, [[0, 0.1, 0.02, 0.008], [0.03, 0.15, 0.035, 0.015], [0.2, 0.15, 0.03, 0.012]]); });
  g.paint(INK); for (const s of [-1, 1]) g.at(s * 0.34, 0.12, 0.34, { rz: Math.PI / 2 }, () => g.cyl(0, -0.04, 0, 0.12, 0.12, 0.08, 14)); g.tube([[-0.34, 0.12, 0.34], [0.34, 0.12, 0.34]], 0.02, 6);
  for (const s of [-1, 1]) sneaker(g, s * 0.19, 0, -0.22, LOUD.yellow, 1.1, s * -0.16);
}
// ---- a doghouse, larger than its dog --------------------------------------------------------------------
function doghouse(g) {
  const c = LOUD.red, wall = '#ffd84a';
  g.paint(LOUD.aqua); g.box(0, 0, 0.05, 1.34, 0.09, 1.34, 0.02);
  g.paint(wall, L.SIDING); for (const s of [-1, 1]) g.box(s * 0.6, 0.08, 0.06, 0.06, 0.66, 1.16, 0.01); g.box(0, 0.08, 0.61, 1.2, 0.66, 0.06, 0.01);
  // front wall with an arched hole: left, right, and a gable over the arch
  g.paint(wall); for (const s of [-1, 1]) g.box(s * 0.445, 0.08, -0.5, 0.33, 0.66, 0.07, 0.01);
  const arch = []; for (let i = 0; i <= 8; i++) { const a = Math.PI - i / 8 * Math.PI; arch.push([Math.cos(a) * 0.285, 0.5 + Math.sin(a) * 0.27]); }
  for (const [z, f] of [[-0.535, 1], [-0.465, -1]]) for (let i = 0; i < 8; i++) { const [x0, y0] = arch[i], [x1, y1] = arch[i + 1], q = [[x1, y1, z], [x0, y0, z], [x0, 0.75, z], [x1, 0.75, z]]; if (f < 0) q.reverse(); g.quad(...q); }
  for (let i = 0; i < 8; i++) { const [x0, y0] = arch[i], [x1, y1] = arch[i + 1]; g.quad([x0, y0, -0.535], [x1, y1, -0.535], [x1, y1, -0.465], [x0, y0, -0.465]); }
  for (const [z, f] of [[-0.535, -1], [0.64, 1]]) { const v = [[-0.63 * f, 0.73, z], [0.63 * f, 0.73, z], [0, 1.2, z]]; g.tri(...v.map(p => g.vert(...p, 0, 0, f, p[0], p[1]))); }
  g.paint('#2a1030'); g.box(0, 0.09, 0.05, 1.1, 0.02, 1.0, 0); g.box(0, 0.7, 0.05, 1.1, 0.03, 1.0, 0);
  for (const s of [-1, 1]) g.at(s * 0.37, 0.94, 0, { rz: s * -0.64 }, () => { g.paint(c, L.ROOF); g.box(0, 0, 0, 0.98, 0.07, 1.46, 0.02); });
  g.paint(WHITE); g.box(0, 1.2, 0, 0.12, 0.05, 1.48, 0.02);
  for (const s of [-1, 1]) { g.paint(c); g.ball(s * 0.24, 1.08, -0.62, 0.19, 0.19, 0.11, 12); g.paint('#ffffff'); g.at(s * 0.1, 0.77, -0.545, () => g.loft(0, -0.17, 0, [[0, 0.07, 0.03, 0.012], [0.05, 0.15, 0.045, 0.02], [0.17, 0.17, 0.045, 0.02]])); }       // fangs
  g.paint(INK); g.ball(0, 0.88, -0.56, 0.075, 0.05, 0.04, 9);
  g.paint(LOUD.blue); g.lathe(0.52, 0, -0.62, [[0.11, 0], [0.09, 0.07], [0.075, 0.07], [0.06, 0.03]], 12); g.paint('#a8562f'); g.ball(0.52, 0.045, -0.62, 0.065, 0.03, 0.065, 7);
}
function bush(g, { rnd }) { g.paint('#8a4f74'); for (let i = 0; i < 4; i++) { const a = i * 1.6 + rnd(); g.tube([[Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1], [Math.cos(a) * 0.32, 0.45, Math.sin(a) * 0.32]], 0.03, 5); } }

export const SPOT_MODELS = { bed, wardrobe, bathtub, laundry, bush, bin, doghouse };
/** Colours a kind comes in; the moving parts are tinted with the same one. */
export const SPOT_TONES = { bed: [LOUD.aqua, LOUD.orange, LOUD.violet], wardrobe: ['#19c9ba', '#ff9a2e', '#a05cff', '#ff6a5a'] };

// ---- moving parts, see props.js -------------------------------------------------------------------------
const PLAIN = () => '#ffffff';
export const SPOT_MOVERS = {
  bed: [{                                         // the blanket is its tongue
    at: [0, 0.46, 0.34], tint: PLAIN,
    build(g) {
      g.paint(TONGUE); g.loft(0, -0.12, -0.7, [[0, 1.46, 1.14, 0.16], [0.16, 1.47, 1.18, 0.18], [0.21, 1.36, 1.08, 0.18], [0.215, 0.9, 0.66, 0.14]], { capEnd: true });
      g.paint('#e23a72'); g.loft(0, 0.09, -0.62, [[0, 0.05, 0.86, 0.024], [0.012, 0.03, 0.8, 0.014]]);
      g.paint(TONGUE); g.box(0, 0.0, -0.13, 1.46, 0.1, 0.2, 0.045);
    },
    pose(o, open, shake) { o.rotation.x = open * 0.55 + Math.abs(shake) * 0.07; o.rotation.z = shake * 0.03; o.scale.y = 1 + Math.abs(shake) * 0.35; },
  }],
  wardrobe: [-1, 1].map(s => ({
    at: [s * 0.71, 0.12, -0.44],
    build(g) {
      const x = -s * 0.354; g.paint('#ffffff'); g.box(x, 0, 0, 0.703, 1.84, 0.05, 0.02);
      g.paint([0.84, 0.82, 0.86]); g.box(x, 0.1, -0.02, 0.52, 0.62, 0.035, 0.018); g.at(x, 1.4, -0.02, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.235, 0.235, 0.03, 20));
      g.paint(LOUD.yellow); g.ball(-s * 0.642, 1.12, -0.05, 0.045, 0.05, 0.04, 9);                      // nose and handles in one
      moustache(g, -s * 0.69, 0.98, -0.055, 1.35, -s);
    },
    pose(o, open, shake) { o.rotation.y = s * (-open * 1.85 - Math.abs(shake) * 0.14); },
  })),
  bathtub: [{                                     // drawn back to the wall: anywhere else it hangs between the camera and a brainrot beside the tub
    at: [-0.97, 0, 0.41], thin: true, tint: PLAIN,
    build(g) { g.at(0, 0, 0, { ry: Math.PI / 2 }, () => { g.paint('#59e0d4', L.STRIPES); curtain(g, 0.18, 0, 0.36, 2.0, 0.34, 0.05, 6, 1); g.paint(WHITE); for (let i = 0; i < 7; i++) g.ball(0.02 + i * 0.053, 2.015, 0, 0.022, 0.026, 0.022, 5); }); },
    pose(o, open, shake) { o.scale.z = 1 - open * 0.4 + shake * 0.12; o.rotation.z = shake * 0.06; },
  }],
  laundry: [{
    at: [0, 0.82, 0.4], tint: PLAIN,
    build(g) {
      g.paint(BASKET); g.loft(0, 0.03, -0.4, [[0, 0.94, 0.94, 0.24], [0.05, 0.97, 0.97, 0.25], [0.1, 0.8, 0.8, 0.24], [0.135, 0.45, 0.45, 0.2], [0.14, 0.2, 0.2, 0.09]]);
      for (const s of [-1, 1]) g.ball(s * 0.2, 0.16, -0.7, 0.18, 0.18, 0.12, 12);
      g.paint('#ffffff'); for (const s of [-1, 1]) g.box(s * 0.075, -0.07, -0.855, 0.13, 0.12, 0.04, 0.018);
    },
    pose(o, open, shake) { o.rotation.x = open * 1.15 + Math.abs(shake) * 0.2; o.position.y += Math.abs(shake) * 0.03; },
  }],
  bin: [{
    at: [0, 1.1, 0.44], tint: PLAIN,
    build(g) {
      g.paint(BIN_LID); g.loft(0, 0, -0.45, [[0, 0.94, 0.96, 0.12], [0.04, 0.96, 0.98, 0.13], [0.09, 0.82, 0.84, 0.12], [0.11, 0.5, 0.52, 0.1]]);
      for (const s of [-1, 1]) g.ball(s * 0.2, 0.17, -0.74, 0.18, 0.18, 0.12, 12);
    },
    pose(o, open, shake) { o.rotation.x = open * 1.7 + Math.abs(shake) * 0.24; },
  }],
  bush: [{
    at: [0, 0, 0], thin: true, tint: rnd => pick(rnd, ['#4fd06a', '#7fd63e', '#3fc488']),
    build(g) {
      const rnd = rng(9), c = [[0.36, 0.42, 0.5], [1.2, 1.25, 1.1]];
      for (const [x, y, z, r] of [[0, 0.78, 0, 0.55], [-0.34, 0.5, 0.18, 0.42], [0.36, 0.52, 0.1, 0.42], [0.05, 0.46, -0.36, 0.42], [-0.02, 0.48, 0.36, 0.38], [-0.3, 0.42, -0.26, 0.36]]) g.foliage(x, y, z, r, r * 0.9, r, c, rnd, { leaves: 28, leaf: 0.165, sway: 0.02, seg: 10 });
      for (let i = 0; i < 12; i++) { const a = rnd() * 6.283, h = 0.35 + rnd() * 0.3, r = 0.74; g.paint([5.5, 0.12, 3.2], L.FLAT, 0.03); g.ball(Math.cos(a) * r, h, Math.sin(a) * r, 0.045, 0.045, 0.045, 5); }
    },
    pose(o, open, shake) { o.scale.set(1 + open * 0.12 + Math.abs(shake) * 0.05, 1 - open * 0.1 + shake * 0.07, 1 + open * 0.12 + Math.abs(shake) * 0.05); o.rotation.x = shake * 0.1; o.rotation.z = shake * 0.13; },
  }],
  doghouse: [{
    at: [0, 0.6, -0.49], tint: PLAIN,
    build(g) { g.paint(TONGUE); g.loft(0, -0.5, 0, [[0, 0.24, 0.02, 0.008], [0.05, 0.38, 0.035, 0.015], [0.14, 0.44, 0.04, 0.018], [0.56, 0.44, 0.03, 0.012]]); g.paint('#e23a72'); g.box(0, -0.4, -0.02, 0.022, 0.4, 0.012, 0, 'k'); },
    pose(o, open, shake) { o.rotation.x = -open * 1.25 + shake * 0.3; },
  }],
};

/**
 * Eyes per kind: part = index of the moving part they sit on (none = the fixed body), the rest as in eyes.js. tone = lid in the colour of
 * the thing itself. `pair` mirrors one entry to both sides; big and small pupils and crooked lids are what makes them look alive.
 */
const pair = e => [{ ...e, at: [-e.at[0], e.at[1], e.at[2]], side: -(e.side ?? 0), tilt: -(e.tilt ?? 0) }, { ...e, ...e.right }];
export const SPOT_EYES = {
  bed: pair({ at: [0.33, 1.0, 0.86], r: 0.21, up: 0.16, lid: 0.35, tilt: -0.16, pupil: 0.36, tone: true }),
  wardrobe: [0, 1].map(i => ({ part: i, at: [(i ? -1 : 1) * 0.354, 1.4, -0.05], r: 0.205, lid: i ? 0.3 : 0.55, tilt: (i ? -1 : 1) * 0.28, pupil: 0.36, tone: true })),
  bathtub: pair({ at: [0.19, 0.67, -0.42], r: 0.16, up: 0.22, lid: 0.62, pupil: 0.44, skin: TUB }).map(e => ({ ...e, at: [e.at[0] + 0.55, e.at[1], e.at[2]] })),
  laundry: pair({ part: 0, at: [0.2, 0.18, -0.78], r: 0.165, up: 0.2, pupil: 0.34, skin: BASKET, right: { r: 0.185, pupil: 0.27 } }),
  bush: pair({ part: 0, at: [0.21, 0.86, -0.56], r: 0.185, up: 0.1, pupil: 0.38, orbit: true, lid: 1.1, skin: '#3fae5a' }),
  bin: pair({ part: 0, at: [0.2, 0.19, -0.82], r: 0.17, up: 0.18, lid: 0.12, tilt: 0.34, pupil: 0.33, skin: BIN_LID }),
  doghouse: pair({ at: [0.24, 1.1, -0.69], r: 0.17, up: 0.08, lid: 0.7, tilt: -0.34, pupil: 0.48, skin: LOUD.red }),
};
