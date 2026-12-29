// JavaScript port of the MarkovJunior interpreter.
// Original: https://github.com/mxgmn/MarkovJunior, Copyright (C) 2022 Maxim Gumin, MIT License.
//
// Supported nodes: one, all, prl, markov, sequence, path, plus fields, unions, symmetry,
// temperature and observations without search. Unsupported (throws): map, wfc, convolution,
// convchain, search, file-based rules.
// Traversal and random-number order follow the C# source exactly, so a (model, size, seed)
// triple yields the identical grid. tests/mj-parity.test.mjs checks that against golden
// output from the original program.
import { DotNetRandom } from './dotnet-random.js';
import { parseXML } from './xml.js';

const RULE_NODES = ['one', 'all', 'prl'], BRANCHES = ['markov', 'sequence'];
const NODE_NAMES = [...RULE_NODES, ...BRANCHES, 'path', 'map', 'convolution', 'convchain', 'wfc'];
const ANY = 0xff;
const bool = (el, k, d) => (el.attrs[k] === undefined ? d : /^true$/i.test(el.attrs[k].trim()));
const num = (el, k, d) => (el.attrs[k] === undefined ? d : Number(el.attrs[k]));
const need = (el, k) => {
  if (el.attrs[k] === undefined) throw new Error(`<${el.name}> is missing attribute "${k}"`);
  return el.attrs[k];
};

// ---------------------------------------------------------------- symmetry
const SQUARE = {
  '()': [1, 0, 0, 0, 0, 0, 0, 0], '(x)': [1, 1, 0, 0, 0, 0, 0, 0], '(y)': [1, 0, 0, 0, 0, 1, 0, 0],
  '(x)(y)': [1, 1, 0, 0, 1, 1, 0, 0], '(xy+)': [1, 0, 1, 0, 1, 0, 1, 0], '(xy)': [1, 1, 1, 1, 1, 1, 1, 1],
};
const range48 = f => Array.from({ length: 48 }, (_, l) => (f(l) ? 1 : 0));
const CUBE = {
  '()': range48(l => l === 0), '(x)': range48(l => l < 2), '(z)': range48(l => l === 0 || l === 17),
  '(xy)': range48(l => l < 8), '(xyz+)': range48(l => l % 2 === 0), '(xyz)': range48(() => true),
};
function getSymmetry(d2, s, dflt) {
  if (s === undefined) return dflt;
  const r = (d2 ? SQUARE : CUBE)[s];
  if (!r) throw new Error(`unknown symmetry ${s}`);
  return r;
}
function symmetries(rule, group, d2) {
  const a = r => r.zRotated(), b = r => r.yRotated(), f = r => r.reflected();
  const s = [rule];
  const push = r => { s.push(r, f(r)); };
  s.push(f(s[0]));
  if (d2) { push(a(s[0])); push(a(s[2])); push(a(s[4])); }
  else {
    for (const i of [0, 2, 4]) push(a(s[i]));
    for (let i = 0; i < 24; i += 2) push(b(s[i]));
    for (const i of [8, 10, 12, 14, 24, 26, 28, 30]) push(a(s[i]));
  }
  const out = [];
  s.forEach((r, i) => { if (group[i] && !out.some(o => same(o, r))) out.push(r); });
  return out;
}
const same = (p, q) =>
  p.IMX === q.IMX && p.IMY === q.IMY && p.IMZ === q.IMZ && p.OMX === q.OMX && p.OMY === q.OMY && p.OMZ === q.OMZ &&
  p.input.every((v, i) => v === q.input[i]) && p.output.every((v, i) => v === q.output[i]);

