// Baked lamp light. Every lamp is raycast once at load into the 160x160 top-down grid (0.25 m texels) of its storey, which any
// Lambert/Standard/Toon/Phong material can sample, so a level has dozens of lamps but only one real light (the moon). Where there is no floor
// between two storeys (stairwells, along the facades, holes) light goes up and down.
//   radiance texture (half float): rgb = lamp irradiance, a = how much open sky the place sees (0 indoors, 1 outdoors)
//   shape texture (8 bit):         rgb = dominant light direction * coherence, a = contact shade near walls and props
// Both are texture arrays with one layer per storey.
import * as THREE from '../../vendor/three.module.min.js';
import { GRID, WORLD, STRUCT, PROPS, STOREY_H, clamp } from '../shared/constants.js';
import { NIGHT } from './world-look.js';

export const LIGHT_GRID = 160;
const N = LIGHT_GRID, A = N * N, C = GRID * GRID, TEXEL = WORLD / N;
export const OFFSET = 0.3;          // metres along the normal: sample in front of a wall, never inside or behind it
const SLICE_MS = 3, ROUNDS = 6;    // time per frame for a rebake; it then fades in over ROUNDS * 4 frames
const PASS = { [STRUCT.OPEN]: 1, [STRUCT.WALL]: 0, [STRUCT.WINDOW]: 0.85, [STRUCT.DOOR]: 0.6, [STRUCT.FENCE]: 0, [STRUCT.HEDGE]: 0.55 };
const EXCHANGE = 0.3;               // share of a storey's light that reaches the next one through an opening in the floor

export const MOON_DIR = new THREE.Vector3(-0.5, 0.72, 0.48).normalize();       // towards the moon
export const MAGENTA_DIR = new THREE.Vector3(0.62, 0, -0.78).normalize();          // the magenta side of the sky
export { NIGHT };

const INTACT = { gone: () => false, slabGone: () => false, propGone: () => false };

/**
 * lamps: [{ x, y, z (from the ground), storey, color: [r, g, b] linear, power, range }]
 * Returns { texture, shape, uniforms, layers, data, sample(x, z, y) -> { r, g, b, sky }, rebake(lamps, holes), update(), dispose() }.
 * After walls or floors fall, rebake() recomputes the light in small slices during update() and fades over to it.
 */
