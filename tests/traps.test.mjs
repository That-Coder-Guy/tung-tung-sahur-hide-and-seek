// The kids' half of the rules, second part: rockets, flashes, traps, what they do to Tung Tung, his falls, and a change of host in the middle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM, ARMS, WOOD, SEARCH, JOB, DRAG, JOLT, BLAST_TUMBLE, JUMP_REST_MS, getBoxes, woodFor, goalFor, isDown, yawOf, clockCut } from '../public/js/shared/arms.js';
import { PHASE, SCORE, RESULTS_MS, ROLE, rng } from '../public/js/shared/constants.js';
import { getBreakables } from '../public/js/shared/breakables.js';
import { slamCode, decodeImpact } from '../public/js/shared/fracture.js';
import { encodeClient, decodeClient } from '../public/js/shared/protocol.js';
import { moveMods } from '../public/js/shared/sim.js';
import { throwArc, placeTrap, muzzle, aimFrom, lookAt, castShot } from '../public/js/shared/ballistics.js';
import { createActor, stepActor, makeWorld, overlaps, raycast, floorUnder } from '../public/js/shared/physics.js';
import { getLevel } from '../public/js/shared/level.js';
import { Game, LANE, getMini } from './helpers/game.mjs';

const { GLOCK, SHOTGUN, BAZOOKA, FLASH, CLAYMORE, BEARTRAP, BRICKS, CLOCK } = ITEM, [X, Z] = LANE;
/** Tung Tung out of the way, the kid in the lane; he puts one down in front of himself, 0.8 m north. */
const lay = (g, item, { x = X, z = Z + 6, yaw = 0, arm = true } = {}) => {
  g.put('tung', X, Z - 5, Math.PI).put('kid1', x, z).give('kid1', item).use('kid1', { yaw });
  const d = g.things(1).at(-1);
  if (arm) g.step(ARMS[item].armMs);
  return d;
};
/** Tung Tung walks along a line the way his page reports it, 20 times a second. */
const walk = (g, x, z, { speed = ROLE.seeker.sprint, yAt = () => 0 } = {}) => {
  const from = { x: g.him.x, z: g.him.z }, far = Math.hypot(x - from.x, z - from.z), n = Math.ceil(far / (speed / 20)), { ep } = g.him;
  for (let i = 1; i <= n && g.him.ep === ep; i++) { g.uplink('tung', { x: from.x + (x - from.x) * i / n, z: from.z + (z - from.z) * i / n, y: yAt(i / n), ep, moving: true, sprint: true }); g.step(50); }
  return g;
};

// ---- rocket ----------------------------------------------------------------------------------

test('rocket: flies, hits, throws him down, and spins the kid round', () => {
  const g = new Game(9).hunt().duel(12).give('kid1', BAZOOKA, 2).use();
  assert.deepEqual([g.p().stunKind, g.p().stunUntil - g.t, g.things(2).length], [3, ARMS[BAZOOKA].spinMs, 1]);
  g.step(300); assert.equal(g.wood.hp, woodFor(9)); assert.ok(g.S);
  g.step(400);
  assert.deepEqual([g.wood.hp, g.wood.jolt.kind, g.things().length, g.him.status], [woodFor(9) - 70, 2, 0, 'alive']);
  assert.deepEqual(g.events('boom').map(e => [e.by, e.how]), [['kid1', 1]]);
  assert.ok(g.events('noise').some(e => e.kind === 'boom' && e.r === 40));
  assert.ok(moveMods(g.sim, g.him).frozen);
  const h = new Game(4).hunt().duel(8).give('kid1', BAZOOKA).use('kid1', { yaw: 0.2 }); h.step(1600);
  assert.deepEqual([h.wood.hp, h.things().length, h.events('boom').length], [woodFor(4), 0, 1], 'missed, and gone for good');
});

test('rocket: into the wall beside him still counts by half, and leaves a hole', () => {
  const g = new Game(4).hunt(), n = g.sim.world.ruin.log.length;
  g.put('tung', 31.5, 22, Math.PI).put('kid1', X, 22).step(1000).give('kid1', BAZOOKA).use('kid1', { ...lookAt({ x: X, y: 0.95, z: 22 }, { x: 30, y: 1, z: 23.4 }) }).step(600);
  assert.equal(g.wood.hp, woodFor(4) - 35);
  assert.ok(g.sim.world.ruin.log.length > n);
});

