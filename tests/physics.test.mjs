import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOWS, PHASE, ROLE, STAMINA, WALL_H, WORLD, WATER_SLOW, FINAL_SPEEDUP, SILL_H, STOREY_H, CELL, GRID, RAIL_H, HEDGE_H, fwd, rng } from '../public/js/shared/constants.js';
import {
  makeWorld, setBoxes, createActor, stepActor, overlaps, raycast, lineOfSight, checkMove, floorAt, floorUnder, applyChange, JUMP_REACH, DETOUR_MS,
} from '../public/js/shared/physics.js';
import { generateLevel } from '../public/js/shared/level.js';
import { getBreakables, getOpenings } from '../public/js/shared/breakables.js';
import { hitCode, slamCode } from '../public/js/shared/fracture.js';
import { findPath, randomReachable } from '../public/js/shared/nav.js';
import { Sim } from '../public/js/shared/sim.js';
import { miniLevel } from './fixtures/mini-level.mjs';

const level = miniLevel();
const LEVELS = [level, ...[11, 22, 33].map(s => generateLevel(s))];
const W = () => makeWorld(level);
const NORTH = 0, WEST = Math.PI / 2, SOUTH = Math.PI, EAST = -Math.PI / 2;
/** Runs held input for `sec` seconds; input may be a function of time. */
function run(w, a, input, sec, dt = 1 / 60, mods) {
  for (let t = 0; t < sec - 1e-9; t += dt) stepActor(w, a, typeof input === 'function' ? input(t) : input, Math.min(dt, sec - t), mods);
  return a;
}
const speed = a => Math.hypot(a.vx, a.vz);
/** Blows on a piece from where `from` stands, spread over it; `n` of them, or until it is gone. */
function smash(w, piece, n = 1, r = rng(piece.id + 1), from = { x: piece.x + r() - 0.5, y: piece.y + 1, z: piece.z + r() - 0.5 }) {
  const { x0, x1, y0, y1, z0, z1 } = piece.box, code = hitCode(piece, x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), z0 + r() * (z1 - z0), from.x, from.y, from.z);
  applyChange(w, w.ruin.hit(code));
  return n > 1 && !w.ruin.isGone(piece.id) ? smash(w, piece, n - 1, r, from) : code;
}
const actor = (role, { x, y = 0, z }, yaw) => Object.assign(createActor(role, x, z, yaw), { y });
const near = (v, want, tol, msg) => assert.ok(Math.abs(v - want) <= tol, `${msg ?? 'value'}: ${v} should be ${want} +- ${tol}`);

test('walk, sprint and crouch reach their speeds quickly and stop quickly', () => {
  for (const role of ['hider', 'seeker']) {
    const R = ROLE[role], w = W();
    const a = createActor(role, 20, 33, WEST);
    run(w, a, { mz: 1 }, 0.15);
    near(speed(a), R.walk, 0.01, `${role} walk`);
    run(w, a, { mz: 1, sprint: true }, 0.15);
    near(speed(a), R.sprint, 0.01, `${role} sprint`);
    run(w, a, {}, 0.2);
    assert.equal(speed(a), 0);
    run(w, a, { mx: 1, mz: 1 }, 0.2);
    near(speed(a), R.walk, 0.01, 'diagonal is not faster');
    run(w, a, { mz: 1, crouch: true }, 0.2);
    near(speed(a), R.crouch, 0.01, `${role} crouch`);
    assert.equal(a.crouch, R.canCrouch);
  }
});

test('forward follows the yaw convention', () => {
  for (const [yaw, dx, dz] of [[NORTH, 0, -1], [WEST, -1, 0], [SOUTH, 0, 1], [EAST, 1, 0]]) {
    const a = run(W(), createActor('hider', 20, 32, 0), { mz: 1, yaw }, 0.5);
    assert.equal(Math.sign(Math.round((a.x - 20) * 10)), dx);
    assert.equal(Math.sign(Math.round((a.z - 32) * 10)), dz);
  }
});

test('stamina drains in ~5 s, blocks sprinting when empty, regenerates after a rest', () => {
  const w = W(), a = createActor('hider', 20, 33);
  const circle = t => ({ mz: 1, sprint: true, yaw: t * 1.5 });
  run(w, a, circle, 4.8); assert.ok(a.sprinting && a.stamina > 0.02);
  run(w, a, circle, 0.4); assert.ok(!a.sprinting && a.exhausted);
  near(speed(a), ROLE.hider.walk, 0.1, 'drops to a walk');
  const s = a.stamina;
  run(w, a, {}, 0.4); assert.ok(a.stamina - s < 0.01, 'no regen before the delay');
  run(w, a, {}, 0.8 + 7); near(a.stamina, 1, 0.01);
  a.stamina = STAMINA.minToSprint - 0.05; a.exhausted = true; a.restT = 0;
  run(w, a, circle, 0.1); assert.equal(a.sprinting, false, 'exhausted players need a breather first');
  assert.equal(run(w, createActor('hider', 20, 33), { mz: -1, sprint: true }, 0.2).sprinting, false, 'no backwards sprint');
});

test('modifiers: frozen, speed and water', () => {
  const w = W();
  const a = createActor('seeker', 14.5, 37.5);
  run(w, a, { mz: 1, jump: true, yaw: 1, pitch: 0.2 }, 0.5, 1 / 60, { frozen: true });
  assert.deepEqual([a.x, a.y, a.z, a.yaw, a.pitch], [14.5, 0, 37.5, 1, 0.2]);
  run(w, a, { mz: 1, sprint: true, yaw: 0 }, 0.3, 1 / 60, { speed: FINAL_SPEEDUP });
  near(speed(a), ROLE.seeker.sprint * FINAL_SPEEDUP, 0.01);
  const pond = run(w, createActor('hider', 4.2, 34.5, SOUTH), { mz: 1 }, 0.4);
  assert.equal(floorAt(level, pond.x, pond.z), 3);
  near(speed(pond), ROLE.hider.walk * WATER_SLOW, 0.01, 'wading');
});

