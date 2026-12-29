// The kids' half of the rules: searching furniture, carrying and using things, traps, and what all that does to Tung Tung. Host only,
// owned by Sim: `sim.things`, `sim.opened`, `sim.drawn`, `sim.wood` and the players' bag, job and shot fields are the state, all of it in the
// snapshot. What is kept here may be lost with the host. No weapon ever changes a kid's status: they tumble, that is all.
import { PHASE, ROLE, SWING, SCORE, WORLD, STOREY_H, angDiff, clamp, rng, storeyAt } from './constants.js';
import {
  ITEM, ARMS, WOOD, CRUSH, GUN, TRAP, SEARCH, THINGS, BLAST_TUMBLE, JOLT, THING, JOB, DRAG, DRAG_SPEED, PICKED_UP,
  getBoxes, canTake, reachesBox, newWood, woodFor, clockCut, emptyBag, isTrap, isDown, dirOf,
} from './arms.js';
import { hitCode, slamCode, PLACES, REACH_STEP } from './fracture.js';
import { COLLAPSE } from './collapse.js';
import { floorUnder, lineOfSight } from './physics.js';
import { breakDistance } from './breakables.js';
import { rollLoot } from './loot.js';
import { muzzle, chestOf, castShot, pelletDirs, placeTrap, throwArc, lookAt, dirVec } from './ballistics.js';

const REACH_SLACK = 0.8, SAME_FLOOR = 1.6;
const SWAP_MS = 250, SWAP_SLACK_MS = 80;                 // between two swaps, and between two things picked up
const BAT_ARC = 140 * Math.PI / 360;                   // half the angle in front of him in which he bats bullets away
const ROCKET_REACH = 2.2, ROCKET_TOUCH = 0.6;           // metres: how far the bat gets a rocket; how close it has to pass a kid on its way back
const PUSH_PELLETS = 3, LIFT = 0.3;                      // metres: what lies there ends up on top of the rubble, not under it
const SHOT_NOISE_MS = 1500, SPILL_BELOW = 10;
const RING_EVERY_MS = 2250, FOOT = 0.1;                 // an alarm clock; metres of floor a thing needs under it
const RECOIL = { v: ARMS[ITEM.SHOTGUN].kick, up: 1.5 };
const TUMBLE = { v: 4, up: 3.2 };
const between = (a, b, k) => a + (b - a) * k;

export class Defence {
  constructor(sim, secret) {
    this.sim = sim;
    this.rand = rng((secret ^ Math.floor(sim.t)) >>> 0);
    this.lastId = sim.things.reduce((m, d) => Math.max(m, d.id), 0);
    this.fell = new Map();                               // thing -> when it began to lie about
    this.swapAt = new Map(); this.takeAt = new Map(); this.noiseAt = new Map();    // per kid
    this.quietUntil = 0;                                 // no claymore goes off before
    this.flashRest = sim.wood.blindUntil ? sim.wood.blindUntil + ARMS[ITEM.FLASH].restMs : 0;
    this.dragFrom = sim.t;
    this.clangOf = 0;                                    // the swing that has clanged already
    this.was = null;                                     // where he was one tick ago { x, y, z, ep }
    this.seenRuin = -1;
  }

  /** A new round for that many kids; 0 = the lobby. */
  reset(kids) {
    const { sim } = this;
    sim.things = [];
    sim.opened = getBoxes(sim.level).map(() => false);
    sim.drawn = [0, 0];
    sim.wood = newWood(kids);
    for (const p of sim.players) Object.assign(p, { bag: emptyBag(), found: false, job: JOB.NONE, jobId: 0, jobAt: 0, useReadyAt: 0, shotAt: 0, shotItem: 0 });
    for (const map of [this.fell, this.swapAt, this.takeAt, this.noiseAt]) map.clear();
    Object.assign(this, { quietUntil: 0, flashRest: 0, clangOf: 0, was: null, seenRuin: -1 });
  }

  /** SEEKING starts: everything is full again. What has been drawn stays drawn, searches go on. */
  wake() {
    this.sim.opened.fill(false);
    this.sim.wood.guardUntil = this.sim.t + WOOD.guardMs;
  }

  /** One action of a kid who is awake, on his feet and not hiding. */
  act(p, type, args) {
    if (type === 'use') this.use(p, ...args);
    else if (type === 'swap') this.swap(p);
    else if (type === 'search') this.startSearch(p, args[0]);
    else if (type === 'take') this.take(p, args[0]);
  }

