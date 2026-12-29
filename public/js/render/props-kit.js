// Small things that several models share, and how a room is furnished.
import { rng, PROPS, STRUCT } from '../shared/constants.js';
import { LAYER as L } from './world-textures.js';
import { rgb, STRIDE } from './world-geo.js';
import { LOUD, WHITE, INK, CHROME, FURNISH, METAL, PAPER, KID_CLOTH, KID_WOOD } from './world-look.js';
import { kidRooms } from './storeys.js';

export { LOUD, WHITE, INK, CHROME };
export const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];
export const LIGHT = (c, k = 1.12) => rgb(c).map(v => Math.min(1, v * k + 0.02)), DEEP = (c, k = 0.6) => (typeof c === 'string' ? rgb(c) : c).map(v => v * k);

/**
 * What everything in room number id (-1 = outdoors) is made of, so that a room looks bought together: one wood, one cabinet paint, one worktop,
 * one metal, cloth and accents in the order in which they are used, dice = 0..1 for variants that should match (two armchairs), kind = that of the room, dines = has this house a dining room?,
 * kid = does a child sleep here?
 */
export function roomStyle(level, id = -1) {
  const F = FURNISH[level.rooms[id]?.kind ?? 'yard'] ?? FURNISH.hall, r = rng((level.seed * 7919 + (id + 2) * 104729) >>> 0);
  const mix = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [b[i], b[k]] = [b[k], b[i]]; } return b; };
  if (kidRooms(level).has(id)) { const c = KID_CLOTH[(level.seed + id) % KID_CLOTH.length]; return { wood: pick(r, KID_WOOD), paint: WHITE, top: F.top[0], cloth: [...c], accent: [c[2], c[1], c[0]], metal: F.metal, dice: r(), kind: 'bedroom', dines: false, kid: true }; }
  const kitchen = F === FURNISH.kitchen;                                     // its paint is also on the cabinets that world-house.js hangs on the wall
  return { wood: pick(r, F.wood), paint: kitchen ? F.paint[(level.seed >>> 3) % F.paint.length] : pick(r, F.paint), top: pick(r, F.top), cloth: mix(F.cloth), accent: mix(F.accent), metal: F.metal, dice: r(), kind: level.rooms[id]?.kind ?? null, dines: level.rooms.some(q => q.kind === 'dining') };
}

