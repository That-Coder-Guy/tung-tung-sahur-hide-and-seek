// Dedicated server: serves public/ and runs one authoritative HostRunner per room code over WebSockets.
//   PORT=3000 node server/server.js
// Client -> server: {t:'hello',v,code,name,color,key?,n?,token?,again?}, {t:'s',d:clientState}, {t:'bye'}
//   key = a secret of this page, the same in all its attempts to get in, n = counts them; token = who it was before, from an earlier welcome
// Server -> client: {t:'welcome',id,token,code}, {t:'snap',d:snapshot}, {t:'err',code,message} followed by a close
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import { gzip as gzipCb } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAX_PLAYERS } from '../public/js/shared/constants.js';
import { VERSION } from '../public/js/shared/protocol.js';
import { HostRunner, normalizeCode, versionError } from '../public/js/net/host.js';
import { createClock } from '../public/js/net/timer.js';
import { createHouses } from './houses.js';

const gzip = promisify(gzipCb);
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

export const LIMITS = {
  messageBytes: 2048,        // a client state is at most 700 bytes
  messagesPerSec: 40, burst: 80,
  maxDropped: 400,           // this many messages over the rate limit and the client is thrown out
  maxGarbage: 50,            // same for messages that make no sense
  rooms: 40, roomsPerIp: 4,
  roomBurst: 3, roomEveryMs: 2000,      // each new room builds a house, which holds up all others: this many at once, then one per interval
  connections: 400, connectionsPerIp: 40,
  helloMs: 5000,
  reclaimMs: 20000,          // a lost player can come back this long (AWAY in net/host.js: a round waits less for its seeker)
  pingMs: 5000,              // two unanswered pings and the connection is dead
  bufferedBytes: 64 * 1024,  // slow receivers skip snapshots instead of queueing them
};
const CLOSE = { BAD_REQUEST: 4000, FULL: 4002, REPLACED: 4003, SERVER_FULL: 4004, VERSION: 4005, ABUSE: 4008, RESTART: 1012, BUSY: 1013 };

const KEY = /^[0-9a-z]{32}$/;

// ---- rooms --------------------------------------------------------------------------------

