// The Node server (server/server.js) and its client transport over real sockets on localhost, in real time.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { startServer } from '../server/server.js';
import { createSession, listRooms } from '../public/js/net/session.js';
import { WS, defaultWsUrl } from '../public/js/net/ws-transport.js';
import { encodeClient, VERSION } from '../public/js/shared/protocol.js';
import { rng } from '../public/js/shared/constants.js';
import { FakeSim } from './helpers/fake-sim.mjs';

const until = async (test, ms, what = 'condition') => {
  const start = performance.now();
  while (!test()) {
    if (performance.now() - start > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await sleep(10);
  }
  return performance.now() - start;
};

/** Runs body(server) against a fresh server on a free port. */
async function withServer(options, body) {
  const server = await startServer({ port: 0, host: '127.0.0.1', SimClass: FakeSim, ...options });
  try { await body(server); } finally { await server.close(); }
}
const wsUrl = server => `ws://127.0.0.1:${server.port}/ws`;

/** sessionStorage of one browser tab. */
class Storage extends Map {
  getItem(k) { return this.get(k) ?? null; }
  setItem(k, v) { this.set(k, v); }
  removeItem(k) { this.delete(k); }
}

/** A WebSocket with latency and jitter in both directions; cut() drops the connection like a lost network. */
function laggySocket([lo, hi], rnd = rng(7)) {
  return class extends EventTarget {
    static all = [];
    constructor(url) {
      super();
      this.constructor.all.push(this);
      this.ws = new WebSocket(url);
      this.next = { in: 0, out: 0 };
      this.ws.onopen = () => this.onopen?.();
      this.ws.onerror = e => this.onerror?.(e);
      this.ws.onclose = e => this.onclose?.({ code: e.code });
      this.ws.onmessage = e => this.#later('in', () => this.onmessage?.({ data: e.data }));
    }
    #later(way, fn) {                 // TCP: delayed, but never out of order
      const at = this.next[way] = Math.max(this.next[way], performance.now() + lo + rnd() * (hi - lo));
      setTimeout(fn, at - performance.now());
    }
    get readyState() { return this.ws.readyState; }
    get bufferedAmount() { return this.ws.bufferedAmount; }
    send(data) { this.#later('out', () => { if (this.ws.readyState === 1) this.ws.send(data); }); }
    close(code) { this.ws.close(code); }
    cut() { this.ws.terminate(); }
  };
}

async function player(server, name, options = {}) {
  const s = await createSession({
    backend: { kind: 'ws', url: wsUrl(server) }, mode: 'online', code: 'room', name, color: 2,
    storage: new Storage(), WebSocketClass: WebSocket, ...options,
  });
  s.log = [];
  for (const type of ['status', 'error', 'migrate']) s.on(type, d => s.log.push([type, d]));
  s.count = 0;
  s.act = () => s.action('enter', ++s.count);
  return s;
}
const row = (server, id, code = 'ROOM') => server.rooms.get(code)?.runner.snapshot?.players.find(p => p.id === id);
function assertExact(server, s) {
  const p = row(server, s.selfId);
  assert.deepEqual([p.score, p.roundScore, p.catches], [s.count, s.count, 0], 'every action once, in order');
}

/** Raw protocol client for misbehaving. */
async function raw(server, headers = {}) {
  const ws = new WebSocket(wsUrl(server), { headers });
  ws.got = [];
  ws.closed = new Promise(done => ws.on('close', code => done(code)));
  ws.on('message', d => ws.got.push(JSON.parse(d)));
  ws.on('error', () => {});
  await new Promise((done, fail) => { ws.on('open', done); ws.on('close', fail); });
  ws.say = o => ws.send(typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o));
  ws.heard = async t => { await until(() => ws.got.some(m => m.t === t), 3000, t); return ws.got.find(m => m.t === t); };
  return ws;
}
const cs = (extra = {}) => encodeClient({ name: 'X', color: 0, ep: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, t: 0, actions: [], ...extra });

