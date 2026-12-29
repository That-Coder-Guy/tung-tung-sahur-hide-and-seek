// Peer-hosted multiplayer (net/room-transport.js, session.js, host.js, timer.js) in virtual time against the room mock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, detectBackend, listRooms, normalizeCode, randomCode } from '../public/js/net/session.js';
import { fitSnapshot, byteLength, ROOM } from '../public/js/net/room-transport.js';
import { SimClock } from '../public/js/net/timer.js';
import { encodeSnapshot, decodeSnapshot, VERSION } from '../public/js/shared/protocol.js';
import { Sim, moveMods } from '../public/js/shared/sim.js';
import { createActor, stepActor } from '../public/js/shared/physics.js';
import { INTERP_MS, PLAYER_COLORS, SLAM, rng } from '../public/js/shared/constants.js';
import { VirtualClock, createMockRoomNetwork } from './helpers/mock-room.mjs';
import { FakeSim } from './helpers/fake-sim.mjs';

const BAD = { latency: [80, 250], drop: 0.1 };      // the network most tests run on

/** One player: a tab of the mock network plus its Session, with everything the tests want to look at. */
class Player {
  constructor(net, name, { id, by, SimClass = FakeSim, gameSeed = 7, ...rest } = {}) {
    const code = 'code' in rest ? rest.code : 'TEST';          // undefined opens a new game under a random code
    this.net = net.client(id, by);
    this.id = this.net.peerId;
    this.visible = true;
    this.sent = 0;
    this.log = [];
    this.gaps = [];
    this.joining = createSession({
      backend: { kind: 'room', room: this.net.room }, mode: 'online', code, name, color: 1, clock: this.net.clock,
      visible: () => this.visible, seed: gameSeed, SimClass, wallClock: () => 1.7e12 + this.net.clock.now(),
    }).then(s => {
      this.session = s;
      for (const type of ['status', 'migrate', 'error']) s.on(type, d => this.log.push([type, d]));
      this.lastSnapAt = this.net.clock.now();
      s.on('snapshot', () => { const t = this.net.clock.now(); this.gaps.push(t - this.lastSnapAt); this.lastSnapAt = t; });
      return s;
    });
  }
  get S() { return this.session?.snapshot; }
  get me() { return this.S?.players.find(p => p.id === this.id); }
  get isHost() { return !!this.session?.isHost && this.session.status !== 'closed'; }
  get room() { return this.session.transport; }
  /** Sends the next numbered action; the FakeSim notices missing, repeated and reordered ones. */
  act() { this.session.action('enter', ++this.sent); }
  crash() { this.dead = true; this.net.crash(); }
}

function setup(n, options = {}) {
  const clock = new VirtualClock();
  const net = createMockRoomNetwork({ clock, ...BAD, ...options });
  const players = Array.from({ length: n }, (_, i) => new Player(net, `P${i}`, options));
  return { clock, net, players };
}
const alive = players => players.filter(p => !p.dead);
const oneHost = players => alive(players).filter(p => p.isHost).length === 1;
/** Everyone alive agrees on one host and sees everyone else. */
const together = players => oneHost(players) && alive(players).every(p =>
  p.session.status === 'online' && p.S.term === alive(players).find(h => h.isHost).S.term
  && alive(players).every(q => p.S.players.some(r => r.id === q.id)) && p.S.players.length === alive(players).length);
const host = players => alive(players).find(p => p.isHost);

function assertExact(players, viewer = host(players)) {
  for (const p of alive(players)) {
    const seen = viewer.S.players.find(q => q.id === p.id);
    assert.deepEqual({ score: seen.score, last: seen.roundScore, disorder: seen.catches }, { score: p.sent, last: p.sent, disorder: 0 }, `${p.id} actions`);
  }
}
function assertBudget(players) {
  for (const p of players) {
    assert.ok(p.net.stats.perSecond <= 21, `${p.id}: ${p.net.stats.perSecond} presence calls in one second`);
    assert.ok(p.net.stats.largest < 4096, `${p.id}: ${p.net.stats.largest} bytes`);
    assert.equal(p.net.stats.rejected, 0);
  }
}

// ---- small parts ----------------------------------------------------------------------------

test('room codes are validated and canonical', async () => {
  assert.equal(normalizeCode(' abC1 '), 'ABC1');
  for (const bad of ['', 'ab', 'a b c', 'abc/..', '../x', 'ä'.repeat(4), 'A'.repeat(13), null, undefined, 42, {}, ['ABC']]) assert.equal(normalizeCode(bad), null);
  for (let i = 0; i < 50; i++) assert.equal(normalizeCode(randomCode())?.length, 4);
  const room = { join: () => assert.fail('must not join') };
  await assert.rejects(createSession({ backend: { kind: 'room', room }, code: 'no way!' }), { code: 'bad_code' });
  await assert.rejects(createSession({ backend: { kind: 'none' }, code: 'ABCD' }), { code: 'no_backend' });
});

