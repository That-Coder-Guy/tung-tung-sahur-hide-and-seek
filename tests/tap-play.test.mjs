// Tapping, all of it together: fingers on the picture of a camera, the class Tap of the client, and the real rules as the host. No page.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { PHASE, fwd } from '../public/js/shared/constants.js';
import { ITEM, JOB, getBoxes } from '../public/js/shared/arms.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { needOf } from '../public/js/shared/fracture.js';
import { getLevel } from '../public/js/shared/level.js';
import { overlaps, raycast } from '../public/js/shared/physics.js';
import { Sim } from '../public/js/shared/sim.js';
import { Arsenal } from '../public/js/ui/arsenal.js';
import { Hands } from '../public/js/ui/hands.js';
import { Taps } from '../public/js/ui/gestures.js';
import { thingsWithin } from '../public/js/ui/target.js';

globalThis.navigator ??= {};
const { Game } = await import('../public/js/game.js'), { Fight } = await import('../public/js/ui/fight.js'), { Tap } = await import('../public/js/tap.js');
const W = 844, H = 390, FRAME = 1000 / 30, silent = more => new Proxy(more ?? {}, { get: (o, k) => (o[k] ??= () => {}) });

/** One person and one bot that keeps still, in a round. tap(point in the world or [x, y]), press(...), run(ms). said: notes, did: what the host was told. */
function play(role, { seed = 3, phase = PHASE.SEEKING } = {}) {
  let heard = -1;
  const sim = new Sim({ seed, getLevel }), said = [], did = [];
  for (const id of ['me', 'bot']) sim.addPlayer(id, { name: id, color: 0 });
  sim.settings.bots = 0; sim.runBots = () => {};
  sim.chooseSeeker = () => sim.players.find(p => (p.id === 'me') === (role === 'seeker'));
  sim.act(sim.players[0], [0, 'start']);
  const me = sim.players.find(p => p.id === 'me'), other = sim.players.find(p => p.id === 'bot');
  sim.phase = phase; sim.phaseStart = sim.t; sim.phaseEnd = sim.t + 1e6;
  const { world, level } = sim, camera = new THREE.PerspectiveCamera(64, W / H, 0.1, 100), input = { yaw: 0, pitch: -0.1, touch: true, points: true, device: 'touch', stick: null, settings: { lefty: false }, taps: new Taps(), looks: new Map(), sneaker: { clear() {} }, look(y, p) { this.yaw += y; this.pitch += p; } };
  const game = Object.assign(Object.create(Game.prototype), {
    level, world, pieces: world.ruin.pieces, alive: true, now: sim.t, clock: 0, w: W, h: H, blind: false, camera, bent: new THREE.Vector3(), point: new THREE.Vector3(), input, settings: {}, push: 0, chars: new Map(),
    session: { selfId: 'me', snapshot: null, mode: 'solo', send() {}, action: (...a) => { did.push(a); game.seq++; sim.act(me, [game.seq, ...a]); return game.seq; } }, seq: 0, history: { sample: () => ({ x: other.x, y: other.y, z: other.z }) },
    audio: silent(), rig: silent(), voice: silent(), coach: silent(), fx: silent({ point: { set: () => ({}) } }), hud: silent({ covers: () => false }), openings: getOpenings(level),
    doorPiece: new Map(world.ruin.pieces.filter(b => b.door >= 0).map(b => [b.door, b.id])), dropTools() {}, guessDoor() {}, swing: { at: 0, readyAt: 0 }, slamAt: 0, stayUntil: 0, turned: null, callShown: null,
  });
  game.hands = new Hands((...a) => game.session.action(...a)); game.arsenal = new Arsenal((...a) => game.session.action(...a)); game.fight = Object.assign(Object.create(Fight.prototype), { game }); game.fight.reset();
  game.fight.refuse = text => said.push(text); game.fight.fire = () => {};
  game.tap = new Tap(game);
  const g = { sim, me, other, game, input, said, did, t: 0,
    of: type => did.filter(a => a[0] === type),
    /** Stands him there, looking that way, the camera over his shoulder. */
    stand(x, y, z, yaw) { sim.place(me, x, y, z, yaw); input.yaw = yaw; game.actor = { x, y, z, yaw, grounded: true, vx: 0, vy: 0, vz: 0 }; g.aim(); g.run(FRAME); },
    aim() {
      const a = game.actor, [fx, fz] = fwd(input.yaw), head = a.y + (role === 'seeker' ? 2 : 1.25), back = raycast(world, a.x, head, a.z, -fx, 0, -fz, 2.2)?.dist ?? 2.2, d = Math.max(0.1, back - 0.2);
      camera.position.set(a.x - fx * d - fz * 0.3, head + 0.2, a.z - fz * d + fx * 0.3); camera.rotation.set(input.pitch, input.yaw, 0, 'YXZ'); camera.updateMatrixWorld();
    },
    run(ms) {
      for (const end = g.t + ms; g.t < end - 1e-6;) {
        g.t += FRAME; sim.step(FRAME); game.clock = g.t; game.now = sim.t;
        const S = sim.snapshot(); game.session.snapshot = S; game.me = S.players.find(p => p.id === 'me'); game.view = {}; game.shown = game.actor;
        game.chars.set('bot', { x: other.x, y: other.y, z: other.z, char: { group: { visible: true } } }); game.chars.set('me', { char: { group: { visible: true } } });
        game.arsenal.sync(game.me, game.now);
        for (const e of S.events) if (e.by === 'me' && (e.type === 'crack' || e.type === 'break') && e.id > heard) { heard = e.id; const { kind } = game.pieces[e.piece]; game.struck = kind === 'wall' || kind === 'slab' ? { ...game.reach(kind === 'slab' ? game.swing.pitch : 0), piece: e.piece, until: game.now + 2500 } : null; }
        if (role === 'hider') game.work(S, game.me, game.now);
        if (game.facing !== null) me.yaw = game.facing;
        g.aim(); game.tap.look(S); game.tap.frame(S, FRAME / 1000, g.t);
      }
    },
    on(p) { if (Array.isArray(p)) return p; const v = new THREE.Vector3(p.x, p.y, p.z).project(camera); assert.ok(v.z < 1, 'in the picture'); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; },
    down(id, p, half = 'look') { const [x, y] = g.on(p), f = input.taps.down(id, x, y, g.t, half); game.tap.finger(f); return f; },
    up(id) { const f = input.taps.up(id, g.t); if (f) game.tap.tap(f); return !!f; },
    tap(p, half) { const f = g.down(9, p, half); g.run(66); g.up(9); return f; },
  };
  g.stand(me.x, me.y, me.z, me.yaw);
  return g;
}

