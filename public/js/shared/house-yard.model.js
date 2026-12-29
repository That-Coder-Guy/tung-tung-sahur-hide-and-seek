// The map as a MarkovJunior model: 80 x 80 cells of 0.5 m, six layers (0, 2, 4 = storeys, 1, 3, 5 = the slabs above them).
// It draws American houses of three types: centre hall (rooms on both sides of the stairs), open plan (kitchen along
// the whole garden side) and townhouse (rooms on one side). The street is at the bottom of the grid. Everything that is
// decided about a map is decided here, level.js only reads the letters:
//   L living  K kitchen  p dining (outdoors: path)  f laundry (outdoors: flowers)  B bedroom  A bathroom  S study  h hall
//   W wall  O window  D door  N stairs  v stairwell  s slab  X Y Z C furniture  R rug  G plant  t terrace, patio
//   . lawn  F fence  H hedge  c drive  ~ water;   U a i ~ mark places while the model runs and are gone at its end
// The helpers below write the many similar rules; expand.js knows {n} for repeats. Run it with tools/export-model.mjs in the original program.
import { expand } from './expand.js';
const rule = (i, o, more = '') => `
    <rule in="${i}" out="${o}"${more}/>`;

/** The hall with what lies behind it. The peg ~ is a front corner. `back` = letter and depth: A a small room of the hall's width, K the start of a kitchen along the whole garden side. */
const core = (letter, d) => rule(`(.{8}/){${d + 17}}~.{7}`, `W{8}(/W${letter.repeat(6)}W){${d}}/W{8}(/WhhhhhhW){15}/W{8}`);
/** A strip of rooms beside the hall, w wide, as long as the house. */
const beside = (d, w, l) => rule(`WW.{${w + 1}}(/AW.{${w + 1}}){${d}}/WW.{${w + 1}}(/hW.{${w + 1}}){15}/WW.{${w + 1}}`, `**W{${w + 1}}(/**${l}{${w}}W){${d + 1}}(/**${l}{${w}}W){15}/**W{${w + 1}}`);
/** The same beside a kitchen that runs through: it grows as wide as the strip, the strip in front of it gets letter l. */
const along = (d, w, l) => rule(`WW.{${w + 1}}(/KW.{${w + 1}}){${d}}/WW.{${w + 1}}(/hW.{${w + 1}}){15}/WW.{${w + 1}}`, `**W{${w + 1}}(/*KK{${w}}W){${d}}/**W{${w + 1}}(/**${l}{${w}}W){15}/**W{${w + 1}}`);
const service = (d, w) => rule(`.{${w + 1}}W{8}W(/.{${w + 1}}WKKKKKKKK){${d}}/.{${w + 1}}W{8}W(/.{${w + 1}}WhhhhhhWS){15}/.{${w + 1}}W{8}W`, `W{${w + 1}}*{9}(/WK{${w}}K*{8}){${d}}/W{${w + 1}}*{9}(/WA{${w}}*{9}){15}/W{${w + 1}}*{9}`);
/** Walls grow from their tips ~ up to the next wall. LET = the letters they may cross. */
const walls = (...letters) => `<all>${letters.map(l => `<rule in="W~${l}" out="WW~"/>`).join('')}<rule in="W~W" out="WWW"/></all>`;

/** One door between room letters a and b, most often in a corner of b. mark = written on b's side. */
const door = (a, b, mark = '*') => [1, 2, 3].map(() => `<rule in="*${a}${a}*/WWWW/W${b}${b}${b}" out="*/*DD*/*${mark}**"/>`).join('') + `<rule in="${a.repeat(4)}/WWWW/${b.repeat(4)}" out="*/*DD*/*${mark}**"/><rule in="${a.repeat(3)}*/WWWW/${b.repeat(3)}*" out="*/*DD*/*${mark}**"/><rule in="*${a}${a}*/WWWW/${b.repeat(4)}" out="*/*DD*/*${mark}**"/>`;
const arch = (a, b) => `<one steps="1"><rule in="${a.repeat(8)}/W{8}/${b.repeat(8)}" out="*/*${a.repeat(6)}*/*"/><rule in="${a.repeat(6)}/W{6}/${b.repeat(6)}" out="*/*${a.repeat(4)}*/*"/></one>`;

/** A bay of w x d cells: room letter l in front of a room of letter r. open = one room, else a wall stays between and a door is made later. Its roof is flat or slopes (~ on it keeps windows away). */
const wing = (w, d, r, l, open) => ['~', '^'].map(top => {
  const M = '*'.repeat(3), row = s => `/${M}${s}${M}`, keep = `(/*{${w + 8}}){3}`, full = `*{${w + 8}}`;
  const inn = `* * ***W${r.repeat(w)}W***/***W{${w + 2}}***(/.{${w + 8}}){${d + 4}}`;
  const low = `${full}/***W${(open ? l : 'W').repeat(w)}W***(/***W${l.repeat(w)}W***){${d}}/***W{${w + 2}}***${keep}`;
  const mid = `${full}/${full}(/***s{${w + 2}}***){${d + 1}}${keep}`, up = `${full}/${full}(/***${top}{${w + 2}}***){${d + 1}}${keep}`;
  return rule(inn, `${up} ${mid} ${low}`);
}).join('');
/** A porch over the front door: deck, posts, a sloping roof. a, b = cells left and right of the door. */
const porch = (a, b, d) => {
  const w = a + b + 4, all = `*{${w}}`, post = Array.from({ length: w }, (_, i) => (i === 0 || i === w - 1 || (i === a - 1 && a > 4) || (i === a + 4 && b > 4) ? 'W' : 't')).join('');
  return rule(`* * W{${a}}WDDWW{${b}}(/.{${w}}){${d + 2}}`, `${all}(/~{${w}}){${d}}(/${all}){2} ${all}(/s{${w}}){${d}}(/${all}){2} ${all}(/t{${w}}){${d - 1}}/${post}(/${all}){2}`);
};
const T = p => { const r = p.split('/'); return Array.from({ length: r[0].length }, (_, x) => r.map(q => q[x]).join('')).join('/'); };

