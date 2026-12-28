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
  asleep and are sent to bed. Never hurt, no blood, no jokes about anybody's looks. Setting: an ordinary, cosy American
  suburban home at night (siding, white trim, oak, carpet, shaker kitchen, calm colours, nothing with a face) under a strange magenta-to-turquoise sky.
  A hiding place is a normal thing with one sign (`SPOT_SIGNS`: door ajar, lid askew ...) and a soft light round its feet when you are close
  (`render/spot-glow.js`, the same for everybody, never tells who is inside). Dead serious about nonsense. No folklore, religion or national costume; no
  known brainrot character besides Tung Tung.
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
  empty spot just rattles. **Sahur call** (Q): three "tung" beats; every free or hidden hider within 16 m must ANSWER (E or
  tap the big prompt) after the third beat within the window, or be revealed (marker visible to the seeker for 4.5 s).
  Pressing before the third beat = failed. This is the meme's lore: he calls three times; if you don't answer, he comes.
- HIDER actions: sprint (stamina), crouch (silent, low), jump, vault through windows (Sahur is too tall to fit),
  **E** open/close doors and enter/leave hiding spots (one hider per spot), **Q taunt** (points if Sahur is within 14 m, but makes
  noise), **F decoy**: drop one alarm clock per round that rings after 3 s and pings the seeker.
  Hidden hiders: `breath` drains over 40 s, then they cough (noise ping) every 9 s until they leave; occupied spots
  rustle softly every 8-14 s (audible close by only). A hider can't re-enter a spot for 1.5 s after leaving one.
- Caught hiders become ghosts: free spectate (cycle through players).
- Score: see SCORE/TAUNT in constants. Persisted across rounds of a match; reset on a new match.

## World conventions

