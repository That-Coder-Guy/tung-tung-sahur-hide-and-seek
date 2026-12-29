// What a tap does. The whole rule book for fingers in one place: what is there (pick, see pick.js) and how things stand go in, one deed comes out. Pure logic.
//
// s = { on: is he playing?, watching, role: 'hider' | 'seeker', hunt: SEEKING (otherwise GET READY), stunned, spot: does he sit in a hiding place?,
//       call: null | { open }, wave: null | { open: jump now },
//       hand: 'empty' | 'gun' | 'flash' | 'place' (a trap or the clock), foe: null | { dist }: Tung Tung up and in plain sight, taunt: ready again?,
//       job: null | { kind: 'search' | 'board', id }, stick: 0..1 how far it is pushed, near: the kid the bat may get, or null }
// Deeds: next, answer, jump, leave, leap (out of the hiding place, then jump), do (thing: send its act), hide (thing), shoot (figure or null = at the point),
//        throw, place, taunt, swing (at: 'kid' | 'figure' | 'thing' | 'point'), note (text), far: nothing in reach there; if that is furniture or a door within
//        8 m, the game says "Walk closer" (or "Already searched"). null = nothing at all, not even a sound.

export const SHY = 4, HEARD = 14;             // metres to him: nearer nobody taunts by accident, farther he does not hear it
export const NOTES = { save: 'Save it for Tung Tung', far: 'Walk closer', gone: 'Too far now', empty: 'Already searched', deaf: 'He cannot hear you', again: 'Not again yet' };
const note = key => ({ do: 'note', text: NOTES[key] });

/** With what in the hand does he come before the furniture? */
export const thingsFirst = s => s.role === 'hider' && !(s.hunt && (s.hand === 'gun' || s.hand === 'flash'));

/** The finger lands. What cannot wait happens at once: the bat at a kid close by, the first shot at him. -> deed or null. hold: this finger stays on him. */
export function onLand(s, pick) {
  if (!s.on || s.stunned || !s.hunt || s.call?.open || s.wave?.open || s.spot) return null;
  if (s.role === 'seeker') return s.near ? { do: 'swing', at: 'kid' } : null;
  return s.hand === 'gun' && pick.by === 'figure' ? { do: 'shoot', figure: pick.figure, hold: true } : null;
}
/** No hurry with this one: however long the finger rests, it counts when it lifts. Doors only by their sign, because thumbs that look around lie on them all the time. */
export const isSure = (s, pick) => pick.by === 'sign' || pick.by === 'figure' || (pick.by === 'thing' && pick.thing.kind !== 'door') || (s.role === 'hider' && s.hunt && s.hand === 'flash');

/** The finger lifts and it was a tap. half: where it landed, 'stick' | 'look'. pick.box: on furniture that is still full, but out of reach. -> deed or null */
export function onTap(s, pick, half) {
  if (s.watching) return { do: 'next' };
  if (!s.on) return null;
  if (s.call?.open) return { do: 'answer' };
  if (s.wave && s.spot) return { do: 'leap' };
  if (s.wave?.open) return { do: 'jump' };
  if (s.stunned) return null;
  if (s.spot) return pick.by === 'sign' && pick.thing.kind === 'out' ? { do: 'leave' } : null;
  return s.role === 'seeker' ? bat(s, pick, half) : kid(s, pick, half);
}

function kid(s, { by, thing, figure, box }, half) {
  if (thing) {
    const busy = s.job && s.job.id === thing.id && (s.job.kind === 'search') === (thing.kind === 'box');
    if (busy) return thing.hide ? { do: 'hide', thing } : null;                      // tapped again: in, however soon
    return { do: 'do', thing };
  }
  const armed = s.hand === 'gun' || s.hand === 'flash', open = by === 'open';
  if (open && half === 'stick') return null;                                        // a thumb that comes down to walk
  if (box && (s.hand === 'place' || armed && !(s.hunt && s.foe))) return { do: 'far' };      // that drawer is meant, not the floor before it: the trap stays in his hand
  if (s.hand === 'place') return { do: 'place', figure };
  if (armed) return !s.hunt || !s.foe ? note('save') : s.hand === 'flash' ? { do: 'throw', figure } : open ? { do: 'shoot', figure: null } : null;      // on him it has gone off already
  if (open) return { do: 'far' };
  return !s.foe || s.foe.dist < SHY ? null : s.foe.dist > HEARD ? note('deaf') : s.taunt ? { do: 'taunt' } : note('again');
}

function bat(s, { by, figure, thing }, half) {
  if (!s.hunt) return null;
  if (s.near) return { do: 'swing', at: 'kid' };                                    // he has come within reach since it landed
  if (figure) return { do: 'swing', at: 'figure', figure };                         // too far to hit, but his bullets come from there
  if (thing) return { do: 'swing', at: 'thing', thing };
  return { do: 'swing', at: 'point', wall: half === 'look', on: s.stick < 0.3 };     // not wall: in the stick half only doors, boards and furniture; on: he goes on by himself until there is a hole. Out of reach (swingTo gives null) = far
}

/** Does he go on smacking the wall by himself? meets: is the piece still there on that ray?, n = blows so far. Now and then one goes through the peephole into the wall behind. */
export const smacksOn = (s, { meets, n }) => s.on && s.hunt && !s.stunned && !s.near && meets && n < 26 && s.stick < 0.3;
