// The theme's paints for the test page and the tests: what render/world.js hands to createWreck, without the rest of the world.
import { GRID as N, FLOOR } from '../../public/js/shared/constants.js';
import { LAYER as L } from '../../public/js/render/world-textures.js';
import { SHED, ROOM_PAINT, FLOOR_PAINT, FLOOR_CHOICE, CEILING, TRIM } from '../../public/js/render/world-look.js';
import { housePaint } from '../../public/js/render/things.js';

export function paints(level) {
  const house = housePaint(level), out0 = { color: house.wall, layer: L.SIDING, plinth: { color: house.base, layer: L.BRICK, h: 0.3375 }, trim: TRIM }, out1 = { color: house.wall, layer: L.SIDING, trim: TRIM }, cache = {}, floors = {};
  const nth = r => level.rooms.filter(q => q.kind === r.kind && q.id < r.id).length;
  const room = s => cache[s] ??= (() => { const r = level.rooms[s] ?? { kind: 'hall', id: 0 }, list = ROOM_PAINT[r.kind] ?? ROOM_PAINT.hall, { bands } = list[nth(r) % list.length], [, layer, color] = bands.at(-1); return { color, layer, bands, trim: TRIM }; })();
  const shed = { color: SHED.wall, layer: L.SIDING, trim: TRIM }, roof = { color: '#8d8378', layer: L.CONCRETE }, deck = { color: FLOOR_PAINT[FLOOR.DECK][1], layer: L.PLANKS }, ceil = { color: CEILING, layer: L.PLASTER };
  const postPaint = (s, k) => (s < 0 ? (k ? out1 : out0) : room(s));
  const paintOf = (p, cell) => {
    if (p.kind !== 'slab') return { sides: (p.sides ?? [-1, -1]).map(s => (s < 0 && p.core === 'plank' ? shed : postPaint(s, p.storey))) };
    const c = cell ?? p.cells[0], i = c + p.storey * N * N, up = p.storey < level.storeys ? level.roomId[i] : -1, r = level.rooms[up], f = level.floor[i];
    if (!r) return { sides: [ceil, f === FLOOR.DECK ? deck : roof] };
    return { sides: [ceil, floors[up + 1000 * f] ??= (() => { const set = FLOOR_CHOICE[f]?.[r.kind], [layer, color] = set ? set[nth(r) % set.length] : FLOOR_PAINT[f] ?? FLOOR_PAINT[FLOOR.WOOD]; return { layer, color }; })()] };
  };
  return { paintOf, postPaint, roofPaint: () => ({ color: house.roof, layer: L.ROOF }), house };
}
