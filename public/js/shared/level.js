// Level = decoded MarkovJunior grid + derived data (props, spots, doors, solids, spawns, walkability).
// All layout decisions are made by the rewrite rules in house-yard.model.js. This file only reads the
// letters, rejects unlucky runs, and computes geometry from them.
import {
  GRID, CELL, WORLD, WALL_H, DOOR_H, SILL_H, WINDOW_TOP, FENCE_H, HEDGE_H, STEP_UP, PROPS, FLOOR, STRUCT, ROLE, fwd,
} from './constants.js';
import { Interpreter } from './mj/interpreter.js';
import { HOUSE_YARD_XML } from './house-yard.model.js';

const N = GRID, SIZE = N * N;
const DIRS = [1, -1, N, -N];                       // +x, -x, +z, -z (safe: the fence ring keeps us off the border)
const MAX_ATTEMPTS = 40, SEED_STRIDE = 7919, DOOR_THICKNESS = 0.12;
const sq = (x, z) => x * x + z * z;                 // squared length: exact here, unlike Math.hypot across engines

// ---- the letters -----------------------------------------------------------------------
const STRUCT_OF = { W: STRUCT.WALL, O: STRUCT.WINDOW, D: STRUCT.DOOR, F: STRUCT.FENCE, H: STRUCT.HEDGE };
const ROOM_OF = { L: 'living', K: 'kitchen', B: 'bedroom', A: 'bathroom', h: 'hall', S: 'study', s: 'shed' };
const FLOOR_OF = {
  '.': FLOOR.GRASS, p: FLOOR.PATH, t: FLOOR.PATIO, '~': FLOOR.WATER, c: FLOOR.CONCRETE, s: FLOOR.CONCRETE,
  L: FLOOR.WOOD, h: FLOOR.WOOD, S: FLOOR.WOOD, K: FLOOR.TILE, A: FLOOR.TILE, B: FLOOR.CARPET,
};
// Props are drawn in a few materials: X wood/dark, Y fabric, Z enamel/white, G leaves/green. Each connected
// block of those letters is one prop, recognised by its shape + colours. Drawn here at rot 0: the first
// row is the front (-z), the last row the back. Every rotation of every entry is unique.
const SHAPES = {
  bed: 'YYY/YYY/YYY/ZZZ', wardrobe: 'XZX/XXX', bathtub: 'ZZZZ/ZYYZ', sofa: 'YYYY/XXXX', table: 'XXXX/XXXX',
  laundry: 'YY/ZZ', armchair: 'YY/XX', fridge: 'ZZ/XX', crate: 'XX/XX', rock: 'ZZ/ZZ', bin: 'XX/GG',
  bookshelf: 'XXX', tv: 'XZX', bench: 'XYX', stove: 'ZZ', toilet: 'Y', sink: 'Z', plant: 'G',
  doghouse: 'XYX/XXX/XXX', bush: 'GGG/GGG/GGG', tree: 'GGG/GXG/GGG',
  car: 'XXXX/XXXX/ZZZZ/XXXX/XXXX/XXXX/ZZZZ/XYYX', bookcase: 'XXX/XXX',   // bookcase = two shelves back to back
};
const SINGLES = { C: 'counter', l: 'lamp', f: 'flowers' };    // one cell = one prop
const FLAT = new Set(['bookshelf', 'tv', 'bench', 'stove', 'toilet', 'sink', 'plant', 'counter']);   // facing read off the wall behind

/** Quarter-turns a pattern the way object.rotation.y = +90 deg turns a prop (front -z becomes -x). */
function turn(rows) {
  const w = rows[0].length, d = rows.length;
  return Array.from({ length: w }, (_, z) => Array.from({ length: d }, (_, x) => rows[x][w - 1 - z]).join(''));
}
const LOOKUP = new Map();
for (const [type, shape] of Object.entries(SHAPES))
  for (let rot = 0, rows = shape.split('/'); rot < 4; rot++, rows = turn(rows)) {
    const key = rows.join('/'), old = LOOKUP.get(key);
    if (!old) LOOKUP.set(key, { type, rot });
    else if (old.type !== type) throw new Error(`ambiguous prop shape ${key}: ${old.type} / ${type}`);
  }
// rot -> cell step towards the prop's back
const BACK = [N, 1, -N, -1];

