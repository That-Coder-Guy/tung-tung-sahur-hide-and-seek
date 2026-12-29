// What a player can touch from where he stands: one list for the finger, the key E and the signs. Same rules as the host. Pure logic, no DOM.
import { BOARD, DOOR, PHASE, ROLE, SPOT, SWING, clamp, fwd } from '../shared/constants.js';
import { getBreakables, getOpenings, holdsBoards, panesBetween } from '../shared/breakables.js';
import { ARMS, ITEM, SEARCH, THING, boxDistance, getBoxes, reachesBox } from '../shared/arms.js';
import { raycast } from '../shared/physics.js';
import { BOX_NAMES, ITEM_TEXT } from './copy.js';
import { sameFloor } from './floors.js';

const IN_OPENING = 0.05;                     // like on the host: a body whose centre is this close to the hole stands in it
const AIM = 0.2;                             // radians
const AHEAD = 0.9;                           // metres that count less for what he looks at
const PLANK_LAST = 0.35, THING_FIRST = 0.4;  // metres: a cupboard is meant before the window over it, and what lies there before both
const STAY = 0.2;                            // metres
const DOOR_H = 2.19, LEAST = 0.35, DEEP = 0.15;      // metres: height of a door, how small a thing a finger still finds, how much deeper than its wall a shut door is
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

/** At least `least` metres each way. */
function grown(b, least = LEAST) {
  const wide = (lo, hi) => { const more = Math.max(0, least - (hi - lo)) / 2; return [lo - more, hi + more]; }, [x0, x1] = wide(b.x0, b.x1), [y0, y1] = wide(b.y0, b.y1), [z0, z1] = wide(b.z0, b.z1);
  return { x0, x1, y0, y1, z0, z1 };
}

/**
 * Everything in reach, what is most likely meant first (near, and in front of him):
 * { key: the same thing has the same one next time, kind: 'box' | 'spot' | 'door' | 'boards' | 'plank' | 'take', id, act: [type, id] for the host, slow: does it take a while?,
 *   hide: ['enter', spot] or null (what a second tap does), hit: box that a finger can touch or null (only its sign), small, sign: { x, y, z }, spots: more places for the sign, icon or item, label, name }
 * me = the player (role, bag, planks, found, noSpotUntil), others = everybody else who is up and about, panic = Tung Tung is close and in sight,
 * keep = the key that came first the last time: it stays first unless another one is clearly nearer, so that the sign does not jump between two,
 * slack = metres farther than hands reach: for what was in reach when the finger landed. The host allows that much and more.
 */
