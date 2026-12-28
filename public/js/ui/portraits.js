// Flat drawn portraits, 64 x 64: the ten creatures (index = colour index) and Tung Tung. Trusted markup, no user text.
const INK = '#120818';
const svg = body => `<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="${INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
/** One bulging, worried eye: x, y, radius, and which way the brow drops (-1 left eye, 1 right eye, 0 none). */
const eye = (x, y, r, side, brow = INK) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x - side * r * 0.2}" cy="${y + r * 0.12}" r="${r * 0.46}" fill="${INK}" stroke="none"/><circle cx="${x - side * r * 0.2 + r * 0.18}" cy="${y - r * 0.14}" r="${r * 0.17}" fill="#fff" stroke="none"/>`
  + (side ? `<path d="M${x - side * r * 0.8} ${y - r * 1.62}L${x + side * r * 0.95} ${y - r * 1.12}" stroke="${brow}" fill="none"/>` : '');
const eyes = (x, y, gap, r, brow) => eye(x - gap, y, r, -1, brow) + eye(x + gap, y, r, 1, brow);
const shine = d => `<path d="${d}" stroke="#fff" stroke-width="3" stroke-opacity=".75" fill="none"/>`;
const dots = (list, r, fill) => list.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="none"/>`).join('');

const PORTRAITS = [
  // 0 Granchino Telefonino: a crab that is a push-button telephone
  () => `<path d="M14 45 5 51M14 52l-7 7M50 45l9 6M50 52l7 7" fill="none" stroke-width="4"/>
<path d="M14 34 8 27M50 34l6-7" fill="none" stroke-width="5"/><path d="M8 28C0 27 0 14 7 12l1 6 5-4c3 6 1 14-5 14z" fill="#ff4a34"/><path d="M56 28c8-1 8-14 1-16l-1 6-5-4c-3 6-1 14 5 14z" fill="#ff4a34"/>
<path d="M17 24h30l5 32a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4z" fill="#ff4a34"/>
<path d="M12 24c-1-10 6-14 20-14s21 4 20 14c0 3-12 3-12 0v-2c-4-2-12-2-16 0v2c0 3-12 3-12 0z" fill="#d92316"/>${shine('M20 15.500q5-1.500 11-1.500')}
${eyes(32, 34, 7.500, 6.500)}
<path d="M23 46h18v11H23z" fill="#7d0f0a" stroke-width="2"/>${dots([[27, 49.500], [32, 49.500], [37, 49.500], [27, 54], [32, 54], [37, 54]], 1.7, '#fff3c9')}`,
  // 1 Bananino Pinguino: a penguin in a half-peeled banana
  () => `<path d="M16 38c0 12 3 22 16 23 13-1 16-11 16-23z" fill="#ffd21f"/>
<path d="M13 32C13 14 20 5 32 5s19 9 19 27c0 9-6 13-19 13s-19-4-19-13z" fill="#2b3a7c"/>
<path d="M32 18c-5-7-14-3-14 7 0 11 5 18 14 18s14-7 14-18c0-10-9-14-14-7z" fill="#fff"/>
<path d="M14 36C5 38 1 46 3 54c7-1 14-5 18-13zM50 36c9 2 13 10 11 18-7-1-14-5-18-13z" fill="#ffe14d"/><path d="M24 40c0 8 3 13 8 17 5-4 8-9 8-17-5 3-11 3-16 0z" fill="#ffe14d"/>
${eyes(32, 26, 7, 6)}<path d="M26 34q6-4 12 0-2 6-6 6t-6-6z" fill="#ff9a1f"/>${shine('M19 14q3-4 7-5')}`,
  // 2 Ranocchio Ananasso: a frog with a pineapple for a body
  () => `<path d="M32 20C26 16 17 15 14 6c7 0 10 3 12 6-1-6 2-10 6-11 4 1 7 5 6 11 2-3 5-6 12-6-3 9-12 10-18 14z" fill="#138a4a"/>
