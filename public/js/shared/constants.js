// Shared tuning + catalogues. Everything here is used by server, host and client alike.
export const CELL = 0.5;              // metres per MarkovJunior cell
export const GRID = 80;               // cells per side -> 40 m x 40 m
export const WORLD = GRID * CELL;
export const STOREY_H = 3, SLAB_H = 0.3, STAIR_RISE = 0.3, TREAD_T = 0.35, RAIL_H = 0.9, RAIL_T = 0.1;
export const WALL_H = 2.7, DOOR_H = 2.19375, SILL_H = 0.84375, WINDOW_TOP = 2.19375, FENCE_H = 2.0;

export const MAX_PLAYERS = 10, MIN_PLAYERS = 2;
export const PLAY_URL = 'https://tung-tung-sahur-hide-and-seek.onrender.com';      // the public game server: whoever opens the page elsewhere is sent there to play together
export const TICK_MS = 50;            // simulation step on the host
export const SNAP_MS = 66;            // snapshot cadence
export const SEND_MS = 66;            // client state cadence
export const INTERP_MS = 140;         // remote players are drawn this far in the past

export const PLAYER_COLORS = ['#ff6b4a', '#ffc53d', '#5ed3a0', '#4db8ff', '#c08bff', '#ff8fc7', '#f4f1de', '#9be564', '#ff9f5a', '#7ee0e0'];

// movement (metres, seconds). Hiders are small and nimble, Sahur is tall, fast and stiff.
export const ROLE = {
  hider:  { radius: 0.27, height: 1.2, crouchHeight: 0.75, eye: 1.05, crouchEye: 0.62, walk: 3.1, sprint: 5.0, crouch: 1.6, jump: 4.6, canCrouch: true },
  seeker: { radius: 0.32, height: 2.0, crouchHeight: 2.0, eye: 1.75, crouchEye: 1.75, walk: 3.7, sprint: 5.4, crouch: 3.7, jump: 4.6, canCrouch: false },
};
export const GRAVITY = 11.5, STEP_UP = 0.3, ACCEL = 40, AIR_ACCEL = 12;
export const STAMINA = { drain: 1 / 5, regen: 1 / 7, regenDelay: 0.8, minToSprint: 0.15 };   // per second, full bar = 1
export const WATER_SLOW = 0.55, SWING_SLOW = 0.6, FINAL_SPEEDUP = 1.12;

export const SWING = { windupMs: 220, activeMs: 120, cooldownMs: 950, whiffExtraMs: 350, range: 1.75, arcDeg: 105, vertical: 2.7, maxRewindMs: 350 };
export const SPOT = { reach: 1.7, stuffyMs: 40000, coughEveryMs: 9000, rustleMinMs: 8000, rustleMaxMs: 14000, reenterMs: 1500 };
export const DOOR = { reach: 1.8, toggleCooldownMs: 350 };
export const CALL = { cooldownMs: 22000, fewMs: 14000, beatMs: 520, beats: 3, radius: 16, answerFromMs: 0, answerWindowMs: 1300, revealMs: 4500, sight: 1 };       // sight = radians to either side: whom he looks at is not asked
export const TAUNT = { cooldownMs: 9000, points: 15, radius: 14 };
export const NOISE = { sprintEveryMs: 420, sprintRadius: 11, landRadius: 9, crashRadius: 15, doorRadius: 12 };
export const FINAL = { lastMs: 30000, pingEveryMs: 10000 };     // "Sahur is near": seeker speeds up, hiders get pinged

export const SCORE = { survivePerSec: 1, surviveBonus: 50, timberBonus: 100, catch: 60, allCaught: 100, wood: 1, trap: 20, fall: 50, fallShare: 25, smashTrap: 10, returnRocket: 15 };

export const PHASE = { LOBBY: 'lobby', HIDING: 'hiding', SEEKING: 'seeking', RESULTS: 'results' };
export const RESULTS_MS = 12000;
export const DEFAULT_SETTINGS = { hideSec: 25, seekSec: 225, rounds: 0, bots: 3, seekerMode: 'rotate' };
export const SETTING_LIMITS = { hideSec: [10, 60], seekSec: [60, 420], rounds: [0, 10], bots: [0, 9] };  // rounds 0 = everyone seeks once
export const SEEKER_MODES = ['rotate', 'bot'];

