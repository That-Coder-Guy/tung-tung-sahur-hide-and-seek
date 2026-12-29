// Wire format. Everything that arrives here is untrusted: decoders validate every field and return null when
// anything is off. Snapshots are arrays of small integers: players are referenced by index, positions are in
// centimetres, angles in 1/100 rad, and times are relative to the snapshot's own clock.
import { MAX_PLAYERS, PHASE, PLAYER_COLORS, SEEKER_MODES, SETTING_LIMITS, DEFAULT_SETTINGS, NOISE, BOARD, clamp } from './constants.js';
import { ITEM, ARMS, WOOD, SEARCH, THINGS, THING, JOB, DRAG, DIRS, woodFor } from './arms.js';
import { MAX_LOG } from './fracture.js';

export const SNAPSHOT_MAX_BYTES = 3000, CLIENT_MAX_BYTES = 700;
export const MAX_EVENTS = 16;                 // events per snapshot
export const MAX_ACTIONS = 8;                 // actions per uplink (oldest first; the rest follow once these are acked)
const MAX_DOORS = 48, MAX_OPENINGS = 96, NAME_LEN = 16, ID_LEN = 64;

const PHASES = Object.values(PHASE);
const ROLES = ['none', 'hider', 'seeker'];
const STATUS = ['alive', 'caught', 'spectating'];
const WINNERS = ['seeker', 'hiders'];
const REASONS = ['all_caught', 'time', 'seeker_left', 'no_hiders', 'timber'];
export const NOISES = ['step', 'land', 'cough', 'taunt', 'decoy', 'rustle', 'ping', 'hammer', 'crash', 'loot', 'shot', 'boom', 'snap', 'yell'];

// ---- sanitising -------------------------------------------------------------------------

/** Trim to 16 UTF-16 units, no control, bidi or zero-width characters, no broken surrogate pairs, single spaces. */
export function cleanName(name) {
  if (typeof name !== 'string') return 'Player';
  const s = name.slice(0, 200)
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\uffff]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, NAME_LEN)
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').trim();
  return s || 'Player';
}

export const cleanColor = c => (Number.isInteger(c) && c >= 0 ? c % PLAYER_COLORS.length : 0);

/** Merge an untrusted partial settings object over `base`, clamped; unknown keys and wrong types are ignored. */
export function cleanSettings(partial, base = DEFAULT_SETTINGS) {
  const out = { ...base };
  if (!partial || typeof partial !== 'object') return out;
  for (const [key, [lo, hi]] of Object.entries(SETTING_LIMITS)) {
    if (Number.isFinite(partial[key])) out[key] = clamp(Math.round(partial[key]), lo, hi);
  }
  if (SEEKER_MODES.includes(partial.seekerMode)) out.seekerMode = partial.seekerMode;
  return out;
}

// ---- helpers ----------------------------------------------------------------------------

class Malformed extends Error {}
const fail = () => { throw new Malformed('malformed'); };
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v + 0 : fail());      // + 0 turns -0 into 0
const num = (v, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? v : fail());   // NaN fails both comparisons
const arr = (v, lo, hi) => (Array.isArray(v) && v.length >= lo && v.length <= hi ? v : fail());
const pick = (list, i) => list[int(i, 0, list.length - 1)];
const attempt = fn => { try { return fn(); } catch (e) { if (e instanceof Malformed) return null; throw e; } };