<path d="M13 44c0 11 7 18 19 18s19-7 19-18z" fill="#ffb01f"/><path d="M19 47 33 61M29 46l13 13M45 47 31 61M35 46 22 59" stroke="#b86400" stroke-width="1.800" fill="none"/><path d="M13 44c0 11 7 18 19 18s19-7 19-18z" fill="none"/>
<path d="M8 38c0-12 10-17 24-17s24 5 24 17c0 9-10 12-24 12S8 47 8 38z" fill="#3fd07c"/>
<path d="M14 40c6 5 30 5 36 0" fill="none"/><circle cx="29" cy="35" r=".7"/><circle cx="35" cy="35" r=".7"/>${eyes(32, 25, 13, 8)}${dots([[15, 39], [49, 39]], 0, '#ff8fb0')}`,
  // 3 Pescino Lampadino: a fish in a light bulb
  () => `<path d="M22 46h20l-1 11a5 5 0 0 1-5 4h-8a5 5 0 0 1-5-4z" fill="#b9c3d6"/><path d="M22 51.500h20M23 56.500h18" fill="none" stroke-width="2"/>
<path d="M32 2C17 2 8 12 8 25c0 10 6 14 11 22h26c5-8 11-12 11-22C56 12 47 2 32 2z" fill="#fff2a8"/>
<path d="M17 27 9.500 20v15zM47 27l7.500-7v15z" fill="#1476e0"/><path d="M32 9l5 6H27z" fill="#1476e0"/>
<ellipse cx="32" cy="27.500" rx="16.500" ry="13.500" fill="#38a8ff"/>${eyes(32, 25, 7.500, 6)}<path d="M27.500 36q4.500-3.500 9 0-4.500 4-9 0z" fill="#ff8a5c" stroke-width="2"/>${shine('M14 17q3-7 10-9.500')}`,
  // 4 Polpino Tostapane: an octopus in a toaster
  () => `<path d="M38 26V9c0-5 17-5 17 0v17z" fill="#ffcf87"/><path d="M42 23V12c0-2 9-2 9 0v11" fill="#f0a24a" stroke="none"/>
<path d="M9 40C6 18 14 6 25 6s19 12 16 34z" fill="#a45cff"/>${shine('M15 17q3-6 8-7')}${eyes(25, 25, 7, 6.300)}<path d="M21 35q4-3 8 0" fill="none"/>
<path d="M6 38h52l-2 19a5 5 0 0 1-5 4H13a5 5 0 0 1-5-4z" fill="#dfe6f2"/><path d="M50 43v10" stroke-width="2.200"/><path d="M46 46h8v4h-8z" fill="#ff5f92" stroke-width="2"/>
<path d="M13 38c-1 8-2 10-6 12 5 3 11 0 12-12zM24 38c0 9 0 12-2 15 6 1 9-4 9-15zM36 38c0 6 1 9 4 11 3-3 4-6 3-11z" fill="#a45cff"/>`,
  // 5 Cocomerino Porcellino: a pig that is a watermelon slice
  () => `<path d="M12 22C5 16 6 6 10 4c6 0 12 4 13 10zM52 22c7-6 6-16 2-18-6 0-12 4-13 10z" fill="#ff8fc0"/>
<circle cx="32" cy="35" r="26" fill="#1fae52"/><circle cx="32" cy="35" r="21.500" fill="#eaffc9" stroke="none"/><circle cx="32" cy="35" r="18.800" fill="#ff5f92" stroke="none"/>
<path d="M8 30l4 2M9 45l4-3M56 30l-4 2M55 45l-4-3M24 60l1-4M40 60l-1-4M32 9.500v4" stroke="#0c6b31" fill="none"/>
${eyes(32, 28, 8, 6)}<ellipse cx="32" cy="41" rx="9.500" ry="7" fill="#ffb1d3"/><ellipse cx="28.800" cy="41" rx="1.500" ry="2.300" fill="${INK}" stroke="none"/><ellipse cx="35.200" cy="41" rx="1.500" ry="2.300" fill="${INK}" stroke="none"/>${dots([[19, 42], [45, 42], [22, 49], [42, 49], [32, 51.500]], 1.4, INK)}`,
  // 6 Gattino Frullatino: a cat that is a blender
  () => `<path d="M12 20 11 3l12 8M52 20l1-17-12 8" fill="#fff6dc"/><path d="M52 24c10-1 10 17-3 16" fill="none" stroke-width="5"/>
