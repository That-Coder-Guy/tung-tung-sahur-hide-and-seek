// The parts of the browser client that need no browser: snapshot interpolation, the title/lobby stage, one-time help,
// the graphics governor, the camera and boarding up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { History } from '../public/js/ui/history.js';
import { findStage, lineUp } from '../public/js/ui/stage.js';
import { Coach } from '../public/js/ui/coach.js';
import { Governor, SCALES, guessQuality } from '../public/js/ui/quality.js';
import { ROLE_TEXT, TIPS } from '../public/js/ui/copy.js';
import { CameraRig } from '../public/js/camera.js';
import { getLevel } from '../public/js/shared/level.js';
import { makeWorld, overlaps, raycast } from '../public/js/shared/physics.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { BOARD } from '../public/js/shared/constants.js';
import { Sim } from '../public/js/shared/sim.js';
import { Boarding, boardProgress, boardsAhead, findOpening } from '../public/js/ui/boarding.js';

const snap = (t, p) => ({ t, players: [{ id: 'a', ep: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, moving: true, ...p }] });

test('history interpolates between snapshots, the short way round for angles', () => {
  const h = new History();
  h.push(snap(1000, { x: 1, yaw: 3 })); h.push(snap(1100, { x: 2, yaw: -3 }));
  const mid = h.sample('a', 1050);
  assert.ok(Math.abs(mid.x - 1.5) < 1e-9);
  assert.ok(Math.abs(Math.abs(mid.yaw) - Math.PI) < 1e-6);
  assert.equal(h.sample('nobody', 1050), null);
});

test('history never blends across an epoch, and extrapolates only briefly', () => {
  const h = new History();
  h.push(snap(1000, { x: 1 })); h.push(snap(1100, { x: 9, ep: 2 }));
  assert.equal(h.sample('a', 1099).x, 1);
  assert.equal(h.sample('a', 1500).x, 9);                      // no velocity is known in the new epoch
  h.push(snap(1200, { x: 10, ep: 2 }));
  assert.ok(Math.abs(h.sample('a', 1250).x - 10.5) < 1e-9);
  assert.ok(h.sample('a', 5000).x <= 11.2 + 1e-9);
  h.push(snap(1300, { x: 10.5, ep: 2, moving: false }));
  assert.equal(h.sample('a', 1400).x, 10.5);                   // who stopped stays put
});

test('history drops duplicates and restarts on a new timeline', () => {
  const h = new History();
  h.push(snap(9000, { x: 1 })); h.push(snap(9000, { x: 5 })); h.push(snap(8950, { x: 6 }));
  assert.equal(h.sample('a', 9000).x, 1);
  h.push(snap(500, { x: 7 }));
  assert.equal(h.sample('a', 500).x, 7);
});

test('the stage is free, outdoors, in sight of the camera and the same every time', () => {
  for (const seed of [7, 21, 99, 1234]) {
    const level = getLevel(seed), world = makeWorld(level), s = findStage(level, world);
    assert.deepEqual(s, findStage(level, world));
    assert.equal(overlaps(world, s.sahur.x, 0, s.sahur.z, 0.32, 2), null, `seed ${seed}: Sahur stands in something`);
    assert.equal(level.roomId[Math.floor(s.sahur.x * 2) + Math.floor(s.sahur.z * 2) * level.size], -1);
    const dx = s.sahur.x - s.camera.x, dz = s.sahur.z - s.camera.z, d = Math.hypot(dx, dz);
    assert.equal(raycast(world, s.camera.x, 1.45, s.camera.z, dx / d, 0, dz / d, d), null, `seed ${seed}: view blocked`);
    const spots = Array.from({ length: 10 }, (_, i) => lineUp(s, i, 10));
    for (let i = 1; i < 10; i++) assert.ok(Math.hypot(spots[i].x - spots[i - 1].x, spots[i].z - spots[i - 1].z) > 0.3);
  }
});

test('the role screens stay within three short lines, for keys and for touch', () => {
  for (const { brief } of Object.values(ROLE_TEXT)) {
    assert.ok(brief.length <= 3);
    for (const [, , text, touchText = text] of brief) assert.ok(text.length <= 44 && touchText.length <= 44, text);
  }
  for (const text of Object.values(TIPS)) assert.ok(text.length <= 44, text);
});

test('a tip shows for a few seconds, once in a lifetime, and one at a time', () => {
  const seen = [], tip = id => ({ id, text: id });
  let saves = 0, t = 0;
  const coach = new Coach(seen, () => saves++), shown = (list, ms) => { const out = new Set(); for (let end = t + ms; t < end; t += 50) out.add(coach.pick(list, t)?.id ?? '-'); return [...out]; };
  assert.deepEqual(shown([tip('a'), tip('b')], 5000), ['a']);
  assert.deepEqual(shown([tip('b')], 1000), ['b']);                // a does not matter any more
  assert.deepEqual(shown([tip('a'), tip('b')], 1000), ['b']);      // no flicker back
  coach.learned('b');
  assert.deepEqual(shown([tip('b')], 5000), ['-']);
  assert.deepEqual(shown([tip('a')], 5000), ['a', '-']);           // the second it had left
  assert.deepEqual(seen, ['b', 'a']);
  assert.equal(saves, 2);
  assert.equal(new Coach(seen).pick([tip('a'), tip('b')], 0), null);
});

