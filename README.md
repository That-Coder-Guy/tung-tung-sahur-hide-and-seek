# Tung Tung Tung Sahur: Hide & Seek

A 3D party game for 2 to 10 players in the browser, on computers and phones. One player is Tung Tung Tung Sahur, a walking log with a
bat. Everybody else is a kid in patterned nightwear and a nightcap who should be asleep, and defends the house instead. It is slapstick:
nobody gets hurt, weapons only work on the log, and whoever is *bonked* is sent to bed.

- **Get ready.** The kids search furniture: every drawer, wardrobe, washing machine and bathtub may hold something. Each kid carries two things.
- **Defend.** Glock, shotgun and bazooka knock wood off Tung Tung; flashbangs blind him; claymores, bear traps, toy bricks and alarm clocks wait
  for him. Out of wood he falls over (TIMBER!), and the clock jumps ahead. The third time he stays down.
- **He fights back.** Shut doors fly open when he runs into them, boards take two hits. His bat sends bullets home and breaks furniture; a wall takes
  8 to 17 blows, so doors are always quicker. He knocks three times: kids nearby have to answer after the third knock, or he sees where they are.
  Whoever he is looking at is not asked, and he forgets it when he falls.
- **The house gives way.** Slams and blasts take away what holds it up. Then ceilings sag, crack and come down, with everybody and everything on them.
  Whoever hears "Get off!" should run. It is only a tumble for the kids; a ceiling on his head costs Tung Tung wood.
- Kids can also nail doors and windows shut, hide under beds and in bins, and taunt him.
- They win if he stays down or if enough of them are awake in the morning.
- Every round has a new house of two or three storeys and a garden, generated with MarkovJunior.

| | Computer | Phone |
|---|---|---|
| Search, open, pick up | E | go close and tap the thing itself |
| Hide in furniture | E twice | tap it again |
| Shoot | left mouse button | tap Tung Tung; keep the finger on him to go on |
| Put down a trap | left mouse button; the ring on the floor shows where, green = there is room | tap where it should go |
| Nail a door or window shut | B | tap the small plank sign |
| The other thing | X or the wheel | tap the picture of what is in the hand |
| Move, look | W A S D, mouse | one thumb walks (a little is sneaking), any other finger looks |
| As Tung Tung | left mouse button: swing | tap what he should smack; at a wall he goes on until there is a hole |

Nothing has to be held down. Where the mouse cannot be locked, a click works like a tap.

## Run it

**Online with friends:** https://tung-tung-sahur-hide-and-seek.onrender.com (nobody needs an account). For a server of your own: [deploy to Render](https://render.com/deploy?repo=https://github.com/That-Coder-Guy/tung-tung-sahur-hide-and-seek): sign in, press Apply, and share the address you get. `render.yaml` holds the settings. Nobody who plays needs an account. After 15 quiet minutes the free server sleeps and takes about a minute to wake up.

```
npm install
npm start            # then open http://localhost:3000; PORT=... for another port; Node 20 or newer
npm test             # rules, map, physics, network
node tests/balance.mjs 20 6     # by hand: 20 rounds of bots with 6 kids
```

`public/` runs as it is, without a build step: alone, from `server/server.js`, or published as a claude.ai artifact, where one of the
players' browsers is the host. Browser tests are in `tests/e2e` and need Playwright. `SPEC.md` describes rules, data and protocol.
