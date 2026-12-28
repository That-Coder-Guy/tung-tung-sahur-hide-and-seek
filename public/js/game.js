// The playable client: turns snapshots into a 3D scene, predicts the local player, and feeds camera, HUD and audio.
import * as THREE from '../vendor/three.module.min.js';
import {
  PHASE, SWING, SPOT, DOOR, CALL, TAUNT, FINAL, SCORE, SLAM, BOARD, DAMAGE, INTERP_MS, CELL, GRID, PLAYER_COLORS, angDiff, clamp, fwd,
} from './shared/constants.js';
import { getBreakables, getOpenings } from './shared/breakables.js';
import { makeWorld, createActor, stepActor, lineOfSight, raycast, floorAt } from './shared/physics.js';
import { moveMods, nextSeed } from './shared/sim.js';
import { buildWorldAsync } from './render/world.js';
import { setupRenderer } from './render/lighting.js';
import { createSeeker } from './render/characters.js';
import { createHider } from './render/kids.js';
import { createFx } from './render/fx.js';
import { CameraRig } from './camera.js';
import { History } from './ui/history.js';
import { findStage, lineUp, beside, FRONT_ROW } from './ui/stage.js';
import { Governor, Pacer, guessQuality, pixelRatio } from './ui/quality.js';
import { Coach } from './ui/coach.js';
import { Boarding, boardProgress, boardsAhead, findOpening } from './ui/boarding.js';
import { assist } from './ui/aim.js';
import { buzz, watchBattery } from './ui/device.js';
import { SPOT_NAMES, TIPS } from './ui/copy.js';
import { prepareLevel } from './levels.js';

const STEP = 1 / 60, HUD_MS = 45;            // physics step; how often texts and buttons are brought up to date
const BUILD_STEPS = 430;                      // of buildWorldAsync, for the loading bar
const CORAL = '#ff3d9a', HONEY = '#ffe11a', TEAL = '#17dccb';
const PORTRAIT_WIDE = 1.6;                   // how much wider an upright phone sees the title and the lobby
const CAUGHT_SHOW_MS = 2600;                 // how long a caught kid stays visible, and how long their own camera lingers
const JUMP_CUE_MS = 650;                     // the jump prompt opens this long before the shock wave arrives (a jump clears it for 680 ms)
const WAVE_MS = SLAM.radius / SLAM.speed * 1000;
const MARKERS = { [PHASE.HIDING]: [3, 14], [PHASE.SEEKING]: [2, 8] };        // how many free hiding places are pointed out, how far away
const RESULTS_DELAY_MS = 1800;
const SLOWEST = 0.4;                         // seconds a frame may take before walking gets slower, too
const STAY_MS = 600;
const PING_SHOW_MS = 2600;
const PING_COLOR = { step: TEAL, land: TEAL, cough: HONEY, rustle: HONEY, hammer: HONEY, taunt: CORAL, decoy: CORAL, ping: CORAL };
/** Lets the browser paint; the timeout covers hidden tabs, where animation frames stop. */
const nextPaint = () => new Promise(done => { requestAnimationFrame(() => setTimeout(done, 0)); setTimeout(done, 400); });

