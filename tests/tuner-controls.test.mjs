import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NO_READOUT,
  LAMP_CENTS,
  LEVEL_LIGHTS,
  readoutText,
  readoutWords,
  readoutName,
  atMostEvery,
  nextReadout,
  lampFor,
  levelLights,
  transposeText,
  calibrationText,
  concertText,
  dragValue,
} from '../src/practice/ui/tuner-controls.js';
import {
  STROBE_LANES,
  STROBE_DEFAULT_COLORS,
  StrobeView,
  laneColor,
  lanePosition,
  ribbonShape,
  strobeColors,
} from '../src/practice/ui/strobe-view.js';
import {
  TUNER_A4_RANGE,
  TUNER_CALIBRATION_RANGE,
  TUNER_MODES,
  TUNER_READOUTS,
  TUNER_TRANSPOSE_RANGE,
  analyzeFrequency,
  chromaticNotes,
  noteLabel,
} from '../src/audio/tuner.js';

const MINUS = '−'; // the meter's minus sign: a true minus, not the hyphen-minus

// A reading as analyzeFrequency gives it: `cents` from `midi`, with the frequency that makes.
const at = (cents, midi = 69) => ({ centsExact: cents, midi, hz: 440 * 2 ** ((midi - 69 + cents / 100) / 12) });

// Seeded generator (an LCG) so the sweeps are repeatable.
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const label = (value) => (typeof value === 'string' ? JSON.stringify(value) : String(value));

// ---------------------------------------------------------------------------------------------
// The readout under the strobe

// Cents (the default readout, also for a mode it does not know): tenths of a cent, "+" when sharp and
// a true minus sign (U+2212) when flat.
test('readoutText in cents shows tenths with "+" when sharp and a true minus sign when flat', () => {
  assert.equal(readoutText(at(3.2), 'cents'), '+3.2 ¢');
  assert.equal(readoutText(at(7.26), 'cents'), '+7.3 ¢');
  assert.equal(readoutText(at(49.96), 'cents'), '+50.0 ¢');
  assert.equal(readoutText(at(-12.34), 'cents'), `${MINUS}12.3 ¢`);
  assert.equal(readoutText(at(-0.06), 'cents'), `${MINUS}0.1 ¢`);
  assert.equal(readoutText(at(-87.66), 'cents'), `${MINUS}87.7 ¢`);
  assert.ok(!readoutText(at(-5)).includes('-'), 'no hyphen-minus');
  for (const mode of [undefined, 'volts', '']) assert.equal(readoutText(at(-5), mode), `${MINUS}5.0 ¢`, label(mode));
});

// Zero has no sign, and neither has anything that rounds to zero ("−0.0" would read as flat). With
// whole cents the tenths go and the sign stays.
test('readoutText shows zero without a sign, and whole cents when asked', () => {
  for (const cents of [0, -0, 0.04, -0.04, 1e-9, -1e-9]) assert.equal(readoutText(at(cents)), '0.0 ¢', String(cents));
  for (const cents of [0, -0, 0.4, -0.4, -0.49]) {
    assert.equal(readoutText(at(cents), 'cents', { whole: true }), '0 ¢', String(cents));
  }
  assert.equal(readoutText(at(3.6), 'cents', { whole: true }), '+4 ¢');
  assert.equal(readoutText(at(0.6), 'cents', { whole: true }), '+1 ¢');
  assert.equal(readoutText(at(48.7), 'cents', { whole: true }), '+49 ¢');
  assert.equal(readoutText(at(-3.6), 'cents', { whole: true }), `${MINUS}4 ¢`);
  assert.equal(readoutText(at(-0.6), 'cents', { whole: true }), `${MINUS}1 ¢`);
  assert.equal(readoutText(at(-12.34), 'cents', { whole: true }), `${MINUS}12 ¢`);
});

// Hz: the frequency heard in hundredths of a hertz. MIDI: the named note plus its fraction, so A4 in
// tune is 69.00. Whole cents change neither.
test('readoutText in hz shows hundredths of a hertz, in midi the note with its fraction', () => {
  assert.equal(readoutText({ centsExact: 0, midi: 69, hz: 440 }, 'hz'), '440.00 Hz');
  assert.equal(readoutText({ centsExact: 1.5, midi: 28, hz: 41.239 }, 'hz'), '41.24 Hz');
  assert.equal(readoutText({ centsExact: -3, midi: 105, hz: 3511.1272 }, 'hz', { whole: true }), '3511.13 Hz');
  assert.equal(readoutText({ centsExact: 0, midi: 69, hz: 440 }, 'midi'), 'MIDI 69.00');
  assert.equal(readoutText({ centsExact: -12.34, midi: 69, hz: 436.87 }, 'midi'), 'MIDI 68.88');
  assert.equal(readoutText({ centsExact: 25, midi: 60, hz: 265.4 }, 'midi'), 'MIDI 60.25');
  assert.equal(readoutText({ centsExact: -50, midi: 40, hz: 80.06 }, 'midi', { whole: true }), 'MIDI 39.50');
});

// Readings straight from analyzeFrequency. With a capo at the second fret (transpose +2) a sounding
// B4 is named A4: MIDI reads in the meter's names, Hz gives what sounds.
test('readouts of analyzeFrequency readings, a transposed one included', () => {
  const flat = analyzeFrequency(440 * 2 ** (-13.7 / 1200), 440, 'chromatic');
  assert.equal(flat.label, 'A4');
  assert.equal(readoutText(flat), `${MINUS}13.7 ¢`);
  assert.equal(readoutText(flat, 'cents', { whole: true }), `${MINUS}14 ¢`);
  assert.equal(readoutText(flat, 'hz'), '436.53 Hz');
  assert.equal(readoutText(flat, 'midi'), 'MIDI 68.86');
  assert.equal(readoutWords(flat), '13.7 cents flat');
  assert.equal(lampFor(flat), 'flat');

  const capo = analyzeFrequency(440 * 2 ** (2 / 12), 440, 'chromatic', null, { transpose: 2 });
  assert.equal(capo.label, 'A4');
  assert.equal(readoutText(capo, 'midi'), 'MIDI 69.00');
  assert.equal(readoutText(capo, 'hz'), '493.88 Hz');
  assert.equal(readoutText(capo), '0.0 ¢');
  assert.equal(readoutWords(capo), 'In tune');

  // Outside the tuner's range there is no reading, and the readout shows its dots.
  const none = analyzeFrequency(5, 440, 'chromatic');
  assert.equal(none, null);
  assert.equal(readoutText(none), NO_READOUT);
});

// Nothing measured (no reading, or a distance that is not a finite number): four middle dots in every
// mode, and "No note" in words.
test('readoutText shows NO_READOUT and readoutWords "No note" when nothing is measured', () => {
  assert.equal(NO_READOUT, '·'.repeat(4));
  const nothing = [
    null,
    undefined,
    {},
    { centsExact: NaN, midi: 69, hz: 440 },
    { centsExact: Infinity, midi: 69, hz: 440 },
    { centsExact: -Infinity, midi: 69, hz: 440 },
    { centsExact: '5', midi: 69, hz: 440 },
    { centsExact: null, midi: 69, hz: 440 },
  ];
  for (const reading of nothing) {
    for (const mode of TUNER_READOUTS) {
      assert.equal(readoutText(reading, mode), NO_READOUT, `${JSON.stringify(reading)} ${mode}`);
      assert.equal(readoutText(reading, mode, { whole: true }), NO_READOUT);
      assert.equal(readoutWords(reading, mode), 'No note');
    }
  }
});

// What a screen reader hears: words, not symbols ("flat"/"sharp" for the sign, "hertz", "MIDI
// note"), and "In tune" for a readout of zero.
test('readoutWords speaks the readout in words', () => {
  assert.equal(readoutWords(at(3.2)), '3.2 cents sharp');
  assert.equal(readoutWords(at(-12.34)), '12.3 cents flat');
  assert.equal(readoutWords(at(-12.34), 'cents', { whole: true }), '12 cents flat');
  assert.equal(readoutWords(at(7.6), 'cents', { whole: true }), '8 cents sharp');
  for (const cents of [0, -0, 0.04, -0.04]) assert.equal(readoutWords(at(cents)), 'In tune', String(cents));
  for (const cents of [0.4, -0.4]) assert.equal(readoutWords(at(cents), 'cents', { whole: true }), 'In tune');
  assert.equal(readoutWords({ centsExact: 0, midi: 69, hz: 440 }, 'hz'), '440.00 hertz');
  assert.equal(readoutWords({ centsExact: -12.34, midi: 69, hz: 436.87 }, 'midi'), 'MIDI note 68.88');
  for (const cents of [-33.3, 0, 21.7]) {
    for (const mode of TUNER_READOUTS) {
      const words = readoutWords(at(cents), mode);
      assert.doesNotMatch(words, /[¢+−-]|Hz/, words);
    }
  }
});

// The text and the words never disagree: the same number, "sharp" for "+", "flat" for "−", "In tune"
// exactly when the text shows zero, whichever way a value rounds (seeded sweep, dense near zero).
test('readoutWords agrees with readoutText on the number and the direction', () => {
  const random = seeded(11);
  for (let n = 0; n < 3000; n++) {
    const cents = n < 41 ? (n - 20) / 200 : (random() - 0.5) * 120;
    for (const whole of [false, true]) {
      const text = readoutText(at(cents), 'cents', { whole });
      const words = readoutWords(at(cents), 'cents', { whole });
      const match = text.match(whole ? /^([+−]?)(\d+) ¢$/ : /^([+−]?)(\d+\.\d) ¢$/);
      assert.ok(match, `${cents} → ${text}`);
      const [, sign, number] = match;
      if (sign === '') {
        assert.equal(Number(number), 0, text);
        assert.equal(words, 'In tune', `${cents} → ${text}`);
      } else {
        assert.notEqual(Number(number), 0, `${cents} → ${text}`); // never "+0.0" or "−0.0"
        assert.equal(words, `${number} cents ${sign === '+' ? 'sharp' : 'flat'}`);
        assert.equal(sign === '+', cents > 0, `${cents} → ${text}`);
      }
      assert.ok(Math.abs(Number(number) - Math.abs(cents)) <= (whole ? 0.5 : 0.05) + 1e-9, `${cents} → ${text}`);
    }
  }
});

// Tapping the readout steps cents → hz → midi → cents; a mode it does not know starts the cycle
// again. Any list cycles the same way.
test('nextReadout cycles cents, hz, midi and back to cents', () => {
  assert.deepEqual(TUNER_READOUTS, ['cents', 'hz', 'midi']);
  assert.equal(nextReadout('cents', TUNER_READOUTS), 'hz');
  assert.equal(nextReadout('hz', TUNER_READOUTS), 'midi');
  assert.equal(nextReadout('midi', TUNER_READOUTS), 'cents');
  let mode = 'hz';
  for (let i = 0; i < TUNER_READOUTS.length; i++) mode = nextReadout(mode, TUNER_READOUTS);
  assert.equal(mode, 'hz');
  for (const unknown of ['volts', undefined, null, '', 'Cents']) {
    assert.equal(nextReadout(unknown, TUNER_READOUTS), 'cents', label(unknown));
  }
  assert.equal(nextReadout('needle', TUNER_MODES), 'strobe');
  assert.equal(nextReadout('strobe', TUNER_MODES), 'needle');
  assert.equal(nextReadout('only', ['only']), 'only');
  assert.deepEqual(TUNER_READOUTS, ['cents', 'hz', 'midi'], 'the list is not changed');
});

