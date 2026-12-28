// The ten creatures: shape and character of each. Coordinates are metres from the floor, front towards -Z, right hand at +X.
//
// A model = {
//   hip, shoulder: [x, y], arm, limb: [upper arm, forearm, thigh, shin radius], limbColors: [arm, forearm, thigh, shin]
//   deep      how far the front sticks out more than usual (hands and planks move forward by it)
//   body      parts that lean and squash with the torso;  head: { pivot, parts }  parts that turn with the head
//   eyes      { at: [x, y, z], r: [x, y, z], yaw, iris, lid, open }       in the pose of the head
//   mouth     { at, w, h, pitch, parts } or { at, jaw: true, parts }      a jaw opens by turning
//   x         up to four extra movable things: { on: 'body' | 'head', pivot, parts }, or { on, link: true, parts } stretched between two points
//   hand(side), foot(side)   parts around the wrist (fingers along -Y) and around the ankle (sole at -0.045, toes -Z)
//   duck      how much further than others the head goes down when crouching;  crouchLean: how far forward (rad)
//   joke      seconds of the idle joke;  wide: legs further apart, knees out;  main: colour of the ghost's tail
//   act(p, s) bends the common pose p into this creature's own way of moving; s = what is going on (see critters.js)
// }
import { TAU, mix, smooth, clamp01 } from './anim.js';
import { EYE_GAIN, pair } from './critter-kit.js';

const { sin, cos, abs, PI, max, min, hypot, floor } = Math;
/** 0 -> 1 between a and b, back to 0 between c and d. */
const pulse = (v, a, b, c, d) => smooth(a, b, v) * (1 - smooth(c, d, v));
const thrown = t => 4 * t * (1 - t);
const DARK = '#24142e';

// ---- hands and feet used by several ----
const paw = (k, color, size = 0.05) => () => [{ g: k.ball(10, 7), scale: [size, size * 1.1, size], at: [0, -size * 0.4, 0], color }];
const mitten = (k, color) => side => [
  { g: k.ball(10, 7), scale: [0.045, 0.055, 0.05], at: [0, -0.025, 0], color }, { g: k.ball(7, 5), scale: [0.017, 0.032, 0.02], at: [-side * 0.036, -0.018, -0.026], rot: [0.5, 0, -side * 0.6], color },
];
const shoe = (k, color, sole, w = 1) => () => [
  { g: k.pillow(0.7, 12, 7), scale: [0.056 * w, 0.04, 0.09], at: [0, -0.002, -0.028], color }, { g: k.pillow(0.45, 12, 5), scale: [0.062 * w, 0.013, 0.098], at: [0, -0.032, -0.029], color: sole },
];
const webbed = (k, color, size = 1) => () => [
  { g: k.ball(8, 6), scale: [0.034, 0.034, 0.036], at: [0, -0.008, 0.006], color },
  { g: k.ball(10, 5), scale: [0.05 * size, 0.018, 0.06 * size], at: [0, -0.027, -0.03 * size], color },
  ...[-1, 0, 1].map(i => ({ g: k.ball(8, 5), scale: [0.023 * size, 0.019, 0.055 * size], at: [i * 0.038 * size, -0.026, (-0.075 + abs(i) * 0.012) * size], rot: [0, -i * 0.42, 0], color })),
];
const blush = (k, x, y, z, color = '#ff7f9c', yaw = 0.7) => pair(side => ({ g: k.ball(10, 5), scale: [0.036, 0.022, 0.012], at: [side * x, y, z], rot: [0.1, -side * yaw, 0], color, gloss: 0.4 }));
/** A painted reflection: the white streak every shiny thing in this house has. */
const streak = (k, points, r = 0.011) => ({ g: k.sweep(points, t => r * (0.25 + 0.75 * sin(PI * min(1, t + 0.05)) ** 0.6), { sides: 5, steps: 7, flat: 0.5, up: [0, 0, 1] }), color: '#ffffff', gain: 1.25, gloss: 0 });

// ================================================================================================

/** 0 Granchino Telefonino: he runs sideways, of course, and nobody ever answers his calls. */
function telephoneCrab(k) {
  const red = '#ff4b33', deep = '#c81f1c', dark = '#4d0a18', cream = '#fff0d2';
  const slope = z => v => { v.z += (v.y - 0.57) * 0.34; v.x *= 1 - (v.y - 0.57) * 0.45; };
  const front = y => 0.02 - 0.163 + (y - 0.57) * 0.34, tilt = -0.33;
  const body = [
    { g: k.warp(k.pillow(0.36, 24, 14).scale(0.235, 0.25, 0.165).translate(0, 0.57, 0.02), slope()), color: (x, y) => (y < 0.36 ? deep : red) },
    { g: k.pillow(0.3, 16, 6), scale: [0.158, 0.135, 0.018], at: [0, 0.525, front(0.525) - 0.002], rot: [-tilt, 0, 0], color: dark },
    // cradle for the receiver
    ...pair(side => ({ g: k.pillow(0.5, 10, 6), scale: [0.036, 0.045, 0.07], at: [side * 0.085, 0.815, 0.1], color: deep })),
    ...blush(k, 0.165, 0.685, front(0.685) + 0.012, '#ff9a86', 0.35),
  ];
  for (let row = 0; row < 4; row++) for (let col = 0; col < 3; col++) {
    const y = 0.625 - row * 0.066, special = row === 3 && col !== 1;
    body.push({ g: k.pillow(0.45, 8, 5), scale: [0.036, 0.024, 0.016], at: [(col - 1) * 0.094, y, front(y) - 0.022], rot: [-tilt, 0, 0], color: special ? (col ? '#35d6c8' : '#ffd23a') : cream });
  }
  const legs = side => [0, 1, 2].map(i => ({
    g: k.sweep([[side * 0.2, 0.42 - i * 0.02, 0.02 + i * 0.045], [side * 0.29, 0.53 - i * 0.055, 0.01 + i * 0.08], [side * 0.36, 0.43 - i * 0.045, 0.01 + i * 0.1], [side * 0.41, 0.28 - i * 0.03, 0.01 + i * 0.12]], t => 0.03 * (1 - 0.8 * t), { steps: 6, sides: 5 }), color: i % 2 ? red : deep, gloss: 0.5,
  }));
  const claw = side => [
    { g: k.ball(12, 8), scale: [0.066, 0.075, 0.05], at: [0, -0.045, 0], color: red },
    { g: k.sweep([[side * 0.02, -0.08, 0], [side * 0.066, -0.13, 0], [side * 0.05, -0.19, 0], [side * 0.004, -0.212, 0]], t => 0.036 * (1 - t) ** 0.7 + 0.004, { steps: 6, sides: 7 }), color: red },
    { g: k.sweep([[-side * 0.03, -0.08, 0], [-side * 0.06, -0.12, 0], [-side * 0.052, -0.158, 0], [-side * 0.022, -0.178, 0]], t => 0.025 * (1 - t) ** 0.7 + 0.004, { steps: 5, sides: 7 }), color: deep },
  ];
  return {
    hip: 0.33, shoulder: [0.2, 0.62], arm: 0.13, limb: [0.038, 0.036, 0.046, 0.042], limbColors: [red, deep, red, deep], deep: 0.02, joke: 3.4, duck: 0.02, main: red, crouchLean: -0.2,
    body,
    head: {
      pivot: [0, 0.78, 0.02],
      parts: pair(side => [
        { g: k.sweep([[side * 0.06, 0.76, 0], [side * 0.085, 0.9, -0.015], [side * 0.1, 1.03, -0.01]], t => 0.034 - 0.012 * t, { steps: 5, sides: 8, up: [0, 0, 1] }), color: red },
        { g: k.ball(12, 6, 0, TAU, PI * 0.45, PI * 0.55), scale: [0.09, 0.09, 0.086], at: [side * 0.105, 1.09, -0.02], color: red },
      ]),
    },
    eyes: { at: [0.105, 1.095, -0.024], r: [0.084, 0.088, 0.08], yaw: 0.16, iris: '#ff9d2e', lid: red, open: 0.95 },
    mouth: { at: [0, 0.728, front(0.72) - 0.014], w: 0.09, h: 0.06, pitch: -0.3, parts: k.mouth(0.06) },
    x: [
      {                                                                          // the receiver
        on: 'body', pivot: [0, 0.875, 0.1], parts: [
          { g: k.sweep([[-0.19, 0.885, 0.1], [-0.12, 0.925, 0.1], [0, 0.937, 0.1], [0.12, 0.925, 0.1], [0.19, 0.885, 0.1]], t => 0.034 + 0.01 * abs(2 * t - 1), { steps: 9, sides: 8, up: [0, 0, 1] }), color: deep },
          ...pair(side => [
            { g: k.lathe([[0.001, 0.036], [0.055, 0.03], [0.069, 0.0], [0.069, -0.028], [0.056, -0.038], [0.001, -0.038]], 14), at: [side * 0.205, 0.872, 0.1], rot: [0, 0, side * 0.12], color: (x, y) => (y < 0.838 ? dark : deep) },
          ]),
        ],
      },
      { on: 'body', pivot: [-0.19, 0.44, 0.05], parts: legs(-1) }, { on: 'body', pivot: [0.19, 0.44, 0.05], parts: legs(1) },
      { on: 'body', link: true, parts: [{ g: k.sweep(Array.from({ length: 26 }, (_, i) => [cos(i * 1.257) * 0.02, i / 25 * 0.36, sin(i * 1.257) * 0.02]), 0.0075, { steps: 60, sides: 4, up: [0, 0, 1] }).scale(50, 1 / 0.36, 50), color: dark }] },
    ],
    hand: claw, foot: shoe(k, deep, dark),
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, clatter = sin(s.phase * TAU);
      // sideways, looking where he is going, claws up
      p.rigYaw += 1.2 * run; p.headY -= 0.75 * run; p.lean += 0.3 * run; p.roll += 0.12 * run * clatter;
      const [phone, left, right] = p.x, up = jw * pulse(joke, 0.36, 0.48, 0.86, 0.95), ring = jw * (pulse(joke, 0, 0.02, 0.13, 0.15) + pulse(joke, 0.19, 0.21, 0.32, 0.34)), buzz = sin(t * 95);
      for (const i of [0, 1]) p.reach(i, 0.85 * s.calm * (1 - up), 0.35, 0.56 + 0.015 * sin(t * 2.3 + i * 2), -0.12);
      left.rot.z = 0.25 * sin(s.phase * TAU * 2) * s.move + 0.05 * sin(t * 2); right.rot.z = 0.25 * cos(s.phase * TAU * 2) * s.move - 0.05 * sin(t * 2.3);
      phone.pos.y += 0.05 * abs(clatter) * s.move * (0.4 + run) + 0.03 * ring * abs(buzz) + 0.2 * s.launched + 0.07 * taunt * abs(s.hips); phone.rot.z += 0.22 * clatter * run + 0.1 * ring * buzz + 0.35 * taunt * s.hips;
      // Pronto?
      phone.pos.x += 0.215 * up; phone.pos.y += 0.13 * up; phone.pos.z -= 0.08 * up; phone.rot.z += 1.35 * up; phone.rot.y -= 0.2 * up;
      p.reach(1, up, 0.245, 0.62, -0.02); p.headZ -= 0.12 * up; p.look.x += -0.5 * jw * pulse(joke, 0.45, 0.5, 0.66, 0.7) + 0.5 * jw * pulse(joke, 0.7, 0.74, 0.84, 0.86);
      p.look.y += 0.5 * ring; p.yell = max(p.yell, up * (0.35 + 0.35 * sin(t * 17)) * (joke < 0.7 ? 1 : 0)); p.pupil -= 0.4 * jw * pulse(joke, 0.7, 0.73, 0.9, 0.95);
      for (const i of [0, 1]) p.reach(i, taunt, 0.3 + 0.04 * s.hips * (i ? 1 : -1), 0.52 + 0.16 * s.hips * (i ? 1 : -1), -0.12);
      p.x[3].link(0.285, 0.44, 0.12, phone.pivot.x + phone.pos.x + 0.235 * cos(phone.rot.z), phone.pivot.y + phone.pos.y + 0.2 * sin(phone.rot.z) - 0.03, 0.13 + phone.pos.z, 0.025);
    },
  };
}

