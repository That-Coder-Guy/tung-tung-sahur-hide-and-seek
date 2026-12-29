// The visible world of one level: assembles house, yard, props, lamps, sky and lights, draws only the rooms that can be seen, and swaps what
// breaks for what wreck.js makes of it.
//   buildWorld(THREE, level, quality) / buildWorldAsync(THREE, level, quality, onProgress) -> see the end of build()
// quality: 'high', or 'low' = the tier for phones: baked light only, the short shaders of lean.js, 128 pixel textures, simple geometry.
// Characters and effects follow by themselves when they get the world's lightGrid and the same quality.
import * as THREE from '../../vendor/three.module.min.js';
import { CELL, GRID, STOREY_H, DOOR_H, FLOOR, STRUCT, WORLD, rng } from '../shared/constants.js';
import { Ruin, slamCode } from '../shared/fracture.js';
import { LAYER as L, paintSurfaces } from './world-textures.js';
import { Geo, STRIDE } from './world-geo.js';
import { createMaterials, buildHalos } from './world-materials.js';
import { lightGridSteps, createNightLights } from './lighting.js';
import { surveyLevel, buildFloors, buildWalls, buildWindows, buildDoorFrames, buildCeilings, buildWallArt, outerSide, isShedDoor } from './world-house.js';
import { buildSlabEdges, buildStairs, buildRails, buildRoofs } from './world-structure.js';
import { buildGround, buildGrass, buildPond, buildFence, buildHedges } from './world-yard.js';
import { planLamps, buildLamps } from './world-lamps.js';
import { createTags, TAGS } from './world-tags.js';
import { houseRooms } from './rooms.js';
import { sliceStorey, spaceAt, beside } from './storeys.js';
import { buildProps } from './props.js';
import { createSky } from './world-sky.js';
import { leanMaterial } from './lean.js';
import { createSeeker } from './characters.js';
import { createHider } from './kids.js';
import { createWreck } from './wreck.js';
import { createOpenBoxes } from './open-boxes.js';
import { doorKind } from './things.js';
import { createBoards } from './world-boards.js';
import { createSag, cutSteps } from './sag.js';
import { createCollapse } from './collapse.js';
import { SHED, INNER_DOOR, METAL, CEILING, SOFFIT, FLOOR_PAINT } from './world-look.js';
import { doorLeaf } from './house-parts.js';

const DOOR_OPEN = 1.6;         // radians
const TILE = WORLD / 3;        // metres per culled piece of the garden
const SLICE_MS = 10;           // of building at a time in buildWorldAsync
const FAR = [10, 6], BACK = 1.5;      // metres: seen from outdoors, rooms further away are drawn without furniture on phones (second: rooms upstairs, seen from below); and until how much nearer
const N = GRID, A = N * N;

export function buildWorld(_THREE, level, quality = 'high') {
  for (const job = build(level, quality);;) { const { done, value } = job.next(); if (done) return value; }
}
/** onProgress(steps so far) is called between slices; there are about as many steps for every level. */
export async function buildWorldAsync(_THREE, level, quality = 'high', onProgress = null) {
  for (let job = build(level, quality), steps = 0;;) {
    for (const end = performance.now() + SLICE_MS; performance.now() < end; steps++) { const { done, value } = job.next(); if (done) return value; }
    onProgress?.(steps);
    await new Promise(next => setTimeout(next));
  }
}

