// Doors first: for Tung Tung the way through the doors is quicker than the way through a wall or a floor, and a shut door costs him nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLE, SWING, BOARD, BLOWS, STOREY_H, GRID as N, STRUCT as S, PHASE } from '../public/js/shared/constants.js';
import { generateLevel } from '../public/js/shared/level.js';
import { getPieces, needOf, decodeImpact } from '../public/js/shared/fracture.js';
import { getOpenings } from '../public/js/shared/breakables.js';
import { makeWorld, applyChange, createActor, stepActor, shoveDoors, overlaps, raycast } from '../public/js/shared/physics.js';
import { distanceField, fieldAt, findPath } from '../public/js/shared/nav.js';
import { Sim, moveMods } from '../public/js/shared/sim.js';
import { encodeSnapshot, decodeSnapshot, encodeClient, decodeClient } from '../public/js/shared/protocol.js';

const NN = N * N, V = ROLE.seeker.sprint, houses = new Map(), house = seed => houses.get(seed) ?? houses.set(seed, generateLevel(seed)).get(seed);
const HIT = (SWING.windupMs + 50) / 1000, EVERY = SWING.cooldownMs / 1000, T = n => HIT - 0.05 + (n - 1) * EVERY;       // seconds until the n-th blow lands
const BOARDED = BOARD.hp * 0.7;                                                 // what boards on a door hold him up, seconds
const pct = (list, ok) => 100 * list.filter(ok).length / list.length;

for (const [part, seeds] of [[1, [1, 2, 3, 4, 5]], [2, [6, 7, 8, 9, 10]], [3, [101, 102, 103, 104, 105]], [4, [106, 107, 108, 109, 110]]]) test(`from room to room the doors are quicker than the wall between, shut or boarded, and the stairs quicker than a hole in the floor (${part})`, () => {
  const out = { shut: [], one: [], all: [], floor: [] };
  for (const seed of seeds) {
    const level = house(seed), pieces = getPieces(level), shut = makeWorld(level), nailed = makeWorld(level);
    for (const o of getOpenings(level)) if (pieces[o.piece].kind === 'door') nailed.boards[o.index] = BOARD.hp;
    for (const [mode, world, extra] of [['shut', shut, 0], ['one', shut, BOARDED], ['all', nailed, 0]]) {
      const fields = level.rooms.map(r => (r.kind === 'shed' ? null : distanceField(world, r, { boards: BOARDED * V / BOARD.hp })));
      const near = (f, p) => { let best = Infinity; for (const a of [0, 0.25, -0.25]) for (const b of [0, 0.25, -0.25]) best = Math.min(best, fieldAt(f, { x: p.x + a, y: p.y, z: p.z + b })); return best; };
      for (const p of pieces) if (p.kind === 'wall') p.cells.forEach((c, q) => {
        if (q % 2 || level.struct[c] !== S.WALL) return;
        const x = c % N, z = (c % NN) / N | 0, k = p.storey, dx = p.axis === 'x' ? 1 : 0, dz = 1 - dx, [ra, rb] = p.sides, at = (u, v) => ({ x: (u + 0.5) / 2, y: k * STOREY_H, z: (v + 0.5) / 2 });
        if (k > 0 && (ra < 0 || rb < 0)) return;                                 // nobody stands out there
        for (const [to, from, there] of [[rb, at(x - dz * 2, z - dx * 2), at(x + dz * 2, z + dx * 2)], [ra, at(x + dz * 2, z + dx * 2), at(x - dz * 2, z - dx * 2)]]) {
          if (to < 0 || !fields[to]) continue;
          const a = near(fields[to], from), b = near(fields[to], there);
          if (isFinite(a) && isFinite(b)) out[mode].push(T(needOf(p)) - ((a - b) / V + extra));
        }
      });
    }
    // Down through the floor (or up through the ceiling) against the stairs.
    for (const b of level.rooms.filter(r => r.kind !== 'shed')) {
      const f = distanceField(level, b, { drops: 'tall' });
      for (let i = NN; i < NN * level.storeys; i += 3) if (level.roomId[i] >= 0 && level.roomId[i - NN] === b.id && level.slab[i]) {
        const x = (i % N + 0.5) / 2, z = ((i % NN) / N | 0) / 2 + 0.25, k = i / NN | 0, up = fieldAt(f, { x, y: k * STOREY_H, z }), down = fieldAt(f, { x, y: (k - 1) * STOREY_H, z });
        if (isFinite(up) && isFinite(down)) out.floor.push(T(BLOWS.joist) + 0.8 - (up - down) / V);
      }
    }
  }
  const shares = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, pct(v, d => d >= 0)]));
  console.log(`doors win: ${Object.entries(out).map(([k, v]) => `${k} ${shares[k].toFixed(1)} % of ${v.length}, by ${v.sort((a, b) => a - b)[v.length >> 1].toFixed(1)} s`).join('; ')}`);
  assert.ok(out.shut.length > 400 && out.floor.length > 200);
  assert.ok(shares.shut >= 99 && shares.one >= 98 && shares.all >= 96 && shares.floor >= 97, JSON.stringify(shares));
});

