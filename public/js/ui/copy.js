// Player-facing texts that are used in more than one place. The one important word of a line stands between stars: *bonked*.
export const ROLE_TEXT = {
  seeker: {
    title: 'You are *Tung Tung*', goal: 'Bonk {goal} kids. They have guns and *traps*.',
    brief: [
      ['Click', 'primary', 'Bat kids, bullets and traps away.'],
      ['Q', 'ability', 'Knock. Whoever stays silent shows up.'],
      ['R', 'slam', 'Slam the ground when the bar is full.', 'Slam the ground when this button turns pink.'],
    ],
    keys: [
      ['Click', 'primary', 'Swing the bat. It sends kids to bed and breaks walls, floors and things. Boarded doors take two hits.'],
      ['Click', 'primary', 'Swing at bullets to bat them away. Smash traps from the side.'],
      ['Q', 'ability', 'Knock three times. Kids nearby who stay silent show up.'],
      ['R', 'slam', 'Slam the ground once the bar is full. The wave smashes everything around you.', 'Slam the ground once this button is pink. The wave smashes everything around you.'],
    ],
  },
  hider: {
    title: 'Defend the *house*', goal: 'Knock him down. Stay *awake* until morning.',
    brief: [
      ['Hold E', 'search', 'Search the furniture.', 'Hold it at furniture.'],
      ['Click', 'primary', 'Use what you find.', 'Comes when you have found something.'],
      ['-', 'none', 'Do not get *bonked*.'],
    ],
    keys: [
      ['Hold E', 'search', 'Search furniture. There are weapons and traps in the drawers.', 'Hold it at furniture. There are weapons and traps in the drawers.'],
      ['Click', 'primary', 'Use what is in your hand. Traps go on the floor, where he will walk.'],
      ['X', 'swap', 'Change hands. You can carry two things.'],
      ['E', 'interact', 'Hide under beds, in wardrobes, tubs, bins and bushes, and open doors.'],
      ['Hold E', 'board', 'Hold it at a door or window to nail it shut. Three times a round.'],
      ['E', 'answer', 'When Tung Tung knocks three times, answer after the third knock.'],
      ['Space', 'jump', 'When he slams the ground, jump over the wave.'],
      ['C', 'crouch', 'Sneak without a sound. Running is loud.'],
      ['Q', 'ability', 'Taunt him from close by for +15 aura.', 'With nothing in your hand: taunt him from close by for +15 aura.'],
    ],
  },
};
/** The goal of a role; goal = how many kids he has to bonk, kids = how many there are. */
export const goalText = (role, goal, kids) => (role !== 'seeker' ? ROLE_TEXT[role].goal : kids === 1 ? 'Bonk the kid. He has guns and *traps*.' : ROLE_TEXT.seeker.goal.replace('{goal}', goal || 'most'));
const TOUCH_KEYS = {
  seeker: { primary: 'Bat', ability: 'Knock', slam: 'Slam', jump: 'Jump' },
  hider: { primary: 'Yellow button', interact: 'Hand', search: 'Search', board: 'Hold hand', answer: 'Tap', swap: 'Small one', jump: 'Jump', crouch: 'Sneak', ability: 'Taunt' },
};
/** Which thumb does what. touch = 'right' or 'left': the hand the buttons are under. */
export const thumbs = touch => (touch === 'left' ? { move: 'Right thumb', look: 'Left thumb' } : { move: 'Left thumb', look: 'Right thumb' });
/** What to call a control on this device, e.g. "E" or "Yellow button". touch = false, 'right' or 'left'. */
export const keyName = (key, control, touch, role) => (control === 'none' || !touch ? key : TOUCH_KEYS[role]?.[control] ?? thumbs(touch)[control]);

