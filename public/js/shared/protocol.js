// Wire format. Everything that arrives here is untrusted: decoders validate every field and return null when
// anything is off. Snapshots are arrays of small integers: players are referenced by index, positions are in
// centimetres, angles in 1/100 rad, and times are relative to the snapshot's own clock.
import { MAX_PLAYERS, PHASE, PLAYER_COLORS, SEEKER_MODES, SETTING_LIMITS, DEFAULT_SETTINGS, NOISE, DECOY, BOARD, clamp } from './constants.js';
import { encodeDamage, decodeDamage } from './breakables.js';

export const SNAPSHOT_MAX_BYTES = 3000, CLIENT_MAX_BYTES = 700;
export const MAX_EVENTS = 16;                 // events per snapshot
export const MAX_ACTIONS = 8;                 // actions per uplink (oldest first; the rest follow once these are acked)
const MAX_DOORS = 48, MAX_OPENINGS = 62, MAX_PIECES = 2000, NAME_LEN = 16, ID_LEN = 64;

const PHASES = Object.values(PHASE);
const ROLES = ['none', 'hider', 'seeker'];
const STATUS = ['alive', 'caught', 'spectating'];
const WINNERS = ['seeker', 'hiders'];
const REASONS = ['all_caught', 'time', 'seeker_left', 'no_hiders'];
const NOISES = ['step', 'land', 'cough', 'taunt', 'decoy', 'rustle', 'ping', 'hammer'];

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

const MAX_T = 1e12, MAX_AGE = 1e7, MAX_COORD = 5000, SWING_MEMORY = 10000;
const cm = v => Math.round(v * 100);
const angle = a => Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * 100);
const bits = (...flags) => flags.reduce((n, f, i) => n | (f ? 1 << i : 0), 0);
const until = (at, t) => Math.max(0, Math.round(at - t));      // "ready at" timers: 0 once they have passed
const fromNow = (v, t) => (int(v, 0, MAX_AGE) ? t + v : 0);
const age = (at, t) => (at > 0 ? Math.max(0, Math.round(t - at)) + 1 : 0);   // past moments: 0 = never
const moment = at => (at > 0 ? at : fail());                    // sim time starts above 0
const fromAge = (v, t) => (int(v, 0, MAX_AGE) ? moment(t - (v - 1)) : 0);

// ---- events -----------------------------------------------------------------------------

const EVENT_FIELDS = {
  swing: ['by'], hit: ['by', 'target', 'x', 'z'], whiff: ['by'], search: ['by', 'spot', 'found'],
  door: ['door', 'open', 'by', 'x', 'z'], enter: ['by', 'spot'], leave: ['by', 'spot'], noise: ['x', 'z', 'r', 'kind', 'by'],
  call: ['by', 'x', 'z'], reveal: ['target', 'x', 'z'], answer: ['by'], taunt: ['by', 'points'], decoy: ['by', 'x', 'z'],
  slam: ['by', 'x', 'z'], impact: ['by', 'x', 'z'], break: ['piece', 'by'], crack: ['piece', 'by'], knock: ['target'], dodge: ['by'],
  boardUp: ['op', 'by'], boardHit: ['op', 'by', 'left'], boardOff: ['op', 'by'],
  phase: ['phase'], join: ['by'], left: ['name'],
};
const EVENT_TYPES = Object.keys(EVENT_FIELDS);

const player = { enc: (id, idx) => idx(id), dec: (v, ids) => ids[int(v, -1, ids.length - 1)] ?? '' };
const metres = { enc: cm, dec: v => int(v, -MAX_COORD, MAX_COORD) / 100 };
const small = { enc: Math.round, dec: v => int(v, -1, MAX_PIECES) };
const flag = { enc: v => (v ? 1 : 0), dec: v => int(v, 0, 1) === 1 };
const oneOf = list => ({ enc: v => list.indexOf(v), dec: v => pick(list, v) });
const FIELD = {
  by: player, target: player, x: metres, z: metres, r: small, spot: small, door: small, piece: small, points: small, op: small, left: small,
  found: flag, open: flag, kind: oneOf(NOISES), phase: oneOf(PHASES), name: { enc: cleanName, dec: cleanName },
};

