// How a kid of forty centimetres' arm length handles the arsenal: deadly serious. Numbers only; kids.js puts them on the bones.
import { ITEM, ARMS } from '../shared/arms.js';
import { TAU, clamp01, mix, smooth, easeOut } from './anim.js';

const { sin, abs, exp } = Math;
/** How long one use of a thing shows, in ms. The caller hands over pose.kick = (time since the use) / KICK_MS[item]. */
export const KICK_MS = { [ITEM.GLOCK]: 300, [ITEM.SHOTGUN]: ARMS[ITEM.SHOTGUN].sitMs, [ITEM.BAZOOKA]: ARMS[ITEM.BAZOOKA].spinMs, [ITEM.FLASH]: 420, [ITEM.CLAYMORE]: 800, [ITEM.BEARTRAP]: 800, [ITEM.BRICKS]: 700, [ITEM.CLOCK]: 700 };
export const SET_DOWN = new Set([ITEM.CLAYMORE, ITEM.BEARTRAP, ITEM.BRICKS, ITEM.CLOCK]);

/**
 * ready = aiming or on guard, run = weapon at the side while he runs without aiming. at = where the grip is, metres above the floor, front -Z;
 * turn = pitch, yaw, roll of the thing; aim = how much it follows the pitch of his look (about the shoulders); twist, lean, roll = of the chest; head = pitch, yaw, tilt;
 * shift = of the head, to the side; right, left = where the hands are, in the space of the model; free = the left hand lets go (0 .. 1).
 */
export const HOLD = {
  [ITEM.GLOCK]: {
    right: [0.004, -0.03, 0.03], left: [-0.026, -0.055, 0.012],
    ready: { at: [0.325, 0.79, -0.34], turn: [0, 0.03, 0], aim: 1, twist: -0.8, lean: -0.08, shift: -0.05, head: [0.04, 0.0, 0.1], free: 0 },
    run: { at: [0.33, 0.74, -0.2], turn: [1.05, 0, -0.16], aim: 0, twist: 0, lean: 0, head: [0, 0, 0], free: 1 },
  },
  [ITEM.SHOTGUN]: {
    right: [0.012, -0.01, 0.085], left: [-0.045, -0.022, -0.35],
    ready: { at: [0.315, 0.55, -0.1], turn: [0.02, 0.05, 0], aim: 1, twist: -0.62, lean: -0.08, head: [0, 0, 0.06], free: 0 },
    run: { at: [0.1, 0.46, -0.2], turn: [0.2, 0.95, 0], aim: 0, twist: -0.1, lean: 0, head: [0, 0, 0], free: 0 },
  },
  [ITEM.BAZOOKA]: {
    right: [0, -0.165, 0.0], left: [-0.01, -0.165, -0.26],
    ready: { at: [0.285, 0.765, -0.05], turn: [0, 0, 0], aim: 0.9, twist: -0.5, lean: 0.03, shift: -0.055, head: [0, 0, 0.3], free: 0 },
    run: { at: [0.285, 0.75, 0.0], turn: [0.16, 0, 0.08], aim: 0, twist: -0.35, lean: -0.05, shift: -0.055, head: [0, 0, 0.3], free: 0 },
  },
  [ITEM.FLASH]: {
    right: [0, -0.02, 0], left: [-0.05, 0.075, 0],
    ready: { at: [0.335, 0.83, -0.12], turn: [0.25, 0, -0.2], aim: 0.3, twist: 0.35, lean: 0.03, head: [0, -0.25, 0], free: 0.86 },
    run: { at: [0.29, 0.6, -0.08], turn: [0.2, 0, -0.2], aim: 0, twist: 0, lean: 0, head: [0, 0, 0], free: 1 },
  },
  [ITEM.CLAYMORE]: {
    right: [0.2, 0.17, 0.045], left: [-0.2, 0.17, 0.045],
    ready: { at: [0.2, 0.48, -0.335], turn: [0, -0.12, 0], aim: 0.2, twist: -0.4, lean: 0.06, head: [-0.16, 0, 0], free: 0 },
    run: { at: [0, 0.44, -0.32], turn: [0.15, 0, 0], aim: 0, twist: 0, lean: 0, head: [0, 0, 0], free: 0 },
  },
  [ITEM.BEARTRAP]: {
    right: [0.3, 0.02, 0], left: [-0.3, 0.02, 0],
    ready: { at: [0.16, 0.58, -0.38], turn: [0.12, -0.15, 0], aim: 0.15, twist: -0.3, lean: 0.16, head: [0.12, 0.22, 0], free: 0 },
    run: { at: [0, 0.6, -0.38], turn: [0.1, 0, 0], aim: 0, twist: 0, lean: 0.05, head: [0.05, 0, 0], free: 0 },
  },
  [ITEM.BRICKS]: {
    right: [0.14, 0.03, -0.04], left: [-0.14, 0.03, -0.04],
    ready: { at: [0.17, 0.365, -0.315], turn: [0.08, -0.35, 0], aim: 0, twist: -0.45, lean: 0.13, head: [0, 0, 0.12], free: 0 },
    run: { at: [0, 0.36, -0.32], turn: [0.1, 0, 0], aim: 0, twist: 0, lean: 0.05, head: [0, 0, 0.1], free: 0 },
  },
  [ITEM.CLOCK]: {
    right: [0.135, 0.16, 0], left: [-0.135, 0.16, 0],
    ready: { at: [0.27, 0.5, -0.29], turn: [0.12, -0.2, 0], aim: 0.2, twist: -0.5, lean: 0.03, head: [0, 0, 0], free: 0 },
    run: { at: [0, 0.4, -0.31], turn: [0.12, 0, 0], aim: 0, twist: 0, lean: 0, head: [0, 0, 0], free: 0 },
  },
};
const NOTHING = { sit: 0, spin: 0, squat: 0, throwing: 0 };

