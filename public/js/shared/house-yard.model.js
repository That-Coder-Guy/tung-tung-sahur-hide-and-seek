// HouseYard 3D
import { expand } from './expand.js';

/** Outer width and depth of a wing in cells. It stands against a wall with nothing but lawn in front, and a room behind that a door fits to. */
const WINGS = [[9, 7], [11, 6], [13, 8]];
function wing(w, d, none) {
  const side = '*'.repeat((w + 1) / 2), all = `*{${w + 8}}`, wall = e => `${side}qqqqqq${side}*/${e}W{${w}}${e}`, stay = `(/${all}){3}`;
  const sky = `${wall('****')}(/${all}){${d + 3}}`, lawn = `${wall('QQQQ')}(/.{${w + 8}}){${d + 3}}`;
  const room = `${all}/${all}(/****WU{${w - 2}}W****){${d - 1}}/****W{${w}}****${stay}`, over = c => `${all}/${all}(/****${c}{${w}}****){${d}}${stay}`;
  const rule = (above, out) => `
    <rule in="${above} * ${lawn}" out="${out}"/>`;
  return rule(sky, `${over('~')} ${over('s')} ${room}`) + rule('*', `* ${over('s')} ${room}`) + rule(sky, `${room} ${over('s')} ${room}`) + rule('*', '* * *').repeat(none);
}
const SOURCE = `
<sequence values="^~F.WODHptcLKBAhSsXYZCRGfvNUia" origin="True" symmetry="(xy)">
  <union symbol="_" values="LKBAhSaiU"/>      <!-- any clear indoor floor -->
  <union symbol="J" values="LKBAhS"/>        <!-- clear floor that is not an apron yet -->
  <union symbol="#" values="WODLKBAhSaiUR"/>  <!-- anything a piece of furniture may stand next to -->
  <union symbol="g" values="LK"/>            <!-- the two family rooms -->
  <union symbol="j" values="iLK"/>           <!-- rooms that are already connected, hall excluded -->
  <union symbol="y" values="ha"/>            <!-- hall, with or without apron -->
  <union symbol="V" values="vN"/>            <!-- a flight of stairs or the hole above it -->
  <union symbol="I" values="WDLKBAhSaiUvN"/> <!-- everything that carries a slab -->
  <union symbol="u" values="hULKAitv"/>      <!-- open space below a wall: needs a beam -->
  <union symbol="x" values="ihLK"/>          <!-- rooms with a door to the outside -->
  <union symbol="e" values=".ptci~"/>        <!-- open ground outside -->
  <union symbol="E" values=".ptci~f"/>       <!-- the same, flowers allowed -->
  <union symbol="q" values="LKUhA"/>         <!-- a room, before doors -->
  <union symbol="Q" values="W.tF"/>          <!-- beside a wing: no front door -->
  <union symbol="0" values=".^t"/>           <!-- outside a window -->

  <!-- ============ 1. THE LOT ============ -->
  <one steps="1" in="~ ^ ^ ^" out="^ ^ ^ ~"/>
  <prl in="^ ^ ^ ^ ^ ^" out="* * * * * F"/>
  <prl in="***/*F*/***" out="***/*.*/***"/>

  <!-- ============ 2. OUTLINE: a cross of two random lines through the peg fills out to a rectangle ============ -->
  <one steps="8" in="~." out=".~"/>
  <one steps="1"><rule in=".~." out="WWW"/><rule in="..~.." out="W{5}"/><rule in="...~..." out="W{7}"/></one>
  <one steps="27" in="WW." out="**W"/>
  <one steps="1">
    <rule in=".{3}/WWW/.{3}" out="*U*/***/*U*"/>
    <rule in="(.{5}/){2}W{5}(/.{5}){2}" out="(**U**/){2}*{5}(/**U**){2}"/>
    <rule in="(.{7}/){3}W{7}(/.{7}){3}" out="(***U***/){3}*{7}(/***U***){3}"/>
  </one>
  <one steps="21"><rule in="WU." out="**U"/><rule in="UU." out="**U"/></one>
  <prl in="W" out="U"/>
  <all in="*U/U." out="**/*U"/>
  <prl steps="1"><rule in="U." out="W*"/><rule in="U*/*." out="W*/**"/></prl>

  <!-- ============ 3. GROUND FLOOR ============ -->
  <!-- A wall grows from its tip ~, away from the wall behind it, until it hits another wall. -->
  <one steps="1" symmetry="(x)">             <!-- sometimes a wall across the back or one side of a long house first -->
    <rule in="WW(/WU){27}" out="*(/*){11}/*~(/*){15}"/>
    <rule in="W{28}/WU{27}" out="*/*{11}~*{16}"/>
    <rule in="W{28}/WU{27}" out="*/*"/>
  </one>
  <all><rule in="W~U" out="WW~"/><rule in="W~W" out="WWW"/></all>
  <!-- the hall: 3 m wide and at least 8 m long (room for a flight of stairs), from an outer wall at the street or the side to the wall opposite -->
  <one steps="1" symmetry="()">
    <rule in="(U{24}/){16}W{24}/.{24}" out="(*{24}/){15}*{8}~hhhhhh~*{8}/*{24}/*{24}"/>
    <rule in="(U{16}W/){16}W{17}/.{17}" out="(*{17}/){15}*{9}~hhhhhh*/*{17}/*{17}"/>
    <rule in="(WU{16}/){16}W{17}/.{17}" out="(*{17}/){15}*hhhhhh~*{9}/*{17}/*{17}"/>
    <rule in="U{16}W.(/U{16}W.){23}" out="*{18}(/*{18}){7}/*{15}~**(/*{15}h**){6}/*{15}~**(/*{18}){8}"/>
    <rule in=".WU{16}(/.WU{16}){23}" out="*{18}(/*{18}){7}/**~*{15}(/**h*{15}){6}/**~*{15}(/*{18}){8}"/>
  </one>
  <all><rule in="W~U" out="WW~"/><rule in="W~W" out="WWW"/></all>
  <all in="hU" out="hh"/>
  <!-- everything else is halved until no side is longer than 9 m -->
  <markov>
    <all><rule in="W~U" out="WW~"/><rule in="W~W" out="WWW"/></all>
    <one in="W{19}/U{19}" out="*{19}/*{9}~*{9}"/>
  </markov>
  <!-- living room, kitchen beside it -->
  <one steps="1" in="*hhhh***/W{8}/U{8}(/U{8}){7}" out="*/*/L*{7}(/*){7}"/>
  <all in="LU" out="LL"/>
  <one steps="1" in="LLLLLL/WWWWWW/U{6}(/U{6}){7}" out="*/*/K*{5}(/*){7}"/>
  <all in="KU" out="KK"/>
  <!-- front door: from the hall towards the street or the side -->
  <one steps="1" symmetry="()">
    <rule in="hhhh/hhhh/hhhh/WWWW/..../...." out="aaaa/aaaa/aaaa/*DD*/****/****"/>
    <rule in="hhhW..(/hhhW..){3}" out="aaa***/aaaD**/aaaD**/aaa***"/>
    <rule in="..Whhh(/..Whhh){3}" out="***aaa/**Daaa/**Daaa/***aaa"/>
  </one>

  <!-- L, T and U shapes: corner rooms given back to the garden, as a covered porch (t) or for good -->
  <one steps="1">
    <rule in="..*/.WW/*WU" out="***/***/**i"/>
    <rule in="..*/.WW/*W*" out="***/***/***"/>
  </one>
  <all in="iU" out="ii"/>
  <one steps="1"><rule in="i" out="t"/><rule in="i" out="*"/></one>
  <all in="ti" out="tt"/>
  <all in="tW." out="*t*"/>
  <all in="*t*/tW./*.*" out="***/*t*/***"/>
  <one steps="1">
    <rule in="..*/.WW/*WU" out="***/***/**i"/>
    <rule in="..*/.WW/*W*" out="***/***/***"/>
  </one>
  <all in="iU" out="ii"/>
  <all><rule in="iW." out="i.."/><rule in="iWi" out="i.i"/></all>
  <all in="*.*/.W./*.*" out="***/*.*/***"/>
  <prl in="i" out="."/>

  <!-- ============ 4. FIRST FLOOR ============ -->
  <prl steps="1"><rule in="^ I" out="s *"/><rule in="^ t" out="s *"/></prl>
  <prl steps="1" in="^ s" out="U *"/>
  <prl steps="1"><rule in="U^" out="W*"/><rule in="U*/*^" out="W*/**"/></prl>
  <!-- the walls of the hall are carried up -->
  <prl steps="1"><rule in="U* ** Wy" out="W* ** **"/><rule in="U*/** **/** W*/*y" out="W*/** **/** **/**"/></prl>
  <!-- a straight flight along a wall of the hall cuts its own hole: N treads, v air. In the slab layer N marks the top end. -->
  <one steps="1"
    in="W{15}(/U{15}){6} *{15}(/s{15}){6} W{15}(/yyyh{9}yyy){3}(/y{15}){3}"
    out="*(/hhhvvvvvvvvvhhh){3}(/h{15}){3} *(/***vvvvvvvvN***){3}(/*){3} *(/***NNNNNNNNN***){3}(/*){3}"/>
  <all in="hU" out="hh"/>
  <!-- the far end of a long hall becomes a room of its own, on both floors -->
  <one>${[16, 17, 18, 19, 20, 21, 22].map(n => `<rule in="*W{${n}}W/Vh{${n}}W(/*h{${n}}W){5}" out="*/*{4}~U*{${n - 4}}(/*){5}"/>`).join('')}</one>
  <one steps="2">${[9, 10, 11, 12, 13, 14, 15].map(n => `<rule in="*W{${n}}W/Vh{${n}}W(/*h{${n}}W){5}" out="*/*{4}~U*{${n - 4}}(/*){5}"/>`).join('')}</one>
  <all><rule in="W~h" out="WW~"/><rule in="W~W" out="WWW"/></all>
  <all in="Uh" out="UU"/>
  <one in="UUU/UWW/UWh" out="*~*/*/*"/>      <!-- no room bends around a corner of the hall -->
  <all><rule in="W~U" out="WW~"/><rule in="W~W" out="WWW"/></all>
  <!-- a bathroom, 2.5 m wide, in a corner of the rooms upstairs -->
  <one steps="1">${[8, 9, 10, 11, 12, 13].map(d => `
    <rule in="W{14}(/WU{13}){${d}}/W{14} */*s*{12}(/*){${d}}" out="*/*A*{4}~*{7}(/*){${d}} *"/>`).join('')}
    <rule in="*{14}/W{14}(/WU{13}){14} */*/*s*{12}(/*){13}" out="*/*(/*A{5}W*{7}){7}/*W{6}*{7}(/*){6} *"/>
    <rule in="*y{4}*{9}/W{14}(/WU{13}){14} */*/*s*{12}(/*){13}" out="*/*(/*A{5}W*{7}){7}/*W{6}*{7}(/*){6} *"/>
  </one>
  <all><rule in="W~U" out="WW~"/><rule in="W~W" out="WWW"/></all>
  <all in="AU" out="AA"/>
  <!-- rooms: a wall that stands on a wall, then whatever is still longer than 9 m is halved (over a beam) -->
  <one steps="1" in="W{13}/U{13} * *{13}/******W******" out="*{13}/******~****** * *"/>
  <all><rule in="W~U" out="WW~"/><rule in="W~W" out="WWW"/></all>
  <markov>
    <all><rule in="W~U" out="WW~"/><rule in="W~W" out="WWW"/></all>
    <one in="W{19}/U{19}" out="*/*{9}~*{9}"/>
  </markov>
  <!-- a corner room stays unbuilt: roof terrace -->
  <one steps="1">
    <rule in="^^*/^WW/*WU" out="***/***/**t"/>
    <rule in="^^*/^WW/*W*" out="***/***/***"/>
  </one>
  <all in="tU" out="tt"/>
  <all in="tW^" out="*t*"/>
  <all in="*t*/tW^/*^*" out="***/*t*/***"/>

  <!-- wings: rooms built onto an outer wall, one or two storeys high, so that hardly any house is a plain box. The low ones get a sloping
       roof (~ keeps windows and doors away from it) or stay flat and become a terrace. Rules that build nothing are the chance of no wing. -->
  <one steps="1">${WINGS.map(([w, d]) => wing(w, d, 1)).join('')}
  </one>
  <one steps="1">${WINGS.map(([w, d]) => wing(w, d, 6)).join('')}
  </one>

  <!-- ============ 5. TOP FLOOR: a second flight above the first, and rooms that stand on the walls of the rooms below ============ -->
  <prl steps="1" in="^ I" out="s *"/>
  <prl steps="1" p="0.7"
    in="^{17}(/^{17}){7} * *(/*hhhvvvvvvvvvhhh*){3}(/*h{15}*){3}/* *(/****vvvvvvvvN****){3}(/*){4}"
    out="W{17}(/WhhhvvvvvvvvvhhhW){3}(/Wh{15}W){3}/W{17} *(/****vvvvvvvvN****){3}(/*){4} *(/****NNNNNNNNN****){3}(/*){4} *"/>
  <one steps="1">
    <rule in="hhhh/WWWW/^^^^ */*/ssss */*/UUUU" out="*/*/U*** * *"/>
    <rule in="hhhW/WWWW/^^^* */*/sss* */*/UUU*" out="*/*/U*** * *"/>
  </one>
  <all in="U^ ss UU" out="*U ** **"/>
  <one steps="1">
    <rule in="hhhh/WWWW/^^^^ */*/ssss */*/UUUU" out="*/*/U*** * *"/>
    <rule in="hhhW/WWWW/^^^* */*/sss* */*/UUU*" out="*/*/U*** * *"/>
    <rule in="hhhh/WWWW/^^^^ */*/ssss */*/UUUU" out="* * *"/>
  </one>
  <all in="U^ ss UU" out="*U ** **"/>
  <prl steps="1"><rule in="U^ *s" out="*W **"/><rule in="U*/*^ **/*s" out="**/*W **/**"/></prl>
  <prl steps="1" in="^ I" out="s *"/>
  <prl in="A" out="U"/>
  <!-- beams under walls that stand on nothing, posts under corners that hang in the air -->
  <prl steps="1" in="W s u" out="* W *"/>
  <prl steps="1" in="^^/^W * */*t" out="* * */*W"/>

  <!-- ============ 6. DOORS on all floors: a spanning tree first (U = not reachable yet), then loops ============ -->
  <one steps="1" in="LLLLLL/WWWWWW/KKKKKK" out="*/*LLLL*/*"/>   <!-- open archway -->
  <one steps="1" in="hhhh/WWWW/gggg" out="*/*DD*/*"/>
  <markov>
    <all in="iU" out="ii"/>
    <one in="hhhh/WWWW/UUUU" out="*/*DD*/*ii*"/>
    <one in="hhhW/WWWW/UUU*" out="*/*DD*/*ii*"/>
    <one in="jjjj/WWWW/UUUU" out="*/*DD*/*ii*"/>
    <one in="UUUU/WWWW/..../...." out="*ii*/*DD*/*tt*/*tt*"/>     <!-- behind the stairs: only from the garden -->
  </markov>
  <one steps="3" in="jjjjjjjj/WWWWWWWW/iiiiiiii" out="*/***DD***/*"/>
  <!-- to the garden -->
  <one steps="1" in="..../..../WWWW/gggg" out="*tt*/*tt*/*DD*/*"/>
  <one steps="1" in="*xxxx*/*WWWW*/*....*/*....*" out="*/**DD**/**tt**/**tt**"/>
  <!-- every flat roof beside a room gets a door and becomes a roof terrace: no terrace without a way in, no roof out of Sahur's reach -->
  <prl in="t s" out="^ *"/>
  <markov>                                   <!-- (3 cells wide or it is no way through) -->
    <all in="ttt/^^^ sss/sss" out="*/ttt */*"/>
    <one in="*xxxx*/*WWWW*/*^^^^*/*^^^^* */*/*ssss*/*ssss*" out="*/**DD**/*tttt*/* */*/*/*"/>
  </markov>
  <all in="t^ ss" out="*t **"/>
  <one steps="2" in="xxxxxx/WWWWWW/tttttt/tttttt" out="*/**DD**/*/*"/>
  <!-- balconies -->
  <one steps="2"
    in="*xxxx*/WWWWWW/^^^^^^/^^^^^^/^^^^^^/^^^^^^ */*/^^^^^^/^^^^^^/^^^^^^/* */*/000000/000000/000000/*"
    out="*/**DD**/tttttt/tttttt/tttttt/* */*/ssssss/ssssss/ssssss/* *"/>

  <!-- ============ 7. WHAT THE ROOMS ARE ============ -->
  <!-- upstairs: the narrowest room is the bathroom, and what lies under it becomes one too if it is small -->
  <one steps="1"><rule in="W{5}/WiiiW/*iii* */*sss*/*" out="*/**A**/* *"/><rule in="W{6}/Wi{4}W/*iiii* */*ssss*/*" out="*/**A***/* *"/><rule in="W{7}/Wi{5}W/*iiiii* */*sssss*/*" out="*/***A***/* *"/><rule in="W{8}/Wi{6}W/*iiiiii* */*ssssss*/*" out="*/***A****/* *"/></one>
  <all in="Ai" out="AA"/>
  <one steps="1"><rule in="***A***** * Wi{7}W" out="* * ***A*****"/><rule in="***A**** * Wi{6}W" out="* * ***A****"/><rule in="***A*** * Wi{5}W" out="* * ***A***"/></one>
  <all in="Ai" out="AA"/>
  <!-- one study per house on the ground floor and one above, everything else is a bedroom -->
  <one steps="1" in="* * * * * i" out="* * * * * S"/>
  <all in="Si" out="SS"/>
  <one steps="2" in="i * * *" out="B * * *"/>
  <all in="Bi" out="BB"/>
  <one steps="1"><rule in="i" out="S"/><rule in="i" out="B"/></one>
  <all><rule in="Si" out="SS"/><rule in="Bi" out="BB"/></all>
  <prl in="i" out="B"/>

  <prl in="U" out="s"/>                      <!-- (a room that nobody can reach: level.js rejects the run) -->
  <!-- ============ 8. FURNITURE ============ -->
  <prl steps="1"><rule in="Vyyy" out="*aaa"/><rule in="V***/*yyy/*yyy/*yyy" out="*/*aaa/*aaa/*aaa"/></prl>   <!-- room to walk around the stairs -->
  <prl steps="1">
    <rule in="*DD/___/___/___" out="*/aaa/aaa/aaa"/><rule in="*DD*/____/____/____/____" out="*/****/****/****/*aa*"/>
    <rule in="LLLL/KKKK/KKKK/KKKK" out="****/aaaa/aaaa/aaaa"/>
    <rule in="KKKKKK/WLLLLW/*LLLL*/*LLLL*/*LLLL*" out="******/******/*aaaa*/*aaaa*/*aaaa*"/>
  </prl>

  <!-- kitchen: fridge, counter, stove, counter, sink, counter; then the counter grows along the wall;
       a table to run around, a laundry basket, a pantry shelf -->
  <prl in="K" out="i"/>
  <markov>
    <all><rule in="Ki" out="KK"/><rule in="Ka" out="KU"/><rule in="Ui" out="UK"/><rule in="Ua" out="UU"/></all>
    <one in="*WWWWWWWW*/#iiiiiiii#/#ii______*/*________*/*________*/*__*_i****" out="*/*XXCZZCZC*/*ZZ*******/*aaaaaaaa*/*aaaaaaaa*/*aa**K****"/>
    <one in="*W{7}*/#i{7}#/#ii_____*/*_______*/*_______*/*__*_i***" out="*/*XXCZZCZ*/*ZZ******/*a{7}*/*a{7}*/*aa**K***"/>
    <one in="*W{6}*/#i{6}#/#ii____*/*______*/*______*/**_i_***" out="*/*XXCZZC*/*ZZ*****/*a{6}*/*a{6}*/**aKa***"/>
    <one in="*W{5}*/#i{5}#/#ii___*/*_____*/*__i__*" out="*/*XXCZZ*/*ZZ****/*a{5}*/*aaKaa*"/>
    <one in="W{8}/Wi{6}#/Wi___ii#/Wi______/W_______/*____i__" out="*/*CZZCXX*/*ZaaaZZ*/*Caaaaaa/*aaaaaaa/****aKaa"/>   <!-- or around a corner -->
  </markov>
  <prl><rule in="i" out="K"/><rule in="U" out="a"/></prl>
  <!-- bathroom -->
  <one steps="1" in="*WWWW*/#AAAA#/#AAAA#/#____#/#____#/#____#" out="******/*ZYYZ*/*ZZZZ*/*aaaa*/*aaaa*/*aaaa*"/>
  <one steps="1" in="*W*/#A#/#_#/#_#/#_#" out="***/*Y*/*a*/*a*/*a*"/>
  <one steps="1" in="*W*/#A#/#_#/#_#/#_#" out="***/*Z*/*a*/*a*/*a*"/>
  <one steps="1" in="*WW*/#AA#/#AA#/#__#/#__#/#__#" out="****/*ZZ*/*YY*/*aa*/*aa*/*aa*"/>

  <!-- bedrooms: mark all of them i (empty), place one piece, and let B flood the room it is in -->
  <prl in="B" out="i"/>
  <markov>
    <all><rule in="Bi" out="BB"/><rule in="Ba" out="BU"/><rule in="Ui" out="UB"/><rule in="Ua" out="UU"/></all>
    <one in="*WWW*/#iii#/#iii#/#iii#/#iii#/#___#/#___#/#_i_#" out="*****/*ZZZ*/*YYY*/*YYY*/*YYY*/*aaa*/*aaa*/*aBa*"/>
    <one in="*WWWWW/#iiiiW/#iiiiW/#iiiiW/#____#/#____#/#_i__#" out="*/*YYYZ*/*YYYZ*/*YYYZ*/*aaaa*/*aaaa*/*aBaa*"/>   <!-- or in a corner -->
  </markov>
  <prl><rule in="i" out="S"/><rule in="U" out="a"/></prl>                      <!-- no room for a bed: a study -->
  <!-- windows (hiders vault through them): first some on two floors above each other -->
  <one steps="4"
    in="***___***/***___***/W{9}/***000***/***000*** * ***___***/***___***/W{9}/***...***/***...***"
    out="***aaa***/***aaa***/***OOO***/*/* * ***aaa***/***aaa***/***OOO***/*/*"/>
  <one steps="4" in="***___***/***___***/W{9}/***000***/***000***" out="***aaa***/***aaa***/***OOO***/*/*"/>

  <prl in="B" out="i"/>
  <markov>
    <all><rule in="Bi" out="BB"/><rule in="Ba" out="BU"/><rule in="Ui" out="UB"/><rule in="Ua" out="UU"/></all>
    <one in="*WWW*/#iii#/#iii#/#___#/#___#/#_i_#" out="*****/*XXX*/*XZX*/*aaa*/*aaa*/*aBa*"/>
  </markov>
  <prl><rule in="i" out="B"/><rule in="U" out="a"/></prl>
  <one steps="4">                            <!-- plus some extras -->
    <rule in="*WWW*/#BBB#/#___#/#___#/#___#" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>
    <rule in="*WW*/#BB#/#BB#/#__#/#__#/#__#" out="****/*XX*/*YY*/*aa*/*aa*/*aa*"/>
  </one>
  <one steps="2" in="*WW*/#BB#/#BB#/#__#/#__#/#__#" out="****/*ZZ*/*YY*/*aa*/*aa*/*aa*"/>
  <one steps="2" in="*____*/_BBBB_/_BBBB_/_BBBB_/#____#" out="******/*RRRR*/*RRRR*/*RRRR*/******"/>

  <!-- a desk at the wall of a large bedroom -->
  <one steps="2" in="*WWWW*/#BBBB#/#BBBB#/#____#/#____#/#____#/#____#" out="******/*XXXX*/*XXXX*/*aaaa*/*aaaa*/******/******"/>

  <one steps="4" in="WW/CK" out="**/CC"/>
  <one steps="1" in="__________/__________/__________/___KKKK___/___KKKK___/__________/__________/__________" out="**********/**********/**********/***XXXX***/***XXXX***/**********/**********/**********"/>
  <one steps="1" in="*WW*/#KK#/#KK#/#__#/#__#/#__#" out="****/*ZZ*/*YY*/*aa*/*aa*/*aa*"/>
  <one steps="1" in="*WWW*/#KKK#/#___#/#___#/#___#" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>

  <!-- living room: tv, rug and a free-standing sofa to run around -->
  <prl in="L" out="i"/>
  <markov>
    <all><rule in="Li" out="LL"/><rule in="La" out="LU"/><rule in="Ui" out="UL"/><rule in="Ua" out="UU"/></all>
    <one
      in="***WWWW***/***iiii***/***iiii***/___iiii___/___iiii___/___iiii___/___iiii___/___iiii___/__________/__________/____i_____"
      out="*/***XZX****/*/***RRRR***/***RRRR***/***RRRR***/***YYYY***/***XXXX***/*/*/****L*****"/>
    <one in="WWWW/iiii/____/____/____/____/iiii/iiii/WWWW" out="*/*XZX/aaaa/aaaa/aaaa/aaLa/YYYY/XXXX/*"/>   <!-- small room: sofa against the wall -->
    <one in="WWWW/iiii/____/____/____/____/____/iiii/iiii/WWWW" out="*/*XZX/aaaa/aaaa/aaaa/aaLa/aaaa/YYYY/XXXX/*"/>
    <one in="W{8}/W#iii___/W_______/Wii_____/Wii_____/Wii_____/Wii_____/*#______" out="*/**XZXaaa/*aaaaaaa/*XYaaaaa/*XYaLaaa/*XYaaaaa/*XYaaaaa/*"/>   <!-- or around a corner -->
    <one in="*WWWW*/#iiii#/#iiii#/#____#/#____#/#__i_#" out="*/*XXXX*/*YYYY*/*aaaa*/*aaaa*/*aaLa*"/>
  </markov>
  <prl><rule in="i" out="L"/><rule in="U" out="a"/></prl>
  <one steps="1" in="*WWW*/#LLL#/#LLL#/#___#/#___#/#___#" out="*****/*XXX*/*XZX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="2" in="*WWW*/#LLL#/#___#/#___#/#___#" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="1" in="__________/__________/__________/___LLLL___/___LLLL___/__________/__________/__________" out="**********/**********/**********/***XXXX***/***XXXX***/**********/**********/**********"/>
  <one steps="2" in="*WW*/#LL#/#LL#/#__#/#__#/#__#" out="****/*XX*/*YY*/*aa*/*aa*/*aa*"/>

  <!-- study: a desk in the middle of the room, a rug, a cabinet, shelves, an armchair -->
  <one steps="2" in="__________/__________/__________/___SSSS___/___SSSS___/__________/__________/__________" out="**********/**********/**********/***XXXX***/***XXXX***/**********/**********/**********"/>
  <one steps="1" in="*____*/_SSSS_/_SSSS_/_SSSS_/#____#" out="******/*RRRR*/*RRRR*/*RRRR*/******"/>
  <one steps="3" in="*WWW*/#SSS#/#SSS#/#___#/#___#/#___#" out="*****/*XXX*/*XZX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="2" in="*WWW*/#SSS#/#___#/#___#/#___#" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="1" in="*WW*/#SS#/#SS#/#__#/#__#/#__#" out="****/*XX*/*YY*/*aa*/*aa*/*aa*"/>

  <!-- coat wardrobe and shelves in the halls, plants in free corners -->
  <one steps="2" in="*WWW*/#hhh#/#hhh#/#___#/#___#/#___#" out="*/*XXX*/*XZX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="2" in="*WWW*/#hhh#/#___#/#___#/#___#" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="6"><rule in="WWW/WJ_/W__" out="***/*G*/***"/></one>


  <!-- more windows wherever both sides are still clear -->
  <one steps="10" in="***___***/***___***/W{9}/***000***/***000***" out="*/*/***OOO***/*/*"/>

  <one steps="2" in="ZYYZ/ZZZZ/____" out="*/*/*AA*"/>     <!-- (a small bathroom may be all apron by now) -->
  <!-- aprons turn back into the floor of their room (kitchen first: it owns its side of the archway) -->
  <all in="Ka" out="KK"/>
  <all><rule in="La" out="LL"/><rule in="Ba" out="BB"/><rule in="Aa" out="AA"/><rule in="ha" out="hh"/><rule in="Va" out="*h"/><rule in="Sa" out="SS"/></all>

  <prl in="a" out="S"/>                      <!-- (a room so small that all of it was apron) -->
  <prl in="~ s" out="^ *"/>                  <!-- (the lean-to roofs of the wings) -->

  <!-- ============ 9. GARDEN ============ -->
  <!-- driveway from the street, car parked on it -->
  <one steps="1" symmetry="(x)" in="F.{10}/F{11}" out="****cccccc*/*{11}"/>
  <all steps="16" symmetry="()" in="./c" out="c/c"/>
  <one steps="1" symmetry="()">
    <rule in="cccccc(/cccccc){9}" out="*/*XXXX*/*XXXX*/*ZZZZ*/*XXXX*/*XXXX*/*XXXX*/*ZZZZ*/*XYYX*/*"/>
    <rule in="cccccc(/cccccc){9}" out="*/*XYYX*/*ZZZZ*/*XXXX*/*XXXX*/*XXXX*/*ZZZZ*/*XXXX*/*XXXX*/*"/>
  </one>
  <!-- stone path from the front door (the only one without a patio) to the gate -->
  <one steps="1" in="WDDW/..../...." out="*/*ii*/*ii*"/>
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
