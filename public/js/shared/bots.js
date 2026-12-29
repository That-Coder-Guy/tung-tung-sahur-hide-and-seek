// AI players. A BotBrain turns what its player could see and hear into the same held input and actions a human would send.
// Fairness: positions of others are only read through sees() (field of view, range, line of sight), sound events, or while the
// game itself shows a marker on them. Memory of what was perceived lives in this.target / this.threat / this.lead.
import { CELL, GRID, STOREY_H, STRUCT, storeyAt, ears, PHASE, ROLE, SWING, DOOR, CALL, TAUNT, NOISE, STAMINA, SLAM, BOARD, fwd, angDiff, clamp, rng } from './constants.js';
import { raycast, lineOfSight, floorUnder, roomAt, cellOf } from './physics.js';
import { getBreakables, getOpenings, holdsBoards, breakDistance } from './breakables.js';
import { dangerAt } from './collapse.js';
import { findPath, clearLine, distanceField, fieldAt, randomReachable, connected } from './nav.js';
import { ITEM, JOB, isGun, callRest } from './arms.js';
import { armedKid, waryLog, fallen } from './bot-arms.js';

const SEEKER_FOV = 110 * Math.PI / 180, HIDER_FOV = 200 * Math.PI / 180;
const SIGHT = 18, SIGHT_CROUCHED = 10;     // metres at which a standing / crouched body is noticed
const REACTION_MS = 250;
const FOOTFALL = 5;                         // walking is heard this far away
const UNCONVINCING = { decoy: 0.4, step: 0.65, door: 0.65, land: 0.65, crash: 0.3, ping: 0.4, hammer: 0.35, boardOff: 0.5, loot: 0.4, shot: 0.1, boom: 0.2, snap: 0.3, yell: 0.3 };
const WEIGHT = { ping: 3, cough: 3, taunt: 3, step: 2, land: 2, crash: 3, decoy: 1.5, door: 1, rustle: 1, hammer: 2.5, boardOff: 1.5, loot: 2, shot: 4, boom: 2.5, snap: 2, yell: 3 };      // chance that the seeker ignores a sound
const EARSHOT = { break: 14, crack: 14, slam: 20, boardHit: 14, boardOff: BOARD.noiseRadius };        // metres
const SMASH_BLOWS = 5, SMASH = 3.5, PRY = 2.5;               // what boards on the way cost Sahur and hiders, metres per hit left
const RUN = 3, SHUN = 2;                    // phases of a floor (see structure.js): from RUN on everybody gets off it and out from under it, one that is as bad as SHUN is no place to stay
const STUCK_MS = 1200, STUCK_DIST = 0.4;
const PATIENCE_MS = 4000;                   // in plain view, but he gets no closer: Sahur takes the house apart instead
const AIR = 3, IDLE_MS = 3000, GONE_MS = 6000, SHUN_MS = 8000;      // that many blows into the air in one place, or that long out of reach, and he goes somewhere else; how long he beats at a ceiling without having seen the kid on it; how long he then leaves that kid alone
const PERCH_MS = 1200;                      // longer than it takes to walk off a piece of furniture
const WHIFF_MS = 100000;                    // nothing seen or heard of anybody for this long: a hunch where to look next
const UPSTAIRS = 2.5, STAY = 0.3;           // how much a hider likes each higher storey, for equal room to hide; chance to stay on the storey once the hunt is on

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (a, b) => Math.atan2(a.x - b.x, a.z - b.z);
const level3 = (a, b) => Math.abs((a.y ?? 0) - (b.y ?? 0)) < 1.6;                       // on the same floor
const within3 = (a, b, r) => level3(a, b) && dist(a, b) < r;
const isFree = p => p.status === 'alive' && !(p.spot >= 0);

const plans = new WeakMap();                          // world -> when a bot last looked for a way out { t }, and how far Sahur has to everywhere { his }
export class BotBrain {
  constructor(id, seed, skill = 1) {
    this.id = id;
    this.skill = skill;
    this.rnd = rng(seed);
    this.nerve = this.rnd();                // 0 timid .. 1 cheeky
    this.pace = 0.9 + this.rnd() * 0.1;     // not everybody walks at full tilt
    this.dash = 1;                          // share of the full sprint speed; see seek()
    this.turnRate = 6 + this.rnd() * 2;     // rad/s
    this.sway = this.rnd() * 10;
    this.stuckCount = 0;
    this.reset(null);
  }

  /** view: see SPEC. Returns { input, actions } for the next step of this player's actor. */
  think(view, dtMs) {
    Object.assign(this, { view, t: view.t, level: view.level, world: view.world, me: view.self, actor: view.self.actor });
    this.dt = dtMs / 1000;
    this.actions = [];
    this.move = this.gaze = null;
    if (view.events.some(e => e.type === 'boardUp')) this.pathUntil = 0;            // the way may be shut now
    const round = `${view.level.seed}/${view.self.role}`;
    if (this.round !== round || (view.phase === PHASE.HIDING && this.phase !== PHASE.HIDING)) this.reset(round);
    if (this.phase !== view.phase) { this.phase = view.phase; this.phaseStart = this.t; }
    if (view.self.status === 'alive' && !this.leaveBay()) {
      if (view.self.role === 'seeker') this.seek(); else if (view.self.role === 'hider') this.hide();
    }
    if (this.waits()) { this.gaze ??= { yaw: yawTo(this.actor, this.move) }; this.move = this.anchor = null; }
    return { input: this.drive(this.dt), actions: this.actions };
  }

