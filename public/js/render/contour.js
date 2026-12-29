// Outline of what is left of a thin skin (plaster, ceiling, roof tiles): marching triangles over a jittered lattice,
// chained to loops and triangulated by ear cutting. Large untouched areas cost next to nothing.
import { ShapeUtils, Vector2 } from '../../vendor/three.module.min.js';

const dice = (a, b, k) => { const v = Math.sin(a[0] * 12.9898 + a[1] * 78.233 + b[0] * 37.719 + k * 4.581) * 43758.5453; return v - Math.floor(v); };
/**
 * cols x rows cells; f = value per node, (cols + 1) x (rows + 1) (> 0 = skin); cell(c, r) -> false where there never was any (openings);
 * pos(c, r) -> [u, v] of a node; eps = bends smaller than this are straightened, from 0.2 on small scraps and holes are left out as well. fine = keep the small triangles (for bent surfaces).
 * Returns { tris: [[u,v],[u,v],[u,v]]..., rim: [[u0,v0,u1,v1]]... } (rim: skin on the left).
 */
export function contour(cols, rows, f, cell, pos, eps = 0.004, fine = false) {
  const W = cols + 1, pts = new Map(), next = new Map(), rim = [], tris = [];
  let whole = true;
  for (let i = 0; i < f.length; i++) if (f[i] <= 0) { whole = false; break; }
  const P = i => { let p = pts.get(i); if (!p) pts.set(i, p = pos(i % W, (i / W) | 0)); return p; };
  const X = (a, b) => {                                    // where the outline crosses an edge
    if (a > b) [a, b] = [b, a];
    const key = -1 - (a * 8 + (b - a === 1 ? 0 : b - a === W ? 1 : b - a === W + 1 ? 2 : 3));
    if (!pts.has(key)) { const p = P(a), q = P(b), t = Math.min(0.92, Math.max(0.08, f[a] / (f[a] - f[b]))); pts.set(key, [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    return key;
  };
  const link = (a, b, torn) => { if (a === b) return; P(a); P(b); const n = next.get(a); if (n) n.push([b, torn]); else next.set(a, [[b, torn]]); };
  const side = (a, b) => { const A = f[a] > 0, B = f[b] > 0; if (A && B) link(a, b); else if (A) link(a, X(a, b)); else if (B) link(X(a, b), b); };
  const tri = (a, b, c) => {                               // counter-clockwise; adds the piece of outline inside it
    const A = f[a] > 0, B = f[b] > 0, C = f[c] > 0, n = A + B + C;
    if (n === 0) return;
    if (n === 3) { if (fine) tris.push([P(a), P(b), P(c)]); return; }
    const i = n === 1 ? (A ? 0 : B ? 1 : 2) : (A ? B ? 2 : 1 : 0), v = [a, b, c], p = v[i], q = v[(i + 1) % 3], r = v[(i + 2) % 3], x = X(p, q), y = X(p, r);
    if (fine) { const o = pts.get(x), e = pts.get(y); if (n === 1) { tris.push([P(p), o, e]); rim.push([...o, ...e]); } else { tris.push([o, P(q), P(r)], [o, P(r), e]); rim.push([...e, ...o]); } return; }
    if (n === 1) link(x, y, true); else link(y, x, true);
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!cell(c, r)) continue;
    const a = c + r * W, b = a + 1, d = a + W, e = d + 1;
    if (!whole || fine) { if ((c + r) & 1) { tri(a, b, e); tri(a, e, d); } else { tri(a, b, d); tri(b, e, d); } }
    if (fine) continue;
    if (r === 0 || !cell(c, r - 1)) side(a, b);
    if (c === cols - 1 || !cell(c + 1, r)) side(b, e);
    if (r === rows - 1 || !cell(c, r + 1)) side(e, d);
    if (c === 0 || !cell(c - 1, r)) side(d, a);
  }
  if (fine) return { tris, rim };
  const low = pos(0, 0), high = pos(cols, rows), within = (v, a, b) => Math.min(b, Math.max(a, v));
  const least = eps > 0.2 ? 0.07 : 0, outer = [], holes = [], area = l => { let a = 0; for (let i = 0, j = l.length - 1; i < l.length; j = i++) a += l[j][0] * l[i][1] - l[i][0] * l[j][1]; return a / 2; };
  for (const start of next.keys()) while (next.get(start)?.length) {      // chain to loops
    const loop = []; let at = start, guard = 0;
    do { const n = next.get(at); if (!n?.length) break; const [to, torn] = n.pop(); loop.push([pts.get(at), torn]); at = to; } while (at !== start && guard++ < 5000);
    const out = [];                                         // [point, is the way to the next one torn?]
    for (let i = 0; i < loop.length; i++) {
      const [q, torn] = loop[i], o = (out.at(-1) ?? loop.at(-1))[0], s = loop[(i + 1) % loop.length][0], dx = s[0] - o[0], dy = s[1] - o[1], l = Math.hypot(dx, dy);
      const same = !!torn === !!(out.at(-1) ?? loop.at(-1))[1];
      if (same && out.length && l > 1e-9 && Math.abs((q[0] - o[0]) * dy - (q[1] - o[1]) * dx) < l * (torn ? eps : 1e-6)) continue;
      out.push([q, torn]);
    }
    if (out.length < 3) continue;
    if (eps >= 0.05) for (let i = out.length - 1; i >= 0; i--) {              // so much has been straightened that a long slope would look sawn: it gets teeth, few and uneven
      const [a, torn] = out[i], b = out[(i + 1) % out.length][0], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), n = Math.min(9, Math.round(l / 0.3)); if (!torn || n < 2) continue;
      const teeth = []; for (let k = 1; k < n; k++) { const t = (k + 0.7 * (dice(a, b, k) - 0.5)) / n, d = (k & 1 ? -1 : 1) * (0.03 + 0.1 * dice(b, a, k)); teeth.push([[within(a[0] + dx * t - dy / l * d, low[0], high[0]), within(a[1] + dy * t + dx / l * d, low[1], high[1])], torn]); }
      out.splice(i + 1, 0, ...teeth);
    }
    const l = out.map(e => e[0]), a = area(l); if (Math.abs(a) < least) continue;
    out.forEach(([p, torn], i) => { if (torn) rim.push([...p, ...out[(i + 1) % out.length][0]]); });
    if (a > 0.004) outer.push({ l, a, holes: [] }); else if (a < -0.0005) holes.push(l);
  }
  const inside = (p, l) => { let k = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > p[1]) !== (l[j][1] > p[1]) && p[0] < (l[j][0] - l[i][0]) * (p[1] - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) k = !k; return k; };
  for (const h of holes) { let best = null; for (const o of outer) if (inside(h[0], o.l) && (!best || o.a < best.a)) best = o; best?.holes.push(h); }
  for (const o of outer) {
    if (o.l.length === 4 && !o.holes.length) { tris.push([o.l[0], o.l[1], o.l[2]], [o.l[0], o.l[2], o.l[3]]); continue; }
    const v = l => l.map(p => new Vector2(p[0], p[1])), all = [o.l, ...o.holes].flat();
    let sum = 0; for (const t of ShapeUtils.triangulateShape(v(o.l), o.holes.map(v))) { const q = t.map(i => all[i]); tris.push(q); sum += Math.abs(area(q)); }
    // outlines that touch or cross after straightening confuse the ear cutter: then every corner stays, and in the last resort every small triangle
    if (Math.abs(sum - o.a - o.holes.reduce((n, h) => n + area(h), 0)) > 0.01 + o.a * 0.002) return contour(cols, rows, f, cell, pos, eps > 0.002 ? 0.001 : eps, eps <= 0.002);
  }
  return { tris, rim };
}
/** Cut triangles along the horizontal line v = h: [below, above]. */
export function split(tris, h) {
  const low = [], high = [];
  for (const t of tris) {
    if (t.every(p => p[1] >= h - 1e-6)) high.push(t); else if (t.every(p => p[1] <= h + 1e-6)) low.push(t);
    else for (const [out, sign] of [[low, 1], [high, -1]]) {
      const poly = [];
      for (let i = 0; i < 3; i++) {
        const p = t[i], q = t[(i + 1) % 3], a = (h - p[1]) * sign, b = (h - q[1]) * sign;
        if (a >= 0) poly.push(p);
        if (a * b < 0) { const k = a / (a - b); poly.push([p[0] + (q[0] - p[0]) * k, h]); }
      }
      for (let i = 2; i < poly.length; i++) out.push([poly[0], poly[i - 1], poly[i]]);
    }
  }
  return [low, high];
}
