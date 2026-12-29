import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, moveMods, nextSeed, NOISE_RADIUS } from '../public/js/shared/sim.js';
import { encodeSnapshot, decodeSnapshot, encodeClient, decodeClient } from '../public/js/shared/protocol.js';
import {
  SWING, SPOT, DOOR, CALL, TAUNT, FINAL, SCORE, RESULTS_MS, MAX_PLAYERS, PLAYER_COLORS, ROLE, SLAM, BOARD, rng,
} from '../public/js/shared/constants.js';
import { applyChange, createActor, stepActor, floorUnder, overlaps } from '../public/js/shared/physics.js';
import { ARMS, ITEM, JOB, WOOD, JUMP_REST_MS, getBoxes, woodFor } from '../public/js/shared/arms.js';
import { getOpenings, breakDistance } from '../public/js/shared/breakables.js';
import { needOf, hitCode, slamCode } from '../public/js/shared/fracture.js';
import { SimClock } from '../public/js/net/timer.js';
import { generateLevel } from '../public/js/shared/level.js';
import { miniLevel } from './helpers/house.mjs';

const levels = new Map();
const getLevel = seed => levels.get(seed) ?? levels.set(seed, { ...miniLevel(), seed }).get(seed);
const houses = new Map();                                 // the real thing: three storeys, one of five generated houses per seed
const house = n => houses.get(n) ?? houses.set(n, generateLevel(n)).get(n);
const getHouse = seed => ({ ...house(seed % 5 + 1), seed });
const wire = o => JSON.parse(JSON.stringify(o));
const YARD = [22, 5];                                     // open lawn north of the house, nothing within 4 m

/** Drives a Sim the way clients do: every message goes through the real codec. */
class Game {
  constructor(ids, settings = {}, seed = 1, get = getLevel) {
    this.getLevel = get;
    this.sim = new Sim({ seed, getLevel: get });
    this.seqs = new Map();
    for (const id of ids) this.sim.addPlayer(id, { name: id, color: 0 });
    if (ids.length) this.act(ids[0], 'settings', { bots: 0, hideSec: 10, seekSec: 120, ...settings });
  }
  p(id) { return this.sim.player(id); }
  get S() { return decodeSnapshot(wire(encodeSnapshot(this.sim.snapshot()))); }
  uplink(id, over = {}) {
    const p = this.p(id);
    this.sim.clientState(id, decodeClient(wire(encodeClient({ ...p, t: this.sim.t, actions: [], ...over }))));
  }
  act(id, type, ...args) {
    const seq = Math.max(this.seqs.get(id) ?? 0, this.p(id)?.ack ?? 0) + 1;
    this.seqs.set(id, seq);
    this.uplink(id, { actions: [[seq, type, ...args]] });
    return this;
  }
  step(ms) { for (let left = ms; left > 0; left -= 50) this.sim.step(Math.min(50, left)); return this; }
  /** Starts a match and skips to the hunt. Returns [seeker id, ...hider ids]. */
  hunt() {
    this.act(this.sim.leaderId, 'start').step(this.sim.settings.hideSec * 1000);
    assert.equal(this.sim.phase, 'seeking');
    return [this.sim.seekerId, ...this.sim.players.filter(p => p.role === 'hider').map(p => p.id)];
  }
  put(id, x, z, yaw = 0, y = 0) { this.sim.place(this.p(id), x, y, z); this.p(id).yaw = yaw; return this; }
  walk(id, x, z, speed = 3, over = {}) {
    const p = this.p(id);
    for (let guard = 0; guard < 400 && Math.hypot(x - p.x, z - p.z) > 0.01; guard++) {
      const d = Math.hypot(x - p.x, z - p.z), k = Math.min(1, speed * 0.05 / d);
      this.uplink(id, { x: p.x + (x - p.x) * k, z: p.z + (z - p.z) * k, moving: true, ...over });
      this.sim.step(50);
    }
    return this;
  }
  /** Puts an alarm clock into the kid's hand and has him use it. */
  clock(id) { this.p(id).bag = [[ITEM.CLOCK, 1], [0, 0]]; this.p(id).useReadyAt = 0; return this.act(id, 'use', ITEM.CLOCK, 0, 0, this.sim.t); }
  types(...only) { return this.sim.log.map(e => e.type).filter(t => !only.length || only.includes(t)); }
  noises(kind) { return this.sim.log.filter(e => e.type === 'noise' && e.kind === kind); }
}
const spotOf = (type, n = 0) => getLevel(1).spots.filter(s => s.type === type)[n];
/** Breaks a whole thing (door, window, furniture) as the bat would. */
const smash = (g, id) => { const b = g.sim.pieces[id]; g.sim.wreck(g.sim.world.ruin.hit(hitCode(b, b.x, b.y, b.z, b.x + 1, b.y, b.z))); assert.ok(g.sim.isBroken(id)); };
/** Tears down the wall around an opening: blows left and right of it until the frame is gone. */
const tearDown = (g, o, sides = [-1, 1]) => {
  const q = g.sim.pieces[o.piece], host = g.sim.pieces[q.host], along = o.axis === 'x' ? 'x' : 'z', w = (q.box[`${along}1`] - q.box[`${along}0`]) / 2;
  for (const side of sides) for (const y of [0.4, 1.2, 2]) for (let i = 0; i < 13; i++) {
    const at = { x: o.x, z: o.z, [along]: o[along] + side * (w + 0.15) };
    g.sim.wreck(g.sim.world.ruin.hit(hitCode(host, at.x, y, at.z, at.x + 1, y, at.z + 1)));
  }
};
/** The opening he is nailing up or prying open, or -1. */
const nailing = p => (p.job === JOB.BOARD ? p.jobId : -1);
const clocks = g => g.sim.things.filter(d => d.item === ITEM.CLOCK && d.mode === 1), hasClock = p => p.bag[0][0] === ITEM.CLOCK;
const clampTo40 = v => Math.min(39.5, Math.max(0.5, v));
const whole = g => g.sim.world.ruin.log.length === 0;
/** Points `id` at an x,z target. */
const aim = (g, id, x, z) => Math.atan2(-(x - g.p(id).x), -(z - g.p(id).z));
const swing = (g, id, yaw = g.p(id).yaw, rt = g.sim.t, pitch = 0) => g.act(id, 'swing', yaw, pitch, rt);

// ---- lobby ------------------------------------------------------------------------------

test('lobby: leader, settings, bots and non-leader attempts', () => {
  const g = new Game(['a', 'b']);
  assert.equal(g.sim.leaderId, 'a');
  g.act('b', 'settings', { seekSec: 60, bots: 9 }).act('b', 'start');
  assert.equal(g.sim.settings.seekSec, 120);
  assert.equal(g.sim.phase, 'lobby');
  g.act('a', 'settings', { seekSec: 9999, hideSec: -4, rounds: 3.6, bots: 100, seekerMode: 'bot' });
  assert.deepEqual(g.sim.settings, { seekSec: 420, hideSec: 10, rounds: 4, bots: 9, seekerMode: 'bot' });
  assert.equal(g.sim.players.length, MAX_PLAYERS, 'bots are trimmed to the player limit');
  g.act('a', 'settings', { seekerMode: 'chaos', bots: 2 });
  assert.equal(g.sim.settings.seekerMode, 'bot');
  assert.equal(g.sim.players.filter(p => p.bot).length, 2);
  g.act('a', 'start').act('a', 'settings', { seekSec: 100 });
  assert.equal(g.sim.settings.seekSec, 420, 'no settings changes during a round');
  g.act('b', 'lobby');
  assert.equal(g.sim.phase, 'hiding');
  g.act('a', 'lobby');
  assert.equal(g.sim.phase, 'lobby');
  assert.ok(g.sim.players.every(p => p.role === 'none' && p.status === 'alive'));
  g.sim.removePlayer('a');
  assert.equal(g.sim.leaderId, 'b');
  g.act('b', 'start');
  assert.equal(g.sim.phase, 'hiding');
});

test('capacity: humans replace bots, the eleventh human is refused, bot ids cannot be claimed', () => {
  const g = new Game(['h0'], { bots: 9 });
  for (let i = 1; i < 10; i++) {
    assert.ok(g.sim.addPlayer(`h${i}`, { name: 'x', color: i }));
    assert.equal(g.sim.players.length, 10);
  }
  assert.equal(g.sim.players.filter(p => p.bot).length, 0);
  assert.equal(g.sim.addPlayer('h10', { name: 'x' }), null);
  assert.equal(g.sim.addPlayer('h3', { name: 'other' }).id, 'h3', 'joining twice is harmless');
  g.sim.removePlayer('h5');
  assert.equal(g.sim.players.length, 10, 'a bot takes the free seat');
  assert.equal(g.sim.addPlayer('bot:1', {}), null);
  assert.equal(g.sim.addPlayer('', {}), null);
  const [bot] = g.sim.players.filter(p => p.bot);
  assert.equal(g.sim.addPlayer(bot.id, {}), null);
});

test('a human joining a full running round takes a hider bot seat as spectator', () => {
  const g = new Game(['a'], { bots: 9, rounds: 5 });
  g.act('a', 'start').step(1000);
  assert.equal(g.sim.players.length, 10);
  assert.equal(g.sim.addPlayer('late', { name: 'late' }).status, 'spectating');
  assert.equal(g.sim.players.length, 10);
  assert.equal(g.sim.phase, 'hiding');
});

test('names are cleaned and colours stay distinct', () => {
  const g = new Game(['a', 'b', 'c'], { bots: 7 });
  assert.equal(new Set(g.sim.players.map(p => p.color)).size, 10);
  g.uplink('b', { name: '  Long \u0007 name that goes on', color: 4 });
  assert.equal(g.p('b').name, 'Long name that g');
  assert.equal(g.p('b').color, 4, 'a bot gives way');
  assert.equal(new Set(g.sim.players.map(p => p.color)).size, 10);
  g.uplink('c', { color: 4 });
  assert.notEqual(g.p('c').color, 4, 'another human does not');
  const kept = g.p('c').color;
  g.uplink('c', { color: 4 });
  assert.equal(g.p('c').color, kept);
  assert.ok(g.sim.players.every(p => PLAYER_COLORS[p.color]));
});

// ---- match flow -------------------------------------------------------------------------

test('phases run hiding, seeking, results, next round, lobby on time', () => {
  const g = new Game(['a', 'b'], { rounds: 2 });
  const seed = g.sim.seed;
  g.act('a', 'start');
  assert.deepEqual([g.sim.phase, g.sim.round, g.sim.rounds], ['hiding', 1, 2]);
  assert.equal(g.sim.seed, seed, 'round 1 is played on the map the lobby already shows');
  assert.equal(g.sim.phaseEnd - g.sim.phaseStart, 10000);
  g.step(9950);
  assert.equal(g.sim.phase, 'hiding');
  g.step(50);
  assert.equal(g.sim.phase, 'seeking');
  g.step(119950);
  assert.equal(g.sim.phase, 'seeking');
  g.step(50);
  assert.equal(g.sim.phase, 'results');
  assert.deepEqual(g.sim.results, { winner: 'hiders', reason: 'time', final: false });
  g.step(RESULTS_MS);
  assert.deepEqual([g.sim.phase, g.sim.round, g.sim.seed], ['hiding', 2, nextSeed(seed)]);
  assert.equal(g.sim.results, null);
  g.step(130000);
  assert.equal(g.sim.results.final, true);
  g.step(RESULTS_MS);
  assert.deepEqual([g.sim.phase, g.sim.round, g.sim.seekerId], ['lobby', 0, null]);
  assert.equal(g.p('a').score > 0, true, 'final scores stay visible in the lobby');
  g.act('a', 'start');
  assert.equal(g.p('a').score, 0, 'and are reset by a new match');
});

test('the leader can skip the results screen', () => {
  const g = new Game(['a', 'b'], { rounds: 2 });
  g.hunt();
  g.act('a', 'skip');
  assert.equal(g.sim.phase, 'seeking', 'not the hunt');
  g.step(120000).act('b', 'skip').act('a', 'start');
  assert.equal(g.sim.phase, 'results', 'not by anybody else, not by a late click on Start');
  g.act('a', 'skip').act('a', 'skip');
  assert.deepEqual([g.sim.phase, g.sim.round], ['hiding', 2]);
  g.step(130000).act('a', 'skip').act('a', 'skip');
  assert.equal(g.sim.phase, 'lobby', 'a double click on the final board ends in the lobby');
});

test('a leader cannot stop the game by asking for one new house after the other', () => {
  const g = new Game(['a', 'b']);
  let built = 0;
  g.sim.getLevel = seed => { built++; return getLevel(seed); };
  for (let i = 0; i < 100; i++) g.act('a', 'start').act('a', 'lobby').step(50);
  assert.ok(built >= 3 && built <= 5, `${built} houses in five seconds`);
  g.step(5000);
  if (g.sim.phase === 'lobby') g.act('a', 'start');
  g.act('a', 'lobby');
  assert.equal(g.sim.phase, 'lobby', 'patience is rewarded');
});

test('nobody waits for a leader who is out of touch, and the job comes back with him', () => {
  const g = new Game(['a', 'b', 'c']);
  g.sim.setAway('a', true);
  g.step(1000);
  assert.equal(g.sim.leaderId, 'a', 'a hiccup changes nothing');
  g.sim.setAway('a', true);
  g.step(700);
  assert.equal(g.sim.leaderId, 'b');
  g.act('b', 'settings', { bots: 2 });
  assert.equal(g.sim.settings.bots, 2);
  g.sim.setAway('b', true); g.sim.setAway('c', true);
  g.step(3000);
  assert.equal(g.sim.leaderId, 'a', 'all gone: somebody has to have it');
  g.sim.setAway('b', false);
  assert.equal(g.step(50).sim.leaderId, 'b');
  g.sim.setAway('a', false);
  assert.equal(g.step(50).sim.leaderId, 'a');
});

test('players out of touch are not made Sahur, but get their turn once they are back', () => {
  const g = new Game(['a', 'b', 'c'], { rounds: 0 });
  g.act('a', 'start');
  assert.equal(g.sim.seekerId, 'a');
  const next = () => { g.sim.endRound('hiders', 'time'); g.act('a', 'skip').step(3000); return g.sim.seekerId; };
  g.sim.setAway('b', true);
  assert.equal(next(), 'c');
  assert.equal(g.sim.rounds, 3, 'b still has a turn to come');
  g.sim.setAway('b', false);
  assert.equal(next(), 'b');
  const h = new Game(['a', 'b'], { rounds: 3, bots: 1 });
  for (const id of ['a', 'b']) h.sim.setAway(id, true);
  h.act('a', 'start');
  assert.equal(h.sim.seekerId, 'a', 'with everybody away it does not matter');
});

test('whoever returns to a match brings score and turns along, and the match grows no longer', () => {
  const g = new Game(['a', 'b', 'c'], { rounds: 0 });
  g.act('a', 'start');
  assert.equal(g.sim.rounds, 3);
  g.sim.removePlayer('a');
  g.sim.addPlayer('a', { name: 'a', color: 1 }, { score: 417, roundScore: 5, seeks: 1, catches: 2, ack: 40 });
  const { score, seeks, ack, status } = g.p('a');
  assert.deepEqual([score, seeks, ack, status, g.sim.rounds], [417, 1, 40, 'spectating', 3]);
});

