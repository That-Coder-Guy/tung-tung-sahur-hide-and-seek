// Character physics, ray casts and the host's movement validation. Pure and deterministic: runs in Node and browsers.
// Actors are upright cylinders; the world is a set of static boxes plus door leaves that collide while closed.
import {
  WORLD, CELL, GRID, ROLE, GRAVITY, STEP_UP, ACCEL, AIR_ACCEL, STAMINA, WATER_SLOW, FINAL_SPEEDUP, FLOOR, DAMAGE, clamp,
} from './constants.js';
import { getBreakables, getOpenings, collisionBoxes } from './breakables.js';

const EPS = 1e-4;
const SUBSTEP = 1 / 120;            // longest integration step, seconds
const AIR_STEP = 0.12;              // ledges this much above the feet are mounted in mid-air (what makes window vaults forgiving)
const COYOTE = 0.1, JUMP_BUFFER = 0.12;
const MAX_PUSH = 0.06;              // depenetration per substep: more than any walking speed, but a closing door shoves instead of teleporting
const WEDGED_AFTER = 0.3;           // seconds overlapping geometry before the actor is moved to the nearest free point
const BUCKET = 1, BUCKETS = Math.ceil(WORLD / BUCKET);
export const JUMP_REACH = ROLE.hider.jump ** 2 / (2 * GRAVITY) + AIR_STEP;    // highest ledge reachable from standing

// ---- world ---------------------------------------------------------------------------------------------------

/**
 * Collision world. `world.doors[i] === true` means door i is open (no collision), `world.damage[piece] === DAMAGE.BROKEN` that a
 * piece of the map (see breakables.js) is gone, `world.boards[i] > 0` that opening i (see getOpenings) is boarded up from the
 * floor to the ceiling. Mutate or replace them freely.
 * Entries of the hash are the boxes of collisionBoxes(level) and one per opening, kind 'boards': { kind, door, brk, prop, board, x0 ... z1 }.
 */
export function makeWorld(level) {
  const openings = getOpenings(level);
  const items = openings.map(o => ({ ...o.box, kind: 'boards', prop: -1, door: -1, brk: -1, board: o.index }));      // first: rays hit them before the wall
  for (const s of collisionBoxes(level)) items.push({ ...s, board: -1 });
  const hash = Array.from({ length: BUCKETS * BUCKETS }, () => []);
  for (const it of items) {
    // Bodies treat fences, walls, boards and roofs as endlessly tall, so no chain of furniture leads out of the map or onto a roof.
    it.top = it.kind === 'fence' || it.kind === 'roof' || it.kind === 'boards' || (it.kind === 'wall' && it.y0 <= 0) ? Infinity : it.y1;
    it.seen = 0;
    const [x0, x1] = [bucket(it.x0), bucket(it.x1)], [z0, z1] = [bucket(it.z0), bucket(it.z1)];
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) hash[x + z * BUCKETS].push(it);
  }
  return {
    level, doors: level.doors.map(() => false), damage: new Uint8Array(getBreakables(level).length), boards: new Uint8Array(openings.length), hash, stamp: 0,
  };
}
const isGone = (world, s, doors, boards) => (s.board >= 0 ? !boards || !world.boards[s.board]
  : (s.brk >= 0 && world.damage[s.brk] === DAMAGE.BROKEN) || (s.door >= 0 && (!doors || world.doors[s.door])));
const bucket = v => clamp(Math.floor(v / BUCKET), 0, BUCKETS - 1);

export function floorAt(level, x, z) {
  const cx = clamp(Math.floor(x / CELL), 0, GRID - 1), cz = clamp(Math.floor(z / CELL), 0, GRID - 1);
  return level.floor[cx + cz * GRID];
}

const near = [];
/** Collects solids whose footprint is closer than r to (x, z) into the shared `near` array. */
function gather(world, x, z, r, doors = true, boards = true) {
  near.length = 0;
  const stamp = ++world.stamp;
  const x1 = bucket(x + r), z0 = bucket(z - r), z1 = bucket(z + r);
  for (let bx = bucket(x - r); bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) {
    for (const s of world.hash[bx + bz * BUCKETS]) {
      if (s.seen === stamp) continue;
      s.seen = stamp;
      if (isGone(world, s, doors, boards)) continue;
      if (distSq(s, x, z) < r * r) near.push(s);
    }
  }
  return near;
}
function distSq(s, x, z) {
  const dx = x < s.x0 ? s.x0 - x : x > s.x1 ? x - s.x1 : 0, dz = z < s.z0 ? s.z0 - z : z > s.z1 ? z - s.z1 : 0;
  return dx * dx + dz * dz;
}
const inHeight = (s, y, h) => s.top > y + EPS && s.y0 < y + h - EPS;

