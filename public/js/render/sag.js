// Floors that hang through and walls that lean, drawn from the strain of the bays (shared/structure.js). Nothing of this is known to the rules: they
// go on calculating with flat floors.
//   field   per level 1..K (level k = floor of storey k = ceiling of storey k - 1) 41 x 41 nodes at whole metres: how far this place has sunk, how far
//           it leans and how much it trembles. Every shader of the world moves its vertices by the same few lines (SAG_GLSL), sag.at() does the same for
//           everything that is moved as a whole: bodies, shadows, names, the camera.
//   seams   the field is linear between whole metres, so whatever is long has to have corners there. cutMesh() makes them; a room is cut when the
//           first bay over or under it gives, one a frame, and that bay waits until all of its rooms are ready. Otherwise one would see through the cracks.
import * as THREE from '../../vendor/three.module.min.js';
import { CELL, GRID as N, STOREY_H, WALL_H, WORLD } from '../shared/constants.js';
import { hash, Ruin } from '../shared/fracture.js';
import { getFrame } from '../shared/structure.js';

export const NODES = WORLD + 1, DOWN = 0.5, SIDE = 0.12, TREMBLE = 0.004;       // metres that a full byte stands for
const A = N * N, NN = NODES * NODES, DEEPEST = 0.46, LEAN = 0.3, LEAN_MAX = 0.06, FOLLOW = 2.6, TINY = 0.0008;
const D4 = [1, -1, N, -N];

/** Put into every vertex shader of the world. sagAt(place) = (offset in metres, share of the lamps' light); sagTilt = how a level floor is inclined there, for its normal. */
export const SAG_GLSL = `
uniform highp sampler2DArray uSag; uniform highp vec3 uSagNow;      // (on, seconds, light left where the lamps flicker)
vec2 sagTilt;
vec4 sagAt(vec3 p) {
  sagTilt = vec2(0.0); if (uSagNow.x < 0.5 || p.y < 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  float s = min(floor(p.y / ${STOREY_H.toFixed(1)}), float(textureSize(uSag, 0).z) - 1.0), h = clamp((p.y - s * ${STOREY_H.toFixed(1)}) / ${WALL_H.toFixed(1)}, 0.0, 1.0);
  vec2 g = (p.xz + 0.5) / ${NODES.toFixed(1)}; const vec4 none = vec4(0.0, 128.0, 128.0, 0.0);
  vec4 f = mix(s > 0.5 ? textureLod(uSag, vec3(g, s - 1.0), 0.0) * 255.0 : none, textureLod(uSag, vec3(g, s), 0.0) * 255.0, h);
  vec2 lean = (f.gb - 128.0) * ${(SIDE / 127).toFixed(9)}; float t = f.a / 255.0;
  sagTilt = lean * ${(1 / LEAN).toFixed(4)};
  return vec4(lean.x, -f.r * ${(DOWN / 255).toFixed(9)} + t * ${TREMBLE} * sin(uSagNow.y * 71.0 + p.x * 1.3 + p.z * 1.7), lean.y, mix(1.0, uSagNow.z, min(1.0, t * 1.4)));
}
`;

/** Three.js' own materials (quality 'high'): the last wrapper, after applyTags and applyLightGrid. lit = has a normal and lamps. */
export function applySag(material, sag, lit = true) {
  if (!sag) return material;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey.call(material);
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer); Object.assign(shader.uniforms, sag.uniforms);
    shader.vertexShader = `${SAG_GLSL}${lit ? 'varying float vSagLight;\n' : ''}${shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
vec4 sagWhere = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  sagWhere = instanceMatrix * sagWhere;
#endif
vec4 sagBy = sagAt((modelMatrix * sagWhere).xyz);
mvPosition.xyz += mat3(viewMatrix) * sagBy.xyz; gl_Position = projectionMatrix * mvPosition;
${lit ? 'vSagLight = sagBy.w;\n#ifndef FLAT_SHADED\n  vNormal += mat3(viewMatrix) * vec3(sagTilt.x, 0.0, sagTilt.y) * dot(vNormal, viewMatrix[1].xyz);\n#endif' : ''}`)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n#if defined(USE_ENVMAP) || defined(DISTANCE) || defined(USE_SHADOWMAP) || defined(USE_TRANSMISSION) || NUM_SPOT_LIGHT_COORDS > 0\n  worldPosition.xyz += sagBy.xyz;\n#endif')}`;
    if (lit) shader.fragmentShader = `varying float vSagLight;\n${shader.fragmentShader.replace('lgRad.rgb *= uLgPower;', 'lgRad.rgb *= uLgPower * vSagLight;')}`;
  };
  material.customProgramCacheKey = () => `${key}|sag${lit ? 1 : 0}`;
  return material;
}

