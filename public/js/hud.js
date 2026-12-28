// In-game overlay. The game hands over a plain view model once per frame; the DOM is only touched when a value changes.
import { h, ICONS, SAHUR_FACE, kidFace } from './ui/icons.js';
import { ROLE_TEXT, REASON_TEXT, keyName } from './ui/copy.js';
import { PLAYER_COLORS, clamp } from './shared/constants.js';

const clockText = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const PHASE_LABEL = { hiding: { hider: 'Find a hiding place', seeker: 'No peeking', none: 'The kids are hiding' }, seeking: { hider: 'Sahur is hunting', seeker: 'Hunt them down', none: 'Sahur is hunting' }, results: { hider: 'The night is over', seeker: 'The night is over', none: 'The night is over' } };
const PING_ICON = { step: 'foot', land: 'foot', cough: 'ear', taunt: 'taunt', decoy: 'clock', rustle: 'ear', ping: 'eye', reveal: 'eye', call: 'call' };

export class Hud {
  /** on: { press(name), hold(name, down), menu() } */
  constructor(root, on) {
    this.root = root;
    this.on = on;
    this.last = new Map();
    this.pointers = new Map();
    this.abilityEls = new Map();
    this.touch = false;
    this.build();
  }

  build() {
    const e = this.el = {};
    const button = (cls, svg, label, fn) => h(`button.${cls}`, { type: 'button', tabIndex: -1, svg, 'aria-label': label, onclick: fn });
    this.root.append(
      e.vignette = h('div.vignette'),
      e.slit = h('div.slitview', { hidden: true }),
      e.pointers = h('div.pointers'),
      e.blindfold = h('div.blindfold', { hidden: true }),
      e.reticle = h('div.reticle', { hidden: true }),
      e.left = h('div.hud-left', {}, e.role = h('div.role-chip'), e.net = h('div.net', { hidden: true, role: 'status' })),
      h('div.hud-top', {},
        e.log = h('div.log', {}, e.time = h('div.log-time'), h('div.slit', {}, e.slitbar = h('i'))),
        e.label = h('div.phase-label'), e.kids = h('div.kids')),
      h('div.hud-right', {}, button('round-btn', ICONS.menu, 'Menu', () => this.on.menu()), e.feed = h('ul.feed')),
      e.banner = h('div.banner', { role: 'status' }),
      e.stick = h('div.stick', { hidden: true }, e.knob = h('i')),
      e.bottom = h('div.hud-bottom', {},
        e.hint = h('button.hint', { type: 'button', tabIndex: -1, hidden: true, onpointerdown: ev => { ev.preventDefault(); this.on.press('interact'); } }),
        e.breath = h('div.meter', { hidden: true }, e.breathText = h('span'), h('div.bamboo.air', {}, e.breathBar = h('i'))),
        e.stamina = h('div.meter', { hidden: true }, h('div.bamboo', {}, e.staminaBar = h('i')))),
      e.abilities = h('div.abilities'),
      e.callout = h('div.callout', { hidden: true },
        e.callTitle = h('strong'), e.beatRow = h('div.beats', {}, ...(e.beats = [h('i'), h('i'), h('i')])),
        h('div.go', {}, e.callGo = h('button.plank.coral', { type: 'button', tabIndex: -1, onpointerdown: ev => { ev.preventDefault(); this.on.press(this.calloutPress); } }), h('div.fuse', {}, e.fuse = h('i')))),
      e.spectate = h('div.spectate', { hidden: true },
        button('round-btn', ICONS.left, 'Previous player', () => this.on.press('prev')), h('div', {}, h('small', {}, 'Watching'), e.watching = h('b')), button('round-btn', ICONS.right, 'Next player', () => this.on.press('next'))),
      e.card = h('div', { hidden: true }),
      e.board = h('div.board.mat', { hidden: true }),
      e.hurt = h('div.hurt'));
    e.hurt.addEventListener('animationend', () => e.hurt.classList.remove('on'));
  }

  /** Run fn only when value differs from the last call with this key. */
  when(key, value, fn) { if (this.last.get(key) !== value) { this.last.set(key, value); fn(value); } }
  text(el, key, value) { this.when(key, value, v => { el.textContent = v; }); }
  show(el, key, on) { this.when(key, !!on, v => { el.hidden = !v; }); }
  bar(el, key, k) { this.when(key, Math.round(clamp(k, 0, 1) * 200), v => { el.style.transform = `scaleX(${v / 200})`; }); }

