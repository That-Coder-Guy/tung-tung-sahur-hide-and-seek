// The nine hiding places: ordinary things, each with one sign that somebody could be in there (SPOT_SIGNS): the bed skirt is lifted, a wardrobe
// door stands ajar, a lid sits askew. Near the player they also get a soft light round their feet, see spot-glow.js.
// Searched (part, loot, bare: see open-boxes.js; pose(..., found)) each still shows its sign, and looks the same with and without somebody inside.
// Local space as in props.js: front = -Z, y = 0 on the ground.
import { rng } from '../shared/constants.js';
import { LAYER as L } from './world-textures.js';
import { curtain } from './world-house.js';
import { METAL, CLOTH, CERAMIC, PAPER, WICKER, WOOD, TRIM } from './world-look.js';
import { pick, panel, pillow, stuffed, folded, LIGHT, DEEP, hole, well, rear, lump, hang, hung, garment, sock, sheet, bottle } from './props-kit.js';

/** What tells a hiding place from the same thing without one. */
export const SPOT_SIGNS = { cupboard: 'door ajar', bed: 'skirt lifted at the foot', wardrobe: 'door ajar', closet: 'sliding door not quite shut, a sleeve caught in it', bathtub: 'curtain half drawn, towel over the edge', laundry: 'lid askew, a sleeve hanging out', bush: 'a dark way in between the leaves', bin: 'lid askew', doghouse: 'flap in the doorway' };

