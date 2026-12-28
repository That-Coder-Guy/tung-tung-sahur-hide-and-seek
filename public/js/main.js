// Page logic around the game: loading, title menu, lobby, dialogs, preferences, and joining or leaving sessions.
import { PLAYER_COLORS, SETTING_LIMITS, MAX_PLAYERS, PHASE } from './shared/constants.js';
import { h, ICONS, SAHUR_FACE, kidFace } from './ui/icons.js';
import { ROLE_TEXT } from './ui/copy.js';
import { Hud, keyList } from './hud.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';

const $ = id => document.getElementById(id);
const PREFS_KEY = 'tung-sahur-prefs', TITLE_SEED = 7;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const prefs = loadPrefs();
const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage blocked: preferences last for this visit */ } };

let game = null, session = null, backend = null, net = null, stopRooms = null, joining = false, slowService = false, lobbyKey = '';
const canvas = $('view'), hudRoot = $('hud');
const audio = new AudioEngine(prefs);
const input = new Input(canvas, prefs);
const hud = new Hud(hudRoot, {
  press: name => input.press(name),
  hold: (pointerId, name) => input.holdWith(pointerId, name),
  menu: () => openPause(),
});

function loadPrefs() {
  const base = { name: '', color: Math.floor(Math.random() * PLAYER_COLORS.length), sensitivity: 1, volume: 0.7, invert: false, quality: 'auto', tips: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
    for (const k of Object.keys(base)) if (typeof saved[k] === typeof base[k] && Array.isArray(saved[k]) === Array.isArray(base[k])) base[k] = saved[k];
  } catch { /* first visit or storage blocked */ }
  if (!PLAYER_COLORS[base.color]) base.color = 0;
  return base;
}

// ---- screens ------------------------------------------------------------------------------

/** 'title' | 'lobby' | 'game' */
function show(screen) {
  if (document.body.dataset.screen === screen) return syncInput();
  document.body.dataset.screen = screen;
  $('title').hidden = screen !== 'title';
  $('lobby').hidden = screen !== 'lobby';
  hudRoot.hidden = screen !== 'game';
  syncInput();
  if (screen !== 'game') { input.releaseAll(); input.unlock(); }
  if (screen === 'lobby') { showRules(false); $('btn-start').focus({ preventScroll: true }); }
}
function syncInput() {
  const on = document.body.dataset.screen === 'game' && !document.querySelector('dialog[open]') && !loading;
  if (input.enabled && !on) input.releaseAll();
  if (on && !input.enabled) canvas.focus({ preventScroll: true });       // so that Space and Enter reach the game, not a button
  input.enabled = on;
}

let loading = true;
function setLoading(text, failed = false) {
  const box = $('loading');
  loading = !!text;
  box.classList.toggle('gone', !text);
  box.classList.toggle('failed', failed);
  if (text) { $('loading-text').textContent = failed ? 'The night is off' : text; $('loading-detail').textContent = failed ? text : ''; }
  syncInput();
}

function note(text) { $('net-note').textContent = text; }

// ---- sessions -------------------------------------------------------------------------------

const playerName = () => prefs.name.trim() || 'Night owl';
const JOIN_ERRORS = {
  bad_code: 'That code does not look right. Codes are 3 to 12 letters or digits.', full: 'That game is full.', server_full: 'The server is busy right now. Please try again in a minute.',
  unreachable: 'The game server did not answer. Please try again.', limit_reached: 'Too many games are open right now. Please try again in a minute.', no_backend: 'Online play is not available here.',
};

async function enter(mode, code) {
  if (joining || !game) return;
  joining = true;
  audio.unlock(); audio.play('click');
  setLoading(mode === 'solo' ? 'Setting up practice' : code ? 'Joining the game' : 'Opening a new game');
  try {
    const next = await net.createSession({ backend: mode === 'solo' ? { kind: 'none' } : backend, mode, code, name: playerName(), color: prefs.color, visible: () => document.visibilityState !== 'hidden' });
    session = next;
    session.on('error', e => { leave(JOIN_ERRORS[e.code] ?? `The connection was closed (${e.message}).`); });
    await firstSnapshot(session);
    if (session !== next) return;                             // failed or left while waiting
    game.attach(session);
    lobbyKey = '';
    session.on('snapshot', renderLobby);
    if (mode === 'online') setHash(session.code);
    show(session.snapshot.phase === PHASE.LOBBY ? 'lobby' : 'game');
    renderLobby(session.snapshot);
  } catch (err) {
    session?.leave(); session = null;
    show('title');
    note(JOIN_ERRORS[err.code] ?? 'Joining did not work. Please try again.');
  } finally {
    joining = false;
    if (!game.busy) setLoading(null);
  }
}

