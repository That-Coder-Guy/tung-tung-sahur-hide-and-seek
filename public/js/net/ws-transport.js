// Client side of the Node server: one WebSocket, reconnecting with exponential backoff. The token from the server's
// welcome lets a reconnect (or a page reload) within 20 s take the same player over again. It is kept after leaving, too:
// whoever comes back to the same match finds their score.
import { decodeSnapshot, VERSION } from '../shared/protocol.js';
import { netError } from './host.js';

export const WS = {
  connectMs: 5000,         // give up on one attempt after this long
  silenceMs: 4000,         // snapshots arrive 15 times a second; silence means the connection is dead
  backoffMs: 400, backoffMaxMs: 6000, busyMs: 1000,      // the last: when the server is there and has asked for a moment (1013)
  firstTryMs: 20000,       // createSession fails if there is no server for this long: a small one that has just woken up needs its time
  giveUpMs: 120000,        // a running game is declared lost after this long
};
const BUSY_CLOSE = 1013, FATAL_CLOSE = 4000;  // the server closes with 4000+ when trying again would be pointless

/** ws(s)://.../ws next to the page, wherever it is served from. */
export function defaultWsUrl(base = globalThis.document?.baseURI ?? 'http://localhost:3000/') {
  const url = new URL('ws', base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = url.hash = '';
  return url.href;
}

function randomKey() { return [...globalThis.crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); }

export class WsTransport {
  /** handlers as in RoomTransport, plus identity(id) when the server gives this client a new player. storage may be null. */
  constructor({ url, code, name, color, clock, handlers, WebSocketClass = globalThis.WebSocket, storage = null }) {
    Object.assign(this, { url, code, name, color, clock, handlers, WebSocketClass, storage });
    this.key = `tung-token-${code}`;
    this.token = this.#stored();
    this.seat = randomKey();      // sent with every attempt: if the answer to an earlier one was too late, this one gets the same player and not a second one
    this.attempts = 0;
    this.selfId = null;
    this.isHost = false;
    this.ws = null;
    this.closed = false;
    this.failures = 0;
    this.epoch = 0;               // counts welcomes: a new connection may show an older sim time
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.settle = { resolve, reject };
      this.lostAt = this.clock.now();
      this.stopWatch = this.clock.every(500, () => this.#watch());
      this.#open();
    });
  }

  #stored() { try { return this.storage?.getItem(this.key) ?? null; } catch { return null; } }
  #store(token) {
    this.token = token;
    try { token ? this.storage?.setItem(this.key, token) : this.storage?.removeItem(this.key); } catch { /* storage blocked */ }
  }

  #open() {
    if (this.closed) return;
    let ws;
    this.lastHeard = this.clock.now();
    this.welcomed = false;
    try { ws = new this.WebSocketClass(this.url); } catch { this.#retry(); return; }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      ws.send(JSON.stringify({
        t: 'hello', v: VERSION, code: this.code, name: this.name, color: this.color, key: this.seat, n: ++this.attempts,
        ...(this.token && { token: this.token, again: this.selfId !== null }),
      }));
    };
    ws.onmessage = e => { if (this.ws === ws) this.#receive(e.data); };
    ws.onerror = () => {};         // always followed by onclose
    ws.onclose = e => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (e.code >= FATAL_CLOSE && e.code < 5000) this.#fail(netError(this.lastError?.code ?? 'closed', this.lastError?.message ?? 'The server closed the connection.'));
      else this.#retry(e.code === BUSY_CLOSE);
    };
  }

  #receive(data) {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    this.lastHeard = this.clock.now();
    if (msg.t === 'snap') {
      if (!this.welcomed) return;
      let S = null;
      try { S = decodeSnapshot(msg.d); } catch { /* garbage */ }
      if (S) this.handlers.snapshot(S, `server/${this.epoch}`);
    } else if (msg.t === 'welcome' && typeof msg.id === 'string') {
      this.welcomed = true;
      this.failures = 0;
      this.lostAt = null;
      this.epoch++;
      this.#store(typeof msg.token === 'string' ? msg.token : null);
      const changed = this.selfId !== msg.id;
      this.selfId = msg.id;
      if (changed) this.handlers.identity(msg.id);
      this.handlers.status('online');
      this.settle?.resolve();
      this.settle = null;
    } else if (msg.t === 'err') {
      this.lastError = { code: String(msg.code), message: String(msg.message) };
    }
  }

  #watch() {
    const now = this.clock.now(), quiet = now - this.lastHeard;
    // a page that was asleep has not listened: only trust the silence if this timer itself kept running
    const slept = now - (this.lastWatch ?? now) > 2000;
    this.lastWatch = now;
    if (slept) { this.lastHeard = now; return; }
    if (this.ws && quiet > (this.welcomed ? WS.silenceMs : WS.connectMs)) {
      const ws = this.ws;
      this.ws = null;
      try { ws.close(); } catch { /* already closed */ }
      this.#retry();
    }
  }

  #retry(busy) {
    if (this.closed || this.cancelRetry) return;
    const now = this.clock.now();
    this.lostAt ??= now;
    if (this.settle && now - this.lostAt > WS.firstTryMs) { this.#fail(netError('unreachable', 'The game server did not answer.')); return; }
    if (now - this.lostAt > WS.giveUpMs) { this.#fail(netError('lost', 'The connection to the game server was lost.')); return; }
    if (!this.settle) this.handlers.status('reconnecting');
    const wait = (busy ? WS.busyMs : Math.min(WS.backoffMs * 2 ** this.failures++, WS.backoffMaxMs)) * (0.7 + Math.random() * 0.6);
    this.cancelRetry = this.clock.after(wait, () => { this.cancelRetry = null; this.#open(); });
  }

  #fail(err) {
    this.#shutDown();
    if (this.settle) { this.settle.reject(err); this.settle = null; } else this.handlers.error(err);
  }

  #shutDown() {
    this.closed = true;
    this.stopWatch?.();
    this.cancelRetry?.();
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(1000); } catch { /* already closed */ }
  }

  send(cs) {
    if (this.welcomed && this.ws?.readyState === 1 && this.ws.bufferedAmount < 32768) this.ws.send(JSON.stringify({ t: 's', d: cs }));
  }

  async leave() {
    if (this.closed) return;
    if (this.ws?.readyState === 1) this.ws.send('{"t":"bye"}');
    this.#shutDown();
  }
}
