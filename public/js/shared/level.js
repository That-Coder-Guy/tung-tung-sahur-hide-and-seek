// Level = decoded 3D MarkovJunior grid + derived data. All layout decisions are made by the rewrite rules in
// house-yard.model.js; this file only reads the letters, rejects unlucky runs, and computes geometry from them.
// Grid layers: 2k = storey k, 2k-1 = the slab below storey k. Decoded arrays hold the storeys only: i = x + z*N + k*SIZE.
import {
  GRID, CELL, WORLD, WALL_H, DOOR_H, SILL_H, WINDOW_TOP, FENCE_H, HEDGE_H, STEP_UP, PROPS, FLOOR, STRUCT, ROLE,
  STOREY_H, SLAB_H, STAIR_RISE, TREAD_T, RAIL_H, RAIL_T, fwd,
} from './constants.js';
import { Interpreter } from './mj/interpreter.js';
import { HOUSE_YARD_XML } from './house-yard.model.js';

export const N = GRID, SIZE = N * N, LAYERS = 6;
const DIRS = [1, -1, N, -N];                       // +x, -x, +z, -z (safe: the fence ring keeps us off the border)
const BACK = [N, 1, -N, -1];                       // rot -> cell step towards a prop's back; -BACK[dir] = forward
const MAX_ATTEMPTS = 40, SEED_STRIDE = 7919, DOOR_THICKNESS = 0.12;
const sq = (x, z) => x * x + z * z;                 // squared length: exact here, unlike Math.hypot across engines
const r3 = v => Math.round(v * 1000) / 1000;

// ---- the letters -----------------------------------------------------------------------
const STRUCT_OF = { W: STRUCT.WALL, O: STRUCT.WINDOW, D: STRUCT.DOOR, F: STRUCT.FENCE, H: STRUCT.HEDGE, N: STRUCT.STAIR, v: STRUCT.VOID, '^': STRUCT.VOID };
const ROOM_OF = { L: 'living', K: 'kitchen', B: 'bedroom', A: 'bathroom', h: 'hall', S: 'study', s: 'shed', p: 'dining', f: 'laundry' };
const GARDEN_TOO = 'pf';                          // letters that are a path or flowers outdoors and a room indoors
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
  closet: 'XZZX/XXXX', dresser: 'ZXZ', coffeetable: 'XX', washer: 'ZZZ/XXX', shelves: 'XXXXXX',
  car: 'XXXX/XXXX/ZZZZ/XXXX/XXXX/XXXX/ZZZZ/XYYX', bookcase: 'XXX/XXX',   // bookcase = two shelves back to back
};
const FLAT = new Set(['bookshelf', 'shelves', 'dresser', 'coffeetable', 'nightstand', 'chair', 'table', 'tv', 'bench', 'stove', 'toilet', 'sink', 'plant', 'counter']);   // facing read off the wall behind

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

export const cellAt = (x, z, storey = 0) => Math.floor(x / CELL) + Math.floor(z / CELL) * N + storey * SIZE;
const at = i => [i % N, ((i / N) | 0) % N, (i / SIZE) | 0];
const centre = i => { const [x, z, k] = at(i); return { x: (x + 0.5) * CELL, y: k * STOREY_H, z: (z + 0.5) * CELL }; };

