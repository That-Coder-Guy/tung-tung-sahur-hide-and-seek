// Furniture of an ordinary American house. Same rules as in props.js; `style` = what this room is made of (props-kit.js roomStyle). What moves and
// what comes to light when somebody searches it goes through part, loot, bare and shut, see open-boxes.js.
// wall = false: there is a window or a door behind, so nothing hangs there. Kitchen cabinets on the wall are part of the house (world-house.js).
import { rng } from '../shared/constants.js';
import { LAYER as L } from './world-textures.js';
import { rgb } from './world-geo.js';
import { WOOD, METAL, CLOTH, CERAMIC, PAPER, STONE, SCREEN, SOIL, TERRACOTTA, WICKER, RUBBER } from './world-look.js';
import { pick, panel, knob, handle, leg, cushion, pillow, drape, books, bookStack, photo, mug, folded, tableLamp, LIGHT, DEEP, hollow, hole, well, rear, tray, lump, hang, garment, sock, sheet, openBook, bottle } from './props-kit.js';

const LEAF = ['#3f7a45', '#56904b', '#75a656'], JUNK = ['#d9493c', '#3f7fc4', '#e3b23c', '#4f9a5c'], BOOKS = ['#7a3530', '#2f4562', '#3f5a48', '#8b6a35', '#5a4634', '#a9a08c', '#6d4a5c', '#34373d', '#b0613f', '#4f6f86'];

/** A drawer: (x, y) = middle of the lower edge of its front, z = where that is. tug = how far it hangs out, crook = how askew, gap = how far behind the front the hole is seen. fill(g) puts something in it, around (0, 0, 0) = the middle of its floor. */
function drawer({ part, bare }, { x, y, z, w, h, d = 0.34, tug = 0.24, crook = 0, roll = 0, late = 0, gap = 0.0155, inside = '#c9a878' }, front, fill) {
  part({ at: [x, y, z], by: [crook * 0.12, -0.012, -tug], turn: [-0.05 - tug * 0.12, crook, roll], late, from: [x, y + 0.03, z + d * 0.45] }, front, g => tray(g, x, y, z, w, h, d, inside), fill && (g => g.at(x, y + 0.03, z + d * 0.45, () => fill(g))));
  bare(g => hole(g, x, y + 0.008, z + gap, w - 0.012, h - 0.016));
}

// ---- to sit on ------------------------------------------------------------------------------------
function sofa(g, o) { couch(g, 1.98, 3, o); }
function armchair(g, o) { if (o.style.dice < 0.45 || o.room === 'bedroom') couch(g, 0.96, 1, o); else recliner(g, o); }
/** Rolled or square arms, loose cushions with a gap between them, wooden feet. */
function couch(g, w, seats, { rnd, room, style, part, loot, bare }) {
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
    const x = (i - (n - 1) / 2) * W, up = n > 1 ? i === 0 : true, off = n > 1 && i === 1;        // one seat is stood on end, one leans in front of the sofa, one stays
    const seat = g => cushion(g, x, 0.295, -0.09, W - 0.012, 0.16, 0.68, 0.055, F, soft, n < 2 || i < 2), under = g => { g.paint(DEEP(c, 0.6), F); g.quad([x - W / 2 + 0.02, 0.297, -0.41], [x + W / 2 - 0.02, 0.297, -0.41], [x + W / 2 - 0.02, 0.297, 0.23], [x - W / 2 + 0.02, 0.297, 0.23]); };
    if (up) part({ at: [x, 0.3, 0.16], by: [0, 0.03, -0.02], turn: [1.12, 0, 0.09] }, seat, under); else if (off) part({ at: [x, 0.3, -0.43], by: [0.16, -0.27, -0.3], turn: [-1.13, 0.1, 0.05], late: 0.3 }, seat, under); else seat(g);
    g.at(x, 0.425, 0.195, { rx: 0.2 }, () => cushion(g, 0, 0, 0, W - 0.02, 0.425, 0.17, 0.06, F, LIGHT(c, 1.03)));
  }
  bare(g => { g.paint(DEEP(c, 0.3), F); g.quad([-inner / 2, 0.303, -0.41], [-inner / 2, 0.303, 0.2], [n > 1 ? W / 2 : inner / 2, 0.303, 0.2], [n > 1 ? W / 2 : inner / 2, 0.303, -0.41]); });      // what lives under the cushions
  const lost = -inner / 2 + W / 2; loot({ at: [lost + 0.02, 0.31, -0.24], from: [lost, 0.3, 0], ry: 0.7, late: 0.5 }, g => { g.paint(RUBBER); g.box(0, 0, 0, 0.05, 0.022, 0.19, 0, 'b'); g.paint('#d9493c'); g.box(0, 0.022, -0.06, 0.014, 0.004, 0.014, 0, 'b'); });
  loot({ at: [lost, 0.3, -0.2], from: [lost, 0.3, 0], hop: 0.1, late: 0.6 }, g => { [[-0.17, -0.12, METAL.brass], [-0.12, 0.02, '#f3e3b0'], [0.14, -0.08, METAL.brass], [0.17, 0.07, '#f3e3b0'], [-0.05, -0.15, '#f3e3b0'], [0.09, 0.12, METAL.chrome]].forEach(([x, z, q], i) => { g.paint(q); if (q[1] === 'f') g.ball(x, 0.022, z, 0.022, 0.018, 0.02, 5); else g.cyl(x, 0.004, z, 0.02, 0.02, 0.006, 7); if (i === 1 && !g.simple) g.ball(x + 0.03, 0.02, z + 0.02, 0.018, 0.016, 0.018, 5); }); });      // coins and old popcorn
  loot({ at: [lost + (n > 1 ? 0.16 : 0.2), 0.27, -0.44], from: [lost, 0.36, -0.1], ry: 1.2, late: 0.55 }, g => sock(g, CLOTH.white, '#d9493c'));
  const throwPillow = (x, color, layer, rz, away = 0) => part({ at: [x, 0.6, -0.02], by: [away, -0.5, -0.86], turn: [1.12, 0.7, 0], late: 0.35 }, g => pillow(g, x, 0.6, -0.02, 0.36, rz, 0.36, color, layer));
  if (n > 1) {
    throwPillow(-inner / 2 + 0.17, style.accent[0], F, 0.2, -0.12); throwPillow(inner / 2 - 0.17, style.accent[1], L.STRIPES, -0.24, 0.16);
    if (rnd() < 0.7) { const x = -w / 2 + A / 2, top = rolled ? 0.655 : 0.615, r = A / 2 + 0.014; drape(g, [[x - r - 0.008, top - 0.36], [x - r - 0.002, top - 0.2], ...(rolled ? [[x - r, top - 0.1], [x - r * 0.72, top - 0.024], [x, top + 0.012], [x + r * 0.72, top - 0.024], [x + r, top - 0.1]] : [[x - r, top - 0.03], [x - r + 0.03, top + 0.012], [x + r - 0.03, top + 0.012], [x + r, top - 0.03]]), [x + r + 0.002, top - 0.17]].reverse(), -0.07, 0.4, style.accent[2] ?? CLOTH.oatmeal, L.QUILT); }      // a blanket over the arm
  } else if (rnd() < 0.7) throwPillow(0.08, style.accent[0], F, 0.12, 0.12);
}
/** The chair in front of the television: padded in rolls, foot rest folded away, lever at the side. */
function recliner(g, { style, rnd, part, loot, bare }) {
  const c = rnd() < 0.5 ? CLOTH.leather : style.cloth[1], F = c === CLOTH.leather ? L.FLAT : L.FABRIC, soft = LIGHT(c, 1.12);
  g.paint(DEEP(c, 0.55), F); g.box(0, 0.02, 0.02, 0.78, 0.12, 0.78, 0);
  g.paint(DEEP(c, 0.88), F); g.box(0, 0.12, 0.03, 0.86, 0.2, 0.8, 0.025);
  for (const s of [-1, 1]) g.loft(s * 0.375, 0.1, -0.02, [[0, 0.18, 0.82, 0.05], [0.4, 0.19, 0.84, 0.06], [0.48, 0.21, 0.86, 0.08], [0.54, 0.16, 0.8, 0.06]], { capEnd: true });
  part({ at: [0, 0.3, 0.18], by: [0.01, 0.03, 0], turn: [0.95, 0.04, 0.05] }, g => cushion(g, 0, 0.29, -0.09, 0.56, 0.17, 0.68, 0.07, F, soft, true), g => { g.paint(DEEP(c, 0.55), F); g.quad([-0.27, 0.292, -0.42], [0.27, 0.292, -0.42], [0.27, 0.292, 0.24], [-0.27, 0.292, 0.24]); });
  part({ at: [0, 0.32, -0.38], by: [0, 0.03, -0.16], turn: [1.42, 0, 0.03], late: 0.2 }, g => g.at(0, 0.13, -0.4, { rx: 0.05 }, () => cushion(g, 0, 0, 0, 0.55, 0.19, 0.1, 0.04, F, soft, true)), g => { g.paint(METAL.steel); for (const s of [-0.2, 0.2]) g.box(s, 0.28, -0.32, 0.02, 0.02, 0.2, 0); });         // the foot rest has shot out
  bare(g => { g.paint(DEEP(c, 0.28), F); g.quad([-0.27, 0.322, -0.36], [-0.27, 0.322, 0.2], [0.27, 0.322, 0.2], [0.27, 0.322, -0.36]); });
  loot({ at: [0.05, 0.33, -0.14], from: [0, 0.3, 0.1], ry: 0.6, late: 0.5 }, g => { g.paint(RUBBER); g.box(0, 0, 0, 0.05, 0.022, 0.19, 0, 'b'); g.paint(METAL.brass); for (const [x, z] of [[-0.14, 0.02], [-0.1, -0.12], [0.13, 0.05]]) g.cyl(x, 0, z, 0.02, 0.02, 0.006, 7); g.paint('#f3e3b0'); for (const [x, z] of [[-0.18, -0.06], [0.1, -0.12], [0.17, 0.0]]) g.ball(x, 0.015, z, 0.022, 0.018, 0.02, 5); });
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
    cushion(g, 0, 0.4, -0.02, 0.45, 0.085, 0.44, 0.05, F, c, true); g.paint(RUBBER); g.tube([[0, 0.39, 0.1], [0, 0.4, 0.235], [0, 0.62, 0.235]], 0.02, 5);
    g.at(0, 0.53, 0.185, { rx: 0.1 }, () => { cushion(g, 0, 0, 0, 0.42, 0.44, 0.075, 0.05, F, LIGHT(c, 1.06), true); if (!S) { g.paint(DEEP(c, 0.7), F); for (const y of [0.15, 0.29]) g.box(0, y, -0.0385, 0.36, 0.008, 0.002, 0, 'kbtlr'); } });
    for (const s of [-1, 1]) { g.paint(RUBBER); g.tube([[s * 0.17, 0.39, 0.02], [s * 0.245, 0.42, 0.02], [s * 0.245, 0.6, 0.02]], 0.013, 4); g.box(s * 0.245, 0.6, -0.02, 0.045, 0.026, 0.24, 0); }
  });
}

