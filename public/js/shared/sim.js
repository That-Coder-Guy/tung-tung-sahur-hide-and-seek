// Host-authoritative game rules. The host feeds decoded uplinks in (clientState), advances time (step) and sends
// snapshot() out. Clients simulate their own movement; everything they claim is checked here.
import {
  PHASE, ROLE, SWING, SPOT, DOOR, CALL, TAUNT, NOISE, FINAL, SCORE, SWING_SLOW, FINAL_SPEEDUP, RESULTS_MS, TICK_MS,
  MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS, DEFAULT_SETTINGS, SLAM, BOARD, SEND_MS, angDiff, clamp, rng, STOREY_H, STEP_UP, storeyAt, ears,
} from './constants.js';
import { hitCode, needOf, slamCode, CODES, REACH_STEP } from './fracture.js';
import { Collapse, COLLAPSE } from './collapse.js';
import { makeWorld, applyChange, createActor, stepActor, raycast, lineOfSight, checkMove, overlaps, floorUnder, shoveDoors, JUMP_REACH } from './physics.js';
import { getBreakables, getOpenings, holdsBoards, breakDistance, panesBetween } from './breakables.js';
import { BotBrain } from './bots.js';
import { Defence } from './defence.js';
import { ARMS, ITEM, WOOD, SEARCH, PICKED_UP, JOB, THING, STUN, DRAG_SPEED, JUMP_REST_MS, PANIC_R, emptyBag, getBoxes, goalFor, callRest, isDown, newWood, dirOf, yawOf } from './arms.js';
import { cleanName, cleanColor, cleanSettings, MAX_EVENTS, VERSION } from './protocol.js';

const REACH_SLACK = 0.8;               // metres of latency forgiveness on doors and spots
const SAME_FLOOR = 1.6;                // metres up or down that hands reach: halfway up the stairs, never to the next storey
const TIMER_SLACK_MS = 80;             // clients run a hair ahead of the host's last tick
const ANSWER_GRACE_MS = 250;           // answers pressed in time may arrive this late, or later over a slow connection
const MAX_LAG_MS = 600;                // the most a slow connection can excuse
const LEADER_PATIENCE_MS = 1500;       // a leader who has gone quiet loses the job after this long, and gets it back on return
const HOUSES = 3, HOUSE_EVERY_MS = 3000;     // building a house stops the game for a moment: a leader may ask for this many in a row, then one per interval
const CALL_LINGER_MS = 1000;           // a finished call stays in the snapshot this long
const DOOR_GRACE_MS = 400;             // after a door shuts or is boarded up, players who still saw it open may finish walking through
const SHOVE_NOISE_MS = 1000;           // a door that somebody keeps shutting in front of him bangs once in this time
const BOARD_SETTLE_MS = 700;           // boards that just went up or came down: a late "board" was meant for the opposite
const JOB_DRIFT = 0.6;                 // metres; whoever walks further while hammering or searching has given up
const IN_OPENING = 0.05;               // a body whose centre is this close to the hole in the wall stands in it
const HISTORY_MS = 900, EVENT_MS = 2000;
const LAND_AIR_MS = 300;               // shorter hops are silent (stepping off a kerb)
const CRASH_FALL = 2;                  // whoever falls further than this many metres is heard a long way
const BREATH_RECOVER_MS = SPOT.stuffyMs / 2;
const CHARGE_SHARE = 0.42;             // in short rounds the slam is ready after this share of the time to seek
const SLAM_SETTLE_MS = 400;            // the slam roots Sahur; positions already on their way still count this long
const SLAM_ASKED_MS = 500;             // a slam asked for during a swing is remembered this long
const WAVE_GRACE_MS = 150;             // a jump over the shock wave may start this late, on the player's own screen
const WAVE_EARLY_MS = 100;             // and he may have landed this long before: positions come one by one and some get lost
const WAVE_LINGER_MS = 1500;           // the wave stays in the snapshot this long after it has died down
const AIRTIME_MS = 3500;               // nobody stays off the ground this long, not even hopping over a bad connection
const KNOCK_MAX = 3.5;                 // metres a thrown body flies and slides at most
const KNOCK_NEWS_MS = 300;             // before that he runs on until he hears of it: the way there and back, and this long for messages that come one by one or get lost
const HOP_REST_MS = 400, HOP_MS = 900; // a hop saves him from a trap only after this long on the ground, and only this long: JUMP_REST_MS and a jump, less what a bad line hides
const RESTORE_CREDIT_MS = 3000;        // everyone kept walking while the old host was gone
const EVENT_ID_GAP = 1000;             // clients may have seen events the restored snapshot does not know about
export const NOISE_RADIUS = { step: NOISE.sprintRadius, land: NOISE.landRadius, crash: NOISE.crashRadius, taunt: TAUNT.radius, cough: 13, decoy: 18, rustle: 4, ping: 60, hammer: BOARD.noiseRadius,
  loot: SEARCH.noise, shot: ARMS[ITEM.GLOCK].noise, boom: ARMS[ITEM.CLAYMORE].noise, snap: ARMS[ITEM.BEARTRAP].noise, yell: 14 };
const QUIET = new Set(['step', 'hammer', 'loot', 'shot']);       // noises that give way when the list of events is full

const BOT_NAMES = ['Trambusto', 'Patapum', 'Birillo', 'Zucchino', 'Bombolo', 'Pasticcio', 'Fischietto', 'Mozzarello', 'Sgabuzzino', 'Boh'];
const body = p => ROLE[p.role === 'seeker' ? 'seeker' : 'hider'];
const isActive = phase => phase === PHASE.HIDING || phase === PHASE.SEEKING;

/** The map seed that follows `seed`; lets clients prepare the next round's level while the results are on screen. */
export const nextSeed = seed => Math.floor(rng(seed)() * 2 ** 30);

/** Sahur is rooted from the moment he leaps until he has pulled the bat out of the ground again. */
const isSlamming = (p, t) => p.slamAt > 0 && t - p.slamAt < SLAM.windupMs + SLAM.recoverMs;

/** Movement modifiers for stepActor. `s` is a Sim or a Snapshot, `p` one of its players; the same rules apply on client and host. */
export function moveMods(s, p, t = s.t) {
  const swinging = p.swingAt > 0 && t - p.swingAt < SWING.windupMs + SWING.activeMs, wood = p.role === 'seeker' ? s.wood : null;
  const final = s.phase === PHASE.SEEKING && s.phaseEnd - t <= FINAL.lastMs;
  return {
    speed: p.role === 'seeker' ? (final ? FINAL_SPEEDUP : 1) * (swinging ? SWING_SLOW : 1) * (wood && t < wood.dragUntil ? DRAG_SPEED[wood.drag] : 1) : 1,
    frozen: p.status !== 'alive' || p.spot >= 0 || t < p.stunUntil || p.job > 0 || isSlamming(p, t) || (p.role === 'seeker' && s.phase === PHASE.HIDING) || (!!wood && (t < wood.joltUntil || t < wood.holdUntil || isDown(wood, t))),
    jumpRest: p.role === 'seeker' ? JUMP_REST_MS : 0,
  };
}

// The rays by which the bat finds walls, and floors and ceilings when it is swung steeply up or down: [turn, tilt] off the view.
// Many of them, or the second blow would slip through the hole that the first one made.
const HAND = 1.35, KNEE = 0.5, STEEP = 0.7;            // metres above his feet; radians
const WALL_FAN = [0, 0.3, -0.3, 0.6, -0.6, 0.85, -0.85].map(turn => [turn, 0]);
const UNDERFOOT = [[0, 0], ...Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6) * 0.3, Math.sin(i * Math.PI / 6) * 0.3])];     // the last boards that still carry him
const STEEP_FAN = [[0, 0], [0, 0.2], [0, 0.4], [0, 0.55], [0, 0.7], [0, -0.2], [0.35, 0], [-0.35, 0], [0.7, 0], [-0.7, 0], [0, -0.4], [0.7, 0.3], [-0.7, 0.3]];        // the second number: closer to his own feet, or over his head

export class Sim {
  /** secret: a random number only the host knows; what is in the furniture comes from it. */
  constructor({ seed, term = 1, getLevel, secret = 0 }) {
    this.getLevel = getLevel;
    this.term = term;
    this.seq = 0;
    this.t = 1000;                     // never 0, which means "never" in all timestamps
    this.phase = PHASE.LOBBY;
    this.phaseStart = this.t;
    this.phaseEnd = 0;
    this.round = 0;
    this.rounds = 0;
    this.seekerId = this.leaderId = null;
    this.settings = { ...DEFAULT_SETTINGS };
    this.players = [];                 // in join order, exactly the fields of a snapshot player
    this.aux = new Map();              // id -> host-only state (position history, budgets, bot brain, timers)
    this.things = [];                  // lying about, set up or flying: see defence.js
    this.opened = [];
    this.drawn = [0, 0];
    this.wood = newWood(0);
    this.call = this.slam = this.results = null;
    this.log = [];                     // recent events
    this.nextLevelReady = false;
    this.houses = HOUSES;
    this.eventId = this.botCount = 0;
    this.rand = rng(seed * 31 + term);
    this.loadLevel(seed);
    this.defence = new Defence(this, secret);
    this.defence.reset(0);
  }