export function thingsWithin(world, S, a, yaw, others, { me, t = 0, panic = false, keep = null, slack = 0 }) {
  const { level, ruin } = world, { openings, doorPiece, spotPiece, doorOpening, spotBox } = partsOf(level), [fx, fz] = fwd(yaw), kid = me.role === 'hider', list = [];
  const add = (far, x, z, more, thing) => { const dx = x - a.x, dz = z - a.z; list.push({ hide: null, slow: false, small: false, ...thing, key: thing.kind + thing.id, score: far - AHEAD * (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1) + more - (thing.kind + thing.id === keep ? STAY : 0) }); };

  for (const d of level.doors) {
    const o = openings[doorOpening.get(d.id)], far = Math.hypot(d.x - a.x, d.z - a.z);
    if (!sameFloor(a, d) || far > DOOR.reach + slack || world.boards[o?.index] > 0 || ruin.isGone(doorPiece.get(d.id))) continue;
    const open = !!world.doors[d.id], b = open || !o ? d.box : o.box, along = o?.axis === 'x', deep = open ? 0 : DEEP;               // an open doorway is no target: one shoots and reaches through it
    const hit = grown({ x0: b.x0 - (along ? 0 : deep), x1: b.x1 + (along ? 0 : deep), z0: b.z0 - (along ? deep : 0), z1: b.z1 + (along ? deep : 0), y0: d.y, y1: d.y + DOOR_H }, 0.1);
    add(far, d.x, d.z, 0, { kind: 'door', id: d.id, act: ['door', d.id], hit, sign: { x: (hit.x0 + hit.x1) / 2, y: d.y + 1.1, z: (hit.z0 + hit.z1) / 2 }, icon: 'door', label: open ? 'Shut' : 'Open', name: 'door' });
  }
  if (!kid) return list.sort((p, q) => p.score - q.score);

  const nails = me.planks > 0 && (me.found > 0 || S.phase !== PHASE.HIDING);                                          // whoever has found nothing yet has something else to learn first
  for (const o of openings) {
    const far = Math.hypot(o.x - a.x, o.z - a.z);
    if (!sameFloor(a, o) || far > BOARD.reach + slack || !handsOn(world, a, o)) continue;
    const state = openingState(world, o, a, others), along = o.axis === 'x', act = ['board', o.index];
    if (state?.pry) add(far, o.x, o.z, 0, { kind: 'boards', id: o.index, act, slow: true, hit: { ...o.box, y1: o.y + DOOR_H }, sign: { x: o.x, y: o.y + 1.2, z: o.z }, icon: 'planks', label: 'Pull off', name: 'boards' });
    else if (state && !state.blocked && nails && !(panic && o.door >= 0)) {
      const w = (along ? o.box.x1 - o.box.x0 : o.box.z1 - o.box.z0) / 2, at = (side, y) => ({ x: o.x + (along ? side * w : 0), y: o.y + y, z: o.z + (along ? 0 : side * w) });
      const near = (along ? a.x - o.x : a.z - o.z) < 0 ? -1 : 1, spots = [at(near, 1.5), at(-near, 1.5), at(near, 0.9), at(-near, 0.9), at(0, 1.9)];
      add(far, o.x, o.z, PLANK_LAST, { kind: 'plank', id: o.index, act, slow: true, hit: null, sign: spots[0], spots, icon: 'planks', label: 'Nail shut', name: o.kind });
    }
  }

  const taken = new Set(S.players.map(p => p.spot)), free = t >= me.noSpotUntil;
  const hideIn = s => free && !!s && !taken.has(s.id) && !ruin.isGone(spotPiece.get(s.id)) && sameFloor(a, s) && Math.min(outside(s.box, a), Math.hypot(s.exit.x - a.x, s.exit.z - a.z)) <= SPOT.reach + slack && reachesSpot(world, a, s) ? ['enter', s.id] : null;
  for (const b of getBoxes(level)) {
    const s = level.spots[b.spot], far = Math.abs(b.y - a.y) > 1.6 ? Infinity : boxDistance(b, a);
    if (far > Math.max(b.reach, SPOT.reach) + slack && !s) continue;
    const full = !S.opened?.[b.index] && !(s && taken.has(s.id)) && !(b.piece >= 0 && ruin.isGone(b.piece)) && reachesBox(world, a, b, slack), hide = hideIn(s);
    if (!full && !hide) continue;
    const in_ = hide && (panic || !full);                                                                              // when he is close the first tap hides, otherwise the second one
    add(s ? Math.min(far, Math.hypot(s.exit.x - a.x, s.exit.z - a.z)) : far, b.x, b.z, 0, { kind: 'box', id: b.index, act: in_ ? hide : ['search', b.index], slow: !in_, hide, box: b, hit: grown({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, y0: b.y, y1: b.y + b.h }),
      sign: { x: b.x, y: b.y + clamp(b.h, 0.5, 1.3), z: b.z }, icon: in_ ? 'hide' : 'search', label: in_ ? 'Hide' : 'Search', name: BOX_NAMES[b.type] ?? 'furniture' });
  }
  for (const s of level.spots) {
    const hide = spotBox.has(s.id) ? null : hideIn(s); if (!hide) continue;
    add(Math.min(outside(s.box, a), Math.hypot(s.exit.x - a.x, s.exit.z - a.z)), s.x, s.z, 0, { kind: 'spot', id: s.id, act: hide, hide, hit: grown(s.box), sign: { x: s.x, y: Math.max(s.y + 0.6, Math.min(s.box.y1, s.y + 1.3)), z: s.z }, icon: 'hide', label: 'Hide', name: s.type });
  }
  for (const d of S.things ?? []) {
    const far = Math.hypot(d.x - a.x, d.z - a.z);
    if (d.mode !== THING.LYING || !sameFloor(a, d) || far > SEARCH.reach + slack || fitsBag(me.bag, d.item) || me.bag.some(([item, n]) => item === d.item && n >= ARMS[item].max) || !clearTo(world, a, d)) continue;
    add(far, d.x, d.z, -THING_FIRST, { kind: 'take', id: d.id, act: ['take', d.id], small: true, hit: { x0: d.x - 0.25, x1: d.x + 0.25, y0: d.y, y1: d.y + 0.5, z0: d.z - 0.25, z1: d.z + 0.25 }, sign: { x: d.x, y: d.y + 0.4, z: d.z }, item: d.item, label: `Take ${ITEM_TEXT[d.item][0]}`, name: ITEM_TEXT[d.item][0] });
  }
  return list.sort((p, q) => p.score - q.score);
}
/** Like on the host: nothing solid between his hands and what lies there. */
function clearTo(world, a, d) { const dx = d.x - a.x, dy = d.y + 0.15 - a.y - 1, dz = d.z - a.z, l = Math.hypot(dx, dy, dz) || 1; return !raycast(world, a.x, a.y + 1, a.z, dx / l, dy / l, dz / l, l - 0.02); }

/** Is there room for it in the bag? Then walking over it is enough, otherwise a tap swaps. */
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