function* build(level, quality) {
  const high = quality !== 'low', K = level.storeys, group = new THREE.Group(), time = { value: 0 }, rnd = rng(level.seed ^ 0x7a3f), owned = [];
  const survey = surveyLevel(level), tags = createTags(level), slices = Array.from({ length: K }, (_, k) => sliceStorey(level, k)), lamps = planLamps(slices, survey.storeys, tags);
  yield;
  const lightGrid = yield* lightGridSteps(level, lamps);
  if (!high) lightGrid.lean = leanMaterial;
  yield* paintSurfaces(high ? 256 : 128);
  const sag = createSag(level), mats = createMaterials(quality, lightGrid, time, tags, sag);
  const mesh = (name, geometry, material, shadow = false) => {
    const m = new THREE.Mesh(geometry, material); m.name = name;
    m.customDepthMaterial = mats.depth; m.castShadow = shadow && high; m.receiveShadow = high; m.matrixAutoUpdate = false;
    owned.push(geometry); group.add(m);
    return m;
  };

  // ---- everything that stands still ----
  const solid = new Geo(131072, !high), glow = new Geo(8192, !high), glass = new Geo(1024, !high), tiles = new Geo(16384, !high), still = fn => { solid.cast = false; fn(); solid.cast = true; };
  const halos = [], mark = { tag: 0, storey: 0, space: -1 }, halo = (x, y, z, size, color, wander) => halos.push({ x, y, z, size, color, wander, tag: mark.tag });
  tags.track(solid, glow, glass, mark);
  yield;
  for (let k = 0; k < K; k++) {
    const part = slices[k], view = survey.storeys[k], on = tags.slice(k), lift = fn => solid.at(0, k * STOREY_H, 0, {}, () => glass.at(0, k * STOREY_H, 0, {}, fn));
    for (const g of [solid, glass]) { g.storey = k; g.space = -1; }
    lift(() => buildWalls(solid, part, view, on)); yield;
    lift(() => buildCeilings(solid, part, view, on)); yield;
    still(() => lift(() => { buildFloors(solid, part, view, on); buildWindows(solid, glass, part, view, on, rnd); buildDoorFrames(solid, part, view, on); buildWallArt(solid, part, on, rnd); })); yield;
  }
  tags.use(0); for (const g of [solid, glass, glow]) { g.storey = 0; g.space = -1; }
  buildSlabEdges(solid, level, survey, tags); buildStairs(solid, level, survey); buildRails(solid, level, survey, tags); yield;
  buildRoofs(solid, tiles, level, survey, tags, rnd); yield;
  tags.use(0); for (const g of [solid, tiles]) { g.storey = 0; g.space = -1; }
  buildFence(solid, slices[0], rnd); buildHedges(solid, slices[0], tags, rnd);
  yield;
  let water = null; still(() => { water = buildPond(solid, slices[0], rnd); });
  still(() => buildLamps(solid, glow, halo, slices[0], survey.storeys[0], tags, lamps));
  yield;
  const boxes = createOpenBoxes(level, { tags, simple: !high, material: mats.surface });
  const props = buildProps(level, { g: solid, glow, halo, tags, material: mats.moving, leafy: mats.leaves, shadows: high, lightGrid, time, boxes, sag });
  group.add(props.group, boxes.seal(b => b.piece >= 0 && wreck.isDrawn(b.piece)));
  boxes.onMove = (b, open, dig) => props.search(b.prop, open, dig);
  boxes.onSwap = b => { for (const c of chunks) if ((c.space === b.space || c.space === null) && c.box.containsPoint(ball.center.set(b.x, b.y + 0.3, b.z))) if (b.state) { if (!untrimmed.includes(c)) untrimmed.push(c); } else if (shutting) shutting.add(c); else trim(c, true); };
  yield;
  const chunks = solid.chunks(TILE).map(c => { const m = mesh(c.space === null ? 'cloth' : c.space < 0 ? `garden${c.twoSided ? ' leaves' : ''}` : `room ${c.space}`, c.geometry, c.twoSided ? mats.leafy : mats.surface); return { ...c, mesh: m, all: c.geometry.index.array.slice(), alive: Infinity, near: true }; });
  if (high) {                                      // one mesh throws the shadows of all of it, seen or not
    const g = solid.casters(chunks[0].geometry), full = g.index.count, m = mesh('shadows', g, mats.surface, true);
    g.setDrawRange(0, 0); m.frustumCulled = false;
    m.onBeforeShadow = () => g.setDrawRange(0, full); m.onAfterShadow = () => g.setDrawRange(0, 0);
  }
  yield;
  const outside = [], open = (m, order = 0) => { m.renderOrder = order; outside.push(m); return m; };                  // is drawn when any of the outdoors can be seen
  const ground = buildGround(slices[0], survey.storeys[0]);
  open(mesh('lawn', ground.lawn, mats.surface), 2);                                                                            // after what stands on it, before the sky
  if (ground.path) open(mesh('path', ground.path, mats.ground), 2);
  if (water) open(mesh('water', water, mats.water), 1);
  const roofs = tiles.n ? open(mesh('roofs', tiles.build(), mats.roof, true)) : null;
  if (glow.n) mesh('glow', glow.build(), mats.glow);
  if (glass.n) mesh('glass', glass.build(), mats.glass).renderOrder = 2;
  yield;
  const grass = buildGrass(slices[0], survey.storeys[0], mats.grass, quality, rnd), lawns = new THREE.Group();
  for (const m of grass.meshes) { m.name = 'grass'; m.receiveShadow = high; lawns.add(m); owned.push(m.geometry, m); }
  group.add(lawns); outside.push(lawns);
  yield;
  for (let i = 0; i < (high ? 34 : 14); i++) {    // fireflies over the lawn
    const x = 1.5 + rnd() * (WORLD - 3), z = 1.5 + rnd() * (WORLD - 3); mark.tag = 0;
    if (survey.storeys[0].outdoor(Math.floor(x / CELL) + Math.floor(z / CELL) * N)) halo(x, 0.5 + rnd() * 1.1, z, 0.13, [[0.8, 0.95, 0.3], [0.95, 0.9, 0.35]][i % 2], 0.7);
  }
  const halosMesh = buildHalos(halos, mats.halo);
  halosMesh.name = 'halos'; owned.push(halosMesh.geometry); group.add(halosMesh);
  const doors = createDoors(level, slices, survey, mats.moving, high);
  group.add(doors.group);
  yield;
  const sky = createSky(level.seed, time, !high), lights = createNightLights(quality);
  group.add(sky.group, lights.group); outside.push(sky.group);
  props.update(0); doors.update(0, [], () => false);
  tags.seal();
  yield;

  // ---- which rooms can be seen ----
  const { pieces } = tags, house = houseRooms(level, pieces), { rooms, spacesAt } = house, matrix = new THREE.Matrix4(), eye = [0, 0, 0], NOWHERE = [], bare = new Uint8Array(level.rooms.length); let looked = false;
  function look(camera, focus) {
    camera.updateMatrixWorld(); matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); const e = matrix.elements, c = eyeAt.setFromMatrixPosition(camera.matrixWorld); eye[0] = c.x; eye[1] = c.y; eye[2] = c.z; looked = true;
    house.doors(p => wreck.isDrawn(p.id) || doors.isOpen(p.door));
    const own = spacesAt(c); rooms.see(e, eye, focus ? [...own, ...spacesAt(focus)] : own);
    const out = !high && own.has(-1) && own.size === 1; bare.fill(0);
    for (const m of outside) m.visible = rooms.visible(-1);
    for (const k of chunks) {
      const on = k.space === null ? rooms.rects.some((r, i) => i && r.length) : rooms.boxVisible(e, k.space, k.box);
      k.mesh.visible = on; if (!on || k.space === null || k.space < 0) continue;
      const far = out && k.box.distanceToPoint(c) > FAR[k.box.min.y > c.y ? 1 : 0] + (k.near ? BACK : 0); if (far === k.near) { k.near = !far; range(k); } if (far) bare[k.space] = 1;
    }
    for (const k of chunks) if (k.yards && k.mesh.visible) {                             // frames of doors and windows belong to both sides of a wall: once is enough, if what is left has corners enough to bend
      const once = k.yards.every(c => c.mesh.visible && (c.bent || !k.bent)); if (once !== k.once) { k.once = once; range(k); }
    }
    frustum.setFromProjectionMatrix(matrix); props.cull(s => rooms.visible(s) && !bare[s], near); boxes.cull(s => rooms.visible(s) && !bare[s], near, eyeAt); doors.cull(visible, near, eyeAt, focus); sky.cull?.(camera);
  }
  const frustum = new THREE.Frustum(), ball = new THREE.Sphere(), near = (x, y, z, r) => { ball.center.set(x, y, z); ball.radius = r; return frustum.intersectsSphere(ball); };
  const eyeAt = new THREE.Vector3(), visible = space => !looked || rooms.visible(space), range = k => { const from = k.once ? k.twins : 0; k.geometry.setDrawRange(from, (k.near ? k.alive : Math.min(k.shell, k.alive)) - from); };

  // ---- what breaks ----
  let shutting = null;                             // chunks of the static house that get furniture back: each one only once, however much of it shuts
  const together = fn => { shutting = new Set(); fn(); const all = shutting; shutting = null; for (const c of all) trim(c, true); };
  let ruin = new Ruin(level), started = false, relight = 0, untrimmed = [], odd = false, darker = 0;
  const paintOf = (p, cell) => {
    if (p.kind === 'slab') { const c = cell ?? p.cells[0], up = c + p.storey * A, [layer, color] = p.storey < K && level.floor[up] !== undefined ? survey.floorPaint(FLOOR_PAINT[level.floor[up]] ? level.floor[up] : FLOOR.GRAVEL, level.roomId[up]) : FLOOR_PAINT[FLOOR.GRAVEL]; 
      const under = p.storey ? level.roomId[up - A] : 0;
      return { sides: [under < 0 ? { color: SOFFIT, layer: L.PLANKS } : survey.isShed(under) ? { color: SHED.ceiling, layer: L.PLANKS } : { color: CEILING, layer: L.PLASTER }, { color, layer }] }; }
    const shed = p.kind === 'wall' && survey.storeys[p.storey].shed(p.cells[0]);
    return { sides: (p.sides ?? NOWHERE).map(s => survey.wallPaint(s, p.storey, shed)) };
  };
  const postPaint = (space, k, post) => survey.wallPaint(space, k, !!post && survey.storeys[k].shed(post.cx + post.cz * GRID)), roofPaint = r => ({ color: r.storey === 0 && survey.storeys[0].shed(r.cells[0] % A) ? SHED.roof : survey.paint.roof, layer: L.ROOF });
  const wreck = createWreck(THREE, { level, ruin, mats, lightGrid, quality, paintOf, postPaint, roofPaint, storeyTag: k => TAGS * k, bends: p => sag.bends(p) });
  const fall = createCollapse({ level, ruin, mats, sag, wreck, paintOf, quality, storeyTag: k => TAGS * k });
  group.add(wreck.group, fall.group);
  yield;
  wreck.onSwap = (_space, ids) => {                // its picture of these is there: the static one goes in the same frame
    const changed = tags.update(ids, ruin, wreck.isDrawn);
    for (const id of ids) { const p = pieces[id]; if (p?.kind === 'prop') { props.setBroken(p.prop, wreck.isDrawn(id)); boxes.broken(p.prop); } if (p?.kind === 'door') doors.setBroken(p.door, wreck.isDrawn(id)); }
    if (changed.length) relight = Math.max(relight, 0.01); footing ||= ids.some(id => pieces[id]?.kind === 'slab');
  };
  let footing = false; const fallen = (x, y, z) => { const i = Math.floor(x / CELL * 2) + Math.floor(z / CELL * 2) * N * 2 + Math.round(y / STOREY_H) * A * 4; return !!ruin.floor0[i] && !ruin.floor[i]; };
  const boards = createBoards(level, mats.moving, { ruin, wreck, high });
  group.add(boards.group);
  const holes = { gone: (cell, k) => ruin.cellOpen(k, cell), slabGone: (cell, k) => ruin.slabOpen(k, cell), propGone: id => ruin.isGone(tags.prop[id]) }, dark = new Set();
  // a room that lost all its lamps keeps a third of the light of the first one: torn wires glow, and nobody plays in a black room
  const burning = () => { const lit = new Set(lamps.filter(l => l.kind === 'pendant' && !tags.isOut(l.tag)).map(l => l.space)), out = []; for (const l of lamps) if (!tags.isOut(l.tag)) out.push(l); else if (l.kind === 'pendant' && !lit.has(l.space)) { lit.add(l.space); out.push({ ...l, power: l.power * 0.38 }); } return out; };
  const rebake = now => { lightGrid.rebake(burning(), holes, now, dark.size ? [...dark] : null); dark.clear(); };
  /** Broken pieces are collapsed by the vertex shader at once; later this also takes their triangles out of the index buffer. */
  function trim(c, always = false) {
    const { index } = c.geometry, own = c.geometry.attributes.aTag.data.array, out = index.array;
    let n = 0, shell = 0, twins = 0;
    for (let t = 0; t < c.all.length; t += 3) {
      if (tags.isOut(own[c.all[t] * STRIDE + STRIDE - 1] % TAGS)) continue;
      out[n++] = c.all[t]; out[n++] = c.all[t + 1]; out[n++] = c.all[t + 2]; if (t < c.pairs) twins = n; if (t < c.full) shell = n;
    }
    if (n === c.alive && !always) return; c.alive = n; c.shell = shell; c.twins = twins; range(c); index.needsUpdate = true;
  }
  sag.onWorse = (list, fresh) => { wreck.bend(); self.onStrain?.(list, fresh); };
  for (const c of chunks) { c.full = c.shell; c.pairs = c.twins; c.once = false; c.yards = c.twins ? chunks.filter(o => o.space === -1 && !o.twoSided && o.box.intersectsBox(c.box)) : null; }
  // ---- what sags ----
  const { array: built } = chunks[0].geometry.attributes.position.data, leave = o => tags.isStuff(built[o + STRIDE - 1] % TAGS) || !sag.beside(built[o], built[o + 2]);
  /** Gives a room corners at whole metres and a vertex buffer of its own. What stands in it stays as it is. */
  function* cutChunk(c) {
    const old = c.geometry, m = yield* cutSteps(built, c.all, c.all.length, STRIDE, { skip: leave, stops: [c.pairs, c.full] }), g = solid.geometry(new THREE.InterleavedBuffer(m.v.slice(0, m.n * STRIDE), STRIDE), m.index, m.n);
    g.boundingBox = old.boundingBox; g.boundingSphere = old.boundingSphere.clone(); g.boundingSphere.radius += 0.4; c.geometry = c.mesh.geometry = g; c.all = g.index.array.slice(); [c.pairs, c.full] = m.marks; c.bent = true; c.alive = -1; trim(c);
  }
  for (const c of chunks) if (c.space !== null) {        // cloth is fine enough
    const { geometry, all, full, pairs } = c; sag.add(c.box, () => cutChunk(c), () => { c.geometry.dispose(); c.geometry = c.mesh.geometry = geometry; c.all = all; c.full = full; c.pairs = pairs; c.bent = false; c.alive = -1; trim(c); });
  }
  if (roofs) {
    const { geometry } = roofs, tiles = geometry.attributes.position.data.array; geometry.computeBoundingBox();
    sag.add(geometry.boundingBox, function* () {
      const m = yield* cutSteps(tiles, geometry.index.array, geometry.index.count, STRIDE), g = solid.geometry(new THREE.InterleavedBuffer(m.v.slice(0, m.n * STRIDE), STRIDE), m.index, m.n); g.computeBoundingSphere(); g.boundingSphere.radius += 0.4; roofs.geometry = g;
    }, () => { roofs.geometry.dispose(); roofs.geometry = geometry; });
  }
  function setRuin(next, change) {
    ruin = next; if (!change) return;
    const fresh = !!change.fresh || !started; started = true;
    if (fresh) for (const id of [...rooms.keyed.keys()]) rooms.set(id, null);
    for (const id of change.touched) { if (ruin.ver[id] || !fresh) house.pierce(id, ruin); const p = pieces[id]; dark.add(Math.min(K - 1, p.storey)); if (p.kind === 'slab' && p.storey) dark.add(p.storey - 1); }
    if (fresh || change.fallen?.length) { const holds = id => tags.beamHolds(id, ruin), ids = fresh ? tags.beams : change.fallen.filter(o => o.kind === 'beam').map(o => tags.beamAt(o.cx + o.cz * N + o.storey * A)); tags.update(ids, ruin, id => !holds(id)); }
    sag.set(ruin, fresh);
    wreck.change(ruin, fall.change(ruin, fresh ? { ...change, fresh: true } : change)); boards.settle(ruin, fresh);
    if (fresh) { wreck.flush(null); wreck.update(0, {}); for (const c of chunks) trim(c); untrimmed = []; dark.clear(); relight = 0; if (ruin.log.length || lightGrid.changed) rebake(true); lightGrid.changed = ruin.log.length > 0; } else { relight = 0.5; lightGrid.changed = true; }
  }

  // ---- shaders and buffers before they are needed ----
  let extras = null, gone = false;
  /** Sets up the two who stand in for all characters, in the solid or (alpha below 1) the see-through form of their materials. */
  function dress(alpha) {
    if (!extras) {
      const opts = { lightGrid, quality, name: 'Tung' };
      extras = { group: new THREE.Group(), cast: [createSeeker(THREE, opts), createHider(THREE, opts)] };
      extras.group.add(...extras.cast.map(c => c.group));
    }
    for (const c of extras.cast) c.update(1 / 60, { x: 0, y: 0, z: 0, yaw: 0, alpha });
  }
  /** Draws one triangle of everything there is (or of the things in `only`), however hidden, far away or empty, into one pixel: that uploads it whole. */
  function expose(renderer, scene, camera, only = null) {
    const seen = [], view = renderer.getViewport(new THREE.Vector4()), gl = renderer.getContext();
    scene.add(extras.group);
    const ranges = new Map();
    scene.traverse(o => {
      seen.push([o, o.visible, o.frustumCulled, o.count, o.geometry?.instanceCount]);
      o.visible = !o.geometry || !only || only.has(o); o.frustumCulled = false;
      if (o.isMesh && o.visible && !ranges.has(o.geometry)) { const { start, count } = o.geometry.drawRange; ranges.set(o.geometry, [start, count]); o.geometry.setDrawRange(start, Math.min(count, 3)); }
      if (o.count === 0) o.count = 1;
      if (o.geometry?.instanceCount === 0) o.geometry.instanceCount = 1;
    });
    renderer.setViewport(0, 0, 1, 1); renderer.render(scene, camera); renderer.setViewport(view);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));         // waits here instead of in the first real frame
    for (const [g, [start, count]] of ranges) g.setDrawRange(start, count);
    for (const [o, visible, culled, count, instances] of seen) {
      o.visible = visible; o.frustumCulled = culled;
      if (count !== undefined) o.count = count;
      if (instances !== undefined) o.geometry.instanceCount = instances;
    }
    extras.group.removeFromParent();
  }

  /** Everything in it that is drawn, in sets of n. */
  function things(root, n = Infinity) { const out = []; root.traverse(o => { if (o.geometry) { if (!out.length || out[out.length - 1].size >= n) out.push(new Set()); out[out.length - 1].add(o); } }); return out; }

  const self = {
    /** onStrain([[bay, phase before, phase now], ...], fresh): what a change has made worse; fall.onFall(bay, x, z) and fall.onThud(x, y, z, storey) tell when it comes down. */
    onStrain: null,
    group, lightGrid, sky: sky.group, moon: lights.moon, wreck, rooms, sag, fall,
    /** 0..1, may change at any time without a rebuild: less than 1 thins out the grass and redraws the shadow map every other frame. */
    detail: 1,
    /**
     * Works out which rooms can be seen, then animates; the camera must be where the picture will be taken from. dt in seconds. doors = open or not by
     * door id. focus = the player, his room is always drawn. building = [[opening index, share of its planks that is up, 0..1], ...] while someone
     * nails (0 to 1) or pries (1 to 0). searching = [[index of a box, 0..1], ...] while somebody digs in it.
     */
    update(dt, _t, { doors: opened = [], camera, focus, building, searching } = {}) {
      time.value += dt;
      doors.update(dt, opened, boards.holds); together(() => { boxes.searching(searching); boxes.update(dt); });
      if (camera) look(camera, focus);
      const cam = camera ? eyeAt : null;
      sag.update(dt); wreck.update(dt, { eye: cam ?? undefined, visible }); fall.update(dt);
      if (footing) { footing = false; props.ground(fallen); }
      props.update(dt, focus ?? cam); boards.update(dt, building); if (wreck.spent < 1.5 || ++darker > 5) { darker = 0; lightGrid.update(); }       // not both in one frame, but not much later either
      if (relight > 0 && (relight -= dt) <= 0) { rebake(false); untrimmed = [...chunks]; }       // once things have settled
      if (untrimmed.length) trim(untrimmed.pop());
      if (cam && rooms.visible(-1)) grass.update(cam, this.detail);
      const { shadow } = lights.moon;
      shadow.autoUpdate = this.detail >= 1; odd = !odd;
      if (odd) shadow.needsUpdate = true;
      lightGrid.uniforms.uLgPower.value += (1 - lightGrid.uniforms.uLgPower.value) * Math.min(1, dt * 6);
    },
    /** ruin = Ruin (shared/fracture.js), change = what ruin.sync() returned. The first call, and one with change.fresh, only show the state; others break things. */
    setRuin,
    /** boards = hits left per opening (shared/breakables.js getOpenings), origin = { x, y, z } of the blow, or null when planks are pulled off by hand. Call it after setRuin when both change. */
    setBoards(next, origin = null) { if (next) boards.set(next, origin); },
    /** list = Snapshot.opened, one boolean per box of shared/arms.js getBoxes(). animate = false: that is how it is (joining, a new round). Call it whenever the list may have changed. */
    setOpened(list, animate = true) { together(() => { for (const b of boxes.boxes) boxes.set(b.index, !!list?.[b.index], animate); }); },
    /** This piece of furniture has just been smashed: nothing hangs out of it any more. setRuin says so by itself a moment later. */
    boxBroken: boxes.broken,
    /** Where fx.found() should show what was in box i: { x, y, z, yaw }. */
    boxMouth: boxes.mouth, boxes,
    /** Can someone at this place be seen from where the camera was at the last update()? Rooms and doors only: what stands in a room does not count. */
    sees(x, y, z) {
      if (!looked) return true; const s = spaceAt(level, x, y, z); if (s === null) return spacesAt({ x, y, z }).size === 0 || [...spacesAt({ x, y, z })].some(visible);
      return rooms.boxVisible(matrix.elements, s, { min: { x: x - 0.7, y: y - 1.2, z: z - 0.7 }, max: { x: x + 0.7, y: y + 1.4, z: z + 0.7 } });
    },
    /** A slam at x, y, z, `age` seconds ago; call it every frame while its wave runs. The lamps of the house flicker. */
    slam({ age }) { sag.slammed(age); if (age < 1.1) lightGrid.uniforms.uLgPower.value = 1 - 0.6 * Math.exp(-2.2 * age) * (0.5 + 0.5 * Math.sin(age * 47 + Math.sin(age * 31) * 2)); },
    get stats() { let n = 0; for (const r of rooms.rects) if (r.length) n++; return { rooms: n, steps: rooms.steps }; },
    /**
     * Uploads every buffer and texture and links every shader, hidden and off-screen things included, by drawing two frames
     * into a single pixel of the canvas. Call it behind the loading screen, after the group and the effects were added to the
     * scene. One Sahur and one kid stay in memory from then on, never shown, so that nothing has to be prepared when the real
     * ones appear, fade or are caught. After a lost WebGL context, call it again.
     */
    warmUp(renderer, scene, camera) {
      dress(1); expose(renderer, scene, camera);
      dress(0.5); expose(renderer, scene, camera, things(extras.group)[0]);
    },
    /** The same, but the shaders are translated in the background where the browser can (Chrome, Safari). */
    async warmUpAsync(renderer, scene, camera) {
      for (const alpha of [1, 0.5]) {
        dress(alpha);
        scene.add(extras.group); const ready = renderer.compileAsync(scene, camera); extras.group.removeFromParent();
        await ready;
        if (gone) return;
      }
      wreck.warmUp?.(120); await new Promise(next => setTimeout(next)); if (gone) return;
      if (!ruin.log.length) {                                                           // and a rehearsal of what sags and falls
        const broken = new Ruin(level), mid = pieces.find(p => p.kind === 'prop' && !p.storey) ?? pieces[0]; broken.slamTo(slamCode(pieces, mid.x, mid.z, 0), 9); sag.warmUp(broken, 50, () => fall.warmUp(broken, 90)); await new Promise(next => setTimeout(next)); if (gone) return;
        const t1 = performance.now(); for (const c of chunks) if (c.space !== null) { if (performance.now() - t1 > 50) break; for (const _ of cutSteps(built, c.all, c.all.length, STRIDE, { skip: leave, stops: [c.full] })) if (performance.now() - t1 > 50) break; }
        await new Promise(next => setTimeout(next)); if (gone) return;
      }
      dress(1); scene.add(extras.group);
      for (const some of things(scene, 12)) { expose(renderer, scene, camera, some); await new Promise(next => setTimeout(next)); if (gone) return; }       // a few at a time: the page keeps answering
      dress(0.5); expose(renderer, scene, camera, things(extras.group)[0]);
    },
    doorPulse: doors.pulse, doorBang: doors.bang, spotShake: props.shake, spotOpen: props.open,
    dispose() {
      gone = true;
      group.removeFromParent();
      extras?.cast.forEach(c => c.dispose());
      for (const o of owned) o.dispose();
      props.dispose(); boxes.dispose(); doors.dispose(); boards.dispose(); wreck.dispose(); fall.dispose(); for (const c of chunks) c.geometry.dispose(); roofs?.geometry.dispose(); tags.dispose(); sag.dispose(); sky.dispose(); lights.dispose(); mats.dispose(); lightGrid.dispose();
    },
  };
  return self;
}

