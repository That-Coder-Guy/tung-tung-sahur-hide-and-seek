// node tests/house/shot.cjs name script.cjs "seed=1&q=high" [w] [h] [dir]; the script exports async ({ T, shot }) => {}. Server: node tests/wreck/server.mjs 4041
const path = require('path'); let pw; for (const d of ['/opt/node22/lib/node_modules/playwright', '/opt/node-tools/node_modules/playwright', 'playwright']) try { pw = require(d); break; } catch {}
(async () => {
  const [, , name, file, query = 'q=high', w = '800', h = '450', dir = process.env.SHOTS ?? '.'] = process.argv, b = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const kill = setTimeout(() => { console.log('TIMEOUT'); b.close().finally(() => process.exit(1)); }, +(process.env.LIMIT ?? 58000));
  const p = await b.newPage({ viewport: { width: +w, height: +h } }); p.on('console', m => { if (!/GPU stall|GL Driver/.test(m.text())) console.log('>', m.text().slice(0, 900)); }); p.on('pageerror', e => { console.log('PE', e.message, (e.stack ?? '').split('\n').slice(1, 6).join(' ')); if (!process.env.STAY) { b.close(); process.exit(1); } });
  try {
    await p.goto(`http://127.0.0.1:${process.env.PORT ?? 4041}/tests/house/?${query}`); await p.waitForFunction(() => window.T?.done, null, { timeout: 50000 });
    const T = (fn, ...a) => p.evaluate(fn, ...a), shot = async (s, n) => { const r = await T(n => window.T.render(n), n ?? 3); await p.screenshot({ path: path.join(dir, `${name}-${s}.png`) }); console.log(s, JSON.stringify(r)); return r; };
    console.log('build', JSON.stringify(await T(() => window.T.build)));
    await require(path.resolve(file))({ T, shot, p });
  } catch (e) { console.log('ERR', e.message.slice(0, 900)); }
  clearTimeout(kill); await b.close();
})();
