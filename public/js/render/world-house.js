// Decodes one storey of the level (sliceStorey) into geometry: floors, wallpapered walls, skirting, trims, windows, door frames, ceilings. The
// builders work in the storey's own frame, floor at y = 0, and say for every face which space it is seen from and which piece it goes with.
// Stairs, rails, slab edges and roofs, which belong to no single storey, are in world-structure.js.
import { CELL, GRID, WALL_H, DOOR_H, PROPS, SILL_H, WINDOW_TOP, FLOOR, STRUCT, rng } from '../shared/constants.js';
import { LAYER } from './world-textures.js';
import { TRIM, DOORWAY, METAL, SHED, SOFFIT, ATTIC, CEILING, WALL_CORE, FURNISH, HOUSE_PAINT, ROOM_PAINT, FLOOR_PAINT, FLOOR_CHOICE } from './world-look.js';
import { kidRooms } from './storeys.js';
import { DRAPES, sash, shutter, blind, flowerBox, doorMat, doorHood, wallThing, wallCabinet, tilesBehind } from './house-parts.js';

const N = GRID, S = STRUCT, A = N * N, V = WALL_H / 16;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const isWallish = s => s === S.WALL || s === S.WINDOW || s === S.DOOR;
export const PLINTH = 2 * V;                       // brick, on the ground floor only
/** Clapboards as in wound.js, so that nothing jumps when a wall is hit: five to a repeat, one per unit row. */
export const sidingV = v => v / V / 5;

/** What the builders need to know about the whole house: its colours, and per storey (storeys[k]) which cells are outdoors and which belong to the shed. */
export function surveyLevel(level) {
  const { rooms } = level, seenKinds = {}, kids = kidRooms(level), look = id => (kids.has(id) ? 'kids' : rooms[id].kind), variant = rooms.map((_, id) => (seenKinds[look(id)] = (seenKinds[look(id)] ?? -1) + 1));
  const rnd = rng(level.seed ^ 0x51ed), paint = HOUSE_PAINT[Math.floor(rnd() * HOUSE_PAINT.length)], shift = Math.floor(rnd() * 4), out = [];
  const roomPaint = id => { const set = ROOM_PAINT[look(id)] ?? ROOM_PAINT.hall; return set[(variant[id] + shift) % set.length]; };
  const facade = [0, 1].map(up => (up ? { bands: [[WALL_H, LAYER.SIDING, paint.wall]], out: true, trim: TRIM } : { bands: [[PLINTH, LAYER.BRICK, paint.base], [WALL_H, LAYER.SIDING, paint.wall]], out: true, rail: PLINTH, trim: TRIM }));
  const shedOut = { bands: [[7 * V, LAYER.PLANKS, SHED.wall], [WALL_H, LAYER.PLANKS, SHED.wall]], out: true, rail: 7 * V, trim: SHED.post }, isShed = id => rooms[id]?.kind === 'shed';
  const self = {
    paint, roomPaint, isShed,
    floorPaint: (kind, id) => {
      const set = id >= 0 && FLOOR_CHOICE[kind]?.[rooms[id].kind];
      return set ? set[(kind === FLOOR.WOOD ? shift : variant[id] + shift) % set.length] : FLOOR_PAINT[kind];       // the same boards all through a house
    },
    /** Look of a wall seen from a space; shed: of the wall it is on. */
    wallPaint: (space, storey, shed) => (space >= 0 ? roomPaint(space) : shed ? shedOut : facade[storey ? 1 : 0]),
    storeys: out,
  };
  for (let k = 0; k < level.storeys; k++) {
    const struct = level.struct.subarray(k * A, k * A + A), roomId = level.roomId.subarray(k * A, k * A + A), around = i => { const s = new Set(); for (const d of [1, -1, N, -N]) if (!isWallish(struct[i + d])) s.add(roomId[i + d] ?? -1); return s; };
    const memo = new Map(), beside = i => { let s = memo.get(i); if (!s) { s = around(i); if (!s.size) for (const d of [1 + N, 1 - N, -1 + N, -1 - N]) if (!isWallish(struct[i + d])) s.add(roomId[i + d] ?? -1); s = [...s].sort((a, b) => a - b); if (!s.length) s.push(-1); memo.set(i, s); } return s; };
    const near = i => { for (const s of beside(i)) if (s >= 0 && !isShed(s)) return false; const x = i % N, z = (i / N) | 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const r = roomId[x + a + (z + b) * N]; if (r >= 0) return isShed(r); } return false; };
    out.push({ ...self, storey: k, beside, outdoor: i => !isWallish(struct[i]) && roomId[i] < 0, shed: k ? () => false : near });
  }
  return self;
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
/** Neighbours overlap by this much: where a corner of one lies on the edge of the other, light would shine through in a dotted line. */
const LAP = 0.002;
/** Horizontal rectangle facing up (or down) with world-space texture coordinates. */
export function slab(g, x0, z0, x1, z1, y, down = false) {
  x0 -= LAP; z0 -= LAP; x1 += LAP; z1 += LAP;
  const p = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]];
  if (down) p.reverse();
  g.quad(...p, p.map(q => [q[0], -q[2]]));
}

