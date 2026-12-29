// Tapping the thing itself: gestures, what lies under a finger, the signs, the rule book, and that the host agrees with all of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { CameraRig } from '../public/js/camera.js';
import { PHASE, SWING, angDiff } from '../public/js/shared/constants.js';
import { ARMS, ITEM, JOB, emptyBag, getBoxes } from '../public/js/shared/arms.js';
import { getBreakables, getOpenings } from '../public/js/shared/breakables.js';
import { castShot, muzzle, placeTrap, throwArc } from '../public/js/shared/ballistics.js';
import { getLevel } from '../public/js/shared/level.js';
import { floorUnder, lineOfSight, overlaps } from '../public/js/shared/physics.js';
import { Sim } from '../public/js/shared/sim.js';
import { PushOut, STICK, Sneaker, Stick, TAP, Taps, lookBy, looker } from '../public/js/ui/gestures.js';
import { NOTES, isSure, onLand, onTap, smacksOn, thingsFirst } from '../public/js/ui/intent.js';
import { lensView } from '../public/js/ui/lens.js';
import { SEEN, SIGN, pickAt, placeSigns, rayBox, rayFigure, recall } from '../public/js/ui/pick.js';
import { keepInView, nearKid, placeYaw, pointAt, shotTo, swingAtKid, swingTo, throwTo } from '../public/js/ui/tap-aim.js';
import { thingsWithin } from '../public/js/ui/target.js';

const SCREENS = [[640, 360], [390, 844]];
const near = (a, b, by, why) => assert.ok(Math.abs(a - b) <= by, `${why ?? ''} ${a} is not ${b}`);

// ---- gestures -------------------------------------------------------------------------------------

test('a tap: 12 px and 300 ms, without hurry on a thing; a drag never is one; the time is that of the events', () => {
  const play = (px, ms, sure) => { const t = new Taps(), f = t.down(1, 100, 100, 0, 'look'); f.sure = sure; t.move(1, 100 + px, 100); return !!t.up(1, ms); };
  assert.deepEqual([play(11, 280), play(13, 280), play(11, 320), play(11, 5000, true), play(13, 100, true)], [true, false, false, true, false]);
  const t = new Taps(); t.down(1, 0, 0, 0, 'look');
  assert.equal(t.move(1, 20, 0)?.id, 1, 'says once that it is a drag'); assert.equal(t.move(1, 0, 0), null); assert.equal(t.up(1, 50), null, 'back where it began is still a drag');
  t.down(2, 5, 5, 0, 'look'); t.cancel(2); assert.equal(t.up(2, 10), null);
  const a = t.down(3, 5, 5, 0, 'look'), b = t.down(4, 9, 9, 0, 'stick'); assert.deepEqual([t.up(4, 90), t.up(3, 90)], [b, a], 'two at once');
  a.done = true; t.fingers.set(3, a); assert.equal(t.up(3, 90), null, 'has done its work on landing');
});

test('a sign that is pressed goes off by itself after 300 ms, once', () => {
  const t = new Taps(), f = t.down(1, 50, 50, 1000, 'look'); Object.assign(f, { sure: true, quick: true });
  assert.deepEqual([t.held(1000 + TAP.restMs - 1), t.held(1000 + TAP.restMs), t.held(2000), t.up(1, 2100)], [[], [f], [], null]);
});

test('looking: the first 12 px turn nothing, then nothing is lost and nothing jumps', () => {
  const look = looker(100, 100, 0); let sum = 0, most = 0;
  assert.equal(lookBy(look, 112, 100, 10), null);
  for (let x = 113, t = 20; x <= 200; x += 3, t += 10) { const by = lookBy(look, x, 100, t); if (by) { sum += by[0]; most = Math.max(most, by[0]); } }
  near(sum, 99, 1, 'the whole way'); assert.ok(most <= 6.01, `${most} px at once`);
});

test('the stick: a thumb that lands does not walk, wherever; from everywhere it can be pushed all the way in every direction the screen has room for', () => {
  for (const [w, h] of [[844, 390], ...SCREENS]) for (let x = 6; x < w * 0.45; x += 16) for (let y = 6; y < h; y += 16) {
    const s = new Stick(1, x, y, w, h).move(x + 5, y + 5);
    assert.equal(s.push, 0);
    const { ring } = s; assert.ok(ring.x >= STICK.edge && ring.y >= STICK.edge && ring.y <= h - STICK.edge);
    for (const [dx, dy] of [[1, 0], [0, 1], [0, -1], [-1, 0], [0.7, -0.7]]) {
      const room = Math.min(dx < 0 ? x : 99, dy < 0 ? y : dy > 0 ? h - y : 99); if (room < 26) continue;
      const far = Math.min(50, room - 6) / Math.max(Math.abs(dx), Math.abs(dy)), q = new Stick(1, x, y, w, h).move(x + dx * far, y + dy * far);
      assert.ok(q.push > 0.94, `${x} ${y} to ${dx} ${dy}: ${q.push}`); near(Math.atan2(q.y, q.x), Math.atan2(dy, dx), 0.01);
    }
  }
  const s = new Stick(1, 200, 200, 844, 390).move(200, 140); assert.ok(s.run); assert.ok(s.move(200, 156).run, 'a little back he still runs'); assert.ok(!s.move(200, 162).run);
  s.move(200, 40); near(s.oy, 115, 1, 'follows a thumb that wanders off'); assert.ok(s.move(200, 170).y > 0.9, 'and turns back soon');
});

