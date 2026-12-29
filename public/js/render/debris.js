// Everything that flies: real pieces of the thing that broke, as rigid bodies. Client only, nobody else needs to know.
// All pieces live in one triangle buffer (1 draw call). Only bodies in motion cost anything; at rest they are rubble.
import * as THREE from '../../vendor/three.module.min.js';
import { GRAVITY } from '../shared/constants.js';
import { STRIDE, Geo } from './world-geo.js';
import { LAYER as L } from './world-textures.js';
import { splinters } from './wound.js';

const STEP = 1 / 60, REST = 180, TAG = STRIDE - 1, LENS = 0.6;          // metres in front of the lens that flying boards keep free

/** floorAt(x, y, z) -> height of what is under a point; blocked(x, y, z) -> is there a wall; storeyTag(y) -> value of aTag at that height; onThud(body, speed). */
export function createDebris(material, { capacity, maxLive, floorAt, blocked, storeyTag, onThud }) {
  const data = new Float32Array(capacity * 3 * STRIDE), buf = new THREE.InterleavedBuffer(data, STRIDE), geometry = new THREE.BufferGeometry();
  buf.setUsage(THREE.DynamicDrawUsage);
  for (const [n, s, o] of [['position', 3, 0], ['normal', 3, 3], ['color', 3, 6], ['aSurf', 4, 9], ['aTag', 1, 13]]) geometry.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, s, o));
  const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.name = 'debris'; geometry.setDrawRange(0, 0);
  let bodies = [], head = 0, top = 0, clock = 0, acc = 0, lens = null, dirty = [];               // bodies: oldest first, in the order of the ring
  const live = new Set(), m = new Float64Array(9); let unseen = [];                 // unseen: new ones, drawn with the next update
  const erase = b => { data.fill(0, b.at * 3 * STRIDE, (b.at + b.n) * 3 * STRIDE); dirty.push([b.at, b.at + b.n]); live.delete(b); b.drawn = true; };
  /** Take a place in the ring; whatever lies there disappears. */
  function reserve(n) {
    if (head + n > capacity) { while (bodies.length && bodies[0].at >= head) erase(bodies.shift()); head = 0; }
    while (bodies.length && bodies[0].at < head + n && bodies[0].at + bodies[0].n > head) erase(bodies.shift());
    const from = head; head += n; top = Math.max(top, head);
    return from;
  }
  /** shape = { soup, n: triangles, half: [x, y, z] }; delay = seconds until it lets go. */
  function add({ soup, n, half, round = 0 }, pos, quat, vel, spin, delay = 0) {
    if (n > capacity / 4) return null;
    const r = round || Math.hypot(...half), b = { at: reserve(n), n, soup, half, round, x: pos[0], y: pos[1], z: pos[2], q: quat ? [...quat] : [0, 0, 0, 1], v: [...vel], w: [...spin], delay, still: 0, age: 0, s: 1, r, inv: 1 / (0.28 * r * r + 0.0008), heavy: Math.min(1, half[0] * half[1] * half[2] * 700), floorY: -9, floorT: 99, tips: 0, over: 0, rest: -1, stay: round ? 90 : REST };
    bodies.push(b); if (live.size < maxLive) live.add(b); else settle(b);
    b.drawn = false; unseen.push(b); return b;
  }
  /** Too many at once: this one lies on the floor right away. */
  function settle(b) {
    const x = b.x + b.v[0] * 0.4, z = b.z + b.v[2] * 0.4, low = Math.min(...b.half); if (!blocked(x, b.y, z)) { b.x = x; b.z = z; }
    b.y = floorAt(b.x, b.y, b.z) + low; b.age = 9; b.rest = clock; if (!b.round && b.half[1] !== low) b.q = b.half[0] < b.half[2] ? [0, 0, Math.SQRT1_2, Math.SQRT1_2] : [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
  }
  function write(b) {
    const first = !b.drawn; b.drawn = true;                 // paint never changes, only places do
    let s = b.s; const [x, y, z, w] = b.q, src = b.soup, tag = storeyTag(b.y);
    m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - z * w); m[2] = 2 * (x * z + y * w); m[3] = 2 * (x * y + z * w); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - x * w); m[6] = 2 * (x * z - y * w); m[7] = 2 * (y * z + x * w); m[8] = 1 - 2 * (x * x + y * y);
    if (lens && b.r > 0.25 && live.has(b)) {                 // the way from the lens to the nearest point of its box
      const to = [lens.x - b.x, lens.y - b.y, lens.z - b.z]; let far = 0;
      for (let k = 0; k < 3; k++) far += Math.max(0, Math.abs(m[k] * to[0] + m[3 + k] * to[1] + m[6 + k] * to[2]) - b.half[k]) ** 2;
      if (far < LENS * LENS) s = 0;
    }
    for (let i = 0, o = b.at * 3 * STRIDE; i < src.length; i += STRIDE, o += STRIDE) {
      const a = src[i] * s, c = src[i + 1] * s, d = src[i + 2] * s, p = src[i + 3], q = src[i + 4], r = src[i + 5];
      data[o] = m[0] * a + m[1] * c + m[2] * d + b.x; data[o + 1] = m[3] * a + m[4] * c + m[5] * d + b.y; data[o + 2] = m[6] * a + m[7] * c + m[8] * d + b.z;
      data[o + 3] = m[0] * p + m[1] * q + m[2] * r; data[o + 4] = m[3] * p + m[4] * q + m[5] * r; data[o + 5] = m[6] * p + m[7] * q + m[8] * r;
      if (first) for (let k = 6; k < TAG; k++) data[o + k] = src[i + k];
      data[o + TAG] = tag;
    }
    dirty.push([b.at, b.at + b.n]);
  }
  function step(b, dt) {
    if (b.delay > 0) { b.delay -= dt; return; }
    b.age += dt;
    const { v, w, half, inv, q } = b;
    v[1] -= GRAVITY * dt; for (let k = 0; k < 3; k++) { v[k] *= 1 - 0.25 * dt; w[k] *= 1 - 0.5 * dt; }
    if (b.age > 0.12) {                                       // walls stop it, after it has left its own
      if (blocked(b.x + v[0] * dt, b.y, b.z)) v[0] *= -0.2; if (blocked(b.x, b.y, b.z + v[2] * dt)) v[2] *= -0.2;
    }
    b.x += v[0] * dt; b.y += v[1] * dt; b.z += v[2] * dt;
    { const [x, y, z, s] = q, h = 0.5 * dt, a = x + h * (w[0] * s + w[1] * z - w[2] * y), c = y + h * (w[1] * s + w[2] * x - w[0] * z), d = z + h * (w[2] * s + w[0] * y - w[1] * x), e = s - h * (w[0] * x + w[1] * y + w[2] * z), l = 1 / Math.sqrt(a * a + c * c + d * d + e * e); q[0] = a * l; q[1] = c * l; q[2] = d * l; q[3] = e * l; }
    if (b.y - b.r > b.floorY + 0.5 && b.floorT++ < 12) return;               // high above the ground: look again a few steps later
    b.floorT = 0;
    const floor = b.floorY = floorAt(b.x, b.y, b.z);
    if (b.y - b.r > floor) return;
    if (b.round) {                                             // a ball: one point, rolls on and on
      if (v[1] < 0) { if (v[1] < -2.2 && !b.thud) { b.thud = true; onThud?.(b, -v[1]); } v[1] = v[1] < -0.7 ? -0.5 * v[1] : 0; } b.y = floor + b.round;
      const k = Math.min(1, 9 * dt), slow = 1 - 0.55 * dt; w[0] += (v[2] / b.round - w[0]) * k; w[2] += (-v[0] / b.round - w[2]) * k; w[1] *= slow; v[0] *= slow; v[2] *= slow;
      b.still = v[0] * v[0] + v[2] * v[2] + v[1] * v[1] < 0.004 ? b.still + dt : 0; if (b.still > 0.3 || b.age > 9) { live.delete(b); b.rest = clock; } return;
    }
    // corners against the ground: one impulse each, with friction
    const [i, j, k, l] = q, X0 = 1 - 2 * (j * j + k * k), X1 = 2 * (i * j + k * l), X2 = 2 * (i * k - j * l), Y0 = 2 * (i * j - k * l), Y1 = 1 - 2 * (i * i + k * k), Y2 = 2 * (j * k + i * l), Z0 = 2 * (i * k + j * l), Z1 = 2 * (j * k - i * l), Z2 = 1 - 2 * (i * i + j * j);
    let touch = 0, deep = 0; const fall = v[1];
    for (let c = 0; c < 8; c++) {
      const a = c & 1 ? half[0] : -half[0], e = c & 2 ? half[1] : -half[1], f = c & 4 ? half[2] : -half[2], ry = X1 * a + Y1 * e + Z1 * f, pen = floor - (b.y + ry);
      if (pen < 0) continue;
      const rx = X0 * a + Y0 * e + Z0 * f, rz = X2 * a + Y2 * e + Z2 * f; touch++; deep = Math.max(deep, pen);
      const vx = v[0] + w[1] * rz - w[2] * ry, vy = v[1] + w[2] * rx - w[0] * rz, vz = v[2] + w[0] * ry - w[1] * rx;
      if (vy >= 0) continue;
      const jn = -(1 + (vy < -1.2 ? 0.27 - 0.2 * b.heavy : 0)) * vy / (1 + inv * (rx * rx + rz * rz)), t = Math.sqrt(vx * vx + vz * vz), jt = Math.min(0.6 * jn, t / (1 + inv * (ry * ry + 0.3 * b.r * b.r))), jx = t > 1e-5 ? -vx / t * jt : 0, jz = t > 1e-5 ? -vz / t * jt : 0;
      v[0] += jx; v[1] += jn; v[2] += jz;
      w[0] += inv * (ry * jz - rz * jn); w[1] += inv * (rz * jx - rx * jz); w[2] += inv * (rx * jn - ry * jx);
    }
    b.y += deep * 0.6;
    if (touch) {
      if (fall < -2.2 && !b.thud) { b.thud = true; onThud?.(b, -fall); }
      for (let k = 0; k < 3; k++) w[k] *= 0.93 - 0.05 * b.heavy; b.still = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] < 0.12 && w[0] * w[0] + w[1] * w[1] + w[2] * w[2] < 1.2 ? b.still + dt : 0;
    }
    if (b.still > 0.22 && b.tips < 3 || b.over > 0) {      // a board or a mattress standing on its end is not at rest: it goes over, thin side down, or somebody has it in front of the camera until the round ends
      const tall = Math.abs(X1) * half[0] + Math.abs(Y1) * half[1] + Math.abs(Z1) * half[2], thin = Math.min(...half);
      if (tall > 1.7 * thin + 0.03 && tall > 0.07 || tall > 0.7 && tall > 1.2 * thin) {      // the second: a whole bed on its end, thick as it is, is as high as a door
        if (!(b.over > 0)) { b.tips++; b.over = 1.2; b.age = Math.min(b.age, 7 - b.over); } b.still = 0;
        const [n0, n1, n2] = half[0] === thin ? [X0, X1, X2] : half[1] === thin ? [Y0, Y1, Y2] : [Z0, Z1, Z2], push = (n1 < 0 ? -1 : 1) * 26 * dt; w[0] -= n2 * push; w[2] += n0 * push;
      } else b.over = 0;
      b.over -= dt;
    }
    if (b.still > 0.22 || b.age > 7) { live.delete(b); b.rest = clock; }
  }
  return {
    mesh, add, stats: () => ({ bodies: bodies.length, live: live.size, triangles: bodies.reduce((n, b) => n + b.n, 0), round: bodies.filter(b => b.round).length }),
    /** eye = the camera: a board that flies past right in front of it is left out for that moment. */
    update(dt, eye = null) {
      clock += dt; lens = eye; acc = Math.min(acc + dt, 0.1);
      const moving = [...live];
      for (; acc >= STEP; acc -= STEP) for (const b of live) step(b, STEP);
      for (const b of moving) if (b.delay <= 0) write(b);
      for (const b of unseen) if (!b.drawn) write(b); unseen = [];
      let gone = false; for (const b of bodies) if (b.rest >= 0 && clock - b.rest > b.stay) { b.s = Math.max(0, 1 - (clock - b.rest - b.stay) / 0.7); write(b); gone ||= !b.s; }      // sinks away
      if (gone) bodies = bodies.filter(b => b.s > 0);
      if (dirty.length) {
        dirty.sort((a, b) => a[0] - b[0]); let [a, e] = dirty[0]; const unit = 3 * STRIDE, put = () => buf.addUpdateRange(a * unit, (e - a) * unit); if (buf.updateRanges.length > 40) { buf.clearUpdateRanges(); a = 0; e = top; }
        for (const [p, q] of dirty) if (p > e + 24) { put(); a = p; e = q; } else e = Math.max(e, q);
        put(); buf.needsUpdate = true; dirty = [];
      }
      geometry.setDrawRange(0, top * 3); mesh.visible = bodies.length > 0;
    },
    /** The floor has changed: whatever rests in the box starts to fall. */
    wake(x0, z0, x1, z1) { for (const b of bodies) if (!live.has(b) && b.x > x0 && b.x < x1 && b.z > z0 && b.z < z1) { b.still = 0; b.age = 1; b.tips = b.over = 0; b.floorT = 99; b.rest = -1; b.thud = false; live.add(b); } },
    clear() { bodies = []; unseen = []; live.clear(); head = top = 0; geometry.setDrawRange(0, 0); mesh.visible = false; },
    dispose() { geometry.dispose(); },
  };
}

