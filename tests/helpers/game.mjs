// Drives a Sim the way clients do: every message and every snapshot goes through the real codec.
import assert from 'node:assert/strict';
import { Sim } from '../../public/js/shared/sim.js';
import { encodeSnapshot, decodeSnapshot, encodeClient, decodeClient } from '../../public/js/shared/protocol.js';
import { miniLevel } from './house.mjs';

const levels = new Map();
export const getMini = seed => levels.get(seed) ?? levels.set(seed, { ...miniLevel(), seed }).get(seed);
const wire = o => JSON.parse(JSON.stringify(o));
/** Open lawn north of the house, nothing within 4 m. */
export const YARD = [22, 5];
/** East of the house: twenty metres of grass to the south. */
export const LANE = [38, 8];

export class Game {
  constructor(kids = 1, { settings = {}, get = getMini, secret = 7, seed = 1 } = {}) {
    this.get = get;
    this.sim = new Sim({ seed, getLevel: get, secret });
    this.seqs = new Map(); this.delay = 0;
    this.ids = ['tung', ...Array.from({ length: kids }, (_, i) => `kid${i + 1}`)];
    for (const id of this.ids) this.sim.addPlayer(id, { name: id, color: 0 });
    this.act('tung', 'settings', { bots: 0, hideSec: 25, seekSec: 210, rounds: 1, ...settings });
    this.act('tung', 'start');
    assert.equal(this.sim.seekerId, 'tung');
  }
  p(id = 'kid1') { return this.sim.player(id); }
  get him() { return this.p('tung'); }
  get wood() { return this.sim.wood; }
  get t() { return this.sim.t; }
  get S() { return decodeSnapshot(wire(encodeSnapshot(this.sim.snapshot()))); }
  uplink(id, over = {}) {
    const p = this.p(id);
    this.sim.clientState(id, decodeClient(wire(encodeClient({ ...p, t: this.sim.t, actions: [], ...over }))));
    return this;
  }
  act(id, type, ...args) {
    const seq = Math.max(this.seqs.get(id) ?? 0, this.p(id)?.ack ?? 0) + 1;
    this.seqs.set(id, seq);
    this.uplink(id, { actions: [[seq, type, ...args]] });
    assert.equal(this.p(id).ack, seq, `${type} is acked`);
    return this;
  }
  step(ms = 50) { for (let left = ms; left > 0; left -= 50) this.sim.step(Math.min(50, left)); return this; }
  /** On to SEEKING; `awake`: past the two seconds in which nothing hurts him yet. */
  hunt(awake = true) { this.step(this.sim.phaseEnd - this.sim.t); assert.equal(this.sim.phase, 'seeking'); if (awake) this.step(2000); return this; }
  put(id, x, z, yaw = 0, y = 0) { this.sim.place(this.p(id), x, y, z); Object.assign(this.p(id), { yaw, pitch: 0 }); return this; }
  /** Tung Tung at (x, z), a kid `d` metres south of him looking north at his chest; both face each other unless `yaw` says otherwise. */
  duel(d = 5, { x = LANE[0], z = LANE[1], yaw = Math.PI, kid = 'kid1' } = {}) { this.put('tung', x, z, yaw).put(kid, x, z + d); return this.step(1000); }
  give(id, item, n = 1, other = [0, 0]) { Object.assign(this.p(id), { bag: [[item, n], other], useReadyAt: 0 }); return this; }
  use(id = 'kid1', { item = this.p(id).bag[0][0], yaw = 0, pitch = 0.05, rt = this.sim.t } = {}) { return this.act(id, 'use', item, yaw, pitch, rt); }
  migrate({ secret = 99, peers } = {}) {
    const S = this.S;
    assert.ok(S, 'the snapshot decodes');
    this.sim = Sim.restore(S, { term: this.sim.term + 1, getLevel: this.get, peers: peers && new Set(peers), secret });
    return this;
  }
  events(...types) { return this.sim.log.filter(e => types.includes(e.type)); }
  things(mode) { return this.sim.things.filter(d => mode === undefined || d.mode === mode); }
}
