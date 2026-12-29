// Prints the storeys of generated houses side by side, with their numbers:  node tools/floors.mjs [seed ...] [--yard] [--stats-only]
import { generateLevel, cellAt, SIZE, N } from '../public/js/shared/level.js';

const args = process.argv.slice(2), seeds = args.filter(a => /^\d+$/.test(a)).map(Number), yard = args.includes('--yard');
for (const seed of seeds.length ? seeds : [1]) {
  const t0 = performance.now(), level = generateLevel(seed), ms = performance.now() - t0, house = level.rooms.filter(r => r.kind !== 'shed');
  const lo = k => (yard ? 0 : Math.floor(Math.min(...house.map(r => r[k])) * 2) - 3), hi = k => (yard ? N : Math.ceil(Math.max(...house.map(r => r[k])) * 2) + 3);
  if (!args.includes('--stats-only')) for (let z = lo('z0'); z < hi('z1'); z++)
    console.log(Array.from({ length: level.storeys }, (_, k) => level.letters.slice(lo('x0') + z * N + k * SIZE, hi('x1') + z * N + k * SIZE)).join('   ').replaceAll('^', ' ').trimEnd());
  const inside = level.spots.filter(s => level.roomId[cellAt(s.x, s.z, s.storey)] >= 0).length, tally = {};
  for (const p of level.props) tally[p.type] = (tally[p.type] ?? 0) + 1;
  console.log(`seed ${seed}: attempt ${level.attempt}, ${ms.toFixed(0)} ms, ${level.storeys} storeys, ${house.length} rooms`);
  for (let k = 0; k < level.storeys; k++) console.log(`  storey ${k}: ${level.rooms.filter(r => r.storey === k).map(r => r.kind).join(', ')}`);
  console.log(`  ${level.doors.length} doors (${level.doors.filter(d => d.exterior).length} to the outside), ${level.windows.length} windows, ${level.stairs.length} flights, ${level.rails.length} rails, ` +
    `${level.spots.length} spots (${inside} indoors, ${level.spots.filter(s => s.storey).length} upstairs), ${level.solids.length} solids, ${level.walkable.reduce((a, b) => a + b)} walkable cells`);
  console.log(`  ${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  if (level.problems.length) console.log(`  PROBLEMS: ${level.problems.join('; ')}`);
}