test('walls stop actors without jitter and slide them at any angle', () => {
  for (const hz of [10, 30, 60, 144, 240]) {
    const w = W(), a = createActor('hider', 28, 20.5, EAST);        // study, east wall at x = 30
    run(w, a, { mz: 1, sprint: true, yaw: EAST }, 0.8, 1 / hz);
    near(a.x, 30 - ROLE.hider.radius, 1e-3, `flush at ${hz} Hz`);
    const x = a.x;
    for (let i = 0; i < 40; i++) { stepActor(w, a, { mz: 1, sprint: true, yaw: EAST }, 1 / hz); near(a.x, x, 1e-6, 'jitter'); }
    const z = a.z;
    run(w, a, { mz: 1, yaw: EAST + 0.7 }, 0.5, 1 / hz);
    near(a.x, x, 1e-3); near(z - a.z, Math.sin(0.7) * ROLE.hider.walk * 0.5, 0.15, 'slide distance');
  }
});

test('inner corners are stable, outer corners are rounded', () => {
  const w = W();
  const c = createActor('hider', 22, 23.5, 0);                       // study, bin in the south-west corner
  run(w, c, { mz: 1, sprint: true, yaw: SOUTH - 0.8 }, 1.5);
  const at = [c.x, c.z];
  run(w, c, { mz: 1, sprint: true, yaw: SOUTH - 0.8 }, 0.5);
  near(c.x, at[0], 1e-4); near(c.z, at[1], 1e-4);
  // brush past the car's corner: slightly offset head-on contact must slip around it
  const b = createActor('seeker', 9 + 0.29, 31, SOUTH);
  run(w, b, { mz: 1, yaw: SOUTH }, 1);
  assert.ok(b.z > 34 && b.x > 9.3, `slipped past the corner (${b.x}, ${b.z})`);
});

test('simulation result barely depends on the frame rate', () => {
  const script = t => ({ mz: 1, mx: t > 0.999 ? 0.5 : 0, sprint: t > 0.499, yaw: 0.2 + Math.floor(t * 10 + 1e-6) / 10, jump: t > 0.799 && t < 0.999 });
  const ends = [10, 20, 60, 120, 240].map(hz => run(W(), createActor('hider', 20, 33), script, 2, 1 / hz));
  for (const e of ends) assert.ok(Math.hypot(e.x - ends[4].x, e.z - ends[4].z) < 0.3, 'diverged');
});

test('jumping: height, buffering, coyote time, no bunny hop while held', () => {
  const w = W(), a = createActor('hider', 20, 33);
  let top = 0, jumps = 0, landed = 0;
  for (let i = 0; i < 120; i++) { stepActor(w, a, { jump: true }, 1 / 60); top = Math.max(top, a.y); jumps += a.jumped; landed = Math.max(landed, a.landed); }
  near(top, 0.92, 0.04); assert.equal(jumps, 1); near(landed, ROLE.hider.jump, 0.2, 'impact speed');
  run(w, a, {}, 0.1);
  stepActor(w, a, { jump: true }, 1 / 60);
  while (a.vy > -4) stepActor(w, a, {}, 1 / 60);                     // about 50 ms before touchdown
  assert.ok(a.y > 0.05);
  stepActor(w, a, { jump: true }, 1 / 60);
  let again = false;
  for (let i = 0; i < 8; i++) { stepActor(w, a, {}, 1 / 60); again ||= a.jumped; }
  assert.ok(again, 'early press is buffered');
  const c = Object.assign(createActor('hider', 2.5, 23.5, EAST), { y: 0.9 });      // walk off a crate edge, then press jump
  while (c.grounded) stepActor(w, c, { mz: 1, yaw: EAST }, 1 / 60);
  stepActor(w, c, { mz: 1, yaw: EAST }, 1 / 60);
  stepActor(w, c, { mz: 1, yaw: EAST, jump: true }, 1 / 60);
  assert.ok(c.vy > 3, 'coyote jump');
});

test('furniture can be climbed, low ceilings block standing up', () => {
  const w = W(), a = createActor('hider', 3, 25.2);                 // jump onto the crate at (2.5, 23.5)
  run(w, a, t => ({ mz: 1, yaw: Math.atan2(0.5, 1.7), jump: t > 0.05 }), 0.5);
  near(a.y, 0.9, 1e-3, 'on the crate'); assert.ok(a.grounded);
  const low = miniLevel();
  low.solids.push({ kind: 'prop', prop: 0, x0: 19, y0: 0.9, z0: 31, x1: 21, y1: 1.1, z1: 34 });
  const lw = makeWorld(low), b = createActor('hider', 20, 35, NORTH);
  run(lw, b, { mz: 1 }, 1); near(b.z, 34 + ROLE.hider.radius, 0.01, 'too tall to walk under');
  run(lw, b, { mz: 1, crouch: true }, 1); assert.ok(b.z < 33.6);
  run(lw, b, {}, 0.5); assert.ok(b.crouch && b.height === ROLE.hider.crouchHeight, 'cannot stand up');
  run(lw, b, { mz: 1 }, 1.6); assert.ok(!b.crouch && b.z < 31, 'stands up once clear');
});