// ---- a bed with a wooden headboard ----------------------------------------------------------------
/** A child sleeps in a narrow one with a painted headboard, a bear beside the pillow. */
const TWIN = 0.8, bed = (g, o) => (o.style.kid ? g.at(0, 0, 0, { s: [TWIN, 1, 1] }, () => bedstead(g, o)) : bedstead(g, o));
function bear(g, x, y, z) {
  const c = '#a8743f'; g.at(x, y, z, { rx: 0.5, ry: 0.25, s: [1 / TWIN, 1, 1] }, () => { g.paint(c, L.FABRIC); g.ball(0, 0.09, 0, 0.085, 0.1, 0.075, 8); g.ball(0, 0.235, -0.01, 0.075, 0.07, 0.07, 8); for (const s of [-1, 1]) { g.ball(s * 0.06, 0.295, 0, 0.028, 0.028, 0.02, 5); g.ball(s * 0.095, 0.12, -0.03, 0.032, 0.06, 0.035, 5); g.ball(s * 0.06, 0.02, -0.08, 0.038, 0.035, 0.06, 5); }
    g.paint('#dcc09a', L.FABRIC); g.ball(0, 0.215, -0.066, 0.034, 0.028, 0.026, 6); g.paint('#2b211d'); for (const s of [-1, 1]) g.box(s * 0.028, 0.245, -0.078, 0.014, 0.014, 0.012, 0); g.box(0, 0.222, -0.092, 0.018, 0.012, 0.01, 0); g.paint('#d9503f'); g.box(0, 0.158, -0.074, 0.06, 0.03, 0.014, 0); });
}
function bedstead(g, { rnd, style, part, loot }) {
  const c = style.wood, G = L.GRAIN, S = g.simple, slats = !style.kid && style.dice < 0.4, post = [[0.034, 0], [0.034, 0.06], [0.034, 1.0], [0.044, 1.02], [0.044, 1.05], [0.024, 1.065], [0.045, 1.1], [0.03, 1.14], [0.002, 1.15]];
  for (const s of [-1, 1]) { g.paint(c, G); if (S) g.box(s * 0.7, 0, 0.94, 0.07, 1.1, 0.07, 0, 'b'); else g.lathe(s * 0.7, 0, 0.94, post, 8); g.box(s * 0.7, 0, -0.93, 0.075, 0.42, 0.075, 0, 'b'); g.box(s * 0.715, 0.2, 0, 0.03, 0.16, 1.8, 0, 'fk'); }
  g.box(0, 0.2, -0.945, 1.36, 0.16, 0.03, 0, 'lr'); g.box(0, 0.94, 0.94, 1.36, 0.08, 0.045, 0.016); g.box(0, 0.5, 0.94, 1.36, 0.07, 0.035, 0, 'lr');
  if (slats) for (let i = 0; i < 7; i++) g.box(-0.54 + i * 0.18, 0.56, 0.94, 0.09, 0.39, 0.02, 0, 'tb'); else if (style.kid) { g.paint(style.cloth[0]); g.box(0, 0.56, 0.945, 1.36, 0.39, 0.035, 0, 'tblr'); g.paint(LIGHT(style.cloth[2], 1.05)); for (const x of [-0.44, 0, 0.44]) g.at(x, 0.76, 0.925, { rx: -Math.PI / 2, s: [1 / TWIN, 1, 1] }, () => g.lathe(0, 0, 0, [[0.075, 0], [0.075, 0.01]], 20, { capEnd: true })); } else { g.box(0, 0.56, 0.95, 1.36, 0.39, 0.02, 0, 'tblr'); for (const x of [-0.45, 0, 0.45]) panel(g, x, 0.575, 0.928, 0.42, 0.36, c, G, { rail: 0.05, back: 0 }); }
  g.paint(CLOTH.oatmeal, L.STRIPES); g.box(0, 0.19, 0, 1.38, 0.01, 1.84, 0, 'tlrfk'); if (!g.parts) { const row = (z, c) => { g.paint(c); return [-0.695, 0.695].map(x => g.vert(x, 0.013, z, 0, 1, 0, x, z)); }, r = [row(-0.92, '#75644f'), row(-0.72, '#3a2f27'), row(-0.45, '#241d1a'), row(0.92, '#241d1a')]; for (let i = 0; i < 3; i++) { const [a, b] = r[i], [c, d] = r[i + 1]; g.tri(a, c, b); g.tri(b, c, d); } }          // ticking from below, dark under there
  g.paint(CLOTH.white, L.FABRIC); g.loft(0, 0.34, 0.0, [[0, 1.36, 1.82, 0.07], [0.03, 1.39, 1.85, 0.09], [0.19, 1.39, 1.85, 0.09], [0.22, 1.33, 1.79, 0.09]], { capEnd: true });
  // skirt: pleated cloth from the frame to the floor, at the foot it is pushed up on one side
  const skirt = (n, at, low) => { g.paint(CLOTH.oatmeal, L.FABRIC); g.thin(() => g.skin([0, 1].map(up => Array.from({ length: n + 1 }, (_, i) => at(i / n, up, up ? 0.34 : low(i / n), (i & 1) * (up ? 0.004 : 0.02)))), { closed: false })); };
  for (const s of [-1, 1]) skirt(S ? 8 : 26, (t, up, y, p) => [s * (0.7 + p), y, s * (0.88 - t * 1.76)], () => 0.02);
  skirt(S ? 10 : 24, (t, up, y, p) => [-0.66 + t * 1.32, y, -0.925 - p], t => 0.02 + 0.27 * Math.max(0, 1 - ((t - 0.66) / 0.3) ** 2) ** 0.7);
  const sleep = (x, y, z, rx, w, color, layer, by, turn) => { const rz = (rnd() - 0.5) * 0.06; part({ at: [x, y, z], by, turn, late: 0.1 }, g => g.at(x, y, z, { rx, rz }, () => { g.paint(color, layer); g.at(0, 0.075, 0, { rx: Math.PI / 2 }, () => stuffed(g, w, 0.4, 0.2)); })); };
  if (style.kid) {
    sleep(0, 0.55, 0.715, -0.18, 0.86, LIGHT(style.cloth[2], 1.2), L.STRIPES, [0.06, 0.06, -0.42], [0.25, 0.6, 0.05]);
    part({ at: [0.36, 0.6, 0.46], by: [-0.2, -0.045, -1.02], turn: [-1.7, 0.9, 0.2], late: 0.2 }, g => bear(g, 0.36, 0.6, 0.46));          // face down at the foot end
  } else {
    for (const s of [-1, 1]) sleep(s * 0.335, 0.55, 0.715, -0.18, 0.62, CLOTH.white, L.FABRIC, s > 0 ? [0.02, 0.05, -0.02] : [0.08, 0.06, -0.5], s > 0 ? [-0.7, 0.1, 0.1] : [0.25, 0.7, 0.05]); for (const s of [-1, 1]) if (!S || s > 0) sleep(s * 0.33, 0.66, 0.7, -0.8, 0.56, LIGHT(style.cloth[0], 1.15), L.STRIPES, s > 0 ? [-0.1, 0.12, 0.0] : [0.05, 0, 0.05], s > 0 ? [-0.3, 0, 0.5] : [-0.35, 0, -0.1]);
    part({ at: [-0.04, 0.78, 0.45], by: [0.42, -0.14, -1.1], turn: [0.95, 0.6, 0], late: 0.2 }, g => pillow(g, -0.04, 0.78, 0.45, 0.5, 0.06, 0.36, style.accent[0], L.QUILT));
  }
  // pyjamas and socks on the sheet, the box from under the bed is out and open
  loot({ at: [-0.32, 0.56, -0.62], from: [0, 0.6, 0.3], ry: 0.5, late: 0.35 }, g => garment(g, style.cloth[1], { layer: L.STRIPES, r: 0.7 })); loot({ at: [0.2, 0.55, -0.32], from: [0, 0.6, 0.3], ry: 2, late: 0.5 }, g => sock(g, '#d9493c', CLOTH.white));
  loot({ at: [-0.36, 0, -1.22], from: [-0.3, 0.02, -0.5], ry: 0.24, spin: [0, 0, 0], hop: 0, late: 0.05 }, g => { g.paint('#b98f5e'); g.box(0, 0.022, 0, 0.5, 0.17, 0.32, 0, 'bt'); well(g, 0, 0.18, 0, 0.48, 0.3, '#3a2616'); for (const [i, q] of ['#d9493c', '#3f7fc4', '#e3b23c'].entries()) { g.paint(q); g.at(-0.14 + i * 0.13, 0.17, (i % 2 - 0.5) * 0.1, { ry: i, rx: 0.4 }, () => (i === 1 ? g.ball(0, 0.04, 0, 0.07, 0.07, 0.07, 7) : g.box(0, 0, 0, 0.09, 0.09, 0.09, 0))); } g.paint('#c9a070'); g.at(0.22, 0.14, -0.25, { rx: 0.9, ry: 0.2 }, () => g.box(0, 0, 0, 0.52, 0.03, 0.34, 0)); });
  g.paint(CLOTH.white, L.FABRIC); g.loft(0, 0.37, 0.41, [[0, 1.51, 0.2, 0.03], [0.17, 1.525, 0.2, 0.05], [0.215, 1.49, 0.19, 0.06], [0.235, 1.4, 0.16, 0.06]], { capEnd: true });          // the sheet folded over the quilt
}
// ---- a wooden wardrobe -----------------------------------------------------------------------------
/** Behind the front door and in kitchens it is a coat closet or a pantry and white like the doors, in bedrooms it goes with the bed. */
const robe = style => (style.kind === 'bedroom' || style.kind === 'study' || !style.kind ? style.wood : WOOD.painted);
function wardrobe(g, { rnd, style, part, loot }) {
  const c = robe(style), G = L.GRAIN, S = g.simple;
  g.paint(c, G); g.box(0, 0.1, 0.46, 1.42, 1.86, 0.03, 0, 'tb'); for (const s of [-1, 1]) { g.box(s * 0.715, 0.1, 0.02, 0.045, 1.86, 0.9, 0, 'tb'); if (!S) { g.paint(DEEP(c, 0.86), G); g.at(0, 0, 0, { ry: s * -Math.PI / 2 }, () => { for (const [y, h] of [[0.2, 0.72], [1.02, 0.84]]) panel(g, 0.02 * s, y, -0.7385, 0.74, h, c, G, { rail: 0.02, back: 0 }); }); g.paint(c, G); } }
  g.box(0, 0.1, 0.02, 1.4, 0.05, 0.88, 0, 'b'); g.box(0, 0, 0.02, 1.46, 0.1, 0.9, 0, 'bt'); g.loft(0, 1.95, 0.0, [[0, 1.476, 0.95, 0.01], [0.05, 1.49, 0.965, 0.01], [0.11, 1.54, 1.02, 0.01], [0.13, 1.54, 1.02, 0.01]], { capStart: true, capEnd: true });
  g.paint(DEEP(c, 0.4), G); g.box(0, 0.15, 0.36, 1.38, 1.8, 0.01, 0, 'kbtlr'); for (const s of [-1, 1]) g.box(s * 0.69, 0.15, 0.02, 0.004, 1.8, 0.84, 0, s > 0 ? 'rfkbt' : 'lfkbt');
  g.paint(METAL.nickel); g.tube([[-0.69, 1.74, 0.04], [0.69, 1.74, 0.04]], 0.014, 5); g.paint(DEEP(c, 0.7), G); g.box(0, 1.82, 0.05, 1.38, 0.022, 0.8, 0, 'klr');
  const wear = [...style.cloth, CLOTH.white, CLOTH.denim, CLOTH.rust];
  for (let i = 0; i < (S ? 4 : 8); i++) {         // coats and shirts on hangers, seen when a door opens
    const x = -0.6 + i * (S ? 0.36 : 0.165) + rnd() * 0.03, h = 0.7 + rnd() * 0.5; hung(g, x, 1.69, 0.05, h, 0.5, pick(rnd, wear));
  }
  for (const [x, q] of [[-0.42, CLOTH.leather], [0.1, CLOTH.brick]]) for (const s of [-0.06, 0.06]) { g.paint(q); g.loft(x + s, 0.15, -0.12, [[0, 0.09, 0.26, 0.035], [0.05, 0.085, 0.25, 0.035], [0.08, 0.07, 0.13, 0.03]], { capEnd: true }); }
  if (rnd() < 0.75) {                             // suitcase, boxes on top
    const q = pick(rnd, ['#7b4e35', '#4a5a4a', '#5a3b3b']); part({ at: [-0.3, 2.08, 0.1], by: [0.05, 0.004, -0.2], turn: [0, -0.35, 0], late: 0.2, from: [-0.2, 2.2, 0] }, g => { g.paint(q); g.box(-0.3, 2.08, 0.1, 0.62, 0.19, 0.44, 0.025); g.paint(DEEP(q, 0.55)); for (const x of [-0.5, -0.1]) g.box(x, 2.078, 0.1, 0.035, 0.195, 0.445, 0, 'b'); g.paint(METAL.brass); g.box(-0.3, 2.17, -0.13, 0.13, 0.022, 0.022, 0); }, null, g => g.at(-0.2, 2.25, -0.12, () => hang(g, 0, 0, 0, 0.14, 0.3, 0.1, '#d9493c', 0.1)));
    g.paint(PAPER); g.box(0.36, 2.08, 0.14, 0.36, 0.15, 0.3, 0); part({ at: [0.36, 2.19, 0.29], by: [0, 0.02, 0.04], turn: [0.7, 0.1, 0], late: 0.3 }, g => { g.paint(style.accent[0]); g.box(0.36, 2.19, 0.14, 0.375, 0.05, 0.315, 0); });
  } else folded(g, 0.2, 2.08, 0.1, 0.6, 0.08, 0.42, 3, [CLOTH.oatmeal, style.cloth[0], CLOTH.white]);
  // an avalanche of washing out of the door on the left
  const w = [style.cloth[0], CLOTH.white, '#d9493c', style.cloth[1], CLOTH.mustard];
  loot({ at: [-0.36, 0, -0.62], from: [-0.3, 0.7, 0], ry: 0.2, late: 0.15 }, g => { lump(g, -0.06, 0.1, 0.12, 0.52, 0.24, 0.34, w[0]); lump(g, 0.2, 0.08, 0.06, 0.34, 0.17, 0.28, w[1], 0.5); lump(g, -0.2, 0.09, -0.02, 0.3, 0.16, 0.26, w[4], 1); });
  loot({ at: [0.12, 0, -0.84], from: [-0.3, 1.2, 0], ry: 0.6, late: 0.35 }, g => garment(g, w[2], { r: 0.2 })); loot({ at: [-0.44, 0, -1.02], from: [-0.3, 1.0, 0], ry: -0.5, late: 0.5 }, g => garment(g, CLOTH.denim, { pants: true, r: 0.8, size: 0.9 })); loot({ at: [0.42, 0, -0.68], from: [0, 0.8, 0], ry: 1.4, late: 0.6 }, g => sock(g, CLOTH.white, '#3f7fc4'));
  loot({ at: [-0.32, 0.86, -0.42], from: [-0.3, 1.2, 0.1], hop: 0.05, late: 0.1 }, g => { g.paint(w[3], L.FABRIC); g.at(0, 0, 0, { rz: 0.25, rx: 0.12 }, () => g.loft(0, 0, 0, [[0, 0.32, 0.1, 0.035], [0.45, 0.28, 0.1, 0.035], [0.68, 0.24, 0.09, 0.03], [0.75, 0.08, 0.05, 0.012]], { capEnd: true })); });         // a coat that nearly made it
}
// ---- a closet with two sliding doors, built in up to the ceiling ---------------------------------------
const DOOR = '#e6dfd0', JAMB = 0.94, SLID = 0.17;                    // half its opening; how far the front door is from being shut
function closetDoor(g, x, z, c = '#ffffff') {      // a flat frame round two panels, a finger pull at its free edge
  g.paint(c); g.box(x, 0, z, 0.96, 2.22, 0.032, 0, 'b'); for (const [y, h] of [[0.03, 0.92], [0.99, 1.2]]) panel(g, x, y, z - 0.02, 0.93, h, c, L.FLAT, { rail: 0.085, deep: 0.014, back: 0 });
}
const pull = (g, x, z) => g.at(x, 1.0, z, { rx: -Math.PI / 2 }, () => { g.paint(METAL.brass); g.lathe(0, 0, 0, [[0.038, -0.002], [0.038, 0.006], [0.029, 0.006]], 12); g.paint(DEEP(METAL.brass, 0.45)); g.lathe(0, 0, 0, [[0.03, 0.002], [0.002, 0.001]], 10); });
function closet(g, o) {
  const { rnd, style, room, part, away, loot, bare } = o;
  const c = TRIM, S = g.simple, pantry = room === 'kitchen' || room === 'dining', top = 2.695;
  g.paint(c); for (const s of [-1, 1]) g.box(s * 0.97, 0, 0.02, 0.06, top, 0.96, 0, 'bt'); g.box(0, 2.25, -0.43, 1.88, top - 2.25, 0.05, 0, 'tlr'); g.box(0, 0, -0.43, 1.88, 0.03, 0.12, 0, 'blr');
  g.box(0, top - 0.09, 0, 2.05, 0.09, 1.03, 0, 't'); for (const s of [-1, 1]) g.box(s * 1.001, 0, 0.0, 0.022, 0.13, 0.96, 0, 'btk');          // cornice and skirting run round it as on the walls
  for (const s of [-1, 1]) g.box(s * 0.96, 0, -0.47, 0.09, 2.3, 0.025, 0, 'b'); g.box(0, 2.235, -0.47, 2.01, 0.1, 0.03, 0);                       // casing
  g.paint('#b9b3a6', L.PLASTER); g.box(0, 0.0, 0.47, 1.88, top, 0.02, 0, 'btlr'); for (const s of [-1, 1]) g.box(s * 0.938, 0, 0.02, 0.004, 2.25, 0.88, 0, s > 0 ? 'rfkbt' : 'lfkbt'); g.paint('#8a8478'); g.box(0, 0.004, 0.02, 1.88, 0.004, 0.9, 0, 'blrfk');
  closetDoor(g, -JAMB + 0.48, -0.4, DOOR); pull(g, -JAMB + 0.09, -0.42);
  if (pantry) {                                   // cans, jars and cereal on deep shelves
    const FOOD = ['#b0382c', '#d3a23c', '#3f78a8', '#6f8f4a', '#e6dcc6', '#c4683a'];
    [0.55, 1.05, 1.5, 1.92].forEach((y, k) => {
      g.paint(WOOD.painted); g.box(0, y, 0.26, 1.87, 0.025, 0.4, 0, 'klr'); const seed = rnd() * 1e9;
      const fill = (g, from = 0.06, topple = false) => { const dice = rng(seed); for (let x = 0.06; x < 0.86;) {
        const tall = dice() < 0.4, w = tall ? 0.15 : 0.1, h = tall ? 0.24 + dice() * 0.08 : 0.12 + dice() * 0.05, at = topple ? { rz: -1.45, rx: 0.06 } : {}, q = pick(dice, FOOD); x += w + 0.03 + (S ? 0.07 : 0); if (x < from) continue;
        g.at(x - w / 2 - 0.03 - (S ? 0.07 : 0) - (topple ? h * 0.45 : 0), y + 0.025 + (topple ? w * 0.42 : 0), 0.2, at, () => { g.paint(q); if (tall) g.box(0, 0, 0, w, h, 0.07, 0, topple ? 'k' : 'bk'); else g.cyl(0, 0, 0, 0.044, 0.044, h, 8); if (!S && !tall) { g.paint(PAPER); g.cyl(0, 0.035, 0, 0.0455, 0.0455, h * 0.5, 8); } });
      } };
      if (k === 1 || k === 2) away({ at: [0.45, y + 0.1, 0.1], by: [0, -0.4, -0.4], turn: [-0.5, 0, 0.1], late: k * 0.1 }, fill, g => fill(g, 0.5, k === 1)); else fill(g);          // two shelves have been swept half empty
    });
    part({ at: [0.62, 0.01, 0.04], by: [-0.08, 0.005, -0.62], turn: [0, 0.3, 0], late: 0.1 }, g => { g.paint(WICKER, L.WICKER); g.box(0.62, 0.01, 0.22, 0.4, 0.3, 0.36, 0.02); }, g => { well(g, 0.62, 0.313, 0.22, 0.34, 0.3, '#3a2616'); for (const [x, z, q] of [[0.55, 0.16, '#c98d4d'], [0.68, 0.18, '#b0382c'], [0.6, 0.28, '#b98a5a'], [0.71, 0.29, '#8fa845']]) { g.paint(q); g.ball(x, 0.325, z, 0.07, 0.055, 0.06, 6); } });
    part({ at: [0.14, 0.02, 0.0], by: [-0.02, 0.02, -0.5], turn: [0, 0.1, 0.5], late: 0.2, loose: 0.5 }, g => { g.paint('#a8743f', L.GRAIN); g.tube([[0.14, 0.02, 0.0], [0.1, 1.35, 0.1]], 0.013, 5); });
    // a slide of breakfast: one box on its side, its rings on the floor, cans that have rolled away
    loot({ at: [-0.02, 0, -0.78], from: [0.3, 1.1, 0], ry: 0.5, spin: [3, 0, 2], late: 0.2 }, g => { g.paint('#d3a23c'); g.at(0, 0.024, 0.02, { ry: 0.2 }, () => { g.box(0, 0, 0, 0.21, 0.07, 0.3, 0, 'b'); g.paint('#b0382c'); g.cyl(0, 0.07, 0.02, 0.07, 0.07, 0.002, 10); }); g.paint('#e8b45a'); for (let i = 0; i < (S ? 7 : 10); i++) { const a = i * 2.4, r = 0.05 + (i % 5) * 0.035; g.ball(Math.cos(a) * r, 0.03, -0.26 + Math.sin(a) * r * 0.7, 0.02, 0.014, 0.02, 5); } });
    [[0.4, -0.72, 0.4, '#b0382c'], [0.62, -1.0, 1.9, '#6f8f4a'], [0.2, -1.08, 2.6, '#3f78a8']].forEach(([x, z, ry, q], i) => loot({ at: [x, 0, z], from: [0.4, 1.4 - i * 0.3, 0], ry, spin: [6, 0, 5], hop: 0.35, late: 0.3 + i * 0.13 }, g => g.at(0, 0.066, 0, { rz: Math.PI / 2 }, () => { g.paint(METAL.steel); g.cyl(0, -0.065, 0, 0.044, 0.044, 0.13, 7); g.paint(q); g.cyl(0, -0.05, 0, 0.0455, 0.0455, 0.1, 7); })));
    bare(g => { g.paint(CLOTH.white, L.FABRIC); lump(g, 0.35, 0.09, -0.12, 0.34, 0.17, 0.26, '#e6dcc6', 0.3, L.FLAT); g.paint('#f6f3ec'); g.ball(0.18, 0.02, -0.2, 0.13, 0.03, 0.12, 8); }, [0.3, 0.02, 0]);          // flour
  } else {
    g.paint(METAL.nickel); g.tube([[-JAMB, 1.78, 0.06], [JAMB, 1.78, 0.06]], 0.015, 5); g.paint(WOOD.painted); g.box(0, 1.88, 0.2, 1.87, 0.025, 0.5, 0, 'klr');
    const wear = [...style.cloth, CLOTH.white, CLOTH.denim, CLOTH.rust], n = S ? 4 : 7, down = S ? [1] : [1, 3], gone = S ? [] : [4];
    for (let i = 0; i < n; i++) {                 // searched: one has slipped off its hanger, one lies in front of it, the last ones stay
      const x = 0.12 + i * (S ? 0.2 : 0.112) + rnd() * 0.02, h = 0.75 + rnd() * 0.5, q = pick(rnd, wear), coat = g => hung(g, x, 1.73, 0.06, h, 0.5, q);
      const hanger = g => { if (!S) { g.paint(METAL.nickel); g.tube([[x, 1.62, -0.16], [x + 0.03, 1.73, 0.06], [x, 1.62, 0.28]], 0.007, 3); } };
      if (down[0] === i) part({ at: [x, 1.73, 0.06], by: [0.02, -0.16, -0.1], turn: [0.32, 0.5, 0.2], late: 0.1, loose: 0.7 }, coat, hanger); else if (down[1] === i || gone.includes(i)) away({ at: [x, 0.9, 0], by: [0, -0.6, -0.4], turn: [-0.6, 0.3, 0.2], late: 0.1 }, coat, hanger); else coat(g);
    }
    for (const [x, h, q] of [[0.25, 0.17, '#a9805a'], [0.68, 0.22, style.accent[0]]]) {
      const carton = g => { g.paint(q); g.box(x, 1.905, 0.16, 0.36, h, 0.32, 0, 'b'); g.paint(PAPER); g.box(x, 1.95, -0.0015, 0.1, 0.06, 0.002, 0, 'kbtlr'); };
      if (x < 0.5) part({ at: [x, 1.905, -0.02], by: [-0.03, 0.01, -0.09], turn: [-0.5, 0.18, 0.05], late: 0.2 }, carton, g => { rear(g, x, 1.905, 0.3195, 0.36, h, q); g.paint(DEEP(q, 0.7)); g.at(x, 1.904, 0.16, { rx: Math.PI }, () => g.box(0, 0, 0, 0.36, 0.001, 0.32, 0, 'blrfk')); }, g => g.at(x + 0.04, 1.905 + h, 0.0, () => hang(g, 0, 0, 0, 0.13, 0.42, 0.14, '#d9493c', 0.12))); else carton(g);          // a scarf looks out
    }
    for (const [x, q] of [[0.3, CLOTH.leather], [0.72, CLOTH.navy]]) for (const s of [-0.06, 0.06]) {
      const shoe = g => { g.paint(q); g.loft(x + s, 0.01, -0.08, [[0, 0.09, 0.26, 0.035], [0.05, 0.085, 0.25, 0.035], [0.08, 0.07, 0.13, 0.03]], { capEnd: true }); };
      if (x > 0.5) shoe(g); else part({ at: [x + s, 0.01, -0.08], by: s < 0 ? [-0.3, 0.03, -0.62] : [0.36, 0.0, -0.98], turn: s < 0 ? [0, 0.9, 1.5] : [0, -2.2, 0], late: 0.25, loose: 0.2 }, shoe);
    }
    // the rest of it has come out in a heap
    const w = [style.cloth[0], CLOTH.white, '#d9493c', CLOTH.denim, CLOTH.mustard];
    bare(g => { lump(g, 0.34, 0.14, -0.14, 0.62, 0.3, 0.42, w[0]); lump(g, 0.62, 0.1, -0.2, 0.4, 0.2, 0.34, w[3], 0.8); lump(g, 0.22, 0.28, -0.16, 0.36, 0.16, 0.3, w[4], 0.4); }, [0.4, 0.5, 0.1]);
    loot({ at: [0.4, 0, -0.66], from: [0.4, 1.1, 0], ry: 0.2, late: 0.2 }, g => { lump(g, 0, 0.1, 0.1, 0.6, 0.22, 0.36, w[1]); lump(g, 0.24, 0.08, -0.02, 0.36, 0.17, 0.28, w[2], 0.5); lump(g, -0.24, 0.08, 0.0, 0.34, 0.16, 0.28, w[0], 1); });
    loot({ at: [0.02, 0, -0.98], from: [0.3, 1.3, 0], ry: 0.7, late: 0.4 }, g => garment(g, w[4], { r: 0.2 })); loot({ at: [0.58, 0, -1.06], from: [0.4, 1.2, 0], ry: -0.6, late: 0.5 }, g => garment(g, w[3], { pants: true, r: 0.8, size: 0.9 })); loot({ at: [-0.28, 0, -0.74], from: [0.2, 0.9, 0], ry: 1.4, late: 0.6 }, g => sock(g, CLOTH.white, '#3f7fc4'));
  }
  const caught = pantry ? CLOTH.brick : pick(rnd, [CLOTH.denim, CLOTH.brick, CLOTH.mustard]);          // a sleeve caught in the door: it drops when somebody has pushed it open
  away({ at: [0.86, 1.2, -0.44], by: [0.02, -0.95, -0.12], turn: [-0.5, 0.2, 0.2], late: 0.05 }, g => g.thin(() => { g.paint(caught, L.FABRIC); const w = 0.105; g.skin([[1.42, -0.2, 1.15], [1.4, -0.44, 1.05], [1.33, -0.498, 1], [1.05, -0.502, 0.95], [0.8, -0.496, 1.0]].map(([y, z, k], i) => Array.from({ length: 6 }, (_, j) => { const t = j / 5 - 0.5; return [0.855 + t * w * k * 1.2 - (i > 2 ? 0.012 * (i - 2) : 0), y, z - 0.016 * Math.cos(t * 5) + (j & 1) * 0.006]; })), { closed: false, flip: true }); }));
}
// ---- a white tub -------------------------------------------------------------------------------------
function bathtub(g, { style, part, loot, shut, bare }) {
  const S = g.simple; g.paint(CERAMIC);
  g.box(0, 0.0, -0.44, 1.94, 0.5, 0.06, 0, 'btk'); for (const s of [-1, 1]) g.box(s * 0.945, 0, 0.02, 0.05, 0.5, 0.88, 0, 'btf'); g.box(0, 0, 0.45, 1.94, 0.5, 0.02, 0, 'btflr'); g.paint(DEEP(CERAMIC, 0.9)); g.box(0, 0.0, -0.473, 1.94, 0.07, 0.01, 0, 'bk'); g.paint(CERAMIC); if (!S) for (const y of [0.13, 0.42]) g.box(0, y, -0.474, 1.7, 0.016, 0.01, 0, 'k');
  g.loft(0, 0.49, 0, [[0, 1.95, 0.97, 0.05], [0.055, 1.97, 0.985, 0.06], [0.075, 1.95, 0.965, 0.06], [0.075, 1.95, 0.965, 0.06], [0.074, 1.74, 0.76, 0.3], [0.05, 1.68, 0.7, 0.3], [-0.3, 1.5, 0.56, 0.26], [-0.35, 1.3, 0.4, 0.18]], { capEnd: true });
  g.paint(METAL.chrome); g.cyl(0.5, 0.142, 0, 0.03, 0.03, 0.006, 8);
  // taps and shower at the right end, seen from inside the room
  g.tube([[0.97, 0.7, 0.16], [0.88, 0.7, 0.16], [0.84, 0.69, 0.16], [0.83, 0.65, 0.16]], 0.022, 6); g.box(0.96, 0.67, 0.16, 0.03, 0.09, 0.09, 0.012); for (const z of [0.04, 0.28]) { g.cyl(0.93, 0.7, z, 0.03, 0.03, 0.03, 8); g.box(0.93, 0.725, z, 0.014, 0.012, 0.08, 0); }
  g.tube([[0.97, 0.6, 0.44], [0.97, 1.96, 0.44], [0.9, 2.02, 0.38], [0.8, 1.98, 0.3]], 0.011, 5); g.at(0.78, 1.94, 0.28, { rz: 0.55, rx: 0.4 }, () => g.lathe(0, 0, 0, [[0.07, 0], [0.066, 0.015], [0.016, 0.05]], 10, { capStart: true }));
  // rail for the curtain
  g.tube([[-0.97, 2.02, 0.46], [-0.97, 2.02, -0.46], [0.97, 2.02, -0.46], [0.97, 2.02, 0.46]], 0.012, 6); for (const s of [-0.97, 0.97]) g.tube([[s, 0.55, 0.46], [s, 2.02, 0.46]], 0.012, 5);
  const [t, u] = style.cloth; g.paint(t, L.FABRIC); g.box(0.42, 0.565, -0.41, 0.44, 0.014, 0.2, 0, 'b'); g.box(0.42, 0.24, -0.5, 0.44, 0.34, 0.014, 0); g.paint(DEEP(t, 0.8), L.FABRIC); g.box(0.42, 0.29, -0.5085, 0.44, 0.035, 0.002, 0, 'kbtlr');             // towel over the edge
  [[-0.6, 0.43, 0.2, '#5f8aa0'], [-0.5, 0.435, 0.16, '#d9cfa8'], [-0.41, 0.43, 0.18, '#7f9a6a']].forEach(([x, z, h, q], i) => part({ at: [x, 0.565, z], by: [i === 1 ? 0.03 : i * 0.05, i === 1 ? 0 : 0.035, i === 1 ? 0 : 0], turn: i === 1 ? [0, 0, 0] : [0, i ? 0.3 : 0, i ? -1.5 : 1.5], late: 0.2 + i * 0.1, loose: 0.3 }, g => { g.paint(q); g.cyl(x, 0.565, z, 0.032, 0.03, h, 8); g.paint(PAPER); g.cyl(x, 0.565 + h, z, 0.014, 0.014, 0.03, 6); }));
  // the panel to the pipes is off, the duck has come up, and there is foam
  part({ at: [-0.42, 0.09, -0.48], by: [0.16, -0.06, -0.34], turn: [0.52, 0.12, 0.05] }, g => { g.paint(CERAMIC); panel(g, -0.42, 0.09, -0.488, 0.74, 0.32, CERAMIC, L.FLAT, { rail: 0.035 }); g.paint(METAL.chrome); for (const x of [-0.74, -0.1]) g.cyl(x, 0.39, -0.482, 0.012, 0.012, 0.012, 6); }, g => rear(g, -0.42, 0.09, -0.467, 0.74, 0.32, '#c9b596'));
  bare(g => { hole(g, -0.42, 0.095, -0.4745, 0.72, 0.31); g.paint('#c08c53'); g.box(-0.42, 0.16, -0.478, 0.7, 0.045, 0.006, 0, 'k'); g.paint(METAL.steel); g.box(-0.5, 0.1, -0.482, 0.04, 0.3, 0.008, 0, 'k'); g.paint('#d9493c'); g.box(-0.5, 0.26, -0.49, 0.09, 0.025, 0.012, 0, 'k'); }); bare(g => { g.paint('#bfe3f0'); g.loft(0, 0.33, 0, [[0, 1.62, 0.66, 0.28], [0.002, 1.6, 0.64, 0.28]], { capEnd: true }); }, [0, 0.15, 0]);
  const foam = [[-0.5, 0.36, 0.05, 0.2], [-0.22, 0.35, -0.1, 0.16], [0.05, 0.36, 0.08, 0.19], [0.32, 0.35, -0.06, 0.15], [-0.36, 0.42, -0.02, 0.13]]; loot({ at: [0, 0, 0], from: [0, -0.15, 0], hop: 0, late: 0.2 }, g => { g.paint([1.05, 1.08, 1.12]); for (const [x, y, z, r] of foam) g.ball(x, y, z, r, r * 0.55, r, 8); g.paint('#f7c62f'); g.at(0.12, 0.47, -0.02, { ry: 0.5 }, () => { g.ball(0, 0, 0, 0.08, 0.06, 0.06, 8); g.ball(-0.055, 0.085, 0, 0.045, 0.045, 0.045, 8); g.paint('#e8752a'); g.box(-0.115, 0.075, 0, 0.04, 0.018, 0.035, 0); }); });
  loot({ at: [0.34, 0, -0.78], from: [0.2, 0.6, -0.2], ry: 0.3, late: 0.4 }, g => { lump(g, 0, 0.045, 0, 0.36, 0.08, 0.24, style.cloth[1] === style.cloth[0] ? CLOTH.sage : style.cloth[1]); }); loot({ at: [-0.02, 0, -0.72], from: [-0.3, 0.6, 0], ry: 1.1, late: 0.5 }, g => { g.paint('#a9d8ea'); g.cyl(0, 0.022, 0, 0.13, 0.13, 0.003, 10); });
  g.paint(u === t ? CLOTH.sage : u, L.FABRIC); g.box(-0.02, 0.565, 0.43, 0.14, 0.05, 0.08, 0.016);
}
// ---- a wicker hamper --------------------------------------------------------------------------------------
function laundry(g, { rnd, style, loot, bare }) {
  const S = g.simple, W = L.WICKER, dark = DEEP(WICKER, 0.7);
  g.paint(WICKER, W); g.loft(0, 0, 0, [[0, 0.76, 0.76, 0.12], [0.4, 0.84, 0.84, 0.14], [0.76, 0.88, 0.88, 0.15]], {}); g.paint(DEEP(WICKER, 0.86), W); for (const [y, w] of S ? [[0.7, 0.9]] : [[0.0, 0.79], [0.36, 0.86], [0.7, 0.91]]) g.loft(0, y, 0, [[0, w - 0.01, w - 0.01, 0.13], [0.012, w + 0.015, w + 0.015, 0.14], [0.055, w + 0.015, w + 0.015, 0.14], [0.07, w - 0.01, w - 0.01, 0.13]], { capEnd: false });
  g.paint(CLOTH.oatmeal, L.FABRIC); g.loft(0, 0.62, 0, [[0, 0.905, 0.905, 0.15], [0.17, 0.93, 0.93, 0.15], [0.18, 0.845, 0.845, 0.13], [0.04, 0.82, 0.82, 0.12]], {});          // linen lining turned over the edge
  g.paint('#2a231d'); g.loft(0, 0.7, 0, [[0, 0.84, 0.84, 0.12], [0.001, 0.84, 0.84, 0.12]], { capEnd: true });
  for (const s of [-1, 1]) { g.paint(dark, W); g.tube([[s * 0.44, 0.52, -0.13], [s * 0.5, 0.58, -0.1], [s * 0.5, 0.58, 0.1], [s * 0.44, 0.52, 0.13]], 0.02, 5); }
  const wash = [style.cloth[0], CLOTH.white, CLOTH.sky, CLOTH.denim];
  for (let i = 0; i < 3; i++) { const a = i * 2.2 + 0.5; g.paint(wash[i], L.FABRIC); g.at(Math.cos(a) * 0.2, 0.74, Math.sin(a) * 0.2, { ry: a }, () => g.ball(0, 0, 0, 0.2, 0.075, 0.15, 8)); }
  // everything has been turned over and most of it did not go back in
  const more = [wash[0], '#d9493c', CLOTH.mustard, CLOTH.white, wash[2]]; loot({ at: [0, 0.72, 0], from: [0, 0.45, 0], hop: 0.15 }, g => { for (let i = 0; i < 5; i++) { const a = i * 1.26 + 0.9; lump(g, Math.cos(a) * 0.22, 0.12 + (i % 2) * 0.05, Math.sin(a) * 0.2, 0.42, 0.22, 0.34, more[i], a); } lump(g, 0.02, 0.27, -0.02, 0.38, 0.2, 0.32, CLOTH.white, 0.4); });
  loot({ at: [-0.24, 0.835, -0.45], from: [0, 0.8, 0], hop: 0.1, late: 0.15 }, g => hang(g, 0, 0, 0, 0.3, 0.42, 0.2, more[2], 0.06)); bare(g => g.at(-0.455, 0.835, 0.02, { ry: Math.PI / 2 }, () => hang(g, 0, 0, 0, 0.24, 0.34, 0.2, more[1], -0.05)));
  loot({ at: [0.3, 0, -0.78], from: [0, 0.9, 0], ry: 0.3, hop: 0.4, late: 0.3 }, g => garment(g, CLOTH.white, { layer: L.STRIPES, r: 0.4 })); loot({ at: [-0.3, 0, -0.66], from: [0, 0.9, 0], ry: 1.8, hop: 0.4, late: 0.45 }, g => sock(g, '#3f7fc4', CLOTH.white)); loot({ at: [-0.04, 0, -0.6], from: [0, 0.9, 0], ry: 0.4, hop: 0.4, late: 0.55 }, g => sock(g, '#d9493c'));
  g.thin(() => { g.paint(pick(rnd, [CLOTH.denim, CLOTH.brick, CLOTH.sage]), L.FABRIC); const w = 0.12, x = 0.17; g.skin([[0.78, -0.34, 1.3], [0.825, -0.455, 1.2], [0.78, -0.492, 1.1], [0.6, -0.492, 1], [0.41, -0.486, 0.92]].map(([y, z, k], i) => Array.from({ length: 6 }, (_, j) => { const t = j / 5 - 0.5; return [x + t * w * k * 1.3 + (i > 2 ? 0.02 * (i - 2) : 0), y, z - 0.016 * Math.cos(t * 5) + (j & 1) * 0.006]; })), { closed: false, flip: true }); });          // a sleeve
}
// ---- a metal trash can ---------------------------------------------------------------------------------------
function bin(g, { loot }) {
  const S = g.simple, n = S ? 16 : 40, ring = (y, r, rib) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.283, q = r - (i & 1 ? rib : 0); return [Math.cos(a) * q, y, Math.sin(a) * q]; }), c = METAL.bin;
  g.paint(c); g.skin([ring(0.02, 0.36, 0.012), ring(0.34, 0.385, 0.012)]); g.skin([ring(0.4, 0.39, 0.012), ring(0.72, 0.412, 0.012)]); g.skin([ring(0.78, 0.417, 0.012), ring(1.0, 0.43, 0.012)]);
  g.paint(LIGHT(c, 1.18)); for (const [y, r, h] of [[0, 0.365, 0.035], [0.335, 0.393, 0.07], [0.715, 0.42, 0.07], [0.99, 0.435, 0.045]]) g.lathe(0, y, 0, [[r, 0], [r + 0.012, h * 0.3], [r + 0.012, h * 0.7], [r, h]], 20);
  g.paint('#202226'); g.cap(ring(0.97, 0.42, 0), false); g.paint('#eceae4'); if (!S) g.thin(() => g.skin([ring(1.036, 0.425, -0.012), ring(1.04, 0.455, -0.012), ring(0.93, 0.462, -0.014), ring(0.87, 0.45, 0.012)], { flip: true }));            // the bag, turned over the rim
  loot({ at: [0, 1.0, 0], from: [0, 0.8, 0], hop: 0.1 }, g => { lump(g, -0.1, 0.06, 0.06, 0.46, 0.34, 0.44, '#26282e', 0.3, L.FLAT); lump(g, 0.17, 0.05, -0.1, 0.36, 0.26, 0.34, '#f3efe4', 0.8, L.FLAT); g.paint('#c39a66'); g.at(0.16, 0.12, 0.1, { rz: -0.5, ry: 0.4 }, () => g.box(0, 0, 0, 0.36, 0.04, 0.36, 0)); g.paint('#f2c33c'); for (let i = 0; i < 3; i++) g.at(-0.08, 0.24, -0.06, { ry: i * 2.1 }, () => g.tube([[0, 0.02, 0], [0.09, 0.02, 0], [0.15, -0.05, 0]], [0.03, 0.03, 0.012], 4)); });        // a pizza box, a banana
  loot({ at: [-0.18, 0.99, -0.42], from: [0, 1, 0], hop: 0.1, late: 0.2 }, g => hang(g, 0, 0, 0, 0.12, 0.3, 0.15, '#e9dcc0', 0.1, L.FLAT));
  loot({ at: [0.2, 0, -0.66], from: [0, 1, 0], ry: 0.4, spin: [4, 0, 3], hop: 0.4, late: 0.3 }, g => { g.paint('#d9493c'); g.at(0, 0.05, 0, { rx: Math.PI / 2 }, () => g.cyl(0, -0.06, 0, 0.036, 0.036, 0.12, 8)); lump(g, -0.22, 0.05, 0.03, 0.12, 0.09, 0.1, PAPER, 0, L.FLAT); }); loot({ at: [-0.26, 0, -0.62], from: [0, 1, 0], ry: 1.4, hop: 0.4, late: 0.45 }, g => { g.paint('#f3efe4'); g.tube([[-0.1, 0.03, 0], [0.09, 0.03, 0]], 0.009, 4); for (let i = 0; i < 4; i++) g.box(-0.05 + i * 0.035, 0.024, 0, 0.01, 0.012, 0.09 - i * 0.014, 0, 'b'); g.box(0.11, 0.022, 0, 0.05, 0.02, 0.05, 0); g.box(-0.12, 0.024, 0, 0.03, 0.012, 0.07, 0); });        // and the fish it came with
  g.paint(DEEP(c, 0.75)); for (const s of [-1, 1]) g.tube([[s * 0.42, 0.79, -0.09], [s * 0.485, 0.77, -0.08], [s * 0.485, 0.77, 0.08], [s * 0.42, 0.79, 0.09]], 0.013, 5);
}
// ---- a wooden doghouse --------------------------------------------------------------------------------------------
function doghouse(g, { rnd, part, loot }) {
  const wall = pick(rnd, ['#e9e4d8', '#a9b8ae', '#b7835a']), trim = wall === '#b7835a' ? '#8a5f3f' : '#f4f1ea', roof = '#5b5753', S = g.simple;
  g.paint('#8a6a4c', L.GRAIN); g.box(0, 0, 0.05, 1.3, 0.08, 1.24, 0, 'b');
  g.paint(wall, L.SIDING); for (const s of [-1, 1]) g.box(s * 0.6, 0.08, 0.06, 0.05, 0.68, 1.12, 0, 'bt'); g.box(0, 0.08, 0.6, 1.2, 0.68, 0.05, 0, 'bt');
  const arch = [[-0.285, 0.1], ...Array.from({ length: 9 }, (_, i) => { const a = Math.PI - i / 8 * Math.PI; return [Math.cos(a) * 0.285, 0.44 + Math.sin(a) * 0.25]; }), [0.285, 0.1]];
  for (const s of [-1, 1]) g.box(s * 0.4425, 0.08, -0.5, 0.315, 0.68, 0.05, 0, 'bt');
  for (const [z, f] of [[-0.525, 1], [-0.475, -1]]) for (let i = 1; i < 9; i++) { const [x0, y0] = arch[i], [x1, y1] = arch[i + 1], q = [[x1, y1, z], [x0, y0, z], [x0, 0.76, z], [x1, 0.76, z]]; if (f < 0) q.reverse(); g.quad(...q, q.map(p => [p[0], p[1]])); }
  for (const [z, f] of [[-0.525, -1], [0.625, 1]]) { const v = [[-0.625 * f, 0.755, z], [0.625 * f, 0.755, z], [0, 1.17, z]]; g.tri(...v.map(p => g.vert(...p, 0, 0, f, p[0], p[1]))); }
  g.paint(trim); g.skin([arch.map(([x, y]) => [x, y, -0.55]), arch.map(([x, y]) => [x * 1.17, y > 0.44 ? 0.44 + (y - 0.44) * 1.19 : y, -0.55])], { closed: false }); g.skin([arch.map(([x, y]) => [x, y, -0.47]), arch.map(([x, y]) => [x, y, -0.55])], { closed: false });
  for (const x of [-0.6, 0.6]) g.box(x, 0.08, -0.51, 0.055, 0.66, 0.06, 0, 'bt');
  g.paint('#2a211c'); g.box(0, 0.085, 0.05, 1.1, 0.01, 1.06, 0, 'blrfk'); g.box(0, 0.74, 0.05, 1.1, 0.01, 1.0, 0, 'tlrfk'); g.box(0, 0.09, 0.565, 1.1, 0.65, 0.01, 0, 'kbtlr'); for (const s of [-1, 1]) g.box(s * 0.57, 0.09, 0.05, 0.008, 0.65, 1.0, 0, s > 0 ? 'rfkbt' : 'lfkbt');
  const side = (g, s) => g.at(s * 0.37, 0.935, 0, { rz: s * -0.585 }, () => { g.paint(roof, L.ROOF); g.box(0, 0, 0, 0.94, 0.05, 1.42, 0); g.paint(trim); for (const z of [-0.715, 0.715]) g.box(0, -0.045, z, 0.94, 0.09, 0.03, 0); });
  side(g, -1); part({ at: [0.02, 1.2, 0], turn: [0.05, 0.04, 0.78] }, g => side(g, 1));          // one half of the roof is up like a lid
  loot({ at: [-0.06, 0, -0.78], from: [0, 0.2, 0], ry: 0.2, hop: 0.1, late: 0.15 }, g => { g.paint(CLOTH.brick, L.QUILT); lump(g, 0, 0.07, 0.05, 0.5, 0.15, 0.4, CLOTH.brick, 0, L.QUILT); lump(g, 0.16, 0.06, -0.08, 0.3, 0.12, 0.24, CLOTH.oatmeal, 0.5); });
  loot({ at: [-0.42, 0, -0.98], from: [0, 0.3, 0], ry: 0.7, hop: 0.4, late: 0.35 }, g => { g.paint('#c3cf55'); g.ball(0, 0.06, 0, 0.05, 0.05, 0.05, 8); }); loot({ at: [0.3, 0, -1.02], from: [0, 0.3, 0], ry: 0.5, hop: 0.4, late: 0.5 }, g => { g.paint('#f3efe4'); g.box(0, 0.03, 0, 0.18, 0.035, 0.04, 0); for (const s of [-1, 1]) for (const z of [-0.028, 0.028]) g.ball(s * 0.1, 0.048, z, 0.034, 0.03, 0.034, 5); });
  g.paint(DEEP(roof, 0.8)); g.box(0, 1.19, 0, 0.13, 0.035, 1.43, 0, 'b');
  g.at(0, 0.88, -0.535, () => { g.paint(trim); g.box(0, -0.03, 0, 0.17, 0.06, 0.016, 0, 'k'); for (const s of [-1, 1]) for (const y of [-0.028, 0.028]) g.ball(s * 0.095, y, 0, 0.038, 0.038, 0.012, 6); });          // a bone for a name plate
  g.paint('#8f3b30'); g.lathe(0.5, 0, -0.62, [[0.12, 0], [0.095, 0.075], [0.08, 0.075], [0.07, 0.04]], 12); g.paint('#6f97a8'); g.lathe(0.5, 0, -0.62, [[0.075, 0.05], [0.002, 0.051]], 10);
  if (!S && rnd() < 0.7) { g.paint('#c9c2b2'); g.box(-0.48, 0.015, -0.66, 0.13, 0.025, 0.03, 0); for (const s of [-1, 1]) for (const z of [-0.02, 0.02]) g.ball(-0.48 + s * 0.07, 0.028, -0.66 + z, 0.024, 0.02, 0.024, 5); }
}
function bush(g, { rnd }) { g.paint('#5f4a38'); for (let i = 0; i < 5; i++) { const a = i * 1.3 + rnd(); g.tube([[Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08], [Math.cos(a) * 0.3, 0.42, Math.sin(a) * 0.3]], 0.022, 4); } }

