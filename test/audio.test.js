import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderAll } from '../client/audio/bank.js';
import { BEATS, CHORDS, chordAt, FORMS, notes, TUNES } from '../client/audio/score.js';

test('every sound is clean: audible, in range, closed at the end', () => {
  const loops = new Set(['sea', 'surf', 'wind', 'deep', 'engine', 'wash', 'rocket', 'screw']);
  for (const { name, channels } of renderAll()) for (const s of channels) {
    let peak = 0, sum = 0; for (const v of s) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
    assert.ok(Number.isFinite(sum) && peak <= 1, `${name} peaks at ${peak}`);
    assert.ok(Math.sqrt(sum / s.length) > 0.02, `${name} is silent`);
    const gap = loops.has(name) ? Math.abs(s[0] - s[s.length - 1]) : Math.abs(s[s.length - 1]);
    assert.ok(gap < 0.12, `${name} clicks where it ends (${gap.toFixed(3)})`);
  }
});

test('rhythms fill a bar and tunes stay inside theirs', () => {
  for (const [name, b] of Object.entries(BEATS)) assert.match(b, /^[\d.]{16}$/, name);
  for (const [mood, form] of Object.entries(FORMS)) for (const p of form.parts) for (const [, tune] of p.tunes ?? []) {
    assert.equal(TUNES[tune].length, p.chords.length, `${mood}: ${tune}`);
    for (const bar of TUNES[tune]) { let end = 0; for (const n of notes(bar)) { assert.ok(n.at >= end && n.at + n.length <= 4, `${tune}: ${bar}`); end = n.at + n.length; } }
  }
});

test('held melody notes never rub a semitone over the chord', () => {
  for (const c of Object.values(CHORDS)) assert.ok(c.notes.every((n, i) => !i || n > c.notes[i - 1]));
  /** @type {string[]} */
  const rubs = [];
  for (const form of Object.values(FORMS)) for (const p of form.parts) for (const [, tune] of p.tunes ?? []) p.chords.forEach((line, i) => {
    for (const n of notes(TUNES[tune][i])) if (n.length >= 1) {
      const c = chordAt(line, n.at), rub = [c.bass, ...c.notes].find((m) => (((n.midi - m) % 12) + 12) % 12 === 1);
      if (rub !== undefined) rubs.push(`${tune} bar ${i + 1} (${line}): ${n.midi} over ${rub}`);
    }
  });
  assert.deepEqual([...new Set(rubs)], []);
});