/** 1 Bananino Pinguino: slips on himself. */
function bananaPenguin(k) {
  const yellow = '#ffcf1f', ridge = '#f0a90a', cream = '#fff3b8', ink = '#26305f', white = '#ffffff', orange = '#ff8a1f';
  const banana = k.lathe([[0.001, 0.2], [0.05, 0.2], [0.066, 0.225], [0.1, 0.27], [0.165, 0.36], [0.205, 0.47], [0.215, 0.58], [0.205, 0.68], [0.19, 0.7], [0.001, 0.69]], 30);
  k.warp(banana, v => { const a = Math.atan2(v.x, v.z), r = 1 + 0.045 * cos(a * 5); v.x *= r; v.z *= r; });
  const flaps = [0, 1, 2, 3, 4].map(i => {                                       // peeled down: the pale inside is on top
    const a = (i + 0.5) / 5 * TAU, P = (r, y) => [sin(a) * r, y, cos(a) * r];
    return { g: k.sweep([P(0.17, 0.66), P(0.25, 0.715), P(0.335, 0.655), P(0.385, 0.53), P(0.4, 0.43)], t => 0.115 * (1 - t ** 2.2) + 0.012, { flat: 0.16, sides: 8, steps: 8 }), color: (x, y, z) => { const r = hypot(x, z), top = r < 0.25 ? 0.705 : 0.715 - 2.6 * (r - 0.25) ** 1.35 * 1.35; return y > top - 0.004 ? cream : yellow; } };
  });
  return {
    hip: 0.3, shoulder: [0.185, 0.74], arm: 0.12, limb: [0.042, 0.04, 0.046, 0.038], limbColors: [ink, ink, yellow, orange], deep: 0.05, joke: 2.6, main: yellow, crouchLean: -0.25,
    body: [
      { g: banana, tint: (x, y, z) => (y < 0.23 ? '#5a3a12' : new k.THREE.Color(yellow).lerp(new k.THREE.Color(ridge), 1.6 * max(0, cos(Math.atan2(x, z) * 5) - 0.3))) },
      { g: k.ball(18, 11), scale: [0.19, 0.19, 0.175], at: [0, 0.74, 0], color: ink },
      { g: k.ball(14, 8), scale: [0.128, 0.165, 0.05], at: [0, 0.74, -0.143], color: white },
    ],
    head: {
      pivot: [0, 0.84, 0], parts: [
        { g: k.ball(22, 14), scale: [0.205, 0.195, 0.195], at: [0, 1.0, 0], color: ink },
        ...pair(side => ({ g: k.ball(14, 9), scale: [0.108, 0.125, 0.05], at: [side * 0.075, 0.995, -0.153], rot: [0, -side * 0.42, 0], color: white, gloss: 0.7 })),
        { g: k.ball(12, 8), scale: [0.13, 0.07, 0.06], at: [0, 0.915, -0.135], color: white, gloss: 0.7 },
        { g: k.warp(k.ball(12, 7, 0, TAU, 0, PI * 0.55), v => { if (v.z < 0) v.y *= 1 + 0.25 * v.z; }), scale: [0.062, 0.042, 0.095], at: [0, 0.945, -0.19], rot: [0.16, 0, 0], color: orange },
        ...blush(k, 0.128, 0.925, -0.172, '#ffa3b5'),
        // the tip of the banana as a hat, with the peel torn into three
        { g: k.sweep([[0, 1.13, 0.02], [0.005, 1.2, 0.025], [0.02, 1.27, 0.04], [0.05, 1.335, 0.055]], t => mix(0.125, 0.026, min(1, t * 1.5) ** 0.75), { steps: 8, sides: 10, up: [0, 0, 1] }), color: yellow },
        { g: k.rod(0.03, 0.026, 0.04, 8), at: [0.058, 1.355, 0.058], rot: [0.1, 0, -0.5], color: '#6b4a16' },
        ...[0.2, 1.45, 2.7, 3.95, 5.2].map((a, i) => { const P = (r, y) => [sin(a) * r, y, cos(a) * r]; return { g: k.sweep([P(0.06, 1.2), P(0.13, 1.19), P(0.2, 1.125), P(0.238, 1.03 + (i % 2) * 0.03)], t => 0.068 * (1 - t ** 2) + 0.01, { flat: 0.22, sides: 6, steps: 5 }), color: yellow }; }),
      ],
    },
    eyes: { at: [0.078, 1.015, -0.175], r: [0.062, 0.072, 0.045], yaw: 0.38, iris: '#3aa0ff', lid: ink, open: 0.8 },
    mouth: { at: [0, 0.935, -0.165], jaw: true, parts: [{ g: k.ball(12, 6, 0, TAU, PI * 0.45, PI * 0.55), scale: [0.052, 0.028, 0.075], at: [0, 0.932, -0.185], color: '#e0641a' }, { g: k.ball(10, 5), scale: [0.034, 0.007, 0.055], at: [0, 0.932, -0.185], color: '#ff5c7a', gloss: 0.5 }] },
    x: [{ on: 'body', pivot: [0, 0.68, 0], parts: flaps }],
    hand: () => [{ g: k.ball(10, 8), scale: [0.03, 0.085, 0.052], at: [0, -0.045, 0], color: ink }],
    foot: webbed(k, orange),
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, step = sin(s.phase * TAU), skirt = p.x[0];
      // waddles for his life: body thrown from foot to foot, flippers straight out behind
      p.roll += (0.07 + 0.3 * run) * step * s.move; p.lean += 0.16 * run; p.headZ -= 0.25 * run * step;
      for (const i of [0, 1]) p.reach(i, run, 0.38, 0.62 + 0.06 * sin(t * 34 + i), 0.14);
      skirt.scale.y = 1 - 0.62 * run * (0.5 + 0.5 * sin(s.phase * TAU * 2)) - 0.7 * s.air - 0.75 * taunt * smooth(0.4, 0.55, s.tt) - 0.06 * sin(t * 2) * s.calm; skirt.scale.x = skirt.scale.z = 1 + 0.12 * (1 - skirt.scale.y);
      // the oldest joke there is
      const slip = jw * pulse(joke, 0.18, 0.27, 0.42, 0.62), whirl = jw * pulse(joke, 0.16, 0.22, 0.6, 0.72);
      p.rigX += slip * (0.62 + 0.1 * sin(t * 24)); p.rigY += 0.05 * slip; p.rigZ += 0.12 * whirl * sin(t * 19); p.kick[1] += slip * 0.2; p.kick[0] += slip * 0.06; p.headX -= 0.45 * slip;
      for (const i of [0, 1]) p.reach(i, whirl, 0.36, 0.78 + 0.2 * sin(t * 26 + i * PI), 0.12 * cos(t * 26 + i * PI));
      p.yell = max(p.yell, whirl); p.wide += 0.15 * whirl; p.pupil -= 0.35 * whirl; p.look.y -= 0.5 * jw * pulse(joke, 0.72, 0.76, 0.93, 0.98); p.headX -= 0.35 * jw * pulse(joke, 0.72, 0.78, 0.92, 1);
    },
  };
}