/** In front of the first piece of furniture for which `fits` holds, with nothing else in reach and seen from there. -> its box */
function before(g, fits) {
  const { sim, me, game } = g;
  for (const b of getBoxes(sim.level).filter(fits)) for (let k = 0; k < 32; k++) {
    const r = 0.9 + (k >> 3) * 0.2, x = b.x + Math.cos(k * Math.PI / 4) * r, z = b.z + Math.sin(k * Math.PI / 4) * r, yaw = Math.atan2(x - b.x, z - b.z);
    if (overlaps(sim.world, x, b.y + 0.05, z, 0.35, 1.2)) continue;
    const list = thingsWithin(sim.world, sim.snapshot(), { x, y: b.y, z }, yaw, [], { me, t: sim.t });
    if (list.length !== 1 || list[0].id !== b.index || list[0].kind !== 'box') continue;
    g.stand(x, b.y, z, yaw);
    if (game.tap.state(game.tap.view()) && look(g, b)) return b;
  }
  throw new Error('no such furniture');
}
/** Where on the screen a finger hits this box, or null. */
function look(g, b) {
  for (const k of [0.5, 0.8, 0.3]) { const p = g.on({ x: b.x, y: b.y + b.h * k, z: b.z }), f = g.input.taps.down(99, ...p, g.t, 'look'); g.game.tap.finger(f); g.input.taps.cancel(99); if (f.pick.thing?.id === b.index) return p; }
  return null;
}

