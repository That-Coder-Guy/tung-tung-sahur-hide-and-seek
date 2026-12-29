import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOWS, PHASE, ROLE, SWING, SPOT, CALL, SLAM, BOARD, WORLD, STOREY_H, STRUCT, storeyAt, angDiff, rng } from '../public/js/shared/constants.js';
import { makeWorld, applyChange, createActor, stepActor, shoveDoors, overlaps, floorUnder, cellOf } from '../public/js/shared/physics.js';
import { findPath, randomReachable, clearLine, connected, distanceField, fieldAt } from '../public/js/shared/nav.js';
import { BotBrain } from '../public/js/shared/bots.js';
import { getBreakables, getOpenings, breakDistance } from '../public/js/shared/breakables.js';
import { needOf, hitCode, decodeImpact } from '../public/js/shared/fracture.js';
import { generateLevel } from '../public/js/shared/level.js';
import { boxDistance, getBoxes } from '../public/js/shared/arms.js';
import { Sim } from '../public/js/shared/sim.js';
import { miniLevel } from './helpers/house.mjs';
import { playRound, add, share } from './balance.mjs';

const mini = miniLevel();
const generated = [11, 22, 33, 44].map(s => generateLevel(s));
const LEVELS = [mini, ...generated];
const DT = 50;

/** A blow of the bat on piece `b` at (x, y, z), by default in its middle: whole things go at once. */
const blow = (world, b, { x = b.x, y = b.y, z = b.z } = {}, side = 1) => applyChange(world, world.ruin.hit(hitCode(b, x, y, z, x + side, y, z + side)));
/** Opens a wall from the floor to above head height at `at`. */
const openWall = (world, b, at) => { for (let i = 0; i < needOf(b); i++) blow(world, b, { ...at, y: b.box.y0 + 1.3 }); };

/** One bot (or scripted player) in a bare world: enough state to call think() without a Sim. */
function player(id, role, x, z, yaw = 0, y = 0) {
  return { id, role, status: 'alive', x, y, z, yaw, crouch: false, moving: false, spot: -1, breath: 1, revealUntil: 0, noSpotUntil: 0,
    swingReadyAt: 0, callReadyAt: 1e12, tauntReadyAt: 0, bag: [[8, 1], [0, 0]], found: true, job: 0, jobId: 0, jobAt: 0, useReadyAt: 0, stunUntil: 0, actor: Object.assign(createActor(role, x, z, yaw), { y }) };
}
/** Minimal host: moves bots, doors, spots and the bat. players: [{ ...player, brain? }] */
class Stage {
  constructor(level, players, phase = PHASE.SEEKING) {
    Object.assign(this, { level, players, phase, world: makeWorld(level), t: 1000, log: [], call: null, swings: 0, hits: [], swing: null });
  }
  step() {
    this.t += DT;
    const events = this.log;
    this.log = [];
    for (const p of this.players) {
      if (!p.brain || p.status !== 'alive') continue;
      const { input, actions } = p.brain.think({ t: this.t, world: this.world, level: this.level, self: p, phase: this.phase, phaseEnd: 1e9, players: this.players,
        events, spotsTaken: new Set(this.players.filter(q => q.spot >= 0).map(q => q.spot)), call: this.call }, DT);
      assert.ok([input.mx, input.mz, input.yaw, input.pitch].every(Number.isFinite), 'finite input');
      p.input = input; p.lastActions = actions;
      if (p.role === 'seeker') { const k = ROLE.seeker.sprint * DT / 1000, sin = Math.sin(input.yaw) * k, cos = Math.cos(input.yaw) * k; shoveDoors(this.world, p.actor, input.mx * cos - input.mz * sin, -input.mx * sin - input.mz * cos, 0); }
      if (p.spot < 0) stepActor(this.world, p.actor, input, DT / 1000);
      const a = p.actor;
      Object.assign(p, { x: a.x, y: a.y, z: a.z, yaw: a.yaw, crouch: a.crouch, moving: a.moving });
      for (const [type, arg] of actions) this.act(p, type, arg);
    }
    if (this.swing && this.t >= this.swing.t + SWING.windupMs) {
      const s = this.swing.by;
      this.swing = null;
      for (const q of this.players) {
        const d = Math.hypot(q.x - s.x, q.z - s.z);
        if (Math.abs(q.y - s.y) > 2) continue;
        if (q.role !== 'hider' || q.status !== 'alive' || q.spot >= 0 || d > SWING.range + 0.27) continue;
        if (Math.abs(angDiff(Math.atan2(s.x - q.x, s.z - q.z), s.yaw)) < SWING.arcDeg * Math.PI / 360) { q.status = 'caught'; this.hits.push({ t: this.t, id: q.id }); }
      }
    }
  }
  act(p, type, arg) {
    if (type === 'door') this.world.doors[arg] = !this.world.doors[arg];
    if (type === 'swing' && p.swingReadyAt <= this.t) { this.swings++; p.swingReadyAt = this.t + SWING.cooldownMs; this.swing = { by: p, t: this.t }; }
    if (type === 'enter') { const s = this.level.spots[arg]; p.spot = arg; Object.assign(p.actor, { x: s.x, y: s.y, z: s.z }); Object.assign(p, { x: s.x, y: s.y, z: s.z }); }
    if (type === 'leave') { const { exit } = this.level.spots[p.spot]; p.spot = -1; p.noSpotUntil = this.t + SPOT.reenterMs; Object.assign(p.actor, exit); Object.assign(p, exit); }
  }
  run(sec, until = () => false) { for (let i = 0; i < sec * 1000 / DT && !until(); i++) this.step(); return this; }
}
const withBrain = (p, seed, skill) => Object.assign(p, { brain: new BotBrain(p.id, seed, skill) });

