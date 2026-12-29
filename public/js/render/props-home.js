// Furniture of an ordinary American house. Same rules as in props.js; `style` = what this room is made of (props-kit.js roomStyle).
// wall = false: there is a window or a door behind, so nothing hangs there. Kitchen cabinets on the wall are part of the house (world-house.js).
import { LAYER as L } from './world-textures.js';
import { rgb } from './world-geo.js';
import { WOOD, METAL, CLOTH, CERAMIC, PAPER, STONE, SCREEN, SOIL, TERRACOTTA, WICKER, RUBBER } from './world-look.js';
import { pick, panel, knob, handle, leg, cushion, pillow, books, bookStack, photo, mug, folded, tableLamp, LIGHT, DEEP } from './props-kit.js';

const LEAF = ['#3f7a45', '#56904b', '#75a656'], BOOKS = ['#7a3530', '#2f4562', '#3f5a48', '#8b6a35', '#5a4634', '#a9a08c', '#6d4a5c', '#34373d', '#b0613f', '#4f6f86'];

// ---- to sit on ------------------------------------------------------------------------------------
function sofa(g, o) { couch(g, 1.98, 3, o); }
function armchair(g, o) { if (o.style.dice < 0.45 || o.room === 'bedroom') couch(g, 0.96, 1, o); else recliner(g, o); }
/** Rolled or square arms, loose cushions with a gap between them, wooden feet. */
function couch(g, w, seats, { rnd, room, style }) {
  const c = style.cloth[seats > 1 ? 0 : room === 'living' && style.dice < 0.2 ? 0 : 1], soft = LIGHT(c, 1.08), rolled = style.dice * 7 % 1 < 0.5, A = rolled ? 0.2 : 0.17, inner = w - A * 2 - 0.02, F = L.FABRIC;
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [-0.36, 0.36]) leg(g, x, z, 0.12, 0.028, style.wood, x > 0 ? 0.012 : -0.012, z > 0 ? 0.01 : -0.01);
  g.paint(DEEP(c, 0.86), F); g.box(0, 0.11, 0.0, w - 0.06, 0.19, 0.86, 0.02);
  g.paint(c, F); g.loft(0, 0.12, 0.36, [[0, w - 0.05, 0.18, 0.05], [0.56, w - 0.05, 0.18, 0.06], [0.66, w - 0.09, 0.16, 0.07], [0.7, w - 0.2, 0.07, 0.03]], { capEnd: true });
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - A / 2);
    if (rolled) { g.paint(c, F); g.box(x, 0.11, -0.03, A - 0.05, 0.42, 0.84, 0.02); g.at(x, 0.55, -0.445, { rx: Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.1, 0.1, 0.86, 12)); } else { g.paint(c, F); g.box(x, 0.11, -0.02, A, 0.5, 0.86, 0.035); }
  }
  const n = seats, W = inner / n;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * W; cushion(g, x, 0.295, -0.09, W - 0.012, 0.16, 0.68, 0.055, F, soft);
    g.at(x, 0.45, 0.2, { rx: 0.2 }, () => cushion(g, 0, 0, 0, W - 0.02, 0.4, 0.17, 0.06, F, LIGHT(c, 1.03)));
  }
  const throwPillow = (x, color, layer, rz) => pillow(g, x, 0.6, -0.02, 0.36, rz, 0.36, color, layer);
  if (n > 1) {
    throwPillow(-inner / 2 + 0.17, style.accent[0], F, 0.2); throwPillow(inner / 2 - 0.17, style.accent[1], L.STRIPES, -0.24);
    if (rnd() < 0.7) { const x = -w / 2 + A / 2, top = rolled ? 0.655 : 0.615; g.paint(style.accent[2] ?? CLOTH.oatmeal, L.QUILT); g.box(x, top, -0.05, A + 0.05, 0.016, 0.42, 0, 'b'); g.box(x - A / 2 - 0.012, top - 0.3, -0.05, 0.014, 0.31, 0.42, 0, 't'); g.box(x + A / 2 + 0.012, top - 0.16, -0.05, 0.014, 0.17, 0.42, 0, 't'); }      // a blanket over the arm
  } else if (rnd() < 0.7) throwPillow(0.08, style.accent[0], F, 0.12);
}
/** The chair in front of the television: padded in rolls, foot rest folded away, lever at the side. */
function recliner(g, { style, rnd }) {
  const c = rnd() < 0.5 ? CLOTH.leather : style.cloth[1], F = c === CLOTH.leather ? L.FLAT : L.FABRIC, soft = LIGHT(c, 1.12);
  g.paint(DEEP(c, 0.55), F); g.box(0, 0.02, 0.02, 0.78, 0.12, 0.78, 0);
  g.paint(DEEP(c, 0.88), F); g.box(0, 0.12, 0.03, 0.86, 0.2, 0.8, 0.025);
  for (const s of [-1, 1]) g.loft(s * 0.375, 0.1, -0.02, [[0, 0.18, 0.82, 0.05], [0.4, 0.19, 0.84, 0.06], [0.48, 0.21, 0.86, 0.08], [0.54, 0.16, 0.8, 0.06]], { capEnd: true });
  cushion(g, 0, 0.29, -0.09, 0.56, 0.17, 0.68, 0.07, F, soft); g.at(0, 0.13, -0.4, { rx: 0.05 }, () => cushion(g, 0, 0, 0, 0.55, 0.19, 0.1, 0.04, F, soft));
  g.at(0, 0.42, 0.24, { rx: 0.17 }, () => { g.paint(c, F); g.box(0, -0.1, 0.09, 0.66, 0.68, 0.12, 0.03); cushion(g, 0, 0.0, 0, 0.57, 0.21, 0.16, 0.06, F, soft); cushion(g, 0, 0.21, 0, 0.6, 0.2, 0.18, 0.07, F, soft); cushion(g, 0, 0.41, 0.005, 0.63, 0.19, 0.2, 0.08, F, soft); });
  g.paint(style.wood, L.GRAIN); g.at(-0.485, 0.3, -0.12, { rx: 0.4 }, () => g.box(0, 0, 0, 0.022, 0.16, 0.035, 0));
}
/** Wooden chair with slats, seat at the origin, its back towards +Z. */
function chair(g, x, z, ry, color) {
  g.at(x, 0, z, { ry }, () => {
    g.paint(color, L.GRAIN); const S = g.simple; g.box(0, 0.44, 0, 0.4, 0.032, 0.38, 0, S ? 'b' : '');
    for (const s of [-1, 1]) { g.box(s * 0.17, 0, -0.16, 0.034, 0.44, 0.034, 0, 'bt'); g.at(s * 0.175, 0, 0.165, { rx: 0.07 }, () => g.box(0, 0, 0, 0.034, 0.93, 0.03, 0, 'b')); }
    for (const [y, h] of S ? [[0.72, 0.17]] : [[0.84, 0.075], [0.71, 0.055], [0.59, 0.055]]) g.box(0, y, 0.175 + (y - 0.4) * 0.06, 0.34, h, 0.018, 0, 'lr');
    if (!S) { g.box(0, 0.2, -0.16, 0.31, 0.03, 0.018, 0, 'lr'); for (const s of [-1, 1]) g.box(s * 0.17, 0.26, 0, 0.018, 0.026, 0.3, 0, 'fk'); }
  });
}

/** A chair that is a thing of its own: at the dining table, before a desk. It looks at the table, pushed in a little. */
function seat(g, o) {
  const { style, room } = o; if (room === 'study') return officeChair(g, o); const S = g.simple, z = -0.07, c = room === 'dining' && style.dice > 0.7 ? WOOD.painted : style.wood;
  if (room === 'dining' && style.dice < 0.3) {    // padded, with a high back
    for (const x of [-0.18, 0.18]) for (const s of [-1, 1]) leg(g, x, z + s * 0.17, 0.4, 0.024, style.wood, x > 0 ? 0.012 : -0.012, s * 0.015); const F = style.cloth[1];
    g.paint(F, L.FABRIC); g.box(0, 0.36, z, 0.43, 0.07, 0.42, 0.018); cushion(g, 0, 0.42, z - 0.01, 0.44, 0.07, 0.41, 0.04, L.FABRIC, LIGHT(F, 1.05)); g.at(0, 0.4, z + 0.185, { rx: 0.1 }, () => g.loft(0, 0, 0, [[0, 0.42, 0.065, 0.02], [0.5, 0.44, 0.07, 0.03], [0.56, 0.36, 0.045, 0.02]], { capEnd: true })); return;
  }
  chair(g, 0, z, 0, c); cushion(g, 0, 0.472, z - 0.005, 0.37, 0.035, 0.34, 0.03, L.FABRIC, style.cloth[1]);
}
/** The swivel chair at a desk: five castors, a padded seat with arms. */
function officeChair(g, { style }) {
  const c = style.dice < 0.6 ? CLOTH.leather : CLOTH.charcoal, F = c === CLOTH.leather ? L.FLAT : L.FABRIC, S = g.simple;
  g.at(0, 0, 0, { ry: 0.18 }, () => {
    g.paint(RUBBER); for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 0.3, x = Math.cos(a), z = Math.sin(a); g.tube([[0, 0.13, 0], [x * 0.215, 0.075, z * 0.215]], [0.028, 0.018], 5); g.ball(x * 0.215, 0.03, z * 0.215, 0.026, 0.03, 0.026, 6); }
    g.paint(METAL.steel); g.cyl(0, 0.1, 0, 0.026, 0.026, 0.28, 8); g.paint(RUBBER); g.box(0, 0.37, 0, 0.26, 0.035, 0.26, 0);
    cushion(g, 0, 0.4, -0.02, 0.45, 0.085, 0.44, 0.05, F, c); g.paint(RUBBER); g.tube([[0, 0.39, 0.1], [0, 0.4, 0.235], [0, 0.62, 0.235]], 0.02, 5);
    g.at(0, 0.53, 0.185, { rx: 0.1 }, () => { cushion(g, 0, 0, 0, 0.42, 0.44, 0.075, 0.05, F, LIGHT(c, 1.06)); if (!S) { g.paint(DEEP(c, 0.7), F); for (const y of [0.15, 0.29]) g.box(0, y, -0.0385, 0.36, 0.008, 0.002, 0, 'kbtlr'); } });
    for (const s of [-1, 1]) { g.paint(RUBBER); g.tube([[s * 0.17, 0.39, 0.02], [s * 0.245, 0.42, 0.02], [s * 0.245, 0.6, 0.02]], 0.013, 4); g.box(s * 0.245, 0.6, -0.02, 0.045, 0.026, 0.24, 0); }
  });
}

