// What lies under a finger, and where the signs go that say what a tap does. Pure geometry: no DOM, no three.js, no rules.
// view = { w, h, eye: { x, y, z }, ray(px, py) -> [dx, dy, dz] of length 1, project(x, y, z) -> { x, y } in px or null behind the lens,
//          far(dir) -> metres to the first solid thing along it, mine(dir) -> metres to the own figure or Infinity }
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const RADIUS = { finger: 24, mouse: 8 };
export const SIGN = { best: 22, plank: 18, more: 16, ring: 46, edge: 26, touch: 24, near: 40, at: 0.45, over: 0.1 };      // px: radii, from the edge, and how near a finger has to come (near = if nothing else is there); shares of the screen: how far down at the edge, how far the free thumb reaches over the middle
const SKIN = 0.12, INSET = 0.7;              // metres a thing's own surface may lie before its box; how far out the points are at which it is looked for

/** The finger itself and eight points around it. */
export const tapRays = (view, x, y, r) => [[0, 0], ...Array.from({ length: 8 }, (_, i) => [r * Math.cos(i * Math.PI / 4), r * Math.sin(i * Math.PI / 4)])].map(([dx, dy]) => view.ray(x + dx, y + dy));

/** Metres along the ray to a box { x0, x1, y0, y1, z0, z1 }, 0 from inside, Infinity if it misses. */
export function rayBox(b, o, d) {
  let t0 = 0, t1 = Infinity;
  for (const [p, v, lo, hi] of [[o.x, d[0], b.x0, b.x1], [o.y, d[1], b.y0, b.y1], [o.z, d[2], b.z0, b.z1]]) {
    if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return Infinity; continue; }
    const a = (lo - p) / v, c = (hi - p) / v;
    t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  }
  return t0 <= t1 ? t0 : Infinity;
}
/** The same for a figure { x, y (feet), z, r, h }, an upright cylinder. */
export function rayFigure(f, o, d) {
  const ox = o.x - f.x, oz = o.z - f.z, a = d[0] ** 2 + d[2] ** 2, b = ox * d[0] + oz * d[2], q = b * b - a * (ox * ox + oz * oz - f.r * f.r);
  if (a < 1e-9 || q < 0) return Infinity;
  const s = Math.sqrt(q), lo = d[1] ? [(f.y - o.y) / d[1], (f.y + f.h - o.y) / d[1]].sort((p, r) => p - r) : o.y >= f.y && o.y <= f.y + f.h ? [-Infinity, Infinity] : [1, 0];
  const t0 = Math.max(0, (-b - s) / a, lo[0]), t1 = Math.min((-b + s) / a, lo[1]);
  return t0 <= t1 ? t0 : Infinity;
}

const toward = (o, p) => { const v = [p.x - o.x, p.y - o.y, p.z - o.z], l = Math.hypot(...v) || 1; return { dir: v.map(k => k / l), dist: l }; };
const angle = (d, o, p) => { const { dir } = toward(o, p); return Math.acos(clamp(d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2], -1, 1)); };
/** Is anything of that figure in plain sight of the lens? */
export const seesFigure = (view, f) => [0.15, 0.55, 0.9].some(k => { const { dir, dist } = toward(view.eye, { x: f.x, y: f.y + f.h * k, z: f.z }); return view.far(dir) >= dist - f.r; });

/** The sign a finger at (x, y) is on, or null. */
export const signAt = (signs, x, y, least = SIGN.touch) => signs.map(s => ({ s, d: Math.hypot(x - s.x, y - s.y) })).filter(q => q.d <= Math.max(least, q.s.r)).sort((p, q) => p.d - q.d)[0]?.s ?? null;

/**
 * What a finger at (x, y) means, the first that fits: a sign, a figure, a thing. signs = what placeSigns gave last; things = thingsWithin, hit = null:
 * only its sign can be touched; figures = whom it may mean; thingsFirst: with empty hands the furniture comes before him; exact: only the finger's middle
 * counts for large things, because the floor beside them means something, too.
 * -> { by: 'sign' | 'figure' | 'thing' | 'open', thing, figure, dir (of the finger itself) }
 */
export function pickAt(view, x, y, { signs = [], things = [], figures = [], thingsFirst = false, exact = false, radius = RADIUS.finger }) {
  const rays = tapRays(view, x, y, radius), [dir] = rays, { eye } = view, none = { by: 'open', thing: null, figure: null, dir };
  const on = signAt(signs, x, y);
  if (on) return { ...none, by: 'sign', thing: on.thing };
  const figure = () => {
    const f = figures.filter(q => rays.some(d => rayFigure(q, eye, d) < Infinity) && seesFigure(view, q)).map(q => ({ q, a: angle(dir, eye, { x: q.x, y: q.y + q.h * 0.55, z: q.z }) })).sort((p, q) => p.a - q.a)[0];
    return f && { ...none, by: 'figure', figure: f.q };
  };
  const thing = () => {
    const solid = things.filter(c => c.hit), first = (list, by) => list.map(c => ({ c, k: by(c) })).filter(q => q.k < Infinity).sort((p, q) => p.k - q.k)[0]?.c;
    const touched = c => rays.some(d => rayBox(c.hit, eye, d) < Infinity), off = c => angle(dir, eye, { x: (c.hit.x0 + c.hit.x1) / 2, y: (c.hit.y0 + c.hit.y1) / 2, z: (c.hit.z0 + c.hit.z1) / 2 });
    const c = first(solid.filter(q => q.small && touched(q)), off) ?? first(solid, q => rayBox(q.hit, eye, dir)) ?? (exact ? null : first(solid.filter(touched), off));
    return c && { ...none, by: 'thing', thing: c };
  };
  return (thingsFirst ? thing() ?? figure() : figure() ?? thing()) ?? none;
}