/** Swinging door leaves: two instanced meshes (inner and outer doors). */
function createDoors(level, slices, survey, material, high) {
  const group = new THREE.Group(), meshes = [], H = DOOR_H - 0.02;
  const leafs = level.doors.map(d => {
    const { yaw, dir } = hinge(slices[d.storey], survey.storeys[d.storey], d), half = d.w / 2, i = Math.floor(d.x / CELL) + Math.floor(d.z / CELL) * N + d.storey * A;
    // local leaf: hinge at the origin, leaf along +x
    const base = new THREE.Matrix4().makeRotationY(yaw).setPosition(d.x - Math.cos(yaw) * half, d.y + 0.012, d.z + Math.sin(yaw) * half);
    return { base, dir, angle: 0, speed: 0, pulse: 0, wild: 0, moving: true, broken: false, shown: true, spaces: beside(level, i), door: d, shed: isShedDoor(survey, d) };
  });
  for (const exterior of [false, true, 'patio']) {
    const items = leafs.filter(l => (!l.shed && doorKind(l.door)) === exterior);          // a shed has a plain door, tinted to bare wood
    if (!items.length) continue;
    const g = new Geo(1024, !high);
    g.at(0.5, 0, 0, {}, () => doorLeaf(g, 0.98, H, exterior, exterior ? survey.paint.door : INNER_DOOR));
    g.paint(METAL.brass); for (const y of [0.25, 1.9]) g.cyl(0.0, y, 0, 0.022, 0.022, 0.12, 6);
    const mesh = new THREE.InstancedMesh(g.build(), material, items.length), paint = new THREE.Color();
    items.forEach((l, i) => { l.mesh = mesh; l.color = new THREE.Color(l.shed ? SHED.door : '#ffffff'); l.at = new THREE.Matrix4(); mesh.setColorAt(i, paint.copy(l.color)); });
    mesh.castShadow = high && !!exterior; mesh.receiveShadow = high; mesh.frustumCulled = false; mesh.items = items; mesh.name = exterior === true ? 'house doors' : exterior ? 'patio doors' : 'doors';
    group.add(mesh); meshes.push(mesh);
  }
  const turn = new THREE.Matrix4(); let stale = true;
  const place = () => { for (const mesh of meshes) { let n = 0; for (const l of mesh.items) if (!l.broken && l.shown) { mesh.setMatrixAt(n, l.at); mesh.setColorAt(n++, l.color); } mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; } stale = false; };
  return {
    group,
    isOpen: id => leafs[id].angle > 0.02 || leafs[id].moving,
    /** Leaves in rooms nobody sees are left out. */
    cull(visible, near, eye, focus) { for (const l of leafs) { const on = (high && l.door.exterior || l.spaces.some(visible) && near(l.door.x, l.door.y + 1.1, l.door.z, 1.5)) && !(l.angle > 0.3 && focus && inTheWay(l, eye, focus)); if (on !== l.shown) { l.shown = on; stale = true; } } if (stale) place(); },
    /** held(door) = boards keep it shut. */
    update(dt, open, held) {
      for (const l of leafs) {
        const target = open[l.door.id] && !held(l.door.id) ? DOOR_OPEN : 0;
        if (!l.moving && l.angle === target) continue;
        // critically damped swing, plus a rattle after a pulse
        for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 60) { const h = Math.min(left, 1 / 60); l.speed += ((target - l.angle) * (l.wild ? 1000 : 190) - l.speed * (l.wild ? 42 : 22)) * h; l.angle += l.speed * h; }
        l.pulse = Math.max(0, l.pulse - dt * 2.4);
        if (Math.abs(l.angle - target) < 0.002 && Math.abs(l.speed) < 0.02 && !l.pulse) { l.angle = target; l.speed = 0; l.moving = false; l.wild = 0; } else l.moving = true;
        const a = l.dir * (Math.max(0, l.angle) + Math.sin(l.pulse * 26) * l.pulse * 0.07);
        l.at.copy(turn.makeRotationY(a).premultiply(l.base)); stale = true;
      }
      if (stale) place();
    },
    setBroken(id, on) { const l = leafs[id]; if (l.broken !== on) { l.broken = on; stale = true; } },
    /** Sahur has run into it: it is open in an eighth of a second and rattles. */
    bang(id) { const l = leafs[id]; if (l) { l.wild = l.pulse = 1; l.moving = true; } },
    pulse(id) { const l = leafs[id]; if (l) { l.pulse = 1; l.moving = true; } },
    dispose() { for (const m of meshes) { m.geometry.dispose(); m.dispose(); } },
  };
}

