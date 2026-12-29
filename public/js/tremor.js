// What a player hears, feels and is told while the house gives way. The drawing is in render/sag.js and render/collapse.js, the rules in shared/structure.js.
import { PHASE, SLAB_H, storeyAt, clamp } from './shared/constants.js';
import { needOf } from './shared/fracture.js';
import { SHAKY } from './ui/copy.js';
import { buzz } from './ui/device.js';

const RANGE = 18, FALL_RANGE = 46, FEEL = 8, THUD_GAP = 0.07, WEAK = 64;        // metres; seconds between two thuds; strain of a ceiling that one more blow brings down
const PAUSE = [0, [8, 14], [3, 5]], WARNED = 3, EARLY = 2, DOOR_NEAR = 3.2, HOME = Object.freeze({ x: 0, y: 0, z: 0 });
const some = ([a, b]) => a + (b - a) * Math.random();

export class Tremor {
  constructor(game) { this.game = game; this.told = { weak: 0, wall: 0, run: false }; this.reset(); }
  /** A new house or a new round. */
  reset() { this.bays = new Map(); this.clock = 0; this.thudAt = 0; this.fellAt = -9; this.tired = false; this.warned = -1; this.warnedAt = 0; this.wasUp = -1; }
  /** Listens to a house that has just been built. */
  watch(view) {
    this.reset(); this.sag = view.sag;
    view.onStrain = (list, fresh) => { for (const [bay, , now] of list) this.worse(view.sag.bays[bay], now, fresh); };
    view.fall.onFall = bay => this.fell(bay); view.fall.onThud = (x, y, z) => this.thud(x, y, z);
  }
  /** How far the drawn house has moved here: everything that is drawn as a whole goes along. */
  at(x, y, z) { return this.sag?.at(x, y, z) ?? HOME; }

  /** Something has just come down: there is enough dust, the picture must not go white as well. */
  get falling() { return this.clock - this.fellAt < 2.5; }

  /** "Get off!" stands on the screen, or he is falling already: nothing else is worth reading, and no hiding place under or on that floor is a good idea. */
  get alarm() { return this.warned >= 0 || this.falling && this.game.actor?.grounded === false; }

  middle({ box: b }) { return { x: (b.x0 + b.x1) / 2, y: b.y1 - SLAB_H, z: (b.z0 + b.z1) / 2 }; }
  play(name, at, opts) { this.game.audio.play(name, { at, range: RANGE, ref: 3.5, through: 0.5, ...opts }); }
  worse(bay, phase, fresh) {
    if (phase > 3) { this.bays.delete(bay.id); return; }
    const at = this.middle(bay), rec = { bay, at, phase, next: this.clock + (phase < 3 ? some(PAUSE[phase]) : 1e9), cracks: [] }; this.bays.set(bay.id, rec);
    if (fresh) return;
    if (phase < 3) return this.play('creak', at, { deep: phase > 1, gain: phase > 1 ? 1 : 0.7 });
    const left = this.sag.left(bay.id); this.play('groan', at, { dur: left, range: 26, gain: 1.1 });
    rec.cracks = [0.5, 0.78, 1].map(k => this.clock + left * k - 0.15);                  // faster and faster, the last one right before it goes
  }
  fell(bay) {
    const { game } = this, at = this.middle(bay), { focus } = game; this.fellAt = this.clock; this.bays.delete(bay.id);
    this.play('cavein', at, { range: FALL_RANGE, ref: 7, gain: 1.2, through: 0.8, wide: Math.min(1, bay.n / 70) });
    if (!focus) return; const d = Math.hypot(at.x - focus.x, (at.y - focus.y) * 0.7, at.z - focus.z);
    game.rig.shake(clamp(1.1 - d / 16, 0, 1), clamp(0.6 - d / 24, 0, 0.5)); if (d < 7) buzz('wave', game.settings);
  }
  thud(x, y, z) { if (this.clock < this.thudAt) return; this.thudAt = this.clock + THUD_GAP; this.play('slab', { x, y: y + 0.2, z }, { range: 30, ref: 5, gain: 0.8 }); }

