// By hand: whole rounds of bots, and what came of them. 10 rounds with 6 bots take about half a minute.
//   node tests/balance.mjs [rounds] [bots] [from=<first seed - 1>] [seek=<seconds>] [CONSTANT.key=value ...]
// Goals: 45 to 65 % of the hiders caught over 60 rounds, 30 to 45 % of their time upstairs, stuck less than 0.1 times a minute.
import { fileURLToPath } from 'node:url';
import * as C from '../public/js/shared/constants.js';
import { Sim } from '../public/js/shared/sim.js';
import { overlaps } from '../public/js/shared/physics.js';
import { generateLevel } from '../public/js/shared/level.js';

/** Plays one round of bots on `level`. @returns counts; `watch(sim, newEvents)` runs after every tick. */
export function playRound(level, { seed = 1, bots = 6, seekSec = 180, watch } = {}) {
  const sim = new Sim({ seed, getLevel: () => level });
  sim.addPlayer('human', { name: 'Tester' });
  sim.act(sim.player('human'), [1, 'settings', { bots, seekerMode: 'bot', seekSec }]);
  sim.startMatch();
  sim.removePlayer('human');
  const out = { hiders: sim.players.filter(p => p.role === 'hider').length, caught: 0, stuck: 0, places: [], inside: 0, samples: 0, minutes: 0, seekMs: 0, ms: 0, ticks: 0, worst: 0, kinds: {},
    time: { hiders: [0, 0, 0], seeker: [0, 0, 0] }, catches: [0, 0, 0], impacts: 0 };
  let last = 0;
  const brains = sim.players.map(p => [p, sim.aux.get(p.id).brain, 0]);
  while (sim.phase === C.PHASE.HIDING || sim.phase === C.PHASE.SEEKING) {
    const seeking = sim.phase === C.PHASE.SEEKING, start = performance.now();
    sim.step(C.TICK_MS);
    const ms = performance.now() - start;
    out.ms += ms; out.ticks++; out.worst = Math.max(out.worst, ms); out.minutes += C.TICK_MS / 60000;
    if (seeking) out.seekMs += C.TICK_MS;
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
      if (e.type === 'hit') { out.caught++; out.catches[C.storeyAt(e.y)]++; }
    }
    watch?.(sim, fresh);
  }
  out.stuck = out.places.length;
  out.impacts = sim.world.ruin.log.length;
  return out;
}

export function add(sum, r) {
  for (const [k, v] of Object.entries(r)) sum[k] = k === 'worst' ? Math.max(sum[k] ?? 0, v) : Array.isArray(v) ? (typeof v[0] === 'number' ? v.map((n, i) => n + (sum[k]?.[i] ?? 0)) : [...(sum[k] ?? []), ...v]) : typeof v === 'object' ? add(sum[k] ?? {}, v) : (sum[k] ?? 0) + v;
  return sum;
}
export const share = list => list.map(v => v / (list.reduce((a, b) => a + b, 0) || 1));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), [rounds = 10, bots = 6] = args.filter(a => !a.includes('=')).map(Number), opt = {}, sum = {};
  for (const [key, value] of args.filter(a => a.includes('=')).map(a => a.split('='))) { const [name, field] = key.split('.'); if (field) C[name][field] = Number(value); else opt[key] = Number(value); }
  const each = [];
  for (let r = 1; r <= rounds; r++) { const o = playRound(generateLevel(r + (opt.from ?? 0)), { seed: 100 + r, bots, seekSec: opt.seek ?? 180 }); each.push(`${o.caught}/${o.hiders}`); add(sum, o); }
  const pc = list => share(list).map(v => `${Math.round(v * 100)}%`).join(' / ');
  console.log(`${rounds} rounds, ${bots} bots ${args.filter(a => a.includes('=')).join(' ')}: caught ${sum.caught} of ${sum.hiders} = ${Math.round(sum.caught / sum.hiders * 100)}% (${each.join(' ')})`);
  console.log(`  by storey: hiders' time ${pc(sum.time.hiders)}, Sahur's ${pc(sum.time.seeker)}, catches ${pc(sum.catches)}`);
  console.log(`  stuck ${(sum.stuck / sum.minutes).toFixed(2)} per minute, inside geometry ${sum.inside} of ${sum.samples}, impacts per round ${(sum.impacts / rounds).toFixed(0)}, tick ${(sum.ms / sum.ticks).toFixed(2)} ms, worst ${sum.worst.toFixed(0)}`);
  for (const p of sum.places) console.log('  stuck', JSON.stringify(p));
  console.log(`  ${JSON.stringify(sum.kinds)}`);
}
