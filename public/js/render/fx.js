// Effects: pooled billboards and tumbling chips (one draw call each), ground pings with beams, call waves,
// comic text, reveal markers, the alarm-clock decoy and the ground slam. Everything is preallocated; nothing is created per hit
// except the first use of a given piece of text.
import { CALL, SLAM, WORLD, STOREY_H, SLAB_H, GRID, MAX_STOREYS, storeyAt, clamp } from '../shared/constants.js';
import { ITEM } from '../shared/arms.js';
import { applyLightGrid } from './lighting.js';
import { TAU, clamp01, mix, smooth, easeOut, hashString, bake, canvas, canvasTexture } from './anim.js';

const PUFF = 0, STAR = 1, DROP = 2, SPARK = 3, RAYS = 4;        // billboard shapes, see SPRITE_FRAG
const MAX_SPRITES = 380, MAX_CHIPS = 150, MAX_CLODS = 90, MAX_PINGS = 24, MAX_WAVES = 6;
const INK = '#120818';
const SLAM_WORD = 'TUNG!!!', SLAM_COLOR = '#ff3044', HIT_COLOR = '#ff3d9a', BEAT_COLORS = ['#17c8b8', '#6a2be8', '#ff3d9a'];      // the sticker colours of style.css
const rand = (a, b) => a + Math.random() * (b - a), pickOf = list => list[Math.floor(Math.random() * list.length)];

const SPRITE_VERT = `
attribute vec3 iPos; attribute vec4 iLook; attribute vec4 iTint;   // iLook = size, spin, shape, stretch
varying vec2 vUv; varying vec4 vTint; varying float vShape;
void main() {
  vUv = position.xy * 2.0; vTint = iTint; vShape = iLook.z;
  float c = cos(iLook.y), s = sin(iLook.y);
  vec2 p = position.xy * vec2(iLook.x, iLook.x * iLook.w);
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  mv.xy += vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  gl_Position = projectionMatrix * mv;
}`;
const SPRITE_FRAG = `
precision mediump float;
varying vec2 vUv; varying vec4 vTint; varying float vShape;
void main() {
  float r = length(vUv), a;
  if (vShape < 0.5) a = smoothstep(1.0, 0.15, r) * 0.8;                                     // soft puff
  else if (vShape < 1.5) {                                                                  // five-pointed star
    float t = abs(fract(atan(vUv.x, vUv.y) / 1.2566371 + 0.5) - 0.5) * 1.2566371;           // angle from the nearest tip
    vec2 p = r * vec2(cos(t), sin(t)) - vec2(0.95, 0.0), edge = 0.42 * vec2(0.809, 0.588) - vec2(0.95, 0.0);
    a = smoothstep(-0.04, 0.0, (p.x * edge.y - p.y * edge.x) / -length(edge));
  } else if (vShape < 2.5) a = smoothstep(1.0, 0.85, r);                                    // round drop
  else if (vShape < 3.5) a = smoothstep(1.0, 0.0, abs(vUv.x) * 2.2 + abs(vUv.y));           // tapered spark
  else { float t = abs(fract(atan(vUv.x, vUv.y) * 1.2732395) - 0.5) * 2.0; a = smoothstep(1.0, 0.1, r) * (0.18 + 0.82 * smoothstep(0.35, 0.62, t * (0.7 + 0.3 * r))); }        // eight rays of a halo
  if (a * vTint.a < 0.004) discard;
  gl_FragColor = vec4(vTint.rgb, a * vTint.a);
  #include <colorspace_fragment>
}`;

// Rings, waves and scars lie on a floor and end where it ends: uFloor has one layer per storey, 1 where there is something to stand on.
const ON_FLOOR = `
precision mediump sampler2DArray;
uniform sampler2DArray uFloor; varying highp vec3 vOn;
bool offFloor() { return vOn.z > 0.5 && texture(uFloor, vec3(vOn.xy, floor(vOn.z + 0.5))).r < 0.5; }`;
const onFloor = (x, y, z) => `vOn = vec3(${x} * ${(1 / WORLD).toFixed(5)}, ${z} * ${(1 / WORLD).toFixed(5)}, floor((${y} + 0.35) / ${STOREY_H.toFixed(1)}));`;

