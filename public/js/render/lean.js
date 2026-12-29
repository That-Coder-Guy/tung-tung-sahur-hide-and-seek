// The look for phones (quality 'low'). It replaces both shaders of a built-in lit material by short ones: the moon and the
// sky light are worked out per vertex, the fragment only needs the surface texture and two lookups in the light grid, and
// everything that can be is calculated in 16 bits. Tone mapping and fog are part of it, fitted to three's ACES + sRGB.
import * as THREE from '../../vendor/three.module.min.js';
import { STOREY_H, WORLD } from '../shared/constants.js';
import { MOON_DIR, NIGHT, OFFSET } from './lighting.js';
import { ROCKED } from './world-tags.js';
import { SAG_GLSL } from './sag.js';

const vec3 = (c, k = 1) => `vec3(${[c.r, c.g, c.b].map(v => (v * k).toFixed(5)).join()})`;
const linear = hex => new THREE.Color(hex);
/** Light as three would add it up, already divided by pi: ambient = AMB0 + AMB1 * normal.y. */
const constants = () => {
  const k = NIGHT.hemi / Math.PI / 2, sky = linear(NIGHT.hemiSky), ground = linear(NIGHT.hemiGround), fog = linear(NIGHT.fog).convertLinearToSRGB();
  return `
#define AMB0 ${vec3(sky.clone().add(ground), k)}
#define AMB1 ${vec3(sky.sub(ground), k)}
#define MOONLIGHT ${vec3(linear(NIGHT.moon), NIGHT.moonPower / Math.PI)}
#define TO_MOON vec3(${MOON_DIR.toArray().map(v => v.toFixed(5)).join()})
#define FOG ${vec3(fog)}
#define SKY_GLOW ${vec3(linear(NIGHT.fog), 2.4)}
#define FOG_K ${(NIGHT.fogDensity * Math.sqrt(Math.LOG2E)).toFixed(6)}`;
};
/** Linear light -> what goes to the screen. Mean error against ACES at the same exposure: 2.3 of 255. */
export const TONE = `
vec3 tone(vec3 c) {
  c = sqrt(vec3(dot(c, vec3(0.8444, 0.1315, 0.0241)), dot(c, vec3(0.0388, 0.9539, 0.0073)), dot(c, vec3(0.0235, 0.0919, 0.8846))));
  return c * (5.2027 * c - 0.1655) / (c * (5.3907 * c - 0.8893) + 1.0) - 0.0034;
}`;
const LIGHT = `
float layerAt(float y) { float h = max(y, 0.0) / STOREY; return min(floor(h) + smoothstep(0.85, 1.0, fract(h)), LAYERS - 1.0); }
/** n is scaled by (0.95, 0.52, 0.95): lamps reach round corners, the more so from above and below. */
vec3 light(vec4 rad, vec4 shape, vec3 n, vec3 lit) {
  float shade = mix(shape.a, 1.0, clamp(lit.y, 0.0, 1.0)), wrap = max(0.12, 0.86 + dot(n, shape.rgb * 2.0 - 1.0)) * lit.z;
  return ((AMB0 + AMB1 * 1.9139 * n.y) * mix(${NIGHT.indoors.toFixed(3)}, 1.0, rad.a) + rad.rgb * (wrap * 0.31831)) * shade + MOONLIGHT * (lit.x * clamp(rad.a * 3.3333 - 1.5, 0.0, 1.0) * (0.6 + 0.4 * shade));
}`;