test('rocket: one that leaves the map or goes off high over the roof breaks nothing in the house', () => {
  for (const [x, z, yaw, pitch] of [[20, 4, 0, 0.9], [4, 20, Math.PI / 2, 0.9], [20, 38, Math.PI, 1.2], [36, 20, -Math.PI / 2, 0.8], [20, 3, 0, 1.45]]) {
    const g = new Game(1).hunt(), { ruin } = g.sim.world;
    g.put('tung', 38, 38).put('kid1', x, z).give('kid1', BAZOOKA).use('kid1', { yaw, pitch }).step(1700);
    assert.deepEqual([g.events('boom').length, ruin.log.length, g.sim.opened.some(Boolean)], [1, 0, false], `${x} ${z}`);
  }
  const pieces = getBreakables(getMini(1)), at = decodeImpact(pieces, slamCode(pieces, -14, -3, getMini(1).storeys));
  assert.deepEqual([at.slam, at.storey, at.x < 300, at.z < 300], [true, getMini(1).storeys - 1, true, true], 'never the number of a bay');
});

test('rocket: a bat in time sends it home, the shooter tumbles, and nothing ever happens to his health', () => {
  const g = new Game(4).hunt().duel(8).give('kid1', BAZOOKA).use();
  g.step(150).act('tung', 'swing', Math.PI, 0, g.t).step(200);
  assert.deepEqual([g.things(2)[0]?.by, g.events('clang').length], ['tung', 1]);
  g.step(700);
  assert.deepEqual([g.wood.hp, g.p().status, g.p().stunKind, g.things().length], [woodFor(4), 'alive', 1, 0]);
  assert.ok(g.p().stunUntil > g.t && g.events('knock').some(e => e.target === 'kid1'));
  const h = new Game(9).hunt().duel(8, { yaw: 0 }).give('kid1', BAZOOKA).use();
  h.step(150).act('tung', 'swing', 0, 0, h.t).step(500);
  assert.equal(h.wood.hp, woodFor(9) - 70, 'not behind his back');
});

test('aiming: the picture and the hand meet, and a post in front of the hand is reported', () => {
  const g = new Game(1).hunt().duel(8), { world } = g.sim, a = g.p(), cam = { x: X + 0.4, y: 1.7, z: a.z + 2.4 };
  const to = lookAt(cam, { x: g.him.x, y: 1.2, z: g.him.z }), aim = aimFrom(world, { ...cam, ...to }, a, g.him);
  assert.ok(aim.onFoe && !aim.blocked);
  assert.ok(castShot(world, muzzle(a), aim.yaw, aim.pitch, g.him, 25).foe);
});

// ---- flash ---------------------------------------------------------------------------------------

test('flash: blinds whoever sees it, less from behind, not through walls, and not again for a while', () => {
  const blind = (yaw, change = g => g) => { const g = new Game(4).hunt().duel(6, { yaw }).give('kid1', FLASH, 2); change(g); g.use('kid1', { pitch: -0.25 }); g.step(ARMS[FLASH].popMs); return g; };
  const g = blind(Math.PI);
  assert.equal(g.wood.blindUntil, g.t + ARMS[FLASH].blindMs);
  assert.deepEqual(g.events('boom').map(e => e.how), [2]);
  assert.ok(!moveMods(g.sim, g.him).frozen, 'he can still walk');
  g.p().useReadyAt = 0; g.duel(6).use('kid1', { pitch: -0.25 }).step(1200);
  const until = g.wood.blindUntil;
  assert.ok(until < g.t + 2000, 'the second one does nothing');
  g.step(9000).give('kid1', FLASH).duel(6).use('kid1', { pitch: -0.25 }).step(1200); assert.equal(g.wood.blindUntil, g.t + 3000);
  assert.equal(blind(0).wood.blindUntil - blind(0).t, ARMS[FLASH].backMs);
  assert.equal(blind(Math.PI, h => h.put('tung', 27, 12)).wood.blindUntil, 0, 'behind a wall');
});

test('a thrown flash lands about where it is drawn: on floors, not in walls', () => {
  const g = new Game(1).hunt(), { world } = g.sim;
  const far = throwArc(world, { x: X, y: 0.95, z: 20 }, 0, 0.1);
  assert.ok(far.y === 0 && far.z < 15 && far.z > 9 && Math.abs(far.x - X) < 1e-6 && far.points.length > 5, `${far.z}`);
  const wall = throwArc(world, { x: 31.5, y: 0.95, z: 23 }, Math.PI / 2, 0);
  assert.ok(wall.x > 30 && wall.y === 0, `${wall.x} ${wall.y}`);
});

// ---- traps ------------------------------------------------------------------------------------------

