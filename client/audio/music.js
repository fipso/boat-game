import { hertz } from './bank.js';
import { BEATS, BPM, chordAt, FORMS, notes, TUNES } from './score.js';
/** @import { Recipe } from './bank.js' */
/** @import { Beat, Chord, Mood, Part } from './score.js' */

const BEAT = 60 / BPM, BAR = BEAT * 4, SIXTEENTH = BEAT / 4, AHEAD = 0.7;
/** Sampled pitches per instrument. @type {Record<'vibe' | 'wood' | 'bell' | 'bass', [Recipe, number][]>} */
const KEYS = { vibe: [['vibe67', 67], ['vibe74', 74], ['vibe81', 81]], wood: [['wood55', 55], ['wood62', 62], ['wood69', 69], ['wood76', 76]], bell: [['bellA', 81]], bass: [['bass', 38]] };

/** Convolvers only take rooms at the sound card's own rate. @param {BaseAudioContext} ctx @param {AudioBuffer} from */
export function roomFor(ctx, from) {
  const k = from.sampleRate / ctx.sampleRate, n = Math.floor((from.length - 1) / k), to = ctx.createBuffer(from.numberOfChannels, n, ctx.sampleRate);
  for (let c = 0; c < from.numberOfChannels; c++) { const a = from.getChannelData(c), b = to.getChannelData(c); for (let i = 0; i < n; i++) { const x = i * k, j = Math.floor(x); b[i] = a[j] + (a[j + 1] - a[j]) * (x - j); } }
  return to;
}

/**
 * Plays the score live, a bar at a time, so the mood can change on the next downbeat.
 * Works on any audio context, which lets an offline one render it for checking.
 */
export class Music {
  /** @param {BaseAudioContext} ctx @param {Partial<Record<Recipe, AudioBuffer>>} bank @param {AudioNode} out */
  constructor(ctx, bank, out) {
    this.ctx = ctx; this.bank = bank;
    this.dry = ctx.createGain(); this.dry.connect(out);
    const hall = ctx.createConvolver(), wet = ctx.createGain(); if (bank.hall) hall.buffer = roomFor(ctx, bank.hall); wet.gain.value = 0.9; hall.connect(wet).connect(out);
    this.hall = ctx.createGain(); this.hall.connect(hall);
    // Dotted eighth echo that answers from the other side.
    this.echo = ctx.createGain(); const l = ctx.createDelay(2), r = ctx.createDelay(2), back = ctx.createGain(), soft = ctx.createBiquadFilter(), pl = ctx.createStereoPanner(), pr = ctx.createStereoPanner(), level = ctx.createGain();
    l.delayTime.value = r.delayTime.value = BEAT * 0.75; back.gain.value = 0.34; soft.frequency.value = 2600; pl.pan.value = -0.6; pr.pan.value = 0.6; level.gain.value = 0.5;
    this.echo.connect(l).connect(soft).connect(r).connect(back).connect(l); l.connect(pl).connect(level); r.connect(pr).connect(level); level.connect(out); level.connect(this.hall);
    /** @type {Mood} */
    this.mood = 'calm';
    /** @type {Mood} */
    this.playing = 'calm';
    this.part = 0; this.bar = 0; this.next = -1; this.count = 0;
    /** Where calm was left, so a fight does not restart the piece. */
    this.resume = 0;
  }

  /** @param {Mood} mood takes effect on the next bar */
  set(mood) { this.mood = mood; }

  /** Schedules whatever starts soon. Call it often. @param {number} [ahead] */
  tick(ahead = AHEAD) {
    const now = this.ctx.currentTime;
    if (this.next < 0 || this.next < now - 0.05) this.next = now + 0.12;
    while (this.next < now + ahead) { this.step(this.next); this.next += BAR; }
  }

  /** @param {number} at */
  step(at) {
    if (this.mood !== this.playing) {
      if (this.playing === 'calm') this.resume = (this.part + (this.bar > 3 ? 1 : 0)) % FORMS.calm.parts.length;
      this.playing = this.mood; this.part = this.mood === 'calm' ? this.resume : 0; this.bar = 0;
    }
    const form = FORMS[this.playing], part = form.parts[this.part], last = this.bar === part.chords.length - 1;
    this.write(part, this.bar, at, last);
    this.count++;
    if (last) { this.bar = 0; this.part++; if (this.part >= form.parts.length) { this.part = 0; if (form.next) { this.mood = this.playing = form.next; this.part = this.resume; } } } else this.bar++;
  }

