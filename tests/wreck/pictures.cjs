// The set of pictures for the review: PART=walls|slam|things|house node tests/wreck/shot.cjs high tests/wreck/pictures.cjs q=high 1280 720
const walls = async ({ T, shot }) => {
  await T(() => { const t = window.T; t.look(17.7, 1.5, 19.7, 18.4, 1.3, 16.8); t.hit(17.6, 1.5, 21.6, 18.2, 1.3, 16.8); t.run(4); }); await shot('01-one-hit');
  await T(() => { const t = window.T; t.look(17.6, 1.5, 20.6, 18.4, 1.3, 16.8); t.hit(17.6, 1.5, 21.6, 18.35, 1.0, 16.8); t.run(0.25); }); await shot('02-two-hits-flying'); await T(() => window.T.run(7)); await shot('03-two-hits');
  await T(() => { const t = window.T; t.look(18.4, 1.5, 20.6, 20.4, 1.3, 19.4); t.hit(18, 1.5, 19.4, 20.4, 1.4, 19.4); t.run(0.5); }); await shot('04-inner-one-hit'); await T(() => { const t = window.T; t.hit(18, 1.4, 19.4, 20.4, 1.1, 19.5); t.run(7); }); await shot('05-inner-wall');
  await T(() => { const t = window.T; t.hit(16.6, 1.5, 21.6, 15.0, 1.4, 21.9); t.hit(16.6, 1.5, 21.6, 15.0, 1.1, 22); t.hit(16.5, 1.5, 22.3, 16.4, 1.3, 23.7); t.hit(16.5, 1.5, 22.3, 16.3, 1.0, 23.7); t.look(18.2, 1.5, 20.4, 15.6, 1.1, 22.8); t.run(7); }); await shot('06-corner');
  await T(() => { const t = window.T; t.look(17.2, 4.5, 19.2, 18.2, 3, 20.7); t.hit(17.8, 4.4, 20.0, 18.0, 3.0, 20.6); t.hit(17.8, 4.4, 20.0, 18.3, 3.0, 20.9); t.hit(17.8, 4.4, 20.0, 18.1, 3.0, 20.2); t.run(5); }); await shot('07-floor-from-above'); await T(() => { const t = window.T; t.look(16.6, 1.0, 21.9, 18.2, 2.7, 20.5); t.run(2); }); await shot('08-floor-from-below');
};
const slam = async ({ T, shot }) => {
  await T(() => { const t = window.T; t.look(17.6, 1.6, 21.4, 20, 1.2, 17.2); t.slam(17.6, 20.6); t.run(0.5); }); await shot('09-slam-flying'); await T(() => window.T.run(1)); await shot('10-slam-dust'); await T(() => window.T.run(9)); await shot('11-slam-inside');
  await T(() => { const t = window.T; t.look(15.9, 1.6, 22.4, 20.6, 1.4, 19.6); t.run(1.5); }); await shot('12-slam-inside-2'); await T(() => { const t = window.T; t.look(12.5, 2.0, 28.0, 19, 1.8, 20); t.run(1.5); }); await shot('13-slam-outside');
};
const things = async ({ T, shot }) => {
  const one = async (n, look, hit) => { await T(([l, h]) => { const t = window.T; t.look(...l); t.hit(...h); t.run(0.18); }, [look, hit]); await shot(n + '-flying'); await T(() => window.T.run(3.5)); await shot(n); };
  await one('14-door', [18.2, 1.5, 21.0, 20.2, 1.1, 21.6], [18, 1.4, 21.5, 20.2, 1.2, 21.5]); await one('15-window', [17.2, 1.5, 21.6, 17.8, 1.4, 23.7], [17.4, 1.5, 21.6, 17.7, 1.6, 23.7]);
  await one('16-wardrobe', [22.9, 1.5, 19.6, 21.8, 1.0, 17.2], [22, 1.5, 19.4, 21.8, 1.2, 17.2]); await one('17-table', [17.0, 1.5, 21.8, 17.8, 0.8, 18.8], [17.2, 1.2, 21.4, 17.5, 0.7, 19.6]);
  await one('18-rail', [20.9, 4.5, 20.9, 22.6, 3.2, 18.8], [21.6, 4.3, 20.8, 22.6, 3.6, 19.45]); await one('19-hedge', [17.2, 1.6, 24.6, 18, 0.7, 26.8], [17.5, 1.4, 24.8, 17.6, 1.0, 26.8]);
};
const house = async ({ T, shot }) => {
  const r = await T(() => { const { level: l } = window.T, best = k => l.rooms.filter(r => r.storey === k).map(r => { let n = 0, x = 0, z = 0; for (let i = 0; i < 6400; i++) if (l.roomId[i + k * 6400] === r.id) { n++; x += i % 80; z += (i / 80) | 0; } return [n, x / n / 2 + 0.25, z / n / 2 + 0.25]; }).sort((a, b) => b[0] - a[0])[0]; return [best(0), best(l.storeys - 1), l.storeys - 1]; }), [a, b, k] = r;
  await T(([x, z]) => { const t = window.T; t.look(x + 1.4, 1.6, z + 1.6, x - 3, 1.5, z - 3); t.slam(x, z, 0); t.run(11); }, [a[1], a[2]]); await shot('20-house-inside');
  await T(([x, z, k]) => { const t = window.T; t.look(x + 1, k * 3 + 1.6, z + 1, x - 3, k * 3 + 1.2, z - 3); t.slam(x, z, k); t.run(11); }, [b[1], b[2], k]); await shot('21-house-upstairs');
  await T(([x, z]) => { const t = window.T; t.look(x - 10, 8, z + 12, x, 3, z); t.run(3); }, [a[1], a[2]]); await shot('22-house-outside'); console.log(JSON.stringify(await T(() => window.T.wreck.stats)));
};
module.exports = async o => ({ walls, slam, things, house })[process.env.PART ?? 'walls'](o);