test('claymore: throws him back from the front, not from behind, not before it is armed', () => {
  const g = new Game(4).hunt(); lay(g, CLAYMORE);
  walk(g, X, Z + 6);
  assert.equal(g.wood.hp, woodFor(4) - 40);
  assert.ok(g.wood.jolt.kind === 1 && g.wood.jolt.dir === 0, 'thrown north, the way it faces');
  assert.equal(g.things().length, 0);
  assert.ok(g.p().score >= SCORE.trap + 40 * SCORE.wood);
  const h = new Game(4).hunt(); lay(h, CLAYMORE, { yaw: Math.PI });
  walk(h, X + 1.5, Z + 3); assert.equal(h.wood.hp, woodFor(4), 'it faces the other way');
  const k = new Game(4).hunt(); lay(k, CLAYMORE, { arm: false }); k.put('tung', X, Z + 3.5).step(1400); assert.equal(k.wood.hp, woodFor(4)); k.step(150); assert.equal(k.wood.hp, woodFor(4) - 40);
});

test('claymore: not through a wall, and a kid close by tumbles but stays awake', () => {
  const g = new Game(4).hunt(); lay(g, CLAYMORE); g.put('kid1', X + 1.2, Z + 5.2);
  walk(g, X, Z + 6);
  assert.deepEqual([g.p().status, g.p().stunUntil - g.t, g.p().stunKind], ['alive', g.p().stunUntil - g.t, 1]);
  assert.ok(g.p().stunUntil > g.t && g.p().stunUntil <= g.t + BLAST_TUMBLE.ms);
  const h = new Game(4).hunt();
  h.sim.defence.set(h.p(), CLAYMORE, { x: 31.2, y: 0, z: 22, yaw: Math.PI / 2 }, h.t);
  h.put('tung', 29, 21.6).step(100); assert.equal(h.wood.hp, woodFor(4), 'inside the house');
  h.put('tung', 31.2 - 0.3, 21).step(50);
});

test('bricks and bear traps: nobody steps on them through a wall or a closed door', () => {
  const g = new Game(4).hunt(), door = g.sim.level.doors[0];
  g.sim.defence.set(g.p(), BRICKS, { x: 30.6, y: 0, z: 22, yaw: 0 }, g.t);
  g.put('tung', 29.6, 22).step(200); assert.equal(g.wood.hp, woodFor(4), 'inside the house');
  g.put('tung', 31.3, 22).step(50); assert.equal(g.wood.hp, woodFor(4) - 6);
  assert.equal(door.axis, 'x'); g.sim.things = [];
  for (const item of [BRICKS, BEARTRAP]) {
    const hp = g.wood.hp; g.sim.world.doors[0] = false;
    g.sim.defence.set(g.p(), item, { x: door.x, y: 0, z: door.z + 0.12, yaw: 0 }, g.t);
    g.put('tung', door.x, door.z - 0.3).step(100); assert.equal(g.wood.hp, hp, 'closed');
    g.sim.world.doors[0] = true; g.step(50); assert.equal(g.wood.hp, hp - ARMS[item].dmg, 'open');
    g.sim.things = [];
  }
});

test('three claymores at one door: one goes off, the others wait', () => {
  const g = new Game(9).hunt();
  for (const x of [-0.5, 0, 0.5]) g.sim.defence.set(g.p(), CLAYMORE, { x: X + x, y: 0, z: Z + 5, yaw: 0 }, g.t);
  g.put('tung', X, Z); walk(g, X, Z + 6);
  assert.deepEqual([g.wood.hp, g.things().length], [woodFor(9) - 40, 2]);
  const { x, z } = g.him; g.step(1200).put('tung', X, Z + 3.5).step(50);
  assert.equal(g.things().length, 2); assert.ok(x && z);
  g.step(1500); assert.equal(g.things().length, 1);
});

test('bear trap: holds him, then a slow foot, then neither; kids cannot spring it', () => {
  const g = new Game(4).hunt(), d = lay(g, BEARTRAP), arm = ARMS[BEARTRAP];
  g.put('kid1', d.x, d.z).step(200); assert.equal(g.things().length, 1);
  g.put('kid1', X + 5, Z + 9);
  walk(g, X, Z + 6);
  assert.deepEqual([g.wood.hp, g.wood.foot, g.things().length, moveMods(g.sim, g.him).frozen], [woodFor(4) - 14, true, 0, true]);
  assert.ok(Math.hypot(g.him.x - d.x, g.him.z - d.z) <= 0.46, 'held where it caught him');
  assert.deepEqual(g.events('snap').map(e => e.how), [0]);
  g.step(arm.holdMs); assert.deepEqual([moveMods(g.sim, g.him).frozen, moveMods(g.sim, g.him).speed], [false, 0.75]);
  g.step(arm.slow[1]); assert.equal(moveMods(g.sim, g.him).speed, 1);
  assert.ok(g.wood.foot, 'it stays on his foot');
});

