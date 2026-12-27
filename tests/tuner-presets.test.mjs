import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TUNING_PRESETS,
  TUNER_A4_RANGE,
  analyzeFrequency,
  chromaticNotes,
  detectPitchHz,
  midiToFrequency,
  tunerPegs,
  tunerSettings,
  tunerStatus,
} from '../src/audio/tuner.js';

function plucked(freqHz, sampleRate = 48000, length = 4096) {
  const buf = new Float32Array(length);
  const amps = [0.6, 1, 0.55, 0.35, 0.2];
  for (let i = 0; i < length; i++) {
    let s = 0;
    amps.forEach((a, k) => {
      s += a * Math.sin((2 * Math.PI * (k + 1) * freqHz * i) / sampleRate + 0.3 * k);
    });
    buf[i] = 0.3 * s;
  }
  return buf;
}
const detuned = (midi, c) => midiToFrequency(midi) * 2 ** (c / 1200);

test('4-course bouzouki: the C4 and F4 octave strings are their own targets', () => {
  for (const [midi, label] of [
    [60, 'C4'],
    [65, 'F4'],
  ]) {
    const exact = analyzeFrequency(midiToFrequency(midi), 440, 'tetrachordo');
    assert.equal(exact.label, label);
    assert.equal(exact.cents, 0);
    assert.ok(exact.inTune);

    const heard = analyzeFrequency(detectPitchHz(plucked(midiToFrequency(midi)), 48000), 440, 'tetrachordo');
    assert.equal(heard.label, label);
    assert.ok(heard.inTune, `${label} heard ${heard.cents} cents off`);
  }
  // Out of tune: the right string and the right direction (they used to read "D4 -50 / +50").
  const flat = analyzeFrequency(detuned(60, -25), 440, 'tetrachordo');
  assert.deepEqual([flat.label, flat.cents, flat.inTune], ['C4', -25, false]);
  const sharp = analyzeFrequency(detuned(65, 20), 440, 'tetrachordo');
  assert.deepEqual([sharp.label, sharp.cents, sharp.inTune], ['F4', 20, false]);
  // Locking the octave string's peg works too.
  assert.equal(analyzeFrequency(detuned(60, 12), 440, 'tetrachordo', 60).label, 'C4');
});

test('4-course bouzouki main strings still read correctly next to the octave strings', () => {
  for (const [midi, label] of [
    [48, 'C3'],
    [53, 'F3'],
    [57, 'A3'],
    [62, 'D4'],
  ]) {
    const r = analyzeFrequency(detuned(midi, -15), 440, 'tetrachordo');
    assert.deepEqual([r.label, r.cents], [label, -15]);
  }
});

test('3-course bouzouki and baglamas octave strings match their top course', () => {
  // Trichordo: the D3 course's octave string is a D4, the same pitch as the top course.
  assert.equal(analyzeFrequency(midiToFrequency(62), 440, 'trichordo').label, 'D4');
  assert.ok(analyzeFrequency(midiToFrequency(62), 440, 'trichordo').inTune);
  assert.equal(analyzeFrequency(detuned(50, 8), 440, 'trichordo').label, 'D3');
  // Baglamas: the D4 course's octave string is the D5 of the top course.
  assert.equal(analyzeFrequency(midiToFrequency(74), 440, 'baglamas').label, 'D5');
  assert.equal(tunerPegs('trichordo').pegs.length, 3);
  assert.equal(tunerPegs('baglamas').pegs.length, 3);
});

test('far from the target string the text gets the real distance and the note heard', () => {
  // D3 on a 4-course bouzouki snaps to the C course: the needle stops at +50, the text says +200.
  const r = analyzeFrequency(midiToFrequency(50), 440, 'tetrachordo');
  assert.equal(r.label, 'C3');
  assert.equal(r.cents, 50);
  assert.equal(r.rawCents, 200);
  assert.equal(r.heard, 'D3');
  const near = analyzeFrequency(detuned(57, 30), 440, 'tetrachordo');
  assert.deepEqual([near.cents, near.rawCents, near.heard], [30, 30, 'A3']);
  // Chromatic mode names the nearest note; -0 never shows up.
  const chroma = analyzeFrequency(midiToFrequency(61), 440, 'chromatic');
  assert.deepEqual([chroma.label, chroma.rawCents, Object.is(chroma.rawCents, -0)], ['C♯4', 0, false]);
});

