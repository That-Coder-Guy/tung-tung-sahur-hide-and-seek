// HouseYard: the MarkovJunior model behind every map of the game (80 x 80 cells of 0.5 m, y grows
// towards the street). One <sequence> of rewrite rules draws the lot, the house, its rooms, doors,
// windows and furniture, then the garden. level.js only reads the result.
//
// How to read it: a rule replaces an occurrence of `in` by `out`; rows are separated by "/", "*" means
// any / unchanged. <one> rewrites one random match per step, <all> every match that does not overlap,
// <prl> all of them at once; each repeats until nothing matches (or `steps` is used up), then the
// sequence moves on. <markov> always restarts from its first child that applies.
// "W{3}" is shorthand for "WWW" and "(/U){3}" for "/U/U/U"; both are expanded before parsing
// (tools/export-model.mjs writes the plain XML that the original MarkovJunior runs).
//
// Final letters
//   F fence   W wall   O window   D door   H hedge   . grass   p path   t patio   ~ water   c driveway
//   L living  K kitchen  B bedroom  A bathroom  h hall  S study  s shed floor
//   X wood  Y fabric  Z enamel  G leaves (furniture and plants are drawn with these four, see SHAPES
//   in level.js)  C counter  R rug  l lamp  f flowers
// Working letters, gone at the end: q r i U a. "a" is an apron: floor that must stay clear.
const SOURCE = `
<sequence values="Fq.WODHpt~cLKBAhSsXYZCRGflaiUr" origin="True">
  <union symbol="_" values="LKBAhSai"/>      <!-- any clear indoor floor -->
  <union symbol="J" values="LKBAhS"/>        <!-- clear floor that is not an apron yet -->
  <union symbol="#" values="WODLKBAhSaiR"/>  <!-- anything a piece of furniture may stand next to -->
  <union symbol="g" values="LK"/>            <!-- the two family rooms -->
  <union symbol="j" values="iLK"/>           <!-- rooms that are already connected, hall excluded -->
  <union symbol="u" values="U.LKA"/>         <!-- not the hall -->
  <union symbol="e" values=".ptcq~"/>        <!-- open ground outside -->
  <union symbol="E" values=".ptcq~f"/>       <!-- the same, flowers allowed -->
  <union symbol="n" values="LKAh"/>          <!-- rooms that always stay -->

  <!-- ============ 1. THE LOT: everything starts as fence, the inside becomes grass ============ -->
  <prl in="***/*F*/***" out="***/*.*/***"/>

  <!-- ============ 2. HOUSE OUTLINE: four walls at random distances from the centre peg q ============ -->
  <all in="q.{24}" out="*{21}iiii" symmetry="(x)" steps="1"/>
  <all>                                      <!-- keep one post out of each group of four -->
    <rule in="iiii" out="r..."/>
    <rule in="iiii" out=".r.."/>
  </all>
  <all in="r/." out="r/r" symmetry="(y)"/>   <!-- side walls run from fence to fence -->
  <all symmetry="()" steps="1">
    <rule in="q(/.){21}" out="*(/*){17}(/i){4}"/>
    <rule in="(./){18}q" out="(i/){4}(*/){14}*"/>
  </all>
  <all>
    <rule in="i/i/i/i" out="U/././."/>
    <rule in="i/i/i/i" out="./U/./."/>
  </all>
  <all in="U." out="UU" symmetry="(x)"/>     <!-- front and back walls run between the side walls -->
  <all in="r/F" out="./F" symmetry="(y)"/>   <!-- trim what sticks out past the corners -->
  <all in="*.*/.r." out="***/*.*" symmetry="(y)"/>
  <prl><rule in="r" out="W"/><rule in="U" out="W"/></prl>
  <one in="q" out="U"/>
  <all in="U." out="UU"/>

  <!-- ============ 3. FLOOR PLAN: family zone L, corridor h, the rest U ============ -->
  <!-- A wall grows from its tip r, away from the wall behind it, until it hits another wall. -->
  <one steps="1" symmetry="(x)">             <!-- family zone at one side of the house, or across the back -->
    <rule in="W{17}/WU{16}" out="*{17}/WU{13}LrU"/>
    <rule in="W{18}/WU{17}" out="*{18}/WU{14}LrU"/>
    <rule in="W{19}/WU{18}" out="*{19}/WU{15}LrU"/>
    <rule in="WW(/WU){14}" out="**(/**){11}/*L/*r/**"/>
    <rule in="WW(/WU){15}" out="**(/**){12}/*L/*r/**"/>
  </one>
  <all><rule in="WrU" out="WWr"/><rule in="WrW" out="WWW"/></all>
  <all in="LU" out="LL"/>
  <!-- the corridor leaves the family zone at a right angle, at least 6 m from either end -->
  <one steps="1" in="U{12}UUUUUUU{12}/W{30}/*{14}LL*{14}" out="*{12}rhhhhr*{12}/*{30}/*{30}"/>
  <all><rule in="WrU" out="WWr"/><rule in="WrW" out="WWW"/></all>
  <all in="hU" out="hh"/>
  <!-- if it does not reach the street side, a vestibule connects it to the front wall -->
  <one steps="1" symmetry="(x)">
    <rule in="*{10}hhhh*{10}/W{24}/U{24}" out="*{10}hhhh*{10}/*{10}hhhh*{10}/*{9}rhhhhr*{9}"/>
    <rule in="**hhhh*{9}/*W{14}/LWU{13}" out="*{15}/**hhhh*{9}/**hhhhr*{8}"/>
  </one>
  <all><rule in="WrU" out="WWr"/><rule in="WrW" out="WWW"/></all>
  <all in="hU" out="hh"/>

  <!-- a bathroom next to the corridor, cut short if the row is deep -->
  <one steps="1" in="**hhhh*{11}/W{17}/WU{16}" out="*{17}/*{17}/WAAAAAAAr*{8}"/>
  <all><rule in="WrU" out="WWr"/><rule in="WrW" out="WWW"/></all>
  <all in="AU" out="AA"/>
  <one steps="1" in="*h/WW(/WA){14}" out="**/**(/**){7}/*r/*U(/**){5}"/>
  <all><rule in="WrA" out="WWr"/><rule in="WrW" out="WWW"/></all>
  <all in="UA" out="UU"/>

  <!-- the family zone splits into living room and kitchen (never where the corridor arrives) -->
  <one steps="1" in="*{9}uuuuuuu*{8}/W{24}/L{24}" out="*{24}/*{24}/*{12}rK*{10}"/>
  <all><rule in="WrL" out="WWr"/><rule in="WrW" out="WWW"/></all>
  <all in="KL" out="KK"/>
  <one steps="1">                            <!-- what is too long gives up a room at its outer end -->
    <rule in="*{9}uuuuuuu*{10}/W{24}**/L{24}W." out="*{26}/*{26}/*{13}rU*{11}"/>
    <rule in="*{9}uuuuuuu*{10}/W{24}**/K{24}W." out="*{26}/*{26}/*{13}rU*{11}"/>
  </one>
  <all><rule in="WrL" out="WWr"/><rule in="WrK" out="WWr"/><rule in="WrW" out="WWW"/></all>
  <all><rule in="UL" out="UU"/><rule in="UK" out="UU"/></all>

  <!-- everything else is halved until no side is longer than 10 m -->
  <markov>
    <all><rule in="WrU" out="WWr"/><rule in="WrW" out="WWW"/></all>
    <one in="W{21}/U{21}" out="*{21}/*{10}r*{10}"/>
  </markov>

  <!-- front door: the hall towards the street; q starts the garden path -->
  <one steps="1" symmetry="()" in="hhhh/WWWW/..../...." out="****/*DD*/*qq*/*qq*"/>

  <!-- ============ 4. L, T AND U SHAPES: private rooms at a corner of the house may be given back to the garden ============ -->
  <one steps="2">
    <rule in="..*/.WW/*WU" out="***/***/**i"/>
    <rule in="..*/.WW/*Wn" out="***/***/***"/>  <!-- a corner that stays uses up a turn too -->
  </one>
  <all in="iU" out="ii"/>
  <all><rule in="iW." out="i.."/><rule in="iWi" out="i.i"/></all>
  <all in="*.*/.W./*.*" out="***/*.*/***"/>
  <prl in="i" out="."/>

  <!-- ============ 5. DOORS: a spanning tree first (U = not reachable yet), then loops ============ -->
  <one steps="1" in="LLLLLL/WWWWWW/KKKKKK" out="******/*LLLL*/******"/>   <!-- open archway -->
  <one steps="1" in="hhhh/WWWW/gggg" out="****/*DD*/****"/>
  <one steps="1" in="hhhh/WWWW/AAAA" out="****/*DD*/****"/>
  <markov>
    <all in="iU" out="ii"/>
    <one in="hhhh/WWWW/UUUU" out="****/*DD*/*ii*"/>
    <one in="jjjj/WWWW/UUUU" out="****/*DD*/*ii*"/>
  </markov>
  <one steps="3" in="jjjjjjjj/WWWWWWWW/iiiiiiii" out="********/***DD***/********"/>
  <!-- outside: a garden door from the family rooms and one more -->
  <one steps="1">
    <rule symmetry="()" in="..../..../WWWW/gggg" out="*tt*/*tt*/*DD*/****"/>
    <rule symmetry="(x)" in="..Wg/..Wg/..Wg/..Wg" out="****/ttD*/ttD*/****"/>
  </one>
  <one steps="1">
    <rule in="*hhhh*/*WWWW*/*....*/*....*" out="******/**DD**/**tt**/**tt**"/>
    <rule in="iiiiii/WWWWWW/....../......" out="******/**DD**/**tt**/**tt**"/>
  </one>

  <!-- the remaining rooms: one bedroom, one study, then bedrooms -->
  <one steps="1" in="i" out="B"/>
  <all in="Bi" out="BB"/>
  <one steps="1" in="i" out="S"/>
  <all in="Si" out="SS"/>
  <prl in="i" out="B"/>

  <!-- ============ 6. FURNITURE: nothing on aprons, 1.5 m free in front of everything ============ -->
  <prl steps="1">
    <rule in="*DD*/JJJJ/JJJJ/JJJJ" out="****/aaaa/aaaa/aaaa"/>
    <rule in="LLLL/KKKK/KKKK/KKKK" out="****/aaaa/aaaa/aaaa"/>
    <rule in="KKKKKK/WLLLLW/*LLLL*/*LLLL*/*LLLL*" out="******/******/*aaaa*/*aaaa*/*aaaa*"/>
  </prl>

  <!-- bedrooms: mark all of them i (empty), place one piece, and let B flood the room it is in -->
  <prl in="B" out="i"/>
  <markov>
    <all><rule in="Bi" out="BB"/><rule in="Bai" out="BaB"/><rule in="Baai" out="BaaB"/><rule in="Baaai" out="BaaaB"/></all>
    <one in="*WWW*/#iii#/#iii#/#iii#/#iii#/*___*/*___*/*_i_*" out="*****/*ZZZ*/*YYY*/*YYY*/*YYY*/*aaa*/*aaa*/*aBa*"/>
  </markov>
  <prl in="i" out="B"/>
  <prl in="B" out="i"/>
  <markov>
    <all><rule in="Bi" out="BB"/><rule in="Bai" out="BaB"/><rule in="Baai" out="BaaB"/><rule in="Baaai" out="BaaaB"/></all>
    <one in="*WWW*/#iii#/#iii#/*___*/*___*/*_i_*" out="*****/*XXX*/*XZX*/*aaa*/*aaa*/*aBa*"/>
  </markov>
  <prl in="i" out="B"/>
  <one steps="4">                            <!-- plus some extras -->
    <rule in="*WWW*/#BBB#/*___*/*___*/*___*" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>
    <rule in="*WW*/#BB#/#BB#/*__*/*__*/*__*" out="****/*XX*/*YY*/*aa*/*aa*/*aa*"/>
  </one>
  <one steps="1" in="*WW*/#BB#/#BB#/*__*/*__*/*__*" out="****/*ZZ*/*YY*/*aa*/*aa*/*aa*"/>
  <one steps="2" in="*____*/_BBBB_/_BBBB_/_BBBB_/*____*" out="******/*RRRR*/*RRRR*/*RRRR*/******"/>

  <!-- bathroom -->
  <one steps="1" in="*WWWW*/#AAAA#/#AAAA#/*____*/*____*/*____*" out="******/*ZYYZ*/*ZZZZ*/*aaaa*/*aaaa*/*aaaa*"/>
  <one steps="1" in="*W*/#A#/*_*/*_*/*_*" out="***/*Y*/*a*/*a*/*a*"/>
  <one steps="1" in="*W*/#A#/*_*/*_*/*_*" out="***/*Z*/*a*/*a*/*a*"/>
  <one steps="1" in="*WW*/#AA#/#AA#/*__*/*__*/*__*" out="****/*ZZ*/*YY*/*aa*/*aa*/*aa*"/>

  <!-- kitchen: fridge, counter, stove, counter, sink, counter; then the counter grows along the wall;
       a table to run around, a laundry basket, a pantry shelf -->
  <one steps="1" in="*WWWWWWWW*/#KKKKKKKK#/#KK______*/*________*/*________*/*__*******" out="**********/*XXCZZCZC*/*ZZ*******/*aaaaaaaa*/*aaaaaaaa*/*aa*******"/>
  <one steps="4" in="WW/CK" out="**/CC"/>
  <one steps="1" in="__________/__________/__________/___KKKK___/___KKKK___/__________/__________/__________" out="**********/**********/**********/***XXXX***/***XXXX***/**********/**********/**********"/>
  <one steps="1" in="*WW*/#KK#/#KK#/*__*/*__*/*__*" out="****/*ZZ*/*YY*/*aa*/*aa*/*aa*"/>
  <one steps="1" in="*WWW*/#KKK#/*___*/*___*/*___*" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>

  <!-- living room: tv, rug and a free-standing sofa to run around -->
  <one steps="1"
    in="***WWWW***/***LLLL***/***LLLL***/___LLLL___/___LLLL___/___LLLL___/___LLLL___/___LLLL___/__________/__________/__________"
    out="**********/***XZX****/**********/***RRRR***/***RRRR***/***RRRR***/***YYYY***/***XXXX***/**********/**********/**********"/>
  <one steps="1" in="*WWW*/#LLL#/#LLL#/*___*/*___*/*___*" out="*****/*XXX*/*XZX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="2" in="*WWW*/#LLL#/*___*/*___*/*___*" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="1" in="__________/__________/__________/___LLLL___/___LLLL___/__________/__________/__________" out="**********/**********/**********/***XXXX***/***XXXX***/**********/**********/**********"/>
  <one steps="2" in="*WW*/#LL#/#LL#/*__*/*__*/*__*" out="****/*XX*/*YY*/*aa*/*aa*/*aa*"/>

  <!-- study: book stacks in the middle of the room, a cabinet, shelves, an armchair -->
  <one steps="1" in="_________/_________/_________/___SSS___/___SSS___/_________/_________/_________" out="*********/*********/*********/***XXX***/***XXX***/*********/*********/*********"/>
  <one steps="1" in="*WWW*/#SSS#/#SSS#/*___*/*___*/*___*" out="*****/*XXX*/*XZX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="2" in="*WWW*/#SSS#/*___*/*___*/*___*" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="1" in="*WW*/#SS#/#SS#/*__*/*__*/*__*" out="****/*XX*/*YY*/*aa*/*aa*/*aa*"/>

  <!-- shelves in the corridor, plants in free corners -->
  <one steps="2" in="*WWW*/#hhh#/*___*/*___*/*___*" out="*****/*XXX*/*aaa*/*aaa*/*aaa*"/>
  <one steps="6"><rule in="WWW/WJ_/W__" out="***/*G*/***"/></one>

  <!-- windows wherever both sides are clear (hiders vault through them), with at least 1.5 m of wall in between -->
  <one steps="14" in="***___***/***___***/W{9}/***...***/***...***" out="*{9}/*********/***OOO***/*********/*********"/>

  <!-- aprons turn back into the floor of their room (kitchen first: it owns its side of the archway) -->
  <all in="Ka" out="KK"/>
  <all><rule in="La" out="LL"/><rule in="Ba" out="BB"/><rule in="Aa" out="AA"/><rule in="ha" out="hh"/><rule in="Sa" out="SS"/></all>

  <!-- ============ 7. GARDEN ============ -->
  <!-- driveway from the street, car parked on it -->
  <one steps="1" symmetry="(x)" in="F.{10}/F{11}" out="****cccccc*/*{11}"/>
  <all steps="16" symmetry="()" in="./c" out="c/c"/>
  <one steps="1" symmetry="(y)"
    in="cccccc(/cccccc){9}"
    out="******/*XXXX*/*XXXX*/*ZZZZ*/*XXXX*/*XXXX*/*XXXX*/*ZZZZ*/*XYYX*/******"/>
  <!-- stone path from the front door to the gate -->
  <one steps="1" symmetry="()" in=".{10}(/..........){3}/F{10}" out="****rr****(/****aa****){3}/*{10}"/>
  <markov>                                   <!-- (the path swallows its own ends, or it would be drawn again) -->
    <all><rule in="pq" out="pp"/><rule in="pr" out="pp"/></all>
    <path from="q" to="r" on="." color="p" inertia="True"/>
  </markov>
  <prl in="a" out="p"/>
  <prl steps="1" in="p." out="pp"/>
  <!-- patios spread from the garden doors -->
  <all steps="4" symmetry="(x)" in="t." out="tt"/>
  <all steps="4" symmetry="(y)" in="t/." out="t/t"/>
  <!-- shed: a crate, a bin to hide in, and a door -->
  <one steps="1" symmetry="(xy+)"
    in="eeeeeeeeeeeeeee/eeeeeeeeeeeeeee/eeeeeeeeeeeeeee/eee.........eee/eee.........eee/eee.........eee/eee.........eee/eee.........eee/eee.........eee/eee.........eee/eeeeeeeeeeeeeee/eeeeeeeeeeeeeee/eeeeeeeeeeeeeee"
    out="***************/***************/***************/***WWWWWWWWW***/***WXXsssGGW***/***WXXsssXXW***/***WsssssssW***/***WsssssssW***/***WsssssssW***/***WWWDDWWWW***/*****qqqq******/*****qqqq******/***************"/>
  <markov>
    <all><rule in="pq" out="pp"/><rule in="tq" out="tp"/></all>
    <path from="q" to="pt" on="." color="p" inertia="True"/>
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
  <!-- trees, patio table, benches, rocks, lamps, flowers -->
  <one steps="10" in="EEEEEEE/EEEEEEE/EE...EE/EE...EE/EE...EE/EEEEEEE/EEEEEEE" out="*******/*******/**GGG**/**GXG**/**GGG**/*******/*******"/>
  <one steps="1" in="E{10}(/EEEEEEEEEE){2}(/EEEttttEEE){2}(/EEEEEEEEEE){3}" out="*{10}(/**********){2}(/***XXXX***){2}(/**********){3}"/>
  <one steps="2" in="*WWWWW*/EEtttEE(/*EEEEE*){3}" out="*******/**XYX**(/*******){3}"/>
  <one steps="3" in="EEEEEEEE/EEEEEEEE/EEEEEEEE/EEE..EEE/EEE..EEE/EEEEEEEE/EEEEEEEE/EEEEEEEE" out="********/********/********/***ZZ***/***ZZ***/********/********/********"/>
  <one steps="5" in="**EEEEE**/EEEEEEEEE/EEEE.EEEE/****p****" out="*********/*********/****l****/*********"/>
  <prl steps="1" symmetry="(xy)"><rule in="W/." out="*/f" p="0.35"/><rule in="p/." out="*/f" p="0.12"/></prl>
</sequence>`;

/** The model as plain MarkovJunior XML. */
export const HOUSE_YARD_XML = SOURCE.trim().replace(/(?:\(([^()]+)\)|(.))\{(\d+)\}/g, (_, group, c, n) => (group ?? c).repeat(+n));