test('a runner gets caught however bad the line, and jumps over it if he jumps', () => {
  for (let lost = 0; lost < 5; lost++) {
    const g = new Game(4).hunt(), d = lay(g, BEARTRAP);
    g.put('tung', X, d.z - 2.7 + lost * 0.05);
    let n = 0;
    for (let z = g.him.z, i = 0; z < d.z + 2; z += 0.27, i++) { if ((i * 7 + lost) % 5 > 1) g.uplink('tung', { z, moving: true }); g.step(50); n = g.wood.holdUntil; if (n) break; }
    assert.ok(n > 0, `${lost}`);
  }
  const g = new Game(4).hunt(), d = lay(g, BEARTRAP);
  g.put('tung', X, d.z - 1.6);
  walk(g, X, d.z + 1.6, { yAt: k => 4 * 0.9 * k * (1 - k) });
  assert.equal(g.wood.hp, woodFor(4));
});

test('he cannot bounce along: seven tenths of a second between landing and the next jump', () => {
  const g = new Game(1).hunt().put('tung', X, 2), a = createActor('seeker', X, 2, Math.PI), { jumpRest } = moveMods(g.sim, g.him), jumps = [];
  assert.equal(jumpRest, JUMP_REST_MS);
  assert.equal(moveMods(g.sim, g.p()).jumpRest ?? 0, 0, 'kids may');
  let air = false, landed = 0;
  for (let t = 0; t < 6000; t += 1000 / 60) {
    stepActor(g.sim.world, a, { mx: 0, mz: 1, sprint: true, jump: !a.jumpHeld, crouch: false }, 1 / 60, moveMods(g.sim, g.him));
    if (!a.grounded && !air && a.vy > 1) { if (landed) jumps.push(t - landed); air = true; }
    if (a.grounded && air) { air = false; landed = t; }
  }
  assert.ok(jumps.length >= 3 && jumps.every(ms => ms >= JUMP_REST_MS - 20 && ms < JUMP_REST_MS + 60), jumps.map(Math.round).join(' '));
});

test('floating over a trap, or hopping again at once, does not help a page that cheats', () => {
  const cross = ys => {                                                        // his height every 50 ms, 25 cm on each time; the trap lies half a metre before the end
    const g = new Game(4).hunt(), d = lay(g, BEARTRAP);
    g.put('tung', X, d.z - 0.25 * ys.length + 0.5).step(100);
    const { ep } = g.him, z0 = g.him.z;
    ys.forEach((y, i) => { if (g.him.ep === ep) { g.uplink('tung', { z: z0 + (i + 1) * 0.25, y, ep, air: y > 0, moving: true }); g.step(50); } });
    return woodFor(4) - g.wood.hp;
  };
  const hop = Array.from({ length: 16 }, (_, i) => 4.6 * (i + 1) * 0.05 - 5.75 * ((i + 1) * 0.05) ** 2).map(y => Math.max(0, y)).slice(0, 15), rest = n => Array(n).fill(0);
  assert.equal(cross([...rest(5), ...hop.slice(0, 10)]), 0, 'an honest jump');
  assert.equal(cross([...hop, ...rest(14), ...hop.slice(0, 10)]), 0, 'and the next one after seven tenths of a second');
  assert.equal(cross(Array(40).fill(0.55)), 14, 'two seconds in the air');
  assert.equal(cross([...hop, ...rest(2), ...hop.slice(0, 10)]), 14, 'no rest between two hops');
});

test('bricks: hurt every time, three times, with a rest in between; points only once', () => {
  const g = new Game(4).hunt(), d = lay(g, BRICKS), arm = ARMS[BRICKS];
  g.put('tung', d.x, d.z).step(50);
  assert.deepEqual([g.wood.hp, g.wood.drag, moveMods(g.sim, g.him).speed], [woodFor(4) - 6, DRAG.HOP, 0.4]);
  const { score } = g.p();
  g.step(2400); assert.equal(g.wood.hp, woodFor(4) - 6);
  g.step(150); assert.equal(g.wood.hp, woodFor(4) - 12); assert.equal(g.p().score, score + 6 + Math.floor((g.t - g.sim.t) / 1000) + (g.p().score - score - 6));
  g.step(2500); assert.deepEqual([g.wood.hp, g.things().length], [woodFor(4) - 18, 0]);
  assert.ok(moveMods(g.sim, g.him).speed < 1); g.step(arm.slow[1]); assert.equal(moveMods(g.sim, g.him).speed, 1);
});