/** 2 Ranocchio Ananasso: flees in great leaps with his crown on end. */
function pineappleFrog(k) {
  const green = '#3fd98a', belly = '#c4ffb0', leaf = '#0f9d58', leafLight = '#4fd06a', gold = '#ffb21c', brown = '#e07f10', pit = '#a8530a';
  const crown = [];
  for (let ring = 0; ring < 3; ring++) for (let i = 0, n = [7, 5, 3][ring]; i < n; i++) {
    const a = (i + ring * 0.5) / n * TAU + 0.2, out = [0.2, 0.135, 0.06][ring], up = [0.17, 0.27, 0.36][ring], P = (r, y) => [sin(a) * r, 1.0 + y, 0.035 + cos(a) * r];
    crown.push({ g: k.sweep([P(0.03, 0), P(out * 0.45, up * 0.55), P(out * 0.8, up * 0.93), P(out * 1.25, up)], t => 0.04 * (1 - t) ** 0.7 * (0.7 + t) + 0.003, { flat: 0.3, sides: 6, steps: 5 }), color: [leaf, leafLight, leaf][ring] });
  }
  return {
    hip: 0.31, shoulder: [0.175, 0.7], arm: 0.14, limb: [0.036, 0.033, 0.052, 0.04], limbColors: [green, green, green, green], deep: 0.02, joke: 3, main: green, wide: 1.5,
    body: [{ g: k.studs([0.222, 0.285, 0.212], 11, 11, 1.1), at: [0, 0.545, 0], tint: (x, y, z, i) => (i % 5 === 4 ? gold : i % 5 === 2 ? pit : brown), gloss: 0.85 }],
    head: {
      pivot: [0, 0.79, 0], parts: [
        { g: k.warp(k.ball(24, 13), v => { if (v.y < 0) v.y *= 0.85; v.x *= 1 + 0.12 * (1 - abs(v.y)); }), scale: [0.215, 0.155, 0.19], at: [0, 0.905, -0.01], color: (x, y, z) => (y < 0.873 && z < 0.08 ? belly : green) },
        ...pair(side => [
          { g: k.ball(14, 9), scale: [0.096, 0.1, 0.09], at: [side * 0.125, 1.035, -0.06], color: green }, { g: k.ball(6, 4), scale: [0.009, 0.006, 0.006], at: [side * 0.024, 0.945, -0.196], color: '#177a48' },
        ]),
        ...blush(k, 0.175, 0.905, -0.125, '#ff9db4', 0.9),
      ],
    },
    eyes: { at: [0.128, 1.045, -0.088], r: [0.08, 0.086, 0.076], yaw: 0.3, iris: '#ffc21a', lid: green, open: 0.6 },
    mouth: { at: [0, 0.888, -0.206], w: 0.115, h: 0.068, pitch: 0.12, parts: k.mouth(0.42, { teeth: false }) },
    x: [
      { on: 'head', pivot: [0, 1.0, 0.035], parts: crown },
      { on: 'head', link: true, parts: [{ g: k.sweep([[0, 0, 0], [0, 0.5, 0], [0, 1, 0]], t => (t > 0.86 ? 1.6 : 0.8), { steps: 7, sides: 6, up: [0, 0, 1], flat: 0.7 }), color: '#ff5f86' }] },
      { on: 'head', pivot: [0, 0, 0], parts: [{ g: k.ball(6, 4), scale: [0.013, 0.011, 0.018], color: DARK }, ...pair(side => ({ g: k.ball(5, 3), scale: [0.015, 0.003, 0.009], at: [side * 0.014, 0.011, 0.003], rot: [0, 0, side * 0.5], color: '#e6f7ff', gain: 1.3 }))] },
      { on: 'head', pivot: [0, 0.8, -0.13], parts: [{ g: k.ball(12, 8), scale: [0.13, 0.085, 0.1], at: [0, 0.795, -0.13], color: belly }] },
    ],
    hand: () => [{ g: k.ball(8, 6), scale: [0.034, 0.036, 0.026], at: [0, -0.012, 0], color: green }, ...[-1, 0, 1].map(i => ({ g: k.sweep([[0, -0.02, 0], [i * 0.03, -0.055, 0], [i * 0.046, -0.085, 0]], t => (t > 0.75 ? 0.019 : 0.011), { steps: 4, sides: 5, up: [0, 0, 1] }), color: green }))],
    foot: webbed(k, green, 1.25),
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, [crown, tongue, fly, throat] = p.x;
      p.sync = run; const air = s.flight(0); p.rigY += 0.17 * sin(PI * air) * run; p.lean += 0.12 * run; p.squash *= 1 + run * (0.14 * sin(PI * air) - 0.12 * (air ? 0 : 1));
      crown.scale.y = 1 + 0.3 * run + 0.3 * s.launched + 0.04 * sin(t * 3) - 0.3 * s.crouch; crown.rot.x += -0.35 * run + 0.25 * s.crouch; crown.rot.z += 0.1 * sin(t * 30) * run + 0.25 * taunt * s.hips; if (run > 0.3 || s.launched) crown.scale.x = crown.scale.z = 0.8;
      for (const i of [0, 1]) p.reach(i, run, 0.27, 0.92 - 0.3 * sin(PI * air), -0.16);
      // a fly comes by, for the last time
      const on = jw > 0.3 && joke < 0.72, a = joke * 26, x = 0.2 * sin(a) + 0.14, y = 0.93 + 0.09 * sin(a * 1.7), z = -0.4 + 0.07 * cos(a * 1.3), out = pulse(joke, 0.6, 0.635, 0.67, 0.73);
      const fx = joke > 0.6 ? 0.17 : x, fy = joke > 0.6 ? 0.96 : y, fz = joke > 0.6 ? -0.42 : z, k2 = joke > 0.66 ? out : 1;
      fly.scale.setScalar(on ? 1.15 : 0); fly.pos.set(mix(0, fx, k2), mix(0.86, fy, k2), mix(-0.2, fz, k2));
      if (jw > 0.3 && out > 0.02) tongue.link(0, 0.862, -0.19, mix(0, 0.17, out), mix(0.862, 0.96, out), mix(-0.2, -0.42, out), 0.017); else tongue.scale.setScalar(0);
      if (on) { p.look.x += clamp01(1 - max(0, joke - 0.62) * 9) * -fx * 2.6; p.look.y += (fy - 0.98) * 2; }
      p.yell = max(p.yell, jw * pulse(joke, 0.57, 0.6, 0.7, 0.73)); const gulp = jw * pulse(joke, 0.74, 0.79, 0.86, 0.96); p.shut = max(p.shut, gulp); p.squash *= 1 - 0.08 * gulp;
      const croak = max(taunt * max(0, sin(s.groove * 0.5)), 0.7 * jw * pulse(joke, 0.76, 0.82, 0.86, 0.95)); throat.scale.setScalar(0.35 + 0.95 * croak); throat.pos.y -= 0.03 * croak;
      p.y -= 0.05 * taunt * abs(s.hips);
    },
  };
}

/** 3 Pescino Lampadino: swims in panic circles while his own legs carry him away. */
function lightbulbFish(k) {
  const blue = '#2f9bff', deep = '#1457d6', pale = '#d3f1ff', metal = '#9fabc6', orange = '#ff9a3c';
  const glass = [[0.115, 0.44], [0.12, 0.5], [0.15, 0.57], [0.215, 0.66], [0.262, 0.76], [0.278, 0.86], [0.265, 0.97], [0.222, 1.065], [0.15, 1.13], [0.07, 1.158], [0.001, 1.163]];
  const fin = (points, r, color = orange) => ({ g: k.sweep(points, r, { flat: 0.22, sides: 6, steps: 5 }), color });
  return {
    hip: 0.32, shoulder: [0.125, 0.52], arm: 0.165, limb: [0.034, 0.031, 0.044, 0.038], limbColors: [blue, blue, blue, blue], deep: 0.06, joke: 3.2, main: blue, duck: -0.02, crouchLean: -0.25,
    body: [
      { g: k.inside(k.lathe(glass, 30)), color: (x, y) => (y < 0.76 ? '#63cdf2' : y < 0.785 ? '#ffffff' : '#c9f1ff'), gloss: 0.75, gain: 1.1 },
      // water line and reflections on the front of the glass
      streak(k, [[-0.2, 0.8, -0.2], [-0.205, 0.9, -0.185], [-0.165, 1.02, -0.165], [-0.115, 1.085, -0.13]], 0.016), streak(k, [[-0.175, 0.7, -0.16], [-0.19, 0.735, -0.178], [-0.198, 0.76, -0.188]], 0.012),
      streak(k, [[0.2, 0.8, 0.2], [0.205, 0.9, 0.185], [0.165, 1.02, 0.165], [0.115, 1.085, 0.13]], 0.016),
      { g: k.lathe([[0.001, 0.27], [0.055, 0.275], [0.07, 0.3], [0.118, 0.32], [0.128, 0.335], [0.116, 0.35], [0.13, 0.37], [0.117, 0.387], [0.132, 0.408], [0.119, 0.425], [0.135, 0.447], [0.126, 0.465], [0.001, 0.47]], 18), color: (x, y) => (y < 0.312 ? DARK : metal) },
    ],
    head: {
      pivot: [0, 0.83, 0], parts: [
        { g: k.warp(k.ball(20, 13), v => { if (v.z > 0) { v.x *= 1 - 0.35 * v.z; v.y *= 1 - 0.25 * v.z; } }), scale: [0.178, 0.168, 0.182], at: [0, 0.828, -0.02], color: (x, y, z) => (y < 0.785 - 0.35 * (z + 0.02) ? pale : blue) },
        fin([[0, 0.83, 0.12], [0, 0.87, 0.17], [0, 0.94, 0.2]], t => 0.045 * (1 - 0.3 * t)), fin([[0, 0.83, 0.12], [0, 0.79, 0.17], [0, 0.72, 0.2]], t => 0.045 * (1 - 0.3 * t)),
        fin([[0, 0.95, -0.05], [0, 1.02, 0.03], [0, 1.0, 0.11]], t => 0.05 * (1 - t * 0.6)),
        ...pair(side => fin([[side * 0.15, 0.8, 0], [side * 0.205, 0.785, 0.045], [side * 0.225, 0.755, 0.085]], t => 0.03 + 0.012 * sin(PI * t))),
        { g: k.torus(0.034, 0.013, 6, 14), scale: [1.2, 0.95, 1], at: [0, 0.755, -0.18], rot: [0.35, 0, 0], color: orange },
        { g: k.sweep([[0, 0.96, -0.09], [0, 1.045, -0.1], [0, 1.07, -0.145], [0, 1.045, -0.175]], 0.006, { steps: 6, sides: 4, up: [1, 0, 0] }), color: deep },
      ],
    },
    eyes: { at: [0.092, 0.868, -0.152], r: [0.078, 0.086, 0.056], yaw: 0.42, iris: '#ffb52e', lid: deep, open: 0.8 },
    mouth: { at: [0, 0.768, -0.191], w: 0.032, h: 0.036, pitch: 0.35, parts: k.mouth(0, { teeth: false }) },
    x: [
      { on: 'head', pivot: [0, 1.032, -0.18], parts: [{ g: k.ball(10, 7), scale: [0.03, 0.034, 0.03], at: [0, 1.032, -0.18], color: '#fff2a0', gain: 2.4, gloss: 0 }, ...[0, 1, 2, 3, 4, 5].map(i => ({ g: k.cone(0.008, 0.03, 4), at: [sin(i / 6 * TAU) * 0.056, 1.032 + cos(i / 6 * TAU) * 0.056, -0.18], rot: [0, 0, -i / 6 * TAU], color: '#ffd84a', gain: 2, gloss: 0 }))] },
      { on: 'body', pivot: [0, 0.6, 0], parts: [[0.05, 0, -0.13, 0.013], [0.085, 0.07, -0.13, 0.009], [0.04, 0.12, -0.14, 0.007]].map(([x, y, z, r]) => ({ g: k.ball(7, 5), scale: r, at: [x, 0.6 + y, z], color: '#ffffff', gain: 1.1 })) },
    ],
    hand: mitten(k, '#ffffff'), foot: shoe(k, orange, '#ffffff', 1.05),
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, [spark, bubbles] = p.x, panic = max(run, s.launched);
      // the fish floats: late in every turn, never quite level
      p.headUp += 0.012 * sin(t * 2.1); p.headAt.x += 0.02 * sin(t * 1.3) * s.calm + 0.055 * sin(t * 15) * panic; p.headAt.z -= 0.02 * panic; p.headZ += 0.3 * sin(t * 15) * panic; p.headY += 0.45 * cos(t * 15) * panic; p.headX *= 0.5;
      const flicker = sin(t * 53) + sin(t * 31) > 0.2 ? 1 : 0.35;
      spark.scale.setScalar(mix(1 + 0.08 * sin(t * 5), flicker * 1.5, max(panic, jw * pulse(joke, 0.8, 0.81, 0.9, 0.91))) * (1 - 0.97 * jw * pulse(joke, 0.52, 0.525, 0.8, 0.805)) * (1 + 0.8 * taunt * max(0, sin(s.groove * 2)))); spark.rot.z = t;
      const rise = (t * (0.35 + run)) % 1; bubbles.pos.y += 0.13 * rise; bubbles.scale.setScalar(sin(PI * rise));
      // a loop, and the light goes out
      p.headX -= TAU * jw * smooth(0.08, 0.42, joke) * (joke < 0.5 ? 1 : 0); p.look.y += 0.55 * jw * pulse(joke, 0.54, 0.58, 0.88, 0.94); p.headX += 0.3 * jw * pulse(joke, 0.54, 0.6, 0.88, 0.95); p.yell = max(p.yell, jw * 0.8 * pulse(joke, 0.55, 0.6, 0.8, 0.85));
      p.headY += TAU * 2 * smooth(0.35, 0.85, s.tt) * (taunt > 0 ? 1 : 0);
    },
  };
}