/** First solid that intersects a cylinder standing at (x, y, z), or null. Touching does not count. opts.doors / opts.boards === false ignores those. */
export function overlaps(world, x, y, z, radius, height, opts) {
  for (const s of gather(world, x, z, radius - EPS, opts?.doors !== false, opts?.boards !== false)) if (inHeight(s, y, height)) return s;
  return null;
}

/** Height of the highest top at or below y within `radius` of (x, z); the ground is 0. */
export function floorUnder(world, x, y, z, radius) {
  return gather(world, x, z, radius, false).reduce((h, s) => (s.top <= y + EPS && s.top > h ? s.top : h), 0);
}

// ---- actor ---------------------------------------------------------------------------------------------------

export function createActor(role, x, z, yaw = 0) {
  return {
    role, x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, crouch: false, grounded: true, height: ROLE[role].height,
    stamina: 1, sprinting: false, moving: false,
    jumped: false, landed: 0,           // set for the step in which it happened; landed = impact speed in m/s
    exhausted: false, restT: 0, coyoteT: 0, bufferT: 0, jumpHeld: false, wedgedT: 0,
  };
}

/**
 * Advances an actor by dt seconds. input = { mx (right), mz (forward), yaw, pitch, jump, crouch, sprint }, held state, not edges.
 * mods.speed scales walking speed (swing slow-down, final speed-up), mods.frozen ignores movement but keeps look + gravity.
 */
export function stepActor(world, a, input, dt, mods) {
  dt = clamp(dt || 0, 0, 0.5);
  if (Number.isFinite(input.yaw)) a.yaw = input.yaw;
  if (Number.isFinite(input.pitch)) a.pitch = clamp(input.pitch, -1.5, 1.5);
  a.jumped = false; a.landed = 0;
  const n = Math.ceil(dt / SUBSTEP - 1e-6), h = dt / n;
  const jump = !!input.jump && !mods?.frozen;
  if (jump && !a.jumpHeld) a.bufferT = JUMP_BUFFER;
  a.jumpHeld = jump;
  for (let i = 0; i < n; i++) substep(world, a, input, h, mods?.speed ?? 1, !!mods?.frozen);
  return a;
}

function substep(world, a, input, dt, speedMod, frozen) {
  const R = ROLE[a.role];

  // Stance: ducking is instant, standing up needs headroom.
  const wantCrouch = R.canCrouch && !!input.crouch && !frozen;
  if (wantCrouch) a.crouch = true;
  else if (a.crouch && !overlaps(world, a.x, a.y, a.z, R.radius, R.height)) a.crouch = false;
  a.height = a.crouch ? R.crouchHeight : R.height;

  // Wanted velocity in world space, diagonal input normalised.
  let mx = frozen ? 0 : clamp(input.mx || 0, -1, 1), mz = frozen ? 0 : clamp(input.mz || 0, -1, 1);
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  a.moving = len > 0.05;
  const canSprint = a.exhausted ? a.stamina >= STAMINA.minToSprint : a.stamina > 0;
  a.sprinting = !!input.sprint && a.moving && mz > -0.3 * len && !a.crouch && canSprint;
  if (a.sprinting) {
    a.stamina = Math.max(0, a.stamina - STAMINA.drain * dt);
    a.exhausted = a.stamina === 0;
    a.restT = 0;
  } else if ((a.restT += dt) >= STAMINA.regenDelay) a.stamina = Math.min(1, a.stamina + STAMINA.regen * dt);

  let speed = (a.sprinting ? R.sprint : a.crouch ? R.crouch : R.walk) * speedMod;
  if (a.y < 0.05 && floorAt(world.level, a.x, a.z) === FLOOR.WATER) speed *= WATER_SLOW;
  const sin = Math.sin(a.yaw), cos = Math.cos(a.yaw);
  const dvx = (mx * cos - mz * sin) * speed - a.vx, dvz = (-mx * sin - mz * cos) * speed - a.vz;
  const dv = Math.hypot(dvx, dvz), k = Math.min(1, (a.grounded ? ACCEL : AIR_ACCEL) * dt / (dv || 1));
  a.vx += dvx * k; a.vz += dvz * k;

  // Jump: buffered presses fire on touchdown, and shortly after walking off a ledge.
  a.coyoteT = a.grounded ? COYOTE : a.coyoteT - dt;
  if (a.bufferT > 0 && a.coyoteT > 0) {
    a.vy = R.jump; a.grounded = false; a.jumped = true;
    a.bufferT = a.coyoteT = 0;
  } else a.bufferT = Math.max(0, a.bufferT - dt);

  moveHorizontal(world, a, R.radius, dt);
  moveVertical(world, a, R.radius, dt);

  a.wedgedT = overlaps(world, a.x, a.y, a.z, R.radius - 0.02, a.height) ? a.wedgedT + dt : 0;
  if (a.wedgedT > WEDGED_AFTER) unwedge(world, a, R);
}