function firstSnapshot(s) {
  return s.snapshot ? Promise.resolve() : new Promise((done, fail) => {
    const timer = setTimeout(() => { off(); fail(Object.assign(new Error('timeout'), { code: 'unreachable' })); }, 20000);
    const off = s.on('snapshot', () => { clearTimeout(timer); off(); done(); });
  });
}

function leave(message) {
  const old = session;
  session = null;
  old?.leave();
  game.detach();
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  setHash('');
  show('title');
  if (message) note(message); else announceBackend();
}

function setHash(code) { try { history.replaceState(null, '', code ? `#${code.toLowerCase()}` : location.pathname + location.search); } catch { /* sandboxed: the code is still shown */ } }
const hashCode = () => { const m = /^#([a-z0-9]{3,12})$/i.exec(location.hash); return m ? m[1].toUpperCase() : ''; };

// ---- title -----------------------------------------------------------------------------------

function buildTitle() {
  $('name').value = prefs.name;
  $('name').addEventListener('input', e => { prefs.name = e.target.value; savePrefs(); });
  const names = ['Coral', 'Yellow', 'Mint', 'Sky', 'Lilac', 'Pink', 'Cream', 'Lime', 'Orange', 'Aqua'];
  $('colors').append(...PLAYER_COLORS.map((c, i) => {
    const swatch = h('span'), radio = h('input', { type: 'radio', name: 'color', value: String(i), checked: i === prefs.color, 'aria-label': names[i], onchange: () => { prefs.color = i; savePrefs(); audio.play('click'); } });
    swatch.style.setProperty('--c', c);
    return h('label', {}, radio, swatch);
  }));
  $('code').value = hashCode();
  $('btn-practice').addEventListener('click', () => enter('solo'));
  $('btn-create').addEventListener('click', () => enter('online'));
  $('menu').addEventListener('submit', e => {
    e.preventDefault();
    const code = $('code').value.trim();
    if (document.activeElement === $('name')) return $('name').blur();
    if (!code) { note('Type the code your friend gave you, then press Join.'); return $('code').focus(); }
    if (backend && backend.kind !== 'none') enter('online', code);
  });
  $('btn-how').addEventListener('click', () => { $('how').showModal(); });
  $('btn-options').addEventListener('click', openPause);
  addEventListener('hashchange', () => { if (!session && hashCode()) $('code').value = hashCode(); });
}

function announceBackend() {
  const online = !!backend && backend.kind !== 'none';
  $('btn-create').disabled = $('btn-join').disabled = !online;
  const invited = online && !!hashCode();                       // the one button this visitor needs is red
  $('menu').classList.toggle('invited', invited);
  $('btn-join').classList.toggle('coral', invited); $('btn-create').classList.toggle('coral', online && !invited); $('btn-practice').classList.toggle('coral', !online);
  if (!backend) note(slowService ? 'The online game service has not answered yet. You can practise with bots meanwhile.' : 'Looking for the online game service. Practice is ready now.');
  else if (!online) note('Online play is not available on this page, but you can practise with bots.');
  else note(hashCode() ? `You were invited to game ${hashCode()}. Press Join to go in.` : 'Create a game and share its code. 2 to 10 players.');
  stopRooms?.(); stopRooms = null;
  if (online && !session) stopRooms = net.listRooms(backend, renderRooms);
}

function renderRooms(list) {
  $('rooms').hidden = !list.length;
  $('room-list').replaceChildren(...list.slice(0, 20).map(r => h('li', {}, h('button', { type: 'button', onclick: () => enter('online', r.code) },
    h('b', {}, String(r.code)), h('span', {}, String(r.host ?? '')), h('small', {}, `${r.players} of ${r.max}, ${r.phase === PHASE.LOBBY ? 'in the lobby' : 'playing'}`)))));
}

// ---- lobby -------------------------------------------------------------------------------------

const RULES = [
  { key: 'hideSec', label: 'Time to hide', unit: 's', step: 5 },
  { key: 'seekSec', label: 'Time to seek', unit: 's', step: 15 },
  { key: 'rounds', label: 'Rounds', step: 1, zero: 'Everyone seeks once' },
  { key: 'bots', label: 'Bots', step: 1, zero: 'None' },
];
const MODES = [['rotate', 'Take turns'], ['bot', 'A bot']];

function buildLobby() {
  $('lobby-settings').append(...RULES.map(({ key, label, step }) => {
    const [min, max] = SETTING_LIMITS[key];
    return h('div.setting', {}, h('label', { htmlFor: `set-${key}` }, label, h('output', { id: `out-${key}` })),
      h('input', { type: 'range', id: `set-${key}`, min, max, step, oninput: e => { ruleText(key, +e.target.value); }, onchange: e => { session?.action('settings', { [key]: +e.target.value }); } }));
  }), h('div.setting', {}, h('span', {}, 'Who is Sahur?'), h('div.seg', { id: 'set-mode', role: 'group', 'aria-label': 'Who is Sahur?' },
    ...MODES.map(([mode, label]) => h('button', { type: 'button', value: mode, onclick: () => { audio.play('click'); session?.action('settings', { seekerMode: mode }); } }, label)))));
  $('btn-copy').addEventListener('click', copyInvite);
  resetCopy();
  $('btn-start').addEventListener('click', () => { audio.unlock(); audio.play('knock'); input.lock(); session?.action('start'); });
  $('btn-rules').addEventListener('click', () => { audio.play('click'); showRules($('lobby-rules').hidden); });
  $('btn-lobby-leave').addEventListener('click', () => leave());
}
function showRules(on) {
  $('lobby-rules').hidden = !on;
  $('btn-rules').setAttribute('aria-expanded', String(on));
  $('btn-rules').textContent = on ? 'Hide the rules' : session && session.snapshot?.leaderId !== session.selfId ? 'See the rules' : 'Change the rules';
  if (on) $('lobby-rules').scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
}
function ruleText(key, value) {
  const r = RULES.find(q => q.key === key), max = SETTING_LIMITS.bots[1];
  const zero = key === 'rounds' && session?.mode === 'solo' ? 'One as each role' : r.zero;
  $(`out-${key}`).textContent = value === 0 && zero ? zero : key === 'bots' && value === max ? `Up to ${value}` : `${value}${r.unit ? ` ${r.unit}` : ''}`;
}

/** Redraws the lobby only when something it shows has changed. */
function renderLobby(S) {
  if (!session || S.phase !== PHASE.LOBBY) return;
  const me = session.selfId, leads = S.leaderId === me, solo = session.mode === 'solo';
  const key = JSON.stringify([leads, S.settings, S.players.map(p => [p.id, p.name, p.color])]);
  if (key === lobbyKey) return;
  lobbyKey = key;
  $('lobby-kind').textContent = solo ? 'Just you and the bots' : 'Game code';
  $('lobby-code').textContent = solo ? 'Practice' : session.code;
  $('btn-copy').hidden = solo;
  $('lobby-hint').textContent = solo ? 'You play one round as Sahur and one as a kid.' : backend.kind === 'ws' ? 'Copy the link and send it to your friends.' : 'Friends open this same page and type the code.';
  $('lobby-count').textContent = `Players, ${S.players.length} of ${MAX_PLAYERS}`;
  $('lobby-list').replaceChildren(...S.players.map(p => {
    const li = h('li', { svg: kidFace(PLAYER_COLORS[p.color]) });
    li.append(h('span.pname', {}, p.name), p.id === me ? h('span.tag', {}, 'You') : p.bot ? h('span.tag', {}, 'Bot') : '');
    if (p.id === S.leaderId && !solo) li.append(h('span.tag.lead', { svg: ICONS.crown }, 'Leader'));
    return li;
  }));
  for (const { key: k } of RULES) {
    const el = $(`set-${k}`);
    el.disabled = !leads;
    if (document.activeElement !== el || !leads) el.value = String(S.settings[k]);
    ruleText(k, S.settings[k]);
  }
  for (const b of $('set-mode').children) { b.disabled = !leads; b.setAttribute('aria-pressed', String(b.value === S.settings.seekerMode)); }
  const leader = S.players.find(p => p.id === S.leaderId);
  $('btn-start').hidden = !leads;
  $('lobby-wait').textContent = leads ? '' : `Waiting for ${leader?.name ?? 'the leader'} to start`;
  $('lobby-wait').hidden = leads;
  showRules(!$('lobby-rules').hidden);
}

function resetCopy() { $('btn-copy').innerHTML = ICONS.copy; $('btn-copy').append(backend?.kind === 'ws' ? 'Copy link' : 'Copy code'); }
async function copyInvite() {
  const text = backend?.kind === 'ws' ? `${location.origin}${location.pathname}#${session.code.toLowerCase()}` : session.code;
  try {
    await navigator.clipboard.writeText(text);
    $('btn-copy').innerHTML = ICONS.check; $('btn-copy').append('Copied');
  } catch {                                                    // refused: select the code so it can be copied by hand
    getSelection()?.selectAllChildren($('lobby-code'));
    $('btn-copy').textContent = 'Select and copy';
  }
  setTimeout(resetCopy, 1800);
}

// ---- dialogs --------------------------------------------------------------------------------------

function buildDialogs() {
  for (const b of document.querySelectorAll('[data-close]')) { b.innerHTML = ICONS.close; b.addEventListener('click', () => b.closest('dialog').close()); }
  for (const d of document.querySelectorAll('dialog')) {
    d.addEventListener('close', () => { if (d.id === 'pause') pauseSolo(false); syncInput(); });
    d.addEventListener('click', e => { if (e.target === d) d.close(); });       // a click on the backdrop
  }
  buildHow();
  const slider = (label, key, min, max, step, format, apply) => {
    const out = h('output', {}, format(prefs[key]));
    return h('div.setting', {}, h('label', { htmlFor: `pref-${key}` }, label, out),
      h('input', { type: 'range', id: `pref-${key}`, min, max, step, value: String(prefs[key]), oninput: e => { prefs[key] = +e.target.value; out.textContent = format(prefs[key]); apply?.(prefs[key]); savePrefs(); } }));
  };
  const choice = (label, key, options, hint) => {
    const buttons = options.map(([value, text]) => h('button', { type: 'button', 'aria-pressed': String(prefs[key] === value), onclick: () => {
      prefs[key] = value; savePrefs(); audio.play('click');
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === value)));
      if (key === 'quality') game?.applyQuality();
    } }, text));
    return h('div.setting', {}, h('span', {}, label), h('div.seg', { role: 'group', 'aria-label': label }, ...buttons), hint && h('p', {}, hint));
  };
  $('pause-body').append(
    slider('Volume', 'volume', 0, 1, 0.05, v => (v ? `${Math.round(v * 100)}%` : 'Off'), v => audio.setVolume(v)),
    slider('Look sensitivity', 'sensitivity', 0.3, 2.5, 0.1, v => `${v.toFixed(1)}x`),
    choice('Look up and down', 'invert', [[false, 'Normal'], [true, 'Inverted']]),
    choice('Graphics', 'quality', [['auto', 'Automatic'], ['high', 'High'], ['low', 'Low']]));
  $('btn-resume').addEventListener('click', () => { $('pause').close(); if (document.body.dataset.screen === 'game') input.lock(); });
  $('btn-leave').addEventListener('click', () => leave());
  $('btn-to-lobby').addEventListener('click', () => { session?.action('lobby'); $('pause').close(); });
}

