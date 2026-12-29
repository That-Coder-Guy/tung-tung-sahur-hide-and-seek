// Test page of the house. ?seed=1&q=low|high&live : with live, fly with WASD QE and the mouse. window.T for scripts (shot.cjs).
import * as THREE from '../../public/vendor/three.module.min.js';
import { generateLevel } from '../../public/js/shared/level.js';
import { Ruin } from '../../public/js/shared/fracture.js';
import * as F from '../../public/js/shared/fracture.js';
import * as W from '../../public/js/render/world.js';
import { setupRenderer } from '../../public/js/render/lighting.js';
import { spaceAt } from '../../public/js/render/storeys.js';

const Q = new URLSearchParams(location.search), seed = +(Q.get('seed') ?? 1), quality = Q.get('q') ?? 'high', canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', preserveDrawingBuffer: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 400);
renderer.setSize(innerWidth, innerHeight, false); setupRenderer(THREE, renderer, scene, quality);
const t0 = performance.now(), level = generateLevel(seed), t1 = performance.now();
let longest = 0, last = performance.now();
const world = await W.buildWorldAsync(THREE, level, quality, () => { const n = performance.now(); longest = Math.max(longest, n - last); last = n; });
const t2 = performance.now(); scene.add(world.group);
let ruin = new Ruin(level); world.setRuin(ruin, ruin.sync([]));
const T = window.T = {
  THREE, F, level, world, scene, camera, renderer, ruin, spaceAt, doors: [], building: [], searching: [], focus: null, build: { level: Math.round(t1 - t0), world: Math.round(t2 - t1), longest: Math.round(longest) },
  at(x, y, z, tx, ty, tz, fov = 62) { camera.position.set(x, y, z); camera.fov = fov; camera.updateProjectionMatrix(); camera.lookAt(tx, ty, tz); camera.updateMatrixWorld(); T.focus = null; },
  step(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) world.update(dt, 0, { doors: T.doors, camera, focus: T.focus, building: T.building, searching: T.searching }); },
  render(n = 3) { T.step(n); renderer.info.reset(); renderer.render(scene, camera); const i = renderer.info.render; return { tris: i.triangles, calls: i.calls, ...world.stats }; },
  /** Looks at box i as somebody does who comes into the room; back = metres in front of it, side = to the right of it. */
  box(i, back = 1.9, side = 0.8, up = 1.5, fov = 50) { const b = world.boxes.boxes[i], s = Math.sin(b.yaw), c = Math.cos(b.yaw), k = b.type === 'car' ? -1.6 : 1; back = back * k; T.at(b.x - s * back + c * side, b.y + up, b.z - c * back - s * side, b.x, b.y + Math.min(0.75, b.h * 0.5), b.z, fov); T.focus = { x: camera.position.x, y: b.y, z: camera.position.z }; return b; },
  open(...list) { world.setOpened(world.boxes.boxes.map(b => list.includes(b.index)), false); },
  sync(log) { world.setRuin(ruin, ruin.sync(log ?? ruin.log)); },
  hits(list, dt = 0.4) { for (const h of list) { ruin.hit(...h); } },
  done: true,
};
if (Q.has('live')) {
  const keys = {}, label = document.getElementById('t'); let yaw = 0.8, pitch = -0.2; camera.position.set(4, 4, 38);
  addEventListener('keydown', e => { keys[e.code] = 1; if (e.code === 'KeyO') T.doors = level.doors.map(() => !T.doors[0]); }); addEventListener('keyup', e => { keys[e.code] = 0; }); canvas.onclick = () => canvas.requestPointerLock(); addEventListener('mousemove', e => { if (document.pointerLockElement) { yaw -= e.movementX * 0.003; pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.003)); } });
  let was = performance.now(); (function loop() { requestAnimationFrame(loop); const n = performance.now(), dt = Math.min(0.1, (n - was) / 1000); was = n; const v = (keys.ShiftLeft ? 8 : 3) * dt, f = (keys.KeyW ?? 0) - (keys.KeyS ?? 0), r = (keys.KeyD ?? 0) - (keys.KeyA ?? 0); camera.position.x += (-Math.sin(yaw) * f + Math.cos(yaw) * r) * v; camera.position.z += (-Math.cos(yaw) * f - Math.sin(yaw) * r) * v; camera.position.y += ((keys.KeyE ?? 0) - (keys.KeyQ ?? 0)) * v; camera.rotation.set(pitch, yaw, 0, 'YXZ'); camera.updateMatrixWorld(); const s = T.render(1); label.textContent = JSON.stringify({ ...s, ms: Math.round(dt * 1000) }); })();
}
