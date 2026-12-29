// In-game overlay. The game hands over a plain view model once per frame; the DOM is only touched when a value changes.
import { h, ICONS } from './ui/icons.js';
import { TUNG_FACE, TUNG_PEEK } from './ui/portraits.js';
import { kidFace, kidName, loud } from './ui/faces.js';
import { ROLE_TEXT, REASON_TEXT, keyName } from './ui/copy.js';
import { clamp } from './shared/constants.js';

const clockText = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const PHASE_LABEL = { hiding: { hider: 'Find a *hiding place*', seeker: 'No peeking', none: 'Everybody is hiding' }, seeking: { hider: 'Tung Tung is *hunting*', seeker: '*Find* them all', none: 'Tung Tung is *hunting*' }, results: { hider: 'Round over', seeker: 'Round over', none: 'Round over' } };
const PING_ICON = { slam: 'slam', step: 'foot', land: 'foot', cough: 'ear', taunt: 'taunt', decoy: 'clock', rustle: 'ear', hammer: 'hammer', ping: 'eye', reveal: 'eye', call: 'call' };

/** A house with one bar per floor, the one the player is on lit up. */
const floorIcon = (k, of) => {
  const H = of > 2 ? 7 : 9, y = i => 28.5 - (i + 1) * H;
  return `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2.500 ${y(of - 1) + 0.8} 16 ${y(of - 1) - 7} 29.500 ${y(of - 1) + 0.8}z" fill="#ff3d9a" stroke="#120818" stroke-width="2.6" stroke-linejoin="round"/>${Array.from({ length: of }, (_, i) => `<rect x="5.500" y="${y(i)}" width="21" height="${H}" fill="${i === k ? '#ffe11a' : '#6a2be8'}" stroke="#120818" stroke-width="2.6"/>`).join('')}</svg>`;
};
const chevrons = dl => { const n = Math.min(2, Math.abs(dl)), s = dl > 0 ? 1 : -1; return `<svg viewBox="0 0 24 ${8 + n * 7}" aria-hidden="true">${Array.from({ length: n }, (_, i) => { const m = 4 + i * 7 + (s > 0 ? 7 : 0); return `<path d="M4 ${m} 12 ${m - s * 6.500} 20 ${m}" />`; }).join('')}</svg>`; };