// ---- shapes -------------------------------------------------------------------------------------------------------
/** Finish a Geo into a triangle soup around the origin. */
export function soupOf(g, half) {
  const n = g.ni / 3, soup = new Float32Array(n * 3 * STRIDE);
  for (let i = 0; i < n * 3; i++) soup.set(g.v.subarray(g.idx[i] * STRIDE, (g.idx[i] + 1) * STRIDE), i * STRIDE);
  return { soup, n, half };
}
/** Flat irregular shard (drywall, tile, glass): polygon of radius r, thickness t, front and back in different paint. Lies in the local x-y plane. */
export function shardShape(rnd, r, t, front, back, stretch = 1, side = back, points = 4 + (rnd() * 3 | 0)) {
  const g = new Geo(64, true), k = points, pts = [];
  for (let i = 0; i < k; i++) { const a = (i + 0.15 + 0.7 * rnd()) / k * 6.283, q = r * (0.65 + 0.5 * rnd()); pts.push([Math.cos(a) * q * stretch, Math.sin(a) * q / stretch]); }
  const face = (z, n, [c, layer]) => { g.paint(c, layer); const s = layer === L.BRICK ? 1.33 : 1, i = pts.map(p => g.vert(p[0], p[1], z, 0, 0, n, p[0] * s, p[1] * s * (s > 1 ? 1.48 : 1))); for (let j = 2; j < k; j++) n > 0 ? g.tri(i[0], i[j - 1], i[j]) : g.tri(i[0], i[j], i[j - 1]); };
  face(t / 2, 1, front); face(-t / 2, -1, back);
  g.paint(...side);
  for (let i = 0; i < k; i++) { const p = pts[i], q = pts[(i + 1) % k], nx = q[1] - p[1], ny = p[0] - q[0], v = [[p, t / 2], [p, -t / 2], [q, -t / 2], [q, t / 2]].map(([e, z]) => g.vert(e[0], e[1], z, nx, ny, 0, e[0] + z, e[1])); g.tri(v[0], v[1], v[2]); g.tri(v[0], v[2], v[3]); }
  return soupOf(g, [r * 0.8 * stretch, r * 0.8 / stretch, Math.max(0.012, t / 2)]);
}
/** Board or lath with torn ends, along local x. */
export function plankShape(rnd, len, w, t, color, ends = 2, layer = L.GRAIN) {
  const g = new Geo(128, true); g.paint(color, layer); g.box(0, -w / 2, 0, len, w, t, 0);
  for (const s of ends === 2 ? [-1, 1] : ends === 1 ? [1] : []) g.at(s * len / 2, 0, 0, { rz: -s * Math.PI / 2 }, () => splinters(g, 0, 0, 0, w, t, 1, rnd() * 9999 | 0, w > 0.08 ? 3 : 2));
  return soupOf(g, [len / 2, w / 2, t / 2]);
}
/** Brick, stone or any other lump: a box without two equal corners. */
export function brickShape(rnd, len, h, d, color, layer = L.CONCRETE, wild = 1) {
  const g = new Geo(64, true), k = Array.from({ length: 8 }, () => [1 - rnd() * 0.24 * wild, 1 - rnd() * 0.12 * wild, 1 - rnd() * 0.24 * wild]);
  g.paint(color, layer); g.box(0, -h / 2, 0, len, h, d, 0);
  for (let i = 0, o = 0; i < g.n; i++, o += STRIDE) { const c = (g.v[o] > 0 ? 1 : 0) + (g.v[o + 1] > 0 ? 2 : 0) + (g.v[o + 2] > 0 ? 4 : 0); for (let q = 0; q < 3; q++) g.v[o + q] *= k[c][q]; }
  return soupOf(g, [len / 2, h / 2, d / 2]);
}

