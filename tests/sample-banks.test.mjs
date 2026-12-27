import test from 'node:test';
import assert from 'node:assert/strict';
import { bankNote, seamlessLoop, PracticeAudio, ceilingCurve, outputCeiling, connectOutput } from '../src/audio/player.js';
import { samples, sampleFiles, playableRange } from '../src/audio/samples.js';

// bankNote: which recording a note is played from.

test('bouzouki notes outside its playing range are played an octave or more inside it', () => {
  const [low, high] = playableRange.bouzouki;
  for (let midi = 0; midi <= 127; midi++) {
    const { pitch, sample, shift } = bankNote('bouzouki', midi);
    assert.ok(pitch >= low && pitch <= high, `${midi} -> ${pitch}`);
    assert.ok(Number.isInteger((midi - pitch) / 12), `${midi} keeps its pitch class`);
    assert.equal(pitch - sample.midi, shift);
    assert.ok(shift <= high - 72 && shift >= low - 60, `${midi}: shift ${shift}`);
  }
  assert.deepEqual(bankNote('bouzouki', 105).pitch, 81);
  assert.deepEqual(bankNote('bouzouki', 40).pitch, 52);
});

test('bouzouki notes inside its playing range and other instruments are not moved', () => {
  for (let midi = playableRange.bouzouki[0]; midi <= playableRange.bouzouki[1]; midi++) {
    assert.equal(bankNote('bouzouki', midi).pitch, midi);
  }
  const piano = bankNote('piano', 105);
  assert.equal(piano.pitch, 105);
  assert.equal(piano.sample.midi, 96);
  assert.equal(piano.shift, 9);
  assert.equal(bankNote('violin', 40).pitch, 40);
});

test('every playing range spans an octave, so folding always lands inside it', () => {
  for (const [kind, [low, high]] of Object.entries(playableRange)) {
    assert.ok(kind in samples, kind);
    assert.ok(high - low >= 11, kind);
  }
});

// seamlessLoop: the sustain loop rebuilt on decoded audio.

const rate = 44100;
const loopSample = { midi: 60, offset: 0, length: 2, loopStart: 0.5, loopEnd: 1.4 };

// A 233 Hz tone whose phase jumps 2 ms before loopEnd, like the hard cut at the violin's loop ends.
function tone() {
  const data = new Float32Array(Math.round(2.2 * rate));
  const cut = Math.round((loopSample.loopEnd - 0.002) * rate);
  for (let i = 0; i < data.length; i++) data[i] = 0.5 * Math.sin(2 * Math.PI * 233 * i / rate + (i >= cut ? 2.1 : 0));
  return data;
}
// The jump in slope where playback wraps from frame end - 1 back to frame start.
const wrapStep = (data, start, end) => Math.abs((data[start] - data[end - 1]) - (data[end - 1] - data[end - 2]));
const naturalStep = 0.5 * (2 * Math.PI * 233 / rate) ** 2;

test('the rebuilt loop wraps without a jump, where the original loop clicked', () => {
  const data = tone();
  const originalStart = Math.round(loopSample.loopStart * rate);
  const originalEnd = Math.round(loopSample.loopEnd * rate);
  assert.ok(wrapStep(data, originalStart, originalEnd) > 50 * naturalStep, 'the test tone clicks on its original loop');

  const loop = seamlessLoop([data], rate, loopSample);
  const start = Math.round(loop.loopStart * rate);
  const end = Math.round(loop.loopEnd * rate);
  assert.equal(start, originalStart);
  assert.ok(end < originalEnd - 0.02 * rate + 1 && end > originalEnd - 0.08 * rate, `loop end ${end}`);
  assert.ok(wrapStep(data, start, end) < 2 * naturalStep, `wrap step ${wrapStep(data, start, end)}`);
  assert.equal(data[end - 1], data[start - 1]);
  for (let i = 0; i < 64; i++) assert.equal(data[end + i], data[start + i]);
});

test('every channel gets the same loop and the same crossfade', () => {
  const left = tone();
  const right = tone();
  const loop = seamlessLoop([left, right], rate, loopSample);
  assert.ok(loop.loopEnd < loopSample.loopEnd);
  assert.deepEqual(right, left);
});

test('a loop too short to rebuild keeps its points and its audio', () => {
  const data = tone();
  const before = data.slice();
  const short = { midi: 60, offset: 0, length: 0.2, loopStart: 0.01, loopEnd: 0.05 };
  assert.deepEqual(seamlessLoop([data], rate, short), { loopStart: 0.01, loopEnd: 0.05 });
  assert.deepEqual(data, before);
});

