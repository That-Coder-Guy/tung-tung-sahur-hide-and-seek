// How long the slam takes on the main thread, processor slowed down four times: node tests/wreck/shot.cjs x tests/wreck/speed.cjs "q=low&seed=9" 640 360
module.exports = async ({ T, p }) => {
  const cdp = await p.context().newCDPSession(p);
  await T(() => { const { level: l } = window.T, best = k => l.rooms.filter(r => r.storey === k).map(r => { let n = 0, x = 0, z = 0; for (let i = 0; i < 6400; i++) if (l.roomId[i + k * 6400] === r.id) { n++; x += i % 80; z += (i / 80) | 0; } return [n, x / n / 2 + 0.25, z / n / 2 + 0.25]; }).sort((a, b) => b[0] - a[0])[0]; const [, x, z] = best(0); window.at = [x, z]; window.T.look(x + 1.4, 1.6, z + 1.6, x - 3, 1.5, z - 3); window.T.wreck.warmUp(300); window.T.run(0.5); window.T.render(); });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: +(process.env.RATE ?? 4) });
  const r = await T(async () => {
    const t = window.T, frame = () => new Promise(f => requestAnimationFrame(f)); t.ticks.length = 0; t.slam(...window.at, 0); const all = [];
    for (let i = 0; i < 150; i++) { t.run(1 / 61); all.push([t.ticks.at(-1), t.parts?.slice() ?? []]); if (i % 10 === 0) await frame(); }
    return all;
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); const ms = r.map(q => q[0]).sort((a, b) => b - a), worst = r.map((q, i) => [i, ...[q[0], ...q[1]].map(v => +v.toFixed(1))]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log('worst ms', ms.slice(0, 6).map(v => v.toFixed(1)).join(' '), 'median', ms[75].toFixed(1), 'frames over 50 ms', ms.filter(v => v > 50).length); console.log('frame, all, ruin, change, update', JSON.stringify(worst)); console.log(JSON.stringify(await T(() => window.T.wreck.stats)));
};
