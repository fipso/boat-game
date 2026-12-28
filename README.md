<img src="assets/icon.svg" width="64" height="64" alt="">

# boat-game

Created in [T3 Code](https://t3.codes).

A top-down naval strategy game: three.js, plain JavaScript with JSDoc types.

## Run

```sh
npm install
npm run dev        # campaign at http://localhost:5173
```

Online match, two players:

```sh
npm run build
npm run server     # http://localhost:8787/?room=anything, same link for both players
```

`npm run dev` also forwards `?room=` to a running `npm run server`.

```sh
npm run check      # types
npm test           # simulation and server tests
```

## Layout

- `server/` runs the match. `world.js` holds the state and checks every order, `sensors.js` decides what each side may know, `weapons.js` and `ai.js` do the rest. `crew.js` is the player's own crews: attack, sonar, dodge and follow, each switched on per vessel. The campaign runs it in a web worker (`worker.js`), online runs the same code in Node (`index.js`).
- `client/` draws snapshots and sends orders. It never decides an outcome.
- `client/view/ships.js` builds the vessels in code from the pieces in `parts.js`. Launch cells, tubes and buoys are counted from the unit specs, so what you see on deck is what the ship carries. Weapons are nearly white with amber lines around them; keep that rule when adding parts, it is what makes them easy to spot.
- `client/audio/` makes all sound in the browser, there are no audio files. `bank.js` has one recipe per sound, `score.js` is the music as data, `music.js` plays it and `sound.js` listens to the game.
- `shared/` is what both sides must agree on: unit specs, terrain from a seed, courses, message types.
- `server/missions/` has one file per mission.
- `docs/design/` has the concept frames.

Distances are drawn at 10:1. One world metre reads as ten metres on the chart; ships keep their real size. Numbers to tune are in `shared/config.js`.

Crew stations have levels. `CREW` in `shared/config.js` says what each level can do, `crew` in a vessel's spec is where it starts, and `crew` on a mission's spawn overrides that for one vessel, which is where upgrades plug in.
