// The parts of the browser client that need no browser: snapshot interpolation, the title/lobby stage, one-time help,
// the graphics governor, the camera and boarding up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { History } from '../public/js/ui/history.js';
import { Hands } from '../public/js/ui/hands.js';
import { Taps } from '../public/js/ui/gestures.js';
import { Tap } from '../public/js/tap.js';
import { Arsenal } from '../public/js/ui/arsenal.js';
import { findStage, lineUp, beside } from '../public/js/ui/stage.js';
import { pieces } from '../public/js/ui/captions.js';
import { KIDS } from '../public/js/shared/kids-data.js';
import { Coach } from '../public/js/ui/coach.js';
import { Governor, Pacer, SCALES, guessQuality, pixelRatio } from '../public/js/ui/quality.js';
import { assist, swingAim, swingTurn } from '../public/js/ui/aim.js';
import { getLevel as pageLevel, prepareLevel } from '../public/js/levels.js';
import { ROLE_TEXT, TIPS, lobbyHint, roundsText, tipText } from '../public/js/ui/copy.js';
import { ICONS } from '../public/js/ui/icons.js';
import { CameraRig } from '../public/js/camera.js';
import { getLevel } from '../public/js/shared/level.js';
import { applyChange, createActor, floorUnder, setBoxes, stepActor, makeWorld, overlaps, raycast } from '../public/js/shared/physics.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { BLOWS, BOARD, CALL, PHASE, SLAM, STOREY_H } from '../public/js/shared/constants.js';
import { Sim } from '../public/js/shared/sim.js';
import { FloorSign } from '../public/js/ui/floors.js';
import { boardsAhead, findOpening, thingsWithin } from '../public/js/ui/target.js';
import { JOB, boxDistance, emptyBag, getBoxes } from '../public/js/shared/arms.js';
import { fakeArms } from './helpers/fake-arms.mjs';

globalThis.navigator ??= {};
const { Game } = await import('../public/js/game.js'), { Fight } = await import('../public/js/ui/fight.js');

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
  for (const seed of [1, 4, 5, 7, 9, 13, 252]) {
    const level = getLevel(seed), world = makeWorld(level), s = findStage(level, world);
    assert.deepEqual(s, findStage(level, world));
    assert.equal(overlaps(world, s.sahur.x, 0, s.sahur.z, 0.32, 2), null, `seed ${seed}: Sahur stands in something`);
    assert.equal(level.roomId[Math.floor(s.sahur.x * 2) + Math.floor(s.sahur.z * 2) * level.size], -1);
    const dx = s.sahur.x - s.camera.x, dz = s.sahur.z - s.camera.z, d = Math.hypot(dx, dz);
    assert.equal(raycast(world, s.camera.x, s.camera.y, s.camera.z, dx / d, 0, dz / d, d), null, `seed ${seed}: view blocked`);
    for (let k = 0.8; k < d - 0.8; k += 0.3) assert.equal(overlaps(world, s.camera.x + dx / d * k, 0, s.camera.z + dz / d * k, 0.3, 2), null, `seed ${seed}: something stands in front of Sahur`);
    const spots = Array.from({ length: 10 }, (_, i) => lineUp(s, i, 10));
    for (let i = 1; i < 10; i++) assert.ok(Math.hypot(spots[i].x - spots[i - 1].x, spots[i].z - spots[i - 1].z) > 0.3);
    for (let i = 0; i < 10; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) > 0.3, `${i} stands in ${j}`);
    for (const narrow of [true, false]) { const b = beside(s, narrow); assert.ok(Math.hypot(b.x - s.sahur.x, b.z - s.sahur.z) > 0.6); }
  }
});

test('captions: every line of the narrator in pieces of at most three words, nothing lost', () => {
  assert.deepEqual(pieces('Pronto? Nessuno risponde. Tragedia!'), ['Pronto?', 'Nessuno risponde.', 'Tragedia!']);
  for (const { line } of KIDS) {
    const list = pieces(line), bare = text => text.replace(/[^\p{L}]/gu, '');
    assert.equal(bare(list.join('')), bare(line));
    for (const piece of list) assert.ok(piece.split(' ').length <= 3 && piece.length <= 24, piece);
  }
});

