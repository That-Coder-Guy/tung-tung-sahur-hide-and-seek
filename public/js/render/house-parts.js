// Fittings of the house, each drawn into the current frame of a Geo: door leaves, shutters, blinds, pictures, wall cabinets, lamps, broken wall ends.
// Nothing here knows a level or what can break; world-house.js, world-lamps.js, world-ruins.js and world.js put them in place and tag them.
import { WALL_H, SILL_H, WINDOW_TOP } from '../shared/constants.js';
import { LAYER as L } from './world-textures.js';
import { rgb } from './world-geo.js';
import { TRIM, WHITE, INK, METAL, WOOD, CLOTH, INNER_DOOR, DOOR_GLASS, PATIO_GLASS, KNOB, WALL_CORE } from './world-look.js';

const shade = (c, k) => (typeof c === 'string' ? rgb(c) : c).map(v => v * k), pick = (rnd, a) => a[Math.floor(rnd() * a.length)];
/** Upright rectangle at depth z, facing +z (s = 1) or -z (s = -1); fine = how many times smaller its texture is. */
function plate(g, x0, x1, y0, y1, z, s = 1, fine = 1) {
  const p = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], uv = p.map(q => [q[0] * fine, q[1] * fine]);
  if (s > 0) g.quad(...p, uv); else g.quad(p[1], p[0], p[3], p[2], [uv[1], uv[0], uv[3], uv[2]]);
}

// ---- doors ---------------------------------------------------------------------------------------------------------
/**
 * Six-panel leaf, centred on x = 0, its foot at y = 0; knob at x = w / 2 - 0.09. The two upper panels of a front door are glass with the light of
 * the hall behind them. Every colour is in the geometry.
 */
export function doorLeaf(g, w, H, exterior, color = INNER_DOOR) {
  if (exterior === 'patio') return patioLeaf(g, w, H);
  g.paint(color); g.box(0, 0, 0, w, H, 0.05, 0.016);
  const cx = w * 0.225, pw = w * 0.3, rows = [[0.2, 0.86], [1.04, 1.7], [1.82, H - 0.13]];
  for (const s of [-1, 1]) {
    for (const x of [-cx, cx]) rows.forEach(([a, b], r) => {
      const lit = exterior && r === 2, z = s * 0.0258;
      g.paint(shade(color, 0.6)); plate(g, x - pw / 2, x + pw / 2, a, b, z, s);
      if (lit) g.paint(DOOR_GLASS); else g.paint(shade(color, 0.97));
      plate(g, x - pw / 2 + 0.026, x + pw / 2 - 0.026, a + 0.022, b - 0.03, z + s * 0.0012, s);
    });
    g.paint(KNOB); g.at(w / 2 - 0.09, 1.0, s * 0.025, { rx: s * Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.034, 0.028, 0.018, 10)); g.ball(w / 2 - 0.09, 1.0, s * 0.072, 0.033, 0.033, 0.028, 8);
    if (exterior) { g.box(w / 2 - 0.09, 1.16, s * 0.032, 0.05, 0.07, 0.014, 0); g.box(0, 0.04, s * 0.028, w * 0.86, 0.12, 0.006, 0); }                     // bolt and kick plate
  }
}
/** White door to a balcony or terrace: one large pane in fifteen lights. */
function patioLeaf(g, w, H) {
  const x = w * 0.355, y0 = 0.26, y1 = H - 0.13, bar = 0.022, cols = 3, rows = 5; g.paint(INNER_DOOR); g.box(0, 0, 0, w, H, 0.05, 0.016);
  for (const s of [-1, 1]) {
    g.paint(PATIO_GLASS); plate(g, -x, x, y0, y1, s * 0.0262, s); g.paint(INNER_DOOR);
    for (let i = 1; i < cols; i++) g.box(-x + 2 * x * i / cols, y0, s * 0.028, bar, y1 - y0, 0.014, 0, `bt${s > 0 ? 'f' : 'k'}`);
    for (let i = 1; i < rows; i++) g.box(0, y0 + (y1 - y0) * i / rows - bar / 2, s * 0.0285, 2 * x, bar, 0.012, 0, `lr${s > 0 ? 'f' : 'k'}`);
    g.paint(KNOB); g.at(w / 2 - 0.08, 1.0, s * 0.025, { rx: s * Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.03, 0.025, 0.018, 10)); g.box(w / 2 - 0.12, 0.99, s * 0.06, 0.12, 0.02, 0.02, 0);
  }
}
/** Gabled hood on two white brackets over a front door of width w; -z = outdoors, wall at z = -0.25. It starts above head height and stays under the eaves. */
export function doorHood(g, w, roof) {
  const x = w / 2 + 0.24, y = 2.36, top = 2.64, z0 = -0.25, z1 = -1.02, len = z0 - z1, mid = (z0 + z1) / 2, a = Math.atan2(top - y, x + 0.06);
  g.paint(TRIM); g.box(0, y - 0.08, z1 + 0.04, 2 * x, 0.09, 0.07, 0); for (const s of [-1, 1]) g.box(s * (x - 0.035), y - 0.08, mid, 0.07, 0.09, len, 0, 'f');
  for (const s of [-1, 1]) { g.box(s * (x - 0.035), 1.93, z0 - 0.03, 0.07, y - 2.01, 0.06, 0, 'f'); g.tube([[s * (x - 0.035), 1.97, z0 - 0.04], [s * (x - 0.035), 2.1, z0 - 0.3], [s * (x - 0.035), y - 0.07, z1 + 0.12]], 0.03, 5); }
  plate(g, -x + 0.04, x - 0.04, y - 0.07, y - 0.069, 0); g.quad([-x, y - 0.075, z0], [-x, y - 0.075, z1 + 0.03], [x, y - 0.075, z1 + 0.03], [x, y - 0.075, z0]);          // boarded ceiling
  g.paint(TRIM, L.SIDING); const tri = [[x, y], [-x, y], [0, top - 0.02]].map(([u, v]) => g.vert(u, v, z1 + 0.05, 0, 0, -1, -u, v)); g.tri(...tri);
  for (const s of [-1, 1]) g.at(s * (x + 0.06) / 2, (y + top) / 2, mid - 0.03, { rz: s * -a }, () => {
    const l = Math.hypot(x + 0.06, top - y); g.paint(roof, L.ROOF); g.box(0, 0, 0, l, 0.03, len + 0.08, 0, 'bf'); g.paint(TRIM); g.box(0, -0.055, -len / 2 - 0.04, l, 0.06, 0.03, 0, 'f'); g.box(0, -0.012, 0, l, 0.012, len + 0.06, 0, 'tfk');
  });
}
/** Coir mat in front of a door, 90 x 50 cm around the origin. */
export function doorMat(g) {
  g.paint('#8f6d45', L.FABRIC); g.box(0, 0.005, 0, 0.9, 0.028, 0.5, 0.01); g.paint('#4d3b2c', L.FABRIC); g.box(0, 0.032, 0, 0.8, 0.003, 0.4, 0, 'blrfk'); g.paint('#a5814f', L.FABRIC); g.box(0, 0.034, 0, 0.74, 0.003, 0.34, 0, 'blrfk');
}

