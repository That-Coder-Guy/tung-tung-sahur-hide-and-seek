// The soft light round the feet of a hiding place: it comes up when the player is near and tells him that this wardrobe is one to hide in.
// One instanced mesh and one draw call for the whole level: a frame on the floor and a faint veil that rises from it. It knows nothing about who
// sits inside, and it is the same for everybody.
import * as THREE from '../../vendor/three.module.min.js';

export const GLOW_NEAR = 2.6, GLOW_FAR = 5.2;      // metres: full strength, gone
const OUT = 0.34, RISE = 0.42;                    // how far the light reaches over the floor and up the sides

const VERT = `
attribute vec4 aFoot; attribute vec3 aSize; uniform vec3 uLook; uniform float uTime;
varying vec3 vP; varying vec4 vBox;                // vP: metres from the middle, share of the way up; vBox: half width, half depth, strength
void main() {
  vec2 half_ = aSize.xy * 0.5, c = position.xz * (half_ + (position.y > -0.5 ? 0.03 : ${OUT.toFixed(2)}));
  float s = sin(aFoot.w), k = cos(aFoot.w), up = max(position.y, 0.0);
  float d = distance(uLook.xz, aFoot.xz), near = (1.0 - smoothstep(${GLOW_NEAR.toFixed(1)}, ${GLOW_FAR.toFixed(1)}, d)) * smoothstep(0.15, 0.5, d) * aSize.z * step(abs(uLook.y - aFoot.y), 2.2);
  vP = vec3(c, position.y); vBox = vec4(half_, near * (0.82 + 0.18 * sin(uTime * 2.1 + aFoot.x)), 0.0);
  vec4 eye = viewMatrix * vec4(aFoot.x + k * c.x + s * c.y, aFoot.y + 0.035 + up * ${RISE.toFixed(2)}, aFoot.z - s * c.x + k * c.y, 1.0);
  gl_Position = near > 0.001 ? projectionMatrix * eye : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FRAG = `
precision mediump float;
varying vec3 vP; varying vec4 vBox;
void main() {
  vec2 q = abs(vP.xy) - vBox.xy + 0.16; float r = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.16, a;        // rounded corners
  if (vP.z < -0.5) { float t = clamp(1.0 - r / ${OUT.toFixed(2)}, 0.0, 1.0); a = t * t * 0.5 * smoothstep(-0.12, 0.02, r) + 0.42 * smoothstep(0.024, 0.0, abs(r - 0.03)); }
  else { float t = 1.0 - vP.z; a = t * t * 0.3; }
  float k = a * vBox.z; gl_FragColor = vec4(vec3(1.0, 0.72, 0.26) * k, k);         // covers a little of what is below, or nobody would see it on white tiles
}`;

/** Unit frame: a square on the floor (y = -1) and four upright walls (y = 0 to 1), corners at +-1. */
function frame() {
  const at = [-1, -1, -1, -1, -1, 1, 1, -1, 1, 1, -1, -1], index = [0, 1, 2, 0, 2, 3], c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) { const [a, b] = [c[i], c[(i + 1) % 4]], n = at.length / 3; at.push(a[0], 0, a[1], b[0], 0, b[1], b[0], 1, b[1], a[0], 1, a[1]); index.push(n, n + 1, n + 2, n, n + 2, n + 3); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); return g;
}

/** list: [{ x, y, z, ry (radians), w, d }], one for every hiding place; time = the shared clock uniform. */
export function createSpotGlow(list, time) {
  const g = frame(), look = new THREE.Vector3(-99, 0, -99), size = new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(s => [s.w, s.d, 1])), 3);
  g.setAttribute('aFoot', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(s => [s.x, s.y ?? 0, s.z, s.ry])), 4)); g.setAttribute('aSize', size); g.instanceCount = list.length;
  const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, uniforms: { uLook: { value: look }, uTime: time }, vertexShader: VERT, fragmentShader: FRAG,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const mesh = new THREE.Mesh(g, material); mesh.name = 'spots'; mesh.frustumCulled = false; mesh.renderOrder = 4;
  return {
    mesh,
    /** Where the player is: { x, z }, and y if it is known. */
    look(p) { look.set(p.x, p.y ?? 0, p.z); },
    /** Switches the light of place i off (smashed, out of sight) or on again. */
    show(i, on) { size.array[i * 3 + 2] = on ? 1 : 0; size.needsUpdate = true; },
    dispose() { g.dispose(); material.dispose(); },
  };
}