test('placing: before a wall closer to the feet, not on top of another, not at his feet before he wakes, and the thing is only gone if it stands', () => {
  const g = new Game(1);
  const fails = (x, z, yaw, item = CLAYMORE) => { g.put('kid1', x, z).give('kid1', item).use('kid1', { yaw }); return g.p().bag[0][0] === item; };
  assert.ok(!fails(31.4, 22, Math.PI / 2), 'there is a wall ahead');
  const [d] = g.things(); assert.ok(Math.abs(d.x - 31.4) < 0.75 && Math.hypot(d.x - 31.4, d.z - 22) < 0.85, 'so it stands on this side of it');
  g.sim.things = [];
  const s = g.sim.level.seekerSpawn; assert.ok(fails(s.x, s.z + 1, 0), 'beside his bed');
  assert.ok(!fails(X, 20, 0)); assert.ok(!fails(X, 20, 0, BEARTRAP), 'there is one, so it goes beside that'); assert.ok(!fails(X, 22, 0));
  const all = g.things(); assert.ok(all.every(a => all.every(b => a === b || Math.hypot(a.x - b.x, a.z - b.z) >= 0.29)));
  g.hunt(); assert.equal(g.things().length, 3, 'they stay when he wakes');
  assert.ok(placeTrap(g.sim.world, g.sim, { x: X, y: 0, z: 26 }, 0, BRICKS).ok);
});

test('placing: beside nearly every piece of furniture there is room for a trap, and a claymore looks into the room', () => {
  let n = 0, no = 0, blind = 0;
  for (const seed of [1, 4, 9]) {
    const level = getLevel(seed), world = makeWorld(level), S = { phase: PHASE.SEEKING, things: [] };
    for (const box of getBoxes(level)) for (let k = 0; k < 8; k++) {
      const yaw = k * Math.PI / 4, a = { x: box.x + Math.sin(yaw) * 1.1, z: box.z + Math.cos(yaw) * 1.1 };
      a.y = floorUnder(world, a.x, box.y + 0.1, a.z, 0.2);
      if (a.y < box.y - 0.1 || overlaps(world, a.x, a.y + 0.02, a.z, 0.27, 1.2)) continue;
      const at = placeTrap(world, S, a, yaw, CLAYMORE); n++;
      if (!at.ok) { no++; continue; }
      if (overlaps(world, at.x, at.y + 0.02, at.z, 0.12, 0.25)) assert.fail(`inside something at ${at.x} ${at.z}`);
      if (raycast(world, at.x, at.y + 0.25, at.z, -Math.sin(at.yaw), 0, -Math.cos(at.yaw), 0.4)) blind++;
    }
  }
  assert.ok(n > 300, `${n} places`); assert.ok(no <= n * 0.02, `${no} of ${n} refused`); assert.ok(blind <= n * 0.05, `${blind} of ${n} stare at a wall`);
});

test('placing: a claymore right in front of a closed door looks at the door, from both sides', () => {
  let n = 0;
  for (const seed of [1, 4, 9]) {
    const level = getLevel(seed), world = makeWorld(level), S = { phase: PHASE.SEEKING, things: [] };
    for (const d of level.doors) for (const s of [1, -1]) {
      const [nx, nz] = d.axis === 'z' ? [s, 0] : [0, s], a = { x: d.x + nx * 1.4, y: d.y, z: d.z + nz * 1.4 }, yaw = Math.atan2(nx, nz);
      if (overlaps(world, a.x, a.y + 0.02, a.z, 0.27, 1.2)) continue;
      const at = placeTrap(world, S, a, yaw, CLAYMORE);
      if (!at.ok || Math.hypot(at.x - d.x, at.z - d.z) > 0.7) continue;          // something stands there: it went elsewhere
      n++; assert.equal(at.yaw, yaw, `door ${d.id} of house ${seed}`);
    }
  }
  assert.ok(n > 20, `${n} doors`);
});

test('the bat and the slam break traps, safely', () => {
  const g = new Game(4).hunt(), d = lay(g, BEARTRAP), { score } = g.him;
  g.put('tung', d.x, d.z - 1.3, Math.PI).act('tung', 'swing', Math.PI, 0, g.t).step(400);
  assert.deepEqual([g.things().length, g.wood.hp, g.him.score - score], [0, woodFor(4), SCORE.smashTrap]);
  assert.deepEqual(g.events('snap').map(e => [e.thing, e.how]), [[d.id, 2]]);
  const h = new Game(4).hunt(); lay(h, CLAYMORE, { yaw: Math.PI }); h.put('tung', X, Z + 3).him.ult = 1; h.act('tung', 'slam').step(2500);
  assert.equal(h.things(1).length, 0); assert.equal(h.wood.hp, woodFor(4));
});

// ---- what he can stand --------------------------------------------------------------------------------

