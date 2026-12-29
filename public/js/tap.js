// Tapping the thing itself. This is the one place that turns what fingers do into what the player does: input.js says when a finger lands, drags or
// taps, ui/pick.js what lies under it, ui/intent.js what that means, and here it is done. The keys E and B come through here, too.
import { PHASE, SWING } from './shared/constants.js';
import { ARMS, ITEM, THING, boxNear, getBoxes, isGun } from './shared/arms.js';
import { dirVec } from './shared/ballistics.js';
import { hitCode } from './shared/fracture.js';
import { lineOfSight, raycast } from './shared/physics.js';
import { PushOut, TAP } from './ui/gestures.js';
import { NOTES, isSure, onLand, onTap, smacksOn, thingsFirst } from './ui/intent.js';
import { lensView } from './ui/lens.js';
import { RADIUS, SEEN, SIGN, pickAt, placeSigns, recall, seesFigure } from './ui/pick.js';
import { keepInView, nearKid, placeYaw, pointAt, shotTo, swingAtKid, swingTo, throwTo } from './ui/tap-aim.js';
import { thingsWithin } from './ui/target.js';
import { iconOf } from './ui/fight.js';
import { buzz } from './ui/device.js';

const LIST_MS = 100;                         // how often is looked what is in reach
const DOOR_MS = 600;                         // the same door again: not before
const REST_MS = 400;                         // after a prompt was answered with a tap
const EARLY_MS = 250;                        // tapped that long before the bat is ready: it swings when it is
const PREVIEW_MS = 250;                      // a finger rests that long: the arc of the flashbang is drawn
const HIDING_MS = 900;                       // "Hiding..." until the host has said so
const SIGHT = 25, CALLED = 8;                // metres: how far away Tung Tung can be tapped, and furniture that is too far says so
const SLACK = 0.5;                          // metres he may have run on between landing and lifting
const AHEAD = 4, PREY_MS = 900, WIND = 0.24;  // metres from which Tung Tung means a trap, how long the bat waits until he is there, and how many seconds before the hit it starts
const TRIES = 3;                             // blows until he has found the wall he was sent at: something may stand before it
const NAILED_MS = 6000;                      // nobody is invited to pull off what they have just nailed up
const TAUGHT = 2;                            // that many signs of each kind show the tapping finger
const HIM = { r: 0.45, h: 2.3 }, KID = { r: 0.35, h: 1.3 };       // what a finger can touch of them
const OUT = { kind: 'out', key: 'out', id: 0, icon: 'exit', label: 'Get out' };
const HAND = 1.35;                           // metres above his feet, like on the host

export class Tap {
  constructor(game) { Object.assign(this, { game, pushOut: new PushOut(), taught: new Map() }); this.reset(); }

  reset() {
    Object.assign(this, { things: [], shown: [], listAt: 0, past: [], restUntil: 0, door: null, queue: null, smack: null, prey: null, hiding: null, nailed: null, first: null, spot: -1 });
    this.pushOut.clear();
  }

  // ---- how things stand -------------------------------------------------------------------------

