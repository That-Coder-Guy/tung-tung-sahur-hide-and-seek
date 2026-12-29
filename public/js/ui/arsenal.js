// What the local player carries, as his screen shows it: the bag of the last snapshot plus everything the host has not answered yet.
// Pure logic, no DOM.
import { ARMS, GUN, ITEM, emptyBag } from '../shared/arms.js';

const SWAP_MS = 250;
const GIVE_UP_MS = 4000;                      // an action nobody will ever confirm, e.g. after a reconnect

/** The bag after one use or swap, as the host does it (Defence.use, Defence.swap). */
function after(bag, { type, item }) {
  const [hand, other] = bag;
  if (type === 'swap') return other[0] ? [other, hand] : bag;
  if (hand[0] !== item) return bag;
  return hand[1] > 1 ? [[hand[0], hand[1] - 1], other] : [other, [ITEM.NONE, 0]];
}

export class Arsenal {
  /** act(type, ...args) sends an action to the host and returns its number, see Session.action. */
  constructor(act) { this.act = act; this.reset(); }
  reset() { Object.assign(this, { pending: [], readyAt: 0, swapAt: -Infinity, me: null, bagNow: emptyBag() }); }

  /** Once per frame: me = this player in the latest snapshot. Returns the bag to show. */
  sync(me, t) {
    this.me = me;
    this.pending = this.pending.filter(q => q.seq > me.ack && t - q.t < GIVE_UP_MS);
    return this.bagNow = this.bag(me, this.pending);
  }
  bag(me, pending) { return pending.reduce(after, me.bag); }
  get hand() { return this.bagNow[0][0]; }
  get count() { return this.bagNow[0][1]; }

  canUse(t) { return !!this.hand && t >= this.readyAt && t >= this.me.useReadyAt - GUN.slackMs; }
  /** 0..1 how far the thing in the hand is ready again. */
  ready(t) { return this.hand ? Math.max(0, Math.min(1, 1 - (this.readyAt - t) / ARMS[this.hand].cool)) : 1; }

  /** Uses what is in the hand; aim = { yaw, pitch, rt }. Returns the item, or 0 if it cannot be used now. */
  use(t, { yaw, pitch, rt }) {
    if (!this.canUse(t)) return ITEM.NONE;
    const item = this.hand;
    this.readyAt = t + ARMS[item].cool;
    this.send({ type: 'use', item, t }, 'use', item, yaw, pitch, rt);
    return item;
  }
  /** The other thing into the hand. Returns whether there was one. */
  swap(t) {
    if (!this.bagNow[1][0] || t < this.swapAt + SWAP_MS) return false;
    this.swapAt = t;
    this.send({ type: 'swap', t }, 'swap');
    return true;
  }
  send(what, ...action) {
    const seq = this.act(...action);
    if (seq) this.pending.push({ ...what, seq });
    this.bagNow = this.bag(this.me, this.pending);
  }
}
