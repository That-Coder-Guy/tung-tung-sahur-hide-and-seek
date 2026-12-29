// Turns a Change of the ruin into flying pieces, dust and grit. Few and big instead of many small: sheets of drywall, broken studs,
// siding, clumps of insulation; the small stuff is grit, and what fills the room is haze.
import { STOREY_H, WALL_H } from '../shared/constants.js';
import { U, V, F } from '../shared/fracture.js';
import { LAYER as L } from './world-textures.js';
import { Geo } from './world-geo.js';
import { bandsOf, PLASTER, PAPER, STUD, BATT, SHEATHING, JOIST, TORN, TRIM } from './wound.js';
import { shardShape, plankShape, brickShape, soupOf } from './debris.js';

const H = Math.SQRT1_2, FLAT = [H, 0, 0, H], rnd = Math.random, off = k => (rnd() - 0.5) * k;
/** A clump of insulation, torn out. */
function wool() {
  const g = new Geo(128, true), r = 0.1 + 0.1 * rnd(), e = [1.5 + 0.5 * rnd(), 0.5 + 0.2 * rnd(), 1 + 0.3 * rnd()].map(k => k * r);
  g.paint(BATT, L.BATT); g.ball(0, 0, 0, ...e, 6, 4); g.at(e[0] * 0.5, e[1] * 0.3, 0, { rz: off(1), ry: off(2) }, () => g.ball(0, 0, 0, e[0] * 0.6, e[1] * 0.8, e[2] * 0.7, 5, 3)); return soupOf(g, [e[0], e[1] * 0.8, e[2]]);
}

