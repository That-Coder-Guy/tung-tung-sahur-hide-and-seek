// Path finding for bots, over all storeys. Works on a lattice twice as fine as the level grid (0.25 m), one layer per storey; a flight of
// stairs belongs to the layer it starts from, and every lattice point knows the height a body stands at there. Doors count as passable.
// Between layers, and through windows, there are `links`: stairs (both ways), drops (one way) and vaults (hiders only).
// Every function takes a World (or a Level: the untouched map) and points { x, y, z }.
// Boarded-up openings are walls, unless opts.boards says what getting through one costs (metres per hit it still takes).
import { WORLD, STEP_UP, FLOOR, STOREY_H, ROLE, clamp } from './constants.js';
import { makeWorld, overlaps, floorAt, floorUnder, wallBetween } from './physics.js';
import { getBreakables, getOpenings } from './breakables.js';

const H = 0.25, N = Math.round(WORLD / H) + 1, NN = N * N, LAYERS = 3, ALL = NN * LAYERS;
const CLEARANCE = 0.325;                             // a hair more than the widest actor
const WATER_COST = 2, WALL_COST = 1.25, VAULT_COST = 3.5, DROP_COST = 3.5;
const PORTION = 30;                                  // m2 of ground looked at again per tick
const STEP = STEP_UP + 0.02, HOP = 0.95;             // the height bodies clear jumping: over rails and sills
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
  .map(([x, z]) => ({ x, z, step: x + z * N, a: x, b: z * N, diag: x && z, len: H * Math.hypot(x, z) }));
// The same as plain numbers for the searches: with the objects V8 at times throws its compiled code away again and again, and a search takes five times as long.
const TO = Int32Array.from(DIRS, d => d.step), LEN = Float64Array.from(DIRS, d => d.len), SIDE_A = Int32Array.from(DIRS, d => d.a ?? 0), SIDE_B = Int32Array.from(DIRS, d => d.b ?? 0);
const px = i => (i % NN % N) * H, pz = i => Math.floor(i % NN / N) * H, layerOf = i => Math.floor(i / NN);
const at = (x, z, k) => Math.round(x / H) + Math.round(z / H) * N + k * NN;
const layerAt = y => clamp(Math.floor((y + 0.15) / STOREY_H), 0, LAYERS - 1);

const cache = new WeakMap();
function getNav(place) {
  let nav = cache.get(place);
  if (!nav) {
    if (place.level) {
      const base = getNav(place.level);
      nav = { ...base, ...blank(place.level, place), free: base.free.slice(), cost: base.cost.slice(), high: base.high.slice(), links: new Map(base.links), linked: base.linked.slice() };
    } else nav = buildNav(place);
    cache.set(place, nav);
  }
  const { ruin, boards } = nav.world;
  if (nav.version !== ruin.version && (nav.world.now === undefined || nav.at !== nav.world.now)) applyDamage(nav);
  if (nav.boards.some((b, i) => b !== boards[i])) applyBoards(nav);
  return nav;
}

export const refresh = getNav;
export const scratch = world => buildNav(world.level, world);         // tests

/** Can a body stand at lattice point i? Sets the height of the floor there, -1 if there is none. */
function probe(nav, i) {
  const k = layerOf(i), x = px(i), z = pz(i), Y = k * STOREY_H, { world } = nav;
  nav.free[i] = 0; nav.high[i] = -1;
  if (k >= nav.level.storeys) return;
  const y = floorUnder(world, x, Y + STOREY_H - 0.25, z, 0.01, s => s.kind === 'slab' || s.kind === 'stair');
  if (y < Y - 0.05) return;                                    // no floor here
  nav.high[i] = y;
  if (!overlaps(world, x, y + STEP_UP, z, CLEARANCE, ROLE.seeker.height - STEP_UP, { doors: false, boards: false })) nav.free[i] = 1;
}
function costOf(nav, i) {
  if (floorAt(nav.level, px(i), pz(i), nav.high[i]) === FLOOR.WATER) return WATER_COST;
  return DIRS.some(d => !nav.free[i + d.step]) ? WALL_COST : 1;               // people do not scrape along walls
}