  // ---- searching and carrying -------------------------------------------------------------

  startSearch(p, index) {
    const { sim } = this, box = getBoxes(sim.level)[index];
    if (!box || p.job || p.air || !this.isFull(box) || !reachesBox(sim.world, p, box, REACH_SLACK)) return;
    sim.startJob(p, JOB.SEARCH, index);
    sim.noise('loot', p);
  }
  isFull(box) { return !this.sim.opened[box.index] && !(box.piece >= 0 && this.sim.isBroken(box.piece)) && !(box.spot >= 0 && this.sim.players.some(q => q.spot === box.spot)); }

  stepSearch(p) {
    const { sim } = this, box = getBoxes(sim.level)[p.jobId];
    if (!box || !this.isFull(box)) { sim.dropJob(p); return; }                 // somebody else was quicker, or it is in pieces
    if (sim.t - p.jobAt < SEARCH.ms) return;
    sim.dropJob(p);
    sim.opened[box.index] = true;
    const item = this.roll(box, !p.found);
    p.found = true;
    sim.emit('loot', { by: p.id, box: box.index, item });
    this.give(p, item, ARMS[item]?.n ?? 0);
  }
  roll(box, first) {
    const { sim } = this, item = rollLoot(this.rand, { good: box.good, first, drawn: sim.drawn, kids: sim.wood.kids });
    if (item === ITEM.SHOTGUN) sim.drawn[0]++;
    if (item === ITEM.BAZOOKA) sim.drawn[1]++;
    return item;
  }

  /** Would he get it without giving anything away? */
  fits(p, item) {
    const slot = p.bag.find(s => s[0] === item);
    return slot ? slot[1] < ARMS[item].max : p.bag.some(s => !s[0]);
  }
  /** What is new goes into the hand; what was there moves over if there is room, and falls down otherwise. So does what does not fit in. */
  give(p, item, n) {
    if (!ARMS[item] || !n) return;                                             // junk: a laugh
    const [hand, other] = p.bag, same = p.bag.find(s => s[0] === item), most = ARMS[item].max;
    if (same) {
      const all = same[1] + n;
      same[1] = Math.min(most, all);
      if (all > most) this.lay(item, all - most, p);
    } else {
      if (hand[0] && other[0]) this.lay(hand[0], hand[1], p);
      p.bag = [[item, Math.min(most, n)], hand[0] && !other[0] ? hand : other];
    }
  }
  spend(p) {
    if (--p.bag[0][1] <= 0) p.bag = [p.bag[1], [ITEM.NONE, 0]];
  }

  swap(p) {
    const { t } = this.sim;
    if (!p.bag[1][0] || t < (this.swapAt.get(p.id) ?? -1e9) + SWAP_MS - SWAP_SLACK_MS) return;
    this.swapAt.set(p.id, t);
    this.sim.dropJob(p);
    p.bag = [p.bag[1], p.bag[0]];
  }

  take(p, id) {
    const { sim } = this, d = sim.things.find(q => q.id === id && q.mode === THING.LYING);
    if (!d || !canTake(p.bag, d.item) || sim.t < (this.takeAt.get(p.id) ?? -1e9) + SWAP_MS - SWAP_SLACK_MS || Math.abs(d.y - p.y) > SAME_FLOOR || Math.hypot(d.x - p.x, d.z - p.z) > SEARCH.reach + REACH_SLACK) return;
    if (!sim.touches(p.x, p.y + 1, p.z, d.x, d.y + 0.15, d.z, () => false)) return;
    this.takeAt.set(p.id, sim.t);
    sim.dropJob(p);
    this.pick(p, d);
  }
  pick(p, d) {
    this.remove(d);
    this.give(p, d.item, d.n);
    this.sim.emit('loot', { by: p.id, box: PICKED_UP, item: d.item });
  }
  /** Walking over something picks it up if that costs nothing. */
  stepOver(p) {
    if (!p.bag.some(s => !s[0] || s[1] < ARMS[s[0]].max)) return;
    const { sim } = this, d = sim.things.find(q => q.mode === THING.LYING && Math.abs(q.y - p.y) < 1 && Math.hypot(q.x - p.x, q.z - p.z) <= THINGS.pickR
      && sim.t - (this.fell.get(q.id) ?? -1e9) >= THINGS.pickMs && this.fits(p, q.item));
    if (d) this.pick(p, d);
  }

