import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPitchHz, analyzeFrequency, midiToFrequency } from '../src/audio/tuner.js';
import { assignFretPositions, INSTRUMENT_VIEWS } from '../src/instrument-view.js';

function synthTone(freqHz, sampleRate = 44100, length = 4096) {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    // Fundamental + realistic 2nd & 3rd bouzouki harmonics
    buf[i] = 0.65 * Math.sin(2 * Math.PI * freqHz * t) +
      0.35 * Math.sin(4 * Math.PI * freqHz * t) +
      0.15 * Math.sin(6 * Math.PI * freqHz * t);
  }
  return buf;
}

test('chromatic tuner accurately detects Tetrachordo Bouzouki strings (C3, F3, A3, D4) with rich harmonics', () => {
  for (const [midi, expected] of [[48, 'C3'], [53, 'F3'], [57, 'A3'], [62, 'D4'], [69, 'A4']]) {
    const targetHz = midiToFrequency(midi, 440);
    const detected = detectPitchHz(synthTone(targetHz), 44100);
    assert.ok(detected !== null, `Should detect ${expected}`);
    const reading = analyzeFrequency(detected, 440, 'tetrachordo');
    assert.equal(reading.label, expected);
    assert.ok(Math.abs(reading.cents) <= 1, `Expected <= 1 cent error for ${expected}, got ${reading.cents}`);
  }
});

test('assignFretPositions maps notes cleanly onto Tetrachordo and Trichordo Bouzouki without duplicate string clutter', () => {
  const tetra = INSTRUMENT_VIEWS.tetrachordo.strings;
  // D4 + F4 dyad -> should assign two distinct courses near open position (D4 open or F4 on D4 fret 3 + D4 on A3 fret 5)
  const { positions } = assignFretPositions([62, 65], tetra, 24, 2);
  assert.equal(positions.length, 2);
  assert.notEqual(positions[0].stringIndex, positions[1].stringIndex);
  assert.deepEqual(positions.map(p => p.midi).sort((a, b) => a - b), [62, 65]);

  const tri = INSTRUMENT_VIEWS.trichordo.strings;
  const single = assignFretPositions([62], tri, 24, 2);
  assert.equal(single.positions.length, 1);
  assert.equal(single.positions[0].midi, 62);
});
