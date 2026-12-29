// The server's houses (server/houses.js): made beforehand in a thread, and the same as if they had been made here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createHouses } from '../server/houses.js';
import { generateLevel } from '../public/js/shared/level.js';
import { findPath, prepareNav } from '../public/js/shared/nav.js';
import { nextSeed } from '../public/js/shared/sim.js';

const until = async (test, ms = 30000) => { for (const end = performance.now() + ms; !test();) { assert.ok(performance.now() < end, 'timed out'); await sleep(20); } };

test('a new room finds its house ready, and it is the house everybody else makes from the seed; the next round waits for its own', async () => {
  const houses = createHouses(10);
  try {
    assert.ok(houses.isBusy(), 'not made on the thread of the games');
    await until(() => !houses.isBusy());
    const seed = houses.seed(), sim = new houses.SimClass({ seed }), mine = generateLevel(seed);
    assert.deepEqual(sim.level, mine); assert.deepEqual(prepareNav(sim.level), prepareNav(mine));
    const [a, b] = [sim.level.hiderSpawns[0], sim.level.hiderSpawns.at(-1)];
    assert.deepEqual(findPath(sim.world, a, b), findPath(mine, a, b));

    sim.addPlayer('a', { name: 'A' }); sim.act(sim.player('a'), [1, 'settings', { bots: 3, rounds: 2 }]); sim.startMatch(); sim.step(100);
    sim.endRound('hiders', 'time');
    let longest = 0; const step = () => { const from = performance.now(); sim.step(100); longest = Math.max(longest, performance.now() - from); };
    sim.phaseEnd = sim.t; step();
    assert.deepEqual([sim.phase, sim.seed], ['results', seed], 'there is no house to go to yet');
    await until(() => { step(); return sim.phase === 'hiding'; });
    assert.deepEqual([sim.seed, sim.round], [nextSeed(seed), 2]);
    assert.ok(longest < 80, `a step took ${longest} ms`);
    sim.toLobby(); assert.equal(sim.phase, 'hiding'); await until(() => { step(); return sim.phase === 'lobby'; });
    assert.deepEqual([sim.level, sim.players.length > 1], [generateLevel(nextSeed(nextSeed(seed))), true]);
  } finally { await houses.close(); }
});