test('the role screens stay within three short lines, for keys and for touch', () => {
  for (const { brief, touch } of Object.values(ROLE_TEXT)) for (const lines of [brief, touch.brief]) {
    assert.ok(lines.length <= 3);
    for (const [, text] of lines) assert.ok(text.length <= 44, text);
  }
  for (const id of Object.keys(TIPS)) for (const touch of [false, true]) { const text = tipText(id, touch); assert.ok(text.length <= 44, text); assert.doesNotMatch(text, /\bhold\b/i, 'nothing has to be held down'); }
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

test('aim assist: stickier near a kid in front, follows only while a thumb steers, leaves everything else alone', () => {
  const me = { x: 0, y: 3, z: 0, yaw: 0 }, at = (deg, d, y = 3) => ({ y, x: -Math.sin(deg * Math.PI / 180) * d, z: -Math.cos(deg * Math.PI / 180) * d });
  const resting = { dt: 1 / 30, steering: false }, steering = { dt: 1 / 30, steering: true };
  assert.deepEqual(assist(me, [], steering), { slow: 1, turn: 0 });
  assert.equal(assist(me, [at(8, 2)], resting).turn, 0, 'the view never moves by itself');
  assert.ok(assist(me, [at(8, 2)], steering).turn > 0);
  assert.ok(assist(me, [at(-8, 2)], steering).turn < 0);
  assert.equal(assist(me, [at(120, 2)], steering).turn, 0, 'not behind him');
  assert.equal(assist(me, [at(8, 9)], steering).turn, 0, 'not far away');
  assert.equal(assist(me, [at(8, 2, 0)], steering).turn, 0, 'not on another floor');
  assert.ok(assist(me, [at(1, 4)], resting).slow < 0.7);
});

test('maps: the page gets the same ones as the host, and prepares each only once', async () => {
  for (const seed of [3, 252]) {
    const [level, again] = await Promise.all([prepareLevel(seed), prepareLevel(seed)]);
    assert.equal(again, level);
    assert.deepEqual(level, getLevel(seed));
    assert.equal(pageLevel(seed), level);
  }
});

test('the interface only asks for pictures that exist', () => {
  let used = 0;
  for (const file of ['hud.js', 'main.js', 'game.js']) for (const [, name] of readFileSync(new URL(`../public/js/${file}`, import.meta.url), 'utf8').matchAll(/ICONS\.(\w+)/g)) { used++; assert.ok(ICONS[name], `${file}: ICONS.${name}`); }
  assert.ok(used > 8);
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
  let offered = 0, blocked = 0, upstairs = 0;
  for (const o of openings) for (const open of [false, true]) for (const along of [-0.7, 0, 0.7]) for (const off of [-1.5, -0.9, 0, 0.9, 1.5]) {
    sim.world.doors.fill(open);
    const x = o.x + (o.axis === 'x' ? along : off), z = o.z + (o.axis === 'x' ? off : along);
    if (floorUnder(sim.world, x, o.y + 0.1, z, 0.2) < o.y - 0.1 || overlaps(sim.world, x, o.y, z, 0.27, 1.2)) continue;
    sim.place(kid, x, o.y, z);
    const target = findOpening(sim.world, openings, kid, 0, []);
    if (!target) continue;
    assert.equal(target.o.storey, o.storey, 'never one on another floor');
    kid.job = 0;
    sim.act(kid, [0, 'board', target.o.index]);
    assert.equal(kid.job === JOB.BOARD ? kid.jobId : -1, target.blocked ? -1 : target.o.index, `${o.kind} ${o.index} from ${along}, ${off}`);
    target.blocked ? blocked++ : offered++; upstairs += o.storey > 0;
  }
  assert.ok(upstairs > 20, 'upstairs, too');
  assert.ok(offered > openings.length * 2 && blocked > 5, `${offered} offered, ${blocked} blocked`);
});

test('boarding: not where the wall around the hole is gone', () => {
  const level = getLevel(6), world = makeWorld(level), { ruin } = world, storey0 = getOpenings(level).filter(q => q.storey === 0);
  const [o, spot] = storey0.flatMap(q => [0.8, -0.8].map(off => [q, { x: q.x + (q.axis === 'x' ? 0 : off), z: q.z + (q.axis === 'x' ? off : 0), y: 0 }])).find(([q, a]) => !overlaps(world, a.x, 0, a.z, 0.27, 1.2) && findOpening(world, [q], a, 0, []));
  const { host, c0, c1, r0, r1 } = ruin.pieces[o.piece], dead = ruin.dead[host], take = col => { if (col >= 0 && col < dead.length) for (let row = r0; row < r1; row++) dead[col] |= 1 << row; };
  take(c0 - 1);
  assert.ok(findOpening(world, [o], spot, 0, []));
  take(c1);
  assert.equal(findOpening(world, [o], spot, 0, []), null);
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
    for (const along of [-0.8, 0, 0.8]) for (const off of [-1.8, -1.2, -0.6, 0.6, 1.2, 1.8]) for (let turn = -0.8; turn <= 0.8; turn += 0.2) {
      const x = o.x + (o.axis === 'x' ? along : off), z = o.z + (o.axis === 'x' ? off : along);
      if (floorUnder(sim.world, x, o.y + 0.1, z, 0.2) < o.y - 0.1 || overlaps(sim.world, x, o.y, z, 0.32, 2)) continue;
      sim.place(seeker, x, o.y, z);
      seeker.yaw = Math.atan2(x - o.x, z - o.z) + turn;
      const hit = sim.targetInArc(seeker)?.op === o.index, tell = boardsAhead(sim.world, seeker, seeker.yaw) === o.index;
      told += tell; hits += tell && hit; missed += hit && !tell;
    }
  }
  assert.ok(hits / told > 0.95, `${hits} of ${told} were true, ${missed} hits came without a word`);
});

test('pressed against a boarded door Sahur hits the boards, although the reticle is on the wall beside it', () => {
  const sim = new Sim({ seed: 3, getLevel }), { world } = sim; for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
  sim.settings.bots = 0; sim.act(sim.players[0], [0, 'start']); const { seeker } = sim; let n = 0, beside = 0;
  for (const o of getOpenings(sim.level)) for (const aspect of [0.46, 1.78]) for (const side of [-1, 1]) for (const along of [-0.3, 0, 0.3]) for (const skew of [-0.4, 0, 0.4]) {
    world.boards.fill(0); world.boards[o.index] = BOARD.hp;
    const yaw = (o.axis === 'x' ? (side > 0 ? 0 : Math.PI) : side * Math.PI / 2) + skew, me = createActor('seeker', o.x + (o.axis === 'x' ? along : side * 1.2), o.z + (o.axis === 'x' ? side * 1.2 : along), yaw); me.y = o.y;
    if (floorUnder(world, me.x, o.y + 0.1, me.z, 0.2) < o.y - 0.1 || overlaps(world, me.x, o.y, me.z, 0.32, 2)) continue;
    for (let i = 0; i < 40; i++) stepActor(world, me, { mx: 0, mz: 1, yaw, sprint: true }, 1 / 60);           // runs until the boards stop him
    const rig = new CameraRig({ aspect, fov: 66, position: { set(x, y, z) { Object.assign(this, { x, y, z }); } }, rotation: { set() {} }, updateProjectionMatrix() {} }, { reducedMotion: true }); for (let i = 0; i < 40; i++) rig.follow(world, me, 'seeker', yaw, 0, 1 / 60, {});
    if (boardsAhead(world, me, yaw) !== o.index) continue;
    const { position: p } = rig.camera, dir = { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) }, point = { copy() { return { sub: () => p }; } };
    const aim = Game.prototype.aim.call({ world, actor: me, input: { yaw }, rig: { pitch: 0 }, point, bent: null, camera: { position: p, getWorldDirection: () => dir } });
    sim.place(seeker, me.x, me.y, me.z); seeker.yaw = yaw + aim.turn; seeker.pitch = aim.pitch; const hit = sim.targetInArc(seeker); n++; assert.equal(hit?.op, o.index, `opening ${o.index}, side ${side}, ${along} beside its middle, turned ${skew}`);
    seeker.yaw = yaw + swingTurn(world, me, yaw, { x: p.x, y: p.y, z: p.z, dir }); beside += sim.targetInArc(seeker)?.op !== o.index;
  }
  assert.ok(n > 300 && beside > 50, `${n} places, the reticle alone would miss at ${beside}`);
});