// ---- the cupboard under the stairs: its closet is part of the flight (world-structure.js), a mop and a bucket stand in it --------------
function cupboard(g, { part, loot }) {
  part({ at: [-0.3, 0.05, 0.2], by: [0.34, 0, -0.62], turn: [-0.62, 0.1, -0.35], late: 0.1, loose: 0.3 }, g => { g.paint('#a8743f', L.GRAIN); g.tube([[-0.3, 0.03, 0.2], [-0.12, 1.5, 0.34]], 0.016, 5); g.paint(CLOTH.white, L.FABRIC); for (let i = 0; i < 5; i++) g.ball(-0.38 + i * 0.04, 0.09, 0.2 + (i % 2) * 0.05, 0.035, 0.1, 0.05, 5); });
  loot({ at: [-0.18, 0, -0.78], from: [0, 0.8, 0], ry: 0.4, late: 0.15 }, g => { g.paint('#b98f5e'); g.box(0, 0.022, 0, 0.42, 0.26, 0.32, 0, 'bt'); well(g, 0, 0.27, 0, 0.4, 0.3, '#3a2616'); lump(g, -0.06, 0.28, 0, 0.26, 0.14, 0.22, CLOTH.mustard); lump(g, 0.1, 0.28, 0.02, 0.2, 0.12, 0.2, '#d9493c', 0.7); for (const s of [-1, 1]) g.at(s * 0.21, 0.28, 0, { rz: s * -0.9 }, () => { g.paint('#c9a070'); g.box(s * 0.09, 0, 0, 0.18, 0.012, 0.31, 0); }); });
  loot({ at: [0.32, 0, -0.88], from: [0, 0.8, 0], ry: 0.4, hop: 0.5, late: 0.4 }, g => { g.paint('#d9493c'); g.ball(0, 0.13, 0, 0.11, 0.11, 0.11, 9); g.paint(PAPER); g.at(0, 0.13, 0, { rz: 0.5 }, () => g.lathe(0, 0, 0, [[0.1105, -0.014], [0.1115, 0], [0.1105, 0.014]], 12)); });
  loot({ at: [0.02, 0, -1.08], from: [0, 0.6, 0], ry: 1.0, hop: 0.3, late: 0.5 }, g => { g.paint('#3f7fc4'); g.box(0, 0.022, 0, 0.24, 0.02, 0.16, 0, 'b'); g.paint('#e3b23c'); g.box(0.02, 0.042, 0, 0.12, 0.03, 0.05, 0, 'b'); });
  part({ at: [0.24, 0, 0.18], by: [0.06, 0.16, -0.7], turn: [0, 0.5, 1.45], late: 0.25, loose: 0.3 }, g => { g.paint(METAL.steel); g.lathe(0.24, 0, 0.18, [[0.13, 0], [0.17, 0.28], [0.18, 0.28], [0.15, 0.26]], 10); });
}

