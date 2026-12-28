// Host-authoritative game rules. The host feeds decoded uplinks in (clientState), advances time (step) and sends
// snapshot() out. Clients simulate their own movement; everything they claim is checked here.
import {
  PHASE, ROLE, SWING, SPOT, DOOR, CALL, TAUNT, DECOY, NOISE, FINAL, SCORE, SWING_SLOW, FINAL_SPEEDUP, RESULTS_MS, TICK_MS,
  MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS, DEFAULT_SETTINGS, SLAM, DAMAGE, BOARD, SEND_MS, angDiff, clamp, rng,
} from './constants.js';
import { makeWorld, createActor, stepActor, raycast, checkMove, floorUnder, JUMP_REACH } from './physics.js';
import { getBreakables, getOpenings, holdsBoards, breakDistance } from './breakables.js';
import { BotBrain } from './bots.js';
import { cleanName, cleanColor, cleanSettings, MAX_EVENTS } from './protocol.js';

const REACH_SLACK = 0.8;               // metres of latency forgiveness on doors and spots
const TIMER_SLACK_MS = 80;             // clients run a hair ahead of the host's last tick
const ANSWER_GRACE_MS = 250;           // answers pressed in time may arrive this late, or later over a slow connection
const MAX_LAG_MS = 600;                // the most a slow connection can excuse
const LEADER_PATIENCE_MS = 1500;       // a leader who has gone quiet loses the job after this long, and gets it back on return
const HOUSES = 3, HOUSE_EVERY_MS = 3000;     // building a house stops the game for a moment: a leader may ask for this many in a row, then one per interval
const CALL_LINGER_MS = 1000;           // a finished call stays in the snapshot this long
const DOOR_GRACE_MS = 400;             // after a door shuts or is boarded up, players who still saw it open may finish walking through
const BOARD_SETTLE_MS = 700;           // boards that just went up or came down: a late "board" was meant for the opposite
const BOARD_DRIFT = 0.6;               // metres; whoever walks further while hammering drops the planks
const IN_OPENING = 0.05;               // a body whose centre is this close to the hole in the wall stands in it
const HISTORY_MS = 700, EVENT_MS = 2000;
const LAND_AIR_MS = 300;               // shorter hops are silent (stepping off a kerb)
const DECOY_RING_EVERY_MS = 2250;
const BREATH_RECOVER_MS = SPOT.stuffyMs / 2;
const CHARGE_SHARE = 0.42;             // in short rounds the slam is ready after this share of the time to seek
const SLAM_SETTLE_MS = 400;            // the slam roots Sahur; positions already on their way still count this long
const WAVE_GRACE_MS = 150;             // a jump over the shock wave may start this late, on the player's own screen
const WAVE_EARLY_MS = 100;             // and he may have landed this long before: positions come one by one and some get lost
const WAVE_LINGER_MS = 1500;           // the wave stays in the snapshot this long after it has died down
const AIRTIME_MS = 3500;               // nobody stays off the ground this long, not even hopping over a bad connection
const KNOCK_MAX = 3.5;                 // metres a knocked-down hider may move before getting up
const RESTORE_CREDIT_MS = 3000;        // everyone kept walking while the old host was gone
const EVENT_ID_GAP = 1000;             // clients may have seen events the restored snapshot does not know about
export const NOISE_RADIUS = { step: NOISE.sprintRadius, land: NOISE.landRadius, taunt: TAUNT.radius, cough: 13, decoy: 18, rustle: 4, ping: 60, hammer: BOARD.noiseRadius };

const BOT_NAMES = ['Trambusto', 'Patapum', 'Birillo', 'Zucchino', 'Bombolo', 'Pasticcio', 'Fischietto', 'Mozzarello', 'Sgabuzzino', 'Boh'];
const body = p => ROLE[p.role === 'seeker' ? 'seeker' : 'hider'];
const isActive = phase => phase === PHASE.HIDING || phase === PHASE.SEEKING;

/** The map seed that follows `seed`; lets clients prepare the next round's level while the results are on screen. */
export const nextSeed = seed => Math.floor(rng(seed)() * 2 ** 30);

/** Sahur is rooted from the moment he leaps until he has pulled the bat out of the ground again. */
const isSlamming = (p, t) => p.slamAt > 0 && t - p.slamAt < SLAM.windupMs + SLAM.recoverMs;

