/**
 * The soundtrack as data. D major, 96 beats a minute, four beats to the bar.
 * Calm sails around the bay, alert tightens the same key, battle turns it to B minor.
 * Everything is written for this game.
 */
export const BPM = 96;

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** @param {string} s like F#5 */
export function pitch(s) { const o = Number(s.at(-1)); return 12 * (o + 1) + STEP[/** @type {keyof typeof STEP} */ (s[0])] + (s.includes('#') ? 1 : s.slice(1, -1) === 'b' ? -1 : 0); }

/** @typedef {{ bass: number, alt: number, notes: number[] }} Chord  `alt` is the bass's second note. */
/** @param {string} bass @param {string} alt @param {string} notes @returns {Chord} */
const chord = (bass, alt, notes) => ({ bass: pitch(bass), alt: pitch(alt), notes: notes.split(' ').map(pitch) });
export const CHORDS = {
  D: chord('D2', 'A2', 'F#3 A3 C#4 E4'), D6: chord('D2', 'A2', 'F#3 A3 B3 E4'), Bm: chord('B1', 'F#2', 'D3 A3 B3 F#4'), G: chord('G1', 'D2', 'F#3 A3 B3 D4'), As: chord('A1', 'E2', 'G3 B3 D4 E4'),
  Fm: chord('F#1', 'C#2', 'A3 C#4 E4 F#4'), DF: chord('F#1', 'A1', 'A3 D4 E4 F#4'), Em: chord('E2', 'B1', 'G3 B3 D4 E4'), A6: chord('A1', 'E2', 'A3 C#4 E4 F#4'),
  Gm: chord('G1', 'D2', 'Bb3 D4 E4 G4'), E9: chord('E2', 'B1', 'G#3 B3 D4 F#4'),
  bm: chord('B1', 'F#2', 'F#3 B3 D4 F#4'), g: chord('G1', 'D2', 'G3 B3 D4 G4'), a: chord('A1', 'E2', 'A3 C#4 E4 A4'), df: chord('F#1', 'D2', 'F#3 A3 D4 F#4'), em: chord('E2', 'B1', 'G3 B3 E4 G4'),
  fs: chord('F#1', 'C#2', 'F#3 B3 C#4 F#4'), f7: chord('F#1', 'C#2', 'F#3 A#3 C#4 E4'), dd: chord('D2', 'A2', 'F#3 A3 D4 E4'),
};
/** @typedef {keyof typeof CHORDS} ChordName */

/** Chords per bar; two names split the bar in half. */
const A = ['D', 'Bm', 'G', 'As', 'D6', 'Fm', 'G', 'As'], B = ['Bm', 'Fm', 'G', 'DF', 'Em', 'Fm', 'G', 'As'], C = ['G', 'A6', 'Fm', 'Bm', 'G', 'Gm', 'DF', 'E9 As'];
const WAR = ['bm', 'bm', 'g', 'a', 'bm', 'df', 'em', 'fs f7'], WATCH = ['Bm', 'Bm', 'G', 'G', 'Em', 'Fm', 'G', 'As'];

/** Tunes, one string per bar: note@beat:length in beats. */
export const TUNES = {
  bay: ['F#5@0:.75 A5@.75:.75 B5@1.5:1 A5@2.5:1.5', 'F#5@0:.75 E5@.75:.75 D5@1.5:2.5', 'B4@.5:.5 D5@1:.5 E5@1.5:.5 F#5@2:1 A5@3:1', 'E5@0:3',
    'F#5@0:.75 A5@.75:.75 B5@1.5:1 D6@2.5:1.5', 'C#6@0:.75 A5@.75:.75 E5@1.5:2.5', 'F#5@.5:.5 G5@1:.5 A5@1.5:.5 B5@2:1 A5@3:.5 F#5@3.5:.5', 'E5@0:1.5 D5@1.5:.5 E5@2:2'],
  sail: ['D5@0:2 C#5@2:1 B4@3:1', 'A4@0:3 B4@3:1', 'D5@0:2 E5@2:1 F#5@3:1', 'F#5@0:1.5 E5@1.5:.5 D5@2:2', 'G5@0:2 F#5@2:1 E5@3:1', 'C#5@0:2 E5@2:2', 'D5@0:1 E5@1:1 F#5@2:1 A5@3:1', 'E5@0:4'],
  lift: ['B5@0:1.5 A5@1.5:.5 F#5@2:2', 'C#6@0:1.5 B5@1.5:.5 A5@2:2', 'A5@0:1 E5@1:1 C#5@2:1 E5@3:1', 'F#5@0:3 A5@3:1', 'B5@0:1.5 A5@1.5:.5 D6@2:2', 'D6@0:1 Bb5@1:1 G5@2:2', 'F#5@0:1 A5@1:1 D6@2:2', 'B5@0:1 G#5@1:1 A5@2:2'],
  war: ['B4@0:1.5 F#5@1.5:1.5 E5@3:1', 'D5@0:1 C#5@1:1 B4@2:2', 'D5@0:1.5 G5@1.5:1.5 F#5@3:1', 'E5@0:3 C#5@3:1', 'B4@0:1.5 F#5@1.5:1.5 A5@3:1', 'F#5@0:2 D5@2:2', 'G5@0:1 F#5@1:1 E5@2:1 D5@3:1', 'B4@0:2 C#5@2:2'],
  won: ['D5@0:.75 G5@.75:.75 B5@1.5:2.5', 'C#6@0:.75 B5@.75:.75 A5@1.5:2.5', 'F#5@0:.75 A5@.75:.75 D6@1.5:2.5', 'D6@0:4'],
};
/** @typedef {keyof typeof TUNES} Tune */

