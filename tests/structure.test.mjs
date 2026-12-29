// A house that sags and comes down: the same for everybody whatever the order of the blows, enough of it left to play in, and nobody cut off for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID as N, STOREY_H, STRUCT as S, rng, clamp } from '../public/js/shared/constants.js';
import { generateLevel } from '../public/js/shared/level.js';
import { Ruin, hitCode, slamCode, snapCode, CODES, WALL_ROWS, needOf } from '../public/js/shared/fracture.js';
import { getFrame, rubbleOf, STRAIN } from '../public/js/shared/structure.js';
import { makeWorld, applyChange, createActor, stepActor, floorUnder, overlaps } from '../public/js/shared/physics.js';
import { distanceField, fieldAt } from '../public/js/shared/nav.js';

const NN = N * N, houses = new Map(), house = seed => houses.get(seed) ?? houses.set(seed, generateLevel(seed)).get(seed);
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 101, 102, 103, 104, 105, 201, 202, 203, 204, 205];
/** Everything that has lost its support comes down, wave after wave. */
const chain = (r, tell = () => {}) => { let waves = 0; for (let due; (due = r.overdue()).length; waves++) for (const b of due) tell(r.snap(b)); return waves; };
/** Three places for three slams: the middle of the house, a room upstairs, the far end. */
const targets = level => {
  const g = level.rooms.filter(r => r.kind !== 'shed'), low = g.filter(r => r.storey === 0), up = g.filter(r => r.storey === 1), mx = low.reduce((a, r) => a + r.x / low.length, 0), mz = low.reduce((a, r) => a + r.z / low.length, 0);
  low.sort((a, b) => Math.hypot(a.x - mx, a.z - mz) - Math.hypot(b.x - mx, b.z - mz)); return [low[0], up[up.length >> 1], low.at(-1)];
};
const slam = (r, p) => r.slamTo(slamCode(r.pieces, p.x, p.z, p.storey), 9);

/** A log as a wild round leaves it. */
function wildLog(r, level, rnd, v) {
  const { pieces: P } = r, of = f => P.filter(f), wall = of(p => p.kind === 'wall'), slab = of(p => p.kind === 'slab'), things = of(p => p.kind !== 'wall' && p.kind !== 'slab'), log = new Map(), any = list => list[rnd() * list.length | 0];
  const put = (code, k) => log.set(code, Math.max(log.get(code) ?? 0, k));
  for (let i = 0; i < 20 + v * 20; i++) { const q = rnd(), p = any(q < 0.6 ? wall : q < 0.8 ? slab : things); put(p.code0 + (rnd() * p.codes | 0), q < 0.8 ? rnd() * 12 | 0 : 0); }
  for (let i = 0; i <= v; i++) { const q = any(level.rooms); put(slamCode(P, q.x + rnd() * 2 - 1, q.z + rnd() * 2 - 1, q.storey), rnd() * 37 | 0); }
  for (const b of r.frame.bays) if (rnd() < 0.3) put(snapCode(P, b.id), 0);
  return log;
}
const entries = log => [...log].map(([c, k]) => c + k * CODES);

for (const part of [0, 1, 2, 3]) test(`whatever the order, however many at once, counts and waves in steps, snaps before their cause: the same ruin, the same strain (${part + 1})`, () => {
  let orders = 0;
  for (let s = part * 4; s < part * 4 + 4; s++) {
    const level = house(s * 7 + 1), rnd = rng(s + 99);
    for (let v = 0; v < 3; v++) {
      const whole = new Ruin(level), log = wildLog(whole, level, rnd, v), want = whole.sync(entries(log)) && whole.checksum();
      for (let t = 0; t < 3; t++) {
        const r = new Ruin(level), left = [...log].map(([c, k]) => [c, k, -1]); let now = [];
        while (left.length) {
          now = now.slice();
          for (let j = 1 + (rnd() * 6 | 0); j > 0 && left.length; j--) {
            const i = rnd() * left.length | 0, e = left[i], to = Math.min(e[1], e[2] + 1 + (rnd() * (e[1] + 1) | 0)), at = now.findIndex(n => n % CODES === e[0]);
            if (at < 0) now.push(e[0] + to * CODES); else now[at] = e[0] + to * CODES;
            e[2] = to; if (to >= e[1]) left.splice(i, 1);
          }
          assert.ok(!r.sync(now).fresh);
        }
        orders++; assert.equal(r.checksum(), want, `house ${s * 7 + 1}, log ${v}, order ${t}`);
        assert.deepEqual(rubbleOf(r), rubbleOf(whole), 'the pieces lie alike');
      }
    }
  }
  assert.equal(orders, 36);
});

