// By hand: whole rounds of bots, and what came of them. A round of 4 kids takes two to three seconds.
//   node tests/balance.mjs [rounds] [kids] [jobs=<processes>] [from=<first seed - 1>] [seek=<seconds>] [arms=0] [CONSTANT.key=value ...] [stuck=1]
//   CONSTANT: an object of constants.js, arms.js or KID_AIM, for instance WOOD.calmMs=4000
// arms=0: the same kids without the arsenal; Tung Tung must win clearly more often against them.
// Goals: Tung Tung wins 45-60 % with 4 kids and 40-60 % with 3 and with 5 to 9, TIMBER 3-15 %, 0.8-1.8 falls a round, 4-9 boxes per kid, at most 20 % of his
// time without control, first bonk after 25-60 s, no wall broken through on the `route`, never over 15 s in one place; 30 to 45 % of the kids' time
// upstairs, stuck less than 0.1 times a minute. One run of 40 rounds is off by up to 15 %: take 120 or more.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as C from '../public/js/shared/constants.js';
import { Sim } from '../public/js/shared/sim.js';
import { overlaps } from '../public/js/shared/physics.js';
import * as A from '../public/js/shared/arms.js';
import { KID_AIM } from '../public/js/shared/bot-arms.js';
import { generateLevel } from '../public/js/shared/level.js';
import { findPath } from '../public/js/shared/nav.js';
import { needOf } from '../public/js/shared/fracture.js';

/** arms=0: the same kids, but they only hide, run and nail up doors. What is the arsenal worth? */
const HIDES_ONLY = { wantsErrand: () => false, fight: () => false, strikeBack: () => {}, isRestless: () => false, trapChore: () => null };

/** Blows on walls that are in the log. */
const beaten = ruin => ruin.pieces.reduce((n, p) => n + (p.kind === 'wall' ? (ruin.marks[p.id] ?? []).reduce((k, m) => k + (m.slam ? 0 : m.blows), 0) : 0), 0);