<path d="M10 12h44l-5 35H15z" fill="#fff6dc"/><path d="M13.500 36c6-4 11 3 18.500 0s12-3 18.500 0L49 47H15z" fill="#ff8fb8" stroke-width="2"/>
<path d="M8 11.500h48" stroke-width="6" stroke="${INK}"/><path d="M10 11.500h44" stroke-width="2.600" stroke="#9b7bff"/>
${eyes(32, 25, 8.500, 6)}<path d="M30 32.500h4l-2 2z" fill="#ff6f9c" stroke-width="1.600"/><path d="M17 31l-6-1M17 34l-6 2M47 31l6-1M47 34l6 2" stroke-width="1.600" fill="none"/>
<path d="M14 47h36l3 14H11z" fill="#9b7bff"/><circle cx="32" cy="54" r="4" fill="#ffe11a"/><path d="M32 54l2-2" stroke-width="2"/>`,
  // 7 Tartarughino Pizzarello: a turtle with a pizza shell
  () => `<circle cx="32" cy="29" r="26.500" fill="#e8963a"/><circle cx="32" cy="29" r="21.500" fill="#ffd54a" stroke-width="1.800"/>
<circle cx="19" cy="20" r="5" fill="#f0432c" stroke-width="1.800"/><circle cx="33" cy="13.500" r="4.600" fill="#f0432c" stroke-width="1.800"/><circle cx="46" cy="22" r="5" fill="#f0432c" stroke-width="1.800"/><path d="M25 27q3-3 5 0M40 14q3 0 3 3" stroke="#1b8f3c" fill="none"/>
<path d="M10 47c-6 1-8 7-5 11 5 1 11-2 13-7zM54 47c6 1 8 7 5 11-5 1-11-2-13-7z" fill="#74d63c"/>
<path d="M15 44c0-10 6-15 17-15s17 5 17 15c0 11-7 17-17 17s-17-6-17-17z" fill="#8ee64c"/>${eyes(32, 42, 7.500, 6.300)}<path d="M26 53q6 4 12 0" fill="none"/>`,
  // 8 Anatrino Ciabattino: a duck living in a slipper
  () => `<path d="M32 7c-2-5 3-7 5-4M31 7c-5-4-9-1-7 2" fill="none"/><path d="M15 44C10 20 18 6 32 6s22 14 17 38z" fill="#ff8a2b"/>${shine('M21 19q2-6 7-8')}
${eyes(32, 21, 8, 6.500)}<path d="M20 32c3-4 21-4 24 0 3 3 0 7-4 6-4 3-12 3-16 0-4 1-7-3-4-6z" fill="#ffd21f"/><path d="M22 33.500q10 3 20 0" fill="none" stroke-width="2"/>
<path d="M8 46h48c4 8 2 15-5 15H13c-7 0-9-7-5-15z" fill="#27c4e8"/><path d="M8 57h48" fill="none" stroke-width="2"/>
<path d="M7 47c-4-5 2-9 5-6 1-5 8-5 9-1 3-4 9-3 10 0 3-4 9-3 10 1 3-4 9-2 9 2 5-2 9 3 5 6-3 4-7 3-9 0-3 4-8 3-10 0-3 4-8 3-10 0-3 3-7 3-9-1-4 4-8 2-10-1z" fill="#fff"/>`,
  // 9 Lumachino Cornettino: a snail with an ice-cream cone for a shell
  () => `<path d="M30 36 47 3l14 35z" fill="#f0a94e"/><path d="M38 21l17 14M43 11l14 15M53 17 37 33M58 28 49 37" stroke="#a65d12" stroke-width="1.700" fill="none"/><path d="M30 36 47 3l14 35z" fill="none"/>
