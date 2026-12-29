// Page logic around the game: loading, title menu, lobby, dialogs, preferences, and joining or leaving sessions.
import { PLAYER_COLORS, SETTING_LIMITS, MAX_PLAYERS, PHASE, PLAY_URL } from './shared/constants.js';
import { h, ICONS } from './ui/icons.js';
import { TUNG_FACE } from './ui/portraits.js';
import { kidFace, kidName, shortName } from './ui/faces.js';
import { goalText, lobbyHint, roundsText, walkingThumb } from './ui/copy.js';
import { Hud, keyList } from './hud.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { Narrator } from './voice.js';
import { createCaptions } from './ui/captions.js';
import { KIDS } from './shared/kids-data.js';
import { Wake, buzz, canBuzz, canFill, isFull, isPhoneApple, toggleFull } from './ui/device.js';
import { PageSim, prepareLevel, onLevel } from './levels.js';
import { hireHost, fireHost } from './workers.js';
import { prepareNav } from './shared/nav.js';
import { nextSeed } from './shared/sim.js';

const $ = id => document.getElementById(id);
const FONTS = 'https://fonts.googleapis.com/css2?family=Titan+One&family=Nunito:wght@700..900&display=swap';
const PREFS_KEY = 'tung-sahur-prefs';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const prefs = loadPrefs();
const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage blocked: preferences last for this visit */ } };

let game = null, session = null, backend = null, net = null, stopRooms = null, joining = false, slowService = false, lobbyKey = '';
let expecting = false;                                           // came with a code and has not met anybody yet
// the houses that look best behind the title, by the score of ui/stage.js
const TITLE_SEEDS = [66, 57, 15, 4, 39, 69, 27, 30, 26, 45, 53, 1, 9, 10, 64, 42, 48, 5, 24, 19, 12, 70, 28];
let newSeed = TITLE_SEEDS[Math.floor(Math.random() * TITLE_SEEDS.length)];       // also the first house played in, if this page hosts
prepareLevel(newSeed);                                           // starts while the rest of the game is still loading
const canvas = $('view'), hudRoot = $('hud');
const input = new Input(canvas, prefs);
const audio = new AudioEngine(prefs, { light: input.touch });
const voice = new Narrator(prefs, on => audio.duck(on));
const captions = createCaptions($('captions'));
const wake = new Wake();
const hud = new Hud(hudRoot, {
  press: name => input.press(name),
  finger: e => { buzz('tap', prefs); input.lookWith(e); },
  menu: () => openPause(),
});

function loadPrefs() {
  const base = { name: '', color: Math.floor(Math.random() * PLAYER_COLORS.length), sensitivity: 1, volume: 0.7, invert: false, quality: 'auto', lefty: false, buzz: true, narrator: true, music: true, taught: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
    for (const k of Object.keys(base)) if (typeof saved[k] === typeof base[k] && Array.isArray(saved[k]) === Array.isArray(base[k])) base[k] = saved[k];
  } catch { /* first visit or storage blocked */ }
  if (!PLAYER_COLORS[base.color]) base.color = 0;
  return base;
}

$('loading-face').innerHTML = TUNG_FACE;

// ---- screens ------------------------------------------------------------------------------

