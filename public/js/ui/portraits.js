// Flat drawn portraits, 64 x 64: the ten kids in their nightcaps (index = colour index) and Tung Tung. Trusted markup, no user text.
const INK = '#120818';
const svg = body => `<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="${INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
const put = (x, y, size, turn, body) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size})">${body}</g>`;

// ---- faces: the head is an oval around (32, 41), 20 wide and 17 high to each side ----
/** One big eye: x, y, radius, where the pupil looks (-1 to 1 each way). */
const eye = (x, y, r, dx = 0, dy = 0.15) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke-width="2.200"/><circle cx="${x + dx * r * 0.4}" cy="${y + dy * r * 0.4}" r="${r * 0.54}" fill="${INK}" stroke="none"/><circle cx="${x + dx * r * 0.4 + r * 0.2}" cy="${y + dy * r * 0.4 - r * 0.22}" r="${r * 0.2}" fill="#fff" stroke="none"/>`;
const eyes = (gap, r, dx, dy, y = 40) => eye(32 - gap, y, r, dx, dy) + eye(32 + gap, y, r, dx, dy);
const line = (d, width = 2.4) => `<path d="${d}" fill="none" stroke-width="${width}"/>`;
const shut = (x, y = 41) => line(`M${x - 4.5} ${y}q4.500 4 9 0`, 2.8);
const cheeks = (fill, y = 47.5) => [17.5, 46.5].map(x => `<ellipse cx="${x}" cy="${y}" rx="3" ry="2.200" fill="${fill}" stroke="none"/>`).join('');
const open = (d, tongue = '') => `<path d="${d}" fill="#7a1f33" stroke-width="2.200"/>${tongue}`;
const freckles = [[15.8, 47.4], [18.4, 49.6], [48.2, 47.4], [45.6, 49.6]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".95" fill="#c4713d" stroke="none"/>`).join('');

// ---- nightcaps: one outline with the tip over his left ear, as in 3D. at = where the pompom hangs ----
const CAPS = {
  flop: { d: 'M12 29C10 12 19 3 33 3c15 0 25 9 26 23l-6 3C52 23 50 20 47 18c3 4 5 7 5 11z', at: [56, 31] },              // over one ear
  tail: { d: 'M12 29C10 12 18 4 31 4c18 0 28 12 28 38h-7c0-10-1-17-5-22 3 4 5 6 5 9z', at: [55.5, 46] },                  // all the way down
  hook: { d: 'M12 29C9 14 20 3 47 4l3 7c-5 1-6 3-4 6 4 4 6 8 6 12z', at: [51, 8] },                                        // a short tip that stands off
};
/** Cap with its pattern, cuff and pompom. cap = [shape, colour, cuff colour], prints = where the pattern goes. */
function nightcap([shape, color, cuff], prints) {
  const { d, at: [x, y] } = CAPS[shape];
  return `<path d="${d}" fill="${color}"/>${prints}<path d="M11.500 24.500q20.500-7 41 0a3.700 3.700 0 0 1-1 7.300q-19.500-5.500-39 0a3.700 3.700 0 0 1-1-7.300z" fill="${cuff}"/><circle cx="${x}" cy="${y}" r="5" fill="${cuff}"/>`;
}

