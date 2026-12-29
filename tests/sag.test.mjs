// The house that gives way, as it is drawn, heard and told, without a browser. The rules themselves are tested in structure.test.mjs.
import test from 'node:test'; import assert from 'node:assert/strict';
import { generateLevel } from '../public/js/shared/level.js';
import * as THREE from '../public/vendor/three.module.min.js';
import { buildWorld } from '../public/js/render/world.js';
import { Ruin, slamCode, hitCode, needOf, CODES } from '../public/js/shared/fracture.js';
import { STOREY_H, PHASE } from '../public/js/shared/constants.js';
import { createSag, cutMesh } from '../public/js/render/sag.js';
import { Geo } from '../public/js/render/world-geo.js';
import { buildPiece } from '../public/js/render/wound.js';
import { Tremor } from '../public/js/tremor.js';
import { SHAKY } from '../public/js/ui/copy.js';
import { paints } from './wreck/looks.js';

const level = generateLevel(3), SLAM = [22.3, 16.3], slam = ruin => ruin.slamTo(slamCode(ruin.pieces, ...SLAM, 0), 9);
const middle = ({ box: b }) => [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2], sunk = (sag, b) => 0 - sag.at(middle(b)[0], b.storey * STOREY_H + 0.01, middle(b)[1]).y;
const run = (sag, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) sag.update(1 / 60); };

test('floors hang through where they are weak, more and more, and nowhere else; a new round is straight again', () => {
  const sag = createSag(level), ruin = new Ruin(level); sag.set(ruin, true); run(sag, 0.2);
  for (const b of sag.bays) assert.equal(sunk(sag, b), 0, `bay ${b.id} of a whole house`);
  const worse = []; sag.onWorse = list => worse.push(...list); slam(ruin); sag.set(ruin); run(sag, 1);
  const weak = sag.bays.filter(b => ruin.phase(b.id) === 3), sound = sag.bays.filter(b => ruin.phase(b.id) === 0 && ruin.strain(b.id) > 200); assert.ok(weak.length && worse.length >= weak.length);
  const early = weak.map(b => sunk(sag, b)); run(sag, 3); const late = weak.map(b => sunk(sag, b));
  weak.forEach((b, i) => { assert.ok(early[i] > 0.02, `bay ${b.id} sinks: ${early[i]}`); assert.ok(late[i] > early[i], 'and goes on'); assert.ok(late[i] < 0.6, `${late[i]}`); assert.ok(sag.progress(b.id) > 0.9); });
  for (const b of sound) assert.ok(sunk(sag, b) < 0.03, `bay ${b.id} is sound`);
  const fresh = new Ruin(level); sag.set(fresh, true); run(sag, 0.1); for (const b of sag.bays) assert.equal(sunk(sag, b), 0);
});

test('cutting keeps the area and leaves no triangle across a whole metre', () => {
  const v = new Float32Array([0.2, 0, 0.3, 0, 4.7, 0, 0.3, 0, 4.7, 0, 3.6, 0, 0.2, 0, 3.6, 0]), stride = 4; const wide = new Float32Array(4 * 14); for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) wide[i * 14 + k] = v[i * stride + k];
  const out = cutMesh(wide, [0, 1, 2, 0, 2, 3], 6, 14); let area = 0;
  for (let i = 0; i < out.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [out.v[out.index[i + k] * 14], out.v[out.index[i + k] * 14 + 2]]); area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    for (const k of [0, 1]) { const lo = Math.min(a[k], b[k], c[k]), hi = Math.max(a[k], b[k], c[k]); assert.ok(Math.floor(hi - 1e-4) <= Math.floor(lo + 1e-4), `${lo} to ${hi}`); }
  }
  assert.ok(Math.abs(area - 4.5 * 3.3) < 1e-3, `${area}`);
});

test('every blow on a wall changes its picture', () => {
  const ruin = new Ruin(level), looks = paints(level), p = ruin.pieces.find(q => q.kind === 'wall' && q.core === 'stud' && q.cols > 14 && !q.holes.length), at = middle(p), seen = new Set();
  const code = hitCode(p, at[0], p.box.y0 + 1.2, at[1], at[0] + 1, 1.5, at[1] + 1) % CODES;
  for (let n = 0; n < needOf(p); n++) {
    const before = seen.size; ruin.sync([code + CODES * n]); const g = [0, 1, 2].map(() => new Geo(1024, true)); buildPiece(p, ruin, g, { sides: looks.paintOf(p).sides, cell: c => looks.paintOf(p, c) }, 1);
    seen.add(g.map(q => { let h = q.n; for (let i = 0; i < q.n * 14; i++) h = (h * 31 + Math.round(q.v[i] * 1000)) | 0; return h; }).join()); if (n < needOf(p) - 2) assert.ok(seen.size > before, `blow ${n + 1}`);
  }
});

