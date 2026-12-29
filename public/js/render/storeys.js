// A storey is a slice of the level: the builders of the flat house know nothing of the others. They get x and z as they are and heights
// from their own floor (0..3). And: which space a place belongs to. Spaces = room ids, and -1 for everything outdoors, balconies too.
import { CELL, GRID, STOREY_H, STRUCT } from '../shared/constants.js';

const N = GRID, A = N * N;

/** One storey as the flat level the builders understand. Lists keep their global ids, so look things up by id in the whole level, never by place in these. */
export function sliceStorey(level, k) {
  const cut = a => a.subarray(k * A, k * A + A), here = o => o.storey === k;
  return {
    ...level, storey: k, whole: level, struct: cut(level.struct), floor: cut(level.floor), roomId: cut(level.roomId), slab: cut(level.slab), cover: cut(level.cover), walkable: cut(level.walkable),
    above: level.slab.subarray((k + 1) * A, (k + 2) * A), roomAbove: k + 1 < level.storeys ? level.roomId.subarray((k + 1) * A, (k + 2) * A) : null, structAbove: k + 1 < level.storeys ? level.struct.subarray((k + 1) * A, (k + 2) * A) : null,
    doors: level.doors.filter(here), windows: level.windows.filter(here), props: level.props.filter(here), rooms: level.rooms, stairs: level.stairs, rails: level.rails.filter(here),
  };
}

/** Storey whose layer of rooms a height belongs to; the slab counts to the storey above it from its middle on. */
export const storeyOf = (level, y) => Math.max(0, Math.min(level.storeys - 1, Math.floor((y + 0.15) / STOREY_H)));

/** Room id, -1 outdoors, null inside a wall or in an opening. */
export function spaceAt(level, x, y, z) {
  const k = Math.floor((y + 0.15) / STOREY_H), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  if (k >= level.storeys || cx < 0 || cz < 0 || cx >= N || cz >= N) return -1;
  const i = cx + cz * N + Math.max(0, k) * A, room = level.roomId[i], s = level.struct[i];
  if (room >= 0) return room;
  return s === STRUCT.WALL || s === STRUCT.DOOR || s === STRUCT.WINDOW ? null : -1;
}

/** The spaces around a cell of a wall or an opening, i = its index in the whole level. */
export function beside(level, i) {
  const out = new Set(), x = i % N, z = Math.floor(i % A / N), k = Math.floor(i / A);
  for (let r = 1; r < 4 && !out.size; r++) for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
    const X = x + dx, Z = z + dz;
    if (X < 0 || Z < 0 || X >= N || Z >= N) { out.add(-1); continue; }
    const s = spaceAt(level, (X + 0.5) * CELL, k * STOREY_H + 1, (Z + 0.5) * CELL);
    if (s !== null) out.add(s);
  }
  return [...out];
}

/** The children's rooms, a set of room ids: bedrooms upstairs without a bathroom of their own; in a big house the last one is kept for guests. */
export function kidRooms(level) {
  if (!level.doors) return new Set();
  const leads = level.rooms.map(() => new Set()), own = new Set();
  for (const d of level.doors) { const [a, b] = beside(level, Math.floor(d.x / CELL - 1e-6) + Math.floor(d.z / CELL - 1e-6) * N + (d.storey ?? 0) * A); if (a >= 0 && b >= 0) { leads[a].add(b); leads[b].add(a); } }
  level.rooms.forEach((r, i) => { if (r.kind === 'bathroom' && leads[i].size === 1) own.add([...leads[i]][0]); });
  const kids = level.rooms.flatMap((r, i) => (r.kind === 'bedroom' && (r.storey ?? 0) > 0 && !own.has(i) ? [i] : []));
  return new Set(kids.length > 3 ? kids.slice(0, -1) : kids);
}