// ---- decoding --------------------------------------------------------------------------
let machine = null;

function decode(cells, seed, attempt) {
  const struct = new Uint8Array(SIZE), floor = new Uint8Array(SIZE), roomId = new Int16Array(SIZE).fill(-1);
  const problems = [], rooms = [], props = [];
  for (let i = 0; i < SIZE; i++) struct[i] = STRUCT_OF[cells[i]] ?? STRUCT.OPEN;
  const at = i => [i % N, (i / N) | 0];

  /** Flood fill from i over cells accepted by ok(j); returns the visited cells. */
  const flood = (i, seen, ok) => {
    const out = [i];
    seen[i] = 1;
    for (let h = 0; h < out.length; h++) for (const d of DIRS) {
      const j = out[h] + d;
      if (j >= 0 && j < SIZE && !seen[j] && ok(j)) { seen[j] = 1; out.push(j); }
    }
    return out;
  };

  // props
  const isBlock = i => 'XYZG'.includes(cells[i]);
  const seen = new Uint8Array(SIZE);
  const addProp = (type, x0, z0, rot) => {
    const { w, d } = PROPS[type], [W, D] = rot & 1 ? [d, w] : [w, d];
    props.push({ id: props.length, type, x: x0 * CELL + W / 2, z: z0 * CELL + D / 2, rot, spot: -1 });
  };
  const isStruct = i => struct[i] !== STRUCT.OPEN;
  /** Rotation of a shallow prop from what stands behind it; `rots` are the candidates. */
  const facing = (block, rots) => {
    const inBlock = i => block.includes(i);
    const score = r => {
      let s = 0;
      for (const i of block) {
        const b = i + BACK[r], f = i - BACK[r];
        if (!inBlock(b)) s += struct[b] === STRUCT.WALL ? 2 : isStruct(b) ? 1 : 0;
        if (!inBlock(f)) s -= isStruct(f) || isBlock(f) || cells[f] === 'C' ? 1.5 : 0;
      }
      return s;
    };
    return rots.reduce((best, r) => (score(r) > score(best) ? r : best), rots[0]);
  };
  for (let i = 0; i < SIZE; i++) {
    if (SINGLES[cells[i]]) {
      const type = SINGLES[cells[i]], [x, z] = at(i);
      addProp(type, x, z, FLAT.has(type) ? facing([i], [0, 1, 2, 3]) : 0);
      continue;
    }
    if (cells[i] === 'R') {                        // rug: 4 x 3 of its own letter, first cell = top left corner
      if (seen[i]) continue;
      const block = flood(i, seen, j => cells[j] === 'R'), [x, z] = at(i);
      if (block.length !== 12) problems.push(`rug of ${block.length} cells`);
      addProp('rug', x, z, cells[i + 3] === 'R' ? 0 : 1);
      continue;
    }
    if (!isBlock(i) || seen[i]) continue;
    const block = flood(i, seen, isBlock).sort((a, b) => a - b), xs = block.map(j => j % N);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = at(i)[1], z1 = at(block.at(-1))[1], rows = [];
    for (let z = z0; z <= z1; z++) rows.push(cells.slice(x0 + z * N, x1 + 1 + z * N));
    const hit = LOOKUP.get(rows.join('/'));
    if (!hit) { problems.push(`unknown prop ${rows.join('/')}`); continue; }
    let { type, rot } = hit;
    if (type === 'bookcase') {
      if (rot & 1) { addProp('bookshelf', x0, z0, 1); addProp('bookshelf', x0 + 1, z0, 3); }
      else { addProp('bookshelf', x0, z0, 0); addProp('bookshelf', x0, z0 + 1, 2); }
      continue;
    }
    if (FLAT.has(type)) rot = facing(block, block.length === 1 ? [0, 1, 2, 3] : [rot, rot + 2]);
    addProp(type, x0, z0, rot);
  }

  // rooms: connected cells of one floor letter, plus the furniture standing on it
  const inRoom = new Uint8Array(SIZE), isProp = i => 'XYZGCR'.includes(cells[i]);
  for (let i = 0; i < SIZE; i++) {
    const kind = ROOM_OF[cells[i]];
    if (!kind || inRoom[i]) continue;
    const letter = cells[i], block = flood(i, inRoom, j => cells[j] === letter || isProp(j));
    const id = rooms.length, box = { x0: N, z0: N, x1: 0, z1: 0 };
    for (const j of block) {
      const [x, z] = at(j);
      roomId[j] = id;
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x + 1);
      box.z0 = Math.min(box.z0, z); box.z1 = Math.max(box.z1, z + 1);
    }
    // centre of the bounding box, or the room cell closest to it for L and T shaped rooms
    let cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2;
    if (roomId[(cx | 0) + (cz | 0) * N] !== id) {
      const dist = j => sq((j % N) + 0.5 - cx, ((j / N) | 0) + 0.5 - cz);
      const [x, z] = at(block.reduce((a, b) => (dist(b) < dist(a) ? b : a)));
      cx = x + 0.5; cz = z + 0.5;
    }
    rooms.push({
      id, kind, cells: block.length, x: cx * CELL, z: cz * CELL,
      x0: box.x0 * CELL, z0: box.z0 * CELL, x1: box.x1 * CELL, z1: box.z1 * CELL,
    });
  }

  // floor kinds: cells under props and structures inherit from the nearest bare floor of the same area
  const known = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) if (cells[i] in FLOOR_OF) { floor[i] = FLOOR_OF[cells[i]]; known[i] = 1; }
  for (const pass of [i => !isStruct(i), () => true]) {        // props first, then run floors under walls and doors
    const queue = Array.from(known.keys()).filter(i => known[i]).sort((a, b) => (roomId[b] >= 0) - (roomId[a] >= 0) || a - b);
    for (let h = 0; h < queue.length; h++) for (const d of DIRS) {
      const j = queue[h] + d;
      if (j >= 0 && j < SIZE && !known[j] && pass(j)) { known[j] = 1; floor[j] = floor[queue[h]]; queue.push(j); }
    }
  }

  // doors (2 cells) and windows (runs of cells)
  const doors = [], windows = [], used = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    if (used[i] || (struct[i] !== STRUCT.DOOR && struct[i] !== STRUCT.WINDOW)) continue;
    const kind = struct[i], alongX = struct[i - 1] !== STRUCT.OPEN && struct[i + 1] !== STRUCT.OPEN, step = alongX ? 1 : N;
    let n = 0;
    for (let j = i; struct[j] === kind; j += step) { used[j] = 1; n++; }
    const [cx, cz] = at(i), w = n * CELL, axis = alongX ? 'x' : 'z';
    const x = cx * CELL + (alongX ? w / 2 : CELL / 2), z = cz * CELL + (alongX ? CELL / 2 : w / 2);
    if (kind === STRUCT.WINDOW) { windows.push({ x, z, axis, w }); continue; }
    if (n !== 2) problems.push(`door of ${n} cells`);
    const side = alongX ? N : 1, t = DOOR_THICKNESS / 2;
    doors.push({
      id: doors.length, x, z, axis, w,
      box: alongX ? { x0: x - w / 2, y0: 0, z0: z - t, x1: x + w / 2, y1: DOOR_H, z1: z + t }
        : { x0: x - t, y0: 0, z0: z - w / 2, x1: x + t, y1: DOOR_H, z1: z + w / 2 },
      exterior: roomId[i - side] < 0 || roomId[i + side] < 0,
    });
  }
  const strays = [...new Set(cells)].filter(c => !(c in STRUCT_OF || c in FLOOR_OF || c in SINGLES || 'XYZGR'.includes(c)));
  if (strays.length) problems.push(`marker letters left over: ${strays.join('')}`);
  return { seed, attempt, size: N, cells, struct, floor, roomId, rooms, props, spots: [], doors, windows, problems };
}

