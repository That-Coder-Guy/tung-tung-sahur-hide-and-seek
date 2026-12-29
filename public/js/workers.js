// The workers of this page: one that builds houses (level-worker.js) and one that practice games run in (host-worker.js).
// Each posts 'ready' when it is up. Pages without an origin, as on claude.ai, may not start one from a file, so there is another way.
const address = file => new URL(`./${file}`, import.meta.url).href;
const WAYS = [
  file => new Worker(address(file), { type: 'module' }),
  // Chrome refuses module workers to pages without an origin, but not a plain one that fetches the module
  file => new Worker(URL.createObjectURL(new Blob([`import(${JSON.stringify(address(file))}).catch(e => setTimeout(() => { throw e; }));`], { type: 'text/javascript' }))),
];

const ANSWER_MS = 8000;
let best = 0;                                  // the way that worked last time
/** Resolves with the worker once it has answered, or with null where there cannot be one. */
export async function startWorker(file) {
  for (let way = best; way < WAYS.length; way++) {
    let worker = null;
    try {
      worker = WAYS[way](file);
      const up = await new Promise(done => {
        const timer = setTimeout(() => done(false), ANSWER_MS);
        worker.onmessage = () => { clearTimeout(timer); done(true); };
        worker.onerror = e => { e.preventDefault?.(); clearTimeout(timer); done(false); };
      });
      if (up) { best = Math.max(best, way); return worker; }
    } catch { /* the next way */ }
    worker?.terminate();
  }
  return null;
}

let host = null;
/** For practice games, so that Sahur's slam costs the picture nothing. */
export const hireHost = () => (host ??= startWorker('host-worker.js'));
/** It has died: the next practice game asks for a new one. */
export const fireHost = () => { host?.then(worker => worker?.terminate()); host = null; };
