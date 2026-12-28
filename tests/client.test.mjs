// The parts of the browser client that need no browser: snapshot interpolation, the title/lobby stage, one-time help,
// the graphics governor, the camera and boarding up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { History } from '../public/js/ui/history.js';
import { findStage, lineUp, beside } from '../public/js/ui/stage.js';
import { pieces } from '../public/js/ui/captions.js';
import { CRITTERS } from '../public/js/shared/critters-data.js';
import { Coach } from '../public/js/ui/coach.js';
import { Governor, Pacer, SCALES, guessQuality, pixelRatio } from '../public/js/ui/quality.js';
import { assist } from '../public/js/ui/aim.js';
import { getLevel as pageLevel, prepareLevel } from '../public/js/levels.js';
import { ROLE_TEXT, TIPS, lobbyHint, roundsText } from '../public/js/ui/copy.js';
import { CameraRig } from '../public/js/camera.js';
import { getLevel } from '../public/js/shared/level.js';
import { makeWorld, overlaps, raycast } from '../public/js/shared/physics.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { BOARD, CALL, DAMAGE, PHASE, SLAM } from '../public/js/shared/constants.js';
import { Sim } from '../public/js/shared/sim.js';
import { Boarding, boardProgress, boardsAhead, findOpening } from '../public/js/ui/boarding.js';

globalThis.navigator ??= {};
const { Game } = await import('../public/js/game.js');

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
  for (const seed of [7, 21, 99, 1234, 183, 252]) {               // the last two had a lamp post in front of Sahur
    const level = getLevel(seed), world = makeWorld(level), s = findStage(level, world);
    assert.deepEqual(s, findStage(level, world));
    assert.equal(overlaps(world, s.sahur.x, 0, s.sahur.z, 0.32, 2), null, `seed ${seed}: Sahur stands in something`);
    assert.equal(level.roomId[Math.floor(s.sahur.x * 2) + Math.floor(s.sahur.z * 2) * level.size], -1);
    const dx = s.sahur.x - s.camera.x, dz = s.sahur.z - s.camera.z, d = Math.hypot(dx, dz);
    assert.equal(raycast(world, s.camera.x, 1.45, s.camera.z, dx / d, 0, dz / d, d), null, `seed ${seed}: view blocked`);
    for (let k = 0.8; k < d - 0.8; k += 0.3) assert.equal(overlaps(world, s.camera.x + dx / d * k, 0, s.camera.z + dz / d * k, 0.3, 2), null, `seed ${seed}: something stands in front of Sahur`);
    const spots = Array.from({ length: 10 }, (_, i) => lineUp(s, i, 10));
    for (let i = 1; i < 10; i++) assert.ok(Math.hypot(spots[i].x - spots[i - 1].x, spots[i].z - spots[i - 1].z) > 0.3);
    for (let i = 0; i < 10; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) > 0.3, `${i} stands in ${j}`);
    for (const narrow of [true, false]) { const b = beside(s, narrow); assert.ok(Math.hypot(b.x - s.sahur.x, b.z - s.sahur.z) > 0.6); }
  }
});