// ---- patterns, each about 12 across around (0, 0) ----
const PRINTS = {
  rocket: '<path d="M-2 4l2 6 2-6z" fill="#ffe11a" stroke-width="1.500"/><path d="M-3 0-6 5h12L3 0z" fill="#2f7dff" stroke-width="1.500"/><path d="M-3-3h6v7h-6z" fill="#fff" stroke-width="1.500"/><path d="M-3-3C-3-6-1.500-8 0-9c1.500 1 3 3 3 6z" fill="#2f7dff" stroke-width="1.500"/>',
  banana: '<path d="M-6-4C-5 5 3 7 7 1l-1-2C2 1-2 0-3.500-5z" fill="#fff6c2" stroke-width="1.800"/>',
  dino: `<path d="M-9 4.500C-6 4-5-1-1-1c3 0 3-7 6-7 3 0 4 1 4 3.500H5.500C5.500-1 6 2 5 6H2.500V3.500h-4V6H-4V3.500C-5.500 5-7 5.500-9 4.500z" fill="#0f7f45" stroke-width="1.600"/><circle cx="6" cy="-5.800" r=".9" fill="#fff" stroke="none"/>`,
  star: '<path d="M0-6.500 1.900-2l4.700.4-3.600 3.100L4.100 6.100 0 3.600l-4.100 2.500 1.100-4.600-3.600-3.100L-1.900-2z" fill="#ffe11a" stroke-width="1.700"/>',
  moon: '<path d="M2-5.500a6 6 0 1 0 4 8.500A6 6 0 0 1 2-5.500z" fill="#fff6c2" stroke-width="1.700"/>',
  ghost: `<path d="M-5 6v-7c0-8 10-8 10 0v7L2.500 4 0 6l-2.500-2z" fill="#fff" stroke-width="1.700"/><circle cx="-1.800" cy="-1.500" r="1.100" fill="${INK}" stroke="none"/><circle cx="1.800" cy="-1.500" r="1.100" fill="${INK}" stroke="none"/>`,
  heart: '<path d="M0 6C-9 0-6-7-2.500-6-1-5.700 0-4 0-3.500 0-4 1-5.700 2.500-6 6-7 9 0 0 6z" fill="#e8206e" stroke-width="1.700"/>',
  cookie: `<circle r="5.800" fill="#c8813c" stroke-width="1.700"/><g fill="#4a2413" stroke="none"><circle cx="-2" cy="-2" r="1.300"/><circle cx="2.300" cy="-1" r="1.300"/><circle cy="2.700" r="1.300"/></g>`,
  frog: `<path d="M-6 1c0-3 1-4 2-4 0-4 4-4 4-1 0-3 4-3 4 1 1 0 2 1 2 4 0 6-12 6-12 0z" fill="#148a3c" stroke-width="1.500"/><circle cx="-2" cy="-3.300" r="1.200" fill="#fff" stroke="none"/><circle cx="2" cy="-3.300" r="1.200" fill="#fff" stroke="none"/>`,
  fox: `<path d="M-6-6l4 2.500h4L6-6v6L0 6l-6-6z" fill="#c9380a" stroke-width="1.600"/><path d="M-5 1l3.500-.5L0 5l1.500-4.500L5 1 0 5.500z" fill="#fff" stroke="none"/>`,
  cloud: '<path d="M-5 4c-4 0-4-6 0-6 0-5 7-5 8-1 5-1 6 7 1 7z" fill="#fff" stroke-width="1.700"/>',
};
const print = (kind, ...list) => list.map(([x, y, size = 1, turn = 0]) => put(x, y, size, turn, PRINTS[kind])).join('');

/** skin, back = hair behind the head, front = hair on the forehead (the cuff covers its top), cap, prints, face, over = in front of everything, wear = the pattern on the shoulders. */
const kid = ({ skin, back = '', front = '', cap, prints, wear, face, over = '' }) => `<path d="M8 68c0-11 9-13 24-13s24 2 24 13z" fill="${cap[1]}"/>${print(wear, [14.5, 61.5, 0.5, -12], [49.5, 61.5, 0.5, 12])}${back}
<circle cx="12" cy="42" r="4" fill="${skin}"/><circle cx="52" cy="42" r="4" fill="${skin}"/><path d="M12 39c0-11 8-17 20-17s20 6 20 17c0 13-8 19.500-20 19.500S12 52 12 39z" fill="${skin}"/>${face}${front}${nightcap(cap, prints)}${over}`;
const hair = (d, fill) => `<path d="${d}" fill="${fill}"/>`;

