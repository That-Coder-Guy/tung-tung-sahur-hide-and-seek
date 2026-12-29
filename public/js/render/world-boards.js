// Planks that hiders nail across doors and windows: crooked, mismatched, on both faces of the wall. One instanced mesh for
// whole planks and posts, one for the halves of split planks. Each opening is laid out for what stands around it right now,
// so boards sit on a door frame, over the curtains of a window, or on posts where the wall beside it is gone. When they break they go one by one,
// nearest to the blow first, each with a crack and splinters of its own.
import * as THREE from '../../vendor/three.module.min.js';
import { BOARD, CELL, SILL_H, STOREY_H, WALL_H, WINDOW_TOP, clamp, rng } from '../shared/constants.js';
import { getOpenings } from '../shared/breakables.js';
import { LAYER } from './world-textures.js';
import { Geo } from './world-geo.js';

const FACE_PLANKS = 4, LANDING = 0.15, SETTLE = 1.2;        // per face; seconds a plank takes to hit the wall; seconds a hit shakes them
const LEN = 1.3, HIGH = 0.2, THICK = 0.045;                 // size of the modelled plank, instances are scaled from it
const EDGE = '#8d8279';                                     // darker sides set planks off from the wall behind them
const WOOD = ['#c08a5a', '#a2744f', '#8d6b50', '#cfa673', '#b0926d', '#b87a50', '#9c8468', '#a9a08e'];

/**
 * ruin = state of the house, wreck = see wreck.js (planks fly through it, and it knows which storeys can be seen; both may be missing).
 * set(boards, origin): digits per opening as in the snapshot, origin = { x, y, z } of the blow or null; settle(ruin, fresh) after every change of the ruin;
 * update(dt, building), building = [[opening, share], ...]; holds(door): that door cannot open.
 */
