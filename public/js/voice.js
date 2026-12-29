// The narrator: far too serious about all of this. He uses the browser's own speech, Italian if there is such a voice, and is
// never needed to play. He only ever says the lines below and the names of the kids, never what players typed: some
// browsers send spoken text to a server.
import { KIDS } from './shared/kids-data.js';
import { kidName } from './ui/faces.js';

// id: [Italian, English, weight]. A line only cuts off one that weighs less, and is dropped when it cannot start at once.
const LINES = {
  pick: i => [KIDS[i].line, `${kidName(i)}! ${any('Incredible!', 'Magnificent!', 'Dramatic!', 'Nobody asked!')}`, 1],
  hello: () => ['Signore e signori... alle armi!', 'Ladies and gentlemen... to arms!', 1],
  ready: () => ['Soldati... ai vostri cassetti!', 'Soldiers... to your drawers!', 2],
  count: () => ['Tung Tung... non guardare!', 'Tung Tung... no peeking!', 2],
  seek: () => ['Sahùùùr!', 'Sahoooor!', 2],
  caught: i => any([`${kidName(i)}... a nanna!`, `${kidName(i)}... bedtime!`, 3], [`Mamma mia! ${kidName(i)}... buonanotte!`, `Mamma mia! ${kidName(i)}... good night!`, 3]),
  armed: () => ['Un bambino armato. Che bello.', 'An armed child. Wonderful.', 1],
  snap: () => ['Trappola! Un classico.', 'Trap! A classic.', 2],
  blind: () => ['Non vede niente!', 'He sees nothing!', 2],
  bricks: () => ['I mattoncini... no!', 'The bricks... no!', 2],
  down: () => ['Cade! Come un albero!', 'He falls! Like a tree!', 4],
  timber: () => ['Legna da ardere. Buonanotte.', 'Firewood. Good night.', 5],
  dodge: () => ['Troppo facile.', 'Too easy.', 2],
  last: () => ['Trenta secondi! Panico!', 'Thirty seconds! Panic!', 4],
  seekerWins: () => any(['Tutti a nanna. Un capolavoro.', 'Everybody is asleep. A masterpiece.', 5], ['Signore e signori... buonanotte.', 'Ladies and gentlemen... good night.', 5]),
  hidersWin: () => any(['Ancora svegli! Incredibile!', 'Still awake! Incredible!', 5], ['Tung Tung... che delusione.', 'Tung Tung... what a disappointment.', 5]),
  test: () => ['Io sono il narratore. Molto importante.', 'I am the narrator. Very important.', 5],
};
const any = (...list) => list[Math.floor(Math.random() * list.length)];
const START_MS = 1200, DEEP = /cosimo|luca|rocco|diego|giorgio|eddy|reed|male|daniel|fred/i;

export class Narrator {
  /** settings: live { narrator, volume }; duck(on) is told when he starts and stops, to turn the music down. */
  constructor(settings, duck = () => {}) {
    Object.assign(this, { settings, duck, synth: globalThis.speechSynthesis ?? null, weight: 0, line: null });
    this.synth?.getVoices();                                   // some browsers only start loading them now
  }

  get voice() {
    const list = this.synth.getVoices(), best = lang => list.filter(v => v.lang.toLowerCase().startsWith(lang)).sort((a, b) => b.localService - a.localService || DEEP.test(b.name) - DEEP.test(a.name))[0];
    return best('it') ?? best('en') ?? null;
  }

  /** On phones the first call has to come from a tap. who = colour index, for the lines about a kid. */
  say(id, who = 0, delay = 0) {
    if (!this.synth || !this.settings.narrator || !this.settings.volume || document.hidden) return;
    clearTimeout(this.waiting);
    if (delay) { this.waiting = setTimeout(() => this.say(id, who), delay); return; }
    try {
      const [italian, english, weight] = LINES[id](who), { voice } = this;
      if (this.line && weight <= this.weight && id !== 'pick') return;
      if (this.line) this.hush();
      const local = !voice || voice.lang.toLowerCase().startsWith('it'), line = new SpeechSynthesisUtterance(voice && local ? italian : english);
      if (voice) { line.voice = voice; line.lang = voice.lang; }
      Object.assign(line, { pitch: 0.55, rate: 0.92, volume: Math.min(1, this.settings.volume * 1.3) });
      const done = () => { if (this.line === line) { this.line = null; this.duck(false); } };
      line.onstart = () => { clearTimeout(this.late); if (this.line === line) this.duck(true); };
      line.onend = line.onerror = done;
      Object.assign(this, { line, weight });
      this.synth.speak(line);
      this.late = setTimeout(() => { if (this.line === line) this.hush(); }, START_MS);
    } catch { this.line = null; }
  }

  hush() {
    clearTimeout(this.waiting); clearTimeout(this.late);
    if (!this.line) return;
    this.line = null;
    this.duck(false);
    try { this.synth.cancel(); } catch { /* nothing to stop */ }
  }
}