class Room {
  constructor(code, { ip, clock, limits, SimClass, seed, onEmpty }) {
    Object.assign(this, { code, ip, clock, limits, onEmpty });
    this.clients = new Map();        // player id -> { id, token, key, turn (of the page it belongs to, see enter), ws | null, cancelExpiry }
    this.former = new Map();         // token -> id of those who left; good for as long as the runner keeps their score
    this.runner = new HostRunner({ clock, SimClass, seed, onSnapshot: encoded => this.#broadcast(encoded) });
  }

  #broadcast(encoded) {
    const text = `{"t":"snap","d":${JSON.stringify(encoded)}}`;
    for (const { ws } of this.clients.values()) {
      if (ws?.readyState === 1 && ws.bufferedAmount < this.limits.bufferedBytes) ws.send(text);
    }
  }

  /**
   * The player an earlier attempt of the same page has got, a returning one for a valid token (unless that player is still connected and this is
   * not a reconnect), else a new one. null = full, undefined = this attempt is older than one that is in already.
   */
  enter(ws, { name, color, key, n, token, again }) {
    const mine = typeof key === 'string' && KEY.test(key) ? key : null, turn = Number.isInteger(n) ? n : 0, all = [...this.clients.values()];
    let client = mine && all.find(c => c.key === mine);
    if (client && turn < client.turn) return undefined;
    client ||= typeof token === 'string' ? all.find(c => c.token === token) : undefined;
    if (client?.ws && again !== true && !(mine && client.key === mine)) client = undefined;       // a duplicated tab carries the same token
    if (client) {
      Object.assign(client, { key: mine, turn });
      client.cancelExpiry?.();
      client.cancelExpiry = null;
      const old = client.ws;
      client.ws = ws;
      if (old) refuse(old, CLOSE.REPLACED, 'replaced', 'This player continued in another connection.');
      return client;
    }
    for (const [t, id] of this.former) if (!this.runner.kept.has(id)) this.former.delete(t);
    client = this.former.has(token) ? { id: this.former.get(token), token } : { id: randomBytes(8).toString('hex'), token: randomBytes(16).toString('hex') };
    Object.assign(client, { ws, key: mine, turn, cancelExpiry: null });
    if (!this.runner.join(client.id, { name, color })) return null;
    this.former.delete(client.token);
    this.clients.set(client.id, client);
    return client;
  }

  /** One client state. A player who was away for so long that the game went on without them rejoins it by this. */
  hear({ id }, raw, ws, reject) {
    if (this.runner.admit(id, raw)) return;
    if (this.runner.has(id)) reject(); else refuse(ws, CLOSE.FULL, 'full', 'Your place in this game was taken while you were away.');
  }

  /** The connection is gone; the player stays for a while in case it comes back. */
  lost(client, ws) {
    if (client.ws !== ws) return;
    client.ws = null;
    this.runner.disconnected(client.id);
    client.cancelExpiry = this.clock.after(this.limits.reclaimMs, () => this.remove(client));
  }

  remove(client) {
    client.cancelExpiry?.();
    client.ws = null;
    if (!this.clients.delete(client.id)) return;
    this.runner.drop(client.id);
    this.former.set(client.token, client.id);
    if (!this.clients.size) this.onEmpty();
  }

  info() {
    const S = this.runner.snapshot;
    const humans = S?.players.filter(p => !p.bot) ?? [];
    return {
      code: this.code, players: this.clients.size, max: MAX_PLAYERS, phase: S?.phase ?? 'lobby',
      host: humans.find(p => p.id === S.leaderId)?.name ?? humans[0]?.name ?? '',
    };
  }

  close() {
    this.runner.stop();
    for (const c of this.clients.values()) {
      c.cancelExpiry?.();
      const ws = c.ws;
      c.ws = null;
      ws?.close(CLOSE.RESTART, 'server restarting');
    }
    this.clients.clear();
  }
}

function refuse(ws, closeCode, code, message) {
  if (ws.readyState !== 1) return;
  ws.send(JSON.stringify({ t: 'err', code, message }));
  ws.close(closeCode, code);
}

// ---- connections --------------------------------------------------------------------------

const NEARBY = /^(::ffff:)?(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\.|^::1$|^f[cd]/i;
/** Address the limits per player go by. Behind a proxy on this machine or network it is the one the proxy names last; anybody could claim the others. */
function addressOf(req) {
  const ip = req.socket.remoteAddress ?? '?', named = NEARBY.test(ip) && req.headers['x-forwarded-for']?.split(',').pop().trim();
  return named || ip;
}

function createGameServer({ clock, limits, SimClass }) {
  const houses = SimClass ? null : createHouses(2 * limits.rooms + 2);
  const rooms = new Map();
  const perIp = new Map();
  const openers = new Map();       // ip -> { left, at }: how many more rooms it may open right now
  const wss = new WebSocketServer({ noServer: true, maxPayload: limits.messageBytes, perMessageDeflate: false });

  /** @returns false if this address has opened too many rooms in the last few seconds */
  function mayOpen(ip) {
    const now = clock.now(), refilled = o => Math.min(limits.roomBurst, o.left + (now - o.at) / limits.roomEveryMs);
    for (const [key, o] of openers) if (refilled(o) >= limits.roomBurst) openers.delete(key);
    const left = openers.has(ip) ? refilled(openers.get(ip)) : limits.roomBurst;
    if (left < 1) return false;
    openers.set(ip, { left: left - 1, at: now });
    return true;
  }

  function enterRoom(ws, msg, ip) {
    if (msg.v !== VERSION) { refuse(ws, CLOSE.VERSION, 'version', versionError().message); return null; }        // a page from before the last update
    const code = normalizeCode(msg.code);
    if (!code) { refuse(ws, CLOSE.BAD_REQUEST, 'bad_code', 'Room codes are 3 to 12 letters or digits.'); return null; }
    let room = rooms.get(code);
    if (!room) {
      if (rooms.size >= limits.rooms) { refuse(ws, CLOSE.SERVER_FULL, 'server_full', 'The server has no free rooms.'); return null; }
      if ([...rooms.values()].filter(r => r.ip === ip).length >= limits.roomsPerIp) { refuse(ws, CLOSE.SERVER_FULL, 'limit_reached', 'You have too many games open.'); return null; }
      if (houses?.isBusy()) { refuse(ws, CLOSE.BUSY, 'busy', 'The next house is still being built.'); return null; }        // to make a second one here and now would take both even longer
      if (!mayOpen(ip)) { refuse(ws, CLOSE.BUSY, 'busy', 'Too many new games at once.'); return null; }        // the client tries again by itself
      const created = room = new Room(code, {
        ip, clock, limits, SimClass: SimClass ?? houses.SimClass, seed: houses?.seed(),
        onEmpty: () => { created.close(); if (rooms.get(code) === created) rooms.delete(code); if (!rooms.size) houses?.stock(); },
      });
      rooms.set(code, room);
    }
    const client = room.enter(ws, msg);
    if (client === undefined) { refuse(ws, CLOSE.REPLACED, 'replaced', 'A later attempt of this page is in already.'); return null; }
    if (!client) {
      refuse(ws, CLOSE.FULL, 'full', 'This game is full.');
      if (!room.clients.size) room.onEmpty();
      return null;
    }
    ws.send(JSON.stringify({ t: 'welcome', id: client.id, token: client.token, code }));
    return { room, client };
  }

  wss.on('connection', (ws, req) => {
    const ip = addressOf(req);
    const mine = (perIp.get(ip) ?? 0) + 1;
    perIp.set(ip, mine);
    let seat = null, tokens = limits.burst, refilled = clock.now(), dropped = 0, garbage = 0;
    ws.missedPings = 0;
    ws.on('pong', () => { ws.missedPings = 0; });
    ws.on('error', () => {});             // oversized or broken frames: ws closes the connection by itself
    const cancelHello = clock.after(limits.helloMs, () => { if (!seat) ws.terminate(); });
    ws.on('close', () => {
      cancelHello();
      const left = perIp.get(ip) - 1;
      if (left > 0) perIp.set(ip, left); else perIp.delete(ip);
      seat?.room.lost(seat.client, ws);
    });
    if (wss.clients.size > limits.connections || mine > limits.connectionsPerIp) {
      refuse(ws, CLOSE.SERVER_FULL, 'server_full', 'The server is full.');
      return;
    }

    const reject = () => {
      if (++garbage > limits.maxGarbage) refuse(ws, CLOSE.ABUSE, 'abuse', 'Too many invalid messages.');
    };
    ws.on('message', (data, isBinary) => {
      if (ws.readyState !== 1) return;
      const now = clock.now();
      tokens = Math.min(limits.burst, tokens + (now - refilled) * limits.messagesPerSec / 1000);
      refilled = now;
      if (tokens < 1) {
        if (++dropped > limits.maxDropped) refuse(ws, CLOSE.ABUSE, 'abuse', 'Too many messages.');
        return;
      }
      tokens--;
      let msg = null;
      if (!isBinary) try { msg = JSON.parse(data.toString()); } catch { /* not JSON */ }
      if (!msg || typeof msg !== 'object') { reject(); return; }
      if (msg.t === 'hello' && !seat) seat = enterRoom(ws, msg, ip);
      else if (msg.t === 's' && seat) seat.room.hear(seat.client, msg.d, ws, reject);
      else if (msg.t === 'bye' && seat) { seat.room.remove(seat.client); ws.close(1000); }
      else reject();
    });
  });

  const stopPings = clock.every(limits.pingMs, () => {
    for (const ws of wss.clients) {
      if (ws.missedPings++ >= 2) ws.terminate(); else ws.ping();
    }
  });

  return {
    rooms, wss,
    list: () => [...rooms.values()].filter(r => r.clients.size).map(r => r.info()).sort((a, b) => b.players - a.players),
    close() {
      stopPings();
      houses?.close();
      for (const room of rooms.values()) room.close();
      rooms.clear();
      for (const ws of wss.clients) ws.close(CLOSE.RESTART);
      wss.close();
    },
  };
}

// ---- static files -------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.xml': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
const COMPRESSIBLE = /^(text\/|application\/|image\/svg)/;

/** URL path -> real file inside root, or null. Covers "..", encoded slashes, NUL bytes, dotfiles and symlinks leading out. */
async function resolveFile(root, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (/[\0\\]/.test(rel) || rel.split('/').some(part => part.startsWith('.'))) return null;
  if (rel.endsWith('/')) rel += 'index.html';
  try {
    const file = await realpath(path.join(root, rel));
    return file.startsWith(root + path.sep) && (await stat(file)).isFile() ? file : null;
  } catch { return null; }
}

function createStatic(publicDir) {
  const zipped = new Map();         // file -> { etag, body }
  const rootReady = realpath(publicDir);
  return async (req, res, urlPath) => {
    const file = await resolveFile(await rootReady, urlPath);
    if (!file) { sendText(res, 404, 'Not found'); return; }
    const info = await stat(file);
    const etag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
    const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    const headers = { 'Content-Type': type, ETag: etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return; }
    let body;
    if (info.size > 1024 && COMPRESSIBLE.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      let hit = zipped.get(file);
      if (hit?.etag !== etag) zipped.set(file, hit = { etag, body: await gzip(await readFile(file)) });
      body = hit.body;
      headers['Content-Encoding'] = 'gzip';
    } else body = await readFile(file);
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : body);
  };
}

const sendText = (res, status, text) => { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(text); };
const sendJson = (res, value) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(value));
};

