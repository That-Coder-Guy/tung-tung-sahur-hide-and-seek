// Peer-hosted multiplayer over the claude.ai `room` capability (docs/room-capability.md), presence only.
// Every peer publishes { c: client state, j: joined at, vis }, the elected host { h: {term, s: snapshot, resign?}, j, vis }.
// Presence is lossy "latest state wins", so everything here is absolute state that is re-evaluated from room.peers().
import { MAX_PLAYERS, PHASE, clamp } from '../shared/constants.js';
import { encodeSnapshot, decodeSnapshot, VERSION } from '../shared/protocol.js';
import { HostRunner, netError, normalizeCode, versionError } from './host.js';

export const ROOM = {
  maxBytes: 3900,          // presence hard limit is 4096
  callsPerSec: 17,         // presence budget is about 40/s per page, stay well below
  foundMs: 2200,           // how long the first peer listens before founding a game: the peer list takes 1-2 s to fill up
  freshMs: 400,            // the same for a new game under a random code, where nobody can be
  staleMs: 2500,           // a host whose snapshots stop changing for this long is dead
  buildMs: 2500,           // extra patience right after a phase change, when a slow host is busy building the new house
  goneMs: 2500,            // a peer missing for this long has left (brief reconnects are normal)
  awayMs: 10000,           // during a round a silent hider keeps the place this long
  rankMs: 700,             // the n-th best candidate waits n times this before taking over
  hostLeftMs: 250,         // settling time after the host vanished from the peer list
  handOverMs: 600,         // host tab hidden for this long -> hand the game to a visible peer
  resignMs: 2500,          // nobody took over: resume hosting
  resignRetryMs: 15000,
  settleMs: 1500,          // after a reconnect the peer list needs a moment to fill up again
  tickMs: 33,
  advertMs: 1000,
};
const MAX_TERM = 1e6;
const ACTIVE = new Set([PHASE.HIDING, PHASE.SEEKING]);
const LOBBY = 'lobby';
const BACK_SOON = 2;             // goodbye of a page that closes: it may be a reload, so a round keeps the seat for a while
const ROOM_PREFIX = `g-v${VERSION}-`;           // version 1 used 'g-'
const ADVERT = `g${VERSION}`;                   // presence key of a game in the lobby; version 1 used 'g' and does not see these
const utf8 = new TextEncoder();
export const byteLength = value => utf8.encode(JSON.stringify(value)).length;

/** Encoded snapshot whose presence object stays under the limit: old events go first, then all events. */
export function fitSnapshot(encoded, snapshot, wrap) {
  let events = snapshot.events;
  while (byteLength(wrap(encoded)) > ROOM.maxBytes) {
    if (!events.length) return null;
    events = events.slice(Math.floor(events.length / 2) + 1);
    encoded = encodeSnapshot({ ...snapshot, events });
  }
  return encoded;
}

/**
 * The shared lobby room is used by the game list and by a host's advert, possibly at once or in quick succession
 * (joining twice returns the same object), so users are counted and leaving is delayed.
 */
const lobbies = new WeakMap();     // room namespace -> { users, joined: Promise<NamedRoom> }
function useLobby(room, clock) {
  let entry = lobbies.get(room);
  if (!entry) {
    entry = { users: 0, joined: room.join(LOBBY) };
    lobbies.set(room, entry);
    entry.joined.catch(() => lobbies.delete(room));
  }
  entry.users++;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    entry.users--;
    clock.after(3000, () => {
      if (entry.users > 0 || lobbies.get(room) !== entry) return;
      lobbies.delete(room);
      entry.joined.then(r => r.leave()).catch(() => {});
    });
  };
  return { joined: entry.joined, release };
}

/** Is this code taken by a game of another version, and by none of ours? */
function isForeign(peers, code) {
  const versions = new Set();
  for (const { presence, kind, isMe } of peers) if (kind !== 'agent' && !isMe && presence && typeof presence === 'object') {
    for (const [key, g] of Object.entries(presence)) if (/^g\d*$/.test(key) && normalizeCode(g?.code) === code) versions.add(key);
  }
  return versions.size > 0 && !versions.has(ADVERT);
}

