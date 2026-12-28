// Googly eyes for every hiding place of a level: one instanced mesh, one draw call, the same small shader for desktop and phone.
// The pupils follow the player in front of this screen while he is near, and wander about when he is not; that is worked out in the
// vertex shader. They know nothing about who sits inside.
import * as THREE from '../../vendor/three.module.min.js';
import { WORLD } from '../shared/constants.js';
import { leanHead } from './lean.js';
import { rgb } from './world-geo.js';

const VERT = `
attribute vec4 aAt, aMood; attribute vec3 aTurn, aLid; attribute float aJolt;
uniform vec3 uLook; uniform float uTime; uniform highp sampler2D uLgRadiance, uLgShape;
varying vec2 vP, vGaze; varying vec4 vSkin; varying vec3 vLight, vMood; varying float vFog;
float rand(float n) { return fract(sin(n * 91.7) * 4375.5); }
void main() {
  mat3 part = mat3(instanceMatrix); vec3 foot = instanceMatrix[3].xyz;
  float ry = aTurn.y, wide = 1.0; vec3 at = aAt.xyz;
  if (aTurn.z > 0.0) {                                       // sits on something round and comes round to face him
    vec3 d = (uLook - foot) * part; float l = length(d.xz), q = l < 1.3 ? 0.0 : atan(-d.x, -d.z);
    float c = cos(q), s = sin(q); at = vec3(c * at.x + s * at.z, at.y, c * at.z - s * at.x); ry += q;
  }
  float cy = cos(ry), sy = sin(ry), cx = cos(aTurn.x), sx = sin(aTurn.x);
  mat3 turn = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy) * mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);      // columns
  vec3 centre = (instanceMatrix * vec4(at, 1.0)).xyz, p = (instanceMatrix * vec4(at + turn * position * aAt.w, 1.0)).xyz;
  mat3 world = part * turn; vec3 to = uLook - centre; float far = length(to); vec3 q = to * world;
  vec2 g = q.xy / (abs(q.z) + 0.35 * far + 0.2) * 1.25;
  float beat = uTime * 0.45 + aMood.x, n = floor(beat);       // bored: a new corner of the room every two seconds
  vec2 idle = mix(vec2(rand(n), rand(n + 7.0)), vec2(rand(n + 1.0), rand(n + 8.0)), smoothstep(0.86, 1.0, fract(beat))) * vec2(0.9, 0.5) - vec2(0.45, 0.3);
  g = mix(g, idle, smoothstep(7.0, 10.0, far));
  g += aJolt * 0.5 * vec2(sin(uTime * 41.0 + aMood.x), cos(uTime * 37.0 + aAt.x * 9.0));
  float most = 0.86 - aMood.w, l = length(g); vGaze = l > most ? g * (most / l) : g;
  float blink = fract(uTime * 0.19 + aMood.x * 0.37), shut = blink < 0.035 ? sin(blink / 0.035 * 3.14159) : 0.0;
  vMood = vec3(mix(aMood.y, -1.2, shut), aMood.z, aMood.w); vP = position.xy; vSkin = vec4(aLid, position.z);
  vec3 face = normalize(world * normal); vec2 grid = (centre.xz + world[2].xz * -0.4) / ${WORLD.toFixed(1)};
  vec3 lit = vec3(max(dot(face, TO_MOON), 0.0), centre.y * 0.9, 1.0);
  vLight = light(textureLod(uLgRadiance, grid, 0.0), textureLod(uLgShape, grid, 0.0), face * vec3(0.95, 0.52, 0.95), lit);
  vec4 eye = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * eye; vFog = -eye.z * FOG_K;
}`;
const FRAG = `
varying vec2 vP, vGaze; varying vec4 vSkin; varying vec3 vLight, vMood; varying float vFog;
void main() {
  float e = max(fwidth(vP.x) + fwidth(vP.y), 0.012), r = length(vP), white = 1.0 - smoothstep(0.86 - e, 0.86 + e, r);
  vec3 c = mix(vec3(0.012, 0.006, 0.03), vec3(1.0, 0.98, 0.95) * (0.78 + 0.22 * smoothstep(-0.9, 0.5, vP.y)), white);
  c = mix(c, vec3(0.012, 0.006, 0.03), 1.0 - smoothstep(vMood.z - e, vMood.z + e, length(vP - vGaze)));
  float lidY = vP.y + vMood.y * vP.x - vMood.x + 0.12 * r * r, lid = smoothstep(-e, e, lidY);
  c = mix(c, vSkin.rgb * mix(0.25, 1.0, smoothstep(0.0, 0.1, lidY)), lid * step(vSkin.a, 0.004));
  c = mix(c, vSkin.rgb * 0.8, step(0.004, vSkin.a));
  c = c * (vLight + 0.2);                                     // they are seen in the dark, a little
  c += (1.0 - lid) * 0.9 * step(vSkin.a, 0.004) * (1.0 - smoothstep(0.13 - e, 0.13 + e, length(vP - vec2(-0.3, 0.38)))) + (1.0 - lid) * 0.35 * (1.0 - smoothstep(0.07 - e, 0.07 + e, length(vP - vec2(0.32, -0.3))));
  gl_FragColor = vec4(mix(FOG, tone(c), exp2(-vFog * vFog)), 1.0);
}`;

