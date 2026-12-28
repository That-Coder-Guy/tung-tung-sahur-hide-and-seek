// The visible environment of one level: assembles house, yard, props, lamps, sky and lights into a few draw calls.
//   buildWorld(THREE, level, quality) -> { group, update, setDamage, setBoards, doorPulse, spotShake, spotOpen, warmUp, warmUpAsync, detail, dispose, lightGrid, sky }
//   buildWorldAsync(THREE, level, quality) -> a promise of the same, worked out in slices so that the page stays responsive
// quality: 'high', or 'low' = the tier for phones: baked light only, the short shaders of lean.js, 128 pixel textures, simple geometry.
// Characters and effects follow by themselves when they get the world's lightGrid and the same quality.
import * as THREE from '../../vendor/three.module.min.js';
import { CELL, WALL_H, DOOR_H, WORLD, rng } from '../shared/constants.js';
import { LAYER as L, paintSurfaces } from './world-textures.js';
import { Geo, STRIDE } from './world-geo.js';
import { createMaterials, buildHalos } from './world-materials.js';
import { lightGridSteps, createNightLights } from './lighting.js';
import { surveyLevel, buildFloors, buildWalls, buildWindows, buildDoorFrames, buildCeilings, buildRoof, buildWallArt, outerSide } from './world-house.js';
import { buildGround, buildGrass, buildPond, buildFence, buildHedges } from './world-yard.js';
import { planLamps, buildLamps } from './world-lamps.js';
import { createDamage } from './world-damage.js';
import { createDebris, wallTest } from './world-debris.js';
import { buildRuins, buildRoofRuins } from './world-ruins.js';
import { buildProps } from './props.js';
import { createBoards } from './world-boards.js';
import { createSky } from './world-sky.js';
import { leanMaterial } from './lean.js';
import { createSeeker, createHider } from './characters.js';