/** Turns lobby presence (untrusted) into the list of open games of this version, fullest first. */
function readAdverts(peers) {
  const byCode = new Map();
  for (const { presence, kind, isMe } of peers) {
    const g = presence?.[ADVERT], code = normalizeCode(g?.code);
    if (kind === 'agent' || isMe || !code || !Number.isInteger(g.n) || !Number.isInteger(g.max)) continue;
    const row = {
      code, players: clamp(g.n, 0, 99), max: clamp(g.max, 0, 99),
      phase: typeof g.phase === 'string' ? g.phase.slice(0, 10) : 'lobby', host: typeof g.host === 'string' ? g.host.slice(0, 16) : '',
    };
    if (!(byCode.get(code)?.players >= row.players)) byCode.set(code, row);     // split brain: show the bigger half
  }
  return [...byCode.values()].sort((a, b) => b.players - a.players || (a.code < b.code ? -1 : 1));
}

/** Open games advertised by hosts: cb([{ code, players, max, phase, host }]) now and whenever the list changes. */
export function listRoomGames(room, cb, clock) {
  let stopPoll = () => {}, stopped = false, shown = null, lobby;
  const show = list => {
    const key = JSON.stringify(list);
    if (key !== shown) { shown = key; cb(list); }
  };
  const start = () => {
    lobby = useLobby(room, clock);
    lobby.joined.then(r => {
      if (stopped) return;
      const refresh = () => show(readAdverts(r.peers()));
      refresh();
      stopPoll = clock.every(500, refresh);
    }).catch(() => {
      if (stopped) return;
      show([]);
      stopPoll = clock.after(3000, start);
    });
  };
  start();
  return () => { stopped = true; stopPoll(); lobby.release(); };
}

export class RoomTransport {
  /** handlers: { snapshot(S, source), status(s), error(err) }. `source` differs whenever another peer hosts. */
  constructor({ room, code, fresh, clock, visible, handlers, seed, SimClass, wallClock = Date.now }) {
    Object.assign(this, { ns: room, code, clock, visible, handlers, seed, SimClass, wallClock });
    this.foundMs = fresh ? ROOM.freshMs : ROOM.foundMs;
    this.selfId = null;
    this.isHost = false;
    this.peerHosted = true;
    this.runner = null;
    this.cs = null;                 // my latest encoded client state
    this.claims = new Map();        // peer id -> { peer, term, resign, S, changedAt }
    this.seen = new Map();          // peer id -> { at, obj, j, vis, bye }: every game peer heard from recently
    this.people = new Map();        // peer id -> the person behind it as told by the platform, also of peers who have left
    this.maxTerm = 0;
    this.lastSnapshot = null;       // newest snapshot applied, the state a new host continues from
    this.lastTerm = 0;              // and the term of its host
    this.needHost = null;           // since when nobody has been hosting
    this.resignedAt = null;
    this.nextResignAt = 0;
    this.hiddenAt = null;
    this.tokens = 2;
    this.dirty = false;
    this.advert = null;
    this.lookout = null;            // the lobby, until it is clear that there is a game under this code or none
    this.fresh = fresh;
  }

