import { Match } from './match.js';
import { missions } from './missions/index.js';
/** @import { ClientMessage } from '../shared/types.js' */
/** @import { Player } from './match.js' */

/** Campaign host: the real server, running in a browser worker. */
/** @type {Match | null} */
let match = null;
/** @type {Player | null} */
let player = null;

/** @param {MessageEvent<ClientMessage | { t: 'host', mission: string }>} e */
self.onmessage = ({ data }) => {
  if (data.t === 'host') {
    match = new Match(missions[data.mission], { solo: true, seed: Date.now() });
    let last = performance.now();
    setInterval(() => { const now = performance.now(); match?.advance((now - last) / 1000); last = now; }, 25);
  } else if (data.t === 'join') player = match?.join((msg) => self.postMessage(msg)) ?? null;
  else if (match && player) match.receive(player, data);
};