// ---- decoding --------------------------------------------------------------------------
function decode(cells, seed, attempt) {
  const problems = [];
  // storeys = layers 0, 2, 4 with a room in them, joined into one string so that i addresses them all
  let K = 3;
  while (K > 1 && !/[LKBAhS]/.test(cells.slice((2 * K - 2) * SIZE, (2 * K - 1) * SIZE))) K--;
  let L = '';
  for (let k = 0; k < K; k++) L += cells.slice(2 * k * SIZE, (2 * k + 1) * SIZE);
  const TOTAL = K * SIZE, struct = new Uint8Array(TOTAL), floor = new Uint8Array(TOTAL), roomId = new Int16Array(TOTAL).fill(-1);
  const slab = new Uint8Array(TOTAL + SIZE).fill(1, 0, SIZE), rooms = [], props = [];
  const under = i => cells[i + ((i / SIZE) | 0) * SIZE - SIZE];           // the letter in the slab layer below storey cell i
  for (let i = 0; i < TOTAL; i++) struct[i] = STRUCT_OF[L[i]] ?? STRUCT.OPEN;
  for (let i = SIZE; i < TOTAL + SIZE; i++) slab[i] = 'sW'.includes(under(i)) ? 1 : 0;
  const isStruct = i => struct[i] !== STRUCT.OPEN;

  /** Flood fill from i over cells accepted by ok(j); returns the visited cells. */
  const flood = (i, seen, ok) => {
    const out = [i];
    seen[i] = 1;
    for (let h = 0; h < out.length; h++) for (const d of DIRS) {
      const j = out[h] + d;
      if (j >= 0 && j < TOTAL && !seen[j] && ok(j)) { seen[j] = 1; out.push(j); }
    }
    return out;
  };

  // outdoors on the ground: whatever one gets to from the fence without a door
  const out = new Uint8Array(TOTAL); flood(N + 1, out, j => j < SIZE && !(L[j] in STRUCT_OF && L[j] !== 'H'));
  const garden = i => i < SIZE && out[i];

  // rooms: connected cells of one floor letter, plus the furniture standing on it (halls: plus stairs and stairwell)
  const inRoom = new Uint8Array(TOTAL), isProp = i => !garden(i) && 'XYZGCR'.includes(L[i]);
  for (let i = 0; i < TOTAL; i++) {
    const kind = ROOM_OF[L[i]];
    if (!kind || inRoom[i] || (GARDEN_TOO.includes(L[i]) && garden(i))) continue;
    const letter = L[i], block = flood(i, inRoom, j => L[j] === letter || isProp(j) || (letter === 'h' && (L[j] === 'N' || L[j] === 'v')));
    const id = rooms.length, box = { x0: N, z0: N, x1: 0, z1: 0 }, storey = at(i)[2];
    for (const j of block) {
      const [x, z] = at(j);
      roomId[j] = id;
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x + 1);
      box.z0 = Math.min(box.z0, z); box.z1 = Math.max(box.z1, z + 1);
    }
    // centre of the bounding box, or the bare room cell closest to it
    let cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2;
    const mid = (cx | 0) + (cz | 0) * N + storey * SIZE;
    if (roomId[mid] !== id || isStruct(mid)) {
      const dist = j => sq((j % N) + 0.5 - cx, at(j)[1] + 0.5 - cz) + (isStruct(j) ? 1e4 : 0);
      const [x, z] = at(block.reduce((a, b) => (dist(b) < dist(a) ? b : a)));
      cx = x + 0.5; cz = z + 0.5;
    }
    rooms.push({
      id, storey, y: storey * STOREY_H, kind, cells: block.length, x: cx * CELL, z: cz * CELL,
      x0: box.x0 * CELL, z0: box.z0 * CELL, x1: box.x1 * CELL, z1: box.z1 * CELL,
    });
  }

  // props
  const isBlock = i => 'XYZG'.includes(L[i]), seen = new Uint8Array(TOTAL);
  const addProp = (type, i, rot) => {
    const { w, d } = PROPS[type], [W, D] = rot & 1 ? [d, w] : [w, d], [x0, z0, storey] = at(i);
    props.push({ id: props.length, type, storey, y: storey * STOREY_H, x: x0 * CELL + W / 2, z: z0 * CELL + D / 2, rot, spot: -1 });
  };
  /** Rotation of a shallow prop from what stands behind it; `rots` are the candidates. */
  const facing = (block, rots) => {
    const inBlock = i => block.includes(i);
    const score = r => {
      let s = 0;
      for (const i of block) {
        const b = i + BACK[r], f = i - BACK[r];
        if (!inBlock(b)) s += struct[b] === STRUCT.WALL ? 2 : isStruct(b) ? 1 : 0;
        if (!inBlock(f)) s -= isStruct(f) || isBlock(f) || L[f] === 'C' ? 1.5 : 0;
      }
      return s;
    };
    return rots.reduce((best, r) => (score(r) > score(best) ? r : best), rots[0]);
  };
  for (let i = 0; i < TOTAL; i++) {
    if (L[i] === 'C' || (L[i] === 'f' && garden(i))) {
      const kind = rooms[roomId[i]]?.kind, type = L[i] === 'f' ? 'flowers' : { bedroom: DIRS.some(d => L[i + d] === 'Z') ? 'nightstand' : 'chair', dining: 'chair', study: 'chair' }[kind] ?? 'counter';
      let rot = 0;
      if (type === 'chair') rot = [0, 1, 2, 3].find(r => L[i - BACK[r]] === 'X') ?? 0;           // looks at its table
      else if (FLAT.has(type)) rot = facing([i], [0, 1, 2, 3]);
      addProp(type, i, rot); continue;
    }
    if (L[i] === 'R') {                            // rug: 4 x 3 of its own letter, first cell = top left corner
      if (seen[i]) continue;
      const block = flood(i, seen, j => L[j] === 'R');
      if (block.length !== 12 && block.length !== 10) problems.push(`rug of ${block.length} cells`);      // 10: the coffee table stands on it
      addProp('rug', i, L[i + 3] === 'R' ? 0 : 1);
      continue;
    }
    if (!isBlock(i) || seen[i]) continue;
    const block = flood(i, seen, isBlock).sort((a, b) => a - b), xs = block.map(j => j % N);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = at(i)[1], z1 = at(block.at(-1))[1], base = at(i)[2] * SIZE, rows = [];
    for (let z = z0; z <= z1; z++) rows.push(L.slice(base + x0 + z * N, base + x1 + 1 + z * N));
    const hit = LOOKUP.get(rows.join('/')), corner = base + x0 + z0 * N;
    if (!hit) { problems.push(`unknown prop ${rows.join('/')}`); continue; }
    let { type, rot } = hit;
    if (type === 'bookcase') {
      if (rot & 1) { addProp('bookshelf', corner, 1); addProp('bookshelf', corner + 1, 3); }
      else { addProp('bookshelf', corner, 0); addProp('bookshelf', corner + N, 2); }
      continue;
    }
    if (type === 'shelves') {
      const r = facing(block, [rot, rot + 2]); addProp('bookshelf', corner, r); addProp('bookshelf', corner + 3 * (rot & 1 ? N : 1), r); continue;
    }
    if (type === 'sink' && roomId[i] < 0) type = 'lamp';                   // the same letter, but in the garden
    else if (FLAT.has(type) || type === 'washer') rot = type === 'washer' ? rot : facing(block, block.length === 1 ? [0, 1, 2, 3] : [rot, rot + 2]);
    addProp(type, corner, rot);
  }

  // floor kinds: cells under props and structures inherit from the nearest bare floor of the same area
  const known = new Uint8Array(TOTAL);
  for (let i = 0; i < TOTAL; i++) if (L[i] in FLOOR_OF) { floor[i] = i >= SIZE && L[i] === 't' ? FLOOR.DECK : L[i] === 'p' && !garden(i) ? FLOOR.WOOD : L[i] === 'f' ? FLOOR.TILE : FLOOR_OF[L[i]]; known[i] = 1; }
    else if (L[i] === 'f' && !garden(i)) { floor[i] = FLOOR.TILE; known[i] = 1; }
    else if (L[i] === '^' && slab[i]) { floor[i] = FLOOR.GRAVEL; known[i] = 1; }
  for (const pass of [i => !isStruct(i) || struct[i] === STRUCT.STAIR, i => L[i] !== '^' && L[i] !== 'v']) {     // props and flights first, then run floors under walls and doors
    const queue = Array.from(known.keys()).filter(i => known[i]).sort((a, b) => (roomId[b] >= 0) - (roomId[a] >= 0) || a - b);
    for (let h = 0; h < queue.length; h++) for (const d of DIRS) {
      const j = queue[h] + d;
      if (j >= 0 && j < TOTAL && !known[j] && pass(j)) { known[j] = 1; floor[j] = floor[queue[h]]; queue.push(j); }
    }
  }

  // doors (2 cells) and windows (runs of cells)
  const doors = [], windows = [], used = new Uint8Array(TOTAL);
  for (let i = 0; i < TOTAL; i++) {
    if (used[i] || (struct[i] !== STRUCT.DOOR && struct[i] !== STRUCT.WINDOW)) continue;
    const kind = struct[i], solid = j => struct[j] >= STRUCT.WALL && struct[j] <= STRUCT.DOOR, alongX = solid(i - 1) && solid(i + 1), step = alongX ? 1 : N;
    let n = 0;
    for (let j = i; struct[j] === kind; j += step) { used[j] = 1; n++; }
    const [cx, cz, storey] = at(i), w = n * CELL, axis = alongX ? 'x' : 'z', y = storey * STOREY_H;
    const x = cx * CELL + (alongX ? w / 2 : CELL / 2), z = cz * CELL + (alongX ? CELL / 2 : w / 2);
    if (kind === STRUCT.WINDOW) { windows.push({ storey, y, x, z, axis, w }); continue; }
    if (n !== 2) problems.push(`door of ${n} cells`);
    const side = alongX ? N : 1, t = DOOR_THICKNESS / 2;
    doors.push({
      id: doors.length, storey, y, x, z, axis, w,
      box: alongX ? { x0: x - w / 2, y0: y, z0: z - t, x1: x + w / 2, y1: y + DOOR_H, z1: z + t }
        : { x0: x - t, y0: y, z0: z - w / 2, x1: x + t, y1: y + DOOR_H, z1: z + w / 2 },
      exterior: roomId[i - side] < 0 || roomId[i + side] < 0,
    });
  }

  // what is above every cell: 0 sky, 1 a storey or terrace, 2 the roof
  const cover = new Uint8Array(TOTAL);
  for (let i = 0; i < TOTAL; i++) if (slab[i + SIZE]) cover[i] = i + SIZE < TOTAL && L[i + SIZE] !== '^' ? 1 : 2;

  // flights: 9 x 3 cells of N; the slab layer above has v over them, and N over the top tread
  const rise = new Uint8Array(TOTAL), stairs = [], links = [], done = new Uint8Array(TOTAL);
  for (let i = 0; i < TOTAL; i++) {
    if (L[i] !== 'N' || done[i]) continue;
    const block = flood(i, done, j => L[j] === 'N'), storey = at(i)[2];
    const dir = [0, 1, 2, 3].find(d => block.filter(j => !block.includes(j - BACK[d])).length === 3 && block.every(j => block.includes(j - BACK[d]) || under(j + SIZE) === 'N'));
    if (block.length !== 27 || dir === undefined) { problems.push('bad flight of stairs'); continue; }
    const up = -BACK[dir], first = block.filter(j => !block.includes(j - up)), [fx, fz] = fwd(dir * Math.PI / 2).map(Math.round);
    first.forEach(f => { for (let n = 0; n < 9; n++) rise[f + n * up] = n + 1; });
    const xs = block.map(j => at(j)[0]), zs = block.map(j => at(j)[1]);
    const box = { x0: Math.min(...xs) * CELL, z0: Math.min(...zs) * CELL, x1: (Math.max(...xs) + 1) * CELL, z1: (Math.max(...zs) + 1) * CELL };
    const x = (box.x0 + box.x1) / 2 - fx * (box.x1 - box.x0) / 2, z = (box.z0 + box.z1) / 2 - fz * (box.z1 - box.z0) / 2, y = storey * STOREY_H;
    stairs.push({
      id: stairs.length, storey, y, x, z, dir, w: 1.5, run: 4.5, solid: slab[i] === 1 && storey === 0, hole: { ...box },
      box: { x0: box.x0, y0: y, z0: box.z0, x1: box.x1, y1: y + STOREY_H, z1: box.z1 },
    });
    for (const f of first) links.push([f + 8 * up, f + 9 * up + SIZE]);
  }

  // the cupboard under the stairs: a hiding place inside the massive lowest flight, its door in the tall end
  for (const s of stairs) if (s.solid) {
    const [fx, fz] = fwd(s.dir * Math.PI / 2).map(Math.round);
    props.push({ id: props.length, type: 'cupboard', storey: 0, y: 0, x: s.x + fx * 4, z: s.z + fz * 4, rot: s.dir, spot: -1 });
  }

  const strays = [...new Set(L)].filter(c => !(c in STRUCT_OF || c in FLOOR_OF || c === 'C' || c === 'f' || 'XYZGR'.includes(c)));
  if (strays.length) problems.push(`marker letters left over: ${strays.join('')}`);
  return { seed, attempt, size: N, storeys: K, cells, letters: L, struct, floor, roomId, slab, cover, rise, rooms, props, spots: [], doors, windows, stairs, links, problems };
}