/** Everything but walking: links from point i to other layers (or through nothing on the same one). */
function linksOf(nav, i) {
  if (!nav.free[i]) return undefined;
  const { free, high, world } = nav, k = layerOf(i), y = high[i], out = [];
  for (const other of [k - 1, k + 1]) if (other >= 0 && other < nav.level.storeys) {
    const j0 = i + (other - k) * NN;
    for (const d of [{ step: 0, len: 0.01 }, ...DIRS]) if (free[j0 + d.step] && Math.abs(high[j0 + d.step] - y) <= STEP) out.push({ to: j0 + d.step, len: d.len, kind: 'stair' });
  }
  if (!k || y > k * STOREY_H + 0.05) return out.length ? out : undefined;
  for (const { x, z, step } of DIRS.slice(0, 4)) {
    if (free[i + step * 2] || free[i + step]) continue;                                       // the floor goes on
    for (let n = 2; n <= 6; n++) {
      const j = i + step * n, X = px(j), Z = pz(j);
      if (free[j] || X < 1 || Z < 1 || X > WORLD - 1 || Z > WORLD - 1) break;
      if (high[j] > y - 1) continue;                                                              // still over the floor
      const down = landing(nav, X, y, Z);
      if (down < 0 || !clearBody(world, X, y, Z, 'hider')) continue;                               // nothing to land on, or still inside the wall or rail
      const way = role => [0, HOP].find(up => { for (let m = 1; m <= n; m++) if (!clearBody(world, px(i) + x * H * m, y + up, pz(i) + z * H * m, role)) return false; return true; });
      const hop = way('hider'), tall = way('seeker') !== undefined;
      if (hop !== undefined) out.push({ to: down, len: n * H + DROP_COST, kind: 'drop', hop: hop > 0, tall, via: { x: X, y, z: Z } });
      break;
    }
  }
  return out.length ? out : undefined;
}
const clearBody = (world, x, y, z, role) => !overlaps(world, x, y + 0.02, z, ROLE[role].radius, (role === 'hider' ? ROLE.hider.crouchHeight : ROLE.seeker.height) - 0.04, { doors: false });
/** Where somebody ends up who falls from (x, y, z): a free lattice point on a lower layer, or -1. */
function landing(nav, x, y, z) {
  const floor = floorUnder(nav.world, x, y, z, ROLE.seeker.radius), i = at(x, z, layerAt(floor));
  return y - floor > 1 && nav.free[i] && Math.abs(nav.high[i] - floor) < 0.05 ? i : -1;
}

/**
 * Brings the lattice up to date around every piece that broke (or was restored) since the last look. A host that keeps `world.now` (ms)
 * current pays for a slam in portions, one per tick, and has a lattice that lags behind for up to 0.7 s. Without it all is done at once.
 */
