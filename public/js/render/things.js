// Doors, windows, boards, rails and hedges as sets of parts, whole and broken. Everything stands at the origin: x along the wall, y up, z through it.
import * as THREE from '../../vendor/three.module.min.js';
import { CELL, GRID as N, STOREY_H, rng } from '../shared/constants.js';
import { U, V, F, hash } from '../shared/fracture.js';
import { Geo, STRIDE, rgb } from './world-geo.js';
import { HOUSE_PAINT, INNER_DOOR, DOOR_GLASS, PATIO_GLASS, DOORWAY, SHED, KNOB, METAL } from './world-look.js';
import { CHROME, roomStyle, around } from './props-kit.js';
import { HOME_MODELS } from './props-home.js';
import { YARD_MODELS, lampHue } from './props-yard.js';
import { SPOT_MODELS, SPOT_MOVERS } from './props-spots.js';
import { closedKit } from './open-boxes.js';
import { LAYER as L } from './world-textures.js';
import { railTop } from './world-structure.js';
import { splinters, holdsBeam, TRIM, TORN } from './wound.js';

/**
 * A Geo that remembers which triangles belong to which part, so that anything drawn into it can fly apart. parts = [[first index, end index, group]]:
 * whatever a model draws inside one g.at() is a group (a cushion, a book, a drawer) and stays together. rounds: groups that roll, with their radius.
 */
export class Parts extends Geo {
  constructor(capacity = 1024, simple = true) { super(capacity, simple); this.parts = []; this.depth = 0; this.nest = 0; this.base = 0; this.group = 0; this.groups = 0; this.rounds = new Map(); }
  at(...a) { const first = ++this.nest === this.base + 1; if (first) this.group = ++this.groups; super.at(...a); this.nest--; if (first) this.group = 0; return this; }
}
for (const name of ['box', 'skin', 'lathe', 'cyl', 'tube', 'ball', 'loft', 'foliage', 'leaf', 'quad', 'cap']) {
  const was = Geo.prototype[name]; if (!was) continue;
  Parts.prototype[name] = function (...a) { const i = this.ni; this.depth++; const r = was.apply(this, a); if (!--this.depth && this.ni > i) this.parts.push([i, this.ni, this.group]); return r; };
}
/** Runs fn in the frame of a door, window or rail piece: middle of its lower edge. */
export const local = (p, g, fn) => g.at((p.box.x0 + p.box.x1) / 2, p.box.y0, (p.box.z0 + p.box.z1) / 2, { ry: p.axis === 'x' ? 0 : -Math.PI / 2 }, fn);
const span = p => p.axis === 'x' ? p.box.x1 - p.box.x0 : p.box.z1 - p.box.z0;