// ---------------------------------------------------------------- grid
class Grid {
  constructor(el, MX, MY, MZ) {
    Object.assign(this, { MX, MY, MZ });
    const values = need(el, 'values').replaceAll(' ', '');
    this.C = values.length;
    if (this.C > 30) throw new Error('at most 30 values are supported');
    this.characters = [...values];
    this.values = new Map(); this.waves = new Map();
    this.characters.forEach((c, i) => {
      if (this.values.has(c)) throw new Error(`repeating value ${c}`);
      this.values.set(c, i); this.waves.set(c, 1 << i);
    });
    this.waves.set('*', (1 << this.C) - 1);
    const q = [el];
    while (q.length) for (const c of q.shift().children) {
      if (c.name === 'union') {
        if (this.waves.has(need(c, 'symbol'))) throw new Error(`repeating union type ${c.attrs.symbol}`);
        this.waves.set(c.attrs.symbol, this.wave(need(c, 'values')));
      } else if (BRANCHES.includes(c.name)) q.push(c);
    }
    this.state = new Uint8Array(MX * MY * MZ);
    this.mask = new Uint8Array(MX * MY * MZ);
  }
  value(c) {
    const v = this.values.get(c);
    if (v === undefined) throw new Error(`unknown value "${c}"`);
    return v;
  }
  wave(s) { let sum = 0; for (const c of s) sum += 1 << this.value(c); return sum; }
  /** Does the rule fit with its corner at cell i? The tests stand in the order that fails soonest (see Rule.tests). */
  fits(rule, i) {
    const { state } = this, { offs, masks } = rule;
    for (let n = 0; n < offs.length; n++) if ((masks[n] & (1 << state[i + offs[n]])) === 0) return false;
    return true;
  }
  matches(rule, x, y, z) {
    return this.fits(rule, x + y * this.MX + z * this.MX * this.MY);
  }
  /**
   * Where every letter is: count[c] of them, in where[c] in any order. Kept up to date from the list of changes: `seen` of them are in it.
   */
  byLetter(changes) {
    const { state, C } = this;
    if (!this.where) {
      this.where = Array.from({ length: C }, () => new Uint32Array(state.length));
      this.count = new Uint32Array(C); this.slot = new Uint32Array(state.length); this.letter = new Uint8Array(state.length); this.seen = -1;
    }
    const { where, count, slot, letter } = this, put = (i, c) => { letter[i] = c; slot[i] = count[c]; where[c][count[c]++] = i; };
    if (this.seen < 0) { count.fill(0); for (let i = 0; i < state.length; i++) put(i, state[i]); }
    else for (let n = this.seen; n < changes.length; n++) {
      const i = changes[n], c = letter[i];
      if (state[i] === c) continue;
      const last = where[c][--count[c]];
      where[c][slot[i]] = last; slot[last] = slot[i];
      put(i, state[i]);
    }
    this.seen = changes.length;
  }
}

