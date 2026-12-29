// The body of Tung Tung Tung Sahur, sculpted in code: a slim lacquered log whose upper half is a face, thin arms and legs,
// human hands and feet, and his bat. characters.js poses it. No image files: the shapes are functions, and the shading
// painted on the wood is worked out from the same functions.
import { TAU, clamp01, mix, smooth, bake, lathe, canvas, canvasTexture } from './anim.js';

// The shapes below are asked for a million times while he is built, so these three are written for speed.
const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);                  // Math.hypot is many times slower
const gauss = (d, w) => { const q = d * d / (w * w); return q > 8 ? 0 : Math.exp(-q); };
const pow4 = v => v * v * v * v;

// Metres. Heights are above the soles, x is to his right, "ahead" is towards -Z.
export const LOG = { y0: 0.745, y1: 2.018, r: 0.2 };
export const EYE = { x: 0.114, y: 1.687, z: -0.16, r: 0.09, turn: 0.24 };      // turn = the eyes point slightly apart
export const ORIGIN_Y = 0.7;                                                   // the log is built around this height (the torso's pivot)
export const BAT_TIP = 0.82, BAT_BUTT = -0.1;
export const ANKLE = 0.105;
export const BONES = { arm: [0.185, 0.18], leg: [0.26, 0.45] };                // lengths: upper arm, forearm; thigh, shin
/** His left half sits a little higher than the right one: how much, by angle or side (negative = his left). */
export const skew = a => -0.0035 * Math.max(-1, Math.min(1, a / 0.35));

const LID = { out: 0.0735, in: 0.0695, up: 0.0615, down: 0.0545 };              // eye opening seen along the eye
const RIM = { side: 0.0165, up: 0.02, down: 0.0165 };                         // width of the lids around it
const MOUTH = { y: 1.4205, half: 0.11, lift: 0.047 };
const CROWN = 0.056;                                                            // height of the soft round edge at the top
const NOSE = { tip: 1.548, wing: 1.541, end: 1.514 };
const EYE_COS = Math.cos(EYE.turn), EYE_SIN = Math.sin(EYE.turn);
/** The line of the mouth: a smile whose corners hook upwards a little at the very end. */
const smileY = x => MOUTH.y + MOUTH.lift * Math.min(1.25, (x / MOUTH.half) ** 2) + 0.008 * smooth(MOUTH.half - 0.03, MOUTH.half + 0.006, x);
const SMILE_END = smileY(MOUTH.half);
/** Height of the middle of an eyebrow above the eye, by distance outwards from the eye. */
const browY = u => 0.1475 - (u < -0.012 ? 4.8 : 4.6) * (u + 0.012) ** 2;
/** Mesh rows around the mouth run along the smile, so the lips stay clean with few triangles: how much higher a row is at x. */
const rise = (y, x) => (MOUTH.lift * Math.min(1.25, (x / MOUTH.half) ** 2)) * smooth(1.25, 1.4, y) * smooth(1.6, 1.44, y);

/** Log radius without the face, by height: a straight post, a little stouter around the head, with a soft round edge at the top. */
function logRadius(y) {
  const base = mix(0.168, 0.2055, smooth(0.86, 1.62, y));
  const t = (y - (LOG.y1 - CROWN)) / CROWN;
  return t <= 0 ? base : base - 0.056 * (1 - Math.sqrt(Math.max(0, 1 - t * t)));
}

/** What the painter wants to know about the last point asked for. */
const at = { x: 0, u: 0, v: 0, eye: 9, mouth: 9, lip: 0 };

/** How deep the finest folds are cut: a coarse mesh leaves them to the paint. */
let folds = 1;

/** A round bump from 0 to 1 without the crease a root would leave along its rim. */
const bulge = t => t / (t + 0.6 * (1 - t));
const softMax = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.max(a, b) + h * h * k * 0.25; };

/** Radius of the sculpted surface at angle a (0 = front, + = his right) and height y. */
function surface(a, y) {
  const R = logRadius(y), t = Math.abs(a);
  at.eye = 9; at.lip = 0; at.mouth = 9; at.t = t; at.muzzle = 9;
  if (t > 1.72 || y < 1.15 || y > 1.96) return R;
  const sin = Math.sin(t), cos = Math.max(0, Math.cos(t)), round = smooth(1.7, 1.06, t);        // the face melts into the log towards the sides
  // the front of the log swells into a broad, boxy face
  const top = smooth(1.905, 1.803, y), swell = round * top * Math.max(smooth(1.43, 1.55, y), 0.7 * smooth(1.25, 1.39, y));
  let r = R;
  if (swell > 0) { const p = sin / R, q = cos / mix(0.202, 0.217, smooth(1.3, 1.5, y)); r = mix(R, (p * pow4(p) + q * pow4(q)) ** -0.2, swell); }
  if (top > 0 && y > 1.45) r += 0.024 * gauss(t - 0.95, 0.36) * round * top * smooth(1.45, 1.56, y);
  const x = r * sin, u = (x - EYE.x) * EYE_COS - (r * cos + EYE.z) * EYE_SIN, v = y - EYE.y;
  // cheeks: round apples, full right below the eye, tucked in below
  const c = y - 1.594 - 0.06 * (t - 0.7);
  if (c > -0.17 && c < 0.15) r += 0.032 * gauss(t - 0.76, 0.42) * gauss(c, c > 0 ? 0.054 : 0.06) * smooth(0.12, 0.42, t) * round;
  // eyes: a socket under the brow, and a hollow for the eyeball
  const eye = hyp(u / (LID.out + 0.0075), v / (v > 0 ? LID.up + 0.015 : LID.down + 0.0085)), brow = v - browY(u);
  if (eye < 1.6) {
    r -= 0.014 * smooth(1.6, 1.05, eye) * smooth(0.012, -0.02, brow) * smooth(1.68, 1.72, y) + 0.004 * gauss(eye - 1.12, 0.12);
    r -= 0.055 * smooth(folds ? 1.02 : 0.95, folds ? 0.76 : 0.7, eye);
  }
  if (eye < 1.66) {                                                          // around the lids the face stays behind them, so nothing breaks their line
    const low = smooth(-0.035, 0.015, u) * smooth(0.025, -0.01, v), edge = hyp(u, v) / (hyp(u / LID.out, v / (v > 0 ? LID.up : LID.down)) || 1);
    const past = (x - EYE.x) * EYE_SIN + (r * cos + EYE.z) * EYE_COS - Math.sqrt(EYE.r ** 2 - edge * edge) + (folds ? 0.006 : 0.009) + 0.0095 * low;
    if (past > 0) r -= past * smooth(mix(u > 0 ? 1.45 : 1.25, folds ? 1.52 : 1.66, low), mix(u > 0 ? 1.16 : 1.06, folds ? 1.2 : 1.28, low), eye);
  }
  if (brow > -0.07 && brow < 0.08) r += 0.009 * gauss(brow - 0.006, 0.024) * smooth(-0.145, -0.075, u) * smooth(0.115, 0.05, u);
  // nose: a long, straight, evenly wide ridge that ends in a blunt round tip between two small wings
  const wing = hyp((x - 0.041) / 0.0225, (y - NOSE.wing) / 0.0215);
  let nose = 0.0131;                                                         // what the soft maximum below leaves where there is no nose: it swells the face
  if (x < 0.12 && y > 1.46 && y < 1.84) {
    const n = clamp01((1.8 - y) / 0.25), under = smooth(NOSE.end - 0.016, NOSE.end + 0.012, y), tall = y > NOSE.tip ? 0.062 : 0.038;
    const wide = x / 0.0215, ridge = x < 0.045 ? mix(0.004, 0.04, n ** 0.75) * Math.exp(-wide * wide * wide) * smooth(1.83, 1.74, y) * under : 0;
    const ball = 1 - (x / 0.038) ** 2 - ((y - NOSE.tip) / tall) ** 2, tip = ball > 0 ? 0.054 * bulge(ball) : 0, side = wing < 1.21 ? 0.034 * bulge(Math.max(0, 1 - 0.68 * wing * wing)) : 0;
    nose = softMax(softMax(ridge, tip, 0.03), side, 0.032);
  }
  r += nose - 0.0131 * (1 - smooth(1.93, 1.8, y) * smooth(1.7, 1.0, t) * smooth(1.16, 1.3, y));           // taken back towards the borders of the face
  // mouth and chin sit on a rounded muzzle that ends in the jaw line
  const m = y - smileY(x), k = clamp01(1 - (x / MOUTH.half) ** 2);
  let e = 9, full = 0;
  if (y < 1.6 && x < 0.2) {
    e = hyp(x / mix(0.152, 0.136, y < 1.435 ? smooth(1.435, 1.28, y) : 0), (y - 1.435) / (y > 1.435 ? 0.105 : 0.121));
    if (e < 1.13) r += 0.043 * (1 - (e / 1.13) ** 2) ** 1.05 * round;
    r += 0.019 * gauss(hyp(x / 1.3, y - 1.329), 0.037);                       // the ball of the chin
    full = clamp01(1 - (x / (0.8 * MOUTH.half)) ** 2) ** 1.3;
    r += 0.011 * gauss(x - 0.06, 0.038) * gauss(m - 0.03, 0.022);
    r += 0.003 * k * gauss(m - 0.012, 0.009) + 0.0115 * full * gauss(m + 0.02, 0.0135) - folds * k * 0.009 * gauss(m, 0.006);
    r -= 0.008 * full * gauss(m + 0.05, 0.0165) + folds * 0.0032 * gauss(hyp(x - MOUTH.half - 0.009, y - SMILE_END - 0.003), 0.016);        // the fold below the lip, dimples beside the mouth
  }
  at.x = x; at.muzzle = e; at.u = u; at.v = v; at.eye = eye; at.mouth = m; at.lip = Math.sqrt(k); at.brow = brow; at.wing = wing;
  return r;
}

/** Outward normal of the surface, from finite differences. */
function surfaceNormal(a, y, out, eps = 0.005, r = surface(a, y)) {
  const da = eps / 0.22, ra = (surface(a + da, y) - surface(a - da, y)) / (2 * da), ry = (surface(a, Math.min(LOG.y1, y + eps)) - surface(a, y - eps)) / (Math.min(LOG.y1, y + eps) - y + eps);
  const s = Math.sin(a), c = Math.cos(a);
  // dP/da x dP/dy for P = (r sin a, y, -r cos a), pointing outwards
  return out.set(r * s - ra * c, -r * ry, -(r * c + ra * s)).normalize();
}

// ---- the log ------------------------------------------------------------------------------------

// Angle -> texture: the face gets most of the width, the sides and the back the rest. The lowest rows of the texture are plain colours.
const FACE_A = 2, MAP = [[0, 0], [1.2, 0.34], [FACE_A, 0.42], [Math.PI, 0.5]], STRIP = 0.045;
const through = (list, x, from, to) => { let i = 1; while (i < list.length - 1 && list[i][from] < x) i++; const a = list[i - 1], b = list[i]; return a[to] + (b[to] - a[to]) * (x - a[from]) / (b[from] - a[from]); };
const logU = a => 0.5 + Math.sign(a) * through(MAP, Math.abs(a), 0, 1);
const logV = y => STRIP + (1 - STRIP) * (y - LOG.y0) / (LOG.y1 - LOG.y0);

/** n + 1 values from a to b, closer together where density() is high. */
function spread(a, b, n, density) {
  const sums = [0], N = 200;
  for (let i = 0; i < N; i++) sums.push(sums[i] + density(a + (b - a) * (i + 0.5) / N));
  const out = [];
  for (let i = 0, k = 0; i <= n; i++) {
    const want = sums[N] * i / n;
    while (k < N - 1 && sums[k + 1] < want) k++;
    out.push(a + (b - a) * (k + clamp01((want - sums[k]) / (sums[k + 1] - sums[k]))) / N);
  }
  return out;
}