/** Front of a drawer or cabinet door that faces -Z: a flat frame round a sunk panel. z = its front; back = depth of the sides, 0 = flush. */
export function panel(g, x, y, z, w, h, color, layer = L.FLAT, { rail = 0.055, deep = 0.012, back = 0.02 } = {}) {
  const X = [x + w / 2, x - w / 2], Y = [y, y + h], r = Math.min(rail, w * 0.3, h * 0.3), b = Math.min(0.012, r * 0.4), q = (a, c, d, e, turn) => { const p = [a, c, d, e]; g.quad(...p, p.map(([u, v]) => (turn ? [v, u] : [u, v]))); };
  g.paint(color, layer);
  const o = [[X[0], Y[0]], [X[1], Y[0]], [X[1], Y[1]], [X[0], Y[1]]], i = o.map(([u, v], k) => [u + (k === 0 || k === 3 ? -r : r), v + (k < 2 ? r : -r)]), n = i.map(([u, v], k) => [u + (k === 0 || k === 3 ? -b : b), v + (k < 2 ? b : -b)]);
  const at = ([u, v], k) => [u, v, k];
  for (let k = 0; k < 4; k++) { const m = (k + 1) % 4; q(at(o[k], z), at(o[m], z), at(i[m], z), at(i[k], z), !(k & 1)); }
  q(...n.map(p => at(p, z + deep)));
  g.paint(DEEP(color, 0.62), layer);
  for (let k = 0; k < 4; k++) { const m = (k + 1) % 4; q(at(i[k], z), at(i[m], z), at(n[m], z + deep), at(n[k], z + deep)); if (back) q(at(o[m], z), at(o[k], z), at(o[k], z + back), at(o[m], z + back)); }
  g.paint(color, layer);
}
/** Round knob that sticks out towards -Z. */
export function knob(g, x, y, z, color, r = 0.017) { g.paint(color); if (g.simple) g.box(x, y - r, z - 0.018, r * 1.8, r * 1.8, 0.036, 0, 'k'); else g.at(x, y, z, { rx: -Math.PI / 2 }, () => g.lathe(0, 0, 0, [[r * 0.45, 0], [r * 0.45, 0.012], [r, 0.02], [r * 0.8, 0.034], [0.002, 0.038]], 7)); }
/** Bar handle that stands off a front, len along x or (up) along y. */
export function handle(g, x, y, z, len, color, up = false, r = 0.008) {
  g.paint(color); const h = len / 2, p = up ? [[x, y - h, z], [x, y - h, z - 0.03], [x, y + h, z - 0.03], [x, y + h, z]] : [[x - h, y, z], [x - h, y, z - 0.03], [x + h, y, z - 0.03], [x + h, y, z]];
  if (g.simple) { if (up) g.box(x, y - h, z - 0.022, r * 2.4, len, 0.02, 0, 'kbt'); else g.box(x, y - r, z - 0.022, len, r * 2.4, 0.02, 0, 'klr'); } else g.tube(p, r, 4);
}
/** Tapered leg of a chair, table or sofa; (dx, dz) = how far its foot stands out. */
export function leg(g, x, z, h, r, color, dx = 0, dz = 0, layer = L.GRAIN) { g.paint(color, layer); g.tube([[x + dx, 0, z + dz], [x, h, z]], [r * 0.62, r], g.simple ? 4 : 7); }
/** Soft cushion: a stuffed box. (x, z) = centre, y = bottom; under = its underside shows, too. */
export function cushion(g, x, y, z, w, h, d, r = 0.06, layer = L.FABRIC, color = null, under = false) {
  if (color) g.paint(color, layer); const e = Math.min(r * 0.55, h * 0.3), k = Math.min(r * 0.9, w * 0.2, d * 0.3);
  g.loft(x, y, z, [[0, w - k, d - k, r * 0.7], [e, w, d, r], [h - e, w, d, r], [h, w - k, d - k, r * 0.7]], { capStart: under, capEnd: true });
}
const SIDE = [[0, 1], [1, 0], [0, -1], [-1, 0]];       // from a prop to the wall behind it, per rot
/** Is there nothing but wall all along the back of a prop? */
export function backed(level, p) {
  const { w, d } = PROPS[p.type], up = (p.storey ?? 0) * level.size ** 2, [dx, dz] = SIDE[p.rot], k = d / 2 + 0.25;
  for (let t = 0.25 - w / 2; t < w / 2; t += 0.5) if (level.struct?.[Math.floor((p.x + dx * k + dz * t) * 2) + Math.floor((p.z + dz * k - dx * t) * 2) * level.size + up] !== STRUCT.WALL) return false;
  return true;
}
const RUN = new Set(['counter', 'sink', 'stove', 'fridge']);
/**
 * What a model has to know of its neighbours, in its own frame (x along its front, -z in front of it): wall = is it backed by plain wall,
 * left / right = the kind of kitchen or bathroom unit that joins it at -x / +x, nth = how many counters of its room come before it, seats = [[x, z], ...] of the chairs at a table.
 */
