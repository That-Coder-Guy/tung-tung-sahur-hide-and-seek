// Makes maps away from the page's own thread. In: a seed. Out: { seed, level } or { seed, error }.
import { generateLevel } from './shared/level.js';

onmessage = ({ data: seed }) => {
  try { postMessage({ seed, level: generateLevel(seed) }); } catch (err) { postMessage({ seed, error: String(err) }); }
};
