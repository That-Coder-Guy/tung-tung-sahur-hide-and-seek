// The narrator: short lines, an off switch, important lines first, and nothing breaks where the browser cannot speak.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Narrator } from '../public/js/voice.js';
import { PLAYER_COLORS } from '../public/js/shared/constants.js';
import { KIDS } from '../public/js/shared/kids-data.js';
import { kidFace, kidName, shortName } from '../public/js/ui/faces.js';
import { REASON_TEXT, ROLE_TEXT, TIPS } from '../public/js/ui/copy.js';

globalThis.document ??= { hidden: false };
globalThis.SpeechSynthesisUtterance ??= class { constructor(text) { this.text = text; } };

function speaker(langs = ['it-IT']) {
  const said = [];
  const synth = { said, cancelled: 0, getVoices: () => langs.map(lang => ({ lang, name: lang, localService: true })), speak: u => { said.push(u); u.onstart(); }, cancel: () => { synth.cancelled++; } };
  return synth;
}
function narrator(synth, settings = {}) {
  const n = new Narrator({ narrator: true, volume: 1, ...settings }, on => { n.ducked = on; });
  n.synth = synth;
  return n;
}

test('every colour has a kid with a face and a name that fits', () => {
  for (const i of PLAYER_COLORS.keys()) {
    assert.match(kidFace(i), /^<svg /);
    assert.ok(shortName(i).length <= 16 && kidName(i).startsWith(shortName(i)));
  }
  assert.equal(new Set(PLAYER_COLORS.map((_, i) => kidFace(i))).size, PLAYER_COLORS.length);
  assert.equal(new Set(PLAYER_COLORS.map((_, i) => shortName(i))).size, PLAYER_COLORS.length);       // the first word is used alone
  assert.equal(kidName(99), kidName(0));
  for (const { name, line } of KIDS) assert.ok(line.startsWith(`${name}!`) && line.split(' ').length <= 8, line);
});

test('kids get bonked and sent to bed, nobody is cooked', () => {
  assert.doesNotMatch(JSON.stringify([ROLE_TEXT, TIPS, REASON_TEXT]), /cook|chef|lunch|brainrot|creature|animal/i);
  for (const id of ['caught', 'seekerWins', 'hidersWin']) {
    for (const lang of ['it-IT', 'en-US']) for (let i = 0; i < 20; i++) {
      const synth = speaker([lang]);
      narrator(synth).say(id, i % 10);
      assert.doesNotMatch(synth.said[0].text, /\bcook|\bcott|\bcrud|pranzo|lunch|well done/i);
    }
  }
});

test('the narrator speaks short lines, Italian with an Italian voice and English otherwise', () => {
  for (const [langs, hidden] of [[['en-US', 'it-IT'], /Too easy/], [['en-US'], /Troppo/]]) {
    for (const id of ['pick', 'hello', 'ready', 'count', 'seek', 'armed', 'snap', 'blind', 'bricks', 'down', 'timber', 'caught', 'dodge', 'last', 'seekerWins', 'hidersWin', 'test']) {
      const synth = speaker(langs);
      narrator(synth).say(id, 3);
      assert.equal(synth.said.length, 1, id);
      assert.ok(synth.said[0].text.split(' ').length <= 9, synth.said[0].text);
      assert.doesNotMatch(synth.said[0].text, hidden);
    }
  }
});

test('an important line cuts off a lesser one, never the other way round, and the music comes back', () => {
  const synth = speaker(), n = narrator(synth);
  n.say('ready', 1); n.say('dodge');
  assert.equal(synth.said.length, 1);
  assert.equal(n.ducked, true);
  n.say('last');
  assert.deepEqual([synth.said.length, synth.cancelled], [2, 1]);
  synth.said[0].onend();                                       // late news about the line that was cut off
  assert.equal(n.ducked, true);
  synth.said[1].onend();
  assert.equal(n.ducked, false);
  n.say('dodge');
  assert.equal(synth.said.length, 3);
  n.hush();
});

test('silent when switched off, muted or impossible', () => {
  for (const settings of [{ narrator: false }, { volume: 0 }]) { const synth = speaker(); narrator(synth, settings).say('last'); assert.equal(synth.said.length, 0); }
  narrator(null).say('last'); narrator(null).hush();
  narrator({ getVoices: () => [], speak() { throw new Error('not allowed'); }, cancel() {} }).say('last');
});