  /** The floor under me or the ceiling over me is about to come down: out, the shortest way. True while at it. */
  leaveBay() {
    const me = this.actor, { ruin } = this.world, bad = p => { const { on, over } = dangerAt(ruin, p.x, p.y, p.z); return Math.max(on, over) >= RUN; };
    if ((this.phase !== PHASE.SEEKING && this.phase !== PHASE.HIDING) || this.t < this.me.stunUntil || (me.role === 'seeker' && this.isHelpless()) || !bad(me)) { this.wayOut = null; return false; }
    if (this.me.spot >= 0) { if (this.t >= (this.leftT ?? 0)) { this.actions.push(['leave']); this.leftT = this.t + 400; } return true; }
    if (this.me.job) this.actions.push(['stop']);
    if (!this.wayOut || this.t > this.wayOut.until) {
      if (!this.myTurn()) return false;
      const field = distanceField(this.world, me, { windows: me.role === 'hider', drops: me.role === 'hider' || 'tall', limit: 12 }), y = storeyAt(me.y) * STOREY_H; let best = null;
      for (let dx = -10; dx <= 10; dx += 0.5) for (let dz = -10; dz <= 10; dz += 0.5) {
        const p = { x: me.x + dx, y, z: me.z + dz }, d = p.x > 0.5 && p.z > 0.5 && p.x < GRID * CELL - 0.5 && p.z < GRID * CELL - 0.5 ? fieldAt(field, p) : Infinity;
        if (d < 12 && d < (best?.d ?? Infinity) && !bad(p)) best = { ...p, d };
      }
      this.wayOut = { ...best, none: !best, until: this.t + 1500 }; this.path = null;
    }
    if (this.wayOut.none) return false;                               // nowhere to go: down with it, then
    this.plan = this.scan = this.escape = null;
    this.goTo(this.wayOut, { sprint: true, within: 0.2, drift: 0.1, windows: me.role === 'hider', drops: me.role === 'hider' || 'tall' });
    return true;
  }
  /** Felled, blind, thrown or held: then even Tung Tung goes down with the floor. */
  isHelpless() { const { wood } = this.view; return !!wood && (fallen(wood, this.t) || this.t < Math.max(wood.blindUntil, wood.joltUntil, wood.holdUntil)); }
  /** Discs over every bay that gives way, for the searches: rather around it. */
  falling() {
    const { ruin } = this.world; if (this.discs?.ruin === ruin && this.discs.version === ruin.version) return this.discs.list;
    const list = [];
    for (const id of ruin.overdue()) {
      const { box, storey } = ruin.frame.bays[id], nx = Math.max(1, Math.round((box.x1 - box.x0) / 2.2)), nz = Math.max(1, Math.round((box.z1 - box.z0) / 2.2));
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) for (const k of [storey, storey - 1]) list.push({ x: box.x0 + (box.x1 - box.x0) * (i + 0.5) / nx, y: k * STOREY_H, z: box.z0 + (box.z1 - box.z0) * (j + 0.5) / nz, r: 1.5, cost: 5 });
    }
    this.discs = { ruin, version: ruin.version, list }; return list;
  }
  /** On the brink of a bay that gives way: better wait until it is down. Whoever runs for it runs. */
  waits() {
    const me = this.actor, m = this.move; if (!m || this.wayOut || !this.falling().length || (me.role === 'hider' && this.t < this.fleeUntil)) return false;
    const d = dist(me, m), q = d < 0.01 ? me : { x: me.x + (m.x - me.x) / d * 0.7, z: me.z + (m.z - me.z) / d * 0.7 }, { on, over } = dangerAt(this.world.ruin, q.x, me.y, q.z); return Math.max(on, over) >= RUN;
  }
  /** Is this a place where the ceiling hangs, or the floor? */
  isShaky(p) { const { on, over } = dangerAt(this.world.ruin, p.x, p.y ?? 0, p.z); return Math.max(on, over) >= SHUN; }

  reset(round) {
    Object.assign(this, {
      wayOut: null, leftT: 0, discs: null, walled: null,
      round, phase: null, yaw: null, yawV: 0, path: null, goal: null, pathUntil: 0, noPathT: 0, anchor: null, dodge: null, doorT: 0, boardT: 0, closeDoor: -1, jams: [], trouble: [], smash: null,
      // seeker
      target: null, sightings: new Map(), lead: null, checks: [], checked: new Map(), visits: new Map(), floors: [], shrugged: new Map(), scan: null, place: null, lungeAt: 1.4, nextCallT: 0, readyT: 0, clueT: -1e9, siege: null, sight: null, whiffT: 0, shunned: null,
      // hider
      threat: null, alarmT: 0, fleeUntil: 0, plan: null, chore: null, refused: new Map(), startT: 0, heardCall: 0, answerAt: 0, exposedT: 0, wave: null, hop: false,
      decoyT: 0, airOut: 0.03 + this.rnd() * 0.2,
      // the arsenal, both sides of it
      errand: null, trips: null, looted: 0, appetite: this.nerve < 0.2 ? 1 : 2 + Math.floor(this.rnd() * 3), outMs: 0, stalkT: 0, burst: null, aimT: 0, nextFightT: 0, gadgetT: 0,
      known: [], judged: new Map(), openSeen: new Set(), boxT: 0, stumbleT: 0, stumbleYaw: 0,
    });
  }

  chance(perSecond) { return this.rnd() < perSecond * this.dt; }
  between(a, b) { return a + this.rnd() * (b - a); }

  // ---- senses --------------------------------------------------------------------------------------------------

  sees(p, fov) {
    const me = this.actor, d = dist(me, p), eye = ROLE[me.role].eye;
    if (!isFree(p) || d > (p.crouch ? SIGHT_CROUCHED : SIGHT)) return false;
    if (d > 0.8 && Math.abs(angDiff(yawTo(me, p), me.yaw)) > fov / 2) return false;
    const R = ROLE[p.role], h = p.crouch ? R.crouchEye : R.eye, from = { x: me.x, y: me.y + (me.crouch ? ROLE[me.role].crouchEye : eye), z: me.z };
    return lineOfSight(this.world, from, { x: p.x, y: p.y + h, z: p.z }) || lineOfSight(this.world, from, { x: p.x, y: p.y + h * 0.6, z: p.z });
  }

  /** Sound events of others within earshot, with an error that grows with the distance. */
  heard() {
    const out = [];
    for (const e of this.view.events) {
      if (e.by === this.id || !(e.type in EARSHOT || e.type === 'noise' || e.type === 'door')) continue;
      const at = e.type === 'door' ? this.level.doors[e.door] : e.op >= 0 ? getOpenings(this.level)[e.op] : e.piece >= 0 ? getBreakables(this.level)[e.piece] : e;
      const r = e.type === 'noise' ? e.r : EARSHOT[e.type] ?? NOISE.doorRadius, d = ears(this.actor, at);
      if (d > r) continue;
      const err = d * 0.12;
      out.push({ kind: e.kind ?? e.type, by: e.by, d, t: this.t, x: at.x + this.between(-err, err), y: at.y ?? 0, z: at.z + this.between(-err, err) });
    }
    return out;
  }

  /** Has this hiding spot been smashed? */
  isSmashed(spot) {
    if (this.spotPieces?.level !== this.level) {
      this.spotPieces = Object.assign([], { level: this.level });
      for (const b of getBreakables(this.level)) if (b.spot >= 0) this.spotPieces[b.spot] = b.id;
    }
    return this.world.ruin.isGone(this.spotPieces[spot.id]);
  }

  // ---- seeker --------------------------------------------------------------------------------------------------

  seek() {
    if (this.phase !== PHASE.SEEKING) return;                        // blindfolded, counting
    const { slamAt, stunUntil } = this.me, { wood } = this.view;
    if (fallen(wood, this.t) || this.t < stunUntil) { this.path = this.anchor = this.smash = null; return; }      // felled, or a ceiling has got him
    if (wood && this.t < wood.blindUntil) return this.stumble();
    if (slamAt && this.t - slamAt < SLAM.windupMs + SLAM.recoverMs) return this.watchThemFly();         // rooted
    this.dash = 0.68 * this.skill + (1 - this.skill) * 0.5;           // Sahur's bots are a shade slower than a determined human
    this.lookForHiders();
    this.listenForHiders();
    this.watchTraps();
    this.watchBoxes();
    this.parry();
    if (this.clearTrap()) return;
    if (this.wantsToSlam()) { this.actions.push(['slam']); this.readyT = 0; return; }
    if (this.getDown()) return;
    if (this.smash && !(this.target?.d < 2.5)) return this.smash.box === undefined ? this.smashThrough() : this.smashBox();
    if (this.target) {
      this.whiffT = this.t;
      if (this.isBeyondReach()) return this.besiege();
      if (this.target) return this.chase();
    }
    if (this.t - Math.max(this.whiffT, this.phaseStart) > WHIFF_MS) this.sniff();
    if (this.glimpse && !(this.lead?.weight > 3)) { this.gaze = { yaw: yawTo(this.actor, this.glimpse) }; return; }      // stops: was there something?
    if (this.view.self.callReadyAt <= this.t && this.t > this.nextCallT && this.t - this.phaseStart > 15000 && this.chance(0.07)) {
      this.actions.push(['call']);
      this.nextCallT = this.t + callRest(this.view.wood?.kids ?? 9) + this.between(0, 20000);
    }
    if (this.scan) return this.lookAround();
    if (this.checks.length) return this.checkSpot(this.checks[0]);
    if (this.lead) return this.followLead();
    this.patrol();
  }

  /** The ground slam: with somebody close by, or after sitting on it for too long. */
  wantsToSlam() {
    if (!(this.me.ult >= 1) || this.t - this.me.swingAt < SWING.windupMs + SWING.activeMs) return false;
    if (this.view.call && !this.view.call.done) return false;
    this.readyT ||= this.t;
    if (!(this.target?.d < 4) && dangerAt(this.world.ruin, this.actor.x, this.actor.y, this.actor.z).over >= SHUN) return false;         // it would come down on his own head
    if (this.target && this.target.d < SLAM.radius - 2) this.clueT = this.t;
    if (this.target?.d < 2.5 && !this.siege) return false;           // the bat will do
    if (this.siege) return this.target && dist(this.actor, this.target) < (level3(this.actor, this.target) ? SLAM.radius : SLAM.near) - 0.5;
    return (this.t - this.clueT < 1500 && this.chance(3)) || (this.t - this.readyT > 45000 && !this.target);
  }

  /** Whoever the wave knocks down yells: go for the closest one as soon as the bat is out of the ground. */
  watchThemFly() {
    this.path = null;
    for (const e of this.view.events) {
      const p = e.type === 'knock' && this.view.players.find(q => q.id === e.target), d = p ? dist(this.actor, p) : Infinity;
      if (p && !(this.lead?.weight > 3 && this.lead.d < d)) { this.lead = { x: p.x, y: p.y, z: p.z, d, t: this.t, weight: 4 }; this.checks = []; this.scan = this.target = null; }
    }
    if (this.lead?.weight > 3) this.gaze = { yaw: yawTo(this.actor, this.lead) };
  }

  lookForHiders() {
    const { players, events } = this.view;
    let best = null;
    this.glimpse = null;
    for (const p of players) {
      if (p.role !== 'hider' || p.id === this.id) continue;
      if (p.status !== 'alive') { this.sightings.delete(p.id); if (this.target?.id === p.id) this.target = null; continue; }
      if (p.revealUntil > this.t) {                                  // the game shows a marker: everyone would walk there
        if (p.spot >= 0) this.suspect(p.spot, true);
        else if (!best) best = { id: p.id, x: p.x, y: p.y, z: p.z, vx: 0, vz: 0, t: this.t, d: dist(this.actor, p), rank: ears(this.actor, p) };
        continue;
      }
      const s = this.sightings.get(p.id);
      if (this.shunned?.id === p.id && this.t < this.shunned.until && ears(this.actor, p) > 3) continue;          // he has just given up on that one
      if (!this.sees(p, SEEKER_FOV)) { if (s && this.t - s.at(-1).t > 400) this.sightings.delete(p.id); continue; }
      const track = s ?? [], d = dist(this.actor, p);
      track.push({ t: this.t, x: p.x, y: p.y, z: p.z });
      if (!s) this.sightings.set(p.id, track);
      const notice = this.target?.id === p.id || p.stunUntil > this.t ? REACTION_MS : (REACTION_MS + 55 * d + (p.moving ? 0 : 400) + (p.crouch ? 300 : 0)) / this.skill;
      if (this.t - track[0].t < notice) { if (track.length > 2) this.glimpse = p; continue; }
      // React to where the body was a moment ago, extrapolated: this is what makes the aim human.
      while (track.length > 2 && track[1].t <= this.t - REACTION_MS) track.shift();
      const old = track[0], mid = track[Math.min(3, track.length - 1)], span = Math.max(0.05, (mid.t - old.t) / 1000);
      const seen = { id: p.id, y: old.y, vx: (mid.x - old.x) / span, vz: (mid.z - old.z) / span, t: this.t };
      seen.x = old.x + seen.vx * (this.t - old.t) / 1000; seen.z = old.z + seen.vz * (this.t - old.t) / 1000;
      seen.d = dist(this.actor, seen);
      seen.rank = ears(this.actor, seen) * (this.target?.id === p.id ? 0.6 : 1);     // stick with the current prey
      if (!best || seen.rank < best.rank) best = seen;
    }
    if (best) { this.target = best; this.scan = null; this.lead = null; }
    for (const e of events) {
      if (e.type !== 'enter') continue;
      const spot = this.level.spots[e.spot], known = this.target?.id === e.by;
      if (known && this.t - this.target.t < 700 || this.watches(spot)) { this.suspect(e.spot, true); if (known) this.target = null; }
    }
  }

  watches(spot) {
    const me = this.actor;
    if (dist(me, spot) > SIGHT || Math.abs(angDiff(yawTo(me, spot), me.yaw)) > SEEKER_FOV / 2) return false;
    return lineOfSight(this.world, { x: me.x, y: me.y + ROLE.seeker.eye, z: me.z }, { x: spot.exit.x, y: spot.y + 0.9, z: spot.exit.z });
  }

  listenForHiders() {
    for (const n of this.heard()) {
      if (n.d < SLAM.radius - 2 && n.kind !== 'decoy') this.clueT = this.t;
      if (n.kind === 'rustle' || n.kind === 'cough') {               // comes from inside a hiding spot
        const near = this.nearestSpots(n, n.kind === 'rustle' ? 1.6 : 3.5)[0];
        if (near && this.rnd() < (n.kind === 'cough' ? 0.4 : 0.12) * this.skill) { this.suspect(near.id); continue; }
      }
      const source = n.kind + n.by;                                  // footsteps repeat: shrug them off (or not) for a few seconds
      if (this.target || this.t < (this.shrugged.get(source) ?? 0)) continue;
      if (this.rnd() < (UNCONVINCING[n.kind] ?? 0)) { this.shrugged.set(source, this.t + 5000); continue; }
      const weight = (WEIGHT[n.kind] ?? 1) - n.d * 0.05;
      if (!this.lead || weight >= this.lead.weight || this.t - this.lead.t > 6000) { this.lead = { ...n, weight }; this.scan = null; }
    }
  }

  /** Has the prey been in view for a while without getting closer? It stands on a lamp, a rail, a ledge without a way to it. */
  isBeyondReach() {
    const { target, sight } = this, d = dist(this.actor, target) + 2 * Math.abs(target.y - this.actor.y);
    if (sight?.id !== target.id || (!this.siege && (d < sight.d - 0.7 || this.t - sight.seen > 4000))) { this.sight = { id: target.id, d, t: this.t, seen: this.t }; this.siege = null; return false; }
    if (this.t - target.t < 300) {
      sight.seen = this.t;
      if (this.siege && this.t - this.siege.from > 500 && level3(this.actor, target) && connected(this.world, this.actor, target, { boards: SMASH })) { this.siege = this.sight = null; return false; }      // it came down
    }
    if (this.t - sight.t < PATIENCE_MS) return false;
    this.siege ??= { from: this.t, until: this.t + 30000, at: null };
    if (this.t > this.siege.until) { this.siege = this.sight = null; if (this.t - target.t > 1000) this.target = null; return false; }
    return true;
  }
  /** Gets as near as he can and beats at whatever is between them, or lets the ground slam bring the prey down. */
  besiege() {
    const { target, siege } = this, me = this.actor;
    // Blow after blow into the air, or nothing within reach of the bat: once more from another place, then he looks for another kid. If the prey has not been seen for a while, it is long gone.
    const blow = this.lastBlow(); if (blow) siege.misses = blow > 0 ? 0 : (siege.misses ?? 0) + 1;
    if (siege.misses >= AIR || (siege.idleT && this.t - siege.idleT > IDLE_MS) || (siege.there && this.t > siege.next && siege.misses !== 0) || this.t - target.t > GONE_MS) {
      if (this.t - target.t > 3000) { this.siege = this.sight = this.target = null; this.startScan(me.yaw); this.checkAround(me, 7, 0.25, 1); return; }
      if (siege.moved) { this.shunned = { id: target.id, until: this.t + SHUN_MS }; this.sightings.delete(target.id); this.siege = this.sight = this.target = null; return; }
      Object.assign(siege, { moved: true, misses: undefined, idleT: 0, at: null });
    }
    if (!siege.at || this.t > siege.next) {
      siege.next = this.t + 12000; siege.there = false;
      siege.at = this.nearTo(target, this.turns = (this.turns ?? -1) + 1) ?? (target.y > 2 && me.y < target.y - 1.5 ? { x: target.x, y: Math.max(0, target.y - STOREY_H), z: target.z } : null);      // no way up to him: from below, at the ceiling
    }
    if (siege.at && !this.goTo(siege.at, { sprint: true, within: 0.4, drops: 'tall' })) { if (this.move) siege.idleT = 0; else siege.idleT ||= this.t; return; }      // no way there any more: that is idling too
    this.path = null;
    if (!siege.there) { siege.there = true; siege.next = this.t + 3500; }
    // It has slipped away: he looks straight at the place where he saw it last, and nobody is there.
    if (this.t - target.t > 800 && dist(me, target) < 6 && lineOfSight(this.world, { x: me.x, y: me.y + ROLE.seeker.eye, z: me.z }, { x: target.x, y: target.y + 0.6, z: target.z })) {
      this.siege = this.sight = this.target = null; this.startScan(me.yaw); this.checkAround(me, 7, 0.25, 1); return;
    }
    // Overhead: any blow counts for the whole ceiling (see structure.js), so he turns to where there is most of it instead of beating the wall he stands at.
    const { ruin } = this.world, over = target.y - me.y > 1.6 && dist(me, target) < 1.5 ? ruin.baysAt(me.x, me.y, me.z).over : -1, bay = over >= 0 && ruin.frame.bays[over].box;
    const yaw = yawTo(me, bay ? { x: (bay.x0 + bay.x1) / 2, z: (bay.z0 + bay.z1) / 2 } : target), d = Math.max(0.3, dist(me, target)), pitch = clamp(Math.atan2(target.y + 0.4 - me.y - 1.35, d), -1.2, 1.2);
    this.gaze = { yaw, pitch };
    if (d > 2.4) { siege.idleT ||= this.t; return; }
    siege.idleT = 0;
    if (this.view.self.swingReadyAt > this.t || Math.abs(angDiff(yaw, me.yaw)) > 0.4) return;
    this.actions.push(['swing', yaw, pitch, this.t]);
  }
  /** What became of his bat since the last look: 1 it hit something, -1 only air, 0 nothing yet. */
  lastBlow() { let n = 0; for (const e of this.view.events) if (e.by === this.id) { if (e.type === 'whiff') n = -1; else if (e.type === 'crack' || e.type === 'break') n = 1; } return n; }
  /** The place his feet take him to from which p is closest: beside it, or right under it, where the ceiling is in reach of the bat. Two turns of three only beside it, if that is close: whoever sits on a rail or a sill does not fall with the ceiling. */
  nearTo(p, turn = 2) {
    const beside = turn % 3 < 2;
    const field = distanceField(this.world, this.actor, { boards: SMASH, drops: 'tall' }), k = storeyAt(p.y); let best = null;
    for (const storey of k && !beside ? [k, k - 1] : [k]) for (let dx = -7; dx <= 7; dx += 0.5) for (let dz = -7; dz <= 7; dz += 0.5) {
      const q = { x: p.x + dx, y: storey * STOREY_H, z: p.z + dz }; if (q.x < 0.5 || q.z < 0.5 || q.x > GRID * CELL - 0.5 || q.z > GRID * CELL - 0.5) continue;
      const far = Math.hypot(dx, dz), way = fieldAt(field, q), d = far + way * 0.02 + (storey < k ? 0.6 : far > 1.6 ? 2.5 : 0); if (way < Infinity && d < (best?.d ?? Infinity)) best = { ...q, d };
    }
    return beside && !(best && dist(best, p) < 3.5) ? this.nearTo(p) : best;
  }
  /** A hunch: roughly where somebody is who has kept out of sight and out of earshot for too long. */
  sniff() {
    this.whiffT = this.t;
    const near = this.view.players.filter(p => p.role === 'hider' && isFree(p)).sort((a, b) => ears(this.actor, a) - ears(this.actor, b))[0];
    if (!near || this.lead) return;
    const at = this.nearTo({ x: near.x + this.between(-3, 3), y: near.y, z: near.z + this.between(-3, 3) });
    if (at) { this.lead = { x: at.x, y: at.y, z: at.z, d: dist(this.actor, at), t: this.t, weight: 1.2, kind: 'whiff' }; this.scan = null; }
  }

  chase() {
    const goal = this.target, me = this.actor, age = this.t - goal.t;
    if (age > 250) {                                                 // out of sight: run to where it was heading
      const ahead = { x: goal.x + goal.vx * 0.8, y: goal.y, z: goal.z + goal.vz * 0.8 };
      if (!goal.guess) goal.guess = clearLine(this.world, goal, ahead) ? ahead : { x: goal.x, y: goal.y, z: goal.z };
      if (!this.goTo(goal.guess, { sprint: true, within: 0.7, drops: 'tall' }) && age < 3500) return;
      this.target = null;
      this.startScan(goal.vx || goal.vz ? Math.atan2(-goal.vx, -goal.vz) : me.yaw);
      this.checkAround(me, 7, 0.25, 1);
      return;
    }
    const d = dist(me, goal), lead = Math.min(0.5, d / 8), ahead = { x: goal.x + goal.vx * lead, y: goal.y, z: goal.z + goal.vz * lead };
    if (d < 9 && clearLine(this.world, me, ahead) && !this.isMined(ahead)) this.steer(ahead, { sprint: true });
    else if (d < 9 && clearLine(this.world, me, goal) && !this.isMined(goal)) this.steer(goal, { sprint: true });
    else if (!this.breach(goal, d)) this.goTo(goal, { sprint: true, within: 0.3, drift: 0.8, refresh: 600, drops: 'tall' });
    if (d < 4) this.gaze = { yaw: yawTo(me, goal) };

    // Swing when the prey should be in reach by the time the bat comes round. The threshold varies, so some swings miss.
    const T = SWING.windupMs / 1000 + 0.05, slow = 0.6 * ROLE.seeker.walk, [fx, fz] = fwd(me.yaw);
    const hit = { x: goal.x + goal.vx * T - fx * slow * T, z: goal.z + goal.vz * T - fz * slow * T };
    if (this.view.self.swingReadyAt > this.t || dist(me, hit) > this.lungeAt || d > 3 || Math.abs(goal.y - me.y) > 2 || Math.abs(angDiff(yawTo(me, goal), me.yaw)) > 0.6) return;
    this.actions.push(['swing', me.yaw + this.between(-0.2, 0.2) / this.skill, 0, this.t]);
    this.lungeAt = this.between(1.5, 2.6);
  }

  /** The prey is in view behind a hedge and the way round is long: straight through it. A wall takes far longer than any way round: only when there is none. */
  breach(goal, d) {
    const me = this.actor, dx = (goal.x - me.x) / d, dz = (goal.z - me.z) / d;
    if (d > 7 || d < 0.5 || Math.abs(goal.y - me.y) > 1.6 || !me.grounded) return false;
    const hit = raycast(this.world, me.x, me.y + 0.5, me.z, dx, 0, dz, d), kind = hit?.solid.kind;
    if ((kind !== 'wall' && kind !== 'hedge') || hit.solid.brk < 0) return false;
    if (kind === 'wall') {
      if (!(this.walled?.until > this.t && dist(this.walled, goal) < 3)) this.walled = { x: goal.x, z: goal.z, until: this.t + 2500, shut: !findPath(this.world, me, goal, { boards: SMASH, drops: 'tall' }) };
      if (!this.walled.shut) return false;
    }
    this.gaze = { yaw: yawTo(me, goal) };
    if (hit.dist > 1.1) {
      const at = { x: me.x + dx * hit.dist, y: me.y, z: me.z + dz * hit.dist };
      if (!clearLine(this.world, me, { x: at.x - dx * 0.8, y: me.y, z: at.z - dz * 0.8 })) return false;
      const way = kind === 'hedge' && findPath(this.world, me, goal, { boards: SMASH });
      if (way && way.cost < d + 5) return false;
      this.steer(at, { sprint: true });
    } else if (this.me.swingReadyAt <= this.t && Math.abs(angDiff(yawTo(me, goal), me.yaw)) < 0.4) this.actions.push(['swing', yawTo(me, goal), 0, this.t]);
    return true;
  }

  /** Stuck in a hole that is too low for him, and no better way: blow after blow at what still hangs there (mostly) or stands in his way. Never at a wall that is whole. */
  smashThrough() {
    const me = this.actor, { smash } = this, yaw = yawTo(me, smash), { ruin } = this.world, blow = this.lastBlow();
    if (blow) { smash.misses = blow > 0 ? 0 : (smash.misses ?? 0) + 1; smash.hits = (smash.hits ?? 0) + 1; }
    if (smash.misses >= 3 || smash.hits >= SMASH_BLOWS) {               // nothing there that a bat can reach, or more wall than it looked: some other way, then
      this.smash = null; this.jams = [...this.jams.slice(-4), { x: smash.x, y: me.y, z: smash.z, r: 1, cost: 20, until: this.t + 45000 }]; return;
    }
    const pitch = this.t < smash.until ? [0.85, 0.6, 0].find(p => { const s = raycast(this.world, me.x, me.y + 1.35, me.z, -Math.sin(yaw) * Math.cos(p), Math.sin(p), -Math.cos(yaw) * Math.cos(p), SWING.range)?.solid; return s?.kind === 'wall' && s.brk >= 0 && ruin.marks[s.brk]; }) : undefined;
    if (pitch === undefined) { this.smash = null; return; }
    if (smash.around === undefined) {
      const way = this.goal && findPath(this.world, me, this.goal, { boards: SMASH, drops: 'tall', avoid: this.jams });
      smash.around = !!way && !way.some(p => dist(p, smash) < 0.8);
    }
    if (smash.around) { this.smash = null; return; }
    this.path = null;
    this.gaze = { yaw, pitch };
    if (this.me.swingReadyAt > this.t || Math.abs(angDiff(yaw, me.yaw)) > 0.3) return;
    this.actions.push(['swing', yaw, pitch, this.t]);
    this.jams = [];
  }

  /** Fallen onto a desk or a stump of a wall, his head may be in the hole above: he cannot walk off.
   *  One blow, and it is gone from under him; if not, he tries his legs again every five seconds. */
  getDown() {
    const me = this.actor;
    let on = null;
    floorUnder(this.world, me.x, me.y, me.z, ROLE.seeker.radius - 0.01, s => { if (s.brk >= 0 && s.kind !== 'slab' && s.top > me.y - 0.05) on = s; return false; });
    if (!on) { if (me.grounded) this.perchT = 0; return false; }
    this.perchT ||= this.t;
    if ((this.t - this.perchT) % 5000 < PERCH_MS || me.y - this.floorY() < 0.35) return false;
    this.path = this.anchor = this.dodge = null;
    const at = { x: clamp(me.x, on.x0 + 0.1, on.x1 - 0.1), z: clamp(me.z, on.z0 + 0.1, on.z1 - 0.1) }, yaw = dist(me, at) > 0.05 ? yawTo(me, at) : me.yaw;
    this.gaze = { yaw, pitch: -0.6 };
    if (this.me.swingReadyAt <= this.t && Math.abs(angDiff(yaw, me.yaw)) < 0.4) this.actions.push(['swing', yaw, -0.6, this.t]);
    return true;
  }

  followLead() {
    const n = this.lead;
    if (n.unsure === undefined) {                                  // somebody on a lamp or a rail: as near as his feet take him
      n.unsure = !connected(this.world, this.actor, n, { boards: SMASH });
      if (n.unsure) Object.assign(n, this.nearTo(n));
    }
    if (!this.goTo(n, { sprint: n.weight > 3 || (n.weight > 1.5 && n.d > 5), within: 1 })) return;
    if (n.unsure || n.kind === 'whiff') this.clueT = this.t;        // somebody is about, overhead perhaps: the slam will tell
    this.lead = null;
    this.startScan(this.actor.yaw);
    this.checkAround(n, 5, 0.25, 1);
  }

  nearestSpots(at, radius) {
    return this.level.spots.filter(s => within3(s, at, radius) && !this.isSmashed(s)).sort((a, b) => dist(a, at) - dist(b, at));
  }
  /** Queue some of the hiding spots around a point, closest first; ones checked lately are left alone. */
  checkAround(at, radius, probability, max) {
    for (const s of this.nearestSpots(at, radius)) {
      if (max <= 0) break;
      if (this.t - (this.checked.get(s.id) ?? -1e9) < 25000 || this.rnd() > probability * this.skill || !lineOfSight(this.world,
        { x: at.x, y: (at.y ?? 0) + 1.75, z: at.z }, { x: s.x, y: s.box.y1 + 0.1, z: s.z })) continue;
      this.suspect(s.id);
      max--;
    }
  }
  suspect(id, urgent = false) {
    const old = this.checks.findIndex(c => c.id === id);
    if (old === 0 || (old > 0 && !urgent)) return;
    if (old > 0) this.checks.splice(old, 1);
    if (urgent) this.checks.unshift({ id, urgent, since: this.t }); else this.checks.push({ id, since: this.t });
    if (urgent) this.scan = null;
  }

  checkSpot(check) {
    const spot = this.level.spots[check.id], me = this.actor, box = spot.box;
    if (!check.swungAt && this.isSmashed(spot)) { this.checks.shift(); return; }
    const gap = level3(me, spot) ? Math.hypot(me.x - clamp(me.x, box.x0, box.x1), me.z - clamp(me.z, box.z0, box.z1)) : 99;
    const facing = Math.abs(angDiff(yawTo(me, spot), me.yaw));
    const inReach = gap < 1.2 && this.touches(spot);
    if (check.swungAt) {
      this.gaze = { yaw: yawTo(me, spot) };
      if (this.t - check.swungAt < SWING.windupMs + SWING.activeMs + 80) return;
      this.checked.set(check.id, this.t);
      this.checks.shift();
      return;
    }
    if (!inReach && !this.goTo(spot.exit, { sprint: check.urgent, within: 0.3 }) && this.t - (check.startT ??= this.t) < 15000) return;
    if (!inReach && gap > 1.5) { this.checks.shift(); return; }       // could not get there
    this.gaze = { yaw: yawTo(me, spot) };
    if (facing > 0.35 || this.view.self.swingReadyAt > this.t || !this.chance(6)) return;
    this.actions.push(['swing', yawTo(me, spot), 0, this.t]);
    check.swungAt = this.t;
  }
  touches(spot) {
    const me = this.actor, dx = spot.x - me.x, dy = spot.y + (spot.box.y1 - spot.y) * 0.7 - me.y - 1.3, dz = spot.z - me.z, d = Math.hypot(dx, dy, dz);
    const hit = raycast(this.world, me.x, me.y + 1.3, me.z, dx / d, dy / d, dz / d, d);
    return !hit || hit.solid.prop === spot.prop;
  }

  startScan(yaw) { this.scan = { yaw, from: this.t, until: this.t + this.between(1300, 2800), side: this.rnd() < 0.5 ? -1 : 1 }; }
  lookAround() {
    const s = this.scan, k = (this.t - s.from) / (s.until - s.from);
    this.gaze = { yaw: s.yaw + s.side * 1.6 * Math.sin(k * 6.28) };
    if (this.t >= s.until) this.scan = null;
  }

  /** Walk from room to room and around the yard, preferring places not visited for long, and poke at some hiding spots there. */
  patrol() {
    if (!this.place) {
      let best = -Infinity;
      const here = storeyAt(this.actor.y);
      for (const [id, p] of this.places().entries()) {
        const idle = Math.min(90, (this.t - (this.visits.get(id) ?? this.phaseStart - 60000)) / 1000);
        const away = storeyAt(p.y) === here ? 0 : Math.min(60, (this.t - (this.floors[storeyAt(p.y)] ?? this.phaseStart - 30000)) / 1000);
        const score = idle * 0.35 - ears(this.actor, p) * 0.7 + p.worth * 1.5 + away * 0.15 + this.rnd() * 8;
        if (score > best) { best = score; this.place = { id, ...p }; }
      }
      this.place.goal = randomReachable(this.world, this.rnd, this.place, this.place.r, { boards: SMASH, storey: storeyAt(this.place.y) });
      this.place.hurry = this.rnd() < 0.3;
    }
    const { goal, hurry, id, r } = this.place;
    if (!this.goTo(goal, { sprint: hurry && this.actor.stamina > 0.3 && dist(this.actor, goal) > 6, within: 0.6 })) return;
    this.visits.set(id, this.t);
    this.floors[storeyAt(this.actor.y)] = this.t;
    this.place = null;
    this.startScan(this.actor.yaw);
    this.checkAround(this.actor, r + 3, 0.13, 1);
    this.spoilBox();
  }
  places() {
    if (this.placeList?.level === this.level) return this.placeList;
    const list = this.level.rooms.map(r => ({ x: r.x, y: r.y, z: r.z, r: Math.min(2.5, Math.min(r.x1 - r.x0, r.z1 - r.z0) / 2) }));
    for (let x = 5; x < 40; x += 7.5) for (let z = 5; z < 40; z += 7.5) {      // yard: a coarse grid of everything not indoors
      if (!this.level.rooms.some(r => x > r.x0 - 2 && x < r.x1 + 2 && z > r.z0 - 2 && z < r.z1 + 2)) list.push({ x, y: 0, z, r: 3 });
    }
    for (const p of list) p.worth = Math.min(3, this.level.spots.filter(s => within3(s, p, p.r + 2)).length) - 1;       // where there is nothing to hide in he looks last
    return this.placeList = Object.assign(list, { level: this.level });
  }

  // ---- hider ---------------------------------------------------------------------------------------------------

  hide() {
    if (this.phase !== PHASE.HIDING && this.phase !== PHASE.SEEKING) return;
    if (this.phase === PHASE.SEEKING) { this.watchForSeeker(); this.answerCall(); this.mischief(); this.jumpWave(); }
    if (this.t < this.me.stunUntil) { this.path = this.plan = this.errand = null; this.startFleeing(); return; }          // flat on my back
    if (this.me.spot >= 0) return this.stayHidden();
    if (this.me.job === JOB.BOARD) return this.hammer();
    if (this.me.job === JOB.SEARCH) return this.rummage();
    if (this.fight()) return;
    if (this.threat && (this.t < this.fleeUntil || this.isAlarming())) return this.flee();
    this.startT ||= this.t + this.between(200, 1400);
    if (this.t < this.startT) return;
    if (this.wantsErrand()) return this.runErrand();
    if (!this.plan) { this.plan = this.choosePlan(); this.chore = this.trapChore() ?? this.pickChore(); }
    if (this.chore) return this.chore.trap ? this.doTrap() : this.doChore();
    if (this.plan.spot >= 0) this.goHide(); else this.lurk();
  }

  watchForSeeker() {
    const seeker = this.view.players.find(p => p.role === 'seeker' && p.status === 'alive'), me = this.actor;
    if (!seeker) { this.threat = null; return; }
    const d = ears(me, seeker), inSpot = this.me.spot >= 0;
    // On the run people keep glancing back (and the camera hangs behind them anyway).
    const seen = !inSpot && this.sees(seeker, this.t < this.fleeUntil ? 6.3 : HIDER_FOV), close = d < FOOTFALL && seeker.moving;
    let at = seen || close ? seeker : null;
    for (const n of this.heard()) if (n.by === seeker.id) at ??= n;
    for (const e of this.view.events) if (e.type === 'call' && e.by === seeker.id) at ??= e;
    if (at) {
      // Spotted: he has me in view and is not just glancing past.
      const spotted = seen && Math.abs(angDiff(yawTo(seeker, me), seeker.yaw)) < 0.7 && d < (me.crouch ? SIGHT_CROUCHED : 18);
      this.threat = { x: at.x, y: at.y ?? 0, z: at.z, t: this.t, seen, spotted, d: ears(me, at), seenT: seen ? this.t : this.threat?.seenT ?? -1e9 };
    } else if (this.threat && this.t - this.threat.t > 9000) this.threat = null;
    if (this.view.events.some(e => e.type === 'reveal' && e.target === this.id)) this.exposedT = this.t + this.between(300, 900);
    if (this.exposedT && this.t > this.exposedT) {                   // the marker gave me away: better be somewhere else
      this.exposedT = 0;
      if (inSpot) this.actions.push(['leave']);
      this.threat ??= { ...this.level.seekerSpawn, t: this.t, d: 20, seenT: 0 };
      this.startFleeing();
    } else if (inSpot) {
      // He smashes his way from one hiding spot to the next, and this one may follow: the nervous ones make a run for it.
      const rummage = this.view.events.some(e => e.type === 'search' && !e.found && ears(this.level.spots[e.spot], me) < 8);
      if (rummage && this.rnd() < 0.7 - 0.4 * this.nerve) { this.actions.push(['leave']); this.startFleeing(); }
    }
  }

  /** The bat goes up for a slam: most try to be in the air when the wave arrives. */
  jumpWave() {
    const slam = this.view.events.find(e => e.type === 'slam');
    if (slam && dist(this.actor, slam) < (level3(this.actor, slam) ? SLAM.radius : SLAM.near) + 3) this.wave = { x: slam.x, z: slam.z, at: slam.t + SLAM.windupMs, jump: this.rnd() < 0.6 * this.skill, early: this.between(120, 300) };
    if (slam && this.wave && this.me.job) this.actions.push(['stop']);
    if (!this.wave) return;
    const eta = this.wave.at + dist(this.actor, this.wave) / SLAM.speed * 1000 - this.t;
    if (eta > this.wave.early) return;
    this.hop = this.wave.jump && this.me.spot < 0;
    this.wave = null;
  }

  isAlarming() {
    const { threat } = this, near = threat.spotted ? 14 : threat.seen ? 8 + 3 * (1 - this.nerve) : 2.5;
    if (this.t - threat.t > 300 || threat.d > near) { this.alarmT = 0; return false; }
    this.alarmT ||= this.t + this.between(REACTION_MS, 500) / this.skill;
    if (this.t < this.alarmT) return false;
    this.startFleeing();
    return true;
  }
  startFleeing() {
    this.alarmT = 0;
    this.fleeUntil = this.t + 2500;
    this.plan = this.chore = this.escape = this.errand = this.burst = null;
  }

  flee() {
    const { threat } = this, me = this.actor, fresh = this.t - threat.t < 300;
    this.strikeBack();
    if (fresh && (threat.spotted || threat.d < 6)) this.fleeUntil = this.t + this.between(1800, 3200);
    if ((!this.escape || this.t > this.escape.until) && this.myTurn()) {
      const had = this.his ?? plans.get(this.world).his, his = this.his = this.t - this.his?.t < 500 ? this.his : this.fieldOfSahur();
      if (his === had) { this.escape = this.planEscape(his.field); this.his = null; }              // else next time: a phone feels both at once
      return;                                                                                      // and the way there is looked for in the next tick
    }
    if (!this.escape) return;
    const sprint = threat.d < 9 || fresh;
    const arrived = this.goTo(this.escape, { sprint, windows: true, drops: true, refresh: 1e9, within: 0.5, avoid: this.escape.avoid, boards: this.escape.boards, drift: 0.01 });
    if (arrived) this.escape = null;
    this.slamDoor();
    // Out of his sight for a moment and next to a hiding spot: dive in.
    if (this.t - threat.seenT > 700 && this.t >= this.me.noSpotUntil && this.chance(3)) {
      const spot = this.nearestSpots(me, 4).find(s => this.isUsable(s) && clearLine(this.world, me, s.exit));
      if (spot) { this.plan = { spot: spot.id, hurry: true }; this.fleeUntil = 0; }
    }
  }

  /** The point with the best head start on the seeker; hiders may use windows, he may not. Boards are pulled off only if nothing else helps. */
  planEscape(his) {
    const way = this.bestEscape(his);
    if (way.lead > 2 || !this.world.boards.some(Boolean)) return way;
    const pried = this.bestEscape(his, PRY);
    return pried.lead > way.lead + 2 ? pried : way;
  }
  bestEscape(his, boards) {
    const { threat } = this, me = this.actor, avoid = [{ x: threat.x, y: threat.y, z: threat.z, r: 5, cost: 5 }];
    const mine = distanceField(this.world, me, { windows: true, drops: true, avoid, boards, limit: 34 });
    const eye = { x: threat.x, y: threat.y + ROLE.seeker.eye, z: threat.z };
    let best = null;
    for (let i = 0; i < 40; i++) {
      const p = randomReachable(this.world, this.rnd, me, i < 30 ? 14 : 26, { boards: PRY }), m = fieldAt(mine, p), h = Math.min(50, fieldAt(his, p));
      if (m > 34) continue;
      const lead = h - m;
      let score = (this.isShaky(p) ? -6 : 0) + Math.min(lead, 10) + Math.min(h, 25) * 0.25 + this.rnd() * 2;
      if (score > (best?.score ?? -Infinity) - 3 && !lineOfSight(this.world, eye, { x: p.x, y: p.y + 1, z: p.z })) score += 3;
      if (!best || score > best.score) best = { ...p, score, lead };
    }
    best ??= { ...randomReachable(this.world, this.rnd, me, 10), lead: 0 };
    return { ...best, boards, avoid, until: this.t + this.between(1300, 2200) };
  }

  /** How far Sahur has to walk. Whoever flees from the same place at the same time shares the answer. */
  fieldOfSahur() {
    const { x, y, z } = this.threat, { ruin } = this.world, last = plans.get(this.world), h = last?.his;
    if (h && this.t - h.t < 500 && this.t >= h.t && h.version === ruin.version && Math.abs(h.y - y) < 0.3 && Math.hypot(h.x - x, h.z - z) < 0.6) return h;
    const field = distanceField(this.world, this.threat, { boards: SMASH, drops: 'tall', limit: 36 }), his = { t: this.t, version: ruin.version, x, y, z, field };       // farther than that counts as 50
    plans.set(this.world, { ...last, his });
    return his;
  }

  /** Shut the door just run through in his face, or board it up if he is far enough behind. */
  slamDoor() {
    const me = this.actor, { doors } = this.level;
    if (this.closeDoor < 0) {
      this.closeDoor = doors.findIndex(d => this.world.doors[d.id] && within3(me, d, 0.35));
      if (this.closeDoor >= 0 && this.rnd() > 0.5) this.closeDoor = -2 - this.closeDoor;       // not this time
    }
    const door = doors[this.closeDoor < -1 ? -2 - this.closeDoor : this.closeDoor], d = door ? dist(me, door) : 0;
    if (door && !level3(me, door)) this.closeDoor = -1;
    if (!door || d < 0.6 || !level3(me, door)) return;
    const crowded = this.view.players.some(p => p.id !== this.id && isFree(p) && within3(p, door, 1.5));
    const { threat } = this, alone = threat.d > 8 && this.t - threat.seenT > 400;
    const way = getOpenings(this.level).find(o => o.door === door.id);
    if (d < DOOR.reach && !crowded && alone && this.me.planks > 0 && holdsBoards(way, this.world.ruin) && this.rnd() < 0.7) this.actions.push(['board', way.index]);
    else if (this.closeDoor >= 0 && this.world.doors[door.id] && d < DOOR.reach && !crowded) this.actions.push(['door', door.id]);
    this.closeDoor = -1;
  }

  isUsable(spot) { return !this.isSmashed(spot) && !this.view.spotsTaken.has(spot.id) && this.t > (this.refused.get(spot.id) ?? 0); }

  /** First the storey, then the place on it: whoever just compares places finds the stairs too long, and everybody ends up on the ground floor. */
  chooseStorey(spots) {
    const here = storeyAt(this.actor.y);
    if (this.phase === PHASE.SEEKING && this.rnd() < STAY) return here;
    const share = Array.from({ length: this.level.storeys }, (_, k) => (spots.filter(s => s.storey === k).length + 0.5 * this.level.rooms.filter(r => r.storey === k).length) * (k ? UPSTAIRS : 1));
    let left = this.rnd() * share.reduce((a, b) => a + b, 0);
    const k = share.findIndex(n => (left -= n) < 0);
    return k < 0 ? here : k;
  }

  choosePlan() {
    const me = this.actor, danger = this.threat ?? this.level.seekerSpawn, usable = this.level.spots.filter(s => this.isUsable(s)), storey = this.chooseStorey(usable);
    const wantSpot = this.rnd() < (this.phase === PHASE.HIDING ? 0.75 : this.me.breath > 0.6 ? (this.isLastHope() ? 0.8 : 0.55) : 0) * (this.has(isGun) ? 0.25 : 1);       // whoever has a gun rather keeps an eye on the door
    let best = null;
    if (wantSpot) for (const s of usable) {
      if (s.storey !== storey || (this.isShaky(s.exit) && this.rnd() > 0.2)) continue;
      const score = Math.min(20, ears(s, danger)) * 0.35 - ears(s, me) * (this.phase === PHASE.HIDING ? 0.2 : 0.45) + this.rnd() * 8;
      if (!best || score > best.score) best = { spot: s.id, score };
    }
    if (best) return best;
    // No spot: a corner out of sight.
    const eye = { x: danger.x, y: (danger.y ?? 0) + ROLE.seeker.eye, z: danger.z };
    for (let i = 0; i < 24; i++) {
      const p = randomReachable(this.world, this.rnd, me, i < 16 ? 16 : 40, { storey: i < 20 ? storey : undefined });
      if (!p || this.isThoroughfare(p)) continue;
      let score = Math.min(18, ears(p, danger)) * 0.3 - ears(p, me) * 0.15 + this.rnd() * 3;
      for (let k = 0; k < 8; k++) score += raycast(this.world, p.x, p.y + 0.6, p.z, Math.cos(k * 0.785), 0, Math.sin(k * 0.785), 2.5) ? 1 : 0;
      if (!lineOfSight(this.world, eye, { x: p.x, y: p.y + 0.7, z: p.z })) score += 3;
      if (this.isShaky(p)) score -= 8;
      if (!best || score > best.score) best = { spot: -1, x: p.x, y: p.y, z: p.z, score };
    }
    return best ?? { spot: -1, x: me.x, y: me.y, z: me.z, score: 0 };          // cut off from everything: here, then
  }

  /** Doorways and stairs have walls close by on both sides, but they are the last place to hide in, and nobody could shut the door. */
  isThoroughfare(p) {
    return this.level.struct[cellOf(p.x, p.y, p.z)] === STRUCT.STAIR
      || getOpenings(this.level).some(o => o.door >= 0 && Math.abs(o.y - p.y) < 1.5 && breakDistance(o, p.x, p.z) < 0.6);
  }

  /** Now and then, the timid more often: board up a way into the room to hide in. One always stays open. */
  pickChore() {
    const { plan, me } = this, hiding = this.phase === PHASE.HIDING, at = plan.spot >= 0 ? this.level.spots[plan.spot].exit : plan;
    if (!(me.planks > 0) || (hiding ? this.view.phaseEnd - this.t < 6000 : !this.isCalm()) || this.rnd() > (hiding ? 0.65 : 0.4) - 0.3 * this.nerve) return null;
    const room = roomAt(this.level, at.x, at.y, at.z);
    if (room < 0) return null;
    const ways = [];
    for (const o of getOpenings(this.level)) for (const side of [-1, 1]) {
      const p = k => (o.axis === 'x' ? { x: o.x, y: o.y, z: o.z + side * k } : { x: o.x + side * k, y: o.y, z: o.z }), inside = p(0.5);
      if (!this.world.boards[o.index] && holdsBoards(o, this.world.ruin) && roomAt(this.level, inside.x, inside.y, inside.z) === room) ways.push({ op: o.index, door: o.door, ...p(0.8), until: this.t + 9000, tries: 0 });
    }
    if (ways.length < 2) return null;
    // Mostly doors: Sahur does not fit through a window, but a hider does.
    const windows = this.rnd() < 0.25, some = ways.filter(w => (w.door < 0) === windows), list = some.length ? some : ways;
    return list[Math.floor(this.rnd() * list.length)];
  }

  doChore() {
    const c = this.chore, me = this.actor;
    const done = this.world.boards[c.op] || this.t > c.until || c.tries > 3;
    if (done) { this.chore = null; return; }
    if (!this.goTo(c, { sprint: this.phase === PHASE.HIDING && dist(me, c) > 2, windows: true, drops: this.phase === PHASE.HIDING, within: 0.35 })) return;
    if (dist(me, c) > 0.6) { this.chore = null; return; }
    const o = getOpenings(this.level)[c.op];
    this.gaze = { yaw: yawTo(me, o) };
    if (this.t < this.boardT || Math.abs(angDiff(this.gaze.yaw, me.yaw)) > 0.6) return;
    this.actions.push(['board', c.op]);
    this.boardT = this.t + 500;
    c.tries++;
  }

  /** Rooted, hammer in hand. Drops everything if Sahur gets too close to finish. */
  hammer() {
    const { threat } = this, op = this.me.jobId, near = this.world.boards[op] ? 1.5 : 4.5;
    this.path = null;
    this.gaze = { yaw: yawTo(this.actor, getOpenings(this.level)[op]) };
    if (threat && this.t - threat.t < 400 && threat.d < near) { this.actions.push(['stop']); this.startFleeing(); }
  }

  goHide() {
    const spot = this.level.spots[this.plan.spot], me = this.actor;
    if (!this.isUsable(spot)) { this.plan = null; return; }
    const hurry = this.plan.hurry || this.phase === PHASE.HIDING;
    const there = this.goTo(spot.exit, { sprint: hurry && me.stamina > 0.1 && dist(me, spot.exit) > 2, windows: true, drops: this.phase === PHASE.HIDING, within: 0.45 });
    if (dist(me, spot.exit) < 1.2) this.gaze = { yaw: yawTo(me, spot) };
    if (!there || this.t < this.me.noSpotUntil) return;
    if (this.threat && this.t - this.threat.seenT < 500) { this.startFleeing(); return; }     // not while he is watching
    if (!this.plan.enterT) { this.actions.push(['enter', spot.id]); this.plan.enterT = this.t; }
    else if (this.t - this.plan.enterT > 700) { this.refused.set(spot.id, this.t + 20000); this.plan = null; }
  }

  stayHidden() {
    const { threat } = this, near = threat && this.t - threat.t < 4000 && threat.d < 8;
    this.path = this.plan = null;
    const breathless = this.me.breath <= (near ? 0 : this.airOut);
    const restless = this.isRestless() && this.chance(0.07 + 0.1 * this.nerve);              // out for something to defend the house with
    const brave = this.standsUp();
    if (this.phase !== PHASE.SEEKING || (!breathless && !restless && !brave) || (near && !this.chance(0.4))) return;
    this.actions.push(['leave']);
    this.airOut = 0.03 + this.rnd() * 0.2;
    this.startT = this.t + this.between(200, 600);
  }

  /** Crouch in a corner, watch the way in, and move on after a while. */
  lurk() {
    const p = this.plan, me = this.actor;
    const wary = this.threat && this.t - this.threat.t < 4000 && this.threat.d < 12;
    if (!this.goTo(p, { sprint: this.phase === PHASE.HIDING && dist(me, p) > 3, crouch: wary, windows: true, drops: this.phase === PHASE.HIDING, within: 0.4 })) return;
    this.crouching = true;
    if (!p.until) {
      Object.assign(p, { x: me.x, y: me.y, z: me.z });                 // no way there (any more)? Then here
      p.until = this.t + this.between(14000, 34000);
      let open = 0;
      for (let k = 0; k < 8; k++) {                                  // face the most open direction
        const yaw = k * 0.785, [x, z] = fwd(yaw), d = raycast(this.world, me.x, me.y + 0.6, me.z, x, 0, z, 12)?.dist ?? 12;
        if (d > open) { open = d; p.yaw = yaw; }
      }
    }
    this.gaze = { yaw: this.threat && wary ? yawTo(me, this.threat) : p.yaw + Math.sin(this.t / 1700 + this.sway) * 0.7 };
    if (this.phase === PHASE.SEEKING && !wary && (this.t > p.until || (this.isRestless() && this.chance(0.2 + 0.1 * this.nerve)))) this.plan = null;
  }

  answerCall() {
    const { call } = this.view;
    if (!call || call.done) return;
    if (this.heardCall !== call.at) {
      this.heardCall = call.at;
      this.answerAt = 0;
      if (ears(this.actor, call) > CALL.radius + 0.5) return;
      const third = call.at + (CALL.beats - 1) * CALL.beatMs + CALL.answerFromMs, r = this.rnd();
      if (r < 0.85) this.answerAt = third + this.between(REACTION_MS, 850);
      else if (r < 0.93) this.answerAt = third - this.between(100, 400);        // too eager
    }
    if (this.answerAt && this.t >= this.answerAt) { this.actions.push(['answer']); this.answerAt = 0; }
  }

  /** Taunts for points, and an alarm clock to send him elsewhere. */
  mischief() {
    if (this.me.spot >= 0) return;
    const { threat } = this, d = threat && this.t - threat.t < 3000 ? threat.d : Infinity;
    if (d > 7 && d < TAUNT.radius - 1 && !threat.spotted && this.actor.stamina > 0.8 && this.me.tauntReadyAt <= this.t && this.chance(0.12 * this.nerve)) {
      this.actions.push(['taunt']);
      if (this.plan?.until) this.plan.until = this.t;                // he knows where I am now
    }
    if (!this.has(item => item === ITEM.CLOCK)) { this.decoyT = 0; return; }
    this.decoyT ||= this.t + this.between(2000, 25000);
    if (this.t > this.decoyT && this.t >= this.me.useReadyAt && d > 6 && !this.me.job) {
      this.useOn(ITEM.CLOCK, this.actor.yaw);
      if (!(this.plan?.spot >= 0)) this.plan = null;
    }
  }

  // ---- moving --------------------------------------------------------------------------------------------------

  /** Searching the house takes a phone up to 100 ms: one bot in every tick. */
  myTurn() {
    const last = plans.get(this.world);
    if (last?.t === this.t) return false;
    plans.set(this.world, { ...last, t: this.t });
    return true;
  }

  /** Follow a path to `goal`. True once there, or when there is no way to get there. */
  goTo(goal, { sprint = false, crouch = false, within = 0.35, drift = 0.4, refresh = 4000, windows, drops, avoid, boards } = {}) {
    if (this.jams.length) { this.jams = this.jams.filter(j => this.t < j.until); if (this.jams.length) avoid = [...avoid ?? [], ...this.jams]; }
    if (!this.wayOut && this.falling().length) avoid = [...avoid ?? [], ...this.falling()];
    const a = this.actor, lifted = !a.grounded || a.y - this.floorY() > 0.3, airborne = lifted && this.path?.length;   // finish a jump before thinking again
    if (!airborne && a.grounded && dist(a, goal) <= within && Math.abs(a.y - (goal.y ?? a.y)) < 1.3) { this.path = null; return true; }
    if (!airborne && this.noWay && this.t < this.noWay.until && dist(this.noWay, goal) < drift && level3(this.noWay, goal)) return true;       // a search that fails looks at the whole house
    if (!airborne && (!this.path || dist(this.goal, goal) > drift || Math.abs(this.goal.y - (goal.y ?? 0)) > 1 || this.t > this.pathUntil)) {
      if (a.role === 'hider' && !this.myTurn()) { this.move = null; return false; }
      this.goal = { x: goal.x, y: goal.y ?? 0, z: goal.z };
      if (a.role === 'seeker' && this.known.length) avoid = [...avoid ?? [], ...this.trapDiscs()];
      const way = (cost, fall = drops) => findPath(this.world, a, goal, { windows, drops: fall, avoid, boards: cost });
      this.path = a.role === 'seeker' ? way(SMASH) ?? (drops ? null : way(SMASH, 'tall')) : way(boards) ?? (this.world.boards.some(Boolean) ? way(PRY) : null);      // cut off by a floor that is down: jump; walled in: pull
      this.pathUntil = this.t + refresh;
      this.last = { x: a.x, z: a.z };
      if (!this.path) {                                                // e.g. standing on furniture: walk off it first
        this.noPathT ||= this.t;
        if (!lifted || this.t - this.noPathT > 1500) { this.noPathT = 0; this.noWay = { ...this.goal, until: this.t + 1000 }; return true; }
        this.move = { x: goal.x, z: goal.z, sprint, crouch };
        return false;
      }
      this.noPathT = 0;
    }
    const reach = Math.max(0.18, Math.hypot(a.vx, a.vz) * 0.06);
    while (this.path.length) {
      const w = this.path[0], d = dist(a, w), final = this.path.length === 1;
      const passed = d < (w.vault ? 2 : 0.7) && (a.x - w.x) * (w.x - this.last.x) + (a.z - w.z) * (w.z - this.last.z) > 0;
      if ((d > (final ? within : reach) && !passed) || (w.drop && a.y > w.y + 1.2)) break;
      this.last = this.path.shift();
    }
    if (!this.path.length) { this.path = null; return true; }
    this.move = { ...this.path[0], next: this.path[1], sprint, crouch };
    return false;
  }

  /** The floor or tread under my feet, furniture not counted. */
  floorY() { const a = this.actor; return floorUnder(this.world, a.x, a.y, a.z, ROLE[a.role].radius, s => s.kind === 'slab' || s.kind === 'stair'); }

  /** Head straight for a point in plain view. */
  steer(p, { sprint = false } = {}) {
    this.path = null;
    this.move = { x: p.x, z: p.z, sprint, crouch: false };
  }

  /** Turns the wish (this.move, this.gaze) into held input: smooth turning, doors, vaults and getting unstuck. */
  drive(dt) {
    if (this.move && this.clearBoards(this.move)) this.move = this.anchor = null;
    const a = this.actor, m = this.move, input = { mx: 0, mz: 0, yaw: a.yaw, pitch: 0, jump: false, crouch: false, sprint: false };
    let heading = 0, throttle = 0;
    if (m) {
      this.openDoors(m);
      this.watchProgress();
      const d = dist(a, m), v = m.sprint ? ROLE[a.role].sprint : ROLE[a.role].walk;
      heading = yawTo(a, m);
      throttle = (m.sprint ? this.dash : this.pace) * (m.next ? 1 : clamp(d / (v * 0.12), 0.35, 1));
      if (this.dodge) {
        heading += this.dodge.turn;
        input.jump = !a.jumpHeld;
        if (this.t > this.dodge.until) this.dodge = null;
      } else if (((m.vault && d < 2.2 && d > 0.8) || (m.hop && d < 1.5 && d > 0.3)) && a.grounded && a.y - this.floorY() < 0.5) input.jump = !a.jumpHeld;
      // Look where the path leads, early enough to take corners smoothly.
      const ahead = m.next && d < 1 ? { x: m.x + (m.next.x - m.x) * (1 - d) * 0.5, z: m.z + (m.next.z - m.z) * (1 - d) * 0.5 } : m;
      this.gaze ??= { yaw: dist(a, ahead) > 0.3 ? yawTo(a, ahead) : a.yaw };
      input.sprint = m.sprint && a.stamina > (this.resting ? 2 * STAMINA.minToSprint : 0);
      this.resting = m.sprint && !input.sprint;
      input.crouch = m.crouch;
    } else {
      this.anchor = null;
      input.crouch = !!this.crouching;
    }
    if (this.hop) { input.jump = !a.jumpHeld; input.crouch = false; this.hop = a.jumpHeld; }
    this.crouching = false;

    this.yaw ??= a.yaw;
    if (Math.abs(angDiff(this.yaw, a.yaw)) > 0.3) { this.yaw = a.yaw; this.yawV = 0; }        // the game turned us
    const sway = m ? Math.sin(this.t / 900 + this.sway) * 0.05 : 0, diff = angDiff((this.gaze?.yaw ?? this.yaw) + sway, this.yaw);
    this.yawV += (clamp(diff * 9, -this.turnRate, this.turnRate) - this.yawV) * Math.min(1, dt * 14);
    input.yaw = this.yaw = angDiff(this.yaw + this.yawV * dt, 0);
    if (m) {
      const rel = angDiff(heading, input.yaw);
      if (Math.abs(rel) > 1.8 && !m.sprint) throttle *= 0.6;           // nobody walks backwards at full speed
      input.mx = -Math.sin(rel) * throttle;
      input.mz = Math.cos(rel) * throttle;
    }
    input.pitch = Math.sin(this.t / 1300 + this.sway) * 0.06 - (a.role === 'seeker' ? 0.1 : 0);
    return input;
  }

  openDoors(m) {
    const a = this.actor; if (a.role === 'seeker' || this.t < this.doorT) return;           // he runs them open
    for (const { door, index } of getOpenings(this.level)) {
      const d = this.level.doors[door];
      if (!d || this.world.doors[door] || this.world.boards[index] || !within3(a, d, DOOR.reach - 0.2)) continue;
      if (!crosses(d.box, a, m) && !(m.next && crosses(d.box, m, m.next))) continue;
      this.actions.push(['door', d.id]);
      this.doorT = this.t + DOOR.toggleCooldownMs + 100;
    }
  }

  /** Boards across the next few steps: Sahur stops and smacks them, a hider pulls them off. True while at it. */
  clearBoards(m) {
    const a = this.actor, { boards } = this.world;
    const o = getOpenings(this.level).find(o => boards[o.index] && level3(o, a) && breakDistance(o, a.x, a.z) < 1 && crosses(o.box, a, m));
    if (!o) return false;
    this.gaze = { yaw: yawTo(a, o) };
    if (a.role === 'hider') {
      if (this.t >= this.boardT) { this.actions.push(['board', o.index]); this.boardT = this.t + 500; }
    } else if (this.me.swingReadyAt <= this.t && Math.abs(angDiff(this.gaze.yaw, a.yaw)) < 0.4) this.actions.push(['swing', this.gaze.yaw, 0, this.t]);
    return true;
  }

  /** No headway for a while: sidestep with a hop, then plan again. */
  watchProgress() {
    const a = this.actor, m = this.move;
    if (!this.anchor || dist(a, this.anchor) > STUCK_DIST) { this.anchor = { x: a.x, z: a.z, t: this.t }; return; }
    if (this.t - this.anchor.t < STUCK_MS) return;
    this.stuckCount++;
    this.anchor = this.path = null;
    const again = this.trouble.filter(p => dist(p, m) < 1.2 && this.t - p.t < 90000).length;      // the same place as before
    this.trouble = [...this.trouble.slice(-7), { x: m.x, z: m.z, t: this.t }];
    this.jams = [...this.jams.slice(-4), { x: m.x, y: a.y, z: m.z, r: 0.7 + 0.3 * again, cost: 12, until: this.t + 15000 * (1 + 2 * again) }];       // rubble that only looks passable: rather another way
    if (a.role === 'seeker' && !again) this.smash = { x: m.x, z: m.z, until: this.t + 12000 };
    this.dodge = { until: this.t + this.between(350, 700), turn: (this.stuckCount % 2 ? 1 : -1) * this.between(1, 2.4) };
  }
}

Object.defineProperties(BotBrain.prototype, { ...Object.getOwnPropertyDescriptors(armedKid), ...Object.getOwnPropertyDescriptors(waryLog) });

/** Does the segment p -> q cross the box (grown a little) seen from above? */
function crosses(box, p, q) {
  let t0 = 0, t1 = 1;
  for (const [o, d, lo, hi] of [[p.x, q.x - p.x, box.x0, box.x1], [p.z, q.z - p.z, box.z0, box.z1]]) {
    if (Math.abs(d) < 1e-9) { if (o < lo - 0.1 || o > hi + 0.1) return false; continue; }
    const a = (lo - 0.1 - o) / d, b = (hi + 0.1 - o) / d;
    t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 <= t1;
}
