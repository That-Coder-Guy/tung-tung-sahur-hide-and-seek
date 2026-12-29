/**
 * Shorthand -> plain MarkovJunior XML: "W{3}" = "WWW", "(/U){3}" = "/U/U/U" (nesting allowed);
 * a row or a layer written "*" = all wildcards, as large as its neighbours (or as the rule's input).
 */
export function expand(src) {
  for (let old; old !== src;) { old = src; src = src.replace(/(?:\(([^(){}]+)\)|([^(){}]))\{(\d+)\}/g, (_, g, c, n) => (g ?? c).repeat(+n)); }
  return src.trim().replace(/\bin="([^"]*)"(\s+)out="([^"]*)"/g, (_, a, gap, b) => {
    const [I, O] = [a, b].map(s => s.split(' ').map(l => l.split('/'))), max = f => Math.max(...[...I, ...O].map(f));
    const d = max(l => l.length), w = max(l => Math.max(...l.map(r => r.length)));
    const full = p => Array.from({ length: Math.max(I.length, p.length) }, (_, z) => p[z] ?? ['*']).map(l =>
      (l.length === 1 && l[0] === '*' ? Array(d).fill('*') : l).map(r => (r === '*' ? '*'.repeat(w) : r)).join('/')).join(' ');
    return `in="${full(I)}"${gap}out="${full(O)}"`;
  });
}