  /** The picture as it is right now. */
  view() {
    const { game } = this, { me } = game, own = game.chars.get(me?.id)?.char.group.visible && game.shown;
    return lensView({ camera: game.camera, v: game.point, w: game.w, h: game.h, world: game.world, body: own ? { x: own.x, y: own.y, z: own.z, r: me.role === 'seeker' ? 0.32 : 0.27, h: me.role === 'seeker' ? 2.1 : KID.h } : null });
  }
  /** For ui/intent.js, or null while there is nothing to play. */
  state(view) {
    const { game } = this, { me, alive, now: t } = game, S = game.session?.snapshot, hunt = S?.phase === PHASE.SEEKING;
    if (!S || !me || !(hunt || S.phase === PHASE.HIDING)) return null;
    const seeks = me.role === 'seeker', s = { on: alive && !game.blind && !!game.actor, watching: !alive, role: me.role, hunt, stunned: false, spot: me.spot >= 0, call: null, wave: null, hand: 'empty', foe: null, taunt: t >= me.tauntReadyAt, job: game.hands.job, stick: game.push, near: null };
    if (!s.on) return s;
    s.stunned = game.isStunned(S, me, t);
    if (seeks) { s.near = hunt ? nearKid(game.actor, this.kids(S), (p, q) => lineOfSight(game.world, p, q)) : null; return s; }
    const item = game.arsenal.hand;
    return Object.assign(s, { call: game.callFor(S, me, t), wave: game.waveFor(S, me, t), hand: !item ? 'empty' : isGun(item) ? 'gun' : item === ITEM.FLASH ? 'flash' : 'place', foe: this.him(S, view) });
  }
  /** Tung Tung if he is up and the kid or the picture shows him: { x, y, z, r, h, dist }. */
  him(S, view) {
    const { game } = this, a = game.actor, at = game.fight.foe(S, game.now), dist = at ? Math.hypot(at.x - a.x, at.y - a.y, at.z - a.z) : Infinity;
    if (dist > SIGHT) return null;
    const him = { x: at.x, y: at.y, z: at.z, ...HIM, dist };
    return game.fight.facing(S, a, SIGHT) || seesFigure(view, him) ? him : null;
  }
  /** The kids who are about, where they are drawn. */
  kids(S) { return S.players.filter(p => p.role === 'hider' && p.status === 'alive' && p.spot < 0).flatMap(p => { const rec = this.game.chars.get(p.id); return rec ? [{ id: p.id, x: rec.x, y: rec.y, z: rec.z, ...KID }] : []; }); }
  /** What this player could do from here, the best thing first. */
  list(S, slack = 0) {
    const { game } = this, { me, actor: a } = game, kid = me?.role === 'hider';
    if (!me || !game.alive || !a || me.spot >= 0 || game.blind || S.phase === PHASE.RESULTS || game.isStunned(S, me, game.now)) return [];
    return thingsWithin(game.world, S, a, game.input.yaw, kid ? game.others(S, me) : [], { me: kid ? { ...me, bag: game.arsenal.bagNow } : me, t: game.now, panic: kid && game.fight.panic(S, a), keep: this.things[0]?.key, slack });
  }
  /** Brings the list up to date, now and then. */
  look(S) { if (Math.abs(this.game.clock - this.listAt) >= LIST_MS) { this.listAt = this.game.clock; this.things = this.list(S); } }
  /** The traps in reach of the bat, or up to `far` metres away. */
  traps(S, far = SWING.range) {
    const a = this.game.actor;
    return S.things.filter(d => d.mode === THING.SET && Math.abs(d.y - a.y) < 1.6 && Math.hypot(d.x - a.x, d.z - a.z) < far).map(d => ({ kind: 'trap', key: `trap${d.id}`, id: d.id, small: true, x: d.x, z: d.z, hit: { x0: d.x - 0.25, x1: d.x + 0.25, y0: d.y, y1: d.y + 0.4, z0: d.z - 0.25, z1: d.z + 0.25 } }));
  }

  // ---- fingers ------------------------------------------------------------------------------------

