// Aiming, and a little help with it on touch screens, where a thumb is not a mouse. It only knows whom the player can see on his screen.
import { SWING, WALL_H, angDiff, clamp, storeyAt } from '../shared/constants.js';
import { ITEM, isGun } from '../shared/arms.js';
import { aimFrom, chestOf, dirVec, lookAt, muzzle, castShot } from '../shared/ballistics.js';
import { raycast } from '../shared/physics.js';
import { sameFloor } from './floors.js';

const REACH = 7, NEAR = 0.16, WIDE = 0.45;                   // metres; radians off the middle: where looking gets slower, how far help goes
const FOLLOW = 0.5, STRIKE = 5;                              // radians a second: while a thumb is steering, and just after a swing

/**
 * kids = [{ x, y, z }] in plain sight. steering = a thumb looks around or walks, striking = the bat is on its way.
 * @returns { slow: factor for the thumb's turning, turn: radians to add to the yaw now }
 */
export function assist({ x, y, z, yaw }, kids, { dt, steering, striking }) {
  let best = null;
  for (const k of kids) {
    if (!sameFloor({ y }, k)) continue;
    const d = Math.hypot(k.x - x, k.z - z), off = angDiff(Math.atan2(-(k.x - x), -(k.z - z)), yaw), wide = striking ? WIDE * 1.8 : WIDE;
    if (d > REACH || d < 0.3 || Math.abs(off) > wide || (striking && d > SWING.range + 1.2)) continue;
    const score = Math.abs(off) + d * 0.05;
    if (!best || score < best.score) best = { score, off, d };
  }
  if (!best) return { slow: 1, turn: 0 };
  const { off } = best, near = clamp(1 - Math.abs(off) / NEAR, 0, 1), speed = striking ? STRIKE : steering ? FOLLOW * (1 - Math.abs(off) / WIDE) : 0;
  return { slow: 1 - 0.45 * near, turn: clamp(off, -speed * dt, speed * dt) };
}

const DEG = Math.PI / 180;
const STEADY = { near: 5 * DEG, reach: 18, slow: 0.55 }, SNAP = { touch: 4 * DEG, pad: 2.5 * DEG, mouse: 0 };
/** Radians between the middle of the picture and his chest. */
const offChest = (cam, foe) => { const [x, y, z] = dirVec(cam.yaw, cam.pitch), c = chestOf(foe), dx = c.x - cam.x, dy = c.y - cam.y, dz = c.z - cam.z; return Math.acos(clamp((x * dx + y * dy + z * dz) / (Math.hypot(dx, dy, dz) || 1), -1, 1)); };
/** Factor for a thumb's turning while a kid with a gun has Tung Tung (foe, in plain sight, or null) near the cross. cam = { x, y, z, yaw, pitch }. */
export const steady = (cam, foe) => (foe && Math.hypot(foe.x - cam.x, foe.z - cam.z) <= STEADY.reach && offChest(cam, foe) <= STEADY.near ? STEADY.slow : 1);
/**
 * Where a kid at `a` shoots: at what the middle of the picture shows, or at the chest of Tung Tung if a thumb is nearly there.
 * cam = the picture as it really is, over either shoulder; device = 'touch' | 'pad' | 'mouse'. -> like aimFrom, for `use`, plus snapped.
 */
export function shotAim(world, cam, a, foe, device, item = ITEM.GLOCK) {
  const aim = aimFrom(world, cam, a, foe);
  if (!foe || !isGun(item) || offChest(cam, foe) > SNAP[device]) return aim;
  const from = muzzle(a), chest = chestOf(foe), at = lookAt(from, chest), shot = castShot(world, from, at.yaw, at.pitch, foe, Math.hypot(chest.x - from.x, chest.y - from.y, chest.z - from.z) + 0.5);
  return shot.foe ? { ...at, x: shot.x, y: shot.y, z: shot.z, blocked: null, onFoe: true, snapped: true } : aim;
}

