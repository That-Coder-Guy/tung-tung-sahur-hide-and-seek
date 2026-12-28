// Camera rig: third person with wall collision, first person, the view out of a hiding spot, and the title/lobby drift.
import { ROLE, WORLD, SILL_H, WINDOW_TOP, fwd, clamp, angDiff } from './shared/constants.js';
import { raycast } from './shared/physics.js';

const NEAR_PAD = 0.22;                    // keep this far off surfaces so the near plane never cuts them
/** Over the shoulder, in metres: how far behind the eyes, to the right and above them; `upright` = what differs on a screen taller than wide. */
export const SHOULDER = {
  hider: { back: 1.35, side: 0.42, up: 0.2, upright: { back: 1.6, side: 0.31 } },
  seeker: { back: 1.9, side: 0.7, up: 0.08, upright: { side: 0.56 } },
  asleep: { back: 2.8, side: 0, up: 0.25 },
};
const CRAMPED = 1;                        // less room than this behind the player: the camera climbs
const SPOT_LOOK = 1.25;                   // radians the player may turn away from the opening

/** How far one can go from v in direction d before leaving the garden. */
const leeway = (v, d) => (d > 1e-6 ? (WORLD - 0.3 - v) / d : d < -1e-6 ? (0.3 - v) / d : Infinity);

export class CameraRig {
  constructor(camera, { reducedMotion = false } = {}) {
    this.camera = camera;
    this.still = reducedMotion;
    this.windows = [];                    // level.windows that are still whole: they stop the camera although rays pass
    this.firstPerson = false;
    this.dist = 3;
    this.baseFov = 66;
    this.shakeAmp = 0;
    this.rumbleAmp = 0;                   // dies away slowly, for the ground slam
    this.tilt = 0;                        // lying on the ground tips the picture
    this.crouchK = 0;                     // smoothed 0..1 so ducking does not snap the view
    this.squeeze = 0;                     // 0..1: no room beside the shoulder, so the camera looks over the cap
    this.lift = 0;                        // 0..1: with a wall right behind, the camera climbs and looks over the head
    this.bob = 0;
    this.yaw = 0;
  }

  shake(amount, rumble = 0) {
    if (this.still) return;
    this.shakeAmp = Math.max(this.shakeAmp, amount);
    this.rumbleAmp = Math.max(this.rumbleAmp, rumble);
  }
  cut() { this.dist = 0.6; }