// ---- geometry --------------------------------------------------------------------------
/** Covers the cells of storey k accepted by test(i) with few rectangles (greedy, longest run first). */
function rectangles(k, test) {
  const done = new Uint8Array(SIZE), out = [], free = (x, z) => x < N && z < N && !done[x + z * N] && test(x + z * N + k * SIZE);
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

/** World-space box of a prop: the full footprint, or its collision box when `solid`. */
export function propBox(prop, solid = false) {
  const { w, d, h, trunk } = PROPS[prop.type];
  const [W, D] = solid && trunk ? [trunk, trunk] : prop.rot & 1 ? [d, w] : [w, d];
  return { x0: prop.x - W / 2, y0: prop.y, z0: prop.z - D / 2, x1: prop.x + W / 2, y1: prop.y + h, z1: prop.z + D / 2 };
}

/** The boxes of a flight, tread 1 first. The lowest flight is massive, the others are 0.35 m thick treads. */
export function treadBoxes(stair) {
  const [fx, fz] = fwd(stair.dir * Math.PI / 2).map(Math.round), { x, y, z } = stair, out = [];
  for (let n = 0; n < 9; n++) {
    const a = n * CELL, b = a + CELL, top = r3(y + (n + 1) * STAIR_RISE), px = 0.75 * Math.abs(fz), pz = 0.75 * Math.abs(fx);
    out.push({
      x0: Math.min(x + fx * a, x + fx * b) - px, y0: stair.solid ? y : r3(top - TREAD_T), z0: Math.min(z + fz * a, z + fz * b) - pz,
      x1: Math.max(x + fx * a, x + fx * b) + px, y1: top, z1: Math.max(z + fz * a, z + fz * b) + pz,
    });
  }
  return out;
}

/** Railings: every edge between a floor one can stand on and a hole, except where a flight arrives or starts. */
function findRails(level) {
  const { slab, struct, letters: L, rise, roomId, stairs } = level, edges = new Map(), linked = new Set(level.links.map(([a, b]) => `${a + SIZE},${b}`));
  const stands = i => slab[i] && struct[i] === STRUCT.OPEN;
  for (let i = SIZE; i < struct.length; i++) {
    if (!stands(i)) continue;
    for (const d of DIRS) {
      const j = i + d;
      if (slab[j] && !(L[j] === '^' && struct[j] === STRUCT.VOID) || linked.has(`${j},${i}`)) continue;      // a sloping roof is no place to walk to; the flight from below arrives here
      if (rise[j] && rise[j] <= 3) continue;                               // first treads of the next flight: open to both sides
      const [x, z, k] = at(i), axis = d === N || d === -N ? 'x' : 'z', line = axis === 'x' ? z + (d > 0 ? 1 : 0) : x + (d > 0 ? 1 : 0);
      const outdoors = roomId[i] < 0, below = L[i - SIZE], kind = !outdoors ? 'well' : roomId[i - SIZE] >= 0 || 'WOD'.includes(below) ? 'terrace' : 'balcony';
      edges.set(`${k},${axis},${d > 0},${line},${axis === 'x' ? x : z}`, { k, axis, line, pos: axis === 'x' ? x : z, kind, side: Math.sign(-d) });
    }
  }
  const rails = [];
  for (const [key, e] of edges) {
    const near = p => edges.get(`${e.k},${e.axis},${e.side < 0},${e.line},${p}`);
    if (near(e.pos - 1)) continue;                                         // only the first edge of a run
    let n = 1, kind = e.kind;
    while (near(e.pos + n)) { if (near(e.pos + n).kind === 'balcony') kind = 'balcony'; n++; }
    const a = e.pos * CELL, b = (e.pos + n) * CELL, c = e.line * CELL, y = e.k * STOREY_H;
    rails.push({ id: rails.length, storey: e.k, y, axis: e.axis, kind, side: e.side, h: RAIL_H, ...(e.axis === 'x' ? { x0: a, z0: c, x1: b, z1: c } : { x0: c, z0: a, x1: c, z1: b }) });
  }
  return rails;
}
/** A rail stands wholly on the floor side of its edge (side = where the floor is, +1 or -1), so the stairwell keeps its full width. */
const railBox = r => {
  const a = Math.min(0, r.side * RAIL_T), b = Math.max(0, r.side * RAIL_T), x = r.axis === 'x';
  return { x0: r3(r.x0 + (x ? 0 : a)), y0: r.y, z0: r3(r.z0 + (x ? a : 0)), x1: r3(r.x1 + (x ? 0 : b)), y1: r.y + r.h, z1: r3(r.z1 + (x ? b : 0)) };
};

/**
 * Roofs: connected cells that are covered by a slab with nothing on it. 'flat' (gravel, one can stand there) where a window or door of
 * the storey above looks onto it, else 'pitched': h[] holds the height of every cell CORNER in steps of 0.25 m: the distance to the
 * nearest eave, sides against a higher wall not counted (lean-to). A free-standing oblong becomes a gable roof, everything else is hipped.
 */
function findRoofs(level) {
  const { cover, struct, letters: L } = level, seen = new Uint8Array(struct.length), roofs = [];
  for (let i = 0; i < struct.length; i++) {
    if (cover[i] !== 2 || seen[i]) continue;
    const cells = [i], storey = at(i)[2];
    seen[i] = 1;
    for (let h = 0; h < cells.length; h++) for (const d of DIRS) { const j = cells[h] + d; if (cover[j] === 2 && at(j)[2] === storey && !seen[j]) { seen[j] = 1; cells.push(j); } }
    const xs = cells.map(j => at(j)[0]), zs = cells.map(j => at(j)[1]);
    const x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0 + 1, d = Math.max(...zs) - z0 + 1, inside = new Set(cells);
    const above = j => (j + SIZE < struct.length ? L[j + SIZE] : '^');
    const opening = cells.some(j => DIRS.some(s => !inside.has(j + s) && 'ODt'.includes(above(j + s)))), shed = L[i] === 's' || cells.some(j => L[j] === 's');
    const roof = { id: roofs.length, storey, y: (storey + 1) * STOREY_H, kind: opening || shed ? 'flat' : cells.length === w * d && Math.max(w, d) > 1.15 * Math.min(w, d) ? 'gable' : 'hip', x: x0 * CELL, z: z0 * CELL, w, d, cells };
    // corner heights by relaxation (chessboard distance); only eaves count as 0
    const W = w + 1, h = roof.h = new Uint8Array(W * (d + 1)).fill(255), has = (cx, cz) => cx >= x0 && cz >= z0 && cx < x0 + w && cz < z0 + d && inside.has(cx + cz * N + storey * SIZE);
    const wall = (cx, cz) => above(cx + cz * N + storey * SIZE) !== '^', bySide = roof.kind === 'gable';
    for (let z = 0; z <= d; z++) for (let x = 0; x <= w; x++) {
      const around = [[x0 + x - 1, z0 + z - 1], [x0 + x, z0 + z - 1], [x0 + x - 1, z0 + z], [x0 + x, z0 + z]], own = around.filter(c => has(...c)).length;
      if (!own) continue;
      const eave = bySide ? (w > d ? z === 0 || z === d : x === 0 || x === w) : own < 4 && around.some(c => !has(...c) && !wall(...c));
      h[x + z * W] = eave ? 0 : 254;
    }
    for (let pass = 0, moved = true; moved && pass < 80; pass++) {
      moved = false;
      for (let z = 0; z <= d; z++) for (let x = 0; x <= w; x++) {
        const c = x + z * W;
        if (h[c] === 255 || h[c] === 0) continue;
        let best = h[c];
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
          if (x + a < 0 || x + a > w || z + b < 0 || z + b > d) continue;
          const v = h[c + a + b * W];
          if (v < 254 && v + 1 < best) best = v + 1;
        }
        if (best < h[c]) { h[c] = best; moved = true; }
      }
    }
    if (roof.kind === 'flat') h.forEach((v, c) => { if (v !== 255) h[c] = 0; });
    roof.ridge = Math.max(...h.filter(v => v < 254), 0) * 0.25;
    roofs.push(roof);
  }
  return roofs;
}