/** Edge of the eye opening at angle t (0 = outer corner), k = 0 .. 1 across the lids around it: an almond with soft corners, longer outwards. */
function lidLine(t, k, out) {
  const c = Math.cos(t), s = Math.sin(t), point = 1 + (k > 1.1 ? 0 : c > 0 ? 0.13 : 0.09) * c ** 6, skirt = 0.012 * Math.max(0, k - 1);
  out[0] = c * ((c > 0 ? LID.out : LID.in) + k * RIM.side * point + skirt);
  out[1] = Math.sign(s) * Math.abs(s) ** (c > 0 ? 1.26 : 1.16) * (s > 0 ? LID.up + k * RIM.up + skirt : LID.down + k * RIM.down + skirt);
  return out;
}
/** The lids: around each eye opening a dark gap, then a thin pale fold. Their colours are in the strip of the log's texture. */
const RIM_PROFILE = [[0, 0.0004, 0.02], [0.3, 0.0016, 0.3], [0.47, 0.0045, 0.46], [0.66, 0.0072, 0.6], [0.85, 0.0056, 0.74], [1.0, 0.0002, 0.88], [1.3, -0.014, 0.94], [1.7, -0.058, 0.98]];       // [inner .. outer edge, height above the eyeball, colour]
function addRims(THREE, out, around, detailed) {
  const n = new THREE.Vector3(), skin = new THREE.Vector3(), profile = detailed ? RIM_PROFILE : RIM_PROFILE.filter((_, i) => i !== 1 && i !== 6), cols = profile.length, q = [0, 0];
  for (const side of [-1, 1]) {
    const first = out.position.length / 3, P = [];
    for (let i = 0; i <= around; i++) {
      const t = i / around * TAU;
      for (const [k, lift] of profile) {
        lidLine(t, 0, q);
        const w = Math.sqrt(EYE.r ** 2 - q[0] ** 2 - q[1] ** 2) + lift * (k > 1 ? mix(1, 2.2, smooth(0.1, -0.5, Math.sin(t))) : 1);        // below, it dives into the cheek
        lidLine(t, k, q);
        const [u, v] = q;
        let x = EYE.x + u * EYE_COS + w * EYE_SIN, z = EYE.z + u * EYE_SIN - w * EYE_COS;
        if (k > 1.1) { const most = (surface(Math.atan2(x, -z), EYE.y + v) - (k > 1.5 ? 0.014 : 0.004)) / hyp(x, z); if (most < 1) { x *= most; z *= most; } }        // the outer edge stays under the skin
        P.push([side * x, EYE.y + skew(side) + v, z]);
      }
    }
    const get = (i, j) => P[((i + around) % around) * cols + Math.min(cols - 1, Math.max(0, j))];
    for (let i = 0; i <= around; i++) for (let j = 0; j < cols; j++) {
      const p = get(i, j), a = get(i + 1, j), b = get(i - 1, j), c = get(i, j + 1), d = get(i, j - 1);
      const t = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], q = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
      n.set(t[1] * q[2] - t[2] * q[1], t[2] * q[0] - t[0] * q[2], t[0] * q[1] - t[1] * q[0]).normalize();
      if (n.z > 0) n.negate();
      if (profile[j][0] >= 1) { surfaceNormal(Math.atan2(side * p[0], -p[2]), p[1] - skew(side), skin); skin.x *= side; n.lerp(skin, profile[j][0] > 1 ? 1 : 0.85).normalize(); }        // where it dives into the face it is lit like the skin there, so its edge cannot be seen
      out.position.push(p[0], p[1] - ORIGIN_Y, p[2]); out.normal.push(n.x, n.y, n.z);
      out.uv.push(profile[j][2] * 0.5 + 0.01, STRIP * mix(mix(0.2, 0.7, smooth(-0.35, 0.35, Math.sin(i / around * TAU))), 0.94, 0.75 * smooth(-0.35, -0.95, Math.cos(i / around * TAU))));       // the upper lid lies in the shade, most of all beside the nose
      if (i < around && j < cols - 1) {
        const k = first + i * cols + j, quad = [k, k + cols, k + 1, k + 1, k + cols, k + cols + 1];
        out.index.push(...(side > 0 ? quad : quad.reverse()));
      }
    }
  }
}

function buildLog(THREE, detailed) {
  const [front, back, belly, rowsFace, rim, plain] = detailed ? [52, 18, 3, 59, 52, 2] : [30, 11, 1, 30, 32, 1];        // plain = columns on either side of the back that still follow the face
  folds = detailed ? 1 : 0;
  const SIDE = 1.45, angles = spread(-SIDE, SIDE, front, a => 1 + 1.5 * gauss(a, 0.26) + 0.4 * gauss(Math.abs(a) - 0.75, 0.3));
  for (let i = 1; i <= back; i++) angles.push(SIDE + (TAU - 2 * SIDE) * i / back);
  const rows = spread(LOG.y0, 1.2, belly, () => 1);
  rows.push(...spread(1.2, 1.95, rowsFace, y => 1 + 1.7 * gauss(y - 1.41, 0.035) + 2.2 * gauss(y - 1.52, 0.025) + 0.4 * gauss(y - 1.7, 0.12)).slice(1));
  const top = detailed ? 7 : 5;
  for (let i = 0; i <= top; i++) rows.push(LOG.y1 - CROWN + CROWN * Math.sin(Math.PI / 2 * i / top));
  const out = { position: [], normal: [], uv: [], index: [] }, cols = angles.length, n = new THREE.Vector3();
  for (const level of rows) for (const a of angles) {
    const b = a > Math.PI ? a - TAU : a, y = level > 1.27 && level < 1.6 && Math.abs(b) < 1.5 ? level + rise(level, 0.21 * Math.sin(Math.abs(b))) * smooth(1.5, 0.9, Math.abs(b)) : level, r = surface(b, y);
    if (Math.abs(b) < 1.75 || y > 1.9) surfaceNormal(b, y, n, 0.005, r); else n.set(Math.sin(b), 0, -Math.cos(b));        // sides and back are a plain post
    const plain = smooth(1.84, 1.9, y) * smooth(LOG.y1 - CROWN + 0.012, LOG.y1 - CROWN - 0.03, y);        // the forehead above the brows is the plain post: no ripples from the face
    if (plain) n.set(mix(n.x, Math.sin(b), plain), mix(n.y, 0, plain), mix(n.z, -Math.cos(b), plain)).normalize();
    out.position.push(Math.sin(a) * r, y - ORIGIN_Y + skew(b) * smooth(1.6, 1.0, Math.abs(b)) * smooth(1.15, 1.35, y) * smooth(1.95, 1.8, y), -Math.cos(a) * r); out.normal.push(n.x, n.y, n.z);
    out.uv.push(a > Math.PI ? 1 + logU(b) : logU(a), logV(y));
  }
  // behind, he is a plain post: only some of the rows go round there, and fans close the gap to the many rows of the face
  const from = front + plain, to = front + back - plain, few = rows.map((_, i) => i).filter(i => i <= belly || i >= rows.length - 1 - top || (i - belly) % (detailed ? 6 : 5) === 0);
  for (let f = 1; f < few.length; f++) for (let j = from; j < to; j++) {
    const low = few[f - 1] * cols + j, high = few[f] * cols + j;
    if (j > from && j < to - 1) { out.index.push(low, high, low + 1, low + 1, high, high + 1); continue; }
    const [fan, side] = j === from ? [low + 1, 0] : [low, 1];
    for (let k = low + side; k < high + side; k += cols) out.index.push(...(side ? [fan, k + cols, k] : [fan, k, k + cols]));
    out.index.push(...(side ? [low, high, high + 1] : [low + 1, high, high + 1]));
  }
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < cols - 1; j++) {
    if (j >= from && j < to) continue;
    // of the two ways to split a quad, the one along the fold: between the corners whose normals are most alike
    const k = i * cols + j, a = k + 1, b = k + cols, c = b + 1, N = out.normal, bend = (p, q) => hyp(N[p * 3] - N[q * 3], N[p * 3 + 1] - N[q * 3 + 1], N[p * 3 + 2] - N[q * 3 + 2]);
    out.index.push(...(bend(a, b) <= bend(k, c) + 1e-4 ? [k, b, a, a, b, c] : [k, c, a, k, b, c]));
  }
  // the ends: a barely domed top, a straight cut below
  for (const [y, r, up] of [[LOG.y1, surface(3, LOG.y1), 1], [LOG.y0, logRadius(LOG.y0), -1]]) {
    const first = out.position.length / 3;
    const flat = (px, pz) => out.uv.push((up > 0 ? 0.95 : 0.7) + 0.045 * px, STRIP * (0.5 - 0.42 * pz)), edge = first - cols;
    out.position.push(0, y - ORIGIN_Y + (up > 0 ? 0.012 : 0), 0); out.normal.push(0, up, 0); flat(0, 0);
    angles.forEach((a, j) => {
      out.position.push(Math.sin(a) * r, y - ORIGIN_Y, -Math.cos(a) * r); flat(Math.sin(a), Math.cos(a));
      if (up > 0) out.normal.push(...out.normal.slice((edge + j) * 3, (edge + j) * 3 + 3)); else out.normal.push(0, up, 0);
      if (j) out.index.push(...(up > 0 ? [first, first + j + 1, first + j] : [first, first + j, first + j + 1]));
    });
  }
  folds = 1;
  addRims(THREE, out, rim, detailed);
  return geometry(THREE, out);
}

function geometry(THREE, { position, normal, uv, color, index }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}

// ---- paint --------------------------------------------------------------------------------------