test('paths are walkable, complete and short', () => {
  for (const level of LEVELS) {
    const r = rng(1);
    for (let i = 0; i < 60; i++) {
      const a = randomReachable(level, r), b = randomReachable(level, r), path = findPath(level, a, b);
      assert.ok(path && Math.hypot(path.at(-1).x - b.x, path.at(-1).z - b.z) < 0.01);
      let prev = a, len = 0;
      for (const p of path) { assert.ok((clearLine(level, prev, p) || Math.hypot(p.x - prev.x, p.z - prev.z) < 0.6) && !p.vault, 'clear leg, or a step of the stairs'); len += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p; }
      assert.ok(len <= path.cost + 0.5, 'string pulling never lengthens');
    }
    for (const s of [...level.spots.map(q => q.exit), ...level.hiderSpawns, ...level.rooms]) assert.ok(connected(level, level.seekerSpawn, s), `reachable ${JSON.stringify(s)}`);
  }
});

test('hiders may route through windows, everybody else walks around', () => {
  const win = mini.windows[5], a = { x: win.x, z: win.z + 1.5 }, b = { x: win.x, z: win.z - 1.5 };
  const vault = findPath(mini, a, b, { windows: true }), walk = findPath(mini, a, b);
  assert.ok(vault.some(p => p.vault) && vault.cost < walk.cost && !walk.some(p => p.vault));
  const field = distanceField(mini, a), cut = distanceField(mini, a, { windows: true });
  assert.ok(Math.abs(fieldAt(field, b) - walk.cost) < 0.2 && fieldAt(cut, b) < fieldAt(field, b));
  const shy = findPath(mini, { x: 12, z: 30 }, { x: 22, z: 31 }, { avoid: [{ x: 17, y: 0, z: 30.5, r: 3, cost: 20 }] });
  assert.ok(Math.min(...shy.map(p => Math.hypot(p.x - 17, p.z - 30.5))) > 1.5, 'keeps away from avoided discs');
  assert.ok(findPath(mini, a, { x: mini.spots[0].x, z: mini.spots[0].z }), 'a goal inside furniture means beside it');
});