  setTouch(on) { this.touch = on; this.last.clear(); }

  reset() {
    const e = this.el;
    this.last.clear();
    this.root.classList.remove('blind');
    for (const el of [e.callout, e.blindfold, e.spectate, e.card, e.board, e.slit, e.reticle, e.hint, e.breath, e.stamina, e.net, e.stick]) el.hidden = true;
    e.banner.replaceChildren(); e.feed.replaceChildren(); e.pointers.replaceChildren(); e.kids.replaceChildren(); e.abilities.replaceChildren();
    this.pointers.clear(); this.abilityEls.clear();
    clearTimeout(this.bannerTimer); clearTimeout(this.cardTimer);
  }

  update(m) {
    const e = this.el, { role } = m.me;
    this.text(e.time, 'time', m.timed ? clockText(m.left) : '');
    this.bar(e.slitbar, 'slit', m.timed ? m.left / m.total : 0);
    this.when('final', m.final, v => e.log.classList.toggle('final', v));
    this.text(e.label, 'label', m.caught ? 'You were caught' : PHASE_LABEL[m.phase]?.[role] ?? '');
    this.when('role', `${role}${m.me.color}${m.round}/${m.rounds}${m.score}`, () => {
      const lines = [role === 'seeker' ? 'You are Sahur' : role === 'hider' ? 'You are hiding' : 'You are watching', `Round ${m.round} of ${m.rounds}, ${m.score} points`];
      e.role.replaceChildren(h('b', { svg: role === 'seeker' ? SAHUR_FACE : kidFace(PLAYER_COLORS[m.me.color]) }), h('span', {}, lines[0], h('small', {}, lines[1])));
    });
    this.when('kids', m.kids.map(k => `${k.color}${k.caught}`).join(), () => {
      e.kids.setAttribute('aria-label', `${m.kids.filter(k => !k.caught).length} of ${m.kids.length} hiders left`);
      e.kids.replaceChildren(...m.kids.map(k => h(k.caught ? 'span.out' : 'span', { svg: kidFace(PLAYER_COLORS[k.color]), title: k.name })));
    });
    this.text(e.net, 'netText', m.net ?? ''); this.show(e.net, 'net', m.net);

    this.when('vignette', Math.round(m.danger * 50), v => { e.vignette.style.opacity = v / 50; });
    this.show(e.slit, 'slitview', m.inSpot);
    this.show(e.reticle, 'reticle', m.reticle);
    this.show(e.stamina, 'stamina', m.stamina !== null);
    if (m.stamina !== null) { this.bar(e.staminaBar, 'staminaBar', m.stamina); this.when('staminaLow', m.stamina < 0.2, v => e.staminaBar.parentElement.classList.toggle('low', v)); }
    this.show(e.breath, 'breath', m.breath !== null);
    if (m.breath !== null) {
      this.bar(e.breathBar, 'breathBar', m.breath);
      this.when('breathLow', m.breath < 0.25, v => e.breathBar.parentElement.classList.toggle('low', v));
      this.text(e.breathText, 'breathText', m.breath <= 0 ? 'Too stuffy. You are coughing!' : m.breath < 0.25 ? 'Getting stuffy' : 'Air');
    }
    this.when('hint', m.hint ? `${m.hint.key}|${m.hint.text}|${m.hint.soft}` : '', v => {
      e.hint.hidden = !v;
      if (!v) return;
      e.hint.classList.toggle('soft', !!m.hint.soft);
      e.hint.replaceChildren(...[m.hint.key && h('kbd', {}, m.hint.key), h('span', {}, m.hint.text)].filter(Boolean));
    });
    this.updateAbilities(m.abilities);
    this.updateCallout(m.callout);
    this.updateBlindfold(m.blindfold);
    this.show(e.spectate, 'spectate', m.watching); this.text(e.watching, 'watching', m.watching ?? '');
    this.updatePointers(m.pointers);
  }