test('hiders vault every window, both ways, walking, sprinting or crouch-jumping; the seeker never fits', () => {
  for (const lv of LEVELS) {
    const w = makeWorld(lv);
    let tried = 0;
    for (const win of lv.windows) for (const dir of [-1, 1]) {
      const alongX = win.axis === 'x', yaw = alongX ? (dir < 0 ? NORTH : SOUTH) : (dir < 0 ? WEST : EAST);
      const at = (d, off = 0) => (alongX ? [win.x + off, win.z + d] : [win.x + d, win.z + off]);
      // the approach may be furnished; use the first clear run-up lane, and require a free landing
      const lane = [0, 0.25, -0.25].filter(o => Math.abs(o) + 0.5 <= win.w / 2 + 1e-6).find(o => [0.7, 1, 1.4].every(d =>
        [d, -d].every(s => !overlaps(w, at(s, o)[0], win.y + 0.01, at(s, o)[1], ROLE.seeker.radius, 1.98) && (d > 1 || floorUnder(w, at(s, o)[0], win.y + 0.05, at(s, o)[1], 0.1) === win.y))));
      if (lane === undefined) continue;
      tried++;
      const side = a => Math.sign(((alongX ? a.z - win.z : a.x - win.x)) * dir);
      for (const style of [{}, { sprint: true }, { crouch: true }]) {
        const [x, z] = at(-1.4 * dir, lane), a = actor('hider', { x, y: win.y, z }, yaw);
        if (floorUnder(w, x, win.y + 0.05, z, 0.1) < win.y) continue;            // he would start outside, up in the air
        for (let i = 0; i < 180 && side(a) < 1; i++) {
          const d = Math.abs(alongX ? a.z - win.z : a.x - win.x);
          stepActor(w, a, { mz: 1, yaw, jump: d < 1.1, ...style }, 1 / 60);
        }
        run(w, a, { mz: 1, yaw }, 0.4);
        assert.ok(side(a) > 0, `hider ${JSON.stringify(style)} through ${JSON.stringify(win)} dir ${dir} seed ${lv.seed}`);
      }
      const [x, z] = at(-1.4 * dir, lane), s = actor('seeker', { x, y: win.y, z }, yaw);
      run(w, s, t => ({ mz: 1, mx: Math.sin(t * 5) * 0.4, yaw, sprint: true, crouch: t % 1 > 0.5, jump: t % 0.7 < 0.35 }), 4);
      assert.ok(side(s) < 0, 'seeker is stopped');
    }
    assert.ok(tried >= 4, `only ${tried} usable window approaches in seed ${lv.seed}`);
  }
});

test('gaps narrower than the body stay closed', () => {
  const tight = miniLevel();
  tight.props.push({ id: tight.props.length, type: 'crate', x: 20, z: 34, rot: 0, spot: -1 }, { id: tight.props.length + 1, type: 'crate', x: 21.5, z: 34, rot: 0, spot: -1 });
  for (const p of tight.props.slice(-2)) tight.solids.push({ kind: 'prop', prop: p.id, x0: p.x - 0.5, x1: p.x + 0.5, y0: 0, y1: 0.9, z0: 33.5, z1: 34.5 });
  for (const hz of [20, 60, 144]) for (const off of [0, 0.05, -0.1]) {
    const a = createActor('hider', 20.75 + off, 36, NORTH);
    run(makeWorld(tight), a, { mz: 1, sprint: true }, 2, 1 / hz);
    assert.ok(a.z > 34.5, `squeezed in to ${a.z}`);
  }
});

test('closed doors block, open doors let both roles through; a closing door pushes people out', () => {
  for (const role of ['hider', 'seeker']) {
    const w = W(), a = createActor(role, 13.5, 17, NORTH);
    run(w, a, { mz: 1 }, 1); assert.ok(a.z > 15.75);
    w.doors[0] = true;
    run(w, a, { mz: 1 }, 1); assert.ok(a.z < 15);
    for (const dz of [-0.2, -0.01, 0, 0.1, 0.3]) for (const input of [{}, { mz: 1 }, { mz: -1, mx: 1 }]) {
      const b = createActor(role, 13.5 + 0.1, 15.75 + dz, NORTH);
      w.doors[0] = false;
      let px = b.x, pz = b.z;
      for (let i = 0; i < 60; i++) {
        stepActor(w, b, input, 1 / 60);
        assert.ok(Math.hypot(b.x - px, b.z - pz) < 0.35, 'no teleport');
        px = b.x; pz = b.z;
      }
      assert.equal(overlaps(w, b.x, b.y, b.z, ROLE[role].radius - 0.005, b.height), null);
    }
  }
});

test('an actor placed anywhere inside geometry gets out', () => {
  for (const lv of LEVELS) {
    const w = makeWorld(lv), r = rng(5);
    for (const s of w.hash.flat()) {
      if (s.y0 % STOREY_H || ['slab', 'cap', 'stair', 'fence'].includes(s.kind) || (s.board >= 0 && !w.boards[s.board])) continue;
      const a = actor('hider', { x: s.x0 + r() * (s.x1 - s.x0), y: s.y0, z: s.z0 + r() * (s.z1 - s.z0) });
      run(w, a, {}, 2);
      assert.equal(overlaps(w, a.x, a.y, a.z, ROLE.hider.radius - 0.005, a.height), null, `${s.kind} at ${a.x}, ${a.z}`);
      assert.ok(a.x > 0.5 && a.z > 0.5 && a.x < WORLD - 0.5 && a.z < WORLD - 0.5);
    }
  }
});