/** Doors with room for a run-up on both sides: [{ door, from, yaw, along }]. */
function runs(level, want = 6) {
  const out = [], world = makeWorld(level); world.doors.fill(true);
  for (const o of getOpenings(level)) {
    if (o.door < 0) continue;
    const a = o.axis === 'x' ? 'z' : 'x', side = 1, at = d => ({ x: o.x + (a === 'x' ? d * side : 0), y: o.y, z: o.z + (a === 'z' ? d * side : 0) });
    let free = true; for (let d = -2; d <= 2.6 && free; d += 0.2) { const p = at(d); if (overlaps(world, p.x, p.y + 0.01, p.z, ROLE.seeker.radius, ROLE.seeker.height) || !raycast(world, p.x, p.y + 0.2, p.z, 0, -1, 0, 0.3) && p.y > 0) free = false; }
    if (free) out.push({ door: o.door, op: o.index, from: at(2.6), a, yaw: a === 'z' ? 0 : Math.PI / 2 });
    if (out.length >= want) break;
  }
  return out;
}

test('a sprinting Tung Tung runs through a shut door as fast as through an open one, at any frame rate; boards stop him', () => {
  let doors = 0;
  for (const seed of [1, 4, 7]) for (const hz of [20, 60, 144]) for (const { door, op, from, a, yaw } of runs(house(seed))) {
    const go = (open, boards) => {
      const w = makeWorld(house(seed)), me = Object.assign(createActor('seeker', from.x, from.z, yaw), { y: from.y }); w.doors.fill(false); w.doors[door] = open; w.boards[op] = boards; let t = 0, shoved = 0;
      while (me[a] > from[a] - 4.6 && t < 3) { shoved += shoveDoors(w, me, -Math.sin(yaw), -Math.cos(yaw), V / hz).includes(door) ? 1 : 0; stepActor(w, me, { mx: 0, mz: 1, yaw, sprint: true }, 1 / hz); t += 1 / hz; }
      return { t, shoved, end: me[a] };
    };
    const free = go(true, 0), shut = go(false, 0), nailed = go(false, BOARD.hp); doors++;
    assert.equal(shut.shoved, 1, 'opens once'); assert.equal(free.shoved, 0);
    assert.ok(shut.t <= free.t / 0.98 + 1e-9, `seed ${seed}, ${hz} Hz: ${shut.t.toFixed(3)} against ${free.t.toFixed(3)} s`);
    assert.ok(nailed.shoved === 0 && nailed.end > from[a] - 2.6, 'boards hold');
  }
  assert.ok(doors >= 27, `${doors}`);
});