const MAX_T = 1e12, MAX_AGE = 1e7, MAX_COORD = 5000, SWING_MEMORY = 10000, SHOT_MEMORY = 1000;
const WOOD_TIMES = ['guardUntil', 'calmUntil', 'joltUntil', 'holdUntil', 'blindUntil', 'dragUntil'];
const MAX_THINGS = THINGS.set + THINGS.lying, TURN = 2 * Math.PI, turns = (yaw, n) => ((Math.round(yaw / TURN * n) % n) + n) % n;
const cm = v => Math.round(v * 100);
const angle = a => Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * 100);
const bits = (...flags) => flags.reduce((n, f, i) => n | (f ? 1 << i : 0), 0);
const until = (at, t) => Math.max(0, Math.round(at - t));      // "ready at" timers: 0 once they have passed
const fromNow = (v, t) => (int(v, 0, MAX_AGE) ? t + v : 0);
const age = (at, t) => (at > 0 ? Math.max(0, Math.round(t - at)) + 1 : 0);   // past moments: 0 = never
const moment = at => (at > 0 ? at : fail());                    // sim time starts above 0
const fromAge = (v, t) => (int(v, 0, MAX_AGE) ? moment(t - (v - 1)) : 0);

// ---- bits: everything but names and ids travels as one string, six bits per character ------------------------------
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', VALUE = new Int8Array(128).fill(-1);
[...DIGITS].forEach((c, i) => { VALUE[c.charCodeAt(0)] = i; });
class Writer {
  text = ''; acc = 0; n = 0;
  /** An integer in `bits` bits; out of range is clamped, never wrapped into a neighbour. */
  put(v, bits) {
    v = clamp(Math.round(v) || 0, 0, 2 ** bits - 1);
    while (bits > 0) {
      const take = Math.min(6 - this.n, bits), part = Math.floor(v / 2 ** (bits - take)) % 2 ** take;
      this.acc = this.acc * 2 ** take + part; this.n += take; bits -= take;
      if (this.n === 6) { this.text += DIGITS[this.acc]; this.acc = this.n = 0; }
    }
  }
  /** Any whole number >= 0: five bits at a time. */
  big(v) { v = Math.max(0, Math.round(v) || 0); for (; v > 31; v = Math.floor(v / 32)) this.put(32 + v % 32, 6); this.put(v, 6); }
  signed(v) { v = Math.round(v); this.big(v < 0 ? -2 * v - 1 : 2 * v); }
  /** One bit if it is 0. */
  maybe(v) { this.put(v > 0 ? 1 : 0, 1); if (v > 0) this.big(v - 1); }
  end() { if (this.n) this.put(0, 6 - this.n); return this.text; }
}
class Reader {
  constructor(text) { if (typeof text !== 'string') fail(); this.text = text; this.at = 0; this.acc = 0; this.n = 0; }
  get(bits) {
    let v = 0;
    while (bits > 0) {
      if (!this.n) { this.acc = VALUE[this.text.charCodeAt(this.at++)] ?? -1; if (this.acc < 0) fail(); this.n = 6; }
      const take = Math.min(this.n, bits); this.n -= take; bits -= take;
      v = v * 2 ** take + (this.acc >> this.n & 2 ** take - 1);
    }
    return v;
  }
  big(max = MAX_T) { let v = 0; for (let k = 1; ; k *= 32) { const d = this.get(6); v += d % 32 * k; if (v > max) fail(); if (d < 32) return v; } }
  signed(max = MAX_T) { const v = this.big(2 * max); return v % 2 ? -(v + 1) / 2 : v / 2; }
  maybe(max) { return this.get(1) ? this.big(max) + 1 : 0; }
  below(n, bits) { const v = this.get(bits); return v < n ? v : fail(); }
  end() { if (this.at < this.text.length) fail(); }
}
const XZ = 12, Y = 11;                        // centimetres: 40.95 m and 20.47 m (0.5 m of it below ground)
const putPos = (w, p) => { w.put(p.x * 100, XZ); w.put(p.y * 100 + 50, Y); w.put(p.z * 100, XZ); };
const getPos = r => ({ x: r.get(XZ) / 100, y: (r.get(Y) - 50) / 100, z: r.get(XZ) / 100 });

// ---- events -----------------------------------------------------------------------------

