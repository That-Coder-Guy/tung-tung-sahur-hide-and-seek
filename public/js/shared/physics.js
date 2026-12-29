// Character physics, ray casts and the host's movement validation. Pure and deterministic: runs in Node and browsers.
// Actors are upright cylinders; the world is a set of static boxes plus door leaves that collide while closed.
import {
  WORLD, CELL, GRID, ROLE, GRAVITY, STEP_UP, ACCEL, AIR_ACCEL, STAMINA, WATER_SLOW, FINAL_SPEEDUP, FLOOR, STOREY_H, SLAB_H, WALL_H, storeyAt, clamp,
} from './constants.js';
import { getOpenings } from './breakables.js';
import { Ruin } from './fracture.js';
import { rubbleOf } from './structure.js';

const EPS = 1e-4;
const SUBSTEP = 1 / 120;            // longest integration step, seconds
const AIR_STEP = 0.12;              // ledges this much above the feet are mounted in mid-air (what makes window vaults forgiving)
const COYOTE = 0.1, JUMP_BUFFER = 0.12;
const MAX_PUSH = 0.06;              // depenetration per substep: more than any walking speed, but a closing door shoves instead of teleporting
const WEDGED_AFTER = 0.3;           // seconds overlapping geometry before the actor is moved to the nearest free point
const SNAP = STEP_UP + 0.02;             // walking off anything lower than this keeps the feet on the ground
const SLIP = 1.2;                   // m/s, sideways off a beam
const BUCKET = 1, BUCKETS = Math.ceil(WORLD / BUCKET);
export const JUMP_REACH = ROLE.hider.jump ** 2 / (2 * GRAVITY) + AIR_STEP;    // highest ledge reachable from standing

// ---- world ---------------------------------------------------------------------------------------------------

/**
 * Collision world. `world.doors[i] === true` means door i is open (no collision), `world.boards[i] > 0` that opening i (see getOpenings)
 * is boarded up from the floor to the ceiling: change them freely. `world.ruin` (fracture.js) says what is left of walls, floors and things;
 * after every ruin.sync / hit / slamTo its Change must go through applyChange().
 * `world.rubble`: the pieces of floors that have come down, kind 'rubble', never higher than a step; bats, eyes and cheat checks pass them by.
 * Entries of the hash: { kind, door, brk, prop, board, x0 ... z1, top }; brk = id of the piece they belong to, or -1.
 */