export const bakeLightGrid = (level, lamps) => run(lightGridSteps(level, lamps));
const run = job => { for (;;) { const r = job.next(); if (r.done) return r.value; } };
/** The same as a generator that pauses often. */
export function* lightGridSteps(level, lamps) {
  const K = level.storeys ?? 1, texel = A * K, half = new Uint16Array(texel * 4), shape = new Uint8Array(texel * 4), job0 = { layers: [] };
  yield* bake(level, lamps, INTACT, job0);
  const now = { rad: new Float32Array(texel * 4), dir: new Float32Array(texel * 3), shade: new Float32Array(texel) }, channels = [['rad', 4], ['dir', 3], ['shade', 1]];
  const make = (data, type) => Object.assign(new THREE.DataArrayTexture(data, N, N, K), { format: THREE.RGBAFormat, type, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
  const texture = make(half, THREE.HalfFloatType), shapeTex = make(shape, THREE.UnsignedByteType), toHalf = THREE.DataUtils.toHalfFloat;
  const put = i => {
    const j = i % A, x = j % N, z = (j / N) | 0;
    if (!x || !z || x === N - 1 || z === N - 1) {              // the rim says "open sky, no lamps", which is true for everything beyond it
      half[i * 4] = half[i * 4 + 1] = half[i * 4 + 2] = 0; half[i * 4 + 3] = 0x3c00; shape[i * 4] = shape[i * 4 + 1] = shape[i * 4 + 2] = 128; shape[i * 4 + 3] = 255;
      return;
    }
    for (let k = i * 4; k < i * 4 + 4; k++) { const v = now.rad[k]; half[k] = v ? toHalf(v < 100 ? v : 100) : 0; }
    for (let k = 0; k < 3; k++) shape[i * 4 + k] = clamp(now.dir[i * 3 + k] * 127.5 + 127.5, 0, 255);
    shape[i * 4 + 3] = now.shade[i] * 255;
  };
  // single layers only once the whole texture is on the card: three.js sends nothing but the marked ones, also the first time
  for (const t of [texture, shapeTex]) t.onUpdate = () => { t.userData.sent = true; };
  const upload = layers => { for (const t of [texture, shapeTex]) { if (layers && t.userData.sent) for (const k of layers) t.addLayerUpdate(k); else t.clearLayerUpdates(); t.needsUpdate = true; } };
  const adopt = (o, k) => { for (const [key, n] of channels) now[key].set(o[key], k * A * n); };
  let state = job0, job = null, goal = null, changed = [], touched = new Set(), step = 0, dirty = null;
  function* prepare(lamps, holes, storeys) {
    const next = { layers: [...state.layers] }; yield* bake(level, lamps, holes, next, storeys); yield;
    state = next; goal = next.layers; changed = []; touched = new Set(); step = 0; dirty = null;
    for (let k = 0; k < K; k++) {
      const o = goal[k], at = k * A;
      const other = new Uint8Array(A);
      for (const [key, n] of channels) { const a = o[key], b = now[key]; for (let i = 0, q = at * n; i < A; i++) for (let c = 0; c < n; c++, q++) if (Math.abs(a[i * n + c] - b[q]) > 0.004) other[i] = 1; yield; }
      for (let i = 0; i < A; i++) if (other[i]) changed.push(at + i);
      if (other.includes(1)) touched.add(k);
      yield;
    }
  }
  for (let k = 0; k < K; k++) { adopt(state.layers[k], k); for (let i = k * A; i < k * A + A; i++) put(i); yield; }
  return {
    texture, shape: shapeTex, data: now.rad, size: N, layers: K,
    uniforms: { uLgRadiance: { value: texture }, uLgShape: { value: shapeTex }, uLgPower: { value: 1 } },        // uLgPower = how much of the lamps' light there is right now, for flickering
    sample(x, z, y = 0) {
      const i = (clamp(Math.floor(x / TEXEL), 0, N - 1) + clamp(Math.floor(z / TEXEL), 0, N - 1) * N + clamp(Math.floor((y + 0.15) / STOREY_H), 0, K - 1) * A) * 4, r = now.rad;
      return { r: r[i], g: r[i + 1], b: r[i + 2], sky: r[i + 3] };
    },
    /** holes: { gone(cell, storey), slabGone(cell, k: floor of storey k), propGone(propId) }. storeys = those with a change (all if left out). immediate = no slicing, no fade. */
    rebake(lamps, holes, immediate = false, storeys = null) {
      goal = null; job = null;
      if (immediate) { state = { layers: [] }; dirty = null; run(bake(level, lamps, holes, state)); for (let k = 0; k < K; k++) { adopt(state.layers[k], k); for (let i = k * A; i < k * A + A; i++) put(i); } upload(); return; }
      dirty = new Set([...(dirty ?? []), ...(storeys ?? Array.from({ length: K }, (_, k) => k))]); job = prepare(lamps, holes, dirty);
    },
    get busy() { return !!(job || goal); },
    /** Call once per frame. */
    update() {
      if (job) { for (const end = performance.now() + SLICE_MS; performance.now() < end;) if (job.next().done) { job = null; break; } return; }
      if (!goal) return;
      const f = 1 / (ROUNDS - (step >> 2));                      // a quarter of the texels per frame takes its next small step
      for (const [key, n] of channels) { const a = now[key]; for (let q = step & 3; q < changed.length; q += 4) { const i = changed[q], b = goal[(i / A) | 0][key], j = i % A; for (let c = 0; c < n; c++) a[i * n + c] += (b[j * n + c] - a[i * n + c]) * f; } }
      for (let q = step & 3; q < changed.length; q += 4) put(changed[q]);
      if (changed.length) upload(touched);
      if (++step === ROUNDS * 4) goal = null;
    },
    dispose() { texture.dispose(); shapeTex.dispose(); },
  };
}

/**
 * The bake itself, as a generator that pauses often enough to be spread over frames. Fills job.layers[k] = { rad, dir, shade, ... }. With `storeys`, only
 * those are worked out anew, and what depends on them: the storeys next to them.
 */
export function* bake(level, lamps, holes, job, storeys = null) {
  const K = level.storeys ?? 1, own = [], boxes = houseBoxes(level, K);
  for (let k = 0; k < K; k++) {
    if (storeys && !storeys.has(k) && job.layers[k]) { own[k] = job.layers[k].own; continue; }
    const pass = new Float32Array(C), solid = new Uint8Array(A), covered = new Uint8Array(A), up = new Uint8Array(A), outdoors = new Uint8Array(A), o = { k, box: boxes[k], pass, solid, covered, outdoors, up, rad: new Float32Array(A * 3), dir: new Float32Array(A * 3), lum: new Float32Array(A) }, [x0, z0, x1, z1] = o.box;
    for (let c = 0; c < C; c++) pass[c] = holes.gone(c, k) ? 1 : PASS[level.struct[c + k * C]] ?? 1;
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      const c = (x >> 1) + (z >> 1) * GRID, i = c + k * C, s = level.struct[i], cover = level.cover ? level.cover[i] : +(level.roomId[c] >= 0 || s === STRUCT.WALL || s === STRUCT.WINDOW || s === STRUCT.DOOR), hole = level.cover && level.slab[i + C] && holes.slabGone(c, k + 1), t = x + z * N;
      outdoors[t] = level.roomId[i] < 0 && (s === STRUCT.OPEN || s === STRUCT.VOID) ? 1 : 0;
      solid[t] = (s === STRUCT.WALL || s === STRUCT.FENCE) && !holes.gone(c, k) ? 1 : 0;
      covered[t] = cover && !(hole && (cover === 2 || k + 1 === K)) ? 1 : 0;
      up[t] = k + 1 < K && (!level.slab[i + C] || hole) && (cover !== 2 || hole) ? 1 : 0;
    }
    yield;
    for (const lamp of lamps) if ((lamp.storey ?? 0) === k) yield* direct(lamp, k * STOREY_H, o);
    own[k] = o;
  }
  const out = own.map(o => ({ own: o, rad: new Float32Array(A * 4), dir: o.dir.slice(), lum: o.lum })), changed = k => !storeys || storeys.has(k) || storeys.has(k - 1) || storeys.has(k + 1) || !job.layers[k];
  for (let k = 0; k < K; k++) for (let i = 0, a = out[k].rad, b = own[k].rad; i < A; i++) { a[i * 4] = b[i * 3]; a[i * 4 + 1] = b[i * 3 + 1]; a[i * 4 + 2] = b[i * 3 + 2]; }
  yield;
  for (let k = 1; k < K; k++) {
    const lo = out[k - 1], hi = out[k], { up } = own[k - 1], [x0, z0, x1, z1] = own[k].box;
    const rise = new Float32Array(A * 3), fall = new Float32Array(A * 3);
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { const i = x + z * N; if (up[i]) for (let c = 0; c < 3; c++) { rise[i * 3 + c] = lo.rad[i * 4 + c] * EXCHANGE; fall[i * 3 + c] = hi.rad[i * 4 + c] * EXCHANGE; } }
    yield; yield* diffuse(rise, own[k].solid, own[k].box); yield* diffuse(fall, own[k - 1].solid, own[k].box);
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { const i = x + z * N; for (let c = 0; c < 3; c++) { hi.rad[i * 4 + c] += rise[i * 3 + c]; lo.rad[i * 4 + c] += fall[i * 3 + c]; } }
    yield;
  }
  for (let k = 0; k < K; k++) {
    if (!changed(k)) { out[k] = job.layers[k]; continue; }
    const o = out[k], w = own[k], soft = new Float32Array(A);
    for (let i = 0; i < A; i++) soft[i] = w.solid[i] ? 0 : Math.sqrt(w.pass[(i % N >> 1) + (Math.floor(i / N) >> 1) * GRID]);
    yield* bounce(o.rad, soft, w.box); yield* skylight(o.rad, soft, w); finish(o, w); yield; spread(o.rad, o.dir, w.solid, w.box); yield;
    o.shade = yield* contactShade(level, holes, k, w.box); yield;
  }
  job.layers = out;
}
/** Light that came through a floor spreads by about a metre, also under what is beside the opening; walls stop it. */
function* diffuse(rgb, solid, [x0, z0, x1, z1]) {
  let from = rgb, out = new Float32Array(A * 3);
  for (const s of [1, N, 1, N, 1, N]) {
    for (let z = Math.max(1, z0); z < Math.min(N - 1, z1); z++) for (let x = Math.max(1, x0); x < Math.min(N - 1, x1); x++) {
      const i = x + z * N; if (solid[i]) { out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = 0; continue; }
      const a = solid[i - s] ? i : i - s, b = solid[i + s] ? i : i + s; for (let c = 0; c < 3; c++) out[i * 3 + c] = (from[a * 3 + c] + from[i * 3 + c] + from[b * 3 + c]) / 3;
    }
    [from, out] = [out, from]; yield;
  }                                                        // an even number of passes: the result is back in rgb
}
/** Texels worth working out per storey: everything on the ground, higher up the house and 3 m around it. */
function houseBoxes(level, K) {
  let x0 = GRID, z0 = GRID, x1 = 0, z1 = 0;
  for (let i = C; i < C * K; i++) if (level.slab[i]) { const x = i % GRID, z = Math.floor(i % C / GRID); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return Array.from({ length: K }, (_, k) => (k && x1 >= x0 ? [Math.max(0, x0 - 6) * 2, Math.max(0, z0 - 6) * 2, Math.min(GRID, x1 + 7) * 2, Math.min(GRID, z1 + 7) * 2] : [0, 0, N, N]));
}

/** Light that reaches texel centres straight from one lamp; four sub-samples give soft shadow edges. */
function* direct(lamp, y0, { pass, solid, rad, dir, lum, box }) {
  const { range, power, color } = lamp, weight = color[0] * 0.3 + color[1] * 0.6 + color[2] * 0.1, rise = Math.max(0.2, lamp.y - y0 - 0.9);
  const x0 = Math.max(box[0], Math.floor((lamp.x - range) / TEXEL)), x1 = Math.min(box[2] - 1, Math.floor((lamp.x + range) / TEXEL));
  const z0 = Math.max(box[1], Math.floor((lamp.z - range) / TEXEL)), z1 = Math.min(box[3] - 1, Math.floor((lamp.z + range) / TEXEL));
  for (let tz = z0; tz <= z1; tz++) {
    if (tz % 8 === 0) yield;
    for (let tx = x0; tx <= x1; tx++) {
      const i = tx + tz * N;
      if (solid[i]) continue;
      const x = (tx + 0.5) * TEXEL, z = (tz + 0.5) * TEXEL, dx = lamp.x - x, dz = lamp.z - z, d = Math.sqrt(dx * dx + dz * dz);
      if (d >= range) continue;
      let vis = 0;
      for (let s = 0; s < 4; s++) vis += transmission(lamp.x + (s & 1 ? 0.14 : -0.14), lamp.z + (s & 2 ? 0.14 : -0.14), x, z, pass);
      if (!vis) continue;
      const e = power * vis * 0.25 * (1 - (d / range) ** 4) ** 2 / (1 + (d / 2.1) ** 2), l = Math.sqrt(d * d + rise * rise), k = i * 3;
      rad[k] += e * color[0]; rad[k + 1] += e * color[1]; rad[k + 2] += e * color[2];
      lum[i] += e * weight;
      dir[k] += e * weight * dx / l; dir[k + 1] += e * weight * rise / l; dir[k + 2] += e * weight * dz / l;
    }
  }
}
/** Walk the 0.5 m cells between two points, multiplying what each lets through. */
function transmission(ax, az, bx, bz, pass) {
  ax *= 2; az *= 2; bx *= 2; bz *= 2;          // metres -> cells
  let cx = Math.floor(ax), cz = Math.floor(az), t = 1;
  const ex = Math.floor(bx), ez = Math.floor(bz), dx = bx - ax, dz = bz - az, sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
  const ix = dx ? Math.abs(1 / dx) : 1e9, iz = dz ? Math.abs(1 / dz) : 1e9;
  let nx = dx ? (sx > 0 ? cx + 1 - ax : ax - cx) * ix : 1e9, nz = dz ? (sz > 0 ? cz + 1 - az : az - cz) * iz : 1e9;
  for (let guard = 0; guard < 80; guard++) {
    if (cx < 0 || cz < 0 || cx >= GRID || cz >= GRID) return 0;
    t *= pass[cx + cz * GRID];
    if (t < 0.02) return 0;
    if (cx === ex && cz === ez) return t;
    if (nx < nz) { cx += sx; nx += ix; } else { cz += sz; nz += iz; }
  }
  return t;
}
/** Relax light through open texels (Gauss-Seidel sweeps in alternating directions), so it leaks around corners and through doors. */
function* relax(field, channels, source, soft, [x0, z0, x1, z1], keep, rounds) {
  const k = keep * 0.25;
  for (let r = 0; r < rounds; r++) for (const d of [1, -1]) for (let line = z0; line < z1; line++) {
    if (line % 40 === 0) yield;
    const z = d > 0 ? line : z0 + z1 - 1 - line;
    for (let q = x0; q < x1; q++) {
      const x = d > 0 ? q : x0 + x1 - 1 - q, i = x + z * N;
      if (!soft[i]) continue;
      const l = x > 0 ? soft[i - 1] * k : 0, e = x < N - 1 ? soft[i + 1] * k : 0, u = z > 0 ? soft[i - N] * k : 0, b = z < N - 1 ? soft[i + N] * k : 0;
      if (channels === 1) { field[i] = source[i] + (l && l * field[i - 1]) + (e && e * field[i + 1]) + (u && u * field[i - N]) + (b && b * field[i + N]); continue; }
      const o = i * 3;
      for (let c = o; c < o + 3; c++) field[c] = source[c] + (l && l * field[c - 3]) + (e && e * field[c + 3]) + (u && u * field[c - N * 3]) + (b && b * field[c + N * 3]);
    }
  }
}
function* bounce(rad, soft, box) {
  const source = new Float32Array(A * 3), glow = new Float32Array(A * 3);
  for (let i = 0; i < A; i++) for (let k = 0; k < 3; k++) source[i * 3 + k] = rad[i * 4 + k] * 0.028;
  yield* relax(glow, 3, source, soft, box, 0.985, 3);
  for (let i = 0; i < A; i++) for (let k = 0; k < 3; k++) rad[i * 4 + k] += glow[i * 3 + k];
}
function* skylight(rad, soft, { solid, covered, outdoors, box }) {
  const source = new Float32Array(A), sky = new Float32Array(A);
  for (let i = 0; i < A; i++) source[i] = covered[i] || solid[i] ? 0 : 1;
  yield* relax(sky, 1, source, soft, box, 0.93, 2);
  for (let i = 0; i < A; i++) { const v = Math.min(1, sky[i] * 0.45); rad[i * 4 + 3] = covered[i] ? (outdoors[i] ? 0.72 + 0.28 * v : v) : 1; }        // from under a balcony one still sees the horizon
}
function finish({ rad, dir, lum }, { box: [x0, z0, x1, z1] }) {
  for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
    const i = x + z * N, r = i * 4, d = i * 3, l = rad[r] * 0.3 + rad[r + 1] * 0.6 + rad[r + 2] * 0.1, total = lum[i] + 0.35 * l + 1e-4;
    dir[d] /= total; dir[d + 1] /= total; dir[d + 2] /= total;         // direction * coherence; bounced light has no direction
    const over = l - 1.5;                                                 // soft knee: a group of lamps must not burn out what stands between them
    if (over > 0) { const k = (1.5 + over / (1 + over * 0.7)) / l; rad[r] *= k; rad[r + 1] *= k; rad[r + 2] *= k; }
  }
}
/** Push values of open texels into the walls next to them, so bilinear lookups at a wall never pick up black. */
function spread(rad, dir, solid, [x0, z0, x1, z1]) {
  const known = Uint8Array.from(solid, s => 1 - s);
  for (let pass = 0; pass < 2; pass++) {
    const fill = [];
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      const i = x + z * N;
      if (known[i]) continue;
      const acc = [0, 0, 0, 0, 0, 0, 0];
      let n = 0;
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N < A ? i + N : -1]) if (j >= 0 && known[j]) {
        for (let k = 0; k < 4; k++) acc[k] += rad[j * 4 + k];
        for (let k = 0; k < 3; k++) acc[4 + k] += dir[j * 3 + k];
        n++;
      }
      if (n) fill.push(i, acc.map(v => v / n));
    }
    for (let k = 0; k < fill.length; k += 2) {
      const i = fill[k], v = fill[k + 1];
      for (let c = 0; c < 4; c++) rad[i * 4 + c] = v[c];
      for (let c = 0; c < 3; c++) dir[i * 3 + c] = v[4 + c];
      known[i] = 1;
    }
  }
}
/** Blurred occupancy of walls, hedges and furniture: darkens floors and feet of things that stand close together. */
function* contactShade(level, holes, storey, [x0, z0, x1, z1]) {
  let occ = new Float32Array(A);
  for (let i = 0; i < A; i++) {
    const c = (i % N >> 1) + (Math.floor(i / N) >> 1) * GRID, s = level.struct[c + storey * C];
    occ[i] = !s || holes.gone(c, storey) ? 0 : s === STRUCT.WALL || s === STRUCT.HEDGE || s === STRUCT.FENCE ? 1 : s === STRUCT.WINDOW ? 0.8 : 0;
  }
  for (const p of level.props) {
    const k = PROPS[p.type];
    if ((p.storey ?? 0) !== storey || k.solid === false || holes.propGone(p.id)) continue;
    const t = k.trunk, w = (t ?? (p.rot & 1 ? k.d : k.w)) / 2, d = (t ?? (p.rot & 1 ? k.w : k.d)) / 2;
    for (let z = Math.max(0, Math.round((p.z - d) / TEXEL)); z < Math.min(N, Math.round((p.z + d) / TEXEL)); z++)
      for (let x = Math.max(0, Math.round((p.x - w) / TEXEL)); x < Math.min(N, Math.round((p.x + w) / TEXEL)); x++) occ[x + z * N] = 1;
  }
  for (let r = 0; r < 2; r++) for (const s of [1, N]) {       // two passes of a separable 1-2-1 blur
    const out = new Float32Array(A);
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { const i = x + z * N; out[i] = occ[i] * 0.5 + ((occ[i - s] ?? 1) + (occ[i + s] ?? 1)) * 0.25; }
    occ = out; yield;
  }
  for (let i = 0; i < A; i++) occ[i] = 1 - 0.62 * occ[i];
  return occ;
}