const EVENT_FIELDS = {
  swing: ['by'], hit: ['by', 'target', 'pos'], whiff: ['by'], search: ['by', 'spot', 'found'],
  door: ['door', 'open', 'by', 'pos'], enter: ['by', 'spot'], leave: ['by', 'spot'], noise: ['pos', 'r', 'kind', 'by'],
  call: ['by', 'pos'], reveal: ['target', 'pos'], answer: ['by'], taunt: ['by', 'points'],
  loot: ['by', 'box', 'item'], set: ['by', 'thing'], snap: ['thing', 'how', 'pos'], boom: ['by', 'how', 'pos'], clang: ['by'], timber: ['by', 'left'],
  slam: ['by', 'pos'], impact: ['by', 'pos'], break: ['piece', 'by'], crack: ['piece', 'by'], knock: ['target'], dodge: ['by'],
  boardUp: ['op', 'by'], boardHit: ['op', 'by', 'left'], boardOff: ['op', 'by'],
  phase: ['phase'], join: ['by'], left: ['name'],
};
const EVENT_TYPES = Object.keys(EVENT_FIELDS);
const who = { put: (w, v, c) => w.put(c.ids.indexOf(v) + 1, 4), get: (r, c) => c.ids[r.get(4) - 1] ?? '' };
const upTo = bits => ({ put: (w, v) => w.put(v, bits), get: r => r.get(bits) });
const flag = { put: (w, v) => w.put(v ? 1 : 0, 1), get: r => r.get(1) === 1 };
const oneOf = (list, bits) => ({ put: (w, v) => w.put(list.indexOf(v), bits), get: r => list[r.below(list.length, bits)] });
const FIELD = {
  by: who, target: who, r: upTo(6), spot: upTo(7), door: upTo(6), piece: upTo(11), points: upTo(6), box: upTo(7), item: upTo(4), thing: upTo(8), how: upTo(2), op: upTo(7), left: upTo(2), found: flag, open: flag,
  kind: oneOf(NOISES, 4), phase: oneOf(PHASES, 2), name: { put: (w, v, c) => w.put(c.names.push(cleanName(v)) - 1, 4), get: (r, c) => cleanName(c.names[r.get(4)]) },
};
const MAX_LEFT = 4;                           // `left` is the only event with a long text: a mass exodus must not blow the size limit
function packable(events) {
  let extra = events.reduce((n, e) => n + (e.type === 'left'), -MAX_LEFT);
  return events.filter(e => !(extra > 0 && e.type === 'left' && extra--)).slice(-MAX_EVENTS);
}

// ---- snapshot ---------------------------------------------------------------------------
export const VERSION = 7;                     // part of the room name and of /api/info: other versions never meet
const G = Object.entries(SETTING_LIMITS);