  static restore(S, { term, getLevel, peers, secret = 0 }) {
    const sim = new Sim({ seed: S.seed, term, getLevel, secret });
    for (const key of ['t', 'seq', 'phase', 'phaseStart', 'phaseEnd', 'round', 'rounds', 'seekerId']) sim[key] = S[key];
    sim.settings = { ...S.settings };
    sim.results = S.results && { ...S.results };
    sim.call = S.call && { ...S.call, answered: [...S.call.answered], failed: [...S.call.failed], targets: [...S.call.targets] };
    sim.slam = S.slam && { ...S.slam };
    sim.wreck(sim.world.ruin.sync(S.log));
    sim.world.boards.set(S.boards.subarray(0, sim.openings.length));
    sim.things = S.things.map(d => ({ ...d }));
    sim.opened = getBoxes(sim.level).map((_, i) => S.opened[i] === true);
    sim.drawn = [...S.drawn];
    sim.wood = { ...S.wood, jolt: { ...S.wood.jolt } };
    sim.defence = new Defence(sim, secret);
    sim.log = S.events.map(e => ({ ...e }));
    sim.eventId = Math.max(S.eid, S.events.at(-1)?.id ?? 0) + EVENT_ID_GAP;
    sim.world.doors = sim.level.doors.map((_, i) => S.doors[i] === true);
    for (const p of S.players) {
      const q = { ...p, spot: p.spot < sim.level.spots.length ? p.spot : -1, bag: p.bag.map(slot => [...slot]) };
      if (q.job && q.jobId >= (q.job === JOB.BOARD ? sim.openings : sim.opened).length) sim.dropJob(q);
      sim.players.push(q);
      const aux = sim.addAux(q);
      aux.moveT = S.t - RESTORE_CREDIT_MS;
      if (sim.slam) aux.waveDone = q.stunUntil > S.slam.at || Math.hypot(q.x - S.slam.x, q.z - S.slam.z) <= sim.waveFront();      // it has passed them already
      if (q.role === 'seeker' && q.swingAt && S.t - q.swingAt < SWING.windupMs) aux.swing = { at: q.swingAt, rewind: 0, tested: false, spent: false };
      if (q.bot) sim.botCount = Math.max(sim.botCount, Number(q.id.slice(4)) || 0);
    }
    sim.schedulePings();
    sim.electLeader();
    if (peers) for (const p of [...sim.players]) if (!p.bot && !peers.has(p.id)) sim.removePlayer(p.id);
    sim.checkEnd();
    return sim;
  }

  // ---- players --------------------------------------------------------------------------

  player(id) { return this.players.find(p => p.id === id); }
  get humans() { return this.players.filter(p => !p.bot); }
  get seeker() { return this.players.find(p => p.role === 'seeker'); }
  get freeHiders() { return this.players.filter(p => p.role === 'hider' && p.status === 'alive'); }

  /** @returns the player, or null when the game is full of humans. Adding a known id just returns that player. `kept`: fields from an earlier stay. */
  addPlayer(id, { name, color } = {}, kept = {}) {
    const known = this.player(id);
    if (known || typeof id !== 'string' || !id || id.startsWith('bot:')) return known && !known.bot ? known : null;
    if (this.players.length >= MAX_PLAYERS && !this.dropBot()) return null;
    const p = Object.assign(this.createPlayer(id, cleanName(name), false), kept);
    this.setColor(p, cleanColor(color));
    if (this.phase !== PHASE.LOBBY) p.status = 'spectating';      // plays from the next round on
    this.electLeader();
    if (this.phase === PHASE.LOBBY) this.syncBots();
    this.rounds = this.plannedRounds();
    this.emit('join', { by: id });
    this.checkEnd();
    return p;
  }

  removePlayer(id) {
    const i = this.players.findIndex(p => p.id === id);
    if (i < 0) return;
    if (isActive(this.phase) && this.players[i].role === 'hider' && this.players[i].status === 'alive') this.defence.bonked(this.players[i]);      // he counts as that, and what he carried stays
    const [p] = this.players.splice(i, 1);
    this.aux.delete(id);
    this.electLeader();
    if (!p.bot) {
      this.emit('left', { name: p.name });
      if (this.phase === PHASE.LOBBY) this.syncBots();
      this.rounds = this.plannedRounds();
    }
    this.checkEnd();
  }

  /** The same person on a new page takes over the whole seat: role, place, points. */
  rename(id, next) {
    const p = this.player(id);
    if (!p || p.bot || this.player(next)) return false;
    this.aux.set(next, this.aux.get(id));
    this.aux.delete(id);
    p.id = next;
    p.ack = 0;                                                    // the new page counts its actions from the start
    p.ep++;
    for (const key of ['seekerId', 'leaderId']) if (this[key] === id) this[key] = next;
    const swap = list => { for (let i = 0; i < list.length; i++) if (list[i] === id) list[i] = next; };
    if (this.call) { swap(this.call.targets); swap(this.call.answered); swap(this.call.failed); }
    for (const o of [this.call, this.slam, ...this.things, ...this.log]) if (o) for (const key of ['by', 'target']) if (o[key] === id) o[key] = next;
    return true;
  }

  createPlayer(id, name, bot) {
    const s = this.level.hiderSpawns[this.players.length % this.level.hiderSpawns.length];
    const p = {
      id, name, color: 0, bot, role: 'none', status: 'alive',
      ep: 1, x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: 0, crouch: false, sprint: false, air: false, moving: false,
      spot: -1, breath: 1, swingAt: 0, swingReadyAt: 0, callReadyAt: 0, tauntReadyAt: 0, revealUntil: 0,
      ult: 0, slamAt: 0, stunUntil: 0, stunDir: 0, stunKind: 0, score: 0, roundScore: 0, seeks: 0, catches: 0, caughtAt: 0, ack: 0, noSpotUntil: 0,
      planks: 0, bag: emptyBag(), found: false, job: JOB.NONE, jobId: 0, jobAt: 0, useReadyAt: 0, shotAt: 0, shotItem: 0,
    };
    this.players.push(p);
    this.addAux(p);
    return p;
  }

  addAux(p) {
    const aux = {
      history: [], credit: undefined, moveT: this.t,
      strideT: this.t, strideX: p.x, strideZ: p.z, stride: 0, airSince: 0, peak: 0,       // footstep and landing noise
      coughAt: 0, rustleAt: 0, survivedMs: 0, lastSeekT: 0, swing: null, slamAsked: -Infinity, wantColor: p.color,
      seenT: this.t, lag: 0, awayT: 0,                                          // his screen: when it was last heard of, how far it is behind; gone quiet since
      waveDone: false, waveT: 0, knockX: p.x, knockZ: p.z, jobX: p.x, jobZ: p.z,
      guard: {},                                                               // checkMove counts his searches here
      footY: p.air ? 0 : p.y, ledge: p.y, airMs: 0, groundMs: Infinity, hovers: false,                             // where the last jump started, what can be reached from there
    };
    if (p.bot) {
      const n = Number(p.id.slice(4)) || 0;
      Object.assign(aux, { brain: new BotBrain(p.id, this.seed + n * 7907 + this.round), actor: null, self: {}, seenEvent: this.eventId });
    }
    this.aux.set(p.id, aux);
    if (p.bot) this.syncActor(p, aux);
    return aux;
  }

  /** Humans get the colour they ask for unless another human has it; bots make room. */
  setColor(p, want) {
    this.aux.get(p.id).wantColor = want;
    const others = this.players.filter(q => q !== p);
    const free = except => PLAYER_COLORS.findIndex((_, i) => i !== except && !others.some(q => q.color === i));
    const color = others.some(q => q.color === want && (!q.bot || p.bot)) ? free(-1) : want;
    p.color = Math.max(0, color);
    const bot = others.find(q => q.bot && q.color === p.color);
    if (bot) bot.color = Math.max(0, free(p.color));
  }

  /** Whoever has been here longest, but not somebody whose page is gone. */
  electLeader() {
    const { humans } = this, here = humans.find(p => { const { awayT } = this.aux.get(p.id); return !awayT || this.t - awayT < LEADER_PATIENCE_MS; });
    this.leaderId = (here ?? humans[0])?.id ?? null;
  }

  /** The host tells who is out of touch just now. They keep their seat, but nobody waits for them. */
  setAway(id, away) {
    const aux = this.aux.get(id);
    if (aux) aux.awayT = away ? aux.awayT || this.t : 0;
  }

  /** How many bots there should be: the setting, but always enough for one seeker and one hider, and never over the limit. */
  wantedBots() {
    const humans = this.humans.length;
    const least = Math.max(MIN_PLAYERS - humans, this.settings.seekerMode === 'bot' ? 1 : 0);
    return clamp(Math.max(this.settings.bots, least), 0, MAX_PLAYERS - humans);
  }

  /** Only between rounds. */
  syncBots() {
    const bots = this.players.filter(p => p.bot), want = this.wantedBots();
    for (const b of bots.slice(want)) this.removePlayer(b.id);
    for (let n = bots.length; n < want; n++) {
      const taken = new Set(this.players.map(p => p.name));
      const p = this.createPlayer(`bot:${++this.botCount}`, BOT_NAMES.find(name => !taken.has(name)) ?? `Bot ${this.botCount}`, true);
      this.setColor(p, (this.botCount * 3) % PLAYER_COLORS.length);
    }
  }