test('one tap searches, a second one hides, also while he is still searching', () => {
  for (const wait of [2600, 300]) {
    const g = play('hider', { phase: PHASE.HIDING }), b = before(g, q => q.spot >= 0), at = look(g, b);
    g.tap(at); g.run(wait);
    assert.deepEqual([g.me.job, !!g.sim.opened[b.index]], wait > 2000 ? [0, true] : [JOB.SEARCH, false]);
    g.tap(at); g.run(200);
    assert.equal(g.me.spot, b.spot, `after ${wait} ms`);
    g.run(900); g.tap([600, 100]); g.run(100); assert.equal(g.me.spot, b.spot, 'a tap somewhere keeps him in');
    g.game.tap.signs(g.game.session.snapshot);
    const [out] = g.game.tap.shown; g.tap([out.x, out.y]); g.run(100);
    assert.equal(g.me.spot, -1);
  }
});

test('E does the same: searches, again hides; a drawer that is empty says so', () => {
  const g = play('hider', { phase: PHASE.HIDING }), b = before(g, q => q.spot >= 0), E = () => { g.game.tap.key(g.game.session.snapshot, g.game.me); };
  E(); g.run(300); assert.equal(g.me.job, JOB.SEARCH);
  E(); g.run(200); assert.equal(g.me.spot, b.spot);
  const h = play('hider', { phase: PHASE.HIDING }); before(h, q => q.spot < 0);
  h.game.tap.key(h.game.session.snapshot, h.game.me); h.run(2600);
  h.game.tap.key(h.game.session.snapshot, h.game.me);
  assert.deepEqual([h.of('search').length, h.said], [1, ['Already searched']]);
});

/** Before a shut door that nothing else is near. */
function atDoor(g) {
  for (const o of g.game.openings.filter(q => q.door >= 0)) for (const side of [1.2, -1.2]) {
    const x = o.x + (o.axis === 'x' ? 0 : side), z = o.z + (o.axis === 'x' ? side : 0), yaw = Math.atan2(x - o.x, z - o.z);
    if (overlaps(g.sim.world, x, o.y + 0.05, z, 0.4, 2) || g.sim.world.doors[o.door]) continue;
    g.stand(x, o.y, z, yaw);
    const f = g.input.taps.down(99, ...g.on({ x: o.x, y: o.y + 1, z: o.z }), g.t, 'look'); g.game.tap.finger(f); g.input.taps.cancel(99);
    if (g.me.role === 'seeker' || f.pick.thing?.id === o.door) return { door: o.door, at: [f.x, f.y], sign: { x: o.x, y: o.y + 1, z: o.z } };
  }
  throw new Error('no door');
}

test('a door: one tap opens it, the next one within 600 ms does nothing, after that it shuts', () => {
  const g = play('hider', { phase: PHASE.HIDING }), { door, sign } = atDoor(g), isOpen = () => !!g.sim.world.doors[door], again = () => { const c = g.game.tap.list(g.game.session.snapshot).find(q => q.kind === 'door' && q.id === door); g.game.tap.act(c); g.run(60); };
  g.tap(sign); g.run(60); assert.equal(isOpen(), true);
  again(); assert.equal(isOpen(), true, 'bounced');
  g.run(650); again(); assert.equal(isOpen(), false);
});

test('a tap that answered a prompt: for 400 ms taps do nothing more', () => {
  const g = play('hider'), { game } = g, call = { open: true };
  g.stand(g.me.x, g.me.y, g.me.z, 0);
  game.callFor = () => call; g.tap([500, 200]); assert.equal(g.of('answer').length, 1);
  game.callFor = () => null; const { door, sign } = atDoor(g); 
  assert.ok(game.now < game.tap.restUntil);
  g.tap({ ...sign }); assert.equal(!!g.sim.world.doors[door], false, 'still resting');
  g.run(420); g.tap({ ...sign }); g.run(60); assert.equal(!!g.sim.world.doors[door], true);
});