test('four players with 80-250 ms latency and dropped connections: every action exactly once', async () => {
  await withServer({}, async server => {
    const nets = [1, 2, 3, 4].map(i => laggySocket([80, 250], rng(i)));
    const all = await Promise.all(nets.map((WebSocketClass, i) => player(server, `P${i}`, { WebSocketClass })));
    const ids = all.map(s => s.selfId);
    const rnd = rng(11);
    let last = all.map(() => 0);
    for (let i = 0; i < 180; i++) {
      all.forEach((s, k) => {
        s.send({ ep: 1, x: i / 10, y: 0, z: k, yaw: 0, pitch: 0, moving: true });
        if (rnd() < 0.15) s.act();
        const now = s.now();
        assert.ok(now >= last[k], 'sim time never runs backwards');
        last[k] = now;
      });
      if (i % 60 === 30) nets[i / 60 | 0].all.at(-1).cut();
      await sleep(33);
    }
    await until(() => all.every(s => s.status === 'online'), 5000, 'reconnects');
    await sleep(900);
    for (const s of all) assertExact(server, s);
    assert.deepEqual(all.map(s => s.selfId), ids, 'the token kept every player');
    for (const s of all) assert.deepEqual(s.snapshot.players.map(p => p.x), [17.9, 17.9, 17.9, 17.9]);
    assert.ok(all[0].log.some(([, d]) => d === 'reconnecting') && !all[3].log.some(([, d]) => d === 'reconnecting'));
    const nows = all.map(s => s.now());
    assert.ok(Math.max(...nows) - Math.min(...nows) < 300, `clocks ${nows}`);
    await Promise.all(all.map(s => s.leave()));
  });
});

test('a server too slow to answer in time: whoever tries again gets the same seat, not a second one', async () => {
  const patience = WS.connectMs;
  WS.connectMs = 600;
  try {
    await withServer({}, async server => {
      let tries = 0;
      /** The server lets him in at once, but its answers to the first two attempts are late: the page has given up by then. */
      class Late extends WebSocket {
        constructor(url) {
          super(url);
          const late = ++tries <= 2;
          queueMicrotask(() => { const { onmessage } = this; if (late) this.onmessage = e => setTimeout(() => onmessage(e), 3000); });
        }
      }
      const ann = await player(server, 'Ann', { WebSocketClass: Late }), { runner, clients } = server.rooms.get('ROOM');
      assert.ok(tries >= 3, `${tries} attempts`);
      await until(() => runner.snapshot.players.some(p => p.id === ann.selfId), 2000);
      assert.deepEqual([runner.snapshot.players.map(p => p.name), clients.size, runner.snapshot.leaderId], [['Ann'], 1, ann.selfId]);
      ann.act(); await until(() => row(server, ann.selfId).score === 1, 2000, 'the seat to work');
      const ben = await player(server, 'Ben');
      assert.notEqual(ben.selfId, ann.selfId);
      await Promise.all([ann.leave(), ben.leave()]);
    });
  } finally { WS.connectMs = patience; }
});

test('attempts that arrive in the wrong order, and keys that are none', async () => {
  await withServer({}, async server => {
    const hello = more => ({ t: 'hello', v: VERSION, code: 'room', name: 'Ann', color: 0, ...more }), key = 'k'.repeat(32);
    const second = await raw(server); second.say(hello({ key, n: 2 })); const { id } = await second.heard('welcome');
    const first = await raw(server); first.say(hello({ key, n: 1 }));
    assert.equal((await first.heard('err')).code, 'replaced', 'an older attempt takes nothing away');
    assert.equal(second.readyState, 1);
    const third = await raw(server); third.say(hello({ key, n: 3 }));
    assert.equal((await third.heard('welcome')).id, id); assert.equal(await second.closed, 4003);
    for (const bad of ['', 'short', 7, null]) { const ws = await raw(server); ws.say(hello({ key: bad, n: 1 })); assert.notEqual((await ws.heard('welcome')).id, id); ws.say({ t: 'bye' }); await ws.closed; }
    assert.equal(server.rooms.get('ROOM').clients.size, 1);
  });
});