  /** Every frame of a round. focus = where this player is. */
  update(dt, { S, me, alive, focus, t }) {
    const { game } = this, { hud, rig } = game; this.clock += dt; if (!this.sag) return;
    for (const rec of this.bays.values()) {
      if (this.sag.phase[rec.bay.id] !== rec.phase) { this.bays.delete(rec.bay.id); continue; }           // a new round
      if (rec.cracks.length && this.clock >= rec.cracks[0]) { rec.cracks.shift(); this.play('joist', rec.at, { range: 28, gain: 0.7 + 0.2 * (3 - rec.cracks.length) }); }
      if (rec.phase === 3) { const d = Math.hypot(rec.at.x - focus.x, rec.at.y - focus.y - 1, rec.at.z - focus.z); if (d < FEEL) rig.shake(0.05 + 0.05 * this.sag.progress(rec.bay.id)); }
      if (this.clock >= rec.next) { rec.next = this.clock + some(PAUSE[rec.phase]); this.play('creak', rec.at, { deep: rec.phase > 1, gain: rec.phase > 1 ? 0.9 : 0.55 }); if (rec.phase > 1) for (let i = 0; i < 3; i++) this.play('tick', rec.at, { delay: 0.3 + i * 0.35 + Math.random() * 0.4, gain: 0.35, range: 9 }); }
    }
    if (!game.actor) return;                                                             // came in the middle of a round and only watches
    const { ruin } = game.world, a = game.actor, { on, over } = ruin.baysAt(a.x, a.y, a.z), up = over >= 0 ? ruin.phase(over) : 0, bays = ruin.frame.bays, playing = alive && S.phase === PHASE.SEEKING;
    const going = !playing ? -1 : on >= 0 && ruin.phase(on) === 3 ? on : up === 3 ? over : -1; this.warn(going, on, !playing || t < (me.stunUntil ?? 0));
    if (!playing || me.spot >= 0 || going >= 0) return;
    if (me.role === 'hider' && !this.tired && !this.falling && a.grounded !== false && (up === 1 || up === 2) && !bays[over].hall) { this.tired = true; hud.banner(...SHAKY.tired, { ms: 2600 }); }
    else if (me.role === 'seeker' && over !== this.wasUp && up === 2 && ruin.strain(over) <= WEAK && this.told.weak < WARNED) { this.told.weak++; hud.banner(...SHAKY.weak, { ms: 2600 }); }
    this.wasUp = over;
    if (me.role === 'seeker' && !this.told.run && t - S.phaseStart > 3500 && this.shutDoor(a)) { this.told.run = true; hud.banner(...SHAKY.run, { ms: 2600 }); }
  }
  /** The floor under this player or the ceiling over him (bay, -1 = neither) comes down in a moment: that stays on the screen until it has fallen or he is out,
   *  whatever else there is to say. Whoever lies on the ground reads it when he gets up; in a hiding place it is just as true. */
  warn(bay, on, lies) {
    const { hud, settings } = this.game; if (lies) return;
    if (bay < 0) { if (this.warned >= 0 && this.clock > this.warnedAt + 0.35) { this.warned = -1; hud.bannerEnds(1); } return; }          // one step too few or too many at the edge changes nothing
    this.warnedAt = this.clock; const key = bay === on ? bay : bay + 1000; if (this.warned === key && hud.bannerRank >= 1) return;                     // after a catch it is said again
    if (this.warned < 0) buzz('ready', settings); this.warned = key; hud.banner(...(bay === on ? SHAKY.on : SHAKY.under), { alarm: true, ms: Math.min(4, this.sag.left(bay)) * 1000 + 1500, rank: 1 });
  }
  shutDoor(a) {
    const { game } = this, k = storeyAt(a.y), s = Math.sin(game.input.yaw), c = Math.cos(game.input.yaw);
    return game.level.doors.some(d => { const x = d.x - a.x, z = d.z - a.z, l = Math.hypot(x, z); return d.storey === k && l < DOOR_NEAR && -(x * s + z * c) > 0.7 * l && !game.world.doors[d.id] && !game.isBroken(game.doorPiece.get(d.id)) && !game.world.boards[game.doorOpening.get(d.id)]; });
  }
  /** Sahur has struck a wall: the first few times he is told what it takes, but not when he has got half way already. */
  struck(piece) {
    const { ruin } = this.game.world, p = ruin.pieces[piece]; if (p?.kind !== 'wall' || ruin.progress(piece).some(m => m.blows > EARLY) || this.told.wall >= WARNED || (this.toldAt ?? -99) > this.clock - 20 && this.told.wall) return;
    this.told.wall++; this.toldAt = this.clock; const all = (ruin.marks[piece] ?? []).filter(m => !m.slam).map(m => m.blows + ruin.left(m));
    this.game.hud.banner(...SHAKY.wall(Math.min(needOf(p), ...all)), { ms: 2400 });
  }
}