/** 4 Polpino Tostapane: wound up like his own toaster, and just as sudden. */
function toasterOctopus(k) {
  const purple = '#a65cff', deep = '#6f2bd1', pale = '#e9b8ff', chrome = (x, y) => (y < 0.335 ? '#3b2a5c' : y < 0.42 ? '#8fa0c4' : y < 0.455 ? '#5b6a94' : y < 0.6 ? '#e8eefb' : '#ffffff');
  const spill = [[-0.2, -0.13, -0.05], [-0.075, -0.16, 0.02], [0.085, -0.16, -0.025], [0.21, -0.12, 0.05], [0.15, 0.16, 0.03], [-0.13, 0.16, -0.03]].flatMap(([x, z, bend], i) => {
    const s = z < 0 ? -1 : 1, low = [0.42, 0.36, 0.43, 0.38, 0.4, 0.38][i], points = [[x * 0.7, 0.63, z * 0.45], [x, 0.69, z], [x + bend * 0.4, 0.61, z + s * 0.055], [x + bend, 0.5, z + s * 0.052], [x + bend * 0.6, low, z + s * 0.06], [x - bend * 0.9 + 0.015, low - 0.01, z + s * 0.085], [x - bend * 0.8, low + 0.045, z + s * 0.09]];
    return [{ g: k.sweep(points, t => 0.042 * (1 - 0.72 * t), { steps: 11, sides: 5, up: [1, 0, 0] }), color: purple, gloss: 0.6 },
      ...[0.61, 0.555, 0.5].map((y, j) => ({ g: k.ball(5, 3), scale: [0.016 - j * 0.002, 0.016 - j * 0.002, 0.008], at: [x + bend * (0.4 + j * 0.28), y, z + s * (0.092 - j * 0.004)], color: pale }))];
  });
  const crumb = '#ffdc9a', crust = '#b8651d', bread = s => { s.moveTo(-0.1, -0.1); s.lineTo(0.1, -0.1); s.lineTo(0.1, 0.04); s.bezierCurveTo(0.15, 0.06, 0.13, 0.13, 0.07, 0.13); s.lineTo(-0.07, 0.13); s.bezierCurveTo(-0.13, 0.13, -0.15, 0.06, -0.1, 0.04); s.closePath(); };
  return {
    hip: 0.31, shoulder: [0.245, 0.6], arm: 0.14, limb: [0.036, 0.03, 0.043, 0.037], limbColors: [purple, purple, purple, deep], deep: 0.06, joke: 3, duck: 0.12, main: purple,
    body: [
      { g: k.pillow(0.32, 26, 15, 0.42), scale: [0.265, 0.17, 0.165], at: [0, 0.475, 0], color: chrome },
      { g: k.pillow(0.4, 16, 4), scale: [0.215, 0.012, 0.115], at: [0, 0.642, 0], color: DARK, gloss: 0.2 },
      { g: k.pillow(0.4, 10, 5), scale: [0.01, 0.085, 0.018], at: [0.265, 0.5, 0], color: DARK, gloss: 0.3 },
      { g: k.rod(0.03, 0.034, 0.03, 12), at: [0.005, 0.405, -0.172], rot: [PI / 2, 0, 0], color: '#ff4f8b' }, { g: k.pillow(0.5, 6, 4), scale: [0.006, 0.02, 0.006], at: [0.005, 0.415, -0.19], color: '#ffffff' },
      ...spill,
    ],
    head: {
      pivot: [0, 0.64, 0], parts: [
        { g: k.warp(k.ball(24, 15), v => { const n = 1 - 0.22 * smooth(-0.1, -0.8, v.y); v.x *= n; v.z *= n; v.z += 0.12 * max(0, v.y) ** 2; }), scale: [0.21, 0.285, 0.2], at: [0, 0.875, 0], color: purple },
        ...[[0.09, 1.1, 0.06, 0.036], [-0.05, 1.135, 0.05, 0.025], [-0.13, 1.06, 0.07, 0.02], [0.02, 1.13, 0.13, 0.028], [0.17, 0.98, 0.1, 0.028], [-0.16, 0.95, 0.12, 0.034]].map(([x, y, z, r]) => { const n = [x / 0.225 ** 2, (y - 0.875) / 0.285 ** 2, z / 0.205 ** 2], l = hypot(...n); return { g: k.ball(9, 5), scale: [r, 0.008, r], at: [x, y + (y > 1.05 ? 0.012 : 0), z], rot: [Math.atan2(n[2], n[1]), 0, -Math.asin(n[0] / l)], color: pale }; }),
        ...blush(k, 0.165, 0.79, -0.14, '#ff7fc4', 0.8),
      ],
    },
    eyes: { at: [0.096, 0.875, -0.172], r: [0.08, 0.088, 0.056], yaw: 0.42, iris: '#ffd21f', lid: deep, open: 0.7 },
    mouth: { at: [0, 0.77, -0.19], w: 0.045, h: 0.045, pitch: -0.1, parts: k.mouth(0.1, { teeth: false }) },
    x: [
      { on: 'body', pivot: [0.13, 0.76, 0.06], parts: [{ g: k.slab(bread, 0.03, 0.01), scale: [1.12, 1.12, 1], at: [0.13, 0.76, 0.06], color: crust }, { g: k.slab(bread, 0.052, 0), scale: [0.94, 0.94, 1], at: [0.13, 0.762, 0.06], color: crumb, gloss: 0.15 }, ...pair(side => ({ g: k.pillow(0.5, 10, 6), scale: [0.032, 0.026, 0.008], at: [0.17, 0.82, 0.06 + side * 0.03], rot: [0, 0, 0.2], color: '#fff07a' }))] },
      { on: 'body', pivot: [0.29, 0.56, 0], parts: [{ g: k.pillow(0.5, 10, 6), scale: [0.032, 0.016, 0.034], at: [0.292, 0.56, 0], color: '#ff4f8b' }] },
    ],
    hand: side => [{ g: k.sweep([[0, 0.01, 0], [0, -0.05, -0.012], [side * 0.012, -0.1, -0.035], [side * 0.02, -0.095, -0.075], [side * 0.012, -0.06, -0.07]], t => 0.031 * (1 - 0.6 * t), { steps: 8, sides: 7, up: [1, 0, 0] }), color: purple }],
    foot: () => [{ g: k.ball(10, 7), scale: [0.042, 0.038, 0.045], at: [0, -0.008, 0], color: deep }, { g: k.sweep([[0, -0.02, -0.01], [0, -0.025, -0.075], [0, 0.0, -0.12], [0, 0.03, -0.11], [0, 0.028, -0.085]], t => 0.03 * (1 - 0.5 * t), { steps: 8, sides: 7, up: [1, 0, 0] }), color: deep }],
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, [toast, lever] = p.x, wob = sin(t * 9);
      p.headScale.y += 0.05 * sin(t * 2.6) * s.calm + 0.1 * run * sin(s.phase * TAU * 2); p.headZ += 0.1 * run * wob;
      // the toaster goes off again and again while he runs
      const shots = run > 0.5 || s.launched ? (t * 1.7) % 1 : -1, dance = taunt > 0 ? (s.groove / PI + 0.5) % 1 : -1, tick = jw * pulse(joke, 0.06, 0.1, 0.5, 0.505), fly = jw && joke > 0.5 && joke < 0.86 ? (joke - 0.5) / 0.36 : -1;
      const h = fly >= 0 ? 0.85 * thrown(fly) : shots >= 0 ? 0.5 * thrown(shots) : dance >= 0 ? 0.45 * thrown(dance) : 0, turn = fly >= 0 ? fly * 2 : dance >= 0 ? floor(s.groove / PI + 0.5) % 2 ? dance : -dance : shots >= 0 ? shots : 0;
      toast.pos.y += h + 0.05 - 0.17 * tick; toast.rot.z += turn * TAU; toast.pos.x += 0.1 * min(1, h * 3); toast.rot.z -= 0.13 * (1 - min(1, h * 3)); lever.pos.y -= 0.12 * tick;
      p.at.x += 0.006 * tick * sin(t * 80) * smooth(0.15, 0.45, joke); p.shut = max(p.shut, tick * 0.75 * smooth(0.12, 0.4, joke)); p.headScale.y -= 0.16 * tick * smooth(0.1, 0.5, joke);
      const pop = jw * pulse(joke, 0.5, 0.53, 0.7, 0.86); p.headScale.y += 0.2 * pop; p.wide += 0.2 * pop; p.pupil -= 0.45 * pop; p.yell = max(p.yell, pop); p.look.y += 0.4 * pop;
      for (const i of [0, 1]) { p.reach(i, pop, 0.36, 0.92, -0.05); p.reach(i, taunt, 0.38, 0.78 + 0.2 * sin(s.groove + i * PI), -0.05); }
    },
  };
}