// Pings: a flat ring on the floor and an upright beam share the same per-instance data.
const PING_VERT = `
attribute vec4 iSpot; attribute vec4 iTint; attribute vec2 iBase;    // iSpot = x, z, radius, age 0..1; iBase = height of the floor, height of the beam
varying vec2 vUv; varying vec4 vTint; varying float vAge; varying highp vec3 vOn;
void main() {
  vUv = uv * 2.0 - 1.0; vTint = iTint; vAge = iSpot.w;
#ifdef BEAM
  vec3 centre = vec3(iSpot.x, iBase.x, iSpot.y), side = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - centre));
  float far = clamp(distance(cameraPosition, centre) / 14.0, 1.0, 2.6);        // stays readable from across the yard
  vec3 p = centre + side * position.x * 0.8 * far + vec3(0.0, uv.y * iBase.y, 0.0);
#else
  vec3 p = vec3(iSpot.x + position.x * 2.0 * iSpot.z, iBase.x + 0.05, iSpot.y - position.y * 2.0 * iSpot.z);
  ${onFloor('p.x', 'iBase.x', 'p.z')}
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const PING_FRAG = `
precision mediump float;
varying vec2 vUv; varying vec4 vTint; varying float vAge;
${ON_FLOOR}
void main() {
  float a, fade = 1.0 - smoothstep(0.55, 1.0, vAge);
#ifdef BEAM
  float up = vUv.y * 0.5 + 0.5, x = abs(vUv.x);
  a = (exp(-x * x * 9.0) * 0.45 + exp(-x * x * 160.0)) * pow(1.0 - up, 1.6) * smoothstep(0.0, 0.12, vAge) * fade;
#else
  if (offFloor()) discard;
  float r = length(vUv), grow = 1.0 - pow(1.0 - vAge, 2.5);
  float ring = 0.0;
  for (int i = 0; i < 3; i++) {
    float front = grow - float(i) * 0.22;
    if (front > 0.0) ring += smoothstep(0.075, 0.0, abs(r - front)) * (1.0 - float(i) * 0.3);
  }
  a = (ring + smoothstep(grow, 0.0, r) * 0.22) * fade * step(r, 1.0);
#endif
  if (a * vTint.a < 0.004) discard;
  gl_FragColor = vec4(vTint.rgb, a * vTint.a);
  #include <colorspace_fragment>
}`;

const WAVE_VERT = `
varying vec2 vUv; varying highp vec3 vOn; uniform float uBase;
void main() { vUv = uv; vec4 p = modelMatrix * vec4(position, 1.0); ${onFloor('p.x', 'uBase', 'p.z')} gl_Position = projectionMatrix * viewMatrix * p; }`;
const WAVE_FRAG = `
precision mediump float;
uniform float uAge; uniform vec3 uColor; varying vec2 vUv;
${ON_FLOOR}
void main() {
  if (offFloor()) discard;
  float bands = 0.65 + 0.35 * sin(vUv.x * 6.2831853 * 24.0);
  float a = pow(1.0 - vUv.y, 2.0) * bands * 0.6 * (1.0 - smoothstep(0.35, 1.0, uAge));
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

// Burns and bullet holes on any surface: quads that lie flat on a normal.
const MARK_VERT = `
attribute vec4 iSpot; attribute vec4 iNormal; attribute vec2 iKind;                     // iSpot = place, size; iNormal = way out, turn; iKind = 0 burn / 1 hole, alpha
varying vec2 vP; varying vec2 vKind; varying float vSeed;
void main() {
  vec3 n = iNormal.xyz, a = normalize(abs(n.y) > 0.9 ? cross(n, vec3(1.0, 0.0, 0.0)) : cross(vec3(0.0, 1.0, 0.0), n)), b = cross(n, a);
  float c = cos(iNormal.w), s = sin(iNormal.w); vP = position.xy * 2.0; vKind = iKind; vSeed = iNormal.w; vec2 q = vec2(vP.x * c - vP.y * s, vP.x * s + vP.y * c) * iSpot.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(iSpot.xyz + a * q.x + b * q.y + n * 0.012, 1.0);
}`;
const MARK_FRAG = `
precision mediump float;
varying vec2 vP; varying vec2 vKind; varying float vSeed;
void main() {
  float r = length(vP), t = atan(vP.y, vP.x), a; vec3 c = vec3(0.02, 0.014, 0.012);
  if (vKind.x < 0.5) { float ray = 0.78 + 0.13 * sin(t * 7.0 + vSeed * 3.0) + 0.09 * sin(t * 13.0 - vSeed * 5.0); a = smoothstep(ray, ray * 0.35, r) * 0.82 + smoothstep(1.0, 0.7, r) * 0.12; c = mix(vec3(0.16, 0.08, 0.035), c, smoothstep(0.75, 0.3, r)); }
  else { float edge = 0.82 + 0.15 * sin(t * 5.0 + vSeed * 4.0); a = smoothstep(edge, edge - 0.12, r); c = mix(c, vec3(0.62, 0.55, 0.46), smoothstep(0.42, 0.5, r)); }
  if (a * vKind.y < 0.01) discard;
  gl_FragColor = vec4(c, a * vKind.y);
  #include <colorspace_fragment>
}`;

// The ground slam: one ground quad (flash, crater, cracks, shock ring) and one wall of dust, both driven by the age of the impact.
// The bright edge is exactly where the host's wave is: age * SLAM.speed metres from the centre.
const SCAR_R = 5.2, SCAR_SECONDS = 14, WAVE_SECONDS = SLAM.radius / SLAM.speed, GROUND_EDGE = 0.6;
const SLAM_NOISE = `
highp float hash(highp vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
highp float noise(highp vec2 p) {
  highp vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`;
const GROUND_VERT = `
varying vec2 vP; varying highp vec3 vOn; uniform float uReach, uBase;
void main() { vP = position.xy * 2.0 * uReach; vec4 p = modelMatrix * vec4(vP.x, 0.0, -vP.y, 1.0); ${onFloor('p.x', 'uBase', 'p.z')} gl_Position = projectionMatrix * viewMatrix * p; }`;
const GROUND_FRAG = `
uniform float uAge, uFront, uRing, uScar, uSoil; uniform sampler2D uMap; varying vec2 vP;   // uMap: r = cracks, g = their glow, b = loose soil
${ON_FLOOR}
${SLAM_NOISE}
void main() {
  if (offFloor()) discard;
  float r = length(vP), d = uFront - r, soft = fwidth(r);
#ifdef LEAN
  float n = 0.6;
#else
  float n = noise(vP * 3.0);
#endif
  vec3 light = vec3(0.0); float cover = 0.0;
  if (r < ${SCAR_R.toFixed(1)}) {
    vec3 map = texture2D(uMap, vP / ${(SCAR_R * 2).toFixed(1)} + 0.5).rgb * smoothstep(0.0, 0.5, d) * uScar;
    cover = max(map.r * 0.9, map.b * uSoil);
    light += mix(vec3(0.095, 0.065, 0.045), vec3(0.05, 0.022, 0.012), map.r) * cover;                       // paint, premultiplied
    light += vec3(1.0, 0.27, 0.05) * map.g * (1.6 * exp(-uAge * 0.9) + 0.25 * exp(-uAge * 0.3));             // embers in the cracks
  }
  light += vec3(1.0, 0.75, 0.42) * exp(-uAge * 8.0) * exp(-r * r * 0.12) * 1.5;                             // the flash
  float edge = smoothstep(-soft, soft * 0.5, d) * smoothstep(0.42 + soft * 3.0, 0.16, d);                   // the line to jump
  float wake = step(0.0, d) * exp(-d * 1.1) * (0.35 + 0.65 * n);
  light += uRing * (vec3(1.0, 0.86, 0.55) * edge * 1.3 + vec3(1.0, 0.33, 0.06) * wake * 0.75);
  cover = max(cover, uRing * max(edge, wake * 0.45));
  if (cover < 0.004 && light.r < 0.004) discard;
  gl_FragColor = vec4(light, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.a = min(cover, 1.0);
}`;
const FRONT_VERT = `
attribute vec3 iLayer;                                               // metres behind the front, height, 0 = glowing lip / 1 = dust
uniform float uFront, uBase; varying vec2 vUv; varying float vDust, vR; varying highp vec3 vOn;
${SLAM_NOISE}
void main() {
  float r = max(0.02, uFront - iLayer.x), rise = min(1.0, uFront * 0.6), bump = noise(position.xz * (3.0 + iLayer.x * 5.0) + uFront * 0.7);
  vUv = uv; vDust = iLayer.z; vR = r;
  float y = position.y * iLayer.y * rise * mix(1.0, 0.45 + 1.1 * bump, iLayer.z);
  r += position.y * 0.22 * iLayer.z * (bump - 0.7);
  vec4 p = modelMatrix * vec4(position.x * r, y, position.z * r, 1.0);
  ${onFloor('p.x', 'uBase', 'p.z')}
  gl_Position = projectionMatrix * viewMatrix * p;
}`;
const FRONT_FRAG = `
precision mediump float;
uniform float uRing; uniform highp float uAge; varying highp vec2 vUv; varying float vDust, vR;
${ON_FLOOR}
${SLAM_NOISE}
void main() {
  if (offFloor()) discard;
  float up = vUv.y, a; vec3 color;
  if (vDust < 0.5) { a = pow(1.0 - up, 0.8) * (0.8 + 0.2 * sin(vUv.x * 471.0)); color = mix(vec3(1.0, 0.3, 0.04), vec3(1.0, 0.93, 0.66), pow(1.0 - up, 2.0)); }
  else {
    highp vec2 q = vec2(vUv.x * 6.2832 * max(1.0, floor(vR + 1.0)), up * 1.6 - uAge * 2.2);
#ifdef LEAN
    float n = noise(q * vec2(1.9, 1.8));
#else
    float n = noise(q * vec2(1.4, 1.5)) * 0.65 + noise(q * vec2(3.7, 3.1)) * 0.35;
#endif
    a = smoothstep(up * 0.85, up * 0.85 + 0.35, n) * smoothstep(1.0, 0.55, up) * 0.85;
    color = mix(vec3(1.0, 0.36, 0.09), vec3(0.4, 0.33, 0.28), smoothstep(0.0, 0.55, up + n * 0.25));          // lit from below by the ring
  }
  a *= uRing;
  if (a < 0.004) discard;
  gl_FragColor = vec4(color, a);
  #include <colorspace_fragment>
}`;

/** The scar of a slam as data, N pixels wide: jagged cracks (red), a blurred halo around them (green) and a rough crater floor (blue). */
function paintScar(N) {
  const el = canvas(N, N), ctx = el.getContext('2d'), M = N / 2 / SCAR_R;      // pixels per metre
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, N, N);
  ctx.translate(N / 2, N / 2); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = ctx.lineJoin = 'round';
  const soil = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.6 * M);
  soil.addColorStop(0, 'rgba(0,0,255,1)'); soil.addColorStop(0.62, 'rgba(0,0,255,.8)'); soil.addColorStop(1, 'rgba(0,0,255,0)');
  ctx.fillStyle = soil; ctx.beginPath();
  for (let i = 0; i < 40; i++) { const a = i / 40 * TAU, r = rand(1.15, 1.6) * M; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  ctx.fill();
  const cracks = [];                                                                      // [{ points: [[x, y, width]] }]
  const grow = (x, y, a, width, left) => {
    const points = [[x, y, width]];
    while (left > 0 && width > 0.006) {
      const step = rand(0.12, 0.34);
      a += rand(-0.34, 0.34); x += Math.cos(a) * step; y += Math.sin(a) * step; left -= step; width *= rand(0.86, 0.97);
      points.push([x, y, width]);
      if (Math.random() < 0.2 && left > 0.6) grow(x, y, a + (Math.random() < 0.5 ? -1 : 1) * rand(0.7, 1.25), width * 0.6, left * rand(0.2, 0.45));
      a = mix(a, Math.atan2(y, x), 0.35);                                                 // always tending outwards
    }
    cracks.push(points);
  };
  for (let i = 0; i < 13; i++) { const a = (i + rand(-0.3, 0.3)) / 13 * TAU; grow(Math.cos(a) * 0.12, Math.sin(a) * 0.12, a, rand(0.02, 0.045), rand(1.8, 4.2)); }
  const stroke = (color, wide, extra) => {
    ctx.strokeStyle = color;
    for (const points of cracks) for (let i = 1; i < points.length; i++) {
      ctx.lineWidth = (points[i][2] * wide + extra) * M;
      ctx.beginPath(); ctx.moveTo(points[i - 1][0] * M, points[i - 1][1] * M); ctx.lineTo(points[i][0] * M, points[i][1] * M); ctx.stroke();
    }
  };
  stroke('#f00', 1, 0);
  for (const [alpha, wide, extra] of [[0.6, 0.45, 0], [0.12, 1.2, 0.02], [0.045, 1.8, 0.09]]) stroke(`rgba(0,255,0,${alpha})`, wide, extra);
  return el;
}

const lettered = () => [...globalThis.document?.fonts ?? []].some(f => /Titan One/.test(f.family) && f.status === 'loaded');
/** A word like the captions of the interface, yellow with a thick black edge, on a flat jagged sticker; `scale` shrinks the picture. */
function paintComicText(text, color, scale) {
  const px = 150, font = `400 ${px}px "Titan One", Impact, "Arial Black", system-ui, sans-serif`, probe = canvas(1, 1).getContext('2d');
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width) + 220, h = 340, el = canvas(Math.round(w * scale), h * scale), ctx = el.getContext('2d');
  ctx.scale(el.width / w, scale);
  const burst = (size, fill) => {
    ctx.fillStyle = fill; ctx.beginPath();
    for (let i = 0; i < 28; i++) {
      const r = size * (i % 2 ? 0.72 : 0.92 + 0.08 * Math.sin(i * 5.3)), a = i / 28 * TAU;
      ctx.lineTo(w / 2 + Math.cos(a) * r * w / 2, h / 2 + Math.sin(a) * r * h / 2);
    }
    ctx.closePath(); ctx.fill();
  };
  ctx.translate(0, 9); burst(0.96, INK); ctx.translate(0, -15); burst(0.96, INK); burst(0.88, color); ctx.translate(0, 6);
  ctx.translate(w / 2, h / 2); ctx.rotate(-0.07);
  ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = 34; ctx.strokeStyle = INK; ctx.strokeText(text, 0, 14); ctx.strokeText(text, 0, 4);
  ctx.fillStyle = '#ffe11a'; ctx.fillText(text, 0, 4);
  return el;
}

/** Map-pin with a staring eye: "Sahur can see you". */
function paintMarker() {
  const el = canvas(256, 320), ctx = el.getContext('2d');
  const pin = (r, tip, fill) => {
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(128, 120, r, 0.82 * Math.PI, 2.18 * Math.PI); ctx.lineTo(128, tip); ctx.closePath(); ctx.fill();
  };
  pin(112, 312, '#1a1022'); pin(98, 288, '#ff4d2e');
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(46, 122); ctx.quadraticCurveTo(128, 34, 210, 122); ctx.quadraticCurveTo(128, 210, 46, 122); ctx.fill();
  for (const [r, c] of [[36, '#5a270c'], [22, '#0c0402']]) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(128, 122, r, 0, TAU); ctx.fill(); }
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(114, 108, 9, 0, TAU); ctx.fill();
  return el;
}