function buildSolids(level) {
  const { struct, props, storeys, slab, roofs } = level, solids = [], y = v => r3(v);
  const add = (k, kind, y0, y1, test, extra) => {
    for (const r of rectangles(k, test)) solids.push({ x0: r.x0, y0: y(k * STOREY_H + y0), z0: r.z0, x1: r.x1, y1: y(k * STOREY_H + y1), z1: r.z1, kind, storey: k, ...extra });
  };
  const is = kind => i => struct[i] === kind, post = i => struct[i] === STRUCT.WALL && !DIRS.some(d => struct[i + d] >= STRUCT.WALL && struct[i + d] <= STRUCT.DOOR);
  for (let k = 0; k < storeys; k++) {
    add(k, 'wall', 0, WALL_H, i => struct[i] === STRUCT.WALL && !post(i));
    add(k, 'post', 0, WALL_H, post);
    add(k, 'sill', 0, SILL_H, is(STRUCT.WINDOW));
    add(k, 'lintel', WINDOW_TOP, WALL_H, is(STRUCT.WINDOW));
    add(k, 'lintel', DOOR_H, WALL_H, is(STRUCT.DOOR));
    if (!k) { add(k, 'fence', 0, FENCE_H, is(STRUCT.FENCE)); add(k, 'hedge', 0, HEDGE_H, is(STRUCT.HEDGE)); }
  }
  for (let k = 1; k <= storeys; k++) add(k, 'slab', -SLAB_H, 0, i => slab[i] === 1);
  const pitched = new Set(roofs.filter(r => r.kind !== 'flat' || r.storey + 1 === storeys || r.cells.some(i => level.letters[i] === 's')).flatMap(r => r.cells.map(i => i + SIZE)));
  for (let k = 1; k <= storeys; k++) add(k, 'cap', 0, 0.2, i => pitched.has(i));
  for (const s of level.stairs) for (const b of treadBoxes(s)) solids.push({ ...b, kind: 'stair', storey: s.storey, stair: s.id });
  for (const r of level.rails) solids.push({ ...railBox(r), kind: 'rail', storey: r.storey, rail: r.id });
  for (const p of props) if (p.type === 'cupboard') {                       // its door: a leaf on the tall end of the flight, one smack takes it off
    const [fx, fz] = fwd(p.rot * Math.PI / 2).map(Math.round), w = 0.55, a = 0.5, b = 0.56, [u, v] = [p.x + fx * a, p.x + fx * b].sort((m, n) => m - n), [q, r] = [p.z + fz * a, p.z + fz * b].sort((m, n) => m - n);
    solids.push({ x0: fx ? u : p.x - w, x1: fx ? v : p.x + w, z0: fz ? q : p.z - w, z1: fz ? r : p.z + w, y0: 0, y1: 2.1, kind: 'prop', storey: 0, prop: p.id });
  }
  for (const p of props) if (PROPS[p.type].solid !== false) solids.push({ ...propBox(p, true), kind: 'prop', storey: p.storey, prop: p.id });
  return solids;
}