// The readout's name for a screen reader (its aria-label): the reading in words, as the readout shows
// it (tenths, or whole cents), then what pressing it does: the readout that comes next.
test('readoutName says the reading in words and what pressing the readout does', () => {
  const d4 = { centsExact: 16.6, midi: 62, hz: 296.5 };
  assert.equal(readoutName(d4, 'cents', TUNER_READOUTS), '16.6 cents sharp; switch to frequency');
  assert.equal(readoutName(d4, 'cents', TUNER_READOUTS, { whole: true }), '17 cents sharp; switch to frequency');
  assert.equal(readoutName(d4, 'hz', TUNER_READOUTS), '296.50 hertz; switch to MIDI note');
  assert.equal(readoutName(d4, 'midi', TUNER_READOUTS), 'MIDI note 62.17; switch to cents');
  assert.equal(readoutName(at(-3.04), 'cents', TUNER_READOUTS), '3.0 cents flat; switch to frequency');
  assert.equal(readoutName(at(0.04), 'cents', TUNER_READOUTS), 'In tune; switch to frequency');
  assert.equal(readoutName(null, 'cents', TUNER_READOUTS), 'No note; switch to frequency');
  assert.equal(readoutName(null, 'hz', TUNER_READOUTS), 'No note; switch to MIDI note');
  assert.equal(readoutName(null, 'midi', TUNER_READOUTS), 'No note; switch to cents');
});

// Once the note is no longer heard (the readout is dim then), the name says so before the reading; with no
// reading there is nothing last heard to name.
test('readoutName says "Last heard" before the reading of a note no longer heard', () => {
  const d4 = { centsExact: 16.6, midi: 62, hz: 296.5 };
  const name = (reading, mode, options) => readoutName(reading, mode, TUNER_READOUTS, { unheard: true, ...options });
  assert.equal(name(d4, 'cents'), 'Last heard 16.6 cents sharp; switch to frequency');
  assert.equal(name(d4, 'cents', { whole: true }), 'Last heard 17 cents sharp; switch to frequency');
  assert.equal(name(d4, 'hz'), 'Last heard 296.50 hertz; switch to MIDI note');
  assert.equal(name(d4, 'midi'), 'Last heard MIDI note 62.17; switch to cents');
  assert.equal(name(at(-3.04), 'cents'), 'Last heard 3.0 cents flat; switch to frequency');
  assert.equal(name(at(0.04), 'cents'), 'Last heard in tune; switch to frequency');
  for (const mode of TUNER_READOUTS) {
    assert.equal(name(null, mode), readoutName(null, mode, TUNER_READOUTS), mode);
    assert.equal(name(d4, mode, { unheard: false }), readoutName(d4, mode, TUNER_READOUTS), mode);
  }
});

// The name and the readout's text never disagree: the same number in every mode, "sharp" for "+" and
// "flat" for "−" (seeded sweep), and the name has words where the text has symbols.
test('readoutName carries the number the readout shows, in every mode', () => {
  const random = seeded(23);
  for (let n = 0; n < 2000; n++) {
    const reading = at((random() - 0.5) * 100, 24 + Math.floor(random() * 80));
    for (const mode of TUNER_READOUTS) {
      for (const whole of [false, true]) {
        const text = readoutText(reading, mode, { whole });
        const name = readoutName(reading, mode, TUNER_READOUTS, { whole });
        assert.doesNotMatch(name, /[¢+−]|Hz/, name);
        const number = text.match(/\d+(\.\d+)?/)[0];
        if (mode === 'cents' && Number(number) === 0) assert.match(name, /^In tune; /, `${text} → ${name}`);
        else assert.ok(name.startsWith(mode === 'midi' ? `MIDI note ${number};` : `${number} `), `${text} → ${name}`);
        if (mode === 'cents' && /^[+−]/.test(text)) assert.match(name, text.startsWith('+') ? / sharp; / : / flat; /, `${text} → ${name}`);
      }
    }
  }
});

// A stand-in for performance.now(), setTimeout and clearTimeout: run(to) moves the clock on to `to`,
// running each timer that falls due on the way at its own time, in order.
function fakeTime() {
  let now = 0;
  let next = 1;
  const timers = new Map();
  return {
    clock: () => now,
    later: (fn, ms) => {
      timers.set(next, { fn, at: now + ms });
      return next++;
    },
    cancel: (id) => void timers.delete(id),
    pending: () => timers.size,
    run(to) {
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= to).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = to;
    },
  };
}

// The readout's name follows the readings at most every `ms`: the first push runs at once; pushes
// sooner than that wait, one timer for all of them, and the latest value runs when the time is up.
// A push long after runs at once again.
test('atMostEvery runs at once, then waits, and runs the latest value when the time is up', () => {
  const time = fakeTime();
  const ran = [];
  const naming = atMostEvery(400, (value) => ran.push([time.clock(), value]), time);
  naming.push('a');
  assert.deepEqual(ran, [[0, 'a']]);
  time.run(100);
  naming.push('b');
  time.run(250);
  naming.push('c');
  assert.deepEqual(ran, [[0, 'a']], 'too soon: nothing runs');
  assert.equal(time.pending(), 1, 'one timer however many pushes');
  time.run(399);
  assert.equal(ran.length, 1);
  time.run(400);
  assert.deepEqual(ran, [[0, 'a'], [400, 'c']], 'the latest value, when the time is up');
  assert.equal(time.pending(), 0);
  time.run(500);
  naming.push('d');
  assert.equal(ran.length, 2, '100 ms after the last run: it waits');
  time.run(800);
  assert.deepEqual(ran.at(-1), [800, 'd']);
  time.run(5000);
  naming.push('e');
  assert.deepEqual(ran.at(-1), [5000, 'e'], 'long after: at once');
  assert.equal(time.pending(), 0);
});

// now() runs at once (the readout pressed: its name says the new readout straight away) and takes the
// place of a push waiting; the next push counts its time from then.
test('atMostEvery.now() runs at once and replaces the push waiting', () => {
  const time = fakeTime();
  const ran = [];
  const naming = atMostEvery(400, (value) => ran.push([time.clock(), value]), time);
  naming.push('a');
  time.run(100);
  naming.push('b');
  time.run(150);
  naming.now('c');
  assert.deepEqual(ran, [[0, 'a'], [150, 'c']]);
  assert.equal(time.pending(), 0, 'the push waiting is dropped');
  time.run(1000);
  assert.equal(ran.length, 2, 'and never runs');
  naming.push('d');
  time.run(1100);
  naming.now('e');
  naming.now('f');
  assert.deepEqual(ran.slice(2), [[1000, 'd'], [1100, 'e'], [1100, 'f']], 'now() is never held back');
  naming.push('g');
  time.run(1499);
  assert.equal(ran.length, 5);
  time.run(1500);
  assert.deepEqual(ran.at(-1), [1500, 'g']);
});

// Readings as the strobe gives them, every 0 to 40 ms for 20 s (seeded): the runs are never less than
// `ms` apart, each runs the latest value pushed before it, and the last value pushed always lands.
test('atMostEvery never runs more often than every `ms`, and the last value lands', () => {
  const random = seeded(5);
  const time = fakeTime();
  const log = [];
  const naming = atMostEvery(400, (value) => log.push({ ran: value, at: time.clock() }), time);
  let t = 0;
  while (t < 20000) {
    t += random() * 40;
    time.run(t);
    const value = Math.round(random() * 1e6);
    log.push({ pushed: value, at: t });
    naming.push(value);
  }
  const lastPush = t;
  time.run(t + 5000);
  const runs = log.filter((entry) => 'ran' in entry);
  assert.ok(runs.length >= 48 && runs.length <= 52, `${runs.length} runs in 20 s`);
  for (let i = 1; i < runs.length; i++) assert.ok(runs[i].at - runs[i - 1].at >= 400 - 1e-9, `${runs[i - 1].at} → ${runs[i].at}`);
  let latest = null;
  for (const entry of log) {
    if ('pushed' in entry) latest = entry.pushed;
    else assert.equal(entry.ran, latest, `at ${entry.at}`);
  }
  assert.equal(runs.at(-1).ran, latest, 'the last value lands');
  assert.ok(runs.at(-1).at - lastPush <= 400, 'within one wait');
});

// ---------------------------------------------------------------------------------------------
// The lamps and the level meter

// The lamps light only while the note is further off than LAMP_CENTS, and show which way: exactly
// ±10 cents is not lit. No note (or no finite distance) lights nothing.
test('lampFor lights flat or sharp only beyond ±10 cents', () => {
  assert.equal(LAMP_CENTS, 10);
  for (const cents of [0, 9.99, -9.99, 10, -10]) assert.equal(lampFor(at(cents)), null, String(cents));
  for (const cents of [10.01, 10.5, 49, 300]) assert.equal(lampFor(at(cents)), 'sharp', String(cents));
  for (const cents of [-10.01, -10.5, -49, -120]) assert.equal(lampFor(at(cents)), 'flat', String(cents));
  const nothing = [null, undefined, {}, { centsExact: NaN }, { centsExact: Infinity }, { centsExact: -Infinity }, { centsExact: '25' }];
  for (const reading of nothing) assert.equal(lampFor(reading), null, JSON.stringify(reading));
});

// The lamps follow the exact distance (what the strobe refines to tenths), not the whole cents the
// needle and the status line round to.
test('lampFor follows the exact distance of an analyzeFrequency reading', () => {
  const reading = (cents) => analyzeFrequency(440 * 2 ** (cents / 1200), 440, 'chromatic');
  const sharp = reading(10.3);
  assert.equal(sharp.rawCents, 10);
  assert.equal(lampFor(sharp), 'sharp');
  const near = reading(9.7);
  assert.equal(near.rawCents, 10);
  assert.equal(lampFor(near), null);
  assert.equal(lampFor(reading(-10.3)), 'flat');
  assert.equal(lampFor(reading(-9.7)), null);
});

// The level is the frame's linear peak (0–1, above 1 when the input boost overdrives it): no light at
// −60 dBFS (0.001) and below, every light at full scale and above; a missing level lights nothing.
test('levelLights: none at −60 dBFS and below, all LEVEL_LIGHTS at full scale and above', () => {
  assert.equal(LEVEL_LIGHTS, 12);
  for (const level of [0.001, 0.0009, 0.0005, 1e-6, 1e-300, 0]) assert.equal(levelLights(level), 0, String(level));
  for (const level of [1, 1.5, 4, 1e6]) assert.equal(levelLights(level), LEVEL_LIGHTS, String(level));
  for (const level of [NaN, undefined, null, -0.5, -1, -Infinity]) assert.equal(levelLights(level), 0, String(level));
});

// One light more for every 5 dB above −60 dBFS: the middle of the k-th 5 dB band lights k, the count
// never goes down as the level rises (seeing every count from 0 to 12), and another number of lights
// spreads the same 60 dB.
test('levelLights adds a light every 5 dB and never goes down as the level rises', () => {
  for (let k = 1; k <= LEVEL_LIGHTS; k++) {
    const db = -60 + 5 * k - 2.5;
    assert.equal(levelLights(10 ** (db / 20)), k, `${db} dBFS`);
  }
  assert.equal(levelLights(0.001 * 1.001), 1, 'just above −60 dBFS');
  assert.equal(levelLights(0.05), 7); // −26 dBFS
  assert.equal(levelLights(0.2), 10); // −14 dBFS
  assert.equal(levelLights(0.5), 11); // −6 dBFS

  let last = 0;
  const seen = new Set();
  for (let i = 0; i <= 4000; i++) {
    const level = 10 ** (-5 + (6 * i) / 4000); // 1e-5 to 10
    const lit = levelLights(level);
    assert.ok(lit >= last, `${level}: ${lit} lights after ${last}`);
    last = lit;
    seen.add(lit);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), Array.from({ length: LEVEL_LIGHTS + 1 }, (_, i) => i));

  assert.equal(levelLights(1, 24), 24);
  assert.equal(levelLights(3, 24), 24);
  assert.equal(levelLights(0.001, 24), 0);
  assert.equal(levelLights(10 ** (-31.25 / 20), 24), 12); // 2.5 dB a light
  assert.equal(levelLights(10 ** (-58.75 / 20), 24), 1);
  assert.equal(levelLights(0.0011, 1), 1);
  assert.equal(levelLights(0.0009, 1), 0);
});