  /** The kid goes to bed: whatever he carried stays here. */
  bonked(p) {
    const { sim } = this, at = sim.level.spots[p.spot]?.exit ?? p;                 // not into the bed he lies under
    sim.dropJob(p);
    p.bag.forEach(([item, n], i) => { if (item) this.lay(item, n, { x: at.x + (i ? 0.25 : -0.25), y: at.y ?? p.y, z: at.z }); });
    p.bag = emptyBag();
  }

  // ---- things in the house ------------------------------------------------------------------

  add(d) {
    const { sim } = this, used = new Set(sim.things.map(q => q.id));
    do this.lastId = this.lastId % 255 + 1; while (used.has(this.lastId));
    const thing = { id: this.lastId, item: ITEM.NONE, mode: THING.LYING, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, by: '', n: 1, at: 0, ...d };
    const lying = thing.mode === THING.LYING, alike = sim.things.filter(q => (q.mode === THING.LYING) === lying);
    if (alike.length >= (lying ? THINGS.lying : THINGS.set)) {
      const still = alike.filter(q => q.mode !== THING.FLYING), count = id => still.filter(q => q.by === id).length;
      const most = lying ? null : still.map(q => q.by).reduce((a, b) => (count(b) > count(a) ? b : a), still[0]?.by);
      this.remove(still.find(q => lying || q.by === most) ?? alike[0]);
    }
    sim.things.push(thing);
    return thing;
  }
  remove(d) { this.sim.things = this.sim.things.filter(q => q !== d); this.fell.delete(d.id); }
  lay(item, n, at) {
    const { sim } = this, d = this.add({ item, n, x: at.x, z: at.z, y: floorUnder(sim.world, at.x, at.y + 0.3, at.z, FOOT) });
    this.fell.set(d.id, sim.t);
  }

  /** Furniture went to pieces. The bat takes the loot along, everything else spills it; a full floor swallows the rest. */
  boxBroken(prop, byBat) {
    const { sim } = this, box = getBoxes(sim.level).find(b => b.prop === prop);
    if (!box || sim.opened[box.index] || sim.phase !== PHASE.SEEKING) return;
    sim.opened[box.index] = true;
    if (byBat || sim.things.filter(d => d.mode === THING.LYING).length >= SPILL_BELOW) return;
    const item = this.roll(box, false);
    if (ARMS[item]) this.lay(item, ARMS[item].n, box);
  }

  // ---- using --------------------------------------------------------------------------------

  use(p, item, yaw, pitch, rt = this.sim.t) {
    const { sim } = this, { t } = sim, arm = ARMS[item];
    if (!arm || item !== p.bag[0][0] || t < p.useReadyAt - GUN.slackMs) return;
    if (sim.phase !== PHASE.SEEKING && !arm.trap) return;                        // "Save it for Tung Tung"
    pitch = clamp(pitch, -1.4, 1.4);
    sim.dropJob(p);
    p.yaw = yaw; p.pitch = pitch;
    if (arm.trap) { if (!this.setTrap(p, item, yaw)) return; }
    else if (item === ITEM.FLASH) this.throwFlash(p, yaw, pitch);
    else if (item === ITEM.CLOCK) this.set(p, item, { x: p.x, y: floorUnder(sim.world, p.x, p.y + FOOT, p.z, FOOT), z: p.z, yaw }, t + arm.fuseMs);
    else this.shoot(p, item, yaw, pitch, clamp(t - rt, 0, GUN.rewindMs));
    p.useReadyAt = Math.max(t, p.useReadyAt) + arm.cool;
    this.spend(p);
  }

  set(p, item, at, when, n = 1) {
    const d = this.add({ item, mode: THING.SET, x: at.x, y: at.y, z: at.z, yaw: at.yaw, by: p.id, n, at: when });
    this.sim.emit('set', { by: p.id, thing: d.id });
    return d;
  }
  setTrap(p, item, yaw) {
    const at = placeTrap(this.sim.world, this.sim, p, yaw, item);
    return at.ok && this.set(p, item, at, this.sim.t + ARMS[item].armMs, ARMS[item].uses ?? 1);
  }
  throwFlash(p, yaw, pitch) {
    const at = throwArc(this.sim.world, muzzle(p), yaw, pitch);
    this.breakGlass(p, at.panes);
    this.set(p, ITEM.FLASH, { ...at, yaw }, this.sim.t + ARMS[ITEM.FLASH].popMs);
  }