  /** A finger lands: what it is on counts, wherever the picture goes until it lifts. */
  finger(f) {
    const { game } = this, S = game.session?.snapshot, view = game.view && this.view(), s = view && this.state(view);
    f.pick = { by: 'open', thing: null, figure: null, dir: [0, 0, -1] };
    if (!s) return;
    f.eye = view.eye;
    const seeks = s.role === 'seeker', figures = !s.on ? [] : seeks ? this.kids(S) : s.foe ? [s.foe] : [];
    const things = !s.on ? [] : seeks ? this.traps(S, AHEAD) : this.list(S), how = { signs: this.shown, things, radius: f.mouse ? RADIUS.mouse : RADIUS.finger, exact: s.hand === 'place' };
    f.pick = recall(pickAt(view, f.x, f.y, { ...how, figures, thingsFirst: thingsFirst(s) }), f.x, f.y, { ...how, past: this.past, now: game.now, near: s.hand !== 'place' && f.half === 'look' });
    if (!seeks && s.on && f.pick.by === 'open') f.pick.box = !!this.boxAt(S, f);
    if (game.now < this.restUntil) { f.done = true; return; }
    f.sure = isSure(s, f.pick); f.quick = f.pick.by === 'sign';
    const deed = onLand(s, f.pick);
    if (!deed) return;
    if (deed.hold) Object.assign(f, { lock: true, item: game.arsenal.hand, fired: false });
    f.done = this.run(deed, f, s) || !!deed.hold;
  }
  /** It lifts, and it was a tap. */
  tap(f) {
    const { game } = this, S = game.session?.snapshot, s = game.view && f.pick && this.state(this.view());
    if (!s || game.now < this.restUntil) return;
    this.stop();
    const { thing } = f.pick, known = !thing || thing.kind === 'out' || thing.kind === 'trap' ? thing : [this.list(S), this.list(S, SLACK)].flat().find(c => c.key === thing.key);
    const deed = onTap(s, { ...f.pick, thing: known ?? thing }, f.half);
    if (!deed) return;
    if (deed.thing && !known) return this.refuse(NOTES.gone, f);
    if (this.run(deed, f, s)) { game.hud.tapMark(f.x, f.y, true); if (QUIET.has(deed.do)) buzz('tap', game.settings); }
  }
  refuse(text, f) { this.game.fight.refuse(text); if (f) this.game.hud.tapMark(f.x, f.y, false); }

  /** Does it. -> true if something happened */
  run(deed, f, s) {
    const { game } = this, S = game.session.snapshot, { me, now: t, world, actor: a, fight } = game;
    switch (deed.do) {
      case 'next': game.cycleWatch(S, 1); return false;
      case 'answer': return game.answer();
      case 'jump': this.rest(); game.jump(); return true;
      case 'leap': case 'leave': return game.getOut(S, me, t);
      case 'do': this.first = f && { x: f.x, y: f.y, id: deed.thing.id }; return this.act(deed.thing);
      case 'hide': return this.hide(deed.thing);
      case 'shoot': return f.fired = fight.use(S, me, t, true, shotTo(world, f.eye, a, f.pick.dir, s.foe, !!deed.figure));
      case 'throw': return fight.use(S, me, t, true, throwTo(a, this.target(deed, f, s)));
      case 'place': return fight.use(S, me, t, true, { yaw: placeYaw(a, this.target(deed, f, s), game.input.yaw), pitch: 0 });
      case 'taunt': return game.taunt(S, me, t);
      case 'swing': return this.bat(deed, f, s);
      case 'note': this.refuse(deed.text, f); return false;
      case 'far': return this.far(S, f);
    }
    return false;
  }
  /** Where a throw or a trap is to go: to him, or to the point under the finger. */
  target(deed, f, s) { return deed.figure ? s.foe ?? deed.figure : pointAt(this.game.world, f.eye, this.game.actor, f.pick.dir); }
  /** A prompt has been answered: the taps that were still on their way do nothing. */
  rest() { this.restUntil = this.game.now + REST_MS; }

  // ---- a kid's hands ------------------------------------------------------------------------------------