test('detectBackend prefers whatever answers, never throws', async () => {
  const answer = (body, ok = true) => async () => ({ ok, json: async () => body });
  const never = () => assert.fail('must not ask for a server');
  const room = {};
  const here = { tung: 1, v: VERSION };
  assert.deepEqual(await detectBackend({ win: {}, fetchFn: answer(here) }), { kind: 'ws' });
  for (const v of [undefined, 1, VERSION + 1]) {                    // the server has been updated while this page was open, or the other way round
    const backend = await detectBackend({ win: {}, fetchFn: answer({ tung: 1, v }) });
    assert.deepEqual(backend, { kind: 'ws', outdated: true });
    await assert.rejects(createSession({ backend, code: 'ABCD' }), { code: 'version', message: /reload/ });
  }
  assert.deepEqual(await detectBackend({ win: {}, fetchFn: answer({}, false) }), { kind: 'none' });
  assert.deepEqual(await detectBackend({ win: {}, fetchFn: () => { throw new Error('CSP'); } }), { kind: 'none' });
  assert.deepEqual(await detectBackend({ win: { claude: { use: async () => null } }, fetchFn: answer(here) }), { kind: 'ws' });
  assert.deepEqual(await detectBackend({ win: { origin: 'null', claude: { use: async () => null } }, fetchFn: never }), { kind: 'none' });
  assert.equal((await detectBackend({ win: { claude: { use: async () => room } }, fetchFn: never })).room, room);
  assert.deepEqual(await detectBackend({ win: { claude: { use: async () => { throw new Error('no'); } } }, fetchFn: answer('x', false) }), { kind: 'none' });
});

test('the presence object is trimmed, events first, until it fits', () => {
  const sim = new FakeSim({ seed: 1 });
  for (let i = 0; i < 10; i++) sim.addPlayer(`peer-with-a-long-id-${i}`, { name: '\u{1f955}'.repeat(8), color: i });
  const S = { ...sim.snapshot(), eid: 40, events: Array.from({ length: 16 }, (_, i) => ({ id: 25 + i, t: 1000, type: 'left', name: '\u6728'.repeat(16) })) };
  const wrap = pad => s => ({ j: 1, vis: true, pad: 'x'.repeat(pad), h: { term: 1, s } });
  const free = ROOM.maxBytes - byteLength(wrap(0)(encodeSnapshot({ ...S, events: [] })));
  assert.equal(fitSnapshot(encodeSnapshot(S), S, wrap(0)) !== null, true);
  for (const pad of [free - 1, free - 200, free - 600]) {
    const s = fitSnapshot(encodeSnapshot(S), S, wrap(pad));
    assert.ok(byteLength(wrap(pad)(s)) <= ROOM.maxBytes);
    const back = decodeSnapshot(s);
    assert.equal(back.players.length, 10);
    if (back.events.length) assert.equal(back.events.at(-1).id, 40, 'the newest events survive');
  }
  assert.equal(fitSnapshot(encodeSnapshot(S), S, wrap(free + 50)), null);
});

test('the sim clock is monotonic, smooth and leaves interpolation enough room under jitter', () => {
  const clock = { t: 0, now() { return this.t; } };
  const sc = new SimClock(clock), rnd = rng(5);
  const arrivals = [];
  for (let t = 1000; t < 41000; t += 66) arrivals.push({ t, at: t + 80 + rnd() * 170 });
  let last = 0, have = -1, late = 0, frames = 0, warp = 0;
  for (clock.t = 1000; clock.t < 40000; clock.t += 16) {
    for (const a of arrivals) if (!a.done && a.at <= clock.t) { a.done = true; if (a.t > have) { have = a.t; sc.push(a.t); } }
    const now = sc.now();
    assert.ok(now >= last, 'never backwards');
    if (clock.t > 5000) {
      frames++;
      if (now - INTERP_MS > have) late++;
      warp = Math.max(warp, Math.abs(now - last - 16) / 16);
      assert.ok(Math.abs(now - (clock.t - 165)) < 120, `off by ${now - clock.t}`);
    }
    last = now;
  }
  assert.ok(late / frames < 0.03, `${late} of ${frames} frames had no snapshot ahead`);
  assert.ok(warp < 0.35, `speed varies by ${warp}`);
  // the host stalls: coast a little, then hold; it continues from an older state: hold until that catches up
  clock.t += 5000;
  const held = sc.now();
  assert.ok(held <= have + SimClock.MAX_AHEAD);
  sc.push(have - 100);
  assert.ok(sc.now() >= held && sc.now() < held + 5);
  sc.reset();
  assert.equal(sc.now(), 0);
});

test('solo: the game runs in the page, actions apply at once', async () => {
  const clock = new VirtualClock();
  const s = await createSession({ mode: 'solo', name: 'Solo', clock, SimClass: FakeSim });
  assert.deepEqual([s.isHost, s.status, s.code], [true, 'online', null]);
  await clock.run(200);
  s.action('start');
  await clock.run(100);
  assert.equal(s.snapshot.phase, 'hiding');
  assert.equal(s.snapshot.players[0].name, 'Solo');
  const t = s.snapshot.t;
  await clock.run(3000);
  assert.ok(Math.abs(s.snapshot.t - t - 3000) <= 70, 'sim time runs at real time');
  assert.ok(Math.abs(s.now() - s.snapshot.t) < 100);
  await s.leave();
  assert.equal(s.status, 'closed');
});

// ---- rooms ----------------------------------------------------------------------------------