export function makeWorld(level) {
  const openings = getOpenings(level), hash = Array.from({ length: BUCKETS * BUCKETS }, () => []), ruin = new Ruin(level), { pieces } = ruin;
  const world = { level, ruin, doors: level.doors.map(() => false), boards: new Uint8Array(openings.length), hash, stamp: 0, owned: pieces.map(() => []), rubble: [], frame: null };
  for (const o of openings) insert(world, { ...o.box, kind: 'boards', board: o.index });                    // first: rays hit them before the wall
  // what never breaks: fence and stairs; caps are the roofs nobody may stand on
  for (const s of level.solids) if (s.kind === 'fence' || s.kind === 'cap' || s.kind === 'stair') insert(world, s);
  raiseFrame(world);
  // everything else belongs to a piece; the top roof is only a picture
  for (const p of pieces) if (p.storey < level.storeys) setBoxes(world, p.id, intact(world, p));
  return world;
}
/** Posts and the beams along the walls: one box for a run of beam cells. They go one cell at a time, when `ruin.fallen` says so. */
function raiseFrame(world) {
  const { level, ruin: { pieces } } = world, frame = world.frame = { fallen: null, n: 0, parts: new Map() };             // cell -> its box; posts under 'p' + cell
  for (const { cx, cz, storey } of pieces.posts) frame.parts.set(`p${cx + cz * GRID + storey * GRID * GRID}`, insert(world, { kind: 'wall', x0: cx * CELL, x1: (cx + 1) * CELL, z0: cz * CELL, z1: (cz + 1) * CELL, y0: storey * STOREY_H, y1: storey * STOREY_H + WALL_H }));
  for (let k = 1; k < level.storeys; k++) for (let z = 0; z < GRID; z++) for (let x = 0; x < GRID; x++) {
    const x0 = x;
    while (x < GRID && pieces.beam[x + z * GRID + k * GRID * GRID]) x++;
    if (x > x0) layBeam(world, x0, x, z, k);
  }
}
function layBeam(world, x0, x1, z, k) {
  if (x1 <= x0) return;
  const it = insert(world, { kind: 'slab', x0: x0 * CELL, x1: x1 * CELL, z0: z * CELL, z1: (z + 1) * CELL, y0: k * STOREY_H - SLAB_H, y1: k * STOREY_H });
  for (let x = x0; x < x1; x++) world.frame.parts.set(x + z * GRID + k * GRID * GRID, it);
}
function remove(world, it) { eachBucket(it, list => { const i = list.indexOf(it); if (i >= 0) list.splice(i, 1); }, world); }
/** Takes out the beams and posts that have fallen since the last look; a ruin that has started afresh gets all of them back first. */
function fellFrame(world) {
  const { ruin: { fallen }, level, frame } = world;
  if (frame.fallen !== fallen) { if (frame.n) { for (const it of new Set(frame.parts.values())) remove(world, it); raiseFrame(world); } world.frame.fallen = fallen; }
  const { parts } = world.frame;
  for (; world.frame.n < fallen.length; world.frame.n++) {
    const { kind, storey: k, cx, cz } = fallen[world.frame.n], cell = cx + cz * GRID + k * GRID * GRID, key = kind === 'post' ? `p${cell}` : cell, it = parts.get(key);
    if (!it || k >= level.storeys) continue;
    remove(world, it); parts.delete(key);
    if (kind === 'beam') { layBeam(world, Math.round(it.x0 / CELL), cx, cz, k); layBeam(world, cx + 1, Math.round(it.x1 / CELL), cz, k); }
  }
}
/** The pieces of fallen floors, low enough to step on. Where they lie depends on what is left of the house now. */
function layRubble(world) {
  for (const it of world.rubble) remove(world, it);
  world.rubble = rubbleOf(world.ruin).filter(p => p.box).map(p => insert(world, { ...p.box, kind: 'rubble' }));
}
/** The boxes of a piece nobody has touched yet. A window is open. */
function intact({ level, ruin }, p) {
  if (p.kind === 'wall') return ruin.wallBoxes(p);
  if (p.kind === 'slab') return ruin.floorBoxes(p);
  if (p.kind === 'door') return [{ ...level.doors[p.door].box, door: p.door }];
  return p.kind === 'window' ? [] : [p.box];                                  // furniture, hedges, rails
}
/** Brings bodies and rays up to date with what Ruin.sync / hit / slamTo changed. */
export function applyChange(world, change) {
  const { ruin } = world;
  for (const id of change.touched) if (ruin.pieces[id].storey < world.level.storeys) setBoxes(world, id, ruin.boxes(id) ?? intact(world, ruin.pieces[id]));
  if (world.frame.fallen !== ruin.fallen || world.frame.n < ruin.fallen.length) fellFrame(world);
  if (world.rubble.length || ruin.snapped.some(Boolean)) layRubble(world);
  return change;
}
/** Adds a box to the hash. The fence and the caps on the roofs are endlessly tall, so no chain of furniture leads out of the map or onto a roof. */
function insert(world, { kind, x0, y0, z0, x1, y1, z1, prop = -1, door = -1, brk = -1, board = -1 }) {
  const it = { x0, y0, z0, x1, y1, z1, top: kind === 'fence' || kind === 'cap' ? Infinity : y1, seen: 0, brk, door, board, prop, kind };      // one shape for all: twice as fast
  if (it.brk >= 0) world.owned[it.brk].push(it);
  eachBucket(it, list => list.push(it), world);
  return it;
}
function eachBucket(it, fn, { hash }) {
  const [x0, x1] = [bucket(it.x0), bucket(it.x1)], [z0, z1] = [bucket(it.z0), bucket(it.z1)];
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) fn(hash[x + z * BUCKETS]);
}
/** What is left of a wounded piece: replaces its boxes for bodies and rays. */
export function setBoxes(world, piece, boxes) {
  const like = world.ruin.pieces[piece];
  for (const it of world.owned[piece]) remove(world, it);
  world.owned[piece] = [];
  for (const b of boxes) insert(world, { kind: like.kind, prop: like.prop ?? -1, door: -1, board: -1, brk: piece, ...b });
}
const isGone = (world, s, doors, boards) => (s.board >= 0 ? !boards || !world.boards[s.board]
  : s.door >= 0 && (!doors || world.doors[s.door]));
const bucket = v => clamp(Math.floor(v / BUCKET), 0, BUCKETS - 1);

