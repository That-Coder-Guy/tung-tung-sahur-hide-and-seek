// The ten kids in nightwear and nightcap: shape and character of each. Coordinates are metres from the floor, front towards -Z,
// right hand at +X. All share one head and one set of bones; what differs is what they wear, their hair, their cap and their habits.
//
// A model = {
//   hip, shoulder: [x, y], arm, limb: [upper arm, forearm, thigh, shin radius]
//   body      parts that lean and squash with the torso;  head: { pivot, parts }  parts that turn with the head
//   limbs     [upper arm, forearm, thigh, shin]: parts of a limb of length 1 along +Y from joint to joint and radius 1
//   eyes      { at: [x, y, z], r: [x, y, z], yaw, iris, lid, open }       in the pose of the head
//   cap       parts of the cap that sit on the head (it can fly off), bedHead = the hair one sees then;  stern: the brows of a kid with a weapon, instead of those in x
//   mouth     { at, w, h, pitch, tilt, parts }
//   x         four movable things: { on: 'body' | 'head' | 'hand' (the left one) | number of an earlier one that carries it, pivot, parts }.
//             Always: 0 the tail of the cap, 1 its tip with the pompom, 2 the brows. 3 = skirt, cuddly toy or dinosaur tail
//   hang      where the cap hangs: 0 = down the back, 1 = over the left ear
//   hand(side), foot(side)   parts around the wrist (fingers along -Y) and around the ankle (sole at -0.045, toes -Z)
//   stride    how freely the legs spread in the air: 1, less under a long gown
//   duck      how much further the head goes down when crouching;  main: colour of the cloth
//   jokes     what he does when nothing happens: [[seconds, fn(p, s)], ...]
//   act(p, s) bends the common pose p into this kid's own way of moving; s = what is going on (see kids.js)
// }
import { TAU, mix, smooth, clamp01 } from './anim.js';
import { EYE_GAIN, pair } from './clay.js';

const { sin, cos, abs, PI, max, min, hypot } = Math;
const FRONT = -PI / 2, BACK = PI / 2;
/** 0 -> 1 between a and b, back to 0 between c and d. */
const pulse = (v, a, b, c, d) => smooth(a, b, v) * (1 - smooth(c, d, v));
const INK = '#1d1020';

// ---- pictures on the cloth: fans around a middle, u to the right and v up, -1 .. 1 ------------------------------------

const oval = (color, x, y, rx, ry = rx, n = 8, more = {}) => ({ color, c: [x, y], fan: Array.from({ length: n }, (_, i) => [x + cos(i / n * TAU + 0.3) * rx, y + sin(i / n * TAU + 0.3) * ry]), ...more });
/** Band along points [u, v, half width]. */
const band = (color, pts) => [{ color, strip: pts.flatMap(([u, v, w], i) => { const a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)], l = hypot(b[0] - a[0], b[1] - a[1]), x = -(b[1] - a[1]) / l * w, y = (b[0] - a[0]) / l * w; return [[u + x, v + y], [u - x, v - y]]; }) }];
/** Moon or banana: n pieces of a ring of radius r around [x, y] from the angle a to b, w thick in the middle and e at the ends. */
const sickle = (color, [x, y], r, a, b, w, e = 0.02, n = 7) => band(color, Array.from({ length: n + 1 }, (_, i) => { const k = i / n, q = mix(a, b, k); return [x + cos(q) * r, y + sin(q) * r, mix(e, w, sin(PI * k) ** 0.75)]; }));
const PRINTS = {
  rocket: [
    { color: '#ffd21f', c: [0, -0.7], fan: [[-0.24, -0.6], [0, -1.15], [0.24, -0.6]] }, { color: '#2f6bff', c: [0, -0.35], fan: [[-0.68, -0.72], [0.68, -0.72], [0.3, 0.15], [-0.3, 0.15]] },
    { color: '#ffffff', fan: [[-0.3, -0.62], [0.3, -0.62], [0.36, 0], [0.26, 0.5], [0, 1], [-0.26, 0.5], [-0.36, 0]] }, { color: '#2f6bff', c: [0, 0.68], fan: [[-0.27, 0.46], [0.27, 0.46], [0, 1.02]] }, oval('#22b8e8', 0, 0.08, 0.17, 0.17, 6),
  ],
  banana: [...sickle('#6e3308', [0.06, 0.62], 1.02, PI * 1.03, PI * 1.93, 0.46, 0.2, 6), ...sickle('#fff9c4', [0.06, 0.62], 1.02, PI * 1.09, PI * 1.87, 0.33, 0.1, 6)],
  dino: [
    { color: '#ffd23a', c: [-0.1, 0.2], fan: [[-0.75, -0.2], [0.5, 0], [0.28, 0.78], [0.06, 0.42], [-0.16, 0.66], [-0.3, 0.28], [-0.55, 0.36]] },
    ...band('#0a5a3a', [[-1.05, 0.02, 0.03], [-0.68, -0.2, 0.15], [-0.1, -0.1, 0.4], [0.3, 0.2, 0.26], [0.48, 0.62, 0.24], [0.98, 0.64, 0.17]]),
    ...[-0.24, 0.2].map(x => ({ color: '#0a5a3a', strip: [[x - 0.17, -0.2], [x - 0.17, -0.92], [x + 0.17, -0.2], [x + 0.17, -0.92]] })), oval('#ffffff', 0.56, 0.72, 0.1, 0.1, 4),
  ],
  star: [{ color: '#ffe11a', fan: Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.46 : 1, a = i / 10 * TAU + BACK; return [cos(a) * r, sin(a) * r]; }) }],
  moon: sickle('#fff6c8', [0.32, 0], 0.72, PI * 0.42, PI * 1.58, 0.38, 0.02, 6),
  ghost: [{ color: '#ffffff', c: [0, 0.1], fan: [[-0.68, -0.85], [-0.34, -0.55], [0, -0.85], [0.34, -0.55], [0.68, -0.85], [0.66, 0.2], [0.42, 0.78], [0, 0.98], [-0.42, 0.78], [-0.66, 0.2]] }, oval(INK, -0.26, 0.28, 0.13, 0.18, 4), oval(INK, 0.26, 0.28, 0.13, 0.18, 4)],
  heart: [{ color: '#e01460', c: [0, 0.1], fan: [[0, -0.92], [0.62, -0.3], [0.94, 0.3], [0.78, 0.76], [0.4, 0.84], [0, 0.46], [-0.4, 0.84], [-0.78, 0.76], [-0.94, 0.3], [-0.62, -0.3]] }],
  cookie: [oval('#c67a34', 0, 0, 0.94, 0.94, 9), ...[[-0.34, 0.38], [0.4, 0.24], [0.2, -0.46], [-0.42, -0.28]].map(([x, y]) => oval('#4a2413', x, y, 0.2, 0.2, 4))],
  frog: [
    ...pair(s => oval('#0f7a36', s * 0.46, 0.5, 0.38, 0.38, 5)), oval('#0f7a36', 0, -0.12, 0.98, 0.66, 8), ...pair(s => oval('#ffffff', s * 0.46, 0.52, 0.25, 0.25, 4)), ...pair(s => oval(INK, s * 0.42, 0.5, 0.12, 0.14, 4)),
    ...band('#d6ffb0', [[-0.52, -0.16, 0.04], [0, -0.44, 0.1], [0.52, -0.16, 0.04]]),
  ],
  fox: [
    { color: '#b8300a', c: [0, 0], fan: [[0, -0.95], [0.72, -0.12], [0.86, 0.95], [0.32, 0.5], [-0.32, 0.5], [-0.86, 0.95], [-0.72, -0.12]] },
    ...pair(s => ({ color: '#ffffff', c: [s * 0.36, -0.28], fan: [[0, -0.93], [s * 0.7, -0.12], [s * 0.36, 0.02], [s * 0.08, -0.4]] })), ...pair(s => oval(INK, s * 0.32, 0.16, 0.12, 0.13, 4)), oval(INK, 0, -0.84, 0.15, 0.13, 4),
  ],
  cloud: [{ color: '#ffffff', c: [0, -0.1], fan: [[-0.7, -0.56], [0.7, -0.56], [0.98, -0.2], [0.78, 0.18], [0.5, 0.22], [0.36, 0.6], [-0.06, 0.72], [-0.4, 0.42], [-0.5, 0.12], [-0.86, 0.1], [-0.98, -0.26]] }],
};
const rnd = i => { const v = sin(i * 127.1 + 3.7) * 43758.5; return v - Math.floor(v); };
/** Rows of pictures round a surface: rows = [[t, how many, size, first angle as a share of the turn], ...]; keep = half angle that stays free around `front`. */
function scatter(names, rows, keep = 0, front = FRONT) {
  let i = 0;
  return rows.flatMap(([t, count, size, from]) => Array.from({ length: count }, (_, k) => {
    const a = front + (from + k / count) * TAU, off = abs(((a - front + PI) % TAU + TAU) % TAU - PI), n = i++;
    return off < keep ? null : [PRINTS[names[n % names.length]], t, a, size, (rnd(n) - 0.5) * 0.5];
  }).filter(Boolean));
}

