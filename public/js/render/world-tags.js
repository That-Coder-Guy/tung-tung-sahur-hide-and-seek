// What is still drawn from the static meshes. Every static vertex carries a tag (plus 4096 times its storey); a small texture says for each tag
// whether it is there, and vertices of what is gone collapse to nothing: no geometry is touched, and the shadow goes as well.
// Tag 0 never goes; id + 1 = a breakable piece (shared/fracture.js) or, after them, a post: gone from the moment wreck.js draws its remains;
// then one tag for every cell of the beams on top of the walls: gone when it has fallen (shared/structure.js);
// higher tags = things that hang on a piece at certain points (a picture on a wall, a lamp under a floor): gone when one of the points is.
import * as THREE from '../../vendor/three.module.min.js';
import { CELL, GRID, STOREY_H, WALL_H } from '../shared/constants.js';
import { getPieces } from '../shared/fracture.js';

export const TAGS = 4096;                         // aTag = tag + TAGS * storey
export const BY_HEIGHT = TAGS * 15;               // as the storey: light it by where it is (rubble, wounds: one mesh over several floors)
const ROCK_0 = 64, SWAY = 0.045;                  // 1..200 in the texture: the thing is there and leans over by (value - ROCK_0) / 60 * SWAY metres per metre of height
const WIDTH = 64, N = GRID, A = N * N;

export function createTags(level) {
  const pieces = getPieces(level), posts = pieces.posts, NP = pieces.length, K = level.storeys, groups = [], memo = new Map(), builders = [];
  const beams = [], FIRST = NP + posts.length;
  const at = new Int32Array(A * K).fill(-1), over = new Int32Array(A * (K + 1)).fill(-1), prop = new Int32Array(level.props.length).fill(-1), door = new Int32Array(level.doors.length).fill(-1), rail = new Int32Array(level.rails.length).fill(-1), windows = new Map();
  for (let i = 0; i < at.length; i++) at[i] = pieces.at[i];
  posts.forEach((o, i) => { at[o.cx + o.cz * N + o.storey * A] = NP + i; });
  const tiles = new Map();
  for (const p of pieces) {
    if (p.kind === 'slab') { tiles.set(`${p.bx >> 2},${p.bz >> 2},${p.storey}`, p.id); for (const c of p.cells) over[c + p.storey * A] = p.id; }
    if (p.kind === 'hedge') for (const c of p.cells) at[c + p.storey * A] = p.id;
    if (p.kind === 'prop') prop[p.prop] = p.id;
    if (p.kind === 'door') door[p.door] = p.id;
    if (p.kind === 'rail') rail[p.rail] = p.id;
    if (p.kind === 'window') windows.set(`${p.storey},${Math.round(p.x * 4)},${Math.round(p.z * 4)}`, p.id);
  }
  for (let c = A; c < over.length; c++) if (pieces.beam[c] && over[c] < 0) over[c] = FIRST + beams.push(c) - 1;
  const G0 = FIRST + beams.length, isBeam = c => over[c] >= FIRST;
  /** For what is seen of a beam 1.5 m are one piece, or the house would be made of strips: whose tag this cell has there. A ragged end is no harm. */
  const run = c => { if (!isBeam(c)) return over[c]; for (const [d, n] of [[1, c % N % 3], [N, Math.floor(c % A / N) % 3]]) { let i = 0; while (i < n && isBeam(c - (i + 1) * d)) i++; if (i && i === n) return over[c - n * d]; } return over[c]; };
  const data = new Uint8Array(WIDTH * WIDTH), uniforms = { uDamage: { value: null } }, texture = new THREE.DataTexture(data, WIDTH, WIDTH, THREE.RedFormat);
  texture.needsUpdate = true; uniforms.uDamage.value = texture;
  const byPiece = new Map(), forced = new Set(), shuts = new Set(), out = (tag, on) => { const v = on ? 254 : 0; if (data[tag] === v) return false; data[tag] = v; texture.needsUpdate = true; return true; };
  const self = {
    pieces, posts, at, over, prop, door, rail, uniforms,
    track(...geos) { builders.push(...geos); },
    use(tag) { for (const b of builders) b.tag = tag; },
    tag: id => (id < 0 || id === undefined ? 0 : id + 1),
    run: (cell, k) => run(cell + k * A),
    /** Is this no piece but a cell of a beam? They are numbered after the posts; beamAt(cell + storey * 6400) = this number or -1. */
    isBeam: id => id >= FIRST, beamAt: c => (over[c] >= FIRST ? over[c] : -1), beams: beams.map((_, i) => FIRST + i), beamHolds: (id, ruin) => ruin.floorCell(beams[id - FIRST]) > 0,
    window: (o, k = o.storey) => windows.get(`${k},${Math.round(o.x * 4)},${Math.round(o.z * 4)}`) ?? -1,
    /** Piece under a cell of storey k (its floor); k = level.storeys: the topmost roof. */
    under: (cell, k) => over[cell + k * A],
    /** Any piece of floor or roof in the 2 m square of this cell: a pitched roof breaks by these squares. */
    tile: (cell, k) => tiles.get(`${cell % N >> 2},${Math.floor(cell / N) >> 2},${k}`) ?? -1,
    /** Tag for what hangs on points: list of { piece, x, y, z } (or a piece id: goes with the piece). */
    any(list) {
      const seen = new Map(); for (const a of list) { const o = typeof a === 'number' ? { piece: a } : a; if (o.piece >= 0) seen.set(`${o.piece},${o.x ?? ''},${o.y ?? ''},${o.z ?? ''}`, o); }
      if (!seen.size) return 0;
      const all = [...seen.values()], key = [...seen.keys()].sort().join('|');
      if (all.length === 1 && (all[0].x === undefined ? all[0].piece < NP : all[0].piece >= FIRST)) return all[0].piece + 1;
      if (!memo.has(key)) { const tag = G0 + groups.push(all); memo.set(key, tag); for (const o of all) { let l = byPiece.get(o.piece); if (!l) byPiece.set(o.piece, l = []); l.push(tag); } }
      return memo.get(key);
    },
    /** A point of the wall at (x, y, z), taken to the middle of the wall. */
    wallPoint(x, y, z, k) { const i = Math.floor(x / CELL) + Math.floor(z / CELL) * N + k * A, id = at[i] ?? -1; return { piece: id, x, y: Math.min(k * STOREY_H + WALL_H - 0.01, k * STOREY_H + y), z }; },
    slabPoint: (x, z, k) => ({ piece: over[Math.floor(x / CELL) + Math.floor(z / CELL) * N + k * A] ?? -1, x, y: k * STOREY_H - 0.15, z }),
    /** A tag for what is only there while a piece of furniture is shut, see open-boxes.js: gone with the piece, and whenever force() says so. */
    shut(id) { const tag = G0 + groups.push(id >= 0 ? [{ piece: id }] : []); if (id >= 0) { let l = byPiece.get(id); if (!l) byPiece.set(id, l = []); l.push(tag); } shuts.add(tag); return tag; },
    force(tag, on) { if (!tag) return; if (on) forced.add(tag); else forced.delete(tag); const all = groups[tag - G0 - 1]; out(tag, on || all.some(o => data[o.piece + 1] > 200)); },
    /** A piece of furniture sways on its feet, by = -1..1; 0 = it stands still again. */
    rock(id, by) { if (id < 0 || data[id + 1] > 200) return; const v = by ? Math.round(ROCK_0 + 60 * by) : 0; if (data[id + 1] !== v) { data[id + 1] = v; texture.needsUpdate = true; } },
    /** Does this tag belong to furniture, or to the shut half of a piece that is searched? */
    isStuff: tag => tag > 0 && (tag <= NP ? pieces[tag - 1].kind === 'prop' : shuts.has(tag)),
    isOut: tag => tag > 0 && data[tag] > 200,
    /** Pieces have changed, or their remains have been drawn: look again. drawn(id) = the static copy has to go. Returns the tags that changed. */
    update(ids, ruin, drawn) {
      const out = [], check = new Set();
      const set = (tag, on) => { const v = on ? 254 : 0; if (data[tag] !== v) { data[tag] = v; out.push(tag); } };
      for (const id of ids) { set(id + 1, drawn(id)); for (const t of byPiece.get(id) ?? []) check.add(t); }
      for (const t of check) set(t, forced.has(t) || groups[t - G0 - 1].some(o => (o.piece >= FIRST ? !self.beamHolds(o.piece, ruin) : o.piece >= NP ? ruin.postGone[o.piece - NP] === 1 : o.x === undefined ? ruin.isGone(o.piece) : ruin.ver[o.piece] > 0 && !ruin.holdsAt(pieces[o.piece], o.x, o.y, o.z))));
      if (out.length) texture.needsUpdate = true;
      return out;
    },
    /** All builders are done. */
    seal() { if (G0 + groups.length + 1 >= TAGS) throw new Error('too many tags'); },
    get count() { return G0 + groups.length + 1; },
    dispose() { texture.dispose(); },
    /** What a builder of one storey needs, with indices of that storey only. */
    slice(k) {
      return { ...self, storey: k, at: at.subarray(k * A, k * A + A), roofAt: over.subarray((k + 1) * A, (k + 2) * A), floorAt: over.subarray(k * A, k * A + A), window: o => self.window(o, k), run: (cell, up = 0) => self.run(cell, k + up), wallPoint: (x, y, z) => self.wallPoint(x, y, z, k), ceilingPoint: (x, z) => self.slabPoint(x, z, k + 1), floorPoint: (x, z) => self.slabPoint(x, z, k) };
    },
  };
  return self;
}