/** Plays one round of bots on `level`. @returns counts; `watch(sim, newEvents)` runs after every tick. */
export function playRound(level, { seed = 1, bots = 6, seekSec = C.DEFAULT_SETTINGS.seekSec, arms = true, watch } = {}) {
  const sim = new Sim({ seed, getLevel: () => level, secret: seed * 7919 });
  sim.addPlayer('human', { name: 'Tester' });
  sim.act(sim.player('human'), [1, 'settings', { bots, seekerMode: 'bot', seekSec }]);
  // Ten bots are one more than the lobby allows beside a person: then he goes before the match, else he makes room when it has begun.
  if (bots > C.SETTING_LIMITS.bots[1]) { sim.removePlayer('human'); sim.settings.bots = bots; sim.syncBots(); }
  sim.startMatch();
  sim.removePlayer('human');
  sim.wood = A.newWood(sim.players.length - 1);                   // as if he had never been there
  const out = { hiders: sim.players.filter(p => p.role === 'hider').length, caught: 0, stuck: 0, places: [], inside: 0, samples: 0, minutes: 0, seekMs: 0, ms: 0, ticks: 0, worst: 0, kinds: {},
    time: { hiders: [0, 0, 0], seeker: [0, 0, 0] }, catches: [0, 0, 0], impacts: 0, longLog: 0, snaps: 0, cavein: 0, crushed: {}, wallBlows: 0, blowsBy: {}, wallsBy: {}, stays: [],
    rounds: 1, won: 0, timber: 0, falls: 0, dry: 0, boxes: 0, control: 0, blind: 0, slow: 0, first: [], wood: {} };
  let last = 0, lastSnap = -1e9, snapped = 0, dents = 0, open = 0; const was = new Set(), stay = { t: 0, long: 0 };
  const crush = sim.crush.bind(sim); sim.crush = (p, how) => { const k = `${p.role === 'seeker' ? 'him' : 'kid'} ${how.how}`; out.crushed[k] = (out.crushed[k] ?? 0) + 1; return crush(p, how); };
  if (!arms) for (const p of sim.players) if (p.role === 'hider') Object.assign(sim.aux.get(p.id).brain, HIDES_ONLY);
  const brains = sim.players.map(p => [p, sim.aux.get(p.id).brain, 0]);
  while (sim.phase === C.PHASE.HIDING || sim.phase === C.PHASE.SEEKING) {
    const seeking = sim.phase === C.PHASE.SEEKING, start = performance.now();
    sim.step(C.TICK_MS);
    const ms = performance.now() - start;
    out.ms += ms; out.ticks++; out.worst = Math.max(out.worst, ms); out.minutes += C.TICK_MS / 60000;
    if (seeking) {
      const { wood, t } = sim;
      out.seekMs += C.TICK_MS;
      if (A.isDown(wood, t) || t < wood.joltUntil || t < wood.holdUntil) out.control += C.TICK_MS;
      else if (t < wood.blindUntil) out.blind += C.TICK_MS;
      else if (t < wood.dragUntil) out.slow += C.TICK_MS;
    }
    for (const p of sim.players) {
      if (p.status !== 'alive') continue;
      if (seeking) out.time[p.role === 'seeker' ? 'seeker' : 'hiders'][C.storeyAt(p.y)]++;
      if (p.spot >= 0) continue;
      const R = C.ROLE[p.role];
      out.samples++;
      // For one tick a piece of a floor that lands may reach into somebody: the next step lifts or pushes him out.
      const inside = !!overlaps(sim.world, p.x, p.y, p.z, R.radius - 0.04, p.crouch ? R.crouchHeight : R.height); if (inside && was.has(p.id)) out.inside++; was[inside ? 'add' : 'delete'](p.id);
    }
    for (const b of brains) if (b[1].stuckCount > b[2]) { b[2] = b[1].stuckCount; const { x, y, z, role } = b[0]; out.places.push({ seed: level.seed, t: Math.round(sim.t), id: b[0].id, role, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), move: b[1].stuckAt }); }
    const fresh = sim.log.filter(e => e.id > last);
    last = sim.eventId;
    for (const e of fresh) {
      const kind = e.type === 'noise' ? `~${e.kind}` : e.type;
      out.kinds[kind] = (out.kinds[kind] ?? 0) + 1;
      if (e.type === 'loot' && e.box < 127) out.boxes++;
      if (e.type === 'hit') { out.caught++; out.catches[C.storeyAt(e.y)]++; if (!out.first.length) out.first.push({ sec: out.seekMs / 1000 }); }
    }
    // What does he beat walls for? siege = at a kid no path reaches, aside = the bat was meant for something else (a kid, a hiding place, boards) and met the wall,
    // noway = he means the wall and there is no way by doors and stairs, route = he means the wall although there is one.
    const { ruin } = sim.world, him = sim.players.find(p => p.role === 'seeker'), n = beaten(ruin), through = ruin.pieces.reduce((k, p) => k + (p.kind === 'wall' && (ruin.marks[p.id] ?? []).some(m => !m.slam && m.blows >= needOf(p))), 0);
    if (him && (n > dents || through > open)) {
      const { brain } = sim.aux.get(him.id), { smash } = brain, goal = brain.goal ?? brain.target;
      const why = brain.siege ? 'siege' : !smash || smash.box !== undefined ? 'aside' : goal && !findPath(sim.world, him, goal, { boards: 3, drops: 'tall' }) ? 'noway' : 'route';
      out.blowsBy[why] = (out.blowsBy[why] ?? 0) + n - dents; if (through > open) out.wallsBy[why] = (out.wallsBy[why] ?? 0) + through - open;
      dents = n; open = through;
    }
    const down = ruin.snapped.reduce((k, v) => k + !!v, 0);                                                                         // cavein = falls of the house: bays that go within 3 s are one
    if (down > snapped) { if (sim.t - lastSnap > 3000) out.cavein++; lastSnap = sim.t; snapped = down; }
    if (seeking && him) {
      const w = sim.wood;
      if (!stay.t || sim.t < Math.max(w.guardUntil, w.holdUntil, w.blindUntil) || Math.hypot(him.x - stay.x, him.z - stay.z) > 0.9 || Math.abs(him.y - stay.y) > 0.6) Object.assign(stay, { x: him.x, y: him.y, z: him.z, t: sim.t });
      stay.long = Math.max(stay.long, sim.t - stay.t);
    }
    watch?.(sim, fresh);
  }
  out.stuck = out.places.length;
  out.impacts = sim.world.ruin.log.length; out.longLog = [{ n: out.impacts }]; out.snaps = snapped; out.wallBlows = dents; out.stays = [{ sec: stay.long / 1000, seed: level.seed }];
  out.falls = sim.wood.falls; out.dry = +(sim.wood.falls === 0);
  out.won = +(sim.results?.winner === 'seeker'); out.timber = +(sim.results?.reason === 'timber');
  return out;
}

