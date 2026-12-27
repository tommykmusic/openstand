// The strobe tuner's analysis in src/audio/tuner.js: the stored options (tunerOptions, stringOffsets), the pitch a
// note is tuned to (targetFrequency and analyzeFrequency's offsets, transpose, stringOffsets and prefer), the strobe's
// refinement (refineReading), how the status line unlocks Chromatic's Manual (tunerStatus), the detector's looks above
// 2100 Hz and under 36 Hz and what they cost (detectTunerPitch), and which strobe reports the tuner trusts
// (ChromaticTuner.strobeCurrent, setCalibration, setStrobeTarget).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ChromaticTuner,
  NOTE_HOLD_CENTS,
  TUNER_A4_RANGE,
  TUNER_CALIBRATION_RANGE,
  TUNER_MODES,
  TUNER_NOTE_RANGE,
  TUNER_OFFSET_RANGE,
  TUNER_RANGE_HZ,
  TUNER_READOUTS,
  TUNER_TRANSPOSE_RANGE,
  TUNING_PRESETS,
  analyzeFrequency,
  chromaticNotes,
  detectPitchHz,
  detectTunerPitch,
  midiToFrequency,
  noteLabel,
  refineReading,
  stringOffsets,
  targetFrequency,
  tunerFrameSize,
  tunerOptions,
  tunerPegs,
  tunerStatus,
} from '../src/audio/tuner.js';
import { TEMPERAMENTS, temperamentById, temperamentOffsets } from '../src/audio/temperaments.js';

const cents = (hz, ref) => 1200 * Math.log2(hz / ref);
const detuned = (midi, c, a4 = 440) => midiToFrequency(midi, a4) * 2 ** (c / 1200);
// The note a reading names and its whole-cent distance, for compact comparisons.
const named = (reading) => reading && [reading.label, reading.rawCents];
const sameHz = (actual, expected, what = '') =>
  assert.ok(Math.abs(actual / expected - 1) < 1e-12, `${what}: ${actual} Hz, expected ${expected} Hz`);
