// A valid version 3 snapshot with every item in every mode, for tests and previews of CLIENT and LOOK that should not wait for the rules.
//   fakeArms(level, { t, kids, role }) -> Snapshot      everything stands around the first kid spawn
import { ITEM, ARMS, THING, JOB, DRAG, getBoxes, newWood, emptyBag } from '../../public/js/shared/arms.js';
import { DEFAULT_SETTINGS, SWING } from '../../public/js/shared/constants.js';
import { getOpenings } from '../../public/js/shared/breakables.js';

export const fakePlayer = fields => ({
  id: 'p', name: 'Player', color: 0, bot: false, role: 'hider', status: 'alive', ep: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
  crouch: false, sprint: false, air: false, moving: false, spot: -1, breath: 1, swingAt: 0, swingReadyAt: 0, callReadyAt: 0, tauntReadyAt: 0,
  revealUntil: 0, ult: 0, slamAt: 0, stunUntil: 0, stunDir: 0, stunKind: 0, score: 0, roundScore: 0, seeks: 0, catches: 0, caughtAt: 0, ack: 0, noSpotUntil: 0,
  planks: 3, bag: emptyBag(), found: false, job: JOB.NONE, jobId: 0, jobAt: 0, useReadyAt: 0, shotAt: 0, shotItem: 0, ...fields,
});

export function fakeArms(level, { t = 60000, kids = 9, role = 'hider' } = {}) {
  const at = level.hiderSpawns[0], boxes = getBoxes(level), id = i => (i ? `kid${i}` : 'tung');
  const players = [fakePlayer({ id: id(0), name: 'Tung', role: 'seeker', planks: 0, x: at.x, y: at.y, z: at.z - 3, yaw: Math.PI, ult: 0.4, swingReadyAt: t + SWING.cooldownMs })];
  for (let i = 1; i <= kids; i++) {                                  // kid n holds item n in the hand, and the next one in the other slot
    const item = (i - 1) % 8 + 1, other = item % 8 + 1;
    players.push(fakePlayer({ id: id(i), name: `Kid ${i}`, color: i, x: at.x + (i % 5) - 2, y: at.y, z: at.z + Math.floor(i / 5), yaw: 0, found: true,
      bag: [[item, ARMS[item].n], [other, ARMS[other].max]], shotAt: item <= 3 ? t - 40 : 0, shotItem: item <= 3 ? item : 0, useReadyAt: item <= 3 ? t + 300 : 0 }));
  }
  if (kids > 3) Object.assign(players[4], { job: JOB.SEARCH, jobId: Math.min(3, boxes.length - 1), jobAt: t - 600 });
  if (kids > 4) Object.assign(players[5], { stunUntil: t + 700, stunDir: 16, stunKind: 1 });
  const things = [], put = (item, mode, k, extra) => things.push({ id: things.length + 1, item, mode, x: at.x - 2 + k * 0.6, y: at.y, z: at.z - 1 - mode, yaw: 0, pitch: 0, by: id(1), n: ARMS[item].n, at: 0, ...extra });
  for (let item = 1; item <= 8; item++) put(item, THING.LYING, item - 1);
  put(ITEM.FLASH, THING.SET, 0, { at: t + 500 });
  put(ITEM.CLAYMORE, THING.SET, 1, { at: t - 5000 });
  put(ITEM.BEARTRAP, THING.SET, 2, { at: t - 5000 });
  put(ITEM.BRICKS, THING.SET, 4, { at: t - 5000, n: 2 });
  put(ITEM.CLOCK, THING.SET, 6, { at: t - 1000 });
  put(ITEM.BAZOOKA, THING.FLYING, 5, { y: at.y + 1, at: t - 200, pitch: 0.1 });
  const whole = newWood(kids), wood = { ...whole, hp: Math.ceil(whole.hp / 2), falls: 1, foot: true, dragUntil: t + 3000, drag: DRAG.TRAP, jolt: { n: 1, kind: 1, dir: 0 } };
  return {
    v: 3, term: 1, seq: 1, t, phase: 'seeking', phaseStart: t - 30000, phaseEnd: t + 150000, round: 1, rounds: 2, seed: level.seed, eid: 20,
    seekerId: id(0), leaderId: role === 'seeker' ? id(0) : id(1), settings: { ...DEFAULT_SETTINGS },
    doors: level.doors.map(() => false), boards: new Uint8Array(getOpenings(level).length), log: [], slam: null, call: null, players, things,
    opened: boxes.map((_, i) => i % 3 === 0), drawn: [1, 1], wood,
    events: [{ id: 18, t: t - 500, type: 'loot', by: id(1), box: 0, item: ITEM.GLOCK }, { id: 19, t: t - 300, type: 'set', by: id(1), thing: 10 }, { id: 20, t: t - 40, type: 'clang', by: id(0) }], results: null,
  };
}