test('page reload reclaims the player, a duplicated tab gets its own', async () => {
  await withServer({}, async server => {
    const storage = new Storage();
    const a = await player(server, 'A', { storage });
    a.act(); a.act();
    await until(() => row(server, a.selfId)?.score === 2, 2000);
    const token = storage.getItem('tung-token-ROOM');

    const copy = await player(server, 'Copy', { storage: new Storage([['tung-token-ROOM', token]]) });
    assert.notEqual(copy.selfId, a.selfId);
    assert.equal(a.status, 'online');

    a.transport.WebSocketClass = class { constructor() { throw new Error('gone'); } };
    a.transport.ws.terminate();                      // reload: the page dies without saying goodbye
    await until(() => !server.rooms.get('ROOM').clients.get(a.selfId).ws, 2000);
    const b = await player(server, 'A', { storage });
    assert.equal(b.selfId, a.selfId);
    b.action('enter', 3);
    await until(() => row(server, b.selfId).score === 3, 2000, 'the new page to continue the action numbers');
    assert.equal(row(server, b.selfId).catches, 0);
    await Promise.all([a, b, copy].map(s => s.leave()));
    await until(() => server.rooms.size === 0, 1000, 'the empty room to be deleted');
  });
});

test('a reconnect takes over from its own half-open connection; the loser is told', async () => {
  await withServer({}, async server => {
    const one = await raw(server);
    one.say({ t: 'hello', v: VERSION, code: 'ROOM', name: 'A', color: 1 });
    const { id, token } = await one.heard('welcome');
    const two = await raw(server);
    two.say({ t: 'hello', v: VERSION, code: 'ROOM', name: 'A', color: 1, token, again: true });
    assert.equal((await two.heard('welcome')).id, id);
    assert.equal(await one.closed, 4003);
    assert.equal(server.rooms.get('ROOM').clients.size, 1);
    two.close();
  });
});

test('lost players are dropped after the grace period, then the room; a late return is a new player', async () => {
  await withServer({ limits: { reclaimMs: 400 } }, async server => {
    const a = await player(server, 'A'), b = await player(server, 'B');
    a.act();
    await until(() => row(server, a.selfId)?.score === 1, 2000);
    const old = a.selfId, transport = a.transport;
    transport.WebSocketClass = class { constructor() { throw new Error('offline'); } };
    transport.ws.terminate();
    await until(() => server.rooms.get('ROOM').clients.size === 1, 2000, 'expiry');
    await until(() => !row(server, old), 500, 'the player to disappear');
    assert.equal(a.status, 'reconnecting');
    a.action('enter', 99);                          // belonged to the lost player
    transport.WebSocketClass = WebSocket;
    await until(() => a.status === 'online' && a.selfId !== old, 8000, 'a new identity');
    a.action('enter', 1);
    await until(() => row(server, a.selfId)?.score === 1, 2000);
    assert.equal(row(server, a.selfId).catches, 0);
    transport.WebSocketClass = b.transport.WebSocketClass = class { constructor() { throw new Error('offline'); } };
    transport.ws.terminate(); b.transport.ws.terminate();
    await until(() => server.rooms.size === 0, 3000, 'the room to be deleted');
    await a.leave(); await b.leave();
  });
});

