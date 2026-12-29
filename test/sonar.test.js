import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arena, run } from './arena.js';

test('a ship that is only heard is inside the ellipse on the chart', () => {
  let n = 0, out = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const a = seed * 2.4, w = arena([{ cls: 'attackSub', name: 'S', x: 0, z: 0, h: 0, depth: 90 }], [{ cls: 'frigate', name: 'F', x: Math.cos(a) * 3000, z: Math.sin(a) * 3000, h: a + 1.6 }], seed), f = w.units[1];
    f.radar = false; w.command('red', { type: 'move', unit: f.id, x: f.x + Math.cos(a + 1.6) * 3000, z: f.z + Math.sin(a + 1.6) * 3000 });
    run(w, 60, () => {
      const c = w.contacts.blue.get(f.id); if (!c?.live || c.ratio === 1) return false;
      const dx = f.x - c.x, dz = f.z - c.z, u = (dx * Math.cos(c.axis) + dz * Math.sin(c.axis)) / c.err, v = (dz * Math.cos(c.axis) - dx * Math.sin(c.axis)) / (c.err * c.ratio);
      n++; if (Math.hypot(u, v) > 1) out++; return false;
    });
  }
  assert.ok(n > 5000, `only ${n} samples`); assert.ok(out / n < 0.01, `outside in ${((out / n) * 100).toFixed(1)}% of ${n} samples`);
});
