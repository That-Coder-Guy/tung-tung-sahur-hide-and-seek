// Decodes the level grid into house geometry: floors, wallpapered walls, skirting, trims, windows, door frames,
// ceilings and hipped roofs. Everything lands in the shared `Geo` builders and is merged by material.
import { CELL, GRID, WALL_H, DOOR_H, SILL_H, WINDOW_TOP, FLOOR, STRUCT, rng } from '../shared/constants.js';
import { LAYER } from './world-textures.js';
import { TRIM, DOORWAY, WHITE, INK, LOUD, SHED, HOUSE_PAINT, ROOM_PAINT, FLOOR_PAINT, CARPETS } from './world-look.js';

const N = GRID, S = STRUCT;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const isWallish = s => s === S.WALL || s === S.WINDOW || s === S.DOOR;
/** Facts about the grid that several builders need. */
export function surveyLevel(level) {
  const { struct, roomId, rooms } = level, comp = new Int16Array(N * N).fill(-1), buildings = [];
  for (let i = 0; i < N * N; i++) {              // connected blocks of walls + rooms = one building with one roof
    if (comp[i] >= 0 || !(isWallish(struct[i]) || roomId[i] >= 0)) continue;
    const id = buildings.length, cells = [i], kinds = new Set();
    comp[i] = id;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], x = c % N, z = (c / N) | 0;
      if (roomId[c] >= 0) kinds.add(rooms[roomId[c]].kind);
      for (const [dx, dz] of SIDES) {
        const X = x + dx, Z = z + dz, j = X + Z * N;
        if (X >= 0 && Z >= 0 && X < N && Z < N && comp[j] < 0 && (isWallish(struct[j]) || roomId[j] >= 0)) { comp[j] = id; cells.push(j); }
      }
    }
    buildings.push({ id, cells, shed: [...kinds].every(k => k === 'shed') });
  }
  const seenKinds = {}, variant = rooms.map(r => (seenKinds[r.kind] = (seenKinds[r.kind] ?? -1) + 1));
  const rnd = rng(level.seed ^ 0x51ed), paint = HOUSE_PAINT[Math.floor(rnd() * HOUSE_PAINT.length)];
  const shift = Math.floor(rnd() * 4);
  return {
    comp, buildings, paint,
    roomPaint: id => { const set = ROOM_PAINT[rooms[id].kind] ?? ROOM_PAINT.hall; return set[(variant[id] + shift) % set.length]; },
    floorPaint: (kind, id) => {
      const [layer, color] = FLOOR_PAINT[kind], set = kind === FLOOR.CARPET && id >= 0 && CARPETS[rooms[id].kind];
      return [layer, set ? set[(variant[id] + shift) % set.length] : color];
    },
    outdoor: i => struct[i] !== S.WALL && struct[i] !== S.WINDOW && struct[i] !== S.DOOR && roomId[i] < 0,
  };
}

/** Merge equal keys into rectangles: cb(x0, z0, x1, z1, key) in cells, exclusive ends. key(i) null = skip. */
export function greedy(key, cb) {
  const done = new Uint8Array(N * N);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const i = x + z * N, k = done[i] ? null : key(i);
    if (k === null) continue;
    let w = 1, h = 1;
    while (x + w < N && !done[i + w] && key(i + w) === k) w++;
    grow: for (; z + h < N; h++) for (let q = 0; q < w; q++) if (done[i + q + h * N] || key(i + q + h * N) !== k) break grow;
    for (let q = 0; q < h; q++) done.fill(1, i + q * N, i + q * N + w);
    cb(x, z, x + w, z + h, k);
  }
}
/** Horizontal rectangle facing up (or down) with world-space texture coordinates. */
export function slab(g, x0, z0, x1, z1, y, down = false) {
  const p = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]];
  if (down) p.reverse();
  g.quad(...p, p.map(q => [q[0], -q[2]]));
}

export function buildFloors(g, level, survey) {
  const { struct, roomId, floor } = level;
  const roomAt = i => {                          // door cells borrow a neighbouring room so thresholds match
    if (roomId[i] >= 0 || struct[i] !== S.DOOR && struct[i] !== S.WINDOW) return roomId[i];
    return Math.max(...[1, -1, N, -N].map(d => roomId[i + d] ?? -1));
  };
  g.paint('#a79fc0', LAYER.CONCRETE);            // bare screed under the walls, seen once they are smashed
  greedy(i => (struct[i] === S.WALL ? 1 : null), (x0, z0, x1, z1) => slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, 0.005));
  greedy(i => (survey.comp[i] < 0 && floor[i] !== FLOOR.PATIO || struct[i] === S.WALL ? null : floor[i] * 1000 + roomAt(i) + 1), (x0, z0, x1, z1, k) => {
    const kind = Math.floor(k / 1000), room = k % 1000 - 1, [layer, color] = survey.floorPaint(kind, room);
    g.paint(color, layer);
    slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, room < 0 && kind === FLOOR.PATIO ? 0.02 : 0.005);
  });
}