test('a seeker who disappears ends the round after a few seconds and gets score and turn back on return', async () => {
  await withServer({ SimClass: undefined }, async server => {
    const storage = new Storage(), a = await player(server, 'A', { storage }), b = await player(server, 'B');
    await until(() => row(server, b.selfId), 3000);
    a.action('settings', { bots: 0, hideSec: 10, rounds: 3 });
    a.action('start');
    const { sim } = await until(() => server.rooms.get('ROOM').runner.snapshot.phase === 'hiding', 3000).then(() => server.rooms.get('ROOM').runner);
    sim.phaseEnd = sim.t + 100;                      // no need to wait for the hiding phase
    await until(() => b.snapshot.phase === 'seeking' && b.snapshot.seekerId === a.selfId, 3000, 'A to seek');
    sim.player(a.selfId).score = 77;
    a.transport.WebSocketClass = class { constructor() { throw new Error('offline'); } };
    a.transport.ws.terminate();
    const took = await until(() => b.snapshot.phase === 'results', 12500, 'the round to end');
    assert.ok(took > 7000, `ended after ${took} ms`);
    assert.equal(b.snapshot.results.reason, 'seeker_left');
    a.transport.WebSocketClass = WebSocket;
    await until(() => row(server, a.selfId), 9000, 'A to be back');
    const { score, seeks } = row(server, a.selfId);
    assert.deepEqual([score, seeks], [77, 1]);
    await Promise.all([a.leave(), b.leave()]);
  });
});

const online = server => server.rooms.get('ROOM').runner;
const offline = s => { s.transport.WebSocketClass = class { constructor() { throw new Error('offline'); } }; s.transport.ws.terminate(); };

test('a player whose connection is gone is not made Tung Tung; a round that lost its Tung Tung right away is over soon', async () => {
  await withServer({ SimClass: undefined }, async server => {
    const [a, b, c] = [await player(server, 'A'), await player(server, 'B'), await player(server, 'C')];
    await until(() => row(server, c.selfId), 3000);
    a.action('settings', { bots: 0, hideSec: 30, rounds: 3 });
    a.action('start');
    await until(() => a.snapshot?.phase === 'hiding' && a.snapshot.seekerId === a.selfId, 3000, 'A to seek');
    const { sim } = online(server);
    sim.endRound('hiders', 'time');
    await until(() => a.snapshot.phase === 'results', 1000);
    offline(b);
    await sleep(100);
    a.action('skip');
    await until(() => a.snapshot.round === 2, 2000, 'round 2');
    assert.equal(a.snapshot.seekerId, c.selfId, 'B would be next, but is not there');
    offline(c);
    await sleep(100);
    const { heard } = online(server);
    heard.set(c.selfId, heard.get(c.selfId) - 8500);              // eight and a half seconds later
    const took = await until(() => a.snapshot.phase === 'results', 3000, 'the round to end');
    assert.ok(took > 500, `ended after ${took} ms`);
    await Promise.all([a.leave(), b.leave(), c.leave()]);
  });
});

test('a lobby whose leader closes the tab has a new one within three seconds, and the seat stays reserved', async () => {
  await withServer({ SimClass: undefined }, async server => {
    const a = await player(server, 'A'), b = await player(server, 'B');
    await until(() => b.snapshot?.leaderId === a.selfId, 3000);
    const { WebSocketClass } = a.transport;
    offline(a);
    const took = await until(() => b.snapshot.leaderId === b.selfId, 3000, 'B to lead');
    assert.ok(took > 1000, `a hiccup of ${took} ms is no reason`);
    assert.ok(row(server, a.selfId));
    a.transport.WebSocketClass = WebSocketClass;
    await until(() => b.snapshot.leaderId === a.selfId, 8000, 'A to be back');
    assert.ok(!a.log.some(([type]) => type === 'migrate'), 'nobody left: a reconnect is not a new host');
    assert.ok(a.log.some(([, d]) => d === 'reconnecting'));
    await a.leave(); await b.leave();
  });
});

