import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPitchHz,
  analyzeFrequency,
  midiToFrequency,
  normalizedSquareDifference,
  tunerFrameSize,
} from '../src/audio/tuner.js';

const RATES = [44100, 48000];
const cents = (hz, ref) => 1200 * Math.log2(hz / ref);

// A steady tone of `partials` (amplitude per harmonic) in one 4096-sample analyser frame.
function tone(freqHz, sampleRate, partials, { length = 4096, amp = 0.5, dc = 0 } = {}) {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let s = 0;
    partials.forEach((a, k) => {
      s += a * Math.sin((2 * Math.PI * (k + 1) * freqHz * i) / sampleRate + 0.4 * k);
    });
    buf[i] = amp * s + dc;
  }
  return buf;
}

// Seeded noise so the tests are repeatable.
function noise(length, level, seed = 7) {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    out[i] = level * (seed / 4294967296 - 0.5) * 2;
  }
  return out;
}

const SPECTRA = {
  pure: [1],
  'three partials': [0.65, 0.35, 0.15],
  'fundamental-heavy bass': [1, 0.55, 0.35, 0.22, 0.14, 0.09, 0.06, 0.04],
  'weak fundamental (guitar)': [0.35, 1, 0.7, 0.45, 0.35, 0.25, 0.15, 0.1],
};

// Bass E1 A1 D2 G2 and guitar E2 A2: all used to read ~1333 Hz ("E6").
const LOW_STRINGS = [
  ['bass', 28, 'E1'],
  ['bass', 33, 'A1'],
  ['bass', 38, 'D2'],
  ['bass', 43, 'G2'],
  ['guitar', 40, 'E2'],
  ['guitar', 45, 'A2'],
];

for (const sr of RATES) {
  test(`low strings E1 A1 D2 G2 E2 A2 read at their own pitch, pure and harmonic-rich @ ${sr} Hz`, () => {
    for (const [preset, midi, label] of LOW_STRINGS) {
      const f = midiToFrequency(midi);
      for (const [name, partials] of Object.entries(SPECTRA)) {
        const hz = detectPitchHz(tone(f, sr, partials), sr);
        assert.ok(hz, `${label} (${name}) gave no reading`);
        assert.ok(Math.abs(cents(hz, f)) < 2, `${label} ${f.toFixed(2)} Hz (${name}) read as ${hz.toFixed(2)} Hz`);
        const reading = analyzeFrequency(hz, 440, preset);
        assert.equal(reading.label, label);
        assert.equal(reading.midi, midi);
        assert.ok(reading.inTune, `${label} (${name}) should be in tune, got ${reading.cents} cents`);
      }
    }
  });

  // Up to B6, the top of the Chromatic octave picker (F6 and above used to read an octave low).
  test(`high notes keep their octave (E5 A5 C6 D6 E♭6 E6 F6 A6 B6) @ ${sr} Hz`, () => {
    for (const midi of [76, 81, 84, 86, 87, 88, 89, 93, 95]) {
      const f = midiToFrequency(midi);
      for (const partials of [[1], [0.65, 0.35, 0.15], SPECTRA['weak fundamental (guitar)']]) {
        const hz = detectPitchHz(tone(f, sr, partials), sr);
        assert.ok(hz, `no reading for ${f.toFixed(1)} Hz`);
        assert.ok(Math.abs(cents(hz, f)) < 3, `${f.toFixed(1)} Hz read as ${hz.toFixed(2)} Hz`);
        assert.equal(analyzeFrequency(hz, 440, 'chromatic').midi, midi);
      }
    }
  });

  test(`bouzouki, violin and guitar strings stay within 1 cent @ ${sr} Hz`, () => {
    for (const midi of [48, 50, 53, 55, 57, 59, 60, 62, 64, 65, 69, 74, 76]) {
      const f = midiToFrequency(midi);
      const hz = detectPitchHz(tone(f, sr, SPECTRA['three partials']), sr);
      assert.ok(Math.abs(cents(hz, f)) < 1, `${f.toFixed(2)} Hz read as ${hz}`);
    }
  });

  test(`50 Hz mains hum is never reported as a high note @ ${sr} Hz`, () => {
    const hum = tone(50, sr, [1, 0.3, 0.15], { amp: 0.05 });
    const hiss = noise(hum.length, 0.01);
    for (let i = 0; i < hum.length; i++) hum[i] += hiss[i];
    const hz = detectPitchHz(hum, sr);
    assert.ok(hz === null || hz < 200, `hum read as ${hz} Hz`);
  });

  test(`a DC offset does not hide the pitch @ ${sr} Hz`, () => {
    for (const dc of [0.2, -0.6]) {
      const hz = detectPitchHz(tone(110, sr, SPECTRA['three partials'], { dc }), sr);
      assert.ok(hz && Math.abs(cents(hz, 110)) < 1, `110 Hz with DC ${dc} read as ${hz}`);
    }
  });
}

// Audio interfaces and DACs often run at 88.2–192 kHz, and the AudioContext follows the device.
test('the analyser frame grows with the device sample rate (at least 80 ms at every rate)', () => {
  const expected = { 22050: 2048, 44100: 4096, 48000: 4096, 88200: 8192, 96000: 8192, 176400: 16384, 192000: 16384, 384000: 32768 };
  for (const [sr, size] of Object.entries(expected)) {
    assert.equal(tunerFrameSize(Number(sr)), size, `${sr} Hz`);
    assert.ok(size / sr >= 0.08, `${sr} Hz: a ${size}-sample frame is only ${((1000 * size) / sr).toFixed(0)} ms`);
  }
  assert.equal(tunerFrameSize(768000), 32768, 'AnalyserNode frames stop at 32768 samples');
  for (const bad of [0, NaN, undefined, -48000]) assert.equal(tunerFrameSize(bad), 4096);
});

