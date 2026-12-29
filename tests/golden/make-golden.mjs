// Regenerates the golden files with the ORIGINAL MarkovJunior (C#), so that mj-parity.test.mjs can hold
// the JavaScript port to it. Needed only after editing house-yard.model.js.
//   node tests/golden/make-golden.mjs <command> [working dir]
// <command> is a build of github.com/mxgmn/MarkovJunior whose Main takes
//   <model.xml> <W> <H> <D> <steps> <seed>...   (steps 0 = run to the end)
// and prints "seed TAB step counter TAB one character per cell" for each seed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOUSE_YARD_XML } from '../../public/js/shared/house-yard.model.js';

const HERE = dirname(fileURLToPath(import.meta.url)), [command, cwd] = process.argv.slice(2);
if (!command) throw new Error('usage: node tests/golden/make-golden.mjs <reference command> [working dir]');
const sha = s => createHash('sha256').update(s).digest('hex');
/** The model without comments and layout, so that rewording a comment does not invalidate the golden data. */
const rulesOnly = xml => xml.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ');
const reference = (file, size, steps, seeds) =>
  execFileSync(command, [file, ...size, steps, ...seeds].map(String), { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
    .trim().split('\n').filter(l => l.includes('\t')).map(l => {
      const [seed, counter, cells] = l.trim().split('\t');
      return { seed: +seed, counter: +counter, cells };
    });
const digest = ({ seed, counter, cells }) => ({ seed, counter, sha256: sha(cells) });

const tmp = mkdtempSync(join(tmpdir(), 'golden-')), file = join(tmp, 'HouseYard.xml');
writeFileSync(file, HOUSE_YARD_XML);
const runs = reference(file, [80, 80, 6], 0, [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 777, 7920, 123456789, 2147483647]);
rmSync(tmp, { recursive: true });
writeFileSync(join(HERE, 'house-yard.json'), JSON.stringify({
  model: sha(rulesOnly(HOUSE_YARD_XML)), runs: runs.map(digest),
  // one whole run, storey 0 first; rows that repeat the one before are "\""
  grids: runs.slice(1, 2).map(r => ({ seed: r.seed, rows: r.cells.match(/.{80}/g).map((row, i, all) => (row === all[i - 1] ? '"' : row)) })),
}, null, 1) + '\n');

const STOCK = [                                     // name, size, steps: together they use every supported node type
  ['NystromDungeon', [39, 39, 1], 0], ['GoToGradient', [40, 40, 1], 600], ['BasicPartitioning', [40, 40, 1], 1000],
  ['BiasedGrowth', [40, 40, 1], 600], ['RegularPath', [30, 30, 1], 600], ['SelfAvoidingWalk', [10, 10, 10], 600], ['BernoulliPercolation', [40, 40, 1], 600],
];
writeFileSync(join(HERE, 'stock.json'), JSON.stringify(STOCK.map(([name, size, steps]) =>
  ({ name, size, steps, runs: reference(join(HERE, 'stock', `${name}.xml`), size, steps, [1, 777, 2147483647]).map(digest) })), null, 1) + '\n');
console.log(`house-yard: ${runs.length} runs, stock: ${STOCK.length} models`);