test('leaving and joining again in the same match brings score and turns back, afterwards it is a fresh start', async () => {
  await withServer({ SimClass: undefined }, async server => {
    const storage = new Storage(), a = await player(server, 'A', { storage }), b = await player(server, 'B');
    await until(() => row(server, b.selfId), 3000);
    a.action('settings', { bots: 0, hideSec: 30, rounds: 0 });
    a.action('start');
    await until(() => b.snapshot?.phase === 'hiding', 3000);
    const { sim } = online(server), id = a.selfId;
    sim.player(id).score = 417;
    await a.leave();
    await until(() => b.snapshot.phase === 'results' && b.snapshot.players.length === 1, 2000, 'A to be gone');
    const back = await player(server, 'A2', { storage });
    await until(() => back.snapshot?.players.length === 2, 2000);
    const { name, score, seeks } = row(server, back.selfId);
    assert.deepEqual([name, score, seeks, back.snapshot.rounds], ['A2', 417, 1, 2]);
    back.action('settings', { bots: 1 });
    await until(() => row(server, back.selfId).ack === back.snapshot.players.find(p => p.id === back.selfId).ack, 1000);
    const stranger = await player(server, 'X', { storage: new Storage([['tung-token-ROOM', 'guess']]) });
    assert.equal(row(server, stranger.selfId)?.score ?? 0, 0);
    b.action('lobby');
    await until(() => b.snapshot.phase === 'lobby', 3000);
    await back.leave();
    const later = await player(server, 'A3', { storage });
    assert.notEqual(later.selfId, back.selfId);
    await Promise.all([b.leave(), stranger.leave(), later.leave()]);
  });
});

test('the server restarts: clients come back by themselves', async () => {
  let server = await startServer({ port: 0, host: '127.0.0.1', SimClass: FakeSim });
  const { port } = server;
  const a = await player(server, 'A');
  await sleep(1500);
  const before = a.now();
  const t0 = performance.now();
  await server.close();
  assert.ok(performance.now() - t0 < 1500, 'shutdown is quick');
  await until(() => a.status === 'reconnecting', 1000);
  server = await startServer({ port, host: '127.0.0.1', SimClass: FakeSim });
  try {
    await until(() => a.status === 'online' && a.snapshot.t < before, 8000, 'the new server');
    a.act();
    await until(() => row(server, a.selfId)?.score === 1, 2000);
    await a.leave();
  } finally { await server.close(); }
});

test('no server, bad codes, full games', async () => {
  await assert.rejects(createSession({ backend: { kind: 'ws', url: 'ws://127.0.0.1:9/ws' }, code: 'ABCD', WebSocketClass: WebSocket, storage: null,
    clock: fastClock(20) }), { code: 'unreachable' });
  await withServer({ limits: { rooms: 1 } }, async server => {
    for (const code of ['', '../..', 'x', 7, null, undefined, {}, 'a b c']) {
      const ws = await raw(server);
      ws.say({ t: 'hello', v: VERSION, code, name: 'A' });
      assert.equal((await ws.heard('err')).code, 'bad_code');
      assert.equal(await ws.closed, 4000);
    }
    const all = [];
    for (let i = 0; i < 10; i++) all.push(await player(server, `P${i}`));
    await assert.rejects(player(server, 'P10'), { code: 'full' });
    await assert.rejects(player(server, 'Other', { code: 'other' }), { code: 'server_full' });
    all[0].leave();
    await until(() => server.rooms.get('ROOM').clients.size === 9, 1000);
    all[0] = await player(server, 'P10');
    await Promise.all(all.map(s => s.leave()));
  });
});

/** The system clock running n times as fast. */
function fastClock(n) {
  return {
    now: () => performance.now() * n,
    after: (ms, fn) => { const h = setTimeout(fn, ms / n); return () => clearTimeout(h); },
    every: (ms, fn) => { const h = setInterval(fn, ms / n); return () => clearInterval(h); },
  };
}

