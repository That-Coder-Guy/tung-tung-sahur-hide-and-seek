// The kids that hide: ten of them in nightwear and nightcaps, on one rig. Each is a single mesh whose parts are moved in the vertex
// shader, on phones and on computers, so a kid costs two draw calls with its name tag (three where the moon casts its shadow). The
// shapes are in kid-models.js. Models face -Z at yaw 0. The Character interface is the one in SPEC.md.
import { PLAYER_COLORS, BOARD, clamp, angDiff } from '../shared/constants.js';
import { KIDS, kidIndex } from '../shared/kids-data.js';
import { TAU, clamp01, mix, smooth, easeOut, damp, acquire, release, idOf, bend, gait } from './anim.js';
import { applyLightGrid } from './lighting.js';
import { SHINE } from './lean.js';
import { createHeading, createBlink, finishCharacter } from './characters.js';
import { kit, simplify, EYE_GAIN } from './clay.js';
import { MODELS, wave } from './kid-models.js';
import { MUZZLE } from './arms-models.js';
import { KICK_MS, stance, holdable } from './kid-poses.js';

export { KIDS, kidIndex, KICK_MS };
export const TAUNT_MS = 2000, CAUGHT_GHOST_MS = 1250;
const RISE_MS = 260;                    // a kid that was knocked down starts to get up this long before it can run again

// order of the parts of a kid; X = its four special ones, CLOUD and ZZZ = what it sleeps on once it is caught
const BONE = { BODY: 0, HEAD: 1, EYE: 2, PUPIL: 4, LID: 6, MOUTH: 8, CLOUD: 9, X: 10, LIMB: 14, HAND: 22, FOOT: 24, PLANK: 26, MALLET: 27, STARS: 28, ZZZ: 29, CAP: 30, STERN: 31, HAIR: 32, COUNT: 33 };
const FAR_TRIS = 1300, UNIT = [1, 1, 1], SELDOM = [0.4, 0.4, 0.4];
const CAP_AT_LENS = 0.6;                // metres: a cap that flies past nearer than this is not drawn
const LEG = 0.123, ANKLE = 0.045, HIP_X = 0.085;

// ---- shapes ------------------------------------------------------------------------------------

/** Plank along X, squeaky toy mallet held at the origin that strikes towards -Z, stars, the cloud to sleep on and the letters above it. */
function things(k) {
  const box = (...size) => new k.THREE.BoxGeometry(...size), wood = '#ff9d4d', groove = '#c25d1b', star = s => { for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.028 : 0.062, a = i / 10 * TAU + Math.PI / 2; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } };
  const plank = [
    { g: k.pillow(0.12, 8, 4), scale: [0.48, 0.072, 0.017], color: wood, gloss: 0.3 }, { g: box(0.74, 0.012, 0.036), at: [0.08, 0.026, 0], color: groove, gloss: 0.2 }, { g: box(0.6, 0.01, 0.036), at: [-0.14, -0.03, 0], color: groove, gloss: 0.2 },
    ...[[-0.42, 0.0], [0.42, 0.0]].map(([x, y]) => ({ g: new k.THREE.OctahedronGeometry(0.015), at: [x, y, 0.017], color: '#e8eefb' })),
  ];
  const mallet = [
    { g: k.rod(0.015, 0.019, 0.27, 7), at: [0, 0.075, 0], color: '#ffd400' }, { g: k.lathe([[0.001, -0.095], [0.069, -0.088], [0.066, -0.05], [0.05, -0.04], [0.05, 0.04], [0.066, 0.05], [0.069, 0.088], [0.001, 0.095]], 10), at: [0, 0.22, 0], rot: [Math.PI / 2, 0, 0], color: (x, y, z) => (Math.abs(z) > 0.05 ? '#ff2f55' : '#ffd400') },
  ];
  const stars = [0, 1, 2].map(i => ({ g: k.slab(star, 0.02, 0), at: [Math.sin(i / 3 * TAU) * 0.36, 0.05 * (i % 2), Math.cos(i / 3 * TAU) * 0.36], rot: [0, i / 3 * TAU, 0], color: i % 2 ? '#fff3b0' : '#ffd23f', gain: 1.4 }));
  const puffs = [[0.02, 0.03, 0.43, 0.25], [-0.19, 0, 0.2, 0.24], [0.2, -0.01, 0.16, 0.25], [-0.17, 0.01, -0.13, 0.25], [0.19, 0, -0.17, 0.23], [0, 0.02, -0.38, 0.23], [0, 0.02, 0.02, 0.3]], far = new k.THREE.Vector3();
  const cloud = [{ g: k.warp(k.ball(20, 9), v => {                                       // one skin over seven puffs: from the middle out to the last of them
    far.set(v.x * 0.36, v.y * 0.32, v.z * 0.72).normalize(); let out = 0.1;
    for (const [x, y, z, r] of puffs) { const b = far.x * x + far.y * y / 0.72 + far.z * z, d = b * b - (x * x + y * y + z * z - r * r); if (d > 0) out = Math.max(out, b + Math.sqrt(d)); }
    v.copy(far).multiplyScalar(out); v.y *= v.y < 0 ? 0.55 : 0.72;
  }), color: '#ffffff' }];
  const zzz = [[0, 0, 0.06], [0.11, 0.2, 0.1]].flatMap(([x, y, r], i) => [[0, 1, 1, 0], [0, -1, 1, 0], [0, 0, 1.25, 0.86]].map(([u, v, w, turn]) => ({ g: box(2 * w * r, 0.42 * r, 0.4 * r), at: [x + u * r, y + v * r, 0], rot: [0, 0, turn], color: ['#9fe6ff', '#fff3b0'][i], gain: 1.4 })));
  return { plank, mallet, stars, cloud, zzz };
}

/** Parts for one of several limbs that look alike: assemble() uses its geometries up. */
const copy = parts => parts.map(p => ({ ...p, g: p.g.clone() }));

const SELDOM_SEEN = new Set([BONE.HAIR, BONE.CLOUD, BONE.ZZZ, BONE.PLANK, BONE.MALLET, BONE.STARS]);
/** How many corners of the index belong to what one always sees of a kid. The rest comes after them. */
function often(geometry) {
  const { index: { array }, attributes: { aBone } } = geometry; let n = 0;
  while (n < array.length && !SELDOM_SEEN.has(aBone.getX(array[n]))) n += 3;
  geometry.userData.often = n;
  return geometry;
}

