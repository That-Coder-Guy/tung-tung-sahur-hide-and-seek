// The rules on more than one floor, and in ruins, on generated houses: who reaches whom, what falls, what every player agrees on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, moveMods } from '../public/js/shared/sim.js';
import { encodeSnapshot, decodeSnapshot, encodeClient, decodeClient } from '../public/js/shared/protocol.js';
import { SLAM, CALL, TAUNT, BOARD, STOREY_H, WALL_H, GRID, angDiff, rng } from '../public/js/shared/constants.js';
import { makeWorld, applyChange, createActor, stepActor, overlaps, floorUnder } from '../public/js/shared/physics.js';
import { hitCode, slamCode, needOf, THINGS, MAX_LOG } from '../public/js/shared/fracture.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { randomReachable, connected, distanceField } from '../public/js/shared/nav.js';
import { generateLevel } from '../public/js/shared/level.js';

const houses = new Map(), house = seed => houses.get(seed) ?? houses.set(seed, generateLevel(seed)).get(seed);
const wire = o => JSON.parse(JSON.stringify(o)), DT = 50;

/** A hunt on house `seed`: 's' is Sahur, the others hide. Nobody moves unless told to. */
function hunt(seed, hiders = ['a', 'b'], settings = {}) {
  const level = house(seed), sim = new Sim({ seed: 1, getLevel: () => level });
  for (const id of ['s', ...hiders]) sim.addPlayer(id, { name: id });
  Object.assign(sim.settings, { bots: 0, hideSec: 10, seekSec: 400, ...settings });
  sim.startMatch();
  while (sim.phase !== 'seeking') sim.step(DT);
  assert.equal(sim.seekerId, 's');
  let seq = 0;
  const p = id => sim.player(id), put = (id, x, y, z) => sim.place(p(id), x, y, z);
  hiders.forEach((id, i) => { const at = level.spots.every(q => Math.hypot(q.x - 4, q.z - 38) > 4) ? 3 : 36; put(id, at + i, 0, 38); });      // far from everything, also from a doghouse in that corner
  return { level, sim, p, put, act: (id, ...action) => sim.act(p(id), [++seq, ...action]), run: ms => { for (let t = 0; t < ms; t += DT) sim.step(DT); },
    events: type => sim.log.filter(e => e.type === type), look: (id, q, pitch = 0) => Object.assign(p(id), { yaw: Math.atan2(p(id).x - q.x, p(id).z - q.z), pitch }) };
}
/** A room of some size on the first floor, a bedroom if there is one. */
const upstairs = level => { const list = level.rooms.filter(r => r.storey === 1); return list.find(r => r.kind === 'bedroom') ?? list.sort((a, b) => b.cells - a.cells)[0]; };
const stands = (world, x, y, z, r = 0.33, h = 2) => !overlaps(world, x, y + 0.01, z, r, h) && floorUnder(world, x, y + 0.01, z, 0.1) > y - 0.05;
/** Places on `storey` with free floor there and right below it, away from beams: [x, z]. */
function stacked(sim, storey, want = 1e9) {
  const out = [], { world, level, pieces } = sim, y = storey * STOREY_H;
  for (const p of pieces) if (p.kind === 'slab' && p.storey === storey && p.cells.length === 16) {
    const x = p.x, z = p.z, i = Math.floor(x * 2) + Math.floor(z * 2) * GRID;
    if (level.roomId[i + storey * GRID * GRID] >= 0 && stands(world, x, y, z, 0.6) && stands(world, x, y - STOREY_H, z, 0.6)) out.push({ x, z, piece: p });
    if (out.length >= want) break;
  }
  return out;
}
/** Blows on the floor from above until it has gone at (x, z). */
function openFloor(sim, { x, z, piece }) {
  for (let n = 0; n < 13 && floorUnder(sim.world, x, piece.box.y1 + 0.01, z, 0.3) > piece.box.y1 - 0.1; n++) sim.wreck(sim.world.ruin.hit(hitCode(piece, x, piece.box.y1, z, x, piece.box.y1 + 1.4, z)));
  assert.ok(floorUnder(sim.world, x, piece.box.y1 + 0.01, z, 0.3) < piece.box.y1 - 1, 'a hole');
}

