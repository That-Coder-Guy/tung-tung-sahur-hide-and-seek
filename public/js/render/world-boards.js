// Planks that hiders nail across doors and windows: crooked, mismatched, on both faces of the wall. One instanced mesh for
// whole planks and posts, one for the halves of split planks. Each opening is laid out for what stands around it right now,
// so boards sit on a door frame, over the curtains of a window, on the torn edges of a hole, or on posts where even the wall is gone.
import * as THREE from '../../vendor/three.module.min.js';
import { BOARD, CELL, DOOR_H, SILL_H, STRUCT, WALL_H, WINDOW_TOP, clamp, rng } from '../shared/constants.js';
import { getOpenings } from '../shared/breakables.js';
import { LAYER } from './world-textures.js';
import { Geo } from './world-geo.js';
import { outerSide } from './world-house.js';

const FACE_PLANKS = 4, LANDING = 0.15, SETTLE = 1.2;        // per face; seconds a plank takes to hit the wall; seconds a hit shakes them
const LEN = 1.3, HIGH = 0.2, THICK = 0.045;                 // size of the modelled plank, instances are scaled from it
const EDGE = '#8d8279';                                     // darker sides set planks off from the wall behind them
const WOOD = ['#c08a5a', '#a2744f', '#8d6b50', '#cfa673', '#b0926d', '#b87a50', '#7d9c98', '#a9a08e'];