const VERT_HEAD = 'varying vec3 vLgPos;\n#ifdef LG_TAGGED\nvarying float vLgLayer;\n#endif\n';
const VERT_BODY = `
#include <project_vertex>
vec4 lgPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  lgPos = instanceMatrix * lgPos;
#endif
vLgPos = (modelMatrix * lgPos).xyz;
#ifdef LG_TAGGED
  vLgLayer = floor((aTag + 0.5) / 4096.0);
#endif`;
const FRAG_HEAD = 'varying vec3 vLgPos;\nuniform mediump sampler2DArray uLgRadiance;\nuniform mediump sampler2DArray uLgShape;\nuniform float uLgPower;\n#ifdef LG_TAGGED\nvarying float vLgLayer;\n#endif\n';
// Lamp light is added to the ambient term, which itself fades out where no sky is seen.
const FRAG_BODY = `
#include <lights_fragment_begin>
#ifdef RE_IndirectDiffuse
{
  vec3 lgN = inverseTransformDirection(normal, viewMatrix);
  vec2 lgP = vLgPos.xz + lgN.xz * ${OFFSET.toFixed(2)}, lgOut = max(abs(lgP - ${(WORLD / 2).toFixed(1)}) - ${(WORLD / 2 - 0.5).toFixed(1)}, 0.0);
  float lgIn = 1.0 - min(1.0, max(lgOut.x, lgOut.y) * 0.5);
  #ifdef LG_TAGGED                                               // what stands still knows its storey, what moves finds it by its height
    float lgLayer = min(floor(vLgLayer + 0.5), LG_LAYERS - 1.0);
  #else
    float lgH = max(vLgPos.y, 0.0) / ${STOREY_H.toFixed(1)}, lgLayer = min(floor(lgH) + smoothstep(0.85, 1.0, fract(lgH)), LG_LAYERS - 1.0);
  #endif
  vec3 lgAt = vec3(lgP / ${WORLD.toFixed(1)}, floor(lgLayer)), lgTop = vec3(lgAt.xy, ceil(lgLayer));
  vec4 lgRad = mix(texture(uLgRadiance, lgAt), texture(uLgRadiance, lgTop), fract(lgLayer)), lgShape = mix(texture(uLgShape, lgAt), texture(uLgShape, lgTop), fract(lgLayer));
  lgRad.rgb *= uLgPower;
  float lgSky = mix(1.0, lgRad.a, lgIn), lgShade = mix(mix(1.0, lgShape.a, lgIn), 1.0, smoothstep(0.0, 1.1, vLgPos.y - floor(lgLayer + 0.5) * ${STOREY_H.toFixed(1)}));
  vec3 lgDir = lgShape.rgb * 2.0 - 1.0;
  float lgWrap = max(0.12, 0.86 + 0.95 * dot(lgN * vec3(1.0, 0.55, 1.0), lgDir));
  irradiance = (irradiance * mix(${NIGHT.indoors.toFixed(3)}, 1.0, lgSky) + lgRad.rgb * lgWrap * lgIn) * lgShade;
  reflectedLight.directDiffuse *= mix(0.6, 1.0, lgShade);
}
#endif`;