/**
 * Break a model (Parts of things.js) into the parts it is made of. Groups stay whole (a cushion, a drawer, a pot), long parts snap once or twice with a
 * ragged edge, crumbs stay with their neighbour. Returns [{ shape, at: [x, y, z] }], what one recognises first, at most `most` pieces and `tris` triangles.
 */
export function chunksOf(g, { rnd = Math.random, inside = '#ecc78f', wood = true, maxLen = 0.75, most = 60, tris: limit = 3000, rounds = 3 } = {}) {
  const V = i => g.v.slice(i * STRIDE, (i + 1) * STRIDE), units = new Map(), size = (lo, hi) => { const s = hi.map((v, k) => v - lo[k]).sort((a, b) => b - a); return s[0] * Math.max(s[1], 0.02); };
  for (const p of g.parts) {
    const key = p[2] ? `g${p[2]}` : units.size; let u = units.get(key); if (!u) units.set(key, u = { parts: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], n: 0, round: p[2] ? g.rounds.get(p[2]) : 0 });
    for (let i = p[0]; i < p[1]; i++) for (let k = 0, o = g.idx[i] * STRIDE; k < 3; k++) { const v = g.v[o + k]; if (v < u.lo[k]) u.lo[k] = v; if (v > u.hi[k]) u.hi[k] = v; }
    u.parts.push(p); u.n += (p[1] - p[0]) / 3;
  }
  let list = [...units.values()]; for (const u of list) { u.keep = u.round || (u.parts.length > 1 && Math.max(...u.hi.map((v, k) => v - u.lo[k])) < 0.75); u.score = size(u.lo, u.hi) + (u.round ? 9 : u.keep ? 0.35 : 0); }
  list.sort((a, b) => b.score - a.score); if (most < 30) list = list.slice(0, most * 2);      // phones: the parts that make it recognisable
  const done = [], crumbs = [];
  for (const u of list) {
    const soup = []; for (const [i0, i1] of u.parts) for (let i = i0; i < i1; i += 3) soup.push([V(g.idx[i]), V(g.idx[i + 1]), V(g.idx[i + 2])]);
    let bits = [soup];
    if (!u.keep && soup.length <= 120) for (let r = 0; r < rounds; r++) bits = bits.flatMap(tris => {
      const b = bounds(tris), s = b[1].map((v, k) => v - b[0][k]), ax = s.indexOf(Math.max(...s));
      if (s[ax] < maxLen * (0.8 + 0.5 * rnd())) return [tris];
      const n = [0, 0, 0], other = [0, 1, 2].filter(k => k !== ax); n[ax] = 1; for (const k of other) n[k] = (rnd() - 0.5) * 0.9 * Math.min(1, 0.4 / (s[k] + 0.1));
      const c = b[0].map((v, k) => v + s[k] / 2); c[ax] = b[0][ax] + s[ax] * (0.32 + 0.36 * rnd());
      return cut(tris, n, n[0] * c[0] + n[1] * c[1] + n[2] * c[2], inside, wood ? rnd : null).filter(t => t.length);
    });
    bits.sort((a, b) => b.length - a.length); for (const [nth, tris] of bits.entries()) { const b = bounds(tris), p = { rank: 0.55 ** nth, tris, b, c: b[0].map((v, k) => (v + b[1][k]) / 2), score: size(...b) + (u.round ? 9 : u.keep ? 0.35 : 0), keep: u.keep, round: u.round }; (p.keep || p.score > 0.035 ? done : crumbs).push(p); }
  }
  if (!done.length) done.push(...crumbs.splice(0, 6));
  for (const s of crumbs) { let best = null, d = 0.5; for (const p of done) { if (p.keep) continue; const e = Math.hypot(...p.c.map((v, k) => v - s.c[k])); if (e < d && p.tris.length + s.tris.length < 260) { d = e; best = p; } } if (best) best.tris.push(...s.tris); }
  done.sort((a, b) => b.score * b.rank - a.score * a.rank); const out = []; let sum = 0;
  for (const { tris, c, b, round } of done) {
    if (out.length >= most) break; if (sum + tris.length > limit && out.length) continue; sum += tris.length;
    const soup = new Float32Array(tris.length * 3 * STRIDE); let o = 0;
    for (const t of tris) for (const v of t) { soup.set(v, o); soup[o] -= c[0]; soup[o + 1] -= c[1]; soup[o + 2] -= c[2]; o += STRIDE; }
    out.push({ at: c, shape: { soup, n: tris.length, round, half: round ? [round, round, round] : b[1].map((v, k) => Math.max(0.012, (v - b[0][k]) / 2)) } });
  }
  return out;
}
function bounds(tris) { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of tris) for (const v of t) for (let k = 0; k < 3; k++) { if (v[k] < lo[k]) lo[k] = v[k]; if (v[k] > hi[k]) hi[k] = v[k]; } return [lo, hi]; }
const paper = new Geo(4);
/** Cut a convex part by the plane n.p = d and close both halves with its inside; with dice: splinters stand out of the break. */
function cut(tris, n, d, color, rnd) {
  const out = [[], []], loop = [], c = paper.paint(color).c;
  const side = v => n[0] * v[0] + n[1] * v[1] + n[2] * v[2] - d;
  for (const t of tris) {
    const s = t.map(side);
    if (s[0] >= 0 && s[1] >= 0 && s[2] >= 0) { out[1].push(t); continue; } if (s[0] <= 0 && s[1] <= 0 && s[2] <= 0) { out[0].push(t); continue; }
    for (const k of [0, 1]) {
      const poly = [], sg = k ? 1 : -1;
      for (let i = 0; i < 3; i++) {
        const p = t[i], q = t[(i + 1) % 3], a = s[i] * sg, b = s[(i + 1) % 3] * sg;
        if (a >= 0) poly.push(p);
        if (a * b < 0) { const f = a / (a - b), m = p.map((v, j) => v + (q[j] - v) * f); poly.push(m); if (k) loop.push(m); }
      }
      for (let i = 2; i < poly.length; i++) out[k].push([poly[0], poly[i - 1], poly[i]]);
    }
  }
  if (loop.length > 2 && out[0].length && out[1].length) {
    const m = [0, 1, 2].map(k => loop.reduce((a, v) => a + v[k], 0) / loop.length), e = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = [e[1] * n[2] - e[2] * n[1], e[2] * n[0] - e[0] * n[2], e[0] * n[1] - e[1] * n[0]], w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    let ring = loop.map(v => { const r = [0, 1, 2].map(k => v[k] - m[k]); return [Math.atan2(r[0] * w[0] + r[1] * w[1] + r[2] * w[2], r[0] * u[0] + r[1] * u[1] + r[2] * u[2]), v]; }).sort((a, b) => a[0] - b[0]); ring = ring.filter((r, i) => !i || r[0] - ring[i - 1][0] > 1e-4).map(r => r[1]);
    const mk = (v, s) => [v[0], v[1], v[2], n[0] * s, n[1] * s, n[2] * s, ...c, v[0], v[1], rnd ? L.GRAIN : 0, 0, 0], tip = (p, q, s) => { const k = 0.3 + 0.4 * rnd(), l = (0.03 + 0.1 * rnd()) * s; return [0, 1, 2].map(i => p[i] + (q[i] - p[i]) * k + (m[i] - p[i]) * 0.12 + n[i] * l); };
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length], wide = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) > 0.03;
      for (const s of [1, -1]) {
        const t = out[s > 0 ? 0 : 1], P = rnd && wide && rnd() < 0.75 ? tip(p, q, s) : null; if (!P) { t.push(s > 0 ? [mk(m, 1), mk(p, 1), mk(q, 1)] : [mk(m, -1), mk(q, -1), mk(p, -1)]); continue; }
        t.push(...(s > 0 ? [[mk(m, 1), mk(p, 1), mk(P, 1)], [mk(m, 1), mk(P, 1), mk(q, 1)], [mk(p, 1), mk(q, 1), mk(P, 1)]] : [[mk(m, -1), mk(P, -1), mk(p, -1)], [mk(m, -1), mk(q, -1), mk(P, -1)], [mk(p, -1), mk(P, -1), mk(q, -1)]]));
      }
    }
  }
  return out;
}
/** Pour a chunk into a Geo, turned about y by `yaw` and laid down so that its shortest side is upright, its underside at y. */
export function lay(g, { soup, half, round }, x, y, z, yaw, tilt = 0) {
  const low = half.indexOf(Math.min(...half)), H = Math.PI / 2; let lift = round ?? half[low];
  g.at(x, y + lift, z, { ry: yaw, rx: tilt }, () => g.at(0, 0, 0, round ? { rx: tilt * 5 } : low === 1 ? {} : low === 0 ? { rz: H } : { rx: H }, () => {
    const was = [g.c, g.layer, g.size, g.sway]; g.size = 1; g.sway = 0;
    for (let i = 0; i < soup.length; i += STRIDE * 3) { let first = 0; for (let k = 0, o = i; k < 3; k++, o += STRIDE) { g.c = soup.subarray(o + 6, o + 9); g.layer = soup[o + 11]; const at = g.vert(soup[o], soup[o + 1], soup[o + 2], soup[o + 3], soup[o + 4], soup[o + 5], soup[o + 9], soup[o + 10]); if (!k) first = at; } g.tri(first, first + 1, first + 2); }
    [g.c, g.layer, g.size, g.sway] = was;
  }));
}
