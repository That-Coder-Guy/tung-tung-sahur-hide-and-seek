// Helpers shared by characters.js and fx.js: easing, geometry baking, two-bone IK, canvas text, ref-counted caches.
// three.js is always passed in, so this file has no imports.

export const TAU = Math.PI * 2;
export const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const easeOut = t => 1 - (1 - t) ** 3;
/** Frame-rate independent approach of `target`; rate is roughly 1/seconds. */
export const damp = (v, target, rate, dt) => mix(v, target, 1 - Math.exp(-rate * dt));
export const gauss = (d, w) => Math.exp(-(d * d) / (w * w));

/** FNV-1a string hash, used to give every player a stable look. */
export function hashString(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

// ---- ref-counted cache for resources shared by several characters ---------------------------
const cache = new Map();
export function acquire(key, make) {
  let entry = cache.get(key);
  if (!entry) cache.set(key, entry = { value: make(), refs: 0 });
  entry.refs++;
  return entry.value;
}
export function release(key, destroy) {
  const entry = cache.get(key);
  if (!entry || --entry.refs > 0) return;
  cache.delete(key);
  destroy(entry.value);
}
const ids = new WeakMap();
let nextId = 1;
/** Stable cache-key fragment for an object (or 0 for none). */
export function idOf(object) {
  if (!object) return 0;
  if (!ids.has(object)) ids.set(object, nextId++);
  return ids.get(object);
}

// ---- geometry baking ------------------------------------------------------------------------
/**
 * Merge primitives into one vertex-coloured, indexed geometry (one draw call); identical corners share a vertex.
 * part = { g: BufferGeometry, at?, rot?, scale?, color: css | (x, y, z) => css, uv?: [su, sv] }
 * A colour function is evaluated once per quad (pair of triangles, as lathes emit them) at its centre, giving crisp patterns.
 */
export function bake(THREE, parts) {
  const position = [], normal = [], uv = [], color = [], corners = [], seen = new Map();
  const m = new THREE.Matrix4(), n = new THREE.Matrix3(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), mid = new THREE.Vector3(), c = new THREE.Color(), tri = [0, 1, 2].map(() => new THREE.Vector3());
  for (const { g, at = [0, 0, 0], rot = [0, 0, 0], scale = 1, color: paint = '#ffffff', uv: uvScale = [1, 1] } of parts) {
    const s = Array.isArray(scale) ? scale : [scale, scale, scale];
    m.compose(v.set(...at), q.setFromEuler(e.set(...rot)), new THREE.Vector3(...s));
    n.getNormalMatrix(m);
    const order = m.determinant() < 0 ? [0, 2, 1] : [0, 1, 2];        // keep mirrored parts facing outwards
    const { position: P, normal: N, uv: U } = g.attributes, index = g.index;
    const count = index ? index.count : P.count;
    seen.clear();                                                       // source vertex + colour -> vertex here
    if (typeof paint === 'string') c.set(paint);
    for (let i = 0; i < count; i += 3) {
      const at3 = order.map(k => (index ? index.getX(i + k) : i + k));
      at3.forEach((k, j) => tri[j].fromBufferAttribute(P, k).applyMatrix4(m));
      if (typeof paint === 'function' && i % 6 === 0) {
        mid.set(0, 0, 0);
        for (let k = i; k < i + 6; k++) mid.add(v.fromBufferAttribute(P, index.getX(k)));
        mid.divideScalar(6).applyMatrix4(m);
        c.set(paint(mid.x, mid.y, mid.z));
      }
      at3.forEach((k, j) => {
        const key = k * 0x1000000 + c.getHex(), known = seen.get(key);
        corners.push(known ?? position.length / 3);
        if (known !== undefined) return;
        seen.set(key, position.length / 3);
        position.push(tri[j].x, tri[j].y, tri[j].z);
        v.fromBufferAttribute(N, k).applyMatrix3(n).normalize();
        normal.push(v.x, v.y, v.z);
        uv.push(U ? U.getX(k) * uvScale[0] : 0, U ? U.getY(k) * uvScale[1] : 0);
        color.push(c.r, c.g, c.b);
      });
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  out.setIndex(corners);
  return out;
}

/**
 * One geometry out of several that move on their own: part = { g, color?: css for all of it, gain?: brightness }.
 * aBone = index of the part, for the BONES option of lean.js. The parts themselves are left alone.
 */
export function fuse(THREE, parts) {
  const position = [], normal = [], color = [], bone = [], index = [], uv = [], c = new THREE.Color();
  parts.forEach(({ g, color: css, gain = 1 }, b) => {
    const first = bone.length, { position: P, normal: N, color: C, uv: U } = g.attributes;
    c.set(css ?? '#ffffff');
    for (let i = 0; i < P.count; i++) {
      position.push(P.getX(i), P.getY(i), P.getZ(i)); normal.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0); bone.push(b);
      if (C) color.push(C.getX(i) * gain, C.getY(i) * gain, C.getZ(i) * gain); else color.push(c.r * gain, c.g * gain, c.b * gain);
    }
    for (const i of g.index.array) index.push(first + i);
  });
  const out = new THREE.BufferGeometry();
  for (const [name, data, size] of [['position', position, 3], ['normal', normal, 3], ['color', color, 3], ['uv', uv, 2], ['aBone', bone, 1]]) out.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  out.setIndex(index);
  return out;
}

export const lathe = (THREE, profile, segments = 20, from = 0, sweep = TAU) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments, from, sweep);

// ---- limbs ----------------------------------------------------------------------------------
/**
 * Two-bone IK: writes the middle joint for a limb a -> b into `out`, bending towards `pole`.
 * Lengths are only a preference: an over-reached limb goes straight (segments are drawn joint to joint, so nothing detaches).
 */
export function bend(out, a, b, l1, l2, pole) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const d = Math.max(1e-5, Math.hypot(dx, dy, dz)), ux = dx / d, uy = dy / d, uz = dz / d;
  const along = d >= l1 + l2 ? d * l1 / (l1 + l2) : (d * d + l1 * l1 - l2 * l2) / (2 * d);
  const off = Math.sqrt(Math.max(0, l1 * l1 - along * along)) * (d >= l1 + l2 ? 0 : 1);
  const k = pole.x * ux + pole.y * uy + pole.z * uz;
  let px = pole.x - k * ux, py = pole.y - k * uy, pz = pole.z - k * uz;
  const pl = Math.max(1e-5, Math.hypot(px, py, pz));
  return out.set(a.x + ux * along + px / pl * off, a.y + uy * along + py / pl * off, a.z + uz * along + pz / pl * off);
}