test('solo in a worker: orders go out, snapshots come in, and if it dies the page goes on from the last one', async () => {
  const clock = new VirtualClock(), sent = [];
  const worker = { postMessage: m => sent.push(m) }, host = { hire: async () => worker, supply: w => { w.postMessage(['level']); return () => sent.push(['no more levels']); }, fire: () => sent.push(['fired']) };
  const s = await createSession({ mode: 'solo', name: 'Solo', clock, seed: 5, SimClass: FakeSim, host });
  const { runner } = s.transport, inside = new FakeSim({ seed: 5, term: 1 }), show = game => worker.onmessage({ data: ['snapshot', game, encodeSnapshot(inside.snapshot())] });
  assert.deepEqual(sent.slice(0, 2).map(m => m[0]), ['level', 'start']);
  inside.addPlayer('me', { name: 'Solo', color: 0 });
  inside.player?.('me');
  show(sent[1][1] + 1);
  assert.equal(s.snapshot, null, 'from an earlier game');
  show(sent[1][1]);
  assert.equal(s.snapshot.players[0].id, 'me');
  s.action('enter', 1);
  await clock.run(100);
  assert.ok(sent.some(m => m[0] === 'state'));
  runner.setPaused(true); runner.setPaused(true); runner.setPaused(false); runner.endRound();
  assert.deepEqual(sent.map(m => m[0]).filter(k => k !== 'state').slice(2), ['pause', 'pause', 'end']);
  worker.onerror({});
  assert.deepEqual(sent.slice(-2), [['no more levels'], ['fired']]);
  const { t } = s.snapshot;
  await clock.run(500);
  assert.ok(s.snapshot.t > t && s.snapshot.players[0].id === 'me');
  await s.leave();
});

test('the first peer founds a game after listening, with evenly spaced snapshots and no latency for itself', async () => {
  const { clock, players: [a] } = setup(1);
  const took = await clock.until(() => a.isHost, 3000, 'founding');
  assert.ok(took >= 2200 && took < 2500, `founded after ${took} ms`);
  await clock.run(3000);
  a.gaps = [];
  await clock.run(3000);
  assert.ok(Math.max(...a.gaps) <= 80 && Math.min(...a.gaps) >= 50, `gaps ${Math.min(...a.gaps)}..${Math.max(...a.gaps)}`);
  a.act();
  await clock.run(70);
  assertExact([a]);
  assertBudget([a]);
});

test('four players on a bad network: every action exactly once and in order, budgets kept', async () => {
  const { clock, players } = setup(4);
  await clock.until(() => together(players), 6000, 'everyone in one game');
  const rnd = rng(9);
  for (let i = 0; i < 300; i++) {
    for (const p of players) {
      p.session.send({ ep: 1, x: 5 + i / 100, y: 0, z: 7, yaw: 1, pitch: 0, crouch: false, sprint: true, air: false, moving: true });
      if (rnd() < 0.2) p.act();
    }
    await clock.run(33);
  }
  await clock.run(1500);
  assertExact(players);
  for (const p of players) {
    for (const q of p.S.players) assert.equal(q.x, 7.99, 'final positions arrive everywhere');
    assert.ok(p.sent > 30);
    const gaps = p.gaps.slice(-60);
    assert.ok(Math.max(...gaps) < 600, `longest silence ${Math.max(...gaps)} ms`);
  }
  assertBudget(players);
  // now() agrees between players to about the latency
  const nows = players.map(p => p.session.now());
  assert.ok(Math.max(...nows) - Math.min(...nows) < 350, `clocks ${nows}`);
});

test('simultaneous founding resolves to one host within 3 s', async () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { clock, players } = setup(4, { seed, latency: [250, 900], drop: 0.2 });
    let hostsSeen = 0;
    await clock.until(() => { hostsSeen = Math.max(hostsSeen, players.filter(p => p.isHost).length); return hostsSeen > 0; }, 4000, 'a host');
    const took = await clock.until(() => together(players), 4000, 'one game');
    assert.ok(took < 3000, `seed ${seed}: ${took} ms`);
    await clock.run(3000);
    assert.ok(together(players), 'stays that way');
  }
});

test('a split brain (partition) heals to one host, and both halves keep playing', async () => {
  const { clock, net, players } = setup(4);
  await clock.until(() => together(players), 6000);
  const half = new Set(players.slice(0, 2).map(p => p.id));
  net.partition((a, b) => half.has(a) !== half.has(b));
  await clock.run(9000);
  assert.equal(players.filter(p => p.isHost).length, 2, 'each half has a host');
  net.partition(null);
  const took = await clock.until(() => together(players), 5000, 'healing');
  assert.ok(took < 3000, `${took} ms`);
  for (const p of players) p.session.action('lobby');
  await clock.run(1500);
  assert.ok(together(players));
});

test('a newcomer who hears nobody at first and opens a second game never replaces the running one', async () => {
  const { clock, net, players } = setup(2, { drop: 0 });
  await clock.until(() => together(players), 6000);
  const old = host(players);
  old.act();
  net.partition((from, to) => (from === 'a000') !== (to === 'a000'));
  const late = new Player(net, 'Late', { id: 'a000' });          // the smallest id would win a coin toss
  await clock.until(() => late.isHost, 4000, 'the second game');
  net.partition(null);
  players.push(late);
  await clock.until(() => together(players), 3000, 'one game');
  assert.ok(old.isHost && !old.log.some(([type]) => type === 'migrate'));
  assertExact([old]);
  // a new game under a random code has nobody to wait for
  const quick = new Player(net, 'Quick', { code: undefined });
  assert.ok(await clock.until(() => quick.isHost, 3000, 'a quick start') < 700);
});