/** 5 Cocomerino Porcellino: spits seeds when bored and loses them when afraid. */
function watermelonPig(k) {
  const pink = '#ff86bd', deep = '#ef4f98', pale = '#ffc4de', flesh = '#ff3d5e', rind = '#16a34a', dark = '#0b6b34', white = '#f2ffd6', R = [0.335, 0.385, 0.2], top = 0.735;
  const bowl = k.ball(28, 9, 0, TAU, PI / 2, PI / 2), stripes = bowl.parameters.widthSegments;
  k.warp(bowl, v => { v.set(v.x * R[0], v.y * R[1] + top, max(-0.105, v.z * R[2])); });
  const half = (r0, r1) => new k.THREE.RingGeometry(r0, r1, 20, 1, PI, PI).rotateY(PI);
  const face = [[0, 0.79, flesh], [0.79, 0.87, white], [0.87, 1.0, rind]].map(([a, b, color]) => ({ g: half(max(0.001, a), b), scale: [R[0], R[1], 1], at: [0, top, -0.107], color, gloss: 0.8 }));
  const lid = [[0, 0.8, flesh], [0.8, 0.9, white], [0.9, 1.0, rind]].map(([a, b, color]) => ({ g: k.warp(new k.THREE.RingGeometry(max(0.001, a), b, 28, 1).rotateX(-PI / 2), v => { v.z = max(v.z * R[2], -0.106 * b); v.x *= R[0]; }), at: [0, top - 0.001, 0], color, gloss: 0.8 }));
  const seeds = [[-0.2, 0.655], [0.2, 0.655], [-0.13, 0.575], [0.13, 0.575], [0, 0.62], [-0.06, 0.505], [0.065, 0.5], [0, 0.44], [-0.24, 0.7], [0.24, 0.7]].map(([x, y]) => ({ g: k.ball(7, 5), scale: [0.013, 0.021, 0.008], at: [x, y, -0.109], rot: [0, 0, x * 2.4], color: DARK }));
  return {
    hip: 0.32, shoulder: [0.2, 0.7], arm: 0.13, limb: [0.044, 0.041, 0.052, 0.047], limbColors: [pink, pink, pink, pink], deep: 0.02, joke: 2.8, main: pink,
    body: [{ g: bowl, color: (x, y, z) => { if (z < -0.1) return rind; const col = floor((Math.atan2(x / R[0], z / R[2]) + PI) / TAU * stripes + 1e-3) % 3; return col === 1 ? dark : rind; } }, ...face, ...lid, ...seeds,
      streak(k, [[-0.25, 0.62, -0.112], [-0.2, 0.52, -0.112], [-0.13, 0.44, -0.112]], 0.01)],
    head: {
      pivot: [0, 0.76, 0], parts: [
        { g: k.ball(22, 14), scale: [0.215, 0.195, 0.19], at: [0, 0.925, 0], color: pink },
        { g: k.lathe([[0.001, 0.075], [0.06, 0.07], [0.076, 0.055], [0.08, 0]], 16), scale: [1.12, 1, 0.92], at: [0, 0.885, -0.165], rot: [-PI / 2, 0, 0], color: deep },
        ...pair(side => [
          { g: k.ball(8, 5), scale: [0.014, 0.022, 0.008], at: [side * 0.031, 0.885, -0.238], color: '#a01c5c' },
          { g: k.sweep([[side * 0.1, 1.05, 0], [side * 0.16, 1.15, -0.005], [side * 0.225, 1.17, -0.04], [side * 0.265, 1.115, -0.075]], t => 0.068 * (1 - t) ** 0.65 + 0.006, { flat: 0.32, steps: 7, sides: 8, up: [0, 0, 1] }), color: pink },
          { g: k.sweep([[side * 0.13, 1.09, -0.025], [side * 0.17, 1.145, -0.032], [side * 0.22, 1.155, -0.062]], t => 0.042 * (1 - t) ** 0.6 + 0.004, { flat: 0.3, steps: 5, sides: 6, up: [0, 0, 1] }), color: deep },
        ]),
        ...blush(k, 0.165, 0.875, -0.118, '#ff4f92', 0.85),
        // one curl of vine, the melon's stalk
        { g: k.sweep([[0, 1.1, 0.01], [0.01, 1.16, 0.02], [0.05, 1.19, 0.03], [0.06, 1.15, 0.04], [0.025, 1.155, 0.045]], t => 0.014 * (1 - 0.6 * t), { steps: 9, sides: 5, up: [0, 0, 1] }), color: rind },
      ],
    },
    eyes: { at: [0.093, 0.982, -0.153], r: [0.068, 0.076, 0.048], yaw: 0.4, iris: '#5a3cff', lid: deep, open: 0.8 },
    mouth: { at: [0, 0.812, -0.166], w: 0.058, h: 0.05, pitch: 0.45, parts: k.mouth(0.2) },
    x: [
      { on: 'body', pivot: [0, 0, 0], parts: [0, 1, 2].map(i => ({ g: k.ball(7, 5), scale: [0.016, 0.026, 0.012], at: [[0, 0, 0], [0.09, 0.05, 0.1], [-0.08, 0.02, 0.17]][i], rot: [i, i * 2, 0], color: DARK })) },
      { on: 'body', pivot: [0, 0.58, 0.17], parts: [{ g: k.sweep(Array.from({ length: 13 }, (_, i) => [cos(i * 0.95) * 0.042 * min(1, i / 3), 0.58 + sin(i * 0.95) * 0.042 * min(1, i / 3), 0.165 + i * 0.0125]), t => 0.017 * (1 - 0.5 * t), { steps: 26, sides: 6 }), color: deep }] },
    ],
    hand: () => [{ g: k.ball(9, 6), scale: [0.045, 0.045, 0.045], at: [0, -0.01, 0], color: pink }, ...pair(side => ({ g: k.pillow(0.7, 8, 6), scale: [0.021, 0.03, 0.032], at: [side * 0.02, -0.045, 0], color: deep }))],
    foot: () => [{ g: k.ball(9, 6), scale: [0.05, 0.042, 0.052], at: [0, 0.004, 0], color: pink }, ...pair(side => ({ g: k.pillow(0.6, 8, 6), scale: [0.025, 0.026, 0.05], at: [side * 0.025, -0.02, -0.026], color: deep }))],
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, [seed, tail] = p.x, flee = max(run, s.launched);
      tail.rot.z = flee * t * 34 + 0.35 * sin(t * 6) * s.calm + taunt * 1.2 * sin(s.groove * 2); tail.scale.z = 1 + 0.6 * flee;
      const lost = (t * 1.9) % 1; seed.scale.setScalar(0);
      if (flee > 0.4) { seed.scale.setScalar(1.2 * smooth(0, 0.08, lost)); seed.pos.set(0.08 * sin(floor(t * 1.9) * 5), 0.62 + 0.3 * thrown(min(1, lost * 0.75)) - 0.45 * lost * lost, 0.2 + 0.75 * lost); }
      p.headZ += 0.16 * run * sin(t * 26); p.roll += 0.1 * run * s.legs;
      // draws breath, takes aim, ptoo
      const puff = jw * pulse(joke, 0.1, 0.42, 0.46, 0.5), shot = (joke - 0.47) / 0.3;
      p.headScale.addScalar(0.13 * puff); p.headX += 0.28 * puff - 0.3 * jw * pulse(joke, 0.47, 0.5, 0.56, 0.7); p.shut = max(p.shut, 0.55 * puff); p.wide += 0.12 * puff; p.yell = max(p.yell, jw * pulse(joke, 0.465, 0.48, 0.52, 0.58) * 0.8);
      if (jw > 0.3 && shot > 0 && shot < 1) { seed.scale.set(1, 1, 1); seed.pos.set(0, 0.84 + 0.28 * thrown(shot) * 0.8 - 0.75 * shot * shot, -0.24 - 0.95 * shot); p.look.y += 0.2 - 0.9 * shot; }
      // the rude end first, politely
      p.rigYaw += PI * taunt * pulse(s.tt, 0.05, 0.22, 0.72, 0.9); p.roll += 0.14 * taunt * s.hips; p.headY += 0.9 * taunt * pulse(s.tt, 0.2, 0.3, 0.65, 0.75);
    },
  };
}