const near = (actual, expected, tolerance, what = '') =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual}, expected ${expected} ± ${tolerance}`);
// What main.js passes: an id is a temperament when temperaments.js knows it.
const known = { isTemperament: (id) => Boolean(temperamentById(id)) };

// A seeded generator, uniform in [0, 1), so every run sees the same values.
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function noise(length, level, seed) {
  const random = seeded(seed);
  return Float32Array.from({ length }, () => level * (2 * random() - 1));
}

// A steady harmonic tone: `partials` is the amplitude of each harmonic; harmonics at or above Nyquist are left out.
function tone(freqHz, sampleRate, partials, length = 4096) {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let s = 0;
    for (let k = 0; k < partials.length; k++) {
      if ((k + 1) * freqHz >= sampleRate / 2) break;
      s += partials[k] * Math.sin((2 * Math.PI * (k + 1) * freqHz * i) / sampleRate + 0.4 * k);
    }
    buf[i] = 0.5 * s;
  }
  return buf;
}

// The two frames ChromaticTuner gives the detector at a sample rate: the analyser's frame and the low look's,
// twice as long (up to 32768 samples), both ending at the same sample.
function tunerFrames(freqHz, sampleRate, partials) {
  const size = tunerFrameSize(sampleRate);
  const low = tone(freqHz, sampleRate, partials, Math.min(32768, 2 * size));
  return { buffer: low.subarray(low.length - size), low };
}

const SPECTRA = {
  'three partials': [0.65, 0.35, 0.15],
  'fundamental-heavy bass': [1, 0.55, 0.35, 0.22, 0.14, 0.09, 0.06, 0.04],
  'weak fundamental (guitar)': [0.35, 1, 0.7, 0.45, 0.35, 0.25, 0.15, 0.1],
  'strong octave': [0.5, 1, 0.3, 0.5, 0.1, 0.2],
  'strong third': [0.5, 0.4, 1],
  'strong fourth': [0.3, 0.3, 0.3, 1],
};

// ── Ranges ───────────────────────────────────────────────────────────────────

// The ranges fit together: E♭0–E♭8 (TUNER_NOTE_RANGE) lies inside what the detector looks for (TUNER_RANGE_HZ)
// wherever Concert A is set, and the hold is wider than half a semitone on purpose.
test('the tuner ranges fit together', () => {
  assert.deepEqual(TUNER_TRANSPOSE_RANGE, [-12, 12]);
  assert.deepEqual(TUNER_CALIBRATION_RANGE, [-5, 5]);
  assert.deepEqual(TUNER_OFFSET_RANGE, [-50, 50]);
  assert.deepEqual(TUNER_NOTE_RANGE, [15, 111]);
  assert.deepEqual(TUNER_RANGE_HZ, [15, 6200]);
  assert.deepEqual([noteLabel(TUNER_NOTE_RANGE[0]), noteLabel(TUNER_NOTE_RANGE[1])], ['E♭0', 'E♭8']);
  assert.ok(midiToFrequency(TUNER_NOTE_RANGE[0], TUNER_A4_RANGE[0]) >= TUNER_RANGE_HZ[0]);
  assert.ok(midiToFrequency(TUNER_NOTE_RANGE[1], TUNER_A4_RANGE[1]) <= TUNER_RANGE_HZ[1]);
  assert.ok(NOTE_HOLD_CENTS > 50 && NOTE_HOLD_CENTS < 100);
});

// ── tunerOptions ─────────────────────────────────────────────────────────────

// With nothing stored (localStorage gives null for a missing key, or an empty string) every option is its default.
test('tunerOptions: nothing stored gives the defaults', () => {
  const defaults = {
    mode: 'needle',
    transpose: 0,
    temperament: 'equal',
    root: 0,
    calibration: 0,
    boost: false,
    readout: 'cents',
    wholeCents: false,
  };
  assert.deepEqual(tunerOptions(), defaults);
  assert.deepEqual(tunerOptions({}), defaults);
  assert.deepEqual(tunerOptions({}, known), defaults);
  for (const stored of [null, '']) {
    const all = Object.fromEntries(Object.keys(defaults).map((key) => [key, stored]));
    assert.deepEqual(tunerOptions(all, known), defaults, `every option ${JSON.stringify(stored)}`);
  }
});

// Valid values come back as the app uses them, from the text localStorage keeps.
test('tunerOptions: stored values are read back from their text', () => {
  const stored = {
    mode: 'strobe',
    transpose: '-2',
    temperament: 'werckmeister-3',
    root: '7',
    calibration: '1.5',
    boost: 'true',
    readout: 'hz',
    wholeCents: 'true',
  };
  assert.deepEqual(tunerOptions(stored, known), {
    mode: 'strobe',
    transpose: -2,
    temperament: 'werckmeister-3',
    root: 7,
    calibration: 1.5,
    boost: true,
    readout: 'hz',
    wholeCents: true,
  });
});

// mode is Needle or Strobe and readout one of TUNER_READOUTS; anything else, another case included, is the default.
test('tunerOptions: mode and readout accept only their listed values', () => {
  assert.deepEqual(TUNER_MODES, ['needle', 'strobe']);
  assert.deepEqual(TUNER_READOUTS, ['cents', 'hz', 'midi']);
  for (const mode of TUNER_MODES) assert.equal(tunerOptions({ mode }).mode, mode);
  for (const mode of ['Strobe', 'NEEDLE', 'dial', 'strobe ', '', 1, true, ['strobe']]) {
    assert.equal(tunerOptions({ mode }).mode, 'needle', `mode ${JSON.stringify(mode)}`);
  }
  for (const readout of TUNER_READOUTS) assert.equal(tunerOptions({ readout }).readout, readout);
  for (const readout of ['Hz', 'semitones', 'cents ', '', 0, null, ['hz']]) {
    assert.equal(tunerOptions({ readout }).readout, 'cents', `readout ${JSON.stringify(readout)}`);
  }
});

// boost and wholeCents are on only for true or the text 'true' (what localStorage keeps for true).
test('tunerOptions: boost and whole cents are on only for true', () => {
  for (const on of [true, 'true']) {
    assert.equal(tunerOptions({ boost: on }).boost, true);
    assert.equal(tunerOptions({ wholeCents: on }).wholeCents, true);
  }
  for (const off of [false, 'false', null, undefined, '', '1', 1, 'TRUE', 'yes', 'on']) {
    assert.equal(tunerOptions({ boost: off }).boost, false, `boost ${JSON.stringify(off)}`);
    assert.equal(tunerOptions({ wholeCents: off }).wholeCents, false, `wholeCents ${JSON.stringify(off)}`);
  }
});

// transpose: whole semitones within TUNER_TRANSPOSE_RANGE; root: a pitch class 0 (C) to 11 (B). Fractions, words
// and anything out of range are 0.
test('tunerOptions: transpose and root are whole numbers within their ranges', () => {
  for (const [stored, transpose] of [
    ['2', 2],
    ['-2', -2],
    ['12', 12],
    ['-12', -12],
    ['0', 0],
    [5, 5],
    [-7, -7],
  ]) {
    assert.equal(tunerOptions({ transpose: stored }).transpose, transpose, `transpose ${JSON.stringify(stored)}`);
  }
  for (const bad of ['13', '-13', 24, '2.5', '-0.5', 1.5, 'two', 'NaN', 'Infinity', '', null]) {
    assert.equal(tunerOptions({ transpose: bad }).transpose, 0, `transpose ${JSON.stringify(bad)}`);
  }
  for (let root = 0; root <= 11; root++) {
    assert.equal(tunerOptions({ root: String(root) }).root, root);
    assert.equal(tunerOptions({ root }).root, root);
  }
  for (const bad of ['12', '-1', 12, '3.5', 11.5, 'C', 'Infinity', '', null]) {
    assert.equal(tunerOptions({ root: bad }).root, 0, `root ${JSON.stringify(bad)}`);
  }
});

// temperament: an id `isTemperament` knows; unknown ids and anything that is not text are equal temperament, and
// without `isTemperament` no id is known.
test('tunerOptions: the temperament must be one isTemperament knows', () => {
  for (const { id } of TEMPERAMENTS) assert.equal(tunerOptions({ temperament: id }, known).temperament, id);
  for (const bad of ['meantone', 'Werckmeister-3', 'werckmeister-3 ', '', 'toString', '__proto__']) {
    assert.equal(tunerOptions({ temperament: bad }, known).temperament, 'equal', `temperament ${JSON.stringify(bad)}`);
  }
  assert.equal(tunerOptions({ temperament: 'werckmeister-3' }).temperament, 'equal');
  // Only text is looked up.
  const asked = [];
  const anything = {
    isTemperament: (id) => {
      asked.push(id);
      return true;
    },
  };
  for (const temperament of [42, null, undefined, true, { id: 'young' }]) {
    assert.equal(tunerOptions({ temperament }, anything).temperament, 'equal');
  }
  assert.deepEqual(asked, []);
});

// calibration: cents within TUNER_CALIBRATION_RANGE, kept in hundredths; out of range or not a number is 0, never -0.
test('tunerOptions: calibration is cents within ±5, in hundredths', () => {
  for (const [stored, calibration] of [
    ['1.5', 1.5],
    ['-2', -2],
    ['5', 5],
    ['-5', -5],
    ['1.234', 1.23],
    ['-4.567', -4.57],
    ['4.996', 5],
    [0.5, 0.5],
  ]) {
    assert.equal(tunerOptions({ calibration: stored }).calibration, calibration, `calibration ${JSON.stringify(stored)}`);
  }
  for (const bad of ['5.01', '-5.01', '6', -50, 'abc', 'Infinity', NaN, '', null]) {
    assert.equal(tunerOptions({ calibration: bad }).calibration, 0, `calibration ${JSON.stringify(bad)}`);
  }
  assert.ok(Object.is(tunerOptions({ calibration: '-0.004' }).calibration, 0), 'a calibration that rounds to zero is 0, not -0');
});

// ── stringOffsets ────────────────────────────────────────────────────────────

// Each known preset keeps its own known strings (octave strings of a course too), rounded to tenths of a cent.
test('stringOffsets: known strings of known presets, in tenths of a cent', () => {
  const text = JSON.stringify({
    guitar: { E2: -3.14, B3: 12.36, E4: 7 },
    tetrachordo: { C3: 2.25, C4: -0.96, F4: 49.94 },
    violin: { D4: 1.5 },
  });
  assert.deepEqual(stringOffsets(text), {
    guitar: { E2: -3.1, B3: 12.4, E4: 7 },
    tetrachordo: { C3: 2.3, C4: -1, F4: 49.9 },
    violin: { D4: 1.5 },
  });
});

// Offsets beyond TUNER_OFFSET_RANGE are dropped and its ends kept; zeros (also after rounding) are dropped, and a
// preset left with none is left out.
test('stringOffsets: within ±50 cents, zeros dropped', () => {
  assert.deepEqual(stringOffsets(JSON.stringify({ bass: { E1: 50, A1: -50, D2: 50.1, G2: -50.2 } })), {
    bass: { E1: 50, A1: -50 },
  });
  assert.deepEqual(stringOffsets(JSON.stringify({ bass: { E1: 0, A1: 0.04, D2: -0.04 }, guitar: { E2: 0 } })), {});
  assert.deepEqual(stringOffsets('{"bass":{"E1":1e999,"A1":-1e999,"D2":120}}'), {});
});

// Unknown presets (Chromatic has no strings), unknown strings, offsets that are not numbers, entries that are not
// objects and text that is not a JSON object are all dropped.
test('stringOffsets: unknown presets and strings and malformed text are dropped', () => {
  assert.deepEqual(stringOffsets(JSON.stringify({ lute: { G4: 5 }, chromatic: { C4: 5 }, guitar: { F2: 5, e2: 5, E2: 4 } })), {
    guitar: { E2: 4 },
  });
  assert.deepEqual(stringOffsets('{"__proto__":{"E2":5},"constructor":{"E2":5},"toString":{"E2":5}}'), {});
  assert.deepEqual(stringOffsets(JSON.stringify({ guitar: { E2: 'sharp', A2: null, D3: {}, G3: 3 } })), { guitar: { G3: 3 } });
  // Only numbers, as the app stores them: nothing that Number() would turn into one.
  assert.deepEqual(stringOffsets(JSON.stringify({ guitar: { E2: true, A2: [5], D3: '3.5', G3: 3, B3: '0x10' } })), { guitar: { G3: 3 } });
  for (const strings of [5, 'E2', null, true, [5, 6]]) {
    assert.deepEqual(stringOffsets(JSON.stringify({ guitar: strings })), {}, `guitar: ${JSON.stringify(strings)}`);
  }
  for (const text of [null, undefined, '', '{', 'not json', '[{"guitar":{"E2":5}}]', '42', '"guitar"', 'null', 'true']) {
    assert.deepEqual(stringOffsets(text), {}, `text ${JSON.stringify(text)}`);
  }
});

// ── targetFrequency ──────────────────────────────────────────────────────────

// The pitch a note is tuned to: A4 is Concert A; transpose moves what sounds (a B♭ instrument's written C4 is concert
// B♭3, a capo at the second fret makes the open E string sound F♯2); cents add a string's own offset.
test('targetFrequency: Concert A, transposition and a string offset', () => {
  assert.equal(targetFrequency(69), 440);
  assert.equal(targetFrequency(69, 442), 442);
  sameHz(targetFrequency(60), midiToFrequency(60), 'C4');
  sameHz(targetFrequency(60, 440, { transpose: -2 }), midiToFrequency(58), 'B♭ instrument C4');
  near(targetFrequency(60, 440, { transpose: -2 }), 233.08, 0.01, 'concert B♭3');
  sameHz(targetFrequency(40, 440, { transpose: 2 }), midiToFrequency(42), 'capo 2 open E');
  sameHz(targetFrequency(69, 440, { transpose: 12 }), 880, 'an octave up');
  sameHz(targetFrequency(57, 440, { cents: 10 }), 220 * 2 ** (10 / 1200), 'A3 + 10 cents');
  sameHz(targetFrequency(57, 415, { cents: -25.5 }), midiToFrequency(57, 415) * 2 ** (-25.5 / 1200), 'A3 − 25.5 cents at 415');
});

// A temperament moves each note by the offset of the pitch class that sounds and leaves A on Concert A.
test('targetFrequency: temperament by the sounding pitch class', () => {
  const offsets = temperamentOffsets('meantone-4', 0);
  sameHz(targetFrequency(64, 440, { offsets }), midiToFrequency(64) * 2 ** (offsets[4] / 1200), 'meantone E4');
  // With a capo at the first fret the named G4 sounds A♭4, so A♭'s offset applies, not G's.
  assert.ok(Math.abs(offsets[8] - offsets[7]) > 20);
  sameHz(targetFrequency(67, 440, { offsets, transpose: 1 }), midiToFrequency(68) * 2 ** (offsets[8] / 1200), 'capo 1 G4');
  // The temperament and a string's own cents add up.
  sameHz(targetFrequency(64, 440, { offsets, cents: 5 }), midiToFrequency(64) * 2 ** ((offsets[4] + 5) / 1200), 'E4 + 5');
  // Pitch classes wrap below MIDI 0 too.
  sameHz(targetFrequency(3, 440, { offsets, transpose: -12 }), midiToFrequency(-9) * 2 ** (offsets[3] / 1200), 'sounding −9');
  for (const { id } of TEMPERAMENTS) {
    for (let root = 0; root < 12; root++) {
      sameHz(targetFrequency(69, 440, { offsets: temperamentOffsets(id, root) }), 440, `${id} on ${root}`);
    }
  }
});

// What analyzeFrequency aims at (targetHz) is what targetFrequency gives for the same note and options, and the
// reading's cents are measured from it, over random presets, Concert A, temperaments, roots, transpositions, string
// offsets, locks and holds.
test('targetFrequency agrees with analyzeFrequency targetHz for the same options', () => {
  const random = seeded(2024);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const presets = Object.keys(TUNING_PRESETS);
  for (let i = 0; i < 500; i++) {
    const preset = pick(presets);
    const { strings } = TUNING_PRESETS[preset];
    const a4 = pick([415, 432, 440, 442, 466]);
    const offsets = temperamentOffsets(pick(TEMPERAMENTS).id, Math.floor(random() * 12));
    const transpose = Math.floor(random() * 25) - 12;
    const own = {};
    for (const s of strings) if (random() < 0.6) own[s.label] = Math.round((random() * 100 - 50) * 10) / 10;
    const locked = strings.length && random() < 0.3 ? pick(strings).midi : null;
    const prefer = random() < 0.3 ? 30 + Math.floor(random() * 60) : null;
    const hz = midiToFrequency(20 + random() * 85, a4);
    const what = `#${i} ${preset} A4 ${a4} transpose ${transpose} locked ${locked} prefer ${prefer} at ${hz.toFixed(2)} Hz`;
    const reading = analyzeFrequency(hz, a4, preset, locked, { offsets, transpose, stringOffsets: own, prefer });
    assert.ok(reading, what);
    assert.equal(reading.hz, hz, what);
    const ownCents = reading.targetString ? own[reading.targetString.label] || 0 : 0;
    sameHz(reading.targetHz, targetFrequency(reading.midi, a4, { offsets, transpose, cents: ownCents }), what);
    near(reading.centsExact, cents(hz, reading.targetHz), 1e-6, what);
  }
});

