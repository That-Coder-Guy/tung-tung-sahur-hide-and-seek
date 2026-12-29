// Small hand-drawn SVG icons (faces: portraits.js). Static, trusted markup only: never put user text in here.
const line = (body, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

/** Pictures of the arsenal: filled, with a thick outline, so that they read at 24 px. */
const pic = body => `<svg viewBox="0 0 32 32" fill="none" stroke="#120818" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  // what the kids find, by the id of ARMS
  glock: pic('<path d="M3.500 8.500h23.500l1.500 2v5H16.500l-1 3.500h-3L11 28H4.500L7 15.500H3.500z" fill="#4a5266"/><path d="M3.500 12.200h25" stroke="#9aa6bf" stroke-width="1.600"/><path d="M16.500 15.500v2.200c0 2-1.500 2.800-4 2.800" stroke-width="2"/><path d="M20 9v2.500M23 9v2.500" stroke="#120818" stroke-width="1.400"/>'),
  shotgun: pic('<path d="M10.500 12.500 30 9.800v4.400L11.500 17z" fill="#5a6275"/><path d="M17 15.800l8-1.200.4 3.200-8 1.300z" fill="#c9782f"/><path d="M12 12 2.500 17.500 3.800 25l7.700-4.800 1.500-3.200z" fill="#c9782f"/><path d="M12 18.500c.3 2 2.200 2.300 3.500 1" stroke-width="2"/>'),
  bazooka: pic('<path d="M4 9.500 27 7v9L4 18.500z" fill="#7d9440"/><path d="M27 5.500l3 .6v10.300l-3 1.100z" fill="#4e6128"/><path d="M4 8l-2.500-1.500v14L4 19.500z" fill="#4e6128"/><path d="M12.500 17.700l1.200 8h3.300l-.4-8.500M20.500 16.800l.8 5h2.700l-.3-5.400" fill="#c9782f"/><circle cx="14" cy="13" r="2.200" fill="#ffe11a" stroke-width="1.600"/>'),
  flash: pic('<path d="M11 12h10v14.500a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z" fill="#aebdd2"/><path d="M11 16.500h10M11 23h10" stroke-width="1.600"/><path d="M12.500 12V8h7v4" fill="#4a5266"/><path d="M19.500 8.500l5.500 1.500 1.500 6" stroke-width="2"/><circle cx="8.500" cy="7" r="3" stroke-width="2"/><path d="M4 18.500 1.500 17M4 23.500l-2.500 1M28.500 20.500l2-.5" stroke="#fff" stroke-width="2"/>'),
  claymore: pic('<path d="M3 9.500c8-3.500 18-3.500 26 0V21c-8-3-18-3-26 0z" fill="#7d9440"/><path d="M8 20l-2 7M12 19.200 11 27M24 20l2 7M20 19.200l1 7.800" stroke-width="2.200"/><path d="M8 14.500c5-1.700 11-1.700 16 0" stroke="#e8f3b0" stroke-width="2.600"/><path d="M14.500 6.500V4h3v2.500" fill="#ff3044"/>'),
  beartrap: pic('<path d="M3 15.500C4.500 8 9.500 4 16 4s11.500 4 13 11.500l-3.500-.8-2.500 3-2-4.500-3 3.600-2-4.300-2 4.300-3-3.600-2 4.500-2.500-3z" fill="#aebdd2"/><path d="M3 20.500C4.500 26 9.500 28.500 16 28.500S27.500 26 29 20.500l-3.500 1-2.500-2.800-2 3.800-3-3-2 3.600-2-3.600-3 3-2-3.800-2.500 2.800z" fill="#aebdd2"/><path d="M1.500 15.500h3v5h-3zM27.500 15.500h3v5h-3z" fill="#4a5266"/>'),
  bricks: pic('<path d="M3 18.500h13v9H3z" fill="#ff3b3b"/><path d="M5.500 15.700h3v2.800h-3zM10.500 15.700h3v2.800h-3z" fill="#ff3b3b" stroke-width="1.800"/><path d="M17 19.500h12v8H17z" fill="#2f8bff"/><path d="M19 16.900h3v2.600h-3zM24 16.900h3v2.600h-3z" fill="#2f8bff" stroke-width="1.800"/><path d="M10 7.500h13v8H10z" fill="#ffd21f"/><path d="M12.500 4.700h3v2.800h-3zM17.500 4.700h3v2.800h-3z" fill="#ffd21f" stroke-width="1.800"/>'),
  alarm: pic('<path d="M9.500 25.500 7 29M22.500 25.500 25 29" /><circle cx="16" cy="17.500" r="9.700" fill="#fff8e4"/><circle cx="16" cy="17.500" r="9.700" stroke="#ff4438" stroke-width="2"/><circle cx="16" cy="17.500" r="11"/><path d="M16 12v5.500l4 2.300" stroke-width="2.400"/><path d="M4 9.500a5 5 0 0 1 7.500-5zM28 9.500a5 5 0 0 0-7.500-5z" fill="#ffc648"/>'),
  search: line('<circle cx="10.500" cy="10.500" r="6.500" fill="currentColor" fill-opacity=".2"/><path d="M15.500 15.500 21 21"/>'),
  take: line('<path d="M12 3v9M8 8.500l4 4 4-4"/><path d="M4 13v5.500A2.500 2.500 0 0 0 6.500 21h11a2.500 2.500 0 0 0 2.500-2.500V13" />'),
  hand: line('<path d="M7 12.500V6.300a1.700 1.700 0 0 1 3.400 0V11V4.300a1.700 1.700 0 0 1 3.400 0V11V5.800a1.700 1.700 0 0 1 3.400 0v8.700c0 4-2.300 6.500-5.700 6.500-3 0-4.500-1.300-6-4l-2-3.700c-.7-1.500 1.200-2.700 2.300-1.500z" fill="currentColor" fill-opacity=".25"/>'),
  finger: line('<path d="M9 13V4.500a1.900 1.900 0 0 1 3.800 0V11l4.700 1c1.300.3 2 1.400 1.800 2.700L18.500 21H10l-4.300-5.600c-1-1.400.8-3.200 2.200-2.200z" fill="#fff"/><path d="M5.500 6a5.500 5.500 0 0 1 1.700-3.500M16.300 6a5.500 5.500 0 0 0-1.700-3.500"/>'),
  swap: line('<path d="M5 8.500h13M14.500 5 18 8.500 14.500 12M19 15.500H6M9.500 12 6 15.500 9.500 19"/>'),
  boom: line('<path d="M12 2.500l2.200 5 5-2-2 5 4.800 2.500-5 1.700 1.500 5.300-4.700-2.700L12 21.500l-2-4.300-4.700 2.500 1.700-5.200-5-1.700 4.800-2.300-2-5 5 2z" fill="currentColor" fill-opacity=".35"/>'),
  bat: line('<path d="M4 20l5.2-5.6"/><path d="M8 13.200 16.300 4.200c1.200-1.300 3-1.100 3.900-.1s.9 2.700-.5 3.800L10.700 16z" fill="currentColor" fill-opacity=".35"/><path d="M3 18.800 5.200 21"/>'),
  slam: line('<path d="M12 3v7M8.500 7 12 10.500 15.500 7"/><path d="M4 14h4l1.500 2.500L12 13l2.500 4L16 14h4"/><path d="M3 19c2.500 2 5.500 2.500 9 2.500s6.500-.5 9-2.500"/>'),
  call: line('<path d="M9 21v-3.500C6.500 16 5.500 14 5.500 11.500V9a1.700 1.700 0 0 1 3.300 0V8a1.700 1.700 0 0 1 3.400 0 1.700 1.700 0 0 1 3.400 0v1a1.600 1.600 0 0 1 3 .6V14c0 2-1 3-2 4v3z" fill="currentColor" fill-opacity=".3"/><path d="M8.800 9v3M12.200 8v4M15.600 9v3M4 4 5.500 5.500M12 1.800V3.500M20 4l-1.500 1.500"/>'),
  taunt: line('<circle cx="12" cy="12" r="8.500" fill="currentColor" fill-opacity=".2"/><path d="M7.500 9.200 9.500 10l-2 .9M16.500 9.200l-2 .8 2 .9"/><path d="M8 14h8c-.4 2.300-2 3.500-4 3.500S8.400 16.300 8 14z" fill="currentColor"/>'),
  clock: line('<circle cx="12" cy="13.500" r="6.500" fill="currentColor" fill-opacity=".2"/><path d="M12 10v3.500l2.300 1.500M4 7.500 7 4.800M20 7.500l-3-2.700M7.700 18.600 6.300 20.500M16.300 18.600l1.400 1.900"/>'),
  hide: line('<rect x="5" y="3" width="14" height="17" rx="1.500" fill="currentColor" fill-opacity=".2"/><path d="M12 3v17M9.500 11v2M14.500 11v2M7 20v1.500M17 20v1.500"/>'),
  // the hiding places, by type
  bed: line('<path d="M3 5v15M3 16.500h18V20M21 16.500V13a2.500 2.500 0 0 0-2.500-2.500H11v6" fill="currentColor" fill-opacity=".2"/><circle cx="7" cy="12" r="1.700" fill="currentColor"/>'),
  wardrobe: line('<rect x="5" y="3" width="14" height="17" rx="1.200" fill="currentColor" fill-opacity=".2"/><path d="M12 3v17M9.500 11v2M14.500 11v2M7 20v1.500M17 20v1.500"/>'),
  closet: line('<path d="M3 21V3h18v18M3 6.500h18" /><path d="M5 6.500h8.500V21H5z" fill="currentColor" fill-opacity=".2"/><path d="M13.500 9.500h5V21h-5M11 13v2.200M16 13v2.200"/>'),
  bathtub: line('<path d="M3 12h18v1.500c0 3.500-2 5.500-5.500 5.500h-7C5 19 3 17 3 13.500z" fill="currentColor" fill-opacity=".2"/><path d="M6 12V6a2.300 2.300 0 0 1 4.500-.7M7.500 19 6.500 21M16.500 19l1 2"/>'),
  laundry: line('<path d="M4.500 9.500h15L17.800 20H6.200z" fill="currentColor" fill-opacity=".2"/><path d="M3.500 9.500h17M5.200 13.200h13.600M5.800 16.600h12.400M9 9.500V20M15 9.500V20"/><path d="M8.500 9.500c0-3.500 1.500-5 3.500-5s3 1.200 3 3 1.200 2 2.500 2" fill="currentColor" fill-opacity=".35"/>'),
  cupboard: line('<path d="M3 21V17h4.500V13H12V9h4.500V5H21v16z" fill="currentColor" fill-opacity=".2"/><path d="M13.500 21v-8.500h4.500V21M15 17v.5"/>'),
  bush: line('<path d="M5.500 18.500a4 4 0 0 1-.8-7.700 5 5 0 0 1 5-5.300 5 5 0 0 1 8.300 2.700 4.800 4.800 0 0 1 .5 10.300z" fill="currentColor" fill-opacity=".25"/><path d="M10 18.500c0-3 .7-4.500 2-4.500s2 1.500 2 4.500"/>'),
  bin: line('<path d="M6 9.500h12L16.800 21H7.200z" fill="currentColor" fill-opacity=".2"/><path d="M4.500 8.500 19.500 5.500M10.700 6.200l-.3-2 3-.6.4 2M10 13v4.500M14 13v4.500"/>'),
  doghouse: line('<path d="M5.500 10.500V20h13v-9.500" fill="currentColor" fill-opacity=".2"/><path d="M3 12 12 4l9 8M9.500 20v-3.500a2.500 2.500 0 0 1 5 0V20"/>'),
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