export function createBoards(level, material, { ruin, wreck = null, high = true }) {
  const A = level.size * level.size, { pieces } = ruin, ops = getOpenings(level).map(o => {
    const piece = pieces[o.piece], host = pieces[piece.host], out = host.sides[0] < 0 ? -1 : host.sides[1] < 0 ? 1 : 0, alongX = o.axis === 'x', ry = alongX ? (out > 0 ? Math.PI : 0) : out > 0 ? -Math.PI / 2 : Math.PI / 2;      // -z = outdoors
    const width = alongX ? piece.box.x1 - piece.box.x0 : piece.box.z1 - piece.box.z0, base = new THREE.Matrix4().makeRotationY(ry).setPosition(o.x, o.y, o.z), at = new THREE.Vector3(0, 0, 0.5).applyMatrix4(base);
    const curtain = o.kind === 'window' && out && level.rooms[level.roomId[Math.floor(at.x / CELL) + Math.floor(at.z / CELL) * level.size + o.storey * A]]?.kind !== 'shed', turned = new THREE.Vector3(1, 0, 0).transformDirection(base);
    return { ...o, host, width, curtain, faces: [base, base.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI))], ends: turned.x + turned.z > 0 ? [piece.c0 - 1, piece.c1] : [piece.c1, piece.c0 - 1], rows: [piece.r0, piece.r1],
      left: 0, busy: false, shown: new Float32Array(FACE_PLANKS), hit: Infinity, hold: '', planks: [], posts: [] };
  });
  const cap = Math.max(1, ops.length), meshes = [[plankGeometry(high), cap * (FACE_PLANKS * 2 + 4)], [halfGeometry(high), cap * 4 * Math.max(1, Math.min(FACE_PLANKS, BOARD.hp) - 1)]].map(([geometry, count]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = high;
    return mesh;
  });
  const group = new THREE.Group(); group.name = 'boards'; group.add(...meshes);
  const m = new THREE.Matrix4(), slant = new THREE.Matrix4(), v = new THREE.Vector3();
  const falling = []; let dirty = false, started = false, healing = false, seen = '';

  /** Where the planks go, in the frame of their face: x along the wall, z = distance of the plank's back from its middle. */
  function layout(o) {
    const gone = ruin.isGone(o.piece), dead = ruin.dead[o.host.id], post = o.ends.map(c => { let n = 0; for (let r = o.rows[0]; r < o.rows[1]; r++) if (c >= 0 && c < o.host.cols && dead[c] >> r & 1) n++; return n * 2 > o.rows[1] - o.rows[0]; });      // no wall left to nail them to
    const hold = `${gone} ${post}`;
    if (hold === o.hold) return;
    o.hold = hold;
    const rnd = rng(level.seed * 31 + o.index * 977 + 5), leaf = o.kind === 'door' && !gone;
    const door = o.kind === 'door', [y0, y1] = door && gone ? [0.3, 1.95] : leaf ? [0.5, 1.88] : [SILL_H + 0.16, WINDOW_TOP - 0.1];       // lowest and highest plank
    o.planks = []; o.posts = [];
    o.faces.forEach((_, f) => {
      const back = f === 0 && o.curtain ? 0.385 : 0.3, ends = f ? [post[1], post[0]] : post;
      const reach = () => 0.12 + rnd() * 0.1, color = () => { const k = 0.8 + rnd() * 0.3; return new THREE.Color(WOOD[Math.floor(rnd() * WOOD.length)]).multiplyScalar(k); };
      for (let i = 0; i < FACE_PLANKS; i++) {
        const a = -o.width / 2 - (ends[0] ? 0.01 : reach()), b = o.width / 2 + (ends[1] ? 0.01 : reach()), diagonal = leaf && i === FACE_PLANKS - 1;
        // boards of one face fill the gaps of the other, unless a door leaf closes them anyway
        const y = y0 + (y1 - y0) * (leaf ? i / 2 : (2 * i + f) / 7) + (leaf ? (rnd() - 0.5) * 0.16 : 0);
        const plank = { f, i, x: (a + b) / 2, y, z: back + i * 0.004, len: b - a, h: leaf ? 0.17 + rnd() * 0.08 : 0.21 + rnd() * 0.05, tilt: (rnd() - 0.5) * (leaf ? 0.24 : 0.13), slant: (rnd() - 0.5) * 0.5, color: color(), side: rnd() < 0.5 ? 1 : -1, loose: rnd() - 0.5 };
        if (diagonal) Object.assign(plank, { x: 0, y: (y0 + y1) / 2, z: back + 0.056, len: 1.62 + rnd() * 0.15, h: 0.19, tilt: plank.side * (0.88 + rnd() * 0.1) });
        o.planks.push(plank);
      }
      ends.forEach((on, e) => {
        if (on) o.posts.push({ f, i: 0, x: (e ? 1 : -1) * (o.width / 2 - 0.05), y: WALL_H / 2, z: back - 0.095, len: WALL_H - 0.02, h: 0.11, tilt: Math.PI / 2, slant: 0, color: color(), thick: 2.1 });
      });
    });
    dirty = true;
  }
  /** One plank per face gives way with every hit, the last one (the cross plank of a door) holds to the end. */
  const splitsAt = (left, p) => left > 0 && p.i < FACE_PLANKS - 1 && FACE_PLANKS - 2 - p.i < BOARD.hp - left, splits = (o, p) => splitsAt(o.left, p);

  function put(kind, o, p, dx, dy, dz, tilt, len) {
    const mesh = meshes[kind], n = mesh.count++;
    m.makeRotationZ(tilt).setPosition(p.x + dx, p.y + dy, p.z + dz);
    slant.set(len, p.slant * p.h / HIGH * (kind ? 0 : 1), 0, 0, 0, p.h / HIGH, 0, 0, 0, 0, p.thick ?? 1, 0, 0, 0, 0, 1);
    mesh.setMatrixAt(n, m.multiply(slant).premultiply(o.faces[p.f])); p.color.toArray(mesh.instanceColor.array, n * 3);
  }
  function draw() {
    for (const mesh of meshes) mesh.count = 0;
    for (const o of ops) {
      if (wreck && !wreck.shows(o.storey)) continue;
      const late = o.planks.some(p => p.late); if (!o.left && !late && !o.busy && !o.shown.some(Boolean)) continue;
      const k = o.hit < SETTLE ? Math.exp(-6 * o.hit) : 0, shake = k && k * Math.sin(o.hit * 55), swing = k ? 1 - k * Math.cos(o.hit * 13) : 1, hurt = o.left && o.left < BOARD.hp ? 1 : 0;
      for (const p of o.posts) if (o.shown[0]) put(0, o, p, 0, 0, 0, p.tilt, p.len / LEN);
      for (const p of o.planks) {
        const off = p.late ? 0 : 1 - o.shown[p.i], tilt = p.tilt + off * p.side * 0.5 + (p.loose * 0.16 * swing + shake * p.side * 0.04) * hurt, dz = off * off * 0.45 + Math.abs(shake) * 0.03;
        if (off === 1 && !p.late) continue;
        if (p.late || !splits(o, p)) { put(0, o, p, 0, off * 0.2, dz, tilt, p.len / LEN); continue; }
        // one half swings down on its nails, the stump of the other stays up
        const c = Math.cos(tilt) * (p.len / 2 - 0.06), s = Math.sin(tilt) * (p.len / 2 - 0.06), size = p.len / LEN;
        const [up, down] = p.side > 0 ? [0, Math.PI] : [Math.PI, 0], sign = p.side > 0 ? 1 : -1;
        put(1, o, p, -c * sign, -s * sign, dz, tilt + up + p.loose * 0.2, size * 0.72);
        put(1, o, p, c * sign, s * sign, dz + 0.062, tilt + down + sign * (1.02 + p.loose * 0.3) * swing, size * 0.92);
      }
    }
    for (const mesh of meshes) { mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; }
  }
  /** Planks come off: thrown by a blow from origin one after the other, or dropped where they hung. half = one end stays on its nails. */
  function shed(o, planks, origin, half) {
    const list = planks.map(p => { v.set(p.x, p.y, p.z).applyMatrix4(o.faces[p.f]); return [origin ? Math.hypot(v.x - origin.x, v.y - (origin.y ?? o.y) - 0.9, v.z - origin.z) : 0, p]; }).sort((a, b) => a[0] - b[0]);
    list.forEach(([d, p], i) => { p.late = true; falling.push({ o, p, half, origin, t: origin ? Math.max(0, list[0][0] - 2.6) / 12 + (i ? 0.03 + i * 0.042 : 0) : 0 }); });      // the wave needs a moment to get here
    dirty = true;
  }
  function fall({ o, p, half, origin }) {
    p.late = false; dirty = true; if (!o.planks.some(q => q.late) && !o.left) layout(o); if (!wreck) return; m.makeRotationZ(p.tilt).setPosition(p.x, p.y, p.z).premultiply(o.faces[p.f]);
    wreck.plank(m, { len: p.len, h: p.h, thick: THICK * (p.thick ?? 1), color: p.color.toArray(), half }, origin && { x: o.x - origin.x, z: o.z - origin.z });
  }
  ops.forEach(layout);
  return {
    group,
    /** Is this door held shut by boards, or about to be? */
    holds: door => ops.some(o => (o.left || o.busy) && o.kind === 'door' && o.door === door),
    /** The ruin has changed: find new hold for the boards. fresh = a new round, boards that come or go in the same frame do so in silence. */
    settle(next = ruin, fresh = false) { ruin = next; healing ||= fresh; ops.forEach(o => { if (!o.planks.some(p => p.late)) layout(o); }); },
    /** silent: a new round or a late joiner, whatever comes or goes does so without a crash. */
    set(next, origin, silent = false) {
      silent ||= !started || healing; started = true;
      for (const o of ops) {
        const left = +(next[o.index] ?? 0), was = o.left; if (left === was) continue;
        const torn = left < was ? o.planks.filter(p => o.shown[p.i] && !(was < BOARD.hp && splitsAt(was, p)) && (!left || splitsAt(left, p))) : [], stumps = left < was && !left ? o.planks.filter(p => o.shown[p.i] && was < BOARD.hp && splitsAt(was, p)) : [];
        o.left = left; dirty = true;
        if (silent) { o.shown.fill(left ? 1 : 0); o.hit = Infinity; continue; }
        if (left > was) { o.hit = Infinity; continue; }
        if (left) o.hit = 0; else o.shown.fill(0);
        shed(o, torn, origin, left > 0); shed(o, stumps, origin, true); if (!left && o.posts.length) o.hold = '';
      }
    },
    /** building = [[opening, share], ...]: that much of the planks is up right now, whether someone nails or pries. */
    update(dt, building = []) {
      healing = false; let n = high ? 6 : 3; for (let i = 0; i < falling.length; i++) { const q = falling[i]; q.t -= dt; if (q.t > 0 || n-- <= 0) continue; falling.splice(i--, 1); fall(q); }
      if (wreck) { let key = ''; for (let k = 0; k < level.storeys; k++) key += wreck.shows(k) ? 1 : 0; if (key !== seen) { seen = key; dirty = true; } }
      for (const o of ops) {
        let share;
        for (const b of building) if (b[0] === o.index) share = b[1];
        const target = share === undefined ? (o.left ? FACE_PLANKS : 0) : clamp(Math.floor((share - 0.15) * FACE_PLANKS / 0.8), 0, FACE_PLANKS);
        o.busy = share !== undefined;
        for (let i = 0, free = true; i < FACE_PLANKS; i++) {       // one after the other
          if (i >= target) { if (o.shown[i]) { o.shown[i] = 0; dirty = true; shed(o, o.planks.filter(p => p.i === i), null); } continue; }
          if (free && o.shown[i] < 1) { o.shown[i] = Math.min(1, o.shown[i] + dt / LANDING); dirty = true; }
          free = o.shown[i] === 1;
        }
        if (o.hit < SETTLE) { o.hit += dt; dirty = true; }
      }
      if (dirty) { draw(); dirty = false; }
    },
    dispose() { for (const mesh of meshes) { mesh.geometry.dispose(); mesh.dispose(); } },
  };
}

