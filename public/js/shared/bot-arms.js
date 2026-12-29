// What bots do with the arsenal: kids search furniture, trap doors and stairs, shoot in bursts and help whoever is chased; Tung Tung
// steps round the traps he has noticed or beats them flat, bats bullets away and goes for whoever shoots. Methods of BotBrain (bots.js).
import { PHASE, ROLE, SWING, STRUCT, storeyAt, ears, fwd, angDiff, clamp, GRID } from './constants.js';
import { lineOfSight, cellOf } from './physics.js';
import { getOpenings } from './breakables.js';
import { findPath, randomReachable, clearLine } from './nav.js';
import { ITEM, ARMS, THING, JOB, SEARCH, getBoxes, reachesBox, boxDistance, isTrap, isGun, isDown, goalFor } from './arms.js';
import { muzzle, lookAt, placeTrap, throwArc } from './ballistics.js';

/** To be tuned with tests/balance.mjs, in the order of the contract. */
export const KID_AIM = { errorDeg: 3, open: 0.6 };             // normal spread of a shot; share of the time a kid is out for loot at most
const READY_MS = 8000, TRAP_MS = 10000;                       // GET READY: from here on he hides; with a trap in hand from here on
const POLITE_MS = 20000;                                       // GET READY: so long they leave a person the nearest two pieces
const FAR = 14, FORGET_MS = 5000;                              // he is no worry: that far away, or not noticed for that long
const NEAR = 3, REACH = 12;                                    // metres at which kids open fire
const CHASED = 6.5;
const NOTICE = 6, NOTICED = 0.6, PARRY = 0.35, PARRY_R = 6, FOV = 110 * Math.PI / 180;
const SMASH_BOX = 0.15, LOOK_R = 8;
const NO_BAG = [[0, 0], [0, 0]];

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (a, b) => Math.atan2(a.x - b.x, a.z - b.z);
const level3 = (a, b) => Math.abs((a.y ?? 0) - (b.y ?? 0)) < 1.6;

const stands = new WeakMap();
/** Where one can stand to search each box: up to four places, closest to it first. */
function standsOf(world) {
  const { level } = world;
  if (stands.has(level)) return stands.get(level);
  const list = getBoxes(level).map(box => {
    const out = [], floor = box.storey * GRID * GRID;
    for (let i = Math.floor((box.x0 - box.reach) * 2); i <= (box.x1 + box.reach) * 2; i++) for (let j = Math.floor((box.z0 - box.reach) * 2); j <= (box.z1 + box.reach) * 2; j++) {
      if (i < 0 || j < 0 || i >= GRID || j >= GRID || !level.walkable[floor + i + j * GRID]) continue;
      const p = { x: (i + 0.5) / 2, y: box.y, z: (j + 0.5) / 2 };
      if (reachesBox(world, p, box)) out.push({ ...p, d: boxDistance(box, p) });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, 4);
  });
  stands.set(level, list);
  return list;
}

