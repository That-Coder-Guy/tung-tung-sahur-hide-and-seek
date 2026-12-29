// The handful of materials of the static world. `time` is one shared uniform object driving wind, water and flicker.
import * as THREE from '../../vendor/three.module.min.js';
import { LAYER, LAYER_SIZE, createSurfaceTexture, createGlowTexture, createRippleTexture } from './world-textures.js';
import { applyLightGrid, MOON_DIR, NIGHT } from './lighting.js';
import { applyTags } from './world-tags.js';
import { leanMaterial, leanHead, TONE } from './lean.js';
import { applySag, SAG_GLSL } from './sag.js';

const PATH_SCALE = (LAYER_SIZE[LAYER.GRASS] / LAYER_SIZE[LAYER.PATH]).toFixed(1);
const WIND = `
#include <begin_vertex>
vSurf = aSurf.xyz;
#ifdef GROUND
  vBlend = aSurf.w;
#else
{
  vec3 wP = transformed;
  #ifdef USE_INSTANCING
    wP = (instanceMatrix * vec4(wP, 1.0)).xyz;
  #endif
  #ifdef GRASS
    transformed *= clamp((aFar - distance(instanceMatrix[3].xyz, cameraPosition)) * 0.4, 0.0, 1.0);      // tufts shrink away in the distance
  #endif
  float wK = uTime * 1.7 + wP.x * 0.9 + wP.z * 0.7, wA = aSurf.w * (0.7 + 0.5 * sin(uTime * 0.37 + wP.x * 0.12));
  transformed += wA * vec3(sin(wK) + 0.4 * sin(wK * 2.7 + wP.y), 0.25 * sin(wK * 1.6), cos(wK * 0.8 + 1.0));
}
#endif`;
const SAMPLE = `
#ifdef GROUND
  vec3 gGrass = texture(uSurf, vSurf).rgb, gPath = texture(uSurf, vec3(vSurf.xy * ${PATH_SCALE}, ${LAYER.PATH}.0)).rgb;
  // stones win over grass first, so blades creep in between them along the edges of the path
  float gMix = smoothstep(0.42, 0.62, vBlend + (gPath.r - 0.35) * 0.55 * step(0.001, vBlend));
  diffuseColor.rgb = diffuse * mix(vColor * gGrass, vec3(0.62, 0.53, 0.43) * gPath, gMix);
#else
  diffuseColor.rgb *= texture(uSurf, vSurf).rgb;
#endif`;

/** variant: '' | 'GROUND' (grass/path blend) | 'LEAFY' (thin things, same light on both sides) | 'GRASS' (tufts). grid null = above the light grid. */
function surface(texture, time, tags, grid, variant = '', tagged = true) {
  const thin = variant === 'LEAFY' || variant === 'GRASS', m = new THREE.MeshLambertMaterial({ vertexColors: true, side: thin ? THREE.DoubleSide : THREE.FrontSide });
  if (variant) m.defines = { [variant]: '' };
  m.onBeforeCompile = shader => {
    shader.uniforms.uSurf = { value: texture }; shader.uniforms.uTime = time;
    shader.vertexShader = 'attribute vec4 aSurf;\nvarying vec3 vSurf;\nuniform float uTime;\n#ifdef GROUND\nvarying float vBlend;\n#endif\n#ifdef GRASS\nattribute float aFar;\n#endif\n'
      + shader.vertexShader.replace('#include <begin_vertex>', WIND);
    shader.fragmentShader = 'uniform sampler2DArray uSurf;\nvarying vec3 vSurf;\n#ifdef GROUND\nvarying float vBlend;\n#endif\n'
      + shader.fragmentShader.replace('#include <map_fragment>', SAMPLE)
        .replace('#include <color_fragment>', variant === 'GROUND' ? '' : '#include <color_fragment>')
        .replace('#include <normal_fragment_begin>', thin ? 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;' : '#include <normal_fragment_begin>');
  };
  m.customProgramCacheKey = () => `surface${variant}`;
  if (tagged) applyTags(m, tags);
  return applyLightGrid(m, grid, { tagged });
}

/**
 * surface and leafy are for meshes, their moving twins for instanced meshes with a colour each: a material that is used
 * for both makes three.js look its shader up again every time the kind changes.
 */
export function createMaterials(quality, grid, time, tags, sag = null) {
  const low = quality === 'low', texture = createSurfaceTexture(low ? 128 : 256, low ? 2 : 4), glowMap = createGlowTexture(), bend = (m, lit) => applySag(m, sag, lit);
  const mats = low ? leanSet(texture, time, tags, grid, sag) : {
    surface: bend(surface(texture, time, tags, grid)), moving: bend(surface(texture, time, tags, grid, '', false)),
    leafy: bend(surface(texture, time, tags, grid, 'LEAFY')), leaves: bend(surface(texture, time, tags, grid, 'LEAFY', false)),
    ground: surface(texture, time, tags, grid, 'GROUND'), grass: surface(texture, time, tags, grid, 'GRASS', false),
    roof: bend(surface(texture, time, tags, null)),
    glow: bend(applyTags(new THREE.MeshBasicMaterial({ vertexColors: true }), tags), false),
    depth: bend(applyTags(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), tags), false),      // shadow pass of the static meshes
    glass: bend(applyTags(new THREE.MeshPhongMaterial({ color: '#7fa6d8', vertexColors: true, specular: '#dfe9ff', shininess: 90, transparent: true, opacity: 0.3, depthWrite: false }), tags), false),
  };
  mats.cracks = Object.assign(low ? leanCracks(texture, time, tags, grid, sag) : bend(surface(texture, time, tags, grid)), CRACKS);
  const ripples = low ? createRippleTexture() : null;
  Object.assign(mats, { water: low ? leanWater(time, grid, ripples) : water(time, grid), halo: halo(time, glowMap, tags, low, sag) });
  return { ...mats, dispose() { for (const m of Object.values(mats)) m.dispose(); texture.dispose(); glowMap.dispose(); ripples?.dispose(); } };
}

