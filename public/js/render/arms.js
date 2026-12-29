// Everything of the arsenal that is on the screen: in hands, on the floor, set up, in the air, popping out of furniture, on Tung Tung's foot. One
// InstancedMesh per kind of thing for all of these together, drawn only while there is one in view, and one more for all marks on the floor.
import { ITEM, ARMS } from '../shared/arms.js';
import { TAU, clamp01, mix, smooth, easeOut, canvasTexture } from './anim.js';
import { ARM_MODELS, MUZZLE, ROCKET, JUNK_KINDS, buildArm, paintArms } from './arms-models.js';
import { applyLightGrid } from './lighting.js';
import { SHINE, FORMS, FORMS_HEAD } from './lean.js';

const MOST = 48, REACH = 0.9, LENS = 0.5, POP = 0.5, MODE = { LYING: 0, SET: 1, FLYING: 2 };
/** How a thing floats when it lies about: height of its origin, tilt, size. */
const LIE = { [ITEM.GLOCK]: [0.3, 0, 0.35, 1.1], [ITEM.SHOTGUN]: [0.32, 0, 0.3, 0.9], [ITEM.BAZOOKA]: [0.36, 0.12, 0, 0.8], [ITEM.FLASH]: [0.3, 0, 0.3, 1.3], [ITEM.CLAYMORE]: [0.14, 0, 0, 0.9], [ITEM.BEARTRAP]: [0.2, 0.35, 0, 0.8], [ITEM.BRICKS]: [0.12, 0, 0, 0.9], [ITEM.CLOCK]: [0.12, 0, 0, 0.9] };

// ---- marks on the floor: one quad each -----------------------------------------------------------------------------------

const MARK_VERT = `
attribute vec4 iSpot; attribute vec4 iTint; attribute vec3 iLook;                          // iSpot = place and radius, iLook = kind, yaw, phase
varying vec2 vP; varying vec4 vTint; varying vec3 vLook; varying float vR;
void main() {
  vR = iSpot.w; vP = position.xy * 2.0 * (iSpot.w + 0.12); vTint = iTint; vLook = iLook;
  float c = cos(iLook.y), s = sin(iLook.y); vec2 q = vec2(vP.x * c - vP.y * s, -vP.x * s - vP.y * c);                       // +y of the quad is where the thing looks
  gl_Position = projectionMatrix * viewMatrix * vec4(iSpot.x + q.x, iSpot.y + 0.025, iSpot.z + q.y, 1.0);
}`;
// kinds: 0 the place for a trap, 1 the glow under something that lies about, 2 a trap that is set (only the kids' side sees these), 3 = 0 for a claymore, 4 = 2 for a claymore
const MARK_FRAG = `
precision highp float;
varying vec2 vP; varying vec4 vTint; varying vec3 vLook; varying float vR;
void main() {
  float r = length(vP), a = 0.0, soft = max(fwidth(r), 0.004), turn = atan(vP.x, vP.y);
  bool fan = vLook.x > 2.5;
  float inside = fan ? smoothstep(1.06, 1.02, abs(turn)) : 1.0;
  if (vLook.x < 0.5 || (vLook.x > 2.5 && vLook.x < 3.5)) {
    a = inside * (smoothstep(0.035 + soft, 0.02, abs(r - vR)) + 0.2 * step(r, vR) * (0.6 + 0.4 * sin(r * 26.0 - vLook.z * 6.0)));
    float tip = vP.y - (fan ? 0.42 : vR * 0.35); a = max(a, smoothstep(0.03 + soft, 0.015, abs(tip + abs(vP.x) - 0.06)) * step(abs(vP.x), 0.12));      // an arrow: this way
  } else if (vLook.x < 1.5) { float g = max(0.0, 1.0 - r / vR); a = g * g * (0.65 + 0.2 * sin(vLook.z * 3.0)); }
  else a = inside * (smoothstep(0.03 + soft, 0.015, abs(r - vR)) * step(0.0, sin(turn * (fan ? 21.0 : 9.0) + vLook.z * 0.8)) * 0.75 + 0.1 * step(r, vR));
  a *= vTint.a; if (a < 0.004) discard;
  gl_FragColor = vec4(vTint.rgb, a);
  #include <colorspace_fragment>
}`;