test('sneaking: a little for a moment, also after letting go; pushed on at once or far it is walking', () => {
  const s = new Sneaker(); s.step(0.4, 0);
  assert.deepEqual([s.step(0.4, 170), s.step(0.4, 180), s.step(0, 400), s.step(0.55, 500), s.step(0.7, 600), s.step(0, 700)], [false, true, true, true, false, false]);
  const run = new Sneaker(); let on = false; for (let i = 0; i <= 12; i++) on ||= run.step(i / 12, i * 16);
  assert.equal(on, false);
});

test('out of a hiding place by the stick: not with the push that brought him there', () => {
  const o = new PushOut(); let out = false;
  for (let t = 0; t < 2000; t += 50) out ||= o.step(1, t);
  assert.equal(out, false);
  o.step(0, 2000); assert.deepEqual([o.step(1, 2050), o.step(1, 2200), o.step(0.5, 2250), o.step(1, 2300), o.step(1, 2549), o.step(1, 2550), o.step(1, 3000)], [false, false, false, false, false, true, false]);
});

// ---- what is under a finger -----------------------------------------------------------------------

test('rays meet boxes and figures where they should', () => {
  const o = { x: 0, y: 1, z: 0 }, box = { x0: -1, x1: 1, y0: 0, y1: 2, z0: -5, z1: -4 };
  assert.equal(rayBox(box, o, [0, 0, -1]), 4); assert.equal(rayBox(box, o, [0, 0, 1]), Infinity); assert.equal(rayBox(box, { x: 0, y: 1, z: -4.5 }, [1, 0, 0]), 0);
  const f = { x: 0, y: 0, z: -3, r: 0.5, h: 1.2 };
  near(rayFigure(f, o, [0, 0, -1]), 2.5, 1e-9); assert.equal(rayFigure(f, { ...o, y: 1.5 }, [0, 0, -1]), Infinity); assert.equal(rayFigure(f, o, [0, 0, 1]), Infinity);
  const down = Math.SQRT1_2; near(rayFigure(f, { x: 0, y: 3, z: -1 }, [0, -down, -down]), 1.8 / down, 1e-9, 'on the head');
});

/** A flat picture: 100 px per metre at the wall z = -5, the lens at the origin; solid = metres to what blocks the view. */
function flat({ solid = () => 99, mine = () => Infinity, w = 800, h = 400 } = {}) {
  const eye = { x: 0, y: 0, z: 0 };
  return { w, h, eye, far: solid, mine, ray(px, py) { const d = [(px - w / 2) / 100, (h / 2 - py) / 100, -5], l = Math.hypot(...d); return d.map(k => k / l); }, project: (x, y, z) => (z > -0.05 ? null : { x: w / 2 + x / -z * 500, y: h / 2 - y / -z * 500 }) };
}
const thing = (id, x, more) => ({ kind: 'box', key: `box${id}`, id, hit: { x0: x - 0.5, x1: x + 0.5, y0: -0.5, y1: 0.5, z0: -5.5, z1: -5 }, sign: { x, y: 0, z: -5.2 }, ...more });

test('the order: sign, him, what lies there, what the finger is on, what is nearest', () => {
  const view = flat(), a = thing(1, 0), b = thing(2, 1.2), small = thing(3, 0.1, { small: true, hit: { x0: 0, x1: 0.2, y0: -0.1, y1: 0.1, z0: -5.2, z1: -5 } }), him = { x: 0, y: -1, z: -6, r: 0.45, h: 2.3 }, at = (x, y, o) => { const p = pickAt(view, x, y, { things: [a, b, small], ...o }); return p.thing?.id ?? (p.figure ? 'him' : p.by); };
  assert.equal(at(400, 200, { signs: [{ thing: b, x: 410, y: 210, r: 16 }], figures: [him] }), 2);
  assert.equal(at(400, 200, { figures: [him] }), 'him'); assert.equal(at(400, 200, { figures: [him], thingsFirst: true }), 3, 'with empty hands the furniture first');
  assert.equal(at(395, 200), 3, 'the small one is found nearby'); assert.equal(at(360, 200), 1); assert.equal(at(520, 200), 2); assert.equal(at(600, 200), 'open');
  assert.equal(at(456, 200), 1, 'between two: the nearer one'); assert.equal(at(466, 200), 2);
  assert.equal(pickAt(flat({ solid: () => 4 }), 400, 200, { things: [], figures: [him] }).by, 'open', 'behind a wall he is not there');
});