/** { v, i: [id, name, ...], n: [names in `left` events], b: everything else }. The order of the fields below IS the format. */
export function encodeSnapshot(S) {
  const w = new Writer(), t = Math.round(S.t), ctx = { ids: S.players.map(p => p.id), names: [] }, idx = id => ctx.ids.indexOf(id) + 1;
  const events = packable(S.events), lastId = events.at(-1)?.id ?? S.eid ?? 0, list = ids => { let m = 0; for (const id of ids ?? []) { const i = idx(id); if (i) m |= 1 << i - 1; } w.put(m, 10); };
  w.big(S.term); w.big(S.seq); w.big(t);
  w.put(PHASES.indexOf(S.phase), 2); w.maybe(age(S.phaseStart, t)); w.put(S.phaseEnd ? 1 : 0, 1); if (S.phaseEnd) w.signed(S.phaseEnd - t);
  w.big(S.round); w.big(S.rounds); w.put(S.seed, 32); w.put(idx(S.seekerId), 4); w.put(idx(S.leaderId), 4); w.big(S.eid ?? lastId);
  for (const [key, [lo, hi]] of G) w.put(S.settings[key] - lo, Math.ceil(Math.log2(hi - lo + 1)));
  w.put(SEEKER_MODES.indexOf(S.settings.seekerMode), 1);
  w.put(S.doors.length, 6); for (const o of S.doors) w.put(o ? 1 : 0, 1);
  w.put(S.boards.length, 7); for (const n of S.boards) w.put(n, 2);
  w.put(S.log.length, 9); for (const n of S.log) { w.put(n % 2 ** 18, 18); w.maybe(Math.floor(n / 2 ** 18)); }
  w.put(S.slam ? 1 : 0, 1); if (S.slam) { w.big(age(S.slam.at, t)); putPos(w, S.slam); w.put(idx(S.slam.by), 4); }
  for (const p of S.players) {
    w.put(p.color, 4); w.put(bits(p.bot, p.crouch, p.sprint, p.air, p.moving), 5); w.put(ROLES.indexOf(p.role), 2); w.put(STATUS.indexOf(p.status), 2);
    putPos(w, p); w.put(angle(p.yaw) + 315, 10); w.put(angle(p.pitch) + 158, 9);
    w.big(p.ep); w.big(p.ack); w.put(p.spot + 1, 7); w.put(p.breath * 100, 7); w.put(p.planks, 2);
    w.put(p.job, 2); if (p.job) { w.put(p.jobId, 7); w.maybe(age(p.jobAt, t)); }
    for (const [item, n] of p.bag) { w.put(item, 4); if (item) w.put(n, 4); }
    w.maybe(until(p.useReadyAt, t)); const shot = p.shotAt > 0 && t - p.shotAt < SHOT_MEMORY; w.maybe(shot ? age(p.shotAt, t) : 0); if (shot) w.put(p.shotItem, 3);
    w.put(p.found ? 1 : 0, 1); const stun = until(p.stunUntil, t); w.maybe(stun); if (stun) { w.put(p.stunDir, 6); w.put(p.stunKind, 3); }
    w.put(Math.floor(p.ult * 100 + 1e-6), 7);                                   // rounds down: 1 means ready
    for (const at of [t - p.swingAt < SWING_MEMORY ? p.swingAt : 0, p.caughtAt, p.slamAt]) w.maybe(age(at, t));
    for (const at of [p.swingReadyAt, p.callReadyAt, p.tauntReadyAt, p.revealUntil, p.noSpotUntil]) w.maybe(until(at, t));
    w.big(p.score); w.big(p.roundScore); w.big(p.seeks); w.big(p.catches);
  }
  const c = S.call;
  w.put(c ? 1 : 0, 1); if (c) { w.big(age(c.at, t)); w.put(idx(c.by), 4); putPos(w, c); list(c.answered); list(c.failed); list(c.targets); w.put(c.done ? 1 : 0, 1); }
  w.put(S.things.length, 5);
  for (const d of S.things) {                                                   // to 5 cm: 51.15 m and 12.55 m
    const flies = d.mode === THING.FLYING;
    w.put(d.id, 8); w.put(d.item, 4); w.put(d.mode, 2); w.put(d.x * 20, 10); w.put(d.y * 20 + 4, 8); w.put(d.z * 20, 10); w.put(idx(d.by), 4); w.put(d.n, 4);
    w.put(turns(d.yaw, flies ? 1024 : DIRS), flies ? 10 : 6); if (flies) w.put(angle(d.pitch) + 158, 9);
    w.put(d.at ? 1 : 0, 1); if (d.at) w.signed(d.at - t);
  }
  w.put(S.opened.length, 7); for (const o of S.opened) w.put(o ? 1 : 0, 1);
  for (const n of S.drawn) w.put(n, 2);
  const W = S.wood; w.put(W.kids, 4); w.put(W.hp, 8); w.put(W.falls, 2); w.put(W.foot ? 1 : 0, 1); w.put(W.drag, 2); w.put(W.jolt.n, 4); w.put(W.jolt.kind, 2); w.put(W.jolt.dir, 6);
  for (const key of WOOD_TIMES) w.maybe(until(W[key], t));
  w.big(lastId); w.put(events.length, 5);
  for (const e of events) { w.big(lastId - e.id); w.big(age(e.t, t)); w.put(EVENT_TYPES.indexOf(e.type), 5); for (const f of EVENT_FIELDS[e.type]) if (f === 'pos') putPos(w, e); else FIELD[f].put(w, e[f], ctx); }
  const r = S.results;
  w.put(r ? 1 : 0, 1); if (r) { w.put(WINNERS.indexOf(r.winner), 1); w.put(REASONS.indexOf(r.reason), 3); w.put(r.final ? 1 : 0, 1); }
  return { v: VERSION, i: S.players.flatMap(p => [p.id, p.name]), n: ctx.names, b: w.end() };
}