test('host crashes, twice in a row, under constant actions: the game goes on and nothing is lost or doubled', async () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { clock, players } = setup(4, { seed });
    await clock.until(() => together(players), 6000);
    host(players).session.action('start');
    const rnd = rng(seed);
    const play = async ms => {
      for (let t = 0; t < ms; t += 33) {
        for (const p of alive(players)) { p.session.send({ ep: 1, x: 1, y: 0, z: 1, yaw: t, pitch: 0 }); if (rnd() < 0.1) p.act(); }
        await clock.run(33);
      }
    };
    await play(3000);
    for (let round = 0; round < 2; round++) {
      const old = host(players), t = old.S.t, term = old.S.term;
      old.crash();
      let took = 0;
      while (!host(players)) { await play(33); took += 33; assert.ok(took < 5000, 'no new host'); }
      assert.ok(host(players).S.t > t - 600, 'continues where it stopped');
      assert.ok(host(players).S.term > term);
      await play(round ? 12000 : 400);          // the second host dies right after taking over
    }
    await clock.run(2000);
    assert.ok(together(players), 'the two survivors play on without the crashed players');
    assert.equal(host(players).S.phase, 'hiding');
    assertExact(players);
    assertBudget(players);
    for (const p of alive(players)) assert.ok(p.log.filter(([type]) => type === 'migrate').length >= 1);
  }
});

test('three crashes at once, only the last in line survives', async () => {
  const { clock, players } = setup(4);
  await clock.until(() => together(players), 6000);
  const last = players.filter(p => !p.isHost).sort((a, b) => b.room.joinedAt - a.room.joinedAt || (a.id < b.id ? 1 : -1))[0];
  for (const p of players) if (p !== last) p.crash();
  const took = await clock.until(() => last.isHost, 9000, 'the survivor to host');
  assert.ok(took > 2000);
  await clock.until(() => last.S.players.length === 1, 9000, 'crashed players to leave');
});

test('a host that leaves hands the game over quickly and without a rollback', async () => {
  const { clock, players } = setup(3);
  await clock.until(() => together(players), 6000);
  const old = host(players);
  old.session.action('start');
  old.act();
  await clock.run(1000);
  for (const p of players) p.act();
  await clock.run(30);
  const final = old.S.t;
  old.dead = true;
  const left = old.session.leave();
  const took = await clock.until(() => host(players), 3000, 'a new host');
  await Promise.all([left, clock.run(500)]);
  assert.ok(took < 900, `took ${took} ms`);
  assert.ok(host(players).S.t >= final - 1, 'the final state was handed over');
  await clock.until(() => together(players), 2000, 'the leaver to be gone');
  await clock.run(1500);
  assertExact(players);
  assert.equal(old.session.status, 'closed');
  for (const p of alive(players)) assert.ok(!p.log.some(([type, s]) => type === 'status' && s === 'reconnecting'), 'too quick to notice');
});

test('a hidden host hands over to a visible peer; without one it keeps hosting', async () => {
  const { clock, players } = setup(3);
  await clock.until(() => together(players), 6000);
  const old = host(players);
  for (const p of players) p.visible = false;
  await clock.run(6000);
  assert.ok(old.isHost && together(players), 'nobody visible: no change');
  const next = players.find(p => p !== old);
  next.visible = true;
  old.net.setHidden(true);                      // no onPeers callbacks in a hidden tab
  const took = await clock.until(() => next.isHost && !old.isHost, 3000, 'hand-over');
  assert.ok(took < 1500, `${took} ms`);
  await clock.until(() => together(players), 2000);
  for (const p of players) p.act();
  old.visible = true;
  await clock.run(3000);
  assert.ok(next.isHost && together(players), 'coming back changes nothing');
  assertExact(players);
  assertBudget(players);
});

test('a frozen host page wakes up, notices its successor and follows', async () => {
  const { clock, players } = setup(3);
  await clock.until(() => together(players), 6000);
  const old = host(players);
  old.net.freeze();
  await clock.until(() => players.some(p => p !== old && p.isHost), 7000, 'takeover');
  await clock.run(4000);
  old.net.thaw();
  await clock.until(() => together(players), 3000, 'the old host to step down');
  assert.ok(!old.isHost);
  old.act();
  await clock.run(1500);
  assertExact(players);
});

test('a follower whose page froze does not mistake its own nap for a dead host', async () => {
  const { clock, players } = setup(2);
  await clock.until(() => together(players), 6000);
  const [sleeper] = players.filter(p => !p.isHost), h = host(players);
  sleeper.net.freeze();
  await clock.run(4000);
  sleeper.net.thaw();
  await clock.run(1000);
  assert.ok(h.isHost && !sleeper.isHost && sleeper.S.term === 1);
});

test('losing the connection for a moment changes nothing, for longer it migrates and comes back', async () => {
  const { clock, players } = setup(3);
  await clock.until(() => together(players), 6000);
  const h = host(players), other = players.find(p => p !== h);
  other.net.setOnline(false);
  await clock.run(1500);
  other.net.setOnline(true);
  await clock.run(2500);
  assert.ok(h.isHost && together(players) && other.S.term === 1);
  h.net.setOnline(false);
  await clock.until(() => players.some(p => p !== h && p.isHost), 6000, 'takeover');
  await clock.run(1000);
  assert.equal(h.session.status, 'reconnecting');
  h.net.setOnline(true);
  await clock.until(() => together(players), 4000, 'the old host to follow');
  assert.ok(!h.isHost);
});