/** Vertical extents of the solid part of a wall-like cell. */
export const extents = s => (s === S.WALL ? [[0, WALL_H]] : s === S.WINDOW ? [[0, SILL_H], [WINDOW_TOP, WALL_H]] : [[DOOR_H, WALL_H]]);

export function buildWalls(g, level, survey, damage) {
  const { struct, roomId } = level;
  const looks = [{ bands: [[WALL_H, LAYER.FLAT, TRIM]], reveal: true }];     // look 0 = painted reveals inside openings
  const ids = new Map();
  const lookId = (key, make) => { if (!ids.has(key)) { ids.set(key, looks.length); looks.push(make()); } return ids.get(key); };
  const outside = shed => lookId(shed ? 'shedOut' : 'houseOut', () => (shed
    ? { bands: [[WALL_H, LAYER.PLANKS, SHED.wall]], out: true }
    : { bands: [[0.35, LAYER.BRICK, survey.paint.base], [WALL_H, LAYER.SIDING, survey.paint.wall]], out: true, rail: 0.35 }));

  // One vertical face strip per exposed cell side; equal neighbours along the wall are joined into long quads.
  for (const [dx, dz] of SIDES) {
    const alongX = dz !== 0;
    for (let line = 0; line < N; line++) {
      let run = null;
      const cell = k => (alongX ? k + line * N : line + k * N), solid = i => i >= 0 && i < N * N && isWallish(struct[i]);
      // a moulding shows its end only where the wall itself ends, not where it runs on or into another wall
      const ends = (from, to) => [from - 1, to].map(k => k >= 0 && k < N && !solid(cell(k)) && !solid(cell(k) + dx + dz * N));
      const flush = end => { g.tag = run?.tag; if (run) for (const [y0, y1] of run.segs) wallRun(g, looks[run.look], alongX, dx, dz, line, run.start, end, y0, y1, ends(run.start, end)); run = null; };
      for (let k = 0; k <= N; k++) {
        const x = alongX ? k : line, z = alongX ? line : k, i = x + z * N;
        let segs = null, look = 0;
        if (k < N && isWallish(struct[i])) {
          const X = x + dx, Z = z + dz, j = X + Z * N, inside = X >= 0 && Z >= 0 && X < N && Z < N;
          segs = extents(struct[i]);
          if (inside && isWallish(struct[j])) segs = subtract(segs, extents(struct[j]));
          else look = inside && roomId[j] >= 0 ? lookId(`r${roomId[j]}`, () => survey.roomPaint(roomId[j])) : outside(survey.buildings[survey.comp[i]].shed);
        }
        const tag = k < N ? damage.tag(damage.at[i]) : 0, key = segs?.length ? `${look}|${segs}|${tag}` : '';
        if (run && run.key !== key) flush(k);
        if (key && !run) run = { key, segs, look, tag, start: k };
      }
    }
  }
  // tops of sills, undersides of lintels, caps seen when the roof is lifted off
  const flat = (test, y, down) => greedy(i => (test(struct[i]) ? damage.tag(damage.at[i]) : null), (x0, z0, x1, z1, tag) => { g.tag = tag; slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, y, down); });
  g.paint(TRIM); flat(s => s === S.WINDOW, SILL_H); flat(s => s === S.WINDOW, WINDOW_TOP, true); flat(s => s === S.DOOR, DOOR_H, true);
  g.paint('#4a2f78'); flat(isWallish, WALL_H);
  g.paint('#c98a70', LAYER.PLANKS);              // attic boards above the walls, seen through holes
  greedy(i => (isWallish(struct[i]) ? damage.tag(damage.roofAt[i]) : null), (x0, z0, x1, z1, tag) => { g.tag = tag; slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, WALL_H, true); });
  cornerBoards(g, level, survey, damage);
  g.tag = 0;
}
function subtract(segs, cut) {
  let out = segs;
  for (const [c0, c1] of cut) out = out.flatMap(([a, b]) => (c1 <= a || c0 >= b ? [[a, b]] : [[a, Math.min(b, c0)], [Math.max(a, c1), b]].filter(([p, q]) => q - p > 1e-6)));
  return out;
}
function wallRun(g, look, alongX, dx, dz, line, k0, k1, y0, y1, ends) {
  const a = k0 * CELL, b = k1 * CELL, side = dx + dz, face = (line + (side > 0 ? 1 : 0)) * CELL, uvSide = side * (alongX ? 1 : -1);
  const at = (t, y, out = 0) => (alongX ? [t, y, face + out * side] : [face + out * side, y, t]);
  const [p, q] = uvSide > 0 ? [a, b] : [b, a];   // counter-clockwise seen from the open side
  let from = 0;
  for (const [to, layer, color] of look.bands) {
    const lo = Math.max(y0, from), hi = Math.min(y1, to);
    from = to;
    if (hi - lo < 1e-6) continue;
    g.paint(color, layer);
    g.quad(at(p, lo), at(q, lo), at(q, hi), at(p, hi), [[p * uvSide, lo], [q * uvSide, lo], [q * uvSide, hi], [p * uvSide, hi]]);
  }
  if (look.reveal) return;
  // thin mouldings: skirting, chair rail, cornice
  const [endP, endQ] = uvSide > 0 ? ends : [ends[1], ends[0]];
  const strip = (y, h, t, color) => {
    if (y < y0 - 1e-6 || y + h > y1 + 1e-6) return;
    g.paint(color); g.cast = false;
    const A = at(p, y, t), B = at(q, y, t), D = at(p, y + h, t), E = at(q, y + h, t);
    g.quad(A, B, E, D);
    if (y + h < WALL_H - 0.01) g.quad(D, E, at(q, y + h), at(p, y + h));      // only the edges that eyes can get to see
    if (y > 1.5) g.quad(at(p, y), at(q, y), B, A);
    if (endP) g.quad(at(p, y), A, D, at(p, y + h));
    if (endQ) g.quad(B, at(q, y), at(q, y + h), E);
    g.cast = true;
  };
  if (look.out) { if (look.rail) strip(look.rail, 0.06, 0.035, TRIM); return; }
  if (look.bare) return;
  strip(0, 0.13, 0.022, TRIM);
  if (look.rail) strip(look.rail, 0.05, 0.03, TRIM);
  strip(WALL_H - 0.09, 0.09, 0.05, TRIM);
}
/** White boards on the outer corners of the house. */
function cornerBoards(g, level, survey, damage) {
  const out = (x, z) => x < 0 || z < 0 || x >= N || z >= N || survey.outdoor(x + z * N);
  for (const b of survey.buildings) for (const i of b.cells) {
    if (level.struct[i] !== S.WALL) continue;
    const x = i % N, z = (i / N) | 0;
    g.tag = damage.tag(damage.at[i]);
    for (const sx of [1, -1]) for (const sz of [1, -1]) if (out(x + sx, z) && out(x, z + sz)) {
      g.paint(b.shed ? SHED.post : TRIM, LAYER.FLAT);
      g.box((x + (sx > 0 ? 1 : 0)) * CELL - sx * 0.05, 0, (z + (sz > 0 ? 1 : 0)) * CELL - sz * 0.05, 0.16, WALL_H, 0.16, 0, 'bt');
    }
  }
}