  /** @param {Part} part @param {number} bar @param {number} at @param {boolean} last */
  write(part, bar, at, last) {
    const line = part.chords[bar], halves = line.split(' ');
    halves.forEach((_, i) => { const T = BAR / halves.length; this.pad(chordAt(line, (4 / halves.length) * i), at + T * i, T, part.pad); });
    if (part.crash && bar === 0) this.hit('crash', at, 0.34, 0.25, 0.4);
    if (last && this.playing === 'calm') this.hit('swell', at + BAR - 2.2, 0.13, -0.2, 0.4);
    for (const name of part.beats) this.beat(name === 'taiko' && bar % 4 === 3 ? 'taikoFill' : name, line, at);
    for (const [voice, tune] of part.tunes ?? []) for (const n of notes(TUNES[tune][bar])) {
      const t = at + n.at * BEAT + this.human(0.008), len = n.length * BEAT;
      if (voice === 'vibe') this.key('vibe', n.midi, t, 0.26, 0.12, 0.35, 0.3);
      else if (voice === 'bell') this.key('bell', n.midi + (this.playing === 'battle' ? 12 : 0), t, this.playing === 'battle' ? 0.05 : 0.1, 0.3, 0.5, 0.35);
      else this.horn(n.midi - 12, t, len, voice === 'brass');
    }
  }

  /** @param {Beat} name @param {string} line @param {number} at */
  beat(name, line, at) {
    let k = this.count % 2;
    [...BEATS[name]].forEach((d, i) => {
      if (d === '.') return;
      const v = Number(d) / 9, swing = i % 4 === 3 ? 0.012 : 0, t = at + i * SIXTEENTH + swing, c = chordAt(line, i / 4), tones = [...c.notes, ...c.notes.map((n) => n + 12)];
      switch (name) {
        case 'wood': case 'woodBusy': { const n = tones[[1, 3, 2, 4, 3, 5, 4, 6][k++ % 8]]; this.key('wood', n + 12 > 84 ? n : n + 12, t + this.human(0.006), 0.24 * v, ((k * 7) % 5) / 5 - 0.4, 0.22, 0.2); break; }
        case 'glass': this.key('bell', c.notes[(k++ * 2 + 1) % 4] + 24, t + this.human(0.01), 0.13 * v, k % 2 ? 0.45 : -0.45, 0.6, 0.5); break;
        case 'bass': case 'bassLong': this.key('bass', (i === 6 || i === 14 ? c.alt : c.bass) + (c.bass < 31 ? 12 : 0), t, 0.42 * v, 0, 0.04, 0, name === 'bassLong' ? BAR * 0.95 : i % 8 === 0 ? BEAT * 1.3 : BEAT * 0.5); break;
        case 'pulse': this.key('bass', c.bass + (c.bass < 31 ? 12 : 0), t, (this.playing === 'alert' ? 0.52 : 0.3) * v, 0, 0.03, 0, SIXTEENTH * 1.5); break;
        case 'drive': this.string((Number(d) > 6 ? c.bass + 24 : c.alt + 24) + (c.bass < 31 && Number(d) > 6 ? 0 : 0), t, v); break;
        case 'shaker': case 'shakerSoft': this.hit(i % 4 === 0 ? 'shaker1' : 'shaker2', t + this.human(0.004), 0.42 * v, 0.35, 0.1); break;
        case 'rim': this.hit('rim', t, 0.24 * v, -0.3, 0.3); break;
        case 'tick': this.hit('rim', t, 0.24 * v, i % 8 ? 0.4 : -0.4, 0.5, 1.5); break;
        case 'kick': case 'kickFour': this.hit('kick', t, (name === 'kick' ? 0.34 : 0.4) * v, 0, 0.02); break;
        case 'hat': this.hit('hat', t, 0.4 * v, 0.25, 0.05); break;
        case 'snare': this.hit('snare', t, 0.42 * v, -0.08, 0.25); break;
        case 'taiko': case 'taikoFill': case 'taikoFar': this.hit(v > 0.85 || name === 'taikoFar' ? 'taiko1' : 'taiko2', t, (name === 'taikoFar' ? 0.3 : 0.44) * v, v > 0.85 ? -0.1 : 0.2, name === 'taikoFar' ? 0.5 : 0.22); break;
      }
    });
  }

  /** People do not play like clocks. @param {number} s */
  human(s) { return (Math.random() - 0.5) * 2 * s; }

  /** One shot of a sample. @param {Recipe} name @param {number} at @param {number} gain @param {number} pan @param {number} hall @param {number} [rate] @param {number} [echo] @param {number} [length] */
  hit(name, at, gain, pan, hall, rate = 1, echo = 0, length = 0) {
    const c = this.ctx, b = this.bank[name]; if (!b) return; at = Math.max(at, c.currentTime);
    const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = gain; p.pan.value = pan; s.connect(g).connect(p).connect(this.dry); s.start(at);
    if (length) { g.gain.setValueAtTime(gain, at + length); g.gain.exponentialRampToValueAtTime(0.0001, at + length + 0.09); s.stop(at + length + 0.1); }
    this.send(p, this.hall, hall); this.send(p, this.echo, echo);
  }
  /** @param {AudioNode} from @param {AudioNode} to @param {number} amount */
  send(from, to, amount) { if (amount <= 0) return; const g = this.ctx.createGain(); g.gain.value = amount; from.connect(g).connect(to); }

