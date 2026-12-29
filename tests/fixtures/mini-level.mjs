// A hand-built Level that honours the full SPEC contract: one storey, 20 x 16 m house (6 rooms + shed), yard, 11 doors,
// 8 windows, 17 hiding spots; no stairs, no rails. Used wherever a test wants a known map instead of a generated one.
//   import { miniLevel } from './fixtures/mini-level.mjs';  const level = miniLevel();
import {
  CELL, GRID, WORLD, WALL_H, DOOR_H, SILL_H, WINDOW_TOP, FENCE_H, HEDGE_H, PROPS, FLOOR, STRUCT,
} from '../../public/js/shared/constants.js';

const S = STRUCT, F = FLOOR;
const LETTER = { [S.OPEN]: '.', [S.WALL]: 'W', [S.WINDOW]: 'N', [S.DOOR]: 'D', [S.FENCE]: 'F', [S.HEDGE]: 'H' };

// interior cell rectangles, inclusive: [kind, cx0, cz0, cx1, cz1, floor]
const ROOMS = [
  ['kitchen', 21, 19, 33, 30, F.TILE], ['bathroom', 35, 19, 47, 30, F.TILE], ['bedroom', 49, 19, 59, 30, F.CARPET],
  ['hall', 21, 32, 59, 36, F.WOOD], ['living', 21, 38, 39, 49, F.WOOD], ['study', 41, 38, 59, 49, F.CARPET],
  ['shed', 66, 61, 73, 68, F.CONCRETE],
];
// first cell + axis the 2-cell leaf spans + leads outside
const DOORS = [
  [26, 31, 'x'], [40, 31, 'x'], [54, 31, 'x'], [30, 37, 'x'], [50, 37, 'x'], [34, 24, 'z'], [40, 43, 'z'],
  [20, 34, 'z', true], [60, 33, 'z', true], [28, 50, 'x', true], [65, 64, 'z', true],
];
// first cell + axis + cells wide
const WINDOWS = [
  [26, 18, 'x', 3], [40, 18, 'x', 2], [53, 18, 'x', 3], [60, 23, 'z', 3], [20, 42, 'z', 3], [35, 50, 'x', 3],
  [48, 50, 'x', 3], [60, 42, 'z', 3],
];
// type, first cell (min corner of the rotated footprint), rot
const PROP_LIST = [
  ['counter', 21, 19, 2], ['counter', 22, 19, 2], ['stove', 23, 19, 2], ['fridge', 32, 19, 2], ['table', 25, 25, 0],
  ['laundry', 21, 29, 0], ['bathtub', 35, 29, 0], ['toilet', 45, 19, 2], ['sink', 43, 19, 2], ['laundry', 46, 28, 0],
  ['bed', 49, 19, 2], ['wardrobe', 58, 28, 1], ['wardrobe', 49, 28, 3],
  ['plant', 21, 32, 0], ['sofa', 30, 48, 0], ['tv', 34, 38, 2], ['rug', 30, 42, 0], ['armchair', 21, 40, 3], ['wardrobe', 21, 46, 3],
  ['bookshelf', 44, 38, 2], ['bookshelf', 47, 38, 2], ['table', 46, 44, 0], ['bed', 57, 46, 0], ['bin', 41, 48, 0],
  ['crate', 72, 61, 2], ['laundry', 72, 67, 0], ['bin', 66, 67, 0],
  ['bush', 6, 8, 0], ['bush', 12, 54, 0], ['bush', 70, 10, 0], ['bush', 50, 64, 0], ['doghouse', 8, 30, 3], ['bin', 63, 40, 0],
  ['tree', 10, 16, 0], ['tree', 66, 28, 0], ['tree', 24, 66, 0], ['tree', 70, 48, 0], ['car', 14, 64, 0], ['bench', 44, 58, 0],
  ['rock', 34, 60, 0], ['lamp', 36, 66, 0], ['crate', 4, 46, 0], ['flowers', 33, 53, 0],
];