// ---- windows: x along the wall, -z = outdoors ------------------------------------------------------------------------
/** Upper half of a double-hung window, pushed up as far as it goes; `glass` takes the panes. Below it the way is free. */
export function sash(g, glass, w, trim = TRIM) {
  const lo = WINDOW_TOP - 0.5, hi = WINDOW_TOP, n = w > 1.2 ? 4 : w > 0.7 ? 3 : 2, z = -0.05;
  g.paint(trim); for (const s of [-1, 1]) g.box(s * (w / 2 - 0.025), lo, z, 0.05, hi - lo, 0.05, 0, 't'); g.box(0, lo, z, w - 0.1, 0.055, 0.05, 0, 'lr'); g.box(0, hi - 0.045, z, w - 0.1, 0.045, 0.05, 0, 'tlr');
  for (let i = 1; i < n; i++) g.box(-w / 2 + 0.05 + (w - 0.1) * i / n, lo + 0.055, z, 0.022, hi - lo - 0.1, 0.028, 0, 'bt');
  glass.paint('#cfe0f0'); for (const s of [-1, 1]) plate(glass, -w / 2 + 0.05, w / 2 - 0.05, lo + 0.05, hi - 0.04, z + s * 0.004, s);
}
/** Louvred shutter beside a window, flat on the outer wall; its middle at x. */
export function shutter(g, x, width, color) {
  const y0 = SILL_H - 0.03, h = WINDOW_TOP - SILL_H + 0.07;
  g.paint(color); g.box(x, y0, -0.279, width, h, 0.045, 0, 'k'); g.paint(shade(color, 1.25), L.SIDING);
  for (const [a, b] of [[0.06, h / 2 - 0.035], [h / 2 + 0.035, h - 0.06]]) plate(g, x - width / 2 + 0.05, x + width / 2 - 0.05, y0 + a, y0 + b, -0.303, -1, 3.2);
}
/** Slatted blind, let down by `drop` metres inside the opening. */
export function blind(g, w, drop) {
  const y = WINDOW_TOP - drop; g.paint('#f1ede3', L.SIDING); for (const s of [-1, 1]) plate(g, -w / 2 + 0.03, w / 2 - 0.03, y, WINDOW_TOP - 0.05, 0.16 + s * 0.012, s, 4);
  g.paint(WHITE); g.box(0, WINDOW_TOP - 0.06, 0.16, w - 0.03, 0.06, 0.06, 0, 't'); g.box(0, y - 0.025, 0.16, w - 0.05, 0.03, 0.035, 0);
}
/** What hangs at the windows of each kind of room: colours of curtains, or null for a blind. */
export const DRAPES = {
  living: [CLOTH.oatmeal, CLOTH.sage, CLOTH.navy, '#e9e2d2'], bedroom: ['#e9e2d2', CLOTH.sky, CLOTH.rose, CLOTH.denim], study: [CLOTH.forest, CLOTH.brick, CLOTH.oatmeal], hall: ['#e9e2d2', CLOTH.oatmeal],
  dining: [CLOTH.oatmeal, '#e9e2d2', CLOTH.sage, CLOTH.denim], kitchen: null, bathroom: null, laundry: null, shed: null,
};
/** Window box with geraniums. */
export function flowerBox(g, w, rnd) {
  g.paint(TRIM); g.box(0, SILL_H - 0.3, -0.38, w - 0.06, 0.2, 0.2, 0, 'k'); const c = pick(rnd, ['#c2332e', '#d98a9a', '#f0ece6', '#b8432f']);
  for (let x = -w / 2 + 0.15; x < w / 2 - 0.1; x += 0.13) {
    g.paint(pick(rnd, ['#4d8a45', '#3f7a3c']), L.FLAT, 0.015); for (let k = 0; k < (g.simple ? 2 : 3); k++) g.leaf(x, SILL_H - 0.12, -0.38, 0, 1, 0, 0.2, rnd);
    g.paint(c, L.FLAT, 0.02); g.ball(x, SILL_H - 0.03 + rnd() * 0.06, -0.4 + rnd() * 0.05, 0.045, 0.035, 0.045, 6);
  }
}

