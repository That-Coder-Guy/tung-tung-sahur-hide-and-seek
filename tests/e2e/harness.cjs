// Shared parts of the browser scenarios in online.cjs: web servers, pages with the real client, and in-page players that
// move through the real input object. Needs Playwright with Chromium (not a dependency of the game).
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const { setTimeout: sleep } = require('node:timers/promises');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '../..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' blob: https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
  + "font-src https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src data: blob:; connect-src 'self'; worker-src 'self' blob:";

const isTrouble = m => m.type() === 'error' || /\[(host|room|session)\]/.test(m.text());

async function until(test, ms, what) {
  const start = Date.now();
  for (;;) {
    const value = await test();
    if (value) return value;
    if (Date.now() - start > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await sleep(60);
  }
}

// ---- servers ------------------------------------------------------------------------------

/**
 * public/ without the game server, as on claude.ai: no ./api, every file with CORS headers and the content policy. /empty has no game at
 * all. /frame shows the
 * game in a sandboxed iframe with an opaque origin and passes the room mock's messages on to the other pages (iframes
 * with opaque origins cannot share a BroadcastChannel).
 */
async function serveArtifact(port) {
  const frame = `<!doctype html><title>host page</title><style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style>
<iframe src="/index.html" sandbox="allow-scripts allow-pointer-lock allow-forms" allow="fullscreen; autoplay; clipboard-write; gamepad"></iframe>
<script>const c = new BroadcastChannel('mock-room'), f = document.querySelector('iframe');
f.src += location.hash;
addEventListener('message', e => { if (e.source === f.contentWindow) c.postMessage(e.data); });
c.onmessage = e => f.contentWindow.postMessage(e.data, '*');</script>`;
  const server = http.createServer(async (req, res) => {
    const file = req.url.split(/[?#]/)[0].replace(/\/$/, '/index.html');
    if (file === '/empty') { res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>crowd</title>'); return; }
    if (file === '/frame') { res.writeHead(200, { 'Content-Type': 'text/html' }).end(frame); return; }
    try {
      const body = await readFile(path.join(ROOT, 'public', path.normalize(file)));
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': CSP, 'Access-Control-Allow-Origin': '*' }).end(body);
    } catch { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }).end(); }
  });
  await new Promise((done, fail) => server.once('error', fail).listen(port, done));
  return { url: `http://localhost:${port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** The real `node server/server.js` as a child process. */
async function spawnGameServer(port) {
  const child = spawn(process.execPath, ['server/server.js'], { cwd: ROOT, env: { ...process.env, PORT: port } });
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d; });
  const exited = new Promise(done => child.on('exit', done));
  await until(() => out.includes('localhost'), 8000, 'the server to start');
  return { url: `http://localhost:${port}`, stop: async () => { child.kill('SIGTERM'); await exited; return out; } };
}

// ---- things that run in the page ----------------------------------------------------------

/** Lets a test hide a tab: visibility, no animation frames, page timers at 1 Hz. Workers keep their pace, as in Chrome. */
function installVisibility() {
  const raf = window.requestAnimationFrame.bind(window), timeout = window.setTimeout.bind(window), interval = window.setInterval.bind(window);
  let hidden = false, held = [];
  window.__steadyTimers = { setTimeout: timeout, setInterval: interval };
  Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  window.requestAnimationFrame = fn => (hidden ? held.push(fn) : raf(fn));
  window.setTimeout = (fn, ms, ...a) => timeout(fn, hidden ? Math.max(1000, ms ?? 0) : ms, ...a);
  window.setInterval = (fn, ms, ...a) => { let last = 0; return interval(() => { const now = performance.now(); if (!hidden || now - last >= 1000) { last = now; fn(...a); } }, ms); };
  window.__setHidden = on => {
    hidden = on;
    window.__mockRoom?.setHidden(on);
    document.dispatchEvent(new Event('visibilitychange'));
    if (!on) for (const fn of held.splice(0)) raf(fn);
  };
}

/** Software WebGL is far too slow for several pages at once: draw calls do nothing until a test wants to look (photo()). */
function installDrawSwitch() {
  const gl = WebGL2RenderingContext.prototype;
  window.__draw = false;
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) {
    const real = gl[name];
    gl[name] = function (...args) { if (window.__draw) real.apply(this, args); };
  }
}

/** Plays through the same input object as keyboard, mouse and touch. mode: 'idle' | 'hands' | 'wander' | 'chase' | 'go' (to window.pilot.goal). */
function installPilot() {
  const pilot = window.pilot = { mode: 'idle', goal: null, walked: 0, hosting: '' };
  const near = p => Math.hypot(p.x - last.x, p.z - last.z) + 3 * Math.abs(p.y - last.y);          // another floor is far away
  let tappedAt = -1e9;
  const tapE = () => { const { input } = window.__tung, now = performance.now(); if (now < tappedAt + 500) return; tappedAt = now; input.hold('interact', true); input.press('interact'); setTimeout(() => input.hold('interact', false), 90); };
  let nav, planks, path = null, plannedAt = 0, last = null, still = 0;
  setInterval(async () => {
    const { input, game: g, session } = window.__tung ?? {};
    if (!input) return;
    if (pilot.mode === 'hands') return;                                               // the test plays
    if (!!session?.isHost !== pilot.hosting.endsWith('+')) pilot.hosting += ` ${(performance.now() / 1000).toFixed(1)}s/${session?.snapshot?.term ?? 0}${session?.isHost ? '+' : '-'}`;
    nav ??= await import(new URL('js/shared/nav.js', document.baseURI).href);
    planks ??= await import(new URL('js/ui/target.js', document.baseURI).href);
    const me = g?.me, a = g?.actor, S = session?.snapshot;
    if (!me || !a || !S || !g.alive || g.busy || !input.enabled || pilot.mode === 'idle') { input.setMove(0, 0); input.hold('sprint', false); return; }
    const moved = last ? Math.hypot(a.x - last.x, a.z - last.z, a.y - last.y) : 0, now = performance.now();
    if (moved < 1) pilot.walked += moved;
    still = moved < 0.02 ? still + 1 : 0;
    last = { x: a.x, y: a.y, z: a.z };
    const prey = S.players.filter(p => p.role === 'hider' && p.status === 'alive').sort((p, q) => near(p) - near(q))[0];
    if (pilot.mode === 'chase' && prey && near(prey) < 1.9) {
      input.yaw = Math.atan2(-(prey.x - a.x), -(prey.z - a.z));
      input.setMove(0, 0.4);
      input.press('primary');
      return;
    }
    const goal = pilot.mode === 'chase' ? prey : pilot.goal;
    if (!path?.length || still > 12 || (pilot.mode !== 'wander' && now - plannedAt > 700)) {
      if (still > 12) { input.press('jump'); still = 0; }
      const to = pilot.mode === 'wander' ? nav.randomReachable(g.world, Math.random, a) : goal;
      path = to && nav.findPath(g.world, { x: a.x, y: a.y, z: a.z }, { x: to.x, y: to.y ?? 0, z: to.z }, { role: me.role });
      plannedAt = now;
    }
    if (me.role === 'seeker' && planks.boardsAhead(g.world, a, input.yaw) >= 0) input.press('primary');
    if (g.target?.tap?.kind === 'door' && !g.world.doors[g.target.tap.id]) tapE();
    while (path?.length && Math.hypot(path[0].x - a.x, path[0].z - a.z) < 0.35 && Math.abs(path[0].y - a.y) < 1) path.shift();
    if (!path?.length) { input.setMove(0, 0); return; }
    input.yaw = Math.atan2(-(path[0].x - a.x), -(path[0].z - a.z));
    if (path[0].vault || path[0].hop) input.press('jump');
    input.hold('sprint', !pilot.walk);
    input.setMove(0, 1);
  }, 50);
}

/** Several players without a picture in one page: real sessions, physics and paths, one connection to the room each. */
async function runCrowd({ code, names }) {
  const [{ createSession }, { getLevel }, nav, { makeWorld, applyChange, createActor, stepActor }, { moveMods }] = await Promise.all(
    ['net/session', 'shared/level', 'shared/nav', 'shared/physics', 'shared/sim'].map(m => import(`${location.origin}/js/${m}.js`)));
  let world = null;
  const crowd = window.crowd = await Promise.all(names.map(async (name, i) => {
    const mock = window.__openMockRoom(`crowd-${i}-with-a-long-id`);
    return { mock, session: await createSession({ backend: { kind: 'room', room: mock.room }, code, name, color: i }), actor: null, ep: -1, path: null, still: 0 };
  }));
  setInterval(() => {
    for (const c of crowd) {
      const S = c.session.snapshot, me = S?.players.find(p => p.id === c.session.selfId);
      if (!me) continue;
      if (S.phase === 'lobby') { c.session.send({ ...me }); continue; }
      if (world?.level.seed !== S.seed) world = makeWorld(getLevel(S.seed));
      world.doors = S.doors; applyChange(world, world.ruin.sync(S.log)); world.boards = S.boards;
      if (c.ep !== me.ep || !c.actor) { c.actor = createActor(me.role === 'seeker' ? 'seeker' : 'hider', me.x, me.z, me.yaw); c.actor.y = me.y; c.ep = me.ep; c.path = null; }
      const a = c.actor;
      if (!c.path?.length) { const to = nav.randomReachable(world, Math.random, a); c.path = to && nav.findPath(world, a, to); }
      while (c.path?.length && Math.hypot(c.path[0].x - a.x, c.path[0].z - a.z) < 0.4 && Math.abs(c.path[0].y - a.y) < 1) c.path.shift();
      const goal = c.path?.[0], x = a.x, z = a.z, yaw = goal ? Math.atan2(-(goal.x - a.x), -(goal.z - a.z)) : a.yaw;
      stepActor(world, a, { mx: 0, mz: goal ? 1 : 0, yaw, pitch: 0, sprint: true, jump: c.still > 10 || !!(goal?.vault || goal?.hop), crouch: false }, 0.05, moveMods(S, me, c.session.now()));
      c.still = Math.hypot(a.x - x, a.z - z) < 0.02 ? c.still + 1 : 0;
      if (c.still > 20) c.path = null;
      if (Math.random() < 0.02) c.session.action(['taunt', 'use', 'slam', 'call'][Math.floor(Math.random() * 4)]);
      const door = world.level.doors.find(d => !world.doors[d.id] && Math.abs(d.y - a.y) < 1.6 && Math.hypot(d.x - a.x, d.z - a.z) < 1.5);
      if (door && Math.random() < 0.2) c.session.action('door', door.id);
      c.session.send({ ep: c.ep, x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: 0, crouch: false, sprint: a.sprinting, air: !a.grounded, moving: true });
    }
  }, 50);
}

// ---- pages --------------------------------------------------------------------------------

/** One browser with one context, so all pages share storage rules, BroadcastChannel and cookies like tabs of one person. options: for the context. */
async function openBrowser(options) {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 480, height: 270 }, ...options });
  context.setDefaultTimeout(15000);
  const { FONTS } = process.env;                 // a folder with a copy of the web fonts: css.css and the files it names; without it the pages use system fonts
  await context.route(/fonts\.(googleapis|gstatic)\.com/, r => (!FONTS ? r.fulfill({ contentType: 'text/css', body: '' })
    : r.fulfill({ path: path.join(FONTS, /googleapis/.test(r.request().url()) ? 'css.css' : path.basename(new URL(r.request().url()).pathname)), headers: { 'Access-Control-Allow-Origin': '*' } })));
  return { browser, context, close: () => browser.close() };
}