  act(thing) {
    const { game } = this, t = game.now, [type, id] = thing.act;
    if (type === 'enter') return this.hide(thing);
    if (type === 'search' || type === 'board') { game.hands.begin({ kind: type, id, pry: thing.kind === 'boards' }, t); return true; }
    if (type === 'door') { if (this.door?.id === id && t < this.door.until) return false; this.door = { id, until: t + DOOR_MS }; }
    game.quick(type, id);
    return true;
  }
  hide(thing) { this.hiding = { thing, until: this.game.now + HIDING_MS }; this.game.quick('enter', thing.hide[1]); return true; }
  /** E: like a tap on the best thing in reach. While he searches something, that is it. */
  key(S, me) {
    const { game } = this, list = this.list(S), s = this.state(this.view()), { job } = game.hands, thing = list.find(c => c.kind === 'box' && c.hide && job?.kind === 'search' && c.id === job.id) ?? list[0];
    if (!s) return;
    if (!thing) { if (me.role === 'hider' && boxNear(game.world, S, game.actor, game.input.yaw, true)) this.refuse(NOTES.empty); return; }
    if (me.role === 'seeker') this.act(thing); else { const deed = onTap({ ...s, call: null, wave: null }, { by: 'thing', thing, figure: null }, 'look'); if (deed) this.run(deed, null, s); }
  }
  /** The furniture under this finger, farther away than he can reach, that nobody has opened yet, or null. */
  boxAt(S, f) {
    const { game } = this, a = game.actor, { solid, x, z } = pointAt(game.world, f.eye, a, f.pick.dir);
    return solid?.prop >= 0 && Math.hypot(x - a.x, z - a.z) <= CALLED ? getBoxes(game.level).find(b => b.prop === solid.prop && !S.opened[b.index]) ?? null : null;
  }
  /** Nothing there that he could reach. If it looks as if it should do something, he is told why it does not. */
  far(S, f) {
    const { game } = this, { level, world, actor: a } = game, { solid, x, z } = pointAt(world, f.eye, a, f.pick.dir);
    if (!solid || Math.hypot(x - a.x, z - a.z) > CALLED) return false;
    const box = solid.prop >= 0 ? getBoxes(level).find(b => b.prop === solid.prop) : null;
    if (box ? S.opened[box.index] && box.spot < 0 : false) this.refuse(NOTES.empty, f);
    else if (box || solid.door >= 0 || game.pieces[solid.brk]?.kind === 'door' || (solid.prop >= 0 && level.spots.some(q => q.prop === solid.prop))) this.refuse(NOTES.far, f);
    return false;
  }

  // ---- the bat --------------------------------------------------------------------------------------------

  bat(deed, f, s) {
    const { game } = this, { world, actor: a, bent } = game, eye = { x: f.eye.x - bent.x, y: f.eye.y - bent.y, z: f.eye.z - bent.z };
    const aim = deed.at === 'kid' ? swingAtKid(a, s.near) : deed.at === 'point' ? swingTo(world, game.pieces, eye, a, f.pick.dir) : swingAtKid(a, deed.figure ?? deed.thing), solid = aim?.kind === 'wall' || aim?.kind === 'slab';
    if (deed.thing?.kind === 'trap' && !this.inReach(deed.thing)) { this.prey = { id: deed.thing.id, until: game.now + PREY_MS }; return true; }      // the bat comes when he does
    if (!aim) return deed.wall ? this.tooFar(f) : false;
    if (solid && !deed.wall) return false;
    const code = solid && deed.on ? this.place(aim) : null, hit = this.swing(aim);
    if (!deed.on || !(solid && (code !== null || aim.kind === 'wall'))) return hit;
    this.smack = { aim, code, n: hit ? 1 : 0, guess: aim.kind === 'wall', was: game.struck };       // next to a doorway or in a corner the blows land a little to the side: where, the first one tells
    return true;
  }
  /** Will the bat get there in time, as he is running now? */
  inReach({ x, z }) {
    const a = this.game.actor, d = Math.hypot(x - a.x, z - a.z) || 1, v = ((a.vx ?? 0) * (x - a.x) + (a.vz ?? 0) * (z - a.z)) / d;
    return d - Math.max(0, v) * WIND < SWING.range - (v > 0.5 ? 0.15 : 0.04);
  }
  /** Tapped something that breaks, but the bat does not get that far. */
  tooFar(f) {
    const { game } = this, a = game.actor, { solid, x, z } = pointAt(game.world, f.eye, a, f.pick.dir), kind = game.pieces[solid?.brk]?.kind;
    if (solid && Math.hypot(x - a.x, z - a.z) <= CALLED && (solid.board >= 0 || solid.kind === 'wall' || (kind && kind !== 'slab'))) this.refuse(NOTES.far, f);
    return false;
  }
  /** The place on the wall or the floor where these blows land, as the ruin counts it; null if the bat does not get there. */
  place({ yaw, pitch, kind }) {
    const { world, actor: a, pieces } = this.game, flat = kind === 'slab', dir = dirVec(yaw, flat ? pitch : -0.08), y = a.y + HAND, hit = raycast(world, a.x, y, a.z, ...dir, SWING.range + (flat ? 0.2 : 0)), piece = pieces[hit?.solid.brk];
    return piece?.kind === kind ? hitCode(piece, a.x + dir[0] * hit.dist, y + dir[1] * hit.dist, a.z + dir[2] * hit.dist, a.x, y, a.z) : null;
  }
  /** Now, or in a moment if the bat is not back yet. Only the last tap is kept. */
  swing(aim) {
    const { game } = this, left = game.swingLeft(game.now);
    this.queue = null;
    if (left <= 0) return game.doSwing(game.now, aim);
    if (left > EARLY_MS) return false;
    this.queue = aim; return true;
  }
  /** He does not go on by himself, and no blow is waiting. */
  stop() { this.queue = this.smack = this.prey = null; }