const seekers = (g, n) => {                                // who seeks in the next n rounds
  const out = [];
  for (let i = 0; i < n; i++) {
    if (g.sim.phase === 'lobby') g.act(g.sim.leaderId, 'start');
    out.push(g.step(50).sim.seekerId);
    assert.equal(g.sim.players.filter(p => p.role === 'seeker').length, 1);
    assert.equal(g.sim.players.filter(p => p.role === 'hider').length, g.sim.players.length - 1);
    g.sim.endRound('hiders', 'time');
    g.sim.leaveResults();
  }
  return out;
};

test('rotation: everyone seeks once in join order, single-round matches keep rotating', () => {
  const g = new Game(['a', 'b', 'c'], { bots: 2 });
  assert.equal(g.sim.rounds, 3);
  assert.deepEqual(seekers(g, 3), ['a', 'b', 'c']);
  assert.equal(g.sim.phase, 'lobby');
  g.act('a', 'settings', { rounds: 7 });
  assert.deepEqual(seekers(g, 7), ['a', 'b', 'c', 'a', 'b', 'c', 'a']);
  g.act('a', 'settings', { rounds: 1 });
  assert.deepEqual(seekers(g, 4), ['b', 'c', 'a', 'b']);
});

test('a lone human hides from a bot in odd rounds and seeks in even ones', () => {
  const g = new Game(['a'], { bots: 3 });
  assert.equal(g.sim.rounds, 2);
  let [r1, r2] = seekers(g, 2);
  assert.ok(r1.startsWith('bot:'));
  assert.equal(r2, 'a');
  assert.equal(g.sim.phase, 'lobby', 'two rounds with the setting at 0');
  g.act('a', 'settings', { rounds: 1 });
  assert.deepEqual(seekers(g, 1), ['a']);
  assert.equal(g.sim.phase, 'lobby');
  g.act('a', 'settings', { rounds: 4 });
  assert.deepEqual(seekers(g, 4).map(id => id === 'a'), [false, true, false, true]);
});

test('impossible line-ups are fixed with a bot', () => {
  const g = new Game(['a'], { bots: 0 });
  assert.equal(g.sim.players.length, 2, 'one bot joins a lone human');
  g.act('a', 'settings', { seekerMode: 'bot' });
  assert.ok(seekers(g, 2).every(id => id.startsWith('bot:')));
  const two = new Game(['a', 'b'], { bots: 0, seekerMode: 'bot' });
  assert.equal(two.sim.players.length, 3);
  assert.equal(two.sim.rounds, 2);
  assert.ok(seekers(two, 2).every(id => id.startsWith('bot:')));
  const full = new Game(Array.from({ length: 10 }, (_, i) => `h${i}`), { seekerMode: 'bot' });
  assert.deepEqual(seekers(full, 1), ['h0'], 'ten humans leave no seat for a bot seeker');
});

test('late joiners spectate, extend an everyone-seeks-once match and play the next round', () => {
  const g = new Game(['a', 'b']);
  const [, hider] = g.hunt();
  g.sim.addPlayer('c', { name: 'c', color: 5 });
  assert.deepEqual([g.p('c').role, g.p('c').status], ['none', 'spectating']);
  assert.equal(g.sim.rounds, 3);
  const before = { ...g.p('c') };
  g.uplink('c', { x: before.x + 0.2 });
  g.act('c', 'taunt').act('c', 'enter', 0).act('c', 'door', 0).act('c', 'swing', 0, 0);
  assert.equal(g.p('c').x, before.x);
  assert.deepEqual([g.p('c').spot, g.p('c').score], [-1, 0]);
  g.put(hider, ...YARD).put('a', YARD[0], YARD[1] + 1);
  swing(g, 'a');
  g.step(500);
  assert.equal(g.sim.results?.reason, 'all_caught', 'a spectator does not count as a hider');
  g.step(RESULTS_MS);
  assert.deepEqual([g.p('c').role, g.p('c').status, g.sim.seekerId], ['hider', 'alive', 'b']);
  g.sim.endRound('hiders', 'time');
  g.step(RESULTS_MS);
  assert.equal(g.sim.seekerId, 'c');
  assert.equal(g.sim.round, 3);
});

test('seeker leaving ends the round for the hiders, in either phase', () => {
  for (const wait of [2000, 20000]) {
    const g = new Game(['a', 'b', 'c']);
    g.act('a', 'start').step(wait);
    g.sim.removePlayer('a');
    assert.deepEqual(g.sim.results, { winner: 'hiders', reason: 'seeker_left', final: false });
    assert.equal(g.sim.leaderId, 'b');
    assert.ok(g.p('b').score >= SCORE.surviveBonus);
    assert.ok(g.types().includes('left'));
    g.step(RESULTS_MS);
    assert.deepEqual([g.sim.phase, g.sim.seekerId], ['hiding', 'b']);
  }
});

test('last hider leaving', () => {
  const g = new Game(['a', 'b']);
  g.hunt();
  g.sim.removePlayer('b');
  assert.deepEqual([g.sim.results.winner, g.sim.results.reason], ['seeker', 'no_hiders']);
  assert.equal(g.p('a').score, 0);
  g.step(RESULTS_MS);
  assert.equal(g.sim.players.length, 2, 'a bot fills in for the next round');

  const h = new Game(['a', 'b', 'c']);
  h.hunt();
  h.sim.catchHider(h.p('a'), h.p('b'));
  h.sim.removePlayer('c');
  assert.equal(h.sim.results.reason, 'all_caught', 'one was caught, the other gave up');
});

test('everybody leaving never breaks the sim', () => {
  const g = new Game(['a', 'b'], { bots: 2 });
  g.hunt();
  g.sim.removePlayer('a'); g.sim.removePlayer('b');
  assert.equal(g.sim.leaderId, null);
  g.step(30000);
  assert.equal(g.sim.players.filter(p => p.role === 'seeker').length <= 1, true);
});

// ---- scoring ----------------------------------------------------------------------------

test('scoring: survival seconds, survive bonus, catches, clean sweep', () => {
  const g = new Game(['a', 'b', 'c']);
  g.hunt();
  g.step(10000).step(200);
  assert.equal(g.p('b').score, 10);
  assert.equal(g.p('a').score, 0);
  g.sim.catchHider(g.p('a'), g.p('b'));
  assert.deepEqual([g.p('a').score, g.p('a').catches], [SCORE.catch, 1]);
  g.step(109800);
  assert.equal(g.sim.results.reason, 'time');
  assert.equal(g.p('b').score, 10, 'nothing after being caught');
  assert.equal(g.p('c').score, 120 + SCORE.surviveBonus);
  assert.equal(g.p('c').roundScore, g.p('c').score);
  g.step(RESULTS_MS);
  assert.deepEqual([g.p('c').roundScore, g.p('c').score, g.p('a').score], [0, 120 + SCORE.surviveBonus, 60], 'totals carry over, round scores do not');

  const h = new Game(['a', 'b']);
  h.hunt();
  h.sim.catchHider(h.p('a'), h.p('b'));
  h.step(50);
  assert.equal(h.sim.results.reason, 'all_caught');
  assert.equal(h.p('a').score, SCORE.catch + SCORE.allCaught);
});

// ---- hiding spots -----------------------------------------------------------------------

test('spots: enter, occupancy, reach, walls, leave, re-enter delay', () => {
  const g = new Game(['a', 'b', 'c']);
  g.act('a', 'start');
  const spot = spotOf('bush', 3), { exit } = spot;
  g.put('b', exit.x, exit.z);
  const ep = g.p('b').ep;
  g.act('b', 'enter', spot.id);
  assert.deepEqual([g.p('b').spot, g.p('b').x, g.p('b').z, g.p('b').ep], [spot.id, spot.x, spot.z, ep + 1]);
  g.put('c', exit.x, exit.z).act('c', 'enter', spot.id);
  assert.equal(g.p('c').spot, -1, 'one hider per spot');
  g.uplink('b', { x: spot.x + 0.3, yaw: 1 });
  assert.equal(g.p('b').x, spot.x, 'no walking inside a spot');
  assert.equal(g.p('b').yaw, 1, 'but looking around');
  g.act('b', 'enter', spotOf('bush', 0).id).clock('b');
  assert.equal(g.p('b').spot, spot.id);
  g.act('b', 'leave');
  assert.deepEqual([g.p('b').spot, g.p('b').x, g.p('b').z], [-1, exit.x, exit.z]);
  g.act('b', 'enter', spot.id);
  assert.equal(g.p('b').spot, -1, 'not right after leaving');
  g.act('c', 'enter', spot.id);
  assert.equal(g.p('c').spot, spot.id, 'someone else may');
  g.act('c', 'leave').step(SPOT.reenterMs);
  g.act('b', 'enter', spot.id);
  assert.equal(g.p('b').spot, spot.id);

  g.put('c', spot.x, spot.box.z1 + SPOT.reach + 1).act('c', 'enter', spotOf('bin', 0).id);
  assert.equal(g.p('c').spot, -1, 'out of reach');
  for (const bad of [999, 1e9, -1]) g.act('c', 'enter', bad);
  assert.equal(g.p('c').spot, -1);
  assert.deepEqual(g.types('enter', 'leave').slice(-3), ['enter', 'leave', 'enter']);
});

test('spots cannot be entered through a wall, nor by the seeker', () => {
  const g = new Game(['a', 'b']);
  g.act('a', 'start');
  const laundry = spotOf('laundry', 0);                     // kitchen, x 10.5..11.5, z 14.5..15.5, wall right behind it
  g.put('b', 11, 16.4).act('b', 'enter', laundry.id);       // the hall side of that wall, 0.9 m away
  assert.equal(g.p('b').spot, -1);
  g.put('b', laundry.exit.x, laundry.exit.z).act('b', 'enter', laundry.id);
  assert.equal(g.p('b').spot, laundry.id);
  g.act('b', 'leave').step(10000);
  g.put('a', laundry.exit.x, laundry.exit.z).act('a', 'enter', laundry.id);
  assert.equal(g.p('a').spot, -1);
});

test('every spot of the level can be entered from its exit', () => {
  const g = new Game(['a', 'b']);
  g.act('a', 'start');
  for (const s of g.sim.level.spots) {
    g.p('b').noSpotUntil = 0;
    g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id);
    assert.equal(g.p('b').spot, s.id, `${s.type} ${s.id}`);
    g.act('b', 'leave');
  }
});

test('breath drains in a spot, then coughs until the hider leaves; occupied spots rustle', () => {
  const g = new Game(['a', 'b'], { seekSec: 200 });
  g.act('a', 'start');
  const s = spotOf('wardrobe');
  g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id).step(10000);
  assert.ok(g.p('b').breath > 0.99, 'no need to hold your breath before the hunt');
  const heard = { cough: [], rustle: [] };
  const listen = ms => { for (let i = 0; i < ms; i += 50) { const id = g.sim.eventId; g.step(50); for (const e of g.sim.log) if (e.id > id && heard[e.kind]) heard[e.kind].push(g.sim.t); } };
  const t0 = g.sim.phaseStart;
  listen(39000);
  assert.equal(heard.cough.length, 0);
  assert.ok(Math.abs(g.p('b').breath - 0.025) < 0.01);
  listen(21000);
  assert.deepEqual(heard.cough.map(t => Math.round((t - t0 - SPOT.stuffyMs) / 1000)), [0, 9, 18]);
  assert.equal(g.p('b').breath, 0);
  assert.ok(heard.rustle.length >= 4 && heard.rustle.length <= 7, `${heard.rustle.length} rustles in 60 s`);
  for (let i = 1; i < heard.rustle.length; i++) {
    const gap = heard.rustle[i] - heard.rustle[i - 1];
    assert.ok(gap >= SPOT.rustleMinMs && gap <= SPOT.rustleMaxMs + 100, `rustle gap ${gap}`);
  }
  g.act('b', 'leave');
  heard.cough = []; heard.rustle = [];
  listen(10000);
  assert.deepEqual(heard, { cough: [], rustle: [] });
  assert.ok(g.p('b').breath > 0.45 && g.p('b').breath < 0.55, 'half the breath is back after 10 s');
});

// ---- doors ------------------------------------------------------------------------------

test('doors: toggle, cooldown, reach, walls, blocked doorway, frozen seeker', () => {
  const g = new Game(['a', 'b']);
  g.act('a', 'start');
  const door = g.sim.level.doors[0];                        // kitchen <-> hall, leaf along x at z 15.75
  g.put('b', door.x, door.z - 1).act('b', 'door', 0);
  assert.equal(g.sim.world.doors[0], true);
  const e = g.sim.log.at(-1);
  assert.deepEqual([e.type, e.door, e.open, e.by, e.x, e.z, e.r], ['door', 0, true, 'b', door.x, door.z, 12]);
  g.act('b', 'door', 0);
  assert.equal(g.sim.world.doors[0], true, 'cooldown');
  g.step(DOOR.toggleCooldownMs).put('b', door.x, door.z).act('b', 'door', 0);
  assert.equal(g.sim.world.doors[0], true, 'not while standing in the doorway');
  g.put('b', door.x + 0.4, door.z + 1).act('b', 'door', 0);
  assert.equal(g.sim.world.doors[0], false, 'from the other side');
  g.step(1000).put('b', door.x, door.z - 4).act('b', 'door', 0);
  assert.equal(g.sim.world.doors[0], false, 'out of reach');
  // hugging the wall right beside the door works, being on the far side of another wall does not
  g.put('b', door.x - 1.4, door.z - 0.55).act('b', 'door', 0);
  assert.equal(g.sim.world.doors[0], true);
  const side = g.sim.level.doors[5];                        // kitchen <-> bathroom, leaf along z at x 17.25
  g.put('b', side.x - 1, 16.5).act('b', 'door', 5);         // in the hall, round two walls
  assert.equal(g.sim.world.doors[5], false);
  g.put('a', door.x, door.z - 1).step(1000).act('a', 'door', 0);
  assert.equal(g.sim.world.doors[0], true, 'the blindfolded seeker cannot use doors');
  g.step(9000).act('a', 'door', 0);
  assert.equal(g.sim.world.doors[0], false, 'later he can');
  for (const bad of [99, 1000]) g.act('b', 'door', bad);
});

test('a player who still saw the door open may finish walking through it', () => {
  const g = new Game(['a', 'b', 'c']);
  g.act('a', 'start');
  const door = g.sim.level.doors[0];
  g.put('b', door.x, door.z - 1.2).act('b', 'door', 0).step(1000);
  g.put('c', door.x, door.z + 0.9).act('b', 'door', 0);
  assert.equal(g.sim.world.doors[0], false);
  g.step(100).uplink('c', { z: door.z + 0.5 });
  g.step(100).uplink('c', { z: door.z - 0.1 });
  g.step(100).uplink('c', { z: door.z - 0.5 });
  assert.ok(Math.abs(g.p('c').z - (door.z - 0.5)) < 0.01);
  g.step(1000).uplink('c', { z: door.z + 0.6 });
  assert.ok(g.p('c').z < door.z, 'but nobody walks through a door that has been shut for a while');
});

// ---- the bat ----------------------------------------------------------------------------

