// The corner button, the lobby, the watching bar and the results table on every size of screen we care about, against the real server.
//   NODE_PATH=<where playwright is installed> node tests/e2e/layout.cjs [phone | desk]
// Environment: PORT (default 3924), SHOTS=<folder> to also save screenshots, FONTS=<folder> for the real fonts, see harness.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, sleep, until, openBrowser, openClient, inGame, see, photo } = require('./harness.cjs');

const PORT = Number(process.env.PORT ?? 3924);
const SIZES = { phone: [[320, 568], [360, 640], [390, 844], [640, 360], [800, 450], [844, 390], [768, 1024]], desk: [[1280, 720], [800, 450], [640, 360]] };
const LONG = 'WWWWWWWWWWWWWWWW', problems = [];

/** Every text and control that lies under the corner button, or [] if that is hidden. Signs that follow the world pass below it. Runs in the page. */
function underCorner(atEnd) {
  const corner = document.getElementById('btn-full'), r = corner.getBoundingClientRect(), found = new Set();
  if (!r.width) return [];
  const hits = q => q.width > 0 && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top;
  const panel = ['fixed', 'sticky'].includes(getComputedStyle(corner.parentElement).position) ? corner.parentElement : document.body;       // what scrolls below a panel is covered by that
  const seen = el => panel.contains(el) && !corner.contains(el) && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest('#loading, #full-note, .pointer, .markers');
  for (const el of document.querySelectorAll('button, input, label, svg, .mat')) if (seen(el) && hits(el.getBoundingClientRect())) found.add(el.id || el.getAttribute('class') || `${el.tagName} in ${el.parentElement.closest('[class], [id]')?.outerHTML.slice(0, 90)}`);
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (texts.nextNode()) {
    const { currentNode: node } = texts;
    if (!node.data.trim() || !seen(node.parentElement)) continue;
    range.selectNode(node);
    if ([...range.getClientRects()].some(hits)) found.add(`"${node.data.trim()}"`);
  }
  if (!atEnd && (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)) found.add('(outside the screen)');
  return [...found];
}

/** Everything that can be tapped is big enough and lies on nothing else. wanted = how many buttons there are. Runs in the page. */
function buttons(wanted) {
  const all = [...document.querySelectorAll('.ability:not(.used) .disc')].filter(el => el.checkVisibility({ visibilityProperty: true })).map(el => ({ id: el.parentElement.className, el: el.parentElement, r: el.getBoundingClientRect() })), bad = [];
  const gap = (p, q) => Math.hypot(p.x + p.width / 2 - q.x - q.width / 2, p.y + p.height / 2 - q.y - q.height / 2) - (p.width + q.width) / 2;
  all.forEach(({ id, el, r }, i) => {
    if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push(`${id} is outside`);
    if (!el.disabled && r.width < 44) bad.push(`${id} is too small`);
    for (const q of all.slice(i + 1)) if (gap(r, q.r) < 0) bad.push(`${id} lies on ${q.id}`);
    for (const other of document.querySelectorAll('.hint, .round-btn, .log, .kids, .stamina')) { const b = other.getBoundingClientRect(); if (b.width && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) bad.push(`${id} lies on ${other.className}`); }
  });
  for (const q of document.querySelectorAll('.sign > i')) { const s = q.getBoundingClientRect(); for (const { id, r } of all) if (gap(s, r) < 0) bad.push(`a sign lies on ${id}`); if (s.left < -8 || s.right > innerWidth + 8) bad.push('a sign is outside'); }
  if (all.length !== wanted) bad.push(`${all.length} buttons`);
  return bad;
}