  // ---- every frame ------------------------------------------------------------------------------------------

  /** Once the camera stands where it stands. now = the clock the events are stamped with. */
  frame(S, dt, now = performance.now()) {
    const { game } = this, { input, me } = game;
    for (const f of input.taps.held(now)) this.tap(f);
    if (me?.spot !== this.spot) { this.spot = me?.spot ?? -1; this.pushOut.clear(); this.hiding = null; if (this.spot >= 0) input.sneaker.clear(); }
    if (this.spot >= 0 && game.alive && this.pushOut.step(input.stick?.push ?? 0, now)) game.getOut(S, me, game.now);
    const locked = [...input.taps.fingers.values()].find(f => f.lock);
    if (!locked && !this.queue && !this.smack && !this.prey) return;
    const view = this.view(), s = this.state(view);
    if (!s?.on || s.stunned) { if (locked) locked.lock = false; return this.stop(); }
    if (locked) this.follow(S, locked, s, view, dt);
    if (this.queue && game.swingLeft(game.now) <= 0) { const aim = this.queue; this.queue = null; if (game.doSwing(game.now, aim) && this.smack) this.smack.n++; }
    if (this.prey) {
      const trap = game.now < this.prey.until && !s.near && this.traps(S, AHEAD).find(c => c.id === this.prey.id);
      if (!trap) { if (game.now >= this.prey.until && !s.near) this.refuse(NOTES.far); this.prey = null; } else if (this.inReach(trap) && this.swing(swingAtKid(game.actor, trap))) this.prey = null;
    }
    if (!this.smack) return;
    const { smack } = this, there = smack.guess && game.struck !== smack.was && game.blowsLeft(game.now);
    if (there) Object.assign(smack, { code: there.code, guess: false, wider: game.world.ruin.isSpent(there.code) });      // wider: right beside a hole that is there already
    const swings = game.swingLeft(game.now) > 0, meets = smack.wider ? swings || !!game.blowsLeft(game.now) : (smack.code !== null && !game.world.ruin.isSpent(smack.code)) || (smack.guess && (swings || !!this.queue || smack.n < TRIES));
    if (!smacksOn(s, { meets, n: smack.n })) this.smack = null;
    else if (!this.queue && game.swingLeft(game.now) <= 0 && game.doSwing(game.now, smack.aim)) smack.n++;
  }
  /** A finger stays on Tung Tung: the view goes with him, and the pistol goes on. */
  follow(S, f, s, view, dt) {
    const { game } = this, { input } = game;
    if (!s.foe || s.spot || !s.hunt || game.arsenal.hand !== f.item) { f.lock = false; return; }
    const by = keepInView(input, view.eye, s.foe, dt);
    input.look(by.yaw, by.pitch);
    if ((ARMS[f.item].auto || !f.fired) && game.arsenal.canUse(game.now) && !s.call?.open) f.fired = game.fight.use(S, game.me, game.now, !f.fired, shotTo(game.world, view.eye, game.actor, f.pick.dir, s.foe, true)) || f.fired;
  }

  /** Where the flashbang would go that a resting finger is about to throw, or null. */
  preview(S, now = performance.now()) {
    const { game } = this, f = S.phase === PHASE.SEEKING && [...game.input.taps.fingers.values()].find(q => q.pick && !q.pick.thing && !q.done && q.far <= TAP.slop && now - q.at >= PREVIEW_MS && (q.half === 'look' || q.pick.figure)), foe = f && this.him(S, this.view());
    return foe ? throwTo(game.actor, this.target({ figure: f.pick.figure }, f, { foe })) : null;
  }