// ---- the head all of them have ----------------------------------------------------------------------------------------

const HEAD = [0, 0.905, 0], NECK = [0, 0.69, 0], EYE = { at: [0.093, 0.88, -0.1955], r: [0.066, 0.075, 0.036], yaw: 0.38 };
const headOf = k => k.skull(HEAD, [0.246, 0.236, 0.234], v => {
  const puff = Math.exp(-(((v.y + 0.42) / 0.4) ** 2)); v.x *= 1 + 0.13 * puff; v.z *= 1 + 0.05 * puff;                          // chubby cheeks
  if (v.y < 0) v.y *= 0.9; if (v.z < 0) v.z *= 0.95;
  if (v.y > 0.58) v.y = 0.58;                        // flat under the cap
});
const shade = (k, css, by) => `#${new k.THREE.Color(css).multiplyScalar(by).getHexString()}`;
const blend = (k, a, b, t) => `#${new k.THREE.Color(a).lerp(new k.THREE.Color(b), t).getHexString()}`;
/** Where something sits on a surface, as [x, y, z]. */
const spot = (on, t, a, lift = 0) => on.at(t, a, lift).out.toArray();

/** Skin, ears, nose, cheeks, freckles and glasses. */
function face(k, head, { skin, blush = '#ff6f6f', glow = 0.62, freckles, glasses, ears = true }) {
  const warm = blend(k, skin, blush, 0.16), rosy = blend(k, skin, blush, glow), parts = [
    { g: head.g, tint: (x, y, z) => blend(k, skin, warm, Math.exp(-(((y - 0.82) / 0.09) ** 2)) * (z < 0 ? 1 : 0.3)), gloss: 0 },
    { g: k.ball(8, 5), scale: [0.027, 0.023, 0.026], at: [0, 0.832, -0.226], color: blend(k, skin, blush, glow / 2), gloss: 0.18 },
    ...pair(side => ears ? [
      { g: k.ball(10, 7), scale: [0.021, 0.049, 0.037], at: [side * 0.271, 0.884, 0.012], rot: [0, side * 0.42, -side * 0.16], color: warm, gloss: 0 },
      { g: k.ball(8, 5), scale: [0.012, 0.03, 0.022], at: [side * 0.284, 0.885, 0.001], rot: [0, side * 0.42, -side * 0.16], color: rosy, gloss: 0 },
    ] : []),
    k.print(head, pair(side => [[[oval(rosy, 0, 0, 1, 0.72, 10, { rim: warm })], -0.42, FRONT + side * 0.7, 0.056]])),
  ];
  if (freckles) parts.push(k.print(head, pair(side => [[0.5, -0.34], [0.62, -0.41], [0.74, -0.33], [0.63, -0.27]].map(([a, t]) => [[oval('#b5622f', 0, 0, 1, 1, 4)], t, FRONT + side * a, 0.0072]))));
  if (glasses) parts.push(...pair(side => [
    { g: k.torus(0.087, 0.0095, 4, 19), at: [side * 0.098, 0.877, -0.234], rot: [0, -side * 0.3, 0], color: glasses, gloss: 0.8 },
    { g: k.sweep([[side * 0.18, 0.89, -0.212], [side * 0.206, 0.896, -0.17], [side * 0.212, 0.9, -0.125]], 0.007, { steps: 4, sides: 4 }), color: glasses, gloss: 0.8 },
  ]), { g: k.sweep([[-0.02, 0.9, -0.252], [0, 0.908, -0.258], [0.02, 0.9, -0.252]], 0.008, { steps: 4, sides: 4 }), color: glasses, gloss: 0.8 });
  return parts;
}
/** Two short thick strokes; the inner ends are higher, so stretching them upwards looks worried. */
const brows = (k, head, color, w = 1) => ({ on: 'head', pivot: [0, 0.962, -0.2], parts: pair(side => ({
  g: k.sweep([[0.31, 0.22], [0.335, 0.45], [0.26, 0.68]].map(([t, a]) => spot(head, t, FRONT + side * a, 0.022)), t => 0.0135 * w * (0.45 + 0.55 * sin(PI * min(1, t + 0.18))), { steps: 4, sides: 4, up: [0, 0, 1], flat: 0.8 }), color, gloss: 0.1,
})) });

/** The other pair: down towards the nose, for a kid with a weapon. */
const sternBrows = (k, head, color, w = 1) => pair(side => ({
  g: k.sweep([[0.2, 0.15], [0.3, 0.42], [0.42, 0.7]].map(([t, a]) => spot(head, t, FRONT + side * a, 0.024)), t => 0.0165 * w * (0.62 + 0.38 * sin(PI * min(1, t + 0.1))), { steps: 2, sides: 3, up: [0, 0, 1], flat: 0.8 }), color, gloss: 0.1,
}));

// ---- hair: whatever peeps out under a cap ------------------------------------------------------------------------------

const zig = (k, n, depth) => depth * abs(2 * ((k * n) % 1) - 1);
/** The medium detail of phones, for whoever is close: neither the full one nor the rough one for far away. */
const phone = k => k.detail > 0.5 && k.detail < 0.9;
/** Hair is matt, with strands and a soft band of light below the cap painted into its corners: no spot that slides over it like a disc. */
function strands(k, color) {
  const hsl = new k.THREE.Color(color).getHSL({}), dark = shade(k, color, 0.62), light = blend(k, color, hsl.h > 0.6 && hsl.h < 0.9 ? '#8a80b0' : '#ffb27a', 0.12 + 0.3 * min(1, hsl.l * 2));          // black hair shines a little, and blue rather than brown if it is bluish
  return (x, y, z) => {
    const a = Math.atan2(z, x), s = 0.5 + 0.32 * sin(a * 17 + 2 * sin(a * 5)) + 0.18 * sin(a * 41), band = Math.exp(-(((y - 0.915 - 0.02 * sin(a * 9)) / 0.045) ** 2));
    return blend(k, blend(k, dark, color, min(1, 0.25 + s)), light, min(1, 0.22 * max(0, s - 0.45) + 0.75 * band * (0.45 + 0.55 * s)));
  };
}
/** The back of the head from ear to ear, full in the middle, tucked in at the nape and thin where the cap sits; low(k) = where it ends (angle on the head). */
const mane = (k, head, color, low, thick = 0.022, wide = 1.04, cols = 19, rows = 5) => ({ g: k.pelt(head, [BACK - PI * 0.5 * wide, BACK + PI * 0.5 * wide], low, q => 0.58 - 0.36 * sin(PI * q) ** 0.7, (q, h) => (k.detail > 0.7 ? 0.003 : q > 0 && q < 1 ? 0.013 : 0.0095) + (thick + 0.006) * sin(PI * 0.5 * min(1, 5 * min(q, 1 - q) + 0.1)) * min(1, sin(PI * 0.5 * min(1, h * 2.6 + 0.12)), 4 - 3.8 * h), cols, rows), tint: strands(k, color), gloss: 0 });
/** What the cap hides until a blast takes it off him: flat hair with a tuft that stands up. */
const bedHead = (k, color) => [{ g: k.ball(k.detail < 0.7 ? 28 : 16, 5, 0, TAU, 0, PI * 0.56), scale: [0.256, 0.131, 0.25], at: [0, 0.988, 0.006], rot: [TILT, 0, 0], tint: strands(k, color), gloss: 0 },
  ...[[-0.05, -0.1, 0.02], [0.015, 0.02, -0.03], [0.06, 0.12, 0.045]].map(([x, lean, z]) => lock(k, color, [[x, 1.08, z], [x + lean * 0.3, 1.15, z - 0.008], [x + lean, 1.195, z + 0.02]], q => 0.034 * (1 - q) ** 0.7 + 0.004, 0.8, 4))];