/** Height of the floor in cell i: the storey, plus the tread on a flight. */
export const floorY = (level, i) => ((i / SIZE) | 0) * STOREY_H + level.rise[i] * STAIR_RISE;

/** 1 where an actor of the seeker's size fits standing on the cell centre (on the tread, in a flight). */
function buildWalkable(level) {
  const { struct, slab, rise } = level, T = struct.length, walkable = new Uint8Array(T), r = ROLE.seeker.radius;
  for (let i = 0; i < T; i++) walkable[i] = rise[i] || (slab[i] && level.letters[i] !== 'v') ? 1 : 0;
  const near = new Map();                                                    // a body reaches over at most one cell on each side
  for (const s of level.solids) {
    for (let z = Math.max(0, Math.floor((s.z0 - r) / CELL)); z < N && z * CELL < s.z1 + r; z++)
      for (let x = Math.max(0, Math.floor((s.x0 - r) / CELL)); x < N && x * CELL < s.x1 + r; x++) {
        const px = (x + 0.5) * CELL, pz = (z + 0.5) * CELL;
        const dx = Math.max(s.x0 - px, 0, px - s.x1), dz = Math.max(s.z0 - pz, 0, pz - s.z1);
        if (dx * dx + dz * dz >= r * r) continue;
        for (let k = 0; k < level.storeys; k++) {
          const i = x + z * N + k * SIZE;
          if (!walkable[i]) continue;
          const y = floorY(level, i);
          if (s.y0 < y + ROLE.seeker.height - 1e-6 && s.y1 > y + (s.kind === 'cap' ? 0 : STEP_UP) + 1e-6) walkable[i] = 0;      // nobody steps onto a sloping roof
        }
      }
  }
  for (let i = 0; i < T; i++) if (struct[i] === STRUCT.DOOR) walkable[i] = 1;
  level.links = level.links.filter(([a, b]) => walkable[a] && walkable[b]);
  return walkable;
}