test('calibration: the same string at A4 = 442 Hz', () => {
  const hz = midiToFrequency(57, 442);
  const at442 = analyzeFrequency(hz, 442, 'tetrachordo');
  assert.deepEqual([at442.label, at442.cents], ['A3', 0]);
  const at440 = analyzeFrequency(hz, 440, 'tetrachordo');
  assert.equal(at440.cents, 8); // 442 Hz is ~7.85 cents above 440 Hz
});

test('peg layouts: courses keep octave strings under their main string', () => {
  const tetra = tunerPegs('tetrachordo');
  assert.equal(tetra.kind, 'courses');
  assert.equal(tetra.columns, 4);
  const at = Object.fromEntries(tetra.pegs.map((p) => [p.label, [p.column, p.row]]));
  assert.deepEqual(at, { C3: [1, 1], F3: [2, 1], A3: [3, 1], D4: [4, 1], C4: [1, 2], F4: [2, 2] });

  const guitar = tunerPegs('guitar');
  assert.equal(guitar.kind, 'strings');
  assert.deepEqual(guitar.pegs.map((p) => p.label), ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);

  const chroma = tunerPegs('chromatic', 3);
  assert.equal(chroma.kind, 'chromatic');
  assert.equal(chroma.pegs.length, 12);
  assert.deepEqual([chroma.pegs[0].label, chroma.pegs[0].midi, chroma.pegs[11].label, chroma.pegs[11].midi], ['C3', 48, 'B3', 59]);
  assert.deepEqual(chromaticNotes(4).map((n) => n.midi), Array.from({ length: 12 }, (_, i) => 60 + i));
  assert.equal(chromaticNotes(4)[9].label, 'A4');
  assert.equal(tunerPegs('no-such-preset').kind, 'chromatic');
});

test('peg layouts: up to four strings share a row, six make two rows of three', () => {
  const columns = Object.fromEntries(Object.keys(TUNING_PRESETS).map((k) => [k, tunerPegs(k).columns]));
  assert.deepEqual(columns, { chromatic: 6, tetrachordo: 4, trichordo: 3, baglamas: 3, guitar: 3, violin: 4, bass: 4 });
  for (const key of ['trichordo', 'baglamas', 'guitar', 'violin', 'bass']) assert.equal(tunerPegs(key).kind, 'strings', key);
});

test('instrument pegs lock the meter to a string; Chromatic note pegs only play', () => {
  assert.equal(tunerPegs('chromatic').lockable, false);
  assert.equal(tunerPegs('chromatic', 1).lockable, false);
  for (const key of Object.keys(TUNING_PRESETS)) {
    if (key !== 'chromatic') assert.equal(tunerPegs(key).lockable, true, key);
  }
});