// ---- tables -----------------------------------------------------------------------------------------
function table(g, o) {
  if (o.outdoor) return picnic(g, o); if (o.room === 'dining') return diningTable(g, o); if (o.room === 'kitchen') return (o.style.dines ? workTable : breakfast)(g, o); if (o.room !== 'study' && o.room !== 'bedroom') return coffee(g, o);
  g.at(0, 0, 0, { ry: o.seats?.some(q => q[1] > 0.6) ? Math.PI : 0 }, () => desk(g, o));       // the knees go where the chair stands
}
/** Plate, knife and fork on a mat; (x, z) = its middle, ry = turned towards the one who eats there (0 = he sits at -z). */
function setting(g, x, z, y, ry, cloth) {
  g.at(x, y, z, { ry }, () => {
    g.paint(cloth, L.FABRIC); g.box(0, 0, 0, 0.42, 0.004, 0.29, 0, 'b'); g.paint(CERAMIC); g.lathe(0, 0.004, 0, [[0.055, 0], [0.112, 0.012], [0.118, 0.018], [0.075, 0.009]], 14, { capEnd: true });
    if (!g.simple) { g.paint(METAL.chrome); for (const [k, l] of [[-1, 0.15], [1, 0.16]]) g.box(k * 0.155, 0.004, 0, 0.012, 0.004, l, 0, 'b'); }
  });
}
/** The table of the dining room, for two to six; its chairs are things of their own (seat), laid for those who have one. */
function diningTable(g, { rnd, style, seats = [] }) {
  const c = style.wood, y = 0.75, S = g.simple, trestle = style.dice < 0.4;
  g.paint(c, L.GRAIN); g.box(0, 0.712, 0, 1.96, 0.038, 0.96, 0.016); g.box(0, 0.63, 0, trestle ? 1.3 : 1.76, 0.085, trestle ? 0.1 : 0.76, 0, 'tb');
  if (trestle) { for (const s of [-1, 1]) { const x = s * 0.62; g.box(x, 0.0, 0, 0.1, 0.07, 0.74, 0.016); g.box(x, 0.07, 0, 0.09, 0.5, 0.17, 0, 'tb'); g.box(x, 0.57, 0, 0.1, 0.142, 0.8, 0, 't'); } g.box(0, 0.24, 0, 1.2, 0.09, 0.05, 0, 'lr'); }
  else for (const x of [-0.87, 0.87]) for (const z of [-0.37, 0.37]) { g.box(x, 0.56, z, 0.09, 0.155, 0.09, 0, 't'); g.lathe(x, 0, z, [[0.025, 0], [0.038, 0.05], [0.028, 0.09], [0.047, 0.4], [0.034, 0.47], [0.047, 0.5], [0.04, 0.56]], 8); }
  g.paint(style.cloth[0], L.STRIPES); g.box(0, y, 0, 1.5, 0.004, 0.25, 0, 'b');              // runner
  for (const [x, z] of seats) { const end = Math.abs(x) > 1.1; setting(g, end ? Math.sign(x) * 0.76 : x, end ? Math.max(-0.25, Math.min(0.25, z)) : Math.sign(z) * 0.31, y, end ? (x > 0 ? -Math.PI / 2 : Math.PI / 2) : z > 0 ? Math.PI : 0, style.cloth[1]); }
  if (rnd() < 0.5) {                              // flowers from the garden
    g.paint(style.accent[1]); g.lathe(0, y + 0.004, 0, [[0.05, 0], [0.075, 0.07], [0.04, 0.17], [0.055, 0.21]], 10); const bloom = pick(rnd, ['#d98a9a', '#e8c85a', '#f2efe6', '#b9476a']);
    for (let i = 0; i < (S ? 7 : 12); i++) { const a = i * 2.4, k = 0.05 + (i % 3) * 0.035, h = 0.34 + (i % 4) * 0.035; g.paint(LEAF[i % 3], L.FLAT, 0.004); g.leaf(0, y + 0.2, 0, Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5, 0.2, rnd); g.paint(bloom); g.ball(Math.cos(a) * k * 1.5, y + h, Math.sin(a) * k * 1.5, 0.036, 0.028, 0.036, 6); }
  } else {
    fruitBowl(g, 0, y + 0.004, 0, style.accent[0]); for (const s of [-1, 1]) { g.paint(METAL.brass); g.lathe(s * 0.36, y + 0.004, 0, [[0.045, 0], [0.012, 0.02], [0.012, 0.13], [0.024, 0.15]], 8); g.paint(CERAMIC); g.cyl(s * 0.36, y + 0.15, 0, 0.012, 0.011, 0.17, 6); }
  }
}
function fruitBowl(g, x, y, z, color) {
  g.paint(color); g.lathe(x, y, z, [[0.06, 0], [0.075, 0.015], [0.14, 0.07], [0.15, 0.085], [0.138, 0.08], [0.06, 0.03]], 14, { capEnd: true });
  for (const [i, q] of ['#b0382c', '#c98a2e', '#8fa845', '#b0382c'].entries()) { g.paint(q); g.ball(x + Math.cos(i * 2.1) * 0.06 * (i < 3), y + 0.085 + (i > 2 ? 0.045 : 0), z + Math.sin(i * 2.1) * 0.06 * (i < 3), 0.043, 0.04, 0.043, 6); }
}
/** The work table in the middle of a kitchen: a thick wooden top on a painted frame, pots and baskets on the shelf below. */
function workTable(g, { rnd, style }) {
  const c = style.paint, G = c === WOOD.oak ? L.GRAIN : L.FLAT, y = 0.76, S = g.simple;
  g.paint(WOOD.maple, L.GRAIN); g.box(0, 0.7, 0, 1.94, 0.06, 0.94, 0.016); g.paint(c, G); g.box(0, 0.54, 0, 1.76, 0.16, 0.78, 0, 'tb'); for (const x of [-0.86, 0.86]) for (const z of [-0.37, 0.37]) g.box(x, 0, z, 0.085, 0.7, 0.085, 0, 'tb');
  for (const s of [-1, 1]) g.at(0, 0, 0, { ry: s > 0 ? 0 : Math.PI }, () => { for (const x of [-0.55, 0, 0.55]) { panel(g, x, 0.548, -0.391, 0.52, 0.143, c, G, { rail: 0.025, back: 0 }); knob(g, x, 0.62, -0.391, style.metal); } });
  g.paint(WOOD.maple, L.GRAIN); for (const z of S ? [0] : [-0.27, -0.09, 0.09, 0.27]) g.box(0, 0.15, z, 1.7, 0.025, S ? 0.72 : 0.155, 0, 'lr');
  g.paint(WICKER, L.WICKER); for (const x of [-0.57, 0.6]) g.box(x, 0.175, 0, 0.42, 0.2, 0.52, 0.02);
  g.paint(DEEP(style.accent[0], 0.85)); g.lathe(0.05, 0.175, -0.1, [[0.15, 0], [0.16, 0.13], [0.165, 0.135], [0.1, 0.17], [0.02, 0.18]], 14); g.paint(RUBBER); g.ball(0.05, 0.365, -0.1, 0.025, 0.018, 0.025, 6); for (const s of [-1, 1]) g.box(0.05 + s * 0.175, 0.27, -0.1, 0.04, 0.016, 0.07, 0);          // the big pot
  g.paint(WOOD.walnut, L.GRAIN); g.at(-0.42, y, 0.08, { ry: 0.2 }, () => g.box(0, 0, 0, 0.44, 0.022, 0.28, 0, 'b')); g.paint('#c98d4d'); g.at(-0.46, y + 0.022, 0.08, { ry: 0.5 }, () => g.loft(0, 0, 0, [[0, 0.24, 0.1, 0.04], [0.05, 0.26, 0.12, 0.05], [0.09, 0.2, 0.06, 0.03]], { capEnd: true }));      // bread on its board
  fruitBowl(g, 0.38, y, 0.02, style.accent[1]); if (rnd() < 0.6) { g.paint(CERAMIC); g.lathe(0.74, y, -0.2, [[0.05, 0], [0.065, 0.06], [0.05, 0.15], [0.056, 0.17]], 10, { capEnd: true }); for (let i = 0; i < 3; i++) { g.paint(i % 2 ? WOOD.maple : WOOD.oak); g.at(0.74, y + 0.05, -0.2, { rz: (i - 1) * 0.2, rx: (i % 2) * 0.2 }, () => { g.box(0, 0, 0, 0.012, 0.2, 0.01, 0, 'b'); g.box(0, 0.19, 0, 0.04, 0.06, 0.012, 0); }); } }
}
/** A kitchen table with four chairs pushed under it. */
function breakfast(g, { rnd, style }) {
  const c = style.wood, y = 0.75, painted = rnd() < 0.4 ? WOOD.painted : c;
  g.paint(c, L.GRAIN); g.box(0, 0.712, 0, 1.94, 0.038, 0.78, 0.016); g.paint(painted, L.GRAIN); g.box(0, 0.63, 0, 1.76, 0.085, 0.62, 0, 'tb');
  for (const x of [-0.86, 0.86]) for (const z of [-0.29, 0.29]) { g.box(x, 0.56, z, 0.08, 0.155, 0.08, 0, 't'); g.lathe(x, 0, z, [[0.022, 0], [0.034, 0.05], [0.025, 0.09], [0.042, 0.4], [0.03, 0.47], [0.043, 0.5], [0.036, 0.56]], 8); }
  for (const x of [-0.45, 0.45]) { chair(g, x, 0.33, 0, painted); chair(g, x, -0.33, Math.PI, painted); }
  for (const x of [-0.45, 0.45]) for (const s of [-1, 1]) setting(g, x, s * 0.235, y, s > 0 ? Math.PI : 0, style.cloth[0]);
  fruitBowl(g, 0, y, 0, style.accent[0]);
}
/** Low table on the rug in front of the sofa, 1 m long. */
function coffeeTable(g, { rnd, style }) {
  const c = style.wood, y = 0.45, S = g.simple, slim = style.dice > 0.55;
  g.paint(c, L.GRAIN); g.box(0, 0.415, 0, 0.98, 0.035, 0.49, 0.016);
  if (slim) { g.box(0, 0.36, 0, 0.8, 0.055, 0.36, 0, 'tb'); for (const x of [-0.41, 0.41]) for (const z of [-0.17, 0.17]) leg(g, x, z, 0.415, 0.024, c, x > 0 ? 0.045 : -0.045, z > 0 ? 0.04 : -0.04); }
  else { for (const x of [-0.45, 0.45]) for (const z of [-0.205, 0.205]) g.box(x, 0, z, 0.055, 0.415, 0.055, 0, 'tb'); g.box(0, 0.35, 0, 0.86, 0.065, 0.4, 0, 'tb'); g.box(0, 0.12, 0, 0.88, 0.022, 0.42, 0); bookStack(g, -0.2, 0.142, 0, 3, rnd, [CLOTH.sky, PAPER, CLOTH.brick], 0.28, 0.21); if (!S) { g.paint(WICKER, L.WICKER); g.box(0.21, 0.142, 0, 0.32, 0.13, 0.28, 0.016); } }
  bookStack(g, 0.3, y, 0.04, 2, rnd, BOOKS, 0.27, 0.2); g.paint(DEEP(c, 0.8), L.GRAIN); g.box(-0.17, y, 0, 0.4, 0.014, 0.28, 0, 'b'); if (!S) for (const s of [-1, 1]) { g.box(-0.17, y, s * 0.135, 0.4, 0.035, 0.012, 0, 'b'); g.box(-0.17 + s * 0.195, y, 0, 0.012, 0.035, 0.27, 0, 'b'); }
  g.paint(CERAMIC); g.cyl(-0.28, y + 0.014, 0.05, 0.042, 0.042, 0.08, 10); mug(g, -0.09, y + 0.014, 0.04, style.accent[0]); g.paint(RUBBER); g.at(-0.16, y + 0.014, -0.075, { ry: 1.2 }, () => g.box(0, 0, 0, 0.042, 0.016, 0.16, 0, 'b'));          // candle, mug, remote control
}
/** Low table of the living room. */
function coffee(g, { rnd, style }) {
  const c = style.wood, y = 0.545;
  g.paint(c, L.GRAIN); g.box(0, 0.5, 0, 1.7, 0.045, 0.84, 0.018); g.box(0, 0.42, 0, 1.54, 0.08, 0.7, 0, 'tb'); g.box(0, 0.15, 0, 1.52, 0.028, 0.68, 0);
  for (const x of [-0.76, 0.76]) for (const z of [-0.34, 0.34]) g.box(x, 0, z, 0.075, 0.5, 0.075, 0, 'tb');
  g.paint(DEEP(c, 0.55)); if (!g.simple) for (const s of [-1, 1]) for (const [a, b] of [[0.02, 0.7], [-0.7, -0.02]]) g.box((a + b) / 2, 0.43, s * 0.351, b - a, 0.06, 0.003, 0, s > 0 ? 'fbtlr' : 'kbtlr');
  for (const x of [-0.36, 0.36]) knob(g, x, 0.462, -0.352, style.metal);
  bookStack(g, 0.5, y, 0.1, 3, rnd, BOOKS, 0.3, 0.22); bookStack(g, -0.45, 0.178, 0, 4, rnd, [CLOTH.sky, PAPER, CLOTH.brick, PAPER], 0.3, 0.23);
  g.paint(WICKER, L.WICKER); g.box(0.32, 0.178, 0, 0.42, 0.17, 0.34, 0.02);
  g.paint(DEEP(c, 0.8), L.GRAIN); g.box(-0.18, y, 0, 0.5, 0.014, 0.34, 0, 'b'); for (const s of [-1, 1]) { g.box(-0.18, y, s * 0.165, 0.5, 0.045, 0.014, 0, 'b'); g.box(-0.18 + s * 0.245, y, 0, 0.014, 0.045, 0.34, 0, 'b'); }        // a tray: candle, mug, remote control
  g.paint(CERAMIC); g.cyl(-0.3, y + 0.014, 0.06, 0.05, 0.05, 0.09, 12); g.paint('#3a3330'); g.cyl(-0.3, y + 0.104, 0.06, 0.003, 0.003, 0.018, 3); mug(g, -0.07, y + 0.014, 0.05, style.accent[0]); g.paint(RUBBER); g.at(-0.17, y + 0.014, -0.08, { ry: 1.2 }, () => g.box(0, 0, 0, 0.045, 0.016, 0.17, 0, 'b'));
}
function desk(g, { rnd, glow, halo, style }) {
  const c = style.wood, y = 0.75;
  g.paint(c, L.GRAIN); g.box(0, 0.715, 0, 1.92, 0.035, 0.8, 0.016);
  for (const s of [-1, 1]) { g.paint(c, L.GRAIN); g.box(s * 0.67, 0.05, 0.02, 0.46, 0.665, 0.68, 0, 't'); g.paint(DEEP(c, 0.6), L.GRAIN); g.box(s * 0.67, 0, 0.03, 0.42, 0.05, 0.62, 0, 'tb'); for (const [v, h] of [[0.08, 0.27], [0.365, 0.16], [0.54, 0.16]]) { panel(g, s * 0.67, v, -0.34, 0.42, h, c, L.GRAIN, { rail: 0.03 }); handle(g, s * 0.67, v + h - 0.06, -0.34, 0.11, style.metal); } }
  g.paint(c, L.GRAIN); g.box(0, 0.32, 0.3, 0.9, 0.4, 0.02, 0, 'b'); panel(g, 0, 0.62, -0.31, 0.86, 0.09, c, L.GRAIN, { rail: 0.02 }); knob(g, 0, 0.665, -0.31, style.metal);
  g.at(0, y, -0.02, { ry: 0.12 }, () => { g.paint(METAL.steel); g.box(0, 0, 0, 0.36, 0.014, 0.25, 0, 'b'); g.paint('#26282d'); g.box(0, 0.014, 0.02, 0.32, 0.003, 0.13, 0, 'b'); g.at(0, 0.014, 0.125, { rx: 0.3 }, () => { g.paint(METAL.steel); g.box(0, 0, 0.006, 0.36, 0.24, 0.01, 0); g.paint('#cfe0ea'); g.box(0, 0.012, 0, 0.335, 0.215, 0.002, 0, 'kbtlr'); }); });
  tableLamp(g, glow, halo, -0.72, y, 0.18, METAL.brass, 1.05); bookStack(g, 0.7, y, 0.16, 4, rnd, BOOKS); photo(g, 0.4, y, 0.24, 0.15, 0.19, WOOD.walnut, -0.25);
  g.paint(style.accent[1]); g.lathe(-0.45, y, 0.22, [[0.035, 0], [0.038, 0.09]], 8, { capEnd: true }); for (let i = 0; i < 3; i++) { g.paint(['#d3a23c', '#2f4562', '#7a3530'][i]); g.at(-0.45, y + 0.02, 0.22, { rz: (i - 1) * 0.22, rx: i * 0.1 }, () => g.box(0, 0, 0, 0.007, 0.15, 0.007, 0, 'b')); }
  g.paint(PAPER); g.at(-0.36, y, -0.2, { ry: -0.15 }, () => g.box(0, 0, 0, 0.21, 0.006, 0.28, 0, 'b')); mug(g, 0.36, y, -0.18, style.accent[0]);
}
function picnic(g, { rnd }) {
  const c = pick(rnd, ['#a67c50', '#8a6a4a', '#b5895a']); g.paint(c, L.GRAIN);
  for (let i = 0; i < 4; i++) g.box(0, 0.7, (i - 1.5) * 0.147, 1.9, 0.04, 0.138, 0); for (const s of [-1, 1]) g.box(0, 0.41, s * 0.44, 1.9, 0.04, 0.17, 0);
  for (const x of [-0.68, 0.68]) { g.box(x, 0.36, 0, 0.045, 0.06, 1.0, 0); g.box(x, 0.65, 0, 0.045, 0.05, 0.56, 0); for (const s of [-1, 1]) g.at(x + 0.03 * s, 0, s * 0.42, { rx: -s * 0.42 }, () => g.box(0, 0, 0, 0.04, 0.75, 0.08, 0, 'b')); }
  g.paint(CERAMIC); g.lathe(-0.35, 0.74, 0, [[0.05, 0], [0.075, 0.2], [0.07, 0.2]], 10, { capEnd: true }); g.paint('#d9a441'); g.lathe(-0.35, 0.74, 0, [[0.068, 0.17], [0.002, 0.171]], 8); for (const [x, z] of [[-0.12, 0.1], [-0.6, -0.1]]) mug(g, x, 0.74, z, CLOTH.brick);
}