/** Bulging disc of radius 1 that looks along -Z, with a rim that reaches back into whatever it sits on. */
function dome(simple) {
  const n = simple ? 11 : 16, rows = simple ? [[0.6, -0.34], [1, 0]] : [[0.6, -0.36], [1, 0], [1, 0.35]], at = [0, 0, -0.46], index = [];
  for (const [r, z] of rows) for (let i = 0; i < n; i++) at.push(Math.cos(i / n * 6.28319) * r, Math.sin(i / n * 6.28319) * r, z);
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n; index.push(0, 1 + k, 1 + i);
    for (let j = 0; j + 1 < rows.length; j++) { const a = 1 + j * n; index.push(a + i, a + k, a + n + i, a + k, a + n + k, a + n + i); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.computeVertexNormals();
  return g;
}

/**
 * list: [{ at: [x, y, z], r, up = 0, side = 0 (radians), orbit = false, lid = 0.9 (height of the upper lid, -1..1.2), tilt = 0 (+ = sad, - = cross),
 *          pupil = 0.4, skin = '#hex' (lid), phase }], places in the space of the part they sit on, whose matrix set() passes on.
 */
export function createEyes(list, { lightGrid, time, simple }) {
  const n = list.length, g = dome(simple), look = new THREE.Vector3(WORLD / 2, 1, WORLD / 2);
  const attribute = (name, size, value) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(value)), size));
  attribute('aAt', 4, e => [...e.at, e.r]); attribute('aTurn', 3, e => [e.up ?? 0, e.side ?? 0, e.orbit ? 1 : 0]);
  attribute('aMood', 4, e => [e.phase ?? 0, e.lid ?? 0.9, e.tilt ?? 0, e.pupil ?? 0.4]); attribute('aLid', 3, e => rgb(e.skin ?? '#8a4fe0'));
  attribute('aJolt', 1, () => [0]); g.attributes.aJolt.setUsage(THREE.DynamicDrawUsage);
  const material = new THREE.ShaderMaterial({ toneMapped: false, uniforms: { uLook: { value: look }, uTime: time, ...lightGrid.uniforms }, vertexShader: leanHead() + VERT, fragmentShader: leanHead() + FRAG });
  const mesh = new THREE.InstancedMesh(g, material, n); mesh.frustumCulled = false; mesh.name = 'eyes';
  const none = new THREE.Matrix4().makeScale(0, 0, 0);
  return {
    mesh,
    /** Where they look: { x, z }, and y if it is known. */
    look(p) { look.set(p.x, p.y ?? 0.95, p.z); },
    /** Matrix of the part eye i sits on (null = gone); jolt 0..1 rattles the pupil. */
    set(i, matrix, jolt = 0) { mesh.setMatrixAt(i, matrix ?? none); mesh.instanceMatrix.needsUpdate = true; g.attributes.aJolt.array[i] = jolt; g.attributes.aJolt.needsUpdate = true; },
    dispose() { g.dispose(); material.dispose(); mesh.dispose(); },
  };
}
