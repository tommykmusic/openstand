// The pitch shifter of YouTube key change (src/youtube-pitch/frame/pitch-shifter.js), on synthetic signals:
// an exact copy at the original key, the right pitch and level for tones, plucked notes and a chord, the
// same output for any block size, no clicks when the key changes, a clean reset, and its speed. Pitch is
// measured two independent ways: a fine spectral peak and a time-domain fundamental estimate.
import test from "node:test";
import assert from "node:assert/strict";
import { createPitchShifter } from "../src/youtube-pitch/frame/pitch-shifter.js";

const SR = 48000;
const cents = (hz, reference) => 1200 * Math.log2(hz / reference);
const levelDb = (y, x, start, length) => 20 * Math.log10(rms(y, start, length) / rms(x, start, length));

function sine(frequencies, seconds, amplitude = 0.5) {
  const list = [].concat(frequencies);
  const x = new Float32Array(Math.round(seconds * SR));
  for (const hz of list) {
    for (let i = 0; i < x.length; i++) x[i] += (amplitude / list.length) * Math.sin((2 * Math.PI * hz * i) / SR);
  }
  return x;
}

// A plucked-string-like tone: 12 harmonics at 1/n, the higher ones dying away faster.
function plucked(f0, seconds, amplitude = 0.4) {
  const x = new Float32Array(Math.round(seconds * SR));
  for (let h = 1; h <= 12 && f0 * h < SR / 2 - 1000; h++) {
    const decay = 0.6 + 0.25 * h; // per second
    for (let i = 0; i < x.length; i++) {
      x[i] += (amplitude / h) * Math.exp((-decay * i) / SR) * Math.sin((2 * Math.PI * f0 * h * i) / SR + h);
    }
  }
  return x;
}

// Runs a mono signal through a one-channel shifter in blocks of a fixed or changing size.
function run(x, { semitones = 0, cents: fine = 0, block = 128, alwaysWet = false, onBlock } = {}) {
  const shifter = createPitchShifter({ sampleRate: SR, channels: 1, alwaysWet });
  shifter.setSemitones(semitones, fine);
  const y = new Float32Array(x.length);
  for (let position = 0; position < x.length; ) {
    const frames = Math.min(typeof block === "function" ? block() : block, x.length - position);
    shifter.process([x.subarray(position, position + frames)], [y.subarray(position, position + frames)], frames);
    position += frames;
    onBlock?.(shifter, position);
  }
  return { y, shifter };
}

function rms(y, start, length) {
  let sum = 0;
  for (let i = start; i < start + length; i++) sum += y[i] * y[i];
  return Math.sqrt(sum / length);
}

// The strongest frequency within ±spanCents of `guess`: a Hann-windowed DFT on a 0.5-cent grid.
function peakNear(y, start, length, guess, spanCents = 80) {
  const windowed = new Float64Array(length);
  for (let i = 0; i < length; i++) windowed[i] = y[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length));
  let best = { hz: guess, power: -1 };
  for (let c = -spanCents; c <= spanCents; c += 0.5) {
    const hz = guess * 2 ** (c / 1200);
    const stepCos = Math.cos((2 * Math.PI * hz) / SR);
    const stepSin = Math.sin((2 * Math.PI * hz) / SR);
    let cos = 1;
    let sin = 0;
    let re = 0;
    let im = 0;
    for (let i = 0; i < length; i++) {
      re += windowed[i] * cos;
      im -= windowed[i] * sin;
      const next = cos * stepCos - sin * stepSin;
      sin = sin * stepCos + cos * stepSin;
      cos = next;
    }
    const power = re * re + im * im;
    if (power > best.power) best = { hz, power };
  }
  return best.hz;
}

// Signal-to-residual ratio of the best single sinusoid at hz: how clean a shifted pure tone is.
function sinusoidSnrDb(y, start, length, hz) {
  const w = (2 * Math.PI * hz) / SR;
  let cc = 0;
  let ss = 0;
  let cs = 0;
  let yc = 0;
  let ys = 0;
  for (let i = 0; i < length; i++) {
    const c = Math.cos(w * i);
    const s = Math.sin(w * i);
    cc += c * c;
    ss += s * s;
    cs += c * s;
    yc += y[start + i] * c;
    ys += y[start + i] * s;
  }
  const det = cc * ss - cs * cs;
  const a = (yc * ss - ys * cs) / det;
  const b = (ys * cc - yc * cs) / det;
  let signal = 0;
  let residual = 0;
  for (let i = 0; i < length; i++) {
    const fit = a * Math.cos(w * i) + b * Math.sin(w * i);
    signal += fit * fit;
    residual += (y[start + i] - fit) ** 2;
  }
  return 10 * Math.log10(signal / residual);
}

