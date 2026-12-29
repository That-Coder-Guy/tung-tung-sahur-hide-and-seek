// The colours of the world in one place: an ordinary American suburban home at night. Painted drywall, white trim, oak and carpet, warm lamps.
// Every room kind has a few sets of walls and floors to choose from, so houses differ but any room is one calm picture. The strange things
// live beyond the fence (SKY and LOUD, used by the sky, the skyline and the characters).
import { FLOOR, WALL_H } from '../shared/constants.js';
import { LAYER } from './world-textures.js';

/** Clear colours for what is not of this world. Nothing in the house or the garden uses them. */
export const LOUD = { pink: '#ff3d92', red: '#ff4a3d', orange: '#ff8a1f', yellow: '#ffd21f', lime: '#8fe02a', aqua: '#19d3c2', blue: '#3f78ff', violet: '#9a55ff' };
/** Outdoor bulbs: all warm white, each a little different. */
export const BULBS = ['#ffd9a0', '#ffe3b8', '#ffd08c', '#ffe9cc', '#ffdca8'];
export const WHITE = '#f6f3ec', INK = '#2c2d33', CHROME = '#d9dde0';

/** Night: pale blue moonlight, a little green from the lawn; the haze has the violet of the sky at the horizon. indoors = share of the sky light in closed rooms. */
export const NIGHT = { fog: '#4b3a86', fogDensity: 0.0085, hemiSky: '#c3cae0', hemiGround: '#4c574e', hemi: 1.9, indoors: 0.19, moon: '#d5e0ff', moonPower: 2.2, exposure: 1.12 };
/**
 * Sky, linear light: magenta where the giants stand, turquoise at their backs, violet to ink overhead. world-sky.js uses it twice, in a
 * shader and per vertex.
 */
export const SKY = { magenta: [0.84, 0.08, 0.38], turquoise: [0.02, 0.5, 0.56], between: [0.2, 0.09, 0.5], mid: [0.075, 0.026, 0.25], top: [0.012, 0.01, 0.075], halo: [0.95, 0.7, 0.18] };

export const TRIM = '#f7f4ed', DOORWAY = '#fbf8f1';  // casings, skirting, cornices; those of doors are the brightest white in a room, so the ways out show
export const CEILING = [1.3, 1.27, 1.19], INNER_DOOR = '#f4f1e9', DOOR_GLASS = [0.95, 0.72, 0.4], PATIO_GLASS = '#8d9cc0', KNOB = '#c89d4f';
/** Siding, brick or concrete base, shingles, front door, shutters; `fence` = white pickets or cedar. */
export const HOUSE_PAINT = [
  { wall: '#eeeae0', base: '#a87866', roof: '#85878d', door: '#a3271f', shutter: '#36424e', fence: '#efece4' },     // white, red door
  { wall: '#b9c6cf', base: '#8d8b87', roof: '#747b86', door: '#7c1f24', shutter: '#3c4b5e', fence: '#efece4' },     // light blue-grey, oxblood door
  { wall: '#d9c9a8', base: '#a5705c', roof: '#8f7863', door: '#1f4a3a', shutter: '#5c4435', fence: '#b59b78' },     // beige, green door
  { wall: '#a9b598', base: '#8f8c84', roof: '#7f766b', door: '#8c3a20', shutter: '#45523f', fence: '#b59b78' },     // sage, rust door
  { wall: '#8295a8', base: '#a4786a', roof: '#7c8087', door: '#c99a2e', shutter: '#f0ece3', fence: '#efece4' },     // slate blue, mustard door
  { wall: '#e7d6a4', base: '#8d8b87', roof: '#7e7b78', door: '#2c4258', shutter: '#33373d', fence: '#efece4' },     // butter yellow, navy door
  { wall: '#a4584a', base: '#8f8c84', roof: '#77736f', door: '#ece3cd', shutter: '#38424a', fence: '#efece4' },     // barn red, cream door
  { wall: '#bcb4a6', base: '#a5705c', roof: '#6f747a', door: '#2f5a5c', shutter: '#4a4f4a', fence: '#b59b78' },     // greige, teal door
];
export const SHED = { wall: '#bfa47e', door: '#b89a72', post: '#efeae0', roof: '#85796c', soffit: '#c3a883', ceiling: '#c4aa86' };