test('smashed walls open new ways, inside and out of upper floors, for every world on its own', () => {
  const opened = { inner: 0, outer: 0 };
  for (const level of [mini, ...[16, 28, 31, 34, 43, 50].map(s => generateLevel(s))]) {
    const whole = makeWorld(level), r = rng(8), floor = p => p.storey * STOREY_H, drops = { drops: true };
    let kept;
    for (const p of getBreakables(level)) {
      if (p.kind !== 'wall' || p.holes.length || p.cols < 9 || p.storey > 1) continue;
      // most walls have furniture somewhere along them: a place with free floor on both sides
      const spots = Array.from({ length: 25 }, (_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.25).filter(u => Math.abs(u) < p.cols / 12 - 0.7).map(u => ({ ...p, x: p.x + (p.axis === 'x' ? u : 0), z: p.z + (p.axis === 'z' ? u : 0) }));
      const sideOf = q => d => ({ x: q.x + (q.axis === 'z' ? d : 0), y: floor(q), z: q.z + (q.axis === 'x' ? d : 0) });
      const at = spots.find(q => ![-0.9, 0.9].some(d => overlaps(whole, sideOf(q)(d).x, floor(p) + 0.01, sideOf(q)(d).z, 0.33, 2)));
      if (!at) continue;
      const side = sideOf(at), below = q => floorUnder(whole, q.x, q.y + 0.1, q.z, 0.1) < q.y - 0.5;
      let ends = [side(-0.9), side(0.9)];
      if (ends.some(q => overlaps(whole, q.x, q.y + 0.01, q.z, 0.33, 2))) continue;
      if (below(ends[0])) ends.reverse();
      const [a, b] = ends, outer = below(b);
      if (outer) b.y = 0;
      if (below(a) || (outer && overlaps(whole, b.x, 0.01, b.z, 0.33, 2)) || !(findPath(level, a, b, drops)?.cost > 8)) continue;
      const world = makeWorld(level);
      openWall(world, p, at);
      if (outer) assert.ok(findPath(world, a, b, drops).cost < 8 && !(findPath(world, b, a, drops).cost < 8), `down through the hole, not up: seed ${level.seed}, piece ${p.id}`);
      else assert.ok(findPath(world, a, b).cost < 3 && clearLine(world, a, b), `through the hole: seed ${level.seed}, piece ${p.id}`);
      assert.ok(findPath(level, a, b, drops).cost > 8 && findPath(whole, a, b, drops).cost > 8, 'other worlds are untouched');
      opened[outer ? 'outer' : 'inner']++;
      kept = world;
    }
    // the incremental update equals starting from scratch
    const world = kept ?? makeWorld(level);
    for (const p of getBreakables(level)) if (r() < 0.2) { blow(world, p); if (r() < 0.3) findPath(world, level.seekerSpawn, level.seekerSpawn); }
    const fresh = makeWorld(level);
    applyChange(fresh, fresh.ruin.sync(world.ruin.log));
    for (let i = 0; i < 40; i++) {
      const p = randomReachable(world, r), q = randomReachable(world, r);
      assert.equal(findPath(world, p, q)?.cost, findPath(fresh, p, q)?.cost);
    }
  }
  assert.ok(opened.inner >= 8 && opened.outer >= 5, JSON.stringify(opened));
});

test('boards are walls on the way, or cost what the caller says, and go again', () => {
  for (const level of LEVELS) {
    const world = makeWorld(level), r = rng(5), list = getOpenings(level);
    const door = list.find(o => o.kind === 'door' && o.storey === 0 && [-0.9, 0.9].every(d => !overlaps(world, o.axis === 'x' ? o.x : o.x + d, 0, o.axis === 'x' ? o.z + d : o.z, 0.33, 2)));
    const side = d => (door.axis === 'x' ? { x: door.x, z: door.z + d } : { x: door.x + d, z: door.z }), a = side(-0.9), b = side(0.9);
    assert.ok(findPath(world, a, b).cost < 3 && clearLine(world, a, b));
    world.boards[door.index] = 2;
    assert.ok((findPath(world, a, b)?.cost ?? 99) > 4 && !clearLine(world, a, b), `boarded, seed ${level.seed}`);
    const smash = findPath(world, a, b, { boards: 1 });
    assert.ok(Math.abs(smash.cost - findPath(level, a, b).cost - 2) < 0.3, 'a price per hit');
    world.boards[door.index] = 1;
    assert.ok(findPath(world, a, b, { boards: 1 }).cost < smash.cost - 0.7, 'cheaper once cracked');
    assert.ok(findPath(world, a, b, { boards: 100 }).cost < 100 || !findPath(world, a, b), 'the way round is taken if it is shorter');
    for (const o of list) world.boards[o.index] = 2;
    const room = level.rooms.find(q => q.kind === 'living');
    assert.equal(findPath(world, level.seekerSpawn, room, { windows: true }), null, 'sealed');
    assert.ok(!connected(world, level.seekerSpawn, room) && connected(world, level.seekerSpawn, room, { boards: 1 }));
    assert.ok(findPath(world, level.seekerSpawn, room, { boards: 3 }));
    for (let i = 0; i < 20; i++) assert.ok(level.roomId[Math.floor(room.x * 2) + Math.floor(room.z * 2) * 80] === room.id && findPath(world, room, randomReachable(world, r, room, 9)), 'stays inside');
    world.boards.fill(0);
    assert.ok(findPath(world, a, b).cost < 3, 'free again');
  }
});

test('path finding is cheap enough for ten bots', () => {
  const r = rng(2), level = LEVELS[1];
  randomReachable(level, r);
  const t = performance.now();
  for (let i = 0; i < 200; i++) findPath(level, randomReachable(level, r), randomReachable(level, r), { windows: true });
  assert.ok((performance.now() - t) / 200 < 8);
});

test('bots reach > 99% of random destinations, doors closed and all', () => {
  let walks = 0, arrived = 0, stuck = 0;
  for (let seed = 1; seed <= 40; seed++) for (const role of ['hider', 'seeker']) {
    const level = LEVELS[seed % LEVELS.length], r = rng(seed), start = role === 'seeker' ? level.seekerSpawn : level.hiderSpawns[seed % 10];
    const p = withBrain(player('b', role, start.x, start.z), seed), stage = new Stage(level, [p]);
    let goal, done;
    p.brain.hide = p.brain.seek = function () { done = this.goTo(goal, { sprint: walks % 2 === 0, windows: role === 'hider' }); };
    for (let k = 0; k < 8; k++) {
      stage.world.doors.fill(false);
      if (seed % 3 === 0) for (const b of getBreakables(level)) if (r() < 0.04) blow(stage.world, b);
      goal = randomReachable(stage.world, r, p);             // after the smashing, which may cut a room upstairs off
      stage.run(findPath(stage.world, p, goal).cost / 2.6 + 3, () => done);
      walks++;
      arrived += done && Math.hypot(p.x - goal.x, p.z - goal.z) < 0.6 ? 1 : 0;
      done = false;
    }
    stuck += p.brain.stuckCount;
  }
  assert.ok(arrived / walks > 0.99 && stuck < walks * 0.01, `${arrived} of ${walks} arrived, stuck ${stuck} times`);
});

/** The duel stage with every opening boarded up. */
function sealed(level, seed, seekerAt, hiderAt) {
  const d = duel(level, seed, seekerAt, hiderAt);
  d.sim.world.doors.fill(false);
  d.sim.world.boards.fill(BOARD.hp);
  return d;
}

test('boards hold Sahur up, but never stop him', () => {
  let arrived = 0, slower = 0, walks = 0, delay = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const level = LEVELS[seed % LEVELS.length], rooms = level.rooms.filter(q => q.kind !== 'shed'), goal = rooms[seed % rooms.length];
    const time = stage => {
      const { sim, s, h, seeker, hider } = stage(level, seed, level.seekerSpawn, { x: 2, z: 2 });
      let done = false, ms = 0;
      hider.hide = () => {};
      seeker.seek = function () { done ||= this.goTo(goal, { within: 1 }); };
      for (; !done && ms < 60000 && h; ms += DT) sim.step(DT);
      return done && Math.hypot(s.x - goal.x, s.z - goal.z) < 1.2 ? ms : Infinity;
    };
    const open = time(duel), nailed = time(sealed);
    walks++; arrived += nailed < Infinity; slower += nailed > open + 1000; delay += nailed - open;
    assert.ok(nailed < open + 15000, `seed ${seed}: ${open} ms, boarded up ${nailed} ms`);
  }
  console.log(`boards everywhere cost Sahur ${(delay / walks / 1000).toFixed(1)} s from the gate to a room`);
  assert.ok(arrived === walks && slower >= walks - 1, `${arrived} arrived, ${slower} held up, of ${walks}`);
});