/**
 * The world runs past under a finger that is on its way: nobody can take back a tap because something has moved in the last 100 ms. So what was there a moment ago counts, too.
 * pick = what pickAt says now, past = [{ t, signs, eye, ray }] of the last pictures, oldest first, now = the clock of their t, signs and things as for pickAt.
 * near: a finger beside a sign, on nothing else, means the sign. -> pick or a better one
 */
export const SEEN = { blind: 100, ms: 300 };
export function recall(pick, x, y, { past, now, signs = [], things = [], near = false, exact = false, radius = RADIUS.finger }) {
  const old = past.filter(q => q.t <= now && now - q.t <= SEEN.ms).reverse(), here = thing => things.find(c => c.key === thing.key), sign = thing => ({ ...pick, by: 'sign', thing, figure: null });
  const was = (from, least) => { for (const q of old) if (now - q.t >= from) { const s = signAt(q.signs, x, y, least), thing = s && here(s.thing); if (thing) return thing; } return null; };
  if (pick.by === 'figure') return pick;
  if (pick.by === 'sign') {
    const then = old.find(q => now - q.t >= SEEN.blind), on = then && signAt(then.signs, x, y); if (!then || on?.thing.key === pick.thing.key) return pick;
    const thing = was(SEEN.blind); return thing ? sign(thing) : pick;                             // that sign has only just jumped there
  }
  const thing = was(0); if (thing) return sign(thing);
  if (pick.by !== 'open') return pick;
  for (const q of old) { const p = pickAt(q, x, y, { things, exact, radius }); if (p.thing) return { ...pick, by: 'thing', thing: p.thing }; }
  const beside = near ? signAt(signs, x, y, SIGN.near)?.thing ?? was(0, SIGN.near) : null;
  return beside ? sign(beside) : pick;
}

/** Points of a thing that a sign could hang on, the best one first. */
function points({ hit: b, sign, spots }) {
  if (!b) return spots ?? [sign];
  const at = (lo, hi, k) => (lo + hi) / 2 + (hi - lo) / 2 * INSET * k, out = [sign];
  for (const y of [1, -1]) for (const x of [-1, 1]) for (const z of [-1, 1]) out.push({ x: at(b.x0, b.x1, x), y: at(b.y0, b.y1, y), z: at(b.z0, b.z1, z) });
  return out;
}

/**
 * At most two signs: the best thing, and a plank to nail something shut or else one more thing. Each hangs where the thing can really be seen; if the best
 * one cannot be seen, its sign sits at the edge of the screen on that side. blocked(x, y, r): there is something of the HUD.
 * free = the half the walking thumb leaves free, 1 right, -1 left, or 0 while that thumb is up: the best sign keeps to it.
 * was = the result of the last picture: a sign stays on its point as long as that will do. Cheap enough for every frame.
 * -> [{ thing, x, y (px), r, size: 'best' | 'plank' | 'more', edge: -1 | 0 | 1 (which way the arrow points), at: which of its points }]
 */
export function placeSigns(view, things, { blocked = () => false, yaw = 0, free = 0, most = 2, was = [] } = {}) {
  const { w, h, eye } = view, out = [], mid = w * (0.5 - free * SIGN.over);
  const inHalf = x => !free || (x - mid) * free >= 0;
  const spot = (thing, r, keep) => {
    let second = null; const all = points(thing), old = was.find(q => q.thing.key === thing.key)?.at ?? 0, order = old > 0 && old < all.length ? [old, ...all.keys()] : [...all.keys()];
    for (const i of order) {
      const p = all[i];
      const s = view.project(p.x, p.y, p.z);
      if (!s || s.x < r || s.x > w - r || s.y < r || s.y > h - r || blocked(s.x, s.y, r) || out.some(q => Math.hypot(q.x - s.x, q.y - s.y) < q.r + r + 8)) continue;
      const { dir, dist } = toward(eye, p), near = thing.hit ? Math.min(dist, rayBox(thing.hit, eye, dir)) : dist - 0.3;
      if (view.far(dir) + SKIN < near) continue;
      const at = { x: s.x, y: s.y, at: i };
      if (view.mine(dir) > near && (!keep || inHalf(s.x))) return at;               // not on his own back, and not under the walking thumb, if there is a choice
      second ??= at;
    }
    return second;
  };
  const [best] = things; if (!best) return out;
  const at = spot(best, SIGN.best, true), dx = best.sign.x - eye.x, dz = best.sign.z - eye.z, side = dx * Math.cos(yaw) - dz * Math.sin(yaw) < 0 ? -1 : 1;
  if (at && inHalf(at.x)) out.push({ thing: best, ...at, r: SIGN.best, size: 'best', edge: 0 });
  else {
    const x = free && side !== free ? mid : side < 0 ? SIGN.edge : w - SIGN.edge, y = at?.y ?? h * SIGN.at;
    out.push({ thing: best, x, y: [0, 0.12, -0.12, 0.24, -0.24, 0.36].map(k => y + k * h).find(v => v > SIGN.best && v < h - SIGN.best && !blocked(x, v, SIGN.best)) ?? y, r: SIGN.best, size: 'best', edge: at && free ? -free : side, at: at?.at ?? 0 });
  }
  const add = (thing, r, size) => { const p = thing && out.length < most && spot(thing, r, false); if (p) out.push({ thing, ...p, r, size, edge: 0 }); };
  add(things.find(c => c.kind === 'plank' && c !== best), SIGN.plank, 'plank');
  for (const c of things) if (c !== best && c.kind !== 'plank' && out.length < most) { const n = out.length; add(c, SIGN.more, 'more'); if (out.length > n) break; }
  return out;
}