/** Cracks lie a few millimetres before a ceiling that is not flat any more: they win over it by the depth buffer. */
const CRACKS = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -600 };
const leanCracks = (texture, time, tags, grid, sag) => leanMaterial(new THREE.MeshBasicMaterial({ vertexColors: true }), grid, { SURF: '', ...(sag && { SAG: '' }) }, { uSurf: { value: texture }, uTime: time, ...tags.uniforms, ...sag?.uniforms });

/** The same set for phones, see lean.js. */
function leanSet(texture, time, tags, grid, sag) {
  const uniforms = { uSurf: { value: texture }, uTime: time, ...tags.uniforms, ...sag?.uniforms }, bends = d => sag && !('GRASS' in d || 'GROUND' in d) && { SAG: '' };
  const make = (own, opt, defines = { ...own, ...bends(own) }) => leanMaterial(new THREE.MeshBasicMaterial({ vertexColors: true, ...opt }), 'OPEN' in defines || 'PLAIN' in defines ? null : grid, { SURF: '', ...defines }, uniforms);
  const thin = { side: THREE.DoubleSide };
  return {
    surface: make({}), moving: make({}), leafy: make({}, thin), leaves: make({}, thin), ground: make({ GROUND: '', PATH: `${LAYER.PATH}.0`, PATH_SCALE }), grass: make({ GRASS: '' }, thin),
    roof: make({ OPEN: '' }), glow: make({ PLAIN: '' }),
    glass: make({ PLAIN: '' }, { color: '#4d74b4', transparent: true, opacity: 0.3, depthWrite: false }),
  };
}

function water(time, grid) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...grid.uniforms, uTime: time, uMoon: { value: MOON_DIR }, uSky: { value: new THREE.Color(NIGHT.fog) } },
    vertexShader: `varying vec3 vP;
#include <fog_pars_vertex>
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `varying vec3 vP; uniform float uTime; uniform vec3 uMoon, uSky; uniform mediump sampler2DArray uLgRadiance;
#include <common>
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
float h(vec2 p) { return noise(p * 1.7 + uTime * vec2(0.22, 0.13)) + 0.5 * noise(p * 4.1 - uTime * vec2(0.3, 0.24)) + 0.22 * noise(p * 9.0 + uTime * vec2(-0.5, 0.6)); }
void main() {
  float c = h(vP.xz), e = 0.06;
  vec3 n = normalize(vec3(c - h(vP.xz + vec2(e, 0.0)), 0.85, c - h(vP.xz + vec2(0.0, e))));
  vec3 v = normalize(cameraPosition - vP), r = reflect(-v, n);
  float f = 0.06 + 0.94 * pow(1.0 - max(dot(v, n), 0.0), 4.0), m = max(dot(r, uMoon), 0.0);
  vec3 lamp = texture(uLgRadiance, vec3(vP.xz / 40.0, 0.0)).rgb;
  vec3 col = vec3(0.012, 0.05, 0.075) + lamp * vec3(0.02, 0.035, 0.04) + f * (uSky * 2.4 + lamp * 0.12) + vec3(0.8, 0.88, 1.0) * (pow(m, 260.0) * 3.0 + pow(m, 24.0) * 0.12);
  gl_FragColor = vec4(col, 0.66 + 0.3 * f);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
  });
}

