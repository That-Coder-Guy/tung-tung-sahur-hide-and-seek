// The kids' arsenal: what lies in the furniture, what it does to Tung Tung, and which furniture can be searched.
// Pure data and geometry for host, client, bots and renderer. Slapstick numbers: nothing in here ever hurts a kid.
import { CALL, PROPS, angDiff, clamp } from './constants.js';
import { raycast } from './physics.js';
import { getBreakables, panesBetween } from './breakables.js';

export const ITEM = { NONE: 0, GLOCK: 1, SHOTGUN: 2, BAZOOKA: 3, FLASH: 4, CLAYMORE: 5, BEARTRAP: 6, BRICKS: 7, CLOCK: 8, JUNK: 9 };
// n = found with, max = most in one slot, cool = ms between uses, noise = radius in m, reach = blast in steps of 0.25 m
export const ARMS = [null,
  { id: 'glock',    n: 8, max: 15, cool: 350,  range: 25, dmg: 4,  noise: 18, slow: [0.8, 600], kick: 1.2, auto: true },
  { id: 'shotgun',  n: 2, max: 6,  cool: 900,  range: 9,  dmg: 5,  pellets: 6, cone: 5, near: 4, far: 2, noise: 24, kick: 5, sitMs: 700 },
  { id: 'bazooka',  n: 1, max: 2,  cool: 1500, speed: 20, lifeMs: 1500, dmg: 70, splash: 35, splashR: 2.5, reach: 6, noise: 40, spinMs: 900 },
  { id: 'flash',    n: 1, max: 2,  cool: 700,  throw: 9, landMs: 700, popMs: 1200, radius: 9, blindMs: 3000, backMs: 1000, restMs: 6000, noise: 20 },
  { id: 'claymore', n: 1, max: 2,  cool: 500,  armMs: 1500, trigger: 2.2, arcDeg: 120, dmg: 40, reach: 4, noise: 30, trap: true },
  { id: 'beartrap', n: 1, max: 2,  cool: 500,  armMs: 800, radius: 0.45, dmg: 14, holdMs: 2500, slow: [0.75, 4000], noise: 15, trap: true },
  { id: 'bricks',   n: 1, max: 3,  cool: 500,  armMs: 300, radius: 1.1, dmg: 6, uses: 3, gapMs: 2500, slow: [0.4, 1800], noise: 14, trap: true },
  { id: 'clock',    n: 1, max: 2,  cool: 700,  fuseMs: 3000, ringMs: 9000 }];
export const WOOD = { perKid: 12, falls: 3, downMs: 5000, guardMs: 2000, calmMs: 3000, least: 56, clockStep: 0.09, timberMs: 2500, graceMs: 400 };
export const woodFor = kids => Math.max(WOOD.least, WOOD.perKid * kids);      // one ring: 56 with up to four kids (a claymore takes 40 of it), 108 with nine
export const GOAL = [0, 1, 2, 3, 3, 3, 4, 4, 5, 5];                             // by the number of kids: bonks Tung Tung needs
export const goalFor = kids => GOAL[Math.min(kids, 9)];
/**
 * What a fall takes off the clock, in ms. "More than half of the kids" is one kid more than half when their number is even and only half a kid more when it is odd:
 * so a fall costs him 18 % of the time to seek with 4, 6 and 8 kids, 27 % with 5, 7 and 9, and 9 % with up to three, of whom he needs every one.
 */
export const clockCut = (seekSec, kids) => Math.round(seekSec * WOOD.clockStep * (kids <= 3 ? 1 : kids - 2 * goalFor(kids) + 4)) * 1000;
/** Until he can knock again. With up to three kids he needs every one of them, and the last is hard to find. */
export const callRest = kids => (kids <= 3 ? CALL.fewMs : CALL.cooldownMs);
export const GUN = { rewindMs: 600, slackMs: 350 };
export const TRAP = { over: 0.5, blastRestMs: 2500 };                          // feet this high above a floor trap pass it
export const JUMP_REST_MS = 700;                                               // Tung Tung, after landing
export const SEARCH = { ms: 1200, reach: 1.7, noise: 7, maxBoxes: 72 };
export const PANIC_R = 10;                       // metres: he is this near and in sight = furniture is for hiding
export const THINGS = { set: 14, lying: 10, pickR: 0.7, pickMs: 300 };
export const BLAST_TUMBLE = { r: 2, ms: 1000 };
export const JOLT = [{ v: 5, up: 1.5, ms: 350 }, { v: 7, up: 4, ms: 1100 }, { v: 9, up: 4.5, ms: 1300 }];   // shotgun, claymore, rocket
export const RARE = { bazooka: kids => Math.min(2, Math.ceil(kids / 4)), shotgun: () => 3 };

