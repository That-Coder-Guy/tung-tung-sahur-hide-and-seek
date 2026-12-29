// Places a kid can climb to but Sahur cannot walk to (rails, lamps, ledges): sitting there must not win a round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../public/js/shared/sim.js';
import { generateLevel } from '../public/js/shared/level.js';
import { floorUnder } from '../public/js/shared/physics.js';
import { PHASE } from '../public/js/shared/constants.js';

const PERCHES = [['lamp', 9, 13.25, 3, 14.75], ['rail', 6, 31, 3.9, 24], ['rail of a terrace', 19, 24.5, 6.9, 15.5], ['rail of a balcony', 22, 26.5, 6.9, 29.5], ['sill', 27, 23.75, 3.84, 16.75]];

for (const [name, seed, x, y, z] of PERCHES) test(`a bot Sahur gets a kid off a ${name} on map ${seed}`, () => {
  const level = generateLevel(seed);
  let caught = 0;
  for (let rep = 0; rep < 3 && caught < 2; rep++) {
    const sim = new Sim({ seed: seed * 10 + rep, getLevel: () => level });
    sim.addPlayer('h', { name: 'Kid' });
    sim.act(sim.player('h'), [1, 'settings', { bots: 1, seekerMode: 'bot', seekSec: 180 }]);
    sim.startMatch();
    const me = sim.player('h');
    sim.place(me, x, y, z);
    while (me.status === 'alive' && (sim.phase === PHASE.HIDING || sim.phase === PHASE.SEEKING)) {
      sim.step(50);
      sim.clientState('h', { t: sim.t, ep: me.ep, x: me.x, y: floorUnder(sim.world, me.x, me.y, me.z, 0.27), z: me.z, yaw: 0, pitch: 0, crouch: true, sprint: false, air: false, moving: false, actions: [], name: 'Kid', color: 0 });
    }
    caught += me.status === 'caught';
  }
  assert.ok(caught >= 2, `caught ${caught} times`);
});