// ---- on the wall: origin on its surface, +z into the room ---------------------------------------------------------------
/** Something for a free stretch of wall 1.8 m wide; the origin is at eye level. timed = this room has its clock already. Returns whether it is a clock. */
export function wallThing(g, room, rnd, timed = false) {
  if (room === 'kids') { posters(g, rnd); return false; }
  let k = rnd(); if (timed && (k < 0.16 || room === 'kitchen')) k = 0.5 + k / 2;
  if (k < 0.16 || (room === 'kitchen' && k < 0.4)) { wallClock(g, room); return true; }
  else if (room === 'hall' && k < 0.45) coatHooks(g, rnd);
  else if (room === 'laundry') { laundryShelf(g, rnd); } else if (room === 'bathroom') { towels(g, rnd); } else if (room === 'kitchen' ? k > 0.7 : k < 0.62) picture(g, rnd, 0.86 + rnd() * 0.2, 0.6);
  else { const n = 3; for (let i = 0; i < n; i++) g.at((i - 1) * 0.47, i === 1 ? 0.06 : 0, 0, () => picture(g, rnd, i === 1 ? 0.4 : 0.34, i === 1 ? 0.5 : 0.42, room === 'kitchen' || room === 'bathroom' ? 'plant' : null)); }
  return false;
}
/** Two posters, or one and the letters A B C, over a child's bed. */
function posters(g, rnd) {
  const kinds = ['rocket', 'dino', 'planet', 'whale'], k = Math.floor(rnd() * 4), n = rnd();
  g.at(-0.36, 0.05, 0, { rz: 0.02 }, () => picture(g, rnd, 0.56, 0.76, kinds[k]));
  if (n < 0.65) g.at(0.38, 0, 0, { rz: -0.03 }, () => picture(g, rnd, 0.62, 0.46, kinds[(k + 1 + Math.floor(rnd() * 3)) % 4]));
  else for (const [i, c] of ['#d9503f', '#3f75ad', '#e2ac35'].entries()) g.at(0.12 + i * 0.27, i === 1 ? 0.1 : 0, 0.014, { rz: (i - 1) * -0.1 }, () => {
    const b = (x, y, w, h, rz = 0) => g.at(x, y, 0, { rz }, () => g.box(0, -h / 2, 0, w, h, 0.026, 0, 'f')); g.paint(c);
    if (i === 0) { b(-0.045, 0, 0.034, 0.21, -0.36); b(0.045, 0, 0.034, 0.21, 0.36); b(0, -0.03, 0.09, 0.03); }
    else { b(-0.07, 0, 0.034, 0.2); for (const y of i === 1 ? [0.085, 0, -0.085] : [0.085, -0.085]) b(0, y, i === 1 ? 0.12 : 0.15, 0.03); if (i === 1) for (const y of [0.043, -0.043]) b(0.062, y, 0.03, 0.07); }
  });
}
function wallClock(g, room) {
  const rim = room === 'kitchen' ? METAL.iron : WOOD.walnut;
  g.at(0, 0.1, 0.03, { rx: Math.PI / 2 }, () => { g.paint(rim); g.cyl(0, -0.03, 0, 0.19, 0.19, 0.05, 18); g.paint('#fbf8f0'); g.cyl(0, 0, 0, 0.165, 0.165, 0.025, 18); });
  g.paint(INK);                                   // three o'clock at night, as always here
  for (let k = 0; k < 12; k += g.simple ? 3 : 1) g.at(0, 0.1, 0.058, { rz: k * Math.PI / 6 }, () => g.box(0, 0.125, 0, k % 3 ? 0.007 : 0.014, k % 3 ? 0.016 : 0.026, 0.004, 0, 'flrtb'));
  g.at(0, 0.1, 0.06, { rz: -Math.PI / 2 }, () => g.box(0, 0, 0, 0.018, 0.085, 0.006, 0, 'f'));
  g.at(0, 0.1, 0.063, () => g.box(0, 0, 0, 0.012, 0.125, 0.006, 0, 'f'));
}
function coatHooks(g, rnd) {
  g.paint(WOOD.walnut, L.GRAIN); g.box(0, 0, 0.015, 1.1, 0.12, 0.03, 0, 'f'); g.box(0, 0.12, 0.09, 1.16, 0.028, 0.18, 0, 'f'); g.paint(METAL.brass);
  for (let i = 0; i < 5; i++) { const x = -0.44 + i * 0.22; g.tube([[x, 0.07, 0.03], [x, 0.04, 0.08], [x, 0.08, 0.1]], 0.009, 4); }
  const coats = [CLOTH.navy, '#b5482f', CLOTH.forest, CLOTH.mustard, CLOTH.charcoal];
  for (const i of [0, 2, 3]) if (rnd() < 0.8) { g.paint(pick(rnd, coats), L.FABRIC); g.loft(-0.44 + i * 0.22, -0.72, 0.085, [[0, 0.25, 0.13, 0.05], [0.5, 0.23, 0.13, 0.05], [0.7, 0.16, 0.11, 0.05], [0.77, 0.05, 0.05, 0.02]]); }
}
/** A board on two brackets with boxes, bottles and towels. */
function laundryShelf(g, rnd) {
  g.paint(WHITE); g.box(0, 0, 0.13, 1.2, 0.03, 0.26, 0, 'f'); for (const s of [-1, 1]) { g.box(s * 0.45, -0.16, 0.012, 0.03, 0.16, 0.024, 0, 'f'); g.at(s * 0.45, -0.15, 0.02, { rx: -0.9 + Math.PI / 2 }, () => g.box(0, 0, 0, 0.022, 0.2, 0.018, 0)); }
  const y = 0.03, c = pick(rnd, [CLOTH.sky, CLOTH.sage, CLOTH.denim]); for (const [x, w, h, q] of [[-0.48, 0.16, 0.23, '#3f78a8'], [-0.28, 0.15, 0.2, '#d08a35'], [-0.1, 0.09, 0.17, '#f1f2f0']]) { g.paint(q); g.box(x, y, 0.13, w, h, 0.09, 0, 'b'); if (!g.simple) { g.paint('#f3efe4'); g.box(x, y + h * 0.3, 0.176, w * 0.7, h * 0.36, 0.002, 0, 'kbtlr'); } }
  for (let i = 0; i < 3; i++) { g.paint(i % 2 ? CLOTH.white : c, L.FABRIC); g.box(0.27, y + i * 0.06, 0.13, 0.34 - i * 0.015, 0.056, 0.22, 0.018); }
}
function towels(g, rnd) {
  const c = pick(rnd, [CLOTH.white, CLOTH.sky, CLOTH.sage, CLOTH.denim]); g.paint(METAL.chrome); g.tube([[-0.36, -0.2, 0.07], [0.36, -0.2, 0.07]], 0.011, 5); for (const s of [-1, 1]) g.tube([[s * 0.35, -0.2, 0], [s * 0.35, -0.2, 0.07]], 0.013, 4);
  g.paint(c, L.FABRIC); g.box(-0.13, -0.72, 0.07, 0.34, 0.54, 0.045, 0.018); g.paint(CLOTH.white, L.FABRIC); g.box(0.2, -0.56, 0.07, 0.2, 0.38, 0.04, 0.018); g.paint(shade(c, 0.75)); g.box(-0.13, -0.66, 0.07, 0.342, 0.03, 0.05, 0);
}
/** Framed picture with a white mat: a landscape, a family photo or a botanical print; or a poster for a child. Flat shapes, one a hair in front of the other. */
export function picture(g, rnd, w, h, kind = null) {
  const wide = w > h, paper = ['rocket', 'dino', 'planet', 'whale'].includes(kind), f = paper ? '#f4f0e6' : pick(rnd, [WOOD.walnut, WOOD.oak, METAL.iron, '#f4f0e6', '#c0994f']), mat = paper ? 0 : wide ? 0.05 : 0.045, b = paper ? 0.02 : 0.03, iw = w - 2 * (b + mat), ih = h - 2 * (b + mat);
  kind ??= wide ? pick(rnd, ['lake', 'beach', 'barn', 'dusk', 'family']) : pick(rnd, ['family', 'family', 'child', 'plant', 'lake']);
  g.paint(f); g.box(0, -h / 2, 0.016, w, h, 0.032, 0, 'f'); g.paint('#f8f5ec'); plate(g, -w / 2 + b, w / 2 - b, -h / 2 + b, h / 2 - b, 0.0332);
  let layer = 0; const X = x => Math.max(-0.5, Math.min(0.5, x)) * iw, Y = y => Math.max(-0.5, Math.min(0.5, y)) * ih;
  /** Convex outline in picture units (-0.5 .. 0.5 both ways), counter-clockwise. */
  const shape = (c, pts) => { layer++; g.paint(c); const z = 0.0338 + layer * 0.0009, ids = pts.map(([x, y]) => g.vert(X(x), Y(y), z, 0, 0, 1, 0, 0)); for (let i = 1; i + 1 < ids.length; i++) g.tri(ids[0], ids[i], ids[i + 1]); };
  const oval = (c, x, y, r, k = 1) => shape(c, Array.from({ length: g.simple ? 8 : 12 }, (_, i) => { const a = i / (g.simple ? 8 : 12) * 6.283; return [x + Math.cos(a) * r * ih / iw, y + Math.sin(a) * r * k]; }));
  const band = (c, y0, y1) => shape(c, [[-0.5, y0], [0.5, y0], [0.5, y1], [-0.5, y1]]), hill = (c, x, y, r, top) => shape(c, [[x - r, y], [x + r, y], [x + r * 0.45, y + top * 0.72], [x, y + top], [x - r * 0.45, y + top * 0.72]]);
  if (kind === 'lake') { band('#a9c6db', -0.5, 0.5); oval('#f7e7b8', 0.24, 0.3, 0.07); shape('#8295ab', [[-0.5, -0.05], [0.2, -0.05], [-0.18, 0.36]]); shape('#e9eef2', [[-0.26, 0.24], [-0.1, 0.25], [-0.18, 0.36]]); shape('#6d8298', [[-0.02, -0.05], [0.5, -0.05], [0.5, 0.14], [0.3, 0.24]]); band('#5d8fae', -0.5, -0.05); hill('#3f6a4c', -0.4, -0.12, 0.24, 0.16); hill('#4c7a53', 0.42, -0.14, 0.22, 0.13); }
  else if (kind === 'beach') { band('#bcd7e4', -0.5, 0.5); band('#4f94ac', -0.5, 0.05); band('#8cc0c6', -0.5, -0.12); shape('#e3d0a4', [[-0.5, -0.5], [0.5, -0.5], [0.5, -0.24], [-0.5, -0.14]]); shape('#f5f1e6', [[0.08, 0], [0.24, 0], [0.16, 0.3]]); shape('#8a4a35', [[0.08, -0.06], [0.22, -0.06], [0.26, -0.015], [0.04, -0.015]]); }
  else if (kind === 'barn') { band('#b9cfdc', -0.5, 0.5); hill('#7f9c6b', -0.2, -0.1, 0.5, 0.24); hill('#94ab6c', 0.35, -0.1, 0.4, 0.16); band('#c7ad62', -0.5, -0.08); shape('#a5382c', [[0.05, -0.18], [0.32, -0.18], [0.32, 0.06], [0.05, 0.06]]); shape('#5b5350', [[0.02, 0.06], [0.35, 0.06], [0.27, 0.2], [0.1, 0.2]]); shape('#f1ebdf', [[0.14, -0.18], [0.23, -0.18], [0.23, -0.02], [0.14, -0.02]]); }
  else if (kind === 'dusk') { band('#e8b98a', -0.5, 0.5); band('#b98a93', 0.18, 0.5); oval('#fbe6b4', -0.12, 0.0, 0.12); hill('#7c6a80', -0.3, -0.12, 0.42, 0.18); hill('#62596f', 0.26, -0.12, 0.45, 0.24); band('#4b5148', -0.5, -0.12); for (const x of [-0.36, -0.28, 0.36]) shape('#33413a', [[x - 0.05, -0.2], [x + 0.05, -0.2], [x, 0.22]]); }
  else if (kind === 'rocket') { band('#27375c', -0.5, 0.5); for (const [x, y] of [[-0.36, 0.36], [0.3, 0.4], [0.38, 0.02], [-0.38, -0.06], [-0.28, -0.36], [0.33, -0.3]]) oval('#f5e9b8', x, y, 0.022); shape('#e2ac35', [[-0.08, -0.26], [0, -0.44], [0.08, -0.26]]); shape('#d9503f', [[-0.24, -0.27], [0.24, -0.27], [0.12, 0], [-0.12, 0]]); shape('#f3f0e8', [[-0.12, -0.25], [0.12, -0.25], [0.14, 0.12], [0, 0.38], [-0.14, 0.12]]); shape('#d9503f', [[-0.095, 0.2], [0.095, 0.2], [0, 0.39]]); oval('#5f9ac4', 0, 0.06, 0.06); }
  else if (kind === 'planet') { band('#3a2f5c', -0.5, 0.5); for (const [x, y] of [[-0.38, 0.3], [0.36, 0.36], [0.4, -0.3], [-0.3, -0.38]]) oval('#f5e9b8', x, y, 0.02); shape('#e9bd42', [[-0.46, -0.16], [-0.4, -0.2], [0.46, 0.14], [0.4, 0.19]]); oval('#e58a3a', 0, 0, 0.24); shape('#c96f2f', [[-0.2, -0.13], [0.22, 0.03], [0.21, 0.1], [-0.22, -0.06]]); oval('#86b9dc', 0.3, -0.26, 0.07); }
  else if (kind === 'dino') { band('#f0dda0', -0.5, 0.5); band('#8fb56a', -0.5, -0.27); oval('#e58a3a', 0.3, 0.33, 0.09); const c = '#4f9e68'; shape(c, [[0.1, -0.16], [0.46, -0.24], [0.16, 0.02]]); shape(c, [[-0.24, 0], [-0.14, 0.02], [-0.22, 0.34], [-0.32, 0.34]]); oval(c, 0, -0.08, 0.17); oval(c, -0.29, 0.34, 0.07); for (const x of [-0.1, 0.08]) shape(c, [[x - 0.045, -0.32], [x + 0.045, -0.32], [x + 0.05, -0.14], [x - 0.05, -0.14]]); oval('#2b2d31', -0.31, 0.36, 0.014); }
  else if (kind === 'whale') { band('#a9d2e0', -0.5, 0.5); band('#39859a', -0.5, -0.12); const c = '#3f5f93'; shape(c, [[0.18, -0.02], [0.4, 0.2], [0.26, 0.24], [0.1, 0.06]]); shape(c, [[0.34, 0.14], [0.47, 0.32], [0.33, 0.24], [0.2, 0.32]]); oval(c, -0.08, -0.04, 0.24, 0.8); oval('#f3f0e8', -0.12, -0.13, 0.15, 0.6); oval('#1d2430', -0.22, 0.0, 0.02); shape('#eef6f8', [[-0.11, 0.15], [-0.07, 0.15], [0, 0.36], [-0.18, 0.36]]); }
  else if (kind === 'plant') { band('#f3efe2', -0.5, 0.5); shape('#6d8a5a', [[-0.012, -0.4], [0.012, -0.4], [0.012, 0.3], [-0.012, 0.3]]); for (const [y, s] of [[-0.2, 1], [-0.08, -1], [0.04, 1], [0.16, -1]]) shape(s > 0 ? '#6d8a5a' : '#80996a', s > 0 ? [[0, y], [0.18, y + 0.04], [0.3, y + 0.17], [0.1, y + 0.13]] : [[0, y], [-0.1, y + 0.13], [-0.3, y + 0.17], [-0.18, y + 0.04]]); oval(pick(rnd, ['#c4785e', '#c9a24c', '#7f92b0']), 0, 0.33, 0.09); }
  else {                                           // people in front of a hedge, too small to have faces
    band('#b7c9b4', -0.5, 0.5); band('#86a077', -0.5, -0.14); const skin = pick(rnd, ['#e6b894', '#c68d63', '#8a5a3c', '#f0c9a8']), hair = pick(rnd, ['#4a3226', '#2b211d', '#a8743f']);
    for (const [x, s] of kind === 'child' ? [[0, 1.5]] : wide ? [[-0.26, 1], [-0.07, 1.06], [0.12, 0.72], [0.27, 0.6]] : [[-0.17, 1], [0.18, 1.04], [0.02, 0.62]]) {
      const c = pick(rnd, [CLOTH.navy, CLOTH.brick, CLOTH.white, CLOTH.sage, CLOTH.mustard, CLOTH.denim]), t = -0.5 + 0.44 * s, r = 0.1 * s ** 0.6, u = ih / iw; shape(c, [[x - 0.17 * s * u, -0.5], [x + 0.17 * s * u, -0.5], [x + 0.14 * s * u, t - 0.04], [x + 0.05 * u, t + 0.02], [x - 0.05 * u, t + 0.02], [x - 0.14 * s * u, t - 0.04]]);
      oval(hair, x, t + r * 1.05, r * 1.08); oval(skin, x, t + r * 0.85, r * 0.85, 1.1);
    }
  }
}
/** Tiles behind a kitchen thing of width w and what hangs over it: a cabinet, an extractor over the stove, nothing over the sink. paint as in FURNISH.kitchen. */
export function wallCabinet(g, w, paint, over = 'counter') {
  tilesBehind(g, w, 0.9, 1.45);
  if (over === 'sink') { tilesBehind(g, w, 1.45, 2.33); return; }
  if (over === 'stove') { tilesBehind(g, w, 1.45, 1.72); g.paint(METAL.steel); g.loft(0, 1.68, 0.21, [[0, w - 0.02, 0.42, 0.01], [0.07, w - 0.02, 0.42, 0.01], [0.3, 0.3, 0.26, 0.01], [WALL_H - 1.7, 0.3, 0.26, 0.01]], { capStart: true }); return; }
  g.paint(paint); g.box(0, 1.45, 0.16, w - 0.004, 0.82, 0.32, 0, 'f'); g.paint(shade(paint, 0.72)); plate(g, -w / 2 + 0.012, w / 2 - 0.012, 1.465, 2.255, 0.3212); g.paint(paint); shaker(g, 0, 1.475, 0.3215, w - 0.04, 0.77, paint);
  g.paint(METAL.nickel); g.box(w / 2 - 0.06, 1.52, 0.352, 0.014, 0.1, 0.014, 0);
  g.paint(TRIM); g.box(0, 2.27, 0.17, w, 0.06, 0.36, 0, 'f');
}
/** Subway tiles on a wall, w wide around the origin, facing +z. */
export const tilesBehind = (g, w, y0, y1) => { g.paint('#f3f1ea', L.WALLTILE); plate(g, -w / 2, w / 2, y0, y1, 0.012); };
/** Shaker front: flat panel in a raised frame; (x, y) = middle of the lower edge, facing +z at z. */
function shaker(g, x, y, z, w, h, paint) {
  const f = 0.055; g.paint(paint); plate(g, x - w / 2, x + w / 2, y, y + h, z + 0.018); g.paint(shade(paint, 0.62)); plate(g, x - w / 2 + f, x + w / 2 - f, y + f, y + h - f, z + 0.0188); g.paint(shade(paint, 0.93)); plate(g, x - w / 2 + f + 0.008, x + w / 2 - f - 0.004, y + f + 0.004, y + h - f - 0.012, z + 0.0194);
}
/** Light switch beside a door. */
export function lightSwitch(g) { g.paint('#fbf9f3'); g.box(0, -0.06, 0.005, 0.075, 0.12, 0.01, 0, 'f'); g.paint('#d9d5ca'); g.box(0, -0.02, 0.014, 0.018, 0.04, 0.012, 0, 'f'); }