export function buildFloors(g, level, survey, tags) {
  const { struct, roomId, floor, slab: on, storey } = level, tag = i => (storey ? tags.tag(tags.floorAt[i]) : 0);
  const roomAt = i => {                          // door cells borrow a neighbouring room so thresholds match
    if (roomId[i] >= 0 || struct[i] !== S.DOOR && struct[i] !== S.WINDOW) return roomId[i];
    return Math.max(...[1, -1, N, -N].map(d => roomId[i + d] ?? -1));
  };
  g.space = -1; g.paint(WALL_CORE.slab, LAYER.CONCRETE);            // bare screed under the walls, seen once they are smashed
  const spaces = new Map();                      // greedy compares keys, so lists of spaces get a number
  const listId = l => { const k = l.join(); let v = spaces.get(k); if (!v) spaces.set(k, v = { id: spaces.size, l }); return v.id; }, lists = () => [...spaces.values()];
  greedy(i => (struct[i] === S.WALL ? listId(survey.beside(i)) * 8192 + (storey ? tags.tag(tags.run(i)) : 0) : null), (x0, z0, x1, z1, k) => { g.tag = k % 8192; g.space = lists()[Math.floor(k / 8192)].l; slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, 0.005); });
  greedy(i => {
    if (!on[i] || struct[i] === S.WALL || floor[i] === FLOOR.GRASS || floor[i] === FLOOR.PATH || !storey && survey.outdoor(i) && floor[i] !== FLOOR.PATIO && floor[i] !== FLOOR.DECK) return null;
    return (floor[i] * 1000 + roomAt(i) + 1) * 8192 + tag(i);
  }, (x0, z0, x1, z1, key) => {
    const k = Math.floor(key / 8192), kind = Math.floor(k / 1000), room = k % 1000 - 1, [layer, color] = survey.floorPaint(kind, room), i = x0 + z0 * N;
    g.paint(color, layer); g.tag = key % 8192; g.space = struct[i] ? survey.beside(i) : room;
    slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, room < 0 && kind === FLOOR.PATIO ? 0.02 : 0.005);
    if (!storey && room < 0 && kind === FLOOR.PATIO) g.box((x0 + x1) / 2 * CELL, -0.03, (z0 + z1) / 2 * CELL, (x1 - x0) * CELL, 0.05, (z1 - z0) * CELL, 0, 'tb');      // its rim: no crack to the sky below
  });
  g.tag = 0; g.space = -1;
}

/** Vertical extents of the solid part of a wall-like cell. */
export const extents = s => (s === S.WALL ? [[0, WALL_H]] : s === S.WINDOW ? [[0, SILL_H], [WINDOW_TOP, WALL_H]] : [[DOOR_H, WALL_H]]);