/** Movement modifiers for stepActor. `s` is a Sim or a Snapshot, `p` one of its players; the same rules apply on client and host. */
export function moveMods(s, p, t = s.t) {
  const swinging = p.swingAt > 0 && t - p.swingAt < SWING.windupMs + SWING.activeMs;
  const final = s.phase === PHASE.SEEKING && s.phaseEnd - t <= FINAL.lastMs;
  return {
    speed: p.role === 'seeker' ? (final ? FINAL_SPEEDUP : 1) * (swinging ? SWING_SLOW : 1) : 1,
    frozen: p.status !== 'alive' || p.spot >= 0 || t < p.stunUntil || p.boardOp >= 0 || isSlamming(p, t) || (p.role === 'seeker' && s.phase === PHASE.HIDING),
  };
}

export class Sim {
  constructor({ seed, term = 1, getLevel }) {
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
    this.decoys = [];
    this.call = this.slam = this.results = null;
    this.log = [];                     // recent events
    this.nextLevelReady = false;
    this.houses = HOUSES;
    this.eventId = this.botCount = this.decoyCount = 0;
    this.rand = rng(seed * 31 + term);
    this.loadLevel(seed);
  }

  static restore(S, { term, getLevel, peers }) {
    const sim = new Sim({ seed: S.seed, term, getLevel });
    for (const key of ['t', 'seq', 'phase', 'phaseStart', 'phaseEnd', 'round', 'rounds', 'seekerId']) sim[key] = S[key];
    sim.settings = { ...S.settings };
    sim.results = S.results && { ...S.results };
    sim.call = S.call && { ...S.call, answered: [...S.call.answered], failed: [...S.call.failed], targets: [...S.call.targets] };
    sim.slam = S.slam && { ...S.slam };
    sim.world.damage.set(S.damage.subarray(0, sim.pieces.length));
    sim.world.boards.set(S.boards.subarray(0, sim.openings.length));
    sim.decoys = S.decoys.map(d => ({ ...d, nextRing: d.ringAt }));
    for (const d of sim.decoys) while (d.nextRing <= S.t) d.nextRing += DECOY_RING_EVERY_MS;
    sim.decoyCount = S.decoys.reduce((m, d) => Math.max(m, d.id), 0);
    sim.log = S.events.map(e => ({ ...e }));
    sim.eventId = Math.max(S.eid, S.events.at(-1)?.id ?? 0) + EVENT_ID_GAP;
    sim.world.doors = sim.level.doors.map((_, i) => S.doors[i] === true);
    for (const p of S.players) {
      const q = { ...p, spot: p.spot < sim.level.spots.length ? p.spot : -1 };
      if (q.boardOp >= sim.openings.length) sim.dropPlanks(q);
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

  createPlayer(id, name, bot) {
    const s = this.level.hiderSpawns[this.players.length % this.level.hiderSpawns.length];
    const p = {
      id, name, color: 0, bot, role: 'none', status: 'alive',
      ep: 1, x: s.x, y: 0, z: s.z, yaw: s.yaw, pitch: 0, crouch: false, sprint: false, air: false, moving: false,
      spot: -1, breath: 1, swingAt: 0, swingReadyAt: 0, callReadyAt: 0, tauntReadyAt: 0, decoys: 0, revealUntil: 0,
      ult: 0, slamAt: 0, stunUntil: 0, score: 0, roundScore: 0, seeks: 0, catches: 0, caughtAt: 0, ack: 0, noSpotUntil: 0,
      planks: 0, boardOp: -1, boardAt: 0,
    };
    this.players.push(p);
    this.addAux(p);
    return p;
  }

  addAux(p) {
    const aux = {
      history: [], credit: undefined, moveT: this.t,
      strideT: this.t, strideX: p.x, strideZ: p.z, stride: 0, airSince: 0,       // footstep and landing noise
      coughAt: 0, rustleAt: 0, survivedMs: 0, lastSeekT: 0, swing: null, wantColor: p.color,
      seenT: this.t, lag: 0, awayT: 0,                                          // his screen: when it was last heard of, how far it is behind; gone quiet since
      waveDone: false, waveT: 0, knockX: 0, knockZ: 0, boardX: p.x, boardZ: p.z,
      footY: p.air ? 0 : p.y, ledge: p.y, airMs: 0,                             // where the last jump started, what can be reached from there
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
   * a lone human plays two rounds, one in each role.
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
    const botTurn = this.settings.seekerMode === 'bot' || !humans.length || (humans.length === 1 && this.round % 2 === 0);
    // Array.sort is stable, so join order decides last. Between matches whoever sought longest ago goes first.
    const pool = botTurn && bots.length ? bots : humans;
    return [...pool].sort((a, b) => a.seeks - b.seeks || this.aux.get(a.id).lastSeekT - this.aux.get(b.id).lastSeekT)[0];
  }

  startRound() {
    if (this.round > 0) this.loadLevel(nextSeed(this.seed));
    this.syncBots();
    this.round++;
    this.log = [];
    this.decoys = [];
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
      p.decoys = p === seeker ? 0 : DECOY.perRound;
      p.planks = p === seeker ? 0 : BOARD.perRound;
    }
    this.setPhase(PHASE.HIDING, this.settings.hideSec * 1000);
  }

  startSeeking() {
    this.setPhase(PHASE.SEEKING, this.settings.seekSec * 1000);
    this.schedulePings();
    for (const p of this.players) {
      const aux = this.aux.get(p.id);
      Object.assign(aux, { strideT: this.t, strideX: p.x, strideZ: p.z, stride: 0, survivedMs: 0 });
      if (p.spot >= 0) this.scheduleRustle(aux);
    }
  }

  endRound(winner, reason) {
    this.call = null;
    this.decoys = [];
    for (const p of this.players) { p.revealUntil = 0; this.dropPlanks(p); }
    if (winner === 'hiders') for (const p of this.freeHiders) this.award(p, SCORE.surviveBonus);
    if (reason === 'all_caught') this.award(this.seeker, SCORE.allCaught);
    this.rounds = this.plannedRounds();
    this.results = { winner, reason, final: this.round >= this.rounds };
    this.nextLevelReady = false;
    this.setPhase(PHASE.RESULTS, RESULTS_MS);
  }

  /** Runs whenever the cast changes; ends the round if it cannot go on. */
  checkEnd() {
    if (!isActive(this.phase)) return;
    if (!this.seeker) this.endRound('hiders', 'seeker_left');
    else if (!this.players.some(p => p.role === 'hider')) this.endRound('seeker', 'no_hiders');
    else if (!this.freeHiders.length) this.endRound('seeker', 'all_caught');
  }

  leaveResults() {
    if (this.results.final) this.toLobby(); else this.startRound();
  }

  toLobby() {
    this.loadLevel(nextSeed(this.seed));
    this.round = 0;
    this.seekerId = null;
    this.call = this.slam = this.results = null;
    this.decoys = [];
    this.log = [];
    const spawns = this.shuffledSpawns();
    for (const p of this.players) {
      p.role = 'none';
      this.resetPlayer(p, spawns.pop());
      p.decoys = p.planks = p.seeks = 0;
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
      revealUntil: 0, roundScore: 0, caughtAt: 0, noSpotUntil: 0, ult: 0, slamAt: 0, stunUntil: 0,
    });
    Object.assign(this.aux.get(p.id), { history: [], swing: null, coughAt: 0, rustleAt: 0, survivedMs: 0, waveDone: false, waveT: 0 });
    this.place(p, spawn.x, 0, spawn.z);
  }

  /** The host moves a player: a new epoch makes the client adopt the position and voids positions still in flight. */
  place(p, x, y, z) {
    const aux = this.aux.get(p.id);
    p.ep++;
    this.dropPlanks(p);
    Object.assign(p, { x, y, z, crouch: false, sprint: false, air: false, moving: false });
    Object.assign(aux, { credit: undefined, moveT: this.t, strideT: this.t, strideX: x, strideZ: z, stride: 0, airSince: 0, footY: y, ledge: y, airMs: 0 });
    if (p.bot) this.syncActor(p, aux);
  }

  syncActor(p, aux) {
    const role = p.role === 'seeker' ? 'seeker' : 'hider';
    if (aux.actor?.role !== role) aux.actor = createActor(role, p.x, p.z, p.yaw);
    Object.assign(aux.actor, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: 0, vy: 0, vz: 0, crouch: p.crouch, grounded: true });
  }

