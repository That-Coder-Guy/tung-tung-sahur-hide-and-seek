import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeSnapshot, decodeSnapshot, encodeClient, decodeClient, cleanName, cleanSettings, cleanColor,
  SNAPSHOT_MAX_BYTES, CLIENT_MAX_BYTES, MAX_EVENTS, MAX_ACTIONS, VERSION,
} from '../public/js/shared/protocol.js';
import { rng, DEFAULT_SETTINGS } from '../public/js/shared/constants.js';
import { MAX_LOG, BAYS_KEPT } from '../public/js/shared/fracture.js';
import { ITEM, SEARCH, THINGS } from '../public/js/shared/arms.js';
import { fakeArms } from './helpers/fake-arms.mjs';
import { miniLevel } from './helpers/house.mjs';

const bytes = o => new TextEncoder().encode(JSON.stringify(o)).length;
const wire = o => JSON.parse(JSON.stringify(o));
const close = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);

const T = 7_654_321;
const makePlayer = (i, over = {}) => ({
  id: `player-${i}`, name: `Kid ${i}`, color: i % 10, bot: i > 2, role: i === 1 ? 'seeker' : 'hider', status: i === 4 ? 'caught' : 'alive',
  ep: 3 + i, x: 10.123 + i, y: 0.456, z: 20.987 - i, yaw: -1.234 + i, pitch: 0.321, crouch: i % 2 === 0, sprint: i % 3 === 0, air: i === 2, moving: i !== 0,
  spot: i === 3 ? 7 : -1, breath: 0.42, swingAt: i === 1 ? T - 150 : 0, swingReadyAt: i === 1 ? T + 800 : 0, callReadyAt: 0, tauntReadyAt: T + 5000,
  revealUntil: i === 5 ? T + 3000 : 0, score: 123 + i, roundScore: 45, seeks: 1, catches: 2, caughtAt: i === 4 ? T - 12345 : 0, ack: 99, noSpotUntil: 0,
  ult: i === 1 ? 0.5 : 0, slamAt: i === 1 ? T - 1500 : 0, stunUntil: i === 5 ? T + 1200 : 0,
  stunDir: i === 5 ? 63 : 0, stunKind: i === 5 ? 2 : 0, planks: i % 4, bag: i % 3 ? [[1 + i, 1], [ITEM.SHOTGUN, 6]] : [[0, 0], [0, 0]], found: i % 2 === 1,
  job: i === 2 ? 2 : i === 3 ? 1 : 0, jobId: i === 2 ? 3 : i === 3 ? 71 : 0, jobAt: i === 2 || i === 3 ? T - 700 : 0, useReadyAt: i === 5 ? T + 900 : 0, shotAt: i === 5 ? T - 99 : 0, shotItem: i === 5 ? 3 : 0, ...over,
});
const makeSnapshot = (over = {}) => ({
  v: VERSION, term: 3, seq: 4567, t: T, phase: 'seeking', phaseStart: T - 60000, phaseEnd: T + 120000, round: 2, rounds: 5, seed: 987654321, eid: 510,
  seekerId: 'player-1', leaderId: 'player-0', settings: { ...DEFAULT_SETTINGS }, doors: [true, false, true, false],
  log: [...Array.from({ length: 41 }, (_, i) => i * 977), 200000 + 36 * 2 ** 18, 5, 201234], boards: Uint8Array.of(0, 2, 1, 0, 0, 2, 0), slam: { at: T - 600, x: 20.25, y: 3, z: 11.5, by: 'player-1' },
  players: Array.from({ length: 6 }, (_, i) => makePlayer(i)),
  things: [{ id: 2, item: ITEM.CLOCK, mode: 1, x: 12.35, y: 6.45, z: 5.65, yaw: 0, pitch: 0, by: 'player-0', n: 1, at: T + 1000 }, { id: 255, item: ITEM.GLOCK, mode: 0, x: 0, y: 0, z: 39.95, yaw: Math.PI, pitch: 0, by: '', n: 15, at: 0 },
    { id: 7, item: ITEM.BAZOOKA, mode: 2, x: 1.05, y: 1, z: 2, yaw: Math.PI / 2, pitch: -0.31, by: 'player-2', n: 1, at: T - 250 }],
  opened: [true, false, false, true, true], drawn: [3, 2],
  wood: { kids: 5, hp: 47, falls: 2, foot: true, drag: 3, jolt: { n: 15, kind: 2, dir: 44 }, guardUntil: T + 7000, calmUntil: T + 1, joltUntil: 0, holdUntil: T + 2500, blindUntil: T + 3000, dragUntil: T + 4000 },
  call: { at: T - 900, by: 'player-1', x: 11, y: 3.3, z: 12, targets: ['player-0', 'player-2', 'player-5'], answered: ['player-0'], failed: ['player-5'], done: false },
  events: [
    { id: 491, t: T - 1800, type: 'swing', by: 'player-1' },
    { id: 492, t: T - 1700, type: 'hit', by: 'player-1', target: 'player-4', x: 3.21, y: 3.02, z: 4.56 }, { id: 493, t: T - 1600, type: 'whiff', by: 'player-1' },
    { id: 495, t: T - 1500, type: 'search', by: 'player-1', spot: 4, found: true }, { id: 496, t: T - 1400, type: 'door', door: 2, open: false, by: 'player-2', x: 9.5, y: 6, z: 8, r: 12 },
    { id: 497, t: T - 1300, type: 'enter', by: 'player-3', spot: 7 }, { id: 498, t: T - 1200, type: 'leave', by: 'player-3', spot: 7 },
    { id: 499, t: T - 1100, type: 'noise', x: 1.5, y: 0, z: 2.5, r: 11, kind: 'rustle', by: 'player-3' }, { id: 500, t: T - 900, type: 'call', by: 'player-1', x: 11, y: 3.3, z: 12 },
    { id: 501, t: T - 800, type: 'reveal', target: 'player-5', x: 1, y: 6.4, z: 2 }, { id: 502, t: T - 700, type: 'answer', by: 'player-0' },
    { id: 503, t: T - 600, type: 'taunt', by: 'player-0', points: 15 }, { id: 504, t: T - 500, type: 'set', by: 'player-0', thing: 2 },
    { id: 505, t: T - 400, type: 'break', piece: 460, by: 'player-1' }, { id: 506, t: T - 400, type: 'join', by: 'player-5' }, { id: 510, t: T, type: 'left', name: 'Gone Kid' },
  ],
  results: null, ...over,
});

