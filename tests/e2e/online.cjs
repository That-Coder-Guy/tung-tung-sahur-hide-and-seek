// Online play, end to end: several real clients in Chromium, moved through the real input object, against the real server
// or a mock of claude.ai's `room` with latency and loss. Not part of `npm test`, because it needs Playwright:
//   NODE_PATH=<where playwright is installed> node tests/e2e/online.cjs [scenario ...]
// Scenarios (each well under a minute, all of them if none is named): see the headings below. Environment: PORT (default
// 3924), SHOTS=<folder> to also save screenshots.
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, sleep, until, serveArtifact, spawnGameServer, openBrowser, openClient, openCrowd, look, inGame, see, act, press, fly, photo } = require('./harness.cjs');

const PORT = Number(process.env.PORT ?? 3924), BAD_ROOM = { latency: [80, 250], drop: 0.05 };
const started = Date.now();
const log = (...text) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)}  `, ...text);
const shot = (page, name) => (process.env.SHOTS ? photo(page, path.join(process.env.SHOTS, `${name}.png`)) : null);

// ---- steps shared by the scenarios --------------------------------------------------------

/** Real fingers on this page, or the mouse: tap, drag, and single fingers that stay down. Points are [x, y]. */
async function fingers(context, page, touch) {
  if (!touch) {
    const { mouse } = page;
    return { tap: async ([x, y]) => { await mouse.move(x, y); await mouse.down(); await sleep(60); await mouse.up(); }, drag: async ([x, y], [u, v]) => { await mouse.move(x, y); await mouse.down(); await mouse.move(u, v, { steps: 6 }); await mouse.up(); }, down: async (id, [x, y]) => { await mouse.move(x, y); await mouse.down(); }, up: () => mouse.up() };
  }
  const cdp = await context.newCDPSession(page), down = new Map(), send = (type, list = down) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...list].map(([id, [x, y]]) => ({ id, x, y })) });
  const hand = {
    down: async (id, at) => { down.set(id, at); await send('touchStart'); },
    move: async (id, at) => { const [x, y] = down.get(id); for (let k = 1; k <= 4; k++) { down.set(id, [x + (at[0] - x) * k / 4, y + (at[1] - y) * k / 4]); await send('touchMove'); await sleep(16); } },
    up: async id => { const at = down.get(id); down.delete(id); await send('touchEnd', [[id, at]]); },          // touchEnd names the fingers that lift
    tap: async at => { await hand.down(2, at); await sleep(60); await hand.up(2); },
    drag: async (from, to) => { await hand.down(2, from); await hand.move(2, to); await hand.up(2); },
  };
  return hand;
}

/** Runs in the page. Where on the screen this thing can be tapped, on its sign or itself: [x, y], or null while it cannot be seen. Checked with the very test the game uses. */
function onScreen([kind, id, on]) {
  const g = window.__tung.game, { tap } = g, v = g.point;
  const px = p => { v.set(p.x, p.y, p.z).project(g.camera); return v.z > 1 ? null : [(v.x + 1) / 2 * g.w, (1 - v.y) / 2 * g.h]; }, inside = q => q && q[0] > 30 && q[1] > 60 && q[0] < g.w - 30 && q[1] < g.h - 30;
  if (kind === 'wall') { const { x, y, z, along } = window.__wallAt; return [0, 0.3, -0.3, 0.6, -0.6].map(s => px({ x: x + (along ? s : 0), y, z: z + (along ? 0 : s) })).find(q => inside(q) && q[0] > g.w * 0.37) ?? null; }         // walls only where no thumb rests
  if (g.me.role === 'seeker') { const d = g.level.doors[id], at = px({ x: d.x, y: d.y + 1.1, z: d.z }); return inside(at) ? at : null; }
  const thing = tap.things.find(c => c.kind === kind && (id === null || c.id === id));
  if (on === 'sign') { const s = tap.shown.find(q => q.thing.key === thing?.key); return s ? [s.x, s.y] : null; }
  if (!thing) return null;
  const { hit } = thing, at = [];
  for (const fx of [0.5, 0.25, 0.75]) for (const fy of [0.5, 0.8, 0.25]) for (const fz of [0.5, 0.25, 0.75]) at.push(px({ x: hit.x0 + (hit.x1 - hit.x0) * fx, y: hit.y0 + (hit.y1 - hit.y0) * fy, z: hit.z0 + (hit.z1 - hit.z0) * fz }));
  return at.find(q => { if (!inside(q) || document.elementFromPoint(...q)?.id !== 'view') return false; const f = { x: q[0], y: q[1], mouse: !g.input.touch, half: 'look' }; const { shown } = tap; tap.shown = []; tap.finger(f); tap.shown = shown; return f.pick.thing?.key === thing.key; }) ?? null;
}

/** Runs in the page, for the rules in it: puts this player before a piece of furniture (hides: one to hide in), a shut door or an inside wall, looking at it. */
async function standAt({ what, hides = false, not = -1 }) {
  const at = file => import(new URL(`js/${file}.js`, document.baseURI).href), { getBoxes } = await at('shared/arms'), { overlaps, raycast } = await at('shared/physics'), { thingsWithin } = await at('ui/target');
  const { game: g } = window.__tung, { sim } = window.__tung.session.transport.runner, me = sim.players.find(p => !p.bot), { world } = sim, big = me.role === 'seeker', used = window.__used ??= new Set();
  const free = (x, y, z) => !overlaps(world, x, y + 0.05, z, big ? 0.5 : 0.35, big ? 2.1 : 1.2);
  const go = (x, y, z, yaw) => { sim.place(me, x, y, z, yaw); setTimeout(() => Object.assign(window.__tung.input, { yaw, pitch: -0.15 }), 150); window.__again = () => go(x, y, z, yaw); };
  if (what === 'box') for (const b of getBoxes(sim.level).filter(q => (q.spot >= 0) === hides && !sim.opened[q.index])) for (let k = 0; k < 32; k++) {
    const r = 0.9 + (k >> 3) * 0.2, x = b.x + Math.cos(k * Math.PI / 4) * r, z = b.z + Math.sin(k * Math.PI / 4) * r, yaw = Math.atan2(x - b.x, z - b.z);
    if (!free(x, b.y, z)) continue;
    const list = thingsWithin(world, sim.snapshot(), { x, y: b.y, z }, yaw, [], { me, t: sim.t });
    if (list.length !== 1 || list[0].kind !== 'box' || list[0].id !== b.index || !!list[0].hide !== hides) continue;          // where E means nothing but this
    go(x, b.y, z, yaw);
    return { id: b.index, type: b.type, spot: b.spot };
  }
  if (what === 'door') for (const o of g.openings.filter(q => q.door >= 0 && !world.boards[q.index] && !world.doors[q.door] && !used.has(q.door) && !world.ruin.isGone(q.piece))) for (const side of [1.2, -1.2]) {
    const x = o.x + (o.axis === 'x' ? 0 : side), z = o.z + (o.axis === 'x' ? side : 0), yaw = Math.atan2(x - o.x, z - o.z);
    if (!free(x, o.y, z)) continue;
    const list = thingsWithin(world, sim.snapshot(), { x, y: o.y, z }, yaw, [], { me: { ...me, found: true }, t: sim.t });
    if (list[0]?.kind !== 'door' || (!big && !list.some(c => c.kind === 'plank' && c.id === o.index))) continue;
    used.add(o.door); go(x, o.y, z, yaw);
    return { id: o.door };
  }
  if (what === 'wall') for (const p of world.ruin.pieces.filter(q => q.kind === 'wall' && q.core === 'stud' && q.id !== not && !world.ruin.ver[q.id])) for (const side of [0.95, -0.95]) {
    const along = p.axis === 'x', y = p.storey * 3, x = p.x + (along ? 0 : side), z = p.z + (along ? side : 0), yaw = Math.atan2(x - p.x, z - p.z);
    if (!free(x, y, z) || [-0.4, 0, 0.4].some(s => [0.6, 1.3, 1.7].some(up => raycast(world, x, y + up, z, -Math.sin(yaw + s), 0, -Math.cos(yaw + s), 2)?.solid.brk !== p.id)) || !raycast(world, x, y + 1, z, 0, -1, 0, 1.2)) continue;
    window.__wallAt = { x: p.x, y: y + 1.5, z: p.z, along }; go(x, y, z, yaw);
    return { id: p.id };
  }
  throw new Error(`nowhere to stand before a ${what}`);
}

async function create(page) {
  await page.game.click('#btn-create:enabled', { timeout: 10000 });
  return (await inGame(page)).code;
}
async function joinByCode(page, code) {
  await page.game.fill('#code', code);
  await page.game.click('#btn-join:enabled', { timeout: 10000 });
  return inGame(page);
}
/** The leader sets the rules and starts; resolves when everybody has the new house on screen. */
async function begin(pages, leader, settings) {
  await act(leader, 'settings', { hideSec: 10, seekSec: 60, bots: 0, ...settings });
  await see(leader, v => v.phase === 'lobby', 3000, 'the lobby');
  await sleep(400);
  await leader.game.click('#btn-start');
  return Promise.all(pages.map(p => see(p, v => v.phase === 'hiding' && v.level === v.seed && v.screen === 'game', 15000, 'the round to start')));
}
/** Waits until all pages (and `truth`, the host's own list of blows) agree on everything that is broken, in state and in collision world. */
async function agree(pages, truth, what) {
  let views;
  await until(async () => {
    views = await Promise.all(pages.map(look));
    const [a] = views;
    return views.every(v => v.log === a.log && v.world === a.log && v.ruin === a.ruin && v.boards === a.boards && v.worldBoards === a.boards && v.doors === a.doors && v.snapDoors === a.snapDoors && v.seed === a.seed && v.level === a.seed)
      && (!truth || truth() === a.log);
  }, 6000, `everybody to agree on ${what}`).catch(err => { log(views.map(v => [v.seed, v.level, v.damage.replace(/0/g, '').length, v.world.replace(/0/g, '').length, v.doors, v.snapDoors, v.boards, v.worldBoards].join(' '))); throw err; });
  const broken = [...views[0].damage].filter(d => d === '2').length;
  log(`${what}: ${pages.length} pages agree, ${broken} of ${views[0].damage.length} pieces gone, ${views[0].damage.replace(/[02]/g, '').length} hurt, doors ${views[0].doors}, boards ${views[0].boards}`);
  return broken;
}
const noErrors = pages => { for (const p of pages) assert.deepEqual(p.errors, [], `${p.name} reported errors`); };
const by = (v, id) => v.players.find(p => p.id === id);

/** Runs fn(sim) inside the page that hosts a room, for things that would take too long to play out. */
const rules = (host, fn) => host.game.evaluate(`(${fn})(window.__tung.session.transport.runner.sim)`);
const endPhase = host => rules(host, sim => { sim.phaseEnd = sim.t + 200; });
/** Doors on the ground floor by distance from this player: [{ index, x, z, side: [point on one side, point on the other] }]. */
const openings = page => page.game.evaluate(() => {
  const g = window.__tung.game, a = g.actor, free = p => g.level.walkable[Math.floor(p.x * 2) + Math.floor(p.z * 2) * g.level.size];
  return g.openings.map(({ index, piece, kind, x, z, axis }) => ({ index, piece, kind, x, z, side: [-1, 1].map(s => (axis === 'x' ? { x, z: z + s } : { x: x + s, z })), d: Math.hypot(x - a.x, z - a.z) }))
    .filter(o => o.kind === 'door' && !g.level.doors.find(d => d.x === o.x && d.z === o.z).storey && o.side.every(free)).sort((p, q) => p.d - q.d);
});
/** Walks to a point and looks at another, with the real input. */
async function goTo(page, to, at, ms = 14000) {
  await fly(page, 'go', to);
  await see(page, v => Math.hypot(v.me.x - to.x, v.me.z - to.z) < 0.6, ms, `to arrive at ${to.x}, ${to.z}`);
  await fly(page, 'idle');
  await page.game.evaluate(({ x, z }) => { const { input, game: { actor: a } } = window.__tung; input.yaw = Math.atan2(a.x - x, a.z - z); }, at);
}
/** What stands in an opening on this page: { solid: kind of the body that blocks it, planks: how many are drawn in all }. */
const shows = (page, o) => page.game.evaluate(async ({ x, z }) => {
  const { overlaps } = await import(new URL('js/shared/physics.js', document.baseURI).href), { game: g } = window.__tung;
  let planks = 0;
  g.view.group.traverse(m => { if (m.parent?.name === 'boards' && m.visible) planks += m.count; });
  return { solid: overlaps(g.world, x, 0, z, 0.27, 1.2)?.kind ?? null, planks };
}, o);
async function allShow(pages, o, boarded, what) {
  let seen;
  await until(async () => (seen = await Promise.all(pages.map(p => shows(p, o)))).every(s => (s.solid === 'boards') === boarded && (s.planks > 0 || !boarded)), 5000, what).catch(err => { log(JSON.stringify(seen)); throw err; });
  log(`${what}: ${pages.map((p, i) => `${p.name} ${seen[i].solid ?? 'free'}/${seen[i].planks} planks`).join(', ')}`);
}

/** Exactly one of the pages hosts and all follow it. @returns [page, what it sees] */
const oneHost = (pages, ms = 15000) => until(async () => {
  const views = await Promise.all(pages.map(look)), hosts = views.filter(v => v.host && v.status === 'online');
  return hosts.length === 1 && views.every(v => v.term === hosts[0].term && v.status === 'online') && [pages[views.indexOf(hosts[0])], hosts[0]];
}, ms, 'one host');
/** The page of the player who may start, once all pages are in one game. It may take a while if that was somebody who has just vanished. */
async function leaderOf(pages) {
  await oneHost(pages);
  return until(async () => {
    for (const p of pages) if (await p.game.evaluate(() => window.__tung.session.snapshot.leaderId === window.__tung.session.selfId)) return p;
  }, 15000, 'a leader who is still here');
}
/** Nobody may come near the limits of the presence API. */
async function budget(pages) {
  for (const p of pages) {
    const { largest, perSecond, rejected } = await p.game.evaluate(() => window.__mockRoom.stats);
    const hosting = await p.game.evaluate(() => window.pilot.hosting);
    log(`${p.name}: presence at most ${largest} bytes, ${perSecond} calls a second, ${rejected} rejected${hosting && `; hosted from + to -:${hosting}`}`);
    assert.ok(largest < 4096 && perSecond < 30 && rejected === 0);
  }
}

// ---- scenarios ----------------------------------------------------------------------------

const scenarios = {
  /** Practice: the lobby texts, losing the graphics, a real knock answered twice, ending a round, a double click on Skip. */
  async 'practice'({ context }) {
    const web = await spawnGameServer(PORT);
    try {
      const ann = await openClient(context, web.url, { name: 'Ann' }), S = () => ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner; return { t: sim.t, phase: sim.phase, round: sim.round }; });
      await ann.click('#btn-practice');
      await inGame(ann);
      await ann.click('#btn-rules');
      const texts = () => ann.evaluate(() => [document.getElementById('lobby-hint').textContent, document.getElementById('out-rounds').textContent]);
      assert.deepEqual(await texts(), ['You and a bot take turns as Tung Tung.', 'One as each role']);
      await ann.click('#set-mode button[value=bot]');
      await until(async () => (await texts())[1] === 'Two rounds', 2000, 'the rules to follow the bot');
      assert.match((await texts())[0], /You defend the house/);
      await ann.click('#btn-start');
      await see(ann, v => v.phase === 'hiding' && v.screen === 'game' && v.level === v.seed, 8000, 'the round');
      await until(() => ann.evaluate(() => window.__tung.input.enabled), 8000, 'the picture');
      // the graphics go away for a while: nothing may happen meanwhile
      await ann.evaluate(() => { window.lose = document.getElementById('view').getContext('webgl2').getExtension('WEBGL_lose_context'); window.lose.loseContext(); });
      await sleep(400);
      const lost = await S();
      await sleep(1500);
      assert.equal((await S()).t, lost.t, 'the game stands still');
      await ann.evaluate(() => window.lose.restoreContext());
      await until(() => ann.evaluate(() => window.__tung.input.enabled), 20000, 'the picture to come back');
      const back = await S();
      assert.ok(back.t - lost.t < 600, `${back.t - lost.t} ms passed behind the loading screen`);
      await until(async () => (await S()).t > back.t + 300, 3000, 'the game to go on');
      log('graphics lost and restored without losing time');
      // Sahur knocks while Ann sits in a hiding place; she presses E twice, with the real key
      await ann.evaluate(() => {
        const { sim } = window.__tung.session.transport.runner, me = sim.players.find(p => !p.bot), spot = sim.level.spots.find(s => s.type === 'wardrobe' && !s.storey) ?? sim.level.spots.find(s => !s.storey);
        sim.startSwing = sim.startSlam = () => {};
        me.spot = spot.id; sim.place(me, spot.x, 0, spot.z); sim.phaseEnd = sim.t + 100;
        const { fx } = window.__tung.game, words = window.words = [], real = fx.text.bind(fx);
        fx.text = (...a) => { words.push(a[3]); real(...a); };
      });
      await see(ann, v => v.phase === 'seeking' && v.me.spot >= 0, 5000, 'to be hidden');
      await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner, me = sim.players.find(p => !p.bot); sim.place(sim.seeker, me.x + 4, 0, me.z); sim.seeker.callReadyAt = 0; sim.startCall(sim.seeker); sim.startCall = () => {}; });
      await ann.waitForFunction(() => document.querySelector('.callout:not([hidden], .wait) strong')?.textContent === 'Answer now!', null, { polling: 30 });
      await ann.keyboard.press('e'); await sleep(180); await ann.keyboard.press('e'); await sleep(700);
      assert.ok((await look(ann)).me.spot >= 0, 'still hidden');
      assert.equal((await ann.evaluate(() => window.words)).length, 3, 'three knocks, three bursts');
      log('answered twice, still hidden, three bursts');
      // caught: Enter ends the round; twice in a row it must not eat the results as well
      await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner, me = sim.players.find(p => !p.bot); me.spot = -1; Object.assign(me, { status: 'caught', caughtAt: sim.t - 4000 }); });
      await ann.waitForSelector('.spectate .plank:visible');
      await shot(ann, 'practice-watching');
      await ann.keyboard.press('Enter'); await sleep(150); await ann.keyboard.press('Enter');
      await see(ann, v => v.phase === 'results', 3000, 'the results');
      await ann.waitForSelector('.board .foot button:visible');
      assert.equal((await S()).phase, 'results');
      await ann.evaluate(() => { window.__tung.session.transport.runner.sim.results.final = true; });
      await ann.evaluate(() => document.exitPointerLock());        // as Esc does; with the pointer locked it is Enter
      await ann.dblclick('.board .foot button');
      await see(ann, v => v.phase === 'lobby', 4000, 'the lobby');
      await sleep(1000);
      assert.equal((await S()).phase, 'lobby', 'a double click on Skip starts nothing');
      noErrors([ann]);
    } finally { await web.stop(); }
  },

  /** The arsenal, by pointing at things: with fingers on a phone, with a mouse that cannot be locked, and with keys and a locked mouse: search, hide, doors, planks, traps, shoot. */
  async 'practice-arms'({ context }) {
    const web = await spawnGameServer(PORT);
    try {
      for (const who of ['phone', 'loose', 'desk']) {
        const touch = who === 'phone', points = who !== 'desk', own = await context.browser().newContext({ viewport: touch ? { width: 844, height: 390 } : { width: 960, height: 540 }, hasTouch: touch, isMobile: touch });
        const ann = await openClient(own, web.url, { name: 'Ann' }), hand = await fingers(own, ann, touch);
        /** What the host knows. */
        const host = () => ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner, me = sim.players.find(p => !p.bot); return { bag: me.bag, found: me.found, spot: me.spot, planks: me.planks, job: me.job, open: sim.opened.filter(Boolean).length, traps: sim.things.filter(d => d.mode === 1).length, hp: sim.wood.hp, boards: sim.world.boards.filter(Boolean).length }; });
        const shows = (test, what, arg) => until(() => ann.evaluate(test, arg), 4000, `${who}: ${what}`);
        const offered = (kind, id) => shows(([k, i]) => window.__tung.game.tap.things.some(c => c.kind === k && (i === null || c.id === i)), `the ${kind} to be offered`, [kind, id ?? null]);
        /** What the key does, or a tap on the sign, or on the thing itself. */
        const tapThing = async (kind, id, on = 'thing') => {
          await offered(kind, id);
          let was = null;                                        // once the camera has come to rest
          await hand.tap(await until(async () => { const at = await ann.evaluate(onScreen, [kind, id ?? null, on]), same = at && was && Math.hypot(at[0] - was[0], at[1] - was[1]) < 3; was = at; return same && at; }, 4000, `${who}: the ${kind} in the picture`));
        };
        await ann.evaluate(() => { document.exitPointerLock?.(); });
        if (who === 'loose') await ann.evaluate(() => { window.__tung.input.lockRefused = true; });
        if (touch) await ann.tap('#btn-practice'); else await ann.click('#btn-practice');
        await inGame(ann);
        await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner; Object.assign(sim.settings, { hideSec: 60, seekerMode: 'bot' }); });
        await ann.click('#btn-start');
        await see(ann, v => v.phase === 'hiding' && v.screen === 'game' && v.level === v.seed, 15000, 'the round');
        await until(() => ann.evaluate(() => window.__tung.input.enabled), 15000, 'the picture');
        if (who === 'desk') { await ann.mouse.click(480, 200); await until(() => ann.evaluate(() => !!document.pointerLockElement), 3000, 'the mouse'); await sleep(300); }
        await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner; sim.runBots = () => {}; window.__tung.input.press('skip'); });

        // a chest of drawers, a bed: one tap (or E) searches by itself, a second one hides
        for (const hides of [false, true]) {
          const box = await ann.evaluate(standAt, { what: 'box', hides });
          await offered('box', box.id); await sleep(500);
          if (points) await tapThing('box', box.id, hides ? 'thing' : 'sign'); else await ann.keyboard.press('e');
          await until(async () => (await host()).job === 1, 3000, `${who}: to search the ${box.type}`);
          await until(async () => (await host()).open === (hides ? 2 : 1), 5000, `${who}: the ${box.type} to be searched with one tap`);
          await shows(() => document.querySelector('.find strong'), 'the card of what was found');
          log(who, box.type, JSON.stringify((await host()).bag), await ann.textContent('.find strong'));
          if (!hides) continue;
          await sleep(500);
          if (points) await tapThing('box', box.id); else await ann.keyboard.press('e');
          await until(async () => (await host()).spot === box.spot, 3000, `${who}: to hide in the ${box.type} with the second tap`);
          await sleep(900);
          if (points) {                                          // looking around keeps him in, and so does a tap; the sign gets him out
            await hand.drag([600, 200], [500, 220]); await hand.tap([600, 150]); await sleep(400);
            assert.equal((await host()).spot, box.spot, 'still in there');
            await shot(ann, `arms-${who}-hidden`);
            await hand.tap(await ann.evaluate(() => { const r = document.querySelector('.sign.s-out > i').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
          } else await ann.keyboard.press('e');
          await until(async () => (await host()).spot < 0, 3000, `${who}: to get out`);
          if (touch) {                                           // in again, and out by pushing the stick
            await sleep(3200); await ann.evaluate(() => window.__again()); await sleep(500); await tapThing('box', box.id);
            await until(async () => (await host()).spot === box.spot, 3000, 'to hide again'); await sleep(900);
            await hand.down(1, [120, 260]); await hand.move(1, [120, 180]); await until(async () => (await host()).spot < 0, 3000, 'to be pushed out'); await hand.up(1);
          }
        }

        // a door, on the phone with the second finger while the first one walks; then planks
        const door = await ann.evaluate(standAt, { what: 'door' });
        await offered('door', door.id); await sleep(500);
        if (touch) { await hand.down(1, [120, 260]); await hand.move(1, [120, 225]); await tapThing('door', door.id, 'sign'); await until(() => ann.evaluate(id => window.__tung.session.transport.runner.sim.world.doors[id], door.id), 3000, 'the door to open while he walks'); await hand.up(1); }
        else { if (points) await tapThing('door', door.id); else await ann.keyboard.press('e'); await until(() => ann.evaluate(id => window.__tung.session.transport.runner.sim.world.doors[id], door.id), 3000, `${who}: the door to open`); }
        await ann.evaluate(standAt, { what: 'door' }); await sleep(700);
        const { planks, boards } = await host();
        await offered('plank');
        if (points) await tapThing('plank', null, 'sign'); else await ann.keyboard.press('b');
        await until(async () => { const h = await host(); return h.boards === boards + 1 && h.planks === planks - 1; }, 6000, `${who}: the planks to be up after one tap`);

        // two things to work with, on open ground with Tung Tung in front
        await ann.evaluate(async () => {
          const { overlaps, raycast } = await import(new URL('js/shared/physics.js', document.baseURI).href), { placeTrap } = await import(new URL('js/shared/ballistics.js', document.baseURI).href), { thingsWithin } = await import(new URL('js/ui/target.js', document.baseURI).href), { sim } = window.__tung.session.transport.runner, { world } = window.__tung.game, me = sim.players.find(p => !p.bot);
          for (let i = 0; i < 40000; i++) {
            const x = 3 + Math.random() * 34, z = 3 + Math.random() * 34, yaw = Math.floor(Math.random() * 8) * Math.PI / 4, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
            if (overlaps(world, x, 0.05, z, 0.8, 1.4) || overlaps(world, x + fx * 6, 0.05, z + fz * 6, 0.8, 2.2) || raycast(world, x, 1.8, z, -fx, 0, -fz, 2.5)) continue;
            if ([0.4, 1.2, 1.8].some(h => [-0.5, 0, 0.5].some(s => raycast(world, x + fz * s, h, z - fx * s, fx, 0, fz, 7))) || !placeTrap(world, sim, { x, y: 0, z }, yaw, 5).ok || thingsWithin(world, sim.snapshot(), { x, y: 0, z }, yaw, [], { me, t: sim.t }).length) continue;
            sim.place(me, x, 0, z, yaw); sim.place(sim.seeker, x + fx * 6, 0, z + fz * 6, yaw + Math.PI); me.bag = [[1, 9], [5, 1]]; sim.things = [];
            setTimeout(() => Object.assign(window.__tung.input, { yaw, pitch: 0 }), 150);
            return;
          }
          throw new Error('no open ground');
        });
        await shows(() => window.__tung.game.arsenal.hand === 1, 'the pistol'); await sleep(500);
        const him = () => ann.evaluate(() => { const g = window.__tung.game, f = g.fight.foe(g.session.snapshot, g.now), v = g.point.set(f.x, f.y + 1.2, f.z).project(g.camera); return [(v.x + 1) / 2 * g.w, (1 - v.y) / 2 * g.h]; });
        const floor = () => ann.evaluate(() => { const g = window.__tung.game, a = g.actor, y = g.input.yaw, v = g.point.set(a.x - Math.sin(y) * 1.6, a.y, a.z - Math.cos(y) * 1.6).project(g.camera); return [(v.x + 1) / 2 * g.w, (1 - v.y) / 2 * g.h]; });
        const click = async () => { await ann.mouse.down(); await sleep(60); await ann.mouse.up(); };
        const swap = async () => { if (touch) await hand.tap(await ann.evaluate(() => { const r = document.querySelector('.ability.use').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })); else await ann.keyboard.press('x'); };
        if (points) await hand.tap(await him()); else await click();
        await sleep(300);
        assert.equal((await host()).bag[0][1], 9, 'not before he comes');
        await swap();
        await shows(() => window.__tung.game.arsenal.hand === 5, 'the trap in the hand'); await sleep(300);
        await shot(ann, `arms-${who}-place`);
        if (points) await hand.tap(await floor()); else await click();
        await until(async () => { const h = await host(); return h.traps === 1 && h.bag[0][0] === 1 && !h.bag[1][0]; }, 3000, `${who}: the trap to stand`);
        await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner, me = sim.players.find(p => !p.bot), { yaw } = window.__tung.input; sim.things = []; me.bag = [[1, 9], [2, 1]]; sim.defence.lay(8, 1, { x: me.x - Math.sin(yaw) * 0.9, y: me.y, z: me.z - Math.cos(yaw) * 0.9 }); });
        await offered('take');
        if (points) await tapThing('take', null); else await ann.keyboard.press('e');
        await until(async () => (await host()).bag[0][0] === 8, 3000, `${who}: to swap it for what lies there`);
        await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner, me = sim.players.find(p => !p.bot); sim.things = []; me.bag = [[1, 9], [0, 0]]; sim.phaseEnd = sim.t + 50; });
        await see(ann, v => v.phase === 'seeking', 4000, 'seeking');
        await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner; sim.wood.guardUntil = 0; });
        await shows(() => { const g = window.__tung.game; return g.arsenal.hand === 1 && g.tap.state(g.tap.view())?.foe; }, 'Tung Tung in sight'); await sleep(300);
        if (!points) for (let i = 0; i < 4; i++) {               // the cross on his chest, as seen over the shoulder
          await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner, { x, y, z } = sim.seeker, c = window.__tung.game.camera.position; Object.assign(window.__tung.input, { yaw: Math.atan2(c.x - x, c.z - z), pitch: Math.atan2(y + 1.2 - c.y, Math.hypot(x - c.x, z - c.z)) }); });
          await sleep(150);
        }
        const before = await host();
        if (points) await hand.tap(await him()); else await click();
        await until(async () => (await host()).bag[0][1] === 8, 3000, `${who}: one shot`); await sleep(500);
        assert.equal((await host()).bag[0][1], 8, 'one tap, one shot');
        if (touch) { await hand.tap([150, 120]); await sleep(300); assert.equal((await host()).bag[0][1], 8, 'a tap on nothing where the thumb walks does nothing'); }
        if (points) { await hand.down(2, await him()); await sleep(1000); await hand.up(2); } else { await ann.mouse.down(); await sleep(1000); await ann.mouse.up(); }
        await sleep(300);
        const after = await host();
        log(who, `held for 1 s: ${8 - after.bag[0][1]} shots, wood ${before.hp} -> ${after.hp}`);
        assert.ok(after.bag[0][1] <= 6 && after.hp < before.hp, 'held it goes on shooting, and he feels it');
        assert.deepEqual(await ann.evaluate(() => window.__tung.game.arsenal.bagNow), after.bag, 'the screen shows what the host counts');
        await shot(ann, `arms-${who}-shoot`);
        noErrors([ann]);
        await own.close();
      }
    } finally { await web.stop(); }
  },

  /** Tung Tung by pointing, with fingers and with a mouse that cannot be locked: a kid behind his back, a door, a wall with one tap, stopping by walking off. */
  async 'practice-bat'({ context }) {
    const web = await spawnGameServer(PORT);
    try {
      for (const who of ['phone', 'loose']) {
        const touch = who === 'phone', own = await context.browser().newContext({ viewport: touch ? { width: 844, height: 390 } : { width: 960, height: 540 }, hasTouch: touch, isMobile: touch });
        const ann = await openClient(own, web.url, { name: 'Ann' }), hand = await fingers(own, ann, touch);
        if (!touch) await ann.evaluate(() => { window.__tung.input.lockRefused = true; });
        if (touch) await ann.tap('#btn-practice'); else await ann.click('#btn-practice');
        await inGame(ann);
        await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner; Object.assign(sim.settings, { hideSec: 10, seekSec: 400, seekerMode: 'random' }); sim.chooseSeeker = () => sim.humans[0]; sim.runBots = () => {}; });
        await ann.click('#btn-start');
        await see(ann, v => v.phase === 'hiding' && v.screen === 'game' && v.level === v.seed, 15000, 'the round');
        await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner; sim.phaseEnd = sim.t + 50; for (const p of sim.players) if (p.bot) sim.place(p, 1.5, 0, 1.5); });
        await see(ann, v => v.phase === 'seeking' && v.me.role === 'seeker', 5000, 'to be let out'); await sleep(900);
        const place = (what, arg) => ann.evaluate(standAt, { what, ...arg });
        // the way through a wall inside the house, by one tap on it
        const wall = await place('wall'); await sleep(900);
        await shot(ann, `bat-${who}-wall`);
        const from = Date.now();
        await hand.tap(await ann.evaluate(onScreen, ['wall', wall.id, 'thing']));
        await until(() => ann.evaluate(() => !!window.__tung.game.tap.smack), 1500, `${who}: to go on by himself`);
        await until(() => ann.evaluate(() => /to go/.test(document.querySelector('#hud').textContent)), 4000, `${who}: the ring to count`);
        await until(() => ann.evaluate(id => window.__tung.session.transport.runner.sim.world.ruin.ver[id] > 0 && !window.__tung.game.tap.smack, wall.id), 25000, `${who}: a hole after one tap`);
        const opened = (Date.now() - from) / 1000, sent = await ann.evaluate(() => window.__tung.session.transport.runner.sim.seeker.swingAt);
        await sleep(900);
        assert.equal(await ann.evaluate(() => window.__tung.session.transport.runner.sim.seeker.swingAt), sent, 'and then he stops');
        log(who, `a wall inside: open after ${opened.toFixed(1)} s with one tap`);
        // once more, and off he walks
        const next = await place('wall', { not: wall.id }); await sleep(900);
        await hand.tap(await ann.evaluate(onScreen, ['wall', next.id, 'thing']));
        await until(() => ann.evaluate(() => !!window.__tung.game.tap.smack), 1500, `${who}: to go on again`);
        await fly(ann, 'hands'); await ann.evaluate(() => window.__tung.input.setMove(0, -1)); await until(() => ann.evaluate(() => !window.__tung.game.tap.smack), 1500, `${who}: to stop when he walks`); await ann.evaluate(() => window.__tung.input.setMove(0, 0));
        // a door with one tap
        const door = await place('door'); await sleep(900);
        await hand.tap(await until(() => ann.evaluate(onScreen, ['door', door.id, 'thing']), 3000, 'the door in the picture'));
        await until(() => ann.evaluate(id => { const g = window.__tung.session.transport.runner.sim; return g.world.doors[id] || g.world.ruin.isGone(window.__tung.game.doorPiece.get(id)); }, door.id), 4000, `${who}: the door out of the way`);
        // a kid behind him: tapped anywhere
        await sleep(900);
        await ann.evaluate(() => { const { sim } = window.__tung.session.transport.runner, kid = sim.players.find(p => p.role === 'hider'), me = sim.seeker, yaw = window.__tung.input.yaw; for (const d of [1.3, 1.1, 0.9]) sim.place(kid, me.x + Math.sin(yaw) * d, me.y, me.z + Math.cos(yaw) * d); window.__kid = kid.id; });
        await until(() => ann.evaluate(() => { const g = window.__tung.game; return !!g.tap.state(g.tap.view())?.near; }), 3000, `${who}: the kid to be near`);
        await hand.tap([touch ? 600 : 480, 130]);
        await until(() => ann.evaluate(() => window.__tung.session.transport.runner.sim.players.find(p => p.id === window.__kid).status === 'caught'), 3000, `${who}: the kid behind his back to go to bed`);
        log(who, 'a kid behind his back: caught with a tap anywhere');
        noErrors([ann]);
        await own.close();
      }
    } finally { await web.stop(); }
  },

  /** Practice as players get it, with the rules in a worker: on a server and in a sandboxed frame; pause, both roles, and the worker dying. */
  async 'practice-worker'({ context }) {
    const web = await serveArtifact(PORT);
    try {
      for (const framed of [false, true]) {
        const ann = await openClient(context, web.url, { name: framed ? 'Framed' : 'Ann', framed, worker: true });
        await ann.game.click('#btn-practice');
        await inGame(ann);
        const where = await ann.game.evaluate(() => { const { runner } = window.__tung.session.transport; return [!!runner.worker, !!runner.sim]; });
        log(`${ann.name}: ${where[0] ? 'in a worker' : 'in the page'}`);
        assert.deepEqual(where, [true, false]);
        await act(ann, 'settings', { hideSec: 10, seekSec: 60 });
        await ann.game.click('#btn-start');
        const at = await see(ann, v => v.phase === 'hiding' && v.level === v.seed && v.screen === 'game' && v.me.role === 'hider', 15000, 'to hide first');
        await fly(ann, 'wander');
        await see(ann, v => v.walked > 4 && Math.hypot(v.me.x - at.me.x, v.me.z - at.me.z) > 0.5, 9000, 'to walk, for the host as well');
        await ann.game.evaluate(() => { window.__tung.input.enabled = true; document.getElementById('pause').showModal(); window.__tung.session.transport.runner.setPaused(true); });
        await sleep(300);
        const { t } = await look(ann);
        await sleep(700);
        assert.equal((await look(ann)).t, t, 'the game stands still');
        await ann.game.evaluate(() => { document.getElementById('pause').close(); });
        await see(ann, v => v.phase === 'seeking', 14000, 'the hunt');
        if (framed) continue;
        await ann.game.evaluate(() => { const { runner } = window.__tung.session.transport; runner.worker.terminate(); runner.worker.onerror({}); });
        const on = await look(ann);
        await see(ann, v => v.phase === 'seeking' && v.t > on.t + 1500 && v.seed === on.seed && v.log.startsWith(on.log), 6000, 'the game to go on in the page');
        await agree([ann], null, 'after the worker had died');
        log('the worker died, the round goes on');
        assert.deepEqual(ann.errors.filter(e => !/404/.test(e)), []);          // this server has no ./api
      }
    } finally { web.close(); }
  },

  /** Server: a code nobody uses, and a page that sleeps through its own round. */
  async 'ws-asleep'({ context }) {
    const server = await spawnGameServer(PORT);
    try {
      const [ann, ben] = await Promise.all(['Ann', 'Ben'].map(name => openClient(context, server.url, { name }))), hint = page => page.textContent('#lobby-hint');
      const { code } = await joinByCode(ann, 'zzzzy');
      await until(async () => /Nobody is here yet/.test(await hint(ann)), 2000, 'the warning about the code');
      await joinByCode(ben, code);
      await until(async () => /Copy the link/.test(await hint(ann)), 3000, 'the warning to go away');
      const views = await begin([ann, ben], ann, { bots: 2, hideSec: 10 }), seeker = [ann, ben][views.findIndex(v => v.me.role === 'seeker')];
      await see(seeker, v => v.phase === 'seeking', 14000, 'seeking');
      await seeker.evaluate(() => {                              // what a frozen phone does: it neither sends nor draws
        const { transport } = window.__tung.session, { send } = transport, raf = window.requestAnimationFrame;
        let held = null;
        transport.send = () => {}; window.requestAnimationFrame = fn => { held = fn; };
        setTimeout(() => { transport.send = send; window.requestAnimationFrame = raf; raf(held); }, 10000);
      });
      await sleep(9000);
      const text = await until(async () => { const t = await seeker.evaluate(() => document.querySelector('.banner').textContent + document.querySelector('.board').textContent); return /away too long/.test(t) && t; }, 8000, 'to be told why');
      log('told:', text.slice(0, 160));
      noErrors([ann, ben]);
    } finally { await server.stop(); }
  },

  /** Server: create, join by code, list and link, a round with movement, a catch, a slam, a late joiner, a reload. */
  async 'ws-round'({ context }) {
    const { startServer } = await import(path.join(ROOT, 'server/server.js'));
    const server = await startServer({ port: PORT }), url = `http://localhost:${PORT}`;
    try {
      const [ann, ben, cat] = await Promise.all(['Ann', 'Ben', 'Cat'].map(name => openClient(context, url, { name })));
      const code = await create(ann);
      await joinByCode(ben, code.toLowerCase());
      await cat.click('#rooms button:has-text("Ann")', { timeout: 6000 });
      await inGame(cat);
      const { sim } = server.rooms.get(code).runner, truth = () => sim.world.ruin.log.join();
      log(`game ${code}: created, joined by code and from the list`);
      let views = await begin([ann, ben, cat], ann, { bots: 1 });
      assert.deepEqual(views[0].players.filter(p => !p.bot).map(p => p.name), ['Ann', 'Ben', 'Cat']);
      const role = views.map(v => v.me.role), seeker = [ann, ben, cat][role.indexOf('seeker')], [h1, h2] = [ann, ben, cat].filter(p => p !== seeker);
      for (const p of [h1, h2]) await fly(p, 'wander');
      sim.phaseEnd = sim.t + 200;
      await fly(seeker, 'chase');
      await see(seeker, v => v.phase === 'seeking', 14000, 'seeking');
      const caught = await see(seeker, v => v.players.some(p => p.status === 'caught'), 40000, 'a catch by the bat');
      log(`caught ${caught.players.find(p => p.status === 'caught').name} after ${(60 - caught.left / 1000).toFixed(1)} s, walked ${caught.walked.toFixed(0)} m`);
      await fly(seeker, 'idle');
      sim.seeker.ult = 1;                                        // the charge takes 75 s, longer than this test
      await see(seeker, v => v.me.ult === 1, 2000, 'the charge');
      await sleep(400);
      await press(seeker, 'slam');
      await see(seeker, v => v.damage.includes('2'), 4000, 'the slam');
      await sleep(1500);
      const broken = await agree([seeker, h1, h2], truth, 'slam');
      assert.ok(broken >= 2, `${broken} pieces gone`);        // out in the garden there is little to break: 2 at least, 21 as a rule, in 189 places of 40 houses

      const dan = await openClient(context, url, { name: 'Dan', hash: `#${code.toLowerCase()}` });
      await dan.waitForSelector('#btn-join:enabled');
      log('link opened');
      assert.match(await dan.textContent('#net-note'), new RegExp(`invited to game ${code}`));
      await dan.click('#btn-join');
      views = await see(dan, v => v.screen === 'game' && v.level === v.seed, 15000, 'the running round');
      assert.equal(views.me.status, 'spectating');
      await agree([seeker, h1, h2, dan], truth, 'late join by link');
      await shot(dan, 'ws-late-join');

      const runner = h1, before = await look(runner);
      await runner.reload();
      log('reloaded');
      const after = await see(runner, v => v.screen === 'game' && v.level === v.seed, 15000, 'to be back after a reload');
      assert.deepEqual([after.id, after.me.role, after.me.status], [before.id, before.me.role, before.me.status], 'same player after a reload');
      assert.ok(after.me.score >= before.me.score);
      await agree([seeker, h1, h2, dan], truth, 'reload');
      sim.phaseEnd = sim.t + 500;
      const scores = await Promise.all([seeker, h1, h2, dan].map(p => see(p, v => v.phase === 'results', 5000, 'the results')));
      for (const v of scores) assert.deepEqual(v.players.map(p => [p.name, p.score]), scores[0].players.map(p => [p.name, p.score]));
      log('results:', scores[0].players.map(p => `${p.name} ${p.score}`).join(', '));
      noErrors([ann, ben, cat, dan]);
    } finally { await server.close(); }
  },

  /** Server: a kid walks to a door and boards it up; everybody sees it, also who joins late; Sahur walks up and smacks his way through. */
  async 'ws-boards'({ context }) {
    const server = await spawnGameServer(PORT);
    try {
      const [ann, ben, cat] = await Promise.all(['Ann', 'Ben', 'Cat'].map(name => openClient(context, server.url, { name })));
      const code = await create(ann), three = [ann, ben, cat];
      await Promise.all([ben, cat].map(p => joinByCode(p, code)));
      const views = await begin(three, ann, { hideSec: 15 }), seeker = three[views.findIndex(v => v.me.role === 'seeker')], [kid, other] = three.filter(p => p !== seeker);
      const [door] = await openings(kid), [near, far] = door.side;
      await goTo(kid, near, door);
      await press(kid, 'board');
      await see(other, v => v.building.some(([, op]) => op === door.index), 2000, 'the kid hammering');
      await see(kid, v => v.boards[door.index] === '2' && v.planks === 2, 4000, 'the boards to be up');
      await allShow(three, door, true, 'boarded up');
      const dan = await openClient(context, server.url, { name: 'Dan', hash: `#${code.toLowerCase()}` });
      await dan.click('#btn-join:enabled');
      await see(dan, v => v.screen === 'game' && v.level === v.seed, 15000, 'the running round');
      await allShow([...three, dan], door, true, 'late join');
      await agree([...three, dan], null, 'boarded up');
      await shot(kid, 'ws-boards-kid');
      const away = await kid.evaluate(d => window.__tung.level.hiderSpawns.map(({ x, z }) => ({ x, z })).sort((p, q) => Math.hypot(q.x - d.x, q.z - d.z) - Math.hypot(p.x - d.x, p.z - d.z))[0], door);
      for (const p of [kid, other]) await fly(p, 'go', away);           // or the bat hits them instead
      await see(seeker, v => v.phase === 'seeking', 16000, 'seeking');
      const start = await seeker.game.evaluate(async sides => {                 // one side may be a room with no other way in
        const { findPath } = await import(new URL('js/shared/nav.js', document.baseURI).href), { world, actor } = window.__tung.game;
        return sides.find(({ x, z }) => findPath(world, { x: actor.x, y: actor.y, z: actor.z }, { x, y: 0, z }, { role: 'seeker' })) ?? sides[0];
      }, [near, far]);
      await fly(seeker, 'go', start);                              // the way there may still lead through this very door
      await see(seeker, v => v.boards[door.index] !== '2' || Math.hypot(v.me.x - start.x, v.me.z - start.z) < 0.6, 16000, 'to reach the boards');
      if ((await look(seeker)).boards[door.index] === '2') await goTo(seeker, start, door);
      await until(async () => { await press(seeker, 'primary'); return (await look(kid)).boards[door.index] !== '2'; }, 6000, 'one plank less');
      await shot(seeker, 'ws-boards-seeker');
      const { me: at } = await look(seeker), [, beyond] = [near, far].sort((p, q) => Math.hypot(p.x - at.x, p.z - at.z) - Math.hypot(q.x - at.x, q.z - at.z));      // he may have come from either side
      // Hard up against what is left of them, where the reticle has slid on to the wall beside the door: the next blow is for the boards.
      if ((await look(seeker)).boards[door.index] === '1') {
        await fly(seeker, 'hands'); await seeker.game.evaluate(({ x, z }) => { const { input, game: { actor: a } } = window.__tung; input.yaw = Math.atan2(a.x - x, a.z - z); input.setMove(0, 1); }, door);
        await sleep(1300); await press(seeker, 'primary'); await see(kid, v => v.boards[door.index] === '0', 1500, 'one blow from close up to take the last boards'); await seeker.game.evaluate(() => window.__tung.input.setMove(0, 0)); log('from close up the bat hits the boards');
      }
      const free = await until(async () => { await press(seeker, 'primary'); const v = await look(kid); return v.boards[door.index] === '0' && v.damage[door.piece] === '2' && v; }, 9000, 'the boards to be smacked down');
      await fly(seeker, 'go', beyond);
      assert.equal(free.damage[door.piece], '2', 'the door is gone as well');
      await allShow([...three, dan], door, false, 'smacked through');
      await see(seeker, v => Math.hypot(v.me.x - beyond.x, v.me.z - beyond.z) < 0.8, 8000, 'to walk through the hole');
      await agree([...three, dan], null, 'smacked through');
      noErrors([...three, dan]);
    } finally { await server.stop(); }
  },

  /** Server: Sahur walks upstairs, beats the floor until he falls through it, and a kid drops down the same hole. All see the same hole and where both are. */
  async 'ws-floors'({ context }) {
    const server = await spawnGameServer(PORT);
    try {
      const three = await Promise.all(['Ann', 'Ben', 'Cat'].map(name => openClient(context, server.url, { name }))), [ann, ben, cat] = three;
      const code = await create(ann);
      await Promise.all([ben, cat].map(p => joinByCode(p, code)));
      const views = await begin(three, ann, { hideSec: 10, seekSec: 120 }), seeker = three[views.findIndex(v => v.me.role === 'seeker')], [kid, other] = three.filter(p => p !== seeker);
      const id = views[three.indexOf(seeker)].id, kidId = views[three.indexOf(kid)].id;
      const at = await seeker.game.evaluate(async () => {                 // open floor upstairs with a room below, close to the middle of its room
        const { floorUnder, overlaps } = await import(new URL('js/shared/physics.js', document.baseURI).href), { world, level } = window.__tung.game, room = (x, z, k) => level.roomId[Math.floor(x * 2) + Math.floor(z * 2) * 80 + k * 6400];
        const clear = (x, z) => [0, 1].every(k => room(x, z, k) >= 0 && Math.abs(floorUnder(world, x, k * 3 + 0.1, z, 0.5) - k * 3) < 0.01 && !overlaps(world, x, k * 3, z, 0.9, 1.9)) && soft(x, z);
        const soft = (x, z) => { for (let b = -3; b < 3; b++) for (let a = -3; a < 3; a++) if (world.ruin.floor[x * 4 + a + (z * 4 + b) * 160 + 25600] !== 1) return false; return true; };        // the landings of the stairs never break
        const from = level.seekerSpawn, all = [];
        for (let x = 2; x < 38; x += 0.5) for (let z = 2; z < 38; z += 0.5) if (clear(x, z)) all.push({ x, y: 3, z });
        return all.sort((p, q) => Math.hypot(p.x - from.x, p.z - from.z) - Math.hypot(q.x - from.x, q.z - from.z))[0];
      });
      await see(seeker, v => v.phase === 'seeking', 14000, 'seeking');
      await fly(seeker, 'go', at);
      await see(seeker, v => v.me.y > 2.9 && Math.hypot(v.me.x - at.x, v.me.z - at.z) < 0.6, 45000, 'to walk upstairs');
      await fly(seeker, 'hands');
      await seeker.game.evaluate(() => { const { input } = window.__tung; input.setMove(0, 0); input.pitch = -1.1; });
      let blows = 0, hole = null;                                       // without moving or turning
      await until(async () => {
        const { me } = await look(seeker);
        if (me.y < 0.5) { hole = { x: me.x, y: 3, z: me.z }; return true; }
        await press(seeker, 'primary'); blows++; await sleep(900); return false;
      }, 25000, 'to fall through the floor');
      await Promise.all([kid, other].map(p => see(p, v => by(v, id).y < 0.5, 3000, 'Sahur one floor down')));
      log(`through the floor after ${blows} blows, everybody sees him downstairs`);
      await agree(three, null, 'a hole in the floor');
      await fly(seeker, 'idle');
      // Enough blows bring down the whole floor of the room, not only a hole: a place upstairs to stand on with the way over the brink free, if need be through a door he opens.
      const { edge, over, shut } = await kid.game.evaluate(async hole => {
        const nav = await import(new URL('js/shared/nav.js', document.baseURI).href), { floorUnder, overlaps } = await import(new URL('js/shared/physics.js', document.baseURI).href), g = window.__tung.game, a = g.actor;
        const at = (p, dx, dz, d) => ({ x: p.x + dx * d, y: 3, z: p.z + dz * d }), free = (p, doors = false) => !overlaps(g.world, p.x, 3.1, p.z, 0.35, 1.7, { doors }), deep = p => floorUnder(g.world, p.x, 3.1, p.z, 0.3) < 1.5, found = [];
        for (let i = 0; i < 3000; i++) {
          const p = nav.randomReachable(g.world, Math.random, a, 40, { storey: 1 }), l = Math.hypot(hole.x - p.x, hole.z - p.z); if (Math.abs(p.y - 3) > 0.1 || l > 9 || l < 0.8) continue;
          for (let j = 0; j < 16; j++) for (let d = 0.15, dx = Math.cos(j * Math.PI / 8), dz = Math.sin(j * Math.PI / 8); d < 2.5 && free(at(p, dx, dz, d)); d += 0.15) {
            if (d < 0.6 || ![0, 0.15].every(e => deep(at(p, dx, dz, d + e)) && free(at(p, dx, dz, d + e)))) continue;
            let shut = false; for (let e = 0.15; e <= d; e += 0.15) shut ||= !free(at(p, dx, dz, e), true);
            found.push({ edge: p, over: at(p, dx, dz, d + 0.15), shut, l: l + (shut ? 99 : 0) }); break;
          }
        }
        return found.sort((p, q) => p.l - q.l)[0] ?? {};
      }, hole);
      assert.ok(edge, 'a brink one can walk to');
      await goTo(kid, edge, over, 30000);
      if (shut) { await sleep(400); await press(kid, 'e'); await sleep(400); log('the kid opens the door to the brink'); }
      await fly(kid, 'hands');
      await until(async () => {                                        // slowly towards the middle of the gap: at a run, or a little beside it, one gets past a small hole. A table may stand below it.
        await kid.game.evaluate(({ x, z }) => { const { input, game: { actor: a } } = window.__tung; if (Math.hypot(a.x - x, a.z - z) > 0.1) input.yaw = Math.atan2(a.x - x, a.z - z); input.setMove(0, 0.35); }, over);
        await sleep(50); return by(await look(seeker), kidId).y < 1.5;
      }, 20000, 'the kid one floor down as well');
      await kid.game.evaluate(() => window.__tung.input.setMove(0, 0));
      log('the kid is down, too');
      await agree(three, null, 'afterwards');
      await shot(seeker, 'ws-floors-seeker');
      noErrors(three);
    } finally { await server.stop(); }
  },

  /** Server: the seeker's page is reloaded, then closed in mid-round, then the server restarts. */
  async 'ws-absent'({ context }) {
    let server = await spawnGameServer(PORT);
    try {
      const all = await Promise.all(['Ann', 'Ben', 'Cat'].map(name => openClient(context, server.url, { name })));
      const code = await create(all[0]);
      await Promise.all(all.slice(1).map(p => joinByCode(p, code)));
      const views = await begin(all, all[0]), i = views.findIndex(v => v.me.role === 'seeker'), seeker = all[i], rest = all.filter(p => p !== seeker);
      await see(seeker, v => v.phase === 'seeking', 14000, 'seeking');
      for (const p of rest) await fly(p, 'wander');
      const reload = Date.now();
      await seeker.reload();
      const back = await inGame(seeker), away = Date.now() - reload;
      log(`the seeker reloaded the page: back after ${(away / 1000).toFixed(1)} s as ${back.me.role}`);
      if (away > 7000) {                                         // the round does not wait longer than 8 s: a slow computer cannot show this
        log('that was too slow for the rest of this scenario');
        return;
      }
      assert.deepEqual([back.id, back.me.role, back.phase], [views[i].id, 'seeker', 'seeking']);
      await seeker.close();
      const from = Date.now(), over = await Promise.all(rest.map(p => see(p, v => v.phase === 'results', 12000, 'the round to end')));
      log(`the seeker closed the tab: round over after ${((Date.now() - from) / 1000).toFixed(1)} s, ${over[0].results.reason}`);
      for (const v of over) assert.deepEqual([v.results.reason, v.results.winner, v.players.length], ['seeker_left', 'hiders', 2]);
      noErrors(rest);
      const restart = Date.now(), text = await server.stop();
      assert.doesNotMatch(text, /failed|Error/);
      await see(rest[0], v => v.status === 'reconnecting', 3000, 'to notice');
      server = await spawnGameServer(PORT);
      const again = await Promise.all(rest.map(p => see(p, v => v.status === 'online' && v.phase === 'lobby' && v.screen === 'lobby', 12000, 'the lobby of the new server')));
      await see(rest[0], v => v.players.filter(p => !p.bot).length === 2, 6000, 'both to be there');
      log(`server restarted: both back in lobby ${again[0].code} after ${((Date.now() - restart) / 1000).toFixed(1)} s`);
    } finally { await server.stop(); }
  },

  /** Room: two tabs open the same code at the same moment, one joins from the list; a round with catch, slam and a late joiner. */
  async 'room-round'({ context }) {
    const web = await serveArtifact(PORT);
    try {
      const [ann, ben, cat, dan] = await Promise.all(['Ann', 'Ben', 'Cat', 'Dan'].map(name => openClient(context, web.url, { name, room: BAD_ROOM })));
      await Promise.all([ann, ben].map(p => joinByCode(p, 'dusk')));
      const [host] = await oneHost([ann, ben]);
      log(`founded at once: one host (${host.name})`);
      await cat.game.click('#rooms button', { timeout: 6000 });
      const three = [ann, ben, cat];
      await inGame(cat);
      const leader = await leaderOf(three);
      const views = await begin(three, leader, { bots: 1 }), seeker = three[views.findIndex(v => v.me.role === 'seeker')], hiders = three.filter(p => p !== seeker);
      await endPhase((await oneHost(three))[0]);
      for (const p of hiders) await fly(p, 'wander');
      await fly(seeker, 'chase');
      await see(seeker, v => v.players.some(p => p.status === 'caught'), 45000, 'a catch by the bat');
      await fly(seeker, 'idle');
      await rules((await oneHost(three))[0], sim => { sim.seeker.ult = 1; });
      await see(seeker, v => v.me.ult === 1, 2000, 'the charge');
      await sleep(500);
      await press(seeker, 'slam');
      await see(seeker, v => v.damage.includes('2'), 5000, 'the slam');
      await sleep(1500);
      assert.ok(await agree(three, null, 'slam') >= 2);
      await joinByCode(dan, 'DUSK');
      const late = await see(dan, v => v.screen === 'game' && v.level === v.seed, 15000, 'the running round');
      assert.equal(late.me.status, 'spectating');
      await agree([...three, dan], null, 'late join');
      await shot(seeker, 'room-seeker');
      noErrors([...three, dan]);
      await budget([...three, dan]);
    } finally { web.close(); }
  },

  /** Room: whoever hosts goes away, in every phase, by closing the tab or leaving politely. Nothing of the game may get lost. */
  async 'room-hosts-leave'({ context }) {
    const web = await serveArtifact(PORT);
    try {
      let all = await Promise.all(['Ann', 'Ben', 'Cat', 'Dan', 'Eve'].map(name => openClient(context, web.url, { name, room: BAD_ROOM })));
      await joinByCode(all[0], 'dawn');
      await Promise.all(all.slice(1).map(p => joinByCode(p, 'dawn')));
      await see(all[4], v => v.players.filter(p => !p.bot).length === 5, 20000, 'five players');

      const loseHost = async (phase, politely) => {
        const [host, was] = await oneHost(all), rest = all.filter(p => p !== host), from = Date.now();
        if (politely) await host.game.evaluate(() => window.__tung.leave()); else await host.close();
        const [next, now] = await oneHost(rest);
        const views = await Promise.all(rest.map(p => see(p, v => v.term === now.term && v.status === 'online', 4000, 'to follow the new host')));
        log(`${phase}: ${host.name} ${politely ? 'left' : 'closed the tab'}, ${next.name} hosts after ${((Date.now() - from) / 1000).toFixed(1)} s`);
        for (const v of views) {
          assert.deepEqual([v.phase, v.round, v.seed, v.seeker], [was.phase, was.round, was.seed, was.seeker]);
          assert.ok(v.me, 'still in the game');
          for (const p of v.players) {
            const before = by(was, p.id);
            assert.deepEqual([p.role, p.name, p.seeks], [before.role, before.name, before.seeks]);
            assert.ok(p.score >= before.score && p.ult >= before.ult - 0.02, `${p.name}: score ${before.score} -> ${p.score}, charge ${before.ult} -> ${p.ult}`);
          }
          [...was.damage].forEach((d, i) => assert.ok(v.damage[i] >= d, `piece ${i} mended itself`));
          assert.ok(Math.abs(v.t + v.left - was.t - was.left) < 50 || !was.left, 'the round ends when it was going to');
        }
        all = rest;
        await agree(all, null, phase);
        return views[0];
      };

      await loseHost('lobby');
      const leader = await leaderOf(all);
      await begin(all, leader, { bots: 2, seekerMode: 'bot' });
      for (const p of all) await fly(p, 'wander');
      await loseHost('hiding', true);
      let [host] = await oneHost(all);
      await endPhase(host);
      await see(host, v => v.phase === 'seeking', 4000, 'seeking');
      await rules(host, sim => { sim.seeker.ult = 1; sim.act(sim.seeker, [0, 'slam']); });
      await see(host, v => v.damage.includes('2'), 4000, 'the slam');
      await sleep(3200);                                         // the wave is over, the bar fills again
      await rules(host, sim => { sim.seeker.ult = 0.6; });
      await sleep(400);
      const v = await loseHost('seeking');
      assert.ok(by(v, v.seeker).ult >= 0.59);
      [host] = await oneHost(all);
      await endPhase(host);
      await see(all[0], w => w.phase === 'results', 4000, 'the results');
      await loseHost('results');
      await endPhase(all[0]);
      await see(all[0], w => w.phase === 'hiding' && w.level === w.seed, 20000, 'the next round');
      noErrors(all);
    } finally { web.close(); }
  },

  /** Room: boards outlive the host, also while somebody is still nailing; latecomers see them; the slam takes them along. */
  async 'room-boards'({ context }) {
    const web = await serveArtifact(PORT);
    try {
      let all = await Promise.all(['Ann', 'Ben', 'Cat', 'Dan'].map(name => openClient(context, web.url, { name, room: BAD_ROOM })));
      const eve = await openClient(context, web.url, { name: 'Eve', room: BAD_ROOM });
      await joinByCode(all[0], 'wood');
      await Promise.all(all.slice(1).map(p => joinByCode(p, 'wood')));
      await see(all[3], v => v.players.filter(p => !p.bot).length === 4, 20000, 'four players');
      const [host] = await oneHost(all);
      await rules(host, sim => { sim.aux.get(window.__tung.session.selfId).lastSeekT = sim.t; });          // Sahur must not be the one who leaves
      await begin(all, await leaderOf(all), { hideSec: 60 });
      const views = await Promise.all(all.map(look)), seeker = all[views.findIndex(v => v.me.role === 'seeker')], [slow, quick] = all.filter(p => p !== seeker && p !== host);
      const [first, second] = (await openings(slow)).filter((o, i, list) => !i || Math.hypot(o.x - list[0].x, o.z - list[0].z) > 2.5);
      await Promise.all([goTo(quick, first.side[0], first), goTo(slow, second.side[0], second)]);
      await press(quick, 'board');
      await see(quick, v => v.boards[first.index] === '2', 6000, 'the first boards');
      await press(slow, 'board');
      const at = await see(host, v => v.building.some(([, op]) => op === second.index), 3000, 'the second pair of hands at work');
      await sleep(300);
      await host.close();
      all = all.filter(p => p !== host);
      const [next, now] = await oneHost(all);
      log(`${host.name} hosted and closed the tab in mid-work, ${next.name} took over`);
      assert.deepEqual([now.boards[first.index], now.seed], ['2', at.seed]);
      await see(slow, v => v.boards[second.index] === '2' && v.planks === 2, 8000, 'to finish the work under the new host');
      await joinByCode(eve, 'wood');
      await see(eve, v => v.screen === 'game' && v.level === v.seed, 15000, 'the running round');
      all.push(eve);
      for (const o of [first, second]) await allShow(all, o, true, `boards at ${o.x}, ${o.z}`);
      await agree(all, null, 'after the host has left');
      const [boss] = await oneHost(all);
      await endPhase(boss);
      await see(seeker, v => v.phase === 'seeking', 4000, 'seeking');
      await boss.game.evaluate(p => { const { sim } = window.__tung.session.transport.runner; sim.place(sim.seeker, p.x, 0, p.z); sim.seeker.ult = 1; }, first.side[0]);
      await see(seeker, v => v.me.ult === 1 && Math.hypot(v.me.x - first.x, v.me.z - first.z) < 1.5, 3000, 'to stand at the door, charged');
      await sleep(400);
      await press(seeker, 'slam');
      await see(eve, v => v.boards[first.index] === '0' && v.damage[first.piece] === '2', 5000, 'the slam to take boards and door');
      await sleep(1500);
      await allShow(all, first, false, 'slammed');
      await agree(all, null, 'slam');
      noErrors(all);
      await budget(all);
    } finally { web.close(); }
  },

  /** Room: the host switches to another tab. A visible player takes over; when nobody is visible the game still runs at full speed. */
  async 'room-hidden'({ context }) {
    const web = await serveArtifact(PORT);
    try {
      const all = await Promise.all(['Ann', 'Ben', 'Cat'].map(name => openClient(context, web.url, { name, room: BAD_ROOM })));
      await joinByCode(all[0], 'moon');
      await Promise.all(all.slice(1).map(p => joinByCode(p, 'moon')));
      await begin(all, await leaderOf(all), { bots: 1, seekerMode: 'bot' });
      for (const p of all) await fly(p, 'wander');
      const hide = (page, on) => page.game.evaluate(o => window.__setHidden(o), on);
      const [first, was] = await oneHost(all), rest = all.filter(p => p !== first), from = Date.now();
      await hide(first, true);
      const [second] = await oneHost(rest);
      log(`${first.name} hid the tab: ${second.name} hosts after ${((Date.now() - from) / 1000).toFixed(1)} s`);
      await sleep(12000);                                       // longer than the absence limit: a hidden tab is still a player
      await hide(first, false);
      const back = await see(first, v => v.status === 'online' && !v.host, 3000, 'to be back');
      assert.deepEqual([back.me.role, back.phase === was.phase || back.phase === 'seeking'], ['hider', true]);
      assert.notEqual(back.me.status, 'spectating', 'not thrown out while hidden');
      for (const p of all) await hide(p, true);
      await sleep(3000);
      const a = await look(second), t0 = Date.now();
      await sleep(3000);
      const speed = ((await look(second)).t - a.t) / (Date.now() - t0);
      log(`everybody hidden: the game runs at ${(speed * 100).toFixed(0)}% speed`);
      assert.ok(speed > 0.8);
      for (const p of all) await hide(p, false);
      await oneHost(all);
      noErrors(all);
    } finally { web.close(); }
  },

  /** Room: a full game of ten people with most of the map in ruins: message sizes, rates and what hosting costs. */
  async 'room-full'({ context }) {
    const web = await serveArtifact(PORT);
    try {
      const pages = await Promise.all(['Ann', 'Ben'].map(name => openClient(context, web.url, { name, room: BAD_ROOM })));
      await joinByCode(pages[0], 'full');
      const [host] = await oneHost([pages[0]]);
      const crowd = await openCrowd(context, web.url, 'FULL', Array.from({ length: 8 }, (_, i) => `Sleepwalker nr ${i}`), BAD_ROOM);
      await see(host, v => v.players.filter(p => !p.bot).length === 9, 15000, 'nine players');
      await joinByCode(pages[1], 'full');
      await begin(pages, await leaderOf(pages));
      await endPhase(host);
      await see(pages[1], v => v.phase === 'seeking', 4000, 'seeking');
      for (const p of pages) await fly(p, 'wander');
      await rules(host, async sim => {
        const { hitCode } = await import(new URL('js/shared/fracture.js', document.baseURI).href);
        for (const b of sim.pieces) if (b.id % 10 < 7 && sim.world.ruin.log.length < 300) sim.wreck(sim.world.ruin.hit(hitCode(b, b.x, b.y, b.z, b.x + 1, b.y, b.z + 1)));        // hundreds of blows, one for 7 of 10 pieces
        window.sizes = [];
        window.__tung.session.on('snapshot', () => window.sizes.push(JSON.stringify(window.__tung.session.transport.runner?.encoded ?? '').length));
      });
      const cdp = await context.newCDPSession(host);
      await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
      const cpu = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration').value;
      const busy = await cpu(), from = Date.now(), before = await look(host);
      await sleep(10000);
      const load = (await cpu() - busy) * 1000 / (Date.now() - from), after = await look(host);
      const sizes = (await host.evaluate(() => window.sizes)).sort((a, b) => a - b), at = q => sizes[Math.floor((sizes.length - 1) * q)];
      log(`${after.players.length} players; snapshot ${at(0.5)} bytes (median), ${at(1)} at most; ${((after.t - before.t) / (Date.now() - from) * 100).toFixed(0)}% speed; host page main thread ${(load * 100).toFixed(0)}% busy (scene included, drawing not)`);
      await sleep(1500);
      const { stats, logs } = await crowd.evaluate(() => ({ stats: window.crowd.map(c => c.mock.stats), logs: window.crowd.map(c => c.session.snapshot.log.length) }));
      log(`crowd: presence at most ${Math.max(...stats.map(s => s.largest))} bytes, ${Math.max(...stats.map(s => s.perSecond))} calls a second`);
      await budget(pages);
      assert.ok(at(1) <= 3000 && stats.every(s => !s.rejected));
      assert.equal(after.players.length, 10);
      const seen = (await look(host)).log.split(',').length;     // bats and slams go on, so views may differ by what is under way
      const full = await host.game.evaluate(async () => (await import(new URL('js/shared/fracture.js', document.baseURI).href)).THINGS);      // the rest of the log is kept for floors that fall
      for (const n of logs) assert.ok(Math.abs(n - seen) < 20 && n >= full, `${n} of ${seen} blows, full at ${full}`);
      noErrors([...pages, crowd]);
    } finally { web.close(); }
  },

  /** claude.ai conditions: sandboxed frame, opaque origin, strict content policy. Two players, a round, no complaints in the console. */
  async 'frame'({ context }) {
    const web = await serveArtifact(PORT);
    try {
      const both = await Promise.all(['Ann', 'Ben'].map(name => openClient(context, web.url, { name, room: BAD_ROOM, framed: true })));
      assert.equal(await both[0].game.evaluate(() => { try { return typeof localStorage; } catch { return `${origin}: no storage`; } }), 'null: no storage');
      const code = await create(both[0]);
      await both[0].game.click('#btn-copy');                     // the clipboard may be refused, the button must cope
      await joinByCode(both[1], code);
      const views = await begin(both, await leaderOf(both), { bots: 1 }), seeker = both[views.findIndex(v => v.me.role === 'seeker')];
      await endPhase((await oneHost(both))[0]);
      await see(seeker, w => w.phase === 'seeking', 4000, 'seeking');
      const from = await look(seeker);
      await seeker.mouse.click(240, 150);                        // real mouse and keys: asks for pointer lock, then walks
      await seeker.keyboard.down('KeyW');
      await see(seeker, w => Math.hypot(w.me.x - from.me.x, w.me.z - from.me.z) > 0.5, 4000, 'to walk with W');
      await seeker.keyboard.up('KeyW');
      log('pointer lock', await seeker.game.evaluate(() => (window.__tung.input.locked ? 'granted' : window.__tung.input.lockRefused ? 'refused, dragging instead' : 'pending')));
      for (const p of both) await fly(p, p === seeker ? 'chase' : 'wander');
      const v = await see(seeker, w => w.players.some(p => p.status === 'caught'), 45000, 'a catch by the bat');
      assert.ok(v.walked > 5);
      await fly(seeker, 'idle');
      await agree(both, null, 'round in a sandboxed frame');
      await shot(seeker, 'frame-seeker');
      noErrors(both);
    } finally { web.close(); }
  },

  /** The title while claude.ai says no, says nothing, or takes its time: practice always works and the note tells what is going on. */
  async 'frame-title'({ context }) {
    const web = await serveArtifact(PORT);
    try {
      const open = (name, room) => openClient(context, web.url, { name, room, framed: true });
      const [none, never, late] = await Promise.all([open('None', { answer: 'null' }), open('Never', { answer: 'never' }), open('Late', { startDelay: 9000 })]);
      const title = page => page.game.evaluate(() => ({ note: document.getElementById('net-note').textContent, create: !document.getElementById('btn-create').disabled, practice: !document.getElementById('btn-practice').disabled }));
      await sleep(1500);
      for (const p of [none, never, late]) { const t = await title(p); log(p.name, JSON.stringify(t)); assert.deepEqual([t.create, t.practice], [false, true]); }
      await until(async () => (await title(late)).create, 14000, 'the late answer to open online play');
      log('Late, after 9 s', JSON.stringify(await title(late)));
      const text = await until(async () => { const { note } = await title(never); return /not answered/.test(note) && note; }, 12000, 'the title to say that nobody answers');
      log('Never, after 15 s', text);
      await never.game.click('#btn-practice');
      await inGame(never);
      await never.game.click('#btn-start');
      await see(never, v => v.phase === 'hiding', 8000, 'practice to start');
      noErrors([none, never, late]);
    } finally { web.close(); }
  },
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(scenarios);
  let failed = 0;
  for (const name of names) {
    if (!scenarios[name]) { console.log(`unknown scenario ${name}; there are ${Object.keys(scenarios).join(', ')}`); process.exit(2); }
    const browser = await openBrowser(), from = Date.now();
    log(`--- ${name}`);
    try {
      await scenarios[name](browser);
      log(`ok ${name} (${((Date.now() - from) / 1000).toFixed(0)} s)`);
    } catch (err) {
      failed++;
      log(`NOT OK ${name}:`, err.stack.replace(/Call log:[^]*?\n    at/, '\n    at'));
      for (const p of browser.context.pages()) {
        const v = await look(p).catch(() => ({}));
        log(p.name, [v.status, v.screen, v.phase, v.host ? 'HOST' : 'follows', `term ${v.term}`, `t ${v.t}`, v.players?.map(q => `${q.name}/${q.role}/${q.status}`).join(' ')].join(', '));
        log(p.name, p.errors.filter(e => !/CONNECTION_REFUSED/.test(e)).slice(0, 4));
      }
      for (const [i, p] of browser.context.pages().entries()) if (process.env.SHOTS) await photo(p, path.join(process.env.SHOTS, `failed-${name}-${i}.png`)).catch(() => {});
    }
    await browser.close();
  }
  process.exit(failed ? 1 : 0);
})();