export function buildWalls(g, level, survey, tags) {
  const { struct, roomId } = level;
  const looks = [{ bands: [[WALL_H, LAYER.FLAT, TRIM]], reveal: true }];     // look 0 = painted reveals inside openings
  const ids = new Map(), lookId = look => { if (!ids.has(look)) { ids.set(look, looks.length); looks.push(look); } return ids.get(look); };
  // One vertical face strip per exposed cell side; equal neighbours along the wall are joined into long quads.
  for (const [dx, dz] of SIDES) {
    const alongX = dz !== 0;
    for (let line = 0; line < N; line++) {
      let run = null;
      const cell = k => (alongX ? k + line * N : line + k * N), solid = i => i >= 0 && i < A && isWallish(struct[i]);
      // a moulding shows its end only where the wall itself ends, not where it runs on or into another wall
      const ends = (from, to) => [from - 1, to].map(k => k >= 0 && k < N && !solid(cell(k)) && !solid(cell(k) + dx + dz * N));
      const flush = end => { if (run) { g.tag = run.tag; g.space = run.space; for (const [y0, y1] of run.segs) wallRun(g, looks[run.look], alongX, dx, dz, line, run.start, end, y0, y1, ends(run.start, end)); } run = null; };
      for (let k = 0; k <= N; k++) {
        const x = alongX ? k : line, z = alongX ? line : k, i = x + z * N;
        let segs = null, look = 0, space = -1;
        if (k < N && isWallish(struct[i])) {
          const X = x + dx, Z = z + dz, j = X + Z * N, inside = X >= 0 && Z >= 0 && X < N && Z < N;
          segs = extents(struct[i]);
          if (inside && isWallish(struct[j])) { space = struct[j] === S.WALL ? survey.beside(i) : survey.beside(j); segs = subtract(segs, extents(struct[j])); }          // a wall may end here on another one and know only one of the two rooms: the opening knows both
          else { space = inside ? roomId[j] : -1; look = lookId(survey.wallPaint(space, level.storey, space < 0 && survey.shed(i))); }
        }
        const tag = k < N ? tags.tag(tags.at[i]) : 0, key = segs?.length ? `${look}|${segs}|${tag}|${space}` : '';
        if (run && run.key !== key) flush(k);
        if (key && !run) run = { key, segs, look, tag, space, start: k };
      }
    }
  }
  // tops of sills, undersides of lintels, and the beam over every wall that shows when the wall is gone
  const lists = [], known = new Map(), listId = l => { const k = l.join(); if (!known.has(k)) { known.set(k, lists.length); lists.push(l); } return known.get(k); };
  const flat = (test, y, down, tagged) => greedy(i => (test(struct[i]) ? listId(survey.beside(i)) * 8192 + tags.tag(tagged ? tags.at[i] : tags.run(i, 1)) : null), (x0, z0, x1, z1, key) => { g.tag = key % 8192; g.space = lists[Math.floor(key / 8192)]; slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, y, down); });
  g.paint(TRIM); flat(s => s === S.WINDOW, SILL_H, false, true); flat(s => s === S.WINDOW, WINDOW_TOP, true, true); flat(s => s === S.DOOR, DOOR_H, true, true);
  g.paint(ATTIC, LAYER.GRAIN); flat(isWallish, WALL_H, true, false);
  g.space = -1; cornerBoards(g, level, survey, tags);
  g.tag = 0;
}
function subtract(segs, cut) {
  let out = segs;
  for (const [c0, c1] of cut) out = out.flatMap(([a, b]) => (c1 <= a || c0 >= b ? [[a, b]] : [[a, Math.min(b, c0)], [Math.max(a, c1), b]].filter(([p, q]) => q - p > 1e-6)));
  return out;
}
function wallRun(g, look, alongX, dx, dz, line, k0, k1, y0, y1, ends) {
  const a = k0 * CELL, b = k1 * CELL, side = dx + dz, face = (line + (side > 0 ? 1 : 0)) * CELL, uvSide = side * (alongX ? 1 : -1);
  const V0 = look.bands.length && look.out ? (layer, y) => (layer === LAYER.SIDING || layer === LAYER.PLANKS ? sidingV(y) : y) : (layer, y) => y;
  const at = (t, y, out = 0) => (alongX ? [t, y, face + out * side] : [face + out * side, y, t]);
  const [p, q] = uvSide > 0 ? [a, b] : [b, a], P = p - LAP * uvSide, Q = q + LAP * uvSide;   // counter-clockwise seen from the open side
  let from = 0;
  for (const [to, layer, color] of look.bands) {
    const lo = Math.max(y0, from), hi = Math.min(y1, to);
    from = to;
    if (hi - lo < 1e-6) continue;
    g.paint(color, layer);
    g.quad(at(P, lo), at(Q, lo), at(Q, hi), at(P, hi), [[P * uvSide, V0(layer, lo)], [Q * uvSide, V0(layer, lo)], [Q * uvSide, V0(layer, hi)], [P * uvSide, V0(layer, hi)]]);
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
/** White boards on the outer corners of the house, as high as the storey. */
function cornerBoards(g, level, survey, tags) {
  const { struct, storey } = level, out = (x, z) => x < 0 || z < 0 || x >= N || z >= N || survey.outdoor(x + z * N);
  for (let i = 0; i < A; i++) {
    if (struct[i] !== S.WALL) continue;
    const x = i % N, z = (i / N) | 0, shed = survey.shed(i);
    g.tag = tags.tag(tags.at[i]);
    for (const sx of [1, -1]) for (const sz of [1, -1]) if (out(x + sx, z) && out(x, z + sz)) {
      g.paint(shed ? SHED.post : TRIM, LAYER.FLAT);
      g.box((x + (sx > 0 ? 1 : 0)) * CELL - sx * 0.05, 0, (z + (sz > 0 ? 1 : 0)) * CELL - sz * 0.05, 0.16, storey + 1 < level.storeys || !shed ? 3 : WALL_H, 0.16, 0, 'bt');
    }
  }
}

/** Is the wall cell run of an opening bordered by at least `len` metres of plain outer wall on this side? */
function clearWall(level, survey, o, side, out, len) {
  const alongX = o.axis === 'x', t = (alongX ? o.x : o.z) + side * o.w / 2, fix = Math.floor((alongX ? o.z : o.x) / CELL);
  for (let d = 0.25; d < len; d += CELL) {
    const k = Math.floor((t + side * d) / CELL), x = alongX ? k : fix, z = alongX ? fix : k, ox = alongX ? x : x + out, oz = alongX ? z + out : z;
    if (level.struct[x + z * N] !== S.WALL || ox < 0 || oz < 0 || ox >= N || oz >= N || !survey.outdoor(ox + oz * N) || isWallish(level.struct[ox + oz * N]) || level.struct[ox + oz * N] === S.HEDGE) return false;
  }
  return true;
}
/** Does a door follow this close beside a window? Its architrave, lamp and hood need the wall: a shutter would go through them. */
function doorNear(level, o, side) {
  const alongX = o.axis === 'x', t = (alongX ? o.x : o.z) + side * o.w / 2, fix = Math.floor((alongX ? o.z : o.x) / CELL);
  return [0.25, 0.75, 1.25].some(d => { const k = Math.floor((t + side * d) / CELL); return level.struct[alongX ? k + fix * N : fix + k * N] === S.DOOR; });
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
export function buildWindows(g, glass, level, survey, tags, rnd) {
  for (const o of level.windows) {
    const out = outerSide(survey, o), H = WINDOW_TOP - SILL_H, w = o.w;
    // local frame: x along the wall, -z = outdoors
    const ry = o.axis === 'x' ? (out > 0 ? Math.PI : 0) : (out > 0 ? -Math.PI / 2 : Math.PI / 2), flip = o.axis === 'x' ? (out > 0 ? -1 : 1) : (out > 0 ? 1 : -1);
    const room = level.roomId[Math.floor(o.x / CELL - (o.axis === 'z' ? out : 0)) + Math.floor(o.z / CELL - (o.axis === 'x' ? out : 0)) * N];
    const shed = level.rooms[room]?.kind === 'shed';
    // what falls when: the frame with its piece, dressings also with the wall next to the opening
    const alongX = o.axis === 'x', id = tags.window(o), wall = (s, y) => { const t = s * flip * (w / 2 + 0.25); return tags.wallPoint(o.x + (alongX ? t : 0), y, o.z + (alongX ? 0 : t)); };
    const frame = tags.tag(id), dressing = tags.any([id, wall(1, WINDOW_TOP + 0.13), wall(-1, WINDOW_TOP + 0.13)]), both = [...new Set([-1, room])];
    tags.use(frame); g.space = both;
    g.at(o.x, 0, o.z, { ry }, () => {
      g.paint(shed ? SHED.post : TRIM);
      for (const z of [-0.26, 0.26]) {
        const wallSide = z < 0 ? 'k' : 'f'; g.space = z < 0 ? -1 : room;
        for (const s of [-1, 1]) g.box(s * (w / 2 + 0.0485), SILL_H - 0.02, z, 0.1, H + 0.04, 0.06, 0, 'bt');          // a hair into the opening: flush with the wall, its edge would show as a dashed line
        g.box(0, WINDOW_TOP - 0.0015, z, w + 0.26, 0.095, 0.08, 0);
        g.box(0, SILL_H - 0.07, z < 0 ? -0.286 : 0.27, w + 0.3, 0.075, z < 0 ? 0.14 : 0.12, 0, wallSide);
      }
      g.space = both; if (!shed) glass.at(o.x, 0, o.z, { ry }, () => sash(g, glass, w));
      if (out === 0) return;
      g.space = -1;
      const wide = Math.min(0.46, w / 2);
      if ([-1, 1].every(s => clearWall(level, survey, o, s * flip, out, wide + 0.12) && !doorNear(level, o, s * flip))) for (const s of [-1, 1]) {
        tags.use(tags.any([id, wall(s, 1.5)]));
        shutter(g, s * (w / 2 + 0.115 + wide / 2), wide, survey.paint.shutter);
      }
      if (shed) return;
      tags.use(dressing); g.space = room;
      const cloth = DRAPES[level.rooms[room]?.kind], c = cloth?.[(room + level.seed) % cloth.length];
      const beside = [-1, 1].some(s => { const t = s * (w / 2 + 0.15), x = o.x + (alongX ? t : -out * 0.45), z = o.z + (alongX ? -out * 0.45 : t); return level.props.some(p => { const q = PROPS[p.type], turn = p.rot & 1; return q.h > 1.3 && Math.abs(p.x - x) < (turn ? q.d : q.w) / 2 + 0.1 && Math.abs(p.z - z) < (turn ? q.w : q.d) / 2 + 0.1; }); });
      if (!cloth || beside) blind(g, w, 0.32); else {        // a bookcase right beside a window leaves no room for cloth
        g.paint(METAL.iron); g.tube([[-w / 2 - 0.3, WINDOW_TOP + 0.13, 0.36], [w / 2 + 0.3, WINDOW_TOP + 0.13, 0.36]], 0.014, 5);
        for (const s of [-1, 1]) {
          g.ball(s * (w / 2 + 0.32), WINDOW_TOP + 0.13, 0.36, 0.028, 0.028, 0.028, 6);
          curtain(g.paint(c, LAYER.FABRIC, 0.012), s * (w / 2 + 0.12), 0.36, 0.32, WINDOW_TOP + 0.12, SILL_H - 0.25, 0.022);
          g.paint(METAL.iron);
        }
      }
      g.space = -1; if (rnd() < 0.35) { tags.use(tags.any([id, wall(1, 0.7), wall(-1, 0.7)])); flowerBox(g, w, rnd); }
    });
  }
  tags.use(0); g.space = -1;
}
/** Wavy hanging cloth, centred on x. It is lit as seen from side (+1 = +z, -1 = -z). */
export function curtain(g, x, z, width, top, bottom, depth, folds = 4, side = 1) {
  const per = g.simple ? 2 : 4, n = folds * per, pinch = 0.8, ring = (y, k) => Array.from({ length: n + 1 }, (_, i) => [x + (i / n - 0.5) * width * k, y, z + Math.cos(i / per * Math.PI * 2) * depth * (0.6 + 0.4 * k)]);
  const rows = [ring(bottom, 1), ring(bottom + (top - bottom) * 0.75, pinch), ring(top, 0.95)];
  if (!g.simple) rows.splice(1, 0, ring(bottom + (top - bottom) * 0.35, 0.92));
  g.thin(() => g.skin(rows, { closed: false, flip: side > 0 }));
}

/** Does this door lead into a garden shed? survey: of any storey. */
export const isShedDoor = (survey, d) => !d.storey && survey.storeys[0].shed(Math.floor(d.x / CELL - 1e-6) + Math.floor(d.z / CELL - 1e-6) * N);

/** Architraves, thresholds, door mats and the hoods over the doors of the house. */
export function buildDoorFrames(g, level, survey, tags) {
  for (const d of level.doors) {
    g.tag = tags.tag(tags.door[d.id]); g.space = survey.beside(Math.floor(d.x / CELL - 1e-6) + Math.floor(d.z / CELL - 1e-6) * N);
    const out = outerSide(survey, d), ry = d.axis === 'x' ? (out > 0 ? Math.PI : 0) : (out > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.at(d.x, 0, d.z, { ry }, () => {
      g.paint(DOORWAY);
      for (const z of [-0.265, 0.265]) {
        for (const s of [-1, 1]) g.box(s * (d.w / 2 + 0.0635), 0, z, 0.13, DOOR_H + 0.02, 0.06, 0, 'bt');
        g.box(0, DOOR_H - 0.0015, z, d.w + 0.3, 0.125, 0.08, 0);
      }
      for (const s of [-1, 1]) g.box(s * (d.w / 2 - 0.012), 0, 0.045, 0.03, DOOR_H, 0.05, 0, 'bt' + (s < 0 ? 'l' : 'r'));     // stops
      g.paint(DOORWAY); g.box(0, -0.02, 0, d.w, 0.04, 0.5, 0, 'blr');
      if (!d.exterior || !out || level.storey || isShedDoor(survey, d)) return;
      g.space = -1; g.at(0, 0, -0.72, {}, () => doorMat(g));
      const cell = Math.floor(d.x / CELL - 1e-6) + Math.floor(d.z / CELL - 1e-6) * N; if (level.cover[cell + out * (d.axis === 'x' ? N : 1)]) return;       // a porch roof keeps the rain off already
      const alongX = d.axis === 'x';             // the hood hangs from the wall on both sides of the door
      g.tag = tags.any([-1, 1].map(s => s * (d.w / 2 + 0.25)).map(t => tags.wallPoint(d.x + (alongX ? t : 0), 2.4, d.z + (alongX ? 0 : t))));
      doorHood(g, d.w, survey.paint.roof);
    });
  }
  g.tag = 0; g.space = -1;
}

export function buildCeilings(g, level, survey, tags) {
  greedy(i => (level.above[i] && !isWallish(level.struct[i]) && (level.roomId[i] >= 0 || level.cover[i] === 1) ? (level.roomId[i] + 1) * 8192 + tags.tag(tags.roofAt[i]) : null), (x0, z0, x1, z1, key) => {
    const room = Math.floor(key / 8192) - 1, shed = room >= 0 && survey.isShed(room);
    g.tag = key % 8192; g.space = room;
    if (room < 0) g.paint(SOFFIT, LAYER.PLANKS); else g.paint(shed ? SHED.ceiling : CEILING, shed ? LAYER.PLANKS : LAYER.PLASTER);      // outdoors: the underside of a terrace or balcony
    slab(g, x0 * CELL, z0 * CELL, x1 * CELL, z1 * CELL, WALL_H, true);
  });
  g.tag = 0; g.space = -1;
}

/** Kitchen cabinets over the counters, pictures and the like on free stretches of inner wall. */
export function buildWallArt(g, level, tags, rnd) {
  const { struct, roomId, rooms } = level, kids = kidRooms(level.whole ?? level), blocked = new Uint8Array(N * N), paint = FURNISH.kitchen.paint, front = paint[(level.seed >>> 3) % paint.length];
  for (const p of level.props) {
    const own = roomId[Math.floor(p.x / CELL) + Math.floor(p.z / CELL) * N], tall = own >= 0 && !['rug', 'table', 'bed', 'sofa', 'armchair', 'plant', 'bathtub', 'laundry', 'toilet', 'cupboard', 'nightstand', 'chair', 'coffeetable', 'washer'].includes(p.type);
    if (tall) for (let z = -3; z <= 2; z++) for (let x = -3; x <= 2; x++) { const i = Math.floor(p.x / CELL) + x + (Math.floor(p.z / CELL) + z) * N; if (roomId[i] === own) blocked[i] = 1; }
    if (!['counter', 'stove', 'sink'].includes(p.type) || rooms[own]?.kind !== 'kitchen') continue;
    const a = p.rot * Math.PI / 2, [bx, bz] = [Math.round(Math.sin(a)), Math.round(Math.cos(a))], w = p.type === 'stove' ? 1 : 0.5;       // towards the wall behind it
    const wall = (x, z) => struct[Math.floor(x / CELL) + Math.floor(z / CELL) * N] === S.WALL; g.space = own;
    for (const s of [-1, 1]) {                     // in a corner the wall at its side gets tiles as well
      const x = p.x + bz * s * (w / 2 + 0.25), z = p.z + bx * s * (w / 2 + 0.25);
      if (!wall(x, z)) continue;
      g.tag = tags.any([tags.wallPoint(x, 1.2, z)]);
      g.at(p.x + bz * s * w / 2, 0, p.z + bx * s * w / 2, { ry: Math.atan2(-bz * s, -bx * s) }, () => tilesBehind(g, 0.5, 0.9, 1.45));
    }
    const at = (w > 0.5 ? [-0.25, 0.25] : [0]).map(t => [p.x + bx * 0.5 + bz * t, p.z + bz * 0.5 + bx * t]);
    if (!at.every(([x, z]) => wall(x, z))) continue;
    g.tag = tags.any(at.flatMap(([x, z]) => [1.2, 2].map(y => tags.wallPoint(x, y, z))));
    g.at(p.x + bx * 0.25, 0, p.z + bz * 0.25, { ry: a + Math.PI }, () => wallCabinet(g, w, front, p.type));
  }
  const used = [], timed = new Set(), x_ = i => (i % N + 0.5) * CELL, z_ = i => (((i / N) | 0) + 0.5) * CELL;
  const inFlight = (x, z) => level.stairs.some(s => (s.storey === level.storey || s.storey + 1 === level.storey) && x > s.box.x0 - 0.3 && x < s.box.x1 + 0.3 && z > s.box.z0 - 0.3 && z < s.box.z1 + 0.3);
  for (const [dx, dz] of SIDES) for (let i = 0; i < N * N; i++) {
    const id = roomId[i];
    if (id < 0 || rooms[id].kind === 'shed' || inFlight(x_(i), z_(i)) || rnd() > 0.45) continue;
    const step = dx ? N : 1, x = x_(i), z = z_(i);
    if (![-2, -1, 0, 1, 2].every(k => roomId[i + k * step] === id && struct[i + k * step + dx + dz * N] === S.WALL && !blocked[i + k * step])) continue;
    if (used.some(u => u[2] === id && Math.hypot(u[0] - x, u[1] - z) < 2.6)) continue;
    used.push([x, z, id]);
    g.space = id; g.tag = tags.any([-0.5, 0, 0.5].flatMap(t => [1.95, 1.4].map(y => tags.wallPoint(x + dx * 0.5 + (dx ? 0 : t), y, z + dz * 0.5 + (dx ? t : 0)))));
    const ry = dz < 0 ? 0 : dz > 0 ? Math.PI : dx < 0 ? Math.PI / 2 : -Math.PI / 2;       // local +z = into the room
    g.at(x + dx * 0.25, 1.62, z + dz * 0.25, { ry }, () => { if (wallThing(g, kids.has(id) ? 'kids' : rooms[id].kind, rnd, timed.has(id))) timed.add(id); });
  }
  g.tag = 0; g.space = -1;
}
export { TRIM };