test('snapshot round trip keeps everything, quantised to cm and 0.01 rad', () => {
  for (const S of [makeSnapshot(),
    makeSnapshot({ phase: 'results', results: { winner: 'hiders', reason: 'timber', final: true }, call: null, things: [], opened: Array(SEARCH.maxBoxes).fill(true), events: [] }),
    makeSnapshot({ phase: 'lobby', phaseEnd: 0, players: [], seekerId: null, leaderId: null, call: null, things: [], opened: [], events: [], doors: [], log: [], boards: new Uint8Array(24), slam: null }),
    makeSnapshot({ log: Array.from({ length: MAX_LOG }, (_, i) => (i * 7919) % 2 ** 18 + (i % 60 ? 0 : 36 * 2 ** 18)), doors: Array(48).fill(true), boards: new Uint8Array(96).fill(1) })]) {
    const D = decodeSnapshot(wire(encodeSnapshot(S)));
    assert.ok(D);
    for (const key of Object.keys(S)) if (key !== 'players') assert.deepEqual(D[key], S[key], key);
    assert.equal(D.players.length, S.players.length);
    S.players.forEach((p, i) => {
      const q = D.players[i];
      assert.deepEqual(Object.keys(q).sort(), Object.keys(p).sort());
      for (const [k, v] of Object.entries(p)) {
        if (k === 'x' || k === 'y' || k === 'z' || k === 'pitch' || k === 'breath') close(q[k], v, 0.0051, k);
        else if (k === 'yaw') close(Math.cos(q[k] - v), 1, 1e-4, k);
        else assert.deepEqual(q[k], v, k);
      }
    });
    assert.deepEqual(decodeSnapshot(wire(encodeSnapshot(D))), D, 'encoding a decoded snapshot is lossless');
  }
});