// ---- state -------------------------------------------------------------------------------
/** player.stunKind: what took a kid off his feet; his own shotgun and the spin of a rocket do not lay him flat. CRUSH also tells Tung Tung that it was a ceiling. */
export const STUN = { SLAM: 0, BLAST: 1, KICK: 2, SPIN: 3, CRUSH: 4 };
export const isFloored = p => p.stunKind !== STUN.KICK && p.stunKind !== STUN.SPIN;
export const CRUSH = { under: 20, ride: 6 };                      // wood that a ceiling on his head costs Tung Tung, and going down with a floor
export const THING = { LYING: 0, SET: 1, FLYING: 2 };            // Snapshot.things[].mode
export const PICKED_UP = 127;                                    // event loot: `box` of something that lay on the floor
export const JOB = { NONE: 0, SEARCH: 1, BOARD: 2 };              // player.job
export const DRAG = { NONE: 0, CHIPS: 1, TRAP: 2, HOP: 3 };       // S.wood.drag
/** Speed factor of each kind of soft control. */
export const DRAG_SPEED = [1, ARMS[ITEM.GLOCK].slow[0], ARMS[ITEM.BEARTRAP].slow[0], ARMS[ITEM.BRICKS].slow[0]];
export const isTrap = item => !!ARMS[item]?.trap;
export const isGun = item => item >= ITEM.GLOCK && item <= ITEM.BAZOOKA;
export const emptyBag = () => [[ITEM.NONE, 0], [ITEM.NONE, 0]];
export const newWood = kids => ({
  kids, hp: woodFor(kids), falls: 0, foot: false, guardUntil: 0, calmUntil: 0, joltUntil: 0, holdUntil: 0, blindUntil: 0, dragUntil: 0,
  drag: DRAG.NONE, jolt: { n: 0, kind: 0, dir: 0 },
});
/** Does he lie on the floor? After the third fall for good, also while the results are shown. */
export const isDown = (wood, t) => wood.falls > 0 && (wood.falls >= WOOD.falls || t < wood.guardUntil - WOOD.guardMs);
/** jolt.dir and stunDir travel as 0..63: the way a body is thrown, as a yaw. */
export const DIRS = 64;
export const dirOf = (dx, dz) => ((Math.round(Math.atan2(-dx, -dz) / (2 * Math.PI) * DIRS) % DIRS) + DIRS) % DIRS;
export const yawOf = dir => dir / DIRS * 2 * Math.PI;

// ---- containers --------------------------------------------------------------------------
// Everything with a drawer, a door, a lid, a cushion or a curtain, so also coat racks and china cabinets ('bookshelf'), desks and dining tables
// ('table'). Not chairs, coffee tables, benches and plants: there is nothing in them.
const NORMAL = ['bed', 'wardrobe', 'bathtub', 'laundry', 'sofa', 'armchair', 'table', 'counter', 'stove', 'sink', 'toilet', 'bookshelf', 'dresser', 'nightstand', 'washer', 'tv', 'bin', 'doghouse', 'cupboard'];
const GOOD = ['fridge', 'closet', 'crate', 'car'];
export const BOX_TYPES = Object.fromEntries([...NORMAL.map(type => [type, { good: false, reach: SEARCH.reach }]), ...GOOD.map(type => [type, { good: true, reach: SEARCH.reach }])]);
BOX_TYPES.nightstand.reach = 2.35;                  // from the foot of the bed, or lying across it: often there is no room to stand beside it

// A house with more of it than Snapshot.opened has places for does without some of these, the last of them first.
const DULL = ['counter', 'nightstand', 'sink', 'toilet'];

const SAME_FLOOR = 1.6, HAND = 1, OVER = 0.87;        // a hand reaches over beds, tables and chairs, not over a counter or a rail
const cache = new WeakMap();
/**
 * All furniture that can be searched: [{ index, prop, type, good, reach, spot, x, y, z, yaw, storey, x0, z0, x1, z1, h, piece }], in level order.
 * index = place in Snapshot.opened. Types nobody has listed are no containers, listed types a house does not have are no matter.
 */
