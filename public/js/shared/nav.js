// Path finding for bots. Works on a lattice twice as fine as the level grid (0.25 m), so 1 m gaps and door openings have a
// centre line to walk on. Doors count as passable: whoever follows a path opens them.
// Every function takes a Level (the untouched map) or a World (the map with the holes that were smashed into it so far).
// Boarded-up openings are walls, unless opts.boards says what getting through one costs (metres per hit it still takes).
import { WORLD, STEP_UP, FLOOR, STRUCT, DAMAGE, CELL, GRID, ROLE, clamp } from './constants.js';
import { makeWorld, overlaps, floorAt } from './physics.js';
import { getBreakables, getOpenings } from './breakables.js';

const H = 0.25, N = Math.round(WORLD / H) + 1;       // lattice pitch and points per side
const CLEARANCE = 0.325;                             // a hair more than the widest actor
const WATER_COST = 2, WALL_COST = 1.25, VAULT_COST = 3.5;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
  .map(([x, z]) => ({ step: x + z * N, a: x, b: z * N, diag: x && z, len: H * Math.hypot(x, z) }));
const px = i => (i % N) * H, pz = i => Math.floor(i / N) * H;

const cache = new WeakMap();
function getNav(place) {
  let nav = cache.get(place);
  if (!nav) {
    if (place.level) {
      const base = getNav(place.level);
      nav = { ...base, world: place, free: base.free.slice(), cost: base.cost.slice(), damage: new Uint8Array(place.damage.length), gone: new Uint8Array(GRID * GRID), boards: new Uint8Array(place.boards.length), nailed: new Uint8Array(N * N), areas: null, openAreas: null };
    } else nav = buildNav(place);
    cache.set(place, nav);
  }
  const { damage, boards } = nav.world;
  if (nav.damage.some((d, i) => d !== damage[i])) applyDamage(nav);
  if (nav.boards.some((b, i) => b !== boards[i])) applyBoards(nav);
  return nav;
}

const fits = (world, i) => !overlaps(world, px(i), STEP_UP, pz(i), CLEARANCE, ROLE.seeker.height - STEP_UP, { doors: false, boards: false });
function costOf(nav, i) {
  if (floorAt(nav.level, px(i), pz(i)) === FLOOR.WATER) return WATER_COST;
  return DIRS.some(d => !nav.free[i + d.step]) ? WALL_COST : 1;               // people do not scrape along walls
}

/** Brings the lattice up to date around every piece that broke (or was restored) since the last look. */
function applyDamage(nav) {
  const { damage } = nav.world;
  for (const piece of getBreakables(nav.level)) {
    const was = nav.damage[piece.id] === DAMAGE.BROKEN, is = damage[piece.id] === DAMAGE.BROKEN;
    nav.damage[piece.id] = damage[piece.id];
    if (was === is || !piece.boxes.length) continue;
    for (const c of piece.cells) nav.gone[c] = piece.kind !== 'prop' && is ? 1 : 0;
    const { box } = piece, around = (reach, fn) => {
      const lo = v => clamp(Math.ceil((v - reach) / H), 1, N - 2), hi = v => clamp(Math.floor((v + reach) / H), 1, N - 2);
      for (let z = lo(box.z0); z <= hi(box.z1); z++) for (let x = lo(box.x0); x <= hi(box.x1); x++) fn(x + z * N);
    };
    around(CLEARANCE, i => { nav.free[i] = fits(nav.world, i) ? 1 : 0; });
    around(CLEARANCE + H, i => { nav.cost[i] = nav.free[i] ? costOf(nav, i) : 1; });
  }
  nav.areas = nav.openAreas = null;
}

/** Marks the lattice points at which a body would stick in boards: nailed[point] = opening index + 1. */
function applyBoards(nav) {
  nav.boards.set(nav.world.boards);
  nav.nailed.fill(0);
  for (const { index, box } of getOpenings(nav.level)) {
    if (!nav.boards[index]) continue;
    const lo = v => Math.ceil((v - CLEARANCE) / H), hi = v => Math.floor((v + CLEARANCE) / H);
    for (let z = lo(box.z0); z <= hi(box.z1); z++) for (let x = lo(box.x0); x <= hi(box.x1); x++) nav.nailed[x + z * N] = index + 1;
  }
  nav.areas = null;
}