/** Seeker in the yard facing north, hider at (dx, dz) from him. */
function duel(dx, dz, ids = ['a', 'b', 'c'], settings) {
  const g = new Game(ids, settings);
  g.hunt();
  g.put('a', ...YARD).put('b', YARD[0] + dx, YARD[1] + dz).step(500);
  return g;
}

test('swing: windup, hit, scoring, ghost', () => {
  const g = duel(0, -1.5);
  const t0 = g.sim.t, ep = g.p('b').ep;
  swing(g, 'a', 0);
  assert.deepEqual([g.p('a').swingAt, g.p('a').swingReadyAt], [t0, t0 + SWING.cooldownMs]);
  g.step(200);
  assert.equal(g.p('b').status, 'alive', 'still winding up');
  g.step(50);
  assert.deepEqual([g.p('b').status, g.p('b').caughtAt, g.p('b').ep], ['caught', g.sim.t, ep + 1]);
  assert.deepEqual([g.p('a').catches, g.p('a').score], [1, SCORE.catch]);
  const hit = g.sim.log.find(e => e.type === 'hit');
  assert.deepEqual([hit.by, hit.target], ['a', 'b']);
  g.step(500);
  assert.deepEqual(g.types('swing', 'hit', 'whiff'), ['swing', 'hit']);
  assert.equal(g.p('a').swingReadyAt, t0 + SWING.cooldownMs, 'no penalty for a hit');
  const { x } = g.p('b');
  g.uplink('b', { x: x + 0.2 });
  g.act('b', 'taunt').clock('b').act('b', 'answer').act('b', 'door', 0);
  assert.deepEqual([g.p('b').x, hasClock(g.p('b')), g.types('taunt', 'set').length], [x, true, 0], 'ghosts cannot do anything');
});

test('swing: cooldown and whiff penalty', () => {
  const g = duel(0, 10);
  const t0 = g.sim.t;
  swing(g, 'a', 0);
  g.step(400);
  assert.deepEqual(g.types('swing', 'whiff'), ['swing', 'whiff']);
  const ready = t0 + SWING.cooldownMs + SWING.whiffExtraMs;
  assert.equal(g.p('a').swingReadyAt, ready);
  g.step(800);
  swing(g, 'a', 0);
  assert.equal(g.p('a').swingAt, t0, 'not ready yet');
  g.step(100);
  swing(g, 'a', 0);
  assert.equal(g.p('a').swingAt, ready);
  // hammering the button gives no extra swings
  let count = 0;
  for (let i = 0; i < 400; i++) { const before = g.p('a').swingAt; swing(g, 'a', 0); if (g.p('a').swingAt !== before) count++; g.step(50); }
  assert.ok(count <= Math.ceil(20000 / (SWING.cooldownMs + SWING.whiffExtraMs)) + 1, `${count} swings in 20 s`);
});

test('swing: arc and range', () => {
  const cases = [
    [0, -1.9, true], [0, -2.1, false], [1.0, -1.0, true], [-1.0, -1.0, true], [1.6, -0.2, false], [0, 1.0, false], [0.1, 0.1, true],
  ];
  for (const [dx, dz, caught] of cases) {
    const g = duel(dx, dz);
    swing(g, 'a', 0);
    g.step(400);
    assert.equal(g.p('b').status === 'caught', caught, `hider at ${dx}, ${dz}`);
  }
  const multi = duel(0.5, -1.2);
  multi.put('c', YARD[0] - 0.6, YARD[1] - 1.1).step(100);
  swing(multi, 'a', 0);
  multi.step(400);
  assert.equal(multi.p('a').catches, 2, 'one sweep can catch two');
  assert.equal(multi.sim.results.reason, 'all_caught');
});

test('swing: the bat stays live, so a hider running into it is caught; leaving in time is safe', () => {
  const g = duel(0, -2.4);
  swing(g, 'a', 0);
  g.step(250);
  assert.equal(g.p('b').status, 'alive');
  g.uplink('b', { z: g.p('b').z + 0.5 });
  g.step(100);
  assert.equal(g.p('b').status, 'caught');

  const h = duel(0, -1.8);
  swing(h, 'a', 0);
  h.walk('b', YARD[0], YARD[1] - 3, 5);
  h.step(400);
  assert.equal(h.p('b').status, 'alive', 'outran the windup');
});

test('swing: walls protect, open windows do not', () => {
  const g = duel(0, 5);
  g.put('a', 23.5, 8.6).put('b', 23.5, 9.85).step(500);      // the north wall is between them
  swing(g, 'a', Math.PI);
  g.step(500);
  assert.equal(g.p('b').status, 'alive');
  g.put('a', 20.5, 8.6).put('b', 20.5, 9.85).step(1500);     // the bathroom window
  swing(g, 'a', Math.PI);
  g.step(500);
  assert.equal(g.p('b').status, 'caught');
});

// ---- destruction ------------------------------------------------------------------------

test('walls crack, then open: bodies and bats get through, the hole lasts until the next round', () => {
  const g = duel(0, 5, ['a', 'b', 'c'], { rounds: 3 });
  g.put('a', 23.5, 8.6).put('b', 23.5, 9.95).step(500);
  const { ruin } = g.sim.world, wall = g.sim.pieces.find(q => q.kind === 'wall' && q.axis === 'x' && 23.5 > q.box.x0 && 23.5 < q.box.x1 && Math.abs(q.z - 9.25) < 0.1);
  swing(g, 'a', Math.PI);
  g.step(500);
  assert.equal(ruin.log.length, 1, 'one swing, one impact');
  assert.ok(ruin.marks[wall.id].length === 1 && !g.types().includes('whiff'), 'hitting a wall is no whiff');
  assert.deepEqual(g.sim.log.filter(e => ['crack', 'break'].includes(e.type)).map(e => [e.piece, e.by]), [[wall.id, 'a']]);
  g.step(500);
  const need = needOf(wall); assert.ok(need >= 8);
  for (let n = 2; n <= need; n++) {
    swing(g, 'a', Math.PI);
    g.step(500);
    assert.equal(ruin.log.length, 1, 'one place, one entry'); assert.equal(ruin.progress(wall.id)[0].blows, n);
    assert.equal(g.p('b').status, 'alive', 'the wall took that swing');
    if (n < need) g.step(600);
  }
  g.step(600);
  swing(g, 'a', Math.PI);
  g.step(500);
  assert.equal(g.p('b').status, 'caught');
  g.put('c', 23.5, 8.6).walk('c', 23.5, 10.2);
  assert.ok(g.p('c').z > 10, 'and a hider can run through the hole');
  assert.deepEqual(g.S.log, ruin.log, 'late joiners see it in the snapshot');
  g.sim.endRound('hiders', 'time');
  g.step(RESULTS_MS);
  assert.ok(whole(g));
});

test('the bat smashes closed doors for good; the leaf shields whoever is behind it', () => {
  const g = duel(0, 5);
  const door = g.sim.level.doors[0];
  g.put('a', door.x, door.z - 0.8).put('b', door.x, door.z + 0.7).step(500);
  swing(g, 'a', Math.PI);
  g.step(500);
  assert.deepEqual([g.sim.world.doors[0], g.p('b').status], [true, 'alive']);
  assert.deepEqual(g.types('break', 'crack', 'door', 'whiff'), ['break']);
  g.put('c', door.x, door.z + 1.2).act('c', 'door', 0);
  assert.equal(g.sim.world.doors[0], true, 'a broken door cannot be closed');
  g.step(1000);
  swing(g, 'a', Math.PI);
  g.step(500);
  assert.equal(g.p('b').status, 'caught', 'the second swing goes through');
});

test('swing searches spots: occupants are dragged out, the spot is smashed', () => {
  const g = duel(0, 5);
  const s = spotOf('wardrobe'), piece = g.sim.pieces.find(b => b.spot === s.id);
  g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id);
  g.put('a', s.exit.x, s.exit.z).step(500);
  swing(g, 'a', aim(g, 'a', s.x, s.z) + Math.PI);
  g.step(1500);
  assert.equal(g.p('b').status, 'alive', 'facing away');
  swing(g, 'a', aim(g, 'a', s.x, s.z));
  g.step(500);
  assert.deepEqual([g.p('b').status, g.p('b').spot, g.p('b').x, g.p('b').z], ['caught', -1, s.exit.x, s.exit.z]);
  assert.deepEqual(g.sim.log.filter(e => e.type === 'search').map(e => [e.spot, e.found]), [[s.id, true]]);
  assert.ok(g.sim.isBroken(piece.id));
  g.put('c', s.exit.x, s.exit.z).act('c', 'enter', s.id);
  assert.equal(g.p('c').spot, -1, 'nobody hides in splinters');

  const empty = spotOf('bush', 3);
  g.put('a', empty.exit.x, empty.exit.z).step(1500);
  swing(g, 'a', aim(g, 'a', empty.x, empty.z));
  g.step(500);
  assert.deepEqual(g.sim.log.filter(e => e.type === 'search').map(e => [e.spot, e.found]), [[empty.id, false]]);
  assert.deepEqual(g.types('break', 'whiff'), ['break']);
});

test('the outer fence never breaks', () => {
  const g = duel(0, 5);
  g.put('a', 20, 1.2).step(500);
  for (let i = 0; i < 3; i++) { swing(g, 'a', 0); g.step(1500); }
  assert.ok(whole(g));
});

test('every spot can be searched from its exit, and not through a wall', () => {
  const g = duel(0, 5, ['a', 'b', 'c'], { seekSec: 400 });
  for (const s of g.sim.level.spots) {
    g.sim.wreck(g.sim.world.ruin.sync([]));
    Object.assign(g.p('b'), { status: 'alive', noSpotUntil: 0 });
    g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id);
    g.put('a', s.exit.x, s.exit.z).step(1500);
    swing(g, 'a', aim(g, 'a', s.x, s.z));
    g.step(500);
    assert.equal(g.p('b').status, 'caught', `${s.type} ${s.id}`);
  }
  const h = duel(0, 5);
  const laundry = spotOf('laundry', 0);
  h.put('b', laundry.exit.x, laundry.exit.z).act('b', 'enter', laundry.id);
  h.put('a', 11, 16.4).step(500);
  for (let i = 0; i < 2; i++) { swing(h, 'a', 0); h.step(1500); }
  assert.equal(h.p('b').status, 'alive', 'the first two swings only open the wall');
});

test('lag compensation: hits count where the seeker saw the hider, up to 350 ms back', () => {
  const run = rewindMs => {
    const g = duel(0, -1.8);
    g.p('b').yaw = 0;
    // the hider sprints away north at 5 m/s; the seeker swings at what he saw rewindMs ago
    for (let i = 0; i < 4; i++) { g.uplink('b', { z: g.p('b').z - 0.25 }); g.sim.step(50); }
    swing(g, 'a', 0, g.sim.t - rewindMs);
    for (let i = 0; i < 8; i++) { g.uplink('b', { z: g.p('b').z - 0.25 }); g.sim.step(50); }
    return g.p('b').status;
  };
  assert.equal(run(0), 'alive');
  const g = duel(0, -1.8);
  for (let i = 0; i < 7; i++) { g.sim.step(50); g.uplink('b', { z: g.p('b').z - 0.2 }); }
  const s = g.sim.sample(g.p('b'), g.sim.t - 125);
  assert.ok(Math.abs(s.z - (g.p('b').z + 0.2 + 0.5)) < 0.011, 'history interpolates between ticks');
  g.step(700);
  assert.ok(g.sim.aux.get('b').history.length >= 10 && g.sim.aux.get('b').history[0].t <= g.sim.t - 500);

  // standing in range until 300 ms before the blow lands
  const late = rt => {
    const h = duel(0, -1.8);
    swing(h, 'a', 0, h.sim.t - rt);
    for (let i = 0; i < 7; i++) { h.sim.step(50); h.uplink('b', { z: h.p('b').z - 0.25 }); }
    h.step(300);
    return h.p('b').status;
  };
  assert.equal(late(0), 'alive');
  assert.equal(late(200), 'caught');
  assert.equal(late(1e9), 'caught', 'absurd rewinds are clamped, not refused');
  assert.equal(late(-1e6), 'alive', 'nor can the future be hit');
  const clamped = duel(0, -1.8);
  swing(clamped, 'a', 0, 0);
  assert.equal(clamped.sim.aux.get('a').swing.rewind, SWING.maxRewindMs);
});

test('lag compensation covers spots and never blends across a teleport', () => {
  const g = duel(0, 5);
  const s = spotOf('bush', 3);
  g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id);
  g.put('a', s.exit.x, s.exit.z).step(500);
  swing(g, 'a', aim(g, 'a', s.x, s.z), g.sim.t - 300);
  g.step(100).act('b', 'leave').step(400);                  // left after the seeker had already seen him inside
  assert.equal(g.p('b').status, 'caught');

  const h = duel(0, 5);
  h.put('b', 5, 5).step(300).put('b', 35, 5).step(50);
  for (let ms = 0; ms < 200; ms += 7) assert.ok([5, 35].includes(h.sim.sample(h.p('b'), h.sim.t - ms).x));
});

test('hiders, spectators and a blindfolded seeker cannot swing or call', () => {
  const g = new Game(['a', 'b']);
  g.act('a', 'start').step(1000);
  swing(g, 'a'); g.act('a', 'call');
  assert.deepEqual([g.p('a').swingAt, g.sim.call], [0, null]);
  g.step(9000);
  swing(g, 'b'); g.act('b', 'call');
  assert.deepEqual([g.p('b').swingAt, g.sim.call], [0, null]);
});

// ---- the ground slam ----------------------------------------------------------------------

/** Seeker with a full bar at (x, z). */
const charged = (g, x, z) => { g.put('a', x, z); g.p('a').ult = 1; return g; };
const WAVE_MS = SLAM.radius / SLAM.speed * 1000;

test('slam: charges by itself and with catches, only for the seeker, only when full', () => {
  const g = new Game(['a', 'b', 'c', 'd'], { seekSec: 200, rounds: 3 });
  g.act('a', 'start').step(9000);
  assert.equal(g.p('a').ult, 0, 'not before the hunt');
  g.step(1000 + SLAM.chargeMs / 2);
  assert.ok(Math.abs(g.p('a').ult - 0.5) < 0.01);
  g.act('a', 'slam');
  assert.equal(g.p('a').slamAt, 0);
  g.sim.catchHider(g.p('a'), g.p('d'));
  assert.ok(Math.abs(g.p('a').ult - 0.5 - SLAM.catchCharge) < 0.01);
  g.step(SLAM.chargeMs / 2 - SLAM.chargeMs * SLAM.catchCharge - 1000);
  assert.ok(g.p('a').ult < 1);
  g.step(1100);
  assert.equal(g.p('a').ult, 1);
  g.p('b').ult = 1;
  g.act('b', 'slam');
  assert.equal(g.p('b').slamAt, 0);
  g.act('a', 'slam');
  assert.deepEqual([g.p('a').slamAt, g.p('a').ult], [g.sim.t, 0]);
  g.step(100).act('a', 'slam');
  assert.equal(g.types('slam').length, 1);
  g.sim.endRound('hiders', 'time');
  g.step(RESULTS_MS);
  assert.ok(g.sim.players.every(p => p.ult === 0 && p.slamAt === 0) && g.sim.slam === null);
});

