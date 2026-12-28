// Who is who on every screen (index = colour index). The only place to change when portraits rendered from the 3D models should be
// used instead of the drawn ones.
import { drawnPortrait } from './portraits.js';
import { CRITTERS } from '../shared/critters-data.js';
import { h } from './icons.js';

/** Trusted markup for h(..., { svg }). */
export const creatureFace = i => drawnPortrait(CRITTERS[i] ? i : 0);
export const creatureName = i => (CRITTERS[i] ?? CRITTERS[0]).name;
/** Fits the 16 letters of a player name. */
export const shortName = i => creatureName(i).split(' ')[0];

/** Caption text: 'Do not get *cooked*' becomes nodes in which the marked word is yellow. Player names in it stay text. */
export const loud = text => String(text).split('*').map((part, i) => (i % 2 ? h('b.hot', {}, part) : part)).filter(Boolean);