/** Hair over the forehead between the angles -w and w around the front, with n points. */
const fringe = (k, head, color, w, low, thick = 0.016, cols = 18) => ({ g: k.pelt(head, [FRONT - w, FRONT + w], low, () => 0.8, (q, h) => 0.003 + thick * sin(PI * min(1, h * 0.7 + 0.12)), cols, 3), tint: strands(k, color), gloss: 0 });
const lock = (k, color, pts, r, flat = 0.6, steps = 6) => ({ g: k.sweep(pts, r, { steps, sides: 5, flat, up: [0, 0, 1] }), tint: strands(k, color), gloss: 0 });
/** In front of the ears, down to where they begin. */
const sidelocks = (k, head, color, low = 0.05, w = 0.34) => pair(side => ({ g: k.pelt(head, side < 0 ? [PI - w * 0.3, PI + w] : [-w, w * 0.3], q => low + 0.3 * abs(side < 0 ? q - 0.35 : q - 0.65), () => 0.6, (q, h) => 0.004 + 0.016 * sin(PI * min(1, h + 0.1)), 6, 3), tint: strands(k, color), gloss: 0 }));

/** Thick pointed tufts along the nape that flick outwards: spots = [[angle from the middle of the back, height on the head], ...]. */
const nape = (k, head, color, spots, r, out) => spots.map(([a, t]) => lock(k, color, [spot(head, t + 0.3, BACK - a * 0.92, -0.012), spot(head, t + 0.08, BACK - a * 0.98, 0.016), spot(head, t - 0.1, BACK - a * 1.02, 0.02 + out * 0.3), spot(head, t - 0.2, BACK - a * 1.06, out)], q => r * (1 - q) ** 0.62 + 0.003, 0.6, 4));
/** Two rows of short twists, round like fingertips. */
const twists = (k, head, color) => [...[-2, -1, 0, 1, 2].map(i => [i * 0.46, -0.52]), ...[-3, -2, -1, 0, 1, 2].map(i => [(i + 0.5) * 0.5, -0.2])].map(([a, t], i) => {
  const [x, y, z] = spot(head, t + 0.05, BACK - a, 0.016);
  return { g: k.ball(7, 6), scale: [0.036, 0.052, 0.034], at: [x, y, z], rot: [0.2 * sin(i * 2.3), -a + 0.0, 0.16 * sin(i * 3.1)], tint: strands(k, color), gloss: 0 };
});
const curl = (k, color, at, r) => ({ g: k.ball(8, 6), scale: r, at, tint: (x, y, z) => blend(k, shade(k, color, 0.8), blend(k, color, '#ffd9a0', 0.25), clamp01(0.5 + 9 * (y - at[1]))), gloss: 0 });
/** A ball of curls. */
const puff = (k, color, at, r) => ({ g: k.warp(k.ball(15, 10), v => { const a = Math.atan2(v.z, v.x), b = Math.asin(max(-1, min(1, v.y))); v.multiplyScalar(r * (1 + 0.075 * sin(a * 5 + 3 * b) * cos(b * 5))); }), at, tint: (x, y, z) => { const n = sin(x * 130) * sin(y * 120 + 1) * sin(z * 125 + 2); return blend(k, color, '#a8674a', clamp01(0.2 + 0.3 * n + 2.2 * (y - at[1]))); }, gloss: 0 });

// ---- the nightcap ------------------------------------------------------------------------------------------------------

const CUFF = [0, 1.016, 0.014], TILT = 0.23;
/**
 * cap = { cuff, hang: 0 back .. 1 left, long }: crown and cuff belong to the head, the tail and its tip with the pompom swing.
 * Returns { crown: parts, tails: [x0, x1] }.
 */
function nightcap(k, { main, cuff, hang, long = 1, prints }) {
  const up = (h, rx, rz = rx, d = 0, y = 0) => [-sin(hang * BACK) * d, CUFF[1] + cos(TILT) * h + y, CUFF[2] + sin(TILT) * h + cos(hang * BACK) * d, rx, rz], out = [-sin(hang * BACK), cos(hang * BACK)];
  const small = phone(k), round = small ? 0.92 / k.detail : 1;          // round on a phone, too: the own cap is what one looks at all the time, from close behind
  const crown = k.cloth([up(0.015, 0.236, 0.228), up(0.085, 0.226, 0.218, 0.004), up(0.142, 0.18, 0.176, 0.02), up(0.177, 0.127, 0.127, 0.065, -0.003), up(0.183, 0.084, 0.084, 0.125, -0.01), up(0.18, 0.03, 0.03, 0.15, -0.014)], { sides: 22 * round, sub: small ? 3 : 2 });
  const p = up(0.181, 0, 0, 0.118, -0.012).slice(0, 3), step = (o, d, y, r) => [o[0] + out[0] * d, o[1] + y, o[2] + out[1] * d, r];
  const q = step(p, 0.15 + 0.02 * (1 - hang), -0.05, 0).slice(0, 3), end = step(q, 0.045, -0.2 * long, 0.02);
  const tail = k.cloth([step(p, -0.06, 0, 0.05), step(p, -0.025, 0.001, 0.088), step(p, 0.015, 0.002, 0.093), step(p, 0.08, -0.006, 0.078), step(p, 0.138, -0.04, 0.06), step(p, 0.155, -0.085, 0.03)], { sides: 15 * round, sub: 1 });
  const tip = k.cloth([step(q, -0.012, 0.045, 0.035), step(q, 0.002, 0.01, 0.059), ...[0.25, 0.5, 0.75].map(k => step(q, 0.002 + 0.043 * k, 0.01 - (0.2 * long + 0.01) * k, 0.059 - 0.036 * k)), end], { sides: 14 * round, sub: 1 });
  return {
    crown: [
      { g: crown.g, color: main }, { g: new k.THREE.CircleGeometry(0.236, 9), at: up(0.012, 0).slice(0, 3), rot: [BACK + TILT, 0, 0], color: shade(k, main, 0.35) }, k.print(crown, scatter(prints, [[1.0, 6, 0.053, 1 / 12]], 0.6, hang * BACK + BACK).concat(scatter(prints, [[2.05, 5, 0.045, 0]], 1.3, hang * BACK + BACK))),
      { g: k.cloth([up(-0.038, 0.24, 0.234), up(-0.034, 0.262, 0.256), up(-0.006, 0.272, 0.265), up(0.026, 0.265, 0.257), up(0.044, 0.23, 0.222)], { sides: 22 * round, sub: 1 }).g, color: cuff },
    ],
    tails: [
      { on: 'head', pivot: p, parts: [{ g: tail.g, color: main }, k.print(tail, scatter(prints, [[2.85, 3, 0.036, 0]]))] },
      { on: 0, pivot: q, parts: [{ g: tip.g, color: (x, y) => ((q[1] + 0.01 - y) / (0.2 * long + 0.01) * 4 % 2 > 1 ? cuff : main) }, { g: k.ball(11 * round, 8), scale: 0.045, at: [end[0], end[1] - 0.03, end[2]], color: cuff }] },
    ],
  };
}

// ---- nightwear -----------------------------------------------------------------------------------------------------------

/** Shoulders and neck: four rings, the last ones of every trunk. */
const TOP = [[0, 0.55, 0, 0.158, 0.141], [0, 0.61, 0, 0.143, 0.124], [0, 0.66, 0, 0.099, 0.09], [0, 0.722, 0, 0.055, 0.052]];
/** Trunks, bottom to top. */
const SHIRT = [[0, 0.236, 0, 0.15, 0.14], [0, 0.238, 0, 0.198, 0.185], [0, 0.3, 0, 0.198, 0.185], [0, 0.43, -0.004, 0.184, 0.17], ...TOP];
const SUIT = [[0, 0.195, 0, 0.05, 0.05], [0, 0.215, 0, 0.142, 0.132], [0, 0.3, 0, 0.19, 0.178], [0, 0.43, -0.006, 0.19, 0.18], ...TOP];
/** Reaches down inside the skirt, so there is cloth to see when the two bend against each other. */
const BODICE = [[0, 0.325, 0, 0.162, 0.149], [0, 0.402, 0, 0.176, 0.163], [0, 0.46, -0.003, 0.173, 0.16], ...TOP];
const buttons = (k, on, ts, color, r = 0.013) => k.print(on, ts.map(t => [[oval(shade(k, color, 0.45), 0, -0.12, 1.12, 1.12, 6), oval(color, 0, 0, 1, 1, 6)], t, FRONT, r]), { gloss: 0.4, lift: 0.006 });
/** Strip down the front from t0 to t1. */
const placket = (k, on, color, t0, t1, w = 0.1, lift = 0.006) => ({ g: k.pelt(on, [FRONT - w, FRONT + w], () => t0, () => t1, () => lift, 2, 6), color });
/** Collar around the neck, open in front, with round corners. */
const collar = (k, on, color, low = 4.95, gap = 0.1, lift = 0.012) => ({ g: k.pelt(on, [FRONT + gap, FRONT + TAU - gap], q => { const e = min(q, 1 - q); return low + 0.7 * max(0, 1 - e * 9) ** 2 + 0.1 * smooth(0.12, 0.3, e); }, () => low + 1.75, (q, h) => 0.004 + lift * min(1, 4 * h + 0.35), 19, 4), color });
/** A cord around the ring [x, y, z, rx, rz], r thick. */
const piping = (k, [x, y, z, rx, rz], color, r = 0.009, sides = 22) => ({ g: k.cloth([[x, y - r, z, rx - r, rz - r], [x, y, z, rx + r, rz + r], [x, y + r, z, rx - r, rz - r]], { sides, sub: 1 }).g, color });