test('seventeen blows on one spot open a brick wall for bodies, rays and checkMove; two before that there is a peephole', () => {
  const w = W(), pieces = getBreakables(level);
  const wall = pieces.find(p => p.kind === 'wall' && p.box.x0 <= 22.25 && p.box.x1 >= 22.25 && p.z > 25 && p.z < 25.5);
  const from = { x: wall.x, y: 0, z: 26.2 }, to = { x: wall.x, y: 0, z: 24.2 }, code = hitCode(wall, wall.x, 1.2, wall.z, from.x, 1.5, from.z);
  const through = role => run(w, actor(role, from, NORTH), { mz: 1, yaw: NORTH }, 1).z < 24.5, sees = y => lineOfSight(w, { ...from, y }, { ...to, y });
  const open = () => [through('seeker'), through('hider'), checkMove(w, 'seeker', from, to, 500, 0).ok];
  assert.deepEqual([...open(), sees(1.2)], [false, false, false, false]);
  for (let i = 0; i < 14; i++) { applyChange(w, w.ruin.hit(code)); assert.ok(!sees(1.2)); }
  applyChange(w, w.ruin.hit(code)); assert.ok(w.ruin.dead[wall.id].some(Boolean), 'peephole');
  assert.deepEqual(open(), [false, false, false]);
  for (const dx of [0.1, -0.1]) applyChange(w, w.ruin.hit(hitCode(wall, wall.x + dx, 1.2, wall.z, from.x, 1.5, from.z)));
  assert.deepEqual([...open(), sees(1.2)], [true, true, true, true]);
  const crate = pieces.find(p => p.kind === 'prop' && p.x === 2.5), a = actor('hider', { x: 2.5, y: 0.9, z: crate.z });
  run(w, a, {}, 0.2); assert.equal(a.y, 0.9);
  smash(w, crate);
  run(w, a, {}, 0.8); assert.equal(a.y, 0, 'falls when the crate is smashed');
});

test('hedges and rails belong to pieces: they stop bodies until they are smashed, and one looks between the bars', () => {
  const w = W(), hedge = getBreakables(level).find(p => p.kind === 'hedge'), walk = (world, from, yaw) => run(world, actor('seeker', from, yaw), { mz: 1, yaw }, 0.8);
  assert.ok(hedge.cells.length <= 4 && walk(w, { x: hedge.x, z: hedge.box.z0 - 0.6 }, SOUTH).z < hedge.box.z0);
  assert.equal(raycast(w, hedge.x, HEDGE_H - 0.1, hedge.box.z0 - 1, 0, 0, 1, 3).solid.brk, hedge.id);
  smash(w, hedge);
  assert.notEqual(raycast(w, hedge.x, HEDGE_H - 0.1, hedge.box.z0 - 1, 0, 0, 1, 3)?.solid.brk, hedge.id);
  let tried = 0;
  for (const lv of LEVELS.slice(1)) for (const p of getBreakables(lv).filter(p => p.kind === 'rail')) {
    const u = makeWorld(lv), a = p.axis === 'x', s = p.side > 0 ? 1 : -1, y = p.box.y0, spot = d => (a ? { x: p.x, y, z: p.z + d * s } : { x: p.x + d * s, y, z: p.z }), from = spot(0.7), yaw = a ? (s > 0 ? NORTH : SOUTH) : (s > 0 ? WEST : EAST);
    if (overlaps(u, from.x, y + 0.01, from.z, 0.34, 2) || overlaps(u, spot(-1).x, y + 0.01, spot(-1).z, 0.6, 2) || floorUnder(u, spot(-1).x, y, spot(-1).z, 0.4) > y - 1) continue;
    tried++;
    const over = q => (a ? (q.z - p.z) * s : (q.x - p.x) * s) < -0.05, ray = opts => raycast(u, from.x, y + 0.5, from.z, -(a ? 0 : s), 0, -(a ? s : 0), 1.2, opts);
    assert.ok(!over(walk(u, from, yaw)) && ray().solid.brk === p.id && !ray({ skip: 'rail' }) && lineOfSight(u, { ...from, y: y + 0.5 }, { ...spot(-0.5), y: y + 0.5 }));
    const jump = actor('hider', spot(1), yaw);
    if (!overlaps(u, jump.x, y + 0.01, jump.z, 0.34, 2)) { run(u, jump, t => ({ mz: 1, yaw, sprint: true, jump: t < 0.3 }), 1.2); assert.ok(jump.y < y - 0.25, `hops over the rail, ${JSON.stringify([jump.x, jump.y, jump.z])}`); }
    smash(u, p);
    assert.ok(walk(u, from, yaw).y < y - 0.3 && !ray(), 'nothing holds him now');
  }
  assert.ok(tried >= 6, `${tried} rails`);
});