/** A game that only writes down what it is asked for. */
function stage(role) {
  const said = [], played = [], shaken = [], ruin = new Ruin(level), sag = createSag(level), view = { sag, fall: {}, onStrain: null }; sag.set(ruin, true);
  const game = { audio: { play: (name, o) => played.push({ name, at: o.at }) }, hud: { bannerRank: 0, banner(title, _, { rank = 0 } = {}) { if (rank < this.bannerRank) return; this.bannerRank = rank; said.push(title); }, bannerEnds() { this.bannerRank = 0; said.push(''); } }, rig: { shake: a => shaken.push(a) }, settings: {}, input: { yaw: 0 }, actor: { x: 0, y: 0, z: 0 }, focus: { x: 0, y: 0, z: 0 }, level, world: { ruin, doors: level.doors.map(() => true), boards: [] } };
  const t = new Tremor(game); t.watch(view); sag.onWorse = (l, f) => view.onStrain(l, f);
  const S = { phase: PHASE.SEEKING, phaseStart: 0 }, me = { role, spot: -1 }, go = (s, now = 0) => { for (let i = 0; i < s * 60; i++) { sag.update(1 / 60); t.update(1 / 60, { S, me, alive: true, focus: game.actor, t: now }); } };
  return { said, played, shaken, me, ruin, sag, view, game, t, go };
}

test('a house that gives way groans, cracks, says so once and shakes; a fall near by shakes more than one far away', () => {
  const s = stage('hider'); slam(s.ruin); const bay = s.sag.bays.find(b => s.ruin.phase(b.id) === 3), [x, z] = middle(bay); s.game.actor = s.game.focus = { x, y: (bay.storey - 1) * STOREY_H, z };
  s.sag.set(s.ruin); s.go(6); const names = s.played.map(p => p.name), n = q => names.filter(v => v === q).length;
  assert.ok(n('groan') >= 1 && n('joist') >= 2, names.join(' ')); assert.equal(s.said.filter(w => w === SHAKY.under[0]).length, 1, s.said.join(' ')); assert.ok(s.shaken.length && Math.max(...s.shaken) < 0.2);
  s.shaken.length = 0; s.view.fall.onFall(bay); const near = s.shaken[0]; assert.ok(near > 0.6 && s.t.falling); s.game.focus = { x: x + 15, y: 0, z }; s.shaken.length = 0; s.view.fall.onFall(bay); assert.ok(s.shaken[0] < near / 2);
  const heard = s.played.length; s.view.fall.onThud(x, 0, z); s.view.fall.onThud(x, 0, z); assert.equal(s.played.length, heard + 1, 'one thud at a time');
});

test('a new round is silent', () => {
  const s = stage('seeker'); slam(s.ruin); s.sag.set(s.ruin); s.go(0.3); s.sag.set(new Ruin(level), true); s.t.reset(); s.played.length = 0; s.shaken.length = 0; s.go(20); assert.deepEqual([s.played.length, s.shaken.length], [0, 0]);
});

test('Tung Tung is told three times at most what a wall costs, a kid under a tired ceiling once', () => {
  const s = stage('seeker'), wall = s.ruin.pieces.find(p => p.kind === 'wall' && p.core === 'brick'); for (let i = 0; i < 9; i++) { s.t.struck(wall.id); s.go(25); }
  const late = stage('seeker'), box = wall.box, code = hitCode(wall, wall.x, box.y0 + 1.2, wall.z, wall.x + 1, 1.5, wall.z + 1); for (let i = 0; i < 3; i++) late.ruin.hit(code); late.t.struck(wall.id); assert.equal(late.said.length, 0, 'not in the middle of the work');
  assert.equal(s.said.filter(w => w === SHAKY.wall(17)[0]).length, 3); assert.match(SHAKY.wall(needOf(wall))[1], /17/);
});