/** Is the wall cell run of an opening bordered by at least `len` metres of plain outer wall on this side? */
function clearWall(level, survey, o, side, out, len) {
  const alongX = o.axis === 'x', t = (alongX ? o.x : o.z) + side * o.w / 2, fix = Math.floor((alongX ? o.z : o.x) / CELL);
  for (let d = 0.25; d < len; d += CELL) {
    const k = Math.floor((t + side * d) / CELL), x = alongX ? k : fix, z = alongX ? fix : k, ox = alongX ? x : x + out, oz = alongX ? z + out : z;
    if (level.struct[x + z * N] !== S.WALL || ox < 0 || oz < 0 || ox >= N || oz >= N || !survey.outdoor(ox + oz * N) || level.struct[ox + oz * N] !== S.OPEN) return false;
  }
  return true;
}
/** +1/-1 = which side of an opening (across the wall) is outdoors, 0 = neither. */
export function outerSide(survey, o) {
  const cx = Math.floor(o.x / CELL - 1e-6), cz = Math.floor(o.z / CELL - 1e-6), dx = o.axis === 'x' ? 0 : 1, dz = 1 - dx;
  for (const s of [1, -1]) {
    const x = cx + dx * s, z = cz + dz * s;
    if (x < 0 || z < 0 || x >= N || z >= N || survey.outdoor(x + z * N)) return s;
  }
  return 0;
}