const DOOR_OPEN = 1.6;         // radians
const CHUNK = 10;              // metres per culled piece of the static world
const SLICE_MS = 12;           // of building at a time in buildWorldAsync
const BUDGET_MS = 2;           // per frame for debris that waits to be thrown, and for rebuilding broken edges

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
  const high = quality !== 'low', group = new THREE.Group(), time = { value: 0 }, rnd = rng(level.seed ^ 0x7a3f), owned = [];
  const survey = surveyLevel(level), damage = createDamage(level), lamps = planLamps(level, survey, damage);
  yield;
  const lightGrid = yield* lightGridSteps(level, lamps);
  if (!high) lightGrid.lean = leanMaterial;
  yield* paintSurfaces(high ? 256 : 128);
  const mats = createMaterials(quality, lightGrid, time, damage);
  const halos = [], halo = (x, y, z, size, color, wander) => halos.push({ x, y, z, size, color, wander, tag: haloTag.tag }), haloTag = { tag: 0 };
  const mesh = (geometry, material, shadow = true) => {
    const m = new THREE.Mesh(geometry, material);
    m.customDepthMaterial = mats.depth;
    m.castShadow = shadow && high; m.receiveShadow = high; m.matrixAutoUpdate = false;
    owned.push(geometry); group.add(m);
    return m;
  };

  const solid = new Geo(131072, !high), glow = new Geo(8192, !high), glass = new Geo(1024), still = fn => { solid.cast = false; fn(); solid.cast = true; };
  damage.track(solid, glow, glass, haloTag);
  yield;
  buildWalls(solid, level, survey, damage);
  yield;
  buildCeilings(solid, level, damage);             // the shadow map holds faces that look away from the moon, so it is these that keep it out
  yield;
  buildFence(solid, level, rnd);
  buildHedges(solid, level, damage, rnd);
  yield;
  let water = null;
  still(() => {                                   // lies flat, stands indoors or is too small for its shadow to matter
    buildFloors(solid, level, survey);
    buildWindows(solid, glass, level, survey, damage, rnd);
    buildDoorFrames(solid, level, survey, damage);
    buildWallArt(solid, level, damage, rnd);
    buildLamps(solid, glow, halo, level, survey, damage, lamps);
    water = buildPond(solid, level, rnd);
  });
  yield;
  const props = buildProps(level, { g: solid, glow, halo, damage, material: mats.moving, leafy: mats.leaves, shadows: high });
  group.add(props.group);
  yield;

  if (water) mesh(water, mats.water, false).renderOrder = 1;
  const ruinMesh = material => { const m = mesh(new Geo(1).build(), material); owned.pop(); m.visible = false; return m; };
  const roofs = survey.buildings.map(b => {
    const g = new Geo(16384, !high);
    buildRoof(solid, g, b, survey, damage, rnd);
    const material = b.shed ? mats.shedRoof : mats.roof;
    return { building: b, material, mesh: mesh(g.build(), material), ruin: ruinMesh(material) };
  });
  yield;
  const chunks = solid.chunks(CHUNK).map(c => {
    const m = mesh(c.geometry, c.twoSided ? mats.leafy : mats.surface, c.casters > 0), chunk = { ...c, all: c.geometry.index.array.slice(), alive: Infinity, cast: c.casters };
    m.onBeforeShadow = () => c.geometry.setDrawRange(0, chunk.cast);
    m.onAfterShadow = () => c.geometry.setDrawRange(0, chunk.alive);
    return chunk;
  });
  /** Broken pieces are collapsed by the vertex shader at once; later this also takes their triangles out of the index buffer. */
  function trim(c) {
    const { index } = c.geometry, tags = c.geometry.attributes.aTag.data.array, out = index.array;
    let n = 0, cast = 0;
    for (let t = 0; t < c.all.length; t += 3) {
      const tag = tags[c.all[t] * STRIDE + STRIDE - 1];
      if (tag && damage.tagBroken(tag)) continue;
      out[n++] = c.all[t]; out[n++] = c.all[t + 1]; out[n++] = c.all[t + 2];
      if (t < c.casters) cast = n;
    }
    c.alive = n; c.cast = cast; c.geometry.setDrawRange(0, n); index.needsUpdate = true;
  }
  yield;
  const ground = buildGround(level, survey);
  mesh(ground.lawn, mats.surface, false).renderOrder = 2;       // after what stands on it, before the sky
  if (ground.path) mesh(ground.path, mats.ground, false).renderOrder = 2;
  if (glow.n) mesh(glow.build(), mats.glow, false);
  if (glass.n) mesh(glass.build(), mats.glass, false).renderOrder = 2;
  yield;
  const grass = buildGrass(level, survey, mats.grass, quality, rnd);
  yield;
  for (const m of grass.meshes) { m.receiveShadow = high; group.add(m); owned.push(m.geometry, m); }

  for (let i = 0; i < (high ? 34 : 14); i++) {    // fireflies over the lawn
    const x = 1.5 + rnd() * (WORLD - 3), z = 1.5 + rnd() * (WORLD - 3);
    if (survey.comp[Math.floor(x / CELL) + Math.floor(z / CELL) * level.size] < 0) halo(x, 0.5 + rnd() * 1.1, z, 0.13, [0.75, 0.95, 0.25], 0.7);
  }
  const halosMesh = buildHalos(halos, mats.halo);
  owned.push(halosMesh.geometry); group.add(halosMesh);

  const doors = createDoors(level, survey, mats.moving, high);
  group.add(doors.group);
  yield;
  const sky = createSky(level.seed, time, !high), lights = createNightLights(quality);
  group.add(sky.group, lights.group);
  props.update(0); doors.update(0, [], () => false);
  damage.seal();
  yield;

  const paintOf = i => { for (const d of [1, -1, level.size, -level.size]) if (level.roomId[i + d] >= 0) return survey.roomPaint(level.roomId[i + d]).bands.at(-1)[2]; return survey.paint.wall; };
  const inShed = piece => !!survey.buildings[survey.comp[piece.cells[0]]]?.shed;
  const debris = createDebris(mats.moving, { high, blocked: wallTest(level, damage), looks: {
    propType: p => level.props[p.prop].type,
    wall: p => (inShed(p) ? [['#a4714d', '#80624c', '#b98d62'], 9, [], 0, 1] : [['#b8705a', '#a86350', '#c4826a', '#eadcc6', survey.paint.wall], 13, ['#efe3cf', paintOf(p.cells[0])], 5, 0.12]),
    window: p => [[inShed(p) ? '#a4714d' : survey.paint.wall, '#f3e6cf', '#b8705a'], 8, ['#cfe4ff', '#a9d4ff', survey.paint.shutter], 11, 0.5],
    door: p => [[level.doors[p.door].exterior ? survey.paint.door : '#cf925a', '#f3e6cf'], 10, ['#cf925a'], 3, 0.85],
    hedge: () => [['#5a4232'], 3, ['#3d7444', '#4f8f4a', '#74b556'], 18, 1],
    roof: p => [[inShed(p) ? '#77808f' : survey.paint.roof, '#8d6a52', '#a97c58'], 7, [inShed(p) ? '#8b6547' : '#fbeedb', inShed(p) ? '#77808f' : survey.paint.roof], 4, 0.5],
  } });
  group.add(debris.group);
  const boards = createBoards(level, survey, damage, mats.moving, debris, high);
  group.add(boards.group);
  const ruin = ruinMesh(mats.surface);
  const spend = (ms, work) => { const end = performance.now() + ms; do if (work()) return true; while (performance.now() < end); return false; };      // true = finished
  let started = false, stale = false, ruinJob = null, relight = 0, waiting = [], untrimmed = [], odd = false;
  const swap = (m, g) => { m.geometry.dispose(); m.geometry = g.build(); m.visible = g.n > 0; };
  function* rebuildRuins() {
    const g = new Geo(4096, !high), tops = roofs.map(() => new Geo(1024, !high));
    yield* buildRuins(g, level, survey, damage);
    for (const [i, r] of roofs.entries()) yield* buildRoofRuins(tops[i], r.building, damage);
    swap(ruin, g); roofs.forEach((r, i) => swap(r.ruin, tops[i]));
  }
  const rebake = now => lightGrid.rebake(lamps.filter(l => !damage.tagBroken(l.tag)), { gone: damage.gone, roofGone: damage.roofGone, propGone: id => damage.isBroken(damage.prop[id]) }, now);
  function setDamage(next, origin = null) {
    if (!next) return;
    const change = damage.apply(next), silent = !started;
    started = true;
    if (!change) return;
    if (change.healed) { debris.clear(); waiting = []; }
    boards.settle(change.healed);
    for (const p of damage.pieces) {
      const broken = damage.isBroken(p.id);
      if (p.kind === 'prop') props.setBroken(p.prop, broken);
      if (p.kind === 'door') doors.setBroken(p.door, broken);
      if (change.healed && broken) debris.burst(p, null, { silent: true });
    }
    if (silent) for (const id of change.broken) debris.burst(damage.pieces[id], null, { silent });
    else if (!change.healed) for (const [ids, chips] of [[change.broken, false], [change.cracked, true]]) for (const id of ids) waiting.push(() => debris.burst(damage.pieces[id], origin, { chips }));
    if (silent || change.healed) { for (const _ of rebuildRuins()); ruinJob = null; stale = false; chunks.forEach(trim); untrimmed = []; rebake(true); } else if (change.broken.length) { stale = true; relight = 0.5; }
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
  /** Draws everything there is (or in `only`), however hidden, far away or empty, into one pixel. */
  function expose(renderer, scene, camera, only = scene) {
    const seen = [], view = renderer.getViewport(new THREE.Vector4()), gl = renderer.getContext();
    scene.add(extras.group);
    const wanted = new Set(); only.traverse(o => wanted.add(o));
    scene.traverse(o => {
      seen.push([o, o.visible, o.frustumCulled, o.count, o.geometry?.instanceCount]);
      o.visible = wanted.has(o) || !o.geometry; o.frustumCulled = false;
      if (o.count === 0) o.count = 1;
      if (o.geometry?.instanceCount === 0) o.geometry.instanceCount = 1;
    });
    renderer.setViewport(0, 0, 1, 1); renderer.render(scene, camera); renderer.setViewport(view);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));         // waits here instead of in the first real frame
    for (const [o, visible, culled, count, instances] of seen) {
      o.visible = visible; o.frustumCulled = culled;
      if (count !== undefined) o.count = count;
      if (instances !== undefined) o.geometry.instanceCount = instances;
    }
    extras.group.removeFromParent();
  }

  const roofOf = v => v && survey.comp[Math.floor(v.x / CELL) + Math.floor(v.z / CELL) * level.size];
  return {
    group, lightGrid, sky: sky.group, moon: lights.moon,
    /** 0..1, may change at any time without a rebuild: less than 1 thins out the grass and redraws the shadow map every other frame. */
    detail: 1,
    /**
     * dt in seconds. The clock argument is unused: animation time is accumulated from dt.
     * building = [[opening index, share of its planks that is up, 0..1], ...] while someone nails (0 to 1) or pries (1 to 0).
     */
    update(dt, _t, { doors: open = [], camera, focus, building } = {}) {
      time.value += dt;
      // a shock wave breaks something every tick, so all of its follow-up work is spread over frames
      if (waiting.length) spend(BUDGET_MS, () => { waiting.shift()(); return !waiting.length; });
      if (stale && !ruinJob) { ruinJob = rebuildRuins(); stale = false; }
      if (ruinJob && spend(BUDGET_MS, () => ruinJob.next().done)) ruinJob = null;
      props.update(dt); boards.update(dt, building); doors.update(dt, open, boards.holds); debris.update(dt); lightGrid.update();
      if (relight > 0 && (relight -= dt) <= 0) { rebake(false); untrimmed = [...chunks]; }       // once things have settled
      if (untrimmed.length) trim(untrimmed.pop());
      // A roof is lifted off only while someone looks down into its building. It keeps casting its shadow.
      const cam = camera?.position, inCam = cam ? roofOf(cam) : -1, inFocus = focus ? roofOf(focus) : -1;
      for (const r of roofs) {
        const above = cam && cam.y > WALL_H - 0.05, hide = !!above && (r.building.id === inFocus || r.building.id === inCam && cam.y < (r.building.peak?.[1] ?? 0) + 0.5);
        r.material.colorWrite = r.material.depthWrite = !hide;
      }
      if (cam) grass.update(cam, this.detail);
      const { shadow } = lights.moon;
      shadow.autoUpdate = this.detail >= 1; odd = !odd;
      if (odd) shadow.needsUpdate = true;
    },
    /**
     * Uploads every buffer and texture and links every shader, hidden and off-screen things included, by drawing two frames
     * into a single pixel of the canvas. Call it behind the loading screen, after the group and the effects were added to the
     * scene. One Sahur and one kid stay in memory from then on, never shown, so that nothing has to be prepared when the real
     * ones appear, fade or are caught. After a lost WebGL context, call it again.
     */
    warmUp(renderer, scene, camera) {
      dress(1); expose(renderer, scene, camera);
      dress(0.5); expose(renderer, scene, camera, extras.group);
    },
    /** The same, but the shaders are translated in the background where the browser can (Chrome, Safari). */
    async warmUpAsync(renderer, scene, camera) {
      for (const alpha of [1, 0.5]) {
        dress(alpha);
        scene.add(extras.group); const ready = renderer.compileAsync(scene, camera); extras.group.removeFromParent();
        await ready;
        if (gone) return;
      }
      this.warmUp(renderer, scene, camera);
    },
    /**
     * damage = Uint8Array of DAMAGE per piece (shared/breakables.js), origin = { x, z } the pieces fly away from.
     * Idempotent; the first call only shows the state, later ones throw debris.
     */
    setDamage,
    /**
     * boards = Uint8Array of hits left per opening (shared/breakables.js getOpenings), origin = { x, z } of the blow, or null
     * when planks are pulled off by hand. Same contract as setDamage; call it after setDamage when both change.
     */
    setBoards(next, origin = null) { if (next) waiting.push(...boards.set(next, origin)); },
    doorPulse: doors.pulse, spotShake: props.shake, spotOpen: props.open,
    dispose() {
      gone = true;
      group.removeFromParent();
      extras?.cast.forEach(c => c.dispose());
      for (const o of owned) o.dispose();
      for (const m of [ruin, ...roofs.map(r => r.ruin)]) m.geometry.dispose();
      props.dispose(); doors.dispose(); debris.dispose(); boards.dispose(); damage.dispose(); sky.dispose(); lights.dispose(); mats.dispose(); lightGrid.dispose();
    },
  };
}