  /** Makes room for a human: idle and caught bots go first, a seeking bot never leaves mid-round. */
  dropBot() {
    const rank = p => (p.status !== 'alive' ? 0 : p.role === 'none' ? 1 : 2);
    const bots = this.players.filter(p => p.bot && !(p.role === 'seeker' && isActive(this.phase))).sort((a, b) => rank(a) - rank(b));
    if (bots.length) this.removePlayer(bots[0].id);
    return bots.length > 0;
  }

  // ---- match flow -----------------------------------------------------------------------

  loadLevel(seed) {
    this.seed = seed;
    this.level = this.getLevel(seed);
    this.world = makeWorld(this.level);                       // doors shut, nothing damaged
    this.pieces = getBreakables(this.level);
    this.doorPiece = this.level.doors.map(d => this.pieces.findIndex(b => b.door === d.id));
    this.spotPiece = this.level.spots.map(s => this.pieces.findIndex(b => b.spot === s.id));
    this.doorT = this.level.doors.map(() => -1e9);                // when each door last moved
    this.shoveT = this.level.doors.map(() => -1e9);               // when he last ran one open
    (this.collapse ??= new Collapse(this)).reset();
    this.openings = getOpenings(this.level);
    this.doorOpening = this.level.doors.map(d => this.openings.findIndex(o => o.door === d.id));
    this.boardT = this.openings.map(() => -1e9);                  // when boards last went up or came down
  }

  setPhase(phase, ms) {
    this.phase = phase;
    this.phaseStart = this.t;
    this.phaseEnd = ms ? this.t + ms : 0;
    this.emit('phase', { phase });
  }

  startMatch() {
    this.round = 0;
    for (const p of this.players) Object.assign(p, { score: 0, roundScore: 0, seeks: 0, catches: 0 });
    this.startRound();
  }

  /**
   * Total rounds of this match. With the setting at 0 every human seeks once, counting those who join late;
   * a lone human plays two rounds, one in each role, and hides first: a first game must not begin with a blindfold.
   * With one round he seeks.
   */
  plannedRounds() {
    if (this.settings.rounds > 0) return this.settings.rounds;
    const humans = this.humans;
    if (humans.length === 1) return Math.max(2, this.round);
    if (this.settings.seekerMode === 'bot') return Math.max(1, humans.length, this.round);
    return Math.max(1, this.round + humans.filter(p => !p.seeks).length);
  }

  chooseSeeker() {
    const present = this.humans.filter(p => !this.aux.get(p.id).awayT), humans = present.length ? present : this.humans, bots = this.players.filter(p => p.bot);
    const botTurn = this.settings.seekerMode === 'bot' || !humans.length || (humans.length === 1 && this.settings.rounds !== 1 && this.round % 2 === 1);
    // Array.sort is stable, so join order decides last. Between matches whoever sought longest ago goes first.
    const pool = botTurn && bots.length ? bots : humans;
    return [...pool].sort((a, b) => a.seeks - b.seeks || this.aux.get(a.id).lastSeekT - this.aux.get(b.id).lastSeekT)[0];
  }

  startRound() {
    if (this.round > 0) this.loadLevel(nextSeed(this.seed));
    this.syncBots();
    this.round++;
    this.log = [];
    this.call = this.slam = this.results = null;
    const seeker = this.chooseSeeker();
    this.seekerId = seeker.id;
    seeker.seeks++;
    this.aux.get(seeker.id).lastSeekT = this.t;
    this.rounds = this.plannedRounds();
    const spawns = this.shuffledSpawns();
    for (const p of this.players) {
      p.role = p === seeker ? 'seeker' : 'hider';
      this.resetPlayer(p, p === seeker ? this.level.seekerSpawn : spawns.pop());
      p.planks = p === seeker ? 0 : BOARD.perRound;
    }
    this.defence.reset(this.players.filter(p => p.role === 'hider').length);
    this.setPhase(PHASE.HIDING, this.settings.hideSec * 1000);
  }

  startSeeking() {
    this.setPhase(PHASE.SEEKING, this.settings.seekSec * 1000);
    this.defence.wake();
    this.schedulePings();
    for (const p of this.players) {
      const aux = this.aux.get(p.id);
      Object.assign(aux, { strideT: this.t, strideX: p.x, strideZ: p.z, stride: 0, survivedMs: 0 });
      if (p.spot >= 0) this.scheduleRustle(aux);
    }
  }

  endRound(winner, reason) {
    this.call = null;
    this.things = this.things.filter(d => d.mode === THING.LYING);             // no clock rings on, no rocket hangs in the air
    for (const p of this.players) { p.revealUntil = 0; this.dropJob(p); }
    if (winner === 'hiders') for (const p of this.freeHiders) this.award(p, reason === 'timber' ? SCORE.timberBonus : SCORE.surviveBonus);
    if (reason === 'all_caught') this.award(this.seeker, SCORE.allCaught);
    this.rounds = this.plannedRounds();
    this.results = { winner, reason, final: this.round >= this.rounds };
    this.nextLevelReady = false;
    this.setPhase(PHASE.RESULTS, RESULTS_MS);
  }

  /** Runs whenever the cast changes; ends the round if it cannot go on, or if enough kids are in bed. Whoever leaves counts as bonked. */
  checkEnd() {
    if (!isActive(this.phase)) return;
    if (!this.seeker) this.endRound('hiders', this.wood.falls >= WOOD.falls ? 'timber' : 'seeker_left');
    else if (!this.players.some(p => p.role === 'hider')) this.endRound('seeker', 'no_hiders');
    else if (this.freeHiders.length <= (this.wood.falls >= WOOD.falls ? 0 : this.wood.kids - goalFor(this.wood.kids))) this.endRound('seeker', 'all_caught');
  }

  leaveResults() {
    if (this.results.final) this.toLobby(); else this.startRound();
  }

  toLobby() {
    this.loadLevel(nextSeed(this.seed));
    this.round = 0;
    this.seekerId = null;
    this.call = this.slam = this.results = null;
    this.defence.reset(0);
    this.log = [];
    const spawns = this.shuffledSpawns();
    for (const p of this.players) {
      p.role = 'none';
      this.resetPlayer(p, spawns.pop());
      p.planks = p.seeks = 0;
    }
    this.setPhase(PHASE.LOBBY, 0);
    this.syncBots();
    this.rounds = this.plannedRounds();
  }

  shuffledSpawns() {
    const list = [...this.level.hiderSpawns];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  /** Fresh start for a round or the lobby; scores, seeks and ack stay. */
  resetPlayer(p, spawn) {
    Object.assign(p, {
      status: 'alive', yaw: spawn.yaw, pitch: 0, spot: -1, breath: 1, swingAt: 0, swingReadyAt: 0, callReadyAt: 0, tauntReadyAt: 0,
      revealUntil: 0, roundScore: 0, caughtAt: 0, noSpotUntil: 0, ult: 0, slamAt: 0, stunUntil: 0, stunDir: 0, stunKind: 0,
    });
    Object.assign(this.aux.get(p.id), { history: [], swing: null, slamAsked: -Infinity, coughAt: 0, rustleAt: 0, survivedMs: 0, waveDone: false, waveT: 0 });
    this.place(p, spawn.x, spawn.y, spawn.z);
  }

  /** The host moves a player: a new epoch makes the client adopt the position and voids positions still in flight. */
  place(p, x, y, z) {
    const aux = this.aux.get(p.id);
    p.ep++;
    this.dropJob(p);
    Object.assign(p, { x, y, z, crouch: false, sprint: false, air: false, moving: false });
    Object.assign(aux, { credit: undefined, moveT: this.t, strideT: this.t, strideX: x, strideZ: z, stride: 0, airSince: 0, footY: y, ledge: y, airMs: 0, groundMs: Infinity, hovers: false });
    if (p.bot) this.syncActor(p, aux);
  }

  syncActor(p, aux) {
    const role = p.role === 'seeker' ? 'seeker' : 'hider';
    if (aux.actor?.role !== role) aux.actor = createActor(role, p.x, p.z, p.yaw);
    Object.assign(aux.actor, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: 0, vy: 0, vz: 0, crouch: p.crouch, grounded: true });
  }

  award(p, points) { p.score += points; p.roundScore += points; }

  emit(type, data) { this.log.push({ id: ++this.eventId, t: this.t, type, ...data }); }
  noise(kind, p, x = p.x, z = p.z, y = p.y, r = NOISE_RADIUS[kind]) { this.emit('noise', { x, y, z, r, kind, by: p.id }); }

  // ---- uplink ---------------------------------------------------------------------------

  /** `cs` must come from decodeClient. Safe to call repeatedly with the same state. */
  clientState(id, cs) {
    const p = this.player(id);
    if (!p || p.bot) return;
    this.seeScreen(this.aux.get(id), cs.t);
    if (this.phase === PHASE.LOBBY) {
      p.name = cs.name;
      if (cs.color !== this.aux.get(id).wantColor) this.setColor(p, cs.color);
    }
    if (cs.ep === p.ep) this.movePlayer(p, cs);
    const fresh = cs.actions.filter(a => a[0] > p.ack).sort((a, b) => a[0] - b[0]);
    for (const action of fresh) {
      if (action[0] <= p.ack) continue;                           // the same seq twice in one message
      p.ack = action[0];
      this.act(p, action);
    }
  }