test('everyone leaves and one returns: a fresh game; a latecomer after a crash gets a game, too', async () => {
  const { clock, net, players } = setup(2);
  await clock.until(() => together(players), 6000);
  players[0].session.action('start');
  await clock.run(1000);
  await Promise.all([...players.map(p => { p.dead = true; return p.session.leave(); }), clock.run(1500)]);
  await clock.run(1000);
  const back = new Player(net, 'Back');
  await clock.until(() => back.isHost && back.S, 3000, 'a new game');
  assert.deepEqual([back.S.phase, back.S.players.length, back.S.round], ['lobby', 1, 0]);

  back.session.action('start');
  await clock.run(500);
  back.crash();
  await clock.run(1000);
  const late = new Player(net, 'Late');          // the crashed tab is still in the peer list, but cannot be heard any more
  await clock.until(() => late.isHost && late.S, 6000, 'a game');
  assert.ok(late.S.players.some(p => p.name === 'Late'));
});

test('the same page can leave and join again', async () => {
  const { clock, net, players } = setup(2);
  await clock.until(() => together(players), 6000);
  const p = players.find(q => !q.isHost), h = host(players);
  p.act();
  await clock.run(1000);
  await Promise.all([p.session.leave(), clock.run(600)]);
  await clock.until(() => h.S.players.length === 1, 1500, 'the goodbye');
  const again = createSession({ backend: { kind: 'room', room: p.net.room }, code: 'test', name: 'Again', clock: p.net.clock, visible: () => true, SimClass: FakeSim });
  await clock.run(3000);
  const s = await again;
  assert.equal(s.isHost, false);
  assert.ok(h.S.players.some(q => q.name === 'Again' && q.id === p.id));
  s.action('enter', 1);
  await clock.run(1000);
  assert.equal(h.S.players.find(q => q.id === p.id).score, 1);
  void net;
});

test('garbage from a hostile peer cannot crash or stop a game', async () => {
  const { clock, net, players } = setup(3);
  await clock.until(() => together(players), 6000);
  const good = host(players).session.transport.runner.encoded;
  const evil = net.client('a-evil');
  const joining = evil.room.join(`g-v${VERSION}-test`);
  await clock.run(500);
  const room = await joining;
  const deep = JSON.parse('{"a":{"a":{"a":{"a":{}}}}}');
  const junk = [0, '', 'x', -1, 1e308, true, [], {}, [null], deep, '\ud800', '__proto__', { __proto__: null, length: -1 }, [[[]]], 'A'.repeat(900)];
  const rnd = rng(3), pick = () => junk[Math.floor(rnd() * junk.length)];
  const cs = () => ['Evil', pick(), pick(), pick(), pick(), pick(), pick(), pick(), pick(), pick(), [[pick(), pick(), pick()], pick()]];
  for (let i = 0; i < 160; i++) {
    const patch = [
      { j: pick(), c: pick(), h: pick(), vis: pick(), bye: null },
      { j: i, c: cs(), h: null, vis: true },
      { j: i, c: null, h: { term: pick(), s: pick(), resign: pick() } },
      { j: -5, vis: true, h: { term: 9, s: { ...good, b: good.b.slice(0, Math.floor(rnd() * good.b.length)) + rnd() } } },
      { j: -5, vis: true, h: { term: 9, s: { ...good, v: pick(), i: pick(), n: pick() } } },
      { j: -1e300, vis: true, h: { term: 1e9, s: good } },
      { j: 1, c: ['Evil', 1, 1, 0, 0, 0, 0, 0, 0, 0, [[1e9, 'call'], [5, 'enter', 1e9], [6, '__proto__']]], h: null },
    ][i % 7];
    await Promise.all([room.presence(patch).catch(() => {}), clock.run(50)]);
    for (const p of players) if (i % 5 === 0) p.act();
  }
  await clock.run(1500);
  assert.ok(oneHost(players) && players.every(p => p.session.status === 'online' && p.S.term === 1));
  assertExact(players);
  // even a well-formed false claim only holds as long as it keeps coming
  await Promise.all([room.presence({ j: 1, vis: true, c: null, h: { term: 50, s: good } }), clock.run(1000)]);
  assert.ok(!players.some(p => p.isHost));
  const took = await clock.until(() => oneHost(players), 8000, 'the game to resume');
  assert.ok(took < 6500);
  evil.crash();
  await clock.until(() => together(players), 10000, 'the troublemaker to be gone');
});

test('an 11th player is told that the game is full, and gets in once somebody leaves', async () => {
  const { clock, net, players } = setup(PLAYER_COLORS.length, { latency: [20, 60] });
  await clock.until(() => together(players), 9000);
  assertBudget(players);
  const extra = new Player(net, 'Extra');
  await clock.until(() => extra.log.some(([type, e]) => type === 'error' && e.code === 'full'), 8000, 'the full error');
  assert.equal(extra.session.status, 'closed');
  const leaver = players.find(p => !p.isHost);
  leaver.dead = true;
  leaver.session.leave();
  await clock.run(1000);
  const next = new Player(net, 'Next');
  await clock.until(() => next.me, 5000, 'a free place');
});