export const cellOf = (x, y, z) => clamp(Math.floor(x / CELL), 0, GRID - 1) + clamp(Math.floor(z / CELL), 0, GRID - 1) * GRID + storeyAt(y) * GRID * GRID;
export const floorAt = (level, x, z, y = 0) => level.floor[cellOf(x, y, z)];
export const roomAt = (level, x, y, z) => level.roomId[cellOf(x, y, z)] ?? -1;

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
export function floorUnder(world, x, y, z, radius, test) {
  return gather(world, x, z, radius, false).reduce((h, s) => (s.top <= y + EPS && s.top > h && (!test || test(s)) ? s.top : h), 0);
}

// ---- actor ---------------------------------------------------------------------------------------------------

export function createActor(role, x, z, yaw = 0) {
  return {
    role, x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, crouch: false, grounded: true, height: ROLE[role].height,
    stamina: 1, sprinting: false, moving: false,
    jumped: false, landed: 0,           // set for the step in which it happened; landed = impact speed in m/s
    exhausted: false, restT: 0, coyoteT: 0, bufferT: 0, jumpHeld: false, wedgedT: 0, landT: 9,
  };
}

/**
 * Advances an actor by dt seconds. input = { mx (right), mz (forward), yaw, pitch, jump, crouch, sprint }, held state, not edges.
 * mods.speed scales walking speed (swing slow-down, final speed-up), mods.frozen ignores movement but keeps look + gravity,
 * mods.jumpRest = ms after a landing before the next jump.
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
  for (let i = 0; i < n; i++) substep(world, a, input, h, mods?.speed ?? 1, !!mods?.frozen, (mods?.jumpRest ?? 0) / 1000);
  return a;
}

function substep(world, a, input, dt, speedMod, frozen, rest) {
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
  const wx = mx * cos - mz * sin, wz = -mx * sin - mz * cos, dvx = wx * speed - a.vx, dvz = wz * speed - a.vz;
  const dv = Math.hypot(dvx, dvz), k = Math.min(1, (a.grounded ? ACCEL : AIR_ACCEL) * dt / (dv || 1));
  a.vx += dvx * k; a.vz += dvz * k;

  // Jump: buffered presses fire on touchdown, and shortly after walking off a ledge.
  a.coyoteT = a.grounded ? COYOTE : a.coyoteT - dt;
  a.landT = (a.landT ?? 9) + dt;
  if (a.bufferT > 0 && a.coyoteT > 0 && a.landT >= rest) {
    a.vy = R.jump; a.grounded = false; a.jumped = true;
    a.bufferT = a.coyoteT = 0;
  } else a.bufferT = Math.max(0, a.bufferT - dt);

  if (a.grounded && a.y > 1 && !a.moving && !frozen && a.vx * a.vx + a.vz * a.vz < 0.01) slipOff(world, a, R.radius, dt);
  moveHorizontal(world, a, R.radius, dt, wx, wz);
  moveVertical(world, a, R.radius, dt);

  a.wedgedT = overlaps(world, a.x, a.y, a.z, R.radius - 0.02, a.height) ? a.wedgedT + dt : 0;
  if (a.wedgedT > WEDGED_AFTER) unwedge(world, a, R);
}

/**
 * Beams never break. Who stands still at a hole and hangs on with nothing but the rim of his body on a beam slides off it, and where the
 * floor under his centre has gone also off the edge of the floor that is left: otherwise a floor beaten to pieces, or a bay that comes down,
 * would not let him fall. Walking along a beam, or standing with the centre over it, is safe.
 */
function slipOff(world, a, r, dt) {
  const { ruin } = world, unit = Math.floor(a.x * 4) + Math.floor(a.z * 4) * 2 * GRID + Math.round(a.y / STOREY_H) * 4 * GRID * GRID, hole = ruin.floor0[unit] > 0 && !ruin.floor[unit];
  let nx = 0, nz = 0;
  for (const s of gather(world, a.x, a.z, r - EPS)) {
    if (s.top > a.y + EPS || s.top < a.y - (s.kind === 'stair' ? SNAP : EPS)) continue;            // beside him, or below
    if (s.kind !== 'slab' || (s.brk >= 0 && !hole)) return;
    const dx = a.x - clamp(a.x, s.x0, s.x1), dz = a.z - clamp(a.z, s.z0, s.z1), d = Math.hypot(dx, dz);
    if (d < 1e-6) return;
    nx += dx / d; nz += dz / d;
  }
  const d = Math.hypot(nx, nz);
  if (d > 0.1) { a.x += nx / d * SLIP * dt; a.z += nz / d * SLIP * dt; }
}

