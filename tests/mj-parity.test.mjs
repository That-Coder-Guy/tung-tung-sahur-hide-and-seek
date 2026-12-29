// The JavaScript interpreter must reproduce the original MarkovJunior (C#) exactly: same model, same
// size, same seed -> same grid after the same number of steps. Golden data: tests/golden/make-golden.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Interpreter } from '../public/js/shared/mj/interpreter.js';
import { HOUSE_YARD_XML } from '../public/js/shared/house-yard.model.js';

const read = name => readFileSync(new URL(`./golden/${name}`, import.meta.url), 'utf8');
const sha = s => createHash('sha256').update(s).digest('hex');
const rulesOnly = xml => xml.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ');     // as in make-golden.mjs
const text = ({ state, characters }) => Array.from(state, v => characters[v]).join('');

test('house and yard model: identical to the C# original', () => {
  const golden = JSON.parse(read('house-yard.json'));
  assert.equal(sha(rulesOnly(HOUSE_YARD_XML)), golden.model, 'the model changed: regenerate tests/golden with make-golden.mjs');
  assert.ok(golden.runs.length >= 12);
  const machine = new Interpreter(HOUSE_YARD_XML, 80, 80, 6);      // one instance for all seeds, like level.js
  for (const { seed, counter, sha256 } of golden.runs) {
    const run = machine.run(seed);
    assert.equal(run.counter, counter, `seed ${seed}: step count`);
    assert.equal(sha(text(run)), sha256, `seed ${seed}: grid`);
  }
  for (const { seed, rows } of golden.grids) {                      // readable: shows where the first difference is
    rows.forEach((row, i) => { if (row === '"') rows[i] = rows[i - 1]; });
    assert.equal(rows.length, 80 * 6);
    assert.deepEqual(text(machine.run(seed)).match(/.{80}/g), rows, `seed ${seed}`);
  }
});

for (const { name, size, steps, runs } of JSON.parse(read('stock.json')))
  test(`stock model ${name}: identical to the C# original`, () => {
    const machine = new Interpreter(read(`stock/${name}.xml`), ...size);
    for (const { seed, counter, sha256 } of runs) {
      const run = machine.run(seed, steps);
      assert.equal(run.counter, counter, `seed ${seed}: step count`);
      assert.equal(sha(text(run)), sha256, `seed ${seed}: grid`);
    }
  });

test('unsupported nodes are refused instead of silently skipped', () => {
  assert.throws(() => new Interpreter('<wfc values="BW" sample="x"/>', 8, 8, 1), /unsupported/);
  assert.throws(() => new Interpreter('<one values="BW" in="BW" out="W"/>', 8, 8, 1), /non-matching/);
});
