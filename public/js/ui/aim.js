// A little help for Sahur on touch screens, where a thumb is not a mouse. It only knows brainrots he can see on his screen.
import { SWING, angDiff, clamp } from '../shared/constants.js';

const REACH = 7, NEAR = 0.16, WIDE = 0.45;                   // metres; radians off the middle: where looking gets slower, how far help goes
const FOLLOW = 0.5, STRIKE = 5;                              // radians a second: while a thumb is steering, and just after a swing

/**
 * kids = [{ x, z }] in plain sight. steering = a thumb looks around or walks, striking = the bat is on its way.
 * @returns { slow: factor for the thumb's turning, turn: radians to add to the yaw now }
 */
export function assist({ x, z, yaw }, kids, { dt, steering, striking }) {
  let best = null;
  for (const k of kids) {
    const d = Math.hypot(k.x - x, k.z - z), off = angDiff(Math.atan2(-(k.x - x), -(k.z - z)), yaw), wide = striking ? WIDE * 1.8 : WIDE;
    if (d > REACH || d < 0.3 || Math.abs(off) > wide || (striking && d > SWING.range + 1.2)) continue;
    const score = Math.abs(off) + d * 0.05;
    if (!best || score < best.score) best = { score, off, d };
  }
  if (!best) return { slow: 1, turn: 0 };
  const { off } = best, near = clamp(1 - Math.abs(off) / NEAR, 0, 1), speed = striking ? STRIKE : steering ? FOLLOW * (1 - Math.abs(off) / WIDE) : 0;
  return { slow: 1 - 0.45 * near, turn: clamp(off, -speed * dt, speed * dt) };
}