/** Outside colours of this house, the same dice as in world-house.js. */
export const housePaint = level => HOUSE_PAINT[Math.floor(rng(level.seed ^ 0x51ed)() * HOUSE_PAINT.length)];
/** Does this door lead into a garden shed? As isShedDoor() in world-house.js. */
const ofShed = (level, d) => !d.storey && d.exterior && [-1, 1].some(s => level.rooms[level.roomId[Math.floor((d.x + (d.axis === 'z' ? s * 0.5 : 0)) / CELL) + Math.floor((d.z + (d.axis === 'x' ? s * 0.5 : 0)) / CELL) * N]]?.kind === 'shed');
/** Colour of a door leaf, as in world.js. */
export function doorColor(level, id) { const d = level.doors[id]; return !d?.exterior || d.storey ? INNER_DOOR : ofShed(level, d) ? SHED.door : housePaint(level).door; }
/** Which leaf a door has: false = six panels, true = the front door's, 'patio' = glazed, to a balcony or terrace. */
export const doorKind = d => !!d?.exterior && (d.storey ? 'patio' : true);
function patioLeaf(g, w) {
  const H = 2.17, x = w * 0.355, e = (x + w / 2) / 2, y0 = 0.26, y1 = H - 0.13; g.paint(INNER_DOOR);
  for (const s of [-1, 1]) g.box(s * e, 0.01, 0, w / 2 - x, H - 0.01, 0.05, 0); g.box(0, 0.01, 0, 2 * x, y0 - 0.01, 0.048, 0); g.box(0, y1, 0, 2 * x, H - y1, 0.048, 0);
  for (let i = 1; i < 3; i++) g.box(-x + 2 * x * i / 3, y0, 0, 0.022, y1 - y0, 0.04, 0); for (let i = 1; i < 5; i++) g.box(0, y0 + (y1 - y0) * i / 5, 0, 2 * x, 0.022, 0.04, 0);
  g.paint(PATIO_GLASS); for (const s of [-1, 1]) for (const k of [0, 1]) g.box(s * x / 2, y0 + (y1 - y0) * k / 2, 0, x, (y1 - y0) / 2, 0.012, 0);
  g.paint(KNOB); g.at(w / 2 - 0.08, 1, 0, () => { for (const s of [-1, 1]) g.box(-0.04, 0, s * 0.06, 0.12, 0.02, 0.02, 0); g.box(0, -0.012, 0, 0.024, 0.024, 0.12, 0); });
}
/** The six-panel leaf of house-parts.js as the boards a joiner makes it of, so that it breaks like a door. */
export function doorLeaf(g, w, exterior, color = INNER_DOOR) {
  if (exterior === 'patio') return patioLeaf(g, w);
  const H = 2.17, rows = [0.01, 0.2, 0.86, 1.04, 1.7, 1.82, H - 0.13, H], a = w * 0.075, b = w * 0.375, dent = rgb(color).map(v => v * 0.93); g.paint(color);
  for (const s of [-1, 1]) g.box(s * (b + w / 2) / 2, 0.01, 0, w / 2 - b, H - 0.01, 0.05, 0);                       // stiles, the post between the panels, rails
  g.box(0, 0.01, 0, 2 * a, H - 0.01, 0.048, 0); for (const k of [0, 2, 4, 6]) for (const s of [-1, 1]) g.box(s * (a + b) / 2, rows[k], 0, b - a, rows[k + 1] - rows[k], 0.048, 0);
  for (const k of [1, 3, 5]) for (const s of [-1, 1]) { g.paint(exterior && k === 5 ? DOOR_GLASS : dent); g.box(s * (a + b) / 2, rows[k], 0, b - a, rows[k + 1] - rows[k], 0.024, 0); }
  g.paint(KNOB); g.at(w / 2 - 0.09, 1, 0, () => { for (const s of [-1, 1]) g.ball(0, 0, s * 0.07, 0.033, 0.033, 0.028, 7); g.box(0, -0.012, 0, 0.024, 0.024, 0.12, 0); });
}
/** Frame of an opening of w x h, the same boards as in world-house.js, with a sill under a window. */
export function openingFrame(g, w, h, t, window, trim = window ? TRIM : DOORWAY) {
  g.paint(trim); const b = window ? 0.1 : 0.13, z0 = t / 2 + 0.015;
  for (const z of [-z0, z0]) {
    for (const s of [-1, 1]) g.box(s * (w / 2 + b / 2), window ? -0.02 : 0, z, b, h + 0.02, 0.06, 0, 'b');
    g.box(0, h, z, w + 0.26, window ? 0.09 : 0.12, 0.08, 0); if (window) g.box(0, -0.07, z * 1.1, w + 0.3, 0.075, 0.14, 0);
  }
  if (!window) g.box(0, -0.02, 0, w, 0.04, 0.5, 0, 'blr');
}
/** What stays of a door or window: as much of the frame as the wall still holds, torn halves of the leaf on the hinges, teeth of glass (into `glass`). */
export function openingRemains(g, glass, p, ruin, detail, { leaf = INNER_DOOR, trim } = {}) {
  const d = ruin.dead[p.host], host = ruin.pieces[p.host], C = host.cols, w = span(p), h = p.box.y1 - p.box.y0, t = p.t, window = p.kind === 'window', next = [-1, 1].map(e => { const i = (e < 0 ? host.cells[0] : host.cells.at(-1)) + e * (host.axis === 'x' ? 1 : N), id = ruin.pieces.at[i] ?? -1, q = ruin.pieces[id], post = ruin.frame.postAt[i] ?? -1; return r => (q?.kind === 'wall' ? !(ruin.dead[id][e < 0 ? q.cols - 1 : 0] >> r & 1) : post < 0 || !ruin.postGone[post]); }), held = (c, r) => (c < 0 ? next[0](r) : c >= C ? next[1](r) : !(d[c] >> r & 1)), b = window ? 0.1 : 0.13, z0 = t / 2 + 0.015; trim ??= window ? TRIM : DOORWAY;
  local(p, g, () => {
    const whole = [1, 1], far = !detail;
    [[p.c0 - 1, -1], [p.c1, 1]].forEach(([c, s], q) => {
      for (let r = p.r0; r < p.r1;) {
        if (!held(c, r)) { whole[q] = 0; r++; continue; }
        const r0 = r; while (r < p.r1 && held(c, r)) r++;
        const y = (r0 - p.r0) * V - (r0 > p.r0 ? 0.1 * hash(c, r0, p.id) / 255 : 0), y1 = (r - p.r0) * V + (r < p.r1 ? 0.1 * hash(c, r, p.id) / 255 : 0), x = s * (w / 2 + b / 2);
        for (const z of [-z0, z0]) { g.paint(trim); g.box(x, y, z, b, y1 - y, 0.06, 0, far ? 'bt' : r < p.r1 ? '' : 'b'); if (detail) { if (r < p.r1) splinters(g, x, y1, z, b, 0.05, 1, p.id + r + (z > 0 ? 9 : 0), detail > 1 ? 5 : 3); if (r0 > p.r0) splinters(g, x, y, z, b, 0.05, -1, p.id + r0, 3); } }
      }
    });
    let over = 0; for (let c = p.c0; c < p.c1; c++) if (held(c, p.r1)) over++;
    g.paint(trim);
    if (over * 2 > p.c1 - p.c0) for (const z of [-z0, z0]) g.box(0, h, z, w + 0.26, window ? 0.09 : 0.12, 0.08, 0, far ? 't' : '');
    else if (whole[0]) g.at(-w / 2 - 0.02, h - 0.03, z0, { rz: -1.05 }, () => { g.box(w * 0.3, 0, 0, w * 0.6, 0.11, 0.05, 0); if (detail) g.at(w * 0.6, 0.055, 0, { rz: -Math.PI / 2 }, () => splinters(g, 0, 0, 0, 0.11, 0.05, 1, p.id, 3)); });        // the board over it hangs down on one side
    if (window) {
      let sill = 0; for (let c = p.c0; c < p.c1; c++) if (held(c, p.r0 - 1)) sill++;
      if (sill * 2 > p.c1 - p.c0) { g.paint(trim); for (const z of [-z0, z0]) g.box(0, -0.07, z * 1.1, w + 0.3, 0.075, 0.14, 0, far ? 'b' : ''); }
      if (whole[0] && whole[1] && over && sill && glass) local(p, glass, () => teeth(glass, w, h, p.id));
      if (detail && over && (whole[0] || whole[1])) {                                     // what is left of the raised sash hangs askew in its groove
        const e = whole[0] ? 1 : -1, tilt = 0.2 + 0.25 * hash(p.id, 3, 5) / 255, n = w * (0.45 + 0.3 * hash(p.id, 4, 5) / 255); g.at(-e * (w / 2 - 0.02), h - 0.48, 0.05, { rz: -e * tilt }, () => { g.paint(trim); g.box(e * n / 2, 0, 0, n, 0.055, 0.05, 0); g.box(e * 0.025, 0.055, 0, 0.05, 0.36, 0.05, 0); if (n > 0.5) g.box(e * n * 0.62, 0.055, 0, 0.022, 0.12 + 0.2 * hash(p.id, 6, 5) / 255, 0.028, 0); g.at(e * n, 0.027, 0, { rz: -e * Math.PI / 2 }, () => splinters(g, 0, 0, 0, 0.055, 0.05, 1, p.id, 3)); });
      }
    } else {
      let floor = 0; for (let c = p.c0; c < p.c1; c++) if (holdsBeam(ruin, host, c, 0)) floor++; if (floor * 2 > p.c1 - p.c0) { g.paint(trim); g.box(0, -0.02, 0, w, 0.04, 0.5, 0, 'blr'); } if (!whole[0]) return;
      const r = rng(p.id), low = 0.46 + 0.35 * r(), top = 1.36 + 0.3 * r();      // two torn pieces of the leaf, still on their hinges
      g.at(-w / 2 + 0.02, 0, 0, { ry: (r() - 0.5) * 0.9 }, () => { for (const [y0, y1, wide, up] of [[0.02, low, 0.3 + 0.18 * r(), 1], [top, h - 0.03, 0.26 + 0.3 * r(), -1]]) torn(g, y0, y1, wide, up, leaf, detail, r); });
    }
  });
}
/** A piece of a door leaf from the hinge (x = 0) to a jagged break: polygon in the plane, both faces, raw wood along the break. */
function torn(g, y0, y1, wide, up, color, detail, r) {
  const n = detail > 1 ? 6 : detail ? 4 : 2, edge = [], T = 0.027, base = up > 0 ? y0 : y1, end = up > 0 ? y1 : y0;
  for (let i = 0; i <= n; i++) { const k = i / n; edge.push([wide * (0.15 + 0.85 * k ** 0.7) * (i ? 1 : 0), end + (base - end) * k ** 2.2 * 0.98 - up * (i & 1 ? 0.05 + 0.12 * r() : 0)]); }      // from the hinge along the break to the far lower (or upper) corner
  const pts = [[0, base], ...edge.slice().reverse()]; if (up < 0) pts.reverse();
  for (const s of [1, -1]) { g.paint(color); const c = g.vert(wide * 0.18, (base * 2 + end) / 3, s * T, 0, 0, s, 0, 0), i0 = g.n; for (const [x, y] of pts) g.vert(x, y, s * T, 0, 0, s, x, y); for (let i = 0; i < pts.length; i++) { const a = i0 + i, b = i0 + (i + 1) % pts.length; s > 0 ? g.tri(c, a, b) : g.tri(c, b, a); } }
  g.paint(TORN, L.GRAIN); if (detail) for (let i = 0; i < pts.length; i++) { const [a, b] = pts[i], [c, d] = pts[(i + 1) % pts.length]; if (!a && !c) continue; g.quad([a, b, T], [a, b, -T], [c, d, -T], [c, d, T]); }
  }