test('signs: where the thing can be seen, apart from each other, on the edge if it cannot be seen, clear of the thumb that walks', () => {
  const a = thing(1, 0), b = thing(2, 2), c = thing(3, -2), plank = { kind: 'plank', key: 'plank9', id: 9, hit: null, sign: { x: 0, y: 0, z: -5 }, spots: [{ x: 0, y: 0, z: -5 }, { x: 0.8, y: 0, z: -5 }] };
  const all = placeSigns(flat(), [a, plank, b, c], { most: 3 }); assert.deepEqual(placeSigns(flat(), [a, plank, b, c]), all.slice(0, 2));
  assert.deepEqual(all.map(s => [s.thing.id, s.size, s.edge]), [[1, 'best', 0], [9, 'plank', 0], [2, 'more', 0]]);
  all.forEach((p, i) => all.slice(i + 1).forEach(q => assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= p.r + q.r)));
  const half = placeSigns(flat({ solid: d => (d[0] <= 0 ? 3 : 99) }), [a])[0]; assert.ok(half.x > 400 && !half.edge, 'half behind a wall: on the other half');
  const left = placeSigns(flat({ solid: () => 3 }), [c])[0]; assert.deepEqual([left.x, left.y, left.edge], [SIGN.edge, 400 * SIGN.at, -1]);
  const walking = placeSigns(flat(), [c], { free: 1 })[0]; assert.deepEqual([walking.x, walking.edge], [320, -1], 'the left thumb is busy');
  assert.equal(placeSigns(flat(), [c])[0].edge, 0); assert.equal(placeSigns(flat({ solid: () => 3 }), [b], { free: -1 })[0].x, 480, 'left-handed');
  const held = placeSigns(flat(), [a], { was: half && [{ thing: a, at: 3 }] })[0]; assert.ok(held.at === 3 && held.x > 400, 'it does not jump back and forth');
  assert.ok(Math.abs(placeSigns(flat(), [a], { blocked: (x, y) => Math.hypot(x - 400, y - 200) < 20 })[0].x - 400) > 20, 'not under a button');
  assert.ok(Math.abs(placeSigns(flat({ mine: d => (Math.abs(d[0]) < 0.03 ? 1 : Infinity) }), [a])[0].x - 400) > 15, 'not on his own back');
});

test('a sign on the edge moves up or down when something lies there', () => {
  const c = thing(3, -2), solid = () => 3, [free] = placeSigns(flat({ solid }), [c]), [moved] = placeSigns(flat({ solid }), [c], { blocked: (x, y) => Math.abs(y - free.y) < 60 });
  assert.equal(moved.edge, -1); assert.ok(Math.abs(moved.y - free.y) >= 60 && moved.y > SIGN.best && moved.y < 400 - SIGN.best, `${free.y} -> ${moved.y}`);
});

test('a finger that was on its way when the picture changed: what hung there a moment ago counts, but not for long', () => {
  const a = thing(1, 0), b = thing(2, 3), view = flat(), hang = (t, x, y = 200) => ({ x, y, thing: t, r: 22 }), things = [a, b], now = 1000;
  const old = (ms, signs, v = view) => ({ t: now - ms, signs, eye: v.eye, far: v.far, ray: v.ray });
  const at = (x, y, signs, past, o = {}) => { const p = recall(pickAt(view, x, y, { signs, things, ...o }), x, y, { past, now, signs, things, ...o }); return p.thing?.id ?? p.by; };
  assert.equal(at(100, 350, [], [old(200, [hang(a, 105, 345)])]), 1, 'it has gone from there'); assert.equal(at(100, 350, [], [old(SEEN.ms + 50, [hang(a, 105, 345)])]), 'open', 'too long ago');
  assert.equal(at(100, 350, [], [old(200, [hang(thing(9, 0), 105, 345)])]), 'open', 'he cannot do that any more');
  assert.equal(at(100, 350, [hang(b, 100, 350)], [old(200, [hang(a, 100, 350)]), old(20, [hang(b, 100, 350)])]), 1, 'another one has only just jumped there');
  assert.equal(at(100, 350, [hang(b, 100, 350)], [old(280, [hang(a, 100, 350)]), old(200, [hang(b, 100, 350)])]), 2, 'it has hung there long enough to be seen');
  assert.equal(at(400, 200, [], [old(200, [])]), 1); assert.equal(at(100, 350, [], []), 'open');
  const aside = { ...view, ray: (x, y) => view.ray(x + 300, y) }; assert.equal(at(100, 200, [], [old(150, [], aside)]), 1, 'he has turned: it was the furniture that the finger saw there');
  assert.equal(at(135, 350, [hang(a, 100, 350)], [], { near: true }), 1, 'beside a sign, on nothing else'); assert.equal(at(135, 350, [hang(a, 100, 350)], []), 'open'); assert.equal(at(145, 350, [hang(a, 100, 350)], [], { near: true }), 'open');
  assert.equal(at(456, 200, [], []), 1); assert.equal(at(456, 200, [], [], { exact: true }), 'open', 'with a trap in his hand the floor beside it is meant');
  const him = { by: 'figure', thing: null, figure: {} }; assert.equal(recall(him, 100, 350, { past: [old(200, [hang(a, 100, 350)])], now, things }), him, 'Tung Tung comes first');
});