function buildClock(THREE) {
  const red = '#e2402f', brass = '#f2c14e', dark = '#2a1c22', S = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h), flat = [Math.PI / 2, 0, 0];
  const parts = [
    { g: new THREE.CylinderGeometry(0.13, 0.13, 0.085, 28), at: [0, 0.18, 0], rot: flat, color: red },
    { g: new THREE.TorusGeometry(0.045, 0.009, 7, 16, Math.PI), at: [0, 0.345, 0], color: dark },
    { g: new THREE.CylinderGeometry(0.008, 0.008, 0.07, 8), at: [0, 0.34, 0], color: dark }, { g: S(0.018), at: [0, 0.375, 0], color: dark },
  ];
  for (const side of [-1, 1]) {
    parts.push({ g: new THREE.SphereGeometry(0.056, 16, 8, 0, TAU, 0, Math.PI / 2), at: [side * 0.083, 0.292, 0], rot: [0, 0, -side * 0.55], color: brass });
    parts.push({ g: S(0.013, 8, 6), at: [side * 0.114, 0.343, 0], color: dark });
    parts.push({ g: new THREE.CylinderGeometry(0.012, 0.018, 0.085, 8), at: [side * 0.083, 0.04, 0], rot: [0, 0, side * 0.45], color: brass });
  }
  for (const face of [-1, 1]) {                 // a dial on both sides, so it reads from anywhere
    parts.push({ g: new THREE.TorusGeometry(0.126, 0.014, 8, 28), at: [0, 0.18, face * 0.044], color: brass });
    parts.push({ g: new THREE.CylinderGeometry(0.115, 0.115, 0.01, 28), at: [0, 0.18, face * 0.042], rot: flat, color: '#fffaf0' });
  }
  for (let i = 0; i < 24; i++) {
    const a = i / 12 * TAU, long = i % 3 === 0;
    parts.push({ g: new THREE.BoxGeometry(long ? 0.012 : 0.007, long ? 0.026 : 0.015, 0.004), at: [Math.sin(a) * 0.095, 0.18 + Math.cos(a) * 0.095, i < 12 ? -0.048 : 0.048], rot: [0, 0, -a], color: dark });
  }
  const hands = [-0.051, 0.051].flatMap(z => [
    { g: new THREE.BoxGeometry(0.012, 0.08, 0.005), at: [0, 0.033, z], color: dark },
    { g: new THREE.BoxGeometry(0.014, 0.055, 0.005), at: [0.022, 0.01, z * 0.97], rot: [0, 0, -1.2], color: dark },
    { g: S(0.011, 8, 6), at: [0, 0, z], color: red },
  ]);
  return { body: bake(THREE, parts), hands: bake(THREE, hands) };
}