  shoot(p, item, yaw, pitch, rewind) {
    const { sim } = this, { t } = sim, arm = ARMS[item], from = muzzle(p), back = { x: Math.sin(yaw), z: Math.cos(yaw) };
    p.shotAt = t; p.shotItem = item;
    if (item === ITEM.BAZOOKA) {
      this.add({ item, mode: THING.FLYING, ...from, yaw, pitch, by: p.id, at: t });
      sim.noise('shot', p, p.x, p.z, p.y, arm.noise);
      sim.tumble(p, { dx: back.x, dz: back.z, v: 0, up: 0, ms: arm.spinMs, kind: 3 });
      return;
    }
    if (t - (this.noiseAt.get(p.id) ?? -1e9) >= SHOT_NOISE_MS) { this.noiseAt.set(p.id, t); sim.noise('shot', p, p.x, p.z, p.y, arm.noise); }
    const him = sim.seeker, at = t - rewind, foe = him && !isDown(sim.wood, t) ? sim.sample(him, at) : null, batted = foe && this.batsAway(him, foe, at, p);
    let damage = 0, hits = 0;
    for (const [y, q] of item === ITEM.SHOTGUN ? pelletDirs(yaw, pitch) : [[yaw, pitch]]) {
      const shot = castShot(sim.world, from, y, q, foe, arm.range);
      this.breakGlass(p, shot.panes);
      if (!shot.foe) continue;
      hits++;
      damage += arm.pellets ? Math.round(between(arm.dmg, arm.far, clamp((shot.dist - arm.near) / (arm.range - arm.near), 0, 1))) : arm.dmg;
    }
    if (hits && batted) this.clang(him);
    else if (hits) this.hurt(p, damage, { kind: item, dir: dirOf(-back.x, -back.z), hits });
    if (item === ITEM.SHOTGUN) sim.tumble(p, { dx: back.x, dz: back.z, ...RECOIL, ms: arm.sitMs, kind: 2 });
    else if (p.bot && !p.air) { const a = sim.aux.get(p.id).actor; a.vx += back.x * arm.kick; a.vz += back.z * arm.kick; }
  }
  /** Bullets go through glass and leave none, unless the list of impacts is getting long. */
  breakGlass(p, panes) {
    const { sim } = this, { ruin } = sim.world;
    for (const id of panes) {
      if (sim.isBroken(id) || ruin.entries >= PLACES) continue;
      const b = sim.pieces[id];
      sim.wreck(ruin.hit(hitCode(b, b.x, b.y, b.z, p.x, b.y, p.z)));
      sim.emit('break', { piece: id, by: p.id });
    }
  }

  // ---- the bat strikes back -------------------------------------------------------------------

  /** Was the bat out in front of him at that moment, on the side the shot comes from? */
  batsAway(him, { x, z, yaw }, at, from) {
    return him.swingAt > 0 && at >= him.swingAt && at < him.swingAt + SWING.windupMs + SWING.activeMs && Math.abs(angDiff(Math.atan2(x - from.x, z - from.z), yaw)) <= BAT_ARC;
  }
  clang(him) {
    if (this.clangOf === him.swingAt) return;
    this.clangOf = him.swingAt;
    this.sim.emit('clang', { by: him.id });
  }
  /** The bat is live: every trap in its arc breaks, harmlessly. True if there was one. */
  batted(him) {
    const { sim } = this;
    let any = false;
    for (const d of sim.things) {
      if (d.mode !== THING.SET || Math.abs(d.y - him.y) > SAME_FLOOR || Math.hypot(d.x - him.x, d.z - him.z) > SWING.range || !sim.inArc(him, d.x, d.z)) continue;
      if (sim.touches(him.x, him.y + 1.2, him.z, d.x, d.y + 0.15, d.z, () => false)) { this.smashThing(d, him); any = true; }
    }
    return any;
  }
  slammed(x, z, storey, r) {
    for (const d of this.sim.things) if (d.mode === THING.SET && storeyAt(d.y) === storey && Math.hypot(d.x - x, d.z - z) <= r) this.smashThing(d, this.sim.seeker);
  }
  smashThing(d, him) {
    this.remove(d);
    if (isTrap(d.item) && him) this.sim.award(him, SCORE.smashTrap);
    this.sim.emit('snap', { thing: d.id, how: 2, x: d.x, y: d.y, z: d.z });
  }