/**
 * Rhythms, sixteen steps to the bar. A digit is a hit and how hard, a dot is a rest.
 * `wood` and `glass` walk through the chord upwards, `drive` alternates root and fifth.
 */
export const BEATS = {
  shaker: '4.2.6.2.4.2.6.23', shakerSoft: '3...4...3...4.2.', rim: '......6.....5...', kick: '7.....4.6.......', kickFour: '7...5...7...5.4.',
  bass: '8.....5.7.....4.', bassLong: '8...............', pulse: '7.5.6.5.7.5.6.5.', wood: '6..5..5.6..4..5.', woodBusy: '6.45..5.6.44..53', glass: '4.....3.....3...', tick: '4...2...3...2...',
  drive: '8558558545855854', taiko: '9..6..8...6.7...', taikoFill: '9..6..8..68.8689', snare: '....7..3....7.33', hat: '5.3.4.3.5.3.4.3.', taikoFar: '6...........4...',
};
/** @typedef {keyof typeof BEATS} Beat */

/**
 * @typedef {object} Part
 * @property {string[]} chords
 * @property {[instrument: 'vibe' | 'horn' | 'bell' | 'brass', tune: Tune][]} [tunes]
 * @property {Beat[]} beats
 * @property {'warm' | 'dark' | 'wide'} pad
 * @property {boolean} [crash]   Opens with a cymbal.
 */
/** @type {Record<Mood, { parts: Part[], next?: Mood }>} */
export const FORMS = {
  calm: { parts: [
    { chords: A, pad: 'warm', beats: ['wood', 'bassLong'] },
    { chords: A, pad: 'warm', beats: ['wood', 'bass', 'shakerSoft'], tunes: [['vibe', 'bay']] },
    { chords: A, pad: 'warm', beats: ['woodBusy', 'bass', 'shaker', 'rim', 'kick'], tunes: [['vibe', 'bay']] },
    { chords: B, pad: 'warm', beats: ['wood', 'bass', 'shaker', 'rim', 'kick'], tunes: [['horn', 'sail']] },
    { chords: A, pad: 'warm', beats: ['woodBusy', 'bass', 'shaker', 'rim', 'kick'], tunes: [['vibe', 'bay']] },
    { chords: C, pad: 'wide', beats: ['woodBusy', 'bass', 'shaker', 'rim', 'kick'], tunes: [['bell', 'lift'], ['horn', 'lift']], crash: true },
    { chords: B, pad: 'warm', beats: ['wood', 'bass', 'shakerSoft', 'rim'] },
    { chords: A, pad: 'warm', beats: ['bassLong', 'glass'] },
  ] },
  alert: { parts: [
    { chords: WATCH, pad: 'dark', beats: ['pulse', 'tick', 'taikoFar', 'glass'] },
    { chords: WATCH, pad: 'dark', beats: ['pulse', 'tick', 'taikoFar', 'shakerSoft', 'wood'] },
  ] },
  battle: { parts: [
    { chords: WAR, pad: 'dark', beats: ['drive', 'taiko', 'snare', 'hat', 'pulse'], crash: true },
    { chords: WAR, pad: 'wide', beats: ['drive', 'taiko', 'snare', 'hat', 'pulse', 'kickFour'], tunes: [['brass', 'war']], crash: true },
    { chords: WAR, pad: 'dark', beats: ['drive', 'taiko', 'hat', 'pulse', 'glass'] },
    { chords: WAR, pad: 'wide', beats: ['drive', 'taiko', 'snare', 'hat', 'pulse', 'kickFour'], tunes: [['brass', 'war'], ['bell', 'war']], crash: true },
  ] },
  won: { next: 'calm', parts: [{ chords: ['g', 'a', 'dd', 'dd'], pad: 'wide', beats: ['wood', 'bassLong', 'taikoFar'], tunes: [['brass', 'won'], ['vibe', 'won']], crash: true }] },
  lost: { next: 'calm', parts: [{ chords: ['Bm', 'G', 'Gm', 'DF'], pad: 'dark', beats: ['bassLong', 'glass'] }] },
};
/** @typedef {'calm' | 'alert' | 'battle' | 'won' | 'lost'} Mood */

/** @param {string} bar @returns {{ midi: number, at: number, length: number }[]} */
export const notes = (bar) => [...bar.matchAll(/([A-G][#b]?\d)@([\d.]+):([\d.]+)/g)].map(([, n, at, length]) => ({ midi: pitch(n), at: Number(at), length: Number(length) }));
/** Chord sounding at a beat of a bar. @param {string} bar @param {number} beat @returns {Chord} */
export function chordAt(bar, beat) { const c = bar.split(' '); return CHORDS[/** @type {ChordName} */ (c[Math.min(c.length - 1, Math.floor((beat / 4) * c.length))])]; }
