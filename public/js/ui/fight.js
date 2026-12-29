// The kids' arsenal against Tung Tung's wood, as one player sees, hears and feels it: using what is in the hand, the recoil and the
// throws he simulates himself, everybody's shots, what the traps do, and how he falls. The rules are the host's (shared/defence.js).
import { INTERP_MS, PHASE, PLAYER_COLORS, SLAM, clamp, ears, fwd } from '../shared/constants.js';
import {
  ARMS, DRAG, DRAG_SPEED, ITEM, JOLT, PANIC_R, PICKED_UP, STUN, THING, WOOD, clockCut, getBoxes, isDown, isGun, isTrap, woodFor, yawOf,
} from '../shared/arms.js';
import { COLLAPSE } from '../shared/collapse.js';
import { castShot, chestOf, muzzle, pelletDirs, placeTrap, throwArc } from '../shared/ballistics.js';
import { lineOfSight, raycast } from '../shared/physics.js';
import { createArms } from '../render/arms.js';
import { FALL_MS, LAST_FALL_MS, RISE_MS } from '../render/characters.js';
import { KICK_MS } from '../render/kid-poses.js';
import { steady, shotAim } from './aim.js';
import { ICONS } from './icons.js';
import { ITEM_TEXT, JUNK_TEXT } from './copy.js';
import { NOTES } from './intent.js';
import { buzz } from './device.js';

const CORAL = '#ff3d9a', HONEY = '#ffe11a', TEAL = '#17dccb';
const THROWN = [[SLAM.knockOut, SLAM.knockUp], [4, 3.2], [ARMS[ITEM.SHOTGUN].kick, 1.5]];      // by stunKind: metres a second away and up
const TUMBLE_MS = 1000, RECOIL_MEMORY_MS = 1500;
const ARC_EVERY_MS = 50, ARC_DOTS = 44;
const WHITE = { in: 200, out: 600 };
const HIT_MS = 170, CLANG_MS = 520, GUN_UP_MS = 900;
const EMPTY_MS = 600;                        // after the last one the button rests: one tap too many must not taunt, or set what was in the other pocket
const LOW = 1, DUG_SEEN_MS = 700;            // furniture lower than this (metres) is looked at from above while he searches it, and that much longer
const PLACE_SEEN_MS = 1000;                  // the camera looks at a trap that long after it was put down
const HEAR = { glock: 34, shotgun: 42, bazooka: 60 };
/** What the thing is called in ICONS. */
export const iconOf = item => (item === ITEM.CLOCK ? 'alarm' : ARMS[item]?.id ?? 'hand');

/** Throws a body: from now on it flies by itself. yaw = where to. */
export function launch(a, yaw, v, up) { Object.assign(a, { vx: -Math.sin(yaw) * v, vz: -Math.cos(yaw) * v }); if (up) Object.assign(a, { vy: up, grounded: false }); }

export class Fight {
  constructor(game, THREE, { still = false } = {}) {
    Object.assign(this, { game, THREE, still, arms: null, arc: null });
    this.tip = new THREE.Vector3();
    this.reset();
  }

  /** A new round, or somebody else's. */
  reset() {
    Object.assign(this, {
      stunSeen: null,                        // stunUntil of this player as last heard, and the count of throws Tung Tung has been through
      joltSeen: null,
      recoil: null,                          // { kind, at, until, met }: the shot this player has already been thrown back by
      shots: new Map(),                      // player id -> shotAt as last seen
      wood: null, lastShot: null, mark: null, things: new Map(), firstThings: true,
      openedFrom: null, armed: false, whiteFrom: 0, blindSeen: 0, clanks: 0, falling: null, place: null, points: null, arcAt: 0, noteAt: 0, foeAt: null,
      emptyAt: null,                         // when the last one of something was used, until the button is pressed anew
      placedAt: -1e9, dugAt: -1e9,
    });
  }

  // ---- scenery --------------------------------------------------------------------------------