test('garbage, oversized and too frequent messages cost the sender, not the game', async () => {
  await withServer({ limits: { helloMs: 300 } }, async server => {
    const good = await player(server, 'Good');
    const evil = await raw(server);
    evil.say({ t: 'hello', v: VERSION, code: 'ROOM', name: { a: 1 }, color: 'red', token: ['x'] });
    const { id } = await evil.heard('welcome');
    const junk = ['', '{', 'null', '[]', '1', '"x"', '{"t":"s"}', '{"t":"s","d":[]}', '{"t":"hello","v":2,"code":"ROOM"}', '{"t":"__proto__"}',
      '{"t":"s","d":[1,2,3,4,5,6,7,8,9,10,11]}', '{"t":"s","d":{"length":1e9}}', '[[[[[[[[[[]]]]]]]]]]', Buffer.from([0, 255, 254]),
      { t: 's', d: ['a', 0, 0, 1e999, null, 0, 0, 0, 0, 0, []] }, { t: 's', d: cs().map(() => -1) }];
    for (let i = 0; i < 100 && evil.readyState === 1; i++) { evil.say(junk[i % junk.length]); await sleep(10); }
    assert.equal(await evil.closed, 4008, 'thrown out after too much garbage');
    assert.ok(row(server, id), 'the place is kept for the grace period all the same');

    const tripper = await raw(server);                                 // makes the FakeSim throw
    tripper.say({ t: 'hello', v: VERSION, code: 'ROOM', name: 'T', color: 0 });
    await tripper.heard('welcome');
    const warn = console.warn;
    console.warn = () => {};
    tripper.say({ t: 's', d: cs({ actions: [[1, 'call']] }) });
    await sleep(100);
    console.warn = warn;

    const big = await raw(server);
    big.say({ t: 'hello', v: VERSION, code: 'ROOM', name: 'x'.repeat(5000) });
    assert.equal(await big.closed, 1009);

    const silent = await raw(server);
    assert.equal(await silent.closed, 1006, 'no hello, no connection');

    const flood = await raw(server);
    flood.say({ t: 'hello', v: VERSION, code: 'ROOM', name: 'F' });
    const { id: floodId } = await flood.heard('welcome');
    for (let i = 1; i <= 300; i++) flood.say({ t: 's', d: cs({ actions: [[i, 'enter', i]] }) });
    await sleep(200);
    const applied = server.rooms.get('ROOM').runner.sim.players.find(p => p.id === floodId).score;
    assert.ok(applied >= 70 && applied <= 100, `${applied} of 300 messages got through`);
    for (let i = 0; i < 600; i++) flood.say({ t: 's', d: cs() });
    assert.equal(await flood.closed, 4008);

    good.act();
    await sleep(300);
    assert.equal(good.status, 'online');
    assertExact(server, good);
    tripper.close();
    await good.leave();
  });
});

test('connections per address are capped', async () => {
  await withServer({ limits: { connectionsPerIp: 3 } }, async server => {
    const ok = [await raw(server), await raw(server), await raw(server)];
    const more = await raw(server);
    assert.equal((await more.heard('err')).code, 'server_full');
    assert.equal(await more.closed, 4004);
    ok[0].close();
    await ok[0].closed;
    await sleep(30);
    const other = await raw(server, { 'X-Forwarded-For': '1.1.1.1, 203.0.113.9' });       // through a proxy on this machine
    other.say({ t: 'hello', v: VERSION, code: 'ROOM' });
    await other.heard('welcome');
    other.close();
    const again = await raw(server);
    again.say({ t: 'hello', v: VERSION, code: 'ROOM' });
    await again.heard('welcome');
    for (const ws of [...ok, again]) ws.close();
  });
});

