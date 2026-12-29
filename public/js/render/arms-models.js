// The arsenal, modelled in code: chunky toys of film props, about a third too large for the kids who carry them. No image files; the few pictures
// (the words on the claymore, the dial of the clock, wood, studs, stickers) are painted onto one small canvas that all of them share.
//
// ARM_MODELS[id](geo, simple) draws item `id` (ITEM of shared/arms.js) into an ArmGeo. Metres, front -Z, right +X; the origin is where the right
// hand holds it (guns, flashbang) or the middle of its foot on the floor (claymore, bear trap, bricks, clock). ROCKET and JUNK are extra models.
// Every model has one number that changes its form (0 .. 1, per instance, see FORMS in arms.js):
//   bazooka 0 loaded, 1 empty   claymore 1 = its lamp is lit   bear trap 0 open, 1 shut   bricks 0 a pile in somebody's arms, 1 scattered
//   clock 0 .. 1 one turn of its hand   junk 0 .. 7 which piece, see JUNK_KINDS
import { BufferGeometry, Color, Float32BufferAttribute, Matrix4, Euler, Quaternion, Vector3, CatmullRomCurve3 } from '../../vendor/three.module.min.js';
import { ITEM, ARMS } from '../shared/arms.js';
import { TAU, mix, canvas } from './anim.js';
import { CORNERS, BOX_INDEX } from './world-geo.js';

const { sin, cos, PI, abs, max, min } = Math;
export const ROCKET = 10, JUNK_KINDS = ['sock', 'sandwich', 'papers', 'duck', 'biscuit', 'remote', 'banana', 'roll'];
/** Where the shot leaves the barrel, in the space of the model. */
export const MUZZLE = { [ITEM.GLOCK]: [0, 0.078, -0.235], [ITEM.SHOTGUN]: [0, 0.07, -0.66], [ITEM.BAZOOKA]: [0, 0, -0.68] };

// ---- the shared picture: a square of 512 units -------------------------------------------------------------------------

const PICTURES = { white: [4, 4, 56, 56], dial: [72, 8, 144, 144], wood: [232, 8, 120, 120], studs: [364, 8, 140, 70], remote: [364, 88, 52, 148], paper: [424, 88, 84, 116], front: [4, 262, 504, 244], biscuit: [72, 160, 90, 90] };
const uvIn = (name, u, v) => { const [x, y, w, h] = PICTURES[name]; return [(x + 1 + u * (w - 2)) / 512, 1 - (y + 1 + (1 - v) * (h - 2)) / 512]; };
export const CLAYMORE_TEXT = ['FRONT TOWARD', 'TUNG TUNG'];

/** size = pixels of the canvas. Everything is multiplied by the colour of the vertices, so most of it is painted in greys. */
export function paintArms(size = 512) {
  const el = canvas(size, size), c = el.getContext('2d'), dot = (x, y, r, fill) => { c.fillStyle = fill; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
  c.scale(size / 512, size / 512); c.fillStyle = '#fff'; c.fillRect(0, 0, 512, 512);
  const within = (name, fn) => { const [x, y, w, h] = PICTURES[name]; c.save(); c.translate(x, y); c.beginPath(); c.rect(-1, -1, w + 2, h + 2); c.clip(); fn(w, h); c.restore(); };
  within('dial', w => {
    const m = w / 2; c.fillStyle = '#fff8e4'; c.fillRect(-1, -1, w + 2, w + 2);
    c.strokeStyle = '#231a20'; c.lineCap = 'round';
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; c.lineWidth = i % 3 ? 5 : 10; c.beginPath(); c.moveTo(m + sin(a) * 61, m - cos(a) * 61); c.lineTo(m + sin(a) * (i % 3 ? 53 : 47), m - cos(a) * (i % 3 ? 53 : 47)); c.stroke(); }
    for (const [a, l, wide, col] of [[2.25, 38, 6, '#ff3b3b'], [-1.02, 31, 12, '#231a20'], [1.02, 45, 9, '#231a20']]) { c.strokeStyle = col; c.lineWidth = wide; c.beginPath(); c.moveTo(m, m); c.lineTo(m + sin(a) * l, m - cos(a) * l); c.stroke(); }
    dot(m, m, 8, '#231a20');
  });
  within('wood', (w, h) => {
    for (let i = 0; i < 26; i++) { const y = i / 26 * h; c.strokeStyle = `rgba(70,28,10,${0.12 + 0.3 * abs(sin(i * 7.3))})`; c.lineWidth = 1.5 + 2.5 * abs(sin(i * 3.1)); c.beginPath(); c.moveTo(-2, y); c.bezierCurveTo(w * 0.3, y + 9 * sin(i), w * 0.6, y - 7 * sin(i * 1.7), w + 2, y + 4 * sin(i * 0.9)); c.stroke(); }
  });
  within('studs', () => { c.fillStyle = '#e2e2e2'; c.fillRect(-1, -1, 160, 90); for (const x of [36, 104]) { dot(x + 4, 41, 25, '#8c8c8c'); dot(x, 35, 24, '#ffffff'); c.strokeStyle = '#c4c4c4'; c.lineWidth = 3; c.beginPath(); c.arc(x, 35, 21, 0.2, 1.9); c.stroke(); } });
  within('remote', (w, h) => {
    c.fillStyle = '#3a3d4c'; c.fillRect(-1, -1, w + 2, h + 2); dot(26, 17, 9, '#ff3b30');
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) { c.fillStyle = y === 4 ? ['#ff5a5a', '#5ad86a', '#ffd23f'][x] : '#dfe4f2'; c.fillRect(7 + x * 14, 38 + y * 20, 10, 12); }
  });
  within('paper', (w, h) => { c.fillStyle = '#fffdf4'; c.fillRect(-1, -1, w + 2, h + 2); c.fillStyle = '#5a6378'; for (let i = 0; i < 9; i++) c.fillRect(10, 26 + i * 9, i % 4 === 3 ? 30 : 62, 4); c.fillRect(10, 9, 40, 9); c.strokeStyle = '#ff3b4a'; c.lineWidth = 6; c.beginPath(); c.moveTo(46, 100); c.lineTo(56, 109); c.lineTo(76, 82); c.stroke(); });
  within('biscuit', () => { c.fillStyle = '#e8a052'; c.fillRect(-1, -1, 92, 92); for (const [x, y] of [[22, 24], [58, 18], [40, 46], [70, 50], [18, 62], [52, 72]]) { dot(x, y, 9, '#4a2413'); dot(x - 2, y - 3, 3, '#8a5030'); } });
  within('front', (w, h) => {                                     // letters stamped into tin: lit from above, worn pale on top
    c.fillStyle = '#8f8f8f'; c.fillRect(-1, -1, w + 2, h + 2);
    c.lineJoin = 'round'; for (const [d, col] of [[3, '#4c4c4c'], [-2, '#c8c8c8'], [0, '#a4a4a4']]) { c.strokeStyle = col; c.lineWidth = 7; c.strokeRect(17, 17 + d, w - 34, h - 34); }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    CLAYMORE_TEXT.forEach((text, i) => {
      const wide = i ? 350 : 424, y = i ? 166 : 84; let px = i ? 92 : 74; const font = () => { c.font = `900 ${px}px Nunito, "Arial Black", "Trebuchet MS", system-ui, sans-serif`; };
      font(); const got = c.measureText(text).width; px *= min(1.12, wide / got); font();
      for (const [dy, col, line] of [[6, '#303030', 9], [-3, '#ffffff', 5], [0, '#f4f4f4', 0]]) { c.fillStyle = c.strokeStyle = col; c.lineWidth = line; if (line) c.strokeText(text, w / 2, y + dy); c.fillText(text, w / 2, y + dy); }
    });
  });
  return el;
}

