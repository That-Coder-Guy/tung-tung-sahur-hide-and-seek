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
  - seeking (default 225 s): seeker hunts. Last 30 s = FINAL: seeker 12% faster, all free hiders pinged every 10 s.
  - Round ends when enough hiders are caught (seeker wins; addendum 3), he has fallen three times (hiders win), time runs out (hiders win), the seeker leaves (hiders win,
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
  noise), an **alarm clock**, if they have found one: rings after 3 s and pings the seeker.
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
hitCode(piece, x, y, z, fx, fy, fz)   slamCode(pieces, x, z, storey)   getOpenings(level)   MAX_LOG 300, the last KEPT 60 for doors, windows and furniture
```
A wall loses drywall, siding, insulation and studs around the blow: the first leaves a hole one sees through, (nearly always) the second one lets Sahur through. Floors break too; whoever stands there falls,
unhurt. What has lost its support comes down. Doors, windows, furniture, hedges and rails go at one blow. Fence, stairs, posts, beams and landings never break.
Who stands still with only the side of his body on a beam slides off it (`slipOff`, physics.js): a floor beaten to pieces always lets him fall. With the centre over the beam, or walking, one stays up.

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
Who makes no progress repaths, jumps, strafes and then avoids that place for a while. Sahur fallen onto a desk with his head still in the hole smashes it from under himself (`getDown`).
A brainrot on a railing, lamp or ledge that no path reaches is besieged: Sahur breaks the way, from the floor below if there is none on his own, or slams. After three blows at the air, or 3 s with nothing to hit, he tries one other place, and
then leaves that kid alone for 8 s. Cut off by a hole in the floor he takes a way with a drop (`drops: 'tall'`) rather than wait. At most one searching bot works out its next goal per tick.
Goals, measured by hand with `node tests/balance.mjs [rounds] [kids] [jobs=N] [from=N]`: see addendum 3; 30 to 45 % of the kids' time upstairs, stuck about 0.1 times a minute.

**Other versions.** `VERSION` (protocol.js, 3) is in every snapshot, in the room name (`g-v3-CODE`; lobby presence under the key `g3`), in the ws hello and in `/api/info`. Different versions
never meet: joining gives the error code `version` ("Please reload"), a ws server closes with 4005.

## Sim, `shared/sim.js`, wire format, `shared/protocol.js`

Host-authoritative game rules; movement is client-simulated and host-validated. The transport is lossy "latest state wins" in BOTH directions, so
everything is absolute state, plus acked actions and a rolling event list.
```
class Sim {
  constructor({ seed, term = 1, getLevel, secret = 0 })      // secret: addendum 3
  static restore(snapshot, { term, getLevel, peers: Set<id>, secret }) -> Sim    // host migration: continue from the last decoded snapshot
  addPlayer(id, { name, color })   removePlayer(id)      // names trimmed to 16 chars, control chars stripped; colour index
  clientState(id, cs)     // decoded uplink; ignore movement if cs.ep !== player.ep; run unseen actions (seq > ack) in order
  step(dtMs)              // advances sim time; runs bots, phases, swings, noise, breath, calls, and Defence (addendum 3)
  snapshot() -> Snapshot  // plain decoded object, JSON-safe
  level, world, t
}
Snapshot {
  v: 3, term, seq, t,            // t = sim ms, monotonic, survives migration
  phase, phaseEnd, phaseStart, round, rounds, seed, seekerId, leaderId,      // leader = longest-connected human who is not out of touch; may change settings/start
  settings { hideSec, seekSec, rounds, bots, seekerMode },
  doors: boolean[], log: int[] (all impacts), boards: Uint8Array, slam: { at, x, y, z, by } | null,
  players: [{ id, name, color, bot, role: 'hider'|'seeker'|'none', status: 'alive'|'caught'|'spectating',
     ep, x, y, z, yaw, pitch, crouch, sprint, air, moving,      // all booleans except numbers
     spot, breath, swingAt, swingReadyAt, callReadyAt, tauntReadyAt, revealUntil, planks, ult, slamAt, stunUntil, stunDir, stunKind,
     bag, found, job, jobId, jobAt, useReadyAt, shotAt, shotItem,      // addendum 3
     score, roundScore, seeks, catches, caughtAt, ack, noSpotUntil }],
  things, opened, drawn, wood,      // addendum 3
  call: { at, by, x, y, z, answered: [id], failed: [id], done } | null,       // third beat at `at + 2*beatMs`, window follows
  events: [{ id, t, type, ... }],     // last ~2 s, max ~16, id strictly increasing
  results: { winner: 'seeker'|'hiders', reason: 'all_caught'|'time'|'timber'|'seeker_left'|'no_hiders', final: bool } | null
}
```
Event types (x, y, z always present when positional): `swing{by}`, `hit{by,target,x,y,z}`, `whiff{by}`, `search{by,spot,found}`, `door{door,open,by}`, `enter{by,spot}`, `leave{by,spot}`,
`noise{x,y,z,r,kind:'step'|'land'|'crash'|'hammer'|'cough'|'taunt'|'decoy'|'rustle'|'ping'|'loot'|'shot'|'boom'|'snap'|'yell',by}`, `call{by,x,y,z}`, `reveal{target,x,y,z}`, `answer{by}`, `taunt{by,points}`,
`loot{by,box,item}`, `set{by,thing}`, `snap{thing,how,x,y,z}`, `boom{by,how,x,y,z}`, `clang{by}`, `timber{by,left}` (addendum 3),
`phase{phase}`, `join{by}`, `left{name}`.

Actions (client -> host), `[seq, type, ...args]`: `start` (lobby only), `skip` (leader, results only), `settings {partial}`, `lobby` (leader: abort to lobby), `door id`, `enter spotId`, `leave`, `swing yaw pitch rt` (pitch: up at the ceiling, down at the floor; rt = render-time sim ms of remote players, for lag
compensation, clamped to SWING.maxRewindMs), `call`, `answer`, `taunt`, and those of addendum 3. An action has at most 6 elements. The host re-checks EVERYTHING (role, phase, status, reach with ~0.8 m latency slack, cooldowns, leader).

Epochs: whenever the host moves a player (round start, spot enter/leave, caught, rejected move) it bumps `ep` and sets the position; the client must adopt position + ep, and echo
`ep` in its uplink. The host ignores positions with a stale ep. In a spot, x/z = spot centre and movement is ignored.

`protocol.js`: `encodeSnapshot(S) -> JSON-safe compact object`, `decodeSnapshot(o) -> S` (throws or returns null on malformed), `encodeClient(cs)`, `decodeClient(o) -> cs|null` (fully defensive: untrusted).
cs = `{ name, color, ep, x, y, z, yaw, pitch, crouch, sprint, air, moving, t (sim time shown on this player's screen), actions: [[seq,type,...args]] }`.
HARD LIMIT: encoded snapshot with 10 players (22-char ids), 16 events, 300 impacts, 60 openings, 24 things, 72 boxes <= 3000 bytes of UTF-8 JSON. Encoded client state <= 700 bytes. Quantise to cm / 0.01 rad.

## Net, `net/session.js` (client entry), `net/host.js`, `net/room-transport.js`, `net/ws-transport.js`, `server/server.js`

```
detectBackend() -> Promise<{ kind: 'room'|'ws'|'none', room? }>     // window.claude?.use('room') (may take long: UI must not block), else GET ./api/info -> { tung: 1, v: 3, rooms }, else none; `outdated: true` if v differs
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
- **room** (claude.ai): API contract is in `docs/room-capability.md`. PRESENCE ONLY, never `emit` (viewers may not emit). `room.join('g-v3-'+code)`; my presence = `{ c: clientState, j: joinedAt, vis: bool, h?: {term, s: encodedSnapshot} }`.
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
With a wall or furniture right behind it the camera climbs over the cap instead of going into the head; with a gun in hand it climbs without tipping the aim. Railings do not stop it, but it moves over so that no handrail lies right in front of it (`handrails(level)` in `ui/floors.js`). A trap in hand tips the view to the floor and makes the own kid see-through.
With a gun in hand it keeps to the shoulder on stairs too, and a kid between lens and foe turns to glass. It rises when he searches something lower than a metre, and lies low over the floor to watch Tung Tung's last fall.
A round begins with a look at the nearest furniture in sight, or down the room (`firstLook`). Until his first find a player is sent to the furniture: a pulsing sign, search before hide, no word of nailing (`rookie`).
Signs are placed with `translate`; animations may use `scale` only. Names stand over heads within 24 m, on 'low' over the nearest three within 12 m, since each is a draw call.
Caught players begin by watching Tung Tung.

---

# Addendum: the ground slam (takes precedence over anything above)

The user asked for a **destructible map**, an **ultimate that charges slowly**: Sahur slams the ground with his bat and a **shock wave of destruction runs out in all
directions**, and for a game that is **quick to learn**. Rule of thumb for players: "hit anything and it breaks", "R when the bar is full", "jump the wave".

- **Bat**: a swing resolves in this order: hiders in arc (also through holes in walls and floors, never through what is whole); else the nearest breakable thing in the arc within reach; else the wall, ceiling or floor
  he looks at. Hiding spot: searched AND smashed (occupant dragged out and caught, also when the log is full). A window blow takes the glass and cracks the wall below. The outer fence never breaks. A smashed spot can't be entered. Hiders can't break things.
- **Slam** (seeker, R / touch button, action `slam`): player field `ult` 0..1, charging in the seeking phase over SLAM.chargeMs plus SLAM.catchCharge per catch, 0 at round start. At 1: `slam` -> `slamAt = t`, charge back to 0; Sahur is rooted for windupMs, then impact:
  `Snapshot.slam = { at (impact sim ms), x, y, z, by } | null` (kept until the wave has ended + 1.5 s). The front is at `(t - at)/1000 * SLAM.speed` m up to SLAM.radius (9 m); it opens walls and breaks things on its own storey step by step on the host (`slamTo`), shakes the ceiling, and knocks down people one storey up within SLAM.near (4.5 m). One storey down nothing but rubble falls.
  Free hiders are hit when the front passes them: in the air with y >= dodgeHeight = dodged; else `stunUntil = t + stunMs`, launched outwards (client applies knockOut/knockUp to its own actor when it sees its stunUntil rise; host grants checkMove credit) and can't act.
  Hiders in a spot that breaks are thrown out (not caught) and stunned. The slam itself never catches: Sahur has to reach them. No taunt/call state is touched; everything set up on that storey within its reach is smashed. Not usable while swinging or calling. A slam survives host migration.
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
  Refused if any body stands in the opening or no barricades are left. Player fields: `planks` (left this round), `job` 2, `jobId` (opening index), `jobAt` (start ms). Action `board <opening>` starts, `stop` cancels; the client sends stop when the key is released or a move key is pressed.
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

---

# Addendum 3: the kids defend the house (user request; takes precedence)

"The kids are defending the house against tung tung with comedically serious weapons. Different furniture items should be lootable containers." Slapstick: no blood, nobody dies, weapons work on Tung Tung
only, kids merely tumble. Data: `shared/arms.js` (ARMS, WOOD, TRAP, SEARCH, THINGS, RARE). Rules on the host: `shared/defence.js` (class Defence, owned by Sim), `shared/loot.js`. Geometry for host,
client and bots alike: `shared/ballistics.js`.

- **Containers**: `getBoxes(level)` = the props whose type is in BOX_TYPES, in level order, at most 72 (a fuller house does without some counters, nightstands, sinks and toilets, `DULL`). A house has 49 to 70, 60 on average: 30 on the ground floor (7 of them outdoors), 21 above, 9 on top; landings upstairs mostly have none. Good ones: fridge, closet, crate, car. Chairs and coffee tables hold nothing. A closet is a box and a hiding place: tap hides, holding searches; once it is empty, holding goes on to the next piece within reach. Hands get over beds, tables and chairs, not over counters and rails, and not through a whole window (`panesBetween` in `shared/breakables.js`, since `raycast` ignores panes; the same for creeping into a hiding place); `box.reach` is 1.7 m, 2.35 m for a nightstand, which often has no room beside it. Unknown types are no containers, types a house lacks are no matter: new furniture only needs its name in
  the list. `search box` roots a kid for 1.2 s, noise `loot` once. Everything is full again when SEEKING starts. A box whose furniture breaks counts as opened: the bat takes the loot along, a slam or blast
  spills it while fewer than 10 things lie about.
- **Secret**: contents are rolled when a box opens, with `rng(secret ^ t)`. `HostRunner` makes `secret` up; it is in no snapshot, and a new host has a new one. `drawn` [shotguns, bazookas] keeps the limits.
  A kid's first find of a round is a trap. **A modified client sees every trap, bag and hidden kid, and the page that hosts knows `secret`. Accepted among friends.**
- **Bag**: two slots `[[item, n], [item, n]]`, slot 0 is in the hand. `swap`; `take thing`; walking over a thing picks it up if nothing has to be given away for it. What does
  not fit (`canTake`, at most `max` of a kind) stays or falls on the floor. A kid who is bonked, or leaves the game, drops both.
- **Use**: `use item yaw pitch rt`. In GET READY only traps, none within 4 m of his start. Refused unless `item` is in the hand, the kid stands free, and `useReadyAt` has come (350 ms of slack that run up a
  debt, so that the rate holds). Shots are judged at `rt`, at most 600 ms back. Walls, floors, closed doors, boards and furniture stop them, kids and rails do not, glass breaks.
- **Things** `{ id 1..255, item, mode 0 lying | 1 set | 2 flying, x, y, z, yaw, pitch, by, n, at }`: at most 14 set or flying and 10 lying. `at` = armed, pops, rings, or was launched.
- **His wood** `S.wood { kids, hp, falls, foot, drag, jolt { n, kind, dir }, guardUntil, calmUntil, joltUntil, holdUntil, blindUntil, dragUntil }`: one ring is `woodFor(kids)`, chosen when the round begins: 12 + 8 per kid, at least 44, or one lucky find would fell him in a round of two or three.
  At 0 he falls: 5 s on the floor, 2 s of guard, a fifth of the time to seek (`clockCut`, 45 s) off the clock, whole again. After the third fall the round ends as `timber`. `isDown(wood, t)`.
- **Control**: push, launch, hold and fall are hard (frozen); after one ends 3 s of calm, in which only a fall works. Slows do not add up. Hold and fall place him (new `ep`), a launch lets his page fly, as with a
  stunned kid: the host accepts how far that throws him and what he ran before he heard of it. He adopts `wood.jolt` when `n` changes, a kid `stunDir` / `stunKind` when `stunUntil` rises (`JOLT`, `BLAST_TUMBLE`, `defence.js`). `moveMods` also returns `jumpRest`: no hop for 700 ms after a landing.
  The host does not refuse a hop that comes sooner, or one that lasts too long, but then his feet count as on the floor for traps.
- **Placing** (`placeTrap`, the same for page, host and bots): 0.8 m ahead; if something is in the way 0.5 m ahead, then to either side, then at the feet. A claymore that would face something within 0.9 m turns to the freest of four sides; a closed door does not count, he comes in there.
- **The knock and the weapons**: kids he looks at (1 radian to either side, within 10 m, in sight) are not asked. A knock is forgotten when he falls, is held or is blinded.
- **Traps** go off when he passes within their radius (a claymore: in its arc) with nothing solid in between. Blasts outside the map or over the roof leave the house alone.
- **The bat** deflects what comes from the front 140 degrees while it is up; a rocket goes back to its shooter. It smashes traps in its arc, a claymore (2.2 m) only from the side or behind.
- **Goal**: he needs `goalFor(kids)` bonks: more than half of the kids, all of three or fewer. Whoever leaves counts as bonked. If he leaves himself while he topples for the third time, it is a `timber` all the same.
- **Points**: SCORE. A kid's seconds count only outside hiding places.
- **Bots**, `shared/bot-arms.js`: kids search, trap the last door or stair foot on his way, shoot in bursts and run, throw or drop something when chased, stalk him if bold, come out of a hiding place with a loaded gun when he is 4.5 to 12 m away, keep their heads down when one more
  bonk would lose the round. Tung Tung notices 60 % of the traps and walks round them or beats them flat, bats back 35 % of what comes from the front, looks into rooms with open furniture, hunts shooters.
  In GET READY, for 20 s, bots leave a person who has found nothing yet the two unopened pieces nearest to him (`leftToOthers`).
- **Balance goals** (`tests/balance.mjs`, `arms=0` = the same kids without the arsenal, which Tung Tung must beat clearly more often; 48 / 24 / 16 rounds with 4 / 6 / 9 kids): Tung Tung wins 45-60 / 40-55 / 35-55 %, TIMBER 3-15 / 2-15 / 2-15 %, 0.8-1.8 falls, 5-9 / 4-8 / 3-7 boxes per kid, without
  control at most 20 % of his time, first bonk after 25-60 s. Bots only show the order of size.