// A peg's reference tone (targetFrequency) reads in tune on its own string, or as its own note in Chromatic, whatever
// the temperament, root, transposition and string offsets.
test('a reference tone at targetFrequency reads in tune on its own string', () => {
  const random = seeded(11);
  for (const [preset, { strings }] of Object.entries(TUNING_PRESETS)) {
    const notes = strings.length ? strings : chromaticNotes(4);
    for (const { id } of TEMPERAMENTS) {
      const a4 = [415, 440, 442][Math.floor(random() * 3)];
      const offsets = temperamentOffsets(id, Math.floor(random() * 12));
      const transpose = Math.floor(random() * 25) - 12;
      const own = Object.fromEntries(strings.map((s) => [s.label, Math.round((random() * 100 - 50) * 10) / 10]));
      for (const { label, midi } of notes) {
        const what = `${preset} ${label} in ${id}, transpose ${transpose}, A4 ${a4}`;
        const hz = targetFrequency(midi, a4, { offsets, transpose, cents: own[label] || 0 });
        const reading = analyzeFrequency(hz, a4, preset, null, { offsets, transpose, stringOffsets: own });
        assert.equal(reading.label, label, what);
        assert.equal(reading.targetString?.label ?? null, strings.length ? label : null, what);
        near(reading.centsExact, 0, 1e-6, what);
        assert.equal(reading.inTune, true, what);
      }
    }
  }
});

// ── analyzeFrequency's options ───────────────────────────────────────────────

// transpose: the names follow the instrument, what sounds does not. Capo 2: the open E string sounds F♯2 and reads E2
// in tune; a B♭ instrument's written C4 sounds concert B♭3; a lock is in the instrument's names too.
test('analyzeFrequency: transposition names the note the instrument calls it', () => {
  const fSharp2 = midiToFrequency(42);
  const capo = analyzeFrequency(fSharp2, 440, 'guitar', null, { transpose: 2 });
  assert.deepEqual([capo.label, capo.midi, capo.targetString?.label, capo.heard, capo.rawCents, capo.inTune], ['E2', 40, 'E2', 'E2', 0, true]);
  assert.equal(capo.hz, fSharp2);
  sameHz(capo.targetHz, fSharp2, 'what sounds');
  // Without the transposition the same pitch is the E string 200 cents sharp.
  assert.deepEqual(named(analyzeFrequency(fSharp2, 440, 'guitar')), ['E2', 200]);

  const bFlat3 = midiToFrequency(58);
  const written = analyzeFrequency(bFlat3, 440, 'chromatic', null, { transpose: -2 });
  assert.deepEqual([written.label, written.heard, written.rawCents], ['C4', 'C4', 0]);
  sameHz(written.targetHz, bFlat3, 'concert B♭3');

  assert.deepEqual(named(analyzeFrequency(detuned(42, -20), 440, 'guitar', 40, { transpose: 2 })), ['E2', -20]);
  // Concert A does not move: 440 Hz is what the instrument calls G4 when it sounds two semitones up.
  const a440 = analyzeFrequency(440, 440, 'chromatic', null, { transpose: 2 });
  assert.deepEqual(named(a440), ['G4', 0]);
  sameHz(a440.targetHz, 440, 'Concert A');
});

