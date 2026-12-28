// Tiny XML reader: elements + attributes, which is all MarkovJunior models use.
// (Node has no DOMParser, and the server must build the same map as the browser.)
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescape = s => s.replace(/&(\w+);/g, (m, e) => ENT[e] ?? m).replace(/[\t\r\n]/g, ' ');

export function parseXML(src) {
  src = src.replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  const tag = /<(\/?)([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const root = { name: null, attrs: {}, children: [] };
  const stack = [root];
  let m;
  while ((m = tag.exec(src))) {
    const [, close, name, rawAttrs, self] = m;
    if (close) {
      if (stack.pop().name !== name) throw new Error(`XML: mismatched </${name}>`);
      continue;
    }
    const attrs = {};
    for (const a of rawAttrs.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unescape(a[2] ?? a[3]);
    const el = { name, attrs, children: [] };
    stack[stack.length - 1].children.push(el);
    if (!self) stack.push(el);
  }
  if (stack.length !== 1) throw new Error(`XML: <${stack.at(-1).name}> is never closed`);
  if (root.children.length !== 1) throw new Error('XML: expected exactly one root element');
  return root.children[0];
}
