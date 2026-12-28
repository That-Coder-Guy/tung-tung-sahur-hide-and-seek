// All furniture and yard props. Each model is written in local space at rot 0: front = -Z, back (wall side) = +Z,
// y = 0 on the ground, inside the footprint of its PROPS entry. Fixed parts go to the shared static builder; moving
// parts (doors, lids, blanket, flap ...) are built once per kind in MOVERS and drawn as instanced meshes.
import * as THREE from '../../vendor/three.module.min.js';
import { rng } from '../shared/constants.js';
import { LAYER as L } from './world-textures.js';
import { Geo, STRIDE, rgb } from './world-geo.js';
import { curtain } from './world-house.js';

const OAK = '#c98a54', WALNUT = '#80624c', CREAM = '#f6ead2', BRASS = '#dca94c', STEEL = '#aeb7c2', DARK = '#33303d', PORCELAIN = '#f7f5ee';
const FABRICS = ['#e2604a', '#3f9e97', '#e9a33b', '#5d80c9', '#a86bb8', '#74a85a'];
const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];

// ---- indoors ---------------------------------------------------------------------------
function bed(g, { rnd, tone }) {
  const wood = pick(rnd, [OAK, WALNUT, CREAM]);
  g.paint(wood, L.GRAIN);
  g.box(0, 0.14, 0, 1.42, 0.17, 1.92, 0.03);
  for (const x of [-0.62, 0.62]) for (const z of [-0.87, 0.87]) g.cyl(x, 0, z, 0.04, 0.055, 0.16, 8);
  g.loft(0, 0.12, 0.93, [[0, 1.48, 0.09, 0.04], [0.85, 1.48, 0.09, 0.04], [0.98, 1.36, 0.08, 0.035], [1.04, 1.1, 0.05, 0.02]]);     // headboard
  g.box(0, 0.14, -0.94, 1.48, 0.4, 0.08, 0.035);
  g.paint('#fff7e8', L.FABRIC); g.loft(0, 0.3, 0.02, [[0, 1.34, 1.78, 0.1], [0.03, 1.4, 1.84, 0.12], [0.17, 1.4, 1.84, 0.12], [0.21, 1.3, 1.74, 0.12]]);
  for (const s of [-1, 1]) g.at(s * 0.35, 0.57, 0.64, { rx: -0.22, ry: s * 0.07 }, () => { g.paint(s > 0 ? '#ffffff' : tone, L.FABRIC); g.ball(0, 0, 0, 0.3, 0.09, 0.2, 14); });
  if (rnd() < 0.6) teddy(g, 0.02, 0.56, 0.46, rnd);
}
function teddy(g, x, y, z, rnd) {
  const c = pick(rnd, ['#b9793f', '#e7c9a0', '#d98c9b']);
  g.at(x, y, z, { ry: 0.3 - rnd() * 0.6 }, () => {
    g.paint(c, L.FABRIC); g.ball(0, 0.08, 0, 0.08, 0.09, 0.07, 9); g.ball(0, 0.22, -0.01, 0.075, 0.07, 0.07, 9);
    for (const s of [-1, 1]) { g.ball(s * 0.055, 0.28, 0, 0.028, 0.028, 0.02, 6); g.ball(s * 0.085, 0.1, -0.03, 0.03, 0.05, 0.03, 6); g.ball(s * 0.05, 0.02, -0.08, 0.035, 0.03, 0.055, 6); }
    g.paint('#fff0d8'); g.ball(0, 0.205, -0.07, 0.032, 0.025, 0.02, 6); g.paint(DARK); g.ball(0, 0.213, -0.09, 0.01, 0.008, 0.008, 5);
    for (const s of [-1, 1]) g.ball(s * 0.028, 0.238, -0.072, 0.008, 0.008, 0.006, 5);
  });
}
const WARDROBES = [OAK, '#8fc0b0', CREAM, '#a8593f'];
function wardrobe(g, { rnd, tone }) {
  g.paint(tone, L.GRAIN);
  g.box(0, 0.06, 0.45, 1.44, 1.96, 0.06, 0.01);
  for (const s of [-1, 1]) g.box(s * 0.7, 0.06, 0.02, 0.06, 1.96, 0.88, 0.012);
  g.box(0, 0.06, 0.02, 1.4, 0.08, 0.88, 0.012);
  g.box(0, 1.98, 0.0, 1.5, 0.1, 0.98, 0.035); g.box(0, 0, 0.02, 1.46, 0.08, 0.9, 0.02);
  g.paint('#4a3340'); g.box(0, 0.14, 0.4, 1.34, 1.82, 0.02, 0);
  g.paint(BRASS); g.tube([[-0.68, 1.78, 0.02], [0.68, 1.78, 0.02]], 0.015, 6);
  for (let i = 0; i < 7; i++) {                  // clothes, visible when the doors open
    const x = -0.55 + i * 0.18, h = 0.75 + rnd() * 0.45;
    g.paint(pick(rnd, FABRICS), L.FABRIC); g.loft(x, 1.72 - h, 0.02, [[0, 0.1, 0.56, 0.04], [h * 0.8, 0.09, 0.5, 0.04], [h, 0.04, 0.2, 0.015]]);
  }
  if (rnd() < 0.7) suitcase(g, -0.3 + rnd() * 0.5, 2.08, 0.08, pick(rnd, ['#c4573a', '#3f8a8a', '#b98a3e']));
  else { g.paint('#d8b182', L.GRAIN); g.box(-0.25, 2.08, 0.05, 0.5, 0.28, 0.45, 0.01); g.paint('#e9dcc0'); g.box(-0.25, 2.361, 0.05, 0.09, 0.004, 0.45, 0); }
}
function suitcase(g, x, y, z, color) {
  g.paint(color, L.FABRIC); g.box(x, y, z, 0.72, 0.22, 0.44, 0.05);
  g.paint('#6b4632'); for (const s of [-0.2, 0.2]) g.box(x + s, y - 0.004, z, 0.05, 0.23, 0.45, 0.01);
  g.tube([[x - 0.08, y + 0.11, z - 0.22], [x - 0.07, y + 0.11, z - 0.27], [x + 0.07, y + 0.11, z - 0.27], [x + 0.08, y + 0.11, z - 0.22]], 0.013, 5);
}
function bathtub(g, { rnd }) {
  g.paint(PORCELAIN);
  g.loft(0, 0.09, 0, [[0, 1.5, 0.52, 0.24], [0.08, 1.66, 0.68, 0.32], [0.42, 1.84, 0.84, 0.4], [0.5, 1.94, 0.94, 0.45], [0.54, 1.96, 0.96, 0.46], [0.56, 1.92, 0.92, 0.44], [0.53, 1.8, 0.8, 0.38], [0.2, 1.6, 0.64, 0.3], [0.1, 1.4, 0.5, 0.23]], { capStart: true, capEnd: true });
  g.paint('#a8dcec'); g.loft(0, 0.36, 0, [[0, 1.68, 0.7, 0.33], [0.001, 1.68, 0.7, 0.33]], { capEnd: true });
  g.paint('#ffffff'); for (let i = 0; i < 9; i++) g.ball(-0.62 + rnd() * 0.75, 0.37, (rnd() - 0.5) * 0.42, 0.07 + rnd() * 0.07, 0.05 + rnd() * 0.05, 0.08, 7);
  g.paint('#ffce3a'); g.at(0.35, 0.38, -0.08, { ry: 0.8 }, () => { g.ball(0, 0.03, 0, 0.06, 0.045, 0.085, 8); g.ball(0, 0.1, -0.045, 0.04, 0.04, 0.04, 8); g.paint('#ff7a3a'); g.ball(0, 0.095, -0.09, 0.018, 0.009, 0.022, 5); });
  g.paint(BRASS); for (const x of [-0.66, 0.66]) for (const z of [-0.24, 0.24]) { g.ball(x, 0.05, z, 0.055, 0.055, 0.055, 7); }
  g.tube([[0.9, 0.62, 0.3], [0.9, 0.86, 0.3], [0.84, 0.92, 0.28], [0.72, 0.92, 0.22], [0.68, 0.86, 0.2]], 0.026, 7);
  for (const z of [0.18, 0.42]) g.ball(0.92, 0.7, z, 0.035, 0.035, 0.035, 7);
  // curtain rail, held by two posts at the back
  g.tube([[-0.97, 2.02, 0.46], [-0.97, 2.02, -0.46], [0.97, 2.02, -0.46], [0.97, 2.02, 0.46]], 0.014, 6);
  for (const s of [-0.97, 0.97]) g.tube([[s, 0.05, 0.46], [s, 2.02, 0.46]], 0.016, 6);
}
function laundry(g, { rnd }) {
  basket(g, 0.8, 0);
  for (let i = 0; i < 3; i++) { g.paint(pick(rnd, FABRICS), L.FABRIC); const a = i * 2.1 + rnd(); g.at(Math.cos(a) * 0.38, 0.79, Math.sin(a) * 0.38, { ry: -a, rz: -0.5 }, () => g.ball(0.04, -0.03, 0, 0.13, 0.05, 0.11, 8)); }
}
function basket(g, h) {
  const rows = g.simple ? 5 : 8;
  for (let i = 0; i < rows; i++) {               // woven bands, alternating tones
    const y0 = i / rows * h, y1 = (i + 1) / rows * h, s = t => 0.76 + 0.14 * Math.sin(t / h * 1.9), w0 = s(y0), w1 = s(y1);
    g.paint(i % 2 ? '#d9a566' : '#c48c50', L.FABRIC);
    g.loft(0, 0, 0, g.simple ? [[y0, w0 + 0.03, w0 + 0.03, 0.2], [y1, w1 + 0.03, w1 + 0.03, 0.2]] : [[y0, w0, w0, 0.2], [y0 + 0.02, w0 + 0.05, w0 + 0.05, 0.22], [y1 - 0.02, w1 + 0.05, w1 + 0.05, 0.22], [y1, w1, w1, 0.2]], {});
  }
  g.paint('#a06c3b', L.FABRIC); g.loft(0, h - 0.03, 0, [[0, 0.93, 0.93, 0.24], [0.05, 0.96, 0.96, 0.25], [0.07, 0.9, 0.9, 0.23], [0.02, 0.82, 0.82, 0.2]], {});
  g.paint('#5a3b2a'); g.loft(0, h - 0.06, 0, [[0, 0.84, 0.84, 0.2], [0.02, 0.84, 0.84, 0.2]], { capEnd: true });
  for (const s of [-1, 1]) { g.paint('#a06c3b'); g.tube([[s * 0.46, 0.5, -0.12], [s * 0.5, 0.58, -0.08], [s * 0.5, 0.58, 0.08], [s * 0.46, 0.5, 0.12]], 0.02, 6); }
}
function sofa(g, { rnd }) { couch(g, 2.0, 2, pick(rnd, FABRICS), rnd); }
function armchair(g, { rnd }) { couch(g, 1.0, 1, pick(rnd, FABRICS), rnd); }
function couch(g, w, seats, color, rnd) {
  const c = rgb(color), dark = c.map(v => v * 0.72), light = c.map(v => Math.min(1, v * 1.18 + 0.02)), inner = w - 0.4;
  g.paint(WALNUT, L.GRAIN); for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) for (const z of [-0.36, 0.36]) g.cyl(x, 0, z, 0.03, 0.045, 0.12, 8);
  g.paint(dark, L.FABRIC); g.box(0, 0.1, 0.02, w - 0.06, 0.2, 0.9, 0.05);
  g.paint(color, L.FABRIC); g.at(0, 0.24, 0.36, { rx: 0.1 }, () => g.loft(0, 0, 0, [[0, w - 0.12, 0.2, 0.08], [0.48, w - 0.12, 0.2, 0.09], [0.56, w - 0.2, 0.15, 0.07], [0.59, w - 0.34, 0.07, 0.03]]));
  for (const s of [-1, 1]) { g.box(s * (w / 2 - 0.11), 0.12, 0, 0.2, 0.4, 0.94, 0.07); g.at(s * (w / 2 - 0.11), 0.54, 0, { rx: Math.PI / 2 }, () => g.cyl(0, -0.48, 0, 0.115, 0.115, 0.96, 12)); }
  for (let i = 0; i < seats; i++) { const x = (i - (seats - 1) / 2) * inner / seats; g.paint(light, L.FABRIC); g.box(x, 0.28, -0.08, inner / seats - 0.015, 0.18, 0.74, 0.06); g.at(x, 0.44, 0.24, { rx: 0.14 }, () => g.box(0, 0, 0, inner / seats - 0.04, 0.38, 0.14, 0.06)); }
  const n = seats === 1 ? 1 : 2;
  for (let i = 0; i < n; i++) g.at((n === 1 ? 0 : (i ? 1 : -1) * inner * 0.38), 0.57, 0.08, { rx: 0.42, rz: (rnd() - 0.5) * 0.5 }, () => { g.paint(pick(rnd, [CREAM, '#ffd36b', '#f08a6a', '#8fd0c4']), L.STARS); g.ball(0, 0, 0, 0.17, 0.16, 0.06, 10); });
  if (seats === 2 && rnd() < 0.6) { g.paint('#fff0d2', L.STRIPES); g.box(-w / 2 + 0.11, 0.655, -0.05, 0.26, 0.02, 0.5, 0.01); g.box(-w / 2 - 0.005, 0.3, -0.05, 0.018, 0.37, 0.5, 0.008); }
}
function table(g, { rnd, room, glow, halo, outdoor }) {
  const desk = room === 'study' || room === 'bedroom', wood = pick(rnd, [OAK, WALNUT, '#d9a066']);
  g.paint(wood, L.GRAIN); g.box(0, 0.68, 0, 1.96, 0.07, 0.96, 0.025); g.box(0, 0.6, 0, 1.74, 0.09, 0.74, 0.01);
  for (const x of [-0.85, 0.85]) for (const z of [-0.36, 0.36]) g.cyl(x, 0, z, 0.035, 0.055, 0.62, 10);
  if (desk) {
    g.box(0.62, 0.2, 0.02, 0.5, 0.42, 0.72, 0.015); g.paint(BRASS); for (const y of [0.32, 0.5]) g.ball(0.62, y, -0.36, 0.022, 0.022, 0.022, 6);
    tableLamp(g, glow, halo, -0.72, 0.75, 0.22, rnd);
    bookStack(g, 0.68, 0.75, 0.18, 4, rnd);
    g.paint('#fff7e4'); g.at(-0.05, 0.752, -0.1, { ry: 0.12 }, () => { g.box(-0.13, 0, 0, 0.25, 0.018, 0.34, 0.004); g.box(0.13, 0, 0, 0.25, 0.018, 0.34, 0.004); g.paint('#9a8f86'); for (let i = 0; i < 6; i++) for (const s of [-0.13, 0.13]) g.box(s, 0.018, -0.12 + i * 0.045, 0.18, 0.002, 0.008, 0, 'blrfk'); });
    g.paint('#3f9e97'); g.cyl(0.3, 0.75, -0.2, 0.04, 0.045, 0.1, 10);
    return;
  }
  // sahur is served: dates, rice, a teapot and glasses
  g.paint(pick(rnd, ['#e2604a', '#3f9e97', '#5d80c9']), L.STRIPES); g.box(0, 0.748, 0, 0.66, 0.008, 0.98, 0.002);
  const y = 0.755;
  for (const [x, z] of [[-0.62, -0.26], [-0.62, 0.26], [0.62, -0.26], [0.62, 0.26]]) {
    g.paint('#fdf6e6'); g.lathe(x, y, z, [[0.07, 0], [0.13, 0.015], [0.14, 0.02], [0.12, 0.018], [0.02, 0.01]], 14);
    g.paint(pick(rnd, ['#fff9ea', '#f3c553', '#d9824a'])); g.ball(x, y + 0.02, z, 0.075, 0.045, 0.075, 8);
    g.paint('#9fdccf'); g.cyl(x * 0.72, y, z * 1.05, 0.028, 0.034, 0.09, 8);
  }
  g.paint('#3f8fb0'); g.lathe(0, y, 0.2, [[0.07, 0], [0.11, 0.05], [0.115, 0.09], [0.08, 0.15], [0.05, 0.165], [0.055, 0.17], [0.015, 0.195], [0.02, 0.215], [0.003, 0.225]], 14);
  g.tube([[0.09, y + 0.06, 0.2], [0.16, y + 0.1, 0.2], [0.19, y + 0.17, 0.2]], [0.024, 0.018, 0.012], 6); g.tube([[-0.09, y + 0.14, 0.2], [-0.16, y + 0.13, 0.2], [-0.16, y + 0.06, 0.2], [-0.1, y + 0.045, 0.2]], 0.012, 5);
  g.paint('#e8d2a4'); g.lathe(0.02, y, -0.2, [[0.05, 0], [0.14, 0.05], [0.15, 0.065], [0.12, 0.05], [0.02, 0.03]], 14);
  g.paint('#6b3320'); for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.02 + 0.026 * Math.sqrt(i) ; g.at(0.02 + Math.cos(a) * r, y + 0.06 + (i < 3 ? 0.03 : 0), -0.2 + Math.sin(a) * r, { ry: a }, () => g.ball(0, 0, 0, 0.034, 0.018, 0.018, 6)); }
  if (!outdoor) for (const s of [-1, 1]) {        // stools tucked under the ends
    g.paint(wood, L.GRAIN); g.cyl(s * 0.52, 0.42, -0.02, 0.17, 0.17, 0.05, 14); for (let k = 0; k < 3; k++) { const a = k / 3 * 6.283 + 0.5; g.tube([[s * 0.52 + Math.cos(a) * 0.16, 0, -0.02 + Math.sin(a) * 0.16], [s * 0.52 + Math.cos(a) * 0.09, 0.43, -0.02 + Math.sin(a) * 0.09]], 0.02, 6); }
  }
}
function tableLamp(g, glow, halo, x, y, z, rnd) {
  g.paint(pick(rnd, ['#e2604a', '#3f9e97', '#e9a33b', PORCELAIN])); g.lathe(x, y, z, [[0.07, 0], [0.08, 0.02], [0.05, 0.05], [0.07, 0.12], [0.03, 0.2], [0.012, 0.23], [0.012, 0.3]], 12);
  glow.paint([1.7, 1.05, 0.5]); glow.lathe(x, y + 0.24, z, [[0.14, 0], [0.085, 0.18]], 14); glow.paint([2.4, 1.6, 0.8]); glow.lathe(x, y + 0.42, z, [[0.085, 0], [0.002, 0.002]], 14);
  halo(x, y + 0.32, z, 0.75, [0.3, 0.17, 0.07]);
}
function bookStack(g, x, y, z, n, rnd) {
  for (let i = 0; i < n; i++) { const h = 0.03 + rnd() * 0.025; g.at(x, y, z, { ry: (rnd() - 0.5) * 0.6 }, () => { g.paint(pick(rnd, FABRICS)); g.box(0, 0, 0, 0.27, h, 0.19, 0.006); g.paint('#fff5de'); g.box(0.006, 0.005, -0.006, 0.264, h - 0.01, 0.186, 0); }); y += h; }
}
function counter(g, { rnd, room, tone }) {
  g.paint('#6b5548'); g.box(0, 0, 0.03, 0.5, 0.09, 0.42, 0);
  g.paint(tone); g.box(0, 0.08, 0.02, 0.5, 0.76, 0.44, 0.004); g.box(0, 0.11, -0.21, 0.46, 0.48, 0.03, 0.01); g.box(0, 0.62, -0.21, 0.46, 0.19, 0.03, 0.01);
  g.paint(BRASS); g.box(0, 0.7, -0.24, 0.12, 0.02, 0.025, 0.008); g.box(0.17, 0.4, -0.24, 0.02, 0.12, 0.025, 0.008);
  g.paint('#e8d9c4', L.CONCRETE); g.box(0, 0.84, -0.005, 0.5, 0.06, 0.49, 0.008);
  if (room !== 'kitchen') return;
  const k = rnd(), y = 0.9;
  if (k < 0.18) { g.paint('#d23f35'); g.lathe(0, y, 0.03, [[0.11, 0], [0.13, 0.03], [0.12, 0.13], [0.07, 0.19], [0.03, 0.2], [0.03, 0.22], [0.002, 0.24]], 14); g.tube([[0.1, y + 0.1, 0.03], [0.17, y + 0.15, 0.03], [0.19, y + 0.2, 0.03]], [0.025, 0.018, 0.012], 6); g.paint(DARK); g.tube([[-0.08, y + 0.19, 0.03], [-0.05, y + 0.3, 0.03], [0.05, y + 0.3, 0.03], [0.08, y + 0.19, 0.03]], 0.012, 5); }
  else if (k < 0.36) for (let i = 0; i < 3; i++) { const h = 0.24 - i * 0.05; g.paint(['#8fd0c4', '#f3c553', '#f08a6a'][i]); g.cyl(-0.14 + i * 0.14, y, 0.1, 0.055, 0.055, h, 12); g.paint(OAK); g.cyl(-0.14 + i * 0.14, y + h, 0.1, 0.05, 0.045, 0.03, 12); }
  else if (k < 0.52) { g.paint(OAK, L.GRAIN); g.box(0, y, 0, 0.36, 0.025, 0.26, 0.01); g.paint('#d79a55'); g.at(-0.04, y + 0.07, 0, { ry: 0.3 }, () => g.ball(0, 0, 0, 0.13, 0.06, 0.07, 10)); g.paint('#e2604a'); g.ball(0.12, y + 0.055, -0.05, 0.035, 0.033, 0.035, 8); }
  else if (k < 0.68) { g.paint('#f1ddc0'); g.lathe(0, y, 0, [[0.06, 0], [0.16, 0.08], [0.17, 0.1], [0.14, 0.08], [0.03, 0.04]], 14); g.paint('#f39a2e'); for (let i = 0; i < 5; i++) g.ball(Math.cos(i * 1.4) * 0.075, y + 0.1, Math.sin(i * 1.4) * 0.075, 0.05, 0.048, 0.05, 8); g.paint('#f3d24a'); g.ball(0, y + 0.15, 0, 0.05, 0.045, 0.06, 8); }
}
function stove(g, { rnd, glow, halo }) {
  g.paint('#f1ece2'); g.box(0, 0.05, 0.02, 0.98, 0.8, 0.45, 0.02); g.paint(DARK); g.box(0, 0, 0.03, 0.9, 0.07, 0.38, 0); g.box(0, 0.85, 0.0, 0.98, 0.035, 0.48, 0.012);
  g.paint(STEEL); g.box(0, 0.15, -0.215, 0.8, 0.46, 0.03, 0.02); g.box(0, 0.585, -0.235, 0.72, 0.025, 0.03, 0.01);
  glow.paint([1.1, 0.42, 0.12]); glow.quad([0.27, 0.24, -0.2315], [-0.27, 0.24, -0.2315], [-0.27, 0.5, -0.2315], [0.27, 0.5, -0.2315]);
  g.paint('#d23f35'); for (let i = 0; i < 4; i++) g.at(-0.33 + i * 0.22, 0.74, -0.215, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.034, 0.03, 0.03, 10));
  for (const x of [-0.25, 0.25]) for (const z of [-0.11, 0.12]) { g.paint('#15131a'); g.cyl(x, 0.882, z, 0.085, 0.085, 0.014, 12); }
  g.paint('#e9a33b'); g.cyl(-0.25, 0.9, 0.09, 0.13, 0.135, 0.15, 16); g.lathe(-0.25, 1.05, 0.09, [[0.14, 0], [0.11, 0.03], [0.02, 0.05], [0.025, 0.075], [0.003, 0.085]], 16); g.paint(DARK); for (const s of [-1, 1]) g.box(-0.25 + s * 0.15, 0.99, 0.09, 0.05, 0.02, 0.06, 0.006);
  if (rnd() < 0.6) { g.paint(DARK); g.lathe(0.25, 0.9, -0.08, [[0.09, 0], [0.12, 0.035], [0.11, 0.035], [0.02, 0.012]], 14); g.tube([[0.35, 0.93, -0.12], [0.46, 0.95, -0.2]], 0.014, 5); g.paint('#fffaf0'); g.ball(0.25, 0.915, -0.08, 0.07, 0.01, 0.065, 9); g.paint('#ffb42e'); g.ball(0.26, 0.925, -0.08, 0.026, 0.014, 0.026, 7); }
  halo(0, 0.37, -0.28, 0.7, [0.14, 0.05, 0.015]);
}
function fridge(g, { rnd }) {
  const c = pick(rnd, ['#8fd6c0', '#f0d9a0', '#e98a76', '#8fbfe0']);
  g.paint(c); g.loft(0, 0.06, 0.03, [[0, 0.86, 0.82, 0.05], [0.04, 0.92, 0.88, 0.08], [1.72, 0.92, 0.88, 0.1], [1.8, 0.86, 0.82, 0.1], [1.84, 0.7, 0.66, 0.1]]);
  g.paint(DARK); g.box(0, 0, 0.03, 0.8, 0.08, 0.76, 0);
  g.paint(rgb(c).map(v => Math.min(1, v * 1.12 + 0.01))); for (const [y, h] of [[0.14, 1.05], [1.22, 0.55]]) g.box(0, y, -0.45, 0.87, h, 0.07, 0.04);
  g.paint(STEEL); g.box(-0.34, 0.82, -0.505, 0.035, 0.3, 0.035, 0.012); g.box(-0.34, 1.29, -0.505, 0.035, 0.22, 0.035, 0.012);
  g.paint(BRASS); g.box(0.24, 1.62, -0.488, 0.2, 0.04, 0.012, 0.004);
  for (let i = 0; i < 4; i++) g.at(0.02 + rnd() * 0.3, 0.72 + i * 0.11 + rnd() * 0.05, -0.488, { rz: (rnd() - 0.5) * 0.5 }, () => { g.paint(pick(rnd, ['#fff4c9', '#ffd1d1', '#d2f0ff', ...FABRICS])); if (i < 2) g.box(0, 0, 0, 0.13, 0.15, 0.006, 0.001); else g.ball(0, 0, 0, 0.025, 0.025, 0.012, 7); });
}
function toilet(g) {
  g.paint(PORCELAIN);
  g.loft(0, 0, -0.03, [[0, 0.22, 0.28, 0.1], [0.05, 0.2, 0.26, 0.09], [0.2, 0.22, 0.28, 0.1], [0.33, 0.36, 0.4, 0.17], [0.38, 0.38, 0.42, 0.18]]);
  g.paint('#7cc6dc'); g.loft(0, 0.38, -0.03, [[0, 0.38, 0.42, 0.18], [0.03, 0.39, 0.43, 0.185], [0.05, 0.35, 0.39, 0.17]]);
  g.paint(PORCELAIN); g.box(0, 0.36, 0.17, 0.44, 0.36, 0.15, 0.03); g.box(0, 0.71, 0.17, 0.47, 0.045, 0.17, 0.02);
  g.paint(STEEL); g.cyl(0, 0.755, 0.17, 0.03, 0.03, 0.015, 10);
}
function sink(g) {
  g.paint(PORCELAIN); g.lathe(0, 0, 0.05, [[0.12, 0], [0.12, 0.03], [0.065, 0.12], [0.06, 0.55], [0.12, 0.68]], 14);
  g.loft(0, 0.66, 0, [[0, 0.24, 0.24, 0.1], [0.12, 0.46, 0.44, 0.16], [0.19, 0.49, 0.48, 0.17], [0.19, 0.49, 0.48, 0.17], [0.185, 0.4, 0.36, 0.13], [0.09, 0.26, 0.22, 0.09]], { capStart: true, capEnd: true });
  g.paint(BRASS); g.tube([[0, 0.84, 0.18], [0, 0.98, 0.17], [0, 1.0, 0.12], [0, 0.96, 0.05]], 0.016, 6); for (const s of [-0.09, 0.09]) g.ball(s, 0.87, 0.18, 0.022, 0.022, 0.022, 6);
  g.paint('#f08a6a'); g.ball(0.16, 0.865, 0.13, 0.04, 0.015, 0.026, 7);
  // mirror on the wall behind
  g.at(0, 1.5, 0.235, { rx: -Math.PI / 2 }, () => { g.paint(BRASS); g.loft(0, 0, 0, [[0, 0.46, 0.62, 0.2], [0.02, 0.46, 0.62, 0.2]], { capEnd: true }); g.paint('#bcdcea'); g.loft(0, 0.02, 0, [[0, 0.4, 0.56, 0.18], [0.002, 0.4, 0.56, 0.18]], { capEnd: true }); });
}
function bookshelf(g, { rnd, glow }) {
  g.paint(pick(rnd, [OAK, WALNUT, '#7fae9f']), L.GRAIN);
  g.box(0, 0.04, 0.22, 1.44, 1.92, 0.03, 0.004); for (const s of [-1, 1]) g.box(s * 0.72, 0, 0, 0.05, 1.96, 0.46, 0.012); g.box(0, 1.93, -0.005, 1.5, 0.06, 0.49, 0.02);
  const shelves = [0.06, 0.44, 0.82, 1.2, 1.57]; for (const y of shelves) g.box(0, y, 0, 1.4, 0.04, 0.44, 0.006);
  shelves.forEach((y0, row) => {
    const y = y0 + 0.04, max = row === 4 ? 0.29 : 0.31;
    let left = null;                             // the previous book, if it stands right next to this one
    for (let x = -0.67; x < 0.62;) {
      if (rnd() < 0.09 && x < 0.45) { left?.side('r'); trinket(g, x + 0.11, y, -0.02, rnd, glow); x += 0.24; left = null; continue; }
      const w = (g.simple ? 0.045 : 0.035) + rnd() * 0.04, h = max * (0.68 + rnd() * 0.3), d = 0.26 + rnd() * 0.07, gap = rnd() < 0.08;
      const lower = left && h <= left.h && d <= left.d, higher = left && h >= left.h && d >= left.d;       // whose side is hidden by the other
      if (left && !higher) left.side('r');
      g.paint(pick(rnd, ['#c4573a', '#2f7d78', '#e0a13a', '#4c69b0', '#8d4c86', '#5f9450', '#f0dfc0', '#a8362f'])); const color = g.c, X = x;
      const side = s => { g.paint(color); g.box(X + w / 2, y, 0.03, w - 0.004, h, d, 0, 'lrbtfk'.replace(s, '')); };
      g.box(x + w / 2, y, 0.03, w - 0.004, h, d, 0, lower ? 'lrbk' : 'rbk');
      if (rnd() < 0.45) { const z = 0.03 - d / 2 - 0.0025, r = w * 0.35, c = x + w / 2, q = y + h * 0.7; g.paint('#f8e2a0'); g.quad([c + r, q, z], [c - r, q, z], [c - r, q + 0.02, z], [c + r, q + 0.02, z]); }
      x += w + (gap ? 0.05 : 0.001); left = gap ? null : { h, d, side };
      if (gap || x >= 0.62) side('r');
    }
  });
}
function trinket(g, x, y, z, rnd, glow) {
  const k = rnd();
  if (k < 0.35) { g.paint('#d8704a'); g.cyl(x, y, z, 0.045, 0.06, 0.09, 10); g.paint('#5fa860'); for (let i = 0; i < (g.simple ? 6 : 9); i++) g.leaf(x, y + 0.08, z, Math.cos(i), 1, Math.sin(i), 0.14, rnd); }
  else if (k < 0.7) { g.paint(BRASS); g.cyl(x, y, z, 0.05, 0.02, 0.05, 10); g.paint('#4c8fc4'); g.ball(x, y + 0.13, z, 0.075, 0.075, 0.075, 12); g.paint('#7fc06a'); g.ball(x + 0.02, y + 0.15, z - 0.03, 0.052, 0.045, 0.05, 7); }
  else { g.paint(CREAM); g.cyl(x, y, z, 0.04, 0.035, 0.08, 8); glow.paint([2.2, 1.2, 0.4]); glow.ball(x, y + 0.105, z, 0.012, 0.025, 0.012, 6); }
}
function tv(g, { rnd, glow }) {
  g.paint(WALNUT, L.GRAIN); g.box(0, 0.08, 0.01, 1.48, 0.42, 0.46, 0.02); for (const x of [-0.62, 0.62]) for (const z of [-0.15, 0.17]) g.cyl(x, 0, z, 0.025, 0.035, 0.1, 6);
  g.paint('#a8693f', L.GRAIN); for (const s of [-1, 1]) g.box(s * 0.5, 0.12, -0.215, 0.44, 0.34, 0.025, 0.01); g.paint(BRASS); for (const s of [-1, 1]) g.ball(s * 0.33, 0.3, -0.24, 0.018, 0.018, 0.018, 6);
  g.paint('#2a2430'); g.box(0, 0.14, -0.225, 0.46, 0.13, 0.01, 0); g.paint(STEEL); g.box(0, 0.15, -0.21, 0.34, 0.07, 0.06, 0.01);
  // chunky tube TV with rabbit ears
  g.paint('#c4573a'); g.box(0, 0.54, 0.0, 0.92, 0.62, 0.38, 0.06); g.paint('#2a2430'); g.box(-0.09, 0.6, -0.18, 0.66, 0.5, 0.04, 0.03); g.paint(CREAM); g.box(0.36, 0.6, -0.18, 0.15, 0.5, 0.04, 0.015);
  for (const x of [-0.3, 0.3]) g.box(x, 0.495, 0, 0.06, 0.06, 0.28, 0.01);
  g.paint(DARK); for (const y of [0.98, 0.86]) g.at(0.36, y, -0.2, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.04, 0.035, 0.03, 10)); for (let i = 0; i < 4; i++) g.box(0.36, 0.65 + i * 0.035, -0.202, 0.1, 0.012, 0.006, 0);
  const bars = ['#ffd84a', '#59d0e8', '#62d07a', '#e070c8', '#e8574a', '#5a78f0'], show = rnd() < 0.5, z = -0.2015;
  bars.forEach((c, i) => { glow.paint(rgb(show ? c : ['#4a6fd0', '#5b84dc', '#7aa0ea', '#5b84dc', '#4a6fd0', '#3f60bd'][i]).map(v => v * 1.15)); const x1 = 0.2 - i * 0.0967, x0 = x1 - 0.0967; glow.quad([x1, 0.64, z], [x0, 0.64, z], [x0, 1.06, z], [x1, 1.06, z]); });
  if (!show) { glow.paint([1.5, 1.4, 1]); glow.quad([-0.04, 0.86, z - 0.001], [-0.16, 0.86, z - 0.001], [-0.16, 0.98, z - 0.001], [-0.04, 0.98, z - 0.001]); }
  g.paint(STEEL); for (const s of [-1, 1]) { g.tube([[0, 1.15, 0.05], [s * 0.26, 1.5, 0.05]], 0.007, 4); g.ball(s * 0.26, 1.5, 0.05, 0.018, 0.018, 0.018, 5); }
}
function plant(g, { rnd }) {
  g.paint(pick(rnd, ['#d8704a', '#3f8a8a', CREAM])); g.lathe(0, 0, 0, [[0.13, 0], [0.19, 0.27], [0.19, 0.27], [0.215, 0.28], [0.215, 0.34], [0.19, 0.345], [0.17, 0.3]], 14, { capStart: true });
  g.paint('#5a3b2a'); g.cyl(0, 0.29, 0, 0.175, 0.175, 0.03, 12);
  for (let i = 0; i < 13; i++) {                 // arching blades
    const a = i * 2.4, up = 0.45 + (i % 4) * 0.13, out = 0.13 + (3 - i % 4) * 0.045 + rnd() * 0.03, w = 0.055, c = Math.cos(a), s = Math.sin(a), rows = [], n = g.simple ? 3 : 4;
    for (let k = 0; k <= n; k++) { const t = k / n, r = 0.03 + out * t ** 1.5, y = 0.31 + up * Math.sin(t * 1.75) * 0.95, ww = w * Math.sin(Math.min(1, t * 1.05 + 0.14) * 2.9) + 0.003; rows.push([[c * r - s * ww, y, s * r + c * ww], [c * (r - 0.01), y - 0.014, s * (r - 0.01)], [c * r + s * ww, y, s * r - c * ww]]); }
    g.paint(['#3f8a52', '#57a35a', '#74bb60', '#4b9a68'][i % 4], L.FLAT, 0.008); g.thin(() => g.skin(rows, { closed: false }));
  }
}
function rug(g, { rnd }) {
  const [a, b, c] = pick(rnd, [['#b8433a', '#f3d9a4', '#2f6f78'], ['#2f6f78', '#f0c06a', '#c4573a'], ['#6a4a8c', '#f2c9b0', '#e0a13a']]);
  g.paint(CREAM, L.FABRIC); for (let i = 0; i < 28; i++) for (const s of [-1, 1]) g.box(s * 0.965, 0.004, -0.68 + i * 0.0504, 0.06, 0.008, 0.02, 0, 'lrbfk');
  for (const [w, d, y, col] of [[1.88, 1.44, 0.014, a], [1.72, 1.28, 0.016, b], [1.64, 1.2, 0.018, a], [1.36, 0.92, 0.02, c], [1.3, 0.86, 0.022, a]]) { g.paint(col, L.CARPET); g.box(0, 0.002, 0, w, y - 0.002, d, 0, 'b'); }
  const diamond = (x, z, r, y, col) => { g.paint(col, L.CARPET); g.quad([x - r, y, z], [x, y, z + r], [x + r, y, z], [x, y, z - r]); };
  diamond(0, 0, 0.38, 0.0235, b); diamond(0, 0, 0.27, 0.025, c); diamond(0, 0, 0.13, 0.0265, b); for (const s of [-1, 1]) { diamond(s * 0.48, 0, 0.15, 0.0235, b); diamond(s * 0.48, 0, 0.08, 0.025, c); }
}