/** Vertical wood grain: wavy streaks over whatever is on the canvas. `rnd` keeps the look identical on every client. */
function paintGrain(ctx, w, h, rnd, count, dark, light, wobble, strength = 1) {
  for (let i = 0; i < count; i++) {
    const x = rnd() * w, len = h * (0.25 + rnd() * 0.9), y = rnd() * (h + len) - len, sway = (rnd() - 0.5) * wobble;
    ctx.strokeStyle = rnd() < 0.6 ? dark : light;
    ctx.globalAlpha = (0.04 + rnd() * 0.14) * strength;
    ctx.lineWidth = 0.6 + rnd() * rnd() * 5;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + sway, y + len * 0.33, x - sway, y + len * 0.66, x + sway * 0.4, y + len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function seededRandom(seed) {
  return () => ((seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
}

/** Box blur of a w x h field, three times over: close to a gaussian of about `radius` cells. */
function blur(src, w, h, radius) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  const R = Math.max(1, Math.round(radius * 0.62)), pass = (n, m, step, line) => {
    for (let l = 0; l < m; l++) {
      const o = l * line;
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += a[o + Math.min(n - 1, Math.max(0, i)) * step];
      for (let i = 0; i < n; i++) {
        b[o + i * step] = sum / (2 * R + 1);
        sum += a[o + Math.min(n - 1, i + R + 1) * step] - a[o + Math.max(0, i - R) * step];
      }
    }
    [a, b] = [b, a];
  };
  for (let k = 0; k < 3; k++) { pass(w, h, 1, w); pass(h, w, w, 1); }
  return a;
}

const FACE_Y = [1.15, 1.96];
/**
 * The shading of the face as a picture to lay over the wood, in layers from the skin outwards: hollows and crests come from the shape itself,
 * the rest is painted like a portrait lit by a warm lamp in front of him, a little to his left. Its columns are the columns of the log's texture.
 * A generator: it yields now and then, so the work can be spread over several frames. Returns { paint, dull } (dull = where folds do not shine).
 * The zones are functions of their own, small enough for the browser's compiler, and are only called where they have something to paint.
 */
function* paintFace(w, h, detailed) {
  const dy = (FACE_Y[1] - FACE_Y[0]) / (h - 1), half = w >> 1, size = half * h, U = through(MAP, FACE_A, 0, 1), KEYS = 10, fine = folds;
  const R = new Float32Array(size), all = new Uint8ClampedArray(w * h * 4), seen = new Float32Array(size * KEYS), angles = Float64Array.from({ length: half }, (_, i) => through(MAP, U * (1 - 2 * i / (w - 1)), 1, 0)), px = new Float64Array(8), at_ = new Float64Array(4);
  let near = null, far = null;
  /** Lays a colour over what is there: s = 1 his right half, -1 his left half (the one near the lamp). */
  const put = (s, r, g, b, k) => {
    if (k <= 0) return;
    if (k > 1) k = 1;
    const o = 2 - 2 * s;
    px[o] += (r - px[o]) * k; px[o + 1] += (g - px[o + 1]) * k; px[o + 2] += (b - px[o + 2]) * k; px[o + 3] += (1 - px[o + 3]) * k;
  };
  const lamp = X => smooth(0.05, -0.05, X);                                    // how close to the lamp, 1 = his left half
  const under = x => NOSE.end - 0.003 + 0.0075 * smooth(0.016, 0.04, x);           // the tip of the nose hangs a little lower than its wings
  const Y = 0, CHEEK_LOW = 1, FOLD = 2;                                        // in at_: the height, the lower outline of the cheek, the line from the wing of the nose round the cheek to the corner of the mouth

  const measure = j => {
    folds = 1;
    for (let i = 0, k = j * half, o = k * KEYS; i < half; i++, k++, o += KEYS) {
      R[k] = surface(angles[i], FACE_Y[1] - j * dy) + 0.055 * smooth(1.02, 0.76, at.eye);        // without the hollows of the eyeballs
      seen[o] = at.t; seen[o + 1] = at.x; seen[o + 2] = at.u; seen[o + 3] = at.v; seen[o + 4] = at.eye; seen[o + 5] = at.mouth; seen[o + 6] = at.lip; seen[o + 7] = at.brow; seen[o + 8] = at.wing; seen[o + 9] = at.muzzle;
    }
    folds = fine;
  };
  /** Folds and crests of the shape, and the honey of the forehead, which runs round the sides of the log and turns orange there. */
  const relief = (k, o, above, below) => {
    const y = at_[Y], t = seen[o], x = seen[o + 1], tilt = (R[below] - R[above]) / (2 * dy), slope = tilt / Math.sqrt(1 + tilt * tilt), hollow = 95 * (near[k] - R[k]) + 34 * (far[k] - R[k]);
    const edge = smooth(1.45, 1.05, t) * smooth(FACE_Y[0], FACE_Y[0] + 0.12, y), lip = smooth(1.5, 1.4, y), honey = 0.75 * smooth(0.82, 1.35, t) * smooth(1.52, 1.6, y) * smooth(1.93, 1.86, y);
    const dark = clamp01(Math.max(0, hollow) * 0.5 + 0.7 * Math.max(0, -slope - 0.14)) * edge * 0.6 * smooth(1.86, 1.8, y) * (1 - 0.9 * smooth(0.075, 0.05, x) * smooth(NOSE.end - 0.004, NOSE.end + 0.008, y)), light = clamp01(Math.max(0, -hollow) * 0.34 + 0.75 * Math.max(0, slope - 0.06)) * edge * 0.45 * smooth(1.82, 1.76, y) * (at_[Y] < 1.6 && x < 0.1 ? smooth(1.3, 2.0, seen[o + 8]) : 1);
    for (let s = 1; s > -2; s -= 2) {
      const L = lamp(s * x);
      put(s, 92, 34, 14, dark);
      put(s, 255, mix(232, 200, lip), mix(176, 130, lip), light);
      put(s, mix(178, 206, L), mix(100, 126, L), mix(44, 58, L), honey);
    }
  };
  /** Below the cheeks everything outside the muzzle lies in a deep warm shade with a rounded outline, which fades away round the sides. */
  const shade = o => {
    const y = at_[Y], low = at_[CHEEK_LOW], t = seen[o], x = seen[o + 1], e = seen[o + 9], deep = smooth(1.38, 1.48, y);
    const outside = seen[o + 4] < 9 ? Math.max(smooth(0.9, 1.1, e), smooth(-0.006, 0.012, y - at_[FOLD]) * smooth(0.05, 0.078, x)) : 1, spread = 0.012 + 0.045 * smooth(0.6, 1.3, t);
    const k = smooth(low + 0.018 + spread, low - 0.02 - spread, y) * outside * mix(0.25, 1, smooth(1.5, 0.95, t)) * mix(0.55, 0.92, smooth(1.26, 1.45, y)), black = 0.7 * gauss(y - low + 0.022, 0.021) * outside * smooth(1.0, 0.45, t);
    for (let s = 1; s > -2; s -= 2) {
      put(s, mix(66, 46, deep), mix(27, 19, deep), mix(18, 14, deep), k);
      put(s, 48, 20, 16, black);                                               // nearly black only right under the cheek
    }
  };
  /** Cheeks: warm cream from the lower lid outwards, then golden, then brown underneath. */
  const cheek = o => {
    const y = at_[Y], low = at_[CHEEK_LOW], t = seen[o], x = seen[o + 1], c = (y - 1.586 - 0.09 * (t - 0.64)) / 0.052;
    const apple = 0.96 * smooth(1.35, 0.8, hyp((t - 0.64) / 0.46, c)) * smooth(low - 0.006, low + 0.026, y), brown = 0.7 * apple * smooth(-0.1, -0.85, c);
    const shine = smooth(1.0, 0.3, hyp((t - 0.7) / 0.36, (y - 1.606 - 0.1 * (t - 0.7)) / 0.04)), glint = smooth(1.0, 0.25, hyp((t - 0.81) / 0.3, (y - 1.622) / 0.036)), bounce = 0.3 * gauss(y - low - 0.012, 0.007) * smooth(1.2, 0.8, t) * smooth(0.45, 0.6, t);
    for (let s = 1; s > -2; s -= 2) {
      const L = lamp(s * x);
      put(s, mix(222, 232, L), mix(154, 172, L), mix(82, 94, L), apple);
      put(s, 168, 90, 42, brown);
      put(s, 255, 234, 186, mix(0.55, 0.62, L) * shine);
      put(s, 255, 244, 214, mix(0.35, 0.96, L) * glint);
      put(s, 236, 172, 100, bounce);                                           // light thrown back from below
    }
  };
  /** A thin fold along the jaw, and its shadow on the log. */
  const jaw = o => {
    const y = at_[Y], x = seen[o + 1], e = seen[o + 9], fold = 0.35 * gauss(e - 1.07, 0.09) * smooth(1.4, 1.32, y), cast = smooth(0.98, 1.1, e) * smooth(1.347, 1.307, y) * smooth(1.175, 1.297, y) * smooth(0.2, 0.06, x);
    for (let s = 1; s > -2; s -= 2) { put(s, 96, 36, 18, fold); put(s, 54, 24, 18, mix(0.9, 0.42, smooth(0.04, -0.08, s * x)) * cast); }
  };
  /** Chin and lower lip: a lit crescent around a shade that is deepest in the middle and away from the lamp, gone before the corners; the lip brown and full, with a short shine on the lit half. */
  const chin = o => {
    const y = at_[Y], x = seen[o + 1], m = seen[o + 5], bowl = m + 0.071 * clamp01(1 - (x / 0.1) ** 2) ** 0.8;        // > 0 inside the shade below the mouth
    const crescent = smooth(0.006, -0.024, bowl) * smooth(1.08, 0.66, seen[o + 9]) * smooth(-0.004, -0.022, m), below = smooth(-0.012, 0.014, bowl) * smooth(-0.018, -0.033, m) * smooth(0.098, 0.066, x), far = 0.85 * smooth(-0.01, 0.02, bowl) * smooth(0.0, -0.01, m) * smooth(MOUTH.half + 0.009, MOUTH.half - 0.014, x);
    const lip = 0.92 * smooth(-0.03, -0.018, m / mix(0.55, 1, seen[o + 6])) * smooth(-0.001, -0.007, m) * clamp01(1 - pow4(x / 0.093));
    for (let s = 1; s > -2; s -= 2) {
      const X = s * x, L = lamp(X);
      const lit = smooth(0.045, -0.04, X);
      put(s, mix(80, 210, lit), mix(35, 130, lit), mix(26, 72, lit), mix(0.86, 0.92, lit) * crescent);
      put(s, 252, 212, 156, mix(0.1, 0.75, L) * gauss(hyp((X + 0.05) / 2.1, y - 1.343 - 2.8 * (X + 0.015) ** 2), 0.021));
      put(s, 44, 19, 16, mix(0.76, 0.95, smooth(-0.075, 0.01, X)) * below);
      put(s, 52, 24, 20, (1 - L) * far);
      put(s, 86, 43, 35, lip * mix(0.2, 1, smooth(0.02, -0.03, X)));
      if (X < -0.009 && X > -0.081) put(s, 228, 186, 170, 0.92 * (1 - ((X + 0.045) / 0.036) ** 2) * gauss(m + 0.0135, 0.0046));
    }
  };
  /** The pale skin between nose, cheek fold and mouth, and the shade that falls from the nose. */
  const upperLip = o => {
    const y = at_[Y], x = seen[o + 1], end = under(x), m = seen[o + 5], q = clamp01((y - 1.44) / (NOSE.end - 1.44)), wide = 0.027 + 0.025 * (1 - (1 - q) ** 2), soft = mix(0.017, 0.011, q);
    const pale = smooth(0.005, 0.013, m) * smooth(0.004, -0.012, y - at_[FOLD]) * smooth(0.118, 0.1, x), fall = mix(0.95, 0.96, q) * smooth(end + 0.007, end - 0.005, y) * smooth(-0.004, 0.006, m);
    for (let s = 1; s > -2; s -= 2) {
      const X = s * x, L = lamp(X), edge = Math.abs(X - 0.005 * (1 - q)) - wide;       // < 0 in the shade
      put(s, mix(172, 246, L), mix(100, 209, L), mix(66, 155, L), mix(0.85, 0.96, L) * pale);
      put(s, mix(54, 44, q), mix(23, 19, q), mix(18, 14, q), fall * smooth(soft, -soft, edge));
    }
  };
  /** Nose: one unbroken pale strip down to the tip, with an orange flank and a shaded one, */
  const bridge = o => {
    const y = at_[Y], x = seen[o + 1], end = under(x), shadow = 0.8 * smooth(1.6, 1.64, y) * smooth(1.77, 1.73, y), flank = 0.85 * gauss(x - 0.034, 0.013) * smooth(1.57, 1.6, y) * smooth(1.77, 1.71, y), strip = 0.98 * smooth(1.79, 1.7, y) * smooth(end + 0.008, end + 0.026, y);
    const base = 0.95 * smooth(end + 0.008, end + 0.019, y) * smooth(1.59, 1.56, y) * smooth(0.062, 0.045, x);
    for (let s = 1; s > -2; s -= 2) {
      const X = s * x, L = lamp(X), lit = mix(0.8, 1, L);
      put(s, mix(214, 240, L), mix(142, 184, L), mix(80, 112, L), base);
      put(s, 66, 24, 14, shadow * (1 - L) * smooth(0.019, 0.032, X) * smooth(0.075, 0.045, X));
      put(s, 224, 146, 72, flank * lit * (s < 0 ? 1 : 0.4));
      put(s, 255, 237, 196, strip * Math.exp(-pow4((X - 0.001) / 0.0165)));
      put(s, 255, 237, 196, 0.96 * lit * smooth(1.05, 0.4, hyp((X + 0.001) / 0.031, (y - NOSE.tip - 0.004) / 0.033)));
    }
  };
  /** small round wings and a dark underside. */
  const wings = o => {
    const y = at_[Y], x = seen[o + 1], end = under(x), wing = seen[o + 8], body = 0.92 * smooth(1.3, 0.8, wing) * smooth(0.02, 0.034, x), spot = smooth(1.15, 0.1, hyp((x - 0.043) / 0.0205, (y - NOSE.wing - 0.005) / 0.0165));
    const shade = 0.92 * smooth(end + 0.017, end + 0.005, y) * smooth(end - 0.02, end - 0.006, y) * smooth(0.07, 0.048, x);
    const crease = 0.7 * gauss(wing - 1.42, 0.2) * smooth(0.05, 0.062, x) * smooth(NOSE.wing + 0.014, NOSE.wing - 0.01, y) * smooth(NOSE.end - 0.01, NOSE.end + 0.004, y);
    for (let s = 1; s > -2; s -= 2) {
      const L = lamp(s * x);
      put(s, mix(218, 240, L), mix(146, 180, L), mix(86, 110, L), body);
      put(s, 255, 234, 192, mix(0.68, 0.96, L) * spot);
      put(s, 44, 19, 13, shade);                                              // it lies in its own shade as well
      put(s, 74, 30, 18, crease);
    }
  };
  /** The line of the mouth and a small dimple at each end. */
  const mouth = o => {
    const y = at_[Y], x = seen[o + 1], lip = seen[o + 6], line = 0.98 * gauss(seen[o + 5] + 0.0006, Math.max(0.45 * dy, 0.0026 + 0.0082 * lip * lip)) * smooth(MOUTH.half + 0.009, MOUTH.half - 0.014, x), dimple = 0.35 * gauss(hyp(x - MOUTH.half - 0.008, y - SMILE_END - 0.004), 0.0095);
    for (let s = 1; s > -2; s -= 2) { put(s, 28, 11, 10, line); put(s, 60, 21, 12, dimple); }
  };
  /** Eye sockets: nearly black under the brow and beside the nose, wine red outwards, ending just outside the lids. */
  const socket = o => {
    const x = seen[o + 1], u = seen[o + 2], v = seen[o + 3], eye = seen[o + 4], over = smooth(0.004, -0.012, seen[o + 7]) * smooth(-0.02, 0.012, v) * smooth(-0.118, -0.094, u) * smooth(0.12, 0.078, u + 0.25 * Math.max(0, v - 0.03));
    const above = smooth(-0.03, 0.02, v), inner = smooth(-0.04, -0.075, u), roll = 0.5 * over * gauss(eye - 1.42, 0.09) * smooth(0.0, 0.03, v);
    const arc = clamp01(1 - (u / (LID.out + RIM.side + 0.002)) ** 2), rim = 0.07 * u - (LID.down + RIM.down) * arc ** 0.62, crease = 0.009 + 0.016 * arc;      // the edge of the lower lid, and the fold below it
    const fold = 0.94 * (1 - above) * smooth(rim - crease, rim - crease * 0.45, v) * smooth(LID.out + 0.014, LID.out - 0.014, Math.abs(u));
    for (let s = 1; s > -2; s -= 2) {
      const out = smooth(-0.02, 0.07, u) * mix(0.55, 1, lamp(s * x));
      put(s, mix(42, 98, out), mix(17, 41, out), mix(16, 31, out), over * mix(0.94, 0.76, out));
      put(s, 168, 92, 62, roll * out);                                         // a lighter roll of skin between lid and brow
      put(s, 36, 15, 12, 0.96 * Math.max(above, inner) * smooth(mix(1.16, 1.32, Math.max(above * (1 - out), inner)), 1.1, eye));
      put(s, 48, 21, 16, fold);
    }
  };
  /** Brows: soft, dark grey-brown, thin at both ends, melting into the socket below; the left one arches higher. */
  const brows = o => {
    const x = seen[o + 1], u = seen[o + 2], p = (u + 0.1) / 0.198, thick = 0.0158 * smooth(-0.5, 0.28, p) * clamp01((1.03 - p) / 0.6) ** 0.8, ends = 0.95 * smooth(-0.05, 0.12, p) * smooth(1.05, 0.9, p), pale = 0.6 * gauss(u, 0.05);
    for (let s = 1; s > -2; s -= 2) {
      const b = seen[o + 7] - (s < 0 ? 0.006 * smooth(-0.1, 0.0, u) : 0), grey = smooth(-0.6, 1.1, b / Math.max(0.001, thick));
      put(s, 255, 240, 204, pale * mix(0.8, 1, lamp(s * x)) * gauss(b - 0.025, 0.01));
      put(s, mix(36, 118, grey), mix(26, 103, grey), mix(24, 95, grey), ends * smooth(thick + 0.007, thick - 0.007, b) * smooth(-thick - 0.012, -thick, b));
    }
  };
  const store = (k, o, coat) => {
    const solid = px[o + 3];
    if (solid > 0) { all[k] = px[o] / solid; all[k + 1] = px[o + 1] / solid; all[k + 2] = px[o + 2] / solid; all[k + 3] = solid * coat; }
  };
  const layRow = j => {
    const y = FACE_Y[1] - j * dy, ends = smooth(FACE_Y[0], FACE_Y[0] + 0.12, y) * smooth(FACE_Y[1], FACE_Y[1] - 0.04, y), up = Math.max(0, j - 1) * half, down = Math.min(h - 1, j + 1) * half;
    at_[Y] = y;
    for (let i = 0, k = j * half, o = k * KEYS; i < half; i++, k++, o += KEYS) {
      const t = seen[o], x = seen[o + 1], eye = seen[o + 4], brow = seen[o + 7], inFace = eye < 9, low = 1.532 + 0.022 * smooth(0.75, 1.1, t) + 0.22 * Math.max(0, 0.42 - t) ** 2, beside = x < 0.085 && y > 1.47 && y < 1.8;
      px.fill(0);
      at_[CHEEK_LOW] = low; at_[FOLD] = NOSE.wing - 0.014 - 0.5 * (x - 0.06) - 4.8 * Math.max(0, x - 0.06) * Math.max(0, 0.13 - x);
      relief(k, o, up + i, down + i);
      if (y < low + 0.08) shade(o);
      if (inFace) {
        if (y < 1.42) jaw(o);
        if (y > 1.49 && y < 1.72) cheek(o);
        if (y < 1.5 && x < 0.2) chin(o);
        if (y > 1.4 && y < 1.54 && x < 0.13) upperLip(o);
        if (beside) { bridge(o); if (y < 1.6) wings(o); }
        if (y < 1.52 && y > 1.38 && x < 0.16) mouth(o);
        if (y > 1.56) { if (eye < 2.6) socket(o); if (brow > -0.05 && brow < 0.06) brows(o); }
      }
      const coat = smooth(FACE_A, 1.2, t) ** 0.7 * ends * 255;
      store((j * w + w - 1 - i) * 4, 0, coat); store((j * w + i) * 4, 4, coat);
    }
  };
  for (let j = 0; j < h; j++) { measure(j); if (j % 2) yield; }
  near = blur(R, half, h, 0.007 / dy); yield;
  far = blur(R, half, h, 0.024 / dy); yield;
  for (let j = 0; j < h; j++) { layRow(j); yield; }
  const picture = () => { const el = canvas(w, h), ctx = el.getContext('2d'), data = ctx.createImageData(w, h); data.data.set(all); ctx.putImageData(data, 0, 0); return el; };
  const paint = picture();
  if (!detailed) return { paint };
  yield;
  for (let i = 0; i < all.length; i += 4) { all[i + 3] *= smooth(150, 80, all[i]); all[i] = all[i + 2] = 0; all[i + 1] = 225; }       // dark means a fold, and folds do not shine
  return { paint, dull: picture() };
}

/** Colours across the lids, from the eyeball outwards: [where, beside the nose, upper lid, lower lid]. Above the eye two rolls of skin, below it one with a narrow bright crest. */
const LID_INK = [[0, [40, 22, 20], [50, 28, 26], [92, 64, 58]], [0.1, [72, 48, 44], [92, 62, 58], [140, 106, 99]], [0.19, [40, 19, 18], [48, 24, 23], [100, 64, 58]], [0.31, [22, 8, 8], [20, 7, 7], [34, 13, 12]], [0.44, [34, 14, 13], [40, 18, 17], [48, 22, 20]], [0.53, [118, 88, 80], [156, 124, 117], [122, 88, 81]], [0.6, [172, 142, 131], [214, 190, 179], [180, 146, 137]], [0.67, [126, 94, 86], [168, 134, 126], [126, 91, 84]],
  [0.76, [54, 25, 22], [66, 34, 31], [58, 28, 25]], [0.87, [22, 8, 7], [30, 11, 10], [40, 17, 14]], [1, [22, 9, 7], [32, 13, 10], [44, 18, 14]]];

/** Whoever plays him mostly sees his back: planks from top to bottom with crisp grooves, clear grain that flows around a few knots. */
const BACK = 1.55, GROOVES = [[1.74, 0.6], [2.26, 0.9], [2.83, 0.55], [Math.PI, 0.75], [-2.62, 1], [-2.2, 0.6], [-1.72, 0.8]], KNOTS = [[2.05, 1.62, 1], [-2.45, 1.22, 1.15], [2.52, 0.98, 0.8]];
function paintBack(ctx, size, k, X, Y, bump) {
  const rnd = seededRandom(31), ink = v => (bump ? `rgba(40,40,40,${v * 0.7})` : `rgba(74,24,8,${v})`), pale = v => (bump ? `rgba(190,190,190,${v * 0.5})` : `rgba(255,196,120,${v})`), top = Y(2.0), foot = Y(LOG.y0), perM = Y(0) - Y(1);
  const across = (X(2.5) - X(2)) / (0.5 * 0.19), round = a => (a > Math.PI ? a - TAU : a);          // pixels for a metre round the log and for one up it are not the same
  ctx.lineCap = 'round';
  const grains = bump ? 90 : 230;
  for (let i = 0; i < grains; i++) {
    const a = round(BACK + rnd() * (TAU - 2 * BACK)), y0 = 0.76 + rnd() * 1.2, y1 = Math.min(1.99, y0 + 0.12 + 0.5 * rnd()), dark = rnd() < 0.68, sway = (rnd() - 0.5) * 0.03;
    ctx.strokeStyle = dark ? ink(0.1 + 0.26 * rnd() ** 2) : pale(0.06 + 0.16 * rnd() ** 2); ctx.lineWidth = Math.max(0.7, (0.8 + 1.5 * rnd() ** 2) * k);
    ctx.beginPath();
    for (let j = 0; j <= 14; j++) {
      const y = mix(y0, y1, j / 14); let x = a * 0.19 + sway * Math.sin(y * 5 + i);
      for (const [ka, ky, big] of KNOTS) { const d = x - ka * 0.19, near = gauss(y - ky, 0.05 * big); if (Math.abs(d) < 0.06) x += Math.sign(d || 1) * 0.02 * big * near * Math.exp(-Math.abs(d) / 0.02); }
      ctx[j ? 'lineTo' : 'moveTo'](X(Math.max(-Math.PI, Math.min(Math.PI, x / 0.19))), Y(y));
    }
    ctx.stroke();
  }
  for (const [a, y, big] of KNOTS) for (const [r, v] of [[0.0185, 0.2], [0.0135, 0.3], [0.0085, 0.45], [0.0045, 0.75]]) {
    ctx.beginPath(); ctx.ellipse(X(a), Y(y), r * big * across, r * big * 1.7 * perM, 0, 0, TAU);
    ctx.fillStyle = ink(v * 0.7); ctx.fill(); ctx.strokeStyle = ink(v); ctx.lineWidth = Math.max(0.7, 1.3 * k); ctx.stroke();
  }
  for (const [a, deep] of GROOVES) for (const [dx, wide, paint, v] of [[0, 9, ink, 0.12], [0, 5, ink, 0.17], [-2.1, 1.6, pale, 0.28], [0, 2, ink, 0.72]]) {        // soft shade, a lit edge, the groove
    const g = ctx.createLinearGradient(0, top, 0, foot), w = Math.max(1, wide * k); g.addColorStop(0, paint(0)); g.addColorStop(0.05, paint(v * deep)); g.addColorStop(1, paint(v * deep));
    ctx.fillStyle = g;
    for (const at of a === Math.PI ? [0, size] : [X(a)]) ctx.fillRect(at + dx * Math.max(k, 0.6) - w / 2, top, w, foot - top);
  }
}

/** The log's colours, from the pale crown to the dark foot; bump = true: red = the fine relief of the grain, green = roughness (polished wood, dull folds). */
function paintLog(detailed, face, bump = false) {
  const size = (detailed ? 1536 : 768) * (bump ? 0.5 : 1), el = canvas(size, size), ctx = el.getContext('2d'), rnd = seededRandom(77), k = size / 1536;
  const X = a => size * logU(a), Y = y => size * (1 - logV(y));
  if (bump) { ctx.fillStyle = 'rgb(144,118,144)'; ctx.fillRect(0, 0, size, size); }
  else {
    const g = ctx.createLinearGradient(0, Y(LOG.y1), 0, Y(LOG.y0));
    for (const [y, color] of [[LOG.y1, '#fff2c8'], [1.995, '#f8e8b0'], [1.962, '#f0cf70'], [1.86, '#e9b852'], [1.77, '#d8964a'], [1.6, '#cd8646'], [1.48, '#b06c42'], [1.3, '#a96b42'], [1.16, '#8a5233'], [1.02, '#78442b'], [0.9, '#6e3d28'], [LOG.y0 + 0.004, '#6e3d28'], [LOG.y0, '#432015']])
      g.addColorStop((LOG.y1 - y) / (LOG.y1 - LOG.y0), color);
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  }
  if (!bump) {                                                                // boards of slightly different tone side by side
    let a = -Math.PI;
    for (let i = 0; a < Math.PI; i++) {
      const b = a + 0.26 + 0.3 * rnd(), dark = i % 2 > 0, g = ctx.createLinearGradient(X(a), 0, X(b), 0), v = 0.05 + 0.06 * rnd(), ink = q => (dark ? `rgba(80,30,12,${q})` : `rgba(255,190,120,${q})`);
      g.addColorStop(0, ink(v)); g.addColorStop(0.8, ink(v * 0.7)); g.addColorStop(1, ink(0));
      ctx.fillStyle = g; ctx.fillRect(X(a), 0, X(b) - X(a), size);
      a = b;
    }
  }
  paintGrain(ctx, size, size, rnd, bump ? 160 : 480, bump ? '#404040' : '#7a3512', bump ? '#a0a0a0' : '#d08848', 3 * k, bump ? 0.6 : 0.5);
  // straight seams, as if he were made of planks, fading in and out along the log
  for (const [a, from, to, dark] of [[-0.62, 1.99, 1.86, 0.34], [-0.2, 1.99, 1.84, 0.36], [0.18, 1.99, 1.86, 0.3], [0.55, 1.99, 1.88, 0.3], [-0.55, 1.29, 0.98, 0.42], [-0.12, 1.27, 1.0, 0.42], [-0.12, 1.02, 0.76, 0.34], [0.32, 1.26, 0.76, 0.34],
    [1.25, 1.96, 0.8, 0.2], [-1.25, 1.26, 0.8, 0.22]]) {
    const g = ctx.createLinearGradient(0, Y(from), 0, Y(to)), ink = v => (bump ? `rgba(0,0,0,${v})` : `rgba(84,30,10,${v})`), wide = (Math.abs(a) < 1.2 ? 2.8 : 1.5) * k;
    g.addColorStop(0, ink(0)); g.addColorStop(0.12, ink(dark)); g.addColorStop(0.6, ink(dark * 0.8)); g.addColorStop(1, ink(0));
    ctx.fillStyle = g;
    for (const [grow, alpha] of [[3.2, 0.3], [1.9, 0.4], [0.8, 0.5]]) { ctx.globalAlpha = alpha; ctx.fillRect(X(a) - wide * grow / 2, Y(from), wide * grow, Y(to) - Y(from)); }       // soft edges
    ctx.globalAlpha = 1;
  }
  paintBack(ctx, size, k, X, Y, bump);
  if (bump) {
    ctx.globalCompositeOperation = 'lighten'; ctx.drawImage(face.dull, X(-FACE_A), Y(FACE_Y[1]), X(FACE_A) - X(-FACE_A), Y(FACE_Y[0]) - Y(FACE_Y[1]));
    ctx.fillStyle = 'rgb(0,225,0)'; ctx.fillRect(0, size * (1 - STRIP), size, size * STRIP);
  } else {
    // a polished post in lamplight: a broad soft sheen on his left, darker towards the sides, most of all on his right
    const wash = (y0, y1, stops) => {                                          // a band of shade round the log with a soft lower and upper end
      const el = canvas(256, 64), c = el.getContext('2d'), across = c.createLinearGradient(0, 0, 256, 0), down = c.createLinearGradient(0, 0, 0, 64);
      for (const [a, ink, v] of stops) across.addColorStop(clamp01(logU(a)), `rgba(${ink},${v})`);
      for (const [q, v] of [[0, y1 > 1.99 ? 1 : 0], [0.22, 1], [0.78, 1], [1, y0 < 0.75 ? 1 : 0]]) down.addColorStop(q, `rgba(0,0,0,${v})`);
      c.fillStyle = across; c.fillRect(0, 0, 256, 64);
      c.globalCompositeOperation = 'destination-in'; c.fillStyle = down; c.fillRect(0, 0, 256, 64);
      ctx.drawImage(el, 0, Y(y1), size, Y(y0) - Y(y1));
    };
    ctx.imageSmoothingQuality = 'high';
    const dim = '70,44,37', warm = '232,160,96', side = '84,40,24', honey = '176,98,40';
    wash(0.745, 1.68, [[-Math.PI, side, 0.2], [-2.4, side, 0.14], [-1.75, side, 0.34], [-1.2, side, 0.16], [-0.8, side, 0], [-0.79, warm, 0], [-0.36, warm, 0.2], [0.02, warm, 0], [0.03, dim, 0], [0.55, dim, 0.5], [1.1, dim, 0.62], [1.8, dim, 0.45], [2.5, side, 0.16], [Math.PI, side, 0.2]]);
    wash(1.5, 2.018, [[-Math.PI, honey, 0.3], [-1.45, honey, 0.72], [-1.0, honey, 0.55], [-0.6, honey, 0], [0.45, honey, 0], [0.95, honey, 0.55], [1.5, honey, 0.62], [Math.PI, honey, 0.3]]);
    wash(0.86, 1.3, [[-1.85, '48,20,12', 0], [-1.45, '48,20,12', 0.4], [-1.2, '48,20,12', 0.36], [-0.85, '48,20,12', 0], [0.75, '48,20,12', 0], [1.2, '48,20,12', 0.42], [1.5, '48,20,12', 0.45], [2, '48,20,12', 0]]);        // each arm shades the log beside it
    ctx.drawImage(face.paint, X(-FACE_A), Y(FACE_Y[1]), X(FACE_A) - X(-FACE_A), Y(FACE_Y[0]) - Y(FACE_Y[1]));
    // the plain colours along the lower edge: lids from their inner to their outer edge, the cut below, the top
    const h = size * STRIP, slices = 12, tone = (a, b, k) => `rgb(${[0, 1, 2].map(i => Math.round(mix(a[i], b[i], k)))})`;
    for (let i = 0; i < slices; i++) {                                         // from the shaded upper lid down to the lower one
      const strip = ctx.createLinearGradient(0, 0, size / 2, 0), p = (i + 0.5) / slices, inner = smooth(0.24, 0.06, p), k = smooth(0.35, 0.72, p);
      for (const [at, nose, upper, lower] of LID_INK) strip.addColorStop(at, tone([0, 1, 2].map(c => mix(upper[c], lower[c], k)), nose, inner));
      ctx.fillStyle = strip; ctx.fillRect(0, size - h + h * i / slices, size / 2, h / slices + 1);
    }
    ctx.fillStyle = '#a8764f'; ctx.fillRect(size / 2, size - h, size * 0.4, h - 2 * k);
    ctx.fillStyle = '#fbe9b6'; ctx.fillRect(size * 0.9, size - h, size * 0.1, h - 2 * k);                     // the top: straight boards again, with a pale rim
    for (const [x, ink, most] of [[0.95, '150,90,36', 0.3], [0.7, '92,46,22', 0.6]]) for (const [r, v] of [[0.97, 0.7], [0.8, 0.5], [0.66, 1], [0.47, 0.6], [0.3, 1], [0.12, 0.8]]) {        // the rings of a cut trunk, a little off the middle
      ctx.strokeStyle = `rgba(${ink},${most * v})`; ctx.lineWidth = Math.max(0.8, 2.2 * k);
      ctx.beginPath(); ctx.ellipse(size * (x + 0.004 * (1 - r)), size - h * (0.5 + 0.04 * (1 - r)), size * 0.045 * r, h * 0.42 * r, 0, 0, TAU); ctx.stroke();
    }
  }
  return el;
}

/** Pale wood, tinted by vertex colour: the left half is polished almost smooth (limbs, hands, feet), the right half shows its long grain (bat). */
function paintPlainWood() {
  const el = canvas(256, 512), ctx = el.getContext('2d');
  ctx.fillStyle = '#f3ebe0'; ctx.fillRect(0, 0, 256, 512);
  paintGrain(ctx, 256, 512, seededRandom(5), 200, '#9a6f49', '#ffffff', 8, 0.22);
  ctx.save(); ctx.beginPath(); ctx.rect(128, 0, 128, 512); ctx.clip();
  paintGrain(ctx, 256, 512, seededRandom(9), 260, '#7a4a28', '#ffffff', 8, 1.15);
  for (const [x, w, a] of [[139, 1.6, 0.5], [161, 2.2, 0.42], [190, 1.6, 0.5], [213, 2.4, 0.4], [237, 1.6, 0.5]]) { ctx.globalAlpha = a * 0.55; ctx.fillStyle = '#7a4c2a'; ctx.fillRect(x, 0, w, 512); }
  ctx.restore();
  return el;
}

function paintEye(scale) {
  const el = canvas(1024 * scale, 512 * scale), ctx = el.getContext('2d'), x = 768, y = 256, deg = 1024 / 360;
  ctx.scale(scale, scale); ctx.fillStyle = '#fffdfa'; ctx.fillRect(0, 0, 1024, 512);
  const disc = (r, fill, dx = 0, dy = 0) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x + dx * deg, y + dy * deg, r * deg, 0, TAU); ctx.fill(); };
  // the white turns grey-brown towards its rim, and lies in the shade of the upper lid
  const rim = ctx.createRadialGradient(x, y, 32 * deg, x, y, 60 * deg);
  rim.addColorStop(0, 'rgba(120,92,80,0)'); rim.addColorStop(0.45, 'rgba(120,92,80,.4)'); rim.addColorStop(1, 'rgba(80,50,42,.95)');
  disc(90, rim);
  const lid = ctx.createLinearGradient(0, y - 48 * deg, 0, y + 46 * deg);
  lid.addColorStop(0, 'rgba(74,50,42,.95)'); lid.addColorStop(0.13, 'rgba(92,72,66,.7)'); lid.addColorStop(0.31, 'rgba(110,92,84,0)'); lid.addColorStop(0.66, 'rgba(110,86,76,0)'); lid.addColorStop(0.86, 'rgba(98,72,62,.62)'); lid.addColorStop(1, 'rgba(80,54,46,.9)');
  ctx.fillStyle = lid; ctx.fillRect(x - 256, 0, 512, 512);
  const iris = ctx.createRadialGradient(x, y, 12 * deg, x, y, 30 * deg);
  iris.addColorStop(0, '#07090b'); iris.addColorStop(0.3, '#0f1217'); iris.addColorStop(0.55, '#1d2129'); iris.addColorStop(0.85, '#171a21'); iris.addColorStop(0.95, '#0c0706'); iris.addColorStop(1, '#0c0706');
  disc(30.6, 'rgba(12,7,6,.4)'); disc(29.6, iris); disc(15.5, '#050303');
  // one small uneven glint across the edge of the iris
  for (const [r, a, dx, dy] of [[5.6, 0.3, 11.5, -21], [4.4, 0.55, 11.5, -21.4], [3.2, 0.95, 12, -22], [2.5, 0.9, 9.4, -19.6], [2, 0.8, 13.6, -24.6]]) disc(r, `rgba(255,252,246,${a})`, dx, dy);
  disc(8, 'rgba(120,112,112,.06)', -7, 16);
  return el;
}

// ---- organic parts: smooth unions of tapered capsules, meshed once --------------------------------

/** Distance to a capsule from a to b whose radius goes from ra to rb. Every field knows a ball around itself: [x, y, z, radius]. */
const cone = (a, b, ra, rb) => {
  const [ax, ay, az] = a, bx = b[0] - ax, by = b[1] - ay, bz = b[2] - az, l2 = bx * bx + by * by + bz * bz, k = 1 / (l2 || 1), dr = rb - ra;
  const field = (x, y, z) => {
    x -= ax; y -= ay; z -= az;
    const t = clamp01((x * bx + y * by + z * bz) * k), dx = x - bx * t, dy = y - by * t, dz = z - bz * t;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - ra - dr * t;
  };
  field.ball = [ax + bx / 2, ay + by / 2, az + bz / 2, Math.sqrt(l2) / 2 + Math.max(ra, rb)];
  return field;
};
const blend = (a, b, k) => { const h = k - Math.abs(a - b); return h > 0 ? Math.min(a, b) - h * h / k * 0.25 : Math.min(a, b); };
/** Smooth union. A part whose ball is further away than the distance found so far cannot change it and is skipped. */
const union = (list, k) => {
  const n = list.length, balls = new Float64Array(list.flatMap(f => f.ball)), field = (x, y, z) => {
    let d = 9;
    for (let i = 0; i < n; i++) {
      const o = i * 4, dx = x - balls[o], dy = y - balls[o + 1], dz = z - balls[o + 2], reach = d + k + balls[o + 3];
      if (reach > 0 && dx * dx + dy * dy + dz * dz < reach * reach) d = blend(d, list[i](x, y, z), k);
    }
    return d;
  };
  const c = [0, 1, 2].map(i => list.reduce((sum, f) => sum + f.ball[i], 0) / n);
  field.ball = [...c, Math.max(...list.map(f => hyp(f.ball[0] - c[0], f.ball[1] - c[1], f.ball[2] - c[2]) + f.ball[3])) + k];
  return field;
};
/** A finger or toe through several points: [x, y, z, radius]. */
const chain = (...points) => union(points.slice(1).map((p, i) => cone(points[i], p, points[i][3], p[3])), 0.004);

/** Turns the normal n towards (x, y, z), the one of the limb this part slips into, so the seam between them cannot be seen. */
const lean = (n, x, y, z, k) => { if (k > 0) { const l = hyp(x, y, z) || 1; for (const [i, v] of [x, y, z].entries()) n[i] = mix(n[i], v / l, k); const m = hyp(n[0], n[1], n[2]) || 1; n[0] /= m; n[1] /= m; n[2] /= m; } };

/** Surface nets over the grid lines xs, ys, zs; vertices are then pulled onto the surface. color(x, y, z) => THREE.Color; creases get darker. */
function meshSdf(THREE, f, [xs, ys, zs], color, uvAt, seam = null) {
  const nx = xs.length, ny = ys.length, nz = zs.length, V = new Float32Array(nx * ny * nz), id = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const d = V[id(i, j, k)] = f(xs[i], ys[j], zs[k]);
    for (const from = xs[i]; i + 2 < nx && xs[i + 2] - from < Math.abs(d) * 0.8;) V[id(++i, j, k)] = d;        // nothing can be nearer than d: skip ahead
  }
  const out = { position: [], normal: [], uv: [], color: [], index: [] }, cell = new Int32Array(nx * ny * nz).fill(-1), e = 0.002, v = new Float64Array(8), p = new Float64Array(3);
  const grid = [xs, ys, zs], corner = [0, 0, 0], g = [0, 0, 0];
  const grad = (x, y, z) => {                                                 // from the four corners of a tetrahedron
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e), gx = a - b - c + d, gy = c + d - a - b, gz = b + d - a - c, l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    g[0] = gx / l; g[1] = gy / l; g[2] = gz / l;
  };
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) if ((v[c] = V[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]) <= 0) inside++;
    if (inside === 0 || inside === 8) continue;
    let n = 0; p.fill(0);
    for (let c = 0; c < 8; c++) for (let axis = 0; axis < 3; axis++) {
      const o = c | 1 << axis;
      if (o === c || v[c] > 0 === v[o] > 0) continue;
      corner[0] = i + (c & 1); corner[1] = j + (c >> 1 & 1); corner[2] = k + (c >> 2);
      const t = v[c] / (v[c] - v[o]);
      for (let q = 0; q < 3; q++) p[q] += grid[q][corner[q]] + (q === axis ? t * (grid[q][corner[q] + 1] - grid[q][corner[q]]) : 0);
      n++;
    }
    let x = p[0] / n, y = p[1] / n, z = p[2] / n;
    // first along the slope between the corners of the cell, then along the true one
    const near = d => Math.max(-0.006, Math.min(0.006, d));
    for (let axis = 0; axis < 3; axis++) { let sum = 0; for (let c = 0; c < 8; c++) sum += c >> axis & 1 ? v[c] : -v[c]; const at = [i, j, k][axis]; g[axis] = sum / (grid[axis][at + 1] - grid[axis][at]); }
    const steep = hyp(g[0], g[1], g[2]) || 1;
    let d = near(f(x, y, z)) / steep;
    x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    grad(x, y, z); d = near(f(x, y, z));
    x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    const open = 0.6 * clamp01(f(x + g[0] * 0.008, y + g[1] * 0.008, z + g[2] * 0.008) / 0.008) + 0.4 * clamp01(f(x + g[0] * 0.022, y + g[1] * 0.022, z + g[2] * 0.022) / 0.022), c = color(x, y, z), shade = mix(0.3, 1, open);
    if (seam) seam(x, y, z, g);
    cell[id(i, j, k)] = out.position.length / 3;
    out.position.push(x, y, z); out.normal.push(...g); out.uv.push(...uvAt(x, y, z)); out.color.push(c.r * shade, c.g * shade ** 1.35, c.b * shade ** 1.5);
  }
  const quad = (a, b, c, d, flip) => { if (a >= 0 && b >= 0 && c >= 0 && d >= 0) out.index.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d])); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = V[id(i, j, k)] > 0, C = (a, b, c) => cell[id(i - a, j - b, k - c)];
    if (V[id(i + 1, j, k)] > 0 !== here) quad(C(0, 1, 1), C(0, 0, 1), C(0, 0, 0), C(0, 1, 0), here);
    if (V[id(i, j + 1, k)] > 0 !== here) quad(C(1, 0, 1), C(1, 0, 0), C(0, 0, 0), C(0, 0, 1), here);
    if (V[id(i, j, k + 1)] > 0 !== here) quad(C(1, 1, 0), C(0, 1, 0), C(0, 0, 0), C(1, 0, 0), here);
  }
  return geometry(THREE, out);
}