// ---- tables -----------------------------------------------------------------------------------------
function table(g, o) {
  if (o.outdoor) return picnic(g, o); if (o.room === 'dining') return diningTable(g, o); if (o.room === 'kitchen') return (o.style.dines ? workTable : breakfast)(g, o); if (o.room !== 'study' && o.room !== 'bedroom') return coffee(g, o);
  const turned = o.seats?.some(q => q[1] > 0.6); if (turned) o.turned(); g.at(0, 0, 0, { ry: turned ? Math.PI : 0 }, () => desk(g, o));       // the knees go where the chair stands
}
/** Plate, knife and fork on a mat; (x, z) = its middle, ry = turned towards the one who eats there (0 = he sits at -z). */
function setting(g, x, z, y, ry, cloth) {
  g.at(x, y, z, { ry }, () => {
    g.paint(cloth, L.FABRIC); g.box(0, 0, 0, 0.42, 0.004, 0.29, 0, 'b'); g.paint(CERAMIC); g.lathe(0, 0.004, 0, [[0.055, 0], [0.112, 0.012], [0.118, 0.018], [0.075, 0.009]], 14, { capEnd: true });
    if (!g.simple) { g.paint(METAL.chrome); for (const [k, l] of [[-1, 0.15], [1, 0.16]]) g.box(k * 0.155, 0.004, 0, 0.012, 0.004, l, 0, 'b'); }
  });
}
/** The table of the dining room, for two to six; its chairs are things of their own (seat), laid for those who have one. */
function diningTable(g, o) {
  const { rnd, style, seats = [], part, away, loot, bare } = o;
  const c = style.wood, y = 0.75, S = g.simple, trestle = style.dice < 0.4;
  g.paint(c, L.GRAIN); g.box(0, 0.712, 0, 1.96, 0.038, 0.96, 0.016); g.box(0, 0.63, 0, trestle ? 1.3 : 1.76, 0.085, trestle ? 0.1 : 0.76, 0, 't');
  if (trestle) { for (const s of [-1, 1]) { const x = s * 0.62; g.box(x, 0.0, 0, 0.1, 0.07, 0.74, 0.016); g.box(x, 0.07, 0, 0.09, 0.5, 0.17, 0, 'tb'); g.box(x, 0.57, 0, 0.1, 0.142, 0.8, 0, 't'); } g.box(0, 0.24, 0, 1.2, 0.09, 0.05, 0, 'lr'); }
  else for (const x of [-0.87, 0.87]) for (const z of [-0.37, 0.37]) { g.box(x, 0.56, z, 0.09, 0.155, 0.09, 0, 't'); g.lathe(x, 0, z, [[0.025, 0], [0.038, 0.05], [0.028, 0.09], [0.047, 0.4], [0.034, 0.47], [0.047, 0.5], [0.04, 0.56]], 8); }
  const front = x => seats.some(q => q[1] < -0.4 && Math.abs(q[0] - x) < 0.36), dx = [0, 0.5, -0.5].find(x => !front(x)) ?? 0;          // the drawer opens where nobody sits
  if (!trestle) drawer(o, { x: dx, y: 0.637, z: -0.397, w: 0.46, h: 0.072, d: 0.3, tug: 0.25, crook: -0.15, late: 0.1 }, g => { panel(g, dx, 0.637, -0.397, 0.46, 0.072, c, L.GRAIN, { rail: 0.016 }); knob(g, dx, 0.673, -0.397, style.metal); }, cutlery);
  // the runner has gone over the edge and taken the flowers with it
  away({ at: [0.3, y, -0.1], late: 0.05 }, g => { g.paint(style.cloth[0], L.STRIPES); g.box(0, y, 0, 1.5, 0.004, 0.25, 0, 'b'); }, g => { g.paint(style.cloth[0], L.STRIPES); g.at(0.36, y, -0.22, { ry: -0.5 }, () => { g.box(-0.28, 0.0, 0, 0.62, 0.005, 0.25, 0, 'b'); lump(g, 0.12, 0.035, 0, 0.3, 0.07, 0.25, style.cloth[0], 0, L.STRIPES); }); });
  seats.forEach(([x, z], i) => {
    const end = Math.abs(x) > 1.1, X = end ? Math.sign(x) * 0.76 : x, Z = end ? Math.max(-0.25, Math.min(0.25, z)) : Math.sign(z) * 0.31, lay = g => setting(g, X, Z, y, end ? (x > 0 ? -Math.PI / 2 : Math.PI / 2) : z > 0 ? Math.PI : 0, style.cloth[1]);
    if (i % 3 === 2) lay(g); else part({ at: [X, y, Z], by: [i ? -0.07 : 0.06, 0.006 + i * 0.002, Z < 0 ? 0.05 : -0.04], turn: [0, i ? 0.55 : -0.4, 0], late: 0.2 + i * 0.05 }, lay);
  });
  loot({ at: [-0.42, 0, -0.98], from: [-0.3, 0.75, -0.3], ry: 0.4, late: 0.4 }, g => lump(g, 0, 0.05, 0, 0.26, 0.09, 0.2, style.cloth[1])); if (seats.length) loot({ at: [0.42, 0, -1.02], from: [0.4, 0.8, -0.3], ry: 0.3, spin: [0, 0, 4], late: 0.45 }, broken);
  if (rnd() < 0.5) {                              // flowers from the garden
    const bloom = pick(rnd, ['#d98a9a', '#e8c85a', '#f2efe6', '#b9476a']), seed = rnd() * 1e9;
    part({ at: [0, y + 0.075, 0], by: [-0.12, 0, -0.04], turn: [-0.5, 0, 1.52] }, g => {
      const dice = rng(seed); g.paint(style.accent[1]); g.lathe(0, y + 0.004, 0, [[0.05, 0], [0.075, 0.07], [0.04, 0.17], [0.055, 0.21]], 10);
      for (let i = 0; i < (S ? 7 : 12); i++) { const a = i * 2.4, k = 0.05 + (i % 3) * 0.035, h = 0.34 + (i % 4) * 0.035; g.paint(LEAF[i % 3], L.FLAT, 0.004); g.leaf(0, y + 0.2, 0, Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5, 0.2, dice); g.paint('#5b8a4e'); g.tube([[Math.cos(a) * 0.02, y + 0.19, Math.sin(a) * 0.02], [Math.cos(a) * k * 1.5, y + h, Math.sin(a) * k * 1.5]], 0.0072, 3); g.paint(bloom); g.ball(Math.cos(a) * k * 1.5, y + h, Math.sin(a) * k * 1.5, 0.036, 0.028, 0.036, 6); }
    });
    bare(g => { g.paint('#9fc4d6'); g.loft(-0.34, y + 0.001, -0.08, [[0, 0.34, 0.2, 0.09], [0.0035, 0.32, 0.18, 0.08]], { capEnd: true }); }, [-0.2, y, 0]);          // its water
  } else {
    fruitBowl(g, o, 0, y + 0.004, 0, style.accent[0]);
    for (const s of [-1, 1]) part({ at: [s * 0.36, y + 0.02, 0], by: [s > 0 ? 0 : -0.1, 0.004, s > 0 ? 0 : -0.1], turn: s > 0 ? [0, 0, 0] : [0, 0.5, 1.53], late: 0.2 }, g => { g.paint(METAL.brass); g.lathe(s * 0.36, y + 0.004, 0, [[0.045, 0], [0.012, 0.02], [0.012, 0.13], [0.024, 0.15]], 8); g.paint(CERAMIC); g.cyl(s * 0.36, y + 0.15, 0, 0.012, 0.011, 0.17, 6); });
  }
}
/** Knives and forks in their drawer. */
function cutlery(g) { g.paint(METAL.chrome); for (let i = 0; i < 5; i++) g.at(-0.16 + i * 0.075, 0.01, 0.02, { ry: (i % 3 - 1) * 0.3 }, () => { g.box(0, 0, 0, 0.012, 0.005, 0.17, 0, 'b'); g.box(0, 0, -0.1, 0.03, 0.007, 0.045, 0, 'b'); }); }
/** That was a plate. */
function broken(g) { g.paint(CERAMIC); for (const [x, z, r] of [[0, 0, 0.4], [0.13, 0.05, 2.4], [0.04, -0.13, 4.2]]) g.at(x, 0.024, z, { ry: r }, () => g.skin([[[0, 0, 0], [0.11, 0, 0], [0.08, 0, 0.08]], [[0, 0.012, 0], [0.11, 0.022, 0], [0.08, 0.022, 0.08]]], { capEnd: true })); }
/** A bowl of fruit, for a while: searched, it is upside down and two pieces have rolled off the table. (x, y, z) = its foot, y also the height of the table. */
function fruitBowl(g, { part }, x, y, z, color) {
  part({ at: [x, y + 0.05, z], by: [-0.06, 0.036, -0.08], turn: [Math.PI, 0.5, 0] }, g => { g.paint(color); g.lathe(x, y, z, [[0.06, 0], [0.075, 0.015], [0.14, 0.07], [0.15, 0.085], [0.138, 0.08], [0.06, 0.03]], 14, { capEnd: true }); }, g => { g.paint(DEEP(color, 0.8)); g.cyl(x, y - 0.002, z, 0.06, 0.06, 0.003, 10); });
  for (const [i, q] of ['#b0382c', '#c98a2e', '#8fa845', '#b0382c'].entries()) {
    const a = x + Math.cos(i * 2.1) * 0.06 * (i < 3), v = y + 0.085 + (i > 2 ? 0.045 : 0), b = z + Math.sin(i * 2.1) * 0.06 * (i < 3), to = [[0.32, y + 0.04, -0.05], [-0.32, y + 0.04, -0.3], [0.62, 0.066, -0.84], [-0.3, 0.066, -0.92]][i];
    part({ at: [a, v, b], by: [to[0] - a, to[1] - v, to[2] - b], turn: [-4, 0, 2], late: 0.2 + i * 0.2, loose: 0.1 }, g => { g.paint(q); g.ball(a, v, b, 0.043, 0.04, 0.043, 6); });
  }
}
/** The work table in the middle of a kitchen: a thick wooden top on a painted frame, pots and baskets on the shelf below. */
function workTable(g, o) {
  const { rnd, style, part, loot } = o;
  const c = style.paint, G = c === WOOD.oak ? L.GRAIN : L.FLAT, y = 0.76, S = g.simple;
  g.paint(WOOD.maple, L.GRAIN); g.box(0, 0.7, 0, 1.94, 0.06, 0.94, 0.016); g.paint(c, G); g.box(0, 0.54, 0, 1.76, 0.16, 0.78, 0, 'tb'); for (const x of [-0.86, 0.86]) for (const z of [-0.37, 0.37]) g.box(x, 0, z, 0.085, 0.7, 0.085, 0, 'tb');
  const front = (g, x) => { panel(g, x, 0.548, -0.391, 0.52, 0.143, c, G, { rail: 0.025, back: 0 }); knob(g, x, 0.62, -0.391, style.metal); };
  g.at(0, 0, 0, { ry: Math.PI }, () => { for (const x of [-0.55, 0, 0.55]) front(g, x); }); front(g, 0);
  for (const x of [-0.55, 0.55]) drawer(o, { x, y: 0.548, z: -0.391, w: 0.52, h: 0.143, d: 0.36, tug: x < 0 ? 0.28 : 0.15, crook: x < 0 ? 0.14 : -0.12, late: x < 0 ? 0 : 0.3, gap: -0.001, inside: WOOD.maple }, g => front(g, x), x < 0 ? cutlery : g => utensils(g, 2));
  g.paint(WOOD.maple, L.GRAIN); for (const z of S ? [0] : [-0.27, -0.09, 0.09, 0.27]) g.box(0, 0.15, z, 1.7, 0.025, S ? 0.72 : 0.155, 0, 'lr');
  const basket = x => g => { g.paint(WICKER, L.WICKER); g.box(x, 0.175, 0, 0.42, 0.2, 0.52, 0.02); }; basket(-0.57)(g);
  part({ at: [0.6, 0.175, -0.26], by: [-0.04, 0, -0.27], turn: [0, 0.22, 0], late: 0.15 }, basket(0.6), g => { well(g, 0.6, 0.378, 0, 0.36, 0.46, '#3a2616'); for (const [x, z, q] of [[0.52, -0.13, '#c98d4d'], [0.67, -0.1, '#b98a5a'], [0.56, 0.05, '#c98d4d'], [0.66, 0.08, '#a87a4a']]) { g.paint(q); g.ball(x, 0.385, z, 0.07, 0.05, 0.055, 6); } });          // potatoes
  g.paint(DEEP(style.accent[0], 0.85)); g.lathe(0.05, 0.175, -0.1, [[0.15, 0], [0.16, 0.13]], 14); for (const s of [-1, 1]) g.box(0.05 + s * 0.175, 0.27, -0.1, 0.04, 0.016, 0.07, 0);          // the big pot, its lid
  part({ at: [0.05, 0.305, -0.1], by: [-0.22, -0.13, -0.24], turn: [-1.15, 0.3, 0], late: 0.25, loose: 0.4 }, g => { g.paint(DEEP(style.accent[0], 0.85)); g.lathe(0.05, 0.305, -0.1, [[0.16, 0], [0.165, 0.005], [0.1, 0.04], [0.02, 0.05]], 14); g.paint(RUBBER); g.ball(0.05, 0.365, -0.1, 0.025, 0.018, 0.025, 6); }, g => { g.paint(DEEP(style.accent[0], 0.6)); g.at(0.05, 0.306, -0.1, { rx: Math.PI }, () => g.cyl(0, 0, 0, 0.155, 0.155, 0.001, 12)); });
  o.bare(g => { g.paint('#17181b'); g.cyl(0.05, 0.3, -0.1, 0.15, 0.15, 0.002, 12); });
  g.paint(WOOD.walnut, L.GRAIN); g.at(-0.42, y, 0.08, { ry: 0.2 }, () => g.box(0, 0, 0, 0.44, 0.022, 0.28, 0, 'b'));
  part({ at: [-0.46, y + 0.07, 0.08], by: [-0.02, -0.71, -0.86], turn: [-6.1, 0.6, 0], late: 0.2, loose: 0.2 }, g => { g.paint('#c98d4d'); g.at(-0.46, y + 0.022, 0.08, { ry: 0.5 }, () => g.loft(0, 0, 0, [[0, 0.24, 0.1, 0.04], [0.05, 0.26, 0.12, 0.05], [0.09, 0.2, 0.06, 0.03]], { capEnd: true })); });      // bread on its board
  loot({ at: [-0.42, y + 0.022, 0.06], from: [-0.46, y + 0.1, 0.08], hop: 0.05, late: 0.35 }, g => { g.paint('#e8cf9a'); for (let i = 0; i < 3; i++) g.at(-0.09 + i * 0.08, 0, 0, { rz: i ? 0.3 : 0 }, () => g.box(0, 0, 0, 0.075, 0.018, 0.09, 0, 'b')); });
  fruitBowl(g, o, 0.38, y, 0.02, style.accent[1]); if (rnd() < 0.6) { g.paint(CERAMIC); g.lathe(0.74, y, -0.2, [[0.05, 0], [0.065, 0.06], [0.05, 0.15], [0.056, 0.17]], 10, { capEnd: true }); for (let i = 0; i < 3; i++) { g.paint(i % 2 ? WOOD.maple : WOOD.oak); g.at(0.74, y + 0.05, -0.2, { rz: (i - 1) * 0.2, rx: (i % 2) * 0.2 }, () => { g.box(0, 0, 0, 0.012, 0.2, 0.01, 0, 'b'); g.box(0, 0.19, 0, 0.04, 0.06, 0.012, 0); }); } }
}
/** A kitchen table with four chairs pushed under it. */
function breakfast(g, o) {
  const { rnd, style, part, loot } = o;
  const c = style.wood, y = 0.75, painted = rnd() < 0.4 ? WOOD.painted : c;
  g.paint(c, L.GRAIN); g.box(0, 0.712, 0, 1.94, 0.038, 0.78, 0.016); g.paint(painted, L.GRAIN); g.box(0, 0.63, 0, 1.76, 0.085, 0.62, 0, 'tb');
  for (const x of [-0.86, 0.86]) for (const z of [-0.29, 0.29]) { g.box(x, 0.56, z, 0.08, 0.155, 0.08, 0, 't'); g.lathe(x, 0, z, [[0.022, 0], [0.034, 0.05], [0.025, 0.09], [0.042, 0.4], [0.03, 0.47], [0.043, 0.5], [0.036, 0.56]], 8); }
  for (const x of [-0.45, 0.45]) { chair(g, x, 0.33, 0, painted); part({ at: [x, 0, -0.33], by: [x > 0 ? 0.14 : -0.06, 0, x > 0 ? -0.38 : -0.26], turn: [0, x > 0 ? 0.85 : -0.4, 0], late: x > 0 ? 0 : 0.25 }, g => chair(g, x, -0.33, Math.PI, painted)); }        // pushed about
  const flat = g => { panel(g, 0, 0.636, -0.327, 0.46, 0.072, painted, L.GRAIN, { rail: 0.016 }); knob(g, 0, 0.672, -0.327, style.metal); };
  drawer(o, { x: 0, y: 0.636, z: -0.327, w: 0.46, h: 0.072, d: 0.3, tug: 0.27, crook: 0.16, late: 0.1 }, flat, cutlery);
  for (const x of [-0.45, 0.45]) for (const s of [-1, 1]) setting(g, x, s * 0.235, y, s > 0 ? Math.PI : 0, style.cloth[0]);
  fruitBowl(g, o, 0, y, 0, style.accent[0]);
  loot({ at: [-0.62, 0, -0.78], from: [-0.4, 0.6, -0.2], ry: 0.4, late: 0.5 }, g => { g.paint(style.cloth[0], L.FABRIC); lump(g, 0, 0.05, 0, 0.26, 0.09, 0.2, style.cloth[0]); });
}
/** Low table on the rug in front of the sofa, 1 m long. */
function coffeeTable(g, { rnd, style }) {
  const c = style.wood, y = 0.45, S = g.simple, slim = style.dice > 0.55;
  g.paint(c, L.GRAIN); g.box(0, 0.415, 0, 0.98, 0.035, 0.49, 0.016);
  if (slim) { g.box(0, 0.36, 0, 0.8, 0.055, 0.36, 0, 't'); for (const x of [-0.41, 0.41]) for (const z of [-0.17, 0.17]) leg(g, x, z, 0.415, 0.024, c, x > 0 ? 0.045 : -0.045, z > 0 ? 0.04 : -0.04); }
  else { for (const x of [-0.45, 0.45]) for (const z of [-0.205, 0.205]) g.box(x, 0, z, 0.055, 0.415, 0.055, 0, 'tb'); g.box(0, 0.35, 0, 0.86, 0.065, 0.4, 0, 't'); g.box(0, 0.12, 0, 0.88, 0.022, 0.42, 0); bookStack(g, -0.2, 0.142, 0, 3, rnd, [CLOTH.sky, PAPER, CLOTH.brick], 0.28, 0.21); if (!S) { g.paint(WICKER, L.WICKER); g.box(0.21, 0.142, 0, 0.32, 0.13, 0.28, 0.016); } }
  bookStack(g, 0.3, y, 0.04, 2, rnd, BOOKS, 0.27, 0.2); g.paint(DEEP(c, 0.8), L.GRAIN); g.box(-0.17, y, 0, 0.4, 0.014, 0.28, 0, 'b'); if (!S) for (const s of [-1, 1]) { g.box(-0.17, y, s * 0.135, 0.4, 0.035, 0.012, 0, 'b'); g.box(-0.17 + s * 0.195, y, 0, 0.012, 0.035, 0.27, 0, 'b'); }
  g.paint(CERAMIC); g.cyl(-0.28, y + 0.014, 0.05, 0.042, 0.042, 0.08, 10); mug(g, -0.09, y + 0.014, 0.04, style.accent[0]); g.paint(RUBBER); g.at(-0.16, y + 0.014, -0.075, { ry: 1.2 }, () => g.box(0, 0, 0, 0.042, 0.016, 0.16, 0, 'b'));          // candle, mug, remote control
}
/** Low table of the living room. */
function coffee(g, o) {
  const { rnd, style, part, loot, mess } = o;
  const c = style.wood, y = 0.545;
  g.paint(c, L.GRAIN); g.box(0, 0.5, 0, 1.7, 0.045, 0.84, 0.018); g.box(0, 0.42, 0, 1.54, 0.08, 0.7, 0, 'tb'); g.box(0, 0.15, 0, 1.52, 0.028, 0.68, 0);
  for (const x of [-0.76, 0.76]) for (const z of [-0.34, 0.34]) g.box(x, 0, z, 0.075, 0.5, 0.075, 0, 'tb');
  g.paint(DEEP(c, 0.55)); if (!g.simple) for (const [a, b] of [[0.02, 0.7], [-0.7, -0.02]]) g.box((a + b) / 2, 0.43, 0.351, b - a, 0.06, 0.003, 0, 'fbtlr');
  for (const x of [-0.36, 0.36]) drawer(o, { x, y: 0.424, z: -0.367, w: 0.68, h: 0.072, d: 0.36, tug: x > 0 ? 0.15 : 0.3, crook: x > 0 ? 0.05 : -0.13, late: x > 0 ? 0.3 : 0, inside: c }, g => { panel(g, x, 0.424, -0.367, 0.68, 0.072, c, L.GRAIN, { rail: 0.014 }); knob(g, x, 0.462, -0.367, style.metal); }, g => { g.paint(PAPER); g.at(0.1, 0.004, -0.04, { ry: 0.4 }, () => g.box(0, 0, 0, 0.21, 0.012, 0.26, 0, 'b')); g.paint('#d9493c'); g.at(-0.16, 0.004, -0.06, { ry: -0.5 }, () => g.box(0, 0, 0, 0.1, 0.03, 0.14, 0, 'b')); });
  bookStack(g, 0.5, y, 0.1, 3, rnd, BOOKS, 0.3, 0.22); bookStack(g, -0.45, 0.178, 0, 4, rnd, [CLOTH.sky, PAPER, CLOTH.brick, PAPER], 0.3, 0.23);
  part({ at: [0.32, 0, 0], by: [0.06, -0.15, -0.6], turn: [0, 0.3, 0], late: 0.15 }, g => { g.paint(WICKER, L.WICKER); g.box(0.32, 0.178, 0, 0.42, 0.17, 0.34, 0.02, 't'); g.box(0.32, 0.335, 0, 0.4, 0.012, 0.32, 0); }, g => { JUNK.forEach((q, i) => { g.paint(q); g.at(0.2 + i * 0.08, 0.345, (i % 2 - 0.5) * 0.16, { ry: i, rx: 0.3 * i }, () => (i % 2 ? g.ball(0, 0.04, 0, 0.055, 0.055, 0.055, 7) : g.box(0, 0, 0, 0.1, 0.075, 0.1, 0))); }); });
  for (let i = 0; i < 3; i++) loot({ at: [-0.62 + i * 0.24, 0, -0.66 - mess() * 0.2], from: [-0.45, 0.25, 0], ry: mess() * 3, hop: 0.1, late: 0.3 + i * 0.15 }, g => (i === 1 ? openBook(g, CLOTH.brick, 0.8) : sheet(g, i ? CLOTH.sky : PAPER)));
  g.paint(DEEP(c, 0.8), L.GRAIN); g.box(-0.18, y, 0, 0.5, 0.014, 0.34, 0, 'b'); for (const s of [-1, 1]) { g.box(-0.18, y, s * 0.165, 0.5, 0.045, 0.014, 0, 'b'); g.box(-0.18 + s * 0.245, y, 0, 0.014, 0.045, 0.34, 0, 'b'); }        // a tray: candle, mug, remote control
  g.paint(CERAMIC); g.cyl(-0.3, y + 0.014, 0.06, 0.05, 0.05, 0.09, 12); g.paint('#3a3330'); g.cyl(-0.3, y + 0.104, 0.06, 0.003, 0.003, 0.018, 3); mug(g, -0.07, y + 0.014, 0.05, style.accent[0]); g.paint(RUBBER); g.at(-0.17, y + 0.014, -0.08, { ry: 1.2 }, () => g.box(0, 0, 0, 0.045, 0.016, 0.17, 0, 'b'));
}
function desk(g, o) {
  const { rnd, glow, halo, style, loot, mess } = o;
  const c = style.wood, y = 0.75;
  g.paint(c, L.GRAIN); g.box(0, 0.715, 0, 1.92, 0.035, 0.8, 0.016);
  for (const s of [-1, 1]) { g.paint(c, L.GRAIN); g.box(s * 0.67, 0.05, 0.02, 0.46, 0.665, 0.68, 0, 't'); g.paint(DEEP(c, 0.6), L.GRAIN); g.box(s * 0.67, 0, 0.03, 0.42, 0.05, 0.62, 0, 'tb'); for (const [i, [v, h]] of [[0.08, 0.27], [0.365, 0.16], [0.54, 0.16]].entries()) {
    const front = g => { panel(g, s * 0.67, v, -0.34, 0.42, h, c, L.GRAIN, { rail: 0.03 }); handle(g, s * 0.67, v + h - 0.06, -0.34, 0.11, style.metal); }, tug = s < 0 ? [0.34, 0, 0.15][i] : [0, 0.26, 0.09][i]; if (!tug) { front(g); continue; }
    drawer(o, { x: s * 0.67, y: v, z: -0.34, w: 0.42, h, d: 0.36, tug, crook: [0.07, -0.14, 0.12][i], late: i * 0.25 }, front, g => { ['#e3b23c', '#7ba6c9', '#d98a7a', PAPER].slice(0, g.simple ? 3 : 4).forEach((q, k) => { g.paint(q); g.at((k % 2 - 0.5) * 0.03, 0.01, -0.13 + k * 0.07, { rx: -0.25 + k * 0.1, rz: (k - 1) * 0.05 }, () => g.box(0, 0, 0, 0.3, Math.max(0.1, h * 0.95), 0.012, 0, 'b')); }); });
  } }
  g.paint(c, L.GRAIN); g.box(0, 0.32, 0.3, 0.9, 0.4, 0.02, 0, 'b');
  drawer(o, { x: 0, y: 0.62, z: -0.31, w: 0.86, h: 0.09, d: 0.34, tug: 0.2, crook: -0.08, late: 0.15 }, g => { panel(g, 0, 0.62, -0.31, 0.86, 0.09, c, L.GRAIN, { rail: 0.02 }); knob(g, 0, 0.665, -0.31, style.metal); }, g => { JUNK.forEach((q, i) => { g.paint(q); g.at(-0.26 + i * 0.15, 0.008, -0.06, { ry: 0.5 + i }, () => g.box(0, 0, 0, 0.012, 0.012, 0.16, 0, 'b')); }); g.paint(PAPER); g.box(0.28, 0, -0.04, 0.18, 0.02, 0.2, 0, 'b'); });
  for (let i = 0; i < 4; i++) loot({ at: [-0.62 + i * 0.36 + mess() * 0.1, 0, -0.72 - mess() * 0.28], from: [-0.4, 0.6, -0.2], ry: mess() * 6, hop: 0.5, late: 0.2 + i * 0.15 }, g => (i === 2 ? lump(g, 0, 0.055, 0, 0.11, 0.1, 0.1, PAPER, 0, L.FLAT) : sheet(g, i === 3 ? '#efe0a0' : PAPER)));
  g.at(0, y, -0.02, { ry: 0.12 }, () => { g.paint(METAL.steel); g.box(0, 0, 0, 0.36, 0.014, 0.25, 0, 'b'); g.paint('#26282d'); g.box(0, 0.014, 0.02, 0.32, 0.003, 0.13, 0, 'b'); g.at(0, 0.014, 0.125, { rx: 0.3 }, () => { g.paint(METAL.steel); g.box(0, 0, 0.006, 0.36, 0.24, 0.01, 0); g.paint('#cfe0ea'); g.box(0, 0.012, 0, 0.335, 0.215, 0.002, 0, 'kbtlr'); }); });
  tableLamp(g, glow, halo, -0.72, y, 0.18, METAL.brass, 1.05); bookStack(g, 0.7, y, 0.16, 4, rnd, BOOKS); photo(g, 0.4, y, 0.24, 0.15, 0.19, WOOD.walnut, -0.25);
  g.paint(style.accent[1]); g.lathe(-0.45, y, 0.22, [[0.035, 0], [0.038, 0.09]], 8, { capEnd: true }); for (let i = 0; i < 3; i++) { g.paint(['#d3a23c', '#2f4562', '#7a3530'][i]); g.at(-0.45, y + 0.02, 0.22, { rz: (i - 1) * 0.22, rx: i * 0.1 }, () => g.box(0, 0, 0, 0.007, 0.15, 0.007, 0, 'b')); }
  g.paint(PAPER); g.at(-0.36, y, -0.2, { ry: -0.15 }, () => g.box(0, 0, 0, 0.21, 0.006, 0.28, 0, 'b')); mug(g, 0.36, y, -0.18, style.accent[0]);
}
function picnic(g, { rnd, part, loot, bare }) {
  const c = pick(rnd, ['#a67c50', '#8a6a4a', '#b5895a']); g.paint(c, L.GRAIN);
  for (let i = 0; i < 4; i++) g.box(0, 0.7, (i - 1.5) * 0.147, 1.9, 0.04, 0.138, 0); for (const s of [-1, 1]) g.box(0, 0.41, s * 0.44, 1.9, 0.04, 0.17, 0);
  for (const x of [-0.68, 0.68]) { g.box(x, 0.36, 0, 0.045, 0.06, 1.0, 0); g.box(x, 0.65, 0, 0.045, 0.05, 0.56, 0); for (const s of [-1, 1]) g.at(x + 0.03 * s, 0, s * 0.42, { rx: -s * 0.42 }, () => g.box(0, 0, 0, 0.04, 0.75, 0.08, 0, 'b')); }
  g.paint(CERAMIC); g.lathe(-0.35, 0.74, 0, [[0.05, 0], [0.075, 0.2], [0.07, 0.2]], 10, { capEnd: true }); g.paint('#d9a441'); g.lathe(-0.35, 0.74, 0, [[0.068, 0.17], [0.002, 0.171]], 8); for (const [x, z] of [[-0.12, 0.1], [-0.6, -0.1]]) mug(g, x, 0.74, z, CLOTH.brick);
  g.paint(WICKER, L.WICKER); g.box(0.42, 0.74, 0, 0.5, 0.2, 0.32, 0, 'tb'); g.paint(DEEP(WICKER, 0.75), L.WICKER); g.tube([[0.42, 0.9, -0.17], [0.42, 1.1, -0.12], [0.42, 1.1, 0.12], [0.42, 0.9, 0.17]], 0.016, 5);          // the basket
  for (const s of [-1, 1]) part({ at: [0.42 + s * 0.01, 0.945, 0], turn: [0, 0, s * (s > 0 ? 1.9 : 1.2)], late: s > 0 ? 0 : 0.3 }, g => { g.paint(DEEP(WICKER, 0.88), L.WICKER); g.box(0.42 + s * 0.13, 0.94, 0, 0.25, 0.018, 0.34, 0); });
  bare(g => { well(g, 0.42, 0.938, 0, 0.47, 0.3, '#2a1c12'); g.paint('#d9493c', L.FABRIC); lump(g, 0.3, 0.9, 0, 0.2, 0.12, 0.24, '#d9493c'); g.paint('#8fa845'); g.ball(0.48, 0.92, -0.06, 0.05, 0.05, 0.05, 7); g.paint('#c98d4d'); g.ball(0.55, 0.92, 0.05, 0.07, 0.05, 0.05, 7); });
  loot({ at: [0.36, 0.935, -0.17], from: [0.42, 0.85, 0], hop: 0.1, late: 0.3 }, g => hang(g, 0, 0, 0, 0.24, 0.24, 0.1, '#f3efe4', 0.1, L.FABRIC)); loot({ at: [0.05, 0.745, -0.2], from: [0.42, 0.9, 0], ry: 0.6, late: 0.45 }, g => { g.paint('#e8cf9a'); g.box(0, 0, 0, 0.13, 0.03, 0.12, 0, 'b'); g.paint('#8fa845'); g.box(0, 0.03, 0, 0.14, 0.012, 0.13, 0, 'b'); g.paint('#e8cf9a'); g.box(0.01, 0.042, 0, 0.13, 0.03, 0.12, 0, 'b'); });
  loot({ at: [0.75, 0, -0.75], from: [0.42, 0.9, 0], hop: 0.4, late: 0.5 }, g => { g.paint('#b0382c'); g.ball(0, 0.05, 0, 0.05, 0.05, 0.05, 7); });
}