test('captions: every line of the narrator in pieces of at most three words, nothing lost', () => {
  assert.deepEqual(pieces('Pronto? Nessuno risponde. Tragedia!'), ['Pronto?', 'Nessuno risponde.', 'Tragedia!']);
  for (const { line } of CRITTERS) {
    const list = pieces(line), bare = text => text.replace(/[^\p{L}]/gu, '');
    assert.equal(bare(list.join('')), bare(line));
    for (const piece of list) assert.ok(piece.split(' ').length <= 3 && piece.length <= 24, piece);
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
  assert.deepEqual(guessQuality({ gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', memory: 8, cores: 12 }), { low: false, step: 0, pixels: 1e6 });
  assert.deepEqual(guessQuality({ gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 770)' }), { low: false, step: 0, pixels: 1e6 });
  assert.equal(guessQuality({ gpu: 'ANGLE (Intel, Intel(R) HD Graphics 4000)' }).low, true);
  assert.deepEqual(guessQuality({ touch: true, gpu: 'Apple GPU' }), { low: true, step: 0, pixels: 1e6 });
  for (const gpu of ['Adreno (TM) 610', 'Mali-G57 MC2', 'PowerVR Rogue GE8320']) assert.deepEqual(guessQuality({ touch: true, gpu }), { low: true, step: 0, pixels: 6e5 }, gpu);
  assert.equal(guessQuality({ gpu: 'Google SwiftShader' }).step, SCALES.length - 1);
});

test('graphics: a phone never draws more pixels than its budget, nor less than one per CSS pixel at full step', () => {
  for (const [w, h, dpr] of [[375, 667, 2], [390, 844, 3], [915, 412, 2.625], [360, 640, 2]]) for (const pixels of [6e5, 1e6]) {
    const k = pixelRatio({ w, h, dpr, step: 0, touch: true, pixels });
    assert.ok(k >= 1 && k <= dpr && w * h * k * k <= pixels * 1.001, `${w}x${h}: ${k}`);
  }
});

/** Runs a pacer on a display with this refresh time and returns the gaps between the frames it lets through. */
function pace(pacer, period, seconds) {
  const drawn = [];
  for (let t = 0; t < seconds * 1000; t += period) if (pacer.due(t)) drawn.push(t);
  return drawn.slice(1).map((t, i) => t - drawn[i]).slice(-60);
}
const even = (gaps, ms) => gaps.length && gaps.every(g => Math.abs(g - ms) < 0.01);

test('frame pacing: evenly spaced frames at every rate, on 60, 90 and 120 Hz', () => {
  const HZ = n => 1000 / n;
  assert.ok(even(pace(new Pacer(true), HZ(60), 5), HZ(60)));
  assert.ok(even(pace(new Pacer(true), HZ(120), 5), HZ(60)), 'a phone does not need 120');
  assert.ok(even(pace(new Pacer(false), HZ(120), 5), HZ(120)), 'a desktop may have it');
  for (const hz of [60, 90, 120]) {
    const tired = new Pacer(true); tired.calm = true;
    assert.ok(even(pace(tired, HZ(hz), 5), HZ(30)), `battery saver at ${hz} Hz`);
  }
  const slow = new Pacer(true);
  pace(slow, HZ(60), 2);
  assert.equal(slow.slower(), true);
  assert.ok(even(pace(slow, HZ(60), 5), HZ(30)));
  assert.equal(slow.slower(), false, 'never below 30 on purpose');
  slow.retry(); assert.equal(slow.every, 1);
  slow.slower(); slow.retry(); assert.equal(slow.every, 2, 'one more chance, not one after the other');
});

test('aim assist: draws the bat to a kid in front, leaves everything else alone', () => {
  const me = { x: 0, z: 0, yaw: 0 }, at = (deg, d) => ({ x: -Math.sin(deg * Math.PI / 180) * d, z: -Math.cos(deg * Math.PI / 180) * d });
  const resting = { dt: 1 / 30, steering: false, striking: false }, striking = { ...resting, striking: true };
  assert.deepEqual(assist(me, [], striking), { slow: 1, turn: 0 });
  assert.equal(assist(me, [at(15, 2)], resting).turn, 0, 'the view never moves by itself');
  assert.ok(assist(me, [at(15, 2)], striking).turn > 0);
  assert.ok(assist(me, [at(-15, 2)], striking).turn < 0);
  assert.equal(assist(me, [at(120, 2)], striking).turn, 0, 'not behind him');
  assert.equal(assist(me, [at(10, 9)], striking).turn, 0, 'not out of reach');
  assert.ok(assist(me, [at(1, 4)], resting).slow < 0.7);
  let yaw = 0;
  for (let k = 0; k < 30; k++) yaw += assist({ ...me, yaw }, [at(14, 2)], striking).turn;
  assert.ok(Math.abs(yaw - 14 * Math.PI / 180) < 1e-6, 'arrives without swinging past');
});

test('maps: the page gets the same ones as the host, and prepares each only once', async () => {
  for (const seed of [3, 252]) {
    const [level, again] = await Promise.all([prepareLevel(seed), prepareLevel(seed)]);
    assert.equal(again, level);
    assert.deepEqual(level, getLevel(seed));
    assert.equal(pageLevel(seed), level);
  }
});

test('index.html preloads exactly the modules the game imports', () => {
  const root = fileURLToPath(new URL('../public/', import.meta.url)), found = new Set();
  const walk = file => {
    if (found.has(file)) return;
    found.add(file);
    assert.ok(existsSync(root + file), file);
    for (const [, to] of readFileSync(root + file, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) walk(path.posix.join(path.posix.dirname(file), to));
  };
  walk('js/main.js');
  const listed = [...readFileSync(`${root}index.html`, 'utf8').matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(listed.sort(), [...found].sort());
});

test('with a wall right behind, the camera climbs over the head and keeps the character in view', () => {
  const camera = { aspect: 16 / 9, fov: 66, updateProjectionMatrix() {}, position: { set(...p) { this.at = p; } }, rotation: { set() {} } };
  for (const seed of [1, 2, 4, 8]) {
    const level = getLevel(seed), world = makeWorld(level), rig = new CameraRig(camera), { x } = level.seekerSpawn, yaw = 0, z = 38.75;      // the fence is at his back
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

test('boarding: not where both walls beside the hole are gone', () => {
  const level = getLevel(3), world = makeWorld(level), [o] = getOpenings(level).filter(q => q.sides.length === 2);
  const spot = [0.8, -0.8].map(off => ({ x: o.x + (o.axis === 'x' ? 0 : off), z: o.z + (o.axis === 'x' ? off : 0), y: 0 })).find(a => !overlaps(world, a.x, 0, a.z, 0.27, 1.2) && findOpening(world, [o], a, 0, []));
  world.damage[o.sides[0]] = DAMAGE.BROKEN;
  assert.ok(findOpening(world, [o], spot, 0, []));
  world.damage[o.sides[1]] = DAMAGE.BROKEN;
  assert.equal(findOpening(world, [o], spot, 0, []), null);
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

// ---- the game itself, without a page: only the parts a rule needs are there ----------------

const silent = () => new Proxy({}, { get: (o, k) => (o[k] ??= () => {}) });
/** A Game on this map with one player. calls collects what it did: ['action', ...], ['wave'], ['ping', kind], ['banner', title]. */
function clientGame(role, S, seed = 3) {
  const calls = [], level = getLevel(seed), me = { id: 'me', role, status: 'alive', ep: 1, spot: -1, x: 20, y: 0, z: 20, yaw: 0, stunUntil: 0, noSpotUntil: 0, callReadyAt: 0, tauntReadyAt: 0, swingAt: 0, slamAt: 0, ult: 0, planks: 0, boardOp: -1 };
  Object.assign(S, { phase: PHASE.SEEKING, phaseStart: 0, phaseEnd: 1e6, seed, players: [me], events: [], boards: [], damage: [], leaderId: 'me', ...S });
  const game = Object.assign(Object.create(Game.prototype), {
    level, world: makeWorld(level), me, alive: true, now: 1000, clock: 1e5, resultsAt: 0, session: { selfId: 'me', snapshot: S, mode: 'solo', action: (...a) => calls.push(['action', ...a]), send() {} },
    input: { yaw: 0, pitch: 0, touch: false, enabled: true, read: () => ({ mx: 0, mz: 1, yaw: 0, pitch: 0 }) }, audio: silent(), rig: silent(), settings: {}, coach: silent(), boarding: silent(),
    fx: Object.assign(silent(), { callWave: () => calls.push(['wave']) }), hud: Object.assign(silent(), { banner: title => calls.push(['banner', title]), feed: text => calls.push(['feed', text]) }),
  });
  game.resetPlay();
  return { game, me, S, calls, did: type => calls.filter(c => c[0] === type) };
}

test('a knock shows its three rings once, and a second press of E after the answer does not leave the hiding place', () => {
  const call = { at: 1000, x: 20, z: 20, by: 'sahur', targets: ['me'], answered: [], failed: [], done: false }, { game, me, S, calls, did } = clientGame('hider', { call });
  me.spot = 2;
  let t = 1000;
  const until = end => { for (; t < end; t += 16) { game.now = t; game.callBeats(S, t); } };
  until(1000 + 2 * CALL.beatMs + CALL.answerFromMs + 200);
  assert.equal(did('wave').length, 1, 'fx.callWave draws all three beats itself');
  game.interact(S, me, t);
  call.answered.push('me');
  until(t + 180);
  game.interact(S, me, t);
  assert.deepEqual(did('action'), [['action', 'answer']]);
  until(t + 700);
  game.interact(S, me, t);
  assert.deepEqual(calls.at(-1), ['action', 'leave'], 'a moment later E gets out again');
});

test('the skip button leaves the results and can never start a match', () => {
  const { game, S, did } = clientGame('hider', { phase: PHASE.RESULTS });
  game.press('skip');
  S.phase = PHASE.LOBBY;
  game.press('skip');
  assert.deepEqual(did('action'), [['action', 'skip']]);
  S.phase = PHASE.RESULTS; game.resultsAt = game.clock - 100;
  game.press('skip');
  assert.equal(did('action').length, 1, 'not before the board is there to read');
});

test('caught in practice one may end the round', () => {
  const sim = { t: 5000, phaseEnd: 90000 }, { game, me, S, did } = clientGame('hider', {});
  game.session.transport = { runner: { sim } };
  game.press('skip');
  assert.equal(sim.phaseEnd, 90000, 'not while free');
  me.status = 'caught'; game.session.mode = 'online'; game.press('skip');
  assert.equal(sim.phaseEnd, 90000, 'not online');
  game.session.mode = 'solo'; game.press('skip');
  assert.deepEqual([sim.phaseEnd, did('action')], [5000, []]);
  assert.equal(S.phase, PHASE.SEEKING);
});

test('brainrots knocked down by the slam are pointed at while they lie there, the fence says that it holds', () => {
  const { game, me, S, calls, did } = clientGame('seeker', { slam: { by: 'me', x: 20, z: 20, at: 900 } });
  S.players.push({ id: 'kid', role: 'hider', status: 'alive', x: 20, z: 26 });
  game.knocked = { n: 0, until: 5000 };
  game.event({ type: 'knock', target: 'kid', t: 1000 }, S, me, 1000);
  assert.deepEqual(game.pings.map(p => [p.x, p.z, p.until]), [[20, 26, 1000 + SLAM.stunMs]]);
  assert.deepEqual(calls.at(-1), ['banner', '*1* knocked down']);
  game.actor = { x: 20, y: 0, z: 20 };
  game.event({ type: 'whiff', by: 'me' }, S, me, 1000);
  assert.equal(did('feed').length, 0, 'thin air');
  const fence = game.level.solids.find(s => s.kind === 'fence' && s.x1 < 2 && s.z1 - s.z0 > 5);
  Object.assign(game.actor, { x: fence.x1 + 0.6, z: (fence.z0 + fence.z1) / 2 }); game.world.damage.fill(DAMAGE.BROKEN);
  game.input.yaw = Math.PI / 2;
  game.event({ type: 'whiff', by: 'me' }, S, me, 1000);
  assert.deepEqual(did('feed'), [['feed', 'The fence holds']]);
});

test('whoever comes back to a round that went on alone is told so, once', () => {
  const { game, S, did } = clientGame('hider', {});
  for (const role of ['hider', 'hider', 'none', 'none']) game.noteAway(S, role);
  assert.deepEqual(did('banner'), [['banner', 'You were away *too long*']]);
  game.noteAway({ ...S, seed: 4 }, 'hider'); game.noteAway({ ...S, seed: 5 }, 'none');
  assert.equal(did('banner').length, 1, 'the end of a match is no absence');
});

test('walking keeps its speed down to three frames a second', () => {
  const speed = fps => {
    const { game, S, me } = clientGame('seeker', {}), { x, z } = game.level.seekerSpawn;
    game.world.damage.fill(DAMAGE.BROKEN);
    Object.assign(me, { x, z });
    let walked = 0, from = null;
    for (let k = 0; k <= fps; k++) {
      game.predict(S, me, 1000 + k * 1000 / fps, Math.min(1 / fps, 0.4));
      if (from) walked += Math.hypot(game.actor.x - from.x, game.actor.z - from.z);
      from = { ...game.actor };
    }
    return walked;
  };
  const want = speed(60);
  assert.ok(want > 2.5, `${want}`);
  for (const fps of [10, 5, 3]) assert.ok(Math.abs(speed(fps) - want) < 0.35, `${fps} frames: ${speed(fps)} m instead of ${want}`);
});

test('the lobby says who will be Tung Tung, and whether anybody else is there', () => {
  assert.match(lobbyHint({ solo: true, bot: false }), /take turns/);
  assert.match(lobbyHint({ solo: true, bot: true }), /hide in every round/);
  assert.notEqual(roundsText({ solo: true, bot: true }), roundsText({ solo: true, bot: false }));
  assert.match(lobbyHint({ alone: true, link: true }), /Nobody is here/);
  assert.match(lobbyHint({ link: true }), /Copy the link/);
  const sim = new Sim({ seed: 3, getLevel }), roles = [];
  sim.addPlayer('me', { name: 'me', color: 0 });
  sim.settings.seekerMode = 'bot';
  for (let k = 0; k < 2; k++) { sim.startRound(); roles.push(sim.players[0].role); }
  assert.deepEqual([roles, sim.rounds], [['hider', 'hider'], 2]);
});