// ---- the modelling kit ---------------------------------------------------------------------------------------------------

const P = new Vector3(), Q = new Quaternion(), E = new Euler(), S = new Vector3(), tint = new Color();
export class ArmGeo {
  /** simple = half the triangles, for quality 'low'. */
  constructor(simple = false) { this.simple = simple; this.position = []; this.normal = []; this.color = []; this.uv = []; this.gloss = []; this.moves = []; this.index = []; this.m = new Matrix4(); this.shift = [0, 0, 0, 0]; this.paint('#ffffff'); }
  get triangles() { return this.index.length / 3; }
  /** gloss 0 matt .. 1 polished; 2 = a lamp, lit by the form of the instance. gain = brightness. */
  paint(css, gloss = 0.35, gain = 1) { tint.set(css).multiplyScalar(gain); this.c = tint.toArray(); this.shine = gloss; return this; }
  /** What fn draws moves with the form of the instance: it turns by w about the x axis of the model, then goes by x, y, z. */
  moving(x, y, z, w, fn) { const was = this.shift; this.shift = [x, y, z, w]; fn(); this.shift = was; return this; }
  /** What fn draws is only there while the form is `kind`. */
  only(kind, fn) { return this.moving(0, 0, 0, 100 + kind, fn); }
  at(x, y, z, { rx = 0, ry = 0, rz = 0, s = 1 }, fn) {
    const was = this.m, k = Array.isArray(s) ? s : [s, s, s]; this.m = was.clone().multiply(new Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), S.set(...k)));
    fn(this); this.m = was; return this;
  }
  vert(x, y, z, nx, ny, nz, uv = null) {
    const e = this.m.elements, X = e[0] * nx + e[4] * ny + e[8] * nz, Y = e[1] * nx + e[5] * ny + e[9] * nz, Z = e[2] * nx + e[6] * ny + e[10] * nz, l = Math.hypot(X, Y, Z) || 1;
    this.position.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    this.normal.push(X / l, Y / l, Z / l); this.color.push(...this.c); this.uv.push(...uv ?? uvIn('white', 0.5, 0.5)); this.gloss.push(this.shine); this.moves.push(...this.shift);
    return this.gloss.length - 1;
  }
  tri(a, b, c) { this.index.push(a, b, c); }
  /** Box around (x, y, z). bevel > 0: soft edges, 44 triangles, else 12. shape(p) may bend its corners [x, y, z] (still around the origin); pic = [picture, axis] lies on its faces. */
  block(x, y, z, w, h, d, bevel = 0, shape = null, pic = null) {
    const H = [w / 2, h / 2, d / 2], base = this.gloss.length, soft = bevel > 0;
    for (let c = 0; c < 8; c++) for (let a = 0; a < 3; a++) {
      const s = CORNERS[c], p = s.map((q, k) => q * (k === a || !soft ? H[k] : H[k] - bevel)), long = H[2] > H[1] ? 2 : 1, uv = pic ? uvIn(pic, 0.5 + 0.49 * p[long] / H[long], 0.5 + 0.49 * p[a === 0 ? 3 - long : 0] / max(H[0], H[3 - long])) : null;
      if (shape) shape(p); this.vert(x + p[0], y + p[1], z + p[2], a === 0 ? s[0] : 0, a === 1 ? s[1] : 0, a === 2 ? s[2] : 0, uv);
    }
    for (let i = 0; i < (soft ? BOX_INDEX.length : 36); i++) this.index.push(base + BOX_INDEX[i]);
    return this;
  }
  /** Turned on a lathe about the y axis: profile = [[radius, y], ...] from the bottom up; a corner that stands twice is sharp. */
  lathe(profile, sides, { caps = true, start = 0, turn = TAU } = {}) {
    const whole = turn === TAU, cols = whole ? sides : sides + 1, first = this.gloss.length, n = profile.length, rows = [];
    for (let i = 0; i < n; i++) {
      const same = (a, b) => profile[a] && profile[b] && profile[a][0] === profile[b][0] && profile[a][1] === profile[b][1], [r, y] = profile[i];
      const a = same(i - 1, i) || !i ? profile[i] : profile[i - 1], b = same(i, i + 1) || i === n - 1 ? profile[i] : profile[i + 1], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1;
      rows.push(this.gloss.length);
      for (let k = 0; k < cols; k++) { const q = start + k / sides * turn; this.vert(cos(q) * r, y, sin(q) * r, cos(q) * dy / l, -dr / l, sin(q) * dy / l); }
      if (!i || same(i - 1, i)) continue;
      for (let k = 0; k < sides; k++) { const p = rows[i - 1] + k, q = rows[i - 1] + (k + 1) % cols, u = rows[i] + k, v = rows[i] + (k + 1) % cols; if (profile[i - 1][0] > 1e-4) this.tri(p, u, q); if (r > 1e-4) this.tri(q, u, v); }
    }
    if (caps && whole) for (const [i, up] of caps === 'top' ? [[n - 1, 1]] : [[0, -1], [n - 1, 1]]) if (profile[i][0] > 1e-4) this.disc(profile[i][0], profile[i][1], up, sides);
    return first;
  }
  /** Round flat end of something turned; pic = a picture on it. */
  disc(r, y, up, sides, pic = null, spin = 0) {
    const v = Array.from({ length: sides }, (_, k) => { const q = k / sides * TAU + (pic ? PI / sides : 0); return this.vert(cos(q) * r, y, sin(q) * r, 0, up, 0, pic ? uvIn(pic, 0.5 + 0.5 * cos(q + spin) * up, 0.5 - 0.5 * sin(q + spin)) : null); });
    for (let i = 1; i < sides - 1; i++) up > 0 ? this.tri(v[0], v[i + 1], v[i]) : this.tri(v[0], v[i], v[i + 1]);
    return this;
  }
  /** Straight rod from a to b. */
  rod(a, b, r0, r1 = r0, sides = 6, caps = true) {
    P.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = P.length(), was = this.m;
    this.m = was.clone().multiply(new Matrix4().compose(S.set(...a).clone(), Q.setFromUnitVectors(new Vector3(0, 1, 0), P.divideScalar(l)), new Vector3(1, 1, 1)));
    this.lathe([[r0, 0], [r1, l]], sides, { caps }); this.m = was; return this;
  }
  ball(x, y, z, rx, ry = rx, rz = rx, w = 8, h = 5, from = 0, to = PI) {
    return this.at(x, y, z, { s: [rx, ry, rz] }, () => this.lathe(Array.from({ length: h + 1 }, (_, i) => { const a = to + (from - to) * i / h; return [max(0, sin(a)) < 1e-6 ? 0 : sin(a), -cos(PI - a)]; }), w, { caps: to < PI }));
  }
  /** A bent pipe through points; r = radius or t => radius; flat = its thickness across `up`; closed = a ring; part = only this piece of it, [0 .. 1, 0 .. 1]. */
  pipe(points, r, sides = 5, steps = 6, { closed = false, flat = 1, up = [0, 1, 0], caps = !closed, part = [0, 1] } = {}) {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)), closed), rows = [], T = new Vector3(), A = new Vector3(), B = new Vector3(), C = new Vector3(), U = new Vector3(...up);
    for (let i = 0; i <= steps; i++) {
      const t = mix(part[0], part[1], i / steps), R = typeof r === 'number' ? r : r(t); curve.getPoint(t, C); curve.getTangent(t, T);
      A.crossVectors(T, U).normalize(); B.crossVectors(A, T).normalize();
      rows.push(Array.from({ length: sides }, (_, k) => { const q = k / sides * TAU, x = cos(q), y = sin(q); return this.vert(C.x + (A.x * x + B.x * y * flat) * R, C.y + (A.y * x + B.y * y * flat) * R, C.z + (A.z * x + B.z * y * flat) * R, A.x * x + B.x * y, A.y * x + B.y * y, A.z * x + B.z * y); }));
      if (i) for (let k = 0; k < sides; k++) { const a = rows[i - 1][k], b = rows[i - 1][(k + 1) % sides], c = rows[i][k], d = rows[i][(k + 1) % sides]; this.tri(a, c, b); this.tri(b, c, d); }
    }
    if (caps) for (const [row, flip] of [[rows[0], false], [rows[steps], true]]) for (let k = 1; k < sides - 1; k++) flip ? this.tri(row[0], row[k + 1], row[k]) : this.tri(row[0], row[k], row[k + 1]);
    return this;
  }
  /** Flat picture w x h around the origin, facing -Z; its right edge is at -X as one sees it from the front. */
  card(w, h, pic) {
    const v = [[1, -1], [-1, -1], [-1, 1], [1, 1]].map(([x, y]) => this.vert(x * w / 2, y * h / 2, 0, 0, 0, -1, uvIn(pic, 0.5 - x / 2, 0.5 + y / 2)));
    this.tri(v[0], v[1], v[2]); this.tri(v[0], v[2], v[3]); return this;
  }
  /** Flat figure around the origin, facing -Z: points [x, y] counter-clockwise as one draws them; x to the right as one sees it. */
  figure(points) {
    const mid = this.vert(0, 0, 0, 0, 0, -1), v = points.map(([x, y]) => this.vert(-x, y, 0, 0, 0, -1)); v.forEach((a, i) => this.tri(mid, a, v[(i + 1) % v.length])); return this;
  }
  /** A tooth: three-sided, its foot around (x, y, z), its tip d further. */
  spike(x, y, z, r, d, sides = 3) {
    const tip = [x + d[0], y + d[1], z + d[2]], ring = Array.from({ length: sides }, (_, k) => { const q = k / sides * TAU + 0.5; return [x + cos(q) * r, y, z + sin(q) * r]; });
    ring.forEach((a, k) => { const b = ring[(k + 1) % sides], q = (k + 0.5) / sides * TAU + 0.5, n = [cos(q), 0.3 * Math.sign(d[1]), sin(q)], v = [a, b, tip].map(p => this.vert(...p, ...n)); d[1] > 0 ? this.tri(v[0], v[2], v[1]) : this.tri(v[0], v[1], v[2]); });
    return this;
  }
  build() {
    const g = new BufferGeometry();
    for (const [name, data, n] of [['position', this.position, 3], ['normal', this.normal, 3], ['color', this.color, 3], ['uv', this.uv, 2], ['aGloss', this.gloss, 1], ['aMove', this.moves, 4]]) g.setAttribute(name, new Float32BufferAttribute(data, n));
    g.setIndex(this.index); g.computeBoundingSphere(); return g;
  }
}