/** GLSL: vec3 rocked(vec3 p, float texel, float aTag), for a piece of furniture that is being searched. */
export const ROCKED = `vec3 rocked(vec3 p, float r, float tag) { float up = p.y - floor((tag + 0.5) / ${TAGS}.0) * ${STOREY_H.toFixed(1)}, a = (r * 255.0 - ${ROCK_0}.0) * ${(SWAY / 60).toFixed(6)} * up; return p + vec3(a, abs(a) * 0.4, a * 0.7); }\n`;
const HEAD = `attribute float aTag;\nuniform sampler2D uDamage;\n${ROCKED}`;
const COLLAPSE = `
{
  int dT = int(mod(aTag + 0.5, ${TAGS}.0));
  if (dT > 0) { float dR = texelFetch(uDamage, ivec2(dT % ${WIDTH}, dT / ${WIDTH}), 0).r; if (dR > 0.75) transformed = vec3(0.0, -60.0, 0.0); else if (dR > 0.0) transformed = rocked(transformed, dR, aTag); }
}
#include <project_vertex>`;
/** Make a built-in material respect the tags. Apply before applyLightGrid. */
export function applyTags(material, tags) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey.call(material);
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, tags.uniforms);
    shader.vertexShader = HEAD + shader.vertexShader.replace('#include <project_vertex>', COLLAPSE);
  };
  material.customProgramCacheKey = () => `${key}|tags`;
  return material;
}