test('a slam that moves nothing but floor counts at once; codes of another map do nothing; a new round is a new house', () => {
  for (const seed of [1, 7]) {
    const level = house(seed), room = targets(level)[1], a = new Ruin(level), b = new Ruin(level), code = slamCode(a.pieces, room.x, room.z, room.storey);
    for (let k = 0; k <= 36; k++) a.slamTo(code, k / 4); b.sync([code + 36 * CODES]); assert.equal(a.checksum(), b.checksum());
    const at = b.checksum(), snaps = b.snapped.slice(); b.sync([...b.log, b.pieces.snapBase + b.frame.bays.length, b.pieces.snapBase + 39, CODES - 1]); assert.equal(b.checksum(), at); assert.deepEqual([...b.snapped], [...snaps]);
    chain(b); assert.ok(b.sync([]).fresh); assert.equal(b.checksum(), new Ruin(level).checksum());
  }
});

test('a slam shakes the bays over it, less the farther they are, and in steps as at once; a blast that reaches less than 2 m shakes nothing', () => {
  let shaken = 0;
  for (const seed of [1, 3, 5]) {
    const level = house(seed), room = targets(level)[0], code = r => slamCode(r.pieces, room.x, room.z, 0), a = new Ruin(level), b = new Ruin(level), c = new Ruin(level);
    for (let m = 0; m <= 9; m += 0.25) a.slamTo(code(a), m); b.slamTo(code(b), 9); assert.deepEqual([...a.shock], [...b.shock]); c.slamTo(code(c), 1.75); assert.ok(c.shock.every(v => !v));
    for (const q of b.frame.bays) { const d = Math.hypot(Math.max(q.box.x0 - room.x, 0, room.x - q.box.x1), Math.max(q.box.z0 - room.z, 0, room.z - q.box.z1)), s = b.shock[q.id]; if (q.storey !== 1) assert.equal(s, 0); else if (s) { shaken++; assert.ok(Math.abs(40 - 5 * d - s) <= 2, `${s} at ${d}`); } }
    b.sync([]); assert.ok(b.shock.every(v => !v), 'a new round');
  }
  assert.ok(shaken > 6);
});

test('whole houses stand still; one slam makes something sag, most make something fall, and there is always enough house left', () => {
  const sum = [1, 2, 3].map(() => ({ sags: 0, falls: 0, left: 0, worst: 1, waves: 0 }));
  for (const seed of SEEDS) {
    const level = house(seed), r = new Ruin(level), { bays } = r.frame, all = bays.filter(b => b.storey < level.storeys).reduce((a, b) => a + b.n, 0); let before = 0;
    assert.ok(bays.length >= 6 && bays.length <= 40 && bays.every(b => r.strain(b.id) === STRAIN.WHOLE && r.phase(b.id) === 0)); assert.equal(r.overdue().length, 0);
    targets(level).forEach((p, i) => {
      slam(r, p); const o = sum[i]; o.sags += bays.some(b => !r.snapped[b.id] && r.phase(b.id) >= 1); o.waves = Math.max(o.waves, chain(r));
      const now = r.snapped.filter(Boolean).length; o.falls += now > 0 && (i > 0 || now > before); before = now;
      const left = bays.filter(b => b.storey < level.storeys).reduce((a, b) => a + b.cells.filter(c => r.floorCell(c)).length, 0) / all; o.left += left; o.worst = Math.min(o.worst, left);
      for (const b of bays) if (b.hall) assert.ok(!r.snapped[b.id] && r.phase(b.id) <= 1, `seed ${seed}: the stair hall holds`);
    });
  }
  const pct = v => Math.round(100 * v / SEEDS.length);
  sum.forEach((o, i) => console.log(`slam ${i + 1}: sags in ${pct(o.sags)} %, something down in ${pct(o.falls)} %, upper floors left ${pct(o.left)} %, worst house ${Math.round(o.worst * 100)} %, up to ${o.waves} waves`));
  assert.equal(sum[0].sags, SEEDS.length); assert.ok(pct(sum[0].falls) >= 65 && pct(sum[0].falls) <= 95 && pct(sum[0].left) >= 75);
  assert.ok(pct(sum[1].falls) >= 95); assert.ok(pct(sum[2].left) >= 40);
});