function buildHow() {
  const column = role => h('section', {}, h('h3', { svg: role === 'seeker' ? SAHUR_FACE : kidFace(PLAYER_COLORS[2]) }, h('span', {}, role === 'seeker' ? 'As Sahur' : 'As a kid')), h('p', {}, ROLE_TEXT[role].goal), keyList(role, input.touch));
  $('how-body').replaceChildren(h('div.roles', {}, column('hider'), column('seeker')),
    h('p.how-foot', {}, input.touch ? 'Left thumb moves, push the stick past its rim to run. Drag on the right to look around.' : 'Move with W A S D, look with the mouse, Space jumps. V switches to first person, Tab shows the scores.'));
}

/** Practice games really pause. Online the night goes on without you. */
function pauseSolo(on) { if (session?.mode === 'solo') session.transport?.runner?.setPaused(on); }

function openPause() {
  if ($('pause').open || joining) return;
  const inGame = document.body.dataset.screen === 'game', S = session?.snapshot;
  $('pause-title').textContent = !inGame ? 'Settings' : session.mode === 'solo' ? 'Paused' : 'Menu';
  $('btn-to-lobby').textContent = session?.mode === 'solo' ? 'Back to the lobby' : 'End match for everyone';
  $('btn-resume').textContent = inGame ? 'Back to the game' : 'Done';
  $('btn-leave').hidden = !inGame;
  $('btn-to-lobby').hidden = !(inGame && S?.leaderId === session?.selfId);
  input.unlock();
  $('pause').showModal();
  $('btn-resume').focus();
  if (inGame) pauseSolo(true);
  syncInput();
}