// ---- the models ------------------------------------------------------------------------------------------------------------

const STAR = k => Array.from({ length: 10 }, (_, i) => { const q = i / 10 * TAU + PI / 2, d = i % 2 ? k * 0.46 : k; return [cos(q) * d, sin(q) * d]; }), HEART = k => [[0, -1], [0.72, -0.2], [0.95, 0.35], [0.6, 0.8], [0.22, 0.72], [0, 0.42], [-0.22, 0.72], [-0.6, 0.8], [-0.95, 0.35], [-0.72, -0.2]].map(q => q.map(v => v * k));      // stickers
const BLACK = '#2a2f3d', COAL = '#171a24', STEEL = '#8d9ab2', WALNUT = '#c8743a', OLIVE = '#7d9440', OLIVE_DARK = '#4e6128', RED = '#ff3b3b', TIN = '#c3d0e2', BRASS = '#ffc648';
/** Backwards towards the bottom, like the grip of a pistol. */
const rake = k => p => { p[2] -= p[1] * k; };

function glock(g, simple) {
  g.paint(BLACK, 0.75); g.block(0, 0.078, -0.075, 0.056, 0.062, 0.31, 0.011, p => { if (p[1] > 0.02) p[0] *= 0.86; });              // slide
  g.paint(COAL, 0.3); g.block(0, 0.034, -0.07, 0.044, 0.034, 0.27, 0);
  g.paint('#333846', 0.25); g.block(0, -0.032, 0.022, 0.05, 0.15, 0.078, simple ? 0 : 0.013, rake(0.3));                                        // grip
  g.paint(COAL, 0.3); g.block(0, -0.108, 0.05, 0.058, 0.018, 0.092, 0, rake(0.3));
  if (simple) g.pipe([[0, 0.02, -0.03], [0, -0.034, -0.05], [0, -0.03, -0.1], [0, 0.022, -0.115]], 0.008, 3, 3, { up: [1, 0, 0], caps: false });
  else g.pipe([[0, 0.02, -0.025], [0, -0.034, -0.045], [0, -0.034, -0.095], [0, 0.022, -0.118]], 0.0085, 4, 4, { up: [1, 0, 0], caps: false });
  g.paint(COAL, 0); g.at(0, 0.08, -0.2305, { rx: -PI / 2 }, () => g.disc(0.017, 0, 1, simple ? 5 : 8));                                       // the hole
  g.paint('#ffffff', 0, 1.2); g.block(0, 0.114, -0.215, 0.012, 0.014, 0.016);                                                                       // three white dots for aiming
  if (!simple) { for (const s of [-1, 1]) g.block(s * 0.017, 0.113, 0.066, 0.012, 0.014, 0.014); g.paint(COAL, 0.2); for (let i = 0; i < 3; i++) g.block(0, 0.08, 0.02 + i * 0.018, 0.0575, 0.045, 0.007); g.paint(STEEL, 0.9); g.block(0.0265, 0.088, -0.06, 0.006, 0.024, 0.06); }
}
function shotgun(g, simple) {
  const n = simple ? 6 : 9;
  g.paint(BLACK, 0.85); g.rod([0, 0.07, -0.14], [0, 0.07, -0.66], 0.027, 0.025, n, false); g.rod([0, 0.018, -0.14], [0, 0.018, -0.53], 0.023, 0.023, n - 1, false);
  g.paint(COAL, 0); g.at(0, 0.07, -0.655, { rx: -PI / 2 }, () => g.disc(0.025, 0, 1, n)); g.paint(STEEL, 0.9); g.at(0, 0.018, -0.53, { rx: -PI / 2 }, () => g.disc(0.023, 0, 1, n - 1));
  g.paint(BRASS, 0.8); g.block(0, 0.103, -0.63, 0.013, 0.016, 0.013);
  g.paint(BLACK, 0.7); g.block(0, 0.045, -0.03, 0.062, 0.105, 0.25, simple ? 0 : 0.012);                                                                          // receiver
  g.paint(WALNUT, 0.45); g.block(0, 0.012, -0.36, 0.066, 0.066, 0.21, simple ? 0 : 0.016, null, 'wood');                                            // the pump
  if (!simple) { g.paint('#7a3c18', 0.2); for (let i = 0; i < 3; i++) g.block(0, 0.006, -0.31 - i * 0.05, 0.069, 0.042, 0.012); }
  g.paint(WALNUT, 0.45); g.block(0, -0.03, 0.2, 0.058, 0.105, 0.29, simple ? 0 : 0.017, p => { const k = (p[2] + 0.145) / 0.29; p[0] *= mix(0.68, 1, k); p[1] = p[1] * mix(0.42, 1.12, k) - 0.05 * k + 0.018; }, 'wood');       // thin where the hand goes round it, and it drops towards the end
  g.paint('#ff7a3c', 0.1); g.block(0, -0.063, 0.352, 0.06, 0.12, 0.022);
  g.paint(COAL, 0.4); g.pipe([[0, -0.005, 0.045], [0, -0.055, 0.03], [0, -0.055, -0.025], [0, -0.005, -0.04]], 0.0075, simple ? 3 : 4, simple ? 3 : 4, { up: [1, 0, 0], caps: false });
  if (simple) { g.paint(RED, 0.5); g.block(0.038, 0.05, -0.03, 0.016, 0.05, 0.1); }
  else for (let i = 0; i < 3; i++) { g.paint(RED, 0.6); g.rod([0.043, 0.03, -0.075 + i * 0.042], [0.043, 0.075, -0.075 + i * 0.042], 0.0155, 0.0155, 6, false); g.paint(BRASS, 0.8); g.block(0.043, 0.025, -0.075 + i * 0.042, 0.03, 0.018, 0.03); }           // spare shells on the side
  g.paint('#ffd93d', 0.4, 1.1); g.at(-0.0305, -0.035, 0.2, { ry: PI / 2, rx: 0 }, () => g.figure(STAR(0.036)));
}
function bazooka(g, simple) {
  const n = simple ? 8 : 12, tube = [[0.118, -0.68], [0.118, -0.6], [0.118, -0.6], [0.09, -0.58], [0.09, 0.36], [0.13, 0.56]];
  g.paint(OLIVE, 0.45); g.at(0, 0, 0, { rx: PI / 2 }, () => {                                                                                  // y of the lathe runs along the tube, + = backwards
    g.lathe(simple ? [tube[0], tube[1], tube[3], tube[4], tube[5]] : tube, n, { caps: false });
    g.paint(COAL, 0); g.lathe([[0.125, 0.561], [0.07, 0.4]], n, { caps: false }); g.disc(0.07, 0.4, 1, n);
    g.lathe([[0.085, -0.64], [0.113, -0.681]], n, { caps: false }); g.disc(0.085, -0.64, -1, n);
    if (!simple) { g.paint('#ffd23f', 0.4); g.lathe([[0.094, -0.5], [0.094, -0.46]], n, { caps: false }); g.lathe([[0.094, 0.26], [0.094, 0.3]], n, { caps: false }); }
  });
  g.moving(0, 0, 0.45, 0, () => { g.paint(RED, 0.7); g.at(0, 0, -0.63, { rx: -PI / 2 }, () => g.lathe(simple ? [[0.078, 0], [0.05, 0.09], [0, 0.13]] : [[0.078, 0], [0.066, 0.055], [0.036, 0.1], [0, 0.12]], simple ? 6 : 10, { caps: false })); });       // the nose of the rocket waits inside
  g.paint(COAL, 0.3); g.block(0, -0.145, 0.0, 0.042, 0.13, 0.055, 0, rake(0.25)); g.block(0, -0.14, -0.27, 0.042, 0.12, 0.05, 0);
  g.paint('#5a4030', 0.1); g.block(0, -0.098, 0.2, 0.1, 0.045, 0.2, simple ? 0 : 0.015);                                                                       // padding for the shoulder
  g.paint(OLIVE_DARK, 0.4); g.block(-0.1, 0.075, -0.2, 0.05, 0.075, 0.13, simple ? 0 : 0.012); if (!simple) { g.paint('#59e6ff', 0.9, 1.3); g.block(-0.1, 0.075, -0.2655, 0.034, 0.05, 0.004); }
  g.paint('#ff7ab8', 0.4, 1.15); g.at(0.0925, 0.0, 0.1, { ry: -PI / 2, rz: 0.2 }, () => g.figure(HEART(0.062)));
  g.paint('#ffd93d', 0.4, 1.15); g.at(-0.0925, 0.0, 0.12, { ry: PI / 2, rz: -0.2 }, () => g.figure(STAR(0.068)));
}
function flashbang(g, simple) {
  const n = simple ? 6 : 8, holes = simple ? 4 : 5;
  g.paint('#5b6f86', 0.6); g.lathe(simple ? [[0.045, -0.08], [0.045, 0.07]] : [[0.036, -0.085], [0.044, -0.077], [0.044, 0.067], [0.036, 0.075]], n);
  g.paint('#ffe14d', 0.4, 1.1); g.lathe([[0.047, 0.032], [0.047, 0.054]], n, { caps: false });
  g.paint('#1b2030', 0); for (let i = 0; i < holes; i++) { const a = (i + 0.5) / holes * TAU; for (const y of simple ? [-0.025] : [0, -0.045]) g.at(sin(a) * 0.0452, y, -cos(a) * 0.0452, { ry: -a }, () => g.card(0.017, simple ? 0.05 : 0.024, 'white')); }
  g.paint(TIN, 0.8); g.block(0, 0.09, 0, 0.034, 0.038, 0.034); g.block(0, 0.052, 0.054, 0.022, 0.115, 0.009, 0, p => { p[2] += 0.02 * (0.5 - p[1] / 0.115) ** 2; });
  g.paint('#ff5a4d', 0.6); if (simple) { g.block(-0.03, 0.09, 0, 0.03, 0.03, 0.014); return; }
  g.paint(TIN, 0.8); g.block(0, 0.105, 0.028, 0.024, 0.012, 0.05); g.paint('#ff5a4d', 0.6);
  g.at(-0.03, 0.088, 0, {}, () => g.pipe(Array.from({ length: 5 }, (_, i) => [0, sin(i / 5 * TAU) * 0.027 - 0.012, cos(i / 5 * TAU) * 0.027]), 0.006, 3, 5, { closed: true, up: [1, 0, 0] }));
}
function claymore(g, simple) {
  const n = simple ? 4 : 6, W = 0.44, H = 0.21, D = 0.052, R = 0.42, y0 = 0.085, half = W / 2 / R, lean = 0.1;
  g.at(0, y0, 0, { rx: lean }, () => {
    const col = i => { const a = mix(-half, half, i / n); return { s: sin(a), c: cos(a) }; }, at = ({ s, c }, r) => [s * r, R - c * r];              // bulges towards -Z
    for (let i = 0; i < n; i++) {
      const a = col(i), b = col(i + 1), front = (q, u, v, y) => { const [x, z] = at(q, R); return g.vert(x, y, z, q.s, 0, -q.c, uvIn('front', u, v)); };
      g.paint('#a9c455', 0.3, 1.25); const k = [i / n, (i + 1) / n], v = [front(b, 1 - k[1], 0, 0), front(a, 1 - k[0], 0, 0), front(a, 1 - k[0], 1, H), front(b, 1 - k[1], 1, H)]; g.tri(v[0], v[1], v[2]); g.tri(v[0], v[2], v[3]);
      g.paint(OLIVE_DARK, 0.3); const back = (q, y) => { const [x, z] = at(q, R - D); return g.vert(x, y, z, -q.s, 0, q.c); }, w = [back(a, 0), back(b, 0), back(b, H), back(a, H)]; g.tri(w[0], w[1], w[2]); g.tri(w[0], w[2], w[3]);
      g.paint(OLIVE, 0.5); for (const [y, up] of simple ? [[H, 1]] : [[H, 1], [0, -1]]) { const t = [[a, R], [b, R], [b, R - D], [a, R - D]].map(([q, r]) => { const [x, z] = at(q, r); return g.vert(x, y, z, 0, up, 0); }); up > 0 ? (g.tri(t[0], t[2], t[1]), g.tri(t[0], t[3], t[2])) : (g.tri(t[0], t[1], t[2]), g.tri(t[0], t[2], t[3])); }
    }
    for (const [i, s] of [[0, -1], [n, 1]]) { const q = col(i), t = [[R, 0], [R - D, 0], [R - D, H], [R, H]].map(([r, y]) => { const [x, z] = at(q, r); return g.vert(x, y, z, s, 0, 0.2); }); s > 0 ? (g.tri(t[0], t[2], t[1]), g.tri(t[0], t[3], t[2])) : (g.tri(t[0], t[1], t[2]), g.tri(t[0], t[2], t[3])); }
    g.paint(COAL, 0.4); for (const s of [-1, 1]) g.rod([s * 0.1, H - 0.01, 0.035], [s * 0.115, H + 0.04, 0.035], 0.014, 0.011, simple ? 4 : 6);
    g.paint(COAL, 0.3); g.block(0, H + 0.012, 0.028, 0.05, 0.03, 0.034);
    g.paint('#ff4040', 2, 1); g.ball(0, H + 0.034, 0.028, 0.0165, 0.0165, 0.0165, simple ? 5 : 7, 3, 0, PI * 0.6);                              // the lamp
  });
  g.paint('#39431f', 0.4); for (const s of [-1, 1]) for (const [x, z] of [[0.045, -0.075], [-0.03, 0.095]]) g.rod([s * 0.13, y0 + 0.02, 0.025], [s * (0.13 + x), 0, z], 0.0085, 0.0075, simple ? 3 : 4, false);
}
function beartrap(g, simple) {
  const R = 0.235, n = simple ? 7 : 12, arc = simple ? 5 : 8, T = simple ? 5 : 7, tube = simple ? 3 : 4;
  g.paint('#8fa0bb', 0.7); g.pipe(Array.from({ length: 12 }, (_, i) => [cos(i / 12 * TAU) * R * 0.93, 0.014, sin(i / 12 * TAU) * R * 0.93]), 0.0125, tube, n, { closed: true });
  g.only(0, () => g.block(0, 0.013, 0, 0.035, 0.014, R * 1.8));                                                                       // shut: his foot is on it, and it must not come out between his toes
  for (const s of [-1, 1]) g.moving(0, 0, 0, -s * 1.44, () => {                                                                      // two jaws that swing up about the x axis
    g.paint(TIN, 0.85, 1.1); g.pipe(Array.from({ length: 7 }, (_, i) => { const a = i / 6 * PI; return [cos(a) * R, 0.026, s * sin(a) * R]; }), simple ? 0.017 : 0.0155, tube, arc, { caps: false });
    g.paint('#ffffff', 0.6, 1.15); for (let i = 0; i < T; i++) { const a = (i + 0.5 + (s > 0 ? 0.25 : -0.25)) / T * PI; g.spike(cos(a) * R, 0.03, s * sin(a) * R, 0.026, [-cos(a) * 0.012, 0.082, -s * sin(a) * 0.012]); }
  });
  g.paint(RED, 0.6); g.only(0, () => g.at(0, 0.02, 0, {}, () => g.lathe([[0.082, 0], [0.074, 0.02]], simple ? 6 : 8, { caps: 'top' })));                                          // the plate one must not step on
  g.paint('#5e6d88', 0.6); for (const s of [-1, 1]) { g.block(s * (R + 0.055), 0.024, 0, 0.13, 0.024, 0.052, 0, p => { if (p[0] * s > 0) p[2] *= 0.6; }); if (!simple) g.rod([s * (R - 0.002), 0.006, 0], [s * (R - 0.002), 0.06, 0], 0.022, 0.018, 5); }
  g.paint(TIN, 0.7); for (let i = 0; i < (simple ? 0 : 2); i++) g.at(R + 0.14 + i * 0.045, 0.014, i % 2 ? 0.008 : 0, { rx: i % 2 ? PI / 2 : 0.2 }, () => g.pipe([[-0.028, 0, 0], [0, 0, 0.015], [0.028, 0, 0], [0, 0, -0.015]], 0.006, 3, 4, { closed: true }));
}
const BRICK_COLORS = ['#ff3b3b', '#2f8bff', '#ffd21f', '#37d067', '#ff8a1f', '#ffffff', '#b45cff'];
function bricks(g, simple) {
  const n = simple ? 11 : 19, studs = simple ? [0, 2, 8] : [0, 1, 2, 3, 4, 8], reach = ARMS[ITEM.BRICKS].radius, h = 0.07, d = 0.046, twist = [0, 0.5, 0, 0.7, 0.25];
  for (let i = 0; i < n; i++) {
    const r = reach * 0.93 * Math.sqrt((i + 0.6) / n), a = i * 2.399963 + 0.4, x = cos(a) * r, z = sin(a) * r, l = [0.18, 0.135, 0.18][i % 3];
    // in somebody's arms they are a tidy tower, four round a hole to a layer, with one on top that will not stay; scattered, some of them lie on their side
    const layer = Math.floor(i / 4), top = i === n - 1, q = top ? 0.9 : twist[layer] + (i % 4) * PI / 2, o = top ? [0.012, 0] : [-0.046, 0.091], px = o[0] * cos(q) + o[1] * sin(q), pz = -o[0] * sin(q) + o[1] * cos(q), py = (layer + top) * h, side = i === 0 || i === 8 ? 1 : i === 2 ? -1 : 0;
    g.paint(BRICK_COLORS[i % 7], 0.65, 1.1);
    g.moving(x - px, side ? d + 0.001 + side * pz : -py, z - (side ? side * (py + h / 2) : pz), side * PI / 2, () => g.at(px, py, pz, { ry: q }, () => {
      const w = l / 2, face = (nx, ny, nz, c) => { const v = c.map(([x, y, z], j) => g.vert(x, y, z, nx, ny, nz, ny > 0 && !studs.includes(i) ? uvIn('studs', j === 1 || j === 2 ? 1 : 0, j > 1 ? 1 : 0) : null)); g.tri(v[0], v[1], v[2]); g.tri(v[0], v[2], v[3]); };
      face(0, 1, 0, [[-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d]]); face(0, 0, 1, [[-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d]]); face(0, 0, -1, [[w, 0, -d], [-w, 0, -d], [-w, h, -d], [w, h, -d]]); face(1, 0, 0, [[w, 0, d], [w, 0, -d], [w, h, -d], [w, h, d]]); face(-1, 0, 0, [[-w, 0, -d], [-w, 0, d], [-w, h, d], [-w, h, -d]]);
      if (studs.includes(i)) for (const s of [-1, 1]) g.at(s * l * 0.25, h, 0, {}, () => g.lathe([[0.029, 0], [0.029, 0.021]], simple ? 5 : 6, { caps: 'top' }));
      g.paint(BRICK_COLORS[i % 7], 0, 0.55); face(0, -1, 0, [[-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d]]);                          // the hollow below
    }));
  }
}
function clock(g, simple) {
  const n = simple ? 10 : 14;
  g.paint('#ff4438', 0.7); g.at(0, 0.175, 0, { rx: PI / 2 }, () => { g.lathe(simple ? [[0.135, -0.05], [0.135, 0.05]] : [[0.122, -0.055], [0.138, -0.04], [0.138, 0.04], [0.122, 0.055]], n, { caps: false }); g.paint('#ffffff', 0.2, 1.15); g.disc(simple ? 0.134 : 0.122, -0.053, -1, n, 'dial'); g.paint('#ffffff', 0.2); g.disc(simple ? 0.134 : 0.122, 0.053, 1, n, 'dial'); });
  g.paint(BRASS, 0.9); for (const s of [-1, 1]) { g.at(s * 0.085, 0.3, 0, { rz: -s * 0.5 }, () => g.ball(0, 0, 0, 0.066, 0.058, 0.066, simple ? 6 : 8, simple ? 2 : 3, 0, PI / 2)); g.rod([s * 0.075, 0.075, 0], [s * 0.115, 0, 0], 0.019, 0.015, simple ? 4 : 5); }
  g.paint(COAL, 0.5); g.rod([0, 0.3, 0], [0, 0.365, 0], 0.009, 0.009, 4, false); g.block(0, 0.366, 0, 0.055, 0.026, 0.026);
  g.pipe([[-0.085, 0.35, 0], [-0.05, 0.4, 0], [0.05, 0.4, 0], [0.085, 0.35, 0]], 0.0085, simple ? 3 : 4, simple ? 3 : 5, { up: [0, 0, 1], caps: false });
}
function rocket(g, simple) {
  const n = simple ? 6 : 8; g.at(0, 0, 0, { rx: -PI / 2 }, () => {
    g.paint(RED, 0.7); g.lathe(simple ? [[0.07, 0.05], [0.05, 0.14], [0, 0.21]] : [[0.074, 0.05], [0.066, 0.12], [0.04, 0.18], [0, 0.215]], n, { caps: false });
    g.paint('#f2f5ff', 0.5); g.lathe(simple ? [[0.05, -0.2], [0.07, 0.05]] : [[0.045, -0.2], [0.06, -0.13], [0.07, 0.05]], n, { caps: false }); g.paint(COAL, 0); g.disc(0.045, -0.2, -1, n);
    g.paint('#ffd23f', 0.5); for (let i = 0; i < 2; i++) g.at(0, 0, 0, { ry: i * PI / 2 + PI / 4 }, () => g.block(0, -0.16, 0, 0.27, 0.13, 0.014, 0, p => { if (p[1] > 0) p[0] *= 0.45; }));
  });
}
function junk(g, simple) {
  const lots = simple ? 5 : 7;
  JUNK_KINDS.forEach((kind, i) => g.only(i, () => ({
    sock() {
      const path = [[0, 0.135, 0.03], [0, 0.07, 0.034], [0, 0, 0.034], [0, -0.062, 0.012], [0, -0.08, -0.05], [0, -0.076, -0.115]], wide = t => (t > 0.97 ? 0.018 : 0.039 + 0.006 * (t < 0.2) + 0.012 * max(0, 1 - abs(t - 0.6) / 0.2));
      for (const [from, to, css, steps] of [[0, 0.19, '#ff5a8a', 1], [0.19, 0.5, '#ffffff', 1], [0.5, 0.72, '#59c6ff', 2], [0.72, 0.86, '#ffffff', 1], [0.86, 1, '#59c6ff', 2]]) { g.paint(css, 0); g.pipe(path, wide, 6, steps, { flat: 0.62, up: [1, 0, 0], part: [from, to], caps: to === 1 }); }
      g.paint('#8a2348', 0); g.at(0, 0.128, 0.03, { s: [0.62, 1, 1] }, () => g.disc(0.043, 0, 1, 6));                  // one looks into it
    },
    sandwich() { const wedge = (y, h, css, s) => { g.paint(css, 0.1); g.at(0, y, 0, {}, () => { const v = [[-0.1, 0.08], [0.1, 0.08], [0.1, -0.12]].map(([x, z]) => [x * s, z * s]); for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const p = v[a], q = v[b], nx = p[1] - q[1], nz = q[0] - p[0], w = [[p, 0], [q, 0], [q, h], [p, h]].map(([c, y]) => g.vert(c[0], y, c[1], -nx, 0, -nz)); g.tri(w[0], w[1], w[2]); g.tri(w[0], w[2], w[3]); } const t = v.map(c => g.vert(c[0], h, c[1], 0, 1, 0)), u = v.map(c => g.vert(c[0], 0, c[1], 0, -1, 0)); g.tri(...t); g.tri(u[0], u[2], u[1]); }); }; wedge(-0.04, 0.03, '#ffe0a8', 1); wedge(-0.01, 0.014, '#5bd04a', 1.1); wedge(0.004, 0.012, '#ffc531', 1.05); wedge(0.016, 0.032, '#ffe0a8', 1); },
    papers() { for (const [dz, rz] of [[0.012, 0.16], [0, -0.09]]) for (const s of [0, PI]) g.at(0, 0, dz + (s ? 0.002 : 0), { ry: s, rz: s ? -rz : rz }, () => { g.paint('#ffffff', 0, 1.1); g.card(0.17, 0.235, 'paper'); }); },
    duck() { g.paint('#ffd21f', 0.8, 1.1); g.ball(0, -0.03, 0.01, 0.075, 0.056, 0.092, lots + 1, 4); g.ball(0, 0.05, -0.035, 0.05, 0.05, 0.05, lots + 1, 4); g.spike(0, 0.0, 0.085, 0.028, [0, 0.05, 0.04]); g.paint('#ff7a1f', 0.6); g.block(0, 0.043, -0.09, 0.05, 0.016, 0.045); g.paint('#101018', 0.9); for (const s of [-1, 1]) g.ball(s * 0.026, 0.065, -0.074, 0.009, 0.012, 0.007, 5, 3); },
    biscuit() { g.paint('#ffffff', 0.1); g.at(0, 0, 0, { rx: PI / 2 }, () => { g.disc(0.085, 0.012, 1, 9, 'biscuit'); g.disc(0.085, -0.012, -1, 9, 'biscuit'); g.paint('#c67a34', 0); g.lathe([[0.085, -0.012], [0.085, 0.012]], 9, { caps: false, start: PI / 9 }); }); },
    remote() { g.paint('#3a3d4c', 0.5); g.block(0, 0, 0.0, 0.062, 0.2, 0.026); g.paint('#ffffff', 0.4, 1.1); g.at(0, 0, -0.0135, {}, () => g.card(0.056, 0.19, 'remote')); },
    banana() { g.paint('#ffe02e', 0.5, 1.1); g.pipe([[-0.1, 0.055, 0], [-0.055, -0.015, 0], [0.01, -0.035, 0], [0.075, -0.005, 0], [0.1, 0.05, 0]], t => 0.008 + 0.024 * sin(PI * min(1, max(0, t))) ** 0.6, 5, simple ? 5 : 7, { up: [0, 0, 1] }); g.paint('#6e3308', 0.1); g.rod([0.1, 0.045, 0], [0.108, 0.08, 0], 0.009, 0.007, 4); },
    roll() { g.at(0, 0, 0, { rx: -0.75, rz: 0.2 }, () => { g.paint('#ffffff', 0, 1.1); g.lathe([[0.072, -0.055], [0.072, 0.055]], lots + 4); g.paint('#8a5a36', 0); g.disc(0.027, 0.0565, 1, 7); g.paint('#dfe6ff', 0, 1.1); g.block(0.069, 0, -0.05, 0.004, 0.11, 0.12); }); },
  })[kind]()));
}
export const ARM_MODELS = { [ITEM.GLOCK]: glock, [ITEM.SHOTGUN]: shotgun, [ITEM.BAZOOKA]: bazooka, [ITEM.FLASH]: flashbang, [ITEM.CLAYMORE]: claymore, [ITEM.BEARTRAP]: beartrap, [ITEM.BRICKS]: bricks, [ITEM.CLOCK]: clock, [ITEM.JUNK]: junk, [ROCKET]: rocket };

export function buildArm(id, simple = false) { const g = new ArmGeo(simple); ARM_MODELS[id](g, simple); return g; }
/** { [id]: triangles } of all models. */
export const armTriangles = (simple = false) => Object.fromEntries(Object.keys(ARM_MODELS).map(id => [id, buildArm(id, simple).triangles]));
/** What section 10 of the contract allows, [high, low]. */
export const ARM_LIMITS = { [ITEM.GLOCK]: [240, 120], [ITEM.SHOTGUN]: [380, 180], [ITEM.BAZOOKA]: [420, 200], [ITEM.FLASH]: [170, 80], [ITEM.CLAYMORE]: [260, 130], [ITEM.BEARTRAP]: [420, 200], [ITEM.BRICKS]: [420, 220], [ITEM.CLOCK]: [300, 160], [ITEM.JUNK]: [600, 460], [ROCKET]: [120, 60] };
