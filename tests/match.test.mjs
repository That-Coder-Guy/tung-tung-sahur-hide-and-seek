// Whole matches at high speed on generated maps: bots only, and a client that plays through a slow, lossy connection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ARMS, ITEM, JOLT, yawOf } from '../public/js/shared/arms.js';
import { performance } from 'node:perf_hooks';
import { Sim, moveMods } from '../public/js/shared/sim.js';
import { encodeSnapshot, decodeSnapshot, encodeClient, decodeClient, SNAPSHOT_MAX_BYTES, CLIENT_MAX_BYTES, MAX_ACTIONS } from '../public/js/shared/protocol.js';
import { createActor, stepActor, makeWorld, overlaps, applyChange } from '../public/js/shared/physics.js';
import { BotBrain } from '../public/js/shared/bots.js';
import { generateLevel } from '../public/js/shared/level.js';
import { WORLD, ROLE, SLAM, BOARD, rng } from '../public/js/shared/constants.js';

const levels = new Map();                                 // the tests share maps: generating them is the slow part
const getLevel = seed => levels.get(seed) ?? levels.set(seed, generateLevel(seed)).get(seed);
const STEP = 33;                                          // what HostRunner uses
const NEXT = { lobby: ['hiding'], hiding: ['seeking', 'results'], seeking: ['results'], results: ['hiding', 'lobby'] };
const through = o => JSON.parse(JSON.stringify(o));

/** Checks what must hold after every single step. */
class Referee {
  constructor(sim) { this.sim = sim; this.phase = sim.phase; this.eventId = sim.eventId; this.t = sim.t; this.kinds = {}; this.maxBytes = 0; this.steps = 0; this.ms = 0; }
  step() {
    const { sim } = this, before = performance.now();
    sim.step(STEP);
    this.ms += performance.now() - before;
    this.steps++;
    assert.ok(sim.t > this.t);
    this.t = sim.t;
    if (sim.phase !== this.phase) {
      assert.ok(NEXT[this.phase].includes(sim.phase), `${this.phase} -> ${sim.phase}`);
      this.phase = sim.phase;
    }
    let last = this.eventId;
    for (const e of sim.log) {
      if (e.id <= this.eventId) continue;
      assert.ok(e.id > last, 'event ids increase');
      last = e.id;
      this.kinds[e.type] = (this.kinds[e.type] ?? 0) + 1;
    }
    this.eventId = sim.eventId;
    const active = sim.phase === 'hiding' || sim.phase === 'seeking', taken = new Set();
    if (this.round !== `${sim.seed}/${sim.phase === 'lobby'}`) { this.round = `${sim.seed}/${sim.phase === 'lobby'}`; this.impacts = 0; }
    assert.ok(sim.world.ruin.log.length >= this.impacts, 'nothing repairs itself');
    this.impacts = sim.world.ruin.log.length;
    assert.ok(sim.openings.every(o => sim.world.boards[o.index] <= BOARD.hp && (!sim.world.boards[o.index] || o.door < 0 || !sim.world.doors[o.door] || sim.isBroken(o.piece))), 'doors are shut behind boards');
    if (active) {
      const seekers = sim.players.filter(p => p.role === 'seeker');
      assert.deepEqual(seekers.map(p => p.id), [sim.seekerId]);
      assert.equal(sim.players.filter(p => p.role === 'hider').length + sim.players.filter(p => p.role === 'none').length, sim.players.length - 1);
    }
    for (const p of sim.players) {
      assert.ok([p.x, p.y, p.z, p.yaw, p.pitch].every(Number.isFinite), `${p.id} has a position`);
      assert.ok(p.x > 0 && p.z > 0 && p.x < WORLD && p.z < WORLD && p.y > -0.1 && p.y < 10, `${p.id} is on the map: ${p.x} ${p.y} ${p.z}`);
      assert.ok(p.planks >= 0 && p.planks <= BOARD.perRound && (!p.job || (active && p.role === 'hider' && p.status === 'alive' && p.spot < 0)), `${p.id} may hammer`);
      assert.ok(p.breath >= 0 && p.breath <= 1 && p.score >= p.roundScore && Number.isInteger(p.score));
      if (p.spot >= 0) {
        assert.ok(!taken.has(p.spot), 'one hider per spot');
        taken.add(p.spot);
        assert.ok(p.status === 'alive' && p.role === 'hider' && sim.level.spots[p.spot]);
        assert.ok(!sim.isBroken(sim.spotPiece[p.spot]), 'nobody sits in a smashed spot');
      }
    }
    if (this.steps % 10 === 0) {
      const encoded = encodeSnapshot(sim.snapshot()), size = Buffer.byteLength(JSON.stringify(encoded));
      this.maxBytes = Math.max(this.maxBytes, size);
      assert.ok(size <= SNAPSHOT_MAX_BYTES, `${size} bytes`);
      assert.ok(decodeSnapshot(through(encoded)));
    }
  }
}