function moveHorizontal(world, a, r, dt) {
  const x0 = a.x, z0 = a.z;
  a.x = clamp(a.x + a.vx * dt, r, WORLD - r);
  a.z = clamp(a.z + a.vz * dt, r, WORLD - r);
  let budget = MAX_PUSH;
  // A few rounds of pushing out of the deepest contact settle corners exactly, without jitter.
  for (let iter = 0; iter < 4 && budget > 0; iter++) {
    let hit = null, depth = 1e-7;
    for (const s of gather(world, a.x, a.z, r)) {
      if (!inHeight(s, a.y, a.height)) continue;
      const pen = r - Math.sqrt(distSq(s, a.x, a.z));
      if (pen > depth) { hit = s; depth = pen; }
    }
    if (!hit) return;
    let nx = a.x - clamp(a.x, hit.x0, hit.x1), nz = a.z - clamp(a.z, hit.z0, hit.z1);
    const d = Math.hypot(nx, nz);
    if (d > 1e-9) { nx /= d; nz /= d; } else ({ nx, nz, depth } = exitFace(world, a, r, hit));
    const rise = hit.top - a.y, into = a.vx * nx + a.vz * nz;
    if (into < 0 && rise <= (a.grounded ? STEP_UP : AIR_STEP) && !overlaps(world, a.x, hit.top, a.z, r, a.height)) {
      land(a, hit.top);
      continue;
    }
    const push = Math.min(depth, budget);
    budget -= push;
    a.x += nx * push; a.z += nz * push;
    if (into < 0) { a.vx -= into * nx; a.vz -= into * nz; }
  }
  // Not settled: squeezed between two solids. Do not creep into gaps narrower than the body.
  if (overlaps(world, a.x, a.y, a.z, r - 0.002, a.height) && !overlaps(world, x0, a.y, z0, r - 0.002, a.height)) {
    a.x = x0; a.z = z0; a.vx = a.vz = 0;
  }
}

/** The centre is inside a box: leave through the nearest face that has room behind it. */
function exitFace(world, a, r, s) {
  const faces = [[-1, 0, a.x - s.x0], [1, 0, s.x1 - a.x], [0, -1, a.z - s.z0], [0, 1, s.z1 - a.z]]
    .map(([nx, nz, d]) => ({ nx, nz, depth: d + r })).sort((p, q) => p.depth - q.depth);
  return faces.find(f => {
    const x = a.x + f.nx * f.depth, z = a.z + f.nz * f.depth;
    return inMap(x, z, r) && !overlaps(world, x, a.y, z, r - 0.02, a.height);
  }) ?? faces[0];
}

function moveVertical(world, a, r, dt) {
  const y0 = a.y;
  if (!a.grounded || a.vy > 0) a.vy -= GRAVITY * dt;
  let y = a.y + a.vy * dt, floor = 0;
  for (const s of gather(world, a.x, a.z, r - EPS)) {
    if (s.top <= y0 + EPS) floor = Math.max(floor, s.top);                                        // something to stand on
    else if (a.vy > 0 && s.y0 >= y0 + a.height - EPS && y + a.height > s.y0) { y = s.y0 - a.height; a.vy = 0; }   // bumped the head
  }
  if (a.vy <= 0 && y <= floor + EPS) return land(a, floor);
  a.y = y;
  a.grounded = false;
}

