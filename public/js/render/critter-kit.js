// Modelling clay for the creatures: smooth primitives, bent tubes, big eyes, and the one-mesh assembly with a bone and a
// gloss value per vertex. three.js is passed in once, through kit(THREE).
import { TAU, bake, clamp01, lathe as turned } from './anim.js';

export const EYE_GAIN = 1.32;
export const pair = fn => [-1, 1].flatMap(fn);

/** detail scales the segment counts: 1 = close-up. */
export function kit(THREE, detail = 1) {
  const n = (count, least = 3) => Math.max(Math.min(count, least), Math.round(count * detail));
  const ball = (w = 12, h = 8, ...arc) => new THREE.SphereGeometry(1, n(w, 6), n(h, 4), ...arc);
  const lathe = (profile, segments = 16, ...arc) => turned(THREE, profile, n(segments, 7), ...arc);
  const torus = (r, tube, around = 6, along = 18, ...arc) => new THREE.TorusGeometry(r, tube, n(around, 5), n(along, 8), ...arc);
  const capsule = (r, length, sides = 7) => new THREE.CapsuleGeometry(r, length, 1, sides);
  const cone = (r, h, sides = 10) => new THREE.ConeGeometry(r, h, sides);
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
  /** Turn a shell inside out: seen from anywhere only its far wall shows, which reads as glass around whatever is inside. */
  function inside(g) {
    const { index, attributes: { normal: N } } = g, a = index.array;
    for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]];
    for (let i = 0; i < N.array.length; i++) N.array[i] *= -1;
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
        if (i < steps) { const p = i * sides + k, q = i * sides + (k + 1) % sides; index.push(p, q, p + sides, q, q + sides, p + sides); }
      }
    }
    for (const [ring, t] of [[0, 0], [steps, 1]]) {              // round ends: one point a little further out
      curve.getPoint(t, c); curve.getTangent(t, T); c.addScaledVector(T, (ring ? 0.6 : -0.6) * radius(t) * flat);
      const tip = position.length / 3; position.push(c.x, c.y, c.z);
      for (let k = 0; k < sides; k++) { const p = ring * sides + k, q = ring * sides + (k + 1) % sides; ring ? index.push(p, q, tip) : index.push(q, p, tip); }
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
  /** Screaming half moon, 2 wide, bent backwards by `curve` at the corners, with a tongue and two front teeth. */
  function mouth(curve = 0.2, { teeth = true, dark = '#5b0f24', tongue = '#ff6f86' } = {}) {
    const moon = new THREE.Shape(), t = new THREE.Shape(), bent = (s, z, n = 7) => warp(new THREE.ShapeGeometry(s, n).rotateY(Math.PI), v => { v.z = z + curve * v.x * v.x; });
    moon.moveTo(-1, 0); moon.quadraticCurveTo(0, -0.28, 1, 0); moon.bezierCurveTo(0.95, -1.3, -0.95, -1.3, -1, 0);
    t.absarc(0, -0.86, 0.42, 0, TAU);
    const parts = [{ g: bent(moon, 0), color: dark, gloss: 0 }, { g: bent(t, -0.02, 9), color: tongue, gloss: 0.5 }];
    if (teeth) for (const x of [-0.16, 0.16]) parts.push({ g: new THREE.PlaneGeometry(0.29, 0.34).rotateY(Math.PI), at: [x, -0.3, -0.03], color: '#ffffff', gloss: 0.3, gain: EYE_GAIN });
    return parts;
  }
  /** Eyeball, pupil and lid in units of the eye. The pupil sits around -Z. */
  const eyeball = () => [{ g: ball(14, 8), color: '#ffffff', gain: EYE_GAIN }];
  function pupil(iris) {
    const cap = (r, lift, w = 14, h = 2) => { const a = Math.asin(r); return new THREE.SphereGeometry(1, n(w, 7), h, 0, TAU, 0, a).rotateX(-Math.PI / 2).scale(1, 1, 1 + lift); };
    return [
      { g: cap(0.62, 0.012), color: '#1a0b1f' }, { g: cap(0.55, 0.03), color: iris }, { g: cap(0.42, 0.05, 12, 1), color: '#0b0410' },
      { g: cap(0.18, 0.065, 9, 1), rot: [0.27, 0.27, 0], color: '#ffffff', gain: 1.8, gloss: 0 }, { g: cap(0.09, 0.07, 7, 1), rot: [-0.3, -0.27, 0], color: '#ffffff', gain: 1.5, gloss: 0 },
    ].map(p => ({ ...p, gloss: p.gloss ?? 0.4 }));
  }
  /** Half a shell over the eye, with a dark edge so that a shut eye reads as one. */
  const lid = color => [{ g: ball(14, 4, 0, TAU, 0, Math.PI / 2), color }, { g: new THREE.TorusGeometry(1, 0.055, 3, n(14, 9), Math.PI).rotateX(-Math.PI / 2), color: `#${new THREE.Color(color).multiplyScalar(0.12).getHexString()}`, gloss: 0 }];

  /**
   * groups = [{ bone, parts, pivot }] -> one geometry with aBone and aGloss. parts as for bake(), plus gloss (0 matt .. 1 wet, default 1),
   * gain (brightness) and instead of color tint: (x, y, z, i) => css for soft colours per vertex. What faces down is a little darker.
   */
  function assemble(groups) {
    const data = { position: [], normal: [], color: [], aBone: [], aGloss: [] }, index = [], c = new THREE.Color();
    const add = (g, bone, pivot, gloss, gain, tint) => {
      const first = data.aBone.length, { position: P, normal: N, color: C } = g.attributes;
      for (let i = 0; i < P.count; i++) {
        const k = gain * (0.9 + 0.12 * N.getY(i));
        if (tint) c.set(tint(P.getX(i), P.getY(i), P.getZ(i), i)); else c.setRGB(C.getX(i), C.getY(i), C.getZ(i), THREE.LinearSRGBColorSpace);
        data.position.push(P.getX(i) - pivot[0], P.getY(i) - pivot[1], P.getZ(i) - pivot[2]); data.normal.push(N.getX(i), N.getY(i), N.getZ(i));
        data.color.push(c.r * k, c.g * k, c.b * k); data.aBone.push(bone); data.aGloss.push(clamp01(gloss));
      }
      for (const i of g.index ? g.index.array : P.array.keys()) if (g.index || i < P.count) index.push(first + i);
      g.dispose();
    };
    const m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion();
    for (const { bone, parts, pivot = [0, 0, 0] } of groups) {
      const sorted = new Map();
      for (const p of parts) {
        const { gloss = 1, gain = 1, tint } = p, key = `${gloss}:${gain}`;
        if (tint) {
          const k = p.scale ?? 1, size = new THREE.Vector3(...(Array.isArray(k) ? k : [k, k, k]));
          add(p.g.applyMatrix4(m.compose(new THREE.Vector3(...(p.at ?? [0, 0, 0])), q.setFromEuler(e.set(...(p.rot ?? [0, 0, 0]))), size)), bone, pivot, gloss, gain, tint);
        } else sorted.set(key, [...(sorted.get(key) ?? []), p]);
      }
      for (const [key, list] of sorted) add(bake(THREE, list), bone, pivot, ...key.split(':').map(Number));
    }
    const out = new THREE.BufferGeometry();
    for (const key in data) out.setAttribute(key, new THREE.Float32BufferAttribute(data[key], key.startsWith('a') ? 1 : 3));
    out.setIndex(index);
    return out;
  }
  /** Studded skin of diamonds on an egg: n round, rows up and down. Corner i % 5 === 4 is the tip of a stud. */
  function studs(r, around, rows, out) {
    const position = [], index = [], P = (row, col) => { const a = col / around * TAU, t = Math.PI * Math.min(1, Math.max(0, row / rows)); return [Math.sin(t) * Math.sin(a) * r[0], Math.cos(t) * r[1], Math.sin(t) * Math.cos(a) * r[2]]; };
    for (let row = 0; row <= rows; row++) for (let i = 0; i < around; i++) {
      const col = i + (row % 2) / 2, k = position.length / 3, tip = P(row, col).map(v => v * out);
      position.push(...P(row - 1, col), ...P(row, col + 0.5), ...P(row + 1, col), ...P(row, col - 0.5), ...tip);
      for (let j = 0; j < 4; j++) index.push(k + 4, k + (j + 1) % 4, k + j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setIndex(index); g.computeVertexNormals();
    return g;
  }
  return { THREE, ball, lathe, torus, capsule, cone, rod, pillow, warp, inside, sweep, slab, mouth, eyeball, pupil, lid, assemble, studs, detail };
}
