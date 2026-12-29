// The night sky of a fever dream: magenta where the giants stand, turquoise at their backs, stars, and a banana for a moon.
import * as THREE from '../../vendor/three.module.min.js';
import { WORLD, rng } from '../shared/constants.js';
import { MAGENTA_DIR } from './lighting.js';
import { SKY } from './world-look.js';
import { TONE } from './lean.js';
import { skyline, horizon, BANANA_DIR } from './world-skyline.js';

export const createSky = (seed, time, low) => (low ? leanSky(seed, time) : fullSky(seed, time));
const glsl = c => `vec3(${c.map(v => v.toFixed(4)).join()})`;

function fullSky(seed, time) {
  const group = new THREE.Group();
  const domeMat = new THREE.ShaderMaterial({
    depthWrite: false, fog: false,
    uniforms: { uMoon: { value: BANANA_DIR }, uMagenta: { value: MAGENTA_DIR }, uTime: time },
    // one triangle over the whole picture, at the far plane
    vertexShader: `varying vec3 vD; void main() { gl_Position = vec4(position.xy, 1.0, 1.0);
  vD = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.0) * mat3(viewMatrix); }`,
    fragmentShader: `varying vec3 vD; uniform vec3 uMoon, uMagenta; uniform float uTime;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vD);
  float h = max(d.y, 0.0), a = dot(normalize(vec3(d.x, 0.0, d.z)), uMagenta), m = smoothstep(-0.1, 0.95, a), t = smoothstep(-0.1, 0.95, -a);
  vec3 low = mix(mix(${glsl(SKY.between)}, ${glsl(SKY.magenta)}, m), ${glsl(SKY.turquoise)}, t);
  vec3 col = mix(mix(low, ${glsl(SKY.mid)}, smoothstep(0.0, 0.42, h)), ${glsl(SKY.top)}, smoothstep(0.25, 0.9, h));
  // stars: one candidate per cell of a cube grid
  vec3 q = d * 85.0, id = floor(q); float s = hash(id);
  if (s > 0.984) { float r = length(fract(q) - 0.5), tw = 0.65 + 0.35 * sin(uTime * 2.0 + s * 900.0);
    col += vec3(0.95, 0.9, 1.0) * smoothstep(0.32, 0.0, r) * tw * (s - 0.984) * 95.0 * smoothstep(0.1, 0.45, h); }
  float c = max(dot(d, uMoon), 0.0);
  col += ${glsl(SKY.halo)} * (pow(c, 14.0) * 0.1 + pow(c, 90.0) * 0.3);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const dome = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), domeMat);
  const { pos, col } = skyline(seed, false), town = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  town.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); town.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // drawn after everything solid: this costly shader runs only where the sky really shows
  dome.frustumCulled = town.frustumCulled = false; dome.renderOrder = 4; town.renderOrder = 3;
  group.add(dome, town);
  return { group, dispose() { dome.geometry.dispose(); domeMat.dispose(); town.geometry.dispose(); town.material.dispose(); } };
}

/**
 * The sky for phones: the same picture worked out once per vertex, so a fragment only shows its colour. One mesh and one draw call
 * for a dome, a finer patch around the banana, stars that still twinkle, and the giants.
 */
function leanSky(seed, time) {
  const at = [], color = [], star = [], index = [], rnd = rng(seed ^ 0x51a7), v = new THREE.Vector3(), c = [0, 0, 0];
  const disc = BANANA_DIR, mx = new THREE.Vector3(0, 1, 0).cross(disc).normalize(), my = disc.clone().cross(mx);
  const push = (glint = 0) => { skyColor(v, c); at.push(v.x, v.y, v.z); color.push(...c); star.push(glint, glint && phase, 0); return at.length / 3 - 1; };
  let phase = 0;
  const grid = (rows, columns, point) => {
    const first = at.length / 3;
    rows.forEach((r, j) => { for (let i = 0; i <= columns; i++) { point(r, i / columns * Math.PI * 2); push(); } });
    for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < columns; i++) { const a = first + j * (columns + 1) + i, b = a + columns + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
  };
  const heights = [-1, -0.12, -0.02];           // rows close together near the horizon, where the colours change fast
  for (let i = 0; i <= 30; i++) heights.push(0.985 * (i / 30) ** 1.5);
  grid([...heights, 1], 96, (y, a) => { const r = Math.sqrt(1 - y * y); v.set(Math.cos(a) * r, y, Math.sin(a) * r); });
  const spot = (r, a) => v.copy(disc).multiplyScalar(Math.cos(r)).addScaledVector(mx, Math.sin(r) * Math.cos(a)).addScaledVector(my, Math.sin(r) * Math.sin(a));
  grid([0.0001, 0.05, 0.1, 0.15, 0.2, 0.26, 0.34, 0.44], 24, spot);
  for (let i = 0; i < 520; i++) {
    const y = 0.08 + 0.92 * rnd(), a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y), size = 0.0034, centre = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), glint = rnd() ** 1.6 * 1.5;
    if (centre.dot(disc) > 0.99) continue;
    phase = rnd() * 6.283;
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), up = side.clone().cross(centre);
    v.copy(centre); const mid = push(glint * Math.min(1, y * 2.4)), ring = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([p, q]) => { v.copy(centre).addScaledVector(side, p * size).addScaledVector(up, q * size); return push(); });
    ring.forEach((k, n) => index.push(mid, k, ring[(n + 1) % 4]));
  }
  const { pos, col } = skyline(seed, true);
  for (let i = 0; i < pos.length; i += 3) { index.push(at.length / 3); at.push(pos[i], pos[i + 1], pos[i + 2]); color.push(col[i], col[i + 1], col[i + 2]); star.push(0, 0, 1); }
  const geometry = new THREE.BufferGeometry(), group = new THREE.Group();
  for (const [name, data, size] of [['position', at, 3], ['color', color, 3], ['aStar', star, 3]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  // sorted by the direction one has to look in, twice over, so that what can be seen is always one run
  const SECTORS = 48, sector = Array.from({ length: SECTORS }, () => []);
  for (let t = 0; t < index.length; t += 3) {
    let x = 0, z = 0; for (let k = t; k < t + 3; k++) { const o = index[k] * 3, far = star[o + 2] ? WORLD / 2 : 0; x += at[o] - far; z += at[o + 2] - far; }
    sector[Math.floor((Math.atan2(z, x) / (Math.PI * 2) + 1) * SECTORS) % SECTORS].push(index[t], index[t + 1], index[t + 2]);
  }
  const sorted = [], start = []; for (let k = 0; k <= SECTORS * 2; k++) { start.push(sorted.length); if (k < SECTORS * 2) for (const i of sector[k % SECTORS]) sorted.push(i); }
  geometry.setIndex(sorted); geometry.setDrawRange(0, index.length);
  const material = new THREE.ShaderMaterial({ depthWrite: true, fog: false, toneMapped: false, side: THREE.DoubleSide, uniforms: { uTime: time },
    // aStar = brightness, phase, 0: position is a direction, infinitely far away / 1: a place in the world
    // w is never exactly 0: a corner straight beside the view (the nadir, whenever one looks level) would make its triangles cover the ground
    vertexShader: `attribute vec3 color, aStar; uniform float uTime; varying vec3 vC;${TONE}
void main() { vC = tone(color + aStar.x * (0.65 + 0.35 * sin(uTime * 2.0 + aStar.y)) * vec3(0.95, 0.9, 1.0)); gl_Position = projectionMatrix * viewMatrix * vec4(position, aStar.z);
  if (abs(gl_Position.w) < 1e-6) gl_Position.w = 1e-6;
  gl_Position.z = min(gl_Position.z, gl_Position.w); }`,
    fragmentShader: 'precision mediump float; varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }' });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.name = 'sky'; group.add(mesh);
  const ray = new THREE.Vector3();
  return { group,
    /** Leaves out what is behind the camera. The giants are far away, so from anywhere in the garden they are seen a little beside where they are sorted. */
    cull(camera) {
      const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, middle = Math.atan2(-e[10], -e[8]); let half = 0;
      if (Math.abs(e[9]) > Math.cos(Math.atan(1 / p[5])) * 0.98) half = Math.PI;                   // straight up or down is in the picture
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0]]) { ray.set(x / p[0], y / p[5], -1).transformDirection(camera.matrixWorld); let d = Math.atan2(ray.z, ray.x) - middle; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2; half = Math.max(half, Math.abs(d)); }
      half += 0.3; const unit = Math.PI * 2 / SECTORS, from = Math.floor((middle - half) / unit), to = Math.ceil((middle + half) / unit), n = to - from;
      if (n >= SECTORS) { geometry.setDrawRange(0, index.length); return; }
      const a = ((from % SECTORS) + SECTORS) % SECTORS; geometry.setDrawRange(start[a], start[a + n] - start[a]);
    },
    dispose() { geometry.dispose(); material.dispose(); } };
}
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** What the shader of the full sky does, without the stars. */
function skyColor(d, out) {
  const h = Math.max(d.y, 0), a = (d.x * MAGENTA_DIR.x + d.z * MAGENTA_DIR.z) / (Math.hypot(d.x, d.z) || 1), c = Math.max(d.dot(BANANA_DIR), 0), rise = step(0, 0.42, h), high = step(0.25, 0.9, h);
  for (let k = 0; k < 3; k++) {
    const v = horizon(a, k) * (1 - rise) + SKY.mid[k] * rise;
    out[k] = v * (1 - high) + SKY.top[k] * high + SKY.halo[k] * (c ** 14 * 0.1 + c ** 90 * 0.3);
  }
}