/** An open place with d metres of free floor ahead: the other one stands there. */
function facing(g, d = 5) {
  const { world } = g.sim;
  for (let x = 4; x < 36; x += 1.5) for (let z = 4; z < 36; z += 1.5) for (let k = 0; k < 8; k++) {
    const yaw = k * Math.PI / 4, [fx, fz] = fwd(yaw);
    if (overlaps(world, x, 0.05, z, 0.8, 2) || overlaps(world, x + fx * d, 0.05, z + fz * d, 0.6, 2.2) || overlaps(world, x - fx * 1.4, 0.05, z - fz * 1.4, 0.5, 2) || raycast(world, x, 2, z, -fx, 0, -fz, 2.6)) continue;
    if ([0.4, 1.2, 1.9].some(h => [-0.5, 0, 0.5].some(s => raycast(world, x + fz * s, h, z - fx * s, fx, 0, fz, d + 1)))) continue;
    g.sim.place(g.other, x + fx * d, 0, z + fz * d, yaw + Math.PI); g.stand(x, 0, z, yaw);
    if (!thingsWithin(world, g.sim.snapshot(), g.game.actor, yaw, [], { me: g.me, t: g.sim.t }).length) return { x, z, yaw, fx, fz };
  }
  throw new Error('no open ground');
}

test('a finger on Tung Tung: the first shot at once, then on and on until it lifts or he is out of sight; a shot in the open only while he is there', () => {
  const g = play('hider'), arm = (item, n) => { g.me.bag = [[item, n], [0, 0]]; g.me.useReadyAt = 0; g.run(60); }, him = () => ({ x: g.other.x, y: 1.2, z: g.other.z });
  const { x, z, fx, fz } = facing(g);
  arm(ITEM.GLOCK, 12);
  const f = g.down(1, him()); assert.deepEqual([g.of('use').length, f.lock], [1, true], 'before it lifts');
  g.run(1050); assert.ok(g.of('use').length >= 3 && g.of('use').length <= 4, `${g.of('use').length} shots in a second`);
  assert.equal(g.up(1), false, 'lifting it does nothing more');
  const shots = g.of('use').length; g.run(600); assert.equal(g.of('use').length, shots);
  g.down(2, him()); const more = g.of('use').length; g.sim.place(g.other, x + fx * 30, 0, z + fz * 30, 0); g.run(900); g.input.taps.cancel(2);
  assert.equal(g.of('use').length, more, 'he has gone');
  g.run(400); g.tap([600, 150]); assert.equal(g.of('use').length, more); assert.equal(g.said.at(-1), 'Save it for Tung Tung');
  g.sim.place(g.other, x + fx * 5, 0, z + fz * 5, 0); g.run(400);
  g.tap([700, 120]); assert.equal(g.of('use').length, more + 1, 'beside him: there');
  g.run(400); g.tap([100, 120], 'stick'); assert.equal(g.of('use').length, more + 1, 'where the thumb rests: nothing');
  arm(ITEM.SHOTGUN, 4); const one = g.of('use').length;
  g.down(3, him()); g.run(2500); g.up(3); assert.equal(g.of('use').length, one + 1, 'the shotgun once per finger');
});

test('a trap goes where the finger points, empty hands taunt him, but not from too close or too far', () => {
  const g = play('hider'), { x, z, fx, fz } = facing(g, 6);
  g.me.bag = [[ITEM.CLAYMORE, 1], [0, 0]]; g.run(60);
  g.tap({ x: x + fx * 1.5 + fz * 0.6, y: 0, z: z + fz * 1.5 - fx * 0.6 }); g.run(60);
  const [trap] = g.sim.things.filter(d => d.item === ITEM.CLAYMORE);
  assert.ok(trap, 'it stands'); assert.ok((trap.x - x) * fz - (trap.z - z) * fx > 0.1, 'on that side');
  g.run(600); g.me.tauntReadyAt = 0;
  g.tap({ x: g.other.x, y: 1.3, z: g.other.z }); assert.equal(g.of('taunt').length, 1);
  g.sim.place(g.other, x + fx * 3, 0, z + fz * 3, 0); g.me.tauntReadyAt = 0; g.run(60);
  g.tap({ x: g.other.x, y: 1.3, z: g.other.z }); assert.equal(g.of('taunt').length, 1, 'nobody does that by accident');
});