const happened = {};                                      // in all three matches: one alone may well go by without a bonk or a searched hiding place
for (const [seed, seekerMode, bots] of [[11, 'rotate', 9], [2025, 'bot', 5], [777, 'bot', 9]]) {
  test(`bot match on seed ${seed}: ${bots} bots, two rounds, back to the lobby`, () => {
    const sim = new Sim({ seed, getLevel });
    Object.assign(sim.settings, { bots, seekerMode, rounds: 2, hideSec: 25, seekSec: 120 });
    sim.syncBots();
    sim.startMatch();
    const ref = new Referee(sim), travelled = new Map(), results = [];
    let prev = sim.phase, huntT = 0;
    while (sim.phase !== 'lobby') {
      const old = new Map(sim.players.map(p => [p.id, [p.x, p.z]]));
      ref.step();
      for (const p of sim.players) { const [x, z] = old.get(p.id) ?? [p.x, p.z]; travelled.set(p.id, (travelled.get(p.id) ?? 0) + Math.min(1, Math.hypot(p.x - x, p.z - z))); }
      if (sim.phase === 'seeking' && prev !== 'seeking') huntT = sim.t;
      if (sim.phase === 'results' && prev !== 'results') results.push(`${sim.results.reason} after ${Math.round((sim.t - huntT) / 1000)} s, ${sim.players.filter(p => p.status === 'caught').length} caught`);
      prev = sim.phase;
      assert.ok(sim.t < 400000, 'the match ends');
    }
    assert.equal(results.length, 2);
    assert.ok([...travelled.values()].every(d => d > 10), 'every bot moves about');
    assert.ok(['swing', 'door', 'enter', 'break'].every(k => ref.kinds[k] > 0), JSON.stringify(ref.kinds));
    for (const [kind, n] of Object.entries(ref.kinds)) happened[kind] = (happened[kind] ?? 0) + n;
    const avg = ref.ms / ref.steps;
    console.log(`seed ${seed}: ${results.join(' | ')}; step ${avg.toFixed(3)} ms, snapshot <= ${ref.maxBytes} B; ${JSON.stringify(ref.kinds)}`);
    assert.ok(avg < 3, `${avg} ms per step`);
  });
}
test('and between them the bots searched hiding places, bonked, trapped and shot', () => {
  assert.ok(['search', 'hit', 'snap', 'loot', 'set', 'boardUp'].every(k => happened[k] > 0), JSON.stringify(happened));
});