test('join errors: retries hiccups, reports refusals', async () => {
  const clock = new VirtualClock();
  const failing = code => { const r = { tries: 0, join: async () => { r.tries++; throw Object.assign(new Error('x'), { code }); } }; return r; };
  for (const [code, tries] of [['limit_reached', 1], ['upstream_error', 3]]) {
    const room = failing(code);
    const attempt = assert.rejects(createSession({ backend: { kind: 'room', room }, code: 'ABCD', clock }), { code });
    await clock.run(5000);
    await attempt;
    assert.equal(room.tries, tries);
  }
});

test('a host keeps advertising when the lobby could not be joined at first', async () => {
  const clock = new VirtualClock(), net = createMockRoomNetwork({ clock });
  const a = net.client(), b = net.client();
  let refuse = 2;
  const room = { ...a.room, join: name => (name === 'lobby' && refuse-- > 0 ? Promise.reject(Object.assign(new Error('x'), { code: 'upstream_error' })) : a.room.join(name)) };
  createSession({ backend: { kind: 'room', room }, code: 'ABCD', clock: a.clock, visible: () => true, SimClass: FakeSim });
  let list = [];
  listRooms({ kind: 'room', room: b.room }, l => { list = l; }, { clock: b.clock });
  await clock.until(() => list.length === 1, 16000, 'the advert');
  assert.equal(list[0].code, 'ABCD');
});

test('open games are listed with live numbers and vanish when they end', async () => {
  const { clock, net, players } = setup(2);
  const other = new Player(net, 'Other', { code: 'ZZZ9' });
  const watcher = net.client();
  let list = null;
  const stop = listRooms({ kind: 'room', room: watcher.room }, l => { list = l; }, { clock: watcher.clock });
  await clock.until(() => list?.length === 2 && list[0].players === 2, 9000, 'both games');
  assert.deepEqual(list, [
    { code: 'TEST', players: 2, max: 10, phase: 'lobby', host: host(players).S.players.find(p => p.id === host(players).id).name },
    { code: 'ZZZ9', players: 1, max: 10, phase: 'lobby', host: 'Other' }]);
  host(players).session.action('start');
  await clock.until(() => list[0].phase === 'hiding', 4000, 'the phase');
  host(players).crash();
  await clock.until(() => list.length === 2 && list.find(g => g.code === 'TEST')?.players === 1, 20000, 'the successor');
  other.session.leave();
  await clock.until(() => list.length === 1, 8000, 'the end of the other game');
  stop();
  assertBudget(players);
});

/** A peer that advertises a game under `code` in the lobby, as pages of another version do. */
async function advertise(clock, net, key, code) {
  const peer = net.client(), joining = peer.room.join('lobby');
  await clock.run(500);
  await Promise.all([(await joining).presence({ [key]: { code, n: 3, max: 10, phase: 'seeking', host: 'Old' } }), clock.run(200)]);
  return peer;
}

test('games of other versions: not in the list, and their codes lead to a hint instead of an empty room', async () => {
  for (const key of ['g', `g${VERSION + 1}`]) {
    const { clock, net } = setup(0);
    await advertise(clock, net, key, 'OLD1');
    const watcher = net.client();
    let list = null;
    const stop = listRooms({ kind: 'room', room: watcher.room }, l => { list = l; }, { clock: watcher.clock });
    await clock.run(4000);
    assert.deepEqual(list, []);
    stop();
    const lost = new Player(net, 'Lost', { code: 'OLD1' });
    await clock.until(() => lost.session?.status === 'closed', 9000, 'the refusal');
    const [, err] = lost.log.find(([type]) => type === 'error');
    assert.ok(err.code === 'version' && /reload/.test(err.message));
    assert.equal(lost.S, null);
    const other = new Player(net, 'Other', { code: 'NEW1' });
    await clock.until(() => other.isHost, 9000, 'any other code to work');
    // a game of this version under the same code wins over the foreign advert
    await advertise(clock, net, key, 'NEW1');
    const guest = new Player(net, 'Guest', { code: 'NEW1' });
    await clock.until(() => together([other, guest]), 12000, 'the guest to be let in');
  }
});

test('chaos: players join, leave, crash, hide, freeze and drop out at random; it always settles into one intact game', async () => {
  for (let seed = 1; seed <= 6; seed++) await chaos(seed);
});

async function chaos(seed) {
  const { clock, net, players } = setup(3, { seed });
  const rnd = rng(seed * 101), chance = p => rnd() < p;
  for (let step = 0; step < 90; step++) {
    const here = alive(players).filter(p => p.session), p = here[Math.floor(rnd() * here.length)];
    if (chance(0.15) && here.length < 6) players.push(new Player(net, `N${step}`));
    if (p && here.length > 1 && chance(0.12)) { p.dead = true; if (chance(0.5)) p.crash(); else p.session.leave(); } else if (p && !p.away) {
      const until = clock.now() + rnd() * 5000;
      if (chance(0.15)) { p.net.freeze(); p.away = { until, back: () => p.net.thaw() }; }
      else if (chance(0.15)) { p.net.setOnline(false); p.away = { until, back: () => p.net.setOnline(true) }; }
      else if (chance(0.3)) p.visible = !p.visible;
    }
    for (const q of here) {
      if (q.away?.until < clock.now()) { q.away.back(); q.away = null; }
      if (chance(0.5)) q.act();
    }
    await clock.run(300);
  }
  for (const q of alive(players)) { q.away?.back(); q.visible = true; }
  await clock.until(() => together(players), 15000, `seed ${seed}: one game`);
  // Being away long enough to be dropped means starting over as a new player, so only order and repetition are checked for the past ...
  await clock.run(2000);
  const base = new Map(alive(players).map(q => [q, host(players).S.players.find(r => r.id === q.id)]));
  for (let i = 0; i < 5; i++) { for (const q of alive(players)) q.act(); await clock.run(200); }
  await clock.run(1500);
  assert.ok(together(players), `seed ${seed}: stays together`);
  for (const [q, was] of base) {             // ... but from here on every action counts
    const r = host(players).S.players.find(o => o.id === q.id);
    assert.deepEqual([r.score - was.score, r.roundScore, r.catches - was.catches], [5, q.sent, was.roundScore === q.sent - 5 ? 0 : 1], `seed ${seed} ${q.id}`);
  }
  assertBudget(players);
}

