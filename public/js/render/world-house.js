// Decodes the level grid into house geometry: floors, wallpapered walls, skirting, trims, windows, door frames,
// ceilings and hipped roofs. Everything lands in the shared `Geo` builders and is merged by material.
import { CELL, GRID, WALL_H, DOOR_H, SILL_H, WINDOW_TOP, FLOOR, STRUCT, rng } from '../shared/constants.js';
import { LAYER } from './world-textures.js';
import { TRIM, DOORWAY, WHITE, METAL, SHED, SOFFIT, EAVES, ATTIC, CEILING, WALL_CORE, TERRACOTTA, FURNISH, HOUSE_PAINT, ROOM_PAINT, FLOOR_PAINT, FLOOR_CHOICE } from './world-look.js';
import { DRAPES, sash, shutter, blind, flowerBox, doorMat, doorHood, wallThing, wallCabinet, tilesBehind } from './house-parts.js';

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
      const set = id >= 0 && FLOOR_CHOICE[kind]?.[rooms[id].kind];
      return set ? set[(kind === FLOOR.WOOD ? shift : variant[id] + shift) % set.length] : FLOOR_PAINT[kind];       // the same boards all through a house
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
  g.paint(WALL_CORE.slab, LAYER.CONCRETE);            // bare screed under the walls, seen once they are smashed
  greedy(i => (struct[i] === S.WALL ? 1 : null), (x0, z0, x1, z1) => slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, 0.005));
  greedy(i => (survey.comp[i] < 0 && floor[i] !== FLOOR.PATIO || struct[i] === S.WALL ? null : floor[i] * 1000 + roomAt(i) + 1), (x0, z0, x1, z1, k) => {
    const kind = Math.floor(k / 1000), room = k % 1000 - 1, [layer, color] = survey.floorPaint(kind, room);
    g.paint(color, layer);
    slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, room < 0 && kind === FLOOR.PATIO ? 0.02 : 0.005);
    if (room < 0 && kind === FLOOR.PATIO) g.box((x0 + x1) / 2 * CELL, -0.03, (z0 + z1) / 2 * CELL, (x1 - x0) * CELL, 0.05, (z1 - z0) * CELL, 0, 'tb');      // its rim: no crack to the sky below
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
  g.paint(WALL_CORE.stud); flat(isWallish, WALL_H);
  g.paint(ATTIC, LAYER.PLANKS);              // attic boards above the walls, seen through holes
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
    if (y + h < WALL_H - 0.01 && !(look.out && g.simple)) g.quad(D, E, at(q, y + h), at(p, y + h));      // only the edges that eyes can get to see; on phones the one outdoors is a dotted line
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

/** Frames, sashes, shutters, curtains or blinds and flower boxes. `glass` collects the panes. */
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
        for (const s of [-1, 1]) g.box(s * (w / 2 + 0.0485), SILL_H - 0.02, z, 0.1, H + 0.04, 0.06, 0, 'bt');          // a hair into the opening: flush with the wall, its edge would show as a dashed line
        g.box(0, WINDOW_TOP - 0.0015, z, w + 0.26, 0.095, 0.08, 0);
        g.box(0, SILL_H - 0.07, z < 0 ? -0.286 : 0.27, w + 0.3, 0.075, z < 0 ? 0.14 : 0.12, 0, wallSide);
      }
      if (!shed) sash(g, glass, w);
      if (out === 0) return;
      const wide = Math.min(0.46, w / 2);
      if ([-1, 1].every(s => clearWall(level, survey, o, s * flip, out, wide + 0.12))) for (const s of [-1, 1]) {
        damage.use(damage.any([...own, beside(s)]));
        shutter(g, s * (w / 2 + 0.115 + wide / 2), wide, survey.paint.shutter);
      }
      if (shed) return;
      damage.use(dressing);
      const cloth = DRAPES[level.rooms[room]?.kind], c = cloth?.[(room + level.seed) % cloth.length];
      if (!cloth) blind(g, w, 0.32); else {        // curtains gathered to the sides on a rod
        g.paint(METAL.iron); g.tube([[-w / 2 - 0.3, WINDOW_TOP + 0.13, 0.36], [w / 2 + 0.3, WINDOW_TOP + 0.13, 0.36]], 0.014, 5);
        for (const s of [-1, 1]) {
          g.ball(s * (w / 2 + 0.32), WINDOW_TOP + 0.13, 0.36, 0.028, 0.028, 0.028, 6);
          curtain(g.paint(c, LAYER.FABRIC, 0.012), s * (w / 2 + 0.12), 0.36, 0.32, WINDOW_TOP + 0.12, SILL_H - 0.25, 0.022);
          g.paint(METAL.iron);
        }
      }
      if (rnd() < 0.35) flowerBox(g, w, rnd);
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