/** Runs a governor against a device whose frame time depends on the step, and returns the steps it went through. */
function drive(gov, frameMs, seconds) {
  const steps = [gov.step];
  for (let t = 0; t < seconds * 1000;) { const ms = frameMs(gov.step, t); t += ms; if (gov.frame(ms)) steps.push(gov.step); }
  return steps;
}

test('graphics: a fast device keeps full resolution, a slow one settles without swinging', () => {
  assert.deepEqual(drive(new Governor(), () => 16.7, 120), [0]);
  assert.deepEqual(drive(new Governor(), (s, t) => (t % 9000 < 60 ? 90 : 16.7), 120), [0]);            // single hitches
  const pixels = s => 38 * SCALES[s] ** 2;                                                             // bound by pixels
  const gov = new Governor(), steps = drive(gov, s => Math.max(16.7, pixels(s)), 600);
  assert.ok(gov.avg < 24, `ends at ${gov.avg} ms`);
  assert.ok(steps.length <= 6, steps.join());
  assert.ok(drive(gov, s => Math.max(16.7, pixels(s)), 600).length <= 2, 'still changing after ten minutes');
});

test('graphics: resolution is given back when it does not help, and low graphics are asked for', () => {
  for (const ms of [33.4, 60]) {
    const gov = new Governor(), steps = drive(gov, () => ms, 300);
    assert.equal(gov.step, 0, steps.join());
    assert.ok(gov.exhausted && steps.length <= 5, steps.join());
  }
  const weak = new Governor(SCALES.length - 1);
  drive(weak, () => 70, 10);
  assert.ok(weak.exhausted);
});

