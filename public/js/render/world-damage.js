// Destruction, shader side. Every static vertex carries a tag; a tiny texture says for each tag whether its piece is
// intact, cracked or broken, and vertices of broken pieces collapse to nothing. So a wall vanishes from the merged
// meshes (and from the shadow map) without touching any geometry.
import * as THREE from '../../vendor/three.module.min.js';
import { DAMAGE, GRID } from '../shared/constants.js';
import { getBreakables } from '../shared/breakables.js';
import { LAYER } from './world-textures.js';

const WIDTH = 64;

/**
 * Tag 0 = unbreakable, tag i + 1 = piece i, higher tags = "gone as soon as any of these pieces is" (a curtain rail
 * hangs on several wall pieces). tags.use(tag) sets the tag for everything pushed into the registered builders.
 */
export function createDamage(level) {
  const pieces = getBreakables(level), at = new Int16Array(GRID * GRID).fill(-1), roofAt = new Int16Array(GRID * GRID).fill(-1);
  const prop = new Int16Array(level.props.length).fill(-1), door = new Int16Array(level.doors.length).fill(-1), groups = [], memo = new Map(), builders = [];
  for (const p of pieces) {
    if (p.kind === 'prop') prop[p.prop] = p.id;
    else for (const c of p.cells) (p.kind === 'roof' ? roofAt : at)[c] = p.id;
    if (p.kind === 'door') door[p.door] = p.id;
  }
  const state = new Uint8Array(pieces.length);
  let data = null, texture = null;
  const uniforms = { uDamage: { value: null } }, isBroken = id => id >= 0 && state[id] === DAMAGE.BROKEN;
  const write = () => {
    pieces.forEach((p, i) => { data[i + 1] = state[i] * 127; });
    groups.forEach((g, i) => { data[pieces.length + 1 + i] = g.some(isBroken) ? 254 : 0; });
    texture.needsUpdate = true;
  };
  return {
    pieces, at, roofAt, prop, door, uniforms, isBroken,
    /** Is the wall, window, doorway or hedge on this cell gone? */
    gone: cell => isBroken(at[cell]),
    roofGone: cell => isBroken(roofAt[cell]),
    track(...geos) { builders.push(...geos); },
    use(tag) { for (const b of builders) b.tag = tag; },
    tag: piece => (piece < 0 ? 0 : piece + 1),
    any(ids) {
      const list = [...new Set(ids.filter(i => i >= 0))].sort((a, b) => a - b), key = list.join();
      if (list.length < 2) return (list[0] ?? -1) + 1;
      if (!memo.has(key)) memo.set(key, pieces.length + groups.push(list));
      return memo.get(key);
    },
    tagBroken: tag => (tag > pieces.length ? groups[tag - pieces.length - 1].some(isBroken) : isBroken(tag - 1)),
    /** Call once all geometry is built (the group tags are complete then). */
    seal() {
      const h = Math.ceil((pieces.length + groups.length + 1) / WIDTH);
      data = new Uint8Array(WIDTH * h);
      texture = new THREE.DataTexture(data, WIDTH, h, THREE.RedFormat);
      uniforms.uDamage.value = texture; write();
    },
    /** Adopt a new damage array; returns { broken: [ids newly broken], cracked: [ids], healed: bool } or null. */
    apply(next) {
      const out = { broken: [], cracked: [], healed: false };
      for (let i = 0; i < state.length; i++) {
        const v = next[i] ?? 0;
        if (v === state[i]) continue;
        if (v < state[i]) out.healed = true; else (v === DAMAGE.BROKEN ? out.broken : out.cracked).push(i);
        state[i] = v;
      }
      if (!out.healed && !out.broken.length && !out.cracked.length) return null;
      write();
      return out;
    },
    dispose() { texture?.dispose(); },
  };
}

const HEAD = 'attribute float aTag;\nuniform sampler2D uDamage;\nvarying vec3 vCrack;\n';
const COLLAPSE = `
{
  int dT = int(aTag + 0.5);
  float dV = dT == 0 ? 0.0 : texelFetch(uDamage, ivec2(dT % ${WIDTH}, dT / ${WIDTH}), 0).r;
  vCrack = vec3((position.x + position.z) * 0.5, position.y * 0.5, dV);
  if (dV > 0.75) transformed = vec3(0.0, -60.0, 0.0);
}
#include <project_vertex>`;
const CRACKS = `
if (vCrack.z > 0.25) diffuseColor.rgb *= textureLod(uSurf, vec3(vCrack.xy, ${LAYER.CRACKS}.0), 0.0).rgb;
#include <color_fragment>`;

/** Make a built-in material respect damage tags. Apply before applyLightGrid. cracks: the material has uSurf. */
export function applyDamage(material, damage, { cracks = false } = {}) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey.call(material);
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, damage.uniforms);
    shader.vertexShader = HEAD + shader.vertexShader.replace('#include <project_vertex>', COLLAPSE);
    if (cracks) shader.fragmentShader = 'varying vec3 vCrack;\n' + shader.fragmentShader.replace('#include <color_fragment>', CRACKS);
  };
  material.customProgramCacheKey = () => `${key}|damage${cracks ? 1 : 0}`;
  return material;
}