// ---------------------------------------------------------------- rules
class Rule {
  constructor(input, IMX, IMY, IMZ, output, OMX, OMY, OMZ, C, p) {
    Object.assign(this, { input, IMX, IMY, IMZ, output, OMX, OMY, OMZ, C, p });
    this.ishifts = []; this.oshifts = [];          // filled on demand, see shifts()
    const wildcard = (1 << C) - 1;
    this.kinds = [...new Map(input.map((mask, i) => [mask, i]))];      // one cell for each different set of letters
    this.binput = input.map(w => (w === wildcard ? ANY : 31 - Math.clz32(w & -w)));
  }
  /** Cells of the pattern that accept letter c, as x, y, z triples in one array. Made on first use: for all 30 letters of 1000 rules they take 200 MB. */
  shifts(c) { return (this.ishifts[c] ??= this.cells(i => (this.input[i] >> c) & 1)); }
  outShifts(c) { return (this.oshifts[c] ??= this.cells(i => this.output[i] === ANY || this.output[i] === c)); }
  cells(test) {
    const { IMX, IMY, IMZ } = this, out = [];
    for (let z = 0, i = 0; z < IMZ; z++) for (let y = 0; y < IMY; y++) for (let x = 0; x < IMX; x++, i++) if (test(i)) out.push(x, y, z);
    return Uint8Array.from(out);
  }
  /** Lists what to test, wildcards left out, the letters that are rarest right now first. Which order it is never changes a result. */
  tests(g) {
    const { MX, MY, count } = g, { IMX, IMY, input } = this, any = g.waves.get('*'), order = [];
    const often = m => { let n = 0; for (let c = 0; c < g.C; c++) if ((m >> c) & 1) n += count[c]; return n; };
    const freq = new Map(input.map(m => [m, 0]));
    for (const m of freq.keys()) freq.set(m, often(m));
    input.forEach((m, i) => { if (m !== any) order.push(i); });
    order.sort((a, b) => freq.get(input[a]) - freq.get(input[b]) || a - b);
    this.offs = Int32Array.from(order, i => (i % IMX) + (((i / IMX) | 0) % IMY) * MX + ((i / (IMX * IMY)) | 0) * MX * MY);
    this.masks = Int32Array.from(order, i => input[i]);
  }
  /** The input cell that the fewest grid cells can satisfy. */
  rarest(count) {
    let best = Infinity, at = 0, mask = 0;
    for (const [m, i] of this.kinds) {
      let n = 0;
      for (let c = 0; c < this.C; c++) if ((m >> c) & 1) n += count[c];
      if (n < best) { best = n; at = i; mask = m; }
    }
    return { count: best, mask, x: at % this.IMX, y: ((at / this.IMX) | 0) % this.IMY, z: (at / (this.IMX * this.IMY)) | 0 };
  }
  _map(NIX, NIY, NIZ, NOX, NOY, NOZ, f) {
    const build = (src, X, Y, Z, NX, NY, NZ) => {
      const out = new Array(src.length);
      for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++)
        out[x + y * NX + z * NX * NY] = src[f(x, y, z, X, Y, Z)];
      return out;
    };
    const { IMX, IMY, IMZ, OMX, OMY, OMZ } = this;
    return new Rule(build(this.input, IMX, IMY, IMZ, NIX, NIY, NIZ), NIX, NIY, NIZ,
      build(this.output, OMX, OMY, OMZ, NOX, NOY, NOZ), NOX, NOY, NOZ, this.C, this.p);
  }
  zRotated() {
    const t = this;
    return t._map(t.IMY, t.IMX, t.IMZ, t.OMY, t.OMX, t.OMZ, (x, y, z, X, Y) => X - 1 - y + x * X + z * X * Y);
  }
  yRotated() {
    const t = this;
    return t._map(t.IMZ, t.IMY, t.IMX, t.OMZ, t.OMY, t.OMX, (x, y, z, X, Y) => X - 1 - z + y * X + x * X * Y);
  }
  reflected() {
    const t = this;
    return t._map(t.IMX, t.IMY, t.IMZ, t.OMX, t.OMY, t.OMZ, (x, y, z, X, Y) => X - 1 - x + y * X + z * X * Y);
  }
  static parse(s) {
    const layers = s.split(' ').map(l => l.split('/'));
    const MX = layers[0][0].length, MY = layers[0].length, MZ = layers.length, out = [];
    for (let z = 0; z < MZ; z++) {
      const lz = layers[MZ - 1 - z];
      if (lz.length !== MY || lz.some(r => r.length !== MX)) throw new Error(`non-rectangular pattern "${s}"`);
      for (const row of lz) out.push(...row);
    }
    return [out, MX, MY, MZ];
  }
  static load(el, g) {
    if (el.attrs.file || el.attrs.fin || el.attrs.fout) throw new Error('file-based rules are not supported');
    const [i, IMX, IMY, IMZ] = Rule.parse(need(el, 'in')), [o, OMX, OMY, OMZ] = Rule.parse(need(el, 'out'));
    if (IMX !== OMX || IMY !== OMY || IMZ !== OMZ) throw new Error(`non-matching pattern sizes: in="${el.attrs.in}" out="${el.attrs.out}"`);
    const input = i.map(c => {
      const w = g.waves.get(c);
      if (w === undefined) throw new Error(`input code "${c}" is not declared (in="${el.attrs.in}")`);
      return w;
    });
    const output = o.map(c => (c === '*' ? ANY : g.value(c)));
    return new Rule(input, IMX, IMY, IMZ, output, OMX, OMY, OMZ, g.C, num(el, 'p', 1));
  }
}