  // ---- his wood ----------------------------------------------------------------------------------

  /** Whom he cannot be hurt by right now: anybody. */
  isGuarded() { const { sim } = this, { wood, t } = sim; return sim.phase !== PHASE.SEEKING || t < wood.guardUntil || wood.falls >= WOOD.falls; }

  /**
   * Knocks wood off him. by = player or null; kind = the item; dir = which way it throws him; place = where a trap holds him.
   * @returns what came off
   */
  hurt(by, amount, { kind, dir = 0, hits = 0, place = null }) {
    const { sim } = this, { wood, t } = sim, him = sim.seeker;
    if (!him || this.isGuarded()) return 0;
    const taken = Math.min(wood.hp, amount);
    wood.hp -= taken;
    if (by?.role === 'hider') sim.award(by, taken * SCORE.wood);
    if (wood.hp <= 0) { this.fall(by, him); return taken; }
    const calm = t < wood.calmUntil;
    if (kind === ITEM.GLOCK) this.slow(DRAG.CHIPS, ARMS[kind].slow[1]);
    else if (kind === ITEM.SHOTGUN) { if (hits >= PUSH_PELLETS && !calm) this.jolt(him, 0, dir); }
    else if (kind === ITEM.CLAYMORE || kind === ITEM.BAZOOKA) { if (!calm) this.jolt(him, kind === ITEM.BAZOOKA ? 2 : 1, dir); }
    else if (kind === ITEM.BEARTRAP) {
      if (!calm) this.hold(him, ARMS[kind].holdMs, place);
      wood.foot = true;
      this.slow(DRAG.TRAP, (calm ? 0 : ARMS[kind].holdMs) + ARMS[kind].slow[1]);
    } else if (kind === ITEM.BRICKS) this.slow(DRAG.HOP, ARMS[kind].slow[1]);
    return taken;
  }

  /**
   * A floor has come down on him (how 'under') or with him ('ride'). It costs him wood, and he lies there for a moment, unless he has just been thrown,
   * held or felled: then nobody takes his feet away again. A kid whose blast has brought that floor down gets the credit; most of the time it is his own work.
   * @returns whether he lies down
   */
  crushed(him, bay, how) {
    const { sim } = this, calm = sim.t < sim.wood.calmUntil, by = sim.player(sim.collapse.blame.get(bay));
    if (!this.hurt(by?.role === 'hider' ? by : null, CRUSH[how], { kind: how }) || calm || isDown(sim.wood, sim.t)) return false;
    this.control(him, COLLAPSE.stunMs);
    return true;
  }

  /** Soft control: the strongest counts, the same one again only lasts longer. */
  slow(drag, ms) {
    const { wood, t } = this.sim, running = t < wood.dragUntil;
    if (running && DRAG_SPEED[wood.drag] < DRAG_SPEED[drag]) return;
    if (!running || wood.drag !== drag) this.dragFrom = t;
    wood.drag = drag;
    wood.dragUntil = Math.max(running && wood.drag === drag ? wood.dragUntil : 0, t + ms);
  }
  /** For the host's check of his moves: 1 until word of the slow-down must have reached him. */
  speedLimit(lag) {
    const { wood, t } = this.sim;
    return t < wood.dragUntil && t - this.dragFrom > WOOD.graceMs + lag ? DRAG_SPEED[wood.drag] : 1;
  }

