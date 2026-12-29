// Tung Tung Tung Sahur, the seeker. No assets. His body is in sahur-model.js, the kids who hide are in kids.js.
// He faces -Z at yaw 0. Limbs are solved with IK between joints. 4 draw calls on phones, where everything small is one mesh, otherwise 10-11 (2 more during the slam).
import { SWING, SLAM, CALL, STOREY_H, WORLD, clamp, angDiff } from '../shared/constants.js';
import { ITEM } from '../shared/arms.js';
import { applyLightGrid } from './lighting.js';
import { TAU, clamp01, mix, smooth, easeOut, damp, gauss, acquire, release, idOf, lathe, bend, gait, fuse, canvas, canvasTexture } from './anim.js';
import { simplify } from './clay.js';
import { LOG, EYE, ORIGIN_Y, ANKLE, BAT_TIP, BAT_BUTT, BONES, skew, bendLimb, buildSeekerParts } from './sahur-model.js';

/** Crisp text sprite. Dispose with sprite.userData.dispose(). */
export function createNameTag(THREE, text, color = '#ffffff') {
  const px = 64, pad = 20, font = `900 ${px}px Nunito, "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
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

/** The varnish of arms, legs, hands and feet glows in their own colour, this much brighter, or his dark legs would turn as pale as his arms. */
const OWN = 'vec3(1.5)';
/** The lamp behind him: a thin warm line along one edge of the wood, wherever you look from. The lean shaders have the same as RIM. */
function addRim(material, name) {
  if (name !== 'log' && name !== 'wood' && name !== 'bat') return;
  material.userData.rim = true;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${name === 'wood' ? `totalEmissiveRadiance *= vColor * ${OWN};` : ''}
      totalEmissiveRadiance += vec3(1.0, 0.8, 0.52) * (0.62 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 0.999), 4.2) * smoothstep(0.0, 0.8, -normal.x) * smoothstep(-0.7, -0.15, normal.y));`);
  };
  material.customProgramCacheKey = () => `rim ${name === 'wood'}`;
}

/**
 * What the arsenal leaves on his log: gashes of pale split wood, more and longer ones the higher uWear is, and burnt patches between them. Worked out
 * from the place on the log (p, about its middle, he faces -Z), so it needs neither triangles nor a texture. His face stays readable.
 */
const WOUNDS = `
uniform float uWear; varying highp vec3 vLog;
vec3 worn(vec3 wood) {
  if (uWear < 0.004 || vLog.y > ${(LOG.y1 - ORIGIN_Y - 0.004).toFixed(3)} || vLog.y < ${(LOG.y0 - ORIGIN_Y + 0.004).toFixed(3)}) return wood;                // the two ends are flat
  highp float a = atan(vLog.x, -vLog.z), edge = 0.0;
  float face = smoothstep(1.15, 0.7, abs(a)) * smoothstep(0.46, 0.6, vLog.y) * smoothstep(1.3, 1.16, vLog.y), open = 0.0, raw = 0.0, burnt = 0.0, deep = 0.0;
  for (int i = 0; i < 2; i++) {                                                                             // big gashes in 7 columns around him, small chips in 13
    highp float cols = i == 0 ? 7.0 : 13.0, col = a * cols * 0.159155 + cols * 0.5, shift = fract(sin(floor(col) * 91.7 + float(i) * 17.0) * 437.5);
    highp vec2 at = vec2(col, vLog.y * (i == 0 ? 2.1 : 4.3) + 4.0 + shift), cell = vec2(mod(floor(at.x), cols), floor(at.y));
    highp float h = fract(sin(dot(cell, vec2(12.9898, 78.233)) + float(i) * 37.7 + 3.1) * 43758.5453), g = fract(h * 57.31), when = h * 0.97 + 0.6 * face - 0.12 * smoothstep(1.4, 0.6, abs(a));
    float grown = clamp((uWear - when) * 4.0 + 0.35, 0.0, 1.0) * step(when, uWear) * (0.6 + 0.4 * fract(h * 91.7));
    if (grown <= 0.0) continue;
    highp vec2 q = fract(at) - 0.5 - 0.16 * (vec2(g, fract(h * 23.1)) - 0.5);
    if (i == 0 && g < 0.3) burnt = max(burnt, smoothstep(0.52 * grown, 0.12 * grown, length(q * vec2(0.9, 1.25)) + 0.035 * sin(vLog.y * 60.0 + a * 9.0)));
    else if (i == 0 || g < 0.55) {
      float slant = q.x + (g - 0.55) * 0.55 * q.y, up = q.y / (0.47 * grown), wide = 0.27 * grown * (0.75 + 0.25 * sin(vLog.y * 41.0 + h * 30.0)) * (1.0 - 0.35 * clamp(up, -1.0, 1.0)), r = abs(slant) / wide + up * up + 0.16 * sin(a * 60.0 + h * 9.0) * abs(up);
      open = max(open, smoothstep(1.12, 0.94, r)); raw = max(raw, smoothstep(0.9, 0.74, r)); deep = max(deep, smoothstep(0.42, 0.1, r) * step(float(i), 0.5)); edge = clamp(slant / wide, -1.0, 1.0);
    }
  }
  float grain = 0.84 + 0.16 * sin(a * 70.0 + 2.0 * sin(vLog.y * 11.0));
  wood *= mix(1.0, 0.2, max(burnt * 0.92, open));
  return mix(wood, mix(vec3(0.95, 0.7, 0.38), vec3(0.72, 0.42, 0.17), deep) * grain * (1.0 - 0.18 * edge), raw * (1.0 - 0.8 * burnt));
}`;
function addWounds(material, wear) {
  const first = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = shader => {
    first(shader); shader.uniforms.uWear = wear;
    shader.vertexShader = `varying highp vec3 vLog;\n${shader.vertexShader.replace('void main() {', 'void main() {\n  vLog = position;')}`;
    const lean = shader.fragmentShader.includes('c *= texture(map, vSurf.xy).rgb;');
    shader.fragmentShader = lean ? shader.fragmentShader.replace('void main() {', `${WOUNDS}\nvoid main() {`).replace('c *= texture(map, vSurf.xy).rgb;', 'c *= worn(texture(map, vSurf.xy).rgb);')
      : shader.fragmentShader.replace('void main() {', `${WOUNDS}\nvoid main() {`).replace('#include <map_fragment>', 'diffuseColor.rgb *= worn(texture2D(map, vMapUv).rgb);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= worn(texture2D(emissiveMap, vEmissiveMapUv).rgb);');
  };
  material.customProgramCacheKey = () => `${key} wounds`;
}

