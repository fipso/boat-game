/**
 * Every type that crosses a module or network boundary.
 *
 * Coordinates: x points east, z points south, both in world metres.
 * Headings are radians, forward is (cos h, sin h). Depth is metres, positive down.
 * Distances shown to the player are ten times the world distance (see config.js).
 *
 * @typedef {{ x: number, z: number }} Vec2
 * @typedef {{ x: number, z: number, h: number }} Pose
 *
 * @typedef {'blue' | 'red'} Side
 * @typedef {'destroyer' | 'frigate' | 'attackSub' | 'corvette' | 'dieselSub' | 'freighter'} ShipClass
 * @typedef {'flak' | 'samSite' | 'battery' | 'torpedoPost'} FortClass  Camps on land.
 * @typedef {ShipClass | FortClass} UnitClass
 * @typedef {'direct' | 'search' | 'wait'} TorpedoMode
 * @typedef {'snake' | 'circle' | 'spiral'} SearchPattern
 * @typedef {'hold' | 'defend'} Posture     Whether air defence and decoys work on their own.
 * @typedef {'attack' | 'sonar' | 'dodge' | 'follow' | 'helo'} Station  A job the crew can take over.
 *
 * @typedef {object} UnitSpec
 * @property {string} label
 * @property {string} role
 * @property {boolean} sub
 * @property {number} length
 * @property {number} beam
 * @property {number} hp
 * @property {number} knots       Top speed as shown to the player.
 * @property {number} accel       World metres per second squared.
 * @property {number} turnRadius
 * @property {number} noise       Loudness at top speed, 1 is a typical warship.
 * @property {number} sonar       Passive hearing range against noise 1.
 * @property {number} radar       Radar range, 0 when it has none.
 * @property {number} maxDepth
 * @property {number} tubes
 * @property {number} torpedoes   Reserve including what is loaded.
 * @property {number} missiles
 * @property {number} volley      Missiles that leave together.
 * @property {number} missileRange
 * @property {number} sams
 * @property {number[][]} turrets  Where each close-in turret stands: metres ahead, metres to the right, height.
 * @property {number} gun         Gun range, 0 when it has none.
 * @property {number} buoys
 * @property {Record<Station, number>} crew  Level of each crew station, 0 when it is not fitted.
 * @property {number[]} [pad]     Where its helicopter stands: metres ahead, metres to the right, height of the deck.
 * @property {number} [lightTorpedoes]  Torpedoes on board for the helicopter.
 * @property {boolean} [tow]      Carries a sonar it can tow.
 * @property {boolean} [land]     Stands on an island and never moves.
 * @property {number} [reach]     Forts: how far their weapon strikes.
 * @property {ShellSpec} [shell]  Gun that is not the usual ship's gun.
 *
 * @typedef {object} ShellSpec
 * @property {number} [salvo]     Shells per shot, 1 when it is left out.
 * @property {number} cooldown
 * @property {number} shell       Speed of the shell.
 * @property {number} spread      Metres the first shots miss by.
 * @property {number} tighten     What is left of the spread after each shot.
 * @property {number} minSpread
 * @property {number} damage
 *
 * @typedef {object} UnitView     What a player sees of their own unit.
 * @property {number} id
 * @property {ShipClass} cls
 * @property {string} name
 * @property {number} x
 * @property {number} z
 * @property {number} h
 * @property {number} v           Speed in world metres per second.
 * @property {number} depth
 * @property {number} depthOrder
 * @property {number} hp
 * @property {number} level       Engine order, index into SPEED_LEVELS.
 * @property {boolean} radar
 * @property {Posture} posture
 * @property {number[]} tubes     Reload progress per tube, 1 is ready.
 * @property {number} torpedoes
 * @property {number} missiles
 * @property {number} sams
 * @property {boolean[]} turrets Which close-in turrets are firing.
 * @property {number} buoys
 * @property {Vec2 | null} gunAt
 * @property {number} pingIn      Seconds until the next active ping.
 * @property {number} heard       0..1, how detectable the unit is right now.
 * @property {Record<Station, { level: number, on: boolean }>} crew
 * @property {number | null} leader  Vessel it follows.
 * @property {boolean} dodging    The crew is steering clear of a torpedo.
 * @property {HeloView | null} helo  Its helicopter, null when it has none.
 * @property {{ on: boolean, out: number } | null} tow  Towed sonar: what was ordered, and how much of the cable is out, 0..1.
 * @property {Vec2[]} [path]      Remaining course, sent only when it changes.
 *
 * @typedef {object} HeloView
 * @property {'ready' | 'deck' | 'out' | 'lost'} state
 * @property {number} wait        Seconds until it can take off.
 * @property {number} stock       Light torpedoes left, those under the helicopter included.
 * @property {number} loaded      Torpedoes under the helicopter.
 * @property {number} fuel        0..1
 * @property {number | null} id   The weapon it is on the map while it is out.
 *
 * @typedef {object} FortView     What a player sees of their own fort. It takes no orders.
 * @property {number} id
 * @property {FortClass} cls
 * @property {string} name
 * @property {number} x
 * @property {number} z
 * @property {number} h
 * @property {number} hp          0..1
 * @property {number | null} left Rockets or torpedoes left, null when it does not run out.
 *
 * @typedef {object} ContactView  What a side believes about an enemy.
 * @property {string} id
 * @property {number} x
 * @property {number} z
 * @property {number} err         Radius of uncertainty in world metres.
 * @property {number} ratio       Ellipse squash, 1 is a circle.
 * @property {number} axis        Ellipse long axis heading.
 * @property {UnitClass | null} cls
 * @property {'surface' | 'sub' | 'land' | null} domain
 * @property {number} h
 * @property {number} v
 * @property {number} depth
 * @property {boolean} live       A sensor holds it right now.
 * @property {number} age         Seconds since a sensor last held it.
 * @property {number | null} hp   0..1 when it can be seen.
 * @property {boolean} [away]     Its helicopter is not on deck, known only for a ship in sight.
 *
 * @typedef {object} WeaponView
 * @property {number} id
 * @property {'torpedo' | 'missile' | 'sam' | 'decoy' | 'buoy' | 'helo'} kind
 * @property {boolean} own
 * @property {number} x
 * @property {number} z
 * @property {number} h
 * @property {number} y           Height above water, negative under it.
 * @property {string} state
 * @property {TorpedoMode} [mode]
 * @property {number} [fuel]      0..1 of battery or range left.
 * @property {Vec2[]} [path]      Route still ahead, own torpedoes only.
 * @property {number} [hears]     Buoy: 0..1 signal strength.
 * @property {boolean} [light]    Dropped by a helicopter.
 * @property {number} [cone]      How far to each side an own torpedo looks, when it is not the usual.
 * @property {number} [err]       Enemy helicopter that was only heard: it is somewhere in an ellipse of `err` metres, as for a contact.
 * @property {number} [ratio]
 * @property {number} [axis]
 * @property {number} [dome]      Helicopter: how deep its sonar hangs, 0 when it is stowed.
 * @property {number} [fish]      Helicopter: torpedoes still under it.
 * @property {number} [v]         Helicopter: speed.
 * @property {number} [ship]      Helicopter: the vessel it belongs to.
 * @property {Vec2} [spot]        Helicopter: where it flies next.
 *
 * @typedef {{ type: string, [key: string]: any }} GameEvent
 *
 * @typedef {{ x: number, z: number, r: number, name: string, foe?: boolean, lane?: Vec2[] }} Zone  A place that matters to a goal. `foe` marks one the enemy must not reach, `lane` the course they are expected on.
 *
 * @typedef {object} Objective
 * @property {string} text
 * @property {'open' | 'done' | 'failed'} state
 * @property {Zone} [zone]
 * @property {number} [left]      Seconds left to do it.
 *
 * @typedef {object} Snapshot
 * @property {'snap'} t
 * @property {number} time
 * @property {boolean} paused
 * @property {number} scale
 * @property {UnitView[]} units
 * @property {FortView[]} forts
 * @property {ContactView[]} contacts
 * @property {WeaponView[]} weapons
 * @property {GameEvent[]} events
 * @property {Objective[]} objectives
 * @property {'win' | 'lose' | null} result
 *
 * @typedef {object} MapSpec
 * @property {number} seed
 * @property {number} size                 Edge length in world metres, centred on 0,0.
 * @property {number} groups               Number of island groups.
 * @property {{ x: number, z: number, r: number }[]} clear  Kept free of islands.
 * @property {{ x: number, z: number, r: number }[]} [islands]  Hand placed islands.
 *
 * @typedef {{ title: string, text: string }} Ending  What the last screen says.
 *
 * @typedef {object} Welcome
 * @property {'welcome'} t
 * @property {Side} side
 * @property {MapSpec} map
 * @property {{ id: string, title: string, brief: string, ends: Record<'win' | 'lose', Ending> }} mission
 * @property {boolean} canPause
 *
 * @typedef {(
 *   { type: 'move', unit: number, x: number, z: number, h?: number | null, queue?: boolean } |
 *   { type: 'stop', unit: number } |
 *   { type: 'speed', unit: number, level: number } |
 *   { type: 'depth', unit: number, depth: number } |
 *   { type: 'torpedo', unit: number, path: Vec2[], mode: TorpedoMode, pattern: SearchPattern } |
 *   { type: 'steer', weapon: number, x: number, z: number } |
 *   { type: 'wake', weapon: number, delay?: number } |
 *   { type: 'missile', unit: number, x: number, z: number, contact?: string | null, count?: number } |
 *   { type: 'gun', unit: number, x: number, z: number, contact?: string | null } |
 *   { type: 'ceasefire', unit: number } |
 *   { type: 'buoy', unit: number, x: number, z: number } |
 *   { type: 'helo', unit: number, x: number, z: number } |
 *   { type: 'recall', unit: number } |
 *   { type: 'tow', unit: number, on: boolean } |
 *   { type: 'ping', unit: number } |
 *   { type: 'radar', unit: number, on: boolean } |
 *   { type: 'posture', unit: number, posture: Posture } |
 *   { type: 'crew', unit: number, station: Station, on: boolean, leader?: number }
 * )} Command
 *
 * @typedef {(
 *   { t: 'join' } |
 *   { t: 'cmd', cmd: Command } |
 *   { t: 'pause', on: boolean } |
 *   { t: 'scale', scale: number }
 * )} ClientMessage
 *
 * @typedef {Welcome | Snapshot | { t: 'full' }} ServerMessage
 */
export {};