test('stairs: both roles, up and down, at any frame rate, nobody stuck or in the air', () => {
  let runs = 0, air = 0, steps = 0;
  for (const lv of LEVELS.slice(1)) for (const st of lv.stairs) for (const role of ['seeker', 'hider']) for (const up of [true, false]) for (const off of [-0.42, 0, 0.42]) for (const hz of [10, 20, 30, 60, 144, 240]) {
    const w = makeWorld(lv), [fx, fz] = fwd(st.dir * Math.PI / 2).map(Math.round), at = d => ({ x: st.x + fx * d - fz * off, z: st.z + fz * d + fx * off, y: st.y + (up ? 0 : STOREY_H) });
    w.doors.fill(true);
    const a = actor(role, at(up ? -0.6 : 5.2)), yaw = (st.dir + (up ? 0 : 2)) * Math.PI / 2;
    let t = 0, last = { x: a.x, y: a.y, z: a.z }, credit;
    const there = () => { const d = (a.x - st.x) * fx + (a.z - st.z) * fz; return up ? d > 5 && a.y > st.y + 2.9 : d < -0.4 && a.y < st.y + 0.1; };
    for (; t < 4 && !there(); t += 1 / hz) {
      stepActor(w, a, { mz: 1, yaw, sprint: true }, 1 / hz);
      steps++; air += !a.grounded;
      const c = checkMove(w, role, last, a, 1000 / hz, credit);
      assert.ok(c.ok, 'checkMove refuses a step on the stairs');
      credit = c.credit; last = { x: a.x, y: a.y, z: a.z };
    }
    runs++;
    assert.ok(t < 4, `stuck: seed ${lv.seed}, ${role}, ${up ? 'up' : 'down'}, ${off}, ${hz} Hz at ${[a.x, a.y, a.z]}`);
  }
  assert.ok(runs >= 360 && air / steps < 0.001, `${runs} runs, in the air ${(100 * air / steps).toFixed(2)} %`);
});

test('boards shut an opening for bodies, rays and checkMove, whatever is left of the door or window behind them', () => {
  for (const lv of LEVELS) for (const o of getOpenings(lv)) for (const state of ['whole', 'open', 'smashed']) {
    const w = makeWorld(lv), at = d => (o.axis === 'x' ? { x: o.x, y: o.y, z: o.z + d } : { x: o.x + d, y: o.y, z: o.z });
    if (o.door >= 0) w.doors[o.door] = state !== 'whole';
    if (state === 'smashed') smash(w, w.ruin.pieces[o.piece]);
    const free = d => !overlaps(w, at(d).x, o.y + 0.01, at(d).z, ROLE.seeker.radius, 1.98) && floorUnder(w, at(d).x, o.y + 0.05, at(d).z, 0.1) > o.y - 0.05;
    if (!free(-0.8) || !free(0.8)) continue;
    const eye = d => ({ ...at(d), y: o.y + 1.5 }), cross = role => {
      const a = actor(role, at(-0.8), o.axis === 'x' ? SOUTH : EAST);
      run(w, a, k => ({ mz: 1, yaw: a.yaw, jump: k % 40 < 5, sprint: true }), 2);
      return o.axis === 'x' ? a.z > o.z : a.x > o.x;
    };
    const passable = o.door >= 0 && state !== 'whole';                  // without its glass a window still has a sill
    if (passable) assert.ok(cross('seeker') && checkMove(w, 'seeker', at(-0.8), at(0.8), 100, 1.8).ok);
    for (const left of [2, 1]) {
      w.boards[o.index] = left;
      assert.ok(!cross('seeker') && !cross('hider'), `${o.kind} ${state}, seed ${lv.seed}`);
      assert.ok(!lineOfSight(w, eye(-1), eye(1)) && raycast(w, at(-1).x, o.y + 0.4, at(-1).z, ...(o.axis === 'x' ? [0, 0, 1] : [1, 0, 0]), 2).solid.board === o.index);
      for (const role of ['hider', 'seeker']) assert.ok(!checkMove(w, role, at(-0.8), at(0.8), 100, 1.8).ok, 'too little time for a way round');
    }
    w.boards[o.index] = 0;
    if (passable) assert.ok(cross('hider') && lineOfSight(w, eye(-1), eye(1)));
  }
});

test('nobody gets trapped: a body anywhere at an opening is pushed out when the boards go up', () => {
  for (const o of getOpenings(level)) for (const role of ['hider', 'seeker']) for (let across = -0.5; across <= 0.5; across += 0.05) for (const along of [-0.3, 0, 0.2]) {
    const w = makeWorld(level);
    if (o.door >= 0) w.doors[o.door] = true; else smash(w, w.ruin.pieces[o.piece]);
    const [x, z] = o.axis === 'x' ? [o.x + along, o.z + across] : [o.x + across, o.z + along], R = ROLE[role];
    if (overlaps(w, x, 0, z, R.radius, R.height)) continue;
    const a = createActor(role, x, z);
    w.boards[o.index] = 2;
    run(w, a, () => ({}), 1);
    assert.equal(overlaps(w, a.x, a.y, a.z, R.radius - 0.001, R.height), null);
    assert.ok(Math.hypot(a.x - x, a.z - z) < 0.75, 'only just');
    const side = o.axis === 'x' ? Math.sign(z - o.z) === Math.sign(a.z - o.z) : Math.sign(x - o.x) === Math.sign(a.x - o.x);
    assert.ok(Math.abs(across) < 0.02 || side, 'to the side he stood on');
  }
});