test('graphics: the first guess follows the device', () => {
  assert.deepEqual(guessQuality({ gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', memory: 8, cores: 12 }), { low: false, step: 0 });
  assert.deepEqual(guessQuality({ gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 770)' }), { low: false, step: 0 });
  assert.equal(guessQuality({ gpu: 'ANGLE (Intel, Intel(R) HD Graphics 4000)' }).low, true);
  assert.deepEqual(guessQuality({ touch: true, gpu: 'Apple GPU' }), { low: true, step: 0 });
  assert.equal(guessQuality({ gpu: 'Google SwiftShader' }).step, SCALES.length - 1);
});

test('with a wall right behind, the camera climbs over the head and keeps the character in view', () => {
  const camera = { aspect: 16 / 9, fov: 66, updateProjectionMatrix() {}, position: { set(...p) { this.at = p; } }, rotation: { set() {} } };
  for (const seed of [1, 2, 4, 8]) {
    const level = getLevel(seed), world = makeWorld(level), rig = new CameraRig(camera), { x, yaw } = level.seekerSpawn, z = 38.75;      // the fence is at his back
    let hidden;
    for (let i = 0; i < 90; i++) hidden = rig.follow(world, { x, y: 0, z }, 'seeker', yaw, 0, 1 / 60);
    const [cx, cy, cz] = camera.position.at;
    assert.ok(!hidden && cy > 2.1, `seed ${seed}: at ${cy}`);
    assert.ok(cx > 0 && cz > 0 && cx < 40 && cz < 40, `seed ${seed}: outside the garden`);
  }
});

test('boarding: every opening the client offers is accepted by the host, and nothing blocked is offered', () => {
  const sim = new Sim({ seed: 3, getLevel });
  for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
  sim.settings.bots = 0;
  sim.act(sim.players[0], [0, 'start']);
  const kid = sim.players.find(p => p.role === 'hider'), openings = getOpenings(sim.level);
  let offered = 0, blocked = 0;
  for (const o of openings) for (const open of [false, true]) for (const along of [-0.7, 0, 0.7]) for (const off of [-1.5, -0.9, 0, 0.9, 1.5]) {
    sim.world.doors.fill(open);
    const x = o.x + (o.axis === 'x' ? along : off), z = o.z + (o.axis === 'x' ? off : along);
    if (overlaps(sim.world, x, 0, z, 0.27, 1.2)) continue;
    sim.place(kid, x, 0, z);
    const target = findOpening(sim.world, openings, kid, 0, []);
    if (!target) continue;
    kid.boardOp = -1;
    sim.act(kid, [0, 'board', target.o.index]);
    assert.equal(kid.boardOp, target.blocked ? -1 : target.o.index, `${o.kind} ${o.index} from ${along}, ${off}`);
    target.blocked ? blocked++ : offered++;
  }
  assert.ok(offered > openings.length * 2 && blocked > 5, `${offered} offered, ${blocked} blocked`);
});

/** Plays the local side of nailing up against a host that hears and answers `lag` ms late. frame(t) -> { held, move }. */
function nailing(frame, { lag = 120, ms = 4000, boards = 0, deaf = false } = {}) {
  const host = { boards: [boards], boardOp: -1, boardAt: 0, planks: 3 }, mail = [], seen = [], sent = [], out = [];
  let me = { ...host }, view = [...host.boards];
  const work = new Boarding((...action) => { sent.push(action[0]); mail.push([t + lag, action]); });
  let t = 1000;
  for (; t < 1000 + ms; t += 16) {
    while (mail[0]?.[0] <= t) {
      const [type, op] = mail.shift()[1];
      if (type === 'board' && !deaf && host.boardOp < 0) Object.assign(host, { boardOp: op, boardAt: t }); else if (type === 'boardStop') host.boardOp = -1;
    }
    if (host.boardOp === 0 && t - host.boardAt >= (host.boards[0] ? BOARD.pryMs : BOARD.buildMs)) { if (!host.boards[0]) host.planks--; host.boards = [host.boards[0] ? 0 : BOARD.hp]; host.boardOp = -1; }
    seen.push([t + lag, { ...host, boards: [...host.boards] }]);
    while (seen[0][0] <= t) { me = seen.shift()[1]; view = me.boards; }
    const what = work.step({ t, me, boards: view, rest: 0.3, able: true, target: { o: { index: 0 }, pry: view[0] > 0, blocked: null }, held: false, move: 0, ...frame(t - 1000) });
    if (what) out.push(what);
  }
  return { out, sent, host, work };
}

test('boarding: hold the key until it is done; the key must be pressed again for the next job', () => {
  const { out, sent, host } = nailing(() => ({ held: true }));
  assert.deepEqual(out, ['start', 'knock', 'knock', 'knock', 'done']);
  assert.deepEqual(sent, ['board']);
  assert.deepEqual([host.boards[0], host.planks], [BOARD.hp, 2]);
  const again = nailing(t => ({ held: t < 2500 || t > 2700 }));
  assert.deepEqual([again.sent, again.host.boards[0]], [['board', 'board'], 0], 'pressed again: pulled off');
});

test('boarding: letting go or walking stops it, a resting thumb or running up to the door does not', () => {
  for (const frame of [t => ({ held: t < 900 }), t => ({ held: true, move: t > 900 ? 1 : 0 })]) {
    const { sent, host } = nailing(frame);
    assert.deepEqual([sent, host.boards[0], host.planks, host.boardOp], [['board', 'boardStop'], 0, 3, -1]);
  }
  for (const frame of [() => ({ held: true, move: 0.2 }), t => ({ held: true, move: t < 400 ? 1 : 0 }), () => ({ held: true, move: 1 })]) assert.equal(nailing(frame).host.boards[0], BOARD.hp);
});

test('boarding: pressed twice in a hurry it still finishes, and a refusal ends the pose', () => {
  const twice = nailing(t => ({ held: t < 100 || t > 140 }));
  assert.equal(twice.host.boards[0], BOARD.hp);
  const refused = nailing(() => ({ held: true }), { deaf: true });
  assert.deepEqual([refused.sent, refused.work.job, refused.out.at(-1)], [['board', 'boardStop'], null, 'lost']);
  assert.equal(boardProgress({ at: 0, pry: true }, BOARD.pryMs / 2), 0.5);
});

test('boarding: when Sahur is told to smack the boards, that is what his bat hits', () => {
  const sim = new Sim({ seed: 3, getLevel });
  for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
  sim.settings.bots = 0;
  sim.act(sim.players[0], [0, 'start']);
  const openings = getOpenings(sim.level), { seeker } = sim;
  let told = 0, hits = 0, missed = 0;
  for (const o of openings) {
    sim.world.boards.fill(0);
    sim.world.boards[o.index] = BOARD.hp;
    for (const along of [-0.8, -0.4, 0, 0.4, 0.8]) for (const off of [-1.8, -1.2, -0.6, 0.6, 1.2, 1.8]) for (let turn = -0.8; turn <= 0.8; turn += 0.2) {
      const x = o.x + (o.axis === 'x' ? along : off), z = o.z + (o.axis === 'x' ? off : along);
      if (overlaps(sim.world, x, 0, z, 0.32, 2)) continue;
      sim.place(seeker, x, 0, z);
      seeker.yaw = Math.atan2(x - o.x, z - o.z) + turn;
      const hit = sim.targetInArc(seeker)?.op === o.index, tell = boardsAhead(sim.world, seeker, seeker.yaw) === o.index;
      told += tell; hits += tell && hit; missed += hit && !tell;
    }
  }
  assert.ok(hits / told > 0.95, `${hits} of ${told} were true, ${missed} hits came without a word`);
});