// ---- kitchen ----------------------------------------------------------------------------------------------
/** One unit of the kitchen, 0.5 m wide: toe kick, door, drawer. */
function unit(g, { style }, w = 0.5, drawer = true) {
  const c = style.paint, wood = c === WOOD.oak ? L.GRAIN : L.FLAT;
  g.paint('#3a3835'); g.box(0, 0, 0.05, w, 0.09, 0.38, 0, 'tbk'); g.paint(c, wood); g.box(0, 0.09, 0.025, w, 0.77, 0.43, 0, 'btk');
  const n = w > 0.7 ? 2 : 1, W = w / n;
  for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * W; panel(g, x, 0.105, -0.208, W - 0.016, drawer ? 0.545 : 0.74, c, wood); knob(g, x + (i ? 1 : -1) * (W / 2 - 0.045), drawer ? 0.59 : 0.78, -0.208, style.metal); if (drawer) { panel(g, x, 0.665, -0.208, W - 0.016, 0.175, c, wood, { rail: 0.035 }); knob(g, x, 0.752, -0.208, style.metal); } }
}
function counter(g, o) {
  const { rnd, room, style } = o, y = 0.9; unit(g, o);
  g.paint(style.top, style.top === STONE.butcher || style.top === WOOD.oak ? L.GRAIN : L.STONE); g.box(0, 0.86, 0, 0.5, 0.04, 0.5, 0, 'b');
  if (room !== 'kitchen') {                       // beside the basin
    if (o.wall !== false && (o.left === 'sink' || o.right === 'sink')) vanityMirror(g, o);
    const n = rnd(); if (n < 0.4) folded(g, 0, y, 0.06, 0.32, 0.055, 0.24, 3, [style.cloth[0], style.accent[0], style.cloth[1]]);
    else if (n < 0.7) { g.paint(CERAMIC); g.lathe(0.06, y, 0.08, [[0.045, 0], [0.06, 0.09]], 9, { capEnd: true }); for (let i = 0; i < (g.simple ? 5 : 9); i++) { g.paint(LEAF[i % 3], L.FLAT, 0.004); const a = i * 2.4; g.leaf(0.06, y + 0.08, 0.08, Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6, 0.17, rnd); } }
    else { for (const [x, h, q] of [[-0.1, 0.16, '#cbb7d0'], [0.0, 0.12, '#d9cfa8'], [0.1, 0.14, '#7fa3a0']]) { g.paint(q); g.cyl(x, y, 0.12, 0.028, 0.026, h, 8); g.paint(PAPER); g.cyl(x, y + h, 0.12, 0.012, 0.012, 0.025, 6); } g.paint(style.accent[1], L.FABRIC); g.box(0.02, y, -0.06, 0.22, 0.03, 0.14, 0.016); }
    return;
  }
  const nth = o.nth ?? 0, k = nth < 8 ? (Math.floor(style.dice * 8) + nth * 3) % 8 : [7, 3, 5][nth % 3];          // no two toasters in one kitchen
  if (k === 0) {                                  // toaster
    g.paint(METAL.steel); g.loft(0, y + 0.012, 0.06, [[0, 0.28, 0.17, 0.04], [0.16, 0.28, 0.17, 0.05], [0.185, 0.25, 0.14, 0.04]], { capEnd: true }); g.paint('#1f2024'); for (const z of [0.03, 0.09]) g.box(0, y + 0.196, z, 0.2, 0.003, 0.028, 0, 'b'); g.box(0.145, y + 0.1, 0.06, 0.02, 0.02, 0.04, 0); g.box(0, y, 0.06, 0.24, 0.014, 0.14, 0, 'tb');
  } else if (k === 1) {                           // coffee maker
    g.paint(RUBBER); g.box(0, y, 0.06, 0.19, 0.03, 0.25, 0); g.box(0, y, 0.15, 0.19, 0.31, 0.08, 0); g.box(0, y + 0.23, 0.05, 0.19, 0.09, 0.23, 0.02); g.paint('#5a4236'); g.lathe(0, y + 0.03, 0.01, [[0.055, 0], [0.068, 0.05], [0.066, 0.1]], 10); g.paint('#b9c6cc'); g.lathe(0, y + 0.13, 0.01, [[0.066, 0], [0.05, 0.05]], 10, { capEnd: true }); g.paint(RUBBER); g.box(0.09, y + 0.07, 0.01, 0.02, 0.09, 0.02, 0);
  } else if (k === 2) {                           // cutting board and knives
    g.paint(WOOD.maple, L.GRAIN); g.at(0.1, y, 0.19, { rx: 0.14 }, () => g.box(0, 0, 0, 0.22, 0.32, 0.018, 0)); g.paint(WOOD.walnut, L.GRAIN); g.at(-0.12, y, 0.1, { rx: 0.3 }, () => { g.box(0, 0, 0, 0.11, 0.2, 0.14, 0, 'b'); g.paint(RUBBER); for (let i = 0; i < 4; i++) g.box((i % 2 - 0.5) * 0.05, 0.2, (i > 1 ? 1 : -1) * 0.03, 0.018, 0.08, 0.026, 0, 'b'); });
  } else if (k === 3) { for (const [i, h] of [0.2, 0.16, 0.12].entries()) { g.paint(CERAMIC); g.cyl(0.14 - i * 0.145, y, 0.13, 0.062 - i * 0.004, 0.062 - i * 0.004, h, 10); g.paint(WOOD.maple); g.cyl(0.14 - i * 0.145, y + h, 0.13, 0.055, 0.055, 0.02, 10); } }          // canisters
  else if (k === 4) { g.paint(style.accent[0]); g.lathe(0.08, y, 0.12, [[0.055, 0], [0.068, 0.08], [0.06, 0.15]], 10, { capEnd: true }); for (let i = 0; i < 4; i++) { g.paint(i % 2 ? WOOD.maple : RUBBER); g.at(0.08, y + 0.05, 0.12, { rz: (i - 1.5) * 0.17, rx: (i % 2 - 0.5) * 0.3 }, () => { g.box(0, 0, 0, 0.012, 0.22, 0.01, 0, 'b'); g.box(0, 0.2, 0, 0.045, 0.07, 0.012, 0); }); } }
  else if (k === 5) { g.paint(WICKER, L.WICKER); g.lathe(0, y, 0.05, [[0.1, 0], [0.16, 0.08], [0.14, 0.06]], 12, { capEnd: true }); g.paint('#c98d4d'); for (const [x, z] of [[-0.05, 0.03], [0.06, 0.07], [0.0, 0.0]]) g.ball(x, y + 0.09, z, 0.065, 0.045, 0.05, 6); }
  else if (k === 6 && !g.simple) { g.paint(CERAMIC); for (let i = 0; i < 4; i++) g.lathe(-0.05, y + i * 0.012, 0.08, [[0.06, 0], [0.11, 0.014]], 12, { capEnd: i > 2 }); mug(g, 0.15, y, 0.12, style.accent[0]); mug(g, 0.14, y, 0.0, style.accent[1], 2); }
}
function stove(g, { rnd, style }) {
  const S = DEEP(METAL.steel, 0.74), y = 0.9;
  g.paint('#2a2b2f'); g.box(0, 0, 0.05, 0.94, 0.08, 0.36, 0, 'tb'); g.paint(DEEP(S, 0.8)); g.box(0, 0.08, 0.025, 0.98, 0.77, 0.45, 0, 'tb');
  g.paint(S); g.box(0, 0.09, -0.21, 0.96, 0.17, 0.025, 0, 'k'); handle(g, 0, 0.225, -0.222, 0.5, METAL.chrome);          // drawer, oven door, knobs
  g.box(0, 0.275, -0.21, 0.96, 0.44, 0.025, 0, 'k'); g.paint(SCREEN); g.box(0, 0.33, -0.2235, 0.68, 0.25, 0.004, 0, 'kbtlr'); g.paint('#5a4636'); g.box(0, 0.42, -0.2262, 0.6, 0.008, 0.001, 0, 'kbtlr'); g.box(0, 0.5, -0.2262, 0.6, 0.008, 0.001, 0, 'kbtlr'); handle(g, 0, 0.66, -0.222, 0.76, METAL.chrome, false, 0.012);
  g.paint(S); g.box(0, 0.73, -0.215, 0.98, 0.13, 0.035, 0, 'k'); for (let i = 0; i < 5; i++) { g.paint('#2a2b2f'); g.at(-0.36 + i * 0.18, 0.795, -0.232, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.033, 0.026, 0.03, 10)); }
  g.paint('#26272b'); g.box(0, 0.86, 0, 0.98, 0.03, 0.48, 0, 'b');
  for (const x of [-0.24, 0.24]) for (const z of [-0.11, 0.11]) { g.paint('#3c3d42'); g.cyl(x, 0.89, z, 0.06, 0.055, 0.012, 10); g.paint('#17181b'); for (const a of g.simple ? [0] : [0, 1]) g.at(x, 0.905, z, { ry: a * Math.PI / 2 }, () => g.box(0, 0, 0, 0.2, 0.014, 0.014, 0, 'b')); }
  g.paint(S); g.box(0, 0.89, 0.225, 0.98, 0.15, 0.04, 0); g.paint(SCREEN); g.box(0, 0.93, 0.204, 0.26, 0.07, 0.003, 0, 'kbtlr'); g.paint([0.25, 1.3, 0.75]); for (const x of [0.05, 0.02, -0.02, -0.05]) g.box(x, 0.95, 0.2015, 0.016, 0.03, 0.001, 0, 'kbtlr');        // the clock
  if (rnd() < 0.75) { g.paint(style.accent[0]); g.lathe(0.24, y + 0.018, 0.1, [[0.09, 0], [0.105, 0.03], [0.085, 0.1], [0.04, 0.14], [0.012, 0.145], [0.014, 0.17], [0.002, 0.175]], 12); g.tube([[0.31, y + 0.07, 0.1], [0.36, y + 0.12, 0.1], [0.375, y + 0.14, 0.1]], [0.022, 0.015, 0.012], 5); g.paint(RUBBER); g.tube([[0.165, y + 0.12, 0.1], [0.17, y + 0.21, 0.1], [0.31, y + 0.21, 0.1], [0.315, y + 0.12, 0.1]], 0.01, 4); }      // kettle
  if (rnd() < 0.6) { g.paint('#2b2c30'); g.lathe(-0.24, y + 0.018, -0.1, [[0.09, 0], [0.12, 0.035], [0.112, 0.035], [0.085, 0.012]], 14, { capEnd: true }); g.tube([[-0.33, y + 0.045, -0.15], [-0.45, y + 0.065, -0.21]], 0.012, 4); }
}
function fridge(g, { rnd, style }) {
  const steel = rnd() < 0.7, c = steel ? DEEP(METAL.steel, 0.74) : '#eceae4', dark = DEEP(c, 0.72), f = -0.4;
  g.paint(dark); g.box(0, 0.05, 0.05, 0.92, 1.8, 0.8, 0.02); g.paint('#26272b'); g.box(0, 0, 0.06, 0.88, 0.06, 0.74, 0, 'tb');
  g.paint(c); for (const [x, y, w, h] of [[-0.231, 0.66, 0.455, 1.17], [0.231, 0.66, 0.455, 1.17], [0, 0.075, 0.918, 0.57]]) g.box(x, y, f, w, h, 0.075, 0.018, 'k');           // two doors, a freezer drawer
  for (const s of [-1, 1]) handle(g, s * 0.045, 1.2, f - 0.036, 0.72, METAL.chrome, true, 0.012); handle(g, 0, 0.57, f - 0.036, 0.72, METAL.chrome, false, 0.012);
  g.paint(SCREEN); g.box(0.24, 1.1, f - 0.0395, 0.2, 0.3, 0.004, 0, 'kbtlr'); g.paint('#3d4046'); g.box(0.24, 1.11, f - 0.042, 0.15, 0.17, 0.002, 0, 'kbtlr'); g.paint('#8fb7cf'); g.box(0.24, 1.335, f - 0.042, 0.1, 0.03, 0.002, 0, 'kbtlr');          // water and ice
  const z = f - 0.04, note = (x, y, w, h, color, rz) => g.at(x, y, z, { rz }, () => { g.paint(color); g.box(0, 0, 0, w, h, 0.003, 0, 'kbtlr'); });
  note(-0.27, 1.28, 0.21, 0.16, PAPER, 0.04); note(-0.22, 1.05, 0.11, 0.14, '#efe0a0', -0.06); note(-0.37, 1.06, 0.1, 0.13, '#cfdfe8', 0.05);
  g.at(-0.27, 1.28, z - 0.003, { rz: 0.04 }, () => { const q = (color, x, y, w, h) => { g.paint(color); g.box(x, y, 0, w, h, 0.002, 0, 'kbtlr'); }; q('#7ba05b', 0, 0.012, 0.19, 0.03); q('#b5533c', 0, 0.042, 0.07, 0.045); q('#6b4a34', 0, 0.042, 0.016, 0.03); q('#e2b23c', 0.065, 0.105, 0.028, 0.028); });      // a child has drawn the house
  [['#b03a2e', -0.27, 1.435], ['#2f5d8a', -0.21, 1.185], ['#d3a23c', -0.37, 1.185]].forEach(([q, x, y]) => { g.paint(q); g.box(x, y, z - 0.004, 0.026, 0.026, 0.012, 0, 'k'); });
  if (rnd() < 0.7) { g.paint(WICKER, L.WICKER); g.box(-0.18, 1.85, 0.08, 0.42, 0.16, 0.36, 0.02); } if (rnd() < 0.6) { g.paint(CERAMIC); g.lathe(0.24, 1.85, 0.06, [[0.08, 0], [0.13, 0.1], [0.14, 0.12]], 12, { capEnd: true }); }
}