test('Tung Tung: a kid close by is hit as the finger lands, wherever, once per finger; tapped a little early he swings when he can', () => {
  const g = play('seeker'), { x, z, yaw } = facing(g), [fx, fz] = fwd(yaw);
  g.sim.catchHider = () => {}; g.sim.place(g.other, x - fx * 1.4, 0, z - fz * 1.4, 0); g.run(66);           // behind him
  const f = g.down(1, [100, 80], 'stick');
  assert.deepEqual([g.of('swing').length, f.done], [1, true]);
  assert.ok(Math.abs(Math.abs(g.of('swing')[0][1] - yaw) - Math.PI) < 0.1, 'towards the kid');
  g.up(1); g.run(100); assert.equal(g.of('swing').length, 1);
  g.run(630); assert.ok(g.game.swingLeft(g.game.now) > 0 && g.game.swingLeft(g.game.now) < 250, `${g.game.swingLeft(g.game.now)}`);
  g.down(2, [600, 80]); g.up(2); g.down(3, [610, 90]); g.up(3); g.run(700);
  assert.equal(g.of('swing').length, 2, 'both early, one swing');
});

/** Before a wall inside the house, nothing between. */
function atWall(g) {
  const { world } = g.sim;
  for (const p of world.ruin.pieces.filter(q => q.kind === 'wall' && q.core === 'stud')) for (const side of [0.95, -0.95]) {
    const along = p.axis === 'x', y = p.storey * 3, x = p.x + (along ? 0 : side), z = p.z + (along ? side : 0), yaw = Math.atan2(x - p.x, z - p.z);
    if (overlaps(world, x, y + 0.05, z, 0.5, 2.1) || !raycast(world, x, y + 1, z, 0, -1, 0, 1.2) || [-0.5, 0, 0.5].some(s => [0.6, 1.3, 1.7].some(up => raycast(world, x, y + up, z, -Math.sin(yaw + s), 0, -Math.cos(yaw + s), 2)?.solid.brk !== p.id))) continue;
    g.stand(x, y, z, yaw);
    return { piece: p, at: { x: p.x, y: y + 1.5, z: p.z } };
  }
  throw new Error('no wall');
}

test('a wall: one tap and he goes on at one place until there is a way through, as many blows as it takes', () => {
  const g = play('seeker'), { piece, at } = atWall(g), { ruin } = g.sim.world;
  g.sim.place(g.other, 1.5, 0, 1.5, 0);
  g.tap(at); const need = needOf(piece);
  g.run(need * 1000 * 1.15 + 1500);
  assert.equal(g.game.tap.smack, null, 'he has stopped');
  assert.ok(ruin.isOpen(piece, { u: (piece.axis === 'x' ? g.me.x - piece.box.x0 : g.me.z - piece.box.z0) * 1000, v: 1200 }), 'there is a way through');
  assert.ok(g.of('swing').length >= need - 1 && g.of('swing').length <= need + 2, `${g.of('swing').length} swings, ${need} blows`);
});

test('a wall right beside a doorway: one tap and he goes on there as well, until it is open next to it', () => {
  const g = play('seeker'), { ruin } = g.sim.world, { sim, game } = g; let n = 0;
  sim.place(g.other, 1.5, 0, 1.5, 0);
  for (const p of ruin.pieces.filter(q => q.kind === 'wall' && q.core === 'stud' && !q.storey)) for (const side of [0.95, -0.95]) for (let c = 1; c < p.cols - 1; c++) {
    if (n > 2 || p.open[c] || ruin.ver[p.id]) continue;
    const along = p.axis === 'x', u = (c + 0.5) / 6, at = along ? { x: p.box.x0 + u, y: 1.5, z: p.z } : { x: p.x, y: 1.5, z: p.box.z0 + u }, x = at.x + (along ? 0 : side), z = at.z + (along ? side : 0), yaw = Math.atan2(x - at.x, z - at.z);
    if (!ruin.isOpen(p, { u: u * 1000, v: 1200 }) || overlaps(sim.world, x, 0.05, z, 0.5, 2.1) || raycast(sim.world, x, 1.35, z, -Math.sin(yaw), 0, -Math.cos(yaw), 1.5)?.solid.brk !== p.id) continue;
    g.stand(x, 0, z, yaw); const to = g.on(at), was = g.of('swing').length; if (to[0] < 20 || to[0] > W - 20) continue;
    g.tap(to); if (!game.tap.smack || !ruin.isSpent(game.tap.smack.code)) { game.tap.stop(); g.run(1500); continue; }
    g.run(1300); const [m] = ruin.progress(p.id); if (!m) { game.tap.stop(); g.run(1500); continue; }          // the bat found something else there: a door, a cupboard
    g.run(needOf(p) * 1150 + 1500); n++;
    assert.equal(game.tap.smack, null, 'he has stopped');
    const swings = g.of('swing').length - was; assert.ok(ruin.progress(p.id).some(q => q.blows >= q.need) && swings <= needOf(p) + 2, `wall ${p.id} at ${u.toFixed(2)}: ${swings} swings, ${JSON.stringify(ruin.progress(p.id))}`);
  }
  assert.ok(n, 'no such place');
});

