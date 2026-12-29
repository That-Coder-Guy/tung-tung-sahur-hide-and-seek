// The page's level worker as a thread of the server. In: a seed. Out: 'ready' once, then { seed, level, nav } or { seed, error }.
import { parentPort } from 'node:worker_threads';

Object.assign(globalThis, { onmessage: null, postMessage: (data, move) => parentPort.postMessage(data, move) });
await import('../public/js/level-worker.js');
parentPort.on('message', data => globalThis.onmessage({ data }));