  /** Whatever he was up to is off, and nothing but a fall takes his feet away again before `ms` and a rest have passed. */
  control(him, ms) {
    const { sim } = this, aux = sim.aux.get(him.id);
    sim.wood.calmUntil = sim.t + ms + WOOD.calmMs;
    this.hush();
    aux.swing = null; aux.slamAsked = -Infinity;
    him.swingAt = 0;
    if (him.slamAt && !sim.slam) { him.slamAt = 0; him.ult = 1; }
  }
  /** He forgets that he has knocked: nobody has to answer somebody who lies on the floor. */
  hush() { if (this.sim.call && !this.sim.call.done) this.sim.call = null; }
  jolt(him, kind, dir) {
    const { sim } = this, { v, up, ms } = JOLT[kind], { wood } = sim;
    this.control(him, ms);
    wood.joltUntil = sim.t + ms;
    wood.jolt = { n: (wood.jolt.n + 1) % 16, kind, dir };
    sim.launch(him, dir, v, up);
  }
  hold(him, ms, at) {
    const { sim } = this, to = at ?? him;
    this.control(him, ms);
    sim.wood.holdUntil = sim.t + ms;
    sim.place(him, to.x, floorUnder(sim.world, to.x, to.y + FOOT, to.z, ROLE.seeker.radius), to.z);
  }
  fall(by, him) {
    const { sim } = this, { wood, t } = sim;
    wood.falls++;
    this.control(him, WOOD.downMs);
    Object.assign(wood, { hp: 0, foot: false, joltUntil: 0, holdUntil: 0, blindUntil: 0, dragUntil: 0, drag: DRAG.NONE });
    sim.place(him, him.x, floorUnder(sim.world, him.x, him.y + FOOT, him.z, ROLE.seeker.radius), him.z);
    for (const p of sim.freeHiders) sim.award(p, p === by ? SCORE.fall : SCORE.fallShare);
    if (wood.falls >= WOOD.falls) wood.guardUntil = t + WOOD.timberMs + WOOD.guardMs;
    else {
      wood.guardUntil = t + WOOD.downMs + WOOD.guardMs;
      sim.phaseEnd = Math.max(sim.phaseEnd - clockCut(sim.settings.seekSec, wood.kids), Math.min(sim.phaseEnd, t + WOOD.downMs));
      sim.schedulePings();
    }
    sim.emit('timber', { by: by?.id ?? '', left: WOOD.falls - wood.falls });
  }

  // ---- time ----------------------------------------------------------------------------------------

  step(dt) {
    const { sim } = this, { wood, t } = sim, seeking = sim.phase === PHASE.SEEKING;
    if (this.seenRuin !== sim.world.ruin.version) {                              // the floor or the table under a thing may be gone
      this.seenRuin = sim.world.ruin.version;
      for (const d of sim.things) if (d.mode !== THING.FLYING) d.y = floorUnder(sim.world, d.x, d.y + LIFT, d.z, FOOT);
    }
    for (const p of sim.freeHiders) {
      if (p.job === JOB.SEARCH) this.stepSearch(p);
      if (p.spot < 0 && t >= p.stunUntil && sim.things.length) this.stepOver(p);
    }
    if (!seeking) return;
    if (wood.hp <= 0 && wood.falls < WOOD.falls && !isDown(wood, t)) wood.hp = woodFor(wood.kids);
    for (const d of [...sim.things]) {
      if (d.mode === THING.FLYING) this.fly(d, dt);
      else if (d.mode === THING.SET && d.item === ITEM.FLASH) { if (t >= d.at) this.pop(d); }
      else if (d.mode === THING.SET && d.item === ITEM.CLOCK) this.ring(d, dt);
    }
    this.stepTraps();
  }

  ring(d, dt) {
    const { sim } = this, since = sim.t - d.at;
    if (since >= ARMS[ITEM.CLOCK].ringMs) { this.remove(d); return; }
    if (since >= 0 && Math.floor(since / RING_EVERY_MS) > Math.floor((since - dt) / RING_EVERY_MS)) sim.noise('decoy', { id: d.by }, d.x, d.z, d.y);
  }

  pop(d) {
    const { sim } = this, { t, wood } = sim, him = sim.seeker, arm = ARMS[ITEM.FLASH];
    this.remove(d);
    sim.emit('boom', { by: d.by, how: 2, x: d.x, y: d.y, z: d.z });
    sim.noise('boom', { id: d.by }, d.x, d.z, d.y, arm.noise);
    if (!him || t < this.flashRest || this.isGuarded()) return;
    const eye = { x: him.x, y: him.y + ROLE.seeker.eye, z: him.z }, light = { x: d.x, y: d.y + 0.25, z: d.z };
    if (Math.hypot(eye.x - light.x, eye.y - light.y, eye.z - light.z) > arm.radius || !lineOfSight(sim.world, eye, light)) return;
    const away = Math.abs(angDiff(Math.atan2(him.x - d.x, him.z - d.z), him.yaw)) > Math.PI / 2;
    this.hush();
    wood.blindUntil = t + (away ? arm.backMs : arm.blindMs);
    this.flashRest = wood.blindUntil + arm.restMs;
  }