Metres, y up, ground y = 0, world is x,z in [0, 40]. Grid cell (cx, cz) covers x in [cx*.5, cx*.5+.5]; index = cx + cz*80
(MarkovJunior's x -> x, y -> z). Yaw/forward: see `fwd` in constants (yaw 0 looks toward -Z, positive yaw turns left).
AABB = `{x0,y0,z0,x1,y1,z1}`.

## Level, `shared/level.js` (+ `shared/house-yard.model.js`)

`generateLevel(seed) -> Level`, pure and deterministic, < 1.5 s in Node. `getLevel(seed)` = same with a 3-entry cache.
The whole layout (rooms, walls, doors, windows, furniture, shed, hedges, trees, path, pond ...) comes from the MarkovJunior model;
level.js only DECODES the grid (connected letters -> props/doors) and adds derived data. If a run fails validation
(connectivity, counts), retry with derived seeds `(seed + 7919*k)`; `level.attempt` = k.

```
Level {
  seed, attempt, size: 80,
  cells: string            // raw 80*80 MarkovJunior output, one char per cell
  struct: Uint8Array       // STRUCT per cell
  floor: Uint8Array        // FLOOR per cell
  roomId: Int16Array       // indoor cells: room index, else -1 (door cells -1)
  rooms: [{ id, kind: 'living'|'kitchen'|'bedroom'|'bathroom'|'hall'|'study'|'shed', cells: n, x, z, x0,z0,x1,z1 }]   // centre + bbox metres
  props: [{ id, type, x, z, rot, spot }]       // type in PROPS; x,z footprint centre; spot = spot id or -1
  spots: [{ id, prop, type, x, z, y, exit: {x, z}, box: AABB }]   // exit = free standing point beside it
  doors: [{ id, x, z, axis: 'x'|'z', w, box: AABB, exterior: bool }]  // axis = direction the leaf spans when closed; w = width m
  windows: [{ x, z, axis, w }]
  solids: [AABB & { kind: 'wall'|'sill'|'lintel'|'fence'|'hedge'|'prop'|'roof', prop?: id }]   // merged rectangles, not per cell. No doors here.
  seekerSpawn: { x, z, yaw }, hiderSpawns: [{ x, z, yaw } x 10]     // seeker outside by the gate; hiders inside/near the front door, >= 8 m from the seeker
  walkable: Uint8Array      // 1 if a 0.32 m radius actor can stand on that cell's centre on the ground (door cells = 1)
}
```
Roof: solids kind 'roof' over all enclosed cells from WALL_H to WALL_H+0.2. Door lintel: solid from DOOR_H to WALL_H above doors.
Targets: house >= 20x16 m footprint w/ 5-8 rooms, 6-14 interior+exterior doors (>= 2 exterior), 6+ windows, 1 shed or garage, 14-26 hiding spots split
between house and yard, every room reachable on the ground with doors open, loops (at least 2 rooms with 2+ exits), no dead map areas.
Walls are 1 cell thick. Doors are exactly 2 cells wide (1 m). Fence rings the map. No furniture may block a door.

## Physics, `shared/physics.js`

```
makeWorld(level) -> World { level, doors: boolean[] (true = open), hash }   // spatial hash over solids; closed doors collide
createActor(role, x, z, yaw) -> Actor { role, x, y, z, vx, vy, vz, yaw, pitch, crouch, grounded, stamina, sprinting, height, ... }
stepActor(world, actor, input, dt, mods?)   // input { mx (right), mz (forward), yaw, pitch, jump, crouch, sprint }; mods { speed: 1, frozen: false }
    // mutates actor; substeps internally so it is stable at 10..240 Hz and never tunnels; cannot stand up under low solids; step-up STEP_UP; slides along walls
overlaps(world, x, y, z, radius, height, {doors: true}?) -> solid|null
raycast(world, ox,oy,oz, dx,dy,dz, maxDist, {doors: true}?) -> { dist, solid } | null     // dir normalised
lineOfSight(world, a, b) -> bool        // a,b {x,y,z}
checkMove(world, role, from, to, dtMs, credit) -> { ok, credit }    // host-side validation: speed budget w/ slack for bursty delivery + swept collision (slightly shrunk radius)
floorAt(level, x, z) -> FLOOR
```

## Nav + bots, `shared/nav.js`, `shared/bots.js`

`findPath(level, from, to, opts?) -> [{x,z}] | null` (A* on walkable cells, 8-dir w/o corner cutting, string-pulled; doors passable), `randomReachable(level, rnd, near?, radius?)`.
```
class BotBrain { constructor(id, seed, skill = 1)
  think(view, dtMs) -> { input, actions: [[type, ...args]] } }
view = { t, world, level, self: Player & {actor}, phase, phaseEnd, players: Player[], events: Event[] (new since last think), spotsTaken: Set, call }
```
Bots are fair: seeker bot only uses what it could see (LOS + ~110 deg FOV, range) or hear (noise events), else patrols rooms/yard,
checks hiding spots with some probability, opens doors, chases last-seen position, swings when in range, uses the call. It never reads
hidden positions. Hider bots pick a spot or a corner out of sight, flee when chased, leave when stuffy or when the seeker checks nearby, answer calls (85%), sometimes
taunt/decoy. Bots must never get stuck: detect no progress for 1.2 s and repath/jump/strafe.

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
  v: 1, term, seq, t,            // t = sim ms, monotonic, survives migration
  phase, phaseEnd, phaseStart, round, rounds, seed, seekerId, leaderId,      // leader = longest-connected human who is not out of touch; may change settings/start
  settings { hideSec, seekSec, rounds, bots, seekerMode },
  doors: boolean[],
  players: [{ id, name, color, bot, role: 'hider'|'seeker'|'none', status: 'alive'|'caught'|'spectating',
     ep, x, y, z, yaw, pitch, crouch, sprint, air, moving,      // all booleans except numbers
     spot, breath, swingAt, swingReadyAt, callReadyAt, tauntReadyAt, decoys, revealUntil,
     score, roundScore, seeks, catches, caughtAt, ack, noSpotUntil }],
  decoys: [{ id, x, z, ringAt, until, by }],
  call: { at, by, x, z, answered: [id], failed: [id], done } | null,       // third beat at `at + 2*beatMs`, window follows
  events: [{ id, t, type, ... }],     // last ~2 s, max ~16, id strictly increasing
  results: { winner: 'seeker'|'hiders', reason: 'all_caught'|'time'|'seeker_left'|'no_hiders', final: bool } | null
}
```
Event types (x,z always present when positional): `swing{by}`, `hit{by,target,x,z}`, `whiff{by}`, `search{by,spot,found}`, `door{door,open,by}`, `enter{by,spot}`, `leave{by,spot}`,
`noise{x,z,r,kind:'step'|'land'|'cough'|'taunt'|'decoy'|'rustle'|'ping',by}`, `call{by,x,z}`, `reveal{target,x,z}`, `answer{by}`, `taunt{by,points}`, `decoy{by,x,z}`,
`phase{phase}`, `join{by}`, `left{name}`.

Actions (client -> host), `[seq, type, ...args]`: `start` (lobby only), `skip` (leader, results only), `settings {partial}`, `lobby` (leader: abort to lobby), `door id`, `enter spotId`, `leave`, `swing yaw rt` (rt = render-time sim ms of remote players, for lag
compensation, clamped to SWING.maxRewindMs), `call`, `answer`, `taunt`, `decoy`, `chat?` not implemented. The host re-checks EVERYTHING (role, phase, status, reach with ~0.8 m latency slack, cooldowns, leader).

Epochs: whenever the host moves a player (round start, spot enter/leave, caught, rejected move) it bumps `ep` and sets the position; the client must adopt position + ep, and echo
`ep` in its uplink. The host ignores positions with a stale ep. In a spot, x/z = spot centre and movement is ignored.

`protocol.js`: `encodeSnapshot(S) -> JSON-safe compact object`, `decodeSnapshot(o) -> S` (throws or returns null on malformed), `encodeClient(cs)`, `decodeClient(o) -> cs|null` (fully defensive: untrusted).
cs = `{ name, color, ep, x, y, z, yaw, pitch, crouch, sprint, air, moving, t (sim time shown on this player's screen), actions: [[seq,type,...args]] }`.
HARD LIMIT: encoded snapshot with 10 players (22-char ids), 16 events, 20 doors <= 3000 bytes of UTF-8 JSON. Encoded client state <= 700 bytes. Quantise to cm / 0.01 rad.

## Net, `net/session.js` (client entry), `net/host.js`, `net/room-transport.js`, `net/ws-transport.js`, `server/server.js`

```
detectBackend() -> Promise<{ kind: 'room'|'ws'|'none', room? }>     // window.claude?.use('room') (may take long: UI must not block), else GET ./api/info -> {tung:1} , else none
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
- **ws**: server authoritative, one HostRunner per room code; messages `{t:'hello',code,name,color,token}`, `{t:'s',d:clientState}`, `{t:'snap',d}`, ping. Token lets a reload/reconnect within 20 s reclaim
  the same player. Validate sizes/rates, cap rooms, delete empty rooms. Serves `public/` statically with safe path handling, correct MIME, gzip optional. `PORT` env, default 3000, prints LAN URLs.
- **room** (claude.ai): API contract is in `docs/room-capability.md`. PRESENCE ONLY, never `emit` (viewers may not emit). `room.join('g-'+code)`; my presence = `{ c: clientState, j: joinedAt, vis: bool, h?: {term, s: encodedSnapshot} }`.
  Total presence object must stay < 4 KiB. A peer's game id = its `peer`. Election: follow the live `h` with the highest term (tie: smallest peer id); if none is updating for 2.5 s (or that peer left), the best candidate
  (visible first, then smallest j, then peer id) restores Sim from the last snapshot with term+1; others wait progressively longer. A host that sees a better `h` steps down. When the host tab becomes hidden and a visible peer exists, it hands over
  (`h.resign`). First peer in an empty room waits ~1.2 s to hear others before founding a game. Peer data is untrusted. In the lobby room, presence `{ code, n, max, phase }` advertises open games for listRooms.
- Hidden tabs: run loops off a Worker timer (blob URL, fall back to setInterval).

## Rendering, `render/world.js`, `render/lighting.js`, `render/characters.js`, `render/sahur-model.js`, `render/fx.js`

```
buildWorld(THREE, level, quality) -> { group, update(dt, t, { doors: bool[], camera, focus }), doorPulse(id), spotShake(id, strong), spotOpen(id, bool), dispose(), lightGrid, sky }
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

Third-person camera with collision, close over the right shoulder (`SHOULDER` in camera.js; V toggles first person). Keyboard+mouse with pointer lock (drag-to-look fallback if refused), touch controls, gamepad optional. All sounds synthesised with WebAudio.
Test hook: `window.__tung = { session, game, level, ... }`.

---

# Addendum: destruction and the ground slam (takes precedence over anything above)

The user asked for a **destructible map**, an **ultimate that charges slowly**: Sahur slams the ground with his bat and a **shock wave of destruction runs out in all
directions**, and for a game that is **quick to learn**. Rule of thumb for players: "hit anything and it breaks", "R when the bar is full", "jump the wave".

`shared/breakables.js` (done, tested, owned by the integrator): `getBreakables(level)` -> pieces `{ id, kind, hp, x, z, box, cells, boxes, prop, door, spot }`, `collisionBoxes(level)` (level.solids split
per piece with `brk` = piece id or -1), `breakDistance(piece, x, z)`, `encodeDamage/decodeDamage`. Constants: BREAK_HP, DAMAGE, SLAM.

- **State**: `Uint8Array damage` (DAMAGE per piece), fresh every round. `World.damage` in physics, `Snapshot.damage` (decoded: Uint8Array; wire: encodeDamage string), so late joiners, packet loss and host migration need nothing extra.
  `makeWorld(level)` collides with `collisionBoxes(level)`; a box with `damage[brk] === BROKEN` no longer exists for bodies, rays, line of sight and checkMove. A broken door has no leaf at all (treat as open for ever, no toggling).
- **Bat**: a swing resolves in this order: hiders in arc (as before); else the nearest breakable thing in the arc within reach (not hidden behind another piece). Hiding spot: searched as before AND smashed (occupant dragged out and caught). Closed door: smashed.
  Wall: first hit cracks, second opens a full-height hole. Everything else: one hit. The outer fence never breaks. A smashed spot can't be entered; a hider's bot must forget it. Hiders can't break things.
- **Slam** (seeker, R / touch button, action `slam`): player field `ult` 0..1, charging in the seeking phase over SLAM.chargeMs plus SLAM.catchCharge per catch, 0 at round start. At 1: `slam` -> `slamAt = t`, charge back to 0; Sahur is rooted for windupMs, then impact:
  `Snapshot.slam = { at (impact sim ms), x, z, by } | null` (kept until the wave has ended + 1.5 s). The front is at `(t - at)/1000 * SLAM.speed` m up to SLAM.radius; every piece whose breakDistance <= front breaks at once (walls need no second hit, roof squares too), step by step on the host.
  Free hiders are hit when the front passes them: in the air with y >= dodgeHeight = dodged; else `stunUntil = t + stunMs`, launched outwards (client applies knockOut/knockUp to its own actor when it sees its stunUntil rise; host grants checkMove credit) and can't act.
  Hiders in a spot that breaks are thrown out (not caught) and stunned. The slam itself never catches: Sahur has to reach them. No taunt/decoy/call state is touched. Not usable while swinging or calling. A slam survives host migration.
  Bots: seeker bot uses it when charged and a hider was seen/heard within ~9 m or when 45 s have passed since it was ready; hider bots try to jump the wave (60%), stop trusting broken cover, use holes in walls.
- Events: `slam {by,x,z}` at windup start, `impact {by,x,z}`, `break {piece,by}` for bat hits, `crack {piece,by}`, `knock {target}`, `dodge {by}`. Wave damage sends NO per-piece events: clients diff `damage` for debris.
- **Rendering**: `world.setDamage(damage, { x, z } | null)` on the object returned by buildWorld: idempotent, diffed inside; the first call after build applies silently, later changes spawn debris flying away from the given origin and leave low, purely visual rubble. Holes must look like
  real holes: broken brick/plaster edges, studs, no see-through hollow walls, roof squares gone so moonlight and sky show, no floating curtains, pictures, wall lamps or window glass. Cracked walls show cracks. fx: `slam(x,z,t0)` expanding ground wave with dust wall, flying clods, cracks/crater decal; camera shake by the client.
- **Quick to learn**: first-run help of at most three short lines per role; every ability is an on-screen button with its key and charge ring; contextual prompts do the teaching ("Jump!" as the wave approaches, "Slam ready: R").

---

# Addendum 2: boarding up doors and windows (user request; takes precedence)

"Hiders can board up doorways and windows that Tung Tung will have to smack with his bat to get through." Constants: BOARD.

- **Opening** = a breakable piece of kind `door` or `window`. `getOpenings(level)` in shared/breakables.js returns those pieces in piece order; opening index = position in that list (`{ index, piece, kind, x, z, box, axis, sides }`, sides = the wall pieces that frame it; boards need at least one).
- **State**: `World.boards` / `Snapshot.boards`: Uint8Array, hits left per opening (0 = none, BOARD.hp = fresh). Wire: one digit per opening. Like damage it is absolute state, so late joiners, packet loss and migration need nothing extra. Cleared every round.
- **Building** (hiders only, hiding + seeking phase, alive, not in a spot, not stunned, on the ground): hold **B** (touch: hold the context button) within BOARD.reach of an opening. Works on open, closed and already smashed doors and on whole and smashed windows; a door leaf is shut first.
  Refused if any body stands in the opening or no barricades are left. Player fields: `planks` (left this round), `boardOp` (opening index or -1), `boardAt` (start ms). Action `board <opening>` starts, `boardStop` cancels; the client sends boardStop when the key is released or a move key is pressed.
  The builder is rooted while building (moveMods). It completes on the host after buildMs, costs 1 plank set, and hammering makes `noise` kind `hammer` (radius noiseRadius, every knockEveryMs). Being caught, stunned or launched cancels it at no cost.
  On an opening that already has boards the same action pries them off in pryMs (any hider, no refund), so nobody can be walled in for good.
- **Effect**: a boarded opening is solid from floor to WALL_H for everybody: bodies, rays, line of sight, checkMove (with the usual short grace), door toggling refused ("Boarded up"). Hiders cannot vault a boarded window.
- **Sahur**: boards are the front-most target of the opening from either side. Each swing takes 1; the hit that takes the last one also smashes the door / window piece behind it (damage = BROKEN), so the way is free. The slam wave removes boards and piece at once. Sahur cannot pry.
- **Events**: `boardUp {op,by}`, `boardHit {op,by,left}`, `boardOff {op,by}`; hits still make Sahur's usual noise.
- **Bots**: hider bots board up a door or window near their hiding place in the hiding phase now and then (nerve based), and behind them while fleeing if Sahur is far enough; never sealing themselves in a room without using their remaining exits sensibly. Paths treat boards as walls for hiders (or pry if walled in) and as a time cost for Sahur, who smashes through when the way round is longer.
- **Rendering**: `world.setBoards(boards, origin|null)`, same contract as setDamage: 3 to 4 crooked, mismatched planks with nails on both faces of the opening, appearing plank by plank; at 1 hit left one plank is split and hangs; breaking throws plank debris. Must sit right on open, closed and smashed doors and windows.
  Character pose field `board` (ms since start or -1): hammering with a small mallet, plank in the other hand.
- **Client**: prompt "Hold B: Board up the door (3 left)" / "Hold B: Pull the boards off", progress ring, barricade count on its on-screen button, hammer + plank-crack sounds, noise ping for Sahur; Sahur's prompt near boards: "Smack the boards".

Notes from the build: openings also carry `door` (door id or -1); a window is one breakable piece; an opening ignores `board` for 700 ms after its boards went up or came off;
the world API also has `warmUp(renderer, scene, camera)`, `detail` (0 to 1), `setBoards(boards, origin|null)` and `update(..., { building: [[opening, progress]] })`.