/** @returns the Snapshot described in SPEC.md (plus `eid` and `call.targets`), or null if anything is malformed. */
export function decodeSnapshot(o) {
  return attempt(() => {
    if (!o || typeof o !== 'object' || o.v !== VERSION) fail();
    const i = arr(o.i, 0, 2 * MAX_PLAYERS), names = arr(o.n, 0, MAX_EVENTS), r = new Reader(o.b), ids = i.filter((_, k) => k % 2 === 0);
    if (i.length % 2 || i.some(s => typeof s !== 'string') || names.some(s => typeof s !== 'string') || ids.some(s => !s || s.length > ID_LEN) || new Set(ids).size !== ids.length) fail();
    const ctx = { ids, names }, one = () => { const k = r.below(ids.length + 1, 4); return k ? ids[k - 1] : null; }, list = () => { const m = r.get(10); if (m >> ids.length) fail(); return ids.filter((_, k) => m >> k & 1); };
    const S = { v: VERSION, term: r.big(1e9), seq: r.big(2e9), t: r.big() }, { t } = S, past = max => { const a = r.maybe(max); return a ? moment(t - (a - 1)) : 0; }, since = () => moment(t - int(r.big(MAX_AGE), 1, MAX_AGE) + 1), ahead = () => { const a = r.maybe(MAX_AGE); return a ? t + a : 0; };
    S.phase = PHASES[r.get(2)]; S.phaseStart = past(MAX_T); S.phaseEnd = r.get(1) ? moment(t + r.signed(MAX_AGE)) : 0;
    S.round = r.big(1e4); S.rounds = r.big(1e4); S.seed = r.get(32); S.seekerId = one(); S.leaderId = one(); S.eid = r.big(2e9);
    S.settings = {}; for (const [key, [lo, hi]] of G) S.settings[key] = int(r.get(Math.ceil(Math.log2(hi - lo + 1))) + lo, lo, hi);
    S.settings.seekerMode = SEEKER_MODES[r.get(1)];
    S.doors = Array.from({ length: r.below(MAX_DOORS + 1, 6) }, () => r.get(1) === 1);
    S.boards = Uint8Array.from({ length: r.below(MAX_OPENINGS + 1, 7) }, () => r.below(BOARD.hp + 1, 2));
    S.log = Array.from({ length: r.below(MAX_LOG + 1, 9) }, () => { const n = r.get(18); return n + 2 ** 18 * r.maybe(63); });
    S.slam = r.get(1) ? { at: since(), ...getPos(r), by: one() ?? '' } : null;
    S.players = ids.map((id, k) => {
      const p = { id, name: cleanName(i[2 * k + 1]), color: r.below(PLAYER_COLORS.length, 4) }, f = r.get(5);
      Object.assign(p, { bot: !!(f & 1), crouch: !!(f & 2), sprint: !!(f & 4), air: !!(f & 8), moving: !!(f & 16), role: ROLES[r.below(3, 2)], status: STATUS[r.below(3, 2)] }, getPos(r));
      p.yaw = (r.below(631, 10) - 315) / 100; p.pitch = (r.below(317, 9) - 158) / 100;
      p.ep = r.big(1e9); p.ack = r.big(1e9); p.spot = r.get(7) - 1; p.breath = r.below(101, 7) / 100; p.planks = r.get(2);
      p.job = r.below(3, 2); p.jobId = p.job ? r.get(7) : 0; p.jobAt = p.job ? past(MAX_AGE) || fail() : 0;
      p.bag = [0, 1].map(() => { const item = r.below(ITEM.JUNK, 4); return [item, item ? int(r.get(4), 1, ARMS[item].max) : 0]; });
      p.useReadyAt = ahead(); p.shotAt = past(SHOT_MEMORY); p.shotItem = p.shotAt ? int(r.get(3), ITEM.GLOCK, ITEM.BAZOOKA) : 0;
      p.found = r.get(1) === 1; p.stunUntil = ahead(); p.stunDir = p.stunUntil ? r.get(6) : 0; p.stunKind = p.stunUntil ? r.below(5, 3) : 0;
      p.ult = r.below(101, 7) / 100;
      for (const key of ['swingAt', 'caughtAt', 'slamAt']) p[key] = past(key === 'swingAt' ? SWING_MEMORY - 1 : MAX_AGE);
      for (const key of ['swingReadyAt', 'callReadyAt', 'tauntReadyAt', 'revealUntil', 'noSpotUntil']) p[key] = ahead();
      p.score = r.big(1e7); p.roundScore = r.big(1e7); p.seeks = r.big(1e4); p.catches = r.big(1e4);
      return p;
    });
    S.call = r.get(1) ? { at: since(), by: one() ?? '', ...getPos(r), answered: list(), failed: list(), targets: list(), done: r.get(1) === 1 } : null;
    S.things = Array.from({ length: r.below(MAX_THINGS + 1, 5) }, () => {
      const d = { id: int(r.get(8), 1, 255), item: int(r.get(4), ITEM.GLOCK, ITEM.CLOCK), mode: r.below(3, 2), x: r.get(10) / 20, y: (r.get(8) - 4) / 20, z: r.get(10) / 20, by: one() ?? '', n: int(r.get(4), 1, 15) }, flies = d.mode === THING.FLYING;
      d.yaw = r.get(flies ? 10 : 6) / (flies ? 1024 : DIRS) * TURN; d.pitch = flies ? (r.below(317, 9) - 158) / 100 : 0; d.at = r.get(1) ? moment(t + r.signed(MAX_AGE)) : 0;
      if ((flies && d.item !== ITEM.BAZOOKA) || (d.mode && !d.at) || (d.mode === THING.SET && d.item < ITEM.FLASH)) fail();
      return d;
    });
    S.opened = Array.from({ length: r.below(SEARCH.maxBoxes + 1, 7) }, () => r.get(1) === 1);
    S.drawn = [r.get(2), r.get(2)];
    S.wood = { kids: r.below(MAX_PLAYERS, 4), hp: r.get(8), falls: r.below(WOOD.falls + 1, 2), foot: r.get(1) === 1, drag: r.get(2), jolt: { n: r.get(4), kind: r.below(3, 2), dir: r.get(6) } };
    for (const key of WOOD_TIMES) S.wood[key] = ahead();
    const lastId = r.big(2e9);
    S.events = Array.from({ length: r.below(MAX_EVENTS + 1, 5) }, () => {
      const e = { id: int(lastId - r.big(1e6), 1, 2e9), t: since(), type: EVENT_TYPES[r.below(EVENT_TYPES.length, 5)] };
      for (const f of EVENT_FIELDS[e.type]) if (f === 'pos') Object.assign(e, getPos(r)); else e[f] = FIELD[f].get(r, ctx);
      if (e.type === 'door') e.r = NOISE.doorRadius;
      return e;
    });
    if (S.events.some((e, k) => k && e.id <= S.events[k - 1].id)) fail();
    S.results = r.get(1) ? { winner: WINNERS[r.get(1)], reason: REASONS[r.below(REASONS.length, 3)], final: r.get(1) === 1 } : null;
    r.end();
    // An incoherent state must never become the start of a restored game.
    const hidden = S.players.filter(p => p.spot >= 0).map(p => p.spot);
    if ((S.phase !== PHASE.LOBBY && !S.phaseEnd) || (S.phase === PHASE.RESULTS) !== !!S.results) fail();
    if (new Set(hidden).size !== hidden.length || S.players.filter(p => p.role === 'seeker').length > 1) fail();
    if (S.players.some(p => p.job === JOB.BOARD && p.jobId >= S.boards.length) || new Set(S.things.map(d => d.id)).size !== S.things.length || S.wood.hp > woodFor(S.wood.kids)) fail();
    return S;
  });
}

