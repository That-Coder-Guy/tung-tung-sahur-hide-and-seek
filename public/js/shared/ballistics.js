// Where shots, throws and traps end up. Pure: the host decides with it, clients aim and predict with it, bots practise with it.
// Yaw as everywhere, pitch up is positive. `foe` = the feet of Tung Tung { x, y, z }, or null: shots pass through kids.
import { GRAVITY, PHASE, clamp, storeyAt } from './constants.js';
import { raycast, floorUnder, overlaps } from './physics.js';
import { panesBetween } from './breakables.js';
import { ARMS, ITEM, THING } from './arms.js';

const FOE_R = 0.34, FOE_H = 2;
const SEE = { skip: 'rail' };
const STEP = 0.4, APART = 0.3, FAR_FROM_START = 4, STARES = 0.9;      // metres, for traps
const PLACES = [[0, 0.8], [0, 0.5], [0.9, 0.8], [-0.9, 0.8], [1.6, 0.6], [-1.6, 0.6], [0, 0]];      // [radians to the left, metres]: where they are tried, in this order
const AIM_FAR = 30, LOB = 0.3;
const RING = ARMS[ITEM.SHOTGUN].cone * Math.PI / 180;

export const muzzle = p => ({ x: p.x, y: p.y + (p.crouch ? 0.6 : 0.95), z: p.z });
export const chestOf = seeker => ({ x: seeker.x, y: seeker.y + 1.25, z: seeker.z });
export const dirVec = (yaw, pitch) => { const c = Math.cos(pitch); return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]; };
/** Yaw and pitch from one point to another. */
export const lookAt = (a, b) => ({ yaw: Math.atan2(a.x - b.x, a.z - b.z), pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) });

/** Distance along a ray to his body, an upright capsule; Infinity if it misses. */
function toFoe(o, [dx, dy, dz], foe) {
  const lo = foe.y + FOE_R, hi = foe.y + FOE_H - FOE_R, ox = o.x - foe.x, oz = o.z - foe.z;
  const y0 = clamp(o.y, lo, hi);
  if (ox * ox + (o.y - y0) ** 2 + oz * oz < FOE_R * FOE_R) return 0;
  let best = Infinity;
  const a = dx * dx + dz * dz, b = ox * dx + oz * dz, c = ox * ox + oz * oz - FOE_R * FOE_R;
  if (a > 1e-9) {
    const q = b * b - a * c, t = q < 0 ? -1 : (-b - Math.sqrt(q)) / a, y = o.y + dy * t;
    if (t >= 0 && y >= lo && y <= hi) best = t;
  }
  for (const cy of [lo, hi]) {
    const oy = o.y - cy, e = ox * dx + oy * dy + oz * dz, q = e * e - (ox * ox + oy * oy + oz * oz - FOE_R * FOE_R), t = q < 0 ? -1 : -e - Math.sqrt(q);
    if (t >= 0) best = Math.min(best, t);
  }
  return best;
}

/** Which way the side of the box faces that the point lies on. */
function normalAt(s, x, y, z) {
  const sides = [[-1, 0, 0, x - s.x0], [1, 0, 0, s.x1 - x], [0, -1, 0, y - s.y0], [0, 1, 0, s.y1 - y], [0, 0, -1, z - s.z0], [0, 0, 1, s.z1 - z]];
  return sides.reduce((a, b) => (Math.abs(b[3]) < Math.abs(a[3]) ? b : a));
}

/**
 * One bullet. Walls, floors, closed doors, boards and furniture stop it, rails and kids do not; glass breaks and lets it through.
 * -> { x, y, z, dist, foe: hit him?, nx, ny, nz (0 0 0 if it hit nothing), panes: ids of the whole windows on its way }
 */
export function castShot(world, from, yaw, pitch, foe, range) {
  const d = dirVec(yaw, pitch), hit = raycast(world, from.x, from.y, from.z, d[0], d[1], d[2], range, SEE);
  const lawn = d[1] < 0 ? Math.max(0, from.y) / -d[1] : Infinity, wall = Math.min(hit?.dist ?? range, lawn);
  const body = foe ? toFoe(from, d, foe) : Infinity, struck = body <= wall, dist = Math.min(wall, body);
  const x = from.x + d[0] * dist, y = from.y + d[1] * dist, z = from.z + d[2] * dist;
  const [nx, ny, nz] = struck ? [-d[0], -d[1], -d[2]] : lawn <= wall ? [0, 1, 0] : hit ? normalAt(hit.solid, x, y, z) : [0, 0, 0];
  const panes = panesBetween(world, from, d, dist);
  return { x, y, z, dist, foe: struck, nx, ny, nz, panes };
}

/** The shotgun: one in the middle and five around it. Always the same, so that host and screen agree. */
export function pelletDirs(yaw, pitch) {
  const wide = RING / Math.max(0.3, Math.cos(pitch));
  return [[yaw, pitch], ...Array.from({ length: ARMS[ITEM.SHOTGUN].pellets - 1 }, (_, i) => {
    const a = Math.PI / 2 + i * 2 * Math.PI / (ARMS[ITEM.SHOTGUN].pellets - 1);
    return [yaw + Math.cos(a) * wide, clamp(pitch + Math.sin(a) * RING, -1.5, 1.5)];
  })];
}