test('fuzz: nobody leaves the map, reaches the top roof, tunnels or overlaps geometry', () => {
  for (const [li, lv] of LEVELS.entries()) for (let seed = 0; seed < 16; seed++) {
    const r = rng(seed * 77 + li), w = makeWorld(lv), role = seed % 4 ? 'hider' : 'seeker';
    const start = seed % 3 ? randomReachable(lv, r) : [...lv.hiderSpawns, lv.seekerSpawn][seed % 11], a = actor(role, start), hz = [10, 25, 60, 144][seed % 4];
    let input = {}, credit, bad = 0;
    for (let i = 0; i < 40 * hz; i++) {
      if (r() < 3 / hz) input = { mx: r() * 2 - 1, mz: 1 - r() * 0.8, yaw: r() * 7, sprint: r() < 0.7, crouch: r() < 0.15, jump: r() < 0.6 };
      if (r() < 0.5 / hz) { const d = Math.floor(r() * w.doors.length); w.doors[d] = !w.doors[d]; }
      if (seed % 2 && r() < 4 / hz) smash(w, w.ruin.pieces[Math.floor(r() * w.ruin.pieces.length)], 1, r);       // the house comes down around them
      const from = { x: a.x, y: a.y, z: a.z };
      stepActor(w, a, { ...input, jump: input.jump && i % 7 < 3 }, 1 / hz);
      assert.ok([a.x, a.y, a.z, a.vx, a.vz].every(Number.isFinite));
      assert.ok(a.x > 0.7 && a.z > 0.7 && a.x < WORLD - 0.7 && a.z < WORLD - 0.7 && a.y >= 0 && a.y < (lv.storeys - 1) * STOREY_H + WALL_H, `escaped to ${a.x}, ${a.y}, ${a.z}`);
      assert.ok(Math.hypot(a.x - from.x, a.z - from.z) < Math.max(0.4, 9 / hz), 'jumped sideways');
      bad = overlaps(w, a.x, a.y, a.z, ROLE[role].radius - 0.03, a.height) ? bad + 1 / hz : 0;
      assert.ok(bad < 0.6, `stuck inside ${JSON.stringify(overlaps(w, a.x, a.y, a.z, ROLE[role].radius - 0.03, a.height))}`);
      const c = checkMove(w, role, from, a, 1000 / hz, credit, { doors: false });
      assert.ok(c.ok, `legit step rejected at ${JSON.stringify([from, { x: a.x, y: a.y, z: a.z }])}`);
      credit = c.credit;
    }
  }
});

test('rays: distances, doors, windows, map scale, and agreement with brute force', () => {
  const w = W();
  near(raycast(w, 20, 1, 33, 0, 0, -1, 50).dist, 33 - 25.5, 1e-6, 'south wall');
  assert.equal(raycast(w, 20, 1, 33, 0, 1, 0, 50), null);
  assert.equal(raycast(w, 13.5, 1, 17, 0, 0, -1, 3).solid.door, 0);
  assert.equal(raycast(w, 13.5, 1, 17, 0, 0, -1, 3, { doors: false }), null);
  w.doors[0] = true;
  assert.equal(raycast(w, 13.5, 1, 17, 0, 0, -1, 3), null);
  const win = level.windows[5];
  assert.ok(lineOfSight(w, { x: win.x, y: 1.5, z: win.z + 2 }, { x: win.x, y: 1.5, z: win.z - 2 }), 'windows are see-through');
  assert.ok(!lineOfSight(w, { x: win.x, y: 0.5, z: win.z + 2 }, { x: win.x, y: 0.5, z: win.z - 2 }), 'sills are not');
  w.boards[3] = w.boards[8] = 1; w.boards[15] = 2;
  const r = rng(9);
  for (let i = 0; i < 4000; i++) {
    const o = [r() * 44 - 2, r() * 3, r() * 44 - 2], v = [r() - 0.5, (r() - 0.5) * 0.4, r() - 0.5], max = r() * 40;
    if (i % 5 === 0) v[0] = 0;
    if (i % 7 === 0) v[1] = 0;
    const len = Math.hypot(...v), d = v.map(c => c / len);
    let best = Infinity;
    for (const s of w.hash.flat()) if (s.kind !== 'cap' && !(s.door >= 0 && w.doors[s.door]) && !(s.board >= 0 && !w.boards[s.board])) {
      let t0 = 0, t1 = Infinity;
      for (const [k, a, b] of [[0, s.x0, s.x1], [1, s.y0, s.y1], [2, s.z0, s.z1]]) {
        if (!d[k]) { if (o[k] < a || o[k] > b) t1 = -1; continue; }
        const p = (a - o[k]) / d[k], q = (b - o[k]) / d[k];
        t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
      }
      if (t0 <= t1) best = Math.min(best, t0);
    }
    const hit = raycast(w, ...o, ...d, max);
    if (best < max - 1e-6) near(hit?.dist ?? -1, best, 1e-6, `ray ${i}`); else assert.equal(hit, null);
  }
});

test('rays and steps are fast enough', () => {
  const w = W(), r = rng(3);
  let t = performance.now();
  for (let i = 0; i < 50000; i++) { const a = r() * 6.283; raycast(w, 1 + r() * 38, 1, 1 + r() * 38, Math.cos(a), 0, Math.sin(a), 25); }
  const ray = (performance.now() - t) / 50;
  const a = createActor('hider', 20, 33);
  t = performance.now();
  run(w, a, k => ({ mz: 1, yaw: k * 2, sprint: true }), 200, 1 / 60);
  const step = (performance.now() - t) / 12;
  assert.ok(ray < 40 && step < 200, `ray ${ray.toFixed(2)} us, 60 Hz step ${step.toFixed(2)} us`);
});

