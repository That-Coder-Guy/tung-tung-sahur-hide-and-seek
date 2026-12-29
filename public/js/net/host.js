// HostRunner: drives one authoritative Sim from a steady clock and turns it into encoded snapshots.
// Used unchanged by solo games, by the elected peer of a claude.ai room, and by the Node server.
import { SNAP_MS, MAX_PLAYERS, PHASE } from '../shared/constants.js';
import { Sim } from '../shared/sim.js';
import { getLevel } from '../shared/level.js';
import { encodeSnapshot, decodeClient } from '../shared/protocol.js';

const STEP_MS = SNAP_MS / 2;       // two steps per snapshot, so snapshots are evenly spaced in sim time
const MAX_CATCH_UP_MS = 250;       // after a stall (level generation, a sleeping laptop) sim time slips instead of racing
const MAX_BAD_STEPS = 10;
// During a round, someone whose page has gone quiet (closed, crashed, a phone that switched apps) loses their place after
// this long. The seeker sooner, because nobody else can play without one; while hiding he may still be building the map.
// Out of touch for quietMs (states come at least four times a second), and nobody waits for them to lead or to seek next.
export const AWAY = { quietMs: 1200, seekerMs: 8000, reloadMs: 10000, hidingMs: 16000, othersMs: 20000 };
const REPLAY_MS = 2500;            // after a migration, see admit()
const KEPT = ['score', 'roundScore', 'seeks', 'catches', 'ack'];      // what they get back if they return during the same match
const MAX_KEPT = 50;
const keep = p => Object.fromEntries(KEPT.map(key => [key, p[key]]));

/** Canonical room code (3-12 letters/digits, upper case) or null. */
export function normalizeCode(raw) {
  const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return /^[A-Z0-9]{3,12}$/.test(code) ? code : null;
}

/** Four letters that are hard to misread or to turn into a word. */
export function randomCode() {
  const letters = 'BCDFGHJKLMNPQRSTVWXZ';
  return Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
}

/** An Error with a machine readable `.code`, used for everything the UI may want to explain. */
export const netError = (code, message) => Object.assign(new Error(message), { code });
/** Pages and games of different versions never meet: their houses, impacts and messages differ. */
export const versionError = () => netError('version', 'This page is out of date. Please reload it.');

export class HostRunner {
  /**
   * restore: a decoded snapshot to continue from (host migration), with `peers` = Set of player ids still here.
   * onSnapshot(encoded, snapshot) fires every SNAP_MS. awayMs: how long a silent hider keeps the place. SimClass is a test seam.
   */
  constructor({ clock, term = 1, seed, restore = null, peers = new Set(), onSnapshot = () => {}, awayMs = AWAY.othersMs, SimClass = Sim }) {
    this.clock = clock;
    this.term = term;
    this.onSnapshot = onSnapshot;
    this.awayMs = awayMs;
    this.SimClass = SimClass;
    this.paused = false;
    this.encoded = null;
    this.snapshot = null;
    this.badSteps = 0;
    this.faults = 0;
    this.secret = Math.floor(Math.random() * 2 ** 32);                        // what is in the furniture; never leaves this object
    this.sim = restore
      ? SimClass.restore(structuredClone(restore), { term, getLevel, peers, secret: this.secret })
      : new SimClass({ seed: seed ?? Math.floor(Math.random() * 0x7fffffff), term, getLevel, secret: this.secret });
    this.members = new Set(this.sim.snapshot().players.filter(p => !p.bot).map(p => p.id));
    this.last = clock.now();
    this.replayUntil = restore ? this.last + REPLAY_MS : 0;
    this.heard = new Map([...this.members].map(id => [id, this.last]));       // when a usable state last came from them
    this.kept = new Map();                                                    // id -> KEPT fields of those who dropped out
    for (const p of restore?.players ?? []) if (!p.bot && !this.members.has(p.id)) this.kept.set(p.id, keep(p));
    this.gone = new Set();                                                    // ids whose connection is known to be closed
    this.debt = 0;
    this.halfStep = false;
    this.stopLoop = clock.every(STEP_MS / 2, () => this.tick());
  }

  #player(id) { return this.sim.players.find(p => p.id === id); }
  has(id) { return this.members.has(id); }
  get humans() { return this.members.size; }

  /** Adds a human. False when the game is full. */
  join(id, { name, color }) {
    if (this.members.has(id)) return true;
    if (this.members.size >= MAX_PLAYERS) return false;
    let player = null;                              // the sim refuses when every seat is taken
    if (!this.guard('addPlayer', () => { player = this.sim.addPlayer(id, { name, color }, this.kept.get(id)); }) || !player) return false;
    this.kept.delete(id);
    this.members.add(id);
    this.heard.set(id, this.clock.now());
    return true;
  }

  drop(id) {
    if (!this.members.delete(id)) return;
    const p = this.#player(id);
    this.gone.delete(id);
    if (p && this.snapshot?.phase !== PHASE.LOBBY) this.kept.set(id, keep(p));
    if (this.kept.size > MAX_KEPT) this.kept.delete(this.kept.keys().next().value);
    this.guard('removePlayer', () => this.sim.removePlayer(id));
  }