/** The ring over a job, wherever the furniture is on the screen, with a banner, a card and the buttons: it lies on none of them. Runs in the page, in one go, before the next frame hides it. */
function ringClear(text) {
  const { hud } = window.__tung, bad = [], hit = (r, q) => q.width && q.left < r.right - 1 && q.right > r.left + 1 && q.top < r.bottom - 1 && q.bottom > r.top + 1;
  for (const [title, line] of [['', ''], ['The *door* is quicker', '12 blows for this wall']]) for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.1], [0.95, 0.8], [0.05, 0.6], [0.7, 0.6]]) {
    hud.banner(title, line, { ms: 1e5, rank: 3 }); hud.updateRing(null); hud.blocks = null;
    hud.updateRing({ x: innerWidth * fx, y: innerHeight * fy, k: 0.5, icon: 'bat', text });
    const parts = [...document.querySelectorAll('.work .disc, .work span')].map(el => el.getBoundingClientRect());
    for (const el of document.querySelectorAll('.banner > div, .find > div, .ability:not(.used) .disc, .hud-top > *, .hint')) if (el.checkVisibility({ visibilityProperty: true }) && parts.some(r => hit(r, el.getBoundingClientRect()))) bad.push(`the ring for (${fx}, ${fy})${title && ' under a banner'} lies on ${el.className || el.parentElement.className}`);
    if (parts.some(r => r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight)) bad.push('the ring is outside');
  }
  hud.bannerRank = 0; hud.banner(''); hud.updateRing(null); return bad;
}

