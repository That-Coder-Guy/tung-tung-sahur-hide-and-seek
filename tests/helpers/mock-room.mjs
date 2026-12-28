// Node side of the room mock: virtual time, a lossy network between clients, and small test utilities.
import './mock-room-browser.js';
import { rng } from '../../public/js/shared/constants.js';

/**
 * Virtual clock with the interface of net/timer.js. run(ms) advances it, firing timers in order and letting promise
 * callbacks settle in between, so minutes of play take a moment and every run is identical.
 */
export class VirtualClock {
  constructor() { this.time = 1000; this.jobs = []; this.order = 0; this.stalls = new Map(); }
  now() { return this.time; }
  #add(at, fn, every) {
    const job = { at, fn, every, n: this.order++, live: true };
    this.jobs.push(job);
    return () => { job.live = false; };
  }
  after(ms, fn) { return this.#add(this.time + Math.max(0, ms), fn, 0); }
  every(ms, fn) { return this.#add(this.time + ms, fn, ms); }

  async run(ms) {
    const end = this.time + ms;
    await settle();
    for (;;) {
      this.jobs = this.jobs.filter(j => j.live);
      let next = null;
      for (const j of this.jobs) if (j.at <= end && (!next || j.at < next.at || (j.at === next.at && j.n < next.n))) next = j;
      if (!next) break;
      this.time = Math.max(this.time, next.at);
      if (next.every) next.at += next.every; else next.live = false;
      next.fn();
      await settle();
    }
    this.time = end;
    await settle();
  }

  /** Advances until test() is truthy; throws after `limit` ms. @returns ms it took */
  async until(test, limit, what = 'condition') {
    const start = this.time;
    while (!test()) {
      if (this.time - start >= limit) throw new Error(`timed out after ${limit} ms waiting for ${what}`);
      await this.run(20);
    }
    return this.time - start;
  }

  /**
   * A view of this clock for ONE client whose page can be frozen: while frozen no timer fires, and afterwards each
   * overdue timer fires once, as in a real suspended tab.
   */
  view() {
    const parent = this;
    let frozen = false, held = new Set();
    const wrap = fn => () => { if (frozen) held.add(fn); else fn(); };
    return {
      now: () => parent.now(),
      after: (ms, fn) => { let on = true; const stop = parent.after(ms, wrap(() => on && fn())); return () => { on = false; stop(); }; },
      every: (ms, fn) => { let on = true; const stop = parent.every(ms, wrap(() => on && fn())); return () => { on = false; stop(); }; },
      freeze() { frozen = true; },
      thaw() { frozen = false; const due = held; held = new Set(); for (const fn of due) fn(); },
    };
  }
}

const settle = async () => { for (let i = 0; i < 12; i++) await null; };

/**
 * A network of mock-room clients. latency [min, max] ms per message and receiver (so messages overtake each other and
 * the older one is dropped, as in the real thing); drop = share of updates that never arrive (the 1 s repeat heals them).
 * @returns { client(peerId?, person?) -> { room, clock, crash(), setOnline(b), setHidden(b), freeze(), thaw(), stats }, options, partition(fn|null) }
 */
export function createMockRoomNetwork({ clock, latency = [0, 0], drop = 0, crashMs = 5000, seed = 1, joinDelay = 60 } = {}) {
  const rnd = rng(seed);
  const nodes = new Map();
  const options = { latency, drop };
  let blocked = null, count = 0;
  return {
    options,
    /** blocked(fromId, toId) -> true cuts that link; null heals the network. */
    partition(fn) { blocked = fn; },
    client(peerId = `p${String(++count).padStart(3, '0')}`, by = undefined) {
      const view = clock.view();
      const bus = {
        onmessage: null,
        post(msg) {
          const text = JSON.stringify(msg);
          for (const [id, other] of nodes) {
            if (id === peerId || blocked?.(peerId, id) || (msg.kind === 'state' && rnd() < options.drop)) continue;
            const [lo, hi] = options.latency;
            clock.after(lo + rnd() * (hi - lo), () => other.onmessage?.(JSON.parse(text)));
          }
        },
      };
      nodes.set(peerId, bus);
      const mock = globalThis.__createMockRoom({ bus, clock: view, peerId, by, wall: () => 1.7e12 + clock.now(), crashMs, joinDelay });
      return {
        ...mock, clock: view,
        crash() { mock.crash(); nodes.delete(peerId); view.freeze(); },
        freeze: () => view.freeze(), thaw: () => view.thaw(),
      };
    },
  };
}