// ---------------------------------------------------------------- fields
class Field {
  constructor(el, g) {
    this.recompute = bool(el, 'recompute', false);
    this.essential = bool(el, 'essential', false);
    this.substrate = g.wave(need(el, 'on'));
    this.inversed = el.attrs.from !== undefined;
    this.zero = g.wave(this.inversed ? el.attrs.from : need(el, 'to'));
  }
  compute(potential, g) {
    const { MX, MY, MZ, state } = g, front = [];
    for (let i = 0; i < state.length; i++) {
      potential[i] = -1;
      if (this.zero & (1 << state[i])) { potential[i] = 0; front.push(i); }
    }
    if (!front.length) return false;
    for (let h = 0; h < front.length; h++) {
      const i = front[h], t = potential[i];
      const x = i % MX, y = ((i / MX) | 0) % MY, z = (i / (MX * MY)) | 0;
      const visit = j => {
        if (potential[j] === -1 && this.substrate & (1 << state[j])) { potential[j] = t + 1; front.push(j); }
      };
      if (x > 0) visit(i - 1);
      if (x < MX - 1) visit(i + 1);
      if (y > 0) visit(i - MX);
      if (y < MY - 1) visit(i + MX);
      if (z > 0) visit(i - MX * MY);
      if (z < MZ - 1) visit(i + MX * MY);
    }
    return true;
  }
  static delta(state, rule, x, y, z, fields, potentials, MX, MY) {
    let sum = 0, di = 0;
    for (let dz = 0; dz < rule.IMZ; dz++) for (let dy = 0; dy < rule.IMY; dy++) for (let dx = 0; dx < rule.IMX; dx++, di++) {
      const nv = rule.output[di];
      if (nv === ANY || rule.input[di] & (1 << nv)) continue;
      const i = x + dx + (y + dy) * MX + (z + dz) * MX * MY;
      const np = potentials[nv][i];
      if (np === -1) return null;
      const ov = state[i], op = potentials[ov][i];
      sum += np - op;
      if (fields) {
        if (fields[ov]?.inversed) sum += 2 * op;
        if (fields[nv]?.inversed) sum -= 2 * np;
      }
    }
    return sum;
  }
}

// ---------------------------------------------------------------- observations
function computeFuture(future, state, obs) {
  const seen = obs.map(o => !o);
  for (let i = 0; i < state.length; i++) {
    const v = state[i], o = obs[v];
    seen[v] = true;
    if (o) { future[i] = o.to; state[i] = o.from; } else future[i] = 1 << v;
  }
  return seen.every(Boolean);
}
function backwardPotentials(potentials, future, g, rules) {
  const { MX, MY, MZ } = g, q = [];
  potentials.forEach((p, c) => {
    for (let i = 0; i < future.length; i++) if ((p[i] = future[i] & (1 << c) ? 0 : -1) === 0) q.push([c, i]);
  });
  const masks = rules.map(() => new Uint8Array(future.length));
  for (let h = 0; h < q.length; h++) {
    const [v, i] = q[h], t = potentials[v][i];
    const x = i % MX, y = ((i / MX) | 0) % MY, z = (i / (MX * MY)) | 0;
    rules.forEach((rule, r) => {
      for (let w = 0, list = rule.outShifts(v); w < list.length; w += 3) {
        const ax = list[w], ay = list[w + 1], az = list[w + 2];
        const sx = x - ax, sy = y - ay, sz = z - az;
        if (sx < 0 || sy < 0 || sz < 0 || sx + rule.IMX > MX || sy + rule.IMY > MY || sz + rule.IMZ > MZ) continue;
        const si = sx + sy * MX + sz * MX * MY;
        if (masks[r][si]) continue;
        const cells = (arr, f) => {
          let di = 0;
          for (let dz = 0; dz < rule.IMZ; dz++) for (let dy = 0; dy < rule.IMY; dy++) for (let dx = 0; dx < rule.IMX; dx++, di++)
            if (arr[di] !== ANY && f(arr[di], si + dx + dy * MX + dz * MX * MY) === false) return false;
          return true;
        };
        if (!cells(rule.output, (o, j) => { const p = potentials[o][j]; return !(p > t || p === -1); })) continue;
        masks[r][si] = 1;
        cells(rule.binput, (o, j) => { if (potentials[o][j] === -1) { potentials[o][j] = t + 1; q.push([o, j]); } });
      }
    });
  }
}