test('slam: rooted through windup and recovery, no other attacks meanwhile', () => {
  const g = charged(duel(0, 10), ...YARD).act('a', 'slam');
  const t0 = g.sim.t, { x, ep } = g.p('a');
  g.step(100).uplink('a', { x: x + 0.3 });
  assert.ok(Math.abs(g.p('a').x - x - 0.3) < 0.01, 'steps already on their way still count');
  g.step(400).uplink('a', { x: x + 0.6, yaw: 1 });
  assert.deepEqual([Math.round(g.p('a').x * 10) / 10, g.p('a').yaw, g.p('a').ep], [x + 0.3, 1, ep]);
  swing(g, 'a'); g.act('a', 'call');
  assert.deepEqual([g.p('a').swingAt, g.sim.call], [0, null]);
  g.step(350);
  assert.equal(g.sim.slam, null);
  g.step(50);
  assert.deepEqual(g.sim.slam, { at: t0 + SLAM.windupMs, x: g.p('a').x, y: 0, z: g.p('a').z, by: 'a' });
  assert.deepEqual(g.types('slam', 'impact'), ['slam', 'impact']);
  assert.equal(moveMods(g.sim, g.p('a')).frozen, true);
  g.step(SLAM.recoverMs);
  assert.equal(moveMods(g.sim, g.p('a')).frozen, false);
  g.uplink('a', { x: x + 0.6 });
  assert.ok(Math.abs(g.p('a').x - x - 0.6) < 0.01);
  swing(g, 'a');
  assert.ok(g.p('a').swingAt > 0);
  g.step(WAVE_MS + 1500);
  assert.deepEqual([g.sim.slam, g.p('a').slamAt], [null, 0]);
});

test('slam: asked for in the middle of a swing it follows the swing', () => {
  const g = charged(duel(0, 10), ...YARD);
  g.act('a', 'swing', 0, 0, g.sim.t).step(150).act('a', 'slam');
  assert.equal(g.p('a').slamAt, 0);
  const at = g.sim.t;
  for (let i = 0; i < 20 && !g.p('a').slamAt; i++) g.step(33);
  assert.ok(g.p('a').slamAt > at && g.p('a').slamAt - at < 300);
});

test('slam: not while swinging or calling', () => {
  const g = charged(duel(0, 10), ...YARD);
  swing(g, 'a');
  g.act('a', 'slam');
  assert.equal(g.p('a').slamAt, 0);
  g.sim.player('a').ult = 0;                                   // and the wish does not outlive the bar
  g.step(500);
  g.sim.player('a').ult = 1;
  g.act('a', 'call').act('a', 'slam');
  assert.equal(g.p('a').slamAt, 0);
  g.step(2700).act('a', 'slam');
  assert.ok(g.p('a').slamAt > 0);
});

test('slam: the wave breaks everything it reaches, in order of distance, and nothing beyond its radius', () => {
  const g = charged(duel(0, 10), 15, 14);
  g.clock('b').act('a', 'slam').step(SLAM.windupMs);
  const { pieces, world } = g.sim, { ruin } = world, dist = b => breakDistance(b, 15, 14), things = pieces.filter(b => ['door', 'window', 'prop', 'hedge'].includes(b.kind));
  for (let ms = 0; ms < WAVE_MS + 200; ms += 50) {
    const front = Math.min(SLAM.radius, ms / 1000 * SLAM.speed);
    // doors and windows may also go with the wall around them; the front counts in steps of 0.25 m
    for (const b of things) {
      if (dist(b) > front && (b.host < 0 || dist(pieces[b.host]) > front)) assert.ok(!ruin.isGone(b.id), `${b.kind} at ${dist(b)}, front ${front}`);
      if (dist(b) <= front - 0.25) assert.ok(ruin.isGone(b.id), `${b.kind} at ${dist(b)}, front ${front}`);
    }
    for (const b of pieces) if (b.kind === 'wall' && dist(b) > front) assert.equal(ruin.ver[b.id], 0, `wall at ${dist(b)}, front ${front}`);
    g.step(50);
  }
  const gone = kind => pieces.filter(b => b.kind === kind && ruin.isGone(b.id)).length;
  for (const kind of ['window', 'door', 'prop']) assert.ok(gone(kind) > 0 && gone(kind) < pieces.filter(b => b.kind === kind).length, kind);
  const walls = r => pieces.filter(b => b.kind === 'wall' && dist(b) < r), near = walls(4), wide = walls(5), holed = near.filter(b => ruin.ver[b.id]).length, worn = wide.filter(b => ruin.ver[b.id] || ruin.energy[b.id].some(e => e >= 25)).length;
  assert.ok(near.length > 3 && holed >= near.length * 0.9, `walls near him are holed: ${holed} of ${near.length}`); assert.ok(worn >= wide.length * 0.95, `farther out they are cracked: ${worn} of ${wide.length}`);
  const through = near.reduce((n, b) => n + ruin.dead[b.id].filter((d, c) => !b.open[c] && (d & 0x1ffe) === 0x1ffe).length, 0), all = near.reduce((n, b) => n + b.open.filter(o => !o).length, 0); assert.ok(through > 0 && through < all / 3, `most of the wall stands: ${through} of ${all} columns are open`);
  for (const d of g.sim.level.doors) if (g.sim.isBroken(g.sim.doorPiece[d.id])) assert.equal(world.doors[d.id], true);
  assert.deepEqual(g.types('break', 'crack'), [], 'no event per piece');
  assert.equal(clocks(g).length, 0, 'an alarm clock within its reach goes, too');
  assert.ok(g.S && JSON.stringify(encodeSnapshot(g.sim.snapshot())).length < 3000);
});

test('slam: hiders are knocked down when the wave arrives, unless they jump it; nobody is caught', () => {
  const g = new Game(['a', 'near', 'jumper', 'late', 'table', 'far', 'runner']);
  g.hunt();
  charged(g, 20, 5);
  g.put('near', 24, 5).put('jumper', 20, 1.5).put('late', 14, 5).put('table', 26, 5).put('far', 32, 5).put('runner', 31.6, 4);
  g.act('a', 'slam').step(SLAM.windupMs);
  const at = g.sim.slam.at, down = {}, dodged = {};
  g.p('table').y = 0.75;                                    // standing on something is not jumping
  for (let ms = 50; ms <= 1500; ms += 50) {
    const eta = id => Math.hypot(g.p(id).x - 20, g.p(id).z - 5) / SLAM.speed * 1000;
    const jump = (id, from) => { const s = (ms - from) / 1000; if (s >= 0 && s <= 0.8) g.uplink(id, { y: Math.max(0, 4.6 * s - 5.75 * s * s), air: s < 0.8 }); };
    jump('jumper', eta('jumper') - 200);
    jump('late', eta('late') + 50);                        // in the air 0.06 s after the wave at the host: latency
    if (ms > 1000) g.uplink('runner', { x: g.p('runner').x - 0.25 });
    const id = g.sim.eventId;
    g.step(50);
    for (const e of g.sim.log) if (e.id > id) { if (e.type === 'knock') down[e.target] = g.sim.t - at; if (e.type === 'dodge') dodged[e.by] = true; }
  }
  assert.deepEqual(Object.keys(down).sort(), ['near', 'table']);
  assert.deepEqual(Object.keys(dodged).sort(), ['jumper', 'late']);
  assert.ok(down.near >= 4 / SLAM.speed * 1000 && down.near <= 4 / SLAM.speed * 1000 + 250, `${down.near} ms`);
  assert.equal(g.p('near').stunUntil, at + down.near + SLAM.stunMs);
  assert.equal(g.p('jumper').stunUntil, 0);
  assert.ok(g.sim.freeHiders.length === 6, 'the slam catches nobody');
});

/**
 * A kid as a real page plays it: it sees snapshots late (smoothed by the real clock of net/timer.js), moves at once and
 * reports back late, 15 times a second, with some messages lost. frame() after every tick of the host.
 */
class DistantKid {
  constructor(g, id, { ms: [lo, hi], loss, rand }) {
    const clock = { now: () => g.sim.t };
    Object.assign(this, { g, id, loss, rand, clock: new SimClock(clock), down: [], up: [], lastUp: 0, S: null, actor: null });
    this.delay = () => lo + rand() * (hi - lo);
  }
  frame(dt, act) {
    const { g, id } = this, { t } = g.sim, due = list => { const got = list.filter(m => m.at <= t); for (const m of got) list.splice(list.indexOf(m), 1); return got; };
    if (this.rand() >= this.loss) this.down.push({ at: t + this.delay(), S: g.S });
    for (const { S } of due(this.down)) if (!(S.t <= this.S?.t)) { this.S = S; this.clock.push(S.t); }        // latest wins
    const me = this.S?.players.find(p => p.id === id);
    if (me) {
      if (this.ep !== me.ep) { this.ep = me.ep; this.actor = createActor('hider', me.x, me.z, 0); }
      const now = this.clock.now();
      stepActor(g.sim.world, this.actor, { mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, crouch: false, sprint: false, ...act(now, this.S) }, dt / 1000, moveMods(this.S, me, now));
      if (t - this.lastUp >= 66) {
        this.lastUp = t;
        const { x, y, z, grounded } = this.actor, cs = wire(encodeClient({ name: id, color: 1, ep: this.ep, x, y, z, yaw: 0, pitch: 0, air: !grounded, moving: false, t: now, actions: this.actions ?? [] }));
        if (this.rand() >= this.loss) this.up.push({ at: t + this.delay(), sent: t, cs });
      }
    }
    for (const { sent, cs } of due(this.up)) if (sent > (this.heard ?? 0)) { this.heard = sent; g.sim.clientState(id, decodeClient(cs)); }
  }
}
const LINKS = { near: { ms: [0, 5], loss: 0 }, usual: { ms: [30, 60], loss: 0.02 }, far: { ms: [80, 250], loss: 0.05 }, awful: { ms: [150, 280], loss: 0.2 } };

/** One slam, 5 m from a kid who jumps `ahead` ms before the wave reaches them on their own screen (null: never). @returns 'knock' | 'dodge', and when */
function jumpWave(link, ahead, seed) {
  const g = new Game(['a', 'b', 'c']);
  g.hunt();
  charged(g, 20, 5).put('b', 25, 5).put('c', 3, 38);
  const kid = new DistantKid(g, 'b', { ...link, rand: rng(seed) }), frame = 1000 / 60, from = g.sim.eventId;
  const act = (now, S) => {
    const { slamAt } = S.players.find(p => p.role === 'seeker'), left = slamAt + SLAM.windupMs + 5000 / SLAM.speed - now;
    return { jump: ahead !== null && slamAt > 0 && left <= ahead && left > ahead - 50 };
  };
  const run = ms => { for (let t = 0; t < ms; t += frame) { g.uplink('a'); g.sim.step(frame); kid.frame(frame, act); } };
  run(2500);
  g.act('a', 'slam');
  run(SLAM.windupMs + 1800);
  const verdicts = g.sim.log.filter(e => e.id > from && ['knock', 'dodge'].includes(e.type));
  assert.equal(verdicts.length, 1, 'judged exactly once');
  return { type: verdicts[0].type, late: verdicts[0].t - g.p('a').slamAt - SLAM.windupMs - 5000 / SLAM.speed };
}

test('slam: whoever jumps in time on their own screen dodges the wave, however slow the connection', () => {
  for (const [name, link] of Object.entries(LINKS)) for (const [ahead, want] of [[650, 'dodge'], [400, 'dodge'], [250, 'dodge'], [150, 'dodge'], [100, 'dodge'], [60, 'dodge'], [null, 'knock'], [-250, 'knock'], [1050, 'knock']]) {
    const runs = Array.from({ length: 6 }, (_, i) => jumpWave(link, ahead, 100 + i)), right = runs.filter(r => r.type === want).length;
    assert.ok(right >= (link.loss > 0.02 ? 5 : 6), `${name}, ${ahead ?? 'no jump'}: ${right} of 6 ${want}`);
    if (want === 'knock') assert.ok(Math.max(...runs.map(r => r.late)) < (name === 'near' ? 250 : 850), `${name}: judged ${Math.max(...runs.map(r => r.late))} ms after the wave`);
  }
});

test('slam: claiming an ancient screen buys no more than the longest delay allowed', () => {
  const g = new Game(['a', 'b', 'c']);
  g.hunt();
  charged(g, 20, 5).put('b', 25, 5).act('a', 'slam').step(SLAM.windupMs);
  const arrives = g.sim.slam.at + 5000 / SLAM.speed;
  while (!g.types('knock').length) { g.uplink('b', { t: 5 }); g.step(50); assert.ok(g.sim.t < arrives + 1000, 'the wave is never dodged by waiting'); }
});

test('slam: knocked-down hiders cannot act or run off, but fly where the wave throws them', () => {
  const g = charged(duel(0, 5), 20, 5).put('b', 23, 5);
  g.act('a', 'slam').step(SLAM.windupMs + 500);
  const { ep, stunUntil } = g.p('b');
  assert.ok(stunUntil > g.sim.t);
  assert.equal(moveMods(g.sim, g.p('b')).frozen, true);
  g.act('b', 'taunt').clock('b');
  assert.deepEqual([hasClock(g.p('b')), g.types('taunt').length], [true, 0]);
  for (let i = 1; i <= 4; i++) { g.uplink('b', { x: 23 + i * 0.25, y: 0.3, air: true }); g.step(50); }
  assert.deepEqual([g.p('b').x, g.p('b').ep], [24, ep], 'the launch is accepted');
  for (let i = 0; i < 20 && g.sim.t < stunUntil; i++) { g.uplink('b', { x: g.p('b').x + 0.32, y: 0 }); g.step(50); }
  assert.ok(g.p('b').x <= 28.01 && g.p('b').ep > ep, 'running on is not');
  g.step(1000).act('b', 'taunt');
  assert.equal(g.types('taunt').length, 1);
});

test('slam: hiders in smashed spots are thrown out, not caught', () => {
  const g = charged(duel(0, 5), 20, 5);
  const s = spotOf('bush', 0), out = spotOf('bush', 3);     // 15.5 m to the west, and far to the south
  g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id);
  g.put('c', out.exit.x, out.exit.z).act('c', 'enter', out.id);
  charged(g, s.box.x1 + 4, 5).act('a', 'slam').step(SLAM.windupMs + 200);
  assert.equal(g.p('b').spot, s.id);
  const { ep } = g.p('b');
  g.step(200);
  assert.deepEqual([g.p('b').spot, g.p('b').status, g.p('b').x, g.p('b').z, g.p('b').ep], [-1, 'alive', s.exit.x, s.exit.z, ep + 1]);
  assert.ok(g.p('b').stunUntil > g.sim.t);
  assert.equal(g.types('knock').length, 1);
  g.step(1500);
  assert.equal(g.types('knock').length, 1, 'only once');
  g.act('b', 'enter', s.id);
  assert.equal(g.p('b').spot, -1);
  assert.equal(g.p('c').spot, out.id);
});

