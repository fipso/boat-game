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
- Islands are cover. Land higher than a ship's masts blocks radar, eyesight and the detection of enemy radar and missiles; any dry land blocks sonar, pings and torpedo hearing. The rule is `blocked` and `muffled` in `shared/terrain.js`, and `client/radar.js` draws the hidden sea on the radar ring.
- A ping is heard twice as far as it finds anything. One listener gets the bearing and a rough distance, listeners whose bearings cross get a position, and the thermal layer shortens both ways. The numbers are `PING` in `shared/config.js`, the rule is `overhear` in `server/sensors.js`. The helicopter's sonar follows the same rule and never gives away the ship.
- `server/helo.js` flies the helicopter of a vessel with a `pad` in its spec. In the air it is a weapon, not a vessel: the player only says where, the crew lowers the sonar, hunts within `HELO.search` of that place and drops light torpedoes. Its level is `CREW.helo`. The towed sonar (`tow` in the spec, `TOW` in `shared/config.js`) is in `world.js` and listens through `sense` in `sensors.js`. Both hang below the thermal layer.
- `client/` draws snapshots and sends orders. It never decides an outcome. `overlay.js` strokes only the part of a line that is on screen: zoomed in, a dashed course runs for hundreds of thousands of pixels.
- `client/view/` is the 3D picture. `islands.js` cuts land and plants into tiles so only what the camera sees is drawn, and close up it draws plants per 200 m patch, only the patches near the view; `foliage.js` has the plant and rock shapes in three levels of detail, `drift.js` the leaves in the air. `WIND` in `glsl.js` is the breeze they all share.
- `client/meter.js` lowers the resolution when the graphics card can't keep up. Press F3 in the game, or open it with `?perf`, to see frame times and which card the browser uses.
- `client/view/ships.js` builds the vessels in code from the pieces in `parts.js`. Launch cells, tubes and buoys are counted from the unit specs, so what you see on deck is what the ship carries. Weapons are nearly white with amber lines around them; keep that rule when adding parts, it is what makes them easy to spot.
- `client/view/helos.js` draws helicopters in the air, with the cable and sonar under them. The one on deck is a mount in `ships.js` that is hidden while it flies.
- `client/audio/` makes all sound in the browser, there are no audio files. `bank.js` has one recipe per sound, `score.js` is the music as data, `music.js` plays it and `sound.js` listens to the game. `POLY` in `sound.js` caps how many copies of one sound ring at once, and a missile volley is one roar with short cracks for the missiles after the first.
- `shared/` is what both sides must agree on: unit specs, terrain from a seed, courses, message types.
- `server/forts.js` runs the camps on islands, `client/view/forts.js` builds them.
- `server/missions/` has one file per mission.
- `docs/design/` has the concept frames.

Distances are drawn at 10:1. One world metre reads as ten metres on the chart; ships keep their real size. Numbers to tune are in `shared/config.js`.

Crew stations have levels. `CREW` in `shared/config.js` says what each level can do, `crew` in a vessel's spec is where it starts, and `crew` on a mission's spawn overrides that for one vessel, which is where upgrades plug in.

## Camps on islands

There are four: `flak` (anti-air guns), `samSite`, `battery` (artillery) and `torpedoPost` (shore torpedoes). A mission places them per side:

```js
forts: {
  blue: [{ cls: 'samSite', name: 'Halcyon Point', x: -3600, z: 2444, h: -0.5 }],
  red: [{ cls: 'battery', name: 'Contact D', x: 3709, z: 629, h: -2.6 }],
},
```

They act on their own and take no orders. A camp needs about 45 m of fairly level, dry ground around it and an open view to sea; a torpedo battery also has to be near the water. `npm test` checks the ground and the view for every mission. Their reach and strength are in `UNITS` in `shared/config.js`.