export const armedKid = {
  // ---- what is in the bag ----------------------------------------------------------------
  get bag() { return this.me.bag ?? NO_BAG; },
  has(test) { return this.bag.find(([item, n]) => n > 0 && test(item))?.[0] ?? 0; },
  /** Takes it into the hand if it is not there yet. */
  hold(item) { if (this.bag[0][0] !== item) this.actions.push(['swap']); },
  useOn(item, yaw, pitch = 0) { this.hold(item); this.actions.push(['use', item, yaw, pitch, this.t]); },

  isCalm() { const { threat } = this; return !threat || this.t - threat.t > FORGET_MS || threat.d > FAR; },

  /** One more bonk and he has won: heads down. */
  isLastHope() { const { wood, players } = this.view; return !!wood && players.filter(p => p.role === 'hider' && p.status === 'alive').length <= wood.kids - goalFor(wood.kids) + 1; },
  /** Nothing to fear and a hand free: time to go and look for more. */
  isRestless() { return this.phase === PHASE.SEEKING && !!this.view.opened && !this.isLastHope() && this.isCalm() && (!(this.bag[0][0] && this.bag[1][0]) || (this.has(isGun) && this.threat && this.t > this.stalkT)) && this.outMs < KID_AIM.open * (this.t - this.phaseStart); },

  /** In a hiding place with a loaded gun, and he is near but not at the door: out, and let him have it. */
  standsUp() {
    const { threat, view } = this;
    return this.phase === PHASE.SEEKING && !!this.has(isGun) && !this.isLastHope() && !!threat && this.t - threat.t < 2500 && threat.d > 4.5 && threat.d < REACH && this.t >= (view.wood?.guardUntil ?? 0) && this.chance(0.35 + 0.5 * this.nerve);
  },

  // ---- searching -------------------------------------------------------------------------
  /** Between two hiding places: is there time to look for something? Sets this.errand. */
  wantsErrand() {
    if (this.errand) return true;
    if (this.plan || this.chore || !this.view.opened) return false;
    if (this.phase === PHASE.HIDING) {
      if (this.looted >= this.appetite || this.view.phaseEnd - this.t < (this.has(isTrap) ? TRAP_MS : READY_MS)) return false;
    } else {
      if (!this.isCalm()) return false;
      if (this.trips === null) this.trips = this.rnd() < (this.bag[0][0] && this.bag[1][0] ? 0.3 : this.isLastHope() ? 0.4 : 0.9) ? 3 + Math.floor(this.rnd() * 2) : 0;
      if (!this.trips || this.outMs > KID_AIM.open * (this.t - this.phaseStart) + 6000) { this.trips = null; return false; }
    }
    this.errand = this.stalk() ?? this.pickErrand();
    if (!this.errand) this.trips = null;
    return !!this.errand;
  },
  /** Somebody at the keys who has found nothing yet: bots do not empty the furniture beside him under his nose. */
  leftToOthers() {
    if (this.phase !== PHASE.HIDING || this.t - this.phaseStart > POLITE_MS) return new Set();
    return new Set(this.view.players.filter(p => p.id !== this.id && !p.bot && p.role === 'hider' && !p.found).flatMap(p =>
      getBoxes(this.level).filter(b => level3(b, p) && !this.view.opened[b.index]).sort((a, b) => boxDistance(a, p) - boxDistance(b, p)).slice(0, 2).map(b => b.index)));
  },
  pickErrand() {
    const me = this.actor, hiding = this.phase === PHASE.HIDING, { opened, players, spotsTaken, things = [] } = this.view, { threat } = this;
    let best = null;
    const polite = this.leftToOthers();
    for (const box of getBoxes(this.level)) {
      if (opened[box.index] || polite.has(box.index) || (this.refused.get(`b${box.index}`) ?? 0) > this.t || (box.piece >= 0 && this.world.ruin.isGone(box.piece)) || spotsTaken.has(box.spot)) continue;
      if (players.some(p => p.id !== this.id && p.job === JOB.SEARCH && p.jobId === box.index)) continue;
      const far = ears(me, box);
      if (far > (hiding ? 16 : 24)) continue;
      const score = far + this.rnd() * 4 - (box.good ? 3 : 0) + (this.isShaky(box) ? 12 : 0) + (threat ? Math.max(0, 14 - ears(threat, box)) : 0);
      if (!(score >= best?.score)) best = { box, score };
    }
    if (best) {
      const at = standsOf(this.world)[best.box.index].reduce((a, b) => (a && dist(a, me) <= dist(b, me) ? a : b), null);
      if (at) best = { ...best, at }; else { this.refused.set(`b${best.box.index}`, Infinity); best = null; }
    }
    for (const d of things) {
      if (d.mode !== THING.LYING || !level3(d, me) || dist(d, me) > 9 || (this.refused.get(`t${d.id}`) ?? 0) > this.t) continue;
      if (!this.bag.some(([item, n]) => !item || (item === d.item && n < ARMS[item].max)) || !lineOfSight(this.world, { x: me.x, y: me.y + 1, z: me.z }, { x: d.x, y: d.y + 0.2, z: d.z })) continue;
      const score = dist(d, me) - 4;
      if (!(score >= best?.score)) best = { thing: d.id, at: d, score };
    }
    return best && { ...best, until: this.t + 14000, tries: 0, askT: 0 };
  },
  runErrand() {
    const e = this.errand, me = this.actor, hiding = this.phase === PHASE.HIDING, key = e.box ? `b${e.box.index}` : `t${e.thing}`;
    this.outMs += this.dt * 1000;
    const got = e.box ? this.view.opened[e.box.index] : e.thing && !this.view.things.some(d => d.id === e.thing);
    const inTime = !hiding || this.view.phaseEnd - this.t > READY_MS;
    if (got || !inTime || this.t > e.until || (!hiding && !e.stalk && !this.isCalm())) {
      if (got) this.looted++; else this.refused.set(key, this.t + 20000);
      if (this.trips) this.trips--;
      this.errand = this.path = null;
      return;
    }
    if (e.stalk) this.gaze = this.threat && dist(me, e.at) < 1.5 ? { yaw: yawTo(me, this.threat) } : null;
    if (!this.goTo(e.at, { sprint: hiding && dist(me, e.at) > 2, windows: true, drops: hiding, within: e.box ? 0.35 : 0.2 }) || !e.box) return;
    this.gaze = { yaw: yawTo(me, e.box) };
    if (this.t < e.askT || Math.abs(angDiff(this.gaze.yaw, me.yaw)) > 0.7) return;
    if (e.tries++ > 2) { e.until = 0; return; }
    this.actions.push(['search', e.box.index]);
    e.askT = this.t + 500;
  },
  /** Both hands in the furniture; he comes round the corner: off. */
  rummage() {
    const { threat } = this;
    this.path = null;
    this.outMs += this.dt * 1000;
    const box = getBoxes(this.level)[this.me.jobId];
    if (box) this.gaze = { yaw: yawTo(this.actor, box) };
    if (threat && this.t - threat.t < 400 && (threat.seen || threat.d < 4)) { this.actions.push(['stop']); this.errand = null; this.startFleeing(); }
  },
  /** The bold ones with a gun do not wait for him: somewhere from where they see where he was heard. */
  stalk() {
    const { threat } = this;
    if (this.phase !== PHASE.SEEKING || !this.has(isGun) || this.t < this.stalkT) return null;
    this.stalkT = this.t + 9000;
    if (this.rnd() > 0.4 + 0.6 * this.nerve || !threat || threat.d < 7 || threat.d > 30) return null;
    let best = null;
    for (let i = 0; i < 12; i++) {
      const p = randomReachable(this.world, this.rnd, threat, 10, { storey: storeyAt(threat.y) }), d = p && dist(p, threat);
      if (!p || d < 5 || !lineOfSight(this.world, { x: p.x, y: p.y + 1, z: p.z }, { x: threat.x, y: threat.y + 1.2, z: threat.z })) continue;
      const score = ears(this.actor, p) + Math.abs(d - 7);
      if (!(score >= best?.score)) best = { stalk: true, at: p, score };
    }
    return best && { ...best, until: this.t + 9000 };
  },

  // ---- traps -----------------------------------------------------------------------------
  /** A trap in the last doorway or at the end of the stairs that he has to come through on his way to where I am going to be. */
  trapChore() {
    const { plan } = this, item = this.has(isTrap), from = this.threat ?? this.level.seekerSpawn;
    if (!item || !plan || (this.phase === PHASE.SEEKING && (!this.isCalm() || this.rnd() < 0.4))) return null;             // one up the sleeve, for when he is right behind me
    const goal = plan.spot >= 0 ? this.level.spots[plan.spot].exit : plan, way = findPath(this.world, from, goal);
    if (!way) return null;
    const ways = [], on = p => this.level.struct[cellOf(p.x, p.y, p.z)] === STRUCT.STAIR;
    const add = (at, dx, dz) => {
      if (dist(at, from) < 5 || this.view.things?.some(d => d.mode === THING.SET && level3(d, at) && dist(d, at) < 1)) return;
      const n = Math.hypot(dx, dz) || 1, back = item === ITEM.CLAYMORE ? 1.7 : 0.85;
      ways.push({ trap: item, x: at.x + dx / n * back, y: at.y, z: at.z + dz / n * back, yaw: Math.atan2(dx, dz), until: this.t + 9000, tries: 0 });
    };
    let p = from;
    for (const q of way) {
      for (const o of getOpenings(this.level)) {
        if (o.door < 0 || !level3(o, q) || !level3(o, p)) continue;
        const [a, b, c, d] = o.axis === 'x' ? [p.z - o.z, q.z - o.z, p.x - o.x, q.x - o.x] : [p.x - o.x, q.x - o.x, p.z - o.z, q.z - o.z];
        if (a * b >= 0 || Math.abs(c + (d - c) * a / (a - b)) > 0.6) continue;
        add(o, o.axis === 'x' ? 0 : Math.sign(b - a), o.axis === 'x' ? Math.sign(b - a) : 0);
      }
      if (on(p) && !on(q)) add(q, q.x - p.x, q.z - p.z);
      p = q;
    }
    return ways.length ? ways[this.rnd() < 0.6 ? ways.length - 1 : Math.floor(this.rnd() * ways.length)] : null;
  },
  doTrap() {
    const c = this.chore, me = this.actor, left = this.bag.find(([item]) => item === c.trap)?.[1] ?? 0;
    c.left ??= left;
    if (left < c.left || !left || this.t > c.until || c.tries > 2) {
      this.chore = (left < c.left && this.t < c.until ? this.trapChore() : null) ?? this.pickChore();       // another one, or some boards?
      return;
    }
    if (!this.goTo(c, { sprint: this.phase === PHASE.HIDING && dist(me, c) > 2, windows: true, drops: this.phase === PHASE.HIDING, within: 0.25 })) return;
    if (dist(me, c) > 0.5) { this.chore = null; return; }
    this.gaze = { yaw: c.yaw };
    if (this.t < (c.askT ?? 0) || this.t < this.me.useReadyAt || Math.abs(angDiff(c.yaw, me.yaw)) > 0.4) return;
    this.useOn(c.trap, c.yaw);
    c.tries++; c.askT = this.t + 300;
  },

  // ---- fighting back -----------------------------------------------------------------------
  /** Two to four shots from where he is in the open, then away. True while at it. */
  fight() {
    const { threat, view } = this, me = this.actor, { wood } = view, him = view.players.find(p => p.role === 'seeker' && p.status === 'alive');
    if (this.phase !== PHASE.SEEKING || !wood || !him) return false;
    const gun = this.has(item => item === ITEM.BAZOOKA) || this.has(item => item === ITEM.SHOTGUN) || this.has(item => item === ITEM.GLOCK), d = dist(me, him);
    const inView = threat?.seen && this.t - threat.t < 80, shotAt = d < (gun === ITEM.SHOTGUN ? 7 : REACH) && d > (gun === ITEM.SHOTGUN ? 1.4 : this.burst ? 2 : NEAR);
    if (!gun || !inView || !shotAt || this.t < wood.guardUntil) {
      if (this.burst) this.endBurst();
      if (!inView) this.aimT = 0;
      return false;
    }
    if (this.t < this.nextFightT) return false;
    const busy = Math.abs(angDiff(yawTo(him, me), him.yaw)) > 0.6 || this.t < wood.holdUntil || this.t < wood.blindUntil || this.t < wood.dragUntil;       // after somebody else, or stuck
    if (!this.aimT) {                                                // he has just come into view: up with it, or off?
      if (!busy && this.rnd() > 0.6 + 0.4 * this.nerve) { this.nextFightT = this.t + 2000; return false; }
      this.aimT = this.t + this.between(350, 600) / this.skill;
      this.burst = { left: gun === ITEM.GLOCK ? 2 + Math.floor(this.rnd() * 3) : 1, x: him.x, z: him.z, t: this.t };
    }
    const b = this.burst;
    if (!b) return false;
    this.path = this.errand = null;
    this.gaze = { yaw: yawTo(me, him) };
    const span = (this.t - b.t) / 1000, vx = span > 0 ? (him.x - b.x) / span : 0, vz = span > 0 ? (him.z - b.z) / span : 0;
    if (this.t < this.aimT || this.t < this.me.useReadyAt) return true;
    const wait = gun === ITEM.BAZOOKA ? d / ARMS[gun].speed : 0, error = KID_AIM.errorDeg * Math.PI / 180 / this.skill;
    const { yaw, pitch } = lookAt(muzzle(me), { x: him.x + vx * wait, y: him.y + (gun === ITEM.BAZOOKA ? 0.9 : 1.15), z: him.z + vz * wait });
    this.useOn(gun, yaw + this.normal() * error, pitch + this.normal() * error * 0.6);
    Object.assign(b, { x: him.x, z: him.z, t: this.t });
    if (--b.left <= 0) this.endBurst(busy && d > 5);
    return true;
  },
  /** `unnoticed`: he is after a friend. That one needs help more than I need cover. */
  endBurst(unnoticed = false) {
    this.burst = null; this.aimT = 0;
    this.nextFightT = this.t + (unnoticed ? this.between(300, 900) : this.between(1000, 2500));
    if (!unnoticed) this.startFleeing();
  },
  normal() { return Math.sqrt(-2 * Math.log(1 - this.rnd())) * Math.cos(2 * Math.PI * this.rnd()); },

  /** He is right behind me: something bright in his eyes, or something nasty at his feet. */
  strikeBack() {
    const { threat } = this, me = this.actor;
    if (!threat.seen || this.t - threat.t > 300 || threat.d > CHASED || threat.d < 2 || this.t < this.gadgetT || this.t < this.me.useReadyAt || !me.grounded) return;
    const yaw = yawTo(me, threat), flash = this.has(item => item === ITEM.FLASH), trap = this.has(isTrap);
    if (flash && this.t >= this.view.wood.blindUntil && this.t >= this.view.wood.guardUntil) {
      this.gadgetT = this.t + 1500;
      const pitch = [-0.6, -0.45, -0.3, -0.15, 0, 0.15].map(p => [p, dist(throwArc(this.world, muzzle(me), yaw, p), threat)]).reduce((a, b) => (b[1] < a[1] ? b : a))[0];
      this.useOn(flash, yaw, pitch);
    } else if (trap && this.chance(5)) {
      this.gadgetT = this.t + 1200;
      if (placeTrap(this.world, this.view, me, yaw, trap).ok) this.useOn(trap, yaw);
    }
  },
};