test('walled-in hiders pull the boards off, everybody else goes round', () => {
  let out = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const { sim, h, s, hider, seeker } = sealed(mini, seed, { x: 35, z: 37 }, { x: 23.5, z: 12 }), goal = { x: 22, z: 5 };
    seeker.seek = () => {};
    let done = false;
    hider.hide = function () { done ||= this.goTo(goal, { windows: true }); };
    for (let ms = 0; !done && ms < 40000; ms += DT) sim.step(DT);
    out += Math.hypot(h.x - goal.x, h.z - goal.z) < 1 && s.x > 30;
  }
  assert.ok(out >= 7, `${out} of 8 got out`);
  const { sim, h, hider, seeker } = duel(mini, 1, { x: 35, z: 37 }, { x: 13.5, z: 14 });
  sim.world.boards[0] = BOARD.hp;                         // the kitchen door; another one leads round
  seeker.seek = () => {};
  let done = false;
  hider.hide = function () { done ||= this.goTo({ x: 13.5, z: 17 }); };
  for (let ms = 0; !done && ms < 20000; ms += DT) sim.step(DT);
  assert.ok(done && h.z > 16 && sim.world.boards[0] === BOARD.hp);
});

test('nobody picks a doorway or the stairs to hide in, and all floors are picked', () => {
  const storeys = [0, 0, 0];
  for (const level of LEVELS) for (let seed = 1; seed <= 15; seed++) {
    const { x, y, z } = level.hiderSpawns[seed % 10], p = withBrain(player('h', 'hider', x, z, 0, y), seed);
    new Stage(level, [p], PHASE.HIDING).step();
    p.brain.isUsable = () => false;                       // no hiding place left: a corner
    const plan = p.brain.choosePlan();
    storeys[storeyAt(plan.y)]++;
    assert.notEqual(level.struct[cellOf(plan.x, plan.y, plan.z)], STRUCT.STAIR);
    for (const o of getOpenings(level)) if (o.door >= 0 && Math.abs(o.y - plan.y) < 1) assert.ok(breakDistance(o, plan.x, plan.z) >= 0.6, `in a doorway, seed ${level.seed}`);
  }
  assert.ok(storeys[0] > 5 && storeys[1] > 5, `${storeys}`);
  // nowhere to go at all: stays, and does not take the host down
  const p = withBrain(player('h', 'hider', 20, 28), 1);
  new Stage(LEVELS[0], [p], PHASE.HIDING).step();
  p.brain.isUsable = () => false;
  p.brain.isThoroughfare = () => true;
  const plan = p.brain.choosePlan();
  assert.deepEqual([plan.spot, plan.x, plan.z], [-1, p.actor.x, p.actor.z]);
});