// Only whole semitones transpose: a fraction, text or nothing is no transposition, and the options may be left out.
test('analyzeFrequency: a transposition that is not a whole number is ignored', () => {
  const fSharp2 = midiToFrequency(42);
  for (const transpose of [1.5, '2', NaN, Infinity, null, undefined]) {
    assert.deepEqual(named(analyzeFrequency(fSharp2, 440, 'guitar', null, { transpose })), ['E2', 200], `transpose ${transpose}`);
  }
  assert.deepEqual(analyzeFrequency(fSharp2, 440, 'guitar', null, null), analyzeFrequency(fSharp2, 440, 'guitar'));
});

// offsets: each note's target moves by the offset of the pitch class that sounds (the named G4 with a capo at the
// first fret sounds A♭4 and takes A♭'s offset), and A4 stays at Concert A in every temperament.
test('analyzeFrequency: temperament offsets by the pitch class that sounds', () => {
  const offsets = temperamentOffsets('meantone-4', 0);
  const e4 = midiToFrequency(64) * 2 ** (offsets[4] / 1200);
  const tempered = analyzeFrequency(e4, 440, 'chromatic', null, { offsets });
  assert.equal(tempered.label, 'E4');
  near(tempered.centsExact, 0, 1e-6, 'meantone E4');
  assert.equal(tempered.inTune, true);
  near(analyzeFrequency(e4, 440, 'chromatic').centsExact, offsets[4], 1e-6, 'the same E4 in equal temperament');

  const aFlat4 = midiToFrequency(68) * 2 ** (offsets[8] / 1200);
  const capo = analyzeFrequency(aFlat4, 440, 'chromatic', null, { offsets, transpose: 1 });
  assert.equal(capo.label, 'G4');
  near(capo.centsExact, 0, 1e-6, 'capo 1 G4');
  sameHz(capo.targetHz, aFlat4, 'capo 1 G4 target');
  const g3 = analyzeFrequency(midiToFrequency(56) * 2 ** (offsets[8] / 1200), 440, 'guitar', null, { offsets, transpose: 1 });
  assert.deepEqual([g3.label, g3.targetString?.label, g3.rawCents], ['G3', 'G3', 0]);

  for (const { id } of TEMPERAMENTS) {
    for (let root = 0; root < 12; root++) {
      const reading = analyzeFrequency(440, 440, 'chromatic', null, { offsets: temperamentOffsets(id, root) });
      assert.deepEqual(named(reading), ['A4', 0], `${id} on ${root}`);
    }
  }
});

// The note named is the one whose target is nearest, which a temperament can move: 60 cents above A4 is a flat B♭4 in
// equal temperament but nearer A4 in just major on C, whose B♭ is 33 cents high.
test('analyzeFrequency: a temperament can make a neighbouring note the nearest', () => {
  const offsets = temperamentOffsets('just-major', 0);
  assert.ok(offsets[10] > 30 && offsets[9] === 0);
  const hz = detuned(69, 60);
  assert.deepEqual(named(analyzeFrequency(hz, 440, 'chromatic')), ['B♭4', -40]);
  const reading = analyzeFrequency(hz, 440, 'chromatic', null, { offsets });
  assert.deepEqual([reading.label, reading.rawCents, reading.cents], ['A4', 60, 50]);
});

// stringOffsets: the matched (or locked) string's own cents move its target; other strings, Chromatic and offsets that
// are not finite are not moved.
test('analyzeFrequency: a string offset moves that string only', () => {
  const own = { E2: -10, B3: 7.5 };
  const e2 = analyzeFrequency(detuned(40, -10), 440, 'guitar', null, { stringOffsets: own });
  assert.deepEqual([e2.label, e2.rawCents, e2.inTune], ['E2', 0, true]);
  sameHz(e2.targetHz, detuned(40, -10), 'E2 − 10 cents');
  assert.deepEqual(named(analyzeFrequency(detuned(40, -10), 440, 'guitar')), ['E2', -10]);
  assert.deepEqual(named(analyzeFrequency(midiToFrequency(45), 440, 'guitar', null, { stringOffsets: own })), ['A2', 0]);
  assert.deepEqual(named(analyzeFrequency(detuned(59, -22.5), 440, 'guitar', 59, { stringOffsets: own })), ['B3', -30]);
  assert.deepEqual(named(analyzeFrequency(midiToFrequency(40), 440, 'chromatic', null, { stringOffsets: own })), ['E2', 0]);
  assert.deepEqual(named(analyzeFrequency(midiToFrequency(40), 440, 'guitar', null, { stringOffsets: { E2: NaN } })), ['E2', 0]);
  // An octave string of a course has its own offset.
  assert.deepEqual(named(analyzeFrequency(detuned(60, 4), 440, 'tetrachordo', null, { stringOffsets: { C4: 4, C3: -20 } })), ['C4', 0]);
  // A temperament and a string offset add up.
  const offsets = temperamentOffsets('werckmeister-3', 0);
  const both = analyzeFrequency(detuned(40, offsets[4] - 10), 440, 'guitar', null, { offsets, stringOffsets: own });
  assert.equal(both.label, 'E2');
  near(both.centsExact, 0, 1e-6, 'tempered E2 − 10 cents');
});

// prefer: the note named now is kept while the note heard is within NOTE_HOLD_CENTS of it, so a note a quarter tone
// off does not flick between two names; beyond that the nearest note takes over. Only a whole MIDI note holds, and a
// lock outranks it.
test('analyzeFrequency: the hold keeps the named note within NOTE_HOLD_CENTS', () => {
  const inside = NOTE_HOLD_CENTS - 1;
  const outside = NOTE_HOLD_CENTS + 1;
  const chromatic = (hz, options, locked = null) => analyzeFrequency(hz, 440, 'chromatic', locked, options);
  assert.deepEqual(named(chromatic(detuned(60, inside))), ['C♯4', inside - 100]);
  const held = chromatic(detuned(60, inside), { prefer: 60 });
  assert.deepEqual([held.label, held.rawCents, held.cents], ['C4', inside, 50]);
  assert.deepEqual(named(chromatic(detuned(60, outside), { prefer: 60 })), ['C♯4', outside - 100]);
  assert.deepEqual(named(chromatic(detuned(60, -inside), { prefer: 60 })), ['C4', -inside]);
  assert.deepEqual(named(chromatic(detuned(60, -outside), { prefer: 60 })), ['B3', 100 - outside]);
  for (const prefer of [60.4, '60', NaN, null]) {
    assert.equal(chromatic(detuned(60, inside), { prefer }).label, 'C♯4', `prefer ${prefer}`);
  }
  assert.equal(chromatic(detuned(60, inside), { prefer: 60 }, 62).label, 'D4');
});