// ---- geometry --------------------------------------------------------------------------
/** Covers the cells accepted by test(i) with few rectangles (greedy, longest run first). */
function rectangles(test) {
  const done = new Uint8Array(SIZE), out = [], free = (x, z) => x < N && z < N && !done[x + z * N] && test(x + z * N);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!free(x, z)) continue;
    let w = 1, d = 1;
    while (free(x + w, z)) w++;
    while (free(x, z + d)) d++;
    const rowFree = zz => { for (let k = 0; k < w; k++) if (!free(x + k, zz)) return false; return true; };
    const colFree = xx => { for (let k = 0; k < d; k++) if (!free(xx, z + k)) return false; return true; };
    if (w >= d) { d = 1; while (rowFree(z + d)) d++; } else { w = 1; while (colFree(x + w)) w++; }
    for (let a = 0; a < d; a++) done.fill(1, x + (z + a) * N, x + w + (z + a) * N);
    out.push({ x0: x * CELL, z0: z * CELL, x1: (x + w) * CELL, z1: (z + d) * CELL });
  }
  return out;
}

/** World-space footprint of a prop: the full one, or its collision box when `solid`. */
export function propBox(prop, solid = false) {
  const { w, d, h, trunk } = PROPS[prop.type];
  const [W, D] = solid && trunk ? [trunk, trunk] : prop.rot & 1 ? [d, w] : [w, d];
  return { x0: prop.x - W / 2, y0: 0, z0: prop.z - D / 2, x1: prop.x + W / 2, y1: h, z1: prop.z + D / 2 };
}