test('the bat reaches through a hole in the floor, never through the floor', () => {
  let places = 0;
  for (let seed = 1; seed <= 12; seed++) for (const storey of [1, 2]) for (const at of stacked(hunt(seed).sim, storey, 2)) {
    const y = storey * STOREY_H;
    places++;
    for (const [seekerY, hiderY, pitch, way] of [[y - 3, y, 1.2, 'up'], [y, y - 3, -1.2, 'down'], [y, y - 1.3, -1, 'down at somebody half way']]) for (const open of [false, true]) {
      const g = hunt(seed);
      if (open) openFloor(g.sim, at);
      g.put('s', at.x, seekerY, at.z); g.put('a', at.x + 0.3, hiderY, at.z);
      const hit = g.sim.batHits(Object.assign(g.p('s'), { yaw: -Math.PI / 2, pitch }), { x: at.x + 0.3, y: hiderY, z: at.z, h: 1.2 });
      const reachable = hiderY - seekerY <= 2.7 && hiderY - seekerY >= -1.6;
      assert.equal(hit, open && reachable, `seed ${seed}, storey ${storey}, ${way}, ${open ? 'open' : 'whole'}`);
    }
  }
  assert.ok(places >= 12, `${places} places`);
});

test('looking up or down, Sahur breaks the ceiling or the floor; whoever stands there falls', () => {
  let floors = 0, ceilings = 0, places = 0;
  for (let seed = 1; seed <= 12; seed++) for (const at of stacked(hunt(seed).sim, 1, 2)) {
    places++;
    for (const [y, pitch] of [[3, -1.3], [0, 1.3]]) {
      const g = hunt(seed), swing = () => { g.act('s', 'swing', 0, pitch, g.sim.t); g.run(1100); };
      g.put('s', at.x, y, at.z); g.put('a', at.x + 0.9, 3, at.z);
      const isOpen = () => floorUnder(g.sim.world, at.x, 3.01, at.z - 0.4, 0.15) < 2;
      for (let n = 0; n < 16; n++) { if (n === 10) assert.ok(!isOpen(), 'not that fast'); g.put('s', at.x, y, at.z); swing(); }
      const open = isOpen();
      if (y) floors += open; else ceilings += open;
    }
  }
  assert.ok(floors >= places * 0.85 && ceilings >= places * 0.85, `${floors} floors and ${ceilings} ceilings of ${places} within sixteen blows`);
});

test('eight, twelve or four smacks open a wall at (nearly) every place, on every floor, and never fewer', () => {
  const rnd = rng(7), need = { fewer: 0, right: 0, more: 0 };
  for (const seed of [3, 4, 7, 13]) for (const wall of new Sim({ seed: 1, getLevel: () => house(seed) }).pieces.filter(p => p.kind === 'wall' || p.kind === 'window')) {
    const level = house(seed), sim = new Sim({ seed: 1, getLevel: () => level }), { world } = sim, along = wall.axis === 'x' ? 'x' : 'z', across = along === 'x' ? 'z' : 'x', y = wall.storey * STOREY_H;
    const lo = wall.box[`${along}0`], hi = wall.box[`${along}1`], u = wall.kind === 'window' ? (lo + hi) / 2 : lo + 0.4 + rnd() * Math.max(0, hi - lo - 0.8), side = rnd() < 0.5 ? 1 : -1;
    const from = { [along]: u, [across]: wall[across] + side }, to = { [along]: u, [across]: wall[across] - side };
    if (![from, to].every(q => q.x > 1 && q.z > 1 && stands(world, q.x, y, q.z))) continue;
    const me = { ...from, y, yaw: Math.atan2(from.x - to.x, from.z - to.z) + (rnd() - 0.5) * 0.5, pitch: -0.2, id: 'x' };
    const through = () => {
      const a = Object.assign(createActor('seeker', from.x, from.z), { y });
      for (let i = 0; i < 90; i++) { stepActor(world, a, { mx: Math.floor(i / 15) % 3 - 1, mz: 1, yaw: Math.atan2(a.x - to.x, a.z - to.z) }, 1 / 30); if ((a[across] - wall[across]) * side < -0.5) return true; }
      return false;
    };
    world.doors.fill(true); if (through()) continue;
    let n = 0;
    do { sim.strike(me, { rewind: 0 }); n++; } while (n < 20 && !through());
    const due = needOf(wall.kind === 'window' ? sim.pieces[wall.host] : wall); need[n < due ? 'fewer' : n <= due + 1 ? 'right' : 'more']++;
  }
  const all = need.fewer + need.right + need.more;
  console.log(`walls and windows: ${JSON.stringify(need)}`);
  assert.ok(all > 55 && need.fewer === 0 && need.more <= all * 0.05, JSON.stringify(need));
});