// On a string preset a note named off the strings (none within ±3.5 semitones) is held like any other: as the note
// heard crosses that edge, its name stays instead of flicking to a string 3.5 semitones away and back.
test('analyzeFrequency: on a string preset a note named off the strings is held too', () => {
  // Bass: 60 cents over B♭2 is 3.6 semitones above G2, so it is named off the strings: B2, 40 cents flat.
  const first = analyzeFrequency(midiToFrequency(46.6), 440, 'bass');
  assert.deepEqual([first.label, first.rawCents, first.targetString ?? null], ['B2', -40, null]);
  // 15 cents lower, G2 is within reach, but B2 is held: 55 cents, within NOTE_HOLD_CENTS.
  const held = analyzeFrequency(midiToFrequency(46.45), 440, 'bass', null, { prefer: 47 });
  assert.deepEqual([held.label, held.rawCents, held.targetString ?? null], ['B2', -55, null]);
  // Beyond the hold the string takes over.
  const string = analyzeFrequency(midiToFrequency(46.3), 440, 'bass', null, { prefer: 47 });
  assert.deepEqual([string.label, string.targetString?.label], ['G2', 'G2']);
  // Guitar: A♭4 45 cents flat, then held 55 cents flat although E4 is 3.45 semitones away.
  assert.equal(analyzeFrequency(midiToFrequency(67.55), 440, 'guitar').label, 'A♭4');
  const guitar = analyzeFrequency(midiToFrequency(67.45), 440, 'guitar', null, { prefer: 68 });
  assert.deepEqual([guitar.label, guitar.rawCents, guitar.targetString ?? null], ['A♭4', -55, null]);
});

// The hold is measured from the held note's own target, as the meter's cents are: a temperament or a string offset
// moves where it lets go.
test('analyzeFrequency: the hold is measured from the tempered or offset target', () => {
  // Quarter-comma meantone C is 10 cents high, so 72 cents above an equal-tempered C4 is 62 cents from its target.
  const offsets = temperamentOffsets('meantone-4', 0);
  assert.equal(analyzeFrequency(detuned(60, 72), 440, 'chromatic', null, { prefer: 60 }).label, 'C♯4');
  assert.deepEqual(named(analyzeFrequency(detuned(60, 72), 440, 'chromatic', null, { offsets, prefer: 60 })), ['C4', 62]);
  // C4 tuned 50 cents up and D4 50 down: 55 cents above C4's target is 45 below D4's.
  const own = { C4: 50, D4: -50 };
  const heard = detuned(61, 5);
  assert.deepEqual(named(analyzeFrequency(heard, 440, 'tetrachordo', null, { stringOffsets: own })), ['D4', -45]);
  const kept = analyzeFrequency(heard, 440, 'tetrachordo', null, { stringOffsets: own, prefer: 60 });
  assert.deepEqual([kept.label, kept.targetString?.label, kept.rawCents], ['C4', 'C4', 55]);
  assert.deepEqual(named(analyzeFrequency(detuned(61, 20), 440, 'tetrachordo', null, { stringOffsets: own, prefer: 60 })), ['D4', -30]);
});

// Beyond E♭0–E♭8 (sounding, half a semitone either side) there is nothing to name. The range is what sounds, so a
// transposition does not move it; Concert A does. Anything that is not a positive frequency is nothing too.
test('analyzeFrequency: nothing to name outside E♭0–E♭8', () => {
  assert.equal(analyzeFrequency(midiToFrequency(14.4)), null);
  assert.deepEqual(named(analyzeFrequency(midiToFrequency(14.6))), ['E♭0', -40]);
  assert.deepEqual(named(analyzeFrequency(midiToFrequency(111.4))), ['E♭8', 40]);
  assert.equal(analyzeFrequency(midiToFrequency(111.6)), null);
  assert.equal(analyzeFrequency(midiToFrequency(14.4), 440, 'bass'), null);
  assert.equal(analyzeFrequency(midiToFrequency(111.6), 440, 'violin'), null);

  assert.deepEqual(named(analyzeFrequency(midiToFrequency(111.4), 440, 'chromatic', null, { transpose: 12 })), ['E♭7', 40]);
  assert.equal(analyzeFrequency(midiToFrequency(111.6), 440, 'chromatic', null, { transpose: 12 }), null);
  assert.deepEqual(named(analyzeFrequency(midiToFrequency(14.6), 440, 'chromatic', null, { transpose: -12 })), ['E♭1', -40]);
  assert.equal(analyzeFrequency(midiToFrequency(14.4), 440, 'chromatic', null, { transpose: -12 }), null);

  const topAt440 = midiToFrequency(111);
  assert.equal(analyzeFrequency(topAt440, 440).label, 'E♭8');
  assert.equal(analyzeFrequency(topAt440, 415), null);
  assert.equal(analyzeFrequency(midiToFrequency(111, 540), 540).label, 'E♭8');
  assert.equal(analyzeFrequency(midiToFrequency(15, 340), 340).label, 'E♭0');

  for (const hz of [0, -440, NaN, Infinity, -Infinity, null, undefined, '440']) {
    assert.equal(analyzeFrequency(hz), null, `hz ${hz}`);
  }
});

// ── refineReading ────────────────────────────────────────────────────────────

// The strobe's cents replace the detector's: hz, centsExact, rawCents, cents and inTune come from the strobe, the note
// and its target stay, and the reading given is not changed.
test('refineReading: the strobe refines the same note', () => {
  const reading = analyzeFrequency(detuned(57, 12), 440, 'tetrachordo');
  const before = structuredClone(reading);
  const fine = refineReading(reading, -2.34);
  assert.notEqual(fine, reading);
  assert.deepEqual(reading, before);
  assert.deepEqual(Object.keys(fine).sort(), Object.keys(reading).sort());
  assert.deepEqual([fine.centsExact, fine.rawCents, fine.cents, fine.inTune], [-2.34, -2, -2, true]);
  sameHz(fine.hz, reading.targetHz * 2 ** (-2.34 / 1200), 'hz from the strobe');
  for (const key of ['midi', 'note', 'octave', 'label', 'targetHz', 'heard', 'targetString']) {
    assert.equal(fine[key], reading[key], key);
  }
  // Its hz is what sounds: measured again with the same options it gives the strobe's cents.
  const offsets = temperamentOffsets('kirnberger-3', 2);
  const options = { offsets, transpose: 2 };
  const capo = analyzeFrequency(detuned(42, 9), 440, 'guitar', null, options);
  const strobed = refineReading(capo, 3.3);
  const again = analyzeFrequency(strobed.hz, 440, 'guitar', null, options);
  assert.equal(again.label, 'E2');
  near(again.centsExact, 3.3, 1e-6, 'measured again');
});

// The needle stops at ±50 while rawCents keeps the whole distance; in tune is within 4 cents once rounded; a value
// that rounds to zero is 0, never -0.
test('refineReading: the needle is clamped to ±50 and in tune is within 4 cents', () => {
  const reading = analyzeFrequency(440, 440, 'chromatic');
  for (const [strobe, rawCents, needle, inTune] of [
    [63.7, 64, 50, false],
    [-80.2, -80, -50, false],
    [50.4, 50, 50, false],
    [-49.6, -50, -50, false],
    [4.4, 4, 4, true],
    [-4.4, -4, -4, true],
    [4.6, 5, 5, false],
    [-4.6, -5, -5, false],
    [0.3, 0, 0, true],
  ]) {
    const fine = refineReading(reading, strobe);
    assert.deepEqual([fine.centsExact, fine.rawCents, fine.cents, fine.inTune], [strobe, rawCents, needle, inTune], `strobe ${strobe}`);
  }
  const zero = refineReading(reading, -0.3);
  assert.ok(Object.is(zero.rawCents, 0) && Object.is(zero.cents, 0), 'no -0');
});

// No strobe measurement (null while nothing is measured, or not a finite number): the same reading object back. No
// reading: nothing to refine.
test('refineReading: without a finite strobe value the reading is returned as it is', () => {
  const reading = analyzeFrequency(detuned(62, -7), 440, 'tetrachordo');
  for (const strobe of [null, undefined, NaN, Infinity, -Infinity, '3']) {
    assert.equal(refineReading(reading, strobe), reading, `strobe ${strobe}`);
  }
  assert.equal(refineReading(null, 3), null);
  assert.equal(refineReading(undefined, 3), undefined);
});

