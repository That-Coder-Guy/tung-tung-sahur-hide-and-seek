// Test house in the format of shared/level.js: two storeys, 9.5 x 7.5 m, one inner wall per storey, a hole in the floor with rails, two hedges.
import { GRID as N, STOREY_H, STRUCT as S, RAIL_H, PROPS } from '../../public/js/shared/constants.js';
const C = 0.5, X0 = 30, X1 = 48, Z0 = 33, Z1 = 47, XI = 40;
export function testLevel() {
  const K = 2, NN = N * N, struct = new Uint8Array(NN * K), roomId = new Int16Array(NN * K).fill(-1), floor = new Uint8Array(NN * K), slab = new Uint8Array(NN * K);
  const at = (x, z, k) => x + z * N + k * NN;
  slab.fill(1, 0, NN); floor.fill(1, 0, NN);
  for (let k = 0; k < K; k++) for (let z = Z0; z <= Z1; z++) for (let x = X0; x <= X1; x++) {
    const i = at(x, z, k), wall = x === X0 || x === X1 || z === Z0 || z === Z1 || x === XI;
    slab[i] = 1; floor[i] = 4;
    if (wall) struct[i] = S.WALL; else roomId[i] = k * 2 + (x > XI ? 1 : 0);
  }
  for (let z = 37; z < 39; z++) for (let x = 44; x < 47; x++) slab[at(x, z, 1)] = floor[at(x, z, 1)] = 0;            // opening with a rail on two sides
  const rails = [{ id: 0, storey: 1, y: STOREY_H, axis: 'x', kind: 'hole', side: 1, h: RAIL_H, x0: 22, x1: 23.5, z0: 19.5, z1: 19.5 }, { id: 1, storey: 1, y: STOREY_H, axis: 'z', kind: 'hole', side: -1, h: RAIL_H, x0: 22, x1: 22, z0: 18.5, z1: 19.5 }];
  for (let x = 33; x < 41; x++) struct[at(x, 53, 0)] = S.HEDGE;
  const doors = [], windows = [];
  const cut = (list, code, k, x, z, axis, cells, extra) => {
    for (let q = 0; q < cells; q++) struct[axis === 'x' ? at(x + q, z, k) : at(x, z + q, k)] = code;
    const w = cells * C, o = { id: list.length, storey: k, y: k * STOREY_H, axis, w, x: axis === 'x' ? x * C + w / 2 : x * C + 0.25, z: axis === 'z' ? z * C + w / 2 : z * C + 0.25, ...extra }; list.push(o);
  };
  cut(doors, S.DOOR, 0, XI, 42, 'z', 2, { exterior: false }); cut(doors, S.DOOR, 0, 44, Z1, 'x', 2, { exterior: true }); cut(doors, S.DOOR, 1, XI, 36, 'z', 2, { exterior: false });
  cut(windows, S.WINDOW, 0, 34, Z1, 'x', 3); cut(windows, S.WINDOW, 0, X0, 38, 'z', 3); cut(windows, S.WINDOW, 1, 35, Z1, 'x', 3); cut(windows, S.WINDOW, 1, 43, Z1, 'x', 2); cut(windows, S.WINDOW, 0, X1, 38, 'z', 3);
  const props = [], solids = [];
  for (const [type, k, x, z, rot] of [['table', 0, 17.5, 19.6, 0], ['wardrobe', 0, 21.8, 17.5, 2], ['sofa', 0, 21.0, 19.3, 3], ['bed', 1, 18.5, 18.0, 2], ['bookshelf', 1, 21.6, 17.25, 2], ['table', 1, 17.0, 21.6, 0], ['fridge', 0, 23.3, 17.5, 2], ['tv', 0, 15.75, 18.0, 3], ['bathtub', 1, 22.0, 22.4, 0], ['laundry', 1, 23.4, 20.6, 0]]) {
    const { d: D, h, w: W, spot } = PROPS[type], [w, d] = rot & 1 ? [D, W] : [W, D], id = props.length, y = k * STOREY_H; props.push({ id, type, storey: k, y, x, z, rot, spot: spot ? id : -1 });
    solids.push({ kind: 'prop', prop: id, storey: k, x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: y, y1: y + h });
  }
  const rooms = ['living', 'kitchen', 'bedroom', 'study'].map((kind, id) => ({ id, kind, storey: id >> 1 }));
  return { seed: 7, size: N, storeys: K, struct, roomId, floor, slab, doors, windows, props, solids, rooms, rails, links: [], roofs: [], letters: '', house: { X0, X1, Z0, Z1 } };
}