/** Does an open leaf stand between the lens and the player, or right before the lens? Then it is not drawn: nobody wants to walk through a door blind. */
function inTheWay(l, eye, p) {
  const y = l.door.y; if (Math.abs(p.y - y) > 2 || eye.y > y + DOOR_H + 0.4 || Math.hypot(p.x - l.door.x, p.z - l.door.z) > 4.5) return false;
  const e = l.at.elements, hx = e[12], hz = e[14], ux = e[0], uz = e[2], ex = eye.x - hx, ez = eye.z - hz, along = Math.min(1, Math.max(0, ex * ux + ez * uz));
  if (Math.hypot(ex - ux * along, ez - uz * along) < 0.55) return true;
  const a = ex * uz - ez * ux, px = p.x - hx, pz = p.z - hz, b = px * uz - pz * ux; if (a * b >= 0 || Math.abs(a - b) < 1e-6) return false;     // both on one side of it
  const k = a / (a - b), at = (ex + (px - ex) * k) * ux + (ez + (pz - ez) * k) * uz;
  return at > -0.25 && at < 1.25;
}

/** Pick hinge side and swing direction with the most room: into rooms rather than outdoors, away from furniture and walls. level: slice of its storey. */
function hinge(level, survey, d) {
  const out = d.exterior ? outerSide(survey, d) : 0;
  const free = (x, z) => { const i = Math.floor(x / CELL) + Math.floor(z / CELL) * N; return level.walkable[i] ? 1 : level.struct[i] === STRUCT.OPEN ? 0.3 : 0; };
  let best = null;
  for (const end of [1, -1]) for (const side of [1, -1]) {      // side: which way across the wall, end: which jamb
    let score = side === -out ? 1.5 : out ? -1.5 : 0;
    for (const t of [0.4, 0.75]) for (const k of [0.1, 0.45]) {
      const along = end * (d.w / 2 - k), across = side * (0.25 + t * 0.85);
      score += d.axis === 'x' ? free(d.x + along, d.z + across) : free(d.x + across, d.z + along);
    }
    if (!best || score > best.score + 1e-6) best = { score, end, side };
  }
  // leaf runs from the hinge (at `end`) towards the other jamb; yaw 0 points along +x, yaw PI/2 along -z
  const yaw = d.axis === 'x' ? (best.end > 0 ? Math.PI : 0) : (best.end > 0 ? Math.PI / 2 : -Math.PI / 2);
  const [px, pz] = [-Math.sin(yaw), -Math.cos(yaw)];             // where the leaf tip goes when turned by +90 degrees
  const dir = (d.axis === 'x' ? pz : px) * best.side > 0 ? 1 : -1;
  return { yaw, dir };
}