// ---- the game itself, without a page: only the parts a rule needs are there ----------------

const silent = () => new Proxy({}, { get: (o, k) => (o[k] ??= () => {}) });
/** A Game on this map with one player. calls collects what it did: ['action', ...], ['wave'], ['ping', kind], ['banner', title]. */
function clientGame(role, S, seed = 3) {
  const calls = [], level = getLevel(seed), me = { id: 'me', role, status: 'alive', ep: 1, spot: -1, x: 20, y: 0, z: 20, yaw: 0, stunUntil: 0, noSpotUntil: 0, callReadyAt: 0, tauntReadyAt: 0, swingAt: 0, slamAt: 0, ult: 0, planks: 0, job: 0, jobId: -1, jobAt: 0, bag: emptyBag(), ack: 0, useReadyAt: 0, shotAt: 0, found: 1, stunKind: 0, stunDir: 0, air: false };
  const arms = fakeArms(level, { t: 1000 });
  Object.assign(S, { things: [], opened: arms.opened.map(() => false), wood: { ...arms.wood, hp: 44, falls: 0, guardUntil: 0, joltUntil: 0, holdUntil: 0, blindUntil: 0, dragUntil: 0, foot: false }, phase: PHASE.SEEKING, phaseStart: 0, phaseEnd: 1e6, seed, players: [me], events: [], boards: new Uint8Array(0), log: [], leaderId: 'me', ...S });
  const game = Object.assign(Object.create(Game.prototype), {
    level, world: makeWorld(level), me, alive: true, now: 1000, clock: 1e5, resultsAt: 0, session: { selfId: 'me', snapshot: S, mode: 'solo', action: (...a) => calls.push(['action', ...a]), send() {} },
    input: { yaw: 0, pitch: 0, touch: false, enabled: true, taps: new Taps(), read: () => ({ mx: 0, mz: 1, yaw: 0, pitch: 0 }) }, audio: silent(), rig: silent(), settings: {}, coach: silent(),
    fx: Object.assign(silent(), { callWave: () => calls.push(['wave']) }), hud: Object.assign(silent(), { banner: title => calls.push(['banner', title]), feed: text => calls.push(['feed', text]) }),
  });
  game.sign = new FloorSign(); game.tremor = { alarm: false, falling: false, reset() {}, at: () => ({ x: 0, y: 0, z: 0 }), struck() {}, update() {} };
  game.hands = new Hands((...a) => game.session.action(...a)); game.arsenal = new Arsenal((...a) => game.session.action(...a)); game.fight = Object.assign(Object.create(Fight.prototype), { game }); game.tap = new Tap(game);
  game.resetPlay();
  game.arsenal.sync(me, 1000);
  return { game, me, S, calls, did: type => calls.filter(c => c[0] === type) };
}