// ---- yard ------------------------------------------------------------------------------
const BUSH_GREENS = ['#74b556', '#8cc05a', '#5da25c'];
function bush(g, { rnd }) { g.paint('#5a4232', L.GRAIN); for (let i = 0; i < 4; i++) { const a = i * 1.6 + rnd(); g.tube([[Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1], [Math.cos(a) * 0.32, 0.45, Math.sin(a) * 0.32]], 0.03, 5); } }
function bin(g) {
  g.paint('#3d8a5a'); g.loft(0, 0.1, 0, [[0, 0.62, 0.64, 0.08], [0.02, 0.64, 0.66, 0.08], [0.93, 0.84, 0.84, 0.1], [0.94, 0.9, 0.9, 0.1], [1.0, 0.9, 0.9, 0.1], [1.0, 0.82, 0.82, 0.08], [0.7, 0.78, 0.78, 0.08]], { capStart: true, capEnd: true });
  g.paint('#2f6d47'); for (const x of [-0.2, 0, 0.2]) g.at(x, 0.2, -0.36, { rx: -0.1 }, () => g.box(0, 0, 0, 0.05, 0.7, 0.03, 0.01));
  g.paint('#f6e3a0'); g.at(0, 0.62, -0.402, { rx: -0.1 }, () => { g.box(0, 0, 0, 0.3, 0.2, 0.01, 0.004); g.paint('#3d8a5a'); for (let k = 0; k < 3; k++) { const a = k / 3 * 6.283; g.box(Math.cos(a) * 0.045, 0.085 + Math.sin(a) * 0.045, -0.006, 0.045, 0.022, 0.006, 0.002); } });
  g.paint(DARK); for (const s of [-1, 1]) g.at(s * 0.34, 0.12, 0.34, { rz: Math.PI / 2 }, () => g.cyl(0, -0.04, 0, 0.12, 0.12, 0.08, 14)); g.tube([[-0.34, 0.12, 0.34], [0.34, 0.12, 0.34]], 0.02, 6);
  for (const s of [-1, 1]) g.box(s * 0.25, 0, -0.25, 0.08, 0.12, 0.08, 0.01);
}
function doghouse(g, { rnd }) {
  const c = pick(rnd, ['#e2604a', '#5d80c9', '#e9a33b']), wall = '#f1dfbf';
  g.paint(WALNUT, L.GRAIN); g.box(0, 0, 0.05, 1.34, 0.09, 1.34, 0.02);
  g.paint(wall, L.SIDING); for (const s of [-1, 1]) g.box(s * 0.6, 0.08, 0.06, 0.06, 0.66, 1.16, 0.01); g.box(0, 0.08, 0.61, 1.2, 0.66, 0.06, 0.01);
  // front wall with an arched hole: left, right, and a gable over the arch
  for (const s of [-1, 1]) g.box(s * 0.445, 0.08, -0.5, 0.33, 0.66, 0.07, 0.01);
  const arch = []; for (let i = 0; i <= 8; i++) { const a = Math.PI - i / 8 * Math.PI; arch.push([Math.cos(a) * 0.285, 0.5 + Math.sin(a) * 0.27]); }
  for (const [z, f] of [[-0.535, 1], [-0.465, -1]]) for (let i = 0; i < 8; i++) { const [x0, y0] = arch[i], [x1, y1] = arch[i + 1], q = [[x1, y1, z], [x0, y0, z], [x0, 0.75, z], [x1, 0.75, z]]; if (f < 0) q.reverse(); g.quad(...q); }
  for (let i = 0; i < 8; i++) { const [x0, y0] = arch[i], [x1, y1] = arch[i + 1]; g.quad([x0, y0, -0.535], [x1, y1, -0.535], [x1, y1, -0.465], [x0, y0, -0.465]); }
  for (const [z, f] of [[-0.535, -1], [0.64, 1]]) { const v = [[-0.63 * f, 0.73, z], [0.63 * f, 0.73, z], [0, 1.2, z]]; g.tri(...v.map(p => g.vert(...p, 0, 0, f, p[0], p[1]))); }
  g.paint('#2a2028'); g.box(0, 0.09, 0.05, 1.1, 0.02, 1.0, 0); g.box(0, 0.7, 0.05, 1.1, 0.03, 1.0, 0);
  for (const s of [-1, 1]) g.at(s * 0.37, 0.94, 0, { rz: s * -0.64 }, () => { g.paint(c, L.ROOF); g.box(0, 0, 0, 0.98, 0.07, 1.46, 0.02); });
  g.paint(CREAM); g.box(0, 1.2, 0, 0.12, 0.05, 1.48, 0.02);
  g.at(0, 0.9, -0.55, () => { g.box(0, 0, 0, 0.2, 0.05, 0.02, 0.008); for (const s of [-1, 1]) for (const y of [0.005, 0.045]) g.ball(s * 0.1, y, 0, 0.032, 0.03, 0.016, 7); });
  g.paint('#5d80c9'); g.lathe(0.52, 0, -0.62, [[0.11, 0], [0.09, 0.07], [0.075, 0.07], [0.06, 0.03]], 12); g.paint('#8a5636'); g.ball(0.52, 0.045, -0.62, 0.065, 0.03, 0.065, 7);
}
function tree(g, { rnd, glow, halo }) {
  const bark = pick(rnd, ['#8a6148', '#7a5a4a', '#96704f']), mango = rnd() < 0.5, tall = 0.9 + rnd() * 0.25, lean = (rnd() - 0.5) * 0.3;
  g.paint(bark, L.GRAIN); g.lathe(0, 0, 0, [[0.34, 0], [0.24, 0.12], [0.19, 0.5], [0.165, 1.3], [0.15, 2.1 * tall]], 10);
  if (!g.simple) for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 0.4; g.tube([[Math.cos(a) * 0.12, 0.16, Math.sin(a) * 0.12], [Math.cos(a) * 0.3, 0.04, Math.sin(a) * 0.3], [Math.cos(a) * 0.46, -0.03, Math.sin(a) * 0.46]], [0.09, 0.06, 0.02], 6); }
  const top = 2.05 * tall, clumps = [[lean, top + 1.35, 0, 1.05]];
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + rnd() * 0.7, r = 0.75 + rnd() * 0.3; clumps.push([Math.cos(a) * r + lean, top + 0.62 + rnd() * 0.5, Math.sin(a) * r, 0.68 + rnd() * 0.2]); }
  for (const [x, y, z] of clumps.slice(1, 5)) { g.paint(bark, L.GRAIN); g.tube([[0, top * 0.82, 0], [x * 0.45, top + 0.1, z * 0.45], [x * 0.85, y - 0.1, z * 0.85]], [0.1, 0.07, 0.04], 6); }
  const greens = pick(rnd, [['#2f6b3f', '#86bf58'], ['#35704a', '#9ac25e'], ['#2c6350', '#6fb473']]);
  for (const [x, y, z, r] of clumps) g.foliage(x, y, z, r, r * 0.76, r, greens, rnd, { leaves: 44, leaf: 0.17, sway: 0.05, seg: 11 });
  if (mango) for (let i = 0; i < (g.simple ? 9 : 12); i++) { const c = clumps[1 + i % 5], a = rnd() * 6.283; g.paint(pick(rnd, ['#ffb03a', '#ff8a3a', '#ffd04a']), L.FLAT, 0.06); g.ball(c[0] + Math.cos(a) * c[3] * 0.8, c[1] - c[3] * (0.45 + rnd() * 0.15), c[2] + Math.sin(a) * c[3] * 0.8, 0.07, 0.09, 0.07, 7); }
  else if (rnd() < 0.8) {                         // a tyre swing's cheerful cousin: paper lantern on a cord
    const c = clumps[1], x = c[0] * 1.1, z = c[2] * 1.1, y = 1.95; g.paint(DARK); g.tube([[x, c[1] - 0.3, z], [x, y + 0.17, z]], 0.007, 3);
    glow.paint([1.8, 0.62, 0.22]); glow.ball(x, y, z, 0.15, 0.17, 0.15, 12); g.paint('#8a3528'); g.cyl(x, y + 0.15, z, 0.06, 0.06, 0.03, 10); g.cyl(x, y - 0.18, z, 0.06, 0.06, 0.03, 10); halo(x, y, z, 1.2, [0.28, 0.1, 0.035]);
  }
}
function car(g, { rnd, glow, halo }) {
  const c = pick(rnd, ['#e8604a', '#46a79e', '#efb040', '#6f9be0']), body = rgb(c), light = CREAM;
  g.paint(DARK); g.box(0, 0.24, 0, 1.6, 0.2, 3.5, 0.04);
  g.paint(body); g.loft(0, 0.3, 0, [[0, 1.78, 3.72, 0.22], [0.06, 1.88, 3.84, 0.28], [0.3, 1.9, 3.86, 0.3], [0.3, 1.9, 3.86, 0.3], [0.33, 1.93, 3.88, 0.31], [0.36, 1.9, 3.86, 0.3], [0.44, 1.84, 3.76, 0.32], [0.5, 1.7, 3.6, 0.34]]);
  g.paint(light); g.loft(0, 0.62, 0, [[0, 1.915, 3.875, 0.3], [0.035, 1.915, 3.875, 0.3]], {});
  // cabin: dark glass block, then painted roof and pillars over it
  const cabin = (y, w, d, z, r) => [y, w, d, r, z], levels = [cabin(0.78, 1.6, 2.3, 0.22, 0.28), cabin(1.28, 1.34, 1.72, 0.26, 0.24)];
  const ring = ([y, w, d, r, z], s = 1) => { const p = []; const hw = w / 2 * s - r, hd = d / 2 * s - r; for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 3; i++) { const a = (a0 + i / 3) * Math.PI / 2; p.push([sx * hw + Math.cos(a) * r, y, z + sz * hd + Math.sin(a) * r]); } return p; };
  g.paint('#26304a'); g.skin(levels.map(l => ring(l)));
  g.paint(body); g.skin([ring([1.26, 1.4, 1.78, 0.25, 0.26]), ring([1.33, 1.42, 1.8, 0.26, 0.26]), ring([1.39, 1.3, 1.66, 0.26, 0.26]), ring([1.41, 1.0, 1.3, 0.24, 0.26])], { capStart: true, capEnd: true });
  for (const sx of [-1, 1]) for (const [z0, z1] of [[-0.86, -0.54], [0.3, 0.27], [1.3, 1.06]]) g.tube([[sx * 0.77, 0.78, z0], [sx * 0.665, 1.29, z1]], 0.035, 6);
  g.paint('#8fb6e6'); for (const s of [-1, 1]) g.quad(...(s > 0 ? [[0.62, 0.85, -0.925], [0.2, 0.85, -0.925], [0.26, 1.22, -0.655], [0.44, 1.22, -0.655]] : [[-0.1, 0.85, -0.925], [-0.3, 0.85, -0.925], [-0.14, 1.22, -0.655], [0.02, 1.22, -0.655]]));
  for (const sx of [-1, 1]) for (const z of [-1.18, 1.18]) {
    g.at(sx * 0.82, 0.32, z, { rz: Math.PI / 2 }, () => { g.paint('#2a2630'); g.cyl(0, -0.13, 0, 0.32, 0.32, 0.26, 18); g.paint(CREAM); g.cyl(0, sx > 0 ? -0.155 : 0.125, 0, 0.2, 0.2, 0.03, 16); g.paint(STEEL); g.cyl(0, sx > 0 ? -0.17 : 0.13, 0, 0.09, 0.09, 0.04, 10); });
    g.paint(body.map(v => v * 0.8)); const arch = []; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; arch.push([sx * 0.94, 0.34 + Math.sin(a) * 0.4, z + Math.cos(a) * 0.4]); } g.tube(arch, 0.045, 6);
  }
  for (const s of [-1, 1]) {
    g.at(s * 0.64, 0.62, -1.88, { rx: -Math.PI / 2 }, () => { g.paint(STEEL); g.cyl(0, 0, 0, 0.17, 0.16, 0.06, 16); }); glow.paint([1.15, 1.0, 0.68]); glow.ball(s * 0.64, 0.62, -1.93, 0.125, 0.125, 0.035, 12);
    glow.paint([0.75, 0.07, 0.05]); glow.ball(s * 0.7, 0.62, 1.9, 0.1, 0.1, 0.04, 10); halo(s * 0.64, 0.62, -1.99, 0.55, [0.12, 0.1, 0.06]);
    g.paint(STEEL); g.box(s * 0.97, 0.62, 0.25, 0.03, 0.03, 0.16, 0.01); g.paint(body); g.at(s * 0.93, 0.86, -0.72, () => g.ball(0, 0, 0, 0.06, 0.055, 0.09, 8));
  }
  g.paint(STEEL); for (const s of [-1, 1]) g.box(0, 0.3, s * 1.93, 1.7, 0.12, 0.09, 0.03); for (let i = 0; i < 3; i++) g.box(0, 0.5 + i * 0.06, -1.94, 0.7, 0.025, 0.02, 0.006); g.paint('#f8f4e8'); g.box(0, 0.36, -1.985, 0.4, 0.1, 0.012, 0.004); g.box(0, 0.36, 1.985, 0.4, 0.1, 0.012, 0.004);
  // packed for mudik, the trip home
  g.paint(WALNUT, L.GRAIN); for (const x of [-0.42, 0, 0.42]) g.box(x, 1.43, 0.28, 0.05, 0.035, 1.3, 0.01); for (const z of [-0.2, 0.75]) g.box(0, 1.4, z, 1.1, 0.04, 0.05, 0.01);
  suitcase(g, -0.12, 1.465, -0.02, '#b5533c'); suitcase(g, 0.1, 1.465, 0.5, '#3f7f8a'); g.paint('#e8c078', L.FABRIC); g.box(-0.05, 1.68, 0.02, 0.5, 0.2, 0.36, 0.08);
}
function bench(g) {
  g.paint('#b5703f', L.GRAIN); for (const z of [-0.17, 0, 0.17]) g.box(0, 0.42, z, 1.46, 0.045, 0.145, 0.012); for (const y of [0.62, 0.8]) g.at(0, y, 0.235, { rx: 0.12 }, () => g.box(0, 0, 0, 1.46, 0.13, 0.035, 0.012));
  g.paint('#37404f'); for (const s of [-1, 1]) { g.box(s * 0.58, 0, -0.17, 0.06, 0.43, 0.06, 0.012); g.at(s * 0.58, 0, 0.19, { rx: 0.08 }, () => g.box(0, 0, 0, 0.06, 0.92, 0.05, 0.012)); g.box(s * 0.58, 0.37, 0, 0.055, 0.05, 0.42, 0.01); }
}
function rock(g, { rnd }) {
  const lump = (x, z, r, h, c) => { g.paint(c, L.CONCRETE); const p = rnd() * 6, rows = [], first = g.n, moss = rgb('#6fa35a');
    for (let j = 0; j <= 5; j++) { const e = -0.35 + (j / 5) * (Math.PI / 2 + 0.35), ring = []; for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, k = 1 + 0.16 * Math.sin(a * 2 + p) + 0.1 * Math.sin(a * 5 + j * 1.7 + p); ring.push([x + Math.cos(a) * r * Math.max(0.01, Math.cos(e)) * k, Math.sin(e) * h, z + Math.sin(a) * r * Math.max(0.01, Math.cos(e)) * k]); } rows.push(ring); } g.skin(rows);
    for (let i = first; i < g.n; i++) { const v = g.v, o = i * STRIDE, k = Math.max(0, Math.min(1, (v[o + 4] - 0.55) * 2.2 + 0.35 * Math.sin(v[o] * 9 + v[o + 2] * 7))); for (let q = 0; q < 3; q++) v[o + 6 + q] += (moss[q] - v[o + 6 + q]) * k; } };     // mossy tops
  lump(-0.04, 0.03, 0.42, 0.7, '#8d92a2'); lump(0.28, -0.24, 0.2, 0.3, '#a39c98'); lump(-0.3, -0.3, 0.15, 0.2, '#7d8794');
}
function lamp(g, { glow }) {
  g.paint('#2f3a4c'); g.lathe(0, 0, 0, [[0.16, 0], [0.16, 0.08], [0.1, 0.14], [0.09, 0.4], [0.055, 0.46], [0.045, 2.25], [0.08, 2.32], [0.05, 2.38]], 12); g.lathe(0, 2.38, 0, [[0.05, 0], [0.16, 0.05], [0.16, 0.08]], 6, { capEnd: true });
  glow.paint([2.1, 1.25, 0.5]); glow.lathe(0, 2.46, 0, [[0.12, 0], [0.18, 0.34]], 6); g.lathe(0, 2.8, 0, [[0.24, 0], [0.22, 0.03], [0.1, 0.13], [0.03, 0.17], [0.03, 0.22], [0.004, 0.27]], 6, { capStart: true });
  for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; g.tube([[Math.cos(a) * 0.125, 2.45, Math.sin(a) * 0.125], [Math.cos(a) * 0.19, 2.81, Math.sin(a) * 0.19]], 0.012, 4); }
}
function crate(g, { rnd }) {
  const one = (x, y, z, s, ry) => g.at(x, y, z, { ry }, () => {
    g.paint('#c08a55', L.GRAIN); g.box(0, 0.02, 0, s * 0.94, s * 0.96 - 0.02, s * 0.94, 0.01); g.paint('#8f5f3a', L.GRAIN); const t = 0.09, h = s / 2;
    for (const a of [0, 1, 2, 3]) g.at(0, 0, 0, { ry: a * Math.PI / 2 }, () => { for (const y0 of [0, s * 0.97 - t]) g.box(0, y0, -h + 0.02, s, t, 0.045, 0.01); g.box(-h + 0.045, 0, -h + 0.021, t, s * 0.97, 0.045, 0.01); g.at(0, s * 0.485, -h + 0.028, { rz: 0.78 }, () => g.box(0, -s * 0.52, 0, t, s * 1.04, 0.03, 0.006)); });
    for (const x0 of [-0.3, 0, 0.3]) g.box(x0 * s, s * 0.95, 0, s * 0.27, 0.03, s * 0.94, 0.008);
  });
  one(0, 0, 0, 0.9, 0.04 - rnd() * 0.08);
  if (rnd() < 0.6) { g.paint('#6fa85a'); g.ball(0.05, 1.02, 0.02, 0.2, 0.15, 0.2, 12); g.paint('#3f7a45'); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; g.tube([[0.05 + Math.cos(a) * 0.06, 1.165, 0.02 + Math.sin(a) * 0.06], [0.05 + Math.cos(a) * 0.2, 1.04, 0.02 + Math.sin(a) * 0.2]], 0.012, 4); } }   // watermelon
}
function flowers(g, { rnd }) {
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, r = 0.08 * Math.sqrt(i), x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.2 + rnd() * 0.17, c = pick(rnd, ['#ff7a5c', '#ffd25e', '#ff9ec4', '#fff2dc', '#c79bff']);
    g.paint('#5a9a4c', L.FLAT, 0.02); g.thin(() => g.quad([x - 0.007, 0, z], [x + 0.007, 0, z], [x + 0.015, h, z], [x + 0.005, h, z])); for (let k = 0; k < 2; k++) g.leaf(x, h * 0.3, z, Math.cos(a + k * 3), 0.8, Math.sin(a + k * 3), 0.13, rnd);
    g.paint(c, L.FLAT, 0.03); for (let k = 0; k < 5; k++) {               // five flat petals
      const at = (b, r, y) => [x + 0.01 + Math.cos(b) * r, h + y, z + Math.sin(b) * r], b = k / 5 * 6.283, p = [at(b, 0.008, 0), at(b + 0.55, 0.045, 0.012), at(b, 0.07, 0.004), at(b - 0.55, 0.045, 0.012)];
      g.thin(() => g.quad(...p));
    }
    g.paint('#ffb52e', L.FLAT, 0.03); g.box(x + 0.01, h, z, 0.03, 0.016, 0.03, 0, g.simple ? 'blrfk' : 'b');
  }
}
const MODELS = { bed, wardrobe, bathtub, laundry, sofa, armchair, table, counter, stove, fridge, toilet, sink, bookshelf, tv, plant, rug, bush, bin, doghouse, tree, car, bench, rock, lamp, crate, flowers };