const PORTRAITS = [
  // 0 Razzetto Pisolino: rockets, ready for take-off and one milk tooth short
  () => kid({
    skin: '#c98652', cap: ['flop', '#ff4a34', '#2f6fff'], wear: 'rocket', prints: print('rocket', [33, 15.5, 1.05, 24]),
    front: hair('M12 38c-1-5 0-9 2-11h9l-4 5-1-2-3 6zM52 38c1-5 0-9-2-11h-9l4 5 1-2 3 6z', '#2a1712'),
    face: `${eyes(8, 6, 0, -0.7)}${line('M18 32.500l8 1.500M46 32.500l-8 1.500', 2.6)}<path d="M23 49q9 3 18 0-2 7-9 7t-9-7z" fill="#fff" stroke-width="2.200"/><path d="M30.500 50h3.500v3h-3.500z" fill="${INK}" stroke="none"/>`,
  }),
  // 1 Bananino Dormiglino: bananas, ginger curls, freckles, tongue out
  () => kid({
    skin: '#ffd9b5', cap: ['hook', '#ffd21f', '#fff'], wear: 'banana', prints: print('banana', [23, 17, 1, 0], [38, 12, 1, 30]),
    back: hair('M14 30c-9 0-10 8-6 11-4 4 0 10 6 8zM50 30c9 0 10 8 6 11 4 4 0 10-6 8z', '#e8622a'),
    face: `${eyes(8, 6.2, 0.6, 0)}${freckles}${open('M25 49.500q7 2.500 14 0-1 6-7 6t-7-6z', '<path d="M30 52.500q3-1.500 6 0v3q-3 3.500-6 0z" fill="#ff7f9d" stroke-width="1.600"/>')}`,
  }),
  // 2 Dinosaurino Russatello: dinosaurs, two puffs of black hair, a roar
  () => kid({
    skin: '#7a4528', cap: ['flop', '#2fcf7a', '#eaffd9'], wear: 'dino', prints: print('dino', [32, 14.5, 1.05, 0]),
    back: `<circle cx="8.500" cy="37" r="7.500" fill="#1d1016"/><circle cx="55.500" cy="37" r="7.500" fill="#1d1016"/>`,
    face: `${eyes(8, 5.8, 0, 0)}${line('M17.500 33.500l7 1.500M46.500 33.500l-7 1.500', 2.6)}${open('M23 48.500q9-2.500 18 0 0 8-9 8t-9-8z', '<path d="M25.500 48.500l2 2.800 2-3zM34.500 48.300l2 3 2-2.800z" fill="#fff" stroke="none"/>')}`,
  }),
  // 3 Stellino Sognatello: stars and moons, round glasses, a straight dark fringe
  () => kid({
    skin: '#f3c08f', cap: ['tail', '#2f8cff', '#fff'], wear: 'star', prints: print('star', [25, 14, 1.05, -8]) + print('moon', [42, 15, 0.9, 0]),
    front: hair('M12 40V27h40v13c-2 0-3-2-3-5H15c0 3-1 5-3 5z', '#241a2e'),
    face: `<g fill="#dff4ff"><circle cx="22.500" cy="43" r="8"/><circle cx="41.500" cy="43" r="8"/></g>${line('M30.500 42q1.500-1.500 3 0')}${[22.5, 41.5].map(x => `<circle cx="${x}" cy="42.500" r="3.600" fill="${INK}" stroke="none"/><circle cx="${x + 1.3}" cy="41" r="1.300" fill="#fff" stroke="none"/>`).join('')}${line('M29 54q3 2 6 0')}`,
  }),
  // 4 Fantasmino Pisolino: little ghosts, a black bob, a frightened o
  () => kid({
    skin: '#ffe3cc', cap: ['flop', '#a45cff', '#efe0ff'], wear: 'ghost', prints: print('ghost', [29, 14.5, 1.1, -6]),
    back: hair('M12 26C3 34 5 50 6 57c5 2 9 1 11-2h30c2 3 6 4 11 2 1-7 3-23-6-31z', '#1b1430'),
    face: `${eyes(8.5, 7.2, 0, -0.2, 39.5)}${cheeks('#ff9fae', 49)}<ellipse cx="32" cy="52" rx="3" ry="3.600" fill="#7a1f33" stroke-width="2.200"/>`,
  }),
  // 5 Cuoricino Dormiglino: hearts, brown braids with bows, a wink
  () => kid({
    skin: '#e0a06c', cap: ['flop', '#ff7fbd', '#fff'], wear: 'heart', prints: print('heart', [28, 14, 1.15, -6], [44, 14, 0.7, 14]),
    back: hair('M14 36C4 36 5 46 7 48c-4 5-2 10 1 14 5-1 8-5 6-10 3-4 2-7 0-9zM50 36c10 0 9 10 7 12 4 5 2 10-1 14-5-1-8-5-6-10-3-4-2-7 0-9z', '#6b3318'),
    front: hair('M12 36c0-4 1-7 3-9h20c-4 6-13 7-23 9z', '#6b3318'),
    face: `${eye(24, 41, 6.2, 0.2, 0)}${shut(40.5, 41.5)}${cheeks('#ff6f8f', 49)}${line('M25 50q8 6.500 14-.500')}`,
  }),
  // 6 Biscottino Pisolino: cookies, fast asleep with a bubble at the nose
  () => kid({
    skin: '#9c5f38', cap: ['tail', '#fff1cf', '#ff9f6b'], wear: 'cookie', prints: print('cookie', [39, 14, 1.1, 0], [23, 14, 0.85, 40]),
    front: hair('M52 40c1-6 0-10-2-13H30c2 6 12 8 22 13z', '#2c1712'),
    face: `${shut(23.5)}${shut(41)}${cheeks('#e0735a', 48)}<path d="M26 51.500q5-3 9 0-3 4-9 0z" fill="#7a1f33" stroke-width="2"/>`, over: '<circle cx="42" cy="51.500" r="5.500" fill="#bfeaff" fill-opacity=".9" stroke-width="2"/><path d="M39.500 50q.8-1.800 2.500-2" stroke="#fff" stroke-width="1.800" fill="none"/>',
  }),
  // 7 Ranocchino Russatello: frogs, a blond pudding-bowl cut, the widest grin of all
  () => kid({
    skin: '#ffcda0', cap: ['hook', '#8ee63c', '#fbffe0'], wear: 'frog', prints: print('frog', [38, 16.5, 1.15, 0], [23, 13, 0.75, -10]),
    back: hair('M12 26c-7 5-7 16-5 23 4 0 7-1 8-4h34c1 3 4 4 8 4 2-7 2-18-5-23z', '#ffd45c'),
    front: hair('M12 37V27h40v10c-13-5-27-5-40 0z', '#ffd45c'),
    face: `${eyes(9.5, 5.6, 0, 0, 42)}${line('M20 49.500c4 6.500 20 6.500 24 0', 2.6)}${cheeks('#ff9a7a', 50)}`,
  }),
  // 8 Volpino Dormiglino: foxes, wild red-brown hair, up to something
  () => kid({
    skin: '#f6bd8c', cap: ['flop', '#ff8a1f', '#fff'], wear: 'fox', prints: print('fox', [29, 14.5, 1.15, -4]),
    back: hair('M13 26 4 29l4 4-7 5 7 2-4 7 8 1h40l8-1-4-7 7-2-7-5 4-4-9-3z', '#a33a16'),
    face: `${eyes(8, 6, 0.75, 0.1)}<path d="M17 40.500a7 7 0 0 1 14 0zM33 40.500a7 7 0 0 1 14 0z" fill="#f6bd8c" stroke-width="2.200"/>${line('M25.500 50.500q8 4.500 14-2.500')}`,
  }),
  // 9 Nuvolino Sognatello: clouds, short black twists, a yawn with a tear in one eye
  () => kid({
    skin: '#5d3520', cap: ['tail', '#35d6d8', '#fff'], wear: 'cloud', prints: print('cloud', [25, 15, 1.15, 0], [42, 15, 0.8, 0]),
    back: [[8, 33], [8, 41], [9.5, 49], [56, 33], [54.5, 49]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.200" fill="#160d12"/>`).join(''),
    face: `${line('M18.500 41q4.500-4.500 9 0M36.500 41q4.500-4.500 9 0', 2.8)}<path d="M47 43c3 4 1 6-.5 6s-3-2 .5-6z" fill="#9fe6ff" stroke-width="1.600"/>${open('M25 50.500c0-7 14-7 14 0s-14 7.500-14 0z', '<path d="M28 53.500q4-3 8 0-4 3.500-8 0z" fill="#ff7f9d" stroke="none"/>')}`,
  }),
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