// The strobe listens around the first four partials of the note named: within 120 cents of one of them (the note
// itself, a harmonic, the octave string of a course) or of an octave, a twelfth or two octaves under it, it measures
// what is heard. Anything else, such as another string's note while Manual keeps a peg, keeps the detector's numbers.
test('refineReading: what the strobe cannot measure keeps the detector\'s reading', () => {
  const kept = (cents) => analyzeFrequency(detuned(40, cents), 440, 'guitar', 40);
  for (const cents of [0, -119, 119, 1200, 1200 - 119, 1200 + 119, 1902, 2400, 2400 + 119, -1200, -1902, -2400]) {
    const fine = refineReading(kept(cents), 1.5);
    assert.deepEqual([fine.label, fine.centsExact, fine.inTune], ['E2', 1.5, true], `${cents} cents from E2`);
  }
  for (const cents of [-121, 121, 230, -200, 500, -500, 702, 1200 - 121, 1200 + 121, 1600, 2400 + 121, 2786, 3600]) {
    const reading = kept(cents);
    near(reading.centsExact, cents, 1e-6, 'the reading');
    assert.equal(refineReading(reading, 1.5), reading, `${cents} cents from E2`);
  }
});

// ── tunerStatus ──────────────────────────────────────────────────────────────

// More than a semitone from the note Manual keeps, the status line says how to unlock it. A string's peg does that, but
// Chromatic's pegs only play their note (not lockable), so a note kept in Chromatic is let go by switching to Auto.
test('tunerStatus: a note kept in Chromatic is unlocked with Auto, not with its peg', () => {
  assert.equal(tunerPegs('chromatic').lockable, false);
  const kept = analyzeFrequency(midiToFrequency(62), 440, 'chromatic', 69);
  assert.deepEqual([kept.label, kept.rawCents, kept.targetString], ['A4', -700, null]);
  assert.deepEqual(tunerStatus(kept, { locked: true }), {
    status: 'Flat (tune up ↑)',
    hint: 'Locked to A4 · switch to Auto to unlock',
  });
  // A string kept by its peg is still unlocked there; within a semitone there is no reminder.
  const string = analyzeFrequency(midiToFrequency(62), 440, 'baglamas', 69);
  assert.deepEqual([string.label, string.rawCents, string.targetString?.label], ['A4', -700, 'A4']);
  assert.equal(tunerStatus(string, { locked: true }).hint, 'Locked to A4 · tap A4 to unlock');
  assert.equal(tunerStatus(analyzeFrequency(detuned(69, -80), 440, 'chromatic', 69), { locked: true }).hint, '');
});

// ── detectTunerPitch ─────────────────────────────────────────────────────────

// From D1 (36.7 Hz) to C7 (2093 Hz), harmonic-rich notes keep their octave while both extra looks run as the tuner
// runs them (the low frame given): the high look (readings of 1000 Hz and more) does not lift a note to an octave or
// another multiple, and the low look (readings under 90 Hz) does not drop one.
test('detectTunerPitch: notes from D1 to C7 keep their octave with both extra looks', () => {
  for (const sr of [44100, 48000]) {
    for (let midi = 26; midi <= 96; midi++) {
      const f = midiToFrequency(midi);
      for (const [name, partials] of Object.entries(SPECTRA)) {
        const { buffer, low } = tunerFrames(f, sr, partials);
        const hz = detectTunerPitch(buffer, sr, { low });
        assert.ok(hz && Math.abs(cents(hz, f)) < 5, `${noteLabel(midi)} ${f.toFixed(1)} Hz (${name}) @ ${sr} Hz read as ${hz} Hz`);
      }
    }
  }
});

// Above 2100 Hz the usual look reads a half, a third or a quarter of the note; the high look reads the note itself, up
// to E♭8 at the highest Concert A: E7 2637 Hz, C8 4186 Hz, E♭8 4978 Hz and 6109 Hz (A4 = 540), with the spectra of the
// D1–C7 test too. Their periods are 7 to 18 samples, so the NSDF's peaks fall between whole lags.
test('detectTunerPitch: notes above 2100 Hz read in their own octave', () => {
  const notes = [
    ['E7', midiToFrequency(100), 440, 3],
    ['C8', midiToFrequency(108), 440, 3],
    ['E♭8', midiToFrequency(111), 440, 5],
    ['E♭8', midiToFrequency(111, 540), 540, 5],
  ];
  for (const sr of [44100, 48000]) {
    for (const [label, f, a4, tolerance] of notes) {
      for (const partials of [[1], [1, 0.5, 0.25], ...Object.values(SPECTRA)]) {
        const what = `${label} ${f.toFixed(1)} Hz (${partials}) @ ${sr} Hz`;
        const buffer = tone(f, sr, partials);
        const usual = detectPitchHz(buffer, sr);
        assert.ok(usual && [2, 3, 4].some((n) => Math.abs(cents(f, n * usual)) < 30), `${what}: the usual look read ${usual} Hz`);
        const hz = detectTunerPitch(buffer, sr);
        assert.ok(hz && Math.abs(cents(hz, f)) < tolerance, `${what} read as ${hz} Hz`);
        assert.equal(analyzeFrequency(hz, a4).label, label, what);
      }
    }
  }
});

// From C♯7 to E♭8, on each note and a third of a semitone either side, harmonic-rich notes keep their octave: the
// spectra of the D1–C7 test, whose strongest partials lie up to 20 kHz here.
test('detectTunerPitch: notes from C♯7 to E♭8 keep their octave, harmonic-rich too', () => {
  for (const sr of [44100, 48000]) {
    for (let midi = 97; midi <= 111; midi++) {
      for (const detune of [-30, 0, 30]) {
        const f = detuned(midi, detune);
        for (const [name, partials] of Object.entries(SPECTRA)) {
          const hz = detectTunerPitch(tone(f, sr, partials), sr);
          const what = `${noteLabel(midi)} ${detune} c, ${f.toFixed(1)} Hz (${name}) @ ${sr} Hz read as ${hz} Hz`;
          assert.ok(hz && Math.abs(cents(hz, f)) < 5, what);
        }
      }
    }
  }
});

// The high look is only for a usual reading of 1000 Hz or more: under that the note's period is at or past the high
// look's longest lag, so it can hear a strong third or fourth harmonic above 2100 Hz as the note. G5, A5, B5 (strong
// third) and E5, G5, A5 (strong fourth) read their own pitch.
test('detectTunerPitch: a note under 1000 Hz with a strong high harmonic keeps its pitch', () => {
  const cases = [
    [79, SPECTRA['strong third'], 3],
    [81, SPECTRA['strong third'], 3],
    [83, SPECTRA['strong third'], 3],
    [76, SPECTRA['strong fourth'], 4],
    [79, SPECTRA['strong fourth'], 4],
    [81, SPECTRA['strong fourth'], 4],
  ];
  for (const sr of [44100, 48000]) {
    for (const [midi, partials, n] of cases) {
      const f = midiToFrequency(midi);
      const what = `${noteLabel(midi)} (${partials}) @ ${sr} Hz`;
      const buffer = tone(f, sr, partials);
      // On its own, a look from 1000 to 6200 Hz hears the harmonic, above 2100 Hz, where the note's period is longer than
      // its longest lag. B5 at 44.1 kHz (44.6 samples) is within its 45, and it reads the note.
      const harmonic = detectPitchHz(buffer, sr, { minHz: 1000, maxHz: TUNER_RANGE_HZ[1] });
      const heard = sr / f > Math.ceil(sr / 1000) ? n * f : f;
      assert.ok(Math.abs(cents(harmonic, heard)) < 30, `${what}: the high range alone read ${harmonic} Hz`);
      const hz = detectTunerPitch(buffer, sr);
      assert.ok(hz && Math.abs(cents(hz, f)) < 2, `${what} read as ${hz} Hz`);
    }
  }
});