// ---- the rule book -----------------------------------------------------------------------------------

const S0 = { on: true, watching: false, role: 'hider', hunt: true, stunned: false, spot: false, call: null, wave: null, hand: 'empty', foe: null, taunt: true, job: null, stick: 0, near: null };
const HIM = { x: 0, y: 0, z: 0 }, OPEN = { by: 'open', thing: null, figure: null }, FIGURE = { by: 'figure', thing: null, figure: HIM }, on = (t, by = 'thing') => ({ by, thing: t, figure: null });
const bed = { kind: 'box', id: 4, act: ['search', 4], hide: ['enter', 2] }, desk = { kind: 'box', id: 5, act: ['search', 5], hide: null }, door = { kind: 'door', id: 5, act: ['door', 5], hide: null }, out = { kind: 'out' };
const tap = (s, pick, half = 'look') => onTap({ ...S0, ...s }, pick, half), land = (s, pick) => onLand({ ...S0, ...s }, pick);

test('a kid: things, searching twice, him, the open', () => {
  assert.deepEqual(tap({}, on(bed)), { do: 'do', thing: bed }); assert.deepEqual(tap({}, on(bed), 'stick'), { do: 'do', thing: bed });
  assert.deepEqual(tap({ job: { kind: 'search', id: 4 } }, on(bed)), { do: 'hide', thing: bed }, 'the second tap hides, however soon'); assert.equal(tap({ job: { kind: 'search', id: 5 } }, on(desk)), null);
  assert.deepEqual(tap({ job: { kind: 'search', id: 5 } }, on(door)), { do: 'do', thing: door }, 'a door with the same number is something else');
  for (const hand of ['gun', 'flash']) { assert.equal(tap({ hand, hunt: false }, OPEN).text, NOTES.save); assert.equal(tap({ hand }, OPEN).text, NOTES.save, 'he is nowhere to be seen: nothing goes off by accident'); assert.equal(tap({ hand, foe: { dist: 6 } }, OPEN, 'stick'), null); }
  assert.deepEqual(tap({ hand: 'gun', foe: { dist: 6 } }, OPEN), { do: 'shoot', figure: null }); assert.deepEqual(tap({ hand: 'flash', foe: { dist: 6 } }, FIGURE), { do: 'throw', figure: HIM });
  assert.deepEqual(tap({ hand: 'place' }, OPEN), { do: 'place', figure: null }); assert.deepEqual(tap({ hand: 'place', hunt: false }, OPEN), { do: 'place', figure: null });
  assert.deepEqual([3, 8, 20].map(dist => tap({ foe: { dist } }, FIGURE)?.do ?? null), [null, 'taunt', 'note']); assert.equal(tap({ foe: { dist: 8 }, taunt: false }, FIGURE).text, NOTES.again);
  assert.deepEqual(tap({}, OPEN), { do: 'far' });
  const DRAWER = { ...OPEN, box: true }; for (const s of [{ hand: 'place' }, { hand: 'place', hunt: false }, { hand: 'gun', hunt: false }, { hand: 'gun' }]) assert.deepEqual(tap(s, DRAWER), { do: 'far' }, 'a drawer out of reach: he keeps what he has in his hand');
  assert.equal(tap({ hand: 'gun', foe: { dist: 6 } }, DRAWER).do, 'shoot', 'unless Tung Tung is there');
  assert.deepEqual([['gun', true], ['gun', false], ['empty', true], ['place', true]].map(([hand, hunt]) => thingsFirst({ ...S0, hand, hunt })), [false, true, true, true]);
});