/** Frames, open casements, curtains and flower boxes. `glass` collects the panes. */
export function buildWindows(g, glass, level, survey, damage, rnd) {
  for (const o of level.windows) {
    const out = outerSide(survey, o), H = WINDOW_TOP - SILL_H, w = o.w;
    // local frame: x along the wall, -z = outdoors
    const ry = o.axis === 'x' ? (out > 0 ? Math.PI : 0) : (out > 0 ? -Math.PI / 2 : Math.PI / 2), flip = o.axis === 'x' ? (out > 0 ? -1 : 1) : (out > 0 ? 1 : -1);
    const room = level.roomId[Math.floor(o.x / CELL - (o.axis === 'z' ? out : 0)) + Math.floor(o.z / CELL - (o.axis === 'x' ? out : 0)) * N];
    const shed = level.rooms[room]?.kind === 'shed';
    // what falls when: the frame with any of its cells, dressings also with the wall next to the opening
    const alongX = o.axis === 'x', cellAt = t => Math.floor((alongX ? o.x + t : o.x) / CELL) + Math.floor((alongX ? o.z : o.z + t) / CELL) * N, own = [];
    for (let t = -w / 2 + 0.25; t < w / 2; t += CELL) own.push(damage.at[cellAt(t)]);
    const beside = s => damage.at[cellAt(s * flip * (w / 2 + 0.25))], frame = damage.any(own), dressing = damage.any([...own, beside(1), beside(-1)]);
    damage.use(frame);
    g.at(o.x, 0, o.z, { ry }, () => {
      g.paint(shed ? SHED.post : TRIM);
      for (const z of [-0.26, 0.26]) {
        const wallSide = z < 0 ? 'k' : 'f';
        for (const s of [-1, 1]) g.box(s * (w / 2 + 0.05), SILL_H - 0.02, z, 0.1, H + 0.04, 0.06, 0, 'bt' + wallSide);
        g.box(0, WINDOW_TOP, z, w + 0.26, 0.09, 0.08, 0, wallSide);
        g.box(0, SILL_H - 0.07, z * 1.1, w + 0.3, 0.075, 0.14, 0, wallSide);
      }
      if (out === 0) return;
      const n = w > 1.2 ? 2 : 1, pane = w / 2;
      for (const s of [-1, 1]) {
        if (!clearWall(level, survey, o, s * flip, out, pane)) continue;
        // casement folded back against the outer wall, leaving the opening free to vault through
        damage.use(damage.any([...own, beside(s)]));
        g.at(s * (w / 2), SILL_H, -0.29, { ry: s * 0.3 }, () => {
          g.paint(survey.paint.shutter);
          const c = s * pane / 2;
          for (const x of [0.03, pane - 0.03]) g.box(s * x, 0.02, 0, 0.06, H - 0.04, 0.04, 0, 'b');
          for (const y of [0.02, H - 0.08]) g.box(c, y, 0, pane, 0.06, 0.04, 0.01);
          g.box(c, H / 2 - 0.02, 0, pane, 0.035, 0.03, 0.008);
          if (n > 1) g.box(c, 0.05, 0, 0.03, H - 0.1, 0.03, 0.008);
          glass.paint('#a9d4ff'); const X = [0.05, pane - 0.05].map(v => v * s).sort((a, b) => a - b);
          glass.quad([X[1], 0.07, -0.004], [X[0], 0.07, -0.004], [X[0], H - 0.07, -0.004], [X[1], H - 0.07, -0.004]);
          glass.quad([X[0], 0.07, 0.004], [X[1], 0.07, 0.004], [X[1], H - 0.07, 0.004], [X[0], H - 0.07, 0.004]);
        });
      }
      if (shed) return;
      damage.use(dressing);
      // curtains gathered to the sides on a white rail
      const cloth = level.rooms[room]?.kind === 'bathroom' ? '#ff9ac8' : [LOUD.yellow, LOUD.aqua, LOUD.violet, LOUD.orange][Math.floor(rnd() * 4)];
      g.paint(WHITE); g.tube([[-w / 2 - 0.3, WINDOW_TOP + 0.13, 0.33], [w / 2 + 0.3, WINDOW_TOP + 0.13, 0.33]], 0.016, 6);
      for (const s of [-1, 1]) {
        g.ball(s * (w / 2 + 0.32), WINDOW_TOP + 0.13, 0.33, 0.035, 0.035, 0.035, 6);
        curtain(g.paint(cloth, LAYER.STRIPES, 0.012), s * (w / 2 + 0.1), 0.33, 0.34, WINDOW_TOP + 0.12, SILL_H - 0.25, 0.035);
        g.paint(WHITE);
      }
      if (rnd() < 0.7) flowerBox(g, w, survey, rnd);
    });
  }
  damage.use(0);
}
/** Wavy hanging cloth, centred on x. It is lit as seen from side (+1 = +z, -1 = -z). */
export function curtain(g, x, z, width, top, bottom, depth, folds = 4, side = 1) {
  const per = g.simple ? 2 : 4, n = folds * per, pinch = 0.8, ring = (y, k) => Array.from({ length: n + 1 }, (_, i) => [x + (i / n - 0.5) * width * k, y, z + Math.cos(i / per * Math.PI * 2) * depth * (0.6 + 0.4 * k)]);
  const rows = [ring(bottom, 1), ring(bottom + (top - bottom) * 0.75, pinch), ring(top, 0.95)];
  if (!g.simple) rows.splice(1, 0, ring(bottom + (top - bottom) * 0.35, 0.92));
  g.thin(() => g.skin(rows, { closed: false, flip: side > 0 }));
}
function flowerBox(g, w, survey, rnd) {
  g.paint(survey.paint.door); g.box(0, SILL_H - 0.3, -0.38, w - 0.1, 0.2, 0.2, 0, 'k');
  for (let x = -w / 2 + 0.15; x < w / 2 - 0.1; x += 0.13) {
    g.paint('#2fae62', LAYER.FLAT, 0.015); for (let k = 0; k < (g.simple ? 2 : 3); k++) g.leaf(x, SILL_H - 0.12, -0.38, 0, 1, 0, 0.2, rnd);
    g.paint([LOUD.pink, LOUD.yellow, LOUD.aqua, WHITE][Math.floor(rnd() * 4)], LAYER.FLAT, 0.02);
    g.ball(x, SILL_H - 0.03 + rnd() * 0.06, -0.4 + rnd() * 0.05, 0.045, 0.035, 0.045, 6);
  }
}

