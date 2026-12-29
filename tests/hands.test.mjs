// What the local player does with his hands before the host has said anything: tapping and holding E, the two pockets, recoil, aiming.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Hands, jobProgress } from '../public/js/ui/hands.js';
import { Arsenal } from '../public/js/ui/arsenal.js';
import { findTarget } from '../public/js/ui/target.js';
import { shotAim, steady } from '../public/js/ui/aim.js';
import { BOARD, PHASE } from '../public/js/shared/constants.js';
import { ARMS, HOLD_MS, ITEM, JOB, SEARCH, emptyBag, getBoxes } from '../public/js/shared/arms.js';
import { castShot, chestOf, muzzle } from '../public/js/shared/ballistics.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { getLevel } from '../public/js/shared/level.js';
import { makeWorld, overlaps, floorUnder, lineOfSight } from '../public/js/shared/physics.js';
import { Sim } from '../public/js/shared/sim.js';

const { Fight } = await import('../public/js/ui/fight.js');

// ---- E and B ------------------------------------------------------------------------------------

/**
 * Plays the local side of E against a host that hears and answers `lag` ms late. frame(t) -> { held, board, move, panic, able }.
 * target: what E finds, as long as there is something to do; without `deaf` the host does what it is told.
 */
function play(frame, { target = null, opening = null, lag = 120, ms = 4000, boards = 0, deaf = false } = {}) {
  const host = { boards: [boards], opened: [false], job: 0, jobId: 0, jobAt: 0, planks: 3 }, mail = [], seen = [], sent = [], out = [], tapped = [];
  const hands = new Hands((...action) => { sent.push(action[0]); mail.push([t + lag, action]); });
  let view = structuredClone(host), t = 1000, was = false;
  for (; t < 1000 + ms; t += 16) {
    while (mail[0]?.[0] <= t) {
      const [type, id] = mail.shift()[1];
      if (type === 'stop') host.job = 0; else if (!deaf && !host.job) Object.assign(host, { job: type === 'board' ? JOB.BOARD : JOB.SEARCH, jobId: id, jobAt: t });
    }
    if (host.job === JOB.SEARCH && t - host.jobAt >= SEARCH.ms) { host.opened = [true]; host.job = 0; }
    if (host.job === JOB.BOARD && t - host.jobAt >= (host.boards[0] ? BOARD.pryMs : BOARD.buildMs)) { if (!host.boards[0]) host.planks--; host.boards = [host.boards[0] ? 0 : BOARD.hp]; host.job = 0; }
    seen.push([t + lag, structuredClone(host)]);
    while (seen[0][0] <= t) view = seen.shift()[1];
    const now = { held: false, board: false, move: 0, ...frame(t - 1000) }, pry = view.boards[0] > 0;
    const what = hands.step({ t, me: view, S: view, rest: 0.3, able: true, pressed: now.held && !was, panic: false, opening: opening && { o: { index: 0 }, pry, blocked: null },
      target: target && { ...target, hold: target.hold?.kind === 'search' && view.opened[0] ? null : target.hold && { ...target.hold, pry: target.hold.kind === 'board' && pry } }, ...now });
    was = now.held;
    if (what) out.push(what);
    if (what === 'tap') tapped.push(hands.tapped.kind);
  }
  return { out, sent, host, hands, tapped };
}
const door = { tap: { kind: 'door', id: 0 }, hold: { kind: 'board', id: 0 } }, bed = { tap: { kind: 'spot', id: 0 }, hold: { kind: 'search', id: 0 } };
const counter = { tap: null, hold: { kind: 'search', id: 0 } }, window_ = { tap: null, hold: { kind: 'board', id: 0 } };
const tap = t => ({ held: t < HOLD_MS - 120 }), hold = t => ({ held: t < 3200 });

test('E: a tap opens and hides, holding searches and nails', () => {
  for (const [target, quick, slow] of [[door, 'door', 'board'], [bed, 'spot', 'search']]) {
    const a = play(tap, { target }), b = play(hold, { target });
    assert.deepEqual([a.tapped, a.sent], [[quick], []]);
    assert.deepEqual([b.tapped, b.sent, b.out.at(-1)], [[], [slow], 'done']);
  }
  const box = play(tap, { target: counter });
  assert.deepEqual([box.sent, box.host.opened], [['search', 'stop'], [false]], 'nothing quick to do: it begins at once, and letting go ends it');
  assert.deepEqual(play(t => ({ held: t < 1360 }), { target: counter }).out, ['start', 'done']);
});