test('slam: bots are launched outwards', () => {
  const g = new Game(['a'], { bots: 1, rounds: 1 });
  g.hunt();
  const bot = g.sim.players.find(p => p.bot);
  g.sim.aux.get(bot.id).brain = { think: () => ({ input: { yaw: 0, pitch: 0 }, actions: [] }) };      // it would jump
  charged(g, 20, 5).step(50);
  bot.spot = -1;
  g.act('a', 'slam').step(SLAM.windupMs - 50).put(bot.id, 23, 5);
  g.step(550);
  assert.ok(bot.stunUntil > 0);
  g.step(800);
  assert.ok(bot.x > 23.5 && bot.x < 26.5 && bot.y === 0, `landed at ${bot.x}`);
});

test('slam: the round may end, by the clock or without its seeker, at any moment of it', () => {
  for (const reason of ['time', 'seeker_left']) for (const ms of [50, SLAM.windupMs - 50, SLAM.windupMs, SLAM.windupMs + 300, SLAM.windupMs + WAVE_MS + 200]) {
    const g = new Game(['a', 'b', 'c'], { rounds: 3 });
    g.hunt();
    if (reason === 'time') g.step(g.sim.phaseEnd - g.sim.t - ms);
    charged(g, 20, 5).put('b', 23, 5).act('a', 'slam');
    if (reason === 'time') g.step(ms); else { g.step(ms); g.sim.removePlayer('a'); }
    assert.deepEqual([g.sim.phase, g.sim.results.reason, g.p('b').status], ['results', reason, 'alive']);
    const broken = g.sim.world.ruin.checksum();
    assert.ok(g.S);
    g.step(4000);
    assert.equal(g.sim.slam, null);
    assert.equal(g.sim.world.ruin.checksum(), broken, 'nothing moves while the results are up');
    g.step(RESULTS_MS - 4000);
    assert.equal(g.sim.phase, 'hiding');
    assert.ok(g.sim.players.every(p => p.slamAt === 0 && p.stunUntil === 0 && p.ult === 0) && whole(g));
  }
});

test('slam: a short round still gets one', () => {
  const g = new Game(['a', 'b'], { seekSec: 60 });
  g.hunt();
  g.step(20000);
  assert.ok(g.p('a').ult < 1);
  g.step(8000);
  assert.equal(g.p('a').ult, 1);
});

test('slam: a catch right after it already charges the next one', () => {
  const g = charged(duel(0, 3), ...YARD).act('a', 'slam').step(SLAM.windupMs + SLAM.recoverMs + 100);
  assert.ok(g.p('b').stunUntil > g.sim.t && g.p('a').slamAt > 0);
  g.put('a', g.p('b').x, g.p('b').z - 1, Math.PI);
  swing(g, 'a');
  g.step(400);
  assert.equal(g.p('b').status, 'caught');
  assert.ok(g.p('a').ult >= SLAM.catchCharge - 1e-9, `${g.p('a').ult}`);
});

test('slam: falling off furniture that breaks is not a jump, jumping off it is', () => {
  for (const jumps of [false, true]) {
    const g = charged(duel(0, 10), 20, 5), crate = g.sim.pieces.find(b => b.kind === 'prop' && b.x === 2.5), foot = { x: crate.x, z: crate.z };
    charged(g, foot.x + 6, foot.z).put('b', foot.x, foot.z, 0, 0.9).put('c', 36, 5).act('a', 'slam').step(SLAM.windupMs);
    const jumpAt = g.sim.slam.at + 6 / SLAM.speed * 1000 - 200;
    let fallAt = 0;
    for (let i = 0; i < 24; i++) {
      if (g.sim.isBroken(crate.id)) fallAt ||= g.sim.t;
      const s = (g.sim.t - jumpAt) / 1000, drop = fallAt ? (g.sim.t - fallAt) / 1000 : 0;
      const y = jumps && s > 0 ? Math.max(0, 0.9 + 4.6 * s - 5.75 * s * s) : Math.max(0, 0.9 - 5.75 * drop * drop);
      g.uplink('b', { y, air: y > 0 && y !== 0.9 });
      g.step(50);
    }
    assert.ok(fallAt > 0);
    assert.deepEqual(g.types('knock', 'dodge'), [jumps ? 'dodge' : 'knock']);
  }
});

test('slam: nobody slips into a hiding spot between the wave and the floor', () => {
  const g = charged(duel(0, 10), 20, 5), s = spotOf('bush', 0);
  g.put('b', s.exit.x, s.exit.z).put('a', s.exit.x + 6, s.exit.z).act('a', 'slam').step(SLAM.windupMs + 6 / SLAM.speed * 1000 - 50);
  while (!g.sim.aux.get('b').waveT) g.step(10);
  g.sim.world.ruin.gone[g.sim.spotPiece[s.id]] = 0;                          // as if the bush stood just out of the wave's reach
  g.act('b', 'enter', s.id);
  assert.equal(g.p('b').spot, -1);
  g.step(300);
  assert.equal(g.types('knock').length, 1);
});

test('a hider whose cover is smashed cannot dive into the next spot at once', () => {
  const g = duel(0, 5), s = spotOf('bush', 0), next = spotOf('bush', 1);
  g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id);
  g.sim.throwOut(g.p('b'));
  g.put('b', next.exit.x, next.exit.z).act('b', 'enter', next.id);
  assert.equal(g.p('b').spot, -1);
  g.step(SPOT.reenterMs).act('b', 'enter', next.id);
  assert.equal(g.p('b').spot, next.id);
});

test('movement: nobody climbs the air or hovers, honest jumps on and off furniture pass', () => {
  const g = duel(0, 10), crate = g.sim.pieces.find(b => b.kind === 'prop' && b.x === 2.5);
  let top = 0;
  for (let i = 0; i < 100; i++) { g.uplink('b', { y: g.p('b').y + 0.9, air: true }); g.step(50); top = Math.max(top, g.p('b').y); }
  assert.ok(top < 1.2, `climbed to ${top}`);
  g.put('b', 22, 7);
  let high = 0;
  while (high < 9000 && (!high || g.p('b').y > 0.5)) { g.uplink('b', { y: 0.9, air: true }); g.step(50); high += 50; }
  assert.ok(high < 4000, `hovered for ${high} ms`);

  // off a crate, which breaks in mid-jump
  g.put('b', crate.x, crate.z, 0, 0.9).step(100);
  const { ep } = g.p('b');
  for (let s = 0.05; s < 1; s += 0.05) {
    if (s > 0.15 && !g.sim.isBroken(crate.id)) smash(g, crate.id);
    g.uplink('b', { y: Math.max(0, 0.9 + 4.6 * s - 5.75 * s * s), air: true });
    g.step(50);
  }
  assert.equal(g.p('b').ep, ep);
  // and hopping on the spot for a minute
  for (let ms = 0; ms < 60000; ms += 50) { const s = ms % 800 / 1000; g.uplink('b', { y: 4.6 * s - 5.75 * s * s, air: true }); g.step(50); }
  assert.equal(g.p('b').ep, ep);
});

// ---- boarding up --------------------------------------------------------------------------

const DOOR0 = 0, WINDOW0 = 11;                            // kitchen <-> hall at (13.5, 15.75), kitchen window at (13.75, 9.25)
const opening = op => getOpenings(getLevel(1))[op];
/** A hunt with hider b in the kitchen, just north of its door to the hall. */
function carpenter(ids = ['a', 'b', 'c'], settings) {
  const g = new Game(ids, settings);
  g.hunt();
  return g.put('b', 13.5, 14.8).step(100);
}
const nail = (g, id, op) => g.act(id, 'board', op).step(BOARD.buildMs + 50);
const boards = (g, op) => g.sim.world.boards[op];

test('boards: nailing up takes time, one of three barricades and makes noise; nobody gets through', () => {
  const g = carpenter(), t0 = g.sim.t;
  assert.deepEqual([g.p('a').planks, g.p('b').planks], [0, BOARD.perRound]);
  g.act('c', 'door', 0).act('b', 'board', DOOR0);
  assert.deepEqual([nailing(g.p('b')), g.p('b').jobAt, moveMods(g.sim, g.p('b')).frozen], [DOOR0, t0, true]);
  g.step(BOARD.buildMs - 50);
  assert.deepEqual([boards(g, DOOR0), g.p('b').planks], [0, 3], 'not done yet');
  assert.deepEqual(g.noises('hammer').map(e => [e.t - t0, e.r, e.by]), [450, 900, 1350].map(t => [t, BOARD.noiseRadius, 'b']));
  g.step(50);
  assert.deepEqual([boards(g, DOOR0), g.p('b').planks, nailing(g.p('b')), g.p('b').jobAt], [BOARD.hp, 2, -1, 0]);
  assert.deepEqual(g.sim.log.filter(e => e.type === 'boardUp').map(e => [e.op, e.by]), [[DOOR0, 'b']]);
  assert.deepEqual([...g.S.boards], [...g.sim.world.boards], 'clients know');
  g.step(1000).act('b', 'door', 0);
  assert.equal(g.sim.world.doors[0], false, 'boarded up');
  for (const id of ['a', 'b', 'c']) {
    g.put(id, 13.5, 14.9).step(500).uplink(id, { z: 16.4 });
    assert.equal(g.p(id).z, 14.9, `${id} stays on his side`);
  }
});

test('boards: open doors are shut first, smashed doors and windows can be boarded up as well', () => {
  const g = carpenter(['a', 'b', 'c', 'd']);
  g.act('b', 'door', 0).step(500);
  assert.equal(g.sim.world.doors[0], true);
  g.act('b', 'board', DOOR0);
  assert.equal(g.sim.world.doors[0], false);
  g.step(1000).put('c', 13.5, 16.6).act('c', 'door', 0);
  assert.equal(g.sim.world.doors[0], true, 'somebody opens it meanwhile');
  g.step(BOARD.buildMs);
  assert.deepEqual([g.sim.world.doors[0], boards(g, DOOR0)], [false, BOARD.hp]);

  for (const [id, op, x, z] of [['c', DOOR0 + 1, 20.5, 14.8], ['d', WINDOW0, 13.75, 10.1]]) {
    const o = opening(op);
    smash(g, o.piece);
    nail(g.put(id, x, z), id, op);
    assert.equal(boards(g, op), BOARD.hp, 'over the hole');
    const far = o.axis === 'x' && z > o.z ? o.z - 0.9 : o.z + 0.9;
    g.step(500).uplink(id, { z: far });
    assert.equal(g.p(id).z, z, 'the hole is shut');
  }
  assert.equal(g.sim.world.doors[1], true, 'a smashed door stays smashed behind the planks');
});

test('boards: refused out of reach, through walls, in the air, in a spot, without planks, for Sahur and with somebody in the opening', () => {
  const g = carpenter();
  const refused = (id, op, why) => { g.act(id, 'board', op); assert.equal(nailing(g.p(id)), -1, why); };
  g.put('b', 13.5, 12).step(50);
  refused('b', DOOR0, 'too far');
  g.put('b', 16.6, 14.2).step(50);
  refused('b', DOOR0 + 5 + 90, 'no such opening');
  g.put('b', 18.2, 15.2).step(50);                        // in the bathroom, a wall away from the door in its corner
  refused('b', DOOR0 + 3, 'through a wall');
  g.put('b', 13.5, 14.8).step(50).uplink('b', { y: 0.3, air: true });
  refused('b', DOOR0, 'in mid-air');
  g.put('b', 13.5, 14.8).put('a', 13.5, 16.4).step(50);
  refused('a', DOOR0, 'Sahur');
  const s = spotOf('laundry');
  g.put('c', s.exit.x, s.exit.z).act('c', 'enter', s.id);
  assert.equal(g.p('c').spot, s.id);
  refused('c', DOOR0, 'from a hiding spot');
  g.act('c', 'leave').act('b', 'door', 0).put('a', 13.5, 15.75).step(500);
  refused('b', DOOR0, 'Sahur stands in the doorway');
  g.put('a', ...YARD).put('b', 13.5, 15.6).step(50);
  refused('b', DOOR0, 'so does the hider himself');
  g.put('b', 13.5, 14.8).p('b').planks = 0;
  refused('b', DOOR0, 'no planks left');
  g.p('b').planks = 1;
  nail(g, 'b', DOOR0);
  assert.deepEqual([boards(g, DOOR0), g.p('b').planks], [BOARD.hp, 0]);
  g.step(1000).put('b', 13.5, 14.9).step(50).act('b', 'board', DOOR0);
  assert.equal(nailing(g.p('b')), DOOR0, 'pulling them off needs no planks');
  g.sim.catchHider(g.p('a'), g.p('b'));
  refused('b', WINDOW0, 'ghosts');
});

test('boards: whoever walks into the opening meanwhile stops them from going up, and is never trapped', () => {
  const g = carpenter();
  g.act('b', 'door', 0).step(500).act('b', 'board', DOOR0).step(1000);
  g.put('c', 13.5, 16.6).act('c', 'door', 0).put('c', 13.5, 15.75).step(1000);
  assert.deepEqual([boards(g, DOOR0), g.p('b').planks, nailing(g.p('b'))], [0, 3, -1], 'at no cost');
  // leaning against the leaf is fine: the planks push the body out of their way
  g.put('c', 13.5, 16.6).act('c', 'door', 0).put('c', 13.5, 16.08);
  nail(g, 'b', DOOR0);
  assert.equal(boards(g, DOOR0), BOARD.hp);
  const world = g.sim.world, a = createActor('hider', 13.5, 16.08);
  for (let i = 0; i < 20; i++) { stepActor(world, a, { mz: i < 10 ? 0 : 1 }, 0.05); g.step(50).uplink('c', { x: a.x, z: a.z }); }
  assert.ok(a.z >= 16.26 && Math.abs(g.p('c').z - a.z) < 0.01, `${a.z}, host says ${g.p('c').z}`);
  assert.equal(overlaps(world, a.x, a.y, a.z, ROLE.hider.radius, 1.2), null);
});

test('boards: a player who still saw the way open may finish walking through', () => {
  const g = carpenter(['a', 'b', 'c']);
  smash(g, opening(DOOR0).piece);
  g.put('b', 14.4, 14.8).step(50).act('b', 'board', DOOR0).step(BOARD.buildMs - 50).put('c', 13.5, 16.5).step(50);
  assert.equal(boards(g, DOOR0), BOARD.hp);
  for (const z of [16.1, 15.7, 15.3, 14.9]) g.step(80).uplink('c', { z });
  assert.ok(Math.abs(g.p('c').z - 14.9) < 0.01);
  g.step(1000).uplink('c', { z: 16.5 });
  assert.ok(Math.abs(g.p('c').z - 14.9) < 0.01, 'but not a moment later');
});

test('boards: any hider pulls them off again, from inside too, without getting planks back', () => {
  const g = carpenter();
  nail(g, 'b', DOOR0);
  g.act('b', 'board', DOOR0);
  assert.equal(nailing(g.p('b')), -1, 'the same key held a moment too long does not undo the work');
  g.step(1000).put('c', 13.5, 16.6).step(50).act('c', 'board', DOOR0).step(BOARD.pryMs - 50);
  assert.equal(boards(g, DOOR0), BOARD.hp);
  g.step(50);
  assert.deepEqual([boards(g, DOOR0), g.p('b').planks, g.p('c').planks, g.sim.world.doors[0]], [0, 2, 3, false]);
  assert.deepEqual(g.sim.log.filter(e => e.type === 'boardOff').map(e => [e.op, e.by]), [[DOOR0, 'c']]);
  g.step(1000).act('c', 'door', 0);
  assert.equal(g.sim.world.doors[0], true, 'an ordinary door again');
});

