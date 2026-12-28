// Minimal Sim for transport tests. Its bookkeeping fits into ordinary snapshot fields, so it survives the real codec:
//   'enter' k  (k = 1, 2, 3 ...)  -> score counts them, roundScore is the newest k, catches counts every k that is not previous + 1
//   'start' / 'lobby'             -> phase, round
import { DEFAULT_SETTINGS } from '../../public/js/shared/constants.js';
import { cleanName, cleanColor } from '../../public/js/shared/protocol.js';

const blank = {
  color: 0, bot: false, role: 'none', status: 'alive', ep: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
  crouch: false, sprint: false, air: false, moving: false, spot: -1, breath: 1, swingAt: 0, swingReadyAt: 0,
  callReadyAt: 0, tauntReadyAt: 0, decoys: 0, revealUntil: 0, score: 0, roundScore: 0, seeks: 0, catches: 0,
  caughtAt: 0, ack: 0, noSpotUntil: 0, ult: 0, slamAt: 0, stunUntil: 0, planks: 0, boardOp: -1, boardAt: 0,
};

export class FakeSim {
  constructor({ seed, term = 1 }) {
    Object.assign(this, { seed, term, seq: 0, t: 1000, phase: 'lobby', round: 0, players: [], events: [], eid: 0 });
  }
  static restore(S, { term, peers }) {
    const sim = new FakeSim({ seed: S.seed, term });
    Object.assign(sim, { seq: S.seq, t: S.t, phase: S.phase, round: S.round, eid: S.eid, players: S.players.filter(p => peers.has(p.id)) });
    return sim;
  }
  addPlayer(id, { name, color }, kept) {
    const p = { ...blank, id, name: cleanName(name), color: cleanColor(color), ...kept };
    this.players.push(p);
    return p;
  }
  setAway() {}
  removePlayer(id) { this.players = this.players.filter(p => p.id !== id); }
  clientState(id, cs) {
    const p = this.players.find(q => q.id === id);
    if (!p) return;
    if (cs.ep === p.ep) Object.assign(p, { x: cs.x, z: cs.z, yaw: cs.yaw });
    for (const [seq, type, arg] of cs.actions) {
      if (seq <= p.ack) continue;
      p.ack = seq;
      if (type === 'enter') { if (arg !== p.roundScore + 1) p.catches++; p.roundScore = arg; p.score++; }
      if (type === 'start') { this.phase = 'hiding'; this.round++; }
      if (type === 'lobby') this.phase = 'lobby';
      if (type === 'call') throw new Error('bug tripped by a peer');
    }
  }
  step(dt) { this.t += dt; }
  snapshot() {
    return {
      v: 1, term: this.term, seq: ++this.seq, t: this.t, phase: this.phase, phaseStart: 0, phaseEnd: this.phase === 'lobby' ? 0 : this.t + 60000, round: this.round,
      rounds: 0, seed: this.seed, seekerId: null, leaderId: this.players[0]?.id ?? null, eid: this.eid,
      settings: { ...DEFAULT_SETTINGS }, doors: [], players: this.players.map(p => ({ ...p })), decoys: [], damage: new Uint8Array(0), boards: new Uint8Array(0),
      call: null, slam: null, events: [], results: null,
    };
  }
}