// ---- start ----------------------------------------------------------------------------------------

function applyTouch() { document.body.classList.toggle('touch', input.touch); hud.setTouch(input.touch); buildHow(); }

async function boot() {
  buildTitle(); buildLobby(); buildDialogs(); applyTouch();
  input.on('touchmode', applyTouch);
  input.on('stick', s => hud.stick(s));
  // leaving pointer lock with Esc is how people ask for the menu
  input.on('unlocked', () => { if (document.body.dataset.screen === 'game' && input.enabled && document.hasFocus() && game?.phase !== PHASE.RESULTS) openPause(); });
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => audio.unlock(), { capture: true });
  document.addEventListener('visibilitychange', () => {
    audio.suspend(document.hidden);
    if (!document.hidden) return;
    input.releaseAll();
    if (session?.mode === 'solo' && document.body.dataset.screen === 'game') openPause();
  });

  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) throw Object.assign(new Error('no webgl'), { webgl: true });
    const info = gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const [{ Game }, session_] = await Promise.all([import('./game.js'), import('./net/session.js')]);
    net = session_;
    game = new Game({
      canvas, hud, audio, input, settings: prefs, saveSettings: savePrefs, gpu, reducedMotion, onMenu: openPause, onLoading: setLoading,
      onMode: phase => { if (session) show(phase === PHASE.LOBBY ? 'lobby' : 'game'); },
    });
    await game.loadLevel(TITLE_SEED, 'Waking the village');
  } catch (err) {
    console.error(err);
    setLoading(err.webgl ? 'Your browser could not start 3D graphics (WebGL 2). Turn on hardware acceleration or try another browser.' : 'Something went wrong while loading the game. Please reload the page.', true);
    return;
  }
  setLoading(null);
  show('title');
  findBackend();
}

/** The page was reloaded in the middle of a game on a server that still knows this tab. */
function wasPlaying() {
  try { return backend.kind === 'ws' && !session && !!hashCode() && performance.getEntriesByType('navigation')[0]?.type === 'reload' && !!sessionStorage.getItem(`tung-token-${hashCode()}`); } catch { return false; }
}

/** On claude.ai the answer can take a minute. A plain server that was too busy to answer in time gets a few more chances. */
async function findBackend() {
  setTimeout(() => { slowService = true; if (!backend && !session) announceBackend(); }, 15000);
  for (let tries = 0; tries < 4; tries++) {
    backend = await net.detectBackend().catch(() => ({ kind: 'none' }));
    resetCopy();
    if (!session) announceBackend();
    if (wasPlaying()) enter('online', hashCode());               // Sahur is only waited for a few seconds
    if (backend.kind !== 'none') return;
    await new Promise(done => setTimeout(done, 6000));
  }
}

/** For automated tests: read-only handles plus the input object, which can be driven with setMove/hold/press/look. */
window.__tung = {
  get session() { return session; }, get game() { return game; }, get level() { return game?.level ?? null; }, get backend() { return backend; },
  input, audio, hud, enter, leave,
};

boot();