/** Can one walk between the neighbouring cells i and j? Flights are entered at the bottom, not over their side. */
export const steps = (level, i, j) => Math.abs(level.rise[i] - level.rise[j]) <= 1;

/** Breadth-first walking distance in cells from a set of cells over all storeys (-1 = unreachable), 4-connected. */
export function walkDistance(level, starts) {
  const { walkable } = level, dist = new Int32Array(walkable.length).fill(-1), q = [], jump = new Map();
  for (const [a, b] of level.links) { jump.set(a, b); jump.set(b, a); }
  for (const i of starts) if (walkable[i]) { dist[i] = 0; q.push(i); }
  const go = (i, j) => { if (dist[j] < 0 && walkable[j]) { dist[j] = dist[i] + 1; q.push(j); } };
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    for (const d of DIRS) { const j = i + d; if (j >= 0 && j < walkable.length && steps(level, i, j)) go(i, j); }
    if (jump.has(i)) go(i, jump.get(i));
  }
  return dist;
}

/** Forgets cells nobody can walk to: flat roofs, and crumbs without a door, wedged between furniture. Bigger areas are left for validateLevel to reject. */
const CRUMB = 24;
function dropCrumbs(level) {
  const { walkable, letters: L } = level, seen = new Uint8Array(walkable.length);
  for (let i = 0; i < walkable.length; i++) {
    if (!walkable[i] || seen[i]) continue;
    const area = [i];
    seen[i] = 1;
    for (let h = 0; h < area.length; h++) for (const d of DIRS) {
      const j = area[h] + d;
      if (walkable[j] && !seen[j]) { seen[j] = 1; area.push(j); }
    }
    if ((area.length <= CRUMB && !area.some(j => level.struct[j] === STRUCT.DOOR)) || area.every(j => L[j] === '^')) for (const j of area) walkable[j] = 0;
  }
}

const MAX_EXIT = 1.65;                              // spot centre -> exit point, metres (SPOT.reach is 1.7)
/** Hiding spots: one per prop that allows it, with the standing point hiders step out to (front preferred). */
function buildSpots(level, reach) {
  for (const p of level.props) {
    if (!PROPS[p.type].spot) continue;
    const f = -BACK[p.rot], fx = f % N ? Math.sign(f) : 0, fz = f % N ? 0 : Math.sign(f);
    let best = null, bestCost = Infinity;
    for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
      const x = Math.floor(p.x / CELL) + dx, z = Math.floor(p.z / CELL) + dz, i = x + z * N + p.storey * SIZE;
      if (x < 0 || z < 0 || x >= N || z >= N || reach[i] < 0 || level.rise[i]) continue;
      const c = centre(i), d = Math.sqrt(sq(c.x - p.x, c.z - p.z));
      const sameSide = level.roomId[i] === level.roomId[cellAt(p.x, p.z, p.storey)] && level.struct[i] !== STRUCT.DOOR;
      const cost = d - 0.35 * ((c.x - p.x) * fx + (c.z - p.z) * fz) / d;
      if (sameSide && d <= MAX_EXIT && cost < bestCost - 1e-9) { best = c; bestCost = cost; }
    }
    if (!best) { level.problems.push(`no way out of the ${p.type} at ${p.x},${p.y},${p.z}`); continue; }
    p.spot = level.spots.length;
    level.spots.push({ id: p.spot, prop: p.id, type: p.type, storey: p.storey, y: p.y, x: p.x, z: p.z, exit: best, box: propBox(p) });
  }
}

