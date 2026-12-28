// The ten creatures a hider can be: index = colour index of the wire format. No imports besides constants, so the server may use it too.
import { PLAYER_COLORS } from './constants.js';

/** line = what the narrator says, in mock Italian: at most eight words, meant for an Italian voice. */
export const CRITTERS = [
  ['Granchino Telefonino', 'Granchino Telefonino! Pronto? Nessuno risponde. Tragedia!'],
  ['Bananino Pinguino', 'Bananino Pinguino! Scivolino, scivoletto, patapum!'],
  ['Ranocchio Ananasso', 'Ranocchio Ananasso! Tropicale, viscido, molto drammatico!'],
  ['Pescino Lampadino', 'Pescino Lampadino! Mezzo sushi, mezzo elettricista!'],
  ['Polpino Tostapane', 'Polpino Tostapane! Otto braccia, due fette, zero burro!'],
  ['Cocomerino Porcellino', 'Cocomerino Porcellino! Oink oink, estate tutto l’anno!'],
  ['Gattino Frullatino', 'Gattino Frullatino! Miao miao, velocità massima!'],
  ['Tartarughino Pizzarello', 'Tartarughino Pizzarello! Lento, croccante, extra mozzarella!'],
  ['Anatrino Ciabattino', 'Anatrino Ciabattino! Quaqua, ciabatta, grande eleganza!'],
  ['Lumachino Cornettino', 'Lumachino Cornettino! Due gusti, nessuna fretta!'],
].map(([name, line], i) => ({ name, line, color: PLAYER_COLORS[i] }));

/** Creature index from an index or a CSS colour; colours nobody has give creature 0. */
export const critterIndex = c => (typeof c === 'number' ? c : Math.max(0, PLAYER_COLORS.indexOf(c)));