<path d="M27 38c-3-7 4-11 8-8 2-5 10-5 12 0 4-4 12-3 13 2 5 3 3 11-1 13H30z" fill="#ff8fc7"/>
<path d="M12 22V13M27 22V13" stroke-width="5"/><path d="M4 59c-3-2-1-6 2-6-3-8-4-15-1-22 4-9 24-9 28 1 2 6 1 11 2 14h18c6 0 9 6 8 13z" fill="#6fe8d2"/>${eyes(19.500, 14, 7.800, 6.800)}<path d="M13 38q6 5 13 0" fill="none"/>${dots([[9, 34], [30, 34]], 2.2, '#ff9fb6')}`,
];
export const drawnPortrait = i => svg(PORTRAITS[i]());

/** Tung Tung. How he looks is not ours to change: a slim polished log, honey at the crown and dark below, wide staring eyes, a long nose and a knowing smile. */
const tung = over => `<svg viewBox="0 0 48 64" aria-hidden="true">
<g stroke="${INK}" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6c0-5 30-5 30 0v54c0 3-30 3-30 0z" fill="#9c4c27"/>
<g stroke="none"><path d="M10.200 7h27.600v31q-13.800 13-27.600 0z" fill="#e3a352"/><path d="M10.200 7h27.600v8.500q-13.800 4-27.600 0z" fill="#f2cd7c"/><path d="M35 7h2.800v52l-2.800.8z" fill="#74340e" opacity=".45"/><path d="M12.500 41v18M20 53v7M29 54v6" stroke="#74340e" stroke-width="1.200" fill="none"/>
<ellipse cx="24" cy="6" rx="13.600" ry="2.900" fill="#fff0c0"/><path d="M12 39q0 13 12 13.500 12-.5 12-13.500z" fill="#6f2f18"/><path d="M13.500 37q0 12 10.500 12.500 10.500-.5 10.500-12.500z" fill="#d88f4e"/>
<ellipse cx="14.900" cy="34.400" rx="4.600" ry="3.800" fill="#f9d592"/><ellipse cx="33.100" cy="34.400" rx="4.600" ry="3.800" fill="#f9d592"/><ellipse cx="16.300" cy="24.200" rx="6.500" ry="8" fill="#5e2a1b"/><ellipse cx="31.700" cy="24.200" rx="6.500" ry="8" fill="#5e2a1b"/></g>
<circle cx="16.500" cy="25.400" r="5.400" fill="#fff" stroke-width="1.500"/><circle cx="31.500" cy="25.400" r="5.400" fill="#fff" stroke-width="1.500"/>
<g stroke="none"><circle cx="17" cy="25.500" r="3.100" fill="${INK}"/><circle cx="31" cy="25.500" r="3.100" fill="${INK}"/><circle cx="18.100" cy="24.100" r="1" fill="#fff"/><circle cx="32.100" cy="24.100" r="1" fill="#fff"/></g>
<path d="M10.500 17.500q5-5.500 10.500-1.500M37.500 17.500q-5-5.500-10.500-1.500" stroke="#2c1a16" stroke-width="2.600" fill="none"/>
<path d="M22.500 18c.2 7 .2 11-.3 15-2.700.8-3 4 0 4h3.600c3 0 2.700-3.200 0-4-.5-4-.5-8-.3-15z" fill="#ffe3a6" stroke="#74340e" stroke-width="1.200"/>
<path d="M14 40.500q10 6.500 20 0" fill="none" stroke-width="2.200"/><path d="M13 39.300q.6.300 1 1.200M35 39.300q-.6.300-1 1.200" fill="none" stroke-width="1.800"/></g>${over}</svg>`;
export const TUNG_FACE = tung('');
/** Hands over his eyes, except for one gap between two fingers. */
const FINGERS = ['M8 33 20 17.500', 'M9 34 23 22.500', 'M9 36 23 28.500', 'M9 38 20 34', 'M41 30 30 13.500', 'M39 36 25 33', 'M39 38 26 37', 'M39 40 29 41'].map(d => `<path d="${d}"/>`).join('');
const PALMS = '<path d="M1 60C2 48 3 41 7 35M47 60C46 48 45 41 41 35"/><path d="M8 36v1M40 37v1" stroke-width="13"/>';
export const TUNG_PEEK = tung(`<g fill="none" stroke-linecap="round"><g stroke="${INK}" stroke-width="7.600">${PALMS.replace('"13"', '"15.400"')}${FINGERS}</g><g stroke="#eeb567" stroke-width="5">${PALMS}</g>`
  + [...FINGERS.matchAll(/<path[^>]*>/g)].map(([f]) => `<g stroke="${INK}" stroke-width="7">${f}</g><g stroke="#eeb567" stroke-width="4.800">${f}</g>`).join('') + '</g>');
