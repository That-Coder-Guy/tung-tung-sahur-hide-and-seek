// Furniture and hiding places as solid things: nobody looks through one from any side, cloth and cushions have their right side out, taps and lamps stay round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rng } from '../public/js/shared/constants.js';
import { Geo, STRIDE } from '../public/js/render/world-geo.js';
import { roomStyle, pillow, stuffed, lampshade } from '../public/js/render/props-kit.js';
import { HOME_MODELS } from '../public/js/render/props-home.js';
import { SPOT_MODELS } from '../public/js/render/props-spots.js';
import { closedKit } from '../public/js/render/open-boxes.js';

const MODELS = { ...SPOT_MODELS, ...HOME_MODELS };
/** The rooms in which the generator puts a thing; 'kid' = a child's bedroom, '' = the garden. */
const ROOMS = {
  bed: ['bedroom', 'kid'], wardrobe: ['bedroom', 'hall'], closet: ['bedroom', 'kitchen'], bathtub: ['bathroom'], laundry: ['bathroom'], sofa: ['living'], armchair: ['living', 'bedroom'], chair: ['dining', 'study'], table: ['dining', 'kitchen', 'study', ''],
  coffeetable: ['living'], counter: ['kitchen', 'bathroom'], stove: ['kitchen'], fridge: ['kitchen'], toilet: ['bathroom'], sink: ['kitchen', 'bathroom'], washer: ['laundry'], bookshelf: ['living', 'hall', 'dining', 'kitchen'], dresser: ['bedroom', 'kid'],
  nightstand: ['bedroom', 'kid'], tv: ['living'], plant: ['living'], bin: [''], doghouse: [''],
};
function build(type, room, seed, dice, low) {
  const kid = room === 'kid', kind = kid ? 'bedroom' : room, g = new Geo(8192, low), glow = new Geo(1024, low), style = { ...roomStyle({ seed, rooms: kind ? [{ kind }] : [], props: [], stairs: [], storeys: 1 }, kind ? 0 : -1), dice, kid };
  MODELS[type](g, { rnd: rng(seed), room: kind || undefined, style, glow, halo() {}, outdoor: !kind, hue: [1, 1, 1], wall: true, storey: seed & 1, left: null, right: null, nth: seed, seats: [[-0.5, -0.75], [0.5, 0.75]], ...closedKit(g) });
  return g;
}
const SIDES = { back: (x, y, z) => [x, y, -z], front: (x, y, z) => [-x, y, z], left: (x, y, z) => [z, y, x], right: (x, y, z) => [-z, y, -x], above: (x, y, z) => [-x, z, -y] }, STEP = 0.04, OFF = [0.0137, 0.0171];
/** Share of what one sees from far away on one side that is the inside of something, or nothing where a face is missing. */
function inside(g, turn) {
  const near = new Map(), v = g.v;
  for (let t = 0; t < g.ni; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => { const o = g.idx[t + k] * STRIDE; return turn(v[o], v[o + 1], v[o + 2]); }), D = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), wrong = D < 0 && !(g.flags[t / 3] & 2) ? 1 : 0;
    if (Math.abs(D) < 1e-9) continue;
    const lo = k => Math.ceil((Math.min(a[k], b[k], c[k]) - OFF[k]) / STEP), hi = k => Math.floor((Math.max(a[k], b[k], c[k]) - OFF[k]) / STEP);
    for (let i = lo(0); i <= hi(0); i++) for (let j = lo(1); j <= hi(1); j++) {
      const x = i * STEP + OFF[0], y = j * STEP + OFF[1], p = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / D, q = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / D;
      if (p < 0 || q < 0 || p + q > 1) continue;
      const d = a[2] + p * (b[2] - a[2]) + q * (c[2] - a[2]), key = i * 4096 + j, was = near.get(key); if (!was || d < was[0]) near.set(key, [d, wrong]);
    }
  }
  let n = 0; for (const [, w] of near.values()) n += w;
  return n / Math.max(1, near.size);
}