test('hands stay on their own floor: doors, spots and boards above or below are out of reach', () => {
  let doors = 0, spots = 0, boards = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const g = hunt(seed), { level, sim } = g, openings = getOpenings(level);
    for (const dy of [-STOREY_H, STOREY_H]) {
      const there = y => y + dy >= 0 && y + dy < level.storeys * STOREY_H;
      for (const d of level.doors) if (there(d.y)) { doors++; g.put('a', d.x, d.y + dy, d.z); g.act('a', 'door', d.id); assert.equal(sim.world.doors[d.id], false); }
      for (const s of level.spots) if (there(s.y)) { spots++; g.put('a', s.exit.x, s.y + dy, s.exit.z); g.act('a', 'enter', s.id); assert.equal(g.p('a').spot, -1); }
      for (const o of openings) if (there(o.y)) { boards++; g.put('a', o.x + 0.7, o.y + dy, o.z + 0.7); g.act('a', 'board', o.index); assert.equal(g.p('a').job, 0); }
    }
  }
  assert.ok(doors > 50 && spots > 50 && boards > 100, `${doors} doors, ${spots} spots, ${boards} openings`);
});

test('a floor between them muffles calls and taunts like 5 m of distance', () => {
  for (const storey of [0, 1]) {
    const g = hunt(3, ['near', 'far', 'below']), y = storey * STOREY_H, other = STOREY_H - y;
    g.put('s', 20, y, 20); g.put('near', 20 + CALL.radius - 5.5, other, 20); g.put('far', 20, other, 20 + CALL.radius - 4.5); g.put('below', 20, y, 20 - CALL.radius + 0.5);
    g.act('s', 'call');
    assert.deepEqual(g.sim.call.targets.slice().sort(), ['below', 'near']);
    g.run(4000);
    for (const [d, dy, points] of [[TAUNT.radius - 5.5, STOREY_H, true], [TAUNT.radius - 4.5, STOREY_H, false], [TAUNT.radius - 0.5, 0, true]]) {
      Object.assign(g.p('near'), { status: 'alive', tauntReadyAt: 0, stunUntil: 0 });
      g.put('s', 20, 0, 20); g.put('near', 20 + d, dy, 20);
      const before = g.p('near').score;
      g.act('near', 'taunt');
      assert.equal(g.p('near').score > before, points, `${d} m, ${dy} m up`);
      g.run(100);
    }
  }
});

test('every kind of hiding place gives up whoever is in it after one smack, even when the ruin can take no more', () => {
  const kinds = {};
  for (let seed = 1; seed <= 13; seed++) for (const full of [false, true]) {
    const g = hunt(seed, ['a', 'b']), { sim, level } = g;
    if (full) for (const w of sim.pieces) if (w.kind === 'wall') for (let i = 0; i < 6 && sim.world.ruin.log.length < THINGS - 40; i++) sim.world.ruin.log.push(hitCode(w, w.box.x0 + i / 9, w.y, w.box.z0 + i / 9, w.x + 1, 0, w.z + 1));
    const seen = new Set();
    for (const s of level.spots) {
      if (seen.has(s.type)) continue;
      seen.add(s.type);
      Object.assign(g.p('a'), { status: 'alive', noSpotUntil: 0 });
      g.put('a', s.exit.x, s.exit.y, s.exit.z);
      g.act('a', 'enter', s.id);
      assert.equal(g.p('a').spot, s.id, `${s.type}, seed ${seed}`);
      g.put('s', s.exit.x, s.exit.y, s.exit.z);
      g.look('s', s);
      g.run(1500);
      g.act('s', 'swing', g.p('s').yaw, 0, sim.t);
      g.run(300);
      assert.equal(g.p('a').status, 'caught', `${s.type}, seed ${seed}${full ? ', full log' : ''}`);
      assert.ok(Math.abs(g.p('a').y - s.y) < 0.5, 'on the floor he hid on');
      kinds[s.type] = (kinds[s.type] ?? 0) + 1;
    }
    assert.ok(sim.world.ruin.log.length <= MAX_LOG);
  }
  assert.ok(kinds.cupboard > 3 && kinds.closet > 3 && Object.keys(kinds).length >= 5, JSON.stringify(kinds));
});