function applyDamage(nav) {
  const { ruin, now } = nav.world, touched = [];
  let room = now === undefined ? Infinity : PORTION, done = true;
  for (const piece of getBreakables(nav.level)) {
    const state = ruin.ver[piece.id] * 2 + ruin.gone[piece.id];
    if (nav.seen[piece.id] === state) continue;
    if (piece.storey < nav.level.storeys) {
      if (room <= 0) { done = false; break; }
      const { x0, x1, z0, z1 } = piece.box;
      room -= (x1 - x0 + 1) * (z1 - z0 + 1);
      touched.push(piece);
    }
    nav.seen[piece.id] = state;
  }
  const { fallen } = ruin;                                                     // posts and beams have no piece of their own
  const take = o => { if (o.storey < nav.level.storeys) { room--; touched.push(o); } };
  if (nav.fallen !== fallen) { nav.fallen?.slice(0, nav.felled).forEach(take); nav.fallen = fallen; nav.felled = 0; }
  for (; room > 0 && nav.felled < fallen.length; nav.felled++) take(fallen[nav.felled]);
  if (nav.felled < fallen.length) done = false;
  nav.at = now;
  if (done) nav.version = ruin.version;
  const around = ({ box, storey }, reach, fn) => {
    const lo = v => clamp(Math.ceil((v - reach) / H), 1, N - 2), hi = v => clamp(Math.floor((v + reach) / H), 1, N - 2);
    const k1 = storey, k0 = Math.max(0, k1 - 1);        // who climbs the stairs below has his head up here
    for (let k = k0; k <= k1; k++) for (let z = lo(box.z0); z <= hi(box.z1); z++) for (let x = lo(box.x0); x <= hi(box.x1); x++) fn(x + z * N + k * NN);
  };
  // Every lattice point once, however many pieces it is close to. Links are only looked at where the floor or the walls really changed.
  const probed = new Set(), changed = [];
  for (const p of touched) around(p, CLEARANCE, i => {
    if (probed.has(i) || (layerOf(i) < p.storey && nav.high[i] % STOREY_H < 0.05)) return;
    probed.add(i);
    const was = nav.free[i], y = nav.high[i];
    probe(nav, i);
    if (was !== nav.free[i] || y !== nav.high[i]) changed.push(i);
  });
  const near = new Set(), links = new Set(), K = nav.level.storeys;
  for (const i of changed) {
    for (const d of [{ step: 0 }, ...DIRS]) near.add(i + d.step);
    for (let n = 0; n <= 6; n++) for (const d of DIRS.slice(0, 4)) for (let k = layerOf(i); k <= Math.min(K - 1, layerOf(i) + 1); k++) links.add(i % NN + d.step * n + k * NN);       // drops over it, and from the floor above onto it
  }
  for (const i of near) for (const k of [layerOf(i) - 1, layerOf(i), layerOf(i) + 1]) if (k >= 0 && k < K) links.add(i % NN + k * NN);           // stairs, which also lead aslant
  // who jumps off an edge passes over places nobody can stand at: what is left of a wall may be out of his way now
  for (const p of touched) for (let k = Math.max(1, p.storey); k <= Math.min(K - 1, p.storey + 1); k++) around({ box: p.box, storey: k }, 6 * H + CLEARANCE, i => { if (layerOf(i) === k && nav.free[i]) links.add(i); });
  for (const i of near) nav.cost[i] = nav.free[i] ? costOf(nav, i) : 1;
  for (const i of links) { const l = linksOf(nav, i); nav.linked[i] = l ? 1 : 0; if (l) nav.links.set(i, l); else nav.links.delete(i); }
  nav.areas = nav.openAreas = null;
}

/** Marks the lattice points at which a body would stick in boards: nailed[point] = opening index + 1. */
function applyBoards(nav) {
  nav.boards.set(nav.world.boards);
  nav.nailed.fill(0);
  for (const { index, box, storey } of getOpenings(nav.level)) {
    if (!nav.boards[index]) continue;
    const lo = v => Math.ceil((v - CLEARANCE) / H), hi = v => Math.floor((v + CLEARANCE) / H);
    for (let z = lo(box.z0); z <= hi(box.z1); z++) for (let x = lo(box.x0); x <= hi(box.x1); x++) nav.nailed[x + z * N + storey * NN] = index + 1;
  }
  nav.areas = null;
}

/** What belongs to one world: which pieces and boards the lattice knows about. */
const blank = (level, world) => ({ level, world, areas: null, openAreas: null, version: 0, at: undefined, seen: new Uint32Array(world.ruin.ver.length), boards: new Uint8Array(world.boards.length), nailed: new Uint8Array(ALL), fallen: null, felled: 0 });

/** The lattice of an untouched level as plain data, which a worker can send to the page: { free, high, cost, links, linked, vaults }. */
export function prepareNav(level) {
  const { free, high, cost, links, linked, vaults } = getNav(level);
  return { free, high, cost, links, linked, vaults };
}
/** Takes over what prepareNav made of the same level elsewhere; without this it is built at the first search. */
export function adoptNav(level, data) {
  if (!cache.has(level)) cache.set(level, { ...blank(level, makeWorld(level)), ...data });
}

