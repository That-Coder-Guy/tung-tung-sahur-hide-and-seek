// What E would do here: one target for both ways of pressing it. A tap is the quick thing (door, hiding place, something on the
// floor), holding is the slow one (search, nail up, pull boards off). Same rules as the host. Pure logic, no DOM.
import { BOARD, DOOR, ROLE, SPOT, SWING, angDiff, clamp, fwd } from '../shared/constants.js';
import { getBreakables, getOpenings, holdsBoards, panesBetween } from '../shared/breakables.js';
import { ARMS, ITEM, SEARCH, boxDistance, getBoxes, reachesBox, thingNear } from '../shared/arms.js';
import { raycast } from '../shared/physics.js';
import { sameFloor } from './floors.js';

const IN_OPENING = 0.05;                     // like on the host: a body whose centre is this close to the hole stands in it
const AIM = 0.2;                             // radians
const AHEAD = 0.9;                           // metres that count less for what he looks at
const WINDOW_LAST = 0.35, THING_FIRST = 0.4; // metres: a cupboard is meant before the window over it, and what lies there before both
const outside = (b, { x, z }) => Math.hypot(x - clamp(x, b.x0, b.x1), z - clamp(z, b.z0, b.z1));

const cache = new WeakMap();
/** Which piece of the house each door, window and hiding place is, and which opening each door hangs in. */
function partsOf(level) {
  let parts = cache.get(level);
  if (parts) return parts;
  const pieces = getBreakables(level), openings = getOpenings(level);
  parts = {
    openings, doorPiece: new Map(pieces.filter(b => b.door >= 0).map(b => [b.door, b.id])), spotPiece: new Map(pieces.filter(b => b.spot >= 0).map(b => [b.spot, b.id])),
    doorOpening: new Map(openings.filter(o => o.door >= 0).map(o => [o.door, o.index])), spotBox: new Map(getBoxes(level).filter(b => b.spot >= 0).map(b => [b.spot, b])),
  };
  cache.set(level, parts);
  return parts;
}

/**
 * -> { tap: { kind: 'door' | 'spot' | 'take', id } | null, hold: { kind: 'search' | 'board', id, pry } | null, x, y, z (where a sign belongs), box, thing } or null.
 * me = the player (role, bag, planks, noSpotUntil, spot), others = everybody else who is up and about, t = now.
 */
export function findTarget(world, S, a, yaw, others, { me, t = 0 } = {}) {
  const { level, ruin } = world, { openings, doorPiece, spotPiece, doorOpening, spotBox } = partsOf(level), [fx, fz] = fwd(yaw), kid = me.role === 'hider';
  let best = null, bestScore = Infinity;
  const consider = (d, x, z, more, make) => {
    const dx = x - a.x, dz = z - a.z, score = d - AHEAD * (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1) + more;
    if (score >= bestScore) return;
    const target = make();
    if (target) { best = target; bestScore = score; }
  };
  const board = o => { const at = kid ? openingState(world, o, a, others) : null; return at && !at.blocked && (at.pry || me.planks > 0) ? { kind: 'board', id: o.index, pry: at.pry } : null; };

  for (const d of level.doors) {
    if (!sameFloor(a, d)) continue;
    const far = Math.hypot(d.x - a.x, d.z - a.z), o = openings[doorOpening.get(d.id)], boarded = world.boards[o?.index] > 0, swings = !ruin.isGone(doorPiece.get(d.id)) && !boarded;
    if (far <= (swings ? DOOR.reach : BOARD.reach)) consider(far, d.x, d.z, 0, () => {
      const tap = swings ? { kind: 'door', id: d.id } : null, hold = o && far <= BOARD.reach && handsOn(world, a, o) ? board(o) : null;
      return (tap || hold) && { tap, hold, x: d.x, y: d.y + 1.1, z: d.z };
    });
  }
  if (!kid) return best;

  for (const o of openings) {
    const far = o.door >= 0 || !sameFloor(a, o) ? Infinity : Math.hypot(o.x - a.x, o.z - a.z);
    if (far <= BOARD.reach) consider(far, o.x, o.z, WINDOW_LAST, () => { const hold = handsOn(world, a, o) && board(o); return hold ? { tap: null, hold, x: o.x, y: o.y + 1.2, z: o.z } : null; });
  }
  const taken = new Set(S.players.map(p => p.spot)), boxes = getBoxes(level), free = t >= me.noSpotUntil;
  const searchable = box => !S.opened?.[box.index] && !(box.spot >= 0 && taken.has(box.spot)) && reachesBox(world, a, box);
  for (const s of level.spots) {
    if (!sameFloor(a, s) || taken.has(s.id) || ruin.isGone(spotPiece.get(s.id))) continue;
    const near = outside(s.box, a), d = Math.min(near, Math.hypot(s.exit.x - a.x, s.exit.z - a.z)), box = spotBox.get(s.id);
    if (d <= SPOT.reach) consider(d, s.x, s.z, 0, () => {
      const tap = free && reachesSpot(world, a, s) ? { kind: 'spot', id: s.id } : null, hold = box && searchable(box) ? { kind: 'search', id: box.index } : null;
      return (tap || hold) && { tap, hold, box, x: s.x, y: Math.max(s.y + 0.6, Math.min(s.box.y1, s.y + 1.3)), z: s.z };
    });
  }
  for (const box of boxes) {
    if (box.spot >= 0 && level.spots[box.spot]) continue;
    const d = Math.abs(box.y - a.y) > 1.6 ? Infinity : boxDistance(box, a);
    if (d <= box.reach) consider(d, box.x, box.z, 0, () => (searchable(box) ? { tap: null, hold: { kind: 'search', id: box.index }, box, x: box.x, y: box.y + clamp(box.h, 0.5, 1.3), z: box.z } : null));
  }
  if (best?.tap?.kind === 'spot' && !best.hold && S.opened?.[best.box?.index]) {                 // the bed is empty: holding is for the nightstand beside it
    const box = boxes.filter(b => !level.spots[b.spot] && boxDistance(b, a) <= b.reach && Math.abs(angDiff(Math.atan2(a.x - b.x, a.z - b.z), yaw)) < Math.PI / 2 && searchable(b)).sort((p, q) => boxDistance(p, a) - boxDistance(q, a))[0];
    if (box) best = { ...best, hold: { kind: 'search', id: box.index }, box };
  }
  const thing = thingNear(S, a, SEARCH.reach, me.bag), under = best, more = under?.hold?.kind === 'search' ? under : null;         // what lies before a drawer does not keep anybody from searching it, nor the other way round
  if (thing && more && !more.tap) bestScore = Infinity;
  if (thing) consider(Math.hypot(thing.x - a.x, thing.z - a.z), thing.x, thing.z, -THING_FIRST, () => ({ tap: { kind: 'take', id: thing.id }, hold: more?.hold ?? null, box: more?.box, thing, x: thing.x, y: thing.y + 0.5, z: thing.z }));
  return best;
}

