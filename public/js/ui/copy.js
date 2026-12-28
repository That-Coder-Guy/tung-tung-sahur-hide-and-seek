// Player-facing texts that are used in more than one place.
export const ROLE_TEXT = {
  seeker: {
    title: 'You are Sahur', goal: 'Find every kid before the night is over.',
    keys: [
      ['Click', 'primary', 'Swing the bat. It catches kids, and anything else you hit breaks.'],
      ['Q', 'ability', 'Knock three times. Kids nearby who stay silent give themselves away.'],
      ['R', 'slam', 'Slam the ground once the ring is full. The wave smashes the whole house around you.'],
    ],
  },
  hider: {
    title: 'You are hiding', goal: 'Stay out of sight until dawn.',
    keys: [
      ['E', 'interact', 'Hide in furniture and bushes, and open doors.'],
      ['E', 'answer', 'When Sahur knocks three times, answer after the third knock.'],
      ['Space', 'jump', 'When he slams the ground, jump over the wave.'],
      ['C', 'crouch', 'Sneak without a sound. Running is loud.'],
      ['Q', 'ability', 'Taunt him from close by for bonus points.'],
      ['F', 'decoy', 'Drop an alarm clock to lure him away.'],
    ],
  },
};
const TOUCH_KEYS = { primary: 'Bat', ability: 'Knock', slam: 'Slam', interact: 'Big button', answer: 'Tap', jump: 'Jump', crouch: 'Crouch', decoy: 'Clock' };
/** What to call a control on this device, e.g. "E" or "Big button". */
export const keyName = (key, control, touch, role) => (touch ? (control === 'ability' && role === 'hider' ? 'Taunt' : TOUCH_KEYS[control]) : key);

export const SPOT_NAMES = { bed: 'under the bed', wardrobe: 'in the wardrobe', bathtub: 'in the bathtub', laundry: 'in the laundry basket', bush: 'in the bush', bin: 'in the bin', doghouse: 'in the doghouse' };
export const REASON_TEXT = {
  all_caught: ['Sahur wins the night', 'Every last kid has been found.'],
  time: ['The hiders made it', 'Dawn broke before Sahur found everyone.'],
  seeker_left: ['The hiders made it', 'Sahur went back to the forest.'],
  no_hiders: ['Nobody left to find', 'All the hiders went home.'],
};