function buildNav(level, world = makeWorld(level)) {
  const nav = { ...blank(level, world), free: new Uint8Array(ALL), high: new Float32Array(ALL), cost: new Float32Array(ALL).fill(1), links: new Map(), linked: new Uint8Array(ALL) };
  for (let k = 0; k < level.storeys; k++) for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) probe(nav, x + z * N + k * NN);
  for (let i = 0; i < ALL; i++) if (nav.free[i]) { nav.cost[i] = costOf(nav, i); const l = linksOf(nav, i); if (l) { nav.links.set(i, l); nav.linked[i] = 1; } }

  // Window crossings, for hiders: [index in front -> index on the other side, or where they land]. A smashed window needs no
  // special care: walking through the hole is cheaper than the vault. `via` lies in the window: is it boarded up?
  nav.vaults = new Map();
  for (const w of level.windows) {
    const alongX = w.axis === 'x', [ax, az] = alongX ? [H, 0] : [0, H], half = Math.floor((w.w / 2 - 0.3) / H);
    for (let k = -half; k <= half; k++) {
      const p = d => [w.x + ax * k + (alongX ? 0 : d), w.z + az * k + (alongX ? d : 0)], node = d => at(...p(d), w.storey);
      for (const s of [1, -1]) {
        if (!nav.free[node(0.75 * s)] || !nav.free[node(s)]) continue;
        const [x, z] = p(-0.75 * s), level = nav.free[node(-0.75 * s)] && nav.free[node(-s)];
        const to = level ? node(-0.75 * s) : clearBody(world, x, w.y, z, 'hider') ? landing(nav, x, w.y, z) : -1;
        if (to >= 0) nav.vaults.set(node(0.75 * s), [...(nav.vaults.get(node(0.75 * s)) ?? []), { to, len: VAULT_COST + (level ? 0 : DROP_COST - 1), kind: 'vault', nail: node(0), via: { x, y: w.y, z } }]);
      }
    }
  }
  return nav;
}

const todo = new Int32Array(ALL);                     // of areasOf: points still to look at
/** Connected areas on foot, stairs included: { of: area id per lattice point or -1, sizes, main: id of the largest, lists: see pointsOf }. Boards divide them unless `open`. */
function areasOf(nav, open) {
  const key = open ? 'openAreas' : 'areas';
  if (nav[key]) return nav[key];
  const { free, high, links, linked, nailed } = nav, of = new Int16Array(ALL).fill(-1), sizes = [];
  for (let i = 0; i < ALL; i++) if (!free[i] || (nailed[i] && !open)) of[i] = -2;
  for (let i = 0; i < ALL; i++) {
    if (of[i] !== -1) continue;
    const id = sizes.length;
    let n = 0, left = 1;
    todo[0] = i; of[i] = id;
    while (left) {
      const j = todo[--left];
      n++;
      for (let k = 0; k < 4; k++) { const m = j + TO[k]; if (of[m] === -1 && Math.abs(high[m] - high[j]) <= STEP) { of[m] = id; todo[left++] = m; } }
      if (linked[j]) for (const l of links.get(j)) if (l.kind === 'stair' && of[l.to] === -1) { of[l.to] = id; todo[left++] = l.to; }
    }
    sizes.push(n);
  }
  for (let i = 0; i < ALL; i++) if (of[i] === -2) of[i] = -1;
  return nav[key] = { of, sizes, main: sizes.indexOf(Math.max(...sizes)), lists: new Map() };
}
/** All points of one area. Made once: bots who have nailed themselves in ask again and again. */
function pointsOf({ of, sizes, lists }, area) {
  let list = lists.get(area);
  if (!list) { list = new Int32Array(sizes[area]); for (let i = 0, n = 0; i < ALL; i++) if (of[i] === area) list[n++] = i; lists.set(area, list); }
  return list;
}