/** 'title' | 'lobby' | 'game' */
function show(screen) {
  if (document.body.dataset.screen === screen) return syncInput();
  document.body.dataset.screen = screen;
  $('title').hidden = screen !== 'title';
  captions.clear();
  $('lobby').hidden = screen !== 'lobby';
  hudRoot.hidden = screen !== 'game';
  (document.querySelector({ title: '.title-links', lobby: '.lobby-go' }[screen]) ?? document.body).append($('btn-full'));     // on small screens it takes its place among the others
  syncInput();
  wake.want(screen !== 'title');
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
function setLoading(text, { failed = false, progress = null } = {}) {
  const box = $('loading');
  loading = !!text;
  if (progress !== null) $('loading-bar').style.transform = `scaleX(${progress.toFixed(3)})`;
  $('loading-bar').parentElement.hidden = progress === null || failed;
  box.classList.toggle('gone', !text);
  box.classList.toggle('failed', failed);
  if (text) { $('loading-text').textContent = failed ? 'That did not work' : text; $('loading-detail').textContent = failed ? text : ''; }
  syncInput(); syncPause();
}

function note(text, trouble = false) { $('net-note').textContent = text; if (trouble) $('net-note').scrollIntoView({ block: 'nearest' }); }

// ---- sessions -------------------------------------------------------------------------------

const playerName = () => prefs.name.trim() || shortName(prefs.color);
const JOIN_ERRORS = {
  version: 'This page is out of date. Please reload it.',
  bad_code: 'That code does not look right. Codes are 3 to 12 letters or digits.', full: 'That game is full.', server_full: 'The server is busy right now. Please try again in a minute.',
  unreachable: 'The game server did not answer. Please try again.', limit_reached: 'Too many games are open right now. Please try again in a minute.', no_backend: 'Online play is not available here.',
};

/** Practice runs in a worker, which gets its maps from here. Tests that want to look into the rules keep it in the page. */
const practiceHost = window.__hostInPage ? null : { hire: hireHost, fire: fireHost, supply: worker => onLevel((seed, level) => worker.postMessage(['level', seed, level, prepareNav(level)])) };

async function enter(mode, code) {
  if (joining || !game) return;
  joining = true;
  const back = wasPlaying();
  audio.unlock(); audio.play('click'); voice.say('hello');
  setLoading(mode === 'solo' ? 'Setting up practice' : code ? 'Joining the game' : 'Opening a new game');
  try {
    const next = await net.createSession({ backend: mode === 'solo' ? { kind: 'none' } : backend, mode, code, name: playerName(), color: prefs.color, seed: newSeed, SimClass: PageSim, host: practiceHost, visible: () => document.visibilityState !== 'hidden' });
    session = next;
    expecting = !!code && !back;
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
    note(JOIN_ERRORS[err.code] ?? 'Joining did not work. Please try again.', true);
  } finally {
    joining = false;
    if (!game.busy) setLoading(null); else syncPause();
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
  voice.hush();
  old?.leave();
  game.detach();
  newSeed = nextSeed(game.loadedSeed);
  prepareLevel(newSeed);
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  setHash('');
  show('title');
  if (message) note(message, true); else announceBackend();
}

function setHash(code) { try { history.replaceState(null, '', code ? `#${code.toLowerCase()}` : location.pathname + location.search); } catch { /* sandboxed: the code is still shown */ } }
const hashCode = () => { const m = /^#([a-z0-9]{3,12})$/i.exec(location.hash); return m ? m[1].toUpperCase() : ''; };

// ---- title -----------------------------------------------------------------------------------

function buildTitle() {
  $('name').value = prefs.name;
  $('name').addEventListener('input', e => { prefs.name = e.target.value; savePrefs(); });
  const chosen = () => { $('kid').textContent = kidName(prefs.color); $('name').placeholder = shortName(prefs.color); };
  $('colors').append(...PLAYER_COLORS.map((c, i) => h('label', { title: kidName(i) },
    h('input', { type: 'radio', name: 'color', value: String(i), checked: i === prefs.color, 'aria-label': kidName(i), onchange: () => { prefs.color = i; savePrefs(); chosen(); audio.play('tung', { pitch: 1.1 + i * 0.07, gain: 0.7 }); voice.say('pick', i); captions.show(KIDS[i].line); } }),
    h('span', { svg: kidFace(i) }))));
  chosen();
  $('code').value = hashCode();
  $('btn-practice').addEventListener('click', () => enter('solo'));
  $('btn-create').addEventListener('click', () => enter('online'));
  $('menu').addEventListener('submit', e => {
    e.preventDefault();
    const code = $('code').value.trim();
    if (document.activeElement === $('name')) return $('name').blur();
    if (!code) { note('Type the code your friend gave you, then press Join.', true); return $('code').focus(); }
    if (backend && backend.kind !== 'none') enter('online', code);
  });
  $('btn-how').addEventListener('click', () => { $('how').showModal(); });
  $('btn-options').addEventListener('click', openPause);
  addEventListener('hashchange', () => { if (!session && hashCode()) $('code').value = hashCode(); });
}

/** Where friends without a Claude account or team can play too: the public server, with the code this visitor was invited with. */
const playTogether = (before, after) => $('net-note').replaceChildren(before, h('a', { href: PLAY_URL + (hashCode() ? '#' + hashCode() : ''), target: '_blank', rel: 'noopener' }, 'Open the online game'), after);

function announceBackend() {
  const online = !!backend && backend.kind !== 'none' && !backend.outdated;
  $('btn-create').disabled = $('btn-join').disabled = !online;
  const invited = online && !!hashCode();                       // the one button this visitor needs is red
  $('menu').classList.toggle('invited', invited);
  $('btn-join').classList.toggle('coral', invited); $('btn-create').classList.toggle('coral', online && !invited); $('btn-practice').classList.toggle('coral', !online);
  if (!backend) note(slowService ? 'The online game service has not answered yet. You can practise with bots meanwhile.' : 'Looking for the online game service. Practice is ready now.');
  else if (backend.outdated) note(JOIN_ERRORS.version);
  else if (!online) playTogether('Playing with friends? ', '. It can take a minute to wake up. Here you can practise with bots.');
  else if (backend.kind === 'room' && !hashCode()) playTogether('Playing with friends? ', ', so that they can join you. It can take a minute to wake up.');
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
  { key: 'hideSec', label: 'Time to get ready', unit: 's', step: 5 },
  { key: 'seekSec', label: 'Time until morning', unit: 's', step: 15 },
  { key: 'rounds', label: 'Rounds', step: 1 },
  { key: 'bots', label: 'Bots', step: 1, zero: 'None' },
];
const MODES = [['rotate', 'Take turns'], ['bot', 'A bot']];

function buildLobby() {
  $('lobby-settings').append(...RULES.map(({ key, label, step }) => {
    const [min, max] = SETTING_LIMITS[key];
    return h('div.setting', {}, h('label', { htmlFor: `set-${key}` }, label, h('output', { id: `out-${key}` })),
      h('input', { type: 'range', id: `set-${key}`, min, max, step, oninput: e => { ruleText(key, +e.target.value); }, onchange: e => { session?.action('settings', { [key]: +e.target.value }); } }));
  }), h('div.setting', {}, h('span', {}, 'Who is Tung Tung?'), h('div.seg', { id: 'set-mode', role: 'group', 'aria-label': 'Who is Tung Tung?' },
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
  const zero = key === 'rounds' ? roundsText(lobbyKind()) : r.zero;
  $(`out-${key}`).textContent = value === 0 && zero ? zero : key === 'bots' && value === max ? `Up to ${value}` : `${value}${r.unit ? ` ${r.unit}` : ''}`;
}

const lobbyKind = () => ({ solo: session?.mode === 'solo', bot: session?.snapshot?.settings.seekerMode === 'bot' });

/** Redraws the lobby only when something it shows has changed. */
function renderLobby(S) {
  if (!session) return;
  if (S.players.filter(p => !p.bot).length > 1) expecting = false;
  if (S.phase !== PHASE.LOBBY) return;
  const me = session.selfId, leads = S.leaderId === me, solo = session.mode === 'solo';
  const key = JSON.stringify([leads, S.settings, S.players.map(p => [p.id, p.name, p.color])]);
  if (key === lobbyKey) return;
  lobbyKey = key;
  $('lobby-kind').textContent = solo ? 'Just you and the bots' : 'Game code';
  $('lobby-code').textContent = solo ? 'Practice' : session.code;
  $('btn-copy').hidden = solo;
  $('lobby-hint').textContent = lobbyHint({ ...lobbyKind(), alone: expecting, link: backend?.kind === 'ws' });
  $('lobby-count').textContent = `${S.players.length} of ${MAX_PLAYERS} kids`;
  $('lobby-list').replaceChildren(...S.players.map(p => {
    const li = h('li', { svg: kidFace(p.color) });
    li.append(h('span.pname', {}, p.name, h('small', {}, kidName(p.color))), p.id === me ? h('span.tag.you', {}, 'You') : p.bot ? h('span.tag.bot', {}, 'Bot') : '');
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
    d.addEventListener('close', () => { syncPause(); syncInput(); });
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
      if (key === 'lefty') applyTouch();
      if (key === 'buzz') buzz('catch', prefs);
      if (key === 'narrator') { voice.hush(); voice.say('test'); }
    } }, text));
    return h('div.setting', {}, h('span', {}, label), h('div.seg', { role: 'group', 'aria-label': label }, ...buttons), hint && h('p', {}, hint));
  };
  const touchOnly = el => { el.classList.add('touch-only'); return el; };
  $('pause-body').append(...[
    slider('Volume', 'volume', 0, 1, 0.05, v => (v ? `${Math.round(v * 100)}%` : 'Off'), v => audio.setVolume(v)),
    choice('Narrator', 'narrator', [[true, 'On'], [false, 'Off']]),
    choice('Music', 'music', [[true, 'On'], [false, 'Off']]),
    slider('Look sensitivity', 'sensitivity', 0.3, 2.5, 0.1, v => `${v.toFixed(1)}x`),
    choice('Look up and down', 'invert', [[false, 'Normal'], [true, 'Inverted']]),
    touchOnly(choice('Action buttons', 'lefty', [[true, 'Left'], [false, 'Right']])),
    canBuzz && touchOnly(choice('Vibration', 'buzz', [[true, 'On'], [false, 'Off']])),
    choice('Graphics', 'quality', [['auto', 'Automatic'], ['high', 'High'], ['low', 'Low']]),
    canFill() ? h('button.plank.small', { type: 'button', id: 'pref-full', onclick: fill }, 'Full screen')
      : isPhoneApple && !navigator.standalone && h('p.note', { id: 'no-full' }, self === top ? 'For full screen on an iPhone, open the Share menu, choose Add to Home Screen, and start the game from there.' : 'Safari on iPhone has no full screen for web games: turn the phone sideways for the biggest picture.'),
  ].filter(Boolean));
  buildFull();
  $('btn-resume').addEventListener('click', () => { $('pause').close(); if (document.body.dataset.screen === 'game') input.lock(); });
  $('btn-leave').addEventListener('click', () => leave());
  $('btn-to-lobby').addEventListener('click', () => { session?.action('lobby'); $('pause').close(); });
}

/** The corner button, G and the button in Settings all switch full screen. */
async function fill() {
  if (!canFill() || await toggleFull()) return;
  const note = $('full-note');
  note.hidden = false;
  clearTimeout(note.timer);
  note.timer = setTimeout(() => { note.hidden = true; }, 5000);
}
function buildFull() {
  const corner = $('btn-full'), draw = () => {
    const on = isFull(), label = on ? 'Leave full screen' : 'Full screen';
    corner.innerHTML = on ? ICONS.unfull : ICONS.full;
    document.body.classList.toggle('is-full', on);
    corner.title = `${label} (G)`;
    corner.setAttribute('aria-label', label);
    if ($('pref-full')) $('pref-full').textContent = label;
  };
  corner.hidden = !canFill();
  document.body.classList.toggle('can-fill', canFill());
  corner.addEventListener('click', () => { corner.blur(); fill(); });
  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(type, draw);
  addEventListener('keydown', e => {
    if (e.code === 'KeyG' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName ?? '')) fill();
  });
  draw();
}

function buildHow() {
  const touch = touchHand(), column = role => h('section', {}, h('h3', { svg: role === 'seeker' ? TUNG_FACE : kidFace(2) }, h('span', {}, role === 'seeker' ? 'As Tung Tung' : 'As a kid')), h('p', {}, goalText(role, 0, 0).replaceAll('*', '')), keyList(role, touch));
  $('how-body').replaceChildren(h('div.roles', {}, column('hider'), column('seeker')),
    h('p.how-foot', {}, touch ? `${walkingThumb(prefs.lefty)} walks: put it down anywhere on that side. A little is sneaking, all the way is running. Any other finger looks around, also when it starts on a button.` : 'Move with W A S D, look with the mouse, Space jumps. Nothing has to be held down. V switches to first person, Tab shows the scores, G fills the screen.'));
}

/** Practice games really pause: for the menu, in the background, and while there is no picture. Online the round goes on without you. */
function syncPause() {
  if (session?.mode === 'solo') session.transport?.runner?.setPaused((loading && !joining) || document.hidden || (document.body.dataset.screen === 'game' && $('pause').open));
}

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
  $('btn-resume').focus({ preventScroll: true });
  syncPause(); syncInput();
}

// ---- start ----------------------------------------------------------------------------------------

/** false, or the hand the buttons are under: 'right' | 'left' */
const touchHand = () => input.touch && (prefs.lefty ? 'left' : 'right');
function applyTouch() {
  document.body.classList.toggle('touch', input.touch); document.body.classList.toggle('lefty', prefs.lefty);
  hud.setTouch(touchHand()); buildHow();
}

/** The on-screen keyboard covers the lower half of a phone: make room to scroll, and bring the field being typed in into view. */
function watchKeyboard() {
  const view = window.visualViewport;
  if (!view) return;
  view.addEventListener('resize', () => {
    const covered = Math.max(0, innerHeight - view.height * view.scale), field = document.activeElement, open = covered > 100 && field?.tagName === 'INPUT';
    document.body.style.setProperty('--keyboard', open ? `${Math.round(covered)}px` : '0px');
    if (open) field.scrollIntoView({ block: 'center' }); else scrollTo(0, 0);          // iOS may leave the page shifted
  });
}

/** Counts the files of the game that have arrived, 0..1. index.html lists all of them. */
function watchDownload(show) {
  const wanted = new Set([...document.querySelectorAll('link[rel=modulepreload]')].map(l => l.href)), count = () => { for (const e of performance.getEntriesByType('resource')) wanted.delete(e.name); return wanted.size; };
  const all = wanted.size || 1, tell = () => show(1 - count() / all), seen = new PerformanceObserver(tell);
  tell();
  seen.observe({ type: 'resource' });
  return () => seen.disconnect();
}

async function boot() {
  document.head.append(h('link', { rel: 'stylesheet', href: FONTS }));                 // nothing waits for these
  buildTitle(); buildLobby(); buildDialogs(); applyTouch();
  input.on('touchmode', applyTouch);
  input.on('stick', (s, sneaking) => hud.stick(s, sneaking));
  // leaving pointer lock with Esc is how people ask for the menu
  input.on('unlocked', () => { if (document.body.dataset.screen === 'game' && input.enabled && document.hasFocus() && game?.phase !== PHASE.RESULTS) openPause(); });
  // a finger only counts as a gesture once it is lifted; iOS also stops the sound for phone calls until the next one
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) addEventListener(type, () => audio.unlock(), { capture: true, passive: true });
  watchKeyboard();
  document.addEventListener('visibilitychange', () => {
    audio.suspend(document.hidden); if (document.hidden) voice.hush();
    if (document.hidden) {
      input.releaseAll();
      if (document.body.dataset.screen === 'game' && session?.mode === 'solo') openPause();
    }
    syncPause();
  });

  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) throw Object.assign(new Error('no webgl'), { webgl: true });
    const info = gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const stop = watchDownload(k => setLoading('Tung Tung is waking up', { progress: 0.1 + 0.5 * k }));
    const [{ Game }, session_] = await Promise.all([import('./game.js'), import('./net/session.js')]);
    stop();
    net = session_;
    game = new Game({
      canvas, hud, audio, voice, input, settings: prefs, saveSettings: savePrefs, gpu, reducedMotion, onMenu: openPause, onLoading: setLoading,
      onMode: phase => { if (session) show(phase === PHASE.LOBBY ? 'lobby' : 'game'); },
    });
    await game.loadLevel(newSeed, 'Tung Tung is waking up', 0.6);
  } catch (err) {
    console.error(err);
    setLoading(err.webgl ? 'Your browser could not start 3D graphics (WebGL 2). Turn on hardware acceleration or try another browser.' : 'Something went wrong while loading the game. Please reload the page.', { failed: true });
    return;
  }
  setLoading(null);
  show('title');
  findBackend();
  if (practiceHost) hireHost();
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
    if (wasPlaying()) enter('online', hashCode());               // Tung Tung is only waited for a few seconds
    if (backend.kind !== 'none') return;
    await new Promise(done => setTimeout(done, 6000));
  }
}

/** For automated tests: read-only handles plus the input object, which can be driven with setMove/hold/press/look. */
window.__tung = {
  get session() { return session; }, get game() { return game; }, get level() { return game?.level ?? null; }, get backend() { return backend; },
  input, audio, voice, hud, enter, leave,
};

boot();
