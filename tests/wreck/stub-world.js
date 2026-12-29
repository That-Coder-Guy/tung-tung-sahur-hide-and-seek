// A plain stand-in for render/world.js: every unbroken piece is one mesh, made by the same buildPiece, and goes out when the wreck has its wound.
import { CELL, GRID as N, STOREY_H, FLOOR, rng } from '../../public/js/shared/constants.js';
import { Geo } from '../../public/js/render/world-geo.js';
import { LAYER as L } from '../../public/js/render/world-textures.js';
import { createMaterials } from '../../public/js/render/world-materials.js';
import { bakeLightGrid } from '../../public/js/render/lighting.js';
import { leanMaterial } from '../../public/js/render/lean.js';
import { buildPiece, buildPost, buildRoofPart } from '../../public/js/render/wound.js';
import { drawThing, local, openingFrame, railParts } from '../../public/js/render/things.js';
import { FLOOR_PAINT } from '../../public/js/render/world-look.js';
import { paints } from './looks.js';

export function buildStub(THREE, level, ruin, quality) {
  const low = quality === 'low', group = new THREE.Group(), time = { value: 0 }, { pieces } = ruin, K = level.storeys, mesh = (g, m, shadow = true) => { const o = new THREE.Mesh(g.build(), m); o.castShadow = o.receiveShadow = !low && shadow; group.add(o); return o; };
  const flat = { ...level, struct: level.struct.slice(0, N * N), roomId: level.roomId.slice(0, N * N), props: level.props.filter(p => !p.storey) }, warm = [1, 0.66, 0.36], lamps = [];
  for (const r of level.rooms) { let n = 0, x = 0, z = 0; for (let i = 0; i < N * N; i++) if (level.roomId[i + (r.storey ?? 0) * N * N] === r.id) { n++; x += i % N; z += (i / N) | 0; } if (n && !r.storey) lamps.push({ x: (x / n + 0.5) * CELL, y: 2.2, z: (z / n + 0.5) * CELL, color: warm, power: 1.7, range: 6.5 }); }
  lamps.push({ x: 20, y: 2.3, z: 25.4, color: warm, power: 1.2, range: 7 });
  const grid = bakeLightGrid(flat, lamps); if (low) grid.lean = leanMaterial;
  const none = new THREE.DataTexture(new Uint8Array(64), 64, 1, THREE.RedFormat); none.needsUpdate = true;
  const mats = createMaterials(quality, grid, time, { uniforms: { uDamage: { value: none } } }), looks = paints(level), model = (p, g) => drawThing(level, pieces, p, g), view = [], glass = [], leaf = [];
  { const g = new Geo(256); g.paint('#5f8a4a', L.GRASS); g.quad([0, -0.01, 40], [40, -0.01, 40], [40, -0.01, 0], [0, -0.01, 0], [[0, 0], [40, 0], [40, 40], [0, 40]]);
    for (let z = 0; z < N; z++) for (let x = 0; x < N;) { const is = x => x < N && (level.roomId[x + z * N] >= 0 || [1, 2, 3].includes(level.struct[x + z * N])); if (!is(x)) { x++; continue; } const x0 = x; while (is(x)) x++; const [layer, color] = FLOOR_PAINT[level.floor[x0 + 1 + z * N]] ?? FLOOR_PAINT[FLOOR.WOOD], q = [[x0 / 2, 0.004, z / 2 + 0.5], [x / 2, 0.004, z / 2 + 0.5], [x / 2, 0.004, z / 2], [x0 / 2, 0.004, z / 2]]; g.paint(color, layer); g.quad(...q, q.map(p => [p[0], -p[2]])); } mesh(g, mats.surface, false); }
  const g0 = new Geo(4096), { beam } = pieces;                                           // ring beams and the landings that never break
  for (let k = 1; k <= K; k++) for (let z = 0; z < N; z++) for (let x = 0; x < N;) { const is = x => x < N && beam[x + z * N + k * N * N]; if (!is(x)) { x++; continue; } const x0 = x; while (is(x)) x++; g0.paint('#94694c', L.GRAIN); g0.box((x0 + x) / 4, k * STOREY_H - 0.3, z / 2 + 0.25, (x - x0) / 2, 0.3, 0.5, 0); }
  mesh(g0, mats.surface);
  for (const s of level.solids) if (s.kind === 'stair' || s.kind === 'tread' || s.kind === 'fence') { const g = new Geo(64); g.paint(s.kind === 'fence' ? '#c98a54' : '#e0b070', L.PLANKS); g.box((s.x0 + s.x1) / 2, s.y0, (s.z0 + s.z1) / 2, s.x1 - s.x0, s.y1 - s.y0, s.z1 - s.z0, 0); mesh(g, mats.surface); }
  const roofAt = new Map(); for (const r of level.roofs ?? []) if (r.kind !== 'flat') for (const c of r.cells) roofAt.set(c % (N * N) + (r.storey + 1) * N * N, r);
  for (const p of pieces) {
    const g = new Geo(256, low), pane = new Geo(16), tiles = new Geo(64); let m = null;
    if (p.kind === 'wall') buildPiece(p, ruin, [g, g, g], { sides: looks.paintOf(p).sides }, low ? 1 : 2);
    else if (p.kind === 'slab') { buildPiece(p, ruin, [g, g, g], { sides: looks.paintOf(p).sides, cell: c => looks.paintOf(p, c) }, low ? 1 : 2); const over = new Set(); for (let z = 0; z < 4; z++) for (let x = 0; x < 4; x++) { const r = roofAt.get(p.bx + x + (p.bz + z) * N + p.storey * N * N); if (r) over.add(r); } for (const r of over) buildRoofPart(p, ruin, r, tiles, new Geo(16), looks.roofPaint(r), 0); }
    else if (p.kind === 'door' || p.kind === 'window') { const a = p.axis === 'x', w = a ? p.box.x1 - p.box.x0 : p.box.z1 - p.box.z0, h = p.box.y1 - p.box.y0; local(p, g, () => openingFrame(g, w, h, p.t, p.kind === 'window')); if (p.kind === 'door') { const l = new Geo(256, low); model(p, l); leaf[p.id] = mesh(l, mats.surface); } else { pane.paint('#a9d4ff'); local(p, pane, () => { pane.quad([-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0]); pane.quad([w / 2, 0, 0], [-w / 2, 0, 0], [-w / 2, h, 0], [w / 2, h, 0]); }); glass[p.id] = mesh(pane, mats.glass, false); glass[p.id].renderOrder = 3; } }
    else if (p.kind === 'hedge') { const r = rng(p.id), b = p.box; g.paint('#4f8a3f', L.LEAVES); g.box(p.x, b.y0, p.z, b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, 0.12); for (let i = 0; i < p.cells.length * 5; i++) { g.paint(i & 1 ? '#5c9a48' : '#437a38', L.LEAVES); g.ball(b.x0 + r() * (b.x1 - b.x0), b.y0 + 0.2 + r() * (b.y1 - b.y0 - 0.2), b.z0 + r() * (b.z1 - b.z0), 0.2, 0.17, 0.2, 6, 4); } }
    else if (p.kind === 'rail') railParts(g, p); else model(p, g);
    if (g.ni) m = mesh(g, mats.surface); view[p.id] = [m, tiles.ni ? mesh(tiles, mats.roof) : null, glass[p.id]];
  }
  pieces.posts.forEach((o, i) => { const g = new Geo(256, low); buildPost(o, ruin, g, looks.postPaint, low ? 1 : 2); view[pieces.length + i] = [mesh(g, mats.surface)]; });
  return { group, time, mats, grid, looks, model, view, /** the frame in which the wound comes in: the static copies go out */ hide(ids, wreck) { for (const id of ids) for (const m of view[id] ?? []) if (m) m.visible = !wreck.isDrawn(id); }, leaves(ruin) { leaf.forEach((m, id) => { if (m) m.visible = !ruin.isGone(id); }); } };
}