/** Closest standable lattice point on the same storey, or -1. Points on the other side of a wall only count if `anySide`. */
function attach(nav, p, reach = 1.6, anySide = false) {
  const { x, z } = p, { free, high, nailed, world } = nav, y = floorUnder(world, x, (p.y ?? 0) + 0.05, z, 0.1), k = layerAt(y);
  let best = -1, bestD = reach;
  const n = Math.ceil(reach / H), cx = Math.round(x / H), cz = Math.round(z / H);
  for (let dz = -n; dz <= n; dz++) for (let dx = -n; dx <= n; dx++) {
    const ix = cx + dx, iz = cz + dz, i = ix + iz * N + k * NN;
    if (ix < 0 || iz < 0 || ix >= N || iz >= N || !free[i] || nailed[i] || high[i] > y + STEP) continue;
    const d = Math.hypot(ix * H - x, iz * H - z) + Math.max(0, y - high[i] - STEP);
    if (d < bestD && (anySide || !wallBetween(world, x, z, ix * H, iz * H, y))) { best = i; bestD = d; }
  }
  return best;
}

// ---- search ----------------------------------------------------------------------------------------------------
// One set of scratch arrays, shared by all searches (everything here is synchronous). `mark` tells stale entries apart.

const g = new Float32Array(ALL), from = new Int32Array(ALL), mark = new Int32Array(ALL), hop = [], felt = new Float32Array(ALL), feltAt = new Int32Array(ALL);
let run = 0;
export const stats = { searches: 0, popped: 0 };
const heapKey = new Float64Array(1 << 18), heapVal = new Int32Array(1 << 18);        // numbers side by side, not lists: half the time of a search
let heapSize = 0;
function push(key, val) {
  if (heapSize === heapKey.length) return;
  let i = heapSize++;
  while (i) {
    const p = (i - 1) >> 1;
    if (heapKey[p] <= key) break;
    heapKey[i] = heapKey[p]; heapVal[i] = heapVal[p]; i = p;
  }
  heapKey[i] = key; heapVal[i] = val;
}
function pop() {
  const top = heapVal[0], n = --heapSize, key = heapKey[n], val = heapVal[n];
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

/**
 * A* to `goal`, or Dijkstra over everything within `limit` metres when goal is -1. Fills g/from; true if the goal was reached.
 * windows: vault them. drops: true (hider) or 'tall' (only where Sahur fits): jump down holes, off balconies and over rails.
 */
function search(nav, start, goal, { windows = false, drops = false, avoid, boards = Infinity, limit = Infinity } = {}) {
  const { free, high, cost, links, linked, vaults, nailed } = nav, gx = px(goal), gz = pz(goal);
  const toll = (i, j) => (nailed[j] && nailed[j] !== nailed[i] ? boards * nav.boards[nailed[j] - 1] : 0);
  const climb = goal < 0 ? 0 : layerOf(goal);
  const h = i => {
    if (goal < 0) return 0;
    const dx = Math.abs(px(i) - gx), dz = Math.abs(pz(i) - gz);
    return Math.max(Math.max(dx, dz) + 0.4142 * Math.min(dx, dz), 4 * (climb - layerOf(i)) - (high[i] % STOREY_H) * 1.5);      // a flight is 4.5 m long
  };
  const danger = i => {
    if (feltAt[i] === run) return felt[i];
    let extra = 0;
    const k = Math.floor(i / NN), flat = i - k * NN, x = flat % N * H, z = Math.floor(flat / N) * H;
    for (const a of avoid) {
      if (Math.abs(x - a.x) >= a.r || Math.abs(z - a.z) >= a.r || k !== layerAt(a.y)) continue;
      extra += a.cost * Math.max(0, 1 - Math.hypot(x - a.x, z - a.z) / a.r);
    }
    feltAt[i] = run;
    return felt[i] = extra;
  };
  run++; stats.searches++;
  heapSize = 0;
  g[start] = 0; from[start] = -1; mark[start] = run;
  push(h(start), start);
  const relax = (i, j, len) => {
    const c = g[i] + len;
    if (c > limit || c === Infinity || (mark[j] === run && g[j] <= c + 1e-5)) return;
    mark[j] = run; g[j] = c; from[j] = i;
    push(c + h(j), j);
  };
  while (heapSize) {
    const key = heapKey[0], i = pop();
    if (i === goal) return true;
    if (key > g[i] + h(i) + 1e-4) continue;                       // superseded entry
    stats.popped++;
    for (let n = 0; n < 8; n++) {
      const j = i + TO[n];
      if (!free[j] || (n > 3 && !(free[i + SIDE_A[n]] && free[i + SIDE_B[n]])) || Math.abs(high[j] - high[i]) > STEP) continue;
      relax(i, j, LEN[n] * (cost[j] + (avoid ? danger(j) : 0)) + (nailed[j] ? toll(i, j) : 0));
    }
    if (linked[i]) for (const l of links.get(i)) if (l.kind === 'stair' || drops === true || (drops && l.tall)) relax(i, l.to, l.len);
    if (windows) for (const l of vaults.get(i) ?? []) if (layerOf(l.to) === layerOf(i) || drops) relax(i, l.to, l.len + toll(i, l.nail));
  }
  return false;
}

/** Can a body walk the straight line a -> b (doors open), up and down steps but not over a ledge? Not through boards, unless `boards` is false. */
export function clearLine(place, a, b, boards = true) {
  const { world } = getNav(place), d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 0.12), R = ROLE.seeker;
  let y = floorUnder(world, a.x, (a.y ?? 0) + 0.05, a.z, 0.1);
  for (let i = 1; i <= n; i++) {
    const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n, floor = floorUnder(world, x, y + STEP, z, 0.1);
    if (floor < y - STEP || overlaps(world, x, floor + (floor % STOREY_H > 0.05 || Math.abs(floor - y) > 0.05 ? STEP : 0.01), z, R.radius, R.height - STEP, { doors: false, boards })) return false;
    y = floor;
  }
  return b.y === undefined || Math.abs(b.y - y) < 1.2;
}
const wet = (level, a, b) => {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
  for (let i = 0; i <= n; i++) if (floorAt(level, a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n) === FLOOR.WATER) return true;
  return false;
};

