// Camera rig: third person with wall collision, first person, the view out of a hiding spot, and the title/lobby drift.
import { ROLE, WORLD, SILL_H, SLAB_H, STOREY_H, WINDOW_TOP, fwd, clamp, angDiff } from './shared/constants.js';
import { overlaps, raycast } from './shared/physics.js';
import { flightAt, handrails } from './ui/floors.js';

const LYING = 0.35;                       // metres above the floor: the middle of whoever lies there
const NEAR_PAD = 0.22;                    // keep this far off surfaces so the near plane never cuts them
/** Over the shoulder, in metres: how far behind the eyes, to the right and above them; `upright` = what differs on a screen taller than wide. */
export const SHOULDER = {
  hider: { back: 1.35, side: 0.42, up: 0.2, upright: { back: 1.6, side: 0.31 } },
  seeker: { back: 1.9, side: 0.7, up: 0.08, upright: { side: 0.56 } },
  asleep: { back: 2.8, side: 0, up: 0.25 },
};
const CRAMPED = 1, CLIMB = 2.2;            // less room than this behind the player: the camera climbs, that many times as much as is missing
const FLOOR = { up: 0.5, side: 0.35, back: 0.3, tilt: 0.42 };      // with a trap in hand: higher, further aside, nearer (metres), and the view tipped down (radians)
const SPOT_LOOK = 1.25;                   // radians the player may turn away from the opening
const HAT = 0.6;                            // metres: wardrobes and the like wear eyes and hats on top, higher than their bodies
const BALL = 0.12;                        // metres around the lens that stay free of walls, treads and the edges of floors
const BARS = { skip: 'rail' };            // a railing does not stop the camera
const OFF_RAIL = 0.32;                    // metres between the lens and a handrail
const HIDE_AFTER = 0.15, SHOW_AFTER = 0.2; // seconds: when the figure right in front of the lens goes, and comes back
const GLIDE = 11, TREAD = 0.75;           // how fast feet are smoothed over treads (per second), and what counts as one (metres)

/** How far one can go from v in direction d before leaving the garden. */
const leeway = (v, d) => (d > 1e-6 ? (WORLD - 0.3 - v) / d : d < -1e-6 ? (0.3 - v) / d : Infinity);

export class CameraRig {
  constructor(camera, { reducedMotion = false } = {}) {
    this.camera = camera;
    this.still = reducedMotion;
    this.windows = [];                    // windows that are still whole ({ x, y, z, axis, w }): they stop the camera although rays pass
    this.firstPerson = false;
    this.dist = 3;
    this.baseFov = 66;
    this.shakeAmp = 0;
    this.rumbleAmp = 0;                   // dies away slowly, for the ground slam
    this.kicked = 0;                      // radians the last shot has thrown the picture up; gone before the next one
    this.tilt = 0;                        // lying on the ground tips the picture
    this.crouchK = 0;                     // smoothed 0..1 so ducking does not snap the view
    this.squeeze = 0;                     // 0..1: no room beside the shoulder, so the camera looks over the cap
    this.hand = 1;                        // which shoulder: 1 right, -1 left where a wall on the right would take up half the picture
    this.over = 1;                        // the same, eased
    this.swapped = 9;                     // seconds since
    this.tight = 0;                       // seconds the figure has been in the way
    this.lift = 0;                        // 0..1: with a wall right behind, the camera climbs and looks over the head
    this.plan = 0;                        // 0..1: looks at the floor in front of the kid, where a trap goes
    this.level = 0;                       // 0..1: he aims, eased
    this.fresh = true;                    // nothing to glide from: the next picture is where it belongs at once
    this.aside = [0, 0];                  // metres it moves over for a handrail, eased
    this.bob = 0;
    this.yaw = 0;
    this.pitch = 0;                       // as shown: on stairs it follows the flight a little
    this.feet = null;                     // height of the feet without the hop of every tread
    this.slope = [0, 0];                  // which way the stairs under the feet rise, eased in and out
    this.close = false;                   // the camera sits inside the head
    this.steep = false;                   // Sahur on a phone held upright looks at the floor or the ceiling he beats: through his own eyes, or he would hide the hole
    this.fall = 0;
  }