test('any 13 blows on a floor bring the bay down, and it sags long before; 8 breaches in the walls alone never fell a room', () => {
  const rnd = rng(5); let sagged = [], bays = 0;
  for (const seed of SEEDS.slice(0, 8)) {
    const level = house(seed), like = new Ruin(level);
    for (const b of like.frame.bays.filter(b => !b.hall && b.storey < level.storeys)) {
      const r = new Ruin(level); let n = 0, first = 0; bays++;
      while (n < 20 && !r.overdue().includes(b.id)) {
        const c = b.cells[rnd() * b.n | 0], x = (c % N + 0.5) / 2, zz = (((c % NN) / N | 0) + 0.5) / 2, y = b.storey * STOREY_H, p = r.pieces.find(p => p.kind === 'slab' && p.storey === b.storey && p.box.x0 <= x && p.box.x1 >= x && p.box.z0 <= zz && p.box.z1 >= zz);
        if (r.isSpent(hitCode(p, x, y, zz, x, y + 1, zz))) continue; r.hit(hitCode(p, x, y, zz, x, y + 1, zz)); n++; if (!first && r.phase(b.id) >= 1) first = n;
      }
      assert.ok(n <= 13, `house ${seed}, bay ${b.id}: ${n} blows`); sagged.push(first);
    }
  }
  sagged.sort((a, b) => a - b); console.log(`${bays} bays, sag from blow ${sagged[0]} to ${sagged.at(-1)}, half of them by ${sagged[bays >> 1]}`); assert.ok(sagged[0] >= 3 && sagged.at(-1) <= 8);
  for (const seed of SEEDS.slice(0, 10)) {
    const level = house(seed), r = new Ruin(level), walls = r.pieces.filter(p => p.kind === 'wall' && p.storey === 0 && p.cols >= 6);
    for (let i = 0; i < 8; i++) { const p = walls[rnd() * walls.length | 0], u = 0.5 + rnd() * (p.cols / 6 - 1), a = p.axis === 'x'; for (let k = 0; k < needOf(p); k++) r.hit(hitCode(p, a ? p.box.x0 + u : p.x, 1.25, a ? p.z : p.box.z0 + u, p.x + 1, 1.2, p.z + 1)); }
    chain(r); for (const b of r.frame.bays) if (r.snapped[b.id]) assert.ok(b.n < 40, `house ${seed}: a room of ${b.n / 4} m2 fell`);
  }
});

test('nothing hangs in the air after three slams and all that follows', () => {
  for (const seed of SEEDS) {
    const level = house(seed), r = new Ruin(level), K = level.storeys;
    for (const p of targets(level)) {
      slam(r, p); chain(r);
      const col = c => { const id = r.pieces.at[c]; if (!(id >= 0) || r.pieces[id].kind !== 'wall') return 0; const w = r.pieces[id], q = w.cells.indexOf(c) * 3; let up = 0; for (let i = 0; i < 3; i++) up |= ~r.dead[id][q + i] & (1 << WALL_ROWS) - 1; return up; };
      const post = c => c >= 0 && r.frame.postAt[c] >= 0 && !r.postGone[r.frame.postAt[c]], TOP = 1 << WALL_ROWS - 1, seen = new Set(), todo = [], add = k => { if (!seen.has(k)) { seen.add(k); todo.push(k); } };
      for (let c = 0; c < NN; c++) if (post(c) || col(c) & 1) add(c);
      for (const [, to] of level.links) add(to + 1e6);
      while (todo.length) {
        const k = todo.pop(), slab = k >= 1e6, c = slab ? k - 1e6 : k, k0 = c / NN | 0;
        for (const d of [1, -1, N, -N]) { const m = c + d; if (m < 0 || (m / NN | 0) !== k0) continue; if (slab ? r.floorCell(m) : post(m) || col(m)) add(slab ? m + 1e6 : m); }
        if (slab) { if (c < NN * K && (post(c) || col(c) & 1)) add(c); if (post(c - NN) || col(c - NN) & TOP) add(c - NN); }
        else { if ((post(c) || col(c) & TOP) && r.floorCell(c + NN)) add(c + NN + 1e6); if (k0 && r.floorCell(c) && (post(c) || col(c) & 1)) add(c + 1e6); }
      }
      let air = 0; for (let c = NN; c < NN * (K + 1); c++) if (r.floorCell(c) && !seen.has(c + 1e6)) air++; for (let c = 0; c < NN * K; c++) if ((post(c) || col(c)) && !seen.has(c)) air++;
      assert.equal(air, 0, `house ${seed}: ${air} cells in the air`);
    }
  }
});

