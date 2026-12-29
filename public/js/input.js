// Keyboard + mouse (pointer lock, falling back to drag-to-look), touch and gamepad, merged into one state. On touch screens
// one thumb walks with a stick that appears where it lands, every other finger looks around, also from on top of a button. What a finger
// that only taps means is decided in tap.js; ui/gestures.js says what a tap is.
import { clamp } from './shared/constants.js';
import { Sneaker, Stick, Taps, lookBy, looker } from './ui/gestures.js';

const MAX_PITCH = 1.25;
const KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump', KeyC: 'crouch' };
const PRESS = { KeyE: 'interact', KeyB: 'board', KeyQ: 'ability', KeyX: 'swap', Digit1: 'slot1', Digit2: 'slot2', KeyR: 'slam', KeyV: 'view', Tab: 'scores', BracketLeft: 'prev', BracketRight: 'next', Enter: 'skip' };
const STICK_SIDE = 0.45, STICK_SHOWN_MS = 160;                                // share of the width where the walking thumb lands; how long it rests there before the stick is drawn
const REST_SIDE = 0.35;                                                      // share of the width where a tap on nothing in particular is a thumb that rests: what is straight ahead of him lies right of that, because the camera looks over his shoulder
const LOOK = { slow: 0.0052, fast: 0.0135, from: 0.15, to: 1.5, up: 0.6 };   // radians per px, for a thumb that moves at `from` .. `to` px per ms
const PAD_PRESS = { 2: 'interact', 7: 'primary', 9: 'menu', 11: 'view', 12: 'board', 14: 'prev', 15: 'next', 8: 'skip' };
const PAD_ROLE = { seeker: { 3: 'ability', 4: 'slam' }, hider: { 3: 'swap', 5: 'ability' } };
const PAD_HOLD = [[0, 'jump'], [1, 'crouch'], [6, 'sprint'], [7, 'use'], [10, 'sprint']];
const WHEEL_REST_MS = 220;                                                   // one turn of the wheel, or one sweep over a touchpad, is one swap