  /** cs.t is the sim time the player's screen showed. Remembers how late his moves arrive; the bad moments count for a while. */
  seeScreen(aux, t) {
    const lag = clamp(this.t - t, 0, MAX_LAG_MS);
    aux.seenT = this.t - lag;
    aux.lag = Math.max(lag, aux.lag * 0.9);
  }

  movePlayer(p, cs) {
    const aux = this.aux.get(p.id);
    if (p.status !== 'alive') return;
    p.yaw = cs.yaw;
    p.pitch = cs.pitch;
    const settling = isSlamming(p, this.t) && this.t - p.slamAt < SLAM_SETTLE_MS, stunned = this.t < p.stunUntil || (p.role === 'seeker' && this.t < this.wood.joltUntil);
    if (moveMods(this, p).frozen && !settling && !stunned && !p.job) { this.sink(p, cs); aux.moveT = this.t; return; }
    const role = p.role === 'seeker' ? 'seeker' : 'hider', dt = this.t - aux.moveT, slow = p.role === 'seeker' ? this.defence.speedLimit(aux.lag) : 1;
    const speed = slow < 1 && this.phaseEnd - this.t > FINAL.lastMs ? slow / FINAL_SPEEDUP : slow;       // checkMove allows for the haste of the last seconds, all the time
    if (role === 'seeker' && !stunned) this.shove(p, cs.x - p.x, cs.z - p.z);
    const check = () => checkMove(this.world, role, p, cs, dt, aux.credit, { guard: aux.guard, now: this.t, speed, doors: role !== 'seeker' });      // no leaf stops him, only boards
    let move = check();
    if (!move.ok) move = this.asBeforeShut(p, check) ?? move;
    if (stunned && Math.hypot(cs.x - aux.knockX, cs.z - aux.knockZ) > KNOCK_MAX + body(p).sprint * (aux.lag + KNOCK_NEWS_MS) / 1000) move = { ...move, ok: false };      // knocked down, not running
    if (!move.ok) this.place(p, p.x, p.y, p.z);
    else if (this.isFlying(p, aux, cs, dt)) { this.place(p, p.x, floorUnder(this.world, p.x, p.y, p.z, body(p).radius), p.z); move = { ...move, ok: false }; }
    aux.credit = move.credit;                                     // a refused move does not refill the budget
    aux.moveT = this.t;
    if (move.ok) Object.assign(p, { x: cs.x, y: cs.y, z: cs.z, crouch: cs.crouch && body(p).canCrouch, sprint: cs.sprint, air: cs.air, moving: cs.moving });
    if (p.job && (p.air || Math.hypot(p.x - aux.jobX, p.z - aux.jobZ) > JOB_DRIFT)) this.dropJob(p);
  }

  /** Whoever cannot move, because he is held, lies there or slams, still goes down with the floor under him: that much his client is believed. */
  sink(p, cs) {
    if (p.spot >= 0 || cs.y > p.y - 0.02 || Math.hypot(cs.x - p.x, cs.z - p.z) > 0.5) return;
    const floor = floorUnder(this.world, p.x, p.y + 0.02, p.z, body(p).radius);
    if (floor < p.y - 0.02) { p.y = Math.max(cs.y, floor); p.air = p.y > floor + 0.05; }
  }

  /** checkMove judges single moves; this adds them up. Jumps start from something and end soon. Remembers ledges that have just been smashed. */
  isFlying(p, aux, { x, y, z }, dt) {
    const near = this.ledgeUnder(x, y, z), grounded = y - near < 0.35;
    // the highest ledge around here that he can have jumped to, one after the other
    let ledge = grounded ? near : Math.max(aux.ledge, near);
    for (let last = -1; ledge > last;) { last = ledge; ledge = Math.max(ledge, this.ledgeUnder(x, Math.min(y, ledge) + JUMP_REACH, z)); }
    aux.ledge = ledge;
    const ms = Math.min(dt, 3 * SEND_MS);
    if (grounded) { aux.groundMs = (aux.airMs ? 0 : aux.groundMs) + ms; aux.airMs = 0; aux.hovers = false; return false; }
    if (!aux.airMs) aux.hovers = aux.groundMs < HOP_REST_MS;
    aux.airMs += ms;
    if (aux.airMs > HOP_MS) aux.hovers = true;                                 // no jump lasts that long: for traps his feet are on the floor
    return y > ledge + JUMP_REACH + 0.1 || aux.airMs > AIRTIME_MS;
  }

  /** The highest top within 1 m that has air above it. Most boxes of a wall are only parts of it, with the next one on top. */
  ledgeUnder(x, y, z) {
    const tops = [], inside = (v, a, b) => (b - a < 0.1 ? (a + b) / 2 : clamp(v, a + 0.05, b - 0.05));
    floorUnder(this.world, x, y, z, 1, s => { if (s.top > 0) tops.push(s); return false; });
    const free = s => !overlaps(this.world, inside(x, s.x0, s.x1), s.top + 0.02, inside(z, s.z0, s.z1), 0.04, 0.5, { doors: false });
    return tops.sort((a, b) => b.top - a.top).find(free)?.top ?? 0;
  }

  /** Runs `check` with the ways near p that were closed a moment ago still open; undefined if there are none. */
  asBeforeShut(p, check) {
    const { doors, boards } = this.world, fresh = at => this.t - at < DOOR_GRACE_MS, close = o => Math.abs(o.y - p.y) < 3 && Math.hypot(o.x - p.x, o.z - p.z) < 3;
    const shut = this.level.doors.filter((d, i) => !doors[i] && fresh(this.doorT[i]) && close(d)).map(d => d.id);
    const nailed = this.openings.filter((o, i) => boards[i] && fresh(this.boardT[i]) && close(o)).map(o => [o.index, boards[o.index]]);
    if (!shut.length && !nailed.length) return undefined;
    for (const i of shut) doors[i] = true;
    for (const [i] of nailed) boards[i] = 0;
    const result = check();
    for (const i of shut) doors[i] = false;
    for (const [i, left] of nailed) boards[i] = left;
    return result;
  }

  // ---- actions --------------------------------------------------------------------------

  /** Runs one action of a human or bot. Everything is re-checked; whatever is not allowed is silently dropped. */
  act(p, [, type, ...args]) {
    const leads = p.id === this.leaderId, able = p.status === 'alive' && this.t >= p.stunUntil, free = able && p.spot < 0;
    const hides = p.role === 'hider' && able, seeks = p.role === 'seeker' && this.phase === PHASE.SEEKING && !isSlamming(p, this.t) && this.t >= p.stunUntil && this.t >= this.wood.joltUntil && !isDown(this.wood, this.t);
    const hunted = hides && this.phase === PHASE.SEEKING;
    switch (type) {
      case 'start': if (leads && this.phase === PHASE.LOBBY) this.startMatch(); break;
      case 'skip': if (leads && this.phase === PHASE.RESULTS && this.mayBuild()) this.leaveResults(); break;      // not 'start': a second click must not start the next match
      case 'lobby':
        if (leads && this.phase !== PHASE.LOBBY && this.mayBuild()) this.toLobby();
        break;
      case 'settings':
        if (!leads || this.phase !== PHASE.LOBBY) break;
        this.settings = cleanSettings(args[0], this.settings);
        this.syncBots();
        this.rounds = this.plannedRounds();
        break;
      case 'door': if (free && !moveMods(this, p).frozen) this.useDoor(p, args[0]); break;
      case 'enter': if (hides && free && isActive(this.phase)) this.enterSpot(p, args[0]); break;
      case 'leave': if (hides && !free && isActive(this.phase)) this.leaveSpot(p); break;
      case 'board': if (hides && free && isActive(this.phase)) this.startBoarding(p, args[0]); break;
      case 'stop': this.dropJob(p); break;
      case 'use': case 'swap': case 'search': case 'take': if (hides && free && isActive(this.phase)) this.defence.act(p, type, args); break;
      case 'swing': if (seeks) this.startSwing(p, ...args); break;
      case 'call': if (seeks) this.startCall(p); break;
      case 'slam': if (seeks) this.startSlam(p); break;
      case 'answer': if (p.status === 'alive') this.answerCall(p); break;         // even lying on the floor
      case 'taunt': if (hunted) this.taunt(p); break;
    }
  }

  mayBuild() {
    if (this.houses < 1) return false;
    this.houses--;
    return true;
  }