/** Inside a broken wall: drywall skins, studs, insulation; what the outer wall adds; the slab under everything; `joist` and `ply` = the floor between two storeys. */
export const WALL_CORE = { drywall: '#ece8df', paper: '#c9b596', stud: '#dcb17a', batt: '#f2c3bb', sheathing: '#c49a62', brick: '#a87866', slab: '#a29e97', joist: '#c49a68', ply: '#cda775' };
/** Raw timber of the attic, rafters, floors between storeys; EAVES = the white board under the shingles, warm because only the blue sky lights it. */
export const TIMBER = '#d9b487', ATTIC = '#c9a67c', SOFFIT = '#f2efe7', EAVES = '#fff1d8';
/** Stairs: oak treads, white risers and balusters, an oak handrail. */
export const STAIR = { tread: '#b98350', side: '#f2efe7', rail: '#8a5a38', riser: '#f2efe7', closet: '#5b4c40' };

const drywall = (color, top = LAYER.PLASTER) => ({ bands: [[WALL_H, top, color]] });
const panelled = (low, color, top) => ({ bands: [[0.9, LAYER.WAINSCOT, low], [WALL_H, top, color]], rail: 0.9 });
/** The white ledge on the tiles runs under the mirror (from 1.145 m), not across it. */
const tiled = (h, tile, color) => ({ bands: [[h, LAYER.WALLTILE, tile], [WALL_H, LAYER.PLASTER, color]], rail: h });
/**
 * Wall dressing per room kind, bottom to top: [upTo, layer, colour]. rail = height of a chair rail. A house takes one set per room, rooms of
 * the same kind differ.
 */