test('every event type survives the trip', () => {
  const by = 'player-1', target = 'player-2', x = 1.25, y = 5.75, z = 30.5;
  const list = [['phase', { phase: 'seeking' }], ['slam', { by, x, y, z }], ['impact', { by, x, y, z }], ['break', { piece: 455, by }], ['crack', { piece: 0, by }], ['knock', { target }], ['dodge', { by: target }],
    ['boardUp', { op: 3, by }], ['boardHit', { op: 0, by, left: 1 }], ['boardOff', { op: 22, by: target }], ['noise', { x, y, z, r: 10, kind: 'hammer', by: target }], ['noise', { x, y, z, r: 15, kind: 'crash', by: target }],
    ['loot', { by, box: 127, item: 9 }], ['snap', { thing: 255, how: 2, x, y, z }], ['boom', { by, how: 1, x, y, z }], ['clang', { by }]]
    .map(([type, data], i) => ({ id: 600 + i, t: T - 100 + i, type, ...data }));
  assert.deepEqual(decodeSnapshot(wire(encodeSnapshot(makeSnapshot({ events: list, eid: 700 })))).events, list);
});

test('timers that have passed decode as 0, departed players as nobody', () => {
  const S = makeSnapshot();
  S.players[1].swingReadyAt = T - 5; S.players[1].swingAt = T - 60000;
  S.seekerId = 'gone';
  S.events = [{ id: 510, t: T - 3, type: 'swing', by: 'gone' }];
  const D = decodeSnapshot(wire(encodeSnapshot(S)));
  assert.equal(D.players[1].swingReadyAt, 0);
  assert.equal(D.players[1].swingAt, 0);
  assert.equal(D.seekerId, null);
  assert.equal(D.events[0].by, '');
});

test('the ultimate only reads as full when it is', () => {
  const S = makeSnapshot(), read = ult => { S.players[1].ult = ult; return decodeSnapshot(wire(encodeSnapshot(S))).players[1].ult; };
  assert.deepEqual([read(0), read(0.9999), read(1)], [0, 0.99, 1]);
});

