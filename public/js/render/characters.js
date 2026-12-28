// Procedural characters: Tung Tung Tung Sahur (seeker) and the pyjama kids (hiders). No assets.
// Models face -Z at yaw 0. Limbs are solved with IK between joints and drawn as one InstancedMesh, so a
// whole character is 10-11 draw calls (seeker, 2 more during the slam) or 6-8 (hider, 2 more while
// boarding up) and limbs can never come apart. With the lean materials of quality 'low' a hider is one mesh whose
// parts are moved in the vertex shader: 2 draw calls with the name tag.
import { PLAYER_COLORS, SWING, SLAM, CALL, BOARD, clamp, angDiff } from '../shared/constants.js';
import { applyLightGrid } from './lighting.js';
import {
  TAU, clamp01, mix, smooth, easeOut, damp, gauss, hashString, acquire, release, idOf,
  bake, fuse, lathe, bend, limbPlacer, gait, canvas, canvasTexture,
} from './anim.js';
import { EYE, ORIGIN_Y, ANKLE, BAT_TIP, BAT_BUTT, BONES, skew, bendLimb, buildSeekerParts } from './sahur-model.js';

/** Crisp text sprite. Dispose with sprite.userData.dispose(). */
export function createNameTag(THREE, text, color = '#ffffff') {
  const px = 64, pad = 20, font = `800 ${px}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  const probe = canvas(1, 1).getContext('2d');
  probe.font = font;
  const el = canvas(Math.ceil(probe.measureText(text).width) + pad * 2, px + pad * 2), ctx = el.getContext('2d');
  ctx.font = font; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(16,14,30,.9)'; ctx.fillStyle = color;
  ctx.strokeText(text, pad, el.height / 2); ctx.fillText(text, pad, el.height / 2);
  const map = canvasTexture(THREE, el);
  const material = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material), h = 0.24;
  sprite.scale.set(h * el.width / el.height, h, 1);
  sprite.userData.dispose = () => { map.dispose(); material.dispose(); };
  return sprite;
}

// ---- shared plumbing ---------------------------------------------------------------------------

/** The lamp behind him: a thin warm line along one edge of the wood, wherever you look from. The lean shaders have the same as RIM. */
function addRim(material, name) {
  if (name !== 'log' && name !== 'wood' && name !== 'bat') return;
  material.userData.rim = true;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1.0, 0.8, 0.52) * (0.62 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 0.999), 4.2) * smoothstep(0.0, 0.8, -normal.x) * smoothstep(-0.7, -0.15, normal.y));`);
  };
  material.customProgramCacheKey = () => 'rim';
}

/**
 * A character's materials. The opaque set is shared through `key`; fading or turning into a ghost swaps every
 * mesh to private transparent clones, so other characters are not affected.
 * bones = { name of the material whose mesh is fused, matrices: Float32Array } for the lean materials.
 */
function createSkin(key, define, opts, bones = null) {
  const patch = (material, name) => {
    if (key.startsWith('seeker')) addRim(material, name);
    if (bones?.name === name) opts.lightGrid.lean(material, opts.lightGrid, { BONES: bones.matrices.length / 16 }, { uBones: { value: bones.matrices } });
    else if (opts.patchMaterial) opts.patchMaterial(material);
    else if (opts.lightGrid?.lean && material.userData.rim) opts.lightGrid.lean(material, opts.lightGrid, { RIM: '' });
    else if (opts.lightGrid) applyLightGrid(material, opts.lightGrid);
    return material;
  };
  const cacheKey = `${key}:${idOf(opts.lightGrid)}:${idOf(opts.patchMaterial)}`;
  const solid = acquire(cacheKey, () => {
    const set = define();
    for (const name in set) patch(set[name], name);
    return set;
  });
  const bound = [];
  let faded = null, mode = 'solid';
  return {
    solid,
    bind(mesh, name) { mesh.material = solid[name]; bound.push([mesh, name]); return mesh; },
    look(opacity, ghost) {
      const next = ghost ? 'ghost' : opacity < 0.995 ? 'faded' : 'solid';
      if (next !== 'solid' && !faded) {
        faded = {};
        for (const name in solid) {
          faded[name] = patch(solid[name].clone(), name);        // clone() drops onBeforeCompile, so patch again
          faded[name].transparent = faded[name].forceSinglePass = true;        // two passes would look the shader up twice per frame
        }
      }
      if (next !== mode) {
        mode = next;
        for (const [mesh, name] of bound) {
          mesh.material = (mode === 'solid' ? solid : faded)[name];
          mesh.castShadow = mode === 'solid' && mesh.userData.shadow === true;
        }
        for (const name in faded || {}) {
          faded[name].color.copy(solid[name].color);
          faded[name].emissive.copy(solid[name].emissive);
          if (ghost) { faded[name].color.set('#bfe4ff'); faded[name].emissive.set('#3d6f9c'); }
        }
      }
      if (mode !== 'solid') for (const name in faded) faded[name].opacity = opacity;
    },
    dispose() {
      for (const name in faded || {}) faded[name].dispose();
      release(cacheKey, set => { for (const name in set) set[name].dispose(); });
    },
  };
}

/** Mesh factory that sets shadow flags and a generous culling sphere for instanced parts. */
function partFactory(THREE, skin, height) {
  const sphere = new THREE.Sphere(new THREE.Vector3(0, height / 2, 0), height);
  return {
    mesh(geometry, material, parent, shadow = true) {
      const m = skin.bind(new THREE.Mesh(geometry), material);
      m.castShadow = m.userData.shadow = shadow;
      parent.add(m);
      return m;
    },
    instanced(geometry, material, count, parent, shadow = true) {
      const m = skin.bind(new THREE.InstancedMesh(geometry, undefined, count), material);
      m.castShadow = m.userData.shadow = shadow;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.boundingSphere = sphere.clone();
      parent.add(m);
      return m;
    },
  };
}

/** Movement direction in the character's own frame (so strafing and backing up step the right way), from position deltas. */
function createHeading() {
  let px = null, pz = 0, vx = 0, vz = -1;
  const out = { x: 0, z: -1 };
  return (pose, dt) => {
    if (px !== null && dt > 0) {
      const dx = pose.x - px, dz = pose.z - pz, d = Math.hypot(dx, dz);
      if (d > 0.002 && d < 1) { vx = damp(vx, dx / d, 14, dt); vz = damp(vz, dz / d, 14, dt); }
      else if (d <= 0.002) { vx = damp(vx, -Math.sin(pose.yaw), 6, dt); vz = damp(vz, -Math.cos(pose.yaw), 6, dt); }
    }
    px = pose.x; pz = pose.z;
    const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), n = Math.hypot(vx, vz) || 1;
    out.x = (vx * c - vz * s) / n; out.z = (vx * s + vz * c) / n;
    return out;
  };
}

/** Random blinks: returns 0 (open) .. 1 (shut). One takes `length` seconds; between two of them pass wait .. wait + spread, now and then he blinks twice. */
function createBlink(length = 0.16, least = 1.5, spread = 3.5, twice = 0.2) {
  let wait = 1 + Math.random() * 3, t = -1;
  return dt => {
    if (t < 0) { if ((wait -= dt) <= 0) t = 0; return 0; }
    t += dt / length;
    if (t >= 1) { t = -1; wait = Math.random() < twice ? 0.12 : least + Math.random() * spread; return 0; }
    return Math.sin(Math.PI * t);
  };
}

/** Primitive makers with segment counts for a level of detail k (1 = close up). */
function shapes(THREE, k) {
  const n = (count, least = 3) => Math.max(least, Math.round(count * k));
  return {
    n,
    ball: (w, h, ...arc) => new THREE.SphereGeometry(1, n(w, 5), n(h, 3), ...arc),
    capsule: (r, length) => new THREE.CapsuleGeometry(r, length, n(4, 1), n(8, 5)),
    torus: (r, tube, around, along, ...arc) => new THREE.TorusGeometry(r, tube, n(around, 4), n(along), ...arc),
    lathe: (profile, segments, ...arc) => lathe(THREE, profile, n(segments), ...arc),
  };
}

/** Bone-like limb of unit length and radius: knobbly ends, slimmer middle. capRatio = radius / length of a typical use. */
function unitLimb(THREE, capRatio, waist, segments, cap) {
  const profile = [[0.001, -capRatio]];
  for (let i = 1; i <= cap; i++) profile.push([Math.sin(i / cap * Math.PI / 2), -capRatio * Math.cos(i / cap * Math.PI / 2)]);
  if (waist < 0.9) profile.push([mix(1, waist, 0.7), 0.16], [waist, 0.4], [waist, 0.65], [mix(1, waist, 0.7), 0.86]);
  else profile.push([waist, 0.5]);
  for (let i = 0; i <= cap; i++) profile.push([Math.max(0.001, Math.cos(i / cap * Math.PI / 2)), 1 + capRatio * Math.sin(i / cap * Math.PI / 2)]);
  return lathe(THREE, profile, segments);
}

/** Assemble the public Character object around a root group. */
function finishCharacter(THREE, group, opts, tagHeight, tagColor, parts) {
  const character = {
    group, nameTag: null,
    setName(name) {
      if (character.nameTag) { group.remove(character.nameTag); character.nameTag.userData.dispose(); }
      character.nameTag = null;
      if (!name) return;
      character.nameTag = createNameTag(THREE, name, tagColor());
      character.nameTag.position.y = tagHeight;
      group.add(character.nameTag);
    },
    ...parts,
    dispose() {
      character.setName(null);
      group.removeFromParent();
      group.traverse(o => o.isInstancedMesh && o.dispose());
      parts.dispose();
    },
  };
  character.setName(opts.name);
  return character;
}

// ================================================================================================
// Tung Tung Tung Sahur
// ================================================================================================

const HIP_Y = ORIGIN_Y, HIP = { x: 0.088, y: 0.1, z: -0.035 }, [THIGH, SHIN] = BONES.leg;       // the torso turns about HIP_Y; the legs start inside the log
const SHOULDER = { x: 0.19, y: 0.543, z: -0.074 }, [UPPER_ARM, FOREARM] = BONES.arm, WRIST = 0.076;
/** How far from the middle of the log things have to stay, by height in torso space: the face is broader than the rest. */
const girth = y => mix(0.173, 0.29, smooth(0.52, 0.85, y));