// PracticeAudio.prepare: which banks get rebuilt loops.

function fakeBuffer(seconds) {
  const data = new Float32Array(Math.ceil(seconds * rate));
  for (let i = 0; i < data.length; i++) data[i] = 0.4 * Math.sin(2 * Math.PI * 261.6 * i / rate);
  return { numberOfChannels: 1, sampleRate: rate, length: data.length, getChannelData: () => data };
}

test('the lossy violin bank gets rebuilt loops and the lossless banks keep theirs', () => {
  const audio = new PracticeAudio();
  audio.prepare('violin', fakeBuffer(16.8));
  for (const sample of samples.violin) {
    const loop = audio.loops.get(sample);
    assert.ok(loop, `violin ${sample.midi}`);
    assert.ok(Math.abs(loop.loopStart - sample.loopStart) < 1 / rate);
    assert.ok(loop.loopEnd <= sample.loopEnd - 0.02 + 1 / rate && loop.loopEnd > sample.loopEnd - 0.1);
  }
  for (const kind of Object.keys(sampleFiles)) {
    audio.prepare(kind, fakeBuffer(16.8));
    assert.ok(samples[kind].every((sample) => !audio.loops.has(sample)), kind);
    assert.ok(audio.buffers.has(kind), kind);
  }
});

// The output ceiling after the compressor.

// What a WaveShaperNode does with `curve` (Web Audio spec): input in [-1, 1] picks a point on the curve,
// linearly interpolated; the ceiling's input is the signal divided by outputCeiling.headroom.
function shaped(curve, signal) {
  const x = Math.max(-1, Math.min(1, signal / outputCeiling.headroom));
  const v = ((curve.length - 1) * (x + 1)) / 2;
  const k = Math.min(curve.length - 2, Math.floor(v));
  return curve[k] + (curve[k + 1] - curve[k]) * (v - k);
}

test('the output ceiling leaves the signal alone below its threshold and never reaches full scale', () => {
  const curve = ceilingCurve();
  const { threshold, limit } = outputCeiling;
  assert.ok(threshold < limit && limit < 1);
  for (const x of [0, 0.001, -0.25, 0.5, -0.7, threshold - 0.001, -(threshold - 0.001)]) {
    assert.ok(Math.abs(shaped(curve, x) - x) < 1e-6, `${x} -> ${shaped(curve, x)}`);
  }
  let previous = -Infinity;
  for (let x = -8; x <= 8; x += 0.001) {
    const y = shaped(curve, x);
    assert.ok(Math.abs(y) < limit + 1e-6, `${x} -> ${y}`);
    assert.ok(y >= previous - 1e-7, `rises at ${x}`);
    previous = y;
  }
  // No kink at the threshold, and odd symmetry.
  assert.ok(shaped(curve, threshold + 0.01) > threshold + 0.009);
  for (let i = 0; i < curve.length; i++) assert.ok(curve[i] + curve[curve.length - 1 - i] === 0, `point ${i}`);
  // A sample 1 dB over full scale comes out under it.
  assert.ok(shaped(curve, 10 ** (1 / 20)) < 1);
});

test('every sound goes through the master volume, the compressor, then the ceiling', () => {
  const made = [];
  const node = (type, extra = {}) => {
    const n = { type, links: [], connect(target) { this.links.push(target); }, ...extra };
    made.push(n);
    return n;
  };
  const param = (value) => ({ value });
  const context = {
    destination: node('destination'),
    createDynamicsCompressor: () => node('compressor', { threshold: param(0), knee: param(0), ratio: param(1), attack: param(0), release: param(0) }),
    createGain: () => node('gain', { gain: param(1) }),
    createWaveShaper: () => node('shaper', { curve: null, oversample: 'none' }),
  };
  const master = node('master');
  connectOutput(context, master, context.destination);
  const path = [];
  for (let at = master; at.links.length; at = at.links[0]) {
    assert.equal(at.links.length, 1);
    path.push(at.links[0]);
  }
  assert.deepEqual(path.map((n) => n.type), ['compressor', 'gain', 'shaper', 'destination']);
  const [compressor, scale, shaper] = path;
  assert.deepEqual([compressor.threshold.value, compressor.knee.value, compressor.ratio.value], [-10, 10, 5]);
  assert.equal(scale.gain.value, 1 / outputCeiling.headroom);
  assert.ok(shaper.curve instanceof Float32Array && shaper.curve.length > 1000);
  assert.equal(shaper.oversample, 'none');
});