function buildSolids(level) {
  const { struct, roomId, props } = level, solids = [];
  const add = (kind, y0, y1, test) => {
    for (const r of rectangles(test)) solids.push({ x0: r.x0, y0, z0: r.z0, x1: r.x1, y1, z1: r.z1, kind });
  };
  const is = kind => i => struct[i] === kind;
  add('wall', 0, WALL_H, is(STRUCT.WALL));
  add('sill', 0, SILL_H, is(STRUCT.WINDOW));
  add('lintel', WINDOW_TOP, WALL_H, is(STRUCT.WINDOW));
  add('lintel', DOOR_H, WALL_H, is(STRUCT.DOOR));
  add('fence', 0, FENCE_H, is(STRUCT.FENCE));
  add('hedge', 0, HEDGE_H, is(STRUCT.HEDGE));
  add('roof', WALL_H, WALL_H + 0.2, i => roomId[i] >= 0 || (struct[i] >= STRUCT.WALL && struct[i] <= STRUCT.DOOR));
  for (const p of props) if (PROPS[p.type].solid !== false) solids.push({ ...propBox(p, true), kind: 'prop', prop: p.id });
  return solids;
}

/** 1 where an actor of the seeker's radius fits standing on the cell centre. */
function buildWalkable(level) {
  const walkable = new Uint8Array(SIZE).fill(1), r = ROLE.seeker.radius;
  for (const s of level.solids) {
    if (s.y0 >= ROLE.seeker.height || s.y1 <= STEP_UP) continue;
    for (let z = Math.max(0, Math.floor((s.z0 - r) / CELL)); z < N && z * CELL < s.z1 + r; z++)
      for (let x = Math.max(0, Math.floor((s.x0 - r) / CELL)); x < N && x * CELL < s.x1 + r; x++) {
        const px = (x + 0.5) * CELL, pz = (z + 0.5) * CELL;
        const dx = Math.max(s.x0 - px, 0, px - s.x1), dz = Math.max(s.z0 - pz, 0, pz - s.z1);
        if (dx * dx + dz * dz < r * r) walkable[x + z * N] = 0;
      }
  }
  for (let i = 0; i < SIZE; i++) if (level.struct[i] === STRUCT.DOOR) walkable[i] = 1;
  return walkable;
}

/** Breadth-first walking distance in cells from a set of cells (-1 = unreachable), 4-connected. */
export function walkDistance(level, starts) {
  const dist = new Int32Array(SIZE).fill(-1), q = [];
  for (const i of starts) if (level.walkable[i]) { dist[i] = 0; q.push(i); }
  for (let h = 0; h < q.length; h++) for (const d of DIRS) {
    const j = q[h] + d;
    if (j >= 0 && j < SIZE && dist[j] < 0 && level.walkable[j]) { dist[j] = dist[q[h]] + 1; q.push(j); }
  }
  return dist;
}
export const cellAt = (x, z) => Math.floor(x / CELL) + Math.floor(z / CELL) * N;
/**
 * Forgets walkable crumbs: a few cells wedged between furniture that nobody can walk to. Bigger cut-off
 * areas are left in place for validateLevel to reject.
 */
function dropCrumbs(level) {
  const { walkable } = level, seen = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    if (!walkable[i] || seen[i]) continue;
    const area = [i];
    seen[i] = 1;
    for (let h = 0; h < area.length; h++) for (const d of DIRS) {
      const j = area[h] + d;
      if (walkable[j] && !seen[j]) { seen[j] = 1; area.push(j); }
    }
    if (area.length <= CRUMB) for (const j of area) walkable[j] = 0;
  }
}
const CRUMB = 4;