test('on landing: the first shot at him and the bat at a kid close by, nothing else', () => {
  assert.deepEqual(land({ hand: 'gun', foe: { dist: 6 } }, FIGURE), { do: 'shoot', figure: HIM, hold: true });
  for (const s of [{ hand: 'gun', hunt: false }, { hand: 'flash' }, {}, { hand: 'gun', call: { open: true } }, { hand: 'gun', stunned: true }, { hand: 'gun', spot: true }]) assert.equal(land(s, FIGURE), null);
  assert.equal(land({ hand: 'gun' }, OPEN), null);
  for (const pick of [OPEN, FIGURE, on(door)]) assert.deepEqual(land({ role: 'seeker', near: HIM }, pick), { do: 'swing', at: 'kid' });
  assert.equal(land({ role: 'seeker' }, FIGURE), null); assert.equal(land({ role: 'seeker', near: HIM, hunt: false }, OPEN), null);
});

test('prompts take any tap; in a hiding place only the sign gets him out', () => {
  for (const pick of [OPEN, on(bed), on(out, 'sign')]) for (const half of ['stick', 'look']) {
    assert.deepEqual(tap({ call: { open: true }, spot: true }, pick, half), { do: 'answer' }); assert.deepEqual(tap({ call: { open: true }, stunned: true }, pick, half), { do: 'answer' });
    assert.deepEqual(tap({ wave: { open: false }, spot: true }, pick, half), { do: 'leap' }); assert.deepEqual(tap({ wave: { open: true } }, pick, half), { do: 'jump' });
  }
  assert.deepEqual([tap({ spot: true }, OPEN), tap({ spot: true }, on(bed)), tap({ spot: true, call: { open: false } }, OPEN)], [null, null, null]);
  assert.deepEqual(tap({ spot: true }, on(out, 'sign')), { do: 'leave' });
  assert.deepEqual([tap({ on: false }, on(bed)), tap({ on: false, watching: true }, OPEN), tap({ stunned: true }, on(bed))], [null, { do: 'next' }, null]);
});

test('Tung Tung: the kid close by whatever he taps, then what he taps; walls only in the look half', () => {
  const him = { role: 'seeker' };
  assert.equal(tap({ ...him, near: HIM }, OPEN, 'stick').at, 'kid'); assert.equal(tap(him, FIGURE).at, 'figure');
  assert.deepEqual(tap(him, OPEN), { do: 'swing', at: 'point', wall: true, on: true }); assert.deepEqual(tap({ ...him, stick: 1 }, OPEN), { do: 'swing', at: 'point', wall: true, on: false }, 'in a chase he does not begin with walls');
  assert.equal(tap(him, OPEN, 'stick').wall, false); assert.equal(tap({ ...him, hunt: false }, OPEN), null);
  const s = { ...S0, ...him }, go = { meets: true, n: 3 };
  assert.deepEqual([smacksOn(s, go), smacksOn({ ...s, stick: 0.4 }, go), smacksOn({ ...s, near: HIM }, go), smacksOn(s, { meets: false, n: 3 }), smacksOn(s, { meets: true, n: 26 })], [true, false, false, false, false]);
});

test('no hurry for signs, things, him and the flashbang; doors and the open must be tapped', () => {
  const sure = (s, p) => isSure({ ...S0, ...s }, p);
  assert.deepEqual([sure({}, on(door, 'sign')), sure({}, on(bed)), sure({}, FIGURE), sure({ hand: 'flash' }, OPEN)], [true, true, true, true]);
  assert.deepEqual([sure({}, on(door)), sure({}, OPEN), sure({ hand: 'gun' }, OPEN), sure({ hand: 'place' }, OPEN), sure({ hand: 'flash', hunt: false }, OPEN)], [false, false, false, false, false]);
});

// ---- in real houses, with the real camera and the real host ---------------------------------------------

function round(seed) {
  const sim = new Sim({ seed, getLevel });
  for (const id of ['a', 'b']) sim.addPlayer(id, { name: id, color: 0 });
  sim.settings.bots = 0; sim.act(sim.players[0], [0, 'start']);
  const kid = sim.players.find(p => p.role === 'hider'), him = sim.players.find(p => p.role === 'seeker');
  kid.found = 1;
  return { sim, kid, him };
}
const v = new THREE.Vector3();
function look(world, a, role, yaw, pitch, w, h) {
  const camera = new THREE.PerspectiveCamera(66, w / h, 0.05, 200), rig = new CameraRig(camera, { reducedMotion: true });
  if (h > w) camera.setViewOffset(w, h, 0, h * 0.09, w, h);
  let inside; for (let i = 0; i < 40; i++) inside = rig.follow(world, a, role, yaw, pitch, 1 / 30);
  return lensView({ camera, v, w, h, world, body: inside ? null : { ...a, r: role === 'hider' ? 0.27 : 0.32, h: role === 'hider' ? 1.3 : 2.1 } });
}
/** Places to stand in a house, in front of its furniture and its openings. */
function* places(sim, every = 1) {
  const at = [...getBoxes(sim.level).map(b => [b, Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + 0.55]), ...getOpenings(sim.level).map(o => [o, 1])]; let n = 0;
  for (const [o, d] of at) for (let k = 0; k < 4; k++) {
    if (n++ % every) continue;
    const yaw = k * Math.PI / 2, x = o.x + Math.sin(yaw) * d, z = o.z + Math.cos(yaw) * d;
    if (overlaps(sim.world, x, o.y + 0.02, z, 0.27, 1.2) || Math.abs(floorUnder(sim.world, x, o.y + 0.1, z, 0.2) - o.y) > 0.05) continue;
    yield { x, y: o.y, z, yaw };
  }
}