test('bots board up rooms before they hide, always leave a way out, and give up when Sahur comes', () => {
  let raised = 0, rounds = 0, sealedRooms = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const level = LEVELS[seed % LEVELS.length], sim = new Sim({ seed, getLevel: () => level });
    Object.assign(sim.settings, { bots: 6, seekerMode: 'bot', rounds: 1 });
    sim.syncBots();
    sim.startMatch();
    let last = 0;
    while (sim.phase === PHASE.HIDING) {
      sim.step(DT);
      for (const e of sim.log) if (e.id > last) { last = e.id; raised += e.type === 'boardUp'; }
    }
    rounds++;
    for (const room of level.rooms) {
      const ways = getOpenings(level).filter(o => [-0.5, 0.5].some(d => level.roomId[Math.floor((o.axis === 'x' ? o.x : o.x + d) * 2) + Math.floor((o.axis === 'x' ? o.z + d : o.z) * 2) * 80 + o.storey * 6400] === room.id));
      sealedRooms += ways.length > 1 && ways.every(o => sim.world.boards[o.index]);
    }
    assert.ok(sim.players.every(p => p.role !== 'hider' || p.planks + 3 >= BOARD.perRound));
  }
  assert.ok(raised >= rounds * 0.7 && raised <= rounds * 6, `${raised} barricades in ${rounds} rounds`);
  assert.ok(sealedRooms <= 1, `${sealedRooms} rooms sealed`);

  let fled = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const { sim, s, h, hider, seeker } = duel(mini, seed, { x: 24, z: 21 }, { x: 25.5, z: 19.8 });
    seeker.seek = () => {};
    sim.world.doors[4] = true;
    h.yaw = sim.aux.get(h.id).actor.yaw = Math.PI;
    sim.step(DT);
    sim.act(h, [0, 'board', 4]);
    if (h.job !== 2 || h.jobId !== 4) continue;
    sim.step(400);
    fled += !h.job && sim.world.boards[4] === 0 && s.status === 'alive';
  }
  assert.ok(fled >= 8, `${fled} of 10 dropped the hammer`);
});

test('a wedged bot notices and frees itself', () => {
  const level = miniLevel();
  // an obstacle path finding does not know about: solid only for bodies (added to the world, not to the level)
  const p = withBrain(player('b', 'hider', 20, 28), 3), stage = new Stage(level, [p]);
  const wall = { kind: 'prop', x0: 19.6, x1: 20.4, y0: 0, y1: 2.5, top: 2.5, z0: 30, z1: 30.3, door: -1, brk: -1, seen: 0 };
  for (const i of [19, 20]) stage.world.hash[i + 30 * WORLD].push(wall);
  let done = false;
  p.brain.hide = function () { done = this.goTo({ x: 20, z: 33 }); };
  stage.run(15, () => done);
  assert.ok(done && p.brain.stuckCount >= 1);
});

test('the seeker hunts down a visible hider, on the floor or on furniture, after a human reaction time', () => {
  for (const level of LEVELS) for (let k = 0; k < 6; k++) {
    const r = rng(k + 40), gate = level.seekerSpawn, prey = player('h', 'hider', 0, 0);
    let at;
    do at = randomReachable(level, r, gate, 9); while (Math.hypot(at.x - gate.x, at.z - gate.z) < 4 || !clearLine(level, gate, at));
    Object.assign(prey, at); Object.assign(prey.actor, at);
    const s = withBrain(player('s', 'seeker', gate.x, gate.z, Math.atan2(gate.x - at.x, gate.z - at.z)), k), stage = new Stage(level, [s, prey]);
    stage.run(0.2);
    assert.equal(s.brain.target, null, 'no superhuman reflexes');
    stage.run(20, () => prey.status === 'caught');
    assert.equal(prey.status, 'caught', `seed ${level.seed} case ${k}`);
  }
  const crate = mini.props.find(p => p.type === 'crate' && p.x < 5), prey = player('h', 'hider', crate.x, crate.z);
  prey.y = prey.actor.y = 0.9;
  const s = withBrain(player('s', 'seeker', crate.x, crate.z + 5), 9);
  new Stage(mini, [s, prey]).run(12, () => prey.status === 'caught');
  assert.equal(prey.status, 'caught', 'standing on a crate does not help');
});

test('the seeker cannot tell where unseen, silent hiders are', () => {
  const trace = hide => {
    const s = withBrain(player('s', 'seeker', 14.5, 37.5), 7), h = player('h', 'hider', ...hide), stage = new Stage(mini, [s, h]), out = [];
    for (let i = 0; i < 120; i++) { stage.step(); out.push(s.x.toFixed(4), s.z.toFixed(4), s.yaw.toFixed(4), s.lastActions.length); }
    return out.join();
  };
  assert.equal(trace([29, 10]), trace([26, 14]));                     // both in the bedroom, behind walls
  const s = withBrain(player('s', 'seeker', 20, 30, 0), 1), h = Object.assign(player('h', 'hider', 20, 34), { crouch: true });
  s.brain.seek = function () { this.lookForHiders(); };
  new Stage(mini, [s, h]).run(2);
  assert.equal(s.brain.target, null, 'nor what is behind its back');
});

