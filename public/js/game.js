// The playable client: turns snapshots into a 3D scene, predicts the local player, and feeds camera, HUD and audio.
import * as THREE from '../vendor/three.module.min.js';
import {
  PHASE, SWING, CALL, TAUNT, FINAL, SCORE, SLAM, BOARD, INTERP_MS, ROLE, PLAYER_COLORS, STOREY_H, WALL_H, storeyAt, ears, angDiff, clamp, fwd,
} from './shared/constants.js';
import { getBreakables, getOpenings, panesBetween } from './shared/breakables.js';
import { makeWorld, applyChange, createActor, stepActor, shoveDoors, lineOfSight, raycast, floorAt, floorUnder } from './shared/physics.js';
import { ITEM, JOB, boxDistance, callRest, getBoxes, goalFor, isFloored, isGun, isTrap } from './shared/arms.js';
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
import { Hands, jobProgress } from './ui/hands.js';
import { boardsAhead, findOpening } from './ui/target.js';
import { Arsenal } from './ui/arsenal.js';
import { Fight, iconOf } from './ui/fight.js';
import { assist, swingAim, swingTurn } from './ui/aim.js';
import { FloorSign, floorDiff, floorMask, floorName, indoors, railAhead, route, sameFloor, stairPins } from './ui/floors.js';
import { buzz, watchBattery } from './ui/device.js';
import { ITEM_TEXT, SPOT_NAMES, tipText, walkingThumb } from './ui/copy.js';
import { prepareLevel } from './levels.js';
import { Tremor } from './tremor.js';
import { Tap } from './tap.js';

