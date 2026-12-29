// What comes out of a drawer. Host only: nobody else may know before it is open, so `rand` must come from the host's secret.
import { ITEM, RARE, isTrap } from './arms.js';

const WEIGHT = { [ITEM.CLOCK]: 10, [ITEM.GLOCK]: 16, [ITEM.SHOTGUN]: 8, [ITEM.BAZOOKA]: 2, [ITEM.FLASH]: 12, [ITEM.CLAYMORE]: 12, [ITEM.BEARTRAP]: 14, [ITEM.BRICKS]: 14, [ITEM.JUNK]: 12 };
const ITEMS = Object.keys(WEIGHT).map(Number);

/** first: this kid has found nothing yet, so it is a trap. drawn = [shotguns, bazookas] of this round, for the limits; the caller counts. */
export function rollLoot(rand, { good = false, first = false, drawn = [0, 0], kids = 1 }) {
  const weight = item => {
    if (first && !isTrap(item)) return 0;
    if (item === ITEM.SHOTGUN && drawn[0] >= RARE.shotgun(kids)) return 0;
    if (item === ITEM.BAZOOKA) return drawn[1] >= RARE.bazooka(kids) ? 0 : WEIGHT[item] * (good ? 4 : 1);
    return item === ITEM.JUNK && good ? 0 : WEIGHT[item];
  };
  let left = rand() * ITEMS.reduce((sum, item) => sum + weight(item), 0);
  return ITEMS.find(item => (left -= weight(item)) < 0) ?? ITEM.BEARTRAP;
}