/** Returns place(mesh, i, a, b, radius): point instance i (a unit limb along +Y) from joint a to joint b. */
export function limbPlacer(THREE) {
  const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), m = new THREE.Matrix4();
  return (mesh, i, a, b, radius) => {
    const len = Math.max(1e-4, d.subVectors(b, a).length());
    q.setFromUnitVectors(up, d.divideScalar(len));
    mesh.setMatrixAt(i, m.compose(a, q, s.set(radius, len, radius)));
  };
}

/**
 * Walk cycle for one foot. `phase` in cycles, `half` = half the ground distance covered while planted, `duty` = planted share.
 * out = { along (metres, + = forward), lift (0..1), tilt (radians, + = toes up) }. While planted the foot moves exactly
 * against the body, so feet do not slide as long as the phase advances by speed * dt * duty / (2 * half).
 */
export function gait(out, phase, half, duty) {
  const p = phase - Math.floor(phase);
  if (p < duty) {
    const k = p / duty;
    out.along = half * (1 - 2 * k);
    out.lift = 0;
    out.tilt = -0.55 * smooth(0.6, 1, k) + 0.25 * (1 - smooth(0, 0.18, k));
  } else {
    const k = (p - duty) / (1 - duty);
    out.along = half * (2 * smooth(0, 1, k) - 1);
    out.lift = Math.sin(Math.PI * k);
    out.tilt = mix(-0.75, 0.25, smooth(0.1, 0.9, k));
  }
  return out;
}

// ---- canvas text ----------------------------------------------------------------------------
export function canvas(w, h) {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  return el;
}
/** anisotropy only pays for surfaces seen at a flat angle. */
export function canvasTexture(THREE, el, srgb = true, anisotropy = 1) {
  const t = new THREE.CanvasTexture(el);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}