function buildNav(level) {
  const world = makeWorld(level), free = new Uint8Array(N * N), cost = new Float32Array(N * N).fill(1);
  const nav = { level, world, free, cost, vaults: new Map(), areas: null, openAreas: null, damage: new Uint8Array(world.damage.length), gone: new Uint8Array(GRID * GRID), boards: new Uint8Array(world.boards.length), nailed: new Uint8Array(N * N) };
  for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) free[x + z * N] = fits(world, x + z * N) ? 1 : 0;
  for (let i = 0; i < N * N; i++) if (free[i]) cost[i] = costOf(nav, i);

  // Window crossings, usable by hiders only: lattice index -> [index on the other side, ...]. A smashed window needs no
  // special care: walking through the hole is cheaper than the vault. `via` lies in the window: is it boarded up?
  for (const w of level.windows) {
    const alongX = w.axis === 'x', [ax, az] = alongX ? [H, 0] : [0, H], half = Math.floor((w.w / 2 - 0.3) / H);
    for (let k = -half; k <= half; k++) {
      const at = d => snap(w.x + ax * k + (alongX ? 0 : d), w.z + az * k + (alongX ? d : 0));
      if (![0.75, 1, -0.75, -1].every(d => free[at(d)])) continue;
      for (const s of [0.75, -0.75]) nav.vaults.set(at(s), [...(nav.vaults.get(at(s)) ?? []), { to: at(-s), via: at(0) }]);
    }
  }

  return nav;
}

/** Connected areas: { of: area id per lattice point, main: id of the largest, members: its points }. Boards divide them unless `open`. */
function areasOf(nav, open) {
  const key = open ? 'openAreas' : 'areas';
  if (nav[key]) return nav[key];
  const free = open ? nav.free : nav.free.map((f, i) => (nav.nailed[i] ? 0 : f)), of = new Int16Array(N * N).fill(-1), sizes = [], members = [];
  for (let i = 0; i < N * N; i++) {
    if (!free[i] || of[i] >= 0) continue;
    const id = sizes.length, stack = [i];
    let n = 0;
    of[i] = id;
    while (stack.length) {
      const j = stack.pop();
      n++;
      for (let k = 0; k < 4; k++) { const m = j + DIRS[k].step; if (free[m] && of[m] < 0) { of[m] = id; stack.push(m); } }
    }
    sizes.push(n);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  for (let i = 0; i < N * N; i++) if (of[i] === main) members.push(i);
  return nav[key] = { of, main, members };
}
const snap = (x, z) => Math.round(x / H) + Math.round(z / H) * N;

/** Closest standable lattice point, or -1. Points on the other side of a wall only count if `anySide`. */
function attach(nav, x, z, reach = 1.6, anySide = false) {
  let best = -1, bestD = reach;
  const n = Math.ceil(reach / H), cx = Math.round(x / H), cz = Math.round(z / H);
  for (let dz = -n; dz <= n; dz++) for (let dx = -n; dx <= n; dx++) {
    const ix = cx + dx, iz = cz + dz, i = ix + iz * N, d = Math.hypot(ix * H - x, iz * H - z);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N || !nav.free[i] || nav.nailed[i] || d >= bestD || (!anySide && walled(nav, x, z, ix * H, iz * H))) continue;
    best = i; bestD = d;
  }
  return best;
}
function walled({ level, gone }, x0, z0, x1, z1) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.12);
  for (let i = 1; i < n; i++) {
    const cx = Math.floor((x0 + (x1 - x0) * i / n) / CELL), cz = Math.floor((z0 + (z1 - z0) * i / n) / CELL);
    const s = gone[cx + cz * GRID] ? STRUCT.OPEN : level.struct[cx + cz * GRID];
    if (s === STRUCT.WALL || s === STRUCT.WINDOW || s === STRUCT.FENCE || s === STRUCT.HEDGE) return true;
  }
  return false;
}

// ---- search ----------------------------------------------------------------------------------------------------
// One set of scratch arrays, shared by all searches (everything here is synchronous). `mark` tells stale entries apart.