const STEP = 1 / 60, HUD_MS = 45;            // physics step; how often texts and buttons are brought up to date
const BUILD_STEPS = 600;                      // of buildWorldAsync, for the loading bar
const CORAL = '#ff3d9a', HONEY = '#ffe11a', TEAL = '#17dccb';
const PORTRAIT_WIDE = 1.6;                   // how much wider an upright phone sees the title and the lobby
const CAUGHT_SHOW_MS = 2600;                 // how long a caught kid stays visible, and how long their own camera lingers
const STAIRS_MS = 20000;                   // Sahur is shown the stairs for this long
const LEAP_MS = 330;                       // somebody who gets out of his hiding place because of the wave jumps by himself this long before it arrives
const JUMP_CUE_MS = 650;                     // the jump prompt opens this long before the shock wave arrives (a jump clears it for 680 ms)
const WAVE_MS = SLAM.radius / SLAM.speed * 1000;
const MARKERS = { [PHASE.HIDING]: [3, 14], [PHASE.SEEKING]: [2, 8] };        // how many free hiding places are pointed out, how far away
const RESULTS_DELAY_MS = 1800;
const SLOWEST = 0.4;                         // seconds a frame may take before walking gets slower, too
const STAY_MS = 600;
const TURNED_MS = 350;                       // the body faces where he has tapped, not where the camera looks
const LEFT_SHOWN_MS = 2500, LEFT_NEAR = 1.6;  // how long Tung Tung sees how many blows a wall still takes, and how near (metres) to where he struck that place is
const PING_SHOW_MS = 2600;
const GLIDE = 11;                            // feet glide over treads, see CameraRig.ground
const HARD = 2.5, CRASH = 6.4;               // m/s: a landing one hears, and one after falling a floor
const FULL_FIGURE = 8;                       // metres up to which kids have all their triangles
const PHONE_TRIS = 112000, PHONE_CALLS = 85, KID_TRIS = [4530, 1300];      // on phones only as many of them as fit into this many triangles a frame; what one costs close by and far away
const OVERHEAD = 8, ABOVE_EVERY_MS = 20000;  // metres within which steps upstairs are heard in the ceiling
const PING_COLOR = { step: TEAL, land: TEAL, cough: HONEY, rustle: HONEY, hammer: HONEY, crash: HONEY, loot: HONEY, yell: HONEY, taunt: CORAL, decoy: CORAL, ping: CORAL, shot: CORAL, boom: CORAL, snap: CORAL };
const THROUGH_BLINDFOLD = new Set(['loot', 'hammer']);      // what he hears of the kids while they get ready
const TAG_FAR = { low: 12, high: 24 }, TAGS = { low: 3, high: 9 };      // metres up to which kids have their names over their heads, and how many of them: each is a draw call
const AT_LENS = 0.75;                        // metres: another kid's head that near to the lens is not drawn
const SEE_THROUGH = 0.5;                     // how much of the own kid fades while a trap is about to go down behind him
const BOX_GUIDE = 12;                        // metres: how far away the nearest piece of furniture is pointed out before the first search
const HIDE_SOON_MS = 10000;                  // of GET READY: from now on hiding places are pointed out instead
const within = (v, a, b) => v > a && v < b;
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
    this.coach = new Coach(settings.taught, saveSettings);
    this.sign = new FloorSign();             // which floor this player is on
    this.hands = new Hands((...action) => this.session.action(...action));
    this.arsenal = new Arsenal((...action) => this.session.action(...action));
    this.fight = new Fight(this, THREE, { still: reducedMotion });
    this.point = new THREE.Vector3();
    this.tap = new Tap(this);
    this.tremor = new Tremor(this); this.bent = new THREE.Vector3();      // the house that gives way: noise and words; how far the picture has sunk here
    this.clock = 0;                          // ms of rendering time, drives idle animation
    this.resetPlay();
    const open = audio.route.bind(audio);
    audio.route = (ear, at) => (this.world ? route(this.world, ear, at) : open(ear, at));
    input.on('press', name => this.press(name));
    input.on('finger', f => this.tap.finger(f));
    input.on('tap', f => this.tap.tap(f));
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
    this.charged = false;
    this.stayUntil = 0;                      // a second press of E right after a knock must not throw one out of the hiding place
    this.part = null; this.away = false;     // { seed, role } of this player in the running round; whether the round went on without them
    this.offset = { x: 0, y: 0, z: 0 };      // smooths host corrections out
    this.jumpQueued = false;
    this.hands.reset(); this.arsenal.reset(); this.fight.reset(); this.tap.reset();
    this.push = 0;                           // 0..1 how far he is told to walk
    this.turned = null;                      // { yaw, until }: he faces there for a moment, wherever the camera looks
    this.struck = null;                      // { x, y, z, piece, until }: where Tung Tung has last hit a wall or a floor
    this.opening = null;                     // the door or window B would put planks on, or the job under way, see findOpening
    this.works = new Map();                  // player id -> { kind: 'board' | 'search', id, at, pry }: everybody who has his hands full right now
    this.doorGuess = new Map();              // door id -> { open, until }: doors react before the host confirms
    this.pings = [];
    this.endedAt = -1;                       // the round this player has ended by himself, see mayEnd
    this.watch = null;                       // id of the player a spectator follows
    this.tauntAt = new Map();
    this.callShown = null; this.lastTick = 0; this.finalShown = false;
    this.showScores = false;
    this.hudAt = 0; this.guides = []; this.waveFrom = null;            // see showHud and follow
    this.waveBuzz = 0;
    this.signs = []; this.focus = null; this.rail = false; this.surface = null; this.aboveAt = 0;
    this.sign.reset();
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
      this.fight.dispose();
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
      this.windowPiece = new Map(level.windows.map(w => [w, this.pieces.find(b => b.kind === 'window' && b.storey === w.storey && Math.hypot(b.x - w.x, b.z - w.z) < 0.1)?.id ?? -1]));
      this.boardsKey = ''; this.damageFrom = null; this.firstRuin = true;
      this.rig.windows = level.windows;
      this.fx.ground = (x, y, z) => floorUnder(this.world, x, y + 0.05, z, 0.05);
      this.fx.setFloors(floorMask(level));
      this.stage = findStage(level, this.world);
      this.loadedSeed = seed;
      this.loadedQuality = this.quality;
      this.rebuild = false;
      this.view = view;
      this.tremor.watch(view);
      await step(0.8);
      this.fight.build(view, this.fx, this.quality);
      const extra = { lightGrid: view.lightGrid, quality: this.quality, name: '', color: PLAYER_COLORS[0], floors: this.fx.floors, fx: this.fx };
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
    this.input.role = this.me?.role === 'seeker' ? 'seeker' : 'hider';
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
    this.rig.drift({ x: stage.camera.x + fx * close, y: stage.camera.y, z: stage.camera.z + fz * close }, { x: stage.sahur.x, y: S ? 1.15 : 1.5, z: stage.sahur.z }, t, dt);
    // the menus cover the left (or, on phones, the lower or the upper part), so the picture is shifted the other way
    if (!portrait) { const flat = h <= 520; camera.setViewOffset(w, h, -w * (S ? flat ? 0.17 : 0.1 : flat ? 0.31 : 0.2), 0, w, h); }
    else { const W = w / PORTRAIT_WIDE, H = h / PORTRAIT_WIDE; camera.setViewOffset(W, H, (W - w) / 2 - (small && !S ? w * 0.3 : 0), (H - h) / 2 + h * (S ? -0.13 : small ? 0.29 : 0.24) - (S || small ? 0 : this.notch), w, h); }      // and wider, for all of them
    this.view.update(dt, t, { doors: this.world.doors, camera, focus: { ...stage.sahur, y: 0 } });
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
    if (S.phase === PHASE.LOBBY) { this.clearChars(); this.hud.reset(); this.fight.reset(); this.tremor.reset(); this.actor = null; }
    if (S.phase === PHASE.HIDING) {
      hud.reset(); this.fight.reset(); this.tremor.reset(); this.hands.reset(); this.arsenal.reset(); this.tap.reset();
      this.aimView();
      Object.assign(this, { pings: [], watch: null, watched: null, finalShown: false, callShown: null, spawnYaw: true, lastTick: 0, hudAt: 0 });
      if (role !== 'none') this.voice.say(role === 'seeker' ? 'count' : 'ready', me.color);
      this.doorGuess.clear(); this.tauntAt.clear();
      this.swing = { at: 0, readyAt: 0 };
      this.slamAt = this.stayUntil = this.leapOver = 0; this.away = false; this.charged = false; this.knocked = null; this.hasMoved = false;
      if (role === 'hider') hud.roleCard(role, me.color, this.kidsOf(S)); else if (role === 'none') hud.banner('A round is *running*', 'You are watching. You join in when the next one starts.', { ms: 4500 });
    }
    if (S.phase === PHASE.SEEKING && !first) {
      hud.hideCard();
      if (role === 'seeker') hud.banner('Go and *bonk* them', this.input.touch ? `${walkingThumb(this.settings.lefty)} walks. Tap what you want to smack.` : 'W A S D to move, Shift to run.');
      else if (role === 'hider') hud.banner('Tung Tung is *coming*', 'Weapons free. Mom refilled the drawers.', { alarm: true });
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

  kidsOf(S) { return S.wood.kids || S.players.filter(p => p.role === 'hider').length; }

  // ---- one frame of a round -------------------------------------------------------------------

  play(S, dt, real) {
    const t = this.session.now(), rt = t - INTERP_MS, me = S.players.find(p => p.id === this.session.selfId) ?? null;
    const role = me?.role ?? 'none', alive = !!me && role !== 'none' && me.status === 'alive';
    const blind = role === 'seeker' && S.phase === PHASE.HIDING;
    const final = S.phase === PHASE.SEEKING && S.phaseEnd - t <= FINAL.lastMs;
    Object.assign(this, { now: t, me, alive, blind, final });
    this.syncDoors(S, t);
    this.syncRuin(S);
    this.fight.openBoxes(S);
    if (me) this.arsenal.sync(me, t);
    if (me && role !== 'none') this.predict(S, me, t, real);
    this.noteAway(S, role);
    this.works = new Map(S.players.flatMap(p => {
      const work = p === me ? this.hands.job : p.status !== 'alive' || !p.job ? null : p.job === JOB.BOARD ? { kind: 'board', id: p.jobId, at: p.jobAt, pry: S.boards[p.jobId] > 0 } : { kind: 'search', id: p.jobId, at: p.jobAt, pry: false };
      return work ? [[p.id, work]] : [];
    }));
    this.fight.watchShots(S, me, t);
    const seekerPos = this.drawPlayers(S, me, t, rt, dt, blind);
    this.events(S, me, t);
    const focus = this.view3d(S, me, alive, t, rt, dt), { x: sx, y: sy, z: sz } = this.tremor.at(focus.x, focus.y, focus.z);
    this.camera.position.add(this.bent.set(sx, sy, sz));                                  // he stands on a floor that hangs through
    this.focus = focus;
    this.tap.look(S); this.tap.frame(S, dt);
    this.sortFigures();
    const building = [...this.works.values()].filter(w => w.kind === 'board').map(w => [w.id, w.pry ? 1 - jobProgress(w, t) : jobProgress(w, t)]);
    const searching = [...this.works.values()].filter(w => w.kind === 'search').map(w => [w.id, jobProgress(w, t)]);
    this.view.update(dt, this.clock, { doors: this.world.doors, camera: this.camera, focus, building, searching });
    // what the house hides from here need not be drawn; only known once the view has looked
    const lens = this.camera.position, atLens = (x, y, z) => Math.hypot(x - lens.x, y + 1.1 - lens.y, z - lens.z) < AT_LENS;                  // a friend's cap must not fill the picture
    for (const [id, { char, key, x, y, z }] of this.chars) if (char.group.visible && id !== me?.id && (!this.view.sees(x, y + 0.9, z) || key[0] === 'h' && atLens(x, y, z))) char.group.visible = false;
    this.fight.draw(S, me, alive, t, dt);
    if (S.slam) {                                                                        // on every frame, so that the ring stays where the wave is
      const { x, y, z, at } = S.slam;
      this.fx.slam(x, y, z, this.clock - (t - at), indoors(this.level, x, y, z));
      this.view.slam({ x, y, z, storey: storeyAt(y), age: (t - at) / 1000 });
    }
    this.fx.update(dt, this.clock, this.camera);
    this.hearAt({ x: focus.x, y: focus.y + 0.95, z: focus.z });
    this.tremor.update(dt, { S, me, alive, focus, t });
    const danger = role === 'hider' && alive && S.phase === PHASE.SEEKING && seekerPos && !this.fight.isHarmless(S, t) ? clamp(1 - (ears(seekerPos, this.actor) - 2) / 12, 0, 1) : 0;
    this.audio.update({ outdoors: this.outdoors(focus) ? 1 : 0.15, danger, final, charge: role === 'seeker' && this.input.enabled ? me.ult : 0 });
    this.callBeats(S, t);
    if (this.clock - this.hudAt > HUD_MS) { this.hudAt = this.clock; this.showHud(S, me, alive, t, danger, final, blind, seekerPos && me ? { d: ears(seekerPos, focus), flat: Math.hypot(seekerPos.x - focus.x, seekerPos.z - focus.z), dl: floorDiff(focus, seekerPos) } : { d: 99, flat: 99, dl: 0 }); }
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

  /** What is left of the house: bodies, pictures and boards follow the list of blows in every snapshot. The wave's own noise is made here. */
  syncRuin(S) {
    if (S === this.damageFrom) return;
    this.damageFrom = S;
    const { ruin } = this.world, change = ruin.sync(S.log), { slam } = S, wave = !!slam && this.now - slam.at < 1600;
    if (this.firstRuin) { change.fresh = true; this.firstRuin = false; }                // whoever joins late finds it as it is, nothing flies about
    if (change.touched.size || change.fresh || change.snapped.length || change.fallen.length) this.showRuin(change, wave);
    const boardsKey = S.boards.join('');
    if (boardsKey === this.boardsKey) return;
    const pried = S.events.some(e => e.type === 'boardOff' && this.boardsKey[e.op] > 0 && !S.boards[e.op]), seeker = S.players.find(p => p.role === 'seeker'), from = wave ? slam : seeker;
    this.boardsKey = boardsKey;
    this.world.boards = S.boards;
    this.view.setBoards(S.boards, pried || !from ? null : { x: from.x, y: from.y, z: from.z });
  }
  showRuin(change, wave) {
    const { ruin } = this.world, hurt = [...change.touched].map(id => this.pieces[id]);
    applyChange(this.world, change);
    if (wave && !change.fresh) for (const b of hurt.filter(b => b.kind !== 'rail' && Math.random() < 0.5).slice(0, 2)) this.audio.play('smash', { at: { x: b.x, y: b.y, z: b.z }, kind: b.kind, gain: 0.55, range: 30 });
    if (change.fresh || hurt.some(b => b.kind === 'window')) this.rig.windows = this.level.windows.filter(w => !ruin.isGone(this.windowPiece.get(w)));
    if (change.fresh || hurt.some(b => b.kind === 'slab')) this.fx.setFloors(floorMask(this.level, ruin));
    this.view.setRuin(ruin, change);
    if (change.snapped.length || hurt.some(b => b.kind === 'slab')) this.fx.sweep((x, y, z) => floorUnder(this.world, x, y + 0.1, z, 0.05) > y - 0.2);
    if (this.view.boxBroken) for (const b of hurt) if (b.prop >= 0 && ruin.isGone(b.id)) this.view.boxBroken(b.prop);
  }
  isBroken(piece) { return this.world.ruin.isGone(piece); }

  /** Local movement at a fixed rate, corrected whenever the host starts a new epoch. */
  predict(S, me, t, dt) {
    const role = me.role;
    if (!this.actor || this.actor.role !== role || this.ep !== me.ep) {
      const old = this.actor && this.actor.role === role && !this.spawnYaw ? this.shown : null;
      const stamina = this.spawnYaw ? 1 : this.actor?.stamina ?? 1;
      if (!this.actor || this.actor.role !== role) this.actor = createActor(role, me.x, me.z, me.yaw);
      Object.assign(this.actor, { x: me.x, y: me.y, z: me.z, vx: 0, vy: 0, vz: 0, grounded: me.y - floorUnder(this.world, me.x, me.y + 0.02, me.z, ROLE[role].radius) < 0.02, stamina });
      this.prev = { x: me.x, y: me.y, z: me.z };
      this.acc = 0;
      this.ep = me.ep;
      const gap = old ? Math.hypot(old.x - me.x, old.y - me.y, old.z - me.z) : 9;
      this.offset = gap < 2 && me.spot < 0 ? { x: old.x - me.x, y: old.y - me.y, z: old.z - me.z } : { x: 0, y: 0, z: 0 };
      if (this.spawnYaw) { this.input.yaw = (role === 'hider' && S.phase === PHASE.HIDING ? this.firstLook(S, me) : null) ?? me.yaw; this.input.pitch = role === 'hider' ? -0.12 : -0.05; this.spawnYaw = false; this.rig.cut(); }
      const spot = this.level.spots[me.spot];
      if (spot && spot.id !== this.lastSpot) { this.input.yaw = Math.atan2(-(spot.exit.x - spot.x), -(spot.exit.z - spot.z)); this.input.pitch = 0; }
      this.lastSpot = me.spot;
    }
    const a = this.actor;
    if (this.input.device !== 'mouse') this.help(S, me, t, dt);
    const input = this.input.read();
    this.fight.throwOwn(S, me, a, t);
    this.push = Math.hypot(input.mx, input.mz);
    if (role === 'hider') this.work(S, me, t); else this.opening = null;
    if (input.use && this.alive) { if (role === 'hider') this.fight.use(S, me, t, false); else if (S.phase === PHASE.SEEKING) this.doSwing(t); }        // held down
    const mods = moveMods(S, { ...me, job: this.hands.job ? 1 : 0, stunUntil: this.fight.stunnedUntil(me), swingAt: Math.max(me.swingAt, this.swing.at), slamAt: me.slamAt || this.slamAt }, t);
    if (me.slamAt || t - this.slamAt > 1000) this.slamAt = 0;
    this.hasMoved ||= this.push > 0.1;
    if (S.phase === PHASE.RESULTS && this.clock - this.resultsAt > RESULTS_DELAY_MS) mods.frozen = true;
    if (this.leapOver && me.spot < 0) { const wave = this.waveFor(S, me, t); if (wave?.at !== this.leapOver) this.leapOver = 0; else if (wave.arrives <= LEAP_MS && a.grounded) { this.leapOver = 0; this.jumpQueued = true; } }
    if (this.jumpQueued) input.jump = true;
    this.acc = Math.min(this.acc + dt, SLOWEST + STEP);
    while (this.acc >= STEP) {
      Object.assign(this.prev, { x: a.x, y: a.y, z: a.z });
      if (role === 'seeker' && !mods.frozen && S.phase === PHASE.SEEKING) this.shove(a, input);
      stepActor(this.world, a, input, STEP, mods);
      this.jumpQueued = false;
      this.acc -= STEP;
      if (a.jumped) this.audio.play('jump', { gain: role === 'seeker' ? 0.4 : 0.8 });
      if (a.landed > HARD) this.touchDown(a);
    }
    const k = this.acc / STEP, fade = Math.exp(-dt * 14), o = this.offset;
    o.x *= fade; o.y *= fade; o.z *= fade;
    this.shown = { x: this.prev.x + (a.x - this.prev.x) * k + o.x, y: Math.max(0, this.prev.y + (a.y - this.prev.y) * k + o.y), z: this.prev.z + (a.z - this.prev.z) * k + o.z, crouch: a.crouch, air: !a.grounded };
    this.session.send({ ep: this.ep, x: a.x, y: a.y, z: a.z, yaw: this.facing ?? a.yaw + (t - this.swing.at < SWING.windupMs + SWING.activeMs ? this.swing.turn ?? 0 : 0), pitch: a.pitch, crouch: a.crouch, sprint: a.sprinting, air: !a.grounded, moving: a.moving && !mods.frozen });
  }

  /** Tung Tung runs shut doors open, and sees that before the host has said so. */
  shove(a, input) {
    const s = Math.sin(input.yaw), c = Math.cos(input.yaw), go = Math.hypot(input.mx, input.mz) > 0.1, dx = go ? input.mx * c - input.mz * s : 0, dz = go ? -input.mx * s - input.mz * c : 0;
    for (const id of shoveDoors(this.world, a, dx, dz)) {
      const known = this.shoved?.id === id && this.now < this.shoved.until; this.shoved = { id, until: this.now + 1000 }; this.ownDoor = { id, until: this.now + 1500 };
      this.doorGuess.set(id, { open: true, until: this.now + 1000 }); if (known) continue;
      const d = this.level.doors[id]; this.view.doorBang(id); this.audio.play('bang', { at: { x: d.x, y: d.y + 1, z: d.z }, gain: 0.9 }); this.rig.shake(0.12); buzz('knock', this.settings);
    }
  }

  /** Back on the ground: one hears a jump, and one feels it in the knees after falling through the ceiling. */
  touchDown(a) {
    const crash = a.landed > CRASH;
    this.audio.play(crash ? 'crash' : 'land', { gain: Math.min(1, a.landed / 6), heavy: crash });
    this.fx.dust(a.x, a.y, a.z, crash ? 4 : 1);
    if (crash) { this.rig.shake(0.3, 0.12); buzz('smash', this.settings); }
  }

  /** A little help for thumbs. On a gamepad the view gets stickier near Tung Tung; on glass it follows kids he can see. */
  help(S, me, t, dt) {
    const { input } = this;
    if (me.role === 'hider') { input.grip = input.device === 'pad' ? this.fight.steadyHand(S, t) : 1; return; }
    if (!input.touch || S.phase !== PHASE.SEEKING || t < this.swing.at - 1) { input.grip = 1; return; }
    const eye = { x: this.actor.x, y: this.actor.y + 1.6, z: this.actor.z };
    const kids = S.players.filter(p => p.role === 'hider' && p.status === 'alive' && p.spot < 0).map(p => this.chars.get(p.id)).filter(rec => rec?.char.group.visible && sameFloor(rec, this.actor) && Math.hypot(rec.x - eye.x, rec.z - eye.z) < 8 && lineOfSight(this.world, eye, { x: rec.x, y: rec.y + 0.7, z: rec.z }));
    const { slow, turn } = assist({ x: eye.x, y: this.actor.y, z: eye.z, yaw: input.yaw }, kids, { dt, steering: !!input.stick || input.looks.size > 0 });
    input.grip = slow;
    input.yaw += turn;
  }

  /** What his hands are busy with: searching, nailing up, pulling off. */
  work(S, me, t) {
    const a = this.actor, { hands } = this, able = this.alive && S.phase !== PHASE.RESULTS && me.spot < 0 && t >= this.fight.stunnedUntil(me);
    this.opening = able ? findOpening(this.world, this.openings, a, this.input.yaw, this.others(S, me)) : null;
    const what = hands.step({ t, me, S, move: this.push, able, grounded: a.grounded, blocked: hands.job?.kind === 'board' && this.opening?.o.index === hands.job.id && !!this.opening.blocked });
    if (what === 'start') {
      const { job } = hands, door = job.kind === 'board' && !job.pry ? this.openings[job.id].door : -1;
      if (door >= 0 && this.world.doors[door] && !this.isBroken(this.doorPiece.get(door))) this.guessDoor(door, false);
      if (job.kind === 'search') { this.audio.play('rummage', { gain: 0.7 }); buzz('tap', this.settings); this.hud.hideCard(); }
      this.hud.endFind();
    }
    if (what === 'knock') { this.audio.play('hammer', { gain: 0.8 }); this.rig.shake(0.05); buzz('knock', this.settings); }
    if (what === 'done' && hands.last.kind === 'board') { this.coach.learned('board'); if (!hands.last.pry) this.tap.nailedUp(hands.last.id); }
  }
  others(S, me) { return S.players.filter(p => p !== me && p.status === 'alive' && p.spot < 0); }
  /** Can he do nothing right now: knocked over, stuck, dazed, in the middle of a slam? */
  isStunned(S, me, t) { return me.role === 'seeker' ? !!this.slamAt || moveMods(S, me, t).frozen : t < this.fight.stunnedUntil(me); }
  /** His body turns there for a moment; the camera does not. */
  turnTo(yaw, t) { this.turned = { yaw, until: t + TURNED_MS }; }
  /** The yaw he was turned to, or null. */
  get facing() { return this.turned && this.now < this.turned.until ? this.turned.yaw : null; }

  // ---- characters --------------------------------------------------------------------------------

  /** The figure of a player, or null: only one is made per frame, because that takes a moment. */
  char(p) {
    const key = `${p.role === 'seeker' ? 's' : `h${p.color}`}:${p.name}`;
    let rec = this.chars.get(p.id);
    if (rec?.key === key) return rec;
    if (this.newChar) return null;
    this.newChar = true;
    if (rec) this.dropChar(p.id);
    const opts = { lightGrid: this.view.lightGrid, quality: this.quality, name: p.name, color: PLAYER_COLORS[p.color], floors: this.fx.floors, fx: this.fx };
    const char = p.role === 'seeker' ? createSeeker(THREE, opts) : createHider(THREE, opts);
    this.scene.add(char.group);
    rec = { char, key, x: p.x, y: p.y, z: p.z, speed: 0, stride: 0, bodyYaw: p.yaw, phase: this.chars.size * 777, seen: 0 };
    this.chars.set(p.id, rec);
    return rec;
  }
  dropChar(id) { const rec = this.chars.get(id); if (!rec) return; this.scene.remove(rec.char.group); rec.char.dispose(); this.chars.delete(id); this.fight.arms?.drop(id); }
  clearChars() { for (const id of [...this.chars.keys()]) this.dropChar(id); }
  pruneChars(keep) { for (const id of [...this.chars.keys()]) if (!keep.has(id)) this.dropChar(id); }

  pose(p, extra) {
    return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, speed: p.speed, crouch: false, air: false, sprint: false, swingT: -1, slamT: -1, caughtT: -1, board: -1, pry: false, ult: 0, stun: false, taunt: -1, final: false, blindfold: false, call: -1, alpha: 1, t: this.clock, view: this.rig.yaw, held: 0, kick: -1, search: 0, tumble: 0, ...extra };
  }

  /** Poses everyone who may be seen from here. Returns where Sahur is, for the danger meter. */
  drawPlayers(S, me, t, rt, dt, blind) {
    let seekerPos = null;
    this.pruneChars(new Set(S.players.filter(p => p.role !== 'none').map(p => p.id)));
    for (const p of S.players) {
      if (p.role === 'none') continue;
      const mine = p === me, at = mine && this.shown && p.status === 'alive' ? { ...p, ...this.shown, yaw: this.facing ?? this.input.yaw, pitch: this.input.pitch, sprint: this.actor.sprinting, air: !this.actor.grounded, moving: this.actor.moving } : this.history.sample(p.id, rt);
      if (!at) continue;
      if (p.role === 'seeker') seekerPos = at;
      const rec = this.char(p), caughtT = p.status === 'caught' ? t - p.caughtAt : -1;
      if (!rec) continue;
      // Sahur's screen never contains hidden kids, nor anybody at all while he is counting.
      const show = p.status !== 'spectating' && at.spot < 0 && p.spot < 0 && caughtT < CAUGHT_SHOW_MS && !(blind && !mine);
      rec.char.group.visible = show;
      if (rec.char.nameTag) rec.char.nameTag.visible = !mine && me?.role !== 'seeker' && p.id !== this.watch && within(Math.hypot(at.x - this.camera.position.x, at.y + 1 - this.camera.position.y, at.z - this.camera.position.z), 2.6, TAG_FAR[this.quality]);
      const dx = at.x - rec.x, dz = at.z - rec.z, moved = Math.hypot(dx, dz), jumped = moved > 1.5;
      const stairs = show && !at.air && !jumped && Math.abs(at.y - rec.y) < 0.75, y = stairs ? rec.y + (at.y - rec.y) * Math.min(1, dt * GLIDE) : at.y;      // no hopping from tread to tread
      Object.assign(rec, { x: at.x, y, z: at.z });
      if (!show) { rec.speed = rec.stride = 0; this.fight.posed(S, p, rec, t); continue; }
      rec.speed += ((jumped ? 0 : moved / dt) - rec.speed) * Math.min(1, dt * 14);
      const work = this.works.get(p.id), seeks = p.role === 'seeker';
      this.turnBody(rec, p.role, at, dx, dz, dt, work && (work.kind === 'board' ? this.openings : getBoxes(this.level))[work.id], !seeks && this.fight.faces(rec, p, me, at, t));
      this.footstep(rec, p, at, jumped ? 0 : moved, mine);
      const swingAt = mine ? Math.max(this.swing.at, p.swingAt) : p.swingAt, swingT = (mine ? t : rt) - swingAt;
      const q = this.tremor.at(at.x, y, at.z);
      rec.char.update(dt, this.pose({ x: at.x + q.x, y: y + q.y, z: at.z + q.z, yaw: rec.bodyYaw, pitch: at.pitch, speed: rec.speed }, {
        crouch: at.crouch, air: at.air, sprint: at.sprint, caughtT, t: this.clock + rec.phase, lens: mine ? this.camera.position : null,
        swingT: swingAt > 0 && swingT >= 0 && swingT < 1000 ? swingT : -1,
        // he is rooted while he slams, and hammering has to match its noise: neither is drawn in the past
        slamT: p.role === 'seeker' && (p.slamAt || (mine && this.slamAt)) ? Math.max(0, t - (p.slamAt || this.slamAt)) : -1,
        board: work?.kind === 'board' ? Math.max(0, t - work.at) : -1, pry: !!work?.pry, search: work?.kind === 'search' ? Math.max(0.001, jobProgress(work, t)) : 0, stun: false, ult: p.ult,
        taunt: this.tauntAt.has(p.id) ? t - this.tauntAt.get(p.id) : -1, final: this.final, blindfold: p.role === 'seeker' && S.phase === PHASE.HIDING,
        call: S.call?.by === p.id && t - S.call.at < 2400 ? Math.max(0, t - S.call.at) : -1,
        alpha: caughtT > 0 ? clamp((CAUGHT_SHOW_MS - caughtT) / 700, 0, 1) : !mine || seeks ? 1 : !rec.warm ? (rec.warm = 0.99) : 1 - SEE_THROUGH * (this.rig.firstPerson ? 0 : Math.max(this.rig.plan, this.rig.level * Math.hypot(...this.rig.slope))),      // glassy while he looks where the trap goes, or aims up or down the stairs; the first frame gets that shader ready
        ...(seeks ? this.fight.poseSeeker(S, at, t) : this.fight.poseKid(p, rec, me, at, t)),
      }));
      this.fight.posed(S, p, rec, t);
    }
    return seekerPos;
  }

  /** Sahur always faces where he looks. Kids turn towards what they are busy with, where they aim or where they run, and to the view direction when standing. */
  turnBody(rec, role, at, dx, dz, dt, place, aims) {
    if (role === 'seeker') { rec.bodyYaw = at.yaw; return; }
    const want = place ? Math.atan2(-(place.x - at.x), -(place.z - at.z)) : aims ? at.yaw : rec.speed > 0.6 && at.moving ? Math.atan2(-dx, -dz) : angDiff(at.yaw, rec.bodyYaw) ** 2 > 1 ? at.yaw : rec.bodyYaw;
    rec.bodyYaw += angDiff(want, rec.bodyYaw) * Math.min(1, dt * (aims ? 24 : 13));
  }

  /** Kids close by are drawn with all their detail and, on a phone, only they have names. */
  sortFigures() {
    const eye = this.camera.position, list = [];
    for (const rec of this.chars.values()) if (rec.char.setFar && rec.char.group.visible) list.push({ rec, d: Math.hypot(rec.x - eye.x, rec.y + 0.6 - eye.y, rec.z - eye.z) - (rec.char.far ? 0 : 0.7) });
    const [near, far] = KID_TRIS, rest = this.renderer.info.render.triangles - list.reduce((n, { rec }) => n + (rec.char.far ? far : near), 0);      // of the last picture without the kids
    const room = this.quality === 'low' ? Math.max(rest > PHONE_TRIS - 14000 ? 1 : 3, Math.floor((PHONE_TRIS - rest - list.length * far) / (near - far))) : Infinity;
    if (this.quality === 'low' && this.renderer.info.render.calls > PHONE_CALLS) { this.fewTags = Math.max(0, (this.clock < this.fewUntil ? this.fewTags : TAGS.low) - 1); this.fewUntil = this.clock + 3000; }
    let tags = this.clock < this.fewUntil ? this.fewTags : TAGS[this.quality];
    list.sort((a, b) => a.d - b.d).forEach(({ rec, d }, i) => { const tag = rec.char.nameTag; rec.char.setFar(d > FULL_FIGURE || i >= room); if (tag?.visible) tag.visible = tags-- > 0; });
  }

  footstep(rec, p, at, moved, mine) {
    if (at.air || p.status !== 'alive') return;
    rec.stride += moved;
    const seeker = p.role === 'seeker';
    if (rec.stride < (seeker ? 1.25 : at.sprint ? 1.05 : 0.72)) return;
    rec.stride = 0;
    if (at.crouch) return;
    const gain = seeker ? (at.sprint ? 1 : 0.7) : at.sprint ? 0.6 : 0.24;
    const from = { x: at.x, y: at.y + 0.2, z: at.z }, { ear } = this.audio, way = mine ? null : route(this.world, ear, from), flat = Math.hypot(at.x - ear.x, at.z - ear.z);
    if (way && way.floors === 1 && way.dl === 1 && flat < OVERHEAD && (seeker || at.sprint)) {                 // he walks about up there: the ceiling says so
      this.audio.play('stepAbove', { at: from, way: { ...way, floors: 0, d: 1 + flat * 0.6 }, gain: seeker ? 0.9 : 0.35, range: OVERHEAD });
      if (seeker) this.fx.sift(at.x, storeyAt(ear.y) * STOREY_H + WALL_H, at.z, at.sprint ? 6 : 4);
      return;
    }
    this.audio.play('step', { at: mine ? null : from, way, gain: mine ? gain * 0.6 : gain, range: seeker ? 20 : at.sprint ? 14 : 7, floor: floorAt(this.level, at.x, at.z, at.y), heavy: seeker });
    if (at.sprint && this.quality === 'high') this.fx.dust(at.x, at.y, at.z);
  }

  // ---- camera -------------------------------------------------------------------------------------

  /** Places the camera for whoever is being watched and returns the point the player "is" at. */
  view3d(S, me, alive, t, rt, dt) {
    const { rig, input } = this, lingering = me?.status === 'caught' && t - me.caughtAt < CAUGHT_SHOW_MS;
    if (me && me.role !== 'none' && (alive || lingering)) {
      const spot = alive ? this.level.spots[me.spot] : null;
      this.watching = null; this.watchedSpot = '';
      if (spot) { input.yaw = rig.peek(spot, input.yaw, input.pitch, dt); return { x: spot.x, y: spot.y, z: spot.z }; }
      const at = alive ? this.shown : { ...(this.history.sample(me.id, rt) ?? me), crouch: false };
      if (alive) this.lingers = false; else if (!this.lingers) { this.lingers = true; input.yaw = rig.roomiest(this.world, at, input.yaw, S.players.find(p => p.role === 'seeker')); input.pitch = -0.25; rig.fresh = true; }
      const inside = rig.follow(this.world, at, me.role, input.yaw, input.pitch, dt, { sprinting: alive && this.actor.sprinting, moving: alive && this.actor.moving, firstPerson: alive && rig.firstPerson, pull: this.windup(me, t), down: me.role === 'seeker' ? this.fight.isLying(S, t) : t < me.stunUntil && isFloored(me), falling: alive && !this.actor.grounded ? -this.actor.vy : 0, asleep: !alive, floor: alive && me.role === 'hider' ? this.fight.plans(S, me, t) : 0, aims: alive && me.role === 'hider' && isGun(this.arsenal.hand) });
      const own = this.chars.get(me.id);
      if (own && inside) own.char.group.visible = false;
      return at;
    }
    const list = this.watchable(S);
    if (!list.some(p => p.id === this.watch)) this.watch = (list.find(p => p.role === 'seeker') ?? list[0])?.id ?? null;                  // where he is something happens
    const target = list.find(p => p.id === this.watch), at = target && this.history.sample(target.id, rt);
    if (at && this.watched !== this.watch) { this.watched = this.watch; input.yaw = at.yaw; input.pitch = -0.15; rig.cut(); }
    this.watching = target ? `${target.name}${target.role === 'seeker' ? ' (Tung Tung)' : target.spot >= 0 ? ` (${SPOT_NAMES[this.level.spots[target.spot]?.type] ?? 'hidden'})` : ''}${at && storeyAt(at.y) ? `, ${floorName(this.level, at.x, at.y, at.z).toLowerCase()}` : ''}` : null;
    const spot = target && this.level.spots[target.spot];
    const seen = spot ? `${target.id}:${spot.id}` : '';
    if (seen !== this.watchedSpot) { this.watchedSpot = seen; if (spot) { input.yaw = Math.atan2(spot.x - spot.exit.x, spot.z - spot.exit.z); input.pitch = 0; } }      // begin with a look out of it
    if (spot) { input.yaw = rig.peek(spot, input.yaw, input.pitch, dt); return { x: spot.x, y: spot.y, z: spot.z }; }
    const from = at ?? this.level.seekerSpawn;
    const w = S.wood, down = target?.role === 'seeker' && this.fight.isLying(S, t), [fx, fz] = fwd(from.yaw), way = this.fight.falling?.forward ? 1.3 : -1.3, body = down ? { x: from.x + fx * way, y: from.y, z: from.z + fz * way } : from;
    if (down && this.fell !== w.falls) { input.yaw = rig.roomiest(this.world, body, input.yaw); input.pitch = -0.5; }                    // the one who watches sees him lie there, and not the wall behind
    this.fell = down ? w.falls : 0;
    rig.follow(this.world, body, target?.role ?? 'hider', input.yaw, input.pitch, dt, { firstPerson: false, asleep: down, lies: down });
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

  outdoors({ x, y, z }) { return !indoors(this.level, x, y, z); }
  hearAt(p) { Object.assign(this.audio.ear, p, { yaw: this.rig.yaw }); }

  // ---- controls ------------------------------------------------------------------------------------

  press(name) {
    const S = this.session?.snapshot;
    if (name === 'menu') return this.onMenu();
    if (!S || S.phase === PHASE.LOBBY || !this.input.enabled) return;
    if (name === 'scores') { this.showScores = true; return; }
    if (name === 'jump') return this.jump();
    if (name === 'crouch') return this.coach.learned('crouch');
    if (name === 'skip') {
      if (S.phase === PHASE.RESULTS) { if (S.leaderId === this.session.selfId && this.clock - this.resultsAt > RESULTS_DELAY_MS) this.session.action('skip'); } else if (this.mayEnd(S)) this.endRound();
      return;
    }
    if (name === 'view') { this.rig.firstPerson = !this.rig.firstPerson; this.rig.cut(); return; }
    const { me, alive } = this, t = this.now;
    if (!me) return;
    if (!alive) { if (name === 'prev' || name === 'next' || name === 'primary') this.cycleWatch(S, name === 'prev' ? -1 : 1); return; }
    if (name === 'swap' || name === 'slot1' || name === 'slot2') return this.swapHands(S, me, t);
    if (t < this.fight.stunnedUntil(me)) { if (name === 'interact' && this.callFor(S, me, t)?.open) this.answer(); return; }      // that works lying down
    const seeks = me.role === 'seeker' && S.phase === PHASE.SEEKING, hunted = me.role === 'hider' && S.phase === PHASE.SEEKING;
    if (name === 'primary' && seeks) return this.doSwing(t);
    if (name === 'primary') { if (me.role === 'hider') this.fight.use(S, me, t, true); return; }
    if (name === 'interact') return this.interact(S, me, t);
    if (name === 'board' && me.role === 'hider') return this.nail(S, me, t);
    if (name === 'ability' || name === 'slam') this.tap.stop();
    if (name === 'ability' && seeks && t >= me.callReadyAt && !S.call) { this.session.action('call'); this.coach.learned('call'); }
    if (name === 'ability' && hunted) this.taunt(S, me, t);
    if (name === 'slam' && seeks && me.ult >= 1 && !me.slamAt && !S.slam && !this.slamAt && (!S.call || S.call.done)) {              // in the middle of a swing it follows the swing, here and at the host
      this.slamAt = Math.max(t, this.swing.at + SWING.windupMs + SWING.activeMs);
      this.session.action('slam');
    }
  }
  taunt(S, me, t) { if (S.phase !== PHASE.SEEKING || t < me.tauntReadyAt) return false; this.session.action('taunt'); this.coach.learned('taunt'); return true; }
  jump() { this.dropTools(); this.tap.stop(); this.jumpQueued = true; }
  /** The other thing he carries into the hand. Where that takes a tap on its picture and there is nothing else, he is told what to tap instead. */
  swapHands(S, me, t) {
    if (me.role !== 'hider' || me.spot >= 0 || S.phase === PHASE.RESULTS) return;
    if (this.arsenal.swap(t)) { this.dropTools(); this.audio.play('swap', { gain: 0.6 }); buzz('tap', this.settings); this.coach.learned('swap'); }
    else if (this.input.touch && this.arsenal.hand && !this.arsenal.bagNow[1][0]) this.fight.refuse(isGun(this.arsenal.hand) || this.arsenal.hand === ITEM.FLASH ? 'Tap Tung Tung to shoot' : 'Tap where it should go');
  }

  /** Caught in practice, there is nobody else to wait for: the round may end right away. */
  mayEnd(S) { return this.session.mode === 'solo' && S.phase === PHASE.SEEKING && this.me?.status === 'caught'; }
  endRound() { this.endedAt = this.session.snapshot.round; this.session.transport.runner.endRound(); }

  /** Jumping, hiding and shooting come before searching and hammering. */
  dropTools() { if (this.hands.job) this.hands.stop(this.now); }

  /** ms until the bat is ready again. */
  swingLeft(t) { return Math.max(this.swing.readyAt, this.me.swingReadyAt) - t; }
  /** aim: { yaw, pitch, kind } of what was tapped (ui/tap-aim.js); without it he hits what the reticle is on. Returns whether he did. */
  doSwing(t, aim = null) {
    if (this.swingLeft(t) > 0 || this.slamAt || moveMods(this.session.snapshot, this.me, t).frozen) return false;
    const { turn = 0, pitch, surface = aim.kind !== 'slab' ? null : pitch < 0 ? 'floor' : 'ceiling', yaw = this.input.yaw + turn } = aim ?? this.aim();
    if (aim) this.turnTo(yaw, t);
    this.swing = { at: t, readyAt: t + SWING.cooldownMs, turn, yaw, pitch, surface };
    this.session.action('swing', yaw, pitch, t - INTERP_MS);
    this.audio.play('whoosh', { gain: 0.8 });
    buzz('swing', this.settings);
    this.coach.learned('swing');
    return true;
  }

  /** What the reticle is on, and how steeply the bat must be swung to hit it. */
  aim() {
    const { x, y, z } = this.point.copy(this.camera.position).sub(this.bent), dir = this.camera.getWorldDirection(this.point);
    const cam = { x, y, z, dir: { x: dir.x, y: dir.y, z: dir.z } }, aim = swingAim(this.world, this.actor, this.rig.pitch, cam);
    // Right before a boarded door the reticle, past his shoulder, is on the wall beside it already: the boards he faces come first.
    aim.turn = aim.surface || boardsAhead(this.world, this.actor, this.input.yaw) >= 0 ? 0 : swingTurn(this.world, this.actor, this.input.yaw, cam);
    return aim;
  }

  /** E: answer the call, leave a hiding place, or whatever is at hand, see tap.js. */
  interact(S, me, t) {
    const call = this.callFor(S, me, t);
    if (call && (call.open || me.spot >= 0 || !this.tap.things.length)) this.answer(); else if (me.spot >= 0) this.getOut(S, me, t); else this.tap.key(S, me);
  }
  answer() { this.tap.rest(); this.session.action('answer'); return true; }
  /** Out of the hiding place; because of a wave he jumps by himself as soon as it arrives. */
  getOut(S, me, t) {
    const wave = this.waveFor(S, me, t);
    if (t < this.stayUntil && !wave) return false;
    if (wave) { this.leapOver = wave.at; this.tap.rest(); }
    this.session.action('leave');
    return true;
  }
  /** B: nail up what he looks at, or pull the boards off. */
  nail(S, me, t) {
    const open = me.spot < 0 && t >= this.fight.stunnedUntil(me) ? findOpening(this.world, this.openings, this.actor, this.input.yaw, this.others(S, me)) : null;
    if (!open || (!open.pry && !me.planks)) return;
    if (open.blocked) this.fight.refuse(open.blocked === 'self' ? `Step out of the ${open.o.kind} first` : 'Somebody is in the way');
    else this.hands.begin({ kind: 'board', id: open.o.index, pry: open.pry }, t);
  }
  /** What the host does at once: 'door', 'enter' (a hiding place) or 'take'. */
  quick(type, id) {
    this.dropTools();
    if (type === 'enter') this.hud.hideCard();
    const open = !this.world.doors[id];
    this.session.action(type, id);
    if (type === 'door') this.guessDoor(id, open);
  }
  /** Shows a door moving before the host has answered. */
  guessDoor(id, open) {
    this.doorGuess.set(id, { open, until: this.now + 700 });
    this.audio.play('door', { at: { ...this.level.doors[id], y: this.level.doors[id].y + 1 }, open, gain: 0.8 });
    this.ownDoor = { id, until: this.now + 1500 };
  }

  cycleWatch(S, step) {
    const list = this.watchable(S), i = list.findIndex(p => p.id === this.watch);
    if (list.length) { this.watch = list[(i + step + list.length) % list.length].id; this.rig.cut(); }
  }

  // ---- the call ---------------------------------------------------------------------------------------

  /** What the prompt shows if this player has to answer: { beat, open, left } or null. */
  callFor(S, me, t) {
    const c = S.call;
    if (!c || c.done || me?.role !== 'hider' || me.status !== 'alive' || !c.targets.includes(me.id) || c.answered.includes(me.id) || c.failed.includes(me.id)) return null;
    const opens = c.at + (CALL.beats - 1) * CALL.beatMs + CALL.answerFromMs, left = opens + CALL.answerWindowMs - t;
    return left < 0 ? null : { beat: clamp(Math.floor((t - c.at) / CALL.beatMs) + 1, 1, CALL.beats), open: t >= opens, left: t >= opens ? left / CALL.answerWindowMs : 1 };
  }

  /** The shock wave as this player will meet it: { at (id), from, arrives (ms from now), open (jump now), total } or null once it has passed or cannot reach. */
  waveFor(S, me, t) {
    const seeker = S.players.find(p => p.role === 'seeker');
    if (me?.role !== 'hider' || !this.alive || !seeker?.slamAt) return null;
    const from = S.slam ?? seeker, d = Math.hypot(this.actor.x - from.x, this.actor.z - from.z), dl = floorDiff(this.actor, from), reach = dl === 0 ? SLAM.radius : dl === -1 ? SLAM.near : -1;      // it shakes the floor above him, and nobody below
    const travel = d / SLAM.speed * 1000, arrives = seeker.slamAt + SLAM.windupMs + travel - t;
    return d > reach + 0.5 || arrives < -120 ? null : { at: seeker.slamAt, from, dl, arrives, open: arrives <= JUMP_CUE_MS, total: SLAM.windupMs + travel };
  }

  /** The big timed prompt: answer the call, jump the shock wave, or get up again. */
  callout(me, call, wave, t) {
    const { touch } = this.input;
    if (call) return { kind: 'answer', title: call.open ? 'Answer *now!*' : 'He is *knocking*', button: !call.open ? 'Wait for the third' : touch ? 'Tap to answer' : 'Press E', press: 'interact', ...call };
    if (this.alive && t < me?.stunUntil && isFloored(me)) return { kind: 'down', title: 'Knocked *down*', button: 'Getting up', press: null, open: false, left: (me.stunUntil - t) / SLAM.stunMs, beat: null };
    if (!wave) return null;
    const title = wave.dl ? '*Shock* wave below!' : '*Shock* wave!';
    if (me.spot >= 0) return { kind: 'wave', title, button: touch ? 'Get out and jump' : 'E to get out, then jump', press: 'interact', open: true, left: wave.arrives / wave.total, beat: null };
    const { open } = wave;
    return { kind: 'wave', title: open ? '*Jump!*' : title, button: !open ? 'Get ready to jump' : touch ? 'Tap to jump' : 'Press Space', press: 'jump', open, left: wave.arrives / (open ? JUMP_CUE_MS : wave.total), beat: null };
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
    this.fx.callWave(c.x, c.y, c.z, CALL.radius);                              // all three knocks
    this.audio.play('call', { at: me?.id === c.by ? null : { x: c.x, y: c.y + 1.4, z: c.z }, gain: 1.2, range: 45, ref: 7, beat: CALL.beatMs / 1000, skip: clamp((t - c.at) / 1000, 0, 1) });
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
    if (blind) {                                                                  // counting: he hears drawers and hammers through his blindfold, nothing else
      if (e.type === 'noise' && THROUGH_BLINDFOLD.has(e.kind)) { this.audio.play(e.kind === 'loot' ? 'rummage' : 'hammer', { at: { x: e.x, y: e.y + 0.8, z: e.z }, range: 60, gain: 0.5, through: 0.8 }); this.ping({ x: e.x, y: e.y, z: e.z, kind: e.kind, color: HONEY, ms: 1600, by: e.by }); }
      if (e.type !== 'join' && e.type !== 'left') return;
    }
    if (this.fight.event(e, S, me, t)) return;
    switch (e.type) {
      case 'swing': if (!own && by) audio.play('whoosh', { at: { x: by.x, y: by.y + 1.4, z: by.z }, range: 14 }); break;
      case 'hit': return this.onHit(e, S, me);
      case 'whiff': if (own) this.hitFence(); break;
      case 'search': {
        if (!spot) break;
        audio.play('knock', { at: { x: spot.x, y: spot.y + 0.7, z: spot.z }, range: 18, gain: 1.1 });
        audio.play('rustle', { at: { x: spot.x, y: spot.y + 0.7, z: spot.z }, delay: 0.05 });
        this.view.spotShake(spot.id, true);
        if (spot.type === 'bush') fx.leaves(spot.x, spot.y + 0.8, spot.z); else fx.dust(spot.x, spot.y + 0.3, spot.z);
        if (own) { this.rig.shake(0.2); if (!e.found) hud.feed(`Nobody ${SPOT_NAMES[spot.type]}`, TEAL); }
        break;
      }
      case 'slam':
        audio.play('leap', { at: own ? null : { x: e.x, y: e.y + 1.5, z: e.z }, range: 34, ref: 5, gain: 1.1 });
        if (own) this.knocked = { n: 0, until: e.t + SLAM.windupMs + WAVE_MS + 900 };
        break;
      case 'impact': {
        const d = ears(e, this.focus ?? e);
        audio.play('boom', { at: own ? null : { x: e.x, y: e.y + 0.5, z: e.z }, range: 60, ref: 9, gain: 1.15, through: 1 });
        this.rig.shake(clamp(1.3 - d / 24, 0.2, 1.3), clamp(0.75 - d / 30, 0.1, 0.7));
        if (d < SLAM.radius * 1.5) buzz('wave', this.settings);
        break;
      }
      case 'break': case 'crack': {
        const b = this.pieces[e.piece];
        if (!b) break;
        // the last smack on the boards took the door along: that sound is already playing
        audio.play('smash', { at: { x: b.x, y: b.y, z: b.z }, kind: b.kind, range: 26, gain: e.type === 'crack' ? 0.6 : S.events.some(q => q.type === 'boardHit' && this.openings[q.op]?.piece === b.id && e.t - q.t < 100) ? 0.4 : 1 });
        if (own) { this.struck = b.kind === 'wall' || b.kind === 'slab' ? { ...this.reach(b.kind === 'slab' ? this.swing.pitch : 0), piece: b.id, until: t + LEFT_SHOWN_MS } : null; this.tremor.struck(e.piece); this.rig.shake(e.type === 'crack' ? 0.15 : 0.3); buzz('smash', this.settings); }
        break;
      }
      case 'boardUp': case 'boardHit': case 'boardOff': {
        const o = this.openings[e.op], at = o && { x: o.x, y: o.y + 1.1, z: o.z };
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
        audio.play('oof', { at: self ? null : { x: hit.x, y: hit.y + 0.8, z: hit.z }, range: 22 });
        if (self) { if (!this.tremor.falling) hud.flash('dizzy'); this.rig.shake(0.7); buzz('down', this.settings); } else if (hit.role === 'seeker') { if (me?.role === 'hider') hud.feed('A ceiling came down on Tung Tung', TEAL); } else if (S.slam && S.slam.by === me?.id && !hit.stunKind) {
          fx.reveal(e.target, hit.x, hit.y + 0.8, hit.z, SLAM.stunMs);
          this.ping({ x: hit.x, y: hit.y, z: hit.z, kind: 'reveal', color: CORAL, ms: SLAM.stunMs });
          const n = this.knocked ? ++this.knocked.n : 1;
          hud.banner(`*${n}* knocked down`, 'Get them before they are up!', { ms: 2000, delay: n > 1 ? 0 : 300 });
        }
        break;
      }
      case 'dodge': if (own) { hud.banner('*Too easy*', 'Now run!', { ms: 1300 }); this.voice.say('dodge'); audio.play('bell', { f: 784, gain: 0.8 }); } break;
      case 'door': {
        const d = this.level.doors[e.door];
        if (!d || (own && this.ownDoor?.id === e.door && t < this.ownDoor.until)) break;
        if (e.open && by?.role === 'seeker') { audio.play('bang', { at: { x: d.x, y: d.y + 1, z: d.z }, range: 26 }); this.view.doorBang(e.door); break; }      // whoever hears that knows where he is
        audio.play('door', { at: { x: d.x, y: d.y + 1, z: d.z }, open: e.open, range: 16 });
        this.view.doorPulse(e.door);
        break;
      }
      case 'enter': case 'leave':
        if (!spot) break;
        audio.play('rustle', { at: { x: spot.x, y: spot.y + 0.6, z: spot.z }, range: 9, gain: own ? 0.9 : 0.6 });
        // a seeker who is close by may see the furniture move, not who moved it
        if (watching || lineOfSight(this.world, this.audio.ear, { x: spot.x, y: spot.y + 1.2, z: spot.z })) this.view.spotShake(spot.id, false);
        break;
      case 'noise': return this.onNoise(e, me, own);
      case 'taunt':
        this.tauntAt.set(e.by, t);
        if (own) hud.banner(e.points ? `*+${e.points}* aura` : 'Too *far* away', e.points ? 'He heard that. Move!' : 'Taunts only count close to Tung Tung.', { ms: 1800 });
        break;
      case 'answer':
        if (watching && by) audio.play('answer', { at: own ? null : { x: by.x, y: by.y + 1, z: by.z }, gain: 0.7, range: 16 });
        break;
      case 'reveal':
        if (e.target === me?.id) {
          hud.banner('He knows *where you are*', 'You are marked for a few seconds. Run!', { alarm: true });
          audio.play('alert');
          this.rig.shake(0.25);
        } else if (me?.role === 'seeker' || !this.alive) {
          fx.reveal(e.target, e.x, e.y + 0.8, e.z, CALL.revealMs);
          if (me?.role === 'seeker') this.ping({ x: e.x, y: e.y, z: e.z, kind: 'reveal', color: CORAL, ms: CALL.revealMs });
        }
        break;
      case 'join': if (by && !own && !by.bot) hud.feed(`${by.name} joined`, TEAL); break;
      case 'left': hud.feed(`${e.name} left`, HONEY); break;
    }
  }

  /** About where the end of the bat is. */
  reach(pitch) { const { actor: a, swing } = this, [fx, fz] = fwd(swing.yaw), d = Math.cos(pitch) * 1.2; return { x: a.x + fx * d, y: a.y + 1.35 + Math.sin(pitch) * 1.3, z: a.z + fz * d }; }
  /** How many blows it takes until there is a way through where he has just struck: { x, y, z, left, blows (so far), code (of that place) } or null. */
  blowsLeft(t) {
    const s = this.struck, { ruin } = this.world, p = s && t < s.until && ruin.pieces[s.piece];
    if (!p) return null;
    const at = m => (p.kind === 'slab' ? { x: m.x / 1000, y: p.y, z: m.z / 1000 } : p.axis === 'x' ? { x: p.box.x0 + m.u / 1000, y: s.y, z: p.z } : { x: p.x, y: s.y, z: p.box.z0 + m.u / 1000 });
    const best = (ruin.marks[p.id] ?? []).filter(m => !m.slam).map(m => ({ ...at(m), left: ruin.left(m), blows: m.blows, code: m.n, dist: Math.hypot(at(m).x - s.x, at(m).z - s.z) })).sort((q, r) => q.dist - r.dist)[0];
    return best && best.left > 0 && best.dist < LEFT_NEAR ? best : null;
  }

  /** What does not break: the fence, and the boards on the beams and at the head of the stairs. */
  hitFence() {
    const { actor: a, swing } = this;
    if (swing.surface) { this.audio.play('knock', { gain: 1.1 }); this.rig.shake(0.12); this.hud.feed(`This ${swing.surface} holds here`, HONEY); return; }
    for (const turn of [0, -0.4, 0.4]) {
      const [fx, fz] = fwd(swing.yaw + turn), hit = raycast(this.world, a.x, a.y + 1.1, a.z, fx, 0, fz, SWING.range);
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
    fx.hit(e.x, e.y + 0.9, e.z, 'BONK!', (mine || e.by === me?.id) && this.camera.aspect > 1 ? 4 : 0);
    audio.play('crack', { at: mine ? null : { x: e.x, y: e.y + 1, z: e.z }, range: 40, ref: 4, gain: 1.2 });
    audio.play('bass', { at: mine || e.by === me?.id ? null : { x: e.x, y: e.y + 1, z: e.z }, range: 60, ref: 9, gain: 0.9, delay: 0.1 });
    if (target) this.voice.say('caught', target.color, 450);
    if (target && !mine && e.by !== me?.id) hud.feed(`${target.name} got bonked`, PLAYER_COLORS[target.color]);
    if (mine) {
      hud.flash('caught'); this.rig.shake(1); buzz('caught', this.settings); audio.play('lose', { gain: 0.45, delay: 0.55 });
      hud.banner('You got *bonked*', 'You can watch the others now.', { alarm: true, ms: 2600, delay: 900, rank: 2 });   // after the comic burst
    } else if (e.by === me?.id) { this.rig.shake(0.5); buzz('catch', this.settings); hud.banner('*Bonked!*', `${target?.name ?? 'One more'}, +${SCORE.catch} aura`, { ms: 1700, delay: 1000, rank: 2 }); }
  }

  onNoise(e, me, own) {
    const { audio, fx } = this, at = { x: e.x, y: e.y + 0.8, z: e.z }, seeker = me?.role === 'seeker';
    if (e.kind === 'cough') audio.play('cough', { at: own ? null : at, range: e.r * 1.4 });
    else if (e.kind === 'taunt') audio.play('giggle', { at: own ? null : at, range: e.r * 1.8 });
    else if (e.kind === 'rustle') { audio.play('rustle', { at, range: e.r * 1.6, gain: 0.55 }); this.shakeNear(e); }
    else if (e.kind === 'hammer' && !own) audio.play('hammer', { at, range: e.r * 2 });
    else if (e.kind === 'loot' && !own) audio.play('rummage', { at, range: e.r * 1.6 });
    else if ((e.kind === 'land' || e.kind === 'crash') && !own) audio.play(e.kind, { at, range: e.r * 1.5 });
    const same = floorDiff(this.focus ?? e, e) === 0, tall = indoors(this.level, e.x, e.y, e.z) ? 2.4 : 7;          // a beam ends at the ceiling
    if (own) {
      if (e.kind === 'cough' || e.kind === 'taunt') fx.ping(e.x, e.y, e.z, PING_COLOR[e.kind], e.r * 0.5, { tall });
      if (e.kind === 'hammer') fx.ping(e.x, e.y, e.z, PING_COLOR.hammer, 1.6, { beam: false, through: false, seconds: 0.7, alpha: 0.35 });
      return;
    }
    if (seeker && e.by !== me.id && (e.kind === 'ping' || ears(e, this.focus ?? me) <= e.r)) {
      const quiet = e.kind === 'step' || e.kind === 'land';
      if (e.kind === 'ping') audio.play('bell', { f: 660, gain: 0.5 });
      fx.ping(e.x, e.y, e.z, PING_COLOR[e.kind], quiet ? 1 : e.kind === 'rustle' ? 1.2 : e.kind === 'hammer' || e.kind === 'loot' ? 1.6 : 2.6, { tall, beam: same, alpha: same ? 1 : 0.35 });
      this.ping({ x: e.x, y: e.y, z: e.z, kind: e.kind, color: PING_COLOR[e.kind], ms: quiet ? 900 : PING_SHOW_MS, by: e.by });
    } else if (!seeker && e.kind === 'ping' && e.by === me?.id) this.hud.banner('He can *sense* you', 'Keep moving.', { alarm: true, ms: 1700 });
  }
  shakeNear({ x, y, z }) { const s = this.level.spots.find(q => sameFloor(q, { y }) && Math.hypot(q.x - x, q.z - z) < 0.6); if (s && !this.blind) this.view.spotShake(s.id, false); }

  ping(p) {
    this.pings = this.pings.filter(q => q.kind !== p.kind || q.by !== p.by || p.kind === 'reveal');
    this.pings.push({ ...p, id: `n${this.pingCount = (this.pingCount ?? 0) + 1}`, until: this.now + p.ms });
  }

  // ---- hud ------------------------------------------------------------------------------------------------

  showHud(S, me, alive, t, danger, final, blind, he) {
    const { hud } = this, role = me?.role ?? 'none', seeking = S.phase === PHASE.SEEKING, left = Math.max(0, S.phaseEnd - t);
    const active = alive && S.phase !== PHASE.RESULTS, { job } = this.hands, hiding = active && role === 'hider', spot = hiding ? this.level.spots[me.spot] : null;
    if (final && !this.finalShown && left > FINAL.lastMs - 4000) { this.voice.say('last'); this.audio.play('bass', { gain: 0.8 }); hud.banner('Last *30 seconds*', role === 'seeker' ? 'You are faster now. Finish it!' : active ? 'He is faster and can sense you. Hold the line!' : 'Tung Tung is faster now.', { alarm: true, ms: 3000 }); }
    this.finalShown ||= final;
    if (role === 'seeker' && active && me.ult >= 1 && !this.charged) { this.audio.play('charged', { gain: 0.8 }); buzz('ready', this.settings); hud.banner('Slam is *ready*', this.input.touch ? 'Tap it near a hiding place.' : 'Press R near a hiding place.', { ms: 2600 }); }
    this.charged = role === 'seeker' && me.ult >= 1;
    if (this.knocked && t > this.knocked.until) {
      if (active && !this.knocked.n) hud.banner('Nobody was hit', 'Look through the holes.', { ms: 2000 });
      this.knocked = null;
    }
    // count the last seconds of either phase out loud
    const second = Math.ceil(left / 1000);
    if (S.phase !== PHASE.RESULTS && second <= 5 && second > 0 && second !== this.lastTick) { this.lastTick = second; this.audio.play('tung', { gain: 0.35, pitch: 1.5 }); if (S.phase === PHASE.HIDING && hiding && second <= 3) hud.count(second); }
    const hiders = S.players.filter(p => p.role === 'hider'), kids = hiders.map(p => ({ color: p.color, caught: p.status !== 'alive', name: p.name }));
    this.rookie = hiding && !seeking && !me.found;
    this.rail = active && !spot && !blind && !this.tap.things.length && this.actor.grounded && railAhead(this.world, this.actor, this.input.yaw);
    this.surface = active && role === 'seeker' && seeking && !this.input.points ? this.aim().surface : null;
    const showBoard = S.phase === PHASE.RESULTS ? this.clock - this.resultsAt > RESULTS_DELAY_MS : this.showScores;
    const { status } = this.session, call = this.callFor(S, me, t), wave = this.waveFor(S, me, t), callout = active ? (role === 'seeker' ? this.fight.callout(S, t) : this.callout(me, call, wave, t)) : null, goal = goalFor(this.kidsOf(S)), bonked = kids.filter(k => k.caught).length;
    if (hiding && seeking && !callout && he.dl === 1 && he.flat < 3 && t - this.aboveAt > ABOVE_EVERY_MS) { this.aboveAt = t; hud.feed('He is right above you', CORAL); }
    if (showBoard && S.phase === PHASE.RESULTS && !this.boardShown) hud.banner('', '', { rank: 2 });                         // nothing over the table
    this.boardShown = showBoard;
    if (hiding && (left < 5000 || spot || job || me.found || (this.hasMoved && t - S.phaseStart > (this.input.touch ? 2500 : 5000)))) hud.hideCard();       // read, or already doing it
    const busy = this.tremor.alarm || hiding && seeking && this.fight.facing(S, this.actor);                                       // no lessons in the middle of a fight
    const abilities = active && !blind ? this.abilities(S, me, t, seeking, spot, callout?.press === 'jump' && callout.open) : [], tip = active && !blind && !callout && !busy && !this.hud.talking ? this.coach.pick(this.tips(S, me, t, seeking, he.d), t) : null;
    hud.update({
      phase: S.phase, timed: true, left, total: Math.max(1, S.phaseEnd - S.phaseStart), final, round: S.round, rounds: S.rounds,
      me: { role, color: me?.color ?? 0 }, score: me?.score ?? 0, caught: me?.status === 'caught', kids,
      net: status === 'reconnecting' ? 'Connection lost, trying again' : this.migratedAt && t - this.migratedAt < 3000 ? 'The host left, the game goes on' : null,
      floor: blind || !this.focus ? null : this.sign.update(this.level, this.focus, t),
      danger: danger * 0.6, inSpot: !!spot, reticle: active && role === 'seeker' && !blind && !this.input.points, white: this.fight.white(S, me, t),
      wood: role === 'none' || S.phase === PHASE.SEEKING || S.phase === PHASE.HIDING ? this.fight.woodLeft(S, t) : null, tally: seeking ? { bonked: Math.min(bonked, goal), goal } : null,
      stamina: active && !spot && !blind ? this.actor.stamina : null, breath: spot ? me.breath : null,
      hints: active && !blind && !callout && !job && !(busy && !this.tap.things.length) ? this.hints(S, me, spot, tip, t - S.phaseStart) : [],

      slam: active && !blind && role === 'seeker' ? { charge: me.ult, ready: me.ult >= 1 && !me.slamAt && !this.slamAt, active: !!(this.slamAt || me.slamAt) && !(S.slam && t - S.slam.at > SLAM.recoverMs) } : null,
      abilities, tip: tip && !this.input.touch && abilities.some(a => a.id === tip.on) ? tip : null,
      callout, blindfold: blind && active ? { second, goal, kids: this.kidsOf(S) } : null,
      watching: !active && S.phase !== PHASE.RESULTS && !(me?.status === 'caught' && t - me.caughtAt < CAUGHT_SHOW_MS) ? this.watching : null, mayEnd: this.mayEnd(S),
    });
    const soon = seeking || left < HIDE_SOON_MS;
    this.guides = !hiding || spot || callout || job ? [] : !seeking && !soon && !me.found ? this.nearBox(S) : soon ? this.nearSpots(S, me, t) : [];
    this.signs = hiding && !spot && !callout && !seeking && soon ? stairPins(this.level, this.actor, this.freeSpots(S, me, t))
      : active && role === 'seeker' && seeking && !blind && t - S.phaseStart < STAIRS_MS ? stairPins(this.level, this.actor, this.level.spots) : [];      // where the stairs are is the first thing he has to know
    const slammer = hiding && !wave && S.players.find(p => p.role === 'seeker' && p.slamAt), from = slammer && (S.slam ?? slammer);
    this.waveFrom = wave && active ? wave.from : from && floorDiff(this.actor, from) && ears(from, this.actor) < 18 ? from : null;            // on other floors it only shakes, but one likes to know
    if (callout?.kind === 'wave' && callout.open && this.waveBuzz !== wave.at) { this.waveBuzz = wave.at; buzz('ready', this.settings); }        // jump now
    const leader = S.leaderId === this.session.selfId;
    hud.board(showBoard ? {
      results: S.phase !== PHASE.RESULTS ? null : this.endedAt === S.round && S.results?.reason === 'time' ? { ...S.results, reason: 'ended' } : S.results, selfId: this.session.selfId, caught: kids.filter(k => k.caught).length,
      rows: S.players.map(({ id, name, color, role: r, status: st, score, roundScore }) => ({ id, name, color, role: r, status: st, score, roundScore })).sort((a, b) => b.score - a.score),
      away: this.away,
      foot: S.phase === PHASE.RESULTS ? `${S.results?.final ? 'Lobby' : 'Next round'} in ${second}` : '',
      skip: S.phase === PHASE.RESULTS && leader ? 'Skip' : null,
    } : null);
  }

  /** The context hints above the stamina bar: at most two. On a phone they only tell, and one at a time: a tip, or what the signs do not say. */
  hints(S, me, spot, tip, sincePhase) {
    const { input } = this;
    if (input.touch) { const one = tip ? { text: tip.text } : this.hint(S, me, spot, null, sincePhase); return one ? [{ key: null, text: one.text, press: null }] : []; }
    if (input.wantsClick) return [{ key: 'Click', text: 'to look around', press: null }];
    if (me.role === 'seeker') return [this.smackHint(S) ?? this.hint(S, me, spot, tip, sincePhase)].filter(Boolean);
    return [this.hint(S, me, spot, tip, sincePhase), spot ? null : this.plankHint(me)].filter(Boolean).slice(0, 2);
  }
  /** Tung Tung in front of a boarded door or window, or with the reticle on the floor or the ceiling. */
  smackHint(S) {
    const left = S.boards[boardsAhead(this.world, this.actor, this.input.yaw)];
    return left ? { key: 'Click', text: left > 1 ? `Smack the boards (${left} hits)` : 'Smack the boards once more', press: 'primary' } : this.surface ? { key: 'Click', text: `Smack the ${this.surface}`, press: 'primary' } : null;
  }
  plankHint(me) {
    const thing = this.tap.things.find(c => c.kind === 'plank' || c.kind === 'boards');
    return thing && !(this.tremor.alarm && thing.kind === 'plank') ? { key: 'B', text: thing.kind === 'boards' ? 'Pull the boards off' : `Nail it shut (${me.planks} left)`, press: 'board' } : null;
  }
  /** What E does with the best thing in reach, or what else could be said. */
  hint(S, me, spot, tip, sincePhase) {
    const { input } = this, key = k => (input.touch ? null : k), thing = this.tap.things.find(c => c.kind !== 'plank' && c.kind !== 'boards'), kid = me.role === 'hider';
    if (spot) return input.touch ? null : { key: 'E', text: 'Get out', press: 'interact' };
    if (thing && !input.touch) {
      const text = thing.kind === 'door' ? (this.world.doors[thing.id] ? 'Close the door' : kid ? 'Open the door' : 'Open the door, or just run') : thing.kind === 'take' ? thing.label.replace('Take ', 'Take the ')
        : thing.act[0] === 'enter' ? (this.tremor.alarm ? null : `Hide ${SPOT_NAMES[this.level.spots[thing.act[1]].type]}`) : `Search the ${thing.name}${thing.hide ? ', twice to hide' : ''}`;
      return text && { key: 'E', text, press: 'interact' };
    }
    if (input.touch && kid && this.tap.things.length) return null;                    // the sign says it
    if (tip?.id === 'look') return { key: null, text: tip.text, press: null };
    if (!this.hasMoved && sincePhase > 4000 && !this.hud.cardOpen) return { key: key('W A S D'), text: input.touch ? `${walkingThumb(this.settings.lefty)} moves you` : 'Move', press: null };
    if (this.rookie && this.guides[0]?.first && !this.hud.cardOpen) return { key: null, text: 'Go to the magnifying glass', press: null };
    if (this.rail) return { key: key('Space'), text: `${input.touch ? 'Jump over' : 'Over'} the railing`, press: 'jump' };
    if (!kid) return null;
    const a = this.actor, [fx, fz] = fwd(input.yaw);
    const near = this.level.windows.some(w => { const dx = w.x - a.x, dz = w.z - a.z, d = Math.hypot(dx, dz); return sameFloor(a, w) && d < 1.5 && (dx * fx + dz * fz) / (d || 1) > 0.6 && !this.openings.some(o => this.world.boards[o.index] && o.piece === this.windowPiece.get(w)); });
    return near ? { key: key('Space'), text: 'Jump through the window', press: 'jump' } : null;
  }

  /** What could be explained right now, most important first. dist = metres to Sahur. */
  tips(S, me, t, seeking, dist) {
    const { input } = this, { touch } = input, list = [], add = (id, when, on = id) => { if (when) list.push({ id, on, text: tipText(id, touch) }); }, { hand } = this.arsenal;
    add('look', input.lockRefused && !touch && !input.dragged);
    if (me.role === 'seeker') {
      add('swing', true);
      add('floor', storeyAt(this.actor.y) > 0 && !this.surface, 'swing');
      add('call', t - S.phaseStart > 9000 && t >= me.callReadyAt);
    } else if (me.spot < 0 && !this.hands.job) {
      const [first] = this.tap.things;
      add('search', input.points && !me.found && first?.act[0] === 'search', 'use');
      add('trap', isTrap(hand), 'use');
      add('shoot', seeking && isGun(hand), 'use');
      add('swap', !touch && this.arsenal.bagNow[1][0] > 0);
      add('board', input.points && this.tap.shown.some(q => q.size === 'plank'), 'board');
      add('taunt', !touch && !hand && seeking && !this.fight.isLying(S, t) && dist > 5 && dist < TAUNT.radius && t >= me.tauntReadyAt);
      add('crouch', !touch && seeking && !hand && dist < 16 && !this.actor.crouch);
    }
    return list;
  }

  /** The next piece of furniture nobody has opened, for the mark over it. */
  nearBox(S) {
    const a = this.actor, near = getBoxes(this.level).filter(b => !S.opened[b.index] && sameFloor(a, b) && !(b.piece >= 0 && this.isBroken(b.piece))).map(b => ({ b, d: boxDistance(b, a) })).filter(q => q.d < BOX_GUIDE).sort((p, q) => p.d - q.d).slice(0, 12).map(q => ({ ...q, far: q.d + (this.isClear(a, q.b) ? 0 : 7) })).sort((p, q) => p.far - q.far)[0];
    return near ? [{ s: { x: near.b.x, z: near.b.z, type: 'search', box: { y1: near.b.y + Math.min(1.5, near.b.h) } }, d: near.d, reach: BOX_GUIDE * 3, first: true }] : [];
  }

  /** Neither wall nor window in the way to that piece of furniture? */
  isClear(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), far = d - Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 - 0.1, x = (b.x - a.x) / d, z = (b.z - a.z) / d;
    return far < 0.2 || !(raycast(this.world, a.x, a.y + 1, a.z, x, 0, z, far) || panesBetween(this.world, { x: a.x, y: a.y + 1, z: a.z }, [x, 0, z], far).length);
  }
  /** Which way a kid looks when the round begins: at the first piece of furniture to search that he can see, and not with the back right against a wall. null = there is none. */
  firstLook(S, me) {
    let best = null, most = -Infinity;
    for (const b of getBoxes(this.level)) {
      const d = Math.hypot(b.x - me.x, b.z - me.z), [x, z] = [(b.x - me.x) / d, (b.z - me.z) / d];
      if (!sameFloor(me, b) || S.opened[b.index] || d > BOX_GUIDE || d < 0.5) continue;
      if (!this.isClear(me, b)) continue;                                       // behind a wall: then the way the house has chosen, which has room in front
      const score = -d + 2 * (raycast(this.world, me.x, me.y + 1.2, me.z, -x, 0, -z, 1.8)?.dist ?? 1.8);
      if (score > most) { most = score; best = Math.atan2(-x, -z); }
    }
    return best;
  }

  freeSpots(S, me, t) {
    const taken = new Set(S.players.map(p => p.spot));
    return t < me.noSpotUntil ? [] : this.level.spots.filter(s => !taken.has(s.id) && !this.isBroken(this.spotPiece.get(s.id)));
  }
  /** The free hiding places worth pointing out, with their distance: only those on this floor. */
  nearSpots(S, me, t) {
    const [count, reach] = MARKERS[S.phase] ?? [0, 0], a = this.actor;
    return this.freeSpots(S, me, t).map(s => ({ s, d: Math.hypot(s.x - a.x, s.z - a.z), reach })).filter(({ s, d }) => d < reach && sameFloor(a, s)).sort((p, q) => p.d - q.d).slice(0, count);
  }

  /** On every frame: whatever on the screen is tied to a place in the world. */
  follow(t) {
    const { w, h, point: v } = this, eye = this.camera.position, bearing = p => angDiff(this.rig.yaw, Math.atan2(-(p.x - eye.x), -(p.z - eye.z)));
    const onScreen = (px, py, pz, wide) => {
      const q = this.tremor.at(px, py, pz);
      v.set(px + q.x, py + q.y, pz + q.z).project(this.camera);
      if (v.z > 1 || Math.abs(v.x) > wide || Math.abs(v.y) > 0.9) return null;
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
      return y < 170 && Math.abs(x - w / 2) < 140 || this.hud.covers(x, y) ? null : { x, y };                 // that is where the clock is, or a button
    };
    let lost = null;                                                                    // the furniture that is pointed out is not in the picture
    this.hud.updateStairs(this.signs.flatMap(p => { const at = onScreen(p.x, p.y + 1.5, p.z, 0.86); return at ? { ...at, dl: p.dl, n: p.n } : []; }));
    this.followFight(t);
    this.hud.updateSigns(this.tap.signs(this.session.snapshot));
    this.hud.updateMarkers(this.guides.flatMap(({ s, d, reach, first }) => {
      const at = onScreen(s.x, s.box.y1 + 0.35, s.z, 0.96); if (!at && first) lost = s;
      return !at ? [] : { ...at, icon: s.type, first, size: clamp(1.15 - d / 20, 0.5, 1), alpha: clamp(1.5 - d / reach, 0.6, 1) };
    }));
    if (this.pings.some(p => p.until <= t)) this.pings = this.pings.filter(p => p.until > t);
    const here = this.focus ?? eye, place = (p, id, kind, color, alpha) => { const dl = floorDiff(here, p); return { id, kind, color, alpha, angle: bearing(p), dl, over: dl !== 0 && Math.hypot(p.x - here.x, p.z - here.z) < 2.5 }; };
    const pointers = this.pings.map(p => place(p, p.id, p.kind, p.color, clamp((p.until - t) / 500, 0, 1)));
    if (this.waveFrom) pointers.push(place(this.waveFrom, 'slam', 'slam', CORAL, 1));
    if (lost && Math.abs(bearing(lost)) > 0.5) pointers.push({ id: 'box', kind: 'box', color: TEAL, alpha: 1, angle: bearing(lost), dl: 0 });
    this.hud.updatePointers(pointers.filter(p => p.dl || Math.abs(p.angle) > 0.5 || this.blind), this.blind);   // what is ahead on this floor already has its ring in the world
  }

  /** The ring over what he is searching or nailing up, how many blows a wall still takes, and the cross of a gun. */
  followFight(t) {
    const { w, h, point: v, me } = this, S = this.session.snapshot, { job } = this.hands, on = this.alive && me?.role === 'hider' && S.phase !== PHASE.RESULTS;
    const project = p => { const q = this.tremor.at(p.x, p.y, p.z); v.set(p.x + q.x, p.y + q.y, p.z + q.z).project(this.camera); return v.z > 1 ? null : { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h }; };
    let ring = null;
    if (on && job) {
      const box = job.kind === 'search' ? getBoxes(this.level)[job.id] : null, o = box ? null : this.openings[job.id];
      ring = { ...(project(box ? { x: box.x, y: box.y + clamp(box.h * 0.8, 0.4, 1.1), z: box.z } : { x: o.x, y: o.y + 1.2, z: o.z }) ?? { x: w / 2, y: h * 0.45 }), k: jobProgress(job, t), icon: box ? 'search' : 'hammer', text: box ? (this.tap.hidesIn(job) ? `${this.input.points ? 'Tap' : 'E'} again: hide` : 'Searching') : job.pry ? 'Pulling off' : 'Nailing shut' };
    }
    const blows = this.alive && me?.role === 'seeker' ? this.blowsLeft(t) : null;
    if (blows) ring = { ...(project(blows) ?? { x: w / 2, y: h * 0.45 }), k: 1 - blows.left / (blows.left + blows.blows), icon: 'bat', text: `${blows.left} to go` };
    this.hud.updateRing(ring);
    const cross = on && !job ? this.fight.cross(S, me, t) : null;
    this.hud.updateCross(cross && { ...cross, blocked: cross.blocked ? project(cross.blocked) : null });
  }

  /** The buttons. On a phone only what cannot be tapped in the world. jump = now is the moment to do so. */
  abilities(S, me, t, seeking, spot, jump) {
    const cool = (readyAt, total) => ({ ready: clamp(1 - (readyAt - t) / total, 0, 1), left: readyAt - t }), always = { ready: 1, left: 0 }, { touch } = this.input;
    const leap = { id: 'jump', slot: 'leap', icon: 'jump', label: 'Jump', key: 'Space', press: 'jump', charged: jump || this.rail, ...always };
    if (me.role === 'seeker') {
      const call = { id: 'call', slot: 'call', icon: 'call', label: 'Knock', key: 'Q', press: 'ability', ...cool(me.callReadyAt, callRest(S.wood.kids)) }, ready = me.ult >= 1 && !me.slamAt && !this.slamAt;
      return touch ? [leap, call, { id: 'slam', slot: ready ? 'slam-on' : 'slam-off', icon: 'slam', label: 'Slam', press: ready ? 'slam' : null, ready: ready ? 1 : me.ult, left: 0, charged: ready }]
        : [{ id: 'swing', slot: 'primary', icon: 'bat', label: 'Swing', key: 'Click', press: 'primary', ...cool(Math.max(me.swingReadyAt, this.swing.readyAt), SWING.cooldownMs) }, call];
    }
    const { arsenal } = this, { job } = this.hands, [[item, n], [other, m]] = arsenal.bagNow, early = !seeking && item > 0 && !isTrap(item), boarding = job?.kind === 'board';
    const inHand = { id: 'use', icon: iconOf(item), label: item ? ITEM_TEXT[item][0] : 'Empty', count: n, item: true, used: !!spot, idle: !item || early, ready: arsenal.ready(t), left: 0 };
    if (touch) return spot ? [] : item ? [leap, { ...inHand, slot: 'use', press: 'swap', badge: other ? iconOf(other) : null }] : [leap];
    return [
      { id: 'taunt', slot: 'taunt', icon: 'taunt', label: 'Taunt', key: 'Q', press: 'ability', used: !seeking, ...cool(me.tauntReadyAt, TAUNT.cooldownMs) },
      { id: 'crouch', slot: 'crouch', icon: 'crouch', label: 'Sneak', key: 'C', press: 'crouch', used: !!spot, on: !spot && this.actor.crouch, ...always },
      { ...leap, used: !!spot },
      { id: 'board', slot: 'nail', icon: 'planks', label: 'Board up', key: 'B', press: 'board', count: me.planks, used: !!spot || !(me.planks || this.opening?.pry), on: boarding, idle: !this.opening || !!this.opening.blocked, ready: boarding ? jobProgress(job, t) : 1, left: 0 },
      { id: 'swap', slot: 'chip', icon: other ? iconOf(other) : 'swap', label: other ? ITEM_TEXT[other][0] : 'Empty', key: 'X', press: 'swap', count: m, used: !other || !!spot, item: true, ...always },
      { ...inHand, slot: 'primary', key: 'Click', press: 'primary' },
    ];
  }
}