async function layout(kind) {
  const { startServer } = await import(path.join(ROOT, 'server/server.js'));
  const server = await startServer({ port: PORT }), touch = kind === 'phone', { context, close } = await openBrowser({ hasTouch: touch, isMobile: touch, viewport: { width: 390, height: 844 } });
  try {
    let page = await openClient(context, `http://localhost:${PORT}`, { name: LONG });
    await page.waitForSelector('#btn-create:enabled');
    /** At every size: nothing under the corner button, at both ends of whatever scrolls, and whatever else must hold. */
    const check = async (state, more = () => [], arg) => {
      for (const [width, height] of SIZES[kind]) {
        await page.setViewportSize({ width, height });
        await sleep(180);
        for (const end of [0, 1e5]) {
          const bad = await page.evaluate(top => { for (const el of document.querySelectorAll('.screen, .board')) el.scrollTop = top; }, end).then(() => page.evaluate(underCorner, end > 0));
          if (bad.length) problems.push(`${width}x${height} ${state}${end ? ', scrolled' : ''}: under the corner button: ${bad.join(', ')}`);
        }
        for (const text of await page.evaluate(more, arg)) problems.push(`${width}x${height} ${state}: ${text}`);
        if (process.env.SHOTS) await photo(page, path.join(process.env.SHOTS, `${state.replace(/\W+/g, '-')}-${width}x${height}.png`), 250);
      }
    };
    const full = () => page.evaluate(() => !!document.fullscreenElement), press = async state => {
      for (const on of [true, false]) { await page.click('#btn-full'); await until(async () => (await full()) === on, 3000, `full screen ${on ? 'on' : 'off'} in the ${state}`); }
    };
    await sleep(2500);                                            // until the logo has been knocked into place
    await check('title');
    await press('title');
    await page.click('#btn-create');
    const { code } = await inGame(page), { sim } = server.rooms.get(code).runner;
    sim.players.find(p => p.bot).name = LONG.replace(/W/g, 'M');
    await page.waitForFunction(() => /MMMM/.test(document.getElementById('lobby-list').textContent));
    await check('lobby', () => {
      const { right } = document.querySelector('.lobby-players').getBoundingClientRect();
      return [...document.querySelectorAll('#lobby-list li > *')].some(el => el.getBoundingClientRect().right > right - 8) ? ['a row of the player list sticks out'] : [];
    });
    await press('lobby');
    await page.click('#btn-rules');
    await check('rules', () => {                                  // scrolled to the end by now
      const el = document.querySelector('#set-mode button[value=bot]'), { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2)) ? [] : ['"A bot" cannot be tapped'];
    });
    await page.click('#btn-rules');
    sim.chooseSeeker = () => sim.humans[0];                       // Ann counts first
    await page.click('#btn-start');
    await see(page, v => v.phase === 'hiding' && v.level === v.seed && v.screen === 'game', 15000, 'the round to start');
    const me = sim.players.find(p => !p.bot), step = async phase => { sim.phaseEnd = sim.t + 60; await see(page, v => v.phase === phase && v.level === v.seed, 15000, phase); await sleep(600); };
    const swap = () => {                                          // the other role, without another house to build
      const other = sim.players.find(p => (me.role === 'seeker' ? p.role === 'hider' : p.role === 'seeker'));
      [me.role, other.role] = [other.role, me.role];
      sim.seekerId = sim.players.find(p => p.role === 'seeker').id;
      sim.place(me, me.x, me.y, me.z);
    };
    await page.waitForFunction(() => window.__tung.input.enabled);
    await check('counting');
    await page.evaluate(() => { for (let i = 0; i < 4; i++) window.__tung.hud.feed('MMMMMMMMMMMMMMMM got bonked', '#fff'); });
    for (const p of sim.players) if (p.bot) p.role === 'hider' && sim.place(p, 20, 0, 20);
    sim.settings.seekSec = 400;
    for (const deed of ['startSwing', 'startCall', 'startSlam', 'enterSpot']) sim[deed] = () => {};       // nobody gets caught in the meantime
    await step('seeking');
    if (me.role !== 'seeker') { swap(); await see(page, v => v.me.role === 'seeker', 3000, 'to be Tung Tung'); await sleep(600); }
    await check('Tung Tung', () => {
      window.__tung.hud.banner('Go and *bonk* them', 'Left thumb walks. Tap what you want to smack.', { ms: 1e5 });
      const div = document.querySelector('.banner > div'), range = document.createRange(), lines = [...div.childNodes].map(n => (n.nodeName === 'SMALL' ? n.firstChild : n)).flatMap(text => { range.selectNode(text); return [...range.getClientRects()]; });
      return [...document.querySelectorAll('.feed li')].some(li => { const r = li.getBoundingClientRect(); return lines.some(l => r.left < l.right && r.right > l.left && r.top < l.bottom && r.bottom > l.top); }) ? ['the messages lie on the banner'] : [];
    });
    await page.evaluate(() => window.__tung.hud.banner(''));
    me.ult = 1; await page.waitForFunction(() => document.querySelector('.hint') && document.querySelectorAll('.ability').length > 1);        // the slam is ready, and something is being said
    await check('Tung Tung may slam', buttons, touch ? 3 : 2);
    await check('ring of Tung Tung', ringClear, '12 to go');
    swap();
    sim.act(sim.seeker, [0, 'none']);
    await see(page, v => v.me.role === 'hider', 3000, 'the other role');
    await page.evaluate(() => window.__tung.hud.roleCard('hider', 0));
    await sleep(300);
    await check('kid');
    // both pockets full and something to search: nothing a thumb may hit lies on something else, with either hand
    Object.assign(me, { bag: [[1, 12], [5, 2]], useReadyAt: 0 });
    for (const lefty of touch ? [false, true] : [false]) {
      await page.evaluate(on => { document.body.classList.toggle('lefty', on); const { game } = window.__tung; game.hud.hideCard(); }, lefty);
      await page.evaluate(on => { window.__tung.input.settings.lefty = on; }, lefty);
      await page.waitForFunction(n => document.querySelectorAll('.ability:not(.used)').length === n, touch ? 2 : 5);
      await check(lefty ? 'armed left' : 'armed right', buttons, touch ? 2 : 5);
      await check(lefty ? 'ring left' : 'ring right', ringClear, 'Tap again: hide');
    }
    await page.evaluate(() => document.body.classList.remove('lefty'));
    // the name of the floor, while it is shown, lies on nothing else
    const up = sim.level.hiderSpawns.find(s => s.storey) ?? sim.level.spots.find(s => s.storey).exit;
    sim.place(me, up.x, up.y, up.z);
    await page.waitForFunction(() => /Upstairs|Attic|Terrace|Balcony/i.test(document.querySelector('.floor-chip').textContent));
    await check('upstairs', () => {
      const chip = document.querySelector('.floor-chip'), boxes = q => [...document.querySelectorAll(q)].flatMap(el => { const range = document.createRange(); range.selectNodeContents(el); return [...range.getClientRects(), el.getBoundingClientRect()].filter(r => r.width && el.className !== 'phase-label' || r.height < 30 && r.width < innerWidth * 0.5); });
      const mine = [...chip.children].map(el => el.getBoundingClientRect()), hit = q => boxes(q).some(r => mine.some(m => m.left < r.right && m.right > r.left && m.top < r.bottom && m.bottom > r.top));
      return ['.log', '.phase-label', '.kids > *', '.callout:not([hidden])', '.round-btn', '.feed li'].filter(hit).map(q => `the floor lies on ${q}`);
    });
    // knocked down: the words lie on none of the buttons
    me.stunUntil = sim.t + 1e6; await page.waitForFunction(() => document.querySelector('.callout.down:not([hidden])'));
    await check('knocked down', () => {
      const r = document.querySelector('.callout').getBoundingClientRect(), hit = el => { const q = el.getBoundingClientRect(); return q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; };
      return [...document.querySelectorAll('.ability .disc, .ability kbd, .ability > em, .banner > div, .meter')].filter(el => el.checkVisibility() && hit(el)).map(el => `"Knocked down" lies on ${el.parentElement.className}`);
    });
    me.stunUntil = 0; await page.waitForFunction(() => document.querySelector('.callout').hidden);
    const spot = sim.level.spots.find(s => s.type === 'wardrobe') ?? sim.level.spots[0];
    Object.assign(me, { spot: spot.id }); sim.place(me, spot.x, spot.y, spot.z);
    await see(page, v => v.me.spot >= 0, 3000, 'to hide');
    // right after finding something: the card lies neither on the sign that gets out nor on the air
    await check('hidden', () => {
      window.__tung.hud.find({ icon: '', title: 'Toy bricks', line: 'Stand well behind it when it goes off. Please.' });
      const r = document.querySelector('.find > div').getBoundingClientRect(), hit = el => { const q = el.getBoundingClientRect(); return q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; };
      return [...document.querySelectorAll('.sign > i, .meter, .kids, .round-btn')].filter(el => el.checkVisibility() && hit(el)).map(el => `what was found lies on ${el.parentElement.className}`);
    });
    me.spot = -1;
    const friend = sim.players.find(p => p.role === 'hider' && p.bot);
    for (const p of sim.players) p.spot = -1;                     // two in one place is a snapshot nobody accepts
    friend.spot = sim.level.spots.find(s => s.type === 'laundry')?.id ?? 0;
    Object.assign(me, { status: 'caught', caughtAt: sim.t - 5000 });
    await page.waitForFunction(() => !document.querySelector('.spectate').hidden);
    await check('watching', () => {
      const el = document.querySelector('.spectate b');
      return el.scrollWidth > el.clientWidth ? [`"${el.textContent}" is cut`] : [];
    });
    for (const p of sim.players) Object.assign(p, { score: 1234, roundScore: 1234 });
    await step('results');
    await page.waitForFunction(() => !document.querySelector('.board').hidden);
    const totals = () => {
      const board = document.querySelector('.board'), box = board.getBoundingClientRect(), last = [...board.querySelectorAll('tr > :last-child')];
      return last.some(el => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right > box.right - 8; }) || board.scrollWidth > board.clientWidth ? ['the totals are cut off'] : [];
    };
    sim.phaseEnd = sim.t + 1e6;
    await check('results', totals);
    sim.results.final = true;
    await check('podium', totals);
    assert.deepEqual(page.errors, []);
    await page.close();
    page = await openClient(context, `http://localhost:${PORT}`, { name: LONG });
    await page.click('#btn-practice');
    await inGame(page);
    await check('practice lobby');
    await page.click('#btn-rules');
    await check('practice rules');
    await page.click('#btn-rules');
    await page.click('#btn-start');
    await see(page, v => v.phase === 'hiding' && v.level === v.seed && v.screen === 'game', 15000, 'practice to start');
    await page.evaluate(() => {
      const { sim } = window.__tung.session.transport.runner, me = sim.players.find(p => !p.bot);
      sim.startSwing = sim.startCall = sim.startSlam = () => {};
      sim.settings.seekSec = 400; sim.phaseEnd = sim.t + 60;
      const wait = setInterval(() => { if (sim.phase !== 'seeking') return; clearInterval(wait); Object.assign(me, { spot: -1, status: 'caught', caughtAt: sim.t - 5000 }); }, 50);
    });
    await page.waitForSelector('.spectate .plank:visible');
    await check('practice watching');
    assert.deepEqual(page.errors, []);
  } finally { await close(); await server.close(); }
}

(async () => {
  for (const kind of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SIZES)) await layout(kind).catch(err => problems.push(`${kind}: ${err.stack}`));
  console.log(problems.join('\n') || 'ok');
  process.exit(problems.length ? 1 : 0);
})();