/** A piece with its back to a wall: rows from the wall into the room, `clear` free rows before it. mark = letter written in the last row, where flooding starts. Shapes are given front first in level.js, so rows here are back first. */
const piece = (l, rows, clear, mark, right, side) => {
  const w = rows[0].length, p = Math.min(1, w - 1);
  return [`${side}W{${w}}${right}`, ...rows.map(r => `#${[...r].map(c => (c === 'a' ? '_' : c === '*' ? '*' : l)).join('')}${right === 'W' ? 'W' : '#'}`), ...Array.from({ length: clear }, (_, i) => `#${'_'.repeat(w)}${right === 'W' ? '*' : '#'}`)].join('/')
    + '|' + ['*'.repeat(w + 2), ...rows.map(r => `*${r}*`), ...Array.from({ length: clear }, (_, i) => `*${mark === 'a' || i < clear - 1 ? 'a'.repeat(w) : 'a'.repeat(p) + mark + 'a'.repeat(w - p - 1)}*`)].join('/');
};
const against = (l, rows, clear = 2, mark = 'a', bare = false) => { const [i, o] = piece(l, rows, clear, mark, '*', '*').split('|'); return bare ? rule(i, o) : `<one in="${i}" out="${o}"/>`; };
const corner = (l, rows, clear = 2, mark = 'a', bare = false) => { const [i, o] = piece(l, rows, clear, mark, 'W', '*').split('|'); return bare ? rule(i, o) : `<one in="${i}" out="${o}"/>`; };
/** For a <one>: corners count three times. */
const both = (l, rows, clear) => corner(l, rows, clear, 'a', true).repeat(3) + against(l, rows, clear, 'a', true);

/** The same, but with two free cells beside it: nobody gets stuck between it and its neighbour. */
const wide = (l, rows, clear, wall, mark) => {
  const w = rows[0].length, R = wall ? 'W' : '__', r = wall ? '*' : '**';
  return rule([`**W{${w}}${r}`, ...rows.map(q => `__${[...q].map(c => (c === 'a' ? '_' : c === '*' ? '*' : l)).join('')}${R}`), ...Array.from({ length: clear }, () => `__${'_'.repeat(w)}${wall ? '*' : '__'}`)].join('/'),
    [`${'*'.repeat(w + 2)}${r}`, ...rows.map(q => `**${q}${r}`), ...Array.from({ length: clear }, (_, i) => `**${mark && i === clear - 1 ? 'a' + mark + 'a'.repeat(w - 2) : 'a'.repeat(w)}${r}`)].join('/'));
};
const roomy = (l, rows, clear, mark) => wide(l, rows, clear, true, mark).repeat(3) + wide(l, rows, clear, false, mark);

/** Something at a wall of a bedroom where 4 x 3 m are bare. */
const nook = rows => rule(['W{8}', ...rows.map(q => `__${q.replace(/[^a]/g, 'B').replace(/a/g, '_').padEnd(6, '_')}`), ...Array(6 - rows.length).fill('_{8}')].join('/'), ['*{8}', ...rows.map(q => `**${q.replace(/a/g, '*').padEnd(6, '*')}`), ...Array(6 - rows.length).fill('*{8}')].join('/'));

/** Serves every room of letter l once: all of them are marked i, the first rule that fits puts its piece down and leaves one l, which floods the room.
 *  has(): this room has one already. */
const perRoom = (l, ...rules) => `<prl in="${l}" out="i"/>
  <markov>
    <all><rule in="${l}i" out="${l}${l}"/><rule in="${l}a" out="${l}U"/><rule in="Ui" out="U${l}"/><rule in="Ua" out="UU"/></all>
    ${rules.join('\n    ')}
  </markov>
  <prl><rule in="i" out="${l}"/><rule in="U" out="a"/></prl>`;
/** The rows of a piece, front last, with a before it and an unserved cell i of this very room at most five cells on: the room has one, l floods it. */
const has = (l, rows) => { const w = rows[0].length, all = '*'.repeat(w), x = c => c.padEnd(w, '*');
  return `<one>${[1, 2, 3, 4, 5].map(n => rule([...rows, ...Array.from({ length: n }, () => x('a')), x('i')].join('/'), [...rows.map(() => all), x(l), ...Array(n).fill(all)].join('/'))).join('')}</one>`; };