test('one address may open only so many rooms, and not all at once', async () => {
  await withServer({ limits: { roomsPerIp: 4, roomBurst: 2, roomEveryMs: 400 } }, async server => {
    const open = async code => { const ws = await raw(server); ws.say({ t: 'hello', v: VERSION, code, name: code }); return ws; };
    const first = [await open('AAA'), await open('BBB')];
    for (const ws of first) await ws.heard('welcome');
    const hasty = await open('CCC');
    assert.equal((await hasty.heard('err')).code, 'busy');
    assert.equal(await hasty.closed, 1013);
    const guest = await open('AAA');
    await guest.heard('welcome');                    // joining a game that is there costs nothing
    const patient = await player(server, 'P', { code: 'DDD' });          // a real client just tries again
    assert.equal(server.rooms.size, 3);
    await sleep(450);
    const fourth = await open('EEE');
    await fourth.heard('welcome');
    await sleep(450);
    const fifth = await open('FFF');
    assert.equal((await fifth.heard('err')).code, 'limit_reached');
    assert.equal(await fifth.closed, 4004);
    fourth.say({ t: 'bye' });
    await until(() => server.rooms.size === 3, 1000);
    const next = await open('FFF');
    await next.heard('welcome');
    for (const ws of [...first, guest, next]) ws.close();
    await patient.leave();
  });
  // opening and leaving in a loop
  await withServer({}, async server => {
    let welcome = 0;
    for (let i = 0; i < 20; i++) {
      const ws = await raw(server);
      ws.say({ t: 'hello', v: VERSION, code: `LOOP${i}` });
      await Promise.race([ws.heard('welcome').then(() => { welcome++; ws.say({ t: 'bye' }); }, () => {}), ws.closed]);
    }
    assert.ok(welcome >= 3 && welcome <= 4, `${welcome} houses built`);
  });
});

