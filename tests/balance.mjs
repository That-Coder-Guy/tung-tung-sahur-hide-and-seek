// By hand: whole rounds of bots, and what came of them. A round of 4 kids takes two to three seconds.
//   node tests/balance.mjs [rounds] [kids] [jobs=<processes>] [from=<first seed - 1>] [seek=<seconds>] [arms=0] [CONSTANT.key=value ...] [stuck=1]
//   CONSTANT: an object of constants.js, arms.js or KID_AIM, for instance WOOD.calmMs=4000
// arms=0: the same kids without the arsenal; Tung Tung must win clearly more often against them.
// Goals: Tung Tung wins 45-60 / 40-55 / 35-55 % with 4 / 6 / 9 kids, TIMBER 3-15 / 2-15 / 2-15 %, 0.8-1.8 falls a round, 5-9 / 4-8 / 3-7 boxes
// per kid, at most 20 % of his time without control, first bonk after 25-60 s; 30 to 45 % of the kids' time upstairs, stuck less than 0.1 times a minute.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as C from '../public/js/shared/constants.js';
import { Sim } from '../public/js/shared/sim.js';
import { overlaps } from '../public/js/shared/physics.js';
import * as A from '../public/js/shared/arms.js';
import { KID_AIM } from '../public/js/shared/bot-arms.js';
import { generateLevel } from '../public/js/shared/level.js';

/** arms=0: the same kids, but they only hide, run and nail up doors. What is the arsenal worth? */
const HIDES_ONLY = { wantsErrand: () => false, fight: () => false, strikeBack: () => {}, isRestless: () => false, trapChore: () => null };

/** Plays one round of bots on `level`. @returns counts; `watch(sim, newEvents)` runs after every tick. */
export function playRound(level, { seed = 1, bots = 6, seekSec = C.DEFAULT_SETTINGS.seekSec, arms = true, watch } = {}) {
  const sim = new Sim({ seed, getLevel: () => level, secret: seed * 7919 });
  sim.addPlayer('human', { name: 'Tester' });
  sim.act(sim.player('human'), [1, 'settings', { bots, seekerMode: 'bot', seekSec }]);
  sim.startMatch();
  sim.removePlayer('human');
  sim.wood = A.newWood(sim.players.length - 1);                   // as if he had never been there
  const out = { hiders: sim.players.filter(p => p.role === 'hider').length, caught: 0, stuck: 0, places: [], inside: 0, samples: 0, minutes: 0, seekMs: 0, ms: 0, ticks: 0, worst: 0, kinds: {},
    time: { hiders: [0, 0, 0], seeker: [0, 0, 0] }, catches: [0, 0, 0], impacts: 0,
    rounds: 1, won: 0, timber: 0, falls: 0, dry: 0, boxes: 0, control: 0, blind: 0, slow: 0, first: [], wood: {} };
  let last = 0;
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
      if (overlaps(sim.world, p.x, p.y, p.z, R.radius - 0.04, p.crouch ? R.crouchHeight : R.height)) out.inside++;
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
    watch?.(sim, fresh);
  }
  out.stuck = out.places.length;
  out.impacts = sim.world.ruin.log.length;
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
  for (const [key, value] of named.map(a => a.split('='))) { const [name, field] = key.split('.'); if (field) known[name][field] = Number(value); else opt[key] = Number(value); }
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
    if (opt.stuck) for (const p of sum.places) console.log('  stuck', JSON.stringify(p));
    console.log(`  ${JSON.stringify(sum.kinds)}`);
  }
}