// The fundamental of a block by McLeod's normalised square difference function: past the lobe around lag
// 0, the first positive lobe whose peak reaches 0.9 of the highest, refined with a parabola. It knows
// nothing of the expected pitch.
function fundamentalHz(x) {
  const maxLag = Math.floor(SR / 50);
  const nsdf = new Float64Array(maxLag + 2);
  for (let lag = 0; lag <= maxLag + 1; lag++) {
    let acf = 0;
    let energy = 0;
    for (let i = 0; i + lag < x.length; i++) {
      acf += x[i] * x[i + lag];
      energy += x[i] * x[i] + x[i + lag] * x[i + lag];
    }
    nsdf[lag] = energy > 0 ? (2 * acf) / energy : 0;
  }
  let lag = 1;
  while (lag <= maxLag && nsdf[lag] > 0) lag++;
  const lobePeaks = [];
  let top = -1;
  for (; lag <= maxLag; lag++) {
    if (nsdf[lag] > 0) {
      if (top < 0 || nsdf[lag] > nsdf[top]) top = lag;
    } else if (top >= 0) {
      lobePeaks.push(top);
      top = -1;
    }
  }
  if (!lobePeaks.length) return null;
  const highest = Math.max(...lobePeaks.map((p) => nsdf[p]));
  const peak = lobePeaks.find((p) => nsdf[p] >= 0.9 * highest);
  const [a, b, c] = [nsdf[peak - 1], nsdf[peak], nsdf[peak + 1]];
  return SR / (peak + (a - c) / (2 * (a - 2 * b + c)));
}

// The median fundamental of six 4096-sample blocks from `start`.
function measuredHz(y, start) {
  const values = [];
  for (let k = 0; k < 6; k++) {
    const hz = fundamentalHz(y.subarray(start + k * 4096, start + (k + 1) * 4096));
    if (hz) values.push(hz);
  }
  values.sort((a, b) => a - b);
  return values.length ? values[values.length >> 1] : null;
}

const noise = (length, seed = 7) => {
  const x = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    x[i] = ((seed / 2 ** 32) * 2 - 1) * 0.3;
  }
  return x;
};

test("the shifted path at ratio 1 reproduces the input, delayed by exactly fftSize samples", () => {
  const x = noise(SR);
  const { y, shifter } = run(x, { alwaysWet: true });
  let bestLag = 0;
  let bestCorrelation = -Infinity;
  for (let lag = 1500; lag <= 2600; lag++) {
    let correlation = 0;
    for (let i = 8000; i < 30000; i++) correlation += x[i - lag] * y[i];
    if (correlation > bestCorrelation) [bestCorrelation, bestLag] = [correlation, lag];
  }
  assert.equal(shifter.latencySamples, 2048);
  assert.equal(bestLag, shifter.latencySamples);
  let maxError = 0;
  for (let i = 8000; i < x.length; i++) maxError = Math.max(maxError, Math.abs(y[i] - x[i - bestLag]));
  assert.ok(maxError < 1e-4, `max error ${maxError}`);
});

test("at the original key the output is the input delayed by the same amount, bit for bit", () => {
  const x = noise(SR, 11);
  const { y, shifter } = run(x);
  for (let i = shifter.latencySamples; i < x.length; i++) assert.equal(y[i], x[i - shifter.latencySamples]);
});

const TONES = [
  [220, 2, 0],
  [220, -2, 0],
  [220, 5, 0],
  [220, -5, 0],
  [220, 7, 0],
  [220, 12, 0],
  [220, -12, 0],
  [220, 0, 50],
  [220, 0, -25],
  [440, 3, 0],
  [110, -3, 0],
  [82.41, 2, 0],
];
for (const [f0, semitones, fine] of TONES) {
  const name = `${semitones >= 0 ? "+" : ""}${semitones} st${fine ? ` ${fine > 0 ? "+" : ""}${fine} c` : ""}`;
  test(`a ${f0} Hz tone at ${name}: pitch, level and purity`, () => {
    const x = sine(f0, 1.6);
    const { y } = run(x, { semitones, cents: fine, block: 1024 });
    const expected = f0 * 2 ** ((semitones + fine / 100) / 12);
    const start = Math.round(0.35 * SR);
    const control = measuredHz(sine(expected, 1.6), start);
    assert.ok(Math.abs(cents(control, expected)) < 1, `the estimate reads a clean ${expected} Hz as ${control}`);
    const fundamental = measuredHz(y, start);
    assert.ok(Math.abs(cents(fundamental, expected)) < 5, `fundamental ${fundamental} Hz, expected ${expected}`);
    const peak = peakNear(y, start, 32768, expected);
    assert.ok(Math.abs(cents(peak, expected)) < 3, `spectral peak ${peak} Hz, expected ${expected}`);
    const level = levelDb(y, x, start, 24000);
    assert.ok(Math.abs(level) < 1.5, `level change ${level} dB`);
    const snr = sinusoidSnrDb(y, start, 24000, peak);
    assert.ok(snr > 25, `${snr} dB above everything else`);
  });
}