// ---- lamps ---------------------------------------------------------------------------------------------------------
const warm = (hot, k) => hot.map((v, i) => v * k * [0.62, 0.6, 0.58][i]);
/** Ceiling lamp of a room; (x, y, z) = where its light comes from, `hot` = its colour. */
export function ceilingLamp(g, glow, room, x, y, z, hot) {
  const top = WALL_H, stem = (to, c = METAL.brass) => { g.paint(c); g.tube([[x, top, z], [x, to, z]], 0.012, 5); g.cyl(x, top - 0.03, z, 0.07, 0.085, 0.03, 12); }, seg = 16;
  const drum = (r, h, c) => { stem(y + h, c); glow.paint(warm(hot, 0.62)); glow.lathe(x, y, z, [[r, 0], [r * 0.94, h]], seg); glow.paint(warm(hot, 1.05)); glow.lathe(x, y + 0.012, z, [[r * 0.985, 0], [0.002, 0.001]], seg, { flip: true }); g.paint(c); g.lathe(x, y + h - 0.012, z, [[r * 0.95, 0], [0.012, 0.008]], seg); };
  if (room === 'living' || room === 'study') {    // ceiling fan with a glass bowl
    stem(y + 0.26); g.paint(METAL.brass); g.cyl(x, y + 0.13, z, 0.1, 0.12, 0.13, 14); g.paint(WOOD.walnut, L.GRAIN);
    for (let i = 0; i < 5; i++) g.at(x, y + 0.2, z, { ry: i / 5 * 6.283 + 0.3 }, () => { g.at(0.41, 0, 0, { rx: 0.2 }, () => g.box(0, 0, 0, 0.56, 0.012, 0.135, 0)); g.box(0.12, 0.002, 0, 0.1, 0.01, 0.04, 0); });
    glow.paint(warm(hot, 0.95)); glow.lathe(x, y, z, [[0.004, -0.02], [0.075, -0.005], [0.12, 0.045], [0.135, 0.13]], seg);
  } else if (room === 'bedroom') drum(0.23, 0.2, METAL.nickel);
  else if (room === 'kitchen') { stem(y + 0.2, METAL.nickel); g.paint(METAL.nickel); g.cyl(x, y + 0.13, z, 0.085, 0.05, 0.08, 12); glow.paint(warm(hot, 0.95)); glow.lathe(x, y, z, [[0.004, -0.09], [0.1, -0.075], [0.155, -0.01], [0.15, 0.06], [0.085, 0.135]], seg); }      // schoolhouse globe
  else if (room === 'bathroom') { stem(y + 0.17, METAL.chrome); g.paint(METAL.chrome); g.lathe(x, y + 0.1, z, [[0.2, 0], [0.2, 0.03], [0.05, 0.08]], seg); glow.paint(warm(hot, 0.95)); glow.lathe(x, y, z, [[0.004, 0], [0.11, 0.015], [0.18, 0.06], [0.195, 0.1]], seg); }
  else if (room === 'dining') {                   // chandelier: five arms with small cloth shades, over the table
    const m = METAL.brass, Y = y + 0.02, r = 0.3; stem(Y + 0.2, m); g.paint(m); g.lathe(x, Y - 0.1, z, [[0.004, 0], [0.03, 0.025], [0.022, 0.06], [0.055, 0.11], [0.05, 0.17], [0.018, 0.22], [0.014, 0.32]], 10);
    for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 0.3, c = Math.cos(a), s = Math.sin(a), X = x + c * r, Z = z + s * r; g.paint(m); g.tube([[x + c * 0.04, Y, z + s * 0.04], [x + c * 0.16, Y - 0.07, z + s * 0.16], [X - c * 0.03, Y - 0.03, Z - s * 0.03], [X, Y + 0.03, Z]], 0.009, 4); g.lathe(X, Y + 0.025, Z, [[0.012, 0], [0.034, 0.012], [0.03, 0.018]], 8, { capEnd: true });
      glow.paint(warm(hot, 0.72)); glow.lathe(X, Y + 0.075, Z, [[0.075, 0], [0.045, 0.1]], 10, { capEnd: true }); glow.paint(warm(hot, 1.05)); glow.lathe(X, Y + 0.08, Z, [[0.072, 0], [0.002, 0.001]], 8, { flip: true }); }
  } else if (room === 'laundry') { g.paint(WHITE); g.box(x, top - 0.035, z, 0.22, 0.035, 1.1, 0, 't'); glow.paint(warm(hot, 0.95)); glow.loft(x, top - 0.09, z, [[0, 0.1, 1.0, 0.03], [0.02, 0.17, 1.06, 0.03], [0.055, 0.17, 1.06, 0.03]], { capStart: true }); }          // a long flat light under the ceiling
  else if (room === 'hall') { stem(y + 0.22); lantern(g, glow, x, y - 0.06, z, 0.13, METAL.brass, warm(hot, 0.8)); }
  else { g.paint(INK); g.tube([[x, top, z], [x, y + 0.16, z]], 0.008, 4); g.paint('#4a664f'); g.lathe(x, y, z, [[0.24, 0.04], [0.1, 0.14], [0.05, 0.17], [0.03, 0.22]], 14); g.paint(WHITE); g.lathe(x, y, z, [[0.238, 0.038], [0.095, 0.135]], 14, { flip: true }); glow.paint(hot); glow.ball(x, y + 0.05, z, 0.045, 0.06, 0.045, 8); }          // enamel shade in the shed
}
/** Six-sided lantern of height 2.4 r around the light at (x, y + 1.1 r, z); y = foot. */
export function lantern(g, glow, x, y, z, r, color, light) {
  glow.paint(light); glow.lathe(x, y + r * 0.3, z, [[r * 0.58, 0], [r * 0.82, r * 1.5]], 6);
  g.paint(color); g.lathe(x, y, z, [[r * 0.25, 0], [r * 0.68, r * 0.16], [r * 0.68, r * 0.34]], 6, { capStart: true }); g.lathe(x, y + r * 1.72, z, [[r * 0.84, 0], [r * 1.05, r * 0.06], [r * 0.4, r * 0.52], [r * 0.12, r * 0.6], [r * 0.1, r * 0.82]], 6, { capStart: true });
  if (!g.simple) for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, c = Math.cos(a), s = Math.sin(a); g.tube([[x + c * r * 0.62, y + r * 0.3, z + s * r * 0.62], [x + c * r * 0.86, y + r * 1.76, z + s * r * 0.86]], r * 0.05, 3); }
}
/** Coach lamp on an outer wall or a fence post; (x, y, z) = the light, (dx, dz) points away from the wall, which is `off` metres behind. */
export function coachLamp(g, glow, x, y, z, dx, dz, off, light, r = 0.12, color = METAL.iron) {
  g.paint(color); g.box(x - dx * (off - 0.02), y - 0.16, z - dz * (off - 0.02), dx ? 0.03 : 0.1, 0.26, dz ? 0.03 : 0.1, 0);
  g.tube([[x - dx * off, y - 0.1, z - dz * off], [x - dx * off * 0.45, y - 0.22, z - dz * off * 0.45], [x, y - r * 1.15, z]], 0.014, 5); lantern(g, glow, x, y - r * 1.1, z, r, color, light);
}
/** Floor lamp with a linen shade, 1.62 m high. */
export function floorLamp(g, glow, x, z, hot) {
  g.paint(METAL.brass); g.cyl(x, 0, z, 0.14, 0.13, 0.025, 14); g.tube([[x, 0.02, z], [x, 1.4, z]], 0.013, 6); glow.paint(warm(hot, 0.6)); glow.lathe(x, 1.33, z, [[0.2, 0], [0.13, 0.29]], 14); glow.paint(warm(hot, 1)); glow.lathe(x, 1.34, z, [[0.196, 0], [0.002, 0.001]], 14, { flip: true });
  g.paint('#e6dcc6'); g.lathe(x, 1.62, z, [[0.13, 0], [0.01, 0.004]], 14);
}

