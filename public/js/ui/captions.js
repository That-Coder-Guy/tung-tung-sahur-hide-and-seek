// The narrator's words as loud captions over the picture, a few at a time, so that the joke also lands without sound.
import { h } from './icons.js';

const PIECE_MS = 720, LAST_MS = 1300;

/** 'Pronto? Nessuno risponde. Tragedia!' becomes pieces of one to three words that end where the sentence does. */
export function pieces(text) {
  const out = [];
  for (const part of text.match(/[^.,!?]+[.,!?]*/g) ?? []) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    for (let left = words.length; left > 0;) { const n = left === 4 ? 2 : Math.min(3, left); out.push(words.splice(0, n).join(' ').replace(/,$/, '')); left -= n; }
  }
  return out;
}

/** el = where they appear. show(text) replaces what is still running; every second piece is the yellow one. */
export function createCaptions(el) {
  let timer = 0;
  const clear = () => { clearTimeout(timer); el.replaceChildren(); };
  return {
    clear,
    show(text) {
      const list = pieces(text), step = i => {
        if (i >= list.length) return clear();
        el.replaceChildren(h(i % 2 ? 'b.loud.hot' : 'b.loud', {}, list[i]));
        timer = setTimeout(step, i === list.length - 1 ? LAST_MS : PIECE_MS, i + 1);
      };
      clear();
      step(0);
    },
  };
}
