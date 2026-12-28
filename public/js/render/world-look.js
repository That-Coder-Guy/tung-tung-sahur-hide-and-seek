// The colours of the world in one place: an ordinary suburban house having a fever dream. Glossy, saturated, few colours at a time.
// Every room kind has its own pair of wall colours and three colours for what stands in it, so a room reads as one picture.
import { FLOOR, WALL_H } from '../shared/constants.js';
import { LAYER } from './world-textures.js';

/** Clear colours, also those of lamps and party bulbs. */
export const LOUD = { pink: '#ff3d92', red: '#ff4a3d', orange: '#ff8a1f', yellow: '#ffd21f', lime: '#8fe02a', aqua: '#19d3c2', blue: '#3f78ff', violet: '#9a55ff' };
export const BULBS = ['#ff3d92', '#ffc21f', '#19d3c2', '#4a8cff', '#a45bff'];
export const WHITE = '#fff8f2', INK = '#2a1b3d', CHROME = '#c9d2e6';

/** Night: lilac moonlight on everything, turquoise from the ground, a violet haze. */
export const NIGHT = { fog: '#4b3a86', fogDensity: 0.0085, hemiSky: '#b7a4ff', hemiGround: '#2f6470', hemi: 1.62, moon: '#dcd2ff', moonPower: 2.3, exposure: 1.12 };
/**
 * Sky, linear light: magenta where the giants stand, turquoise at their backs, violet to ink overhead. world-sky.js uses it twice, in a
 * shader and per vertex.
 */
export const SKY = { magenta: [0.84, 0.08, 0.38], turquoise: [0.02, 0.5, 0.56], between: [0.2, 0.09, 0.5], mid: [0.075, 0.026, 0.25], top: [0.012, 0.01, 0.075], halo: [0.95, 0.7, 0.18] };

export const TRIM = WHITE, DOORWAY = '#ffd21f';       // the way out is always yellow
export const HOUSE_PAINT = [
  { wall: '#ff8fbe', base: '#6a4fb0', roof: '#19b8b0', door: '#ffc21f', shutter: '#19d3c2' },
  { wall: '#6fe0d0', base: '#7a45c9', roof: '#ff5a86', door: '#ff8a1f', shutter: '#ff5a9e' },
  { wall: '#ffd75a', base: '#2f9c9c', roof: '#8a55e8', door: '#ff3d92', shutter: '#9a55ff' },
  { wall: '#c3a2ff', base: '#e0467f', roof: '#ff8a3d', door: '#19d3c2', shutter: '#ffc21f' },
  { wall: '#8fc4ff', base: '#e8663a', roof: '#ff4f9a', door: '#ffd21f', shutter: '#ff8a1f' },
];
export const SHED = { wall: '#ff9a4a', post: '#7a45c9', roof: '#7a6cc9', soffit: '#e07a3a', ceiling: '#ffb277' };

/** Wall dressing per room kind, bottom to top: [upTo, layer, colour]. rail = height of a chair rail. */
export const ROOM_PAINT = {
  living: [{ bands: [[WALL_H, LAYER.WAVES, '#ffb44d']] }],
  kitchen: [{ bands: [[1.35, LAYER.WALLTILE, '#4fdccb'], [WALL_H, LAYER.PLASTER, '#ffe066']], rail: 1.35 }],
  bedroom: [
    { bands: [[WALL_H, LAYER.BLOBS, '#8fb4ff']] }, { bands: [[WALL_H, LAYER.BLOBS, '#ff9cc4']] },
    { bands: [[WALL_H, LAYER.BLOBS, '#8ee8b4']] }, { bands: [[WALL_H, LAYER.BLOBS, '#c9a0ff']] },
  ],
  bathroom: [{ bands: [[1.7, LAYER.WALLTILE, '#5cc4ff'], [WALL_H, LAYER.PLASTER, '#eafcff']], rail: 1.7 }],
  hall: [{ bands: [[0.9, LAYER.FLAT, '#8a4fe0'], [WALL_H, LAYER.STRIPES, '#ff9ac8']], rail: 0.9 }],
  study: [{ bands: [[0.9, LAYER.FLAT, '#2aa89c'], [WALL_H, LAYER.WAVES, '#b6ec5a']], rail: 0.9 }],
  shed: [{ bands: [[WALL_H, LAYER.PLANKS, '#ffa45c']], bare: true }],
};
export const FLOOR_PAINT = {
  [FLOOR.WOOD]: [LAYER.FLOORBOARDS, '#f2a987'], [FLOOR.TILE]: [LAYER.TILES, '#fdf2ff'], [FLOOR.CARPET]: [LAYER.CARPET, '#c9785f'],
  [FLOOR.CONCRETE]: [LAYER.CONCRETE, '#a79fc0'], [FLOOR.PATIO]: [LAYER.PATIO, '#fff1ea'], [FLOOR.PATH]: [LAYER.PATIO, '#fff1ea'], [FLOOR.GRASS]: [LAYER.FLOORBOARDS, '#f2a987'],
};
/** In the order of the bedroom walls. */
export const CARPETS = { bedroom: ['#ffb84a', '#6f7dff', '#ff7fb0', '#4fd3bd'], study: ['#a06bff'], living: ['#ff7f9f'] };