// ---- kitchen ----------------------------------------------------------------------------------------------
/** A cupboard door that swings open; side = where its hinge is, -1 = -X. Its front is at z; far = how wide it opens, in radians. */
function swing(o, side, x, y, z, w, h, color, { far = 1.85, late = 0, layer = L.FLAT }, front, more) {
  o.part({ at: [x + side * w / 2, y, z], turn: [0, -side * far, 0], late }, front, g => { rear(g, x, y, z + 0.022, w, h, color, layer); more?.(g); });
}
/** What stands in a kitchen cupboard, on a shelf at y and w wide: pots and tins below eye level, so they are simple. */
function stock(g, x, y, z, w, k) {
  const pot = (px, r, h, q) => { g.paint(q); g.cyl(px, y, z, r, r, h, 8); g.paint(DEEP(q, 0.35)); g.cyl(px, y + h, z, r * 0.88, r * 0.88, 0.002, 8); g.paint(RUBBER); g.box(px, y + h * 0.7, z - r - 0.02, 0.022, 0.018, 0.05, 0, 'k'); };
  if (k % 3 === 0) { pot(x - w * 0.2, 0.1, 0.11, METAL.steel); pot(x + w * 0.27, 0.07, 0.08, '#b5452f'); } else if (k % 3 === 1) JUNK.slice(0, 3).forEach((q, i) => { g.paint(q); g.box(x + (i - 1) * w * 0.29, y, z, w * 0.21, 0.13 + (i % 2) * 0.05, 0.09, 0, 'bk'); }); else for (let i = 0; i < 3; i++) { g.paint(['#d8dcdf', '#d9493c', '#e3b23c'][i]); g.cyl(x + (i - 1) * w * 0.28, y, z, 0.045, 0.045, 0.12, 7); }
}
/** One unit of the kitchen, 0.5 m wide: toe kick, door, drawer. */
function unit(g, o, w = 0.5, drawers = true) {
  const { style, part, shut, bare, loot, mess } = o, c = style.paint, wood = c === WOOD.oak ? L.GRAIN : L.FLAT;
  g.paint('#3a3835'); g.box(0, 0, 0.05, w, 0.09, 0.38, 0, 'tb'); g.paint(c, wood); g.box(0, 0.09, 0.025, w, 0.77, 0.43, 0, 'btf'); shut(g => { g.paint(c, wood); g.box(0, 0.09, 0.025, w, 0.77, 0.43, 0, 'btklr'); });
  const n = w > 0.7 ? 2 : 1, W = w / n, tall = drawers ? 0.545 : 0.74, dice = Math.floor(mess() * 6), side = n > 1 ? 0 : 1;
  bare(g => { hollow(g, 0, 0.1, -0.19, w - 0.03, 0.75, 0.4, drawers ? '#d8c3a0' : '#cfc8b8'); if (drawers) { g.paint('#b89a72', L.GRAIN); g.box(0, 0.36, 0.01, w - 0.04, 0.016, 0.36, 0, 'klr'); stock(g, 0, 0.376, -0.03, w - 0.08, dice); stock(g, 0, 0.115, -0.03, w - 0.08, dice + 1); g.paint(DEEP(c, 0.9), wood); g.box(0, 0.65, -0.18, w, 0.016, 0.03, 0, 'k'); } else plumbing(g); g.paint(c, wood); for (const s of [-1, 1]) g.box(s * (w / 2 - 0.009), 0.09, -0.18, 0.018, 0.77, 0.02, 0, 'btk'); });
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * W, s = side || (i ? 1 : -1), kx = x + (i ? 1 : -1) * (W / 2 - 0.045);
    swing(o, s, x, 0.105, -0.208, W - 0.016, tall, c, { far: 1.72 + mess() * 0.35, layer: wood }, g => { panel(g, x, 0.105, -0.208, W - 0.016, tall, c, wood); knob(g, kx, drawers ? 0.59 : 0.78, -0.208, style.metal); });
    if (drawers) drawer(o, { x, y: 0.665, z: -0.208, w: W - 0.016, h: 0.175, tug: 0.16 + mess() * 0.12, crook: (mess() - 0.5) * 0.34, late: 0.3, inside: '#cdb48c' }, g => { panel(g, x, 0.665, -0.208, W - 0.016, 0.175, c, wood, { rail: 0.035 }); knob(g, x, 0.752, -0.208, style.metal); }, g => utensils(g, dice));
  }
  if (dice === 0) loot({ at: [-0.1, 0, -0.62], from: [0, 0.3, 0], ry: 1, late: 0.4 }, g => { g.paint(METAL.steel); g.at(0, 0.024, 0, { rx: 0.1 }, () => g.lathe(0, 0, 0, [[0.13, 0], [0.12, 0.012], [0.03, 0.03]], 12, { capEnd: true })); g.paint(RUBBER); g.cyl(0, 0.05, 0, 0.018, 0.022, 0.025, 6); });
  if (dice === 3) loot({ at: [0.12, 0, -0.68], from: [0, 0.3, 0], ry: 2.2, spin: [0, 0, 6], late: 0.4 }, g => g.at(0, 0.07, 0, { rx: Math.PI / 2 }, () => { g.paint('#d9493c'); g.cyl(0, -0.06, 0, 0.045, 0.045, 0.12, 8); }));
}
/** Spoons and ladles that stick out of a drawer. */
function utensils(g, k) {
  for (let i = 0; i < (g.simple ? 3 : 4); i++) { const x = -0.14 + i * 0.09, up = 0.35 + ((i * 7 + k) % 3) * 0.12; g.paint([WOOD.maple, METAL.steel, '#d9493c', WOOD.oak][i]); g.at(x, 0.03, 0.02, { rx: up, ry: (i - 1.5) * 0.25 }, () => { g.box(0, 0, -0.06, 0.014, 0.012, 0.24, 0, 'b'); g.box(0, -0.005, -0.2, 0.05, 0.02, 0.07, 0); }); }
  g.paint(CLOTH.white, L.FABRIC); lump(g, 0.05, 0.03, 0.1, 0.2, 0.09, 0.12, CLOTH.white);
}
/** Under a sink: the trap, a bucket, bottles. */
function plumbing(g) {
  g.paint('#d8dcdf'); g.tube([[0.02, 0.74, 0.02], [0.02, 0.6, 0.02], [0.06, 0.55, 0.02], [0.1, 0.6, 0.04], [0.1, 0.62, 0.2]], 0.026, 6); g.paint('#3f7fc4'); g.cyl(-0.11, 0.11, -0.06, 0.08, 0.1, 0.18, 9); g.paint('#1c3a5c'); g.cyl(-0.11, 0.289, -0.06, 0.09, 0.09, 0.002, 9);
  bottle(g, 0.06, 0.11, -0.07, 0.034, 0.2, '#e3b23c', '#d9493c'); bottle(g, 0.15, 0.11, -0.02, 0.036, 0.16, '#4f9a5c');
}
/** Worktop with a rectangular hole, w wide and l deep around z, for a basin; and what the basin looks like from the cupboard under it. */
function inset(g, y, h, d, w, l, z = -0.03) { for (const s of [-1, 1]) { g.box(s * (0.25 + w / 2) / 2, y, 0, 0.25 - w / 2, h, d, 0, s > 0 ? 'l' : 'r'); const a = s * d / 2, b = z + s * l / 2; g.box(0, y, (a + b) / 2, w, h, Math.abs(a - b), 0, 'lr'); } }
function underBowl(g) { g.paint('#8d9296'); g.box(0, 0.735, -0.025, 0.36, 0.12, 0.29, 0, 'tk'); }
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
function stove(g, o) {
  const { rnd, style, part, shut, bare } = o;
  const S = DEEP(METAL.steel, 0.74), y = 0.9;
  g.paint('#2a2b2f'); g.box(0, 0, 0.05, 0.94, 0.08, 0.36, 0, 'tb'); g.paint(DEEP(S, 0.8)); g.box(0, 0.08, 0.025, 0.98, 0.8, 0.45, 0, 'tbf'); shut(g => { g.paint(DEEP(S, 0.8)); g.box(0, 0.08, 0.025, 0.98, 0.8, 0.45, 0, 'tblrk'); });
  drawer(o, { x: 0, y: 0.09, z: -0.21, w: 0.96, h: 0.17, tug: 0.27, crook: 0.09, late: 0.25, inside: METAL.steel }, g => { g.paint(S); g.box(0, 0.09, -0.21, 0.96, 0.17, 0.025, 0, 'k'); handle(g, 0, 0.225, -0.222, 0.5, METAL.chrome); }, g => { g.paint(METAL.iron); g.cyl(-0.22, 0, -0.03, 0.14, 0.15, 0.05, 10); g.paint('#17181b'); g.cyl(-0.22, 0.05, -0.03, 0.135, 0.135, 0.002, 10); g.paint(RUBBER); g.box(0.0, 0.03, -0.03, 0.18, 0.02, 0.03, 0); g.paint(METAL.steel); g.at(0.2, 0.0, 0, { rz: 0.12, ry: 0.2 }, () => g.box(0, 0.02, 0, 0.4, 0.02, 0.28, 0)); });          // drawer, oven door, knobs
  part({ at: [0, 0.28, -0.205], turn: [-1.44, 0, 0.012], late: 0.05 }, g => { g.paint(S); g.box(0, 0.275, -0.21, 0.96, 0.44, 0.025, 0); g.paint(SCREEN); g.box(0, 0.33, -0.2235, 0.68, 0.25, 0.004, 0, 'kbtlr'); g.paint('#5a4636'); g.box(0, 0.42, -0.2262, 0.6, 0.008, 0.001, 0, 'kbtlr'); g.box(0, 0.5, -0.2262, 0.6, 0.008, 0.001, 0, 'kbtlr'); handle(g, 0, 0.66, -0.222, 0.76, METAL.chrome, false, 0.012); }, g => { rear(g, 0, 0.31, -0.1955, 0.8, 0.34, '#2f3136'); g.paint(METAL.steel); g.box(0, 0.4, -0.196, 0.5, 0.16, 0.003, 0, 'fbtlr'); });
  bare(g => { g.paint(DEEP(S, 0.8)); for (const [y, h] of [[0.08, 0.2], [0.7, 0.15]]) g.box(0, y, -0.18, 0.98, h, 0.03, 0, 'tblrk'); for (const s of [-1, 1]) g.box(s * 0.465, 0.27, -0.18, 0.05, 0.44, 0.03, 0, 'btk'); hollow(g, 0, 0.29, -0.19, 0.88, 0.41, 0.4, '#e8954a', L.FLAT, 2.4); });         // still warm
  part({ at: [0, 0.44, 0], by: [0, 0, -0.2], late: 0.35 }, null, g => { g.paint(METAL.chrome); for (let i = 0; i < 6; i++) g.box(-0.36 + i * 0.144, 0.44, 0.02, 0.012, 0.01, 0.36, 0, 'bk'); g.box(0, 0.44, -0.16, 0.8, 0.014, 0.014, 0); g.paint('#26272b'); g.box(0, 0.452, 0.0, 0.54, 0.02, 0.3, 0, 'b'); g.paint('#d9a14e'); g.ball(-0.1, 0.5, 0.0, 0.14, 0.055, 0.12, 9); g.paint('#a8542a'); g.ball(-0.1, 0.515, 0.0, 0.11, 0.05, 0.09, 8); g.paint('#8fa845'); for (const x of [0.12, 0.2]) g.ball(x, 0.49, -0.04 + x * 0.3, 0.035, 0.03, 0.035, 5); });
  g.paint(S); g.box(0, 0.73, -0.215, 0.98, 0.13, 0.035, 0, 'k'); for (let i = 0; i < 5; i++) { g.paint('#2a2b2f'); g.at(-0.36 + i * 0.18, 0.795, -0.232, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.033, 0.026, 0.03, 10)); }
  g.paint('#26272b'); g.box(0, 0.86, 0, 0.98, 0.03, 0.48, 0, 'b');
  for (const x of [-0.24, 0.24]) for (const z of [-0.11, 0.11]) { g.paint('#3c3d42'); g.cyl(x, 0.89, z, 0.06, 0.055, 0.012, 10); g.paint('#17181b'); for (const a of g.simple ? [0] : [0, 1]) g.at(x, 0.905, z, { ry: a * Math.PI / 2 }, () => g.box(0, 0, 0, 0.2, 0.014, 0.014, 0, 'b')); }
  g.paint(S); g.box(0, 0.89, 0.225, 0.98, 0.15, 0.04, 0); g.paint(SCREEN); g.box(0, 0.93, 0.204, 0.26, 0.07, 0.003, 0, 'kbtlr'); g.paint([0.25, 1.3, 0.75]); for (const x of [0.05, 0.02, -0.02, -0.05]) g.box(x, 0.95, 0.2015, 0.016, 0.03, 0.001, 0, 'kbtlr');        // the clock
  if (rnd() < 0.75) { g.paint(style.accent[0]); g.lathe(0.24, y + 0.018, 0.1, [[0.09, 0], [0.105, 0.03], [0.085, 0.1], [0.04, 0.14], [0.012, 0.145], [0.014, 0.17], [0.002, 0.175]], 12); g.tube([[0.31, y + 0.07, 0.1], [0.36, y + 0.12, 0.1], [0.375, y + 0.14, 0.1]], [0.022, 0.015, 0.012], 5); g.paint(RUBBER); g.tube([[0.165, y + 0.12, 0.1], [0.17, y + 0.21, 0.1], [0.31, y + 0.21, 0.1], [0.315, y + 0.12, 0.1]], 0.01, 4); }      // kettle
  if (rnd() < 0.6) { g.paint('#2b2c30'); g.lathe(-0.24, y + 0.018, -0.1, [[0.09, 0], [0.12, 0.035], [0.112, 0.035], [0.085, 0.012]], 14, { capEnd: true }); g.tube([[-0.33, y + 0.045, -0.15], [-0.45, y + 0.065, -0.21]], 0.012, 4); }
}
function fridge(g, o) {
  const { rnd, part, loot, shut, bare } = o;
  const steel = rnd() < 0.7, c = steel ? DEEP(METAL.steel, 0.74) : '#eceae4', dark = DEEP(c, 0.72), f = -0.4;
  g.paint(dark); g.box(0, 0.05, 0.05, 0.92, 1.8, 0.8, 0, 'bf'); shut(g => { g.paint(dark); g.box(0, 0.05, 0.05, 0.92, 1.8, 0.8, 0, 'lrbtk'); }); g.paint('#26272b'); g.box(0, 0, 0.06, 0.88, 0.06, 0.74, 0, 'tb');
  const leaf = (g, x, y, w, h) => { g.paint(c); g.box(x, y, f, w, h, 0.075, 0.018, 'k'); }, z = f - 0.04, note = (g, x, y, w, h, color, rz) => g.at(x, y, z, { rz }, () => { g.paint(color); g.box(0, 0, 0, w, h, 0.003, 0, 'kbtlr'); });           // two doors, a freezer drawer
  /** Its inner side with what stands in the door. */
  const shelves = (g, x) => { rear(g, x, 0.68, f + 0.039, 0.42, 1.13, [1.0, 1.05, 1.1]); for (const [y, list] of [[0.8, ['#e9e4d6', '#d9493c']], [1.2, ['#e3b23c', '#4f9a5c', '#c98a2e']], [1.52, ['#b5452f', '#f3efe4']]]) { g.paint('#cfe0ea'); g.box(x, y, f + 0.075, 0.4, 0.07, 0.07, 0, 'f'); list.forEach((q, i) => bottle(g, x + (i - (list.length - 1) / 2) * 0.12, y + 0.01, f + 0.075, 0.034, y < 1 ? 0.24 : 0.15, q, i ? '#f6f3ec' : '#3f7fc4')); } };
  part({ at: [-0.4585, 0, f + 0.0375], turn: [0, 1.92, 0] }, g => {
    leaf(g, -0.231, 0.66, 0.455, 1.17); handle(g, -0.045, 1.2, f - 0.036, 0.72, METAL.chrome, true, 0.012); note(g, -0.27, 1.28, 0.21, 0.16, PAPER, 0.04); note(g, -0.22, 1.05, 0.11, 0.14, '#efe0a0', -0.06); note(g, -0.37, 1.06, 0.1, 0.13, '#cfdfe8', 0.05);
    g.at(-0.27, 1.28, z - 0.003, { rz: 0.04 }, () => { const q = (color, x, y, w, h) => { g.paint(color); g.box(x, y, 0, w, h, 0.002, 0, 'kbtlr'); }; q('#7ba05b', 0, 0.012, 0.19, 0.03); q('#b5533c', 0, 0.042, 0.07, 0.045); q('#6b4a34', 0, 0.042, 0.016, 0.03); q('#e2b23c', 0.065, 0.105, 0.028, 0.028); });      // a child has drawn the house
    [['#b03a2e', -0.27, 1.435], ['#2f5d8a', -0.21, 1.185], ['#d3a23c', -0.37, 1.185]].forEach(([q, x, y]) => { g.paint(q); g.box(x, y, z - 0.004, 0.026, 0.026, 0.012, 0, 'k'); });
  }, g => shelves(g, -0.231));
  part({ at: [0.4585, 0, f + 0.0375], turn: [0, -1.7, 0], late: 0.2 }, g => {
    leaf(g, 0.231, 0.66, 0.455, 1.17); handle(g, 0.045, 1.2, f - 0.036, 0.72, METAL.chrome, true, 0.012);
    g.paint(SCREEN); g.box(0.24, 1.1, f - 0.0395, 0.2, 0.3, 0.004, 0, 'kbtlr'); g.paint('#3d4046'); g.box(0.24, 1.11, f - 0.042, 0.15, 0.17, 0.002, 0, 'kbtlr'); g.paint('#8fb7cf'); g.box(0.24, 1.335, f - 0.042, 0.1, 0.03, 0.002, 0, 'kbtlr');          // water and ice
  }, g => shelves(g, 0.231));
  drawer(o, { x: 0, y: 0.075, z: f - 0.0375, w: 0.918, h: 0.57, d: 0.5, tug: 0.3, crook: 0.05, late: 0.35, inside: '#dfe8ee' }, g => { leaf(g, 0, 0.075, 0.918, 0.57); handle(g, 0, 0.57, f - 0.036, 0.72, METAL.chrome, false, 0.012); }, g => { [['#4f9a5c', -0.3], ['#e9a0b4', -0.08], ['#7ba6c9', 0.14], ['#e3b23c', 0.33]].forEach(([q, x], i) => { g.paint(q); g.at(x, 0.32, -0.07, { rz: (i - 1.5) * 0.12, rx: -0.15 }, () => g.box(0, 0, 0, 0.17, 0.2, 0.12, 0, 'b')); }); });
  bare(g => {                                       // light on, everybody look
    const cold = [1.5, 1.72, 1.85]; hollow(g, 0, 0.68, -0.35, 0.87, 1.14, 0.55, cold, L.FLAT, 2.2); g.paint(dark); for (const s of [-1, 1]) g.box(s * 0.4475, 0.66, -0.34, 0.025, 1.19, 0.02, 0, 'btk'); g.box(0, 0.64, -0.34, 0.92, 0.04, 0.02, 0, 'k'); g.box(0, 1.815, -0.34, 0.92, 0.035, 0.02, 0, 'k'); g.box(0, 0.05, -0.34, 0.92, 0.6, 0.02, 0, 'kbtlr'); g.paint([2.6, 2.8, 2.9]); g.box(0, 1.79, -0.1, 0.4, 0.02, 0.2, 0, 't');
    for (const y of [1.02, 1.42]) { g.paint([1.1, 1.35, 1.5]); g.box(0, y, -0.06, 0.86, 0.014, 0.5, 0, 'klr'); }
    g.paint([1.5, 1.45, 1.35]); g.box(-0.3, 1.034, -0.18, 0.12, 0.22, 0.12, 0, 'b'); g.paint('#3f7fc4'); g.box(-0.3, 1.09, -0.242, 0.121, 0.07, 0.004, 0, 'k'); g.paint('#6fae45'); g.ball(0.17, 0.82, -0.12, 0.17, 0.13, 0.13, 10); g.paint('#f2c33c'); g.at(0.05, 1.034, -0.15, { ry: 0.4 }, () => g.box(0, 0, 0, 0.2, 0.09, 0.12, 0, 'b')); g.paint('#e2574a'); g.cyl(0.3, 1.034, -0.18, 0.07, 0.07, 0.1, 9); g.paint('#f6e3b0'); g.box(-0.2, 1.434, -0.15, 0.26, 0.06, 0.2, 0, 'b'); g.paint('#fff6dc'); for (const x of [-0.28, -0.2, -0.12]) g.ball(x, 1.5, -0.18, 0.03, 0.034, 0.03, 6); g.paint('#c94f5a'); g.ball(0.2, 1.5, -0.12, 0.09, 0.08, 0.09, 8); g.paint('#8fa845'); g.ball(-0.2, 0.77, -0.15, 0.09, 0.08, 0.09, 7);
  });
  loot({ at: [-0.05, 0, -0.98], from: [0.1, 1.05, -0.2], ry: 0.5, spin: [3, 0, 2], hop: 0.2, late: 0.45 }, g => { g.paint('#f6f8fa'); g.cyl(0.13, 0.022, 0.0, 0.15, 0.15, 0.006, 11); g.cyl(0.27, 0.022, 0.09, 0.07, 0.07, 0.005, 8); g.at(-0.02, 0.085, 0, { rz: Math.PI / 2 - 0.02 }, () => { g.paint(PAPER); g.box(0, -0.05, 0, 0.11, 0.2, 0.11, 0); g.paint('#3f7fc4'); g.box(0, 0.0, 0, 0.113, 0.06, 0.113, 0, 'bt'); }); });         // spilt milk
  if (rnd() < 0.7) { g.paint(WICKER, L.WICKER); g.box(-0.18, 1.85, 0.08, 0.42, 0.16, 0.36, 0.02); } if (rnd() < 0.6) { g.paint(CERAMIC); g.lathe(0.24, 1.85, 0.06, [[0.08, 0], [0.13, 0.1], [0.14, 0.12]], 12, { capEnd: true }); }
}