test('E at a hiding place with a full box he cannot reach from here: holding never hides, and says why; empty it hides at once', () => {
  const far = { tap: bed.tap, hold: null, box: { index: 0 } };
  const a = play(tap, { target: far }), b = play(hold, { target: far }), c = play(t => ({ ...hold(t), panic: true }), { target: far });
  assert.deepEqual([a.tapped, b.tapped, b.out, b.sent], [['spot'], [], ['far'], []]);
  assert.deepEqual(c.tapped, ['spot'], 'he is coming: in, whichever way');
});

test('something on the floor before a drawer: a tap takes it, holding still searches', () => {
  const level = getLevel(3), world = makeWorld(level), S = { players: [], opened: [], things: [] };
  let n = 0;
  for (const box of getBoxes(level).filter(b => b.spot < 0)) for (let k = 0; k < 4; k++) {
    const yaw = k * Math.PI / 2, a = { x: box.x + Math.sin(yaw) * 1.1, y: box.y, z: box.z + Math.cos(yaw) * 1.1 }, me = { role: 'hider', planks: 0, noSpotUntil: 0, bag: emptyBag() };
    if (overlaps(world, a.x, a.y + 0.02, a.z, 0.27, 1.2) || findTarget(world, S, a, yaw, [], { me })?.hold?.id !== box.index) continue;
    const target = findTarget(world, { ...S, things: [{ id: 7, item: ITEM.GLOCK, n: 5, mode: 0, x: a.x, y: a.y, z: a.z, by: '' }] }, a, yaw, [], { me });
    assert.deepEqual([target.tap, target.hold, target.box], [{ kind: 'take', id: 7 }, { kind: 'search', id: box.index }, box]); n++;
  }
  assert.ok(n > 10, `${n}`);
});

test('E while he is close: quick things at once, also when held; only a window is still nailed up', () => {
  const panic = f => t => ({ ...f(t), panic: true });
  for (const [target, quick] of [[door, 'door'], [bed, 'spot']]) for (const f of [tap, hold]) assert.deepEqual([play(panic(f), { target }).tapped, play(panic(f), { target }).sent], [[quick], []]);
  assert.deepEqual(play(panic(hold), { target: counter }).sent, []);
  assert.deepEqual(play(panic(hold), { target: window_ }).out.at(-1), 'done');
  assert.equal(play(panic(tap), { target: door }).out.length, 1, 'on pressing, not on letting go, and only once');
});

test('a tap and at once a long press, with no idle frame between them: the long press counts', () => {
  const { sent, out } = play(t => ({ held: t < 16 || t >= 32, pressed: t === 0 || t === 32 }), { target: counter });
  assert.deepEqual([sent, out.at(-1)], [['search', 'stop', 'search'], 'done']);
});

test('boarding: hold the key until it is done; the key must be pressed again for the next job', () => {
  for (const [key, options] of [['board', { opening: true }], ['held', { target: window_ }]]) {
    const { out, sent, host } = play(() => ({ [key]: true }), options);
    assert.deepEqual([out, sent], [['start', 'knock', 'knock', 'knock', 'done'], ['board']]);
    assert.deepEqual([host.boards[0], host.planks], [BOARD.hp, 2]);
    const again = play(t => ({ [key]: t < 2500 || t > 2700 }), options);
    assert.deepEqual([again.sent, again.host.boards[0]], [['board', 'board'], 0], 'pressed again: pulled off');
  }
});

test('boarding and searching: letting go or walking stops it, a resting thumb or running up to it does not', () => {
  for (const frame of [t => ({ board: t < 900 }), t => ({ board: true, move: t > 900 ? 1 : 0 })]) {
    const { sent, host } = play(frame, { opening: true });
    assert.deepEqual([sent, host.boards[0], host.planks, host.job], [['board', 'stop'], 0, 3, 0]);
  }
  for (const frame of [() => ({ move: 0.2 }), t => ({ move: t < 400 ? 1 : 0 }), () => ({ move: 1 })]) {
    assert.equal(play(t => ({ board: true, ...frame(t) }), { opening: true }).host.boards[0], BOARD.hp);
    assert.deepEqual(play(t => ({ held: true, ...frame(t) }), { target: counter }).host.opened, [true]);
  }
  const shot = play(t => ({ held: true, able: t < 500 }), { target: counter });
  assert.deepEqual([shot.sent, shot.out], [['search', 'stop'], ['start', 'lost']], 'knocked over while searching');
});