test('a knock shows its three rings once, and a second press of E after the answer does not leave the hiding place', () => {
  const call = { at: 1000, x: 20, y: 0, z: 20, by: 'sahur', targets: ['me'], answered: [], failed: [], done: false }, { game, me, S, calls, did } = clientGame('hider', { call });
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

test('while the floor gives way nobody is told to hide on it, only how to get off', () => {
  const { game, me, S } = clientGame('hider', {}); Object.assign(game, { hasMoved: true, rail: null, opening: null });
  const hint = spot => game.hint(S, me, spot, null, 9000); game.input.touch = false;
  game.tap.things = [{ kind: 'spot', id: 0, act: ['enter', 0] }]; assert.match(hint().text, /^Hide /); game.tremor.alarm = true; assert.equal(hint(), null);
  game.tap.things = [{ kind: 'door', id: 0, act: ['door', 0] }]; assert.equal(hint().text, 'Open the door'); assert.equal(hint(game.level.spots[0]).text, 'Get out');
  me.role = 'seeker'; assert.equal(hint().text, 'Open the door, or just run');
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
  game.session.transport = { runner: { sim, endRound() { sim.phaseEnd = sim.t; } } };
  game.press('skip');
  assert.equal(sim.phaseEnd, 90000, 'not while free');
  me.status = 'caught'; game.session.mode = 'online'; game.press('skip');
  assert.equal(sim.phaseEnd, 90000, 'not online');
  game.session.mode = 'solo'; game.press('skip');
  assert.deepEqual([sim.phaseEnd, did('action')], [5000, []]);
  assert.equal(S.phase, PHASE.SEEKING);
});

test('kids knocked down by the slam are pointed at while they lie there, the fence says that it holds', () => {
  const { game, me, S, calls, did } = clientGame('seeker', { slam: { by: 'me', x: 20, y: 0, z: 20, at: 900 } });
  S.players.push({ id: 'kid', role: 'hider', status: 'alive', x: 20, y: 0, z: 26 });
  game.knocked = { n: 0, until: 5000 };
  game.event({ type: 'knock', target: 'kid', t: 1000 }, S, me, 1000);
  assert.deepEqual(game.pings.map(p => [p.x, p.z, p.until]), [[20, 26, 1000 + SLAM.stunMs]]);
  assert.deepEqual(calls.at(-1), ['banner', '*1* knocked down']);
  game.actor = { x: 20, y: 0, z: 20 };
  game.event({ type: 'whiff', by: 'me' }, S, me, 1000);
  assert.equal(did('feed').length, 0, 'thin air');
  const fence = game.level.solids.find(s => s.kind === 'fence' && s.x1 < 2 && s.z1 - s.z0 > 5);
  Object.assign(game.actor, { x: fence.x1 + 0.6, z: (fence.z0 + fence.z1) / 2 });
  game.world.ruin.pieces.filter(p => p.kind === 'hedge').forEach(p => setBoxes(game.world, p.id, []));
  game.swing.yaw = Math.PI / 2;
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
    for (const p of game.world.ruin.pieces) setBoxes(game.world, p.id, []);
    game.world.level = { ...game.level, floor: new Uint8Array(game.level.floor.length) };      // no pond to wade through on the way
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
  assert.match(lobbyHint({ solo: true, bot: true }), /You defend/);
  assert.notEqual(roundsText({ solo: true, bot: true }), roundsText({ solo: true, bot: false }));
  assert.match(lobbyHint({ alone: true, link: true }), /Nobody is here/);
  assert.match(lobbyHint({ link: true }), /Copy the link/);
  const sim = new Sim({ seed: 3, getLevel }), roles = [];
  sim.addPlayer('me', { name: 'me', color: 0 });
  sim.settings.seekerMode = 'bot';
  for (let k = 0; k < 2; k++) { sim.startRound(); roles.push(sim.players[0].role); }
  assert.deepEqual([roles, sim.rounds], [['hider', 'hider'], 2]);
});

// ---- several floors -------------------------------------------------------------------------

/** Every place on storey k where a body can stand, on a grid. */
function* places(world, k, step = 1.5) {
  for (let x = 1; x < 39; x += step) for (let z = 1; z < 39; z += step) {
    const y = k * STOREY_H;
    if (Math.abs(floorUnder(world, x, y + 0.1, z, 0.2) - y) < 0.01 && !overlaps(world, x, y, z, 0.3, 1.9)) yield { x, y, z };
  }
}

test('nothing on another floor is a target, a prompt or a pin', () => {
  let targets = 0, pins = 0;
  for (const seed of [1, 4, 7]) {
    const { game, me, S } = clientGame('hider', {}, seed), { level } = game;
    S.phase = PHASE.HIDING; me.planks = 3;
    game.spotPiece = new Map(game.world.ruin.pieces.filter(b => b.spot >= 0).map(b => [b.spot, b.id]));
    game.doorPiece = new Map(game.world.ruin.pieces.filter(b => b.door >= 0).map(b => [b.door, b.id]));
    game.openings = getOpenings(level); game.doorOpening = new Map(game.openings.filter(o => o.door >= 0).map(o => [o.door, o.index]));
    game.world.boards = new Uint8Array(game.openings.length);
    for (let k = 0; k < level.storeys; k++) for (const p of places(game.world, k)) {
      game.actor = { ...p };
      for (const yaw of [0, 2, 4]) {
        game.input.yaw = yaw;
        const lists = { enter: level.spots, door: level.doors, search: getBoxes(level), board: game.openings };
        for (const { act: [type, id] } of thingsWithin(game.world, S, p, yaw, [], { me, t: 1000 })) { targets++; assert.equal(lists[type][id].storey, k, `seed ${seed}: ${type} ${id} from storey ${k}`); }
      }
      for (const { s } of game.nearSpots(S, me, 1000)) { pins++; assert.equal(s.storey, k); }
    }
  }
  assert.ok(targets > 200 && pins > 500, `${targets} ${pins}`);
});

test('what the client offers as a hiding place upstairs, the host accepts', () => {
  const sim = new Sim({ seed: 4, getLevel });
  for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
  sim.settings.bots = 0;
  sim.act(sim.players[0], [0, 'start']);
  const kid = sim.players.find(p => p.role === 'hider'), { game, me, S } = clientGame('hider', {}, 4);
  Object.assign(game, { world: sim.world, spotPiece: new Map(sim.pieces.filter(b => b.spot >= 0).map(b => [b.spot, b.id])), doorPiece: new Map(), doorOpening: new Map() });
  game.level = { ...game.level, doors: [] };
  let n = 0;
  for (const spot of sim.level.spots.filter(s => s.storey > 0)) {
    sim.place(kid, spot.exit.x, spot.y, spot.exit.z);
    game.actor = { x: kid.x, y: kid.y, z: kid.z }; game.input.yaw = Math.atan2(-(spot.x - kid.x), -(spot.z - kid.z));
    const { hide } = thingsWithin(game.world, { ...S, boards: sim.world.boards }, game.actor, game.input.yaw, [], { me, t: 1000 }).find(c => c.hide?.[1] === spot.id) ?? {};
    assert.ok(hide, `nothing at ${spot.type} ${spot.id}`);
    sim.act(kid, [0, ...hide]);
    assert.equal(kid.spot, spot.id); n++;
    sim.act(kid, [0, 'leave']); kid.spot = -1; kid.noSpotUntil = 0;
  }
  assert.ok(n >= 3);
});

test('pointers: the same floor ahead needs none, another floor always has one, straight above goes to the edge', () => {
  const { game } = clientGame('seeker', {}), out = [];
  const camera = { position: { x: 20, y: 1.7, z: 20 } };
  Object.assign(game, { camera, w: 800, h: 600, focus: { x: 20, y: 0, z: 20 }, point: {}, guides: [], signs: [] });
  game.rig = { yaw: 0 }; game.hud = { updateRing() {}, updateCross() {}, updateStairs() {}, updateMarkers() {}, updateSigns() {}, updatePointers: list => out.push(list) };
  const at = (x, y, z) => { game.pings = []; game.ping({ x, y, z, kind: 'step', color: '#fff', ms: 900 }); game.follow(1000); return out.at(-1)[0]; };
  assert.equal(at(20, 0, 12), undefined, 'ahead');
  assert.ok(Math.abs(at(28, 0, 20).angle) > 1, 'to the side');
  assert.deepEqual([at(20, 3, 12).dl, at(20, 3, 12).over], [1, false]);
  assert.deepEqual([at(21, 3, 19).dl, at(21, 3, 19).over], [1, true]);
  assert.equal(at(21, 6, 19).dl, 2);
});

test('the wave: a prompt on his floor and close above him, none below him', () => {
  const { game, me, S } = clientGame('hider', {}), slammer = { id: 'he', role: 'seeker', x: 20, y: 3, z: 20, slamAt: 900 };
  S.players.push(slammer); S.slam = null;
  const at = (x, y) => { game.actor = { x, y, z: 20 }; return game.waveFor(S, me, 1000); };
  assert.ok(at(26, 3)); assert.equal(at(26, 3).dl, 0);
  assert.equal(at(20, 0), null, 'under him the ceiling rattles, nothing more');
  assert.ok(at(23, 6)); assert.equal(at(26, 6), null, 'far away on the floor above');
  assert.match(game.callout(me, null, at(23, 6), 1000).title, /below/);
});

test('the bat goes where the reticle is: walls level, floors and ceilings steep, whatever the host needs', () => {
  const level = getLevel(1), world = makeWorld(level);
  let ceiling = 0, floor = 0, wall = 0;
  for (const p of places(world, 1, 2)) for (const yaw of [0, 1.6, 3.1, 4.7]) for (const pitch of [-1, -0.6, -0.1, 0.2, 0.6, 1]) {
    const cp = Math.cos(pitch), dir = { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }, cam = { x: p.x, y: p.y + 1.7, z: p.z, dir }, hit = raycast(world, cam.x, cam.y, cam.z, dir.x, dir.y, dir.z, 8, { skip: 'rail' }), a = swingAim(world, p, pitch, cam);
    assert.ok(Math.abs(a.pitch) <= 0.6 || Math.abs(a.pitch) >= 0.75, 'clearly one or the other');
    if (hit?.solid.kind === 'wall') { wall++; assert.ok(Math.abs(a.pitch) <= 0.6); }
    if (a.surface === 'ceiling') { ceiling++; assert.ok(a.pitch > 0.7); }
    if (a.surface === 'floor') { floor++; assert.ok(a.pitch < -0.7); }
  }
  assert.ok(ceiling > 20 && floor > 20 && wall > 20, `${ceiling} ${floor} ${wall}`);
  const yard = swingAim(world, { ...level.seekerSpawn, y: 0 }, -1, { ...level.seekerSpawn, y: 1.7, dir: { x: 0, y: -Math.sin(1), z: -Math.cos(1) } });
  assert.deepEqual(yard, { pitch: -0.6, surface: null }, 'the ground does not break');
});

test('close to a wall Sahur turns the bat to the point under the reticle, not beside it', () => {
  const world = makeWorld(getLevel(1)); let n = 0, turned = 0;
  for (const p of places(world, 1, 2)) for (const yaw of [0, 1.6, 3.1, 4.7]) {
    const rig = new CameraRig({ aspect: 0.46, fov: 66, position: { set(x, y, z) { this.at = { x, y, z }; } }, rotation: { set() {} }, updateProjectionMatrix() {} }, { reducedMotion: true });
    for (let i = 0; i < 40; i++) rig.follow(world, p, 'seeker', yaw, 0, 1 / 60, {});
    const at = rig.camera.position.at, dir = { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) }, hit = raycast(world, at.x, at.y, at.z, dir.x, 0, dir.z, 8, { skip: 'rail' }), turn = swingTurn(world, p, yaw, { ...at, dir });
    assert.ok(Math.abs(turn) <= 0.95); if (!hit) continue;
    const x = at.x + dir.x * hit.dist - p.x, z = at.z + dir.z * hit.dist - p.z, d = Math.hypot(x, z); if (d > 1.7 || d < 0.6) continue;
    const off = Math.atan2(-x, -z) - yaw - turn; n++; turned += Math.abs(turn) > 0.03; assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.02, `${off}`);
  }
  assert.ok(n > 5 && turned > 5, `${n} ${turned}`);
});