// ---------------------------------------------------------------- nodes
class RuleNode {
  constructor(el, symmetry, ip, g) {
    this.ip = ip; this.grid = g; this.kind = el.name;
    const sym = getSymmetry(g.MZ === 1, el.attrs.symmetry, symmetry);
    const xrules = el.children.filter(c => c.name === 'rule');
    this.rules = (xrules.length ? xrules : [el]).flatMap(x =>
      symmetries(Rule.load(x, g), getSymmetry(g.MZ === 1, x.attrs.symmetry, sym), g.MZ === 1));
    this.steps = num(el, 'steps', 0);
    this.temperature = num(el, 'temperature', 0);
    this.fields = this.potentials = this.obs = null;
    const newPotentials = () => Array.from({ length: g.C }, () => new Int32Array(g.state.length));
    const xf = el.children.filter(c => c.name === 'field');
    if (xf.length) {
      this.fields = new Array(g.C).fill(null);
      for (const x of xf) this.fields[g.value(need(x, 'for'))] = new Field(x, g);
      this.potentials = newPotentials();
    }
    const xo = el.children.filter(c => c.name === 'observe');
    if (xo.length) {
      if (bool(el, 'search', false)) throw new Error('search is not supported');
      this.obs = new Array(g.C).fill(null);
      for (const x of xo) {
        const v = g.value(need(x, 'value'));
        this.obs[v] = { from: g.value(x.attrs.from ?? g.characters[v]), to: g.wave(need(x, 'to')) };
      }
      this.potentials = newPotentials();
      this.future = new Int32Array(g.state.length);
    }
    this.matches = []; this.matchCount = 0;
    this.masks = this.kind === 'prl' ? null : this.rules.map(() => new Uint8Array(g.state.length));
    this.newstate = this.kind === 'prl' ? new Uint8Array(g.state.length) : null;
    this.reset();
  }
  reset() {
    this.lastMatchedTurn = -1; this.counter = 0; this.futureComputed = false;
    if (this.kind === 'one' && this.matchCount) { this.masks.forEach(m => m.fill(0)); this.matchCount = 0; }
  }
  add(r, x, y, z) {
    const { MX, MY, state } = this.grid;
    if (this.kind !== 'prl') {
      this.masks[r][x + y * MX + z * MX * MY] = 1;
      this.matches[this.matchCount++] = [r, x, y, z];
      return;
    }
    const rule = this.rules[r];
    if (this.ip.random.nextDouble() > rule.p) return;
    this.eachOut(rule, x, y, z, (v, i) => {
      if (v !== state[i]) { this.newstate[i] = v; this.ip.changes.push(i); }
    });
    this.matchCount++;
  }
  eachOut(rule, x, y, z, f) {
    const { MX, MY } = this.grid;
    let di = 0;
    for (let dz = 0; dz < rule.OMZ; dz++) for (let dy = 0; dy < rule.OMY; dy++) for (let dx = 0; dx < rule.OMX; dx++, di++)
      if (rule.output[di] !== ANY) f(rule.output[di], x + dx + (y + dy) * MX + (z + dz) * MX * MY);
  }
  prepare() {
    if (this.steps > 0 && this.counter >= this.steps) return false;
    const { ip, grid: g, rules } = this, { MX, MY, MZ, state } = g;
    if (this.obs && !this.futureComputed) {
      const ready = computeFuture(this.future, state, this.obs);
      g.seen = -1;                                                             // that changed the grid behind the list's back
      if (!ready) return false;
      this.futureComputed = true;
      backwardPotentials(this.potentials, this.future, g, rules);
    }
    const scan = (r, x, y, z, i) => {
      const rule = rules[r];
      for (let q = 0, list = rule.shifts(state[i]); q < list.length; q += 3) {
        const sx = x - list[q], sy = y - list[q + 1], sz = z - list[q + 2];
        if (sx < 0 || sy < 0 || sz < 0 || sx + rule.IMX > MX || sy + rule.IMY > MY || sz + rule.IMZ > MZ) continue;
        if (this.masks && this.masks[r][sx + sy * MX + sz * MX * MY]) continue;
        if (g.matches(rule, sx, sy, sz)) this.add(r, sx, sy, sz);
      }
    };
    // C# would dereference a null matchMask for an incremental prl; it never happens because
    // prl does not set lastMatchedTurn, so it always takes the full-scan branch.
    g.byLetter(ip.changes);
    for (const rule of rules) if (!rule.offs) rule.tests(g);
    if (this.lastMatchedTurn >= 0) {
      const end = ip.changes.length, alive = [];                              // rules whose letters all occur somewhere
      let present = 0;
      for (let c = 0; c < g.C; c++) if (g.count[c]) present |= 1 << c;
      rules.forEach((rule, r) => { if (rule.kinds.every(([mask]) => mask & present)) alive.push(r); });
      for (let n = ip.first[this.lastMatchedTurn]; n < end; n++) {
        const i = ip.changes[n], x = i % MX, y = ((i / MX) | 0) % MY, z = (i / (MX * MY)) | 0;
        for (const r of alive) scan(r, x, y, z, i);
      }
    } else {
      this.matchCount = 0;
      // The original tests every rule at the cells of a coarse raster, one pattern size apart. Here only the places are looked at where the
      // rarest letter of the rule is; sorting by raster cell and shift gives the same matches in the same order.
      const { where, count } = g, found = [];
      for (let r = 0; r < rules.length; r++) {
        const rule = rules[r], { IMX, IMY, IMZ } = rule, rare = rule.rarest(count);
        if (rare.count === 0) continue;                                       // a letter it needs is nowhere on the grid
        found.length = 0;
        for (let c = 0; c < g.C; c++) if ((rare.mask >> c) & 1) for (let n = 0; n < count[c]; n++) {
          const i = where[c][n], sx = (i % MX) - rare.x, sy = (((i / MX) | 0) % MY) - rare.y, sz = ((i / (MX * MY)) | 0) - rare.z;
          if (sx < 0 || sy < 0 || sz < 0 || sx + IMX > MX || sy + IMY > MY || sz + IMZ > MZ || !g.fits(rule, sx + sy * MX + sz * MX * MY)) continue;
          const rx = ((sx / IMX) | 0) * IMX + IMX - 1, ry = ((sy / IMY) | 0) * IMY + IMY - 1, rz = ((sz / IMZ) | 0) * IMZ + IMZ - 1;      // the raster cell inside the pattern
          found.push([(rx + ry * MX + rz * MX * MY) * rule.input.length + rx - sx + (ry - sy) * IMX + (rz - sz) * IMX * IMY, sx, sy, sz]);
        }
        if (found.length > 1) found.sort((a, b) => a[0] - b[0]);
        for (const [, x, y, z] of found) this.add(r, x, y, z);
      }
    }
    if (this.fields) {
      let success = false, computed = false;
      for (let c = 0; c < this.fields.length; c++) {
        const f = this.fields[c];
        if (!f || !(this.counter === 0 || f.recompute)) continue;
        const ok = f.compute(this.potentials[c], g);
        if (!ok && f.essential) return false;
        success ||= ok; computed = true;
      }
      if (computed && !success) return false;
    }
    return true;
  }
  key(h, first) {
    const u = this.ip.random.nextDouble();
    return this.temperature > 0 ? Math.pow(u, Math.exp((h - first) / this.temperature)) : -h + 0.001 * u;
  }
  go() {
    if (!this.prepare()) return false;
    return this.kind === 'one' ? this.goOne() : this.kind === 'all' ? this.goAll() : this.goPrl();
  }
  goPrl() {
    const { ip, grid: g } = this;
    for (let n = ip.first[ip.counter]; n < ip.changes.length; n++) g.state[ip.changes[n]] = this.newstate[ip.changes[n]];
    this.counter++;
    return this.matchCount > 0;
  }
  goOne() {
    const { ip, grid: g } = this;
    this.lastMatchedTurn = ip.counter;
    const m = this.randomMatch();
    if (!m) return false;
    this.eachOut(this.rules[m[0]], m[1], m[2], m[3], (v, i) => {
      if (g.state[i] !== v) { g.state[i] = v; ip.changes.push(i); }
    });
    this.counter++;
    return true;
  }
  randomMatch() {
    const { grid: g, matches, masks, rules } = this, { MX, MY } = g;
    const drop = k => {
      const [r, x, y, z] = matches[k];
      masks[r][x + y * MX + z * MX * MY] = 0;
      matches[k] = matches[--this.matchCount];
    };
    if (!this.potentials) {
      while (this.matchCount > 0) {
        const k = this.ip.random.next(this.matchCount), m = matches[k];
        drop(k);
        if (g.matches(rules[m[0]], m[1], m[2], m[3])) return m;
      }
      return null;
    }
    if (this.obs && g.state.every((v, i) => (1 << v) & this.future[i])) { this.futureComputed = false; return null; }
    let max = -1000, arg = -1, first = null;
    for (let k = 0; k < this.matchCount; k++) {
      const [r, x, y, z] = matches[k];
      if (!g.matches(rules[r], x, y, z)) { drop(k--); continue; }
      const h = Field.delta(g.state, rules[r], x, y, z, this.fields, this.potentials, MX, MY);
      if (h === null) continue;
      first ??= h;
      const key = this.key(h, first);
      if (key > max) { max = key; arg = k; }
    }
    return arg >= 0 ? matches[arg] : null;
  }
  goAll() {
    const { ip, grid: g, matches } = this, { MX, MY, mask } = g;
    this.lastMatchedTurn = ip.counter;
    if (!this.matchCount) return false;
    let order;
    if (this.potentials) {
      const list = [];
      let first = null;
      for (let m = 0; m < this.matchCount; m++) {
        const [r, x, y, z] = matches[m];
        const h = Field.delta(g.state, this.rules[r], x, y, z, this.fields, this.potentials, MX, MY);
        if (h === null) continue;
        first ??= h;
        list.push([m, this.key(h, first)]);
      }
      order = list.sort((p, q) => q[1] - p[1]).map(p => p[0]);
    } else {
      order = new Int32Array(this.matchCount);
      for (let i = 0; i < order.length; i++) { const j = ip.random.next(i + 1); order[i] = order[j]; order[j] = i; }
    }
    for (const k of order) {
      const [r, x, y, z] = matches[k], rule = this.rules[r];
      this.masks[r][x + y * MX + z * MX * MY] = 0;
      let free = true;
      this.eachOut(rule, x, y, z, (v, i) => { if (mask[i]) free = false; });
      if (free) this.eachOut(rule, x, y, z, (v, i) => { mask[i] = 1; g.state[i] = v; ip.changes.push(i); });
    }
    for (let n = ip.first[this.lastMatchedTurn]; n < ip.changes.length; n++) mask[ip.changes[n]] = 0;
    this.counter++; this.matchCount = 0;
    return true;
  }
}