export function createFx(THREE, scene, opts = {}) {
  const root = new THREE.Group();
  scene.add(root);
  const rich = opts.quality !== 'low';           // low: fewer particles, the same ring
  const trash = [], keep = x => (trash.push(x), x);
  const lit = material => (opts.patchMaterial ? opts.patchMaterial(material) : opts.lightGrid && applyLightGrid(material, opts.lightGrid), keep(material));
  const tint = new THREE.Color();
  const mask = keep(new THREE.DataArrayTexture(new Uint8Array(GRID * GRID * MAX_STOREYS).fill(255), GRID, GRID, MAX_STOREYS));
  mask.format = THREE.RedFormat; mask.magFilter = mask.minFilter = THREE.NearestFilter; mask.unpackAlignment = 1; mask.needsUpdate = true;
  const uFloor = { value: mask };
  /** Is there a floor under (x, z) on storey k? */
  const floorAt = (x, z, k) => k <= 0 || (x > 0 && z > 0 && x < WORLD && z < WORLD && mask.image.data[Math.floor(x / WORLD * GRID) + Math.floor(z / WORLD * GRID) * GRID + k * GRID * GRID] > 127);

  /** A quad drawn `max` times from per-instance attributes { name: itemSize }. */
  function instancedQuad(max, attributes, material, order) {
    const quad = new THREE.PlaneGeometry(1, 1), g = keep(new THREE.InstancedBufferGeometry());
    g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
    const data = {};
    for (const name in attributes) {
      data[name] = new THREE.InstancedBufferAttribute(new Float32Array(max * attributes[name]), attributes[name]).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, data[name]);
    }
    g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, keep(material));
    mesh.frustumCulled = false; mesh.renderOrder = order; mesh.visible = false;
    root.add(mesh);
    return { data, show(n) { g.instanceCount = n; mesh.visible = n > 0; if (n) for (const name in data) data[name].needsUpdate = true; } };
  }

  // ---- billboards ----
  const sprites = [], spriteDraw = instancedQuad(MAX_SPRITES, { iPos: 3, iLook: 4, iTint: 4 },
    new THREE.ShaderMaterial({ vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG, transparent: true, depthWrite: false }), 6);
  /** p: { x,y,z, vx,vy,vz, life (s), size, grow, color, alpha, shape, gravity, drag, spin, stretch, along: [x, y, z] = lies in this direction, wait (s) } */
  const sprite = p => {
    if (sprites.length >= MAX_SPRITES) sprites.shift();
    tint.set(p.color);
    sprites.push({ vx: 0, vy: 0, vz: 0, grow: 0, alpha: 1, shape: PUFF, gravity: 0, drag: 0, spin: 0, stretch: 1, angle: rand(0, TAU), ...p, floor: p.gravity ? fx.ground(p.x, p.y, p.z) : 0, age: 0, r: tint.r, g: tint.g, b: tint.b });
  };
  function stepSprites(dt) {
    const { iPos, iLook, iTint } = spriteDraw.data;
    let n = 0;
    for (const p of sprites) {
      if (p.wait > 0) { p.wait -= dt; sprites[n++] = p; iTint.setXYZW(n - 1, 0, 0, 0, 0); iLook.setXYZW(n - 1, 0, 0, 0, 1); iPos.setXYZ(n - 1, p.x, p.y, p.z); continue; }
      if ((p.age += dt) >= p.life) continue;
      const slow = Math.exp(-p.drag * dt), k = p.age / p.life;
      if (p.along && lens) { const d = pos.set(...p.along).transformDirection(lens.matrixWorldInverse); p.angle = Math.atan2(-d.x, d.y); p.stretch = Math.max(1, p.long * Math.hypot(d.x, d.y) / p.size); }
      p.vx *= slow; p.vz *= slow; p.vy = p.vy * slow - p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.angle += p.spin * dt;
      if (p.gravity && p.y < p.floor + 0.02) { p.y = p.floor + 0.02; p.vy *= -0.35; }
      iPos.setXYZ(n, p.x, p.y, p.z);
      iLook.setXYZW(n, p.size + p.grow * easeOut(k), p.angle, p.shape, p.stretch);
      iTint.setXYZW(n, p.r, p.g, p.b, p.alpha * (p.shape === PUFF ? 1 - k : 1 - smooth(0.6, 1, k)));
      sprites[n++] = p;
    }
    sprites.length = n;
    spriteDraw.show(n);
  }

  // ---- wood chips, leaves and clods of earth ----
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), size = new THREE.Vector3();
  const chipMat = lit(new THREE.MeshStandardMaterial({ roughness: 0.8 }));
  function tumblers(geometry, max) {
    const list = [], mesh = new THREE.InstancedMesh(keep(geometry), chipMat, max);
    mesh.setColorAt(0, tint);                   // allocates instanceColor before the first compile
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = mesh.visible = mesh.castShadow = false;
    root.add(mesh);
    return { list, mesh, add(p) {
      if (list.length >= max) list.shift();
      list.push({ flutter: 0, ax: rand(0, TAU), ay: rand(0, TAU), wx: rand(-14, 14), wy: rand(-10, 10), age: 0, ...p, floor: fx.ground(p.x, p.y, p.z) });
    } };
  }
  const chips = tumblers(new THREE.BoxGeometry(1, 1, 1), MAX_CHIPS), clods = tumblers(new THREE.DodecahedronGeometry(0.62), MAX_CLODS), chip = chips.add;
  function stepTumblers({ list, mesh }, dt) {
    let n = 0;
    for (const p of list) {
      if ((p.age += dt) >= p.life) continue;
      if (p.flutter) {                          // leaves: slow, swaying fall
        const slow = Math.exp(-2.6 * dt);
        p.vx *= slow; p.vz *= slow; p.vy = Math.max(p.vy - 5 * dt, -0.8);
        p.x += Math.sin(p.age * 6 + p.ax) * p.flutter * dt;
      } else p.vy -= 11 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      let floor = p.floor + 0.015 + p.h * 0.3;
      if (p.y < floor && p.floor > 0 && p.vy < 0) { p.floor = fx.ground(p.x, p.floor + 0.1, p.z); floor = p.floor + 0.015 + p.h * 0.3; }     // over the edge: further down
      if (p.y < floor) { p.y = floor; p.vy = p.vy < -1 ? p.vy * -0.4 : 0; p.vx *= 0.55; p.vz *= 0.55; p.wx *= 0.4; p.wy *= 0.4; }
      p.ax += p.wx * dt; p.ay += p.wy * dt;
      const s = 1 - smooth(0.75, 1, p.age / p.life);
      mesh.setMatrixAt(n, m.compose(pos.set(p.x, p.y, p.z), q.setFromEuler(e.set(p.ax, p.ay, 0)), size.set(p.w * s, p.h * s, p.d * s)));
      mesh.setColorAt(n, tint.set(p.color));
      list[n++] = p;
    }
    list.length = n;
    mesh.count = n; mesh.visible = n > 0;
    if (n) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }

  // ---- burns and holes ----
  const MARKS = rich ? 40 : 24, marks = [], markDraw = instancedQuad(MARKS, { iSpot: 4, iNormal: 4, iKind: 2 }, new THREE.ShaderMaterial({ vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 1);
  const mark = (kind, p, n, size, seconds) => { if (marks.length >= MARKS) marks.shift(); const l = Math.hypot(n.x, n.y, n.z) || 1; marks.push({ kind, x: p.x, y: p.y, z: p.z, nx: n.x / l, ny: n.y / l, nz: n.z / l, size, turn: rand(0, TAU), age: 0, life: seconds }); };
  function stepMarks(dt) {
    const { iSpot, iNormal, iKind } = markDraw.data; let n = 0;
    for (const p of marks) { if ((p.age += dt) >= p.life) continue; iSpot.setXYZW(n, p.x, p.y, p.z, p.size); iNormal.setXYZW(n, p.nx, p.ny, p.nz, p.turn); iKind.setXY(n, p.kind, 1 - smooth(0.7, 1, p.age / p.life)); marks[n++] = p; }
    marks.length = n; markDraw.show(n);
  }

  /** Burns lie on floors, and floors fall: holds(x, y, z) = is there still one under it? */
  const sweep = holds => { for (const p of marks) if (p.ny > 0.7 && p.age < p.life && !holds(p.x, p.y, p.z)) p.age = p.life; };

  // ---- pings: [ring, beam] for those seen through walls and those that are not ----
  const pings = [], pingDraw = [true, false].map(through => ['RING', 'BEAM'].map(kind => instancedQuad(MAX_PINGS, { iSpot: 4, iTint: 4, iBase: 2 }, new THREE.ShaderMaterial({
    defines: { [kind]: 1 }, uniforms: { uFloor }, vertexShader: PING_VERT, fragmentShader: PING_FRAG, transparent: true, depthWrite: false, depthTest: !through,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }), through ? 20 : 5)));
  function stepPings(dt) {
    const counts = [[0, 0], [0, 0]];
    let n = 0;
    for (const p of pings) {
      if ((p.age += dt) >= p.life) continue;
      pings[n++] = p;
      const set = p.through ? 0 : 1;
      for (const kind of p.beam ? [0, 1] : [0]) {
        const i = counts[set][kind]++, { iSpot, iTint, iBase } = pingDraw[set][kind].data;
        iSpot.setXYZW(i, p.x, p.z, p.radius, p.age / p.life);
        iTint.setXYZW(i, p.r, p.g, p.b, p.alpha);
        iBase.setXY(i, p.y, p.tall);
      }
    }
    pings.length = n;
    pingDraw.forEach((pair, set) => pair.forEach((draw, kind) => draw.show(counts[set][kind])));
  }

  // ---- call waves: low translucent walls racing outwards ----
  const waveGeo = keep(new THREE.CylinderGeometry(1, 1, 1, 64, 1, true).translate(0, 0.5, 0));
  const waves = Array.from({ length: MAX_WAVES }, () => {
    const material = keep(new THREE.ShaderMaterial({ uniforms: { uFloor, uBase: { value: 0 }, uAge: { value: 1 }, uColor: { value: new THREE.Color('#ffb04a') } }, vertexShader: WAVE_VERT, fragmentShader: WAVE_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    const mesh = new THREE.Mesh(waveGeo, material);
    mesh.visible = false; mesh.renderOrder = 4;
    root.add(mesh);
    return { mesh, material, age: 0, life: 1, radius: 1 };
  });

  // ---- the ground slam ----
  const slamUniforms = { uFloor, uBase: { value: 0 }, uAge: { value: 0 }, uFront: { value: 0 }, uRing: { value: 0 }, uScar: { value: 0 }, uSoil: { value: 0.72 }, uReach: { value: SCAR_R }, uMap: { value: keep(canvasTexture(THREE, paintScar(rich ? 1024 : 512), false, rich ? 4 : 2)) } }, defines = rich ? {} : { LEAN: '' };
  const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(1, 1)), keep(new THREE.ShaderMaterial({ defines, uniforms: slamUniforms, vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG,
    transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
  const LAYERS = rich ? [[1.3, 0.8, 1], [0.6, 1.1, 1], [0.15, 0.75, 1], [0, 0.34, 0]] : [[0.5, 1.05, 1], [0, 0.34, 0]],       // the lip is drawn last, so dust never hides it
     frontGeo = new THREE.InstancedBufferGeometry();
  {
    const wall = keep(new THREE.CylinderGeometry(1, 1, 1, 96, 3, true).translate(0, 0.5, 0));
    frontGeo.index = wall.index; frontGeo.setAttribute('position', wall.attributes.position); frontGeo.setAttribute('uv', wall.attributes.uv);
    frontGeo.setAttribute('iLayer', new THREE.InstancedBufferAttribute(new Float32Array(LAYERS.flat()), 3));
  }
  const dustWall = new THREE.Mesh(keep(frontGeo), keep(new THREE.ShaderMaterial({ defines, uniforms: slamUniforms, vertexShader: FRONT_VERT, fragmentShader: FRONT_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide })));
  ground.renderOrder = 2; dustWall.renderOrder = 4;
  ground.frustumCulled = dustWall.frustumCulled = ground.visible = dustWall.visible = false;
  root.add(ground, dustWall);
  const EARTH = ['#a07a58', '#7d5f49', '#b98a5e', '#8c827b'], PLANK = ['#c98d4c', '#a56a34', '#8a5528', '#e8bd80'];
  const slam = { x: 0, y: 0, z: 0, t0: 0, thrown: 0, on: false, indoors: false };
  let eye = null, lens = null;                   // where the camera is, and the camera
  let now = 0;                                   // the clock of the last update
  /** Earth, boards and dust kicked up where the front is now: `r` metres out, as it passes. */
  function kickUp(r) {
    const count = Math.round((rich ? 3 : 1.5) + r * (rich ? 0.75 : 0.4)), start = rand(0, TAU), k = storeyAt(slam.y), up = eye ? storeyAt(eye.y - 0.6) - k : 0;
    if (up) {                                                                        // seen from another floor: grit falls from the ceiling below, dust hops out of the boards above
      for (let i = 0; i < (r < 5 ? 4 : 2); i++) {
        const a = rand(0, TAU), x = slam.x + Math.cos(a) * r, z = slam.z + Math.sin(a) * r;
        if (up < 0 && floorAt(x, z, k)) fx.sift(x, slam.y - SLAB_H - 0.02, z, rich ? 4 : 2);
        else if (up === 1 && r < SLAM.near && floorAt(x, z, k + 1)) fx.dust(x, slam.y + STOREY_H, z, 2);
      }
      return;
    }
    for (let i = 0; i < count; i++) {
      const a = start + (i + rand(-0.3, 0.3)) / count * TAU, c = Math.cos(a), s = Math.sin(a), x = slam.x + c * r, z = slam.z + s * r, out = rand(2, 4.6), y = slam.y;
      if (!floorAt(x, z, k)) continue;
      sprite({ x: x - c * 0.3, y: y + 0.18, z: z - s * 0.3, vx: c * out, vy: rand(0.3, 1.3), vz: s * out, life: rand(0.6, 1.15), size: rand(0.35, 0.6), grow: 1, color: i % 3 ? '#8d8176' : '#b98a62', alpha: 0.42, drag: 2.2, spin: rand(-1, 1) });
      if (i % 3 === 0 && !slam.indoors) clods.add({ x, y: y + 0.05, z, vx: c * out * 0.8, vy: rand(2.2, 4.6), vz: s * out * 0.8, w: rand(0.08, 0.2), h: rand(0.07, 0.15), d: rand(0.08, 0.18), life: rand(1.4, 2.6), color: EARTH[i % 4] });
      if (i % 3 === 1 || slam.indoors && i % 3 === 0) chip({ x, y: y + 0.05, z, vx: c * out * 0.7, vy: rand(2.4, 5), vz: s * out * 0.7, w: rand(0.05, 0.1), h: rand(0.2, 0.55), d: rand(0.018, 0.035), life: rand(1.3, 2.3), color: PLANK[i % 4] });
    }
  }
  function burst(x, y, z) {
    sprite({ x, y: y + 1.1, z, life: 0.15, size: 1.8, grow: 2.6, color: '#fff3cf', shape: STAR, alpha: 0.8, spin: 2 });
    sprite({ x, y: y + 0.4, z, life: 0.3, size: 2.5, grow: 4, color: '#ff8a34', alpha: 0.6 });
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU + rand(-0.15, 0.15), v = rand(5, 10), c = Math.cos(a), s = Math.sin(a);
      sprite({ x: x + c * 0.4, y: y + 0.25, z: z + s * 0.4, vx: c * v, vy: rand(2, 6.5), vz: s * v, life: rand(0.4, 0.85), size: rand(0.12, 0.26), color: i % 2 ? '#ffd23f' : '#ffefb0', shape: i % 4 ? DROP : STAR, stretch: 1, drag: 1.8, gravity: 9, spin: rand(-9, 9) });
    }
    for (let i = 0; i < (rich ? 14 : 8); i++) {                                     // a column of dust over the crater
      const a = rand(0, TAU), v = rand(0.4, 1.6);
      sprite({ x: x + Math.cos(a) * 0.3, y: y + rand(0.1, 0.5), z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * v, vy: rand(1.2, 4.2), vz: Math.sin(a) * v, life: rand(0.8, 1.5), size: rand(0.4, 0.7), grow: 1.4, color: i % 2 ? '#8d8176' : '#6f655e', alpha: 0.38, drag: 2.4 });
    }
    for (let i = 0; i < 30; i++) {                                                   // the rim of the crater: slabs that stay as long as the scar
      const a = i / 30 * TAU + rand(-0.1, 0.1), r = rand(0.95, 1.5);
      const slabs = { x: x + Math.cos(a) * r * 0.7, y: y + 0.1, z: z + Math.sin(a) * r * 0.7, vx: Math.cos(a) * r, vy: rand(1, 2.6), vz: Math.sin(a) * r, wx: rand(-5, 5), wy: rand(-5, 5), life: SCAR_SECONDS - rand(0, 3) };
      if (slam.indoors) chip({ ...slabs, w: rand(0.05, 0.13), h: rand(0.16, 0.5), d: rand(0.015, 0.035), color: PLANK[i % 4] });         // boards inside, earth in the garden
      else clods.add({ ...slabs, w: rand(0.12, 0.34), h: rand(0.09, 0.2), d: rand(0.12, 0.3), color: EARTH[i % 4] });
    }
  }
  function stepSlam(t) {
    if (!slam.on) return;
    const age = Math.max(0, t - slam.t0) / 1000, front = Math.min(age, WAVE_SECONDS) * SLAM.speed, u = slamUniforms;
    while (slam.thrown < front - 0.4) kickUp(slam.thrown += 0.75);
    u.uAge.value = age; u.uFront.value = front;
    u.uRing.value = 1 - smooth(WAVE_SECONDS, WAVE_SECONDS + 0.22, age);
    u.uScar.value = 1 - smooth(SCAR_SECONDS - 4, SCAR_SECONDS, age);
    dustWall.visible = age < WAVE_SECONDS + 0.22;
    u.uReach.value = dustWall.visible ? Math.max(7, front + GROUND_EDGE) : SCAR_R;        // no larger than what is lit: it is seen through, so every pixel costs
    ground.visible = slam.on = age < SCAR_SECONDS;
  }

  // ---- comic text ----
  const textures = new Map(), textMap = (word, color) => {
    const key = `${word}|${color}`;
    let map = textures.get(key);
    if (map && (map.userData.lettered || !lettered())) return map;
    map?.dispose();                                      // the first ones are painted before the lettering has been downloaded
    textures.set(key, map = canvasTexture(THREE, paintComicText(word, color, rich ? 1 : 0.5)));
    map.userData.lettered = lettered();
    return map;
  };
  let words = 0;
  const slamMap = textMap(SLAM_WORD, SLAM_COLOR), texts = Array.from({ length: 5 }, () => {
    const s = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: slamMap, transparent: true, depthWrite: false, toneMapped: false })));       // never without a map: that would be another shader
    s.visible = false; s.renderOrder = 30;
    root.add(s);
    return { sprite: s, age: 9, life: 1, x: 0, y: 0, z: 0, h: 1, aspect: 1, tilt: 0 };
  });

  const right = new THREE.Vector3();
  /** Move a big word next to its source on the screen (the middle belongs to the action and the prompts), but never out of view. */
  function placeBeside(p, camera, away, width) {
    camera.updateMatrixWorld();
    const half = away * Math.tan(camera.fov * Math.PI / 360) * camera.aspect, limit = Math.max(0, 0.96 - width / 2 / half), x = pos.copy(p).project(camera).x;
    p.y = Math.min(p.y, camera.position.y + away * 0.42);
    if (Math.abs(x) < 1) p.addScaledVector(right.setFromMatrixColumn(camera.matrixWorld, 0), (clamp(x + 0.62, -limit, limit) - x) * half);
  }

  /** A word next to the action: small enough for a narrow screen and pushed in from its edge. Returns its height. */
  function keepInView(p, camera, height, aspect) {
    camera.updateMatrixWorld();
    const half = p.distanceTo(camera.position) * Math.tan(camera.fov * Math.PI / 360) * camera.aspect, h = Math.min(height, 1.5 * half / aspect), limit = 0.96 - h * aspect / 2 / half, { x, y } = pos.copy(p).project(camera), tall = half / camera.aspect, top = (camera.aspect < 1 ? 0.5 : 0.35) - h / 2 / tall;
    if (y > top) p.addScaledVector(right.setFromMatrixColumn(camera.matrixWorld, 1), (top - y) * tall);
    if (Math.abs(x) < 1) p.addScaledVector(right.setFromMatrixColumn(camera.matrixWorld, 0), (clamp(x, -limit, limit) - x) * half);
    return h;
  }

  // ---- reveal markers and clocks ----
  const markerMap = keep(canvasTexture(THREE, paintMarker())), markers = new Map(), clocks = new Map();
  let clockGeo = null, clockMat = null;
  const later = [];                              // [{ in: seconds, run }]

  const fx = {
    /** Height of the floor below a point; the game puts physics.floorUnder here. Asked once per particle. */
    ground: () => 0,
    /** The bytes of ui/floors.js floorMask: rings and scars end where the floor does. */
    floors: uFloor,                  // for others who draw on the floor
    setFloors(data) { mask.image.data.fill(0); mask.image.data.set(data.subarray(0, mask.image.data.length)); mask.needsUpdate = true; },
    /** Grains and flakes that trickle from a ceiling at height y: somebody heavy is up there. */
    sift(x, y, z, n = 4) {
      for (let i = 0; i < n; i++) sprite({ x: x + rand(-0.35, 0.35), y: y - 0.02, z: z + rand(-0.35, 0.35), vx: rand(-0.08, 0.08), vy: rand(-0.5, 0), vz: rand(-0.08, 0.08), life: rand(0.8, 1.3), size: rand(0.014, 0.035), color: i % 3 ? '#e9dcc6' : '#cbb898', alpha: 0.9, shape: DROP, gravity: 5.5, drag: 0.6 });
      sprite({ x, y: y - 0.1, z, vy: -0.25, life: 0.9, size: 0.22, grow: 0.4, color: '#d8ccb8', alpha: 0.24, drag: 1 });
    },
    /** Big bat hit: chips, stars, flash and "TUNG!". */
    hit(x, y, z, word = 'TUNG!', far = 0) {
      sprite({ x, y, z, life: 0.16, size: 0.5, grow: 1.5, color: '#fff6d8', shape: STAR, alpha: 0.95, spin: 3 });
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * TAU + rand(-0.2, 0.2), v = rand(2.5, 4.5);
        sprite({ x, y, z, vx: Math.cos(a) * v, vy: rand(0.5, 3.5), vz: Math.sin(a) * v, life: rand(0.5, 0.85), size: rand(0.12, 0.24), color: i % 2 ? '#ffd23f' : '#fff3b0', shape: STAR, drag: 3, gravity: 3, spin: rand(-8, 8) });
      }
      for (let i = 0; i < 6; i++) sprite({ x: x + rand(-0.2, 0.2), y: y + rand(-0.2, 0.2), z: z + rand(-0.2, 0.2), vx: rand(-1, 1), vy: rand(0, 0.8), vz: rand(-1, 1), life: rand(0.35, 0.6), size: 0.25, grow: 0.6, color: '#cdbb9f', alpha: 0.5, drag: 3 });
      for (let i = 0; i < 18; i++) {
        const a = rand(0, TAU), v = rand(1.2, 4.2);
        chip({ x, y, z, vx: Math.cos(a) * v, vy: rand(1.5, 5), vz: Math.sin(a) * v, w: rand(0.02, 0.05), h: rand(0.05, 0.14), d: rand(0.012, 0.03), life: rand(1, 1.8), color: ['#c98d4c', '#e8bd80', '#8a5528'][i % 3] });
      }
      if (word) fx.text(x, y + 0.75, z, word, HIT_COLOR, 0.95, 1.05, far);
    },
    // ---- the arsenal ----
    /** What leaves the barrel. kind = item (Glock, shotgun, bazooka); yaw and pitch of the shot. */
    muzzle(p, yaw, pitch, kind = ITEM.GLOCK) {
      const c = Math.cos(pitch), d = [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c], big = kind === ITEM.BAZOOKA ? 2 : kind === ITEM.SHOTGUN ? 1.7 : 1, { x, y, z } = p;
      sprite({ x: x + d[0] * 0.1, y: y + d[1] * 0.1, z: z + d[2] * 0.1, life: 0.065, size: 0.34 * big, grow: 0.2, color: '#fff2b8', shape: STAR, spin: 4 });
      sprite({ x: x + d[0] * 0.06, y: y + d[1] * 0.06, z: z + d[2] * 0.06, life: 0.09, size: 0.5 * big, grow: 0.3, color: '#ffa53a', alpha: 0.75 });
      sprite({ x: x + d[0] * 0.24 * big, y: y + d[1] * 0.24 * big, z: z + d[2] * 0.24 * big, life: 0.07, size: 0.13 * big, color: '#ffdf70', shape: SPARK, along: d, long: 0.55 * big });
      for (let i = 0; i < (rich ? 3 : 2) * Math.ceil(big); i++) sprite({ x: x + d[0] * 0.1, y: y + d[1] * 0.1, z: z + d[2] * 0.1, vx: d[0] * rand(0.6, 2) + rand(-0.3, 0.3), vy: d[1] + rand(0.1, 0.5), vz: d[2] * rand(0.6, 2) + rand(-0.3, 0.3), life: rand(0.35, 0.7), size: 0.12 * big, grow: 0.25 * big, color: '#c9c6d4', alpha: 0.34, drag: 3, wait: 0.05 });          // after the flash, or it is grey in the middle
      if (kind === ITEM.GLOCK) chip({ x: x - d[0] * 0.2, y: y + 0.04, z: z - d[2] * 0.2, vx: -d[2] * 1.4 + rand(-0.3, 0.3), vy: rand(1.4, 2.2), vz: d[0] * 1.4 + rand(-0.3, 0.3), w: 0.014, h: 0.03, d: 0.014, life: 1.1, color: '#ffc648' });
      if (kind !== ITEM.BAZOOKA) return;
      for (let i = 0; i < (rich ? 9 : 5); i++) sprite({ x: x - d[0] * 1.3, y: y - d[1] * 1.3, z: z - d[2] * 1.3, vx: -d[0] * rand(1, 5) + rand(-0.7, 0.7), vy: rand(0, 0.9), vz: -d[2] * rand(1, 5) + rand(-0.7, 0.7), life: rand(0.5, 1), size: 0.3, grow: 0.8, color: i % 3 ? '#d8d2cf' : '#ffb765', alpha: 0.45, drag: 2.6 });
    },
    /** The path of a shot, from the barrel to where it ended; it shows for less than a tenth of a second. */
    tracer(from, to) {
      const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, l = Math.hypot(dx, dy, dz); if (l < 0.6) return;
      const d = [dx / l, dy / l, dz / l], n = Math.min(14, Math.ceil(l / 1.6)), piece = l / n;
      for (let i = 0; i < n; i++) { const k = (i + 0.5) / n * l; sprite({ x: from.x + d[0] * k, y: from.y + d[1] * k, z: from.z + d[2] * k, life: 0.08 + 0.03 * i / n, size: 0.05, color: '#fff0a8', alpha: 0.35 + 0.6 * i / n, shape: SPARK, along: d, long: piece * 1.9 }); }
    },
    /** Chips of wood knocked off Tung Tung: dir = where the blow came from pushes them ({ x, z }), n = how many blows. */
    chips(p, dir, n = 1) {
      const dx = dir?.x ?? 0, dz = dir?.z ?? 0, many = Math.min(rich ? 24 : 14, Math.round(4 * n));
      for (let i = 0; i < many; i++) chip({ x: p.x + rand(-0.06, 0.06), y: p.y + rand(-0.1, 0.1), z: p.z + rand(-0.06, 0.06), vx: -dx * rand(0.5, 2.4) + rand(-1.6, 1.6), vy: rand(1.4, 4), vz: -dz * rand(0.5, 2.4) + rand(-1.6, 1.6), w: rand(0.025, 0.055), h: rand(0.06, 0.17), d: rand(0.012, 0.028), life: rand(1.1, 2), color: ['#ffe2ae', '#e8bd80', '#c98d4c', '#f6cf92'][i % 4] });
      sprite({ x: p.x, y: p.y, z: p.z, life: 0.12, size: 0.24, grow: 0.3, color: '#fff6d8', shape: STAR, spin: 4 });
      for (let i = 0; i < 2; i++) sprite({ x: p.x, y: p.y, z: p.z, vx: rand(-0.6, 0.6), vy: rand(0.1, 0.6), vz: rand(-0.6, 0.6), life: rand(0.35, 0.6), size: 0.16, grow: 0.35, color: '#f0d3a2', alpha: 0.5, drag: 3 });
    },
    /** A claymore or a rocket: a round puff, somebody's homework, and the feathers of a pillow. r = metres; word = null for none. */
    blast(p, r = 1.5, word = 'KABOOM!') {
      const { x, y, z } = p, up = y + 0.35;
      sprite({ x, y: y + Math.max(0.35, r * 0.75), z, life: 0.1, size: r * 1.35, grow: r * 0.5, color: '#fffbe0', shape: STAR, spin: 3 }); sprite({ x, y: y + Math.max(0.35, r * 0.55), z, life: 0.26, size: r * 1.2, grow: r * 1.2, color: '#ffb03a', alpha: 0.85 });          // high enough that the floor does not cut them off
      for (let i = 0; i < (rich ? 12 : 7); i++) { const a = i / (rich ? 12 : 7) * TAU + rand(-0.2, 0.2), v = rand(1.2, 2.6) * r; sprite({ x: x + Math.cos(a) * 0.15, y: up + rand(-0.15, 0.25), z: z + Math.sin(a) * 0.15, vx: Math.cos(a) * v, vy: rand(0.3, 2.2), vz: Math.sin(a) * v, life: rand(0.5, 1.15), size: 0.4 * r, grow: 0.65 * r, color: ['#ffd9a0', '#d9d0cc', '#a79fa6', '#ff9a4a'][i % 4], alpha: 0.55, drag: 3.4, spin: rand(-1, 1) }); }
      for (let i = 0; i < 10; i++) { const a = rand(0, TAU), v = rand(3, 7); sprite({ x, y: up, z, vx: Math.cos(a) * v, vy: rand(1.5, 5.5), vz: Math.sin(a) * v, life: rand(0.35, 0.7), size: rand(0.08, 0.2), color: i % 2 ? '#ffd23f' : '#fff3b0', shape: i % 3 ? DROP : STAR, drag: 2, gravity: 8, spin: rand(-9, 9) }); }
      for (let i = 0; i < (rich ? 26 : 13); i++) {
        const a = rand(0, TAU), v = rand(0.8, 3.2), paper = i % 4 === 0;
        chip({ x, y: up, z, vx: Math.cos(a) * v, vy: rand(3, 6.4), vz: Math.sin(a) * v, w: paper ? 0.15 : rand(0.02, 0.035), h: 0.004, d: paper ? 0.2 : rand(0.07, 0.12), flutter: rand(0.3, 0.9), wx: rand(-5, 5), wy: rand(-5, 5), life: rand(2, 3.4), color: paper ? '#fffdf0' : ['#ffffff', '#f4f7ff', '#ffe9f2'][i % 3] });
      }
      fx.ping(x, y, z, '#ffc26a', r * 1.7, { beam: false, through: false, seconds: 0.5, alpha: 0.7 });
      if (word) fx.text(x, y + 1.5, z, word, SLAM_COLOR, 0.95, 0.9, 5);
    },
    /** The flashbang goes off. */
    flash(p, word = 'POP!') {
      const { x, y, z } = p;
      sprite({ x, y: y + 1.25, z, life: 0.14, size: 2.5, grow: 0.7, color: '#ffffff', shape: STAR, spin: 2 }); sprite({ x, y: y + 1.1, z, life: 0.4, size: 3.6, grow: 2.4, color: '#e6f4ff', alpha: 0.95 }); sprite({ x, y: y + 0.6, z, life: 0.75, size: 1.4, grow: 1.1, color: '#bfe3ff', alpha: 0.6 });
      for (let i = 0; i < (rich ? 14 : 8); i++) { const a = rand(0, TAU), v = rand(2, 6), d = [Math.cos(a), rand(0.1, 1.1), Math.sin(a)]; sprite({ x, y: y + 0.15, z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: rand(0.25, 0.5), size: 0.06, color: '#ffffff', shape: SPARK, along: d, long: 0.5, drag: 3 }); }
      for (let i = 0; i < 4; i++) sprite({ x, y: y + 0.1, z, vx: rand(-0.6, 0.6), vy: rand(0.3, 0.9), vz: rand(-0.6, 0.6), life: rand(0.8, 1.4), size: 0.25, grow: 0.6, color: '#dfe6f2', alpha: 0.4, drag: 2 });
      fx.ping(x, y, z, '#cfeaff', 3, { beam: false, through: false, seconds: 0.5, alpha: 0.8 });
      if (word) fx.text(x, y + 0.9, z, word, BEAT_COLORS[0], 0.7, 0.8, 5);
    },
    /** A burnt patch where something went off (20 s), size in metres; or, with size < 0.1, the hole of a bullet. normal = away from the wall or the floor. */
    scorch(p, normal = { x: 0, y: 1, z: 0 }, size = 0.75) { mark(size < 0.1 ? 1 : 0, p, normal, size, 20); },
    sweep,
    hole(p, normal) { mark(1, p, normal, 0.045, 20); for (let i = 0; i < 3; i++) sprite({ x: p.x, y: p.y, z: p.z, vx: normal.x * rand(0.5, 1.6) + rand(-0.5, 0.5), vy: rand(0, 1), vz: normal.z * rand(0.5, 1.6) + rand(-0.5, 0.5), life: rand(0.3, 0.55), size: 0.09, grow: 0.25, color: '#d8ccb8', alpha: 0.5, drag: 3 }); },
    /** Behind a rocket, every few hundredths of a second. */
    trail(x, y, z) {
      sprite({ x, y, z, life: 0.12, size: 0.22, grow: -0.1, color: '#ffd76a', alpha: 0.95, shape: DROP }); sprite({ x: x + rand(-0.03, 0.03), y: y + rand(-0.03, 0.03), z: z + rand(-0.03, 0.03), vy: 0.25, life: rand(0.5, 0.9), size: 0.13, grow: 0.36, color: '#e6e2ea', alpha: 0.5, drag: 1 });
    },
    /** The nightcap leaves the head (the cap itself is part of the kid, see pose.tumble): a puff, threads and stars in its colour. */
    capOff(p, color = '#ffffff') {
      sprite({ x: p.x, y: p.y, z: p.z, life: 0.3, size: 0.3, grow: 0.5, color, alpha: 0.7 });
      for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; chip({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * 1.4, vy: rand(1, 2.6), vz: Math.sin(a) * 1.4, w: 0.012, h: 0.012, d: rand(0.05, 0.1), flutter: 0.4, life: rand(0.9, 1.6), color: i % 2 ? color : '#ffffff' }); }
    },
    /** A piece of furniture gives up what was in it: item of ITEM, kind = which junk. createArms({ fx }) shows the thing itself. */
    found(p, item, kind = 0) {
      const junk = item === ITEM.JUNK, colors = junk ? ['#d8ccb8', '#b9ae9c'] : ['#ffe14d', '#ffffff'], up = p.y + 0.62;
      for (let i = 0; i < (junk ? 6 : 14); i++) { const a = i / (junk ? 6 : 14) * TAU, v = rand(0.8, 1.6); sprite({ x: p.x, y: p.y + 0.15, z: p.z, vx: Math.cos(a) * v, vy: rand(0.9, 2.4), vz: Math.sin(a) * v, life: rand(0.45, 0.85), size: junk ? 0.14 : rand(0.07, 0.15), color: colors[i % 2], shape: junk ? PUFF : STAR, alpha: junk ? 0.6 : 1, drag: 2.2, gravity: 3.5, spin: rand(-7, 7) }); }
      if (junk) { const y = fx.ground(p.x, p.y, p.z) + 0.08; for (let i = 0; i < 5; i++) { const a = i * 1.26; sprite({ x: p.x, y, z: p.z, vx: Math.cos(a) * 0.7, vy: 0.25, vz: Math.sin(a) * 0.7, life: 0.6, size: 0.12, grow: 0.16, color: '#cfc6d6', alpha: 0.55, drag: 2.5, wait: 0.95 }); } }          // plop
      else {                                          // choirs would sing: two halos turn behind it, away from whoever looks
        const d = lens ? pos.set(p.x - lens.position.x, 0, p.z - lens.position.z).normalize() : pos.set(0, 0, 0), x = p.x + d.x * 0.3, z = p.z + d.z * 0.3;
        sprite({ x, y: up, z, life: 1.75, size: 0.9, grow: 0.75, color: '#ffd76a', alpha: 0.6, shape: RAYS, spin: 0.55 }); sprite({ x, y: up, z, life: 1.75, size: 0.6, grow: 0.5, color: '#fff6d8', alpha: 0.5, shape: RAYS, spin: -0.8 });
        sprite({ x, y: up, z, life: 0.5, size: 0.5, grow: 0.9, color: '#ffe9a0', alpha: 0.7 });
        for (let i = 0; i < 3; i++) sprite({ x: p.x - d.x * 0.25 + (i - 1) * d.z * 0.22, y: up + [0.12, -0.05, 0.16][i], z: p.z - d.z * 0.25 - (i - 1) * d.x * 0.22, life: 0.3, size: 0.03, grow: 0.11, color: '#ffffff', shape: STAR, spin: 3, wait: 0.55 + i * 0.22 });          // it gleams
      }
      fx.pop?.(p, item, kind);
    },
    pop: null,                      // put here by createArms
    /** Somebody digs head first in a piece of furniture and faces yaw: things fly out over his back. */
    rummage(x, y, z, yaw) {
      const s = Math.sin(yaw), c = Math.cos(yaw), a = rand(-0.5, 0.5), color = pickOf(['#ff5a8a', '#59c6ff', '#ffe14d', '#ffffff', '#7be07b', '#b45cff']);
      chip({ x: x + a * c * 0.4, y, z: z - a * s * 0.4, vx: s * rand(1.1, 2.4) + c * a * 1.6, vy: rand(2.4, 4), vz: c * rand(1.1, 2.4) - s * a * 1.6, w: rand(0.08, 0.16), h: 0.012, d: rand(0.05, 0.1), flutter: rand(0, 1) < 0.6 ? 0.3 : 0, wx: rand(-9, 9), wy: rand(-9, 9), life: rand(1.2, 2), color });
      if (Math.random() < 0.4) sprite({ x, y, z, vx: s * 0.6, vy: 0.5, vz: c * 0.6, life: 0.6, size: 0.18, grow: 0.4, color: '#cfc6d6', alpha: 0.4, drag: 2 });
    },
    /** Stars that circle a head: called about nine times a second, turn = angle of the ring. */
    dizzy(p, turn) { for (const a of [turn, turn + Math.PI]) sprite({ x: p.x + Math.cos(a) * 0.36, y: p.y + 0.05 * Math.sin(a * 2), z: p.z + Math.sin(a) * 0.36, vx: -Math.sin(a) * 0.9, vz: Math.cos(a) * 0.9, life: 0.42, size: 0.15, color: a === turn ? '#ffe14d' : '#ffffff', shape: STAR, spin: 5 }); },
    snore(p) { fx.text(p.x, p.y, p.z, 'Zzz', '#9fd4ff', 0.34, 1.4); },
    /** An alarm clock rings: sparks, now and then the word. */
    ringing(x, y, z, word) {
      const a = rand(0, TAU); sprite({ x: x + Math.cos(a) * 0.18, y, z: z + Math.sin(a) * 0.18, vx: Math.cos(a) * 1.6, vy: rand(0.6, 1.6), vz: Math.sin(a) * 1.6, life: 0.4, size: 0.1, stretch: 2.2, color: '#ffe27a', shape: SPARK, drag: 2 });
      if (word) fx.text(x, y + 0.5, z, Math.random() < 0.5 ? 'RING!' : 'KRIIING!', '#ff3044', 0.42, 0.8);
    },
    /** Iron on wood: the bear trap shuts, or a bullet meets the bat (word = 'CLANG!'). dir = { x, z } where the bullet goes next. */
    sparks(p, word = 'SNAP!', dir = null) {
      for (let i = 0; i < 9; i++) { const a = rand(0, TAU), d = [Math.cos(a) + (dir?.x ?? 0) * 1.5, rand(0, 1.3), Math.sin(a) + (dir?.z ?? 0) * 1.5], v = rand(1.5, 4); sprite({ x: p.x, y: p.y, z: p.z, vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: rand(0.15, 0.35), size: 0.035, color: i % 2 ? '#fff3b0' : '#ffb03a', shape: SPARK, along: d, long: 0.2, drag: 3, gravity: 4 }); }
      sprite({ x: p.x, y: p.y, z: p.z, life: 0.1, size: 0.3, grow: 0.3, color: '#ffffff', shape: STAR, spin: 5 });
      if (word) fx.text(p.x, p.y + 0.65, p.z, word, BEAT_COLORS[1], 0.55, 0.8, 5);
    },
    /** He steps into the toy bricks (n = how many fly), or the bat sweeps a trap away: item = what breaks. */
    scatter(p, item = ITEM.BRICKS, n = 7) {
      const colors = item === ITEM.BRICKS ? ['#ff3b3b', '#2f8bff', '#ffd21f', '#37d067', '#ff8a1f', '#ffffff'] : item === ITEM.CLAYMORE ? ['#7d9440', '#4e6128', '#a9c455', '#171a24'] : item === ITEM.CLOCK ? ['#ff4438', '#ffc648', '#fff8e4', '#231a20'] : ['#c3d0e2', '#8fa0bb', '#ffffff', '#ff3b3b'];
      for (let i = 0; i < n; i++) { const a = rand(0, TAU), v = rand(0.8, 2.8), brick = item === ITEM.BRICKS; chip({ x: p.x + Math.cos(a) * 0.15, y: p.y + 0.08, z: p.z + Math.sin(a) * 0.15, vx: Math.cos(a) * v, vy: rand(1.4, 3.8), vz: Math.sin(a) * v, w: brick ? 0.15 : rand(0.04, 0.13), h: brick ? 0.06 : rand(0.02, 0.05), d: brick ? 0.08 : rand(0.04, 0.09), life: rand(1.2, 2.2), color: colors[i % colors.length] }); }
      fx.dust(p.x, p.y, p.z, 1);
    },
    /** He falls like a tree: yaw = which way he lies with his head (behind him: his own yaw + PI). */
    timber(p, yaw, word = 'TIMBER!') {
      const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
      for (let i = 0; i < (rich ? 16 : 9); i++) { const k = i / (rich ? 16 : 9) * 2, s = i % 2 ? 1 : -1, v = rand(1.2, 2.8); sprite({ x: p.x + dx * k, y: p.y + 0.1, z: p.z + dz * k, vx: -dz * s * v + rand(-0.4, 0.4), vy: rand(0.2, 0.9), vz: dx * s * v + rand(-0.4, 0.4), life: rand(0.7, 1.3), size: 0.3, grow: 0.9, color: i % 3 ? '#c9b89c' : '#e6d8bd', alpha: 0.5, drag: 2.6 }); }
      for (let i = 0; i < (rich ? 14 : 8); i++) { const k = rand(0.4, 2); chip({ x: p.x + dx * k, y: p.y + 0.15, z: p.z + dz * k, vx: rand(-2.4, 2.4), vy: rand(1.5, 3.6), vz: rand(-2.4, 2.4), w: rand(0.03, 0.06), h: rand(0.06, 0.2), d: 0.02, life: rand(1.2, 2.2), color: PLANK[i % 4] }); }
      fx.ping(p.x + dx, p.y, p.z + dz, '#ffd9a0', 2.6, { beam: false, through: false, seconds: 0.8, alpha: 0.7 });
      if (word) fx.text(p.x + dx, p.y + 1.5, p.z + dz, word, SLAM_COLOR, 1.1, 1.3, 5);
    },
    /** Boards giving way: splinters, a few broken plank ends and a little dust. (The world throws the planks themselves.) */
    planks(x, y, z) {
      const ends = rich ? 6 : 4, splinters = rich ? 16 : 9;
      for (let i = 0; i < ends + splinters; i++) {
        const big = i < ends, a = rand(0, TAU), v = big ? rand(0.8, 2.4) : rand(1.5, 4.5);
        chip({ x: x + rand(-0.3, 0.3), y: y + rand(-0.35, 0.35), z: z + rand(-0.3, 0.3), vx: Math.cos(a) * v, vy: rand(1, big ? 3 : 4.5), vz: Math.sin(a) * v,
          w: big ? rand(0.07, 0.12) : rand(0.012, 0.03), h: big ? rand(0.16, 0.34) : rand(0.07, 0.2), d: big ? 0.025 : rand(0.008, 0.02), life: big ? rand(1.4, 2.2) : rand(0.8, 1.5), color: PLANK[i % 4] });
      }
      for (let i = 0; i < (rich ? 5 : 3); i++) sprite({ x: x + rand(-0.3, 0.3), y: y + rand(-0.3, 0.3), z: z + rand(-0.2, 0.2), vx: rand(-0.8, 0.8), vy: rand(0.1, 0.8), vz: rand(-0.8, 0.8), life: rand(0.4, 0.75), size: 0.25, grow: 0.6, color: '#cdbb9f', alpha: 0.42, drag: 3 });
    },
    /** far > 0: `height` counts at that many metres and the text keeps its size on screen and shows through walls. */
    text(x, y, z, word, color = '#ff5a2e', height = 0.7, seconds = 0.95, far = 0) {
      const map = textMap(word, color), slot = texts.reduce((a, b) => (b.age / b.life > a.age / a.life ? b : a));
      slot.sprite.material.map = map; slot.sprite.material.depthTest = !far;
      Object.assign(slot, { age: 0, life: seconds, x, y, z, far, h: height, aspect: map.image.width / map.image.height, tilt: rand(-0.18, 0.18), n: ++words });
      texts.sort((a, b) => a.n - b.n);
    },
    /** Dust puffs at foot level; strength 1 = a footstep, 3 = a hard landing. */
    dust(x, y, z, strength = 1) {
      for (let i = 0; i < 2 + strength * 2; i++) {
        const a = rand(0, TAU), v = rand(0.2, 0.6) * (0.6 + strength * 0.5);
        sprite({ x: x + rand(-0.06, 0.06), y: y + 0.06, z: z + rand(-0.06, 0.06), vx: Math.cos(a) * v, vy: rand(0.1, 0.45), vz: Math.sin(a) * v, life: rand(0.4, 0.75), size: rand(0.1, 0.16), grow: 0.2 + 0.1 * strength, color: '#a8a3a0', alpha: 0.34, drag: 2.5 });
      }
    },
    /** Noise marker on the floor at height y. through = also drawn over walls (what the seeker "hears"), tall = height of the beam: indoors it must not pierce the ceiling. */
    ping(x, y, z, color = '#ffd23f', radius = 2.5, { beam = true, through = true, seconds = 1.5, alpha = 1, tall = 7 } = {}) {
      if (pings.length >= MAX_PINGS) pings.shift();
      tint.set(color);
      pings.push({ x, y, z, tall, radius, beam, through, life: seconds, alpha, age: 0, r: tint.r, g: tint.g, b: tint.b });
    },
    /** The Sahur call: one wave per "tung", on the beats. beats/word can be overridden for a single plain wave. */
    callWave(x, y, z, radius = CALL.radius, { beats = CALL.beats, word = 'TUNG!', high = 2.1 } = {}) {
      for (let i = 0; i < beats; i++) later.push({ in: i * CALL.beatMs / 1000, run() {
        const wave = waves.reduce((a, b) => (!b.mesh.visible && a.mesh.visible ? b : b.mesh.visible === a.mesh.visible && b.age > a.age ? b : a));
        Object.assign(wave, { age: 0, life: 1.25, radius });
        wave.mesh.position.set(x, y, z); wave.mesh.visible = true; wave.material.uniforms.uBase.value = y;
        fx.ping(x, y, z, '#ff9a3d', radius, { beam: false, through: false, seconds: 1.25, alpha: 0.45 });       // up to three at once must not bleach the ground
        if (word) fx.text(x + rand(-0.45, 0.45), y + high + i * 0.12, z + rand(-0.45, 0.45), word, BEAT_COLORS[Math.min(i, 2)], 0.62 + i * 0.1, 0.7);
      } });
    },
    /**
     * Sahur's bat hits the ground at (x, y, z). t0 = time of the impact on the clock given to update(); the ring runs at
     * SLAM.speed from then on, whenever this is called, so it is always where the host's wave is. Calling it again for
     * the same slam only corrects the time, so it may be called on every frame; whoever joins late just gets the scar.
     * indoors: on a floor, not on earth.
     */
    slam(x, y, z, t0, indoors = false) {
      if (slam.on && Math.hypot(x - slam.x, y - slam.y, z - slam.z) < 0.2 && Math.abs(t0 - slam.t0) < 3000) { slam.t0 = t0; return; }
      const late = now - t0 > 500;
      Object.assign(slam, { x, y, z, t0, thrown: late ? Infinity : 0, on: true, indoors }); slamUniforms.uSoil.value = indoors ? 0.3 : 0.72;
      ground.position.set(x, y + 0.04, z); dustWall.position.set(x, y, z); slamUniforms.uBase.value = y;
      ground.rotation.y = rand(0, TAU);
      if (late) return;
      if (!eye || storeyAt(eye.y - 0.6) === storeyAt(y)) burst(x, y, z);
      fx.text(x, y + 2.3, z, SLAM_WORD, SLAM_COLOR, 1.35, 0.9, 5);
    },
    /** A bush (or its dweller) shaking off leaves. */
    leaves(x, y, z, count = 14) {
      for (let i = 0; i < count; i++) {
        const a = rand(0, TAU), v = rand(0.5, 1.9);
        chip({ x: x + Math.cos(a) * 0.3, y: y + rand(-0.2, 0.3), z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * v, vy: rand(0.8, 2.6), vz: Math.sin(a) * v, w: rand(0.05, 0.09), h: 0.006, d: rand(0.03, 0.055), flutter: rand(0.2, 0.7), life: rand(1.3, 2.3), color: ['#4f8f3a', '#6fae45', '#37702f', '#93bf56'][i % 4] });
      }
    },
    splash(x, y, z, strength = 1) {
      for (let i = 0; i < 10 * strength; i++) {
        const a = rand(0, TAU), v = rand(0.4, 1.4);
        sprite({ x: x + Math.cos(a) * 0.12, y: y + 0.06, z: z + Math.sin(a) * 0.12, vx: Math.cos(a) * v, vy: rand(1.2, 3), vz: Math.sin(a) * v, life: rand(0.35, 0.6), size: rand(0.03, 0.07), stretch: 1.4, angle: 0, color: '#cfeaff', alpha: 0.85, shape: DROP, gravity: 9 });
      }
      fx.ping(x, y, z, '#8fd0ff', 0.75, { beam: false, through: false, seconds: 0.8, alpha: 0.55 });
    },
    /** Marker over a revealed player, visible through walls. Call again with the same id to move or extend it. */
    reveal(id, x, y, z, ms = CALL.revealMs) {
      let mark = markers.get(id);
      if (!mark) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerMap, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
        s.renderOrder = 40; s.center.set(0.5, 0);
        root.add(s);
        markers.set(id, mark = { sprite: s, age: 0 });
      }
      Object.assign(mark, { x, y, z, left: ms / 1000 });
    },
    /** Alarm-clock decoy standing on the floor; shakes and rings while `ringing`. */
    clock(id, x, y, z, ringing) {
      let c = clocks.get(id);
      if (!c) {
        if (!clockGeo) { clockGeo = buildClock(THREE); keep(clockGeo.body); keep(clockGeo.hands); clockMat = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 })); }
        const group = new THREE.Group(), body = new THREE.Mesh(clockGeo.body, clockMat), hands = new THREE.Mesh(clockGeo.hands, clockMat);
        body.castShadow = true;
        hands.position.y = 0.18;
        group.add(body, hands); root.add(group);
        clocks.set(id, c = { group, hands, yaw: hashString(String(id)) % 628 / 100, age: 0, nextArc: 0, nextWord: 0 });
      }
      c.ringing = !!ringing;
      c.base = y;
      c.group.position.set(x, y, z);
    },
    removeClock(id) {
      const c = clocks.get(id);
      if (!c) return;
      root.remove(c.group); clocks.delete(id);
      fx.dust(c.group.position.x, c.base, c.group.position.z, 2);
    },

    /** t (ms) is the clock slam() refers to. */
    update(dt, t, camera) {
      dt = Math.min(dt, 0.1); now = t; eye = camera?.position ?? null; lens = camera ?? null;
      for (let i = later.length - 1; i >= 0; i--) if ((later[i].in -= dt) <= 0) later.splice(i, 1)[0].run();
      for (const [id, c] of clocks) {
        c.age += dt;
        const g = c.group, tick = Math.floor(c.age * 2), { x, z } = g.position;
        c.hands.rotation.z = tick * TAU / 24;
        if (!c.ringing) {
          g.position.y = c.base;
          g.rotation.set(0, c.yaw, (tick % 2 ? 1 : -1) * 0.05 * Math.exp(-(c.age * 2 % 1) * 6));
          continue;
        }
        g.position.y = c.base + 0.05 * Math.abs(Math.sin(c.age * 24));
        g.rotation.set(0.08 * Math.sin(c.age * 71), c.yaw + 0.25 * Math.sin(c.age * 9), 0.24 * Math.sin(c.age * 58));
        if ((c.nextArc -= dt) <= 0) {
          c.nextArc = 0.09;
          const a = rand(0, TAU);
          sprite({ x: x + Math.cos(a) * 0.2, y: c.base + 0.36, z: z + Math.sin(a) * 0.2, vx: Math.cos(a) * 1.6, vy: rand(0.6, 1.6), vz: Math.sin(a) * 1.6, life: 0.4, size: 0.1, stretch: 2.2, color: '#ffe27a', shape: SPARK, drag: 2 });
        }
        if ((c.nextWord -= dt) <= 0) { c.nextWord = 1.5; fx.text(x, c.base + 0.85, z, hashString(String(id)) % 2 ? 'RING!' : 'KRIIING!', '#ff3044', 0.42, 0.8); }
      }
      stepSlam(t);
      stepSprites(dt); stepTumblers(chips, dt); stepTumblers(clods, dt); stepPings(dt); stepMarks(dt);
      for (const w of waves) {
        if (!w.mesh.visible) continue;
        const k = (w.age += dt) / w.life, r = Math.max(0.05, w.radius * (1 - (1 - k) ** 2.5));
        w.mesh.visible = k < 1;
        w.mesh.scale.set(r, 0.5 + 0.9 * Math.sin(Math.PI * Math.min(1, k + 0.15)), r);
        w.material.uniforms.uAge.value = k;
      }
      for (const t of texts) {
        t.sprite.visible = (t.age += dt) < t.life;
        if (!t.sprite.visible) continue;
        const k = t.age / t.life, pop = k < 0.12 ? mix(0.2, 1.25, k / 0.12) : mix(1.25, 1, smooth(0.12, 0.28, k));
        t.sprite.position.set(t.x, t.y + 0.35 * easeOut(k), t.z);
        if (camera) t.sprite.position.lerp(camera.position, Math.min(0.5, 0.45 / Math.max(0.5, t.sprite.position.distanceTo(camera.position))));   // in front of the bodies
        const away = camera && t.far ? Math.min(20, t.sprite.position.distanceTo(camera.position)) : 0;
        let h = t.h * pop * (away ? away / t.far * Math.min(1, camera.aspect) : 1);
        if (away) placeBeside(t.sprite.position, camera, away, h * t.aspect); else if (camera) h = keepInView(t.sprite.position, camera, h, t.aspect);
        // KABOOM! and TIMBER! come from the same place at the same time: the later one goes below the earlier one
        if (away) for (const o of texts) { if (o === t) break; if (o.far && o.sprite.visible && Math.hypot(o.sprite.position.x - t.sprite.position.x, o.sprite.position.z - t.sprite.position.z) < 2.5) t.sprite.position.y = Math.min(t.sprite.position.y, o.sprite.position.y - 0.45 * (h + o.sprite.scale.y)); }
        t.sprite.scale.set(h * t.aspect, h, 1);
        t.sprite.material.rotation = t.tilt + 0.1 * Math.sin(t.age * 30) * (1 - k);
        t.sprite.material.opacity = 1 - smooth(0.7, 1, k);
      }
      for (const [id, k] of markers) {
        k.age += dt;
        if ((k.left -= dt) <= 0) { root.remove(k.sprite); k.sprite.material.dispose(); markers.delete(id); continue; }
        const far = camera ? camera.position.distanceTo(pos.set(k.x, k.y, k.z)) : 5;
        const h = Math.max(0.55, far * 0.075) * (k.age < 0.2 ? mix(1.8, 1, k.age / 0.2) : 1) * (1 + 0.05 * Math.sin(k.age * 9));
        k.sprite.position.set(k.x, k.y + 1.35 + 0.08 * Math.sin(k.age * 5), k.z);
        k.sprite.scale.set(h * 0.8, h, 1);
        k.sprite.material.opacity = clamp01(k.left / 0.4) * clamp01(k.age / 0.08);
      }
    },
    dispose() {
      root.removeFromParent();
      chips.mesh.dispose(); clods.mesh.dispose();
      for (const map of textures.values()) map.dispose();
      for (const mark of markers.values()) mark.sprite.material.dispose();
      for (const item of trash) item.dispose();
      markers.clear(); clocks.clear(); later.length = 0;
    },
  };
  return fx;
}