test('a blow at the reticle breaks the floor upstairs, and the ceiling from below', () => {
  for (const [k, pitch] of [[1, -0.7], [0, 0.7]]) {
    let tried = 0, hits = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {   // one house may have few rooms with that much free floor
      const sim = new Sim({ seed, getLevel });
      for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
      sim.settings.bots = 0; sim.act(sim.players[0], [0, 'start']); sim.startSeeking();
      const { seeker } = sim, kid = sim.players.find(p => p.role === 'hider');
      for (const p of places(sim.world, k, 2.5)) for (const yaw of [0, 1.6, 3.1, 4.7]) {
        const cp = Math.cos(pitch), aim = swingAim(sim.world, p, pitch, { x: p.x, y: p.y + 1.7, z: p.z, dir: { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp } });
        if (!aim.surface) continue;
        sim.place(kid, 1, 0, 1); sim.place(seeker, p.x, p.y, p.z); Object.assign(seeker, { yaw, pitch: aim.pitch });
        const t = sim.targetInArc(seeker); assert.ok(t, 'never thin air'); tried++; hits += t?.piece.kind === 'slab';
      }
    }
    assert.ok(tried > 60 && hits / tried > 0.55, `storey ${k}: ${hits} of ${tried}`);              // the rest hits furniture, doors or rails standing in between; over 24 houses 60 % for the ceiling, 63 % for the floor
  }
});