// ---- bathroom ---------------------------------------------------------------------------------------------
function toilet(g, { style }) {
  g.paint(CERAMIC); g.loft(0, 0, 0.0, [[0, 0.2, 0.38, 0.09], [0.04, 0.19, 0.36, 0.09], [0.18, 0.19, 0.32, 0.09], [0.3, 0.3, 0.4, 0.14], [0.38, 0.35, 0.44, 0.16]], {});
  g.paint(LIGHT(CERAMIC, 1.02)); g.loft(0, 0.38, -0.03, [[0, 0.36, 0.42, 0.17], [0.022, 0.37, 0.43, 0.175]], {}); g.loft(0, 0.405, -0.03, [[0, 0.36, 0.42, 0.17], [0.018, 0.36, 0.42, 0.17], [0.026, 0.3, 0.36, 0.15]], { capEnd: true });
  g.paint(CERAMIC); g.box(0, 0.38, 0.17, 0.42, 0.34, 0.16, 0.03); g.box(0, 0.72, 0.17, 0.45, 0.035, 0.185, 0.014); g.paint(METAL.chrome); g.box(0.14, 0.64, 0.083, 0.075, 0.016, 0.018, 0, 'k');
  g.paint(style.accent[0], L.FABRIC); g.box(0.02, 0.755, 0.17, 0.2, 0.05, 0.12, 0.016); g.paint(PAPER); g.cyl(-0.13, 0.755, 0.17, 0.05, 0.05, 0.09, 10);
}
/** Mirror on the wall over a run of vanity units, one unit wide; its frame ends where the run ends. */
function vanityMirror(g, o) {
  const f = o.style.metal; g.paint('#93a9b3'); g.box(0, 1.16, 0.236, 0.5, 0.78, 0.008, 0, 'kbtlr'); g.paint(f); for (const y of [1.145, 1.94]) g.box(0, y, 0.233, 0.5, 0.022, 0.026, 0, 'lr');
  for (const [s, joined] of [[-1, o.left], [1, o.right]]) if (joined !== 'counter' && joined !== 'sink') g.box(s * 0.24, 1.145, 0.233, 0.02, 0.817, 0.026, 0, 'tb'); g.paint('#b9ccd4'); g.quad([0.14, 1.17, 0.2305], [0.04, 1.17, 0.2305], [-0.14, 1.93, 0.2305], [-0.04, 1.93, 0.2305]);
}
function sink(g, o) {
  if (o.room === 'kitchen') return sinkUnit(g, o); const { style, wall, rnd } = o, run = o.left === 'counter' || o.right === 'counter', y = run ? 0.9 : 0.85;
  if (!run && style.dice < 0.5) {                 // on a pedestal
    g.paint(CERAMIC); g.lathe(0, 0, 0.07, [[0.12, 0], [0.12, 0.03], [0.075, 0.09], [0.065, 0.45], [0.1, 0.66]], 12);
    g.loft(0, 0.64, 0, [[0, 0.2, 0.2, 0.08], [0.09, 0.42, 0.4, 0.12], [0.16, 0.49, 0.47, 0.1], [0.21, 0.49, 0.47, 0.1], [0.21, 0.49, 0.47, 0.1], [0.205, 0.36, 0.3, 0.12], [0.1, 0.22, 0.18, 0.08]], { capEnd: true });
  } else { unit(g, o, 0.5, false); g.paint(style.top, L.STONE); if (run) g.box(0, 0.86, 0, 0.5, 0.04, 0.5, 0, 'b'); else g.box(0, 0.83, 0, 0.5, 0.025, 0.49, 0, 'b'); g.paint(CERAMIC); g.loft(0, y - 0.05, -0.02, [[0.05, 0.42, 0.34, 0.14], [0.062, 0.4, 0.32, 0.13], [0.062, 0.36, 0.28, 0.12], [0.0565, 0.12, 0.1, 0.04]], { capEnd: true }); }
  g.paint(METAL.chrome); g.tube([[0, y, 0.18], [0, y + 0.13, 0.18], [0, y + 0.15, 0.13], [0, y + 0.12, 0.07]], 0.014, 6); for (const s of [-0.08, 0.08]) { g.cyl(s, y, 0.18, 0.016, 0.02, 0.035, 6); g.box(s, y + 0.035, 0.18, 0.05, 0.01, 0.014, 0); }
  g.paint(style.accent[0]); g.cyl(0.18, y, 0.17, 0.025, 0.025, 0.1, 8); g.paint(METAL.chrome); g.box(0.18, y + 0.1, 0.16, 0.012, 0.03, 0.045, 0); g.paint(CLOTH.sky); g.cyl(-0.19, y, 0.17, 0.03, 0.034, 0.08, 8); for (const s of [-1, 1]) { g.paint(s > 0 ? '#b03a2e' : '#2f5d8a'); g.at(-0.19, y + 0.02, 0.17, { rz: s * 0.16 }, () => g.box(0, 0, 0, 0.007, 0.14, 0.01, 0, 'b')); }
  if (wall === false) return;
  if (run) vanityMirror(g, o); else {             // mirror cabinet
    const frame = rnd() < 0.5 ? style.wood : METAL.nickel; g.paint(frame, frame === style.wood ? L.GRAIN : L.FLAT); g.box(0, 1.2, 0.215, 0.5, 0.64, 0.07, 0, 'k'); g.paint('#c3d5dc'); g.box(0, 1.235, 0.178, 0.43, 0.57, 0.003, 0, 'kbtlr'); g.paint('#dbe8ec'); g.quad([0.12, 1.24, 0.1755], [0.02, 1.24, 0.1755], [-0.14, 1.8, 0.1755], [-0.04, 1.8, 0.1755]);
  }
  const lit = run ? 2.02 : 1.92; g.paint(METAL.nickel); g.box(0, lit, 0.235, 0.4, 0.05, 0.03, 0, 'k');         // two lamps over it
  for (const x of [-0.12, 0.12]) { o.glow.paint([1.0, 0.86, 0.66]); o.glow.ball(x, lit + 0.025, 0.17, 0.045, 0.055, 0.045, 8); }
}
function sinkUnit(g, o) {
  const { style } = o, y = 0.9; unit(g, o, 0.5, false); g.paint(style.top, style.top === STONE.butcher || style.top === WOOD.oak ? L.GRAIN : L.STONE); g.box(0, 0.86, 0, 0.5, 0.04, 0.5, 0, 'b');
  g.paint(METAL.steel); g.loft(0, y, -0.03, [[0, 0.43, 0.35, 0.05], [0.006, 0.42, 0.34, 0.05], [0.006, 0.39, 0.31, 0.05], [0.002, 0.37, 0.29, 0.05]], {}); g.paint('#73787d'); g.box(0, y - 0.002, -0.03, 0.375, 0.004, 0.295, 0, 'b'); g.paint('#33353a'); g.cyl(0, y + 0.001, -0.03, 0.03, 0.03, 0.004, 8);
  g.paint(METAL.chrome); g.tube([[0, y, 0.2], [0, y + 0.24, 0.2], [0, y + 0.31, 0.16], [0, y + 0.31, 0.08], [0, y + 0.24, 0.05]], 0.013, 6); g.box(0.06, y, 0.2, 0.02, 0.06, 0.02, 0, 'b'); g.box(0.08, y + 0.055, 0.2, 0.07, 0.012, 0.014, 0);
  g.paint('#d9b84a'); g.cyl(0.18, y, 0.19, 0.028, 0.028, 0.12, 8); g.paint(CERAMIC); g.cyl(0.18, y + 0.12, 0.19, 0.012, 0.012, 0.04, 6); g.paint(style.cloth[0], L.FABRIC); g.box(-0.12, 0.5, -0.232, 0.2, 0.3, 0.012, 0); handle(g, -0.12, 0.79, -0.208, 0.24, style.metal);
}