/** How deep a bay hangs, in metres. strain 256 = as built; giving = share of its last two seconds that has passed. */
export function depthOf(bay, strain, giving = 0) {
  const span = sideOf(bay) * CELL; if (strain > 160 && !giving) return 0;
  return Math.min(DEEPEST, (0.09 + 0.2 * Math.max(0, 160 - strain) / 112 + 0.17 * giving * giving) * Math.min(1, span / 4));
}
/** Shorter side of a bay in cells. */
export const sideOf = ({ rect: [x0, z0, x1, z1] }) => Math.min(x1 - x0, z1 - z0);
/** Seconds from the moment a bay gives way until the host lets it fall (shared/collapse.js); after a slam it waits until everybody is on his feet again. */
export const dueOf = (bay, seed) => 2 + 0.1 * (hash(bay, seed, 1) & 7);

export function createSag(level) {
  const K = level.storeys, frame = getFrame(level), { bays, bayAt } = frame, whole = new Ruin(level), layers = K;
  const data = new Uint8Array(NN * 4 * layers), texture = new THREE.DataArrayTexture(data, NODES, NODES, layers);
  for (let i = 0; i < data.length; i += 4) data[i + 1] = data[i + 2] = 128;
  texture.format = THREE.RGBAFormat; texture.type = THREE.UnsignedByteType; texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = false; texture.needsUpdate = true;
  const uniforms = { uSag: { value: texture }, uSagNow: { value: new THREE.Vector3(0, 0, 1) } }, now = uniforms.uSagNow.value;
  // what a cell of level k is: its bay, or a beam between bays
  const beam = new Uint8Array(A * (K + 1)), idle = new Uint8Array(A * (K + 1)); let x0 = N, z0 = N, x1 = 0, z1 = 0;
  for (let k = 1; k <= K; k++) for (let i = 0; i < A; i++) {
    const c = i + k * A, there = whole.slabOpen(k, i) === 0 && whole.floor0[(i % N) * 2 + (i / N | 0) * 4 * N + k * 4 * A]; if (!there) continue;
    if (bayAt[c] < 0) { beam[c] = 1; if (!whole.bearing(k, i)) idle[c] = 1; }
    x0 = Math.min(x0, i % N); x1 = Math.max(x1, i % N); z0 = Math.min(z0, i / N | 0); z1 = Math.max(z1, i / N | 0);
  }
  const near = bays.map(b => { const l = new Set(); for (const c of b.cells) for (const d of D4) if (beam[c + d]) l.add(c + d); return [...l]; });
  const phase = new Uint8Array(bays.length), strain = new Int32Array(bays.length).fill(256), armed = new Uint8Array(bays.length), since = new Float64Array(bays.length).fill(-1), due = new Float32Array(bays.length), shape = new Float32Array(A * (K + 1)), from = new Int16Array(A * (K + 1)).fill(-1), live = new Uint8Array(A * (K + 1));
  const shown = new Float32Array(NN * layers), want = new Float32Array(NN * layers), push = new Float32Array(NN * layers), shake = new Float32Array(NN * layers), wantShake = new Float32Array(NN * layers);
  const cutters = []; let ruin = whole, clock = 0, moving = false, giving = false, slamAt = -99, dirty = false, unarmed = false, looked = -9, waits = false, turn = false;

  /** Which cells still belong to the floor, how far each is from what holds it, and which bay's depth it takes. */
  function measure() {
    live.fill(0); shape.fill(0); from.fill(-1); const dist = new Uint8Array(A * (K + 1)), queue = [];
    for (let k = 1; k <= K; k++) {
      const o = k * A, held = new Uint8Array(A); queue.length = 0;
      for (let z = z0; z <= z1; z++) for (let i = x0 + z * N; i <= x1 + z * N; i++) {
        const b = bayAt[o + i]; if (b >= 0) { if (!ruin.snapped[b]) { live[o + i] = 1; from[o + i] = b; } }
        else if (beam[o + i] && ruin.slabOpen(k, i) < 1) { live[o + i] = 2; if (ruin.bearing(k, i)) held[i] = 1; }
      }
      for (let z = z0; z <= z1; z++) for (let i = x0 + z * N; i <= x1 + z * N; i++) {
        if (live[o + i] !== 2) continue; let h = held[i];
        if (!h && idle[o + i]) for (let dz = -2; dz <= 2 && !h; dz++) for (let dx = -2; dx <= 2; dx++) if (held[i + dx + dz * N]) { h = 1; break; }
        if (h) { dist[o + i] = 1; queue.push(i); }
      }
      for (let q = 0; q < queue.length; q++) for (const d of D4) { const j = queue[q] + d; if (live[o + j] && !dist[o + j]) { dist[o + j] = dist[o + queue[q]] + 1; queue.push(j); } }
      for (let z = z0; z <= z1; z++) for (let i = x0 + z * N; i <= x1 + z * N; i++) {
        const c = o + i; if (!live[c]) continue;
        if (live[c] === 2) { let best = -1; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const b = bayAt[c + dx + dz * N] ?? -1; if (b >= 0 && !ruin.snapped[b] && (best < 0 || strain[b] < strain[best])) best = b; } from[c] = best; }
        const side = from[c] < 0 ? 8 : Math.min(sideOf(bays[from[c]]), 8), q = dist[c] === 1 ? 0 : dist[c] ? Math.min(1, 2 * (dist[c] - 1) / side) : 1; shape[c] = q * (2 - q);
      }
    }
  }
  const progress = b => (since[b] < 0 ? 0 : Math.min(1, (clock - since[b]) / due[b]));
  /** Where every node should be. Runs on a change, and every frame while something gives way. */
  function aim() {
    const deep = bays.map((b, i) => (armed[i] ? depthOf(b, strain[i]) : 0)), more = bays.map((b, i) => (armed[i] && since[i] >= 0 ? depthOf(b, strain[i], progress(i)) - deep[i] : 0)), shakes = bays.map((b, i) => (!armed[i] ? 0 : phase[i] === 3 ? 1 : phase[i] === 2 ? 0.3 : 0));
    for (let k = 1; k <= K; k++) for (let z = 0; z < NODES; z++) for (let x = 0; x < NODES; x++) {
      const n = x + z * NODES + (k - 1) * NN; let sum = 0, extra = 0, tremble = 0, m = 0;
      for (let q = 0; q < 4; q++) { const cx = 2 * x - (q & 1), cz = 2 * z - (q >> 1); if (cx < x0 || cz < z0 || cx > x1 || cz > z1) continue; const c = cx + cz * N + k * A; if (!live[c]) continue; m++; const b = from[c]; if (b < 0) continue; sum += deep[b] * shape[c]; extra += more[b] * shape[c]; tremble += shakes[b] * Math.min(1, 0.4 + shape[c]); }
      if (m) { want[n] = sum / m; push[n] = extra / m; wantShake[n] = tremble / m; } else { want[n] = k > 1 ? want[n - NN] : 0; push[n] = k > 1 ? push[n - NN] : 0; wantShake[n] = 0; }
    }
  }
  function write() {
    let any = false; const d = n => shown[n] + push[n];
    for (let l = 0; l < layers; l++) for (let z = 0; z < NODES; z++) for (let x = 0; x < NODES; x++) {
      const n = x + z * NODES + l * NN, o = n * 4, r = Math.round(Math.min(DEEPEST, d(n)) / DOWN * 255);
      const lx = x && x < NODES - 1 ? LEAN * (d(n + 1) - d(n - 1)) / 2 : 0, lz = z && z < NODES - 1 ? LEAN * (d(n + NODES) - d(n - NODES)) / 2 : 0;
      const g = 128 + Math.round(Math.max(-LEAN_MAX, Math.min(LEAN_MAX, lx)) / SIDE * 127), b = 128 + Math.round(Math.max(-LEAN_MAX, Math.min(LEAN_MAX, lz)) / SIDE * 127), a = Math.round(shake[n] * 255);
      if (data[o] !== r || data[o + 1] !== g || data[o + 2] !== b || data[o + 3] !== a) { data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = a; dirty = true; }
      any ||= r > 0 || a > 0;
    }
    now.x = any ? 1 : 0; if (dirty) { dirty = false; texture.needsUpdate = true; }
  }
  /** The meshes that have to be cut before this bay may move: rooms under and over it and what adjoins them. */
  const touches = (c, b) => { const { min, max } = c.box, k = b.storey, y0 = (k - 1) * STOREY_H, y1 = k === K ? 99 : (k + 1) * STOREY_H; return max.y > y0 + 0.05 && min.y < y1 - 0.05 && max.x > b.box.x0 - 1.5 && min.x < b.box.x1 + 1.5 && max.z > b.box.z0 - 1.5 && min.z < b.box.z1 + 1.5; };
  function cutSome(ms) {
    if (!unarmed) return; const t0 = performance.now(); let late = false; unarmed = false;
    for (let i = 0; i < bays.length; i++) {
      if (armed[i] || !phase[i] || phase[i] === 4) continue; let open = false;
      for (const c of cutters) if (!c.done && touches(c, bays[i])) { if (late) { open = true; break; } c.steps ??= c.cut(); while (!(c.done = c.steps.next().done) && !(late = performance.now() - t0 > ms)); if (c.done) c.steps = null; late = performance.now() - t0 > ms; if (!c.done) { open = true; break; } }
      if (open) unarmed = true; else { armed[i] = 1; moving = true; aim(); }
    }
  }
  const lift = (n, k) => data[n * 4 + k];
  const read = (x, z, l, k) => {
    if (l < 0) return k === 1 || k === 2 ? 128 : 0; const u = Math.max(0, Math.min(NODES - 1.0001, x)), v = Math.max(0, Math.min(NODES - 1.0001, z)), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, n = i + j * NODES + l * NN;
    return (lift(n, k) * (1 - f) + lift(n + 1, k) * f) * (1 - g) + (lift(n + NODES, k) * (1 - f) + lift(n + NODES + 1, k) * f) * g;
  };
  const NONE = Object.freeze({ x: 0, y: 0, z: 0 });
  const self = {
    uniforms, bays, frame, phase, strain,
    /** Is this place in the house or right beside it? */
    beside: (x, z) => x > x0 * CELL - 1 && z > z0 * CELL - 1 && x < x1 * CELL + 1.5 && z < z1 * CELL + 1.5,
    /** Is this piece (its box, or just a place) near a floor that hangs through? */
    bends({ box: q, x, y, z }) { const [x0, x1, y0, y1, z0, z1] = q ? [q.x0, q.x1, q.y0, q.y1, q.z0, q.z1] : [x, x, y, y, z, z]; return bays.some((b, i) => phase[i] && phase[i] < 4 && x1 > b.box.x0 - 1.5 && x0 < b.box.x1 + 1.5 && z1 > b.box.z0 - 1.5 && z0 < b.box.z1 + 1.5 && y1 > b.box.y1 - STOREY_H && y0 < b.box.y1 + (b.storey === K ? 9 : STOREY_H)); },
    /** What must be cut: box = THREE.Box3; cut() is a generator that does it in small steps, undo() brings the uncut one back for a new round. */
    add(box, cut, undo) { cutters.push({ box, cut, undo, done: false }); },
    /** How this place of the drawn house has moved, in metres: the formula of SAG_GLSL. */
    at(x, y, z) {
      if (!now.x || y < 0) return NONE; const s = Math.min(Math.floor(y / STOREY_H + 1e-9), layers - 1), h = Math.max(0, Math.min(1, (y - s * STOREY_H) / WALL_H)), f = k => read(x, z, s - 1, k) * (1 - h) + read(x, z, s, k) * h;
      return { x: (f(1) - 128) * SIDE / 127, y: -f(0) * DOWN / 255 + f(3) / 255 * TREMBLE * Math.sin(now.y * 71 + x * 1.3 + z * 1.7), z: (f(2) - 128) * SIDE / 127 };
    },
    /** Share of its last seconds that a bay has used up, 0..1; and how many are left. */
    progress, left: b => (since[b] < 0 ? Infinity : Math.max(0, due[b] - (clock - since[b]))),
    /** Is anything on its way down right now? */
    get giving() { return giving; }, get moving() { return moving; },
    /** A slam struck this many seconds ago: no floor falls until 3.2 s after it. */
    slammed(age) { slamAt = clock - age; },
    /** onWorse([[bay, phase before, phase now], ...], fresh): what a change has made worse. */
    onWorse: null,
    /** After every change of the ruin. fresh: at once, without a way there. While a wave runs on, ten times a second are enough. */
    set(next, fresh = false) {
      ruin = next; if (!fresh && !turn) { waits = true; looked = Math.max(looked, clock - 0.09); return; }      // the wounds of this blow and the pieces of a fallen floor are made in this frame, what hangs through follows in the next
      turn = false;
      waits = false; looked = clock; const out = []; giving = false;
      for (let i = 0; i < bays.length; i++) {
        const p = ruin.phase(i), was = fresh ? 0 : phase[i]; strain[i] = ruin.strain(i); phase[i] = p;
        if (p === 3) { giving = true; if (since[i] < 0 || fresh) { since[i] = clock; due[i] = Math.max(dueOf(i, level.seed), slamAt + 3.2 - clock); } } else since[i] = -1;
        if (!p) armed[i] = 0; if (p > was) out.push([i, was, p]);
      }
      if (fresh && !phase.some(p => p && p < 4)) for (const c of cutters) { c.steps = null; if (c.done) { c.done = false; c.undo(); } }
      measure(); unarmed = true; if (fresh) cutSome(1e9); aim();
      if (fresh) { for (let n = 0; n < shown.length; n++) { shown[n] = want[n]; shake[n] = wantShake[n]; } moving = false; write(); } else moving = true;
      if (out.length) self.onWorse?.(out, fresh);
    },
    update(dt) {
      clock += dt; now.y = (now.y + dt) % 100; const f = Math.sin(clock * 23) + Math.sin(clock * 37.3) + Math.sin(clock * 7.1); now.z = f > 1.1 ? 0.35 : f > 0.4 ? 0.8 : 1;
      if (waits && clock - looked >= 0.1) { turn = true; self.set(ruin); } else { cutSome(giving ? 4 : 2); if (giving) aim(); } if (!moving && !giving) return;
      const k = 1 - Math.exp(-dt * FOLLOW); let rest = true;
      for (let n = 0; n < shown.length; n++) { const d = want[n] - shown[n], s = wantShake[n] - shake[n]; if (d > TINY || d < -TINY) { shown[n] += d * k; rest = false; } else shown[n] = want[n]; if (s > 0.01 || s < -0.01) { shake[n] += s * k; rest = false; } else shake[n] = wantShake[n]; }
      moving = !rest; write();
    },
    /** While the map loads: the sums for a house in ruins, for nobody, so that the browser has translated them before the first floor sags. meanwhile() sees its phases. */
    warmUp(broken, ms, meanwhile) {
      const real = ruin, t0 = performance.now(); ruin = broken; for (let i = 0; i < bays.length; i++) { phase[i] = ruin.phase(i); strain[i] = ruin.strain(i); armed[i] = 1; }
      do { measure(); aim(); write(); } while (performance.now() - t0 < ms);
      meanwhile?.(); armed.fill(0); self.set(real, true);
    },
    dispose() { texture.dispose(); },
  };
  return self;
}

