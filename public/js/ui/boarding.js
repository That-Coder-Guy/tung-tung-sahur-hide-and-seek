// Nailing up doors and windows as the local player feels it: what is within reach, and the job under way. It starts on the
// key press, the host confirms or refuses it a moment later. Pure logic, no DOM.
import { BOARD, ROLE, SWING, clamp, fwd } from '../shared/constants.js';
import { holdsBoards } from '../shared/breakables.js';
import { raycast } from '../shared/physics.js';
import { sameFloor } from './floors.js';

const IN_OPENING = 0.05;                     // like on the host: a body whose centre is this close to the hole stands in it
const UNHEARD_MS = 1200, GONE_MS = 500;      // the host said no if it has not begun by then, or no longer reports the job for so long (it may be the previous one)
const QUIET_MS = 1000;                       // time for a boardStop to reach the host and come back
const AIM = 0.2;                             // radians
const outside = (b, { x, z }) => Math.hypot(x - clamp(x, b.x0, b.x1), z - clamp(z, b.z0, b.z1));

/**
 * The door or window the player would nail up, or pull the boards off: { o (opening), pry, blocked: null | 'self' | 'other' } or null.
 * Same rules as Sim.startBoarding. others = everybody else who is up and about.
 */
export function findOpening(world, openings, a, yaw, others) {
  const [fx, fz] = fwd(yaw);
  let best = null, bestScore = Infinity;
  for (const o of openings) {
    if (!sameFloor(a, o)) continue;
    const dx = o.x - a.x, dz = o.z - a.z, d = Math.hypot(dx, dz), score = d - 0.9 * (dx * fx + dz * fz) / (d || 1);
    if (d <= BOARD.reach && score < bestScore && handsOn(world, a, o)) { best = o; bestScore = score; }
  }
  if (!best) return null;
  const pry = world.boards[best.index] > 0;
  if (!pry && !holdsBoards(best, world.ruin)) return null;
  const leaf = best.door >= 0 && world.doors[best.door] ? world.level.doors[best.door].box : null;
  const inWay = q => outside(best.box, q) < IN_OPENING || (leaf && outside(leaf, q) < ROLE.hider.radius);
  return { o: best, pry, blocked: pry ? null : inWay(a) ? 'self' : others.some(inWay) ? 'other' : null };
}

/** Nothing but the opening itself between the player and a point just in front of it. */
function handsOn(world, a, o) {
  const along = o.axis === 'x', side = (along ? a.z - o.z : a.x - o.x) < 0 ? -0.35 : 0.35;
  const dx = o.x + (along ? 0 : side) - a.x, dz = o.z + (along ? side : 0) - a.z, dy = o.y - a.y, d = Math.hypot(dx, dy, dz);
  const hit = d > 1e-6 ? raycast(world, a.x, a.y + 1, a.z, dx / d, dy / d, dz / d, d) : null;
  return !hit || hit.solid.board === o.index || hit.solid.brk === o.piece;
}

/** Index of the boarded opening that Sahur's next swing would hit, or -1. Near its edge the wall beside it would take the blow. */
export function boardsAhead(world, a, yaw) {
  const [left, middle, right] = [-AIM, 0, AIM].map(turn => {
    const [fx, fz] = fwd(yaw + turn);
    return raycast(world, a.x, a.y + 1.1, a.z, fx, 0, fz, SWING.range)?.solid.board ?? -1;
  });
  return left === middle && middle === right ? middle : -1;
}

export class Boarding {
  /** act(type, ...args) sends an action to the host. */
  constructor(act) { this.act = act; this.reset(); }
  reset() { this.job = null; this.spent = false; this.quietUntil = 0; }

  /**
   * Once per frame. s = { t, me, boards, held (the key is down), move (0..1 how far the stick is pushed), rest (what still counts
   * as resting), able (may use the hands), target (findOpening) }. Every job needs a new key press, and movement only stops it
   * after the stick was at rest once, so one can run up to a door and nail it shut.
   * @returns 'start' | 'knock' | 'done' | 'lost' | null
   */
  step(s) {
    const { t, me, target } = s, { job } = this;
    if (!s.held) this.spent = false;
    if (!job) {
      if (me.boardOp >= 0 && t > this.quietUntil) this.stop(t);          // the host thinks we are still at it
      if (!s.held || this.spent || !s.able || !target || target.blocked || !(target.pry || me.planks > 0)) return null;
      this.job = { op: target.o.index, pry: target.pry, at: t, seen: t, patience: UNHEARD_MS, rested: false, knocks: 0 };
      this.act('board', target.o.index);
      return 'start';
    }
    if (s.boards[job.op] > 0 !== job.pry) return this.end('done');
    if (me.boardOp === job.op) { job.seen = t; job.patience = GONE_MS; job.at += (me.boardAt - job.at) * 0.2; }
    if (s.move < s.rest) job.rested = true;
    if (!s.held || !s.able || (job.rested && s.move >= s.rest) || t - job.seen > job.patience || (job.patience === UNHEARD_MS && target?.blocked)) { this.stop(t); return this.end('lost'); }
    const knocks = job.pry ? 0 : Math.min(Math.floor((t - job.at) / BOARD.knockEveryMs), Math.ceil(BOARD.buildMs / BOARD.knockEveryMs) - 1);
    if (knocks <= job.knocks) return null;
    job.knocks = knocks;
    return 'knock';
  }

  end(how) { this.job = null; this.spent = true; return how; }
  /** Lay the hammer down, e.g. to jump or to climb into a hiding place. */
  stop(t) { this.act('boardStop'); this.quietUntil = t + QUIET_MS; if (this.job) this.end(); }
}

/** 0..1 for { at, pry }. */
export const boardProgress = ({ at, pry }, t) => clamp((t - at) / (pry ? BOARD.pryMs : BOARD.buildMs), 0, 1);
