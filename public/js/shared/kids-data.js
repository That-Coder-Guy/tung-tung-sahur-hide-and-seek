// The ten kids a hider can be, by the pattern on their nightwear and nightcap: index = colour index of the wire format. No imports besides constants, so the server may use it too.
import { PLAYER_COLORS } from './constants.js';

/** line = what the narrator says, in mock Italian: at most eight words, meant for an Italian voice. */
export const KIDS = [
  ['Razzetto Pisolino', 'Razzetto Pisolino! Tre, due, uno... già dorme!'],
  ['Bananino Dormiglino', 'Bananino Dormiglino! Scivola piano, non svegliare nessuno!'],
  ['Dinosaurino Russatello', 'Dinosaurino Russatello! Roar piccolino, russare grandissimo!'],
  ['Stellino Sognatello', 'Stellino Sognatello! Brilla, brilla... troppo visibile!'],
  ['Fantasmino Pisolino', 'Fantasmino Pisolino! Buuu! Nascosto sotto il lenzuolo!'],
  ['Cuoricino Dormiglino', 'Cuoricino Dormiglino! Batte forte, dorme piano, buonanotte!'],
  ['Biscottino Pisolino', 'Biscottino Pisolino! Briciole nel letto. Che mistero!'],
  ['Ranocchino Russatello', 'Ranocchino Russatello! Cra cra, ronf ronf!'],
  ['Volpino Dormiglino', 'Volpino Dormiglino! Furbissimo. Già addormentato.'],
  ['Nuvolino Sognatello', 'Nuvolino Sognatello! Morbido, silenzioso, quasi invisibile!'],
].map(([name, line], i) => ({ name, line, color: PLAYER_COLORS[i] }));

/** Kid index from an index or a CSS colour; colours nobody has give kid 0. */
export const kidIndex = c => (typeof c === 'number' ? c : Math.max(0, PLAYER_COLORS.indexOf(c)));