test('boards: letting go, moving, jumping, being caught, knocked down or launched cancels at no cost', () => {
  const start = () => { const g = carpenter(); g.act('b', 'board', DOOR0).step(1000); assert.equal(nailing(g.p('b')), DOOR0); return g; };
  const cancelled = (g, why) => {
    assert.deepEqual([nailing(g.p('b')), g.p('b').jobAt], [-1, 0], why);
    g.step(BOARD.buildMs);
    assert.deepEqual([boards(g, DOOR0), g.p('b').planks], [0, 3], why);
  };
  cancelled(start().act('b', 'stop'), 'let go');
  const still = start();
  still.uplink('b', { x: 13.7 });
  assert.deepEqual([nailing(still.p('b')), still.p('b').x], [DOOR0, 13.7], 'sliding to a halt is fine');
  still.uplink('b', { x: 14.2 });
  cancelled(still, 'walked off');
  const hop = start();
  hop.uplink('b', { y: 0.1, air: true });
  cancelled(hop, 'jumped');
  const caught = start();
  caught.put('a', 13.5, 13.4);
  swing(caught, 'a', Math.PI).step(300);
  assert.equal(caught.p('b').status, 'caught');
  cancelled(caught, 'caught');
  const down = charged(carpenter(), 13.5, 10);
  down.act('a', 'slam').step(SLAM.windupMs - 100).act('b', 'board', DOOR0).step(100);
  assert.equal(nailing(down.p('b')), DOOR0);
  while (!down.p('b').stunUntil) down.step(50);
  assert.equal(nailing(down.p('b')), -1, 'knocked down');
  down.act('b', 'board', DOOR0);
  assert.equal(nailing(down.p('b')), -1, 'not while lying there');
  const spot = start(), s = spotOf('laundry');
  spot.put('b', s.exit.x, s.exit.z);
  cancelled(spot, 'moved by the host');
});

test('boards: two hiders at one door spend one barricade', () => {
  const g = carpenter();
  g.put('c', 13.5, 16.6).step(50).act('b', 'board', DOOR0).step(300).act('c', 'board', DOOR0).step(BOARD.buildMs - 300);
  assert.deepEqual([boards(g, DOOR0), g.p('b').planks, g.p('c').planks, nailing(g.p('c'))], [BOARD.hp, 2, 3, -1]);
  g.step(3000);
  assert.equal(boards(g, DOOR0), BOARD.hp, 'the slower one does not tear them down');
  g.put('b', 13.5, 14.9).step(50).act('b', 'board', DOOR0).act('c', 'board', DOOR0).step(BOARD.pryMs);
  assert.deepEqual([boards(g, DOOR0), nailing(g.p('b')), nailing(g.p('c'))], [0, -1, -1]);
  g.step(3000);
  assert.deepEqual([boards(g, DOOR0), g.p('c').planks], [0, 3]);
});

test('boards: Sahur smacks them down from either side, the last hit takes the door or window along', () => {
  for (const [op, spots] of [[DOOR0, [[13.5, 14.7, Math.PI], [13.5, 16.7, 0]]], [WINDOW0, [[13.75, 10.3, 0], [13.75, 8.2, Math.PI]]]]) for (const [x, z, yaw] of spots) {
    const g = carpenter(), o = opening(op);
    nail(g.put('b', o.x, o.z + (op === DOOR0 ? -0.95 : 0.85)).step(50), 'b', op);
    assert.equal(boards(g, op), BOARD.hp);
    g.put('b', o.x, z + (o.z - z) * 1.8).put('a', x, z, yaw).step(500);       // right behind the boards
    for (let left = BOARD.hp - 1; left >= 0; left--) {
      swing(g, 'a', yaw).step(300);
      assert.deepEqual([boards(g, op), g.p('b').status], [left, 'alive'], 'one plank set per swing, and they shield whoever is behind');
      const e = g.sim.log.filter(e => e.type === 'boardHit').at(-1);
      assert.deepEqual([e.op, e.by, e.left], [op, 'a', left]);
      assert.equal(g.sim.isBroken(o.piece), left === 0);
      if (left) { g.uplink('a', { z: 2 * o.z - z }); assert.equal(g.p('a').z, z, 'no way through yet'); }
      g.step(700);
    }
    assert.deepEqual(g.types('whiff', 'boardUp'), []);
    swing(g, 'a', yaw).step(300);
    assert.equal(g.p('b').status, 'caught', 'the next one goes through');
    g.step(1000);
    if (op === WINDOW0) for (let i = 0; i < 16; i++) swing(g, 'a', yaw).step(1300);                     // the wall under the window takes many more
    g.put('a', x, z).step(700).uplink('a', { z: 2 * o.z - z });
    assert.equal(g.p('a').z, 2 * o.z - z, 'and so does he');
  }
});

test('boards on a smashed door: the last hit clears the hole', () => {
  const g = carpenter(), o = opening(DOOR0);
  smash(g, o.piece);
  nail(g, 'b', DOOR0);
  g.put('b', 13.5, 11).put('a', 13.5, 16.7).step(200);
  for (let i = 0; i < BOARD.hp; i++) swing(g, 'a', 0).step(1000);
  assert.equal(boards(g, DOOR0), 0);
  assert.deepEqual(g.types('break', 'crack'), [], 'nothing else to break');
  g.uplink('a', { z: 14.8 });
  assert.equal(g.p('a').z, 14.8);
  assert.equal(nailing(g.p('a')), -1);
});

test('boards: the slam wave takes boards, doors and windows at once when it gets there', () => {
  const g = carpenter(), o = opening(DOOR0);
  nail(g, 'b', DOOR0);
  nail(g.put('b', 13.75, 10.1).step(50), 'b', WINDOW0);
  g.sim.world.boards[WINDOW0 + 7] = 1;                               // the study window, out of reach of the wave
  charged(g, 13.75, 7.8).act('a', 'slam').step(SLAM.windupMs);
  while (g.sim.slam && g.sim.waveFront() < SLAM.radius) {
    g.step(50);
    for (const op of [WINDOW0, DOOR0]) {
      const d = breakDistance(opening(op), 13.75, 7.8), front = g.sim.waveFront();
      if (d > front) assert.deepEqual([boards(g, op), g.sim.isBroken(opening(op).piece)], [BOARD.hp, false]);
      if (d <= front - 0.25) assert.deepEqual([boards(g, op), g.sim.isBroken(opening(op).piece)], [0, true]);
    }
  }
  assert.equal(boards(g, DOOR0), 0);
  assert.ok(boards(g, WINDOW0 + 7) === 1 && o.kind === 'door');
  assert.deepEqual(g.types('boardHit', 'boardOff'), [], 'clients read it off the state');
});

test('boards need a wall to hold on to: none on a free-standing frame, and they fall with the last wall beside them', () => {
  for (const op of [WINDOW0, DOOR0]) {
    const g = carpenter(), o = opening(op);
    g.put('b', o.x, o.z + (op === DOOR0 ? -0.95 : 0.85)).step(50);
    tearDown(g, o, [-1]);
    nail(g, 'b', op);
    assert.equal(boards(g, op), BOARD.hp, 'one side is enough');
    tearDown(g, o, [1]);
    assert.equal(boards(g, op), 0);
    g.step(1000);
    nail(g, 'b', op);
    assert.deepEqual([boards(g, op), g.p('b').planks, nailing(g.p('b'))], [0, BOARD.perRound - 1, -1]);
  }
  const g = carpenter(), o = opening(DOOR0);                // the wall goes while the hammer is still busy
  g.act('b', 'board', DOOR0).step(500);
  tearDown(g, o);
  g.step(BOARD.buildMs);
  assert.deepEqual([boards(g, DOOR0), g.p('b').planks, nailing(g.p('b'))], [0, BOARD.perRound, -1]);
});

test('boards: resent and replayed actions never spend twice', () => {
  const g = carpenter(), ack = g.p('b').ack, send = (...actions) => g.uplink('b', { actions });
  for (let ms = 0; ms < 4000; ms += 50) { send([ack + 1, 'board', DOOR0]); g.step(50); }
  assert.deepEqual([boards(g, DOOR0), g.p('b').planks, nailing(g.p('b'))], [BOARD.hp, 2, -1]);
  // a new host that never saw the action gets it again, one that did not
  const h = carpenter(), first = h.p('b').ack + 1;
  const before = h.S;
  h.uplink('b', { actions: [[first, 'board', DOOR0]] });
  h.step(BOARD.buildMs);
  assert.equal(h.p('b').planks, 2);
  h.sim = Sim.restore(before, { term: 2, getLevel, peers: new Set(['a', 'b', 'c']) });
  h.uplink('b', { actions: [[first, 'board', DOOR0]] });
  h.step(BOARD.buildMs + 1000).uplink('b', { actions: [[first, 'board', DOOR0]] });
  h.step(3000);
  assert.deepEqual([boards(h, DOOR0), h.p('b').planks], [BOARD.hp, 2]);
});

test('boards: half-done work, boards and planks survive a host change; hammering goes on in time', () => {
  const g = carpenter();
  nail(g, 'b', DOOR0);
  g.sim.world.boards[7] = 1;
  g.step(1000).put('b', 13.75, 10.1).step(50).act('b', 'board', WINDOW0).step(1000);
  const { jobAt: boardAt } = g.p('b');
  migrate(g, ['a', 'b', 'c'], 2);
  assert.deepEqual([boards(g, DOOR0), boards(g, 7), nailing(g.p('b')), g.p('b').jobAt, g.p('b').planks], [BOARD.hp, 1, WINDOW0, boardAt, 2]);
  g.step(750);
  assert.equal(g.noises('hammer').filter(e => e.t > boardAt).length, 3);
  assert.equal(boards(g, WINDOW0), 0);
  g.step(50);
  assert.deepEqual([boards(g, WINDOW0), g.p('b').planks], [BOARD.hp, 1]);
  g.step(1000).put('c', 13.5, 16.6).step(50).act('c', 'board', DOOR0).step(500);
  migrate(g, ['a', 'b', 'c'], 3);
  g.step(BOARD.pryMs - 500);
  assert.equal(boards(g, DOOR0), 0, 'pulling off as well');
  g.step(1000).act('c', 'board', DOOR0).step(500);
  migrate(g, ['a', 'b', 'c'], 4);
  g.uplink('c', { z: 17.4 });
  assert.equal(nailing(g.p('c')), -1, 'and walking off still means giving up');
});

test('boards: a new round, the lobby and the end of a round start clean', () => {
  const g = carpenter(['a', 'b'], { rounds: 2 });
  nail(g, 'b', DOOR0);
  g.act('b', 'board', WINDOW0).put('b', 13.75, 10.1).step(50).act('b', 'board', WINDOW0).step(500);
  assert.equal(nailing(g.p('b')), WINDOW0);
  g.sim.endRound('hiders', 'time');
  assert.deepEqual([nailing(g.p('b')), boards(g, DOOR0)], [-1, BOARD.hp], 'the house stays as it is behind the scores');
  g.act('b', 'board', WINDOW0).step(RESULTS_MS);
  assert.equal(g.sim.round, 2);
  assert.ok(g.sim.world.boards.every(n => n === 0));
  assert.deepEqual([g.p('a').planks, g.p('b').planks], [BOARD.perRound, 0]);
  g.act('a', 'lobby').act('b', 'board', DOOR0);
  assert.deepEqual([g.p('a').planks, nailing(g.p('a')), nailing(g.p('b'))], [0, -1, -1]);
});

test('boards: hiders may build during the head start, the blindfolded Sahur may not do anything about it', () => {
  const g = new Game(['a', 'b']);
  g.act('a', 'start').put('b', 13.5, 14.8).step(100);
  nail(g, 'b', DOOR0);
  assert.equal(boards(g, DOOR0), BOARD.hp);
  g.put('a', 13.5, 16.6).act('a', 'board', DOOR0).act('a', 'swing', 0, 0).step(500);
  assert.equal(boards(g, DOOR0), BOARD.hp);
});

// ---- the Sahur call ---------------------------------------------------------------------

test('call: whoever stands before his eyes is not asked, and it is forgotten when he falls', () => {
  const g = new Game(['a', 'ahead', 'behind', 'aside']); g.hunt();
  g.put('a', 12, 5, 0).put('ahead', 12.5, 2).put('behind', 12, 8).put('aside', 15, 5).act('a', 'call');
  assert.deepEqual([...g.sim.call.targets].sort(), ['aside', 'behind']);
  g.step(300); g.sim.wood.guardUntil = 0;
  g.sim.defence.fall(g.p('ahead'), g.p('a'));
  assert.equal(g.sim.call, null);
  g.step(3000);
  assert.ok(['ahead', 'behind', 'aside'].every(id => g.p(id).revealUntil === 0), 'nobody is given away by somebody who lies on the floor');
});

test('call: answer in the window, too early, too late, out of earshot, from a spot', () => {
  const ids = ['a', 'good', 'early', 'mute', 'far', 'spot'];
  const g = new Game(ids);
  g.hunt();
  const s = spotOf('bush', 0);                              // 3..4.5, 4..5.5
  g.put('a', 12, 5, Math.PI).put('good', 14, 5).put('early', 10, 5).put('mute', 12, 3).put('far', 35, 37);
  g.put('spot', s.exit.x, s.exit.z).act('spot', 'enter', s.id).step(100);
  g.act('a', 'call');
  const at = g.sim.t, c = g.sim.call;
  assert.deepEqual([...c.targets].sort(), ['early', 'good', 'mute', 'spot']);
  assert.deepEqual([c.at, c.by, c.x, c.z, c.done], [at, 'a', 12, 5, false]);
  g.act('far', 'answer');
  g.step(500).act('early', 'answer').act('early', 'answer');
  assert.deepEqual(g.sim.call.failed, ['early']);
  g.step(600).act('good', 'answer').act('early', 'answer');
  g.step(1200).act('spot', 'answer');
  assert.deepEqual(g.sim.call.answered, ['good', 'spot']);
  assert.ok(ids.every(id => g.p(id).revealUntil === 0), 'no reveal before the window closes');
  g.step(300);
  assert.equal(g.sim.call.done, true);
  assert.deepEqual(g.sim.call.failed, ['early', 'mute']);
  assert.deepEqual(ids.filter(id => g.p(id).revealUntil > g.sim.t), ['early', 'mute']);
  assert.equal(g.p('mute').revealUntil, g.sim.t + CALL.revealMs);
  assert.deepEqual(g.sim.log.filter(e => e.type === 'reveal').map(e => e.target), ['early', 'mute']);
  g.act('mute', 'answer');
  assert.ok(!g.sim.call.answered.includes('mute'));
  g.step(1050);
  assert.equal(g.sim.call, null);
  g.act('a', 'call');
  assert.equal(g.sim.call, null, 'cooldown');
  g.step(CALL.cooldownMs - (g.sim.t - at)).act('a', 'call');
  assert.ok(g.sim.call);
});