test('worst-case snapshot stays within 3000 bytes', () => {
  const id = i => `${i}`.padStart(22, 'x');
  const wide = '\u6f22'.repeat(16);                          // 3 bytes per character
  const players = Array.from({ length: 10 }, (_, i) => makePlayer(i, {
    id: id(i), name: wide, ep: 123, x: 38.88, y: 7.23, z: 37.77, yaw: -3.01, pitch: -1.44, spot: i ? 20 + i : -1, breath: 0.77,
    swingAt: i ? 0 : T - 9999, swingReadyAt: i ? 0 : T + 1300, callReadyAt: i ? 0 : T + 27999, tauntReadyAt: i ? T + 8999 : 0, revealUntil: i ? T + 4499 : 0,
    noSpotUntil: i ? T + 1499 : 0, score: 12345, roundScore: 1234, seeks: 10, catches: 45, caughtAt: i > 5 ? T - 299999 : 0, ack: 12345, ult: 0.99, slamAt: i ? 0 : T - 1999, stunUntil: T + 1199, planks: 3, role: i ? 'hider' : 'seeker',
    job: i ? 2 : 0, jobId: i ? 45 : 0, jobAt: i ? T - 1199 : 0, bag: i ? [[2, 6], [1, 15]] : [[0, 0], [0, 0]], useReadyAt: i ? T + 900 : 0, shotAt: i ? T - 900 : 0, shotItem: i ? 2 : 0, found: true, stunDir: 44, stunKind: i % 2 ? 4 : 2,
  }));
  const events = Array.from({ length: 16 }, (_, i) => ({ id: 123000 + i * 9, t: T - 1999, type: 'noise', x: 38.88, y: 6.45, z: 37.77, r: 14, kind: 'taunt', by: id(9) }));
  const S = makeSnapshot({
    t: T, seq: 123456, players, events, eid: 123200, log: Array.from({ length: MAX_LOG }, (_, i) => 2 ** 18 - 1 - i + (i < BAYS_KEPT ? 0 : i % 60 ? 19 : 36) * 2 ** 18), boards: new Uint8Array(60).fill(2), slam: { at: T - 1000, x: 38.88, y: 6.45, z: 37.77, by: id(0) }, doors: Array(30).fill(true), seekerId: id(0), leaderId: id(9), settings: { hideSec: 60, seekSec: 420, rounds: 10, bots: 9, seekerMode: 'rotate' },
    things: [...Array.from({ length: THINGS.set }, (_, i) => ({ id: 200 + i, item: i < 4 ? ITEM.BAZOOKA : ITEM.BRICKS, mode: i < 4 ? 2 : 1, x: 38.8, y: 6.45, z: 37.7, yaw: 6, pitch: 1, by: id(9), n: 3, at: T - 299999 })),
      ...Array.from({ length: THINGS.lying }, (_, i) => ({ id: 100 + i, item: 3, mode: 0, x: 38.8, y: 6.45, z: 37.7, yaw: 6, pitch: 0, by: id(9), n: 3, at: 0 }))],
    opened: Array(SEARCH.maxBoxes).fill(true), drawn: [3, 2], wood: { kids: 9, hp: 84, falls: 2, foot: true, drag: 3, jolt: { n: 5, kind: 2, dir: 44 }, guardUntil: T + 7000, calmUntil: T + 8000, joltUntil: T + 1300, holdUntil: T + 2500, blindUntil: T + 3000, dragUntil: T + 6500 },
    call: { at: T - 2900, by: id(0), x: 38.88, y: 6.45, z: 37.77, targets: players.slice(1).map(p => p.id), answered: players.slice(1, 5).map(p => p.id), failed: players.slice(5).map(p => p.id), done: true },
  });
  const size = bytes(encodeSnapshot(S));
  assert.ok(decodeSnapshot(wire(encodeSnapshot(S))));
  assert.ok(size <= SNAPSHOT_MAX_BYTES, `${size} bytes`);
  for (const p of players) p.name = 'Average Name';
  console.log(`worst case ${size} bytes, with ASCII names ${bytes(encodeSnapshot(S))}`);
  // a mass exodus: every event carries a wide name
  players.forEach(p => { p.name = wide; });
  S.events = events.map(e => ({ id: e.id, t: e.t, type: 'left', name: wide }));
  const exodus = bytes(encodeSnapshot(S));
  assert.ok(exodus <= SNAPSHOT_MAX_BYTES, `exodus ${exodus} bytes`);
});

test('client state round trip and size limit', () => {
  const cs = { name: 'Budi', color: 4, ep: 12, x: 12.345, y: 0.5, z: 39.9, yaw: 9.5, pitch: -0.7, crouch: true, sprint: false, air: true, moving: true, t: T + 0.4,
    actions: [[5, 'door', 3], [6, 'swing', 1.23456, -0.7071, T - 100.5], [7, 'settings', { bots: 4, seekerMode: 'bot' }], [8, 'answer']] };
  const D = decodeClient(wire(encodeClient(cs)));
  close(D.x, 12.345, 0.0051, 'x');
  close(Math.cos(D.yaw - 9.5), 1, 1e-4, 'yaw');
  for (const k of ['name', 'color', 'ep', 'crouch', 'sprint', 'air', 'moving']) assert.equal(D[k], cs[k]);
  assert.equal(D.t, T);
  assert.deepEqual(D.actions, [[5, 'door', 3], [6, 'swing', 1.235, -0.71, T - 100], [7, 'settings', { bots: 4, seekerMode: 'bot' }], [8, 'answer']]);

  const full = { hideSec: 60, seekSec: 420, rounds: 10, bots: 9, seekerMode: 'rotate' };
  cs.name = '\u6f22'.repeat(16); cs.t = 1e12; cs.ep = 1e9;
  for (const make of [i => [1e9 - 40 + i, 'settings', full], i => [1e9 - 40 + i, 'swing', -3.141, -1.57, 1e12 - i]]) {
    cs.actions = Array.from({ length: 30 }, (_, i) => make(i));
    const enc = encodeClient(cs), dec = decodeClient(wire(enc));
    assert.ok(bytes(enc) <= CLIENT_MAX_BYTES, `${bytes(enc)} bytes`);
    assert.ok(dec.actions.length >= 5 && dec.actions.length <= MAX_ACTIONS);
    assert.equal(dec.actions[0][0], 1e9 - 40, 'oldest actions go first');
  }
});