/** Geometry and measurements of kid i, shared by everybody who plays it. far = the same bones with FAR_TRIS triangles. */
function sculpt(THREE, i, detail) {
  const near = figure(THREE, i, kit(THREE, detail)), { geometry: g } = figure(THREE, i, kit(THREE, 0.45, true)), { eyes, mouth, limb: [upper, fore, thigh, shin] } = near.model;
  // from ten metres nobody counts buttons, but everybody sees eyes and pictures: those stay as they are. Things seldom held get fewer triangles than the body.
  const scales = [[upper, near.model.arm], [fore, near.model.arm], [thigh, LEG], [shin, LEG]].map(([r, l]) => [r, l, r]);
  const far = simplify(THREE, g, (b, v) => (g.userData.pictures[v] || (b >= BONE.EYE && b < BONE.MOUTH) ? null : b === BONE.MOUTH ? [mouth.w, mouth.h, mouth.w]
    : b >= BONE.LIMB && b < BONE.HAND ? scales[(b - BONE.LIMB) >> 1] : (b >= BONE.PLANK && b !== BONE.CAP) || b === BONE.CLOUD ? SELDOM : UNIT), FAR_TRIS);
  g.dispose(); often(near.geometry); often(far);
  return { ...near, far };
}
function figure(THREE, i, k) {
  const model = MODELS[i](k), { plank, mallet, stars, cloud, zzz } = things(k), limb = new Array(8).fill(0).map((_, n) => ({ bone: BONE.LIMB + n, parts: copy(model.limbs[(n < 4 ? 0 : 2) + n % 2]) }));
  const sides = [0, 1], hip = [0, model.hip, 0], groups = [
    { bone: BONE.BODY, parts: model.body, pivot: hip }, { bone: BONE.HEAD, parts: model.head.parts, pivot: model.head.pivot },
    ...sides.flatMap(n => [{ bone: BONE.EYE + n, parts: k.eyeball() }, { bone: BONE.PUPIL + n, parts: k.pupil(model.eyes.iris) }, { bone: BONE.LID + n, parts: k.lid(model.eyes.lid) },
      { bone: BONE.HAND + n, parts: model.hand(n ? 1 : -1) }, { bone: BONE.FOOT + n, parts: model.foot(n ? 1 : -1) }]),
    { bone: BONE.CAP, parts: model.cap, pivot: model.head.pivot }, { bone: BONE.STERN, parts: model.stern, pivot: model.head.pivot }, { bone: BONE.MOUTH, parts: model.mouth.parts },
    ...model.x.map((x, n) => ({ bone: BONE.X + n, parts: x.parts, pivot: x.pivot })), ...limb,
    // from here on what is seldom seen: it is drawn only then (see often())
    { bone: BONE.HAIR, parts: model.bedHead, pivot: model.head.pivot }, { bone: BONE.CLOUD, parts: cloud }, { bone: BONE.ZZZ, parts: zzz }, { bone: BONE.PLANK, parts: plank }, { bone: BONE.MALLET, parts: mallet }, { bone: BONE.STARS, parts: stars },
  ];
  const geometry = k.assemble(groups);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.75, 0), 1.6);
  return { geometry, model };
}

// ---- material ----------------------------------------------------------------------------------

const BONES_HEAD = `attribute float aBone; uniform mat4 uBones[${BONE.COUNT}];\n`;
const MOVE = 'transformed = (uBones[int(aBone + 0.5)] * vec4(transformed, 1.0)).xyz;';
/** The full material for computers: three's standard one with bones, a gloss per vertex and the same painted reflections as on phones. */
function glossy(material, uniforms) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `${BONES_HEAD}attribute float aGloss; varying float vGloss;\n${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{ mat3 b = mat3(uBones[int(aBone + 0.5)]); objectNormal = normalize(b * (objectNormal / vec3(dot(b[0], b[0]), dot(b[1], b[1]), dot(b[2], b[2])))); }')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVE} vGloss = aGloss;`);
    shader.fragmentShader = `varying float vGloss;\n${SHINE}\n${shader.fragmentShader}`
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.95, 0.34, vGloss);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ vec3 lit = irradiance * RECIPROCAL_PI + 0.35 * reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(0.1)); reflectedLight.indirectSpecular += shine(normal) * vGloss * min(1.0, 0.85 / max(lit.g, 0.01)) * lit; }');
  };
  material.customProgramCacheKey = () => 'kid';
  return material;
}

/** One mesh with its own bones. look() swaps to a see-through copy of the material while fading, and then a second mesh goes first that only leaves depth behind:
    one looks through the kid, but not into it at the inside of the cap. Both come after the panes and the marks on the floor, which are to be seen through it. */
