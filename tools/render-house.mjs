// node tools/render-house.mjs seed out.png [explode metres=0] [turn 0..3] [--noroof] : small software picture (orthographic, z-buffer) of a level
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { generateLevel, propBox } from '../public/js/shared/level.js';
const args = process.argv.slice(2).filter(a => !a.startsWith('--')), [seed, out, lift = 0, turn = 0] = [+args[0], args[1], +(args[2] ?? 0), +(args[3] ?? 0)], noroof = process.argv.includes('--noroof');
const l = generateLevel(seed), A = l.size * l.size, W = 1000, H = 760, img = new Float32Array(W * H * 3).fill(0.86), depth = new Float32Array(W * H).fill(-1e9);
const tris = [], yaw = Math.PI / 5 + turn * Math.PI / 2, pitch = 0.72, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
const house = l.rooms.filter(r => r.kind !== 'shed'), mx = (Math.min(...house.map(r => r.x0)) + Math.max(...house.map(r => r.x1))) / 2, mz = (Math.min(...house.map(r => r.z0)) + Math.max(...house.map(r => r.z1))) / 2;
const view = (x, y, z) => { x -= mx; z -= mz; const a = x * cy - z * sy, b = x * sy + z * cy; return [a, y * cp - b * sp, y * sp + b * cp]; };
const quad = (p, n, c) => { const s = 0.62 + 0.38 * Math.max(0, n[0] * 0.35 + n[1] * 0.85 + n[2] * 0.4); tris.push([p[0], p[1], p[2], c.map(v => v * s)], [p[0], p[2], p[3], c.map(v => v * s)]); };
const box = (b, c, k = 0) => {
  const { x0, x1, z0, z1 } = b, y0 = b.y0 + k * lift, y1 = b.y1 + k * lift;
  quad([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], c);
  quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], c); quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], c);
  quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], c); quad([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], c);
};
const COL = { wall: [0.93, 0.89, 0.8], sill: [0.93, 0.89, 0.8], lintel: [0.93, 0.89, 0.8], post: [0.6, 0.45, 0.3], slab: [0.6, 0.58, 0.55], stair: [0.72, 0.45, 0.25], rail: [0.35, 0.22, 0.15], fence: [0.7, 0.6, 0.45], hedge: [0.25, 0.5, 0.25] };
const ROOM = { hall: [0.85, 0.75, 0.55], living: [0.8, 0.5, 0.45], kitchen: [0.95, 0.85, 0.45], bathroom: [0.5, 0.78, 0.9], bedroom: [0.65, 0.6, 0.85], study: [0.5, 0.7, 0.5], shed: [0.6, 0.55, 0.5] };
const PROP = { bed: [0.95, 0.95, 1], wardrobe: [0.5, 0.33, 0.2], car: [0.8, 0.2, 0.2], bush: [0.3, 0.6, 0.3], tree: [0.2, 0.5, 0.25], sofa: [0.3, 0.45, 0.7], table: [0.65, 0.45, 0.25] };
box({ x0: 0, x1: 40, y0: -0.2, y1: 0, z0: 0, z1: 40 }, [0.55, 0.72, 0.42]);
const cut = lift ? 1.5 : 9;                                                   // exploded: walls cut at 1.5 m, so one looks into the rooms
for (const s of l.solids) {
  if (s.kind === 'cap' || s.kind === 'prop' || (noroof && s.kind === 'slab' && s.storey === l.storeys) || (lift && s.kind === 'lintel')) continue;
  if (lift && s.kind === 'slab' && s.storey > 0 && !l.rooms.some(r => r.storey === s.storey)) continue;
  const fl = s.storey * 3; box(lift && s.y1 > fl + cut && s.kind !== 'stair' ? { ...s, y1: fl + cut } : s, COL[s.kind] ?? [0.7, 0.7, 0.7], s.storey);
}
for (let i = 0; i < l.roomId.length; i++) {                                    // floors, coloured by room
  const k = Math.floor(i / A), x = (i % l.size) / 2, z = Math.floor((i % A) / l.size) / 2;
  if (l.rise[i] || (k && !l.slab[i])) continue;
  const r = l.roomId[i], c = l.letters[i];
  const col = r >= 0 ? ROOM[l.rooms[r].kind] : c === 't' ? [0.75, 0.68, 0.6] : c === 'p' ? [0.75, 0.7, 0.6] : c === 'c' ? [0.6, 0.6, 0.6] : c === '~' ? [0.4, 0.6, 0.85] : null;
  if (col) { const y = k * (3 + lift) + 0.02; quad([[x, y, z], [x + 0.5, y, z], [x + 0.5, y, z + 0.5], [x, y, z + 0.5]], [0, 1, 0], col); }
}
for (const p of l.props) if (p.type !== 'cupboard' && p.type !== 'rug') box(propBox(p), PROP[p.type] ?? [0.75, 0.6, 0.5], p.storey);
if (!lift && !noroof) for (const r of l.roofs) if (r.kind !== 'flat') for (let z = 0; z < r.d; z++) for (let x = 0; x < r.w; x++) {
  const h = [r.h[x + z * (r.w + 1)], r.h[x + 1 + z * (r.w + 1)], r.h[x + 1 + (z + 1) * (r.w + 1)], r.h[x + (z + 1) * (r.w + 1)]];
  if (h.includes(255)) continue;
  const X = r.x + x / 2, Z = r.z + z / 2, y = h.map(v => r.y + v / 4), n = [(y[0] - y[1] + y[3] - y[2]), 1, (y[0] - y[3] + y[1] - y[2])], m = Math.hypot(...n);
  quad([[X, y[0], Z], [X + 0.5, y[1], Z], [X + 0.5, y[2], Z + 0.5], [X, y[3], Z + 0.5]], n.map(v => v / m), [0.72, 0.36, 0.28]);
}
const S = lift ? 27 : 32, ox = W / 2, oy = H / 2 + (lift ? 1.05 * l.storeys * lift * S * cp / 2 + 40 : 60);
for (const [a, b, c, col] of tris) {
  const p = [a, b, c].map(q => { const v = view(...q); return [ox + v[0] * S, oy - v[1] * S, v[2]]; });
  const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
  if (Math.abs(area) < 1e-6) continue;
  const x0 = Math.max(0, Math.floor(Math.min(...p.map(q => q[0])))), x1 = Math.min(W - 1, Math.ceil(Math.max(...p.map(q => q[0])))), y0 = Math.max(0, Math.floor(Math.min(...p.map(q => q[1])))), y1 = Math.min(H - 1, Math.ceil(Math.max(...p.map(q => q[1]))));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const u = ((p[1][0] - x) * (p[2][1] - y) - (p[2][0] - x) * (p[1][1] - y)) / area, v = ((p[2][0] - x) * (p[0][1] - y) - (p[0][0] - x) * (p[2][1] - y)) / area, w = 1 - u - v;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
    const d = u * p[0][2] + v * p[1][2] + w * p[2][2], i = x + y * W;
    if (d > depth[i]) { depth[i] = d; img.set(col, i * 3); }
  }
}
const raw = Buffer.alloc(H * (W * 3 + 1));
for (let y = 0; y < H; y++) for (let x = 0; x < W * 3; x++) { const i = y * W + (x / 3 | 0), e = x > 2 && Math.abs(depth[i] - depth[i - 1]) > 0.25 ? 0.75 : 1; raw[y * (W * 3 + 1) + 1 + x] = Math.min(255, img[y * W * 3 + x] * 255 * e); }
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); let c = ~0; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); const o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(~c >>> 0, b.length + 4); return o; };
const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head.set([8, 2, 0, 0, 0], 8);
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