const MAX_LEFT = 6;                           // `left` is the only event with a long text: a mass exodus must not blow the size limit
function packable(events) {
  let extra = events.reduce((n, e) => n + (e.type === 'left'), -MAX_LEFT);
  return events.filter(e => !(extra > 0 && e.type === 'left' && extra--)).slice(-MAX_EVENTS);
}

// ---- snapshot ---------------------------------------------------------------------------

export function encodeSnapshot(S) {
  const ids = S.players.map(p => p.id);
  const idx = id => ids.indexOf(id);
  const t = Math.round(S.t);
  const rel = at => Math.round(at - t);
  const c = S.call, r = S.results, w = S.slam, g = S.settings;
  const here = list => (list ?? []).map(idx).filter(i => i >= 0);      // players who left drop out
  const lastId = S.events.length ? S.events[S.events.length - 1].id : 0;
  return {
    v: 1, m: S.term, q: S.seq, t,
    h: [PHASES.indexOf(S.phase), S.phaseStart ? rel(S.phaseStart) : 1, S.phaseEnd ? rel(S.phaseEnd) : -MAX_AGE, S.round, S.rounds, S.seed,
      idx(S.seekerId), idx(S.leaderId), S.eid ?? lastId],
    g: [g.hideSec, g.seekSec, g.rounds, g.bots, SEEKER_MODES.indexOf(g.seekerMode)],
    d: S.doors.map(o => (o ? 1 : 0)).join(''),
    b: [S.damage.length, encodeDamage(S.damage), S.boards.join('')],
    w: w ? [age(w.at, t), cm(w.x), cm(w.z), idx(w.by)] : 0,
    p: S.players.map(p => [
      p.id, p.name, p.color,
      bits(p.bot, p.crouch, p.sprint, p.air, p.moving) + ROLES.indexOf(p.role) * 32 + STATUS.indexOf(p.status) * 128,
      p.ep, cm(p.x), cm(p.y), cm(p.z), angle(p.yaw), angle(p.pitch), p.spot, Math.round(p.breath * 100),
      t - p.swingAt < SWING_MEMORY ? age(p.swingAt, t) : 0,          // an old swing is of no interest to anyone
      until(p.swingReadyAt, t), until(p.callReadyAt, t), until(p.tauntReadyAt, t),
      p.decoys + p.planks * 10 + (p.boardOp + 1) * 100, until(p.revealUntil, t), p.score, p.roundScore, p.seeks, p.catches, age(p.caughtAt, t), p.ack, until(p.noSpotUntil, t),
      Math.floor(p.ult * 100 + 1e-6), age(p.slamAt, t),       // ult rounds down: 1 means ready
      p.boardOp >= 0 ? age(p.boardAt, t) : until(p.stunUntil, t),       // nobody hammers while knocked down
    ]),
    c: c ? [age(c.at, t), idx(c.by), cm(c.x), cm(c.z), here(c.answered), here(c.failed), here(c.targets), c.done ? 1 : 0] : 0,
    k: S.decoys.map(d => [d.id, cm(d.x), cm(d.z), rel(d.ringAt), idx(d.by)]),
    e: packable(S.events).map(e => [lastId - e.id, age(e.t, t), EVENT_TYPES.indexOf(e.type),
      ...EVENT_FIELDS[e.type].map(f => FIELD[f].enc(e[f], idx))]),
    l: lastId,
    r: r ? [WINNERS.indexOf(r.winner), REASONS.indexOf(r.reason), r.final ? 1 : 0] : 0,
  };
}