/**
 * Shortest walk as way points { x, y, z } after `a` up to `b` (or the closest standable point beside it); null if unreachable.
 * opts.windows / opts.drops: see search. The way point behind a window carries vault: true (jump on the way to it), one that is
 * reached by falling drop: true (and hop: true if there is a rail to jump over); its x, z are where to leave the edge.
 * opts.boards: metres per hit that boards on the way cost; without it they are walls.
 * opts.avoid: [{ x, y, z, r, cost }] discs to keep away from. The walking cost in metres is on the array as `cost`.
 */
export function findPath(place, a, b, opts = {}) {
  const nav = getNav(place), { level } = nav, s = attach(nav, a);
  let e = attach(nav, b);
  if (e < 0) e = attach(nav, b, 3, true);                   // a point inside a wall or behind furniture: whatever is closest
  if (s < 0 || e < 0 || !search(nav, s, e, opts)) return null;
  const nodes = [];
  for (let i = e; i >= 0; i = from[i]) {
    const p = { x: px(i), y: nav.high[i], z: pz(i), nailed: nav.nailed[i] > 0 }, prev = from[i];
    nodes.push(p);
    const walked = prev < 0 || (layerOf(prev) === layerOf(i) && Math.abs(px(prev) - p.x) + Math.abs(pz(prev) - p.z) < 0.6);
    if (walked) continue;
    const l = [...(opts.windows && nav.vaults.get(prev) || []), ...(nav.links.get(prev) ?? [])].find(l => l.to === i);
    if (l.kind === 'stair') continue;
    p.vault = l.kind === 'vault'; p.drop = nav.high[prev] - p.y > 1; p.hop = l.hop; p.x = l.via.x; p.z = l.via.z; p.special = true;
  }
  nodes.reverse();

  // Pull the string: from each corner go straight to the farthest node in view (short hops near an avoided disc).
  const path = [], longest = opts.avoid ? 12 : Infinity;
  let here = { x: a.x, y: a.y ?? 0, z: a.z }, i = 0;
  if (!clearLine(place, here, nodes[0])) path.push(here = nodes[0]);
  while (i < nodes.length - 1) {
    let next = i + 1;
    if (!nodes[next].special) {
      const dry = !wet(level, here, nodes[next]);
      const nailed = nodes.findIndex((p, k) => k >= i && p.nailed);        // where the path goes through boards, the line may
      for (let k = next + 1, last = Math.min(nodes.length - 1, i + longest), jump = 1; k <= last && !nodes[k].special;) {
        let legal = clearLine(place, here, nodes[k], nailed < 0 || nailed > k) && !(dry && wet(level, here, nodes[k]));
        for (let m = next + 1; legal && m < k; m++) legal = !nodes[m].special;
        if (legal) { next = k; jump *= 2; } else if (jump === 1) break; else jump = 1;
        k = Math.min(next + jump, Math.max(last, next + 1));
      }
    }
    path.push(here = nodes[next]);
    i = next;
  }
  if (Math.hypot(b.x - here.x, b.z - here.z) > 0.02 && !here.special && clearLine(place, here, b)) {
    if (path.length && clearLine(place, path.at(-2) ?? a, b)) path.pop();
    path.push({ x: b.x, y: b.y ?? here.y, z: b.z });
  }
  if (!path.length) path.push({ x: here.x, y: here.y, z: here.z });
  path.cost = g[e];
  return path;
}

