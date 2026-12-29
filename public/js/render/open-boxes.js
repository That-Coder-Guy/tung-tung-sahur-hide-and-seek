// Furniture that has been searched: drawers hang out, doors stand open, the washing lies on the floor. One mesh and one draw call for the whole
// level, whatever is open. Every model says itself what moves and what comes to light, through the kit it gets as `o` (see kit()):
//   o.part(way, front, inside, spill)   front(g) belongs to the closed piece and moves out of its place; inside(g) comes along and is only seen
//                                then; so does spill(g), but it swells up out of way.from while the part opens (what would not fit in while shut)
//   o.away(way, front, spill)    front(g) goes away altogether when it opens, spill(g) takes its place
//   o.loot(way, fn)              lies about afterwards and was not there before; fn(g) draws it where it ends up, around the origin
//   o.shut(fn), o.bare(fn, from)   only there while it is closed; only there once it is open, at rest (from = it swells up out of there, else it is behind
//                                the closed front from the first touch on)
//   o.mess()                     dice for all of that (the model's own rnd must not be used in there)
// way: at = the point it turns about, by = how far it goes, turn = by how much [x, y, z], loose 0..1 = how much it rattles, late 0..1 = comes after
// the others; for loot also from = where it comes out, spin = how it tumbles, hop = height of its bow.
// While it is closed, all of this is drawn with the static house and costs nothing. The first touch takes the closed parts out of it (a tag, see
// world-tags.js) and draws the same triangles here, where they can move.
import * as THREE from '../../vendor/three.module.min.js';
import { PROPS, rng } from '../shared/constants.js';
import { propBox } from '../shared/level.js';
import { getBoxes } from '../shared/arms.js';
import { Geo, STRIDE } from './world-geo.js';

const OPEN_S = 0.55, SHUT_S = 0.3, LATE = 0.45;         // seconds from shut to open and back; share of that by which the last part is late
const REACH = 1.7, BARE = 7;                                     // metres round the middle of a piece in which all of this happens; on phones, how near the eye must be to see the small things in it
const ELSEWHERE = [[-0.2, 0], [0.2, 0], [0, 0.18], [-0.4, 0], [0.4, 0], [-0.2, 0.18], [0.2, 0.18], [-0.6, 0.1], [0.6, 0.1], [0, 0.4]];         // where else something may lie
const back = k => { const c = 1.9, q = k - 1; return 1 + (c + 1) * q * q * q + c * q * q; };          // shoots a little over its mark
const out = k => 1 - (1 - k) ** 3, clamp01 = v => Math.min(1, Math.max(0, v));

/** For whoever only needs the closed piece. */
export const closedKit = g => ({ part: (_way, front) => front?.(g), away: (_way, front) => front(g), loot() {}, bare() {}, shut: fn => fn(g), mess: () => 0.5, turned() {} });