/** The same part for the other side of the body. */
function mirror(THREE, g) {
  const flip = name => Array.from(g.attributes[name].array, (v, i) => (i % 3 ? v : -v)), i = Array.from(g.index.array);
  for (let k = 0; k < i.length; k += 3) [i[k + 1], i[k + 2]] = [i[k + 2], i[k + 1]];
  return geometry(THREE, { position: flip('position'), normal: flip('normal'), uv: Array.from(g.attributes.uv.array), color: Array.from(g.attributes.color.array), index: i });
}

/** Merge geometries that have the same attributes. */
function join(THREE, list) {
  const out = { position: [], normal: [], uv: [], color: [], index: [] };
  for (const g of list) {
    const first = out.position.length / 3;
    for (const name of ['position', 'normal', 'uv', 'color']) for (const v of g.attributes[name].array) out[name].push(v);
    for (const i of g.index.array) out.index.push(first + i);
    g.dispose();
  }
  return geometry(THREE, out);
}
const lines = (a, b, step) => { const n = Math.max(2, Math.ceil((b - a) / step)); return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); };

const TAN = '#cb986c', TAN_PALE = '#ebc9a2', ANKLE_INK = '#804a34', NAIL = '#f0cfa2';        // arms and hands, their light side, the legs where they meet the feet, toenails
/** Texture coordinates on the polished half of the wood. */
const calm = (u, v) => [0.25 + 0.21 * Math.sin(u), v];

