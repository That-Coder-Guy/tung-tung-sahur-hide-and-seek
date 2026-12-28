// Client entry to multiplayer: detectBackend(), listRooms(), createSession(). A Session looks the same whether the
// game runs in this page (solo), on an elected peer of a claude.ai room, or on the Node server.
import { SEND_MS, MAX_PLAYERS } from '../shared/constants.js';
import { encodeClient, decodeSnapshot, MAX_ACTIONS } from '../shared/protocol.js';
import { HostRunner, normalizeCode, randomCode, netError } from './host.js';
import { RoomTransport, listRoomGames } from './room-transport.js';
import { WsTransport, defaultWsUrl } from './ws-transport.js';
import { SimClock, systemClock } from './timer.js';

export { normalizeCode, randomCode };

const ACTION_GAP_MS = 25;        // actions go out at once unless the last update is even younger than this
const KEEP_ACKED_MS = 4000;      // acked actions are kept for this much sim time: a new host may not have seen them
const MAX_QUEUE = 64;
const FULL_AFTER_MS = 3000;      // hosted, but not let in for this long: the game is full
const LIST_EVERY_MS = 2000;
const IDLE_STATE = { ep: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, crouch: false, sprint: false, air: false, moving: false };

/**
 * Finds out how this page can do multiplayer. On claude.ai the `room` answer may take a minute, so never block the UI on it.
 * The game server is only asked for where there can be one: elsewhere the question would leave a 404 in the console.
 * `win` and `fetchFn` are test seams.
 */
export async function detectBackend({ win = globalThis, fetchFn = globalThis.fetch } = {}) {
  try {
    const room = await win.claude?.use?.('room');
    if (room) return { kind: 'room', room };
  } catch { /* not granted */ }
  if (win.origin === 'null') return { kind: 'none' };          // sandboxed without an origin of its own
  try {
    const res = await fetchFn('./api/info', { signal: AbortSignal.timeout(4000), cache: 'no-store' });
    if (res.ok && (await res.json())?.tung === 1) return { kind: 'ws' };
  } catch { /* no server, or it is too busy */ }
  return { kind: 'none' };
}

/** Calls cb([{ code, players, max, phase, host }]) now and on every change. @returns stop() */
export function listRooms(backend, cb, { clock = systemClock(), fetchFn = globalThis.fetch } = {}) {
  if (backend.kind === 'room') return listRoomGames(backend.room, cb, clock);
  if (backend.kind !== 'ws') { cb([]); return () => {}; }
  let stopped = false, busy = false, shown = null;
  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      const res = await fetchFn('./api/rooms', { signal: AbortSignal.timeout(4000), cache: 'no-store' });
      const list = res.ok ? await res.json() : [];
      const key = JSON.stringify(list);
      if (!stopped && Array.isArray(list) && key !== shown) { shown = key; cb(list); }
    } catch { /* server away: keep the last list */ }
    busy = false;
  };
  poll();
  const stop = clock.every(LIST_EVERY_MS, poll);
  return () => { stopped = true; stop(); };
}

/**
 * Joins (or founds) a game. Resolves once this client has an identity; the first 'snapshot' follows shortly after.
 * Rejects with an Error whose .code is one of bad_code | no_backend | unreachable | full | server_full | limit_reached | ...
 * mode 'online' without a code opens a new game under a random one. `seed` fixes the first map if this page hosts.
 */