// ---- cutting -----------------------------------------------------------------------------------------------------------
const SMALL = 0.35, LAP = 0.005, places = { map: null, get(n) { let m = this.map; this.map = null; if (!m || m.length <= n) m = new Int32Array(n + 1024).fill(-1); return m; } };      // taken by whoever is cutting
/**
 * Cuts triangles at whole metres of x and z (neighbours overlap by a few millimetres, LAP: that is no reason for a cut). v = vertices of `stride` floats (place first), index = triangles, skip(offset of its first corner) = leave this one
 * as it is (furniture, the garden). Returns { v, n, index, marks }: only the vertices that are used; marks[i] = where the i-th of `stops` (positions in the old index) has gone.
 */
export function cutMesh(...args) { const steps = cutSteps(...args); let s; do s = steps.next(); while (!s.done); return s.value; }
/** The same bit by bit: yields after every few hundred triangles, so that no frame has to wait for a whole room. */
export function* cutSteps(v, index, count, stride, { skip = null, stops = [] } = {}) {
  let out = new Float32Array(Math.max(1024, count) * stride), n = 0, big = 0; const tri = [], marks = [], edges = new Map();
  for (let i = 0; i < count; i++) if (index[i] > big) big = index[i];
  const map = places.get(big), room = () => { if ((n + 1) * stride > out.length) { const a = new Float32Array(out.length * 2); a.set(out); out = a; } };
  const own = i => { if (map[i] < 0) { room(); const s = i * stride, d = n * stride; for (let k = 0; k < stride; k++) out[d + k] = v[s + k]; map[i] = n++; } return map[i]; };
  /** The point where the edge a-b crosses the line at of an axis (0 = x, 2 = z): the same numbers from both sides. */
  const between = (a, b, axis, at) => {
    let p = a * stride, q = b * stride; const o = out[p] - out[q] || out[p + 2] - out[q + 2] || out[p + 1] - out[q + 1]; if (o > 0) { [p, q] = [q, p]; [a, b] = [b, a]; }
    const key = (a * 1048576 + b) * 128 + at * 2 + (axis >> 1); let m = edges.get(key); if (m !== undefined) return m;
    room(); m = n++; const f = (at - out[p + axis]) / (out[q + axis] - out[p + axis]), d = m * stride; for (let k = 0; k < stride - 1; k++) out[d + k] = out[p + k] + (out[q + k] - out[p + k]) * f;
    out[d + axis] = at; out[d + 11] = out[p + 11]; out[d + stride - 1] = out[p + stride - 1]; edges.set(key, m); return m;
  };
  /** A flat convex polygon; two triangles of one quad are cut as one, or their diagonal would double the number of pieces. */
  const split = ids => {
    for (const axis of [0, 2]) {
      let lo = 1e9, hi = -1e9; for (const i of ids) { const p = out[i * stride + axis]; if (p < lo) lo = p; if (p > hi) hi = p; } if (hi - lo < SMALL) continue;
      const first = Math.floor(lo + LAP) + 1, last = Math.ceil(hi - LAP) - 1; if (last < first) continue;
      const at = first + last >> 1, low = [], high = [], w = ids.map(i => { const d = out[i * stride + axis] - at; return Math.abs(d) < 1e-5 ? 0 : d; });
      for (let i = 0; i < ids.length; i++) { const j = (i + 1) % ids.length; if (w[i] <= 0) low.push(ids[i]); if (w[i] >= 0) high.push(ids[i]); if (w[i] * w[j] < 0) { const m = between(ids[i], ids[j], axis, at); low.push(m); high.push(m); } }
      if (low.length > 2) split(low); if (high.length > 2) split(high); return;
    }
    for (let i = 2; i < ids.length; i++) tri.push(ids[0], ids[i - 1], ids[i]);
  };
  let stop = 0;
  for (let t = 0, next = 900; t < count; t += 3) {
    if (t > next) { next = t + 900; yield; }
    while (stop < stops.length && stops[stop] <= t) { marks.push(tri.length); stop++; } const a = index[t], b = index[t + 1], c = index[t + 2];
    if (skip?.(a * stride)) { tri.push(own(a), own(b), own(c)); continue; }
    if (t + 5 < count && stops[stop] !== t + 3 && index[t + 3] === a && index[t + 4] === c && index[t + 5] !== b) { const d = index[t + 5], n = o => [0, 1, 2].every(k => Math.abs(v[a * stride + 3 + k] - v[o * stride + 3 + k]) < 1e-4); if (n(b) && n(c) && n(d)) { split([own(a), own(b), own(c), own(d)]); t += 3; continue; } }
    split([own(a), own(b), own(c)]);
  }
  while (marks.length < stops.length) marks.push(tri.length);
  for (let i = 0; i < count; i++) map[index[i]] = -1; places.map = map;
  return { v: out, n, index: tri, marks };
}
/** The same for a Geo that has just been filled. */
export function cutGeo(g, stride) {
  if (!g.ni) return; const c = cutMesh(g.v, g.idx, g.ni, stride); if (c.index.length === g.ni) return;
  if (g.v.length < c.n * stride) g.v = new Float32Array(c.n * stride * 1.5 | 0); g.v.set(c.v.subarray(0, c.n * stride)); g.n = c.n;
  if (g.idx.length < c.index.length) { g.idx = new Uint32Array(c.index.length * 1.5 | 0); g.flags = new Uint8Array(g.idx.length / 3 + 1 | 0); } g.idx.set(c.index); g.ni = c.index.length;
}