/** Shown once each, the first time they matter. */
export const TIPS = {
  look: 'Drag to look around',
  search: 'Hold E: something is in there',
  trap: 'Put it where he will walk',
  shoot: 'Aim at the log. He can bat bullets away',
  swap: 'Press X to change hands',
  board: 'Hold B to nail it shut',
  crouch: 'Sneaking makes no sound',
  floor: 'Look down and swing: floors break, too',
  taunt: 'He is close. Taunt him for aura!',
  swing: 'Sends kids to bed, smashes the rest',
  call: 'Whoever nearby stays silent shows up',
};
const TOUCH_TIPS = { search: 'Hold this: something is in there', board: 'Hold this to nail it shut', swap: 'Tap here to change hands' };
export const tipText = (id, touch) => (touch && TOUCH_TIPS[id]) || TIPS[id];

/** What the kids find, by ITEM: [name, what the manual says, how the news call it]. */
export const ITEM_TEXT = [null,
  ['Glock', 'Standard bedtime sidearm.', 'a Glock'],
  ['Shotgun', 'Sit down first. You will anyway.', 'a shotgun'],
  ['Bazooka', 'Not a toy. Mom must not know.', 'a bazooka'],
  ['Flashbang', 'He sees nothing. Neither does grandma.', 'a flashbang'],
  ['Claymore', 'Stand behind it. Please.', 'a claymore'],
  ['Bear trap', 'For bears and logs.', 'a bear trap'],
  ['Toy bricks', 'The cruellest weapon known to feet.', 'toy bricks'],
  ['Alarm clock', 'Acoustic deception device.', 'an alarm clock'],
];
/** Neither weapon nor trap, by JUNK_KINDS in render/arms-models.js: sock, sandwich, papers, duck, biscuit, remote, banana, roll. */
export const JUNK_TEXT = [
  'One sock. Tactical value: none.', 'A sandwich. Classified.', 'Dad\'s tax papers. Useless in combat.', 'A rubber duck. It refuses to talk.',
  'Half a biscuit. Morale +1.', 'A remote. The batteries are gone.', 'A banana. It has already surrendered.', 'A paper roll. Supplies are secured.',
];
/** Where one searches. */
export const BOX_NAMES = {
  bed: 'bed', wardrobe: 'wardrobe', bathtub: 'tub', laundry: 'laundry', sofa: 'sofa', armchair: 'armchair', table: 'table', counter: 'counter', stove: 'stove', sink: 'sink', toilet: 'toilet',
  bookshelf: 'shelf', closet: 'closet', dresser: 'dresser', nightstand: 'nightstand', washer: 'washer', tv: 'TV stand', bin: 'bin', doghouse: 'doghouse', cupboard: 'cupboard', fridge: 'fridge', crate: 'crate', car: 'car',
};

/** Under the game code. alone = came with a code and met nobody, link = there is an address to copy. */
export const lobbyHint = ({ solo, bot, alone, link }) => (solo ? (bot ? 'A bot is Tung Tung. You defend the house.' : 'You and a bot take turns as Tung Tung.')
  : alone ? 'Nobody is here yet. Check the code with your friend.' : link ? 'Copy the link and send it to your friends.' : 'Friends open this same page and type the code.');
/** What the rounds setting means at 0. */
export const roundsText = ({ solo, bot }) => (solo ? (bot ? 'Two rounds' : 'One as each role') : bot ? 'One per player' : 'Everyone is Tung Tung once');

export const SPOT_NAMES = { bed: 'under the bed', wardrobe: 'in the wardrobe', closet: 'in the closet', bathtub: 'in the bathtub', laundry: 'in the laundry basket', bush: 'in the bush', bin: 'in the bin', cupboard: 'in the cupboard', doghouse: 'in the doghouse' };
export const REASON_TEXT = {
  timber: ['*TIMBER!*', 'Tung Tung is down for good. The house is secure.'],
  all_caught: ['The house has *fallen*', 'Enough soldiers are in bed.'],
  time: ['Still *awake*', 'The time ran out. The perimeter held.'],
  seeker_left: ['Tung Tung *gave up*', 'He left the game, so the kids win.'],
  no_hiders: ['Nobody left to *bonk*', 'All the kids left the game.'],
};