/** The bat swing at `ms` since it started: angles are from straight ahead, positive to his left. */
function swingAt(ms, out) {
  const { windupMs: W, activeMs: A } = SWING, hit = W + A;
  const wind = easeOut(clamp01(ms / (W * 0.9))), strike = smooth(W - 25, hit + 10, ms), through = easeOut(clamp01((ms - hit) / 170)), back = smooth(hit + 230, 900, ms);
  out.hand = mix(mix(mix(-0.7, -2.15, wind), 0.8, strike) + 0.3 * through, -0.75, back);
  const lag = 0.55 * smooth(W - 40, W + 30, ms) * (1 - smooth(W + 40, hit + 40, ms));
  out.bat = out.hand - lag + 0.55 * through * (1 - back);
  out.twist = mix(mix(-0.55 * wind, 0.85, strike) + 0.25 * through, 0, back);
  out.across = 0.6 * strike * (1 - back);
  out.lean = mix(0.1 * wind, -0.26, strike) * (1 - back);
  out.y = mix(mix(mix(0.4, 0.62, wind), 0.4, strike), 0.36, back);
  out.up = mix(mix(1.1, 1.0, wind), -0.08, strike) + 1.0 * back;
  out.weight = clamp01(ms / 70) * (1 - smooth(720, SWING.cooldownMs, ms));
  return out;
}

/**
 * The ground slam, as key poses in beats: 0 = button, 1 = impact (SLAM.windupMs), 2 = free again (SLAM.recoverMs later).
 * [beat, hop, crouch, torso pitch, fists up, fists ahead (torso space), bat angle (0 = up, + = ahead), feet tucked, both hands on the bat, bat stuck, easing into this pose]
 */
const EASE = { soft: t => t * t * (3 - 2 * t), out: easeOut, fall: t => t * t };
const SLAM_KEYS = [
  [0, 0, 0, -0.05, 0.42, 0.46, 0.3, 0, 0, 0, 'soft'],
  [0.26, 0, 0.29, -0.52, 0.12, 0.5, 1.25, 0, 1, 0, 'soft'],          // gather: down on his haunches, bat low
  [0.36, 0, 0.27, -0.46, 0.2, 0.53, 1.05, 0, 1, 0, 'soft'],
  [0.6, 0.78, 0, 0.26, 1.13, 0.46, -0.5, 0.8, 1, 0, 'out'],          // leap: everything swings up and back
  [0.82, 0.86, 0, 0.4, 1.2, 0.43, -0.78, 1, 1, 0, 'soft'],           // hang time
  [1, 0, 0.26, -0.82, 0.74, 0.66, 1.5, 0, 1, 1, 'fall'],             // impact
  [1.13, 0, 0.35, -0.98, 0.74, 0.66, 1.5, 0, 1, 1, 'out'],           // the body sinks in after the bat
  [1.4, 0, 0.24, -0.72, 0.74, 0.66, 1.5, 0, 1, 1, 'soft'],
  [1.56, 0, 0.32, -0.5, 0.74, 0.66, 1.5, 0, 1, 1, 'soft'],           // leaning back to pull it out
  [1.72, 0, 0.08, 0.14, 0.62, 0.52, 0.35, 0, 1, 0, 'out'],
  [2, 0, 0, -0.02, 0.42, 0.46, 0.2, 0, 0, 0, 'soft'],
];
const SLAM_TRACKS = ['hop', 'crouch', 'pitch', 'up', 'ahead', 'angle', 'tuck', 'grip', 'stuck'];
const STUCK = { y: 0.37, z: -0.98, angle: 2.13 };                     // the bat with its tip in the ground, in front of his feet
const slamBeat = ms => (ms < SLAM.windupMs ? ms / SLAM.windupMs : 1 + (ms - SLAM.windupMs) / SLAM.recoverMs);
function slamAt(beat, out) {
  const i = clamp(SLAM_KEYS.findIndex(key => key[0] > beat), 1, SLAM_KEYS.length - 1), a = SLAM_KEYS[i - 1], b = SLAM_KEYS[i];
  const t = EASE[b[10]](clamp01((beat - a[0]) / (b[0] - a[0])));
  SLAM_TRACKS.forEach((name, k) => { out[name] = mix(a[k + 1], b[k + 1], t); });
  if (beat < 1) out.stuck = smooth(0.93, 1, beat);
  // the fists and the bat in the middle plane, relative to the ground below him
  const hipY = HIP_Y - out.crouch, c = Math.cos(out.pitch), s = Math.sin(out.pitch), rattle = beat > 1 ? 0.05 * Math.sin(beat * 95) * Math.exp((1 - beat) * 11) : 0;
  out.y = mix(out.hop + hipY + out.up * c + out.ahead * s, STUCK.y, out.stuck);
  out.z = mix(out.up * s - out.ahead * c, STUCK.z, out.stuck);
  out.bat = mix(out.angle - out.pitch, STUCK.angle + rattle, out.stuck);
  return out;
}

// Everything that glows on or below Sahur is one instanced quad mesh: two eye flares, the bat's halo, embers, and dust drawn in for the leap.
const GLOW_EMBERS = 26, GLOW_DUST = 34;
const GLOW_VERT = `
attribute float iId;
uniform float uTime, uUlt, uBlaze, uGather; uniform vec3 uBat[2]; uniform vec3 uEye[2];
varying vec2 vUv; varying vec4 vTint;
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
void main() {
  vUv = position.xy * 2.0;
  float a = hash(iId + 1.0), b = hash(iId + 37.0), c = hash(iId + 91.0), size, near = 0.0, age = fract(uTime * (0.7 + 0.6 * a) + b);
  vec3 p;
  if (iId < 2.0) { p = iId < 1.0 ? uEye[0] : uEye[1]; size = 0.34 + 0.05 * sin(uTime * 31.0 + iId); near = 0.16; vTint = vec4(1.0, 0.42, 0.08, uBlaze); }
  else if (iId < 7.0) {
    p = mix(uBat[0], uBat[1], 0.35 + (iId - 2.0) * 0.15); size = 0.26 + 0.05 * iId; near = 0.05;
    vTint = vec4(1.0, 0.36, 0.06, (0.17 + 0.05 * sin(uTime * 6.0 + iId)) * uUlt);
  } else if (iId < ${7 + GLOW_EMBERS}.0) {
    p = mix(uBat[0], uBat[1], 0.25 + 0.75 * c) + vec3(0.09 * sin(a * 40.0 + age * 5.0), 0.5 * age * age + 0.05 * age, 0.09 * cos(b * 40.0 + age * 4.0));
    size = 0.034 * (1.0 - age) + 0.008; vTint = vec4(1.0, 0.5 + 0.3 * a, 0.16, uUlt * smoothstep(0.0, 0.1, age) * (1.0 - age * age) * 1.4);
  } else {
    float turn = a * 6.2832 + age * 2.4, r = mix(0.7 + 2.2 * c, 0.25, age * age);
    p = vec3(cos(turn) * r, 0.05 + 0.3 * b * (1.0 - age) + 0.9 * age * age * age, sin(turn) * r);
    size = 0.05 + 0.05 * b; vTint = vec4(1.0, 0.62, 0.3, uGather * sin(3.1416 * age) * 0.8);
  }
  if (vTint.a < 0.01) size = 0.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * size;
  mv.xyz *= 1.0 - near / max(0.4, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FRAG = `