test('the warning waits for whoever lies on the ground, reaches kids in hiding places, stands until the floor has gone and ends when he is out', () => {
  const s = stage('hider'); slam(s.ruin); const bay = s.sag.bays.find(b => s.ruin.phase(b.id) === 3 && b.storey < level.storeys), [x, z] = middle(bay), said = w => s.said.filter(v => v === w).length;
  s.game.actor = s.game.focus = { x, y: bay.storey * STOREY_H, z }; s.me.stunUntil = 1000; s.sag.set(s.ruin); s.go(1, 0); assert.equal(said(SHAKY.on[0]), 0, 'lies'); assert.equal(said(SHAKY.tired[0]), 0);
  s.me.spot = 3; s.go(0.2, 2000); assert.equal(said(SHAKY.on[0]), 1, 'up, and in a wardrobe'); assert.ok(s.t.alarm); s.go(1, 2000); assert.equal(said(SHAKY.on[0]), 1); assert.equal(s.game.hud.bannerRank, 1, 'still there');
  s.game.hud.bannerRank = 0; s.go(0.1, 2000); assert.equal(said(SHAKY.on[0]), 2, 'again after a catch has hidden it');
  s.ruin.snap(bay.id); s.sag.set(s.ruin); s.go(0.5, 2000); assert.equal(s.said.at(-1), '', 'over'); assert.equal(s.game.hud.bannerRank, 0);
  assert.equal(s.t.alarm, false); s.t.fell(bay); s.game.actor.grounded = false; assert.ok(s.t.alarm, 'in the air nobody reads a tip'); s.game.actor.grounded = true; assert.equal(s.t.alarm, false);
});

test('what a beam carried does not hang on in the air when it has fallen', () => {
  const looks = paints(level), ruin = new Ruin(level); slam(ruin); for (let n = 0; n < 60 && ruin.overdue().length; n++) ruin.snap(ruin.overdue()[0]);
  const gone = new Set(ruin.fallen.filter(o => o.kind === 'beam').map(o => o.cx + o.cz * 80 + o.storey * 6400)); let walls = 0, under = 0; assert.ok(gone.size > 3);
  for (const p of ruin.pieces) {
    if (p.kind !== 'wall' || !ruin.ver[p.id]) continue; if (p.cells.some(i => gone.has(i + 6400))) walls++;
    for (const detail of [0, 1, 2]) { const g = new Geo(1024, true); buildPiece(p, ruin, [g, g, g], { sides: looks.paintOf(p).sides, cell: c => looks.paintOf(p, c) }, detail);
      const at = i => [0, 1, 2].map(k => g.v[g.idx[i] * 14 + k]);
      for (let i = 0; i < g.ni; i += 3) {                                          // a lying triangle right under the beam
        const t = [at(i), at(i + 1), at(i + 2)]; if (t.some(q => q[1] < p.box.y1 - 0.02) || Math.abs((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[1][2] - t[0][2]) * (t[2][0] - t[0][0])) < 0.02) continue;
        const along = (p.axis === 'x' ? (t[0][0] + t[1][0] + t[2][0]) / 3 - p.box.x0 : (t[0][2] + t[1][2] + t[2][2]) / 3 - p.box.z0) / 0.5, c = Math.max(0, Math.min(p.cells.length - 1, Math.floor(along))); assert.ok(!gone.has(p.cells[c] + 6400), `wall ${p.id}, cell ${c}, detail ${detail}`); under++;
      } }
  }
  assert.ok(walls && under, `${walls} walls lost their beam, ${under} pieces under beams that stand`);
});