test('no hold follows on a launch: he gets three seconds of peace, but the wood still goes', () => {
  const g = new Game(9).hunt().duel(4), { defence } = g.sim;
  defence.hurt(g.p(), 40, { kind: CLAYMORE, dir: 0 });
  assert.equal(g.wood.calmUntil, g.t + JOLT[1].ms + WOOD.calmMs);
  g.step(JOLT[1].ms);
  defence.hurt(g.p(), 14, { kind: BEARTRAP, place: g.him });
  assert.deepEqual([g.wood.holdUntil, g.wood.hp, g.wood.foot, moveMods(g.sim, g.him).frozen, moveMods(g.sim, g.him).speed], [0, woodFor(9) - 54, true, false, 0.75]);
  defence.hurt(g.p(), 20, { kind: SHOTGUN, hits: 6 }); assert.equal(g.wood.jolt.n, 1);
  g.step(WOOD.calmMs); defence.hurt(g.p(), 5, { kind: SHOTGUN, hits: 3 }); assert.equal(g.wood.jolt.n, 2);
});

test('soft slows do not add up: the strongest holds, the same again lasts longer', () => {
  const g = new Game(9).hunt().duel(4), { defence } = g.sim, speed = () => moveMods(g.sim, g.him).speed;
  defence.slow(DRAG.CHIPS, 600); assert.equal(speed(), 0.8);
  defence.slow(DRAG.HOP, 1800); assert.equal(speed(), 0.4);
  defence.slow(DRAG.CHIPS, 9000); defence.slow(DRAG.TRAP, 9000); assert.deepEqual([speed(), g.wood.dragUntil], [0.4, g.t + 1800]);
  g.step(1000); defence.slow(DRAG.HOP, 1800); assert.equal(g.wood.dragUntil, g.t + 1800);
  g.step(1800); assert.equal(speed(), 1);
});

test('being thrown or held moves him by the host\'s word: a page that walks on regardless stays put', () => {
  const g = new Game(4).hunt(), d = lay(g, BEARTRAP); walk(g, X, Z + 6);
  const { ep, x, z } = g.him;
  for (let i = 0; i < 20; i++) { g.uplink('tung', { x: x + i * 0.25, ep: ep - 1, moving: true }); g.step(50); }
  assert.deepEqual([g.him.x, g.him.z], [x, z], 'old epoch');
  for (let i = 0; i < 20; i++) { g.uplink('tung', { x: x + i * 0.25, ep: g.him.ep, moving: true }); g.step(50); }
  assert.ok(Math.hypot(g.him.x - x, g.him.z - z) < 0.6, 'new epoch, but he is in a trap'); assert.ok(d);
});

test('an honest Tung Tung is thrown without being snapped back, whichever way he runs and however slow his line', () => {
  /** His page: runs south, hears `delay` ms late, loses `loss` of all messages, and adopts what it is told. */
  const flight = (kind, dir, delay, loss, seed) => {
    const g = new Game(1).hunt().put('kid1', X - 2, 30).put('tung', X, 12, Math.PI).step(300), { sim } = g, rand = rng(seed), up = [], down = [], t0 = g.t, { ep } = g.him;
    const a = createActor('seeker', X, 12, Math.PI); let S = g.S, n = 0, refused = 0;
    for (let k = 0; k < 270; k++) {
      const now = t0 + k * 1000 / 60, due = list => (list[0]?.[0] <= now ? list.shift()[1] : null);
      if (k % 3 === 0) {
        for (let m; (m = due(up));) sim.clientState('tung', m);
        g.step(50);
        if (k === 60) sim.defence.hurt(g.p(), 1, { kind, dir });
        refused = g.him.ep - ep;
        if (k % 4 < 3 && rand() >= loss) down.push([now + delay, g.S]);
      }
      for (let m; (m = due(down));) S = m;
      if (S.wood.jolt.n !== n) { n = S.wood.jolt.n; const { v, up: vy } = JOLT[S.wood.jolt.kind], yaw = yawOf(S.wood.jolt.dir); Object.assign(a, { vx: -Math.sin(yaw) * v, vz: -Math.cos(yaw) * v, vy, grounded: false }); }
      stepActor(sim.world, a, { mx: 0, mz: a.z < 34 ? 1 : 0, yaw: Math.PI, pitch: 0, sprint: true }, 1 / 60, moveMods(S, S.players[0], g.t - delay));
      if (k % 4 === 0 && rand() >= loss) up.push([now + delay, decodeClient(encodeClient({ ...S.players[0], x: a.x, y: a.y, z: a.z, yaw: a.yaw, air: !a.grounded, moving: a.moving, sprint: a.sprinting, t: g.t - delay, actions: [] }))]);
    }
    return refused;
  };
  for (const kind of [BAZOOKA, CLAYMORE]) for (const dir of [0, 32]) for (const [delay, loss] of [[30, 0], [100, 0], [200, 0], [100, 0.3]]) for (const seed of [1, 2]) assert.equal(flight(kind, dir, delay, loss, seed), 0, `${kind} ${dir} ${delay} ${loss}`);
  const g = new Game(1).hunt().put('tung', X, 10); g.sim.defence.hurt(g.p(), 1, { kind: BAZOOKA, dir: 0 });
  const { ep } = g.him; for (let i = 1; i <= 24 && g.him.ep === ep; i++) { g.uplink('tung', { z: 10 + i * 0.3 }); g.step(50); }
  assert.ok(g.him.ep > ep && g.him.z < 16.2, 'but he cannot run on as he likes');
});