export function createBoards(level, survey, damage, material, debris, high) {
  const ops = getOpenings(level).map(o => {
    const out = outerSide(survey, o), alongX = o.axis === 'x', ry = alongX ? (out > 0 ? Math.PI : 0) : out > 0 ? -Math.PI / 2 : Math.PI / 2;      // -z = outdoors
    const width = alongX ? o.box.x1 - o.box.x0 : o.box.z1 - o.box.z0, base = new THREE.Matrix4().makeRotationY(ry).setPosition(o.x, 0, o.z), at = new THREE.Vector3();
    const cell = x => { at.set(x, 0, 0).applyMatrix4(base); return Math.floor(at.x / CELL) + Math.floor(at.z / CELL) * level.size; };
    at.set(0, 0, 0.5).applyMatrix4(base);
    const curtain = o.kind === 'window' && out && level.rooms[level.roomId[Math.floor(at.x / CELL) + Math.floor(at.z / CELL) * level.size]]?.kind !== 'shed';
    return { ...o, width, curtain, faces: [base, base.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI))], beside: [-1, 1].map(s => cell(s * (width / 2 + 0.1))),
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
  let dirty = false, started = false, healing = false;

  /** Where the planks go, in the frame of their face: x along the wall, z = distance of the plank's back from its middle. */
  function layout(o) {
    const gone = damage.isBroken(o.piece), post = o.beside.map(c => gone && (level.struct[c] !== STRUCT.WALL || damage.gone(c)));       // no wall left to nail them to
    const hold = `${gone} ${post}`;
    if (hold === o.hold) return;
    o.hold = hold;
    const rnd = rng(level.seed * 31 + o.index * 977 + 5), leaf = o.kind === 'door' && !gone;
    const [y0, y1] = gone ? [0.28, WALL_H - 0.28] : leaf ? [0.5, 1.88] : [SILL_H + 0.16, WINDOW_TOP - 0.1];       // lowest and highest plank
    o.planks = []; o.posts = [];
    o.faces.forEach((_, f) => {
      const back = gone ? 0.257 : f === 0 && o.curtain ? 0.385 : 0.3, ends = f ? [post[1], post[0]] : post;
      const reach = () => 0.12 + rnd() * 0.1, color = () => { const k = 0.8 + rnd() * 0.3; return new THREE.Color(WOOD[Math.floor(rnd() * WOOD.length)]).multiplyScalar(k); };
      for (let i = 0; i < FACE_PLANKS; i++) {
        const a = -o.width / 2 - (ends[0] ? 0.01 : reach()), b = o.width / 2 + (ends[1] ? 0.01 : reach()), diagonal = leaf && i === FACE_PLANKS - 1;
        // boards of one face fill the gaps of the other, unless a door leaf closes them anyway
        const y = y0 + (y1 - y0) * (leaf ? i / 2 : (2 * i + f) / 7) + (leaf ? (rnd() - 0.5) * 0.16 : 0);
        const plank = { f, i, x: (a + b) / 2, y, z: back + i * 0.004, len: b - a, h: gone ? 0.36 + rnd() * 0.06 : leaf ? 0.17 + rnd() * 0.08 : 0.21 + rnd() * 0.05, tilt: (rnd() - 0.5) * (leaf ? 0.24 : 0.13), slant: (rnd() - 0.5) * 0.5, color: color(), side: rnd() < 0.5 ? 1 : -1, loose: rnd() - 0.5 };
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
  const splits = (o, p) => o.left > 0 && p.i < FACE_PLANKS - 1 && FACE_PLANKS - 2 - p.i < BOARD.hp - o.left;

  function put(kind, o, p, dx, dy, dz, tilt, len) {
    const mesh = meshes[kind], n = mesh.count++;
    m.makeRotationZ(tilt).setPosition(p.x + dx, p.y + dy, p.z + dz);
    slant.set(len, p.slant * p.h / HIGH * (kind ? 0 : 1), 0, 0, 0, p.h / HIGH, 0, 0, 0, 0, p.thick ?? 1, 0, 0, 0, 0, 1);
    mesh.setMatrixAt(n, m.multiply(slant).premultiply(o.faces[p.f])); p.color.toArray(mesh.instanceColor.array, n * 3);
  }
  function draw() {
    for (const mesh of meshes) mesh.count = 0;
    for (const o of ops) {
      const k = o.hit < SETTLE ? Math.exp(-6 * o.hit) : 0, shake = k && k * Math.sin(o.hit * 55), swing = k ? 1 - k * Math.cos(o.hit * 13) : 1, hurt = o.left && o.left < BOARD.hp ? 1 : 0;
      for (const p of o.posts) if (o.shown[0]) put(0, o, p, 0, 0, 0, p.tilt, p.len / LEN);
      for (const p of o.planks) {
        const off = 1 - o.shown[p.i], tilt = p.tilt + off * p.side * 0.5 + (p.loose * 0.16 * swing + shake * p.side * 0.04) * hurt, dz = off * off * 0.45 + Math.abs(shake) * 0.03;
        if (off === 1) continue;
        if (!splits(o, p)) { put(0, o, p, 0, off * 0.2, dz, tilt, p.len / LEN); continue; }
        // one half swings down on its nails, the stump of the other stays up
        const c = Math.cos(tilt) * (p.len / 2 - 0.06), s = Math.sin(tilt) * (p.len / 2 - 0.06), size = p.len / LEN;
        const [up, down] = p.side > 0 ? [0, Math.PI] : [Math.PI, 0], sign = p.side > 0 ? 1 : -1;
        put(1, o, p, -c * sign, -s * sign, dz, tilt + up + p.loose * 0.2, size * 0.72);
        put(1, o, p, c * sign, s * sign, dz + 0.062, tilt + down + sign * (1.02 + p.loose * 0.3) * swing, size * 0.92);
      }
    }
    for (const mesh of meshes) { mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; }
  }
  /** Turns planks into debris: flung away from origin in pieces (or just their splinters), or dropped where they hung. */
  const shed = (o, planks, origin, splinters) => planks.forEach(p =>
    debris.plank(o.index * 8 + p.f * 4 + p.i, v.set(p.x, p.y, p.z).applyMatrix4(o.faces[p.f]), o.axis, p, origin && { x: o.x - origin.x, z: o.z - origin.z }, splinters));
  ops.forEach(layout);
  return {
    group,
    /** Is this door held shut by boards, or about to be? */
    holds: door => ops.some(o => (o.left || o.busy) && damage.door[door] === o.piece),
    /** Damage changed: find new hold for the boards. healed = a new round, whatever goes now goes without a crash. */
    settle(healed) { ops.forEach(layout); healing ||= healed; },
    /** Returns jobs that throw the debris, so that a shock wave can spread them over frames. */
    set(next, origin) {
      const jobs = [], silent = !started || healing;
      started = true;
      for (const o of ops) {
        const left = next[o.index] ?? 0, was = o.left;
        if (left === was) continue;
        o.left = left; dirty = true;
        if (silent) { o.shown.fill(left ? 1 : 0); o.hit = Infinity; continue; }
        if (left > was) { o.hit = Infinity; continue; }
        const torn = o.planks.filter(p => o.shown[p.i] && (!left || splits(o, p)));
        if (left) o.hit = 0; else o.shown.fill(0);
        jobs.push(() => shed(o, torn, origin, left > 0));
      }
      return jobs;
    },
    /** building = [[opening, share], ...]: that much of the planks is up right now, whether someone nails or pries. */
    update(dt, building = []) {
      healing = false;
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
