// Camera rig: third person with wall collision, first person, the view out of a hiding spot, and the title/lobby drift.
import { ROLE, SILL_H, WINDOW_TOP, fwd, clamp, angDiff } from './shared/constants.js';
import { raycast } from './shared/physics.js';

const NEAR_PAD = 0.22;                    // keep this far off surfaces so the near plane never cuts them
const SPOT_LOOK = 1.75;                   // radians the player may turn away from the opening

export class CameraRig {
  constructor(camera, { reducedMotion = false } = {}) {
    this.camera = camera;
    this.still = reducedMotion;
    this.windows = [];                    // level.windows that are still whole: they stop the camera although rays pass
    this.firstPerson = false;
    this.dist = 3;
    this.baseFov = 66;
    this.shakeAmp = 0;
    this.crouchK = 0;                     // smoothed 0..1 so ducking does not snap the view
    this.bob = 0;
    this.yaw = 0;
  }

  shake(amount) { if (!this.still) this.shakeAmp = Math.max(this.shakeAmp, amount); }
  cut() { this.dist = 0.6; }

  /** Follow an actor-like { x, y, z, crouch } of the given role. Returns true when the camera sits inside the head. */
  follow(world, target, role, yaw, pitch, dt, { sprinting = false, moving = false, firstPerson = this.firstPerson } = {}) {
    const R = ROLE[role], cam = this.camera;
    this.crouchK += ((target.crouch ? 1 : 0) - this.crouchK) * Math.min(1, dt * 12);
    const eye = R.eye + (R.crouchEye - R.eye) * this.crouchK, [fx, fz] = fwd(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    this.setFov(sprinting && !this.still ? 5 : 0, dt);
    this.yaw = yaw;
    let x = target.x, y = target.y + eye, z = target.z;
    if (firstPerson) {
      if (!this.still && moving) { this.bob += dt * (sprinting ? 13 : 9); y += Math.sin(this.bob) * 0.022; }
      x += fx * 0.1; z += fz * 0.1;
    } else {
      // shoulder offset, then pull back along the view until something solid is in the way
      const tall = role === 'seeker', side = tall ? 0.5 : 0.32, want = tall ? 3.1 : 2.7, rx = Math.cos(yaw), rz = -Math.sin(yaw);
      y += tall ? 0.12 : 0.28 - 0.1 * this.crouchK;
      const free = this.probe(world, x, y, z, rx, 0, rz, side);
      x += rx * free; z += rz * free;
      const dx = -fx * cp, dy = -sp, dz = -fz * cp, room = this.probe(world, x, y, z, dx, dy, dz, want);
      this.dist = room < this.dist ? room : this.dist + (room - this.dist) * Math.min(1, dt * 5);
      x += dx * this.dist; y += dy * this.dist; z += dz * this.dist;
      y = Math.max(0.15, y);
    }
    this.place(x, y, z, yaw, pitch, dt);
    return firstPerson || this.dist < 0.75;
  }

  /** Peek out of a hiding spot. Clamps the input yaw to the opening and returns the clamped value. */
  peek(spot, yaw, pitch, dt) {
    const dx = spot.exit.x - spot.x, dz = spot.exit.z - spot.z, len = Math.hypot(dx, dz) || 1, b = spot.box;
    const out = Math.atan2(-dx, -dz), ex = dx / len, ez = dz / len;
    yaw = out + clamp(angDiff(yaw, out), -SPOT_LOOK, SPOT_LOOK);
    const reach = Math.min(ex ? (b.x1 - b.x0) / 2 / Math.abs(ex) : 9, ez ? (b.z1 - b.z0) / 2 / Math.abs(ez) : 9) + 0.08;
    const top = b.y1 - b.y0, y = spot.type === 'bed' ? 0.34 : clamp(top * 0.72, 0.5, 1.15);
    this.setFov(4, dt);
    this.yaw = yaw;
    this.place(spot.x + ex * reach, y, spot.z + ez * reach, yaw, clamp(pitch, -0.7, 0.8), dt);
    return yaw;
  }

  /** Slow drift for the title and lobby: position orbits a little around `from`, always looking at `at`. */
  drift(from, at, t, dt) {
    const k = this.still ? 0 : 1, x = from.x + Math.sin(t * 0.00016) * 0.7 * k, y = from.y + Math.sin(t * 0.00023) * 0.16 * k, z = from.z + Math.cos(t * 0.00013) * 0.5 * k;
    const dx = at.x - x, dy = at.y - y, dz = at.z - z;
    this.setFov(-14, dt);
    this.yaw = Math.atan2(-dx, -dz);
    this.place(x, y, z, this.yaw, Math.atan2(dy, Math.hypot(dx, dz)), dt);
  }

  probe(world, x, y, z, dx, dy, dz, max) {
    let dist = raycast(world, x, y, z, dx, dy, dz, max + NEAR_PAD)?.dist ?? Infinity;
    for (const w of this.windows) {
      const [off, dir, along, slide] = w.axis === 'x' ? [w.z - z, dz, x - w.x, dx] : [w.x - x, dx, z - w.z, dz], d = off / dir - 0.25 / Math.abs(dir);
      if (Math.abs(off) < 0.4 || !(d > 0) || d >= dist) continue;            // standing in the opening, or looking away from it
      const h = y + dy * d;
      if (Math.abs(along + slide * d) < w.w / 2 && h > SILL_H && h < WINDOW_TOP) dist = d;
    }
    return clamp(dist - NEAR_PAD, 0, max);
  }

  /** Portrait screens get a wider vertical field of view, otherwise nothing fits next to the character. */
  setFov(extra, dt) {
    const cam = this.camera, base = this.baseFov + (cam.aspect < 1 ? 8 : 0) + extra;
    if (Math.abs(cam.fov - base) > 0.05) { cam.fov += (base - cam.fov) * Math.min(1, dt * 7); cam.updateProjectionMatrix(); }
  }

  place(x, y, z, yaw, pitch, dt) {
    this.shakeAmp *= Math.exp(-dt * 7);
    const s = this.shakeAmp, j = () => (Math.random() - 0.5) * s;
    this.camera.position.set(x + j() * 0.3, y + j() * 0.3, z + j() * 0.3);
    this.camera.rotation.set(pitch + j() * 0.12, yaw + j() * 0.12, j() * 0.1, 'YXZ');
  }
}