test('everything offered is accepted by the host, a second tap hides, and planks go where they are promised', () => {
  const seen = {};
  for (const seed of [3, 5]) {
    const { sim, kid } = round(seed);
    for (const a of places(sim, 2)) {
      sim.place(kid, a.x, a.y, a.z);
      for (const c of thingsWithin(sim.world, sim, kid, a.yaw, [], { me: kid, t: sim.t })) {
        const key = c.kind === 'box' && c.hide && c.act[0] === 'search' ? 'both' : `${c.kind} ${c.act[0]}`; seen[key] = (seen[key] ?? 0) + 1;
        const doorWas = sim.world.doors[c.id];
        sim.act(kid, [0, ...c.act]);
        if (c.act[0] === 'search') assert.deepEqual([kid.job, kid.jobId], [JOB.SEARCH, c.id], `${c.name} ${c.id}`);
        if (c.act[0] === 'board') assert.deepEqual([kid.job, kid.jobId], [JOB.BOARD, c.id], `${c.name} ${c.id}`);
        if (c.act[0] === 'enter') assert.equal(kid.spot, c.act[1]);
        if (c.kind === 'door') { assert.notEqual(sim.world.doors[c.id], doorWas); sim.t += 1000; sim.act(kid, [0, 'door', c.id]); sim.t += 1000; }
        sim.act(kid, [0, 'stop']);
        if (c.hide && kid.spot < 0) { sim.act(kid, [0, ...c.hide]); assert.equal(kid.spot, c.hide[1], `${c.name}: the second tap`); }
        kid.spot = -1; kid.noSpotUntil = 0; sim.boardT?.fill?.(-1e9); sim.place(kid, a.x, a.y, a.z);
      }
    }
  }
  assert.ok(seen['box search'] > 40 && seen.both > 10 && seen['door door'] > 20 && seen['plank board'] > 20, JSON.stringify(seen));
});

test('close by he hides first, may still search a drawer, nails up windows but no doors; with nothing found yet no planks; a full bag is offered a swap', () => {
  const { sim, kid } = round(3), count = o => { const n = {}; for (const a of places(sim, 3)) for (const c of thingsWithin(sim.world, sim, a, a.yaw, [], { me: { ...kid, ...o.me }, t: sim.t, panic: !!o.panic })) { const k = c.kind === 'box' ? c.act[0] + (c.hide ? ' or hide' : '') : c.kind + (c.kind === 'plank' ? ` ${c.name}` : ''); n[k] = (n[k] ?? 0) + 1; } return n; };
  const calm = count({}), panic = count({ panic: true }), fresh = count({ me: { found: 0 } });
  assert.ok(calm['search or hide'] > 5 && calm['plank door'] > 5 && calm['plank window'] > 5, JSON.stringify(calm));
  assert.deepEqual([panic['search or hide'], panic['plank door'], panic['plank window'], panic.search], [undefined, undefined, calm['plank window'], calm.search]);
  assert.ok(sim.phase === PHASE.HIDING && !fresh['plank door'] && !fresh['plank window']);
  for (const a of places(sim, 9)) { const [first, second] = thingsWithin(sim.world, sim, a, a.yaw, [], { me: kid, t: sim.t }); if (second && second.score - first.score < 0.15) assert.equal(thingsWithin(sim.world, sim, a, a.yaw, [], { me: kid, t: sim.t, keep: second.key })[0].key, second.key); }
  const a = [...places(sim)][0], S = { players: [], opened: [], things: [{ id: 7, item: ITEM.GLOCK, n: 5, mode: 0, x: a.x + 0.2, y: a.y, z: a.z }] }, bag = b => thingsWithin(sim.world, S, a, a.yaw, [], { me: { ...kid, bag: b } }).filter(c => c.kind === 'take');
  assert.equal(bag(emptyBag()).length, 0, 'walking over it is enough'); assert.equal(bag([[ITEM.GLOCK, ARMS[ITEM.GLOCK].max], [ITEM.CLOCK, 1]]).length, 0, 'no more of these fit');
  assert.deepEqual(bag([[ITEM.CLOCK, 1], [ITEM.BRICKS, 1]]).map(c => [c.act, c.label]), [[['take', 7], 'Take Glock']]);
});