test('a bay that comes down takes everybody on it along, also who stands at its rim; furniture never stays on a bare beam, no rail sticks out over nothing', () => {
  let kids = 0, things = 0;
  for (const seed of SEEDS.slice(0, 12)) {
    const level = house(seed), w = makeWorld(level), r = w.ruin; applyChange(w, slam(r, targets(level)[0]));
    const on = []; for (const b of r.overdue()) for (const c of r.frame.bays[b].cells) { const k = c / NN | 0, x = (c % N + 0.5) / 2, z = ((c % NN / N | 0) + 0.5) / 2; if (r.floorCell(c) && !overlaps(w, x, k * STOREY_H + 0.02, z, 0.27, 1.2)) on.push(Object.assign(createActor('hider', x, z), { y: k * STOREY_H, from: k * STOREY_H })); }
    const wait = sec => { for (let t = 0; t < sec; t += 0.05) for (const a of on) stepActor(w, a, { mx: 0, mz: 0, yaw: 0, pitch: 0 }, 0.05); };
    wait(0.5); const up = on.filter(a => a.y > a.from - 0.2); for (let due; (due = r.overdue()).length;) applyChange(w, r.snap(due[0])); wait(4);
    for (const a of up) { kids++; assert.ok(a.y < a.from - 0.4, `house ${seed}: hangs on at ${a.x.toFixed(2)} ${a.y.toFixed(2)} ${a.z.toFixed(2)}`); }
    for (const p of targets(level).slice(1)) { applyChange(w, slam(r, p)); chain(r, c => applyChange(w, c)); }
    for (const p of r.pieces) if (p.kind === 'rail' && p.storey && !r.gone[p.id]) { let air = 0; for (let z = Math.floor(p.box.z0 * 4 + 1e-6); z < p.box.z1 * 4 - 1e-6; z++) for (let x = Math.floor(p.box.x0 * 4 + 1e-6); x < p.box.x1 * 4 - 1e-6; x++) if (!r.floor[x + z * 160 + p.storey * 25600]) air++; assert.ok(air <= 4, `house ${seed}: ${air / 4} m of a rail in the air`); }
    for (const p of r.pieces) if (p.kind === 'prop' && p.storey && !r.gone[p.id]) {
      const { x0, x1, z0, z1 } = p.box; let had = 0, left = 0; things++;
      for (let z = Math.floor(z0 * 4 + 1e-6) - 2; z < z1 * 4 + 2 - 1e-6; z++) for (let x = Math.floor(x0 * 4 + 1e-6) - 2; x < x1 * 4 + 2 - 1e-6; x++) { const i = x + z * 160 + p.storey * 25600; if (r.floor0[i] === 1) { had++; if (r.floor[i]) left++; } }
      assert.ok(!had || left * 3 > had, `house ${seed}: ${level.props[p.prop].type} at ${p.x} ${p.z} on storey ${p.storey} with ${left} of ${had}`);
    }
  }
  assert.ok(kids > 200 && things > 40, `${kids} kids, ${things} things`);
});