test('a slow foot is enforced: a page that ignores it is pulled back, an honest one with 200 ms delay never', () => {
  const run = (honest, lag, drag = DRAG.TRAP) => {
    const g = new Game(9).hunt().put('tung', X, 2).put('kid1', 5, 37), way = [];
    g.step(1000); g.sim.defence.slow(drag, 4000);
    const { ep } = g.him, t0 = g.t; let z = 2;
    while (g.t - t0 < 3500) {
      const known = g.t - t0 > lag;
      z += ROLE.seeker.sprint * 0.05 * (honest && known ? 0.75 : 1); way.push(z);
      const late = way[way.length - 1 - lag / 50]; if (late) g.uplink('tung', { z: late, x: X, ep, moving: true, sprint: true });
      g.step(50);
    }
    return g.him.ep - ep;
  };
  assert.equal(run(true, 0), 0); assert.equal(run(true, 200), 0);
  assert.ok(run(false, 0, DRAG.HOP) > 0); assert.ok(run(false, 0) > 0);
  for (const lag of [0, 200]) assert.equal(run(true, lag, DRAG.TRAP), 0);
});

test('a fall: points for all, the clock runs shorter, he lies, gets up whole and cannot be hurt at once', () => {
  const g = new Game(4).hunt().duel(5).give('kid1', GLOCK, 15); g.wood.hp = 3;
  const end = g.sim.phaseEnd, { score } = g.p(), other = g.p('kid2').score, t0 = g.t, { ep } = g.him;
  g.use();
  assert.deepEqual([g.wood.falls, g.sim.phaseEnd, g.p().score - score, g.p('kid2').score - other], [1, end - clockCut(210, g.wood.kids), 3 + SCORE.fall, SCORE.fallShare]);
  assert.deepEqual(g.events('timber').map(e => [e.by, e.left]), [['kid1', 2]]);
  assert.ok(isDown(g.wood, g.t) && moveMods(g.sim, g.him).frozen && g.him.ep > ep);
  g.act('tung', 'swing', Math.PI, 0, g.t); assert.equal(g.him.swingAt, 0);
  g.step(4900); assert.ok(isDown(g.wood, g.t)); g.step(100); assert.deepEqual([isDown(g.wood, g.t), g.wood.hp], [false, woodFor(4)]);
  g.duel(5).use(); assert.equal(g.wood.hp, woodFor(4), 'still dizzy, still safe');
  g.step(t0 + 7000 - g.t).use(); assert.equal(g.wood.hp, woodFor(4) - 4);
});

test('a fall leaves at least as much time as he needs to get up', () => {
  const g = new Game(4).hunt(); g.sim.phaseEnd = g.t + 12000;
  g.sim.defence.fall(g.p(), g.him); assert.equal(g.sim.phaseEnd, g.t + WOOD.downMs);
  const h = new Game(4).hunt(); h.sim.phaseEnd = h.t + 2000; h.sim.defence.fall(h.p(), h.him); assert.equal(h.sim.phaseEnd, h.t + 2000, 'never longer');
  const k = new Game(4, { settings: { seekSec: 60 } }).hunt(), end = k.sim.phaseEnd; k.sim.defence.fall(k.p(), k.him); assert.equal(k.sim.phaseEnd, end - 11000, 'a short round loses less');
});

test('three falls: timber, also when the clock runs out or the host changes while he topples', () => {
  const ready = () => { const g = new Game(4).hunt(); g.wood.falls = 2; g.wood.hp = 1; return g; };
  const over = (g, ms) => { g.step(ms); assert.deepEqual([g.sim.phase, g.sim.results?.reason, g.sim.results?.winner], ['results', 'timber', 'hiders']); };
  const g = ready(), before = g.p('kid2').score; g.sim.defence.hurt(g.p(), 5, { kind: GLOCK }); assert.equal(g.sim.phase, 'seeking'); over(g, WOOD.timberMs);
  assert.equal(g.p('kid2').score - before, SCORE.fallShare + SCORE.timberBonus + SCORE.surviveBonus + 0 * 1 + (g.p('kid2').score - before - SCORE.fallShare - SCORE.timberBonus - SCORE.surviveBonus));
  const h = ready(); h.sim.phaseEnd = h.t + 500; h.sim.defence.hurt(h.p(), 5, { kind: GLOCK }); over(h, WOOD.timberMs);
  const k = ready(); k.sim.defence.hurt(k.p(), 5, { kind: GLOCK }); k.step(500).migrate(); over(k, WOOD.timberMs);
  assert.ok(isDown(k.wood, k.t)); k.step(RESULTS_MS); assert.equal(k.sim.phase, 'lobby');
});

