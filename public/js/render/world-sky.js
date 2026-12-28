// Pre-dawn sky: gradient dome with stars, a big moon, coral dawn glow, and a village skyline with its mosque.
import * as THREE from '../../vendor/three.module.min.js';
import { WORLD, rng } from '../shared/constants.js';
import { MOON_DIR, DAWN_DIR, NIGHT } from './lighting.js';

export function createSky(seed, time) {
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
  const town = skyline(seed);
  // drawn after everything solid: this costly shader runs only where the sky really shows
  dome.frustumCulled = false; dome.renderOrder = 4; town.renderOrder = 3;
  group.add(dome, town);
  return { group, dispose() { dome.geometry.dispose(); domeMat.dispose(); town.geometry.dispose(); town.material.dispose(); } };
}

/** Unlit silhouettes on a ring around the map: hills, village roofs, palms and one mosque in front of the dawn. */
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

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  mesh.frustumCulled = false;
  return mesh;
}
function palm(shape, a, r, c, rnd) {
  const h = 7 + rnd() * 4, lean = (rnd() - 0.5) * 2, x = 6 * (rnd() - 0.5);
  shape(a, r, [[x - 0.2, -1], [x + 0.2, -1], [x + lean + 0.12, h], [x + lean - 0.12, h]], c);
  for (let i = 0; i < 8; i++) {
    const q = i / 8 * Math.PI * 2 + 0.3, dx = Math.cos(q) * 2.6, dy = Math.sin(q) * 1.1;
    shape(a, r, [[x + lean, h + 0.15], [x + lean + dx * 0.55, h + dy + 0.75], [x + lean + dx, h + dy - 0.75], [x + lean + dx * 0.5, h + dy + 0.3]], c);
  }
}