  async connect() {
    this.net = await this.#joinWithRetry();
    const { clock } = this;
    this.selfId = this.net.peers().find(p => p.isMe)?.peer;
    for (let i = 0; !this.selfId && i < 50; i++) {
      await new Promise(done => clock.after(50, done));
      this.selfId = this.net.peers().find(p => p.isMe)?.peer;
    }
    if (!this.selfId) { this.net.leave(); throw netError('unreachable', 'The room did not answer. Please try again.'); }
    this.joinedAt = Math.round(this.wallClock());
    this.startedAt = this.lastTick = this.lastPublish = this.lastRefill = clock.now();
    this.electFrom = this.startedAt;
    if (!this.fresh) {
      const look = this.lookout = { lobby: useLobby(this.ns, clock), net: null };
      look.lobby.joined.then(net => { look.net = net; }, () => {});
    }
    this.offlineAt = null;
    this.vis = !!this.visible();
    this.#call({ j: this.joinedAt, vis: this.vis, c: this.cs, h: null, bye: null });
    this.unsub = [
      this.net.onPeers(() => this.#evaluate(), err => this.#fatal(err)),
      clock.every(ROOM.tickMs, () => this.#tick()),
    ];
  }

  async #joinWithRetry() {
    for (let attempt = 0; ; attempt++) {
      try { return await this.ns.join(ROOM_PREFIX + this.code.toLowerCase()); } catch (err) {
        if (err?.code !== 'upstream_error' || attempt >= 2) {
          throw netError(err?.code ?? 'unreachable', 'Could not join the room. Please try again.');
        }
        await new Promise(done => this.clock.after(500 * 2 ** attempt, done));
      }
    }
  }

  // ---- outgoing --------------------------------------------------------------------------

  /** cs is an encoded client state. The host's own state goes straight into its Sim, without any latency. */
  send(cs) {
    this.cs = cs;
    if (this.runner) {
      this.runner.admit(this.selfId, cs);
      return;
    }
    this.dirty = true;
    this.#flush();
  }

  /** Sends the pending state if the presence budget allows it; otherwise the next tick will. */
  #flush() {
    const now = this.clock.now();
    this.tokens = Math.min(2, this.tokens + (now - this.lastRefill) * ROOM.callsPerSec / 1000);
    this.lastRefill = now;
    if (!this.dirty || this.tokens < 1 || !this.net) return;
    const base = { j: this.joinedAt, vis: this.vis };
    let patch;
    if (this.runner) {
      const { encoded, snapshot } = this.runner;
      if (!encoded) return;
      const wrap = s => ({ ...base, h: { term: this.runner.term, s, ...(this.resignedAt !== null && { resign: true }) } });
      const s = fitSnapshot(encoded, snapshot, wrap);
      if (!s) return;
      patch = { ...wrap(s), c: null };
    } else {
      patch = { ...base, c: this.cs, h: null };
    }
    this.dirty = false;
    this.tokens--;
    this.#call(patch);
  }

