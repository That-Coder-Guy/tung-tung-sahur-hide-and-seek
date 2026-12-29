// Writes public/js/first-houses.js: what the model writes for the houses behind the title, so that the game starts sooner on a phone.
//   node tools/first-houses.mjs            after every change of the model
import { readFileSync, writeFileSync } from 'node:fs';
import { generateLevel, runModel, packGrid } from '../public/js/shared/level.js';

const js = new URL('../public/js/', import.meta.url), [, list] = /TITLE_SEEDS = \[([\d, ]+)\]/.exec(readFileSync(new URL('main.js', js), 'utf8'));
const lines = list.split(',').map(Number).map(seed => { const { attempt } = generateLevel(seed); return `  ${seed}: [${attempt}, ${JSON.stringify(packGrid(runModel(seed, attempt)))}],`; });
writeFileSync(new URL('first-houses.js', js), `// The grids of the houses behind the title, as the MarkovJunior model wrote them: { seed: [attempt, letters with run lengths] }.\n// Made by tools/first-houses.mjs; a test compares them with the model.\nexport const FIRST_HOUSES = {\n${lines.join('\n')}\n};\n`);