function moveHorizontal(world, a, r, dt, wx, wz) {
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
    const into = a.vx * nx + a.vz * nz, step = into < 0 || hit.kind === 'rubble' ? stepOnto(world, a, r, hit) : -1;
    if (step >= 0) { land(a, step); continue; }
    const push = Math.min(depth, budget);
    budget -= push;
    a.x += nx * push; a.z += nz * push;
    if (into < 0 && hit.board >= 0 && a.role === 'seeker') holdAt(a, hit, nx, nz, wx, wz, x0, z0);
    if (into < 0) { a.vx -= into * nx; a.vz -= into * nz; }
  }
  // Not settled: squeezed between two solids. Do not creep into gaps narrower than the body.
  if (overlaps(world, a.x, a.y, a.z, r - 0.002, a.height) && !overlaps(world, x0, a.y, z0, r - 0.002, a.height)) {
    a.x = x0; a.z = z0; a.vx = a.vz = 0;
  }
}

/**
 * Tung Tung pressing on boards, more or less straight, does not slide off along them, only towards their middle: otherwise his second
 * blow would land on the wall beside the door. (wx, wz) = where he wants to go.
 */
function holdAt(a, s, nx, nz, wx, wz, x0, z0) {
  const along = s.x1 - s.x0 > s.z1 - s.z0, off = along ? x0 - (s.x0 + s.x1) / 2 : z0 - (s.z0 + s.z1) / 2, half = (along ? s.x1 - s.x0 : s.z1 - s.z0) / 2;
  if (Math.abs(off) >= half || Math.abs(wx * nz - wz * nx) > -(wx * nx + wz * nz) || (along ? a.vx : a.vz) * off < 0) return;
  if (along) { a.x = x0; a.vx = 0; } else { a.z = z0; a.vz = 0; }
}

/** The height on which he stands when he steps onto `hit` (and onto what lies beside it, a stub of wall next to the rubble); -1 if that is too high or there is no room. */
function stepOnto(world, a, r, hit) {
  const most = a.y + (a.grounded ? STEP_UP : AIR_STEP) + EPS;
  for (let y = hit.top, n = 0; y <= most && n < 4; n++) { const s = overlaps(world, a.x, y, a.z, r, a.height); if (!s) return y; if (s.top <= y) return -1; y = s.top; }
  return -1;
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
  if (a.vy <= 0 && (y <= floor + EPS || (a.grounded && y0 - floor <= SNAP))) return land(a, floor);
  a.y = y;
  a.grounded = false;
}

function land(a, y) {
  if (!a.grounded) { a.landed = Math.max(a.landed, -a.vy, 0.01); a.landT = 0; }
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
    const y = [a.y, floorUnder(world, x, a.y, z, R.radius), STOREY_H * storeyAt(a.y), 0].find(v => !overlaps(world, x, v, z, R.radius, a.height));
    if (y === undefined || (sameSide && wallBetween(world, a.x, a.z, x, z, a.y))) continue;
    a.x = x; a.y = y; a.z = z; a.vx = a.vz = 0;
    return;
  }
}
/** Is there a wall (anything but furniture, treads and floors) between two points at a height somebody stands at? */
export function wallBetween(world, x0, z0, x1, z1, y) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.1);
  for (let i = 0; i <= n; i++) {
    for (const s of gather(world, x0 + (x1 - x0) * i / (n || 1), z0 + (z1 - z0) * i / (n || 1), 0.05, false)) if (s.kind !== 'prop' && s.kind !== 'stair' && s.kind !== 'slab' && inHeight(s, y + 0.3, 0.5)) return true;
  }
  return false;
}
const inMap = (x, z, r) => x >= r - EPS && z >= r - EPS && x <= WORLD - r + EPS && z <= WORLD - r + EPS;

// ---- doors that give way ------------------------------------------------------------------------------------------

const SHOVE = 0.9;                  // metres before him at which a leaf flies open: at a sprint it is out of the way in time
/**
 * Tung Tung runs through shut doors: opens every one without boards that his body meets within 0.9 m along (dirX, dirZ), or touches already, whichever way
 * he goes. `reach`: how far he has come or is about to get beyond that. Returns the ids. Call it before stepActor; the host does so before it checks his step.
 */