// ---- bathroom ---------------------------------------------------------------------------------------------
function toilet(g, { style, part, loot, bare }) {
  const o = (y, w, d, dz = 0, n = g.simple ? 12 : 18) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, s = Math.sin(a), c = Math.cos(a); return [Math.sign(c) * Math.abs(c) ** 0.86 * w / 2 * (s < 0 ? 1 - 0.1 * s * s : 1), y, dz - 0.03 + s * d / 2]; });          // an egg, its narrow end in front
  g.paint(CERAMIC); g.skin([o(0, 0.22, 0.38, 0.03), o(0.04, 0.2, 0.36, 0.03), o(0.18, 0.19, 0.31, 0.03), o(0.3, 0.3, 0.4), o(0.36, 0.355, 0.445), o(0.385, 0.36, 0.45)], {});
  g.paint(LIGHT(CERAMIC, 1.02)); g.skin([o(0.385, 0.365, 0.455), o(0.401, 0.37, 0.46)], { capEnd: true });
  part({ at: [0, 0.41, 0.09], by: [0, 0.03, -0.045], turn: [1.5, 0, 0] }, g => { g.paint(LIGHT(CERAMIC, 1.02)); g.paint(DEEP(CERAMIC, 0.62)); g.skin([o(0.4, 0.352, 0.44), o(0.408, 0.352, 0.44)], { capStart: true }); g.paint(LIGHT(CERAMIC, 1.02)); g.skin([o(0.408, 0.372, 0.462), o(0.424, 0.372, 0.462), o(0.432, 0.33, 0.42)], { capStart: true, capEnd: true }); });
  bare(g => { g.paint(LIGHT(CERAMIC, 1.02)); g.skin([o(0.402, 0.37, 0.46), o(0.409, 0.35, 0.44), o(0.409, 0.27, 0.34)], {}); g.paint(DEEP(CERAMIC, 0.5)); g.skin([o(0.4085, 0.275, 0.345), o(0.405, 0.2, 0.26)], {}); g.paint('#8fd0ea'); g.cap(o(0.4055, 0.21, 0.27), false); });
  g.paint(CERAMIC); g.box(0, 0.38, 0.17, 0.42, 0.34, 0.16, 0.03); g.paint(METAL.chrome); g.box(0.14, 0.64, 0.083, 0.075, 0.016, 0.018, 0, 'k');
  part({ at: [-0.1, 0.72, 0.17], by: [0.05, 0.035, -0.03], turn: [0, 0.42, -0.07], late: 0.15 }, g => { g.paint(CERAMIC); g.box(0, 0.72, 0.17, 0.45, 0.035, 0.185, 0.014); g.paint(style.accent[0], L.FABRIC); g.box(0.02, 0.755, 0.17, 0.2, 0.05, 0.12, 0.016); });          // somebody has looked in the cistern, too
  part({ at: [-0.13, 0.755, 0.17], by: [-0.02, -0.7, -0.68], turn: [Math.PI / 2, 0, 1.3], late: 0.3, loose: 0.1 }, g => { g.paint(PAPER); g.cyl(-0.13, 0.755, 0.17, 0.05, 0.05, 0.09, 10); }); bare(g => { well(g, 0.03, 0.721, 0.17, 0.34, 0.1, '#1d2a33'); });
  loot({ at: [-0.1, 0, -0.45], from: [-0.13, 0.7, 0.1], ry: 0.2, late: 0.35 }, g => { g.paint(PAPER); const n = 6, pts = Array.from({ length: n + 1 }, (_, i) => [0.03 * Math.sin(i * 1.7) + i * 0.012, 0.027 + (i % 2) * 0.012, 0.16 - i * 0.12]); for (let i = 0; i < n; i++) { const [a, b, c] = pts[i], [d, e, f] = pts[i + 1]; g.quad([a - 0.05, b, c], [a + 0.05, b, c], [d + 0.05, e, f], [d - 0.05, e, f]); } });

}
/** Mirror on the wall over a run of vanity units, one unit wide; its frame ends where the run ends. */
function vanityMirror(g, o) {
  const f = o.style.metal; g.paint('#93a9b3'); g.box(0, 1.16, 0.236, 0.5, 0.78, 0.008, 0, 'btlr'); g.paint(f); for (const y of [1.145, 1.94]) g.box(0, y, 0.233, 0.5, 0.022, 0.026, 0, 'lr');
  for (const [s, joined] of [[-1, o.left], [1, o.right]]) if (joined !== 'counter' && joined !== 'sink') g.box(s * 0.24, 1.145, 0.233, 0.02, 0.817, 0.026, 0, 'tb'); g.paint('#b9ccd4'); g.quad([0.14, 1.17, 0.2305], [0.04, 1.17, 0.2305], [-0.14, 1.93, 0.2305], [-0.04, 1.93, 0.2305]);
}
function sink(g, o) {
  if (o.room === 'kitchen') return sinkUnit(g, o); const { style, wall, rnd, part, loot, bare, shut } = o, S = g.simple, run = o.left === 'counter' || o.right === 'counter', y = run ? 0.9 : 0.85;
  if (!run && style.dice < 0.5) {                 // on a pedestal
    g.paint(CERAMIC); g.lathe(0, 0, 0.07, [[0.12, 0], [0.12, 0.03], [0.075, 0.09], [0.065, 0.45], [0.1, 0.66]], 12);
    g.loft(0, 0.64, 0, [[0, 0.2, 0.2, 0.08], [0.09, 0.42, 0.4, 0.12], [0.16, 0.49, 0.47, 0.1], [0.21, 0.49, 0.47, 0.1], [0.21, 0.49, 0.47, 0.1], [0.205, 0.36, 0.3, 0.12], [0.1, 0.22, 0.18, 0.08]], { capEnd: true });
  } else { unit(g, o, 0.5, false); g.paint(style.top, L.STONE); const top = run ? 0.9 : 0.855, e = (v, w, d) => Array.from({ length: S ? 12 : 18 }, (_, i, a = i / (S ? 6 : 9) * Math.PI) => [Math.cos(a) * w / 2, top + v, Math.sin(a) * d / 2 - 0.02]); if (run) inset(g, 0.86, 0.04, 0.5, 0.31, 0.225, -0.02); else inset(g, 0.83, 0.025, 0.49, 0.31, 0.225, -0.02);
    g.paint(CERAMIC); g.skin([e(0, 0.43, 0.35), e(0.014, 0.405, 0.325), e(0.003, 0.308, 0.223)], {}); g.paint(DEEP(CERAMIC, 0.86)); g.skin([e(0.003, 0.308, 0.223), e(-0.06, 0.28, 0.2)], {}); g.paint(DEEP(CERAMIC, 0.74)); g.skin([e(-0.06, 0.28, 0.2), e(-0.11, 0.16, 0.11)], { capEnd: true });
    g.paint(METAL.chrome); g.cyl(0, top - 0.11, -0.02, 0.018, 0.018, 0.004, 8); underBowl(g); }
  g.paint(METAL.chrome); g.tube([[0, y, 0.18], [0, y + 0.13, 0.18], [0, y + 0.15, 0.13], [0, y + 0.12, 0.07]], 0.014, 6); for (const s of [-0.08, 0.08]) { g.cyl(s, y, 0.18, 0.016, 0.02, 0.035, 6); g.box(s, y + 0.035, 0.18, 0.05, 0.01, 0.014, 0); }
  g.paint(style.accent[0]); g.cyl(0.18, y, 0.17, 0.025, 0.025, 0.1, 8); g.paint(METAL.chrome); g.box(0.18, y + 0.1, 0.16, 0.012, 0.03, 0.045, 0); g.paint(CLOTH.sky); g.cyl(-0.19, y, 0.17, 0.03, 0.034, 0.08, 8); for (const s of [-1, 1]) { g.paint(s > 0 ? '#b03a2e' : '#2f5d8a'); g.at(-0.19, y + 0.02, 0.17, { rz: s * 0.16 }, () => g.box(0, 0, 0, 0.007, 0.14, 0.01, 0, 'b')); }
  if (!run && style.dice < 0.5) {                 // nothing to open on a pedestal: the towel and the sponge bag are on the floor
    loot({ at: [0.05, 0, -0.55], from: [0, 0.9, 0], ry: 0.7, late: 0.1 }, g => { lump(g, 0, 0.05, 0, 0.36, 0.09, 0.26, style.cloth[0]); lump(g, -0.14, 0.05, 0.08, 0.2, 0.08, 0.18, LIGHT(style.cloth[0], 1.15), 0.7); });
    loot({ at: [0, y - 0.055, -0.03], from: [0, 1.1, 0.1], ry: 0.4, late: 0.2 }, g => { g.paint('#c4577a', L.FABRIC); g.box(0, 0, 0, 0.2, 0.1, 0.12, 0.03); g.paint('#2a1a22'); well(g, 0, 0.102, 0, 0.17, 0.06, '#2a1a22'); g.paint('#f6f3ec'); g.at(0.05, 0.06, 0, { rz: -0.5 }, () => g.box(0, 0, 0, 0.03, 0.14, 0.03, 0)); g.paint('#3f7fc4'); g.at(-0.04, 0.06, 0, { rz: 0.4 }, () => g.box(0, 0, 0, 0.012, 0.16, 0.012, 0)); });
  }
  if (wall === false) return;
  if (run) vanityMirror(g, o); else {             // mirror cabinet
    const frame = rnd() < 0.5 ? style.wood : METAL.nickel; g.paint(frame, frame === style.wood ? L.GRAIN : L.FLAT); g.box(0, 1.2, 0.215, 0.5, 0.64, 0.07, 0, 'kf');
    part({ at: [-0.25, 0, 0.18], turn: [0, 1.95, 0], late: 0.1 }, g => { g.paint(frame, frame === style.wood ? L.GRAIN : L.FLAT); g.box(0, 1.2, 0.187, 0.5, 0.64, 0.014, 0); g.paint('#c3d5dc'); g.box(0, 1.235, 0.178, 0.43, 0.57, 0.003, 0, 'kbtlr'); g.paint('#dbe8ec'); g.quad([0.12, 1.24, 0.1755], [0.02, 1.24, 0.1755], [-0.14, 1.8, 0.1755], [-0.04, 1.8, 0.1755]); });
    bare(g => { hollow(g, 0, 1.21, 0.182, 0.48, 0.62, 0.065, '#f3f1ec', L.FLAT, 1.35); for (const v of [1.4, 1.6]) { g.paint('#dfe3e4'); g.box(0, v, 0.21, 0.47, 0.012, 0.06, 0, 'klr'); } [['#e08a2e', -0.16, 1.412, 0.09], ['#f6f3ec', -0.06, 1.412, 0.12], ['#3f7fc4', 0.12, 1.412, 0.08], ['#4f9a5c', -0.12, 1.612, 0.1], ['#d9493c', 0.05, 1.612, 0.13], ['#e08a2e', 0.15, 1.612, 0.08], ['#e3b23c', 0.02, 1.215, 0.12]].forEach(([q, x, v, h]) => bottle(g, x, v, 0.2, 0.026, h, q)); });
    loot({ at: [0.03, y - 0.125, -0.04], from: [0, 1.4, 0.15], ry: 0.9, spin: [0, 0, 5], hop: 0.1, late: 0.35 }, g => g.at(0, 0.03, 0, { rz: Math.PI / 2 }, () => bottle(g, 0, 0, 0, 0.026, 0.09, '#e08a2e'))); loot({ at: [-0.1, 0, -0.5], from: [0, 1.4, 0.1], ry: 2, spin: [4, 0, 5], late: 0.4 }, g => { g.paint(PAPER); g.box(0, 0.024, 0, 0.17, 0.035, 0.04, 0, 'b'); g.paint('#3f7fc4'); g.box(0.02, 0.03, 0, 0.09, 0.031, 0.042, 0, 'b'); });
  }
  const lit = run ? 2.02 : 1.92; g.paint(METAL.nickel); g.box(0, lit, 0.235, 0.4, 0.05, 0.03, 0);         // two lamps over it
  for (const x of [-0.12, 0.12]) { o.glow.paint([1.0, 0.86, 0.66]); o.glow.ball(x, lit + 0.025, 0.17, 0.045, 0.055, 0.045, 8); }
}
function sinkUnit(g, o) {
  const { style, away, loot } = o, y = 0.9; unit(g, o, 0.5, false); g.paint(style.top, style.top === STONE.butcher || style.top === WOOD.oak ? L.GRAIN : L.STONE); inset(g, 0.86, 0.04, 0.5, 0.385, 0.305);
  g.paint(METAL.steel); g.loft(0, y, -0.03, [[0, 0.43, 0.35, 0.05], [0.006, 0.42, 0.34, 0.05], [0.006, 0.38, 0.3, 0.05]], {}); g.paint(DEEP(METAL.steel, 0.72)); g.loft(0, y, -0.03, [[0.006, 0.38, 0.3, 0.05], [-0.12, 0.35, 0.27, 0.05]], {}); g.paint(DEEP(METAL.steel, 0.58)); g.loft(0, y, -0.03, [[-0.12, 0.35, 0.27, 0.05], [-0.14, 0.31, 0.23, 0.05]], { capEnd: true }); g.paint('#33353a'); g.cyl(0, y - 0.139, -0.03, 0.03, 0.03, 0.004, 8); underBowl(g);
  g.paint(METAL.chrome); g.tube([[0, y, 0.2], [0, y + 0.24, 0.2], [0, y + 0.31, 0.16], [0, y + 0.31, 0.08], [0, y + 0.24, 0.05]], 0.013, 6); g.box(0.06, y, 0.2, 0.02, 0.06, 0.02, 0, 'b'); g.box(0.08, y + 0.055, 0.2, 0.07, 0.012, 0.014, 0);
  g.paint('#d9b84a'); g.cyl(0.18, y, 0.19, 0.028, 0.028, 0.12, 8); g.paint(CERAMIC); g.cyl(0.18, y + 0.12, 0.19, 0.012, 0.012, 0.04, 6); away({ at: [-0.12, 0.6, -0.23], by: [0.04, -0.5, -0.3], turn: [-0.6, 0, 0.3] }, g => { g.paint(style.cloth[0], L.FABRIC); g.box(-0.12, 0.5, -0.232, 0.2, 0.3, 0.012, 0); handle(g, -0.12, 0.79, -0.208, 0.24, style.metal); });
  loot({ at: [-0.08, 0, -0.66], from: [-0.12, 0.6, -0.24], ry: 0.8, hop: 0.05, late: 0.2 }, g => { lump(g, 0, 0.045, 0, 0.3, 0.08, 0.2, style.cloth[0]); lump(g, 0.13, 0.04, 0.06, 0.16, 0.07, 0.14, style.cloth[0], 0.6); });
  loot({ at: [0.16, 0, -0.56], from: [0.1, 0.3, 0], ry: 1.1, spin: [0, 4, 6], late: 0.35 }, g => g.at(-0.08, 0.062, 0, { rz: -Math.PI / 2 }, () => bottle(g, 0, 0, 0, 0.036, 0.18, '#e3b23c', '#d9493c')));
}