test('unusable actions turn into acked no-ops, hopeless ones are dropped', () => {
  const base = wire(encodeClient({ name: 'A', color: 0, ep: 1, x: 1, y: 0, z: 1, yaw: 0, pitch: 0, t: 0, actions: [] }));
  const actions = raw => { base[10] = raw; return decodeClient(wire(base)).actions; };
  assert.deepEqual(actions([[1, 'fly'], [2, 'door', -1], [3, 'door', '1'], [4, 'swing', 1, 2], [5, 'settings', 7], [6, '__proto__'], [7, 'constructor'], [8, 'board', -1]]),
    [1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, 'none']));
  assert.deepEqual(actions([['1', 'start'], [0, 'start'], [-4, 'start'], [1.5, 'start'], null, 'start', [2e9, 'start'], [3, 'taunt', 'extra']]), [[3, 'taunt']]);
  assert.deepEqual(actions([[1, 'settings', { bots: 999, hideSec: 'x', rounds: null, evil: 1, seekerMode: 'nope' }]]), [[1, 'settings', { bots: 9 }]]);
});

test('a swing carries where he looks, up and down too; without it, it is nothing', () => {
  const sent = a => decodeClient(wire(encodeClient({ name: 'A', color: 0, ep: 0, x: 0, y: 6.2, z: 0, yaw: 0, pitch: 1.2, t: 0, actions: [a] })));
  assert.deepEqual(sent([1, 'swing', 0.5, -1.4, 77]).actions, [[1, 'swing', 0.5, -1.4, 77]]);
  for (const bad of [[1, 'swing', 0.5, 77], [1, 'swing', 0.5, 3, 77], [1, 'swing', 0.5, null, 77]]) assert.deepEqual(sent(bad).actions, [[1, 'none']]);
  assert.equal(sent([1, 'skip']).y, 6.2);
});

test('using something takes six numbers, and nothing longer jams the queue', () => {
  const sent = a => decodeClient(wire(encodeClient({ name: 'A', color: 0, ep: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, t: 0, actions: [a] }))).actions;
  assert.deepEqual(sent([7, 'use', ITEM.SHOTGUN, 7.5, -0.12345, 1234.6]), [[7, 'use', 2, 1.217, -0.123, 1235]]);
  assert.deepEqual(sent([7, 'use', 2, 1, 0, 1234, 5]), [], 'seven are too many');
  for (const bad of [[0, 0, 0, 0], [9, 0, 0, 0], [1.5, 0, 0, 0], [1, NaN, 0, 0], [1, 0, 2.5, 0], [1, 0, 0], []]) assert.deepEqual(sent([7, 'use', ...bad]), [[7, 'none']]);
  assert.deepEqual([['swap'], ['stop'], ['search', 71], ['take', 255], ['take'], ['decoy']].map(a => sent([1, ...a])[0]), [[1, 'swap'], [1, 'stop'], [1, 'search', 71], [1, 'take', 255], [1, 'none'], [1, 'none']]);
});

test('the fake snapshot for the other builders is a real one', () => {
  const S = fakeArms(miniLevel()), D = decodeSnapshot(wire(encodeSnapshot(S)));
  assert.ok(D);
  assert.deepEqual(D.things.map(d => [d.id, d.item, d.mode, d.n, d.at]), S.things.map(d => [d.id, d.item, d.mode, d.n, d.at]));
  assert.deepEqual([D.opened, D.drawn, D.wood, D.players.map(p => p.bag)], [S.opened, S.drawn, S.wood, S.players.map(p => p.bag)]);
});