  // ---- rockets and blasts ------------------------------------------------------------------------------

  fly(d, dt) {
    const { sim } = this, { t } = sim, arm = ARMS[ITEM.BAZOOKA], him = sim.seeker, back = d.by === sim.seekerId;
    if (t - d.at > arm.lifeMs) { this.explode(d, d, null); return; }
    if (!back && him && this.batsAway(him, him, t, d) && Math.hypot(d.x - him.x, d.z - him.z) <= ROCKET_REACH && Math.abs(d.y - him.y - 1) < 1.5) {
      const shooter = sim.player(d.by), target = shooter?.status === 'alive' && shooter.role === 'hider' ? { x: shooter.x, y: shooter.y + 0.7, z: shooter.z } : null;
      Object.assign(d, target ? lookAt(d, target) : { yaw: d.yaw + Math.PI, pitch: -d.pitch }, { by: him.id, at: t });
      sim.award(him, SCORE.returnRocket);
      this.clang(him);
      return;
    }
    const foe = back || !him || isDown(sim.wood, t) ? null : him, step = arm.speed * dt / 1000, shot = castShot(sim.world, d, d.yaw, d.pitch, foe, step);
    this.breakGlass(d, shot.panes);
    if (back) {
      const [dx, dy, dz] = dirVec(d.yaw, d.pitch);
      for (const p of sim.freeHiders) {
        const k = clamp((p.x - d.x) * dx + (p.y + 0.6 - d.y) * dy + (p.z - d.z) * dz, 0, shot.dist);
        if (p.spot < 0 && Math.hypot(d.x + dx * k - p.x, d.y + dy * k - p.y - 0.6, d.z + dz * k - p.z) < ROCKET_TOUCH) { this.explode(d, { x: d.x + dx * k, y: d.y + dy * k, z: d.z + dz * k }, null); return; }
      }
    }
    if (shot.foe || shot.nx || shot.ny || shot.nz) this.explode(d, { x: shot.x + shot.nx * 0.05, y: shot.y + shot.ny * 0.05, z: shot.z + shot.nz * 0.05 }, shot.foe ? him : null);
    else Object.assign(d, { x: shot.x, y: shot.y, z: shot.z });
  }

  explode(d, at, struck) {
    const { sim } = this, arm = ARMS[ITEM.BAZOOKA], him = sim.seeker, by = sim.player(d.by);
    this.remove(d);
    sim.emit('boom', { by: d.by, how: 1, x: at.x, y: at.y, z: at.z });
    sim.noise('boom', { id: d.by }, at.x, at.z, at.y, arm.noise);
    this.blast(at, arm.reach, by);
    if (!him || d.by === him.id) return;
    const chest = chestOf(him), near = Math.hypot(chest.x - at.x, (chest.y - at.y) * 0.7, chest.z - at.z) <= arm.splashR && lineOfSight(sim.world, { x: at.x, y: at.y + 0.1, z: at.z }, chest);
    const [dx, , dz] = dirVec(d.yaw, 0);
    if (struck) this.hurt(by, arm.dmg, { kind: ITEM.BAZOOKA, dir: dirOf(dx, dz) });
    else if (near) this.hurt(by, arm.splash, { kind: ITEM.BAZOOKA, dir: dirOf(him.x - at.x, him.z - at.z) });
  }