const g = new Float32Array(N * N), from = new Int32Array(N * N), mark = new Int32Array(N * N);
let run = 0;
const heapKey = [], heapVal = [];
function push(key, val) {
  let i = heapKey.length;
  while (i) {
    const p = (i - 1) >> 1;
    if (heapKey[p] <= key) break;
    heapKey[i] = heapKey[p]; heapVal[i] = heapVal[p]; i = p;
  }
  heapKey[i] = key; heapVal[i] = val;
}
function pop() {
  const top = heapVal[0], key = heapKey.pop(), val = heapVal.pop(), n = heapKey.length;
  if (n) {
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && heapKey[c + 1] < heapKey[c]) c++;
      if (heapKey[c] >= key) break;
      heapKey[i] = heapKey[c]; heapVal[i] = heapVal[c]; i = c;
    }
    heapKey[i] = key; heapVal[i] = val;
  }
  return top;
}

/** A* to `goal`, or Dijkstra over everything within `limit` metres when goal is -1. Fills g/from; true if the goal was reached. */
function search(nav, start, goal, { windows = false, avoid, boards = Infinity, limit = Infinity } = {}) {
  const { free, cost, vaults, nailed } = nav, gx = goal % N, gz = Math.floor(goal / N);
  const toll = (i, j) => (nailed[j] && nailed[j] !== nailed[i] ? boards * nav.boards[nailed[j] - 1] : 0);
  const h = i => {
    if (goal < 0) return 0;
    const dx = Math.abs(i % N - gx), dz = Math.abs(Math.floor(i / N) - gz);
    return H * (Math.max(dx, dz) + 0.4142 * Math.min(dx, dz));
  };
  const danger = i => {
    let extra = 0;
    const x = px(i), z = pz(i);
    for (const a of avoid) {
      if (Math.abs(x - a.x) >= a.r || Math.abs(z - a.z) >= a.r) continue;
      extra += a.cost * Math.max(0, 1 - Math.hypot(x - a.x, z - a.z) / a.r);
    }
    return extra;
  };
  run++;
  heapKey.length = heapVal.length = 0;
  g[start] = 0; from[start] = -1; mark[start] = run;
  push(h(start), start);
  const relax = (i, j, len) => {
    const c = g[i] + len;
    if (c > limit || c === Infinity || (mark[j] === run && g[j] <= c + 1e-5)) return;
    mark[j] = run; g[j] = c; from[j] = i;
    push(c + h(j), j);
  };
  while (heapKey.length) {
    const key = heapKey[0], i = pop();
    if (i === goal) return true;
    if (key > g[i] + h(i) + 1e-4) continue;                       // superseded entry
    for (const d of DIRS) {
      const j = i + d.step;
      if (!free[j] || (d.diag && !(free[i + d.a] && free[i + d.b]))) continue;
      relax(i, j, d.len * (cost[j] + (avoid ? danger(j) : 0)) + (nailed[j] ? toll(i, j) : 0));
    }
    if (windows) for (const { to, via } of vaults.get(i) ?? []) relax(i, to, VAULT_COST + toll(i, via));
  }
  return false;
}

/** Can a body walk the straight line a -> b on the ground (doors open)? Not through boards, unless `boards` is false. */
export function clearLine(place, a, b, boards = true) {
  const nav = getNav(place), d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 0.12);
  for (let i = 1; i <= n; i++) {
    if (overlaps(nav.world, a.x + (b.x - a.x) * i / n, 0, a.z + (b.z - a.z) * i / n, ROLE.seeker.radius, ROLE.seeker.height, { doors: false, boards })) return false;
  }
  return true;
}
const wet = (level, a, b) => {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
  for (let i = 0; i <= n; i++) if (floorAt(level, a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n) === FLOOR.WATER) return true;
  return false;
};

/**
 * Shortest walk as way points after `a` up to `b` (or the closest standable point beside it); null if unreachable.
 * opts.windows: may vault windows; the way point after the window carries vault: true (jump on the way to it).
 * opts.boards: metres per hit that boards on the way cost; without it they are walls.
 * opts.avoid: [{ x, z, r, cost }] discs to keep away from. The walking cost in metres is on the array as `cost`.
 */
