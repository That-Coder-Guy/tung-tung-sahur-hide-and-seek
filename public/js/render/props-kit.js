// Small things that several models share.
import { LOUD, WHITE, INK, CHROME } from './world-look.js';

export { LOUD, WHITE, INK, CHROME };
export const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];
export const TONGUE = '#ff5c8a', GUMS = '#5c1240';

/** A high-top sneaker about 0.3 m long at size 1, toe towards -Z, heel at the origin. */
export function sneaker(g, x, y, z, color, s = 1, ry = 0) {
  g.at(x, y, z, { ry, s }, () => {
    g.paint(WHITE); g.loft(0, 0, -0.11, [[0, 0.13, 0.31, 0.055], [0.045, 0.14, 0.32, 0.06]]);
    g.ball(0, 0.05, -0.21, 0.063, 0.045, 0.058, 8);
    g.paint(color); g.ball(0, 0.05, -0.12, 0.062, 0.075, 0.12, 8); g.loft(0, 0.04, -0.02, [[0, 0.12, 0.14, 0.05], [0.13, 0.12, 0.13, 0.05]]);
    if (!g.simple) { g.paint(WHITE); for (let i = 0; i < 3; i++) g.box(0, 0.1 + i * 0.026, -0.155 + i * 0.03, 0.075, 0.012, 0.014, 0); g.paint(LOUD.yellow); g.ball(0.055, 0.115, -0.02, 0.012, 0.03, 0.03, 6); }
  });
}
/** Open mouth with a row of teeth, facing -Z, curved upwards at the corners; (x, y) = middle of its upper edge. */
export function grin(g, x, y, z, w, h, teeth, { bend = 0.12, lower = false, tooth = 0.45 } = {}) {
  const n = g.simple ? 6 : 10, up = t => bend * t * t, deep = t => h * Math.sqrt(Math.max(0, 1 - t * t * 0.9));
  g.paint(GUMS);
  for (let i = 0; i < n; i++) { const a = -1 + i / n * 2, b = -1 + (i + 1) / n * 2, p = (t, k) => [x + t * w / 2, y + up(t) - k * deep(t), z]; g.quad(p(b, 1), p(a, 1), p(a, 0), p(b, 0)); }
  g.paint('#ffffff');
  for (const low of lower ? [0, 1] : [0]) for (let i = 0; i < teeth; i++) {
    const c = (i + 0.5) / teeth * 1.86 - 0.93, W = 0.42 / teeth * w, base = y + up(c) - low * deep(c), t = (low ? 1 : -1) * tooth * deep(c), [a, b] = low ? [base, base + t] : [base + t, base];
    g.box(x + c * w / 2, a, z - 0.012, W * 2, b - a, 0.03, 0.0, 'k');
  }
}
/** Curled ends, facing -Z; side 0 = the whole thing, +1 or -1 = one half that starts at x. */
export function moustache(g, x, y, z, s = 1, side = 0) {
  g.paint(INK);
  for (const k of side ? [side] : [-1, 1]) g.tube([[x + k * 0.01 * s, y, z], [x + k * 0.1 * s, y - 0.035 * s, z - 0.012], [x + k * 0.22 * s, y - 0.02 * s, z], [x + k * 0.3 * s, y + 0.06 * s, z], [x + k * 0.27 * s, y + 0.12 * s, z]], [0.045, 0.055, 0.036, 0.018, 0.006].map(r => r * s), 7);
}
export function rubberDuck(g, x, y, z, ry = 0.8) {
  g.at(x, y, z, { ry }, () => { g.paint(LOUD.yellow); g.ball(0, 0.03, 0, 0.06, 0.045, 0.085, 8); g.ball(0, 0.1, -0.045, 0.04, 0.04, 0.04, 8); g.paint('#ff7a1f'); g.ball(0, 0.095, -0.09, 0.02, 0.009, 0.022, 5); g.paint(INK); for (const s of [-1, 1]) g.ball(s * 0.032, 0.115, -0.066, 0.008, 0.008, 0.006, 4); });
}
/** Glass column in which something slowly changes its mind. Shines by itself. */
export function lavaLamp(g, glow, halo, x, y, z, color, s = 1) {
  g.paint(CHROME); g.lathe(x, y, z, [[0.06 * s, 0], [0.036 * s, 0.09 * s], [0.055 * s, 0.13 * s]], 10); g.lathe(x, y + 0.38 * s, z, [[0.036 * s, 0], [0.022 * s, 0.05 * s], [0.002, 0.052 * s]], 10);
  const c = glow.paint(color).c; glow.paint(c.map(v => v * 1.1 + 0.08)); glow.lathe(x, y + 0.13 * s, z, [[0.055 * s, 0], [0.06 * s, 0.06 * s], [0.036 * s, 0.25 * s]], 10);
  if (!glow.simple) { glow.paint([2.3, 1.9, 0.7]); for (const [q, h, r] of [[0.012, 0.2, 0.052], [-0.012, 0.3, 0.045]]) glow.ball(x + q * s, y + h * s, z, r * s, r * 1.25 * s, r * s, 7); }
  halo?.(x, y + 0.24 * s, z, 0.55 * s, c.map(v => v * 0.2 + 0.02));
}
export const CARDBOARD = '#eab072';