/** Big human foot. The right foot; origin at the ankle (ANKLE above the sole), toes towards -Z. */
function buildFoot(THREE, detailed) {
  const S = -1, up = ANKLE;                                                  // the big toe is on the inside
  // [across, start z, tip z, radius]; they fan out towards the tips
  const toes = [[0.0715, -0.218, -0.312, 0.0314], [0.0195, -0.228, -0.318, 0.0193], [-0.0195, -0.22, -0.309, 0.0189], [-0.0568, -0.2, -0.289, 0.0184], [-0.0905, -0.173, -0.259, 0.0176]], tipX = x => x * (x > 0.05 ? 1.05 : 1.1);
  const rays = toes.map(([x, z], i) => cone([x * 0.22, 0.083, -0.012], [x * 0.9, i ? 0.027 : 0.034, z + 0.034], 0.031, i ? 0.0165 : 0.0305));
  const body = union([...rays, cone([0, 0.04, 0.056], [0, 0.1, 0.028], 0.041, 0.033), cone([0, 0.21, 0.034], [0, 0.112, 0.031], 0.0165, 0.0295), cone([-0.018, 0.032, 0.02], [-0.058, 0.023, -0.095], 0.031, 0.021), cone([0.01, 0.06, 0.02], [0.058, 0.04, -0.13], 0.029, 0.028)], 0.032);
  const bones = union([cone([0.031, 0.112, 0.026], [0.033, 0.108, 0.03], 0.0125, 0.0125), cone([-0.031, 0.102, 0.034], [-0.033, 0.098, 0.036], 0.0125, 0.0125)], 0.01);        // the ankle stands out on both sides
  // every toe rises over its knuckle and comes down to a soft pad, flattened on top; the big one is only a little larger
  const digits = union(toes.map(([x, z, tip, r], i) => i ? chain([x * 0.95, 0.033, z + 0.03, r * 0.88], [mix(x, tipX(x), 0.6), 0.029, mix(z, tip, 0.35), r * 0.9], [tipX(x), r + 0.0005, tip + r * 1.3, r * 1.02], [tipX(x) * 1.005, r - 0.001, tip + r, r])
    : chain([x * 0.93, 0.035, z + 0.03, r * 0.88], [x * 0.99, 0.034, mix(z, tip, 0.35), r * 0.92], [tipX(x) - 0.004, r - 0.002, tip + r * 1.3, r], [tipX(x) + 0.004, r - 0.003, tip + r * 1.05, r * 0.98])), detailed ? 0.002 : 0.006);
  const foot = (x, y, z) => { const d = blend(blend(body(x, y, z), bones(x, y, z), 0.012), digits(x, y, z), detailed ? 0.013 : 0.014), h = Math.max(0, 0.008 - Math.abs(d + y)) / 0.008; return Math.max(d, -y) + h * h * 0.002; };
  const f = (x, y, z) => foot(x * S, y + up, z + 0.034), tan = new THREE.Color('#b38053'), pale = new THREE.Color('#e2bd90'), side = new THREE.Color('#7d472b'), leg = new THREE.Color(ANKLE_INK).multiply(new THREE.Color(...LEG)), nail = new THREE.Color(NAIL), toe = new THREE.Color('#522619'), c = new THREE.Color();
  const zs = [...lines(-0.39, -0.18, detailed ? 0.0112 : 0.021), ...lines(-0.18, 0.08, detailed ? 0.02 : 0.043).slice(1)];
  // grid lines run along the toes and the gaps between them, so even a coarse mesh keeps all five apart
  const cs = toes.map(([x, , , r]) => [tipX(x), r]), gaps = cs.slice(1).map(([x, r], i) => (x + r + cs[i][0] - cs[i][1]) / 2), k = detailed ? [0.62, 0, -0.62] : [0.55, -0.55];
  const xs = [cs[0][0] + 0.05, cs[0][0] + (detailed ? 0.0375 : 0.0395), ...cs.flatMap(([x, r], i) => [...k.map(q => x + q * r), ...(i < 4 ? [gaps[i]] : [])]), cs[4][0] - (detailed ? 0.0195 : 0.021), cs[4][0] - 0.036].map(x => -x);
  return meshSdf(THREE, f, [xs, [...(detailed ? [] : [-up - 0.04]), ...lines(-up - 0.016, 0.066, detailed ? 0.0145 : 0.0235)], zs], (x, y, z) => {
    const X = x * S, Y = y + up, Z = z + 0.034, i = gaps.findIndex(g => X > g), [tx, zStart, tip, r] = toes[i < 0 ? 4 : i], on = (X - mix(tx, tipX(tx), 0.8)) / r;
    c.copy(tan).lerp(side, 0.75 * smooth(0.05, 0.012, Y) * smooth(-0.25, -0.2, Z) + 0.4 * smooth(0.035, 0.012, Y));                 // the sides and the soles are darker
    c.lerp(pale, 0.85 * smooth(0.03, 0.062, Y + 0.12 * (Z + 0.2)) * smooth(0.045, 0.0, Math.abs(X - 0.012 - 0.25 * Math.max(0, -Z - 0.1))) * smooth(-0.29, -0.2, Z) * smooth(0.03, -0.03, Z));        // the bright instep
    c.lerp(pale, 0.5 * smooth(-0.22, -0.25, Z) * smooth(0.7, 0.2, Math.abs(on)) * smooth(0.02, 0.034, Y));
    c.multiplyScalar(1 - 0.62 * smooth(mix(zStart, tip, -0.1), mix(zStart, tip, 0.2), Z) * smooth(0.66, 1.0, Math.abs(on)) * smooth(tip + r * 0.2, tip + r * 1.2, Z));      // dark lines between the toes, running up into the foot
    for (const t of [0.0215, -0.0175, -0.055]) c.multiplyScalar(1 - 0.12 * gauss(X - t * mix(0.45, 1, smooth(-0.04, -0.19, Z)) - 0.009, 0.0055) * smooth(-0.04, -0.09, Z) * smooth(-0.23, -0.19, Z));      // tendons
    c.lerp(toe, 0.6 * smooth(tip + r * 2.0, tip + r * 0.5, Z) * smooth(r * 1.7, r * 0.7, Y));                                   // the tips are darker and redder
    c.lerp(nail, 0.6 * smooth(0.8, 0.55, Math.abs(on)) * smooth(r * 1.3, r * 1.5, Y) * smooth(tip + r * 2.0, tip + r * 1.7, Z) * smooth(tip + r * 0.0, tip + r * 0.25, Z));
    c.lerp(leg, smooth(0.035, 0.14, Y + 0.45 * Z));
    return c.multiplyScalar(1 - 0.4 * smooth(0.35, -0.6, -z / hyp(x, z)) * smooth(0.09, 0.145, Y));
  }, (x, y, z) => calm(x * 14, z * 0.8 + y * 0.5), (x, y, z, n) => lean(n, x, 0, z, smooth(-0.012, 0.03, y)));
}

