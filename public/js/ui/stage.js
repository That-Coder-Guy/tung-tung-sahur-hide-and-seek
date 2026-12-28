// Backdrop for the title and the lobby: finds a flattering spot in the front yard, puts Sahur there and lines the players up.
import { WORLD, fwd, rng } from '../shared/constants.js';
import { overlaps, raycast } from '../shared/physics.js';

const CAM_DIST = 4.7, CLEAR = [0.8, 1.4, 2, 2.6, 3.2, 3.8];      // metres from the camera towards Sahur that are checked for things in the way

/** Samples yard positions and scores the view: house front and lit windows behind Sahur, nothing in the way. Deterministic. */
export function findStage(level, world) {
  const rnd = rng(level.seed + 17), house = level.rooms.filter(r => r.kind !== 'shed');
  const hx = house.reduce((s, r) => s + r.x, 0) / house.length, hz = house.reduce((s, r) => s + r.z, 0) / house.length;
  const lights = [...level.windows, ...level.doors.filter(d => d.exterior)];
  let best = null;
  for (let i = 0; i < 700; i++) {
    const x = 3 + rnd() * (WORLD - 6), z = 3 + rnd() * (WORLD - 6), yaw = Math.atan2(-(hx - x), -(hz - z)) + (rnd() - 0.5) * 1.3;
    const [fx, fz] = fwd(yaw), cx = x - fx * CAM_DIST, cz = z - fz * CAM_DIST;
    if (cx < 1.5 || cz < 1.5 || cx > WORLD - 1.5 || cz > WORLD - 1.5) continue;
    if (overlaps(world, x, 0, z, 0.9, 2) || overlaps(world, cx, 0.9, cz, 0.6, 1.2)) continue;
    if (level.roomId[Math.floor(x * 2) + Math.floor(z * 2) * level.size] >= 0) continue;
    const sees = (dy, reach) => raycast(world, cx, 1.5, cz, fx, dy, fz, reach)?.dist ?? reach;
    const behind = sees(0, 24);
    if (behind < CAM_DIST + 2.5) continue;
    if (CLEAR.some(d => overlaps(world, cx + fx * d, 0, cz + fz * d, 0.45, 2))) continue;          // not even a lamp post
    let score = behind > 23 ? -4 : 3 - Math.abs(behind - 11) * 0.35;
    for (const l of lights) {
      const dx = l.x - cx, dz = l.z - cz, ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
      if (ahead < CAM_DIST + 1 || ahead > 18 || side > ahead * 0.75) continue;
      if (!raycast(world, cx, 1.5, cz, dx / Math.hypot(dx, dz), 0, dz / Math.hypot(dx, dz), Math.hypot(dx, dz) - 0.6)) score += 1.4;
    }
    for (const [sx, reach] of [[-0.25, CAM_DIST], [0.25, CAM_DIST]]) if (raycast(world, cx, 1.2, cz, (fx - fz * sx) / 1.031, 0, (fz + fx * sx) / 1.031, reach)) score -= 3;
    if (!best || score > best.score) best = { score, x, z, yaw, cx, cz };
  }
  best ??= { x: level.seekerSpawn.x, z: level.seekerSpawn.z, yaw: level.seekerSpawn.yaw, cx: level.seekerSpawn.x - fwd(level.seekerSpawn.yaw)[0] * 4, cz: level.seekerSpawn.z - fwd(level.seekerSpawn.yaw)[1] * 4 };
  return { sahur: { x: best.x, z: best.z, yaw: best.yaw + Math.PI }, view: best.yaw, camera: { x: best.cx, y: 1.45, z: best.cz } };
}

/** Where kid i of n stands: a shallow arc in front of Sahur, facing the camera. */
export function lineUp(stage, i, n) {
  const [fx, fz] = fwd(stage.view), rx = -fz, rz = fx, side = (i - (n - 1) / 2) * Math.min(0.7, 3.2 / n), ahead = 1.15 - side * side * 0.12;
  const x = stage.sahur.x + rx * side - fx * ahead, z = stage.sahur.z + rz * side - fz * ahead;
  return { x, z, yaw: Math.atan2(-(stage.camera.x - x), -(stage.camera.z - z)) };
}