test('letting go when the ring is full still gets it, pressed twice in a hurry it still finishes, a refusal ends the pose', () => {
  assert.deepEqual(play(t => ({ held: t < SEARCH.ms + 20 }), { target: counter, lag: 200 }).host.opened, [true]);
  assert.equal(play(t => ({ board: t < 100 || t > 140 }), { opening: true }).host.boards[0], BOARD.hp);
  const refused = play(() => ({ held: true }), { target: counter, deaf: true });
  assert.deepEqual([refused.sent, refused.hands.job, refused.out.at(-1)], [['search', 'stop'], null, 'lost']);
  assert.equal(jobProgress({ kind: 'board', at: 0, pry: true }, BOARD.pryMs / 2), 0.5);
});

test('every search the screen offers is accepted by the host; a hiding place with something in it has both', () => {
  const sim = new Sim({ seed: 3, getLevel });
  for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
  sim.settings.bots = 0;
  sim.act(sim.players[0], [0, 'start']);
  const kid = sim.players.find(p => p.role === 'hider'), types = new Set();
  let offered = 0, both = 0;
  for (const box of getBoxes(sim.level)) for (let k = 0; k < 8; k++) {
    const yaw = k * Math.PI / 4, x = box.x + Math.sin(yaw) * 1.2, z = box.z + Math.cos(yaw) * 1.2;
    if (floorUnder(sim.world, x, box.y + 0.1, z, 0.2) < box.y - 0.1 || overlaps(sim.world, x, box.y, z, 0.27, 1.2)) continue;
    sim.place(kid, x, box.y, z);
    const target = findTarget(sim.world, sim.snapshot(), kid, yaw, [], { me: kid, t: sim.t });
    if (target?.hold?.kind !== 'search') continue;
    sim.act(kid, [0, 'search', target.hold.id]);
    assert.deepEqual([kid.job, kid.jobId], [JOB.SEARCH, target.hold.id], `${box.type} ${box.index}`);
    sim.act(kid, [0, 'stop']);
    offered++; types.add(target.box.type);
    if (target.tap?.kind === 'spot') { both++; assert.ok(target.box.spot >= 0); }
  }
  assert.ok(offered > 60 && both > 5 && types.size >= 6, `${offered} offered, ${both} of them hiding places, ${[...types]}`);
});

// ---- the two pockets --------------------------------------------------------------------------------

/** A host that answers late and may never get an action. */
function pockets(bag) {
  const host = { bag, ack: 0, useReadyAt: 0 }, sent = [];
  let seq = 0;
  const arsenal = new Arsenal((...action) => { sent.push([++seq, ...action]); return seq; });
  arsenal.sync(host, 0);
  return { host, sent, arsenal };
}
const AIM = { yaw: 0, pitch: 0, rt: 0 };

test('the count goes down on the click and not twice when the host confirms it', () => {
  const { host, sent, arsenal } = pockets([[ITEM.GLOCK, 3], [ITEM.CLAYMORE, 1]]), { cool } = ARMS[ITEM.GLOCK];
  assert.equal(arsenal.use(0, AIM), ITEM.GLOCK);
  assert.equal(arsenal.use(cool / 2, AIM), 0, 'not ready');
  assert.equal(arsenal.use(cool, AIM), ITEM.GLOCK);
  assert.equal(arsenal.count, 1);
  Object.assign(host, { bag: [[ITEM.GLOCK, 2], [ITEM.CLAYMORE, 1]], ack: 1 }); arsenal.sync(host, cool);
  assert.equal(arsenal.count, 1, 'one confirmed, one on its way');
  assert.equal(arsenal.use(cool * 2, AIM), ITEM.GLOCK);
  assert.deepEqual([arsenal.hand, arsenal.count], [ITEM.CLAYMORE, 1], 'empty: the other thing comes into the hand');
  assert.deepEqual(sent.map(a => a.slice(1, 3)), [['use', ITEM.GLOCK], ['use', ITEM.GLOCK], ['use', ITEM.GLOCK]]);
});

test('shots the host refuses or never hears come back into the bag', () => {
  const { host, arsenal } = pockets([[ITEM.SHOTGUN, 2], [0, 0]]);
  arsenal.use(0, AIM);
  arsenal.sync(host, 100); assert.equal(arsenal.count, 1);
  host.ack = 1; arsenal.sync(host, 200); assert.equal(arsenal.count, 2, 'refused: the bag of the host counts');
  arsenal.use(2000, AIM);
  arsenal.sync(host, 7000); assert.equal(arsenal.count, 2, 'never answered');
});