const centre = i => ({ x: ((i % N) + 0.5) * CELL, z: (((i / N) | 0) + 0.5) * CELL });

const MAX_EXIT = 1.65;                              // spot centre -> exit point, metres (SPOT.reach is 1.7)
/** Hiding spots: one per prop that allows it, with the standing point hiders step out to (front preferred). */
function buildSpots(level, reach) {
  for (const p of level.props) {
    if (!PROPS[p.type].spot) continue;
    const f = -BACK[p.rot], fx = f % N ? Math.sign(f) : 0, fz = f % N ? 0 : Math.sign(f);
    let best = null, bestCost = Infinity;
    for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
      const x = Math.floor(p.x / CELL) + dx, z = Math.floor(p.z / CELL) + dz, i = x + z * N;
      if (x < 0 || z < 0 || x >= N || z >= N || reach[i] < 0) continue;
      const c = centre(i), d = Math.sqrt(sq(c.x - p.x, c.z - p.z));
      const sameSide = level.roomId[i] === level.roomId[cellAt(p.x, p.z)] && level.struct[i] !== STRUCT.DOOR;
      const cost = d - 0.35 * ((c.x - p.x) * fx + (c.z - p.z) * fz) / d;
      if (sameSide && d <= MAX_EXIT && cost < bestCost - 1e-9) { best = c; bestCost = cost; }
    }
    if (!best) { level.problems.push(`no way out of the ${p.type} at ${p.x},${p.z}`); continue; }
    p.spot = level.spots.length;
    level.spots.push({ id: p.spot, prop: p.id, type: p.type, x: p.x, z: p.z, y: 0, exit: best, box: propBox(p) });
  }
}

/** Fence openings drawn by the path and the driveway: purely decorative, they stay solid. */
function findGates(level) {
  const gates = [];
  for (const [kind, letter] of [['gate', 'p'], ['driveway', 'c']]) {
    let run = [];
    for (let x = 1; x < N; x++) {
      if (level.cells[x + (N - 2) * N] === letter) run.push(x);
      else if (run.length) { gates.push({ kind, x: (run[0] + run.length / 2) * CELL, z: WORLD - CELL / 2, axis: 'x', w: run.length * CELL }); run = []; }
    }
  }
  return gates;
}

/** Yaw that looks from a towards b (rounded: engines disagree on the last digit of atan2). */
const look = (a, b) => Math.round(Math.atan2(-(b.x - a.x), -(b.z - a.z)) * 1000) / 1000;
const SEEKER_GAP = 8;                               // metres between the seeker and the closest hider at round start

function placeSpawns(level) {
  const gate = level.gates.find(g => g.kind === 'gate');
  const hall = level.rooms.find(r => r.kind === 'hall');
  if (!gate || !hall) { level.problems.push('no gate or no hall'); return; }
  // seeker: on the path, far enough inside the gate for the camera behind him, looking at the house
  let spawn = -1;
  for (let z = N - 6; z > N - 11 && spawn < 0; z--) {
    const i = cellAt(gate.x, z * CELL);
    if (level.walkable[i]) spawn = i;
  }
  if (spawn < 0) { level.problems.push('gate is blocked'); return; }
  // the front door: first exterior hall door the seeker can walk to
  const fromGate = walkDistance(level, [spawn]);
  const front = level.doors.filter(d => d.exterior && level.roomId[cellAt(d.x, d.z - 0.5)] === hall.id && d.axis === 'x')
    .sort((a, b) => fromGate[cellAt(a.x, a.z)] - fromGate[cellAt(b.x, b.z)])[0];
  if (!front) { level.problems.push('no front door'); return; }
  level.frontDoor = front.id;
  level.seekerSpawn = { ...centre(spawn), yaw: 0 };
  level.seekerSpawn.yaw = look(level.seekerSpawn, front);
  // hiders: the ten nearest spread-out cells around the front door, inside the house
  const dist = walkDistance(level, [cellAt(front.x, front.z)]), picks = [];
  const order = Array.from(dist.keys()).filter(i => dist[i] > 1 && level.roomId[i] >= 0 && level.struct[i] === STRUCT.OPEN)
    .sort((a, b) => dist[a] - dist[b] || a - b);
  for (const i of order) {
    const c = centre(i);
    if (picks.length < 10 && sq(c.x - level.seekerSpawn.x, c.z - level.seekerSpawn.z) >= SEEKER_GAP ** 2 &&
        picks.every(p => sq(p.x - c.x, p.z - c.z) >= 0.9)) picks.push(c);
  }
  level.hiderSpawns = picks.map(c => ({ ...c, yaw: look(front, c) }));
  if (picks.length < 10) level.problems.push(`only ${picks.length} hider spawns`);
  clearView(level, front, fromGate);
}