export const SPOT_MODELS = { cupboard, bed, wardrobe, closet, bathtub, laundry, bush, bin, doghouse };

// ---- moving parts, see props.js -------------------------------------------------------------------------
const PLAIN = () => '#ffffff', GREEN = [0.36, 0.42, 0.34];
export const SPOT_MOVERS = {
  cupboard: [{
    at: [-0.54, 0.02, -0.53], tint: PLAIN,
    build(g) {
      const c = 0.535; g.paint('#f3f0e8'); g.box(c, 0, 0, 1.06, 2.05, 0.045, 0);
      for (const x of [0.29, 0.78]) for (const [y, h] of [[0.16, 0.76], [1.04, 0.86]]) panel(g, x, y, -0.0235, 0.38, h, '#f3f0e8', L.FLAT, { rail: 0.05 });
      g.paint(METAL.brass); g.ball(0.98, 0.98, -0.06, 0.032, 0.032, 0.03, 8);
    },
    pose(o, open, shake, found = 0) { o.rotation.y = 0.17 + Math.max(open * 1.73, found * 1.25) + Math.abs(shake) * 0.12; },
  }],
  bed: [{                                         // the quilt
    at: [0, 0.46, 0.34], tint: (rnd, style) => style.cloth[0], wide: style => (style.kid ? TWIN : 1),
    build(g) {
      const n = g.simple ? 5 : 6, W = 1.46, X = i => (i / n - 0.5) * W, y = v => 0.125 + (v === 0 ? -0.02 : 0), Z = j => -(1.29 * j) / 6;
      g.paint('#ffffff', L.QUILT); g.loft(0, -0.14, -0.64, [[0, W + 0.03, 1.28, 0.05], [0.05, W + 0.05, 1.3, 0.06], [0.22, W + 0.03, 1.28, 0.08], [0.26, W - 0.05, 1.2, 0.1]], { capEnd: true });
      const shade = [[1, 1, 1], [0.86, 0.86, 0.86], [1, 0.96, 0.86]];           // patchwork on top
      for (let j = 0; j < 5; j++) for (let i = 0; i < n; i++) { const k = (i * 2 + j) % 3; if (!k) continue; g.paint(shade[k], L.QUILT); const x0 = X(i) * 0.93, x1 = X(i + 1) * 0.93, z0 = -0.07 + Z(j) * 1.0, z1 = z0 - 0.215; g.quad([x0, y(1), z0], [x1, y(1), z0], [x1, y(1), z1], [x0, y(1), z1], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]); }
    },
    pose(o, open, shake, found = 0) { o.rotation.x = open * 0.5 + Math.abs(shake) * 0.07 + found * 0.03; o.rotation.y = found * 0.09; o.rotation.z = shake * 0.03; o.scale.y = 1 + Math.abs(shake) * 0.35 + found * 0.75; o.scale.z = 1 - found * 0.52; o.position.y += found * 0.06; },          // searched: thrown back to the pillows
  }],
  wardrobe: [-1, 1].map(s => ({
    at: [s * 0.712, 0.12, -0.44], tint: (rnd, style) => robe(style),
    build(g) {
      const x = -s * 0.354, wood = '#ffffff', G = L.GRAIN; g.paint(wood, G); g.box(x, 0, 0, 0.7, 1.82, 0.034, 0);
      for (const [y, h] of [[0.03, 0.66], [0.73, 1.06]]) panel(g, x, y, -0.03, 0.64, h, wood, G, { rail: 0.075, deep: 0.013 });
      g.paint([1.2, 1.0, 0.72]); g.at(-s * 0.655, 0.92, -0.03, { rx: -Math.PI / 2 }, () => g.lathe(0, 0, 0, [[0.012, 0], [0.012, 0.015], [0.024, 0.028], [0.018, 0.045], [0.002, 0.05]], 8));
    },
    pose(o, open, shake, found = 0) { o.rotation.y = s * (-(s > 0 ? 0.24 : 0.02) - Math.max(open * 1.6, s > 0 ? found * 0.12 : found * 1.85) - Math.abs(shake) * 0.14); },          // one door never quite shuts; searched, the other one is wide open
  })),
  closet: [{                                      // the front door slides over the other one
    at: [JAMB - 0.48 - SLID, 0.03, -0.445], tint: () => DOOR,
    build(g) { closetDoor(g, 0, 0); pull(g, 0.48 - 0.09, -0.02); },
    pose(o, open, shake, found = 0) { o.position.x += shake * 0.05 - Math.max(open, found * 0.93) * (0.92 - SLID); o.rotation.z = shake * 0.006 + found * 0.026; o.position.y -= found * 0.02; },
  }],
  bathtub: [{                                     // drawn back to the wall: anywhere else it hangs between the camera and a kid beside the tub
    at: [-0.97, 0, 0.41], thin: true, tint: PLAIN,
    build(g) { g.at(0, 0, 0, { ry: Math.PI / 2 }, () => { g.paint('#e6ecec', L.STRIPES); curtain(g, 0.18, 0, 0.36, 2.0, 0.34, 0.05, 6, 1); g.paint(METAL.chrome); for (let i = 0; i < 7; i++) g.box(0.02 + i * 0.053, 1.995, 0, 0.012, 0.05, 0.03, 0); }); },
    pose(o, open, shake, found = 0) { o.scale.z = 1 - open * 0.4 + shake * 0.12; o.rotation.z = shake * 0.06; o.rotation.x = found * 0.05; },
  }],
  laundry: [{
    at: [0, 0.8, 0.42], tint: PLAIN,
    build(g) {
      g.paint(WICKER, L.WICKER); g.size *= 0.6; g.loft(0, 0.0, -0.42, [[0, 0.92, 0.92, 0.15], [0.055, 0.94, 0.94, 0.16], [0.1, 0.8, 0.8, 0.15], [0.125, 0.5, 0.5, 0.12], [0.13, 0.2, 0.2, 0.06]], { capStart: true, capEnd: true });
      g.paint(DEEP(WICKER, 0.7), L.WICKER); g.tube([[-0.09, 0.12, -0.42], [-0.07, 0.17, -0.42], [0.07, 0.17, -0.42], [0.09, 0.12, -0.42]], 0.016, 5);
    },
    pose(o, open, shake, found = 0) { o.rotation.x = 0.09 + Math.max(open * 1.0, found * 0.98) + Math.abs(shake) * 0.2; o.rotation.y = 0.1 + found * 0.12; o.position.y += Math.abs(shake) * 0.03 + found * 0.1; o.position.z += found * 0.05; },
  }],
  bin: [{
    at: [0, 1.055, 0.4], tint: PLAIN,
    build(g) {
      const c = METAL.bin; g.paint(LIGHT(c, 1.1)); g.lathe(0, -0.03, -0.4, [[0.468, 0], [0.475, 0.02], [0.468, 0.045], [0.4, 0.07], [0.4, 0.07], [0.36, 0.085], [0.2, 0.115], [0.05, 0.125]], 22, { capStart: true, capEnd: true });
      g.paint(DEEP(c, 0.7)); g.tube([[-0.09, 0.075, -0.4], [-0.08, 0.13, -0.4], [0.08, 0.13, -0.4], [0.09, 0.075, -0.4]], 0.013, 5);
    },
    pose(o, open, shake, found = 0) { o.rotation.set(0.1 + Math.max(open * 1.5, found * 1.22) + Math.abs(shake) * 0.24, 0, 0.09 * (1 - open) + found * 0.16); o.position.x = 0.03; o.position.y -= found * 0.04; o.position.z += found * 0.06; },
  }],
  bush: [{
    at: [0, 0, 0], thin: true, tint: rnd => pick(rnd, ['#6f9a52', '#5d8a4a', '#86a65a']),
    build(g) {
      const rnd = rng(9), c = [GREEN, [1.15, 1.2, 1.05]];
      for (const [x, y, z, r] of [[0, 0.8, 0.06, 0.54], [-0.38, 0.5, 0.12, 0.4], [0.4, 0.52, 0.08, 0.4], [0.06, 0.48, 0.34, 0.4], [-0.36, 0.44, -0.3, 0.33], [0.37, 0.42, -0.3, 0.33]]) g.foliage(x, y, z, r, r * 0.9, r, c, rnd, { leaves: 28, leaf: 0.15, sway: 0.02, seg: 10 });
      g.paint([0.03, 0.035, 0.03]); g.ball(0, 0.33, -0.22, 0.26, 0.34, 0.24, 10);          // the way in
      g.paint([0.95, 0.62, 0.55], L.GRAIN); for (const [x, a] of [[-0.12, 0.5], [0.13, -0.7], [0.03, 0.2]]) g.at(x, 0.0, -0.5, { rz: a, rx: 0.25 }, () => g.box(0, 0, 0, 0.014, 0.42, 0.014, 0, 'b'));
      const blooms = []; for (let i = 0; i < (g.simple ? 5 : 13); i++) { const a = rnd() * 6.283, s = Math.sin(a), h = 0.5 + rnd() * 0.55, r = (h > 0.8 ? 0.52 : 0.74) * (s < -0.5 ? 0.86 : 1), at = [Math.cos(a) * r, h, s * r]; if (blooms.some(b => Math.hypot(b[0] - at[0], b[1] - at[1], b[2] - at[2]) < 0.34)) continue; blooms.push(at); g.paint([2.3, 1.55, 2.6], L.FLAT, 0.02); g.ball(...at, 0.05, 0.045, 0.05, 5); }          // white blossom, never two side by side: they look like eyes
    },
    pose(o, open, shake) { o.scale.set(1 + open * 0.12 + Math.abs(shake) * 0.05, 1 - open * 0.1 + shake * 0.07, 1 + open * 0.12 + Math.abs(shake) * 0.05); o.rotation.x = shake * 0.1; o.rotation.z = shake * 0.13; },
  }],
  doghouse: [{                                    // strips of cloth against the wind
    at: [0, 0.665, -0.495], tint: PLAIN,
    build(g) { for (const [x, l, k] of [[-0.19, 0.4, 0.9], [-0.065, 0.45, 1], [0.065, 0.36, 0.92], [0.19, 0.42, 1.04]]) { const top = Math.abs(x) > 0.1 ? -0.075 : 0; g.paint(DEEP('#7d6a4e', k), L.FABRIC); g.box(x, -l + top, k * 0.012 - 0.012, 0.122, l, 0.008, 0, 't'); } },
    pose(o, open, shake, found = 0) { o.rotation.x = -0.12 - Math.max(open * 1.2, found * 0.45) + shake * 0.3; o.rotation.z = found * 0.06; },
  }],
};
