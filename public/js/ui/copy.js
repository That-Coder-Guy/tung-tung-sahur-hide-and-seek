// Player-facing texts that are used in more than one place.
export const ROLE_TEXT = {
  seeker: {
    title: 'You are Sahur', goal: 'Find every kid before the night is over.',
    brief: [
      ['Click', 'primary', 'Swing. Whatever you hit breaks.'],
      ['Q', 'ability', 'Knock. Silent kids give themselves away.'],
      ['R', 'slam', 'Slam the ground when the bar is full.'],
    ],
    keys: [
      ['Click', 'primary', 'Swing the bat. It catches kids and breaks things. Boarded doors take two hits.'],
      ['Q', 'ability', 'Knock three times. Kids nearby who stay silent give themselves away.'],
      ['R', 'slam', 'Slam the ground once the bar is full. The wave smashes everything around you.'],
    ],
  },
  hider: {
    title: 'Hide!', goal: 'Stay free until dawn.',
    brief: [
      ['W A S D', 'move', 'Move. Hold Shift to run.', 'Move. Push all the way to run.'],
      ['Mouse', 'look', 'Look around.'],
      ['E', 'interact', 'Hide in furniture and bushes.'],
    ],
    keys: [
      ['E', 'interact', 'Hide in furniture and bushes, and open doors.'],
      ['B', 'board', 'Hold it at a door or window to nail it shut. Three times a round.'],
      ['E', 'answer', 'When Sahur knocks three times, answer after the third knock.'],
      ['Space', 'jump', 'When he slams the ground, jump over the wave.'],
      ['C', 'crouch', 'Sneak without a sound. Running is loud.'],
      ['Q', 'ability', 'Taunt him from close by for bonus points.'],
      ['F', 'decoy', 'Drop an alarm clock to lure him away.'],
    ],
  },
};
const TOUCH_KEYS = { primary: 'Bat', ability: 'Knock', slam: 'Slam', interact: 'Big button', answer: 'Tap', jump: 'Jump', crouch: 'Sneak', decoy: 'Alarm', board: 'Planks' };
/** Which thumb does what. touch = 'right' or 'left': the hand the buttons are under. */
export const thumbs = touch => (touch === 'left' ? { move: 'Right thumb', look: 'Left thumb' } : { move: 'Left thumb', look: 'Right thumb' });
/** What to call a control on this device, e.g. "E" or "Big button". touch = false, 'right' or 'left'. */
export const keyName = (key, control, touch, role) => (touch ? (control === 'ability' && role === 'hider' ? 'Taunt' : TOUCH_KEYS[control] ?? thumbs(touch)[control]) : key);

/** Shown once each, the first time they matter. */
export const TIPS = {
  look: 'Drag to look around',
  board: 'Nail it shut. Sahur has to smash it',
  crouch: 'Sneaking makes no sound',
  decoy: 'Leave an alarm here to lure Sahur away',
  taunt: 'He is close. Taunt him for points!',
  swing: 'Catches kids and smashes everything else',
  call: 'Kids nearby must answer, or you see them',
};

/** Under the game code. alone = came with a code and met nobody, link = there is an address to copy. */
export const lobbyHint = ({ solo, bot, alone, link }) => (solo ? (bot ? 'A bot is Sahur. You hide in every round.' : 'You and a bot take turns as Sahur.')
  : alone ? 'Nobody is here yet. Check the code with your friend.' : link ? 'Copy the link and send it to your friends.' : 'Friends open this same page and type the code.');
/** What the rounds setting means at 0. */
export const roundsText = ({ solo, bot }) => (solo ? (bot ? 'Two rounds' : 'One as each role') : bot ? 'One per player' : 'Everyone seeks once');

export const SPOT_NAMES = { bed: 'under the bed', wardrobe: 'in the wardrobe', bathtub: 'in the bathtub', laundry: 'in the laundry basket', bush: 'in the bush', bin: 'in the bin', doghouse: 'in the doghouse' };
export const REASON_TEXT = {
  all_caught: ['Sahur wins the night', 'Every last kid has been found.'],
  time: ['The hiders made it', 'Dawn broke before Sahur found everyone.'],
  seeker_left: ['The hiders made it', 'Sahur went back to the forest.'],
  no_hiders: ['Nobody left to find', 'All the hiders went home.'],
};