// ---- moving parts ----------------------------------------------------------------------
// pose(o, open 0..1, shake -1..1 wobble) sets the part's local transform on a dummy Object3D that starts reset at `at`.
// Geometry is tinted per instance, so tintable surfaces are painted near-white. thin = made of leaves or cloth.
const MOVERS = {
  bed: [{
    at: [0, 0.46, 0.34],
    build(g) {
      g.paint('#ffffff', L.STARS); g.loft(0, -0.12, -0.66, [[0, 1.46, 1.22, 0.1], [0.16, 1.47, 1.24, 0.12], [0.2, 1.36, 1.14, 0.12], [0.205, 0.9, 0.7, 0.1]], { capEnd: true });
      g.box(0, 0.0, -0.09, 1.475, 0.1, 0.2, 0.045);
      g.paint([0.72, 0.72, 0.72], L.STRIPES); g.box(0, -0.06, -1.05, 1.478, 0.135, 0.22, 0.03);
    },
    pose(o, open, shake) { o.rotation.x = open * 0.55 + Math.abs(shake) * 0.07; o.rotation.z = shake * 0.03; o.scale.y = 1 + Math.abs(shake) * 0.35; },
  }],
  wardrobe: [-1, 1].map(s => ({
    at: [s * 0.71, 0.1, -0.44],
    build(g) {
      const x = -s * 0.354; g.paint('#ffffff', L.GRAIN); g.box(x, 0, 0, 0.703, 1.86, 0.05, 0.012);
      g.paint([0.8, 0.8, 0.8], L.GRAIN); for (const [y, h] of [[0.12, 0.68], [0.92, 0.82]]) g.box(x, y, -0.02, 0.5, h, 0.035, 0.018);
      g.paint(BRASS); g.ball(-s * 0.63, 0.92, -0.055, 0.032, 0.032, 0.032, 8);
    },
    pose(o, open, shake) { o.rotation.y = s * (-open * 1.85 - Math.abs(shake) * 0.14); },
  })),
  bathtub: [{                                     // drawn back to the wall: anywhere else it hangs between the camera and a kid beside the tub
    at: [-0.97, 0, 0.41], thin: true, tint: () => '#ffffff',
    build(g) { g.at(0, 0, 0, { ry: Math.PI / 2 }, () => { g.paint('#f3f8f4', L.FABRIC); curtain(g, 0.18, 0, 0.36, 2.0, 0.3, 0.05, 6, 1); g.paint('#5cb8c9', L.FABRIC); curtain(g, 0.18, 0.004, 0.37, 0.62, 0.42, 0.05, 6, 1); g.paint(BRASS); for (let i = 0; i < 7; i++) g.ball(0.02 + i * 0.053, 2.015, 0, 0.022, 0.026, 0.022, 5); }); },
    pose(o, open, shake) { o.scale.z = 1 - open * 0.4 + shake * 0.12; o.rotation.z = shake * 0.06; },
  }],
  laundry: [{
    at: [0, 0.8, 0.4], tint: () => '#ffffff',
    build(g) { g.paint('#d9a566', L.FABRIC); g.loft(0, 0.02, -0.4, [[0, 0.94, 0.94, 0.24], [0.05, 0.97, 0.97, 0.25], [0.1, 0.8, 0.8, 0.24], [0.135, 0.45, 0.45, 0.2], [0.14, 0.2, 0.2, 0.09]]); g.paint('#a06c3b'); g.tube([[-0.09, 0.14, -0.4], [-0.07, 0.2, -0.4], [0.07, 0.2, -0.4], [0.09, 0.14, -0.4]], 0.018, 6); },
    pose(o, open, shake) { o.rotation.x = open * 1.15 + Math.abs(shake) * 0.2; o.position.y += Math.abs(shake) * 0.03; },
  }],
  bin: [{
    at: [0, 1.1, 0.44], tint: () => '#ffffff',
    build(g) { g.paint('#e9b23f'); g.loft(0, 0, -0.45, [[0, 0.94, 0.96, 0.12], [0.04, 0.96, 0.98, 0.13], [0.09, 0.82, 0.84, 0.12], [0.11, 0.5, 0.52, 0.1]]); g.paint('#c98f26'); g.box(0, 0.08, -0.45, 0.4, 0.035, 0.5, 0.012); g.box(0, 0.02, -0.93, 0.3, 0.035, 0.05, 0.012); },
    pose(o, open, shake) { o.rotation.x = open * 1.7 + Math.abs(shake) * 0.24; },
  }],
  bush: [{
    at: [0, 0, 0], thin: true, tint: rnd => pick(rnd, BUSH_GREENS),
    build(g) {
      const rnd = rng(9), c = [[0.42, 0.42, 0.42], [1.25, 1.25, 1.15]];
      for (const [x, y, z, r] of [[0, 0.78, 0, 0.55], [-0.34, 0.5, 0.18, 0.42], [0.36, 0.52, 0.1, 0.42], [0.05, 0.46, -0.36, 0.42], [-0.02, 0.48, 0.36, 0.38], [-0.3, 0.42, -0.26, 0.36]]) g.foliage(x, y, z, r, r * 0.9, r, c, rnd, { leaves: 36, leaf: 0.15, sway: 0.02, seg: 10 });
      for (let i = 0; i < 16; i++) { const a = rnd() * 6.283, h = 0.45 + rnd() * 0.7, r = h > 0.85 ? 0.42 : 0.72; g.paint([2.6, 0.75, 0.6], L.FLAT, 0.03); g.ball(Math.cos(a) * r, h, Math.sin(a) * r, 0.035, 0.035, 0.035, 5); }
    },
    pose(o, open, shake) { o.scale.set(1 + open * 0.12 + Math.abs(shake) * 0.05, 1 - open * 0.1 + shake * 0.07, 1 + open * 0.12 + Math.abs(shake) * 0.05); o.rotation.x = shake * 0.1; o.rotation.z = shake * 0.13; },
  }],
  doghouse: [{
    at: [0, 0.72, -0.49], tint: rnd => pick(rnd, FABRICS),
    build(g) { g.paint('#ffffff', L.STRIPES); for (const x of [-0.143, 0.143]) g.box(x, -0.58, 0, 0.275, 0.6, 0.02, 0.006); g.paint([0.6, 0.6, 0.6], L.FABRIC); g.box(0, -0.01, 0, 0.58, 0.04, 0.03, 0.01); },
    pose(o, open, shake) { o.rotation.x = -open * 1.25 + shake * 0.3; },
  }],
};