precision mediump float;
varying vec2 vUv; varying vec4 vTint;
void main() {
  float g = max(0.0, 1.0 - length(vUv)), a = (g * g + pow(g, 7.0) * 1.5) * vTint.a;
  gl_FragColor = vec4(mix(vTint.rgb, vec3(1.0, 0.95, 0.75), pow(g, 5.0)), a);
  #include <colorspace_fragment>
}`;

// The warning on the ground: the whole reach of the wave starts to glow, brighter and faster until the bat comes down.
// Nothing in it runs outwards, so nobody mistakes it for the wave.
const WARN_SIZE = SLAM.radius + 0.4;
const WARN_VERT = `
varying vec2 vP;
void main() { vP = position.xy * ${(WARN_SIZE * 2).toFixed(2)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(vP.x, 0.0, -vP.y, 1.0); }`;
const WARN_FRAG = `
uniform float uBeat, uTime; varying vec2 vP;
void main() {
  float r = length(vP), R = ${SLAM.radius.toFixed(2)}, a = atan(vP.y, vP.x), soft = fwidth(r);
  float rim = smoothstep(0.13 + soft, 0.05, abs(r - R)) * (0.55 + 0.45 * step(0.0, sin(a * 36.0 + uTime * 2.5)));
  float inside = step(r, R) * uBeat * (0.26 + 0.34 * smoothstep(R * 0.2, R, r)) * (0.7 + 0.3 * sin(uBeat * uBeat * 40.0));
  float run = fract(r * 0.22 + uTime * 1.7 + 0.37 * sin(a * 7.0)), ray = pow(max(0.0, sin(a * 9.0 + sin(a * 4.0) + r * 0.5)), 5.0);
  float pull = ray * run * run * smoothstep(1.0, 0.7, run) * smoothstep(R, 1.0, r) * 0.9;     // streaks drawn towards him
  float core = exp(-r * r * 1.6) * 0.45 * uBeat;
  float alpha = (rim * 0.9 + inside + pull + core) * smoothstep(0.0, 0.12, uBeat) * (1.0 - smoothstep(1.0, 1.12, uBeat)) * step(r, R + 0.15 + soft);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(mix(vec3(1.0, 0.2, 0.03), vec3(1.0, 0.6, 0.2), core), 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb, 0.6) * min(alpha, 1.0);              // premultiplied: part paint, part light, so it stays red on any floor
}`;

/**
 * opts: { lightGrid, name, quality, detailed }. detailed (default: unless quality is 'low') = a finer mesh and large textures,
 * about 24400 triangles; otherwise about 8980, which looks the same from three metres away.
 */
export function createSeeker(THREE, opts = {}) {
  const detailed = opts.detailed ?? opts.quality !== 'low', partsKey = `seeker-parts:${detailed}`, geo = acquire(partsKey, () => buildSeekerParts(THREE, detailed));
  const group = new THREE.Group(), rig = new THREE.Group(), torso = new THREE.Group();
  group.add(rig); rig.add(torso);
  torso.rotation.order = 'YXZ';

  const ember = { emissive: '#ffb060', emissiveIntensity: 0.36 };              // his varnish keeps a little warmth, so his face stays readable by moonlight
  // The eye glow is animated on the material, so every seeker owns its set (unique key).
  const skin = createSkin(`seeker${idOf(group)}`, () => ({
    log: new THREE.MeshStandardMaterial({ map: geo.logMap, emissiveMap: geo.logMap, ...ember, bumpMap: geo.logBump ?? null, bumpScale: 0.3, roughnessMap: geo.logBump ?? null, roughness: detailed ? 1 : 0.8 }),
    wood: new THREE.MeshStandardMaterial({ map: geo.wood, emissiveMap: geo.wood, emissive: '#ff9850', emissiveIntensity: 0.15, vertexColors: true, roughness: 0.62 }),
    lid: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#5a2a1c', emissiveIntensity: 0.12, roughness: 0.85 }),
    bat: new THREE.MeshStandardMaterial({ map: geo.wood, vertexColors: true, emissiveMap: geo.wood, emissive: '#ff4a10', emissiveIntensity: 0, roughness: 0.56 }),
    cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    eye: new THREE.MeshStandardMaterial({ map: geo.eyeMap, emissiveMap: geo.eyeMap, emissive: '#ffffff', emissiveIntensity: 0.24, roughness: 0.8 }),
  }), opts);
  const make = partFactory(THREE, skin, 2.2);
  make.mesh(geo.log, 'log', torso);
  const eyes = make.instanced(geo.eye, 'eye', 2, torso, false);
  const lids = make.instanced(geo.lid, 'lid', 2, torso, false), blindfold = make.mesh(geo.blindfold, 'cloth', torso);
  const skinned = geo.limbs.clone(), limbs = make.mesh(skinned, 'wood', rig);           // arms and legs, bent on the CPU: every seeker has his own
  skinned.userData = geo.limbs.userData;
  for (const name of ['position', 'normal']) skinned.attributes[name].setUsage(THREE.DynamicDrawUsage);
  skinned.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 2.2);
  const fist = make.mesh(geo.fist, 'wood', rig), hand = make.mesh(geo.hand, 'wood', rig);
  const feet = [make.mesh(geo.footL, 'wood', rig), make.mesh(geo.footR, 'wood', rig)];
  const fistL = make.mesh(geo.fist, 'wood', rig);              // replaces the open hand while both hands hold the bat
  const bat = make.mesh(geo.bat, 'bat', fist);
  fistL.visible = false;
  blindfold.position.y = EYE.y - HIP_Y;

  const glowGeo = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1), glowMax = 7 + GLOW_EMBERS + GLOW_DUST;
  glowGeo.index = quad.index; glowGeo.setAttribute('position', quad.attributes.position);
  glowGeo.setAttribute('iId', new THREE.InstancedBufferAttribute(Float32Array.from({ length: glowMax }, (_, i) => i), 1));
  const vec = () => new THREE.Vector3();
  const glowMat = new THREE.ShaderMaterial({ vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uUlt: { value: 0 }, uBlaze: { value: 0 }, uGather: { value: 0 }, uBat: { value: [vec(), vec()] }, uEye: { value: [vec(), vec()] } } });
  const warnMat = new THREE.ShaderMaterial({ vertexShader: WARN_VERT, fragmentShader: WARN_FRAG, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide, uniforms: { uBeat: { value: 0 }, uTime: { value: 0 } } });
  const aura = new THREE.Mesh(glowGeo, glowMat), warn = new THREE.Mesh(quad, warnMat);
  warn.position.y = 0.045;
  aura.renderOrder = 7; warn.renderOrder = 3;
  aura.frustumCulled = warn.frustumCulled = false;
  group.add(aura, warn);

  // motion trail behind the bat, drawn only while swinging
  const TRAIL = 12, trailGeo = new THREE.BufferGeometry(), trailPos = new Float32Array(TRAIL * 6), trailCol = new Float32Array(TRAIL * 8), trailIdx = [];
  for (let i = 0; i < TRAIL; i++) {
    const a = (1 - i / (TRAIL - 1)) ** 1.6;
    trailCol.set([1, 0.93, 0.75, a * 0.12, 1, 0.97, 0.88, a * 0.75], i * 8);
    if (i) trailIdx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 4));
  trailGeo.setIndex(trailIdx);
  const trailMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending });
  const trail = new THREE.Mesh(trailGeo, trailMat);
  trail.frustumCulled = false; trail.visible = false;
  rig.add(trail);

  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  // Arm targets in torso space: right fist, bat direction, left wrist, left finger direction, left palm normal.
  const arm = { fist: V(), bat: V(), hand: V(), fingers: V(), palm: V() };
  const setArms = (w, f, b, h, fi, p) => {
    if (w <= 0) return;
    const to = (v, [x, y, z]) => v.set(mix(v.x, x, w), mix(v.y, y, w), mix(v.z, z, w));
    if (f) to(arm.fist, f);
    if (b) { to(arm.bat, b); if (arm.bat.lengthSq() < 0.01) arm.bat.y += 0.2; arm.bat.normalize(); }
    if (h) { to(arm.hand, h); to(arm.fingers, fi); to(arm.palm, p); }
  };
  /** Push the fist outwards until neither it nor any part of the bat cuts through the log. */
  const clearLog = () => {
    const f = arm.fist, d = arm.bat;
    for (let i = 0; i < 3; i++) {
      const flat = d.x * d.x + d.z * d.z;
      const s = flat < 1e-4 ? 0 : clamp(-(f.x * d.x + f.z * d.z) / flat, mix(BAT_BUTT, -0.05, smooth(-0.55, -0.8, d.y)), BAT_TIP);
      if (f.y + s * d.y > 1.34) return;
      const x = f.x + s * d.x, z = f.z + s * d.z, dist = Math.hypot(x, z) || 1e-4, need = girth(f.y + s * d.y) + mix(0.055, 0.027, smooth(-0.7, -0.79, d.y));
      if (dist >= need) return;
      f.x += x / dist * (need - dist); f.z += z / dist * (need - dist);
    }
  };

  const heading = createHeading(), blink = createBlink(0.11, 6, 3, 0);              // he stares, and hardly ever blinks
  const sw = {}, sl = {}, step = {}, hip = V(), foot = V(), knee = V(), shoulder = V(), wrist = V(), elbow = V(), target = V();
  const ax = V(), ay = V(), az = V(), basis = new THREE.Matrix4(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = V(1, 1, 1);
  const reach = V(), trunk = V(), AROUND = [[0, 0.4, 0.6], [0, 0, 1], [1, 0.35, 0.65], [1, 0.65, 0.5]];          // [upper arm or forearm, how far from the elbow, how much that point follows the elbow]
  /** How much closer than `gap` a point is to the log; the point itself becomes the direction straight away from it. */
  const lackAt = (p, gap) => {
    const y = p.sub(torso.position).dot(trunk), out = p.addScaledVector(trunk, -y).length() || 1e-4;
    p.divideScalar(out);
    return y < 1.33 ? girth(y) + gap - out : 0;
  };
  /** One arm from joint to joint. His arms are short; for a long reach both halves stretch alike, so the elbow never locks. */
  const drawArm = (first, pole) => {
    const k = Math.max(1, shoulder.distanceTo(wrist) * 1.025 / (UPPER_ARM + FOREARM));
    bend(elbow, shoulder, wrist, UPPER_ARM * k, FOREARM * k, pole);
    // where an arm would run through the log or the face, the elbow moves outwards until it runs around it
    let pushed = false;
    for (let n = 0; n < 4; n++) for (const [from, t, weight] of AROUND) {
      const lack = lackAt(reach.copy(elbow).lerp(from ? wrist : shoulder, t), 0.022);
      if (lack > 0) { elbow.addScaledVector(reach, Math.min(0.12, lack / weight)); pushed = true; }
    }
    if (pushed) pole.copy(elbow).sub(shoulder).addScaledVector(reach.copy(wrist).sub(shoulder), -0.5);
    bendLimb(skinned, first, shoulder, elbow, wrist, pole);
  };
  const poleR = V(0.4, -0.7, 0.7), poleL = V(-0.4, -0.7, 0.7), poleHang = V(-0.55, -0.1, 0.6), poleOut = [V(-1, 0.1, 0.5), V(1, 0.1, 0.5)], poleKnee = [V(-0.16, 0, -1), V(0.16, 0, -1)];
  const glow = { calm: new THREE.Color('#ffffff'), final: new THREE.Color('#ff7a14'), tint: new THREE.Color('#ff9d3c') };
  const w = { move: 0, run: 0, air: 0, blind: 0, stun: 0, final: 0, slam: 0, ult: 0 };
  let frames = 0, clock = 0, phase = 0, lastYaw = null, turn = 0, vy = 0, lastY = null, gazeX = 0, gazeY = 0, glance = 0, glanceIn = 2;

  function update(dt, pose) {
    dt = Math.min(dt, 0.1);
    clock += dt;
    geo.refine.step(200 * dt);                                                 // a fifth of the time until the fine portrait is done
    const speed = pose.speed || 0, swingT = pose.swingT ?? -1, call = pose.call ?? -1;
    group.position.set(pose.x, pose.y, pose.z);
    group.rotation.y = pose.yaw;
    const alpha = pose.alpha ?? 1;
    rig.visible = alpha > 0.02;
    skin.look(alpha, false);

    // state weights
    w.move = damp(w.move, smooth(0.1, 0.9, speed), 12, dt);
    w.run = damp(w.run, pose.sprint && speed > 3 ? 1 : 0, 8, dt);
    w.air = damp(w.air, pose.air ? 1 : 0, 14, dt);
    w.blind = damp(w.blind, pose.blindfold ? 1 : 0, 7, dt);
    w.stun = damp(w.stun, pose.stun ? 1 : 0, pose.stun ? 16 : 6, dt);
    w.final = damp(w.final, pose.final ? 1 : 0, 2, dt);
    w.ult = damp(w.ult, smooth(0.9, 1, pose.ult ?? 0), 5, dt);
    const slamT = pose.slamT ?? -1, beat = slamT < 0 ? 2 : slamBeat(slamT), slamming = beat < 2;
    w.slam = damp(w.slam, slamming ? 1 - smooth(1.75, 2, beat) : 0, 30, dt);
    if (w.slam < 0.002) w.slam = 0;
    const S = w.slam, rest = 1 - S;
    slamAt(beat, sl);
    const hop = sl.hop * S;
    if (dt > 0) {
      turn = damp(turn, lastYaw === null ? 0 : clamp(angDiff(pose.yaw, lastYaw) / dt, -6, 6), 8, dt);
      vy = damp(vy, lastY === null ? 0 : (pose.y - lastY) / dt, 12, dt);
      lastYaw = pose.yaw; lastY = pose.y;
    }

    // call: three knocks on his own body, the first at 0 ms, then he listens with a hand to his head
    const calling = call >= 0 ? clamp01(call / 60) * (1 - smooth(2 * CALL.beatMs + 1100, 2 * CALL.beatMs + 1450, call)) : 0;
    const nth = clamp(Math.floor(call / CALL.beatMs), 0, CALL.beats - 1), since = call - nth * CALL.beatMs;
    const last = nth === CALL.beats - 1;
    const knock = since < 70 ? 1 : Math.max(1 - smooth(70, 260, since), last ? 0 : smooth(CALL.beatMs - 95, CALL.beatMs, since));
    const thump = call >= 0 && since < 400 ? Math.exp(-since / 85) * calling : 0;
    const listen = calling * (last ? smooth(200, 420, since) : 0);
    swingAt(Math.max(0, swingT), sw);
    const swinging = swingT >= 0 && swingT < SWING.cooldownMs ? sw.weight : 0;

    // ---- body ----
    const half = mix(0.31, 0.37, w.run), duty = mix(0.46, 0.33, w.run);
    phase = (phase + speed * dt * duty / (2 * half)) % 1;
    const stompPulse = Math.cos(phase * 2 * TAU), calm = 1 - w.move, idle = calm * (1 - swinging) * (1 - calling) * (1 - w.blind);
    const breathe = Math.sin(clock * 1.7), sway = Math.sin(clock * 0.85);
    const count = Math.abs(Math.sin(clock * Math.PI * 1.25));               // nodding along while he counts
    const tilt = Math.sin(clock * 0.37 - 2.2) > 0.8 ? 1 : 0;                      // every now and then: the menacing head tilt
    glance = damp(glance, tilt * idle, 3.5, dt);
    const stagger = clock * 7;
    let pitch = -0.02 * breathe * calm - 0.07 * w.move - 0.24 * w.run + sw.lean * swinging + 0.05 * thump + (pose.pitch || 0) * 0.18
      + 0.05 * w.blind * count + 0.1 * Math.sin(stagger * 0.7) * w.stun + 0.1 * w.air;
    let yaw = 0.05 * sway * calm + Math.sin(phase * TAU) * mix(0.1, 0.17, w.run) * w.move + sw.twist * swinging - 0.12 * calling * (1 - listen);
    let roll = (0.035 * sway - 0.01) * calm - 0.2 * glance + Math.sin(phase * TAU) * 0.055 * w.move + 0.16 * Math.sin(stagger) * w.stun + 0.2 * listen;
    let drop = 0.012 * (breathe + 1) * calm + w.move * mix(0.035 + 0.022 * stompPulse, 0.075 + 0.035 * stompPulse, w.run)
      + 0.05 * thump + 0.05 * swinging * smooth(150, 330, swingT) + 0.03 * w.blind * count + 0.07 * w.stun;
    if (S) { pitch = mix(pitch, sl.pitch, S); yaw *= rest; roll = roll * rest + S * 0.05 * Math.sin(clock * 70) * smooth(0.05, 0.3, beat) * (1 - smooth(0.3, 0.42, beat)); drop = mix(drop, sl.crouch, S); }
    rig.position.y = hop;
    torso.position.set(0.035 * sway * calm + 0.05 * Math.sin(stagger) * w.stun, HIP_Y - drop, 0.03 * w.run);
    torso.rotation.set(pitch, yaw, roll);
    const squash = 1 - 0.035 * thump - 0.012 * w.move * Math.max(0, stompPulse) + S * (0.05 * gauss(beat - 0.45, 0.1) - 0.1 * gauss(beat - 1.05, 0.07));
    torso.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    torso.updateMatrix();

    // ---- arms ----
    const pump = Math.sin(phase * TAU);
    // standing: arms hanging, the knob of the bat in his fist by the hip, its barrel on the ground beside his feet;
    // now and then he slaps it into his palm
    arm.fist.set(0.194, 0.096, 0.03); arm.bat.set(0.355, -0.775, -0.48).normalize();
    arm.hand.set(-0.186, 0.203, -0.114); arm.fingers.set(0.14, -0.86, -0.4); arm.palm.set(0.95, 0.25, -0.1);
    const show = (clock * 0.055) % 1, slapW = idle * smooth(0.72, 0.75, show) * (1 - smooth(0.95, 0.98, show));
    const slap = Math.max(0, Math.sin(clock * 5.2)) ** 1.5;
    setArms(slapW, [0.27, 0.19 + 0.03 * slap, -0.3], [-0.88, 0.1 + 0.75 * slap, -0.12 - 0.3 * slap],
      [-0.17, 0.15 - 0.02 * (1 - slap), -0.33], [0.75, 0.12, -0.6], [0.1, 1, 0.1]);
    // walk: bat over the shoulder, left arm swinging; run: bat cocked high, left hand clawing ahead
    setArms(w.move, [0.31, 0.38 + 0.03 * stompPulse, -0.21 + 0.04 * pump], [0.2, 0.72, 0.6 + 0.06 * stompPulse],
      [-0.265, 0.17 + 0.06 * Math.abs(pump), -0.24 * pump - 0.02], [0.02, -0.9, -0.35 * pump - 0.15], [1, 0, 0]);
    setArms(w.run, [0.37, 0.68 + 0.05 * stompPulse, -0.02 - 0.05 * pump], [0.2, 0.8, 0.5 + 0.1 * stompPulse],
      [-0.23, 0.6 + 0.04 * stompPulse, -0.5 + 0.06 * pump], [0.12, 0.25, -1], [0.25, -1, -0.15]);
    setArms(w.air, [0.42, 0.72, -0.05], [0.4, 0.85, 0.2], [-0.43, 0.72, -0.12], [-0.6, 0.8, -0.2], [0.5, 0, -0.85]);
    // stunned: leaning on the bat, left hand to the head
    setArms(w.stun, [0.36, 0.26, -0.24], [0.36, -0.9, -0.2], [-0.33, 0.8, -0.2], [0.35, 0.9, -0.05], [0.7, -0.1, 0.7]);
    // hide-phase counting: palms over the blindfolded eyes, bat sticking up from the right fist
    setArms(w.blind, [0.13, 0.95, -0.4], [0.24, 0.97, -0.06], [-0.25, 0.92, -0.345], [0.93, 0.36, 0.02], [0.05, 0, 1]);
    setArms(calling, [mix(0.42, 0.3, knock), mix(0.45, 0.16, knock), mix(-0.32, -0.27, knock)], [mix(0.15, -0.93, knock), mix(0.95, 0.3, knock), mix(-0.2, 0.06, knock)],
      [-0.21, 0.56, -0.35], [0.42, 0.9, 0.05], [0.45, 0, 0.9]);
    setArms(listen, null, null, [-0.345, 0.74, -0.09], [0.12, 0.95, -0.2], [0.75, 0, -0.65]);
    if (swinging > 0) {
      const r = 0.48;
      setArms(swinging, [-Math.sin(sw.hand) * r, sw.y, -Math.cos(sw.hand) * r], [-Math.sin(sw.bat), sw.up, -Math.cos(sw.bat)],
        [-0.38, 0.38, 0.16 - 0.22 * sw.twist], [-0.6, -0.6, 0.1], [0.6, -0.6, -0.3]);
    }
    if (S) setArms(S, [0.03, sl.up, -sl.ahead], [0, Math.cos(sl.angle), -Math.sin(sl.angle)], [-0.27, 0.25, -0.25], [0, -0.6, -0.8], [1, 0, 0]);
    clearLog();
    const hl = Math.hypot(arm.hand.x, arm.hand.z);
    const room = girth(arm.hand.y) + 0.03;
    if (hl < room) { arm.hand.x *= room / (hl || 1); arm.hand.z *= room / (hl || 1); }

    // right arm: the fist frame follows the bat (+Y) with the wrist towards the shoulder (+Z)
    const rigSpace = v => v.applyMatrix4(torso.matrix);
    const turnOnly = v => v.applyQuaternion(torso.quaternion);
    trunk.set(0, 1, 0).applyQuaternion(torso.quaternion);
    rigSpace(target.copy(arm.fist));
    const slide = swinging * sw.across;                                       // his shoulder slides forward along the log, so the arm need not pass through it
    rigSpace(shoulder.set(SHOULDER.x * Math.cos(slide) + SHOULDER.z * Math.sin(slide), SHOULDER.y, SHOULDER.z * Math.cos(slide) - SHOULDER.x * Math.sin(slide)));
    turnOnly(ay.copy(arm.bat));
    const low = smooth(-0.55, -0.8, ay.y) * (1 - S);                          // pointing down he holds it by the very end
    const dangle = 0.75 * low, slip = 0.09 * low;
    target.y += Math.max(0, 0.028 - target.y - ay.y * (BAT_TIP + slip)) * (1 - S);      // a lowered bat rests on the floor, not in it
    if (S && sl.stuck) {
      target.lerp(az.set(0.03, sl.y - hop, sl.z), S * sl.stuck);
      ay.lerp(az.set(0, Math.cos(sl.bat), -Math.sin(sl.bat)), S * sl.stuck).normalize();
    }
    az.subVectors(shoulder, target).add(ax.set(0, -0.25, 0));
    az.addScaledVector(ay, -az.dot(ay)).normalize();
    const palm = lackAt(reach.copy(target).addScaledVector(az, WRIST * Math.cos(dangle)).addScaledVector(ay, -WRIST * Math.sin(dangle)), 0.012);
    if (palm > 0) target.addScaledVector(reach, palm);
    ax.crossVectors(ay, az);
    fist.position.copy(target);
    fist.quaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az));
    if (dangle) az.applyAxisAngle(ax, dangle);                                  // and the hand hangs from the wrist instead of standing across the grip
    fist.quaternion.multiply(q.setFromEuler(e.set(dangle, 0, 0, 'XYZ')));
    bat.rotation.x = -dangle; bat.position.set(0, slip, 0).applyEuler(bat.rotation);
    glowMat.uniforms.uBat.value.forEach((v, i) => { v.copy(target).addScaledVector(ay, i ? BAT_TIP : 0.2).y += hop; });
    wrist.copy(target).addScaledVector(az, WRIST);
    drawArm(0, turnOnly(target.copy(poleR).lerp(poleOut[1], S)));

    // left arm
    rigSpace(shoulder.set(-SHOULDER.x, SHOULDER.y, SHOULDER.z));
    const grip = S * sl.grip, holds = grip > 0.5;
    rigSpace(wrist.copy(arm.hand));
    if (grip) {                                                               // the left fist sits above the right one on the handle
      target.copy(fist.position).addScaledVector(ay, 0.115);
      az.subVectors(shoulder, target).addScaledVector(ay, -az.dot(ay)).normalize();
      fistL.position.copy(target);
      fistL.quaternion.setFromRotationMatrix(basis.makeBasis(ax.crossVectors(ay, az), ay, az));
      wrist.lerp(target.addScaledVector(az, WRIST), smooth(0, 0.5, grip));
    }
    fistL.visible = holds; hand.visible = !holds;
    drawArm(1, turnOnly(target.copy(poleL).lerp(poleHang, 0.45 * idle * (1 - slapW)).lerp(poleOut[0], S)));
    turnOnly(ay.copy(arm.fingers)).normalize().negate();
    turnOnly(ax.copy(arm.palm));
    ax.addScaledVector(ay, -ax.dot(ay)).normalize();
    az.crossVectors(ax, ay);
    hand.position.copy(wrist);
    hand.quaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az));

    // ---- legs ----
    const dir = heading(pose, dt);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      gait(step, phase + i * 0.5, half, duty);
      let along = step.along * w.move, lift = step.lift * mix(0.15, 0.2, w.run) * w.move, tilt = step.tilt * w.move * (dir.z < 0.2 ? 1 : -0.4);
      let fx = side * mix(0.086, 0.105, w.move) + dir.x * along, fz = dir.z * along + mix(0.03, -0.008, calm * (1 - w.air));
      // braced stance while swinging, tiptoe dangle in the air
      fz += swinging * calm * (i ? 0.16 : -0.12); fx += side * 0.05 * swinging * calm + side * 0.05 * w.stun;
      fz = mix(fz, i ? 0.14 : -0.16, w.air); lift = mix(lift, i ? 0.16 : 0.24, w.air); tilt = mix(tilt, vy > 0 ? -0.5 : 0.15, w.air);
      if (S) {                                                                  // wide squat, knees tucked in the air, a lunge to land
        const lunge = smooth(0.86, 1, beat) * (1 - smooth(1.6, 1.95, beat));
        fx = mix(fx, side * (0.2 + 0.05 * lunge), S); fz = mix(fz, (i ? 0.2 : -0.24) * lunge + 0.26 * sl.tuck + 0.02, S);
        lift = mix(lift, sl.tuck * (i ? 0.2 : 0.27), S); tilt = mix(tilt, -0.85 * smooth(0, 0.4, sl.tuck) - (i ? 0.35 : 0) * lunge, S);
      }
      // the foot pivots on its toes (heel up) or its heel (toes up), so it never dips under the floor
      const lever = tilt < 0 ? 0.235 : -0.065, a = Math.abs(tilt), cos = Math.cos(a), sin = Math.sin(a);
      foot.set(fx, lift + ANKLE * cos + (tilt < 0 ? 0.325 : 0.065) * sin, fz - lever + lever * cos + (tilt < 0 ? -1 : 1) * ANKLE * sin);
      rigSpace(hip.set(side * HIP.x, HIP.y, HIP.z));
      const stand = mix(1, hip.distanceTo(foot) * 1.0014 / (THIGH + SHIN), calm * rest * (1 - swinging) * (1 - w.air) * (1 - w.stun));        // standing still his legs are straight, whatever the breath does
      target.copy(poleKnee[i]).setX(poleKnee[i].x + side * 0.9 * S * sl.crouch / 0.3);
      bend(knee, hip, foot, THIGH * stand, SHIN * stand, target);
      feet[i].position.copy(foot);
      feet[i].rotation.set(tilt, -side * mix(0.2, i ? 0.74 : 0.17, calm * rest * (1 - w.air)), 0, 'YXZ');
      bendLimb(skinned, 2 + i, hip, knee, foot, target, ax.set(0, 1, 0).applyQuaternion(feet[i].quaternion));
    }
    skinned.attributes.position.needsUpdate = skinned.attributes.normal.needsUpdate = true;

    // ---- face ----
    if ((glanceIn -= dt) < 0) { glanceIn = 0.6 + Math.random() * 2.2; gazeX = (Math.random() - 0.5) * 0.7; gazeY = (Math.random() - 0.5) * 0.2; }
    const loose = idle * 0.6 + 0.1, dizzy = w.stun;
    const lookX = clamp((pose.lookX ?? gazeX * loose) + turn * 0.16, -0.55, 0.55), lookY = clamp((pose.lookY ?? gazeY * loose) + (pose.pitch || 0) * 0.55, -0.4, 0.4);
    const covered = w.blind > 0.5;
    eyes.visible = lids.visible = !covered;
    blindfold.visible = w.blind > 0.02;
    blindfold.scale.set(mix(1.25, 1, w.blind), mix(0.3, 1, w.blind), mix(1.25, 1, w.blind));
    const blaze = Math.max(S * smooth(0.12, 0.55, beat) * (1 - smooth(1.2, 1.9, beat)), 0.12 * w.ult), hot = Math.max(w.final, blaze);
    const angry = Math.max(w.final, swinging * 0.8, w.run * 0.7, S), shut = Math.max(blink(dt), 0);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, spin = clock * 11 + i * 2;
      q.setFromEuler(e.set(mix(lookY, 0.4 * Math.sin(spin), dizzy), mix(lookX - side * 0.14, 0.4 * Math.cos(spin), dizzy), 0, 'YXZ'));
      eyes.setMatrixAt(i, m.compose(target.set(side * EYE.x, EYE.y - HIP_Y + skew(side), EYE.z), q, one));
    }
    eyes.instanceMatrix.needsUpdate = true;
    const openness = 1.12 + lookY * 0.2 + 0.3 * S - 0.5 * angry - 0.35 * glance + 0.35 * Math.max(thump, listen) + 0.3 * w.air;
    q.setFromEuler(e.set(mix(openness, -0.66, Math.max(shut, dizzy * 0.35)), 0, 0));
    for (let i = 0; i < 2; i++) lids.setMatrixAt(i, m.compose(target.set(i ? EYE.x : -EYE.x, EYE.y - HIP_Y + skew(i ? 1 : -1), EYE.z), q, one));
    lids.instanceMatrix.needsUpdate = true;
    skin.solid.eye.emissive.lerpColors(glow.calm, glow.final, hot);
    skin.solid.eye.color.lerpColors(glow.calm, glow.tint, hot);
    skin.solid.eye.emissiveIntensity = mix(mix(0.24, 0.75 + 0.15 * Math.sin(clock * 5), w.final), 2.6, blaze);

    // ---- slam glow: hot bat, eye flares, gathering dust and the warning on the ground ----
    const gather = slamming ? S * smooth(0.02, 0.2, beat) * (1 - smooth(0.85, 1, beat)) : 0;
    const heat = Math.max(w.ult * (0.75 + 0.25 * Math.sin(clock * 3.2)), S * 1.6 * smooth(0.1, 0.8, beat) * (1 - smooth(1.05, 1.7, beat)));
    skin.solid.bat.emissiveIntensity = 0.45 * heat;
    const u = glowMat.uniforms;
    u.uTime.value = warnMat.uniforms.uTime.value = clock;
    u.uUlt.value = alpha * heat; u.uBlaze.value = alpha * blaze * (covered ? 0 : 1); u.uGather.value = alpha * gather;
    u.uEye.value.forEach((v, i) => { rigSpace(v.set((i ? 1 : -1) * EYE.x, EYE.y - HIP_Y, EYE.z)).y += hop; });
    warnMat.uniforms.uBeat.value = beat;
    // both are drawn once, empty, when he appears, so their shaders are ready before the first slam
    const warming = frames++ < 2;
    aura.visible = warming || (rig.visible && (heat > 0.01 || blaze > 0.01));
    warn.visible = warming || (rig.visible && beat < 1.12);

    // ---- swing trail (rebuilt from the swing curve, so it is smooth at any frame rate) ----
    const swept = swingT > SWING.windupMs - 10 && swingT < SWING.windupMs + SWING.activeMs + 160, chop = S > 0.5 && beat > 0.8 && beat < 1.22;
    trail.visible = swept || chop;
    trailMat.color.set(chop ? '#ff8a3a' : '#ffffff');
    if (chop) {                                                               // a broad ribbon down the middle, so it shows from behind and in front
      trail.position.set(0, -hop, 0); trail.quaternion.identity(); trail.scale.set(1, 1, 1);
      trailMat.opacity = alpha * (1 - smooth(1.04, 1.22, beat));
      for (let i = 0; i < TRAIL; i++) {
        slamAt(clamp(beat - i * 0.016, 0.8, 1), sl);
        for (let k = 0; k < 2; k++) {
          const s = k ? BAT_TIP + 0.03 : 0.42;
          trailPos.set([k ? 0.17 : -0.17, Math.max(0.03, sl.y + Math.cos(sl.bat) * s), sl.z - Math.sin(sl.bat) * s], (i * 2 + k) * 3);
        }
      }
      trailGeo.attributes.position.needsUpdate = true;
    } else if (swept) {
      trail.position.copy(torso.position); trail.quaternion.copy(torso.quaternion); trail.scale.copy(torso.scale);
      const twistNow = sw.twist, fade = 1 - smooth(SWING.windupMs + SWING.activeMs, SWING.windupMs + SWING.activeMs + 160, swingT);
      trailMat.opacity = fade * alpha;
      for (let i = 0; i < TRAIL; i++) {
        swingAt(Math.max(SWING.windupMs - 40, swingT - i * 9), sw);
        const spin = sw.twist - twistNow, r = 0.48;
        for (let k = 0; k < 2; k++) {
          const s = k ? BAT_TIP : 0.34, inv = 1 / Math.hypot(1, sw.up);
          trailPos.set([-Math.sin(sw.hand + spin) * r - Math.sin(sw.bat + spin) * s * inv, sw.y + sw.up * inv * s, -Math.cos(sw.hand + spin) * r - Math.cos(sw.bat + spin) * s * inv], (i * 2 + k) * 3);
        }
      }
      trailGeo.attributes.position.needsUpdate = true;
    }
  }

  return finishCharacter(THREE, group, opts, 2.3, () => '#ffb27a', {
    update,
    dispose() {
      skin.dispose(); quad.dispose();
      for (const item of [skinned, trailGeo, trailMat, glowGeo, glowMat, warnMat]) item.dispose();
      release(partsKey, set => { for (const key in set) set[key].dispose(); });
    },
  });
}

// ================================================================================================
// Hiders
// ================================================================================================

const SKIN = ['#f0bf94', '#dca06f', '#b97849', '#8f5933'], HAIR = ['#1f1512', '#2d1d15', '#3f2415', '#15131c'];
const KID = { hip: 0.3, shoulderX: 0.135, shoulderY: 0.27, arm: 0.135, leg: 0.123, ankle: 0.045, neck: 0.33, head: 0.19 };
const HEAD_R = 0.25, KID_DETAIL = 0.6;
const VARIANTS = { hat: ['peci', 'bun', 'nightcap'], outfit: ['sarong', 'pyjama'] };
const EYE_GAIN = 1.3, BONE = { BODY: 0, HEAD: 1, EYES: 2, MOUTH: 3, TAIL: 4, LIMB: 5, MITT: 13, COUNT: 17 };        // order of the parts of a fused kid
export const TAUNT_MS = 2000, CAUGHT_GHOST_MS = 1250;

const shadeCss = (THREE, color, lightness, saturation = 0) => {
  const c = new THREE.Color(color), hsl = {};
  c.getHSL(hsl, THREE.SRGBColorSpace);
  return `#${c.setHSL(hsl.h, clamp01(hsl.s + saturation), clamp01(hsl.l + lightness), THREE.SRGBColorSpace).getHexString()}`;
};