export function around(level, p) {
  const a = p.rot * Math.PI / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), { w, d } = PROPS[p.type], out = { wall: backed(level, p), storey: p.storey ?? 0, left: null, right: null, nth: 0, seats: [] };
  const run = RUN.has(p.type), table = p.type === 'table'; if (!run && !table) return out;
  const room = q => level.roomId?.[Math.floor(q.x * 2) + Math.floor(q.z * 2) * level.size + (q.storey ?? 0) * level.size ** 2];
  for (const q of level.props) {
    if (p.type === 'counter' && q.type === 'counter' && q.id < p.id && room(q) === room(p)) out.nth++;
    if (q === p || (q.storey ?? 0) !== out.storey || (run ? !RUN.has(q.type) : q.type !== 'chair')) continue;
    const X = q.x - p.x, Z = q.z - p.z, x = X * c - Z * s, z = X * s + Z * c, W = PROPS[q.type].w, turned = q.type !== 'counter' && (q.rot - p.rot) & 1;
    if (table) { if (Math.abs(x) < w / 2 + 0.6 && Math.abs(z) < d / 2 + 0.6) out.seats.push([x, z]); } else if (!turned && Math.abs(z) < 0.3 && Math.abs(Math.abs(x) - (w + W) / 2) < 0.1) out[x < 0 ? 'left' : 'right'] = q.type;
  }
  return out;
}
/** A stuffed bag around the origin: w wide, h high, t thick, its thin side along z. Full in the middle, flat at the seam, the corners stand out a little. */
export function stuffed(g, w, h, t) {
  const at = g.simple ? [-1, -0.62, 0.62, 1] : [-1, -0.72, 0, 0.72, 1], n = at.length, e = 1e-3;
  const P = (u, v, s) => [u * w / 2 * (1 - 0.07 * (1 - v * v) - 0.05 * (u * v) ** 4), v * h / 2 * (1 - 0.07 * (1 - u * u) - 0.05 * (u * v) ** 4), s * t / 2 * ((1 - u * u) * (1 - v * v)) ** 0.55], c = g.c;
  for (const s of [-1, 1]) {
    const ids = [];
    for (const v of at) for (const u of at) {                 // at the seam the slope is that of a point a little further in
      const a = u * 0.9, b = v * 0.9, p = P(a - e, b, s), q = P(a + e, b, s), r = P(a, b - e, s), o = P(a, b + e, s), [x1, y1, z1] = q.map((c, i) => c - p[i]), [x2, y2, z2] = o.map((c, i) => c - r[i]);
      g.c = DEEP(c, 0.78 + 0.24 * ((1 - u ** 4) * (1 - v ** 4)) ** 0.5); ids.push(g.vert(...P(u, v, s), (y1 * z2 - z1 * y2) * s, (z1 * x2 - x1 * z2) * s, (x1 * y2 - y1 * x2) * s, u * w / 2, v * h / 2));
    }
    for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) {
      const a = ids[j * n + i], b = a + 1, c = a + n + 1, d = a + n; if (s > 0) { g.tri(a, b, c); g.tri(a, c, d); } else { g.tri(a, c, b); g.tri(a, d, c); }
    }
  }
  g.c = c;
}
/** Square scatter cushion that leans back; (x, y, z) = its middle, rx = how far. */
export function pillow(g, x, y, z, rx, rz, size, color, layer = L.FABRIC) { g.at(x, y, z, { rx, rz }, () => { g.paint(color, layer); stuffed(g, size, size, 0.15); }); }
/** Cloth laid over something along z: path = [[x, y], ...] from one hem to the other, depth = how wide the cloth is, z = its middle. */
export function drape(g, path, z, depth, color, layer = L.FABRIC) {
  const n = g.simple ? 2 : 5; g.paint(color, layer);
  g.thin(() => g.skin(path.map(([x, y], j) => { const hem = j === 0 || j === path.length - 1; return Array.from({ length: n + 1 }, (_, i) => { const f = g.simple ? 0 : Math.sin(i * 2.4 + j * 0.5); return [x + f * 0.005, y + (hem ? f * 0.012 : 0), z + (i / n - 0.5) * depth * (hem ? 1.05 : 1)]; }); }), { closed: false }));
}
/** Books side by side from x0 to x1 (standing on y, backs at the front, z = middle); every few of them a gap or one that leans. */
export function books(g, x0, x1, y, z, tall, depth, rnd, colors) {
  let c = pick(rnd, colors);
  for (let x = x0; x < x1;) {
    const w = (g.simple ? 0.075 : 0.036) + rnd() * (g.simple ? 0.05 : 0.03), h = tall * (0.72 + rnd() * 0.27), d = depth * (0.82 + rnd() * 0.18); if (x + w > x1) break;
    if (rnd() < 0.6) c = pick(rnd, colors);
    g.paint(DEEP(c, 0.66 + rnd() * 0.36)); g.box(x + w / 2, y, z + (depth - d) / 2, w - 0.003, h, d, 0, 'bk');
    if (!g.simple && rnd() < 0.3) { g.paint(rnd() < 0.5 ? METAL.brass : PAPER); g.box(x + w / 2, y + h * 0.72, z + (depth - d) / 2 - d / 2 - 0.001, w - 0.008, h * 0.07, 0.002, 0, 'bktlr'); }
    x += w + (rnd() < 0.06 ? 0.03 : 0);
  }
}
/** A few books lying on top of each other. */
export function bookStack(g, x, y, z, n, rnd, colors, w = 0.25, d = 0.18) {
  for (let i = 0; i < n; i++) { const h = 0.025 + rnd() * 0.022; g.at(x, y, z, { ry: (rnd() - 0.5) * 0.5 }, () => { g.paint(DEEP(colors[i % colors.length], 0.9)); g.box(0, 0, 0, w, h, d, 0, 'b'); if (!g.simple) { g.paint(PAPER); g.box(0.004, 0.005, -0.002, w - 0.004, h - 0.01, d, 0, 'btkr'); } }); y += h; }
  return y;
}
/** Framed photograph on a stand: grass, sky, a hill. No people. */
export function photo(g, x, y, z, w, h, frame, ry = 0) {
  g.at(x, y, z, { ry, rx: 0.16 }, () => { g.paint(frame); g.box(0, 0, 0, w, h, 0.014, 0, 'b'); const q = (c, a, b, u, v, k) => { g.paint(c); g.quad([b, u, -0.008 - k * 0.001], [a, u, -0.008 - k * 0.001], [a, v, -0.008 - k * 0.001], [b, v, -0.008 - k * 0.001]); }; const m = 0.014;
    q('#b9cfdd', -w / 2 + m, w / 2 - m, m, h - m, 0); q('#7f9a6a', -w / 2 + m, w / 2 - m, m, h * 0.42, 1); if (!g.simple) q('#e9d9a8', -w * 0.1, w * 0.2, h * 0.5, h * 0.68, 1); });
}
/** Mug with a handle. */
export function mug(g, x, y, z, color, ry = 0.5) { g.at(x, y, z, { ry }, () => { g.paint(color); g.lathe(0, 0, 0, [[0.036, 0], [0.04, 0.09], [0.034, 0.09], [0.032, 0.07]], 8, { capEnd: true }); if (!g.simple) g.tube([[0.038, 0.07, 0], [0.066, 0.062, 0], [0.062, 0.03, 0], [0.037, 0.022, 0]], 0.006, 4); }); }
/** Folded towels or blankets, a pile of n. */
export function folded(g, x, y, z, w, h, d, n, colors) { for (let i = 0; i < n; i++) { g.paint(colors[i % colors.length], L.FABRIC); g.box(x, y, z, w * (1 - (i % 2) * 0.05), h * 0.94, d, 0.018); y += h; } return y; }
/** Cloth shade that glows: brightest where the bulb is, with a hem below and above. Seen against a wall it is all outline, so it is rounder than other things. */
export function lampshade(glow, x, y, z, r0, r1, h) {
  const rings = glow.simple ? [[0, 0.85], [0.4, 1], [1, 0.68]] : [[0, 0.6], [0.07, 0.6], [0.07, 0.88], [0.4, 1], [0.93, 0.72], [0.93, 0.5], [1, 0.5]], from = glow.n; glow.paint([1.0, 0.72, 0.42]);
  glow.thin(() => glow.lathe(x, y, z, rings.map(([t]) => [r0 + (r1 - r0) * t, h * t]), glow.simple ? 20 : 16, { capEnd: true }));
  const cols = (glow.n - from + 1) / (rings.length + 1);      // the lid on top has one point less than a ring
  for (let i = from; i < glow.n; i++) { const k = rings[Math.min(rings.length - 1, Math.floor((i - from) / cols))][1]; for (let c = 0; c < 3; c++) glow.v[i * STRIDE + 6 + c] *= k ** (0.7 + c * 0.3); }
}
/** Table lamp: turned foot and cloth shade that glows. */
export function tableLamp(g, glow, halo, x, y, z, foot, s = 1) {
  g.paint(foot); g.lathe(x, y, z, [[0.07 * s, 0], [0.07 * s, 0.012 * s], [0.03 * s, 0.03 * s], [0.055 * s, 0.11 * s], [0.05 * s, 0.16 * s], [0.012 * s, 0.22 * s], [0.012 * s, 0.27 * s]], 10);
  lampshade(glow, x, y + 0.25 * s, z, 0.135 * s, 0.085 * s, 0.19 * s);
  halo?.(x, y + 0.34 * s, z, 0.8 * s, [0.2, 0.13, 0.065]);
}