test('dead connections are noticed on both sides', async () => {
  await withServer({ limits: { pingMs: 100 } }, async server => {
    // the client stops answering: a raw TCP socket that upgrades and then ignores everything
    const sock = net.connect(server.port, '127.0.0.1');
    sock.on('error', () => {});
    sock.write('GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
    const t0 = performance.now();
    await new Promise(done => { sock.on('close', done); sock.resume(); });
    assert.ok(performance.now() - t0 < 1500);
  });
  // the server falls silent without closing
  let connections = 0;
  const quiet = await startServer({ port: 0, host: '127.0.0.1', SimClass: FakeSim });
  const a = await player(quiet, 'A', { WebSocketClass: class extends WebSocket { constructor(u) { super(u); connections++; } } });
  quiet.rooms.get('ROOM').runner.setPaused(true);
  await until(() => connections === 2, 7000, 'a new attempt');
  quiet.rooms.get('ROOM').runner.setPaused(false);
  await until(() => a.status === 'online', 3000);
  await a.leave();
  await quiet.close();
});

test('a page from before an update is sent away for good, whatever it knows of versions', async () => {
  await withServer({}, async server => {
    for (const v of [undefined, 1, VERSION + 1, '2']) {
      const old = await raw(server);
      old.say({ t: 'hello', v, code: 'ROOM', name: 'Old' });
      assert.equal(await old.closed, 4005);
      assert.equal(old.got.find(m => m.t === 'err').code, 'version');
    }
    assert.equal(server.rooms.size, 0);
    // the client side: one attempt, no reconnecting
    let sockets = 0;
    class Outdated extends WebSocket { constructor(u) { super(u); sockets++; } send(data) { super.send(String(data).replace(`"v":${VERSION}`, '"v":1')); } }
    await assert.rejects(player(server, 'Old', { WebSocketClass: Outdated }), { code: 'version', message: /reload/ });
    assert.equal(sockets, 1);
  });
});

test('info and room list', async () => {
  await withServer({}, async server => {
    const base = `http://127.0.0.1:${server.port}/`;
    const info = await (await fetch(`${base}api/info`)).json();
    assert.deepEqual([info.tung, info.v], [1, VERSION]);
    let list = null;
    const stop = listRooms({ kind: 'ws' }, l => { list = l; }, { fetchFn: (p, o) => fetch(new URL(p, base), o) });
    await until(() => list, 1000);
    assert.deepEqual(list, []);
    const a = await player(server, 'Anna'), b = await player(server, 'Ben');
    a.action('start');
    await until(() => list.length && list[0].players === 2 && list[0].phase === 'hiding', 5000, 'the list to update');
    assert.deepEqual(list, [{ code: 'ROOM', players: 2, max: 10, phase: 'hiding', host: 'Anna' }]);
    stop();
    await a.leave(); await b.leave();
  });
});

test('static files: types, caching, compression, and no way out of public/', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tung-'));
  await mkdir(path.join(dir, 'public/js'), { recursive: true });
  await writeFile(path.join(dir, 'secret.txt'), 'secret');
  await writeFile(path.join(dir, 'public/index.html'), '<h1>hi</h1>');
  await writeFile(path.join(dir, 'public/js/a b.js'), '// code\n'.repeat(500));
  await writeFile(path.join(dir, 'public/.env'), 'KEY=1');
  await symlink(path.join(dir, 'secret.txt'), path.join(dir, 'public/link.txt'));
  const get = (server, p, headers = {}, method = 'GET') => new Promise((done, fail) => {
    // http.request sends the path as it is, fetch would normalise ".."
    http.request({ host: '127.0.0.1', port: server.port, path: p, headers, method }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', fail).end();
  });
  await withServer({ publicDir: path.join(dir, 'public') }, async server => {
    const index = await get(server, '/?x=1');
    assert.equal(index.body.toString(), '<h1>hi</h1>');
    assert.match(index.headers['content-type'], /text\/html/);
    const js = await get(server, '/js/a%20b.js', { 'accept-encoding': 'gzip' });
    assert.match(js.headers['content-type'], /text\/javascript/);
    assert.equal(js.headers['content-encoding'], 'gzip');
    assert.ok(js.body.length < 200);
    assert.equal((await get(server, '/js/a%20b.js')).body.length, 4000);
    assert.equal((await get(server, '/js/a%20b.js', { 'if-none-match': js.headers.etag })).status, 304);
    assert.equal((await get(server, '/', {}, 'HEAD')).body.length, 0);
    assert.equal((await get(server, '/', {}, 'POST')).status, 405);
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/js/../../secret.txt', '/..%5csecret.txt', '//etc/passwd', '/%2fetc%2fpasswd',
      '/.env', '/link.txt', '/%00', '/%', '/js', '/js/', '/nope.js', '/index.html%00.png', '/..', '/....//secret.txt']) {
      const r = await get(server, p);
      assert.equal(r.status, 404, p);
      assert.ok(!/secret|KEY|root:/.test(r.body), p);
    }
  });
  await rm(dir, { recursive: true });
});

test('ws url follows the page', () => {
  assert.equal(defaultWsUrl('http://10.0.0.5:3000/?a=1#ROOM'), 'ws://10.0.0.5:3000/ws');
  assert.equal(defaultWsUrl('https://example.org/games/tung/index.html'), 'wss://example.org/games/tung/ws');
});

test('npm start: prints its address, plays the real game, stops cleanly on SIGTERM', async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server/server.js', import.meta.url))], { env: { ...process.env, PORT: '0' } });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  const exit = new Promise(done => child.on('exit', done));
  try {
    await until(() => /localhost:\d+/.test(out), 8000, 'the address');
    const port = Number(out.match(/localhost:(\d+)/)[1]);
    const s = await player({ port }, 'Real');
    await until(() => s.snapshot?.players.some(p => p.id === s.selfId), 5000, 'a snapshot');
    s.action('settings', { bots: 4 });
    s.action('start');
    await until(() => s.snapshot.phase === 'hiding' && s.snapshot.players.length === 5, 8000, 'the round to start');
    await s.leave();
    child.kill('SIGTERM');
    assert.equal(await Promise.race([exit, sleep(4000)]), 0);
  } finally { child.kill('SIGKILL'); }
  assert.doesNotMatch(out, /Error|failed/);
});
