// The hand-built one-storey map of tests/fixtures with everything that levels have had since version 2, for tests that want
// known coordinates. Upper floors are tested on generated houses.
import { GRID, STRUCT } from '../../public/js/shared/constants.js';
import { miniLevel as flat } from '../fixtures/mini-level.mjs';

const A = GRID * GRID;

/** @returns a fresh Level: one storey, no stairs, no rails. */
export function miniLevel() {
  const level = flat();
  if (level.storeys) return level;
  const ground = o => { o.y ??= 0; o.storey ??= 0; return o; };
  const slab = new Uint8Array(2 * A).fill(1, 0, A);
  for (let i = 0; i < A; i++) if (level.roomId[i] >= 0) slab[A + i] = 1;
  for (const list of [level.rooms, level.props, level.doors, level.windows, level.spots, level.hiderSpawns, [level.seekerSpawn]]) list.forEach(ground);
  for (const s of level.spots) s.exit.y ??= 0;
  for (const s of level.solids) { s.storey ??= 0; if (s.kind === 'roof') s.kind = 'cap'; }
  return Object.assign(level, { storeys: 1, slab, cover: new Uint8Array(A), rise: new Uint8Array(A), stairs: [], links: [], rails: [], roofs: [], problems: [], gates: [], frontDoor: 7 });
}
export const isWall = (level, x, z) => level.struct[Math.floor(x * 2) + Math.floor(z * 2) * GRID] === STRUCT.WALL;