/**
 * Sleeves and trouser legs, radius 1 and length 1 (metres: radius r, length l). ends = colour of the cuff; flare = how wide the opening is.
 */
function tube(k, { main, cuff, r, l, end = false, flare = 1.3, prints = null, size = 0.03, turn = PI, closed = false }) {
  const s = k.cloth(!end ? [[0, -0.42, 0, 0.3], [0, -0.3, 0, 0.72], [0, -0.06, 0, 1], [0, 1.06, 0, 1.01], [0, 1.27, 0, 0.7], [0, 1.38, 0, 0.25]]
    : closed ? [[0, -0.28, 0, 0.3], [0, -0.08, 0, 0.94], [0, 1.1, 0, flare], [0, 1.25, 0, 0.4]]
      : [[0, -0.24, 0, 0.35], [0, -0.06, 0, 0.84], [0, 0.22, 0, 0.93], [0, 0.68, 0, flare * 0.92], [0, 0.71, 0, flare * 1.08], [0, 0.93, 0, flare * 1.1], [0, 0.98, 0, flare * 0.96], [0, 0.92, 0, 0.6]], { sides: 11, sub: 1, metric: [r, l, r] });
  const parts = [{ g: s.g, color: end && !closed ? (x, y) => (y > 0.69 ? cuff : main) : main }];
  if (prints && k.detail > 0.7) parts.push(k.print(s, prints.map(([name, t, a]) => [PRINTS[name], t, a, size, turn])));
  return parts;
}
const mitten = (k, color) => side => [
  { g: k.ball(9, 6), scale: [0.042, 0.052, 0.034], at: [0, -0.03, 0], color, gloss: 0.1 }, { g: k.ball(6, 4), scale: [0.016, 0.03, 0.017], at: [-side * 0.024, -0.018, -0.032], rot: [0.75, 0, -side * 0.35], color, gloss: 0.1 },
];
/** Slipper; ears, eyes and so on come as more. */
const slipper = (k, color, sole, more = () => []) => side => [
  { g: k.pillow(0.8, 12, 6), scale: [0.057, 0.043, 0.092], at: [0, -0.0, -0.03], color }, { g: k.pillow(0.8, 14, 4, 0.5), scale: [0.063, 0.013, 0.099], at: [0, -0.032, -0.031], color: sole }, ...more(side),
];
const pompom = (k, color) => () => [{ g: k.ball(8, 6), scale: 0.024, at: [0, 0.036, -0.075], color }];

const PYJAMAS = [0.055, 0.05, 0.07, 0.062], LEG = 0.123, ARM = 0.135;
function legs(k, main, cuff, prints, r = PYJAMAS) {
  return [tube(k, { main, r: r[2], l: LEG, prints: prints && [[prints, 2.4, BACK]], size: 0.04 }), tube(k, { main, cuff, r: r[3], l: LEG, end: true, flare: 1.16 })];
}
function arms(k, main, cuff, prints, r = PYJAMAS, flare = 1.28) {
  return [tube(k, { main, r: r[0], l: ARM, prints: prints && [[prints, 2.4, 0], [prints, 2.4, PI]], size: 0.036 }), tube(k, { main, cuff, r: r[1], l: ARM, end: true, flare })];
}
/** What one sees when one looks up a skirt: dark cloth, facing inwards. */
function inside(k, rings, color) {
  const [low, , , , top] = rings, g = k.cloth([[0, low[1] + 0.006, 0, low[3] + 0.016, low[4] + 0.016], [0, low[1] + 0.03, 0, 0.12, 0.115], [0, low[1] + 0.034, 0, 0.002, 0.002]], { sides: 14, sub: 1 }).g, { index: { array }, attributes: { normal } } = g;
  for (let i = 0; i < array.length; i += 3) [array[i], array[i + 1]] = [array[i + 1], array[i]];
  for (let i = 0; i < normal.array.length; i++) normal.array[i] *= -1;
  return { g, color };
}
/** Long skirt from the waist to the ankles; swings and widens with the legs. */
function skirt(k, { main, hem, sash, prints, rings, folds = 0.035, rows, ruffle }) {
  const folded = (t, a, sides) => 1 + folds * cos(a * Math.round(sides / 3)), s = k.cloth(rings, { sides: 24, sub: 1, fold: (t, a, sides) => 1 + (folded(t, a, sides) - 1) * clamp01(1 - t / (rings.length - 1.5)) });
  const parts = [{ g: s.g, color: main }, k.print(s, scatter(prints, rows)), piping(k, [0, 0.406, -0.002, 0.186, 0.173], sash ?? main, sash ? 0.016 : 0.01, 24), inside(k, rings, shade(k, main, 0.45))], [, y, , rx, rz] = rings[1];
  if (hem) parts.push({ g: k.cloth([[0, y - 0.006, 0, rx - 0.012, rz - 0.012], [0, y - 0.004, 0, rx + 0.007, rz + 0.007], [0, y + 0.022, 0, rx + 0.006, rz + 0.006], [0, y + 0.028, 0, rx - 0.006, rz - 0.006]], { sides: 24, sub: 1, fold: folded }).g, color: hem });
  if (ruffle) parts.push({ g: k.cloth([[0, y - 0.035, 0, rx - 0.03, rz - 0.03], [0, y - 0.033, 0, rx + 0.022, rz + 0.022], [0, y + 0.03, 0, rx + 0.009, rz + 0.009]], { sides: 30, sub: 1, fold: (t, a, sides) => 1 + 0.05 * clamp01(1.6 - t) * cos(a * sides / 2 + 0.01) }).g, color: ruffle });
  return { on: 'body', pivot: [0, 0.43, 0], parts };
}
const GOWN = [[0, 0.098, 0, 0.17, 0.16], [0, 0.1, 0, 0.232, 0.224], [0, 0.17, 0, 0.226, 0.217], [0, 0.29, 0, 0.203, 0.192], [0, 0.4, 0, 0.18, 0.167], [0, 0.45, 0, 0.13, 0.12]];
const SHORTER = [[0, 0.148, 0, 0.17, 0.16], [0, 0.15, 0, 0.222, 0.212], [0, 0.21, 0, 0.215, 0.204], [0, 0.3, 0, 0.2, 0.188], [0, 0.4, 0, 0.18, 0.167], [0, 0.45, 0, 0.13, 0.12]];
/** The skirt follows the knees; it hangs straight down when its owner bends over, and lies over the legs of one who sits. */
function sway(skirt, s) {
  const wide = s.run * 0.12 + s.move * 0.05 + s.crouch * 0.12 + s.air * 0.12 + (s.launched + s.taunt) * 0.1;
  skirt.scale.set(1 + wide * 0.7, 1 + 0.05 * s.air - 0.26 * s.crouch, 1 + wide + 0.1 * s.move * abs(s.legs));
  skirt.rot.x = 0.1 * s.run + 0.05 * s.move + 0.12 * s.crouch - 0.1 * s.air + 0.05 * s.legs * s.move + 0.08 * s.run * sin(s.phase * TAU * 2);
  skirt.rot.z = -0.07 * s.legs * s.move + 0.12 * s.taunt * s.hips; skirt.rot.y = -0.12 * s.legs * s.move;
  if (s.squat) { skirt.rot.x += 0.55 * s.squat; skirt.scale.x += 0.16 * s.squat; skirt.scale.z += 0.22 * s.squat; skirt.scale.y -= 0.27 * s.squat; }
  if (s.sit) {                                              // flat over the legs, down to the slippers; on the way there it has to give the feet room
    const room = 4 * s.sit * (1 - s.sit);
    skirt.rot.x = mix(skirt.rot.x, 1.26, s.sit); skirt.pos.y = -0.055 * s.sit;
    skirt.scale.set(mix(skirt.scale.x, 1.04, s.sit), mix(skirt.scale.y, 0.82, s.sit), mix(skirt.scale.z, 0.47, s.sit) + 0.35 * room);
  }
}

// ---- habits --------------------------------------------------------------------------------------------------------------