/** 6 Gattino Frullatino: afraid at full power. */
function blenderCat(k) {
  const cream = '#fff3da', tabby = '#f0a35a', rose = '#ff5fa2', shake = '#ff7fb0', dark = '#3a2352', teal = '#24c8c0';
  const jar = [[0.13, 0.462], [0.142, 0.475], [0.158, 0.58], [0.178, 0.7], [0.196, 0.8], [0.198, 0.815]];
  const fruit = [[0.085, 0, '#ff2f55'], [-0.06, 0.075, '#ffd84a'], [-0.05, -0.085, '#7a5cff'], [0.03, 0.1, '#ffd84a'], [0.045, -0.095, '#ff2f55']];
  return {
    hip: 0.31, shoulder: [0.165, 0.66], arm: 0.14, limb: [0.038, 0.035, 0.045, 0.041], limbColors: [cream, cream, cream, cream], deep: 0.02, joke: 3.2, main: cream,
    body: [
      { g: k.pillow(0.42, 20, 11, 0.5), scale: [0.19, 0.1, 0.17], at: [0, 0.37, 0], color: (x, y) => (y < 0.315 ? dark : rose) },
      { g: k.rod(0.036, 0.042, 0.028, 14), at: [0, 0.385, -0.172], rot: [PI / 2, 0, 0], color: cream }, { g: k.pillow(0.5, 6, 4), scale: [0.007, 0.026, 0.007], at: [0.006, 0.39, -0.19], rot: [0, 0, -0.5], color: dark },
      ...pair(side => ({ g: k.ball(8, 5), scale: [0.016, 0.016, 0.01], at: [side * 0.095, 0.385, -0.163], color: side < 0 ? teal : '#ffd23a', gain: 1.2 })),
      { g: k.inside(k.lathe(jar, 20)), color: '#d9f6ff', gloss: 0.7, gain: 1.05 },
      { g: k.lathe([[0.001, 0.466], [0.124, 0.468], [0.15, 0.58], [0.158, 0.632], [0.001, 0.64]], 18), color: shake },
      { g: k.torus(0.196, 0.014, 6, 22), rot: [PI / 2, 0, 0], at: [0, 0.812, 0], color: rose }, { g: k.torus(0.134, 0.016, 6, 18), rot: [PI / 2, 0, 0], at: [0, 0.468, 0], color: dark },
      streak(k, [[-0.125, 0.51, -0.092], [-0.135, 0.6, -0.105], [-0.148, 0.75, -0.118]], 0.011), streak(k, [[0.125, 0.51, 0.092], [0.135, 0.6, 0.105], [0.148, 0.75, 0.118]], 0.011),
      { g: k.sweep([[-0.12, 0.78, 0.14], [-0.17, 0.79, 0.2], [-0.175, 0.65, 0.2], [-0.11, 0.52, 0.12]], 0.02, { steps: 9, sides: 7 }), color: rose },
    ],
    head: {
      pivot: [0, 0.82, 0], parts: [
        { g: k.warp(k.ball(24, 14), v => { if (v.y < 0) v.y *= 0.82; }), scale: [0.232, 0.19, 0.195], at: [0, 0.985, 0], color: (x, y, z) => (y > 1.08 && abs(x) < 0.13 && floor((x + 0.13) / 0.052) % 2 === 0 && z < 0.12 ? tabby : cream) },
        { g: k.rod(0.19, 0.2, 0.05, 20), at: [0, 0.835, 0], color: dark },
        ...pair(side => [
          { g: k.warp(k.cone(1, 1, 10), v => { v.z *= 0.45; v.y -= 0.25 * v.x * v.x; }), scale: [0.082, 0.16, 0.082], at: [side * 0.145, 1.175, 0.005], rot: [0, 0, -side * 0.34], color: side < 0 ? cream : tabby },
          { g: k.warp(k.cone(1, 1, 8), v => { v.z *= 0.35; }), scale: [0.05, 0.108, 0.06], at: [side * 0.142, 1.158, -0.024], rot: [0.02, 0, -side * 0.34], color: rose },
          { g: k.ball(10, 7), scale: [0.045, 0.034, 0.032], at: [side * 0.037, 0.92, -0.18], color: '#ffffff', gloss: 0.6 },
          ...[-1, 1].map(i => ({ g: k.sweep([[side * 0.075, 0.922 + i * 0.008, -0.19], [side * 0.17, 0.93 + i * 0.028, -0.205], [side * 0.27, 0.922 + i * 0.05, -0.17]], 0.0042, { steps: 4, sides: 4 }), color: dark, gloss: 0.2 })),
        ]),
        { g: k.ball(9, 6), scale: [0.021, 0.015, 0.014], at: [0, 0.945, -0.206], color: rose },
        ...blush(k, 0.175, 0.93, -0.125, '#ffb0c4', 0.9),
      ],
    },
    eyes: { at: [0.098, 1.0, -0.158], r: [0.074, 0.08, 0.05], yaw: 0.4, iris: '#27d07a', lid: tabby, open: 0.8 },
    mouth: { at: [0, 0.893, -0.186], w: 0.045, h: 0.045, pitch: 0.4, parts: k.mouth(0.1) },
    x: [
      { on: 'body', pivot: [0, 0.65, 0], parts: [                                  // what is in the jar goes round
        { g: k.lathe([[0.03, 0.602], [0.07, 0.632], [0.12, 0.662], [0.158, 0.68], [0.1605, 0.632], [0.15, 0.6]].reverse(), 16), color: shake }, ...fruit.map(([x, z, color], i) => ({ g: i % 2 ? k.rod(0.036, 0.036, 0.014, 9) : k.ball(8, 6), scale: i % 2 ? 1 : 0.033, at: [x * 1.25, 0.676, z * 1.25], rot: [0.5, i, 0.3], color })),
      ] },
      { on: 'body', pivot: [0, 0.38, 0.15], parts: [                               // a flex for a tail, with a plug
        { g: k.sweep([[0, 0.38, 0.14], [0, 0.4, 0.25], [0.04, 0.52, 0.31], [0.05, 0.68, 0.27], [0.02, 0.8, 0.31], [0.02, 0.9, 0.33]], t => 0.017, { steps: 16, sides: 6, up: [1, 0, 0] }), color: dark },
        { g: k.lathe([[0.001, 0], [0.026, 0.005], [0.05, 0.05], [0.05, 0.1], [0.04, 0.115], [0.001, 0.12]], 12), at: [0.02, 0.89, 0.33], color: rose }, ...pair(side => ({ g: k.rod(0.009, 0.009, 0.06, 6), at: [0.02 + side * 0.022, 1.03, 0.33], color: '#dfe6f5' })),
      ] },
    ],
    hand: () => [{ g: k.ball(10, 7), scale: [0.046, 0.05, 0.046], at: [0, -0.018, 0], color: cream }, { g: k.ball(7, 4), scale: [0.02, 0.018, 0.01], at: [0, -0.03, 0.04], color: rose, gloss: 0.5 }],
    foot: () => [{ g: k.ball(11, 7), scale: [0.052, 0.04, 0.072], at: [0, -0.004, -0.02], color: cream }, ...pair(side => ({ g: k.ball(6, 4), scale: [0.014, 0.015, 0.012], at: [side * 0.018, -0.012, -0.088], color: '#e9d3ae' }))],
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, [mash, flex] = p.x, whirr = max(run, s.launched, jw * pulse(joke, 0.12, 0.15, 0.6, 0.63)), after = jw * pulse(joke, 0.62, 0.66, 0.88, 0.96);
      s.spin = (s.spin ?? 0) + s.dt * (0.6 + 30 * whirr + 14 * taunt); mash.rot.y = s.spin; mash.scale.y = 1 + 0.5 * whirr; mash.rot.x = 0.12 * whirr * sin(t * 40);
      p.at.x += 0.011 * whirr * sin(t * 97); p.at.z += 0.008 * whirr * sin(t * 83); p.headY += 0.16 * whirr * sin(t * 71); p.headZ += 0.1 * whirr * sin(t * 89); p.wide += 0.14 * whirr; p.pupil -= 0.5 * whirr; p.yell = max(p.yell, 0.75 * whirr);
      // the tail stands on end
      flex.rot.x = -0.32 * whirr + 0.06 * sin(t * 2) * s.calm; flex.rot.z = 0.25 * sin(t * 1.7) * (1 - whirr) + 0.12 * whirr * sin(t * 60); flex.scale.y = 1 + 0.18 * whirr;
      p.dizzy = max(p.dizzy, after); p.headZ += 0.22 * after * sin(t * 5); p.at.x += 0.02 * after * sin(t * 5);
      p.headY += TAU * 3 * smooth(0.12, 0.8, s.tt) * (taunt > 0 ? 1 : 0);
    },
  };
}

/** 7 Tartarughino Pizzarello: pulls in his head and runs blind. */
function pizzaTurtle(k) {
  const green = '#8be04e', deep = '#4fae35', plate = '#ffe9a0', crust = '#e09a4a', brown = '#b86b25', cheese = '#ffd34d', sauce = '#ef3b22', basil = '#1f9d48', R = 0.375, C = [0, 0.7, 0.165], SLICE = [1.75, 0.8];
  /** Part of the pizza from angle a over da, all facing the back. The disc is modelled lying down and tipped up. */
  const pie = (a, da, n) => {
    const at = C, rot = [PI / 2 + 0.16, 0, 0], ring = (r0, r1, y, color, gloss = 0.7) => ({ g: k.lathe([[r0, y], [(r0 + r1) / 2, y + 0.006], [r1, y]].reverse(), n, a, da), at, rot, color, gloss });
    const bumps = k.warp(k.torus(R, 0.036, 6, n * 1.7, da).rotateX(PI / 2).rotateY(a - PI / 2 + da), v => { v.y *= 0.95 + 0.14 * sin(Math.atan2(v.x, v.z) * 11); });
    const arcs = [ring(0.002, R * 0.88, 0.034, cheese), ring(R * 0.86, R * 0.95, 0.03, sauce), { g: k.lathe([[0.002, -0.02], [R, -0.022]], n, a, da), at, rot, color: brown, gloss: 0.3 }, { g: bumps, at, rot, color: crust, gloss: 0.5 }];
    if (da < 6) for (const [edge, flip] of [[a, 1], [a + da, -1]]) arcs.push({ g: new k.THREE.PlaneGeometry(R, 0.055).translate(R / 2, 0.006, 0).rotateY(edge - PI / 2 + (flip < 0 ? 0 : 0)), at, rot, color: '#ffe9b8', gloss: 0.3 }, { g: new k.THREE.PlaneGeometry(R, 0.055).translate(-R / 2, 0.006, 0).rotateY(edge + PI / 2), at, rot, color: '#ffe9b8', gloss: 0.3 });
    return arcs;
  };
  const topping = (a, r, what) => { const at = [0, 0, 0], x = sin(a) * r * R, z = cos(a) * r * R, c = cos(PI / 2 + 0.16), s = sin(PI / 2 + 0.16), y = 0.046; at[0] = C[0] + x; at[1] = C[1] + y * c - z * s; at[2] = C[2] + y * s + z * c; return what(at, [PI / 2 + 0.16, 0, 0], a); };
  const salami = (at, rot) => [{ g: k.lathe([[0.001, 0.01], [0.056, 0.01], [0.066, -0.008]].reverse(), 12), at, rot, color: '#d2261c' }, ...[[0.02, 0.022], [-0.026, 0.008], [0.008, -0.03]].map(([x, z]) => ({ g: k.ball(5, 2), scale: [0.01, 0.01, 0.004], at: [at[0] + x, at[1] + z, at[2] + 0.011], color: '#ff8a72' }))];
  const leaf = (at, rot, a) => [{ g: k.ball(8, 5), scale: [0.028, 0.007, 0.05], at, rot: [rot[0], a * 2.3, 0], color: basil }];
  const olive = (at, rot) => [{ g: k.torus(0.021, 0.011, 5, 10), at, rot: [0, 0, 0], color: DARK }];
  const rest = SLICE[0] + SLICE[1];
  return {
    hip: 0.3, shoulder: [0.15, 0.62], arm: 0.145, limb: [0.044, 0.041, 0.056, 0.051], limbColors: [green, green, green, green], deep: 0.03, joke: 3.4, main: green, crouchLean: -0.75, duck: -0.05,
    body: [
      { g: k.ball(18, 11), scale: [0.19, 0.245, 0.14], at: [0, 0.545, 0.01], color: green },
      { g: k.warp(k.ball(16, 9), v => { v.z *= 1; }), scale: [0.15, 0.21, 0.06], at: [0, 0.545, -0.092], color: plate },
      ...[0.45, 0.545, 0.64].map(y => { const w = 0.15 * Math.sqrt(1 - ((y - 0.545) / 0.21) ** 2), d = 0.06 * w / 0.15; return { g: k.sweep([-0.92, -0.5, 0, 0.5, 0.92].map(x => [x * w, y, -0.092 - d * Math.sqrt(1 - x * x)]), 0.006, { steps: 7, sides: 4 }), color: '#d9a441', gloss: 0.4 }; }),
      { g: k.sweep([[0, 0.68, 0], [0, 0.8, -0.03], [0, 0.88, -0.06]], 0.092, { steps: 3, sides: 10, up: [0, 0, 1] }), color: green },
      // cheese that got away over the edge
      ...[[-0.3, 0.5, 0.05], [-0.16, 0.38, 0.08], [0.19, 0.4, 0.06], [0.31, 0.53, 0.045], [0.34, 0.8, 0.05], [-0.33, 0.83, 0.055]].map(([x, y, h], i) => ({ g: k.ball(8, 6), scale: [0.028 + (i % 2) * 0.01, h, 0.014], at: [x, y, 0.125 - (0.7 - y) * 0.16 - 0.012], color: cheese })),
    ],
    head: {
      pivot: [0, 0.77, -0.03], parts: [
        { g: k.warp(k.ball(22, 13), v => { if (v.y < 0) { v.x *= 1.06; v.z *= 1.06; v.y *= 0.88; } }), scale: [0.2, 0.19, 0.195], at: [0, 0.965, -0.07], color: green },
        ...[[0.05, 1.132, 0.0, 0.032], [-0.06, 1.12, 0.04, 0.026], [0.0, 1.115, 0.08, 0.022], [0.12, 1.07, 0.05, 0.022]].map(([x, y, z, r]) => ({ g: k.ball(8, 5), scale: [r, 0.008, r], at: [x, y + 0.012, z], rot: [(z + 0.07) * 4, 0, -x * 5], color: deep })),
        ...pair(side => ({ g: k.ball(5, 4), scale: [0.008, 0.006, 0.005], at: [side * 0.02, 0.965, -0.266], color: deep })), ...blush(k, 0.155, 0.915, -0.198, '#ff9c7a', 0.8),
      ],
    },
    eyes: { at: [0.092, 1.03, -0.212], r: [0.078, 0.088, 0.054], yaw: 0.4, iris: '#ff7a2e', lid: deep, open: 0.68 },
    mouth: { at: [0, 0.922, -0.267], w: 0.085, h: 0.055, pitch: 0.25, parts: k.mouth(0.36, { teeth: false }) },
    x: [
      { on: 'body', pivot: C, parts: [...pie(rest, TAU - SLICE[1], 22), ...topping(3.05, 0.6, salami), ...topping(4.1, 0.55, salami), ...topping(5.1, 0.64, salami), ...topping(6.15, 0.6, salami), ...topping(7.3, 0.62, salami), ...topping(3.6, 0.72, leaf), ...topping(5.6, 0.3, leaf), ...topping(6.75, 0.68, leaf), ...topping(3.4, 0.25, olive), ...topping(4.6, 0.75, olive), ...topping(5.65, 0.72, olive), ...topping(7.0, 0.27, olive)] },
      { on: 'body', pivot: C, parts: [...pie(SLICE[0], SLICE[1], 5), ...topping(SLICE[0] + SLICE[1] / 2, 0.62, salami), ...topping(SLICE[0] + SLICE[1] / 2, 0.3, olive)] },
      { on: 'body', link: true, parts: [{ g: k.sweep([[0, 0, 0], [0, 0.5, 0], [0, 1, 0]], t => 0.35 + 0.65 * abs(2 * t - 1) ** 2, { steps: 5, sides: 5, up: [0, 0, 1] }), color: cheese }] },
    ],
    hand: paw(k, green, 0.05), foot: () => [{ g: k.ball(11, 7), scale: [0.058, 0.044, 0.07], at: [0, -0.002, -0.016], color: green }, ...[-1, 0, 1].map(i => ({ g: k.ball(6, 4), scale: [0.013, 0.013, 0.012], at: [i * 0.028, -0.022, -0.078 + abs(i) * 0.008], color: plate }))],
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, [pizza, slice, string] = p.x, blind = max(run, 0);
      // head in, arms out, hoping for the best
      p.headUp -= 0.165 * blind; p.headAt.z += 0.075 * blind; p.look.y += 0.35 * blind; p.headX += 0.12 * blind;
      for (const i of [0, 1]) p.reach(i, run, 0.17 + 0.05 * sin(t * 9 + i * 2), 0.66 + 0.07 * sin(t * 11 + i * 3), -0.31);
      const wheel = 0.14 * run * s.legs + 0.04 * sin(t * 1.3) * s.calm + 0.5 * s.launched * sin(t * 20); pizza.rot.z += wheel; slice.rot.z += wheel;
      // a slice slides off, he notices, it was never gone
      const off = jw * smooth(0.06, 0.5, joke) * (1 - smooth(0.68, 0.71, joke)), mid = SLICE[0] + SLICE[1] / 2, dx = sin(mid), dy = -cos(mid);
      const jolt = 0.05 * run * max(0, sin(s.phase * TAU * 2)) + 0.1 * s.launched; slice.pos.x += dx * (0.17 * off + jolt); slice.pos.y += dy * (0.17 * off + jolt); slice.rot.z += 0.22 * off;
      if (off + jolt > 0.05) string.link(C[0] + dx * 0.24, C[1] + dy * 0.24, C[2] + 0.02, C[0] + dx * 0.24 + slice.pos.x, C[1] + dy * 0.24 + slice.pos.y, C[2] + 0.02, 0.03); else string.scale.setScalar(0);
      const seen = jw * pulse(joke, 0.44, 0.52, 0.64, 0.7), smug = jw * pulse(joke, 0.74, 0.79, 0.93, 0.98); p.headY -= 1.0 * seen; p.look.x -= 0.4 * seen; p.wide += 0.15 * seen; p.pupil -= 0.35 * seen; p.shut = max(p.shut, 0.5 * smug); p.yell = max(p.yell, 0.5 * seen); p.grin = smug;
      // spins on his crust
      const down = taunt * pulse(s.tt, 0.08, 0.2, 0.8, 0.94); p.rigX += PI / 2 * down; p.rigY -= 0.41 * down; p.rigYaw += TAU * 3 * smooth(0.16, 0.84, s.tt) * (taunt > 0 ? 1 : 0); p.headX -= 0.35 * down;
      if (down) for (const i of [0, 1]) { p.reach(i, down, 0.36, 0.72, -0.1); p.kick[i] += 0.12 * down; }
    },
  };
}