// Under 36 Hz the usual look reads nothing or a multiple of the note; the low look at the frame twice as long reads
// B0 (30.9 Hz) and A0 (27.5 Hz), with a weak fundamental too, given a Float32Array or a function returning one.
// Without the low frame the reading stays what the usual look said.
test('detectTunerPitch: the low look reads B0 and A0, weak fundamental too', () => {
  const cases = [
    ['B0', midiToFrequency(23), SPECTRA['fundamental-heavy bass']],
    ['B0', midiToFrequency(23), SPECTRA['weak fundamental (guitar)']],
    ['B0', midiToFrequency(23), [0.3, 1, 0.5, 0.4, 0.3, 0.2]],
    ['A0', 27.5, SPECTRA['weak fundamental (guitar)']],
    ['A0', 27.5, [0.25, 1, 0.4, 0.5, 0.2, 0.2]],
    ['A0', 27.5, [0.2, 0.3, 1, 0.3, 0.2, 0.5]],
  ];
  const usualReadings = new Set();
  for (const sr of [44100, 48000]) {
    for (const [label, f, partials] of cases) {
      const what = `${label} (${partials}) @ ${sr} Hz`;
      const { buffer, low } = tunerFrames(f, sr, partials);
      const usual = detectPitchHz(buffer, sr);
      const multiple = usual === null ? null : [2, 3, 4].find((n) => Math.abs(cents(usual, n * f)) < 30);
      assert.ok(usual === null || multiple, `${what}: the usual look read ${usual} Hz`);
      usualReadings.add(usual === null ? 'none' : `${multiple}×`);
      assert.equal(detectTunerPitch(buffer, sr), usual, `${what} without the low frame`);
      for (const look of [low, () => low]) {
        const hz = detectTunerPitch(buffer, sr, { low: look });
        assert.ok(hz && Math.abs(cents(hz, f)) < 2, `${what} read as ${hz} Hz`);
        assert.equal(analyzeFrequency(hz).label, label, what);
      }
    }
  }
  // Both kinds of usual reading were put right: none, and a multiple.
  assert.ok(usualReadings.has('none') && usualReadings.size > 1, [...usualReadings].join(', '));
});

// The low look goes down to 15 Hz: E♭0, the lowest note named, reads at the lowest Concert A (15.0 Hz at A4 = 340)
// and at 440 (19.4 Hz).
test('detectTunerPitch: E♭0 reads at the lowest Concert A', () => {
  for (const sr of [44100, 48000]) {
    for (const a4 of [TUNER_A4_RANGE[0], 440]) {
      const f = midiToFrequency(TUNER_NOTE_RANGE[0], a4);
      for (const partials of [[1], SPECTRA['weak fundamental (guitar)']]) {
        const { buffer, low } = tunerFrames(f, sr, partials);
        const hz = detectTunerPitch(buffer, sr, { low });
        assert.ok(hz && Math.abs(cents(hz, f)) < 2, `E♭0 ${f.toFixed(2)} Hz @ ${sr} Hz read as ${hz} Hz`);
        assert.equal(analyzeFrequency(hz, a4).label, 'E♭0');
      }
    }
  }
});

// The low frame is fetched (`low` as a function) only when the usual reading is under 90 Hz or there is none, and a
// note from 36 to 90 Hz keeps the usual reading; a function with no frame to give leaves the usual reading too.
test('detectTunerPitch: the low frame is fetched only for readings under 90 Hz or none', () => {
  const sr = 48000;
  const look = (f) => {
    const { buffer, low } = tunerFrames(f, sr, [1, 0.5, 0.25]);
    let calls = 0;
    const fetch = () => {
      calls++;
      return low;
    };
    const hz = detectTunerPitch(buffer, sr, { low: fetch });
    return { calls, hz, usual: detectPitchHz(buffer, sr) };
  };
  for (const f of [220, 110, 95, midiToFrequency(100)]) assert.equal(look(f).calls, 0, `${f} Hz`);
  for (const f of [85, 55, midiToFrequency(28), midiToFrequency(26)]) {
    const { calls, hz, usual } = look(f);
    assert.equal(calls, 1, `${f} Hz`);
    assert.equal(hz, usual, `${f} Hz keeps the usual reading`);
  }
  assert.equal(look(midiToFrequency(23)).calls, 1, 'B0');

  let calls = 0;
  const silent = () => {
    calls++;
    return new Float32Array(8192);
  };
  assert.equal(detectTunerPitch(new Float32Array(4096), sr, { low: silent }), null);
  assert.equal(calls, 1);
  const { buffer } = tunerFrames(55, sr, [1, 0.5]);
  assert.equal(detectTunerPitch(buffer, sr, { low: () => null }), detectPitchHz(buffer, sr));
});

// Silence and noise, faint or loud, read nothing through any of the three looks; nor does an empty or missing frame.
test('detectTunerPitch: silence and noise read nothing', () => {
  const sr = 48000;
  assert.equal(detectTunerPitch(new Float32Array(4096), sr, { low: new Float32Array(8192) }), null);
  for (const [level, seed] of [
    [0.005, 7],
    [0.3, 12345],
    [0.9, 99],
  ]) {
    const hiss = noise(8192, level, seed);
    assert.equal(detectTunerPitch(hiss.subarray(4096), sr, { low: hiss }), null, `noise at ${level}`);
  }
  assert.equal(detectTunerPitch(new Float32Array(0), sr), null);
  assert.equal(detectTunerPitch(null, sr, { low: null }), null);
});

// A 96 or 192 kHz device gives longer frames (8192 or 16384 samples, the low look twice that), averaged down before
// analysis: the high and low looks still read E7, C8, B0 and A0.
test('detectTunerPitch: the high and low looks on a 96 and a 192 kHz device', () => {
  for (const sr of [96000, 192000]) {
    for (const [label, f, partials] of [
      ['E7', midiToFrequency(100), [1, 0.5, 0.25]],
      ['C8', midiToFrequency(108), [1, 0.5, 0.25]],
      ['B0', midiToFrequency(23), SPECTRA['weak fundamental (guitar)']],
      ['A0', 27.5, [0.25, 1, 0.4, 0.5, 0.2, 0.2]],
    ]) {
      const { buffer, low } = tunerFrames(f, sr, partials);
      const hz = detectTunerPitch(buffer, sr, { low });
      assert.ok(hz && Math.abs(cents(hz, f)) < 3, `${label} ${f.toFixed(1)} Hz @ ${sr} Hz read as ${hz} Hz`);
      assert.equal(analyzeFrequency(hz).label, label);
    }
  }
});