/** Stable look from name + colour, so everyone sees the same kid. */
function lookFor(THREE, color, name) {
  const h = hashString(`${name}|${color}`), pick = (list, shift) => list[(h >>> shift) % list.length];
  return {
    hat: pick(VARIANTS.hat, 0), outfit: pick(VARIANTS.outfit, 5), skin: pick(SKIN, 9), hair: pick(HAIR, 13), freckles: ((h >>> 17) & 3) === 0,
    main: color, dark: shadeCss(THREE, color, -0.24), deep: shadeCss(THREE, color, -0.4, -0.1), pale: shadeCss(THREE, color, 0.2),
  };
}

function buildKidBody(THREE, look) {
  const { ball, torus, lathe } = shapes(THREE, KID_DETAIL);
  const sarong = look.outfit === 'sarong', { main, dark, deep, pale } = look, cream = '#fff6e3';
  const parts = [];
  // shirt: bell-shaped, with a yoke at the shoulders
  const hem = sarong ? 0.02 : -0.13;
  const shirt = [[0.001, hem + 0.01], [sarong ? 0.16 : 0.182, hem], [sarong ? 0.166 : 0.19, hem + 0.015]];
  for (let i = 1, rows = sarong ? 4 : 10; i <= rows; i++) { const k = i / rows; shirt.push([mix(sarong ? 0.166 : 0.19, 0.115, k ** 1.5), mix(hem + 0.015, 0.31, k)]); }
  shirt.push([0.085, 0.345], [0.001, 0.36]);
  const stripe = (0.295 - hem) / 10;
  parts.push({
    g: lathe(sarong ? shirt.slice(2) : shirt, 24), scale: [1.06, 1, 0.94],
    color: (x, y) => (y > 0.312 ? cream : !sarong && y > hem + 0.015 && Math.floor((y - hem - 0.015) / stripe) % 2 ? pale : main),
  });
  parts.push({ g: lathe(shirt.slice(2, -2), 3, Math.PI - 0.13, 0.26), scale: [1.07, 1, 0.955], color: cream });      // button placket
  for (let i = 0; i < 3; i++) {
    const y = 0.235 - i * 0.075, k = (y - hem - 0.015) / (0.295 - hem);
    parts.push({ g: ball(8, 6), scale: 0.0125, at: [0, y, -0.965 * mix(sarong ? 0.166 : 0.19, 0.115, k ** 1.5)], color: dark });
  }
  if (sarong) {
    // plaid wrap with a knotted, rolled waist and a front fold
    const cloth = [[0.001, -0.17], [0.182, -0.172], [0.19, -0.16]];
    for (let i = 1; i <= 9; i++) cloth.push([mix(0.19, 0.172, i / 9), mix(-0.16, 0.055, i / 9)]);
    parts.push({
      g: new THREE.LatheGeometry(cloth.map(([r, y]) => new THREE.Vector2(r, y)), 24), scale: [1.06, 1, 0.98],
      color: (x, y, z) => {
        const col = Math.floor((Math.atan2(x, z) + Math.PI) / TAU * 24), row = Math.floor((y + 0.172) / 0.024);
        if (y < -0.165) return deep;
        const a = col % 3 === 0, b = row % 4 === 1;
        return a && b ? cream : a || b ? pale : deep;
      },
    });
    parts.push({ g: torus(0.17, 0.022, 6, 24), rot: [Math.PI / 2, 0, 0], scale: [1.06, 0.98, 1], at: [0, 0.055, 0], color: dark });
    parts.push({ g: ball(8, 6), scale: [0.034, 0.026, 0.022], at: [0.03, 0.05, -0.185], color: pale });
  }
  parts.push({ g: new THREE.CylinderGeometry(0.06, 0.07, 0.07, 8, 1, true), at: [0, 0.35, 0], color: look.skin });
  return bake(THREE, parts);
}