export function shoveDoors(world, { x, y, z, role = 'seeker' }, dirX, dirZ, reach = 0) {
  const out = [], r = ROLE[role].radius, d = Math.hypot(dirX, dirZ), dx = d > 1e-6 ? dirX / d : 0, dz = d > 1e-6 ? dirZ / d : 0, far = d > 1e-6 ? SHOVE + reach : 0;
  for (const o of getOpenings(world.level)) {
    if (o.door < 0 || world.doors[o.door] || world.boards[o.index] || Math.abs(o.y - y) > 1.6) continue;
    const { box } = world.level.doors[o.door], x0 = box.x0 - r - 0.03, x1 = box.x1 + r + 0.03, z0 = box.z0 - r - 0.03, z1 = box.z1 + r + 0.03;
    if (x < x0 - far || x > x1 + far || z < z0 - far || z > z1 + far) continue;
    let t0 = 0, t1 = far;
    for (const [p, v, lo, hi] of [[x, dx, x0, x1], [z, dz, z0, z1]]) { if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) t1 = -1; } else { const a = (lo - p) / v, b = (hi - p) / v; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); } }
    if (t0 <= t1) { world.doors[o.door] = true; out.push(o.door); }
  }
  return out;
}

// ---- rays ----------------------------------------------------------------------------------------------------

/**
 * Nearest solid along a normalised direction within maxDist, or null. Closed doors block unless opts.doors === false, boards always do.
 * opts.skip: a kind of solid to look through, e.g. 'rail' (eyes and cameras see between the bars, a bat does not pass).
 */
export function raycast(world, ox, oy, oz, dx, dy, dz, maxDist, opts) {
  const doors = opts?.doors !== false, skip = opts?.skip, stamp = ++world.stamp;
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
        if (s.kind === 'cap' || s.kind === 'rubble' || s.kind === skip || isGone(world, s, doors, true)) continue;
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

const SEE = { skip: 'rail' };
/** True if nothing solid (walls, floors, furniture, closed doors) lies between two points. One sees between the bars of a rail. */
export function lineOfSight(world, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz);
  return d < 1e-6 || !raycast(world, a.x, a.y, a.z, dx / d, dy / d, dz / d, d, SEE);
}

// ---- host-side movement validation -----------------------------------------------------------------------------

const TOLERANCE = 1.08;             // clocks and frame times differ a little
const BURST = 0.7;                  // seconds of running that can be banked while updates are held up in the network
const PROBE = 0.25;                 // grid of the detour search
export const DETOUR_MS = 500;       // it costs up to a hundred times as much as a plain check: one per player in this time

/**
 * Would a legitimate client have been able to move from -> to ({x, y, z}) in dtMs (host time since the last call for this player)?
 * `credit` is the distance budget in metres: pass back what the previous call returned, undefined for a fresh player/epoch.
 * On { ok: false } keep the player at `from`. opts.doors === false ignores door leaves. opts.speed: the slow-down he is under, 1 = none.
 * The host passes opts.guard, an object it keeps per player, and opts.now, its time in ms: then ways round corners are searched for at most
 * once per DETOUR_MS (several calls at the same `now` count as one), and moves that would need another search are refused.
 */