// ---- client state -----------------------------------------------------------------------

const integer = v => (Number.isInteger(v) && v >= 0 && v <= 1000 ? v : undefined);
const turn = v => (Number.isFinite(v) && Math.abs(v) < 1e4 ? Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000) / 1000 : undefined);
const tilt = v => (Number.isFinite(v) && Math.abs(v) < 2 ? Math.round(v * 100) / 100 : undefined), when = v => (Number.isFinite(v) && Math.abs(v) <= MAX_T ? Math.round(v) : undefined);
// argument parsers per action; a parser returning undefined makes the whole action invalid
const ACTION_ARGS = {
  start: [], skip: [], lobby: [], leave: [], call: [], slam: [], answer: [], taunt: [], swap: [], stop: [],
  settings: [v => (v && typeof v === 'object' && !Array.isArray(v) ? cleanSettings(v, {}) : undefined)],
  door: [integer], enter: [integer], board: [integer], search: [integer], take: [integer],
  swing: [turn, tilt, when],
  use: [v => (Number.isInteger(v) && v >= ITEM.GLOCK && v <= ITEM.CLOCK ? v : undefined), turn, v => (tilt(v) === undefined ? undefined : Math.round(v * 1000) / 1000), when],
};
/** A valid `[seq, type, ...args]`. Unusable actions become `[seq, 'none']`, so they still get acked and leave the queue. */
function cleanAction(a) {
  if (!Array.isArray(a) || a.length > 6 || !Number.isInteger(a[0]) || a[0] < 1 || a[0] > 1e9) return null;
  const parsers = typeof a[1] === 'string' && Object.hasOwn(ACTION_ARGS, a[1]) ? ACTION_ARGS[a[1]] : null;
  const args = parsers?.map((parse, i) => parse(a[2 + i]));
  return !args || args.includes(undefined) ? [a[0], 'none'] : [a[0], a[1], ...args];
}