/** Skin of the hands: light on top of the hand, warmer towards the finger tips. */
const handSkin = THREE => { const tan = new THREE.Color(TAN), pale = new THREE.Color(TAN_PALE), tip = new THREE.Color('#b87450'), c = new THREE.Color(); return (light, end) => c.copy(tan).lerp(pale, 0.5 * light).lerp(tip, 0.6 * end); };

/** Left hand hanging from the wrist: fingers along -Y, palm towards +X, thumb towards -Z. Relaxed: slim fingers side by side, curling in more and more. */
function buildOpenHand(THREE, detailed) {
  const palm = union([cone([0, 0.008, 0], [0, -0.004, 0], 0.0115, 0.0128), cone([0, -0.004, 0], [0.002, -0.03, 0], 0.0132, 0.0168), cone([0, -0.026, -0.009], [0.002, -0.072, -0.0185], 0.0155, 0.0125), cone([0, -0.026, 0.004], [0.001, -0.075, 0.002], 0.0155, 0.0125), cone([0, -0.026, 0.009], [0.002, -0.07, 0.02], 0.0145, 0.0115)], 0.016);
  const finger = (z, y, len, spread, r) => [[0, y, z, r * 1.12], [0.004, y - len * 0.38, z + spread * 0.35, r * 1.02], [0.0165, y - len * 0.7, z + spread * 0.7, r * 0.88], [0.034, y - len * 0.93, z + spread, r * (detailed ? 0.68 : 0.98)]];
  const fingers = [finger(-0.0225, -0.072, 0.084, -0.004, 0.0108), finger(-0.0068, -0.076, 0.094, -0.0005, 0.0108), finger(0.0086, -0.075, 0.088, -0.001, 0.0104), finger(0.0232, -0.068, 0.071, -0.001, 0.0094)];
  const thumb = [[0.003, -0.014, -0.01, 0.0135], [0.008, -0.042, -0.041, 0.0128], [0.014, -0.07, -0.064, 0.0112], [0.02, -0.094, -0.076, detailed ? 0.0078 : 0.0095]];
  const digits = union([...fingers.map(p => chain(...p)), chain(...thumb)], detailed ? 0.003 : 0.008), f = (x, y, z) => blend(palm(x, y, z), digits(x, y, z), detailed ? 0.008 : 0.013);
  const skin = handSkin(THREE), step = detailed ? 0.0072 : 0.0106, zs = detailed ? [-0.098, -0.09, -0.083, -0.0755, -0.068, -0.061, -0.0535, -0.046, -0.0385, -0.0325, -0.0255, -0.0205, -0.0145, -0.009, -0.004, 0.001, 0.006, 0.0105, 0.0152, 0.019, 0.0245, 0.031, 0.04] : [-0.1, -0.087, -0.075, -0.0635, -0.052, -0.0415, -0.033, -0.0225, -0.0143, -0.0065, 0.0008, 0.0084, 0.0152, 0.023, 0.034];
  return meshSdf(THREE, f, [lines(-0.034, 0.056, step), lines(-0.202, 0.03, step * (detailed ? 1.7 : 1.62)), zs], (x, y, z) => skin(smooth(0.012, -0.012, x) * smooth(-0.13, -0.05, y), smooth(-0.09, -0.17, y)), (x, y, z) => calm(z * 14, y * 0.8), (x, y, z, n) => lean(n, x, 0, z, smooth(-0.034, -0.008, y)));
}