test('turning is smooth and speeds vary', () => {
  const speeds = new Set();
  for (let seed = 0; seed < 6; seed++) {
    const p = withBrain(player('b', 'hider', 20, 33), seed), stage = new Stage(mini, [p]), r = rng(seed);
    let goal = randomReachable(mini, r), yaw = p.yaw, top = 0;
    p.brain.hide = function () { if (this.goTo(goal)) goal = randomReachable(mini, r); };
    for (let i = 0; i < 600; i++) {
      stage.step();
      assert.ok(Math.abs(angDiff(p.yaw, yaw)) / (DT / 1000) <= 8.1, 'turn rate');
      yaw = p.yaw; top = Math.max(top, Math.hypot(p.actor.vx, p.actor.vz));
    }
    speeds.add(top.toFixed(2));
  }
  assert.ok(speeds.size >= 4);
});

test('hiders hide during the head start, flee when spotted, come up for air and answer the call', () => {
  let hidden = 0, answered = 0, early = 0;
  for (let seed = 0; seed < 40; seed++) {
    const level = LEVELS[seed % LEVELS.length], spawn = level.hiderSpawns[seed % 10];
    const p = withBrain(player('h', 'hider', spawn.x, spawn.z), seed), stage = new Stage(level, [p], PHASE.HIDING);
    stage.run(25, () => p.spot >= 0);
    hidden += p.spot >= 0;
    stage.phase = PHASE.SEEKING;
    stage.call = { at: stage.t, by: 's', x: p.x, z: p.z, answered: [], failed: [], done: false };
    const third = stage.t + 2 * CALL.beatMs, act = stage.act;
    stage.act = function (q, type, arg) { if (type === 'answer') { if (this.t < third) early++; else if (this.t <= third + CALL.answerWindowMs) answered++; } act.call(this, q, type, arg); };
    stage.run(3);
    stage.call = null;
    if (p.spot >= 0) { p.breath = 0; stage.run(8, () => p.spot < 0); assert.equal(p.spot, -1, 'leaves when stuffy'); }
  }
  assert.ok(hidden >= 20, `${hidden} of 40 used a hiding spot`);
  assert.ok(answered >= 28 && answered <= 39 && early <= 9, `answered ${answered}, too early ${early}`);

  const h = withBrain(player('h', 'hider', 20, 30), 5), s = player('s', 'seeker', 20, 35, 0), stage = new Stage(mini, [h, s]);
  const d0 = Math.hypot(h.x - s.x, h.z - s.z);
  h.brain.hide = function () { this.watchForSeeker(); if (this.threat && (this.t < this.fleeUntil || this.isAlarming())) this.flee(); else this.gaze = { yaw: Math.PI }; };
  h.yaw = h.actor.yaw = Math.PI;                                      // facing him
  stage.run(0.2); assert.equal(h.brain.fleeUntil, 0, 'startled, not instant');
  stage.run(3.5);
  assert.ok(Math.hypot(h.x - s.x, h.z - s.z) > d0 + 4, 'ran away');
});

/** A Sim in the seeking phase with only bots, everybody placed by hand. */
function duel(level, seed, seekerAt, hiderAt) {
  const sim = new Sim({ seed, getLevel: () => level });
  sim.addPlayer('human', { name: 'Tester', color: 0 });
  sim.act(sim.player('human'), [1, 'settings', { bots: 2, seekerMode: 'bot', hideSec: 10 }]);
  sim.startMatch();
  sim.removePlayer('human');
  while (sim.phase !== PHASE.SEEKING) sim.step(DT);
  const s = sim.seeker, h = sim.players.find(p => p.role === 'hider');
  h.spot = -1;
  sim.place(s, seekerAt.x, 0, seekerAt.z);
  sim.place(h, hiderAt.x, 0, hiderAt.z);
  return { sim, s, h, seeker: sim.aux.get(s.id).brain, hider: sim.aux.get(h.id).brain };
}

test('bots use the slam when it is worth it, and most hiders jump the wave', () => {
  let slams = 0, dodged = 0, knocked = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { sim, s, hider } = duel(mini, seed, { x: 20, z: 34 }, { x: 24, z: 31 });
    hider.flee = hider.lurk = hider.goHide = () => {};                 // stand your ground
    s.ult = 1;
    let last = sim.eventId;
    for (let i = 0; i < 120; i++) {
      sim.step(DT);
      for (const e of sim.log) if (e.id > last) { last = e.id; slams += e.type === 'slam'; dodged += e.type === 'dodge'; knocked += e.type === 'knock'; }
    }
  }
  assert.ok(slams >= 10, `${slams} slams`);
  const share = dodged / (dodged + knocked);
  assert.ok(share > 0.35 && share < 0.85, `${dodged} dodged, ${knocked} knocked down`);
  const { sim, s } = duel(mini, 3, { x: 20, z: 34 }, { x: 28, z: 10 });
  s.ult = 1;
  let used = false;
  for (let i = 0; i < 70 * 20 && !used; i++) { sim.step(DT); used = s.slamAt > 0; }
  assert.ok(used, 'nor does it keep a full bar for ever');
});

