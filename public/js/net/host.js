// HostRunner: drives one authoritative Sim from a steady clock and turns it into encoded snapshots.
// Used unchanged by solo games, by the elected peer of a claude.ai room, and by the Node server.
import { SNAP_MS, MAX_PLAYERS } from '../shared/constants.js';
import { Sim } from '../shared/sim.js';
import { getLevel } from '../shared/level.js';
import { encodeSnapshot, decodeClient } from '../shared/protocol.js';

const STEP_MS = SNAP_MS / 2;       // two steps per snapshot, so snapshots are evenly spaced in sim time
const MAX_CATCH_UP_MS = 250;       // after a stall (level generation, a sleeping laptop) sim time slips instead of racing
const MAX_BAD_STEPS = 10;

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

export class HostRunner {
  /**
   * restore: a decoded snapshot to continue from (host migration), with `peers` = Set of player ids still here.
   * onSnapshot(encoded, snapshot) fires every SNAP_MS. SimClass is a test seam.
   */
  constructor({ clock, term = 1, seed, restore = null, peers = new Set(), onSnapshot = () => {}, SimClass = Sim }) {
    this.clock = clock;
    this.term = term;
    this.onSnapshot = onSnapshot;
    this.SimClass = SimClass;
    this.paused = false;
    this.encoded = null;
    this.snapshot = null;
    this.badSteps = 0;
    this.faults = 0;
    this.sim = restore
      ? SimClass.restore(structuredClone(restore), { term, getLevel, peers })
      : new SimClass({ seed: seed ?? Math.floor(Math.random() * 0x7fffffff), term, getLevel });
    this.members = new Set(this.sim.snapshot().players.filter(p => !p.bot).map(p => p.id));
    this.last = clock.now();
    this.debt = 0;
    this.halfStep = false;
    this.stopLoop = clock.every(STEP_MS / 2, () => this.tick());
  }

  has(id) { return this.members.has(id); }
  get humans() { return this.members.size; }

  /** Adds a human. False when the game is full. */
  join(id, { name, color }) {
    if (this.members.has(id)) return true;
    if (this.members.size >= MAX_PLAYERS) return false;
    if (!this.guard('addPlayer', () => { this.sim.addPlayer(id, { name, color }); })) return false;
    this.members.add(id);
    return true;
  }

  drop(id) {
    if (this.members.delete(id)) this.guard('removePlayer', () => this.sim.removePlayer(id));
  }

  /** Feeds one untrusted encoded client state of a player who has joined. False if it was not usable. */
  uplink(id, raw) {
    if (!this.members.has(id) || this.paused) return false;
    const cs = this.#decode(raw);
    return !!cs && this.guard('clientState', () => this.sim.clientState(id, cs));
  }

  /** Same, but whoever is not in the game yet joins it with the name and colour in their state. */
  admit(id, raw) {
    if (this.paused) return false;
    const cs = this.#decode(raw);
    return !!cs && this.join(id, cs) && this.guard('clientState', () => this.sim.clientState(id, cs));
  }

  #decode(raw) {
    try { return decodeClient(raw); } catch { return null; }
  }

  setPaused(on) {
    this.paused = on;
    this.last = this.clock.now();
    this.debt = 0;
  }

  tick() {
    const now = this.clock.now();
    this.debt = Math.min(this.debt + now - this.last, MAX_CATCH_UP_MS);
    this.last = now;
    if (this.paused) { this.debt = 0; return; }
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
      this.encoded = encodeSnapshot(this.snapshot);
      this.onSnapshot(this.encoded, this.snapshot);
    });
  }

  stop() { this.stopLoop(); this.paused = true; }

  stepOnce() {
    if (this.guard('step', () => this.sim.step(STEP_MS))) { this.badSteps = 0; return; }
    // One bad tick is skipped. If the state itself is broken, go back to the last state that could be published.
    if (++this.badSteps === MAX_BAD_STEPS && this.snapshot) {
      this.guard('restore', () => {
        this.sim = this.SimClass.restore(structuredClone(this.snapshot), { term: this.term, getLevel, peers: this.members });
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