const VIEW = { ahead: 2.2, wide: 0.4 };             // metres in front of Sahur that nothing may stand in when he takes the blindfold off
/** Turns Sahur a little away from the front door, or moves him a step or two, if a lamp post or a hedge would be right in his face. */
function clearView(level, front, reach) {
  const { x, z } = level.seekerSpawn;
  const near = [...level.solids, ...level.doors.map(d => d.box)].filter(s => s.y0 < ROLE.seeker.height && s.y1 > STEP_UP && s.x0 < x + 4 && s.x1 > x - 4 && s.z0 < z + 4 && s.z1 > z - 4);
  const isClear = (p, yaw) => {
    const [fx, fz] = fwd(yaw);
    for (let d = VIEW.wide; d <= VIEW.ahead - VIEW.wide; d += 0.1) {
      const px = p.x + fx * d, pz = p.z + fz * d;
      if (near.some(s => Math.max(s.x0 - px, px - s.x1, s.z0 - pz, pz - s.z1) < VIEW.wide)) return false;
    }
    return true;
  };
  let best = null, bestCost = Infinity;
  for (const dz of [0, -1]) for (const dx of [0, -1, 1, -2, 2]) {
    const p = { x: x + dx * CELL, z: z + dz * CELL };
    if (reach[cellAt(p.x, p.z)] < 0 || level.hiderSpawns.some(h => sq(h.x - p.x, h.z - p.z) < SEEKER_GAP ** 2)) continue;
    for (let turn = -12; turn <= 12; turn++) {
      const yaw = Math.round((look(p, front) + turn * 0.12) * 1000) / 1000, cost = Math.abs(turn) * 0.12 + Math.abs(dx) * 0.2 + Math.abs(dz) * 0.2;
      if (cost < bestCost - 1e-9 && isClear(p, yaw)) { best = { ...p, yaw }; bestCost = cost; }
    }
  }
  if (best) level.seekerSpawn = best;
}

// ---- validation ------------------------------------------------------------------------
export const TARGETS = { rooms: [5, 9], doors: [6, 15], exterior: 2, windows: 6, spots: [14, 26], spotsInside: 5, spotsOutside: 5, footprint: [20, 16] };

