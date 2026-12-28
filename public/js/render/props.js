// Puts all furniture, yard things and hiding places of a level into the world. The models are in props-home.js, props-yard.js and
// props-spots.js, each written in local space at rot 0: front = -Z, back (wall side) = +Z, y = 0 on the ground, inside the footprint of
// its PROPS entry. Fixed parts go to the shared static builder; moving parts (doors, lids, blanket, flap ...) are built once per kind and
// drawn as instanced meshes: pose(o, open 0..1, shake -1..1 wobble) sets the local transform of a part on a dummy Object3D that starts
// reset at `at`. Their geometry is tinted per instance, so tintable surfaces are painted near-white. thin = made of leaves or cloth.
import * as THREE from '../../vendor/three.module.min.js';
import { rng } from '../shared/constants.js';
import { Geo } from './world-geo.js';
import { FURNITURE } from './world-look.js';
import { pick } from './props-kit.js';
import { HOME_MODELS } from './props-home.js';
import { YARD_MODELS, lampHue } from './props-yard.js';
import { SPOT_MODELS, SPOT_MOVERS as MOVERS, SPOT_TONES, SPOT_EYES } from './props-spots.js';
import { createEyes } from './eyes.js';

const MODELS = { ...SPOT_MODELS, ...HOME_MODELS, ...YARD_MODELS };
const SHAKE = { soft: { time: 0.7, amp: 0.45 }, strong: { time: 1.0, amp: 1.0 } };

/**
 * Builds every prop of the level. Static geometry goes into g (lit surfaces) and glow (emissive). Only what stands
 * outdoors throws a shadow: indoors the roof keeps the moon out and the light grid darkens the feet of things.
 * lightGrid and time are for the eyes of the hiding places, which follow focus = { x, z }.
 * Returns { group, update(dt, focus), shake(spotId, strong), open(spotId, bool), setBroken(propId, bool), dispose }.
 */
export function buildProps(level, { g, glow, halo, damage, material, leafy, shadows, lightGrid, time }) {
  const group = new THREE.Group(), kinds = new Map(), bySpot = new Map(), byProp = new Map(), eyes = [];
  for (const p of level.props) {
    const rnd = rng(level.seed * 31 + p.id * 977 + 5), cell = Math.floor(p.x / 0.5) + Math.floor(p.z / 0.5) * level.size, room = level.rooms[level.roomId[cell]]?.kind;
    const colors = FURNITURE[room ?? 'yard'] ?? FURNITURE.hall, tint = pick(rnd, SPOT_TONES[p.type] ?? colors);
    const base = new THREE.Matrix4().makeRotationY(p.rot * Math.PI / 2).setPosition(p.x, 0, p.z);
    const put = (x, y, z, size, color) => { const v = new THREE.Vector3(x, y, z).applyMatrix4(base); halo(v.x, v.y, v.z, size, color); };
    damage.use(damage.tag(damage.prop[p.id]));
    for (const b of [g, glow]) { b.stack.push(b.m); b.m = base; }
    g.cast = !room && p.type !== 'flowers';
    MODELS[p.type](g, { rnd, room, tone: tint, colors, glow, halo: put, outdoor: !room, hue: lampHue(p.id) });
    for (const b of [g, glow]) b.m = b.stack.pop();
    g.cast = true;
    (MOVERS[p.type] ?? []).forEach((part, i) => {
      const key = p.type + i;
      if (!kinds.has(key)) kinds.set(key, { part, items: [], outdoor: !room });
      const state = bySpot.get(p.spot) ?? { base, open: 0, target: 0, shakeT: 0, shake: SHAKE.soft, moving: true, broken: false, slots: [], eyes: [] };
      if (p.spot >= 0) bySpot.set(p.spot, state);
      byProp.set(p.id, state);
      const kind = kinds.get(key);
      state.slots.push({ kind, index: kind.items.length });
      kind.items.push({ state, tint: part.tint ? part.tint(rnd) : tint });
      if (!i && p.spot >= 0) for (const e of SPOT_EYES[p.type]) { state.eyes.push([eyes.length, e.part ?? -1]); eyes.push({ ...e, phase: (p.id * 7.31) % 97, skin: e.tone ? tint : e.skin }); }
    });
  }
  damage.use(0);
  const dummy = new THREE.Object3D(), m = new THREE.Matrix4(), states = new Set();
  for (const kind of kinds.values()) {
    const b = new Geo(1024, g.simple); kind.part.build(b);
    kind.mesh = new THREE.InstancedMesh(b.build(), kind.part.thin ? leafy : material, kind.items.length);
    kind.mesh.castShadow = shadows && kind.outdoor; kind.mesh.receiveShadow = shadows; kind.mesh.frustumCulled = false;
    kind.items.forEach((it, i) => { kind.mesh.setColorAt(i, new THREE.Color(it.tint)); states.add(it.state); });
    group.add(kind.mesh);
  }
  const watch = eyes.length && lightGrid ? createEyes(eyes, { lightGrid, time, simple: g.simple }) : null;
  if (watch) group.add(watch.mesh);
  const parts = [], place = s => {
    const k = s.shakeT > 0 ? s.shakeT / s.shake.time : 0, wobble = k ? Math.sin((1 - k) * s.shake.time * 38) * k * s.shake.amp : 0, open = s.open * s.open * (3 - 2 * s.open);
    for (const [i, { kind, index }] of s.slots.entries()) {
      dummy.position.set(...kind.part.at); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      kind.part.pose(dummy, open, wobble); if (s.broken) dummy.scale.setScalar(0); dummy.updateMatrix();
      kind.mesh.setMatrixAt(index, m.multiplyMatrices(s.base, dummy.matrix)); kind.mesh.instanceMatrix.needsUpdate = true;
      (parts[i] ??= new THREE.Matrix4()).copy(m);
    }
    for (const [i, part] of s.eyes) watch?.set(i, s.broken ? null : part < 0 ? s.base : parts[part], Math.abs(wobble));
  };
  return {
    group,
    update(dt, focus) {
      if (focus) watch?.look(focus);
      for (const s of states) {
        if (!s.moving) continue;
        s.shakeT = Math.max(0, s.shakeT - dt);
        const d = s.target - s.open, v = dt * 4.5; s.open = Math.abs(d) <= v ? s.target : s.open + Math.sign(d) * v;
        place(s); s.moving = s.shakeT > 0 || s.open !== s.target;
      }
    },
    shake(id, strong) { const s = bySpot.get(id); if (s) { s.shake = strong ? SHAKE.strong : SHAKE.soft; s.shakeT = s.shake.time; s.moving = true; } },
    open(id, on) { const s = bySpot.get(id); if (s) { s.target = on ? 1 : 0; s.moving = true; } },
    /** Show or remove the moving parts of a prop. */
    setBroken(id, on) { const s = byProp.get(id); if (s && s.broken !== on) { s.broken = on; s.moving = true; } },
    dispose() { for (const k of kinds.values()) { k.mesh.geometry.dispose(); k.mesh.dispose(); } watch?.dispose(); },
  };
}
export const PROP_MODELS = Object.keys(MODELS);