/** Swinging door leaves: two instanced meshes (panelled inner doors, painted outer doors). */
function createDoors(level, survey, material, high) {
  const group = new THREE.Group(), meshes = [], H = DOOR_H - 0.02;
  const leafs = level.doors.map(d => {
    const { yaw, dir } = hinge(level, survey, d), half = d.w / 2;
    // local leaf: hinge at the origin, leaf along +x
    const base = new THREE.Matrix4().makeRotationY(yaw).setPosition(d.x - Math.cos(yaw) * half, 0.012, d.z + Math.sin(yaw) * half);
    return { base, dir, angle: 0, speed: 0, pulse: 0, moving: true, broken: false, door: d };
  });
  for (const exterior of [false, true]) {
    const items = leafs.filter(l => l.door.exterior === exterior);
    if (!items.length) continue;
    const g = new Geo(1024, !high), w = 0.98, c = 0.5;
    g.paint('#ffffff', exterior ? L.PLANKS : L.GRAIN); g.box(c, 0, 0, w, H, 0.055, 0.012);
    g.paint([0.82, 0.8, 0.78], L.GRAIN);
    for (const s of [-1, 1]) {
      if (exterior) {
        for (const y of [0.18, 1.02, 1.95]) g.box(c, y, s * 0.032, 0.9, 0.12, 0.022, 0.008);
        g.at(c, 1.52, s * 0.03, { rx: s * Math.PI / 2 }, () => { g.paint('#f3e6cf'); g.cyl(0, 0, 0, 0.19, 0.19, 0.02, 18); g.paint('#ffcf7a'); g.cyl(0, 0.008, 0, 0.15, 0.15, 0.016, 18); });
        g.paint('#f3e6cf'); g.box(c, 1.37, s * 0.052, 0.022, 0.3, 0.012, 0.003); g.box(c, 1.509, s * 0.052, 0.3, 0.022, 0.012, 0.003); g.paint([0.82, 0.8, 0.78], L.GRAIN);
      } else for (const [y, h] of [[0.16, 0.72], [1.06, 0.98]]) for (const x of [0.29, 0.71]) g.box(x, y, s * 0.024, 0.3, h, 0.025, 0.012);
    }
    g.paint('#e3b354');
    for (const s of [-1, 1]) { g.at(0.9, 1.02, s * 0.028, { rx: s * Math.PI / 2 }, () => g.cyl(0, 0, 0, 0.035, 0.03, 0.02, 10)); g.ball(0.9, 1.02, s * 0.075, 0.034, 0.034, 0.03, 9); }
    for (const y of [0.25, 1.9]) g.cyl(0.0, y, 0, 0.022, 0.022, 0.12, 6);
    const mesh = new THREE.InstancedMesh(g.build(), material, items.length), paint = new THREE.Color();
    items.forEach((l, i) => { l.mesh = mesh; l.index = i; mesh.setColorAt(i, paint.set(exterior ? survey.paint.door : i % 3 === 1 ? '#f2dfbf' : '#cf925a')); });
    mesh.castShadow = high && exterior; mesh.receiveShadow = high; mesh.frustumCulled = false;
    group.add(mesh); meshes.push(mesh);
  }
  const turn = new THREE.Matrix4();
  return {
    group,
    /** held(door) = boards keep it shut. */
    update(dt, open, held) {
      for (const l of leafs) {
        const target = open[l.door.id] && !held(l.door.id) ? DOOR_OPEN : 0;
        if (!l.moving && l.angle === target) continue;
        // critically damped swing, plus a rattle after a pulse
        for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 60) { const h = Math.min(left, 1 / 60); l.speed += ((target - l.angle) * 190 - l.speed * 22) * h; l.angle += l.speed * h; }
        l.pulse = Math.max(0, l.pulse - dt * 2.4);
        if (Math.abs(l.angle - target) < 0.002 && Math.abs(l.speed) < 0.02 && !l.pulse) { l.angle = target; l.speed = 0; l.moving = false; } else l.moving = true;
        const a = l.dir * (Math.max(0, l.angle) + Math.sin(l.pulse * 26) * l.pulse * 0.07);
        turn.makeRotationY(a).premultiply(l.base);
        if (l.broken) turn.makeScale(0, 0, 0);
        l.mesh.setMatrixAt(l.index, turn); l.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    setBroken(id, on) { const l = leafs[id]; if (l.broken !== on) { l.broken = on; l.moving = true; } },
    pulse(id) { const l = leafs[id]; if (l) { l.pulse = 1; l.moving = true; } },
    dispose() { for (const m of meshes) { m.geometry.dispose(); m.dispose(); } },
  };
}

/** Pick hinge side and swing direction with the most room: into rooms rather than outdoors, away from furniture and walls. */
function hinge(level, survey, d) {
  const N = level.size, out = d.exterior ? outerSide(survey, d) : 0;
  const free = (x, z) => { const i = Math.floor(x / CELL) + Math.floor(z / CELL) * N; return level.walkable[i] ? 1 : level.struct[i] === 0 ? 0.3 : 0; };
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