// What the looks cost, about 30 times a second. Each transform size keeps its own FFT tables and buffers (8192 points
// for the usual and high looks at 48 kHz, 16384 for the low look's longer frame), and silence is found before any is
// needed: once both sizes are made, notes, silence and high notes in turn make no new typed array, nor does a silent
// frame of a size not seen before. The high look reads the usual look's NSDF, and reads what a look of its own would.
test('detectTunerPitch: the looks keep their own FFT tables, and silence needs none', () => {
  const sr = 48000;
  const types = { Float64Array, Int32Array, Uint32Array };
  const made = (run) => {
    const log = [];
    for (const [name, Type] of Object.entries(types)) {
      globalThis[name] = new Proxy(Type, { construct: (Real, args) => (log.push(name), new Real(...args)) });
    }
    try {
      run();
    } finally {
      Object.assign(globalThis, types);
    }
    return log;
  };
  const e2 = tunerFrames(midiToFrequency(40), sr, [1, 0.5, 0.25]);
  const c8 = tone(midiToFrequency(108), sr, [1, 0.5, 0.25]);
  const quiet = noise(8192, 0.005, 3);
  const quietFrame = quiet.subarray(4096);
  const silent = new Float32Array(1000); // would take a 2048-point transform
  detectTunerPitch(e2.buffer, sr, { low: e2.low });
  detectTunerPitch(c8, sr);

  const readings = [];
  const arrays = made(() => {
    for (let i = 0; i < 3; i++) {
      readings.push(detectTunerPitch(e2.buffer, sr, { low: () => e2.low }));
      readings.push(detectTunerPitch(quietFrame, sr, { low: () => quiet }));
      readings.push(detectTunerPitch(c8, sr));
    }
  });
  assert.deepEqual(arrays, [], `made ${arrays.length} typed arrays`);
  for (let i = 0; i < 9; i += 3) {
    near(readings[i], midiToFrequency(40), 0.1, 'E2');
    assert.equal(readings[i + 1], null, 'quiet');
    near(readings[i + 2], midiToFrequency(108), 2, 'C8');
  }
  assert.deepEqual(made(() => detectPitchHz(silent, sr)), []);
  assert.equal(detectTunerPitch(c8, sr), detectPitchHz(c8, sr, { minHz: 1000, maxHz: TUNER_RANGE_HZ[1] }));
});

// ── ChromaticTuner: the strobe's target and calibration ─────────────────────

// A tuner is made without opening the microphone: the calibration option sets the factor (true Hz = measured Hz ×
// 2^(cents/1200)), clamped to TUNER_CALIBRATION_RANGE, and there is no strobe target yet.
test('ChromaticTuner: calibration from the constructor, no strobe target yet', () => {
  const plain = new ChromaticTuner(() => {});
  assert.equal(plain.calibration, 1);
  assert.deepEqual(plain.strobeTarget, { hz: 0, listening: false });
  assert.deepEqual([plain.active, plain.stream, plain.context, plain.strobe], [false, null, null, null]);
  assert.equal(new ChromaticTuner(() => {}, { calibration: 2 }).calibration, 2 ** (2 / 1200));
  assert.equal(new ChromaticTuner(() => {}, { calibration: -3.5 }).calibration, 2 ** (-3.5 / 1200));
  assert.equal(new ChromaticTuner(() => {}, { calibration: 12 }).calibration, 2 ** (5 / 1200));
  assert.equal(new ChromaticTuner(() => {}, { calibration: -12 }).calibration, 2 ** (-5 / 1200));
  assert.equal(new ChromaticTuner(() => {}, { calibration: NaN }).calibration, 1);
});

// strobeCurrent: a report is current only when it measures against the target set now; none is current with no
// target, for a stale target, after a reset to none, or after stop(). A note ringing on keeps its target.
test('ChromaticTuner.strobeCurrent: only reports for the target set now', () => {
  const tuner = new ChromaticTuner(() => {});
  const report = (target) => ({ target, cents: 1.5, signal: true });
  assert.equal(tuner.strobeCurrent(report(440)), false, 'no target yet');
  tuner.setStrobeTarget(440, true);
  assert.equal(tuner.strobeCurrent(report(440)), true);
  assert.equal(tuner.strobeCurrent(report(midiToFrequency(70))), false, 'the previous note');
  assert.equal(tuner.strobeCurrent(report(440 * (1 + 1e-6))), false, 'a target a millionth off');
  for (const bad of [null, undefined, {}, report(0), report(-440), report(NaN), report(undefined)]) {
    assert.equal(tuner.strobeCurrent(bad), false, JSON.stringify(bad));
  }
  tuner.setStrobeTarget(440, false);
  assert.equal(tuner.strobeCurrent(report(440)), true, 'not listening: the same target');
  tuner.setStrobeTarget(0, false);
  assert.equal(tuner.strobeCurrent(report(440)), false, 'no target');
  assert.equal(tuner.strobeCurrent(report(0)), false, 'no target, no report target');
  tuner.setStrobeTarget(330, true);
  assert.equal(tuner.strobeCurrent(report(330)), true);
  tuner.stop();
  assert.equal(tuner.strobeCurrent(report(330)), false, 'after stop()');
});

// With a calibration the strobe measures in the device's Hz: a report is current when its target times the factor is
// the true target. setCalibration sets the factor to 2^(cents/1200) (clamped, 0 for no number), so reports for the old
// factor are stale; the true target stays.
test('ChromaticTuner.setCalibration: the factor and which reports are current', () => {
  const tuner = new ChromaticTuner(() => {}, { calibration: 2 });
  const measured = (calibration) => ({ target: 440 / 2 ** (calibration / 1200), cents: 0 });
  tuner.setStrobeTarget(440, true);
  assert.equal(tuner.strobeCurrent(measured(2)), true);
  assert.equal(tuner.strobeCurrent({ target: 440, cents: 0 }), false);
  tuner.setCalibration(-3);
  assert.equal(tuner.calibration, 2 ** (-3 / 1200));
  assert.deepEqual(tuner.strobeTarget, { hz: 440, listening: true });
  assert.equal(tuner.strobeCurrent(measured(2)), false);
  assert.equal(tuner.strobeCurrent(measured(-3)), true);
  for (const [calibration, factor] of [
    [0, 1],
    [1.23, 2 ** (1.23 / 1200)],
    [5, 2 ** (5 / 1200)],
    [-5, 2 ** (-5 / 1200)],
    [7.5, 2 ** (5 / 1200)],
    [-50, 2 ** (-5 / 1200)],
    [NaN, 1],
    [Infinity, 1],
    [null, 1],
    [undefined, 1],
  ]) {
    tuner.setCalibration(calibration);
    assert.equal(tuner.calibration, factor, `calibration ${calibration}`);
  }
});

// setStrobeTarget: a target that is not a positive finite number is none, and there is nothing to listen to without
// one. The strobe's link (src/audio/strobe.js; a stand-in here) is told the target in the device's Hz, only when it
// changes, and again when the calibration changes.
test('ChromaticTuner.setStrobeTarget: what the strobe is told', () => {
  const tuner = new ChromaticTuner(() => {}, { calibration: 4 });
  const sent = [];
  tuner.strobe = { setTarget: (hz, listening) => sent.push([hz, listening]), detach() {} };
  tuner.setStrobeTarget(220, true);
  tuner.setStrobeTarget(220, true);
  tuner.setStrobeTarget(220, false);
  tuner.setCalibration(-1);
  tuner.setStrobeTarget(NaN, true);
  assert.deepEqual(sent, [
    [220 / 2 ** (4 / 1200), true],
    [220 / 2 ** (4 / 1200), false],
    [220 / 2 ** (-1 / 1200), false],
    [0, false],
  ]);
  for (const hz of [0, -220, NaN, Infinity, '220', null]) {
    tuner.setStrobeTarget(hz, true);
    assert.deepEqual(tuner.strobeTarget, { hz: 0, listening: false }, `hz ${hz}`);
  }
  assert.equal(sent.length, 4, 'no target to no target is no change');
  tuner.setStrobeTarget(330, 'yes');
  assert.deepEqual(tuner.strobeTarget, { hz: 330, listening: true });
  assert.deepEqual(sent.at(-1), [330 / 2 ** (-1 / 1200), true]);
});
