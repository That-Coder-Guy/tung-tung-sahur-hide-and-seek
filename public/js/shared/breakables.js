// Everything on the map that can be smashed, derived from a Level. Pure: host and clients compute the same list, so the
// whole state of destruction is one small number per piece (DAMAGE) that travels in every snapshot.
import { CELL, WALL_H, DOOR_H, SILL_H, WINDOW_TOP, HEDGE_H, STRUCT, BREAK_HP, DAMAGE, clamp } from './constants.js';

const ROOF_CELLS = 4;                 // roofs come off in 2 m squares
const cache = new WeakMap();

/**
 * getBreakables(level) -> [{ id, kind: 'wall'|'window'|'door'|'hedge'|'prop'|'roof', hp, x, z, box, cells, boxes, prop, door, spot }]
 * box = overall AABB, boxes = its collision boxes, cells = the grid cells it covers, prop/door/spot = ids or -1.
 */
export function getBreakables(level) {
  let list = cache.get(level);
  if (!list) cache.set(level, (list = build(level)));
  return list;
}

function build(level) {
  const { struct, size: N } = level, list = [], taken = new Uint8Array(N * N);
  const add = (kind, box, cells, boxes, extra) =>
    list.push({ id: list.length, kind, hp: BREAK_HP[kind], x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2, box, cells, boxes, prop: -1, door: -1, spot: -1, ...extra });
  const area = (cells, y0, y1) => {
    const xs = cells.map(i => i % N), zs = cells.map(i => Math.floor(i / N));
    return { x0: Math.min(...xs) * CELL, z0: Math.min(...zs) * CELL, x1: (Math.max(...xs) + 1) * CELL, z1: (Math.max(...zs) + 1) * CELL, y0, y1 };
  };
  const cellsIn = b => {
    const out = [];
    for (let z = Math.floor(b.z0 / CELL + 1e-6); z < Math.ceil(b.z1 / CELL - 1e-6); z++)
      for (let x = Math.floor(b.x0 / CELL + 1e-6); x < Math.ceil(b.x1 / CELL - 1e-6); x++) out.push(x + z * N);
    return out;
  };

  // Walls and hedges: strips of up to two cells, a hole wide enough for everyone. A window is one piece, however wide.
  for (const [code, kind] of [[STRUCT.WALL, 'wall'], [STRUCT.WINDOW, 'window'], [STRUCT.HEDGE, 'hedge']])
    for (let i = 0; i < N * N; i++) {
      const free = j => struct[j] === code && !taken[j];
      if (!free(i)) continue;
      const cells = [i], next = i % N < N - 1 && free(i + 1) ? 1 : N, most = kind === 'window' ? N : 2;
      while (cells.length < most && free(cells.at(-1) + next)) cells.push(cells.at(-1) + next);
      for (const j of cells) taken[j] = 1;
      const top = kind === 'hedge' ? HEDGE_H : WALL_H, box = area(cells, 0, top);
      add(kind, box, cells, kind === 'window' ? [{ ...box, y1: SILL_H }, { ...box, y0: WINDOW_TOP }] : [box]);
    }
  for (const d of level.doors) {            // the leaf is thinner than the wall above it, so measure the doorway's cells
    const cells = cellsIn(d.box), box = area(cells, 0, WALL_H);
    add('door', box, cells, [{ ...box, y0: DOOR_H }], { door: d.id });
  }
  for (const s of level.solids) {
    if (s.kind !== 'prop') continue;
    const { x0, y0, z0, x1, y1, z1 } = s, box = { x0, y0, z0, x1, y1, z1 }, p = level.props[s.prop];
    add('prop', box, cellsIn(box), [box], { prop: p.id, spot: p.spot });
  }
  // Roof squares over enclosed cells. Only looks: nobody can climb that high, so they have no collision of their own.
  const roofed = new Uint8Array(N * N);
  for (const s of level.solids) if (s.kind === 'roof') for (const i of cellsIn(s)) roofed[i] = 1;
  for (let bz = 0; bz < N; bz += ROOF_CELLS) for (let bx = 0; bx < N; bx += ROOF_CELLS) {
    const cells = [];
    for (let z = bz; z < bz + ROOF_CELLS; z++) for (let x = bx; x < bx + ROOF_CELLS; x++) if (roofed[x + z * N]) cells.push(x + z * N);
    if (cells.length) add('roof', area(cells, WALL_H, WALL_H + 0.2), cells, []);
  }
  return list;
}

