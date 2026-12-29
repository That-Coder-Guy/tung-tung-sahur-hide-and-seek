// Puts all furniture, yard things and hiding places of a level into the world. The models are in props-home.js, props-yard.js and
// props-spots.js, each written in local space at rot 0: front = -Z, back (wall side) = +Z, y = 0 on the ground, inside the footprint of
// its PROPS entry. Fixed parts go to the shared static builder; moving parts (doors, lids, blanket, flap ...) are built once per kind and
// drawn as instanced meshes: pose(o, open 0..1, shake -1..1 wobble, found 0..1 = has been searched) sets the local transform of a part on a dummy Object3D that starts
// reset at `at`; wide(style) makes it narrower on some. Their geometry is tinted per instance, so tintable surfaces are painted near-white. thin = made of leaves or cloth.
import * as THREE from '../../vendor/three.module.min.js';
import { rng, PROPS } from '../shared/constants.js';
import { Geo } from './world-geo.js';
import { roomStyle, around } from './props-kit.js';
import { HOME_MODELS } from './props-home.js';
import { YARD_MODELS, lampHue } from './props-yard.js';
import { SPOT_MODELS, SPOT_MOVERS as MOVERS } from './props-spots.js';
import { createSpotGlow } from './spot-glow.js';
import { closedKit } from './open-boxes.js';

const MODELS = { ...SPOT_MODELS, ...HOME_MODELS, ...YARD_MODELS };
const SHAKE = { soft: { time: 0.7, amp: 0.45 }, strong: { time: 1.0, amp: 1.0 } };

/**
 * Builds every prop of the level. Static geometry goes into g (lit surfaces) and glow (emissive). Only what stands
 * outdoors throws a shadow: indoors the roof keeps the moon out and the light grid darkens the feet of things.
 * time drives the light round the hiding places, which is brightest near focus = { x, y, z }.
 * Returns { group, cull(visible), update(dt, focus), shake(spotId, strong), open(spotId, bool), setBroken(propId, bool), dispose }.
 */