// ---------------------------------------------------------------------------------------------
// Transposition, calibration and Concert A as the meter shows them

// The sign (a true minus below zero), the semitones and the key a C shape sounds in, spelled as the
// tuner names notes (E♭, B♭, C♯).
test('transposeText shows the signed semitones and the key a C shape sounds in', () => {
  assert.equal(transposeText(0), '+0 · Key C');
  assert.equal(transposeText(3), '+3 · Key E♭');
  assert.equal(transposeText(2), '+2 · Key D');
  assert.equal(transposeText(1), '+1 · Key C♯');
  assert.equal(transposeText(7), '+7 · Key G');
  assert.equal(transposeText(12), '+12 · Key C');
  assert.equal(transposeText(-1), `${MINUS}1 · Key B`);
  assert.equal(transposeText(-2), `${MINUS}2 · Key B♭`);
  assert.equal(transposeText(-5), `${MINUS}5 · Key G`);
  assert.equal(transposeText(-12), `${MINUS}12 · Key C`);
});

// Every step of TUNER_TRANSPOSE_RANGE has its own text; the key repeats every octave in the tuner's
// note names and never carries an octave number, even far outside the range.
test('transposeText over the whole transposition range', () => {
  const names = chromaticNotes(4).map((note) => note.label.replace(/\d+$/, '')); // C, C♯, D, E♭, …
  const [low, high] = TUNER_TRANSPOSE_RANGE;
  const texts = new Set();
  for (let n = low; n <= high; n++) {
    const text = transposeText(n);
    texts.add(text);
    const match = text.match(/^([+−])(\d+) · Key (.+)$/);
    assert.ok(match, text);
    assert.equal(match[1], n < 0 ? MINUS : '+', text);
    assert.equal(Number(match[2]), Math.abs(n), text);
    assert.equal(match[3], names[((n % 12) + 12) % 12], text);
  }
  assert.equal(texts.size, high - low + 1);
  assert.equal(transposeText(-61), `${MINUS}61 · Key B`);
  assert.equal(transposeText(-72), `${MINUS}72 · Key C`);
  assert.equal(transposeText(100), '+100 · Key E');
});

// Fractions round to whole semitones; anything that is not a number reads as no transposition, and
// nothing ever shows as "−0".
test('transposeText rounds to whole semitones and reads non-numbers as +0', () => {
  assert.equal(transposeText(2.6), '+3 · Key E♭');
  assert.equal(transposeText(-1.6), `${MINUS}2 · Key B♭`);
  for (const zero of [-0, -0.4, 0.4, NaN, undefined, null, 'x', '']) {
    assert.equal(transposeText(zero), '+0 · Key C', label(zero));
  }
  assert.equal(transposeText('5'), '+5 · Key F');
});

// The calibration (cents the device's clock is off) as the clock's speed in percent with three
// decimals: 100.000% is none. A missing or unreadable value is none; a number stored as text counts.
test('calibrationText shows the clock as a percentage with three decimals', () => {
  assert.equal(calibrationText(0), '100.000%');
  assert.equal(calibrationText(1), '100.058%');
  assert.equal(calibrationText(-1), '99.942%');
  assert.equal(calibrationText(TUNER_CALIBRATION_RANGE[1]), '100.289%');
  assert.equal(calibrationText(TUNER_CALIBRATION_RANGE[0]), '99.712%');
  assert.equal(calibrationText(0.01), '100.001%');
  assert.equal(calibrationText(1200), '200.000%'); // an octave fast: twice the speed
  assert.equal(calibrationText(-1200), '50.000%');
  for (const value of [undefined, null, NaN, '', 'abc', {}, -0]) assert.equal(calibrationText(value), '100.000%', label(value));
  assert.equal(calibrationText('1'), '100.058%');
  assert.equal(calibrationText('-1'), '99.942%');
  // Across the range in hundredths of a cent: always three decimals, never decreasing.
  let last = 0;
  for (let h = -500; h <= 500; h++) {
    const text = calibrationText(h / 100);
    assert.match(text, /^\d+\.\d{3}%$/);
    const percent = Number(text.slice(0, -1));
    assert.ok(percent >= last, `${h / 100} cents: ${text}`);
    last = percent;
  }
});

// Concert A in tenths of a hertz.
test('concertText shows Concert A in tenths of a hertz', () => {
  assert.equal(concertText(440), 'A4 440.0 Hz');
  assert.equal(concertText(442.5), 'A4 442.5 Hz');
  assert.equal(concertText(415.3), 'A4 415.3 Hz');
  assert.equal(concertText('432'), 'A4 432.0 Hz');
  assert.equal(concertText(TUNER_A4_RANGE[0]), 'A4 340.0 Hz');
  assert.equal(concertText(TUNER_A4_RANGE[1]), 'A4 540.0 Hz');
  assert.equal(concertText(440.04), 'A4 440.0 Hz');
  assert.equal(concertText(440.06), 'A4 440.1 Hz');
  assert.equal(concertText(440.1 + 0.2), 'A4 440.3 Hz'); // float noise does not show
});

// ---------------------------------------------------------------------------------------------
// dragValue: a value changed by dragging across it or with the keyboard

// A stand-in for the <span> a slider is made of: attributes, classes, a tabIndex that reflects the
// tabindex attribute (−1 without one, as for a span), listeners and pointer capture.
function fakeElement({ text = '', capture = true } = {}) {
  const attributes = new Map();
  const classes = new Set();
  const listeners = new Map();
  const element = {
    textContent: text,
    captured: [],
    classList: {
      add: (name) => void classes.add(name),
      remove: (name) => void classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name, force = !classes.has(name)) => {
        if (force) classes.add(name);
        else classes.delete(name);
        return Boolean(force);
      },
    },
    setAttribute: (name, value) => void attributes.set(name, String(value)),
    getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
    hasAttribute: (name) => attributes.has(name),
    removeAttribute: (name) => void attributes.delete(name),
    get tabIndex() {
      return attributes.has('tabindex') ? Number(attributes.get('tabindex')) : -1;
    },
    set tabIndex(value) {
      attributes.set('tabindex', String(value));
    },
    addEventListener: (type, handler) => listeners.set(type, [...(listeners.get(type) || []), handler]),
    // Test side: hands `event` to the listeners of `type`.
    dispatch(type, event) {
      for (const handler of listeners.get(type) || []) handler(event);
      return event;
    },
  };
  if (capture) element.setPointerCapture = (id) => element.captured.push(id);
  return element;
}

// A keydown event that remembers whether its default was prevented.
function press(element, key) {
  return element.dispatch('keydown', {
    key,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  });
}

// A pointer event with the fields a drag reads: clientX, pointerId and the button (0: primary;
// moves report −1).
function pointer(element, type, clientX, { id = 1, button = type === 'pointerdown' ? 0 : -1 } = {}) {
  return element.dispatch(type, { clientX, pointerId: id, button });
}

// A slider over a plain value that records every set().
function slider(value, options, element = fakeElement()) {
  const state = { value, sets: [] };
  const control = dragValue(element, {
    get: () => state.value,
    set: (next) => {
      state.sets.push(next);
      state.value = next;
    },
    ...options,
  });
  return { element, state, control };
}

// The meter's own sliders (showTuner in src/main.js).
const TRANSPOSITION = { label: 'Transposition', min: -12, max: 12, step: 1, page: 12, pixels: 24, text: transposeText };
const CONCERT_A = { label: 'Concert A', min: 340, max: 540, step: 0.1, page: 10, pixels: 6, text: concertText };

// Enabled (the default), the element becomes a keyboard-focusable slider showing text(value), with its
// range and value for assistive technology; creating it changes nothing.
test('dragValue makes the element a slider that shows text(value)', () => {
  const { element, state } = slider(3, TRANSPOSITION);
  assert.equal(element.getAttribute('role'), 'slider');
  assert.equal(element.tabIndex, 0);
  assert.equal(element.getAttribute('aria-label'), 'Transposition');
  assert.equal(element.textContent, '+3 · Key E♭');
  assert.equal(element.getAttribute('aria-valuetext'), '+3 · Key E♭');
  assert.equal(element.getAttribute('aria-valuenow'), '3');
  assert.equal(element.getAttribute('aria-valuemin'), '-12');
  assert.equal(element.getAttribute('aria-valuemax'), '12');
  assert.ok(element.classList.contains('tuner-drag'));
  assert.equal(element.classList.contains('dragging'), false);
  assert.deepEqual(state.sets, []);
});

// The arrows move one step (Right and Up raise, Left and Down lower). Each is taken from the app's
// shortcuts (preventDefault), and the element shows each new value.
test('arrow keys step the value and are kept from the app shortcuts', () => {
  const { element, state } = slider(0, TRANSPOSITION);
  const keys = [
    ['ArrowRight', 1],
    ['ArrowUp', 2],
    ['ArrowLeft', 1],
    ['ArrowDown', 0],
    ['ArrowDown', -1],
  ];
  for (const [key, expected] of keys) {
    assert.equal(press(element, key).defaultPrevented, true, key);
    assert.equal(state.value, expected, key);
    assert.equal(element.textContent, transposeText(expected));
    assert.equal(element.getAttribute('aria-valuenow'), String(expected));
    assert.equal(element.getAttribute('aria-valuetext'), transposeText(expected));
  }
  assert.deepEqual(state.sets, [1, 2, 1, 0, -1]);
});

// Page Up and Page Down move by `page` steps (so half steps with a page of 4 move 2), Home and End go
// to the ends of the range.
test('Page Up and Page Down move by page steps, Home and End go to the ends', () => {
  const { element, state } = slider(50, { label: 'Level', min: 0, max: 100, step: 1, page: 10, text: String });
  press(element, 'PageUp');
  assert.equal(state.value, 60);
  press(element, 'PageDown');
  press(element, 'PageDown');
  assert.equal(state.value, 40);
  assert.equal(press(element, 'Home').defaultPrevented, true);
  assert.equal(state.value, 0);
  assert.equal(press(element, 'End').defaultPrevented, true);
  assert.equal(state.value, 100);

  const half = slider(5, { label: 'Half', min: 0, max: 10, step: 0.5, page: 4, text: String });
  press(half.element, 'PageUp');
  assert.equal(half.state.value, 7);
  press(half.element, 'PageDown');
  press(half.element, 'PageDown');
  assert.equal(half.state.value, 3);
  press(half.element, 'ArrowUp');
  assert.equal(half.state.value, 3.5);
});