  /** What a blast does to the house and to kids who stand too close. by = player or null: a floor that gives way because of it is his. */
  blast(at, reach, by = null) {
    const { sim } = this, { t } = sim, storey = storeyAt(at.y), metres = reach * REACH_STEP, { ruin } = sim.world;
    this.quietUntil = t + TRAP.blastRestMs;
    const throwOff = q => this.blowOver(q, at);
    for (const p of sim.freeHiders) if (p.spot < 0 && Math.abs(p.y - at.y) < SAME_FLOOR && Math.hypot(p.x - at.x, p.z - at.z) <= BLAST_TUMBLE.r) throwOff(p);
    if (at.x < 0 || at.z < 0 || at.x > WORLD || at.z > WORLD || at.y > sim.level.storeys * STOREY_H) return;      // beyond the fence or over the roof there is nothing to break
    const before = ruin.version, c = ruin.slamTo(slamCode(sim.pieces, at.x, at.z, storey), metres, PLACES);
    if (ruin.version !== before) sim.collapse.cause = by?.id ?? '';                // what gives way now is his doing
    if (ruin.version !== before) for (const o of sim.openings) if (sim.world.boards[o.index] && o.storey === storey && breakDistance(o, at.x, at.z) <= metres) sim.setBoards(o.index, 0);
    sim.wreck(c, throwOff);
  }
  blowOver(p, at) {
    const dx = p.x - at.x, dz = p.z - at.z;
    this.sim.tumble(p, { dx: dx || dz ? dx : 1, dz, ...TUMBLE, ms: BLAST_TUMBLE.ms, kind: 1 });
    this.sim.emit('knock', { target: p.id });
    this.sim.noise('yell', p);
  }

  // ---- traps --------------------------------------------------------------------------------------------

  /** One trap per tick, the nearest one on the way he has come since the last. */
  stepTraps() {
    const { sim } = this, { t, wood } = sim, him = sim.seeker, was = this.was;
    if (!him) return;
    this.was = { x: him.x, y: sim.aux.get(him.id).hovers ? floorUnder(sim.world, him.x, him.y, him.z, FOOT) : him.y, z: him.z, ep: him.ep };
    if (this.isGuarded() || t < wood.joltUntil || t < wood.holdUntil) return;
    const to = this.was, from = was?.ep === him.ep ? was : to;
    let best = null;
    for (const d of sim.things) {
      if (d.mode !== THING.SET || !isTrap(d.item) || t < d.at) continue;
      const k = this.springs(d, from, to), far = k === null ? Infinity : Math.hypot(between(from.x, to.x, k) - d.x, between(from.z, to.z, k) - d.z);
      if (far < (best?.far ?? Infinity)) best = { d, k, far };
    }
    if (!best) return;
    const { d, k } = best, by = sim.player(d.by), arm = ARMS[d.item], place = { x: between(from.x, to.x, k), y: between(from.y, to.y, k), z: between(from.z, to.z, k) };
    if (by?.role === 'hider' && (d.item !== ITEM.BRICKS || d.n === arm.uses)) sim.award(by, SCORE.trap);
    if (d.item === ITEM.CLAYMORE) {
      this.remove(d);
      sim.emit('boom', { by: d.by, how: 0, x: d.x, y: d.y, z: d.z });
      sim.noise('boom', { id: d.by }, d.x, d.z, d.y, arm.noise);
      this.hurt(by, arm.dmg, { kind: d.item, dir: dirOf(him.x - d.x, him.z - d.z) });
      this.blast(d, arm.reach, by);
      return;
    }
    sim.emit('snap', { thing: d.id, how: d.item === ITEM.BRICKS ? 1 : 0, x: d.x, y: d.y, z: d.z });
    sim.noise('snap', { id: d.by }, d.x, d.z, d.y, arm.noise);
    if (d.item === ITEM.BEARTRAP || --d.n <= 0) this.remove(d); else d.at = t + arm.gapMs;
    this.hurt(by, arm.dmg, { kind: d.item, place });
  }

  /** Where on the way from a to b (0..1) the trap goes off, or null: never through a wall or a closed door. */
  springs(d, a, b) {
    const { sim } = this, arm = ARMS[d.item], dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
    const near = len2 < 1e-9 ? 1 : clamp(((d.x - a.x) * dx + (d.z - a.z) * dz) / len2, 0, 1);
    const looks = d.item === ITEM.CLAYMORE;
    if (looks && sim.t < this.quietUntil) return null;
    for (const k of [near, 1]) {
      const x = a.x + dx * k, y = between(a.y, b.y, k), z = a.z + dz * k;
      if (Math.abs(y - d.y) >= (looks ? 1.2 : TRAP.over) || Math.hypot(x - d.x, z - d.z) > (looks ? arm.trigger : arm.radius)) continue;
      if (looks && Math.abs(angDiff(Math.atan2(d.x - x, d.z - z), d.yaw)) > arm.arcDeg * Math.PI / 360) continue;
      if (sim.touches(d.x, d.y + 0.25, d.z, x, y + 0.6, z, () => false)) return k;
    }
    return null;
  }
}