test('a clock goes down with the floor under it and rings where it lies', () => {
  let falls = 0;
  for (let seed = 1; seed <= 12; seed++) for (const at of stacked(hunt(seed).sim, 1, 1)) {
    const g = hunt(seed);
    g.put('a', at.x, 3, at.z);
    g.p('a').bag = [[8, 1], [0, 0]];
    g.act('a', 'use', 8, 0, 0, g.sim.t);
    assert.ok(Math.abs(g.sim.things[0].y - 3) < 0.05 && g.events('set')[0].thing === g.sim.things[0].id);
    g.put('a', 3, 0, 38);
    openFloor(g.sim, at);
    g.run(100);
    assert.ok(g.sim.things[0].y < 1, `lies at ${g.sim.things[0].y}`);
    while (!g.events('noise').some(e => e.kind === 'decoy')) g.sim.step(DT);
    assert.ok(g.events('noise').find(e => e.kind === 'decoy').y < 1);
    falls++;
  }
  assert.ok(falls >= 5);
});

test('the wave stays on its floor, but the ceiling over it shakes', () => {
  for (const seed of [2, 5]) {
    const rooms = house(seed).rooms.filter(r => r.storey === 1), at = rooms.map(r => randomReachable(house(seed), rng(3), { x: r.x, y: 3, z: r.z }, 2, { storey: 1 })).find(Boolean);
    const wave = (seekerY, d, hiderY) => {
      const g = hunt(seed, ['a']), freeze = () => g.put('a', at.x + d, hiderY, at.z);
      g.put('s', at.x, seekerY, at.z); g.p('s').ult = 1;
      g.act('s', 'slam');
      freeze();
      for (let ms = 0; ms < 2500; ms += DT) { if (!g.p('a').stunUntil) freeze(); g.sim.step(DT); }
      return g.sim.log.concat().some(e => e.type === 'knock') || g.p('a').stunUntil > 0;
    };
    assert.equal(wave(3, 6, 3), true, 'on his floor');
    assert.equal(wave(0, SLAM.near - 0.5, 3), true, 'right above');
    assert.equal(wave(0, SLAM.near + 1, 3), false, 'above, but further off');
    assert.equal(wave(3, 2, 0), false, 'below');
  }
});

test('a new host in the middle of a slam upstairs comes to the same ruin, and nobody ends up in a wall or back upstairs', () => {
  let falls = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const level = house(seed), getLevel = () => level, bedroom = upstairs(level);
    const play = every => {
      let sim = new Sim({ seed: 1, getLevel }), last = new Map();
      const rnd = rng(seed), still = () => { for (const { brain } of sim.aux.values()) if (brain) brain.think = () => ({ input: { mx: 0, mz: 0, yaw: 0 }, actions: [] }); };
      Object.assign(sim.settings, { bots: 7, seekerMode: 'bot' });
      sim.syncBots(); sim.startMatch(); sim.phaseEnd = sim.t + 50; sim.step(100);
      sim.place(sim.seeker, bedroom.x, 3, bedroom.z);
      sim.seeker.ult = 1;
      for (const p of sim.freeHiders) { const q = randomReachable(level, rnd, { x: bedroom.x, y: 3, z: bedroom.z }, 4, { storey: 1 }); sim.place(p, q.x, q.y, q.z); }
      still();
      sim.act(sim.seeker, [0, 'slam']);
      for (let i = 0; i < 400; i++) {                                                  // three seconds of moving house, then the floors that hang come down
        sim.step(100 / 3);
        for (const p of sim.players) { assert.ok(!(p.y - last.get(p.id) > 1.6), 'back up'); last.set(p.id, p.y); }
        if (every && i < 90 && i % every === every - 1) { const S = decodeSnapshot(wire(encodeSnapshot(sim.snapshot()))); sim = Sim.restore(S, { term: S.term + 1, getLevel, peers: new Set() }); still(); }
      }
      return sim;
    };
    const whole = play(0).world.ruin.checksum();
    for (const every of [3, 6]) {
      const { world, players } = play(every);
      assert.equal(world.ruin.checksum(), whole, `seed ${seed}, a new host every ${every} ticks`);
      for (const p of players) { falls += p.y < 1; if (p.status === 'alive' && p.spot < 0) assert.equal(overlaps(world, p.x, p.y + 0.02, p.z, 0.2, 1), null, `seed ${seed}: ${p.id} is stuck`); }
    }
  }
  assert.ok(falls > 0, 'somebody fell');
});