const TUMBLES = [[SLAM.knockOut, SLAM.knockUp], [4, 3.2], [ARMS[ITEM.SHOTGUN].kick, 1.5]];        // by stunKind: how a kid is thrown
/** A client as the browser runs it: predicts its own movement, sees the past, resends actions until they are acked. */
class RemotePlayer {
  constructor(id, sim, { delayMs, loss, rand }) {
    Object.assign(this, { id, sim, delayMs, loss, rand, down: [], up: [], S: null, actor: null, queue: [], seq: 0, seen: 0, ep: -1, corrections: 0, moves: 0 });
    this.brain = new BotBrain(id, 4711);
  }
  /** One frame of dt ms. Host time is only used to time the simulated network. */
  frame(dt) {
    const now = this.sim.t, arrive = list => { let got = null; while (list.length && list[0].at <= now) got = list.shift().data; return got; };
    if (this.rand() > this.loss) this.down.push({ at: now + this.delayMs * (0.7 + 0.6 * this.rand()), data: JSON.stringify(encodeSnapshot(this.sim.snapshot())) });
    const news = arrive(this.down);
    if (news) this.receive(decodeSnapshot(JSON.parse(news)));
    if (this.S) this.play(dt);
    const cs = arrive(this.up);
    if (cs) this.sim.clientState(this.id, decodeClient(JSON.parse(cs)));
  }
  receive(S) {
    if (this.S && S.t <= this.S.t) return;
    const me = S.players.find(p => p.id === this.id), role = me.role === 'seeker' ? 'seeker' : 'hider';
    if (S.seed !== this.level?.seed) { this.level = getLevel(S.seed); this.world = makeWorld(this.level); }
    this.world.doors = S.doors;
    applyChange(this.world, this.world.ruin.sync(S.log));
    this.world.boards.set(S.boards);
    if (me.ep !== this.ep) {
      const old = this.S?.players.find(p => p.id === this.id);
      if (old && old.spot === me.spot && old.status === me.status && old.role === me.role && S.phase === this.S.phase) this.corrections++;
      this.actor = Object.assign(createActor(role, me.x, me.z, me.yaw), { y: me.y });
      this.ep = me.ep;
    }
    const thrown = (dir, v, up) => Object.assign(this.actor, { vx: -Math.sin(yawOf(dir)) * v, vz: -Math.cos(yawOf(dir)) * v, vy: up, grounded: false });
    if (me.stunUntil > (this.stunUntil ?? 0) && me.stunKind < TUMBLES.length) thrown(me.stunDir, ...TUMBLES[me.stunKind]);        // knocked down: the client launches itself
    if (this.S && role === 'seeker' && S.wood.jolt.n !== this.S.wood.jolt.n) { const { v, up } = JOLT[S.wood.jolt.kind]; thrown(S.wood.jolt.dir, v, up); }
    this.stunUntil = me.stunUntil;
    this.queue = this.queue.filter(a => a[0] > me.ack);
    this.S = S;
    this.t = S.t;
  }
  play(dt) {
    this.t += dt;
    const { S, actor: a } = this, me = S.players.find(p => p.id === this.id);
    if (me.status !== 'alive' || (S.phase !== 'hiding' && S.phase !== 'seeking')) return this.send(me);
    const self = { ...me, actor: a }, events = S.events.filter(e => e.id > this.seen);
    this.seen = Math.max(this.seen, S.eid);
    const { input, actions } = this.brain.think({
      t: this.t, world: this.world, level: this.level, self, phase: S.phase, phaseEnd: S.phaseEnd, players: S.players, events, slam: S.slam,
      spotsTaken: new Set(S.players.filter(p => p.spot >= 0).map(p => p.spot)), call: S.call,
      things: S.things, opened: S.opened, wood: S.wood, seekerId: S.seekerId,
    }, dt);
    const { x, z } = a;
    stepActor(this.world, a, input, dt / 1000, moveMods(S, me, this.t));
    this.moves += Math.hypot(a.x - x, a.z - z);
    for (const act of actions) this.queue.push([++this.seq, ...act]);
    this.send(me);
  }
  send(me) {
    const { actor: a } = this;
    const data = JSON.stringify(encodeClient({ name: 'Remote', color: me.color, ep: this.ep, x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: a.pitch, crouch: a.crouch, sprint: a.sprinting,
      air: !a.grounded, moving: a.moving, t: this.t, actions: this.queue.slice(0, MAX_ACTIONS) }));
    assert.ok(Buffer.byteLength(data) <= CLIENT_MAX_BYTES);
    if (this.rand() > this.loss) this.up.push({ at: this.sim.t + this.delayMs * (0.7 + 0.6 * this.rand()), data });
  }
}