/** Everything a playable map must satisfy; returns a list of complaints (empty = good). */
export function validateLevel(level) {
  const bad = [], { rooms, doors, windows, spots, props, struct, walkable, roomId } = level;
  const T = TARGETS, within = (n, [lo, hi], what) => { if (n < lo || n > hi) bad.push(`${n} ${what}`); };
  const house = rooms.filter(r => r.kind !== 'shed'), count = kind => rooms.filter(r => r.kind === kind).length;
  within(house.length, T.rooms, 'rooms');
  within(doors.filter(d => !(d.exterior && nextToShed(level, d))).length, T.doors, 'doors');
  if (doors.filter(d => d.exterior && !nextToShed(level, d)).length < T.exterior) bad.push('too few exterior doors');
  if (windows.length < T.windows) bad.push(`${windows.length} windows`);
  within(spots.length, T.spots, 'spots');
  const inside = spots.filter(s => roomId[cellAt(s.x, s.z)] >= 0).length;
  if (inside < T.spotsInside || spots.length - inside < T.spotsOutside) bad.push(`spots ${inside} in / ${spots.length - inside} out`);
  for (const kind of ['living', 'kitchen', 'bathroom', 'hall', 'shed']) if (count(kind) !== 1) bad.push(`${count(kind)} x ${kind}`);
  if (!count('bedroom')) bad.push('no bedroom');
  const w = Math.max(...house.map(r => r.x1)) - Math.min(...house.map(r => r.x0)) + 2 * CELL;
  const d = Math.max(...house.map(r => r.z1)) - Math.min(...house.map(r => r.z0)) + 2 * CELL;
  if (Math.max(w, d) < T.footprint[0] || Math.min(w, d) < T.footprint[1]) bad.push(`footprint ${w} x ${d}`);

  // furniture that makes a room what it is
  const has = (type, kind) => props.some(p => p.type === type && (!kind || rooms[roomId[cellAt(p.x, p.z)]]?.kind === kind));
  for (const [type, kind] of [['fridge', 'kitchen'], ['stove', 'kitchen'], ['sink', 'kitchen'], ['bathtub', 'bathroom'],
    ['toilet', 'bathroom'], ['sink', 'bathroom'], ['sofa', 'living'], ['tv', 'living'], ['car'], ['doghouse']]) if (!has(type, kind)) bad.push(`no ${type}`);
  for (const r of rooms) if (r.kind === 'bedroom' && !props.some(p => p.type === 'bed' && roomId[cellAt(p.x, p.z)] === r.id)) bad.push('bedroom without a bed');

  // connectivity: one walkable component that covers every room, door and exit
  if (!level.seekerSpawn) return bad;
  const dist = walkDistance(level, [cellAt(level.seekerSpawn.x, level.seekerSpawn.z)]);
  let stranded = 0;
  for (let i = 0; i < SIZE; i++) if (walkable[i] && dist[i] < 0) stranded++;
  if (stranded) bad.push(`${stranded} walkable cells cut off`);
  for (const r of rooms) if (!roomId.some((id, i) => id === r.id && dist[i] >= 0)) bad.push(`${r.kind} unreachable`);
  for (const door of doors) if (dist[cellAt(door.x, door.z)] < 0) bad.push('door unreachable');
  for (const s of spots) if (dist[cellAt(s.exit.x, s.exit.z)] < 0) bad.push(`${s.type} unreachable`);

  // loops: rooms you can leave in more than one way
  const exits = rooms.map(() => 0);
  for (const door of doors) for (const id of doorSides(level, door)) if (id >= 0) exits[id]++;
  if (exits.filter(n => n >= 2).length < 2) bad.push('no loops');
  if (struct.length !== SIZE) bad.push('bad grid');
  return bad;
}
/** Room ids on both sides of a door (-1 = outdoors). */
export function doorSides(level, door) {
  const i = cellAt(door.x, door.z), side = door.axis === 'x' ? N : 1;
  return [level.roomId[i - side], level.roomId[i + side]];
}
const nextToShed = (level, door) => doorSides(level, door).some(id => level.rooms[id]?.kind === 'shed');

// ---- entry points ----------------------------------------------------------------------
function build(seed, attempt) {
  machine ??= new Interpreter(HOUSE_YARD_XML, N, N, 1);
  const { state, characters } = machine.run((seed + SEED_STRIDE * attempt) & 0x7fffffff);
  const level = decode(Array.from(state, v => characters[v]).join(''), seed, attempt);
  level.solids = buildSolids(level);
  level.walkable = buildWalkable(level);
  dropCrumbs(level);
  level.gates = findGates(level);
  placeSpawns(level);
  buildSpots(level, level.seekerSpawn ? walkDistance(level, [cellAt(level.seekerSpawn.x, level.seekerSpawn.z)]) : new Int32Array(SIZE).fill(-1));
  level.problems.push(...validateLevel(level));
  return level;
}

/**
 * Deterministic map for a seed. Runs the model again with a derived seed when a layout is not playable;
 * onAttempt sees every try (statistics).
 */
export function generateLevel(seed, onAttempt = () => {}) {
  seed = Math.trunc(Number(seed) || 0) & 0x7fffffff;
  let best = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const level = build(seed, attempt);
    onAttempt(level);
    if (!best || level.problems.length < best.problems.length) best = level;
    if (!best.problems.length) break;
  }
  return best;
}

const cache = new Map();
/** generateLevel with a 3-entry cache (most recently used last). */
export function getLevel(seed) {
  const level = cache.get(seed) ?? generateLevel(seed);
  cache.delete(seed); cache.set(seed, level);
  if (cache.size > 3) cache.delete(cache.keys().next().value);
  return level;
}