/** Everything about holding `item` at this moment. a = aiming 0 .. 1, k = kick (-1 = nothing going on), pitch = of his look, legs = -1 .. 1 of the walk. */
export function stance(item, a, k, pitch, legs, clock, out = {}) {
  const h = HOLD[item], { ready: R, run: U } = h, m = (p, q) => mix(q, p, a);
  Object.assign(out, NOTHING, { right: h.right, left: h.left, free: m(R.free, U.free), twist: m(R.twist, U.twist), lean: m(R.lean, U.lean), headX: m(R.head[0], U.head[0]), headY: m(R.head[1], U.head[1]), headZ: m(R.head[2], U.head[2]), aim: m(R.aim, U.aim) * pitch, shift: m(R.shift ?? 0, U.shift ?? 0), hidden: false, shock: 0, slide: 0, back: 0 });
  out.at = [0, 1, 2].map(i => m(R.at[i], U.at[i])); out.turn = [0, 1, 2].map(i => m(R.turn[i], U.turn[i]));
  out.at[1] += 0.012 * sin(clock * 2.3) + 0.018 * abs(legs) * (1 - 0.6 * a); out.turn[2] += 0.05 * legs * (1 - 0.7 * a);
  if (item === ITEM.BRICKS) out.turn[2] += 0.07 * sin(clock * 1.7) + 0.08 * legs;                                 // the tower sways
  if (k < 0 || k >= 1) return out;
  const jolt = exp(-k * (item === ITEM.GLOCK ? 4 : 7)) * (1 - smooth(0.6, 1, k)), ms = k * KICK_MS[item];
  if (item === ITEM.GLOCK) { out.turn[0] += 0.9 * jolt * smooth(0, 0.08, k); out.at[1] += 0.08 * jolt; out.at[2] += 0.09 * jolt; out.lean += 0.42 * jolt; out.slide = smooth(0, 0.12, k) * (1 - smooth(0.55, 1, k)); out.shock = 0.5 * jolt; }
  else if (item === ITEM.SHOTGUN) {
    const up = smooth(0, 0.1, k) * (1 - smooth(0.25, 0.5, k));
    out.sit = smooth(0.03, 0.2, k) * (1 - smooth(0.8, 1, k)); out.flung = up; out.turn[0] += 1.0 * up + 0.35 * out.sit; out.at[1] += 0.12 * up - 0.03 * out.sit; out.at[2] += 0.1 * up + 0.03 * out.sit; out.lean += 0.45 * up + 0.12 * out.sit; out.shock = 1 - smooth(0.6, 0.9, k); out.twist *= 1 - 0.6 * out.sit;
  } else if (item === ITEM.BAZOOKA) {
    const on = smooth(0, 0.07, k) * (1 - smooth(0.86, 1, k)); out.spin = on; out.turned = -2 * TAU * easeOut(clamp01(k * 1.06)) ** 1.15; out.turn[0] += 0.4 * jolt; out.at[2] += 0.1 * jolt; out.lean += 0.1 * on; out.shock = 1 - smooth(0.75, 1, k); out.dizzy = smooth(0.3, 0.6, k);
  } else if (item === ITEM.FLASH) {
    const wind = smooth(0, 0.18, k) * (1 - smooth(0.2, 0.42, k)), go = smooth(0.2, 0.42, k) * (1 - smooth(0.7, 1, k));
    out.at = [mix(out.at[0], 0.24, go), out.at[1] + 0.16 * wind + 0.05 * go, out.at[2] + 0.22 * wind - 0.3 * go]; out.twist += 0.3 * wind - 0.95 * go; out.lean += 0.12 * wind - 0.35 * go; out.free = 1; out.hidden = k > 0.36; out.throwing = Math.max(wind, go);
  } else {                                                                                                          // set it down, pat it twice, look professional
    out.squat = smooth(0, 0.22, k) * (1 - smooth(0.78, 1, k)); out.hidden = true; out.pat = ms / 1000 * 21;
  }
  return out;
}
export const holdable = item => item in HOLD;