test('snapshots of any other version are refused', () => {
  const good = wire(encodeSnapshot(makeSnapshot()));
  for (const v of [1, 2, 4, '3', undefined]) assert.equal(decodeSnapshot({ ...good, v }), null);
  assert.equal(decodeSnapshot({ v: 1, t: 5, m: [], q: [] }), null, 'the format of version 1');
});

test('skip is an action of its own', () => {
  assert.deepEqual(decodeClient(wire(encodeClient({ name: 'A', color: 0, ep: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, t: 0, actions: [[1, 'skip'], [2, 'skip', 5]] }))).actions, [[1, 'skip'], [2, 'skip']]);
});

test('cleaning names, colours and settings', () => {
  assert.equal(cleanName('  Tung\n\tTung \u202e Sahur the Great '), 'Tung Tung Sahur');
  assert.equal(cleanName('\u0000\u200b'), 'Player');
  assert.equal(cleanName(undefined), 'Player');
  assert.equal(cleanName('a'.repeat(1e6)).length, 16);
  const cut = cleanName('123456789012345\u{1f635}');            // the emoji would straddle the limit
  assert.equal(cut, '123456789012345');
  assert.equal(cleanName('ok \u{1f635}'), 'ok \u{1f635}');
  assert.ok(cleanName('\ud800x\udc00y').isWellFormed?.() ?? true);
  assert.equal(cleanColor(13), 3);
  assert.equal(cleanColor(-1), 0);
  assert.equal(cleanColor('2'), 0);
  assert.deepEqual(cleanSettings({ hideSec: 1, seekSec: 1e9, rounds: 2.4, bots: -5, seekerMode: 'bot' }), { hideSec: 10, seekSec: 420, rounds: 2, bots: 0, seekerMode: 'bot' });
  assert.deepEqual(cleanSettings({ hideSec: NaN, seekSec: Infinity, rounds: '3', bots: null, x: 1 }), DEFAULT_SETTINGS);
  assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS);
});

// ---- hostile input ----------------------------------------------------------------------

const JUNK = [null, undefined, NaN, Infinity, -Infinity, -1, 0, 1, 0.5, 1e6, 1e13, 1e308, '', '0', 'x'.repeat(5000), [], {}, [[]], true, false, '__proto__',
  { length: 5 }, { v: 1 }, [1, 2, 3], { toString: null }, -0, 2 ** 53, '\ud800'];
function junk(rand, depth = 0) {
  const r = rand();
  if (r < 0.7 || depth > 3) return JUNK[Math.floor(rand() * JUNK.length)];
  const n = Math.floor(rand() * 12);
  if (r < 0.85) return Array.from({ length: n }, () => junk(rand, depth + 1));
  return Object.fromEntries(Array.from({ length: n }, () => ['vmqthgdpcklerbw'[Math.floor(rand() * 15)], junk(rand, depth + 1)]));
}
/** Replaces, removes or duplicates one random node somewhere inside a JSON value. */
function mutate(root, rand) {
  let node = root;
  for (let depth = 0; depth < 6; depth++) {
    const keys = Object.keys(node), key = keys[Math.floor(rand() * keys.length)];
    if (key === undefined) return;
    if (node[key] && typeof node[key] === 'object' && rand() < 0.75) { node = node[key]; continue; }
    const r = rand();
    if (typeof node[key] === 'string' && node[key].length > 100 && r < 0.9) {              // the packed part: other characters, or the end missing
      const a = [...node[key]];
      for (let k = 0; k < 1 + rand() * 3; k++) a[Math.floor(rand() * a.length)] = 'ABCxyz019-_ \u00e9'[Math.floor(rand() * 13)];
      node[key] = a.join('').slice(0, rand() < 0.2 ? Math.floor(rand() * a.length) : undefined);
      return;
    }
    if (r < 0.15) { if (Array.isArray(node)) node.splice(key, 1); else delete node[key]; }
    else if (r < 0.25 && Array.isArray(node)) node.splice(key, 0, structuredClone(node[key]));
    else if (r < 0.5 && typeof node[key] === 'number') node[key] += Math.floor((rand() - 0.5) * 10 ** Math.floor(rand() * 8));
    else node[key] = junk(rand);
    return;
  }
}
const finite = o => { for (const v of Object.values(o)) { if (typeof v === 'number') assert.ok(Number.isFinite(v)); else if (v && typeof v === 'object') finite(v); } };