/** Is there something to pick up that a full bag has no room for? Then a tap swaps, otherwise walking over it is enough. */
export const fitsBag = (bag, item) => { const slot = bag.find(s => s[0] === item); return slot ? slot[1] < ARMS[item].max : bag.some(s => s[0] === ITEM.NONE); };

/** Neither wall nor glass between the player and a hiding place (its own furniture does not count). Same test as on the host. */
export function reachesSpot(world, a, s) {
  const nx = clamp(a.x, s.box.x0, s.box.x1), nz = clamp(a.z, s.box.z0, s.box.z1), y = s.y + Math.min(0.9, (s.box.y1 - s.y) * 0.7);
  return [0.6, 1].some(h => [[nx, nz], [s.x, s.z], [s.exit.x, s.exit.z]].some(([x, z]) => {
    const dx = x - a.x, dy = y - a.y - h, dz = z - a.z, d = Math.hypot(dx, dy, dz) || 1, hit = raycast(world, a.x, a.y + h, a.z, dx / d, dy / d, dz / d, d);
    return (!hit || hit.solid.prop === s.prop) && !panesBetween(world, { x: a.x, y: a.y + h, z: a.z }, [dx / d, dy / d, dz / d], d).length;
  }));
}

/** { pry, blocked: null | 'self' | 'other' }, or null if no board would hold there. */
function openingState(world, o, a, others) {
  const pry = world.boards[o.index] > 0;
  if (!pry && !holdsBoards(o, world.ruin)) return null;
  const leaf = o.door >= 0 && world.doors[o.door] ? world.level.doors[o.door].box : null;
  const inWay = q => outside(o.box, q) < IN_OPENING || (leaf && outside(leaf, q) < ROLE.hider.radius);
  return { pry, blocked: pry ? null : inWay(a) ? 'self' : others.some(inWay) ? 'other' : null };
}
/**
 * The door or window the key B would nail up, or pull the boards off: { o (opening), pry, blocked: null | 'self' | 'other' } or null.
 * Same rules as Sim.startBoarding.
 */
export function findOpening(world, openings, a, yaw, others) {
  const [fx, fz] = fwd(yaw);
  let best = null, bestScore = Infinity;
  for (const o of openings) {
    if (!sameFloor(a, o)) continue;
    const dx = o.x - a.x, dz = o.z - a.z, d = Math.hypot(dx, dz), score = d - AHEAD * (dx * fx + dz * fz) / (d || 1);
    if (d <= BOARD.reach && score < bestScore && handsOn(world, a, o)) { best = o; bestScore = score; }
  }
  const state = best && openingState(world, best, a, others);
  return state && { o: best, ...state };
}

/** Nothing but the opening itself between the player and a point just in front of it. */
function handsOn(world, a, o) {
  const along = o.axis === 'x', side = (along ? a.z - o.z : a.x - o.x) < 0 ? -0.35 : 0.35;
  const dx = o.x + (along ? 0 : side) - a.x, dz = o.z + (along ? side : 0) - a.z, dy = o.y - a.y, d = Math.hypot(dx, dy, dz);
  const hit = d > 1e-6 ? raycast(world, a.x, a.y + 1, a.z, dx / d, dy / d, dz / d, d) : null;
  return !hit || hit.solid.board === o.index || hit.solid.brk === o.piece;
}

/** Index of the boarded opening that Sahur's next swing would hit, or -1. Near its edge the wall beside it would take the blow. */
export function boardsAhead(world, a, yaw) {
  const [left, middle, right] = [-AIM, 0, AIM].map(turn => {
    const [fx, fz] = fwd(yaw + turn);
    return raycast(world, a.x, a.y + 1.1, a.z, fx, 0, fz, SWING.range)?.solid.board ?? -1;
  });
  return left === middle && middle === right ? middle : -1;
}