function createSkin(THREE, geometry, opts, matrices) {
  const uniforms = { uBones: { value: matrices } }, lean = opts.lightGrid?.lean && !opts.patchMaterial;
  const make = () => {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true });
    if (lean) return opts.lightGrid.lean(material, opts.lightGrid, { BONES: BONE.COUNT, GLOSS: '' }, uniforms);
    glossy(material, uniforms);
    if (opts.patchMaterial) opts.patchMaterial(material); else applyLightGrid(material, opts.lightGrid);
    return material;
  };
  const solid = make(), mesh = new THREE.Mesh(geometry, solid);
  let faded = null, front = null;
  // the geometry may belong to several kids, so each says how much of it to draw right before it is drawn
  mesh.userData.all = false; mesh.onBeforeRender = mesh.onBeforeShadow = () => { const g = mesh.geometry; g.setDrawRange(0, mesh.userData.all ? Infinity : g.userData.often); };
  mesh.castShadow = !lean;
  if (!lean) {
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    mesh.customDepthMaterial.onBeforeCompile = shader => { Object.assign(shader.uniforms, uniforms); shader.vertexShader = (BONES_HEAD + shader.vertexShader).replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVE}`); };
    mesh.customDepthMaterial.customProgramCacheKey = () => 'kid-depth';
  }
  return {
    mesh,
    look(opacity) {
      const see = opacity < 0.995;
      if (see && !faded) {
        const depth = make(); faded = make();
        faded.transparent = faded.forceSinglePass = depth.transparent = depth.forceSinglePass = true; depth.colorWrite = false;
        front = new THREE.Mesh(geometry, depth); front.name = 'depth'; front.userData = mesh.userData; front.onBeforeRender = mesh.onBeforeRender; front.renderOrder = 5;
        Object.defineProperty(front, 'geometry', { get: () => mesh.geometry });
      }
      if (see !== !!front?.parent) { if (see) mesh.add(front); else front?.removeFromParent(); }
      mesh.material = see ? faded : solid; mesh.renderOrder = see ? 6 : 0; mesh.castShadow = !lean && !see;
      if (faded) faded.opacity = opacity;
    },
    dispose() { solid.dispose(); faded?.dispose(); front?.material.dispose(); mesh.customDepthMaterial?.dispose(); },
  };
}

// ---- hammering and prying ----------------------------------------------------------------------

/**
 * Hammering `ms` after the start: the mallet lands exactly on every multiple of BOARD.knockEveryMs.
 * out = { lift: 0 (on the plank) .. 1 (raised), hit: 1 at a blow, fading }
 */
function hammerAt(ms, out) {
  const beat = ms / BOARD.knockEveryMs, p = beat % 1;
  out.lift = beat < 1 ? 1 : 0.18 * Math.sin(Math.PI * clamp01(p / 0.16)) + smooth(0.16, 0.56, p);
  out.lift *= 1 - clamp01((p - 0.8) / 0.2) ** 2;
  out.hit = beat < 1 ? 0 : Math.exp(-p * BOARD.knockEveryMs / 70);
  return out;
}
/** Prying `ms` after the start: two heaves, then the plank comes off. out = { pull: 0..1, free: 0..1 } */
function pryAt(ms, out) {
  const k = ms / BOARD.pryMs, heave = Math.sin(Math.PI * clamp01((k * 2.5) % 1)) ** 0.7;
  out.free = smooth(0.82, 0.97, k);
  out.pull = k < 0.8 ? heave * (k < 0.4 ? 0.7 : 1) : smooth(0.8, 0.95, k);
  return out;
}

// ---- the kid -------------------------------------------------------------------------------------

/**
 * opts: { color: CSS colour (one of PLAYER_COLORS) or index 0..9, name, lightGrid, patchMaterial }.
 * pose.stun = knocked down: sits on the floor and sees stars; pose.stunLeft = ms until the kid can move again and has to be up.
 * With a weapon: pose.held = item in his hand (0 none), pose.aim 0 .. 1 (default 1 = ready, 0 = at his side while he runs), pose.kick = share of the use that has passed
 * ((time since the shot) / KICK_MS[item], -1 or none = nothing), pose.shot = the item that was used if it is not the one in his hand any more, pose.loaded = false: no rocket in it.
 * pose.search 0 .. 1 = head first in a piece of furniture, pose.tumble 0 .. 1 = blown over (with the cap in the air). Afterwards item, form and grip(matrix) say
 * what is to be drawn in his hands (arms.carry() does it), muzzle(vector) where the shot leaves. opts.fx: things fly out of the furniture and off his head by themselves.
 * Besides the Character interface: kid (index), setFar(on) for far away, setColor(color or index), joke() waves hello at once.
 */
export function createKid(THREE, opts = {}) {
  let far = false, shapes = null, index = kidIndex(opts.color ?? 0) % MODELS.length, name = opts.name ?? '', key = null, C = null;
  const detail = opts.lightGrid?.lean ? 0.58 : 0.92;
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), M = () => new THREE.Matrix4();
  const matrices = new Float32Array(BONE.COUNT * 16), group = new THREE.Group(), skin = createSkin(THREE, new THREE.BufferGeometry(), opts, matrices);
  group.add(skin.mesh);

  const frame = () => ({ position: V(), rotation: new THREE.Euler(0, 0, 0, 'YXZ'), scale: V(1, 1, 1), matrix: M() });
  const rig = frame(), torso = frame(), head = frame(), plank = frame(), mallet = frame(), stars = frame(), bed = frame(), q = new THREE.Quaternion(), e = new THREE.Euler(), m = M(), m2 = M(), size = V();
  const settle = f => f.matrix.compose(f.position, q.setFromEuler(f.rotation), f.scale);
  const put = (i, matrix) => matrix.toArray(matrices, i * 16);
  const pin = (i, parent, local) => put(i, m2.multiplyMatrices(rig.matrix, parent).multiply(local));
  const hide = i => { matrices.fill(0, i * 16, i * 16 + 16); for (const k of [0, 5, 10]) matrices[i * 16 + k] = 1e-5; matrices[i * 16 + 13] = 0.5; matrices[i * 16 + 15] = 1; };
  // limbs, hands and feet are placed in the space of the rig
  const lay = (i, matrix) => put(i, m2.multiplyMatrices(rig.matrix, matrix));
  /** Limb i from a to b. It keeps its side turned the same way as in the frame before, so that the pictures on a sleeve do not spin. */
  const turned = Array.from({ length: 8 }, () => V(1, 0, 0)), ax = V(), ay = V(), az = V(), long = V();
  function place(i, a, b, r) {
    const side = turned[i], len = Math.max(1e-4, ay.subVectors(b, a).length());
    ay.divideScalar(len); side.x += 0.03; side.addScaledVector(ay, -side.dot(ay));
    if (side.lengthSq() < 1e-4) side.set(ay.y, -ay.x, 0.01);
    side.normalize(); az.crossVectors(side, ay);
    lay(BONE.LIMB + i, m.makeBasis(ax.copy(side).multiplyScalar(r), long.copy(ay).multiplyScalar(len), az.multiplyScalar(r)).setPosition(a));
  }

  const extra = spec => ({ spec, pivot: V(...spec.pivot), pos: V(), rot: new THREE.Euler(), scale: V(1, 1, 1), world: M() });
  let p = null;
  function dress() {
    const next = `kid:${index}:${detail}`;
    if (next === key) return;
    const fresh = acquire(next, () => sculpt(THREE, index, detail));
    undress();
    key = next; shapes = fresh; C = fresh.model; skin.mesh.geometry = far ? fresh.far : fresh.geometry;
    p = { x: C.x.map(extra), hang: C.hang, at: V(), headAt: V(), look: { x: 0, y: 0 }, kick: [0, 0], reach };
    joke = null;
  }
  function undress() { if (key) release(key, set => { set.geometry.dispose(); set.far.dispose(); }); key = null; }

  const heading = createHeading(), blink = createBlink(), step = {}, blow = {}, heave = {};
  const hands = [V(), V()], hip = V(), foot = V(), knee = V(), shoulder = V(), elbow = V(), pole = V(), grip = V(), shift = V();
  const w = { move: 0, run: 0, crouch: 0, air: 0, ghost: 0, taunt: 0, board: 0, stun: 0, joke: 0, arm: 0, aim: 1, search: 0 };
  const seed = Math.random() * 100;
  let drift = 0, clock = seed, phase = 0, lastY = null, vy = 0, lastYaw = null, turn = 0, land = 0, wasAir = false, gazeX = 0, gazeY = 0, gazeIn = 1, open = 0.2, boardT = 0, prying = false, half = 0.13, duty = 0.44;
  let joke = null, jokeT = -1, jokeIn = 2 + Math.random() * 7, told = Math.floor(seed), capY = null, capV = 0;
  // the arsenal: what is in his hands, where, and what the last shot does to him
  const gear = frame(), st = {}, load = V(), cap = frame(), capWorld = M(), OFF = V(); let shown = 0, form = 0, hidden = true, lastKick = -1, dug = 0, blown = false, downT = 0;
  /** What is going on, for act(): weights 0..1, clock t, joke = 0..1 through the idle joke and jw its weight, cap = how the two parts of the cap's tail swing. */
  const s = { cap: [0, 1].map(() => ({ lift: 0, swing: 0, vl: 0, vs: 0 })) };
  /** Blend hand i towards a point: x outwards from the middle, y above the floor, z forward is negative. */
  function reach(i, k, x, y, z) { const h = hands[i], side = i ? 1 : -1; h.set(mix(h.x, side * x, k), mix(h.y, y - C.hip, k), mix(h.z, z, k)); }
  /** The tail of the cap: two springs in a row. top = height of the head in the world, pull = where the wind of running wants it. */
  function swingCap(dt, top, calmly, run, wind) {
    if (dt <= 0) return;
    const v = capY === null ? 0 : clamp((top - capY) / dt, -6, 6), jolt = clamp((v - capV) / dt, -60, 60); capY = top; capV = v;
    let { lift, swing } = { lift: clamp(0.3 * run - 0.13 * v, -0.2, 1) * calmly, swing: wind };
    s.cap.forEach((c, i) => {
      const k = i ? 95 : 150, d = i ? 7 : 11;
      c.vl += ((lift - c.lift) * k - c.vl * d - jolt * (i ? 0.9 : 0.4) * calmly) * dt; c.vs += ((swing - c.swing) * k - c.vs * d) * dt;
      c.lift = clamp(c.lift + c.vl * dt, -0.22, i ? 1.5 : 1.15); c.swing = clamp(c.swing + c.vs * dt, -1.3, 1.6);
      lift = c.lift * 0.45; swing = c.swing * 0.5;
    });
  }

  function update(dt, pose) {
    dt = Math.min(dt, 0.1);
    clock += dt;
    const caughtT = pose.caughtT ?? -1, tauntT = pose.taunt ?? -1, speed = pose.speed || 0;
    const ghost = !!pose.ghost || caughtT >= CAUGHT_GHOST_MS, launched = caughtT >= 0 && !ghost;
    group.position.set(pose.x, pose.y, pose.z);
    group.rotation.y = pose.yaw;

    const floored = !!pose.stun && !ghost && !launched, down = floored && !(pose.stunLeft < RISE_MS);       // sits on the floor, and gets up in time to run
    downT = floored || w.stun ? downT + dt : 0;
    w.move = damp(w.move, launched || floored ? 0 : smooth(0.1, 0.8, speed), 14, dt);
    w.run = damp(w.run, pose.sprint && speed > 2.5 && !pose.crouch && !launched && !ghost ? 1 : 0, 10, dt);
    const boarding = (pose.board ?? -1) >= 0 && !ghost && !launched;
    if (boarding) { boardT = pose.board; prying = !!pose.pry; }
    else {                                                                    // finish the blow that is on its way, then no more
      const stop = prying ? BOARD.pryMs : (Math.floor(boardT / BOARD.knockEveryMs + 0.2) + 0.7) * BOARD.knockEveryMs;
      boardT = Math.max(boardT, Math.min(boardT + dt * 1000, stop));
    }
    w.board = launched || ghost ? 0 : damp(w.board, boarding ? 1 : 0, boarding ? 16 : 11, dt);
    if (w.board < 0.004) w.board = 0;
    const B = w.board, build = prying ? 0 : B, pry = B - build;
    hammerAt(boardT, blow); pryAt(boardT, heave);
    w.crouch = damp(w.crouch, pose.crouch && !ghost && !boarding && !floored ? 1 : 0, 14, dt);
    w.air = damp(w.air, pose.air && !ghost ? 1 : 0, 16, dt);
    w.stun = damp(w.stun, down ? 1 : 0, down ? 13 : 9, dt); if (w.stun < 0.003) w.stun = 0;
    w.ghost = ghost ? damp(w.ghost, 1, 3, dt) : 0;
    w.taunt = tauntT >= 0 && tauntT < TAUNT_MS && !ghost && !launched && !boarding ? clamp01(tauntT / 120) * (1 - smooth(TAUNT_MS - 220, TAUNT_MS, tauntT)) : 0;
    if (dt > 0) {
      vy = damp(vy, lastY === null ? 0 : (pose.y - lastY) / dt, 14, dt);
      turn = damp(turn, lastYaw === null ? 0 : clamp(angDiff(pose.yaw, lastYaw) / dt, -8, 8), 8, dt);
      lastY = pose.y; lastYaw = pose.yaw;
    }
    if (wasAir && !pose.air) land = 1;
    wasAir = !!pose.air;
    land = damp(land, 0, 9, dt);
    // ---- a weapon, a drawer, a blast ----
    const kick = pose.kick >= 0 && pose.kick < 1 ? pose.kick : -1, tumble = pose.tumble > 0 && pose.tumble < 1 && !ghost && !launched ? pose.tumble : 0, gone = ghost || launched || boarding || tumble || pose.stun || w.taunt > 0.3;
    w.search = damp(w.search, pose.search > 0 && pose.search < 0.93 && !gone ? 1 : 0, 15, dt); if (w.search < 0.004) w.search = 0;
    const item = (kick >= 0 ? pose.shot : 0) || pose.held || 0, armed = holdable(item) && !gone && !pose.search;
    if (armed && item !== shown) { shown = item; w.arm = Math.min(w.arm, 0.15); }
    w.arm = damp(w.arm, armed ? 1 : 0, 17, dt); if (w.arm < 0.01) { w.arm = 0; if (!armed) shown = 0; }
    w.aim = damp(w.aim, pose.aim ?? 1, 13, dt);
    const W = w.arm, X = w.search;
    if (W) stance(shown, w.aim, kick, pose.pitch || 0, Math.sin(phase * TAU) * w.move, clock, st);
    if (kick >= 0 && (lastKick < 0 || kick < lastKick) && W) { const hard = shown === 1 ? 7 : shown <= 3 ? 17 : 0; s.cap[0].vl += hard; s.cap[1].vl += hard * 1.3; }                  // the cap jumps at every shot
    lastKick = kick;
    const sit = W * (st.sit ?? 0), spinning = W * (st.spin ?? 0), squat = W * (st.squat ?? 0), sat = tumble ? smooth(0.4, 0.54, tumble) * (1 - smooth(0.9, 1, tumble)) : 0, seated = Math.max(sit, sat, w.stun), thud = w.stun * (1 - smooth(0.14, 0.38, downT));       // thud: legs in the air on landing
    const calm = (1 - 0.92 * W) * (1 - X) * (tumble ? 0 : 1) * (1 - w.move) * (1 - w.taunt) * (1 - B) * (1 - w.stun) * (ghost || launched ? 0 : 1);

    // ---- when nothing happens for a while: the joke ----
    if (jokeT < 0 && calm > 0.95 && w.crouch < 0.1 && !pose.air && (jokeIn -= dt) < 0) { joke = C.jokes[told++ % C.jokes.length]; jokeT = 0; }
    if (jokeT >= 0) {
      jokeT += dt;
      w.joke = damp(w.joke, calm > 0.8 && w.crouch < 0.3 && !pose.air ? 1 : 0, 14, dt);
      if (!joke || jokeT > joke[0] || (w.joke < 0.02 && jokeT > 0.3)) { jokeT = -1; w.joke = 0; jokeIn = 5 + Math.random() * 9; }
    }

    const alpha = pose.alpha ?? 1;
    skin.mesh.visible = alpha > 0.02;
    skin.look(alpha);

    // ---- gait ----
    half = mix(mix(0.135, 0.2, w.run), 0.1, w.crouch) ; duty = mix(mix(0.44, 0.32, w.run), 0.55, w.crouch);
    phase = (phase + speed * dt * duty / (2 * half)) % 1;
    const legs = Math.sin(phase * TAU), bob = Math.cos(phase * 2 * TAU);
    const breathe = Math.sin(clock * 2.3), fidget = smooth(0.7, 0.95, Math.sin(clock * 0.62)) * calm * (1 - w.crouch) * (1 - w.joke);
    const groove = tauntT / 1000 * TAU * 2.1, hips = Math.sin(groove);        // taunt beat
    Object.assign(s, { t: clock, dt, phase, legs, move: w.move, run: w.run, crouch: w.crouch, air: w.air, taunt: w.taunt, tt: tauntT / TAUNT_MS, groove, hips, calm, board: B, launched: launched ? 1 : 0, stun: w.stun, sit: seated, squat, lie: launched ? smooth(620, 1080, caughtT) : ghost ? 1 : 0, joke: jokeT < 0 ? 0 : jokeT / joke[0], jw: w.joke });

    // ---- the common pose ----
    p.y = C.hip - 0.1 * w.crouch - 0.03 * w.move * (1 - w.crouch) * (0.5 + 0.5 * bob) - 0.055 * land - 0.03 * w.taunt * Math.abs(hips) + 0.004 * breathe * calm
      + w.ghost * (0.24 + 0.05 * Math.sin(clock * 1.8)) + build * (0.022 * blow.lift - 0.02 * blow.hit) - pry * 0.05 * (1 - heave.free);
    p.lean = -0.1 * w.move - 0.3 * w.run + -0.42 * w.crouch + 0.14 * w.air * (vy > 0 ? -1 : 1) + 0.12 * w.ghost - 0.1 * w.taunt - build * (0.17 - 0.12 * blow.lift) + pry * (-0.12 + 0.5 * heave.pull);
    p.squash = (1 - 0.4 * w.crouch) * (1 - 0.16 * land) * (1 + 0.02 * breathe * calm) * (1 + 0.07 * w.air);
    p.twist = legs * 0.16 * w.move * (1 - 0.5 * w.run) + 0.3 * fidget * Math.sin(clock * 1.1) + build * (0.2 - 0.42 * blow.lift);
    p.roll = legs * 0.07 * w.move + 0.2 * hips * w.taunt + 0.1 * w.stun * Math.sin(clock * 5);
    p.at.set(0.045 * hips * w.taunt + 0.012 * Math.sin(clock * 0.9) * calm, 0, 0.07 * w.crouch + 0.03 * w.run - 0.05 * build + pry * (0.1 * heave.pull - 0.03));
    p.rigY = p.brow = p.toy = 0;
    p.headUp = -(0.04 + C.duck) * w.crouch; p.headAt.set(0, 0, -0.03 * w.run - 0.03 * w.crouch);
    const look = clamp((pose.pitch || 0) * 0.5, -0.5, 0.5);
    p.headX = look * 0.7 - 0.05 * w.run + 0.06 * bob * w.move + 0.14 * w.taunt * Math.abs(hips) + 0.1 * w.crouch - build * (0.12 + 0.1 * blow.hit) - pry * 0.25 * heave.pull * (1 - heave.free);
    p.headY = clamp(turn * 0.07, -0.4, 0.4) + 0.5 * fidget * Math.sin(clock * 1.7) - 0.2 * build;
    p.headZ = -legs * 0.06 * w.move - 0.18 * hips * w.taunt + 0.03 * Math.sin(clock * 1.3) * calm + 0.1 * build * blow.lift - 0.2 * w.stun * Math.sin(clock * 5 + 0.6);
    const scared = Math.max(w.run, w.air * 0.7, launched ? 1 : 0);
    p.wide = 1 + 0.14 * scared; p.pupil = 1 - 0.42 * scared; p.dizzy = w.stun; p.grin = 0;
    p.shut = Math.max(blink(dt), 0.1 * w.crouch, 0.12 * w.taunt, 0.85 * build * blow.hit, 0.8 * pry * heave.pull * (1 - heave.free));
    p.yell = launched ? 1 : Math.max(w.run * (0.75 + 0.25 * Math.sin(clock * 15)), w.taunt * 0.75, w.air * 0.55, w.ghost * 0.5, build * 0.5 * blow.hit, pry * (0.35 + 0.5 * heave.pull), 0.5 * w.stun);
    if ((gazeIn -= dt) < 0) { gazeIn = 0.5 + Math.random() * 2; gazeX = (Math.random() - 0.5) * 0.9; gazeY = (Math.random() - 0.4) * 0.4; }
    p.look.x = gazeX * calm * (1 - w.joke) + clamp(turn * 0.12, -0.5, 0.5) + 0.12 * scared * Math.sin(clock * 31); p.look.y = gazeY * calm * (1 - w.joke) + look * 0.4;
    p.kick[0] = p.kick[1] = 0;
    for (const x of p.x) { x.pos.set(0, 0, 0); x.rot.set(0, 0, 0); x.scale.set(1, 1, 1); }

    const dx = C.shoulder[0] - 0.135, dy = C.shoulder[1] - 0.57, flail = clock * 21, Y = C.hip + dy;
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1, f = Math.sin(flail + i * 2.1), g = Math.cos(flail * 0.83 + i * 1.3);
      hands[i].set((i ? 1 : -1) * (0.215 + dx), 0.07 + dy + 0.012 * breathe, -0.03);
      reach(i, fidget, 0.1 + dx * 0.3, Y + 0.12 + 0.02 * Math.sin(clock * 9), -0.2);                                // nervously rubbing hands
      reach(i, w.move * (1 - w.run), 0.17 + dx, Y + 0.2 + 0.03 * bob, -0.15 - 0.06 * legs * side);              // tiptoe: paws up
      reach(i, w.run, 0.33 + dx + 0.05 * g, Y + 0.42 + 0.12 * f, -0.05 + 0.14 * g);                                    // aaaah
      reach(i, w.crouch, 0.17 + dx, Y + 0.09, -0.17 - 0.05 * legs * side * w.move);
      reach(i, w.air, 0.34 + dx, Y + (vy > 0 ? 0.36 : 0.5), -0.04);
      reach(i, w.taunt, dx + mix(0.28, 0.34, i ? hips * 0.5 + 0.5 : 0.5 - hips * 0.5), Y + 0.3 + 0.2 * hips * side, -0.06);
      reach(i, w.ghost, 0.2 + dx, Y + 0.24 + 0.03 * Math.sin(clock * 2.4 + i), -0.2);                              // woooo
      if (i) reach(i, w.stun, 0.285 + dx * 0.5, 0.95 + 0.015 * Math.sin(clock * 7), -0.06); else reach(i, w.stun, 0.27 + dx, 0.28, 0.09);                // one hand at the head, one on the floor
      reach(i, thud, 0.33 + dx, Y + 0.36, -0.06);
    }
    if (X) for (let i = 0; i < 2; i++) reach(i, X, 0.11 + 0.05 * Math.sin(clock * 17 + i * 3), 0.93 + 0.1 * Math.sin(clock * 15 + i * Math.PI), -0.16 + 0.08 * Math.cos(clock * 15 + i * Math.PI));       // rummaging, over his head
    if (tumble) for (let i = 0; i < 2; i++) { const down = smooth(0.4, 0.54, tumble); reach(i, 1, mix(0.36, 0.2, down) + dx, Y + mix(0.42 + 0.08 * f0(i), -0.05, down), mix(-0.05, 0.08, down)); }
    if (jokeT >= 0) joke[1](p, s);
    const stern = W * (1 - 0.75 * w.run * (1 - w.aim)) * (1 - 0.8 * (st.shock ?? 0));
    if (W) {
      p.twist = mix(p.twist, st.twist + 0.3 * p.twist, W); p.lean += st.lean * W - 0.86 * squat; p.y -= 0.115 * squat; p.at.z += 0.08 * squat - 0.05 * W * st.slide;
      p.headX = mix(p.headX, 0.75 * (pose.pitch || 0) + st.headX - 0.5 * st.lean + 0.3 * squat, W * 0.9); p.headY = mix(p.headY, st.headY + 0.3 * p.headY, W); p.headZ = mix(p.headZ, st.headZ + 0.4 * p.headZ, W);
      p.headAt.x += st.shift * W;                                                                                      // room for the tube, and an eye for the sights
    }
    p.y = mix(p.y, 0.135, seated); p.lean = mix(p.lean, 0.16 + (st.flung ?? 0) * 0.3 * W + 0.22 * thud, seated); p.squash *= 1 - 0.12 * w.stun * smooth(0.1, 0.16, downT) * (1 - smooth(0.18, 0.34, downT)); if (X) { p.lean *= 1 - X; p.headX = mix(p.headX, 0.2 * Math.sin(clock * 6) - 0.15, X); p.headZ += 0.2 * X * Math.sin(clock * 8); }
    const sleep = s.lie;
    p.toy = Math.max(p.toy, sleep);                                                                                       // lies on his chest
    C.act(p, s);
    if (W) {                                                                 // a professional at work
      const shock = W * (st.shock ?? 0); p.look.x *= 1 - stern; p.look.y *= 1 - stern; p.wide = mix(p.wide, 1, stern) + 0.16 * shock; p.pupil = mix(p.pupil, 0.95, stern) - 0.3 * shock;
      p.shut = Math.max(p.shut * (1 - shock), 0.36 * stern); p.yell = mix(p.yell, Math.max(0.02, shock * 0.95), W * (1 - w.run * (1 - w.aim))); p.grin *= 1 - stern; p.dizzy = Math.max(p.dizzy, spinning * (st.dizzy ?? 0));
      if (kick >= 0 && kick < 0.12 && shown < 4) p.shut = 1;
      const brow = p.x[2]; brow.scale.y = Math.max(1e-4, brow.scale.y * (1 - smooth(0.35, 0.6, stern)));
    }
    if (tumble) { p.yell = 1 - 0.7 * sat; p.dizzy = Math.max(sat, 0.3); p.wide = 1.15; }
    // bonked: arms fly up, then he goes limp and folds his hands on his tummy
    const dazed = launched ? smooth(60, 260, caughtT) * (1 - sleep) : tumble ? 0.85 * sat : 0.85 * w.stun;
    if (launched || ghost) {
      for (let i = 0; i < 2; i++) { reach(i, 1, 0.33 + dx, Y + 0.44 + 0.08 * Math.sin(flail + i * 2.1), 0.05); reach(i, sleep, 0.055, 0.5 + 0.006 * Math.sin(clock * 1.8), -0.2); }
      p.lean *= 1 - sleep; p.twist *= 1 - sleep; p.dizzy = 1 - sleep; p.shut = Math.max(p.shut, sleep); p.yell = mix(1, 0.3 + 0.18 * Math.sin(clock * 1.8), sleep); p.brow *= 1 - sleep; p.headZ += 0.16 * sleep; p.headX = mix(p.headX, 0.1, sleep); p.wide = 1;
      p.squash *= 1 + 0.03 * sleep * Math.sin(clock * 1.8);
    }

    // ---- frames ----
    const bend0 = Math.sqrt(p.squash);
    torso.position.set(p.at.x, p.y, p.at.z);
    torso.rotation.set(p.lean, p.twist, p.roll);
    torso.scale.set(1 / bend0, p.squash, 1 / bend0);
    settle(torso);
    head.position.set(C.head.pivot[0], C.head.pivot[1] - C.hip, C.head.pivot[2]).add(p.headAt).applyMatrix4(torso.matrix);
    head.position.y += p.headUp;
    head.rotation.set(p.headX + 0.35 * p.lean * (1 - w.crouch), p.headY, p.headZ);
    settle(head);

    // whole-body tricks, around the belly
    const spin = clamp01((tauntT - 900) / 520), belly = 0.55;
    rig.scale.setScalar(1);
    let up = 0, nap = 0;
    if (launched || ghost) {                                                  // bonk: flat as a pancake, a dizzy hop, and down on a cloud that carries him off
      const t = ghost ? CAUGHT_GHOST_MS : caughtT, hit = 1 - smooth(0, 160, t), hop = clamp01((t - 90) / 560);
      nap = smooth(520, 1000, t); drift = ghost ? drift + dt : 0;
      rig.scale.set(1 + 0.45 * hit, 1 - 0.5 * hit, 1 + 0.45 * hit);
      up = 0.5 * Math.sin(Math.PI * Math.min(1, hop * 1.02)) ** 0.8 * (1 - nap) + nap * (0.1 + 0.03 * Math.sin(clock * 1.7)) + 0.42 * easeOut(clamp01(drift / 1.5));
      rig.rotation.set(1.42 * nap, TAU * easeOut(hop), 0.05 * nap * Math.sin(clock * 1.3));
      q.setFromEuler(rig.rotation);
      rig.position.set(0, up + mix(belly, 0.47, nap), 0).sub(shoulder.set(0, belly, 0).applyQuaternion(q));
    } else if (tumble) {                                                       // blown over: backwards head over heels, then he sits there
      const air = clamp01(tumble / 0.56), y = 0.52 * Math.sin(Math.PI * air) + belly; rig.rotation.set(TAU * smooth(0, 1, air), 0, 0.12 * Math.sin(air * 5)); q.setFromEuler(rig.rotation);
      rig.position.set(0, y, 0).sub(shoulder.set(0, belly, 0).applyQuaternion(q)); if (air >= 1) rig.position.set(0, 0, 0);
    } else if (X) {                                                            // head first in a drawer, feet off the floor
      rig.rotation.set(-1.38 * X, 0, 0.1 * X * Math.sin(clock * 9)); q.setFromEuler(rig.rotation);
      rig.position.set(0, mix(belly, 0.6 + 0.02 * Math.sin(clock * 15), X), -0.16 * X).sub(shoulder.set(0, belly, 0).applyQuaternion(q));
    } else if (spinning) { rig.rotation.set(0, st.turned * W, 0); rig.position.set(0, 0.035 * spinning, 0);
    } else { rig.rotation.set(0, w.taunt ? smooth(0, 1, spin) * TAU : 0, 0); rig.position.set(0, p.rigY + w.taunt * 0.16 * Math.sin(Math.PI * spin), 0); }
    settle(rig);
    put(BONE.BODY, m.multiplyMatrices(rig.matrix, torso.matrix)); put(BONE.HEAD, m.multiplyMatrices(rig.matrix, head.matrix));

    if (dazed > 0.02) {
      stars.position.set(0, launched ? up + 1.3 : 1.36 - 0.35 * w.crouch - 0.17 * seated, 0); stars.rotation.set(0.2, clock * 7, 0.15); stars.scale.setScalar(dazed * (1.25 + 0.15 * Math.sin(clock * 14)));
      settle(stars); put(BONE.STARS, stars.matrix);
    } else hide(BONE.STARS);
    const fluff = launched ? smooth(640, 880, caughtT) * (1 + 0.25 * Math.sin(Math.PI * smooth(700, 1040, caughtT))) : ghost ? 1 : 0;
    if (fluff > 0.01) {
      bed.position.set(0, up + 0.215 - 0.16 * (1 - nap), 0.02); bed.rotation.set(0, 0, 0); bed.scale.set(fluff, fluff * (1 + 0.05 * Math.sin(clock * 1.7 + 1)), fluff * 1.15);
      settle(bed); put(BONE.CLOUD, bed.matrix);
      const u = (clock * 0.55) % 1, z = smooth(0.7, 1, sleep) * smooth(0, 0.35, u) * (1 - smooth(0.78, 1, u));
      bed.position.set(-0.05 + 0.05 * Math.sin(clock * 2), up + 0.78 + 0.22 * u, 0.36); bed.rotation.set(0, (pose.view ?? pose.yaw) - pose.yaw + 0.3 * Math.sin(clock * 0.9), 0); bed.scale.setScalar(Math.max(1e-4, z));
      settle(bed); put(BONE.ZZZ, bed.matrix);
    } else { hide(BONE.CLOUD); hide(BONE.ZZZ); }

    // ---- plank and mallet, held out in front (whole-body space, so the blows land where the plank is) ----
    const planked = smooth(0.15, 0.6, B);
    if (B) {
      const { pull, free } = heave;
      if (prying) {
        plank.position.set(0, 0.55 + 0.24 * free, -0.4 + 0.07 * pull - 0.02 * free);
        plank.rotation.set(-0.5 * free, 0.16 * pull, 0.08 - 0.2 * pull + 0.03 * Math.sin(clock * 60) * pull * (1 - free));
      } else {
        plank.position.set(0, 0.54 - 0.008 * blow.hit, -0.4 - 0.02 * blow.hit);
        plank.rotation.set(0, 0, -0.09 + 0.05 * blow.hit * Math.sin(boardT * 0.09));
        const tilt = mix(0.5, -0.85, blow.lift);
        mallet.position.set(mix(0.21, 0.37 + dx * 0.6, blow.lift), mix(0.375, 0.76, blow.lift), mix(-0.225, -0.03, blow.lift));
        mallet.rotation.set(-tilt, 0, -0.25 * blow.lift);
      }
      plank.scale.setScalar(Math.max(1e-4, planked)); mallet.scale.setScalar(prying ? 1e-4 : Math.max(1e-4, planked));
    }

    // ---- the thing in his hands: it hangs on the shoulders, looks where he looks, and the hands go to it ----
    if (W) {
      const up = torso.position.y - C.hip, squash = p.squash, low = (y) => C.hip + up + (y - C.hip) * squash, pivotY = low(0.62), swing = Math.sin(p.lean * 0.6);
      e.set(st.aim, 0, 0); OFF.set(st.at[0], low(st.at[1]) - pivotY - (shown > 4 ? (shown === 5 ? 0.2 : 0.13) * w.crouch : 0), st.at[2]).applyEuler(e);          // crouched the chin is low: no trap in front of his eyes
      gear.position.set(OFF.x + torso.position.x, OFF.y + pivotY, OFF.z + swing * (st.at[1] - C.hip) + 0.04 * W); if (seated && shown === 2) gear.position.y = Math.max(gear.position.y, 0.24);
      gear.rotation.set(st.aim + st.turn[0], st.turn[1], st.turn[2]); gear.scale.setScalar(Math.max(1e-4, smooth(0.1, 0.8, W))); settle(gear);
    }
    hidden = !W || st.hidden || !shown; form = shown === 3 && (pose.loaded === false || kick >= 0) ? 1 : 0;

    // ---- arms ----
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      shoulder.set(side * C.shoulder[0], C.shoulder[1] - C.hip, 0).applyMatrix4(torso.matrix);
      const h = hands[i].applyMatrix4(torso.matrix);
      if (B) {
        if (i && !prying) grip.copy(mallet.position);
        else grip.set(prying ? (i ? 0.24 : -0.24) : -0.27, prying ? 0 : -0.045, 0.065).applyEuler(plank.rotation).add(plank.position);
        h.lerp(grip, B);
        if (i && !prying) mallet.position.copy(h);                                                       // both follow the hands in and out
        else if (!i) shift.subVectors(h, grip).setX(prying ? 0 : h.x - grip.x);
      }
      if (W) {
        const on = i ? W : W * (1 - st.free), g = i ? st.right : st.left;
        if (st.squat) h.lerp(load.set(side * 0.085, 0.085 + 0.075 * Math.max(0, Math.sin(st.pat + i * Math.PI)), -0.39), squat);                    // pat, pat
        else if (!st.hidden || st.throwing) { load.set(...g).applyMatrix4(gear.matrix); h.lerp(load.addScaledVector(OFF.subVectors(shoulder, load).normalize(), 0.042), on); }
        if (!i && st.free) h.lerp(load.set(-0.2 - 0.12 * (1 - w.aim), mix(0.72 + 0.1 * Math.sin(clock * 17) * w.run, 0.66 + 0.16 * (pose.pitch || 0) - 0.2 * w.crouch, w.aim), mix(-0.12, -0.34, w.aim)), W * st.free * 0.9);        // the other arm points the way
      }
      bend(elbow, shoulder, h, C.arm, C.arm, pole.set(side * 0.8, -0.6, 0.5));
      place(i * 2, shoulder, elbow, C.limb[0]);
      place(i * 2 + 1, elbow, h, C.limb[1] * (1 + 0.14 * w.run * Math.sin(clock * 34 + i * 2)));                              // the sleeves flap
      const across = turned[i * 2 + 1]; ay.subVectors(elbow, h).normalize(); m.makeBasis(across, ay, az.crossVectors(across, ay)).setPosition(h);
      if (!i) leftHand.multiplyMatrices(rig.matrix, m);
      if (W) m.multiply(m2.makeScale(1 + 0.16 * W, 1 + 0.2 * W, 1 + 0.16 * W).setPosition(0, 0.002 * W, 0));            // whoever holds something has the whole hand out of the sleeve
      lay(BONE.HAND + i, m);
    }
    if (B) { plank.position.add(shift); settle(plank); settle(mallet); lay(BONE.PLANK, plank.matrix); lay(BONE.MALLET, mallet.matrix); } else { hide(BONE.PLANK); hide(BONE.MALLET); }

    // ---- legs ----
    const way = heading(pose, dt);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      gait(step, phase + i * 0.5, half, duty);
      let lift = step.lift * mix(mix(0.075, 0.105, w.run), 0.04, w.crouch) * w.move, tilt = step.tilt * w.move * (way.z < 0.2 ? 1 : -0.4);
      let fx = side * mix(0.085, 0.12, w.crouch) + way.x * step.along * w.move, fz = way.z * step.along * w.move;
      tilt -= 0.28 * w.move * (1 - w.run) * (1 - w.crouch) * (step.lift > 0 ? 0 : 1);                      // up on tiptoe
      lift += w.taunt * 0.09 * Math.max(0, hips * side) + p.kick[i]; fz -= p.kick[i] * 0.9; tilt += p.kick[i] * 2.5;
      fz = mix(fz, (i ? 0.1 : -0.1) * C.stride, w.air); lift = mix(lift, (i ? 0.05 : 0.11) * C.stride, w.air); tilt = mix(tilt, -0.5, w.air);
      fx += side * B * mix(0.03, 0.06, pry); fz += build * (i ? 0.07 : -0.08) + pry * (i ? 0.13 : -0.1);       // a firm stand
      tilt += build * (i ? -0.3 * blow.lift : 0) + pry * (i ? -0.2 : 0.35) * heave.pull;
      if (W) { fx += side * 0.035 * W * (1 - w.move); fz += W * (1 - w.move) * (1 - squat) * (i ? 0.05 : -0.06) - 0.2 * W * st.slide; tilt += 0.55 * W * st.slide; if (squat) fz += squat * (i ? 0.12 : 0); }
      if (spinning) { fx = mix(fx, i ? 0.03 : -0.02, spinning); fz = mix(fz, i ? -0.03 : 0, spinning); lift = mix(lift, i ? 0.13 : 0.0, spinning); tilt = mix(tilt, -0.75, spinning); }               // on the tip of one slipper
      if (seated) { const fly = Math.max(sit * (st.flung ?? 0), 0.8 * thud); fx = mix(fx, side * 0.13, seated); fz = mix(fz, -0.27 + 0.06 * fly - 0.07 * (1 - C.stride), seated); lift = mix(lift, 0.035 + 0.3 * fly, seated); tilt = mix(tilt, 1.05 + 0.1 * Math.sin(clock * 9 + i), seated); }
      if (X || (tumble && !sat)) { const k = X || 1; fx = mix(fx, side * 0.09, k); fz = mix(fz, 0.1 * Math.sin(clock * 14 + i * Math.PI), k); lift = mix(lift, 0.03 + 0.05 * Math.sin(clock * 14 + i * Math.PI), k); tilt = mix(tilt, -0.7, k); }
      if (launched || ghost) { fx = side * mix(0.17, 0.1, sleep); fz = mix(0.05 * Math.sin(flail + i * 3), i ? -0.03 : -0.07, sleep); lift = mix(0.05, i ? 0.02 : 0.05, sleep); tilt = mix(0.4, 0.12, sleep); }
      const lever = tilt < 0 ? 0.1 : -0.05, a = Math.abs(tilt), cos = Math.cos(a), sin = Math.sin(a);
      foot.set(fx, lift + ANKLE * cos + Math.abs(lever) * sin, fz - lever + lever * cos + (tilt < 0 ? -1 : 1) * ANKLE * sin);
      hip.set(side * HIP_X, 0, 0).applyMatrix4(torso.matrix);
      bend(knee, hip, foot, LEG, LEG, pole.set(side * mix(0.25, 1, w.crouch), 0, -1));
      place(4 + i * 2, hip, knee, C.limb[2]);
      place(5 + i * 2, knee, foot, C.limb[3]);
      lay(BONE.FOOT + i, m.compose(foot, q.setFromEuler(e.set(tilt, -side * mix(0.15, 0.5, w.crouch), 0)), size.setScalar(1)));
    }

    // ---- face ----
    const E = C.eyes, HP = C.head.pivot;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, roll = clock * 9 + i * 2.5;
      m.compose(shoulder.set(side * E.at[0] - HP[0], E.at[1] - HP[1], E.at[2] - HP[2]), q.setFromEuler(e.set(0, -side * E.yaw, 0)), size.set(...E.r).multiplyScalar(p.wide));
      eye.multiplyMatrices(head.matrix, m); const k = smooth(0.7, 1, p.shut); pin(BONE.EYE + i, eye, m.makeScale(1 - 0.35 * k, 1 - 0.35 * k, 1 - 0.9 * k));         // shut: nothing white below the lashes
      // the pupil slides over the ball; its scale is about the point where it touches it
      const px = Math.max(0.3, p.pupil), yaw = side * E.yaw * 0.7 + clamp(p.look.x, -0.7, 0.7) + 0.45 * p.dizzy * Math.cos(roll), tip = clamp(p.look.y, -0.55, 0.55) + 0.45 * p.dizzy * Math.sin(roll);
      m.makeRotationFromEuler(e.set(tip, yaw, 0, 'YXZ')); e.order = 'XYZ';
      pin(BONE.PUPIL + i, eye, m.multiply(touch.makeScale(px, px, px * px).setPosition(0, 0, -1.02 + 1.02 * px * px)));
      // open: tipped back; worried: the inner corners are up
      const lidTurn = mix(E.open + 0.5 * scared + 0.35 * p.look.y - 0.2 * p.grin, -0.82, Math.max(p.shut, 0.35 * p.dizzy));
      m.compose(shoulder.set(0, 0, 0), q.setFromEuler(e.set(lidTurn, 0, -side * 0.3 * (1 - p.grin), 'ZXY')), size.setScalar(detail < 0.7 ? 1.18 : 1.145)); e.order = 'XYZ';
      pin(BONE.LID + i, eye, m);
    }
    open = damp(open, p.yell, 20, dt);
    const O = C.mouth;
    shoulder.set(O.at[0] - HP[0], O.at[1] - HP[1], O.at[2] - HP[2]);
    m.compose(shoulder, q.setFromEuler(e.set(O.pitch, 0, O.tilt ?? 0)), size.set(O.w * mix(0.92, 1, open) * (1 + 0.18 * p.grin) * (1 - 0.42 * stern), O.h * mix(0.6, 1.3, open) * (1 - 0.45 * stern), O.w));        // tight lips over a gun
    pin(BONE.MOUTH, head.matrix, m);

    // ---- cap, brows, and what only this kid has ----
    cap.position.set(0, 0, 0); cap.rotation.set(0, 0, 0);
    if (W && kick >= 0 && shown < 4) cap.position.y = (shown === 1 ? 0.03 : shown === 2 ? 0.12 : 0.05) * Math.sin(Math.PI * smooth(0, 0.6, kick));
    settle(cap); capWorld.multiplyMatrices(rig.matrix, head.matrix).multiply(cap.matrix);
    if (tumble) {                                                              // it goes up on its own and comes down on his head again
      const u = clamp01(tumble / 0.9), home = smooth(0.8, 1, u); load.setFromMatrixPosition(capWorld); OFF.set(0.32 * Math.sin(Math.PI * u), 0.75 + 1.15 * Math.sin(Math.PI * u ** 0.8), 0.1).lerp(load, home);
      m.compose(OFF, q.setFromEuler(e.set(5.5 * u * (1 - home), 7 * u, 2.5 * Math.sin(u * 6) * (1 - home))), size.setScalar(1)); if (home < 1) capWorld.copy(m);
      if (home > 0 && home < 1) capWorld.compose(OFF, q.slerp(new THREE.Quaternion().setFromRotationMatrix(m2.multiplyMatrices(rig.matrix, head.matrix)), home), size);
    }
    if (tumble && pose.lens && OFF.setFromMatrixPosition(capWorld).applyEuler(group.rotation).add(group.position).distanceTo(pose.lens) < CAP_AT_LENS) capWorld.scale(size.setScalar(1e-4));      // one would look into it
    put(BONE.CAP, capWorld); if (tumble) put(BONE.HAIR, m.multiplyMatrices(rig.matrix, head.matrix)); else hide(BONE.HAIR);
    if (stern > 0.35 && !tumble) pin(BONE.STERN, head.matrix, m.makeScale(1, Math.max(1e-4, smooth(0.35, 0.6, stern)), 1)); else hide(BONE.STERN);
    p.x.forEach((x, i) => {
      const { on } = x.spec, from = on === 'body' ? hipAt : on === 'head' ? C.head.pivot : on === 'hand' ? wrist : p.x[on].spec.pivot;
      m.compose(shoulder.set(x.pivot.x + x.pos.x - from[0], x.pivot.y + x.pos.y - from[1], x.pivot.z + x.pos.z - from[2]), q.setFromEuler(x.rot), size.copy(x.scale));
      if (on === 'head' && i < 2) x.world.copy(capWorld); else if (on === 'body' || on === 'head') x.world.multiplyMatrices(rig.matrix, on === 'head' ? head.matrix : torso.matrix); else if (on === 'hand' && W > 0.35) x.world.multiplyMatrices(rig.matrix, torso.matrix).multiply(BELT);          // both hands are needed: the cuddly toy goes into the belt
      else x.world.copy(on === 'hand' ? leftHand : p.x[on].world);
      put(BONE.X + i, x.world.multiply(m));
    });
    const away = launched || ghost;
    skin.mesh.userData.all = B > 0 || !!tumble || away || dazed > 0.02;
    swingCap(dt, away || tumble || X ? 0 : pose.y + rig.position.y + head.position.y, away || X ? 0 : 1, w.run + 0.2 * w.move + 3 * spinning, away ? 0 : C.hang * (0.75 * w.run + 0.15 * w.move) - 0.06 * turn + 0.18 * legs * w.move + 0.35 * hips * w.taunt);
    if (opts.fx) {
      if (X > 0.6 && (dug -= dt) < 0) { dug = 0.13; const c = Math.cos(pose.yaw), n = Math.sin(pose.yaw); opts.fx.rummage?.(pose.x - n * 0.35, pose.y + 0.6, pose.z - c * 0.35, pose.yaw); }
      if (tumble && !blown) opts.fx.capOff?.(OFF.set(pose.x, pose.y + 1.15, pose.z), PLAYER_COLORS[index]); blown = !!tumble;
    }
  }
  const f0 = i => Math.sin(clock * 21 + i * 2.1);
  const BELT = M().makeRotationY(0.6).setPosition(-0.19, 0.13, 0.03);
  const leftHand = M(), wrist = [0, 0, 0], hipAt = [0, 0.3, 0];
  const eye = M(), touch = M();

  dress();
  const character = finishCharacter(THREE, group, opts, 1.6, () => PLAYER_COLORS[index], {
    update,
    setColor(next) { index = kidIndex(next) % MODELS.length; dress(); character.setName(name); },
    joke() { joke = wave; jokeT = 0; },
    setFar(on) { if (on !== far) { far = on; skin.mesh.geometry = far ? shapes.far : shapes.geometry; } },          // the same bones, fewer triangles
    /** The matrix (in the world) of the thing in his hands; false = there is nothing to draw. Its place counts even while it is hidden. */
    grip(out) { group.updateMatrix(); out.multiplyMatrices(group.matrix, rig.matrix).multiply(gear.matrix); return !hidden && group.visible && skin.mesh.visible; },
    /** Where the shot leaves the barrel of what he holds. */
    muzzle(out) { character.grip(touch); return out.set(...MUZZLE[shown] ?? [0, 0, 0]).applyMatrix4(touch); },
    dispose() { undress(); skin.dispose(); },
  });
  Object.defineProperties(character, { item: { get: () => (hidden || !group.visible || !skin.mesh.visible ? 0 : shown) }, form: { get: () => form }, kid: { get: () => index }, far: { get: () => far } });
  const setTag = character.setName;
  character.setName = next => { if (next) name = next; setTag(next); };
  return character;
}
/** The name the rest of the game knows. */
export { createKid as createHider };