test('tuner status: which way to turn, and a hint when the meter may be on the wrong string', () => {
  const read = (midi, c, preset, locked = null) => analyzeFrequency(detuned(midi, c), 440, preset, locked);
  const status = (reading, locked = false) => tunerStatus(reading, { locked });
  const HINT = 'Not this string? Tap the one you’re tuning.';

  // Unlocked, within a quarter tone of a string: the direction only.
  assert.deepEqual(status(read(57, 0, 'tetrachordo')), { status: 'In tune ✓', hint: '' });
  assert.deepEqual(status(read(57, -20, 'tetrachordo')), { status: 'Flat (tune up ↑)', hint: '' });
  assert.deepEqual(status(read(57, 35, 'tetrachordo')), { status: 'Sharp (tune down ↓)', hint: '' });

  // A D4 string 150 cents flat reads as the C4 octave string, 50 cents sharp: the line says
  // "tune down" (right for a C4), so the hint offers locking the meter to the string being tuned.
  const d4Flat = read(62, -150, 'tetrachordo');
  assert.deepEqual([d4Flat.label, d4Flat.rawCents], ['C4', 50]);
  assert.deepEqual(status(d4Flat), { status: 'Sharp (tune down ↓)', hint: HINT });
  // 50–100 and over 100 cents from the nearest string: the hint too.
  assert.deepEqual(status(read(62, -80, 'tetrachordo')), { status: 'Flat (tune up ↑)', hint: HINT });
  const e2Low = read(40, -130, 'guitar');
  assert.deepEqual([e2Low.label, e2Low.rawCents], ['E2', -130]);
  assert.deepEqual(status(e2Low), { status: 'Flat (tune up ↑)', hint: HINT });
  // Locked to D4, that same string reads D4 −150 and the line says "tune up".
  const d4Locked = read(62, -150, 'tetrachordo', 62);
  assert.deepEqual([d4Locked.label, d4Locked.rawCents], ['D4', -150]);

  // Locked: up to a semitone away it is just the direction; further, a reminder of the lock.
  assert.deepEqual(status(read(62, -40, 'tetrachordo', 62), true), { status: 'Flat (tune up ↑)', hint: '' });
  assert.deepEqual(status(read(62, -80, 'tetrachordo', 62), true), { status: 'Flat (tune up ↑)', hint: '' });
  assert.deepEqual(status(d4Locked, true), {
    status: 'Flat (tune up ↑)',
    hint: 'Locked to D4 · tap D4 to unlock',
  });
  // Locked to E1 while an A1 string is played: still the E1 direction, and the lock is named.
  const a1OnE1 = read(33, 0, 'bass', 28);
  assert.deepEqual([a1OnE1.label, a1OnE1.rawCents, a1OnE1.heard], ['E1', 500, 'A1']);
  assert.deepEqual(status(a1OnE1, true), { status: 'Sharp (tune down ↓)', hint: 'Locked to E1 · tap E1 to unlock' });

  // Chromatic always names the nearest note, so it never needs the hint; nor does a reading that
  // matches no string (over 3.5 semitones from all of them shows as a plain note).
  for (const c of [-50, -30, 0, 20, 49]) assert.equal(status(read(61, c, 'chromatic')).hint, '', `${c} cents`);
  const farBelow = read(23, 50, 'bass');
  assert.deepEqual([farBelow.targetString, Math.abs(farBelow.rawCents)], [null, 50]);
  assert.equal(status(farBelow).hint, '');
  assert.deepEqual(tunerStatus(null), { status: '', hint: '' });
});

test('stored tuner settings are validated', () => {
  assert.deepEqual(tunerSettings(), { preset: 'tetrachordo', a4: 440, octave: 4 });
  assert.deepEqual(tunerSettings({ preset: 'guitar', a4: '442', octave: '2' }), { preset: 'guitar', a4: 442, octave: 2 });
  assert.deepEqual(tunerSettings({ preset: 'chromatic', a4: 432, octave: 6 }), { preset: 'chromatic', a4: 432, octave: 6 });
  for (const bad of [{ preset: 'baglamas-12' }, { preset: '__proto__' }, { preset: 'toString' }, { preset: null }]) {
    assert.equal(tunerSettings(bad).preset, 'tetrachordo');
  }
  for (const a4 of [null, '', 'abc', 'Infinity', TUNER_A4_RANGE[0] - 0.1, TUNER_A4_RANGE[1] + 0.1]) {
    assert.equal(tunerSettings({ a4 }).a4, 440, `a4 ${a4}`);
  }
  // Concert A goes in tenths of a hertz across the whole range, from Baroque to modern orchestras.
  assert.deepEqual(TUNER_A4_RANGE, [340, 540]);
  for (const [stored, a4] of [['441.5', 441.5], [415.3, 415.3], ['442.04', 442], ['439.96', 440], [340, 340], ['540', 540]]) {
    assert.equal(tunerSettings({ a4: stored }).a4, a4, `a4 ${stored}`);
  }
  for (const octave of [null, 0, 7, 3.5, 'x']) assert.equal(tunerSettings({ octave }).octave, 4, `octave ${octave}`);
});

test('preset labels are short enough for a phone and still say what they tune', () => {
  for (const [key, preset] of Object.entries(TUNING_PRESETS)) {
    assert.ok(preset.label.length <= 21, `${key}: "${preset.label}" is ${preset.label.length} characters`);
  }
  const labels = Object.values(TUNING_PRESETS).map((p) => p.label);
  assert.ok(labels.some((l) => /4/.test(l) && /C/.test(l) && /Bouzouki/.test(l)));
  assert.ok(labels.some((l) => /3/.test(l) && /D/.test(l) && /Bouzouki/.test(l)));
  for (const word of ['Baglamas', 'Guitar', 'Violin', 'Bass', 'Chromatic']) {
    assert.ok(labels.some((l) => l.includes(word)), word);
  }
});
