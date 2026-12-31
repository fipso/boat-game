<img src="assets/icon.svg" width="64" height="64" alt="">

# boat-game

A top-down naval strategy game for the browser. You command a small group of warships, and most of the fight is about finding the enemy before they find you.

![A destroyer and a frigate launch a volley of missiles](docs/screenshots/volley.jpg)

| | |
| --- | --- |
| ![The chart in the middle of a fight, with radar shadows behind the islands](docs/screenshots/chart.jpg) | ![A submarine being pulled down below the thermal layer](docs/screenshots/dive.jpg) |
| **Radar can't see behind islands.** The hatched sea is hidden from yours, and theirs has the same problem. | **Drag a submarine down to dive.** Below the thermal layer, ships on the surface hardly hear it. |
| ![A helicopter lowers its sonar into the sea](docs/screenshots/helicopter.jpg) | ![A SAM site in a clearing on a wooded island](docs/screenshots/fort.jpg) |
| **The frigate's helicopter hunts submarines** with a sonar on a cable and light torpedoes. | **Camps on the islands** guard the sea around them. This one shoots down missiles. |

- **Sensors decide fights.** Radar, sonar, buoys and lookouts each see different things. A contact you only hear is an ellipse on the chart, not a ship. An active ping finds submarines, but it also tells everyone in earshot roughly where you are.
- **Steer your weapons.** Bend a torpedo's path, let it search in a pattern, or leave it asleep on the seabed until a ship comes by. Missiles go out in volleys to get through air defence.
- **Crews take over.** Vessels can attack, listen for submarines, dodge torpedoes and keep formation by themselves, so you can think about the bigger picture.
- **Alone or against a friend.** There is a campaign of five missions against the computer, each with different ships, and a skirmish for two players over the network.

It is made with three.js and plain JavaScript with JSDoc types. The islands, ships and sounds are all made in code, there are no model or audio files.

## Run