export async function createSession(options) {
  const { backend = { kind: 'none' }, mode = 'online', name = 'Player', color = 0, visible, clock = systemClock() } = options;
  const isVisible = visible ?? (() => globalThis.document?.visibilityState !== 'hidden');
  let code = null;
  if (mode === 'online') {
    code = options.code ? normalizeCode(options.code) : randomCode();
    if (!code) throw netError('bad_code', 'Room codes are 3 to 12 letters or digits.');
  }
  const session = new Session({ code, mode, name, color, clock });
  const common = { code, clock, visible: isVisible, handlers: session.handlers, seed: options.seed, SimClass: options.SimClass };
  if (mode === 'solo') session.transport = new LocalTransport(common);
  else if (backend.kind === 'room') session.transport = new RoomTransport({ ...common, room: backend.room, fresh: !options.code, wallClock: options.wallClock });
  else if (backend.kind === 'ws') {
    let storage = null;
    try { storage = options.storage ?? globalThis.sessionStorage ?? null; } catch { /* blocked */ }
    session.transport = new WsTransport({
      ...common, name, color, storage, url: backend.url ?? defaultWsUrl(), WebSocketClass: options.WebSocketClass ?? globalThis.WebSocket,
    });
  } else throw netError('no_backend', 'Multiplayer is not available here.');
  await session.open();
  return session;
}

/** Solo: the whole game runs in this page. */
class LocalTransport {
  constructor({ clock, handlers, seed, SimClass }) {
    Object.assign(this, { clock, handlers, seed, SimClass });
    this.selfId = 'me';
    this.isHost = true;
  }

  async connect() {
    this.runner = new HostRunner({
      clock: this.clock, seed: this.seed, SimClass: this.SimClass,
      onSnapshot: encoded => {
        const S = decodeSnapshot(encoded);
        if (S) this.handlers.snapshot(S, 'solo');
      },
    });
    this.handlers.status('online');
  }

  send(cs) { this.runner.admit(this.selfId, cs); }
  async leave() { this.runner.stop(); }
}

class Session {
  #listeners = new Map();
  #state = null;               // latest state from the game
  #queue = [];                 // [{ seq, body: [type, ...args], ackedAt: sim time | null }], oldest first
  #seq = 0;
  #ack = 0;
  #synced = false;             // seq numbers start after what the host has already seen from this player
  #source = null;
  #lastSent = -Infinity;
  #lastKey = '';
  #waitingSince = null;

  constructor({ code, mode, name, color, clock }) {
    Object.assign(this, { code, mode, name, color, clock });
    this.status = 'connecting';
    this.snapshot = null;
    this.simClock = new SimClock(clock);
    this.handlers = {
      snapshot: (S, source) => this.#onSnapshot(S, source),
      status: status => this.#setStatus(status),
      identity: () => this.#newIdentity(),
      error: err => this.#onError(err),
    };
  }

  get selfId() { return this.transport.selfId; }
  get isHost() { return this.transport.isHost; }

  async open() {
    try { await this.transport.connect(); } catch (err) { this.status = 'closed'; throw err; }
    if (this.status === 'closed') return;
    this.stopPump = this.clock.every(SEND_MS / 2, () => this.#pump());
    this.onPageHide = e => { if (!e.persisted) this.transport.unload?.(); };
    globalThis.addEventListener?.('pagehide', this.onPageHide);
    this.#transmit();
  }

  // ---- events ----------------------------------------------------------------------------

  /** @returns off() */
  on(type, fn) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(fn);
    return () => this.#listeners.get(type).delete(fn);
  }

  #emit(type, detail) {
    for (const fn of [...this.#listeners.get(type) ?? []]) {
      try { fn(detail); } catch (err) { console.error(`[session] '${type}' listener failed:`, err); }
    }
  }

