// The host's side of a house that comes down: gives every bay that has lost its support two seconds of creaking, lets it snap, and knocks down whoever
// was on it or under it. What falls and why is in structure.js. A new host starts the two seconds again; nothing of this is in the snapshot.
import { CELL, GRID, ROLE, STOREY_H, PHASE, storeyAt, clamp } from './constants.js';
import { hash, hitCode } from './fracture.js';

export const COLLAPSE = {
  warnMs: 2000, jitterMs: 100,           // from giving way to the fall, plus 0 to 7 times the second: neighbours do not go in one instant
  afterSlamMs: 3200,                     // whoever the wave has knocked down gets up first and has a second to run
  everyMs: 100,                          // one bay after the other
  panesAt: 0.45, panes: 2,               // the frames twist: at this share of the warning so many windows beside the bay burst
  landMs: 600, rideMs: 800, stunMs: 1200, restMs: 3000,       // when the pieces hit the floor below; when a rider is down at the latest; how long both lie; nobody twice within restMs
};
/** How long a bay creaks before it snaps. Clients draw the last moments with the same number. */
export const warningOf = (bay, seed) => COLLAPSE.warnMs + COLLAPSE.jitterMs * (hash(bay, seed, 1) & 7);
const ROW = GRID * GRID, cellOf = (x, z) => clamp(Math.floor(x / CELL), 0, GRID - 1) + clamp(Math.floor(z / CELL), 0, GRID - 1) * GRID;

/** Bay under a body's feet (also when there is furniture in between), or -1. */
function standsOn(ruin, p) {
  const k = storeyAt(p.y), b = k > 0 ? ruin.frame.bayAt[cellOf(p.x, p.z) + k * ROW] : -1; return b >= 0 && !ruin.snapped[b] ? b : -1;
}
/** Would the pieces of this bay land on a body at p? Every floor in between must be gone. */
export function isUnder(ruin, bay, p) {
  const b = ruin.frame.bays[bay], c = cellOf(p.x, p.z), k = storeyAt(p.y); if (k >= b.storey || ruin.frame.bayAt[c + b.storey * ROW] !== bay) return false;
  for (let j = k + 1; j < b.storey; j++) if (ruin.floorCell(c + j * ROW)) return false;
  return true;
}

export class Collapse {
  constructor(sim) { this.sim = sim; this.reset(); }
  /** A new map. blame = bay -> id of the player whose blast has brought it over the edge, directly or by way of the bay beside it; cause = who it is if one gives way now. */
  reset() { this.seen = -1; this.due = new Map(); this.twisted = new Map(); this.nextT = 0; this.riders = []; this.landings = []; this.hurt = new Map(); this.blame = new Map(); this.cause = ''; }

  /** Every tick, after the blows. */
  step() {
    const { sim } = this, { ruin } = sim.world, { t } = sim;
    if (ruin.version !== this.seen) {
      this.seen = ruin.version;
      for (const bay of ruin.overdue()) if (!this.due.has(bay)) {
        if (this.cause) this.blame.set(bay, this.cause);
        const at = Math.max(t + warningOf(bay, sim.seed), sim.slam ? sim.slam.at + COLLAPSE.afterSlamMs : 0); this.due.set(bay, at); this.twisted.set(bay, t + (at - t) * COLLAPSE.panesAt);
      }
      this.cause = '';
    }
    for (const [bay, at] of this.twisted) if (t >= at) { this.twisted.delete(bay); if (!ruin.snapped[bay]) this.twist(bay); break; }
    if (this.due.size && t >= this.nextT) {
      let first = -1; for (const [bay, at] of this.due) if (at <= t && (first < 0 || at < this.due.get(first))) first = bay;
      if (first >= 0) this.snap(first);
    }
    if (this.riders.length) this.riders = this.riders.filter(r => this.ride(r));
    if (this.landings.length) this.landings = this.landings.filter(l => { if (t < l.at) return true; for (const p of sim.players) if (this.isLoose(p) && !l.riders.includes(p.id) && isUnder(ruin, l.bay, p)) this.hit(p, l.bay, 'under'); return false; });
  }

  /** The frames of the windows under this bay twist and the glass goes: ordinary blows in the log, so everybody has the same holes. Boards hold it together. */
  twist(bay) {
    const { sim } = this, { ruin, boards } = sim.world, b = ruin.frame.bays[bay], [x, z] = [(b.box.x0 + b.box.x1) / 2, (b.box.z0 + b.box.z1) / 2]; let n = 0;
    for (const p of ruin.pieces) {
      if (p.kind !== 'window' || p.storey !== b.storey - 1 || ruin.isGone(p.id) || p.x < b.box.x0 - CELL || p.x > b.box.x1 + CELL || p.z < b.box.z0 - CELL || p.z > b.box.z1 + CELL) continue;
      if (sim.openings.some(o => o.piece === p.id && boards[o.index])) continue; if (n++ === COLLAPSE.panes) break;
      if (sim.wreck(ruin.hit(hitCode(p, p.x, p.y, p.z, x, p.y, z))).broken.includes(p.id)) sim.emit('break', { piece: p.id, by: '' });
    }
  }

  isLoose(p) { return p.status === 'alive' && p.role !== 'none' && p.spot < 0; }
  snap(bay) {
    const { sim } = this, { ruin } = sim.world, { t } = sim;
    this.due.delete(bay); this.nextT = t + COLLAPSE.everyMs;
    if (ruin.snapped[bay]) return;
    const on = sim.players.filter(p => p.status === 'alive' && standsOn(ruin, p) === bay);
    this.cause = this.blame.get(bay) ?? '';
    sim.wreck(ruin.snap(bay));                                                 // throws out whoever sat in the furniture
    const riders = on.filter(p => this.isLoose(p));
    for (const p of riders) this.riders.push({ id: p.id, bay, from: ruin.frame.bays[bay].storey * STOREY_H, t });
    this.landings.push({ bay, at: t + COLLAPSE.landMs, riders: riders.map(p => p.id) });
  }
  /** A rider lies down where he lands. @returns whether he is still on his way */
  ride(r) {
    const { sim } = this, p = sim.player(r.id), age = sim.t - r.t; if (!p || !this.isLoose(p)) return false;
    if (p.y < r.from - 1 && (!p.air || age >= COLLAPSE.rideMs)) { this.hit(p, r.bay, 'ride'); return false; }
    return age < 2 * COLLAPSE.rideMs;                                          // he has caught hold of something, or jumped off in time
  }
  hit(p, bay, how) {
    const { sim } = this; if (sim.phase !== PHASE.SEEKING || sim.t - (this.hurt.get(p.id) ?? -1e9) < COLLAPSE.restMs) return;
    this.hurt.set(p.id, sim.t); sim.crush(p, { bay, how });
  }
}

/** For bots and prompts: { on, over } = phases (0 .. 4) of the floor under a body and of the ceiling over it; the worst within its own width counts. */
export function dangerAt(ruin, x, y, z, radius = ROLE.hider.radius) {
  let on = 0, over = 0;
  for (const [dx, dz] of [[0, 0], [radius, radius], [-radius, radius], [radius, -radius], [-radius, -radius]]) { const b = ruin.baysAt(x + dx, y, z + dz); if (b.on >= 0) on = Math.max(on, ruin.phase(b.on)); if (b.over >= 0) over = Math.max(over, ruin.phase(b.over)); }
  return { on, over };
}