You need [Node.js](https://nodejs.org). It is tested with version 24.

```sh
npm install
npm run dev        # campaign at http://localhost:5173, one mission with ?mission=stone-teeth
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

## Controls

Mouse and keyboard:

| | |
| --- | --- |
| Left click | Select a vessel, Shift adds more |
| Right click | Sail there, or attack an enemy. Hold and drag to set the final heading |
| Shift + right click | Add another waypoint |
| Drag a submarine | Down to dive, up to surface |
| Drag the sea, wheel | Move the view, zoom |
| Q, W, E, R | Torpedo, missile, gun, sonar buoy |
| F | Active ping |
| V, B | Helicopter, towed sonar |
| A, S, D, G | Let the crew attack, listen, dodge or follow |
| + and − | Engine order. Slow is quiet |
| Space, H | Pause, full list of controls |

Phones and tablets, held sideways:

| | |
| --- | --- |
| Tap a ship | Select it. Hold its card on the left to select several |
| Tap the sea | Sail there right away |
| Press the sea, then pull | Sail there and set the final heading |
| Tap an enemy | Opens a wheel with everything that can reach it. Pull the missile outwards to send several |
| Torpedo | Drag the two handles, then press Launch. The campaign runs at a quarter of the speed meanwhile |
| Tap the speed | Opens a drum: roll it up for more, or tap the order above or below. Holding it opens and rolls it in one go |
| Tap 1× | Double speed, four times, and back |
| Pull a submarine | Down to dive, up to surface |
| Drag, pinch | Move the view, zoom |
| Double tap a ship | Fly in close |
| Tap with two fingers | Pause |

A drag or pinch may start on a button, only a clean tap presses it. A second finger takes back whatever the first one was doing. On a phone the group follows its first ship from the start.

On Android the game takes the whole screen when you set sail. iPhones only allow that for videos: there the address bar goes away when you swipe up on the title screen, and Share, then Add to Home Screen gets rid of it for good.

## Layout

- `server/` runs the match. `world.js` holds the state and checks every order, `sensors.js` decides what each side may know, `weapons.js` and `ai.js` do the rest. `crew.js` is the player's own crews: attack, sonar, dodge and follow, each switched on per vessel. The campaign runs it in a web worker (`worker.js`), online runs the same code in Node (`index.js`).
- Islands are cover. Land higher than a ship's masts blocks radar, eyesight and the detection of enemy radar and missiles; any dry land blocks sonar, pings and torpedo hearing. The rule is `blocked` and `muffled` in `shared/terrain.js`, and `client/radar.js` draws the hidden sea on the radar ring.
- A ping is heard twice as far as it finds anything. One listener gets the bearing and a rough distance, listeners whose bearings cross get a position, and the thermal layer shortens both ways. The numbers are `PING` in `shared/config.js`, the rule is `overhear` in `server/sensors.js`. The helicopter's sonar follows the same rule and never gives away the ship.
- `server/helo.js` flies the helicopter of a vessel with a `pad` in its spec. In the air it is a weapon, not a vessel: the player only says where, the crew lowers the sonar, hunts within `HELO.search` of that place and drops light torpedoes. Its level is `CREW.helo`. The towed sonar (`tow` in the spec, `TOW` in `shared/config.js`) is in `world.js` and listens through `sense` in `sensors.js`. Both hang below the thermal layer.
- `client/` draws snapshots and sends orders. It never decides an outcome. `overlay.js` strokes only the part of a line that is on screen: zoomed in, a dashed course runs for hundreds of thousands of pixels.
- `client/input.js` is mouse and keyboard. Fingers go to `client/touch.js`, which turns what `fingers.js` recognises (tap, press, drag, pinch) into the same orders. `client/hud/pad.js` is the layout for thumbs, `drum.js` its engine order, and `thumbs.js` has the parts that work without a page. The buttons listen to the touch itself, because a browser sends no `click` while another finger is down, and hand it on to the sea once it turns into a drag. It replaces the console on touch screens. Add `?touch` to the address to see it on a desktop.
- `client/view/` is the 3D picture. `islands.js` cuts land and plants into tiles so only what the camera sees is drawn, and close up it draws plants per 200 m patch, only the patches near the view; `foliage.js` has the plant and rock shapes in three levels of detail, `drift.js` the leaves in the air. `WIND` in `glsl.js` is the breeze they all share.
- `client/meter.js` lowers the resolution when the graphics card can't keep up. Press F3 in the game, or open it with `?perf`, to see frame times and which card the browser uses.
- `client/view/ships.js` builds the vessels in code from the pieces in `parts.js`. Launch cells, tubes and buoys are counted from the unit specs, so what you see on deck is what the ship carries. Weapons are nearly white with amber lines around them; keep that rule when adding parts, it is what makes them easy to spot.
- `client/view/helos.js` draws helicopters in the air, with the cable and sonar under them. The one on deck is a mount in `ships.js` that is hidden while it flies.
- `client/audio/` makes all sound in the browser, there are no audio files. `bank.js` has one recipe per sound, `score.js` is the music as data, `music.js` plays it and `sound.js` listens to the game. `POLY` in `sound.js` caps how many copies of one sound ring at once, and a missile volley is one roar with short cracks for the missiles after the first.
- `shared/` is what both sides must agree on: unit specs, terrain from a seed, courses, message types.
- `server/forts.js` runs the camps on islands, `client/view/forts.js` builds them.
- `server/missions/` has one file per mission, `client/campaign.js` remembers which are won and goes from one to the next.
- `docs/design/` has the concept frames. They come from an image generator and don't show the game.

Distances are drawn at 10:1. One world metre reads as ten metres on the chart; ships keep their real size. Numbers to tune are in `shared/config.js`.

Crew stations have levels. `CREW` in `shared/config.js` says what each level can do, `crew` in a vessel's spec is where it starts, and `crew` on a mission's spawn overrides that for one vessel, which is where upgrades plug in.

## Missions

`campaign` in `server/missions/index.js` is the order. Every mission gives the player a different set of ships:

| | Mission | Ships | Goal |
|---|---|---|---|
| 1 | Loose Lines | corvette | sink one corvette among small islands |
| 2 | Clear Water | destroyer, frigate, attack submarine | sink two corvettes and a submarine |
| 3 | Stone Teeth | three corvettes | destroy the SAM site and both batteries |
| 4 | Short Supply | attack submarine, diesel submarine | let no more than one of four freighters reach port |
| 5 | Long Way Home | damaged frigate, attack submarine | bring the frigate into port within 30 minutes |

A mission file says where everybody starts, what each side has to do and what the end screen reads. The options are described at the top of `index.js`:

- A vessel can start with `hull` (damage), `stock` (what is on board) and `radar` (on or off).
- `patrol`, `route` and `escort` tell the computer what to do with a vessel while there is no fight. Freighters sail their `route` once, and whoever has `escort` guards them and runs down the track of a torpedo.
- Goals come from `goals.js`: `sink`, `bring`, `intercept`, `keepAll` and `unhurt`. A goal that is not optional loses the mission when it fails. A `zone` is drawn on the chart, and a `limit` is shown as a countdown.

`npm test` checks that every start, route and harbour is in deep enough water and that no mission is decided before it starts.

## Camps on islands

There are four: `flak` (anti-air guns), `samSite`, `battery` (artillery) and `torpedoPost` (shore torpedoes). A mission places them per side:

```js
forts: {
  blue: [{ cls: 'samSite', name: 'Halcyon Point', x: -3600, z: 2444, h: -0.5 }],
  red: [{ cls: 'battery', name: 'Contact D', x: 3709, z: 629, h: -2.6 }],
},
```

They act on their own and take no orders. A camp needs about 45 m of fairly level, dry ground around it and an open view to sea; a torpedo battery also has to be near the water. A missile goes for the camp it was sent to, even when another one is closer. `npm test` checks the ground and the view for every mission. Their reach and strength are in `UNITS` in `shared/config.js`.

---

Created in [T3 Code](https://t3.codes).
