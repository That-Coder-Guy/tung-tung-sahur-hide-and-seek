// Modelling clay for the kids: smooth primitives, bent tubes, soft cloth with patterns printed on it, big eyes, and the one-mesh
// assembly with a bone and a gloss value per vertex. three.js is passed in once, through kit(THREE).
import { TAU, bake, clamp01, mix, lathe as turned } from './anim.js';

export const EYE_GAIN = 1.32;
export const pair = fn => [-1, 1].flatMap(fn);

/** detail scales the segment counts: 1 = close-up. rough = for far away: pictures become blots, coats have no lining. */
export function kit(THREE, detail = 1, rough = false) {
  const n = (count, least = 3) => Math.max(Math.min(count, least), Math.round(count * detail));
  const ball = (w = 12, h = 8, ...arc) => new THREE.SphereGeometry(1, n(w, 6), n(h, 4), ...arc);
  const lathe = (profile, segments = 16, ...arc) => turned(THREE, profile, n(segments, 7), ...arc);
  const torus = (r, tube, around = 6, along = 18, ...arc) => new THREE.TorusGeometry(r, tube, n(around, 5), n(along, 8), ...arc);
  const rod = (r1, r2, h, sides = 10) => new THREE.CylinderGeometry(r1, r2, h, sides);

  /** Unit cube with round edges: e = 1 is a ball, 0.3 a cushion with flat sides. */
  function pillow(e = 0.35, w = 20, h = 12, eDown = e) {
    const g = ball(w, h), { position: P, normal: N } = g.attributes, pw = (v, k) => Math.sign(v) * Math.abs(v) ** k;
    for (let i = 0; i < P.count; i++) {
      const y = P.getY(i), c = Math.sqrt(Math.max(0, 1 - y * y)), cu = c ? P.getX(i) / c : 0, su = c ? P.getZ(i) / c : 0;
      P.setXYZ(i, pw(c, eDown) * pw(cu, e), pw(y, eDown), pw(c, eDown) * pw(su, e));
      const nx = pw(c, 2 - eDown) * pw(cu, 2 - e), ny = pw(y, 2 - eDown), nz = pw(c, 2 - eDown) * pw(su, 2 - e), l = Math.hypot(nx, ny, nz) || 1;
      N.setXYZ(i, nx / l, ny / l, nz / l);
    }
    return g;
  }
  /** Move every vertex: fn(v) changes the vector in place. */
  function warp(g, fn) {
    const P = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) { fn(v.fromBufferAttribute(P, i), i); P.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals();
    const N = g.attributes.normal, at = new Map(), key = i => `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    for (let i = 0; i < P.count; i++) { const k = key(i), sum = at.get(k); if (sum) sum.add(v.fromBufferAttribute(N, i)); else at.set(k, new THREE.Vector3().fromBufferAttribute(N, i)); }
    for (let i = 0; i < P.count; i++) { v.copy(at.get(key(i))).normalize(); N.setXYZ(i, v.x, v.y, v.z); }              // no crease where the ends of a sheet meet
    return g;
  }
  /** Tube along points; r(t) = radius, flat = thickness across `up` relative to the width. Quads in pairs of triangles, as bake wants. */
  function sweep(points, r, { flat = 1, sides = 6, steps = 8, up = [0, 1, 0] } = {}) {
    sides = Math.ceil(n(sides, 4) / 2) * 2; steps = n(steps, 4);
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), position = [], index = [];
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), c = new THREE.Vector3(), radius = typeof r === 'number' ? () => r : r;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      curve.getPoint(t, c); curve.getTangent(t, T);
      if (!i) N.crossVectors(T, B.set(...up)); else N.addScaledVector(T, -N.dot(T));
      N.normalize(); B.crossVectors(N, T);
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TAU, x = Math.cos(a) * radius(t), y = Math.sin(a) * radius(t) * flat;
        position.push(c.x + N.x * x + B.x * y, c.y + N.y * x + B.y * y, c.z + N.z * x + B.z * y);
        if (i < steps) { const p = i * sides + k, q = i * sides + (k + 1) % sides; index.push(p, p + sides, q, q, p + sides, q + sides); }
      }
    }
    for (const [ring, t] of [[0, 0], [steps, 1]]) {              // round ends: one point a little further out
      curve.getPoint(t, c); curve.getTangent(t, T); c.addScaledVector(T, (ring ? 0.6 : -0.6) * radius(t) * flat);
      const tip = position.length / 3; position.push(c.x, c.y, c.z);
      for (let k = 0; k < sides; k++) { const p = ring * sides + k, q = ring * sides + (k + 1) % sides; ring ? index.push(q, p, tip) : index.push(p, q, tip); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setIndex(index); g.computeVertexNormals();
    return g;
  }
  /**
   * Cloth (and anything else round): a skin over rings = [[x, y, z, half width, half depth], ...], two or more, usually from the bottom up.
   * sub = rows per gap between rings, fold(t, a, sides) = waves in it, arc(t) => [from, to] leaves a gap (the front is at a = -PI / 2, the right at 0).
   * Returns { g, at(t, a, lift) } like skull(); t counts rings, at() is a point on the surface for print() and pelt(). metric: metres per unit.
   */
  function cloth(rings, { sides = 16, sub = 2, fold = null, arc = null, lining = false, metric = [1, 1, 1] } = {}) {
    rings = rings.map(r => (r.length < 5 ? [...r, r[3]] : r)); sides = n(sides, 6); sub = Math.max(1, Math.round(sub * Math.min(1, detail * 1.25)));
    const rows = (rings.length - 1) * sub, position = [], index = [], last = rings.length - 1, V = () => new THREE.Vector3(), T = V(), N = V(), B = V(), was = V(), frames = [];
    const ring = t => {                                         // Catmull-Rom through all five numbers
      const i = Math.min(last - 1, Math.max(0, Math.floor(t))), k = t - i, P = j => rings[Math.min(last, Math.max(0, j))], [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
      return b.map((v, j) => { const m0 = (c[j] - a[j]) / 2, m1 = (d[j] - v) / 2, e = c[j] - v; return v + k * (m0 + k * (3 * e - 2 * m0 - m1 + k * (m0 + m1 - 2 * e))); });
    };
    for (let r = 0; r <= rows; r++) {
      const t = r / sub, c = ring(t), p = ring(Math.max(0, t - 0.05)), q = ring(Math.min(last, t + 0.05)), i = Math.min(last - 1, Math.floor(t));
      T.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize(); B.set(...[0, 1, 2].map(k => rings[i + 1][k] - rings[i][k])).normalize();
      if (T.dot(B) < 0.3) T.copy(B);
      if (r && T.dot(was) < 0) T.negate();                       // a cuff that turns back into its sleeve: the ring must not turn over
      was.copy(T);
      if (!r) N.crossVectors(T, B.set(0, 0, 1)); else N.addScaledVector(T, -N.dot(T));
      N.normalize(); B.crossVectors(N, T);
      frames.push({ c, N: N.clone(), B: B.clone() });
    }
    const spot = (r, t, a, out) => { const { c, N, B } = frames[r], k = fold ? fold(t, a, sides) : 1, x = Math.cos(a) * c[3] * k, y = Math.sin(a) * (c[4]) * k; return out.set(c[0] + N.x * x + B.x * y, c[1] + N.y * x + B.y * y, c[2] + N.z * x + B.z * y); };
    const cols = arc ? sides + 1 : sides, v = V();
    for (let r = 0; r <= rows; r++) for (let i = 0; i < cols; i++) {
      const t = r / sub, [a0, a1] = arc ? arc(t) : [0, TAU]; spot(r, t, mix(a0, a1, i / sides), v); position.push(v.x, v.y, v.z);
      if (r < rows && i < sides) { const p = r * cols + i, q = r * cols + (i + 1) % cols; index.push(p, p + cols, q, q, p + cols, q + cols); }
    }
    const g = new THREE.BufferGeometry();
    if (lining && !rough) { const m = position.length / 3; position.push(...position); for (let i = 0, all = index.length; i < all; i += 3) index.push(index[i] + m, index[i + 2] + m, index[i + 1] + m); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setIndex(index); g.computeVertexNormals();
    const point = (t, a, out) => { const f = Math.min(rows, Math.max(0, t * sub)), r = Math.min(rows - 1, Math.floor(f)); spot(r, r / sub, a, out); return out.lerp(spot(r + 1, (r + 1) / sub, a, v2), f - r); }, v2 = V();
    return { g, ...surface(point, metric) };
  }
  /** A head: ball with radii r around c, bent by shape(v). t = height as an angle from -PI / 2 (chin) to PI / 2 (crown); it is open above t = top. */
  function skull(c, r, shape, w = 24, h = 11, top = 0.8) {
    const bend = v => { shape(v); return v.set(c[0] + v.x * r[0], c[1] + v.y * r[1], c[2] + v.z * r[2]); };
    return { g: warp(ball(w, h, 0, TAU, Math.PI / 2 - top, Math.PI / 2 + top), v => bend(v)), ...surface((t, a, out) => bend(out.set(Math.cos(t) * Math.cos(a), Math.sin(t), Math.cos(t) * Math.sin(a))), [1, 1, 1]) };
  }
  function surface(point, metric) {
    const V = () => new THREE.Vector3(), da = V(), dt = V(), p = V(), D = 0.02;
    /** The point (in out), the way out (in normal) and how many metres one step of a and of t is. */
    const at = (t, a, lift = 0, out = V(), normal = V()) => {
      point(t, a, p); point(t, a + D, da).sub(p); point(t + D, a, dt).sub(p);
      if (dt.lengthSq() < 1e-10) point(t - D, a, dt).sub(p).negate();
      normal.crossVectors(dt, da).normalize();
      out.copy(p).addScaledVector(normal, lift / metric[0]);
      return { out, normal, da: Math.hypot(da.x * metric[0], da.y * metric[1], da.z * metric[2]) / D, dt: Math.hypot(dt.x * metric[0], dt.y * metric[1], dt.z * metric[2]) / D };
    };
    return { at };
  }
  /**
   * Prints pictures onto a surface. spots = [[picture, t, a, size, turn], ...]; a picture = [{ fan: [[u, v], ...], c: [u, v], color, rim }] or
   * [{ strip: [[u, v], [u, v], ...], color }] with u to the right and v up in -1 .. 1, later ones on top; rim = colour of its edge if it fades. One part for assemble().
   */
  function print(on, spots, { lift = 0.0028, gloss = 0 } = {}) {
    const position = [], normal = [], color = [], index = [], c = new THREE.Color(), P = new THREE.Vector3(), N = new THREE.Vector3();
    for (const [picture, t, a, size, turn = 0] of spots) {
      const { da, dt } = on.at(t, a), co = Math.cos(turn) * size, si = Math.sin(turn) * size;
      (rough ? blot(picture) : picture).forEach(({ fan, strip, c: mid = [0, 0], color: css, rim = css }, layer) => {
        const first = position.length / 3, area = strip ? 1 : fan.reduce((s, [x, y], i) => { const [x2, y2] = fan[(i + 1) % fan.length]; return s + x * y2 - x2 * y; }, 0);
        (strip ?? [mid, ...fan]).forEach(([u, v], i) => {
          on.at(t + (u * si + v * co) / dt, a - (u * co - v * si) / da, lift + layer * 0.0014, P, N);
          position.push(P.x, P.y, P.z); normal.push(N.x, N.y, N.z); c.set(i ? rim : css); color.push(c.r, c.g, c.b);
        });
        if (strip) for (let i = first; i + 3 < position.length / 3; i += 2) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
        else for (let i = 0; i < fan.length; i++) { const p = first + 1 + i, q = first + 1 + (i + 1) % fan.length; index.push(first, area > 0 ? p : q, area > 0 ? q : p); }
      });
    }
    const g = new THREE.BufferGeometry();
    for (const [key, data] of [['position', position], ['normal', normal], ['color', color]]) g.setAttribute(key, new THREE.Float32BufferAttribute(data, 3));
    g.setIndex(index);
    return { g, painted: true, gloss };
  }
  /** A picture as seen from far away: its largest patch of colour, with four corners. */
  function blot(picture) {
    const area = ({ fan }) => (fan ? Math.abs(fan.reduce((s, [x, y], i) => { const [x2, y2] = fan[(i + 1) % fan.length]; return s + x * y2 - x2 * y; }, 0)) : 0), big = picture.reduce((a, b) => (area(b) > area(a) ? b : a));
    if (!big.fan) return picture.slice(-1);               // a band: the inner one
    const r = Math.sqrt(area(big) / 4), [x, y] = big.fan.reduce(([a, b], [u, v]) => [a + u / big.fan.length, b + v / big.fan.length], [0, 0]);
    return [{ ...big, strip: [[x - r, y], [x, y - r], [x, y + r], [x + r, y]], fan: undefined }];
  }
  /** Hair or a felt patch lying on a surface between the angles a0 and a1: low(k) and high(k) = its edges as t, lift(k, j) = thickness, k and j from 0 to 1. */
  function pelt(on, [a0, a1], low, high, lift, cols = 14, rows = 4) {
    cols = n(cols, 6); rows = n(rows, 2);
    const position = [], index = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const k = i / cols, h = j / rows, { out } = on.at(mix(low(k, i), high(k, i), h), mix(a0, a1, k), lift(k, h, i));
      position.push(out.x, out.y, out.z);
      if (i < cols && j < rows) { const p = j * (cols + 1) + i; index.push(p, p + cols + 1, p + 1, p + 1, p + cols + 1, p + cols + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setIndex(index); g.computeVertexNormals();
    return g;
  }
  /** Flat outline with a thickness and soft rim; its face looks towards -Z. */
  function slab(outline, depth, bevel = 0.012, detail = 5) {
    const s = new THREE.Shape(); outline(s);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: detail });
    return g.translate(0, 0, -depth / 2);
  }
  /** Screaming half moon, 2 wide, bent backwards by `curve` at the corners, with a tongue and a row of teeth; gap = a milk tooth is missing. */
  function mouth(curve = 0.2, { teeth = true, gap = false, dark = '#5b0f24', tongue = '#ff6f86' } = {}) {
    const moon = new THREE.Shape(), t = new THREE.Shape(), bent = (s, z, n = 7) => warp(new THREE.ShapeGeometry(s, n).rotateY(Math.PI), v => { v.z = z + curve * v.x * v.x; });
    moon.moveTo(-1, 0); moon.quadraticCurveTo(0, -0.7, 1, 0); moon.bezierCurveTo(0.95, -1.5, -0.95, -1.5, -1, 0);
    t.absarc(0, -0.8, 0.31, 0, TAU);
    const parts = [{ g: bent(moon, 0), color: dark, gloss: 0 }, { g: bent(t, -0.02, 9), color: tongue, gloss: 0.5 }];
    if (teeth) parts.push({ g: warp(new THREE.PlaneGeometry(1.24, 0.2, 4, 1).rotateY(Math.PI), v => { v.y += -0.43 + 0.35 * v.x * v.x; v.z = -0.03 + curve * v.x * v.x; }), color: '#ffffff', gloss: 0.3, gain: EYE_GAIN });
    if (gap) parts.push({ g: new THREE.PlaneGeometry(0.24, 0.24).rotateY(Math.PI).translate(-0.12, -0.42, -0.045), color: dark, gloss: 0 });
    return parts;
  }
  /** Eyeball, pupil and lid in units of the eye. The pupil sits around -Z. */
  const eyeball = () => [{ g: (rough ? new THREE.SphereGeometry(1, 9, 2, 0, TAU, 0, Math.PI * 0.55) : ball(15, 4, 0, TAU, 0, Math.PI * 0.55)).rotateX(-Math.PI / 2), color: '#ffffff', gain: EYE_GAIN, gloss: 1 }];
  function pupil(iris) {
    const cap = (r, lift, w = 14, h = 2) => { const a = Math.asin(r); return new THREE.SphereGeometry(1, n(w, 7), h, 0, TAU, 0, a).rotateX(-Math.PI / 2).scale(1, 1, 1 + lift); };
    if (rough) return [[0.62, 0.02, 9, iris, 1], [0.42, 0.04, 6, '#0b0410', 1], [0.2, 0.06, 4, '#ffffff', 1.8]].map(([r, lift, w, color, gain], i) => ({ g: new THREE.SphereGeometry(1, w, 1, 0, TAU, 0, Math.asin(r)).rotateX(-Math.PI / 2).scale(1, 1, 1 + lift), rot: i > 1 ? [0.27, 0.27, 0] : [0, 0, 0], color, gain, gloss: i > 1 ? 0 : 0.4 }));
    return [
      { g: cap(0.62, 0.025, 16), color: '#1a0b1f' }, { g: cap(0.55, 0.036, 16), color: iris }, { g: cap(0.42, 0.06, 13), color: '#0b0410' },
      { g: cap(0.18, 0.071, 9, 1), rot: [0.27, 0.27, 0], color: '#ffffff', gain: 1.8, gloss: 0 }, { g: cap(0.09, 0.067, 6, 1), rot: [-0.3, -0.27, 0], color: '#ffffff', gain: 1.5, gloss: 0 },
    ].map(p => ({ ...p, gloss: 0 }));                                   // the glints are modelled; a painted one would lie across them
  }
  /** Half a shell over the eye, with a dark edge so that a shut eye reads as one. */
  const lid = color => (rough ? [{ g: new THREE.SphereGeometry(1, 9, 2, 0, TAU, 0, Math.PI / 2), color, gloss: 0.02 }] : [{ g: ball(14, 4, 0, TAU, 0, Math.PI / 2), color, gloss: 0.02 }, { g: new THREE.SphereGeometry(1.03, n(14, 9), 1, Math.PI, Math.PI, Math.PI / 2 - 0.13, 0.19), color: `#${new THREE.Color(color).multiplyScalar(0.12).getHexString()}`, gloss: 0 }]);

  /**
   * groups = [{ bone, parts, pivot }] -> one geometry with aBone and aGloss. parts as for bake(), plus gloss (0 matt .. 1 wet, default 0),
   * gain (brightness) and instead of color either tint: (x, y, z, i) => css for soft colours per vertex or painted: true, colours are in the geometry. What faces down is a little darker.
   */
  function assemble(groups) {
    const data = { position: [], normal: [], color: [], aBone: [], aGloss: [] }, index = [], kept = [], c = new THREE.Color();
    const add = (g, bone, pivot, gloss, gain, tint, pic) => {
      const first = data.aBone.length, { position: P, normal: N, color: C } = g.attributes;
      for (let i = 0; i < P.count; i++) {
        const k = gain * (0.9 + 0.12 * N.getY(i));
        if (tint) c.set(tint(P.getX(i), P.getY(i), P.getZ(i), i)); else c.setRGB(C.getX(i), C.getY(i), C.getZ(i), THREE.LinearSRGBColorSpace);
        data.position.push(P.getX(i) - pivot[0], P.getY(i) - pivot[1], P.getZ(i) - pivot[2]); data.normal.push(N.getX(i), N.getY(i), N.getZ(i));
        data.color.push(c.r * k, c.g * k, c.b * k); data.aBone.push(bone); kept.push(!!pic); data.aGloss.push(clamp01(gloss));
      }
      for (const i of g.index ? g.index.array : P.array.keys()) if (g.index || i < P.count) index.push(first + i);
      g.dispose();
    };
    const m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion();
    for (const { bone, parts, pivot = [0, 0, 0] } of groups) {
      const sorted = new Map();
      for (const p of parts) {
        const { gloss = 0, gain = 1, tint, painted } = p, key = `${gloss}:${gain}`;
        if (tint) {
          const k = p.scale ?? 1, size = new THREE.Vector3(...(Array.isArray(k) ? k : [k, k, k]));
          add(p.g.applyMatrix4(m.compose(new THREE.Vector3(...(p.at ?? [0, 0, 0])), q.setFromEuler(e.set(...(p.rot ?? [0, 0, 0]))), size)), bone, pivot, gloss, gain, tint);
        } else if (painted) add(p.g, bone, pivot, gloss, gain, null, true); else sorted.set(key, [...(sorted.get(key) ?? []), p]);
      }
      for (const [key, list] of sorted) add(bake(THREE, list), bone, pivot, ...key.split(':').map(Number));
    }
    const out = new THREE.BufferGeometry();
    for (const key in data) out.setAttribute(key, new THREE.Float32BufferAttribute(data[key], key.startsWith('a') ? 1 : 3));
    out.setIndex(index); out.userData.pictures = kept;
    return out;
  }
  return { THREE, detail, ball, lathe, torus, rod, pillow, warp, sweep, slab, cloth, skull, print, pelt, mouth, eyeball, pupil, lid, assemble };
}

/**
 * The same shape with fewer triangles: vertices of one part and one colour that are closer together than a cell become one, and what collapses is gone.
 * size(bone, vertex) = [x, y, z], how large a unit of this part is in metres, or null for vertices that stay; at most `most` triangles come out.
 */
export function simplify(THREE, geometry, size, most) {
  const { position: P, color: C, aBone: B } = geometry.attributes, I = geometry.index.array, count = P.count, names = Object.keys(geometry.attributes);
  const attempt = cell => {
    const at = new Map(), of = new Int32Array(count), groups = [], index = [], seen = new Set();
    for (let v = 0; v < count; v++) {
      const bone = B ? B.getX(v) : 0, unit = size(bone, v);
      if (!unit) { of[v] = groups.length; groups.push([v]); continue; }
      const [x, y, z] = unit, step = (A, i, k, off) => Math.round(A[i](v) * k + off);
      const key = [bone, step(P, 'getX', x / cell, 0.13), step(P, 'getY', y / cell, 0.21), step(P, 'getZ', z / cell, 0.17), step(C, 'getX', 2.2, 0), step(C, 'getY', 2.2, 0), step(C, 'getZ', 2.2, 0)].join();
      let to = at.get(key);
      if (to === undefined) { at.set(key, to = groups.length); groups.push([]); }
      groups[to].push(v); of[v] = to;
    }
    for (let i = 0; i < I.length; i += 3) {
      const a = of[I[i]], b = of[I[i + 1]], c = of[I[i + 2]];
      if (a === b || b === c || a === c) continue;
      const low = Math.min(a, b, c), key = low === a ? `${a},${b},${c}` : low === b ? `${b},${c},${a}` : `${c},${a},${b}`;
      if (!seen.has(key)) { seen.add(key); index.push(a, b, c); }
    }
    return { groups, index };
  };
  let lo = 0.003, hi = 0.12, best = null;
  for (let i = 0; i < 7; i++) { const cell = Math.sqrt(lo * hi), got = attempt(cell); if (got.index.length / 3 <= most) { best = got; hi = cell; } else lo = cell; }
  best ??= attempt(hi);
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const A = geometry.attributes[name], n = A.itemSize, data = new Float32Array(best.groups.length * n);
    best.groups.forEach((g, i) => {
      for (let j = 0; j < n; j++) { let sum = 0; for (const v of g) sum += A.array[v * n + j]; data[i * n + j] = sum / g.length; }
      if (name !== 'normal') return;
      const l = Math.hypot(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]), up = l < 0.01;                      // two sides that cancel out: up is as good as any
      for (let j = 0; j < 3; j++) data[i * 3 + j] = up ? (j === 1 ? 1 : 0) : data[i * 3 + j] / l;
    });
    out.setAttribute(name, new THREE.Float32BufferAttribute(data, n));
  }
  out.setIndex(best.index); out.boundingSphere = geometry.boundingSphere;
  return out;
}