test('swapping and using in a hurry uses what the screen shows', () => {
  const { host, sent, arsenal } = pockets([[ITEM.GLOCK, 8], [ITEM.BRICKS, 1]]);
  assert.ok(arsenal.swap(0));
  assert.equal(arsenal.swap(100), false, 'a bouncing key');
  assert.equal(arsenal.use(120, AIM), ITEM.BRICKS);
  assert.deepEqual([arsenal.hand, arsenal.bagNow[1][0]], [ITEM.GLOCK, 0]);
  Object.assign(host, { bag: [[ITEM.BRICKS, 1], [ITEM.GLOCK, 8]], ack: 1 }); arsenal.sync(host, 200);
  assert.equal(arsenal.hand, ITEM.GLOCK, 'half of it confirmed looks the same');
  Object.assign(host, { bag: [[ITEM.GLOCK, 8], [0, 0]], ack: 2 }); arsenal.sync(host, 260);
  assert.deepEqual([arsenal.hand, arsenal.pending, sent.length], [ITEM.GLOCK, [], 2]);
  assert.equal(arsenal.swap(900), false, 'nothing to change to');
  assert.equal(pockets(emptyBag()).arsenal.use(0, AIM), 0);
});

// ---- throws and recoil ---------------------------------------------------------------------------------

test('the kick of the own shotgun is felt once, a blast is felt when the host says so', () => {
  const fight = Object.create(Fight.prototype), a = { vx: 0, vz: 0, vy: 0, grounded: true }, S = { wood: {} }, me = { role: 'hider', stunUntil: 0, stunKind: 0, stunDir: 0 };
  fight.reset();
  fight.throwOwn(S, me, a, 1000);
  fight.recoil = { kind: 2, at: 1000, until: 1700, met: false };          // Fight.use has thrown him back already
  Object.assign(me, { stunUntil: 1780, stunKind: 2 });
  fight.throwOwn(S, me, a, 1100);
  assert.deepEqual([a.vx, a.vz, a.vy], [0, 0, 0]);
  Object.assign(me, { stunUntil: 3000, stunKind: 1, stunDir: 0 });
  fight.throwOwn(S, me, a, 2000);
  assert.ok(Math.hypot(a.vx, a.vz) > 3 && a.vy > 2 && !a.grounded, 'blown over');
  Object.assign(a, { vx: 0, vz: 0 }); fight.throwOwn(S, me, a, 2050);
  assert.equal(Math.hypot(a.vx, a.vz), 0, 'and only once');
});

test('Tung Tung flies when he is hit, but not again because he has reconnected', () => {
  const fight = Object.create(Fight.prototype), a = {}, me = { role: 'seeker' }, jolt = n => ({ wood: { jolt: { n, kind: 1, dir: 0 }, joltUntil: 5000 } });
  fight.reset();
  fight.throwOwn(jolt(4), me, a, 4500); assert.deepEqual(a, {});
  fight.throwOwn(jolt(5), me, a, 4600); assert.ok(Math.hypot(a.vx, a.vz) > 1);
});

/** A Fight in a game without a screen. */
function lonely(bag) {
  const said = [], { arsenal, sent } = pockets(bag), fight = Object.create(Fight.prototype), quiet = new Proxy({}, { get: () => () => {} }), game = { arsenal, now: 0, audio: quiet, voice: quiet, coach: quiet, rig: { ...quiet, kick() {}, shake() {} }, settings: {}, chars: new Map(), camera: { position: { x: 0, y: 1.4, z: 9 } }, world: makeWorld(getLevel(3)),
    actor: { x: 20, y: 0, z: 34, vx: 0, vy: 0, vz: 0, grounded: true }, input: { yaw: 0, pitch: 0, device: 'mouse' }, hud: new Proxy({}, { get: (_, k) => (...a) => said.push([k, ...a]) }), history: { sample: () => null }, level: getLevel(3), dropTools() {}, taunt: () => said.push(['taunt']) };
  fight.game = game; fight.reset();
  return { fight, game, said, sent };
}
const kid = { id: 'k', name: 'Kim', color: 0, role: 'hider', status: 'alive', spot: -1, stunUntil: 0, useReadyAt: 0 };