export function buildProps(level, { g, glow, halo, tags, material, leafy, shadows, time, boxes = null, sag = null }) {
  const group = new THREE.Group(), kinds = new Map(), bySpot = new Map(), byProp = new Map(), spots = [], styles = new Map();
  for (const p of level.props) {
    const rnd = rng(level.seed * 31 + p.id * 977 + 5), cell = Math.floor(p.x / 0.5) + Math.floor(p.z / 0.5) * level.size + p.storey * level.size ** 2, space = level.roomId[cell] ?? -1, room = level.rooms[space]?.kind;
    if (!styles.has(space)) styles.set(space, roomStyle(level, space)); const style = styles.get(space);
    const base = new THREE.Matrix4().makeRotationY(p.rot * Math.PI / 2).setPosition(p.x, p.y, p.z);
    const put = (x, y, z, size, color) => { const v = new THREE.Vector3(x, y, z).applyMatrix4(base); halo(v.x, v.y, v.z, size, color); };
    const loose = p.storey && tags.prop[p.id] < 0, { w, d } = PROPS[p.type], turn = p.rot & 1;                      // a rug is no piece that breaks: it goes with the floor it lies on
    tags.use(loose ? tags.any([[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => tags.slabPoint(p.x + a * 0.35 * (turn ? d : w), p.z + b * 0.35 * (turn ? w : d), p.storey))) : tags.tag(tags.prop[p.id])); g.stuff = true;
    for (const b of [g, glow]) { b.storey = p.storey; b.space = space; b.stack.push(b.m); b.m = base; }
    g.cast = !room && p.type !== 'flowers';
    MODELS[p.type](g, { rnd, room, style, glow, halo: put, outdoor: !room, hue: lampHue(p.id), ...around(level, p), ...(boxes?.kit(p, g, space) ?? closedKit(g)) });
    for (const b of [g, glow]) b.m = b.stack.pop();
    g.cast = true; g.stuff = false;
    (MOVERS[p.type] ?? []).forEach((part, i) => {
      const key = p.type + i;
      if (!kinds.has(key)) kinds.set(key, { part, items: [], outdoor: false, stale: true });
      const state = bySpot.get(p.spot) ?? { base, open: 0, target: 0, found: 0, dig: 0, shakeT: 0, shake: SHAKE.soft, moving: true, broken: false, shown: true, space, outdoor: !room, x: p.x, y: p.y + 0.8, z: p.z, slots: [], spot: -1 };
      if (p.spot >= 0) bySpot.set(p.spot, state);
      byProp.set(p.id, state);
      const kind = kinds.get(key); if (!room) kind.outdoor = true;
      const item = { kind, state, tint: new THREE.Color(part.tint(rnd, style)), at: new THREE.Matrix4(), wide: part.wide?.(style) ?? 1 }; kind.items.push(item); state.slots.push(item);
      if (!i && p.spot >= 0) { state.spot = spots.length; spots.push({ x: p.x, y: p.y, z: p.z, ry: p.rot * Math.PI / 2, w: PROPS[p.type].w, d: PROPS[p.type].d }); }
    });
  }
  tags.use(0); for (const b of [g, glow]) { b.storey = 0; b.space = -1; }
  const dummy = new THREE.Object3D(), m = new THREE.Matrix4(), states = new Set();
  for (const [name, kind] of kinds) {
    const b = new Geo(1024, g.simple); kind.part.build(b);
    kind.mesh = new THREE.InstancedMesh(b.build(), kind.part.thin ? leafy : material, kind.items.length);
    kind.mesh.name = name; kind.mesh.castShadow = shadows && kind.outdoor; kind.mesh.receiveShadow = shadows; kind.mesh.frustumCulled = false;
    kind.items.forEach((it, i) => { kind.mesh.setColorAt(i, it.tint); states.add(it.state); });
    group.add(kind.mesh);
  }
  const lights = spots.length && time ? createSpotGlow(spots, time, sag) : null;
  if (lights) group.add(lights.mesh);
  const light = s => { if (s.spot >= 0) lights?.show(s.spot, s.shown && !s.broken); }, place = s => {
    const k = s.shakeT > 0 ? s.shakeT / s.shake.time : 0, wobble = (k ? Math.sin((1 - k) * s.shake.time * 38) * k * s.shake.amp : 0) + (s.dig ? s.dig * 0.7 * Math.sin(s.beat = (s.beat ?? 0) + 0.7) : 0), open = s.open * s.open * (3 - 2 * s.open);
    for (const { kind, at, wide } of s.slots) {
      dummy.position.set(...kind.part.at); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      kind.part.pose(dummy, open, wobble, s.found); dummy.scale.x *= wide; dummy.updateMatrix();
      at.copy(m.multiplyMatrices(s.base, dummy.matrix)); kind.stale = true;
    }
  };
  const fill = () => {
    for (const { mesh, items, stale } of kinds.values()) if (stale) {
      let n = 0; for (const it of items) if (it.state.shown && !it.state.broken) { mesh.setMatrixAt(n, it.at); mesh.setColorAt(n++, it.tint); }
      mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    }
    for (const k of kinds.values()) k.stale = false;
  };
  return {
    group,
    /** Only what stands in a visible room, visible(space), and in the picture, near(x, y, z, radius), is drawn. */
    cull(visible, near) {
      for (const s of states) { const on = shadows && s.outdoor || visible(s.space) && near(s.x, s.y, s.z, 1.5); if (on !== s.shown) { s.shown = on; light(s); for (const it of s.slots) it.kind.stale = true; if (!s.moving) place(s); } }
      fill();
    },
    update(dt, focus) {
      if (focus) lights?.look(focus);
      for (const s of states) {
        if (!s.moving) continue;
        s.shakeT = Math.max(0, s.shakeT - dt);
        const d = s.target - s.open, v = dt * 4.5; s.open = Math.abs(d) <= v ? s.target : s.open + Math.sign(d) * v;
        place(s); s.moving = s.shakeT > 0 || s.open !== s.target || s.dig > 0;
      }
      fill();
    },
    shake(id, strong) { const s = bySpot.get(id); if (s) { s.shake = strong ? SHAKE.strong : SHAKE.soft; s.shakeT = s.shake.time; s.moving = true; } },
    open(id, on) { const s = bySpot.get(id); if (s) { s.target = on ? 1 : 0; s.moving = true; } },
    /** A hiding place is being searched (dig 0..1) or has been (found 0..1). */
    search(id, found, dig) { const s = byProp.get(id); if (s) { s.found = found; s.dig = dig; s.moving = true; } },
    /** Show or remove the moving parts of a prop. */
    setBroken(id, on) { const s = byProp.get(id); if (s && s.broken !== on) { s.broken = on; s.moving = true; light(s); } },
    /** gone(x, y, z): is that bit of the floor broken? */
    ground(gone) { lights?.ground(gone); },
    dispose() { for (const k of kinds.values()) { k.mesh.geometry.dispose(); k.mesh.dispose(); } lights?.dispose(); },
  };
}
export const PROP_MODELS = Object.keys(MODELS);
/** Triangles per kind, for the budget: { body, leaves, glow, movers }. */
export function modelTriangles(simple) {
  return Object.fromEntries(PROP_MODELS.map(type => {
    const g = new Geo(4096, simple), glow = new Geo(1024, simple), rnd = rng(7); MODELS[type](g, { rnd, room: null, style: roomStyle({ seed: 7, rooms: [] }), glow, halo() {}, outdoor: true, hue: [1, 1, 1], ...closedKit(g) });
    let leaves = 0; for (let t = 0; t < g.ni / 3; t++) if (g.flags[t] & 2) leaves++;
    return [type, { body: g.ni / 3 - leaves, leaves, glow: glow.ni / 3, movers: (MOVERS[type] ?? []).map(p => { const b = new Geo(1024, simple); p.build(b); return b.ni / 3; }) }];
  }));
}