test('the seeker goes straight for whoever its slam knocks down nearby', () => {
  let caught = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { sim, s, h, hider } = duel(mini, seed, { x: 20, z: 34 }, { x: 24, z: 31 });
    hider.jumpWave = hider.flee = hider.lurk = hider.goHide = () => {};
    s.ult = 1;
    sim.act(s, [0, 'slam']);
    while (s.slamAt) sim.step(DT);
    caught += h.status === 'caught';
  }
  assert.ok(caught >= 14, `${caught} of 20`);
});

test('the seeker walks round to a door when a window separates it from its prey, and breaks nothing', () => {
  const win = mini.windows[5]; let caught = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const { sim, s, h, hider } = duel(mini, seed, { x: win.x, z: win.z + 2.5 }, { x: win.x, z: win.z - 2 });
    hider.hide = () => {};
    s.yaw = sim.aux.get(s.id).actor.yaw = 0;
    for (let i = 0; i < 400 && sim.phase === PHASE.SEEKING && h.status === 'alive'; i++) sim.step(DT);
    caught += h.status !== 'alive';
    assert.ok(!sim.world.ruin.log.some(n => ['wall', 'window'].includes(sim.pieces[decodeImpact(sim.pieces, n).piece?.id]?.kind)), 'no wall, no window');
  }
  assert.ok(caught >= 7, `${caught} of 8`);
});

test('nobody hides in, or searches, a smashed spot', () => {
  const p = withBrain(player('h', 'hider', 14, 21), 4), stage = new Stage(mini, [p], PHASE.HIDING);
  for (const b of getBreakables(mini)) if (b.spot >= 0) blow(stage.world, b);
  stage.run(20);
  assert.equal(p.spot, -1);
  const s = withBrain(player('s', 'seeker', 20, 34), 4), hunt = new Stage(mini, [s]);
  applyChange(hunt.world, hunt.world.ruin.sync(stage.world.ruin.log));
  s.brain.checks.push({ id: 0, since: 0 });
  hunt.run(0.2);
  assert.equal(s.brain.checks.length, 0);
});

test('a hider startled on the doorstep of a hiding spot tries again later', () => {
  const s = mini.spots.find(q => q.type === 'bush'), p = withBrain(player('h', 'hider', s.exit.x, s.exit.z), 4), stage = new Stage(mini, [p]), { brain } = p;
  let tries = 0;
  stage.act = (q, type) => { tries += type === 'enter'; };             // the host is slow to answer
  const attempt = () => { brain.startT = 1; brain.fleeUntil = 0; brain.plan = { spot: s.id }; stage.run(0.3); };
  stage.step();
  attempt();
  brain.startFleeing();
  stage.t += 5000;
  attempt();
  assert.equal(tries, 2);
});

// Few rounds, wide limits (in one house it is 10 % of the time upstairs, in another 80 %): tests/balance.mjs measures the real figures.
for (const [bots, rounds] of [[6, 5], [9, 4]]) test(`full rounds with ${bots} bots: balanced, on every floor, hardly ever stuck, never inside geometry`, () => {
  const sum = {};
  for (let round = 1; round <= rounds; round++) {                    // each house twice: five rounds alone say 31 to 61 % upstairs, sixty say 41
    const level = generateLevel(round);
    for (const dice of [100, 200]) add(sum, playRound(level, { seed: dice + round, bots }));
  }
  const rate = sum.caught / sum.hiders, up = 1 - share(sum.time.hiders)[0], stuck = sum.stuck / sum.minutes;
  console.log(`${bots} bots: ${Math.round(rate * 100)} % caught, ${Math.round(up * 100)} % of the time upstairs, stuck ${stuck.toFixed(2)} times a minute, ${(sum.ms / sum.ticks).toFixed(2)} ms per tick`);
  assert.ok(rate > 0.25 && rate < 0.9, `caught ${sum.caught} of ${sum.hiders}`);
  assert.ok(up > 0.2 && up < 0.7, `${up} upstairs`);
  assert.ok(sum.catches[1] + sum.catches[2] > 0, 'nobody is safe upstairs');
  assert.ok(sum.stuck <= 1 + 0.35 * sum.minutes, `stuck ${sum.stuck} times in ${sum.minutes.toFixed(0)} min`);
  assert.ok(sum.inside <= 2, `${sum.inside} of ${sum.samples} steps inside something`);          // a barricade that goes up right beside somebody touches him for one tick
  assert.ok(sum.kinds.loot >= sum.hiders * 2.5 && sum.kinds.set > sum.hiders * 0.5 && sum.kinds['~shot'] > 0 && sum.kinds.timber > 0, JSON.stringify(sum.kinds));
  assert.ok(sum.kinds.swing > sum.hiders * 0.5);
});