/** Jagged teeth of glass left in the frame, both sides. */
function teeth(g, w, h, seed) {
  const r = rng(seed), per = 2 * (w + h), at = s => { s = (s + per) % per; return s < w ? [s - w / 2, 0.03] : s < w + h ? [w / 2 - 0.05, s - w] : s < 2 * w + h ? [w / 2 - (s - w - h), h - 0.05] : [-w / 2 + 0.05, h - (s - 2 * w - h)]; };
  g.paint('#cfe8ff'); for (let s = 0; s < per;) {
    const l = 0.12 + r() * 0.3, a = at(s), b = at(Math.min(per, s + l)), t = at(s + l * (0.2 + 0.6 * r())), k = 0.12 + 0.42 * r() ** 2; s += l; if (r() < 0.2) continue;
    const m = [t[0] * (1 - k), h / 2 + (t[1] - h / 2) * (1 - k)]; g.quad([...a, 0], [...b, 0], [...m, 0.004], [...m, 0.004]); g.quad([...b, 0], [...a, 0], [...m, -0.004], [...m, -0.004]);
  }
}


/** Banister of a rail piece, whole; the same look serves the test page and what flies off. */
export function railParts(g, p, top = TRIM) {
  const len = span(p); local(p, g, () => { g.paint(top, L.GRAIN); for (let x = -len / 2; x < len / 2 - 0.01; x += 1.1) { const w = Math.min(1.1, len / 2 - x); g.box(x + w / 2, 0.84, 0, w, 0.06, 0.07, 0); } g.paint(TRIM); for (let t = 0.125; t < len; t += 0.25) g.box(t - len / 2, 0, 0, 0.035, 0.84, 0.035, 0); });
}
/** Stumps of balusters where there is still a floor to stand on, a torn end of the handrail. */
export function railRemains(g, p, ruin, detail, color = TRIM) {
  const len = span(p), M = 160, a = p.axis === 'x', r = rng(p.id + 9);
  const floor = t => !p.storey || ruin.floor[Math.floor((a ? p.box.x0 + t : p.x) / F) + Math.floor((a ? p.z : p.box.z0 + t) / F) * M + p.storey * M * M] > 0;
  local(p, g, () => { for (let t = 0.125; t < len; t += 0.25) { const h = 0.05 + 0.5 * r() ** 3, tilt = (r() - 0.5) * 0.7; if (r() < (detail ? 0.3 : 0.7) || !floor(t)) continue; g.at(t - len / 2, 0, 0, { rx: tilt, rz: (r() - 0.5) * 0.4 }, () => { g.paint(color); g.box(0, 0, 0, 0.035, h, 0.035, 0, 'b'); if (detail) splinters(g, 0, h, 0, 0.035, 0.035, 1, p.id + (t * 8 | 0), 2); }); } });
}
/** Torn stems and a carpet of leaves where the hedge grew. */
export function hedgeRemains(g, p, detail) {
  const r = rng(p.id), { x0, x1, z0, z1, y0 } = p.box, n = p.cells.length * (detail > 1 ? 5 : detail ? 3 : 2);
  for (let i = 0; i < n; i++) {
    const h = 0.12 + 0.4 * r() ** 2, x = x0 + 0.08 + r() * (x1 - x0 - 0.16), z = z0 + 0.1 + r() * (z1 - z0 - 0.2);
    g.at(x, y0, z, { rx: (r() - 0.5) * 0.8, rz: (r() - 0.5) * 0.8 }, () => { g.paint('#5a4636', L.GRAIN); g.cyl(0, 0, 0, 0.014, 0.024, h, 4); if (detail) splinters(g, 0, h, 0, 0.03, 0.03, 1, i + p.id, 2); if (detail && r() < 0.5) { g.paint('#5a8748', L.LEAVES); g.ball(0.03, h * 0.8, 0, 0.09, 0.07, 0.09, 5, 3); } });
  }
  g.paint('#3f6b3a', L.LEAVES); for (let i = 0; i < p.cells.length * 3; i++) { const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), a = r() * 6.28, e = 0.14 + 0.18 * r(), q = [0, 1, 2, 3].map(k => [x + Math.cos(a - k * 1.57) * e * (0.6 + 0.6 * r()), y0 + 0.012 + 0.02 * (i % 3), z + Math.sin(a - k * 1.57) * e * (0.6 + 0.6 * r())]); g.quad(...q); }
}
// ---- furniture ----------------------------------------------------------------------------------------------------
const MODELS = { ...SPOT_MODELS, ...HOME_MODELS, ...YARD_MODELS }, WOOD = '#d8b98c';
/** What one sees where a thing has snapped: [colour of the inside, splinters?]. */
const INNARDS = { sofa: ['#e8dcbc'], armchair: ['#e8dcbc'], fridge: ['#c9d2d6'], bathtub: ['#c4c2bc'], toilet: ['#e6e3dc'], sink: ['#e6e3dc'], stove: ['#4a4c50'], tv: ['#2b2d31'], bin: ['#6d7276'], laundry: ['#b98a55'], rock: ['#a9a59d'], car: ['#5c5f64'], lamp: ['#4a4c50'], crate: ['#b98f5e'], plant: ['#6e4a38'], washer: ['#c4cacd'] };
export const innards = type => ({ inside: INNARDS[type]?.[0] ?? WOOD, wood: !INNARDS[type] });
const swirl = (g, r, h, turns) => { const p = [], n = turns * (g.simple ? 5 : 8); for (let i = 0; i <= n; i++) { const a = i / n * turns * 6.283; p.push([Math.cos(a) * r, h * i / n, Math.sin(a) * r]); } g.paint(CHROME); g.tube(p, 0.011, 3); };
/** What comes to light when a thing breaks: springs, supper, somebody's coins. In the frame of the model. */
const HIDDEN = {
  sofa(g) { for (const x of g.simple ? [-0.4, 0.4] : [-0.6, -0.2, 0.2, 0.6]) g.at(x, 0.24, -0.1, () => swirl(g, 0.07, 0.17, 3)); for (const x of [-0.5, 0.15, 0.6]) g.at(x, 0.3, 0.1, { rz: x }, () => { g.paint('#fff6dc', L.FABRIC); g.ball(0, 0, 0, 0.1, 0.06, 0.09, 6); g.ball(0.07, 0.02, 0.03, 0.06, 0.05, 0.06, 5); }); },
  armchair(g) { for (const x of [-0.15, 0.15]) g.at(x, 0.24, -0.1, () => swirl(g, 0.07, 0.17, 3)); },
  bed(g) { for (const x of g.simple ? [-0.35, 0.3] : [-0.45, -0.15, 0.2, 0.5]) for (const z of g.simple ? [-0.2] : [-0.5, 0.2]) g.at(x, 0.3, z, () => swirl(g, 0.07, 0.17, 3)); for (const [x, z] of [[-0.4, 0.3], [0.35, -0.4]]) g.at(x, 0.36, z, { ry: x }, () => { g.paint('#ffffff', L.FABRIC); g.ball(0, 0, 0, 0.11, 0.06, 0.09, 6); g.ball(0.08, 0.02, 0.03, 0.07, 0.05, 0.06, 5); }); },
  fridge(g) {
    g.at(-0.15, 0.6, -0.1, () => { g.paint('#f2f0ea'); g.box(0, 0, 0, 0.1, 0.17, 0.1, 0); g.paint('#4a6f96'); g.box(0, 0.17, 0, 0.1, 0.05, 0.05, 0); g.box(0, 0.05, -0.052, 0.1, 0.06, 0.004, 0, 'k'); });      // milk
    g.at(0.2, 1.05, -0.05, () => { g.paint('#d9b23c'); g.tube([[-0.12, 0.05, 0], [-0.05, 0, 0], [0.05, 0, 0], [0.13, 0.07, 0]], [0.012, 0.034, 0.034, 0.012], 6); });
    g.at(0.1, 0.7, 0, () => { g.paint('#b5362b'); g.ball(0, 0, 0, 0.075, 0.07, 0.075, 7); }); g.at(-0.2, 1.4, 0, () => { g.paint('#5f8f48'); g.ball(0, 0, 0, 0.09, 0.08, 0.09, 7); });
    g.at(0.05, 1.35, 0.1, () => { g.paint('#e3bd62'); g.box(0, 0, 0, 0.2, 0.08, 0.1, 0); });      // cheese
  },
  tv(g) { g.at(0.1, 0.8, 0, () => { g.paint('#3f6b4c'); g.box(0, 0, 0, 0.34, 0.24, 0.012, 0); g.paint(METAL.steel); for (const x of [-0.1, 0, 0.09]) g.box(x, 0.06 + x, -0.012, 0.05, 0.05, 0.02, 0, 'k'); }); g.at(-0.3, 0.7, 0, () => swirl(g, 0.05, 0.1, 2)); },
  washer(g) { for (const [x, y, z, q] of [[0.3, 0.4, 0, '#5f7c9c'], [0.45, 0.35, 0.1, '#f4f1ea'], [-0.3, 0.45, 0, '#c99a94'], [-0.42, 0.35, -0.1, '#c89a44']]) g.at(x, y, z, () => { g.paint(q, L.FABRIC); g.ball(0, 0, 0, 0.12, 0.06, 0.1, 6); }); g.at(0.36, 0.6, 0.1, () => swirl(g, 0.06, 0.16, 3)); },
  dresser(g) { for (const [x, y, q] of [[-0.4, 0.75, '#f4f1ea'], [0.3, 0.72, '#5f7c9c'], [-0.3, 0.45, '#c89a44'], [0.4, 0.42, '#c99a94'], [0, 0.18, '#8fa287']]) g.at(x, y, 0, { ry: x }, () => { g.paint(q, L.FABRIC); g.box(0, 0, 0, 0.28, 0.06, 0.22, 0.018); }); },
  nightstand(g) { g.at(0, 0.4, 0, { ry: 0.4 }, () => { g.paint('#7a3530'); g.box(0, 0, 0, 0.16, 0.035, 0.12, 0); }); },
  stove(g) { g.at(0, 0.3, 0, () => { g.paint('#e8a457'); g.ball(0, 0, 0, 0.2, 0.08, 0.11, 8); }); g.at(0.2, 0.6, 0, () => swirl(g, 0.06, 0.05, 2)); },
};
const quarter = new THREE.Matrix4(), dummy = new THREE.Object3D();
/**
 * A piece of furniture exactly as props.js puts it into the world (same dice), with everything that moves on it. whole = false: also what is
 * hidden inside, for the moment in which it breaks.
 */