const FINGER = { y: -0.031, step: 0.0205 };
/** Fist around a grip that runs along Y; the palm and wrist are at +Z, the knuckles curl round the front. */
function buildFist(THREE, detailed) {
  const palm = union([cone([0.001, 0, 0.08], [0.006, 0.0, 0.046], 0.0118, 0.02), cone([0.011, -0.023, 0.034], [0.011, 0.023, 0.034], 0.013, 0.0145)], 0.018), digits = [];
  for (let i = 0; i < 4; i++) {
    const y = FINGER.y + i * FINGER.step, r = (detailed ? 0.0103 : 0.0114) + 0.0005 * Math.min(i, 3 - i), R = 0.029, points = [];
    for (let k = 0; k < 6; k++) { const a = 1.25 - k * 0.92; points.push([Math.cos(a) * R + 0.002, y, Math.sin(a) * R, r * (1 - 0.02 * k)]); }
    digits.push(chain(...points));
  }
  digits.push(chain([-0.01, 0.02, 0.04, 0.0128], [-0.03, 0.042, 0.015, 0.0112], [-0.02, 0.051, -0.019, 0.0098], [0.003, 0.051, -0.031, 0.0082]));
  const curled = union(digits, detailed ? 0.002 : 0.012), f = (x, y, z) => blend(palm(x, y, z), curled(x, y, z), 0.008), skin = handSkin(THREE), step = detailed ? 0.0084 : 0.0118;
  // rows run along the fingers and the gaps between them, which are dark, so that all four can be told apart
  const at = i => FINGER.y + i * FINGER.step, ys = [-0.066, -0.05, ...[0, 1, 2, 3].flatMap(i => (detailed ? [at(i - 0.5) + 0.0022, at(i - 0.22), at(i + 0.22), at(i + 0.5) - 0.0022] : [at(i - 0.5) + 0.0032, at(i + 0.5) - 0.0032])), at(3.5) + 0.0022, 0.045, 0.054, 0.063, 0.075];
  const gap = (x, y, z) => { let k = 0; for (let i = 0; i < 4; i++) k = Math.max(k, gauss(y - at(i + 0.5), 0.0034)); return k * smooth(0.052, 0.038, z) * smooth(0.03, 0.036, hyp(x, z)); };
  return meshSdf(THREE, f, [lines(-0.06, 0.056, step), ys, lines(-0.06, 0.1, step * 1.15)], (x, y, z) => skin(smooth(0.0, 0.03, z) * smooth(0.064, 0.05, z), smooth(-0.01, -0.04, z)).multiplyScalar(1 - 0.55 * gap(x, y, z)), (x, y, z) => calm(x * 14, z * 0.8), (x, y, z, n) => lean(n, x, y, 0, smooth(0.045, 0.066, z)));
}

/**
 * Arms and legs: each is one smooth skin over two bones, bent afresh every frame, so elbows and knees never show a seam.
 * A ring = [metres from the start of the first bone, radius, how far it sits to the front, colour, * = left out on phones]. Front is where the joint points when it bends.
 */
const RINGS = {
  arm: [[-0.0305, 0.0006, 0, '#f8e2ba'], [-0.0265, 0.0145, 0, '#f8e2ba'], [-0.014, 0.0265, 0, '#f6dbae'], [0.002, 0.0305, 0, '#efcb98'], [0.018, 0.0288, 0, '#dcaa74', '*'], [0.036, 0.0248, 0, '#cf9c6e'], [0.075, 0.0232, 0, '#d6a274'], [0.12, 0.022, 0, '#cc9268', '*'], [0.15, 0.0208, 0.0004, '#b87f5a'],
    [0.168, 0.0224, 0.0014, '#cb9668'], [0.185, 0.0238, 0.0022, '#ecc898'], [0.202, 0.0224, 0.0014, '#f4d6a8'], [0.22, 0.0204, 0, '#efcd9a'], [0.25, 0.0198, 0, '#e4bb8a', '*'], [0.29, 0.0178, 0, '#dfb486'], [0.33, 0.0158, 0, '#e0b684', '*'], [0.345, 0.0146, 0, TAN], [0.36, 0.0124, 0, TAN], [0.372, 0.0095, 0, TAN], [0.38, 0.0006, 0, TAN]],
  leg: [[0.03, 0.0485, 0, '#32170f'], [0.058, 0.0475, 0, '#3c1c12'], [0.085, 0.0458, 0, '#4b2417', '*'], [0.115, 0.044, 0, '#643221'], [0.155, 0.0415, 0, '#874a33'], [0.195, 0.0392, 0, '#8e5037', '*'], [0.222, 0.0386, 0, '#864931'], [0.24, 0.0394, 0.0012, '#8c4e36', '*'], [0.254, 0.0402, 0.0018, '#90523a'],
    [0.268, 0.0402, 0.0012, '#854a35', '*'], [0.284, 0.039, 0, '#703d2c'], [0.302, 0.0382, -0.003, '#70402d'], [0.345, 0.0405, -0.006, '#683729'], [0.4, 0.0405, -0.006, '#663529'], [0.46, 0.0382, -0.004, '#67372a', '*'], [0.53, 0.035, -0.001, '#6c3c2c'], [0.585, 0.0326, 0, '#784430'], [0.622, 0.0318, 0, ANKLE_INK], [0.655, 0.0316, 0, ANKLE_INK], [0.685, 0.0302, 0, ANKLE_INK], [0.715, 0.0255, 0, ANKLE_INK], [0.728, 0.006, 0, ANKLE_INK]],
};
const KNEECAP = { at: 0.257, tall: 0.024, out: 0.0125 };
/** Legs and ankles are this much lighter than their inks say, which were mixed for a dark room. */
const LEG = [1.5, 1.68, 1.65];
/** The skins of both arms and both legs in one geometry: right arm, left arm, left leg, right leg. userData.rings tells bendLimb() how to lay them. */
function buildLimbs(THREE, segments, detailed) {
  const out = { position: [], normal: [], uv: [], color: [], index: [] }, limbs = [], c = new THREE.Color(), pale = new THREE.Color('#eab07e'), dark = new THREE.Color();
  for (const kind of ['arm', 'arm', 'leg', 'leg']) {
    const list = RINGS[kind].filter(ring => detailed || ring[4] !== '*'), first = out.position.length / 3, leg = kind === 'leg', P = [];
    const cap = (m, cos) => (leg && cos > 0 ? KNEECAP.out * gauss(m - KNEECAP.at, KNEECAP.tall) * smooth(0.15, 0.98, cos) : 0);
    for (const [m, r, shift] of list) for (let i = 0; i < segments; i++) { const a = i / segments * TAU, cos = Math.cos(a), R = r + cap(m, cos); P.push([cos * R + shift, Math.sin(a) * R, m]); }
    const n = new THREE.Vector3(), get = (j, i) => P[Math.max(0, Math.min(list.length - 1, j)) * segments + (i + segments) % segments];
    list.forEach(([m, , , css], j) => {
      for (let i = 0; i < segments; i++) {
        const a = get(j, i + 1), b = get(j, i - 1), d = get(j + 1, i), e = get(j - 1, i), t = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], q = [d[0] - e[0], d[1] - e[1], d[2] - e[2]], ang = i / segments * TAU, cos = Math.cos(ang), v = out.position.length / 3;
        n.set(t[1] * q[2] - t[2] * q[1], t[2] * q[0] - t[0] * q[2], t[0] * q[1] - t[1] * q[0]).normalize();
        out.position.push(...get(j, i)); out.normal.push(n.x, n.y, n.z); out.uv.push(...calm(i / segments * Math.PI * (i * 2 < segments ? 1 : -1), m * 0.8));
        c.set(css); if (leg) c.setRGB(c.r * LEG[0], c.g * LEG[1], c.b * LEG[2]);
        if (leg) c.lerp(pale, 0.66 * gauss(m - KNEECAP.at + 0.002, 0.0185) * smooth(0.45, 1, cos)).multiplyScalar(1 - 0.2 * (gauss(m - KNEECAP.at - 0.032, 0.014) + 0.7 * gauss(m - KNEECAP.at + 0.036, 0.014)) * smooth(0.2, 0.8, cos));
        const hand = leg ? 0 : smooth(0.3, 0.35, m);                                                // at the wrist it has the plain colour of the hand
        c.lerp(dark.copy(c).multiplyScalar(leg ? 0.7 : 0.75), smooth(0.35, -0.6, cos) * (1 - hand));                // lit from the front, darker behind
        if (!leg && !limbs.length) c.lerp(dark.setRGB(c.r * 0.74, c.g * 0.66, c.b * 0.58), 1 - hand);        // the right arm is the one away from the lamp
        out.color.push(c.r, c.g, c.b);
        if (j < list.length - 1) { const w = first + j * segments + (i + 1) % segments, up = segments; out.index.push(v, w, v + up, w, w + up, v + up); }
      }
    });
    limbs.push({ first, count: list.length, segments, along: list.map(ring => ring[0] - BONES[kind][0]), lengths: BONES[kind], soft: leg ? 0.035 : 0.032 });
  }
  const g = geometry(THREE, out);
  g.userData.rest = { position: Float32Array.from(out.position), normal: Float32Array.from(out.normal) };
  g.userData.limbs = limbs;
  return g;
}
/** Lays the skin of limb i over the joints a, b, c. `pole` = where the joint in the middle points, as in bend() of anim.js; `foot` = the up axis of the foot, which the last bit of a leg follows. */
export function bendLimb(g, i, a, b, c, pole, foot = null) {
  const { first, count, segments, along, lengths, soft } = g.userData.limbs[i], { position: P, normal: N } = g.userData.rest, op = g.attributes.position.array, on = g.attributes.normal.array;
  let ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - b.x, vy = c.y - b.y, vz = c.z - b.z, wx = c.x - a.x, wy = c.y - a.y, wz = c.z - a.z;
  const l1 = hyp(ux, uy, uz) || 1e-5, l2 = hyp(vx, vy, vz) || 1e-5, l3 = hyp(wx, wy, wz) || 1e-5, s1 = l1 / lengths[0], s2 = l2 / lengths[1];
  ux /= l1; uy /= l1; uz /= l1; vx /= l2; vy /= l2; vz /= l2; wx /= l3; wy /= l3; wz /= l3;
  // the axis the limb bends about stays the same from end to end, so the skin cannot twist
  let bx = wy * pole.z - wz * pole.y, by = wz * pole.x - wx * pole.z, bz = wx * pole.y - wy * pole.x;
  const bl = hyp(bx, by, bz) || 1e-5; bx /= bl; by /= bl; bz /= bl;
  for (let j = 0, k = first * 3; j < count; j++) {
    const q = along[j] * (along[j] < 0 ? s1 : s2);
    let tx, ty, tz, x, y, z;
    if (Math.abs(q) < soft) {                                                // a short curve instead of a corner
      const h = (q + soft) / (2 * soft), p0 = -(1 - h) * (1 - h) * soft, p1 = h * h * soft;
      x = b.x + p0 * ux + p1 * vx; y = b.y + p0 * uy + p1 * vy; z = b.z + p0 * uz + p1 * vz;
      tx = mix(ux, vx, h); ty = mix(uy, vy, h); tz = mix(uz, vz, h);
      const l = hyp(tx, ty, tz) || 1e-5; tx /= l; ty /= l; tz /= l;
    } else { [tx, ty, tz] = q < 0 ? [ux, uy, uz] : [vx, vy, vz]; x = b.x + q * tx; y = b.y + q * ty; z = b.z + q * tz; }
    if (foot && l2 - q < 0.12) {
      const h = l2 - q, w = smooth(0.12, 0.055, h), dx = mix(vx, -foot.x, w), dy = mix(vy, -foot.y, w), dz = mix(vz, -foot.z, w), l = hyp(dx, dy, dz) || 1e-5;
      tx = dx / l; ty = dy / l; tz = dz / l; x = c.x - h * tx; y = c.y - h * ty; z = c.z - h * tz;
    }
    const nx = by * tz - bz * ty, ny = bz * tx - bx * tz, nz = bx * ty - by * tx;
    for (let i = 0; i < segments; i++, k += 3) {
      const f = P[k], s = P[k + 1], F = N[k], S = N[k + 1], T = N[k + 2];
      op[k] = x + f * nx + s * bx; op[k + 1] = y + f * ny + s * by; op[k + 2] = z + f * nz + s * bz;
      on[k] = F * nx + S * bx + T * tx; on[k + 1] = F * ny + S * by + T * ty; on[k + 2] = F * nz + S * bz + T * tz;
    }
  }
}