  #setStatus(status) {
    if (this.status === status || this.status === 'closed') return;
    this.status = status;
    this.#emit('status', status);
  }

  #onError(err) {
    if (this.status === 'closed') return;
    this.#close();
    this.#emit('error', { code: err.code, message: err.message });
  }

  // ---- game -> host ----------------------------------------------------------------------

  /** Call every frame with the local player's state; what is actually sent is throttled and only the newest counts. */
  send(state) {
    this.#state = state;
    this.#pump();
  }

  /** Queues a game action. It is repeated until the host confirms it, and applied exactly once, in order. */
  action(type, ...args) {
    if (this.status === 'closed' || this.#queue.length >= MAX_QUEUE) return;
    this.#queue.push({ seq: this.#synced ? ++this.#seq : 0, body: [type, ...args], ackedAt: null });
    if (this.clock.now() - this.#lastSent >= ACTION_GAP_MS) this.#transmit();
  }

  #pump() {
    if (this.status !== 'closed' && this.clock.now() - this.#lastSent >= SEND_MS - 4) this.#transmit();
  }

  #transmit() {
    const now = this.clock.now();
    const actions = this.#synced ? this.#queue.filter(a => a.seq > this.#ack).slice(0, MAX_ACTIONS).map(a => [a.seq, ...a.body]) : [];
    const state = { ...IDLE_STATE, ...this.#state };
    // standing still and nothing to say: a slow heartbeat is enough
    const key = JSON.stringify([state, actions]);
    if (key === this.#lastKey && now - this.#lastSent < 250) return;
    this.#lastKey = key;
    this.#lastSent = now;
    this.transport.send(encodeClient({ ...state, name: this.name, color: this.color, t: this.now(), actions }));
  }

  // ---- host -> game ----------------------------------------------------------------------

  #onSnapshot(S, source) {
    if (this.status === 'closed') return;
    const migrated = this.#source !== null && this.#source !== source;
    this.#source = source;
    this.snapshot = S;
    this.simClock.push(S.t);
    const me = S.players.find(p => p.id === this.selfId);
    if (me) this.#acknowledge(me.ack, migrated, S.t);
    this.#checkFull(S, me);
    if (this.status === 'closed') return;
    if (migrated && this.transport.peerHosted) this.#emit('migrate');           // on a server it only means that I have reconnected
    this.#emit('snapshot', S);
  }

  #acknowledge(ack, migrated, t) {
    if (!this.#synced) {
      this.#synced = true;
      this.#ack = this.#seq = ack;
      for (const a of this.#queue) a.seq = ++this.#seq;
    }
    if (ack < this.#ack) {
      // The new host continues from a state in which it had not seen my last actions: send those again. If it knows
      // even less than I still remember, this is a different game and the old actions mean nothing there.
      const oldest = this.#queue[0]?.seq ?? Infinity;
      const replay = migrated && ack >= oldest - 1;
      this.#queue = this.#queue.filter(a => a.ackedAt === null || (replay && a.seq > ack));
      for (const a of this.#queue) a.ackedAt = null;
    }
    this.#ack = ack;
    this.#seq = Math.max(this.#seq, ack);
    for (const a of this.#queue) if (a.seq <= ack) a.ackedAt ??= t;
    this.#queue = this.#queue.filter(a => a.ackedAt === null || t - a.ackedAt < KEEP_ACKED_MS);
  }

  /** A new player on the server (first welcome, or the old one expired): what was queued for the old one is void. */
  #newIdentity() {
    if (this.#synced) this.#queue = [];
    this.#synced = false;
    this.#seq = this.#ack = 0;
    this.simClock.reset();
  }

  #checkFull(S, me) {
    const full = !me && S.players.filter(p => !p.bot).length >= MAX_PLAYERS;
    if (!full) { this.#waitingSince = null; return; }
    this.#waitingSince ??= this.clock.now();
    if (this.clock.now() - this.#waitingSince > FULL_AFTER_MS) this.#onError(netError('full', 'This game is full.'));
  }

  /** Estimated sim time in ms: smoothed, monotonic, matched to when snapshots usually arrive here. */
  now() { return this.simClock.now(); }

  // ---- end -------------------------------------------------------------------------------

  #close() {
    this.stopPump?.();
    globalThis.removeEventListener?.('pagehide', this.onPageHide);
    this.#setStatus('closed');
    return this.transport.leave().catch(() => {});
  }

  /** Leaves the game; a host passes it on first. Resolves when the goodbye is sent. */
  leave() { return this.status === 'closed' ? Promise.resolve() : this.#close(); }
}