function decodePlayer(a, t) {
  arr(a, 28, 28);
  const id = typeof a[0] === 'string' && a[0].length > 0 && a[0].length <= ID_LEN ? a[0] : fail();
  if (typeof a[1] !== 'string') fail();
  const f = int(a[3], 0, 511), kit = int(a[16], 0, MAX_OPENINGS * 100 + 99), boardOp = Math.floor(kit / 100) - 1, building = boardOp >= 0;
  return {
    id, name: cleanName(a[1]), color: int(a[2], 0, PLAYER_COLORS.length - 1),
    bot: !!(f & 1), role: pick(ROLES, (f >> 5) & 3), status: pick(STATUS, f >> 7),
    ep: int(a[4], 0, 1e9), x: metres.dec(a[5]), y: metres.dec(a[6]), z: metres.dec(a[7]),
    yaw: int(a[8], -315, 315) / 100, pitch: int(a[9], -315, 315) / 100,
    crouch: !!(f & 2), sprint: !!(f & 4), air: !!(f & 8), moving: !!(f & 16),
    spot: int(a[10], -1, 1000), breath: int(a[11], 0, 100) / 100,
    swingAt: fromAge(int(a[12], 0, SWING_MEMORY), t), swingReadyAt: fromNow(a[13], t), callReadyAt: fromNow(a[14], t), tauntReadyAt: fromNow(a[15], t),
    decoys: kit % 10, planks: Math.floor(kit / 10) % 10, boardOp, boardAt: building ? moment(fromAge(a[27], t)) : 0, revealUntil: fromNow(a[17], t),
    score: int(a[18], 0, 1e7), roundScore: int(a[19], 0, 1e7), seeks: int(a[20], 0, 1e4), catches: int(a[21], 0, 1e4),
    caughtAt: fromAge(a[22], t), ack: int(a[23], 0, 1e9), noSpotUntil: fromNow(a[24], t),
    ult: int(a[25], 0, 100) / 100, slamAt: fromAge(a[26], t), stunUntil: building ? 0 : fromNow(a[27], t),
  };
}

function decodeEvent(a, t, lastId, ids) {
  arr(a, 3, 8);
  const type = pick(EVENT_TYPES, a[2]), fields = EVENT_FIELDS[type];
  if (a.length !== 3 + fields.length) fail();
  const e = { id: int(lastId - int(a[0], 0, 1e6), 1, 2e9), t: fromAge(a[1], t), type };
  fields.forEach((f, i) => { e[f] = FIELD[f].dec(a[3 + i], ids); });
  if (type === 'door') e.r = NOISE.doorRadius;
  return e;
}