// ---- with the real game rules -----------------------------------------------------------------

/** Three humans in a real game, brought to `phase`. Bots seek, unless `settings` says otherwise. */
async function realGame(phase, settings = {}) {
  const { clock, net, players } = setup(3, { SimClass: Sim, latency: [80, 250] });
  await clock.until(() => players.every(p => p.me) && oneHost(players), 6000);
  const leader = players.find(p => p.id === p.S.leaderId);
  leader.session.action('settings', { hideSec: 10, seekSec: 60, rounds: 2, bots: 1, seekerMode: 'bot', ...settings });
  await clock.until(() => players.every(p => p.S.settings.hideSec === 10), 2000, 'the settings');
  if (phase !== 'lobby') {
    leader.session.action('start');
    await clock.until(() => players.every(p => p.S.phase === phase), 80000, phase);
  }
  return { clock, net, players, leader };
}

for (const phase of ['lobby', 'hiding', 'seeking', 'results']) {
  test(`real rules: the host crashes during ${phase}`, async () => {
    const { clock, players } = await realGame(phase);
    await clock.run(3500);           // right after a phase change everybody is more patient, see ROOM.buildMs
    const old = host(players), before = alive(players).find(p => p !== old).S;
    old.crash();
    await clock.until(() => host(players), 5000, 'a new host');
    const after = host(players).S;
    for (const key of ['phase', 'round', 'rounds', 'seed', 'phaseEnd', 'seekerId']) assert.equal(after[key], before[key], key);
    assert.deepEqual(after.settings, before.settings);
    for (const p of after.players) {
      const was = before.players.find(q => q.id === p.id);
      assert.deepEqual([p.name, p.role, p.color, p.seeks], [was.name, was.role, was.color, was.seeks]);
      assert.ok(p.score >= was.score);
    }
    await clock.until(() => players.every(p => p.dead || (p.S.term === after.term && !p.S.players.some(q => q.id === old.id))), 14000, 'the crashed player to be removed');
    const next = { lobby: 'hiding', hiding: 'seeking', seeking: 'results', results: 'hiding' }[phase];
    if (phase === 'lobby') alive(players).find(p => p.id === p.S.leaderId).session.action('start');       // the leader moved on, too
    await clock.until(() => alive(players).every(p => p.S.phase === next), 70000, next);
    assertBudget(players);
  });
}

test('real rules: two hosts in a row crash while seeking, and the seeking player crashes', async () => {
  const a = await realGame('seeking');
  for (let i = 0; i < 2; i++) { host(a.players).crash(); await a.clock.until(() => host(a.players), 8000, 'a new host'); }
  const [last] = alive(a.players);
  assert.equal(last.S.phase, 'seeking');
  await a.clock.until(() => last.S.phase === 'results', 70000, 'the round to end');

  const b = await realGame('seeking', { seekerMode: 'rotate' });
  const seeker = b.players.find(p => p.id === p.S.seekerId);
  assert.ok(seeker);
  seeker.crash();
  await b.clock.until(() => alive(b.players).every(p => p.S.phase === 'results'), 15000, 'the round to end');
  assert.deepEqual([alive(b.players)[0].S.results.reason, alive(b.players)[0].S.results.winner], ['seeker_left', 'hiders']);
});

test('real rules: a guest on a bad network who jumps when the wave is close on the own screen dodges it, one who stands is hit', async () => {
  const { clock, players } = await realGame('seeking', { seekerMode: 'rotate', bots: 0, seekSec: 400 });
  const seeker = players.find(p => p.id === p.S.seekerId), kid = players.find(p => p !== seeker), { sim } = host(players).room.runner;
  assert.ok(seeker.isHost && !kid.isHost);
  // Sahur by the gate, the kid 4 m along the fence, if there is lawn for both
  const free = (x, z) => sim.level.walkable[Math.floor(x * 2) + Math.floor(z * 2) * 80], { x, z } = sim.level.seekerSpawn;
  const side = [4, -4].find(d => [0, 0.25, 0.5, 0.75, 1].every(k => free(x + d * k, z))) ?? 4;
  let ahead = null, actor, ep = -1;
  kid.net.clock.every(1000 / 60, () => {
    const { me, S } = kid, t = kid.session.now(), { slamAt } = S.players.find(p => p.id === S.seekerId);
    if (me.ep !== ep) { ep = me.ep; actor = createActor('hider', me.x, me.z, 0); }
    const left = slamAt + SLAM.windupMs + 4000 / SLAM.speed - t;
    stepActor(sim.world, actor, { mx: 0, mz: 0, yaw: 0, pitch: 0, jump: ahead !== null && slamAt > 0 && left <= ahead && left > ahead - 50 }, 1 / 60, moveMods(S, me, t));
    kid.session.send({ ep, x: actor.x, y: actor.y, z: actor.z, yaw: 0, pitch: 0, air: !actor.grounded, moving: false });
  });
  const verdicts = [];
  for (ahead of [null, 500, 250, 150, 100, 60, null]) {
    sim.place(sim.player(kid.id), x + side, 0, z);
    sim.place(sim.seeker, x, 0, z);
    await clock.run(2000);
    sim.seeker.ult = 1;
    const from = sim.eventId;
    seeker.session.action('slam');
    await clock.run(SLAM.windupMs + 1300);
    verdicts.push(sim.log.find(e => e.id > from && ((e.type === 'knock' && e.target === kid.id) || (e.type === 'dodge' && e.by === kid.id)))?.type);
    await clock.run(2000);
  }
  assert.deepEqual(verdicts, ['knock', 'dodge', 'dodge', 'dodge', 'dodge', 'dodge', 'knock']);
});