test('whoever keeps smacking the floor in front of him falls through it when he walks on', () => {
  for (const pitch of [-0.7, -0.9, -1.2]) {
    let fell = 0, tried = 0;
    for (const seed of [1, 2, 3, 4]) {
    const house = makeWorld(getLevel(seed)), all = [...places(house, 1, 0.75)].filter(p => house.level.roomId[Math.floor(p.x * 2) + Math.floor(p.z * 2) * 80 + 6400] >= 0 && Math.abs(floorUnder(house, p.x, 3.1, p.z, 0.6) - 3) < 0.01 && !overlaps(house, p.x, 3, p.z, 1.2, 1.9))
      .filter(p => raycast(house, p.x, 4.7, p.z, -Math.sin(0.5) * Math.cos(pitch), Math.sin(pitch), -Math.cos(0.5) * Math.cos(pitch), 8, {})?.solid.kind === 'slab').filter((_, i) => i % 2 === 0);     // he has the floor before him, not a wall or a desk
    tried += all.length;
    for (const p of all) {
      const sim = new Sim({ seed, getLevel }), yaw = 0.5, cp = Math.cos(pitch);
      for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
      sim.settings.bots = 0; sim.act(sim.players[0], [0, 'start']); sim.startSeeking();
      const { seeker } = sim; sim.place(sim.players.find(q => q.role === 'hider'), 1, 0, 1); sim.catchHider = () => {}; sim.sample = q => q;
      for (let n = 0; n < BLOWS.joist + 2; n++) {
        sim.place(seeker, p.x, p.y, p.z);
        Object.assign(seeker, { yaw, pitch: swingAim(sim.world, p, pitch, { x: p.x, y: p.y + 1.7, z: p.z, dir: { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp } }).pitch });
        sim.strike(seeker, { rewind: 0 });
      }
      const a = createActor('seeker', p.x, p.z, yaw); a.y = p.y;
      for (let i = 0; i < 90; i++) stepActor(sim.world, a, { mx: 0, mz: 1, yaw, pitch: 0, sprint: false, jump: false, crouch: false }, 1 / 30, {});
      fell += a.y < 1.5;
    }
    }
    assert.ok(tried >= 5 && fell / tried > 0.9, `${pitch}: ${fell} of ${tried}`);
  }
});