test('one tap too many after the last one neither taunts nor uses what was in the other pocket', () => {
  for (const other of [[0, 0], [ITEM.BEARTRAP, 1]]) {
    const { fight, sent, said } = lonely([[ITEM.CLAYMORE, 1], other]), S = { phase: PHASE.HIDING, players: [kid], things: [], wood: {} };
    fight.use(S, kid, 1000, true); fight.use(S, kid, 1200, true); fight.use(S, kid, 1500, false);
    assert.deepEqual([sent.length, said.filter(q => q[0] === 'taunt').length], [1, 0]);
    fight.use(S, kid, 2300, true);
    assert.equal(sent.length + said.filter(q => q[0] === 'taunt').length, 2, 'later it works again');
  }
});

test('everybody hears that a trap has been set, also when its news comes before its picture', () => {
  const { fight, said } = lonely(emptyBag()), S = { phase: PHASE.HIDING, players: [kid], things: [{ id: 5, item: ITEM.CLAYMORE, by: 'k', mode: 1, x: 20, y: 0, z: 34 }], wood: {} };
  fight.arms = new Proxy({}, { get: () => () => {} });
  fight.event({ type: 'set', by: 'k', thing: 5, x: 20, y: 0, z: 34 }, S, { ...kid, id: 'me' }, 1000);
  assert.ok(said.some(([, text]) => /claymore/.test(text)), JSON.stringify(said));
});

test('with empty hands he is noticed as well, and nobody need fear one who lies there', () => {
  const { fight, game } = lonely(emptyBag()), him = { id: 'h', role: 'seeker', status: 'alive' }, S = { phase: PHASE.SEEKING, players: [kid, him], things: [], wood: { downUntil: 0, holdUntil: 0, blindUntil: 0 } };
  game.now = 5000; game.history.sample = () => ({ x: 20, y: 0, z: 32 });
  assert.equal(fight.panic(S, game.actor), true);
  assert.equal(fight.isHarmless(S, 5000), false);
  for (const key of ['holdUntil', 'blindUntil']) assert.equal(fight.isHarmless({ wood: { downUntil: 0, holdUntil: 0, blindUntil: 0, [key]: 6000 } }, 5000), true);
});

// ---- aiming ----------------------------------------------------------------------------------------------

test('a shot at the cross hits what the lens sees, also from the shoulder, and a thumb may be a little off', () => {
  const world = makeWorld(getLevel(3)), spawn = world.level.seekerSpawn;
  let straight = 0, helped = 0, alone = 0, n = 0;
  for (const p of [[20, 34], [12, 34], [26, 34], [spawn.x, spawn.z]]) for (const yaw of [0, 1.57, 3.14, 4.71]) for (const side of [-0.45, 0.45]) {
    const a = { x: p[0], y: 0, z: p[1], yaw }, foe = { x: p[0] - Math.sin(yaw) * 5, y: 0, z: p[1] - Math.cos(yaw) * 5 };
    if (overlaps(world, a.x, 0, a.z, 0.3, 1.2) || overlaps(world, foe.x, 0, foe.z, 0.4, 2)) continue;
    const cam = { x: a.x + Math.sin(yaw) * 1.6 + Math.cos(yaw) * side, y: 1.6, z: a.z + Math.cos(yaw) * 1.6 - Math.sin(yaw) * side }, c = chestOf(foe);
    const to = off => ({ ...cam, yaw: Math.atan2(-(c.x - cam.x), -(c.z - cam.z)) + off, pitch: Math.atan2(c.y - cam.y, Math.hypot(c.x - cam.x, c.z - cam.z)) });
    const hits = (lens, device) => { const s = shotAim(world, lens, a, foe, device, ITEM.GLOCK); return castShot(world, muzzle(a), s.yaw, s.pitch, foe, 40).foe; };
    if (!hits(to(0), 'touch') || !lineOfSight(world, cam, c)) continue;                                  // something stands between
    n++; straight += hits(to(0), 'mouse'); helped += hits(to(0.06), 'touch'); alone += hits(to(0.16), 'touch');
    assert.ok(steady(to(0.05), foe) < 1); assert.equal(steady(to(0.5), foe), 1);
  }
  assert.ok(n >= 6 && straight === n && helped >= n * 0.9, `${n}: ${straight} straight, ${helped} helped`);
  assert.ok(alone < n / 2, 'nobody aims for him');
});