// Keys never take the value out of range. At an end, a key that would leave it calls no set() but is
// still the slider's (its default stays prevented, so the app does not act on it either).
test('keys clamp at the ends and call no set() when nothing changes', () => {
  const { element, state } = slider(9, TRANSPOSITION);
  press(element, 'PageUp');
  assert.equal(state.value, 12);
  for (const key of ['ArrowRight', 'ArrowUp', 'PageUp', 'End']) {
    assert.equal(press(element, key).defaultPrevented, true, key);
    assert.equal(state.value, 12, key);
  }
  press(element, 'ArrowLeft');
  assert.equal(state.value, 11);
  press(element, 'Home');
  assert.equal(state.value, -12);
  for (const key of ['ArrowLeft', 'ArrowDown', 'PageDown', 'Home']) {
    assert.equal(press(element, key).defaultPrevented, true, key);
    assert.equal(state.value, -12, key);
  }
  press(element, 'PageUp');
  assert.equal(state.value, 0);
  assert.deepEqual(state.sets, [12, 11, -12, 0]);
});

// Concert A moves in tenths of a hertz: by keys or by dragging, set() gets exact tenths however many
// steps are taken (no 440.30000000000001), and a full sweep from Home ends exactly on the top.
test('0.1 steps land exactly on tenths with no floating-point drift', () => {
  const { element, state } = slider(440, CONCERT_A);
  for (let i = 0; i < 37; i++) press(element, 'ArrowRight');
  assert.equal(state.value, 443.7);
  assert.equal(element.textContent, 'A4 443.7 Hz');
  assert.equal(element.getAttribute('aria-valuenow'), '443.7');
  for (let i = 0; i < 37; i++) press(element, 'ArrowLeft');
  assert.equal(state.value, 440);
  press(element, 'PageUp');
  assert.equal(state.value, 441);
  press(element, 'PageDown');
  press(element, 'PageDown');
  assert.equal(state.value, 439);

  press(element, 'Home');
  assert.equal(state.value, 340);
  state.sets.length = 0;
  for (let i = 0; i < 2000; i++) press(element, 'ArrowRight');
  assert.equal(state.sets.length, 2000);
  assert.equal(state.value, 540);
  state.sets.forEach((value, i) => assert.equal(value, Number((340 + (i + 1) / 10).toFixed(1)), `step ${i + 1}`));
  press(element, 'ArrowRight');
  assert.equal(state.sets.length, 2000, 'already at the top');

  const drag = slider(440, CONCERT_A); // 6 pixels a tenth
  pointer(drag.element, 'pointerdown', 0);
  pointer(drag.element, 'pointermove', 7 * 6);
  assert.equal(drag.state.value, 440.7);
  pointer(drag.element, 'pointermove', -13 * 6);
  assert.equal(drag.state.value, 438.7);
  pointer(drag.element, 'pointermove', 3 * 6 + 5);
  assert.equal(drag.state.value, 440.3);
  assert.equal(drag.element.textContent, 'A4 440.3 Hz');
  pointer(drag.element, 'pointermove', 5000 * 6);
  assert.equal(drag.state.value, 540);
  for (const value of drag.state.sets) assert.equal(value, Number(value.toFixed(1)), String(value));
});

// A value that is not on a step (a stored 440.04, a 3.4) is put on one at the next change.
test('a value off the step grid is put on a step at the next change', () => {
  const concert = slider(440.04, CONCERT_A);
  press(concert.element, 'ArrowRight');
  assert.equal(concert.state.value, 440.1);
  concert.state.value = 440.04;
  press(concert.element, 'ArrowLeft');
  assert.equal(concert.state.value, 439.9);
  const semitones = slider(3.4, TRANSPOSITION);
  press(semitones.element, 'ArrowRight');
  assert.equal(semitones.state.value, 4);
  semitones.state.value = 3.4;
  press(semitones.element, 'ArrowLeft');
  assert.equal(semitones.state.value, 2);
});

// min, max and page may be functions (the Manual note's range follows the transposition and the
// preset): they are read again at every change, and the aria range follows them.
test('min, max and page given as functions are read at each change', () => {
  let low = 0;
  let high = 10;
  let page = 2;
  const { element, state } = slider(5, { label: 'Manual note', min: () => low, max: () => high, page: () => page, text: String });
  press(element, 'End');
  assert.equal(state.value, 10);
  high = 20;
  press(element, 'End');
  assert.equal(state.value, 20);
  assert.equal(element.getAttribute('aria-valuemax'), '20');
  low = 5;
  press(element, 'Home');
  assert.equal(state.value, 5);
  assert.equal(element.getAttribute('aria-valuemin'), '5');
  press(element, 'PageUp');
  assert.equal(state.value, 7);
  page = 5;
  press(element, 'PageUp');
  assert.equal(state.value, 12);
  // A narrower range pulls the value in at the next change.
  high = 8;
  press(element, 'ArrowLeft');
  assert.equal(state.value, 8);
  assert.equal(element.getAttribute('aria-valuemax'), '8');
});

// Keys the slider does not use pass through untouched (no preventDefault, so Space, Escape, Tab and
// the app's letter shortcuts still work) and change nothing; so do names an object inherits, which a
// lookup with `in` would take for keys of its own.
test('keys the slider does not handle are left to the app', () => {
  const { element, state } = slider(0, TRANSPOSITION);
  const others = ['Enter', ' ', 'Escape', 'Tab', 'a', 'A', 'F5', 'Shift', 'Control', 'Delete', 'Backspace', '+', '-', '0', 'arrowright', 'Unidentified', ''];
  others.push('toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__');
  for (const key of others) assert.equal(press(element, key).defaultPrevented, false, JSON.stringify(key));
  assert.deepEqual(state.sets, []);
  assert.equal(state.value, 0);
});