/** 8 Anatrino Ciabattino: every step claps. */
function slipperDuck(k) {
  const orange = '#ff9330', deep = '#ef6a12', bill = '#ffd400', felt = '#5a49e6', fluff = '#fdf6ff', sole = '#ffd0ea';
  const tuft = (r, seed = 0) => { const g = k.ball(8, 5), w = g.parameters.widthSegments; return k.warp(g, (v, i) => { const col = i % (w + 1) % w, row = floor(i / (w + 1)); v.multiplyScalar(r * ((col + row + seed) % 2 ? 1.14 : 0.9)); }); };
  // fluff all the way round the opening: over the instep, down both sides and along the heel
  const rim = Array.from({ length: 15 }, (_, i) => { const a = i / 15 * TAU, f = 0.5 + 0.5 * cos(a); return { g: tuft(0.062 + 0.014 * f, i), at: [sin(a) * 0.188, 0.37 + 0.225 * f ** 0.8, 0.29 - 0.3 * f], rot: [a, a * 2, 0], color: fluff, gloss: 0.12 }; });
  return {
    hip: 0.3, shoulder: [0.155, 0.7], arm: 0.13, limb: [0.036, 0.032, 0.036, 0.032], limbColors: [orange, orange, deep, deep], deep: 0.09, joke: 3.2, main: orange, crouchLean: -0.08,
    body: [
      { g: k.warp(k.ball(20, 12), v => { if (v.z > 0.2) v.y += 0.35 * (v.z - 0.2) ** 2; }), scale: [0.165, 0.2, 0.175], at: [0, 0.575, 0.13], color: orange },
      ...[-1, 0, 1].map(i => ({ g: k.sweep([[i * 0.03, 0.62, 0.26], [i * 0.055, 0.69, 0.335], [i * 0.075, 0.78, 0.35]], t => 0.042 * (1 - t) ** 0.6 + 0.005, { flat: 0.4, steps: 5, sides: 6 }), color: i ? deep : orange })),
    ],
    head: {
      pivot: [0, 0.84, 0], parts: [
        { g: k.ball(22, 13), scale: [0.178, 0.168, 0.172], at: [0, 1.03, -0.02], color: orange },
        { g: k.warp(k.ball(16, 7, 0, TAU, 0, PI * 0.56), v => { if (v.z < 0) { v.x *= 1 - 0.35 * v.z * -0.2; v.y *= 1 + 0.45 * v.z; v.y += 0.35 * v.z * v.z * v.z * -1; } }), scale: [0.088, 0.048, 0.145], at: [0, 0.975, -0.165], color: bill },
        ...pair(side => ({ g: k.ball(5, 3), scale: [0.007, 0.005, 0.01], at: [side * 0.024, 1.016, -0.205], color: '#b98400' })),
        ...[[-0.35, 0.09], [0.05, 0.13], [0.45, 0.1]].map(([a, h]) => ({ g: k.sweep([[a * 0.05, 1.18, 0], [a * 0.12, 1.18 + h * 0.6, 0.012], [a * 0.3, 1.18 + h, 0.05]], t => 0.026 * (1 - t) ** 0.6 + 0.004, { steps: 5, sides: 6, up: [0, 0, 1] }), color: deep })),
        ...blush(k, 0.14, 0.985, -0.128, '#ff6b6b', 0.9),
      ],
    },
    eyes: { at: [0.08, 1.075, -0.148], r: [0.064, 0.072, 0.045], yaw: 0.42, iris: '#2b6bff', lid: deep, open: 0.8 },
    mouth: { at: [0, 0.965, -0.13], jaw: true, parts: [{ g: k.warp(k.ball(14, 6, 0, TAU, PI * 0.45, PI * 0.55), v => { v.y *= 0.8; }), scale: [0.074, 0.03, 0.122], at: [0, 0.962, -0.16], color: '#ffae00' }, { g: k.ball(10, 5), scale: [0.05, 0.008, 0.09], at: [0, 0.963, -0.165], color: '#ff5c7a', gloss: 0.5 }] },
    x: [
      { on: 'body', pivot: [0, 0.29, -0.3], parts: [                               // the slipper, hinged at the toe
        { g: k.warp(k.pillow(0.6, 24, 6), v => { v.x *= 1 - 0.14 * v.z; }), scale: [0.205, 0.042, 0.4], at: [0, 0.285, -0.055], color: sole },
        { g: k.warp(k.pillow(0.6, 24, 4), v => { v.x *= 1 - 0.14 * v.z; }), scale: [0.211, 0.014, 0.408], at: [0, 0.285, -0.055], color: '#ff5fb0' },
        { g: k.warp(k.ball(24, 13), v => { if (v.y < 0) v.y *= 0.2; if (v.z > 0) v.z *= 0.35 + 0.5 * (1 - max(0, v.y)); }), scale: [0.198, 0.275, 0.365], at: [0, 0.315, -0.075], color: felt, gloss: 0.35 },
        ...rim, { g: tuft(0.075), at: [0, 0.555, -0.25], color: '#ff5fb0', gloss: 0.12 }, ...[[0.04, 0.03, -0.03], [-0.04, 0.02, -0.03], [0, -0.01, -0.06], [0.01, 0.05, 0.02]].map(([x, y, z], i) => ({ g: tuft(0.045, i), at: [x, 0.555 + y, -0.25 + z], color: i % 2 ? '#ff8fca' : '#ff5fb0', gloss: 0.12 })),
      ] },
      { on: 'body', link: true, parts: [{ g: k.lathe([[0.8, -0.3], [1.2, -0.12], [1.05, 0.2], [0.95, 0.55], [0.95, 1.0]], 14), color: orange }] },
    ],
    hand: () => [{ g: k.ball(10, 7), scale: [0.03, 0.088, 0.06], at: [0, -0.04, 0], color: orange }, ...[0, 1].map(i => ({ g: k.ball(7, 5), scale: [0.018, 0.05, 0.026], at: [0, -0.1 + i * 0.012, 0.022 + i * 0.026], rot: [-0.4, 0, 0], color: deep }))],
    foot: webbed(k, bill, 1.15),
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, [slipper, neck] = p.x, clap = abs(sin(s.phase * TAU)), flap = sin(t * 38);
      slipper.rot.x = (0.08 * s.move + 0.24 * run) * clap + 0.2 * s.air + 0.16 * taunt * abs(s.hips) + 0.5 * s.launched * (0.5 + 0.5 * flap); p.lean += 0.2 * run;
      // flaps hard enough to hover, almost
      for (const i of [0, 1]) { p.reach(i, max(run, s.air), 0.38, 0.72 + 0.24 * flap, 0.03); p.reach(i, taunt, 0.25, 0.74 + 0.08 * abs(s.hips), -0.02); }
      p.rigY += run * (0.03 + 0.02 * flap); p.headAt.z -= 0.07 * run; p.headUp += 0.05 * run; p.roll += 0.12 * s.legs * s.move;
      // periscope up, left, right, and down again
      const up = jw * pulse(joke, 0.08, 0.2, 0.74, 0.79), low = jw * pulse(joke, 0.75, 0.8, 0.9, 1); p.headUp += 0.17 * up - 0.1 * low; p.headY += up * (1.05 * pulse(joke, 0.24, 0.29, 0.42, 0.48) - 1.05 * pulse(joke, 0.48, 0.54, 0.66, 0.7)); p.wide += 0.12 * up * smooth(0.66, 0.7, joke); p.pupil -= 0.4 * jw * pulse(joke, 0.66, 0.7, 0.95, 1);
      p.at.x += 0.015 * taunt * sin(s.groove * 4);
      const h = p.headBase; neck.link(0, 0.68, 0.1, h.x, 0.93 + p.headUp, h.z - 0.01 + p.headAt.z, 0.092);
    },
  };
}

