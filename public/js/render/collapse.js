// A bay that gives way: the cracks before it falls, the floor that turns about its best edge, tears into plates and stops where the rules have put them
// (restOf), the walls that go with it as whole panels, and the dust. How it hangs through before is the business of sag.js, single pieces that fly are
// that of burst.js. Every path is a formula of time: whoever comes later sees the same rubble as those who were there.
import * as THREE from '../../vendor/three.module.min.js';
import { CELL, GRID as N, STOREY_H, SLAB_H, WALL_H, STRUCT, rng } from '../shared/constants.js';
import { U, V, F, WALL_ROWS, hash } from '../shared/fracture.js';
import { restOf } from '../shared/structure.js';
import { STRIDE, Geo, rgb } from './world-geo.js';
import { LAYER as L } from './world-textures.js';
import { bandsOf, flake, PLASTER, STUD, BATT, SHEATHING, JOIST, TORN, splinters } from './wound.js';
import { split } from './contour.js';
import { plankShape } from './debris.js';
import { sideOf } from './sag.js';

const A = N * N, M = 2 * N, TAG = STRIDE - 1, D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const G = 11.5, TURN = 35 * Math.PI / 180, BOUNCE = 0.06, REST = 0.24;        // m/s2 like bodies; how far a bay turns before it is in pieces; last hop, seconds
export const LIMITS = { low: { plates: 7200, panels: 8, crumbs: 5, cracks: 2600 }, high: { plates: 26000, panels: 12, crumbs: 26, cracks: 9000 } };
const PANEL = 12, WIDE = 9, STAY = 4, SINK = 1.2;                             // units a group of wall needs to fall as one, columns per panel, seconds
const LATH = '#b98d5e', h1 = (a, b, c) => hash(a, b, c) / 255, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, k) => a + (b - a) * k;

// ---- quaternions, only what is needed: [x, y, z, w] --------------------------------------------------------------------
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const about = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
const blend = (a, b, k) => { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = a.map((v, i) => v * (1 - k) + b[i] * s * k), l = Math.hypot(...q); return q.map(v => v / l); };
const turned = (q, x, y, z) => { const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x); return [x + q[3] * tx + q[1] * tz - q[2] * ty, y + q[3] * ty + q[2] * tx - q[0] * tz, z + q[3] * tz + q[0] * ty - q[1] * tx]; };

/** Triangles that move as rigid parts, in one buffer and one draw call. Those at rest cost nothing. */
class Parts {
  constructor(material, capacity, shadow) {
    this.data = new Float32Array(capacity * 3 * STRIDE); this.capacity = capacity; this.free = [[0, capacity]]; this.top = 0;
    const g = this.geometry = new THREE.BufferGeometry(), buf = this.buf = new THREE.InterleavedBuffer(this.data, STRIDE); buf.setUsage(THREE.DynamicDrawUsage);
    for (const [n, s, o] of [['position', 3, 0], ['normal', 3, 3], ['color', 3, 6], ['aSurf', 4, 9], ['aTag', 1, TAG]]) g.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, s, o));
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.castShadow = this.mesh.receiveShadow = shadow; this.mesh.visible = false; g.setDrawRange(0, 0); this.used = 0;
  }
  take(geo) {
    const n = geo.ni / 3, f = this.free.find(f => f[1] - f[0] >= n); if (!f || !n) return null; const at = f[0]; f[0] += n; if (f[0] === f[1]) this.free.splice(this.free.indexOf(f), 1);
    const soup = new Float32Array(n * 3 * STRIDE); for (let i = 0; i < n * 3; i++) { const o = geo.idx[i] * STRIDE; soup.set(geo.v.subarray(o, o + STRIDE), i * STRIDE); }
    this.data.set(soup, at * 3 * STRIDE); this.top = Math.max(this.top, at + n); this.used += n; this.show(); return { at, n, soup };
  }
  give(p) { this.data.fill(0, p.at * 3 * STRIDE, (p.at + p.n) * 3 * STRIDE); this.touch(p); this.free.push([p.at, p.at + p.n]); this.free.sort((a, b) => a[0] - b[0]); for (let i = this.free.length - 1; i; i--) if (this.free[i - 1][1] === this.free[i][0]) { this.free[i - 1][1] = this.free[i][1]; this.free.splice(i, 1); } const last = this.free.at(-1); this.top = last && last[1] === this.capacity ? last[0] : this.capacity; this.used -= p.n; this.show(); }
  show() { this.geometry.setDrawRange(0, this.top * 3); this.mesh.visible = this.top > 0; }
  touch(p) { if (this.buf.updateRanges.length > 50) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.data.length); } else this.buf.addUpdateRange(p.at * 3 * STRIDE, p.n * 3 * STRIDE); this.buf.needsUpdate = true; }
  /** Place and turn; every corner is lit by the storey it is in. least = height below which nothing reaches: rubble lies half sunk in the floor, and on an upper floor it must not come out of the ceiling under it. */
  put(p, q, x, y, z, storeyTag, least = -99) {
    const { data } = this, { soup } = p, [a, b, c, d] = q, m0 = 1 - 2 * (b * b + c * c), m1 = 2 * (a * b - c * d), m2 = 2 * (a * c + b * d), m3 = 2 * (a * b + c * d), m4 = 1 - 2 * (a * a + c * c), m5 = 2 * (b * c - a * d), m6 = 2 * (a * c - b * d), m7 = 2 * (b * c + a * d), m8 = 1 - 2 * (a * a + b * b);
    for (let i = 0, o = p.at * 3 * STRIDE; i < soup.length; i += STRIDE, o += STRIDE) {
      const u = soup[i], v = soup[i + 1], w = soup[i + 2], r = soup[i + 3], s = soup[i + 4], t = soup[i + 5], Y = Math.max(least, m3 * u + m4 * v + m5 * w + y);
      data[o] = m0 * u + m1 * v + m2 * w + x; data[o + 1] = Y; data[o + 2] = m6 * u + m7 * v + m8 * w + z; data[o + 3] = m0 * r + m1 * s + m2 * t; data[o + 4] = m3 * r + m4 * s + m5 * t; data[o + 5] = m6 * r + m7 * s + m8 * t; data[o + TAG] = storeyTag(Y);
    }
    this.touch(p);
  }
  clear() { this.data.fill(0, 0, this.top * 3 * STRIDE); this.buf.clearUpdateRanges(); this.buf.needsUpdate = true; this.free = [[0, this.capacity]]; this.top = this.used = 0; this.show(); }
}

/**
 * opts: level, ruin, mats, sag, wreck (for bursts, dust and to know when its picture of the hole is there), paintOf(piece, cell), quality, storeyTag(storey)
 */