/** Walking distances from p to everywhere within `limit` metres; read it with fieldAt. */
export function distanceField(place, p, opts) {
  const nav = getNav(place), out = new Float32Array(ALL).fill(Infinity), s = attach(nav, p);
  if (s < 0) return out;
  search(nav, s, -1, opts);
  for (let i = 0, n = nav.level.storeys * NN; i < n; i++) if (mark[i] === run) out[i] = g[i];
  return out;
}
export const fieldAt = (field, p) => field[at(p.x, p.z, layerAt(p.y ?? 0))];

const point = (nav, i) => ({ x: px(i), y: nav.high[i], z: pz(i) });
/** A random standable point connected to `near` (default: the main area), at most `radius` metres from it; opts.storey: only there. opts.boards: see findPath. */
export function randomReachable(place, rnd, near, radius = Infinity, { boards, storey } = {}) {
  const nav = getNav(place), areas = areasOf(nav, !!boards), { of, main } = areas;
  const s = near ? attach(nav, near) : -1, area = s < 0 ? main : of[s];
  if (near && radius < WORLD) {
    for (let t = 0; t < 60; t++) {
      const x = near.x + (rnd() * 2 - 1) * radius, z = near.z + (rnd() * 2 - 1) * radius, k = storey ?? Math.floor(rnd() * nav.level.storeys), i = at(x, z, k);
      if (x > 0 && z > 0 && x < WORLD && z < WORLD && of[i] === area && Math.hypot(px(i) - near.x, pz(i) - near.z) <= radius) return point(nav, i);
    }
    return s < 0 ? { x: near.x, y: near.y ?? 0, z: near.z } : point(nav, s);
  }
  const list = pointsOf(areas, area);
  return point(nav, list[Math.floor(rnd() * list.length)]);
}

/** Is there a walk (doors open, no windows, no jumps) between two points? */
export function connected(place, a, b, { boards } = {}) {
  const nav = getNav(place), { of } = areasOf(nav, !!boards), s = attach(nav, a), e = attach(nav, b);
  return s >= 0 && e >= 0 && of[s] === of[e];
}

/** In how many separate places can a hider get from this storey to a lower one: flights, balconies, windows, holes. For level validation. */
export function waysDown(place, storey) {
  const nav = getNav(place), seen = [], add = (kind, x, z) => { if (!seen.some(s => s.kind === kind && Math.hypot(s.x - x, s.z - z) < 3)) seen.push({ kind, x, z }); };
  for (const map of [nav.links, nav.vaults]) for (const [i, list] of map) if (layerOf(i) === storey) for (const l of list) if (layerOf(l.to) < storey) add(l.kind, px(i), pz(i));
  return seen;
}