export function encodeClient(cs) {
  const actions = [];
  let room = CLIENT_MAX_BYTES - 160;         // 160 covers the longest possible fixed part
  for (const raw of cs.actions ?? []) {
    const a = cleanAction(raw);
    if (!a) continue;
    room -= JSON.stringify(a).length + 1;
    if (room < 0 || actions.length === MAX_ACTIONS) break;
    actions.push(a);
  }
  return [cleanName(cs.name), cleanColor(cs.color), cs.ep, cm(cs.x), cm(cs.y), cm(cs.z), angle(cs.yaw), angle(cs.pitch),
    bits(cs.crouch, cs.sprint, cs.air, cs.moving), Math.max(0, Math.round(cs.t || 0)), actions];
}

/** @returns `{ name, color, ep, x, y, z, yaw, pitch, crouch, sprint, air, moving, t, actions }`, or null. */
export function decodeClient(o) {
  return attempt(() => {
    const a = arr(o, 11, 11), f = int(a[8], 0, 15);
    if (typeof a[0] !== 'string') fail();
    return {
      name: cleanName(a[0]), color: int(a[1], 0, PLAYER_COLORS.length - 1), ep: int(a[2], 0, 1e9),
      x: int(a[3], 0, MAX_COORD) / 100, y: int(a[4], -50, 1200) / 100, z: int(a[5], 0, MAX_COORD) / 100,
      yaw: num(a[6], -315, 315) / 100, pitch: num(a[7], -315, 315) / 100,
      crouch: !!(f & 1), sprint: !!(f & 2), air: !!(f & 4), moving: !!(f & 8),
      t: int(a[9], 0, MAX_T), actions: arr(a[10], 0, 64).slice(0, MAX_ACTIONS).map(cleanAction).filter(Boolean),
    };
  });
}