/** Head around its own centre. Peci, topknot or nightcap on top. */
function buildKidHead(THREE, look) {
  const { skin, hair, main, dark, pale } = look, blush = '#f08a7c', { ball: S, capsule, torus, lathe } = shapes(THREE, KID_DETAIL);
  const parts = [
    { g: S(36, 17, 0, TAU, Math.PI * 0.2, Math.PI * 0.8), scale: [HEAD_R * 1.05, HEAD_R * 0.94, HEAD_R], color: skin },     // the crown is under the hair
    { g: S(12, 9), scale: [0.032, 0.026, 0.03], at: [0, -0.035, -0.252], color: shadeCss(THREE, skin, -0.05) },
  ];
  for (const side of [-1, 1]) {
    parts.push({ g: S(12, 9), scale: [0.032, 0.05, 0.042], at: [side * 0.26, -0.01, 0.015], color: skin });
    parts.push({ g: S(10, 7), scale: [0.042, 0.027, 0.014], at: [side * 0.158, -0.075, -0.188], rot: [0.2, side * -0.72, 0], color: blush });
    parts.push({ g: capsule(0.0095, 0.05), at: [side * 0.095, 0.112, -0.214], rot: [0.25, 0, Math.PI / 2 - side * 0.16], color: hair });
    if (look.freckles) for (const [x, y] of [[0.05, -0.06], [0.075, -0.045], [0.078, -0.072]]) parts.push({ g: new THREE.OctahedronGeometry(1), scale: [0.007, 0.007, 0.005], at: [side * x, y, -0.24], color: shadeCss(THREE, skin, -0.2) });
  }
  // hair shell, tipped back so the forehead stays free
  const crown = look.hat === 'bun' ? 1 : 0.94;                                // stays inside the hats
  parts.push({ g: S(36, 10, 0, TAU, 0, Math.PI * 0.5), scale: [HEAD_R * 1.1, HEAD_R * crown, HEAD_R * 1.07], at: [0, 0.012, 0.012], rot: [0.62, 0, 0], color: hair });
  if (look.hat === 'peci') {
    const felt = main === '#f4f1de' ? '#3a2350' : '#1c1a2b';
    const shape = [[0.2, 0], [0.203, 0.012], [0.196, 0.105], [0.186, 0.122], [0.14, 0.128], [0.001, 0.124]];
    parts.push({ g: lathe(shape, 28), scale: [1, 1, 1.1], at: [0, 0.135, 0.022], rot: [0.12, 0, 0.05], color: (x, y) => (y < 0.158 ? main : felt) });
    for (const x of [-0.05, 0, 0.05]) parts.push({ g: new THREE.OctahedronGeometry(0.016), scale: [1, 1.3, 0.4], at: [x, 0.2, -0.197 + x * x * 1.2], color: '#ffd873' });
  } else if (look.hat === 'bun') {
    parts.push({ g: S(16, 12), scale: [0.092, 0.084, 0.092], at: [0, 0.3, 0.05], color: hair });
    parts.push({ g: torus(0.058, 0.024, 6, 18), at: [0, 0.248, 0.045], rot: [Math.PI / 2 + 0.2, 0, 0], color: main });
    for (const side of [-1, 1]) parts.push({ g: S(12, 8), scale: [0.062, 0.042, 0.022], at: [side * 0.06, 0.256, -0.045], rot: [-0.25, 0, side * 0.45], color: pale });
    parts.push({ g: S(8, 6), scale: 0.022, at: [0, 0.25, -0.056], color: dark });
    for (const x of [-0.13, -0.045, 0.045, 0.13]) parts.push({ g: S(12, 8), scale: [0.056, 0.03, 0.022], at: [x, 0.172 - x * x * 1.9, -0.206 + x * x * 2.4], rot: [-0.75, 0, -x * 4], color: hair });
  } else {
    const cone = [];
    for (let i = 0; i <= 12; i++) cone.push([Math.max(0.001, 0.236 * (1 - (i / 12) ** 1.7)), i / 12 * 0.36]);
    const g = lathe(cone, 26), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {        // flop the tip over to one side
      const k = P.getY(i) / 0.36;
      P.setX(i, P.getX(i) + 0.27 * k ** 2.1); P.setY(i, 0.36 * (k - 0.62 * k ** 2.6)); P.setZ(i, P.getZ(i) + 0.05 * k * k);
    }
    g.computeVertexNormals();
    parts.push({ g, at: [0, 0.115, 0.022], rot: [0.16, 0, 0], color: (x, y) => (Math.floor((y + x * 0.35) / 0.045) % 2 ? main : dark) });
    parts.push({ g: torus(0.218, 0.032, 9, 32), scale: [1, 1.03, 1], at: [0, 0.12, 0.022], rot: [Math.PI / 2 + 0.16, 0, 0], color: '#fff6e3' });
    parts.push({ g: S(12, 9), scale: 0.052, at: [0.285, 0.236, 0.05], color: '#fff6e3' });
  }
  return bake(THREE, parts);
}