function land(a, y) {
  if (!a.grounded) a.landed = Math.max(a.landed, -a.vy, 0.01);
  a.y = y; a.vy = 0; a.grounded = true;
}

/**
 * Last resort for an actor trapped in geometry (e.g. a door shut on it in a tight corner): the nearest free standing
 * point on the same side of the walls, or any free point if there is none.
 */
function unwedge(world, a, R) {
  a.wedgedT = 0;
  for (const sameSide of [true, false]) for (let d = 0.1; d < 4; d += 0.1) for (let i = 0; i < 16; i++) {
    const dx = Math.cos(i * Math.PI / 8), dz = Math.sin(i * Math.PI / 8), x = a.x + dx * d, z = a.z + dz * d;
    if (!inMap(x, z, R.radius)) continue;
    const y = [a.y, 0].find(v => !overlaps(world, x, v, z, R.radius, a.height));
    if (y === undefined || (sameSide && wallBetween(world, a, dx, dz, d))) continue;
    a.x = x; a.y = y; a.z = z; a.vx = a.vz = 0;
    return;
  }
}
function wallBetween(world, a, dx, dz, dist) {
  for (let d = 0; d <= dist; d += 0.1) {
    for (const s of gather(world, a.x + dx * d, a.z + dz * d, 0.05)) if (s.kind !== 'prop' && inHeight(s, a.y, a.height)) return true;
  }
  return false;
}
const inMap = (x, z, r) => x >= r - EPS && z >= r - EPS && x <= WORLD - r + EPS && z <= WORLD - r + EPS;

// ---- rays ----------------------------------------------------------------------------------------------------

