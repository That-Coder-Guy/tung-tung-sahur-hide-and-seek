# Tung Tung Tung Sahur: Hide & Seek. Engineering spec

Browser game, plain ES modules, no bundler, three.js r180 vendored (`public/vendor/three.module.min.js`,
import by RELATIVE path). The same `public/` folder is (a) served by `server/server.js` (Node + ws) and
(b) published as a claude.ai artifact, where multiplayer runs peer-hosted over the `room` capability.
`public/js/shared/**` must run unchanged in Node >= 20 and browsers: no DOM, no three.js, no Math.random/Date.now
in anything that must agree between peers (use `rng(seed)` from constants).
Tuning and catalogues: `public/js/shared/constants.js` (READ IT FIRST; change only if you own it or note it in your report).

## Game

- 2-10 players (humans + AI bots). One is the SEEKER: Tung Tung Tung Sahur, a tall, slim, polished log with a big
  smooth human face (wide staring eyes, long nose, knowing smile), thin arms and legs, human hands, big bare feet and a plain wooden bat.
  The rest are HIDERS: ten KIDS in cosy, fully covering nightwear, every one of them with a nightcap; one per colour index, with a pattern of
  their own on nightwear and cap (`shared/kids-data.js`; faces for the interface in `ui/portraits.js`). When the bat gets them they are BONKED: they fall
  asleep and are sent to bed. Never hurt, no blood, no jokes about anybody's looks. Setting: an ordinary suburban house of two or three storeys at night, cosy
  and American (siding on every storey, white trim, oak, carpet, shaker kitchen, white balusters, calm colours, nothing with a face) under a strange
  magenta-to-turquoise sky. Broken, it is a wood-frame house: drywall, studs, pink insulation, sheathing, joists. A hiding place is a normal thing with one
  sign (`SPOT_SIGNS`) and a soft light round its feet when you are close (`render/spot-glow.js`, the same for everybody, never tells who is inside).
  Dead serious about nonsense. No folklore, religion or national costume; no known brainrot character besides Tung Tung.
- Phases: `lobby -> hiding -> seeking -> results -> (hiding ... next round) -> lobby` after the last round.
  - hiding (default 25 s): seeker is frozen at `level.seekerSpawn` with a blindfold overlay; hiders run and hide.
  - seeking (default 180 s): seeker hunts. Last 30 s = FINAL: seeker 12% faster, all free hiders pinged every 10 s.
  - Round ends when all hiders are caught (seeker wins), time runs out (hiders win), the seeker leaves (hiders win,
    reason `seeker_left`) or no hiders remain.
- Seeker rotation: `rotate` = among connected humans, fewest seeks so far, ties by join order. `bot` = an AI Sahur always
  seeks. If a mode can't be satisfied, fall back sensibly (add a bot if needed so there is always 1 seeker + >=1 hider).
- `settings.bots` = number of bots the host keeps in the game (trimmed so total <= MAX_PLAYERS). In `bot` mode one of them seeks.
- Late joiners during a round are spectators until the next round. Every new round gets a new map seed.
- SEEKER actions: bat **swing** (LMB / tap): windup -> hit test arc+range+line of sight, whiffs cost extra cooldown.
  A swing also opens closed doors it hits, and searches a hiding spot it hits: an occupant is dragged out and caught, an
  empty spot just rattles. **Sahur call** (Q): three "tung" beats; every free or hidden hider within 16 m (every floor in between counts as 5 m) must ANSWER (E or
  tap the big prompt) after the third beat within the window, or be revealed (marker visible to the seeker for 4.5 s).
  Pressing before the third beat = failed. This is the meme's lore: he calls three times; if you don't answer, he comes.
- HIDER actions: sprint (stamina), crouch (silent, low), jump, vault through windows (Sahur is too tall to fit),
  **E** open/close doors and enter/leave hiding spots (one hider per spot), **Q taunt** (points if Sahur is within 14 m, floors counted as above, but makes
  noise), **F decoy**: drop one alarm clock per round that rings after 3 s and pings the seeker.
  Hidden hiders: `breath` drains over 40 s, then they cough (noise ping) every 9 s until they leave; occupied spots
  rustle softly every 8-14 s (audible close by only). A hider can't re-enter a spot for 1.5 s after leaving one.