/** Nail heads on the outer face, two at each given x. */
function nails(g, high, xs) {
  g.paint('#737985');
  for (const x of xs) for (const y of [-0.05, 0.052]) g.at(x + y * 0.3, y, THICK, { rx: Math.PI / 2 }, () => {
    if (high) g.lathe(0, 0, 0, [[0.015, 0], [0.012, 0.009]], 6, { capEnd: true }); else { const r = 0.013; g.quad([-r, 0.004, r], [r, 0.004, r], [r, 0.004, -r], [-r, 0.004, -r]); }
  });
}
function plankGeometry(high) {
  const g = new Geo(256, !high);
  g.paint('#ffffff', LAYER.GRAIN); g.box(0, -HIGH / 2, THICK / 2, LEN, HIGH, THICK, 0, 'lrbt');
  g.paint(EDGE, LAYER.GRAIN); g.box(0, -HIGH / 2, THICK / 2, LEN, HIGH, THICK, 0, 'fk');
  nails(g, high, [-LEN / 2 + 0.06, LEN / 2 - 0.06]);
  return g.build();
}
/** Half a plank: nailed at the origin, runs along +x and ends in splinters. */
function halfGeometry(high) {
  const g = new Geo(256, !high), edge = [[-0.06, -0.1], [0.5, -0.1], [0.68, -0.07], [0.53, -0.035], [0.77, 0.005], [0.55, 0.04], [0.63, 0.075], [0.46, 0.1], [-0.06, 0.1]];
  g.paint('#ffffff', LAYER.GRAIN);
  for (const [z, s] of [[THICK, 1], [0, -1]]) {
    const c = g.vert(0.2, 0, z, 0, 0, s, 0, 0.2), first = edge.map(([x, y]) => g.vert(x, y, z, 0, 0, s, y, x));
    first.forEach((a, i) => { const b = first[(i + 1) % edge.length]; g.tri(c, s > 0 ? a : b, s > 0 ? b : a); });
  }
  edge.forEach(([x, y], i) => {
    const [u, w] = edge[(i + 1) % edge.length];
    g.paint(i && i < 7 ? '#ffe9c4' : EDGE, LAYER.GRAIN); g.quad([x, y, 0], [u, w, 0], [u, w, THICK], [x, y, THICK]);
  });
  nails(g, high, [0]);
  return g.build();
}
