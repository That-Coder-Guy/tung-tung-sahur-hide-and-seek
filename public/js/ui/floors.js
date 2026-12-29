// Where am I, where is it: storeys as the player meets them. Names for places, the flight of stairs under somebody's feet,
// pins that lead to the hiding places of other floors, and the way a sound takes through a house. Pure logic, no DOM.
import { GRID, CELL, STOREY_H, STAIR_RISE, STRUCT, WALL_H, storeyAt, ears, clamp, fwd } from '../shared/constants.js';
import { cellOf, lineOfSight } from '../shared/physics.js';

const SAME = 1.6;                                            // metres up or down that still count as the same floor, like on the host
const SETTLE_MS = 250;                                       // so that nothing flickers half way up
const LEAK = 12, PORTALS = 6;                                // metres a sound may go round through a hole, how many holes are tried
const N2 = GRID * GRID;

/** Nothing on another floor is a target, a prompt or a pin. */
export const sameFloor = (a, b) => Math.abs(a.y - b.y) < SAME;
/** +1 = b is one floor above a. */
export const floorDiff = (a, b) => storeyAt(b.y) - storeyAt(a.y);

/** Is there a roof, or at least a house, around (x, y, z)? Stairs and the holes above them belong to the house. */
export function indoors(level, x, y, z) {
  const i = cellOf(x, y, z), s = level.struct[i];
  return level.roomId[i] >= 0 || s === STRUCT.STAIR || s === STRUCT.VOID;
}
/** The storey somebody is on by name: high above the lawn on a lamp or a car he is still in the garden. */
function storeyOf(level, x, y, z) {
  let k = storeyAt(y); while (k > 0 && !level.slab[cellOf(x, y, z) % N2 + k * N2] && !indoors(level, x, (k - 1) * STOREY_H + 0.1, z)) k--;
  return k;
}
export function floorName(level, x, y, z) {
  const k = storeyOf(level, x, y, z); y = k * STOREY_H + 0.1;
  if (!indoors(level, x, y, z) && level.struct[cellOf(x, y, z)] === STRUCT.OPEN) return k ? 'Balcony' : 'Garden';
  return k === 0 ? 'Ground floor' : k === 1 ? 'Upstairs' : 'Attic';
}

/** Follows one player from floor to floor: update() returns { k, of, name }, which changes a moment after he has. */
export class FloorSign {
  constructor() { this.reset(); }
  reset() { this.shown = this.next = null; this.since = 0; }
  update(level, p, t) {
    const k = storeyOf(level, p.x, p.y, p.z), name = floorName(level, p.x, p.y, p.z);
    if (this.shown?.level !== level) this.shown = { level, k, of: level.storeys, name };
    if (name === this.shown.name) this.next = null;
    else if (this.next !== name || t < this.since) { this.next = name; this.since = t; }
    else if (t - this.since >= SETTLE_MS) { this.shown = { level, k, of: level.storeys, name }; this.next = null; }
    return this.shown;
  }
}

/** The flight under the feet of p: { stair, slope: [x, z] } with slope = metres up per metre walked, pointing upwards, or null. */
export function flightAt(level, { x, y, z }) {
  for (const s of level.stairs) {
    const [fx, fz] = climbs(s), a = (x - s.x) * fx + (z - s.z) * fz, side = Math.abs((x - s.x) * fz - (z - s.z) * fx);
    if (side > s.w / 2 + 0.3 || a < -0.5 || a > s.run + 0.3) continue;
    const tread = s.y + clamp(Math.ceil(a / CELL), 0, 10) * STAIR_RISE;
    if (Math.abs(y - tread) < 0.75) return { stair: s, slope: [fx * STAIR_RISE / CELL, fz * STAIR_RISE / CELL] };
  }
  return null;
}
const climbs = s => fwd(s.dir * Math.PI / 2).map(Math.round);
/** Foot and head of a flight, where people get on and off it. */
export function stairEnds(s) {
  const [fx, fz] = climbs(s);
  return [{ x: s.x - fx * 0.5, y: s.y, z: s.z - fz * 0.5 }, { x: s.x + fx * (s.run + 0.8), y: s.y + STOREY_H, z: s.z + fz * (s.run + 0.8) }];
}

const RAILS = new WeakMap(), solidWall = s => s === STRUCT.WALL || s === STRUCT.WINDOW || s === STRUCT.DOOR;
/** Handrails and newel posts the way render/world-structure.js draws them, as lines { a: [x, y, z], b: [x, y, z] }: a railing stops no camera, but right in front of it a handrail covers the whole picture. */
export function handrails(level) {
  let lines = RAILS.get(level);
  if (lines) return lines;
  RAILS.set(level, lines = level.rails.map(r => ({ a: [r.x0, r.y + 0.87, r.z0], b: [r.x1, r.y + 0.87, r.z1] })));
  for (const s of level.stairs) for (const q of [-1, 1]) {
    const [fx, fz] = climbs(s), at = (out, on) => [s.x - fz * q * out + fx * on, s.z + fx * q * out + fz * on], treads = Math.round(s.run / CELL);
    let open = 0;
    for (let i = 0; i < treads; i++) { const [x, z] = at(s.w / 2 + 0.25, (i + 0.5) * CELL); if (!solidWall(level.struct[Math.floor(x / CELL) + Math.floor(z / CELL) * GRID + s.storey * N2])) open++; }
    if (open < 5) continue;
    const [x0, z0] = at(s.w / 2 - 0.05, 0), [x1, z1] = at(s.w / 2 - 0.05, s.run - 0.3), y = s.y + 1.08;
    lines.push({ a: [x0, y, z0], b: [x1, y + (s.run - 0.3) / CELL * STAIR_RISE, z1] }, { a: [x0, s.y, z0], b: [x0, s.y + 1.25, z0] });
  }
  return lines;
}