/** Nearest solid along a normalised direction within maxDist, or null. Closed doors block unless opts.doors === false, boards always do. */
export function raycast(world, ox, oy, oz, dx, dy, dz, maxDist, opts) {
  const doors = opts?.doors !== false, stamp = ++world.stamp;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  let best = maxDist, solid = null;
  // Walk the 2D bucket grid along the ray (Amanatides-Woo).
  let bx = Math.floor(ox / BUCKET), bz = Math.floor(oz / BUCKET);
  const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
  let tx = dx ? ((bx + (sx > 0)) * BUCKET - ox) * ix : Infinity, tz = dz ? ((bz + (sz > 0)) * BUCKET - oz) * iz : Infinity;
  const stepX = Math.abs(BUCKET * ix), stepZ = Math.abs(BUCKET * iz);
  for (let t = 0; t <= best;) {
    if (bx >= 0 && bz >= 0 && bx < BUCKETS && bz < BUCKETS) {
      for (const s of world.hash[bx + bz * BUCKETS]) {
        if (s.seen === stamp) continue;
        s.seen = stamp;
        if (isGone(world, s, doors, true)) continue;
        const d = raySlab(s, ox, oy, oz, dx, dy, dz, ix, iy, iz);
        if (d < best) { best = d; solid = s; }
      }
    } else if ((bx < 0 && sx < 0) || (bz < 0 && sz < 0) || (bx >= BUCKETS && sx > 0) || (bz >= BUCKETS && sz > 0)) break;
    if (tx < tz) { t = tx; tx += stepX; bx += sx; } else { t = tz; tz += stepZ; bz += sz; }
  }
  return solid && { dist: best, solid };
}
function raySlab(s, ox, oy, oz, dx, dy, dz, ix, iy, iz) {
  let t0 = 0, t1 = Infinity;
  if (dx) { const a = (s.x0 - ox) * ix, b = (s.x1 - ox) * ix; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  else if (ox < s.x0 || ox > s.x1) return Infinity;
  if (dz) { const a = (s.z0 - oz) * iz, b = (s.z1 - oz) * iz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  else if (oz < s.z0 || oz > s.z1) return Infinity;
  if (dy) { const a = (s.y0 - oy) * iy, b = (s.y1 - oy) * iy; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  else if (oy < s.y0 || oy > s.y1) return Infinity;
  return t0 <= t1 ? t0 : Infinity;
}

/** True if nothing solid (walls, furniture, closed doors) lies between two points. */
export function lineOfSight(world, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz);
  return d < 1e-6 || !raycast(world, a.x, a.y, a.z, dx / d, dy / d, dz / d, d);
}

// ---- host-side movement validation -----------------------------------------------------------------------------

const TOLERANCE = 1.08;             // clocks and frame times differ a little
const BURST = 0.7;                  // seconds of running that can be banked while updates are held up in the network
const PROBE = 0.25;                 // grid of the detour search

/**
 * Would a legitimate client have been able to move from -> to ({x, y, z}) in dtMs (host time since the last call for this player)?
 * `credit` is the distance budget in metres: pass back what the previous call returned, undefined for a fresh player/epoch.
 * On { ok: false } keep the player at `from`. opts.doors === false ignores door leaves.
 */
export function checkMove(world, role, from, to, dtMs, credit, opts) {
  const R = ROLE[role], top = R.sprint * (role === 'seeker' ? FINAL_SPEEDUP : 1) * TOLERANCE, cap = top * BURST;
  const budget = (Number.isFinite(credit) ? clamp(credit, 0, cap) : cap) + top * clamp(dtMs || 0, 0, 3000) / 1000;
  const fail = { ok: false, credit: Math.min(cap, budget) };
  if (![to.x, to.y, to.z].every(Number.isFinite) || !inMap(to.x, to.z, R.radius - 0.02)) return fail;
  // Ledges nearby that may have served as stepping stones between two updates, and how high they lead.
  const ledges = [...gather(world, from.x, from.z, 1), ...gather(world, to.x, to.z, 1)].map(s => s.top).filter(y => y <= from.y + JUMP_REACH);
  const step = Math.max(from.y, ...ledges);
  if (to.y < -0.05 || to.y > step + JUMP_REACH + 0.1) return fail;
  const dist = Math.hypot(to.x - from.x, to.z - from.z);
  if (dist > budget) return fail;

  const r = R.radius * 0.6, doors = opts?.doors !== false;
  if (overlaps(world, to.x, to.y + 0.03, to.z, r, R.crouchHeight - 0.06, { doors })) return fail;
  // Heights a body may have had on the way: walking, at either end, on a window sill or table, at the top of a jump.
  const heights = [...new Set([from.y, to.y, 0, ...ledges, Math.min(from.y, to.y) + JUMP_REACH, step + JUMP_REACH - AIR_STEP])];
  const blockers = new Set(gather(world, from.x, from.z, r, doors).filter(s => inHeight(s, from.y + 0.03, R.crouchHeight - 0.06)));
  const passable = (x, z) => {
    const list = gather(world, x, z, r, doors);           // whatever already overlaps the start (a door shut on the player) is forgiven
    return heights.some(y => !list.some(s => !blockers.has(s) && inHeight(s, y + 0.03, R.crouchHeight - 0.06)));
  };
  if (!straight(from, to, dist, passable) && !detour(from, to, budget, passable)) return fail;
  return { ok: true, credit: Math.min(cap, budget - dist) };
}

function straight(a, b, dist, passable) {
  const n = Math.ceil(dist / 0.08);
  for (let i = 1; i < n; i++) if (!passable(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false;
  return true;
}

/** After lost updates the player may have rounded a corner: flood outwards on a coarse grid, no further than the budget. */
function detour(from, to, budget, passable) {
  const reach = Math.min(budget * 1.1 + PROBE, 12), n = Math.ceil(reach / PROBE), side = 2 * n + 1, mid = n + n * side;
  if (reach < 2 * PROBE) return false;
  const cost = new Float32Array(side * side).fill(Infinity);
  let frontier = [mid];
  cost[mid] = 0;
  const at = i => ({ x: from.x + (i % side - n) * PROBE, z: from.z + (Math.floor(i / side) - n) * PROBE });
  while (frontier.length) {
    const next = [];
    for (const i of frontier) {
      const p = at(i), d = Math.hypot(p.x - to.x, p.z - to.z);
      if (d <= PROBE * 1.5 && cost[i] + d <= reach && straight(p, to, d, passable)) return true;
      const cx = i % side, cz = Math.floor(i / side);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, z = cz + dz, j = x + z * side, c = cost[i] + PROBE * Math.hypot(dx, dz);
        if ((!dx && !dz) || x < 0 || z < 0 || x >= side || z >= side || c >= cost[j] - 1e-4) continue;
        const q = at(j);
        if (c + Math.hypot(q.x - to.x, q.z - to.z) > reach || !straight(p, q, PROBE * 1.42, passable) || !passable(q.x, q.z)) continue;
        cost[j] = c;
        next.push(j);
      }
    }
    frontier = next;
  }
  return false;
}