const PLUCKED = [
  [146.83, -2, "D3 to C3"],
  [146.83, 3, "D3 to F3"],
  [293.66, -5, "D4 to A3"],
  [220, 1, "A3 to B♭3"],
  [82.41, 2, "E2 to F♯2"],
  [110, -3, "A2 to F♯2"],
  [587.33, 4, "D5 to F♯5"],
];
for (const [f0, semitones, name] of PLUCKED) {
  test(`a plucked ${name} lands within 8 cents`, () => {
    const { y } = run(plucked(f0, 1.6), { semitones, block: 128 });
    const expected = f0 * 2 ** (semitones / 12);
    const start = Math.round(0.3 * SR);
    const control = measuredHz(plucked(expected, 1.6), start);
    assert.ok(Math.abs(cents(control, expected)) < 2, `the estimate reads a clean ${expected} Hz as ${control}`);
    const fundamental = measuredHz(y, start);
    assert.ok(Math.abs(cents(fundamental, expected)) < 8, `fundamental ${fundamental} Hz, expected ${expected}`);
  });
}

test("every note of a chord moves by the same interval (A3, C♯4, E4 up 3 semitones)", () => {
  const chord = [220, 277.18, 329.63];
  const x = sine(chord, 1.6, 0.6);
  const { y } = run(x, { semitones: 3, block: 1024 });
  const start = Math.round(0.4 * SR);
  for (const hz of chord) {
    const expected = hz * 2 ** (3 / 12);
    const error = cents(peakNear(y, start, 32768, expected, 60), expected);
    assert.ok(Math.abs(error) < 3, `${hz} Hz moved ${error} cents off`);
  }
  assert.ok(Math.abs(levelDb(y, x, start, 24000)) < 2);
});

test("the output does not depend on the block size (128, 1024, 2048 or random)", () => {
  const x = plucked(196, 1);
  const reference = run(x, { semitones: -3, block: 128 }).y;
  let seed = 3;
  const randomSize = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return 1 + (seed % 3000);
  };
  for (const block of [1024, 2048, randomSize]) {
    const { y } = run(x, { semitones: -3, block });
    assert.deepEqual(y, reference, `block ${typeof block === "function" ? "random" : block}`);
  }
});

test("going from 0 to +2 and back mid-tone does not click", () => {
  let switched = 0;
  const { y } = run(sine(220, 2), {
    block: 1024,
    onBlock: (shifter, position) => {
      if (switched === 0 && position >= 0.6 * SR) shifter.setSemitones(2, 0);
      else if (switched === 1 && position >= 1.3 * SR) shifter.setSemitones(0, 0);
      else return;
      switched++;
    },
  });
  assert.equal(switched, 2);
  let maxStep = 0;
  for (let i = 2049; i < y.length; i++) maxStep = Math.max(maxStep, Math.abs(y[i] - y[i - 1]));
  const sineStep = (0.5 * 2 * Math.PI * 247) / SR; // the steepest step of the shifted tone itself
  assert.ok(maxStep < 3 * sineStep, `largest step ${maxStep}, a clean tone's ${sineStep}`);
});

test("reset() lets nothing from before a seek come out afterwards", () => {
  const shifter = createPitchShifter({ sampleRate: SR, channels: 1 });
  shifter.setSemitones(4, 0);
  const before = sine(220, 0.5);
  shifter.process([before], [new Float32Array(before.length)], before.length);
  shifter.reset();
  const out = new Float32Array(SR / 2);
  shifter.process([new Float32Array(SR / 2)], [out], out.length);
  assert.ok(out.every((v) => v === 0));
});

test("stereo at 48 kHz runs far faster than real time", () => {
  const seconds = 10;
  const left = plucked(146.83, seconds);
  const right = sine([196, 293.66], seconds);
  const shifter = createPitchShifter({ sampleRate: SR, channels: 2 });
  shifter.setSemitones(3, 0);
  const outLeft = new Float32Array(left.length);
  const outRight = new Float32Array(right.length);
  const started = performance.now();
  for (let position = 0; position < left.length; position += 1024) {
    const frames = Math.min(1024, left.length - position);
    const range = (array) => array.subarray(position, position + frames);
    shifter.process([range(left), range(right)], [range(outLeft), range(outRight)], frames);
  }
  const fraction = (performance.now() - started) / (seconds * 1000);
  // It measures 0.03 to 0.04 on a desktop; the margin is for a busy test machine.
  assert.ok(fraction < 0.25, `${(fraction * 100).toFixed(1)} % of real time`);
});