function createMarks(THREE, scene, most = 32) {
  const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(), data = {};
  g.index = quad.index; g.setAttribute('position', quad.attributes.position);
  for (const [name, n] of [['iSpot', 4], ['iTint', 4], ['iLook', 3]]) g.setAttribute(name, data[name] = new THREE.InstancedBufferAttribute(new Float32Array(most * n), n).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({ vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), mesh = new THREE.Mesh(g, material), c = new THREE.Color();
  mesh.frustumCulled = mesh.visible = false; mesh.renderOrder = 3; mesh.name = 'arms marks'; scene.add(mesh);
  let n = 0;
  return {
    add(kind, x, y, z, r, yaw, css, alpha, phase) { if (n >= most) return; c.set(css); data.iSpot.setXYZW(n, x, y, z, r); data.iTint.setXYZW(n, c.r, c.g, c.b, alpha); data.iLook.setXYZ(n++, kind, yaw, phase); },
    show() { g.instanceCount = n; mesh.visible = n > 0; if (n) for (const k in data) data[k].needsUpdate = true; n = 0; },
    dispose() { mesh.removeFromParent(); g.dispose(); quad.dispose(); material.dispose(); },
  };
}

// ---- material ----------------------------------------------------------------------------------------------------------------

/** The full material for computers: forms, a gloss per vertex, lamps, and the painted reflections the kids have. */
function polish(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = `${FORMS_HEAD} attribute float aGloss; varying float vGloss;\n${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 formAt = position;').replace('#include <defaultnormal_vertex>', `${FORMS('formAt', 'objectNormal')}\n#include <defaultnormal_vertex>`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = formAt; vGloss = aGloss > 1.5 ? 1.0 + iForm : aGloss;');
    shader.fragmentShader = `varying float vGloss;\n#define FORMS\n${SHINE}\n${shader.fragmentShader}`
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.9, 0.36, min(vGloss, 1.0));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * max(0.0, vGloss - 1.0) * 3.0;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ vec3 lit = irradiance * RECIPROCAL_PI + 0.35 * reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(0.1)); reflectedLight.indirectSpecular += shine(normal) * min(vGloss, 1.0) * min(1.0, 0.85 / max(lit.g, 0.01)) * lit; }');
  };
  material.customProgramCacheKey = () => 'arms';
  return material;
}

/**
 * opts: { simple (quality 'low'), lightGrid, fx: what createFx returned, side: 'hider' | 'seeker' }. With fx the things make their own sparks and
 * smoke, and fx.found() can show what came out. The caller hands over the state every frame and calls update().
 */
