// Pre-dawn sky: gradient dome with stars, a big moon, coral dawn glow, and a village skyline with its mosque.
import * as THREE from '../../vendor/three.module.min.js';
import { WORLD, rng } from '../shared/constants.js';
import { MOON_DIR, DAWN_DIR, NIGHT } from './lighting.js';
import { TONE } from './lean.js';
import { noise } from './world-textures.js';

export const createSky = (seed, time, low) => (low ? leanSky(seed, time) : fullSky(seed, time));

function fullSky(seed, time) {
  const group = new THREE.Group();
  // the disc hangs lower than the light comes from, so it is actually in view for a player on the ground
  const disc = new THREE.Vector3(MOON_DIR.x, 0.3, MOON_DIR.z).normalize();
  const domeMat = new THREE.ShaderMaterial({
    depthWrite: false, fog: false,
    uniforms: { uMoon: { value: disc }, uDawn: { value: DAWN_DIR }, uFog: { value: new THREE.Color(NIGHT.fog) }, uTime: time },
    // one triangle over the whole picture, at the far plane
    vertexShader: `varying vec3 vD; void main() { gl_Position = vec4(position.xy, 1.0, 1.0);
  vD = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.0) * mat3(viewMatrix); }`,
    fragmentShader: `varying vec3 vD; uniform vec3 uMoon, uDawn, uFog; uniform float uTime;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(vec3(i, 1.0)), hash(vec3(i + vec2(1.0, 0.0), 1.0)), f.x), mix(hash(vec3(i + vec2(0.0, 1.0), 1.0)), hash(vec3(i + 1.0, 1.0)), f.x), f.y); }
void main() {
  vec3 d = normalize(vD);
  float h = max(d.y, 0.0), a = max(dot(normalize(vec3(d.x, 0.0, d.z)), uDawn), 0.0);
  vec3 col = mix(vec3(0.045, 0.075, 0.21), vec3(0.008, 0.014, 0.065), smoothstep(0.12, 0.75, h));
  col = mix(uFog * 1.25, col, smoothstep(-0.02, 0.26, d.y));
  float glow = pow(a, 2.2);
  col += glow * (vec3(0.95, 0.27, 0.15) * exp(-h * 9.0) * 0.85 + vec3(0.42, 0.14, 0.30) * exp(-h * 4.0) * 0.42);
  // stars: one candidate per cell of a cube grid
  vec3 q = d * 85.0, id = floor(q); float s = hash(id);
  if (s > 0.984) { float r = length(fract(q) - 0.5), tw = 0.65 + 0.35 * sin(uTime * 2.0 + s * 900.0);
    col += vec3(0.85, 0.9, 1.0) * smoothstep(0.32, 0.0, r) * tw * (s - 0.984) * 95.0 * smoothstep(0.06, 0.35, h) * (1.0 - glow * 0.6); }
  // moon with soft maria and a halo
  float c = dot(d, uMoon), R = 0.99755;
  vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoon)), my = cross(uMoon, mx); vec2 mp = vec2(dot(d, mx), dot(d, my)) / 0.07;
  col += vec3(0.42, 0.55, 0.95) * (pow(max(c, 0.0), 40.0) * 0.16 + pow(max(c, 0.0), 500.0) * 0.5);
  // thin clouds drifting past it
  float cl = noise(d.xz / (h + 0.22) * vec2(1.6, 4.5) + vec2(uTime * 0.012, 0.0)) * 0.6 + noise(d.xz / (h + 0.22) * vec2(4.0, 11.0) + uTime * 0.02) * 0.4;
  float veil = smoothstep(0.52, 0.85, cl) * smoothstep(0.02, 0.2, h);
  float disc = smoothstep(R - 0.00012, R + 0.00012, c);
  vec3 moon = vec3(1.25, 1.2, 1.02) * (0.78 + 0.22 * smoothstep(0.35, 0.6, noise(mp * 2.3 + 4.0))) * (1.0 - 0.25 * dot(mp, mp));
  col = mix(col, moon, disc);
  col = mix(col, vec3(0.10, 0.13, 0.27) + glow * vec3(0.4, 0.13, 0.1) + pow(max(c, 0.0), 60.0) * 0.3, veil * 0.55);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const dome = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), domeMat);
  const { pos, col } = skyline(seed), town = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  town.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); town.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // drawn after everything solid: this costly shader runs only where the sky really shows
  dome.frustumCulled = town.frustumCulled = false; dome.renderOrder = 4; town.renderOrder = 3;
  group.add(dome, town);
  return { group, dispose() { dome.geometry.dispose(); domeMat.dispose(); town.geometry.dispose(); town.material.dispose(); } };
}

/**
 * The sky for phones: the same picture worked out once per vertex, so a fragment only shows its colour. One mesh and one draw call
 * for a dome, a finer patch around the moon, stars that still twinkle, and the village.
 */
function leanSky(seed, time) {
  const at = [], color = [], star = [], index = [], rnd = rng(seed ^ 0x51a7), v = new THREE.Vector3(), c = [0, 0, 0];
  const disc = new THREE.Vector3(MOON_DIR.x, 0.3, MOON_DIR.z).normalize(), mx = new THREE.Vector3(0, 1, 0).cross(disc).normalize(), my = disc.clone().cross(mx);
  const push = (moon, glint = 0) => { skyColor(v, c, disc, moon); at.push(v.x, v.y, v.z); color.push(...c); star.push(glint, glint && phase, 0); return at.length / 3 - 1; };
  let phase = 0;
  const grid = (rows, columns, point) => {
    const first = at.length / 3;
    rows.forEach((r, j) => { for (let i = 0; i <= columns; i++) push(point(r, i / columns * Math.PI * 2, j)); });
    for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < columns; i++) { const a = first + j * (columns + 1) + i, b = a + columns + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
  };
  const heights = [-1, -0.12, -0.02];           // rows close together near the horizon, where the colours change fast
  for (let i = 0; i <= 30; i++) heights.push(0.985 * (i / 30) ** 1.5);
  grid([...heights, 1], 96, (y, a) => { const r = Math.sqrt(1 - y * y); v.set(Math.cos(a) * r, y, Math.sin(a) * r); return null; });
  const spot = (r, a) => v.copy(disc).multiplyScalar(Math.cos(r)).addScaledVector(mx, Math.sin(r) * Math.cos(a)).addScaledVector(my, Math.sin(r) * Math.sin(a));
  grid([0.0001, 0.018, 0.034, 0.05, 0.062, 0.0695, 0.0705, 0.078, 0.09, 0.106, 0.128, 0.155, 0.19, 0.24], 40, (r, a, j) => { spot(r, a); return j < 6 ? [r * Math.cos(a) / 0.07, r * Math.sin(a) / 0.07] : null; });
  for (let i = 0; i < 520; i++) {
    const y = 0.08 + 0.92 * rnd(), a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y), size = 0.0034, centre = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), glint = rnd() ** 1.6 * 1.5;
    if (centre.dot(disc) > 0.985) continue;
    phase = rnd() * 6.283;
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), up = side.clone().cross(centre);
    v.copy(centre); const mid = push(null, glint * Math.min(1, y * 3) * (1 - 0.6 * dawn(v))), ring = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([p, q]) => { v.copy(centre).addScaledVector(side, p * size).addScaledVector(up, q * size); return push(null); });
    ring.forEach((k, n) => index.push(mid, k, ring[(n + 1) % 4]));
  }
  const { pos, col } = skyline(seed);
  for (let i = 0; i < pos.length; i += 3) { index.push(at.length / 3); at.push(pos[i], pos[i + 1], pos[i + 2]); color.push(col[i], col[i + 1], col[i + 2]); star.push(0, 0, 1); }
  const geometry = new THREE.BufferGeometry(), group = new THREE.Group();
  for (const [name, data, size] of [['position', at, 3], ['color', color, 3], ['aStar', star, 3]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({ depthWrite: true, fog: false, toneMapped: false, side: THREE.DoubleSide, uniforms: { uTime: time },
    // aStar = brightness, phase, 0: position is a direction, infinitely far away / 1: a place in the world
    // w is never exactly 0: a corner straight beside the view (the nadir, whenever one looks level) would make its triangles cover the ground
    vertexShader: `attribute vec3 color, aStar; uniform float uTime; varying vec3 vC;${TONE}
void main() { vC = tone(color + aStar.x * (0.65 + 0.35 * sin(uTime * 2.0 + aStar.y)) * vec3(0.85, 0.9, 1.0)); gl_Position = projectionMatrix * viewMatrix * vec4(position, aStar.z);
  if (abs(gl_Position.w) < 1e-6) gl_Position.w = 1e-6;
  gl_Position.z = min(gl_Position.z, gl_Position.w); }`,
    fragmentShader: 'precision mediump float; varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }' });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 4; group.add(mesh);
  return { group, dispose() { geometry.dispose(); material.dispose(); } };
}
const FOG = new THREE.Color(NIGHT.fog), step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const dawn = d => Math.max(0, (d.x * DAWN_DIR.x + d.z * DAWN_DIR.z) / (Math.hypot(d.x, d.z) || 1)) ** 2.2;
/** What the shader of the full sky does, without the stars and with wider clouds, which vertices can still follow. moon = [x, y] on its disc, or null beside it. */
function skyColor(d, out, disc, moon) {
  const h = Math.max(d.y, 0), glow = dawn(d), c = Math.max(d.dot(disc), 0), fade = step(-0.02, 0.26, d.y), high = step(0.12, 0.75, h);
  const cu = d.x / (h + 0.22), cv = d.z / (h + 0.22), cloud = (u, v, seed) => noise(u / 64, v / 64, 64, 64, seed);
  const veil = step(0.47, 0.78, cloud(cu * 1.5, cv * 2.6, 301) * 0.65 + cloud(cu * 2.8, cv * 4.6, 302) * 0.35) * step(0.02, 0.2, h) * 0.55;
  const base = [[0.045, 0.008], [0.075, 0.014], [0.21, 0.065]], fog = [FOG.r, FOG.g, FOG.b], warm = [0.95 * 0.85, 0.27 * 0.85, 0.15 * 0.85], pink = [0.42 * 0.42, 0.14 * 0.42, 0.3 * 0.42], halo = [0.42, 0.55, 0.95], veiled = [[0.1, 0.4], [0.13, 0.13], [0.27, 0.1]];
  for (let k = 0; k < 3; k++) {
    let v = fog[k] * 1.25 * (1 - fade) + (base[k][0] * (1 - high) + base[k][1] * high) * fade;
    v += glow * (warm[k] * Math.exp(-h * 9) + pink[k] * Math.exp(-h * 4)) + halo[k] * (c ** 40 * 0.16 + c ** 500 * 0.5);
    if (moon) v = [1.25, 1.2, 1.02][k] * (0.78 + 0.22 * step(0.35, 0.6, cloud(moon[0] * 2.3 + 4, moon[1] * 2.3 + 4, 303))) * (1 - 0.25 * (moon[0] ** 2 + moon[1] ** 2));
    out[k] = v * (1 - veil) + (veiled[k][0] + glow * veiled[k][1] + c ** 60 * 0.3) * veil;
  }
}

/** Unlit silhouettes on a ring around the map: hills, village roofs, palms and one mosque in front of the dawn. Returns { pos, col } of its triangles. */
function skyline(seed) {
  const pos = [], col = [], rnd = rng(seed ^ 0x9e37), C = WORLD / 2;
  const far = new THREE.Color('#33406f'), mid = new THREE.Color('#222c52'), near = new THREE.Color('#18203e'), lit = new THREE.Color('#ffb255');
  const shape = (ang, r, pts, c, z = 0) => {     // convex polygon standing on the ring, x = along it in metres
    const ca = Math.cos(ang), sa = Math.sin(ang), P = pts.map(([x, y]) => [C + ca * (r + z) - sa * x, y, C + sa * (r + z) + ca * x]);
    for (let i = 1; i + 1 < P.length; i++) for (const p of [P[0], P[i], P[i + 1]]) { pos.push(...p); col.push(c.r, c.g, c.b); }
  };
  const rect = (ang, r, x, y, w, h, c, z) => shape(ang, r, [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y + h], [x - w / 2, y + h]], c, z);
  const round = (ang, r, x, y, w, h, c, z) => { const p = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI; p.push([x + Math.cos(a) * w / 2 * (1 + 0.12 * Math.sin(a * 2) ** 2), y + Math.sin(a) ** 0.85 * h]); } shape(ang, r, p, c, z); };

  for (let i = 0; i < 60; i++) {                  // hills
    const a = i / 60 * Math.PI * 2, h = k => 7 + 5 * Math.sin(k * 0.47 + 1) + 4 * Math.sin(k * 0.21) + 2 * Math.sin(k * 1.3), w = Math.PI * 2 / 60 * 125 / 2 + 0.2;
    shape(a, 125, [[-w, -2], [w, -2], [w, h(i + 1 === 60 ? 0 : i + 1)], [-w, h(i)]], far);
  }
  const mosque = Math.atan2(DAWN_DIR.z, DAWN_DIR.x) + 0.12;
  for (let i = 0; i < 44; i++) {
    const a = (i + rnd() * 0.6) / 44 * Math.PI * 2, off = Math.abs(Math.atan2(Math.sin(a - mosque), Math.cos(a - mosque)));
    if (off < 0.24) continue;
    const r = 78 + rnd() * 14, w = 5 + rnd() * 5, h = 3.4 + rnd() * 2.6;
    if (rnd() < 0.3) palm(shape, a, r - 6, near, rnd);
    rect(a, r, 0, -1, w, h + 1, mid); shape(a, r, [[-w * 0.6, h], [w * 0.6, h], [w * 0.28, h + 1.7], [-w * 0.28, h + 1.7]], near);
    for (let k = 0; k < 3; k++) if (rnd() < 0.42) rect(a, r, (k - 1) * w * 0.27, h - 1.7, 0.8, 0.95, lit, -0.6);
  }
  const m = (x, y, w, h, c = near, z = 0) => rect(mosque, 82, x, y, w, h, c, z);
  m(0, -1, 17, 8); m(0, 7, 9, 1.6); round(mosque, 82, 0, 8.5, 8.4, 6, near); m(0, 14, 0.25, 1.9);
  for (const x of [-6.4, 6.4]) round(mosque, 82, x, 7, 3.6, 2.6, near);
  for (const x of [-11.5, 11.5]) {                // minarets
    m(x, -1, 2, 17); m(x, 15.6, 2.9, 0.6); m(x, 16, 1.5, 3); round(mosque, 82, x, 19, 1.9, 2.4, near); m(x, 21, 0.18, 1.4); m(x, 16.5, 0.7, 1.7, lit, -0.6);
  }
  for (const x of [-6, -3, 0, 3, 6]) { m(x, 1.4, 1.2, 2.6, lit, -0.6); round(mosque, 82, x, 4, 1.2, 0.8, lit, -0.6); }
  const moonlet = new THREE.Color('#ffd98a'), ring = [];
  for (let i = 0; i <= 10; i++) { const a = -0.9 + i / 10 * 4.9; ring.push([a, 0.75]); }
  for (let i = 0; i < 10; i++) { const p = k => [Math.cos(ring[k][0]) * 0.85, 16.6 + Math.sin(ring[k][0]) * 0.85], q = k => [Math.cos(ring[k][0]) * 0.55 + 0.12, 16.6 + Math.sin(ring[k][0]) * 0.55 + 0.1]; shape(mosque, 82, [p(i), p(i + 1), q(i + 1), q(i)], moonlet); }

  return { pos, col };
}
function palm(shape, a, r, c, rnd) {
  const h = 7 + rnd() * 4, lean = (rnd() - 0.5) * 2, x = 6 * (rnd() - 0.5);
  shape(a, r, [[x - 0.2, -1], [x + 0.2, -1], [x + lean + 0.12, h], [x + lean - 0.12, h]], c);
  for (let i = 0; i < 8; i++) {
    const q = i / 8 * Math.PI * 2 + 0.3, dx = Math.cos(q) * 2.6, dy = Math.sin(q) * 1.1;
    shape(a, r, [[x + lean, h + 0.15], [x + lean + dx * 0.55, h + dy + 0.75], [x + lean + dx, h + dy - 0.75], [x + lean + dx * 0.5, h + dy + 0.3]], c);
  }
}