// ---- what is seen once somebody has searched a thing, see open-boxes.js ---------------------------------------------------------------
/** Inside of a cupboard, open towards -Z: five faces. (x, y) = middle of its lower edge, z = the front, d = how deep. Dark at the back. */
export function hollow(g, x, y, z, w, h, d, color, layer = L.FLAT, lit = 1) {
  const a = x - w / 2, b = x + w / 2, c = y + h, e = z + d, k = v => DEEP(color, v * lit);
  g.paint(k(0.3), layer); g.quad([b, y, e], [a, y, e], [a, c, e], [b, c, e]); g.paint(k(0.42), layer); g.quad([a, y, e], [a, y, z], [a, c, z], [a, c, e]); g.quad([b, y, z], [b, y, e], [b, c, e], [b, c, z]);
  g.paint(k(0.55), layer); g.quad([a, y, z], [a, y, e], [b, y, e], [b, y, z]); g.paint(k(0.25), layer); g.quad([b, c, z], [b, c, e], [a, c, e], [a, c, z]);
}
/** The hole a drawer came out of. */
export const hole = (g, x, y, z, w, h) => { g.paint('#15100d'); g.quad([x + w / 2, y, z], [x - w / 2, y, z], [x - w / 2, y + h, z], [x + w / 2, y + h, z]); };
/** The same from above: what one sees through an open lid. */
export const well = (g, x, y, z, w, d, color = '#15100d') => { g.paint(color); g.quad([x - w / 2, y, z - d / 2], [x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2]); };
/** Back of a door or a drawer front, facing +Z. */
export const rear = (g, x, y, z, w, h, color, layer = L.FLAT) => { g.paint(DEEP(color, 0.8), layer); g.quad([x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z]); };
/** Box of a drawer behind its front: z = its front, d = how far it goes back. */
export function tray(g, x, y, z, w, h, d, color = '#c9a878') {
  g.paint(color, L.GRAIN); for (const s of [-1, 1]) g.box(x + s * (w / 2 - 0.008), y + 0.012, z + 0.02 + d / 2, 0.016, h * 0.78, d, 0, 'bfk');
  g.paint(DEEP(color, 0.62), L.GRAIN); g.quad([x - w / 2, y + 0.02, z + 0.02], [x - w / 2, y + 0.02, z + d], [x + w / 2, y + 0.02, z + d], [x + w / 2, y + 0.02, z + 0.02]); rear(g, x, y, z + 0.021, w, h, color, L.GRAIN);
}
/** Something soft and crumpled that lies in a drawer or on a heap. */
export function lump(g, x, y, z, w, h, d, color, ry = 0, layer = L.FABRIC) {
  const n = g.simple ? 6 : 11, k = Math.sin(x * 37 + z * 53 + w * 91) * 3, rows = g.simple ? [-0.7, 0.25, 0.95, 1.57] : [-0.9, -0.25, 0.35, 0.85, 1.25, 1.57];
  g.at(x, y, z, { ry }, () => { g.paint(color, layer); g.skin(rows.map((v, j) => Array.from({ length: n }, (_, i) => {
    const a = i / n * Math.PI * 2, fold = 1 + 0.13 * Math.sin(a * 3 + j * 1.1 + k) + 0.09 * Math.sin(a * 2 - j * 1.7 + k * 2), r = Math.max(0.004, Math.cos(v)) * fold; return [Math.cos(a) * r * w / 2, Math.sin(v) * h / 2 * (j === rows.length - 1 ? 0.9 : 0.86 + 0.14 * fold), Math.sin(a) * r * d / 2];
  })), {}); });
}
/** Cloth that hangs over an edge towards -Z: (x, y, z) = the edge, w = width, drop = how far down in front, back = how far it lies inside. */
export function hang(g, x, y, z, w, drop, back, color, lean = 0, layer = L.FABRIC) {
  const rows = [[-0.02, -back, 0.8], [0.022, -0.03, 0.9], [0.016, 0.028, 1], [-drop * 0.45, 0.042, 1.06], [-drop, 0.03, 0.92]], n = 4;
  g.paint(color, layer); g.skin(rows.map(([v, u, k], j) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n - 0.5; return [x + t * w * k + lean * -v, y + v + (j === 4 ? (i & 1 ? 0.03 : -0.02) : 0), z - u - (i & 1) * 0.012 * (j > 1 ? 1 : 0)]; })), { closed: false, flip: true });
}
const TEE = [[0, 0.22], [-0.12, 0.26], [-0.33, 0.13], [-0.27, 0.0], [-0.16, 0.08], [-0.17, -0.25], [0.17, -0.25], [0.16, 0.08], [0.27, 0.0], [0.33, 0.13], [0.12, 0.26]];          // both begin where all of it can be seen from
const PANTS = [[0.0, 0.02], [0.09, -0.35], [0.23, -0.31], [0.15, 0.3], [-0.15, 0.3], [-0.21, -0.34], [-0.07, -0.36]];
/** A shirt or a coat on a hanger, seen edge on: (x, y, z) = under its hook, h = how long. */
export function hung(g, x, y, z, h, w, color) {
  g.paint(color, L.FABRIC); g.loft(x, y - h, z, g.simple ? [[0, 0.09, w, 0.035], [h - 0.1, 0.085, w * 0.96, 0.035], [h, 0.03, w * 0.24, 0.012]] : [[0, 0.095, w, 0.035], [h * 0.55, 0.07, w * 0.88, 0.03], [h - 0.11, 0.09, w * 0.98, 0.04], [h - 0.045, 0.07, w * 0.62, 0.03], [h, 0.035, w * 0.22, 0.014]], { capEnd: true });
  if (!g.simple) { g.paint(METAL.steel); g.box(x, y - 0.005, z, 0.008, 0.075, 0.012, 0, 'tb'); }
}
/** A shirt or trousers dropped on the floor, around the origin. */
export function garment(g, color, { size = 1, pants = false, layer = L.FABRIC, r = 0.5 } = {}) {
  const shape = pants ? PANTS : TEE, ring = (k, y, bump) => shape.map(([x, z], i) => [x * k * size + bump * Math.sin(i * 2.3 + r * 9) * 0.014, y + bump * 0.009 * Math.sin(i * 3.1 + r * 5), z * k * size + bump * Math.cos(i * 1.7 + r * 7) * 0.014]);
  g.paint(DEEP(color, 0.8), layer); g.skin([ring(1.0, 0.024, 0.3), ring(0.84, 0.056, 1)], {}); g.paint(color, layer); g.cap(ring(0.84, 0.056, 1), false);
}
/** One sock. */
export function sock(g, color, stripe = null) { g.paint(color, L.FABRIC); g.tube([[0, 0.045, 0.1], [0, 0.045, 0.0], [0.02, 0.043, -0.03], [0.09, 0.04, -0.045]], [0.032, 0.03, 0.034, 0.024], 5); if (stripe) { g.paint(stripe, L.FABRIC); g.tube([[0, 0.046, 0.11], [0, 0.046, 0.08]], [0.036, 0.036], 5); } }
/** A sheet of paper that lies on the floor. */
export const sheet = (g, color = PAPER, w = 0.21, d = 0.28) => { g.paint(color); g.quad([-w / 2, 0.026, -d / 2], [-w / 2, 0.034, d / 2], [w / 2, 0.026, d / 2], [w / 2, 0.04, -d / 2]); if (!g.simple) { g.paint('#a8b4c4'); for (let i = 0; i < 4; i++) g.quad([-w * 0.36, 0.036, -d * 0.3 + i * d * 0.18], [-w * 0.36, 0.037, -d * 0.3 + i * d * 0.18 + 0.012], [w * (0.36 - (i & 1) * 0.2), 0.041, -d * 0.3 + i * d * 0.18 + 0.012], [w * (0.36 - (i & 1) * 0.2), 0.041, -d * 0.3 + i * d * 0.18]); } };
/** An open book, face up. */
export function openBook(g, color, s = 1) { for (const k of [-1, 1]) g.at(0, 0.024, 0, { rz: k * 0.12 }, () => { g.paint(color); g.box(k * 0.09 * s, 0, 0, 0.18 * s, 0.012, 0.25 * s, 0, 'b'); g.paint(PAPER); g.box(k * 0.085 * s, 0.012, 0, 0.165 * s, 0.022, 0.23 * s, 0, 'b'); }); }
/** Bottle or jar with a cap. */
export const bottle = (g, x, y, z, r, h, color, cap = PAPER) => { g.paint(color); g.cyl(x, y, z, r, r * 0.9, h, 7); g.paint(cap); g.cyl(x, y + h, z, r * 0.45, r * 0.45, h * 0.18, 5); };
