// What the rules need to know about openings and about distances to things that break; everything else is in fracture.js.
import { STOREY_H, WALL_H, clamp } from './constants.js';
import { getPieces, Ruin } from './fracture.js';
export { getPieces as getBreakables };
const openings = new WeakMap();
export function getOpenings(level) {
  let list = openings.get(level);
  if (!list) openings.set(level, (list = getPieces(level).filter(b => b.kind === 'door' || b.kind === 'window').map((b, index) => {
    const y = b.storey * STOREY_H;
    return { index, piece: b.id, kind: b.kind, storey: b.storey, door: b.door, x: b.x, y, z: b.z, axis: b.axis, box: { ...b.box, y0: y, y1: y + WALL_H } };
  })));
  return list;
}
export const breakDistance = (b, x, z) => Math.hypot(x - clamp(x, b.box.x0, b.box.x1), z - clamp(z, b.box.z0, b.box.z1));

/** Is there enough frame left around an opening to nail boards to? At least half of the wall units left and right of it. */
export function holdsBoards(o, ruin) {
  const q = ruin.pieces[o.piece], wall = ruin.pieces[q.host], dead = ruin.dead[q.host];
  let all = 0, left = 0;
  for (const col of [q.c0 - 1, q.c1]) for (let r = q.r0; r < q.r1; r++) { all++; if (col < 0 || col >= wall.cols || !(dead?.[col] >> r & 1)) left++; }
  return left * 2 >= all;
}
