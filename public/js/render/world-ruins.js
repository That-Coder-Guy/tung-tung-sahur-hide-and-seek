// What a hole looks like: broken brick or timber sections where standing walls, hedges and roofs meet a gap, and the
// stumps of trees, lamp posts and cars. Rebuilt from the current damage whenever something new breaks; both builders are
// generators that pause often, because a shock wave breaks something new every few frames.
import { CELL, GRID, WALL_H, STRUCT, rng } from '../shared/constants.js';
import { LAYER } from './world-textures.js';
import { extents, isWallish } from './world-house.js';
import { hedgeSide } from './world-yard.js';
import { SHED, LOUD, WHITE, INK, CHROME } from './world-look.js';

const N = GRID, SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function* buildRuins(g, level, survey, damage) {
  const { struct } = level;
  for (let i = 0; i < N * N; i++) {
    if (!damage.gone(i)) continue;
    const x = i % N, z = (i / N) | 0, rnd = rng(i * 31 + 7);
    for (const [dx, dz] of SIDES) {
      const j = i + dx + dz * N;
      if (damage.gone(j)) continue;
      if (struct[i] === STRUCT.HEDGE) { if (struct[j] === STRUCT.HEDGE) hedgeSide(g, x + dx, z + dz, -dx, -dz, rnd); continue; }
      if (!isWallish(struct[j])) continue;
      const shed = survey.buildings[survey.comp[j]].shed, ry = dx ? -dx * Math.PI / 2 : dz > 0 ? Math.PI : 0;      // local +z = into the gap
      g.at((x + 0.5 + dx / 2) * CELL, 0, (z + 0.5 + dz / 2) * CELL, { ry }, () => { for (const [y0, y1] of extents(struct[j])) section(g, y0, y1, shed, rnd); });
    }
    yield;
  }
  for (const p of level.props) {
    const id = damage.prop[p.id];
    if (id >= 0 && damage.isBroken(id) && STUMPS[p.type]) { g.at(p.x, 0, p.z, { ry: p.rot * Math.PI / 2 }, () => STUMPS[p.type](g, rng(p.id * 13 + 1))); yield; }
  }
}
/** End of a torn wall: plaster skins on both faces, brick core with jutting stones (or shed boards on a post). */
function section(g, y0, y1, shed, rnd) {
  const h = y1 - y0, half = CELL / 2;
  g.paint(shed ? SHED.post : '#cf5c55', shed ? LAYER.GRAIN : LAYER.BRICK);
  g.quad([-half, y0, 0.002], [half, y0, 0.002], [half, y1, 0.002], [-half, y1, 0.002], [[0, y0], [CELL, y0], [CELL, y1], [0, y1]]);
  if (shed) {
    g.paint(SHED.wall, LAYER.GRAIN); g.box(0, y0, 0.03, 0.12, h, 0.1, 0, 'f');
    for (let y = y0; y < y1 - 0.05; y += 0.2) for (const s of [-1, 1]) g.box(s * 0.235, y + 0.01, 0.02 + rnd() * 0.05, 0.03, 0.18, 0.06 + rnd() * 0.2, 0, 'f');
    return;
  }
  for (let y = y0; y < y1 - 0.03;) {             // ragged plaster edge
    const t = Math.min(y1 - y, 0.1 + rnd() * 0.2);
    g.paint('#fff0fa', LAYER.PLASTER); for (const s of [-1, 1]) { const d = 0.02 + rnd() * 0.1; g.box(s * 0.236, y, d / 2, 0.034, t, d, 0, 'f'); }
    y += t;
  }
  for (let y = y0 + rnd() * 0.05, row = 0; y < y1 - 0.1; y += 0.145, row++) for (const s of row % 2 ? [-0.1, 0.1] : [0]) {
    if (rnd() < 0.25) continue;
    const d = 0.05 + rnd() * rnd() * 0.24;
    g.paint(['#e2705a', '#cf5c55', '#f08a6a', '#b84a50'][Math.floor(rnd() * 4)], LAYER.CONCRETE); g.box(s + (rnd() - 0.5) * 0.03, y, d / 2, 0.2, 0.125, d, 0, 'f');
  }
}
/** Closes the attic where roof squares are missing: boarded sections up to the slope, with rafter ends. */
export function* buildRoofRuins(g, building, damage) {
  const { W, inside, owner, X, Z, H } = building.roof;
  for (let i = W; i < W * W - W; i++) {
    if (!inside[i] || !damage.isBroken(owner[i])) continue;
    const rnd = rng(i * 17 + 3);
    yield;
    // [neighbour, lattice corners of the shared edge ordered so that the face looks into the gap]
    for (const [j, a, b] of [[i + 1, i + 1, i + W + 1], [i - 1, i + W, i], [i + W, i + W + 1, i + W], [i - W, i, i + 1]]) {
      if (!inside[j] || damage.isBroken(owner[j])) continue;
      const P = [X(a), Z(a)], Q = [X(b), Z(b)], ha = H(a), hb = H(b);
      g.paint('#d9a088', LAYER.PLANKS); g.quad([P[0], WALL_H, P[1]], [Q[0], WALL_H, Q[1]], [Q[0], hb, Q[1]], [P[0], ha, P[1]], [[0, 0], [CELL, 0], [CELL, hb - WALL_H], [0, ha - WALL_H]]);
      const mx = (P[0] + Q[0]) / 2, mz = (P[1] + Q[1]) / 2, len = 0.15 + rnd() * 0.35, dx = Math.sign(i % W - j % W), dz = dx ? 0 : Math.sign(i - j);
      g.paint('#e0a07a', LAYER.GRAIN);           // joist and rafter stubs reaching into the hole
      for (const y of [WALL_H + 0.02, (ha + hb) / 2 - 0.14]) if (rnd() < 0.8) g.box(mx + dx * len / 2, y, mz + dz * len / 2, dx ? len : 0.09, 0.11, dz ? len : 0.09, 0);
    }
  }
}
const STUMPS = {
  tree(g, rnd) {
    g.paint('#8a567a', LAYER.GRAIN); g.lathe(0, 0, 0, [[0.34, 0], [0.24, 0.12], [0.2, 0.34]], 10); g.paint('#e0b98a', LAYER.GRAIN); g.cyl(0, 0.3, 0, 0.19, 0.19, 0.05, 10);
    for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283; g.tube([[Math.cos(a) * 0.15, 0.3, Math.sin(a) * 0.15], [Math.cos(a) * 0.17, 0.42 + rnd() * 0.2, Math.sin(a) * 0.17]], [0.045, 0.004], 4); }
  },
  lamp(g) { g.paint(LOUD.violet); g.lathe(0, 0, 0, [[0.16, 0], [0.16, 0.08], [0.1, 0.14], [0.09, 0.34], [0.06, 0.42]], 12, { capEnd: true }); },
  car(g) {                                         // flattened chassis on its wheels
    g.paint(INK); g.box(0, 0.1, 0, 1.5, 0.12, 3.4, 0.03); g.paint(CHROME); g.box(0, 0.22, -1.2, 0.7, 0.16, 0.6, 0.04);
    for (const [x, z, t] of [[-0.8, -1.18, 0.3], [0.8, -1.18, -0.25], [-0.8, 1.18, 0.1], [0.82, 1.2, 1.35]]) g.at(x, 0.16, z, { rz: t }, () => { g.paint(INK); g.cyl(0, -0.12, 0, 0.31, 0.31, 0.22, 16); g.paint(WHITE); g.cyl(0, 0.09, 0, 0.18, 0.18, 0.03, 14); });
  },
};