/** Each: k = 0 .. 1 through it, w = its weight. */
const HABITS = {
  yawn(p, s) {
    const { joke: k, jw: w, t } = s, up = w * pulse(k, 0.08, 0.34, 0.66, 0.82), gape = w * pulse(k, 0.12, 0.3, 0.62, 0.74), shiver = w * pulse(k, 0.74, 0.78, 0.86, 0.92);
    for (const i of [0, 1]) p.reach(i, up, 0.3 + (i ? 0.06 : 0), 0.98 + (i ? 0.02 : 0.08) + 0.012 * sin(t * 26), 0.06);
    p.squash *= 1 + 0.09 * up; p.lean += 0.12 * up; p.headX += 0.28 * up; p.headZ += 0.14 * up; p.shut = max(p.shut, gape); p.yell = max(p.yell, 1.15 * gape); p.brow += 0.8 * gape; p.headY += 0.12 * shiver * sin(t * 40);
  },
  rub(p, s) {
    const { joke: k, jw: w, t } = s, on = w * pulse(k, 0.06, 0.18, 0.7, 0.8), after = w * pulse(k, 0.82, 0.86, 0.95, 1);
    p.reach(1, on, 0.115 + 0.014 * cos(t * 13), 0.875 + 0.014 * sin(t * 13), -0.275); p.reach(0, on, 0.115 + 0.014 * cos(t * 13 + 1), 0.875 + 0.014 * sin(t * 13 + 1), -0.275);
    p.shut = max(p.shut, on); p.headX -= 0.14 * on; p.headZ += 0.05 * on * sin(t * 6.5); p.wide += 0.1 * after; p.brow += 0.6 * after;
  },
  nod(p, s) {
    const { joke: k, jw: w, t } = s, drowsy = w * smooth(0.02, 0.6, k) * (1 - smooth(0.66, 0.69, k)), start = w * pulse(k, 0.67, 0.7, 0.86, 0.96);
    p.shut = max(p.shut, min(1, drowsy * 1.35)); p.headX -= 0.5 * drowsy * (0.8 + 0.2 * sin(t * 2.4)); p.headZ += 0.22 * drowsy; p.lean -= 0.16 * drowsy; p.at.x += 0.02 * drowsy * sin(t * 1.7);
    p.rigY += 0.11 * w * pulse(k, 0.67, 0.71, 0.72, 0.78); p.wide += 0.18 * start; p.pupil -= 0.4 * start; p.brow += 1.1 * start; p.yell = max(p.yell, 0.6 * start, 0.22 * drowsy); p.look.x += 0.6 * start * sin(k * 60); p.headY += 0.45 * start * sin(k * 60);
    for (const i of [0, 1]) p.reach(i, start, 0.24, 0.66, -0.2);
  },
  hug(p, s) {
    const { joke: k, jw: w, t } = s, on = w * pulse(k, 0.08, 0.2, 0.84, 0.96), rock = sin(t * 3.1);
    p.reach(0, on, 0.02, 0.56, -0.235); p.reach(1, on, 0.05, 0.5, -0.24); p.shut = max(p.shut, on * 0.96); p.headX -= 0.16 * on; p.headZ -= (0.2 + 0.08 * rock) * on; p.roll += 0.06 * rock * on; p.grin += on; p.toy = on;
  },
  wave(p, s) {
    const { joke: k, jw: w, t } = s, on = w * pulse(k, 0.04, 0.16, 0.82, 0.96), beat = sin(t * 13);
    p.reach(1, on, 0.33 + 0.075 * beat, 0.95 - 0.02 * abs(beat), -0.05); p.headZ -= 0.13 * on; p.roll -= 0.05 * on * beat; p.yell = max(p.yell, 0.62 * on); p.grin += on; p.brow += 0.4 * on; p.rigY += 0.05 * on * max(0, sin(t * 6.5));
  },
};
export const wave = [2.4, HABITS.wave];
const habits = (...names) => names.map(n => [{ yawn: 3.4, rub: 3, nod: 4.2, hug: 3.4 }[n], HABITS[n]]);

/** What all kids do on top of the common pose. */
function kidAct(p, s, own) {
  const [tail, tip, brow] = p.x, { taunt, t } = s, hang = p.hang;
  // cap: lift turns it up around the axis across its own direction, swing turns it around the head
  const bend = (x, lift, swing) => { x.rot.x = -lift * cos(hang * BACK); x.rot.z = -lift * sin(hang * BACK); x.rot.y = swing; };
  bend(tail, s.cap[0].lift, s.cap[0].swing); bend(tip, s.cap[1].lift, s.cap[1].swing * 0.8);
  // na-na-na-na-na, with both hands at the ears
  const tease = taunt * smooth(0.7, 0.76, s.tt);
  for (const i of [0, 1]) p.reach(i, tease, 0.37, 0.92 + 0.03 * sin(t * 24 + i * 2), -0.03);
  p.lean -= 0.18 * tease; p.headZ += 0.2 * tease * sin(t * 14); p.yell = max(p.yell, 0.9 * tease);
  p.brow += 1.25 * max(s.run, 0.8 * s.air, s.launched) + 0.5 * s.stun + 0.5 * s.board;
  own?.(p, s);
  brow.scale.y = 1 + 0.75 * min(1, p.brow) - 0.4 * p.grin; brow.pos.y = 0.007 * p.brow - 0.02 * p.shut * (1 - min(1, p.brow)) + 0.004 * p.grin;
}

// ---- putting one together ------------------------------------------------------------------------------------------------

/** wear(k, look) gives { body, limbs, limb, foot, thing, act }, hair(k, head, colour) parts of the head. */
function kid(k, look) {
  const head = headOf(k), { skin, hairColor, cap, main, cuff, prints } = look, hat = nightcap(k, { main, cuff, prints, ...cap }), worn = look.wear(k, look);
  return {
    hip: 0.3, shoulder: [0.136, 0.588], arm: ARM, limb: worn.limb ?? PYJAMAS, limbs: worn.limbs, main, duck: 0.055, stride: worn.stride ?? 1, hang: cap.hang, jokes: habits(...look.habits), body: worn.body,
    head: { pivot: NECK, parts: [...face(k, head, look), ...look.hair(k, head, hairColor)] }, bedHead: bedHead(k, hairColor), cap: hat.crown, stern: sternBrows(k, head, look.browColor ?? hairColor, look.brow),
    eyes: { ...EYE, iris: look.iris, lid: blend(k, shade(k, skin, 0.82), '#c8505a', 0.14 * new k.THREE.Color(skin).getHSL({}).l), open: look.open ?? 0.86 },
    mouth: { at: [0, 0.803, -0.2065], w: 0.066, h: 0.05, pitch: -0.5, ...look.mouth, parts: k.mouth(0.2, { gap: look.gap }) },
    x: [...hat.tails, brows(k, head, look.browColor ?? hairColor, look.brow), worn.thing ?? { on: 'body', pivot: [0, 0, 0], parts: [] }],
    hand: mitten(k, skin), foot: worn.foot,
    act: (p, s) => kidAct(p, s, worn.act),
  };
}

/** A cuddly toy dangling from the left hand; hugged with p.toy. */
const dangle = (p, s) => { const x = p.x[3]; x.scale.setScalar(max(1e-4, 1 - s.board * 1.6)); x.rot.x = 0.5 * s.run + 0.12 * sin(s.t * 2) * s.calm + 0.35 * s.move * s.legs - max(1.4 * p.toy, 1.75 * s.sit) + 0.3 * s.crouch; x.rot.z = 0.2 * s.taunt * s.hips; };
function teddy(k, fur, pale, ribbon) {
  const b = (x, y, z, r, color, scale = [1, 1, 1]) => ({ g: k.ball(7, 5), scale: scale.map(v => v * r), at: [x, y, z], color });
  return { on: 'hand', pivot: [0, -0.03, 0], parts: [
    b(0, -0.135, -0.01, 0.05, fur, [1, 1.1, 0.9]), b(0, -0.055, -0.012, 0.047, fur), b(0, -0.065, -0.052, 0.022, pale, [1.1, 0.8, 0.7]), b(0, -0.14, -0.046, 0.032, pale, [1, 1.1, 0.5]),
    ...pair(s => [{ g: k.ball(6, 4), scale: 0.019, at: [s * 0.036, -0.018, -0.008], color: fur }, { g: k.ball(6, 4), scale: [0.02, 0.036, 0.02], at: [s * 0.054, -0.115, -0.02], rot: [0.3, 0, s * 0.8], color: fur }, { g: k.ball(6, 4), scale: [0.023, 0.036, 0.024], at: [s * 0.03, -0.19, -0.02], rot: [0.5, 0, s * 0.3], color: fur }, { g: k.ball(5, 3), scale: [0.006, 0.008, 0.005], at: [s * 0.018, -0.045, -0.054], color: INK, gloss: 0.8 }]),
    { g: k.ball(5, 3), scale: [0.009, 0.007, 0.006], at: [0, -0.058, -0.067], color: INK, gloss: 0.8 }, { g: k.torus(0.038, 0.01, 4, 9), rot: [BACK, 0, 0], at: [0, -0.098, -0.01], color: ribbon },
  ] };
}