  /** Nothing but `target` solids between two points: how a hand or a bat gets there. */
  touches(x0, y0, z0, x1, y1, z1, target) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, d = Math.hypot(dx, dy, dz);
    if (d < 1e-6) return true;
    const hit = raycast(this.world, x0, y0, z0, dx / d, dy / d, dz / d, d);
    return !hit || target(hit.solid);
  }

  /** Is there a whole window in between? For touches() it is not there. */
  throughGlass(x, y, z, x1, y1, z1) {
    const d = Math.hypot(x1 - x, y1 - y, z1 - z) || 1;
    return panesBetween(this.world, { x, y, z }, [(x1 - x) / d, (y1 - y) / d, (z1 - z) / d], d).length > 0;
  }

  useDoor(p, id) {
    const door = this.level.doors[id];
    if (!door || this.isBroken(this.doorPiece[id]) || this.world.boards[this.doorOpening[id]] || this.t - this.doorT[id] < DOOR.toggleCooldownMs) return;
    if (Math.abs(door.y - p.y) > SAME_FLOOR || Math.hypot(door.x - p.x, door.z - p.z) > DOOR.reach + REACH_SLACK || !this.handsOn(p, door, s => s.door === id)) return;
    if (this.world.doors[id] && this.isDoorwayBlocked(door)) return;
    this.setDoor(id, !this.world.doors[id], p);
  }

  /** Nothing between a player and an opening. Looks at it from just in front, on the player's side: walls hide the hole itself at a shallow angle. */
  handsOn(p, { x, y, z, axis }, target) {
    const side = (axis === 'x' ? p.z - z : p.x - x) < 0 ? -0.35 : 0.35;
    return this.touches(p.x, p.y + 1, p.z, axis === 'x' ? x : x + side, y + 1, axis === 'x' ? z + side : z, target);
  }

  isDoorwayBlocked({ box }) {
    return this.players.some(q => q.status === 'alive' && q.spot < 0
      && distToBox(box, q.x, q.z) < body(q).radius && q.y < box.y1 && q.y + body(q).height > box.y0);
  }

  /** Tung Tung runs shut doors open, along the step (dx, dz) he has made or is about to make. */
  shove(p, dx, dz) {
    for (const id of shoveDoors(this.world, p, dx, dz, Math.hypot(dx, dz))) {
      if (this.t - this.shoveT[id] < SHOVE_NOISE_MS) { this.doorT[id] = this.t; continue; }
      this.shoveT[id] = this.t; this.setDoor(id, true, p);
    }
  }

  setDoor(id, open, by) {
    this.world.doors[id] = open;
    this.doorT[id] = this.t;
    this.emit('door', { door: id, open, by: by.id, x: this.level.doors[id].x, y: this.level.doors[id].y, z: this.level.doors[id].z, r: NOISE.doorRadius });
  }

  // ---- boarding up ----------------------------------------------------------------------

  /** Starts nailing up an opening, or pulling the boards off if it has some. Takes a while: see stepBoarding. */
  startBoarding(p, op) {
    const o = this.openings[op], left = this.world.boards[op];
    if (!o || p.job || p.air || this.t - this.boardT[op] < BOARD_SETTLE_MS || !(left || (p.planks > 0 && holdsBoards(o, this.world.ruin)))) return;
    if (Math.abs(o.y - p.y) > SAME_FLOOR || Math.hypot(o.x - p.x, o.z - p.z) > BOARD.reach + REACH_SLACK) return;
    if (!this.handsOn(p, o, s => s.board === op || s.brk === o.piece) || (!left && !this.shutOpening(o, p))) return;
    this.startJob(p, JOB.BOARD, op);
  }

  /** Something that takes a while and both hands: he stands still. */
  startJob(p, job, jobId) {
    Object.assign(p, { job, jobId, jobAt: this.t, moving: false, sprint: false });
    Object.assign(this.aux.get(p.id), { jobX: p.x, jobZ: p.z });
  }
  dropJob(p) { p.job = JOB.NONE; p.jobId = p.jobAt = 0; }

  /** Makes an opening ready for planks: nobody in it, the door shut (if there still is one). */
  shutOpening(o, by) {
    if (this.players.some(q => q.status === 'alive' && q.spot < 0 && Math.abs(q.y - o.y) < 2.5 && distToBox(o.box, q.x, q.z) < IN_OPENING)) return false;
    if (o.door < 0 || !this.world.doors[o.door] || this.isBroken(o.piece)) return true;
    if (this.isDoorwayBlocked(this.level.doors[o.door])) return false;
    this.setDoor(o.door, false, by);
    return true;
  }

  stepBoarding(p, dt) {
    const op = p.jobId, spent = this.t - p.jobAt, prying = this.world.boards[op] > 0, knocks = ms => Math.floor(ms / BOARD.knockEveryMs);
    if (spent < (prying ? BOARD.pryMs : BOARD.buildMs)) {
      if (!prying && knocks(spent) > knocks(spent - dt)) this.noise('hammer', p);
      return;
    }
    this.dropJob(p);
    if (!prying && !(holdsBoards(this.openings[op], this.world.ruin) && this.shutOpening(this.openings[op], p))) return;
    if (!prying) p.planks--;
    this.setBoards(op, prying ? 0 : BOARD.hp);
    this.emit(prying ? 'boardOff' : 'boardUp', { op, by: p.id });
  }

  setBoards(op, left) {
    if (!left !== !this.world.boards[op]) {
      this.boardT[op] = this.t;
      for (const p of this.players) if (p.job === JOB.BOARD && p.jobId === op) this.dropJob(p);         // somebody else was quicker
    }
    this.world.boards[op] = left;
  }

  enterSpot(p, id) {
    const spot = this.level.spots[id];
    if (!spot || this.isBroken(this.spotPiece[id]) || this.t < p.noSpotUntil - TIMER_SLACK_MS || this.players.some(q => q.spot === id)) return;
    const aux = this.aux.get(p.id);
    if (aux.waveT && !aux.waveDone) return;                       // the shock wave has him: jump or fall, no hiding
    const { box, exit } = spot, nx = clamp(p.x, box.x0, box.x1), nz = clamp(p.z, box.z0, box.z1);
    if (Math.abs(spot.y - p.y) > SAME_FLOOR || Math.min(Math.hypot(nx - p.x, nz - p.z), Math.hypot(exit.x - p.x, exit.z - p.z)) > SPOT.reach + REACH_SLACK) return;
    const own = s => s.prop === spot.prop, y = spot.y + Math.min(0.9, (box.y1 - spot.y) * 0.7);
    const reachable = [0.6, 1].some(h => [[nx, nz], [spot.x, spot.z], [exit.x, exit.z]]
      .some(([x, z]) => this.touches(p.x, p.y + h, p.z, x, y, z, own) && !this.throughGlass(p.x, p.y + h, p.z, x, y, z)));
    if (!reachable) return;
    p.spot = id;
    this.place(p, spot.x, spot.y, spot.z);
    aux.coughAt = 0;
    this.scheduleRustle(aux);
    this.emit('enter', { by: p.id, spot: id });
  }

  leaveSpot(p) {
    const id = p.spot;
    this.throwOut(p);
    this.emit('leave', { by: p.id, spot: id });
  }

  scheduleRustle(aux) { aux.rustleAt = this.t + SPOT.rustleMinMs + this.rand() * (SPOT.rustleMaxMs - SPOT.rustleMinMs); }

  taunt(p) {
    if (this.t < p.tauntReadyAt - TIMER_SLACK_MS) return;
    p.tauntReadyAt = this.t + TAUNT.cooldownMs;
    const s = this.seeker, points = ears(s, p) <= TAUNT.radius ? TAUNT.points : 0;
    this.award(p, points);
    this.emit('taunt', { by: p.id, points });
    this.noise('taunt', p);
  }

  // ---- the Sahur call -------------------------------------------------------------------

  startCall(p) {
    if (this.t < p.callReadyAt - TIMER_SLACK_MS || this.call) return;
    p.callReadyAt = this.t + callRest(this.wood.kids);
    const targets = this.freeHiders.filter(q => ears(q, p) <= CALL.radius && !this.looksAt(p, q)).map(q => q.id);
    this.call = { at: this.t, by: p.id, x: p.x, y: p.y, z: p.z, targets, answered: [], failed: [], done: false };
    this.emit('call', { by: p.id, x: p.x, y: p.y, z: p.z });
  }

  /** Does he see that one standing before him? Then there is nothing to ask, and nothing to answer. */
  looksAt(p, q) {
    return q.spot < 0 && Math.hypot(q.x - p.x, q.z - p.z) <= PANIC_R && Math.abs(angDiff(Math.atan2(p.x - q.x, p.z - q.z), p.yaw)) < CALL.sight
      && lineOfSight(this.world, { x: p.x, y: p.y + ROLE.seeker.eye, z: p.z }, { x: q.x, y: q.y + 0.7, z: q.z });
  }

  answerCall(p) {
    const c = this.call;
    if (!c || c.done || !c.targets.includes(p.id) || c.answered.includes(p.id) || c.failed.includes(p.id)) return;
    if (this.t < thirdBeat(c) + CALL.answerFromMs - TIMER_SLACK_MS) { c.failed.push(p.id); return; }
    c.answered.push(p.id);
    this.emit('answer', { by: p.id });
  }

  stepCall() {
    const c = this.call;
    if (!c) return;
    const awaited = this.freeHiders.filter(p => c.targets.includes(p.id) && !c.answered.includes(p.id) && !c.failed.includes(p.id));
    const late = Math.max(ANSWER_GRACE_MS, ...awaited.map(p => this.aux.get(p.id).lag + TICK_MS));
    const closes = thirdBeat(c) + CALL.answerFromMs + CALL.answerWindowMs + late;
    if (!c.done && this.t >= closes) {
      c.done = true;
      for (const p of this.freeHiders) {
        if (!c.targets.includes(p.id) || c.answered.includes(p.id)) continue;
        if (!c.failed.includes(p.id)) c.failed.push(p.id);
        p.revealUntil = this.t + CALL.revealMs;
        this.emit('reveal', { target: p.id, x: p.x, y: p.y, z: p.z });
      }
    }
    if (this.t >= closes + CALL_LINGER_MS) this.call = null;
  }

  // ---- the bat --------------------------------------------------------------------------

  startSwing(p, yaw = p.yaw, pitch = p.pitch, rt = this.t) {
    if (this.t < p.swingReadyAt - TIMER_SLACK_MS) return;
    p.yaw = yaw; p.pitch = pitch;
    p.swingAt = this.t;
    p.swingReadyAt = Math.max(this.t, p.swingReadyAt) + SWING.cooldownMs;
    this.aux.get(p.id).swing = { at: this.t, rewind: clamp(this.t - rt, 0, SWING.maxRewindMs), tested: false, spent: false };
    this.emit('swing', { by: p.id });
  }

  stepSwing(p) {
    const aux = this.aux.get(p.id), swing = aux.swing;
    if (!swing || this.t < swing.at + SWING.windupMs) return;
    if (!swing.spent) this.strike(p, swing);
    if (this.defence.batted(p)) swing.struck = true;
    if (this.t < swing.at + SWING.windupMs + SWING.activeMs) return;
    aux.swing = null;
    if (!swing.struck) {
      p.swingReadyAt += SWING.whiffExtraMs;
      this.emit('whiff', { by: p.id });
    }
    if (this.t - aux.slamAsked < SLAM_ASKED_MS) this.startSlam(p);
  }

  /**
   * One tick of the bat being live. Hiders are tested where the seeker saw them. If there are none, the first tick may hit a
   * piece of the map instead, and that stops the bat: nobody behind it gets hurt.
   */
  strike(p, swing) {
    const at = this.t - swing.rewind;
    for (const q of this.freeHiders) {
      const s = this.sample(q, at);
      if (s.spot < 0 && this.batHits(p, s)) { swing.struck = true; this.catchHider(p, q); }
    }
    if (swing.tested || swing.struck) return;
    swing.tested = true;
    const target = this.targetInArc(p);
    if (!target) return;
    swing.struck = swing.spent = true;
    if (target.left) {
      this.setBoards(target.op, target.left - 1);
      this.emit('boardHit', { op: target.op, by: p.id, left: target.left - 1 });
      if (target.left > 1 || this.isBroken(target.piece.id)) return;                  // the last hit takes the door or window along
    }
    const { piece } = target;
    if (piece.spot >= 0) {
      const found = this.freeHiders.find(q => this.sample(q, at).spot === piece.spot);
      this.emit('search', { by: p.id, spot: piece.spot, found: !!found });
      if (found) this.catchHider(p, found);
      const late = this.players.find(q => q.spot === piece.spot);        // slipped in just now, after the seeker had aimed
      if (late) this.throwOut(late);
    }
    const blow = (b, { x, y, z }) => this.wreck(this.world.ruin.hit(hitCode(b, x, y, z, p.x, p.y + HAND, p.z)), undefined, true);
    const c = blow(piece, target.at);
    // Glass alone does not stop a bat: the same blow cracks the wall under the window, so the next one there lets him through.
    if (piece.kind === 'window') blow(this.pieces[piece.host], { ...target.at, y: piece.storey * STOREY_H + KNEE });
    this.emit(c.out.length || c.broken.length ? 'break' : 'crack', { piece: piece.id, by: p.id });
  }

  /** Everything that follows from a change of the ruin: collision, doors that are gone, people whose cover is gone, boards without a frame, loot. */
  wreck(c, thrown, byBat = false) {
    applyChange(this.world, c);
    for (const id of c.broken) {
      const b = this.pieces[id];
      if (b.door >= 0) this.world.doors[b.door] = true;
      const op = this.openings.find(o => o.piece === id);
      if (op && this.world.boards[op.index]) this.setBoards(op.index, 0);
      const inside = b.spot >= 0 && this.players.find(q => q.spot === b.spot);
      if (inside) { this.throwOut(inside); thrown?.(inside); }
      if (b.prop >= 0) this.defence.boxBroken(b.prop, byBat);
    }
    for (const o of this.openings) if (this.world.boards[o.index] && c.touched.has(this.pieces[o.piece].host) && !holdsBoards(o, this.world.ruin)) this.setBoards(o.index, 0);
    return c;
  }

  inArc(p, x, z, slack = 0) {
    const angle = Math.atan2(-(x - p.x), -(z - p.z));
    return Math.abs(angDiff(angle, p.yaw)) <= SWING.arcDeg * Math.PI / 360 + slack;
  }

  batHits(p, s) {
    const r = ROLE.hider.radius, d = Math.hypot(s.x - p.x, s.z - p.z), dy = s.y - p.y;
    if (d - r > SWING.range || dy > SWING.vertical || dy < -s.h - 0.4) return false;
    if (d > 0.4 && !this.inArc(p, s.x, s.z, Math.atan2(r, d))) return false;
    return [0.9, 0.5].some(k => this.touches(p.x, p.y + 1.5, p.z, s.x, s.y + s.h * k, s.z, () => false));
  }

  /**
   * What the bat hits: { piece, at: point } or, for boards, { piece behind them, op, left, at }. Near and straight ahead, with nothing else
   * in the way. Hiding spots win close calls against the wall they stand at, because that is what the player is after.
   */
  targetInArc(p) {
    let best = null, bestScore = Infinity;
    const half = SWING.arcDeg * Math.PI / 360, hand = p.y + HAND, { boards, doors } = this.world;
    const consider = (target, score) => { if (score < bestScore) { best = target; bestScore = score; } };
    const things = this.openings.filter(o => boards[o.index]).map(o => ({ piece: this.pieces[o.piece], box: o.box, x: o.x, z: o.z, op: o.index, left: boards[o.index] }));
    for (const b of this.pieces) if (b.kind !== 'wall' && b.kind !== 'slab' && !this.isBroken(b.id) && !(b.door >= 0 && doors[b.door])) things.push({ piece: b, box: b.box, x: b.x, z: b.z });
    for (const t of things) {
      const { box, piece: b, left } = t, x = clamp(p.x, box.x0, box.x1), z = clamp(p.z, box.z0, box.z1), d = Math.hypot(x - p.x, z - p.z);
      if (d > SWING.range || p.y > box.y1 + 1 || p.y + 2.2 < box.y0) continue;
      const y = box.y0 + Math.min(1.1, (box.y1 - box.y0) * 0.7);
      for (const [tx, tz] of [[x, z], [t.x, t.z]]) {
        const off = d < 0.05 ? 0 : Math.abs(angDiff(Math.atan2(p.x - tx, p.z - tz), p.yaw));
        const score = d + off * 0.6 - (left || b.spot >= 0 ? 0.4 : 0);          // aim a little for the things he is after
        if (off <= half && this.touches(p.x, hand, p.z, tx, y, tz, s => (left ? s.board === t.op : s.brk === b.id))) consider({ ...t, at: { x: tx, y, z: tz } }, score);
      }
    }
    // Walls: whatever a fan of rays runs into at chest height, or below a window without glass. Looking steeply up or down: the ceiling or the floor.
    const steep = Math.abs(p.pitch) > STEEP;
    const cast = (turn, pitch, reach, low, x = p.x, z = p.z) => {
      const cos = Math.cos(pitch), dx = -Math.sin(p.yaw + turn) * cos, dy = Math.sin(pitch), dz = -Math.cos(p.yaw + turn) * cos;
      const hit = raycast(this.world, x, hand, z, dx, dy, dz, reach), b = this.pieces[hit?.solid.brk], y = hand + dy * hit?.dist;
      return b && (b.kind === 'wall' ? !low || y > b.box.y0 + STEP_UP : steep && b.kind === 'slab') && { piece: b, d: hit.dist, at: { x: x + dx * hit.dist, y, z: z + dz * hit.dist } };
    };
    // Where there is a way through already a blow does nothing more: the next one lands beside it. Whoever goes on beating the floor works back to his own feet, and falls.
    const { ruin } = this.world, spent = ({ piece: b, at }) => ruin.isSpent(hitCode(b, at.x, at.y, at.z, p.x, hand, p.z));
    // A wall he has begun to open comes before the one behind it that shows through the peephole.
    const begun = ({ piece: b, at }) => { const m = !steep && ruin.places.get(ruin.aim(hitCode(b, at.x, at.y, at.z, p.x, hand, p.z))); return m && m.blows < needOf(b) ? 0.5 * m.blows / needOf(b) : 0; };
    for (const [turn, tilt] of steep ? STEEP_FAN : WALL_FAN) {
      const hit = steep ? cast(turn, Math.sign(p.pitch) * Math.min(1.5, Math.abs(p.pitch) + tilt), SWING.range + 0.2) : cast(turn, -0.08, SWING.range) || cast(turn, -0.65, SWING.range, true);
      const more = hit ? begun(hit) : 0;
      if (hit && !(steep && spent(hit))) consider(hit, (steep ? 1.5 : hit.d) + Math.abs(turn) * 0.6 + (tilt > 0 ? tilt * 0.25 : -tilt * 0.6) + (!steep && !more && spent(hit) ? 9 : 0) - more + (steep && p.pitch < 0 && hit.piece.kind === 'wall' ? 1 : 0));      // who beats the floor beside a wall means the floor, also when the next board is under his own feet
    }
    if (steep && p.pitch < 0) {                                                // once the hole before him is wide enough for him, the boards he stands on are next
      const far = Math.min(1, HAND / Math.tan(-p.pitch)), open = floorUnder(this.world, p.x - Math.sin(p.yaw) * far, p.y + 0.05, p.z - Math.cos(p.yaw) * far, ROLE.seeker.radius) < p.y - 0.5;
      for (const [x, z] of UNDERFOOT) { const hit = cast(0, -1.57, SWING.range, false, p.x + x, p.z + z); if (hit && !spent(hit)) consider(hit, open ? 1.4 : 2); }
      // and at last the splinters at the rim of the hole that still bear him, which lie between those rays
      floorUnder(this.world, p.x, p.y + 0.05, p.z, ROLE.seeker.radius, s => {
        const b = this.pieces[s.brk]; if (b?.kind !== 'slab' || Math.abs(s.top - p.y) > 0.1) return false;
        const x = clamp(p.x, s.x0 + 0.05, s.x1 - 0.05), z = clamp(p.z, s.z0 + 0.05, s.z1 - 0.05), hit = { piece: b, at: { x, y: s.top, z } }; if (!spent(hit)) consider(hit, 2.2 + Math.hypot(x - p.x, z - p.z)); return false;
      });
    }
    return best;
  }

  isBroken(piece) { return this.world.ruin.isGone(piece); }

  catchHider(p, q) {
    const spot = this.level.spots[q.spot];
    q.status = 'caught';
    q.caughtAt = this.t;
    this.defence.bonked(q);
    q.revealUntil = q.stunUntil = 0;
    q.spot = -1;
    if (spot) this.place(q, spot.exit.x, spot.y, spot.exit.z); else this.place(q, q.x, q.y, q.z);
    p.catches++;
    p.ult = Math.min(1, p.ult + SLAM.catchCharge);
    this.award(p, SCORE.catch);
    this.emit('hit', { by: p.id, target: q.id, x: q.x, y: q.y, z: q.z });
  }

  // ---- the ground slam --------------------------------------------------------------------

  /** Asked for in the middle of a swing, it follows the swing: on his own screen the bat may long be down. */
  startSlam(p) {
    const aux = this.aux.get(p.id);
    if (p.ult < 0.999 || this.slam || (this.call && !this.call.done)) return;
    if (aux.swing) { aux.slamAsked = this.t; return; }
    aux.slamAsked = -Infinity;
    p.ult = 0;
    p.slamAt = this.t;
    this.emit('slam', { by: p.id, x: p.x, y: p.y, z: p.z });
  }

  /** How far the shock wave has come, in metres. */
  waveFront() { return clamp((this.t - this.slam.at) / 1000 * SLAM.speed, 0, SLAM.radius); }

  stepSlam(seeker, dt) {
    if (seeker.slamAt && !this.slam && this.t >= seeker.slamAt + SLAM.windupMs) {
      const { ruin } = this.world, full = CODES * Math.floor(SLAM.radius / REACH_STEP); let { x } = seeker;
      while (ruin.log.includes(slamCode(this.pieces, x, seeker.z, storeyAt(seeker.y)) + full)) x += x < 20 ? REACH_STEP : -REACH_STEP;       // the same spot twice would do nothing
      this.slam = { at: seeker.slamAt + SLAM.windupMs, x, y: floorUnder(this.world, seeker.x, seeker.y, seeker.z, 0.3), z: seeker.z, by: seeker.id };
      for (const aux of this.aux.values()) Object.assign(aux, { waveDone: false, waveT: 0 });
      this.emit('impact', { by: seeker.id, x: seeker.x, y: this.slam.y, z: seeker.z });
    }
    if (!seeker.slamAt) seeker.ult = Math.min(1, seeker.ult + dt / Math.min(SLAM.chargeMs, this.settings.seekSec * 1000 * CHARGE_SHARE));
    if (!this.slam) return;
    const { x, z } = this.slam, front = this.waveFront(), spent = this.t - dt - this.slam.at > SLAM.radius / SLAM.speed * 1000;
    for (const p of this.freeHiders) if (p.spot < 0) this.meetWave(p);
    if (spent) return;
    for (const o of this.openings) if (this.world.boards[o.index] && o.storey === storeyAt(this.slam.y) && breakDistance(o, x, z) <= front) this.setBoards(o.index, 0);
    this.defence.slammed(x, z, storeyAt(this.slam.y), front);
    this.wreck(this.world.ruin.slamTo(slamCode(this.pieces, x, z, storeyAt(this.slam.y)), front), q => this.knock(q));
  }

  /**
   * The wave passes a free hider once: when it does so on his own screen, which is behind by the trip there and back. Whether
   * he was in the air is judged a little later, when his jump has had time to arrive.
   */
  meetWave(p) {
    const aux = this.aux.get(p.id), now = this.t - aux.lag;
    if (aux.waveDone) return;
    if (!aux.waveT) {
      const run = (now - this.slam.at) / 1000 * SLAM.speed, d = Math.hypot(p.x - this.slam.x, p.z - this.slam.z);
      const up = Math.round((p.y - this.slam.y) / STOREY_H), reach = up === 0 ? SLAM.radius : up === 1 ? SLAM.near : -1;
      if (d <= Math.min(run, reach) && run <= reach + WAVE_GRACE_MS / 1000 * SLAM.speed) aux.waveT = now;
      return;
    }
    const jumped = aux.history.some(s => s.seen >= aux.waveT - WAVE_EARLY_MS && s.lift >= SLAM.dodgeHeight);
    if (jumped) { aux.waveDone = true; this.emit('dodge', { by: p.id }); }
    else if (now >= aux.waveT + WAVE_GRACE_MS) this.knock(p);
  }

  /** Knocked down by the wave. */
  knock(p) {
    this.aux.get(p.id).waveDone = true;
    this.tumble(p, { dx: p.x - this.slam.x, dz: p.z - this.slam.z, v: SLAM.knockOut, up: SLAM.knockUp, ms: SLAM.stunMs, kind: 0 });
    this.emit('knock', { target: p.id });
  }

  /**
   * A kid off his feet for `ms`, thrown towards (dx, dz). kind: see STUN in arms.js. A client launches its own actor when it sees stunUntil
   * rise; bots are launched here.
   */
  tumble(p, { dx, dz, v, up, ms, kind }) {
    Object.assign(p, { stunUntil: Math.max(p.stunUntil, this.t + ms), stunDir: dirOf(dx, dz), stunKind: kind });
    this.dropJob(p);
    this.launch(p, p.stunDir, v, up);
  }

  /** Sends a body flying and lets the client's version of that pass the check of moves. */
  launch(p, dir, v, up) {
    const aux = this.aux.get(p.id), yaw = yawOf(dir);
    Object.assign(aux, { knockX: p.x, knockZ: p.z, credit: undefined, moveT: this.t });
    if (p.bot && (v || up)) Object.assign(aux.actor, { vx: -Math.sin(yaw) * v, vz: -Math.cos(yaw) * v, vy: up, grounded: false });
  }

  /**
   * A falling floor has got somebody: he was on it (how 'ride') or under it ('under'). A kid only lies there for a moment. It costs Tung Tung
   * wood, see Defence.crushed. The one place to change what a collapse does to people.
   */
  crush(p, { bay, how }) {
    const aux = this.aux.get(p.id);
    if (p.role === 'seeker' && !this.defence.crushed(p, bay, how)) return;
    p.stunUntil = Math.max(p.stunUntil, this.t + COLLAPSE.stunMs); p.stunKind = STUN.CRUSH;
    this.dropJob(p); aux.swing = null;
    Object.assign(aux, { knockX: p.x, knockZ: p.z, credit: undefined, moveT: this.t });
    this.emit('knock', { target: p.id });
  }

  /** Whatever Tung Tung lands on after a deep fall is firewood: on a table under the rim of a hole he could neither stand nor get off. */
  crashOnto(p) {
    const r = ROLE.seeker.radius;
    for (const b of this.pieces) if (b.kind === 'prop' && !this.isBroken(b.id) && Math.abs(b.box.y1 - p.y) < 0.1 && p.x + r > b.box.x0 && p.x - r < b.box.x1 && p.z + r > b.box.z0 && p.z - r < b.box.z1) {
      const c = this.wreck(this.world.ruin.hit(hitCode(b, p.x, b.box.y1, p.z, p.x, p.y + HAND, p.z)));
      if (c.broken.length) this.emit('break', { piece: b.id, by: p.id });
    }
  }

  /** Out of a hiding spot, by choice or because it has just been smashed. */
  throwOut(p) {
    const { exit } = this.level.spots[p.spot];
    p.spot = -1;
    p.noSpotUntil = this.t + SPOT.reenterMs;
    this.place(p, exit.x, exit.y, exit.z);
  }

  // ---- position history (lag compensation) ----------------------------------------------

  record(p) {
    const aux = this.aux.get(p.id), { history } = aux;
    if (!p.air) aux.footY = p.y;                                  // falling off broken furniture is no jump
    const h = p.crouch ? ROLE.hider.crouchHeight : ROLE.hider.height;
    history.push({ t: this.t, x: p.x, y: p.y, z: p.z, h, yaw: p.yaw, lift: p.y - aux.footY, spot: p.spot, ep: p.ep, seen: p.bot ? this.t : aux.seenT });
    while (history[0].t < this.t - HISTORY_MS) history.shift();
  }

  /** Where the player was at time t, as far back as the history goes. */
  sample(p, t) {
    const history = this.aux.get(p.id).history;
    if (!history.length) return { t: this.t, x: p.x, y: p.y, z: p.z, h: body(p).height, yaw: p.yaw, lift: 0, spot: p.spot, ep: p.ep, seen: this.t };        // the first tick of a new host
    let i = history.length - 1;
    while (i > 0 && history[i].t > t) i--;
    const a = history[i], b = history[i + 1];
    if (!b || a.t >= t || a.ep !== b.ep) return a;                // never blend across a teleport
    const k = (t - a.t) / (b.t - a.t), mix = key => a[key] + (b[key] - a[key]) * k;
    return { ...a, x: mix('x'), y: mix('y'), z: mix('z') };
  }

  // ---- time -----------------------------------------------------------------------------

  /** Advances sim time, in ticks of at most TICK_MS. */
  step(dtMs) {
    for (let left = Math.max(0, dtMs); left > 1e-6; left -= TICK_MS) this.tick(Math.min(left, TICK_MS));
  }

  tick(dt) {
    this.world.now = this.t += dt;                             // nav.js spreads the work after a slam over some ticks
    this.houses = Math.min(HOUSES, this.houses + dt / HOUSE_EVERY_MS);
    this.electLeader();
    while (this.log.length && this.log[0].t < this.t - EVENT_MS) this.log.shift();
    if (isActive(this.phase)) {
      this.runBots(dt);
      for (const p of this.players) if (p.status === 'alive') { this.record(p); if (p.job === JOB.BOARD) this.stepBoarding(p, dt); }
    }
    if (this.phase === PHASE.HIDING) this.defence.step(dt);
    if (this.phase === PHASE.SEEKING) this.stepSeeking(dt);
    if (this.phase === PHASE.RESULTS && !this.nextLevelReady && this.t - this.phaseStart > 1500) {
      this.nextLevelReady = true;                                 // generating a map takes a moment: do it while nobody moves
      this.getLevel(nextSeed(this.seed));
    }
    if (this.slam && this.t > this.slam.at + SLAM.radius / SLAM.speed * 1000 + WAVE_LINGER_MS) {
      this.slam = null;
      for (const p of this.players) p.slamAt = 0;
    }
    this.collapse.step();
    if (this.phase === PHASE.SEEKING && this.wood.falls >= WOOD.falls) {            // he has fallen for good: nothing else counts any more, not even the clock
      if (this.t >= this.wood.guardUntil - WOOD.guardMs) this.endRound('hiders', 'timber');
    } else if (this.phaseEnd && this.t >= this.phaseEnd) {
      if (this.phase === PHASE.HIDING) this.startSeeking();
      else if (this.phase === PHASE.SEEKING) this.endRound('hiders', 'time');
      else this.leaveResults();
    }
  }

  stepSeeking(dt) {
    for (const p of this.players) if (p.status === 'alive') this.motionNoise(p);
    for (const p of this.freeHiders) this.stepHider(p, dt);
    if (this.t >= this.pingAt && this.t < this.phaseEnd) {
      this.pingAt += FINAL.pingEveryMs;
      for (const p of this.freeHiders) if (p.spot < 0) this.noise('ping', p);
    }
    this.stepCall();
    this.stepSwing(this.seeker);
    this.stepSlam(this.seeker, dt);
    this.defence.step(dt);
    this.checkEnd();
  }

  schedulePings() {
    this.pingAt = this.phaseEnd - FINAL.lastMs;
    while (this.pingAt < this.t) this.pingAt += FINAL.pingEveryMs;
  }

  stepHider(p, dt) {
    const aux = this.aux.get(p.id);
    if (p.spot < 0) aux.survivedMs += dt;                         // sleeping under a bed is safe, but no feat
    while (aux.survivedMs >= 1000) { aux.survivedMs -= 1000; this.award(p, SCORE.survivePerSec); }
    if (p.spot < 0) { p.breath = Math.min(1, p.breath + dt / BREATH_RECOVER_MS); return; }
    p.breath = Math.max(0, p.breath - dt / SPOT.stuffyMs);
    if (p.breath < 1e-9 && this.t >= aux.coughAt) {
      p.breath = 0;
      aux.coughAt = this.t + SPOT.coughEveryMs;
      this.noise('cough', p);
    }
    if (this.t >= aux.rustleAt) { this.scheduleRustle(aux); this.noise('rustle', p); }
  }

  /** Footsteps and landings come from observed movement, not from what the client says about itself. */
  motionNoise(p) {
    const aux = this.aux.get(p.id);
    aux.stride += Math.hypot(p.x - aux.strideX, p.z - aux.strideZ);
    aux.strideX = p.x; aux.strideZ = p.z;
    const ms = this.t - aux.strideT;
    if (ms >= NOISE.sprintEveryMs) {
      const { walk, sprint } = body(p);
      if (!p.air && aux.stride / ms * 1000 > (walk + sprint) / 2) this.noise('step', p);
      aux.strideT = this.t; aux.stride = 0;
    }
    if (p.air) { if (!aux.airSince) { aux.airSince = this.t; aux.peak = p.y; } aux.peak = Math.max(aux.peak, p.y); }
    else if (aux.airSince) {
      if (this.t - aux.airSince >= LAND_AIR_MS) this.noise(aux.peak - p.y > CRASH_FALL ? 'crash' : 'land', p);
      if (p.role === 'seeker' && aux.peak - p.y > CRASH_FALL) this.crashOnto(p);
      aux.airSince = 0;
    }
  }

  // ---- bots -----------------------------------------------------------------------------

  runBots(dt) {
    const spotsTaken = new Set(this.players.filter(p => p.spot >= 0).map(p => p.spot)), nobody = new Set();
    for (const p of this.players) {
      if (!p.bot || p.status !== 'alive') continue;
      const aux = this.aux.get(p.id), a = aux.actor;
      const events = this.log.filter(e => e.id > aux.seenEvent);
      aux.seenEvent = this.eventId;
      const { input, actions } = aux.brain.think({
        t: this.t, world: this.world, level: this.level, self: Object.assign(aux.self, p, { actor: a }), phase: this.phase, phaseEnd: this.phaseEnd,
        players: this.players, events, spotsTaken: p.role === 'seeker' ? nobody : spotsTaken, call: this.call, slam: this.slam,
        things: this.things, opened: this.opened, wood: this.wood, seekerId: this.seekerId,
      }, dt);
      const mods = moveMods(this, p), go = a.role === 'seeker' && !mods.frozen && Math.hypot(input.mx, input.mz) > 0.05;
      if (go) { const k = ROLE.seeker.sprint * dt / 1000, sin = Math.sin(input.yaw) * k, cos = Math.cos(input.yaw) * k; this.shove(p, input.mx * cos - input.mz * sin, -input.mx * sin - input.mz * cos); }
      stepActor(this.world, a, input, dt / 1000, mods);
      p.yaw = a.yaw; p.pitch = a.pitch;
      if (p.spot < 0) Object.assign(p, { x: a.x, y: a.y, z: a.z, crouch: a.crouch, sprint: a.sprinting, air: !a.grounded, moving: a.moving });
      for (const action of actions) if (p.status === 'alive') this.act(p, [0, ...action]);
    }
  }

  // ---- output ---------------------------------------------------------------------------

  snapshot() {
    return {
      v: VERSION, term: this.term, seq: ++this.seq, t: this.t,
      phase: this.phase, phaseStart: this.phaseStart, phaseEnd: this.phaseEnd, round: this.round, rounds: this.rounds,
      seed: this.seed, seekerId: this.seekerId, leaderId: this.leaderId, eid: this.eventId,
      settings: { ...this.settings }, doors: [...this.world.doors], log: [...this.world.ruin.log], boards: this.world.boards.slice(), slam: this.slam && { ...this.slam },
      players: this.players.map(p => ({ ...p, bag: p.bag.map(slot => [...slot]) })),
      things: this.things.map(d => ({ ...d })), opened: [...this.opened], drawn: [...this.drawn], wood: { ...this.wood, jolt: { ...this.wood.jolt } },
      call: this.call && { ...this.call, answered: [...this.call.answered], failed: [...this.call.failed], targets: [...this.call.targets] },
      events: this.recentEvents(), results: this.results && { ...this.results },
    };
  }

  /** At most MAX_EVENTS; when crowded, the oldest footsteps, hammer blows, shots and things picked up go first. */
  recentEvents() {
    let extra = this.log.length - MAX_EVENTS;
    if (extra <= 0) return [...this.log];
    return this.log.filter(e => !(extra > 0 && (QUIET.has(e.kind) || e.box === PICKED_UP) && extra--)).slice(-MAX_EVENTS);
  }
}

const thirdBeat = call => call.at + (CALL.beats - 1) * CALL.beatMs;
const distToBox = (b, x, z) => Math.hypot(x - clamp(x, b.x0, b.x1), z - clamp(z, b.z0, b.z1));
