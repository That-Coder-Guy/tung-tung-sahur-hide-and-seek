// One generated house in which any bay can be brought into any stage: sag-look.html?seed=3&q=low. Needs a server whose root is public/ and which also
// serves /tests/. Everything is driven through window.T; time only runs in T.run(), so pictures of a fall can be taken as slowly as one likes.
import * as THREE from '/vendor/three.module.min.js';
import { getLevel } from '/js/shared/level.js';
import { STOREY_H, ROLE } from '/js/shared/constants.js';
import { hitCode, slamCode, CODES } from '/js/shared/fracture.js';
import { buildWorldAsync } from '/js/render/world.js';
import { setupRenderer } from '/js/render/lighting.js';
import { CameraRig } from '/js/camera.js';
import { makeWorld, applyChange } from '/js/shared/physics.js';

const q = new URLSearchParams(location.search), quality = q.get('q') ?? 'high', level = getLevel(+(q.get('seed') ?? 3)), canvas = document.querySelector('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', preserveDrawingBuffer: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.06, 140);
renderer.setSize(innerWidth, innerHeight, false); setupRenderer(THREE, renderer, scene, quality); renderer.info.autoReset = false;
const world = await buildWorldAsync(THREE, level, quality), room = makeWorld(level), { ruin } = room, rig = new CameraRig(camera); scene.add(world.group);
const doors = level.doors.map(() => false); let focus = null, times = [], wave = null, live = false, clock = 0; const due = new Map();
const show = c => { applyChange(room, c); world.setRuin(ruin, c); return { snapped: c.snapped ?? [], out: c.out.length }; };
const T = window.T = {
  THREE, level, world, ruin, room, scene, camera, renderer, rig, show, get times() { return times; },
  bays: () => world.sag.bays.map(b => ({ id: b.id, storey: b.storey, n: b.n, rect: b.rect, box: b.box, hall: !!b.hall, plates: b.plates?.length, phase: ruin.phase(b.id), strain: ruin.strain(b.id) })),
  /** Blows on a bay from below, at places far enough apart that no hole opens. */
  beat(id, blows) {
    const b = world.sag.bays[id], N = level.size, by = new Map(ruin.log.map(n => [n % CODES, n])); let k = 0;
    for (let i = 0; i < blows; i++) { const c = b.cells[(k * 37 + 11) % b.cells.length]; k = (k + 1) % Math.max(1, Math.ceil(blows / 6)); const x = (c % N) / 2 + 0.25, z = Math.floor(c % (N * N) / N) / 2 + 0.25, p = ruin.pieces.find(p => p.kind === 'slab' && p.storey === b.storey && p.cells.some(v => v % (N * N) === c % (N * N))); const code = ruin.aim(hitCode(p, x, b.storey * STOREY_H - 0.3, z, x, b.storey * STOREY_H - 2, z)); by.set(code, by.has(code) ? by.get(code) + CODES : code); }
    const out = show(ruin.sync([...by.values()])); return { ...out, strain: ruin.strain(id), phase: ruin.phase(id) };
  },
  slam: (x, z, storey = 0) => show(ruin.slamTo(slamCode(ruin.pieces, x, z, storey), 9)),
  /** A slam whose wave runs on in run(), 13 m/s; and what gives way then falls when its time is up, as in a match. */
  wave(x, z, storey = 0) { wave = { code: slamCode(ruin.pieces, x, z, storey), r: 0, t: clock }; world.slam?.({ x, z, y: storey * STOREY_H, storey, age: 0 }); live = true; }, set live(v) { live = v; },
  snap: id => show(ruin.snap(id)), overdue: () => ruin.overdue(),
  look(x, y, z, tx, ty, tz, fov = 66) { focus = null; camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); },
  /** The follow camera of the game behind somebody. */
  follow(role, x, y, z, yaw, pitch = 0) { focus = { x, y, z }; for (let i = 0; i < 40; i++) rig.follow(room, { x, y, z }, role, yaw, pitch, 1 / 30); },
  run(seconds, step = 1 / 60) { for (let t = 0; t < seconds - 1e-6; t += step) { const t0 = performance.now(); clock += step;
    if (wave) { wave.r += step * 13; const c = ruin.slamTo(wave.code, Math.min(9, wave.r)); if (c.touched.size || c.fallen.length) show(c); if (wave.r > 9) wave = null; }
    if (live) for (const b of ruin.overdue()) { if (!due.has(b) && world.sag.left(b) < 99) due.set(b, clock + Math.max(world.sag.left(b), 0.1)); if (clock >= due.get(b)) { due.delete(b); show(ruin.snap(b)); break; } }
    world.update(step, 0, { doors, camera, focus }); times.push(performance.now() - t0); } },
  draw() { renderer.info.reset(); const t0 = performance.now(); renderer.render(scene, camera); return { ms: performance.now() - t0, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; },
};
world.setRuin(ruin, { ...ruin.sync([]), fresh: true }); T.follow('hider', level.hiderSpawns?.[0]?.x ?? 20, 0, level.hiderSpawns?.[0]?.z ?? 20, 0); T.run(0.2); T.draw(); T.done = true;