class PathNode {
  constructor(el, symmetry, ip, g) {
    this.ip = ip; this.grid = g;
    const from = need(el, 'from');
    this.start = g.wave(from); this.finish = g.wave(need(el, 'to')); this.substrate = g.wave(need(el, 'on'));
    this.value = g.value(el.attrs.color ?? from[0]);
    for (const k of ['inertia', 'longest', 'edges', 'vertices']) this[k] = bool(el, k, false);
  }
  reset() {}
  directions(x, y, z) {
    const { MX, MY, MZ } = this.grid, out = [];
    const add = (dx, dy, dz) => {
      const X = x + dx, Y = y + dy, Z = z + dz;
      if (X >= 0 && Y >= 0 && Z >= 0 && X < MX && Y < MY && Z < MZ) out.push([dx, dy, dz]);
    };
    const S = [-1, 1];
    for (const s of S) add(s, 0, 0);
    for (const s of S) add(0, s, 0);
    if (MZ > 1) for (const s of S) add(0, 0, s);
    if (this.edges) {
      for (const a of S) for (const b of S) add(a, b, 0);
      if (MZ > 1) { for (const a of S) for (const b of S) add(a, 0, b); for (const a of S) for (const b of S) add(0, a, b); }
    }
    if (this.vertices && MZ > 1) for (const a of S) for (const b of S) for (const c of S) add(a, b, c);
    return out;
  }
  go() {
    const { grid: g, ip } = this, { MX, MY, MZ, state } = g;
    const gen = new Int32Array(state.length).fill(-1), front = [], starts = [];
    const xyz = i => [i % MX, ((i / MX) | 0) % MY, (i / (MX * MY)) | 0];
    for (let i = 0; i < state.length; i++) {
      if (this.start & (1 << state[i])) starts.push(i);
      if (this.finish & (1 << state[i])) { gen[i] = 0; front.push([0, i]); }
    }
    if (!starts.length || !front.length) return false;
    for (let h = 0; h < front.length; h++) {
      const [t, i] = front[h];
      for (const [dx, dy, dz] of this.directions(...xyz(i))) {
        const j = i + dx + dy * MX + dz * MX * MY, on = this.substrate & (1 << state[j]);
        if (gen[j] !== -1 || !(on || this.start & (1 << state[j]))) continue;
        if (on) front.push([t + 1, j]);
        gen[j] = t + 1;
      }
    }
    if (!starts.some(i => gen[i] > 0)) return false;
    const rnd = new DotNetRandom(ip.random.nextInt());
    let min = MX * MY * MZ, max = -2, argmin = -1, argmax = -1;
    for (const i of starts) {
      if (gen[i] === -1) continue;
      const v = gen[i] + 0.1 * rnd.nextDouble();
      if (v < min) { min = v; argmin = i; }
      if (v > max) { max = v; argmax = i; }
    }
    let pen = this.longest ? argmax : argmin, dir = [0, 0, 0];
    const step = () => { dir = this.direction(pen, xyz(pen), dir, gen, rnd); pen += dir[0] + dir[1] * MX + dir[2] * MX * MY; };
    step();
    while (gen[pen] !== 0) { state[pen] = this.value; ip.changes.push(pen); step(); }
    return true;
  }
  direction(i, [x, y, z], [dx, dy, dz], gen, rnd) {
    const { MX, MY, MZ } = this.grid, g = gen[i], moving = dx || dy || dz;
    const cand = this.directions(x, y, z).filter(d => gen[i + d[0] + d[1] * MX + d[2] * MX * MY] === g - 1);
    if (!this.vertices && !this.edges) {
      const cx = x + dx, cy = y + dy, cz = z + dz;
      if (moving && this.inertia && cx >= 0 && cy >= 0 && cz >= 0 && cx < MX && cy < MY && cz < MZ &&
          gen[cx + cy * MX + cz * MX * MY] === g - 1) return [dx, dy, dz];
      return cand[rnd.next(cand.length)];
    }
    if (!(this.inertia && moving)) return cand[rnd.next(cand.length)];
    let best = -4, res = [-1, -1, -1];
    for (const c of cand) {
      const noise = 0.1 * rnd.nextDouble();
      const cos = (c[0] * dx + c[1] * dy + c[2] * dz) /
        Math.sqrt((c[0] * c[0] + c[1] * c[1] + c[2] * c[2]) * (dx * dx + dy * dy + dz * dz));
      if (cos + noise > best) { best = cos + noise; res = c; }
    }
    return res;
  }
}