  award(p, points) { p.score += points; p.roundScore += points; }

  emit(type, data) { this.log.push({ id: ++this.eventId, t: this.t, type, ...data }); }
  noise(kind, p, x = p.x, z = p.z) { this.emit('noise', { x, z, r: NOISE_RADIUS[kind], kind, by: p.id }); }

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
    const settling = isSlamming(p, this.t) && this.t - p.slamAt < SLAM_SETTLE_MS, stunned = this.t < p.stunUntil;
    if (moveMods(this, p).frozen && !settling && !stunned && p.boardOp < 0) { aux.moveT = this.t; return; }
    const role = p.role === 'seeker' ? 'seeker' : 'hider', dt = this.t - aux.moveT;
    let move = checkMove(this.world, role, p, cs, dt, aux.credit);
    if (!move.ok) move = this.asBeforeShut(p, () => checkMove(this.world, role, p, cs, dt, aux.credit)) ?? move;
    if (stunned && Math.hypot(cs.x - aux.knockX, cs.z - aux.knockZ) > KNOCK_MAX) move = { ...move, ok: false };      // knocked down, not running
    if (!move.ok) this.place(p, p.x, p.y, p.z);
    else if (this.isFlying(p, aux, cs, dt)) { this.place(p, p.x, floorUnder(this.world, p.x, p.y, p.z, body(p).radius), p.z); move = { ...move, ok: false }; }
    aux.credit = move.credit;                                     // a refused move does not refill the budget
    aux.moveT = this.t;
    if (move.ok) Object.assign(p, { x: cs.x, y: cs.y, z: cs.z, crouch: cs.crouch && body(p).canCrouch, sprint: cs.sprint, air: cs.air, moving: cs.moving });
    if (p.boardOp >= 0 && (p.air || Math.hypot(p.x - aux.boardX, p.z - aux.boardZ) > BOARD_DRIFT)) this.dropPlanks(p);
  }

  /** checkMove judges single moves; this adds them up. Jumps start from something and end soon. Remembers ledges that have just been smashed. */
  isFlying(p, aux, { x, y, z }, dt) {
    const ledge = floorUnder(this.world, x, y + JUMP_REACH, z, 1), near = floorUnder(this.world, x, y, z, 1);
    if (y - near < 0.35) { aux.ledge = ledge; aux.airMs = 0; return false; }
    aux.ledge = Math.max(aux.ledge, ledge);
    aux.airMs += Math.min(dt, 3 * SEND_MS);
    return y > aux.ledge + JUMP_REACH + 0.1 || aux.airMs > AIRTIME_MS;
  }

  /** Runs `check` with the ways near p that were closed a moment ago still open; undefined if there are none. */
  asBeforeShut(p, check) {
    const { doors, boards } = this.world, fresh = at => this.t - at < DOOR_GRACE_MS, close = o => Math.hypot(o.x - p.x, o.z - p.z) < 3;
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
    const hides = p.role === 'hider' && able, seeks = p.role === 'seeker' && this.phase === PHASE.SEEKING && !isSlamming(p, this.t);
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
      case 'boardStop': this.dropPlanks(p); break;
      case 'swing': if (seeks) this.startSwing(p, ...args); break;
      case 'call': if (seeks) this.startCall(p); break;
      case 'slam': if (seeks) this.startSlam(p); break;
      case 'answer': if (p.status === 'alive') this.answerCall(p); break;         // even lying on the floor
      case 'taunt': if (hunted) this.taunt(p); break;
      case 'decoy': if (hunted && free) this.dropDecoy(p); break;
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

  useDoor(p, id) {
    const door = this.level.doors[id];
    if (!door || this.isBroken(this.doorPiece[id]) || this.world.boards[this.doorOpening[id]] || this.t - this.doorT[id] < DOOR.toggleCooldownMs) return;
    if (Math.hypot(door.x - p.x, door.z - p.z) > DOOR.reach + REACH_SLACK || !this.handsOn(p, door, s => s.door === id)) return;
    if (this.world.doors[id] && this.isDoorwayBlocked(door)) return;
    this.setDoor(id, !this.world.doors[id], p);
  }

  /** Nothing between a player and an opening. Looks at it from just in front, on the player's side: walls hide the hole itself at a shallow angle. */
  handsOn(p, { x, z, axis }, target) {
    const side = (axis === 'x' ? p.z - z : p.x - x) < 0 ? -0.35 : 0.35;
    return this.touches(p.x, p.y + 1, p.z, axis === 'x' ? x : x + side, 1, axis === 'x' ? z + side : z, target);
  }

  isDoorwayBlocked({ box }) {
    return this.players.some(q => q.status === 'alive' && q.spot < 0
      && distToBox(box, q.x, q.z) < body(q).radius && q.y < box.y1);
  }

  setDoor(id, open, by) {
    this.world.doors[id] = open;
    this.doorT[id] = this.t;
    this.emit('door', { door: id, open, by: by.id, x: this.level.doors[id].x, z: this.level.doors[id].z, r: NOISE.doorRadius });
  }

  // ---- boarding up ----------------------------------------------------------------------

  /** Starts nailing up an opening, or pulling the boards off if it has some. Takes a while: see stepBoarding. */
  startBoarding(p, op) {
    const o = this.openings[op], left = this.world.boards[op];
    if (!o || p.boardOp >= 0 || p.air || this.t - this.boardT[op] < BOARD_SETTLE_MS || !(left || (p.planks > 0 && holdsBoards(o, this.world.damage)))) return;
    if (Math.hypot(o.x - p.x, o.z - p.z) > BOARD.reach + REACH_SLACK) return;
    if (!this.handsOn(p, o, s => s.board === op || s.brk === o.piece) || (!left && !this.shutOpening(o, p))) return;
    Object.assign(p, { boardOp: op, boardAt: this.t, moving: false, sprint: false });
    Object.assign(this.aux.get(p.id), { boardX: p.x, boardZ: p.z });
  }

  /** Makes an opening ready for planks: nobody in it, the door shut (if there still is one). */
  shutOpening(o, by) {
    if (this.players.some(q => q.status === 'alive' && q.spot < 0 && distToBox(o.box, q.x, q.z) < IN_OPENING)) return false;
    if (o.door < 0 || !this.world.doors[o.door] || this.isBroken(o.piece)) return true;
    if (this.isDoorwayBlocked(this.level.doors[o.door])) return false;
    this.setDoor(o.door, false, by);
    return true;
  }

  stepBoarding(p, dt) {
    const op = p.boardOp, spent = this.t - p.boardAt, prying = this.world.boards[op] > 0, knocks = ms => Math.floor(ms / BOARD.knockEveryMs);
    if (spent < (prying ? BOARD.pryMs : BOARD.buildMs)) {
      if (!prying && knocks(spent) > knocks(spent - dt)) this.noise('hammer', p);
      return;
    }
    this.dropPlanks(p);
    if (!prying && !(holdsBoards(this.openings[op], this.world.damage) && this.shutOpening(this.openings[op], p))) return;
    if (!prying) p.planks--;
    this.setBoards(op, prying ? 0 : BOARD.hp);
    this.emit(prying ? 'boardOff' : 'boardUp', { op, by: p.id });
  }

  dropPlanks(p) { p.boardOp = -1; p.boardAt = 0; }

  setBoards(op, left) {
    if (!left !== !this.world.boards[op]) {
      this.boardT[op] = this.t;
      for (const p of this.players) if (p.boardOp === op) this.dropPlanks(p);         // somebody else was quicker
    }
    this.world.boards[op] = left;
  }

  enterSpot(p, id) {
    const spot = this.level.spots[id];
    if (!spot || this.isBroken(this.spotPiece[id]) || this.t < p.noSpotUntil - TIMER_SLACK_MS || this.players.some(q => q.spot === id)) return;
    const aux = this.aux.get(p.id);
    if (aux.waveT && !aux.waveDone) return;                       // the shock wave has him: jump or fall, no hiding
    const { box, exit } = spot, nx = clamp(p.x, box.x0, box.x1), nz = clamp(p.z, box.z0, box.z1);
    if (Math.min(Math.hypot(nx - p.x, nz - p.z), Math.hypot(exit.x - p.x, exit.z - p.z)) > SPOT.reach + REACH_SLACK) return;
    const own = s => s.prop === spot.prop, y = Math.min(0.9, box.y1 * 0.7);
    const reachable = [0.6, 1].some(h => [[nx, nz], [spot.x, spot.z], [exit.x, exit.z]]
      .some(([x, z]) => this.touches(p.x, p.y + h, p.z, x, y, z, own)));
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
    const s = this.seeker, points = Math.hypot(s.x - p.x, s.z - p.z) <= TAUNT.radius ? TAUNT.points : 0;
    this.award(p, points);
    this.emit('taunt', { by: p.id, points });
    this.noise('taunt', p);
  }

  dropDecoy(p) {
    if (p.decoys < 1) return;
    p.decoys--;
    const ringAt = this.t + DECOY.fuseMs;
    this.decoys.push({ id: ++this.decoyCount, x: p.x, z: p.z, ringAt, until: ringAt + DECOY.ringMs, by: p.id, nextRing: ringAt });
    this.emit('decoy', { by: p.id, x: p.x, z: p.z });
  }

  // ---- the Sahur call -------------------------------------------------------------------

  startCall(p) {
    if (this.t < p.callReadyAt - TIMER_SLACK_MS || this.call) return;
    p.callReadyAt = this.t + CALL.cooldownMs;
    const targets = this.freeHiders.filter(q => Math.hypot(q.x - p.x, q.z - p.z) <= CALL.radius).map(q => q.id);
    this.call = { at: this.t, by: p.id, x: p.x, z: p.z, targets, answered: [], failed: [], done: false };
    this.emit('call', { by: p.id, x: p.x, z: p.z });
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
        this.emit('reveal', { target: p.id, x: p.x, z: p.z });
      }
    }
    if (this.t >= closes + CALL_LINGER_MS) this.call = null;
  }

  // ---- the bat --------------------------------------------------------------------------

  startSwing(p, yaw = p.yaw, rt = this.t) {
    if (this.t < p.swingReadyAt - TIMER_SLACK_MS) return;
    p.yaw = yaw;
    p.swingAt = this.t;
    p.swingReadyAt = Math.max(this.t, p.swingReadyAt) + SWING.cooldownMs;
    this.aux.get(p.id).swing = { at: this.t, rewind: clamp(this.t - rt, 0, SWING.maxRewindMs), tested: false, spent: false };
    this.emit('swing', { by: p.id });
  }

  stepSwing(p) {
    const aux = this.aux.get(p.id), swing = aux.swing;
    if (!swing || this.t < swing.at + SWING.windupMs) return;
    if (!swing.spent) this.strike(p, swing);
    if (this.t < swing.at + SWING.windupMs + SWING.activeMs) return;
    aux.swing = null;
    if (swing.struck) return;
    p.swingReadyAt += SWING.whiffExtraMs;
    this.emit('whiff', { by: p.id });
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
    const damage = piece.hp > 1 && this.world.damage[piece.id] === DAMAGE.INTACT ? DAMAGE.CRACKED : DAMAGE.BROKEN;
    this.damagePiece(piece, damage);
    this.emit(damage === DAMAGE.CRACKED ? 'crack' : 'break', { piece: piece.id, by: p.id });
  }

  inArc(p, x, z, slack = 0) {
    const angle = Math.atan2(-(x - p.x), -(z - p.z));
    return Math.abs(angDiff(angle, p.yaw)) <= SWING.arcDeg * Math.PI / 360 + slack;
  }

  batHits(p, s) {
    const r = ROLE.hider.radius, d = Math.hypot(s.x - p.x, s.z - p.z), dy = s.y - p.y;
    if (d - r > SWING.range || dy > SWING.vertical || dy < -s.h) return false;
    if (d > 0.4 && !this.inArc(p, s.x, s.z, Math.atan2(r, d))) return false;
    return [0.9, 0.5].some(k => this.touches(p.x, p.y + 1.5, p.z, s.x, s.y + s.h * k, s.z, () => false));
  }

  /**
   * What the bat hits: { piece } or, for boards, { piece behind them, op, left }. Near and straight ahead, with nothing else
   * in the way. Hiding spots win close calls against the wall they stand at, because that is what the player is after.
   */
  targetInArc(p) {
    let best = null, bestScore = Infinity;
    const boarded = this.openings.filter(o => this.world.boards[o.index]).map(o => ({ piece: this.pieces[o.piece], op: o.index, left: this.world.boards[o.index] }));
    for (const target of [...boarded, ...this.pieces]) {
      const b = target.piece ?? target, { left } = target;
      const { box } = b, x = clamp(p.x, box.x0, box.x1), z = clamp(p.z, box.z0, box.z1), d = Math.hypot(x - p.x, z - p.z);
      if (d > SWING.range || b.kind === 'roof' || p.y > box.y1 + 1 || (!left && (this.isBroken(b.id) || (b.door >= 0 && this.world.doors[b.door])))) continue;
      const y = Math.min(1.1, box.y1 * 0.7);
      for (const [tx, tz] of [[x, z], [b.x, b.z]]) {
        const off = d < 0.05 ? 0 : Math.abs(angDiff(Math.atan2(p.x - tx, p.z - tz), p.yaw));
        const score = d + off * 0.6 - (left || b.spot >= 0 ? 0.4 : 0);          // aim a little for the things he is after
        if (score >= bestScore || off > SWING.arcDeg * Math.PI / 360) continue;
        if (this.touches(p.x, p.y + 1.3, p.z, tx, y, tz, solid => (left ? solid.board === target.op : solid.brk === b.id))) { best = left ? target : { piece: b }; bestScore = score; }
      }
    }
    return best;
  }

  isBroken(piece) { return this.world.damage[piece] === DAMAGE.BROKEN; }

  damagePiece(piece, damage) {
    this.world.damage[piece.id] = damage;
    if (damage !== DAMAGE.BROKEN) return;
    if (piece.door >= 0) this.world.doors[piece.door] = true;
    for (const o of this.openings) if (this.world.boards[o.index] && o.sides.includes(piece.id) && !holdsBoards(o, this.world.damage)) this.setBoards(o.index, 0);
  }

  catchHider(p, q) {
    const spot = this.level.spots[q.spot];
    q.status = 'caught';
    q.caughtAt = this.t;
    q.revealUntil = q.stunUntil = 0;
    q.spot = -1;
    if (spot) this.place(q, spot.exit.x, 0, spot.exit.z); else this.place(q, q.x, q.y, q.z);
    p.catches++;
    p.ult = Math.min(1, p.ult + SLAM.catchCharge);
    this.award(p, SCORE.catch);
    this.emit('hit', { by: p.id, target: q.id, x: q.x, z: q.z });
  }

  // ---- the ground slam --------------------------------------------------------------------

  startSlam(p) {
    if (p.ult < 0.999 || this.slam || this.aux.get(p.id).swing || (this.call && !this.call.done)) return;
    p.ult = 0;
    p.slamAt = this.t;
    this.emit('slam', { by: p.id, x: p.x, z: p.z });
  }

  /** How far the shock wave has come, in metres. */
  waveFront() { return clamp((this.t - this.slam.at) / 1000 * SLAM.speed, 0, SLAM.radius); }

  stepSlam(seeker, dt) {
    if (seeker.slamAt && !this.slam && this.t >= seeker.slamAt + SLAM.windupMs) {
      this.slam = { at: seeker.slamAt + SLAM.windupMs, x: seeker.x, z: seeker.z, by: seeker.id };
      for (const aux of this.aux.values()) Object.assign(aux, { waveDone: false, waveT: 0 });
      this.emit('impact', { by: seeker.id, x: seeker.x, z: seeker.z });
    }
    if (!seeker.slamAt) seeker.ult = Math.min(1, seeker.ult + dt / Math.min(SLAM.chargeMs, this.settings.seekSec * 1000 * CHARGE_SHARE));
    if (!this.slam) return;
    const { x, z } = this.slam, front = this.waveFront(), spent = this.t - dt - this.slam.at > SLAM.radius / SLAM.speed * 1000;
    for (const p of this.freeHiders) if (p.spot < 0) this.meetWave(p);
    if (spent) return;
    for (const o of this.openings) if (this.world.boards[o.index] && breakDistance(o, x, z) <= front) this.setBoards(o.index, 0);
    for (const b of this.pieces) {
      if (this.isBroken(b.id) || breakDistance(b, x, z) > front) continue;
      this.damagePiece(b, DAMAGE.BROKEN);
      const inside = b.spot >= 0 && this.players.find(q => q.spot === b.spot);
      if (inside) { this.throwOut(inside); this.knock(inside); }
    }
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
      if (d <= Math.min(run, SLAM.radius) && run <= SLAM.radius + WAVE_GRACE_MS / 1000 * SLAM.speed) aux.waveT = now;
      return;
    }
    const jumped = aux.history.some(s => s.seen >= aux.waveT - WAVE_EARLY_MS && s.lift >= SLAM.dodgeHeight);
    if (jumped) { aux.waveDone = true; this.emit('dodge', { by: p.id }); }
    else if (now >= aux.waveT + WAVE_GRACE_MS) this.knock(p);
  }

  /** Knocked down. A client launches its own actor when it sees stunUntil rise; bots are launched here. */
  knock(p) {
    const aux = this.aux.get(p.id), dx = p.x - this.slam.x, dz = p.z - this.slam.z, d = Math.hypot(dx, dz) || 1;
    p.stunUntil = this.t + SLAM.stunMs;
    this.dropPlanks(p);
    Object.assign(aux, { waveDone: true, knockX: p.x, knockZ: p.z, credit: undefined, moveT: this.t });
    if (p.bot) Object.assign(aux.actor, { vx: dx / d * SLAM.knockOut, vz: dz / d * SLAM.knockOut, vy: SLAM.knockUp, grounded: false });
    this.emit('knock', { target: p.id });
  }

  /** Out of a hiding spot, by choice or because it has just been smashed. */
  throwOut(p) {
    const { exit } = this.level.spots[p.spot];
    p.spot = -1;
    p.noSpotUntil = this.t + SPOT.reenterMs;
    this.place(p, exit.x, 0, exit.z);
  }

  // ---- position history (lag compensation) ----------------------------------------------

  record(p) {
    const aux = this.aux.get(p.id), { history } = aux;
    if (!p.air) aux.footY = p.y;                                  // falling off broken furniture is no jump
    const h = p.crouch ? ROLE.hider.crouchHeight : ROLE.hider.height;
    history.push({ t: this.t, x: p.x, y: p.y, z: p.z, h, lift: p.y - aux.footY, spot: p.spot, ep: p.ep, seen: p.bot ? this.t : aux.seenT });
    while (history[0].t < this.t - HISTORY_MS) history.shift();
  }

  /** Where the player was at time t, as far back as the history goes. */
  sample(p, t) {
    const history = this.aux.get(p.id).history;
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
    this.t += dt;
    this.houses = Math.min(HOUSES, this.houses + dt / HOUSE_EVERY_MS);
    this.electLeader();
    while (this.log.length && this.log[0].t < this.t - EVENT_MS) this.log.shift();
    if (isActive(this.phase)) {
      this.runBots(dt);
      for (const p of this.players) if (p.status === 'alive') { this.record(p); if (p.boardOp >= 0) this.stepBoarding(p, dt); }
    }
    if (this.phase === PHASE.SEEKING) this.stepSeeking(dt);
    if (this.phase === PHASE.RESULTS && !this.nextLevelReady && this.t - this.phaseStart > 1500) {
      this.nextLevelReady = true;                                 // generating a map takes a moment: do it while nobody moves
      this.getLevel(nextSeed(this.seed));
    }
    if (this.slam && this.t > this.slam.at + SLAM.radius / SLAM.speed * 1000 + WAVE_LINGER_MS) {
      this.slam = null;
      for (const p of this.players) p.slamAt = 0;
    }
    if (this.phaseEnd && this.t >= this.phaseEnd) {
      if (this.phase === PHASE.HIDING) this.startSeeking();
      else if (this.phase === PHASE.SEEKING) this.endRound('hiders', 'time');
      else this.leaveResults();
    }
  }

  stepSeeking(dt) {
    for (const p of this.players) if (p.status === 'alive') this.motionNoise(p);
    for (const p of this.freeHiders) this.stepHider(p, dt);
    this.decoys = this.decoys.filter(d => this.t < d.until);
    for (const d of this.decoys) {
      if (this.t < d.nextRing) continue;
      d.nextRing += DECOY_RING_EVERY_MS;
      this.noise('decoy', { id: d.by }, d.x, d.z);
    }
    if (this.t >= this.pingAt && this.t < this.phaseEnd) {
      this.pingAt += FINAL.pingEveryMs;
      for (const p of this.freeHiders) if (p.spot < 0) this.noise('ping', p);
    }
    this.stepCall();
    this.stepSwing(this.seeker);
    this.stepSlam(this.seeker, dt);
    this.checkEnd();
  }

  schedulePings() {
    this.pingAt = this.phaseEnd - FINAL.lastMs;
    while (this.pingAt < this.t) this.pingAt += FINAL.pingEveryMs;
  }

  stepHider(p, dt) {
    const aux = this.aux.get(p.id);
    aux.survivedMs += dt;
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
    if (p.air) aux.airSince ||= this.t;
    else if (aux.airSince) {
      if (this.t - aux.airSince >= LAND_AIR_MS) this.noise('land', p);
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
      }, dt);
      stepActor(this.world, a, input, dt / 1000, moveMods(this, p));
      p.yaw = a.yaw; p.pitch = a.pitch;
      if (p.spot < 0) Object.assign(p, { x: a.x, y: a.y, z: a.z, crouch: a.crouch, sprint: a.sprinting, air: !a.grounded, moving: a.moving });
      for (const action of actions) if (p.status === 'alive') this.act(p, [0, ...action]);
    }
  }

  // ---- output ---------------------------------------------------------------------------

  snapshot() {
    return {
      v: 1, term: this.term, seq: ++this.seq, t: this.t,
      phase: this.phase, phaseStart: this.phaseStart, phaseEnd: this.phaseEnd, round: this.round, rounds: this.rounds,
      seed: this.seed, seekerId: this.seekerId, leaderId: this.leaderId, eid: this.eventId,
      settings: { ...this.settings }, doors: [...this.world.doors], damage: this.world.damage.slice(), boards: this.world.boards.slice(), slam: this.slam && { ...this.slam },
      players: this.players.map(p => ({ ...p })),
      decoys: this.decoys.map(({ nextRing, ...d }) => d),
      call: this.call && { ...this.call, answered: [...this.call.answered], failed: [...this.call.failed], targets: [...this.call.targets] },
      events: this.recentEvents(), results: this.results && { ...this.results },
    };
  }

  /** At most MAX_EVENTS; when crowded, the oldest footsteps and hammer blows go first. */
  recentEvents() {
    let extra = this.log.length - MAX_EVENTS;
    if (extra <= 0) return [...this.log];
    return this.log.filter(e => !(extra > 0 && (e.kind === 'step' || e.kind === 'hammer') && extra--)).slice(-MAX_EVENTS);
  }
}

const thirdBeat = call => call.at + (CALL.beats - 1) * CALL.beatMs;
const distToBox = (b, x, z) => Math.hypot(x - clamp(x, b.x0, b.x1), z - clamp(z, b.z0, b.z1));