const pyjamas = ({ trim, dots, toy, foot }) => (k, { main, prints }) => {
  const shirt = k.cloth(SHIRT, { sides: 22, sub: 1 });
  return {
    body: [
      { g: shirt.g, color: main }, { g: k.ball(14, 6), scale: [0.168, 0.095, 0.155], at: [0, 0.255, 0], color: main }, piping(k, [0, 0.246, 0, 0.196, 0.183], trim), placket(k, shirt, trim, 1.4, 5.3, 0.085),
      buttons(k, shirt, [1.9, 2.7, 3.35, 4.05], dots), collar(k, shirt, trim), k.print(shirt, scatter(prints, [[2.0, 6, 0.052, 1 / 12], [3.1, 5, 0.05, 0.1]], 0.2)),
    ],
    limbs: [...arms(k, main, trim, prints[0]), ...legs(k, main, trim, prints[0])], foot: foot(k), thing: toy?.(k), act: toy && dangle,
  };
};
const sleepsuit = ({ belly, zip, more = () => [], thing, act, sole }) => (k, { main, prints }) => {
  const suit = k.cloth(SUIT, { sides: 22, sub: 1 }), bootie = () => [{ g: k.pillow(0.8, 10, 6), scale: [0.06, 0.046, 0.094], at: [0, 0.0, -0.028], color: main }, { g: k.pillow(0.8, 14, 4, 0.5), scale: [0.06, 0.011, 0.095], at: [0, -0.036, -0.028], color: sole }];
  return {
    body: [
      { g: suit.g, color: main }, ...(belly ? [{ g: k.pelt(suit, [FRONT - 0.72, FRONT + 0.72], q => 1.7 + 0.9 * (2 * q - 1) ** 4 + 0.5 * (2 * q - 1) ** 2, q => 4.5 - 0.8 * (2 * q - 1) ** 4 - 0.45 * (2 * q - 1) ** 2, (q, h) => (phone(k) ? 0.009 : 0.005) + 0.013 * min(1, 6 * min(q, 1 - q, h, 1 - h)), 12, 6), color: belly }] : []),
      ...(zip ? [placket(k, suit, zip, 1.5, 5.4, 0.035, 0.01), { g: k.ball(6, 4), scale: [0.011, 0.02, 0.007], at: spot(suit, 4.45, FRONT, 0.012), color: '#ffffff', gloss: 0.6 }] : []),
      k.print(suit, scatter(prints, [[2.05, 6, 0.052, 1 / 12], [3.15, 5, 0.05, 0.1]], belly ? 0.95 : 0.24)), piping(k, [0, 0.668, 0, 0.096, 0.088], sole, 0.02), ...more(k, suit),
    ],
    limb: [0.056, 0.05, 0.073, 0.062], limbs: [...arms(k, main, sole, prints[0], PYJAMAS, 1.12), tube(k, { main, r: 0.073, l: LEG, prints: [[prints[0], 2.4, BACK]], size: 0.04 }), tube(k, { main, r: 0.062, l: LEG, end: true, flare: 0.98, closed: true })],
    foot: bootie, thing: thing?.(k), act,
  };
};
const gown = ({ trim, leg, rings = GOWN, ruffle, hem, sash, more = () => [], foot, flare = 1.5, neck }) => (k, { main, prints }) => {
  const top = k.cloth(BODICE, { sides: 24, sub: 1 }), low = rings[1][1];
  return {
    body: [{ g: top.g, color: main }, { g: k.ball(12, 5), scale: [0.15, 0.09, 0.14], at: [0, 0.27, 0], tint: (x, y, z) => (z > -0.03 ? main : leg) }, k.print(top, scatter(prints, [[2.25, 5, 0.046, 0.1]], neck ? 0.3 : 0.1)), ...(neck ? neck(k, top) : [collar(k, top, trim, 3.85, 0.05, 0.014)]), ...more(k, top)],
    limb: [0.056, 0.05, 0.062, 0.05], limbs: [...arms(k, main, trim, prints[0], PYJAMAS, flare), ...legs(k, leg, trim, null, [0, 0, 0.062, 0.05])], foot: foot(k),
    thing: skirt(k, { main, hem, sash, ruffle, prints, rings, rows: low < 0.12 ? [[2.2, 6, 0.055, 1 / 12], [3.22, 5, 0.047, 0.0]] : [[2.12, 6, 0.05, 1 / 12], [3.25, 5, 0.044, 0.0]] }), act: (p, s) => sway(p.x[3], s), stride: 0.3,
  };
};
/** Pyjamas in another colour under an open gown with a belt. */
const dressing = ({ under, trim, belt, foot, stripes }) => (k, { main, prints }) => {
  const shirt = k.cloth([[0, 0.238, 0, 0.12, 0.11], [0, 0.24, 0, 0.168, 0.155], [0, 0.32, 0, 0.17, 0.157], [0, 0.43, -0.002, 0.17, 0.156], ...TOP.map(r => [r[0], r[1], r[2], r[3] - 0.006, r[4] - 0.006])], { sides: 16, sub: 1 });
  const gap = t => mix(0.16, 0.5, smooth(0.6, 4, t)), robe = k.cloth([[0, 0.325, 0, 0.178, 0.166], [0, 0.405, -0.002, 0.187, 0.174], [0, 0.48, -0.002, 0.185, 0.171], [0, 0.555, 0.002, 0.166, 0.15], [0, 0.625, 0.004, 0.146, 0.13], [0, 0.685, 0.006, 0.09, 0.084]], { sides: 20, sub: 1, arc: t => [FRONT + gap(t), FRONT + TAU - gap(t)] });
  const open = t => mix(0.34, 0.16, t / 4), low = k.cloth([[0, 0.12, 0, 0.226, 0.218], [0, 0.19, 0, 0.222, 0.212], [0, 0.27, 0, 0.213, 0.202], [0, 0.37, 0, 0.199, 0.187], [0, 0.42, 0, 0.17, 0.158]], { sides: 20, sub: 1, lining: true, arc: t => [FRONT + open(t), FRONT + TAU - open(t)] });
  const edge = (on, side, ts, f, lift) => ts.map(t => spot(on, t, FRONT + side * f(t), lift));
  return {
    body: [
      { g: shirt.g, color: under }, { g: k.ball(8, 4), scale: [0.16, 0.095, 0.148], at: [0, 0.255, 0], tint: (x, y, z) => (z > -0.03 ? main : under) }, ...[3.35, 4.1, 5.0].map(t => ({ g: k.pelt(shirt, [FRONT - 0.62, FRONT + 0.62], () => t, () => t + 0.26, () => 0.003, 6, 2), color: stripes })), buttons(k, shirt, [3.8, 4.75], belt, 0.018), { g: robe.g, color: main },
      ...pair(side => ({ g: k.sweep(edge(robe, side, [0.8, 1.5, 2.4, 3.4, 4.2, 4.8], gap, 0.004), t => 0.02 + 0.016 * sin(PI * t), { steps: 7, sides: 4, flat: 0.5, up: [-side, 0, 0.4] }), color: trim })), { g: k.torus(0.105, 0.024, 4, 12, PI * 1.15), rot: [BACK, 0, -0.24], at: [0, 0.655, 0.012], color: trim },
      k.print(robe, scatter(prints, [[1.9, 5, 0.048, 0]], 0.75)),
    ],
    limb: [0.06, 0.055, 0.066, 0.056], limbs: [...arms(k, main, trim, prints[0], [0.06, 0.055], 1.4), ...legs(k, under, stripes, null, [0, 0, 0.066, 0.056])], foot: foot(k),
    thing: { on: 'body', pivot: [0, 0.4, 0], parts: [
      { g: low.g, color: main }, ...pair(side => ({ g: k.sweep(edge(low, side, [0, 1.3, 2.6, 4], open, 0.002), 0.015, { steps: 5, sides: 4, flat: 0.6, up: [-side, 0, 0.4] }), color: trim })), k.print(low, scatter(prints, [[0.95, 6, 0.054, 1 / 12], [2.6, 5, 0.047, 0]], 0.5)),
      piping(k, [0, 0.395, -0.001, 0.192, 0.18], belt, 0.0165), { g: k.ball(6, 4), scale: [0.03, 0.022, 0.018], at: [0.02, 0.392, -0.198], color: belt },
      ...[[-0.02, 0.18], [0.06, 0.23]].map(([x, y]) => ({ g: k.sweep([[0.02, 0.392, -0.203], [x * 0.6 + 0.01, 0.34, -0.216], [x, y + 0.04, -0.226], [x * 1.1, y, -0.226]], t => 0.012 + 0.007 * smooth(0.8, 1, t), { steps: 5, sides: 4, up: [0, 0, 1], flat: 0.7 }), color: belt })),
    ] }, act: (p, s) => sway(p.x[3], s), stride: 0.4,
  };
};