/** Does this door lead into a garden shed? */
export const isShedDoor = (survey, d) => !!survey.buildings[survey.comp[Math.floor(d.x / CELL - 1e-6) + Math.floor(d.z / CELL - 1e-6) * N]]?.shed;

/** Architraves, thresholds, door mats and the hoods over the doors of the house. */
export function buildDoorFrames(g, level, survey, damage) {
  for (const d of level.doors) {
    g.tag = damage.tag(damage.door[d.id]);
    const out = outerSide(survey, d), ry = d.axis === 'x' ? (out > 0 ? Math.PI : 0) : (out > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.at(d.x, 0, d.z, { ry }, () => {
      g.paint(DOORWAY);
      for (const z of [-0.265, 0.265]) {
        for (const s of [-1, 1]) g.box(s * (d.w / 2 + 0.0635), 0, z, 0.13, DOOR_H + 0.02, 0.06, 0, 'bt');
        g.box(0, DOOR_H - 0.0015, z, d.w + 0.3, 0.125, 0.08, 0);
      }
      for (const s of [-1, 1]) g.box(s * (d.w / 2 - 0.012), 0, 0.045, 0.03, DOOR_H, 0.05, 0, 'bt' + (s < 0 ? 'l' : 'r'));     // stops
      g.paint(DOORWAY); g.box(0, -0.02, 0, d.w, 0.04, 0.5, 0, 'blr');
      if (!d.exterior || !out || isShedDoor(survey, d)) return;
      g.at(0, 0, -0.72, {}, () => doorMat(g));
      const alongX = d.axis === 'x', cells = [];             // the hood hangs from the wall on both sides and from the roof square above
      for (const t of [-d.w / 2 - 0.25, 0, d.w / 2 + 0.25]) cells.push(Math.floor((alongX ? d.x + t : d.x) / CELL) + Math.floor((alongX ? d.z : d.z + t) / CELL) * N);
      g.tag = damage.any(cells.map(i => damage.at[i]));
      doorHood(g, d.w, survey.paint.roof);
    });
  }
  g.tag = 0;
}

export function buildCeilings(g, level, damage) {
  greedy(i => (level.roomId[i] >= 0 ? level.roomId[i] + damage.tag(damage.roofAt[i]) * 100 : null), (x0, z0, x1, z1, key) => {
    const shed = level.rooms[key % 100].kind === 'shed';
    g.tag = Math.floor(key / 100);
    g.paint(shed ? SHED.ceiling : CEILING, shed ? LAYER.PLANKS : LAYER.PLASTER);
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
  const fascia = building.shed ? SHED.post : EAVES;
  for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {                    // eaves board around the edge; its foot meets the soffit, or the sky shows between them
    const i = x + z * W;
    if (!inside[i]) continue;
    const x0 = X(i), z0 = Z(i), x1 = x0 + CELL, z1 = z0 + CELL, a = WALL_H, b = y0 + 0.02, o = 0.02;
    roof.paint(fascia); roof.tag = g.tag = damage.tag(building.roof.owner[i]);
    if (!inside[i + 1]) roof.quad([x1, a, z1], [x1, a, z0], [x1 + o, b, z0], [x1 + o, b, z1]);
    if (!inside[i - 1]) roof.quad([x0, a, z0], [x0, a, z1], [x0 - o, b, z1], [x0 - o, b, z0]);
    if (!inside[i + W]) roof.quad([x0, a, z1], [x1, a, z1], [x1, b, z1 + o], [x0, b, z1 + o]);
    if (!inside[i - W]) roof.quad([x1, a, z0], [x0, a, z0], [x0, b, z0 - o], [x1, b, z0 - o]);
    const cx = x - 2, cz = z - 2, cell = cx + cz * N;
    if (cx < 0 || cz < 0 || cx >= N || cz >= N || survey.outdoor(cell)) { g.paint(building.shed ? SHED.soffit : SOFFIT, LAYER.PLANKS); slab(g, x0, z0, x1, z1, WALL_H, true); }
  }
  g.tag = 0;
  if (building.shed || !building.peak) return;
  const [px, py, pz] = building.peak, cx = px + (rnd() - 0.5) * 2;             // chimney by the ridge
  roof.tag = damage.tag(building.roof.owner[Math.floor(cx / CELL) + 2 + (Math.floor((pz + 0.9) / CELL) + 2) * W]);
  roof.paint(WALL_CORE.brick, LAYER.BRICK); roof.box(cx, py - 1.2, pz + 0.9, 0.75, 2.1, 0.75, 0.03);
  roof.paint(WHITE, LAYER.CONCRETE); roof.box(cx, py + 0.85, pz + 0.9, 0.92, 0.14, 0.92, 0.03);
  roof.paint(TERRACOTTA); for (const s of [-0.17, 0.17]) roof.cyl(cx + s, py + 0.97, pz + 0.9, 0.12, 0.1, 0.28, 8);
}

/** Kitchen cabinets over the counters, pictures and the like on free stretches of inner wall. */
export function buildWallArt(g, level, damage, rnd) {
  const { struct, roomId, rooms } = level, blocked = new Uint8Array(N * N), paint = FURNISH.kitchen.paint, front = paint[(level.seed >>> 3) % paint.length];
  for (const p of level.props) {
    const own = roomId[Math.floor(p.x / CELL) + Math.floor(p.z / CELL) * N], tall = own >= 0 && !['rug', 'table', 'bed', 'sofa', 'armchair', 'plant', 'bathtub', 'laundry', 'toilet'].includes(p.type);
    if (tall) for (let z = -3; z <= 2; z++) for (let x = -3; x <= 2; x++) { const i = Math.floor(p.x / CELL) + x + (Math.floor(p.z / CELL) + z) * N; if (roomId[i] === own) blocked[i] = 1; }
    if (!['counter', 'stove', 'sink'].includes(p.type) || rooms[own]?.kind !== 'kitchen') continue;
    const a = p.rot * Math.PI / 2, [bx, bz] = [Math.round(Math.sin(a)), Math.round(Math.cos(a))], w = p.type === 'stove' ? 1 : 0.5;       // towards the wall behind it
    const cells = (w > 0.5 ? [-0.25, 0.25] : [0]).map(t => Math.floor((p.x + bx * 0.5 + bz * t) / CELL) + Math.floor((p.z + bz * 0.5 + bx * t) / CELL) * N);
    for (const s of [-1, 1]) {                     // in a corner the wall at its side gets tiles as well
      const side = Math.floor((p.x + bz * s * (w / 2 + 0.25)) / CELL) + Math.floor((p.z + bx * s * (w / 2 + 0.25)) / CELL) * N;
      if (struct[side] !== S.WALL) continue;
      g.tag = damage.tag(damage.at[side]);
      g.at(p.x + bz * s * w / 2, 0, p.z + bx * s * w / 2, { ry: Math.atan2(-bz * s, -bx * s) }, () => tilesBehind(g, 0.5, 0.9, 1.45));
    }
    if (!cells.every(i => struct[i] === S.WALL)) continue;
    g.tag = damage.any(cells.map(i => damage.at[i]));
    g.at(p.x + bx * 0.25, 0, p.z + bz * 0.25, { ry: a + Math.PI }, () => wallCabinet(g, w, front, p.type));
  }
  const used = [], timed = new Set();
  for (const [dx, dz] of SIDES) for (let i = 0; i < N * N; i++) {
    const id = roomId[i];
    if (id < 0 || rooms[id].kind === 'shed' || rnd() > 0.45) continue;
    const step = dx ? N : 1, x = (i % N + 0.5) * CELL, z = (((i / N) | 0) + 0.5) * CELL;
    if (![-2, -1, 0, 1, 2].every(k => roomId[i + k * step] === id && struct[i + k * step + dx + dz * N] === S.WALL && !blocked[i + k * step])) continue;
    if (used.some(u => u[2] === id && Math.hypot(u[0] - x, u[1] - z) < 2.6)) continue;
    used.push([x, z, id]);
    g.tag = damage.any([-1, 0, 1].map(k => damage.at[i + k * step + dx + dz * N]));
    const ry = dz < 0 ? 0 : dz > 0 ? Math.PI : dx < 0 ? Math.PI / 2 : -Math.PI / 2;       // local +z = into the room
    g.at(x + dx * 0.25, 1.62, z + dz * 0.25, { ry }, () => { if (wallThing(g, rooms[id].kind, rnd, timed.has(id))) timed.add(id); });
  }
  g.tag = 0;
}
export { TRIM, isWallish };
