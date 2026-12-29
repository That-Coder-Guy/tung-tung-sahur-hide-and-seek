// Player-facing texts that are used in more than one place. The one important word of a line stands between stars: *bonked*.
export const ROLE_TEXT = {
  seeker: {
    title: 'You are *Tung Tung*', goal: 'Find every kid before the time is up.',
    brief: [
      ['Click', 'primary', 'Swing. Whatever you hit breaks.'],
      ['Q', 'ability', 'Knock. Whoever stays silent shows up.'],
      ['R', 'slam', 'Slam the ground when the bar is full.', 'Slam the ground when this button turns pink.'],
    ],
    keys: [
      ['Click', 'primary', 'Swing the bat. It sends kids to bed and breaks walls, floors and things. Boarded doors take two hits.'],
      ['Q', 'ability', 'Knock three times. Kids nearby who stay silent show up.'],
      ['R', 'slam', 'Slam the ground once the bar is full. The wave smashes everything around you.', 'Slam the ground once this button is pink. The wave smashes everything around you.'],
    ],
  },
  hider: {
    title: 'Hide!', goal: 'Do not get *bonked* before the time is up.',
    brief: [
      ['W A S D', 'move', 'Move. Hold Shift to run.', 'Move. Push all the way to run.'],
      ['Mouse', 'look', 'Look around.'],
      ['E', 'interact', 'Hide under beds, in wardrobes or in bushes.'],
    ],
    keys: [
      ['E', 'interact', 'Hide under beds, in wardrobes, tubs, bins and bushes, and open doors.'],
      ['B', 'board', 'Hold it at a door or window to nail it shut. Three times a round.'],
      ['E', 'answer', 'When Tung Tung knocks three times, answer after the third knock.'],
      ['Space', 'jump', 'When he slams the ground, jump over the wave.'],
      ['C', 'crouch', 'Sneak without a sound. Running is loud.'],
      ['Q', 'ability', 'Taunt him from close by for +15 aura.'],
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
  board: 'Nail it shut. He has to smash it',
  crouch: 'Sneaking makes no sound',
  floor: 'Look down and swing: floors break, too',
  decoy: 'Leave an alarm here to lure him away',
  taunt: 'He is close. Taunt him for aura!',
  swing: 'Sends kids to bed, smashes the rest',
  call: 'Whoever nearby stays silent shows up',
};

/** Under the game code. alone = came with a code and met nobody, link = there is an address to copy. */
export const lobbyHint = ({ solo, bot, alone, link }) => (solo ? (bot ? 'A bot is Tung Tung. You hide in every round.' : 'You and a bot take turns as Tung Tung.')
  : alone ? 'Nobody is here yet. Check the code with your friend.' : link ? 'Copy the link and send it to your friends.' : 'Friends open this same page and type the code.');
/** What the rounds setting means at 0. */
export const roundsText = ({ solo, bot }) => (solo ? (bot ? 'Two rounds' : 'One as each role') : bot ? 'One per player' : 'Everyone is Tung Tung once');

export const SPOT_NAMES = { bed: 'under the bed', wardrobe: 'in the wardrobe', closet: 'in the closet', bathtub: 'in the bathtub', laundry: 'in the laundry basket', bush: 'in the bush', bin: 'in the bin', cupboard: 'in the cupboard', doghouse: 'in the doghouse' };
export const REASON_TEXT = {
  all_caught: ['Everybody got *bonked*', 'Tung Tung sent every last kid to bed.'],
  time: ['Still *awake*', 'The time ran out before Tung Tung found everyone.'],
  seeker_left: ['Tung Tung *gave up*', 'He left the game, so the kids win.'],
  no_hiders: ['Nobody left to *bonk*', 'All the kids left the game.'],
};