/** Furniture per room kind: [main, second, third]. */
export const FURNITURE = {
  living: ['#19c9ba', '#ff3d92', '#4f6dff'], kitchen: ['#ff4f94', '#ff8a1f', '#7a55ff'], bedroom: ['#ff8a1f', '#19c9ba', '#ffd21f'], bathroom: ['#ff5fa2', '#ffd21f', '#19c9ba'],
  hall: ['#19c9ba', '#ffd21f', '#ff8a1f'], study: ['#ff5a3d', '#8a4fff', '#ffd21f'], shed: ['#19c9ba', '#ff3d92', '#ffd21f'], yard: ['#ff3d92', '#19c9ba', '#ffd21f'],
};
/** Lamp colour and strength per room kind. */
export const ROOM_LIGHT = {
  living: [[1, 0.76, 0.52], 5.2], kitchen: [[1, 0.87, 0.6], 5.2], bedroom: [[1, 0.78, 0.74], 4.8], bathroom: [[0.8, 0.95, 1], 4.8], hall: [[1, 0.77, 0.62], 4.8], study: [[1, 0.88, 0.58], 4.6], shed: [[1, 0.66, 0.36], 3.8],
};
/** Colours of rubble per prop: [block colours, blocks, flake colours, flakes, plank share]. */
const W = [LOUD.orange, '#ffb277', '#e07a3a'], P = [WHITE, '#e6def5'], C = [LOUD.pink, LOUD.yellow, LOUD.aqua, WHITE];
export const PROP_RUBBLE = {
  bed: [[LOUD.aqua, LOUD.orange, WHITE], 9, ['#ff5c8a', WHITE], 12, 0.9], wardrobe: [[LOUD.violet, LOUD.orange, LOUD.aqua], 14, C, 12, 0.9], bathtub: [['#ff7fb2', WHITE], 13, ['#7fe6f0'], 6, 0], laundry: [[LOUD.yellow, '#f0b400'], 8, C, 12, 0.6],
  sofa: [[LOUD.pink, LOUD.aqua], 11, [WHITE], 12, 0.2], armchair: [[LOUD.pink, LOUD.aqua], 7, [WHITE], 8, 0.2], table: [[WHITE, LOUD.pink], 9, P, 8, 0.9], counter: [[LOUD.pink, WHITE], 5, P, 3, 0.5],
  stove: [[WHITE, INK, CHROME], 7, [INK], 3, 0.3], fridge: [[LOUD.pink, WHITE, CHROME], 9, C, 8, 0.3], toilet: [P, 8, P, 3, 0], sink: [P, 7, ['#c9ecff'], 5, 0], bookshelf: [[WHITE, '#e6def5'], 9, C, 26, 0.9],
  tv: [[INK, WHITE], 7, [INK, '#7f8cff'], 9, 0.5], plant: [[WHITE, '#5a3b4a'], 6, ['#2fae62', '#5fd06a'], 10, 0], bush: [['#5a4232'], 4, ['#2fae62', '#5fd06a', '#8fe02a'], 34, 1], bin: [['#19b8d8', LOUD.pink, INK], 8, [LOUD.yellow, WHITE, LOUD.lime], 10, 0.3],
  doghouse: [[LOUD.yellow, LOUD.red], 13, ['#ff5c8a'], 3, 0.9], tree: [['#9a5f7a', '#7d4a68'], 14, ['#2fae62', '#5fd06a', '#8fe02a'], 60, 0.8], car: [[LOUD.pink, INK, CHROME, WHITE], 18, ['#8fb6ff', '#e8a457'], 16, 0.3],
  bench: [[LOUD.pink, INK], 8, [], 0, 1], rock: [['#9a92c4', '#b3a6cc', '#837cae'], 14, ['#5fd06a'], 3, 0], lamp: [[WHITE, LOUD.pink], 5, ['#fff0c9'], 7, 0.8], crate: [['#e8a457', '#c98445'], 10, [WHITE], 5, 1],
};