- Caught hiders become ghosts: free spectate (cycle through players).
- Score: see SCORE/TAUNT in constants. Persisted across rounds of a match; reset on a new match.

## World conventions

Metres, y up, ground y = 0, world is x,z in [0, 40]; storey k has its floor at y = 3k (k = 0..2) and is 2.7 m high, the slab under it 0.3 m thick.
Grid cell (cx, cz) covers x in [cx*.5, cx*.5+.5]; index = cx + cz*80 + k*6400 (MarkovJunior's x -> x, y -> z, z -> layers). Yaw/forward: see `fwd` in constants (yaw 0 looks toward -Z, positive yaw turns left).
AABB = `{x0,y0,z0,x1,y1,z1}`.

## Version 2: a house in 3D, and walls that break where they are hit

**Map.** One run of the MarkovJunior model (`shared/house-yard.model.js`, patterns shortened by `expand.js`, same grids as the C# original) writes ONE grid of 80 x 80 x 6
cells: storey 0, slab, storey 1, slab, storey 2, top slab. Rules look through up to six layers at once: a flight of stairs cuts its own hole, walls stand on walls, terraces lie over rooms,
one spanning tree of doors covers all floors. Every layout decision is made there. `level.js` only DECODES: a storey is one layer high, so sills, treads, rails and roof slopes are the decoder's.
`generateLevel(seed) -> Level` is pure and deterministic; `getLevel(seed)` caches. A run that fails `validateLevel` is repeated with a derived seed (`level.attempt`).
```
Level { seed, attempt, size: 80, storeys: 2|3, cells (raw 80*80*6), letters,
  struct, floor, slab, cover, rise, walkable: Uint8Array, roomId: Int16Array     // 6400 per storey; struct + STAIR, VOID; floor + DECK, GRAVEL
  rooms   { id, storey, y, kind, cells, x, z (always a place to stand), x0, z0, x1, z1 }        // 8 to 16 and a shed; one hall per storey
  props   { id, type, storey, y, x, z, rot, spot }      spots { id, prop, type, storey, y, x, z, exit {x,y,z}, box }     // 20 to 36 spots
  doors   { id, storey, y, x, z, axis, w, box, exterior }     windows { storey, y, x, z, axis, w }
  stairs  { id, storey, y, x, z, dir, w: 1.5, run: 4.5, solid, box, hole }     rails { id, storey, y, axis, kind, side, h, x0, z0, x1, z1 }
  roofs   { id, storey, y, kind: 'flat'|'gable'|'hip', x, z, w, d, cells, h (cell corners, 0.25 m steps, 255 none), ridge }
  solids  AABB & { kind: wall post sill lintel fence hedge slab cap stair rail prop, storey }     links [[last tread, landing cell]]
  seekerSpawn, hiderSpawns { x, y, z, yaw } }
```
**The houses** are American family houses of three types: centre hall (rooms on both sides of the stairs), open plan (kitchen and living room along the garden side) and townhouse
(rooms on one side). Room `kind`: hall, living, kitchen, dining, study (at most one), laundry, bathroom, bedroom, shed. Every floor has a bathroom off its hall, the main bedroom
has its own with the tub; bedrooms are upstairs, in some houses there is a guest room below. Many bedrooms have a second door, to a neighbour, a terrace or a deep hall bath, so that
fewer hiders sit in a dead end. Without a laundry room the washing machines stand in a bathroom. Furniture comes in groups, the largest of a room first: bed, nightstands and
closet; tv, rug, coffee table, sofa, armchair; dining table with chairs; desk with chair; fridge, stove and sink in one run. New prop types: `closet` (a hiding place), `nightstand`,
`dresser`, `chair`, `coffeetable`, `washer`. In the model the letters p and f mean dining room and laundry indoors, path and flowers outdoors: `level.js` floods the garden from the fence.
`kidRooms(level)` (`render/storeys.js`) names the children's rooms: bedrooms upstairs without a bathroom of their own. They get narrow beds, toys, posters and their own colours, which
is a matter of pictures only: rules and boxes are the same. A terrace that meets a sloping roof has a rail there.
Sahur starts where neither his view nor the camera behind his right shoulder has a lamp post, hedge or bush in it (`clearView`).
`validateLevel` wants a toilet in every bathroom, a tub in the house, a table with two chairs at least in the dining room, and at least 3 / 4 / 1 hiding places on floors 1 / 2 / 3 (`TARGETS.spotsOn`).

**Which floor.** `storeyAt(y)` for a body's feet; `ears(a, b)` = horizontal distance + 5 m per floor in between, used for calls, taunts and all noises. Code that has a body uses
`cellOf(x, y, z)`, `roomAt(level, x, y, z)`, `floorAt(level, x, z, y)`: they cannot forget the storey. Hands (doors, spots, boards) reach only what is on their own floor (1.6 m up or down).

**Destruction**, `shared/fracture.js`, `shared/breakables.js`. `world.ruin = new Ruin(level)`; its only state is `log`, the list of impacts of this round (whole numbers below 2^24). The order
never matters, everything is integer arithmetic, and every peer derives the same holes from the same log.
```
getPieces(level) = getBreakables -> [{ id, kind: wall|slab|door|window|prop|hedge|rail, storey, x, y, z, box, prop, door, spot, ... }]
Ruin: sync(log) hit(code) slamTo(code, metres) -> Change { fresh, touched: Set<id>, broken: [id], out }    isGone(id) boxes(id) holdsAt cellOpen slabOpen holes checksum() ver[id] log
hitCode(piece, x, y, z, fx, fy, fz)   slamCode(pieces, x, z, storey)   getOpenings(level)   MAX_LOG 400, the last KEPT 60 for doors, windows and furniture
```
A wall loses drywall, siding, insulation and studs around the blow: the first leaves a hole one sees through, (nearly always) the second one lets Sahur through. Floors break too; whoever stands there falls,
unhurt. What has lost its support comes down. Doors, windows, furniture, hedges and rails go at one blow. Fence, stairs, posts, beams and landings never break.

**Bodies and ways**, `shared/physics.js`, `shared/nav.js`.
```
makeWorld(level) -> World { level, doors, boards, ruin, hash }   applyChange(world, change)    // after every sync / hit / slamTo
createActor(role, x, z, yaw)  stepActor(world, actor, input, dt, mods)  floorUnder(world, x, y, z, radius)  overlaps  raycast  lineOfSight
checkMove(world, role, from, to, dtMs, credit, opts) -> { ok, credit }      // host: speed budget and swept body; at most one detour search per player in 500 ms
findPath(world|level, a, b, opts) -> [{ x, y, z, vault?, drop? }] & { cost } | null   clearLine  distanceField + fieldAt(field, p)  randomReachable  connected  waysDown
prepareNav(level) / adoptNav(level, data)      // made in level-worker.js
```
`stepActor` is stable at 10 to 240 Hz and never tunnels. Paths use stairs, holes in walls and floors, drops, and (hiders) windows.

**Beating a floor**: a bat swung steeper than 0.7 rad hits the floor or the ceiling. A blow already struck does nothing; the next one lands beside it, working back to Sahur's own feet, until he falls.
The client sends yaw and pitch towards the point under the reticle (`ui/aim.js`). On portrait phones the camera goes to first person for this, so that he does not hide the hole.

**Bots**, `shared/bots.js`: `new BotBrain(id, seed, skill).think(view, dtMs) -> { input, actions }`. They know only what they could see (line of sight, 110 degrees) or hear. A hider draws the
storey first, weighted with its hiding places, then a place there; flees over stairs and drops, uses holes. Sahur searches all floors, smashes through what takes longer to walk round.
Who makes no progress repaths, jumps, strafes and then avoids that place for a while.
A brainrot on a railing, lamp or ledge that no path reaches is besieged: Sahur breaks the way, or slams. At most one searching bot works out its next goal per tick.
Goals, measured by hand with `node tests/balance.mjs [rounds] [bots] [from=N]`: 45 to 65 % caught, 30 to 45 % of the hiders' time upstairs, stuck less than 0.1 times a minute.

**Other versions.** `VERSION` (protocol.js, 2) is in every snapshot, in the room name (`g-v2-CODE`; lobby presence under the key `g2`), in the ws hello and in `/api/info`. Different versions
never meet: joining gives the error code `version` ("Please reload"), a ws server closes with 4005.

## Sim, `shared/sim.js`, wire format, `shared/protocol.js`

Host-authoritative game rules; movement is client-simulated and host-validated. The transport is lossy "latest state wins" in BOTH directions, so
everything is absolute state, plus acked actions and a rolling event list.
```
class Sim {
  constructor({ seed, term = 1, getLevel })
  static restore(snapshot, { term, getLevel, peers: Set<id> }) -> Sim    // host migration: continue from the last decoded snapshot
  addPlayer(id, { name, color })   removePlayer(id)      // names trimmed to 16 chars, control chars stripped; colour index
  clientState(id, cs)     // decoded uplink; ignore movement if cs.ep !== player.ep; run unseen actions (seq > ack) in order
  step(dtMs)              // advances sim time; runs bots, phases, swings, noise, breath, calls, decoys
  snapshot() -> Snapshot  // plain decoded object, JSON-safe
  level, world, t
}
Snapshot {
  v: 2, term, seq, t,            // t = sim ms, monotonic, survives migration
  phase, phaseEnd, phaseStart, round, rounds, seed, seekerId, leaderId,      // leader = longest-connected human who is not out of touch; may change settings/start
  settings { hideSec, seekSec, rounds, bots, seekerMode },
  doors: boolean[], log: int[] (all impacts), boards: Uint8Array, slam: { at, x, y, z, by } | null,
  players: [{ id, name, color, bot, role: 'hider'|'seeker'|'none', status: 'alive'|'caught'|'spectating',
     ep, x, y, z, yaw, pitch, crouch, sprint, air, moving,      // all booleans except numbers
     spot, breath, swingAt, swingReadyAt, callReadyAt, tauntReadyAt, decoys, revealUntil,
     score, roundScore, seeks, catches, caughtAt, ack, noSpotUntil }],
  decoys: [{ id, x, y, z, ringAt, until, by }],
  call: { at, by, x, y, z, answered: [id], failed: [id], done } | null,       // third beat at `at + 2*beatMs`, window follows
  events: [{ id, t, type, ... }],     // last ~2 s, max ~16, id strictly increasing
  results: { winner: 'seeker'|'hiders', reason: 'all_caught'|'time'|'seeker_left'|'no_hiders', final: bool } | null
}
```
Event types (x, y, z always present when positional): `swing{by}`, `hit{by,target,x,y,z}`, `whiff{by}`, `search{by,spot,found}`, `door{door,open,by}`, `enter{by,spot}`, `leave{by,spot}`,
`noise{x,y,z,r,kind:'step'|'land'|'crash'|'hammer'|'cough'|'taunt'|'decoy'|'rustle'|'ping',by}`, `call{by,x,y,z}`, `reveal{target,x,y,z}`, `answer{by}`, `taunt{by,points}`, `decoy{by,x,y,z}`,
`phase{phase}`, `join{by}`, `left{name}`.

Actions (client -> host), `[seq, type, ...args]`: `start` (lobby only), `skip` (leader, results only), `settings {partial}`, `lobby` (leader: abort to lobby), `door id`, `enter spotId`, `leave`, `swing yaw pitch rt` (pitch: up at the ceiling, down at the floor; rt = render-time sim ms of remote players, for lag
compensation, clamped to SWING.maxRewindMs), `call`, `answer`, `taunt`, `decoy`, `chat?` not implemented. The host re-checks EVERYTHING (role, phase, status, reach with ~0.8 m latency slack, cooldowns, leader).

Epochs: whenever the host moves a player (round start, spot enter/leave, caught, rejected move) it bumps `ep` and sets the position; the client must adopt position + ep, and echo
`ep` in its uplink. The host ignores positions with a stale ep. In a spot, x/z = spot centre and movement is ignored.

`protocol.js`: `encodeSnapshot(S) -> JSON-safe compact object`, `decodeSnapshot(o) -> S` (throws or returns null on malformed), `encodeClient(cs)`, `decodeClient(o) -> cs|null` (fully defensive: untrusted).
cs = `{ name, color, ep, x, y, z, yaw, pitch, crouch, sprint, air, moving, t (sim time shown on this player's screen), actions: [[seq,type,...args]] }`.
HARD LIMIT: encoded snapshot with 10 players (22-char ids), 16 events, 400 impacts, 60 openings <= 3000 bytes of UTF-8 JSON. Encoded client state <= 700 bytes. Quantise to cm / 0.01 rad.

## Net, `net/session.js` (client entry), `net/host.js`, `net/room-transport.js`, `net/ws-transport.js`, `server/server.js`

```
detectBackend() -> Promise<{ kind: 'room'|'ws'|'none', room? }>     // window.claude?.use('room') (may take long: UI must not block), else GET ./api/info -> { tung: 1, v: 2, rooms }, else none; `outdated: true` if v differs
listRooms(backend, cb) -> stop()          // cb([{ code, players, max, phase, host }]) live list of open games
createSession({ backend, mode: 'solo'|'online', code, name, color, visible: ()=>bool }) -> Promise<Session>
Session (EventTarget-like .on(type, fn) -> off):
  selfId, code, mode, isHost, status: 'connecting'|'online'|'reconnecting'|'closed'
  snapshot              // latest decoded Snapshot or null
  events: 'snapshot'(S), 'status'(status), 'migrate'() (peer-hosted rooms only), 'error'({code,message})
  send(state)           // cs without actions; call every frame, throttled + latest wins inside
  action(type, ...args) // queued, resent until acked by snapshot.players[self].ack
  now()                 // estimated sim time in ms (smoothed, monotonic)
  leave()
```
`HostRunner` (net/host.js) wraps Sim: fixed-step loop from a steady clock (cap catch-up), feeds uplinks, emits encoded snapshots every SNAP_MS. Used by solo mode, by the elected room peer, and by the Node server.
- **ws**: server authoritative, one HostRunner per room code; messages `{t:'hello',v,code,name,color,token}`, `{t:'s',d:clientState}`, `{t:'snap',d}`, ping. Token lets a reload/reconnect within 20 s reclaim
  the same player. Validate sizes/rates, cap rooms, delete empty rooms. Serves `public/` statically with safe path handling, correct MIME, gzip optional. `PORT` env, default 3000, prints LAN URLs.
- **room** (claude.ai): API contract is in `docs/room-capability.md`. PRESENCE ONLY, never `emit` (viewers may not emit). `room.join('g-v2-'+code)`; my presence = `{ c: clientState, j: joinedAt, vis: bool, h?: {term, s: encodedSnapshot} }`.
  Total presence object must stay < 4 KiB. A peer's game id = its `peer`. Election: follow the live `h` with the highest term (tie: smallest peer id); if none is updating for 2.5 s (or that peer left), the best candidate
  (visible first, then smallest j, then peer id) restores Sim from the last snapshot with term+1; others wait progressively longer. A host that sees a better `h` steps down. When the host tab becomes hidden and a visible peer exists, it hands over
  (`h.resign`). First peer in an empty room waits ~1.2 s to hear others before founding a game. Peer data is untrusted. In the lobby room, presence `{ code, n, max, phase }` advertises open games for listRooms.
- Hidden tabs: run loops off a Worker timer (blob URL, fall back to setInterval).
- **Practice**: the HostRunner runs in `host-worker.js`; `net/solo.js` shows it to the page as `transport.runner`. No worker, or one that dies: the page goes on from the last snapshot. `workers.js` starts
  workers also in sandboxed frames (a classic blob worker that imports the module). `window.__hostInPage = true` keeps the rules in the page, for tests that reach into `runner.sim`.
- **Reload**: whoever leaves the page in a round says so in his presence (`bye: 2`), keeps his seat for 10 s, and gets it back whole (`Sim.rename`) when he returns; leaving by the menu gives it up at once.
- **Who seeks first**: a person alone with bots hides in round 1 and seeks in round 2; with one round only, he seeks.
- **First houses**: the houses behind the title are stored as grids in `first-houses.js`, written by `node tools/first-houses.mjs` whenever the model changes. All others are worked out by the Markov Jr. model.

## Rendering, `render/world.js`, `render/lighting.js`, `render/characters.js`, `render/sahur-model.js`, `render/fx.js`

```
buildWorldAsync(THREE, level, quality, onProgress) -> { group, lightGrid, sky, detail, warmUp, warmUpAsync, doorPulse, spotShake, spotOpen, dispose, stats,
  update(dt, t, { doors, camera, focus, building }), setRuin(ruin, change), setBoards(boards, origin), sees(x, y, z), slam({ x, y, z, storey, age }) }
applyLightGrid(material, lightGrid)      // lighting.js: injects baked light into any Lambert/Standard material via onBeforeCompile
createSeeker(THREE, { lightGrid }) in characters.js / createHider(THREE, { color, name, lightGrid }) in kids.js -> Character {
  group, update(dt, pose), dispose() }
  pose = { x,y,z,yaw,pitch, speed, crouch, air, sprint, swingT (ms since swing start or -1), caughtT (ms since caught or -1), stun, taunt, blindfold, call (ms since call or -1), alpha, t }
createFx(THREE, scene, { lightGrid }) -> { hit(x,y,z), dust(x,y,z), ping(x,z,color,radius), callWave(x,z,radius), leaves(x,y,z), splash(x,z), reveal(id, x,y,z, ms), clock(id,x,z,ringing), removeClock(id), update(dt,t,camera), dispose() }
```
Sahur's body (`sahur-model.js`) is sculpted and painted in code: one function gives the shape of log and face, and both the mesh and the painted shading come from it. About 24400 triangles, 8980 on 'low'.
He appears as a quick sketch; `update()` then works out the fine version within a fifth of each frame's time. Movement, poses and arm reach are in `characters.js`.
Quality levels 'high'|'low'. Target 60 fps on an integrated GPU: < 150 draw calls (merge/instance), <= 1 shadow-casting light, light from a baked light grid.

## Client, `index.html`, `css/style.css`, `main.js`, `game.js`, `input.js`, `camera.js`, `hud.js`, `audio.js`

Third-person camera with collision (V toggles first person). Keyboard+mouse with pointer lock (drag-to-look fallback if refused), touch controls, gamepad optional. All sounds synthesised with WebAudio.
Test hook: `window.__tung = { session, game, level, ... }`.

---

# Addendum: the ground slam (takes precedence over anything above)

The user asked for a **destructible map**, an **ultimate that charges slowly**: Sahur slams the ground with his bat and a **shock wave of destruction runs out in all
directions**, and for a game that is **quick to learn**. Rule of thumb for players: "hit anything and it breaks", "R when the bar is full", "jump the wave".

- **Bat**: a swing resolves in this order: hiders in arc (also through holes in walls and floors, never through what is whole); else the nearest breakable thing in the arc within reach; else the wall, ceiling or floor
  he looks at. Hiding spot: searched AND smashed (occupant dragged out and caught, also when the log is full). A window blow takes the glass and cracks the wall below. The outer fence never breaks. A smashed spot can't be entered. Hiders can't break things.
- **Slam** (seeker, R / touch button, action `slam`): player field `ult` 0..1, charging in the seeking phase over SLAM.chargeMs plus SLAM.catchCharge per catch, 0 at round start. At 1: `slam` -> `slamAt = t`, charge back to 0; Sahur is rooted for windupMs, then impact:
  `Snapshot.slam = { at (impact sim ms), x, y, z, by } | null` (kept until the wave has ended + 1.5 s). The front is at `(t - at)/1000 * SLAM.speed` m up to SLAM.radius (9 m); it opens walls and breaks things on its own storey step by step on the host (`slamTo`), shakes the ceiling, and knocks down people one storey up within SLAM.near (4.5 m). One storey down nothing but rubble falls.
  Free hiders are hit when the front passes them: in the air with y >= dodgeHeight = dodged; else `stunUntil = t + stunMs`, launched outwards (client applies knockOut/knockUp to its own actor when it sees its stunUntil rise; host grants checkMove credit) and can't act.
  Hiders in a spot that breaks are thrown out (not caught) and stunned. The slam itself never catches: Sahur has to reach them. No taunt/decoy/call state is touched. Not usable while swinging or calling. A slam survives host migration.
  Bots: seeker bot uses it when charged and a hider was seen/heard within ~9 m or when 45 s have passed since it was ready; hider bots try to jump the wave (60%), stop trusting broken cover, use holes in walls.
- Events: `slam {by,x,y,z}` at windup start, `impact {by,x,y,z}`, `break {piece,by}` for bat hits, `crack {piece,by}`, `knock {target}`, `dodge {by}`. Wave damage sends NO per-piece events: clients take the `Change` of `ruin.sync(log)` for debris.
- **Rendering**: `world.setRuin(ruin, change)`: `change.fresh` draws silently, later changes spawn debris. Holes must look like real holes: torn drywall, snapped studs, pink insulation, light and sky through them, rubble at the foot. The static
  picture of a piece goes in the same frame in which its broken one comes. Nothing floats: curtains, pictures, lamps go with their wall. Camera shake by the client, none with reduced motion.
- **Quick to learn**: first-run help of at most three short lines per role; every ability is an on-screen button with its key and charge ring; contextual prompts do the teaching ("Jump!" as the wave approaches, "Slam ready: R").

---

# Addendum 2: boarding up doors and windows (user request; takes precedence)

"Hiders can board up doorways and windows that Tung Tung will have to smack with his bat to get through." Constants: BOARD.

- **Opening** = a breakable piece of kind `door` or `window`. `getOpenings(level)` in shared/breakables.js returns those pieces in piece order; opening index = position in that list (`{ index, piece, kind, x, z, box, axis, sides }`, sides = the wall pieces that frame it; boards need at least one).
- **State**: `World.boards` / `Snapshot.boards`: Uint8Array, hits left per opening (0 = none, BOARD.hp = fresh). Wire: one digit per opening. Like the log it is absolute state, so late joiners, packet loss and migration need nothing extra. Cleared every round.
- **Building** (hiders only, hiding + seeking phase, alive, not in a spot, not stunned, on the ground): hold **B** (touch: hold the context button) within BOARD.reach of an opening. Works on open, closed and already smashed doors and on whole and smashed windows; a door leaf is shut first.
  Refused if any body stands in the opening or no barricades are left. Player fields: `planks` (left this round), `boardOp` (opening index or -1), `boardAt` (start ms). Action `board <opening>` starts, `boardStop` cancels; the client sends boardStop when the key is released or a move key is pressed.
  The builder is rooted while building (moveMods). It completes on the host after buildMs, costs 1 plank set, and hammering makes `noise` kind `hammer` (radius noiseRadius, every knockEveryMs). Being caught, stunned or launched cancels it at no cost.
  On an opening that already has boards the same action pries them off in pryMs (any hider, no refund), so nobody can be walled in for good.
- **Effect**: a boarded opening is solid from floor to WALL_H for everybody: bodies, rays, line of sight, checkMove (with the usual short grace), door toggling refused ("Boarded up"). Hiders cannot vault a boarded window.
- **Sahur**: boards are the front-most target of the opening from either side. Each swing takes 1; the hit that takes the last one also smashes the door / window behind it, so the way is free. The slam wave removes boards and piece at once. Sahur cannot pry.
- **Events**: `boardUp {op,by}`, `boardHit {op,by,left}`, `boardOff {op,by}`; hits still make Sahur's usual noise.
- **Bots**: hider bots board up a door or window near their hiding place in the hiding phase now and then (nerve based), and behind them while fleeing if Sahur is far enough; never sealing themselves in a room without using their remaining exits sensibly. Paths treat boards as walls for hiders (or pry if walled in) and as a time cost for Sahur, who smashes through when the way round is longer.
- **Rendering**: `world.setBoards(boards, origin|null)`, absolute state, diffed inside: 3 to 4 crooked, mismatched planks with nails on both faces of the opening, appearing plank by plank; at 1 hit left one plank is split and hangs; breaking throws plank debris. Must sit right on open, closed and smashed doors and windows.
  Character pose field `board` (ms since start or -1): hammering with a small mallet, plank in the other hand.
- **Client**: prompt "Hold B: Board up the door (3 left)" / "Hold B: Pull the boards off", progress ring, barricade count on its on-screen button, hammer + plank-crack sounds, noise ping for Sahur; Sahur's prompt near boards: "Smack the boards".

Notes from the build: openings also carry `door` (door id or -1); a window is one breakable piece; an opening ignores `board` for 700 ms after its boards went up or came off;
the world API also has `warmUp(renderer, scene, camera)`, `detail` (0 to 1), `setBoards(boards, origin|null)` and `update(..., { building: [[opening, progress]] })`.
