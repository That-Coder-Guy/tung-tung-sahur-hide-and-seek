# Tung Tung Tung Sahur: Hide & Seek

A 3D party game for 2 to 10 players in the browser, on computers and phones. One player is Tung Tung Tung Sahur with his bat. Everybody
else is a kid in patterned nightwear and a nightcap who should be asleep, and hides instead.

- Tung Tung knocks three times. Kids nearby have to answer after the third knock, or he sees where they are.
- His bat breaks doors, walls, floors and furniture. A kid it hits is *bonked* and sent to bed.
- Kids who are still awake when the time is up win the round.
- Every round has a new house of two or three storeys and a garden, generated with MarkovJunior.

## Run it

```
npm install
npm start            # then open http://localhost:3000; PORT=... for another port; Node 20 or newer
npm test             # rules, map, physics, network
node tests/balance.mjs 20 6     # by hand: 20 rounds with 6 bots
```

`public/` runs as it is, without a build step: alone, from `server/server.js`, or published as a claude.ai artifact, where one of the
players' browsers is the host. Browser tests are in `tests/e2e` and need Playwright. `SPEC.md` describes rules, data and protocol.