export function furniture(level, p, g, whole = true) {
  const q = level.props[p.prop], storey = q.storey ?? 0, model = MODELS[q.type]; if (!model) return false;
  const rnd = rng(level.seed * 31 + q.id * 977 + 5), space = level.roomId[Math.floor(q.x / CELL) + Math.floor(q.z / CELL) * N + storey * N * N] ?? -1, room = level.rooms[space]?.kind, style = roomStyle(level, space), rest = [], none = () => {};
  const base = new THREE.Matrix4().makeRotationY(q.rot * Math.PI / 2).setPosition(q.x, q.y ?? storey * STOREY_H, q.z), was = g.m, put = (m, fn) => { g.m = base.clone().multiply(m); fn(); g.m = was; };
  put(quarter, () => model(g, { rnd, room, style, glow: g, halo: none, outdoor: !room, hue: lampHue(q.id), ...around(level, q), ...closedKit(g) }));
  (SPOT_MOVERS[q.type] ?? []).forEach((part, i) => {
    dummy.position.set(...part.at); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); part.pose(dummy, 0, 0); dummy.scale.x *= part.wide?.(style) ?? 1; dummy.updateMatrix(); rest[i] = dummy.matrix.clone();
    const c = rgb(part.tint(rnd, style)), from = g.n; put(rest[i], () => part.build(g)); for (let k = from; k < g.n; k++) for (let j = 0; j < 3; j++) g.v[k * STRIDE + 6 + j] *= c[j];
  });
  if (!whole) put(quarter, () => HIDDEN[q.type]?.(g));
  if (!whole && q.spot >= 0) put(quarter, () => { g.at(0.2, 0.2, 0, () => { g.paint('#c3cf55'); g.ball(0, 0, 0, 0.07, 0.07, 0.07, 8); }); g.rounds?.set(g.groups, 0.07); });          // a tennis ball somebody has looked for
  return true;
}
/** Anything without a model of its own, w x d x h: a cabinet of boards that breaks like one. */
export function cabinet(g, w, d, h, color = '#a9793f') {
  g.paint(color); for (const s of [-1, 1]) g.box(s * (w / 2 - 0.03), 0, 0, 0.05, h - 0.04, d - 0.04, 0); g.box(0, 0.02, d / 2 - 0.04, w - 0.1, h - 0.08, 0.02, 0); g.box(0, h - 0.05, 0, w, 0.05, d, 0); g.box(0, 0.05, 0, w - 0.1, 0.03, d - 0.08, 0); if (h > 0.7) g.box(0, h * 0.5, 0, w - 0.1, 0.03, d - 0.08, 0);
  g.paint('#8f6636'); for (const s of w > 0.7 ? [-1, 1] : [0]) g.box(s * w * 0.24, 0.08, -d / 2 + 0.03, w * (w > 0.7 ? 0.46 : 0.9), h - 0.16, 0.025, 0);
}
/** An unbroken door, prop or rail in world coordinates. whole = false: with what is hidden inside it. */
export function drawThing(level, pieces, p, g, whole = true) {
  if (g.parts) g.base = p.kind === 'prop' ? 0 : 1;
  if (p.kind === 'door') local(p, g, () => doorLeaf(g, span(p) - 0.1, doorKind(level.doors[p.door]), doorColor(level, p.door)));
  else if (p.kind === 'rail') railParts(g, p, railTop(level.rails[p.rail]?.kind));
  else if (!furniture(level, p, g, whole)) { const q = level.props[p.prop], b = p.box, turn = (q.rot ?? 0) & 1, w = b.x1 - b.x0, d = b.z1 - b.z0; g.at((b.x0 + b.x1) / 2, b.y0, (b.z0 + b.z1) / 2, { ry: (q.rot ?? 0) * Math.PI / 2 }, () => cabinet(g, turn ? d : w, turn ? w : d, b.y1 - b.y0)); if (g.parts) g.parts.forEach(q => { q[2] = 0; }); }
  return true;
}