// ---- against the wall, 1.5 m wide and 2 m tall -------------------------------------------------------------
function bookshelf(g, o) {
  const { room, rnd, style } = o;
  if (room === 'kitchen' || room === 'dining') return hutch(g, o); if (room === 'hall') return !o.storey && rnd() < 0.62 ? hallTree(g, o) : consoleTable(g, o);
  const c = room === 'bedroom' && !style.kid && rnd() < 0.5 ? WOOD.painted : style.wood; g.paint(c, L.GRAIN);
  for (const s of [-1, 1]) g.box(s * 0.725, 0, 0.025, 0.045, 1.93, 0.45, 0, 'b'); g.box(0, 1.93, 0.01, 1.5, 0.045, 0.48, 0.016); g.box(0, 0, 0.02, 1.41, 0.08, 0.38, 0, 'btk'); if (!g.simple) g.box(0, 1.9, -0.185, 1.41, 0.05, 0.02, 0, 'klr');
  g.paint(DEEP(c, 0.72), L.GRAIN); g.box(0, 0.08, 0.225, 1.41, 1.85, 0.05, 0, 'btlr'); g.paint(c, L.GRAIN);
  const at = [0.08, 0.45, 0.82, 1.19, 1.56]; for (const y of at) g.box(0, y, 0.01, 1.41, 0.028, 0.39, 0, 'klr' + (y < 0.1 ? 'b' : ''));
  const toys = !!style.kid;
  at.forEach((q, k) => {
    const y = q + 0.028, n = rnd(), split = -0.25 + rnd() * 0.5, tall = 0.29, z = 0.0, row = (a, b) => books(g, a, b, y, z, tall, 0.24, rnd, BOOKS);
    if (k === 0 && n < 0.6) { for (const x of [-0.46, 0, 0.46]) { g.paint(WICKER, L.WICKER); g.box(x, y, -0.01, 0.4, 0.26, 0.34, 0, 'bk'); if (!g.simple) { g.paint(DEEP(WICKER, 0.5)); g.box(x, y + 0.17, -0.1815, 0.1, 0.03, 0.002, 0, 'kbtlr'); } } }      // baskets
    else if (n < 0.34) { row(-0.69, split - 0.1); trinket(g, split + 0.05, y, 0, rnd, style, toys); row(split + 0.22, 0.69); }
    else if (n < 0.6) { row(-0.69, 0.18); bookStack(g, 0.33, y, 0.02, 4, rnd, BOOKS, 0.2, 0.24); trinket(g, 0.56, y, 0, rnd, style, toys); }
    else if (n < 0.75) { trinket(g, -0.55, y, 0, rnd, style, toys); row(-0.38, 0.69); }
    else row(-0.69, 0.66);
  });
}
/** Something between the books, up to 0.28 m tall and 0.24 wide. */
function trinket(g, x, y, z, rnd, style, toys) {
  const k = Math.floor(rnd() * (toys ? 4 : 5)), c = pick(rnd, style.accent);
  if (toys && k === 0) { g.paint('#b03a2e'); g.ball(x, y + 0.1, z, 0.1, 0.1, 0.1, 10); g.paint(CERAMIC); g.at(x, y + 0.1, z, { rz: 0.5 }, () => g.lathe(0, 0, 0, [[0.1005, -0.012], [0.1015, 0], [0.1005, 0.012]], 14)); }        // ball
  else if (toys && k === 1) { for (const [i, q] of ['#b5533c', '#d3a23c', '#4f7a9c'].entries()) { g.paint(q); g.at(x + (i < 2 ? (i - 0.5) * 0.1 : 0), y + (i > 1 ? 0.085 : 0), z, { ry: i }, () => g.box(0, 0, 0, 0.08, 0.08, 0.08, 0)); } }          // blocks
  else if (toys && k === 2) { g.paint('#3f6f96'); g.box(x, y + 0.03, z, 0.2, 0.05, 0.1, 0.018); g.box(x - 0.01, y + 0.075, z, 0.1, 0.045, 0.085, 0.016); g.paint(RUBBER); for (const a of [-0.06, 0.06]) g.at(x + a, y + 0.026, z - 0.055, { rx: Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.026, 0.026, 0.11, 8)); }      // toy car
  else if (k === 0) { g.paint(c); g.lathe(x, y, z, [[0.045, 0], [0.075, 0.09], [0.03, 0.18], [0.045, 0.22]], 10); }          // vase
  else if (k === 1) photo(g, x, y, z, 0.18, 0.23, pick(rnd, [WOOD.walnut, METAL.brass, WOOD.painted]), (rnd() - 0.5) * 0.4);
  else if (k === 2) { g.paint(TERRACOTTA); g.lathe(x, y, z, [[0.05, 0], [0.065, 0.09]], 9, { capEnd: true }); for (let i = 0; i < (g.simple ? 5 : 9); i++) { g.paint(LEAF[i % 3], L.FLAT, 0.004); const a = i * 2.4; g.leaf(x, y + 0.08, z, Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6, 0.15, rnd); } }
  else if (k === 3) { g.paint(METAL.brass); g.box(x, y, z, 0.09, 0.02, 0.09, 0, 'b'); g.lathe(x, y + 0.02, z, [[0.012, 0], [0.012, 0.04]], 6); g.paint('#6d93a8'); g.ball(x, y + 0.14, z, 0.085, 0.085, 0.085, 10); g.paint('#8aa06a'); g.ball(x - 0.02, y + 0.15, z - 0.03, 0.06, 0.05, 0.062, 7); }        // globe
  else { g.paint(WOOD.walnut, L.GRAIN); g.box(x, y, z, 0.2, 0.17, 0.11, 0.016); g.paint(PAPER); g.at(x, y + 0.09, z - 0.056, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.055, 0.055, 0.004, 12)); g.paint(RUBBER); g.box(x, y + 0.088, z - 0.062, 0.006, 0.042, 0.002, 0, 'k'); g.box(x + 0.014, y + 0.088, z - 0.062, 0.03, 0.006, 0.002, 0, 'k'); }        // mantel clock
}
/** Kitchen dresser: cupboards below, plates and mugs above. In the dining room it is the china cabinet, of wood and with glass doors. */
function hutch(g, { rnd, style, room }) {
  const china = room === 'dining', c = china ? style.wood : style.paint, G = china || c === WOOD.oak ? L.GRAIN : L.FLAT;
  g.paint('#3a3835'); g.box(0, 0, 0.03, 1.42, 0.08, 0.38, 0, 'tb'); g.paint(c, G); g.box(0, 0.08, 0.02, 1.48, 0.76, 0.42, 0, 'btk');
  for (const x of [-0.49, 0, 0.49]) { panel(g, x, 0.095, -0.208, 0.475, 0.545, c, G); panel(g, x, 0.655, -0.208, 0.475, 0.17, c, G, { rail: 0.035 }); knob(g, x, 0.74, -0.208, style.metal); knob(g, x + (x < 0 ? -0.19 : 0.19), 0.57, -0.208, style.metal); }
  g.paint(china ? DEEP(c, 0.85) : WOOD.oak, L.GRAIN); g.box(0, 0.84, 0, 1.5, 0.035, 0.48, 0); g.paint(c, G); for (const s of [-1, 1]) g.box(s * 0.725, 0.875, 0.1, 0.04, 1.04, 0.26, 0, 'bt'); g.box(0, 1.915, 0.09, 1.5, 0.06, 0.32, 0.016); g.paint(DEEP(c, 0.82), G); g.box(0, 0.875, 0.225, 1.41, 1.04, 0.015, 0, 'kbtlr');
  g.paint(c, G); for (const y of [1.22, 1.56]) g.box(0, y, 0.11, 1.41, 0.024, 0.23, 0, 'klr');
  const plate = (x, y, r, q) => g.at(x, y + r, 0.19, { rx: -Math.PI / 2 + 0.16 }, () => { g.paint(q); g.lathe(0, 0, 0, [[r, 0], [r * 0.98, 0.012], [r * 0.6, 0.004]], 14, { capEnd: true }); });
  for (let i = 0; i < 5; i++) plate(-0.54 + i * 0.27, 1.584, 0.115, i % 2 ? style.accent[2] : CERAMIC);
  for (let i = 0; i < 3; i++) { g.paint(CERAMIC); for (let k = 0; k < (g.simple ? 1 : 3); k++) g.lathe(-0.5 + i * 0.24, 1.244 + k * 0.03, 0.12, [[0.045, 0], [0.09, 0.055]], 10, { capEnd: true }); } for (let i = 0; i < 4; i++) mug(g, 0.2 + i * 0.13, 1.244, 0.1, i % 2 ? style.accent[0] : CERAMIC, 0.8);
  if (china) {                                    // tureen, glasses, teapot behind the doors
    g.paint(CERAMIC); g.lathe(-0.47, 0.875, 0.09, [[0.06, 0], [0.075, 0.02], [0.13, 0.08], [0.135, 0.12], [0.1, 0.165], [0.02, 0.18], [0.025, 0.2], [0.002, 0.21]], 12); g.paint(style.accent[0]); g.lathe(0.47, 0.875, 0.09, [[0.06, 0], [0.105, 0.06], [0.09, 0.12], [0.03, 0.15], [0.002, 0.17]], 12); g.tube([[0.56, 0.93, 0.09], [0.62, 0.98, 0.09], [0.635, 1.02, 0.09]], [0.022, 0.014, 0.01], 5);
    g.paint('#cfdfe4'); for (let i = 0; i < (g.simple ? 3 : 5); i++) g.lathe(-0.2 + i * (g.simple ? 0.2 : 0.1), 0.875, 0.1, [[0.028, 0], [0.006, 0.012], [0.006, 0.08], [0.034, 0.12], [0.03, 0.18]], 8);
    for (const x of [-0.47, 0, 0.47]) { g.paint(c, G); for (const s of [-1, 1]) g.box(x + s * 0.21, 0.885, -0.035, 0.045, 1.02, 0.022, 0, 'bt'); for (const y of [0.885, 1.86]) g.box(x, y, -0.035, 0.375, 0.045, 0.022, 0, 'lr'); if (!g.simple) g.box(x, 0.93, -0.035, 0.012, 0.93, 0.014, 0, 'bt'); knob(g, x + (x < 0 ? -0.21 : 0.21), 1.36, -0.046, style.metal, 0.014); }
    return;
  }
  books(g, -0.68, -0.3, 0.875, 0.08, 0.25, 0.18, rnd, BOOKS); g.paint(WICKER, L.WICKER); g.lathe(0.42, 0.875, 0.06, [[0.13, 0], [0.18, 0.1], [0.165, 0.09]], 12, { capEnd: true }); for (const [i, q] of ['#c98a2e', '#b0382c', '#8fa845'].entries()) { g.paint(q); g.ball(0.42 + Math.cos(i * 2.1) * 0.07, 0.99, 0.06 + Math.sin(i * 2.1) * 0.07, 0.05, 0.047, 0.05, 6); }
  g.paint(style.accent[1]); g.lathe(0.02, 0.875, 0.08, [[0.055, 0], [0.085, 0.09], [0.05, 0.19], [0.06, 0.23]], 10);
}
/** Bench with baskets, coats on hooks: what stands behind American front doors. */
function hallTree(g, { rnd, style }) {
  const c = rnd() < 0.5 ? WOOD.painted : style.wood, G = L.GRAIN, S = g.simple;
  g.paint(c, G); for (const s of [-1, 1]) g.box(s * 0.725, 0, 0.02, 0.045, 1.94, 0.42, 0, 'b'); g.box(0, 1.9, 0, 1.5, 0.045, 0.46, 0.016); g.box(0, 1.6, 0.03, 1.405, 0.03, 0.38, 0, 'klr'); g.box(0, 0.43, 0, 1.405, 0.04, 0.44, 0, 'klr'); g.box(0, 0.05, 0.02, 1.405, 0.03, 0.4, 0, 'klrb');
  g.paint(DEEP(c, 0.9), L.PLANKS); g.box(0, 0.08, 0.215, 1.41, 1.83, 0.015, 0, 'kbtlr'); g.paint(c, G); g.box(0, 1.38, 0.2, 1.4, 0.1, 0.02, 0, 'klr'); for (const x of [-0.235, 0.235]) g.box(x, 0.08, 0.02, 0.025, 0.35, 0.38, 0, 'btk');
  for (const x of [-0.47, 0, 0.47]) { g.paint(WICKER, L.WICKER); g.box(x, 0.08, 0.0, 0.4, 0.27, 0.36, 0, 'bk'); if (!S) { g.paint(DEEP(WICKER, 0.5)); g.box(x, 0.25, -0.1815, 0.1, 0.03, 0.002, 0, 'kbtlr'); } }
  for (const s of [-1, 1]) cushion(g, s * 0.35, 0.47, -0.01, 0.68, 0.06, 0.4, 0.03, L.FABRIC, style.cloth[0]);
  const hook = x => { g.paint(style.metal); g.tube([[x, 1.45, 0.19], [x, 1.41, 0.15], [x, 1.44, 0.12]], 0.009, 4); };
  for (const x of [-0.54, -0.2, 0.2, 0.54]) hook(x);
  const coat = (x, h, q) => { g.paint(q, L.FABRIC); g.loft(x, 1.42 - h, 0.13, [[0, 0.3, 0.15, 0.05], [h * 0.55, 0.26, 0.13, 0.05], [h * 0.86, 0.28, 0.12, 0.05], [h, 0.09, 0.06, 0.02]], { capEnd: true }); for (const s of [-1, 1]) g.at(x + s * 0.125, 1.42 - h * 0.13, 0.12, { rz: s * 0.1 }, () => g.box(0, -h * 0.68, 0, 0.075, h * 0.68, 0.085, 0.02)); if (!S) { g.paint(DEEP(q, 0.5)); g.box(x, 1.42 - h, 0.052, 0.008, h * 0.85, 0.004, 0, 'kbt'); } };
  coat(-0.54, 0.82, style.cloth[1]); coat(-0.2, 0.66, style.accent[0]);
  g.paint(style.cloth[2] ?? CLOTH.navy, L.FABRIC); g.loft(0.24, 1.0, 0.11, [[0, 0.28, 0.17, 0.05], [0.2, 0.29, 0.18, 0.06], [0.36, 0.2, 0.12, 0.05], [0.39, 0.1, 0.06, 0.02]], { capEnd: true }); g.paint(DEEP(style.cloth[2] ?? CLOTH.navy, 0.7), L.FABRIC); g.box(0.24, 1.03, 0.012, 0.2, 0.14, 0.03, 0.016);          // school bag
  g.paint(CLOTH.oatmeal, L.FABRIC); g.at(0.54, 1.02, 0.14, { rz: 0.06 }, () => g.box(0, 0, 0, 0.1, 0.4, 0.045, 0.016)); g.paint(CLOTH.brick, L.FABRIC); g.box(0.55, 0.88, 0.15, 0.09, 0.55, 0.03, 0);
  g.paint(WICKER, L.WICKER); g.box(-0.4, 1.63, 0.02, 0.42, 0.2, 0.32, 0.02); folded(g, 0.05, 1.63, 0.02, 0.34, 0.06, 0.28, 3, [style.cloth[0], CLOTH.oatmeal, style.accent[1]]);
  for (const [x, z] of [[0.38, -0.02], [0.5, 0.0]]) { g.paint(CLOTH.leather); g.loft(x, 0.53, z, [[0, 0.08, 0.24, 0.035], [0.05, 0.08, 0.23, 0.035], [0.07, 0.07, 0.15, 0.03]], { capEnd: true }); }
}
/** Bench behind the front door: baskets and shoes below, a board with hooks and coats on the wall over it. Upstairs only a cushion and a basket. */
export function shoeBench(g, o) {
  const { rnd, style, wall, storey } = o, c = style.dice < 0.5 ? WOOD.painted : style.wood, G = L.GRAIN, S = g.simple;
  g.paint(c, G); for (const x of [-0.71, -0.235, 0.235, 0.71]) g.box(x, 0, 0.0, 0.04, 0.42, 0.42, 0, 'bt'); g.box(0, 0.42, 0, 1.48, 0.035, 0.46, 0.016); g.box(0, 0.05, 0.0, 1.4, 0.025, 0.4, 0, 'lrb'); g.paint(DEEP(c, 0.8), G); g.box(0, 0.075, 0.2, 1.4, 0.345, 0.012, 0, 'kbtlr');
  cushion(g, 0, 0.455, -0.005, 1.4, 0.055, 0.42, 0.03, L.FABRIC, style.cloth[0]); pillow(g, 0.52, 0.63, 0.1, 0.35, 0.1, 0.3, style.accent[0], L.STRIPES);
  g.paint(WICKER, L.WICKER); g.box(-0.47, 0.08, -0.01, 0.4, 0.25, 0.35, 0, 'bk'); if (!S) { g.paint(DEEP(WICKER, 0.5)); g.box(-0.47, 0.24, -0.1865, 0.1, 0.03, 0.002, 0, 'kbtlr'); }
  if (storey) { g.paint(WICKER, L.WICKER); g.box(0.47, 0.08, -0.01, 0.4, 0.25, 0.35, 0, 'bk'); folded(g, 0, 0.075, 0, 0.38, 0.055, 0.32, 4, [style.cloth[1], CLOTH.oatmeal, style.accent[1]]); return; }
  for (const [x, q] of [[-0.09, CLOTH.leather], [0.11, CLOTH.navy], [0.38, CLOTH.brick], [0.57, RUBBER]]) for (const s of [-0.045, 0.045]) { g.paint(q); g.loft(x + s, 0.075, -0.06, [[0, 0.075, 0.24, 0.03], [0.05, 0.075, 0.23, 0.03], [0.075, 0.065, 0.14, 0.03]], { capEnd: true }); }
  if (wall === false) return;
  g.paint(c, G); g.box(0, 1.42, 0.232, 1.44, 0.12, 0.03, 0, 'k'); g.box(0, 1.54, 0.15, 1.5, 0.028, 0.2, 0, 'k'); g.paint(style.metal); for (const x of [-0.56, -0.28, 0, 0.28, 0.56]) g.tube([[x, 1.49, 0.215], [x, 1.45, 0.16], [x, 1.49, 0.14]], 0.009, 4);
  const coat = (x, h, q) => { g.paint(q, L.FABRIC); g.loft(x, 1.46 - h, 0.15, [[0, 0.27, 0.13, 0.05], [h * 0.55, 0.24, 0.12, 0.05], [h * 0.86, 0.26, 0.11, 0.05], [h, 0.08, 0.05, 0.02]], { capEnd: true }); for (const s of [-1, 1]) g.at(x + s * 0.115, 1.46 - h * 0.13, 0.145, { rz: s * 0.09 }, () => g.box(0, -h * 0.68, 0, 0.07, h * 0.68, 0.08, 0.02)); if (!S) { g.paint(DEEP(q, 0.5)); g.box(x, 1.46 - h, 0.082, 0.008, h * 0.85, 0.004, 0, 'kbt'); } };
  coat(-0.56, 0.78, style.cloth[1]); coat(-0.24, 0.6, style.accent[0]); if (rnd() < 0.7) coat(0.3, 0.7, style.cloth[2] ?? CLOTH.navy);
  g.paint(CLOTH.oatmeal, L.FABRIC); g.at(0.57, 1.04, 0.165, { rz: 0.05 }, () => g.box(0, 0, 0, 0.1, 0.44, 0.045, 0.016)); g.paint(WICKER, L.WICKER); g.box(-0.4, 1.568, 0.14, 0.34, 0.15, 0.17, 0.016); g.paint(style.accent[1], L.FABRIC); g.ball(0.35, 1.61, 0.14, 0.1, 0.06, 0.085, 8);
}
/** Narrow table with a lamp, a bowl for the keys and a mirror over it. */
function consoleTable(g, { glow, halo, style, rnd }) {
  const c = style.wood, y = 0.82;
  g.paint(c, L.GRAIN); g.box(0, 0.785, 0, 1.46, 0.035, 0.42, 0.016); g.box(0, 0.63, 0.01, 1.36, 0.155, 0.36, 0, 'tb'); g.box(0, 0.16, 0.01, 1.34, 0.025, 0.34, 0); for (const x of [-0.66, 0.66]) for (const z of [-0.15, 0.17]) g.box(x, 0, z, 0.05, 0.63, 0.05, 0, 'tb');
  for (const x of [-0.44, 0, 0.44]) { panel(g, x, 0.64, -0.171, 0.42, 0.13, c, L.GRAIN, { rail: 0.025, back: 0 }); knob(g, x, 0.705, -0.171, style.metal); }
  for (const x of [-0.35, 0.35]) { g.paint(WICKER, L.WICKER); g.box(x, 0.185, 0, 0.5, 0.22, 0.3, 0.02); }
  tableLamp(g, glow, halo, 0.52, y, 0.04, CERAMIC, 1.25); g.paint(style.accent[0]); g.lathe(0.12, y, -0.02, [[0.04, 0], [0.1, 0.045], [0.09, 0.04]], 12, { capEnd: true }); photo(g, -0.2, y, 0.08, 0.16, 0.2, METAL.brass, 0.2);
  g.paint('#d9dfd8'); g.lathe(-0.5, y, 0.03, [[0.05, 0], [0.07, 0.1], [0.035, 0.22], [0.045, 0.25]], 10); for (let i = 0; i < (g.simple ? 5 : 10); i++) { const a = i * 2.4; g.paint(i % 3 ? LEAF[i % 3] : '#e8e2d2', L.FLAT, 0.004); g.leaf(-0.5, y + 0.23, 0.03, Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5, 0.24, rnd); }
  g.at(0, 1.5, 0.232, { rx: -Math.PI / 2 }, () => { const n = 20, ring = (r, h) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.283; return [Math.cos(a) * r, h, Math.sin(a) * r * 1.18]; }); g.paint(METAL.brass); g.skin([ring(0.37, 0), ring(0.37, 0.025), ring(0.33, 0.03), ring(0.33, 0.012)]); g.paint('#c3d5dc'); g.cap(ring(0.335, 0.014), false); });
}
/** Chest with six drawers; a mirror on it where there is a wall behind, a lamp in front of a window. */
function dresser(g, { rnd, style, glow, halo, wall }) {
  const c = style.wood, G = L.GRAIN, y = 0.95;
  g.paint(DEEP(c, 0.6), G); g.box(0, 0, 0.03, 1.38, 0.07, 0.36, 0, 'tb'); g.paint(c, G); g.box(0, 0.07, 0.02, 1.44, 0.85, 0.42, 0, 'bt'); g.box(0, 0.92, 0, 1.5, 0.03, 0.48, 0);
  for (const [v, h] of [[0.085, 0.28], [0.38, 0.28], [0.675, 0.23]]) for (const s of [-1, 1]) { panel(g, s * 0.355, v, -0.208, 0.695, h, c, G, { rail: 0.03 }); for (const k of [-0.18, 0.18]) knob(g, s * 0.355 + k, v + h / 2, -0.208, style.metal, 0.019); }
  if (wall !== false) { g.paint(c, G); g.box(0, y, 0.2, 0.96, 0.92, 0.04, 0, 'bk'); g.box(0, y + 0.92, 0.19, 1.04, 0.05, 0.07, 0.016); g.paint('#c3d5dc'); g.box(0, y + 0.06, 0.178, 0.84, 0.8, 0.003, 0, 'kbtlr'); g.paint('#dbe8ec'); g.quad([0.28, y + 0.07, 0.1755], [0.1, y + 0.07, 0.1755], [-0.18, y + 0.85, 0.1755], [0, y + 0.85, 0.1755]); }
  tableLamp(g, glow, halo, -0.6, y, 0.05, style.kid ? style.cloth[1] : CERAMIC, 1.05); if (style.kid) { toys(g, rnd, y, [0.5, 0.02], [0.05, -0.08], [-0.28, -0.03]); return; } photo(g, 0.6, y, 0.08, 0.16, 0.21, METAL.brass, -0.25); if (wall === false) { bookStack(g, 0.1, y, 0.05, 3, rnd, BOOKS); photo(g, 0.38, y, 0.1, 0.13, 0.17, WOOD.walnut, -0.1); }
  g.paint(WOOD.walnut, G); g.box(0.28, y, -0.06, 0.24, 0.1, 0.16, 0.016); g.paint(style.metal); g.box(0.28, y + 0.05, -0.143, 0.03, 0.03, 0.006, 0, 'k'); g.paint(CLOTH.rose); g.cyl(-0.05, y, -0.05, 0.03, 0.03, 0.07, 8); g.paint('#cbb7d0'); g.lathe(-0.2, y, 0, [[0.035, 0], [0.035, 0.06], [0.012, 0.075], [0.016, 0.11]], 8, { capEnd: true });
}
/** Beside a bed: a drawer over an open shelf, a lamp that is on, what one reads. LAMP_AT = its light, see world-lamps.js. */
export const LAMP_AT = 0.92;
function nightstand(g, { rnd, style, glow, halo }) {
  const c = style.wood, G = L.GRAIN, y = 0.55, S = g.simple, shut = style.dice < 0.5;
  g.paint(c, G); g.box(0, 0.52, 0, 0.5, 0.03, 0.48, 0); for (const s of [-1, 1]) g.box(s * 0.215, 0.08, 0.02, 0.03, 0.44, 0.42, 0, 'tb'); g.box(0, 0.1, 0.22, 0.4, 0.42, 0.02, 0, 'btlr'); g.box(0, 0.1, 0.01, 0.4, 0.025, 0.42, 0, 'lr'); g.box(0, 0.33, 0.01, 0.4, 0.02, 0.42, 0, 'lrk');
  for (const x of [-0.205, 0.205]) for (const z of [-0.165, 0.205]) g.box(x, 0, z, 0.045, 0.1, 0.045, 0, 'tb');
  panel(g, 0, 0.352, -0.195, 0.395, 0.163, c, G, { rail: 0.03, back: 0.03 }); knob(g, 0, 0.434, -0.195, style.metal); if (shut) { panel(g, 0, 0.128, -0.195, 0.395, 0.2, c, G, { rail: 0.03, back: 0.03 }); knob(g, 0, 0.23, -0.195, style.metal); } else bookStack(g, 0, 0.125, 0.02, 3, rnd, BOOKS, 0.28, 0.2);
  tableLamp(g, glow, halo, 0, y, 0.09, style.dice < 0.5 ? CERAMIC : METAL.brass, 0.95);
  const k = rnd(); if (k < 0.4) { g.paint('#2f4562'); g.box(-0.15, y, -0.12, 0.13, 0.07, 0.07, 0.016); g.paint([1.1, 0.3, 0.16]); for (const x of [-0.115, -0.14, -0.165, -0.19]) g.box(x, y + 0.02, -0.1558, 0.013, 0.028, 0.001, 0, 'kbtlr'); }          // the alarm clock
  else if (k < 0.75) { bookStack(g, 0.12, y, -0.1, 2, rnd, BOOKS, 0.2, 0.14); if (!S) { g.paint(METAL.brass); g.box(0.12, y + 0.075, -0.1, 0.12, 0.006, 0.035, 0); } }
  else { g.paint('#cfe0e6'); g.cyl(0.14, y, -0.1, 0.032, 0.036, 0.11, 8); g.paint(CLOTH.oatmeal, L.FABRIC); g.box(-0.13, y, -0.11, 0.14, 0.03, 0.11, 0); }
}
/** Washing machine and dryer side by side, the basket with clean clothes on top. */
function washer(g, { rnd, style, wall }) {
  const c = '#f1f2f0', S = g.simple, f = -0.42, y = 0.93;
  for (const s of [-1, 1]) {
    const x = s * 0.365; g.paint('#3a3b3f'); g.box(x, 0, 0, 0.64, 0.05, 0.76, 0, 'tb'); g.paint(c); g.box(x, 0.04, 0.01, 0.7, 0.87, 0.85, 0.02); g.box(x, 0.905, 0.005, 0.715, 0.025, 0.87, 0, 'b');
    g.paint('#dfe2e3'); g.box(x, 0.79, f + 0.002, 0.66, 0.1, 0.02, 0, 'k'); g.paint(SCREEN); g.box(x - 0.06, 0.812, f - 0.0095, 0.2, 0.052, 0.003, 0, 'kbtlr'); g.paint(s > 0 ? [0.3, 0.75, 1.1] : [0.35, 1.0, 0.5]); g.box(x - 0.06, 0.828, f - 0.0115, 0.06, 0.02, 0.001, 0, 'kbtlr');
    g.paint(METAL.chrome); g.at(x + 0.2, 0.84, f - 0.008, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.038, 0.032, 0.03, 12));
  }
  g.at(0.365, 0.43, f, { rx: -Math.PI / 2 }, () => {                          // the round door, clothes behind the glass
    g.paint(METAL.steel); g.lathe(0, 0, 0, [[0.265, 0], [0.268, 0.02], [0.23, 0.045], [0.195, 0.045], [0.18, 0.025]], 22); g.paint('#27313a'); g.lathe(0, 0, 0, [[0.185, 0.026], [0.12, 0.05], [0.002, 0.058]], 18);
  });
  if (!S) { g.paint('#8fb0c4'); g.at(0.32, 0.5, f - 0.047, { rz: 0.6 }, () => g.box(0, 0, 0, 0.03, 0.13, 0.002, 0, 'kbtlr')); } g.paint(METAL.chrome); g.box(0.12, 0.38, f - 0.03, 0.03, 0.1, 0.03, 0);
  g.paint(DEEP(c, 0.93)); g.box(-0.365, 0.17, f - 0.012, 0.5, 0.52, 0.035, 0.018); g.paint(c); g.box(-0.365, 0.215, f - 0.032, 0.4, 0.43, 0.012, 0, 'k'); handle(g, -0.15, 0.44, f - 0.03, 0.16, METAL.chrome, true, 0.011);
  g.paint('#dbe3e6'); g.loft(-0.36, y, 0.05, [[0, 0.46, 0.34, 0.06], [0.2, 0.56, 0.42, 0.08], [0.225, 0.59, 0.45, 0.09]], {}); g.paint(DEEP('#dbe3e6', 0.6)); g.loft(-0.36, y + 0.15, 0.05, [[0, 0.5, 0.37, 0.06], [0.001, 0.5, 0.37, 0.06]], { capEnd: true }); folded(g, -0.46, y + 0.14, 0.06, 0.22, 0.055, 0.28, 3, [style.cloth[0], CLOTH.white, style.cloth[1]]); folded(g, -0.23, y + 0.14, 0.05, 0.2, 0.05, 0.26, 2, [style.cloth[1], style.accent[0]]);
  for (const [x, z, w, h, q] of [[0.22, 0.24, 0.13, 0.24, '#3f78a8'], [0.42, 0.26, 0.11, 0.19, '#d08a35']]) { g.paint(q); g.box(x, y, z, w, h, 0.09, 0.018); g.paint(PAPER); g.box(x, y + h * 0.25, z - 0.046, w * 0.76, h * 0.42, 0.002, 0, 'kbtlr'); g.cyl(x, y + h, z, 0.026, 0.026, 0.035, 8); } if (rnd() < 0.6) { g.paint(style.accent[1]); g.box(0.6, y, 0.2, 0.1, 0.15, 0.17, 0); }
  if (wall !== false && !S) for (const [x, q] of [[0.12, '#4a6f96'], [0.07, '#a0483c']]) { g.paint(q); g.tube([[x, 0.8, 0.44], [x, 1.02, 0.475], [x, 1.1, 0.49]], 0.011, 4); g.paint(METAL.steel); g.box(x, 1.08, 0.485, 0.03, 0.05, 0.025, 0, 'k'); }
}