/** The same for a piece against a wall, corners first. `clear` = free rows before it, tried in this order. */
const store = (l, rows, ...clear) => clear.map(c => corner('i', rows, c, l) + against('i', rows, c, l)).join('');
/** A window looks at one kind of outdoors along its whole width: a rail never stands before one half of it. */
const glass = (steps, inside, w, out) => `<one${steps}>${['.', '^', 't'].map(o => rule(`${inside}/W{${w}}(/${o.repeat(3).padStart((w + 3) / 2, '*').padEnd(w, '*')}){2}`, out)).join('')}</one>`;
/** The main bath, n x 5 cells between its two end walls, the bedroom below it. A = no door here. */
const mainBath = (n, top, wash) => {
  const t = top.padEnd(wash ? n - 2 : n, 'i'), free = 'i'.repeat(t.length - 2), end = wash ? 'ZX' : '', keep = wash ? 'AA' : '', side = c => (wash ? c : '');
  return rule(`W{${n + 2}}${side('*')}(/Wi{${n}}W${side('A')}){3}(/Wi{${n}}W${side('*')}){2}/W{${n + 2}}${side('*')}/*B{${n}}*${side('*')}`,
    `*/*${t}${end}*${side('*')}(/*YZ${free}${end}*${side('*')}){2}/*ZZ${free}${keep}*${side('*')}/*AA${free}${keep}*${side('*')}/*/*`);
};
const SOURCE = `
<sequence values="^~F.WODHptcLKBAhSsXYZCRGfvNUia" origin="True" symmetry="(xy)">
  <union symbol="_" values="LKBAhSpfaiU"/>      <!-- any clear indoor floor -->
  <union symbol="J" values="LKBAhSp"/>          <!-- clear floor that is not an apron yet -->
  <union symbol="#" values="WODLKBAhSpfaiUR"/>  <!-- anything a piece of furniture may stand next to -->
  <union symbol="g" values="LKp"/>              <!-- the family rooms -->
  <union symbol="y" values="ha"/>
  <union symbol="V" values="vN"/>
  <union symbol="I" values="WDLKBAhSpfaiUvN"/>  <!-- everything that carries a slab -->
  <union symbol="u" values="hULKASBpfaitv"/>    <!-- open space below a wall: needs a beam -->
  <union symbol="b" values="UB"/>
  <union symbol="e" values=".ptci~"/>
  <union symbol="E" values=".ptci~f"/>
  <union symbol="0" values=".^t"/>          <!-- open air -->

  <!-- ============ 1. THE LOT ============ -->
  <one steps="1" in="~ ^ ^ ^" out="^ ^ ^ ~"/>
  <prl in="^ ^ ^ ^ ^ ^" out="* * * * * F"/>
  <prl in="***/*F*/***" out="***/*.*/***"/>
  <one steps="1" symmetry="()" in="~(/.){13}" out=".(/.){12}/~"/>
  <one steps="7" in="~." out=".~"/>

  <!-- ============ 2. THE GROUND FLOOR grows from the hall ============ -->
  <one steps="1" symmetry="(x)">${core('A', 4)}${core('A', 4)}${core('A', 5)}${core('K', 9)}${core('K', 10)}${core('K', 9)}${core('K', 10)}
  </one>
  <one steps="1" symmetry="(x)">${[3, 4, 5].flatMap(d => [9, 10, 11].map(w => beside(d, w, 'K'))).join('')}${[9, 10].flatMap(d => [...[10, 11, 12].map(w => along(d, w, 'L')), ...[9, 10, 9, 10].map(w => along(d, w, 'S'))]).join('')}
  </one>
  <one steps="1" symmetry="(x)">${[3, 4, 5].flatMap(d => [9, 10, 11].map(w => beside(d, w, 'L'))).join('')}${[9, 10].flatMap(d => [4, 5, 5].map(w => service(d, w))).join('')}
  </one>
  <!-- the walls that go up through all floors -->
  <one steps="1" symmetry="(x)">${[19, 20, 21].flatMap(n => [7, 7, 8].map(k => rule(`WW(/WL){${n}}/WW`, `*(/*){${n - k - 1}}/*~/*S(/*){${k}}`))).join('')}${[19, 20, 21].flatMap(n => [8, 9].map(k => rule(`WW(/WL){${n}}/WW`, `*(/*){${k - 1}}/*S/*~(/*){${n - k}}`))).join('')}
  </one>
  <one steps="1" symmetry="(x)">${[7, 8].map(k => rule(`WW(/WS){15}/WW`, `*/*p(/*){${k - 1}}/*~(/*){${14 - k}}/*`)).join('')}</one>
  <one steps="1" symmetry="(x)">${[5, 6].map(k => rule(`WW(/WA){15}/WW`, `*(/*){${k}}/*~/*f(/*){${13 - k}}/*`)).join('')}</one>
  ${walls('L', 'S', 'A')}
  <all><rule in="SL" out="SS"/><rule in="pS" out="pp"/><rule in="fA" out="ff"/></all>
  <!-- front door -->
  <one steps="1" symmetry="()" in="hhhh/hhhh/hhhh/WWWW/..../...." out="*/*/*/*DD*/*/*"/>

  <!-- ============ 3. THE FIRST FLOOR: the same walls, other rooms ============ -->
  <prl steps="1"><rule in="^ I" out="s *"/></prl>
  <prl steps="1" in="^ s" out="U *"/>
  <prl steps="1"><rule in="U^" out="W*"/><rule in="U*/*^" out="W*/**"/></prl>
  <prl steps="1"><rule in="U s W" out="W * *"/><rule in="U s D" out="W * *"/><rule in="U s y" out="h * *"/><rule in="U s K" out="B * *"/><rule in="U s A" out="A * *"/><rule in="U s f" out="t * *"/></prl>
  <!-- a straight flight along a wall of the hall, its foot near the front door, cuts its own hole: N treads, v air. In the slab layer N marks the top end. -->
  <one steps="1" symmetry="(x)">
    <rule in="${T('W{15}(/h{15}){6}'.replace(/\((.*?)\)\{(\d+)\}/g, (_, a, n) => a.repeat(n)).replace(/(.)\{(\d+)\}/g, (_, a, n) => a.repeat(n)))} ${T(['*'.repeat(15), ...Array(6).fill('s'.repeat(15))].join('/'))} ${T(['W'.repeat(15), ...Array(3).fill('hhh' + 'h'.repeat(9) + 'yyy'), ...Array(3).fill('h'.repeat(12) + 'yyy')].join('/'))}"
      out="${T(['*'.repeat(15), ...Array(3).fill('hhhvvvvvvvvvhhh'), ...Array(3).fill('h'.repeat(15))].join('/'))} ${T(['*'.repeat(15), ...Array(3).fill('***Nvvvvvvvv***'), ...Array(3).fill('*'.repeat(15))].join('/'))} ${T(['*'.repeat(15), ...Array(3).fill('***NNNNNNNNN***'), ...Array(3).fill('*'.repeat(15))].join('/'))}"/>
  </one>
  <!-- the main bedroom with its own bath (i), over kitchen and dining room -->
  <one steps="1" symmetry="(x)" in="BBB/WWW/AWh" out="*~*/*/*"/>
  <all><rule in="W~B" out="WW~"/><rule in="W~W" out="WWW"/></all>
  <one steps="1" symmetry="()" in="B/W/A" out="t/*/*"/>
  <all in="tB" out="tt"/>
  <one steps="1" symmetry="(x)">${[5].map(r => rule(`WW(/WB){17}`, `*(/*){${r - 1}}/*i/*~(/*){${16 - r}}`)).join('')}${[16, 17, 18, 19].flatMap(n => [5].map(r => rule(`WB{${n}}W/W{${n + 1}}*/Wh{6}W*{${n - 6}}`, `*{${n - r}}~i*{${r}}/*/*`))).join('')}
  </one>
  <!-- townhouse: hall bath and one bedroom in the strip -->
  <one steps="1" symmetry="(x)">${[4].map(k => rule(`WW(/WU){15}/WW`, `*/*A(/*){${k - 1}}/*~(/*){${14 - k}}/*`)).join('')}</one>
  <all><rule in="W~B" out="WW~"/><rule in="W~U" out="WW~"/><rule in="W~W" out="WWW"/></all>
  <all><rule in="iB" out="ii"/><rule in="AU" out="AA"/></all>
  <!-- a corner room stays unbuilt: roof terrace -->
  <one steps="1">
    <rule in="^^*/^WW/*WU" out="***/***/**t"/>
    ${rule('^^*/^WW/*W*', '***/***/***').repeat(2)}
  </one>
  <all in="tU" out="tt"/>
  <all in="tW^" out="*t*"/>
  <all in="*t*/tW^/*^*" out="***/*t*/***"/>

  <!-- ============ 4. THE GROUND FLOOR, walls that end at its ceiling ============ -->
  <one steps="1" symmetry="(x)">${[10, 11].map(k => rule(`WW(/WK){18}`, `*(/*){${k}}/*~/*p(/*){${16 - k}}`)).join('')}${[8, 9].map(k => rule(`WW(/WK){18}`, `*(/*){${k - 1}}/*p/*~(/*){${17 - k}}`)).join('')}${[16, 17, 18, 19].flatMap(n => [8, 9].flatMap(k => [`*{${k + 1}}~p*{${n - k - 1}}/*/*`, `*{${k}}p~*{${n - k}}/*/*`].map(o => rule(`WK{${n}}W/W{${n + 1}}*/Wh{6}WL{${n - 7}}*`, o)))).join('')}${[16, 17, 18, 19].flatMap(n => [9, 10].map(k => rule(`K{${n}}W/W{${n}}*/h{6}Wp{${n - 7}}*`, `*{${n - k - 2}}L~*{${k + 1}}/*/*`))).join('')}
  </one>
  ${walls('K')}
  <all><rule in="pK" out="pp"/><rule in="LK" out="LL"/></all>
  <!-- the study is a guest room in every other house -->
  <prl steps="1" symmetry="()" p="0.5" in="*WW/WSS/WSS" out="***/*B*/***"/>
  <all in="BS" out="BB"/>
  <!-- townhouse: a powder room cut out of the living room beside the hall -->
  <one steps="1" symmetry="(x)">${['K', 'p'].map(l => rule(`${l}*{7}/W{8}(/hWLLLLLL){3}(/*WLLLLLL){3}`, '*/*(/**AAAAW*){4}/**WWWWW*/*')).join('')}</one>
  ${arch('p', 'K')}
  ${arch('L', 'K')}
  ${arch('L', 'p')}

  <!-- ============ 5. TOP FLOOR ============ -->
  <prl steps="1" in="^ I" out="s *"/>
  <prl steps="1" p="0.8"
    in="^{17}(/^{17}){7} * *(/*hhhvvvvvvvvvhhh*){3}(/*h{15}*){3}/* *(/****vvvvvvvvN****){3}(/*){4}"
    out="W{17}(/WhhhvvvvvvvvvhhhW){3}(/Wh{15}W){3}/W{17} *(/****vvvvvvvvN****){3}(/*){4} *(/****NNNNNNNNN****){3}(/*){4} *"/>
  <one steps="1">
    <rule in="hhhh/WWWW/^^^^ */*/ssss */*/bbbb" out="*/*/U*** * *"/>
    <rule in="hhhW/WWWW/^^^* */*/sss* */*/bbb*" out="*/*/U*** * *"/>
  </one>
  <all in="U^ ss bb" out="*U ** **"/>
  <one steps="1">
    <rule in="hhhh/WWWW/^^^^ */*/ssss */*/AAAA" out="*/*/A*** * *"/>
    <rule in="hhhW/WWWW/^^^* */*/sss* */*/AAA*" out="*/*/A*** * *"/>
  </one>
  <all in="A^ ss AA" out="*A ** **"/>
  <prl steps="1"><rule in="U^ *s" out="*W **"/><rule in="U*/*^ **/*s" out="**/*W **/**"/><rule in="A^ *s" out="*W **"/><rule in="A*/*^ **/*s" out="**/*W **/**"/></prl>
  <prl steps="1" in="^ I" out="s *"/>
  <!-- beams under walls that stand on nothing, posts under corners that hang in the air -->
  <prl steps="1" in="W s u" out="* W *"/>
  <prl steps="1" in="^^/^W * */*t" out="* * */*W"/>

  <!-- bays of the family rooms, a porch over the front door -->
  <one steps="1">${[[7, 4], [9, 5], [6, 5]].flatMap(([w, d]) => ['L', 'L', 'K'].map(r => wing(w, d, r, r, true))).join('')}
  </one>
  <one steps="1" symmetry="(x)">${[[4, 4, 4], [2, 10, 4], [7, 7, 4], [6, 6, 5], [1, 5, 4]].map(p => porch(...p)).join('')}</one>

  <all in="ttt/~~~ sss/sss" out="*/ttt */*"/>              <!-- a sloping roof beside a terrace becomes part of it -->
  <prl steps="1" in="^ * ~" out="~ * *"/>    <!-- (and nobody climbs out of a window two floors above one) -->
  <!-- before any door is cut: the main bath, tub across one end, toilet and vanity on the wall away from the bed, washing machines at the other end
       if it lies back to back with the hall bath (elsewhere they have a laundry room, or stand in the long bath of the townhouse); a plant where each hall ends -->
  <one>${mainBath(9, 'ZZiYCZ', true)}${mainBath(10, 'ZZiYiCZ', true)}${mainBath(11, 'ZZiYiCZC', true)}</one>
  <one>${mainBath(8, 'ZZiYiCZ')}${[9, 10, 11, 12].map(n => mainBath(n, 'ZZiYiCZC')).join('')}</one>
  <one steps="3" symmetry="(x)">${['N', 'v'].map(q => rule(`${q.repeat(3)}hhhW/h{6}W/h{6}W/h{6}W/*****WW`, '*/*/*/*****G*/*')).join('')}</one>
  <one steps="1" symmetry="(x)" in="WWWW/fffW/fffW/fffW/fffW" out="*/XXX*/ZZZ*/*/*"/>

  <!-- ============ 6. DOORS ============ -->
  <one steps="1">${door('B', 'i')}</one>
  <one steps="1" symmetry="(x)"><rule in="A{9}W0/A{9}W0/A{9}W0/W{10}*" out="*/*{6}ZZZ**/*{6}XXX**/*"/></one>
  <prl in="B" out="U"/>
  <one steps="1">${door('h', 'K')}</one>
  <one steps="1">${door('h', 'p')}</one>
  <one steps="1">${door('h', 'L')}</one>
  <one steps="1">${door('h', 'S')}</one>
  <one steps="1">${rule('hhh*/WWWW/ffff/ffff/ffff', '*/*DD*/*/*/*')}${rule('hhh*/WWWW/fffW/fffW/fffW', '*/*DD*/*/*/*')}</one>
  <one steps="1">${door('L', 'S')}</one>
  <markov>
    <all><rule in="BU" out="BB"/><rule in="aA" out="aa"/></all>
    <one>${door('h', 'U', 'B')}${door('h', 'A', 'a')}</one>
  </markov>
  <!-- a second way out: from one bedroom into the next, from a bedroom into the hall bath (never into the main bath), from the bath into the laundry, from a guest room into the living room -->
  <prl in="B" out="U"/>
  <markov>
    <all in="BU" out="BB"/>
    <one><rule in="WUU*/WWWW/WUU*" out="*B**/*DD*/*B**"/></one>
    <one><rule in="WUU*/WWWW/UUUU" out="*B**/*DD*/*B**"/></one>
    <one><rule in="**UU***/*WWWWWW/hWaaaaa" out="**BB***/**DD***/*"/></one>
    <one>${door('L', 'U', 'B')}</one>
  </markov>
  <prl in="U" out="B"/>
  <one steps="1"><rule in="ffff/ffff/ffff/WWWW/aaaa" out="*/*/*/*DD*/*"/><rule in="Wfff/Wfff/Wfff/WWWW/aaaa" out="*/*/*/*DD*/*"/></one>
  <prl><rule in="i" out="A"/><rule in="a" out="A"/></prl>
  <prl steps="1" in="D/A/A/A" out="*/*/*/*"/>
  <!-- to the garden -->
  <one steps="1" in="..../..../WWWW/gggg" out="*tt*/*tt*/*DD*/*"/>
  <one steps="1"><rule in="..../..../WWWW/ffff/ffff/ffff" out="*tt*/*tt*/*DD*/*/*/*"/><rule in="..../..../WWWW/pppp" out="*tt*/*tt*/*DD*/*"/><rule in="..../..../WWWW/LLLL" out="*tt*/*tt*/*DD*/*"/></one>
  <!-- every flat roof beside a room gets a door and becomes a roof terrace -->
  <prl in="t s" out="^ *"/>
  <markov>
    <all in="ttt/^^^ sss/sss" out="*/ttt */*"/>
    <one in="*hhhh*/*WWWW*/*^^^^*/*^^^^* */*/*ssss*/*ssss*" out="*/**DD**/*tttt*/* */*/*/*"/>
    <one in="*BBBB*/*WWWW*/*^^^^*/*^^^^* */*/*ssss*/*ssss*" out="*/**DD**/*tttt*/* */*/*/*"/>
    <one in="hhhW/WWWW/^^^*/^^^* */*/sss*/sss*" out="*/*DD*/ttt*/* */*/*/*"/>
  </markov>
  <all in="t^ ss" out="*t **"/>
  <all in="ttt/~~~ sss/sss" out="*/ttt */*"/>      <!-- (and the porch beside it, if there is room to walk over; else a rail goes between) -->
  <!-- balconies -->
  <one steps="1"
    in="*BBBB*/WWWWWW/^^^^^^/^^^^^^/^^^^^^/^^^^^^ */*/^^^^^^/^^^^^^/^^^^^^/* */*/000000/000000/000000/*"
    out="*/**DD**/tttttt/tttttt/tttttt/* */*/ssssss/ssssss/ssssss/* *"/>

  <prl in="U" out="s"/>                      <!-- (a room that nobody can reach: level.js rejects the run) -->
  <!-- ============ 8. FURNITURE: the largest group of each room first, then what stands along the walls ============ -->
  <prl steps="1">                            <!-- aprons: free floor in front of doors and archways, and around the stairs -->
    <rule in="*DD/___/___/___" out="*/aaa/aaa/aaa"/>
    ${[4, 6].map(n => rule(`_{${n + 2}}/_{${n + 2}}/Wg{${n}}W/_{${n + 2}}/_{${n + 2}}`, `*a{${n}}*/*a{${n}}*/*/*a{${n}}*/*a{${n}}*`)).join('')}
  </prl>
  <prl steps="1"><rule in="Vyyy" out="*aaa"/><rule in="V***/*yyy/*yyy/*yyy" out="*/*aaa/*aaa/*aaa"/></prl>
  <!-- upstairs a window to the street comes first, before anything stands there -->
  <one steps="1" symmetry="()">${[1, 2].map(() => rule('* * *___*/*___*/WWWWW/*^^^*/*^^^*', '* * */*aaa*/*OOO*/*/*')).join('')}</one>
  <!-- halls: a bench under the coat hooks beside the stairs (six layers: only on the ground), a shelf or a window seat at the end of the top floor, plants -->
  <one steps="1" symmetry="(x)">${rule('* * * * * WWWW/Wyyy/Wyyy/Wyyy/WNNN', '* * * * * */*X**/*Y**/*X**/*')}</one>
  <one steps="1" symmetry="(x)">${['XXX', 'XYX'].map(q => rule('Wvvv/Wyyy/Wyyy/Wyyy/WWWW *vvv/*/*/*/*', `*/${[...q].map(c => `*${c}**`).join('/')}/* *`)).join('')}</one>
  <one steps="3" symmetry="(x)"><rule in="WVVV/Whhh/Whhh/Whhh/WWWW" out="*/*/*/*G**/*"/><rule in="WWWW/Whhh/Whhh/Whhh/Whhh" out="*/*G**/*/*/*"/><rule in="Whhh/Whhh/Whhh/Whhh/WWWW" out="*/*/*/*G**/*"/></one>
  <!-- kitchen: fridge, counter, stove, counter, sink, counter in one run -->
  ${perRoom('K', ...['XXCZZCZC/ZZ', 'XXCZZCZ/ZZ', 'CZCZZCXX/******ZZ'].map(s => { const [a, b] = s.split('/'), w = a.length, B = b.replace(/\*/g, 'a').padEnd(w, 'a'); return `<one in="*W{${w}}*/#i{${w}}#/#${B.replace(/Z/g, 'i').replace(/a/g, '_')}#/*_{${w}}*/*__i_{${w - 3}}*" out="*/*${a}*/*${B}*/*a{${w}}*/*aaKa{${w - 3}}*"/>`; }))}
  <!-- bathrooms: tub across the end, toilet and basin beside it (the main bath has its own already: the a marks that) -->
  <prl steps="1"><rule in="W/Y/A" out="*/*/a"/><rule in="YZA/YZA" out="**a/***"/></prl>
  ${perRoom('A', has('A', ['Y']), `<one>${[0, 1, 2].map(n => rule(`Y*${'/a*'.repeat(n)}/ai`, `**${'/**'.repeat(n)}/*A`)).join('')}</one>`, `<one>${[['WW'], ['__', 'WW'], ['__', '__', '**']].map(q => rule(`WWWWWWWW/Wii_i_iW/Wii____*/Wii____*/W______*${q.length > 1 ? `/W______*` : ''}/${q.at(-1)}******`, `*/*ZZaYaZ*/*YZaaaa*/*YZaaaa*/*ZZaaAa*${q.length > 1 ? '/*aaaaaa*' : ''}/*`)).join('')}${[0, 1].map(n => rule(`WWWWWWW/Wii_i_W/Wii___W/Wii__iW/W_____*${n ? '/W_____*' : ''}/WW*****`, `*/*ZZaYa*/*YZaaa*/*YZaaZ*/*ZZaAa*${n ? '/*aaaaa*' : ''}/*`)).join('')}</one>
    <one in="WWWWWWWWWW/Wii_iiiii_/Wii_______/Wii_______/Wii__i____" out="*/*ZZaYaCZCa/*YZaaaaaaa/*YZaaaaaaa/*ZZaaAaaaa"/>`,
    ...['YaCZC', 'YaZC', 'YaZ', 'ZCY'].map(q => against('i', [q], 2, 'A')),
    `<one in="*WWW*/#iii#/#___#/#___#" out="*/*YAZ*/*aaa*/*aaa*"/>`, `<one in="*WWW*/#ii_#/#___#/#___#" out="*/*YAZ*/*aaa*/*aaa*"/>`,
    against('i', ['YaZ'], 1, 'A'), against('i', ['ZCY'], 1, 'A'), against('i', ['Y'], 2, 'A'))}
  ${perRoom('A', '<one in="YY/ZZ/a*" out="*/*/A*"/>', against('i', ['ZYYZ', 'ZZZZ'], 2, 'A'))}
  <!-- bedrooms: a bed between two nightstands beside a built-in closet, or without the closet, or in a corner -->
  ${perRoom('B', against('i', ['CZZZCXXXX', 'aYYYaXZZX', 'aYYYaaaaa', 'aYYYaaaaa'], 3, 'B'), corner('i', ['ZZZCXXXX', 'YYYaXZZX', 'YYYaaaaa', 'YYYaaaaa'], 3, 'B'), against('i', ['ZZZCXXXX', 'YYYaXZZX', 'YYYaaaaa', 'YYYaaaaa'], 3, 'B'), corner('i', ['ZZZCZXZ', 'YYYaaaa', 'YYYaaaa', 'YYYaaaa'], 3, 'B'), against('i', ['CZZZCZXZ', 'aYYYaaaa', 'aYYYaaaa', 'aYYYaaaa'], 3, 'B'), against('i', ['CZZZC**', 'aYYYaaa', 'aYYYaaa', 'aYYYaaa'], 3, 'B'),
    `<one in="***WWWWW/***iiiiW/#___iiiW/#___iiiW/#___iiiW/#______#/#______#/#_i____#" out="*/***CZZZ*/*aaaYYY*/*aaaYYY*/*aaaYYY*/*aaaaaa*/*aaaaaa*/*aBaaaa*"/>`,
    against('i', ['CZZZ***', 'aYYY***', 'aYYYaaa', 'aYYYaaa'], 3, 'B'), corner('i', ['ZZZ', 'YYY', 'YYY', 'YYY'], 3, 'B'),
    corner('i', ['ZZZ', 'YYY', 'YYY', 'YYY'], 2, 'B'), against('i', ['ZZZ***', 'YYY***', 'YYYaaa', 'YYYaaa'], 2, 'B'), corner('i', ['ZZZ', 'YYY', 'YYY', 'YYY'], 1, 'B'))}
  <!-- living room: tv, rug with coffee table, sofa: from wall to wall, or the sofa stands free -->
  ${perRoom('L', `<one>
    ${[8, 9, 10, 11, 12, 13].map(n => rule(`WWWW/iiii(/____){${n - 5}}/_ii_/____/iiii/iiii/WWWW`, `*/XZX*/aLaa(/aaaa){${n - 7}}/RRRR/RXXR/RRRR/YYYY/XXXX/*`)).join('')}
    ${[8, 9, 10, 11, 12, 13].flatMap(n => ['iii_**', '***iii'].map(t => rule(`${t.replace(/[^*]/g, 'W')}/${t.replace('_', '*')}(/______){${n - 5}}/__ii__/______/*iiii*/*iiii*/*WWWW*`, `*/${t.replace('iii', 'XZX').replace('_', '*')}/aaLaaa(/aaaaaa){${n - 7}}/*RRRR*/*RXXR*/*RRRR*/*YYYY*/*XXXX*/*`))).join('')}
    ${[2, 3, 2, 3].map(g => rule(`*WWWW*/*iiii*(/*____*){${g}}/______/__ii__/______/_iiii_/_iiii_/______/______/______`, `*/*XZX**/*aLaa*(/*aaaa*){${g - 1}}/*RRRR*/*RXXR*/*RRRR*/*YYYY*/*XXXX*/*aaaa*/*aaaa*/*aaaa*`)).join('')}
  </one>`, `<one in="*WWWW*/#iiii#/#iiii#/*____*/*_i__*" out="*/*XXXX*/*YYYY*/*aaaa*/*aLaa*"/>`)}
  <!-- dining room: the table with its chairs in the open, two free cells on every side -->
  ${perRoom('p', `<one in="_{8}/_{8}/__iiii__/__iiii__/__iiii__/__iiii__/___i____/_{8}" out="*/*/**aCCa**/**XXXX**/**XXXX**/**aCCa**/***p****/*"/>`,
    `<one in="_{10}/_{10}/____ii____/__iiiiii__/___iiii___/____i_____/_{10}" out="*/*/****CC****/**CXXXXC**/**aXXXXa**/****p*****/*"/>`,
    `<one in="_{10}/_{10}/__iiiiii__/__iiiiii__/____i_____/_{10}" out="*/*/**CXXXXC**/**CXXXXC**/****p*****/*"/>`,
    against('i', ['CXXXXC', 'aXXXXa', 'aaCCaa'], 3, 'p'), against('i', ['CXXXXC', 'aXXXXa', 'aaCCaa'], 2, 'p'),
    `<one in="_{8}/_{8}/__iiii__/__iiii__/__iiii__/___i____/_{8}" out="*/*/**aCCa**/**XXXX**/**XXXX**/***p****/*"/>`,
    corner('i', ['CXXXX', 'CXXXX', 'aaCCa'], 2, 'p'), against('i', ['XXXXC', 'XXXXC', 'aCCaa'], 2, 'p'), corner('i', ['CXXXX', 'CXXXX'], 2, 'p'), against('i', ['CXXXXC', 'aXXXXa'], 2, 'p'), against('i', ['XXXX', 'XXXX', 'aCCa'], 2, 'p'))}
  <prl steps="1" in="DD**/***_/***_/***_" out="*/***a/***a/***a"/>      <!-- nobody parks a closet beside a door -->
  <!-- an armchair beside the rug, or along a wall -->
  <one steps="1"><rule in="_____*/___LLR/___LLR/_____*" out="*/***XY*/***XY*/*"/></one>
  <!-- closets for coats and toys, one in every bedroom, one for the study, a pantry in the kitchen, one for the china in the dining room -->
  ${perRoom('B', has('B', ['XXXX', 'XZZX']), `<one>${roomy('i', ['XXXX', 'XZZX'], 3, 'B')}</one>`, `<one>${roomy('i', ['XXX', 'XZX'], 3, 'B')}</one>`)}
  ${perRoom('B', has('B', ['XXXX', 'XZZX']), has('B', ['XXX', 'XZX']), store('B', ['ZXZ'], 3))}
  <one steps="1">${both('S', ['XXXXaXXXX', 'XXXXaXZZX', 'aCaaaaaaa'], 2)}</one>
  ${perRoom('S', has('S', ['XXXX', 'XXXX', '*C**']), `<one>${both('i', ['XXXX', 'XXXX', 'SCaa'], 2)}${rule('_{10}/_{10}/_{10}/___iiii___/___iiii___/___iiii___/_{10}/_{10}', '*/*/*/***XXXX***/***XXXX***/***SCaa***/*/*')}</one>`)}
  ${perRoom('S', has('S', ['XXXX', 'XZZX']), store('S', ['XXXX', 'XZZX'], 3))}
  <one steps="1">${both('K', ['XXXX', 'XZZX'], 3)}</one>
  <one steps="1">${roomy('K', ['XXXX', 'XZZX'], 3)}</one>      <!-- a broom closet in a big kitchen -->
  <one steps="1">${both('L', ['XXXX', 'XZZX'], 3)}</one>
  ${perRoom('L', '<one in="XYR/XYR/a**" out="*/*/L**"/>', store('L', ['XX', 'YY'], 2))}
  <one steps="1">${both('p', ['XXXX', 'XZZX'], 3)}</one>

  <!-- windows (hiders vault through them): some on two floors above each other, then one at least for each room by day -->
  <one steps="4">${['^', 't'].map(o => rule(`(***___***/){2}W{9}(/***${o}{3}***){2} * (***___***/){2}W{9}(/***...***){2}`, '(***aaa***/){2}***OOO***/*/* * (***aaa***/){2}***OOO***/*/*')).join('')}</one>
  ${perRoom('B', glass('', '*_i_*/*___*', 5, '*aBa*/*aaa*/*OOO*/*/*'))}
  ${['L', 'L', 'K', 'p', 'S'].map(l => glass(' steps="1"', `*_${l}_*/*___*`, 5, '*aaa*/*aaa*/*OOO*/*/*')).join('\n  ')}

  <!-- the rest: most of it starts in a corner -->
  ${perRoom('B', store('B', ['ZXZ'], 3))}
  ${perRoom('B', `<one>${roomy('i', ['XXXX', 'XZZX'], 3, 'B').repeat(2)}${roomy('i', ['XXXX', 'XXXX', 'aCaa'], 2, 'B')}</one>`)}
  ${perRoom('B', store('B', ['ZZ', 'YY'], 3))}
  <!-- a big bedroom with a bare corner gets a desk or an armchair -->
  <one steps="3">${nook(['XXXX', 'XXXX', 'aCaa'])}${nook(['XX', 'YY'])}</one>
  ${perRoom('A', `<one>${roomy('i', ['XXXX', 'XZZX'], 3, 'A')}</one>`)}
  ${perRoom('A', store('A', ['ZZ', 'YY'], 3))}
  ${perRoom('f', store('f', ['ZZ', 'YY'], 3, 2))}
  <one steps="1">${both('f', ['XXXX', 'XZZX'], 3)}</one>
  <one steps="1">${both('S', ['XXXXXX'], 3)}</one>
  <one steps="1">${both('S', ['XXX'], 3)}</one>
  <one steps="1">${both('S', ['XX', 'YY'], 3)}</one>
  <one steps="1">${both('L', ['XXX'], 3)}</one>
  <one steps="1">${both('p', ['XXX'], 3)}</one>
  <one steps="8" in="WW/CK" out="**/CC"/>
  ${perRoom('K', '<one in="_{9}/_{9}/_{9}/__iiii___/__iiii___/_{9}/_{9}/_{9}" out="*/*/*/**XXXX***/**XXXX***/***K*****/*/*"/>', store('K', ['XXXX', 'XXXX'], 3))}
  <one steps="6"><rule in="WWWW/WJ__/W__*/W_**" out="*/*G**/*/*"/></one>

  <!-- more windows wherever both sides are still clear, then rugs -->
  ${glass(' steps="10"', '***___***/***___***', 9, '*/*/***OOO***/*/*')}
  ${glass(' steps="12"', '*___*/*___*', 5, '*/*/*OOO*/*/*')}
  <one steps="6">${['*YYY**', '**YYY*'].map(q => rule(`${q}/_BBBB_/_BBBB_/_BBBB_/______`, '*/*RRRR*/*RRRR*/*RRRR*/*')).join('')}</one>
  <one steps="1"><rule in="______/_SSSS_/_SSSS_/_SSSS_/______" out="*/*RRRR*/*RRRR*/*RRRR*/*"/></one>
  <!-- aprons turn back into the floor of their room (kitchen first, then dining: the other side owns the archway) -->
  <prl steps="1">${[4, 6].map(n => rule(`_{${n + 2}}/W_{${n}}W/*_{${n}}*`, `*/*U{${n}}*/*`)).join('')}</prl>      <!-- a sill in each archway keeps the floors apart -->
  <prl steps="1" in="YYY/YYY/YYY/a**" out="*/*/*/B**"/>      <!-- (a bedroom that was all apron) -->
  <all in="Ka" out="KK"/>
  <all in="pa" out="pp"/>
  <all><rule in="La" out="LL"/><rule in="Ba" out="BB"/><rule in="Aa" out="AA"/><rule in="ha" out="hh"/><rule in="Va" out="*h"/><rule in="Sa" out="SS"/><rule in="fa" out="ff"/></all>
  <all><rule in="pU" out="pp"/><rule in="LU" out="LL"/></all>
  <all><rule in="KU" out="KK"/></all>
  <prl in="a" out="A"/>                      <!-- (a bathroom so small that all of it was apron) -->
  <prl in="~" out="^"/>

  <!-- ============ 9. GARDEN ============ -->
  <!-- driveway from the street, car parked on it -->
  <one steps="1" symmetry="(x)" in="F.{10}/F{11}" out="****cccccc*/*{11}"/>
  <all steps="16" symmetry="()" in="./c" out="c/c"/>
  <one steps="1" symmetry="()">
    <rule in="cccccc(/cccccc){9}" out="*/*XXXX*/*XXXX*/*ZZZZ*/*XXXX*/*XXXX*/*XXXX*/*ZZZZ*/*XYYX*/*"/>
    <rule in="cccccc(/cccccc){9}" out="*/*XYYX*/*ZZZZ*/*XXXX*/*XXXX*/*XXXX*/*ZZZZ*/*XXXX*/*XXXX*/*"/>
  </one>
  <!-- stone path from the front door (the only one without a patio) to the gate -->
  <one steps="1" symmetry="()">
    <rule in="WDDW/..../...." out="*/*ii*/*ii*"/>
    ${[3, 4, 5].map(n => rule(`WDDW(/tttt){${n}}/..../....`, `*(/****){${n}}/*ii*/*ii*`)).join('')}
    ${[2, 3, 4].map(n => rule(`WDDW(/tttt){${n}}/****/..../....`, `*(/****){${n + 1}}/*ii*/*ii*`)).join('')}
  </one>
  <one steps="1" symmetry="()" in=".{10}(/..........){3}/F{10}" out="****~~****(/****aa****){3}/*{10}"/>
  <markov>                                   <!-- (the path swallows its own ends, or it would be drawn again) -->
    <all><rule in="pi" out="pp"/><rule in="p~" out="pp"/></all>
    <path from="i" to="~" on="." color="p" inertia="True"/>
  </markov>
  <prl in="a" out="p"/>
  <prl steps="1" in="p." out="pp"/>
  <!-- patios spread from the garden doors -->
  <all steps="3" symmetry="(x)" in="t." out="tt"/>
  <all steps="3" symmetry="()"><rule in="t/." out="t/t"/><rule in="./t" out="t/t"/></all>
  <!-- shed: a crate, a bin to hide in, and a door -->
  <one steps="1" 
    in="* eeeeeeeeeeeeeee/eeeeeeeeeeeeeee/eeeeeeeeeeeeeee/eee.........eee/eee.........eee/eee.........eee/eee.........eee/eee.........eee/eee.........eee/eee.........eee/eeeeeeeeeeeeeee/eeeeeeeeeeeeeee/eeeeeeeeeeeeeee"
    out="*{15}(/*{15}){2}(/***s{9}***){7}(/*{15}){3} ***************/***************/***************/***WWWWWWWWW***/***WXXsssGGW***/***WXXsssXXW***/***WsssssssW***/***WsssssssW***/***WsssssssW***/***WWWDDWWWW***/*****iiii******/*****iiii******/***************"/>
  <markov>
    <all><rule in="pi" out="pp"/><rule in="ti" out="tp"/></all>
    <path from="i" to="pt" on="." color="p" inertia="True"/>
  </markov>
  <!-- pond -->
  <one steps="1" in=".{13}(/.............){10}" out="*{13}(/*************){4}/*****~~~*****(/*************){5}"/>
  <one steps="40" in="~." out="~~"/>
  <all in="*~*/~.~" out="***/*~*"/>
  <!-- hedges: loose screens and baffles off the fence that branch at right angles, never closing a lane narrower than 2 m -->
  <one steps="4" in="e{14}(/eeeeeeeeeeeeee){3}/eeee......eeee(/eeeeeeeeeeeeee){4}" out="*{14}(/**************){3}/****HHHHHH****(/**************){4}"/>
  <one steps="8" in="Fe{9}(/Feeeeeeeee){3}/F.....eeee(/Feeeeeeeee){4}" out="*{10}(/**********){3}/*HHHHH****(/**********){4}"/>
  <one steps="20" in="**e{9}(/**eeeeeeeee){3}/eH.....eeee(/**eeeeeeeee){4}" out="*{11}(/***********){3}/**HHHHH****(/***********){4}"/>
  <!-- hiding places against hedges, fences and house walls -->
  <one steps="1" in="***FFF***(/EEE...EEE){3}(/EEEEEEEEE){3}" out="*{9}/***XXX***/***XXX***/***XYX***(/*********){3}"/>
  <one steps="2" in="**WWWW**/EEE..EEE/EEE..EEE(/EEEEEEEE){3}" out="*{8}/***GG***/***XX***(/********){3}"/>
  <one steps="3" in="EEEEEEEEE(/EEEEEEEEE){2}(/EEE...EEE){3}(/EEEEEEEEE){3}" out="*{9}(/*********){2}(/***GGG***){3}(/*********){3}"/>
  <one steps="5">
    <rule in="***FFF***(/EEE...EEE){3}(/EEEEEEEEE){3}" out="*{9}(/***GGG***){3}(/*********){3}"/>
    <rule in="***HHH***(/EEE...EEE){3}(/EEEEEEEEE){3}" out="*{9}(/***GGG***){3}(/*********){3}"/>
  </one>
  <one steps="2" in="*WWWW*/EE..EE/EE..EE(/EEEEEE){3}" out="******/**XX**/**XX**(/******){3}"/>
  <!-- pots on the corners of terraces and balconies -->
  <one steps="5" in="^^^/^tt/^tt" out="*/*G*/*"/>
  <!-- trees, patio table, benches, rocks, lamps, flowers -->
  <one steps="10" in="EEEEEEE/EEEEEEE/EE...EE/EE...EE/EE...EE/EEEEEEE/EEEEEEE" out="*******/*******/**GGG**/**GXG**/**GGG**/*******/*******"/>
  <one steps="1" in="E{10}(/EEEEEEEEEE){2}(/EEEttttEEE){2}(/EEEEEEEEEE){3}" out="*{10}(/**********){2}(/***XXXX***){2}(/**********){3}"/>
  <one steps="2" in="*WWWWW*/EEtttEE(/*EEEEE*){3}" out="*******/**XYX**(/*******){3}"/>
  <one steps="3" in="EEEEEEEE/EEEEEEEE/EEEEEEEE/EEE..EEE/EEE..EEE/EEEEEEEE/EEEEEEEE/EEEEEEEE" out="********/********/********/***ZZ***/***ZZ***/********/********/********"/>
  <one steps="5" in="**EEEEE**/EEEEEEEEE/EEEE.EEEE/****p****" out="*********/*********/****Z****/*********"/>
  <prl steps="1" symmetry="(xy)"><rule in="W/." out="*/f" p="0.35"/><rule in="p/." out="*/f" p="0.12"/></prl>
</sequence>`;
export const HOUSE_YARD_XML = expand(SOURCE);