/** Architraves, thresholds and door mats. */
export function buildDoorFrames(g, level, survey, damage) {
  for (const d of level.doors) {
    g.tag = damage.tag(damage.door[d.id]);
    const out = outerSide(survey, d), ry = d.axis === 'x' ? (out > 0 ? Math.PI : 0) : (out > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.at(d.x, 0, d.z, { ry }, () => {
      g.paint(DOORWAY);
      for (const z of [-0.265, 0.265]) {
        const wallSide = z < 0 ? 'k' : 'f';
        for (const s of [-1, 1]) g.box(s * (d.w / 2 + 0.065), 0, z, 0.13, DOOR_H + 0.02, 0.06, 0, 'bt' + wallSide);
        g.box(0, DOOR_H, z, d.w + 0.3, 0.12, 0.08, 0, wallSide);
      }
      for (const s of [-1, 1]) g.box(s * (d.w / 2 - 0.012), 0, 0.045, 0.03, DOOR_H, 0.05, 0, 'bt' + (s < 0 ? 'l' : 'r'));     // stops
      g.paint(DOORWAY); g.box(0, -0.02, 0, d.w, 0.04, 0.5, 0, 'blr');
      if (!d.exterior || !out) return;
      g.paint(LOUD.pink, LAYER.FABRIC); g.box(0, 0.005, -0.72, 0.9, 0.03, 0.5, 0.01);
      g.paint(WHITE, LAYER.TILES); g.box(0, 0.012, -0.72, 0.74, 0.03, 0.34, 0.01);
    });
  }
  g.tag = 0;
}

export function buildCeilings(g, level, damage) {
  greedy(i => (level.roomId[i] >= 0 ? level.roomId[i] + damage.tag(damage.roofAt[i]) * 100 : null), (x0, z0, x1, z1, key) => {
    const shed = level.rooms[key % 100].kind === 'shed';
    g.tag = Math.floor(key / 100);
    g.paint(shed ? SHED.ceiling : [1.22, 1.08, 1.3], shed ? LAYER.PLANKS : LAYER.PLASTER);
    slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, WALL_H, true);
  });
  g.tag = 0;
}