/** Geometry shared by all hiders. */
function buildKidCommon(THREE) {
  const eyes = [], { ball: S, lathe, n } = shapes(THREE, KID_DETAIL);
  for (const side of [-1, 1]) {
    // offsets are in the tilted plane of the eye
    const yaw = -side * 0.38, rot = [0, yaw, 0], at = (x, y, z) => [side * 0.09 + x * Math.cos(yaw) + z * Math.sin(yaw), y, z * Math.cos(yaw) - x * Math.sin(yaw)];
    eyes.push({ g: S(14, 12, Math.PI * 0.9, Math.PI * 1.2), scale: [0.06, 0.075, 0.022], at: at(0, 0, 0), rot, color: '#ffffff' });
    eyes.push({ g: S(16, 7), scale: [0.041, 0.054, 0.008], at: at(-side * 0.006, -0.004, -0.0195), rot, color: '#1d100c' });
    eyes.push({ g: S(8, 6), scale: [0.0145, 0.018, 0.004], at: at(-0.012, 0.02, -0.0265), rot, color: '#ffffff' });
    eyes.push({ g: S(6, 5), scale: [0.007, 0.009, 0.004], at: at(0.012, -0.021, -0.0265), rot, color: '#ffffff' });
  }
  // half-moon mouth: a thin smile when squashed, a scream when stretched
  const moon = new THREE.Shape();
  moon.moveTo(-1, 0); moon.quadraticCurveTo(0, -0.28, 1, 0); moon.bezierCurveTo(0.95, -1.3, -0.95, -1.3, -1, 0);
  const tongue = new THREE.Shape();
  tongue.absarc(0, -0.86, 0.42, 0, TAU);
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.026 : 0.06, a = i / 10 * TAU + Math.PI / 2; i ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const stars = [0, 1, 2, 3, 4].map(i => ({
    g: new THREE.ExtrudeGeometry(star, { depth: 0.02, bevelEnabled: false }),
    at: [Math.sin(i / 5 * TAU) * 0.36, 0.05 * (i % 2), Math.cos(i / 5 * TAU) * 0.36], rot: [0, i / 5 * TAU, 0], color: i % 2 ? '#fff3b0' : '#ffd23f',
  }));
  const tail = [];                        // replaces the legs of a ghost
  for (let i = 0; i <= 8; i++) tail.push([0.185 * (1 - i / 8) ** 0.75 + 0.002, -0.14 - i * 0.045]);
  // boarding up: a crooked plank along X, and a mallet held at the origin that strikes towards -Z
  const box = (...size) => new THREE.BoxGeometry(...size), plank = [
    { g: box(0.96, 0.14, 0.03), color: '#d3a066' }, { g: box(0.74, 0.012, 0.032), at: [0.1, 0.028, 0], color: '#a87442' }, { g: box(0.6, 0.01, 0.032), at: [-0.16, -0.03, 0], color: '#a87442' },
    { g: box(0.02, 0.15, 0.026), at: [-0.485, 0.004, 0], rot: [0, 0, 0.12], color: '#8f5f31' }, { g: box(0.02, 0.15, 0.026), at: [0.485, -0.004, 0], rot: [0, 0, 0.16], color: '#8f5f31' },
    ...[[-0.41, 0.03], [-0.4, -0.035], [0.22, 0.004], [0.42, -0.02]].map(([x, y]) => ({ g: new THREE.OctahedronGeometry(0.014), at: [x, y, 0.017], color: '#4b505c' })),
  ];
  const mallet = [
    { g: new THREE.CylinderGeometry(0.014, 0.018, 0.29, 6), at: [0, 0.085, 0], color: '#e3b77c' },
    { g: new THREE.CylinderGeometry(0.056, 0.056, 0.12, 10), at: [0, 0.2, 0], rot: [Math.PI / 2, 0, 0], color: '#8a4f28' },
    ...[-1, 1].map(end => ({ g: new THREE.CylinderGeometry(0.06, 0.06, 0.03, 10), at: [0, 0.2, end * 0.07], rot: [Math.PI / 2, 0, 0], color: '#e0c08a' })),
  ];
  return {
    eyes: bake(THREE, eyes), plank: bake(THREE, plank), mallet: bake(THREE, mallet),
    mouth: bake(THREE, [
      { g: new THREE.ShapeGeometry(moon, 10), rot: [0, Math.PI, 0], color: '#5a1620' },
      { g: new THREE.ShapeGeometry(tongue, 10), rot: [0, Math.PI, 0], at: [0, 0, -0.004], color: '#f2736f' },
    ]),
    stars: bake(THREE, stars), tail: lathe(tail.reverse(), 20),
    limb: unitLimb(THREE, 0.33, 0.92, n(12), 2), blob: S(14, 10),
  };
}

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