test('a finger on a sign always means its thing, a finger on what one sees of a thing nearly always', () => {
  let signs = 0, taps = 0, right = 0, views = 0, best = 0, edge = 0;
  for (const seed of [3, 5, 8]) {
    const { sim, kid } = round(seed);
    for (const a of places(sim, 9)) for (const [w, h] of SCREENS) {
      const yaw = a.yaw + ((views * 7) % 5 - 2) * 0.15, view = look(sim.world, a, 'hider', yaw, -0.12, w, h), things = thingsWithin(sim.world, sim, a, yaw, [], { me: kid, t: sim.t });
      if (!things.length) continue;
      const list = placeSigns(view, things, { yaw }); views++; best += list[0].thing === things[0]; edge += list[0].edge !== 0;
      for (const s of list) { signs++; assert.equal(pickAt(view, s.x, s.y, { signs: list, things }).thing, s.thing); assert.ok(s.x >= s.r && s.x <= w - s.r && s.y >= s.r && s.y <= h - s.r); }
      for (let x = 20; x < w; x += 40) for (let y = 20; y < h; y += 40) {
        const dir = view.ray(x, y), far = view.far(dir), hits = things.filter(c => c.hit).map(c => ({ c, d: rayBox(c.hit, view.eye, dir) })).filter(q => q.d < far + 0.12).sort((p, q) => p.d - q.d);
        if (!hits.length || view.mine(dir) < hits[0].d || list.some(s => Math.hypot(s.x - x, s.y - y) <= 24)) continue;
        taps++; right += pickAt(view, x, y, { things }).thing === hits[0].c;
      }
    }
  }
  assert.ok(views > 60 && signs > 100 && best === views, `${views} views, ${signs} signs`);
  assert.ok(right >= taps * 0.97, `${right} of ${taps}`); assert.ok(edge < views * 0.4, `${edge} of ${views} at the edge`);
});

test('shots go to him or to the point under the finger, throws come down there, traps on that side', () => {
  let him = 0, hit = 0, open = 0, passed = 0, thrown = 0, down = 0, traps = 0, set = 0;
  for (const seed of [3, 5]) {
    const { sim } = round(seed), { world } = sim;
    for (const a of places(sim, 5)) for (let k = 0; k < 4; k++) for (const d of [2, 3, 4.5, 6]) {
      const way = a.yaw + k * Math.PI / 2 + 0.3, p = { x: a.x - Math.sin(way) * d, y: a.y, z: a.z - Math.cos(way) * d }, clear = y => lineOfSight(world, { ...a, y: a.y + 1 }, { ...p, y: p.y + y });
      if (overlaps(world, p.x, p.y + 0.02, p.z, 0.4, 2.2) || ![0.3, 1, 1.9].every(clear)) continue;
      thrown++; const t = throwTo(a, p), end = throwArc(world, muzzle(a), t.yaw, t.pitch); down += Math.hypot(end.x - p.x, end.z - p.z) < 0.6;
    }
    for (const a of places(sim, 7)) for (const [w, h] of SCREENS) {
      const view = look(world, a, 'hider', a.yaw, -0.12, w, h);
      for (const d of [3, 6, 10]) {
        const foe = { x: a.x - Math.sin(a.yaw + 0.1) * d, y: a.y, z: a.z - Math.cos(a.yaw + 0.1) * d, r: 0.45, h: 2.3 };
        if (overlaps(world, foe.x, foe.y + 0.02, foe.z, 0.32, 2) || !lineOfSight(world, { ...a, y: a.y + 1 }, { ...foe, y: foe.y + 1.5 })) continue;
        const p = view.project(foe.x, foe.y + 1.2, foe.z); if (!p || p.x < 0 || p.x > w || p.y > h) continue;
        const pick = pickAt(view, p.x + 9, p.y - 9, { figures: [foe], things: [] }); if (pick.by !== 'figure') continue;
        him++; const at = shotTo(world, view.eye, a, pick.dir, foe, true); if (at.onFoe) assert.ok(castShot(world, muzzle(a), at.yaw, at.pitch, foe, 30).foe); hit += at.onFoe;
      }
      for (const [fx, fy] of [[0.7, 0.4], [0.55, 0.6], [0.85, 0.7], [0.6, 0.85]]) {
        const dir = view.ray(w * fx, h * fy), p = pointAt(world, view.eye, a, dir), at = shotTo(world, view.eye, a, dir, null, false), far = Math.hypot(p.x - a.x, p.z - a.z);
        if (far > 0.8) { open++; if (at.blocked) passed++; else { const s = castShot(world, muzzle(a), at.yaw, at.pitch, null, Math.hypot(at.x - a.x, at.y - a.y - 0.95, at.z - a.z)); passed += Math.hypot(s.x - at.x, s.y - at.y, s.z - at.z) < 0.15; } }
        const yaw = placeYaw(a, p, a.yaw); traps++; set += placeTrap(world, { ...sim, things: [], phase: PHASE.SEEKING }, a, yaw, ITEM.BEARTRAP).ok;
        if (far > 1) near(angDiff(yaw, Math.atan2(a.x - p.x, a.z - p.z)), 0, 1e-9);
      }
    }
  }
  assert.ok(him > 30 && hit > him * 0.9, `${hit} of ${him} shots at him`); assert.ok(passed > open * 0.98, `${passed} of ${open} at a point`);
  assert.ok(thrown > 60 && down > thrown * 0.8, `${down} of ${thrown} throws`); assert.ok(set > traps * 0.95, `${set} of ${traps} traps`);
});