export function add(sum, r) {
  for (const [k, v] of Object.entries(r)) sum[k] = k === 'worst' ? Math.max(sum[k] ?? 0, v) : Array.isArray(v) ? (typeof v[0] === 'number' ? v.map((n, i) => n + (sum[k]?.[i] ?? 0)) : [...(sum[k] ?? []), ...v]) : typeof v === 'object' ? add(sum[k] ?? {}, v) : (sum[k] ?? 0) + v;
  return sum;
}
export const share = list => list.map(v => v / (list.reduce((a, b) => a + b, 0) || 1));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), [rounds = 10, kids = 4] = args.filter(a => !a.includes('=')).map(Number), opt = {}, named = args.filter(a => a.includes('='));
  const known = { ...C, ...A, KID_AIM };
  for (const [key, value] of named.map(a => a.split('='))) { const at = key.split('.'), last = at.pop(); if (at.length) at.reduce((o, k) => o[k], known)[last] = Number(value); else opt[key] = Number(value); }
  const from = opt.from ?? 0, sum = {};
  if (opt.jobs > 1) {
    const per = Math.ceil(rounds / opt.jobs), rest = named.filter(a => !/^(jobs|from)=/.test(a));
    const parts = Array.from({ length: opt.jobs }, (_, i) => new Promise((yes, no) => execFile(process.execPath, [process.argv[1], String(Math.min(per, rounds - i * per)), String(kids), `from=${from + i * per}`, 'json=1', ...rest], { maxBuffer: 1e8 }, (e, text) => (e ? no(e) : yes(JSON.parse(text))))));
    for (const part of await Promise.all(parts)) add(sum, part);
  } else for (let r = from + 1; r <= from + rounds; r++) add(sum, playRound(generateLevel(r), { seed: 100 + r, bots: kids + 1, seekSec: opt.seek, arms: opt.arms !== 0 }));
  if (opt.json) console.log(JSON.stringify(sum));
  else {
    const list = v => share(v).map(k => `${Math.round(k * 100)}%`).join(' / '), pc = (a, b) => `${Math.round(a / b * 100)}%`, first = sum.first.map(o => o.sec).sort((a, b) => a - b);
    console.log(`${rounds} rounds, ${kids} kids ${named.join(' ')}: Tung Tung wins ${pc(sum.won, rounds)}, TIMBER ${pc(sum.timber, rounds)}, falls ${(sum.falls / rounds).toFixed(2)} (none in ${pc(sum.dry, rounds)}), bonked ${pc(sum.caught, sum.hiders)}`);
    console.log(`  boxes per kid ${(sum.boxes / sum.hiders).toFixed(1)}, no control ${pc(sum.control, sum.seekMs)}, blind ${pc(sum.blind, sum.seekMs)}, slowed ${pc(sum.slow, sum.seekMs)}, first bonk ${first[first.length >> 1]?.toFixed(0)} s, seeking ${(sum.seekMs / rounds / 1000).toFixed(0)} s`);
    console.log(`  by storey: kids' time ${list(sum.time.hiders)}, his ${list(sum.time.seeker)}, bonks ${list(sum.catches)}`);
    console.log(`  stuck ${(sum.stuck / sum.minutes).toFixed(2)} per minute, inside geometry ${sum.inside} of ${sum.samples}, impacts per round ${(sum.impacts / rounds).toFixed(0)}, tick ${(sum.ms / sum.ticks).toFixed(2)} ms, worst ${sum.worst.toFixed(0)}`);
    const per = o => Object.entries(o).map(([k, n]) => `${k} ${(n / rounds).toFixed(2)}`).join(', ') || 'none', long = sum.stays.sort((a, b) => b.sec - a.sec);
    console.log(`  the house: ${(sum.cavein / rounds).toFixed(2)} falls a round (${(sum.snaps / rounds).toFixed(1)} bays), takes ${per(sum.crushed)}; log up to ${Math.max(...sum.longLog.map(o => o.n))}`);
    console.log(`  walls: blows ${per(sum.blowsBy)}; broken through ${per(sum.wallsBy)}; longest in one place ${long.slice(0, 3).map(o => `${o.sec.toFixed(0)} s (house ${o.seed})`).join(', ')}, over 15 s in ${long.filter(o => o.sec > 15).length}`);
    if (opt.stuck) for (const p of sum.places) console.log('  stuck', JSON.stringify(p));
    console.log(`  ${JSON.stringify(sum.kinds)}`);
  }
}