/** Studio reflections for glossy things: a window high up on the left, a small light on the right, and a rim in the colours of the sky. v = normal in view space. */
export const SHINE = `
vec3 shine(vec3 v) {
  float rim = 1.0 - clamp(v.z, 0.0, 1.0);
#ifdef FORMS
  rim *= 0.62;                                    // flat sides of things seen along their length would be pink and teal all over
#endif
  return vec3(0.9 * smoothstep(0.962, 0.982, dot(v, vec3(-0.43, 0.6, 0.675))) + 0.12 * smoothstep(0.5, 1.0, dot(v, vec3(-0.43, 0.6, 0.675))) + 0.28 * smoothstep(0.975, 0.988, dot(v, vec3(0.56, 0.12, 0.82))))
    + mix(vec3(0.25, 0.95, 1.0), vec3(1.0, 0.35, 0.85), smoothstep(-0.5, 0.5, v.x)) * (rim * rim * rim * 0.75);
}`;
// The light grid has one layer per storey. What stands still knows its storey (aTag / 4096), what moves finds it by its height and changes over within
// the top 45 cm of a storey, on the last treads.
// SURF = made with Geo (texture array, wind, tags of what is gone); otherwise a character or a thing. OPEN = above the light grid, moon and sky only.
// RIM = a warm line of light along one edge (a character with a map). GLOSS = shine() on top, as much as the attribute aGloss says.
// FORMS = an instance has a form (iForm) that moves some of its vertices, see arms-models.js; with it a gloss of 2 is a lamp that shines as much as the form says.
// SAG = bends with the floors of the house (sag.js).
// PLAIN = colour as it is. GRASS and PLAIN are finished per vertex. BONES = one mesh of rigid parts, each with its own matrix.
/** Moves the vertex p and its normal n of a thing with FORMS: aMove = way, turn about x; 100 + k = only there in form k. */
export const FORMS = (p, n) => `
  if (aMove.w > 50.0) ${p} *= step(abs(aMove.w - 100.0 - iForm), 0.5);
  else { float formC = cos(aMove.w * iForm), formS = sin(aMove.w * iForm); ${p}.yz = vec2(${p}.y * formC - ${p}.z * formS, ${p}.y * formS + ${p}.z * formC) + aMove.yz * iForm; ${p}.x += aMove.x * iForm; ${n ? `${n}.yz = vec2(${n}.y * formC - ${n}.z * formS, ${n}.y * formS + ${n}.z * formC);` : ''} }`;