export function miniLevel() {
  const N = GRID, at = (cx, cz) => cx + cz * N;
  const struct = new Uint8Array(N * N), floor = new Uint8Array(N * N), roomId = new Int16Array(N * N).fill(-1);
  const rect = (x0, z0, x1, z1, f) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) f(at(x, z)); };

  rect(0, 0, N - 1, N - 1, i => { const x = i % N, z = (i / N) | 0; if (!x || !z || x === N - 1 || z === N - 1) struct[i] = S.FENCE; });
  rect(27, 51, 30, 72, i => { floor[i] = F.PATH; });
  rect(18, 51, 26, 55, i => { floor[i] = F.PATIO; });
  rect(5, 68, 11, 74, i => { floor[i] = F.WATER; });
  rect(40, 70, 58, 71, i => { struct[i] = S.HEDGE; });
  const rooms = ROOMS.map(([kind, x0, z0, x1, z1, fl], id) => {
    rect(x0 - 1, z0 - 1, x1 + 1, z1 + 1, i => { if (roomId[i] < 0) { struct[i] = S.WALL; floor[i] = fl; } });
    rect(x0, z0, x1, z1, i => { struct[i] = S.OPEN; roomId[i] = id; });
    return { id, storey: 0, y: 0, kind, cells: (x1 - x0 + 1) * (z1 - z0 + 1), x: (x0 + x1 + 1) * CELL / 2, z: (z0 + z1 + 1) * CELL / 2,
      x0: x0 * CELL, z0: z0 * CELL, x1: (x1 + 1) * CELL, z1: (z1 + 1) * CELL };
  });

  const solids = [];
  const opening = ([cx, cz, axis], n, kind) => {
    const nx = axis === 'x' ? n : 1, nz = axis === 'z' ? n : 1;
    rect(cx, cz, cx + nx - 1, cz + nz - 1, i => { struct[i] = kind; });
    return { x0: cx * CELL, z0: cz * CELL, x1: (cx + nx) * CELL, z1: (cz + nz) * CELL };
  };
  const mid = r => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
  const doors = DOORS.map((d, id) => {
    const r = opening(d, 2, S.DOOR), { x, z } = mid(r), axis = d[2], t = 0.06;
    solids.push({ kind: 'lintel', ...r, y0: DOOR_H, y1: WALL_H });
    const box = axis === 'x' ? { x0: r.x0, y0: 0, z0: z - t, x1: r.x1, y1: DOOR_H, z1: z + t }
      : { x0: x - t, y0: 0, z0: r.z0, x1: x + t, y1: DOOR_H, z1: r.z1 };
    return { id, x, z, y: 0, storey: 0, axis, w: 1, box, exterior: !!d[3] };
  });
  const windows = WINDOWS.map(w => {
    const r = opening(w, w[3], S.WINDOW);
    solids.push({ kind: 'sill', ...r, y0: 0, y1: SILL_H }, { kind: 'lintel', ...r, y0: WINDOW_TOP, y1: WALL_H });
    return { ...mid(r), y: 0, storey: 0, axis: w[2], w: w[3] * CELL };
  });
  solids.push(...mergeCells(struct, S.WALL, 'wall', WALL_H), ...mergeCells(struct, S.FENCE, 'fence', FENCE_H),
    ...mergeCells(struct, S.HEDGE, 'hedge', HEDGE_H));
  solids.push({ kind: 'cap', x0: 10, z0: 9, x1: 30.5, z1: 25.5, y0: WALL_H, y1: WALL_H + 0.2 },
    { kind: 'cap', x0: 32.5, z0: 30, x1: 37.5, z1: 35, y0: WALL_H, y1: WALL_H + 0.2 });

  const props = PROP_LIST.map(([type, cx, cz, rot], id) => {
    const p = PROPS[type], w = rot % 2 ? p.d : p.w, d = rot % 2 ? p.w : p.d, x = cx * CELL + w / 2, z = cz * CELL + d / 2;
    if (p.solid !== false) {
      const hw = (p.trunk ?? w) / 2, hd = (p.trunk ?? d) / 2;
      solids.push({ kind: 'prop', prop: id, x0: x - hw, y0: 0, z0: z - hd, x1: x + hw, y1: p.h, z1: z + hd });
    }
    return { id, type, x, z, y: 0, storey: 0, rot, spot: -1 };
  });

  // The ground is free at (x, z) for a disc of radius r (doors open).
  const free = (x, z, r) => x > r && z > r && x < WORLD - r && z < WORLD - r && !solids.some(s => {
    const dx = Math.max(s.x0 - x, 0, x - s.x1), dz = Math.max(s.z0 - z, 0, z - s.z1);
    return s.y0 < 2 && dx * dx + dz * dz < r * r - 1e-9;
  });
  const walkable = new Uint8Array(N * N);
  rect(0, 0, N - 1, N - 1, i => { walkable[i] = struct[i] === S.DOOR || free((i % N + 0.5) * CELL, (((i / N) | 0) + 0.5) * CELL, 0.32) ? 1 : 0; });

  const spots = [];
  for (const p of props) {
    if (!PROPS[p.type].spot) continue;
    const { x0, z0, x1, z1 } = solids.find(s => s.prop === p.id), c = 0.5;
    // front first (local -Z turned by rot), then the other sides
    const side = r => [{ x: p.x, z: z0 - c }, { x: x0 - c, z: p.z }, { x: p.x, z: z1 + c }, { x: x1 + c, z: p.z }][r % 4];
    const exit = [0, 1, 3, 2].map(k => side(p.rot + k)).find(e => free(e.x, e.z, 0.33));
    if (!exit) throw new Error(`mini level: no exit for ${p.type} ${p.id}`);
    p.spot = spots.length;
    spots.push({ id: p.spot, prop: p.id, type: p.type, x: p.x, z: p.z, y: 0, storey: 0, exit: { ...exit, y: 0 }, box: { x0, y0: 0, z0, x1, y1: PROPS[p.type].h, z1 } });
  }

  const cells = Array.from(struct, (s, i) => (s === S.OPEN && roomId[i] >= 0 ? 'abcdefg'[roomId[i]] : LETTER[s])).join('');
  const hiderSpawns = Array.from({ length: 10 }, (_, i) => ({ x: 12.5 + (i % 5) * 1.25, z: i < 5 ? 21.6 : 22.9, y: 0, storey: 0, yaw: 0 }));
  for (const s of solids) s.storey = 0;
  const slab = new Uint8Array(2 * N * N).fill(1, 0, N * N);
  for (let i = 0; i < N * N; i++) if (roomId[i] >= 0) slab[N * N + i] = 1;
  return { seed: 0, attempt: 0, size: N, storeys: 1, slab, cover: new Uint8Array(N * N), rise: new Uint8Array(N * N), stairs: [], links: [], rails: [], roofs: [], problems: [], cells, struct, floor, roomId, rooms, props, spots, doors, windows, solids,
    seekerSpawn: { x: 14.5, z: 37.5, y: 0, storey: 0, yaw: 0 }, hiderSpawns, walkable };
}

/** Greedy rectangle merge of all cells of one structure kind into full-height solids. */
function mergeCells(struct, kind, name, height) {
  const N = GRID, seen = new Uint8Array(N * N), out = [];
  const ok = (x, z) => x < N && z < N && struct[x + z * N] === kind && !seen[x + z * N];
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!ok(x, z)) continue;
    let w = 1, h = 1;
    while (ok(x + w, z)) w++;
    grow: for (; ; h++) for (let i = 0; i < w; i++) if (!ok(x + i, z + h)) break grow;
    for (let j = 0; j < h; j++) seen.fill(1, x + (z + j) * N, x + (z + j) * N + w);
    out.push({ kind: name, x0: x * CELL, y0: 0, z0: z * CELL, x1: (x + w) * CELL, y1: height, z1: (z + h) * CELL });
  }
  return out;
}