// ---- prop catalogue --------------------------------------------------------------------
// w (local x) and d (local z) are footprint metres at rot 0, always multiples of CELL; h is collision height.
// rot is a quarter-turn count: object.rotation.y = rot * PI/2. At rot 0 the FRONT of the prop faces -Z
// (its back is on the +Z side, i.e. against a wall lying at larger z). spot = players can hide in it.
// solid:false = purely visual. trunk = collision footprint is this centred square instead of w x d.
export const PROPS = {
  // indoors
  bed:       { w: 1.5, d: 2.0, h: 0.6,  spot: true },
  wardrobe:  { w: 1.5, d: 1.0, h: 2.1,  spot: true },
  bathtub:   { w: 2.0, d: 1.0, h: 0.65, spot: true },
  cupboard:  { w: 1.5, d: 1.0, h: 2.1,  spot: true, solid: false },   // under the stairs, inside the flight's own box
  laundry:   { w: 1.0, d: 1.0, h: 1.0,  spot: true },
  sofa:      { w: 2.0, d: 1.0, h: 0.8 },
  armchair:  { w: 1.0, d: 1.0, h: 0.8 },
  table:     { w: 2.0, d: 1.0, h: 0.75 },
  counter:   { w: 0.5, d: 0.5, h: 0.9 },
  stove:     { w: 1.0, d: 0.5, h: 0.9 },
  fridge:    { w: 1.0, d: 1.0, h: 1.9 },
  toilet:    { w: 0.5, d: 0.5, h: 0.5 },
  sink:      { w: 0.5, d: 0.5, h: 0.85 },
  bookshelf: { w: 1.5, d: 0.5, h: 2.0 },
  tv:        { w: 1.5, d: 0.5, h: 0.6 },
  plant:     { w: 0.5, d: 0.5, h: 0.9 },
  rug:       { w: 2.0, d: 1.5, h: 0,    solid: false },
  closet:    { w: 2.0, d: 1.0, h: 2.4,  spot: true },
  nightstand:{ w: 0.5, d: 0.5, h: 0.55 },
  dresser:   { w: 1.5, d: 0.5, h: 0.95 },
  chair:     { w: 0.5, d: 0.5, h: 0.85 },
  coffeetable: { w: 1.0, d: 0.5, h: 0.45 },
  washer:    { w: 1.5, d: 1.0, h: 0.95 },
  // yard
  bush:      { w: 1.5, d: 1.5, h: 1.3,  spot: true },
  bin:       { w: 1.0, d: 1.0, h: 1.2,  spot: true },
  doghouse:  { w: 1.5, d: 1.5, h: 1.25, spot: true },
  tree:      { w: 1.5, d: 1.5, h: 4.0,  trunk: 0.5 },
  car:       { w: 2.0, d: 4.0, h: 1.4 },
  bench:     { w: 1.5, d: 0.5, h: 0.5 },
  rock:      { w: 1.0, d: 1.0, h: 0.7 },
  lamp:      { w: 0.5, d: 0.5, h: 3.0,  trunk: 0.25 },
  crate:     { w: 1.0, d: 1.0, h: 0.9 },
  flowers:   { w: 0.5, d: 0.5, h: 0,    solid: false },
};
// floor kinds stored per cell in Level.floor
export const FLOOR = { GRASS: 0, PATH: 1, PATIO: 2, WATER: 3, WOOD: 4, TILE: 5, CARPET: 6, CONCRETE: 7, DECK: 8, GRAVEL: 9 };
// structure kinds stored per cell in Level.struct
export const STRUCT = { OPEN: 0, WALL: 1, WINDOW: 2, DOOR: 3, FENCE: 4, HEDGE: 5, STAIR: 6, VOID: 7 };
export const HEDGE_H = 1.7;

// forward(yaw) = (-sin yaw, -cos yaw) on (x, z); right(yaw) = (cos yaw, -sin yaw). Models face -Z at yaw 0.
export const fwd = yaw => [-Math.sin(yaw), -Math.cos(yaw)];
export const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** Small deterministic PRNG (mulberry32) for anything that must agree between peers. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- destruction + ultimate --------------------------------------------------------------
// What a blow does to walls and floors is in fracture.js; doors, windows, furniture, hedges and rails break at the first one. The map's outer
// fence never breaks. DAMAGE: what the client shows of a whole piece.
export const DAMAGE = { INTACT: 0, CRACKED: 1, BROKEN: 2 };
// Blows until there is a way through: inner and outer walls, the shed, floors, roofs. A door costs none, boards BOARD.hp: whoever is in a hurry takes the door.
export const BLOWS = { stud: 12, brick: 17, plank: 8, joist: 12, roof: 12 };
// Sahur's ground slam: charges by itself while seeking, a little faster with every catch.
export const SLAM = {
  chargeMs: 75000, catchCharge: 0.1,          // full bar = 1
  windupMs: 900,                              // leaps and raises the bat, cannot steer
  radius: 9, near: 4.5, speed: 12,                                 // the shock wave runs outwards at `speed` m/s and breaks all it reaches
  stunMs: 1500, dodgeHeight: 0.25,            // hiders it touches are knocked down, unless they are in the air
  knockOut: 5, knockUp: 3.6, recoverMs: 700,  // Sahur is stuck for a moment after the impact
};

// ---- boarding up -------------------------------------------------------------------------
// Hiders nail planks across doors and windows. Nobody gets through until Sahur has smacked them down.
export const BOARD = {
  hp: 2,                        // bat hits; the last one takes the door or window behind the planks with it
  perRound: 3,                  // barricades each hider can put up in a round
  buildMs: 1800, pryMs: 900,    // hold still this long to nail up / to pull down again
  reach: 1.8, noiseRadius: 10, knockEveryMs: 450,
};

// ---- storeys -----------------------------------------------------------------------------
/** Storey of a body whose feet are at y. The top tread of a flight already counts as the floor it leads to. */
export const MAX_STOREYS = 3;
export const storeyAt = y => clamp(Math.floor((y + 0.35) / STOREY_H), 0, MAX_STOREYS - 1);
/** How far away something sounds: every floor in between muffles like `MUFFLE` metres of air. */
export const MUFFLE = 5;
export const ears = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) + MUFFLE * Math.abs(storeyAt(a.y) - storeyAt(b.y));