  /** Before the shaders are warmed up. */
  build(view, fx, quality) {
    const { THREE, game } = this;
    this.dispose();
    this.openedFrom = this.openedLevel = null; this.openedKey = undefined;           // the new furniture is shut
    this.fx = fx;
    this.arms = createArms(THREE, game.scene, { simple: quality === 'low', lightGrid: view.lightGrid, fx, side: 'hider' });
    const geometry = new THREE.BufferGeometry(), dot = new THREE.CanvasTexture(roundDot());
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_DOTS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.arc = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.11, map: dot, transparent: true, depthWrite: false, toneMapped: false, color: '#fff27a' }));
    Object.assign(this.arc, { frustumCulled: false, visible: false, name: 'arc' });
    game.scene.add(this.arc);
  }
  dispose() {
    this.arms?.dispose();
    if (this.arc) { this.arc.removeFromParent(); this.arc.geometry.dispose(); this.arc.material.map.dispose(); this.arc.material.dispose(); }
    this.arms = this.arc = null;
  }

  // ---- the bodies --------------------------------------------------------------------------------

  /** Until when this player cannot use his legs, his own shotgun included, which the host has not confirmed yet. */
  stunnedUntil(me) { return Math.max(me.stunUntil, this.recoil?.until ?? 0); }

  /** Throws are only announced by the host, the flight is simulated here. Before every step of the own actor. */
  throwOwn(S, me, a, t) {
    if (me.role === 'seeker') {
      const { jolt, joltUntil } = S.wood ?? {};
      if (jolt && this.joltSeen !== null && jolt.n !== this.joltSeen && t < joltUntil + 200) launch(a, yawOf(jolt.dir), JOLT[jolt.kind].v, JOLT[jolt.kind].up);
      this.joltSeen = jolt?.n ?? null;
      return;
    }
    const { recoil } = this;
    if (this.stunSeen !== null && me.stunUntil > this.stunSeen + 200 && me.stunUntil > t) {
      if (recoil && !recoil.met && recoil.kind === me.stunKind && t - recoil.at < RECOIL_MEMORY_MS) recoil.met = true;       // that was my own shot
      else if (THROWN[me.stunKind]) launch(a, yawOf(me.stunDir), ...THROWN[me.stunKind]);
    }
    this.stunSeen = me.stunUntil;
  }

  /** Is Tung Tung so close that furniture is for hiding, not for searching? */
  panic(S, a) {
    this.foe(S, this.game.now);                                                     // with empty hands nobody else asks where he is
    const him = this.foeAt;
    if (S.phase !== PHASE.SEEKING || !him || isDown(S.wood, this.game.now) || Math.hypot(him.x - a.x, him.y - a.y, him.z - a.z) > PANIC_R) return false;
    return lineOfSight(this.game.world, { x: a.x, y: a.y + 1, z: a.z }, { x: him.x, y: him.y + 1.5, z: him.z });
  }

  // ---- aiming and using --------------------------------------------------------------------------------

  /** The feet of Tung Tung as they are on this screen, or null while no bullet does anything to him. */
  /** Does this kid have him right before his eyes, and he is up? */
  facing(S, a, r = 10) {
    const him = this.foe(S, this.game.now);
    return !!him && Math.hypot(him.x - a.x, him.y - a.y, him.z - a.z) < r && lineOfSight(this.game.world, { x: a.x, y: a.y + 1, z: a.z }, { x: him.x, y: him.y + 1.5, z: him.z });
  }
  foe(S, t) {
    const him = S.players.find(p => p.role === 'seeker' && p.status === 'alive');
    this.foeAt = him ? this.game.history.sample(him.id, t - INTERP_MS) : null;
    return this.foeAt && !isDown(S.wood, t) ? this.foeAt : null;
  }
  get lens() { const { camera, rig } = this.game; return { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: rig.yaw, pitch: rig.pitch }; }
  aim(S, t, item) { const { world, actor, input } = this.game; return shotAim(world, this.lens, actor, this.foe(S, t), input.device, item); }
  /** Factor for the thumb on a gamepad while the cross is near him. */
  steadyHand(S, t) {
    const { arsenal, world } = this.game, foe = isGun(arsenal.hand) && S.phase === PHASE.SEEKING ? this.foe(S, t) : null, lens = this.lens;
    return foe && lineOfSight(world, lens, chestOf(foe)) ? steady(lens, foe) : 1;
  }

  /** The left mouse button, or a tap: pressed = just now, otherwise it is still held down. given = { yaw, pitch } of what was tapped, instead of the middle of the picture. Returns whether it was used. */
  use(S, me, t, pressed, given = null) {
    const { game } = this, { arsenal, audio, rig, actor: a, input } = game, item = arsenal.hand, arm = ARMS[item];
    if (this.emptyAt !== null) { if (!pressed || t - this.emptyAt < EMPTY_MS) return false; this.emptyAt = null; }
    if (!item) return pressed && game.taunt(S, me, t);
    if (me.spot >= 0 || t < this.stunnedUntil(me) || (!pressed && !given && !arm.auto)) return false;
    if (S.phase === PHASE.HIDING && !arm.trap) { if (pressed) this.refuse(NOTES.save); return false; }
    if ((S.phase !== PHASE.HIDING && S.phase !== PHASE.SEEKING) || !arsenal.canUse(t)) return false;
    const place = arm.trap ? placeTrap(game.world, S, a, given?.yaw ?? input.yaw, item) : null;
    if (place && !place.ok) { if (pressed) this.refuse(place.start ? 'Not this close to him' : 'No room here'); return false; }
    const down = arm.trap || item === ITEM.CLOCK, aim = given ?? (down ? { yaw: input.yaw, pitch: 0 } : this.aim(S, t, item)), rec = game.chars.get(me.id), back = aim.yaw + Math.PI;
    game.dropTools();
    if (given) game.turnTo(aim.yaw, t);
    arsenal.use(t, { yaw: aim.yaw, pitch: aim.pitch, rt: t - INTERP_MS });
    if (arsenal.hand !== item) this.emptyAt = t;
    if (place) this.placedAt = t;
    if (rec) Object.assign(rec, { kickAt: t, kickItem: item });
    if (down) { audio.play('set'); buzz('tap', game.settings); }
    else if (item === ITEM.FLASH) { audio.play('whoosh', { gain: 0.6 }); buzz('swing', game.settings); }
    else {
      this.fire(S, me, rec, { item, yaw: aim.yaw, pitch: aim.pitch }, t, true);
      if (item === ITEM.GLOCK) { if (a.grounded) { a.vx -= Math.sin(back) * arm.kick; a.vz -= Math.cos(back) * arm.kick; } rig.kick(0.022); rig.shake(0.05); buzz('shot', game.settings); }
      else {
        this.recoil = { kind: item === ITEM.SHOTGUN ? 2 : 3, at: t, until: t + (arm.sitMs ?? arm.spinMs), met: false };
        if (item === ITEM.SHOTGUN) launch(a, back, ...THROWN[2]);
        rig.kick(0.08); rig.shake(item === ITEM.SHOTGUN ? 0.35 : 0.45); buzz('blast', game.settings);
      }
    }
    game.coach.learned(arm.trap ? 'trap' : 'shoot');
    return true;
  }
  /** Says why not, at most once a second. */
  refuse(text) {
    const { clock, hud, audio } = this.game;
    if (clock - this.noteAt < 900) return;
    this.noteAt = clock;
    hud.note(text); audio.play('dry');
  }

  /** The bang, the flash and where it goes. The kid may be out of sight: then only the noise and the holes are left. */
  fire(S, p, rec, { item, yaw, pitch }, t, own) {
    const { game, fx } = this, { world, audio } = game, body = own ? game.actor : { ...p, ...(game.history.sample(p.id, t - INTERP_MS) ?? {}) }, from = muzzle(body), arm = ARMS[item];
    const tip = rec?.char.group.visible && rec.char.item === item ? rec.char.muzzle(this.tip) : this.tip.set(from.x - Math.sin(yaw) * 0.5, from.y, from.z - Math.cos(yaw) * 0.5);
    fx.muzzle(tip, yaw, pitch, item);
    audio.play(arm.id, { at: own ? null : { ...from }, gain: own ? 0.75 : 1, range: HEAR[arm.id], ref: 4 });
    if (item === ITEM.BAZOOKA) return;
    const foe = this.foe(S, t), many = game.quality === 'high' ? 6 : 3;
    let hits = 0;
    (item === ITEM.SHOTGUN ? pelletDirs(yaw, pitch) : [[yaw, pitch]]).forEach(([y, q], i) => {
      const shot = castShot(world, from, y, q, foe, arm.range);
      if (i < many) fx.tracer(tip, shot);
      if (shot.foe) hits++; else if ((shot.nx || shot.ny || shot.nz) && i < many) fx.hole(shot, { x: shot.nx, y: shot.ny, z: shot.nz });
    });
    this.lastShot = { t, yaw, hits };
    if (own && hits && S.phase === PHASE.SEEKING && t >= S.wood.guardUntil) this.mark = { kind: 'hit', until: t + HIT_MS };
  }

  /** Before the figures are drawn: who has shot since the last picture? */
  watchShots(S, me, t) {
    for (const p of S.players) {
      const last = this.shots.get(p.id);
      this.shots.set(p.id, p.shotAt);
      if (p === me || last === undefined || !p.shotAt || p.shotAt === last || p.role !== 'hider') continue;
      const rec = this.game.chars.get(p.id), shot = { item: p.shotItem, yaw: p.yaw, pitch: p.pitch };
      if (rec) Object.assign(rec, { kickAt: t, kickItem: p.shotItem, shot }); else this.fire(S, p, null, shot, t, false);
    }
  }

  // ---- figures -------------------------------------------------------------------------------------------

  /** The thing in somebody's hand. */
  heldBy(p, me) { return p === me ? this.game.arsenal.hand : p.bag?.[0][0] ?? 0; }
  /** Does he face where he aims, whatever way he walks? */
  faces(rec, p, me, at, t) { const item = this.heldBy(p, me); return t - (rec.kickAt ?? -1e9) < GUN_UP_MS || ((isGun(item) || item === ITEM.FLASH) && !at.sprint && p.status === 'alive'); }

  poseKid(p, rec, me, at, t) {
    const held = p.status === 'alive' ? this.heldBy(p, me) : 0, since = t - (rec.kickAt ?? -1e9), k = rec.kickItem ? since / (KICK_MS[rec.kickItem] ?? 1) : 1;
    const stunned = t < p.stunUntil, tumble = stunned && p.stunKind === 1 ? clamp(1 - (p.stunUntil - t) / TUMBLE_MS, 0, 1) : 0;
    return { held, aim: at.sprint && since > GUN_UP_MS ? 0 : 1, kick: k >= 0 && k < 1 ? k : -1, shot: rec.kickItem ?? 0, loaded: held !== ITEM.BAZOOKA || since > 0, tumble, stun: stunned && (p.stunKind === STUN.SLAM || p.stunKind === STUN.CRUSH), stunLeft: p.stunUntil - t };
  }

  /** Is he out of action for the moment: down, stuck in a trap, or blind? Then nobody need be afraid. */
  isHarmless(S, t) { const w = S.wood; return !!w && (isDown(w, t) || t < w.holdUntil || t < w.blindUntil || t < (S.players.find(p => p.role === 'seeker')?.stunUntil ?? 0)); }
  /** 0..1: how much the camera should look at the floor in front of the kid, because he has a trap in his hand or has just put one down, or because he has his head in low furniture. */
  plans(S, me, t) {
    const { arsenal, actor: a, hands } = this.game;
    const box = hands.job?.kind === 'search' ? getBoxes(this.game.level)[hands.job.id] : null;
    if (box && box.h < LOW) this.dugAt = t;                                      // a tub or a washing machine: what opens there is behind the kid otherwise
    if (t - this.dugAt < DUG_SEEN_MS) return 0.8;
    if (isGun(arsenal.hand)) return 0;
    if (t - this.placedAt < PLACE_SEEN_MS) return 1;
    return isTrap(arsenal.hand) && me.spot < 0 && !hands.job && !a.sprinting && t >= this.stunnedUntil(me) && (S.phase === PHASE.HIDING || S.phase === PHASE.SEEKING) ? (a.moving ? 0.4 : 1) : 0;
  }

  isLying(S, t) { return !!S.wood && isDown(S.wood, t); }
  /** Falling, lying, flying, limping. Drawn as it is now, not in the past, because his own page and the clock say the same. */
  poseSeeker(S, at, t) {
    const w = S.wood, stun = t < (S.players.find(p => p.role === 'seeker')?.stunUntil ?? 0), pose = { stun, fall: 0, last: false, rise: 0, forward: false, jolt: -1, joltDir: 0, launched: false, hold: t < w.holdUntil, trap: w.foot, hop: t < w.dragUntil && w.drag === DRAG.HOP, blind: t < w.blindUntil, limp: t < w.dragUntil ? 1 - DRAG_SPEED[w.drag] : 0 };
    if (isDown(w, t)) {
      const last = w.falls >= WOOD.falls, up = w.guardUntil - WOOD.guardMs, from = up - (last ? WOOD.timberMs : WOOD.downMs);
      if (this.falling?.from !== from) { const [fx, fz] = fwd(at.yaw); this.falling = { from, forward: !!raycast(this.game.world, at.x, at.y + 0.6, at.z, -fx, 0, -fz, 2.1) }; }
      Object.assign(pose, { fall: clamp((t - from) / (last ? LAST_FALL_MS : FALL_MS), 0, 1), last, forward: this.falling.forward, rise: last ? 0 : clamp(1 - (up - t) / RISE_MS, 0, 1) });
    } else if (t < w.joltUntil) Object.assign(pose, { jolt: clamp(1 - (w.joltUntil - t) / JOLT[w.jolt.kind].ms, 0, 1), joltDir: yawOf(w.jolt.dir), launched: w.jolt.kind > 0 });
    return pose;
  }

  /** After somebody's figure has moved: the shot leaves from the barrel as it is now. */
  posed(S, p, rec, t) { if (rec.shot) { const { shot } = rec; rec.shot = null; this.fire(S, p, rec, shot, t, false); } }

  // ---- every frame ------------------------------------------------------------------------------------------

  /** Once all figures stand where they stand and the hidden ones are out: things, marks and Tung Tung's wood. */
  draw(S, me, alive, t, dt) {
    const { game, arms } = this, { arsenal, actor: a, camera } = game, item = me?.role === 'hider' && alive ? arsenal.hand : 0;
    arms.side = me?.role === 'seeker' ? 'seeker' : 'hider'; arms.own = me?.id ?? null; arms.bend = this.bend ??= (x, y, z) => game.tremor.at(x, y, z); arms.onLand = this.landed ??= (x, y, z) => { this.fx.dust(x, y, z, 2); game.audio.play('knock', { at: { x, y: y + 0.2, z }, range: 14 }); };
    for (const [id, { char }] of game.chars) arms.carry(id, char);
    arms.things(S.things, t);
    const free = !!item && me.spot < 0 && !game.hands.job && t >= this.stunnedUntil(me) && (S.phase === PHASE.SEEKING || (S.phase === PHASE.HIDING && isTrap(item)));
    const { points } = game.input, aim = !free || item !== ITEM.FLASH ? null : points ? game.tap.preview(S) : this.aim(S, t, item);       // whoever taps sees the arc while the finger rests, and says himself where a trap goes
    this.place = free && isTrap(item) && !points ? { ...placeTrap(game.world, S, a, game.input.yaw, item), item } : null;
    if (aim) this.showArc(aim, t); else { this.points = null; this.arc.visible = false; }
    arms.ring(this.place ?? (this.points ? { ...this.points.at(-1), yaw: game.input.yaw, ok: true, item: ITEM.NONE } : null));
    this.sounds(S, me, t);
    this.showWood(S, me, t);
    arms.update(dt, t, camera);
  }

  showArc(aim, t) {
    if (!this.points || Math.abs(t - this.arcAt) > ARC_EVERY_MS) {
      const { game } = this, all = throwArc(game.world, muzzle(game.actor), aim.yaw, aim.pitch).points, at = this.arc.geometry.attributes.position, n = Math.min(ARC_DOTS, all.length);
      this.arcAt = t; this.points = all;
      for (let i = 0; i < n; i++) at.setXYZ(i, all[i].x, all[i].y, all[i].z);
      at.needsUpdate = true;
      this.arc.geometry.setDrawRange(2, Math.max(0, n - 2));                       // the first ones would hang right before his face
    }
    this.arc.visible = true;
  }

  /** Clocks tick and ring, rockets whizz. */
  sounds(S, me, t) {
    const { audio } = this.game, seen = this.things, next = new Map();
    for (const d of S.things) {
      const last = seen.get(d.id), same = last?.item === d.item && last.mode === d.mode;
      const s = same ? last : { item: d.item, mode: d.mode, owner: d.by, beat: null };
      Object.assign(s, { x: d.x, y: d.y, z: d.z });
      next.set(d.id, s);
      if (d.mode === THING.FLYING && !this.firstThings && (!same || s.by !== d.by)) audio.play('whizz', { at: { x: d.x, y: d.y, z: d.z }, range: 34, ref: 5, gain: same ? 1.2 : 0.8 });
      s.by = d.by;
      if (d.mode === THING.SET && d.item === ITEM.CLOCK) {
        const ringing = t >= d.at, beat = Math.floor((t - d.at) / (ringing ? 560 : 500));
        if (s.beat !== beat && t < d.at + ARMS[ITEM.CLOCK].ringMs) { s.beat = beat; audio.play(ringing ? 'alarm' : 'tick', { at: { x: d.x, y: d.y + 0.3, z: d.z }, range: ringing ? 30 : 6 }); }
      }
    }
    this.gone = [...seen].filter(([id]) => !next.has(id)).reduce((map, [id, s]) => map.set(id, s), new Map([...(this.gone ?? [])].slice(-12)));      // events about a trap come with the snapshot that no longer has it
    this.things = next; this.firstThings = false;
  }

  /** His wood wears off, chips fly, and the trap on his foot clanks. */
  showWood(S, me, t) {
    const { game } = this, w = S.wood, last = this.wood, him = S.players.find(p => p.role === 'seeker'), rec = him && game.chars.get(him.id);
    this.wood = w;
    if (!rec?.char.wear) return;                                               // not drawn yet, or still as the kid he was
    const { char } = rec, fresh = !last || last.kids !== w.kids, chest = chestOf(rec);
    char.wear(w.kids ? 1 - w.hp / woodFor(w.kids) : 0, fresh);
    if (char.clanks !== this.clanks) { this.clanks = char.clanks; if (rec.char.group.visible || him === me) game.audio.play('clank', { at: him === me ? null : { ...chest, y: rec.y + 0.1 }, range: 18, gain: 0.8 }); }
    if (fresh || w === last || w.falls !== last.falls || w.hp >= last.hp) return;
    const n = last.hp - w.hp, shot = this.lastShot && t - this.lastShot.t < 700 ? this.lastShot.yaw : t < w.joltUntil ? yawOf(w.jolt.dir) : him.yaw + Math.PI;
    char.hit(shot, n);
    if (char.group.visible) this.fx.chips(chest, { x: -Math.sin(shot), z: -Math.cos(shot) }, clamp(2 + n, 3, 10));
    game.audio.play('woodhit', { at: him === me ? null : chest, range: 26, heavy: n >= 10, gain: him === me ? 0.8 : 1 });
    if (him === me) { game.rig.shake(clamp(0.05 + n * 0.012, 0.08, 0.4)); buzz('hit', game.settings); }
  }

  // ---- the state of the display ---------------------------------------------------------------------------------

  /** 0..1: how white the flash has made his screen. */
  white(S, me, t) {
    const until = me?.role === 'seeker' ? S.wood.blindUntil : 0;
    if (until !== this.blindSeen) { this.blindSeen = until; if (until > t) { this.whiteFrom = t; this.game.audio.deafen(1500); buzz('blast', this.game.settings); } }
    return t < until ? clamp(Math.min((t - this.whiteFrom) / WHITE.in, (until - t) / WHITE.out), 0, 1) : 0;
  }
  /** The cross in the middle: { hot, mark: 'hit' | 'clang' | null, blocked: { x, y, z } | null }, or null without a gun, or where one taps what is to be hit. */
  cross(S, me, t) {
    const { arsenal, hands } = this.game, item = arsenal.hand;
    if (this.game.input.points || !(isGun(item) || item === ITEM.FLASH) || me.spot >= 0 || hands.job) return null;
    if (S.phase !== PHASE.SEEKING) return { hot: false, mark: null, blocked: null };
    const aim = this.aim(S, t, item);
    return { hot: aim.onFoe && item !== ITEM.FLASH, mark: this.mark && t < this.mark.until ? this.mark.kind : null, blocked: item === ITEM.FLASH ? null : aim.blocked };
  }
  /** The wood for the display: { left: slices still standing, k: share of the ring that is left, down }. */
  woodLeft(S, t) { const w = S.wood; return w?.kids ? { left: Math.max(0, WOOD.falls - w.falls), k: w.hp / woodFor(w.kids), down: isDown(w, t) } : null; }
  /** The prompt for Tung Tung while he can do nothing about it. */
  callout(S, t) {
    const w = S.wood, crushed = S.players.find(p => p.role === 'seeker')?.stunUntil ?? 0, up = w.guardUntil - WOOD.guardMs;
    if (isDown(w, t)) return w.falls >= WOOD.falls ? { kind: 'down', title: '*TIMBER!*', button: 'Firewood', press: null, open: false, left: 1, beat: null } : { kind: 'down', title: 'Get *up...*', button: `${WOOD.falls - w.falls} of ${WOOD.falls} rings left`, press: null, open: false, left: (up - t) / WOOD.downMs, beat: null };
    if (t < crushed) return { kind: 'down', title: 'That was the *ceiling*', button: 'Getting up', press: null, open: false, left: (crushed - t) / COLLAPSE.stunMs, beat: null };
    return t < w.holdUntil ? { kind: 'down', title: '*Stuck!*', button: 'Bear trap', press: null, open: false, left: (w.holdUntil - t) / ARMS[ITEM.BEARTRAP].holdMs, beat: null } : null;
  }

  // ---- events ------------------------------------------------------------------------------------------------------

  /** Returns true if the event was one of these. */
  event(e, S, me, t) {
    const { game, fx } = this, { audio, hud, rig, voice, coach } = game, by = S.players.find(p => p.id === e.by), own = !!me && e.by === me.id, kidSide = me?.role !== 'seeker';
    const now = S.things.find(d => d.id === e.thing), thing = (now && { item: now.item, owner: now.by }) ?? this.things.get(e.thing) ?? this.gone?.get(e.thing), at = { x: e.x, y: (e.y ?? 0) + 0.3, z: e.z }, name = own ? 'You' : by?.name ?? 'Somebody', color = by ? PLAYER_COLORS[by.color] : HONEY;
    switch (e.type) {
      case 'loot': {
        const box = e.box === PICKED_UP ? null : getBoxes(game.level)[e.box], junk = e.item === ITEM.JUNK, from = box ?? by;
        if (!from) return true;
        const kind = (e.box + S.seed) % JUNK_TEXT.length, gun = isGun(e.item);
        if (box) fx.found(game.view.boxMouth?.(e.box, by) ?? { x: box.x, y: box.y + clamp(box.h, 0.4, 1.5), z: box.z }, e.item, kind);
        audio.play(junk ? 'junk' : box ? 'found' : 'swap', { at: own ? null : { x: from.x, y: from.y + 0.8, z: from.z }, range: 9, gain: own ? 0.8 : 0.5 });
        if (own) {
          coach.learned('search');
          if (box) hud.find(junk ? { icon: ICONS.hand, title: 'Nothing', line: JUNK_TEXT[kind], junk } : { icon: ICONS[iconOf(e.item)], title: ITEM_TEXT[e.item][0], line: ITEM_TEXT[e.item][1] });
          buzz(junk ? 'tap' : 'ready', game.settings);
        }
        if (gun && box && !this.armed) { this.armed = true; if (kidSide) voice.say('armed', 0, 700); }
        return true;
      }
      case 'set': {
        const item = thing?.item;
        if (!own && by) audio.play('set', { at: { x: by.x, y: by.y + 0.3, z: by.z }, range: 8 });
        if (own && item === ITEM.CLOCK) hud.note('It rings in 3 seconds');
        if (kidSide && !own && isTrap(item)) hud.feed(`${name} set ${ITEM_TEXT[item][2]}`, color);
        return true;
      }
      case 'snap': {
        const owner = S.players.find(p => p.id === thing?.owner), mine = !!me && thing?.owner === me.id;
        if (e.how === 2) {
          audio.play('smash', { at, kind: 'prop', gain: 0.8 }); fx.scatter({ x: e.x, y: e.y, z: e.z }, thing?.item ?? ITEM.BRICKS, 9);
          hud.feed(kidSide ? 'Tung Tung smashed a trap' : 'Trap smashed', kidSide ? CORAL : TEAL);
          return true;
        }
        const bricks = e.how === 1;
        audio.play(bricks ? 'bricks' : 'snap', { at: kidSide ? at : null, range: 30, ref: 4, gain: 1.1 });
        if (bricks) fx.scatter({ x: e.x, y: e.y, z: e.z }, ITEM.BRICKS, 7); else fx.sparks(at, 'SNAP!');
        voice.say(bricks ? 'bricks' : 'snap', 0, 250);
        if (!kidSide) { rig.shake(0.3); buzz('down', game.settings); if (bricks) hud.banner('*Ow!* Toy bricks', 'Somebody will tidy up. Not today.', { ms: 1600 }); }
        else if (mine) hud.banner('*Got him!*', bricks ? 'He found the bricks.' : 'He is stuck. Now!', { ms: 1800 });
        else if (owner) hud.feed(`He walked into ${owner.name}'s trap`, PLAYER_COLORS[owner.color]);
        return true;
      }
      case 'boom': {
        const flash = e.how === 2, d = ears(e, game.focus ?? e);
        if (flash) { fx.flash(at); audio.play('flashpop', { at, range: 40, ref: 5, through: 0.7 }); }
        else {
          fx.blast({ x: e.x, y: e.y, z: e.z }, ARMS[e.how ? ITEM.BAZOOKA : ITEM.CLAYMORE].reach / 4);
          if (e.how === 0) fx.scorch({ x: e.x, y: e.y, z: e.z });
          audio.play('blast', { at: d < 2 ? null : at, range: 60, ref: 8, gain: 1.15, through: 0.8 });
          rig.shake(clamp(0.95 - d / 16, 0.08, 0.95), clamp(0.4 - d / 24, 0, 0.35));
          if (d < 8) buzz('smash', game.settings);
        }
        if (flash && S.wood.blindUntil > t) { voice.say('blind', 0, 300); if (kidSide) hud.feed('He sees nothing. Run or shoot!', TEAL); }
        if (e.how === 1 && by?.role === 'seeker') { const shooter = S.players.find(p => p.id === this.returned); if (shooter) hud.feed(`${shooter === me ? 'Your' : `${shooter.name}'s`} rocket came back`, PLAYER_COLORS[shooter.color]); }
        return true;
      }
      case 'clang': {
        const chest = by && chestOf(by);
        if (!by) return true;
        const flying = [...this.things.values()].find(s => s.item === ITEM.BAZOOKA && s.mode === THING.FLYING);
        if (flying) this.returned = flying.owner;
        const [dx, dz] = fwd(by.yaw);
        audio.play('clang', { at: own ? null : chest, range: 34, ref: 5 }); fx.sparks({ x: chest.x + dx * 0.7, y: chest.y, z: chest.z + dz * 0.7 }, 'CLANG!', { x: dx, z: dz });
        if (own) { rig.shake(0.2); buzz('knock', game.settings); } else if (kidSide && this.lastShot?.hits && t - this.lastShot.t < 900) this.mark = { kind: 'clang', until: t + CLANG_MS };
        return true;
      }
      case 'timber': {
        const him = S.players.find(p => p.role === 'seeker'), last = !e.left, me2 = him === me && !!me;
        audio.play('timber', { at: me2 || !him ? null : chestOf(him), range: 60, ref: 9, last, through: 0.85 });
        voice.say(last ? 'timber' : 'down', 0, last ? 1500 : 900);
        rig.shake(me2 ? 0.6 : 0.15, me2 ? 0.4 : 0.1); if (me2) buzz('caught', game.settings);
        if (by && by !== him) hud.feed(`${name} felled Tung Tung`, color);
        if (!last) hud.jump(-clockCut(S.settings.seekSec, S.wood.kids) / 1000);
        if (!me2) hud.banner('*TIMBER!*', last ? 'He will not get up again.' : 'Morning comes sooner.', { ms: last ? 2600 : 2200, delay: 900, rank: last ? 2 : 0 });
        return true;
      }
      default: return false;
    }
  }

  /** The furniture that stands open, and the news that it has been filled again. */
  openBoxes(S) {
    if (S === this.openedFrom) return;
    const { view, level } = this.game, key = S.opened.map(Number).join(''), before = this.openedKey;
    this.openedFrom = S;
    if (key === before && this.openedLevel === level) return;
    this.openedKey = key;
    view.setOpened?.(S.opened, before !== undefined && this.openedLevel === level);
    this.openedLevel = level;
  }
}

function roundDot() {
  const c = document.createElement('canvas'), g = Object.assign(c, { width: 32, height: 32 }).getContext('2d');
  g.beginPath(); g.arc(16, 16, 14, 0, 7); g.fillStyle = '#120818'; g.fill(); g.beginPath(); g.arc(16, 16, 9.500, 0, 7); g.fillStyle = '#ffffff'; g.fill();
  return c;
}