/** 9 Lumachino Cornettino: as fast as he can, which looks like it. */
function icecreamSnail(k) {
  const mint = '#6ff0dc', deep = '#1fb5b0', pale = '#dcfff4', cone = '#f0a650', ridge = '#b9661f', berry = '#ff6fae', vanilla = '#fff2c8', A = [0.02, 0.66, 0.12], D = [0.13, 0.86, 0.49], L = 0.6;
  const q = new k.THREE.Quaternion().setFromUnitVectors(new k.THREE.Vector3(0, 1, 0), new k.THREE.Vector3(...D).normalize()), e = new k.THREE.Euler().setFromQuaternion(q), rot = [e.x, e.y, e.z];
  const along = (x, y, z) => new k.THREE.Vector3(x, y, z).applyQuaternion(q).add(new k.THREE.Vector3(...A)).toArray();
  /** Waffle: colour by angle and height of the untilted cone. */
  const round = k.lathe([[1, 0], [1, 1]], 26).parameters.segments, inv = q.clone().invert(), waffle = (x, y, z) => { const v = new k.THREE.Vector3(x - A[0], y - A[1], z - A[2]).applyQuaternion(inv), a = floor((Math.atan2(v.x, v.z) + PI) / TAU * round + 0.01), h = floor((v.y - 0.15) / 0.092); return v.y < 0.15 || (a + h + 48) % 2 ? cone : ridge; };
  const drip = k.warp(k.ball(24, 9), v => { if (v.y < 0.12 && v.y > -0.75) { const a = Math.atan2(v.x, v.z); v.y -= 0.16 * (0.5 + 0.5 * sin(a * 6)) ; } });
  const rnd = i => { const v = sin(i * 127.1) * 43758.5; return v - floor(v); };
  const sprinkles = Array.from({ length: 20 }, (_, i) => { const a = i * 2.4, h = -0.55 + 1.05 * rnd(i), r = Math.sqrt(1 - h * h); return { g: k.capsule(0.007, 0.024, 5), at: along(sin(a) * r * 0.203, 0.015 + h * 0.165, cos(a) * r * 0.203), rot: [rnd(i + 9) * 3, rnd(i + 5) * 3, rnd(i + 2) * 3], color: ['#ffe14a', '#4dd6ff', '#ffffff', '#8a5cff'][i % 4] }; });
  return {
    hip: 0.29, shoulder: [0.115, 0.62], arm: 0.14, limb: [0.036, 0.033, 0.047, 0.043], limbColors: [mint, mint, mint, deep], deep: 0.02, joke: 3.2, main: mint,
    body: [
      { g: k.lathe([[0.001, 0.215], [0.1, 0.22], [0.15, 0.255], [0.158, 0.33], [0.142, 0.45], [0.118, 0.58], [0.1, 0.7], [0.098, 0.82], [0.001, 0.86]], 20), scale: [1.06, 1, 1], color: mint },
      { g: k.warp(k.ball(12, 12), v => { v.z -= 0.0; }), scale: [0.085, 0.24, 0.05], at: [0, 0.47, -0.108], rot: [-0.13, 0, 0], color: (x, y) => (floor((y - 0.2) / 0.036) % 2 ? pale : '#a8f5e6') },
      { g: k.sweep([[0, 0.3, 0.06], [0, 0.27, 0.2], [0, 0.29, 0.33], [0, 0.34, 0.4]], t => 0.105 * (1 - t) ** 0.8 + 0.006, { steps: 8, sides: 9, flat: 0.75 }), color: mint },
      { g: k.torus(0.105, 0.021, 6, 16), rot: [PI / 2 - 0.1, 0, 0], at: [0, 0.75, 0], color: deep },
    ],
    head: {
      pivot: [0, 0.78, 0], parts: [
        { g: k.warp(k.ball(22, 13), v => { if (v.z < 0) v.y *= 1 + 0.1 * v.z; }), scale: [0.175, 0.145, 0.175], at: [0, 0.875, -0.045], color: mint },
        ...blush(k, 0.132, 0.862, -0.158, '#ff9ec4', 0.8),
      ],
    },
    eyes: { at: [0.115, 1.115, -0.075], r: [0.078, 0.082, 0.074], yaw: 0.14, iris: '#ff5fa2', lid: deep, open: 0.62, stalk: true },
    mouth: { at: [0, 0.872, -0.228], w: 0.07, h: 0.058, pitch: 0.1, parts: k.mouth(0.25) },
    x: [
      { on: 'body', pivot: A, parts: [
        { g: k.lathe([[0.195, 0.085], [0.212, 0.1], [0.212, 0.135], [0.196, 0.15], ...[1, 2, 3, 4, 5, 6].map(i => [0.196 - 0.031 * i, 0.15 + i * 0.092]), [0.001, 0.1 + L + 0.03]], 26), at: A, rot, color: waffle, gloss: 0.35 },
        { g: k.torus(0.205, 0.02, 6, 22), at: along(0, 0.1, 0), rot: new k.THREE.Euler().setFromQuaternion(q.clone().multiply(new k.THREE.Quaternion().setFromAxisAngle(new k.THREE.Vector3(1, 0, 0), PI / 2))).toArray().slice(0, 3), color: cone, gloss: 0.35 },
        { g: drip, scale: [0.2, 0.165, 0.2], at: along(0, 0.015, 0), rot, color: berry }, { g: k.ball(18, 10), scale: [0.176, 0.14, 0.176], at: along(0, -0.085, 0), rot, color: vanilla }, ...sprinkles,
      ] },
      ...[-1, 1].map(() => ({ on: 'head', link: true, parts: [{ g: k.lathe([[1.5, -0.06], [1.12, 0.18], [0.9, 0.5], [0.95, 0.95]], 9), color: mint }] })),
      { on: 'body', pivot: [0, 0, 0], parts: [{ g: k.lathe([[0.001, 0.05], [0.008, 0.028], [0.019, 0.0], [0.016, -0.016], [0.001, -0.022]].reverse(), 9), color: berry }] },
    ],
    hand: paw(k, mint, 0.046), foot: shoe(k, deep, pale, 0.95),
    act(p, s) {
      const { run, taunt, t, joke, jw } = s, [shell, left, right, drop] = p.x, fright = max(run, s.launched, 0.6 * s.air);
      p.stride = mix(1, 0.5, s.move);                                              // tiny, frantic steps
      shell.rot.x = 0.05 * sin(t * 1.6) * s.calm + 0.1 * s.move * sin(s.phase * TAU * 2) + 0.18 * run; shell.rot.z = 0.1 * run * sin(s.phase * TAU) + 0.16 * taunt * s.hips;
      p.lean -= 0.1 * run;
      for (const i of [0, 1]) p.reach(i, run, 0.19, 0.66 + 0.05 * sin(t * 30 + i * PI), -0.24);
      // the eyes have a life of their own
      const cross = jw * pulse(joke, 0.5, 0.58, 0.8, 0.88), wander = jw * pulse(joke, 0.04, 0.12, 0.46, 0.54);
      for (const i of [0, 1]) {
        const side = i ? 1 : -1, o = p.eyeAt[i], a = t * 3 + i * 2.4;
        o.x = side * (0.012 * sin(t * 1.1 + i) + 0.03 * fright) + 0.03 * wander * sin(a) - side * 0.025 * cross + 0.05 * taunt * sin(s.groove + i * PI);
        o.y = 0.012 * sin(t * 1.7 + i * 2) + 0.11 * fright + 0.09 * wander * sin(a * 0.8) + 0.06 * taunt * cos(s.groove + i * PI) - 0.13 * s.crouch - 0.05 * cross; o.z = 0.03 * sin(t * 1.4 + i) * s.calm + 0.1 * run + 0.02 * sin(t * 33 + i) * fright;
        p.eyeLook[i].x += wander * 0.75 * sin(a * 1.3 + i * 3) + side * 0.95 * cross; p.eyeLook[i].y += wander * 0.35 * cos(a);
        (i ? right : left).link(side * 0.062, 0.965, -0.055, side * 0.115 + o.x, 1.085 + o.y, -0.07 + o.z, 0.029);
      }
      p.shut = max(p.shut, 0.35 * jw * pulse(joke, 0.88, 0.91, 0.97, 1)); p.headZ += 0.14 * cross;
      const d = (t * (0.28 + 0.9 * run)) % 1; drop.scale.setScalar(smooth(0, 0.35, d) * (d < 0.8 ? 1 : 0)); drop.pos.set(-0.1, 0.5 - 0.42 * max(0, (d - 0.4) / 0.4) ** 2, 0.27);
    },
  };
}

export const MODELS = [telephoneCrab, bananaPenguin, pineappleFrog, lightbulbFish, toasterOctopus, watermelonPig, blenderCat, pizzaTurtle, slipperDuck, icecreamSnail];
export { EYE_GAIN };
