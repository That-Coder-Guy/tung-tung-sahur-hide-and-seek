// Player-facing texts that are used in more than one place. The one important word of a line stands between stars: *bonked*.
// brief = the three lines of the role screens, keys = everything: [key, what it does]; touch = the same where one taps things: [gesture or button, what it does].
export const ROLE_TEXT = {
  seeker: {
    title: 'You are *Tung Tung*', goal: 'Bonk {goal} kids. They have guns and *traps*.',
    brief: [
      ['Click', 'Doors fly open. Bat bullets and traps away.'],
      ['Q', 'Knock. Whoever stays silent shows up.'],
      ['R', 'Slam the ground when the bar is full.'],
    ],
    keys: [
      ['Click', 'Swing the bat. It sends kids to bed and breaks things. Shut doors fly open when you run into them, boarded ones take two hits. Walls and floors take many more.'],
      ['Click', 'Swing at bullets to bat them away. Smash traps from the side. Keep the button down to go on.'],
      ['Q', 'Knock three times. Kids nearby who stay silent show up.'],
      ['R', 'Slam the ground once the bar is full. The wave smashes everything around you.'],
    ],
    touch: {
      brief: [
        ['Tap', 'kids and things to smack them.'],
        ['Knock', 'Whoever stays silent shows up.'],
        ['Slam', 'Tap it when it is pink.'],
      ],
      keys: [
        ['Tap', 'what you want to smack. A kid close by is hit wherever you tap.'],
        ['Tap', 'a wall or the floor once, and he goes on until there is a hole. Doors are much quicker: just run into them.'],
        ['Tap', 'a kid with a gun to bat bullets away, and traps to smash them.'],
        ['Knock', 'Three times. Kids nearby who stay silent show up.'],
        ['Slam', 'Tap it once it is pink. The wave smashes everything around you.'],
      ],
    },
  },
  hider: {
    title: 'Defend the *house*', goal: 'Knock him down. Stay *awake* until morning.',
    brief: [
      ['E', 'Search the furniture.'],
      ['Click', 'Use what you find.'],
      [null, 'Do not get *bonked*.'],
    ],
    keys: [
      ['E', 'Search furniture, open doors. There are weapons and traps in the drawers.'],
      ['E E', 'Twice at beds, wardrobes, tubs, bins and bushes: hide in there.'],
      ['Click', 'Use what is in your hand. Traps go on the floor, where he will walk.'],
      ['X', 'Change hands. You can carry two things.'],
      ['B', 'Nail a door or window shut. Three times a round.'],
      ['E', 'When Tung Tung knocks three times, answer after the third knock.'],
      ['Space', 'When he slams the ground, jump over the wave.'],
      ['C', 'Sneak without a sound. Running is loud.'],
      ['Q', 'Taunt him from close by for +15 aura.'],
    ],
    touch: {
      brief: [
        ['Tap', 'things close by to use them.'],
        ['Tap', 'Tung Tung to shoot him.'],
        ['Stick', 'A bit to sneak, all the way to run.'],
      ],
      keys: [
        ['Tap', 'things close by: search furniture, open doors, pull boards off. A sign says what a tap does.'],
        ['Again', 'Tap furniture again to hide in it. "Get out" or a push of the stick brings you out.'],
        ['Tap', 'Tung Tung to shoot him, and keep the finger on him to go on. With empty hands that taunts him.'],
        ['Tap', 'where a trap should go while you have one in your hand.'],
        ['Tap', 'the small plank sign to nail a door or window shut. Three times a round.'],
        ['Tap', 'anywhere when a big prompt says "Answer now!" or "Jump!".'],
        ['Item', 'You can carry two things. Tap the picture for the other one.'],
      ],
    },
  },
};
/** The goal of a role; goal = how many kids he has to bonk, kids = how many there are. */
export const goalText = (role, goal, kids) => (role !== 'seeker' ? ROLE_TEXT[role].goal : kids === 1 ? 'Bonk the kid. He has guns and *traps*.' : ROLE_TEXT.seeker.goal.replace('{goal}', goal || 'most'));
/** Which thumb walks. lefty = the buttons are on the left. */
export const walkingThumb = lefty => (lefty ? 'Right thumb' : 'Left thumb');
/** Shown once each, the first time they matter. */
export const TIPS = {
  look: 'Drag to look around',
  search: 'Press E: something is in there',
  trap: 'Put it where he will walk',
  shoot: 'Aim at the log. He can bat bullets away',
  swap: 'Press X to change hands',
  board: 'Press B to nail it shut',
  crouch: 'Sneaking makes no sound',
  floor: 'Floors take 12 blows. Stairs are quicker',
  taunt: 'He is close. Taunt him for aura!',
  swing: 'Sends kids to bed, smashes the rest',
  call: 'Whoever nearby stays silent shows up',
};
const TOUCH_TIPS = { search: 'Tap it: something is in there', trap: 'Tap where he will walk', shoot: 'Tap the log. He can bat bullets away', board: 'Tap the plank to nail it shut', swing: 'Tap a kid to send them to bed' };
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

/** While the house gives way: [title, detail] of a banner. */
export const SHAKY = {
  tired: ['That ceiling is *tired*', 'Do not stay under it.'],
  under: ['Get *out!*', 'The ceiling is coming down.'],
  on: ['Get *off!*', 'The floor is giving way.'],
  weak: ['One more blow *up there*', 'and it comes down. On you, too.'],
  run: ['Just *run*', 'Doors fly open.'],
  wall: blows => ['The door is *quicker*', `${blows} blows for this wall.`],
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
  ended: ['Still *awake*', 'You ended the round early. The others made it.'],
  seeker_left: ['Tung Tung *gave up*', 'He left the game, so the kids win.'],
  no_hiders: ['Nobody left to *bonk*', 'All the kids left the game.'],
};