export const ROOM_PAINT = {
  living: [drywall('#d3c7b1'), drywall('#a9b9a6'), drywall('#a7bccb'), drywall('#e0d2b4')],
  kitchen: [drywall('#e9d9a8'), drywall('#bfccc0'), drywall('#ecdfc2'), drywall('#b3c9d4')],
  bedroom: [drywall('#9fb7c6'), drywall('#d9c3b4', LAYER.SPRIGS), drywall('#afc3a8'), drywall('#d8cdb8', LAYER.STRIPES)],
  kids: [drywall('#9fb7d2', LAYER.STARS), drywall('#e6bfc4'), drywall('#b3d2ae'), drywall('#efdc9f', LAYER.STARS), drywall('#c4b7dc')],
  bathroom: [tiled(1.07, '#f5f3ee', '#b4cdd3'), tiled(1.07, '#f5f3ee', '#c3d0b8'), tiled(1.07, '#eef2f1', '#e2d3b0'), tiled(1.07, '#f5f3ee', '#c9d3e0')],
  hall: [panelled('#f3f0e8', '#d8c9a9', LAYER.PLASTER), panelled('#f3f0e8', '#b7c2b0', LAYER.STRIPES), panelled('#f3f0e8', '#b2c6d6', LAYER.PLASTER), panelled('#f3f0e8', '#e0cba0', LAYER.STRIPES)],
  dining: [panelled('#f3f0e8', '#a9b7a0', LAYER.PLASTER), panelled('#f3f0e8', '#8fa6b8', LAYER.PLASTER), panelled('#f3f0e8', '#c9a58a', LAYER.PLASTER), panelled('#f3f0e8', '#d8c48e', LAYER.STRIPES)],
  laundry: [drywall('#a9c4d2'), drywall('#e0cf9f'), drywall('#b3c9b6'), drywall('#bcc3da')],
  study: [panelled('#846650', '#8fa08a', LAYER.PLASTER), panelled('#735644', '#c9b48e', LAYER.PLASTER), panelled('#f3f0e8', '#7f95a8', LAYER.PLASTER), panelled('#846650', '#c4b08f', LAYER.STRIPES)],
  shed: [{ bands: [[WALL_H, LAYER.PLANKS, '#c2a47c']], bare: true }],
};
export const FLOOR_PAINT = {
  [FLOOR.WOOD]: [LAYER.FLOORBOARDS, '#c39a69'], [FLOOR.TILE]: [LAYER.TILES, '#e9e2d4'], [FLOOR.CARPET]: [LAYER.CARPET, '#d6c7ab'],
  [FLOOR.CONCRETE]: [LAYER.CONCRETE, '#a7a39b'], [FLOOR.PATIO]: [LAYER.PATIO, '#d2cabd'], [FLOOR.PATH]: [LAYER.PATIO, '#d2cabd'], [FLOOR.GRASS]: [LAYER.FLOORBOARDS, '#c39a69'],
  [FLOOR.DECK]: [LAYER.PLANKS, '#b98d5e'], [FLOOR.GRAVEL]: [LAYER.CONCRETE, '#a5a29b'],
};
/** Floors to choose from per kind of floor and room, in the order of the walls: [layer, colour]. */
const some = (layer, ...colors) => colors.map(c => [layer, c]), oakBoards = some(LAYER.FLOORBOARDS, '#cba577', '#b98e61', '#a07a54', '#d3b084');
export const FLOOR_CHOICE = {
  [FLOOR.WOOD]: { living: oakBoards, kitchen: oakBoards, bedroom: oakBoards, hall: oakBoards, study: oakBoards, bathroom: oakBoards, dining: oakBoards },
  [FLOOR.CARPET]: { bedroom: some(LAYER.CARPET, '#cbbfa6', '#d8cbb4', '#c2b59d', '#b9b6ae'), study: some(LAYER.CARPET, '#8d7f6a', '#a3957c', '#7f8a92', '#94806a'), living: some(LAYER.CARPET, '#d3c5aa', '#bfb39c') },
  [FLOOR.TILE]: { kitchen: some(LAYER.TILES, '#e6dcc9', '#d9cdb8', '#c9a98a', '#d5d8d6'), bathroom: some(LAYER.MOSAIC, '#f3f1ec', '#e3e9ea', '#f3f1ec', '#dfe3e6'), laundry: some(LAYER.TILES, '#e4e6e4', '#c9d0d2', '#e9e4d8', '#d2d6cd') },
};

// ---- what things in and around the house are made of. Matt paint, satin wood, a little shine on metal and ceramic. ----
/** Woods, light to dark; `painted` = white lacquer. Use them with LAYER.GRAIN. */
export const WOOD = { painted: '#f0ece3', pine: '#dcb27c', maple: '#d2a26a', oak: '#c08c53', honey: '#b87c42', cherry: '#8f4f35', walnut: '#74503a', espresso: '#4a362c' };
export const METAL = { chrome: CHROME, steel: '#b4b9be', nickel: '#bdb8ad', brass: '#c89d4f', iron: '#33343a', bin: '#8b9298' };
export const CERAMIC = '#f8f6f0', PAPER = '#f3efe4', WICKER = '#bf9260', RUBBER = '#2f3036', SCREEN = '#17191f', SOIL = '#4b372b', TERRACOTTA = '#b8694a';
export const STONE = { granite: '#6a6966', marble: '#e2ddd3', slate: '#565c63', butcher: '#b98a55' };
/** Plain fabrics for sofas, quilts, towels and curtains. */
export const CLOTH = {
  oatmeal: '#cfc3ae', greige: '#a89d8d', charcoal: '#55585e', navy: '#3b4d6b', denim: '#5f7c9c', sky: '#a9c1d4', sage: '#8fa287', forest: '#4a664f', rust: '#ab5d3e', brick: '#93453a',
  mustard: '#c89a44', rose: '#c99a94', plum: '#6d4c5c', leather: '#7b4e35', white: '#f4f1ea',
};
const { oatmeal, greige, charcoal, navy, denim, sky, sage, forest, rust, brick, mustard, rose, leather, white } = CLOTH;
/**
 * Choices per room kind: wood = furniture, cloth = upholstery, quilts and towels, accent = cushions, books and small things, metal = legs, handles
 * and taps, paint = cabinets and other painted things, top = worktops.
 */
