// From a finger on the screen to a yaw and a pitch: shots, throws, traps, the bat, and the view that stays with Tung Tung while a finger is on him.
// lens = { x, y, z } of the camera, dir = the ray under the finger (three numbers, length 1), a = the player's body. Same rules as the host. Pure logic.
import { GRAVITY, SWING, angDiff, clamp } from '../shared/constants.js';
import { ARMS, ITEM } from '../shared/arms.js';
import { aimFrom, castShot, lookAt, muzzle } from '../shared/ballistics.js';
import { raycast } from '../shared/physics.js';
import { swingAim } from './aim.js';

const SEE = { skip: 'rail' }, FAR = 30, LOB = 0.3;             // LOB: like in ballistics.js, thrown that much steeper than aimed
const HEIGHTS = [1.25, 1.75, 0.6];                            // metres: his chest, and what else to try when something stands before it
const KEEP = { dead: 0.07, dead2: 0.12, gain: 5, fastest: 2.6 };    // radians he may be off the middle sideways and up or down, then: per second, radians a second

const yawTo = (a, p) => Math.atan2(a.x - p.x, a.z - p.z);
/** The first solid point under the finger, not counting what lies between the lens and the player. -> { x, y, z, solid or null } */
export function pointAt(world, lens, a, dir) {
  const skip = Math.max(0, (a.x - lens.x) * dir[0] + (a.z - lens.z) * dir[2] - 0.3), x = lens.x + dir[0] * skip, y = lens.y + dir[1] * skip, z = lens.z + dir[2] * skip;
  const hit = raycast(world, x, y, z, ...dir, FAR, SEE), lawn = dir[1] < 0 ? Math.max(0, y) / -dir[1] : Infinity, d = Math.min(hit?.dist ?? FAR, lawn);
  return { x: x + dir[0] * d, y: y + dir[1] * d, z: z + dir[2] * d, solid: hit && hit.dist <= lawn ? hit.solid : null };
}

/** Where a gun is aimed: at Tung Tung himself if the finger is on him (on = true) and a bullet gets there, otherwise at the point under the finger. */
export function shotTo(world, lens, a, dir, foe, on) {
  const from = muzzle(a);
  if (on) for (const h of HEIGHTS) {
    const c = { x: foe.x, y: foe.y + h, z: foe.z }, at = lookAt(from, c), shot = castShot(world, from, at.yaw, at.pitch, foe, Math.hypot(c.x - from.x, c.y - from.y, c.z - from.z) + 0.5);
    if (shot.foe) return { ...at, x: shot.x, y: shot.y, z: shot.z, blocked: null, onFoe: true };
  }
  return aimFrom(world, { ...lens, yaw: Math.atan2(-dir[0], -dir[2]), pitch: Math.asin(clamp(dir[1], -1, 1)) }, a, foe);
}

/** Yaw and pitch for `use` so that a flashbang comes down at that point, or as far as an arm throws. */
export function throwTo(a, p) {
  const from = muzzle(a), v2 = ARMS[ITEM.FLASH].throw ** 2, d = Math.max(0.3, Math.hypot(p.x - from.x, p.z - from.z)), up = p.y + 0.05 - from.y, q = v2 * v2 - GRAVITY * (GRAVITY * d * d + 2 * up * v2);
  return { yaw: yawTo(a, p), pitch: (q >= 0 ? Math.atan((v2 - Math.sqrt(q)) / (GRAVITY * d)) : Math.PI / 4) - LOB };
}

/** Which way a trap or a clock is put down; right under his feet there is no way, so it is the way he looks. */
export const placeYaw = (a, p, yaw) => (Math.hypot(p.x - a.x, p.z - a.z) > 0.5 ? yawTo(a, p) : yaw);

/** The nearest kid the bat may get: up to 2.6 m away, on this floor, in plain sight, wherever Tung Tung looks. kids = [{ x, y, z }] as they are drawn. */
export const NEAR_KID = 2.6;
export function nearKid(a, kids, sees) {
  return kids.map(k => ({ k, d: Math.hypot(k.x - a.x, k.z - a.z) })).filter(({ k, d }) => d < NEAR_KID && Math.abs(k.y - a.y) < 1.2 && sees({ x: a.x, y: a.y + 1.6, z: a.z }, { x: k.x, y: k.y + 0.7, z: k.z })).sort((p, q) => p.d - q.d)[0]?.k ?? null;
}
export const swingAtKid = (a, k) => ({ yaw: yawTo(a, k), pitch: 0 });

/** The bat for what is under the finger, or null if it does not get that far. pieces = getBreakables(level). -> { yaw, pitch, kind of what is hit, piece (its id) } */
export function swingTo(world, pieces, lens, a, dir) {
  const p = pointAt(world, lens, a, dir), aim = swingAim(world, a, Math.asin(clamp(dir[1], -1, 1)), { ...lens, dir: { x: dir[0], y: dir[1], z: dir[2] } });
  if (aim.surface) { const y = a.y + (aim.pitch < 0 ? 0 : 2.6) - lens.y, k = y / dir[1]; return { yaw: k > 0 ? placeYaw(a, { x: lens.x + dir[0] * k, z: lens.z + dir[2] * k }, Math.atan2(-dir[0], -dir[2])) : yawTo(a, p), pitch: aim.pitch, kind: 'slab', piece: p.solid?.brk ?? -1 }; }
  const { solid: s } = p; if (!s) return null;
  const piece = s.board >= 0 && s.board !== undefined ? null : pieces[s.brk], whole = !piece || piece.kind !== 'wall' && piece.kind !== 'slab';
  if (!whole) return piece.kind === 'wall' && Math.hypot(p.x - a.x, p.z - a.z) <= SWING.range ? { yaw: yawTo(a, p), pitch: 0, kind: 'wall', piece: piece.id } : null;
  if (!piece && !(s.board >= 0)) return s.kind === 'wall' && Math.hypot(p.x - a.x, p.z - a.z) <= SWING.range ? { yaw: yawTo(a, p), pitch: 0, kind: 'wall', piece: -1 } : null;      // a post: the wall beside it takes the blow. The fence never breaks
  const x = clamp(a.x, s.x0, s.x1), z = clamp(a.z, s.z0, s.z1);
  if (Math.hypot(x - a.x, z - a.z) > SWING.range || p.y < a.y - 0.5 || s.y0 > a.y + 2.2) return null;
  const at = s.board >= 0 || piece.kind === 'door' || piece.kind === 'window' ? { x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2 } : p;       // the middle: near its edge the wall beside it would take the blow
  return { yaw: yawTo(a, at), pitch: 0, kind: piece?.kind ?? 'boards', piece: piece?.id ?? -1 };
}

/** How far the view turns by itself in dt seconds so that he stays in the picture while a finger is on him. view = { yaw, pitch }. -> { yaw, pitch } to add */
export function keepInView(view, lens, foe, dt) {
  const at = lookAt(lens, { x: foe.x, y: foe.y + 1.2, z: foe.z }), step = (off, dead) => clamp(Math.sign(off) * Math.max(0, Math.abs(off) - dead) * KEEP.gain, -KEEP.fastest, KEEP.fastest) * dt;
  return { yaw: step(angDiff(at.yaw, view.yaw), KEEP.dead), pitch: step(at.pitch - view.pitch, KEEP.dead2) };
}
