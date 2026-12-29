// Makes maps away from the page's own thread. In: a seed. Out: 'ready' once, then { seed, level, nav } or { seed, error }.
// nav: the lattice the bots walk on (prepareNav), which would stop the picture if the page had to make it.
import { generateLevel, adoptGrids } from './shared/level.js';
import { FIRST_HOUSES } from './first-houses.js';
import { prepareNav } from './shared/nav.js';

adoptGrids(FIRST_HOUSES);
onmessage = ({ data: seed }) => {
  try {
    const level = generateLevel(seed), nav = prepareNav(level);
    postMessage({ seed, level, nav }, [nav.free, nav.high, nav.cost, nav.linked].map(a => a.buffer));
  } catch (err) { postMessage({ seed, error: String(err) }); }
};
postMessage('ready');