/** Fence openings drawn by the path and the driveway: purely decorative, they stay solid. */
function findGates(level) {
  const gates = [];
  for (const [kind, letter] of [['gate', 'p'], ['driveway', 'c']]) {
    let run = [];
    for (let x = 1; x < N; x++) {
      if (level.letters[x + (N - 2) * N] === letter) run.push(x);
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
  const halls = new Set(level.rooms.filter(r => r.kind === 'hall' && r.storey === 0).map(r => r.id));
  if (!gate || !halls.size) { level.problems.push('no gate or no hall'); return; }
  // seeker: on the path, far enough inside the gate for the camera behind him, looking at the house
  let spawn = -1;
  for (const dx of [0, -1, 1, -2, 2]) for (let z = N - 6; z > N - 11 && spawn < 0; z--) {
    const i = cellAt(gate.x + dx * CELL, z * CELL);
    if (level.walkable[i]) spawn = i;
  }
  if (spawn < 0) { level.problems.push('gate is blocked'); return; }
  // the front door: where the garden path ends at the hall
  const front = level.doors.filter(d => d.exterior && d.storey === 0 && doorSides(level, d).some(id => halls.has(id)))[0];
  if (!front) { level.problems.push('no front door'); return; }
  level.frontDoor = front.id;
  level.seekerSpawn = { ...centre(spawn), yaw: 0 };
  level.seekerSpawn.yaw = look(level.seekerSpawn, front);
  // hiders: the ten nearest spread-out cells around the front door, inside the house
  const dist = walkDistance(level, [cellAt(front.x, front.z)]), picks = [], order = [];
  for (let i = 0; i < SIZE; i++) if (dist[i] > 1 && level.roomId[i] >= 0 && level.struct[i] === STRUCT.OPEN) order.push(i);
  order.sort((a, b) => dist[a] - dist[b] || a - b);
  for (const i of order) {
    const c = centre(i);
    if (picks.length < 10 && sq(c.x - level.seekerSpawn.x, c.z - level.seekerSpawn.z) >= SEEKER_GAP ** 2 &&
        picks.every(p => sq(p.x - c.x, p.z - c.z) >= 0.9)) picks.push(c);
  }
  // they look away from the front door, or a quarter turn aside where that is into a wall or a shut door
  const run = (c, dx, dz) => { let n = 0; for (; n < 12; n++) { const i = cellAt(c.x + dx * (n + 1) * 0.25, c.z + dz * (n + 1) * 0.25); if (!level.walkable[i] || level.struct[i] === STRUCT.DOOR) break; } return n; };
  level.hiderSpawns = picks.map(c => {
    const l = Math.sqrt(sq(c.x - front.x, c.z - front.z)), x = (c.x - front.x) / l, z = (c.z - front.z) / l, ways = [[x, z], [-z, x], [z, -x], [-x, -z]].map(d => [run(c, ...d), ...d]);
    const [, dx, dz] = ways[0][0] >= 9 ? ways[0] : ways.reduce((a, b) => (b[0] > a[0] ? b : a));
    return { ...c, yaw: look({ x: 0, z: 0 }, { x: dx, z: dz }) };
  });
  clearView(level, front, walkDistance(level, [spawn]));
  if (picks.length < 10) level.problems.push(`only ${picks.length} hider spawns`);
}

// ---- validation ------------------------------------------------------------------------
export const TARGETS = { rooms: [8, 16], windows: 10, spots: [20, 36], spotsInside: 9, spotsOutside: 6, spotsOn: [3, 4, 1], upstairs: 3, exterior: 2 };

/** Everything a playable map must satisfy; returns a list of complaints (empty = good). */
export function validateLevel(level) {
  const bad = [], { rooms, doors, windows, spots, props, walkable, roomId, storeys } = level;
  const T = TARGETS, within = (n, [lo, hi], what) => { if (n < lo || n > hi) bad.push(`${n} ${what}`); };
  const house = rooms.filter(r => r.kind !== 'shed'), count = (kind, k) => rooms.filter(r => r.kind === kind && (k === undefined || r.storey === k)).length;
  if (storeys < 2) return [...bad, 'one storey only'];
  within(house.length, T.rooms, 'rooms');
  if (windows.length < T.windows) bad.push(`${windows.length} windows`);
  within(spots.length, T.spots, 'spots');
  const inside = spots.filter(s => s.storey || roomId[cellAt(s.x, s.z)] >= 0).length;
  if (inside < T.spotsInside) bad.push(`${inside} spots inside`);
  if (spots.length - inside < T.spotsOutside) bad.push(`${spots.length - inside} spots outside`);
  for (let k = 0; k < storeys; k++) { const n = spots.filter(s => s.storey === k && roomId[cellAt(s.x, s.z, k)] >= 0 && rooms[roomId[cellAt(s.x, s.z, k)]].kind !== 'shed').length; if (n < T.spotsOn[k]) bad.push(`${n} spots on storey ${k}`); }
  for (const kind of ['living', 'kitchen', 'shed']) if (count(kind) !== 1) bad.push(`${count(kind)} x ${kind}`);
  for (let k = 0; k < storeys; k++) if (count('hall', k) !== 1) bad.push(`${count('hall', k)} halls on storey ${k}`);
  if (!rooms.some(r => r.kind === 'bathroom' && r.storey)) bad.push('no bathroom upstairs');
  if (!rooms.some(r => r.kind === 'bedroom' && r.storey)) bad.push('no bedroom upstairs');
  if (rooms.filter(r => r.storey === 1).length < T.upstairs) bad.push('too few rooms upstairs');
  if (level.stairs.length !== storeys - 1 || level.links.length < storeys - 1) bad.push('stairs missing');
  if (doors.filter(d => d.exterior && !d.storey && !nextToShed(level, d)).length < T.exterior) bad.push('too few exterior doors');

  // furniture that makes a room what it is
  const has = (type, kind) => props.some(p => p.type === type && (!kind || rooms[roomId[cellAt(p.x, p.z, p.storey)]]?.kind === kind));
  for (const [type, kind] of [['fridge', 'kitchen'], ['stove', 'kitchen'], 
    ['sofa', 'living'], ['car'], ['doghouse']]) if (!has(type, kind)) bad.push(`no ${type}`);
  if (!has('bathtub')) bad.push('no tub in the house');
  for (const r of rooms) {
    const need = { bedroom: 'bed', bathroom: 'toilet', dining: 'table' }[r.kind];
    if (need && !props.some(p => p.type === need && roomId[cellAt(p.x, p.z, p.storey)] === r.id)) bad.push(`${r.kind} without a ${need} at ${r.storey}:${r.x0},${r.z0}`);
    if (r.kind === 'dining' && props.filter(p => p.type === 'chair' && roomId[cellAt(p.x, p.z, p.storey)] === r.id).length < 2) bad.push('dining table without chairs');
  }

  // connectivity: one walkable component over all storeys that covers every room, door and exit
  if (!level.seekerSpawn) return bad;
  const dist = walkDistance(level, [cellAt(level.seekerSpawn.x, level.seekerSpawn.z)]), at0 = o => dist[cellAt(o.x, o.z, o.storey)];
  let stranded = 0;
  for (let i = 0; i < walkable.length; i++) if (walkable[i] && dist[i] < 0) stranded++;
  if (stranded) bad.push(`${stranded} walkable cells cut off`);
  // every upper storey: two ways down besides the stairs (vault through a window, over the rail of a terrace, balcony or stairwell)
  for (let k = 1; k < storeys; k++) if (windows.filter(w => w.storey === k).length + level.rails.filter(r => r.storey === k).length < 2) bad.push(`storey ${k} is a trap`);
  const reached = new Set();
  for (let i = 0; i < roomId.length; i++) if (dist[i] >= 0) reached.add(roomId[i]);
  for (const r of rooms) if (!reached.has(r.id)) bad.push(`${r.kind} unreachable`);
  for (const door of doors) {
    const i = cellAt(door.x, door.z, door.storey), [across, along] = door.axis === 'x' ? [N, 1] : [1, N];      // i: the second of its two cells
    if (dist[i] < 0) bad.push('door unreachable');
    else if ([-across, across].some(d => dist[i + d] < 0 && dist[i + d - along] < 0)) bad.push('door opens onto a wall');
  }
  for (const s of spots) if (dist[cellAt(s.exit.x, s.exit.z, s.storey)] < 0) bad.push(`${s.type} unreachable`);

  // loops: rooms you can leave in more than one way
  const exits = rooms.map(() => 0);
  for (const door of doors) for (const id of doorSides(level, door)) if (id >= 0) exits[id]++;
  if (exits.filter(n => n >= 2).length < 3) bad.push('no loops');
  return bad;
}
/** Room ids on both sides of a door (-1 = outdoors). */
export function doorSides(level, door) {
  const i = cellAt(door.x, door.z, door.storey), side = door.axis === 'x' ? N : 1;
  return [level.roomId[i - side], level.roomId[i + side]];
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
  // the camera hangs 2 m behind his right shoulder: a post there would hide him
  const isTight = (p, yaw) => {
    const [fx, fz] = fwd(yaw), hits = (px, pz) => near.some(s => s.y1 > 1.2 && Math.max(s.x0 - px, px - s.x1, s.z0 - pz, pz - s.z1) < 0.25);
    for (let d = 0; d <= 2; d += 0.2) if (hits(p.x - fz * 0.6 - fx * d, p.z + fx * 0.6 - fz * d)) return true;
    return hits(p.x - fz * 0.3, p.z + fx * 0.3);
  };
  let best = null, bestCost = Infinity;
  for (const dz of [0, -1]) for (const dx of [0, -1, 1, -2, 2]) {
    const p = { x: x + dx * CELL, z: z + dz * CELL };
    if (reach[cellAt(p.x, p.z)] < 0 || level.hiderSpawns.some(h => sq(h.x - p.x, h.z - p.z) < SEEKER_GAP ** 2)) continue;
    for (let turn = -12; turn <= 12; turn++) {
      const yaw = Math.round((look(p, front) + turn * 0.12) * 1000) / 1000, cost = Math.abs(turn) * 0.12 + Math.abs(dx) * 0.2 + Math.abs(dz) * 0.2;
      if (cost >= bestCost - 1e-9 || !isClear(p, yaw)) continue;
      const all = cost + (isTight(p, yaw) ? 1.5 : 0);
      if (all < bestCost - 1e-9) { best = { x: p.x, y: 0, z: p.z, yaw }; bestCost = all; }
    }
  }
  if (best) level.seekerSpawn = best;
}

/** The middle of a room is a place one can stand on: the middle of a hall is often the stairs or the hole above them. */
function centreRooms(level) {
  const best = level.rooms.map(() => Infinity);
  level.roomId.forEach((id, i) => {
    if (id < 0 || !level.walkable[i] || level.rise[i] || level.struct[i]) return;
    const r = level.rooms[id], x = (i % N + 0.5) * CELL, z = (((i % SIZE) / N | 0) + 0.5) * CELL, d = sq(x - (r.x0 + r.x1) / 2, z - (r.z0 + r.z1) / 2);
    if (d < best[id]) { best[id] = d; r.at = [x, z]; }
  });
  for (const r of level.rooms) if (r.at) { [r.x, r.z] = r.at; delete r.at; }
}
const nextToShed = (level, door) => doorSides(level, door).some(id => level.rooms[id]?.kind === 'shed');

// ---- entry points ----------------------------------------------------------------------
let machine = null;
/** The grid the model writes for a seed, all layers, one letter per cell. */
export function runModel(seed, attempt = 0) {
  machine ??= new Interpreter(HOUSE_YARD_XML, N, N, LAYERS);
  const { state, characters } = machine.run((seed + SEED_STRIDE * attempt) & 0x7fffffff);
  return Array.from(state, v => characters[v]).join('');
}
const written = new Map();
/** Grids that have been written before (first-houses.js): { seed: [attempt, letters with run lengths] }. They save the first map, and the interpreter with it. */
export function adoptGrids(grids) { for (const [seed, grid] of Object.entries(grids)) written.set(Number(seed), grid); }
export const packGrid = cells => cells.replace(/(.)\1*/g, (run, c) => (run.length > 1 ? run.length.toString(10) : '') + c);
const unpackGrid = text => text.replace(/(\d+)(.)/g, (_, n, c) => c.repeat(n));

export function build(seed, attempt = 0) {
  const known = written.get(seed);
  const level = decode(known?.[0] === attempt ? unpackGrid(known[1]) : runModel(seed, attempt), seed, attempt);
  level.rails = findRails(level);
  level.roofs = findRoofs(level);
  level.solids = buildSolids(level);
  level.walkable = buildWalkable(level);
  dropCrumbs(level);
  centreRooms(level);
  level.gates = findGates(level);
  placeSpawns(level);
  buildSpots(level, level.seekerSpawn ? walkDistance(level, [cellAt(level.seekerSpawn.x, level.seekerSpawn.z)]) : new Int32Array(level.walkable.length).fill(-1));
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
  for (let attempt = written.get(seed)?.[0] ?? 0; attempt < MAX_ATTEMPTS; attempt++) {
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