test('call: an answer in time on the own screen counts over a slow connection, and nobody waits longer than needed', () => {
  for (const [lag, answered] of [[100, true], [500, true], [1200, false]]) {
    const g = new Game(['a', 'b']);
    g.hunt();
    g.put('a', 20, 5).put('b', 24, 5).act('a', 'call');
    const { at } = g.sim.call, closes = at + (CALL.beats - 1) * CALL.beatMs + CALL.answerWindowMs;
    while (g.sim.t < closes - 20 + lag) { g.uplink('b', { t: g.sim.t - lag }); g.step(10); }
    g.uplink('b', { t: g.sim.t - lag, actions: [[g.p('b').ack + 1, 'answer']] });
    g.step(50);
    assert.deepEqual([g.sim.call?.answered.length === 1, g.types('reveal').length], [answered, answered ? 0 : 1], `${lag} ms late`);
  }
  const g = new Game(['a', 'b']);
  g.hunt();
  g.put('a', 20, 5).put('b', 24, 5).act('a', 'call').step((CALL.beats - 1) * CALL.beatMs + CALL.answerWindowMs + 300);
  assert.equal(g.types('reveal').length, 1);
});

test('call: a hider caught or gone while it runs is not revealed', () => {
  const g = duel(3, 0, ['a', 'b', 'c', 'd']);
  g.put('c', YARD[0], YARD[1] - 3).put('d', YARD[0] - 3, YARD[1]).act('a', 'call').step(300);
  g.sim.catchHider(g.p('a'), g.p('b'));
  g.sim.removePlayer('c');
  g.step(3000);
  assert.deepEqual(g.sim.log.filter(e => e.type === 'reveal').map(e => e.target), ['d']);
  assert.ok(g.S, 'the snapshot still encodes');
});

// ---- taunt, decoy, final phase, footsteps -------------------------------------------------

test('taunt: points only near Sahur, cooldown, noise', () => {
  const g = duel(0, -TAUNT.radius + 1.5 + 0.4);             // 12.1 m would leave the map, so go south instead
  g.put('a', 2, 5).put('b', 2 + TAUNT.radius - 0.5, 5).put('c', 2 + TAUNT.radius + 0.5, 5);
  const [b0, c0] = [g.p('b').score, g.p('c').score];
  g.act('b', 'taunt').act('c', 'taunt').act('b', 'taunt');
  assert.deepEqual([g.p('b').score - b0, g.p('c').score - c0], [TAUNT.points, 0]);
  assert.deepEqual(g.sim.log.filter(e => e.type === 'taunt').map(e => [e.by, e.points]), [['b', 15], ['c', 0]]);
  assert.deepEqual(g.noises('taunt').map(e => e.r), [NOISE_RADIUS.taunt, NOISE_RADIUS.taunt]);
  g.step(TAUNT.cooldownMs - 200).act('b', 'taunt');
  assert.equal(g.types('taunt').length, 0);
  g.step(200).act('b', 'taunt');
  assert.equal(g.types('taunt').length, 1);
  g.act('a', 'taunt');
  assert.equal(g.types('taunt').length, 1, 'not for the seeker');
});

test('alarm clock: fuse, rings, runs down, not during hiding', () => {
  const g = new Game(['a', 'b'], { rounds: 9 }), { fuseMs, ringMs } = ARMS[ITEM.CLOCK];
  g.act('a', 'start').clock('b');
  assert.deepEqual([hasClock(g.p('b')), clocks(g).length], [true, 0]);
  g.step(10000).put('b', ...YARD).clock('b').act('b', 'use', ITEM.CLOCK, 0, 0, g.sim.t);
  assert.deepEqual(g.p('b').bag, [[0, 0], [0, 0]]);
  const [d] = clocks(g), t0 = g.sim.t;
  assert.deepEqual([d.x, d.z, d.at, d.by, clocks(g).length], [...YARD, t0 + fuseMs, 'b', 1]);
  g.put('b', 5, 20).step(fuseMs - 100);
  assert.equal(g.noises('decoy').length, 0);
  let rings = 0;
  for (let ms = 0; ms < 12000; ms += 50) { const id = g.sim.eventId; g.step(50); rings += g.noises('decoy').filter(e => e.id > id && e.x === YARD[0]).length; }
  assert.equal(rings, 4);
  assert.equal(clocks(g).length, 0);
});

test('final phase: three pings of free hiders only, faster seeker', () => {
  const g = duel(0, 5, ['a', 'b', 'c']);
  const s = spotOf('bush', 0);
  g.put('c', s.exit.x, s.exit.z).act('c', 'enter', s.id);
  const pings = [];
  while (g.sim.phase === 'seeking') {
    const id = g.sim.eventId, left = g.sim.phaseEnd - g.sim.t;
    g.sim.step(50);
    for (const e of g.noises('ping')) if (e.id > id) pings.push([e.by, Math.round((left - 50) / 1000)]);
  }
  assert.deepEqual(pings, [['b', 30], ['b', 20], ['b', 10]]);
  const seeker = { role: 'seeker', status: 'alive', spot: -1, swingAt: 0 };
  const at = left => moveMods({ phase: 'seeking', phaseEnd: 1e5, t: 1e5 - left }, seeker).speed;
  assert.deepEqual([at(FINAL.lastMs + 1), at(FINAL.lastMs)], [1, 1.12]);
  assert.deepEqual(moveMods({ phase: 'hiding', phaseEnd: 1e5, t: 5e4 }, seeker), { speed: 1, frozen: true, jumpRest: JUMP_REST_MS });
  assert.ok(moveMods({ phase: 'seeking', phaseEnd: 1e6, t: 5e4 }, { ...seeker, swingAt: 5e4 - 100 }).speed < 1);
});

test('sprinting is heard, walking and claims are not; landings are', () => {
  const g = duel(0, 5);
  g.put('b', 8, 6).walk('b', 14, 6, ROLE.hider.walk, { sprint: true });
  assert.equal(g.noises('step').length, 0);
  g.walk('b', 24, 6, ROLE.hider.sprint, { sprint: false });
  const steps = g.noises('step');
  assert.ok(steps.length >= 3 && steps.length <= 5, `${steps.length} in 2 s`);
  assert.equal(steps[0].r, 11);
  g.step(2100).uplink('b', { y: 0.3, air: true });
  g.step(200).uplink('b', { y: 0, air: false });
  g.step(100);
  assert.equal(g.noises('land').length, 0, 'a kerb');
  g.uplink('b', { y: 0.6, air: true });
  g.step(500).uplink('b', { y: 0, air: false });
  g.step(100);
  assert.equal(g.noises('land').length, 1);
});

// ---- movement validation ------------------------------------------------------------------

test('movement: honest sprinting is never refused, even in bursts', () => {
  const g = duel(0, 5);
  g.put('b', 8, 6);
  const ep = g.p('b').ep, rand = rng(5);
  let x = 8, dir = 1, wait = 0;
  for (let i = 0; i < 1200; i++) {
    x += dir * ROLE.hider.sprint * 0.05;
    if (x > 30 || x < 8) dir = -dir;
    if (--wait <= 0) { g.uplink('b', { x, moving: true, sprint: true }); wait = 1 + rand() * 9; }   // gaps of up to 450 ms
    g.sim.step(50);
    if (g.sim.phase !== 'seeking') break;
  }
  assert.equal(g.p('b').ep, ep);
});

test('movement: speed hacks and teleports are refused with a new epoch, and do not pay', () => {
  const g = duel(0, 5);
  g.put('b', 8, 6);
  const start = g.sim.t;
  let refused = 0;
  while (g.sim.t - start < 4000) {
    const ep = g.p('b').ep;
    g.uplink('b', { x: Math.min(36, g.p('b').x + 0.75) });   // 15 m/s
    refused += g.p('b').ep !== ep;
    g.sim.step(50);
  }
  const speed = (g.p('b').x - 8) / 4;
  assert.ok(refused > 10 && speed < ROLE.hider.sprint * 1.25, `${refused} refused, ${speed.toFixed(2)} m/s`);
  g.step(1000);
  const { x, ep } = g.p('b');
  g.uplink('b', { x: 1, z: 30 });
  assert.deepEqual([g.p('b').x, g.p('b').ep], [x, ep + 1]);
  g.uplink('b', { x: x + 0.1, ep });
  assert.equal(g.p('b').x, x, 'a position from an old epoch is ignored');
  g.uplink('b', { x: x + 0.1, ep: ep + 5 });
  assert.equal(g.p('b').x, x, 'and so is one from the future');
  g.uplink('b', { x: x + 0.1 });
  assert.ok(Math.abs(g.p('b').x - x - 0.1) < 0.01);
});

test('movement: walls and closed doors hold, the seeker is frozen while hiding', () => {
  const g = new Game(['a', 'b']);
  g.act('a', 'start');
  g.put('b', 23.5, 8.6).uplink('b', { z: 9.9 });
  assert.equal(g.p('b').z, 8.6);
  const door = g.sim.level.doors[0];
  g.put('b', door.x, door.z - 0.6).step(500).uplink('b', { z: door.z + 0.6 });
  assert.equal(g.p('b').z, door.z - 0.6);
  const { x, ep } = g.p('a');
  g.uplink('a', { x: x + 0.1, yaw: 2 });
  assert.deepEqual([g.p('a').x, g.p('a').ep, g.p('a').yaw], [x, ep, 2]);
});

// ---- actions over a lossy link ------------------------------------------------------------

test('actions run once and in order despite duplicates, reordering and replays', () => {
  const g = new Game(['a', 'b', 'c']);
  g.act('a', 'start');
  const door = g.sim.level.doors[0];
  g.put('b', door.x, door.z - 1);
  const ack = g.p('b').ack, send = (...actions) => g.uplink('b', { actions });
  send([ack + 1, 'door', 0]);
  assert.equal(g.sim.world.doors[0], true);
  g.step(500);
  send([ack + 1, 'door', 0]);
  assert.equal(g.sim.world.doors[0], true, 'resent action is not run again');
  send([ack + 3, 'none'], [ack + 2, 'door', 0], [ack + 2, 'door', 0], [ack + 1, 'door', 0]);
  assert.equal(g.sim.world.doors[0], false);
  assert.equal(g.p('b').ack, ack + 3);
  assert.equal(g.sim.log.filter(e => e.type === 'door').length, 2);
  g.step(500);
  send([ack + 2, 'door', 0]);
  assert.equal(g.sim.world.doors[0], false);
  // an action is honoured even when the position beside it is from an old epoch
  g.uplink('b', { ep: 0, x: 30, actions: [[ack + 9, 'door', 0]] });
  assert.equal(g.sim.world.doors[0], true);
  assert.equal(g.p('b').x, door.x);
  g.sim.clientState('nobody', decodeClient(encodeClient({ ...g.p('b'), actions: [[1, 'start']] })));
});

// ---- events, ids, snapshots ---------------------------------------------------------------

test('events live about two seconds, ids increase, footsteps give way when crowded', () => {
  const g = duel(0, 5);
  g.step(2100);
  assert.equal(g.sim.log.length, 0);
  g.act('b', 'taunt');
  for (let i = 0; i < 30; i++) g.sim.noise('step', g.p('c'));
  const { events } = g.sim.snapshot();
  assert.equal(events.length, 16);
  assert.deepEqual(events.slice(0, 2).map(e => e.type), ['taunt', 'noise']);
  assert.ok(events.every((e, i) => !i || e.id > events[i - 1].id));
  g.step(2050);
  assert.equal(g.sim.snapshot().events.length, 0);
});

test('the same inputs give the same game', () => {
  const run = () => {
    const g = new Game(['a', 'b'], { bots: 3 }, 77);
    g.hunt();
    g.step(20000).act('b', 'taunt').act('a', 'call').step(5000);
    return JSON.stringify(g.sim.snapshot());
  };
  assert.equal(run(), run());
});

test('snapshots are detached copies', () => {
  const g = duel(0, 5);
  g.act('a', 'call');
  const S = g.sim.snapshot(), before = JSON.stringify(S);
  g.clock('b').act('b', 'door', 1).step(3000);
  assert.equal(JSON.stringify(S), before);
});

// ---- host migration -----------------------------------------------------------------------

const migrate = (g, peers, term = 2) => {
  g.sim = Sim.restore(g.S, { term, getLevel: g.getLevel, peers: peers && new Set(peers) });
  return g;
};

test('migration in the lobby keeps settings, bots, leader and ids', () => {
  const g = new Game(['a', 'b'], { bots: 3, rounds: 4 });
  const before = g.S;
  migrate(g, ['b']);
  assert.deepEqual([g.sim.phase, g.sim.leaderId, g.sim.term, g.sim.rounds], ['lobby', 'b', 2, 4]);
  assert.ok(g.sim.t >= before.t && g.S.seq > before.seq);
  assert.ok(g.S.eid > before.eid);
  assert.equal(g.sim.players.filter(p => p.bot).length, 3);
  g.act('b', 'settings', { bots: 5 });
  assert.equal(new Set(g.sim.players.map(p => p.id)).size, 6, 'new bots get fresh ids');
  g.act('b', 'start');
  assert.equal(g.sim.phase, 'hiding');
});

test('migration while hiding: positions, spots, doors, acks survive', () => {
  const g = new Game(['a', 'b', 'c'], { bots: 2, rounds: 3 });
  g.act('a', 'start').step(3000);
  const s = spotOf('bush', 3), door = g.sim.level.doors[0];
  g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id);
  g.sim.world.doors[0] = false; g.sim.doorT[0] = -1e9;       // a bot may have come through
  g.put('c', door.x, door.z - 1).act('c', 'door', 0);
  const { ack } = g.p('c'), left = g.sim.phaseEnd - g.sim.t;
  migrate(g, ['b', 'c', 'a']);
  assert.deepEqual([g.p('b').spot, g.sim.world.doors[0], g.p('c').ack, g.sim.phaseEnd - g.sim.t], [s.id, true, ack, left]);
  g.uplink('c', { actions: [[ack, 'door', 0]] });
  assert.equal(g.sim.world.doors[0], true, 'acked actions are not replayed');
  g.uplink('c', { x: door.x - 1, z: door.z - 4 });
  assert.ok(Math.abs(g.p('c').z - (door.z - 4)) < 0.01, 'players walked on while there was no host');
  g.act('b', 'leave').step(left);
  assert.equal(g.sim.phase, 'seeking');
  assert.equal(g.sim.seekerId, 'a');
});