// ---- broken walls ---------------------------------------------------------------------------------------------------
/** End of a torn frame wall between heights y0 and y1, `half` = half its thickness, +z into the gap: drywall skins, a stud, insulation, splintered blocking. */
export function tornWall(g, y0, y1, half, rnd) {
  g.paint(WALL_CORE.batt, L.BATT); plate(g, -half, half, y0, y1, 0.002);
  for (let y = y0; y < y1 - 0.03;) {             // ragged edges of the boards on both faces
    const t = Math.min(y1 - y, 0.1 + rnd() * 0.2);
    for (const s of [-1, 1]) { const d = 0.02 + rnd() * 0.1; g.paint(WALL_CORE.drywall, L.PLASTER); g.box(s * (half - 0.014), y, d / 2, 0.034, t, d, 0, 'f'); }
    y += t;
  }
  g.paint(WALL_CORE.stud, L.GRAIN); for (const s of [-1, 1]) g.box(s * (half - 0.09), y0, 0.035, 0.09, y1 - y0, 0.066, 0, 'fbt');
  for (let y = y0 + rnd() * 0.3; y < y1 - 0.12; y += 0.42 + rnd() * 0.35) {
    if (rnd() < 0.55) { g.paint(WALL_CORE.batt, L.BATT); g.box((rnd() - 0.5) * 0.12, y, 0.05, half * 0.9, Math.min(0.22, y1 - y), 0.08 + rnd() * 0.1, 0.03); }
    else { const d = 0.1 + rnd() * 0.3; g.paint(WALL_CORE.stud, L.GRAIN); g.at((rnd() - 0.5) * half * 0.5, y, 0, { rx: (rnd() - 0.5) * 0.25 }, () => g.box(0, 0, d / 2, 0.09, 0.045, d, 0, 'f')); }
  }
}