test('decodeSnapshot survives 20000 hostile inputs', () => {
  const rand = rng(1), good = wire(encodeSnapshot(makeSnapshot()));
  let accepted = 0;
  for (let i = 0; i < 20000; i++) {
    let o;
    if (i % 4 === 0) o = junk(rand); else { o = structuredClone(good); for (let k = 0; k <= rand() * 3; k++) mutate(o, rand); }
    const S = decodeSnapshot(o);
    if (!S) { assert.equal(S, null); continue; }
    accepted++;
    finite(S);
    assert.ok(S.players.length <= 10 && S.events.length <= MAX_EVENTS);
    assert.deepEqual(decodeSnapshot(wire(encodeSnapshot(S))), S, 'whatever is accepted is a proper snapshot');
  }
  assert.ok(accepted > 500 && accepted < 15000, `${accepted} accepted`);
});

test('decodeClient survives 20000 hostile inputs', () => {
  const rand = rng(2);
  const good = wire(encodeClient({ name: 'A', color: 1, ep: 2, x: 3, y: 0, z: 4, yaw: 1, pitch: 0, t: 5, actions: [[1, 'door', 2], [2, 'swing', 1, 0, 2], [5, 'use', 1, 1, 0, 2], [4, 'board', 2], [3, 'settings', { bots: 2 }]] }));
  let accepted = 0;
  for (let i = 0; i < 20000; i++) {
    let o;
    if (i % 4 === 0) o = junk(rand); else { o = structuredClone(good); for (let k = 0; k <= rand() * 3; k++) mutate(o, rand); }
    const cs = decodeClient(o);
    if (!cs) { assert.equal(cs, null); continue; }
    accepted++;
    finite(cs);
    assert.ok(cs.name.length <= 16 && cs.actions.length <= MAX_ACTIONS && cs.actions.every(a => Number.isInteger(a[0]) && typeof a[1] === 'string'));
  }
  assert.ok(accepted > 500, `${accepted} accepted`);
});

test('incoherent game states are refused', () => {
  const bad = change => { const S = makeSnapshot(); change(S); return decodeSnapshot(wire(encodeSnapshot(S))); };
  assert.equal(bad(S => { S.players[2].role = 'seeker'; }), null, 'two seekers');
  assert.equal(bad(S => { S.players[2].spot = 7; }), null, 'two hiders in one spot');
  assert.equal(bad(S => { S.phaseEnd = 0; }), null, 'a round without an end');
  assert.equal(bad(S => { S.phase = 'results'; }), null, 'results phase without results');
  assert.equal(bad(S => { S.players[2].id = 'player-0'; }), null, 'duplicate ids');
  assert.equal(bad(S => { S.events[1].id = 491; }), null, 'event ids must increase');
  assert.equal(bad(S => { S.players[2].jobId = 7; }), null, 'nailing up an opening that is not there');
  assert.equal(bad(S => { S.players[2].jobAt = 0; }), null, 'a job without a start');
  assert.equal(bad(S => { S.boards[0] = 3; }), null, 'more boards than there can be');
  assert.equal(bad(S => { S.things[1].id = 2; }), null, 'two things with one id');
  assert.equal(bad(S => { S.things[0].at = 0; }), null, 'a clock that never rings');
  assert.equal(bad(S => { S.things[1].mode = 1; }), null, 'a Glock set up like a trap');
  assert.equal(bad(S => { S.things[0].item = ITEM.JUNK; }), null, 'junk on the floor');
  assert.equal(bad(S => { S.players[0].bag = [[2, 7], [0, 0]]; }), null, 'more shells than a kid can carry');
  assert.equal(bad(S => { S.players[0].bag = [[9, 1], [0, 0]]; }), null, 'junk in the bag');
  assert.equal(bad(S => { S.wood.hp = 116; }), null, 'more wood than he is made of');
});