// enable(false): no slider role, tab stop, label, aria values or drag class; the text it shows stays
// as it is (show() leaves it alone), and it takes no keys (they stay with the app) and no drags.
test('enable(false) unmakes the slider, keeps its text and ignores keys and drags', () => {
  const { element, state, control } = slider(3, TRANSPOSITION);
  control.enable(false);
  for (const name of ['role', 'tabindex', 'aria-label', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) {
    assert.equal(element.hasAttribute(name), false, name);
  }
  assert.equal(element.tabIndex, -1);
  assert.equal(element.classList.contains('tuner-drag'), false);
  assert.equal(element.textContent, '+3 · Key E♭');
  element.textContent = 'A4'; // what the element shows is up to its owner now
  state.value = 5;
  control.show();
  assert.equal(element.textContent, 'A4');
  assert.equal(element.hasAttribute('aria-valuenow'), false);

  for (const key of ['ArrowRight', 'ArrowUp', 'PageUp', 'Home', 'End']) {
    assert.equal(press(element, key).defaultPrevented, false, key);
  }
  pointer(element, 'pointerdown', 100);
  pointer(element, 'pointermove', 100 + 5 * 24);
  pointer(element, 'pointerup', 100 + 5 * 24);
  assert.deepEqual(element.captured, []);
  assert.equal(element.classList.contains('dragging'), false);
  assert.deepEqual(state.sets, []);
  assert.equal(state.value, 5);
});

// enable(true) makes it a slider again, showing the value as it is now, and the keys work again.
test('enable(true) restores the slider with its current value', () => {
  const { element, state, control } = slider(3, TRANSPOSITION);
  control.enable(false);
  state.value = -2; // changed elsewhere meanwhile
  control.enable(true);
  assert.equal(element.getAttribute('role'), 'slider');
  assert.equal(element.tabIndex, 0);
  assert.equal(element.getAttribute('aria-label'), 'Transposition');
  assert.ok(element.classList.contains('tuner-drag'));
  assert.equal(element.textContent, `${MINUS}2 · Key B♭`);
  assert.equal(element.getAttribute('aria-valuenow'), '-2');
  assert.equal(element.getAttribute('aria-valuetext'), `${MINUS}2 · Key B♭`);
  assert.equal(element.getAttribute('aria-valuemin'), '-12');
  assert.equal(element.getAttribute('aria-valuemax'), '12');
  assert.equal(press(element, 'ArrowUp').defaultPrevented, true);
  assert.equal(state.value, -1);
});

// Created with enabled: false (the Manual note while the tuner follows what it hears), the element is
// not touched at all until enable(true).
test('a slider created disabled leaves the element untouched until enabled', () => {
  const element = fakeElement({ text: '—' });
  const options = { label: 'Manual note', min: 15, max: 111, step: 1, page: 12, pixels: 28, text: noteLabel, enabled: false };
  const { state, control } = slider(69, options, element);
  assert.equal(element.textContent, '—');
  assert.equal(element.hasAttribute('role'), false);
  assert.equal(element.tabIndex, -1);
  assert.equal(element.classList.contains('tuner-drag'), false);
  assert.equal(press(element, 'ArrowUp').defaultPrevented, false);
  assert.equal(state.value, 69);
  control.enable(true);
  assert.equal(element.textContent, 'A4');
  assert.equal(element.getAttribute('role'), 'slider');
  press(element, 'ArrowUp');
  assert.equal(element.textContent, 'B♭4');
  press(element, 'PageDown');
  assert.equal(state.value, 58);
  assert.equal(element.textContent, 'B♭3');
});

// show() writes what get() returns now: after a change made elsewhere (the settings dialog), and
// after set() when the owner keeps another value than the one asked for.
test('show() updates the text and aria values from get()', () => {
  const { element, state, control } = slider(440, CONCERT_A);
  state.value = 442.5;
  assert.equal(element.textContent, 'A4 440.0 Hz', 'not until show()');
  control.show();
  assert.equal(element.textContent, 'A4 442.5 Hz');
  assert.equal(element.getAttribute('aria-valuenow'), '442.5');
  assert.equal(element.getAttribute('aria-valuetext'), 'A4 442.5 Hz');

  const asked = [];
  const refusing = slider(440, { ...CONCERT_A, set: (value) => asked.push(value) });
  press(refusing.element, 'ArrowRight');
  assert.deepEqual(asked, [440.1]);
  assert.equal(refusing.element.textContent, 'A4 440.0 Hz');
  assert.equal(refusing.element.getAttribute('aria-valuenow'), '440');
});

// Buttons beside the value step it with stepBy(), as the arrows do: Manual's note in Chromatic a
// semitone down or up with a tap, for whoever cannot drag. It shows each new value, stays in range and
// on a step, calls no set() at an end, and does nothing while the slider is disabled (Auto).
test('stepBy(n) moves the value n steps, as the arrow keys do', () => {
  const MANUAL_NOTE = { label: 'Manual note', min: () => 15, max: () => 111, step: 1, page: () => 12, pixels: 28, text: noteLabel };
  const { element, state, control } = slider(69, MANUAL_NOTE);
  control.stepBy(-1);
  assert.equal(state.value, 68);
  assert.equal(element.textContent, 'A♭4');
  assert.equal(element.getAttribute('aria-valuenow'), '68');
  assert.equal(element.getAttribute('aria-valuetext'), 'A♭4');
  control.stepBy(1);
  control.stepBy(1);
  assert.equal(state.value, 70);
  assert.equal(element.textContent, 'B♭4');
  control.stepBy(-12);
  assert.equal(element.textContent, 'B♭3');
  assert.deepEqual(state.sets, [68, 69, 70, 58]);

  state.value = 111;
  control.stepBy(1);
  state.value = 15;
  control.stepBy(-1);
  assert.deepEqual(state.sets, [68, 69, 70, 58], 'nothing past either end');
  control.stepBy(-5);
  assert.equal(state.value, 15);
  control.stepBy(200);
  assert.equal(state.value, 111, 'a long step stops at the end');

  control.enable(false);
  element.textContent = 'A4';
  const sets = state.sets.length;
  control.stepBy(1);
  control.stepBy(-1);
  assert.equal(state.sets.length, sets, 'disabled: no change');
  assert.equal(element.textContent, 'A4');
  control.enable(true);
  control.stepBy(-1);
  assert.equal(state.value, 110, 'enabled again, it steps again');

  // Tenths (Concert A) land exactly, with no floating-point drift.
  const concert = slider(440, CONCERT_A);
  for (let i = 0; i < 7; i++) concert.control.stepBy(1);
  assert.equal(concert.state.value, 440.7);
  concert.control.stepBy(-3);
  assert.equal(concert.state.value, 440.4);
  assert.equal(concert.element.textContent, 'A4 440.4 Hz');
});

// Dragging: every `pixels` to the right raises the value a step and to the left lowers it, counted
// from where the pointer went down (part of a step does nothing, and set() comes only when the step
// changes). The pointer is captured, and the element carries 'dragging' until the button comes up.
// An element without setPointerCapture can be dragged too.
test('a pointer drag changes the value by one step per `pixels` moved', () => {
  const { element, state } = slider(0, TRANSPOSITION); // 24 pixels a step
  pointer(element, 'pointerdown', 100, { id: 7 });
  assert.deepEqual(element.captured, [7]);
  assert.ok(element.classList.contains('dragging'));
  pointer(element, 'pointermove', 123, { id: 7 });
  assert.deepEqual(state.sets, []);
  pointer(element, 'pointermove', 124, { id: 7 });
  assert.equal(state.value, 1);
  pointer(element, 'pointermove', 100 + 3 * 24 + 5, { id: 7 });
  assert.equal(state.value, 3);
  pointer(element, 'pointermove', 100 + 3 * 24 + 20, { id: 7 });
  pointer(element, 'pointermove', 100 - 24, { id: 7 });
  assert.equal(state.value, -1);
  pointer(element, 'pointermove', 100 - 2 * 24 - 23, { id: 7 });
  assert.equal(state.value, -2);
  assert.equal(element.textContent, `${MINUS}2 · Key B♭`);
  assert.equal(element.getAttribute('aria-valuenow'), '-2');
  assert.deepEqual(state.sets, [1, 3, -1, -2]);
  pointer(element, 'pointerup', 100 - 2 * 24 - 23, { id: 7 });
  assert.equal(element.classList.contains('dragging'), false);
  pointer(element, 'pointermove', 400, { id: 7 });
  assert.equal(state.value, -2);

  const bare = slider(0, TRANSPOSITION, fakeElement({ capture: false }));
  assert.doesNotThrow(() => pointer(bare.element, 'pointerdown', 0));
  pointer(bare.element, 'pointermove', 2 * 24);
  assert.equal(bare.state.value, 2);
});

// A drag past an end stops there, and coming back follows the pointer from where it went down.
test('a drag clamps at the ends and follows the pointer back', () => {
  const { element, state } = slider(10, TRANSPOSITION);
  pointer(element, 'pointerdown', 0);
  pointer(element, 'pointermove', 5 * 24);
  assert.equal(state.value, 12);
  pointer(element, 'pointermove', 100 * 24);
  pointer(element, 'pointermove', 24);
  assert.equal(state.value, 11);
  pointer(element, 'pointermove', -40 * 24);
  assert.equal(state.value, -12);
  assert.deepEqual(state.sets, [12, 11, -12]);
});

// Only the primary button starts a drag, and only that pointer moves or ends it; pointercancel ends it
// as pointerup does; moves with no drag do nothing.
test('a drag follows only the primary button and its own pointer', () => {
  const { element, state } = slider(0, TRANSPOSITION);
  pointer(element, 'pointermove', 500);
  pointer(element, 'pointerdown', 0, { id: 1, button: 2 });
  pointer(element, 'pointermove', 5 * 24, { id: 1 });
  assert.deepEqual(state.sets, []);
  assert.deepEqual(element.captured, []);
  assert.equal(element.classList.contains('dragging'), false);

  pointer(element, 'pointerdown', 0, { id: 1 });
  pointer(element, 'pointermove', 2 * 24, { id: 2 }); // another finger
  assert.equal(state.value, 0);
  pointer(element, 'pointermove', 2 * 24, { id: 1 });
  assert.equal(state.value, 2);
  pointer(element, 'pointerup', 2 * 24, { id: 2 });
  pointer(element, 'pointermove', 3 * 24, { id: 1 });
  assert.equal(state.value, 3);
  pointer(element, 'pointercancel', 3 * 24, { id: 1 });
  assert.equal(element.classList.contains('dragging'), false);
  pointer(element, 'pointermove', 6 * 24, { id: 1 });
  assert.equal(state.value, 3);
  assert.deepEqual(state.sets, [2, 3]);
});

// enable(false) in the middle of a drag ends it: the 'dragging' class goes, and later moves of that
// drag do nothing even once enabled again; a new drag starts from the value then.
test('enable(false) during a drag ends the drag', () => {
  const { element, state, control } = slider(0, TRANSPOSITION);
  pointer(element, 'pointerdown', 0);
  pointer(element, 'pointermove', 24);
  assert.equal(state.value, 1);
  control.enable(false);
  assert.equal(element.classList.contains('dragging'), false);
  pointer(element, 'pointermove', 3 * 24);
  control.enable(true);
  pointer(element, 'pointermove', 4 * 24);
  assert.equal(state.value, 1);
  pointer(element, 'pointerdown', 1000);
  pointer(element, 'pointermove', 1000 + 24);
  assert.equal(state.value, 2);
  assert.deepEqual(state.sets, [1, 2]);
});

// ---------------------------------------------------------------------------------------------
// The strobe display: its colours, a lane's position, and StrobeView on a fake canvas

// The waves start out in the green the tuner uses for "in tune", and the background is the meter's own
// panel. A new accent colour for the app must not reach the waves: green is part of what they say.
test('the strobe starts with the tuner’s green on its own panel, not with the accent', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const variable = (name) => css.match(new RegExp(`--${name}: light-dark\\(#[0-9a-f]{6}, (#[0-9a-f]{6})\\);`))?.[1];
  assert.match(css, /\.tuner-meter \{\s+color-scheme: dark;/, 'the panel is dark in the light look too');
  assert.equal(STROBE_DEFAULT_COLORS.a, variable('ok'));
  assert.equal(STROBE_DEFAULT_COLORS.case, variable('field'));
  assert.notEqual(STROBE_DEFAULT_COLORS.a, variable('accent'));
  const [red, green, blue] = STROBE_DEFAULT_COLORS.a.match(/[0-9a-f]{2}/g).map((hex) => parseInt(hex, 16));
  assert.ok(green > red && green > blue, `${STROBE_DEFAULT_COLORS.a} is green`);
});

// Four lanes and three default colours that cannot be changed by accident. Stored colours (an object,
// or the JSON saved for it) keep each valid #rrggbb, lower-cased, and only the three colours.
test('strobeColors keeps valid #rrggbb colours, lower-cased, from an object or JSON', () => {
  assert.equal(STROBE_LANES, 4);
  assert.ok(Object.isFrozen(STROBE_DEFAULT_COLORS));
  assert.deepEqual(Object.keys(STROBE_DEFAULT_COLORS).sort(), ['a', 'b', 'case']);
  for (const color of Object.values(STROBE_DEFAULT_COLORS)) assert.match(color, /^#[0-9a-f]{6}$/);
  const mine = { case: '#000000', a: '#FFAA00', b: '#12aB3c' };
  const expected = { case: '#000000', a: '#ffaa00', b: '#12ab3c' };
  assert.deepEqual(strobeColors(mine), expected);
  assert.deepEqual(strobeColors(JSON.stringify(mine)), expected);
  assert.deepEqual(strobeColors(JSON.stringify(strobeColors(mine))), expected, 'saved and read back');
  assert.deepEqual(strobeColors({ ...mine, c: '#333333', border: '#444444' }), expected);
  const own = strobeColors(null);
  own.case = '#ffffff';
  assert.equal(strobeColors(null).case, STROBE_DEFAULT_COLORS.case, 'a result is the caller’s own');
});

// A colour that is not exactly #rrggbb falls back to its default on its own while the others stay; a
// value that is neither an object nor JSON of one gives all the defaults.
test('strobeColors falls back to the default for each invalid or missing colour', () => {
  const good = { case: '#010203', a: '#a1b2c3', b: '#fedcba' };
  const bad = ['#fff', '#ffff', 'ffffff', '#fffffff', '#ffffff00', '#gggggg', ' #ffffff', '#ffffff ', '#ffffff\n', 'red', 'rgb(1, 2, 3)', '', 0xffffff, null, undefined, true, ['#ffffff'], { hex: '#ffffff' }];
  for (const key of ['case', 'a', 'b']) {
    for (const value of bad) {
      assert.deepEqual(strobeColors({ ...good, [key]: value }), { ...good, [key]: STROBE_DEFAULT_COLORS[key] }, `${key}: ${label(value)}`);
    }
    const missing = { ...good };
    delete missing[key];
    assert.deepEqual(strobeColors(missing), { ...good, [key]: STROBE_DEFAULT_COLORS[key] }, `${key} missing`);
  }
  for (const value of [undefined, null, '', 'not json', '{"case":', 'null', '[]', '42', '"#123456"', 42, true, [], ['#123456'], {}]) {
    assert.deepEqual(strobeColors(value), { ...STROBE_DEFAULT_COLORS }, label(value));
  }
});

// A lane that is not moving stays at its reported offset, whatever its rate and however long ago.
test('lanePosition holds the offset while the lane is not moving', () => {
  for (const rate of [0, 3, -6]) {
    for (const since of [-1, 0, 0.1, 0.25, 1, 60]) assert.equal(lanePosition(2.5, rate, false, since), 2.5, `${rate} ${since}`);
  }
});

// A moving lane goes on at its rate (waves a second, negative when flat) after the last report, for
// at most a quarter of a second; a report stamped after the frame (negative time) does not move it.
test('lanePosition coasts at the lane rate for up to 0.25 s after the last report', () => {
  assert.equal(lanePosition(1, 4, true, 0), 1);
  assert.equal(lanePosition(1, 4, true, 0.125), 1.5);
  assert.equal(lanePosition(1, 4, true, 0.25), 2);
  assert.equal(lanePosition(1, 4, true, 0.5), 2);
  assert.equal(lanePosition(1, 4, true, 3600), 2);
  assert.equal(lanePosition(1, -4, true, 0.125), 0.5);
  assert.equal(lanePosition(1, -4, true, 10), 0);
  assert.equal(lanePosition(1, 4, true, -0.05), 1);
  assert.equal(lanePosition(1, 0, true, 0.2), 1);
  const random = seeded(5);
  for (let n = 0; n < 200; n++) {
    const offset = random() * 100;
    const rate = (random() - 0.5) * 12; // up to six waves a second either way
    let last = lanePosition(offset, rate, true, -0.1);
    assert.equal(last, offset);
    for (let ms = 0; ms <= 1000; ms += 10) {
      const position = lanePosition(offset, rate, true, ms / 1000);
      const expected = offset + (rate * Math.min(ms, 250)) / 1000;
      assert.ok(Math.abs(position - expected) < 1e-9, `${offset} ${rate} ${ms} ms: ${position}`);
      assert.ok(rate >= 0 ? position >= last : position <= last);
      last = position;
    }
  }
});

// A lane's colour is colour b over the background colour, as if the lane were as see-through as it is
// dim: the background colour at 0, colour b at 1, on a straight line between, each channel rounded.
// A brightness beyond 0 to 1 counts as the nearer end, and one that is not a number as 0; the colours
// are checked as stored ones.
test('laneColor mixes colour b over the background colour by the brightness', () => {
  const colors = { case: '#000000', a: '#ffffff', b: '#ff8040' };
  assert.equal(laneColor(colors, 1), 'rgb(255, 128, 64)');
  assert.equal(laneColor(colors, 0), 'rgb(0, 0, 0)');
  assert.equal(laneColor(colors, 0.5), 'rgb(128, 64, 32)');
  assert.equal(laneColor({ case: '#ffffff', b: '#000000' }, 0.28), 'rgb(184, 184, 184)');
  assert.equal(laneColor(colors, 2), laneColor(colors, 1));
  assert.equal(laneColor(colors, -1), laneColor(colors, 0));
  assert.equal(laneColor(colors, NaN), laneColor(colors, 0));
  const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  assert.equal(laneColor('garbage', 1), rgb(STROBE_DEFAULT_COLORS.b));
  assert.equal(laneColor(null, 0), rgb(STROBE_DEFAULT_COLORS.case));
});

// A canvas whose 2D context records each shape it fills: a rectangle of the path (r, its corners'
// radius: 0 for rect() and fillRect()), or an outline drawn with lineTo() (its points, and the rectangle
// they fill), with the colour, alpha and clip (the shapes of the path clipped to, or null) it was filled
// in. clearRect() is recorded as { clear: true, x, y, w, h }. With round: false the context has no
// roundRect(), as in an old WebView.
function fakeCanvas(width = 225, height = 100, { round = true } = {}) {
  const fills = [];
  const saved = [];
  let path = [];
  const context = {
    fillStyle: '#000000',
    globalAlpha: 1,
    clipped: null,
    save() {
      saved.push([this.fillStyle, this.globalAlpha, this.clipped]);
    },
    restore() {
      [this.fillStyle, this.globalAlpha, this.clipped] = saved.pop();
    },
    beginPath() {
      path = [];
    },
    rect(x, y, w, h) {
      path.push({ x, y, w, h, r: 0 });
    },
    lineTo(x, y) {
      if (!path.at(-1)?.points || path.at(-1).closed) path.push({ points: [] });
      path.at(-1).points.push([x, y]);
    },
    closePath() {
      const outline = path.at(-1);
      const [xs, ys] = [0, 1].map((i) => outline.points.map((point) => point[i]));
      const [x, y] = [Math.min(...xs), Math.min(...ys)];
      Object.assign(outline, { closed: true, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
    },
    clip() {
      this.clipped = [...path];
    },
    fill() {
      for (const shape of path) fills.push({ ...shape, color: this.fillStyle, alpha: this.globalAlpha, clip: this.clipped });
    },
    fillRect(x, y, w, h) {
      fills.push({ x, y, w, h, r: 0, color: this.fillStyle, alpha: this.globalAlpha, clip: this.clipped });
    },
    clearRect(x, y, w, h) {
      fills.push({ clear: true, x, y, w, h });
    },
  };
  if (round) context.roundRect = (x, y, w, h, r) => path.push({ x, y, w, h, r });
  const canvas = { clientWidth: width, clientHeight: height, width: 300, height: 150, isConnected: true, getContext: () => context };
  return { canvas, fills };
}

// Paints one frame at `now` (ms) and returns it as painted() splits it.
function paint(view, fills, now) {
  fills.length = 0;
  view.draw(now);
  return painted(fills);
}

// The frame `fills` holds: what was cleared; what was filled between the lanes before any of them (the
// shapes filled before the first lane, which starts at the left edge); and the lanes left to right,
// each the first shape filled in its place (the lane's body) with the shapes filled inside it (its
// ribbon).
function painted(fills) {
  const clears = fills.filter((fill) => fill.clear);
  const shapes = fills.filter((fill) => !fill.clear);
  const first = shapes.findIndex((fill) => fill.x === 0);
  const between = first < 0 ? shapes : shapes.slice(0, first);
  const lanes = [];
  for (const fill of first < 0 ? [] : shapes.slice(first)) {
    const lane = lanes.find(({ body: b }) => fill.x >= b.x && fill.x + fill.w <= b.x + b.w);
    if (lane) lane.ribbons.push(fill);
    else lanes.push({ body: fill, ribbons: [] });
  }
  return { clears, between, lanes };
}

// How bright a lane is painted (0 to 1): where its colour stands between the background colour (case)
// and colour b, read on the channel where those two differ most.
function brightnessOf(lane, colors = STROBE_DEFAULT_COLORS) {
  const rgb = (color) => (color.startsWith('#') ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) : color.match(/\d+/g).map(Number));
  const [under, over, shown] = [colors.case, colors.b, lane.body.color].map(rgb);
  const k = [0, 1, 2].reduce((best, i) => (Math.abs(over[i] - under[i]) > Math.abs(over[best] - under[best]) ? i : best), 0);
  return (shown[k] - under[k]) / (over[k] - under[k]);
}

// Where a lane's ribbon stands: how far up it has flowed, in waves (0 to 1). Its left edge follows a sine
// (ribbonShape), and two points of a sine say where it is.
function phaseOf({ body, ribbons: [{ points }] }) {
  const { width, swing, period } = ribbonShape(body.w, body.r);
  const [a, b] = points.slice(0, 2).map(([x]) => (x + width / 2 - (body.x + body.w / 2)) / swing);
  const step = (2 * Math.PI * (points[1][1] - points[0][1])) / period;
  const phase = Math.atan2(a, (b - a * Math.cos(step)) / Math.sin(step)) / (2 * Math.PI);
  return phase - Math.floor(phase);
}

// The shortest way round between two phases, in waves (positive: `after` is further up).
function turn(before, after) {
  const d = after - before;
  return d - Math.round(d);
}

const report = (fields) => ({
  signal: true,
  offsets: [0, 0, 0, 0],
  rates: [0, 0, 0, 0],
  levels: [1, 1, 1, 1],
  moving: [false, false, false, false],
  ...fields,
});

// One frame: the canvas (sized to its CSS size) is cleared, then the background colour (case) is
// painted between the lanes, opaque, reaching under each lane's side by its corner radius and no
// further: it shows in the lanes' rounded corners beside a gap, and nowhere round their outer edges,
// where the meter's panel shows (a light background there would show round the lanes as a frame).
// Four equal lanes stand side by side from edge to edge and top to bottom, with equal gaps between them
// only: rounded rectangles, opaque, in colour b over the background colour as bright as the lanes are
// (laneColor), each clipping its ribbon to itself. Down each lane runs one ribbon in colour a, as wide
// all the way (ribbonShape), swinging evenly round the lane's middle, its edges drawn in steps of 2 px
// from the lane's top to its bottom. It stays clear of the lane's sides by at least the corners' radius,
// so the lane's top and bottom edges cut it straight. A canvas with no room for lanes (hidden, or no
// wider than the gaps) is only cleared.
test('StrobeView paints four opaque rounded lanes with a wavy ribbon in each, and the background colour only between them', () => {
  const { canvas, fills } = fakeCanvas(225, 100);
  const view = new StrobeView(canvas, { clock: () => 0 });
  const { clears, between, lanes } = paint(view, fills, 0);
  assert.deepEqual([canvas.width, canvas.height], [225, 100]);
  assert.deepEqual(fills[0], { clear: true, x: 0, y: 0, w: 225, h: 100 }, 'cleared first');
  assert.equal(clears.length, 1);
  assert.equal(lanes.length, STROBE_LANES);
  const width = lanes[0].body.w;
  const gap = lanes[1].body.x - width;
  assert.ok(gap > 0 && width > 0 && width < 225 / STROBE_LANES, `lanes ${width} wide, ${gap} apart`);
  assert.equal(STROBE_LANES * width + (STROBE_LANES - 1) * gap, 225);
  const r = lanes[0].body.r;
  assert.ok(r > 0 && r <= width / 2, `the lanes have rounded corners: ${r}`);
  assert.deepEqual(
    between,
    lanes.slice(1).map(({ body }) => ({ x: body.x - gap - r, y: 0, w: gap + 2 * r, h: 100, r: 0, color: STROBE_DEFAULT_COLORS.case, alpha: 1, clip: null })),
    'the background colour between each two lanes and under their sides by the corner radius, before them',
  );
  assert.ok(between.every((fill) => fill.x > 0 && fill.x + fill.w < 225), 'none at the outer edges');
  const color = laneColor(STROBE_DEFAULT_COLORS, view.brightness);
  const shape = ribbonShape(width, r);
  lanes.forEach((lane, i) => {
    const { body, ribbons } = lane;
    assert.deepEqual(body, { x: i * (width + gap), y: 0, w: width, h: 100, r, color, alpha: 1, clip: null }, `lane ${i}`);
    assert.equal(ribbons.length, 1, `lane ${i} has one ribbon`);
    const [ribbon] = ribbons;
    assert.equal(ribbon.color, STROBE_DEFAULT_COLORS.a, `lane ${i}`);
    assert.deepEqual(ribbon.clip, [{ x: body.x, y: 0, w: width, h: 100, r }], `lane ${i}: the ribbon clipped to the lane`);
    assert.ok(ribbon.x >= body.x + r && ribbon.x + ribbon.w <= body.x + width - r, `lane ${i}: the ribbon clear of the corners`);
    assert.ok(ribbon.w > width / 2, `lane ${i}: the ribbon swings across more than half the lane: ${ribbon.w}`);
    const { points } = ribbon;
    const half = points.length / 2;
    const middle = body.x + width / 2;
    const phase = phaseOf(lane);
    points.slice(0, half).forEach(([x, y], k) => {
      assert.equal(y, 2 * k, `lane ${i}, point ${k}`);
      const swung = middle - shape.width / 2 + shape.swing * Math.sin(2 * Math.PI * (y / shape.period + phase));
      assert.ok(Math.abs(x - swung) < 1e-9, `lane ${i}, point ${k}: ${x}, not ${swung}`);
      const [across, level] = points[points.length - 1 - k];
      assert.equal(level, y, `lane ${i}, point ${k}: level with the one across`);
      assert.ok(Math.abs(across - x - shape.width) < 1e-9, `lane ${i}, point ${k}: ${across - x} wide`);
    });
    assert.ok(points[half - 1][1] >= 100, `lane ${i}: the ribbon reaches the bottom`);
  });

  for (const [w, h] of [[0, 0], [20, 100], [24, 100]]) {
    const small = fakeCanvas(w, h);
    paint(new StrobeView(small.canvas, { clock: () => 0 }), small.fills, 0);
    const size = [Math.max(1, w), Math.max(1, h)];
    assert.deepEqual([small.canvas.width, small.canvas.height], size);
    assert.deepEqual(small.fills, [{ clear: true, x: 0, y: 0, w: size[0], h: size[1] }], `${w} × ${h}`);
  }
});

// A ribbon and its swing fit between the corners of a lane of any width, as wide at twice the pixels as
// they should be; one wave is as long as its lane is wide, near enough, and never too short to follow.
// A lane with room for its corners only has no ribbon.
test('ribbonShape keeps a ribbon clear of its lane\'s corners, and its waves grow with the lane', () => {
  for (const lane of [30, 50.25, 61, 79, 91, 354]) {
    const { width, swing, period } = ribbonShape(lane, 9);
    assert.ok(width > 0 && swing > 0, `${lane}: ${width} wide, swinging ${swing}`);
    assert.ok(width + 2 * swing <= lane - 18 + 1e-9, `${lane}: within the corners`);
    assert.ok(period >= 52 && period >= 0.7 * lane && period <= Math.max(52, 0.75 * lane), `${lane}: a wave of ${period}`);
    const twice = ribbonShape(2 * lane, 18, 2);
    for (const [key, value] of Object.entries({ width, swing, period })) assert.ok(Math.abs(twice[key] - 2 * value) < 1e-9, `${lane} at 2×: ${key}`);
  }
  for (const lane of [0, 5, 18]) assert.equal(ribbonShape(lane, 9).width, 0, `${lane}`);
  const { canvas, fills } = fakeCanvas(44, 100);
  const frame = paint(new StrobeView(canvas, { clock: () => 0 }), fills, 0);
  assert.deepEqual(frame.lanes.map((lane) => lane.ribbons.length), [0, 0, 0, 0], 'lanes 5 px wide, without ribbons');
});

// Where the canvas cannot round (no roundRect: an old WebView), the lanes are the same rectangles with
// square corners, and the ribbons are the same.
test('StrobeView paints square lanes where the canvas cannot round them, with the same ribbons', () => {
  const round = fakeCanvas(225, 100);
  const square = fakeCanvas(225, 100, { round: false });
  const rounded = paint(new StrobeView(round.canvas, { clock: () => 0 }), round.fills, 0);
  const plain = paint(new StrobeView(square.canvas, { clock: () => 0 }), square.fills, 0);
  const shape = ({ x, y, w, h, color }) => ({ x, y, w, h, color });
  assert.equal(rounded.lanes.length, STROBE_LANES);
  assert.equal(plain.lanes.length, STROBE_LANES);
  assert.deepEqual(plain.between, rounded.between, 'the same background colour between the lanes');
  plain.lanes.forEach((lane, i) => {
    assert.deepEqual(shape(lane.body), shape(rounded.lanes[i].body), `lane ${i}`);
    assert.equal(lane.body.r, 0, `lane ${i} square`);
    assert.equal(lane.ribbons.length, 1, `lane ${i}`);
    assert.deepEqual(lane.ribbons[0].points, rounded.lanes[i].ribbons[0].points, `lane ${i}: the same ribbon`);
    const { x, y, w, h } = lane.body;
    assert.deepEqual(lane.ribbons[0].clip, [{ x, y, w, h, r: 0 }], `lane ${i}: the ribbon clipped to the lane`);
  });
});

// Sizes are CSS pixels: with devicePixelRatio 2 the canvas has twice the pixels each way, and the
// gaps, lanes, corners and ribbons are twice as many pixels too.
test('StrobeView scales the canvas, gaps, corners and ribbons with devicePixelRatio', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  try {
    const one = fakeCanvas(225, 100);
    const single = paint(new StrobeView(one.canvas, { clock: () => 0 }), one.fills, 0);
    globalThis.devicePixelRatio = 2;
    const two = fakeCanvas(225, 100);
    const double = paint(new StrobeView(two.canvas, { clock: () => 0 }), two.fills, 0);
    assert.deepEqual([two.canvas.width, two.canvas.height], [450, 200]);
    assert.deepEqual(double.clears, [{ clear: true, x: 0, y: 0, w: 450, h: 200 }]);
    assert.equal(single.lanes.length, STROBE_LANES);
    assert.equal(double.lanes.length, STROBE_LANES);
    assert.equal(double.between.length, single.between.length);
    double.between.forEach((fill, i) => {
      for (const key of ['x', 'y', 'w', 'h']) assert.equal(fill[key], 2 * single.between[i][key], `between ${i} ${key}`);
    });
    double.lanes.forEach((lane, i) => {
      const base = single.lanes[i];
      for (const key of ['x', 'y', 'w', 'h', 'r']) assert.equal(lane.body[key], 2 * base.body[key], `lane ${i} ${key}`);
      assert.equal(lane.ribbons[0].points.length, base.ribbons[0].points.length, `lane ${i}: as many points`);
      lane.ribbons[0].points.forEach((point, k) => {
        const single = base.ribbons[0].points[k];
        assert.ok([0, 1].every((j) => Math.abs(point[j] - 2 * single[j]) < 1e-9), `lane ${i} point ${k}: ${point}, not twice ${single}`);
      });
    });
  } finally {
    if (had) Object.defineProperty(globalThis, 'devicePixelRatio', had);
    else delete globalThis.devicePixelRatio;
  }
});

// Still lanes: neighbours stand half a wave apart (so four lanes read as four), and a report's offsets
// (in waves) move each lane's ribbon up by that much. A report with an offset missing or
// not a number leaves that lane where it was; update() without a report does nothing.
test('StrobeView places still ribbons half a wave apart and at their reported offsets', () => {
  const { canvas, fills } = fakeCanvas();
  const view = new StrobeView(canvas, { clock: () => 0 });
  const near = (lanes, expected, why) => {
    lanes.forEach((lane, i) => assert.ok(Math.abs(turn(phaseOf(lane), expected[i])) < 1e-6, `${why}: lane ${i} at ${phaseOf(lane)}, not ${expected[i]}`));
  };
  near(paint(view, fills, 0).lanes, [0, 0.5, 0, 0.5], 'at rest');

  view.update(report({ offsets: [0.25, 0.25, 0.6, 3.5] }));
  let frame;
  for (let i = 1; i <= 200; i++) frame = paint(view, fills, 16 * i);
  near(frame.lanes, [0.25, 0.75, 0.6, 0], 'offsets');

  view.update(report({ offsets: [NaN, undefined, null, 1.1] }));
  for (let i = 201; i <= 400; i++) frame = paint(view, fills, 16 * i);
  near(frame.lanes, [0.25, 0.75, 0.6, 0.6], 'unusable offsets kept');

  view.update(null);
  view.update(undefined);
  for (let i = 401; i <= 410; i++) frame = paint(view, fills, 16 * i);
  near(frame.lanes, [0.25, 0.75, 0.6, 0.6], 'no report');
});

// Sharp (a positive rate) moves a lane's ribbon up, flat (negative) moves it down, frame after
// frame; a lane in tune (rate 0) or not moving stands still.
test('StrobeView moves ribbons up while sharp, down while flat, and not while in tune', () => {
  const { canvas, fills } = fakeCanvas();
  const view = new StrobeView(canvas, { clock: () => 0 });
  view.update(report({ rates: [1, -1, 0, 1], moving: [true, true, true, false] }));
  let before = paint(view, fills, 0);
  for (let ms = 16; ms <= 160; ms += 16) {
    const after = paint(view, fills, ms);
    const moved = after.lanes.map((lane, i) => turn(phaseOf(before.lanes[i]), phaseOf(lane)));
    assert.ok(moved[0] > 0, `sharp lane at ${ms} ms: ${moved[0]}`);
    assert.ok(moved[1] < 0, `flat lane at ${ms} ms: ${moved[1]}`);
    assert.equal(moved[2], 0, `in-tune lane at ${ms} ms`);
    assert.equal(moved[3], 0, `still lane at ${ms} ms`);
    before = after;
  }
});

// Between reports a lane glides on at its last speed, so its ribbon moves every frame; with no report
// for a quarter of a second it stops, having gone rate × 0.25 waves. The next report starts it again.
test('StrobeView keeps lanes moving for 0.25 s after the last report, then they stop', () => {
  let now = 1000;
  const { canvas, fills } = fakeCanvas();
  const view = new StrobeView(canvas, { clock: () => now });
  view.update(report({ rates: [2, 2, 2, 2], moving: [true, true, true, true] }));
  let before = paint(view, fills, 1000);
  let total = 0;
  for (let ms = 1016; ms <= 4000; ms += 16) {
    const after = paint(view, fills, ms);
    const moved = turn(phaseOf(before.lanes[0]), phaseOf(after.lanes[0]));
    if (ms <= 1250) assert.ok(moved > 0, `moving at ${ms} ms`);
    if (ms >= 2500) assert.ok(Math.abs(moved) < 1e-9, `still at ${ms} ms: ${moved}`);
    total += moved;
    before = after;
  }
  assert.ok(Math.abs(total - 0.5) < 1e-6, `moved ${total} waves, not 2 × 0.25`);

  now = 4000;
  view.update(report({ offsets: [0.5, 0.5, 0.5, 0.5], rates: [2, 2, 2, 2], moving: [true, true, true, true] }));
  const after = paint(view, fills, 4016);
  assert.ok(turn(phaseOf(before.lanes[0]), phaseOf(after.lanes[0])) > 0, 'moving again');
});

// A lane is as bright as its partial is strong: a level above 1 counts as 1 and a silent partial still
// shows faintly. The lanes brighten while a note is heard and dim (but stay visible) when a report
// says nothing is heard.
test('StrobeView lights each lane by its partial level and dims without a signal', () => {
  const { canvas, fills } = fakeCanvas();
  const view = new StrobeView(canvas, { clock: () => 0 });
  const first = brightnessOf(paint(view, fills, 0).lanes[0]);
  view.update(report({ levels: [1, 0.5, 0, 3] }));
  let frame = paint(view, fills, 16);
  let last = brightnessOf(frame.lanes[0]);
  assert.ok(last > first, `brighter as soon as a note is heard: ${first} → ${last}`);
  for (let i = 2; i <= 100; i++) {
    frame = paint(view, fills, 16 * i);
    const brightness = brightnessOf(frame.lanes[0]);
    assert.ok(brightness >= last, `brightening at frame ${i}`);
    last = brightness;
  }
  assert.ok(Math.abs(last - 1) < 1e-6, `full brightness with a note, not ${last}`);
  for (const lane of frame.lanes) {
    assert.equal(lane.body.color, frame.lanes[0].body.color, 'every lane as bright');
  }
  const [loud, half, silent, over] = frame.lanes.map((lane) => lane.ribbons[0].alpha);
  assert.ok(loud > half && half > silent && silent > 0, `${loud} ${half} ${silent}`);
  assert.equal(over, loud);

  view.update(report({ signal: false, levels: [1, 0.5, 0, 3] }));
  for (let i = 101; i <= 300; i++) {
    frame = paint(view, fills, 16 * i);
    const brightness = brightnessOf(frame.lanes[0]);
    assert.ok(brightness <= last, `dimming at frame ${i}`);
    last = brightness;
  }
  assert.ok(last < 0.5 && last > 0, `dimmed to ${last}`);
});

// idle() (the strobe stopped): the lanes dim, and they stop where they are instead of going on or
// back to the start; every lane is as dim as the others.
test('StrobeView.idle() dims the lanes and stops them where they are', () => {
  let now = 0;
  const { canvas, fills } = fakeCanvas();
  const view = new StrobeView(canvas, { clock: () => now });
  // A note heard, the strobe reporting each frame while the lanes move up at 1.5 waves a second.
  let frame;
  for (let ms = 0; ms <= 400; ms += 16) {
    now = ms;
    const offset = 0.3 + (1.5 * ms) / 1000;
    view.update(report({ offsets: [offset, offset, offset, offset], rates: [1.5, 1.5, 1.5, 1.5], moving: [true, true, true, true], levels: [1, 0.8, 0.6, 0.4] }));
    frame = paint(view, fills, ms);
  }
  const bright = brightnessOf(frame.lanes[0]);
  const where = frame.lanes.map(phaseOf);
  view.idle();
  let last = bright;
  for (let ms = 416; ms <= 4000; ms += 16) {
    frame = paint(view, fills, ms);
    const brightness = brightnessOf(frame.lanes[0]);
    assert.ok(brightness <= last, `dimming at ${ms} ms`);
    last = brightness;
  }
  assert.ok(last < bright / 2 && last > 0, `dimmed from ${bright} to ${last}`);
  const later = paint(view, fills, 4016);
  later.lanes.forEach((lane, i) => {
    assert.ok(Math.abs(turn(phaseOf(frame.lanes[i]), phaseOf(lane))) < 1e-9, `lane ${i} at rest`);
    assert.ok(Math.abs(turn(where[i], phaseOf(lane))) < 0.1, `lane ${i} stopped at ${phaseOf(lane)}, was at ${where[i]}`);
  });
  const alphas = later.lanes.map((lane) => lane.ribbons[0].alpha);
  assert.ok(alphas.every((alpha) => alpha === alphas[0]) && alphas[0] > 0, alphas.join(' '));
});

// The view's colours are checked like stored ones (an invalid one is its default), and setColors()
// repaints with new ones from the next frame: the background colour (case) between the lanes, the lanes
// in colour b over it as bright as they are (laneColor), and the ribbons in colour a.
test('StrobeView paints with checked colours and setColors() changes them', () => {
  const { canvas, fills } = fakeCanvas();
  const colorsOf = (frame) => ({
    case: [...new Set(frame.between.map((fill) => fill.color))],
    a: [...new Set(frame.lanes.flatMap((lane) => lane.ribbons.map((ribbon) => ribbon.color)))],
    lanes: [...new Set(frame.lanes.map((lane) => lane.body.color))],
  });
  const view = new StrobeView(canvas, { clock: () => 0, colors: '{"case":"#000000","a":"#ABCDEF","b":"blue"}' });
  let frame = paint(view, fills, 0);
  assert.deepEqual(colorsOf(frame), { case: ['#000000'], a: ['#abcdef'], lanes: [laneColor({ case: '#000000' }, view.brightness)] });
  assert.equal(view.colors.case, '#000000');
  view.setColors({ case: '#112233', a: '#445566', b: '#778899' });
  frame = paint(view, fills, 16);
  assert.deepEqual(colorsOf(frame), { case: ['#112233'], a: ['#445566'], lanes: [laneColor({ case: '#112233', b: '#778899' }, view.brightness)] });
  assert.equal(view.colors.case, '#112233');
  view.setColors('garbage');
  frame = paint(view, fills, 32);
  const { case: under, a } = STROBE_DEFAULT_COLORS;
  assert.deepEqual(colorsOf(frame), { case: [under], a: [a], lanes: [laneColor(STROBE_DEFAULT_COLORS, view.brightness)] });
  assert.equal(view.colors.case, STROBE_DEFAULT_COLORS.case);
  const plain = new StrobeView(fakeCanvas().canvas, { clock: () => 0 });
  assert.deepEqual(plain.colors, { ...STROBE_DEFAULT_COLORS });
});

// requestAnimationFrame and cancelAnimationFrame for the view's frames, put back by restore(): ids 1,
// 2, 3, …; run(now) calls the frames pending and says how many there were.
function fakeFrames() {
  const had = {
    request: Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame'),
    cancel: Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame'),
  };
  const pending = new Map();
  const cancelled = [];
  let asked = 0;
  globalThis.requestAnimationFrame = (callback) => {
    pending.set(++asked, callback);
    return asked;
  };
  globalThis.cancelAnimationFrame = (id) => {
    cancelled.push(id);
    pending.delete(id);
  };
  return {
    pending,
    cancelled,
    get asked() {
      return asked;
    },
    run(now) {
      const due = [...pending.values()];
      pending.clear();
      for (const callback of due) callback(now);
      return due.length;
    },
    restore() {
      for (const [name, descriptor] of [['requestAnimationFrame', had.request], ['cancelAnimationFrame', had.cancel]]) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    },
  };
}

// The view runs on animation frames only while it shows and the strobe reports. start() before any
// report paints the dimmed lanes once and asks for no frame; the first report asks for one (one,
// however many reports come before it runs); each frame paints and asks for the next. stop() (the
// needle, or the tuner closed) cancels the one pending, and reports then ask for none until start().
// A frame that finds the canvas gone from the page (the tuner's content replaced) stops the view
// without painting.
test('StrobeView runs frames only while it shows and the strobe reports', () => {
  const frames = fakeFrames();
  try {
    const { canvas, fills } = fakeCanvas();
    const view = new StrobeView(canvas, { clock: () => 0 });
    view.start();
    view.start();
    assert.equal(frames.asked, 0, 'no frame before the strobe reports');
    assert.equal(painted(fills).lanes.length, STROBE_LANES, 'the lanes are painted once');
    view.update(report({}));
    view.update(report({}));
    assert.equal(frames.asked, 1, 'the first report asks for a frame');
    fills.length = 0;
    assert.equal(frames.run(16), 1);
    assert.equal(painted(fills).lanes.length, STROBE_LANES, 'a frame paints');
    assert.equal(frames.pending.size, 1, 'and asks for the next');
    view.start();
    assert.equal(frames.asked, 2, 'start() while running asks for no other');

    view.stop();
    assert.deepEqual(frames.cancelled, [2], 'stop() cancels the frame pending');
    view.update(report({}));
    assert.equal(frames.asked, 2, 'stopped, a report asks for no frame');
    view.start();
    assert.equal(frames.asked, 3, 'started again, the strobe reporting: frames again');

    canvas.isConnected = false;
    fills.length = 0;
    assert.equal(frames.run(32), 1);
    assert.equal(fills.length, 0, 'the canvas gone, nothing painted');
    assert.equal(frames.pending.size, 0, 'and no next frame');
    view.stop();
    assert.deepEqual(frames.cancelled, [2], 'nothing pending to cancel');
  } finally {
    frames.restore();
  }
});

// idle() (the strobe stopped: the microphone let go, the tuner out of sight or closed) stops the frames:
// the one pending is cancelled and, on screen, the lanes are painted at once dimmed and still, as no
// frame follows to fade them. Nothing more runs, however long; the next report starts the frames again.
test('StrobeView.idle() paints the lanes dimmed, cancels the frame pending, and the next report starts frames again', () => {
  const frames = fakeFrames();
  try {
    const fresh = fakeCanvas();
    const dim = brightnessOf(paint(new StrobeView(fresh.canvas, { clock: () => 0 }), fresh.fills, 0).lanes[0]);
    let now = 0;
    const { canvas, fills } = fakeCanvas();
    const view = new StrobeView(canvas, { clock: () => now });
    view.start();
    // A note heard, the lanes moving up at two waves a second, until they are bright.
    for (let i = 1; i <= 60; i++) {
      now = 16 * i;
      const offset = (2 * now) / 1000;
      view.update(report({ offsets: [offset, offset, offset, offset], rates: [2, 2, 2, 2], moving: [true, true, true, true] }));
      fills.length = 0;
      frames.run(now);
    }
    const bright = brightnessOf(painted(fills).lanes[0]);
    assert.ok(bright > 0.9, `bright with the note: ${bright}`);
    const [waiting] = frames.pending.keys();

    fills.length = 0;
    view.idle();
    assert.deepEqual(frames.cancelled, [waiting], 'the frame pending is cancelled');
    assert.equal(frames.pending.size, 0, 'and no other asked for');
    const still = painted(fills);
    assert.equal(still.lanes.length, STROBE_LANES, 'the lanes are painted at once');
    for (const lane of still.lanes) {
      assert.ok(Math.abs(brightnessOf(lane) - dim) < 1e-9, `dimmed at once: ${brightnessOf(lane)}, not ${dim}`);
      assert.equal(lane.ribbons[0].alpha, still.lanes[0].ribbons[0].alpha, 'every lane as dim');
    }
    const asked = frames.asked;
    view.idle();
    view.start();
    assert.equal(frames.asked, asked, 'idle again or shown again: still no frame');
    assert.equal(frames.run((now += 10000)), 0);

    view.update(report({ signal: false, levels: [0, 0, 0, 0] }));
    assert.equal(frames.asked, asked + 1, 'the next report asks for a frame');
    fills.length = 0;
    frames.run((now += 16));
    assert.equal(painted(fills).lanes.length, STROBE_LANES);
    assert.equal(frames.pending.size, 1, 'and the frames run on');
  } finally {
    frames.restore();
  }
});

// Still on screen (idle, or before the first report) the view runs no frames, so a change of colours or
// of the canvas's size (full screen, a phone turned) paints the lanes at once. With frames running
// the next frame paints them; hidden, nothing is painted or watched until it shows again.
test('StrobeView still on screen repaints at once for new colours or a new size', () => {
  const frames = fakeFrames();
  const had = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  const observers = [];
  globalThis.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.targets = new Set();
      observers.push(this);
    }
    observe(target) {
      this.targets.add(target);
    }
    disconnect() {
      this.targets.clear();
    }
  };
  try {
    const { canvas, fills } = fakeCanvas(225, 100);
    const view = new StrobeView(canvas, { clock: () => 0 });
    view.start();
    assert.equal(observers.length, 1);
    assert.ok(observers[0].targets.has(canvas), 'the canvas is watched while the view shows');
    fills.length = 0;
    view.setColors({ case: '#112233', a: '#445566', b: '#778899' });
    let frame = painted(fills);
    assert.deepEqual(
      [frame.between[0]?.color, frame.lanes[0]?.body.color],
      ['#112233', laneColor({ case: '#112233', b: '#778899' }, view.brightness)],
      'new colours painted at once',
    );
    canvas.clientWidth = 450;
    canvas.clientHeight = 300;
    fills.length = 0;
    observers[0].callback([]);
    assert.deepEqual([canvas.width, canvas.height], [450, 300], 'painted at its new size');
    assert.equal(painted(fills).lanes.length, STROBE_LANES);

    view.update(report({}));
    fills.length = 0;
    observers[0].callback([]);
    view.setColors(STROBE_DEFAULT_COLORS);
    assert.equal(fills.length, 0, 'frames running: the next one paints');
    frames.run(16);
    frame = painted(fills);
    assert.deepEqual([frame.between[0]?.color, frame.lanes[0]?.body.color], [STROBE_DEFAULT_COLORS.case, laneColor(STROBE_DEFAULT_COLORS, view.brightness)]);

    view.idle();
    view.stop();
    assert.equal(observers[0].targets.size, 0, 'hidden, the canvas is no longer watched');
    fills.length = 0;
    view.setColors({ case: '#000000', a: '#ffffff', b: '#808080' });
    assert.equal(fills.length, 0, 'hidden, nothing painted');
    view.start();
    assert.equal(observers.length, 1, 'the same observer watches again');
    assert.ok(observers[0].targets.has(canvas));
    frame = painted(fills);
    assert.deepEqual(
      [frame.between[0]?.color, frame.lanes[0]?.body.color],
      ['#000000', laneColor({ case: '#000000', b: '#808080' }, view.brightness)],
      'shown again, painted in the colours set meanwhile',
    );
  } finally {
    frames.restore();
    if (had) Object.defineProperty(globalThis, 'ResizeObserver', had);
    else delete globalThis.ResizeObserver;
  }
});

// Idled while it does not show (the needle), the view paints nothing and asks for nothing; shown again,
// it paints the dimmed lanes once and waits for a report.
test('StrobeView idled while hidden paints nothing, and shown again waits for a report', () => {
  const frames = fakeFrames();
  try {
    const { canvas, fills } = fakeCanvas();
    const view = new StrobeView(canvas, { clock: () => 0 });
    view.start();
    view.update(report({}));
    frames.run(16);
    view.stop();
    view.update(report({}));
    fills.length = 0;
    view.idle();
    assert.equal(fills.length, 0, 'nothing painted while hidden');
    assert.equal(frames.pending.size, 0);
    const asked = frames.asked;
    view.start();
    assert.equal(frames.asked, asked, 'shown again idle: no frame');
    const frame = painted(fills);
    assert.equal(frame.lanes.length, STROBE_LANES, 'one painting of the lanes');
    assert.ok(brightnessOf(frame.lanes[0]) < 0.5, `dimmed: ${brightnessOf(frame.lanes[0])}`);
    view.update(report({}));
    assert.equal(frames.asked, asked + 1, 'the next report starts the frames');
  } finally {
    frames.restore();
  }
});