test('whoever falls through a floor on a bad connection is never put back', () => {
  let falls = 0;
  for (const [delay, loss] of [[60, 0.2], [150, 0.2], [150, 0.5]]) for (let seed = 1; seed <= 5; seed++) for (const move of [0, 1]) {
    const level = house(seed), r = rng(seed * 7 + move), g = hunt(seed, ['c']), { sim } = g, me = g.p('c'), world = makeWorld(level), tick = 100 / 3;
    const room = upstairs(level);
    g.put('s', room.x, 3, room.z); g.put('c', room.x + 1.2, 3, room.z); g.p('s').ult = 1;
    let a = null, ep = -1, S = null, t = 0, stun = 0, corrections = 0, down = [], up = [];          // at the end he stands still: the host is a few steps behind
    const link = (list, data) => { if (r() > loss) list.push([sim.t + delay * (0.7 + 0.6 * r()), JSON.stringify(data)]); };
    const latest = list => { let m = null; while (list.length && list[0][0] <= sim.t) m = list.shift()[1]; return m && JSON.parse(m); };
    for (let f = 0, calm = 0; f < 240 || (f < 900 && calm < 30); f++) {
      calm = sim.collapse.due.size || sim.collapse.landings.length ? 0 : calm + 1;           // until the last floor has come down
      if (f === 40) g.act('s', 'slam');
      sim.step(tick);
      link(down, encodeSnapshot(sim.snapshot()));
      const m = latest(down), N = m && decodeSnapshot(m);
      if (N && !(N.t <= S?.t)) {
        S = N; t = N.t;
        Object.assign(world, { doors: S.doors, boards: S.boards });
        applyChange(world, world.ruin.sync(S.log));
        const q = S.players.find(p => p.id === 'c');
        if (q.ep !== ep) { if (ep >= 0) corrections++; a = Object.assign(createActor('hider', q.x, q.z, q.yaw), { y: q.y }); ep = q.ep; }
        if (q.stunUntil > stun && S.slam) { const dx = q.x - S.slam.x, dz = q.z - S.slam.z, d = Math.hypot(dx, dz) || 1; Object.assign(a, { vx: dx / d * SLAM.knockOut, vz: dz / d * SLAM.knockOut, vy: SLAM.knockUp, grounded: false }); }
        stun = q.stunUntil;
      }
      if (!S) continue;
      t += tick;
      const mods = moveMods(S, S.players.find(p => p.id === 'c'), t);
      for (let i = 0; i < 2; i++) stepActor(world, a, { mx: 0, mz: f < 190 ? move : 0, yaw: f / 40, sprint: true }, 1 / 60, mods);
      link(up, encodeClient({ name: 'C', color: 0, ep, x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: 0, crouch: a.crouch, sprint: a.sprinting, air: !a.grounded, moving: a.moving, t: S.t, actions: [] }));
      const u = latest(up);
      if (u) sim.clientState('c', decodeClient(u));
    }
    falls += a.y < 1;
    assert.equal(corrections, 0, `seed ${seed}, ${delay} ms, ${loss * 100} % lost, ${move ? 'running' : 'standing'}`);
    assert.ok(Math.abs(me.y - a.y) < 1.2, `ends at ${a.y}, host says ${me.y}`);
    assert.equal(world.ruin.checksum(), sim.world.ruin.checksum(), 'the same ruin on both sides');
  }
  assert.ok(falls >= 5, `${falls} fell`);
});