export function createCollapse({ level, ruin: start, mats, sag, wreck, paintOf, quality = 'high', storeyTag = () => 0 }) {
  const low = quality === 'low', LIM = LIMITS[low ? 'low' : 'high'], K = level.storeys, { bays } = sag, { pieces } = start, group = new THREE.Group(); group.name = 'collapse';
  const parts = new Parts(mats.surface, LIM.plates, !low), cracks = new THREE.Mesh(new THREE.BufferGeometry(), mats.cracks ?? mats.surface); parts.mesh.name = 'plates'; cracks.name = 'cracks'; cracks.visible = false; cracks.matrixAutoUpdate = false; cracks.receiveShadow = !low; group.add(parts.mesh, cracks);
  const hairs = new THREE.LineSegments(new THREE.BufferGeometry(), cracks.material); hairs.name = 'hairs'; hairs.matrixAutoUpdate = false; hairs.receiveShadow = !low; cracks.add(hairs); let strokes = [];      // a line one pixel wide inside every crack, between corners of its own: seen from afar a crack thinner than a pixel would be dotted
  const tagAt = y => storeyTag(clamp(Math.floor((y + 0.06) / STOREY_H), 0, K)), scratch = new Geo(512, true), drawnCracks = new Geo(1024, true), slabAt = new Map(), beamSide = new Map();
  for (const p of pieces) if (p.kind === 'slab') for (const c of p.cells) slabAt.set(c % A + p.storey * A, p);
  let ruin = start, floor = start.floor.slice(), clock = 0, stale = false, drawnAt = -9, drawnOf = 0, fellAt = -9; const plates = new Map(), panels = [], waiting = [], count = { groups: 0, panels: 0, left: 0 };
  const slabsOf = b => [...new Set(b.cells.map(c => slabAt.get(c)?.id).filter(v => v !== undefined))];
  const middle = b => { let x = 0, z = 0; for (const c of b.cells) { x += c % N; z += (c % A) / N | 0; } return [(x / b.n + 0.5) * CELL, (z / b.n + 0.5) * CELL]; };
  const floorAt = (x, y, z) => { const i = Math.floor(x / F) + Math.floor(z / F) * M; for (let k = Math.min(K, Math.floor(y / STOREY_H + 0.12)); k > 0; k--) if (ruin.floor[i + k * M * M]) return k * STOREY_H; return 0; };

  // ---- plates ------------------------------------------------------------------------------------------------------------
  /** One half of a plate, its joint at z = 0 (or x = 0) and its top at y = 0, running towards +side. Torn all round, joists under it. */
  function half(g, w, d, along, side, look, id) {
    const [u0, u1] = along ? [-w / 2, w / 2] : side < 0 ? [-w / 2, 0] : [0, w / 2], [v0, v1] = along ? (side < 0 ? [-d / 2, 0] : [0, d / 2]) : [-d / 2, d / 2], step = low ? 1.05 : 0.42, ring = [], joint = (x, z) => (along ? Math.abs(z) : Math.abs(x)) < 1e-6;
    const run = (ax, az, bx, bz) => { const l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / step)), nx = (bz - az) / l, nz = -(bx - ax) / l; for (let i = 0; i < n; i++) { const t = i / n, x = lerp(ax, bx, t), z = lerp(az, bz, t), at = joint(x, z), k = (h1(ring.length, id, side + 5) - (at ? 0.5 : 0.18)) * (low ? 0.17 : 0.15), along_ = i ? (h1(ring.length, id, side + 9) - 0.5) * 0.3 * l / n : 0; ring.push([x - nx * k + (bx - ax) / l * along_, z - nz * k + (bz - az) / l * along_]); } };
    run(u0, v0, u1, v0); run(u1, v0, u1, v1); run(u1, v1, u0, v1); run(u0, v1, u0, v0);      // clockwise seen from above
    const cx = (u0 + u1) / 2, cz = (v0 + v1) / 2, fan = (y, up, uv) => { const c = g.vert(cx, y, cz, 0, up, 0, ...uv(cx, cz)), i = ring.map(([x, z]) => g.vert(x, y, z, 0, up, 0, ...uv(x, z))); for (let k = 0; k < i.length; k++) { const a = i[k], b = i[(k + 1) % i.length]; up > 0 ? g.tri(c, b, a) : g.tri(c, a, b); } };
    g.paint(look[1].color, look[1].layer); fan(0, 1, (x, z) => [look.x + x, -look.z - z]);
    g.paint(look[0].color, look[0].layer); fan(-SLAB_H, -1, (x, z) => [look.x + x, look.z + z]);
    const rim = (y0, y1, color, layer, k) => { g.paint(color, layer); for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; g.quad([bx, y1, bz], [ax, y1, az], [ax * k, y0, az * k], [bx * k, y0, bz * k]); } };
    if (low) rim(-SLAB_H, 0, JOIST, L.GRAIN, 1); else { rim(-0.045, 0, TORN, L.GRAIN, 1); rim(-SLAB_H, -SLAB_H + 0.03, PLASTER, L.PLASTER, 1); }
    // joists run along z; they have broken somewhere else than the boards
    const n = low ? 1 : Math.max(1, Math.round((u1 - u0) / 0.5)); for (let i = 0; i < n; i++) {
      const x = u0 + (i + 0.5) / n * (u1 - u0), e = q => (low ? 0.24 : 0.36) * h1(i, id + q, side + 31) - 0.06, z0 = v0 - e(1), z1 = v1 + e(2); g.paint(JOIST, L.GRAIN); g.box(x, -SLAB_H + 0.03, (z0 + z1) / 2, 0.09, SLAB_H - 0.075, z1 - z0, 0, low ? 'tb' : '');
      if (!low) for (const [z, s] of [[z0, -1], [z1, 1]]) g.at(x, -SLAB_H / 2, z, { rx: s * Math.PI / 2 }, () => splinters(g, 0, 0, 0, 0.09, SLAB_H - 0.09, 1, id * 7 + i, 4));
    }
  }
  /** The edge that holds best: { x, z, n: [away from it], len }, or null: nothing holds and all of it drops flat. */
  function hingeOf(b) {
    const [x0, z0, x1, z1] = b.rect, sum = [0, 0, 0, 0], o = b.storey * A;       // left, right, front, back
    for (const c of b.cells) for (const [i, [dx, dz]] of [[0, [-1, 0]], [1, [1, 0]], [2, [0, -1]], [3, [0, 1]]]) { const e = c % A + dx + dz * N; if (sag.frame.bayAt[e + o] < 0 && ruin.floor0[(e % N) * 2 + (e / N | 0) * 2 * M + b.storey * M * M]) sum[i] += ruin.bearing(b.storey, e) / (i < 2 ? z1 - z0 : x1 - x0); }
    const i = sum.indexOf(Math.max(...sum)); if (sum[i] < 0.5) return null;
    return [{ x: x0 * CELL, n: [1, 0], len: (x1 - x0) * CELL }, { x: x1 * CELL, n: [-1, 0], len: (x1 - x0) * CELL }, { z: z0 * CELL, n: [0, 1], len: (z1 - z0) * CELL }, { z: z1 * CELL, n: [0, -1], len: (z1 - z0) * CELL }][i];
  }
  /** Makes the plates of a bay. was = floor units before it fell. */
  function tear(b, was) {
    const list = [], hinge = hingeOf(b), top = b.storey * STOREY_H;
    b.plates.forEach((q, i) => {
      const w = (q.x1 - q.x0) * CELL, d = (q.z1 - q.z0) * CELL, x = (q.x0 + q.x1) / 2 * CELL, z = (q.z0 + q.z1) / 2 * CELL, along = d >= w, id = b.id * 32 + i, kinds = new Map(), own = new Set(b.cells);
      for (let cz = q.z0; cz < q.z1; cz++) for (let cx = q.x0; cx < q.x1; cx++) if (own.has(cx + cz * N + b.storey * A)) { const p = slabAt.get(cx + cz * N + b.storey * A); if (!p) continue; const { sides } = paintOf(p, cx + cz * N), key = `${sides[1].color}${sides[1].layer}`; const e = kinds.get(key) ?? { n: 0, sides }; e.n++; kinds.set(key, e); }
      const best = [...kinds.values()].sort((a, b) => b.n - a.n)[0]; if (!best) return; const look = Object.assign([...best.sides], { x, z }), halves = [];
      for (const side of [-1, 1]) {
        let had = 0, built = 0, all = 0; for (let uz = q.z0 * 2; uz < q.z1 * 2; uz++) for (let ux = q.x0 * 2; ux < q.x1 * 2; ux++) { const v = along ? (uz + 0.5) * F - z : (ux + 0.5) * F - x; if (v * side < 0) continue; all++; const c = (ux >> 1) + (uz >> 1) * N + b.storey * A; if (!own.has(c)) continue; const e = ux + uz * M + b.storey * M * M; if (ruin.floor0[e]) built++; if (was[e]) had++; }
        if (built * 2 < all) continue; scratch.n = scratch.ni = 0; half(scratch, w, d, along, side, look, id); const part = parts.take(scratch); if (part) halves.push({ part, side, late: had * 2 < all });          // late: the slam has torn it to pieces before, they lie here in the end
      }
      if (halves.length) list.push({ b, i, id, x, z, w, d, look, along, halves, hinge, dist: hinge ? Math.abs((x - (hinge.x ?? x)) * hinge.n[0] + (z - (hinge.z ?? z)) * hinge.n[1]) : 0, from: top, t: 0, done: false, rest: null, moves: false });
    });
    return list;
  }
  const lying = r => ({ x: r.x, y: r.level * STOREY_H + r.top, z: r.z, q: mul(about(0, 1, 0, r.yaw), about(1, 0, 0, r.tilt)), level: r.level, fold: r.top > 0.18 ? 0.15 : 0.09 });
  /** Where a plate is t seconds after its bay has let go. */
  function poseOf(p, t) {
    const { rest: r, hinge: h } = p; if (p.old) {                                 // the floor under it has gone as well
      const o = p.old, land = Math.sqrt(2 * Math.max(0.01, o.y - r.y) / G); if (t < land) { const k = t / land; return { x: lerp(o.x, r.x, k), y: o.y - G / 2 * t * t, z: lerp(o.z, r.z, k), q: blend(o.q, r.q, k), fold: o.fold }; } return settle(p, t - land);
    }
    const len = h?.len ?? 1, spin = 0.75 * G / len, stop = Math.sqrt(TURN / spin), go = h ? 0.1 + 0.22 * (1 - Math.min(1, p.dist / len)) + 0.05 * h1(p.id, 3, 7) : 0.12 * h1(p.id, 3, 7), turn = s => (h ? Math.min(TURN, spin * s * s) : 0), a = turn(Math.min(t, go)), s = Math.min(t, go), w = h && s < stop ? 2 * spin * s : 0;
    const X = h ? p.x - h.n[0] * p.dist * (1 - Math.cos(a)) : p.x, Z = h ? p.z - h.n[1] * p.dist * (1 - Math.cos(a)) : p.z, Y = p.from - (h ? p.dist * Math.sin(a) : 0), q = h ? about(h.n[1], 0, -h.n[0], a) : [0, 0, 0, 1]; if (t <= go) return { x: X, y: Y, z: Z, q, fold: 0 };
    const v = h ? p.dist * Math.cos(a) * w : 0, land = (-v + Math.sqrt(v * v + 2 * G * Math.max(0.01, Y - r.y))) / G, f = t - go; if (f >= land) return settle(p, f - land);
    const k = f / land, tip = about(h1(p.id, 8, 1) - 0.5, 0, h1(p.id, 9, 1) - 0.5, 0.5 * Math.sin(Math.PI * k)), l = Math.hypot(...tip); return { x: lerp(X, r.x, k), y: Y - v * f - G / 2 * f * f, z: lerp(Z, r.z, k), q: mul(tip.map(c => c / l), blend(q, r.q, k)), fold: 0 };
  }
  function settle(p, t) {
    const { rest: r } = p; if (!p.hit) { p.hit = p.seen = true; litter(p); if (!p.quiet) thud(r.x, r.y, r.z, p.b); } if (t >= REST) return { ...r, still: true };
    const k = t / REST; return { x: r.x, y: r.y + 4 * BOUNCE * k * (1 - k), z: r.z, q: mul(about(1, 0, 0, 0.05 * Math.sin(k * 9) * (1 - k)), r.q), fold: r.fold * (1 - (1 - k) ** 2) };
  }
  function place(p, o) { const least = p.rest?.level > 0 ? p.rest.level * STOREY_H - 0.07 : -99; for (const { part, side, late } of p.halves) if (late && !p.seen) parts.put(part, o.q, o.x, -60, o.z, tagAt); else parts.put(part, o.fold ? mul(o.q, p.along ? about(1, 0, 0, side * o.fold) : about(0, 0, 1, -side * o.fold)) : o.q, o.x, o.y, o.z, tagAt, least); if (p.litter) parts.put(p.litter, o.q, o.x, o.y, o.z, tagAt, least); p.at = o; }
  /** What lies on a plate when it has come down: lumps of ceiling, ends of boards and joists that stick up. Lower than a knee, nobody bumps into it. */
  function litter(p) {
    if (p.litter !== undefined) return; p.litter = null; const g = scratch, r = p.rest, w = p.along ? p.w : p.d, l = p.along ? p.d : p.w, look = p.look, n = Math.round((low ? 0.6 : 2.2) * w * l); g.n = g.ni = 0;
    for (let i = 0; i < n; i++) {
      const u = (h1(i, p.id, 21) - 0.5) * w * 1.05, v = (h1(i, p.id, 22) - 0.5) * l * 1.05, x = p.along ? u : v, z = p.along ? v : u, kind = h1(i, p.id, 23), y = -Math.abs(v) * r.fold;
      g.at(x, y, z, { ry: h1(i, p.id, 24) * 6.283, rx: (h1(i, p.id, 25) - 0.5) * 0.5, rz: (h1(i, p.id, 26) - 0.5) * 0.5 }, () => {
        if (kind < 0.5) flake(g, 0.14 + 0.22 * h1(i, p.id, 27), 0.035, [look[0].color, look[0].layer], low ? null : PLASTER, low ? 5 : 7, i + p.id);
        else if (kind < 0.75) { const len = 0.5 + 0.7 * h1(i, p.id, 28); g.paint(look[1].layer === L.GRAIN ? look[1].color : '#d6b27c', L.GRAIN); g.box(0, 0.01, 0, len, 0.03, 0.12, 0, low ? 'b' : ''); if (!low) g.at(len / 2, 0.025, 0, { rz: -Math.PI / 2 }, () => splinters(g, 0, 0, 0, 0.03, 0.12, 1, i + p.id, 3)); }
        else { const len = 0.5 + 0.55 * h1(i, p.id, 29); g.at(0, 0.1, 0, { rz: 0.25 + 0.3 * h1(i, p.id, 30) }, () => { g.paint(JOIST, L.GRAIN); g.box(0, -0.09, 0, len, 0.18, 0.08, 0, ''); g.at(len / 2, 0, 0, { rz: -Math.PI / 2 }, () => splinters(g, 0, 0, 0, 0.18, 0.08, 1, i + p.id, low ? 2 : 4)); }); }
      });
    }
    if (g.ni) p.litter = parts.take(g);
  }
  function thud(x, y, z, b) {
    const n = low ? 2 : 5; for (let i = 0; i < n; i++) wreck.dust.put(x + (Math.random() - 0.5) * 1.6, y + 0.1, z + (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 5, 0.4 + Math.random() * 0.6, (Math.random() - 0.5) * 5, 1.4 + Math.random(), 0.8 + 0.5 * Math.random(), 1.05, Math.floor(y / STOREY_H) * STOREY_H, 0, 0.55);
    for (let i = 0; i < n * 3; i++) wreck.dust.put(x, y, z, (Math.random() - 0.5) * 6, 1.2 + 2 * Math.random(), (Math.random() - 0.5) * 6, 1.2, -(0.014 + 0.02 * Math.random()), 0.95, Math.floor(y / STOREY_H) * STOREY_H);
    self.onThud?.(x, y, z, b.storey);
  }

  // ---- walls that go with it ------------------------------------------------------------------------------------------------
  /** Connected parts of at least PANEL units that fell out of one wall, as [c0, r0, c1, r1, units], none wider than WIDE. Returns what is left over too. */
  function groupsOf(units) {
    const left = new Set(units.map(([, c, r]) => c * WALL_ROWS + r)), out = [], rest = []; let big = 0;
    while (left.size) {
      const [first] = left, l = [first]; left.delete(first); for (let i = 0; i < l.length; i++) { const c = Math.floor(l[i] / WALL_ROWS), r = l[i] % WALL_ROWS; for (const [a, b] of D4) { const k = (c + a) * WALL_ROWS + r + b; if (r + b >= 0 && r + b < WALL_ROWS && c + a >= 0 && left.delete(k)) l.push(k); } }
      if (l.length < PANEL) { rest.push(...l); continue; } big++; const own = new Set(l);
      while (own.size) {                                                               // the largest rectangle that is mostly there, again and again
        let best = null; for (const k of own) { const c0 = Math.floor(k / WALL_ROWS), r0 = k % WALL_ROWS; let c1 = c0, r1 = r0 + 1; while (c1 - c0 < WIDE && own.has(c1 * WALL_ROWS + r0)) c1++; grow: for (; r1 < WALL_ROWS; r1++) for (let c = c0; c < c1; c++) if (!own.has(c * WALL_ROWS + r1)) break grow; const n = (c1 - c0) * (r1 - r0); if (!best || n > best[4]) best = [c0, r0, c1, r1, n]; }
        if (best[4] < 6) break; out.push(best); for (let c = best[0]; c < best[2]; c++) for (let r = best[1]; r < best[3]; r++) own.delete(c * WALL_ROWS + r);
      }
      rest.push(...own);
    }
    return { list: out, rest: rest.map(k => [Math.floor(k / WALL_ROWS), k % WALL_ROWS]), big };
  }
  /** A piece of wall, standing on its lower edge at the origin, u along it, painted on both sides. part 0 = below the break, 1 = above. */
  function slabOfWall(g, p, [c0, r0, c1, r1], upper) {
    const w = (c1 - c0) * U, h = (r1 - r0) * V, mid = h * (0.42 + 0.16 * h1(p.id, c0, 3)), [v0, v1] = upper ? [mid, h] : [0, mid], a = p.axis === 'x', T = p.t / 2 - 0.02, { sides } = paintOf(p), pts = [], n = low ? 1 : 3, j = (i, k) => (h1(p.id * 7 + i, c0 + r0 * 40, k) - 0.35) * 0.16;
    for (let i = 0; i <= n; i++) pts.push([-w / 2 + w * i / n + (i && i < n ? j(i, 1) : j(i, 1) * (i ? -1 : 1)), v0 + (upper ? j(i, 77) : j(i, 2))]); for (let i = 1; i < n; i++) pts.push([w / 2 - j(i, 3), lerp(v0, v1, i / n)]); for (let i = n; i >= 0; i--) pts.push([-w / 2 + w * i / n + (i && i < n ? j(i, 4) : j(i, 4) * (i ? -1 : 1)), v1 - (upper ? j(i, 5) : -j(i, 77))]); for (let i = n - 1; i > 0; i--) pts.push([-w / 2 + j(i, 6), lerp(v0, v1, i / n)]);
    const at = (u, v, t) => (a ? [u, v, t] : [t, v, u]), flip = a ? 1 : -1, y0 = r0 * V, base = (a ? p.box.x0 : p.box.z0) + (c0 + c1) / 2 * U;
    for (const s of [0, 1]) {
      const dir = s ? 1 : -1, tris = pts.slice(2).map((q, i) => [pts[0], pts[i + 1], q]); let left = tris;
      for (const [to, layer, color] of bandsOf(sides[s])) { const [below, above] = to >= WALL_H ? [left, []] : split(left, to - y0); g.paint(color, layer); for (const t of below) { if (t.length < 3) continue; const i = t.map(([u, v]) => g.vert(...at(u, v, dir * T), ...at(0, 0, dir), (base + u) * dir * flip, layer === L.SIDING || layer === L.PLANKS ? (y0 + v) / V / 5 : y0 + v)); for (let k = 2; k < i.length; k++) dir * flip > 0 ? g.tri(i[0], i[k - 1], i[k]) : g.tri(i[0], i[k], i[k - 1]); } left = above; }
    }
    // the broken edge shows what a wall is made of: a board of drywall or sheathing on either side, wool and timber between them
    const K = T - 0.045, coat = s => (sides[s].layer === L.SIDING || sides[s].layer === L.PLANKS ? [SHEATHING, L.GRAIN] : [PLASTER, L.PLASTER]);
    pts.forEach(([u, v], i) => { const [x, y] = pts[(i + 1) % pts.length]; for (const [t0, t1, color, layer] of [[T, K, ...coat(1)], [K, -K, ...(i % 3 === 1 ? [STUD, L.GRAIN] : [BATT, L.BATT])], [-K, -T, ...coat(0)]]) { g.paint(color, layer); const q = [at(u, v, t0), at(u, v, t1), at(x, y, t1), at(x, y, t0)]; flip > 0 ? g.quad(...q) : g.quad(q[3], q[2], q[1], q[0]); } });
    if (!low) for (let c = c0; c < c1; c++) if (c % 3 === 1) { g.paint(STUD, L.GRAIN); const u = (c + 0.5 - (c0 + c1) / 2) * U; if (upper) g.at(...at(u, v1, 0), {}, () => splinters(g, 0, 0, 0, a ? 0.09 : 0.2, a ? 0.2 : 0.09, 1, p.id + c, 4)); }
    return { w, h, mid };
  }
  function drop(p, box, toX, toZ, late) {
    const [c0, r0, c1] = box, a = p.axis === 'x', u = (c0 + c1) / 2 * U, x = a ? p.box.x0 + u : p.x, z = a ? p.z : p.box.z0 + u, side = (a ? toZ - z : toX - x) >= 0 ? 1 : -1, halves = []; let size = null;
    for (const upper of [0, 1]) { scratch.n = scratch.ni = 0; size = slabOfWall(scratch, p, box, upper); const part = parts.take(scratch); if (part) halves.push(part); else return false; }
    const y = p.box.y0 + r0 * V, foot = floorAt(x + (a ? 0 : side * size.h * 0.4), y + 0.3, z + (a ? side * size.h * 0.4 : 0));
    panels.push({ p, a, x, y, z, side, ...size, foot, halves, wait: late, t: 0, thick: p.t / 2, axis: a ? [side, 0, 0] : [0, 0, -side], hit: false, still: false }); for (const h of halves) parts.put(h, [0, 0, 0, 1], x, y, z, tagAt); return true;
  }
  /** Tips over its lower edge like a tree, faster and faster, while its foot drops to the floor; breaks as it lands, and sinks into the rubble later. */
  function tip(o, dt) {
    if (o.wait > 0) { if (!wreck.waits(o.p.id)) o.wait -= dt; if (o.wait > 0) return true; } o.t += dt;
    if (o.hit && !o.drop) { const f = floorAt(o.x + (o.a ? 0 : o.side * o.h / 2), o.foot + 0.3, o.z + (o.a ? o.side * o.h / 2 : 0)); if (f < o.foot - 0.5) { o.drop = { from: o.foot, at: o.t }; o.foot = f; o.still = false; } }      // the floor it lay on goes as well
    let air = 0; if (o.drop) { air = Math.max(0, o.drop.from - G / 2 * (o.t - o.drop.at) ** 2 - o.foot); o.landed = o.t; if (!air) { o.drop = null; thud(o.x, o.foot + 0.1, o.z, { storey: o.p.storey }); } }
    const w = Math.sqrt(1.5 * G / Math.max(0.5, o.h)), fall = Math.sqrt(2 * Math.max(0, o.y - o.foot) / G), lean = Math.min(Math.PI / 2, 0.09 * (Math.cosh(w * o.t) - 1)), base = o.t < fall ? o.y - G / 2 * o.t * o.t : o.foot + air, least = o.foot > 1 && !air ? o.foot - 0.07 : -99;
    const flat = lean >= Math.PI / 2 && o.t >= fall; if (flat && !o.hit) { o.hit = true; o.landed = o.t; thud(o.x + (o.a ? 0 : o.side * o.h / 2), o.foot + 0.1, o.z + (o.a ? o.side * o.h / 2 : 0), { storey: o.p.storey }); }
    const s = o.hit ? o.t - o.landed : 0; if (o.hit && s > STAY + SINK) { for (const h of o.halves) parts.give(h); return false; } if (o.still && s < STAY) return true; o.still = s > 0.5;
    const down = o.hit ? Math.max(0, s - STAY) / SINK * 0.34 : 0, hop = o.hit && s < 0.2 ? Math.sin(s / 0.2 * Math.PI) * 0.05 : 0, q = about(...o.axis, lean - (o.hit ? 0.06 : 0)), lift = Math.sin(lean) * o.thick * 0.7, y = base + lift + hop - down, kink = o.hit ? 0.11 * Math.min(1, air ? 1 : s * 6) : 0;
    parts.put(o.halves[0], q, o.x, y, o.z, tagAt, least); if (!kink) parts.put(o.halves[1], q, o.x, y, o.z, tagAt, least);
    else { const k = mul(q, about(...o.axis, kink)), m = turned(q, 0, o.mid, 0), n = turned(k, 0, o.mid, 0); parts.put(o.halves[1], k, o.x + m[0] - n[0], y + m[1] - n[1], o.z + m[2] - n[2], tagAt, least); }
    return true;
  }

  /** Beams that lay on nothing any more, in lengths of up to 2 m, and posts that stood on nothing, in halves. */
  const dice = rng(level.seed + 77), timbers = new Map(), timber = (key, make) => { let s = timbers.get(key); if (!s) timbers.set(key, s = make()); return s; };
  function logs(list) {
    let left = low ? 7 : 26; const own = new Set(list.filter(o => o.kind === 'beam').map(o => o.cx + o.cz * N + o.storey * A)), spin = () => [(dice() - 0.5) * 2, (dice() - 0.5) * 1.5, (dice() - 0.5) * 2];
    for (const o of list) if (o.kind === 'post' && left-- > 0) for (const e of [0.7, 2]) wreck.debris.add(timber('post', () => plankShape(dice, 1.25, 0.34, 0.34, STUD, 2)), [(o.cx + 0.5) * CELL, o.box.y0 + e, (o.cz + 0.5) * CELL], [0, 0, Math.SQRT1_2, Math.SQRT1_2], [(dice() - 0.5) * 1.5, 0, (dice() - 0.5) * 1.5], spin(), 0.1);
    for (const c of own) {
      if (left <= 0) break; let d = own.has(c + 1) || own.has(c - 1) ? 1 : N, i = c; while (own.has(i - d)) i -= d; let n = 0; while (n < 4 && own.delete(i + n * d)) n++; if (!n) continue; left--;
      const m = i + (n - 1) * d / 2, x = d === 1 ? (i % N + n / 2) * CELL : (i % N + 0.5) * CELL, z = d === 1 ? (Math.floor(i % A / N) + 0.5) * CELL : (Math.floor(i % A / N) + n / 2) * CELL, y = Math.floor(m / A) * STOREY_H - SLAB_H / 2;
      wreck.debris.add(timber(`beam${n}`, () => plankShape(dice, n * CELL - 0.06, 0.24, 0.32, JOIST, 2)), [x, y, z], d === 1 ? [0, 0, 0, 1] : [0, Math.SQRT1_2, 0, Math.SQRT1_2], [(dice() - 0.5) * 0.6, -0.3, (dice() - 0.5) * 0.6], spin(), 0.05 + 0.25 * dice());
    }
  }
  /** Where a beam has broken off, its end can be seen. */
  function stumps(g) {
    if (!ruin.fallen.length) return; const { base } = sag.frame;
    for (const { kind, storey: k, cx, cz } of ruin.fallen) if (kind === 'beam') for (const [i, [dx, dz]] of D4.entries()) {
      const e = cx + dx + (cz + dz) * N + k * A; if (base[e] !== 2 || !ruin.floorCell(e)) continue; const x = (cx + 0.5 + dx * 0.5) * CELL, z = (cz + 0.5 + dz * 0.5) * CELL, y = k * STOREY_H;
      g.storey = 0; g.tag = storeyTag(k - 1); g.paint(JOIST, L.GRAIN); g.at(x, y - SLAB_H, z, { ry: dx ? -dx * Math.PI / 2 : dz > 0 ? Math.PI : 0 }, () => { g.quad([-0.25, 0, 0], [0.25, 0, 0], [0.25, SLAB_H, 0], [-0.25, SLAB_H, 0]); g.at(0, SLAB_H / 2, 0, { rx: Math.PI / 2 }, () => splinters(g, 0, 0, 0, 0.5, SLAB_H - 0.04, 1, cx * 7 + cz + i, low ? 3 : 7)); });
    }
  }

  // ---- cracks --------------------------------------------------------------------------------------------------------------------
  const there = (x, z, b) => { const c = Math.floor(x / CELL) + Math.floor(z / CELL) * N; return sag.frame.bayAt[c + b.storey * A] === b.id && ruin.floor[Math.floor(x / F) + Math.floor(z / F) * M + b.storey * M * M]; };
  const inBay = (x, z, b) => sag.frame.bayAt[Math.floor(x / CELL) + Math.floor(z / CELL) * N + b.storey * A] === b.id;
  /** The part of a convex polygon on the left of a -> b (or on the right, turn = -1). */
  function side(poly, ax, az, bx, bz, turn) {
    const out = [], d = poly.map(([x, z]) => ((bx - ax) * (z - az) - (bz - az) * (x - ax)) * turn);
    for (let i = 0; i < poly.length; i++) { const j = (i + 1) % poly.length; if (d[i] >= 0) out.push(poly[i]); if (d[i] * d[j] < 0) { const k = d[i] / (d[i] - d[j]); out.push([lerp(poly[i][0], poly[j][0], k), lerp(poly[i][1], poly[j][1], k)]); } }
    return out;
  }
  /** The triangles of a skin by the quarter metre squares they touch, made once for each drawing of a piece of floor. */
  const sieves = new WeakMap(); let met = 0;
  function sieve(t, s) {
    let g = sieves.get(t); if (g) return g; sieves.set(t, g = []); g.met = new Int32Array(t.length / 6); const at = (v, o) => clamp(Math.floor((v - o * CELL) / F), 0, 7);
    for (let i = 0; i < t.length; i += 6) for (let r = at(Math.min(t[i + 1], t[i + 3], t[i + 5]), s.bz), r1 = at(Math.max(t[i + 1], t[i + 3], t[i + 5]), s.bz); r <= r1; r++) for (let c = at(Math.min(t[i], t[i + 2], t[i + 4]), s.bx), c1 = at(Math.max(t[i], t[i + 2], t[i + 4]), s.bx); c <= c1; c++) (g[c + r * 8] ??= []).push(i);
    return g;
  }
  /** fn(part) for all that is left of a convex polygon where plaster (up = -1) or floor (1) of the level is really there: cracks end at the torn edge, not in the air. */
  function onSkin(poly, k, up, fn) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const seen = new Set(); for (const x of [x0, x1]) for (const z of [z0, z1]) {
      const s = slabAt.get(Math.floor(x / CELL) + Math.floor(z / CELL) * N + k * A); if (!s || seen.has(s)) continue; seen.add(s); const skin = wreck.skin(s.id); let part = poly;
      if (!skin) { if (ruin.ver[s.id] || !s.cells.length) continue; for (const [ax, az, bx, bz] of [[s.bx, s.bz, s.bx + 4, s.bz], [s.bx + 4, s.bz, s.bx + 4, s.bz + 4], [s.bx + 4, s.bz + 4, s.bx, s.bz + 4], [s.bx, s.bz + 4, s.bx, s.bz]]) if (part.length > 2) part = side(part, ax * CELL, az * CELL, bx * CELL, bz * CELL, 1); if (part.length > 2) fn(part); continue; }
      const t = up < 0 ? skin.under : skin.top, grid = sieve(t, s), X = s.bx * CELL, Z = s.bz * CELL, c0 = Math.max(0, Math.floor((x0 - X) / F)), c1 = Math.min(8, Math.ceil((x1 - X) / F)), r1 = Math.min(8, Math.ceil((z1 - Z) / F)); met++; pieces: for (let r = Math.max(0, Math.floor((z0 - Z) / F)); r < r1; r++) for (let c = c0; c < c1; c++) for (const i of grid[c + r * 8] ?? []) {
        if (grid.met[i / 6] === met) continue; grid.met[i / 6] = met;
        const ax = t[i], az = t[i + 1], bx = t[i + 2], bz = t[i + 3], cx = t[i + 4], cz = t[i + 5]; if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(az, bz, cz) < z0 || Math.min(az, bz, cz) > z1) continue;
        const turn = (bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0 ? 1 : -1; let all = true; part = poly;
        for (const [px, pz, qx, qz] of [[ax, az, bx, bz], [bx, bz, cx, cz], [cx, cz, ax, az]]) if (part.length > 2 && poly.some(([x, z]) => ((qx - px) * (z - pz) - (qz - pz) * (x - px)) * turn < 0)) { all = false; part = side(part, px, pz, qx, qz, turn); }
        if (part.length > 2) fn(part); if (all) break pieces;                     // most lie in one triangle
      }
    }
  }
  /** Is all of this there? */
  const whole = (poly, k) => { const size = p => { let a = 0; for (let i = 0; i < p.length; i++) { const [x, z] = p[i], [u, v] = p[(i + 1) % p.length]; a += x * v - u * z; } return Math.abs(a / 2); }; let a = 0; onSkin(poly, k, -1, p => { a += size(p); }); return a > size(poly) * 0.99; };
  const DEEP = rgb('#63554a'), FINE = rgb('#8a7c6e'), dirt = w => DEEP.map((v, i) => lerp(FINE[i], v, clamp(w / 0.016, 0, 1)));      // a wide crack is darker than a hair
  const STEP = low ? 0.2 : 0.085;
  /** The corner of a polygon farthest from a point. */
  const far = (q, [x, z]) => { let best = 0, d = -1; q.forEach((p, i) => { const e = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (e > d + 1e-9) { d = e; best = i; } }); return best; };
  /**
   * A crack from (x0, z0) to (x1, z1) in a ceiling (up = -1) or floor (1): it wanders, changes its width all the time and thins out to nothing. ends: 0 = as
   * wide as others start from it, 1 = the far end thins out, 2 = both.
   */
  function rift(g, b, x0, z0, x1, z1, width, up, id, ends, branch = low ? 1 : 2) {
    const l = Math.hypot(x1 - x0, z1 - z0); if (l < 0.05) return; const n = Math.max(3, Math.round(l / STEP)), dx = (x1 - x0) / l, dz = (z1 - z0) / l, y = up > 0 ? b.storey * STOREY_H + 0.006 : b.storey * STOREY_H - SLAB_H - 0.004, wild = Math.min(0.3, l * 0.16), P = [], W = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, s = l * t / 0.62 + id * 0.37, j = Math.floor(s), bow = lerp(h1(j & 255, id, 41), h1(j + 1 & 255, id, 41), s - j) - 0.5, off = (bow * 2 * wild + (h1(i, id, 46) - 0.5) * STEP * 0.75) * Math.min(1, 5 * t, 5 * (1 - t)), along = i && i < n ? (h1(i, id, 47) - 0.5) * 0.5 * l / n : 0;
      P.push([x0 + dx * (l * t + along) - dz * off, z0 + dz * (l * t + along) + dx * off]); W.push(width * (ends === 2 ? Math.sin(Math.PI * t) ** 0.6 : ends ? (1 - t) ** 0.8 : 1) * (0.45 + 0.85 * h1(i, id, 42)) / 2); if (low && i < n && (i || ends < 2)) W[i] = Math.max(W[i], 0.003);       // thinner than a pixel it would be a dotted line
    }
    const E = P.map((p, i) => { const a = P[Math.max(0, i - 1)], c = P[Math.min(n, i + 1)], m = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, u = -(c[1] - a[1]) / m * W[i], v = (c[0] - a[0]) / m * W[i]; return [[p[0] + u, p[1] + v], [p[0] - u, p[1] - v]]; });
    for (let i = 1; i <= n; i++) {
      if (!inBay(...P[i - 1], b) || !inBay(...P[i], b)) continue; g.paint(dirt(W[i - 1] + W[i]), L.FLAT);
      onSkin([E[i - 1][0], E[i - 1][1], E[i][1], E[i][0]], b.storey, up, q => { const v = q.map(([x, z]) => g.vert(x, y, z, 0, up, 0, 0, 0)), from = far(q, P[i - 1]), to = far(q, P[i]); if (from !== to) strokes.push(v[to], v[from]); const turn = (q[1][0] - q[0][0]) * (q.at(-1)[1] - q[0][1]) - (q[1][1] - q[0][1]) * (q.at(-1)[0] - q[0][0]) > 0; for (let k = 2; k < v.length; k++) turn === up > 0 ? g.tri(v[0], v[k], v[k - 1]) : g.tri(v[0], v[k - 1], v[k]); });
      if (branch && i < n && W[i] > 0.0012 && h1(i, id, 43) < (low ? 0.24 : 0.15)) { const s = h1(i, id, 44) < 0.5 ? 1 : -1, r = (0.2 + 0.6 * h1(i, id, 45)) * (branch > 1 || low ? 1 : 0.5), [x, z] = P[i]; rift(g, b, x, z, x + (dx * 0.6 - dz * s * 0.8) * r, z + (dz * 0.6 + dx * s * 0.8) * r, W[i] * 1.3, up, id + i * 13, 1, branch - 1); }
    }
  }
  /** Plaster has come off here: what the ceiling is made of can be seen. */
  function bald(g, b, x, z, r, id) {
    const y = b.storey * STOREY_H - SLAB_H - 0.005, n = low ? 7 : 10, ring = (k, e) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.283, q = r * k * (0.6 + 0.6 * h1(i, id, 51)); return [x + Math.cos(a) * q * 1.25, y - e, z + Math.sin(a) * q]; }), disc = (p, color, layer) => { if (!p.every(q => inBay(q[0], q[2], b))) return false; g.paint(color, layer); const i = p.map(q => g.vert(...q, 0, -1, 0, q[0], q[2])); for (let k = 2; k < n; k++) g.tri(i[0], i[k - 1], i[k]); return true; };
    if (!whole(ring(1.1, 0).map(q => [q[0], q[2]]), b.storey) || !disc(ring(1.06, 0), '#c9c0b0', L.PLASTER)) return; disc(ring(0.94, 0.0015), '#4a3f36', L.FLAT); g.paint(LATH, L.GRAIN); for (let k = -3; k <= 3; k++) { const v = k * 0.075, e = Math.sqrt(Math.max(0, 0.42 - (v / r) ** 2)) * r * 1.0; if (e < 0.05) continue; g.quad([x - e, y - 0.003, z + v - 0.027], [x + e, y - 0.003, z + v - 0.027], [x + e, y - 0.003, z + v + 0.027], [x - e, y - 0.003, z + v + 0.027]); }
  }
  /** On the walls under it: from the ceiling downwards, where the load comes in. */
  function wallCracks(g, b, p, id) {
    const o = (b.storey - 1) * A; let n = 0; const most = p === 3 ? 9 : 5;
    for (const [i, c] of b.cells.entries()) for (const [dx, dz] of D4) {
      const cell = c % A, e = cell + dx + dz * N; if (n >= most || sag.frame.bayAt[e + b.storey * A] >= 0 || level.struct[e + o] !== STRUCT.WALL || h1(i, id, 61) > 0.16) continue; const w = pieces.at[e + o] ?? -1; if (w >= 0 && ruin.ver[w]) continue;
      n++; const x = (cell % N + 0.5 + dx * 0.5) * CELL - dx * 0.006, z = ((cell / N | 0) + 0.5 + dz * 0.5) * CELL - dz * 0.006, top = b.storey * STOREY_H - SLAB_H - 0.02, len = (p === 3 ? 0.9 : 0.5) + 0.8 * h1(i, id, 62), s = h1(i, id, 63) < 0.5 ? 1 : -1, steps = Math.ceil(len / (low ? 0.16 : 0.1)), wide = p === 3 ? 0.016 : 0.009; let last = null;
      const holds = u => { const q = cell + (dz ? Math.floor(0.5 + u / CELL) : Math.floor(0.5 + u / CELL) * N), w = pieces.at[q + dx + dz * N + o] ?? -1; return level.struct[q + dx + dz * N + o] === STRUCT.WALL && level.struct[q + o] !== STRUCT.WALL && !(w >= 0 && ruin.ver[w]); };      // never out over a window, a corner or a hole
      for (let k = 0; k <= steps; k++) {
        const v = top - len * k / steps, u = s * 0.3 * len * k / steps + (lerp(h1(k >> 2, i, id), h1((k >> 2) + 1, i, id), (k & 3) / 4) - 0.5) * 0.2 + (h1(k, i, id + 1) - 0.5) * 0.05, q = wide * (1 - k / steps) ** 0.8 * (0.6 + 0.7 * h1(k, i, id + 2)) / 2, f = u => [x + (dz ? u : 0), v, z + (dx ? u : 0)]; if (!holds(u - q) || !holds(u + q)) break;
        const P = [f(u - q), f(u + q)]; g.paint(dirt(q * 2), L.FLAT); if (last) dx < 0 || dz > 0 ? g.quad(last[1], last[0], P[0], P[1]) : g.quad(last[0], last[1], P[1], P[0]); last = P;
      }
    }
  }
  // The cracks of every bay are kept: only a bay whose phase, floor or walls have changed is drawn anew, a few of them per frame.
  const kept = new Map(), one = new Geo(1024, true), partsOf = new Map(); let again = false, held = 0;
  /** What the cracks of a bay depend on, as a list of numbers and outlines. */
  function signOf(b) {
    const p = sag.phase[b.id]; if (!p || p === 4) return [p];
    let l = partsOf.get(b.id);
    if (!l) { const walls = new Set(); for (const c of b.cells) for (const [dx, dz] of D4) { const w = pieces.at[c % A + dx + dz * N + (b.storey - 1) * A] ?? -1; if (w >= 0) walls.add(w); } partsOf.set(b.id, l = { walls: [...walls], ids: slabsOf(b) }); }
    return [p, l.walls.reduce((n, i) => n + ruin.ver[i], 0), ...l.ids.map(i => wreck.skin(i)), ...l.ids.map(i => ruin.ver[i])];
  }
  function crackBay(g, b, p) {
    const id = b.id * 97 + 11, { x0, z0, x1, z1 } = b.box, w = x1 - x0, d = z1 - z0, r = Math.min(w, d) / 2, wide = [0, 0.01, 0.016, 0.023][p] * (low ? 1.2 : 1), far = [0, 0.55, 0.85, 1][p];
    const A0 = w >= d ? [x0 + r, z0 + d / 2] : [x0 + w / 2, z0 + r], B0 = w >= d ? [x1 - r, z0 + d / 2] : [x0 + w / 2, z1 - r], paint = up => { g.storey = 0; g.tag = storeyTag(up > 0 ? Math.min(b.storey, K) : b.storey - 1); };      // the way a slab gives: a ridge in the middle, a line to every corner
    const lines = (up, k) => { if (Math.hypot(B0[0] - A0[0], B0[1] - A0[1]) > 0.4) rift(g, b, ...A0, ...B0, wide * k, up, id, 0); for (const [i, [cx, cz]] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].entries()) { const s = w >= d ? (cx === x0 ? A0 : B0) : cz === z0 ? A0 : B0, e = far * (0.75 + 0.25 * h1(i, id, 1)); rift(g, b, ...s, lerp(s[0], cx, e), lerp(s[1], cz, e), wide * k, up, id + i * 5 + 5, 1); } };
    const edges = (up, k) => { for (const [i, [ax, az, bx, bz]] of [[x0 + 0.13, z0 + 0.13, x1 - 0.13, z0 + 0.13], [x1 - 0.13, z0 + 0.13, x1 - 0.13, z1 - 0.13], [x1 - 0.13, z1 - 0.13, x0 + 0.13, z1 - 0.13], [x0 + 0.13, z1 - 0.13, x0 + 0.13, z0 + 0.13]].entries()) rift(g, b, ax, az, bx, bz, wide * k, up, id + 40 + i * 5, 2, up < 0 ? 1 : 0); };
    paint(-1); lines(-1, 1); if (p > 1) edges(-1, 0.8);
    if (p > 1) { for (let i = 0; i < (p === 3 ? 6 : 3); i++) { const t = h1(i, id, 71), s = i % 4, m = 0.45 + 0.3 * h1(i, id, 72); bald(g, b, s === 0 ? lerp(x0, x1, t) : s === 1 ? x1 - m : s === 2 ? lerp(x0, x1, t) : x0 + m, s === 0 ? z0 + m : s === 1 ? lerp(z0, z1, t) : s === 2 ? z1 - m : lerp(z0, z1, t), 0.2 + 0.2 * h1(i, id, 73), id + i); } paint(-1); wallCracks(g, b, p, id); }
    if (b.storey < K && p > 1) { paint(1); edges(1, 0.7); if (p > 2) lines(1, 0.7); }
  }
  /** Adds the cracks of one bay to the picture of all. */
  function append(g, c) {
    const o = g.n; while ((g.n + c.n) * STRIDE > g.v.length) { const v = new Float32Array(g.v.length * 2); v.set(g.v); g.v = v; }
    g.v.set(c.v, g.n * STRIDE); g.n += c.n;
    while (g.ni + c.ni > g.idx.length) { const idx = new Uint32Array(g.idx.length * 2), flags = new Uint8Array(g.flags.length * 2); idx.set(g.idx); flags.set(g.flags); g.idx = idx; g.flags = flags; }
    g.flags.set(c.flags, g.ni / 3); for (let i = 0; i < c.ni; i++) { g.idx[g.ni + i] = c.idx[i] + o; g.spaces[(g.ni + i) / 3 | 0] = -1; }
    g.ni += c.ni; for (const v of c.strokes) strokes.push(v + o);
  }
  function drawCracks(all = false) {
    const t0 = performance.now(); let late = false;
    for (const b of bays) {
      const key = signOf(b), was = kept.get(b.id); if (was && was.key.length === key.length && key.every((v, i) => v === was.key[i])) continue;
      if (late) { stale = again = true; return; }                                // the rest in the next frame, until then the old picture stays
      const g = one; g.n = g.ni = 0; g.tag = 0; strokes = []; if (key[0] && key[0] !== 4) crackBay(g, b, key[0]);
      kept.set(b.id, { key, n: g.n, ni: g.ni, v: g.v.slice(0, g.n * STRIDE), idx: g.idx.slice(0, g.ni), flags: g.flags.slice(0, g.ni / 3), strokes }); late = !all && performance.now() - t0 > 1.5;
    }
    stale = again = false; drawnAt = clock; drawnOf = wreck.slabs; const g = drawnCracks; g.n = g.ni = 0; strokes = []; g.tag = 0;
    for (const c of kept.values()) if (c.ni && g.ni / 3 <= LIM.cracks) append(g, c);
    stumps(g);
    cracks.geometry.dispose(); cracks.visible = g.ni > 0; if (g.ni) { cracks.geometry = g.build(); cracks.geometry.computeBoundingSphere(); cracks.geometry.boundingSphere.radius += 0.5; } else cracks.geometry = new THREE.BufferGeometry();
    hairs.geometry.dispose(); hairs.geometry = new THREE.BufferGeometry(); hairs.visible = strokes.length > 0; if (hairs.visible) { for (const [n, a] of Object.entries(cracks.geometry.attributes)) hairs.geometry.setAttribute(n, a); hairs.geometry.setIndex(strokes); hairs.geometry.boundingSphere = cracks.geometry.boundingSphere; }
  }
  /** Dust and crumbs out of the cracks. */
  const next = new Float32Array(bays.length);
  function trickle(b, p) {
    const c = b.cells[Math.random() * b.n | 0], x = (c % N + Math.random()) * CELL, z = (((c % A) / N | 0) + Math.random()) * CELL, y = b.storey * STOREY_H - SLAB_H - 0.05; if (!there(x, z, b)) return; const down = sag.at(x, y, z).y, foot = floorAt(x, y - 1, z), n = p === 3 ? 7 : p === 2 ? 5 : 9;
    for (let i = 0; i < n; i++) wreck.dust.put(x + (Math.random() - 0.5) * 0.25, y + down, z + (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, -0.1, (Math.random() - 0.5) * 0.25, 1.4, -(0.01 + 0.014 * Math.random()), 1.15, foot, Math.random() * (p === 1 ? 0.9 : 0.4));
    for (let i = 0; i < (p > 1 ? 2 : 1); i++) wreck.dust.put(x, y + down, z, 0, -0.9 - Math.random(), 0, 1.6 + Math.random(), 0.22 + 0.12 * p, 1.1, foot, i * 0.15, 0.3);
    if (p > 1 && Math.random() < 0.5) { const s = slabAt.get(c); if (s) wreck.bursts.crumb(s, x, y + down, z); }
  }

  const self = {
    group, count, onThud: null, LIM,
    /** Plates lying about or falling: [{ bay, plate, at: { x, y, z, still } }]. */
    get plates() { return [...plates.values()].flat().map(p => ({ bay: p.b.id, plate: p.i, at: p.at, moving: p.moves })); },
    get panels() { return panels.length; }, get triangles() { return parts.used + (cracks.visible ? drawnCracks.ni / 3 : 0); }, get calls() { return parts.mesh.visible + cracks.visible + (cracks.visible && hairs.visible); },
    get busy() { return waiting.length > 0 || panels.length > 0 || [...plates.values()].some(l => l.some(p => p.moves)); },
    /** Before wreck.change: takes what falls as a whole out of the pieces that fly. Returns the change to hand on, with `fly` = units left for burst.js. */
    change(next, c) {
      ruin = next; stale = true; const was = floor; floor = ruin.floor.slice();
      if (c.fresh) {
        drawnAt = -9; kept.clear(); again = false;
        parts.clear(); plates.clear(); panels.length = waiting.length = 0; count.groups = count.panels = count.left = 0;
        for (const b of bays) if (ruin.snapped[b.id]) { const l = tear(b, ruin.floor0); plates.set(b.id, l); for (const p of l) { p.rest = lying(restOf(ruin, b.id, b.plates[p.i])); p.hit = p.seen = p.done = true; litter(p); place(p, { ...p.rest, still: true }); } } return c;
      }
      const gone = (c.snapped ?? []).map(i => bays[i]); let { out } = c;
      for (const [id, l] of plates) for (const p of l) { const r = lying(restOf(ruin, id, p.b.plates[p.i])); if (r.level === p.rest.level) continue; p.old = p.at; p.rest = r; p.t = 0; p.hit = false; p.moves = true; }      // what they lay on is gone
      if (c.fallen?.length) logs(c.fallen);
      if (!gone.length) return c;
      for (const b of gone) {
        const l = tear(b, was), ids = slabsOf(b), [x, z] = middle(b); l.forEach((p, i) => { p.rest = lying(restOf(ruin, b.id, b.plates[p.i])); p.moves = true; place(p, poseOf(p, 0)); });      // there from the first frame on, in the place of the floor, which goes when its hole is drawn
        plates.set(b.id, l); waiting.push({ b, l, ids, x, z }); wreck.hurry(ids);
      }
      // walls: whole panels, biggest first; what is too small or too much flies as before
      const by = new Map(), fly = [], own = new Set(gone.flatMap(b => b.cells)), near = p => { let best = gone[0], d = 1e9; for (const b of gone) { const [x, z] = middle(b), e = Math.hypot(x - p.x, z - p.z) + 3 * Math.abs(b.storey - p.storey - 0.5); if (e < d) { d = e; best = b; } } return middle(best); };
      for (const o of out) { const p = pieces[o[0]]; if (p.kind === 'slab') { if (!own.has((o[1] >> 1) + (o[2] >> 1) * N + p.storey * A)) fly.push(o); } else { let l = by.get(p.id); if (!l) by.set(p.id, l = []); l.push(o); } }
      const all = []; for (const [id, l] of by) { const { list, rest, big } = groupsOf(l); count.groups += big; for (const q of list) all.push([pieces[id], q]); for (const [col, r] of rest) fly.push([id, col, r]); }
      all.sort((a, b) => b[1][4] - a[1][4]); all.forEach(([p, q], i) => { if (i < LIM.panels && drop(p, q, ...near(p), 0.1 + 0.2 * h1(p.id, q[0], 9))) { count.panels++; return; } count.left++; for (let col = q[0]; col < q[2]; col++) for (let r = q[1]; r < q[3]; r++) fly.push([p.id, col, r]); });
      for (const b of gone) for (let i = 0; i < LIM.crumbs; i++) { const e = b.cells[Math.random() * b.n | 0], p = slabAt.get(e); if (p) fly.push([p.id, (e % N) * 2, ((e % A) / N | 0) * 2]); }
      return { ...c, fly };
    },
    /** After wreck.update: nothing starts to fall before the hole behind it is drawn. */
    update(dt) {
      clock += dt;
      for (let i = waiting.length - 1; i >= 0; i--) {
        const w = waiting[i]; if (w.ids.some(id => wreck.waits(id))) continue; waiting.splice(i, 1); for (const p of w.l) p.go = true;
        const foot = (w.b.storey - 1) * STOREY_H, r = Math.sqrt(w.b.n) * CELL; wreck.dust.slam(w.x, foot, w.z, r * 0.7 + 2.5, 9); const many = clock - fellAt < 2 ? 0.4 : 1; fellAt = clock;       // several at once must not leave a white picture
        wreck.bursts.haze(w.x, foot + 1.6, w.z, foot, Math.ceil((low ? 5 : 12) * many), r, 0, 0, 3); if (w.b.storey < K) wreck.bursts.haze(w.x, foot + STOREY_H + 0.7, w.z, foot, Math.ceil((low ? 3 : 7) * many), r, 0, 0, 3);
        self.onFall?.(w.b, w.x, w.z);
      }
      for (const l of plates.values()) for (const p of l) if (p.moves && (p.go || p.old)) { p.t += dt; const o = poseOf(p, p.t); place(p, o); if (o.still) { p.moves = false; p.done = true; p.old = null; } }
      for (let i = panels.length - 1; i >= 0; i--) if (!tip(panels[i], dt)) panels.splice(i, 1);
      if ((stale || (drawnOf !== wreck.slabs && cracks.visible)) && (again || clock - drawnAt > (low ? 0.3 : 0.15)) && (wreck.spent < 1.5 || ++held > 8)) { held = 0; drawCracks(); }      // the edges of the floors have been drawn anew: the cracks keep within them
      for (const b of bays) { const p = sag.phase[b.id]; if (!p || p === 4) continue; if (clock > next[b.id]) { if (next[b.id]) trickle(b, p); next[b.id] = clock + (p === 1 ? 4 + 5 * Math.random() : p === 2 ? 0.5 + 0.6 * Math.random() : 0.06); } }
    },
    /** Part of the same rehearsal (sag.js): floors fall for nobody, then everything is as it was. broken: a ruin that may be ruined further. */
    warmUp(broken, ms) {
      const real = ruin, t0 = performance.now(), left = () => performance.now() - t0 < ms; ruin = broken;
      for (let i = 0; i < 9 && left(); i++) {
        const next = broken.overdue()[0]; if (next === undefined) break; self.change(broken, { ...broken.snap(next), fallen: [] });
        for (const l of plates.values()) for (const p of l) for (const t of [0.2, 0.7]) place(p, poseOf(p, t)); for (const p of [...panels]) tip(p, 0.1); drawCracks(true);
      }
      self.change(real, { fresh: true }); drawnAt = -9;
    },
    dispose() { parts.geometry.dispose(); cracks.geometry.dispose(); hairs.geometry.dispose(); plates.clear(); panels.length = 0; },
  };
  return self;
}