test('Sahur fallen onto a desk or chair with his head still in the hole above gets down at once instead of hopping there', () => {
  for (const [seed, x, y, z] of [[15, 22.5, 0.75, 13.82], [22, 25.32, 0.85, 18.25], [23, 25.82, 0.85, 23.25], [29, 26.32, 0.85, 18.25], [32, 16.32, 0.85, 14.75], [49, 18.75, 0.85, 16.18]]) {
    const level = generateLevel(seed), sim = new Sim({ seed, getLevel: () => level });
    sim.addPlayer('h', { name: 'h' });
    sim.act(sim.player('h'), [1, 'settings', { bots: 2, seekerMode: 'bot' }]);
    sim.startMatch();
    while (sim.phase !== PHASE.SEEKING) sim.step(50);
    const w = sim.world, R = ROLE.seeker, p = sim.players.find(q => q.role === 'seeker');
    for (const { box, kind, ...b } of sim.pieces) {                  // the hole he came through
      const hx = Math.min(box.x1, Math.max(box.x0, x)), hz = Math.min(box.z1, Math.max(box.z0, z));
      if (kind === 'slab' && b.storey === 1 && Math.hypot(hx - x, hz - z) < 0.4) for (let i = 0; i < BLOWS.joist; i++) sim.wreck(w.ruin.hit(hitCode({ box, kind, ...b }, hx, 2.7, hz, x, y, z)));
    }
    assert.ok(!overlaps(w, x, y, z, R.radius, R.height), `house ${seed}: room to stand`);
    sim.place(p, x, y, z);
    const { actor } = sim.aux.get(p.id), from = sim.t;
    while (sim.t < from + 9000 && !(actor.grounded && p.y < 0.31)) sim.step(50);
    assert.ok(p.y < 0.31, `house ${seed}: down after ${(sim.t - from) / 1000} s`);
  }
});

test('Sahur never stands about for long: cut off by a broken floor, or below a kid he cannot get at', () => {
  for (const [house, kids] of [[5218, 6], [5239, 6], [5254, 6]]) {                  // 54, 98 and 49 s before
    let at = null, since = 0, longest = 0;
    playRound(generateLevel(house), { seed: house + 900, bots: kids + 1, watch({ seeker: h, wood: w, t, phase }) {
      if (phase !== PHASE.SEEKING || !h) return;
      if (!at || t < Math.max(w.guardUntil, w.holdUntil, w.blindUntil) || Math.hypot(h.x - at.x, h.z - at.z) > 0.9 || Math.abs(h.y - at.y) > 0.6) { at = { x: h.x, y: h.y, z: h.z }; since = t; }
      longest = Math.max(longest, t - since);
    } });
    assert.ok(longest < 20000, `house ${house}: ${longest / 1000} s in one place`);
  }
});

test('Sahur beating the air goes somewhere else after three blows, and then leaves that kid alone for a while', () => {
  const him = withBrain(player('s', 'seeker', 38, 10), 3), kid = player('k', 'hider', 38, 12, 0, 4), stage = new Stage(mini, [him, kid]), { brain } = him;
  stage.run(0.2);
  const besieges = () => { brain.target = { id: 'k', x: 38, y: 4, z: 12, vx: 0, vz: 0, t: stage.t, d: 2 }; };
  brain.siege = { from: stage.t, until: stage.t + 20000, at: { x: 38, y: 0, z: 10 }, next: 1e9 };
  brain.isBeyondReach = () => !!brain.siege; brain.lookForHiders = () => {};
  const { siege } = brain;
  for (let i = 0; i < 3; i++) { besieges(); stage.log.push({ type: 'whiff', by: 's', t: stage.t }); stage.step(); }
  assert.ok(siege.moved && brain.siege === siege, 'tries another place first');
  for (let i = 0; i < 3; i++) { besieges(); stage.log.push({ type: 'whiff', by: 's', t: stage.t }); stage.step(); }
  assert.deepEqual([brain.siege, brain.target, brain.shunned.id], [null, null, 'k']);
  assert.ok(brain.shunned.until > stage.t + 5000);
});

test('bots leave a person who has found nothing yet the furniture beside him', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const level = generateLevel(seed), sim = new Sim({ seed, getLevel: () => level });
    sim.addPlayer('h', { name: 'h' });
    sim.act(sim.player('h'), [1, 'settings', { bots: 6, seekerMode: 'bot', hideSec: 25 }]);
    sim.startMatch();
    const p = sim.player('h'), mine = getBoxes(level).filter(b => Math.abs(b.y - p.y) < 1.6).sort((a, b) => boxDistance(a, p) - boxDistance(b, p))[0];
    while (sim.t - sim.phaseStart < 15000) sim.step(50);
    assert.ok(!sim.opened[mine.index], `house ${seed}: the ${mine.type} is still his`);
    assert.ok(sim.opened.some(Boolean), 'but they do search');
  }
});