export const FORMS_HEAD = 'attribute vec4 aMove; attribute float iForm;';
const VERT = `
varying float vFog;
#ifndef FLAT_COLOR
  varying vec3 vN, vLit, vGrid;
  #if defined(SURF) || defined(USE_MAP)
    varying vec3 vSurf;
  #endif
#endif
varying vec3 vTint;
#ifdef GLOSS
  attribute float aGloss; varying vec4 vGloss;
#endif
#ifdef SURF
  attribute vec4 aSurf; attribute float aTag;
  uniform float uTime; uniform highp sampler2D uDamage;
  ${ROCKED}
#endif
#ifdef GRASS
  attribute float aFar;
#endif
#ifdef BONES
  attribute float aBone; uniform mat4 uBones[BONES];
#endif
#ifdef FORMS
  ${FORMS_HEAD}
#endif
#ifdef PLAIN
  uniform vec3 diffuse;
#elif defined(FLAT_COLOR)
  uniform mediump sampler2DArray uLgRadiance, uLgShape; uniform float uLgPower;
#endif
#ifdef SAG
${SAG_GLSL}
#endif
void main() {
  vec3 p = position, n = normal;
  vTint = vec3(1.0);
#ifdef USE_COLOR
  vTint = color;
#endif
#ifdef USE_INSTANCING_COLOR
  vTint *= instanceColor;
#endif
#ifdef GRASS
  p *= clamp((aFar - distance(instanceMatrix[3].xyz, cameraPosition)) * 0.4, 0.0, 1.0);
#endif
#ifdef BONES
  mat4 bone = uBones[int(aBone + 0.5)];
  p = (bone * vec4(p, 1.0)).xyz; n = mat3(bone) * (n / vec3(dot(bone[0].xyz, bone[0].xyz), dot(bone[1].xyz, bone[1].xyz), dot(bone[2].xyz, bone[2].xyz)));
#endif
#ifdef FORMS
  ${FORMS('p', 'n')}
#endif
#ifdef USE_INSTANCING
  p = (instanceMatrix * vec4(p, 1.0)).xyz; n = mat3(instanceMatrix) * (n / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)));
#endif
#ifdef SURF
  vec3 surf = aSurf.xyz;
  #ifndef GROUND
  if (aSurf.w > 0.0) {
    float k = uTime * 1.7 + p.x * 0.9 + p.z * 0.7;
    p += aSurf.w * vec3(1.2 * sin(k + p.y), 0.25 * sin(k * 1.6), cos(k * 0.8 + 1.0));
  }
  #endif
  #ifndef USE_INSTANCING
    int tag = int(aTag + 0.5) & 4095;
    if (tag > 0) { float r = texelFetch(uDamage, ivec2(tag % 64, tag / 64), 0).r; if (r > 0.75) p = vec3(0.0, -60.0, 0.0); else if (r > 0.0) p = rocked(p, r, aTag); }
  #endif
#else
  p = (modelMatrix * vec4(p, 1.0)).xyz; n = mat3(modelMatrix) * n;
#endif
#ifdef SAG
  vec4 by = sagAt(p); vec4 eye = viewMatrix * vec4(p + by.xyz, 1.0); n += vec3(sagTilt.x, 0.0, sagTilt.y) * n.y;      // lit as if it still stood where it was built
#else
  vec4 eye = viewMatrix * vec4(p, 1.0);
#endif
  gl_Position = projectionMatrix * eye;
  n = normalize(n);
#ifdef GLOSS
  vGloss = vec4(mat3(viewMatrix) * n, aGloss);
  #ifdef FORMS
    if (aGloss > 1.5) vGloss.w = 1.0 + iForm;
  #endif
#endif
#if defined(SURF) && !defined(USE_INSTANCING)
  float layer = min(floor((aTag + 0.5) / 4096.0), LAYERS - 1.0), up = p.y - layer * STOREY;
#else
  float layer = layerAt(p.y), up = p.y - floor(layer + 0.5) * STOREY;
#endif
  vec3 lit = vec3(max(dot(n, TO_MOON), 0.0), up * 0.9, 1.0), grid = vec3((p.xz + n.xz * ${OFFSET.toFixed(2)}) * ${(1 / WORLD).toFixed(5)}, layer);
  #ifdef SAG
    lit.z = by.w;
  #endif
  #ifdef GROUND
    lit.y = aSurf.w;                                                               // share of the path; it lies at height 0
  #endif
  n *= vec3(0.95, 0.5225, 0.95);
  vFog = -eye.z * FOG_K;
#ifdef FLAT_COLOR
  #ifdef PLAIN
    vTint *= diffuse;
  #else
    vTint *= light(textureLod(uLgRadiance, vec3(grid.xy, floor(layer + 0.5)), 0.0), textureLod(uLgShape, vec3(grid.xy, floor(layer + 0.5)), 0.0), n, lit);
  #endif
  vTint = tone(vTint);
#else
  vN = n; vLit = lit; vGrid = grid;
  #ifdef OPEN
    vTint *= AMB0 + AMB1 * 1.9139 * n.y + MOONLIGHT * lit.x;
  #endif
  #ifdef SURF
    vSurf = surf;
  #elif defined(USE_MAP)
    vSurf = vec3(uv, 0.0);
    #ifdef RIM
      vec3 edge = (viewMatrix * vec4(normalize(n / vec3(0.95, 0.5225, 0.95)), 0.0)).xyz, look = normalize(-eye.xyz);
      vSurf.z = 0.62 * pow(1.0 - clamp(dot(edge, look), 0.0, 0.999), 4.2) * smoothstep(0.0, 0.8, -edge.x) * smoothstep(-0.7, -0.15, edge.y);
    #endif
  #endif
#endif
}`;
const FRAG = `
varying float vFog; varying vec3 vTint;
uniform float opacity;
#ifdef GLOSS
  varying vec4 vGloss;
#endif
#ifndef FLAT_COLOR
  uniform vec3 diffuse, emissive;
  uniform mediump sampler2DArray uLgRadiance, uLgShape; uniform float uLgPower;
  varying vec3 vN, vLit;
  varying highp vec3 vGrid;
  #ifdef SURF
    varying highp vec3 vSurf; uniform mediump sampler2DArray uSurf;
  #elif defined(USE_MAP)
    varying highp vec3 vSurf; uniform mediump sampler2D map;
  #endif
#endif
void main() {
  vec3 c = vTint;
#ifndef FLAT_COLOR
  #ifdef SURF
    c *= texture(uSurf, vSurf).rgb;
    #ifdef GROUND
      // stones win over grass first, so blades creep in between them along the edges of the path
      vec3 path = texture(uSurf, vec3(vSurf.xy * PATH_SCALE, PATH)).rgb;
      c = mix(c, vec3(0.62, 0.53, 0.43) * path, smoothstep(0.42, 0.62, vLit.y + (path.r - 0.35) * 0.55));
    #endif
  #endif
  #ifndef OPEN
    vec3 lit = vLit;
    #ifdef GROUND
      lit.y = 0.0;
    #endif
    vec4 rad = texture(uLgRadiance, vec3(vGrid.xy, floor(vGrid.z + 0.001))), shp = texture(uLgShape, vec3(vGrid.xy, floor(vGrid.z + 0.001)));
    #if !defined(SURF) || defined(USE_INSTANCING)
      float between = fract(vGrid.z + 0.001);
      if (between > 0.01) { vec3 top = vec3(vGrid.xy, ceil(vGrid.z)); rad = mix(rad, texture(uLgRadiance, top), between); shp = mix(shp, texture(uLgShape, top), between); }
    #endif
    rad.rgb *= uLgPower;
    vec3 sum = light(rad, shp, vN, lit);
    #ifdef SURF
      c *= sum;
    #else
      c = c * diffuse * sum + emissive;
      #ifdef GLOSS
        c += shine(normalize(vGloss.xyz)) * (min(vGloss.w, 1.0) * min(1.0, 0.85 / max(sum.g, 0.01))) * sum;
        #ifdef FORMS
          c += vTint * max(0.0, vGloss.w - 1.0) * 3.0;
        #endif
      #endif
      #ifdef USE_MAP
        c *= texture(map, vSurf.xy).rgb;
        #ifdef RIM
          c += vec3(1.0, 0.8, 0.52) * vSurf.z;
        #endif
      #endif
    #endif
  #endif
  c = tone(c);
#endif
  gl_FragColor = vec4(mix(FOG, c, exp2(-vFog * vFog)), opacity);
}`;