export function getBoxes(level) {
  let list = cache.get(level);
  if (list) return list;
  const pieces = new Map(getBreakables(level).filter(b => b.prop >= 0).map(b => [b.prop, b.id]));
  const found = level.props.filter(p => p && Object.hasOwn(BOX_TYPES, p.type)), dull = p => (DULL.includes(p.type) ? DULL.indexOf(p.type) : DULL.length);
  const cut = new Set([...found].reverse().sort((a, b) => dull(a) - dull(b)).slice(0, Math.max(0, found.length - SEARCH.maxBoxes)));
  list = found.filter(p => !cut.has(p)).map((p, index) => {
    const size = PROPS[p.type] ?? { w: 1, d: 1, h: 1 }, turned = p.rot % 2 !== 0, w = turned ? size.d : size.w, d = turned ? size.w : size.d;
    return { index, prop: p.id, type: p.type, good: BOX_TYPES[p.type].good, reach: BOX_TYPES[p.type].reach, spot: p.spot ?? -1, x: p.x, y: p.y ?? 0, z: p.z, yaw: p.rot * Math.PI / 2, storey: p.storey ?? 0,
      x0: p.x - w / 2, z0: p.z - d / 2, x1: p.x + w / 2, z1: p.z + d / 2, h: size.h, piece: pieces.get(p.id) ?? -1 };
  });
  cache.set(level, list);
  return list;
}
export const boxDistance = (box, a) => Math.hypot(a.x - clamp(a.x, box.x0, box.x1), a.z - clamp(a.z, box.z0, box.z1));

/** Can somebody at `a` get his hands into the box? Says nothing about whether it is still full. `slack`: metres the host forgives. */
export function reachesBox(world, a, box, slack = 0) {
  if (Math.abs(box.y - a.y) > SAME_FLOOR || boxDistance(box, a) > box.reach + slack) return false;
  if (box.piece >= 0 && world.ruin.isGone(box.piece)) return false;
  const y = box.y + OVER, nx = clamp(a.x, box.x0, box.x1), nz = clamp(a.z, box.z0, box.z1);
  const exit = world.level.spots[box.spot]?.exit;
  return [[nx, nz], [box.x, box.z], ...(exit ? [[exit.x, exit.z]] : [])].some(([x, z]) => isClear(world, a.x, a.y + HAND, a.z, x, y, z, box.prop));
}
function isClear(world, x0, y0, z0, x1, y1, z1, prop) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) return true;
  const hit = raycast(world, x0, y0, z0, dx / d, dy / d, dz / d, d);
  return (!hit || (prop >= 0 && hit.solid.prop === prop)) && !panesBetween(world, { x: x0, y: y0, z: z0 }, [dx / d, dy / d, dz / d], hit?.dist ?? d).length;         // hands do not go through glass
}

/** The box a kid at `a` looking along `yaw` would search, or null. S = snapshot or Sim. `any`: opened ones, too ("Already searched"). */
export function boxNear(world, S, a, yaw, any = false) {
  const near = getBoxes(world.level).filter(b => (any || !S.opened?.[b.index]) && boxDistance(b, a) <= b.reach && Math.abs(b.y - a.y) <= SAME_FLOOR
    && !(b.spot >= 0 && S.players?.some(p => p.spot === b.spot)))
    .map(b => [b, boxDistance(b, a) + Math.abs(angDiff(Math.atan2(a.x - b.x, a.z - b.z), yaw)) * 0.6]).sort((p, q) => p[1] - q[1]);
  return near.find(([b]) => reachesBox(world, a, b))?.[0] ?? null;
}

/** Can it be taken with this bag? Not if there are as many of its kind in it as fit. */
export const canTake = (bag, item) => !bag?.some(([kind, n]) => kind === item && n >= ARMS[item].max);

/** The nearest thing lying about that a kid at `a` can pick up, or null. `bag`: his, if `a` is no player. */
export function thingNear(S, a, reach = SEARCH.reach, bag = a.bag) {
  let best = null, bestD = reach;
  for (const d of S.things ?? []) {
    if (d.mode !== THING.LYING || Math.abs(d.y - a.y) > SAME_FLOOR || !canTake(bag, d.item)) continue;
    const far = Math.hypot(d.x - a.x, d.z - a.z);
    if (far <= bestD) { best = d; bestD = far; }
  }
  return best;
}