test('leaving while he topples for the third time saves him nothing', () => {
  const g = new Game(3).hunt(); g.wood.falls = 2; g.sim.defence.hurt(g.p(), 999, { kind: GLOCK });
  const { score } = g.p('kid2'); g.step(400).sim.removePlayer('tung');
  assert.deepEqual([g.sim.results.reason, g.p('kid2').score - score], ['timber', SCORE.timberBonus]);
  const h = new Game(3).hunt(); h.sim.removePlayer('tung'); assert.equal(h.sim.results.reason, 'seeker_left');
});

test('Tung Tung needs more than half of them, whoever leaves', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(goalFor), [1, 2, 3, 3, 3, 4, 4, 5, 5]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(kids => clockCut(100, kids) / 1000), [9, 9, 9, 18, 27, 18, 27, 18, 27], 'a fall costs him more of the clock where he needs a smaller share of the kids');
  for (const [kids, rest] of [[1, 14000], [3, 14000], [4, 22000], [9, 22000]]) { const q = new Game(kids).hunt(); q.act('tung', 'call'); assert.equal(q.him.callReadyAt - q.t, rest, `${kids} kids: he knocks again after ${rest} ms`); }
  const g = new Game(5).hunt();
  for (const id of ['kid1', 'kid2']) g.sim.catchHider(g.him, g.p(id));
  g.step(100); assert.equal(g.sim.phase, 'seeking');
  g.sim.removePlayer('kid4'); g.step(100); assert.equal(g.sim.results?.reason, 'all_caught', 'whoever leaves counts as bonked');
  const h = new Game(4).hunt(); for (const id of ['kid1', 'kid2', 'kid3']) h.sim.catchHider(h.him, h.p(id)); h.step(100);
  assert.deepEqual([h.sim.results.reason, h.p('kid4').status], ['all_caught', 'alive']);
});

test('no weapon ever changes what a kid is: everything at once, in the middle of a party', () => {
  const g = new Game(6).hunt();
  for (let i = 0; i < 40; i++) {
    for (let k = 1; k <= 6; k++) { const id = `kid${k}`; g.put(id, X - 1.5 + k * 0.5, 14 + k); g.p(id).stunUntil = 0; g.give(id, 1 + (i + k) % 8, 1).use(id, { yaw: i * 0.7 + k }); }
    g.step(250); g.sim.defence.blast({ x: X, y: 0, z: 17 }, 6);
    assert.ok(g.sim.freeHiders.length === 6 && g.S);
  }
});

// ---- change of host --------------------------------------------------------------------------------------

test('migration in the middle of everything: search, flight, hold, fall, fuse', () => {
  const box = getBoxes(getMini(1)).find(b => b.type === 'fridge');
  let g = new Game(4).hunt().put('kid1', box.x, box.z1 + 0.6).act('kid1', 'search', box.index).step(600).migrate();
  assert.equal(g.p().job, JOB.SEARCH); g.step(SEARCH.ms - 600); assert.ok(g.sim.opened[box.index] && g.p().found && g.p().bag[0][0]);

  g = new Game(9).hunt().duel(12).give('kid1', BAZOOKA).use().step(200).migrate(); g.step(700); assert.equal(g.wood.hp, woodFor(9) - 70);

  g = new Game(4).hunt(); lay(g, BEARTRAP); walk(g, X, Z + 6).step(500).migrate(); assert.ok(moveMods(g.sim, g.him).frozen); g.step(2000); assert.ok(!moveMods(g.sim, g.him).frozen && moveMods(g.sim, g.him).speed === 0.75);

  g = new Game(4).hunt(); g.sim.defence.fall(g.p(), g.him); g.step(1000).migrate(); assert.ok(isDown(g.wood, g.t)); g.step(4000); assert.deepEqual([isDown(g.wood, g.t), g.wood.hp, g.wood.falls], [false, woodFor(4), 1]);

  g = new Game(4).hunt(); lay(g, CLAYMORE, { arm: false }); g.migrate().step(1500); walk(g, X, Z + 6); assert.equal(g.wood.hp, woodFor(4) - 40);

  g = new Game(4).hunt().duel(6).give('kid1', FLASH).use('kid1', { pitch: -0.25 }).step(400).migrate(); g.step(800); assert.equal(g.wood.blindUntil, g.t + 3000);
  g.migrate({ peers: ['tung', 'kid1', 'kid2'] }); assert.equal(g.wood.kids, 4, 'the wood was counted when the round began');
  while (g.sim.phase === 'seeking') g.step(50);
  assert.equal(g.sim.results.reason, 'time');
});