/** Rotation of a matrix without scale as a quaternion. */
function quatOf(e) {
  const t = e[0] + e[5] + e[10]; if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); return [(e[6] - e[9]) * s, (e[8] - e[2]) * s, (e[1] - e[4]) * s, 0.25 / s]; }
  if (e[0] > e[5] && e[0] > e[10]) { const s = 2 * Math.sqrt(1 + e[0] - e[5] - e[10]); return [0.25 * s, (e[4] + e[1]) / s, (e[8] + e[2]) / s, (e[6] - e[9]) / s]; }
  if (e[5] > e[10]) { const s = 2 * Math.sqrt(1 + e[5] - e[0] - e[10]); return [(e[4] + e[1]) / s, 0.25 * s, (e[9] + e[6]) / s, (e[8] - e[2]) / s]; }
  const s = 2 * Math.sqrt(1 + e[10] - e[0] - e[5]); return [(e[8] + e[2]) / s, (e[9] + e[6]) / s, 0.25 * s, (e[1] - e[4]) / s];
}
/** lookOf(piece) -> { sides: [Paint, Paint], cell? }; low = phone. */
export function createBursts(debris, dust, { lookOf, low }) {
  const cache = new Map(), pick = a => a[rnd() * a.length | 0], K = low ? 0.38 : 1;
  const some = (key, n, make) => { let list = cache.get(key); if (!list) cache.set(key, (list = [])); if (list.length < n) { list.push(make()); return list.at(-1); } return pick(list); };      // made once and shared
  const spin = k => [off(k), off(k), off(k)], turnY = a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
  /** Where a blow sends a piece at (x, y, z): away from it, mostly along the blow. */
  function push(h, x, y, z, k = 1) {
    const dx = x - h.x, dy = y - h.y, dz = z - h.z, d = Math.hypot(dx, dy, dz) + 0.15, s = k * Math.max(0.12, 1.2 - d * 0.75) * (0.6 + 0.8 * rnd());
    return [(h.dx * 3.1 + dx / d) * s + off(0.5), (0.8 + dy / d) * s + rnd() * 0.35, (h.dz * 3.1 + dz / d) * s + off(0.5)];
  }
  function plasterAt(p, side, u, v, h, delay, k = 1, big = 0) {
    const bands = bandsOf(lookOf(p).sides[side]), [, layer, color] = bands.find(b => v <= b[0]) ?? bands.at(-1), n = low ? 3 : 7;
    if (p.sides[side] < 0) { debris.add(some(`w${layer}${color}`, n, () => (layer === L.BRICK ? brickShape(rnd, rnd() < 0.5 ? 0.23 : 0.12, 0.08, 0.1, color) : plankShape(rnd, 0.25 + rnd() * 0.5, 0.15, 0.022, color, 2))), ...flying(p, side, u, v, h, k, big), delay); return; }
    debris.add(some(`s${big}${layer}${color}`, n, () => shardShape(rnd, big ? 0.17 + 0.14 * rnd() : 0.07 + 0.12 * rnd() ** 1.5, big ? 0.03 : 0.022, [color, layer], [big ? PAPER : PLASTER, L.PLASTER], 0.85 + rnd() * 0.5)), ...flying(p, side, u, v, h, k, big), delay);
  }
  /** Where a piece of the skin starts, how it is turned and which way it goes. */
  function flying(p, side, u, v, h, k, big) {
    const a = p.axis === 'x', B = p.box, s = side ? 1 : -1;
    const x = a ? B.x0 + u : (side ? B.x1 : B.x0) + s * 0.03, z = a ? (side ? B.z1 : B.z0) + s * 0.03 : B.z0 + u, y = B.y0 + v, out = (0.4 + rnd() * 1.2) * k, pv = h ? push(h, x, y, z, 0.35) : [0, 0, 0];
    return [[x, y, z], turnY(a ? (side ? 0 : Math.PI) : (side ? Math.PI / 2 : -Math.PI / 2)), a ? [pv[0], pv[1] * 0.4, s * out + off(0.3)] : [s * out, pv[1] * 0.4, pv[2]], spin(big ? 3.5 : 9)];
  }
  /** Slow cloud that fills the room and sinks for some seconds. */
  function haze(x, y, z, foot, n, wide = 1.6, dx = 0, dz = 0, life = 5) {
    for (let i = 0; i < n; i++) dust.put(x + off(wide), y + off(1), z + off(wide), dx * (0.6 + rnd()) + off(1.5), 0.25 * rnd(), dz * (0.6 + rnd()) + off(1.5), life * (1 + 0.5 * rnd()), 1.7 + rnd() * 1.1, 0.95 + 0.1 * rnd(), foot, 0.1 + rnd() * 0.4, low ? 0.5 : 0.42);
  }
  return {
    haze, plasterAt, push,
    /** change of the ruin; at = where the blow landed { x, y, z, dx, dz (unit push), piece? }, wave = it is the slam, crowd = share of what flies, 1 if few pieces break at a time */
    play(ruin, change, at, wave = false, crowd = wave ? Math.min(1, 14 / Math.max(1, new Set(change.out.map(o => o[0])).size)) : 1) {
      const by = new Map(); for (const o of change.out) { let l = by.get(o[0]); if (!l) by.set(o[0], (l = [])); l.push(o); }
      for (const [id, units] of by) {
        const p = ruin.pieces[id], a = p.axis === 'x', B = p.box, wall = p.kind === 'wall', total = units.length, foot = !wall && B.y0 > 0.1 ? B.y1 - STOREY_H : p.storey * STOREY_H; let h = at;
        if (wave || !h) { const o = at ?? p, dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 1; h = { x: p.x - dx / d * 0.8, y: B.y0 + 0.8, z: p.z - dz / d * 0.8, dx: dx / d * 0.8, dz: dz / d * 0.8 }; }
        const share = (wave ? K * 0.16 * crowd : K * Math.min(1, 34 / total)), place = ([, c, r]) => (wall ? [a ? B.x0 + (c + 0.5) * U : p.x, B.y0 + (r + 0.5) * V, a ? p.z : B.z0 + (c + 0.5) * U] : [(c + 0.5) * F, B.y0, (r + 0.5) * F]);
        if (wall) for (const o of units) {
          const [, c, r] = o, [x, y, z] = place(o), near = Math.hypot(x - h.x, y - h.y, z - h.z), late = wave ? rnd() * 0.1 : Math.max(0, near - 0.45) * 0.22 + (r > 9 ? 0.05 * (r - 9) : 0), vel = push(h, x, y, z, r > 11 ? 0.4 : 1), qy = turnY(a ? 0 : Math.PI / 2);
          const t = rnd() < 0.5 ? 0.15 : -0.15, spot = a ? [x, y, z + t] : [x + t, y, z];
          if (p.core !== 'plank' && rnd() < share * 0.4) debris.add(some('wool', low ? 4 : 9, wool), [x, y, z], qy, vel.map(q => q * 0.6), spin(3), late);
          if (p.core !== 'stud' && rnd() < share * 0.45) debris.add(some('sheet', low ? 4 : 8, () => plankShape(rnd, 0.3 + rnd() * 0.4, 0.2 + 0.12 * rnd(), 0.016, SHEATHING, 2)), spot, qy, vel, spin(6), late);
          if (c % 3 === 1 && r % 5 === 1) debris.add(some('stud', 5, () => plankShape(rnd, 0.6 + rnd() * 0.5, 0.085, 0.14, STUD, 2)), [x, y, z], [0, 0, H, H], vel.map(q => q * 0.7), spin(3), late);
          for (const side of [0, 1]) if (rnd() < share * 0.42) plasterAt(p, side, Math.min(p.cols * U, Math.max(0, (c + 0.5) * U + off(0.2))), (r + 0.5) * V, h, late, 1, rnd() < 0.3 ? 1 : 0);
        } else {
          const look = lookOf(p);
          for (const o of units) {
            const [, ux, uz] = o, [x, , z] = place(o), sides = (look.cell?.((ux >> 1) + (uz >> 1) * 80) ?? look).sides, near = at && !wave ? Math.hypot(x - at.x, z - at.z) : rnd() * 0.4, late = wave ? rnd() * 0.12 : Math.max(0, near - 0.3) * 0.25, down = [off(0.6), wave && p.storey === at?.storey ? 1.1 * rnd() : -0.2, off(0.6)];
            if (rnd() < 0.6 * Math.max(K, 0.6) * (wave ? 0.5 * crowd : 1)) debris.add(some(`b${sides[1].color}`, low ? 4 : 8, () => plankShape(rnd, 0.35 + rnd() * 0.65, 0.12, 0.034, sides[1].color, 2, sides[1].layer)), [x, B.y1 - 0.03, z], FLAT, down, spin(3.5), late);
            if (rnd() < 0.5 * K * (wave ? 0.6 * crowd : 1)) debris.add(some(`c${sides[0].color}`, low ? 3 : 7, () => shardShape(rnd, 0.1 + 0.2 * rnd(), 0.026, [sides[0].color, L.PLASTER], [PLASTER, L.PLASTER])), [x, B.y0 - 0.02, z], FLAT, [down[0], -0.4, down[2]], spin(5), late);
            if (ux % 4 === 1 && uz % 3 === 0 && rnd() < crowd + 0.3) debris.add(some('joist', 5, () => plankShape(rnd, 0.6 + rnd() * 0.6, 0.2, 0.08, JOIST, 2)), [x, B.y0 + 0.14, z], turnY(Math.PI / 2), down, spin(2), late);
          }
        }
        // dust where the pieces come out, grit falling from the upper edge, haze that stays
        const n = Math.ceil(Math.min(wave ? 5 * crowd + 1 : 16, 4 + total / 5) * (low ? 0.55 : 1)), grey = 1.1;
        for (let i = 0; i < n; i++) { const s = rnd() < 0.7 ? 1 : -0.6; dust.put(...place(pick(units)), h.dx * 2.2 * s + off(1.6), 0.2 + rnd() * 0.5 - (wall ? 0 : 0.8), h.dz * 2.2 * s + off(1.6), 1.1 + rnd() * 1.6, 0.7 + rnd() * 0.9, grey, foot, rnd() * 0.08); }
        for (let i = 0; i < n * 4; i++) dust.put(...place(pick(units)), h.dx * 3 * rnd() + off(3), 1.8 * rnd(), h.dz * 3 * rnd() + off(3), 1.6, -(0.016 + 0.026 * rnd()), grey - 0.1, foot, rnd() * 0.5 * rnd());
        if (total > 8 && (!wave || rnd() < crowd + 0.3)) { const q = place(pick(units)); haze(q[0], wall ? foot + 1.1 : foot + 1.6, q[2], foot, Math.ceil((wave ? 2 + 2 * crowd : Math.min(8, 3 + total / 20)) * (low ? 0.45 : 1)), 1.6, h.dx, h.dz); }
      }
      if (at?.piece?.kind === 'wall' && !wave) {                         // plaster flakes off around the blow, on both sides
        const p = at.piece, a = p.axis === 'x', u0 = a ? at.x - p.box.x0 : at.z - p.box.z0, v0 = at.y - p.box.y0;
        for (const side of [0, 1]) for (let i = 0; i < (low ? 4 : 11); i++) { const w = rnd() * 6.283, q = 0.12 + 0.3 * Math.sqrt(rnd()), u = u0 + Math.cos(w) * q, v = v0 + Math.sin(w) * q; if (u > 0 && u < p.cols * U && v > 0 && v < WALL_H && !(p.open[Math.floor(u / U)] >> Math.floor(v / V) & 1)) plasterAt(p, side, u, v, at, 0, 1.2, i % 5 === 0 ? 1 : 0); }
        for (let i = 0; i < (low ? 3 : 6); i++) dust.put(at.x, at.y + off(0.4), at.z, -at.dx * (0.5 + rnd()) + off(1.5), 0.4 * rnd(), -at.dz * (0.5 + rnd()) + off(1.5), 0.9 + rnd(), 0.5 + rnd() * 0.6, 1.15, p.box.y0);
      }
    },
    /** A flake of ceiling that comes loose under a tired floor. */
    crumb(p, x, y, z) { const [{ color }] = lookOf(p).sides; debris.add(some(`c${color}`, low ? 3 : 7, () => shardShape(rnd, 0.1 + 0.2 * rnd(), 0.026, [color, L.PLASTER], [PLASTER, L.PLASTER])), [x, y, z], FLAT, [off(0.3), 0, off(0.3)], spin(2.5)); },
    /** Chunks of a model: [{ shape, at }]. */
    scatter(list, h, delay = 0) {
      for (const c of list) {
        const dx = c.at[0] - h.x, dy = c.at[1] - h.y, dz = c.at[2] - h.z, d = Math.hypot(dx, dy, dz) + 0.2, k = Math.max(0.3, 1.45 - d * 0.6) * (0.6 + rnd() * 0.7);
        if (c.shape.round) { const a = rnd() * 6.283, f = 1.1 + rnd() * 1.4; debris.add(c.shape, c.at, null, [-h.dx * 1.6 + Math.cos(a) * f, 1.2 + rnd() * 1.4, -h.dz * 1.6 + Math.sin(a) * f], spin(9), delay); continue; }      // a ball rolls away
        debris.add(c.shape, c.at, null, [(h.dx * 2.5 + dx / d * 1.4) * k, (0.7 + dy / d * 1.3) * k + rnd() * 0.6, (h.dz * 2.5 + dz / d * 1.4) * k], spin(6), delay);
      }
      const n = low ? 3 : 8; for (let i = 0; i < Math.min(n, list.length + 1); i++) { const c = pick(list)?.at ?? [h.x, h.y, h.z]; dust.put(c[0] + off(0.6), c[1], c[2] + off(0.6), h.dx + off(1), 0.4 * rnd(), h.dz + off(1), 0.9 + rnd(), 0.6 + rnd() * 0.6, 1.05, Math.floor(c[1] / STOREY_H + 0.05) * STOREY_H); }
    },
    /** A nailed-on plank snaps: its parts, long splinters, dust from the nail holes. m = where it hangs, x along it. */
    plank(m, len, h, thick, color, half, away) {
      const e = m.elements, l = Math.hypot(away?.x ?? 0, away?.z ?? 0) || 1, dx = away ? away.x / l : 0, dz = away ? away.z / l : 0, q = quatOf(e), k = away ? 1 : 0, cut = 0.32 + 0.36 * rnd(), at = x => [e[12] + e[0] * x, e[13] + e[1] * x, e[14] + e[2] * x], floor = Math.floor(e[13] / STOREY_H + 0.05) * STOREY_H;
      const parts = half ? [[len * 0.12, len * 0.34]] : away ? [[-len / 2, len * (cut - 0.5)], [len * (cut - 0.5), len / 2]] : [[-len / 2, len / 2]];
      for (const [a, b] of parts) debris.add(plankShape(rnd, b - a, h, thick, color, half ? 2 : away ? 2 : 0), at((a + b) / 2), q, [dx * (1.6 + 1.6 * rnd()) + off(0.8), 0.3 * k + rnd() * 1.1 * k, dz * (1.6 + 1.6 * rnd()) + off(0.8)], [off(5) * (0.3 + k), off(6) * k, off(7) * (0.3 + k)]);
      if (!away) return;
      for (let i = 0; i < (low ? 1 : 4); i++) debris.add(some('splint', 6, () => plankShape(rnd, 0.1 + 0.22 * rnd(), 0.02 + 0.02 * rnd(), 0.012, TORN, 1)), at((cut - 0.5) * len + off(0.2)), q, [dx * 3 * rnd() + off(2), 1.6 * rnd(), dz * 3 * rnd() + off(2)], spin(16));
      for (let i = 0; i < (low ? 2 : 5); i++) dust.put(...at((cut - 0.5) * len + off(0.3)), dx * 2.5 * rnd() + off(2), 1.4 * rnd(), dz * 2.5 * rnd() + off(2), 1.2, -(0.012 + 0.018 * rnd()), 1.2, floor);
      if (!low || rnd() < 0.5) dust.put(...at((cut - 0.5) * len), dx + off(0.8), 0.2, dz + off(0.8), 0.7 + 0.5 * rnd(), 0.4 + 0.3 * rnd(), 1.05, floor, 0, 0.4);
    },
    /** A window goes to pieces. */
    pane(p, h) {
      const a = p.axis === 'x', B = p.box;
      for (let i = 0; i < (low ? 12 : 32); i++) debris.add(some('glass', 9, () => shardShape(rnd, 0.05 + 0.11 * rnd(), 0.008, ['#cfe6f7', L.FLAT], ['#a9cbe6', L.FLAT], 1 + rnd() * 0.6, ['#e8f6ff', L.FLAT], 3 + (rnd() * 2 | 0))), [a ? B.x0 + rnd() * (B.x1 - B.x0) : p.x, B.y0 + rnd() * (B.y1 - B.y0), a ? p.z : B.z0 + rnd() * (B.z1 - B.z0)], turnY(a ? 0 : Math.PI / 2), [h.dx * 2.5 * rnd() + off(1), rnd() * 1.2, h.dz * 2.5 * rnd() + off(1)], spin(9), rnd() * 0.05);
      for (let i = 0; i < (low ? 1 : 3); i++) debris.add(some('bar', 3, () => plankShape(rnd, 0.35 + rnd() * 0.3, 0.045, 0.045, TRIM, 2)), [p.x, p.y, p.z], turnY(a ? 0 : Math.PI / 2), [h.dx * 1.8 + off(0.8), rnd(), h.dz * 1.8 + off(0.8)], spin(5));
      for (let i = 0; i < (low ? 8 : 22); i++) dust.put(p.x + off(0.9) * a, p.y + off(0.9), p.z + off(0.9) * !a, h.dx * 3 * rnd() + off(2), 1.4 * rnd(), h.dz * 3 * rnd() + off(2), 1.3, -(0.012 + 0.014 * rnd()), 1.9, p.storey * STOREY_H);
    },
    /** A hedge is torn out: leaves, twigs, earth. */
    leaves(p, h) {
      const B = p.box, at = () => [B.x0 + rnd() * (B.x1 - B.x0), B.y0 + rnd() * (B.y1 - B.y0), B.z0 + rnd() * (B.z1 - B.z0)], n = p.cells.length * (low ? 4 : 9);
      for (let i = 0; i < n; i++) { const q = at(); debris.add(some('sprig', low ? 4 : 9, () => { const g = new Geo(128, true); g.paint('#6b4a34', L.GRAIN); g.box(0, -0.012, 0, 0.3, 0.024, 0.024, 0); g.paint(pick(['#3f6b3a', '#5a8748', '#78a058']), L.LEAVES); g.ball(0.05, 0, 0, 0.13 + 0.06 * rnd(), 0.09, 0.12, 5, 3); return soupOf(g, [0.17, 0.08, 0.1]); }), q, turnY(rnd() * 6), push(h, ...q, 0.9), spin(7)); }
      for (let i = 0; i < n * 7; i++) { const q = at(); dust.put(...q, h.dx * 2.4 * rnd() + off(2.6), 2 * rnd(), h.dz * 2.4 * rnd() + off(2.6), 2, -(0.03 + 0.03 * rnd()), -0.9, B.y0, rnd() * 0.15); }
      for (let i = 0; i < p.cells.length * (low ? 1 : 2); i++) dust.put(...at(), h.dx + off(1), 0.2, h.dz + off(1), 1.2 + rnd(), 0.6 + rnd() * 0.4, 0.6, B.y0, 0, 0.4);
    },
    /** Grit from a heavy piece that lands. */
    thud(b, speed) { if (b.heavy < 0.35) return; const y = b.floorY + 0.03; for (let i = 0; i < (low ? 1 : 2); i++) dust.put(b.x + off(0.2), y + 0.1, b.z + off(0.2), off(1.4), 0.25, off(1.4), 0.7 + 0.5 * rnd(), 0.3 + 0.08 * Math.min(5, speed), 1, y, 0, 0.35); for (let i = 0; i < 3; i++) dust.put(b.x, y, b.z, off(2), 0.8 + rnd(), off(2), 0.6, -0.018, 0.9, y); },
  };
}