  /** Pitched sample, transposed from the nearest take. @param {keyof typeof KEYS} voice @param {number} midi @param {number} at @param {number} gain @param {number} pan @param {number} hall @param {number} echo @param {number} [length] */
  key(voice, midi, at, gain, pan, hall, echo, length) { const [name, base] = KEYS[voice].reduce((a, b) => (Math.abs(b[1] - midi) < Math.abs(a[1] - midi) ? b : a)); this.hit(name, at, gain, pan, hall, 2 ** ((midi - base) / 12), echo, length); }

  /** @param {OscillatorType} type @param {number} midi @param {number} cents @param {number} at @param {number} end @param {AudioNode} to */
  osc(type, midi, cents, at, end, to) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = hertz(midi); o.detune.value = cents; o.connect(to); o.start(at); o.stop(end); return o; }

  /** Slow chord: detuned saws under a soft filter, with a sine on top for air. @param {Chord} chord @param {number} at @param {number} T @param {Part['pad']} kind */
  pad(chord, at, T, kind) {
    const c = this.ctx, end = at + T + 1.1, f = c.createBiquadFilter(), g = c.createGain(), l = c.createStereoPanner(), r = c.createStereoPanner(), top = kind === 'dark' ? 800 : kind === 'wide' ? 2300 : 1700, level = kind === 'dark' ? 0.034 : kind === 'wide' ? 0.024 : 0.02;
    f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.setValueAtTime(top * 0.6, at); f.frequency.linearRampToValueAtTime(top, at + T * 0.6); f.frequency.linearRampToValueAtTime(top * 0.6, end);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + 0.35); g.gain.setValueAtTime(level, at + T); g.gain.linearRampToValueAtTime(0, end);
    l.pan.value = -0.65; r.pan.value = 0.65; l.connect(f); r.connect(f); f.connect(g); g.connect(this.dry); this.send(g, this.hall, 0.55);
    for (const n of chord.notes) { this.osc('sawtooth', n, -7, at, end, l); this.osc('sawtooth', n, 7, at, end, r); if (kind !== 'dark') this.osc('sine', n + 12, 3, at, end, n % 2 ? l : r); }
  }

  /** Flugelhorn when calm, open brass in a fight. @param {number} midi @param {number} at @param {number} len @param {boolean} bright */
  horn(midi, at, len, bright) {
    const c = this.ctx, end = at + len + 0.18, f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(), wob = c.createOscillator(), depth = c.createGain(), peak = bright ? 2300 : 1050, level = bright ? 0.085 : 0.075;
    f.type = 'lowpass'; f.Q.value = 0.8; f.frequency.setValueAtTime(260, at); f.frequency.linearRampToValueAtTime(peak, at + (bright ? 0.06 : 0.12)); f.frequency.setTargetAtTime(peak * 0.55, at + 0.12, 0.3);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + (bright ? 0.035 : 0.08)); g.gain.setTargetAtTime(level * 0.78, at + 0.1, 0.25); g.gain.setTargetAtTime(0, at + len * 0.94, 0.05);
    wob.frequency.value = 5.1; depth.gain.setValueAtTime(0, at); depth.gain.linearRampToValueAtTime(len > 0.7 ? 9 : 0, at + Math.max(0.5, len * 0.6)); wob.connect(depth); wob.start(at); wob.stop(end); p.pan.value = -0.18;
    for (const [type, n, cents] of /** @type {[OscillatorType, number, number][]} */ ([['sawtooth', midi, -4], ['sawtooth', midi, 5], ['triangle', midi, 0], ...(bright ? [['sawtooth', midi - 12, 2]] : [])])) depth.connect(this.osc(type, n, cents, at, end, f).detune);
    f.connect(g).connect(p).connect(this.dry); this.send(p, this.hall, 0.5); this.send(p, this.echo, 0.1);
  }

  /** Short low string stroke. @param {number} midi @param {number} at @param {number} v */
  string(midi, at, v) {
    const c = this.ctx, end = at + 0.2, f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner();
    f.type = 'lowpass'; f.Q.value = 1; f.frequency.setValueAtTime(500 + 1900 * v, at); f.frequency.exponentialRampToValueAtTime(380, at + 0.15);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.115 * v, at + 0.008); g.gain.setTargetAtTime(0, at + 0.05, 0.045); p.pan.value = 0.15;
    this.osc('sawtooth', midi, -8, at, end, f); this.osc('sawtooth', midi, 8, at, end, f); f.connect(g).connect(p).connect(this.dry); this.send(p, this.hall, 0.18);
  }
}
