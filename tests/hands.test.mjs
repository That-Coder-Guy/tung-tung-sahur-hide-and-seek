// What the local player does with his hands before the host has said anything: what is in reach, the two pockets, recoil, aiming. The jobs of his hands: hands-slow.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Arsenal } from '../public/js/ui/arsenal.js';
import { thingsWithin } from '../public/js/ui/target.js';
import { shotAim, steady } from '../public/js/ui/aim.js';
import { PHASE } from '../public/js/shared/constants.js';
import { ARMS, ITEM, emptyBag, getBoxes } from '../public/js/shared/arms.js';
import { castShot, chestOf, muzzle } from '../public/js/shared/ballistics.js';
import { getLevel } from '../public/js/shared/level.js';
import { makeWorld, overlaps, lineOfSight } from '../public/js/shared/physics.js';

const { Fight } = await import('../public/js/ui/fight.js');

test('something on the floor before a drawer: E takes it, and the drawer is still there to be tapped', () => {
  const level = getLevel(3), world = makeWorld(level), S = { players: [], opened: [], things: [] };
  let n = 0;
  for (const box of getBoxes(level).filter(b => b.spot < 0)) for (let k = 0; k < 4; k++) {
    const yaw = k * Math.PI / 2, a = { x: box.x + Math.sin(yaw) * 1.1, y: box.y, z: box.z + Math.cos(yaw) * 1.1 }, me = { role: 'hider', planks: 0, noSpotUntil: 0, bag: [[ITEM.SHOTGUN, 1], [ITEM.BRICKS, 1]] };
    if (overlaps(world, a.x, a.y + 0.02, a.z, 0.27, 1.2) || thingsWithin(world, S, a, yaw, [], { me })[0]?.id !== box.index) continue;
    const list = thingsWithin(world, { ...S, things: [{ id: 7, item: ITEM.GLOCK, n: 5, mode: 0, x: a.x - Math.sin(yaw) * 0.15, y: a.y, z: a.z - Math.cos(yaw) * 0.15, by: '' }] }, a, yaw, [], { me });
    assert.deepEqual([list[0].act, list.find(c => c.kind === 'box' && c.id === box.index)?.act], [['take', 7], ['search', box.index]]); n++;
  }
  assert.ok(n > 10, `${n}`);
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

test('when he goes down the clock jumps, but not when he goes down for good', () => {
  const { fight, said } = lonely(emptyBag()), him = { id: 'h', role: 'seeker', status: 'alive', x: 20, y: 0, z: 30 }, S = { phase: PHASE.SEEKING, players: [kid, him], things: [], settings: { seekSec: 150 }, wood: { kids: 3 } };
  for (const left of [1, 0]) fight.event({ type: 'timber', by: 'k', left }, S, kid, 1000);
  assert.equal(said.filter(q => q[0] === 'jump').length, 1); assert.ok(said.find(q => q[0] === 'jump')[1] < 0);
});

test('with empty hands he is noticed as well, and nobody need fear one who lies there', () => {
  const { fight, game } = lonely(emptyBag()), him = { id: 'h', role: 'seeker', status: 'alive' }, S = { phase: PHASE.SEEKING, players: [kid, him], things: [], wood: { downUntil: 0, holdUntil: 0, blindUntil: 0 } };
  game.now = 5000; game.history.sample = () => ({ x: 20, y: 0, z: 32 });
  assert.equal(fight.panic(S, game.actor), true);
  assert.equal(fight.isHarmless(S, 5000), false);
  for (const key of ['holdUntil', 'blindUntil']) assert.equal(fight.isHarmless({ wood: { downUntil: 0, holdUntil: 0, blindUntil: 0, [key]: 6000 } }, 5000), true);
});

// ---- aiming ----------------------------------------------------------------------------------------------

test('a shot at the cross hits what the lens sees, also from the shoulder, and on a gamepad a thumb may be a little off', () => {
  const world = makeWorld(getLevel(3)), spawn = world.level.seekerSpawn;
  let straight = 0, helped = 0, alone = 0, n = 0;
  for (const p of [[20, 34], [12, 34], [26, 34], [spawn.x, spawn.z]]) for (const yaw of [0, 1.57, 3.14, 4.71]) for (const side of [-0.45, 0.45]) {
    const a = { x: p[0], y: 0, z: p[1], yaw }, foe = { x: p[0] - Math.sin(yaw) * 5, y: 0, z: p[1] - Math.cos(yaw) * 5 };
    if (overlaps(world, a.x, 0, a.z, 0.3, 1.2) || overlaps(world, foe.x, 0, foe.z, 0.4, 2)) continue;
    const cam = { x: a.x + Math.sin(yaw) * 1.6 + Math.cos(yaw) * side, y: 1.6, z: a.z + Math.cos(yaw) * 1.6 - Math.sin(yaw) * side }, c = chestOf(foe);
    const to = off => ({ ...cam, yaw: Math.atan2(-(c.x - cam.x), -(c.z - cam.z)) + off, pitch: Math.atan2(c.y - cam.y, Math.hypot(c.x - cam.x, c.z - cam.z)) });
    const hits = (lens, device) => { const s = shotAim(world, lens, a, foe, device, ITEM.GLOCK); return castShot(world, muzzle(a), s.yaw, s.pitch, foe, 40).foe; };
    if (!hits(to(0), 'pad') || !lineOfSight(world, cam, c)) continue;                                  // something stands between
    n++; straight += hits(to(0), 'mouse'); helped += hits(to(0.035), 'pad'); alone += hits(to(0.16), 'pad');
    assert.ok(steady(to(0.05), foe) < 1); assert.equal(steady(to(0.5), foe), 1);
  }
  assert.ok(n >= 6 && straight === n && helped >= n * 0.9, `${n}: ${straight} straight, ${helped} helped`);
  assert.ok(alone < n / 2, 'nobody aims for him');
});