/** One plain turned bat. The grip is around y = 0, the barrel widens towards BAT_TIP. */
function buildBat(THREE, segments) {
  const outline = [[0.001, -0.108], [0.019, -0.107], [0.0265, -0.1], [0.028, -0.091], [0.0235, -0.08], [0.0192, -0.066], [0.0184, 0], [0.0222, 0.08], [0.0288, 0.18], [0.0362, 0.28], [0.0435, 0.38],
    [0.0505, 0.48], [0.057, 0.58], [0.0618, 0.67], [0.066, 0.735], [0.0668, 0.77], [0.0635, 0.795], [0.0535, 0.81], [0.034, 0.818], [0.001, BAT_TIP]];
  const g = lathe(THREE, outline, segments), P = g.attributes.position, uv = g.attributes.uv, color = [], c = new THREE.Color(), light = new THREE.Color('#d4995a'), mid = new THREE.Color('#d08c50'), dark = new THREE.Color('#ba7044'), end = new THREE.Color('#743a25');
  for (let i = 0; i < P.count; i++) uv.setXY(i, 0.51 + 0.48 * uv.getX(i), P.getY(i) * 0.9);        // the grainy half of the wood
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i);
    c.copy(light).lerp(mid, smooth(0.02, 0.32, y)).lerp(dark, smooth(0.38, 0.72, y)).lerp(end, smooth(0.52, 0.815, y));
    color.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

/** A closed lid, turned about the middle of the eyeball: skin like above the eye, a dark line of lashes along the curved edge. */
function buildLid(THREE, segments) {
  const skin = new THREE.Color('#5a2c22'), edge = new THREE.Color('#925a42'), lash = new THREE.Color('#1c0a07'), c = new THREE.Color(), turns = [0, 0.3, 0.6, 0.86, 1.1, 1.32, 1.49, 1.57], r = EYE.r * 1.045;
  const g = new THREE.SphereGeometry(r, segments, turns.length - 1, 0, TAU, 0, Math.PI / 2), P = g.attributes.position, color = [];
  for (let j = 0, i = 0; j < turns.length; j++) for (let k = 0; k <= segments; k++, i++) {
    const a = k / segments * TAU, t = turns[j] * (1 + 0.1 * Math.max(0, Math.sin(a)) ** 2);                     // the edge hangs a little lower in the middle
    P.setXYZ(i, r * Math.sin(t) * Math.cos(a), r * Math.cos(t), -r * Math.sin(t) * Math.sin(a));
    g.attributes.normal.setXYZ(i, Math.sin(t) * Math.cos(a), Math.cos(t), -Math.sin(t) * Math.sin(a));
    g.attributes.uv.setXY(i, 0.25, 0.5);
    c.copy(skin).lerp(edge, smooth(0.6, 1.1, turns[j])).lerp(skin, 0.7 * gauss(turns[j] - 0.86, 0.12)).lerp(lash, smooth(1.4, 1.5, turns[j])); color.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

/** The eyeball without the part that never leaves the log. The iris looks along -Z, at u = 0.75 of a full sphere. */
function buildEye(THREE, w, h) {
  const g = new THREE.SphereGeometry(EYE.r, w, h, Math.PI * 0.8, Math.PI * 1.4), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 0.4 + 0.7 * uv.getX(i));
  return g;
}

/** A cloth band that follows the broad face in front and the slim log behind, with a knot. */
function buildBlindfold(THREE, segments) {
  const tie = '#b3262b', tieDark = '#7f171d', ball = () => new THREE.SphereGeometry(1, 9, 7), z = 0.222;
  const band = lathe(THREE, [[0.985, -0.084], [1.02, -0.072], [1.035, 0], [1.02, 0.08], [0.98, 0.092]], segments), P = band.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const a = Math.abs(Math.atan2(P.getX(i), -P.getZ(i))), r = mix(0.3, 0.212, smooth(0.95, 1.8, a)) - 0.022 * smooth(0.6, 0, a);
    P.setXYZ(i, P.getX(i) * r, P.getY(i), P.getZ(i) * r);
  }
  band.computeVertexNormals();
  return bake(THREE, [
    { g: band, color: (x, y) => (Math.abs(y - 0.004) > 0.066 ? tieDark : tie) },
    { g: ball(), scale: [0.045, 0.04, 0.032], at: [0, 0, z], color: tieDark },
    { g: ball(), scale: [0.068, 0.034, 0.02], at: [-0.068, 0.028, z], rot: [0, 0.2, -0.45], color: tie },
    { g: ball(), scale: [0.068, 0.034, 0.02], at: [0.068, 0.028, z], rot: [0, -0.2, 0.45], color: tie },
    { g: new THREE.BoxGeometry(0.055, 0.28, 0.012), at: [-0.045, -0.15, z], rot: [0.05, 0, -0.2], color: tie },
    { g: new THREE.BoxGeometry(0.05, 0.22, 0.012), at: [0.05, -0.12, z + 0.005], rot: [0.08, 0, 0.25], color: tieDark },
  ]);
}

const drain = job => { let r; do r = job.next(); while (!r.done); return r.value; };

/**
 * All geometry and textures of one level of detail. detailed: about 24600 triangles, otherwise about 9300. Each of them has dispose().
 * He starts as a quick sketch, so nobody waits for him: refine.step(ms), called every frame, works out the fine portrait (and, if detailed, the finer sculpture) bit by bit and swaps it in.
 */
export function buildSeekerParts(THREE, detailed) {
  const footR = buildFoot(THREE, false), footL = mirror(THREE, footR), fist = buildFist(THREE, false), hand = buildOpenHand(THREE, false), log = buildLog(THREE, false);
  const face = drain(paintFace(56, 46, detailed)), maps = { logMap: canvasTexture(THREE, paintLog(detailed, face), true, detailed ? 4 : 1), ...(detailed && { logBump: canvasTexture(THREE, paintLog(true, face, true), false, 4) }) };
  for (const name in maps) maps[name].wrapS = THREE.RepeatWrapping;
  const swap = (part, fine) => { part.dispose(); part.copy(fine); };           // the meshes keep the geometry they have, it only gets new contents
  const finish = function* () {
    if (detailed) {                                                           // the finer sculpture, one part a frame
      swap(log, buildLog(THREE, true)); yield true;
      swap(fist, buildFist(THREE, true)); yield true;
      swap(hand, buildOpenHand(THREE, true)); yield true;
      const foot = buildFoot(THREE, true);
      swap(footR, foot); swap(footL, mirror(THREE, foot)); yield true;
    }
    const fine = yield* detailed ? paintFace(480, 380, true) : paintFace(260, 208, false);
    maps.logMap.image = paintLog(detailed, fine); maps.logMap.needsUpdate = true;
    if (!detailed) return;
    yield true;                                                               // one upload a frame
    maps.logBump.image = paintLog(true, fine, true); maps.logBump.needsUpdate = true;
  };
  let job = finish();
  const refine = {
    step(ms) {
      const end = job ? performance.now() + ms : 0;
      while (job) { const { done, value } = job.next(); if (done) job = null; else if (value || performance.now() > end) return; }
    },
    dispose() { job = null; },
  };
  return {
    refine, log, eye: buildEye(THREE, detailed ? 22 : 12, detailed ? 16 : 9), lid: buildLid(THREE, detailed ? 18 : 15), blindfold: buildBlindfold(THREE, detailed ? 40 : 24),
    limbs: buildLimbs(THREE, detailed ? 14 : 9, detailed), fist, hand, footL, footR, bat: buildBat(THREE, detailed ? 16 : 9),
    ...maps, wood: canvasTexture(THREE, paintPlainWood()), eyeMap: canvasTexture(THREE, paintEye(detailed ? 1 : 0.5)),
  };
}