// ---- against the wall, 1.5 m wide and 2 m tall -------------------------------------------------------------
function bookshelf(g, o) {
  const { room, rnd, style, part, away, loot, mess } = o;
  if (room === 'kitchen' || room === 'dining') return hutch(g, o); if (room === 'hall') return !o.storey && rnd() < 0.62 ? hallTree(g, o) : consoleTable(g, o);
  const c = room === 'bedroom' && !style.kid && rnd() < 0.5 ? WOOD.painted : style.wood; g.paint(c, L.GRAIN);
  for (const s of [-1, 1]) g.box(s * 0.725, 0, 0.025, 0.045, 1.93, 0.45, 0, 'b'); g.box(0, 1.93, 0.01, 1.5, 0.045, 0.48, 0.016); g.box(0, 0, 0.02, 1.41, 0.08, 0.38, 0, 'bt'); if (!g.simple) g.box(0, 1.9, -0.185, 1.41, 0.05, 0.02, 0, 'klr');
  g.paint(DEEP(c, 0.72), L.GRAIN); g.box(0, 0.08, 0.225, 1.41, 1.85, 0.05, 0, 'btlr'); g.paint(c, L.GRAIN);
  const at = [0.08, 0.45, 0.82, 1.19, 1.56]; for (const y of at) g.box(0, y, 0.01, 1.41, 0.028, 0.39, 0, 'klr' + (y < 0.1 ? 'b' : ''));
  const toys = !!style.kid;
  at.forEach((q, k) => {
    const y = q + 0.028, n = rnd(), split = -0.25 + rnd() * 0.5, tall = 0.29, z = 0.0, seed = Math.floor(rnd() * 1e9), row = (g, a, b, dice) => books(g, a, b, y, z, tall, 0.24, dice, BOOKS), raided = k === 1 || k === 2 || k === 3 && split > 0;
    const fill = g => {                              // drawn twice, so with dice of its own
      const dice = rng(seed);
      if (n < 0.34) { row(g, -0.69, split - 0.1, dice); trinket(g, split + 0.05, y, 0, dice, style, toys); row(g, split + 0.22, 0.69, dice); }
      else if (n < 0.6) { row(g, -0.69, 0.18, dice); bookStack(g, 0.33, y, 0.02, 4, dice, BOOKS, 0.2, 0.24); trinket(g, 0.56, y, 0, dice, style, toys); }
      else if (n < 0.75) { trinket(g, -0.55, y, 0, dice, style, toys); row(g, -0.38, 0.69, dice); }
      else row(g, -0.69, 0.66, dice);
    };
    if (k === 0 && n < 0.6) [-0.46, 0, 0.46].forEach((x, i) => {                                                       // baskets
      const basket = g => { g.paint(WICKER, L.WICKER); g.box(x, y, -0.01, 0.4, 0.26, 0.34, 0, 'bk'); if (!g.simple) { g.paint(DEEP(WICKER, 0.5)); g.box(x, y + 0.17, -0.1815, 0.1, 0.03, 0.002, 0, 'kbtlr'); } };
      if (i === 1) basket(g); else part({ at: [x, y, -0.18], by: [0, -0.06, i ? -0.34 : -0.22], turn: [0, i ? -0.3 : 0.2, 0], late: i * 0.2 }, basket, g => { well(g, x, y + 0.262, -0.01, 0.36, 0.3, '#3a2616'); JUNK.slice(0, 3).forEach((c, m) => { g.paint(c); if (m === 1) g.ball(x + 0.02, y + 0.27, -0.05, 0.07, 0.07, 0.07, 7); else g.at(x - 0.1 + m * 0.1, y + 0.23, 0.02 - m * 0.05, { rz: m - 0.6, ry: m }, () => g.box(0, 0, 0, 0.09, 0.09, 0.09, 0)); }); });
    }); else if (!raided) fill(g); else {           // the books of these shelves are on the floor, a few have only fallen over
      away({ at: [0, y + 0.1, 0], by: [0, -0.35, -0.5], turn: [-0.5, 0, 0.1] }, fill, g => { const a = -0.69 + mess() * 0.12; row(g, a, a + 0.24 + mess() * 0.12, mess); for (let i = 0; i < (g.simple ? 3 : 4); i++) { g.paint(pick(mess, BOOKS)); g.at(a + 0.52 + i * 0.085, y + 0.012, 0, { rz: 0.62 + i * 0.05 }, () => g.box(0, 0, 0, 0.045, 0.24, 0.2, 0, 'bk')); } if (k === 2) bookStack(g, 0.48, y, 0.02, 2, mess, BOOKS, 0.26, 0.2); });
    }
  });
  const spill = room === 'bedroom' ? 5 : 6;
  for (let i = 0; i < spill; i++) { const x = -0.58 + i * 1.16 / (spill - 1), color = pick(mess, BOOKS); loot({ at: [x, 0, -0.46 - mess() * 0.38 + (i % 2) * 0.08], from: [x * 0.7, 0.9, -0.1], ry: mess() * 6, spin: [5, 0, 3], hop: 0.3, late: i / spill * 0.7 }, g => { if (toys && i % 2) trinket(g, 0, 0.022, 0, () => (i >> 1) * 0.25 + 0.1, style, true); else if (i % 3 === 1) openBook(g, color, 0.85); else { g.paint(color); g.box(0, 0.022, 0, 0.17, 0.035, 0.24, 0, 'b'); g.paint(PAPER); g.box(0.004, 0.026, 0, 0.17, 0.026, 0.232, 0, 'bt'); if (i % 3 === 2) { g.paint('#a9a08c'); g.at(0.03, 0.057, 0.02, { ry: 0.6 }, () => g.box(0, 0, 0, 0.16, 0.03, 0.22, 0, 'b')); } } }); }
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
function hutch(g, o) {
  const { rnd, style, room, part, shut, bare, loot } = o, china = room === 'dining', c = china ? style.wood : style.paint, G = china || c === WOOD.oak ? L.GRAIN : L.FLAT;
  g.paint('#3a3835'); g.box(0, 0, 0.03, 1.42, 0.08, 0.38, 0, 'tb'); g.paint(c, G); g.box(0, 0.08, 0.02, 1.48, 0.76, 0.42, 0, 'btf'); shut(g => { g.paint(c, G); g.box(0, 0.08, 0.02, 1.48, 0.76, 0.42, 0, 'btklr'); });
  bare(g => { for (const x of [-0.49, 0.49]) { hollow(g, x, 0.095, -0.186, 0.47, 0.56, 0.38, '#d8c3a0'); g.paint('#b89a72', G); g.box(x, 0.36, 0, 0.46, 0.016, 0.34, 0, 'klr'); stock(g, x, 0.376, -0.04, 0.42, x < 0 ? 0 : 2); stock(g, x, 0.11, -0.04, 0.42, 1); } g.paint(c, G); g.box(0, 0.08, -0.18, 0.51, 0.76, 0.02, 0, 'btk'); for (const x of [-0.49, 0.49]) g.box(x, 0.65, -0.18, 0.49, 0.19, 0.02, 0, 'tk'); for (const x of [-0.731, 0.731]) g.box(x, 0.08, -0.18, 0.018, 0.57, 0.02, 0, 'btk'); });
  for (const x of [-0.49, 0, 0.49]) {
    const door = g => { panel(g, x, 0.095, -0.208, 0.475, 0.545, c, G); knob(g, x + (x < 0 ? -0.19 : 0.19), 0.57, -0.208, style.metal); }, front = g => { panel(g, x, 0.655, -0.208, 0.475, 0.17, c, G, { rail: 0.035 }); knob(g, x, 0.74, -0.208, style.metal); };
    if (x) swing(o, x < 0 ? 1 : -1, x, 0.095, -0.208, 0.475, 0.545, c, { far: x < 0 ? 1.95 : 1.6, late: x < 0 ? 0 : 0.25, layer: G }, door); else door(g);
    if (x > 0) front(g); else drawer(o, { x, y: 0.655, z: -0.208, w: 0.475, h: 0.17, tug: x ? 0.14 : 0.27, crook: x ? 0.12 : -0.14, late: 0.3 }, front, g => utensils(g, x ? 1 : 3));
  }
  loot({ at: [0.16, 0, -0.62], from: [-0.2, 0.4, 0], ry: 0.3, spin: [0, 0, 4], late: 0.4 }, broken);
  g.paint(china ? DEEP(c, 0.85) : WOOD.oak, L.GRAIN); g.box(0, 0.84, 0, 1.5, 0.035, 0.48, 0); g.paint(c, G); for (const s of [-1, 1]) g.box(s * 0.725, 0.875, 0.1, 0.04, 1.04, 0.26, 0, 'bt'); g.box(0, 1.915, 0.09, 1.5, 0.06, 0.32, 0.016); g.paint(DEEP(c, 0.82), G); g.box(0, 0.875, 0.225, 1.41, 1.04, 0.015, 0, 'btlr');
  g.paint(c, G); for (const y of [1.22, 1.56]) g.box(0, y, 0.11, 1.41, 0.024, 0.23, 0, 'klr');
  const plate = (x, y, r, q) => g.at(x, y + r, 0.19, { rx: -Math.PI / 2 + 0.16 }, () => { g.paint(q); g.lathe(0, 0, 0, [[r, 0], [r * 0.98, 0.012], [r * 0.6, 0.004]], 14, { capEnd: true }); });
  for (let i = 0; i < 5; i++) plate(-0.54 + i * 0.27, 1.584, 0.115, i % 2 ? style.accent[2] : CERAMIC);
  for (let i = 0; i < 3; i++) { g.paint(CERAMIC); for (let k = 0; k < (g.simple ? 1 : 3); k++) g.lathe(-0.5 + i * 0.24, 1.244 + k * 0.03, 0.12, [[0.045, 0], [0.09, 0.055]], 10, { capEnd: true }); } for (let i = 0; i < 4; i++) mug(g, 0.2 + i * 0.13, 1.244, 0.1, i % 2 ? style.accent[0] : CERAMIC, 0.8);
  if (china) {                                    // tureen, glasses, teapot behind the doors
    g.paint(CERAMIC); g.lathe(-0.47, 0.875, 0.09, [[0.06, 0], [0.075, 0.02], [0.13, 0.08], [0.135, 0.12], [0.1, 0.165], [0.02, 0.18], [0.025, 0.2], [0.002, 0.21]], 12); g.paint(style.accent[0]); g.lathe(0.47, 0.875, 0.09, [[0.06, 0], [0.105, 0.06], [0.09, 0.12], [0.03, 0.15], [0.002, 0.17]], 12); g.tube([[0.56, 0.93, 0.09], [0.62, 0.98, 0.09], [0.635, 1.02, 0.09]], [0.022, 0.014, 0.01], 5);
    g.paint('#cfdfe4'); for (let i = 0; i < (g.simple ? 3 : 5); i++) g.lathe(-0.2 + i * (g.simple ? 0.2 : 0.1), 0.875, 0.1, [[0.028, 0], [0.006, 0.012], [0.006, 0.08], [0.034, 0.12], [0.03, 0.18]], 8);
    for (const x of [-0.47, 0, 0.47]) {
      const door = g => { g.paint(c, G); for (const s of [-1, 1]) g.box(x + s * 0.21, 0.885, -0.035, 0.045, 1.02, 0.022, 0, 'bt'); for (const y of [0.885, 1.86]) g.box(x, y, -0.035, 0.375, 0.045, 0.022, 0, 'lr'); if (!g.simple) g.box(x, 0.93, -0.035, 0.012, 0.93, 0.014, 0, 'bt'); knob(g, x + (x < 0 ? -0.21 : 0.21), 1.36, -0.046, style.metal, 0.014); };
      if (x) part({ at: [x + (x < 0 ? 0.235 : -0.235), 0.885, -0.035], turn: [0, x < 0 ? -1.75 : 1.4, 0], late: x < 0 ? 0.1 : 0.3 }, door); else door(g);
    }
    return;
  }
  books(g, -0.68, -0.3, 0.875, 0.08, 0.25, 0.18, rnd, BOOKS); g.paint(WICKER, L.WICKER); g.lathe(0.42, 0.875, 0.06, [[0.13, 0], [0.18, 0.1], [0.165, 0.09]], 12, { capEnd: true }); for (const [i, q] of ['#c98a2e', '#b0382c', '#8fa845'].entries()) { g.paint(q); g.ball(0.42 + Math.cos(i * 2.1) * 0.07, 0.99, 0.06 + Math.sin(i * 2.1) * 0.07, 0.05, 0.047, 0.05, 6); }
  g.paint(style.accent[1]); g.lathe(0.02, 0.875, 0.08, [[0.055, 0], [0.085, 0.09], [0.05, 0.19], [0.06, 0.23]], 10);
}
/** Bench with baskets, coats on hooks: what stands behind American front doors. */
function hallTree(g, { rnd, style, part, loot, bare }) {
  const c = rnd() < 0.5 ? WOOD.painted : style.wood, G = L.GRAIN, S = g.simple;
  g.paint(c, G); for (const s of [-1, 1]) g.box(s * 0.725, 0, 0.02, 0.045, 1.94, 0.42, 0, 'b'); g.box(0, 1.9, 0, 1.5, 0.045, 0.46, 0.016); g.box(0, 1.6, 0.03, 1.405, 0.03, 0.38, 0, 'klr'); g.box(0, 0.43, 0, 1.405, 0.04, 0.44, 0, 'klr'); g.box(0, 0.05, 0.02, 1.405, 0.03, 0.4, 0, 'klrb');
  g.paint(DEEP(c, 0.9), L.PLANKS); g.box(0, 0.08, 0.215, 1.41, 1.83, 0.015, 0, 'btlr'); g.paint(c, G); g.box(0, 1.38, 0.2, 1.4, 0.1, 0.02, 0, 'klr'); for (const x of [-0.235, 0.235]) g.box(x, 0.08, 0.02, 0.025, 0.35, 0.38, 0, 'btk');
  [-0.47, 0, 0.47].forEach((x, i) => {
    const basket = g => { g.paint(WICKER, L.WICKER); g.box(x, 0.08, 0.0, 0.4, 0.27, 0.36, 0, 'bk'); if (!S) { g.paint(DEEP(WICKER, 0.5)); g.box(x, 0.25, -0.1815, 0.1, 0.03, 0.002, 0, 'kbtlr'); } }; if (i === 1) { basket(g); return; }
    part({ at: [x, 0.08, -0.18], by: [0, -0.055, i ? -0.2 : -0.38], turn: [0, i ? 0.22 : -0.25, 0], late: i * 0.15, from: [x, 0.34, -0.1] }, basket, g => { well(g, x, 0.352, 0, 0.37, 0.33, '#3a2616'); lump(g, x - 0.06, 0.36, -0.05, 0.22, 0.1, 0.18, style.accent[0]); lump(g, x + 0.08, 0.36, 0.05, 0.2, 0.1, 0.18, CLOTH.brick, 1); }, g => g.at(x + 0.05, 0.36, -0.18, () => hang(g, 0, 0, 0, 0.09, 0.2, 0.1, i ? '#d9493c' : CLOTH.mustard, 0.1)));
    bare(g => hole(g, x, 0.085, -0.02, 0.42, 0.3));
  });
  cushion(g, -0.35, 0.47, -0.01, 0.68, 0.06, 0.4, 0.03, L.FABRIC, style.cloth[0]); part({ at: [0.35, 0.47, 0.16], by: [0.02, 0.04, 0], turn: [0.95, 0.06, 0.05], late: 0.2 }, g => cushion(g, 0.35, 0.47, -0.01, 0.68, 0.06, 0.4, 0.03, L.FABRIC, style.cloth[0]), g => { g.paint(DEEP(style.cloth[0], 0.7), L.FABRIC); g.quad([0.02, 0.475, -0.2], [0.68, 0.475, -0.2], [0.68, 0.475, 0.18], [0.02, 0.475, 0.18]); });
  const hook = x => { g.paint(style.metal); g.tube([[x, 1.45, 0.19], [x, 1.41, 0.15], [x, 1.44, 0.12]], 0.009, 4); };
  for (const x of [-0.54, -0.2, 0.2, 0.54]) hook(x);
  let ink = g; const coat = (x, h, q) => { const g = ink; g.paint(q, L.FABRIC); g.loft(x, 1.42 - h, 0.13, [[0, 0.3, 0.15, 0.05], [h * 0.55, 0.26, 0.13, 0.05], [h * 0.86, 0.28, 0.12, 0.05], [h, 0.09, 0.06, 0.02]], { capEnd: true }); for (const s of [-1, 1]) g.at(x + s * 0.125, 1.42 - h * 0.13, 0.12, { rz: s * 0.1 }, () => g.box(0, -h * 0.68, 0, 0.075, h * 0.68, 0.085, 0.02)); if (!S) { g.paint(DEEP(q, 0.5)); g.box(x, 1.42 - h, 0.052, 0.008, h * 0.85, 0.004, 0, 'kbt'); } };
  const drape = (way, x, h, q) => part(way, g => { const was = ink; ink = g; coat(x, h, q); ink = was; });
  drape({ at: [-0.6, 1.4, 0.13], by: [0.02, -0.07, -0.04], turn: [0, 0, 0.5], late: 0.1 }, -0.54, 0.82, style.cloth[1]);
  drape({ at: [-0.2, 0.76, 0.13], by: [-0.05, -0.68, -0.72], turn: [1.42, 0.35, 0], late: 0.25, loose: 0.2 }, -0.2, 0.66, style.accent[0]);
  g.paint(style.cloth[2] ?? CLOTH.navy, L.FABRIC); g.loft(0.24, 1.0, 0.11, [[0, 0.28, 0.17, 0.05], [0.2, 0.29, 0.18, 0.06], [0.36, 0.2, 0.12, 0.05], [0.39, 0.1, 0.06, 0.02]], { capEnd: true }); g.paint(DEEP(style.cloth[2] ?? CLOTH.navy, 0.7), L.FABRIC); g.box(0.24, 1.03, 0.012, 0.2, 0.14, 0.03, 0.016);          // school bag
  g.paint(CLOTH.oatmeal, L.FABRIC); g.at(0.54, 1.02, 0.14, { rz: 0.06 }, () => g.box(0, 0, 0, 0.1, 0.4, 0.045, 0.016)); g.paint(CLOTH.brick, L.FABRIC); g.box(0.55, 0.88, 0.15, 0.09, 0.55, 0.03, 0);
  g.paint(WICKER, L.WICKER); g.box(-0.4, 1.63, 0.02, 0.42, 0.2, 0.32, 0.02); folded(g, 0.05, 1.63, 0.02, 0.34, 0.06, 0.28, 3, [style.cloth[0], CLOTH.oatmeal, style.accent[1]]);
  [[0.38, -0.02], [0.5, 0.0]].forEach(([x, z], i) => part({ at: [x, 0.53, z], by: [i ? 0.05 : -0.28, -0.5, i ? -0.72 : -0.5], turn: [0, i ? 0.9 : -0.6, i ? 0 : 1.45], late: 0.35, loose: 0.1 }, g => { g.paint(CLOTH.leather); g.loft(x, 0.53, z, [[0, 0.08, 0.24, 0.035], [0.05, 0.08, 0.23, 0.035], [0.07, 0.07, 0.15, 0.03]], { capEnd: true }); }));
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
function consoleTable(g, o) {
  const { glow, halo, style, rnd, part, loot, mess } = o;
  const c = style.wood, y = 0.82;
  g.paint(c, L.GRAIN); g.box(0, 0.785, 0, 1.46, 0.035, 0.42, 0.016); g.box(0, 0.63, 0.01, 1.36, 0.155, 0.36, 0, 'tb'); g.box(0, 0.16, 0.01, 1.34, 0.025, 0.34, 0); for (const x of [-0.66, 0.66]) for (const z of [-0.15, 0.17]) g.box(x, 0, z, 0.05, 0.63, 0.05, 0, 'tb');
  for (const x of [-0.44, 0, 0.44]) {
    const front = g => { panel(g, x, 0.64, -0.188, 0.42, 0.13, c, L.GRAIN, { rail: 0.025 }); knob(g, x, 0.705, -0.188, style.metal); }; if (!x) { front(g); continue; }
    drawer(o, { x, y: 0.64, z: -0.188, w: 0.42, h: 0.13, d: 0.32, tug: x < 0 ? 0.28 : 0.17, crook: x < 0 ? -0.15 : 0.13, late: x < 0 ? 0 : 0.25, inside: c }, front, g => { g.paint(PAPER); for (let i = 0; i < 3; i++) g.at((i - 1) * 0.09, 0.02 + i * 0.012, -0.05 + i * 0.03, { ry: i * 0.6 - 0.4, rx: -0.12 }, () => g.box(0, 0, 0, 0.12, 0.006, 0.2, 0, 'b')); if (x < 0) g.at(0.12, 0.1, -0.14, () => hang(g, 0, 0, 0, 0.12, 0.24, 0.12, style.cloth[1], 0.05)); });
  }
  g.paint(WICKER, L.WICKER); g.box(-0.35, 0.185, 0, 0.5, 0.22, 0.3, 0.02); part({ at: [0.35, 0.185, 0], by: [0.02, -0.16, -0.5], turn: [0, 0.35, 0], late: 0.15 }, g => { g.paint(WICKER, L.WICKER); g.box(0.35, 0.185, 0, 0.5, 0.22, 0.3, 0.02); }, g => { well(g, 0.35, 0.407, 0, 0.44, 0.24, '#3a2616'); lump(g, 0.25, 0.41, 0, 0.24, 0.12, 0.2, style.accent[0]); lump(g, 0.46, 0.41, 0.02, 0.2, 0.12, 0.18, CLOTH.sky, 0.8); });
  for (let i = 0; i < 3; i++) loot({ at: [-0.5 + i * 0.24, 0, -0.5 - mess() * 0.25], from: [-0.4, 0.7, -0.2], ry: mess() * 6, late: 0.3 + i * 0.15 }, g => sheet(g, i % 2 ? '#e9dcc0' : PAPER, 0.2, 0.1));
  tableLamp(g, glow, halo, 0.52, y, 0.04, CERAMIC, 1.25); g.paint(style.accent[0]); g.lathe(0.12, y, -0.02, [[0.04, 0], [0.1, 0.045], [0.09, 0.04]], 12, { capEnd: true }); photo(g, -0.2, y, 0.08, 0.16, 0.2, METAL.brass, 0.2);
  g.paint('#d9dfd8'); g.lathe(-0.5, y, 0.03, [[0.05, 0], [0.07, 0.1], [0.035, 0.22], [0.045, 0.25]], 10); for (let i = 0; i < (g.simple ? 5 : 10); i++) { const a = i * 2.4; g.paint(i % 3 ? LEAF[i % 3] : '#e8e2d2', L.FLAT, 0.004); g.leaf(-0.5, y + 0.23, 0.03, Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5, 0.24, rnd); }
  part({ at: [0, 1.93, 0.23], turn: [0, 0, 0.2], late: 0.1 }, g => g.at(0, 1.5, 0.232, { rx: -Math.PI / 2 }, () => { const n = 20, ring = (r, h) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.283; return [Math.cos(a) * r, h, Math.sin(a) * r * 1.18]; }); g.paint(METAL.brass); g.skin([ring(0.37, 0), ring(0.37, 0.025), ring(0.33, 0.03), ring(0.33, 0.012)]); g.paint('#c3d5dc'); g.cap(ring(0.335, 0.014), false); g.paint(DEEP(c, 0.6)); g.cap(ring(0.37, 0), true); }));
}
/** Chest with six drawers; a mirror on it where there is a wall behind, a lamp in front of a window. */
function dresser(g, o) {
  const { rnd, style, glow, halo, wall, part, loot } = o;
  const c = style.wood, G = L.GRAIN, y = 0.95, kid = style.kid;
  g.paint(DEEP(c, 0.6), G); g.box(0, 0, 0.03, 1.38, 0.07, 0.36, 0, 'tb'); g.paint(c, G); g.box(0, 0.07, 0.02, 1.44, 0.85, 0.42, 0, 'bt'); g.box(0, 0.92, 0, 1.5, 0.03, 0.48, 0);
  const wash = [...style.cloth.slice(0, 3), CLOTH.white, '#d9493c'], tug = { '0-1': [0.36, 0.05], '1-1': [0.2, -0.13], '2-1': [0.1, 0.07], '11': [0.3, 0.1], '21': [0.18, -0.1] };         // like stairs on the left
  [[0.085, 0.28], [0.38, 0.28], [0.675, 0.23]].forEach(([v, h], k) => { for (const s of [-1, 1]) {
    const x = s * 0.355, front = g => { panel(g, x, v, -0.208, 0.695, h, c, G, { rail: 0.03 }); for (const k of [-0.18, 0.18]) knob(g, x + k, v + h / 2, -0.208, style.metal, 0.019); }, way = tug[`${k}${s}`]; if (!way) { front(g); continue; }
    drawer(o, { x, y: v, z: -0.208, w: 0.695, h, d: 0.36, tug: way[0], crook: way[1], roll: way[1] * 0.25, late: k * 0.28 }, front, g => {
      const two = way[0] > 0.25; lump(g, two ? -0.135 : 0, h * 0.55, 0.005, two ? 0.32 : 0.52, h * 0.75, 0.2, wash[k]); if (two) lump(g, 0.15, h * 0.5, 0.0, 0.28, h * 0.7, 0.22, wash[(k + s + 4) % 5], 0.5);
      if (k || s < 0) g.at(s * 0.12 * (k === 1 ? -1 : 1), h - 0.03, -0.17, () => { hang(g, 0, 0, 0, 0.2, k === 2 ? 0.26 : 0.2, 0.14, wash[(k * 2 + 1) % 5], (k - 1) * 0.12); if (k === 2) hang(g, s * -0.22, 0, 0, 0.09, 0.3, 0.14, '#d9493c', 0.08); });
    });
  } });
  loot({ at: [0.3, 0, -0.66], from: [0.2, 0.5, -0.1], ry: 0.5, late: 0.3 }, g => garment(g, wash[0], { r: 0.3, size: kid ? 0.7 : 1 })); loot({ at: [-0.2, 0, -0.84], from: [-0.2, 0.5, -0.1], ry: 2.6, late: 0.55 }, g => sock(g, CLOTH.white, '#d9493c')); loot({ at: [0.02, 0, -0.52], from: [0, 0.5, -0.1], ry: 0.9, late: 0.65 }, g => sock(g, '#3f7fc4', kid ? '#f2c33c' : null));
  if (wall !== false) { g.paint(c, G); g.box(0, y, 0.2, 0.96, 0.92, 0.04, 0, 'b'); g.box(0, y + 0.92, 0.19, 1.04, 0.05, 0.07, 0.016); g.paint('#c3d5dc'); g.box(0, y + 0.06, 0.178, 0.84, 0.8, 0.003, 0, 'kbtlr'); g.paint('#dbe8ec'); g.quad([0.28, y + 0.07, 0.1755], [0.1, y + 0.07, 0.1755], [-0.18, y + 0.85, 0.1755], [0, y + 0.85, 0.1755]);
    loot({ at: [0.2, y + 0.6, 0.12], from: [0.2, y, -0.1], hop: 0.3, late: 0.5 }, g => hang(g, 0, 0.33, 0, 0.09, 0.3, 0.05, '#f2c33c', 0.1)); }          // one has flown as far as the mirror
  tableLamp(g, glow, halo, -0.6, y, 0.05, kid ? style.cloth[1] : CERAMIC, 1.05);
  if (kid) {                                      // the ball rolls off, the rest has only fallen over
    const dice = rnd() < 0.6, one = i => () => (i * 0.25 + 0.1) % 0.75, toy = { accent: ['#d9503f'] };
    part({ at: [0.5, y + 0.1, 0.02], by: [0.06, -0.93, -0.98], turn: [-7, 0, 1], late: 0.3, loose: 0.4 }, g => trinket(g, 0.5, y, 0.02, one(0), toy, true)); trinket(g, 0.05, y, -0.08, one(1), toy, true); part({ at: [-0.28, y, -0.03], by: [0.1, 0.09, -0.04], turn: [0, 0.6, 2.9], late: 0.15 }, g => trinket(g, -0.28, y, -0.03, one(2), toy, true));
    if (dice) for (const [k, q] of ['#4f9e68', '#e2ac35', '#3f75ad'].entries()) part({ at: [0.66 + (k % 2) * 0.05, y, 0.14], by: k > 1 ? [-0.4, -0.95, -0.72] : [-0.04 * k, 0, -0.03], turn: [0, 0.7 + k, 0], late: 0.2 }, g => { g.paint(q); g.box(0.64 + (k % 2) * 0.075, k > 1 ? y + 0.07 : y, 0.14, 0.07, 0.07, 0.07, 0, 'b'); });
    return;
  }
  part({ at: [0.6, y, 0.08], by: [-0.02, 0.02, -0.12], turn: [-1.5, 0.4, 0], late: 0.2 }, g => photo(g, 0.6, y, 0.08, 0.16, 0.21, METAL.brass, -0.25), g => g.at(0.6, y, 0.08, { ry: -0.25, rx: 0.16 }, () => rear(g, 0, 0, 0.0075, 0.16, 0.21, WOOD.walnut, G))); if (wall === false) { bookStack(g, 0.1, y, 0.05, 3, rnd, BOOKS); photo(g, 0.38, y, 0.1, 0.13, 0.17, WOOD.walnut, -0.1); }
  g.paint(WOOD.walnut, G); g.box(0.28, y, -0.06, 0.24, 0.07, 0.16, 0, 'b'); g.paint(style.metal); g.box(0.28, y + 0.045, -0.143, 0.03, 0.03, 0.006, 0, 'k');          // her jewels
  part({ at: [0.28, y + 0.07, 0.02], turn: [1.9, 0, 0], late: 0.35 }, g => { g.paint(WOOD.walnut, G); g.box(0.28, y + 0.07, -0.06, 0.24, 0.03, 0.16, 0, 'b'); }, g => { g.paint('#b9476a', L.FABRIC); g.quad([0.17, y + 0.0695, -0.13], [0.39, y + 0.0695, -0.13], [0.39, y + 0.0695, 0.01], [0.17, y + 0.0695, 0.01]); });
  o.bare(g => { well(g, 0.28, y + 0.0715, -0.06, 0.21, 0.13, '#7a2f48'); g.paint(METAL.brass); g.tube([[0.2, y + 0.08, -0.08], [0.27, y + 0.085, -0.1], [0.34, y + 0.08, -0.03], [0.26, y + 0.08, -0.02]], 0.006, 4); }); loot({ at: [0.1, y - 0.005, -0.21], from: [0.28, y, -0.06], hop: 0.1, late: 0.5 }, g => { g.paint('#f3ead8'); for (let i = 0; i < (g.simple ? 4 : 6); i++) g.ball(Math.sin(i * 0.9) * 0.025, 0.012 - Math.max(0, i - 2) * 0.03, i > 2 ? -0.05 : -0.02 * i, 0.013, 0.013, 0.013, 5); });          // pearls over the edge
  g.paint(CLOTH.rose); g.cyl(-0.05, y, -0.05, 0.03, 0.03, 0.07, 8); g.paint('#cbb7d0'); g.lathe(-0.2, y, 0, [[0.035, 0], [0.035, 0.06], [0.012, 0.075], [0.016, 0.11]], 8, { capEnd: true });
}
/** Beside a bed: a drawer over an open shelf, a lamp that is on, what one reads. LAMP_AT = its light, see world-lamps.js. */
export const LAMP_AT = 0.92;
function nightstand(g, o) {
  const { rnd, style, glow, halo, part, loot, bare } = o;
  const c = style.wood, G = L.GRAIN, y = 0.55, S = g.simple, shut = style.dice < 0.5;
  g.paint(c, G); g.box(0, 0.52, 0, 0.5, 0.03, 0.48, 0); for (const s of [-1, 1]) g.box(s * 0.215, 0.08, 0.02, 0.03, 0.44, 0.42, 0, 'tb'); g.box(0, 0.1, 0.22, 0.4, 0.42, 0.02, 0, 'btlr'); g.box(0, 0.1, 0.01, 0.4, 0.025, 0.42, 0, 'lr'); g.box(0, 0.33, 0.01, 0.4, 0.02, 0.42, 0, 'lrk');
  for (const x of [-0.205, 0.205]) for (const z of [-0.165, 0.205]) g.box(x, 0, z, 0.045, 0.1, 0.045, 0, 'tb');
  drawer(o, { x: 0, y: 0.352, z: -0.195, w: 0.395, h: 0.163, d: 0.33, tug: 0.25, crook: 0.16, roll: 0.05 }, g => { panel(g, 0, 0.352, -0.195, 0.395, 0.163, c, G, { rail: 0.03, back: 0.03 }); knob(g, 0, 0.434, -0.195, style.metal); }, g => {
    if (style.kid) { g.paint('#e3b23c'); g.at(-0.08, 0.05, -0.02, { rz: 0.4, ry: 0.4 }, () => { g.cyl(0, 0, 0, 0.022, 0.026, 0.14, 7); g.paint('#fff2c4'); g.cyl(0, 0.14, 0, 0.034, 0.034, 0.02, 8); }); lump(g, 0.08, 0.06, 0, 0.18, 0.14, 0.2, style.cloth[0]); }          // a torch for reading under the quilt
    else { g.paint(PAPER); g.at(-0.07, 0.02, 0, { ry: 0.3 }, () => g.box(0, 0, 0, 0.17, 0.08, 0.11, 0, 'b')); lump(g, -0.07, 0.13, 0, 0.1, 0.09, 0.06, CLOTH.white, 0, L.FLAT); bottle(g, 0.1, 0.02, -0.04, 0.026, 0.1, '#e08a2e'); g.paint('#7a3530'); g.at(0.1, 0.02, 0.06, { rx: 0.2 }, () => g.box(0, 0, 0, 0.13, 0.1, 0.02, 0, 'b')); }
    g.at(0.1, 0.135, -0.155, () => hang(g, 0, 0, 0, 0.11, 0.2, 0.12, '#d9493c', 0.08));
  });
  if (shut) {
    swing(o, -1, 0, 0.128, -0.195, 0.395, 0.2, c, { far: 1.75, late: 0.25, layer: G }, g => { panel(g, 0, 0.128, -0.195, 0.395, 0.2, c, G, { rail: 0.03, back: 0.03 }); knob(g, 0, 0.23, -0.195, style.metal); });
    bare(g => { g.paint('#7a3530'); g.box(-0.05, 0.126, 0.02, 0.2, 0.035, 0.26, 0, 'b'); g.paint('#2f4562'); g.box(-0.04, 0.161, 0.01, 0.18, 0.03, 0.24, 0, 'b'); g.paint('#e3b23c'); g.cyl(0.13, 0.126, -0.08, 0.04, 0.04, 0.12, 8); });
  } else bookStack(g, 0, 0.125, 0.02, 3, rnd, BOOKS, 0.28, 0.2);
  loot({ at: [-0.1, 0, -0.62], from: [0, 0.4, -0.1], ry: 0.5, spin: [4, 0, 2], hop: 0.3, late: 0.35 }, g => openBook(g, style.kid ? '#3f75ad' : CLOTH.brick, 0.8)); loot({ at: [0.2, 0, -0.56], from: [0, 0.4, -0.1], ry: 2.2, hop: 0.3, late: 0.5 }, g => sock(g, CLOTH.white, '#3f7fc4'));
  tableLamp(g, glow, halo, 0, y, 0.09, style.dice < 0.5 ? CERAMIC : METAL.brass, 0.95);
  const k = rnd(); if (k < 0.4) part({ at: [-0.15, y, -0.12], by: [0.03, 0.035, 0], turn: [0, 0.5, 1.57], late: 0.15 }, g => { g.paint('#2f4562'); g.box(-0.15, y, -0.12, 0.13, 0.07, 0.07, 0.016); g.paint([1.1, 0.3, 0.16]); for (const x of [-0.115, -0.14, -0.165, -0.19]) g.box(x, y + 0.02, -0.1558, 0.013, 0.028, 0.001, 0, 'kbtlr'); });          // the alarm clock
  else if (k < 0.75) { const seed = rnd() * 1e9; part({ at: [0.12, y, -0.1], by: [0.02, 0.002, -0.03], turn: [0, -0.9, 0], late: 0.15 }, g => { bookStack(g, 0.12, y, -0.1, 2, rng(seed), BOOKS, 0.2, 0.14); if (!S) { g.paint(METAL.brass); g.box(0.12, y + 0.075, -0.1, 0.12, 0.006, 0.035, 0); } }); }
  else { part({ at: [0.14, y + 0.03, -0.1], by: [-0.02, 0.0, -0.05], turn: [0, 0.4, 1.57], late: 0.15 }, g => { g.paint('#cfe0e6'); g.cyl(0.14, y, -0.1, 0.032, 0.036, 0.11, 8); }); g.paint(CLOTH.oatmeal, L.FABRIC); g.box(-0.13, y, -0.11, 0.14, 0.03, 0.11, 0); }
}
/** Washing machine and dryer side by side, the basket with clean clothes on top. */
function washer(g, o) {
  const { rnd, style, wall, part, loot, bare } = o;
  const c = '#f1f2f0', S = g.simple, f = -0.42, y = 0.93, wash = [style.cloth[0], CLOTH.white, style.cloth[1], '#d9493c'];
  for (const s of [-1, 1]) {
    const x = s * 0.365; g.paint('#3a3b3f'); g.box(x, 0, 0, 0.64, 0.05, 0.76, 0, 'tb'); g.paint(c); g.box(x, 0.04, 0.01, 0.7, 0.87, 0.85, 0.02); g.box(x, 0.905, 0.005, 0.715, 0.025, 0.87, 0, 'b');
    g.paint('#dfe2e3'); g.box(x, 0.79, f + 0.002, 0.66, 0.1, 0.02, 0, 'k'); g.paint(SCREEN); g.box(x - 0.06, 0.812, f - 0.0095, 0.2, 0.052, 0.003, 0, 'kbtlr'); g.paint(s > 0 ? [0.3, 0.75, 1.1] : [0.35, 1.0, 0.5]); g.box(x - 0.06, 0.828, f - 0.0115, 0.06, 0.02, 0.001, 0, 'kbtlr');
    g.paint(METAL.chrome); g.at(x + 0.2, 0.84, f - 0.008, { rx: -Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.038, 0.032, 0.03, 12));
  }
  // the round door, clothes behind the glass; open, the drum and what is still in it
  part({ at: [0.09, 0.43, f], turn: [0, 2.0, 0] }, g => {
    g.at(0.365, 0.43, f, { rx: -Math.PI / 2 }, () => { g.paint(METAL.steel); g.lathe(0, 0, 0, [[0.265, 0], [0.268, 0.02], [0.23, 0.045], [0.195, 0.045], [0.18, 0.025]], 22); g.paint('#27313a'); g.lathe(0, 0, 0, [[0.185, 0.026], [0.12, 0.05], [0.002, 0.058]], 18); });
    if (!S) { g.paint('#8fb0c4'); g.at(0.32, 0.5, f - 0.047, { rz: 0.6 }, () => g.box(0, 0, 0, 0.03, 0.13, 0.002, 0, 'kbtlr')); }
  }, g => g.at(0.365, 0.43, f, { rx: Math.PI / 2 }, () => { g.paint(DEEP(c, 0.86)); g.lathe(0, 0, 0, [[0.265, -0.002], [0.255, 0.006], [0.18, 0.006]], 18); g.paint('#5f7480'); g.lathe(0, 0, 0, [[0.182, 0.006], [0.16, 0.07], [0.1, 0.1], [0.002, 0.108]], 14); }));
  g.paint(METAL.chrome); g.box(0.12, 0.38, f - 0.03, 0.03, 0.1, 0.03, 0);
  bare(g => {
    g.at(0.365, 0.43, f + 0.004, { rx: -Math.PI / 2 }, () => { g.paint(METAL.steel); g.lathe(0, 0, 0, [[0.262, 0], [0.255, 0.012], [0.215, 0.012], [0.205, 0.002]], 20); g.paint('#4d545a'); g.cyl(0, -0.002, 0, 0.21, 0.21, 0.003, 18); g.paint('#1b1e22'); g.cyl(0, -0.001, 0.015, 0.165, 0.165, 0.003, 16); });
    lump(g, 0.3, 0.33, f - 0.02, 0.24, 0.16, 0.16, DEEP(wash[0], 0.72)); lump(g, 0.44, 0.34, f - 0.03, 0.2, 0.15, 0.16, DEEP(wash[2], 0.72), 0.6);          // wet, so darker
  });
  loot({ at: [0.43, 0.34, f - 0.09], from: [0.4, 0.42, f], hop: 0.02, late: 0.2 }, g => { hang(g, 0, 0, 0, 0.1, 0.27, 0.08, '#c9d3da', 0.04); g.paint('#d9493c', L.FABRIC); g.box(0.012, -0.235, -0.045, 0.1, 0.035, 0.014, 0); g.paint('#a9d8ea'); for (const [x, v] of [[0.0, -0.3], [0.035, -0.31]]) g.ball(x, v, -0.036, 0.01, 0.019, 0.01, 5); });          // one wet sock, dripping
  loot({ at: [0.36, 0, -0.74], from: [0.37, 0.1, -0.45], hop: 0, late: 0.3 }, g => { g.paint('#a9d0e0'); g.loft(0, 0.02, 0, [[0, 0.46, 0.3, 0.13], [0.004, 0.43, 0.27, 0.12]], { capEnd: true }); g.paint([1.05, 1.1, 1.14]); for (const [x, z, r] of [[-0.14, 0.02, 0.055], [-0.08, 0.08, 0.04], [0.12, -0.03, 0.05], [0.05, 0.09, 0.035]]) g.ball(x, 0.03, z, r, r * 0.6, r, 6); });          // its puddle
  // the dryer's square door, a warm towel in it
  part({ at: [-0.615, 0.43, f], turn: [0, 1.75, 0], late: 0.2 }, g => { g.paint(DEEP(c, 0.93)); g.box(-0.365, 0.17, f - 0.012, 0.5, 0.52, 0.035, 0.018); g.paint(c); g.box(-0.365, 0.215, f - 0.032, 0.4, 0.43, 0.012, 0, 'k'); handle(g, -0.15, 0.44, f - 0.03, 0.16, METAL.chrome, true, 0.011); });
  bare(g => { g.paint(DEEP(c, 0.8)); g.box(-0.365, 0.18, f + 0.002, 0.48, 0.5, 0.008, 0, 'k'); hole(g, -0.365, 0.2, f - 0.0055, 0.44, 0.46); lump(g, -0.36, 0.26, f - 0.02, 0.38, 0.17, 0.2, CLOTH.white); }); loot({ at: [-0.4, 0.31, f - 0.1], from: [-0.37, 0.4, f], hop: 0.02, late: 0.35 }, g => hang(g, 0, 0, 0, 0.2, 0.2, 0.08, wash[0], -0.1));
  // the basket of clean washing hangs over the edge
  part({ at: [-0.36, y, -0.12], by: [0.02, 0.0, -0.13], turn: [-0.42, 0.16, 0.04], late: 0.1, loose: 0.6 }, g => {
    g.paint('#dbe3e6'); g.loft(-0.36, y, 0.05, [[0, 0.46, 0.34, 0.06], [0.2, 0.56, 0.42, 0.08], [0.225, 0.59, 0.45, 0.09]], {}); g.loft(-0.36, y, 0.05, [[0.225, 0.59, 0.45, 0.09], [0.2245, 0.505, 0.365, 0.07], [0.1, 0.46, 0.33, 0.06]], {}); g.paint(DEEP('#dbe3e6', 0.6)); g.loft(-0.36, y + 0.15, 0.05, [[0, 0.5, 0.37, 0.06], [0.001, 0.5, 0.37, 0.06]], { capEnd: true }); folded(g, -0.46, y + 0.14, 0.06, 0.22, 0.055, 0.28, 3, [style.cloth[0], CLOTH.white, style.cloth[1]]);
  }, g => { g.paint(DEEP('#dbe3e6', 0.7)); g.at(-0.36, y, 0.05, { rx: Math.PI }, () => g.loft(0, 0, 0, [[0, 0.46, 0.34, 0.06], [0.001, 0.46, 0.34, 0.06]], { capEnd: true })); }, g => g.at(-0.24, y + 0.22, -0.16, () => hang(g, 0, 0, 0, 0.24, 0.3, 0.2, wash[1], 0.08)));
  part({ at: [-0.23, y + 0.14, -0.05], by: [0.13, -0.86, -0.72], turn: [0.1, 0.5, 0], late: 0.3, loose: 0.6 }, g => folded(g, -0.23, y + 0.14, 0.05, 0.2, 0.05, 0.26, 2, [style.cloth[1], style.accent[0]])); loot({ at: [-0.42, 0, -0.86], from: [-0.36, y, -0.2], ry: 0.7, hop: 0.2, late: 0.4 }, g => garment(g, wash[0], { r: 0.6, layer: L.STRIPES }));
  for (const [i, [x, z, w, h, q]] of [[0.22, 0.24, 0.13, 0.24, '#3f78a8'], [0.42, 0.26, 0.11, 0.19, '#d08a35']].entries()) part(i ? { at: [x, y, z], turn: [0, 0.3, 0], late: 0.4 } : { at: [x, y, z - 0.045], by: [0.02, 0.002, -0.06], turn: [-1.55, 0.35, 0], late: 0.25 }, g => { g.paint(q); g.box(x, y, z, w, h, 0.09, 0.018); g.paint(PAPER); g.box(x, y + h * 0.25, z - 0.046, w * 0.76, h * 0.42, 0.002, 0, 'kbtlr'); g.cyl(x, y + h, z, 0.026, 0.026, 0.035, 8); });
  bare(g => { g.paint('#5fa3d9'); g.loft(0.26, y + 0.001, -0.2, [[0, 0.24, 0.16, 0.07], [0.004, 0.22, 0.14, 0.06]], { capEnd: true }); }, [0.24, y, 0]); if (rnd() < 0.6) { g.paint(style.accent[1]); g.box(0.6, y, 0.2, 0.1, 0.15, 0.17, 0); }          // softener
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
function tv(g, o) {
  const { rnd, glow, halo, style, shut, bare, loot } = o;
  const c = style.wood, G = L.GRAIN, y = 0.48;
  g.paint(c, G); g.box(0, 0.45, 0, 1.5, 0.03, 0.47, 0.012); g.box(0, 0.09, 0.02, 1.46, 0.36, 0.42, 0, 'tf'); g.box(0, 0.09, -0.18, 0.57, 0.36, 0.02, 0, 'btklr'); shut(g => { g.paint(c, G); for (const s of [-1, 1]) g.box(s * 0.5075, 0.09, -0.18, 0.445, 0.36, 0.02, 0, 'btklr'); }); for (const x of [-0.66, 0.66]) for (const z of [-0.16, 0.18]) g.box(x, 0, z, 0.055, 0.09, 0.055, 0, 'tb');
  for (const s of [-1, 1]) swing(o, s, s * 0.5, 0.1, -0.21, 0.43, 0.34, c, { far: s < 0 ? 1.95 : 1.55, late: s < 0 ? 0 : 0.25, layer: G }, g => { panel(g, s * 0.5, 0.1, -0.21, 0.43, 0.34, c, G, { rail: 0.045 }); knob(g, s * 0.32, 0.27, -0.21, style.metal); });
  bare(g => { for (const s of [-1, 1]) { hollow(g, s * 0.508, 0.095, -0.19, 0.44, 0.35, 0.38, c, G, 0.9); JUNK.slice(0, 3).forEach((q, i) => { g.paint(q); g.at(s * 0.5 - 0.1 + i * 0.07, 0.1, -0.03 - i * 0.02, { rz: s * (0.05 + i * 0.12) }, () => g.box(0, 0, 0, 0.045, 0.25, 0.18, 0, 'bk')); }); } });
  loot({ at: [-0.3, 0, -0.62], from: [-0.5, 0.3, 0], ry: 0.5, late: 0.35 }, g => { g.paint(RUBBER); g.box(0, 0.024, 0, 0.1, 0.035, 0.07, 0.012); for (const s of [-1, 1]) g.at(s * 0.055, 0.024, 0.03, { ry: s * 0.4 }, () => g.box(0, 0, 0, 0.045, 0.03, 0.09, 0, 'b')); g.paint('#d9493c'); g.box(0.03, 0.059, -0.005, 0.016, 0.006, 0.016, 0, 'b'); g.paint(RUBBER); g.tube([[0, 0.035, -0.035], [0.08, 0.03, -0.14], [-0.12, 0.03, -0.1], [-0.18, 0.06, 0.12], [-0.12, 0.16, 0.42]], 0.008, 4); });
  loot({ at: [0.42, 0, -0.66], from: [0.5, 0.3, 0], ry: 1.1, late: 0.5 }, g => { g.paint('#3f7fc4'); g.box(0, 0.024, 0, 0.17, 0.025, 0.24, 0, 'b'); g.paint('#e3b23c'); g.box(0, 0.049, -0.03, 0.12, 0.002, 0.1, 0, 'b'); }); loot({ at: [0.12, 0, -0.74], from: [0.5, 0.3, 0], ry: 0.3, late: 0.6 }, g => { g.paint(METAL.chrome); g.cyl(0, 0.024, 0, 0.07, 0.07, 0.004, 12); g.paint('#c08bff'); g.cyl(0, 0.028, 0, 0.03, 0.03, 0.002, 8); });
  g.paint(DEEP(c, 0.3)); g.box(0, 0.11, -0.1925, 0.54, 0.32, 0.002, 0, 'kbtlr'); g.paint(c, G); g.box(0, 0.27, -0.2, 0.54, 0.02, 0.02, 0, 'klr');
  g.paint(RUBBER); g.box(0, 0.29, -0.197, 0.36, 0.055, 0.012, 0, 'k'); g.paint([0.1, 0.9, 0.3]); g.box(-0.15, 0.31, -0.204, 0.008, 0.008, 0.002, 0, 'k'); for (const [x, q] of [[0.12, CLOTH.brick], [0.02, CLOTH.navy], [-0.1, CLOTH.sage]]) { g.paint(q); g.box(x, 0.12, -0.197, 0.07, 0.13, 0.012, 0, 'k'); }
  g.paint('#1c1d21'); for (const s of [-1, 1]) g.box(s * 0.42, y, 0.05, 0.05, 0.05, 0.2, 0); g.box(0, 0.53, 0.05, 1.3, 0.76, 0.04, 0.012); g.box(0, y, -0.1, 0.74, 0.05, 0.07, 0.012);
  screen(glow, 0.635, 0.545, 1.275, 0.0285, rnd); halo?.(0, 0.95, -0.25, 1.5, [0.028, 0.042, 0.06]); photo(g, 0.62, y, -0.08, 0.13, 0.16, METAL.brass, -0.2);
}
function plant(g, { rnd, style }) {
  const pot = pick(rnd, ['basket', 'clay', 'glaze']), y = 0.3, S = g.simple;
  if (pot === 'basket') { g.paint(WICKER, L.WICKER); g.lathe(0, 0, 0, [[0.14, 0], [0.18, 0.12], [0.165, 0.28], [0.15, 0.28], [0.14, 0.24]], 14); } else { g.paint(pot === 'clay' ? TERRACOTTA : pick(rnd, [CERAMIC, style.accent[0]])); g.lathe(0, 0, 0, [[0.12, 0], [0.17, 0.25], [0.17, 0.25], [0.19, 0.25], [0.19, 0.31], [0.165, 0.31], [0.155, 0.26]], 14); }
  g.paint(SOIL); g.lathe(0, 0, 0, [[0.163, 0.255], [0.163, 0.268]], 14, { capEnd: true });
  const kind = Math.floor(rnd() * 3), blade = (a, r0, r1, h, w, bend, color) => {                     // one long leaf from the middle outwards
    const c = Math.cos(a), s = Math.sin(a), n = S ? (bend > 2 ? 4 : 3) : 5, rows = []; for (let k = 0; k <= n; k++) { const t = k / n, r = r0 + (r1 - r0) * t ** 1.6, v = 0.26 + h * Math.sin(t * bend) / Math.sin(Math.min(bend, 1.57)), q = w * Math.sin(Math.min(1, t * 0.86 + 0.14) * 3.1) + 0.004; rows.push([[c * r - s * q, v, s * r + c * q], [c * (r - 0.01), v - 0.012, s * (r - 0.01)], [c * r + s * q, v, s * r - c * q]].map(([x, u, z]) => [Math.max(-0.31, Math.min(0.31, x)), u, Math.max(-0.31, Math.min(0.31, z))])); }
    g.paint(color, L.FLAT, 0.006); g.thin(() => g.skin(rows, { closed: false }));
  };
  if (kind === 0) for (let i = 0; i < 9; i++) blade(i * 2.4, 0.02 + (i % 3) * 0.03, 0.05 + (i % 3) * 0.045, 0.42 + rnd() * 0.36, 0.034, 1.4, i % 2 ? '#4f7f4c' : '#7f9f5a');         // snake plant
  else if (kind === 1) for (let i = 0; i < 11; i++) blade(i * 2.4, 0.02, 0.29, 0.42 + (i % 3) * 0.16, 0.05, 2.1, LEAF[i % 3]);          // palm-like fern
  else {                                          // rubber fig: a stem with leaves all round
    g.paint('#6f5644'); g.tube([[0, 0.25, 0], [0.02, 0.6, 0.01], [0, 0.92, 0]], [0.016, 0.013, 0.006], 5); if (!S) g.tube([[0.01, 0.45, 0], [0.09, 0.7, 0.05]], 0.009, 4);
    for (let i = 0; i < (S ? 18 : 34); i++) { const a = i * 2.4, t = i / (S ? 18 : 34), v = 0.44 + t * 0.6; g.paint(LEAF[i % 3], L.FLAT, 0.006); g.leaf(Math.cos(a) * 0.05, v, Math.sin(a) * 0.05, Math.cos(a), 0.7, Math.sin(a), 0.27 - t * 0.07, rnd); }
  }
}
/** Toys that lie about: [x, z] of their middle; low enough to step over. */
function toys(g, rnd, y, ...at) {
  at.forEach(([x, z], i) => trinket(g, x, y, z, () => (i * 0.25 + 0.1) % 0.75, { accent: ['#d9503f'] }, true)); if (rnd() < 0.6) { const [x, z] = at[0]; g.at(x, y, z, () => { for (const [k, q] of ['#4f9e68', '#e2ac35', '#3f75ad'].entries()) { g.paint(q); g.box(0.16 + (k % 2) * 0.09, k > 1 ? 0.07 : 0, 0.12 - (k > 1 ? 0 : k * 0.02), 0.07, 0.07, 0.07, 0, 'b'); } }); }
}
/** Woven rugs: borders round a field, or a braided oval. */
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