test('a remote player on a 120 ms, 20 % loss link plays both roles without being rubber-banded', () => {
  const sim = new Sim({ seed: 11, getLevel });
  sim.addPlayer('remote', { name: 'Remote', color: 2 });
  sim.settings = { ...sim.settings, bots: 5, rounds: 2, hideSec: 20, seekSec: 100 };
  sim.syncBots();
  const player = new RemotePlayer('remote', sim, { delayMs: 60, loss: 0.2, rand: rng(3) });
  const ref = new Referee(sim), roles = [], did = {};
  player.queue.push([++player.seq, 'start']);
  for (let i = 0; i < 12000 && !(roles.length === 2 && sim.phase === 'lobby'); i++) {
    const from = sim.eventId;
    ref.step();
    player.frame(STEP);
    for (const e of sim.log) if (e.id > from && e.by === 'remote') did[e.type] = (did[e.type] ?? 0) + 1;
    if (sim.phase === 'seeking' && roles.length < sim.round) roles.push(sim.player('remote').role);
  }
  console.log(`remote: ${JSON.stringify(did)}, ${player.moves.toFixed(0)} m walked, ${player.corrections} corrections`);
  assert.deepEqual(roles, ['hider', 'seeker']);
  assert.equal(sim.phase, 'lobby');
  assert.ok(player.moves > 100 && did.swing > 0);
  assert.ok(player.corrections <= 3, `${player.corrections} corrections`);
  assert.equal(player.queue.length, 0, 'every action got through');
});

test('a remote carpenter on the same bad link gets every barricade up once, without being rubber-banded', () => {
  const sim = new Sim({ seed: 11, getLevel });
  sim.addPlayer('remote', { name: 'Remote', color: 2 });
  sim.settings = { ...sim.settings, bots: 2, rounds: 1, seekerMode: 'bot', hideSec: 60 };
  sim.syncBots();
  const player = new RemotePlayer('remote', sim, { delayMs: 60, loss: 0.2, rand: rng(5) }), ref = new Referee(sim), { level } = sim;
  for (const p of sim.players) if (p.bot) sim.aux.get(p.id).brain.pickChore = () => null;
  // three doors one after the other, then the last one is pulled open again (and any other that blocks the way back)
  const stand = o => [-0.9, 0.9].map(d => (o.axis === 'x' ? { x: o.x, z: o.z + d } : { x: o.x + d, z: o.z })).find(p => level.roomId[Math.floor(p.x * 2) + Math.floor(p.z * 2) * 80] >= 0);
  const jobs = sim.openings.filter(o => o.door >= 0 && o.storey === 0 && stand(o)).filter((o, i) => i % 3 === 0).slice(0, 3).map(o => ({ ...stand(o), op: o.index, up: true })), up = [], off = [];
  jobs.push({ ...jobs[2], up: false });
  const plan = jobs.map(j => j.op);
  player.brain.hide = function () {
    const job = jobs[0];
    if (this.me.job || !job || !this.goTo(job, { sprint: true, windows: true, within: 0.3 })) return;
    if (this.world.boards[job.op] > 0 === job.up) jobs.shift();
    else if (this.t > this.boardT) { this.actions.push(['board', job.op]); this.boardT = this.t + 1500; }
  };
  sim.startMatch();
  while (sim.phase === 'hiding') {
    const from = sim.eventId;
    ref.step();
    player.frame(STEP);
    for (const e of sim.log) if (e.id > from && e.by === 'remote') { if (e.type === 'boardUp') up.push(e.op); if (e.type === 'boardOff') off.push(e.op); }
    assert.equal(sim.player('remote').planks, BOARD.perRound - up.length, 'one set per barricade');
  }
  console.log(`carpenter: up ${up}, off ${off}, ${player.moves.toFixed(0)} m walked, ${player.corrections} corrections`);
  assert.deepEqual([...up, off.at(-1)], plan);
  assert.equal(player.corrections, 0);
});