for (const sr of [88200, 96000, 176400, 192000]) {
  const n = tunerFrameSize(sr);
  test(`low strings and high notes on a ${sr / 1000} kHz device (${n}-sample frame)`, () => {
    for (const [preset, midi, label] of LOW_STRINGS) {
      const f = midiToFrequency(midi);
      for (const [name, partials] of Object.entries(SPECTRA)) {
        const hz = detectPitchHz(tone(f, sr, partials, { length: n }), sr);
        assert.ok(hz, `${label} (${name}) gave no reading`);
        assert.ok(Math.abs(cents(hz, f)) < 2, `${label} ${f.toFixed(2)} Hz (${name}) read as ${hz.toFixed(2)} Hz`);
        const reading = analyzeFrequency(hz, 440, preset);
        assert.deepEqual([reading.label, reading.inTune], [label, true], `${label} (${name})`);
      }
    }
    for (const midi of [57, 62, 76, 88, 95]) {
      const f = midiToFrequency(midi);
      const hz = detectPitchHz(tone(f, sr, SPECTRA['three partials'], { length: n }), sr);
      assert.ok(hz && Math.abs(cents(hz, f)) < 3, `${f.toFixed(1)} Hz read as ${hz}`);
    }
  });
}

// The bigger frame is averaged down to 48 kHz first, so a 192 kHz device costs what a 48 kHz one
// does (~0.4 ms an analysis) instead of four times as much.
test('a 96 or 192 kHz frame is analysed at 48 kHz, as the average of neighbouring samples', () => {
  for (const [sr, factor] of [
    [96000, 2],
    [192000, 4],
  ]) {
    const frame = tone(110, sr, SPECTRA['three partials'], { length: tunerFrameSize(sr) });
    const down = new Float64Array(frame.length / factor);
    for (let i = 0; i < down.length; i++) {
      let s = 0;
      for (let k = 0; k < factor; k++) s += frame[i * factor + k];
      down[i] = s / factor;
    }
    assert.equal(down.length, 4096);
    const hz = detectPitchHz(frame, sr);
    assert.ok(Math.abs(hz - detectPitchHz(down, 48000)) < 1e-9, `${sr} Hz: ${hz} vs ${detectPitchHz(down, 48000)}`);
  }
});

test('silence and faint noise give no reading', () => {
  assert.equal(detectPitchHz(new Float32Array(4096), 48000), null);
  assert.equal(detectPitchHz(noise(4096, 0.005), 48000), null);
  assert.equal(detectPitchHz(new Float32Array(0), 48000), null);
  assert.equal(detectPitchHz(null, 48000), null);
});

// A plucked note that fades (upper harmonics fade fastest), analysed frame by frame like the
// live tuner. Before the fix, every frame of E1 and A1 and most of D2 read ~1333 Hz.
function pluck(hz, sr, seconds, amps, seed = 99) {
  const n = Math.round(seconds * sr);
  const out = new Float32Array(n);
  const phase = amps.map(() => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 * Math.PI;
  });
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = 0;
    for (let k = 0; k < amps.length; k++) {
      const h = k + 1;
      if (h * hz > sr / 2) break;
      s += amps[k] * Math.exp(-t * (0.6 + 0.35 * h)) * Math.sin(2 * Math.PI * h * hz * t + phase[k]);
    }
    out[i] = 0.4 * Math.min(1, i / (0.005 * sr)) * s;
  }
  return out;
}

test('fading plucked low strings never flash a false high note', () => {
  const sr = 48000;
  for (const [, midi, label] of LOW_STRINGS) {
    const f = midiToFrequency(midi);
    for (const amps of [SPECTRA['fundamental-heavy bass'], SPECTRA['weak fundamental (guitar)']]) {
      const sig = pluck(f, sr, 2, amps);
      let voiced = 0;
      let wrong = 0;
      for (let off = 2048; off + 4096 <= sig.length; off += 1600) {
        const hz = detectPitchHz(sig.subarray(off, off + 4096), sr);
        if (!hz) continue;
        voiced++;
        assert.ok(hz < 1000, `${label}: frame at ${(off / sr).toFixed(2)} s read ${hz.toFixed(1)} Hz`);
        if (Math.abs(cents(hz, f)) > 50) wrong++;
      }
      assert.ok(voiced > 40, `${label}: only ${voiced} voiced frames`);
      assert.ok(wrong <= 1, `${label}: ${wrong} of ${voiced} frames read the wrong note`);
    }
  }
});

test('the FFT-based NSDF matches the direct definition', () => {
  const sr = 48000;
  const frame = tone(97.99, sr, SPECTRA['weak fundamental (guitar)'], { length: 2048, dc: 0.1 });
  const hiss = noise(frame.length, 0.02);
  for (let i = 0; i < frame.length; i++) frame[i] += hiss[i];
  const maxLag = 700;
  const fast = normalizedSquareDifference(frame, maxLag);

  let mean = 0;
  for (const v of frame) mean += v;
  mean /= frame.length;
  const x = Array.from(frame, (v) => v - mean);
  for (const tau of [0, 1, 2, 35, 36, 244, 245, 489, 490, 699, 700]) {
    let acf = 0;
    let norm = 0;
    for (let i = 0; i + tau < x.length; i++) {
      acf += x[i] * x[i + tau];
      norm += x[i] * x[i] + x[i + tau] * x[i + tau];
    }
    assert.ok(Math.abs(fast[tau] - (2 * acf) / norm) < 1e-6, `lag ${tau}: ${fast[tau]} vs ${(2 * acf) / norm}`);
  }
});