export class Game {
  /** settings is the live preferences object, saveSettings() stores it; gpu names the graphics chip; onLoading(text | null, { progress: 0..1, failed }) shows or hides the loading screen; onMode(name) follows the phase. */
  constructor({ canvas, hud, audio, voice, input, settings, saveSettings, gpu, reducedMotion, onLoading, onMode, onMenu }) {
    Object.assign(this, { canvas, hud, audio, voice, input, settings, onLoading, onMode, onMenu });
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !input.touch, powerPreference: 'high-performance' });
    this.renderer.debug.checkShaderErrors = !input.touch;     // asking for errors makes the page wait for the graphics driver
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(66, 1, 0.06, 140);
    this.scene.add(this.camera);
    this.rig = new CameraRig(this.camera, { reducedMotion });
    this.history = new History();
    this.understudies = [];                  // a Sahur and a kid nobody sees: they keep the shaders and shapes of all others loaded
    this.newChar = false;                    // one was made in this frame
    this.chars = new Map();                  // player id -> { char, key, x, y, z, speed, stride, bodyYaw }
    this.session = null;
    this.level = this.world = this.view = this.fx = this.stage = null;
    this.busy = false;                       // a level is being built
    const guess = guessQuality({ touch: input.touch, gpu, memory: navigator.deviceMemory, cores: navigator.hardwareConcurrency });
    this.pixels = guess.pixels;
    this.autoLow = guess.low;                // what 'automatic' graphics currently means
    this.detail = 1;                         // of the scenery on high graphics, lowered before they are given up
    this.governor = new Governor(guess.step);
    this.pacer = new Pacer(input.touch);
    if (input.touch) { this.governor.restart(this.pacer.interval); watchBattery(low => { this.pacer.calm = low; }); }
    this.rebuild = false;                    // the scene no longer fits the quality setting
    this.lost = this.revived = false;        // the system took the graphics away; they are back, but empty
    this.coach = new Coach(settings.tips, saveSettings);
    this.boarding = new Boarding((...action) => this.session.action(...action));
    this.point = new THREE.Vector3();
    this.clock = 0;                          // ms of rendering time, drives idle animation
    this.resetPlay();
    audio.occluded = (a, b) => !!this.world && !lineOfSight(this.world, a, b);
    input.on('press', name => this.press(name));
    input.on('release', name => { if (name === 'scores') this.showScores = false; });
    canvas.addEventListener('webglcontextlost', () => this.loseGraphics());
    canvas.addEventListener('webglcontextrestored', () => { clearTimeout(this.lostTimer); this.lost = false; this.revived = true; });
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);           // unlike the resize event it also fires once a turned phone has settled
    this.lastFrame = performance.now();
    this.frame = this.frame.bind(this);
    requestAnimationFrame(this.frame);
  }

  resetPlay() {
    this.actor = this.prev = null;
    this.ep = -1; this.acc = 0; this.migratedAt = 0;
    this.phaseKey = ''; this.phase = PHASE.LOBBY;
    this.lastEvent = -1;
    this.swing = { at: 0, readyAt: 0 };
    this.slamAt = 0;                         // when this player pressed slam, until the host confirms it
    this.knocked = null;                     // how many kids this player's current slam has knocked down
    this.hasMoved = false;
    this.lingers = false;                    // the camera has found its place for the moment after being caught
    this.stunUntil = 0; this.charged = false;
    this.stayUntil = 0;                      // a second press of E right after a knock must not throw one out of the hiding place
    this.part = null; this.away = false;     // { seed, role } of this player in the running round; whether the round went on without them
    this.offset = { x: 0, y: 0, z: 0 };      // smooths host corrections out
    this.jumpQueued = false;
    this.boarding.reset();
    this.opening = null;                     // the door or window the planks would go on, see findOpening
    this.works = new Map();                  // player id -> { op, at, pry }: everybody who is nailing or prying right now
    this.doorGuess = new Map();              // door id -> { open, until }: doors react before the host confirms
    this.pings = [];
    this.watch = null;                       // id of the player a spectator follows
    this.tauntAt = new Map(); this.decoysSeen = new Set();
    this.callShown = null; this.lastTick = 0; this.finalShown = false;
    this.showScores = false;
    this.hudAt = 0; this.guides = []; this.waveFrom = null;            // see showHud and follow
    this.waveBuzz = 0;
  }

  // ---- session + level --------------------------------------------------------------------

  attach(session) {
    this.detach();
    this.session = session;
    this.offs = [session.on('snapshot', S => this.history.push(S)), session.on('migrate', () => { this.migratedAt = session.now(); })];
  }

  detach() {
    this.offs?.forEach(off => off());
    this.session = null;
    this.history.clear();
    this.clearChars();
    this.resetPlay();
    this.hud.reset();
    this.camera.clearViewOffset();
  }

  /** Builds level + scene for a seed. The page stays responsive between the heavy steps; from..1 is how far the progress bar has to go. */
  async loadLevel(seed, text = 'Building a new house', from = 0) {
    if (this.busy) return;
    this.busy = true;
    const step = async k => { this.onLoading(text, { progress: from + (1 - from) * k }); await nextPaint(); };
    try {
      await step(0);
      const level = await prepareLevel(seed);
      await step(0.3);
      this.clearChars();
      for (const char of this.understudies) { this.scene.remove(char.group); char.dispose(); }
      this.fx?.dispose();
      if (this.view) { this.scene.remove(this.view.group); this.view.dispose(); this.view = null; }
      this.revived = false;
      setupRenderer(THREE, this.renderer, this.scene, this.quality);
      const view = await buildWorldAsync(THREE, level, this.quality, n => this.onLoading(text, { progress: from + (1 - from) * (0.3 + 0.4 * Math.min(1, n / BUILD_STEPS)) }));
      this.scene.add(view.group);
      this.fx = createFx(THREE, this.scene, { lightGrid: view.lightGrid, quality: this.quality });
      view.detail = this.detail;
      await step(0.7);
      this.level = level;
      this.world = makeWorld(level);
      this.pieces = getBreakables(level);
      this.openings = getOpenings(level);
      this.doorOpening = new Map(this.openings.filter(o => o.door >= 0).map(o => [o.door, o.index]));
      this.spotPiece = new Map(this.pieces.filter(b => b.spot >= 0).map(b => [b.spot, b.id]));
      this.doorPiece = new Map(this.pieces.filter(b => b.door >= 0).map(b => [b.door, b.id]));
      this.damageKey = this.boardsKey = ''; this.damageFrom = null;
      this.stage = findStage(level, this.world);
      this.loadedSeed = seed;
      this.loadedQuality = this.quality;
      this.rebuild = false;
      this.view = view;
      await step(0.8);
      const extra = { lightGrid: view.lightGrid, quality: this.quality, name: '', color: PLAYER_COLORS[0] };
      this.understudies = [createSeeker(THREE, extra), createHider(THREE, extra)];
      for (const { group } of this.understudies) { group.visible = group.matrixWorldAutoUpdate = false; this.scene.add(group); }
      await step(0.85);
      await view.warmUpAsync(this.renderer, this.scene, this.camera);     // hidden things included
      await step(1);
    } finally {
      this.busy = false;
      this.pacer.retry();
      this.governor.settle();
      this.onLoading(null);
    }
  }

  /** Phones do this when memory runs short or another app needs it. The picture normally comes back by itself. */
  loseGraphics() {
    this.lost = true;
    this.onLoading('Getting the picture back');
    this.lostTimer = setTimeout(() => this.onLoading('Your device took the graphics away and did not give them back. Please reload the page.', { failed: true }), 12000);
  }

  get quality() { return this.settings.quality === 'auto' ? (this.autoLow ? 'low' : 'high') : this.settings.quality; }
  /** The player picked another graphics setting. */
  applyQuality() { this.detail = 1; if (this.view) this.view.detail = 1; this.rebuild = this.loadedQuality !== this.quality; this.resize(); }

  // ---- frame ------------------------------------------------------------------------------

  frame(now) {
    requestAnimationFrame(this.frame);
    this.pacer.resting = !this.actor || this.phase === PHASE.RESULTS;                   // menus, the lobby and the scores need no more than 30
    if (!this.pacer.due(now)) return;
    const raw = now - this.lastFrame, dt = clamp(raw / 1000, 0.001, 0.15);
    this.lastFrame = now;
    if (this.busy || this.lost) return;
    this.clock += dt * 1000;
    this.newChar = false;
    this.input.pollGamepad(dt);
    const S = this.session?.snapshot ?? null;
    const wantSeed = S ? S.seed : this.loadedSeed, refit = this.revived || (this.rebuild && this.loadedQuality !== this.quality);
    if (this.loadedSeed !== undefined && (wantSeed !== this.loadedSeed || refit)) {
      this.loadLevel(wantSeed, wantSeed !== this.loadedSeed ? undefined : this.revived ? 'Getting the picture back' : 'Adjusting the graphics')
        .catch(err => this.onLoading(`This house could not be built (${err.message}). Please reload the page.`, { failed: true }));
      return;
    }
    if (!this.view) return;
    if (S) this.trackPhase(S);
    if (S && S.phase !== PHASE.LOBBY) this.play(S, dt, clamp(raw / 1000, 0.001, SLOWEST)); else this.idle(S, dt);
    this.adapt(raw);                          // before drawing: resizing clears the canvas
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth || 1, h = this.canvas.clientHeight || innerHeight || 1, high = this.quality === 'high', { touch } = this.input;
    Object.assign(this, { w, h, notch: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0 });
    this.renderer.setPixelRatio(pixelRatio({ w, h, high, touch, dpr: devicePixelRatio || 1, step: this.governor.step, pixels: this.pixels }));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.aimView();
    this.camera.updateProjectionMatrix();
    this.hud.resize(w, h);
  }

  /** In portrait the thumbs cover the bottom of the picture, so everything is moved up a little. */
  aimView() { const { w, h, camera } = this; if (this.input.touch && h > w) camera.setViewOffset(w, h, 0, h * 0.09, w, h); else camera.clearViewOffset(); }

  /** Lowers the resolution while frames stay slow. When that is not enough, a phone draws fewer frames at full sharpness;
      after that automatic graphics thin out the scenery, and then go to low: with the next house, or right away if the game
      is hardly playable. */
  adapt(raw) {
    const gov = this.governor, { pacer } = this;
    if (raw > 400 || (pacer.touch && pacer.resting)) return;     // tab switch, level load, or slow on purpose
    if (pacer.touch && Math.abs(gov.interval - pacer.interval) > 3) { gov.restart(pacer.interval); this.resize(); }
    if (gov.frame(raw)) this.resize();
    if (!gov.exhausted) return;
    if (pacer.slower()) return;
    if (this.settings.quality !== 'auto') return;
    if (this.detail === 1 && (gov.avg <= 45 || pacer.touch)) {
      this.detail = this.view.detail = 0.5;
      gov.exhausted = false;
      return;
    }
    if (this.autoLow) return;
    this.autoLow = true;
    this.rebuild = gov.avg > 45;
    gov.exhausted = gov.frozen = false;
  }

  // ---- title + lobby ------------------------------------------------------------------------

  /** The title shows Sahur and the kid this player picked; in the lobby everybody who joined lines up in front of him. */
  idle(S, dt) {
    const { stage, camera } = this, t = this.clock, { w, h } = this;
    const cast = [{ id: 'stage', role: 'seeker', name: '', color: 0, ...stage.sahur, y: 0 }];
    const portrait = w < 720, small = portrait && h <= 700, mine = S?.players.find(p => p.id === this.session.selfId);
    if (S) [mine, ...S.players.filter(p => p !== mine)].filter(Boolean).forEach((p, i) => cast.push({ ...p, role: 'hider', y: 0, hop: i >= FRONT_ROW && !this.rig.still, ...lineUp(stage, i, S.players.length) }));
    else cast.push({ id: 'pick', role: 'hider', name: '', color: this.settings.color, y: 0, ...beside(stage, portrait, small) });
    this.pruneChars(new Set(cast.map(c => c.id)));
    for (const c of cast) {
      const known = this.chars.get(c.id)?.char, rec = this.char(c);
      if (!rec) continue;
      const fresh = rec.char !== known;
      if (c.role === 'hider') {                                       // a new one drops in, lands with a puff and does its trick
        if (fresh) rec.drop = 1;
        if (rec.drop > 0) {
          rec.drop = Math.max(0, rec.drop - dt * 2.6);
          c.y = rec.drop * rec.drop * 1.5; c.air = rec.drop > 0;
          if (!rec.drop) { this.fx.dust(c.x, 0, c.z, 2); rec.char.joke(); }
        } else if (c.hop) {                                           // the second row jumps to get into the picture too
          c.y = Math.max(0, Math.sin(t * 0.0075 + rec.phase)) * 0.5; c.air = c.y > 0;
        }
      }
      if (rec.char.nameTag) rec.char.nameTag.visible = false;         // the player list next to it has the names
      const knocking = c.role === 'seeker' ? (t % 11000) - 6000 : -1;      // now and then he knocks on his own chest
      rec.char.update(dt, this.pose({ ...c, pitch: 0, speed: 0 }, { t: t + rec.phase, call: knocking > 0 && knocking < 1900 ? knocking : -1 }));
    }
    const close = S && S.players.length < 6 ? 0.6 : 0, [fx, fz] = fwd(stage.view);
    this.rig.drift({ x: stage.camera.x + fx * close, y: stage.camera.y, z: stage.camera.z + fz * close }, { x: stage.sahur.x, y: S ? 1.02 : 1.2, z: stage.sahur.z }, t, dt);
    // the menus cover the left (or, on phones, the lower or the upper part), so the picture is shifted the other way
    if (!portrait) { const flat = h <= 520; camera.setViewOffset(w, h, -w * (S ? flat ? 0.17 : 0.1 : flat ? 0.31 : 0.2), 0, w, h); }
    else { const W = w / PORTRAIT_WIDE, H = h / PORTRAIT_WIDE; camera.setViewOffset(W, H, (W - w) / 2 - (small && !S ? w * 0.3 : 0), (H - h) / 2 + h * (S ? -0.13 : small ? 0.29 : 0.195) - (S || small ? 0 : this.notch), w, h); }      // and wider, for all of them
    this.view.update(dt, t, { doors: this.world.doors, camera, focus: stage.sahur });
    this.fx.update(dt, t, camera);
    this.hearAt({ x: camera.position.x, y: 1.5, z: camera.position.z });
    this.audio.update({ outdoors: 1, danger: 0, final: false, lobby: !!S });
    if (S) {
      const me = S.players.find(p => p.id === this.session.selfId);
      if (me) this.session.send({ ep: me.ep, x: me.x, y: me.y, z: me.z, yaw: me.yaw, pitch: 0, crouch: false, sprint: false, air: false, moving: false });
      this.lastEvent = Math.max(this.lastEvent, ...S.events.map(e => e.id));
    }
  }

  // ---- phases -------------------------------------------------------------------------------

  trackPhase(S) {
    const key = `${S.phase}:${S.round}:${S.seed}`;
    if (key === this.phaseKey) return;
    const first = this.phaseKey === '', { hud, audio } = this;
    this.phaseKey = key;
    this.phase = S.phase;
    const me = S.players.find(p => p.id === this.session.selfId), role = me?.role ?? 'none';
    if (S.phase === PHASE.LOBBY) { this.clearChars(); this.hud.reset(); this.fxReset(); this.actor = null; }
    if (S.phase === PHASE.HIDING) {
      hud.reset(); this.fxReset();
      this.aimView();
      Object.assign(this, { pings: [], watch: null, finalShown: false, callShown: null, spawnYaw: true, lastTick: 0, hudAt: 0 });
      if (role !== 'none') this.voice.say(role === 'seeker' ? 'count' : 'hide', me.color);
      this.doorGuess.clear(); this.tauntAt.clear();
      this.swing = { at: 0, readyAt: 0 };
      this.slamAt = this.stunUntil = this.stayUntil = 0; this.away = false; this.charged = false; this.knocked = null; this.hasMoved = false;
      if (role === 'hider') hud.roleCard(role, me.color); else if (role === 'none') hud.banner('A round is *running*', 'You are watching. You join in when the next one starts.', { ms: 4500 });
    }
    if (S.phase === PHASE.SEEKING && !first) {
      hud.hideCard();
      if (role === 'seeker') hud.banner('Go and *bonk* them', this.input.touch ? `${this.settings.lefty ? 'Right thumb walks, left' : 'Left thumb walks, right'} thumb looks.` : 'W A S D to move, Shift to run.');
      else if (role === 'hider') hud.banner('Tung Tung is *coming*', 'Stay quiet. Answer when he knocks.', { alarm: true });
      audio.play('tung', { gain: 0.9 }); audio.play('tung', { gain: 0.9, delay: 0.22 }); audio.play('tung', { gain: 1, delay: 0.44, pitch: 0.84 }); audio.play('bass', { gain: 0.7, delay: 0.46 }); this.voice.say('seek', 0, 700);
    }
    if (S.phase === PHASE.RESULTS) {
      this.resultsAt = this.clock;
      const won = role === 'seeker' ? S.results?.winner === 'seeker' : role === 'hider' ? S.results?.winner === 'hiders' && me.status === 'alive' : true;
      audio.play(won ? 'win' : 'lose', { gain: 0.8, delay: 0.5 });
      this.voice.say(S.results?.winner === 'seeker' ? 'seekerWins' : 'hidersWin', 0, 2300);
    }
    prepareLevel(S.phase === PHASE.LOBBY || S.phase === PHASE.HIDING ? S.seed : nextSeed(S.seed));       // the next house is ready long before it is needed
    this.onMode(S.phase);
  }

  fxReset() { for (const id of this.decoysSeen) this.fx.removeClock(id); this.decoysSeen.clear(); }

  // ---- one frame of a round -------------------------------------------------------------------

  play(S, dt, real) {
    const t = this.session.now(), rt = t - INTERP_MS, me = S.players.find(p => p.id === this.session.selfId) ?? null;
    const role = me?.role ?? 'none', alive = !!me && role !== 'none' && me.status === 'alive';
    const blind = role === 'seeker' && S.phase === PHASE.HIDING;
    const final = S.phase === PHASE.SEEKING && S.phaseEnd - t <= FINAL.lastMs;
    Object.assign(this, { now: t, me, alive, blind, final });
    this.syncDoors(S, t);
    this.syncDamage(S);
    if (me && role !== 'none') this.predict(S, me, t, real);
    this.noteAway(S, role);
    this.works = new Map(S.players.flatMap(p => {
      const { job } = this.boarding, work = p === me ? job : p.boardOp >= 0 && p.status === 'alive' ? { op: p.boardOp, at: p.boardAt, pry: S.boards[p.boardOp] > 0 } : null;
      return work ? [[p.id, work]] : [];
    }));
    const seekerPos = this.drawPlayers(S, me, t, rt, dt, blind);
    this.events(S, me, t);
    const focus = this.view3d(S, me, alive, t, rt, dt);
    this.drawDecoys(S, t);
    const building = [...this.works.values()].map(w => [w.op, w.pry ? 1 - boardProgress(w, t) : boardProgress(w, t)]);
    this.view.update(dt, this.clock, { doors: this.world.doors, camera: this.camera, focus, building });
    if (S.slam) this.fx.slam(S.slam.x, S.slam.z, this.clock - (t - S.slam.at));          // on every frame, so that the ring stays where the wave is
    this.fx.update(dt, this.clock, this.camera);
    this.hearAt({ x: focus.x, y: focus.y + 1, z: focus.z });
    const danger = role === 'hider' && alive && S.phase === PHASE.SEEKING && seekerPos ? clamp(1 - (Math.hypot(seekerPos.x - me.x, seekerPos.z - me.z) - 2) / 12, 0, 1) : 0;
    this.audio.update({ outdoors: this.outdoors(focus) ? 1 : 0.15, danger, final, charge: role === 'seeker' && this.input.enabled ? me.ult : 0 });
    this.callBeats(S, t);
    if (this.clock - this.hudAt > HUD_MS) { this.hudAt = this.clock; this.showHud(S, me, alive, t, danger, final, blind, seekerPos && me ? Math.hypot(seekerPos.x - me.x, seekerPos.z - me.z) : 99); }
    this.follow(t);
  }

  /** Online nobody waits long for a page that is asleep: whoever comes back to find the round going on alone should know why. */
  noteAway(S, role) {
    if (this.part?.seed === S.seed && this.part.role !== 'none' && role === 'none') {
      this.away = true;
      this.hud.banner('You were away *too long*', 'The round went on without you. You join in again next time.', { ms: 5000 });
    }
    this.part = { seed: S.seed, role };
  }

  syncDoors(S, t) {
    for (let i = 0; i < this.world.doors.length; i++) {
      const guess = this.doorGuess.get(i);
      if (guess && (t > guess.until || S.doors[i] === guess.open)) this.doorGuess.delete(i);
      this.world.doors[i] = this.doorGuess.get(i)?.open ?? !!S.doors[i];
    }
  }

  /** Smashed pieces and boards vanish from the collision world and fly apart on screen; the wave's own noise is made here. */
  syncDamage(S) {
    if (S === this.damageFrom) return;
    this.damageFrom = S;
    const key = S.damage.join(''), boardsKey = S.boards.join(''), { slam } = S, seeker = S.players.find(p => p.role === 'seeker'), wave = slam && this.now - slam.at < 1600;
    const origin = wave ? { x: slam.x, z: slam.z } : seeker ? { x: seeker.x, z: seeker.z } : null;
    if (key !== this.damageKey) this.showDamage(S, key, wave, origin);
    if (boardsKey === this.boardsKey) return;
    const pried = S.events.some(e => e.type === 'boardOff' && this.boardsKey[e.op] > 0 && !S.boards[e.op]);
    this.boardsKey = boardsKey;
    this.world.boards = S.boards;
    this.view.setBoards(S.boards, pried ? null : origin);
  }
  showDamage(S, key, wave, origin) {
    if (wave && this.damageKey) {
      const fresh = this.pieces.filter(b => S.damage[b.id] === DAMAGE.BROKEN && this.damageKey[b.id] !== String(DAMAGE.BROKEN) && b.kind !== 'roof');
      for (const b of fresh.sort(() => Math.random() - 0.5).slice(0, 2)) this.audio.play('smash', { at: { x: b.x, y: 1, z: b.z }, kind: b.kind, gain: 0.55, range: 30 });
    }
    this.damageKey = key;
    this.world.damage = S.damage;
    this.rig.windows = this.level.windows.filter(w => !this.pieces.some(b => b.kind === 'window' && S.damage[b.id] === DAMAGE.BROKEN && Math.hypot(b.x - w.x, b.z - w.z) < w.w));
    this.view.setDamage(S.damage, origin);
  }
  isBroken(piece) { return this.world.damage?.[piece] === DAMAGE.BROKEN; }

  /** Local movement at a fixed rate, corrected whenever the host starts a new epoch. */
  predict(S, me, t, dt) {
    const role = me.role;
    if (!this.actor || this.actor.role !== role || this.ep !== me.ep) {
      const old = this.actor && this.actor.role === role && !this.spawnYaw ? this.shown : null;
      const stamina = this.spawnYaw ? 1 : this.actor?.stamina ?? 1;
      if (!this.actor || this.actor.role !== role) this.actor = createActor(role, me.x, me.z, me.yaw);
      Object.assign(this.actor, { x: me.x, y: me.y, z: me.z, vx: 0, vy: 0, vz: 0, grounded: me.y < 0.02, stamina });
      this.prev = { x: me.x, y: me.y, z: me.z };
      this.acc = 0;
      this.ep = me.ep;
      const gap = old ? Math.hypot(old.x - me.x, old.z - me.z) : 9;
      this.offset = gap < 2 && me.spot < 0 ? { x: old.x - me.x, y: old.y - me.y, z: old.z - me.z } : { x: 0, y: 0, z: 0 };
      if (this.spawnYaw) { this.input.yaw = me.yaw; this.input.pitch = role === 'hider' ? -0.12 : -0.05; this.spawnYaw = false; this.rig.cut(); }
      const spot = this.level.spots[me.spot];
      if (spot && spot.id !== this.lastSpot) { this.input.yaw = Math.atan2(-(spot.exit.x - spot.x), -(spot.exit.z - spot.z)); this.input.pitch = 0; }
      this.lastSpot = me.spot;
    }
    const a = this.actor;
    if (this.input.touch) this.help(S, me, t, dt);
    const input = this.input.read();
    if (role === 'hider') this.board(S, me, input, t); else this.opening = null;
    const mods = moveMods(S, { ...me, boardOp: this.boarding.job?.op ?? -1, swingAt: Math.max(me.swingAt, this.swing.at), slamAt: me.slamAt || this.slamAt }, t);
    if (me.slamAt || t - this.slamAt > 1000) this.slamAt = 0;
    this.hasMoved ||= Math.hypot(input.mx, input.mz) > 0.1;
    this.knockDown(S, me, a);
    if (S.phase === PHASE.RESULTS && this.clock - this.resultsAt > RESULTS_DELAY_MS) mods.frozen = true;
    if (this.jumpQueued) input.jump = true;
    this.acc = Math.min(this.acc + dt, SLOWEST + STEP);
    while (this.acc >= STEP) {
      Object.assign(this.prev, { x: a.x, y: a.y, z: a.z });
      stepActor(this.world, a, input, STEP, mods);
      this.jumpQueued = false;
      this.acc -= STEP;
      if (a.jumped) this.audio.play('jump', { gain: role === 'seeker' ? 0.4 : 0.8 });
      if (a.landed > 2.5) { this.audio.play('land', { gain: Math.min(1, a.landed / 6) }); this.fx.dust(a.x, a.y, a.z); }
    }
    const k = this.acc / STEP, fade = Math.exp(-dt * 14), o = this.offset;
    o.x *= fade; o.y *= fade; o.z *= fade;
    this.shown = { x: this.prev.x + (a.x - this.prev.x) * k + o.x, y: Math.max(0, this.prev.y + (a.y - this.prev.y) * k + o.y), z: this.prev.z + (a.z - this.prev.z) * k + o.z, crouch: a.crouch };
    this.session.send({ ep: this.ep, x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: a.pitch, crouch: a.crouch, sprint: a.sprinting, air: !a.grounded, moving: a.moving && !mods.frozen });
  }

  /** Aim assist, for thumbs only: kids Sahur can see make his view a little stickier, and draw the bat. */
  help(S, me, t, dt) {
    const { input } = this, off = me.role !== 'seeker' || S.phase !== PHASE.SEEKING || t < this.swing.at - 1;
    if (off) { input.grip = 1; return; }
    const eye = { x: this.actor.x, y: this.actor.y + 1.6, z: this.actor.z };
    const kids = S.players.filter(p => p.role === 'hider' && p.status === 'alive' && p.spot < 0).map(p => this.chars.get(p.id)).filter(rec => rec?.char.group.visible && Math.hypot(rec.x - eye.x, rec.z - eye.z) < 8 && lineOfSight(this.world, eye, { x: rec.x, y: rec.y + 0.7, z: rec.z }));
    const { slow, turn } = assist({ x: eye.x, z: eye.z, yaw: input.yaw }, kids, { dt, steering: !!input.stick || input.looks.size > 0, striking: t - this.swing.at < SWING.windupMs });
    input.grip = slow;
    input.yaw += turn;
  }

  /** Holding B: nail up the door or window in reach, or pull its boards off. Whoever does that stands still. */
  board(S, me, input, t) {
    const a = this.actor, able = this.alive && S.phase !== PHASE.RESULTS && me.spot < 0 && t >= me.stunUntil;
    this.opening = able ? findOpening(this.world, this.openings, a, this.input.yaw, S.players.filter(p => p !== me && p.status === 'alive' && p.spot < 0)) : null;
    const what = this.boarding.step({ t, me, boards: S.boards, held: input.board, move: Math.hypot(input.mx, input.mz), rest: this.input.touch ? 0.6 : 0.3, able: able && (a.grounded || !!this.boarding.job), target: this.opening });
    const { job } = this.boarding, door = job ? this.openings[job.op].door : -1;
    if (what === 'start' && !job.pry && door >= 0 && this.world.doors[door] && !this.isBroken(this.doorPiece.get(door))) this.guessDoor(door, false);
    if (what === 'knock') { this.audio.play('hammer', { gain: 0.8 }); this.rig.shake(0.05); buzz('knock', this.settings); }
    if (what === 'done') this.coach.learned('board');
  }

  /** The shock wave got this player: the host only says so, the flight is simulated here. */
  knockDown(S, me, a) {
    if (me.stunUntil > this.stunUntil + 200 && me.stunUntil > this.now && S.slam) {
      const dx = a.x - S.slam.x, dz = a.z - S.slam.z, d = Math.hypot(dx, dz) || 1;
      Object.assign(a, { vx: dx / d * SLAM.knockOut, vz: dz / d * SLAM.knockOut, vy: SLAM.knockUp, grounded: false });
    }
    this.stunUntil = me.stunUntil;
  }

  // ---- characters --------------------------------------------------------------------------------

  /** The figure of a player, or null: only one is made per frame, because that takes a moment. */
  char(p) {
    const key = `${p.role === 'seeker' ? 's' : `h${p.color}`}:${p.name}`;
    let rec = this.chars.get(p.id);
    if (rec?.key === key) return rec;
    if (this.newChar) return null;
    this.newChar = true;
    if (rec) this.dropChar(p.id);
    const opts = { lightGrid: this.view.lightGrid, quality: this.quality, name: p.name, color: PLAYER_COLORS[p.color] };
    const char = p.role === 'seeker' ? createSeeker(THREE, opts) : createHider(THREE, opts);
    this.scene.add(char.group);
    rec = { char, key, x: p.x, y: p.y, z: p.z, speed: 0, stride: 0, bodyYaw: p.yaw, phase: this.chars.size * 777, seen: 0 };
    this.chars.set(p.id, rec);
    return rec;
  }
  dropChar(id) { const rec = this.chars.get(id); if (!rec) return; this.scene.remove(rec.char.group); rec.char.dispose(); this.chars.delete(id); }
  clearChars() { for (const id of [...this.chars.keys()]) this.dropChar(id); }
  pruneChars(keep) { for (const id of [...this.chars.keys()]) if (!keep.has(id)) this.dropChar(id); }

  pose(p, extra) {
    return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, speed: p.speed, crouch: false, air: false, sprint: false, swingT: -1, slamT: -1, caughtT: -1, board: -1, pry: false, ult: 0, stun: false, taunt: -1, final: false, blindfold: false, call: -1, alpha: 1, t: this.clock, view: this.rig.yaw, ...extra };
  }

  /** Poses everyone who may be seen from here. Returns where Sahur is, for the danger meter. */
  drawPlayers(S, me, t, rt, dt, blind) {
    let seekerPos = null;
    this.pruneChars(new Set(S.players.filter(p => p.role !== 'none').map(p => p.id)));
    for (const p of S.players) {
      if (p.role === 'none') continue;
      const mine = p === me, at = mine && this.shown && p.status === 'alive' ? { ...p, ...this.shown, yaw: this.input.yaw, pitch: this.input.pitch, sprint: this.actor.sprinting, air: !this.actor.grounded, moving: this.actor.moving } : this.history.sample(p.id, rt);
      if (!at) continue;
      if (p.role === 'seeker') seekerPos = at;
      const rec = this.char(p), caughtT = p.status === 'caught' ? t - p.caughtAt : -1;
      if (!rec) continue;
      // Sahur's screen never contains hidden kids, nor anybody at all while he is counting.
      const show = p.status !== 'spectating' && at.spot < 0 && p.spot < 0 && caughtT < CAUGHT_SHOW_MS && !(blind && !mine);
      rec.char.group.visible = show;
      if (rec.char.nameTag) rec.char.nameTag.visible = !mine && me?.role !== 'seeker' && p.id !== this.watch && Math.hypot(at.x - this.camera.position.x, at.z - this.camera.position.z) > 1.8;
      const dx = at.x - rec.x, dz = at.z - rec.z, moved = Math.hypot(dx, dz), jumped = moved > 1.5;
      Object.assign(rec, { x: at.x, y: at.y, z: at.z });
      if (!show) { rec.speed = rec.stride = 0; continue; }
      rec.speed += ((jumped ? 0 : moved / dt) - rec.speed) * Math.min(1, dt * 14);
      const work = this.works.get(p.id);
      this.turnBody(rec, p.role, at, dx, dz, dt, work && this.openings[work.op]);
      this.footstep(rec, p, at, jumped ? 0 : moved, mine);
      const swingAt = mine ? Math.max(this.swing.at, p.swingAt) : p.swingAt, swingT = (mine ? t : rt) - swingAt;
      rec.char.update(dt, this.pose({ x: at.x, y: at.y, z: at.z, yaw: rec.bodyYaw, pitch: at.pitch, speed: rec.speed }, {
        crouch: at.crouch, air: at.air, sprint: at.sprint, caughtT, t: this.clock + rec.phase,
        swingT: swingAt > 0 && swingT >= 0 && swingT < 1000 ? swingT : -1,
        // he is rooted while he slams, and hammering has to match its noise: neither is drawn in the past
        slamT: p.role === 'seeker' && (p.slamAt || (mine && this.slamAt)) ? Math.max(0, t - (p.slamAt || this.slamAt)) : -1,
        board: work ? Math.max(0, t - work.at) : -1, pry: !!work?.pry, stun: t < p.stunUntil, ult: p.ult,
        taunt: this.tauntAt.has(p.id) ? t - this.tauntAt.get(p.id) : -1, final: this.final, blindfold: p.role === 'seeker' && S.phase === PHASE.HIDING,
        call: S.call?.by === p.id && t - S.call.at < 2400 ? Math.max(0, t - S.call.at) : -1,
        alpha: caughtT > 0 ? clamp((CAUGHT_SHOW_MS - caughtT) / 700, 0, 1) : 1,
      }));
    }
    return seekerPos;
  }

  /** Sahur always faces where he looks. Kids turn towards what they nail up or where they run, and to the view direction when standing. */
  turnBody(rec, role, at, dx, dz, dt, opening) {
    if (role === 'seeker') { rec.bodyYaw = at.yaw; return; }
    const want = opening ? Math.atan2(-(opening.x - at.x), -(opening.z - at.z)) : rec.speed > 0.6 && at.moving ? Math.atan2(-dx, -dz) : angDiff(at.yaw, rec.bodyYaw) ** 2 > 1 ? at.yaw : rec.bodyYaw;
    rec.bodyYaw += angDiff(want, rec.bodyYaw) * Math.min(1, dt * 13);
  }

  footstep(rec, p, at, moved, mine) {
    if (at.air || p.status !== 'alive') return;
    rec.stride += moved;
    const seeker = p.role === 'seeker';
    if (rec.stride < (seeker ? 1.25 : at.sprint ? 1.05 : 0.72)) return;
    rec.stride = 0;
    if (at.crouch) return;
    const gain = seeker ? (at.sprint ? 1 : 0.7) : at.sprint ? 0.6 : 0.24;
    this.audio.play('step', { at: mine ? null : { x: at.x, y: at.y + 0.2, z: at.z }, gain: mine ? gain * 0.6 : gain, range: seeker ? 20 : at.sprint ? 14 : 7, floor: floorAt(this.level, at.x, at.z), heavy: seeker });
    if (at.sprint && this.quality === 'high') this.fx.dust(at.x, at.y, at.z);
  }

  drawDecoys(S, t) {
    const live = new Set();
    for (const d of S.decoys) {
      live.add(d.id);
      const ringing = t >= d.ringAt && t < d.until;
      this.fx.clock(d.id, d.x, d.z, ringing);
      if (!this.decoysSeen.has(d.id)) this.decoysSeen.add(d.id);
      const beat = Math.floor((t - d.ringAt) / (ringing ? 560 : 500));
      if (this.lastRing !== `${d.id}:${beat}`) { this.lastRing = `${d.id}:${beat}`; this.audio.play(ringing ? 'alarm' : 'tick', { at: { x: d.x, y: 0.3, z: d.z }, range: ringing ? 30 : 6 }); }
    }
    for (const id of this.decoysSeen) if (!live.has(id)) { this.fx.removeClock(id); this.decoysSeen.delete(id); }
  }

  // ---- camera -------------------------------------------------------------------------------------

  /** Places the camera for whoever is being watched and returns the point the player "is" at. */
  view3d(S, me, alive, t, rt, dt) {
    const { rig, input } = this, lingering = me?.status === 'caught' && t - me.caughtAt < CAUGHT_SHOW_MS;
    if (me && me.role !== 'none' && (alive || lingering)) {
      const spot = alive ? this.level.spots[me.spot] : null;
      this.watching = null; this.watchedSpot = '';
      if (spot) { input.yaw = rig.peek(spot, input.yaw, input.pitch, dt); return { x: spot.x, y: 0, z: spot.z }; }
      const at = alive ? this.shown : { ...(this.history.sample(me.id, rt) ?? me), crouch: false };
      if (alive) this.lingers = false; else if (!this.lingers) { this.lingers = true; input.yaw = rig.roomiest(this.world, at, input.yaw, S.players.find(p => p.role === 'seeker')); input.pitch = -0.25; rig.dist = 9; }
      const inside = rig.follow(this.world, at, me.role, input.yaw, input.pitch, dt, { sprinting: alive && this.actor.sprinting, moving: alive && this.actor.moving, firstPerson: alive && rig.firstPerson, pull: this.windup(me, t), down: t < me.stunUntil, asleep: !alive });
      const own = this.chars.get(me.id);
      if (own && inside) own.char.group.visible = false;
      return at;
    }
    const list = this.watchable(S);
    if (!list.some(p => p.id === this.watch)) this.watch = (list.find(p => p.role === 'hider') ?? list[0])?.id ?? null;
    const target = list.find(p => p.id === this.watch), at = target && this.history.sample(target.id, rt);
    this.watching = target ? `${target.name}${target.role === 'seeker' ? ' (Tung Tung)' : target.spot >= 0 ? ` (${SPOT_NAMES[this.level.spots[target.spot]?.type] ?? 'hidden'})` : ''}` : null;
    const spot = target && this.level.spots[target.spot];
    const seen = spot ? `${target.id}:${spot.id}` : '';
    if (seen !== this.watchedSpot) { this.watchedSpot = seen; if (spot) { input.yaw = Math.atan2(spot.x - spot.exit.x, spot.z - spot.exit.z); input.pitch = 0; } }      // begin with a look out of it
    if (spot) { input.yaw = rig.peek(spot, input.yaw, input.pitch, dt); return { x: spot.x, y: 0, z: spot.z }; }
    const from = at ?? { ...this.level.seekerSpawn, y: 0 };
    rig.follow(this.world, from, target?.role ?? 'hider', input.yaw, input.pitch, dt, { firstPerson: false });
    return from;
  }

  /** 0..1 while this player's own slam is winding up. Trembles more and more. */
  windup(me, t) {
    const at = me.slamAt || this.slamAt, k = at && me.role === 'seeker' ? (t - at) / SLAM.windupMs : 0;
    if (k <= 0 || k >= 1) return 0;
    this.rig.shake(0.16 * k);
    return k;
  }

  watchable(S) { return S.players.filter(p => p.role !== 'none' && p.status === 'alive' && p.id !== this.me?.id); }

  outdoors({ x, z }) {
    const c = clamp(Math.floor(x / CELL), 0, GRID - 1) + clamp(Math.floor(z / CELL), 0, GRID - 1) * GRID;
    return this.level.roomId[c] < 0;
  }
  hearAt(p) { Object.assign(this.audio.ear, p, { yaw: this.rig.yaw }); }

  // ---- controls ------------------------------------------------------------------------------------

  press(name) {
    const S = this.session?.snapshot;
    if (name === 'menu') return this.onMenu();
    if (!S || S.phase === PHASE.LOBBY || !this.input.enabled) return;
    if (name === 'scores') { this.showScores = true; return; }
    if (name === 'jump') { this.dropTools(); this.jumpQueued = true; return; }
    if (name === 'crouch') return this.coach.learned('crouch');
    if (name === 'skip') {
      if (S.phase === PHASE.RESULTS) { if (S.leaderId === this.session.selfId && this.clock - this.resultsAt > RESULTS_DELAY_MS) this.session.action('skip'); } else if (this.mayEnd(S)) this.endRound();
      return;
    }
    if (name === 'view') { this.rig.firstPerson = !this.rig.firstPerson; this.rig.cut(); return; }
    const { me, alive } = this, t = this.now;
    if (!me || t < me.stunUntil) return;
    if (!alive) { if (name === 'prev' || name === 'next' || name === 'primary') this.cycleWatch(S, name === 'prev' ? -1 : 1); return; }
    const seeks = me.role === 'seeker' && S.phase === PHASE.SEEKING, hunted = me.role === 'hider' && S.phase === PHASE.SEEKING;
    if (name === 'primary' && seeks) return this.doSwing(t);
    if (name === 'interact' || name === 'primary') return this.interact(S, me, t);
    if (name === 'ability' && seeks && t >= me.callReadyAt && !S.call) { this.session.action('call'); this.coach.learned('call'); }
    if (name === 'ability' && hunted && t >= me.tauntReadyAt) { this.session.action('taunt'); this.coach.learned('taunt'); }
    if (name === 'slam' && seeks && me.ult >= 1 && !me.slamAt && !S.slam && t - this.swing.at > SWING.windupMs + SWING.activeMs && (!S.call || S.call.done)) { this.slamAt = t; this.hud.banner(''); this.session.action('slam'); }
    if (name === 'decoy' && hunted && me.decoys > 0 && me.spot < 0) { this.session.action('decoy'); this.coach.learned('decoy'); }
  }

  /** Caught in practice, there is nobody else to wait for: the round may end right away. */
  mayEnd(S) { return this.session.mode === 'solo' && S.phase === PHASE.SEEKING && this.me?.status === 'caught'; }
  endRound() { const { sim } = this.session.transport.runner; sim.phaseEnd = sim.t; }

  /** Jumping and hiding come before hammering. */
  dropTools() { if (this.boarding.job) this.boarding.stop(this.now); }

  doSwing(t) {
    if (t < Math.max(this.swing.readyAt, this.me.swingReadyAt) || this.slamAt || moveMods(this.session.snapshot, this.me, t).frozen) return;
    this.swing = { at: t, readyAt: t + SWING.cooldownMs };
    this.session.action('swing', this.input.yaw, t - INTERP_MS);
    this.audio.play('whoosh', { gain: 0.8 });
    buzz('swing', this.settings);
    this.coach.learned('swing');
  }

  /** E: answer the call, leave a spot, or use whatever is nearest in view. */
  interact(S, me, t) {
    const call = this.callFor(S, me, t);
    if (call && (call.open || me.spot >= 0 || !this.target)) return this.session.action('answer');
    if (me.spot >= 0) { if (t >= this.stayUntil || this.waveFor(S, me, t)) this.session.action('leave'); return; }
    const target = this.target;
    if (!target) return;
    this.dropTools();
    if (target.kind === 'spot') { this.hud.hideCard(); return this.session.action('enter', target.id); }
    const open = !this.world.doors[target.id];
    this.session.action('door', target.id);
    this.guessDoor(target.id, open);
  }
  /** Shows a door moving before the host has answered. */
  guessDoor(id, open) {
    this.doorGuess.set(id, { open, until: this.now + 700 });
    this.audio.play('door', { at: { ...this.level.doors[id], y: 1 }, open, gain: 0.8 });
    this.ownDoor = { id, until: this.now + 1500 };
  }

  cycleWatch(S, step) {
    const list = this.watchable(S), i = list.findIndex(p => p.id === this.watch);
    if (list.length) { this.watch = list[(i + step + list.length) % list.length].id; this.rig.cut(); }
  }

  /** The door or hiding spot E would use: close, and preferably in front of the camera. */
  findTarget(S, me, t) {
    const a = this.actor, [fx, fz] = fwd(this.input.yaw), taken = new Set(S.players.map(p => p.spot));
    let best = null;
    const consider = (kind, id, x, z, d, reach) => {
      if (d > reach) return;
      const dx = x - a.x, dz = z - a.z, len = Math.hypot(dx, dz) || 1, score = d - 0.9 * (dx * fx + dz * fz) / len;
      if (!best || score < best.score) best = { kind, id, score };
    };
    if (me.role === 'hider' && t >= me.noSpotUntil) for (const s of this.level.spots) {
      if (taken.has(s.id) || this.isBroken(this.spotPiece.get(s.id))) continue;
      const nx = clamp(a.x, s.box.x0, s.box.x1), nz = clamp(a.z, s.box.z0, s.box.z1);
      const d = Math.min(Math.hypot(nx - a.x, nz - a.z), Math.hypot(s.exit.x - a.x, s.exit.z - a.z));
      if (d <= SPOT.reach && this.reaches(a, s)) consider('spot', s.id, s.x, s.z, d, SPOT.reach);
    }
    for (const d of this.level.doors) if (!this.isBroken(this.doorPiece.get(d.id)) && !this.world.boards[this.doorOpening.get(d.id)]) consider('door', d.id, d.x, d.z, Math.hypot(d.x - a.x, d.z - a.z), DOOR.reach);
    return best;
  }
  /** No wall between the player and a spot (its own furniture does not count). Same test as on the host. */
  reaches(a, s) {
    const nx = clamp(a.x, s.box.x0, s.box.x1), nz = clamp(a.z, s.box.z0, s.box.z1), y = Math.min(0.9, s.box.y1 * 0.7);
    return [0.6, 1].some(h => [[nx, nz], [s.x, s.z], [s.exit.x, s.exit.z]].some(([x, z]) => {
      const dx = x - a.x, dy = y - a.y - h, dz = z - a.z, d = Math.hypot(dx, dy, dz) || 1, hit = raycast(this.world, a.x, a.y + h, a.z, dx / d, dy / d, dz / d, d);
      return !hit || hit.solid.prop === s.prop;
    }));
  }

  // ---- the call ---------------------------------------------------------------------------------------

  /** What the prompt shows if this player has to answer: { beat, open, left } or null. */
  callFor(S, me, t) {
    const c = S.call;
    if (!c || c.done || me?.role !== 'hider' || me.status !== 'alive' || !c.targets.includes(me.id) || c.answered.includes(me.id) || c.failed.includes(me.id)) return null;
    const opens = c.at + (CALL.beats - 1) * CALL.beatMs + CALL.answerFromMs, left = opens + CALL.answerWindowMs - t;
    return left < 0 ? null : { beat: clamp(Math.floor((t - c.at) / CALL.beatMs) + 1, 1, CALL.beats), open: t >= opens, left: t >= opens ? left / CALL.answerWindowMs : 1 };
  }

  /** The shock wave as this player will meet it: { at (id), from, arrives (ms from now), total } or null once it has passed or cannot reach. */
  waveFor(S, me, t) {
    const seeker = S.players.find(p => p.role === 'seeker');
    if (me?.role !== 'hider' || !this.alive || !seeker?.slamAt) return null;
    const from = S.slam ?? seeker, d = Math.hypot(this.actor.x - from.x, this.actor.z - from.z), travel = d / SLAM.speed * 1000;
    const arrives = seeker.slamAt + SLAM.windupMs + travel - t;
    return d > SLAM.radius + 0.5 || arrives < -120 ? null : { at: seeker.slamAt, from, arrives, total: SLAM.windupMs + travel };
  }

  /** The big timed prompt: answer the call, jump the shock wave, or get up again. */
  callout(me, call, wave, t) {
    const { touch } = this.input;
    if (call) return { kind: 'answer', title: call.open ? 'Answer *now!*' : 'He is *knocking*', button: !call.open ? 'Wait for the third' : touch ? 'Tap to answer' : 'Press E', press: 'interact', ...call };
    if (this.alive && t < me?.stunUntil) return { kind: 'down', title: 'Knocked *down*', button: 'Getting up', press: null, open: false, left: (me.stunUntil - t) / SLAM.stunMs, beat: null };
    if (!wave) return null;
    if (me.spot >= 0) return { kind: 'wave', title: '*Shock* wave!', button: touch ? 'Get out and jump' : 'E to get out, then jump', press: 'interact', open: true, left: wave.arrives / wave.total, beat: null };
    const open = wave.arrives <= JUMP_CUE_MS;
    return { kind: 'wave', title: open ? '*Jump!*' : '*Shock* wave!', button: !open ? 'Get ready to jump' : touch ? 'Tap to jump' : 'Press Space', press: 'jump', open, left: wave.arrives / (open ? JUMP_CUE_MS : wave.total), beat: null };
  }

  /** Sound wave rings on each knock, and the verdict for both sides once the window has closed. */
  callBeats(S, t) {
    const c = S.call, { hud, me } = this;
    if (!c) return;
    if (this.callFor(S, me, t)) this.stayUntil = t + STAY_MS;
    if (this.callShown && Math.abs(this.callShown.at - c.at) < 100) {
      const beat = Math.floor((t - c.at) / CALL.beatMs);
      if (beat > this.callShown.beat && beat < CALL.beats) { this.callShown.beat = beat; if (me?.role === 'seeker') this.rig.shake(0.12); if (me?.role === 'seeker' || c.targets.includes(me?.id)) buzz('knock', this.settings); }
      const mine = me && c.targets.includes(me.id), verdict = c.answered.includes(me?.id) ? 'answered' : c.failed.includes(me?.id) ? 'failed' : null;
      if (mine && verdict && !this.callShown.verdict) {
        this.callShown.verdict = verdict;
        if (verdict === 'answered') hud.banner('*Too easy*', 'He heard you answer. You stay unseen.', { ms: 1800 });
        else if (!c.done) hud.banner('Too *early*', 'Answer after the third knock.', { alarm: true, ms: 1800 });
      }
      if (c.done && !this.callShown.done && me?.role === 'seeker') {
        const n = c.failed.length;
        this.callShown.done = true;
        hud.banner(n ? `*${n}* stayed silent` : '*Nobody* showed up', n ? 'Follow the marks before they fade.' : '', { ms: 2200 });
      }
      return;
    }
    if (c.done) return;
    this.callShown = { at: c.at, beat: 0 };
    this.fx.callWave(c.x, c.z, CALL.radius);                              // all three knocks
    this.audio.play('call', { at: me?.id === c.by ? null : { x: c.x, y: 1.4, z: c.z }, gain: 1.2, range: 45, ref: 7, beat: CALL.beatMs / 1000, skip: clamp((t - c.at) / 1000, 0, 1) });
  }

  // ---- events --------------------------------------------------------------------------------------------

  events(S, me, t) {
    const first = this.lastEvent < 0;
    for (const e of S.events) {
      if (e.id <= this.lastEvent) continue;
      this.lastEvent = e.id;
      if (!first || t - e.t < 300) this.event(e, S, me, t);
    }
    if (first) this.lastEvent = Math.max(0, this.lastEvent);
  }

  event(e, S, me, t) {
    const { hud, audio, fx, blind } = this, by = S.players.find(p => p.id === e.by), own = !!me && e.by === me.id;
    const spot = this.level.spots[e.spot], watching = !me || me.role !== 'seeker';
    if (blind && e.type !== 'join' && e.type !== 'left') return;                  // counting: no hints at all
    switch (e.type) {
      case 'swing': if (!own && by) audio.play('whoosh', { at: { x: by.x, y: 1.4, z: by.z }, range: 14 }); break;
      case 'hit': return this.onHit(e, S, me);
      case 'whiff': if (own) this.hitFence(); break;
      case 'search': {
        if (!spot) break;
        audio.play('knock', { at: { x: spot.x, y: 0.7, z: spot.z }, range: 18, gain: 1.1 });
        audio.play('rustle', { at: { x: spot.x, y: 0.7, z: spot.z }, delay: 0.05 });
        this.view.spotShake(spot.id, true);
        if (spot.type === 'bush') fx.leaves(spot.x, 0.8, spot.z); else fx.dust(spot.x, 0.3, spot.z);
        if (own) { this.rig.shake(0.2); if (!e.found) hud.feed(`Nobody ${SPOT_NAMES[spot.type]}`, TEAL); }
        break;
      }
      case 'slam':
        audio.play('leap', { at: own ? null : { x: e.x, y: 1.5, z: e.z }, range: 34, ref: 5, gain: 1.1 });
        if (own) this.knocked = { n: 0, until: e.t + SLAM.windupMs + WAVE_MS + 900 };
        break;
      case 'impact': {
        const d = Math.hypot(e.x - this.audio.ear.x, e.z - this.audio.ear.z);
        audio.play('boom', { at: own ? null : { x: e.x, y: 0.5, z: e.z }, range: 60, ref: 9, gain: 1.15 });
        this.rig.shake(clamp(1.3 - d / 24, 0.2, 1.3), clamp(0.75 - d / 30, 0.1, 0.7));
        if (d < SLAM.radius * 1.5) buzz('wave', this.settings);
        break;
      }
      case 'break': case 'crack': {
        const b = this.pieces[e.piece];
        if (!b) break;
        // the last smack on the boards took the door along: that sound is already playing
        audio.play('smash', { at: { x: b.x, y: 1, z: b.z }, kind: b.kind, range: 26, gain: e.type === 'crack' ? 0.6 : S.events.some(q => q.type === 'boardHit' && this.openings[q.op]?.piece === b.id && e.t - q.t < 100) ? 0.4 : 1 });
        if (own) { this.rig.shake(e.type === 'crack' ? 0.15 : 0.3); buzz('smash', this.settings); }
        break;
      }
      case 'boardUp': case 'boardHit': case 'boardOff': {
        const o = this.openings[e.op], at = o && { x: o.x, y: 1.1, z: o.z };
        if (!o) break;
        if (e.type === 'boardUp') { audio.play('hammer', { at, last: true, range: BOARD.noiseRadius * 2 }); break; }
        audio.play(e.type === 'boardOff' ? 'pry' : 'planks', { at, last: !e.left, range: e.type === 'boardOff' ? 14 : 28, gain: 1.1 });
        fx.planks(at.x, at.y, at.z);
        if (own && e.type === 'boardHit') { this.rig.shake(e.left ? 0.25 : 0.4); buzz('smash', this.settings); }
        break;
      }
      case 'knock': {
        const hit = S.players.find(p => p.id === e.target), self = e.target === me?.id;
        if (!hit) break;
        audio.play('oof', { at: self ? null : { x: hit.x, y: 0.8, z: hit.z }, range: 22 });
        if (self) { hud.flash('dizzy'); this.rig.shake(0.7); buzz('down', this.settings); } else if (S.slam?.by === me?.id) {
          fx.reveal(e.target, hit.x, 0.8, hit.z, SLAM.stunMs);
          this.ping({ x: hit.x, z: hit.z, kind: 'reveal', color: CORAL, ms: SLAM.stunMs });
          const n = this.knocked ? ++this.knocked.n : 1;
          hud.banner(`*${n}* knocked down`, 'Get them before they are up!', { ms: 2000 });
        }
        break;
      }
      case 'dodge': if (own) { hud.banner('*Too easy*', 'Now run!', { ms: 1300 }); this.voice.say('dodge'); audio.play('bell', { f: 784, gain: 0.8 }); } break;
      case 'door': {
        const d = this.level.doors[e.door];
        if (!d || (own && this.ownDoor?.id === e.door && t < this.ownDoor.until)) break;
        audio.play('door', { at: { x: d.x, y: 1, z: d.z }, open: e.open, range: 16 });
        this.view.doorPulse(e.door);
        break;
      }
      case 'enter': case 'leave':
        if (!spot) break;
        audio.play('rustle', { at: { x: spot.x, y: 0.6, z: spot.z }, range: 9, gain: own ? 0.9 : 0.6 });
        // a seeker who is close by may see the furniture move, not who moved it
        if (watching || lineOfSight(this.world, this.audio.ear, { x: spot.x, y: 1.2, z: spot.z })) this.view.spotShake(spot.id, false);
        break;
      case 'noise': return this.onNoise(e, me, own);
      case 'taunt':
        this.tauntAt.set(e.by, t);
        if (own) hud.banner(e.points ? `*+${e.points}* aura` : 'Too *far* away', e.points ? 'He heard that. Move!' : 'Taunts only count close to Tung Tung.', { ms: 1800 });
        break;
      case 'answer':
        if (watching && by) audio.play('answer', { at: own ? null : { x: by.x, y: 1, z: by.z }, gain: 0.7, range: 16 });
        break;
      case 'reveal':
        if (e.target === me?.id) {
          hud.banner('He knows *where you are*', 'You are marked for a few seconds. Run!', { alarm: true });
          audio.play('alert');
          this.rig.shake(0.25);
        } else if (me?.role === 'seeker' || !this.alive) {
          fx.reveal(e.target, e.x, 0.8, e.z, CALL.revealMs);
          if (me?.role === 'seeker') this.ping({ x: e.x, z: e.z, kind: 'reveal', color: CORAL, ms: CALL.revealMs });
        }
        break;
      case 'decoy': if (own) hud.banner('Alarm *set*', 'It rings in 3 seconds.', { ms: 1500 }); break;
      case 'join': if (by && !own && !by.bot) hud.feed(`${by.name} joined`, TEAL); break;
      case 'left': hud.feed(`${e.name} left`, HONEY); break;
    }
  }

  /** The one thing that does not break. */
  hitFence() {
    const { actor: a, input } = this;
    for (const turn of [0, -0.4, 0.4]) {
      const [fx, fz] = fwd(input.yaw + turn), hit = raycast(this.world, a.x, a.y + 1.1, a.z, fx, 0, fz, SWING.range);
      if (hit?.solid.kind !== 'fence') continue;
      const at = { x: a.x + fx * hit.dist, y: a.y + 1.1, z: a.z + fz * hit.dist };
      this.fx.hit(at.x, at.y, at.z, '');
      this.audio.play('knock', { at, gain: 1.1 });
      this.rig.shake(0.12);
      this.hud.feed('The fence holds', HONEY);
      return;
    }
  }

  onHit(e, S, me) {
    const { hud, audio, fx } = this, target = S.players.find(p => p.id === e.target), mine = e.target === me?.id;
    fx.hit(e.x, 0.9, e.z, 'BONK!', (mine || e.by === me?.id) && this.camera.aspect > 1 ? 4 : 0);
    audio.play('crack', { at: mine ? null : { x: e.x, y: 1, z: e.z }, range: 40, ref: 4, gain: 1.2 });
    audio.play('bass', { at: mine || e.by === me?.id ? null : { x: e.x, y: 1, z: e.z }, range: 60, ref: 9, gain: 0.9, delay: 0.1 });
    if (target) this.voice.say('caught', target.color, 450);
    if (target && !mine && e.by !== me?.id) hud.feed(`${target.name} got bonked`, PLAYER_COLORS[target.color]);
    if (mine) {
      hud.flash('caught'); this.rig.shake(1); buzz('caught', this.settings); audio.play('lose', { gain: 0.45, delay: 0.55 });
      hud.banner('You got *bonked*', 'You can watch the others now.', { alarm: true, ms: 2600, delay: 900 });   // after the comic burst
    } else if (e.by === me?.id) { this.rig.shake(0.5); buzz('catch', this.settings); hud.banner('*Bonked!*', `${target?.name ?? 'One more'}, +${SCORE.catch} aura`, { ms: 1700, delay: 1000 }); }
  }

  onNoise(e, me, own) {
    const { audio, fx } = this, at = { x: e.x, y: 0.8, z: e.z }, seeker = me?.role === 'seeker';
    if (e.kind === 'cough') audio.play('cough', { at: own ? null : at, range: e.r * 1.4 });
    else if (e.kind === 'taunt') audio.play('giggle', { at: own ? null : at, range: e.r * 1.8 });
    else if (e.kind === 'rustle') { audio.play('rustle', { at, range: e.r * 1.6, gain: 0.55 }); this.shakeNear(e.x, e.z); }
    else if (e.kind === 'hammer' && !own) audio.play('hammer', { at, range: e.r * 2 });
    else if (e.kind === 'land' && !own) audio.play('land', { at, range: e.r * 1.5 });
    if (own) {
      if (e.kind === 'cough' || e.kind === 'taunt') fx.ping(e.x, e.z, PING_COLOR[e.kind], e.r * 0.5);
      if (e.kind === 'hammer') fx.ping(e.x, e.z, PING_COLOR.hammer, 1.6, { beam: false, through: false, seconds: 0.7, alpha: 0.35 });
      return;
    }
    if (seeker && e.by !== me.id && (e.kind === 'ping' || Math.hypot(e.x - me.x, e.z - me.z) <= e.r)) {
      const quiet = e.kind === 'step' || e.kind === 'land';
      if (e.kind === 'ping') audio.play('bell', { f: 660, gain: 0.5 });
      fx.ping(e.x, e.z, PING_COLOR[e.kind], quiet ? 1 : e.kind === 'rustle' ? 1.2 : e.kind === 'hammer' ? 1.6 : 2.6);
      this.ping({ x: e.x, z: e.z, kind: e.kind, color: PING_COLOR[e.kind], ms: quiet ? 900 : PING_SHOW_MS, by: e.by });
    } else if (!seeker && e.kind === 'ping' && e.by === me?.id) this.hud.banner('He can *sense* you', 'Keep moving.', { alarm: true, ms: 1700 });
  }
  shakeNear(x, z) { const s = this.level.spots.find(q => Math.hypot(q.x - x, q.z - z) < 0.6); if (s && !this.blind) this.view.spotShake(s.id, false); }

  ping(p) {
    this.pings = this.pings.filter(q => q.kind !== p.kind || q.by !== p.by || p.kind === 'reveal');
    this.pings.push({ ...p, id: `n${this.pingCount = (this.pingCount ?? 0) + 1}`, until: this.now + p.ms });
  }

  // ---- hud ------------------------------------------------------------------------------------------------

  showHud(S, me, alive, t, danger, final, blind, seekerDist) {
    const { hud } = this, role = me?.role ?? 'none', seeking = S.phase === PHASE.SEEKING, left = Math.max(0, S.phaseEnd - t);
    const active = alive && S.phase !== PHASE.RESULTS, { job } = this.boarding, hiding = active && role === 'hider', spot = hiding ? this.level.spots[me.spot] : null;
    if (final && !this.finalShown && left > FINAL.lastMs - 4000) { this.voice.say('last'); this.audio.play('bass', { gain: 0.8 }); hud.banner('Last *30 seconds*', role === 'seeker' ? 'You are faster now. Finish it!' : active ? 'He is faster and can sense you.' : 'Tung Tung is faster now.', { alarm: true, ms: 3000 }); }
    this.finalShown ||= final;
    if (role === 'seeker' && active && me.ult >= 1 && !this.charged) { this.audio.play('charged', { gain: 0.8 }); buzz('ready', this.settings); hud.banner('Slam is *ready*', this.input.touch ? 'Tap Slam near a hiding place.' : 'Press R near a hiding place.', { ms: 2600 }); }
    this.charged = role === 'seeker' && me.ult >= 1;
    if (this.knocked && t > this.knocked.until) {
      if (active && !this.knocked.n) hud.banner('Nobody was hit', 'Look through the holes.', { ms: 2000 });
      this.knocked = null;
    }
    // count the last seconds of either phase out loud
    const second = Math.ceil(left / 1000);
    if (S.phase !== PHASE.RESULTS && second <= 5 && second > 0 && second !== this.lastTick) { this.lastTick = second; this.audio.play('tung', { gain: 0.35, pitch: 1.5 }); }
    const hiders = S.players.filter(p => p.role === 'hider'), kids = hiders.map(p => ({ color: p.color, caught: p.status !== 'alive', name: p.name }));
    this.target = active && !spot && !blind ? this.findTarget(S, me, t) : null;
    const showBoard = S.phase === PHASE.RESULTS ? this.clock - this.resultsAt > RESULTS_DELAY_MS : this.showScores;
    const { status } = this.session, call = this.callFor(S, me, t), wave = this.waveFor(S, me, t), callout = active ? this.callout(me, call, wave, t) : null;
    if (showBoard && S.phase === PHASE.RESULTS && !this.boardShown) hud.banner('');                         // nothing over the table
    this.boardShown = showBoard;
    if (hiding && (spot || job || (this.hasMoved && t - S.phaseStart > 5000))) hud.hideCard();       // read, or already doing it
    const abilities = active && !blind ? this.abilities(S, me, t, seeking, spot, callout?.press === 'jump' && callout.open) : [], crowded = this.input.touch && !!(this.target || this.opening || !this.hasMoved), tip = active && !blind && !callout && !crowded ? this.coach.pick(this.tips(S, me, t, seeking, seekerDist), t) : null;
    hud.update({
      phase: S.phase, timed: true, left, total: Math.max(1, S.phaseEnd - S.phaseStart), final, round: S.round, rounds: S.rounds,
      me: { role, color: me?.color ?? 0 }, score: me?.score ?? 0, caught: me?.status === 'caught', kids,
      net: status === 'reconnecting' ? 'Connection lost, trying again' : this.migratedAt && t - this.migratedAt < 3000 ? 'The host left, the game goes on' : null,
      danger: danger * 0.9, inSpot: !!spot, reticle: active && role === 'seeker' && !blind,
      stamina: active && !spot && !blind ? this.actor.stamina : null, breath: spot ? me.breath : null,
      hints: active && !blind && !callout && !job ? this.hints(S, me, spot, tip, t - S.phaseStart) : [],
      work: active && job ? { k: boardProgress(job, t), text: job.pry ? 'Pulling the boards off' : `Boarding up the ${this.openings[job.op].kind}` } : null,
      slam: active && !blind && role === 'seeker' ? { charge: me.ult, ready: me.ult >= 1 && !me.slamAt && !this.slamAt, active: !!(this.slamAt || me.slamAt) && !(S.slam && t - S.slam.at > SLAM.recoverMs) } : null,
      abilities, tip: tip && abilities.some(a => a.id === tip.id) ? tip : null,
      callout, blindfold: blind && active ? second : null,
      watching: !active && S.phase !== PHASE.RESULTS && !(me?.status === 'caught' && t - me.caughtAt < CAUGHT_SHOW_MS) ? this.watching : null, mayEnd: this.mayEnd(S),
    });
    this.guides = hiding && !spot && !callout ? this.nearSpots(S, me, t) : [];
    this.waveFrom = wave && active ? wave.from : null;
    if (callout?.kind === 'wave' && callout.open && this.waveBuzz !== wave.at) { this.waveBuzz = wave.at; buzz('ready', this.settings); }        // jump now
    const leader = S.leaderId === this.session.selfId;
    hud.board(showBoard ? {
      results: S.phase === PHASE.RESULTS ? S.results : null, selfId: this.session.selfId, caught: kids.filter(k => k.caught).length,
      rows: S.players.map(({ id, name, color, role: r, status: st, score, roundScore }) => ({ id, name, color, role: r, status: st, score, roundScore })).sort((a, b) => b.score - a.score),
      away: this.away,
      foot: S.phase === PHASE.RESULTS ? `${S.results?.final ? 'Lobby' : 'Next round'} in ${second}` : '',
      skip: S.phase === PHASE.RESULTS && leader ? 'Skip' : null,
    } : null);
  }

  /** The context hints above the stamina bar: at most two. press = what a tap on one does, hold = what holding it does. */
  hints(S, me, spot, tip, sincePhase) {
    const { input, opening } = this, list = [me.role === 'seeker' ? this.smackHint(S) : null, this.hint(me, spot, tip, sincePhase)].filter(Boolean).slice(0, 1);
    if (!opening || spot || input.wantsClick) return list;
    const { kind } = opening.o;
    if (opening.blocked) return input.read().board && me.planks ? [{ key: null, text: opening.blocked === 'self' ? `Step out of the ${kind} first` : 'Somebody is in the way', press: null }] : list;
    if (!opening.pry && !me.planks) return list;
    return [...(input.touch ? [] : list), { key: input.touch ? null : 'Hold B', text: input.touch ? `Hold Planks: ${opening.pry ? 'pull the boards off' : `board up the ${kind}`}` : opening.pry ? 'Pull the boards off' : `Board up the ${kind} (${me.planks} left)`, hold: 'board' }];
  }
  /** Sahur in front of a boarded door or window. */
  smackHint(S) {
    const left = S.boards[boardsAhead(this.world, this.actor, this.input.yaw)];
    return left ? { key: this.input.touch ? null : 'Click', text: left > 1 ? `Smack the boards (${left} hits)` : 'Smack the boards once more', press: 'primary' } : null;
  }
  hint(me, spot, tip, sincePhase) {
    const { input, target } = this, key = k => (input.touch ? null : k);
    if (input.wantsClick) return { key: 'Click', text: 'to look around', press: null };
    if (input.touch && me.role === 'hider' && (spot || target)) return null;           // the big button says it
    if (spot) return { key: key('E'), text: 'Climb out', press: 'interact' };
    if (target?.kind === 'spot') return { key: key('E'), text: `Hide ${SPOT_NAMES[this.level.spots[target.id].type]}`, press: 'interact' };
    if (target?.kind === 'door') return { key: key('E'), text: this.world.doors[target.id] ? 'Close the door' : 'Open the door', press: 'interact' };
    if (tip?.id === 'look') return { key: null, text: tip.text, press: null };
    if (!this.hasMoved && sincePhase > 4000 && !this.opening && !this.hud.cardOpen) return { key: key('W A S D'), text: input.touch ? `${this.settings.lefty ? 'Right' : 'Left'} thumb moves you` : 'Move', press: null };
    if (me.role !== 'hider') return null;
    const a = this.actor, [fx, fz] = fwd(input.yaw);
    const near = this.level.windows.some(w => { const dx = w.x - a.x, dz = w.z - a.z, d = Math.hypot(dx, dz); return d < 1.5 && (dx * fx + dz * fz) / (d || 1) > 0.6 && !this.openings.some(o => this.world.boards[o.index] && Math.hypot(o.x - w.x, o.z - w.z) < 1); });
    return near ? { key: key('Space'), text: 'Jump through the window', press: 'jump' } : null;
  }

  /** What could be explained right now, most important first. dist = metres to Sahur. */
  tips(S, me, t, seeking, dist) {
    const list = [], add = (id, when) => { if (when) list.push({ id, text: TIPS[id] }); };
    add('look', this.input.lockRefused && !this.input.touch && !this.input.dragged);
    if (me.role === 'seeker') {
      add('swing', true);
      add('call', t - S.phaseStart > 9000 && t >= me.callReadyAt);
    } else if (me.spot < 0 && !seeking) {
      add('board', this.opening && !this.opening.pry && !this.opening.blocked && me.planks > 0 && this.hasMoved);
    } else if (me.spot < 0) {
      add('taunt', dist > 5 && dist < TAUNT.radius && t >= me.tauntReadyAt);
      add('crouch', dist < 16 && !this.actor.crouch);
      add('decoy', me.decoys > 0);
    }
    return list;
  }

  /** The free hiding places worth pointing out, with their distance. */
  nearSpots(S, me, t) {
    const [count, reach] = MARKERS[S.phase] ?? [0, 0], a = this.actor, taken = new Set(S.players.map(p => p.spot));
    if (t < me.noSpotUntil) return [];
    return this.level.spots.map(s => ({ s, d: Math.hypot(s.x - a.x, s.z - a.z), reach }))
      .filter(({ s, d }) => d < reach && !taken.has(s.id) && !this.isBroken(this.spotPiece.get(s.id))).sort((p, q) => p.d - q.d).slice(0, count);
  }

  /** On every frame: whatever on the screen is tied to a place in the world. */
  follow(t) {
    const { w, h, point: v } = this, eye = this.camera.position, bearing = p => angDiff(this.rig.yaw, Math.atan2(-(p.x - eye.x), -(p.z - eye.z)));
    this.hud.updateMarkers(this.guides.flatMap(({ s, d, reach }) => {
      v.set(s.x, s.box.y1 + 0.35, s.z).project(this.camera);
      if (v.z > 1 || Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.9) return [];
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
      if (y < 170 && Math.abs(x - w / 2) < 140) return [];                           // that is where the clock is
      return { icon: s.type, x, y, size: clamp(1.15 - d / 20, 0.5, 1), alpha: clamp(1.5 - d / reach, 0.6, 1) };
    }));
    if (this.pings.some(p => p.until <= t)) this.pings = this.pings.filter(p => p.until > t);
    const pointers = this.pings.map(p => ({ id: p.id, kind: p.kind, color: p.color, alpha: clamp((p.until - t) / 500, 0, 1), angle: bearing(p) }));
    if (this.waveFrom) pointers.push({ id: 'slam', kind: 'slam', color: CORAL, alpha: 1, angle: bearing(this.waveFrom) });
    this.hud.updatePointers(pointers.filter(p => Math.abs(p.angle) > 0.5));           // what is ahead already has its ring in the world
  }

  /** jump = now is the moment to do so. */
  abilities(S, me, t, seeking, spot, jump) {
    const cool = (readyAt, total) => ({ ready: clamp(1 - (readyAt - t) / total, 0, 1), left: readyAt - t }), always = { ready: 1, left: 0 }, { touch } = this.input;
    if (me.role === 'seeker') return [
      { id: 'swing', slot: 'primary', icon: 'bat', label: touch ? 'Bat' : 'Swing', key: 'Click', press: 'primary', ...cool(Math.max(me.swingReadyAt, this.swing.readyAt), SWING.cooldownMs) },
      { id: 'call', slot: 's4', icon: 'call', label: 'Knock', key: 'Q', press: 'ability', ...cool(me.callReadyAt, CALL.cooldownMs) },
      { id: 'slam', slot: 's5', icon: 'slam', label: 'Slam', press: 'slam', touchOnly: true, ready: me.ult, left: 0, charged: me.ult >= 1 && !me.slamAt },
      { id: 'jump', slot: 's3', icon: 'jump', label: 'Jump', press: 'jump', touchOnly: true, ...always },
    ];
    const { job } = this.boarding, door = this.target?.kind === 'door', use = spot ? ['exit', 'Get out'] : door ? ['door', this.world.doors[this.target.id] ? 'Close' : 'Open'] : ['hide', 'Hide'];
    return [
      { id: 'use', slot: 'primary', icon: use[0], label: use[1], press: 'interact', touchOnly: true, idle: !spot && !this.target, ...always },
      { id: 'jump', slot: 's3', icon: 'jump', label: 'Jump', key: 'Space', press: 'jump', used: !!spot, charged: jump, ...always },
      { id: 'crouch', slot: 's4', icon: 'crouch', label: 'Sneak', key: 'C', press: 'crouch', used: !!spot, on: !spot && this.actor.crouch, ...always },
      { id: 'board', slot: 's5', icon: 'planks', label: touch ? 'Planks' : 'Board up', key: 'B', hold: 'board', count: me.planks, used: !!spot || !(me.planks || this.opening?.pry), on: !!job, idle: !this.opening || !!this.opening.blocked, ready: job ? boardProgress(job, t) : 1, left: 0 },
      { id: 'taunt', slot: 's1', icon: 'taunt', label: 'Taunt', key: 'Q', press: 'ability', used: !seeking, ...cool(me.tauntReadyAt, TAUNT.cooldownMs) },
      { id: 'decoy', slot: 's2', icon: 'clock', label: 'Alarm', key: 'F', press: 'decoy', used: !seeking || me.decoys < 1 || !!spot, ...always },
    ];
  }
}
