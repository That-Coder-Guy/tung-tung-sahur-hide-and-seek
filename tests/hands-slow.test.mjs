// The slow jobs with one tap instead of holding. Replaces the E and B part of hands.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Hands, jobProgress } from '../public/js/ui/hands.js';
import { BOARD } from '../public/js/shared/constants.js';
import { JOB, SEARCH } from '../public/js/shared/arms.js';

/** Plays the local side against a host that hears and answers `lag` ms late. tap(t) -> { kind, id, pry } to begin, or null; frame(t) -> { move, able, grounded, blocked }. */
function play(tap, frame = () => ({}), { lag = 120, ms = 4000, boards = 0, deaf = false } = {}) {
  const host = { boards: [boards], opened: [false, false], job: 0, jobId: 0, jobAt: 0, planks: 3 }, mail = [], seen = [], sent = [], out = [], hands = new Hands((...action) => { sent.push(action[0]); mail.push([t + lag, action]); });
  let view = structuredClone(host), t = 1000;
  for (; t < 1000 + ms; t += 16) {
    while (mail[0]?.[0] <= t) { const [type, id] = mail.shift()[1]; if (type === 'stop') host.job = 0; else if (!deaf && !host.job) Object.assign(host, { job: type === 'board' ? JOB.BOARD : JOB.SEARCH, jobId: id, jobAt: t }); }
    if (host.job === JOB.SEARCH && t - host.jobAt >= SEARCH.ms) { host.opened[host.jobId] = true; host.job = 0; }
    if (host.job === JOB.BOARD && t - host.jobAt >= (host.boards[0] ? BOARD.pryMs : BOARD.buildMs)) { if (!host.boards[0]) host.planks--; host.boards = [host.boards[0] ? 0 : BOARD.hp]; host.job = 0; }
    seen.push([t + lag, structuredClone(host)]); while (seen[0][0] <= t) view = seen.shift()[1];
    const what = tap(t - 1000); if (what) hands.begin(what, t);
    const did = hands.step({ t, me: view, S: view, move: 0, able: true, grounded: true, blocked: false, ...frame(t - 1000) }); if (did) out.push(did);
  }
  return { out, sent, host, hands };
}
const at = (ms, what) => t => (t >= ms && t < ms + 16 ? what : null), box = { kind: 'search', id: 0 }, planks = { kind: 'board', id: 0, pry: false };

test('one tap: it begins at once and goes on to the end by itself', () => {
  const a = play(at(0, box)), b = play(at(0, planks)), c = play(at(0, { ...planks, pry: true }), undefined, { boards: 2 });
  assert.deepEqual([a.out, a.sent, a.host.opened[0]], [['start', 'done'], ['search'], true]);
  assert.deepEqual([b.out, b.sent, b.host.boards[0], b.host.planks], [['start', 'knock', 'knock', 'knock', 'done'], ['board'], BOARD.hp, 2]);
  assert.deepEqual([c.out, c.host.boards[0]], [['start', 'done'], 0]);
});
test('tapping it again changes nothing, tapping something else does that instead', () => {
  assert.deepEqual(play(t => at(0, box)(t) ?? at(300, box)(t)).sent, ['search']);
  const two = play(t => at(0, box)(t) ?? at(400, { kind: 'search', id: 1 })(t));
  assert.deepEqual([two.sent, two.host.opened], [['search', 'stop', 'search'], [false, true]]);
});
test('walking stops it, but not the push that brought him there, nor a resting thumb', () => {
  for (const move of [() => 0.2, () => 1, t => (t < 400 ? 1 : 0)]) assert.equal(play(at(0, box), t => ({ move: move(t) })).host.opened[0], true);
  const away = play(at(0, planks), t => ({ move: t > 900 ? 1 : 0 })); assert.deepEqual([away.sent, away.host.boards[0], away.host.job, away.out.at(-1)], [['board', 'stop'], 0, 0, 'lost']);
  assert.equal(play(at(0, box), t => ({ able: t < 500 })).out.at(-1), 'lost', 'knocked over');
});
test('tapped in the air it begins on the floor; in vain it is forgotten; a refusal ends the pose', () => {
  assert.deepEqual(play(at(0, box), t => ({ grounded: t > 500 })).out, ['start', 'done']); assert.deepEqual(play(at(0, box), () => ({ grounded: false })).sent, []);
  const no = play(at(0, box), undefined, { deaf: true }); assert.deepEqual([no.sent, no.hands.job, no.out.at(-1)], [['search', 'stop'], null, 'lost']);
  assert.deepEqual(play(at(0, planks), t => ({ blocked: t > 50 && t < 90 }), { lag: 200 }).out, ['start', 'lost']);
  assert.equal(jobProgress({ kind: 'board', at: 0, pry: true }, BOARD.pryMs / 2), 0.5);
});