// ---- the rest --------------------------------------------------------------------------------------------------
/** What is on: half-width w, from y0 to y1, facing -Z at z. */
function screen(glow, w, y0, y1, z, rnd) {
  const X = t => w * (1 - 2 * t), Y = t => y0 + (y1 - y0) * t, set = (c, k) => glow.paint(rgb(c).map(n => n * k + 0.004));
  const shape = (c, pts, layer, k = 0.85) => { set(c, k); const Z = z - layer * 0.0012, ids = pts.map(([u, v]) => glow.vert(X(u), Y(v), Z, 0, 0, -1, 0, 0)); for (let i = 1; i + 1 < ids.length; i++) glow.tri(ids[0], ids[i], ids[i + 1]); };      // corners counter-clockwise as the viewer sees them, 0..1
  const bar = (c, a, b, u, v, layer, k) => shape(c, [[a, u], [b, u], [b, v], [a, v]], layer, k), round = (c, x, y, r, layer, k) => shape(c, Array.from({ length: 12 }, (_, i) => [x + Math.cos(i / 12 * 6.283) * r * 0.58, y + Math.sin(i / 12 * 6.283) * r]), layer, k), kind = Math.floor(rnd() * 2);
  if (kind === 0) { bar('#7fb0d8', 0, 1, 0, 1, 0); bar('#c9dcea', 0, 1, 0.4, 0.62, 1); round('#f4e3b0', 0.76, 0.76, 0.09, 2, 1); shape('#5f7390', [[0.05, 0.36], [0.55, 0.36], [0.3, 0.84]], 3); shape('#8496ac', [[0.35, 0.36], [0.95, 0.36], [0.66, 0.7]], 4); shape('#e8eef2', [[0.245, 0.73], [0.355, 0.73], [0.3, 0.84]], 5); bar('#54804d', 0, 1, 0, 0.38, 6); shape('#7fa9c4', [[0.3, 0], [0.72, 0], [0.53, 0.38], [0.48, 0.38]], 7); }        // a film about mountains
  else { bar('#4f8a4a', 0, 1, 0, 1, 0); shape('#b98a5c', [[0.5, 0.06], [0.82, 0.46], [0.5, 0.86], [0.18, 0.46]], 1); shape('#5a9a54', [[0.5, 0.2], [0.7, 0.46], [0.5, 0.72], [0.3, 0.46]], 2); for (const [x, y] of [[0.5, 0.08], [0.8, 0.46], [0.5, 0.84], [0.2, 0.46]]) bar('#f4f1ea', x - 0.018, x + 0.018, y - 0.03, y + 0.03, 3, 1); round('#c9a06e', 0.5, 0.45, 0.07, 3); bar('#26303c', 0, 0.3, 0.88, 1, 4); bar('#e9e6dc', 0.03, 0.12, 0.92, 0.96, 5, 1); bar('#d8b24a', 0.17, 0.26, 0.92, 0.96, 5, 1); }        // baseball
}
function tv(g, { rnd, glow, halo, style }) {
  const c = style.wood, G = L.GRAIN, y = 0.48;
  g.paint(c, G); g.box(0, 0.45, 0, 1.5, 0.03, 0.47, 0.012); g.box(0, 0.09, 0.02, 1.46, 0.36, 0.42, 0, 'btk'); for (const x of [-0.66, 0.66]) for (const z of [-0.16, 0.18]) g.box(x, 0, z, 0.055, 0.09, 0.055, 0, 'tb');
  for (const s of [-1, 1]) { panel(g, s * 0.5, 0.1, -0.21, 0.43, 0.34, c, G, { rail: 0.045 }); knob(g, s * 0.32, 0.27, -0.21, style.metal); } g.paint(DEEP(c, 0.3)); g.box(0, 0.11, -0.1925, 0.54, 0.32, 0.002, 0, 'kbtlr'); g.paint(c, G); g.box(0, 0.27, -0.2, 0.54, 0.02, 0.02, 0, 'klr');
  g.paint(RUBBER); g.box(0, 0.29, -0.197, 0.36, 0.055, 0.012, 0, 'k'); g.paint([0.1, 0.9, 0.3]); g.box(-0.15, 0.31, -0.204, 0.008, 0.008, 0.002, 0, 'k'); for (const [x, q] of [[0.12, CLOTH.brick], [0.02, CLOTH.navy], [-0.1, CLOTH.sage]]) { g.paint(q); g.box(x, 0.12, -0.197, 0.07, 0.13, 0.012, 0, 'k'); }
  g.paint('#1c1d21'); for (const s of [-1, 1]) g.box(s * 0.42, y, 0.05, 0.05, 0.05, 0.2, 0); g.box(0, 0.53, 0.05, 1.3, 0.76, 0.04, 0.012); g.box(0, y, -0.1, 0.74, 0.05, 0.07, 0.012);
  screen(glow, 0.635, 0.545, 1.275, 0.0285, rnd); halo?.(0, 0.95, -0.25, 1.5, [0.028, 0.042, 0.06]); photo(g, 0.62, y, -0.08, 0.13, 0.16, METAL.brass, -0.2);
}
function plant(g, { rnd, style }) {
  const pot = pick(rnd, ['basket', 'clay', 'glaze']), y = 0.3, S = g.simple;
  if (pot === 'basket') { g.paint(WICKER, L.WICKER); g.lathe(0, 0, 0, [[0.14, 0], [0.18, 0.12], [0.165, 0.28], [0.15, 0.28], [0.14, 0.24]], 14); } else { g.paint(pot === 'clay' ? TERRACOTTA : pick(rnd, [CERAMIC, style.accent[0]])); g.lathe(0, 0, 0, [[0.12, 0], [0.17, 0.25], [0.17, 0.25], [0.19, 0.25], [0.19, 0.31], [0.165, 0.31], [0.155, 0.26]], 14); }
  g.paint(SOIL); g.cyl(0, 0.24, 0, 0.15, 0.15, 0.025, 10);
  const kind = Math.floor(rnd() * 3), blade = (a, r0, r1, h, w, bend, color) => {                     // one long leaf from the middle outwards
    const c = Math.cos(a), s = Math.sin(a), n = S ? 3 : 5, rows = []; for (let k = 0; k <= n; k++) { const t = k / n, r = r0 + (r1 - r0) * t ** 1.6, v = 0.26 + h * Math.sin(t * bend) / Math.sin(Math.min(bend, 1.57)), q = w * Math.sin(Math.min(1, t * 0.86 + 0.14) * 3.1) + 0.004; rows.push([[c * r - s * q, v, s * r + c * q], [c * (r - 0.01), v - 0.012, s * (r - 0.01)], [c * r + s * q, v, s * r - c * q]].map(([x, u, z]) => [Math.max(-0.31, Math.min(0.31, x)), u, Math.max(-0.31, Math.min(0.31, z))])); }
    g.paint(color, L.FLAT, 0.006); g.thin(() => g.skin(rows, { closed: false }));
  };
  if (kind === 0) for (let i = 0; i < 9; i++) blade(i * 2.4, 0.02 + (i % 3) * 0.03, 0.05 + (i % 3) * 0.045, 0.42 + rnd() * 0.36, 0.034, 1.4, i % 2 ? '#4f7f4c' : '#7f9f5a');         // snake plant
  else if (kind === 1) for (let i = 0; i < 11; i++) blade(i * 2.4, 0.02, 0.28, 0.42 + (i % 3) * 0.16, 0.055, 2.1, LEAF[i % 3]);          // palm-like fern
  else {                                          // rubber fig: a stem with leaves all round
    g.paint('#6f5644'); g.tube([[0, 0.25, 0], [0.02, 0.6, 0.01], [0, 0.92, 0]], [0.016, 0.013, 0.006], 5); if (!S) g.tube([[0.01, 0.45, 0], [0.09, 0.7, 0.05]], 0.009, 4);
    for (let i = 0; i < (S ? 18 : 34); i++) { const a = i * 2.4, t = i / (S ? 18 : 34), v = 0.44 + t * 0.6; g.paint(LEAF[i % 3], L.FLAT, 0.006); g.leaf(Math.cos(a) * 0.05, v, Math.sin(a) * 0.05, Math.cos(a), 0.7, Math.sin(a), 0.27 - t * 0.07, rnd); }
  }
}
/** Woven rugs: borders round a field, or a braided oval. */
/** Toys that lie about: [x, z] of their middle; low enough to step over. */
function toys(g, rnd, y, ...at) {
  at.forEach(([x, z], i) => trinket(g, x, y, z, () => (i * 0.25 + 0.1) % 0.75, { accent: ['#d9503f'] }, true)); if (rnd() < 0.6) { const [x, z] = at[0]; g.at(x, y, z, () => { for (const [k, q] of ['#4f9e68', '#e2ac35', '#3f75ad'].entries()) { g.paint(q); g.box(0.16 + (k % 2) * 0.09, k > 1 ? 0.07 : 0, 0.12 - (k > 1 ? 0 : k * 0.02), 0.07, 0.07, 0.07, 0, 'b'); } }); }
}
function rug(g, { rnd, style, room }) {
  if (style.kid) {                                // rings like a target, and what was played with last
    const n = g.simple ? 18 : 28, [a, b, c] = style.cloth; [a, CLOTH.white, c, b, CLOTH.white, a].forEach((q, i) => { g.paint(q, L.FABRIC); const k = 1 - i * 0.165; g.cap(Array.from({ length: n }, (_, j) => { const t = j / n * 6.283; return [Math.cos(t) * 0.74 * k, 0.01 + i * 0.0016, Math.sin(t) * 0.74 * k]; }), false); });
    toys(g, rnd, 0.018, [0.42, 0.3], [-0.38, 0.2], [0.1, -0.4]); return;
  }
  const a = style.cloth[2] ?? CLOTH.navy, b = CLOTH.oatmeal, c = style.accent[0], flat = (w, d, y, color, layer) => { g.paint(color, layer); g.box(0, 0, 0, w, y, d, 0, y > 0.012 ? 'blrfk' : 'b'); };
  if (room === 'bedroom' && rnd() < 0.5) {
    const n = g.simple ? 20 : 32, oval = (k, y, color) => { g.paint(color, L.FABRIC); g.cap(Array.from({ length: n }, (_, i) => { const t = i / n * 6.283; return [Math.cos(t) * 0.97 * k, y, Math.sin(t) * 0.73 * k]; }), false); };
    [a, b, c, b, a, CLOTH.greige, b].forEach((q, i) => oval(1 - i * 0.14, 0.01 + i * 0.0016, q)); return;
  }
  flat(1.9, 1.42, 0.011, a, L.CARPET); flat(1.78, 1.3, 0.0125, b, L.CARPET); flat(1.7, 1.22, 0.014, a, L.CARPET); flat(1.44, 0.96, 0.0155, rnd() < 0.5 ? DEEP(b, 0.86) : c, L.CARPET); flat(1.36, 0.88, 0.017, rnd() < 0.5 ? a : DEEP(b, 0.95), L.CARPET);
  const dia = (x, z, r, y, color, k = 1) => { g.paint(color, L.CARPET); g.quad([x - r * k, y, z], [x, y, z + r], [x + r * k, y, z], [x, y, z - r]); };
  dia(0, 0, 0.4, 0.0185, c, 1.35); dia(0, 0, 0.3, 0.02, b, 1.35); dia(0, 0, 0.17, 0.0215, a, 1.35); for (const s of [-1, 1]) for (const t of [-1, 1]) dia(s * 0.55, t * 0.32, 0.09, 0.0185, c);
  if (!g.simple) { for (let i = -4; i <= 4; i++) for (const s of [-1, 1]) dia(i * 0.17, s * 0.545, 0.034, 0.0155, c); g.paint(CLOTH.oatmeal, L.FABRIC); for (const s of [-1, 1]) for (let i = 0; i < 24; i++) g.box(s * 0.97, 0, -0.69 + i * 0.06, 0.04, 0.006, 0.02, 0, 'blrfk'); }
}
export const HOME_MODELS = { sofa, armchair, chair: seat, table, coffeetable: coffeeTable, counter, stove, fridge, toilet, sink, washer, bookshelf, dresser, nightstand, tv, plant, rug };