test('cracks end where the plaster ends, on both qualities', () => {
  for (const quality of ['high', 'low']) {
    const w = buildWorld(THREE, level, quality), ruin = new Ruin(level), camera = new THREE.PerspectiveCamera(70, 1.6, 0.06, 140); camera.position.set(20, 1.6, 20); camera.updateMatrixWorld(); w.setRuin(ruin, ruin.sync([]));
    const run = n => { for (let i = 0; i < n; i++) w.update(1 / 30, 0, { camera }); }; w.setRuin(ruin, slam(ruin)); run(40); for (const b of ruin.overdue()) w.setRuin(ruin, ruin.snap(b)); run(150);
    const lies = (t, x, z) => { for (let i = 0; i < t.length; i += 6) { const s = [0, 2, 4].map(k => { const [ax, az, bx, bz] = [t[i + k], t[i + k + 1], t[i + (k + 2) % 6], t[i + (k + 3) % 6]]; return (bx - ax) * (z - az) - (bz - az) * (x - ax); }); if (s.every(v => v > -1e-4) || s.every(v => v < 1e-4)) return true; } return false; };
    let torn = 0, all = 0; w.fall.group.traverse(o => {
      const g = o.geometry; if (!g?.index || !o.visible || g.attributes.position.data?.stride !== 14 || o.isInstancedMesh || o.isLineSegments) return;           // the lines inside the cracks run between corners of the same triangles
      const v = g.attributes.position.data.array, idx = g.index.array;
      for (let i = 0; i < g.index.count; i += 3) {
        const p = [0, 1, 2].map(k => idx[i + k] * 14), y = v[p[0] + 1], k = Math.round(y / STOREY_H); if (k < 1 || p.some(q => Math.abs(v[q + 1] - y) > 1e-4 || v[q + 4] > -0.9) || Math.abs(y - (k * STOREY_H - 0.3)) > 0.02) continue;
        const x = (v[p[0]] + v[p[1]] + v[p[2]]) / 3, z = (v[p[0] + 2] + v[p[1] + 2] + v[p[2] + 2]) / 3, near = ruin.pieces.filter(q => q.kind === 'slab' && q.storey === k && x > q.box.x0 - 0.01 && x < q.box.x1 + 0.01 && z > q.box.z0 - 0.01 && z < q.box.z1 + 0.01); all++;
        assert.ok(near.length, `${quality}: a crack without a floor at ${x.toFixed(2)}, ${z.toFixed(2)}`); const skins = near.map(q => w.wreck.skin(q.id)); if (skins.every(Boolean)) { torn++; assert.ok(skins.some(t => [[0, 0], [0.005, 0], [-0.005, 0], [0, 0.005], [0, -0.005]].some(([u, v]) => lies(t.under, x + u, z + v))), `${quality}: a crack in the air at ${x.toFixed(3)}, ${z.toFixed(3)}`); }
      }
    });
    assert.ok(all > 50 && torn, `${quality}: ${all} pieces of crack, ${torn} on torn ceilings`); w.dispose();
  }
});

test('a wall or a door left over a fallen floor stands on a timber', () => {
  const looks = paints(level), ruin = new Ruin(level); slam(ruin); for (let n = 0; n < 60 && ruin.overdue().length; n++) ruin.snap(ruin.overdue()[0]);
  const gone = new Set(ruin.fallen.filter(o => o.kind === 'beam').map(o => o.cx + o.cz * 80 + o.storey * 6400)); let n = 0;
  for (const p of ruin.pieces) if (p.kind === 'wall' && p.storey) for (const [c, i] of p.cells.entries()) if (gone.has(i) && [0, 1, 2].every(k => !(ruin.dead[p.id][c * 3 + k] & 1))) {
    const g = new Geo(1024, true); buildPiece(p, ruin, [g, g, g], { sides: looks.paintOf(p).sides, cell: c => looks.paintOf(p, c) }, 1); const mid = (p.axis === 'x' ? p.box.x0 : p.box.z0) + (c + 0.5) * 0.5, low = p.box.y0 - 0.2; let under = false;
    for (let t = 0; t < g.ni && !under; t += 3) { const q = [0, 1, 2].map(k => g.idx[t + k] * 14), u = q.map(o => g.v[o + (p.axis === 'x' ? 0 : 2)]); under = q.every(o => g.v[o + 1] < low) && Math.min(...u) <= mid && Math.max(...u) >= mid; }
    assert.ok(under, `wall ${p.id}, cell ${c}`); n++;
  }
  assert.ok(n, 'there is such a wall');
});

test('who comes in the middle of a round and only watches has no body: the falling house goes on sounding and throws nothing', () => {
  const s = stage('hider'); s.game.actor = null; s.game.focus = { x: 20, y: 1, z: 20 };
  const go = n => { for (let i = 0; i < n * 60; i++) { s.sag.update(1 / 60); s.t.update(1 / 60, { S: s.S, me: undefined, alive: false, focus: s.game.focus, t: 0 }); } };
  go(0.2); slam(s.ruin); s.sag.set(s.ruin); go(3); assert.ok(s.played.length > 0); assert.equal(s.said.length, 0);
});