/** Plays a minute through a nasty network, all over the house, and returns how many updates the host rejected. `breakup`: the house falls apart. */
function overNetwork(lv, seed, role, { hz = 60, loss = 0.25, jitter = [30, 300], breakup = false } = {}) {
  const r = rng(seed), w = makeWorld(lv), hostW = makeWorld(lv), a = actor(role, randomReachable(lv, r)), queue = [], pending = [], guard = {};
  for (const x of [w, hostW]) x.doors.fill(true);
  let input = {}, path = null, tried = 0, sent = 0, host = { x: a.x, y: a.y, z: a.z }, last = 0, credit, rejected = 0, checked = 0, newest = -1;
  for (let i = 0; i < 60 * hz; i++) {
    const t = i * 1000 / hz;
    // half of the time to random places by stairs, drops and windows, else staggering about
    if (!path && r() < 2 / hz) { path = findPath(w, a, randomReachable(w, r), { windows: role === 'hider', drops: role === 'hider' ? true : 'tall' }); tried = 0; }
    if (path) {
      const n = path[0], d = Math.hypot(n.x - a.x, n.z - a.z);
      input = { mz: d > 0.15 ? 1 : 0, yaw: Math.atan2(a.x - n.x, a.z - n.z), sprint: true, jump: (n.vault || n.hop) && d < 1.3 };
      if (d < 0.3 && (!n.drop || a.y < n.y + 1)) { path.shift(); tried = 0; }
      if (!path.length || (tried += 1 / hz) > 6) path = null;
    } else if (r() < 1.5 / hz) input = { mx: r() - 0.5, mz: 1, yaw: r() * 7, sprint: r() < 0.8, crouch: r() < 0.1, jump: r() < 0.3 };
    stepActor(w, a, input, 1 / hz, { speed: role === 'seeker' ? FINAL_SPEEDUP : 1 });
    if (breakup && r() < 0.7 / hz) {
      for (const p of w.ruin.pieces) if (Math.hypot(p.x - a.x, p.z - a.z) < 3 && r() < 0.25) pending.push({ at: t + 60 + r() * 200, code: smash(hostW, p, 1, r, a) });
      path = null;
    }
    while (pending[0]?.at <= t) applyChange(w, w.ruin.hit(pending.shift().code));
    if (t >= sent) { sent += 66; if (r() > loss) queue.push({ at: t + jitter[0] + r() * (jitter[1] - jitter[0]), t, x: a.x, y: a.y, z: a.z }); }
    for (const m of queue.filter(q => q.at <= t).sort((p, q) => p.t - q.t)) {
      queue.splice(queue.indexOf(m), 1);
      if (m.t < newest) continue;                                      // latest state wins
      newest = m.t; checked++;
      const c = checkMove(hostW, role, host, m, t - last, credit, { guard, now: t });
      last = t; credit = c.credit;
      if (c.ok) host = m; else rejected++;
    }
  }
  assert.ok(checked > 300);
  return rejected;
}

test('checkMove accepts honest players behind jittery, lossy links, on every storey', () => {
  let bad = 0;
  for (const lv of LEVELS) for (let seed = 1; seed <= 8; seed++) bad += overNetwork(lv, seed, seed % 3 ? 'hider' : 'seeker', { loss: seed % 2 ? 0.25 : 0.5, breakup: seed > 5 });
  assert.equal(bad, 0);
});

test('checkMove: nobody goes through floors, up facades or up a flight at once, and a cheat cannot keep the host busy', () => {
  let floors = 0, flights = 0;
  for (const lv of LEVELS.slice(1)) {
    const w = makeWorld(lv), ok = (a, b, ms = 300, role = 'seeker') => checkMove(w, role, a, b, ms).ok, free = (x, y, z) => !overlaps(w, x, y + 0.01, z, 0.34, 1.98) && floorUnder(w, x, y + 0.05, z, 0.1) === y;
    for (const room of lv.rooms.filter(q => q.storey)) for (let x = room.x0 + 0.5; x < room.x1; x += 0.75) for (let z = room.z0 + 0.5; z < room.z1; z += 0.75) {
      const { y } = room, up = { x, y, z }, down = { x, y: y - STOREY_H, z };
      if (!free(x, y, z) || !free(x, y - STOREY_H, z) || lv.stairs.some(s => Math.hypot(s.x - x, s.z - z) < 7)) continue;
      floors++;
      assert.ok(!ok(up, down) && !ok(down, up) && !ok(up, { ...up, y: y - 0.2 }) && !ok({ ...down, y: y - 0.9 }, up) && !ok(up, { ...up, y: y + 1.25 }), `floor at ${[x, y, z]}`);
    }
    for (const st of lv.stairs) {
      const [fx, fz] = fwd(st.dir * Math.PI / 2).map(Math.round), p = (d, y) => ({ x: st.x + fx * d, z: st.z + fz * d, y: st.y + y });
      assert.ok(ok(p(-0.4, 0), p(4.9, 3), 900) && ok(p(4.9, 3), p(-0.4, 0), 900), 'a whole flight while updates were lost');
      assert.ok(!checkMove(w, 'seeker', p(-0.4, 0), p(4.9, 3), 66, 0).ok, 'a whole flight in one step');
      flights++;
    }
  }
  assert.ok(floors > 60 && flights >= 3, `${floors} places, ${flights} flights`);
  // Moves that need a search: from one side of a wall to the other in the time it takes to run around it.
  const w = W(), out = { x: 13.25, y: 0, z: 17 }, inside = { x: 13.25, y: 0, z: 14.5 }, guard = {};
  const search = now => { const was = guard.detourAt; const { ok } = checkMove(w, 'hider', out, inside, 3000, undefined, { guard, now }); return { ok, searched: guard.detourAt !== was }; };
  assert.deepEqual([0, 100, DETOUR_MS - 1, DETOUR_MS, DETOUR_MS + 50].map(t => search(t).searched), [true, false, false, true, false]);
});

