// Test page of the destruction: ?q=high|low&seed=0 (0 = the small test house, otherwise a generated one)&live to walk about: click = blow, r = slam.
import * as THREE from '../../public/vendor/three.module.min.js';
import { generateLevel } from '../../public/js/shared/level.js';
import { Ruin, hitCode, slamCode, SLAM_MM } from '../../public/js/shared/fracture.js';
import { setupRenderer, createNightLights } from '../../public/js/render/lighting.js';
import { createWreck } from '../../public/js/render/wreck.js';
import { createBoards } from '../../public/js/render/world-boards.js';
import { testLevel } from './room.js';
import { buildStub } from './stub-world.js';

const Q = new URLSearchParams(location.search), quality = Q.get('q') ?? 'high', low = quality === 'low', seed = +(Q.get('seed') ?? 0);
const renderer = new THREE.WebGLRenderer({ antialias: !low, preserveDrawingBuffer: true }); document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.05, 120), level = seed ? generateLevel(seed) : testLevel(), ruin = new Ruin(level), { pieces } = ruin;
const size = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }; size(); onresize = size;
setupRenderer(THREE, renderer, scene, quality); const lights = createNightLights(quality); scene.add(lights.group); if (Q.has('day')) { scene.fog = null; renderer.toneMappingExposure *= 1.7; }
const stub = buildStub(THREE, level, ruin, quality); scene.add(stub.group);
const wreck = createWreck(THREE, { level, ruin, mats: stub.mats, lightGrid: stub.grid, quality, paintOf: stub.looks.paintOf, postPaint: stub.looks.postPaint, roofPaint: stub.looks.roofPaint }); scene.add(wreck.group);
const boards = createBoards(level, stub.mats.moving ?? stub.mats.surface, { ruin, wreck, high: !low }); scene.add(boards.group);
wreck.onSwap = (_, ids) => stub.hide(ids, wreck);
let slam = null; const ticks = [], parts = [0, 0, 0], show = c => { const t = performance.now(); wreck.change(ruin, c); boards.settle(ruin, c.fresh); parts[1] = performance.now() - t; stub.leaves(ruin); };
function tick(dt) {
  const t0 = performance.now(); stub.time.value += dt; parts.fill(0);
  if (slam) { slam.r = Math.min(SLAM_MM / 1000, slam.r + dt * 12); const c = ruin.slamTo(slam.code, slam.r); parts[0] = performance.now() - t0; if (c.touched.size || c.broken.length) show(c); if (slam.r >= SLAM_MM / 1000) slam = null; }
  const t1 = performance.now(); wreck.update(dt, { eye: camera.position, visible: self.visible }); boards.update(dt); parts[2] = performance.now() - t1; ticks.push(performance.now() - t0);
}
/** Ray against what is left. */
function aim(x, y, z, dx, dy, dz) {
  let best = null, t = 40; const solidAt = (p, X, Y, Z) => (p.kind === 'wall' || p.kind === 'slab' ? ruin.holdsAt(p, X, Y, Z) : !ruin.isGone(p.id));
  for (const p of pieces) { const b = p.box; let a = 0, e = t; for (const [o, d, lo, hi] of [[x, dx, b.x0, b.x1], [y, dy, b.y0, b.y1], [z, dz, b.z0, b.z1]]) { if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) e = -1; continue; } const u = (lo - o) / d, v = (hi - o) / d; a = Math.max(a, Math.min(u, v)); e = Math.min(e, Math.max(u, v)); } for (let s = a + 0.001; s < e; s += 0.02) if (solidAt(p, x + dx * s, y + dy * s, z + dz * s)) { t = s; best = p; break; } }
  return best && { p: best, t };
}
let last = performance.now();
window.T = {
  ruin, pieces, wreck, renderer, scene, THREE, camera, level, stub, ticks, parts, boards,
  look(x, y, z, a, b, c) { camera.position.set(x, y, z); camera.lookAt(a, b, c); },
  hit(x, y, z, a, b, c) { const d = Math.hypot(a - x, b - y, c - z), D = [(a - x) / d, (b - y) / d, (c - z) / d], h = aim(x, y, z, ...D); if (!h) return 'nothing'; const { p, t } = h, ch = ruin.hit(hitCode(p, x + D[0] * t, y + D[1] * t, z + D[2] * t, x, y, z)); show(ch); return `${p.kind} ${p.core ?? ''} ${p.id} out ${ch.out.length} broken ${ch.broken.length}`; },
  slam(x, z, k = 0) { slam = { code: slamCode(pieces, x, z, k), r: 0 }; },
  run(s, step = 1 / 60) { for (let t = 0; t < s; t += step) tick(step); return wreck.stats; },
  render() { renderer.render(scene, camera); return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }, done: true,
};
if (Q.has('live')) { T.look(17.5, 1.6, 21.8, 18, 1.2, 17); renderer.setAnimationLoop(() => { const n = performance.now(); tick(Math.min(0.05, (n - last) / 1000)); last = n; T.render(); }); addEventListener('click', e => { const v = new THREE.Vector3(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2, 0.5).unproject(camera), c = camera.position; console.log(T.hit(c.x, c.y, c.z, v.x, v.y, v.z)); }); addEventListener('keydown', e => { const f = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0); camera.getWorldDirection(f); if (e.key === 'w') camera.position.addScaledVector(f, 0.3); if (e.key === 's') camera.position.addScaledVector(f, -0.3); if (e.key === 'a') camera.rotateOnWorldAxis(up, 0.15); if (e.key === 'd') camera.rotateOnWorldAxis(up, -0.15); if (e.key === 'r') T.slam(camera.position.x, camera.position.z, Math.floor(camera.position.y / 3)); }); }