class Branch {
  constructor(el, symmetry, ip, g) {
    this.ip = ip; this.markov = el.name === 'markov'; this.parent = null; this.n = 0;
    const sym = getSymmetry(g.MZ === 1, el.attrs.symmetry, symmetry);
    this.nodes = el.children.filter(c => NODE_NAMES.includes(c.name)).map(c => {
      const node = makeNode(c, sym, ip, g);
      if (node instanceof Branch) node.parent = this;
      return node;
    });
  }
  reset() { for (const n of this.nodes) n.reset(); this.n = 0; }
  go() {
    if (this.markov) this.n = 0;
    for (; this.n < this.nodes.length; this.n++) {
      const node = this.nodes[this.n];
      if (node instanceof Branch) this.ip.current = node;
      if (node.go()) return true;
    }
    this.ip.current = this.ip.current.parent;
    this.reset();
    return false;
  }
}

function makeNode(el, symmetry, ip, g) {
  if (RULE_NODES.includes(el.name)) return new RuleNode(el, symmetry, ip, g);
  if (BRANCHES.includes(el.name)) return new Branch(el, symmetry, ip, g);
  if (el.name === 'path') return new PathNode(el, symmetry, ip, g);
  throw new Error(`unsupported node <${el.name}>`);
}

export class Interpreter {
  constructor(xml, MX, MY, MZ = 1) {
    const el = parseXML(xml);
    this.origin = bool(el, 'origin', false);
    this.grid = new Grid(el, MX, MY, MZ);
    const d2 = MZ === 1;
    const top = makeNode(el, getSymmetry(d2, el.attrs.symmetry, new Array(d2 ? 8 : 48).fill(1)), this, this.grid);
    if (top instanceof Branch) this.root = top;
    else {
      this.root = Object.create(Branch.prototype);
      Object.assign(this.root, { ip: this, markov: true, parent: null, n: 0, nodes: [top] });
    }
  }
  /** Runs to completion (or `steps`); returns {state, characters, counter}. */
  run(seed, steps = 0) {
    const g = this.grid;
    this.random = new DotNetRandom(seed);
    g.state.fill(0); g.seen = -1;
    if (this.origin) g.state[(g.MX >> 1) + (g.MY >> 1) * g.MX + (g.MZ >> 1) * g.MX * g.MY] = 1;
    this.changes = []; this.first = [0]; this.counter = 0;
    this.root.reset();
    this.current = this.root;
    while (this.current && (steps <= 0 || this.counter < steps)) {
      this.current.go();
      this.counter++;
      this.first.push(this.changes.length);
    }
    return { state: g.state, characters: g.characters, counter: this.counter };
  }
}