test('whoever is upstairs always gets down, and most of upstairs can still be reached on foot; rubble is a step, and never in the way of a door', () => {
  const walk = [0, 0, 0], up = [0, 0, 0]; let boxes = 0; const stuck = [];
  for (const seed of SEEDS.slice(0, 12)) {
    const level = house(seed), world = makeWorld(level), change = c => applyChange(world, c);
    targets(level).forEach((p, i) => {
      change(slam(world.ruin, p)); chain(world.ruin, change);
      const home = level.seekerSpawn, foot = distanceField(world, { x: home.x, y: 0, z: home.z }, { drops: 'tall' });
      for (const b of world.ruin.frame.bays) if (b.storey < level.storeys) for (let j = 0; j < b.n; j += 5) {
        const c = b.cells[j], q = { x: (c % N + 0.5) / 2, y: b.storey * STOREY_H, z: (((c % NN) / N | 0) + 0.5) / 2 }; if (!world.ruin.floorCell(c) || overlaps(world, q.x, q.y + 0.01, q.z, 0.33, 2)) continue;
        const near = f => [0, 0.25, -0.25].some(a => [0, 0.25, -0.25].some(b => isFinite(fieldAt(f, { x: q.x + a, y: q.y, z: q.z + b })))); up[i]++; if (near(foot)) { walk[i]++; continue; }
        const away = distanceField(world, q, { windows: true, drops: true, limit: 60 }); let ground = false; for (let g = 0; g < away.length / level.storeys && !ground; g++) ground = isFinite(away[g]);
        if (!ground) stuck.push([seed, i + 1, q.x, q.y, q.z]);            // a hole of one cell in the doorway, too narrow to fall through: a hop, which the bots do not know
      }
      for (const { box } of world.rubble.map(box => ({ box }))) {
        boxes++; assert.ok(box.y1 - box.y0 <= 0.25 && box.y1 % STOREY_H <= 0.25);
        for (const d of level.doors) if (Math.abs(d.y - box.y0) < 1) assert.ok(Math.hypot(d.x - clamp(d.x, box.x0, box.x1), d.z - clamp(d.z, box.z0, box.z1)) > 0.85, 'a door behind rubble');
        assert.ok(floorUnder(world, (box.x0 + box.x1) / 2, box.y0 + 0.02, (box.z0 + box.z1) / 2, 0.05, s => s.kind !== 'rubble') >= box.y0 - 0.05, 'rubble in the air');
      }
    });
  }
  assert.ok(stuck.length <= 0.005 * (up[0] + up[1] + up[2]), JSON.stringify(stuck));
  const share = i => 100 * walk[i] / up[i]; console.log(`on foot from the gate to what is left upstairs: ${[0, 1, 2].map(i => share(i).toFixed(1)).join(' / ')} % after 1 / 2 / 3 slams; ${boxes} pieces of rubble looked at`);
  assert.ok(share(0) >= 85 && share(1) >= 75 && share(2) >= 65, 'cut off'); assert.ok(boxes > 100);
});

test('small enough for a phone: a blow, a wave and a snap each settle in a few milliseconds', () => {
  const times = { hit: [], step: [], snap: [] }, rnd = rng(3), time = (k, f) => { const t = performance.now(); f(); times[k].push(performance.now() - t); };
  for (let pass = 0; pass < 2; pass++) for (const seed of [1, 4, 9, 101, 203]) {
    if (pass === 1 && seed === 1) for (const k in times) times[k] = [];
    const level = house(seed), r = new Ruin(level), walls = r.pieces.filter(p => p.kind === 'wall'); getFrame(level);
    for (let i = 0; i < 40; i++) { const p = walls[rnd() * walls.length | 0]; time('hit', () => r.hit(p.code0 + (rnd() * p.codes | 0))); }
    for (const p of targets(level)) { const code = slamCode(r.pieces, p.x, p.z, p.storey); for (let k = 0; k <= 36; k += 2) time('step', () => r.slamTo(code, k / 4)); for (let due; (due = r.overdue()).length;) for (const b of due) time('snap', () => r.snap(b)); }
  }
  const q = (k, f) => times[k].sort((a, b) => a - b)[Math.floor(times[k].length * f)] ?? 0; console.log(Object.keys(times).map(k => `${k} ${q(k, 0.5).toFixed(1)} / ${q(k, 0.95).toFixed(1)} / ${times[k].at(-1).toFixed(1)}`).join(', ') + ' ms (middle, 95 %, worst)');
  for (const k in times) assert.ok(q(k, 0.5) < 5, `${k} ${q(k, 0.5)} ms`);
});