test('slams tear up the map mid-match: launched bots stay on it, a launched remote hider is not rubber-banded', () => {
  const sim = new Sim({ seed: 777, getLevel });
  sim.addPlayer('remote', { name: 'Remote', color: 2 });
  sim.settings = { ...sim.settings, bots: 7, rounds: 1, seekerMode: 'bot', hideSec: 15, seekSec: 120 };
  sim.syncBots();
  const player = new RemotePlayer('remote', sim, { delayMs: 60, loss: 0.2, rand: rng(10) }), ref = new Referee(sim);
  sim.startMatch();
  let charged = 0, launched = 0;
  while (sim.phase === 'hiding' || sim.phase === 'seeking') {
    // a slam every eight seconds, right beside the remote player whenever it is out in the open
    const me = sim.player('remote'), s = sim.seeker;
    if (sim.phase === 'seeking' && sim.t - charged > 8000 && !sim.slam && !sim.aux.get(s.id).swing && !sim.call) {
      charged = sim.t;
      if (me.status === 'alive' && me.spot < 0) sim.place(s, me.x, me.y, me.z);
      s.ult = 1;
      sim.act(s, [0, 'slam']);
    }
    const was = me.stunUntil;
    ref.step();
    launched += me.stunUntil > was && me.stunKind === 0;             // not a ceiling on his head
    player.frame(STEP);
  }
  const { ruin } = sim.world, share = sim.pieces.filter(p => ruin.isGone(p.id) || ruin.ver[p.id]).length / sim.pieces.length;
  // the last blow may still be on its way, and a weak bay may fall after the round: until nothing new has come for 40 steps
  for (let i = 0, n = 0, all = 0; i < 40; i++) { assert.ok(all++ < 400, 'the house comes to rest'); ref.step(); player.frame(STEP); if (ruin.log.length !== n) { n = ruin.log.length; i = 0; } }
  assert.equal(player.world.ruin.checksum(), ruin.checksum(), 'the same ruin on both sides');
  console.log(`slams: ${JSON.stringify(ref.kinds)}, ${Math.round(share * 100)} % of all pieces hit, remote launched ${launched} times, ${player.corrections} corrections, snapshot <= ${ref.maxBytes} B`);
  assert.ok(ref.kinds.impact >= 5 && ref.kinds.knock > 0 && launched > 0 && share > 0.2);
  assert.ok(player.corrections <= launched, `${player.corrections} corrections`);
});

test('a match survives a host migration every ten seconds', () => {
  let sim = new Sim({ seed: 2024, getLevel });
  sim.addPlayer('h', { name: 'H' });
  Object.assign(sim.settings, { bots: 6, rounds: 2, hideSec: 10, seekSec: 60, seekerMode: 'bot' });
  sim.syncBots();
  sim.startMatch();
  let ref = new Referee(sim), migrations = 0, rounds = new Set(), scores = new Map();
  while (sim.phase !== 'lobby') {
    ref.step();
    rounds.add(sim.round);
    if (ref.steps % 300 === 0) {
      const S = decodeSnapshot(through(encodeSnapshot(sim.snapshot()))), old = ref;
      sim = Sim.restore(S, { term: S.term + 1, getLevel, peers: new Set(['h']) });
      assert.ok(sim.t >= S.t && sim.eventId >= S.eid);
      ref = Object.assign(new Referee(sim), { steps: old.steps });
      migrations++;
      for (const p of sim.players) { assert.ok(p.score >= (scores.get(p.id) ?? 0), 'scores never drop'); scores.set(p.id, p.score); }
    }
    assert.ok(sim.t < 300000);
  }
  assert.deepEqual([...rounds].filter(Boolean), [1, 2]);
  assert.ok(migrations >= 5, `${migrations} migrations`);
});

test('bots do not end up inside walls', () => {
  const sim = new Sim({ seed: 777, getLevel });
  Object.assign(sim.settings, { bots: 9, seekerMode: 'bot', hideSec: 25, seekSec: 60 });
  sim.syncBots();
  sim.startMatch();
  let stuck = 0, checks = 0;
  while (sim.phase === 'hiding' || sim.phase === 'seeking') {
    sim.step(STEP);
    for (const p of sim.players) if (p.status === 'alive' && p.spot < 0) {
      checks++;
      const R = ROLE[p.role];
      if (overlaps(sim.world, p.x, p.y + 0.02, p.z, R.radius * 0.8, (p.crouch ? R.crouchHeight : R.height) - 0.04)) stuck++;
    }
  }
  assert.ok(stuck / checks < 0.002, `${stuck} of ${checks} samples overlap geometry`);
});