/** @returns the Snapshot described in SPEC.md (plus `eid` and `call.targets`), or null if anything is malformed. */
export function decodeSnapshot(o) {
  return attempt(() => {
    if (!o || typeof o !== 'object' || o.v !== 1) fail();
    const t = int(o.t, 0, MAX_T);
    const h = arr(o.h, 9, 9), g = arr(o.g, 5, 5);
    const players = arr(o.p, 0, MAX_PLAYERS).map(a => decodePlayer(a, t));
    const ids = players.map(p => p.id);
    if (new Set(ids).size !== ids.length) fail();
    const who = i => ids[int(i, -1, ids.length - 1)] ?? null;
    const whoList = list => arr(list, 0, MAX_PLAYERS).map(i => ids[int(i, 0, ids.length - 1)]);
    if (typeof o.d !== 'string' || o.d.length > MAX_DOORS || /[^01]/.test(o.d)) fail();
    const limits = Object.entries(SETTING_LIMITS), settings = {};
    limits.forEach(([key, [lo, hi]], i) => { settings[key] = int(g[i], lo, hi); });
    settings.seekerMode = pick(SEEKER_MODES, g[limits.length]);

    const lastId = int(o.l, 0, 2e9);
    const events = arr(o.e, 0, MAX_EVENTS).map(a => decodeEvent(a, t, lastId, ids));
    if (events.some((e, i) => i && e.id <= events[i - 1].id)) fail();

    let call = null;
    if (o.c !== 0) {
      const c = arr(o.c, 8, 8);
      call = { at: fromAge(int(c[0], 1, MAX_AGE), t), by: who(c[1]) ?? '', x: metres.dec(c[2]), z: metres.dec(c[3]),
        answered: whoList(c[4]), failed: whoList(c[5]), targets: whoList(c[6]), done: flag.dec(c[7]) };
    }
    const [pieces, damaged, nailed] = arr(o.b, 3, 3), damage = decodeDamage(damaged, int(pieces, 0, MAX_PIECES)) ?? fail();
    if (typeof nailed !== 'string' || nailed.length > MAX_OPENINGS || /\D/.test(nailed)) fail();
    const boards = Uint8Array.from(nailed, Number);
    if (boards.some(n => n > BOARD.hp) || players.some(p => p.boardOp >= boards.length)) fail();
    let slam = null;
    if (o.w !== 0) {
      const w = arr(o.w, 4, 4);
      slam = { at: fromAge(int(w[0], 1, MAX_AGE), t), x: metres.dec(w[1]), z: metres.dec(w[2]), by: who(w[3]) ?? '' };
    }
    let results = null;
    if (o.r !== 0) {
      const r = arr(o.r, 3, 3);
      results = { winner: pick(WINNERS, r[0]), reason: pick(REASONS, r[1]), final: flag.dec(r[2]) };
    }
    // An incoherent state must never become the start of a restored game.
    const phase = pick(PHASES, h[0]), hidden = players.filter(p => p.spot >= 0).map(p => p.spot);
    if (phase !== PHASE.LOBBY && h[2] === -MAX_AGE) fail();
    if ((phase === PHASE.RESULTS) !== !!results) fail();
    if (new Set(hidden).size !== hidden.length || players.filter(p => p.role === 'seeker').length > 1) fail();
    return {
      v: 1, term: int(o.m, 0, 1e9), seq: int(o.q, 0, 2e9), t,
      phase, phaseStart: int(h[1], -MAX_T, 1) === 1 ? 0 : moment(t + h[1]),
      phaseEnd: int(h[2], -MAX_AGE, MAX_AGE) === -MAX_AGE ? 0 : moment(t + h[2]),
      round: int(h[3], 0, 1e4), rounds: int(h[4], 0, 1e4), seed: int(h[5], 0, 0xffffffff),
      seekerId: who(h[6]), leaderId: who(h[7]), eid: int(h[8], 0, 2e9),
      settings, doors: [...o.d].map(ch => ch === '1'), damage, boards, slam, players,
      decoys: arr(o.k, 0, 20).map(d => {
        arr(d, 5, 5);
        const ringAt = moment(t + int(d[3], -MAX_AGE, MAX_AGE));
        return { id: int(d[0], 0, 1e9), x: metres.dec(d[1]), z: metres.dec(d[2]), ringAt, until: ringAt + DECOY.ringMs, by: who(d[4]) ?? '' };
      }),
      call, events, results,
    };
  });
}

// ---- client state -----------------------------------------------------------------------

const integer = v => (Number.isInteger(v) && v >= 0 && v <= 1000 ? v : undefined);
// argument parsers per action; a parser returning undefined makes the whole action invalid
const ACTION_ARGS = {
  start: [], skip: [], lobby: [], leave: [], call: [], slam: [], answer: [], taunt: [], decoy: [],
  settings: [v => (v && typeof v === 'object' && !Array.isArray(v) ? cleanSettings(v, {}) : undefined)],
  door: [integer], enter: [integer], board: [integer], boardStop: [],
  swing: [
    v => (Number.isFinite(v) && Math.abs(v) < 1e4 ? Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000) / 1000 : undefined),
    v => (Number.isFinite(v) && Math.abs(v) <= MAX_T ? Math.round(v) : undefined),
  ],
};
/** A valid `[seq, type, ...args]`. Unusable actions become `[seq, 'none']`, so they still get acked and leave the queue. */
function cleanAction(a) {
  if (!Array.isArray(a) || a.length > 5 || !Number.isInteger(a[0]) || a[0] < 1 || a[0] > 1e9) return null;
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
      x: metres.dec(a[3]), y: metres.dec(a[4]), z: metres.dec(a[5]),
      yaw: num(a[6], -315, 315) / 100, pitch: num(a[7], -315, 315) / 100,
      crouch: !!(f & 1), sprint: !!(f & 2), air: !!(f & 4), moving: !!(f & 8),
      t: int(a[9], 0, MAX_T), actions: arr(a[10], 0, 64).slice(0, MAX_ACTIONS).map(cleanAction).filter(Boolean),
    };
  });
}
