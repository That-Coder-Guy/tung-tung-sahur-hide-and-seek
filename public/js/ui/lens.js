// The picture as pick.js wants to see it: made anew for every finger that lands and ten times a second for the signs.
import { raycast } from '../shared/physics.js';
import { rayFigure } from './pick.js';

const SEE = { skip: 'rail' }, FAR = 40;
/**
 * camera = the three.js camera after its last move (setViewOffset included), v = any Vector3 to work with, w, h = the canvas in CSS px,
 * body = the own figure { x, y, z, r, h }, or null while it is not drawn. -> view, see pick.js
 */
export function lensView({ camera, v, w, h, world, body = null }) {
  const eye = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  camera.updateMatrixWorld();
  return {
    w, h, eye,
    /** What is left of this picture when the camera has moved on: enough to say what a point of it showed. */
    keep() { const back = camera.projectionMatrixInverse.clone(), at = camera.matrixWorld.clone(); return { eye, far: () => FAR, ray(px, py) { v.set(px / w * 2 - 1, 1 - py / h * 2, 0.5).applyMatrix4(back).applyMatrix4(at); const d = [v.x - eye.x, v.y - eye.y, v.z - eye.z], l = Math.hypot(...d); return d.map(k => k / l); } }; },
    ray(px, py) { v.set(px / w * 2 - 1, 1 - py / h * 2, 0.5).unproject(camera); const d = [v.x - eye.x, v.y - eye.y, v.z - eye.z], l = Math.hypot(...d); return d.map(k => k / l); },
    project(x, y, z) { v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse); if (v.z > -0.05) return null; v.applyMatrix4(camera.projectionMatrix); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h }; },
    far: ([x, y, z]) => raycast(world, eye.x, eye.y, eye.z, x, y, z, FAR, SEE)?.dist ?? FAR,
    mine: dir => (body ? rayFigure(body, eye, dir) : Infinity),
  };
}