test('a round begins with a view of furniture or of the room, hardly ever with the nose at a wall', () => {
  let n = 0, wall = 0, seen = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const { game, S } = clientGame('hider', { phase: PHASE.HIDING }, seed);
    for (const at of game.level.hiderSpawns) {
      const yaw = game.firstLook(S, at), hit = raycast(game.world, at.x, at.y + 1.1, at.z, -Math.sin(yaw ?? at.yaw), 0, -Math.cos(yaw ?? at.yaw), 8);
      n++; seen += yaw !== null;
      if (hit?.dist < 1.2 && !(hit.solid.prop >= 0)) wall++;
    }
  }
  assert.ok(wall <= n * 0.03, `${wall} of ${n} before a wall`);
  assert.ok(seen > n * 0.3, `${seen} of ${n} at furniture`);
});

test('until the first find he is sent to the furniture; the lines say what E and B do, on a phone only what no sign says', () => {
  const { game, me, S } = clientGame('hider', { phase: PHASE.HIDING }), door = { kind: 'door', id: 0, act: ['door', 0] }, plank = { kind: 'plank', id: 0, act: ['board', 0] }, bed = { kind: 'box', id: 3, act: ['search', 3], hide: ['enter', 0], name: 'bed' };
  const texts = (things, touch = false) => { Object.assign(game, { rookie: !me.found, hasMoved: true, rail: null }); game.tap.things = things; game.input.touch = touch; game.hud.cardOpen = false; return game.hints(S, me, null, null, 9000).map(q => q.text); };
  Object.assign(me, { found: false, planks: 3 }); game.actor = createActor('hider', 20, 20); game.guides = [{ first: true }];
  for (const touch of [false, true]) assert.deepEqual(texts([], touch), ['Go to the magnifying glass']);
  assert.deepEqual(texts([door]), ['Open the door']);
  assert.deepEqual(texts([bed]), ['Search the bed, twice to hide']);
  assert.deepEqual(texts([bed], true), [], 'the sign says it');
  me.found = true;
  assert.deepEqual(texts([door, plank]), ['Open the door', 'Nail it shut (3 left)']);
});