  shake(amount, rumble = 0) {
    if (this.still) return;
    this.shakeAmp = Math.max(this.shakeAmp, amount);
    this.rumbleAmp = Math.max(this.rumbleAmp, rumble);
  }
  /** A gun goes off in his hands: only the picture jumps, not the aim. */
  kick(up) { if (!this.still) this.kicked = Math.min(0.09, this.kicked + up); }
  cut() { this.steep = false; this.dist = 0.6; this.feet = null; this.close = false; this.tight = 0; this.fresh = true; }

  /** Follow an actor-like { x, y, z, crouch } of the given role. pull 0..1 widens the view, down = knocked over, falling = m/s down, floor 0..1 = a trap is about to go down in front of the kid, aims = he has a gun: whatever the camera has to do, it does not tip his aim, lies = somebody else on the floor. Returns true when the camera sits inside the head. */
  follow(world, target, role, yaw, pitch, dt, { sprinting = false, moving = false, firstPerson = this.firstPerson, pull = 0, down = false, falling = 0, asleep = false, floor = 0, aims = false, lies = false } = {}) {
    const R = ROLE[role], cam = this.camera;
    this.crouchK += ((target.crouch ? 1 : 0) - this.crouchK) * Math.min(1, dt * 12);
    const eye = lies ? LYING : R.eye + (R.crouchEye - R.eye) * this.crouchK, [fx, fz] = fwd(yaw), feet = this.ground(world, target, dt);
    const climb = clamp(fx * this.slope[0] + fz * this.slope[1], -0.6, 0.6);            // metres up per metre in the direction of view
    this.fall += (clamp((falling - 3) / 4, 0, 1) - this.fall) * Math.min(1, dt * 8);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    this.setFov(this.still ? 0 : (sprinting ? 5 : 0) + pull * 14 + this.fall * 4, dt);
    this.tilt += ((down && !this.still ? 0.3 : 0) - this.tilt) * Math.min(1, dt * (down ? 9 : 4));
    this.plan += (floor - this.plan) * Math.min(1, dt * (aims ? 14 : 6));
    this.level = this.fresh ? +aims : this.level + (aims - this.level) * Math.min(1, dt * 8);
    this.yaw = yaw;
    this.steep = role === 'seeker' && cam.aspect < 1 && Math.abs(pitch) > (this.steep ? 0.45 : 0.62);
    let x = target.x, y = feet + eye, z = target.z;
    if (firstPerson) {
      if (!this.still && moving) { this.bob += dt * (sprinting ? 13 : 9); y += Math.sin(this.bob) * 0.022; }
      x += fx * 0.1; z += fz * 0.1;
    } else {
      // shoulder offset, then pull back along the view until something solid is in the way
      const tall = role === 'seeker', at = SHOULDER[asleep ? 'asleep' : role], { back, side: out, up } = cam.aspect < 1 ? { ...at, ...at.upright } : at, want = this.steep ? 0.1 : back - FLOOR.back * this.plan, rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const side = (out + (cam.aspect < 1 ? 0 : FLOOR.side) * this.plan) * (1 - (tall ? 0.1 : 0.5) * this.lift) * (1 - 0.8 * Math.hypot(...this.slope) * (1 - this.level));      // stairs are narrow, but he has to see past himself when he aims
      y += up - (tall ? 0 : 0.05 * this.crouchK);
      this.chooseShoulder(world, x, y, z, rx, rz, side, dt);
      const to = Math.sign(this.over) || 1, wide = side * Math.abs(this.over), free = this.probe(world, x, y, z, rx * to, 0, rz * to, wide);
      x += rx * free * to; z += rz * free * to;
      let dx = -fx * cp, dy = -sp - climb * cp, dz = -fz * cp;                           // on stairs the boom runs along the flight
      const len = Math.hypot(dx, dy, dz);
      dx /= len; dy /= len; dz /= len;
      const low = this.probe(world, x, y, z, dx, dy, dz, want), near = Math.min(low, CRAMPED), cramped = clamp((CRAMPED - (tall ? near : this.clear(world, x, y, z, dx, dy, dz, near))) * CLIMB, 0, 1);
      // walking away from a wall: the camera stays up there until there is room behind the head, or the own figure would vanish for a moment
      if (this.fresh) this.lift = cramped; else this.lift += (Math.max(cramped, this.lift > 0.55 && this.dist < 0.9 ? 0.56 : 0) - this.lift) * Math.min(1, dt * 6);
      this.squeeze += ((side > 0 ? (wide - free) / side : 0) - this.squeeze) * Math.min(1, dt * 8);
      y += this.probe(world, x, y, z, 0, 1, 0, Math.max((tall ? 0.45 : 0.6) * this.lift, (tall ? 0.36 : 0.3) * this.squeeze, FLOOR.up * this.plan));
      const edge = Math.min(leeway(x, dx), leeway(z, dz)), room = Math.min(edge, low < CRAMPED ? low + 0.35 : want, this.probe(world, x, y, z, dx, dy, dz, want));
      // out again slowly, in quickly but not at once: an edge that only passes by must not throw the picture about
      this.dist = this.fresh ? room : room >= this.dist ? this.dist + (room - this.dist) * Math.min(1, dt * 5) : Math.max(room, this.dist - 16 * dt);
      // a ray is thin, and the edges of floors and treads are near: the lens itself needs a little room
      this.dist = this.clear(world, x, y, z, dx, dy, dz, this.dist);
      x += dx * this.dist; y += dy * this.dist; z += dz * this.dist;
      y = Math.max(0.15, y);
      const over = this.offRails(world, x, y, z, target), quick = this.fresh ? 1 : Math.min(1, dt * 9);
      this.aside = this.aside.map((v, i) => v + (over[i] - v) * quick);
      if (!this.stuck(world, x + this.aside[0], y, z + this.aside[1])) { x += this.aside[0]; z += this.aside[1]; }
      pitch -= Math.max((tall ? 0.12 : 0.3) * this.lift * (1 - this.level), FLOOR.tilt * this.plan);
      this.fresh = false;
    }
    this.pitch = pitch = clamp(pitch + 0.35 * climb, -1.4, 1.4);                         // looks where the stairs lead, without touching what the player steers
    if (!firstPerson) {
      const broad = role === 'seeker' && cam.aspect < 1;                               // so near, his back would fill a narrow screen
      // a door frame that only passes by does not make him vanish and come back within a blink
      this.tight = this.dist < (this.close ? 0.85 : 0.75) ? this.tight + dt : this.tight > 0 && this.close ? -SHOW_AFTER : Math.min(0, this.tight + dt);
      const near = this.dist < 0.5 || this.tight > (this.close ? 0 : HIDE_AFTER) || this.close && this.tight < 0 || broad && this.dist < (this.steep ? 1.9 : this.close ? 1.75 : 1.5);
      this.close = near && (broad || this.lift < 0.5);
    }
    this.place(x, y, z, yaw, pitch, dt);
    return firstPerson || this.close;
  }