/**
 * Hiding places on other floors have no pins of their own; one sign at the nearest stairs leads there.
 * free = [spot, ...] that nobody has taken. Returns at most one { x, y, z, dl: 1 | -1, n } up and one down.
 */
export function stairPins(level, me, free, reach = 14) {
  const k = storeyAt(me.y), pins = [];
  for (const dl of [1, -1]) {
    const n = free.filter(s => s.storey === k + dl).length;
    if (!n || flightAt(level, me)) continue;
    let best = null;
    for (const s of level.stairs) {
      if (s.storey !== (dl > 0 ? k : k - 1)) continue;
      const end = stairEnds(s)[dl > 0 ? 0 : 1], d = Math.hypot(end.x - me.x, end.z - me.z);
      if (d < reach && (!best || d < best.d)) best = { ...end, d, dl, n };
    }
    if (best) pins.push(best);
  }
  return pins;
}

/** Everything a sound can fall or climb through between storey k and the one above: [{ x, y, z }], stairwells first, then what was smashed. */
export function openings(world, k) {
  const { level, ruin } = world, y = (k + 1) * STOREY_H - 0.15, list = level.stairs.filter(s => s.storey === k).map(({ hole: h }) => ({ x: (h.x0 + h.x1) / 2, y, z: (h.z0 + h.z1) / 2 }));
  for (const p of ruin.pieces.byStorey[k + 1] ?? []) {
    if (p.kind !== 'slab' || !ruin.ver[p.id]) continue;
    for (const { corners: [a, , c] } of ruin.holes(p)) if (c[0] - a[0] > 0.6) list.push({ x: (a[0] + c[0]) / 2, y, z: (a[2] + c[2]) / 2 });
  }
  return list;
}

/**
 * How the sound at `at` reaches the ear { x, y, z }: { d (metres to fade by), x, z (where it seems to come from), wall, floors, dl }.
 * On the same floor straight on; from another one through the stairwell or a hole if there is one within sight, else through the boards.
 */
export function route(world, ear, at) {
  const straight = Math.hypot(at.x - ear.x, at.y - ear.y, at.z - ear.z), dl = floorDiff(ear, at), base = { d: straight, x: at.x, z: at.z, wall: false, floors: 0, dl };
  if (straight < 1.2 || lineOfSight(world, ear, at)) return base;
  if (!dl) return { ...base, wall: true };
  if (Math.abs(dl) === 1) {
    const low = Math.min(storeyAt(ear.y), storeyAt(at.y)), near = p => Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z);
    let best = null;
    for (const p of openings(world, low).map(p => ({ ...p, a: near(p) })).sort((p, q) => p.a - q.a).slice(0, PORTALS)) {
      const d = p.a + Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z);
      if (d >= LEAK || (best && best.d <= d) || !lineOfSight(world, ear, p)) continue;
      best = { d, x: p.x, z: p.z, wall: !lineOfSight(world, p, at), floors: 0, dl };
    }
    if (best) return best;
  }
  return { ...base, d: Math.max(straight, ears(ear, at)), floors: Math.abs(dl) };
}

/** Is there a drop behind the railing or the edge right ahead? Then jumping leads down a floor. */
export function railAhead(world, a, yaw, reach = 1.1) {
  const k = storeyAt(a.y), [fx, fz] = fwd(yaw);
  if (!k) return false;
  return world.level.rails.some(r => {
    if (r.storey !== k || world.ruin.isGone(railPiece(world, r))) return false;
    const x = clamp(a.x, Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)) - a.x, z = clamp(a.z, Math.min(r.z0, r.z1), Math.max(r.z0, r.z1)) - a.z, d = Math.hypot(x, z);
    return d < reach && (x * fx + z * fz) / (d || 1) > 0.7;
  });
}
const railPieces = new WeakMap();
function railPiece({ level, ruin }, rail) {
  if (!railPieces.has(level)) railPieces.set(level, new Map(ruin.pieces.filter(p => p.kind === 'rail').map(p => [p.rail, p.id])));
  return railPieces.get(level).get(rail.id);
}

/**
 * 80 x 80 x storeys bytes, one layer above the other: 255 = there is a floor to stand on (storey 0: always). With a ruin, floors that fell are 0.
 * The rings and discs on the ground are clipped by it.
 */
export function floorMask(level, ruin, out = new Uint8Array(N2 * level.storeys)) {
  out.fill(255, 0, N2);
  for (let i = N2; i < out.length; i++) out[i] = level.slab[i] ? 255 : 0;
  if (ruin) for (let k = 1; k < level.storeys; k++) for (const p of ruin.pieces.byStorey[k]) if (p.kind === 'slab' && ruin.ver[p.id]) for (const c of p.cells) if (ruin.slabOpen(k, c) >= 0.5) out[c % N2 + k * N2] = 0;
  return out;
}
export const ceilingOf = y => storeyAt(y) * STOREY_H + WALL_H;