  /** list: [{ id, slot, icon, label, key, ready 0..1, left ms, used, press | hold, touchOnly }] */
  updateAbilities(list) {
    this.when('abilitySet', `${this.touch}${list.map(a => a.id + a.label).join()}`, () => {
      this.abilityEls.clear();
      for (const key of [...this.last.keys()]) if (key.startsWith('ab:')) this.last.delete(key);
      this.el.abilities.replaceChildren(...list.map(a => {
        const num = h('b'), icon = h('span'), disc = h('div.disc', {}, icon, num);
        const el = h(`button.ability.${a.slot}${a.touchOnly ? '.touch-only' : ''}`, { type: 'button', tabIndex: -1, 'aria-label': a.label }, disc, h('em', {}, a.label), a.key && h('kbd', {}, a.key));
        el.addEventListener('pointerdown', ev => { ev.preventDefault(); if (a.hold) this.on.hold(a.hold, true); if (a.press) this.on.press(a.press); });
        if (a.hold) for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => this.on.hold(a.hold, false));
        this.abilityEls.set(a.id, { el, disc, icon, num });
        return el;
      }));
    });
    for (const a of list) {
      const { el, disc, icon, num } = this.abilityEls.get(a.id);
      this.when(`ab:icon:${a.id}`, a.icon, v => { icon.innerHTML = ICONS[v]; });
      this.when(`ab:p:${a.id}`, Math.round(a.ready * 60), v => disc.style.setProperty('--p', v / 60));
      this.when(`ab:c:${a.id}`, a.ready < 1, v => el.classList.toggle('cooling', v));
      this.when(`ab:r:${a.id}`, !!a.charged, v => el.classList.toggle('charged', v));
      this.when(`ab:u:${a.id}`, !!a.used, v => el.classList.toggle('used', v));
      this.when(`ab:i:${a.id}`, !!a.idle, v => el.classList.toggle('idle', v));
      this.text(num, `ab:n:${a.id}`, a.left > 1500 ? String(Math.ceil(a.left / 1000)) : '');
    }
  }

  /** The big "do this now" prompt: null | { title, button, press, open, left 0..1, beat 1..3 or null } */
  updateCallout(c) {
    const e = this.el;
    this.show(e.callout, 'callout', c);
    if (!c) return;
    this.calloutPress = c.press;
    this.when('calloutText', `${c.title}|${c.button}|${c.open}`, () => {
      e.callout.classList.toggle('wait', !c.open);
      e.callTitle.textContent = c.title;
      e.callGo.textContent = c.button;
    });
    this.show(e.beatRow, 'beatRow', c.beat !== null);
    this.when('callBeat', c.beat, v => e.beats.forEach((b, i) => b.classList.toggle('lit', i < v)));
    this.bar(e.fuse, 'fuse', c.left);
  }

  /** seconds: whole seconds left, or null */
  updateBlindfold(seconds) {
    const e = this.el;
    this.when('blind', seconds !== null, on => { e.blindfold.hidden = !on; this.root.classList.toggle('blind', on); });
    if (seconds === null) return;
    this.when('blindBuilt', this.touch, touch => {
      e.count = h('strong');
      e.blindfold.innerHTML = SAHUR_FACE;
      e.blindfold.append(h('h2', {}, 'You are Sahur. Count down!'), e.count, h('p', {}, 'No peeking. The kids are finding their hiding places.'), keyList('seeker', touch));
      this.last.delete('count');
    });
    this.text(e.count, 'count', String(seconds));
  }

  /** list: [{ id, angle (0 = ahead, clockwise), kind, color, alpha }] drawn on an ellipse around the screen centre */
  updatePointers(list) {
    const seen = new Set(), W = this.root.clientWidth, H = this.root.clientHeight, rx = Math.min(W * 0.4, W / 2 - 40), ry = Math.min(H * 0.33, H / 2 - 110);
    for (const p of list) {
      seen.add(p.id);
      let el = this.pointers.get(p.id);
      if (!el) { el = h('div.pointer', { svg: ICONS[PING_ICON[p.kind]] }); el.style.setProperty('--c', p.color); this.pointers.set(p.id, el); this.el.pointers.append(el); }
      el.style.transform = `translate(${(W / 2 + Math.sin(p.angle) * rx).toFixed(1)}px, ${(H / 2 - Math.cos(p.angle) * Math.max(60, ry)).toFixed(1)}px)`;
      el.style.setProperty('--a', `${p.angle.toFixed(3)}rad`);
      el.style.opacity = p.alpha.toFixed(2);
    }
    for (const [id, el] of this.pointers) if (!seen.has(id)) { el.remove(); this.pointers.delete(id); }
  }

  banner(title, detail = '', { alarm = false, ms = 2600, delay = 0 } = {}) {
    const e = this.el;
    if (delay) { clearTimeout(this.bannerTimer); this.bannerTimer = setTimeout(() => this.banner(title, detail, { alarm, ms }), delay); return; }
    e.banner.classList.toggle('alarm', alarm);
    e.banner.replaceChildren(h('div', {}, title, detail && h('small', {}, detail)));
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => e.banner.replaceChildren(), ms);
  }
  feed(textContent, color) {
    const li = h('li', {}, textContent);
    li.style.setProperty('--c', color);
    this.el.feed.append(li);
    while (this.el.feed.children.length > 4) this.el.feed.firstChild.remove();
    setTimeout(() => li.remove(), 6000);
  }
  flash() { this.el.hurt.classList.remove('on'); void this.el.hurt.offsetWidth; this.el.hurt.classList.add('on'); }

  roleCard(role, color) {
    const e = this.el, T = ROLE_TEXT[role];
    e.card.className = 'rolecard mat';
    e.card.innerHTML = role === 'seeker' ? SAHUR_FACE : kidFace(PLAYER_COLORS[color]);
    e.card.append(h('h2', {}, T.title), h('p', {}, T.goal), keyList(role, this.touch, 3));
    e.card.hidden = false;
    clearTimeout(this.cardTimer);
    this.cardTimer = setTimeout(() => { e.card.hidden = true; }, 3600);
  }

  /** The small on-screen thumb stick, at its touch origin. */
  stick(s) {
    const { stick, knob } = this.el;
    stick.hidden = !s;
    if (!s) return;
    stick.style.left = `${s.ox}px`; stick.style.top = `${s.oy}px`;
    stick.classList.toggle('run', s.run);
    knob.style.transform = `translate(${s.x * 44}px, ${s.y * 44}px)`;
  }

  /** Scoreboard: hold-Tab view, round results and the final podium. rows sorted by score. */
  board(m) {
    const { board, card } = this.el;
    this.show(board, 'board', m);
    if (!m) return;
    this.when('boardBody', JSON.stringify([m.results, m.rows, m.selfId, m.caught, m.skip]), () => {
      const r = m.results, [title, why] = r ? REASON_TEXT[r.reason] : ['Tonight so far', ''], face = p => (p.role === 'seeker' ? SAHUR_FACE : kidFace(PLAYER_COLORS[p.color]));
      if (r) card.hidden = true;
      const winners = m.rows.slice(0, 3), podium = r?.final && winners.length > 1 && h('div.podium', {}, winners.map((p, i) => h(`div.p${i + 1}`, {}, h('span', { svg: kidFace(PLAYER_COLORS[p.color]) }), h('b', {}, p.name), h('i', {}, String(i + 1)))));
      board.replaceChildren(...[
        h('h2', {}, r?.final && m.rows.length ? `${m.rows[0].name} wins the match` : title), h('p', {}, r?.final ? `${title}. ${why}` : why), podium,
        h('table', {}, h('thead', {}, h('tr', {}, ...['Player', 'Tonight', 'Total'].map(c => h('th', { scope: 'col' }, c)))),
          h('tbody', {}, m.rows.map(p => h(p.id === m.selfId ? 'tr.me' : 'tr', {},
            h('td', {}, h('span', {}, h('i', { svg: face(p) }), h('b', {}, p.name), h('small', {}, note(p, m.caught)))), h('td', {}, `+${p.roundScore}`), h('td', {}, String(p.score)))))),
        h('div.foot', {}, this.el.boardFoot = h('p'), m.skip && h('button.plank.small', { type: 'button', onclick: () => this.on.press('skip') }, m.skip, !this.touch && h('kbd', {}, 'Enter'))),
      ].filter(Boolean));
      this.last.delete('boardFoot');
    });
    this.text(this.el.boardFoot, 'boardFoot', m.foot ?? '');
  }
}

const note = (p, caught) => (p.role === 'seeker' ? `Sahur, caught ${caught}` : p.role === 'none' ? 'Watching' : p.status === 'caught' ? 'Caught' : 'Still free');

export function keyList(role, touch, max = 9) {
  return h('ul.keys', {}, ROLE_TEXT[role].keys.slice(0, max).map(([key, control, what]) => h('li', {}, h('kbd', {}, keyName(key, control, touch, role)), h('span', {}, what))));
}