  /** The right shoulder, unless a wall is close on that side and the left one is freer: the wall would fill up to half of the picture. */
  chooseShoulder(world, x, y, z, rx, rz, side, dt) {
    const room = to => this.probe(world, x, y, z, rx * to, 0, rz * to, side + 0.7), right = room(1), left = room(-1);
    this.swapped += dt;
    if (this.swapped > 0.8 && (this.hand > 0 ? right < side + 0.35 && left > right + 0.35 : right > side + 0.5 || right > left + 0.1)) { this.hand = -this.hand; this.swapped = 0; }
    this.over += clamp(this.hand - this.over, -4 * dt, 4 * dt);
  }

  /** Feet glide over the treads of a flight; jumps and falls stay as they are. Also keeps track of which way the stairs rise. */
  ground(world, p, dt) {
    const step = this.feet !== null && Math.abs(p.y - this.feet) < TREAD && !p.air;
    this.feet = step ? this.feet + (p.y - this.feet) * Math.min(1, dt * GLIDE) : p.y;
    const flight = flightAt(world.level, p), k = Math.min(1, dt * 4);
    this.slope = this.slope.map((v, i) => { const next = v + ((flight?.slope[i] ?? 0) - v) * k; return Math.abs(next) < 1e-4 ? 0 : next; });
    return this.feet;
  }
  /** [x, z] to move over so that no handrail lies right in front of the lens: to the side where he stands. */
  offRails(world, x, y, z, who) {
    let out = [0, 0], most = 0;
    for (const { a, b } of handrails(world.level)) {
      const d = b.map((v, i) => v - a[i]), k = clamp(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), 0, 1);
      const [px, py, pz] = d.map((v, i) => a[i] + v * k), post = Math.hypot(d[0], d[2]) < 1e-6;
      let nx = post ? who.x - px : -d[2], nz = post ? who.z - pz : d[0];
      const len = Math.hypot(nx, nz) || 1, to = nx * (who.x - px) + nz * (who.z - pz) < 0 ? -1 : 1;
      nx *= to / len; nz *= to / len;
      const off = (x - px) * nx + (z - pz) * nz, need = Math.sqrt(Math.max(0, OFF_RAIL ** 2 - (y - py) ** 2 - ((x - px) * nz - (z - pz) * nx) ** 2)), move = need - off;
      if (off > -need && move > most) { most = move; out = [nx * move, nz * move]; }
    }
    return out;
  }

  /** How far from there the lens still fits, at most `dist`. */
  clear(world, x, y, z, dx, dy, dz, dist) {
    while (dist > 0.3 && this.stuck(world, x + dx * dist, y + dy * dist, z + dz * dist)) dist = Math.max(0.3, dist - 0.1);
    return dist;
  }
  stuck(world, x, y, z) {
    const s = overlaps(world, x, y - BALL, z, BALL, BALL * 2);
    return (!!s && s.kind !== 'rail' && s.kind !== 'cap') || overlaps(world, x, y - BALL - HAT, z, BALL, HAT)?.kind === 'prop';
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
    const top = b.y1 - b.y0, y = b.y0 + (spot.type === 'bed' ? 0.34 : clamp(top * 0.72, 0.5, 1.15));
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
    this.setFov(-10, dt);
    this.yaw = Math.atan2(-dx, -dz);
    this.place(x, y, z, this.yaw, Math.atan2(dy, Math.hypot(dx, dz)), dt);
  }

  probe(world, x, y, z, dx, dy, dz, max) {
    let dist = raycast(world, x, y, z, dx, dy, dz, max + NEAR_PAD, BARS)?.dist ?? Infinity;
    const { level } = world, lid = (level.storeys * STOREY_H - SLAB_H - y) / dy;       // the ceiling of the top floor is no body, because nobody ever gets there
    if (dy > 0 && lid > 0 && lid < Math.min(dist, max + NEAR_PAD) && level.slab?.[Math.floor((x + dx * lid) * 2) + Math.floor((z + dz * lid) * 2) * 80 + level.storeys * 6400]) dist = lid;
    for (const w of this.windows) {
      const [off, dir, along, slide] = w.axis === 'x' ? [w.z - z, dz, x - w.x, dx] : [w.x - x, dx, z - w.z, dz], d = off / dir - 0.25 / Math.abs(dir);
      if (Math.abs(off) < 0.4 || !(d > 0) || d >= dist) continue;            // standing in the opening, or looking away from it
      const h = y + dy * d - (w.y ?? 0);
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
    this.kicked *= Math.exp(-dt * 13);
    const s = this.shakeAmp + this.rumbleAmp, j = () => (Math.random() - 0.5) * s;
    this.camera.position.set(x + j() * 0.3, y + j() * 0.3, z + j() * 0.3);
    this.camera.rotation.set(pitch + this.kicked + j() * 0.12, yaw + j() * 0.12, this.tilt + j() * 0.1, 'YXZ');
  }
}
