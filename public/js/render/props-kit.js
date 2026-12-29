// Small things that several models share, and how a room is furnished.
import { rng, PROPS, STRUCT } from '../shared/constants.js';
import { LAYER as L } from './world-textures.js';
import { rgb } from './world-geo.js';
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
/** Soft cushion: a stuffed box. (x, z) = centre, y = bottom. */
export function cushion(g, x, y, z, w, h, d, r = 0.06, layer = L.FABRIC, color = null) {
  if (color) g.paint(color, layer); const e = Math.min(r * 0.55, h * 0.3), k = Math.min(r * 0.9, w * 0.2, d * 0.3);
  g.loft(x, y, z, [[0, w - k, d - k, r * 0.7], [e, w, d, r], [h - e, w, d, r], [h, w - k, d - k, r * 0.7]], { capStart: false, capEnd: true });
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
/** Square scatter cushion that leans back; (x, y, z) = its middle, rx = how far. */
export function pillow(g, x, y, z, rx, rz, size, color, layer = L.FABRIC) {
  g.at(x, y, z, { rx, rz }, () => { g.paint(color, layer); const h = size / 2, f = (d, k) => [[-h, -h], [-h * 0.05, -h * 0.9], [h, -h], [h * 0.9, 0], [h, h], [0, h * 0.9], [-h, h], [-h * 0.9, 0]].map(([u, v]) => [u * k, v * k, d]); g.skin([f(0.062, 0.45), f(0.05, 0.75), f(0, 1), f(-0.05, 0.75), f(-0.062, 0.45)], { capStart: true, capEnd: true, flip: true }); });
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
/** Table lamp: turned foot and cloth shade that glows. */
export function tableLamp(g, glow, halo, x, y, z, foot, s = 1) {
  g.paint(foot); g.lathe(x, y, z, [[0.07 * s, 0], [0.07 * s, 0.012 * s], [0.03 * s, 0.03 * s], [0.055 * s, 0.11 * s], [0.05 * s, 0.16 * s], [0.012 * s, 0.22 * s], [0.012 * s, 0.27 * s]], 10);
  glow.paint([1.0, 0.72, 0.42]); glow.thin(() => glow.lathe(x, y + 0.25 * s, z, [[0.135 * s, 0], [0.085 * s, 0.19 * s]], 12, { capEnd: true }));
  halo?.(x, y + 0.34 * s, z, 0.8 * s, [0.2, 0.13, 0.065]);
}