  /** Follow an actor-like { x, y, z, crouch } of the given role. pull 0..1 widens the view, down = knocked over. Returns true when the camera sits inside the head. */
  follow(world, target, role, yaw, pitch, dt, { sprinting = false, moving = false, firstPerson = this.firstPerson, pull = 0, down = false, asleep = false } = {}) {
    const R = ROLE[role], cam = this.camera;
    this.crouchK += ((target.crouch ? 1 : 0) - this.crouchK) * Math.min(1, dt * 12);
    const eye = R.eye + (R.crouchEye - R.eye) * this.crouchK, [fx, fz] = fwd(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    this.setFov(this.still ? 0 : (sprinting ? 5 : 0) + pull * 14, dt);
    this.tilt += ((down && !this.still ? 0.3 : 0) - this.tilt) * Math.min(1, dt * (down ? 9 : 4));
    this.yaw = yaw;
    let x = target.x, y = target.y + eye, z = target.z;
    if (firstPerson) {
      if (!this.still && moving) { this.bob += dt * (sprinting ? 13 : 9); y += Math.sin(this.bob) * 0.022; }
      x += fx * 0.1; z += fz * 0.1;
    } else {
      // shoulder offset, then pull back along the view until something solid is in the way
      const tall = role === 'seeker', at = SHOULDER[asleep ? 'asleep' : role], { back: want, side: out, up } = cam.aspect < 1 ? { ...at, ...at.upright } : at, side = out * (1 - (tall ? 0.1 : 0.5) * this.lift), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      y += up - (tall ? 0 : 0.05 * this.crouchK);
      const free = this.probe(world, x, y, z, rx, 0, rz, side);
      x += rx * free; z += rz * free;
      const dx = -fx * cp, dy = -sp, dz = -fz * cp;
      const low = this.probe(world, x, y, z, dx, dy, dz, want), cramped = clamp((CRAMPED - low) * 1.4, 0, 1);
      this.lift += (cramped - this.lift) * Math.min(1, dt * 6);
      this.squeeze += ((side > 0 ? 1 - free / side : 0) - this.squeeze) * Math.min(1, dt * 8);
      y += this.probe(world, x, y, z, 0, 1, 0, Math.max((tall ? 0.45 : 0.6) * this.lift, (tall ? 0.36 : 0.3) * this.squeeze));
      const edge = Math.min(leeway(x, dx), leeway(z, dz)), room = Math.min(edge, low < CRAMPED ? low + 0.35 : want, this.probe(world, x, y, z, dx, dy, dz, want));
      this.dist = room < this.dist ? room : this.dist + (room - this.dist) * Math.min(1, dt * 5);
      x += dx * this.dist; y += dy * this.dist; z += dz * this.dist;
      y = Math.max(0.15, y);
      pitch -= (tall ? 0.12 : 0.3) * this.lift;
    }
    this.place(x, y, z, yaw, pitch, dt);
    return firstPerson || (this.dist < 0.75 && this.lift < 0.5);
  }

  /** The direction with the most room behind the target, preferring the current one: for a calm look at somebody
      who was caught. other = whoever should not stand in the way. */
  roomiest(world, { x, y, z }, yaw, other) {
    const toOther = other && Math.atan2(other.x - x, other.z - z);            // the yaw whose camera would be on that side
    let best = yaw, most = -1;
    for (let i = 0; i < 12; i++) {
      const turn = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 6, [fx, fz] = fwd(yaw + turn), room = this.probe(world, x, y + 1.3, z, -fx, 0, -fz, 2.7) - Math.abs(turn) * 0.15 - (other && Math.abs(angDiff(yaw + turn, toOther)) < 1 ? 1.5 : 0);
      if (room > most) { most = room; best = yaw + turn; }
    }
    return best;
  }

  /** Peek out of a hiding spot. Clamps the input yaw to the opening and returns the clamped value. */
  peek(spot, yaw, pitch, dt) {
    this.tilt = 0;
    const dx = spot.exit.x - spot.x, dz = spot.exit.z - spot.z, len = Math.hypot(dx, dz) || 1, b = spot.box;
    const out = Math.atan2(-dx, -dz), ex = dx / len, ez = dz / len;
    yaw = out + clamp(angDiff(yaw, out), -SPOT_LOOK, SPOT_LOOK);
    const reach = Math.min(ex ? (b.x1 - b.x0) / 2 / Math.abs(ex) : 9, ez ? (b.z1 - b.z0) / 2 / Math.abs(ez) : 9) + (spot.type === 'bathtub' ? 0.55 : 0.25);      // clear of the furniture's own face
    const top = b.y1 - b.y0, y = spot.type === 'bed' ? 0.34 : clamp(top * 0.72, 0.5, 1.15);
    this.setFov(4, dt);
    this.yaw = yaw;
    this.place(spot.x + ex * reach, y, spot.z + ez * reach, yaw, clamp(pitch, -0.7, 0.8), dt);
    return yaw;
  }

  /** Slow drift for the title and lobby: position orbits a little around `from`, always looking at `at`. */
  drift(from, at, t, dt) {
    this.tilt = this.shakeAmp = this.rumbleAmp = 0;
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
    this.rumbleAmp *= Math.exp(-dt * 2.4);
    const s = this.shakeAmp + this.rumbleAmp, j = () => (Math.random() - 0.5) * s;
    this.camera.position.set(x + j() * 0.3, y + j() * 0.3, z + j() * 0.3);
    this.camera.rotation.set(pitch + j() * 0.12, yaw + j() * 0.12, this.tilt + j() * 0.1, 'YXZ');
  }
}
