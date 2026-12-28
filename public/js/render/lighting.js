// Baked lamp light. Every lamp is raycast once at load into a 160x160 top-down grid (0.25 m texels) that any
// Lambert/Standard/Toon/Phong material can sample, so a level has dozens of lamps but only one real light (the moon).
//   radiance texture (half float): rgb = lamp irradiance, a = how much open sky the place sees (0 indoors, 1 outdoors)
//   shape texture (8 bit):         rgb = dominant light direction * coherence, a = contact shade near walls and props
import * as THREE from '../../vendor/three.module.min.js';
import { GRID, WORLD, STRUCT, PROPS, clamp } from '../shared/constants.js';

export const LIGHT_GRID = 160;
const N = LIGHT_GRID, TEXEL = WORLD / N, PER = N / GRID;
export const OFFSET = 0.3;          // metres along the normal: sample in front of a wall, never inside or behind it
const SLICE_MS = 3, ROUNDS = 6;    // time per frame for a rebake; it then fades in over ROUNDS * 4 frames
const PASS = { [STRUCT.OPEN]: 1, [STRUCT.WALL]: 0, [STRUCT.WINDOW]: 0.85, [STRUCT.DOOR]: 0.6, [STRUCT.FENCE]: 0, [STRUCT.HEDGE]: 0.55 };

export const MOON_DIR = new THREE.Vector3(-0.5, 0.72, 0.48).normalize();       // towards the moon
export const DAWN_DIR = new THREE.Vector3(0.62, 0, -0.78).normalize();          // where the sun is about to rise
export const NIGHT = { fog: '#2b3a63', fogDensity: 0.0085, hemiSky: '#8fb0ff', hemiGround: '#3c4a52', hemi: 1.55, moon: '#c6d4ff', moonPower: 2.3, exposure: 1.12 };

const INTACT = { gone: () => false, roofGone: () => false, propGone: () => false };

/**
 * lamps: [{ x, y, z, color: [r, g, b] linear, power, range }]
 * Returns { texture, shape, uniforms, data, sample(x, z) -> { r, g, b, sky }, rebake(lamps, holes), update(), dispose() }.
 * After walls or roofs fall, rebake() recomputes the light in small slices during update() and fades over to it.
 */