export function createArms(THREE, scene, { simple = false, lightGrid = null, fx = null, side = 'hider' } = {}) {
  const root = new THREE.Group(); root.name = 'arms'; scene.add(root);
  const picture = globalThis.document ? canvasTexture(THREE, paintArms(simple ? 256 : 512), true, simple ? 2 : 4) : null, lean = lightGrid?.lean;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: picture, roughness: 0.6 });
  if (lean) lean(material, lightGrid, { GLOSS: '', FORMS: '' }); else applyLightGrid(polish(material), lightGrid);
  const depth = lean ? null : new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  if (depth) { depth.onBeforeCompile = s => { s.vertexShader = `${FORMS_HEAD}\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\n${FORMS('transformed')}`); }; depth.customProgramCacheKey = () => 'arms-depth'; }
  const marks = createMarks(THREE, root), kinds = new Map(), M = () => new THREE.Matrix4(), V = () => new THREE.Vector3();
  const nowhere = M().makeScale(1e-6, 1e-6, 1e-6).setPosition(0, -60, 0), m = M(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), pos = V(), size = V(), tint = new THREE.Color(), frustum = new THREE.Frustum(), view = M(), ball = new THREE.Sphere(V(), REACH);
  for (const key in ARM_MODELS) {
    const g = buildArm(+key, simple).build(), form = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1).setUsage(THREE.DynamicDrawUsage), mesh = new THREE.InstancedMesh(g, material, MOST);
    g.setAttribute('iForm', form); mesh.setColorAt(0, tint.set('#ffffff')); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.name = `arms ${key}`; mesh.count = 0; mesh.visible = mesh.frustumCulled = false; mesh.castShadow = !simple; if (depth) mesh.customDepthMaterial = depth;
    root.add(mesh); kinds.set(+key, { mesh, form, n: 0 });
  }
  const held = new Map(), seen = new Map(), pops = [];
  let list = [], at = 0, ring = null, clock = 0, first = true, frames = 0;

  /** One more of a kind in this frame, at the matrix m. */
  function draw(kind, matrix, form = 0, light = 1) {
    const k = kinds.get(kind); if (!k || k.n >= MOST) return;
    ball.center.setFromMatrixPosition(matrix); if (!frustum.intersectsSphere(ball)) return;
    k.mesh.setMatrixAt(k.n, matrix); k.mesh.setColorAt(k.n, tint.setRGB(light, light, light)); k.form.setX(k.n++, form);
  }
  const place = (x, y, z, yaw, pitch = 0, roll = 0, s = 1) => m.compose(pos.set(x, y, z), q.setFromEuler(e.set(pitch, yaw, roll)), size.setScalar(Math.max(1e-4, s)));

  const FALL = 11.5, STILL = { x: 0, y: 0, z: 0 }, bent = (x, y, z) => api.bend?.(x, y, z) ?? STILL;
  function thing(d, dt) {
    const kid = api.side !== 'seeker', arm = ARMS[d.item]; let s = seen.get(d.id);
    if (!s || s.item !== d.item || s.mode !== d.mode) {
      // it is thrown from where the kid had it in his hand
      const by = held.get(d.by), from = !first && by && d.mode === MODE.SET && (d.item === ITEM.FLASH || d.item === ITEM.CLOCK) ? V().setFromMatrixPosition(by.last) : null;
      seen.set(d.id, s = { item: d.item, mode: d.mode, age: first ? 9 : 0, from, x: d.x, y: d.y, z: d.z, v: 0, spark: 0, word: 0.1, puff: 0, dir: V(), fresh: null });
    }
    s.age += dt; s.live = true;
    if (d.mode !== MODE.FLYING) {                                                                 // it lies on a floor that may hang through, or be gone all of a sudden
      if (s.y > d.y + 1e-3 && s.at === d.id) { s.v += FALL * dt; s.y = Math.max(d.y, s.y - s.v * dt); if (s.y === d.y) { if (s.v > 2) api.onLand?.(d.x, d.y, d.z); s.v = 0; } } else { s.y = d.y; s.v = 0; }
      s.at = d.id; const q = bent(d.x, s.y, d.z); d = { ...d, x: d.x + q.x, y: s.y + q.y, z: d.z + q.z };
    }
    const pop = s.age < 0.3 ? mix(0.3, 1, easeOut(s.age / 0.3)) + 0.25 * Math.sin(Math.PI * s.age / 0.3) : 1, wave = clock * 2.6 + d.id;
    if (d.mode === MODE.LYING) {
      const [y, rx, rz, k] = LIE[d.item] ?? [0.3, 0, 0, 1], up = y + 0.05 * Math.sin(wave) + 0.5 * Math.sin(Math.PI * clamp01(s.age / 0.35)) * (s.age < 0.35 ? 1 : 0);
      draw(d.item, place(d.x, d.y + up, d.z, d.yaw + clock * 0.9, rx, rz, k * pop), 0, 1.5 + 0.25 * Math.sin(wave * 1.3));
      marks.add(1, d.x, d.y, d.z, 0.5, 0, '#ffe27a', 0.6 * pop, clock + d.id); return;
    }
    if (d.mode === MODE.FLYING) {
      s.dir.set(-Math.sin(d.yaw) * Math.cos(d.pitch), Math.sin(d.pitch), -Math.cos(d.yaw) * Math.cos(d.pitch));
      if (s.fresh !== d) { s.fresh = d; s.since = 0; } else s.since += dt;                                    // between two snapshots it flies on, and drifts back to where the host has it
      const go = (arm?.speed ?? 20) * dt, ahead = (arm?.speed ?? 20) * Math.min(0.2, s.since), k = Math.min(1, dt * 9);
      for (const [a, b] of [['x', s.dir.x], ['y', s.dir.y], ['z', s.dir.z]]) { s[a] += b * go; s[a] += (d[a] + b * ahead - s[a]) * k; }
      draw(ROCKET, place(s.x, s.y, s.z, d.yaw, d.pitch, clock * 9), 0, 1.25);
      if (fx && (s.puff += dt) > 0.02) { s.puff = 0; fx.trail?.(s.x - s.dir.x * 0.25, s.y - s.dir.y * 0.25, s.z - s.dir.z * 0.25); }
      return;
    }
    const light = kid ? 1.12 : 0.74;                                                               // kids see their traps well, he has to look twice
    if (d.item === ITEM.FLASH || d.item === ITEM.CLOCK) {
      const flash = d.item === ITEM.FLASH, away = d.at - at, fly = flash ? arm.landMs / 1000 : 0.45, k = clamp01(s.age / fly), rest = flash ? 0.05 : 0; let x = d.x, y = d.y + rest, z = d.z, turn = 0;
      if (s.from && k < 1) { x = mix(s.from.x, d.x, k); z = mix(s.from.z, d.z, k); y = mix(s.from.y, d.y + rest, k) + Math.hypot(d.x - s.from.x, d.z - s.from.z) * 0.8 * k * (1 - k); turn = s.age * 13; }
      if (flash) { const hop = k < 1 ? 0 : 0.12 * Math.abs(Math.sin((s.age - fly) * 9)) * Math.exp(-(s.age - fly) * 5), pulse = away < 700 ? Math.max(0, Math.sin(clock * 34)) : 0; draw(d.item, place(x, y + hop, z, d.yaw + (k < 1 ? 0 : 1.2), turn, Math.PI / 2 * k, 1.15), 0, 1.2 + pulse); return; }
      const rings = away <= 0 && away > -arm.ringMs, jump = rings ? 0.055 * Math.abs(Math.sin(clock * 24)) : 0, tick = Math.floor(clock * 2);
      draw(d.item, place(x, y + jump, z, d.yaw + (rings ? 0.25 * Math.sin(clock * 9) : 0), turn * (1 - k) + (rings ? 0.08 * Math.sin(clock * 71) : 0), rings ? 0.22 * Math.sin(clock * 58) : (tick % 2 ? 1 : -1) * 0.05 * Math.exp(-(clock * 2 % 1) * 6), s.from ? 1 : pop), 0, 1.15);
      if (rings && fx?.ringing) { if ((s.spark -= dt) <= 0) { s.spark = 0.09; fx.ringing(x, y + 0.38, z, false); } if ((s.word -= dt) <= 0) { s.word = 1.5; fx.ringing(x, y + 0.38, z, true); } }
      return;
    }
    const armed = at >= d.at, sit = 1 - 0.12 * Math.sin(Math.PI * clamp01(s.age / 0.25));
    if (d.item === ITEM.CLAYMORE) {
      const beat = armed ? 0.5 + 0.5 * Math.sin(clock * 3.4 + d.id) : Math.floor(clock * 9) % 2;
      draw(d.item, place(d.x, d.y, d.z, d.yaw, 0, 0, pop), (kid ? 0.25 + 0.75 * beat : 0.55 * beat ** 3), light);
      if (kid) marks.add(4, d.x, d.y, d.z, arm.trigger, d.yaw, '#59e6ff', armed ? 0.55 : 0.25, clock);
    } else if (d.item === ITEM.BEARTRAP) {
      draw(d.item, place(d.x, d.y, d.z, d.yaw, 0, 0, pop), armed ? 0 : 0.5 * (1 - smooth(0, arm.armMs * 0.8, arm.armMs - (d.at - at))), light);                             // the jaws are pushed open
      if (kid) marks.add(2, d.x, d.y, d.z, arm.radius, d.yaw, '#59e6ff', armed ? 0.85 : 0.35, clock);
    } else {
      draw(d.item, place(d.x, d.y + 0.35 * Math.sin(Math.PI * clamp01(s.age / 0.35)) * (s.age < 0.35 ? 1 : 0), d.z, d.yaw, 0, 0, sit), easeOut(clamp01(s.age / 0.35)), light);
      if (kid) marks.add(2, d.x, d.y, d.z, arm.radius, d.yaw, '#59e6ff', armed ? 0.5 : 0.25, clock);
    }
  }
  let eye = null;
  const JUNK_SIDE = { sock: 1.2, duck: 0.8, sandwich: 0.8, roll: 0.5 };            // how far a piece of junk turns aside from whoever looks, so that one sees what it is
  const HERO = 1.75, FLOP = 1.15;                    // seconds a find is admired, seconds until junk has dropped
  /** What was in the furniture. A find shoots up, turns its best side to whoever looks and hangs there in glory; junk comes up just as proudly, sees what it is and drops. */
  function popping(p, dt) {
    p.age += dt; const junk = p.item === ITEM.JUNK, k = p.age / (junk ? FLOP : HERO); if (k >= 1) return false;
    const c = clamp01(p.age / POP) - 1, back = 1 + 2.7 * c * c * c + 1.7 * c * c, lie = LIE[p.item] ?? [0, 0, 0, 1], flat = p.item > 4 && p.item < 8, s = easeOut(clamp01(p.age / 0.2)) * (1 - smooth(junk ? 0.88 : 0.86, 1, k));
    if (junk) { const fall = Math.max(0, p.age - 0.55), turned = (eye ? Math.atan2(eye.x - p.x, eye.z - p.z) + Math.PI + (JUNK_SIDE[JUNK_KINDS[p.form]] ?? 0.25) : p.yaw) + 5 * (easeOut(clamp01(p.age / 0.5)) - 1), y = Math.max(p.floor + 0.04, p.y + 0.6 * back - 6.5 * fall * fall); draw(p.item, place(p.x, y, p.z, turned, 5 * Math.min(fall, 0.42), 0, 1.5 * s * lie[3]), p.form, 1.5 - 0.5 * k); return true; }
    const side = eye ? Math.atan2(eye.x - p.x, eye.z - p.z) + (p.item === ITEM.CLAYMORE || p.item === ITEM.CLOCK ? Math.PI : Math.PI / 2) : p.yaw, turn = 6 * (1 - easeOut(clamp01(p.age / 0.8))) + 0.5 * (p.age - 1);
    draw(p.item, place(p.x, p.y + 0.62 * back + 0.02 * Math.sin(p.age * 5) - (flat ? 0.12 : 0), p.z, side + turn, 0, flat && p.item !== ITEM.CLAYMORE ? 0.55 : 0.06, 1.2 * s * lie[3]), p.form, 1.35 + 0.5 * Math.exp(-p.age * 4));
    return true;
  }

  /** Somebody else's bazooka right in front of the lens would fill the picture. */
  function fillsLens({ item, m }) {
    const back = item === ITEM.BAZOOKA ? 0.45 : 0, front = MUZZLE[item]?.[2] ?? 0;
    for (let z = front; eye && z <= back + 0.01; z += 0.15) if (pos.set(0, 0, z).applyMatrix4(m).distanceTo(eye) < LENS) return true;
    return false;
  }

  const api = {
    /** 'hider' or 'seeker': who looks. Kids see marks around their traps. */
    side,
    /** Whose hands are one's own: what they hold is drawn however near it is. */
    own: null,
    /** (x, y, z) -> how far the drawn house has moved there (sag.js); and what to do when something lands on the floor below. */
    bend: null, onLand: null,
    /** Something in somebody's hands. matrix4 = where its grip is, null = nothing. form: see arms-models.js. */
    hold(id, item, matrix4, form = 0) {
      let h = held.get(id);
      if (!h) held.set(id, h = { m: M(), last: M() });
      h.item = matrix4 ? item : 0; h.form = form; if (matrix4) { h.m.copy(matrix4); if (matrix4.elements[0] ** 2 + matrix4.elements[1] ** 2 + matrix4.elements[2] ** 2 > 0.2) h.last.copy(matrix4); }
    },
    /** The same for a character of kids.js or characters.js, after its update(): he knows what it is and where. */
    carry(id, character) { api.hold(id, character.item, character.item && character.grip(view) ? view : null, character.form); },
    drop(id) { held.delete(id); },
    /** S.things of the newest snapshot; t = the time of the host. */
    things(next, t) { list = next ?? []; at = t; },
    /** Where the rocket with this id is on the screen. */
    rocketAt(id) { const s = seen.get(id); return s?.mode === MODE.FLYING ? pos.clone().set(s.x, s.y, s.z) : null; },
    /** { x, y, z, yaw, ok, item }: where the trap in his hand would stand; null = no ring. */
    ring(next) { ring = next; },
    /** Pops out of a piece of furniture; kind = 0 .. 7, which piece of junk. */
    pop(p, item, kind = 0) { if (pops.length > 5) pops.shift(); pops.push({ x: p.x, y: p.y, z: p.z, yaw: Math.random() * TAU, item, form: item === ITEM.JUNK ? kind % JUNK_KINDS.length : 0, age: 0, floor: fx?.ground?.(p.x, p.y, p.z) ?? p.y }); },
    /** dt in seconds, t = the time of the host. */
    update(dt, t, camera) {
      dt = Math.min(dt, 0.1); clock += dt; if (t !== undefined) at = t;
      if (camera) { eye = camera.position; camera.updateMatrixWorld(); frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); }
      for (const k of kinds.values()) k.n = 0;
      for (const [id, h] of held) if (h.item && !(id !== api.own && fillsLens(h))) draw(h.item, h.m, h.form, 1.12);
      for (const s of seen.values()) s.live = false;
      for (const d of list) thing(d, dt);
      for (const [id, s] of seen) if (!s.live) seen.delete(id);
      first = false;
      for (let i = pops.length - 1; i >= 0; i--) if (!popping(pops[i], dt)) pops.splice(i, 1);
      if (ring) { const fan = ring.item === ITEM.CLAYMORE, q = bent(ring.x, ring.y, ring.z); marks.add(fan ? 3 : 0, ring.x + q.x, ring.y + q.y, ring.z + q.z, fan ? 1.2 : ARMS[ring.item]?.radius ?? 0.45, ring.yaw ?? 0, ring.ok ? '#8dff6a' : '#ff3044', 0.9, clock); }
      for (const { mesh, form, n } of kinds.values()) { mesh.count = n; mesh.visible = n > 0; if (n) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = form.needsUpdate = true; }
      if (frames++ < 2) { for (const { mesh } of kinds.values()) if (!mesh.count) { mesh.setMatrixAt(0, nowhere); mesh.count = 1; mesh.visible = mesh.instanceMatrix.needsUpdate = true; } marks.add(0, 0, -60, 0, 0, 0, '#000000', 0, 0); }       // drawn once, empty, so the shaders are ready before the first shot
      marks.show();
    },
    /** Triangles and draw calls of the last update. */
    get stats() { let triangles = 0, calls = 0; for (const { mesh } of kinds.values()) if (mesh.count) { calls++; triangles += mesh.count * mesh.geometry.index.count / 3; } return { triangles, calls }; },
    dispose() {
      root.removeFromParent(); marks.dispose(); for (const { mesh } of kinds.values()) { mesh.geometry.dispose(); mesh.dispose(); }
      material.dispose(); depth?.dispose(); picture?.dispose(); held.clear(); seen.clear(); if (fx?.pop) fx.pop = null;
    },
  };
  if (fx) fx.pop = api.pop;
  return api;
}