test('the bat: the nearest kid in sight whichever way he looks, and the host hits him; doors in the middle, walls only in reach', () => {
  const { sim, kid, him } = round(3), pieces = getBreakables(sim.level); let n = 0, caught = 0, doors = 0, smashed = 0, walls = 0, far = 0;
  for (const a of places(sim, 3)) {
    if (overlaps(sim.world, a.x, a.y + 0.02, a.z, 0.33, 2)) continue;
    for (const turn of [0, 1.6, 3.1]) {
      const q = { x: a.x - Math.sin(a.yaw + turn) * 1.4, y: a.y, z: a.z - Math.cos(a.yaw + turn) * 1.4 }, k = nearKid(a, [q, { ...q, x: q.x + 9 }], (p, r) => lineOfSight(sim.world, p, r));
      if (!k || overlaps(sim.world, q.x, q.y + 0.02, q.z, 0.27, 1.2)) continue;
      n++; sim.place(kid, q.x, q.y, q.z); sim.place(him, a.x, a.y, a.z); him.yaw = swingAtKid(a, k).yaw; caught += sim.batHits(him, { ...kid, spot: -1, h: 1.2 });
    }
    const view = look(sim.world, a, 'seeker', a.yaw, -0.05, 640, 360);
    for (let x = 30; x < 640; x += 60) for (let y = 30; y < 360; y += 60) {
      const dir = view.ray(x, y), s = swingTo(sim.world, pieces, view.eye, a, dir); if (!s) { far++; continue; }
      if (s.kind === 'door') { doors++; Object.assign(him, { x: a.x, y: a.y, z: a.z, yaw: s.yaw }); smashed += sim.targetInArc(him)?.piece.kind === 'door'; }
      if (s.kind === 'wall') { walls++; const p = pointAt(sim.world, view.eye, a, dir); assert.ok(Math.hypot(p.x - a.x, p.z - a.z) <= SWING.range + 1e-9); }
    }
  }
  assert.equal(nearKid({ x: 0, y: 0, z: 0 }, [{ x: 2, y: 0, z: 0 }, { x: 0, y: 3, z: 1 }], () => true)?.x, 2, 'not on another floor'); assert.equal(nearKid({ x: 0, y: 0, z: 0 }, [{ x: 2, y: 0, z: 0 }], () => false), null);
  assert.ok(n > 40 && caught > n * 0.95, `${caught} of ${n}`); assert.ok(doors > 20 && smashed > doors * 0.9 && walls > 20 && far > 100, `${smashed} of ${doors} doors, ${walls} walls, ${far} too far`);
});

test('a finger on him: the view follows gently and he stays near the middle', () => {
  const lens = { x: 0, y: 1.4, z: 0 }; let yaw = 0, pitch = 0, most = 0, worst = 0;
  for (let i = 0; i < 120; i++) { const k = i / 60, him = { x: Math.sin(k) * 5, y: 0, z: -Math.cos(k) * 5 }, by = keepInView({ yaw, pitch }, lens, him, 1 / 60); yaw += by.yaw; pitch += by.pitch; most = Math.max(most, Math.abs(by.yaw)); worst = Math.max(worst, Math.abs(angDiff(-k, yaw))); }
  assert.ok(worst < 0.3 && most < 0.05, `${worst} off, ${most} at once`);
  assert.equal(Math.abs(keepInView({ yaw: 0.05, pitch: 0 }, lens, { x: 0, y: 0, z: -5 }, 1 / 60).yaw), 0, 'in the middle it rests');
});