  #call(patch) {
    this.lastPublish = this.clock.now();
    // a refused or lost update is superseded by the next one, which is never more than a moment away
    return this.net.presence(patch).catch(() => { this.dirty = true; });
  }

  // ---- incoming --------------------------------------------------------------------------

  #tick() {
    const now = this.clock.now(), gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > 400) {
      // this page was frozen: whatever looks stale may just be unread, so forgive the gap
      for (const c of this.claims.values()) c.changedAt += gap;
      for (const p of this.seen.values()) p.at += gap;
      this.electFrom = Math.max(this.electFrom, now + 300);
    }
    if (!this.net.connected()) {
      this.offlineAt ??= now;
    } else if (this.offlineAt !== null) {
      this.offlineAt = null;
      this.electFrom = Math.max(this.electFrom, now + ROOM.settleMs);
    }
    const vis = !!this.visible();
    if (vis !== this.vis) { this.vis = vis; this.dirty = true; }
    this.#evaluate();
    if (this.closed) return;
    this.#handOver(now);
    if (!this.runner && now - this.lastPublish > 1000) this.dirty = true;        // heals a lost update
    this.#flush();
    if (this.runner && this.resignedAt === null) this.#advertise(now);
    const offline = this.offlineAt !== null && now - this.offlineAt > 2000;
    const hostless = this.needHost !== null && now - this.needHost > 1000;
    if (this.lastSnapshot) this.handlers.status(offline || hostless ? 'reconnecting' : 'online');
  }

  /** Reads everyone's presence and decides who hosts. Cheap when nothing changed (unchanged peers are the same object). */
  #evaluate() {
    if (this.closed) return;
    const now = this.clock.now();
    const uplinks = [];
    for (const p of this.net.peers()) {
      if (p.isMe || p.peer === this.selfId || p.kind === 'agent') continue;
      const known = this.seen.get(p.peer), pr = p.presence;
      if (typeof pr !== 'object' || pr === null || !Number.isFinite(pr.j)) continue;       // not (yet) a game peer
      if (known?.obj === p) { known.at = now; continue; }
      this.seen.set(p.peer, { at: now, obj: p, j: pr.j, vis: pr.vis === true, bye: pr.bye === BACK_SOON ? BACK_SOON : +!!pr.bye });
      this.#readClaim(p.peer, pr.h, now);
      if (typeof p.by === 'string' && p.by && !p.guest) this.#know(p.peer, p.by);
      if (pr.c && !pr.bye) uplinks.push([p.peer, pr.c]);
    }
    for (const [id, p] of this.seen) {
      const gone = now - p.at > ROOM.goneMs;
      if (gone) { this.seen.delete(id); this.claims.delete(id); }
      if (p.bye === BACK_SOON && this.runner?.inRound) this.runner.disconnected(id);
      else if (p.bye) this.runner?.drop(id);          // the claim of a host saying goodbye is still needed
    }
    // During a round the runner itself decides how long to wait for somebody who has vanished: they may well come back.
    if (this.runner && !this.runner.inRound) {
      for (const id of [...this.runner.members]) if (id !== this.selfId && !this.seen.has(id)) this.runner.drop(id);
    }

    const best = this.#bestClaim(now);
    if (this.runner) {
      if (best && this.#isActive(best, now) && this.#outranks(best, { term: this.runner.term, j: this.joinedAt, peer: this.selfId })) {
        this.#stepDown();
      } else {
        this.#admit(uplinks);
        return;
      }
    }
    const active = !!best && this.#isActive(best, now);
    // never fall back to what an older, dead host left behind
    if (best && (active || best.term >= this.lastTerm)) this.#follow(best);
    if (active) this.needHost = null;
    else this.#elect(!!best?.resign && best.term >= this.lastTerm, now);
  }

  #know(id, person) {
    this.people.set(id, person);
    if (this.people.size > 200) this.people.delete(this.people.keys().next().value);
  }

  #readClaim(id, h, now) {
    if (!h || !Number.isInteger(h.term) || h.term < 1 || h.term > MAX_TERM) { this.claims.delete(id); return; }
    const old = this.claims.get(id), resign = h.resign === true;
    let S = null;
    try { S = decodeSnapshot(h.s); } catch { /* garbage */ }
    if (!S || !Number.isFinite(S.t)) { this.claims.delete(id); return; }
    const moved = !old || old.term !== h.term || old.S.t !== S.t || old.S.seq !== S.seq;
    this.maxTerm = Math.max(this.maxTerm, h.term);
    this.claims.set(id, { peer: id, j: this.seen.get(id).j, term: h.term, resign, S, changedAt: moved ? now : old.changedAt });
  }

  /** The higher term wins. Two games with the same term: the host who came first, so that a newcomer never replaces a running game. */
  #outranks(a, b) { return a.term !== b.term ? a.term > b.term : a.j !== b.j ? a.j < b.j : a.peer < b.peer; }

  /** Active beats dead or resigned, then #outranks decides: the same choice on every page. */
  #bestClaim(now) {
    let best = null, bestActive = false;
    for (const c of this.claims.values()) {
      const active = this.#isActive(c, now);
      const better = !best || (active !== bestActive ? active : this.#outranks(c, best));
      if (better) { best = c; bestActive = active; }
    }
    return best;
  }

  /** Still in the room, still producing snapshots, and willing to go on. */
  #isActive(claim, now) {
    const { t, phaseStart } = claim.S, building = t - phaseStart < 3000;
    return !claim.resign && now - claim.changedAt < ROOM.staleMs + (building ? ROOM.buildMs : 0)
      && now - (this.seen.get(claim.peer)?.at ?? -Infinity) < ROOM.hostLeftMs;
  }

  #follow(claim) {
    if (claim.S === this.lastSnapshot) return;
    this.lastSnapshot = claim.S;
    this.#endLookout();
    this.lastTerm = claim.term;
    this.handlers.snapshot(claim.S, `${claim.peer}/${claim.term}`);
  }

  // ---- hosting ---------------------------------------------------------------------------

  /** My place in the queue of peers who could host. Everyone computes the same order. */
  #rank() {
    const me = { id: this.selfId, vis: this.vis, j: this.joinedAt };
    const ahead = (a, b) => (a.vis !== b.vis ? a.vis : a.j !== b.j ? a.j < b.j : a.id < b.id);
    let rank = 0;
    for (const [id, p] of this.seen) if (!p.bye && !this.claims.has(id) && ahead({ id, vis: p.vis, j: p.j }, me)) rank++;
    return rank;
  }

  /** Nobody is hosting. Take over once it is my turn. */
  #elect(resigned, now) {
    this.needHost ??= now;
    if (!this.net.connected() || now < this.electFrom) return;
    // Resigned: the state is frozen and waiting, go at once. Vanished or silent: allow for a glitch. None ever: listen first.
    const [since, wait] = !this.lastSnapshot ? [this.startedAt, this.foundMs] : [this.needHost, resigned ? 0 : ROOM.hostLeftMs];
    if (now - since < wait + this.#rank() * ROOM.rankMs) return;
    if (!this.lastSnapshot && this.lookout?.net && isForeign(this.lookout.net.peers(), this.code)) { this.#fail(versionError()); this.net.leave(); }
    else this.#becomeHost();
  }

  #becomeHost() {
    this.#endLookout();
    this.needHost = null;
    this.maxTerm = Math.min(this.maxTerm + 1, MAX_TERM);
    const peers = new Set([this.selfId]), away = [];
    for (const [id, p] of this.seen) {
      if (p.bye === BACK_SOON && ACTIVE.has(this.lastSnapshot?.phase)) away.push(id);
      else if (p.bye) continue;
      peers.add(id);
    }
    const term = this.maxTerm;
    let runner;
    const start = restore => new HostRunner({
      clock: this.clock, term, restore, peers, seed: this.seed, awayMs: ROOM.awayMs, SimClass: this.SimClass,
      onSnapshot: (encoded, S) => this.#onHosted(runner, encoded, S),
    });
    // a snapshot that decodes but cannot be continued must not leave the room without a game
    try { runner = start(this.lastSnapshot); } catch (err) { console.warn('[room] could not restore, new game:', err); runner = start(null); }
    this.runner = runner;
    this.isHost = true;
    this.resignedAt = null;
    this.nextResignAt = 0;
    for (const id of runner.members) if (!peers.has(id)) runner.drop(id);
    for (const id of away) runner.disconnected(id);
    this.#admit([...this.seen].filter(([, p]) => !p.bye && p.obj.presence.c).sort(([, a], [, b]) => a.j - b.j)
      .map(([id, p]) => [id, p.obj.presence.c]));
    runner.publish();
  }

  /** Adds newcomers and feeds client states into the Sim. */
  #admit(uplinks) {
    if (this.cs && !this.runner.has(this.selfId)) this.runner.admit(this.selfId, this.cs);
    for (const [id, c] of uplinks) {
      const person = this.people.get(id);                     // a reloaded page is a new peer, but the same person
      if (person) this.runner.reclaim(id, former => this.people.get(former) === person && !this.#present(former));
      this.runner.admit(id, c);
    }
  }

  #present(id) {
    const p = this.seen.get(id);
    return id === this.selfId || (!!p && !p.bye && this.clock.now() - p.at < 500);
  }

  #onHosted(runner, encoded, S) {
    if (runner !== this.runner || this.closed) return;
    // the host plays from the same decoded snapshots as everybody else, just without the trip
    const mine = decodeSnapshot(encoded);
    if (!mine) throw new Error('the snapshot does not survive its own encoding: ' + JSON.stringify(encoded).slice(0, 300));
    this.lastSnapshot = mine;
    this.lastTerm = runner.term;
    this.dirty = true;
    this.#flush();
    this.handlers.snapshot(mine, `${this.selfId}/${runner.term}`);
  }

  #stepDown() {
    this.runner.stop();
    this.runner = null;
    this.isHost = false;
    this.resignedAt = null;
    this.lastTerm = 0;
    this.lastSnapshot = null;       // the other host's game is the real one, even if its clock is behind mine
    this.dirty = true;
    this.#stopAdvert();
  }

  /** A hidden host tab may be throttled at any time: freeze the game and pass it to a visible peer. */
  #handOver(now) {
    if (!this.runner) { this.hiddenAt = null; return; }
    if (this.resignedAt !== null) {
      if (this.vis || now - this.resignedAt > ROOM.resignMs) {       // nobody took it, or the player is back
        this.resignedAt = null;
        if (!this.vis) this.nextResignAt = now + ROOM.resignRetryMs;
        this.runner.setPaused(false);
        this.dirty = true;
      }
      return;
    }
    if (this.vis) { this.hiddenAt = null; return; }
    this.hiddenAt ??= now;
    if (now - this.hiddenAt < ROOM.handOverMs || now < this.nextResignAt) return;
    if (![...this.seen.values()].some(p => p.vis && !p.bye)) return;
    this.#resign(now);
  }

  #resign(now) {
    this.runner.publish();
    this.runner.setPaused(true);
    this.resignedAt = now;
    this.dirty = true;
    this.#stopAdvert();
  }

  // ---- lobby advert ----------------------------------------------------------------------

  #advertise(now) {
    const S = this.runner.snapshot;
    if (!S) return;
    if (!this.advert) {
      const lobby = useLobby(this.ns, this.clock);
      const fresh = this.advert = { lobby, net: null, failed: false, key: '', at: now - ROOM.advertMs };
      lobby.joined.then(net => { fresh.net = net; }, () => { fresh.failed = true; fresh.at = now; });
    }
    const { advert } = this;
    if (advert.failed && now - advert.at > 5000) this.#stopAdvert();       // and join again on the next tick
    if (!advert.net || now - advert.at < ROOM.advertMs) return;
    const host = S.players.find(p => p.id === this.selfId)?.name ?? '';
    const game = { code: this.code, n: this.runner.humans, max: MAX_PLAYERS, phase: S.phase, host };
    const key = JSON.stringify(game);
    if (key === advert.key) return;
    advert.key = key;
    advert.at = now;
    advert.net.presence({ [ADVERT]: game }).catch(() => { advert.key = ''; });
  }

  #stopAdvert() {
    if (!this.advert) return;
    const { net, lobby } = this.advert;
    this.advert = null;
    net?.presence({ [ADVERT]: null }).catch(() => {});
    lobby.release();
  }

  // ---- end -------------------------------------------------------------------------------

  #fatal(err) { this.#fail(netError(err?.code ?? 'closed', 'The connection to the room was closed.')); }

  #fail(err) {
    if (this.closed) return;
    this.#shutDown();
    this.handlers.error(err);
  }

  #endLookout() { this.lookout?.lobby.release(); this.lookout = null; }

  #shutDown() {
    this.closed = true;
    this.unsub?.forEach(stop => stop());
    this.runner?.stop();
    this.runner = null;
    this.isHost = false;
    this.#endLookout();
    this.#stopAdvert();
  }

  /** The page is closing or reloading. */
  unload() { this.leave(BACK_SOON); }

  /** Says goodbye (a host leaves its final state for the next one), then leaves the room. */
  async leave(bye = 1) {
    if (this.closed) return;
    let h = null;
    if (this.runner) {
      if (this.resignedAt === null) this.#resign(this.clock.now());
      const wrap = s => ({ j: this.joinedAt, vis: false, bye, h: { term: this.runner.term, s, resign: true } });
      const s = this.runner.encoded && fitSnapshot(this.runner.encoded, this.runner.snapshot, wrap);
      if (s) ({ h } = wrap(s));
    }
    this.#shutDown();
    // hold the door until the goodbye is on its way; presence vanishes with leave()
    const sent = this.net.presence({ c: null, h, vis: false, bye }).catch(() => {});
    await Promise.race([sent, new Promise(done => this.clock.after(300, done))]);
    await new Promise(done => this.clock.after(150, done));
    this.net.leave();
  }
}