/**
 * A page with the real client, waiting on the title screen. room: options for the room mock ({ latency, drop, startDelay, answer }),
 * or nothing for a page without window.claude. worker: practice
 * runs in its worker, as for players.
 * All errors the page reports end up in page.errors.
 */
async function openClient(context, url, { name, room, hash = '', framed = false, worker = false } = {}) {
  const page = await context.newPage();
  page.errors = [];
  page.name = name;
  page.on('console', m => { if (isTrouble(m)) page.errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', e => page.errors.push(`uncaught: ${e.message}`));
  if (!worker) await page.addInitScript(() => { window.__hostInPage = true; });       // practice games let the tests into their rules
  await page.addInitScript(installVisibility);
  await page.addInitScript(installPilot);
  await page.addInitScript(installDrawSwitch);
  await page.addInitScript(who => { try { localStorage.setItem('tung-sahur-prefs', JSON.stringify({ name: who, quality: 'low', volume: 0 })); } catch { /* opaque origin */ } }, name);
  if (room) {
    await page.addInitScript(o => { window.__mockRoomOptions = o; }, room);
    await page.addInitScript({ path: path.join(__dirname, '../helpers/mock-room-browser.js') });
  }
  await page.goto(url + (framed ? '/frame' : '/') + hash);
  page.game = framed ? await until(() => page.frames().find(f => f !== page.mainFrame() && /index/.test(f.url())), 5000, 'the frame') : page;
  await page.game.waitForFunction(() => document.body.dataset.screen === 'title', null, { timeout: 30000 });
  await page.game.fill('#name', name);             // the tabs share one localStorage, so the saved name may be somebody else's
  return page;
}

/** What the player on this page sees, in a form that can be compared between pages. */
const look = page => page.game.evaluate(() => {
  const { session: s, game: g } = window.__tung, S = s?.snapshot;
  if (!S) return { status: s?.status ?? 'none', screen: document.body.dataset.screen, note: document.getElementById('net-note').textContent };
  const me = S.players.find(p => p.id === s.selfId);
  return {
    status: s.status, screen: document.body.dataset.screen, id: s.selfId, code: s.code, host: s.isHost, term: S.term, t: S.t, now: s.now(), phase: S.phase, round: S.round, seed: S.seed,
    left: S.phaseEnd - S.t, results: S.results, seeker: S.seekerId, me: me && { role: me.role, status: me.status, x: me.x, y: me.y, z: me.z, score: me.score, ult: me.ult, spot: me.spot, ep: me.ep },
    players: S.players.map(p => ({ id: p.id, name: p.name, bot: p.bot, role: p.role, status: p.status, score: p.score, seeks: p.seeks, catches: p.catches, ult: p.ult, x: p.x, y: p.y, z: p.z })),
    log: S.log.join(), world: g.world?.ruin.log.join() ?? '', ruin: g.world?.ruin.checksum() ?? 0, damage: g.world?.ruin.pieces.map(p => (g.world.ruin.isGone(p.id) ? 2 : g.world.ruin.ver[p.id] ? 1 : 0)).join('') ?? '', doors: g.world?.doors.map(Number).join(''), snapDoors: S.doors.map(Number).join(''),
    boards: S.boards.join(''), worldBoards: g.world?.boards ? Array.from(g.world.boards).join('') : '', building: S.players.filter(p => p.job === 2).map(p => [p.id, p.jobId]), planks: me?.planks,
    level: g.loadedSeed, walked: window.pilot.walked,
  };
});
const inGame = (page, screens = /lobby|game/, ms = 20000) => until(async () => { const v = await look(page); return screens.test(v.screen) && v.me && v; }, ms, `${page.name} to be in the game`);
const see = (page, test, ms, what) => until(async () => { const v = await look(page); return v.phase && test(v) && v; }, ms, `${page.name}: ${what}`);
const act = (page, ...action) => page.game.evaluate(a => window.__tung.session.action(...a), action);
const press = (page, name) => page.game.evaluate(n => window.__tung.input.press(n), name);
const hold = (page, name, on) => page.game.evaluate(([n, o]) => window.__tung.input.hold(n, o), [name, on]);
const fly = (page, mode, goal = null) => page.game.evaluate(([m, g]) => Object.assign(window.pilot, { mode: m, goal: g }), [mode, goal]);

/** A real picture of the page, taken after a few drawn frames. */
async function photo(page, file, wait = 2500) {
  await page.game.evaluate(() => { window.__draw = true; });
  await sleep(wait);
  await page.screenshot({ path: file, timeout: 20000 });
  await page.game.evaluate(() => { window.__draw = false; });
}

/** Seven or so players in one light page. */
async function openCrowd(context, url, code, names, room) {
  const page = await context.newPage();
  page.errors = [];
  page.name = 'Crowd';
  page.on('pageerror', e => page.errors.push(`uncaught: ${e.message}`));
  page.on('console', m => { if (isTrouble(m)) page.errors.push(m.text().slice(0, 300)); });
  await page.addInitScript(o => { window.__mockRoomOptions = o; }, room);
  await page.addInitScript({ path: path.join(__dirname, '../helpers/mock-room-browser.js') });
  await page.goto(`${url}/empty`);
  await page.evaluate(runCrowd, { code, names });
  return page;
}

module.exports = { ROOT, sleep, until, serveArtifact, spawnGameServer, openBrowser, openClient, openCrowd, look, inGame, see, act, press, hold, fly, photo };
