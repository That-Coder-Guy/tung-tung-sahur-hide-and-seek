// In-memory stand-in for the claude.ai `room` capability (docs/room-capability.md), without any server.
// One self-contained script that works in two places:
//  - as a Playwright init script (context.addInitScript({ path })): installs window.claude.use('room') over a
//    BroadcastChannel, so all tabs and iframes of ONE browser context share rooms. Options, all optional, from
//    window.__mockRoomOptions = { latency: [80, 250], drop: 0.05, startDelay: 0, crashMs: 5000, answer: 'room' | 'null' | 'never' }
//    (set by an earlier init script). In a frame with an opaque origin the parent page has to relay the messages.
//    window.__mockRoom = { stats, setOnline(bool), crash(), peerId } controls this tab's connection.
//  - imported by mock-room.mjs, which supplies a simulated bus and clock for Node tests.
// Peers are fully distributed: everyone broadcasts their presence and repeats it every second (which also heals lost updates).
(() => {
  const NAME = /^[a-z0-9][a-z0-9_.-]{0,47}$/;
  const HEARTBEAT = 1000, SEND_GAP = 33, FRAME = 16;
  const failure = (code, message) => Object.assign(new Error(message ?? code), { code });
  const utf8Length = s => new TextEncoder().encode(s).length;
  const depth = v => (v && typeof v === 'object' ? 1 + Math.max(0, ...Object.values(v).map(depth)) : 0);
  const freeze = v => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };

  /**
   * bus: { post(msg), onmessage }, delivers to every OTHER client with whatever latency and loss it likes.
   * clock: { now(), after(ms, fn) -> cancel, every(ms, fn) -> stop }. wall(): Date.now() equivalent.
   */
  function createMockRoom({ bus, clock, peerId, wall = Date.now, crashMs = 5000, joinDelay = 60, callsPerSec = 40 }) {
    const rooms = new Map();
    const stats = { calls: 0, rejected: 0, largest: 0, perSecond: 0, recent: [] };
    let online = true, dead = false, hidden = false, heartbeat = null;
    const post = msg => { if (online && !dead) bus.post(msg); };

    class NamedRoom {
      constructor(name) {
        this.name = name;
        this.mine = {};
        this.ver = 0;
        this.others = new Map();      // peer id -> { obj, ver, heard, joined }
        this.subs = new Set();
        this.connSubs = new Set();
        this.pendingSend = null;
        this.pendingFrame = null;
        this.lastSend = -Infinity;
        this.left = new Set();
        this.me = null;
        this.#refreshMe();
      }
      #refreshMe() {
        this.me = freeze({ peer: peerId, by: 'by-' + peerId, isMe: true, sameTab: true, kind: 'viewer', guest: false,
          presence: structuredClone(this.mine), updatedAt: wall() });
        this.changed();
      }
      post(kind) { post({ room: this.name, from: peerId, kind, ver: this.ver, presence: this.mine }); }
      changed() {
        if (this.pendingFrame || dead) return;
        this.pendingFrame = clock.after(FRAME, () => { this.pendingFrame = null; if (!hidden) this.deliver(); });
      }
      deliver() {
        const now = new Map(this.peers().map(p => [p.peer, p]));
        for (const sub of [...this.subs]) {
          const joined = [], updated = [], left = [];
          for (const [id, p] of now) {
            const was = sub.known.get(id);
            if (!was) joined.push(p); else if (was !== p) updated.push(p);
          }
          for (const [id, p] of sub.known) if (!now.has(id)) left.push(p);
          sub.known = now;
          if (joined.length || updated.length || left.length) sub.fn({ peers: [...now.values()], joined, left, updated });
        }
      }
      receive(msg) {
        if (msg.kind === 'bye') {
          if (this.others.delete(msg.from)) this.changed();
          this.left.add(msg.from);
          return;
        }
        if (msg.kind === 'join') { this.left.delete(msg.from); clock.after(5, () => this.post('state')); }
        if (this.left.has(msg.from)) return;               // late echo of someone who left
        const was = this.others.get(msg.from);
        if (was) was.heard = clock.now();
        if (was && msg.ver <= was.ver && msg.kind !== 'join') return;       // older or known: latest wins
        const obj = freeze({ peer: msg.from, by: 'by-' + msg.from, isMe: false, sameTab: false, kind: 'viewer', guest: false,
          presence: structuredClone(msg.presence), updatedAt: wall() });
        this.others.set(msg.from, { obj, ver: msg.ver, heard: clock.now() });
        this.changed();
      }
      sweep() {
        for (const [id, o] of this.others) {
          if (online && clock.now() - o.heard > crashMs) { this.others.delete(id); this.changed(); }
        }
        this.post('state');
      }

      // ---- the documented API ----
      async presence(patch) {
        if (dead) throw failure('closed');
        const now = clock.now();
        stats.calls++;
        stats.recent = stats.recent.filter(t => now - t < 1000);
        if (stats.recent.length >= callsPerSec) { stats.rejected++; throw failure('rate_limited'); }
        stats.recent.push(now);
        stats.perSecond = Math.max(stats.perSecond, stats.recent.length);
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) { stats.rejected++; throw failure('invalid_argument'); }
        const next = { ...this.mine, ...patch };
        for (const k of Object.keys(next)) if (next[k] === null || next[k] === undefined) delete next[k];
        const text = JSON.stringify(next), size = utf8Length(text);
        if (size > 4096 || depth(next) > 8) { stats.rejected++; throw failure('invalid_argument', `presence is ${size} bytes`); }
        stats.largest = Math.max(stats.largest, size);
        if (text === JSON.stringify(this.mine)) return;
        this.mine = JSON.parse(text);
        this.ver++;
        this.#refreshMe();
        this.pendingSend ??= new Promise(done => {
          clock.after(Math.max(0, this.lastSend + SEND_GAP - now), () => {
            this.pendingSend = null;
            this.lastSend = clock.now();
            this.post('state');
            done();
          });
        });
        await this.pendingSend;
      }
      peers() { return Object.freeze([this.me, ...[...this.others.values()].map(o => o.obj)]); }
      onPeers(fn) {
        const sub = { fn, known: new Map() };
        this.subs.add(sub);
        this.changed();
        return () => this.subs.delete(sub);
      }
      connected() { return online && !dead; }
      onConnection(fn) { this.connSubs.add(fn); return () => this.connSubs.delete(fn); }
      leave() { this.post('bye'); rooms.delete(this.name); this.subs.clear(); }
    }

    const join = async name => {
      if (!NAME.test(name)) throw failure('invalid_argument', 'bad room name');
      await new Promise(done => clock.after(joinDelay, done));
      if (dead) throw failure('closed');
      let room = rooms.get(name);
      if (!room) {
        rooms.set(name, room = new NamedRoom(name));
        room.post('join');
      }
      return room;
    };
    bus.onmessage = msg => { if (online && !dead) rooms.get(msg.room)?.receive(msg); };
    heartbeat = clock.every(HEARTBEAT, () => { for (const r of rooms.values()) r.sweep(); });

    const root = new NamedRoom('');
    const cap = { join };
    for (const k of ['presence', 'peers', 'onPeers', 'connected', 'onConnection']) cap[k] = root[k].bind(root);
    return {
      room: cap, peerId, stats,
      /** The tab dies without a goodbye; others notice after crashMs. */
      crash() { dead = true; heartbeat(); },
      /** Network loss and return. */
      setOnline(on) {
        if (online === on) return;
        online = on;
        for (const r of rooms.values()) {
          if (on) { for (const o of r.others.values()) o.heard = clock.now(); r.post('join'); }
          for (const fn of [...r.connSubs]) fn(on);
        }
      },
      /** Hidden tabs get no animation frames, so onPeers goes quiet while peers() keeps working. */
      setHidden(on) { hidden = on; if (!on) for (const r of rooms.values()) r.changed(); },
    };
  }

  globalThis.__createMockRoom = createMockRoom;

  if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' && !window.claude) {
    const { latency = [0, 0], drop = 0, startDelay = 0, crashMs, joinDelay, answer = 'room' } = window.__mockRoomOptions ?? {};
    // the real thing lives outside of the page and is not slowed down with it when the tab is hidden
    const { setTimeout, setInterval } = window.__steadyTimers ?? window;
    const clock = {
      now: () => performance.now(),
      after: (ms, fn) => { const h = setTimeout(fn, ms); return () => clearTimeout(h); },
      every: (ms, fn) => { const h = setInterval(fn, ms); return () => clearInterval(h); },
    };
    /** Another connection to the same rooms, for pages that play several people. */
    window.__openMockRoom = peerId => {
      const relayed = window.origin === 'null', channel = relayed ? null : new BroadcastChannel('mock-room');
      const bus = { post: msg => (relayed ? parent.postMessage(msg, '*') : channel.postMessage(msg)), onmessage: null };
      (channel ?? window).addEventListener('message', ({ data }) => {
        if (!data?.room || (data.kind === 'state' && Math.random() < drop)) return;
        const ms = latency[0] + Math.random() * (latency[1] - latency[0]);
        if (ms > 0) setTimeout(() => bus.onmessage(data), ms); else bus.onmessage(data);
      });
      return createMockRoom({ bus, clock, crashMs, joinDelay, peerId });
    };
    const mock = window.__mockRoom = window.__openMockRoom('p' + crypto.getRandomValues(new Uint32Array(4)).join('').slice(0, 21));
    const reply = name => (name === 'room' && answer === 'room' ? mock.room : null);
    window.claude = {
      use: name => new Promise(done => { if (answer !== 'never') setTimeout(() => done(reply(name)), startDelay); }),
    };
    addEventListener('pagehide', () => mock.crash());
  }
})();