export const FURNISH = {
  living: { wood: [WOOD.oak, WOOD.walnut, WOOD.cherry], cloth: [greige, navy, sage, charcoal, oatmeal, leather], accent: [mustard, rust, sky, white, forest], metal: METAL.brass, paint: [WOOD.painted], top: [WOOD.oak] },
  kitchen: { wood: [WOOD.oak, WOOD.maple, WOOD.honey], cloth: [oatmeal, denim, sage], accent: [brick, mustard, sky], metal: METAL.nickel, paint: ['#f2eee5', '#f2eee5', '#c08c53', '#8fa09a', '#5d7285'], top: [STONE.granite, STONE.marble, STONE.butcher] },
  bedroom: { wood: [WOOD.honey, WOOD.walnut, WOOD.pine, WOOD.painted, WOOD.cherry], cloth: [denim, sage, rose, '#5a6f92', oatmeal, '#a8655a'], accent: [white, mustard, sky], metal: METAL.brass, paint: [WOOD.painted], top: [WOOD.oak] },
  bathroom: { wood: [WOOD.oak, WOOD.painted], cloth: [white, sky, sage], accent: [denim, sage, oatmeal], metal: METAL.chrome, paint: ['#f2eee5', '#8fa3ad'], top: [STONE.marble] },
  hall: { wood: [WOOD.walnut, WOOD.oak, WOOD.cherry], cloth: [navy, brick, forest], accent: [mustard, white, rust], metal: METAL.brass, paint: [WOOD.painted], top: [WOOD.walnut] },
  study: { wood: [WOOD.walnut, WOOD.cherry, WOOD.oak], cloth: [leather, forest, charcoal], accent: [brick, navy, mustard], metal: METAL.brass, paint: [WOOD.painted], top: [WOOD.walnut] },
  dining: { wood: [WOOD.walnut, WOOD.cherry, WOOD.oak, WOOD.honey], cloth: [oatmeal, sage, navy, denim, greige], accent: [brick, sky, mustard, white], metal: METAL.brass, paint: [WOOD.painted], top: [WOOD.oak] },
  laundry: { wood: [WOOD.painted, WOOD.oak], cloth: [denim, sky, sage], accent: [white, rose, mustard], metal: METAL.chrome, paint: ['#f2eee5'], top: [STONE.marble] },
  shed: { wood: [WOOD.pine, WOOD.oak], cloth: [charcoal, forest], accent: [brick, METAL.steel, forest], metal: METAL.steel, paint: ['#8b9298'], top: [WOOD.pine] },
  yard: { wood: [WOOD.oak, WOOD.honey, WOOD.painted], cloth: [forest, navy], accent: [brick, white, forest], metal: METAL.iron, paint: ['#f0ece3', '#4a664f'], top: [WOOD.oak] },
};
/** Children's rooms: bright quilt, rug and toys, the first colour also on the headboard. */
export const KID_CLOTH = [['#3f75ad', '#d9503f', '#e9bd42'], ['#d9839c', '#9382bd', '#f0d27c'], ['#4f9e68', '#e58a3a', '#86b9dc'], ['#e2ac35', '#39959a', '#d9634f']], KID_WOOD = ['#f0ece3', '#dcb27c', '#d2a26a'];
/** Three calm colours of cloth and paint per room kind, for things that only want [main, second, third]. */
export const FURNITURE = {
  living: [navy, sage, greige], kitchen: ['#f2eee5', brick, denim], bedroom: [denim, sage, rose], bathroom: [white, sky, sage],
  hall: [navy, mustard, brick], study: [leather, forest, navy], dining: [oatmeal, sage, navy], laundry: [denim, sky, sage], shed: [forest, brick, charcoal], yard: [forest, brick, white],
};
/** Lamp colour and strength per room kind. */
export const ROOM_LIGHT = {
  living: [[1, 0.8, 0.58], 5.2], kitchen: [[1, 0.88, 0.7], 5.4], bedroom: [[1, 0.8, 0.6], 4.8], bathroom: [[1, 0.94, 0.84], 5], hall: [[1, 0.82, 0.62], 4.8], study: [[1, 0.8, 0.56], 4.7], dining: [[1, 0.8, 0.56], 5], laundry: [[1, 0.95, 0.86], 5.4], shed: [[1, 0.74, 0.46], 3.9],
};
/** Colours of rubble per prop: [block colours, blocks, flake colours, flakes, plank share]. */
const P = [CERAMIC, '#dcd8cf'], C = [navy, white, denim, brick], B = [brick, navy, forest, mustard, PAPER], G = ['#3f6b3a', '#5a8748', '#78a058'];
export const PROP_RUBBLE = {
  bed: [[WOOD.honey, WOOD.oak, white], 9, [white, denim], 12, 0.9], wardrobe: [[WOOD.oak, WOOD.walnut, WOOD.honey], 14, C, 12, 0.9], bathtub: [P, 13, ['#dfe6e8'], 6, 0], laundry: [[WICKER, '#a37848'], 8, [white, sky, denim], 12, 0.6],
  sofa: [[greige, oatmeal, WOOD.walnut], 11, [white], 12, 0.2], armchair: [[sage, oatmeal, WOOD.walnut], 7, [white], 8, 0.2], table: [[WOOD.oak, WOOD.honey], 9, [WOOD.maple], 8, 0.9], counter: [[WOOD.painted, STONE.granite], 5, P, 3, 0.5],
  stove: [[METAL.steel, METAL.iron, METAL.chrome], 7, [METAL.iron], 3, 0.3], fridge: [[METAL.steel, METAL.chrome, METAL.iron], 9, [white, METAL.steel], 8, 0.3], toilet: [P, 8, P, 3, 0], sink: [P, 7, ['#d8e6ec'], 5, 0], bookshelf: [[WOOD.oak, WOOD.walnut], 9, B, 26, 0.9],
  tv: [[SCREEN, WOOD.walnut], 7, [SCREEN, METAL.iron], 9, 0.5], plant: [[TERRACOTTA, SOIL], 6, G, 10, 0], bush: [['#5a4636'], 4, G, 34, 1], bin: [[METAL.bin, '#6d747a', RUBBER], 8, [PAPER, white, WICKER], 10, 0.3],
  doghouse: [[WOOD.painted, WOOD.oak, '#5b5753'], 13, ['#5b5753'], 3, 0.9], tree: [['#6f5644', '#5c4738'], 14, G, 60, 0.8], car: [['#8c2f2b', RUBBER, METAL.chrome, '#8c2f2b'], 18, ['#a9bccb', METAL.steel], 16, 0.3],
  closet: [[WOOD.painted, TRIM, WOOD.painted], 16, C, 12, 0.9], nightstand: [[WOOD.honey, WOOD.oak], 4, B, 5, 0.9], dresser: [[WOOD.honey, WOOD.oak], 9, C, 10, 0.9], chair: [[WOOD.oak, WOOD.honey], 5, [WOOD.maple], 4, 1],
  coffeetable: [[WOOD.oak, WOOD.walnut], 5, B, 6, 0.9], washer: [['#eef0f0', METAL.steel, RUBBER], 10, [white, sky, denim], 10, 0.2],
  bench: [[WOOD.oak, METAL.iron], 8, [], 0, 1], rock: [['#8d8a85', '#a19d96', '#75736f'], 14, ['#6d8a55'], 3, 0], lamp: [[METAL.iron, '#4a4c52'], 5, ['#fff0c9'], 7, 0.8], crate: [['#c39a66', '#a37c4c'], 10, [PAPER], 5, 1],
};
