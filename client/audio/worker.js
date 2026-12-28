import { renderAll } from './bank.js';

/** Renders the sound bank off the main thread, one message per sound. */
for (const s of renderAll()) self.postMessage(s, { transfer: s.channels.map((c) => c.buffer) });
self.postMessage(null);