  // ---- the signs -----------------------------------------------------------------------------------------------

  /** Keeps the pictures of the last moment, for fingers that were on their way (ui/pick.js, recall). */
  remember(t) {
    const { game } = this, { past } = this; if (!game.input.points || !game.alive || !game.view) { past.length = 0; return; }
    while (past.length && (t - past[0].t > SEEN.ms || past[0].t > t)) past.shift();
    past.push({ t, signs: [], ...this.view().keep() });
  }
  /** The signs of this picture, for the HUD: they say what a tap does. Only where one taps, and only for kids. */
  signs(S) {
    const { game } = this, { me, now: t, w, h, input } = game;
    this.remember(t);
    this.shown = !input.points || !game.alive || me?.role !== 'hider' || S.phase === PHASE.RESULTS || t < game.fight.stunnedUntil(me) || game.callFor(S, me, t) || game.waveFor(S, me, t) ? [] : this.hang(t, w, h);
    if (this.past.length) this.past.at(-1).signs = this.shown;
    const down = [...input.taps.fingers.values()].filter(f => f.far <= TAP.slop && !f.done).map(f => f.pick?.thing?.key), hiding = this.hiding && t < this.hiding.until;
    return this.shown.filter(q => q.size !== 'ring').map(({ thing, x, y, size, edge }) => ({ key: thing.key, x, y, size, edge, icon: thing.item ? iconOf(thing.item) : thing.icon, label: size === 'plank' || size === 'more' ? '' : hiding ? 'Hiding...' : thing.label, count: size === 'plank' ? me.planks : 0, down: down.includes(thing.key), finger: size !== 'more' && this.teaches(thing) }));
  }
  hang(t, w, h) {
    const { game } = this, { input } = game;
    if (game.me.spot >= 0) return [{ thing: OUT, x: w / 2, y: h - (!input.touch ? 170 : h > w ? 190 : 96), r: 62, size: 'out', edge: 0 }];
    const { job } = game.hands, at = game.hud.ringAt;
    if (job) {                                                                       // the ring says "Tap again: hide", so a tap on the ring does it, wherever it had to be drawn
      const thing = at && this.hidesIn(job), { first } = this; return !thing ? [] : [at, ...(first?.id === thing.id ? [first] : [])].map(({ x, y }) => ({ thing, x, y, r: SIGN.ring, size: 'ring', edge: 0 }));      // "again" is also where he tapped the first time, although the picture has moved on
    }
    let things = this.hiding && t < this.hiding.until ? [this.hiding.thing] : this.things;
    if (game.tremor?.alarm) things = things.filter(c => c.kind === 'door');           // out of here: nothing else is worth a tap now
    if (this.nailed && t < this.nailed.until) things = things.filter(c => c.kind !== 'boards' || c.id !== this.nailed.id);
    return things.length ? placeSigns(this.view(), things, { blocked: (x, y, r) => game.hud.covers(x, y, r), yaw: input.yaw, free: input.stick ? (input.settings.lefty ? -1 : 1) : 0, was: this.shown }) : [];
  }
  /** The first signs of each kind show how it is done. */
  teaches({ kind, key }) {
    const seen = this.taught.get(kind) ?? this.taught.set(kind, new Set()).get(kind);
    if (!seen.has(key) && seen.size < TAUGHT) seen.add(key);
    return seen.has(key);
  }
  /** The furniture he is searching, if a second tap hides in it, or null. */
  hidesIn(job) { return (job.kind === 'search' && this.things.find(c => c.kind === 'box' && c.id === job.id && c.hide)) || null; }
  /** He has nailed this opening up himself. */
  nailedUp(id) { this.nailed = { id, until: this.game.now + NAILED_MS }; }
}
/** Deeds that make no buzz of their own. */
const QUIET = new Set(['do', 'hide', 'leave', 'leap', 'answer', 'jump', 'taunt']);