/** opts: { tags, simple, material: the one of the static house }. Give every model its kit(), then call seal(). */
export function createOpenBoxes(level, { tags, simple = false, material }) {
  const k = new Geo(8192, simple), boxes = getBoxes(level).map(b => ({ ...b, parts: [], state: 0, open: 0, goal: 0, search: 0, dig: 0, shown: false, dirty: true, wasBroken: false, space: -1, tag: 0, phase: b.prop * 2.4 }));
  const byProp = new Map(boxes.map(b => [b.prop, b])), m = new THREE.Matrix4(), t = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  let mesh = null, rest = null, live = null, buffer = null, index = null, list = true, gone = () => false, clock = 0;

  /** The matrix of a part, u = 0 shut .. 1 open, shiver -1..1 on top while somebody digs. */
  function pose(part, u, shiver) {
    const { way, loot, size } = part, at = way.at ?? [0, 0, 0], turn = (loot ? way.spin : way.turn) ?? [0, 0, 0];
    if (loot) {
      const from = way.from ?? [at[0], at[1] + 0.3, at[2] + 0.4], v = 1 - u, s = Math.min(1, u * 4) || 1e-4;
      p.set(at[0] + (from[0] - at[0]) * v, at[1] + (from[1] - at[1]) * v + (way.hop ?? 0.25) * 4 * u * v, at[2] + (from[2] - at[2]) * v);
      m.compose(p, q.setFromEuler(e.set(turn[0] * v, turn[1] * v + (way.ry ?? 0), turn[2] * v)), one.setScalar(s));
    } else {
      const by = way.by ?? [0, 0, 0], loose = way.loose ?? 1, w = (u + shiver * loose) * (way.most ?? 1);
      p.set(at[0] + by[0] * w, at[1] + by[1] * u * (way.most ?? 1), at[2] + by[2] * w);
      m.compose(p, q.setFromEuler(e.set(turn[0] * w, turn[1] * w + shiver * loose * 0.05, turn[2] * w)), one.setScalar(1)).multiply(t.makeTranslation(-at[0], -at[1], -at[2]));
      if (size) { const s = Math.max(1e-4, size > 0 ? out(clamp01(u * 1.8)) : 1 - u), o = size > 0 && way.from || at; m.multiply(t.makeScale(s, s, s).setPosition(o[0] * (1 - s), o[1] * (1 - s), o[2] * (1 - s))); }
    }
    return m.premultiply(part.frame);
  }
  /** No door swings through a wall and no sock lies inside the next cupboard: what does not fit opens less far or lies elsewhere. */
  function settle(b, props) {
    const N = level.size, cell = (x, z) => level.roomId[Math.floor(x / 0.5) + Math.floor(z / 0.5) * N + b.storey * N * N] ?? -1, home = cell(b.x, b.z);
    const others = props.filter(o => o.id !== b.prop && o.storey === b.storey && Math.abs(o.x - b.x) < 4 && Math.abs(o.z - b.z) < 4 && Math.hypot(o.x - b.x, o.z - b.z) > 0.2);
    const bad = part => {
      pose(part, 1, 0); const E = m.elements; let n = 0;
      for (let v = part.v0 * STRIDE; v < part.v1 * STRIDE; v += STRIDE * 2) {
        let x = rest[v], y = rest[v + 1], z = rest[v + 2]; const X = E[0] * x + E[4] * y + E[8] * z + E[12], Z = E[2] * x + E[6] * y + E[10] * z + E[14]; y = E[1] * x + E[5] * y + E[9] * z + E[13] - b.y;
        const d = Math.hypot(b.x - X, b.z - Z) || 1, pull = Math.min(1, 0.07 / d); x = X + (b.x - X) * pull; z = Z + (b.z - Z) * pull;
        if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) continue;
        if (cell(x, z) !== home || others.some(o => y < o.h && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1)) n++;
      }
      return n;
    };
    for (const part of b.parts) {
      const { way } = part; if (part.size < 0 || !part.loot && !way.by && !way.turn) continue;
      let least = bad(part); if (!least) continue;
      if (part.loot) { const at = way.at ?? [0, 0, 0]; let best = at; for (const [x, z] of ELSEWHERE) { way.at = [at[0] + x, at[1], at[2] + z]; const n = bad(part); if (n < least) { least = n; best = way.at; if (!n) break; } } way.at = best; } else { let best = way.most ?? 1; for (const share of [0.8, 0.62, 0.45, 0.3, 0.15, 0.05]) if (share < best) { way.most = share; const n = bad(part); if (n < least) { least = n; best = share; if (!n) break; } } way.most = best; }
    }
  }
  function write(b) {
    b.dirty = false;
    const E = m.elements, dig = b.search > 0 ? b.dig : 0;
    b.parts.forEach((part, i) => {
      const late = (part.way.late ?? 0) * LATE, u0 = clamp01((b.open - late) / (1 - LATE)), u = u0 >= 1 || !u0 ? u0 : part.loot || b.goal < 1 ? out(u0) : back(u0);
      // one drawer after another is torn open a little and falls shut again
      const beat = clock * 7.5 + i * 2.1 + b.phase, shiver = dig * (1 - b.open) * (0.2 + 0.1 * dig) * Math.max(0, Math.sin(beat)) ** 2 * (0.75 + 0.25 * Math.sin(beat * 7));
      pose(part, u, shiver);
      for (let v = part.v0 * STRIDE; v < part.v1 * STRIDE; v += STRIDE) {
        const x = rest[v], y = rest[v + 1], z = rest[v + 2], a = rest[v + 3], c = rest[v + 4], d = rest[v + 5];
        live[v] = E[0] * x + E[4] * y + E[8] * z + E[12]; live[v + 1] = E[1] * x + E[5] * y + E[9] * z + E[13]; live[v + 2] = E[2] * x + E[6] * y + E[10] * z + E[14];
        live[v + 3] = E[0] * a + E[4] * c + E[8] * d; live[v + 4] = E[1] * a + E[5] * c + E[9] * d; live[v + 5] = E[2] * a + E[6] * c + E[10] * d;
      }
    });
    buffer.addUpdateRange(b.v0 * STRIDE, (b.v1 - b.v0) * STRIDE); buffer.needsUpdate = true;
  }
  /** Which boxes are drawn here has changed. */
  function relist() {
    list = false; let n = 0; const all = index.array;
    for (const b of boxes) if (b.state && b.shown && !gone(b)) for (const p of b.parts) if (!b.far || !(p.loot || p.size === 1)) for (let i = p.i0; i < p.i1; i++) all[n++] = k.idx[i];
    mesh.geometry.setDrawRange(0, n); mesh.visible = n > 0; if (n) { index.clearUpdateRanges(); index.addUpdateRange(0, n); index.needsUpdate = true; }
  }
  /** From the static house into this mesh and back. */
  function wake(b, on) {
    if (!!b.state === on) return;
    b.state = on ? 1 : 0; b.dirty = true; list = true; tags.force?.(b.tag, on); api.onSwap?.(b);
  }

  const api = {
    boxes, mesh: null,
    /** Called with a box when the static house has to look again at what is closed in it. */
    onSwap: null,
    /** onMove(box, open 0..1, shiver 0..1): for what moves on a hiding place. */
    onMove: null,
    /** What the model of a prop gets on top of its options, or the closed kit if it is no container. g = the static builder, whose matrix is where the prop stands. */
    kit(prop, g, space) {
      const b = byProp.get(prop.id); if (!b) return closedKit(g);
      b.space = space; b.tag = tags.shut?.(b.piece) ?? 0; b.v0 = k.n; b.i0 = k.ni; const dice = rng(level.seed * 53 + prop.id * 389 + 11);
      const record = (part, ...fns) => { k.tag = g.tag; k.storey = prop.storey ?? 0; part.frame = g.m.clone(); part.v0 = k.n; part.i0 = k.ni; for (const fn of fns) fn?.(k); part.v1 = k.n; b.v1 = k.n; part.i1 = b.i1 = k.ni; b.parts.push(part); };
      const closed = fn => { const was = g.tag; if (b.tag) g.tag = b.tag; fn(g); g.tag = was; };
      b.v1 = k.n; b.i1 = k.ni;
      return {
        /** The model stands the other way round than its prop: what is found comes out at this side. */
        turned() { b.back = true; },
        part(way, front, inside, spill) { if (front) closed(front); record({ way }, front, inside); if (spill) record({ way, size: 1 }, spill); },
        away(way, front, spill) { closed(front); record({ way, size: -1 }, front); if (spill) record({ way: { from: way.at, late: way.late, loose: 0 }, size: 1 }, spill); },
         loot(way, fn) { record({ way, loot: true }, fn); }, bare(fn, from) { record(from ? { way: { from, loose: 0, late: 0.1 }, size: 1 } : { way: { loose: 0 } }, fn); }, shut: closed, mess: dice,
      };
    },
    /** All models are built. isGone(box) = it has been smashed. */
    seal(isGone) {
      gone = isGone ?? gone; rest = k.v.slice(0, k.n * STRIDE); live = rest.slice(); buffer = new THREE.InterleavedBuffer(live, STRIDE).setUsage(THREE.DynamicDrawUsage);
      const g = k.geometry(buffer, k.idx.subarray(0, k.ni)); index = g.index.setUsage(THREE.DynamicDrawUsage); g.setDrawRange(0, 0);
      api.mesh = mesh = new THREE.Mesh(g, material); mesh.name = 'open boxes'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.receiveShadow = !simple;
      k.v = null; for (const b of boxes) if (!b.parts.length) b.v0 = b.v1 = b.i0 = b.i1 = 0;
      const solid = level.props.filter(o => o && o.type !== 'rug' && PROPS[o.type]?.solid !== false).map(o => ({ id: o.id, storey: o.storey ?? 0, x: o.x, z: o.z, h: PROPS[o.type]?.h ?? 1, ...propBox(o, true) }));
      for (const b of boxes) settle(b, solid);
      return mesh;
    },
    /** Box number i is open or shut; animate = somebody sees it happen. */
    set(i, open, animate = true) {
      const b = boxes[i]; if (!b || b.goal === +!!open && (animate || b.open === b.goal)) return;
      b.goal = +!!open; if (open) wake(b, true);
      if (animate && !gone(b) && b.shown) return;
      b.open = b.goal; b.search = 0; b.dirty = true; tags.rock?.(b.piece, 0); api.onMove?.(b, b.open, 0); if (!open) wake(b, false);
    },
    /** Who digs where: [[box, 0..1], ...], the whole list every frame. */
    searching(now) {
      for (const b of boxes) if (b.search && !now?.some(([i]) => i === b.index)) b.search = 0;
      for (const [i, share] of now ?? []) { const b = boxes[i]; if (!b || b.goal || gone(b)) continue; b.search = Math.max(0.01, share); wake(b, true); }
    },
    /** Only what stands in a visible room, visible(space), and in the picture, near(x, y, z, radius), is drawn; on phones far from the eye without the small things that lie in it. */
    cull(visible, near, eye) {
      if (simple && eye) for (const b of boxes) if (b.state) { const far = Math.hypot(b.x - eye.x, b.y + 0.5 - eye.y, b.z - eye.z) > (b.far ? BARE - 1 : BARE); if (far !== !!b.far) { b.far = far; list = true; } }
      for (const b of boxes) { const on = visible(b.space) && near(b.x, b.y + 0.8, b.z, b.type === 'car' ? 2.6 : REACH); if (on !== b.shown) { b.shown = on; if (b.state) list = true; } }
      if (list) relist();
      for (const b of boxes) if (b.state && b.shown && b.dirty) write(b);
    },
    update(dt) {
      clock += dt;
      for (const b of boxes) {
        if (!b.state) continue;
        const moving = b.open !== b.goal, dig = b.dig; b.dig = b.search ? Math.min(1, b.dig + dt * 5) : Math.max(0, b.dig - dt * 8);
        if (moving) b.open = b.goal ? Math.min(1, b.open + dt / OPEN_S) : Math.max(0, b.open - dt / SHUT_S);
        if (b.search || dig || moving) {
          b.dirty = true; const shiver = b.dig * (1 - b.open); api.onMove?.(b, b.open, shiver);
          tags.rock?.(b.piece, shiver * Math.sin(clock * 41 + b.phase) * (0.35 + 0.65 * Math.max(0, Math.sin(clock * 7.5 + b.phase))));
        }
        if (!b.goal && !b.open && !b.search && !b.dig) wake(b, false);
      }
    },
    /** It has been smashed, or is whole again. */
    broken(prop) { const b = byProp.get(prop); if (!b) return; list = true; if (gone(b)) { b.search = b.dig = 0; b.open = b.goal; tags.rock?.(b.piece, 0); } b.dirty = true; },
    /** Where things come out of box i, in front of it: { x, y, z, yaw } (yaw = the way it faces). at = who digs: at a long car it is not further away than that. */
    mouth(i, at = null) {
      const b = boxes[i]; if (!b) return null;
      const yaw = b.back ? b.yaw + Math.PI : b.yaw, deep = (Math.round(b.yaw / Math.PI * 2) % 2 ? b.x1 - b.x0 : b.z1 - b.z0) / 2, f = b.type === 'car' ? -deep * 0.8 : deep * 0.75;
      let x = b.x - Math.sin(yaw) * f, z = b.z - Math.cos(yaw) * f; const far = at ? Math.hypot(at.x - x, at.z - z) : 0;
      if (far > 1.6) { x = at.x + (x - at.x) / far; z = at.z + (z - at.z) / far; }
      return { x, y: b.y + Math.min(0.95, b.h * 0.75), z, yaw };
    },
    /** Triangles of one box here (all that is drawn of it once it is open), or of all that is drawn now. */
    triangles: i => (i === undefined ? (mesh.visible ? mesh.geometry.drawRange.count : 0) : boxes[i].i1 - boxes[i].i0) / 3,
    dispose() { mesh?.geometry.dispose(); },
  };
  return api;
}