/** The same for the lean shaders. */
function ownGlow(material) {
  const lean = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = shader => { lean(shader); shader.fragmentShader = shader.fragmentShader.replace('* sum + emissive;', `* sum + emissive * vTint * ${OWN};`); };
  material.customProgramCacheKey = () => `${key} own`;
}

/** Every part of a fused mesh glows in its own colour: a lean material with BONES reads its emissive colour per part; a negative one goes with the colours of the part. */
function glowing(material, glow) {
  const lean = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = shader => {
    lean(shader);
    shader.uniforms.uGlow = { value: glow };
    shader.vertexShader = shader.vertexShader.replace('void main() {', `uniform vec3 uGlow[${glow.length / 3}]; varying vec3 vGlow;\nvoid main() {\n  vGlow = uGlow[int(aBone + 0.5)]; if (vGlow.r < 0.0) vGlow *= -color * ${OWN};`);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying vec3 vGlow;\nvoid main() {').replace('* sum + emissive;', '* sum + vGlow;');
  };
  material.customProgramCacheKey = () => `${key} glowing`;
  return material;
}

/**
 * A character's materials. The opaque set is shared through `key`; fading or turning into a ghost swaps every
 * mesh to private transparent clones, so other characters are not affected.
 * bones = { name of the material whose mesh is fused, matrices: Float32Array, glow: Float32Array of a colour per part } for the lean materials.
 */
function createSkin(key, define, opts, bones = null) {
  const patch = (material, name) => {
    if (key.startsWith('seeker')) addRim(material, name);
    if (bones?.name === name) glowing(opts.lightGrid.lean(material, opts.lightGrid, { RIM: '', BONES: bones.matrices.length / 16 }, { uBones: { value: bones.matrices } }), bones.glow);
    else if (opts.patchMaterial) opts.patchMaterial(material);
    else if (opts.lightGrid?.lean && material.userData.rim) { opts.lightGrid.lean(material, opts.lightGrid, { RIM: '' }); if (name === 'wood') ownGlow(material); }
    else if (opts.lightGrid) applyLightGrid(material, opts.lightGrid);
    if (name === 'log' && opts.wear) addWounds(material, opts.wear);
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

/** How long he takes to go down and to get up, in ms: pose.fall = (time since he fell) / FALL_MS (LAST_FALL_MS with pose.last), pose.rise = share of the last RISE_MS that he lies. */
export const FALL_MS = 1250, LAST_FALL_MS = 2100, RISE_MS = 1700;
/** Like a tree: he teeters, tips over in one piece, bounces twice. out.angle = how far over, out.roll, out.lie = 1 once he is down. */
function fallAt(k, last, out) {
  const T = last ? 0.46 : 0.3, D = last ? 0.72 : 0.68, u = clamp01(k / T);
  out.roll = (last ? 0.09 * Math.sin(u * TAU * 1.5) : 0.03 * Math.sin(u * TAU)) * (1 - smooth(T, D, k));
  out.teeter = smooth(0, 0.06, k) * (1 - smooth(D - 0.02, D, k));
  if (k < T) out.angle = (last ? 0.1 : 0.07) * Math.sin(u * TAU * (last ? 1.75 : 1.25) + Math.PI) * (0.5 + 0.5 * u);
  else if (k < D) out.angle = mix(-(last ? 0.1 : 0.07) * Math.sin(TAU * (last ? 1.75 : 1.25)), Math.PI / 2, ((k - T) / (D - T)) ** 2.5);
  else { const v = (k - D) / (1 - D); out.angle = Math.PI / 2 - (v < 0.55 ? 0.17 * Math.sin(Math.PI * v / 0.55) : v < 0.85 ? 0.06 * Math.sin(Math.PI * (v - 0.55) / 0.3) : 0); }
  out.lie = smooth(D - 0.01, D + 0.05, k); out.down = k >= D;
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
varying vec2 vP; varying highp vec3 vOn;
void main() { vP = position.xy * ${(WARN_SIZE * 2).toFixed(2)}; vec4 on = modelMatrix * vec4(vP.x, 0.0, -vP.y, 1.0); vOn = vec3(on.xz / ${WORLD.toFixed(1)}, floor(on.y / ${STOREY_H.toFixed(1)} + 0.1)); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP.x, 0.0, -vP.y, 1.0); }`;
const WARN_FRAG = `
uniform float uBeat, uTime; varying vec2 vP; varying highp vec3 vOn;
#ifdef FLOORS
precision mediump sampler2DArray; uniform sampler2DArray uFloor;
#endif
void main() {
#ifdef FLOORS
  if (vOn.z > 0.5 && texture(uFloor, vOn).r < 0.5) discard;               // upstairs it ends where the floor does
#endif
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

const WOOD_GLOW = { emissive: '#ffd6a0', emissiveIntensity: 0.24 }, LID_GLOW = { emissive: '#5a2a1c', emissiveIntensity: 0.12 }, BAT_GLOW = '#ff4a10', PALE = [0.25, 0.5];
/**
 * Everything small on him in one mesh for phones: fist, bat, feet, open hand, lids, then the left fist and the blindfold, which are rarely there. The
 * colours stay as they are: what is not made of wood is divided by the colour of the wood where its texture coordinates point.
 */
export function fusedParts(THREE, geo, ember) {
  const { width, height } = geo.wood.image, [r, g, b] = geo.wood.image.getContext('2d').getImageData(Math.floor(PALE[0] * width), Math.floor((1 - PALE[1]) * height), 1, 1).data, wood = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  const small = (name, most, keep = () => false) => simplify(THREE, geo[name], (_, v) => (keep(geo[name].attributes.position, v) ? null : [1, 1, 1]), most), toes = (P, v) => P.getZ(v) < -0.235, painted = (name, most) => {
    const out = small(name, most), { color, uv } = out.attributes;
    for (let i = 0; i < color.count; i++) { color.setXYZ(i, color.getX(i) / wood.r / ember.color.r, color.getY(i) / wood.g / ember.color.g, color.getZ(i) / wood.b / ember.color.b); uv.setXY(i, ...PALE); }
    return out;
  };
  const fist = small('fist', 660), lid = painted('lid', 130), parts = [fist, geo.bat, small('footL', 760, toes), small('footR', 760, toes), small('hand', 700), lid, lid, fist, painted('blindfold', 320)], geometry = fuse(THREE, parts.map(g => ({ g })));
  const glow = new Float32Array(parts.length * 3), c = new THREE.Color(), set = (i, { emissive, emissiveIntensity }, by) => { c.set(emissive).multiplyScalar(emissiveIntensity); glow.set(by ? [c.r / by.r, c.g / by.g, c.b / by.b] : [c.r, c.g, c.b], i * 3); };
  for (const i of [0, 2, 3, 4, 7]) { set(i, WOOD_GLOW); for (let k = 0; k < 3; k++) glow[i * 3 + k] *= -1; }
  for (const i of [5, 6]) set(i, LID_GLOW, wood);
  const usual = parts.slice(0, 7).reduce((sum, p) => sum + p.index.count, 0);
  for (const p of new Set(parts)) if (p !== geo.bat) p.dispose();
  return { name: 'parts', geometry, matrices: new Float32Array(parts.length * 16), glow, usual, heat(k) { set(1, { emissive: BAT_GLOW, emissiveIntensity: k }); } };
}

/**
 * opts: { lightGrid, name, quality, detailed, floors: fx.floors, fx }. With fx he makes his own dust, stars and sparks when he falls, lies and drags the trap.
 * What the arsenal does to him, pose: fall 0 .. 1 (1 = he lies, see FALL_MS), last = the third fall, he stays down asleep, forward = onto his face; rise 0 .. 1 = getting up;
 * jolt 0 .. 1 = progress of being pushed or launched (-1 none), joltDir = the yaw he flies to, launched = the big one; hold = the bear trap has him, trap = it is on his left foot,
 * hop = toy bricks under it (true or a weight), blind = the same for the flash, limp 0 .. 1 = slowed by hits. wear(0 .. 1) = how much of the ring of wood is gone, hit(yaw, n) = a blow from there.
 * item, form, grip(matrix) = the trap on his foot (arms.carry() draws it); clanks counts its steps.
 * detailed (default: unless quality is 'low') = a finer mesh and large textures,
 * about 24600 triangles; otherwise about 9300, which looks the same from three metres away.
 */
export function createSeeker(THREE, opts = {}) {
  const detailed = opts.detailed ?? opts.quality !== 'low', partsKey = `seeker-parts:${detailed}`, geo = acquire(partsKey, () => buildSeekerParts(THREE, detailed));
  const group = new THREE.Group(), rig = new THREE.Group(), torso = new THREE.Group();
  group.add(rig); rig.add(torso);
  torso.rotation.order = 'YXZ';

  opts = { ...opts, wear: { value: 0 } };
  const ember = { emissive: '#ffac5c', emissiveIntensity: 0.5, color: new THREE.Color(1.25, 1.2, 0.88) };      // his varnish keeps its warmth: lilac moonlight must not turn honey into brown
  const fused = opts.lightGrid?.lean && !detailed && !opts.patchMaterial ? fusedParts(THREE, geo, ember) : null;
  // The eye glow is animated on the material, so every seeker owns its set (unique key).
  const skin = createSkin(`seeker${idOf(group)}`, () => ({
    log: new THREE.MeshStandardMaterial({ map: geo.logMap, emissiveMap: geo.logMap, ...ember, bumpMap: geo.logBump ?? null, bumpScale: 0.3, roughnessMap: geo.logBump ?? null, roughness: detailed ? 1 : 0.8 }),
    wood: new THREE.MeshStandardMaterial({ map: geo.wood, emissiveMap: geo.wood, ...WOOD_GLOW, color: ember.color, vertexColors: true, roughness: 0.62 }),
    eye: new THREE.MeshStandardMaterial({ map: geo.eyeMap, emissiveMap: geo.eyeMap, emissive: '#ffffff', emissiveIntensity: 0.24, roughness: 0.8 }),
    ...(fused ? { parts: new THREE.MeshStandardMaterial({ map: geo.wood, color: ember.color, vertexColors: true }) } : {
      lid: new THREE.MeshStandardMaterial({ vertexColors: true, ...LID_GLOW, roughness: 0.85 }),
      bat: new THREE.MeshStandardMaterial({ map: geo.wood, color: ember.color, vertexColors: true, emissiveMap: geo.wood, emissive: BAT_GLOW, emissiveIntensity: 0, roughness: 0.56 }),
      cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    }),
  }), opts, fused);
  const make = partFactory(THREE, skin, 2.2);
  make.mesh(geo.log, 'log', torso);
  const eyes = make.instanced(geo.eye, 'eye', 2, torso, false);
  const skinned = geo.limbs.clone(), limbs = make.mesh(skinned, 'wood', rig);           // arms and legs, bent on the CPU: every seeker has his own
  skinned.userData = geo.limbs.userData;
  for (const name of ['position', 'normal']) skinned.attributes[name].setUsage(THREE.DynamicDrawUsage);
  skinned.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 2.2);
  if (fused) { fused.geometry.boundingSphere = skinned.boundingSphere; make.mesh(fused.geometry, 'parts', rig); }
  // the fused mesh has only stand-ins here, whose places settle() hands to the shader
  const single = (name, material, parent) => { if (!fused) return make.mesh(geo[name], material, parent); const o = new THREE.Object3D(); parent.add(o); return o; };
  const lids = fused ? { visible: true, instanceMatrix: {}, at: [new THREE.Matrix4(), new THREE.Matrix4()], setMatrixAt(i, matrix) { this.at[i].copy(matrix); } } : make.instanced(geo.lid, 'lid', 2, torso, false);
  const blindfold = single('blindfold', 'cloth', torso), fist = single('fist', 'wood', rig), hand = single('hand', 'wood', rig);
  const feet = [single('footL', 'wood', rig), single('footR', 'wood', rig)];
  const fistL = single('fist', 'wood', rig);                   // replaces the open hand while both hands hold the bat
  const bat = single('bat', 'bat', fist);
  fistL.visible = false;
  blindfold.position.y = EYE.y - HIP_Y;
  const place = new THREE.Matrix4(), settle = heat => {
    const put = (i, visible, ...chain) => { if (!visible) { fused.matrices.fill(0, i * 16, i * 16 + 15); return; } place.copy(chain[0]); for (const next of chain.slice(1)) place.multiply(next); place.toArray(fused.matrices, i * 16); };
    for (const o of [fist, hand, fistL, bat, blindfold, ...feet]) o.updateMatrix();
    [[true, fist.matrix], [true, fist.matrix, bat.matrix], [true, feet[0].matrix], [true, feet[1].matrix], [hand.visible, hand.matrix], ...lids.at.map(at => [lids.visible, torso.matrix, at]), [fistL.visible, fistL.matrix], [blindfold.visible, torso.matrix, blindfold.matrix]]
      .forEach((p, i) => put(i, ...p));
    fused.heat(heat);
    fused.geometry.setDrawRange(0, fistL.visible || blindfold.visible ? Infinity : fused.usual);      // most of the time neither is there
  };

  const glowGeo = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1), glowMax = 7 + GLOW_EMBERS + GLOW_DUST;
  glowGeo.index = quad.index; glowGeo.setAttribute('position', quad.attributes.position);
  glowGeo.setAttribute('iId', new THREE.InstancedBufferAttribute(Float32Array.from({ length: glowMax }, (_, i) => i), 1));
  const vec = () => new THREE.Vector3();
  const glowMat = new THREE.ShaderMaterial({ vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uUlt: { value: 0 }, uBlaze: { value: 0 }, uGather: { value: 0 }, uBat: { value: [vec(), vec()] }, uEye: { value: [vec(), vec()] } } });
  const warnMat = new THREE.ShaderMaterial({ vertexShader: WARN_VERT, fragmentShader: WARN_FRAG, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide, defines: opts.floors ? { FLOORS: 1 } : {}, uniforms: { uBeat: { value: 0 }, uTime: { value: 0 }, ...(opts.floors && { uFloor: opts.floors }) } });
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

  const TRAPPED = new THREE.Matrix4().makeRotationY(0.5).scale(V(0.82, 0.82, 0.82)).setPosition(0, -ANKLE + 0.035, -0.1);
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
  const w = { jolt: 0, trap: 0, hold: 0, hop: 0, dazzle: 0, limp: 0, move: 0, run: 0, air: 0, blind: 0, stun: 0, final: 0, slam: 0, ult: 0 };
  const down = {}, rock = { x: 0, z: 0, vx: 0, vz: 0 }, spot = V(); let wearTo = 0, fell = false, tipped = false, starIn = 0, startled = 0, clanks = 0, stepWas = 0;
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
    const falling = clamp01(pose.fall ?? 0), rising = falling >= 1 ? clamp01(pose.rise ?? 0) : 0, lies = falling > 0 && rising < 1, joltK = pose.jolt >= 0 && pose.jolt < 1 && !lies ? pose.jolt : -1;
    if (lies) fallAt(falling, pose.last, down); else down.angle = down.roll = down.lie = down.teeter = 0, down.down = false;
    const up = rising, L = lies ? down.lie * (1 - smooth(0.62, 1, up)) : 0, heave = lies ? smooth(0, 0.1, up) * (1 - smooth(0.9, 1, up)) : 0;
    if (up) down.angle = Math.PI / 2 * (1 - 0.24 * smooth(0, 0.14, up) * (1 - smooth(0.2, 0.3, up)) - smooth(0.36, 0.86, up)) + 0.05 * Math.sin(clock * 38) * heave * (1 - smooth(0.4, 0.7, up)) - 0.09 * Math.sin(Math.PI * smooth(0.84, 1, up));      // the first try fails
    w.hold = damp(w.hold, pose.hold && !lies ? 1 : 0, 13, dt); w.trap = damp(w.trap, pose.trap && !lies ? 1 : 0, 20, dt); w.hop = damp(w.hop, lies || pose.hold ? 0 : +(pose.hop ?? 0), 12, dt); w.dazzle = damp(w.dazzle, lies ? 0 : +(pose.blind ?? 0), pose.blind ? 20 : 5, dt);
    w.jolt = damp(w.jolt, joltK >= 0 ? 1 - smooth(0.75, 1, joltK) : 0, 26, dt); w.limp = damp(w.limp, lies ? 0 : Math.max(+(pose.limp ?? 0), 0.7 * w.trap), 6, dt);
    if (opts.wear.value !== wearTo) opts.wear.value = Math.abs(opts.wear.value - wearTo) < 0.004 ? wearTo : damp(opts.wear.value, wearTo, 9, dt);
    for (const a of ['x', 'z']) { const v = `v${a}`; rock[v] += (-420 * rock[a] - 17 * rock[v]) * Math.min(dt, 0.03); rock[a] += rock[v] * Math.min(dt, 0.03); }       // he quivers like a hit post
    startled = Math.max(0, startled - dt * 3);
    w.stun = damp(w.stun, pose.stun && !lies ? 1 : 0, pose.stun ? 16 : 6, dt);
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
    // the arsenal: a limp on the left leg, hopping on the right one, bent over the trap, blown over backwards
    const limping = w.limp * w.move, onLeft = Math.max(0, Math.cos(phase * TAU)), leap = w.hop * Math.abs(Math.sin(clock * 8.2)), H = w.hop, D = w.dazzle, J = w.jolt, G = w.hold, tug = G * Math.max(0, Math.sin(clock * 9)) ** 3;
    const local = (pose.joltDir ?? pose.yaw + Math.PI) - pose.yaw, jx = -Math.sin(local), jz = -Math.cos(local), wild = J * (pose.launched ? 1 : 0.55);
    drop += limping * (0.03 + 0.06 * onLeft); roll += 0.16 * limping * (onLeft - 0.25) - 0.13 * H + 0.05 * H * Math.sin(clock * 8.2); pitch += -0.12 * limping * onLeft - 0.13 * H + 0.16 * D + 0.07 * D * Math.sin(clock * 5.3) - G * (0.5 - 0.3 * tug) + rock.x; roll += 0.13 * D * Math.sin(clock * 3.7) + 0.2 * G + rock.z; yaw += 0.3 * D * Math.sin(clock * 2.6) + 0.22 * G - 0.2 * H; drop += 0.13 * G + 0.04 * H;
    if (J) { pitch = mix(pitch, 0.95 * jz * (pose.launched ? 1 : 0.6), J); roll = mix(roll, -0.95 * jx * (pose.launched ? 1 : 0.6), J); yaw *= 1 - J; drop -= 0.04 * J; }
    if (lies) { const still = Math.max(down.lie, down.teeter); pitch = mix(pitch, 0.03 * Math.sin(clock * 1.9) * L, still); yaw *= 1 - still; roll = mix(roll, 0.05 * Math.sin(clock * 16) * heave, still); drop = mix(drop, 0, still); }
    if (S) { pitch = mix(pitch, sl.pitch, S); yaw *= rest; roll = roll * rest + S * 0.05 * Math.sin(clock * 70) * smooth(0.05, 0.3, beat) * (1 - smooth(0.3, 0.42, beat)); drop = mix(drop, sl.crouch, S); }
    const over = pose.forward ? -1 : 1, flat = down.angle ?? 0;                // the whole of him turns about his heels
    rig.rotation.set(flat * over, 0, down.roll || 0);
    rig.position.set(0, hop + 0.075 * leap + mix(0.12 * Math.abs(Math.sin(flat)), 0.235, smooth(1.0, 1.5, flat)) + (pose.launched ? 0.12 * wild : 0), 0);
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
    setArms(H, [0.44, 0.62 + 0.1 * leap, -0.02], [0.75, 0.6, 0.1 + 0.2 * leap], [-0.13, -0.06 + 0.06 * leap, -0.5], [0.35, -0.75, -0.5], [0.3, 0.55, -0.7]);              // holding his foot
    setArms(D, [0.21, 0.94, -0.33], [0.62, 0.75, 0.15], [-0.17, 0.95 + 0.02 * Math.sin(clock * 9), -0.36], [0.85, 0.5, 0.02], [0.05, 0, 1]);                    // over the eyes, the bat still in it
    setArms(G, [0.4, 0.38 + 0.2 * tug, -0.12], [0.5, 0.8, 0.3], [-0.2, -0.1 + 0.12 * tug, -0.38], [0.1, -0.95, -0.2], [0.4, 0.1, -0.9]);                          // pulling at the trap
    setArms(J, [0.5, 0.85 + 0.12 * Math.sin(clock * 25), -0.16 * jz], [0.6, 0.7, -0.3 * jz], [-0.5, 0.83 + 0.12 * Math.sin(clock * 25 + 2), -0.2 * jz], [-0.75, 0.65, -0.2], [0.2, 0, -1]);
    if (lies) {
      setArms(down.teeter * (1 - down.lie), pose.last ? [0.47, 0.7 + 0.18 * Math.sin(clock * 21), 0.02] : [0.3, 0.12, 0.02], pose.last ? [0.8, 0.6 * Math.sin(clock * 21), 0] : [0.12, -0.98, 0], pose.last ? [-0.47, 0.7 - 0.18 * Math.sin(clock * 21), 0.02] : [-0.27, 0.1, 0.02], pose.last ? [-0.9, -0.4 * Math.sin(clock * 21), 0] : [-0.05, -1, 0], [1, 0, 0]);        // windmills, the last time
      setArms(L * (1 - heave), [0.53, 0.5, 0.06], [0.72, 0.68, 0.02], [-0.5, 0.42 + 0.02 * Math.sin(clock * 1.9), 0.1], [-0.85, 0.35, 0.1], [0, 0, -1]);
      const c = Math.cos(flat * over), n = Math.sin(flat * over), prop = heave * smooth(0.02, 0.1, up);
      setArms(prop, [0.5, 0.5, 0.12 * over], [0.18, -c - 0.05, n], [-0.46, 0.4, 0.12 * over], [-0.3, -c, n], [0.1, n, c]);                                     // both arms push against the floor
    }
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
    target.y += Math.max(0, 0.028 - target.y - ay.y * (BAT_TIP + slip)) * (1 - S) * (1 - Math.min(1, flat * 4));      // a lowered bat rests on the floor, not in it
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
      if (H && !i) { fx = mix(fx, -0.1, H); fz = mix(fz, -0.36, H); lift = mix(lift, 0.36 + 0.05 * leap, H); tilt = mix(tilt, 0.45, H); }         // the sore foot in his hand
      if (H && i) { fx = mix(fx, 0.02, H); fz = mix(fz, 0, H); lift *= 1 - H; tilt = mix(tilt, -0.3 * leap, H); }
      if (w.trap && !i) { lift *= 1 - 0.55 * w.trap; fx -= 0.05 * w.trap; tilt *= 1 - 0.5 * w.trap; }
      if (G) { fz = mix(fz, i ? 0.17 : -0.2, G); fx += side * 0.05 * G; if (!i) { lift += 0.035 * tug; tilt -= 0.16 * tug; } }
      if (J) { fx = mix(fx, side * 0.13 + 0.05 * jx, J); fz = mix(fz, -0.3 * jz * wild + 0.1 * Math.sin(clock * 21 + i * Math.PI), J); lift = mix(lift, pose.launched ? 0.2 + 0.09 * Math.sin(clock * 21 + i * Math.PI) : i ? 0 : 0.06, J); tilt = mix(tilt, jz > 0 ? 0.7 * wild : -0.6 * wild, J); }
      if (lies) {                                                               // stiff on the way down, then the toes point at the ceiling and one foot twitches
        const still = Math.max(down.teeter, down.lie), kick = L * (1 - heave) * Math.max(0, Math.sin(clock * 1.9 + i * 2.1)) ** 24 * (pose.last ? 0.4 : 1); fx = mix(fx, side * mix(0.1, 0.15, L), still); fz = mix(fz, -0.22 * kick - 0.18 * heave * smooth(0.3, 0.6, up) * (1 - smooth(0.75, 0.95, up)), still); lift = mix(lift, 0.12 * kick, still); tilt = mix(tilt, -0.35 * L * (1 - heave), still);
      }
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
    const loose = idle * 0.6 + 0.1, dizzy = Math.max(w.stun, L * (pose.last ? 0 : 1) * (1 - 0.6 * smooth(0.4, 0.8, up)), 0.6 * D * (pose.blind ? 0 : 1)), shock = Math.min(1, startled + J + 0.8 * H + 0.5 * tug + down.teeter);
    const lookX = clamp((pose.lookX ?? gazeX * loose) + turn * 0.16, -0.55, 0.55), lookY = clamp((pose.lookY ?? gazeY * loose) + (pose.pitch || 0) * 0.55 - 0.4 * Math.max(G, 0.7 * H), -0.4, 0.4);
    const covered = w.blind > 0.5;
    eyes.visible = lids.visible = !covered;
    blindfold.visible = w.blind > 0.02;
    blindfold.scale.set(mix(1.25, 1, w.blind), mix(0.3, 1, w.blind), mix(1.25, 1, w.blind));
    const blaze = Math.max(S * smooth(0.12, 0.55, beat) * (1 - smooth(1.2, 1.9, beat)), 0.12 * w.ult), hot = Math.max(w.final, blaze);
    const angry = Math.max(w.final, swinging * 0.8, w.run * 0.7, S), shut = Math.max(blink(dt), D, L * (pose.last ? 1 : 0.35), 0);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, spin = clock * 11 + i * 2;
      q.setFromEuler(e.set(mix(lookY, 0.4 * Math.sin(spin), dizzy), mix(lookX - side * 0.14, 0.4 * Math.cos(spin), dizzy), 0, 'YXZ'));
      eyes.setMatrixAt(i, m.compose(target.set(side * EYE.x, EYE.y - HIP_Y + skew(side), EYE.z), q, one));
    }
    eyes.instanceMatrix.needsUpdate = true;
    const openness = 1.12 + lookY * 0.2 + 0.3 * S - 0.5 * angry - 0.35 * glance + 0.35 * Math.max(thump, listen) + 0.3 * w.air + 0.45 * shock;
    q.setFromEuler(e.set(mix(openness, -0.66, Math.max(shut, dizzy * 0.35 * (1 - 0.6 * L))), 0, 0));
    for (let i = 0; i < 2; i++) lids.setMatrixAt(i, m.compose(target.set(i ? EYE.x : -EYE.x, EYE.y - HIP_Y + skew(i ? 1 : -1), EYE.z), q, one));
    lids.instanceMatrix.needsUpdate = true;
    skin.solid.eye.emissive.lerpColors(glow.calm, glow.final, hot);
    skin.solid.eye.color.lerpColors(glow.calm, glow.tint, hot);
    skin.solid.eye.emissiveIntensity = mix(mix(0.24, 0.75 + 0.15 * Math.sin(clock * 5), w.final), 2.6, blaze);

    // ---- slam glow: hot bat, eye flares, gathering dust and the warning on the ground ----
    const gather = slamming ? S * smooth(0.02, 0.2, beat) * (1 - smooth(0.85, 1, beat)) : 0;
    const heat = Math.max(w.ult * (0.75 + 0.25 * Math.sin(clock * 3.2)), S * 1.6 * smooth(0.1, 0.8, beat) * (1 - smooth(1.05, 1.7, beat)));
    if (fused) settle(0.45 * heat); else skin.solid.bat.emissiveIntensity = 0.45 * heat;
    const u = glowMat.uniforms;
    u.uTime.value = warnMat.uniforms.uTime.value = clock;
    u.uUlt.value = alpha * heat; u.uBlaze.value = alpha * blaze * (covered || lies ? 0 : 1); u.uGather.value = alpha * gather;
    u.uEye.value.forEach((v, i) => { rigSpace(v.set((i ? 1 : -1) * EYE.x, EYE.y - HIP_Y, EYE.z)).y += hop; });
    warnMat.uniforms.uBeat.value = beat;
    // both are drawn once, empty, when he appears, so their shaders are ready before the first slam
    const warming = frames++ < 2;
    aura.visible = warming || (rig.visible && (heat > 0.01 || blaze > 0.01));
    warn.visible = warming || (rig.visible && beat < 1.12);

    // ---- what the arsenal makes him do to the room ----
    const step2 = phase >= 0.5 ? 1 : 0;
    if (w.trap > 0.5 && w.move > 0.3 && stepWas && !step2) { clanks++; opts.fx?.sparks?.(groundAt(spot, -0.1, 0.08, -0.15), null); }
    stepWas = step2;
    if (lies && !tipped) { tipped = true; if (falling < 0.5) opts.fx?.text?.(pose.x, pose.y + 2.25, pose.z, 'TIMBER!', '#ff5a2a', pose.last ? 1.35 : 1.05, pose.last ? 2 : 1.3, 5); } else if (!lies) tipped = false;
    if (lies && down.down && !fell) { fell = true; if (falling < 1) opts.fx?.timber?.(spot.set(pose.x, pose.y, pose.z), pose.yaw + (pose.forward ? 0 : Math.PI), null); } else if (!lies) fell = false;
    if (L > 0.5 && up < 0.4 && !pose.last && (starIn -= dt) < 0) { starIn = 0.11; opts.fx?.dizzy?.(groundAt(spot, 0, 0.62, 1.75 * over), clock * 4.2); }
    if (L > 0.5 && pose.last && falling >= 1 && (starIn -= dt) < 0) { starIn = 0.75; opts.fx?.snore?.(groundAt(spot, 0.12, 0.65, 1.75 * over)); }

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

  /** A point beside him: x to his right, z in front of him is negative. */
  const groundAt = (out, x, y, z) => { const c = Math.cos(group.rotation.y), n = Math.sin(group.rotation.y); return out.set(group.position.x + x * c + z * n, group.position.y + y, group.position.z - x * n + z * c); };

  const character = finishCharacter(THREE, group, opts, 2.3, () => '#ffb27a', {
    update,
    /** Share of his ring of wood that is gone, 0 .. 1; now = without growing (a page that joins). */
    wear(k, now = false) { wearTo = clamp01(k); if (now) opts.wear.value = wearTo; },
    /** A blow that comes from the direction yaw (of the shot, as it flies), n = 1 for a bullet. */
    hit(yaw, n = 1) { const a = yaw - group.rotation.y, k = 1.6 * Math.min(4, n) ** 0.6; rock.vx -= Math.cos(a) * k * 0.9; rock.vz += Math.sin(a) * k * 0.9; startled = 1; },
    /** The bear trap on his left foot. */
    grip(out) { group.updateMatrix(); rig.updateMatrix(); feet[0].updateMatrix(); out.multiplyMatrices(group.matrix, rig.matrix).multiply(feet[0].matrix).multiply(TRAPPED); return character.item > 0; },
    form: 1,
    dispose() {
      skin.dispose(); quad.dispose(); fused?.geometry.dispose();
      for (const item of [skinned, trailGeo, trailMat, glowGeo, glowMat, warnMat]) item.dispose();
      release(partsKey, set => { for (const key in set) set[key].dispose(); });
    },
  });
  Object.defineProperties(character, { item: { get: () => (w.trap > 0.3 && rig.visible ? ITEM.BEARTRAP : 0) }, clanks: { get: () => clanks } });
  return character;
}

// what kids.js shares with him
export { createHeading, createBlink, finishCharacter };