  /** The connection of this player has closed. Undone by their next state. */
  disconnected(id) { if (this.members.has(id)) this.gone.add(id); }

  /**
   * A newcomer who was here before under another id: `same(former id)` tells. If the old seat is still there they get it
   * back with its role, otherwise their score and turns.
   */
  reclaim(id, same) {
    if (this.members.has(id) || this.kept.has(id)) return;
    const seat = [...this.members].find(same);
    if (seat !== undefined && this.guard('rename', () => { if (!this.sim.rename(seat, id)) throw new Error('no such seat'); })) {
      for (const of of [this.members, this.heard, this.gone]) of.delete(seat);
      this.members.add(id);
      this.heard.set(id, this.clock.now());
      return;
    }
    const former = [...this.kept.keys()].findLast(same);
    if (former === undefined) return;
    this.kept.set(id, { ...this.kept.get(former), ack: 0 });
    this.kept.delete(former);
  }

  /**
   * Feeds one untrusted encoded client state. Whoever is not in the game (yet, or any more) joins it with the name and
   * colour in their state. False if the state was not usable or the game is full.
   */
  admit(id, raw) {
    if (this.paused) return false;
    const cs = this.#decode(raw);
    if (!cs || !this.join(id, cs)) return false;
    this.heard.set(id, this.clock.now());
    this.gone.delete(id);
    // The old host may have confirmed actions I never heard of. Their sender will repeat them on seeing my first snapshot,
    // so until then nothing after such a gap may be applied: that would confirm the missing ones, too.
    if (this.clock.now() < this.replayUntil && cs.actions[0]?.[0] > this.#player(id)?.ack + 1) cs.actions = [];
    return this.guard('clientState', () => this.sim.clientState(id, cs));
  }

  get inRound() { return this.snapshot?.phase === PHASE.HIDING || this.snapshot?.phase === PHASE.SEEKING; }

  /** Tells the sim who is out of touch. A round must not hang because somebody's page is gone without a goodbye. */
  #dropAbsent(now) {
    for (const id of this.members) this.sim.setAway(id, this.gone.has(id) || now - this.heard.get(id) > AWAY.quietMs);
    if (!this.inRound) return;
    const { seekerId, phase } = this.snapshot;
    for (const id of [...this.members]) {
      const seekerMs = this.gone.has(id) ? AWAY.reloadMs : phase === PHASE.HIDING ? AWAY.hidingMs : AWAY.seekerMs;       // a page that builds its map keeps the connection
      if (now - this.heard.get(id) > (id === seekerId ? seekerMs : this.awayMs)) this.drop(id);
    }
  }

  /** While this host was asleep or paused it could not hear anybody. */
  #forgive(ms) { for (const [id, at] of this.heard) this.heard.set(id, at + ms); }

  #decode(raw) {
    try { return decodeClient(raw); } catch { return null; }
  }

  setPaused(on) {
    if (this.paused === on) return;
    this.paused = on;
    if (!on) this.#forgive(this.clock.now() - this.last);
    this.last = this.clock.now();
    this.debt = 0;
  }

  tick() {
    if (this.paused) return;
    const now = this.clock.now(), gap = now - this.last;
    this.debt = Math.min(this.debt + gap, MAX_CATCH_UP_MS);
    this.last = now;
    if (gap > MAX_CATCH_UP_MS) this.#forgive(gap);
    this.#dropAbsent(now);
    let due = false;
    while (this.debt >= STEP_MS) {
      this.debt -= STEP_MS;
      this.stepOnce();
      this.halfStep = !this.halfStep;
      due ||= !this.halfStep;
    }
    if (due) this.publish();
  }

  /** Encodes the current state and hands it out (also called on demand, e.g. right before a hand-over). */
  publish() {
    this.guard('snapshot', () => {
      this.snapshot = this.sim.snapshot();
      if (this.snapshot.phase === PHASE.LOBBY) this.kept.clear();          // the match is over, scores start afresh
      this.encoded = encodeSnapshot(this.snapshot);
      this.onSnapshot(this.encoded, this.snapshot);
    });
  }

  /** Practice only: whoever is out does not have to wait. */
  endRound() { this.sim.phaseEnd = this.sim.t; }

  stop() { this.stopLoop(); this.paused = true; }

  stepOnce() {
    if (this.guard('step', () => this.sim.step(STEP_MS))) { this.badSteps = 0; return; }
    // One bad tick is skipped. If the state itself is broken, go back to the last state that could be published.
    if (++this.badSteps === MAX_BAD_STEPS && this.snapshot) {
      this.guard('restore', () => {
        this.sim = this.SimClass.restore(structuredClone(this.snapshot), { term: this.term, getLevel, peers: this.members, secret: this.secret });
      });
      this.badSteps = 0;
    }
  }

  /** A peer must never be able to stop the game by tripping a bug: log the first few faults and carry on. */
  guard(what, fn) {
    try { fn(); return true; } catch (err) {
      if (++this.faults <= 5) console.warn(`[host] ${what} failed:`, err);
      return false;
    }
  }
}
