// Backdrop for the title and the lobby: finds a flattering spot in the front yard, puts Sahur there and lines the players up.
import { WORLD, fwd, rng } from '../shared/constants.js';
import { overlaps, raycast } from '../shared/physics.js';

const CAM_DIST = 4.7, EYE = 1.05, CLEAR = [0.8, 1.4, 2, 2.6, 3.2, 3.8];      // metres from the camera towards Sahur that are checked for things in the way
export const FRONT_ROW = 5;                // kids in the first row of the lobby

/** Samples yard positions and scores the view: house front and lit windows behind Sahur, nothing in the way. Deterministic. */
export function findStage(level, world) {
  const rnd = rng(level.seed + 17), house = level.rooms.filter(r => r.kind !== 'shed');
  const hx = house.reduce((s, r) => s + r.x, 0) / house.length, hz = house.reduce((s, r) => s + r.z, 0) / house.length;
  const lights = [...level.windows, ...level.doors.filter(d => d.exterior)], tops = level.roofs.map(r => ({ x: r.x, z: r.z, y: r.y + (r.ridge || 0) }));
  const posts = level.props.filter(p => p.type === 'lamp' || p.type === 'tree');
  let best = null;
  for (let i = 0; i < 700; i++) {
    const x = 3 + rnd() * (WORLD - 6), z = 3 + rnd() * (WORLD - 6), yaw = Math.atan2(-(hx - x), -(hz - z)) + (rnd() - 0.5) * 1.3;
    const [fx, fz] = fwd(yaw), cx = x - fx * CAM_DIST, cz = z - fz * CAM_DIST;
    if (cx < 1.5 || cz < 1.5 || cx > WORLD - 1.5 || cz > WORLD - 1.5) continue;
    if (overlaps(world, x, 0, z, 0.9, 2) || overlaps(world, cx, 0.9, cz, 0.6, 1.2)) continue;
    if (level.roomId[Math.floor(x * 2) + Math.floor(z * 2) * level.size] >= 0 || level.cover?.[Math.floor(x * 2) + Math.floor(z * 2) * level.size]) continue;
    const sees = (dy, reach) => raycast(world, cx, EYE, cz, fx, dy, fz, reach)?.dist ?? reach;
    const behind = sees(0, 24);
    if (behind < CAM_DIST + 2.5) continue;
    if (CLEAR.some(d => overlaps(world, cx + fx * d, 0, cz + fz * d, 0.45, 2))) continue;          // not even a lamp post
    let score = (behind > 23 ? -4 : 3 - Math.abs(behind - 14) * 0.35) + 4 * (0.72 * fx - 0.69 * fz);          // the moon on their faces, see MOON_DIR
    for (const l of lights) {
      const dx = l.x - cx, dz = l.z - cz, ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
      if (ahead < CAM_DIST + 1 || ahead > 18 || side > ahead * 0.75) continue;
      const dy = l.y + 1.5 - EYE, d = Math.hypot(dx, dy, dz);
      if (!raycast(world, cx, EYE, cz, dx / d, dy / d, dz / d, d - 0.6)) score += l.y ? 1 : 1.4;
    }
    for (const sx of [-0.42, -0.25, -0.12, 0.12, 0.25]) for (const up of [0, 0.16]) { const n = Math.hypot(1, sx, up); if (raycast(world, cx, EYE, cz, (fx - fz * sx) / n, up / n, (fz + fx * sx) / n, CAM_DIST)) score -= 1.5; }
    let high = 0;                                                    // the tallest roof stands in the picture, not cut off by its edge
    for (const r of tops) { const ahead = (r.x - cx) * fx + (r.z - cz) * fz, side = Math.abs((r.x - cx) * fz - (r.z - cz) * fx); if (ahead > CAM_DIST && side < ahead * 0.7) high = Math.max(high, Math.atan2(r.y - EYE, ahead)); }
    score += high > 0.2 && high < 0.47 ? 2 : high > 0.6 ? -2 : 0;
    for (const p of posts) {                                         // no lamp post in front of the stars
      const dx = p.x - cx, dz = p.z - cz, ahead = dx * fx + dz * fz;
      if (ahead > 0 && ahead < CAM_DIST + 0.4 && Math.abs(dx * fz - dz * fx) < 0.3 + ahead * 0.35) score -= 4;
    }
    for (const p of level.props) {                                   // nor a rock on the grass before them: some are lower than the lens, and none stops it
      const dx = p.x - cx, dz = p.z - cz, ahead = dx * fx + dz * fz;
      if (!p.storey && ahead > 0 && ahead < CAM_DIST && Math.abs(dx * fz - dz * fx) < 0.6 + ahead * 0.4) score -= 5;
    }
    if (!best || score > best.score) best = { score, x, z, yaw, cx, cz };
  }
  best ??= { x: level.seekerSpawn.x, z: level.seekerSpawn.z, yaw: level.seekerSpawn.yaw, cx: level.seekerSpawn.x - fwd(level.seekerSpawn.yaw)[0] * 4, cz: level.seekerSpawn.z - fwd(level.seekerSpawn.yaw)[1] * 4 };
  return { sahur: { x: best.x, z: best.z, yaw: best.yaw + Math.PI }, view: best.yaw, camera: { x: best.cx, y: EYE, z: best.cz } };
}

/** Where kid i of n stands, facing the camera: up to five in a row in front of Sahur, number 0 in the middle, the others in the gaps behind them. */
export function lineUp(stage, i, n) {
  const front = Math.min(n, FRONT_ROW), j = i - front, turn = k => (k % 2 ? 1 : -1) * Math.ceil(k / 2);
  return place(stage, j < 0 ? turn(i) * 0.72 + (front % 2 ? 0 : -0.36) : [1.08, -1.08, 1.8, -1.8, 0.36][j % 5], j < 0 ? 1.3 : 0.6);
}
/** Where the kid picked on the title stands: at Sahur's side, away from the menu, or, on small upright phones, under the logo. */
export const beside = (stage, narrow, small = false) => (small ? place(stage, -1.3, 0.7) : place(stage, narrow ? 0.62 : 0.95, narrow ? 0.75 : 0.7));

function place(stage, side, forward) {
  const [fx, fz] = fwd(stage.view), rx = -fz, rz = fx, ahead = forward - side * side * 0.08;
  const x = stage.sahur.x + rx * side - fx * ahead, z = stage.sahur.z + rz * side - fz * ahead;
  return { x, z, yaw: Math.atan2(-(stage.camera.x - x), -(stage.camera.z - z)) };
}
