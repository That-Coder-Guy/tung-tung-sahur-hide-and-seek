// Dust clouds and grit: points on closed-form paths, worked out in the vertex shader. One draw call, no work per frame. And the haze after a slam:
// a few wavy curtains around the camera that things stand in front of or behind, so what is near stays clear and the far end of the room is gone.
import * as THREE from '../../vendor/three.module.min.js';
import { STOREY_H, WORLD } from '../shared/constants.js';

/** lightGrid.uniforms.uLgRadiance may be one texture or one layer per storey. */
export function createDust(lightGrid, { capacity = 700, low = false } = {}) {
  const g = new THREE.BufferGeometry(), a = new Float32Array(capacity * 4).fill(-99), b = new Float32Array(capacity * 4), c = new Float32Array(capacity * 4), A = new THREE.BufferAttribute(a, 4), B = new THREE.BufferAttribute(b, 4), C = new THREE.BufferAttribute(c, 4);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3));
  g.setAttribute('aFrom', A); g.setAttribute('aVel', B); g.setAttribute('aLook', C);        // from.xyz, born | vel.xyz, life | size (< 0 = grit), grey, floor y, 2 * floor(density * 20) + seed
  for (const q of [A, B, C]) q.setUsage(THREE.DynamicDrawUsage);
  const grid = lightGrid?.uniforms?.uLgRadiance ?? { value: null }, layers = grid.value?.isDataArrayTexture ? grid.value.image.depth : 0;
  const u = { uTime: { value: 0 }, uScale: { value: 600 }, uGrid: grid };
  const lampAt = p => `textureLod(uGrid, ${layers ? `vec3(${p}.xz / ${WORLD.toFixed(1)}, clamp(floor(${p}.y / ${STOREY_H.toFixed(1)} + 0.02), 0.0, ${(layers - 1).toFixed(1)}))` : `${p}.xz / ${WORLD.toFixed(1)}`}, 0.0).rgb`, sampler = `uniform mediump ${layers ? 'sampler2DArray' : 'sampler2D'} uGrid;`;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u,
    vertexShader: `attribute vec4 aFrom, aVel, aLook; uniform float uTime, uScale; ${sampler} varying vec4 vC; varying vec2 vKind;
void main() {
  float t = uTime - aFrom.w, k = t / aVel.w, seed = fract(aLook.w), thick = floor(aLook.w * 0.5) * 0.05; vec3 p; float size; bool grit = aLook.x < 0.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec4(0.0); vKind = vec2(0.0);
  if (t < 0.0 || k > 1.0) return;
  if (grit) { p = aFrom.xyz + aVel.xyz * t; p.y -= 5.75 * t * t; if (p.y < aLook.z) return; size = -aLook.x; }
  else {                       // shot out, slowed down by the air, then drifting and sinking to the floor
    float s = (1.0 - exp(-3.2 * t)) / 3.2; p = aFrom.xyz + aVel.xyz * s;
    p += vec3(sin(seed * 40.0 + t * 0.7), 0.0, cos(seed * 57.0 + t * 0.6)) * min(t, 3.0) * 0.07; p.y -= 0.035 * t * t + 0.05 * t; p.y = max(p.y, aLook.z + 0.10 + 0.12 * seed);
    size = aLook.x * (0.4 + 1.25 * sqrt(k));
  }
  vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(uScale * size / -mv.z, ${low ? '190.0' : '420.0'});
  vec3 lamp = ${lampAt('p')}, light = lamp * 0.40 + vec3(0.25, 0.25, 0.28);
  float fade = grit ? 1.0 : thick * smoothstep(0.0, 0.07, k) * (1.0 - k) * (1.0 - k * k) * clamp((-mv.z - 0.7) * 0.5, 0.0, 1.0);
  vC = vec4(light * abs(aLook.y) * (aLook.y < 0.0 ? vec3(0.42, 0.75, 0.3) : vec3(1.0, 0.95, 0.88)), fade); vKind = vec2(grit ? 1.0 : 0.0, seed);
}`,
    fragmentShader: `precision mediump float; varying vec4 vC; varying vec2 vKind;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q), al;
  if (vKind.x > 0.5) { if (abs(q.x) + abs(q.y * 1.4) > 1.0) discard; al = 1.0; }
  else { float w = sin(q.x * 5.0 + vKind.y * 17.0) * sin(q.y * 4.0 + vKind.y * 31.0); al = clamp(1.0 - r * (1.05 + 0.35 * w), 0.0, 1.0); al *= al; }
  gl_FragColor = vec4(vC.rgb, al * vC.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}` });
  const points = new THREE.Points(g, m); points.frustumCulled = false; points.renderOrder = 6; points.visible = false; points.name = 'dust';
  // ---- the haze ----
  const v = { uTime: u.uTime, uGrid: grid, uThick: { value: 0 }, uLow: { value: 0 }, uFloor: { value: 0 } }, GX = low ? 9 : 16, GY = low ? 6 : 10, far = low ? [5.6, 2.7, 1.25] : [8, 4.6, 2.6, 1.3], vp = [], vi = [];
  for (const d of far) { const at = vp.length / 3; for (let y = 0; y <= GY; y++) for (let x = 0; x <= GX; x++) vp.push(x / GX * 2 - 1, y / GY * 2 - 1, d); for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) { const i = at + x + y * (GX + 1); vi.push(i, i + 1, i + GX + 2, i, i + GX + 2, i + GX + 1); } }
  const vg = new THREE.BufferGeometry(); vg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vp), 3)); vg.setIndex(vi);
  const vm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: v,
    vertexShader: `uniform float uTime, uThick, uLow, uFloor; ${sampler} varying vec4 vC;
void main() {
  float d = position.z; vec3 e = vec3((position.xy * 1.02 + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) * d / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -d); mat3 back = transpose(mat3(viewMatrix)); vec3 w = cameraPosition + back * e;
  vec3 q = w * 1.7 + vec3(uTime * 0.5, -uTime * 0.35, d); float n = sin(q.x + 1.3 * sin(q.y * 1.1 + q.z)) * sin(q.z * 0.9 + 1.1 * sin(q.x * 0.8 - q.y)), m = sin(q.y * 2.1 + q.x * 1.7 + 2.0 * n) * 0.5;
  e *= 1.0 + 0.16 * n + 0.07 * m; w = cameraPosition + back * e; gl_Position = projectionMatrix * vec4(e, 1.0);
  float h = clamp((w.y - uFloor) / 2.7, 0.0, 1.0), a = uThick * (0.72 + 0.28 * n + 0.2 * m) * mix(1.0, clamp(1.25 - 1.5 * h, 0.0, 1.0), uLow);
  vec3 lamp = ${lampAt('w')}; vC = vec4((lamp * 0.46 + vec3(0.12, 0.13, 0.17)) * vec3(1.0, 0.95, 0.87) * (1.0 + 0.1 * m), clamp(a, 0.0, 0.8));
}`,
    fragmentShader: `precision mediump float; varying vec4 vC;
void main() {
  gl_FragColor = vC;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}` });
  const veil = new THREE.Mesh(vg, vm); veil.frustumCulled = false; veil.renderOrder = 5; veil.visible = false; veil.name = 'haze'; const slams = [];
  /** The haze of a slam at (x, floor, z): comes with the wave (metres per second), stands for a second and sinks. reach = where the wave ends. */
  const slam = (x, y, z, reach, speed = 12) => { slams.push({ x, y, z, reach, speed, t: u.uTime.value }); if (slams.length > 4) slams.shift(); };
  let air = 1;                                             // 0 = the camera is outdoors: there the curtains would cut the walls of the house in hard lines, and the wind takes the dust away
  function haze(eye) {
    let most = 0, sunk = 0, floor = 0;
    for (let i = slams.length - 1; i >= 0; i--) {
      const s = slams[i], d = Math.hypot(eye.x - s.x, eye.z - s.z), t = u.uTime.value - s.t - Math.min(d, s.reach) / s.speed - 0.12; if (u.uTime.value - s.t > 6) { slams.splice(i, 1); continue; } if (t < 0) continue;
      const dy = eye.y - s.y, near = Math.min(1, Math.max(0, (s.reach + 1.5 - d) / 3)) * (dy > -0.2 && dy < STOREY_H ? 1 : dy > -STOREY_H && dy < STOREY_H * 2 ? 0.45 : 0), rise = Math.min(1, t / 0.22), fall = t < 0.95 ? 1 : Math.max(0, 1 - (t - 0.95) / 2.6), a = near * rise * fall * fall * (3 - 2 * fall);
      if (a > most) { most = a; sunk = Math.min(1, Math.max(0, (t - 0.7) / 1.4)); floor = Math.max(0, Math.floor((eye.y + 0.1) / STOREY_H)) * STOREY_H; }
    }
    veil.visible = most * air > 0.01; v.uThick.value = most * air * (low ? 0.54 : 0.48); v.uLow.value = sunk; v.uFloor.value = floor; return most;
  }
  const size = new THREE.Vector2(); points.onBeforeRender = (r, s, camera) => { u.uScale.value = r.getDrawingBufferSize(size).y / 2 * camera.projectionMatrix.elements[5]; };
  let next = 0, until = 0, dirty = false;
  /** size < 0: grit; grey < 0: leaves; thick 0..1 = opacity of a puff. */
  const put = (x, y, z, vx, vy, vz, life, size, grey, floor, delay = 0, thick = 0.62) => {
    const i = next * 4; next = (next + 1) % capacity; a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = u.uTime.value + delay; b[i] = vx; b[i + 1] = vy; b[i + 2] = vz; b[i + 3] = life; c[i] = size; c[i + 1] = grey; c[i + 2] = floor; c[i + 3] = 2 * Math.floor(thick * 20) + next * 0.618 % 1;
    dirty = true; until = Math.max(until, u.uTime.value + delay + life);
  };
  return { points, veil, put, slam, clear() { slams.length = 0; a.fill(-99); dirty = true; until = 0; }, update(dt, eye, indoors = true) { u.uTime.value += dt; air = Math.min(1, Math.max(0, air + (indoors ? dt : -dt) * 5)); if (slams.length && eye) haze(eye); else veil.visible = false; if (dirty) { dirty = false; A.needsUpdate = B.needsUpdate = C.needsUpdate = true; } points.visible = u.uTime.value < until; }, dispose() { g.dispose(); m.dispose(); vg.dispose(); vm.dispose(); } };
}