export class Hud {
  /** on: { press(name), hold(pointerId, name), finger(pointer event that began on a button), menu() } */
  constructor(root, on) {
    this.root = root;
    this.on = on;
    this.last = new Map();
    this.pointers = new Map();
    this.abilityEls = new Map();
    this.touch = false;                      // or the hand the buttons are under, 'right' | 'left'
    this.w = this.h = 0;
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
      e.left = h('div.hud-left', {}, e.role = h('div.role-chip'), e.floor = h('div.floor-chip', { role: 'status' }), e.net = h('div.net', { hidden: true, role: 'status' })),
      h('div.hud-top', {},
        e.log = h('div.log', {}, e.time = h('div.log-time'), h('div.slit', {}, e.slitbar = h('i'))),
        e.label = h('div.phase-label'), e.kids = h('div.kids')),
      h('div.hud-right', {}, button('round-btn', ICONS.menu, 'Menu', () => this.on.menu()), e.feed = h('ul.feed')),
      e.banner = h('div.banner', { role: 'status' }),
      e.stick = h('div.stick', { hidden: true }, h('u'), e.knob = h('i')),
      e.bottom = h('div.hud-bottom', {},
        e.work = h('div.work', { hidden: true }, e.workDisc = h('div.disc', { svg: ICONS.hammer }), e.workText = h('span')),
        e.hints = h('div.hints'),
        e.breath = h('div.meter', { hidden: true }, e.breathText = h('span'), h('div.bamboo.air', {}, e.breathBar = h('i'))),
        e.stamina = h('div.meter', { hidden: true }, h('div.bamboo', {}, e.staminaBar = h('i'))),
        e.slam = h('button.slam', { type: 'button', tabIndex: -1, hidden: true, onpointerdown: ev => { ev.preventDefault(); this.on.press('slam'); } }, h('span', {}, e.slamBar = h('i')), e.slamText = h('b'), h('kbd', {}, 'R'))),
      e.markers = h('div.markers'), e.stairs = h('div.markers'),
      e.abilities = h('div.abilities'),
      e.callout = h('div.callout', { hidden: true },
        e.callTitle = h('strong'), e.beatRow = h('div.beats', {}, ...(e.beats = [1, 2, 3].map(() => h('i', {}, 'Tung')))),
        h('div.go', {}, e.callGo = h('button.plank.coral', { type: 'button', tabIndex: -1, onpointerdown: ev => { ev.preventDefault(); this.on.press(this.calloutPress); } }), h('div.fuse', {}, e.fuse = h('i')))),
      e.spectate = h('div.spectate', { hidden: true },
        e.endRound = h('button.plank.small', { type: 'button', tabIndex: -1, hidden: true, onclick: () => this.on.press('skip') }, 'End round', h('kbd', {}, 'Enter')),
        h('div.who', {}, button('round-btn', ICONS.left, 'Previous player', () => this.on.press('prev')), h('div', {}, h('small', {}, 'Watching'), e.watching = h('b')), button('round-btn', ICONS.right, 'Next player', () => this.on.press('next'))),
        h('p', {}, h('kbd', {}, 'Click'), ' Next player')),
      e.card = h('div', { hidden: true }),
      e.board = h('div.board.mat', { hidden: true }),
      e.hurt = h('div.hurt'));
    this.root.addEventListener('contextmenu', ev => ev.preventDefault());           // a long press is how planks are held
    e.hurt.addEventListener('animationend', () => e.hurt.classList.remove('on'));
  }

  /** Run fn only when value differs from the last call with this key. */
  when(key, value, fn) { if (this.last.get(key) !== value) { this.last.set(key, value); fn(value); } }
  text(el, key, value) { this.when(key, value, v => { el.textContent = v; }); }
  /** Like text, with the word between stars in yellow. */
  loud(el, key, value) { this.when(key, value, v => { el.replaceChildren(...loud(v)); }); }
  show(el, key, on) { this.when(key, !!on, v => { el.hidden = !v; }); }
  bar(el, key, k) { this.when(key, Math.round(clamp(k, 0, 1) * 200), v => { el.style.transform = `scaleX(${v / 200})`; }); }

  setTouch(touch) { this.touch = touch; this.last.clear(); }
  resize(w, h) { this.w = w; this.h = h; }

  reset() {
    const e = this.el;
    this.last.clear();
    this.root.classList.remove('blind', 'boarding');
    for (const el of [e.callout, e.blindfold, e.spectate, e.card, e.board, e.slit, e.reticle, e.work, e.breath, e.stamina, e.slam, e.net, e.stick]) el.hidden = true;
    e.banner.replaceChildren(); e.feed.replaceChildren(); e.pointers.replaceChildren(); e.kids.replaceChildren(); e.abilities.replaceChildren(); e.markers.replaceChildren(); e.stairs.replaceChildren(); e.floor.replaceChildren(); e.hints.replaceChildren();
    this.pointers.clear(); this.abilityEls.clear();
    clearTimeout(this.bannerTimer); clearTimeout(this.cardTimer);
  }

  update(m) {
    const e = this.el, { role } = m.me;
    this.text(e.time, 'time', m.timed ? clockText(m.left) : '');
    this.bar(e.slitbar, 'slit', m.timed ? m.left / m.total : 0);
    this.when('final', m.final, v => e.log.classList.toggle('final', v));
    this.loud(e.label, 'label', m.caught ? 'You got *bonked*' : m.inSpot ? '*Hidden.* Stay quiet' : PHASE_LABEL[m.phase]?.[role] ?? '');
    this.when('role', `${role}${m.me.color}${m.round}/${m.rounds}${m.score}${m.caught}`, () => {
      const lines = [role === 'seeker' ? 'Tung Tung' : role === 'hider' ? kidName(m.me.color) : 'You are watching', `Round ${m.round} of ${m.rounds}, ${m.score} aura`];
      e.role.replaceChildren(h('b', { svg: role === 'seeker' ? TUNG_FACE : kidFace(m.me.color) }), h('span', {}, lines[0], h('small', {}, lines[1])));
    });
    this.when('floor', m.floor && `${m.floor.k}${m.floor.of}${m.floor.name}`, key => {
      e.floor.replaceChildren(...(key ? [h('b', { svg: floorIcon(m.floor.k, m.floor.of) }), h('span', {}, m.floor.name)] : []));
      if (!key) return;
      e.floor.classList.remove('moved'); void e.floor.offsetWidth; e.floor.classList.add('moved');       // starts the pulse again
    });
    this.when('kids', m.kids.map(k => `${k.color}${k.caught}`).join(), () => {
      e.kids.setAttribute('aria-label', `${m.kids.filter(k => !k.caught).length} of ${m.kids.length} kids still awake`);
      e.kids.replaceChildren(...m.kids.map(k => h(k.caught ? 'span.out' : 'span', { svg: kidFace(k.color), title: k.name })));
    });
    this.text(e.net, 'netText', m.net ?? ''); this.show(e.net, 'net', m.net);

    this.when('vignette', Math.round(m.danger * 50), v => { e.vignette.style.opacity = v / 50; });
    this.show(e.slit, 'slitview', m.inSpot);
    this.show(e.reticle, 'reticle', m.reticle);
    this.show(e.stamina, 'stamina', m.stamina !== null && !this.touch);
    if (this.touch) this.when('puff', Math.round((m.stamina ?? 1) * 40), v => { e.stick.style.setProperty('--p', v / 40); e.stick.classList.toggle('low', v < 8); });
    else if (m.stamina !== null) { this.bar(e.staminaBar, 'staminaBar', m.stamina); this.when('staminaLow', m.stamina < 0.2, v => e.staminaBar.parentElement.classList.toggle('low', v)); }
    this.show(e.breath, 'breath', m.breath !== null);
    if (m.breath !== null) {
      this.bar(e.breathBar, 'breathBar', m.breath);
      this.when('breathLow', m.breath < 0.25, v => e.breathBar.parentElement.classList.toggle('low', v));
      this.text(e.breathText, 'breathText', m.breath <= 0 ? 'Too stuffy. You are coughing!' : m.breath < 0.25 ? 'Getting stuffy' : 'Air');
    }
    this.when('hints', m.hints.map(q => `${q.key}|${q.text}|${q.press ?? q.hold}`).join('||'), () => e.hints.replaceChildren(...m.hints.map(q => {
      const el = h(q.press || q.hold ? 'button.hint' : 'button.hint.soft', { type: 'button', tabIndex: -1 }, q.key && h('kbd', {}, q.key), h('span', {}, q.text));
      this.wire(el, q);
      return el;
    })));
    this.show(e.work, 'work', m.work);
    if (m.work) { this.text(e.workText, 'workText', m.work.text); this.when('workK', Math.round(m.work.k * 90), v => e.workDisc.style.setProperty('--p', v / 90)); }
    this.updateSlam(m.slam);
    this.updateAbilities(m.abilities);
    this.updateTip(m.tip);
    this.updateCallout(m.callout);
    this.updateBlindfold(m.blindfold);
    this.show(e.spectate, 'spectate', m.watching); this.text(e.watching, 'watching', m.watching ?? ''); this.show(e.endRound, 'mayEnd', m.mayEnd);
  }

  /** A tap fires `press`, a finger or mouse button that stays down keeps `hold` held. Dragged on, the finger looks around. */
  wire(el, { press, hold }) {
    el.addEventListener('pointerdown', ev => { ev.preventDefault(); if (ev.pointerType === 'touch') this.on.finger(ev); if (hold) this.on.hold(ev.pointerId, hold); else if (press) this.on.press(press); });
  }

  /** Tung Tung's charge meter: null | { charge 0..1, ready, active } */
  updateSlam(s) {
    const e = this.el;
    this.show(e.slam, 'slam', s);
    if (!s) return;
    this.bar(e.slamBar, 'slamBar', s.active ? 1 : s.charge);
    this.when('slamReady', s.ready, v => e.slam.classList.toggle('ready', v));
    this.when('slamActive', s.active, v => e.slam.classList.toggle('active', v));
    this.text(e.slamText, 'slamText', s.active ? 'Tung!' : s.ready ? 'Slam ready' : `Slam ${Math.floor(s.charge * 100)}%`);
  }

  /** The one-time label over an ability button: null | { id, text }, id = the ability it explains */
  updateTip(tip) {
    this.when('tip', tip?.id ?? null, id => {
      this.tipEl?.remove(); this.tipEl = null;
      for (const [key, { el }] of this.abilityEls) el.classList.toggle('teach', key === id);
      if (id) this.el.abilities.append(this.tipEl = h('div.tip', { role: 'status' }, tip.text));
    });
  }

  /** Free hiding places close by: [{ icon, x, y (px), size, alpha }]; the elements are reused. size and alpha fall with distance. */
  updateMarkers(list) {
    const box = this.el.markers;
    while (box.children.length < list.length) box.append(h('div.marker'));
    [...box.children].forEach((el, i) => {
      const m = list[i];
      el.hidden = !m;
      if (m && el.dataset.icon !== m.icon) { el.dataset.icon = m.icon; el.innerHTML = ICONS[m.icon] ?? ICONS.hide; }
      if (m) { el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px) rotate(-45deg) scale(${m.size.toFixed(2)})`; el.style.opacity = m.alpha.toFixed(2); }
    });
  }

  /** Signs at the stairs: [{ x, y (px), dl, n }] = n free hiding places one floor up or down. */
  updateStairs(list) {
    const box = this.el.stairs;
    while (box.children.length < list.length) box.append(h('div.stairpin'));
    [...box.children].forEach((el, i) => {
      const p = list[i];
      el.hidden = !p;
      if (!p) return;
      this.when(`stair${i}`, `${p.dl}${p.n}`, () => el.replaceChildren(h(`i.${p.dl > 0 ? 'up' : 'down'}`, { svg: chevrons(p.dl) }), h('b', { svg: ICONS.hide }), h('span', {}, String(p.n))));
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    });
  }

  /** list: [{ id, slot, icon, label, key, ready 0..1, left ms, used, on, press or hold, count (left to use), touchOnly }] */
  updateAbilities(list) {
    this.when('abilitySet', `${this.touch}${list.map(a => a.id).join()}`, () => {
      this.abilityEls.clear();
      for (const key of [...this.last.keys()]) if (key === 'tip' || key.startsWith('ab:')) this.last.delete(key);
      this.el.abilities.replaceChildren(...list.map(a => {
        const num = h('b'), icon = h('span'), count = h('u'), name = h('em'), disc = h('div.disc', {}, icon, num);
        const el = h(`button.ability.${a.slot}${a.touchOnly ? '.touch-only' : ''}${a.hold ? '.hold' : ''}`, { type: 'button', tabIndex: -1, 'aria-label': a.label }, disc, name, a.key && h('kbd', {}, a.key), a.count !== undefined && count);
        this.wire(el, a);
        this.abilityEls.set(a.id, { el, disc, icon, num, count, name });
        return el;
      }));
    });
    for (const a of list) {
      const { el, disc, icon, num, count, name } = this.abilityEls.get(a.id);
      this.text(name, `ab:l:${a.id}`, a.label);
      this.when(`ab:icon:${a.id}`, a.icon, v => { icon.innerHTML = ICONS[v]; });
      this.when(`ab:p:${a.id}`, Math.round(a.ready * 32), v => disc.style.setProperty('--p', v / 32));
      this.when(`ab:c:${a.id}`, a.ready < 1 && !a.on, v => el.classList.toggle('cooling', v));
      this.when(`ab:r:${a.id}`, !!a.charged, v => el.classList.toggle('charged', v));
      this.when(`ab:u:${a.id}`, !!a.used, v => el.classList.toggle('used', v));
      this.when(`ab:i:${a.id}`, !!a.idle, v => el.classList.toggle('idle', v));
      this.when(`ab:o:${a.id}`, !!a.on, v => el.classList.toggle('on', v));
      if (a.count !== undefined) this.text(count, `ab:q:${a.id}`, String(a.count));
      this.text(num, `ab:n:${a.id}`, a.left > 1500 ? String(Math.ceil(a.left / 1000)) : '');
    }
  }

  /** The big "do this now" prompt: null | { kind, title, button, press, open, left 0..1, beat 1..3 or null } */
  updateCallout(c) {
    const e = this.el;
    this.show(e.callout, 'callout', c);
    this.when('calling', !!c, v => e.banner.classList.toggle('hushed', v));
    if (!c) return;
    this.calloutPress = c.press;
    this.when('calloutText', `${c.title}|${c.button}|${c.open}`, () => {
      e.callout.className = `callout ${c.kind}${c.open ? '' : ' wait'}`;
      e.callTitle.replaceChildren(...loud(c.title));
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
      e.blindfold.innerHTML = TUNG_PEEK;
      e.blindfold.append(h('h2', {}, ...loud(ROLE_TEXT.seeker.title)), e.count, h('p', {}, 'No peeking! Everybody is hiding.'), keyList('seeker', touch, 'brief'));
      this.last.delete('count');
    });
    this.text(e.count, 'count', String(seconds));
  }

  /** list: [{ id, angle (0 = ahead, clockwise), kind, color, alpha, dl (floors up or down), over }] on an ellipse around the screen centre;
      over = straight above or below, where a direction means nothing: those sit in the middle of the upper or lower edge */
  updatePointers(list) {
    const seen = new Set(), { w: W, h: H } = this, rx = Math.min(W * 0.4, W / 2 - (this.touch && W > H ? 245 : 40)), ry = Math.min(H * 0.33, H / 2 - 150);
    for (const p of list) {
      seen.add(p.id);
      let el = this.pointers.get(p.id);
      if (!el) { el = h('div.pointer', { svg: ICONS[PING_ICON[p.kind]] }); el.style.setProperty('--c', p.color); this.pointers.set(p.id, el); this.el.pointers.append(el); }
      const dl = p.dl ?? 0;
      if (el.dl !== dl) { el.dl = dl; el.classList.toggle('floors', !!dl); el.querySelector('.chev')?.remove(); if (dl) el.append(h(`i.chev.${dl > 0 ? 'up' : 'down'}`, { svg: chevrons(dl) })); }
      el.classList.toggle('over', !!p.over);
      el.style.transform = p.over ? `translate(${(W / 2).toFixed(1)}px, ${(H / 2 + (dl > 0 ? -1 : 1) * Math.max(60, ry)).toFixed(1)}px)`
        : `translate(${(W / 2 + Math.sin(p.angle) * rx).toFixed(1)}px, ${(H / 2 - Math.cos(p.angle) * Math.max(60, ry)).toFixed(1)}px)`;
      el.style.setProperty('--a', `${p.angle.toFixed(3)}rad`);
      el.style.opacity = p.alpha.toFixed(2);
    }
    for (const [id, el] of this.pointers) if (!seen.has(id)) { el.remove(); this.pointers.delete(id); }
  }

  banner(title, detail = '', { alarm = false, ms = 2600, delay = 0 } = {}) {
    const e = this.el;
    if (delay) { clearTimeout(this.bannerTimer); e.banner.replaceChildren(); this.bannerTimer = setTimeout(() => this.banner(title, detail, { alarm, ms }), delay); return; }
    e.banner.classList.toggle('alarm', alarm);
    e.banner.replaceChildren(h('div', {}, ...loud(title), detail && h('small', {}, detail)));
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
  /** kind: 'caught' (red) | 'dizzy' (white) */
  flash(kind) { const { hurt } = this.el; hurt.className = 'hurt'; void hurt.offsetWidth; hurt.classList.add('on', kind); }

  roleCard(role, color) {
    const e = this.el, T = ROLE_TEXT[role];
    e.card.className = `rolecard mat ${role}`;
    e.card.innerHTML = role === 'seeker' ? TUNG_FACE : kidFace(color);
    e.card.append(h('h2', {}, ...loud(T.title)), h('p', {}, ...loud(T.goal)), keyList(role, this.touch, 'brief'));
    e.card.hidden = false;
    clearTimeout(this.cardTimer);
    this.cardTimer = setTimeout(() => this.hideCard(), 9000);
  }
  hideCard() { this.el.card.hidden = true; }
  get cardOpen() { return !this.el.card.hidden; }

  /** The small on-screen thumb stick, at its touch origin. */
  stick(s) {
    const { stick, knob } = this.el;
    stick.hidden = !s;
    if (!s) return;
    stick.style.transform = `translate(${s.ox}px, ${s.oy}px)`;
    this.when('run', s.run, v => stick.classList.toggle('run', v));
    knob.style.transform = `translate(${s.x * 44}px, ${s.y * 44}px)`;
  }

  /** Scoreboard: hold-Tab view, round results and the final podium. rows sorted by score. */
  board(m) {
    const { board, card } = this.el;
    this.show(board, 'board', m);
    this.when('boarding', !!m, v => this.root.classList.toggle('boarding', v));
    if (!m) return;
    this.when('boardBody', JSON.stringify([m.results, m.rows, m.selfId, m.caught, m.skip, m.away]), () => {
      const r = m.results, [title, why] = !r ? ['Aura *so far*', ''] : m.away ? [REASON_TEXT[r.reason][0], 'You were away too long, so the round went on without you.'] : REASON_TEXT[r.reason], face = p => (p.role === 'seeker' ? TUNG_FACE : kidFace(p.color));
      if (r) card.hidden = true;
      const winners = m.rows.slice(0, 3), podium = r?.final && winners.length > 1 && h('div.podium', {}, winners.map((p, i) => h(`div.p${i + 1}`, {}, h('span', { svg: face(p) }), h('b', {}, p.name), h('i', {}, i ? String(i + 1) : 'The W'))));
      board.replaceChildren(...[
        h('h2', {}, ...(r?.final && m.rows.length ? [m.rows[0].name, ' takes ', h('b.hot', {}, 'the\u00a0W')] : loud(title))), h('p', {}, ...(r?.final ? loud(`${title}. ${why}`) : [why])), podium,
        h('table', {}, h('thead', {}, h('tr', {}, ...['Player', 'Round', 'Aura'].map(c => h('th', { scope: 'col' }, c)))),
          h('tbody', {}, m.rows.map(p => h(p.id === m.selfId ? 'tr.me' : 'tr', {},
            h('td', {}, h('span', {}, h('i', { svg: face(p) }), h('b', {}, p.name), h(`small${p.role === 'hider' ? (p.status === 'caught' ? '.bonked' : '.awake') : ''}`, {}, note(p, m.caught)))), h('td', {}, `+${p.roundScore}`), h('td', {}, String(p.score)))))),
        r && h('div.foot', {}, this.el.boardFoot = h('p'), m.skip && h('button.plank.small', { type: 'button', onclick: () => this.on.press('skip') }, m.skip, !this.touch && h('kbd', {}, 'Enter'))),
      ].filter(Boolean));
      this.last.delete('boardFoot');
    });
    if (m.results) this.text(this.el.boardFoot, 'boardFoot', m.foot);
  }
}

const note = (p, caught) => (p.role === 'seeker' ? `Bonked ${caught}` : p.role === 'none' ? 'Watching' : p.status === 'caught' ? 'Sent to bed' : 'Still awake');

/** set: 'brief' = the three lines of the role screens, 'keys' = everything. A fourth entry is the wording for touch screens. */
export function keyList(role, touch, set = 'keys') {
  return h('ul.keys', {}, ROLE_TEXT[role][set].map(([key, control, what, touchWhat]) => h('li', {}, h('kbd', {}, keyName(key, control, touch, role)), h('span', {}, touch && touchWhat || what))));
}
