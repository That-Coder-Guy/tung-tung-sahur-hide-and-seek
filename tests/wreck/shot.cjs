// node tests/wreck/shot.cjs name script.cjs [query] [w] [h] [dir] ; the script exports async ({ T, shot, p }) => {}
const path = require('path'); let pw; for (const d of ['/opt/node22/lib/node_modules/playwright', '/opt/node-tools/node_modules/playwright', 'playwright']) try { pw = require(d); break; } catch {}
(async () => {
  const [, , name, file, query = 'q=high', w = '960', h = '540', dir = 'shots'] = process.argv, b = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const kill = setTimeout(() => { console.log('TIMEOUT'); b.close().finally(() => process.exit(1)); }, 58000);
  const p = await b.newPage({ viewport: { width: +w, height: +h } }); p.on('console', m => { if (!/GPU stall|GL Driver/.test(m.text())) console.log('>', m.text().slice(0, 300)); }); p.on('pageerror', e => console.log('PE', e.message, (e.stack ?? '').split('\n').slice(1, 4).join(' ')));
  try {
    await p.goto(`http://127.0.0.1:${process.env.PORT ?? 4043}/tests/wreck/?${query}`); await p.waitForFunction(() => window.T?.done, null, { timeout: 40000 });
    const T = (fn, ...a) => p.evaluate(fn, ...a), shot = async s => { const r = await T(() => window.T.render()); await p.screenshot({ path: path.join(dir, `${name}-${s}.png`) }); return r; };
    await require(path.resolve(file))({ T, shot, p });
  } catch (e) { console.log('ERR', e.message.slice(0, 600)); }
  clearTimeout(kill); await b.close();
})();