export function checkMove(world, role, from, to, dtMs, credit, opts) {
  const R = ROLE[role], top = R.sprint * (role === 'seeker' ? FINAL_SPEEDUP : 1) * TOLERANCE * (opts?.speed ?? 1), cap = top * BURST;
  const budget = (Number.isFinite(credit) ? clamp(credit, 0, cap) : cap) + top * clamp(dtMs || 0, 0, 3000) / 1000;
  const fail = { ok: false, credit: Math.min(cap, budget) };
  if (![to.x, to.y, to.z].every(Number.isFinite) || !inMap(to.x, to.z, R.radius - 0.02) || to.y < -0.05) return fail;
  const dist = Math.hypot(to.x - from.x, to.z - from.z);
  if (dist > budget) return fail;

  const r = R.radius * 0.6, h = R.crouchHeight - 0.06, doors = opts?.doors !== false;
  // whatever already overlaps the start (a door shut on the player) is forgiven
  const blockers = new Set(gather(world, from.x, from.z, r, doors).filter(s => s.kind !== 'slab' && s.kind !== 'cap' && inHeight(s, from.y + 0.03, h)));
  const columns = new Map();
  /** The gaps in the column at (x, z) that feet can be in: [[lowest, highest], ...] from the ground up. */
  const gaps = (x, z) => {
    const key = Math.round(x * 200) * 8192 + Math.round(z * 200), known = columns.get(key);
    if (known) return known;
    const out = [];
    columns.set(key, out);
    let lo = 0;
    for (const s of gather(world, x, z, r, doors).filter(s => s.kind !== 'rubble' && !blockers.has(s)).sort((a, b) => a.y0 - b.y0)) {
      if (s.y0 - h > lo - 0.06) out.push([lo, Math.max(lo, s.y0 - h)]);
      lo = Math.max(lo, s.top);
    }
    if (lo < Infinity) out.push([lo, Infinity]);
    return out;
  };
  // Heights that can be reached, carried along the way: a body falls to the bottom of its gap and jumps JUMP_REACH from there; a mere
  // step sideways takes it into every gap it is level with. That is all there is to stairs, ledges, holes in the floor and vaults.
  const enter = (reach, x, z) => {
    const out = [];
    for (const [lo, hi] of gaps(x, z)) {
      const peak = Math.max(-1, ...reach.filter(([a, b]) => a <= hi + 0.05 && b >= lo - 0.05).map(([, b]) => b));
      if (peak >= lo - 0.05) out.push([lo, Math.min(hi, Math.max(peak, lo + JUMP_REACH))]);
    }
    return out;
  };
  const line = (reach, a, b, dist) => {
    const n = Math.max(1, Math.ceil(dist / 0.13));
    for (let i = 1; i <= n && reach.length; i++) reach = enter(reach, a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n);
    return reach;
  };
  const start = gaps(from.x, from.z).filter(([lo, hi]) => from.y >= lo - 0.1 && from.y <= hi + 0.1).map(([lo, hi]) => [lo, Math.min(hi, from.y + JUMP_REACH)]), arrives = reach => reach.some(([lo, hi]) => to.y >= lo - 0.08 && to.y <= hi + 0.1);
  if (!arrives(line(start, from, to, dist))) {
    const guard = opts?.guard, now = opts?.now;
    if (!arrives(gaps(to.x, to.z))) return fail;                                             // inside something, whichever way he came
    if (guard && now !== guard.detourAt && now - guard.detourAt < DETOUR_MS) return fail;
    if (guard) guard.detourAt = now;
    if (!detour(from, to, budget, start, line, arrives)) return fail;
  }
  return { ok: true, credit: Math.min(cap, budget - dist) };
}

/** After lost updates the player may have rounded a corner: flood outwards on a coarse grid, no further than the budget. */
function detour(from, to, budget, start, line, arrives) {
  const reach = Math.min(budget * 1.1 + PROBE, 12), n = Math.ceil(reach / PROBE), side = 2 * n + 1, mid = n + n * side;
  if (reach < 2 * PROBE) return false;
  const cost = new Float32Array(side * side * 3).fill(Infinity);          // one layer per storey: the way may lead over itself
  let frontier = [[mid, start]];
  const at = i => ({ x: from.x + (i % side - n) * PROBE, z: from.z + (Math.floor(i / side) - n) * PROBE });
  cost.fill(0, mid, mid + 1);
  while (frontier.length) {
    const next = [];
    for (const [i, gap, c0 = 0] of frontier) {
      const p = at(i), d = Math.hypot(p.x - to.x, p.z - to.z), cx = i % side, cz = Math.floor(i / side);
      if (d <= PROBE * 1.5 && c0 + d <= reach && arrives(line(gap, p, to, d))) return true;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, z = cz + dz, j = x + z * side, c = c0 + PROBE * Math.hypot(dx, dz);
        if ((!dx && !dz) || x < 0 || z < 0 || x >= side || z >= side) continue;
        const q = at(j);
        if (c + Math.hypot(q.x - to.x, q.z - to.z) > reach || q.x < 0.1 || q.z < 0.1 || q.x > WORLD - 0.1 || q.z > WORLD - 0.1) continue;
        const layers = [0, 1, 2].filter(k => c < cost[j + k * side * side] - 1e-4);
        if (!layers.length) continue;
        const there = line(gap, p, q, PROBE * Math.hypot(dx, dz)).filter(([lo]) => layers.includes(storeyAt(lo)));
        for (const g of there) { cost[j + storeyAt(g[0]) * side * side] = c; next.push([j, [g], c]); }
      }
    }
    frontier = next;
  }
  return false;
}