test('migration while seeking: timers, call, decoy, swing, scores go on; missing peers leave', () => {
  const g = duel(0, -1.5, ['a', 'b', 'c', 'd'], { rounds: 3 });
  g.sim.catchHider(g.p('a'), g.p('d'));
  g.clock('b');
  clocks(g)[0].z -= 6;                                        // where the bat does not get it
  g.act('a', 'call').step(600);
  g.p('c').breath = 0.3;
  swing(g, 'a', 0);
  g.step(100);
  const before = g.S;
  migrate(g, ['a', 'b', 'c']);
  assert.equal(g.p('d'), undefined);
  assert.equal(g.sim.phase, 'seeking');
  assert.ok(g.sim.log.some(e => e.type === 'left'));
  assert.ok(g.sim.log.every((e, i, l) => !i || e.id > l[i - 1].id));
  for (const id of ['a', 'b', 'c']) {
    const [p, q] = [before.players.find(x => x.id === id), g.p(id)];
    for (const k of ['role', 'status', 'ep', 'score', 'roundScore', 'seeks', 'catches', 'ack', 'breath', 'bag', 'found', 'swingReadyAt', 'callReadyAt']) assert.deepEqual(q[k], p[k], `${id}.${k}`);
  }
  assert.deepEqual(g.sim.call, before.call);
  g.step(200);
  assert.equal(g.p('b').status, 'caught', 'the swing in progress still lands');
  g.step(600).act('c', 'answer');
  assert.deepEqual(g.sim.call.answered, g.sim.call.targets.includes('c') ? ['c'] : []);
  let rings = 0;
  for (let i = 0; i < 260; i++) { const id = g.sim.eventId; g.step(50); rings += g.noises('decoy').filter(e => e.id > id).length; }
  assert.equal(rings, 4, 'the clock rings on time');
  while (g.sim.phase === 'seeking') g.step(50);
  assert.equal(g.sim.results.reason, 'time');
  assert.equal(g.sim.round, 1);
  g.step(RESULTS_MS);
  assert.deepEqual([g.sim.round, g.sim.seekerId], [2, 'b']);
});

test('migration when the seeker (and old host) is the one who left', () => {
  const g = duel(0, 5);
  migrate(g, ['b', 'c']);
  assert.deepEqual([g.sim.phase, g.sim.results.reason, g.sim.leaderId], ['results', 'seeker_left', 'b']);
  g.step(RESULTS_MS);
  assert.deepEqual([g.sim.phase, g.sim.seekerId], ['hiding', 'b']);
});

test('migration during results, for every ending, repeated many times', () => {
  for (const [winner, reason] of [['seeker', 'all_caught'], ['hiders', 'time'], ['hiders', 'seeker_left'], ['seeker', 'no_hiders']]) {
    const g = new Game(['a', 'b'], { bots: 1, rounds: 2 });
    g.hunt();
    g.sim.endRound(winner, reason);
    g.step(3000);
    for (let term = 2; term < 6; term++) migrate(g, ['a', 'b'], term);
    assert.deepEqual(g.sim.results, { winner, reason, final: false });
    g.step(RESULTS_MS - 3000);
    assert.deepEqual([g.sim.phase, g.sim.round], ['hiding', 2]);
    g.sim.endRound(winner, reason);
    migrate(g);
    g.step(RESULTS_MS);
    assert.equal(g.sim.phase, 'lobby');
  }
});

test('migration during a slam: windup and wave carry on, nobody is hit twice', () => {
  const g = charged(duel(0, 5), 20, 5).put('b', 23, 5).put('c', 28, 5);
  g.act('a', 'slam').step(500);
  migrate(g, ['a', 'b', 'c'], 2);
  g.step(400);
  assert.ok(g.sim.slam, 'the impact comes on time');
  g.step(500);
  const { stunUntil } = g.p('b'), broken = g.sim.world.ruin.checksum();
  assert.ok(stunUntil > 0);
  assert.equal(g.p('c').stunUntil, 0);
  migrate(g, ['a', 'b', 'c'], 3);
  assert.equal(g.sim.world.ruin.checksum(), broken);
  g.step(500);
  assert.equal(g.p('b').stunUntil, stunUntil);
  assert.ok(g.p('c').stunUntil > stunUntil, 'the wave rolls on');
  assert.ok(g.p('a').ult < 0.05);
  g.step(3000);
  assert.equal(g.sim.slam, null);
});

test('migration mid-wave: whoever was thrown out ahead of the front is not knocked down again', () => {
  const g = duel(0, 5), s = spotOf('bush', 0), away = Math.sign(s.x - s.exit.x) || 0, back = Math.sign(s.z - s.exit.z) || 0;
  g.put('b', s.exit.x, s.exit.z).act('b', 'enter', s.id);
  charged(g, s.x + away * 4, s.z + back * 4).act('a', 'slam').step(SLAM.windupMs);
  while (g.p('b').spot >= 0) g.step(10);
  const { stunUntil } = g.p('b');
  assert.ok(stunUntil > g.sim.t && Math.hypot(g.p('b').x - g.sim.slam.x, g.p('b').z - g.sim.slam.z) > g.sim.waveFront());
  migrate(g, ['a', 'b', 'c'], 2);
  g.step(700);
  assert.equal(g.p('b').stunUntil, stunUntil);
});

test('a host can also restart from its own raw snapshot', () => {
  const g = duel(3, 0);
  g.clock('b').act('a', 'call').step(700);
  const S = g.sim.snapshot();
  g.sim = Sim.restore(structuredClone(S), { term: 1, getLevel, peers: new Set(['a', 'b', 'c']) });
  const R = g.sim.snapshot();
  for (const key of ['t', 'phase', 'phaseEnd', 'round', 'seekerId', 'players', 'things', 'opened', 'drawn', 'wood', 'call', 'doors', 'log', 'boards', 'slam', 'settings']) assert.deepEqual(R[key], S[key], key);
});

test('final pings continue on schedule after a migration', () => {
  const g = duel(0, 5);
  g.step(g.sim.phaseEnd - g.sim.t - 25000);
  migrate(g, ['a', 'b', 'c']);
  const pings = [];
  while (g.sim.phase === 'seeking') { const id = g.sim.eventId; g.step(50); for (const e of g.noises('ping')) if (e.id > id && e.by === 'b') pings.push(Math.round((g.sim.phaseEnd - g.sim.t) / 1000)); }
  assert.deepEqual(pings, [20, 10]);
});

// ---- chaos ---------------------------------------------------------------------------------

for (const get of [getLevel, getHouse]) test(`random clients cannot break the rules, ${get === getLevel ? 'one storey' : 'three storeys'}`, () => {
  const rand = rng(98), pick = a => a[Math.floor(rand() * a.length)];
  const g = new Game(['a', 'b', 'c'], { bots: 0, rounds: 2, hideSec: 10, seekSec: 60 }, 1, get);
  const types = ['start', 'skip', 'lobby', 'settings', 'door', 'enter', 'leave', 'swing', 'call', 'slam', 'answer', 'taunt', 'use', 'use', 'search', 'swap', 'take', 'board', 'board', 'stop', 'none', 'junk'];
  const pool = ['a', 'b', 'c', 'd', 'e'];
  let lastId = 0, lastT = 0, raised = 0, fell = 0, looted = false;
  for (let i = 0; i < 8000; i++) {
    const id = pick(pool);
    if (rand() < 0.004) g.sim.removePlayer(id);
    if (rand() < 0.02) g.sim.addPlayer(id, { name: id, color: Math.floor(rand() * 10) });
    if (g.p(id)) {
      const p = g.p(id), type = rand() < 0.02 ? pick(types) : pick(types.slice(4));
      const near = () => { const { spots, doors } = g.sim.level; return type === 'door' ? pick(doors).id : type === 'board' ? pick(g.sim.openings).index : pick(spots).id; };
      const args = type === 'settings' ? [{ bots: Math.floor(rand() * 3), rounds: 2, hideSec: 10, seekSec: 60 }]
        : type === 'swing' ? [rand() * 7, (rand() - 0.5) * 3, g.sim.t - rand() * 900] : ['door', 'enter', 'board'].includes(type) ? [near()]
          : type === 'use' ? [rand() < 0.95 ? p.bag[0][0] || 1 : 1 + Math.floor(rand() * 8), g.sim.seeker && rand() < 0.7 ? Math.atan2(p.x - g.sim.seeker.x, p.z - g.sim.seeker.z) : rand() * 7, rand() < 0.7 ? 0 : (rand() - 0.5) * 2.5, g.sim.t - rand() * 900] : type === 'search' ? [Math.floor(rand() * 72)] : type === 'take' ? [pick([{ id: 9 }, ...g.sim.things]).id] : [];
      if (type === 'use' && p.status === 'alive' && rand() < 0.5) { p.bag = [0, 1].map(() => { const item = 1 + Math.floor(rand() * 8); return [item, 1 + Math.floor(rand() * ARMS[item].max)]; }); if (p.bag[0][0] === p.bag[1][0]) p.bag[1] = [0, 0]; }
      if (type === 'search' && p.role === 'hider' && p.status === 'alive' && p.spot < 0 && rand() < 0.5) { const b = getBoxes(g.sim.level)[args[0]]; if (b) g.put(id, b.x0 - 0.4, b.z0 - 0.4); }
      if (type === 'board' && rand() < 0.5 && p.status === 'alive' && p.spot < 0 && nailing(p) < 0) { const o = g.sim.openings[args[0]]; g.put(id, o.axis === 'x' ? o.x : o.x + 0.9, o.axis === 'x' ? o.z + 0.9 : o.z, 0, o.y); }
      if (type === 'enter' && rand() < 0.5) { const s = g.sim.level.spots[args[0]]; if (p.status === 'alive' && p.spot < 0) g.put(id, s.exit.x, s.exit.z, 0, s.exit.y); }
      const busy = p.job && rand() < 0.95;                          // hammering
      if (!busy) g.act(id, type, ...args);
      if (!busy) g.uplink(id, { x: clampTo40(p.x + (rand() - 0.5) * 0.6), z: clampTo40(p.z + (rand() - 0.5) * 0.6), y: rand() < 0.1 ? 9 : rand() < 0.1 ? 0 : p.y, ep: p.ep - (rand() < 0.1) });
    }
    if (g.sim.phase === 'lobby' && g.sim.leaderId && rand() < 0.02) g.act(g.sim.leaderId, 'start');
    if (g.sim.phase === 'hiding' && rand() < 0.01) g.sim.phaseEnd = g.sim.t + 50;
    if (g.sim.seeker && rand() < 0.01) g.sim.seeker.ult = 1;
    if (rand() < 0.01) g.sim.wood.hp = Math.min(g.sim.wood.hp, 5);
    if (g.sim.seeker && rand() < 0.03) { const kid = pick(g.sim.players); if (kid.role === 'hider' && kid.status === 'alive' && kid.spot < 0) { g.put(kid.id, g.sim.seeker.x, clampTo40(g.sim.seeker.z + 2), 0, g.sim.seeker.y); kid.bag = [[ITEM.SHOTGUN, 2], [0, 0]]; kid.useReadyAt = 0; g.act(kid.id, 'use', ITEM.SHOTGUN, 0, 0.1, g.sim.t); } }
    if (rand() < 0.5) g.step(50);
    const { sim } = g;
    const taken = sim.players.filter(p => p.spot >= 0).map(p => p.spot);
    assert.equal(new Set(taken).size, taken.length);
    assert.equal(sim.players.filter(p => p.role === 'seeker').length, ['hiding', 'seeking'].includes(sim.phase) ? 1 : sim.players.filter(p => p.role === 'seeker').length);
    assert.ok(sim.players.every(p => [p.x, p.y, p.z, p.score].every(Number.isFinite) && p.x >= 0 && p.x <= 40 && p.z >= 0 && p.z <= 40 && p.y >= -0.1 && p.y < 10));
    assert.ok(sim.players.every(p => p.planks >= 0 && p.planks <= BOARD.perRound && (!p.job ? p.jobAt === 0 : p.role === 'hider' && p.status === 'alive' && p.spot < 0 && sim.t >= p.jobAt)));
    assert.ok(sim.wood.hp >= 0 && sim.wood.hp <= woodFor(sim.wood.kids) && sim.wood.falls <= WOOD.falls);
    fell = Math.max(fell, sim.wood.falls); looted ||= sim.opened.some(Boolean);
    raised = Math.max(raised, sim.world.boards.filter(Boolean).length);
    assert.ok(sim.openings.every(o => !sim.world.boards[o.index] || o.door < 0 || !sim.world.doors[o.door] || sim.isBroken(o.piece)), 'no open door behind boards');
    assert.ok(sim.eventId >= lastId && sim.t >= lastT);
    lastId = sim.eventId; lastT = sim.t;
    if (i % 5 === 0) {
      const S = g.S;
      assert.ok(S && JSON.stringify(encodeSnapshot(sim.snapshot())).length < 3000);
      if (rand() < 0.02) migrate(g, sim.players.map(p => p.id).filter(() => rand() < 0.95), sim.term + 1);
    }
  }
  assert.ok(g.sim.term > 5 && raised > 0 && fell > 0 && looted, `term ${g.sim.term}, ${raised} boarded up, ${fell} falls, looted: ${looted}`);
});

/** The time from one blow to the next; the round never ends over it. */
const beat = sim => { for (let i = 0; i < 19; i++) { sim.phaseEnd = sim.t + 1e6; sim.step(50); } };
test('floor: nobody is left standing on the last splinters around the hole he has beaten', () => {
  for (const [seed, x, z, k, pitch, yaw] of [[1, 22.89, 22.54, 2, -1.3, 3.4], [4, 24.57, 15.48, 1, -1.5, 1], [4, 24.16, 15.21, 1, -0.8, 3.7], [7, 27.09, 18.45, 1, -1.5, 0.5], [7, 26.22, 18.56, 1, -1.1, 4], [9, 14.75, 23.25, 2, -1.5, 3.9]]) {
    const sim = new Sim({ seed, getLevel: generateLevel }); for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
    sim.settings.bots = 0; sim.act(sim.players[0], [0, 'start']); sim.startSeeking(); sim.place(sim.players.find(p => p.role === 'hider'), 1, 0, 1); sim.step(50);
    const { seeker, world } = sim, stands = () => floorUnder(world, x, k * 3 + 0.05, z, ROLE.seeker.radius) > k * 3 - 0.1; sim.place(seeker, x, k * 3, z); Object.assign(seeker, { yaw, pitch }); assert.ok(stands(), `seed ${seed}: a floor to stand on`);
    let n = 0; while (n < 45 && stands()) { sim.strike(seeker, { rewind: 0 }); n++; if (stands()) beat(sim); Object.assign(seeker, { yaw, pitch }); } assert.ok(!stands(), `seed ${seed}, ${x}, ${z}: still up there after ${n} blows`);
  }
});

test('floor: whoever beats it goes through in the end, wherever he stands, but never in fewer than 12 blows', () => {
  const falls = [];
  for (const seed of [1, 5, 7]) {
    const sim = new Sim({ seed, getLevel: generateLevel });
    for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
    sim.settings.bots = 0; sim.act(sim.players[0], [0, 'start']); sim.startSeeking();
    const { seeker, world } = sim, { level } = world, kid = sim.players.find(p => p.role === 'hider'), rooms = level.rooms.filter(r => r.storey === 1 && r.kind !== 'hall');
    sim.place(kid, 1, 0, 1); sim.step(50);
    for (const { x, z } of rooms) for (const pitch of [-1, -1.3]) {
      applyChange(world, world.ruin.sync([])); sim.place(seeker, x, 3, z); Object.assign(seeker, { yaw: x, pitch });
      let n = 0; const up = () => floorUnder(world, x, 3.05, z, 0.32) > 2.9; sim.collapse.reset();
      while (n < 45 && up()) { sim.strike(seeker, { rewind: 0 }); n++; if (up()) beat(sim); }
      falls.push(n);
    }
  }
  falls.sort((a, b) => a - b);
  assert.ok(falls[0] >= 12 && falls[falls.length >> 1] <= 16, falls.join(' ')); assert.ok(falls.at(-1) <= 40, falls.join(' '));          // around the stairs nothing snaps: there he must beat a hole as wide as himself
});