/**
 * Hipped roof over any footprint: height grows with the (Chebyshev) distance to the eaves, which gives straight
 * hips and valleys on rectilinear plans. The soffit goes to `g`, everything that is lifted off goes to `roof`.
 */
export function buildRoof(g, roof, building, survey, damage, rnd) {
  const W = N + 5, inside = new Uint8Array(W * W), at = (x, z) => x + 2 + (z + 2) * W;      // cell grid with a margin for the overhang
  for (const i of building.cells) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) inside[at(i % N + dx, ((i / N) | 0) + dz)] = 1;
  const dist = new Int16Array(W * W);            // per lattice vertex: rings to the edge
  for (let z = 1; z < W; z++) for (let x = 1; x < W; x++) {
    const i = x + z * W;
    dist[i] = inside[i] && inside[i - 1] && inside[i - W] && inside[i - W - 1] ? 999 : 0;
  }
  const near = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
  for (let changed = true, r = 1; changed; r++) {
    changed = false;
    for (let i = W; i < W * W - W; i++) if (dist[i] === 999 && near.some(d => dist[i + d] === r - 1)) { dist[i] = r; changed = true; }
  }
  const slope = building.shed ? 0.3 : 0.26, y0 = WALL_H + 0.2, H = i => y0 + dist[i] * slope, X = i => (i % W - 2) * CELL, Z = i => (((i / W) | 0) - 2) * CELL;
  const color = building.shed ? SHED.roof : survey.paint.roof;
  // the overhang belongs to the roof square of the nearest covered cell
  const owner = i => { const x = i % W - 2, z = ((i / W) | 0) - 2; let best = -1, d = 9;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Z = z + b, k = Math.abs(a) + Math.abs(b); if (k < d && X >= 0 && Z >= 0 && X < N && Z < N && survey.comp[X + Z * N] === building.id) { d = k; best = damage.roofAt[X + Z * N]; } }
    return best; };
  building.roof = { W, inside, owner: Int16Array.from(inside, (v, i) => (v ? owner(i) : -1)), X, Z, H };
  roof.paint(color, LAYER.ROOF);
  let top = 0;
  const face = (a, b, c) => {                    // texture runs up the slope
    const P = [a, b, c].map(i => [X(i), H(i), Z(i)]), u = P[1].map((v, k) => v - P[0][k]), w = P[2].map((v, k) => v - P[0][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], alongX = Math.abs(n[2]) > Math.abs(n[0]);
    const idx = P.map(p => roof.vert(...p, ...n, alongX ? p[0] : p[2], (p[1] - y0) * 2.1 + (Math.abs(n[0]) + Math.abs(n[2]) < 1e-6 ? p[2] : 0)));
    roof.tri(...idx);
  };
  for (let z = 0; z < W - 1; z++) for (let x = 0; x < W - 1; x++) {
    const i = x + z * W;
    if (!inside[i]) continue;
    const a = i, b = i + 1, c = i + W, d = i + W + 1;
    roof.tag = damage.tag(building.roof.owner[i]);
    if (dist[d] > top) { top = dist[d]; building.peak = [X(d), H(d), Z(d)]; }
    if (dist[b] === dist[c]) { face(a, c, d); face(a, d, b); } else { face(a, c, b); face(b, c, d); }
  }
  const fascia = building.shed ? SHED.post : TRIM;
  for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {                    // eaves board around the edge
    const i = x + z * W;
    if (!inside[i]) continue;
    const x0 = X(i), z0 = Z(i), x1 = x0 + CELL, z1 = z0 + CELL, a = WALL_H, b = y0 + 0.02, o = 0.02;
    roof.paint(fascia); roof.tag = g.tag = damage.tag(building.roof.owner[i]);
    if (!inside[i + 1]) roof.quad([x1 + o, a, z1], [x1 + o, a, z0], [x1 + o, b, z0], [x1 + o, b, z1]);
    if (!inside[i - 1]) roof.quad([x0 - o, a, z0], [x0 - o, a, z1], [x0 - o, b, z1], [x0 - o, b, z0]);
    if (!inside[i + W]) roof.quad([x0, a, z1 + o], [x1, a, z1 + o], [x1, b, z1 + o], [x0, b, z1 + o]);
    if (!inside[i - W]) roof.quad([x1, a, z0 - o], [x0, a, z0 - o], [x0, b, z0 - o], [x1, b, z0 - o]);
    const cx = x - 2, cz = z - 2, cell = cx + cz * N;
    if (cx < 0 || cz < 0 || cx >= N || cz >= N || survey.outdoor(cell)) { g.paint(building.shed ? SHED.soffit : '#f3e4ff', LAYER.PLANKS); slab(g, x0, z0, x1, z1, WALL_H, true); }
  }
  g.tag = 0;
  if (building.shed || !building.peak) return;
  const [px, py, pz] = building.peak, cx = px + (rnd() - 0.5) * 2;             // chimney by the ridge
  roof.tag = damage.tag(building.roof.owner[Math.floor(cx / CELL) + 2 + (Math.floor((pz + 0.9) / CELL) + 2) * W]);
  roof.paint(survey.paint.base, LAYER.BRICK); roof.box(cx, py - 1.2, pz + 0.9, 0.75, 2.1, 0.75, 0.03);
  roof.paint(WHITE, LAYER.CONCRETE); roof.box(cx, py + 0.85, pz + 0.9, 0.92, 0.14, 0.92, 0.03);
  roof.paint(LOUD.yellow); for (const s of [-0.17, 0.17]) roof.cyl(cx + s, py + 0.97, pz + 0.9, 0.12, 0.1, 0.28, 8);
}