export const bakeLightGrid = (level, lamps) => run(lightGridSteps(level, lamps));
const run = job => { for (;;) { const r = job.next(); if (r.done) return r.value; } };
/** The same as a generator that pauses often. */
export function* lightGridSteps(level, lamps) {
  const texel = N * N, half = new Uint16Array(texel * 4), shape = new Uint8Array(texel * 4);
  const now = yield* bake(level, lamps, INTACT);
  const texture = new THREE.DataTexture(half, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  const shapeTex = new THREE.DataTexture(shape, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  for (const t of [texture, shapeTex]) t.magFilter = t.minFilter = THREE.LinearFilter;
  const put = i => {
    const x = i % N, z = (i / N) | 0;
    if (!x || !z || x === N - 1 || z === N - 1) {              // the rim says "open sky, no lamps", which is true for everything beyond it
      half.set([0, 0, 0, 0x3c00], i * 4); shape.set([128, 128, 128, 255], i * 4);
      return;
    }
    for (let k = i * 4; k < i * 4 + 4; k++) half[k] = THREE.DataUtils.toHalfFloat(Math.min(now.rad[k], 100));
    for (let k = 0; k < 3; k++) shape[i * 4 + k] = clamp(now.dir[i * 3 + k] * 127.5 + 127.5, 0, 255);
    shape[i * 4 + 3] = now.shade[i] * 255;
  };
  const upload = () => { texture.needsUpdate = shapeTex.needsUpdate = true; };
  const channels = [['rad', 4], ['dir', 3], ['shade', 1]];
  let job = null, goal = null, changed = [], step = 0;
  const differs = i => channels.some(([key, n]) => { for (let k = i * n; k < i * n + n; k++) if (Math.abs(goal[key][k] - now[key][k]) > 0.004) return true; return false; });
  function* prepare(lamps, holes) {
    const next = yield* bake(level, lamps, holes);
    yield;
    goal = next; changed = []; step = 0;
    for (let i = 0; i < texel; i++) if (differs(i)) changed.push(i);
  }
  for (let i = 0; i < texel; i++) put(i);
  upload();
  return {
    texture, shape: shapeTex, data: now.rad, size: N,
    uniforms: { uLgRadiance: { value: texture }, uLgShape: { value: shapeTex } },
    sample(x, z) {
      const i = (clamp(Math.floor(x / TEXEL), 0, N - 1) + clamp(Math.floor(z / TEXEL), 0, N - 1) * N) * 4, r = now.rad;
      return { r: r[i], g: r[i + 1], b: r[i + 2], sky: r[i + 3] };
    },
    /** holes: { gone(cell), roofGone(cell), propGone(propId) }. immediate = no slicing, no fade. */
    rebake(lamps, holes, immediate = false) {
      goal = null; job = immediate ? null : prepare(lamps, holes);
      if (!immediate) return;
      const done = run(bake(level, lamps, holes));
      for (const [key] of channels) now[key].set(done[key]);
      for (let i = 0; i < texel; i++) put(i);
      upload();
    },
    /** Call once per frame. */
    update() {
      if (job) { for (const end = performance.now() + SLICE_MS; performance.now() < end;) if (job.next().done) { job = null; break; } return; }
      if (!goal) return;
      const f = 1 / (ROUNDS - (step >> 2));                      // a quarter of the texels per frame takes its next small step
      for (const [key, n] of channels) { const a = now[key], b = goal[key]; for (let q = step & 3; q < changed.length; q += 4) for (let k = changed[q] * n; k < changed[q] * n + n; k++) a[k] += (b[k] - a[k]) * f; }
      for (let q = step & 3; q < changed.length; q += 4) put(changed[q]);
      upload();
      if (++step === ROUNDS * 4) goal = null;
    },
    dispose() { texture.dispose(); shapeTex.dispose(); },
  };
}

/** The bake itself, as a generator that pauses often enough to be spread over frames. */
function* bake(level, lamps, holes) {
  const pass = new Float32Array(GRID * GRID), solid = new Uint8Array(N * N), indoor = new Uint8Array(N * N);
  for (let i = 0; i < GRID * GRID; i++) pass[i] = holes.gone(i) ? 1 : PASS[level.struct[i]];
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const c = Math.floor(x / PER) + Math.floor(z / PER) * GRID, s = level.struct[c];
    solid[x + z * N] = (s === STRUCT.WALL || s === STRUCT.FENCE) && !holes.gone(c) ? 1 : 0;
    indoor[x + z * N] = (level.roomId[c] >= 0 || s === STRUCT.DOOR || s === STRUCT.WINDOW || s === STRUCT.WALL) && !holes.roofGone(c) ? 1 : 0;
  }
  const rad = new Float32Array(N * N * 4), dir = new Float32Array(N * N * 3), lum = new Float32Array(N * N);
  for (const lamp of lamps) yield* direct(lamp, pass, solid, rad, dir, lum);
  yield* bounce(rad, solid, pass, 3);
  yield* skylight(rad, solid, indoor, pass);
  for (let i = 0; i < N * N; i++) {            // direction * coherence; bounced light has no direction
    const total = lum[i] + 0.35 * (rad[i * 4] * 0.3 + rad[i * 4 + 1] * 0.6 + rad[i * 4 + 2] * 0.1) + 1e-4;
    for (let k = 0; k < 3; k++) dir[i * 3 + k] /= total;
  }
  for (let i = 0; i < N * N; i++) {            // soft knee: a group of lamps must not burn out what stands between them
    const l = rad[i * 4] * 0.3 + rad[i * 4 + 1] * 0.6 + rad[i * 4 + 2] * 0.1, over = l - 1.5;
    if (over > 0) { const k = (1.5 + over / (1 + over * 0.7)) / l; for (let c = 0; c < 3; c++) rad[i * 4 + c] *= k; }
  }
  yield;
  spread(rad, dir, solid);
  yield;
  return { rad, dir, shade: contactShade(level, holes) };
}

/** Light that reaches texel centres straight from one lamp; four sub-samples give soft shadow edges. */
function* direct(lamp, pass, solid, rad, dir, lum) {
  const { range, power, color } = lamp, weight = color[0] * 0.3 + color[1] * 0.6 + color[2] * 0.1, rise = Math.max(0.2, lamp.y - 0.9);
  const x0 = Math.max(0, Math.floor((lamp.x - range) / TEXEL)), x1 = Math.min(N - 1, Math.floor((lamp.x + range) / TEXEL));
  const z0 = Math.max(0, Math.floor((lamp.z - range) / TEXEL)), z1 = Math.min(N - 1, Math.floor((lamp.z + range) / TEXEL));
  for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
    const i = tx + tz * N;
    if (tx === x0 && tz % 8 === 0) yield;
    if (solid[i]) continue;
    const x = (tx + 0.5) * TEXEL, z = (tz + 0.5) * TEXEL, dx = lamp.x - x, dz = lamp.z - z, d = Math.hypot(dx, dz);
    if (d >= range) continue;
    let vis = 0;
    for (let s = 0; s < 4; s++) vis += transmission(lamp.x + (s & 1 ? 0.14 : -0.14), lamp.z + (s & 2 ? 0.14 : -0.14), x, z, pass);
    if (!vis) continue;
    const e = power * vis * 0.25 * (1 - (d / range) ** 4) ** 2 / (1 + (d / 2.1) ** 2), l = Math.hypot(d, rise);
    rad[i * 4] += e * color[0]; rad[i * 4 + 1] += e * color[1]; rad[i * 4 + 2] += e * color[2];
    lum[i] += e * weight;
    dir[i * 3] += e * weight * dx / l; dir[i * 3 + 1] += e * weight * rise / l; dir[i * 3 + 2] += e * weight * dz / l;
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
function* relax(field, stride, channels, source, solid, pass, keep, rounds) {
  const cell = i => (Math.floor((i % N) / PER)) + Math.floor(i / N / PER) * GRID;
  const soft = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) soft[i] = solid[i] ? 0 : Math.sqrt(pass[cell(i)]);
  for (let r = 0; r < rounds; r++) for (const dirn of [1, -1]) for (let k = 0; k < N * N; k++) {
    if (k % 6400 === 0) yield;
    const i = dirn > 0 ? k : N * N - 1 - k, x = i % N;
    if (!soft[i]) continue;
    const l = x > 0 ? soft[i - 1] : 0, q = x < N - 1 ? soft[i + 1] : 0, u = i >= N ? soft[i - N] : 0, d = i < N * N - N ? soft[i + N] : 0;
    for (let c = 0; c < channels; c++) {
      const s = (l ? l * field[(i - 1) * stride + c] : 0) + (q ? q * field[(i + 1) * stride + c] : 0) + (u ? u * field[(i - N) * stride + c] : 0) + (d ? d * field[(i + N) * stride + c] : 0);
      field[i * stride + c] = source[i * stride + c] + keep * s * 0.25;
    }
  }
}
function* bounce(rad, solid, pass, rounds) {
  const source = new Float32Array(N * N * 3), glow = new Float32Array(N * N * 3);
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) source[i * 3 + k] = rad[i * 4 + k] * 0.028;
  yield* relax(glow, 3, 3, source, solid, pass, 0.985, rounds);
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) rad[i * 4 + k] += glow[i * 3 + k];
}
function* skylight(rad, solid, indoor, pass) {
  const source = new Float32Array(N * N), sky = new Float32Array(N * N), walls = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) { source[i] = indoor[i] || solid[i] ? 0 : 1; walls[i] = solid[i]; }
  yield* relax(sky, 1, 1, source, walls, pass, 0.93, 2);
  for (let i = 0; i < N * N; i++) rad[i * 4 + 3] = indoor[i] ? Math.min(1, sky[i] * 0.45) : 1;
}
/** Push values of open texels into the walls next to them, so bilinear lookups at a wall never pick up black. */
function spread(rad, dir, solid) {
  const known = Uint8Array.from(solid, s => 1 - s);
  for (let pass = 0; pass < 2; pass++) {
    const fill = [];
    for (let i = 0; i < N * N; i++) {
      if (known[i]) continue;
      const x = i % N, acc = new Float64Array(7);
      let n = 0;
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N < N * N ? i + N : -1]) if (j >= 0 && known[j]) {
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
function contactShade(level, holes) {
  let occ = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const c = Math.floor((i % N) / PER) + Math.floor(i / N / PER) * GRID, s = level.struct[c];
    occ[i] = holes.gone(c) ? 0 : s === STRUCT.WALL || s === STRUCT.HEDGE || s === STRUCT.FENCE ? 1 : s === STRUCT.WINDOW ? 0.8 : 0;
  }
  for (const p of level.props) {
    const k = PROPS[p.type];
    if (k.solid === false || holes.propGone(p.id)) continue;
    const t = k.trunk, w = (t ?? (p.rot & 1 ? k.d : k.w)) / 2, d = (t ?? (p.rot & 1 ? k.w : k.d)) / 2;
    for (let z = Math.max(0, Math.round((p.z - d) / TEXEL)); z < Math.min(N, Math.round((p.z + d) / TEXEL)); z++)
      for (let x = Math.max(0, Math.round((p.x - w) / TEXEL)); x < Math.min(N, Math.round((p.x + w) / TEXEL)); x++) occ[x + z * N] = 1;
  }
  for (let r = 0; r < 2; r++) for (const s of [1, N]) {       // two passes of a separable 1-2-1 blur
    const out = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) out[i] = occ[i] * 0.5 + ((occ[i - s] ?? 1) + (occ[i + s] ?? 1)) * 0.25;
    occ = out;
  }
  return occ.map(o => 1 - 0.62 * o);
}