test('signs in the world are placed by `translate`, and what makes them pulse does not touch that or their tilt', () => {
  const css = readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8'), name = /\.marker\.first \{[^}]*animation: (\w+)/.exec(css)[1], frames = new RegExp(`@keyframes ${name} \\{([^}]*)\\}`).exec(css)[1];
  assert.ok(!/trans(form|late)/.test(frames), frames);
  assert.match(readFileSync(new URL('../public/js/hud.js', import.meta.url), 'utf8'), /style\.translate = `\$\{m\.x/);
});

test('every noise the host sends has a picture for the arrow that points at it', async () => {
  const { PING_ICON } = await import('../public/js/hud.js'), { NOISES } = await import('../public/js/shared/protocol.js');
  for (const kind of NOISES) assert.ok(ICONS[PING_ICON[kind]], kind);
});

test('the ring over a job lies on no text and no button, and goes no farther than it must', async () => {
  const { Hud } = await import('../public/js/hud.js'), box = (left, top, right, bottom) => ({ left, top, right, bottom }), clear = (w, h, blocks, x, y) => Hud.prototype.clear.call({ w, h, blocks, blocksAt: performance.now() }, x, y, 60);
  assert.deepEqual(clear(844, 390, [], 400, 200), { x: 400, y: 200 });
  const blocks = [box(250, 90, 594, 170), box(680, 200, 832, 378)];
  for (const [x, y] of [[422, 150], [700, 240], [422, 200], [640, 160]]) {
    const q = clear(844, 390, blocks, x, y);
    for (const b of blocks) assert.ok(q.x + 60 <= b.left || q.x - 60 >= b.right || q.y + 68 <= b.top || q.y - 43 >= b.bottom, `${x} ${y} -> ${q.x} ${q.y}`);
    assert.ok(q.x >= 60 && q.x <= 784 && q.y >= 43 && q.y <= 322 && Math.hypot(q.x - x, q.y - y) < 200, `${x} ${y} -> ${q.x} ${q.y}`);
  }
});