test('he stops when he walks off, when a kid comes near, and at the next tap', () => {
  for (const end of [g => { g.game.push = 1; }, g => { const a = g.game.actor, k = [0, 1, 2, 3, 4, 5, 6, 7].map(n => ({ x: a.x + Math.cos(n * 0.8) * 0.9, z: a.z + Math.sin(n * 0.8) * 0.9 })).find(q => !overlaps(g.sim.world, q.x, a.y + 0.05, q.z, 0.27, 1.2)); g.sim.catchHider = () => {}; g.sim.place(g.other, k.x, a.y, k.z, 0); }, g => { g.game.push = 1; g.tap([80, 300], 'stick'); g.game.push = 0; }]) {
    const g = play('seeker'), { at } = atWall(g); g.sim.place(g.other, 1.5, 0, 1.5, 0);
    g.tap(at); g.run(1300); assert.ok(g.game.tap.smack && g.of('swing').length >= 2, 'he goes on');
    end(g); g.run(66); assert.equal(g.game.tap.smack, null);
    const n = g.of('swing').length; g.run(2500); assert.equal(g.of('swing').length, n);
  }
  const g = play('seeker'), { at } = atWall(g); g.sim.place(g.other, 1.5, 0, 1.5, 0); g.game.push = 1;
  g.tap(at); g.run(2500); assert.equal(g.of('swing').length, 1, 'tapped in passing: one blow');
});

test('the floor upstairs: one tap, and he goes on until it is open and he falls through or stands at a hole', () => {
  const g = play('seeker'), { world, level } = g.sim, { ruin } = world;
  g.sim.place(g.other, 1.5, 0, 1.5, 0);
  let n = 0;
  for (const s of level.hiderSpawns.filter(q => q.storey === 1).concat(level.spots.filter(q => q.storey === 1).map(q => ({ ...q.exit, y: q.y }))).slice(0, 6)) for (let k = 0; k < 4; k++) {
    const yaw = k * Math.PI / 2, [fx, fz] = fwd(yaw), at = { x: s.x + fx * 1.1, y: s.y, z: s.z + fz * 1.1 };
    if (overlaps(world, s.x, s.y + 0.05, s.z, 0.35, 2.1) || overlaps(world, at.x, s.y + 0.05, at.z, 0.3, 2)) continue;
    g.input.pitch = -0.7; g.stand(s.x, s.y, s.z, yaw);
    const p = g.on(at), was = g.of('swing').length;
    g.game.tap.smack = null; g.tap(p); if (!g.game.tap.smack || g.game.tap.smack.aim.kind !== 'slab') continue;
    const { code } = g.game.tap.smack; g.run(14000); n++;
    assert.equal(g.game.tap.smack, null); assert.ok(ruin.isSpent(code), 'it is open there'); assert.ok(g.of('swing').length - was < 20);
    if (n > 1) return;
  }
  assert.ok(n, 'no floor to beat');
});

test('whoever is no longer in the game (away too long) can still look and tap: nothing happens', () => {
  for (const role of ['hider', 'seeker']) {
    const { game, sim, input, did } = play(role), S = sim.snapshot(), n = did.length;
    S.players = S.players.filter(p => p.id !== 'me');
    Object.assign(game, { me: null, alive: false }); game.session.snapshot = S; game.clock += 1000;
    game.tap.look(S); game.tap.frame(S, 0.016, 1e6); assert.deepEqual(game.tap.signs(S), []);
    const f = input.taps.down(4, 400, 200, 1e6, 'look'); game.tap.finger(f); game.tap.tap(f);
    assert.equal(did.length, n);
  }
});

