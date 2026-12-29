// Fingers, mouse and keys without a browser: a canvas and a window that only pass events on. What a tap does is in tap-play.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';

/** Something with listeners. fire(type, event) calls them. */
const target = more => { const all = new Map(); return Object.assign({ addEventListener: (type, fn) => all.set(type, [...(all.get(type) ?? []), fn]), fire: (type, e) => { for (const fn of all.get(type) ?? []) fn(e); } }, more); };
const win = target(), doc = target({ pointerLockElement: null, querySelector: () => null });
Object.assign(globalThis, { addEventListener: win.addEventListener, document: doc, matchMedia: () => target({ matches: true }) });
const { Input } = await import('../public/js/input.js');

/** An Input on a phone of 800 x 400. down, move, up: (pointer id, x, y, ms). out: what it has told the game. */
function phone(settings = {}) {
  const canvas = target({ clientWidth: 800, clientHeight: 400, focus() {}, setPointerCapture() {} }), input = new Input(canvas, { sensitivity: 1, invert: false, lefty: false, ...settings }), out = [], open = new Set();
  input.enabled = true;
  for (const type of ['finger', 'tap']) input.on(type, f => out.push([type, f.id, f.half]));
  input.on('press', name => out.push(['press', name]));
  const event = (id, x, y, t, more) => ({ pointerId: id, clientX: x, clientY: y, timeStamp: t, pointerType: 'touch', button: 0, preventDefault() {}, target: {}, ...more });
  return { input, canvas, out,
    down: (id, x, y, t, more) => { const e = event(id, x, y, t, { isPrimary: !open.size, ...more }); open.add(id); canvas.fire('pointerdown', e); },
    move: (id, x, y, t, more) => win.fire('pointermove', event(id, x, y, t, more)),
    up: (id, x, y, t, more) => { open.delete(id); win.fire(more?.type ?? 'pointerup', event(id, x, y, t, { type: 'pointerup', ...more })); } };
}

test('one thumb walks, the other finger taps and looks; a tap turns nothing', () => {
  const { input, out, down, move, up } = phone();
  down(1, 100, 300, 0); move(1, 100, 240, 40);
  assert.ok(input.read(60).mz > 0.7, 'walks ahead');
  down(2, 600, 200, 100); move(2, 606, 204, 150); up(2, 606, 204, 200);
  assert.deepEqual([out.at(-1), input.yaw], [['tap', 2, 'look'], 0]);
  assert.ok(input.read(210).mz > 0.7, 'and goes on walking');
  down(3, 600, 200, 300); for (let k = 1; k <= 8; k++) move(3, 600 + k * 15, 200, 300 + k * 16);
  up(3, 720, 200, 440);
  assert.ok(input.yaw < -0.1, 'dragged: he looks around'); assert.equal(out.filter(q => q[0] === 'tap').length, 1);
  up(1, 100, 240, 500);
  assert.deepEqual([input.read(520).mz, input.stick], [0, null]);
});

test('where a thumb rests a tap counts as one of the stick, for either hand; straight ahead of him it does not', () => {
  for (const lefty of [false, true]) {
    const { input, out, down, up } = phone({ lefty }), x = share => (lefty ? 1 - share : share) * 800;
    for (const [share, half, walks] of [[0.15, 'stick', true], [0.41, 'look', true], [0.6, 'look', false]]) {
      down(1, x(share), 250, 0); assert.equal(!!input.stick, walks); up(1, x(share), 250, 80);
      assert.deepEqual(out.at(-1), ['tap', 1, half]);
    }
  }
});

test('a landing thumb does not walk; pushed a little he sneaks, all the way he runs; Tung Tung never sneaks', () => {
  const { input, down, move } = phone();
  down(1, 20, 380, 0);
  assert.deepEqual([input.read(10).mx, input.read(10).mz], [0, 0], 'also in the corner');
  move(1, 20, 358, 20); input.read(30);
  let s = input.read(260);
  assert.ok(s.crouch && Math.abs(Math.hypot(s.mx, s.mz) - 1) < 1e-6, 'sneaking is slow enough: a little is a whole push');
  move(1, 20, 250, 300); input.read(310); s = input.read(330);
  assert.deepEqual([s.crouch, s.sprint], [false, true]);
  input.role = 'seeker'; move(1, 20, 358, 400); input.read(410);
  assert.equal(input.read(700).crouch, false);
});

test('a finger that got lost, one that is cancelled and one from before a dialog do no harm', () => {
  const { input, out, down, move, up } = phone();
  down(1, 100, 300, 0); move(1, 100, 230, 20);
  down(7, 120, 310, 900, { isPrimary: true });               // finger 1 was lifted without a word
  assert.equal(input.taps.fingers.size, 1); assert.equal(input.stick.id, 7); assert.equal(input.read(910).mz, 0);
  up(7, 120, 310, 950, { type: 'pointercancel' });
  assert.equal(out.filter(q => q[0] === 'tap').length, 0, 'cancelled is not lifted');
  down(2, 600, 200, 1000); input.releaseAll(); up(2, 600, 200, 1050);
  assert.equal(out.filter(q => q[0] === 'tap').length, 0);
  assert.deepEqual([input.stick, input.taps.fingers.size, input.looks.size], [null, 0, 0]);
});

test('E and B are pressed, not held; the mouse shoots while it is locked, and points where it cannot be', () => {
  const { input, canvas, out, down, move, up } = phone(), key = (type, code) => win.fire(type, { code, preventDefault() {}, target: {} }), mouse = { pointerType: 'mouse', isPrimary: true };
  for (const code of ['KeyE', 'KeyB']) { key('keydown', code); key('keyup', code); }
  assert.deepEqual(out, [['press', 'interact'], ['press', 'board']]);
  assert.equal(input.touch, false);
  doc.pointerLockElement = canvas;
  down(1, 400, 200, 0, mouse);
  assert.deepEqual([out.at(-1), input.read().use, input.points], [['press', 'primary'], true, false]);
  up(1, 400, 200, 400, mouse); assert.equal(input.read().use, false);
  doc.pointerLockElement = null; input.lockRefused = true;
  down(1, 100, 200, 1000, mouse); up(1, 100, 200, 1080, mouse);
  assert.deepEqual([out.at(-1), input.points, input.stick], [['tap', 1, 'look'], true, null], 'a click anywhere is a tap');
  const taps = out.length, { yaw } = input;
  down(1, 400, 200, 2000, mouse); move(1, 440, 200, 2030, mouse); move(1, 480, 200, 2060, mouse); up(1, 480, 200, 2090, mouse);
  assert.ok(input.yaw < yaw && input.dragged); assert.equal(out.slice(taps).some(q => q[0] === 'tap'), false, 'dragging looks around');
});