export class Input {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.settings = settings;              // live object: { sensitivity, invert, lefty }
    this.role = 'hider';                   // what Y, LB and RB of a gamepad do depends on it
    this.enabled = false;                  // true only while a round is on screen and no dialog is open
    this.yaw = 0; this.pitch = 0;
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.lockRefused = false;              // pointer lock is not available here at all: drag to look instead
    this.everLocked = false;
    this.taps = new Taps();                // every finger on the picture, or the mouse where it cannot be locked
    this.stick = null;                     // see ui/gestures.js, while a thumb is down
    this.sneaker = new Sneaker();
    this.held = new Set();
    this.scripted = { mx: 0, mz: 0, held: new Set() };   // test hook: setMove() / hold()
    this.pad = { mx: 0, mz: 0, held: new Set(), buttons: [] };
    this.crouchToggle = false;
    this.handlers = new Map();
    this.looks = new Map();                // pointer id -> looker of every finger that turns the view
    this.grip = 1;                         // slows thumbs down while they are on a target, on glass and on a gamepad
    this.dragged = false;                  // has looked around by dragging
    this.bind();
  }

  on(type, fn) { (this.handlers.get(type) ?? this.handlers.set(type, new Set()).get(type)).add(fn); return () => this.handlers.get(type).delete(fn); }
  emit(type, ...args) { for (const fn of this.handlers.get(type) ?? []) fn(...args); }

  /** Fire a named action as if its key had been pressed: primary, interact, board, ability, slam, swap, slot1, slot2, jump, crouch, view, menu, scores, prev, next, skip. */
  press(name) {
    if (this.enabled && name === 'crouch') this.crouchToggle = !this.crouchToggle;
    if (name === 'jump') this.sneaker.clear();
    if (this.enabled || name === 'menu') this.emit('press', name);
  }
  /** A finger that landed on a button may go on to look around from there. */
  lookWith(e) { if (this.enabled) this.looks.set(e.pointerId, looker(e.clientX, e.clientY, e.timeStamp)); }
  /** Hold or release jump / sprint / crouch / use (test hook). */
  hold(name, down) { this.scripted.held[down ? 'add' : 'delete'](name); }
  setMove(mx, mz) { this.scripted.mx = mx; this.scripted.mz = mz; }
  look(dYaw, dPitch) { this.yaw += dYaw; this.pitch = clamp(this.pitch + dPitch, -MAX_PITCH, MAX_PITCH); }

  get locked() { return document.pointerLockElement === this.canvas; }
  /** True while a click on the picture is needed to look around. */
  get wantsClick() { return this.enabled && !this.touch && !this.locked && !this.lockRefused && !this.pad.active; }
  /** Call from a click. direct = the click was on the canvas itself: if that is refused, looking works by dragging from
      then on. A browser that has locked before only refuses for a moment (right after Esc), so the next click tries again. */
  lock(direct = false) {
    if (this.touch || this.locked || this.lockRefused) return;
    this.lockDirect = direct;
    if (!this.canvas.requestPointerLock) return this.refused();
    try { this.canvas.requestPointerLock()?.catch?.(() => this.refused()); } catch { this.refused(); }
  }
  refused() { if (this.lockDirect && !this.everLocked) this.lockRefused = true; }
  unlock() { if (this.locked) document.exitPointerLock?.(); }
  /** The player points at things themselves instead of turning a reticle to them. */
  get points() { return this.touch || (this.lockRefused && this.device === 'mouse'); }

  releaseAll() {
    this.held.clear(); this.scripted.held.clear(); this.crouchToggle = false; this.sneaker.clear();
    this.liftAll();
  }
  liftAll() { this.taps.clear(); this.looks.clear(); this.stick = null; this.showStick(false); }
  /** The stick is drawn once the thumb has moved, or rests there: not for every tap on that side. */
  showStick(sneaking, now = performance.now()) {
    const { stick: s } = this;
    if (s) { const f = this.taps.fingers.get(s.id); s.shown ||= s.push > 0 || !f || now - f.at > STICK_SHOWN_MS; }
    const shown = s?.shown ? s : null;
    if (!shown && !this.drawn) return;
    this.drawn = shown;
    this.emit('stick', shown, sneaking);
  }

  /** 'touch' | 'pad' | 'mouse': what the player aims with. */
  get device() { return this.touch ? 'touch' : this.pad.active && this.pad.used ? 'pad' : 'mouse'; }

  /** Merged state for one frame, in the shape physics.stepActor expects, plus whether the thing in the hand is held down (use). Call once per frame. */
  read(now = performance.now()) {
    const down = name => this.enabled && (this.held.has(name) || this.scripted.held.has(name) || this.pad.held.has(name));
    let mx = 0, mz = 0;
    const { stick } = this, sneaking = this.enabled && this.touch && this.role === 'hider' && this.sneaker.step(stick?.push ?? 0, now);
    if (this.enabled) {
      mx = (this.held.has('r') - this.held.has('l')) + this.scripted.mx + this.pad.mx;
      mz = (this.held.has('f') - this.held.has('b')) + this.scripted.mz + this.pad.mz;
      if (stick) { const k = sneaking && stick.push ? 1 / stick.push : 1; mx += stick.x * k; mz -= stick.y * k; }        // sneaking is slow enough: any push is a full one
    }
    this.showStick(sneaking, now);
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    return { mx, mz, yaw: this.yaw, pitch: this.pitch, jump: down('jump'), sprint: down('sprint') || !!(this.enabled && stick?.run), crouch: down('crouch') || (this.enabled && this.crouchToggle) || sneaking, use: down('use') };
  }

  setTouch(on) { if (this.touch !== on) { this.touch = on; this.emit('touchmode', on); } }

  turn(dx, dy, scale = 1) {
    const s = 0.0023 * this.settings.sensitivity * scale;
    this.look(-dx * s, -dy * s * (this.settings.invert ? -1 : 1));
  }

  bind() {
    const { canvas } = this, typing = e => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName ?? '');
    addEventListener('keydown', e => {
      if (typing(e)) return;
      if (e.code === 'Escape') { if (!this.locked && !document.querySelector('dialog[open]')) { e.preventDefault(); this.emit('press', 'menu'); } return; }     // unprevented, the same Esc would close the menu again
      if (!this.enabled || e.metaKey || e.altKey || e.ctrlKey) return;
      this.setTouch(false);
      if (KEYS[e.code] || PRESS[e.code]) e.preventDefault();
      if (e.repeat) return;
      if (KEYS[e.code]) {
        this.pad.used = false;
        if (KEYS[e.code] === 'crouch') { this.crouchDown = performance.now(); this.wasToggled = this.crouchToggle; this.crouchToggle = false; }
        this.held.add(KEYS[e.code]);
        if (e.code === 'Space' || e.code === 'KeyC') this.emit('press', KEYS[e.code]);
      }
      if (PRESS[e.code]) this.press(PRESS[e.code]);
    });
    addEventListener('keyup', e => {
      if (e.code === 'Tab') this.emit('release', 'scores');
      if (!KEYS[e.code]) return;
      this.held.delete(KEYS[e.code]);
      // a quick tap on C toggles crouch, holding it crouches for as long as it is held
      if (KEYS[e.code] === 'crouch' && performance.now() - this.crouchDown < 260) this.crouchToggle = !this.wasToggled;
    });
    addEventListener('blur', () => this.releaseAll());
    matchMedia('(orientation: portrait)').addEventListener('change', () => this.releaseAll());       // a turned phone has moved away from under the thumbs
    // on the window, because a button may be gone by the time its finger moves or is lifted
    addEventListener('pointermove', e => this.fingerMove(e));
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => this.fingerUp(e), { capture: true });
    // keeps iOS from zooming, showing its loupe or swiping back to the previous page; pointer events still arrive
    canvas.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', e => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { if (this.locked) this.everLocked = true; else { this.held.clear(); this.emit('unlocked'); } });
    document.addEventListener('pointerlockerror', () => this.refused());
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    canvas.addEventListener('pointerdown', e => {
      canvas.focus({ preventScroll: true });
      this.setTouch(e.pointerType === 'touch');
      if (!this.enabled) return;
      if (e.pointerType !== 'touch') {
        if (e.button !== 0) return;
        if (this.locked) { this.held.add('use'); return this.press('primary'); }
        if (!this.lockRefused) return this.lock(true);
      }
      this.fingerDown(e);
    });
    canvas.addEventListener('pointermove', e => {
      if (!this.enabled || !this.locked || e.pointerType === 'touch') return;
      this.pad.used = false;
      // some browsers report one huge delta right after locking
      if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) this.turn(e.movementX, e.movementY);
    });
    canvas.addEventListener('wheel', e => {
      if (e.cancelable) e.preventDefault();
      const rested = e.timeStamp - (this.wheelAt ?? -1e9) > WHEEL_REST_MS;
      this.wheelAt = e.timeStamp;
      if (rested && Math.abs(e.deltaY) > 1) this.press('swap');
    }, { passive: false });
  }

  // ---- fingers, and the mouse where it cannot be locked: a click is a tap, dragging looks around ---------------------------

  fingerDown(e) {
    if (e.isPrimary) this.liftAll();                                        // no other finger is down: whatever is left here was lifted without a word
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, x = e.clientX, y = e.clientY, touch = e.pointerType === 'touch', side = (this.settings.lefty ? w - x : x) / w, walks = touch && side < STICK_SIDE;
    const f = Object.assign(this.taps.down(e.pointerId, x, y, e.timeStamp, touch && side < REST_SIDE ? 'stick' : 'look'), { mouse: !touch });
    if (walks && !this.stick) this.stick = new Stick(e.pointerId, x, y, w, h); else this.looks.set(e.pointerId, looker(x, y, e.timeStamp));
    this.emit('finger', f);
  }
  fingerMove(e) {
    if (!this.enabled) return;
    const f = this.taps.fingers.get(e.pointerId), look = this.looks.get(e.pointerId);
    this.taps.move(e.pointerId, e.clientX, e.clientY);
    if (this.stick?.id === e.pointerId) this.stick.move(e.clientX, e.clientY);
    else if (look) this.moveLook(look, e, f);
  }
  fingerUp(e) {
    if (e.pointerType !== 'touch') this.held.delete('use');
    this.looks.delete(e.pointerId);
    if (this.stick?.id === e.pointerId) { this.stick = null; this.showStick(false); }
    if (e.type === 'pointercancel') return this.taps.cancel(e.pointerId);
    const f = this.taps.up(e.pointerId, e.timeStamp);
    if (f && this.enabled) this.emit('tap', f);
  }

  /** Slow movements aim, fast ones turn around. The mouse always turns at the same pace; a finger that stays on somebody (f.lock) does not turn the view itself. */
  moveLook(look, e, f) {
    const by = lookBy(look, e.clientX, e.clientY, e.timeStamp);
    if (!by || f?.lock) return;
    if (f?.mouse) { this.dragged ||= f.far > 60; return this.turn(by[0], by[1], 2); }
    const k = clamp((by[2] - LOOK.from) / (LOOK.to - LOOK.from), 0, 1), gain = (LOOK.slow + (LOOK.fast - LOOK.slow) * k) * this.settings.sensitivity * this.grip;
    this.look(-by[0] * gain, -by[1] * gain * LOOK.up * (this.settings.invert ? -1 : 1));
  }

  /** Gamepad: call once per frame. Hosting frames may forbid it, in which case it simply stays silent. */
  pollGamepad(dt) {
    let pad = null;
    try { pad = [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected && p.mapping === 'standard'); } catch { /* not allowed here */ }
    this.pad.active = !!pad;
    if (!pad) { this.pad.mx = this.pad.mz = 0; this.pad.held.clear(); return; }
    const dead = v => (Math.abs(v) < 0.18 ? 0 : v);
    if (pad.buttons.some(b => b.pressed) || pad.axes.some(v => Math.abs(v) > 0.4)) this.pad.used = true;
    this.pad.mx = dead(pad.axes[0]); this.pad.mz = -dead(pad.axes[1]);
    const turn = dt * this.settings.sensitivity * this.grip;
    if (this.enabled) this.look(-dead(pad.axes[2]) * 2.8 * turn, -dead(pad.axes[3]) * 1.9 * turn * (this.settings.invert ? -1 : 1));
    for (const [i, name] of PAD_HOLD) if (pad.buttons[i]?.pressed) this.pad.held.add(name); else if (i !== 10) this.pad.held.delete(name);
    pad.buttons.forEach((b, i) => { const name = PAD_PRESS[i] ?? PAD_ROLE[this.role]?.[i]; if (b.pressed && !this.pad.buttons[i] && name) this.press(name); this.pad.buttons[i] = b.pressed; });
  }
}