test('checkMove rejects teleports, wall crossing, flying, garbage and speed hacks', () => {
  const w = W(), p = (x, z, y = 0) => ({ x, y, z });
  assert.ok(checkMove(w, 'hider', p(20, 33), p(20.3, 33), 66).ok);
  assert.ok(!checkMove(w, 'hider', p(20, 33), p(26, 33), 66).ok, 'teleport');
  assert.ok(!checkMove(w, 'hider', p(20, 26), p(20, 24.8), 66).ok, 'through the outer wall');
  assert.ok(!checkMove(w, 'hider', p(13.5, 16.3), p(13.5, 15.2), 300).ok, 'through a closed door');
  assert.ok(!checkMove(w, 'hider', p(20, 33), p(20, 33, 1.4), 66).ok, 'flying');
  assert.ok(!checkMove(w, 'hider', p(20, 33), p(NaN, 33), 66).ok);
  assert.ok(!checkMove(w, 'hider', p(1, 33), p(0.2, 33), 66).ok, 'into the fence');
  const win = level.windows[5], out = p(win.x, win.z + 0.9), inside = p(win.x, win.z - 0.9);
  assert.ok(checkMove(w, 'hider', out, inside, 400).ok, 'hiders vault windows');
  assert.ok(!checkMove(w, 'seeker', out, inside, 400).ok, 'the seeker does not');
  for (const [role, factor] of [['hider', 1.25], ['seeker', 1.25], ['hider', 2]]) {
    let host = p(3, 27), credit, gained = 0, rejected = 0;
    const v = ROLE[role].sprint * (role === 'seeker' ? FINAL_SPEEDUP : 1);
    for (let i = 1; i <= 150; i++) {                                  // 10 s straight back and forth along a free lane
      const s = v * factor * 0.066 * i, z = 26 - Math.abs((s % 40) - 20), to = p(3, z), c = checkMove(w, role, host, to, 66, credit);
      credit = c.credit;
      if (c.ok) { gained += Math.abs(to.z - host.z); host = to; } else rejected++;
    }
    assert.ok(rejected > 5 && gained < v * 10 * 1.08 + v * 0.8, `${role} x${factor}: ${rejected} rejected, ${gained.toFixed(1)} m`);
  }
  assert.ok(JUMP_REACH > SILL_H && JUMP_REACH < 1.1);
});

test('a floor beaten to pieces always lets him fall: nobody hangs on by the rim of his body on a beam', () => {
  let falls = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const level = generateLevel(seed), N = 80, r = rng(seed * 7 + 1), places = [];
    const world = makeWorld(level), { ruin } = world, inside = (x, z, k) => level.roomId[Math.floor(x * 2) + Math.floor(z * 2) * N + k * N * N] >= 0;
    for (let x = 2.25; x < 38; x += 0.5) for (let z = 2.25; z < 38; z += 0.5) if (level.walkable[Math.floor(x * 2) + Math.floor(z * 2) * N + N * N] && inside(x, z, 0)
      && ruin.floor[Math.floor(x * 4) + Math.floor(z * 4) * 160 + 25600] === 1) places.push([x, z]);
    for (let i = 0; i < 2; i++) {
      const [x, z] = places[Math.floor(r() * places.length)], sim = new Sim({ seed, getLevel: () => level });
      sim.addPlayer('h', { name: 'h' }); sim.addPlayer('s', { name: 's' });
      sim.startMatch();
      while (sim.phase !== PHASE.SEEKING) sim.step(100);
      const p = sim.players.find(q => q.role === 'seeker'), yaw = r() * 6.28, body = Object.assign(createActor('seeker', x, z, yaw), { y: 3 });
      let blows = 0;
      for (; blows < 40 && body.y > 2.6; blows++) {
        sim.place(p, body.x, body.y, body.z);
        sim.startSwing(p, yaw, -1.1);
        for (let k = 0; k < 22; k++) { sim.step(50); stepActor(sim.world, body, { mx: 0, mz: 0, yaw }, 0.05); }
      }
      assert.ok(body.y <= 2.6, `house ${seed}: still up at ${body.x.toFixed(2)}, ${body.z.toFixed(2)} after ${blows} blows`);
      falls++;
    }
  }
  assert.equal(falls, 24);
});

test('beams: whoever stands over one or walks along it stays up, whoever only touches it with his side does not', () => {
  const level = generateLevel(1), world = makeWorld(level), { ruin } = world, { pieces } = ruin;
  // a beam in x direction with nothing left beside it
  for (const b of pieces) if (b.kind === 'slab' && b.storey === 1) for (let x = b.box.x0 + 0.1; x < b.box.x1; x += 0.2) for (let z = b.box.z0 + 0.1; z < b.box.z1; z += 0.2) for (let i = 0; i < BLOWS.joist; i++) applyChange(world, ruin.hit(hitCode(b, x, 3, z, x, 4, z)));
  for (const b of pieces) if (b.kind === 'wall' || b.kind === 'prop' || b.kind === 'rail') setBoxes(world, b.id, []);
  const N = 80, at = (x, z) => pieces.beam[x + z * N + N * N], on = [];
  for (let z = 4; z < 76; z++) for (let x = 6; x < 70; x++) if ([0, 1, 2, 3, 4, 5].every(i => at(x + i, z) && !at(x + i, z - 1) && !at(x + i, z + 1) && !ruin.floor[2 * (x + i) + (2 * z + 3) * 160 + 25600])) on.push([(x + 1) / 2, z / 2 + 0.25]);
  assert.ok(on.length);
  for (const [x, z] of on.slice(0, 5)) for (const role of ['hider', 'seeker']) {
    const put = dz => Object.assign(createActor(role, x, z + dz, -Math.PI / 2), { y: 3 }), run = (a, sec, input = {}) => { for (let t = 0; t < sec; t += 1 / 60) stepActor(world, a, { mx: 0, mz: 0, yaw: -Math.PI / 2, ...input }, 1 / 60); return a.y; };
    assert.equal(run(put(0), 2), 3, 'over it');
    assert.equal(run(put(0.3), 0.3, { mz: 1 }), 3, 'walking along its edge');
    assert.ok(run(put(0.4), 2) < 2.5, 'only the side of the body on it');
  }
});