/**
 * What the middle of the picture means for the hand: the camera hangs behind the kid, the shot leaves at his chest.
 * -> { yaw, pitch: for `use`; x, y, z: the point aimed at; blocked: { x, y, z } if something near stops the shot before that; onFoe }
 */
export function aimFrom(world, cam, a, foe) {
  const d = dirVec(cam.yaw, cam.pitch), from = muzzle(a);
  const skip = Math.max(0, (from.x - cam.x) * d[0] + (from.y - cam.y) * d[1] + (from.z - cam.z) * d[2]);       // starts level with the kid: what is between him and the lens does not count
  const start = { x: cam.x + d[0] * skip, y: cam.y + d[1] * skip, z: cam.z + d[2] * skip }, seen = castShot(world, start, cam.yaw, cam.pitch, foe, AIM_FAR);
  const far = Math.hypot(seen.x - from.x, seen.y - from.y, seen.z - from.z);
  const { yaw, pitch } = far > 0.3 ? lookAt(from, seen) : cam, shot = castShot(world, from, yaw, pitch, foe, Math.max(0.05, far - 0.1));
  const blocked = !shot.foe && shot.dist < far - 0.15 ? { x: shot.x, y: shot.y, z: shot.z } : null;
  return { yaw, pitch, x: seen.x, y: seen.y, z: seen.z, blocked, onFoe: shot.foe || (seen.foe && !blocked) };
}

/**
 * Where a trap lands that a kid at `a` puts down: an arm's length ahead or, where furniture or a wall is in the way, closer, beside him or at
 * his feet. -> { x, y, z, yaw, ok: can it stand there? The mark on the floor is red otherwise; start: no, because that is where Tung Tung starts }
 */
export function placeTrap(world, S, a, yaw, item) {
  const first = standsAt(world, S, a, yaw, item, PLACES[0]);
  if (first.ok || first.start) return first;
  for (const place of PLACES.slice(1)) { const at = standsAt(world, S, a, yaw, item, place); if (at.ok) return at; }
  return first;
}
function standsAt(world, S, a, yaw, item, [turn, ahead]) {
  const way = yaw + turn, x = a.x - Math.sin(way) * ahead, z = a.z - Math.cos(way) * ahead, y = floorUnder(world, x, a.y + STEP, z, 0.05), out = { x, y, z, yaw, ok: false, start: false };
  if (Math.abs(y - a.y) > STEP + 1e-6 || storeyAt(y) !== storeyAt(a.y)) return out;
  if (overlaps(world, x, y + 0.02, z, 0.12, 0.25)) return out;
  for (const up of ahead ? [0.25, 0.7] : []) {
    const dy = up === 0.25 ? y + 0.2 - a.y - up : 0, d = Math.hypot(ahead, dy);
    if (raycast(world, a.x, a.y + up, a.z, (x - a.x) / d, dy / d, (z - a.z) / d, d)) return out;
  }
  if (S.things?.some(q => q.mode === THING.SET && Math.abs(q.y - y) < 1 && Math.hypot(q.x - x, q.z - z) < APART)) return out;
  const start = world.level.seekerSpawn;
  if (S.phase === PHASE.HIDING && ARMS[item]?.trap && Math.abs(start.y - y) < 2 && Math.hypot(start.x - x, start.z - z) < FAR_FROM_START) return { ...out, start: true };
  return { ...out, yaw: item === ITEM.CLAYMORE ? openWay(world, x, y, z, yaw) : yaw, ok: true };
}
/** A claymore that would stare at a cupboard or a wall is turned to where there is most room. A closed door is no wall: that is where he comes in. */
function openWay(world, x, y, z, yaw) {
  let best = yaw, most = 0;
  for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const d = raycast(world, x, y + 0.25, z, -Math.sin(yaw + turn), 0, -Math.cos(yaw + turn), 2, { doors: false })?.dist ?? 2;
    if (!turn && d >= STARES) return yaw;
    if (d > most + 0.1) { most = d; best = yaw + turn; }
  }
  return best;
}

/** A thrown flashbang: slides down walls, comes to rest on the first floor under it. points = its way, for drawing. -> { x, y, z, points, panes } */
export function throwArc(world, from, yaw, pitch) {
  const d = dirVec(yaw, clamp(pitch + LOB, -1.4, 1.4)), v = ARMS[ITEM.FLASH].throw, h = 0.05, points = [{ ...from }], panes = new Set();
  let { x, y, z } = from, [vx, vy, vz] = d.map(k => k * v);
  for (let i = 0; i < 40; i++) {
    vy -= GRAVITY * h;
    const step = Math.hypot(vx, vy, vz) * h, shot = castShot(world, { x, y, z }, Math.atan2(-vx, -vz), Math.asin(clamp(vy * h / step, -1, 1)), null, step);
    for (const id of shot.panes) panes.add(id);
    x = shot.x + shot.nx * 0.06; y = shot.y + shot.ny * 0.02; z = shot.z + shot.nz * 0.06;
    points.push({ x, y, z });
    if (shot.ny > 0) break;                                                     // on a floor, a table, a bed
    if (shot.nx || shot.nz) { vx = vz = 0; vy = Math.min(vy, 0); }
    if (shot.ny < 0) vy = 0;
  }
  y = floorUnder(world, x, y + 0.05, z, 0.05);
  points.push({ x, y, z });
  return { x, y, z, points, panes: [...panes] };
}