let head = null;
/** What every lean shader may use: AMB0, AMB1, MOONLIGHT, TO_MOON, FOG, FOG_K, SKY_GLOW, STOREY, LAYERS (of the light grid), layerAt(y), tone() and light(). */
export const leanHead = (layers = 1) => `#define LAYERS ${layers}.0\n#define STOREY ${STOREY_H.toFixed(1)}\n${head ??= `${constants()}\n${TONE}\n${LIGHT}\n${SHINE}\n`}`;
/**
 * Gives a built-in material the lean shaders; lightGrid.lean() is this function, so applyLightGrid does it by itself.
 * defines: any of SURF, GRASS, GROUND, OPEN, PLAIN, BONES, RIM (see above); uniforms: { uSurf, uTime, uDamage, uBones } as far as they are used.
 */
export function leanMaterial(material, lightGrid, defines = {}, uniforms = {}) {
  const flat = 'GRASS' in defines || 'PLAIN' in defines, all = { ...defines, ...(flat && { FLAT_COLOR: '' }) };
  const text = `${Object.entries(all).map(([k, v]) => `#define ${k} ${v}\n`).join('')}${leanHead(lightGrid?.layers)}`;
  material.toneMapped = false;                    // done here
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, lightGrid?.uniforms, uniforms);
    shader.vertexShader = text + VERT; shader.fragmentShader = `precision mediump float;\nprecision mediump sampler2DArray;\n${text}${FRAG}`;
  };
  material.customProgramCacheKey = () => `lean ${Object.keys(all)}|${lightGrid?.layers ?? 0}`;
  return material;
}