test('furniture has all its sides: from no direction does one look into a thing that is shut', () => {
  const seen = [];
  for (const [type, rooms] of Object.entries(ROOMS)) for (const room of rooms) for (const low of [false, true]) for (const [seed, dice] of [[1, 0.1], [2, 0.7]]) {
    const g = build(type, room, seed, dice, low);
    for (const [name, turn] of Object.entries(SIDES)) { if (name === 'above' && type === 'closet') continue; const k = inside(g, turn); if (k > 0.02) seen.push(`${type} in ${room || 'garden'} (${low ? 'low' : 'high'}) from ${name}: ${(k * 100).toFixed(1)} %`); }          // the closet ends at the ceiling
  }
  assert.deepEqual(seen, []);
});

test('light falls on the right side: normals point the way the faces do', () => {
  const wrong = [];
  for (const [type, rooms] of Object.entries(ROOMS)) for (const room of rooms) for (const low of [false, true]) {
    const g = build(type, room, 2, 0.7, low), v = g.v;
    for (let t = 0; t < g.ni; t += 3) {
      const [a, b, c] = [0, 1, 2].map(k => g.idx[t + k] * STRIDE), e = (p, q) => [0, 1, 2].map(k => v[q + k] - v[p + k]), u = e(a, b), w = e(a, c), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
      if (l < 0.006) continue;                    // smaller than 5 x 6 cm: nobody sees it
      if ([a, b, c].filter(p => (n[0] * v[p + 3] + n[1] * v[p + 4] + n[2] * v[p + 5]) / l < -0.05).length > 1) { wrong.push(`${type} in ${room || 'garden'} (${low ? 'low' : 'high'})`); break; }
    }
  }
  assert.deepEqual(wrong, []);
});

test('a cushion is a closed bag, full in the middle and flat at its seam', () => {
  for (const low of [false, true]) {
    const g = new Geo(256, low); g.paint('#808080'); stuffed(g, 0.4, 0.4, 0.15);
    const at = Array.from({ length: g.n }, (_, i) => [...g.v.slice(i * STRIDE, i * STRIDE + 3)]), seam = at.filter(p => Math.hypot(p[0], p[1]) > 0.17 && Math.abs(p[2]) < 1e-6), key = i => at[i].map(n => n.toFixed(4)).join();
    assert.ok(Math.max(...at.map(p => Math.abs(p[2]))) > 0.04, 'thick'); assert.ok(seam.length >= 24, 'flat round its edge');
    const edges = new Map(); for (let t = 0; t < g.ni; t += 3) for (let k = 0; k < 3; k++) { const a = key(g.idx[t + k]), b = key(g.idx[t + (k + 1) % 3]); edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1); }
    for (const e of edges.keys()) assert.ok(edges.has(e.split('|').reverse().join('|')), `open at ${e}`);
    const p = new Geo(256, low); pillow(p, 0, 1, 0, 0.6, 0.1, 0.36, '#808080'); assert.ok(p.triangles <= 64, `${p.triangles} triangles`);
  }
});

test('lampshades are round and brightest around the bulb', () => {
  for (const low of [false, true]) {
    const g = new Geo(256, low); lampshade(g, 0, 1, 0, 0.13, 0.09, 0.19);
    const points = new Set(), red = []; for (let i = 0; i < g.n; i++) { const o = i * STRIDE, y = g.v[o + 1] - 1; if (y < 1e-4) points.add(`${g.v[o].toFixed(3)},${g.v[o + 2].toFixed(3)}`); red.push([y, g.v[o + 6]]); }
    assert.ok(points.size >= 12, `${points.size} corners`); const mid = red.reduce((m, r) => (r[1] > m[1] ? r : m)); assert.ok(mid[0] > 0.04 && mid[0] < 0.12, `brightest at ${mid[0]}`); assert.ok(red.every(r => r[1] > 0.3 && Number.isFinite(r[1])));
  }
});