const SHAKE = { soft: { time: 0.7, amp: 0.45 }, strong: { time: 1.0, amp: 1.0 } };

/**
 * Builds every prop of the level. Static geometry goes into g (lit surfaces) and glow (emissive). Only what stands
 * outdoors throws a shadow: indoors the roof keeps the moon out and the light grid darkens the feet of things.
 * Returns { group, update(dt), shake(spotId, strong), open(spotId, bool), setBroken(propId, bool), dispose }.
 */
export function buildProps(level, { g, glow, halo, damage, material, leafy, shadows }) {
  const group = new THREE.Group(), kinds = new Map(), bySpot = new Map(), byProp = new Map(), kitchen = pick(rng(level.seed + 17), ['#4fa08f', '#e9b25a', '#d9705a', '#6f94c4']);
  for (const p of level.props) {
    const rnd = rng(level.seed * 31 + p.id * 977 + 5), cell = Math.floor(p.x / 0.5) + Math.floor(p.z / 0.5) * level.size, room = level.rooms[level.roomId[cell]]?.kind;
    const tint = p.type === 'wardrobe' ? pick(rnd, WARDROBES) : pick(rnd, FABRICS);
    const base = new THREE.Matrix4().makeRotationY(p.rot * Math.PI / 2).setPosition(p.x, 0, p.z);
    const put = (x, y, z, size, color) => { const v = new THREE.Vector3(x, y, z).applyMatrix4(base); halo(v.x, v.y, v.z, size, color); };
    damage.use(damage.tag(damage.prop[p.id]));
    for (const b of [g, glow]) { b.stack.push(b.m); b.m = base; }
    g.cast = !room && p.type !== 'flowers';
    MODELS[p.type](g, { rnd, room, tone: p.type === 'counter' ? kitchen : tint, glow, halo: put, outdoor: !room });
    for (const b of [g, glow]) b.m = b.stack.pop();
    g.cast = true;
    (MOVERS[p.type] ?? []).forEach((part, i) => {
      const key = p.type + i;
      if (!kinds.has(key)) kinds.set(key, { part, items: [], outdoor: !room });
      const state = bySpot.get(p.spot) ?? { base, open: 0, target: 0, shakeT: 0, shake: SHAKE.soft, moving: true, broken: false, slots: [] };
      if (p.spot >= 0) bySpot.set(p.spot, state);
      byProp.set(p.id, state);
      const kind = kinds.get(key);
      state.slots.push({ kind, index: kind.items.length });
      kind.items.push({ state, tint: part.tint ? part.tint(rnd) : tint });
    });
  }
  damage.use(0);
  const dummy = new THREE.Object3D(), m = new THREE.Matrix4(), states = new Set();
  for (const kind of kinds.values()) {
    const b = new Geo(1024, g.simple); kind.part.build(b);
    kind.mesh = new THREE.InstancedMesh(b.build(), kind.part.thin ? leafy : material, kind.items.length);
    kind.mesh.castShadow = shadows && kind.outdoor; kind.mesh.receiveShadow = shadows; kind.mesh.frustumCulled = false;
    kind.items.forEach((it, i) => { kind.mesh.setColorAt(i, new THREE.Color(it.tint)); states.add(it.state); });
    group.add(kind.mesh);
  }
  const place = s => {
    const k = s.shakeT > 0 ? s.shakeT / s.shake.time : 0, wobble = k ? Math.sin((1 - k) * s.shake.time * 38) * k * s.shake.amp : 0, open = s.open * s.open * (3 - 2 * s.open);
    for (const { kind, index } of s.slots) {
      dummy.position.set(...kind.part.at); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      kind.part.pose(dummy, open, wobble); if (s.broken) dummy.scale.setScalar(0); dummy.updateMatrix();
      kind.mesh.setMatrixAt(index, m.multiplyMatrices(s.base, dummy.matrix)); kind.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  return {
    group,
    update(dt) {
      for (const s of states) {
        if (!s.moving) continue;
        s.shakeT = Math.max(0, s.shakeT - dt);
        const d = s.target - s.open, v = dt * 4.5; s.open = Math.abs(d) <= v ? s.target : s.open + Math.sign(d) * v;
        place(s); s.moving = s.shakeT > 0 || s.open !== s.target;
      }
    },
    shake(id, strong) { const s = bySpot.get(id); if (s) { s.shake = strong ? SHAKE.strong : SHAKE.soft; s.shakeT = s.shake.time; s.moving = true; } },
    open(id, on) { const s = bySpot.get(id); if (s) { s.target = on ? 1 : 0; s.moving = true; } },
    /** Show or remove the moving parts of a prop. */
    setBroken(id, on) { const s = byProp.get(id); if (s && s.broken !== on) { s.broken = on; s.moving = true; } },
    dispose() { for (const k of kinds.values()) { k.mesh.geometry.dispose(); k.mesh.dispose(); } },
  };
}
export const PROP_MODELS = Object.keys(MODELS);