test('real rules: a player who reloads the page, host or not, gets score and turns back; a stranger does not', async () => {
  const { clock, players, net } = await realGame('seeking', { seekerMode: 'rotate', bots: 0, rounds: 0 });
  const row = (p, id) => p.S.players.find(q => q.id === id), watcher = players.find(p => !p.isHost), roles = [];
  for (const old of [players.find(p => p !== watcher && !p.isHost), host(players)]) {
    const { role, x, z } = row(watcher, old.id), { runner } = host(players).room, { score, seeks } = Object.assign(runner.sim.player(old.id), { score: 300 + players.length });
    await clock.run(1000);
    old.dead = true;
    old.session.transport.unload();                  // what a reload does
    await clock.run(1500);
    const back = new Player(net, 'Back', { by: `by-${old.id}`, SimClass: Sim });
    players.push(back);
    await clock.until(() => back.me && row(watcher, back.id), 9000, 'the reloaded page to be in');
    await clock.run(500);
    const now = row(watcher, back.id);
    assert.ok(now.score >= score && now.score < score + 100 && now.seeks === seeks, `${now.score} points, ${now.seeks} turns instead of ${score}, ${seeks}`);
    assert.deepEqual([now.role, now.status, watcher.S.phase, row(watcher, old.id)], [role, 'alive', 'seeking', undefined]);      // the very same seat
    assert.ok(Math.hypot(now.x - x, now.z - z) < 1);
    roles.push(role);
  }
  assert.deepEqual(roles.sort(), ['hider', 'seeker']);
  const stranger = new Player(net, 'X', { SimClass: Sim });
  players.push(stranger);
  await clock.until(() => row(watcher, stranger.id), 9000, 'the stranger');
  assert.deepEqual([row(watcher, stranger.id).score, row(watcher, stranger.id).seeks], [0, 0]);
});

test('real rules: a seeker who says goodbye for good ends the round at once, one who closes the page after a while', async () => {
  for (const [how, least, most] of [['leave', 0, 2500], ['unload', 7000, 13000]]) {
    const { clock, players } = await realGame('seeking', { seekerMode: 'rotate', bots: 0 });
    const seeker = players.find(p => p.id === p.S.seekerId), watcher = players.find(p => p !== seeker);
    seeker.dead = true;
    if (how === 'leave') seeker.session.leave(); else seeker.session.transport.unload();
    const took = await clock.until(() => watcher.S.phase === 'results', 15000, 'the round to end');
    assert.ok(took >= least && took <= most, `${how}: ended after ${took} ms`);
    assert.equal(watcher.S.results.reason, 'seeker_left');
  }
});

test('real rules: a short absence costs nothing, a missing seeker ends the round, and whoever returns has their score', async () => {
  const { clock, players } = await realGame('seeking', { seekerMode: 'rotate', bots: 0, rounds: 3 });
  const seekerOf = p => players.find(q => q.id === p.S.seekerId), row = (p, id) => p.S.players.find(q => q.id === id);
  const first = seekerOf(players[0]), [hider, other] = players.filter(p => p !== first);
  await clock.run(3000);
  hider.net.setOnline(false);
  await clock.run(6000);
  hider.net.setOnline(true);
  await clock.run(3000);
  assert.ok(together(players));
  for (const p of players) assert.deepEqual([row(p, hider.id).role, row(p, hider.id).status], ['hider', 'alive'], 'six seconds offline');

  // A phone that switched to another app: still listed in the room, but silent. First the seeker who is also the host.
  assert.ok(first.isHost);
  for (const [round, seeker] of [[1, first], [2, null]]) {
    const gone = seeker ?? seekerOf(other), watcher = gone === other ? hider : other;
    if (round === 2) assert.ok(!gone.isHost, 'and now a seeker who is not');
    const { score, seeks } = row(watcher, gone.id);
    gone.net.freeze();
    const took = await clock.until(() => watcher.S.phase === 'results', 13000, `round ${round} to end`);
    assert.ok(took > 7000, `ended after ${took} ms`);
    assert.equal(watcher.S.results.reason, 'seeker_left');
    gone.net.thaw();
    await clock.until(() => together(players), 4000, 'the seeker to be back');
    assert.deepEqual([row(watcher, gone.id).score >= score, row(watcher, gone.id).seeks], [true, seeks]);
    if (round === 1) await clock.until(() => players.every(p => p.S.round === 2 && p.S.phase === 'seeking'), 40000, 'round 2');
  }
});