const HAND = 1.35, STEEP = 0.7;                              // like on the host: a bat swung steeper than this goes for the floor or the ceiling
const MAX_TURN = 0.95;                                       // radians; the lens stands well beside him, and right before a wall that is a wide angle
const LEVEL = 0.6, DIVE = 1, SEE = { skip: 'rail' };
/** Has there ever been a floor (k = 1, 2: of that storey, or the ceiling below it)? The hole of a staircase is none. */
const wasFloor = ({ level }, x, z, k) => !!level.slab[Math.floor(x * 2) + Math.floor(z * 2) * level.size + k * level.size * level.size];
/** How far Sahur has to turn so that the bat lands under the reticle: the lens looks past his shoulder, and close to a wall that is a hand's breadth or two. */
export function swingTurn(world, a, yaw, cam) {
  const flat = Math.hypot(cam.dir.x, cam.dir.z); if (flat < 0.5) return 0;
  const hit = raycast(world, cam.x, cam.y, cam.z, cam.dir.x, cam.dir.y, cam.dir.z, 8, SEE), ahead = ((a.x - cam.x) * cam.dir.x + (a.z - cam.z) * cam.dir.z) / flat, d = Math.min(hit?.dist ?? 9, (ahead + SWING.range) / flat);
  const x = cam.x + cam.dir.x * d - a.x, z = cam.z + cam.dir.z * d - a.z;
  return Math.hypot(x, z) < 0.5 ? 0 : clamp(angDiff(Math.atan2(-x, -z), yaw), -MAX_TURN, MAX_TURN);
}
/**
 * The pitch a swing is sent with, so that Sahur hits what the reticle is on without having to look straight up or down.
 * cam = { x, y, z, dir: { x, y, z } } of the picture. Returns { pitch, surface: 'floor' | 'ceiling' | null }.
 */
export function swingAim(world, a, pitch, cam) {
  const hit = raycast(world, cam.x, cam.y, cam.z, cam.dir.x, cam.dir.y, cam.dir.z, 8, SEE), level = { pitch: clamp(pitch, -LEVEL, LEVEL), surface: null };
  if (Math.abs(pitch) < 0.2) return level;
  // the point on the floor or the ceiling he looks at; where there is a hole already, the bat makes it wider
  const plane = (a.y + (pitch < 0 ? 0 : WALL_H) - cam.y) / cam.dir.y, hole = plane > 0 && plane < (hit?.dist ?? Infinity) - 0.05, reach = hole ? plane : hit?.dist;
  if (hole ? !wasFloor(world, cam.x + cam.dir.x * plane, cam.z + cam.dir.z * plane, storeyAt(a.y) + (pitch > 0)) : hit?.solid.kind !== 'slab') return level;
  const x = cam.x + cam.dir.x * reach - a.x, y = cam.y + cam.dir.y * reach - a.y - HAND, z = cam.z + cam.dir.z * reach - a.z, far = Math.hypot(x, z);
  if (y * pitch < 0 || Math.abs(y) > 1.7 || far > 2.6) return level;                   // the edge of another floor, or too far away
  const want = clamp(Math.atan2(Math.abs(y), far), Math.max(DIVE, STEEP + 0.05), 1.25), toward = Math.atan2(-x, -z);
  for (const turn of [0, 0.35, -0.35, 0.7, -0.7]) for (const steep of [want, 1.1, 1.4, 1.5, DIVE]) {      // under an edge, and beside a hole, only a steeper blow meets the boards
    const c = Math.cos(steep), dir = toward + turn, meets = raycast(world, a.x, a.y + HAND, a.z, -Math.sin(dir) * c, Math.sign(y) * Math.sin(steep), -Math.cos(dir) * c, SWING.range + 0.2);
    if (meets?.solid.kind === 'slab' && meets.solid.brk >= 0) return { pitch: Math.sign(y) * steep, surface: y > 0 ? 'ceiling' : 'floor' };
  }
  return hole && pitch < 0 && storeyAt(a.y) > 0 ? { pitch: -1.5, surface: 'floor' } : level;                   // a hole in front of him: on with the boards he stands on
}