// ---- start / stop -------------------------------------------------------------------------

/** @returns { port, rooms, close(): Promise }. Options are for tests and embedding; port 0 picks a free one. */
export async function startServer({ port = 3000, host, publicDir = PUBLIC_DIR, limits = {}, clock = createClock(), SimClass } = {}) {
  const game = createGameServer({ clock, SimClass, limits: { ...LIMITS, ...limits } });
  const serveFile = createStatic(publicDir);
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD'); sendText(res, 405, 'Method not allowed'); return; }
    const urlPath = req.url.split(/[?#]/, 1)[0];
    if (urlPath === '/api/info') sendJson(res, { tung: 1, v: VERSION, rooms: game.rooms.size });
    else if (urlPath === '/api/rooms') sendJson(res, game.list());
    else serveFile(req, res, urlPath).catch(() => { if (!res.headersSent) sendText(res, 500, 'Server error'); else res.destroy(); });
  });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (req.url.split('?', 1)[0] !== '/ws') { socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); return; }
    game.wss.handleUpgrade(req, socket, head, ws => game.wss.emit('connection', ws, req));
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  let closing = null;
  return {
    port: server.address().port,
    rooms: game.rooms,
    /** Tells clients to reconnect (they do so by themselves), then stops. Stragglers are cut off after a second. */
    close: () => (closing ??= new Promise(resolve => {
      game.close();
      server.close(resolve);
      server.closeIdleConnections();
      setTimeout(() => { for (const ws of game.wss.clients) ws.terminate(); server.closeAllConnections(); }, 1000).unref();
    })),
  };
}

const lanUrls = port => Object.values(os.networkInterfaces()).flat()
  .filter(a => a.family === 'IPv4' && !a.internal).map(a => `http://${a.address}:${port}/`);

if (process.argv[1] && fileURLToPath(import.meta.url) === await realpath(process.argv[1]).catch(() => '')) {
  const port = Number(process.env.PORT ?? 3000);
  try {
    const server = await startServer({ port });
    console.log(`Tung Tung Tung Sahur: Hide & Seek\n  this computer:  http://localhost:${server.port}/`);
    for (const url of lanUrls(server.port)) console.log(`  your network:   ${url}`);
    const stop = () => { console.log('Shutting down.'); server.close().then(() => process.exit(0)); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try: PORT=${port + 1} npm start` : err);
    process.exit(1);
  }
}