const inside = (b, x, z) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
const openings = new WeakMap();
/**
 * What can be boarded up, in piece order: getOpenings(level) -> [{ index, piece, kind: 'door'|'window', door, x, z, box, axis }].
 * piece = breakable id, door = door id or -1, box = the whole hole in the wall from the floor to WALL_H, axis = direction the wall runs in,
 * sides = the pieces that frame it left and right.
 */
export function getOpenings(level) {
  let list = openings.get(level);
  const pieces = getBreakables(level), at = (x, z) => pieces.find(b => b.kind !== 'roof' && b.kind !== 'prop' && inside(b.box, x, z))?.id;
  if (!list) openings.set(level, (list = pieces.filter(b => b.kind === 'door' || b.kind === 'window').map((b, index) => {
    const { axis } = b.door >= 0 ? level.doors[b.door] : level.windows.find(w => Math.hypot(w.x - b.x, w.z - b.z) < w.w / 2);
    const [dx, dz] = axis === 'x' ? [(b.box.x1 - b.box.x0 + CELL) / 2, 0] : [0, (b.box.z1 - b.box.z0 + CELL) / 2];
    const sides = [at(b.x - dx, b.z - dz), at(b.x + dx, b.z + dz)].filter(id => id !== undefined);
    return { index, piece: b.id, kind: b.kind, door: b.door, x: b.x, z: b.z, box: b.box, axis, sides };
  })));
  return list;
}

/** Whether there is still a wall on either side of an opening to nail boards to. */
export const holdsBoards = (opening, damage) => opening.sides.some(id => damage[id] !== DAMAGE.BROKEN);

/** Collision boxes of the level with their owner: brk = breakable id or -1 (fence, roof), door = door id for leaves. */
export function collisionBoxes(level) {
  const out = level.solids.filter(s => s.kind === 'fence' || s.kind === 'roof').map(s => ({ ...s, door: -1, brk: -1 }));
  for (const b of getBreakables(level)) {
    b.boxes.forEach((box, i) => out.push({
      ...box, kind: b.kind === 'window' ? (i ? 'lintel' : 'sill') : b.kind === 'door' ? 'lintel' : b.kind, prop: b.prop, door: -1, brk: b.id,
    }));
    if (b.kind === 'door') out.push({ ...level.doors[b.door].box, kind: 'door', prop: -1, door: b.door, brk: b.id });
  }
  return out;
}

/** Shortest ground distance from (x, z) to a piece or an opening. */
export const breakDistance = (b, x, z) => Math.hypot(x - clamp(x, b.box.x0, b.box.x1), z - clamp(z, b.box.z0, b.box.z1));


// ---- wire format: two bit sets, six pieces per character ---------------------------------
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const encodeBits = bits => {
  let s = '';
  for (let i = 0; i < bits.length; i += 6) { let v = 0; for (let k = 0; k < 6; k++) if (bits[i + k]) v |= 1 << k; s += DIGITS[v]; }
  return s.replace(/A+$/, '');
};
const decodeBits = (s, n) => Array.from({ length: n }, (_, i) => (DIGITS.indexOf(s[Math.floor(i / 6)] ?? 'A') >> (i % 6)) & 1);

/** Uint8Array of DAMAGE -> "broken.cracked". An untouched map is ".". */
export const encodeDamage = d => `${encodeBits([...d].map(v => v === DAMAGE.BROKEN))}.${encodeBits([...d].map(v => v === DAMAGE.CRACKED))}`;

/** Inverse for a map with n pieces. Returns null for anything malformed. */
export function decodeDamage(s, n) {
  if (typeof s !== 'string' || !/^[\w-]*\.[\w-]*$/.test(s)) return null;
  const parts = s.split('.');
  if (parts.some(p => p.length > Math.ceil(n / 6))) return null;
  const [broken, cracked] = parts.map(p => decodeBits(p, n));
  return Uint8Array.from(broken, (b, i) => (b ? DAMAGE.BROKEN : cracked[i] ? DAMAGE.CRACKED : DAMAGE.INTACT));
}
