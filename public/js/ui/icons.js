// Small hand-drawn SVG icons and faces. Static, trusted markup only: never put user text in here.
const line = (body, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

export const ICONS = {
  bat: line('<path d="M4 20l5.2-5.6"/><path d="M8 13.200 16.300 4.200c1.200-1.300 3-1.100 3.900-.1s.9 2.700-.5 3.800L10.700 16z" fill="currentColor" fill-opacity=".35"/><path d="M3 18.800 5.200 21"/>'),
  slam: line('<path d="M12 3v7M8.500 7 12 10.500 15.500 7"/><path d="M4 14h4l1.500 2.500L12 13l2.500 4L16 14h4"/><path d="M3 19c2.500 2 5.500 2.500 9 2.500s6.500-.5 9-2.500"/>'),
  call: line('<rect x="4" y="8" width="16" height="8" rx="4" fill="currentColor" fill-opacity=".25"/><path d="M8.500 12h7"/><path d="M7 4.500 8.500 6M12 3v2M17 4.500 15.500 6M7 19.500 8.500 18M12 21v-2M17 19.500 15.500 18"/>'),
  taunt: line('<circle cx="12" cy="12" r="8.500" fill="currentColor" fill-opacity=".2"/><path d="M7.500 9.200 9.500 10l-2 .9M16.500 9.200l-2 .8 2 .9"/><path d="M8 14h8c-.4 2.300-2 3.500-4 3.500S8.400 16.300 8 14z" fill="currentColor"/>'),
  clock: line('<circle cx="12" cy="13.500" r="6.500" fill="currentColor" fill-opacity=".2"/><path d="M12 10v3.500l2.300 1.500M4 7.500 7 4.800M20 7.500l-3-2.700M7.700 18.600 6.300 20.500M16.300 18.600l1.400 1.900"/>'),
  hide: line('<rect x="5" y="3" width="14" height="17" rx="1.500" fill="currentColor" fill-opacity=".2"/><path d="M12 3v17M9.500 11v2M14.500 11v2M7 20v1.500M17 20v1.500"/>'),
  door: line('<path d="M5 21V4.500A1.500 1.500 0 0 1 6.500 3H15l3 2v16z" fill="currentColor" fill-opacity=".2"/><path d="M3 21h18M14.500 12v1.500"/>'),
  exit: line('<path d="M10 4H6.500A1.500 1.500 0 0 0 5 5.500v13A1.500 1.500 0 0 0 6.500 20H10M11 12h9M16.500 8.500 20 12l-3.500 3.500"/>'),
  planks: line('<path d="M3 6.500 20.500 4.500l.4 3.800L3.400 10.300z" fill="currentColor" fill-opacity=".35"/><path d="M3.300 12.200l17.500 1.300-.3 3.800L3 16z" fill="currentColor" fill-opacity=".35"/><path d="M7 3v1M7 20v1M17 3v1M17 20v1M6.500 8v.01M17.500 6.500v.01M6.500 14.200v.01M17.500 15.300v.01"/>'),
  hammer: line('<path d="M13 8.500 4.500 17.500l2.300 2.200L15.300 11"/><path d="M10 6c2-2.300 5.200-3 8-1.500l-1.200 1.700 3.700 3.600-3 3.100-6-5.700z" fill="currentColor" fill-opacity=".35"/>'),
  jump: line('<path d="M12 14V4M8 8l4-4 4 4M5 20c2-3 4-4 7-4s5 1 7 4"/>'),
  crouch: line('<path d="M12 4v8M8 8.500l4 4 4-4M5 19h14M5 16h14"/>'),
  eye: line('<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>'),
  ear: line('<path d="M8 20c-1.500-1-1.500-3-1-4.500S5.500 13 5.500 9.800A6.500 6.500 0 0 1 18.500 9.800c0 4-4 4.200-4.500 7.200-.4 2.700-3.500 4.500-6 3z" fill="currentColor" fill-opacity=".2"/><path d="M9 10a3 3 0 0 1 6 0c0 1.500-2 2-2.500 3"/>'),
  foot: line('<path d="M8 4c2 0 3 2.200 3 4.500S10 12 8.200 12 5 11 5 8.500 6 4 8 4zM16 10c2 0 3 2 3 4.300S18 18 16.300 18 13 17 13 14.500s1-4.500 3-4.500z" fill="currentColor" fill-opacity=".35"/><path d="M6.500 15.500h3M14.500 21h3"/>'),
  gear: line('<circle cx="12" cy="12" r="3.200"/><path d="M12 3v2.600M12 18.400V21M3 12h2.600M18.400 12H21M5.600 5.600l1.900 1.900M16.500 16.500l1.900 1.900M18.400 5.600l-1.900 1.900M7.500 16.500l-1.900 1.900"/>'),
  copy: line('<rect x="8.500" y="8.500" width="11.500" height="11.500" rx="2" fill="currentColor" fill-opacity=".2"/><path d="M15.500 5.500V5.200A1.700 1.700 0 0 0 13.800 3.500H5.200A1.700 1.700 0 0 0 3.500 5.200v8.600a1.700 1.700 0 0 0 1.700 1.700h.3"/>'),
  check: line('<path d="M5 12.500 10 17.500 19.500 7"/>'),
  left: line('<path d="M15 5l-7 7 7 7"/>'),
  right: line('<path d="M9 5l7 7-7 7"/>'),
  up: line('<path d="M12 20V5M5.500 11.500 12 5l6.500 6.500"/>'),
  close: line('<path d="M6 6l12 12M18 6 6 18"/>'),
  crown: line('<path d="M4 18h16l1.200-10-5 3.800L12 5 7.800 11.800 2.800 8z" fill="currentColor" fill-opacity=".4"/>'),
  full: line('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
  unfull: line('<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>'),
  menu: line('<path d="M4.500 7h15M4.500 12h15M4.500 17h15"/>'),
  play: line('<path d="M7.500 4.500v15l12-7.500z" fill="currentColor"/>'),
  window: line('<rect x="4" y="4" width="16" height="16" rx="1.500" fill="currentColor" fill-opacity=".15"/><path d="M12 4v16M4 12h16"/>'),
  home: line('<path d="M4 11.500 12 4.500l8 7M6.500 10v9.500h11V10" /><path d="M10.500 19.500V14h3v5.500"/>'),
};

/** Sahur: a slim log with a big smooth face, wide eyes and a knowing smile. */
export const SAHUR_FACE = `<svg viewBox="0 0 48 64" aria-hidden="true">
<rect x="10" y="4" width="28" height="58" rx="3.500" fill="#9c4c27"/><path d="M10 7q14-4 28 0v26q-14 9-28 0z" fill="#e3a352"/><path d="M10 6h28v8q-14 4-28 0z" fill="#f0cb7c"/><ellipse cx="24" cy="5.500" rx="14" ry="3.300" fill="#fbebb8"/>
<path d="M13 36q-2 14 11 15 13-1 11-15z" fill="#6f2f18"/><path d="M14 35q-1 13 10 13.500 11-.5 10-13.500z" fill="#d88f4e"/><ellipse cx="13.200" cy="33" rx="6.200" ry="4.800" fill="#f3c67c"/><ellipse cx="34.800" cy="33" rx="6.200" ry="4.800" fill="#f3c67c"/>
<ellipse cx="16.300" cy="24" rx="6.700" ry="7" fill="#5e2a1b"/><ellipse cx="31.700" cy="24" rx="6.700" ry="7" fill="#5e2a1b"/><circle cx="16.300" cy="24.500" r="5" fill="#fffaf2"/><circle cx="31.700" cy="24.500" r="5" fill="#fffaf2"/>
<circle cx="16.800" cy="24.500" r="3.100" fill="#150c09"/><circle cx="31.200" cy="24.500" r="3.100" fill="#150c09"/><circle cx="17.900" cy="23.100" r=".9" fill="#fff"/><circle cx="32.300" cy="23.100" r=".9" fill="#fff"/>
<path d="M9.500 17.500q5-5.500 11.500-1M38.500 17.500q-5-5.500-11.500-1" stroke="#40302b" stroke-width="2.200" stroke-linecap="round" fill="none"/>
<path d="M20.500 38q3.500-1 7 0l-1.500 2.500h-4z" fill="#8a4524"/><path d="M22.600 18h2.800l.6 15q2.500 1 2.500 3-1 1.800-4.500 1.800T19.500 36q0-2 2.500-3z" fill="#ffe6b4"/>
<path d="M15.500 41q8.500 6 17 0" stroke="#30110a" stroke-width="1.800" fill="none" stroke-linecap="round"/></svg>`;

/** A kid in a night cap, tinted with a player colour (one of PLAYER_COLORS, never raw user input). */
export const kidFace = color => `<svg viewBox="0 0 48 48" aria-hidden="true">
<circle cx="24" cy="29" r="15" fill="#f0bf92"/><path d="M8.500 25C9 12 17 7.500 26 8c7 .4 12.500 3 15.500 9.500l-3.200.8C39 20.500 39.500 22.500 39.500 25z" fill="${color}"/>
<circle cx="42" cy="18.500" r="4" fill="#fff1d6"/><rect x="7" y="22.500" width="34" height="6" rx="3" fill="#fff1d6"/>
<circle cx="18.500" cy="33" r="2.200" fill="#3b2211"/><circle cx="29.500" cy="33" r="2.200" fill="#3b2211"/><path d="M20.500 38q3.500 2.500 7 0" stroke="#3b2211" stroke-width="1.900" fill="none" stroke-linecap="round"/></svg>`;

/** Tiny DOM builder: h('div.cls', {attrs}, ...children). Strings become text nodes. */
export function h(sel, props = {}, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k === 'svg') el.innerHTML = v;                       // trusted icon markup
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && k !== 'role') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}