/** Pictures, a wall clock and a calendar on free stretches of inner wall. */
export function buildWallArt(g, level, damage, rnd) {
  const { struct, roomId, rooms } = level, blocked = new Uint8Array(N * N);
  for (const p of level.props) {
    const tall = !['rug', 'table', 'bed', 'sofa', 'armchair', 'counter', 'plant', 'bathtub', 'laundry', 'toilet'].includes(p.type);
    if (tall) for (let z = -3; z <= 2; z++) for (let x = -3; x <= 2; x++) blocked[Math.floor(p.x / CELL) + x + (Math.floor(p.z / CELL) + z) * N] = 1;
  }
  const used = [];
  for (const [dx, dz] of SIDES) for (let i = 0; i < N * N; i++) {
    const id = roomId[i];
    if (id < 0 || rooms[id].kind === 'shed' || rnd() > 0.2) continue;
    const step = dx ? N : 1, x = (i % N + 0.5) * CELL, z = (((i / N) | 0) + 0.5) * CELL;
    if (![-2, -1, 0, 1, 2].every(k => roomId[i + k * step] === id && struct[i + k * step + dx + dz * N] === S.WALL && !blocked[i + k * step])) continue;
    if (used.some(u => Math.hypot(u[0] - x, u[1] - z) < 3)) continue;
    used.push([x, z]);
    g.tag = damage.any([-1, 0, 1].map(k => damage.at[i + k * step + dx + dz * N]));
    const ry = dz < 0 ? 0 : dz > 0 ? Math.PI : dx < 0 ? Math.PI / 2 : -Math.PI / 2;       // local +z = into the room
    g.at(x + dx * 0.25, 1.62, z + dz * 0.25, { ry }, () => (rnd() < 0.22 ? wallClock(g) : picture(g, rnd)));
  }
  g.tag = 0;
}
function wallClock(g) {
  g.at(0, 0.1, 0.03, { rx: Math.PI / 2 }, () => { g.paint(LOUD.pink); g.cyl(0, -0.03, 0, 0.2, 0.2, 0.06, 18); g.paint(WHITE); g.cyl(0, 0, 0, 0.165, 0.165, 0.035, 18); });
  g.paint(INK);                                   // three o'clock at night, as always here
  for (let k = 0; k < 4; k++) g.at(0, 0.1, 0.068, { rz: k * Math.PI / 2 }, () => g.box(0, 0.115, 0, 0.018, 0.03, 0.006, 0, 'k'));
  g.at(0, 0.1, 0.07, { rz: -Math.PI / 2 }, () => g.box(0, 0, 0, 0.022, 0.085, 0.008, 0, 'k'));
  g.at(0, 0.1, 0.075, () => g.box(0, 0, 0, 0.016, 0.125, 0.008, 0, 'k'));
}
/** Portraits in oil of things that deserve one, in heavy gold frames. */
function picture(g, rnd) {
  const w = 0.62 + rnd() * 0.2, h = w * 1.18, kind = Math.floor(rnd() * 5), back = [LOUD.aqua, LOUD.violet, LOUD.pink, LOUD.blue, LOUD.orange][kind], iw = w - 0.13, ih = h - 0.13;
  g.paint('#ffc53d'); g.box(0, -h / 2, 0.02, w, h, 0.05, 0, 'f'); g.paint('#e09a1a'); g.box(0, -ih / 2 - 0.02, 0.042, iw + 0.04, ih + 0.04, 0.012, 0, 'f');
  g.paint(back); g.quad([-iw / 2, -ih / 2, 0.05], [iw / 2, -ih / 2, 0.05], [iw / 2, ih / 2, 0.05], [-iw / 2, ih / 2, 0.05]);
  const spot = (c, x, y, rx, ry, layer, seg = 12, turn = 2) => { g.paint(c); disc(g, x * ih, y * ih, 0.05 + layer * 0.0022, rx * ih, ry * ih, seg, iw / 2, turn); };
  const strip = (c, pts, r, layer) => { g.paint(c); const z = 0.05 + layer * 0.0022; for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]], d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d), n = (p, k) => [(p[0] - d[1] / l * k) * ih, (p[1] + d[0] / l * k) * ih, z]; g.quad(n(a, -r[i]), n(b, -r[i + 1]), n(b, r[i + 1]), n(a, r[i])); } };
  if (kind === 0) { strip('#ffd21f', [[-0.24, 0.22], [-0.2, -0.02], [-0.06, -0.2], [0.14, -0.26], [0.27, -0.2]], [0.02, 0.08, 0.1, 0.075, 0.02], 1); strip('#7a5a1c', [[-0.24, 0.21], [-0.25, 0.32]], [0.022, 0.028], 2); }        // a banana
  else if (kind === 1) { spot('#ffffff', 0, -0.02, 0.33, 0.27, 1, 14); spot('#ffffff', 0.17, 0.12, 0.17, 0.15, 1.2, 10); spot('#ffc21f', -0.03, 0.02, 0.13, 0.12, 2, 12); spot('#ffe58a', -0.07, 0.06, 0.035, 0.03, 3, 8); }                // an egg
  else if (kind === 2) { spot('#2fc4ff', -0.03, 0, 0.25, 0.15, 1, 14); g.paint('#2fc4ff'); g.quad([0.17 * ih, 0, 0.0535], [0.34 * ih, -0.16 * ih, 0.0535], [0.29 * ih, 0, 0.0535], [0.34 * ih, 0.16 * ih, 0.0535]); spot('#ffffff', -0.15, 0.04, 0.052, 0.052, 2, 10); spot(INK, -0.16, 0.04, 0.026, 0.026, 3, 8); strip(INK, [[-0.28, -0.05], [-0.19, -0.045]], [0.008, 0.008], 3); strip(INK, [[-0.19, 0.115], [-0.09, 0.115]], [0.012, 0.012], 3); g.paint(INK); g.quad(...[[-0.17, 0.12], [-0.05, 0.12], [-0.05, 0.27], [-0.17, 0.27]].map(([x, y]) => [x * ih, y * ih, 0.0555])); }     // a fish in a top hat
  else if (kind === 3) { strip('#e8a457', [[-0.25, -0.27], [0.02, 0.02], [0.24, 0.29]], [0.05, 0.085, 0.045], 1); for (const k of [-0.6, 0, 0.6]) strip('#ffe0a8', [[k * 0.22 - 0.05, k * 0.25 + 0.03], [k * 0.22 + 0.06, k * 0.25 - 0.01]], [0.014, 0.014], 2); }      // a baguette
  else { spot('#ff4a3d', 0, -0.05, 0.23, 0.2, 1, 14); spot('#ff8a7d', -0.09, 0.03, 0.05, 0.04, 2, 8); strip('#2fae62', [[-0.13, 0.17], [0, 0.11], [0.13, 0.17]], [0.012, 0.045, 0.012], 2); strip('#2fae62', [[0, 0.13], [0.03, 0.25]], [0.016, 0.012], 2); }       // a tomato
}
/** Flat ellipse facing +z (turn 1 = only its upper half), clipped to |x| <= edge. */
function disc(g, x, y, z, rx, ry, seg, edge, turn = 2) {
  const ids = [];
  for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * turn; ids.push(g.vert(Math.max(-edge, Math.min(edge, x + Math.cos(a) * rx)), y + Math.sin(a) * ry, z, 0, 0, 1, 0, 0)); }
  for (let i = 1; i < seg; i++) g.tri(ids[0], ids[i], ids[i + 1]);
}
export { TRIM, isWallish };