export function createHider(THREE, opts = {}) {
  let color = opts.color ?? PLAYER_COLORS[0], name = opts.name ?? '';
  const common = acquire('kid-common', () => buildKidCommon(THREE));
  const group = new THREE.Group(), rig = new THREE.Group(), torso = new THREE.Group(), head = new THREE.Group();
  const bones = opts.lightGrid?.lean && !opts.patchMaterial ? { name: 'kid', matrices: new Float32Array(BONE.COUNT * 16) } : null;
  const skin = createSkin(bones ? `kid${idOf(group)}` : 'kid', () => ({
    kid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), thing: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    limb: new THREE.MeshStandardMaterial({ roughness: 0.85 }), tail: new THREE.MeshStandardMaterial({ roughness: 0.85 }),        // limbs are instanced, the tail is not
    eye: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, color: new THREE.Color(EYE_GAIN, EYE_GAIN, EYE_GAIN) }),
  }), opts, bones);
  group.add(rig); rig.add(torso, head);
  torso.rotation.order = head.rotation.order = 'YXZ';
  const make = partFactory(THREE, skin, 1.3), nothing = new THREE.BufferGeometry(), local = new THREE.Matrix4(), bone = new THREE.Matrix4();
  // with bones the parts only carry matrices, and `whole` is what gets drawn
  const part = (...args) => (bones ? new THREE.Object3D() : make.mesh(...args)), parts = (first, ...args) => (bones ? { setMatrixAt: (i, m) => bone.multiplyMatrices(rig.matrix, m).toArray(bones.matrices, (first + i) * 16) } : make.instanced(...args));
  const whole = bones && make.mesh(nothing, 'kid', group, false);
  const body = part(nothing, 'kid', torso), skull = part(nothing, 'kid', head), eyes = part(common.eyes, 'eye', head, false), mouth = part(common.mouth, 'eye', head, false);
  const limbs = parts(BONE.LIMB, common.limb, 'limb', 8, rig), mitts = parts(BONE.MITT, common.blob, 'limb', 4, rig);
  const tail = part(common.tail, 'tail', torso, false), stars = make.mesh(common.stars, 'eye', group, false);
  const plank = make.mesh(common.plank, 'thing', rig), mallet = make.mesh(common.mallet, 'thing', rig);
  tail.visible = stars.visible = plank.visible = mallet.visible = false;
  eyes.position.set(0, 0.02, -0.222);

  let lookKey = null;
  function dress() {
    const key = `kid-look:${color}:${name}:${!!bones}`;
    if (key === lookKey) return;
    const look = lookFor(THREE, color, name), sarong = look.outfit === 'sarong', fore = sarong ? look.skin : look.main, c = new THREE.Color();
    // thighs match the garment, so a raised knee reads as cloth being pushed out
    const limbColors = [look.main, fore, look.main, fore, ...[0, 1].flatMap(() => (sarong ? [look.deep, look.skin] : [look.main, look.pale]))], mittColors = [look.skin, look.skin, look.dark, look.dark];
    const geo = acquire(key, () => {
      const own = { body: buildKidBody(THREE, look), head: buildKidHead(THREE, look) };
      if (!bones) return own;
      const g = fuse(THREE, [{ g: own.body }, { g: own.head }, { g: common.eyes, gain: EYE_GAIN }, { g: common.mouth, gain: EYE_GAIN }, { g: common.tail }, ...limbColors.map(color => ({ g: common.limb, color })), ...mittColors.map(color => ({ g: common.blob, color }))]);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.65, 0), 1.3);
      own.body.dispose(); own.head.dispose();
      return { whole: g };
    });
    undress();
    lookKey = key;
    if (bones) { whole.geometry = geo.whole; return; }
    body.geometry = geo.body; skull.geometry = geo.head;
    limbColors.forEach((css, i) => limbs.setColorAt(i, c.set(css)));
    mittColors.forEach((css, i) => mitts.setColorAt(i, c.set(css)));
    limbs.instanceColor.needsUpdate = mitts.instanceColor.needsUpdate = true;
  }
  function undress() {
    if (lookKey) release(lookKey, geo => { for (const key in geo) geo[key].dispose(); });
    lookKey = null;
  }
  dress();

  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const heading = createHeading(), blink = createBlink(), place = limbPlacer(THREE), step = {};
  const hands = [V(), V()], hip = V(), foot = V(), knee = V(), shoulder = V(), elbow = V(), pole = V(), size = V(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const w = { move: 0, run: 0, crouch: 0, air: 0, ghost: 0, taunt: 0, board: 0 }, blow = {}, heave = {}, grip = V(), shift = V();
  const seed = Math.random() * 100;
  let clock = seed, phase = 0, flyY = 0, lastY = null, vy = 0, lastYaw = null, turn = 0, land = 0, wasAir = false, gaze = 0, gazeIn = 1, open = 0.2, boardT = 0, prying = false;
  /** Blend a hand target (torso space); x is outwards from the body. */
  const reach = (i, k, x, y, z) => { const h = hands[i], side = i ? 1 : -1; h.set(mix(h.x, side * x, k), mix(h.y, y, k), mix(h.z, z, k)); };

  /** Bone matrix of a part inside `parent` (a child of rig), or of the parent itself. */
  function pin(i, parent, child = null) {
    local.multiplyMatrices(rig.matrix, parent.matrix);
    if (child) { child.updateMatrix(); local.multiply(child.visible ? child.matrix : zero); }
    local.toArray(bones.matrices, i * 16);
  }

  function update(dt, pose) {
    dt = Math.min(dt, 0.1);
    clock += dt;
    const caughtT = pose.caughtT ?? -1, tauntT = pose.taunt ?? -1, speed = pose.speed || 0;
    const ghost = !!pose.ghost || caughtT >= CAUGHT_GHOST_MS, launched = caughtT >= 0 && !ghost;
    group.position.set(pose.x, pose.y, pose.z);
    group.rotation.y = pose.yaw;

    w.move = damp(w.move, launched ? 0 : smooth(0.1, 0.8, speed), 14, dt);
    w.run = damp(w.run, pose.sprint && speed > 2.5 && !pose.crouch ? 1 : 0, 10, dt);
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
    w.crouch = damp(w.crouch, pose.crouch && !ghost && !boarding ? 1 : 0, 14, dt);
    w.air = damp(w.air, pose.air && !ghost ? 1 : 0, 16, dt);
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

    const alpha = (pose.alpha ?? 1) * (ghost ? 0.5 * easeOut(w.ghost) + 0.02 * Math.sin(clock * 2) : launched ? 1 - smooth(CAUGHT_GHOST_MS - 330, CAUGHT_GHOST_MS, caughtT) : 1);
    rig.visible = alpha > 0.02;
    skin.look(alpha, ghost);

    // ---- gait ----
    const half = mix(mix(0.135, 0.2, w.run), 0.1, w.crouch), duty = mix(mix(0.44, 0.32, w.run), 0.55, w.crouch);
    phase = (phase + speed * dt * duty / (2 * half)) % 1;
    const swingLegs = Math.sin(phase * TAU), bob = Math.cos(phase * 2 * TAU), calm = (1 - w.move) * (1 - w.taunt) * (1 - B);
    const breathe = Math.sin(clock * 2.3), fidget = smooth(0.7, 0.95, Math.sin(clock * 0.62)) * calm * (1 - w.crouch);
    const groove = tauntT / 1000 * TAU * 2.1, hips = Math.sin(groove);        // taunt beat

    // ---- body, neck, head ----
    const crouchDrop = 0.1 * w.crouch;
    const hipY = KID.hip - crouchDrop - 0.03 * w.move * (1 - w.crouch) * (0.5 + 0.5 * bob) - 0.055 * land - 0.03 * w.taunt * Math.abs(hips) + 0.004 * breathe * calm
      + w.ghost * (0.24 + 0.05 * Math.sin(clock * 1.8)) + build * (0.022 * blow.lift - 0.02 * blow.hit) - pry * 0.05 * (1 - heave.free);
    const lean = -0.1 * w.move - 0.32 * w.run - 0.42 * w.crouch + 0.14 * w.air * (vy > 0 ? -1 : 1) + 0.12 * w.ghost - 0.16 * w.taunt
      - build * (0.17 - 0.12 * blow.lift) + pry * (-0.12 + 0.5 * heave.pull);
    const squash = (1 - 0.42 * w.crouch) * (1 - 0.16 * land) * (1 + 0.02 * breathe * calm) * (1 + 0.07 * w.air);
    torso.position.set(0.045 * hips * w.taunt + 0.012 * Math.sin(clock * 0.9) * calm, hipY, 0.07 * w.crouch + 0.03 * w.run - 0.05 * build + pry * (0.1 * heave.pull - 0.03));
    const spinT = clamp01((tauntT - 900) / 520), pirouette = w.taunt > 0 ? smooth(0, 1, spinT) * TAU : 0;
    torso.rotation.set(lean, swingLegs * 0.16 * w.move + 0.3 * fidget * Math.sin(clock * 1.1) + build * (0.2 - 0.42 * blow.lift), swingLegs * 0.07 * w.move + 0.24 * hips * w.taunt);
    torso.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    torso.updateMatrix();
    head.position.set(0, KID.neck, 0).applyMatrix4(torso.matrix);
    head.position.y += KID.head - 0.085 * w.crouch; head.position.z -= 0.03 * w.run + 0.035 * w.crouch;
    const look = clamp((pose.pitch || 0) * 0.5, -0.5, 0.5);
    head.rotation.set(look * 0.7 - 0.05 * w.run + 0.06 * bob * w.move + 0.2 * w.taunt * Math.abs(hips) + 0.1 * w.crouch - build * (0.12 + 0.1 * blow.hit) - pry * 0.25 * heave.pull * (1 - heave.free), clamp(turn * 0.07, -0.4, 0.4) + 0.55 * fidget * Math.sin(clock * 1.7) - 0.24 * build,
      -swingLegs * 0.07 * w.move - 0.22 * hips * w.taunt + 0.03 * Math.sin(clock * 1.3) * calm + 0.1 * build * blow.lift);

    // whole-body tricks: taunt spin, cartoon launch when batted
    rig.position.set(0, w.taunt * 0.16 * Math.sin(Math.PI * spinT), 0);
    rig.rotation.set(0, pirouette, 0);
    rig.scale.setScalar(1);
    if (launched) {
      const fly = clamp01((caughtT - 90) / (CAUGHT_GHOST_MS - 90)), hit = 1 - smooth(0, 160, caughtT);
      rig.scale.set(1 + 0.45 * hit, 1 - 0.5 * hit, 1 + 0.45 * hit);
      flyY = 1.15 * Math.sin(Math.PI * 0.5 * Math.min(1, fly * 1.6)) * (1 - 0.25 * smooth(0.6, 1, fly));
      rig.rotation.set(TAU * 1.5 * easeOut(fly), TAU * 1.1 * fly, 0);
      // tumble around the belly, not the feet
      q.setFromEuler(rig.rotation);
      rig.position.set(0, flyY + 0.5, 0).sub(shoulder.set(0, 0.5, 0).applyQuaternion(q));
    }
    if (bones) rig.updateMatrix();
    stars.visible = launched && caughtT > 60 && alpha > 0.05;
    if (stars.visible) {
      stars.position.set(0, flyY + 1.05, 0);
      stars.rotation.set(0.2, clock * 7, 0.15);
      stars.scale.setScalar(smooth(60, 260, caughtT) * (1.25 + 0.15 * Math.sin(clock * 14)) * smooth(CAUGHT_GHOST_MS, CAUGHT_GHOST_MS - 200, caughtT));
    }

    // ---- plank and mallet, held out in front (whole-body space, so the blows land where the plank is) ----
    const shown = smooth(0.15, 0.6, B);
    plank.visible = shown > 0.01; mallet.visible = shown > 0.01 && !prying;
    if (plank.visible) {
      const { pull, free } = heave;
      if (prying) {
        plank.position.set(0, 0.55 + 0.24 * free, -0.4 + 0.07 * pull - 0.02 * free);
        plank.rotation.set(-0.5 * free, 0.16 * pull, 0.08 - 0.2 * pull + 0.03 * Math.sin(clock * 60) * pull * (1 - free));
      } else {
        plank.position.set(0, 0.54 - 0.008 * blow.hit, -0.4 - 0.02 * blow.hit);
        plank.rotation.set(0, 0, -0.09 + 0.05 * blow.hit * Math.sin(boardT * 0.09));
        const tilt = mix(0.5, -0.85, blow.lift);
        mallet.position.set(mix(0.21, 0.37, blow.lift), mix(0.375, 0.76, blow.lift), mix(-0.225, -0.03, blow.lift));
        mallet.rotation.set(-tilt, 0, -0.25 * blow.lift);
        mallet.scale.setScalar(shown);
      }
      plank.scale.setScalar(shown);
    }

    // ---- arms ----
    const flail = clock * 21;
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1, f = Math.sin(flail + i * 2.1), g = Math.cos(flail * 0.83 + i * 1.3);
      hands[i].set((i ? 1 : -1) * 0.215, 0.05 + 0.012 * breathe, -0.02);
      reach(i, fidget, 0.1, 0.12 + 0.02 * Math.sin(clock * 9), -0.2);                                     // nervously rubbing hands
      reach(i, w.move * (1 - w.run), 0.17, 0.2 + 0.03 * bob, -0.15 - 0.06 * swingLegs * s);               // tiptoe: paws up
      reach(i, w.run, 0.33 + 0.05 * g, 0.42 + 0.12 * f, -0.05 + 0.14 * g);                                // aaaah
      reach(i, w.crouch, 0.17, 0.09, -0.19 - 0.05 * swingLegs * s * w.move);
      reach(i, w.air, 0.34, vy > 0 ? 0.36 : 0.5, -0.04);
      reach(i, w.taunt, mix(0.28, 0.34, i ? hips * 0.5 + 0.5 : 0.5 - hips * 0.5), 0.3 + 0.22 * hips * s, -0.06);
      reach(i, w.ghost, 0.2, 0.24 + 0.03 * Math.sin(clock * 2.4 + i), -0.2);                              // woooo
      if (launched) reach(i, 1, 0.33, 0.44 + 0.08 * f, 0.05);
      shoulder.set((i ? 1 : -1) * KID.shoulderX, KID.shoulderY, 0).applyMatrix4(torso.matrix);
      const h = hands[i].applyMatrix4(torso.matrix);
      if (B) {
        if (i && !prying) grip.copy(mallet.position);
        else grip.set(prying ? (i ? 0.24 : -0.24) : -0.27, prying ? 0 : -0.045, 0.065).applyEuler(plank.rotation).add(plank.position);
        h.lerp(grip, B);
        if (i && !prying) mallet.position.copy(h);                                                       // both follow the hands in and out
        else if (!i) shift.subVectors(h, grip).setX(prying ? 0 : h.x - grip.x);
      }
      bend(elbow, shoulder, h, KID.arm, KID.arm, pole.set((i ? 1 : -1) * 0.8, -0.6, 0.5));
      place(limbs, i * 2, shoulder, elbow, 0.052);
      place(limbs, i * 2 + 1, elbow, h, 0.045);
      mitts.setMatrixAt(i, m.compose(h, q.identity(), size.setScalar(0.055)));
    }

    if (B) plank.position.add(shift);

    // ---- legs ----
    const dir = heading(pose, dt);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      if (ghost) {
        limbs.setMatrixAt(4 + i * 2, zero); limbs.setMatrixAt(5 + i * 2, zero); mitts.setMatrixAt(2 + i, zero);
        continue;
      }
      gait(step, phase + i * 0.5, half, duty);
      let lift = step.lift * mix(mix(0.075, 0.105, w.run), 0.04, w.crouch) * w.move, tilt = step.tilt * w.move * (dir.z < 0.2 ? 1 : -0.4);
      let fx = side * mix(0.085, 0.12, w.crouch) + dir.x * step.along * w.move, fz = dir.z * step.along * w.move;
      tilt -= 0.28 * w.move * (1 - w.run) * (1 - w.crouch) * (step.lift > 0 ? 0 : 1);                      // up on tiptoe
      lift += w.taunt * 0.09 * Math.max(0, hips * side);
      fz = mix(fz, i ? 0.1 : -0.1, w.air); lift = mix(lift, i ? 0.05 : 0.11, w.air); tilt = mix(tilt, -0.5, w.air);
      fx += side * B * mix(0.03, 0.06, pry); fz += build * (i ? 0.07 : -0.08) + pry * (i ? 0.13 : -0.1);       // a firm stand
      tilt += build * (i ? -0.3 * blow.lift : 0) + pry * (i ? -0.2 : 0.35) * heave.pull;
      if (launched) { fx = side * 0.2; fz = 0.05 * Math.sin(flail + i * 3); lift = 0.05; tilt = 0.4; }
      const lever = tilt < 0 ? 0.1 : -0.05, a = Math.abs(tilt), cos = Math.cos(a), sin = Math.sin(a);
      foot.set(fx, lift + KID.ankle * cos + Math.abs(lever) * sin, fz - lever + lever * cos + (tilt < 0 ? -1 : 1) * KID.ankle * sin);
      hip.set(side * 0.085, 0, 0).applyMatrix4(torso.matrix);
      bend(knee, hip, foot, KID.leg, KID.leg, pole.set(side * mix(0.25, 1, w.crouch), 0, -1));
      place(limbs, 4 + i * 2, hip, knee, 0.066);
      place(limbs, 5 + i * 2, knee, foot, 0.052);
      q.setFromEuler(e.set(tilt, -side * mix(0.15, 0.5, w.crouch), 0));
      // slipper: centred a little ahead of the ankle, sole on the floor
      size.set(0, -KID.ankle + 0.042, -0.028).applyQuaternion(q);
      mitts.setMatrixAt(2 + i, m.compose(size.add(foot), q, shoulder.set(0.058, 0.042, 0.088)));
    }
    if (!bones) limbs.instanceMatrix.needsUpdate = mitts.instanceMatrix.needsUpdate = true;
    tail.visible = ghost;
    if (ghost) tail.rotation.set(0.18 + 0.12 * Math.sin(clock * 2.6), 0, 0.14 * Math.sin(clock * 1.9));

    // ---- face ----
    if ((gazeIn -= dt) < 0) { gazeIn = 0.5 + Math.random() * 2; gaze = (Math.random() - 0.5) * 2; }
    const scared = Math.max(w.run, w.air * 0.7, launched ? 1 : 0), wide = 1 + 0.16 * scared;
    eyes.scale.set(wide, Math.max(0.06, wide * (1 - blink(dt)) * (1 - 0.3 * w.crouch) * (1 - 0.35 * w.taunt) * (1 - 0.75 * build * blow.hit) * (1 - 0.7 * pry * heave.pull * (1 - heave.free))), 1);
    eyes.position.x = 0.01 * (gaze * calm - clamp(turn * 0.3, -1, 1));
    const yell = launched ? 1 : Math.max(w.run * (0.75 + 0.25 * Math.sin(clock * 15)), w.taunt * 0.75, w.air * 0.55, w.ghost * 0.5, build * 0.5 * blow.hit, pry * (0.35 + 0.5 * heave.pull));
    open = damp(open, yell, 20, dt);
    mouth.scale.set(mix(0.05, 0.06, open), mix(0.022, 0.064, open), 1);
    mouth.position.set(0, mix(-0.092, -0.076, open), -0.2415);
    mouth.rotation.x = 0.42;
    if (!bones) return;
    whole.visible = rig.visible;
    head.updateMatrix();
    pin(BONE.BODY, torso); pin(BONE.HEAD, head); pin(BONE.EYES, head, eyes); pin(BONE.MOUTH, head, mouth); pin(BONE.TAIL, torso, tail);
  }

  const character = finishCharacter(THREE, group, opts, 1.55, () => color, {
    update,
    setColor(next) { color = next; dress(); character.setName(name); },
    dispose() {
      undress(); skin.dispose(); nothing.dispose();
      release('kid-common', set => { for (const key in set) set[key].dispose(); });
    },
  });
  const setTag = character.setName;
  character.setName = next => { if (next) { name = next; if (lookKey) dress(); } setTag(next); };
  return character;
}