test('while he searches the ring is a sign as well: tapped wherever it had to be drawn, he hides', () => {
  const g = play('hider', { phase: PHASE.HIDING }), b = before(g, q => q.spot >= 0), at = look(g, b);
  g.game.hud.ringAt = null; g.tap(at); g.run(200); g.game.hud.ringAt = { x: 700, y: 60 };
  assert.deepEqual(g.game.tap.signs(g.game.session.snapshot), [], 'the HUD draws the ring itself');
  const f = g.tap([725, 85]); g.run(200); assert.equal(f.pick.by, 'sign'); assert.equal(g.me.spot, b.spot);
  const k = play('hider', { phase: PHASE.HIDING }), c = before(k, q => q.spot >= 0), once = look(k, c); k.game.hud.ringAt = { x: 700, y: 60 }; k.tap(once); k.run(200); k.input.yaw += 1.5; k.run(33); k.game.tap.signs(k.game.session.snapshot); k.tap(once); k.run(200); assert.equal(k.me.spot, c.spot, 'again at the same place, although he has turned');
  const h = play('hider', { phase: PHASE.HIDING }), d = before(h, q => q.spot < 0); h.tap(look(h, d)); h.run(200); h.game.hud.ringAt = { x: 700, y: 60 }; h.game.tap.signs(h.game.session.snapshot);
  assert.equal(h.game.tap.shown.length, 0, 'nobody fits into this one');
});

test('the house is coming down: only doors have signs; nobody is invited to pull off what they have just nailed up', () => {
  const g = play('hider', { phase: PHASE.HIDING }), { tap } = g.game, S = () => g.game.session.snapshot, keys = () => { tap.signs(S()); return tap.shown.map(q => q.thing.kind); };
  before(g, () => true); g.run(200); assert.ok(keys().includes('box')); g.game.tremor = { alarm: true }; assert.ok(!keys().includes('box')); g.game.tremor = null;
  const { door, sign } = atDoor(g), op = g.game.openings.find(q => q.door === door).index; g.sim.world.boards[op] = 3; g.run(200);
  assert.ok(tap.things.some(q => q.kind === 'boards' && q.id === op) && keys().includes('boards')); tap.nailedUp(op); assert.ok(!keys().includes('boards'));
  g.run(6100); assert.ok(keys().includes('boards'), 'later on they can go again'); assert.ok(sign);
});

test('he runs at a trap and taps it from four metres away: the bat comes when he is there, once, and hits it', () => {
  const g = play('seeker'), { x, z, fx, fz } = facing(g, 6), hit = []; g.sim.place(g.other, 1.5, 0, 1.5, 0);
  g.sim.defence.add({ item: ITEM.CLAYMORE, mode: 1, x: x + fx * 3.6, y: 0, z: z + fz * 3.6, by: 'bot', n: 1, yaw: 0, at: g.sim.t }); g.run(66);
  g.input.pitch = -0.4; g.aim(); g.tap({ x: x + fx * 3.6, y: 0.2, z: z + fz * 3.6 }); assert.equal(g.of('swing').length, 0, 'not yet');
  for (let d = 0; d < 2.4 && !hit.length; d += 5 / 30) { Object.assign(g.game.actor, { x: x + fx * d, z: z + fz * d, vx: fx * 5, vz: fz * 5 }); Object.assign(g.me, { x: x + fx * d, z: z + fz * d }); g.run(FRAME); if (g.of('swing').length) hit.push(3.6 - d); }
  const still = play('seeker'), spot = facing(still, 6); still.sim.place(still.other, 1.5, 0, 1.5, 0); still.sim.defence.add({ item: ITEM.CLAYMORE, mode: 1, x: spot.x + spot.fx * 3, y: 0, z: spot.z + spot.fz * 3, by: 'bot', n: 1, yaw: 0, at: still.sim.t }); still.run(66);
  still.input.pitch = -0.4; still.aim(); still.tap({ x: spot.x + spot.fx * 3, y: 0.2, z: spot.z + spot.fz * 3 }); still.run(1200); assert.deepEqual([still.of('swing').length, still.said], [0, ['Walk closer']], 'he stays where he is');
  assert.ok(hit[0] > 1.5 && hit[0] < 3, `${hit[0]} m before it`); g.run(1500); assert.equal(g.of('swing').length, 1);
});