export const waryLog = {
  /** Traps he has noticed: 60 %, decided the first time one is in plain view. */
  watchTraps() {
    const me = this.actor, eye = { x: me.x, y: me.y + ROLE.seeker.eye, z: me.z }, { things = [] } = this.view;
    this.known = this.known.filter(d => things.includes(d));
    for (const d of things) {
      if (d.mode !== THING.SET || !isTrap(d.item) || this.judged.has(d.id) || !level3(d, me) || dist(d, me) > NOTICE || Math.abs(angDiff(yawTo(me, d), me.yaw)) > FOV / 2) continue;
      if (!lineOfSight(this.world, eye, { x: d.x, y: d.y + 0.15, z: d.z })) continue;
      const seen = this.rnd() < NOTICED * this.skill;
      this.judged.set(d.id, seen);
      if (seen) { this.known.push(d); this.pathUntil = 0; }
    }
  },
  trapDiscs() { return this.known.map(d => ({ x: d.x, y: d.y, z: d.z, r: d.item === ITEM.CLAYMORE ? 2.5 : d.item === ITEM.BRICKS ? 1.4 : 0.8, cost: 10 })); },
  /** Would a straight run to p go over a trap he knows of? */
  isMined(p) {
    const me = this.actor, dx = p.x - me.x, dz = p.z - me.z, len2 = dx * dx + dz * dz || 1;
    return this.known.some(d => {
      const k = clamp(((d.x - me.x) * dx + (d.z - me.z) * dz) / len2, 0, 1);
      return level3(d, me) && Math.hypot(me.x + dx * k - d.x, me.z + dz * k - d.z) < (d.item === ITEM.CLAYMORE ? 2.3 : d.item === ITEM.BRICKS ? 1.2 : 0.6);
    });
  },
  /** No way round: he stops and beats it flat, a claymore only from where it does not see him. True while at it. */
  clearTrap() {
    const me = this.actor, next = this.path?.[0];
    if (!next || this.target?.d < 2.5) return false;
    const d = this.known.find(q => level3(q, me) && dist(q, me) < SWING.range - 0.1 && (q.item !== ITEM.CLAYMORE || Math.abs(angDiff(Math.atan2(q.x - me.x, q.z - me.z), q.yaw)) > 1.15)
      && this.isMined(next));
    if (!d || !clearLine(this.world, me, d)) return false;
    this.gaze = { yaw: yawTo(me, d), pitch: -0.4 };
    if (this.me.swingReadyAt <= this.t && Math.abs(angDiff(this.gaze.yaw, me.yaw)) < 0.4) {
      if (this.beaten?.id !== d.id) this.beaten = { id: d.id, n: 0 };
      if (++this.beaten.n > 4) { this.known = this.known.filter(q => q !== d); return false; }      // something is in the way of the bat: he has had enough of it, and walks on
      this.actions.push(['swing', this.gaze.yaw, 0, this.t]);
    }
    return true;
  },

  /** Somebody shoots at him from the front, or a rocket comes: up with the bat, sometimes. */
  parry() {
    const me = this.actor, ready = this.me.swingReadyAt <= this.t, inFront = p => Math.abs(angDiff(yawTo(me, p), me.yaw)) < FOV / 2;
    for (const e of this.view.events) {
      if (e.type !== 'noise' || e.kind !== 'shot') continue;
      const by = this.view.players.find(p => p.id === e.by);
      if (by && level3(by, me) && dist(by, me) < PARRY_R && inFront(by) && ready && this.rnd() < PARRY) { this.actions.push(['swing', yawTo(me, by), 0, this.t]); return; }
    }
    for (const d of this.view.things ?? []) {
      if (d.mode !== THING.FLYING || d.by === this.id || this.judged.has(d.id) || dist(d, me) > 6.5 || !inFront(d)) continue;
      this.judged.set(d.id, false);
      if (ready && this.rnd() < PARRY) { this.actions.push(['swing', yawTo(me, d), 0, this.t]); return; }
    }
  },

  /** Furniture that stood open for the first time he looks: somebody has been here. */
  watchBoxes() {
    const { opened } = this.view, me = this.actor;
    if (!opened || !this.boxT || this.t < this.boxT) { this.boxT ||= this.t + 300; return; }
    this.boxT = this.t + 300;
    for (const box of getBoxes(this.level)) {
      if (!opened[box.index] || this.openSeen.has(box.index) || !level3(box, me) || dist(box, me) > LOOK_R || Math.abs(angDiff(yawTo(me, box), me.yaw)) > FOV / 2) continue;
      if (!reachesBox(this.world, me, box, LOOK_R)) continue;
      this.openSeen.add(box.index);
      if (!this.target) this.checkAround(box, LOOK_R, 0.15, 1);
    }
  },
  /** Nothing better to do and a full cupboard at hand: one blow, and what is in it is nobody's. */
  spoilBox() {
    const { opened } = this.view, me = this.actor;
    if (!opened || this.rnd() > SMASH_BOX) return;
    const box = getBoxes(this.level).find(b => !opened[b.index] && b.piece >= 0 && !(b.spot >= 0) && !this.world.ruin.isGone(b.piece) && level3(b, me) && boxDistance(b, me) < 2);
    if (box) this.smash = { x: box.x, z: box.z, box: box.piece, until: this.t + 2500 };
  },
  smashBox() {
    const me = this.actor, s = this.smash, yaw = yawTo(me, s);
    if (this.t > s.until || this.world.ruin.isGone(s.box)) { this.smash = null; return; }
    this.path = null;
    this.gaze = { yaw, pitch: -0.3 };
    if (this.me.swingReadyAt <= this.t && Math.abs(angDiff(yaw, me.yaw)) < 0.3) this.actions.push(['swing', yaw, 0, this.t]);
  },

  /** Sees nothing at all: stumbles on, turning this way and that. */
  stumble() {
    const me = this.actor;
    this.target = this.glimpse = this.scan = this.siege = this.sight = null;
    this.sightings.clear();
    this.checks = [];
    if (!(this.t < this.stumbleT)) { this.stumbleT = this.t + this.between(400, 1100); this.stumbleYaw = me.yaw + this.between(-1.4, 1.4); }
    const [x, z] = fwd(this.stumbleYaw);
    this.steer({ x: me.x + x * 3, z: me.z + z * 3 });
    if (this.me.swingReadyAt <= this.t && this.chance(0.5)) this.actions.push(['swing', me.yaw, 0, this.t]);
  },
};

export const fallen = (wood, t) => !!wood && (isDown(wood, t) || t < wood.joltUntil || t < wood.holdUntil);
