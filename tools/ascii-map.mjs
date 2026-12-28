// Prints generated maps and their stats:  node tools/ascii-map.mjs [seed ...] [--stats-only]
import { generateLevel } from '../public/js/shared/level.js';

const args = process.argv.slice(2), seeds = args.filter(a => /^\d+$/.test(a)).map(Number);
for (const seed of seeds.length ? seeds : [1]) {
  const t0 = performance.now(), level = generateLevel(seed), ms = performance.now() - t0;
  if (!args.includes('--stats-only')) console.log(level.cells.replace(/.{80}/g, '$&\n'));
  const inside = level.spots.filter(s => level.roomId[Math.floor(s.x * 2) + Math.floor(s.z * 2) * 80] >= 0).length;
  const tally = {};
  for (const p of level.props) tally[p.type] = (tally[p.type] ?? 0) + 1;
  console.log(`seed ${seed}: attempt ${level.attempt}, ${ms.toFixed(0)} ms, ${level.rooms.length} rooms (${level.rooms.map(r => r.kind).join(', ')})`);
  console.log(`  ${level.doors.length} doors (${level.doors.filter(d => d.exterior).length} exterior), ${level.windows.length} windows, ` +
    `${level.spots.length} spots (${inside} indoors), ${level.solids.length} solids, ${level.walkable.reduce((a, b) => a + b)} walkable cells`);
  console.log(`  ${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  if (level.problems.length) console.log(`  PROBLEMS: ${level.problems.join('; ')}`);
}