test('nobody hovers up the outside of the house', () => {
  for (const seed of [1, 3, 5]) {
    const g = hunt(seed), { level, sim } = g;
    for (const w of sim.pieces.filter(p => p.kind === 'wall' && p.storey === 0 && p.core === 'brick').slice(0, 30)) {
      const out = w.sides[0] < 0 ? -0.9 : 0.9, x = w.x + (w.axis === 'z' ? out : 0), z = w.z + (w.axis === 'x' ? out : 0);
      if (!stands(sim.world, x, 0, z, 0.3, WALL_H * 2)) continue;
      const nothing = floorUnder(sim.world, x, 1.2, z, 1.1, s => s.kind !== 'wall') === 0;
      g.put('a', x, 0, z);
      let top = 0;
      for (let i = 0; i < 40; i++) { const p = g.p('a'); sim.clientState('a', { ...p, t: sim.t, y: p.y + 0.5, air: true, actions: [] }); sim.step(DT); top = Math.max(top, p.y); }
      if (nothing) assert.ok(top < 2.2, `seed ${seed} at ${x}, ${z}: ${top} m up`);
    }
  }
});

test('roof terraces are no safe place: a bot Sahur finds whoever stands still there', () => {
  let caught = 0, n = 0;
  for (let seed = 1; seed <= 30 && n < 8; seed++) {
    const level = house(seed), A = GRID * GRID, cells = [];
    for (let i = 2 * A; i < 3 * A; i++) if (level.walkable[i] && level.roomId[i] < 0) cells.push(i - 2 * A);
    if (cells.length < 40) continue;
    const c = cells[cells.length >> 1], at = { x: (c % GRID + 0.5) / 2, y: 6, z: (Math.floor(c / GRID) + 0.5) / 2 }, sim = new Sim({ seed, getLevel: () => level });
    assert.ok(connected(sim.world, level.seekerSpawn, at));
    sim.addPlayer('human', { name: 'T' });
    Object.assign(sim.settings, { bots: 3, seekerMode: 'bot', seekSec: 120 });
    sim.syncBots(); sim.startMatch();
    const h = sim.player('human');
    while (['hiding', 'seeking'].includes(sim.phase) && h.status === 'alive') { if (h.stunUntil <= sim.t && h.y > 5) sim.place(h, at.x, 6, at.z); sim.step(DT); }
    n++; caught += h.status === 'caught';
  }
  assert.ok(n >= 6 && caught >= n - 1, `${caught} of ${n}`);
});

// ---- logs from other machines ---------------------------------------------------------------

test('what a new host has lost comes back for bodies, too', () => {
  const world = makeWorld(house(3)), piece = world.ruin.pieces.find(p => p.kind === 'prop' && p.box.x1 - p.box.x0 > 0.4 && p.box.z1 - p.box.z0 > 0.4), solid = () => overlaps(world, piece.x, piece.box.y0 + 0.1, piece.z, 0.1, 0.2) !== null;
  applyChange(world, world.ruin.sync([hitCode(piece, piece.x, piece.y, piece.z, piece.x + 1, piece.y, piece.z)]));
  assert.equal(solid(), false);
  applyChange(world, world.ruin.sync([]));
  assert.equal(solid(), true);
  // and so does everything else, for bodies and for bots
  const { ruin } = world, { x, z } = ruin.pieces.find(p => p.kind === 'wall' && p.storey === 1), whole = makeWorld(house(3)), route = w => distanceField(w, w.level.seekerSpawn).join();
  applyChange(world, ruin.sync([slamCode(ruin.pieces, x, z, 1, 9)]));
  assert.notEqual(route(world), route(whole));
  const back = applyChange(world, ruin.sync([]));
  assert.ok(back.fresh && back.touched.size > 20 && [...back.touched].every(id => ruin.isWhole(id)));
  assert.equal(route(world), route(whole));
});

test('impacts that no map has do not crash anybody', () => {
  for (const code of [2 ** 18 - 1, 2 ** 24 - 1]) makeWorld(house(3)).ruin.sync([code]);
});