/**
 * Add the baked light to a built-in lit material (instanced, skinned and flat-shaded meshes work too).
 * tagged = made with Geo and merged into the static world: the storey is in aTag.
 * Safe to call before or after another onBeforeCompile is set by the caller, as long as that one is set first.
 */
export function applyLightGrid(material, lightGrid, { tagged = false } = {}) {
  if (!lightGrid) return material;
  if (lightGrid.lean) return lightGrid.lean(material, lightGrid);          // quality 'low', see lean.js
  const before = material.onBeforeCompile, key = material.customProgramCacheKey.call(material);
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, lightGrid.uniforms);
    const defs = `#define LG_LAYERS ${lightGrid.layers ?? 1}.0\n${tagged ? '#define LG_TAGGED\n' : ''}`;
    shader.vertexShader = defs + VERT_HEAD + shader.vertexShader.replace('#include <project_vertex>', VERT_BODY);
    shader.fragmentShader = defs + FRAG_HEAD + shader.fragmentShader.replace('#include <lights_fragment_begin>', FRAG_BODY);
  };
  material.customProgramCacheKey = () => `${key}|lightgrid${lightGrid.layers ?? 1}${tagged ? 't' : ''}`;
  return material;
}

/** Recommended renderer and scene settings for the night look. */
export function setupRenderer(_THREE, renderer, scene, quality = 'high') {
  renderer.debug.checkShaderErrors = quality !== 'low';      // asking for errors waits for every shader in turn instead of letting them be translated side by side
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = NIGHT.exposure;
  renderer.shadowMap.enabled = quality === 'high';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene.background = new THREE.Color(NIGHT.fog);
  scene.fog = new THREE.FogExp2(NIGHT.fog, NIGHT.fogDensity);
}

/** Moon + sky light. The moon's shadow frustum covers the whole map and never moves. */
export function createNightLights(quality) {
  const group = new THREE.Group(), hemi = new THREE.HemisphereLight(NIGHT.hemiSky, NIGHT.hemiGround, NIGHT.hemi);
  const moon = new THREE.DirectionalLight(NIGHT.moon, NIGHT.moonPower);
  moon.target.position.set(WORLD / 2, 0, WORLD / 2);
  moon.position.copy(moon.target.position).addScaledVector(MOON_DIR, 45);
  if (quality === 'high') {
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    Object.assign(moon.shadow.camera, { left: -27, right: 27, top: 25, bottom: -25, near: 5, far: 85 });
    moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.05; moon.shadow.radius = 2.5;
  }
  group.add(hemi, moon, moon.target);
  return { group, moon, hemi, dispose() { moon.dispose(); hemi.dispose(); } };
}