test('and so he does through a host that is a quarter of a second away, without one step taken back; the door bangs once', () => {
  let doors = 0;
  for (const seed of [1, 4, 7]) for (const loss of [0, 0.2]) for (const { door, from, a, yaw } of runs(house(seed), 4)) {
    const level = house(seed), sim = new Sim({ seed: 1, getLevel: () => level }); for (const id of ['s', 'k']) sim.addPlayer(id, { name: id });
    Object.assign(sim.settings, { bots: 0, hideSec: 10, seekSec: 300 }); sim.startMatch(); while (sim.phase !== PHASE.SEEKING) sim.step(50);
    const s = sim.player('s'), world = makeWorld(level), LAG = 250; assert.equal(sim.seekerId, 's'); sim.place(sim.player('k'), 1, 0, 1);
    sim.world.doors.fill(false); sim.place(s, from.x, from.y, from.z); sim.step(50);
    let me = Object.assign(createActor('seeker', s.x, s.z, yaw), { y: s.y }), ep = s.ep, n = 0, t0 = sim.t, held = new Map(), corrections = 0, crossed = 0; const up = [], down = [], bangs = new Set(), first = sim.eventId;
    for (let f = 0; f < 90; f++) {
      sim.step(1000 / 30); for (const e of sim.log) if (e.id > first && e.type === 'door' && e.door === door) bangs.add(e.id);
      if ((f * 7919 % 100) / 100 >= loss) down.push([sim.t + LAG / 2, JSON.stringify(encodeSnapshot(sim.snapshot()))]);
      let got = null; while (down.length && down[0][0] <= sim.t) got = down.shift()[1];
      if (got) { const S = decodeSnapshot(JSON.parse(got)); world.doors = S.doors; for (const [id, at] of held) if (S.doors[id] || sim.t - at > 1000) held.delete(id); else world.doors[id] = true; const q = S.players.find(p => p.id === 's'); if (q.ep !== ep) { corrections++; ep = q.ep; me = Object.assign(createActor('seeker', q.x, q.z, yaw), { y: q.y }); } }
      for (let i = 0; i < 2; i++) if (me[a] > from[a] - 4.6) { for (const id of shoveDoors(world, me, -Math.sin(yaw), -Math.cos(yaw), V / 60)) held.set(id, sim.t); stepActor(world, me, { mx: 0, mz: 1, yaw, sprint: true }, 1 / 60); crossed = sim.t; }
      up.push([sim.t + LAG / 2, JSON.stringify(encodeClient({ name: 'S', color: 0, ep, x: me.x, y: me.y, z: me.z, yaw, pitch: 0, crouch: false, sprint: true, air: false, moving: true, t: sim.t - LAG, actions: [] }))]);
      while (up.length && up[0][0] <= sim.t) sim.clientState('s', decodeClient(JSON.parse(up.shift()[1])));
    }
    doors++; assert.equal(corrections, 0, `seed ${seed}, door ${door}`); assert.ok(Math.abs(s[a] - me[a]) < 0.3, `the host has him at ${s[a]}, he is at ${me[a]}`);
    assert.ok(crossed - t0 <= 1200, `${crossed - t0} ms for 4.6 m`); assert.equal(bangs.size, 1, 'one bang');
  }
  assert.ok(doors >= 15, `${doors}`);
});