// ================================================================================================================================

const LOOKS = [
  { // 0 Razzetto Pisolino: rockets, short dark hair, never without his bear
    skin: '#c98652', hairColor: '#2a1712', iris: '#8a4a1c', main: '#f5402c', cuff: '#2f6bff', prints: ['rocket'], habits: ['hug', 'yawn', 'rub'], gap: true, mouth: { w: 0.076, h: 0.05 }, cap: { hang: 0.95, long: 1 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.86 + 0.5 * (2 * q - 1) ** 2 + 0.05 * cos(q * TAU * 4), 0.028, 1.04, 22), fringe(k, h, c, 1.2, q => 0.38 + zig(q, 6.5, 0.13) + 0.02 * (2 * q - 1) ** 2), ...sidelocks(k, h, c)],
    wear: pyjamas({ trim: '#fff3d6', dots: '#2f6bff', toy: k => teddy(k, '#b9783f', '#f3d3a0', '#2f6bff'), foot: k => slipper(k, '#2f6bff', '#fff3d6', pompom(k, '#fff3d6')) }),
  },
  { // 1 Bananino Dormiglino: bananas, ginger curls, freckles, footed all-in-one, and his blanket
    skin: '#ffd9b5', hairColor: '#e8622a', browColor: '#c24c1a', ears: false, iris: '#2f9e6a', freckles: true, main: '#ffc916', cuff: '#ffffff', prints: ['banana'], habits: ['yawn', 'nod', 'rub'], mouth: { w: 0.064, h: 0.062 }, cap: { hang: 0.7, long: 1.15 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.62 + 0.45 * (2 * q - 1) ** 2, 0.034), ...[-3, -2, -1, 0, 1, 2, 3].map(i => curl(k, c, spot(h, -0.62 + 0.05 * abs(i), BACK + i * 0.44, 0.004), 0.07 - 0.004 * (i % 2 ? 1 : 0))), ...[[-0.66, 0.42], [-0.22, 0.45], [0.24, 0.42], [0.68, 0.44]].map(([a, t], i) => curl(k, c, spot(h, t, FRONT + a, 0.004), 0.054 - 0.005 * (i % 2))),
      ...pair(s => [[1.08, 0.24, 0.058], [1.5, -0.03, 0.066]].map(([a, t, r]) => curl(k, c, spot(h, t, FRONT + s * a, 0.004), r)))],
    wear: sleepsuit({ zip: '#ffffff', sole: '#ffffff', act: dangle, thing: k => ({ on: 'hand', pivot: [0, -0.03, 0], parts: [{ g: k.cloth([[0, 0.0, 0, 0.014], [0, -0.05, 0, 0.034, 0.02], [0.01, -0.14, 0.02, 0.06, 0.026], [0.015, -0.225, 0.045, 0.085, 0.03], [0.015, -0.24, 0.05, 0.03, 0.01]], { sides: 14, sub: 1, fold: (t, a) => 1 + 0.16 * cos(a * 5) }).g, color: (x, y) => (y < -0.17 ? '#ffffff' : '#ff8fb8') }] }) }),
  },
  { // 2 Dinosaurino Russatello: dinosaurs, two puffs of hair, a suit with spikes and a tail
    skin: '#84502f', hairColor: '#1d1016', iris: '#6b3a18', blush: '#a8483c', glow: 0.35, mouth: { w: 0.08, h: 0.064 }, main: '#2ec274', cuff: '#eaffd9', prints: ['dino'], habits: ['nod', 'yawn', 'rub'], cap: { hang: 0.8, long: 1 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.8 + 0.7 * (2 * q - 1) ** 2, 0.026), ...pair(s => [puff(k, c, [s * 0.297, 0.962, 0.085], 0.083), { g: k.torus(0.05, 0.017, 5, 12), at: [s * 0.238, 0.935, 0.068], rot: [0, BACK, s * 0.35], color: '#ffd23a' }]), ...sidelocks(k, h, c, 0.1, 0.3)],
    wear: sleepsuit({
      belly: '#c9f7b8', sole: '#ffd23a', act: (p, s) => { const x = p.x[3]; x.rot.y = 0.3 * sin(s.t * 2.2) * s.calm + 0.55 * s.move * s.legs + 0.5 * s.taunt * s.hips; x.rot.x = -0.25 * s.run - 0.35 * s.air + 0.35 * s.crouch - 0.62 * s.sit; x.rot.x += (1.15 - x.rot.x) * s.lie; },
      more: (k, on) => [1.9, 2.6, 3.3, 4.0, 5.0].map((t, i) => ({ g: k.rod(0.12, 1, 1, 4), scale: [0.02, 0.085 - 0.01 * abs(i - 1.5), 0.045 - 0.004 * abs(i - 1.5)], at: spot(on, t, BACK, 0.02), rot: [1.15, 0, 0], color: '#ffd23a' })),
      thing: k => ({ on: 'body', pivot: [0, 0.28, 0.15], parts: [{ g: k.sweep([[0, 0.31, 0.1], [0, 0.25, 0.2], [0, 0.195, 0.28], [0, 0.2, 0.37], [0, 0.25, 0.42]], t => 0.095 * (1 - t) ** 0.8 + 0.012, { steps: 7, sides: 9, up: [1, 0, 0] }), color: '#2ec274' }, ...[[0.315, 0.225, 0.04], [0.25, 0.32, 0.033]].map(([y, z, r]) => ({ g: k.rod(0.12, 1, 1, 4), scale: [0.016, r * 1.8, r], at: [0, y + 0.01, z], rot: [0.5, 0, 0], color: '#ffd23a' }))] }),
    }),
  },
  { // 3 Stellino Sognatello: stars and moons, round glasses, straight dark hair, gown down to the ankles
    skin: '#f3c08f', hairColor: '#241a2e', ears: false, iris: '#3b7de0', glasses: '#ffd23a', main: '#2f86ff', cuff: '#ffffff', prints: ['star', 'moon'], habits: ['rub', 'nod', 'yawn'], mouth: { w: 0.05, h: 0.036 }, cap: { hang: 0.7, long: 1.35 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.95 + 0.4 * abs(2 * q - 1), 0.03, 1.36, 21, 6), fringe(k, h, c, 1.25, q => 0.36 - 0.28 * (2 * q - 1) ** 6)],
    wear: gown({ trim: '#ffffff', leg: '#1f5fcc', hem: '#ffffff', sash: '#ffe11a', foot: k => slipper(k, '#ffe11a', '#ffffff', pompom(k, '#ffffff')) }),
  },
  { // 4 Fantasmino Pisolino: ghosts, a black bob, easily frightened, nightshirt with buttons
    skin: '#ffe3cc', hairColor: '#1b1430', ears: false, iris: '#7a4fd0', main: '#9f58f5', cuff: '#efe0ff', prints: ['ghost'], habits: ['nod', 'rub', 'yawn'], open: 0.98, mouth: { w: 0.034, h: 0.056 }, cap: { hang: 0.85, long: 1.1 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.62 - 0.1 * abs(2 * q - 1), 0.036, 1.36, 21, 6), fringe(k, h, c, 1.25, q => 0.38 - 0.26 * (2 * q - 1) ** 4, 0.018, 14)],
    wear: gown({ trim: '#efe0ff', leg: '#6a34bd', rings: SHORTER, hem: '#efe0ff', flare: 1.35, neck: (k, on) => [collar(k, on, '#efe0ff', 3.95), placket(k, on, '#efe0ff', 1.2, 4.3, 0.09), buttons(k, on, [1.7, 2.45, 3.2], '#5b2bb0')], foot: k => slipper(k, '#ffffff', '#5b2bb0', () => pair(s => ({ g: k.ball(6, 4), scale: [0.008, 0.011, 0.006], at: [s * 0.019, 0.022, -0.108], color: INK }))) }),
  },
  { // 5 Cuoricino Dormiglino: hearts, braids with bows, a gown with frills
    skin: '#e0a06c', hairColor: '#6b3318', iris: '#9a5a20', blush: '#ff4f78', main: '#ff74b6', cuff: '#ffffff', prints: ['heart'], habits: ['yawn', 'rub', 'nod'], cap: { hang: 0.75, long: 1 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.82 + 0.85 * (2 * q - 1) ** 2, 0.026), fringe(k, h, c, 1.25, q => 0.4 + 0.16 * abs(2 * q - 0.7) ** 1.5), ...pair(s => [
      { g: k.sweep([[s * 0.225, 0.94, 0.07], [s * 0.292, 0.86, 0.045], [s * 0.3, 0.75, 0.0], [s * 0.285, 0.655, -0.03]], t => 0.038 * (1 - 0.3 * t) * (0.7 + 0.42 * abs(sin(t * PI * 4.5))), { steps: 14, sides: 6, up: [0, 0, 1] }), tint: (x, y) => blend(k, shade(k, c, 0.75), blend(k, c, '#ffb27a', 0.22), abs(sin((y - 0.655) / 0.285 * PI * 4.5))), gloss: 0 },
      { g: k.ball(6, 5), scale: [0.03, 0.032, 0.03], at: [s * 0.282, 0.615, -0.036], color: c, gloss: 0 }, ...pair(e => ({ g: k.ball(6, 4), scale: [0.03, 0.021, 0.013], at: [s * 0.29 + e * 0.027, 0.652, -0.062], rot: [0, 0, e * 0.5], color: '#e01460' })), { g: k.ball(5, 4), scale: 0.013, at: [s * 0.29, 0.652, -0.068], color: '#ffffff' }])],
    wear: gown({ trim: '#ffffff', leg: '#d9447f', ruffle: '#ffffff', sash: '#e01460', foot: k => slipper(k, '#e01460', '#ffffff', pompom(k, '#ffffff')), neck: (k, on) => [{ g: k.cloth([[0, 0.592, 0, 0.16, 0.142], [0, 0.594, 0, 0.176, 0.156], [0, 0.63, 0, 0.15, 0.132], [0, 0.675, 0, 0.1, 0.095]], { sides: 28, sub: 1, fold: (t, a, n) => 1 + 0.06 * clamp01(1.6 - t) * cos(a * n / 2 + 0.01) }).g, color: '#ffffff' }] }),
  },
  { // 6 Biscottino Pisolino: cookies, a dressing gown, always half asleep
    skin: '#9c5f38', hairColor: '#2c1712', iris: '#5e3416', blush: '#c85444', glow: 0.45, mouth: { w: 0.046, h: 0.034 }, main: '#fbe6b8', cuff: '#ff9558', prints: ['cookie'], habits: ['nod', 'yawn', 'nod'], open: 0.42, cap: { hang: 0.72, long: 1.25 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.82 + 0.5 * (2 * q - 1) ** 2, 0.03), fringe(k, h, c, 1.25, q => 0.3 + 0.32 * q ** 1.3 + zig(q, 5, 0.05), 0.022), ...sidelocks(k, h, c)],
    wear: dressing({ under: '#7ec8f2', trim: '#c67a34', belt: '#8a4a1c', stripes: '#fbe6b8', foot: k => slipper(k, '#c67a34', '#fbe6b8', () => [[-0.02, -0.06], [0.022, -0.085], [0.0, -0.035]].map(([x, z]) => ({ g: k.ball(5, 3), scale: [0.01, 0.007, 0.01], at: [x, 0.037 + (z + 0.05) * 0.2, z], color: '#4a2413' }))) }),
  },
  { // 7 Ranocchino Russatello: frogs, a blond pudding-basin cut, the widest grin, frogs on his feet too
    skin: '#ffcda0', hairColor: '#e8b030', ears: false, browColor: '#c98f1c', iris: '#3f9a3c', main: '#86dc34', cuff: '#fbffe0', prints: ['frog'], habits: ['rub', 'hug', 'yawn'], mouth: { w: 0.094, h: 0.05 }, cap: { hang: 1, long: 0.9 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.74 + 0.3 * (2 * q - 1) ** 2, 0.036, 1.34, 21, 5), fringe(k, h, c, 1.25, q => 0.37 - 0.24 * (2 * q - 1) ** 2, 0.024, 14)],
    wear: pyjamas({ trim: '#0f7a36', dots: '#fbffe0', foot: k => slipper(k, '#2fa84a', '#fbffe0', () => pair(s => [{ g: k.ball(7, 5), scale: 0.02, at: [s * 0.026, 0.037, -0.072], color: '#ffffff', gloss: 0.6 }, { g: k.ball(5, 4), scale: 0.01, at: [s * 0.026, 0.044, -0.086], color: INK }])), toy: k => ({
      on: 'hand', pivot: [0, -0.03, 0], parts: [{ g: k.ball(10, 7), scale: [0.052, 0.045, 0.045], at: [0, -0.075, -0.01], color: '#2fa84a' }, { g: k.ball(8, 6), scale: [0.044, 0.05, 0.036], at: [0, -0.135, -0.008], color: '#c9f79a' }, ...pair(s => [
        { g: k.ball(6, 5), scale: 0.02, at: [s * 0.028, -0.037, -0.02], color: '#ffffff', gloss: 0.5 }, { g: k.ball(5, 3), scale: 0.009, at: [s * 0.028, -0.035, -0.037], color: INK }, { g: k.sweep([[s * 0.03, -0.11, 0], [s * 0.07, -0.13, -0.01], [s * 0.075, -0.17, -0.02]], 0.012, { steps: 4, sides: 5 }), color: '#2fa84a' }, { g: k.sweep([[s * 0.02, -0.17, 0], [s * 0.04, -0.215, -0.01], [s * 0.045, -0.25, -0.035]], 0.014, { steps: 4, sides: 5 }), color: '#2fa84a' }])],
    }) }),
  },
  { // 8 Volpino Dormiglino: foxes, wild red-brown hair, a dressing gown, up to something
    skin: '#f6bd8c', hairColor: '#a33a16', iris: '#c07a12', main: '#ff851c', cuff: '#ffffff', prints: ['fox'], habits: ['yawn', 'rub', 'nod'], open: 0.6, brow: 1.2, mouth: { w: 0.07, h: 0.04, tilt: 0.16 }, cap: { hang: 0.8, long: 1 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.7 + 0.35 * (2 * q - 1) ** 2, 0.036), ...nape(k, h, c, [[-1.36, -0.2], [-0.92, -0.42], [-0.46, -0.52], [0, -0.58], [0.46, -0.52], [0.92, -0.42], [1.36, -0.2]], 0.068, 0.075), fringe(k, h, c, 1.2, q => 0.33 + zig(q + 0.1, 6, 0.19), 0.026, 18), ...sidelocks(k, h, c)],
    wear: dressing({ under: '#3f8f8a', trim: '#ffffff', belt: '#b8300a', stripes: '#ff851c', foot: k => slipper(k, '#ff851c', '#ffffff', () => [{ g: k.ball(7, 5), scale: [0.03, 0.02, 0.03], at: [0, 0.006, -0.104], color: '#ffffff' }, { g: k.ball(5, 4), scale: 0.01, at: [0, 0.016, -0.133], color: INK }, ...pair(s => ({ g: k.ball(4, 4), scale: [0.016, 0.028, 0.009], at: [s * 0.032, 0.045, -0.045], rot: [-0.3, 0, -s * 0.3], color: '#b8300a' }))]) }),
  },
  { // 9 Nuvolino Sognatello: clouds, short black twists, the yawner, a wide nightshirt
    skin: '#6b3f26', hairColor: '#160d12', iris: '#4a2a14', blush: '#a8483c', glow: 0.35, mouth: { w: 0.056, h: 0.064 }, main: '#2fc9cf', cuff: '#ffffff', prints: ['cloud'], habits: ['yawn', 'rub', 'yawn'], open: 0.7, cap: { hang: 0.75, long: 1.2 },
    hair: (k, h, c) => [mane(k, h, c, q => -0.62 + 0.5 * (2 * q - 1) ** 2, 0.02), fringe(k, h, c, 1.2, q => 0.36 + zig(q, 6, 0.12), 0.022, 13), ...twists(k, h, c)],
    wear: gown({ trim: '#ffffff', leg: '#1c8f98', rings: GOWN, ruffle: '#ffffff', flare: 1.6, neck: (k, on) => [collar(k, on, '#ffffff', 3.9, 0.08, 0.016), buttons(k, on, [1.6, 2.3, 3], '#ffffff', 0.015)], foot: k => slipper(k, '#ffffff', '#1c8f98', pompom(k, '#8ff0f0')) }),
  },
];
/** What portraits and the like may want to know. */
export const MODELS = LOOKS.map(look => k => kid(k, look));
export { EYE_GAIN };