export function findPath(place, a, b, opts = {}) {
  const nav = getNav(place), { level } = nav, s = attach(nav, a.x, a.z);
  let e = attach(nav, b.x, b.z);
  if (e < 0) e = attach(nav, b.x, b.z, 3, true);            // a point inside a wall or behind furniture: whatever is closest
  if (s < 0 || e < 0 || !search(nav, s, e, opts)) return null;
  const nodes = [];
  for (let i = e; i >= 0; i = from[i]) {
    const p = { x: px(i), z: pz(i), nailed: nav.nailed[i] > 0 }, prev = from[i];
    if (prev >= 0 && Math.abs(px(prev) - p.x) + Math.abs(pz(prev) - p.z) > 1) p.vault = true;
    nodes.push(p);
  }
  nodes.reverse();

  // Pull the string: from each corner go straight to the farthest node in view (short hops near an avoided disc).
  const path = [], longest = opts.avoid ? 12 : Infinity;
  let here = { x: a.x, z: a.z }, i = 0;
  if (!clearLine(place, here, nodes[0])) path.push(here = nodes[0]);
  while (i < nodes.length - 1) {
    let next = i + 1;
    if (!nodes[next].vault) {
      const dry = !wet(level, here, nodes[next]);
      const nailed = nodes.findIndex((p, k) => k >= i && p.nailed);        // where the path goes through boards, the line may
      for (let k = next + 1, last = Math.min(nodes.length - 1, i + longest), jump = 1; k <= last && !nodes[k].vault;) {
        let legal = clearLine(place, here, nodes[k], nailed < 0 || nailed > k) && !(dry && wet(level, here, nodes[k]));
        for (let m = next + 1; legal && m < k; m++) legal = !nodes[m].vault;
        if (legal) { next = k; jump *= 2; } else if (jump === 1) break; else jump = 1;
        k = Math.min(next + jump, Math.max(last, next + 1));
      }
    }
    path.push(here = nodes[next]);
    i = next;
  }
  if (Math.hypot(b.x - here.x, b.z - here.z) > 0.02 && clearLine(place, here, b)) {
    if (path.length && !path.at(-1).vault && clearLine(place, path.at(-2) ?? a, b)) path.pop();
    path.push({ x: b.x, z: b.z });
  }
  if (!path.length) path.push({ x: here.x, z: here.z });
  path.cost = g[e];
  return path;
}

/** Walking distances from (x, z) to everywhere within `limit` metres; read it with fieldAt. */
export function distanceField(place, x, z, opts) {
  const nav = getNav(place), out = new Float32Array(N * N).fill(Infinity), s = attach(nav, x, z);
  if (s < 0) return out;
  search(nav, s, -1, opts);
  for (let i = 0; i < out.length; i++) if (mark[i] === run) out[i] = g[i];
  return out;
}
export const fieldAt = (field, x, z) => field[snap(x, z)];

/** A random standable point connected to `near` (default: the main area), at most `radius` metres from it. opts.boards: see findPath. */
export function randomReachable(place, rnd, near, radius = Infinity, { boards } = {}) {
  const nav = getNav(place), { of, main, members } = areasOf(nav, !!boards);
  const s = near ? attach(nav, near.x, near.z) : -1, area = s < 0 ? main : of[s];
  if (near && radius < WORLD) {
    for (let k = 0; k < 60; k++) {
      const x = near.x + (rnd() * 2 - 1) * radius, z = near.z + (rnd() * 2 - 1) * radius, i = snap(x, z);
      if (x > 0 && z > 0 && x < WORLD && z < WORLD && of[i] === area && Math.hypot(px(i) - near.x, pz(i) - near.z) <= radius) return { x: px(i), z: pz(i) };
    }
    return s < 0 ? { x: near.x, z: near.z } : { x: px(s), z: pz(s) };
  }
  const list = area === main ? members : [...of.keys()].filter(i => of[i] === area);
  const i = list[Math.floor(rnd() * list.length)];
  return { x: px(i), z: pz(i) };
}

/** Is there a walk (doors open, no windows) between two points? */
export function connected(place, a, b, { boards } = {}) {
  const nav = getNav(place), { of } = areasOf(nav, !!boards), s = attach(nav, a.x, a.z), e = attach(nav, b.x, b.z);
  return s >= 0 && e >= 0 && of[s] === of[e];
}