test('boards: whoever holds forward 5 to 20 degrees off straight, with thumb or view, gets through wherever he would through an open door; sideways he still walks past', () => {
  let tries = 0; const late = [];
  for (const seed of [4, 2713]) {
    const level = house(seed), sim = new Sim({ seed: 1, getLevel: () => level }); for (const id of ['s', 'k']) sim.addPlayer(id, { name: id });
    Object.assign(sim.settings, { bots: 0, hideSec: 10, seekSec: 420 }); sim.startMatch(); while (sim.phase !== PHASE.SEEKING) sim.step(50);
    sim.checkEnd = () => {}; sim.phaseEnd = Infinity; const s = sim.seeker, w = sim.world; sim.place(sim.players.find(p => p.id !== s.id), 1, 0, 1);
    for (const { door, op, from, a, yaw } of runs(level, 4)) for (const deg of [0, 5, 10, 15, 20]) for (const sign of deg ? [1, -1] : [1]) for (const thumb of [false, true]) for (const aside of [0, 0.3]) {
      const off = deg * sign * Math.PI / 180, b = a === 'x' ? 'z' : 'x', at = { ...from, [a]: from[a] - 1.4, [b]: from[b] + aside }, look = thumb ? yaw : yaw + off;
      const go = boards => {
        w.doors.fill(false); w.boards[op] = boards; sim.place(s, at.x, at.y, at.z); const me = Object.assign(createActor('seeker', at.x, at.z, yaw), { y: at.y });
        for (let t = 0; t < 4000; t += 50) {
          for (let i = 0; i < 3; i++) { shoveDoors(w, me, -Math.sin(look), -Math.cos(look), V / 60); stepActor(w, me, { mx: thumb ? Math.sin(off) : 0, mz: thumb ? Math.cos(off) : 1, yaw: look, sprint: true }, 1 / 60, moveMods(sim, s, sim.t)); }
          Object.assign(s, { x: me.x, y: me.y, z: me.z, yaw: look }); if (boards && s.swingReadyAt <= sim.t) sim.startSwing(s, look, 0); sim.step(50); if (me[a] < from[a] - 3.2) return true;
        }
        return false;
      };
      if (overlaps(w, at.x, at.y + 0.01, at.z, ROLE.seeker.radius, ROLE.seeker.height) || !go(0)) continue;
      tries++; if (!go(BOARD.hp)) late.push(`seed ${seed} door ${door}, ${deg * sign} degrees, ${thumb ? 'thumb' : 'view'}, ${aside} m aside`);
    }
    const { op, from, a, yaw } = runs(level, 1)[0], b = a === 'x' ? 'z' : 'x', me = Object.assign(createActor('seeker', from.x, from.z, yaw), { y: from.y }); me[a] = from[a] - 1.9; w.boards[op] = BOARD.hp; w.doors.fill(false);
    for (let i = 0; i < 40; i++) stepActor(w, me, { mx: 1, mz: 0.5, yaw }, 1 / 60); assert.ok(Math.abs(me[b] - from[b]) > 0.5, `seed ${seed}: ${Math.abs(me[b] - from[b])} m along the boards`);
  }
  assert.ok(tries > 150, `${tries}`); assert.deepEqual(late, []);
});

test('Tung Tung\'s bot leaves every wall alone as long as there is a way by doors', () => {
  let blows = 0, rounds = 0;
  for (const seed of [3, 5, 8]) {
    const level = house(seed), sim = new Sim({ seed: 200 + seed, getLevel: () => level }); sim.addPlayer('h', { name: 'h' });
    sim.act(sim.player('h'), [1, 'settings', { bots: 5, seekerMode: 'bot', seekSec: 120 }]); sim.startMatch(); sim.removePlayer('h'); rounds++;
    while (sim.phase === PHASE.HIDING || sim.phase === PHASE.SEEKING) {
      const { ruin } = sim.world, before = new Map(ruin.log.map(n => [n % (1 << 18), n])), s = sim.seeker, goal = s && sim.aux.get(s.id).brain.target, at = s && { ...s }, slammed = ruin.log.some(n => decodeImpact(ruin.pieces, n).slam);
      sim.step(50);
      if (!slammed && goal && Math.abs(goal.y - at.y) < 1.5) for (const n of ruin.log) { const h = decodeImpact(ruin.pieces, n); if (h.piece?.kind === 'wall' && before.get(n % (1 << 18)) !== n) { const way = findPath(sim.world, at, goal, { boards: 3.5 }); if (way) { blows++; } } }
    }
  }
  assert.ok(blows <= rounds, `${blows} blows on walls in ${rounds} rounds`);          // a miss at a kid may still land on a wall
});