// ---- shader side -----------------------------------------------------------------------
const VERT_HEAD = 'varying vec3 vLgPos;\n';
const VERT_BODY = `
#include <project_vertex>
vec4 lgPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  lgPos = instanceMatrix * lgPos;
#endif
vLgPos = (modelMatrix * lgPos).xyz;`;
const FRAG_HEAD = 'varying vec3 vLgPos;\nuniform sampler2D uLgRadiance;\nuniform sampler2D uLgShape;\n';
// Lamp light is added to the ambient term, which itself fades out where no sky is seen.
const FRAG_BODY = `
#include <lights_fragment_begin>
#ifdef RE_IndirectDiffuse
{
  vec3 lgN = inverseTransformDirection(normal, viewMatrix);
  vec2 lgP = vLgPos.xz + lgN.xz * ${OFFSET.toFixed(2)}, lgOut = max(abs(lgP - ${(WORLD / 2).toFixed(1)}) - ${(WORLD / 2 - 0.5).toFixed(1)}, 0.0);
  float lgIn = 1.0 - min(1.0, max(lgOut.x, lgOut.y) * 0.5);
  vec4 lgRad = texture2D(uLgRadiance, lgP / ${WORLD.toFixed(1)}), lgShape = texture2D(uLgShape, lgP / ${WORLD.toFixed(1)});
  float lgSky = mix(1.0, lgRad.a, lgIn), lgShade = mix(mix(1.0, lgShape.a, lgIn), 1.0, smoothstep(0.0, 1.1, vLgPos.y));
  vec3 lgDir = lgShape.rgb * 2.0 - 1.0;
  float lgWrap = max(0.12, 0.86 + 0.95 * dot(lgN * vec3(1.0, 0.55, 1.0), lgDir)) * (1.0 - 0.75 * smoothstep(3.0, 5.5, vLgPos.y));
  irradiance = (irradiance * mix(0.26, 1.0, lgSky) + lgRad.rgb * lgWrap * lgIn) * lgShade;
  reflectedLight.directDiffuse *= mix(0.6, 1.0, lgShade);
}
#endif`;

/**
 * Add the baked light to a built-in lit material (instanced, skinned and flat-shaded meshes work too).
 * Safe to call before or after another onBeforeCompile is set by the caller, as long as that one is set first.
 */
export function applyLightGrid(material, lightGrid) {
  if (!lightGrid) return material;
  if (lightGrid.lean) return lightGrid.lean(material, lightGrid);          // quality 'low', see lean.js
  const before = material.onBeforeCompile, key = material.customProgramCacheKey.call(material);
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, lightGrid.uniforms);
    shader.vertexShader = VERT_HEAD + shader.vertexShader.replace('#include <project_vertex>', VERT_BODY);
    shader.fragmentShader = FRAG_HEAD + shader.fragmentShader.replace('#include <lights_fragment_begin>', FRAG_BODY);
  };
  material.customProgramCacheKey = () => `${key}|lightgrid`;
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