/** The same water with its waves read from a tiling map of slopes instead of nine octaves of noise. */
function leanWater(time, grid, ripples) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { ...grid.uniforms, uTime: time, uRipples: { value: ripples } },
    vertexShader: `varying vec4 vWaves; varying vec3 vEye; varying vec2 vGrid; varying float vFog; uniform float uTime;
${leanHead()}
void main() { vec4 w = modelMatrix * vec4(position, 1.0), eye = viewMatrix * w; gl_Position = projectionMatrix * eye;
  vWaves = vec4(w.xz * 0.24 + uTime * vec2(0.03, 0.019), w.zx * 0.62 - uTime * vec2(0.045, 0.036)); vEye = cameraPosition - w.xyz; vGrid = w.xz / 40.0; vFog = -eye.z * FOG_K; }`,
    fragmentShader: `precision mediump float;
varying highp vec4 vWaves; varying highp vec2 vGrid; varying vec3 vEye; varying float vFog; uniform mediump sampler2D uRipples; uniform mediump sampler2DArray uLgRadiance;
${leanHead()}
void main() {
  vec2 slope = texture2D(uRipples, vWaves.xy).rg + texture2D(uRipples, vWaves.zw).rg - 1.0;
  vec3 n = normalize(vec3(slope.x * 0.42, 0.85, slope.y * 0.42)), v = normalize(vEye);
  float f = 1.0 - max(dot(v, n), 0.0), m = max(dot(reflect(-v, n), TO_MOON), 0.0); f *= f; f = 0.06 + 0.94 * f * f;
  vec3 lamp = texture(uLgRadiance, vec3(vGrid, 0.0)).rgb, c = vec3(0.012, 0.05, 0.075) + lamp * vec3(0.02, 0.035, 0.04) + f * (SKY_GLOW + lamp * 0.12) + vec3(0.8, 0.88, 1.0) * (pow(m, 200.0) * 3.0 + pow(m, 24.0) * 0.12);
  gl_FragColor = vec4(mix(FOG, tone(c), exp2(-vFog * vFog)), 0.66 + 0.3 * f);
}`,
  });
}

/**
 * Camera-facing glows; aWander = (roaming radius of a firefly or 0, damage tag). They must not hide what stands behind a lamp:
 * they are screened onto the picture, so several of them never add up to white, and close to the camera they shrink and dim.
 */
function halo(time, map, tags, low, sag) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { uTime: time, uMap: { value: map }, ...tags.uniforms, ...sag?.uniforms },
    vertexShader: `${sag ? SAG_GLSL : ''}attribute vec4 aAt; attribute vec3 aColor; attribute vec2 aWander; uniform sampler2D uDamage; uniform float uTime; varying vec2 vUv; varying vec3 vC;
void main() {
  float s = aAt.x * 7.1 + aAt.z * 3.3, t = uTime * 0.4 + s;
  vec3 p = aAt.xyz + aWander.x * vec3(sin(t) + 0.5 * sin(t * 2.3), 0.35 * sin(t * 1.7), cos(t * 0.8) + 0.5 * sin(t * 1.9));
  float k = aWander.x > 0.0 ? pow(max(0.0, sin(uTime * 1.3 + s * 5.0)), 2.0) : 0.93 + 0.07 * sin(uTime * 7.0 + s) * sin(uTime * 4.3 + s * 2.0);
  ${sag ? 'vec4 by = sagAt(p); p += by.xyz; k *= by.w;' : ''}
  vec4 mv = viewMatrix * vec4(p, 1.0); float near = clamp(-mv.z / (aAt.w * 2.5), 0.4, 1.0);
  vC = aColor * (k * sqrt(near)); vUv = position.xy + 0.5;
  mv.xy += position.xy * aAt.w * near; mv.z += min(0.3, aAt.w * 0.5);
  gl_Position = projectionMatrix * mv;
  int d = int(aWander.y + 0.5) & 4095; if (d > 0 && texelFetch(uDamage, ivec2(d % 64, d / 64), 0).r > 0.75) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
    fragmentShader: low ? `precision mediump float;\nuniform mediump sampler2D uMap; varying vec2 vUv; varying vec3 vC;\n${TONE}\nvoid main() { gl_FragColor = vec4(tone(vC * texture2D(uMap, vUv).r), 1.0); }` : `uniform sampler2D uMap; varying vec2 vUv; varying vec3 vC;
void main() { gl_FragColor = vec4(vC * texture2D(uMap, vUv).r, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}
export function buildHalos(list, material) {
  const g = new THREE.InstancedBufferGeometry(), n = list.length;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(h => [h.x, h.y, h.z, h.size])), 4));
  g.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(h => h.color)), 3));
  g.setAttribute('aWander', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(h => [h.wander ?? 0, h.tag ?? 0])), 2));
  g.instanceCount = n;
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false; mesh.renderOrder = 5;
  return mesh;
}
