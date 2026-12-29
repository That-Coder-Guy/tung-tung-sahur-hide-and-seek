// node tests/wreck/server.mjs [port] [folder] -> http://localhost:4043/tests/wreck/?live ; files missing here come from the folder
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'), port = +(process.argv[2] ?? 4043), type = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png' };
// with a folder: only the destruction's own files are taken from this checkout, everything else from there (while others work on the rest)
const base = process.argv[3], own = /^\/tests\/|\/shared\/(fracture|breakables)\.js$|\/render\/(wreck|wound|contour|debris|burst|dust|things|world-boards)\.js$/;
http.createServer((q, s) => { const u = path.normalize(decodeURIComponent(q.url.split('?')[0])), f = path.join(base && !own.test(u) ? base : root, u); fs.readFile(f.endsWith('/') ? f + 'index.html' : f, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': type[path.extname(f)] ?? 'text/html', 'cache-control': 'no-store' }); s.end(e ? 'no' : d); }); }).listen(port, '127.0.0.1');
