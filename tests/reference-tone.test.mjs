import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TUNING_PRESETS,
  chromaticNotes,
  detectPitchHz,
  midiToFrequency,
  referenceHarmonics,
  scheduleReferenceTone,
} from '../src/audio/tuner.js';

// Records what scheduleReferenceTone asks of the Web Audio graph.
function recordingContext(currentTime = 2) {
  const log = [];
  const param = (name) => ({
    value: 0,
    setValueAtTime: (v, t) => log.push([name, 'set', v, t]),
    linearRampToValueAtTime: (v, t) => log.push([name, 'ramp', v, t]),
    cancelAndHoldAtTime: (t) => log.push([name, 'hold', t]),
    cancelScheduledValues: (t) => log.push([name, 'cancel', t]),
  });
  const ctx = {
    currentTime,
    log,
    waves: [],
    oscillators: [],
    createPeriodicWave(real, imag) {
      const wave = { real: [...real], imag: [...imag] };
      this.waves.push(wave);
      return wave;
    },
    createOscillator() {
      const osc = {
        frequency: { value: 440 },
        wave: null,
        stops: [],
        setPeriodicWave(w) {
          this.wave = w;
        },
        connect(node) {
          log.push(['osc', 'connect', node.kind]);
        },
        disconnect() {},
        start(t) {
          this.startAt = t;
        },
        stop(t) {
          this.stops.push(t);
        },
      };
      this.oscillators.push(osc);
      return osc;
    },
    createGain() {
      return { kind: 'gain', gain: param('gain'), connect: (n) => log.push(['gain', 'connect', n.kind]), disconnect() {} };
    },
  };
  return ctx;
}

test('reference tones are scheduled at exactly the target frequency', () => {
  for (const a4 of [440, 442, 432]) {
    for (const preset of Object.values(TUNING_PRESETS)) {
      for (const s of [...preset.strings, ...chromaticNotes(2)]) {
        const ctx = recordingContext();
        const hz = midiToFrequency(s.midi, a4);
        scheduleReferenceTone(ctx, { kind: 'master' }, hz);
        assert.equal(ctx.oscillators[0].frequency.value, hz);
        const expected = a4 * 2 ** ((s.midi - 69) / 12);
        assert.ok(Math.abs(1200 * Math.log2(hz / expected)) < 1e-9);
      }
    }
  }
});

test('a reference tone fades in and out and can be cut short smoothly', () => {
  const ctx = recordingContext(5);
  const tone = scheduleReferenceTone(ctx, { kind: 'master' }, 220, { duration: 2, level: 0.3 });
  const osc = ctx.oscillators[0];
  assert.ok(osc.startAt > 5 && osc.startAt < 5.05);
  const automation = () => ctx.log.filter((e) => e[0] === 'gain' && e[1] !== 'connect');
  assert.deepEqual(automation().slice(0, 4), [
    ['gain', 'set', 0, tone.start],
    ['gain', 'ramp', 0.3, tone.start + 0.03],
    ['gain', 'set', 0.3, tone.end - 0.35],
    ['gain', 'ramp', 0, tone.end],
  ]);
  assert.ok(osc.stops[0] > tone.end);
  assert.ok(ctx.log.some((e) => e[0] === 'gain' && e[1] === 'connect' && e[2] === 'master'));

  ctx.currentTime = 6;
  tone.stop();
  tone.stop(); // a second stop() is harmless
  assert.deepEqual(automation().slice(4), [
    ['gain', 'hold', 6],
    ['gain', 'ramp', 0, 6.04],
  ]);
  assert.deepEqual(osc.stops.slice(1), [6.05]);
});

test('periodic waves are shared per harmonic count', () => {
  const ctx = recordingContext();
  scheduleReferenceTone(ctx, { kind: 'master' }, 130.81);
  scheduleReferenceTone(ctx, { kind: 'master' }, 146.83); // same harmonic count
  scheduleReferenceTone(ctx, { kind: 'master' }, 1318.5);
  assert.equal(ctx.waves.length, 2);
  assert.equal(ctx.oscillators[0].wave, ctx.oscillators[1].wave);
  assert.deepEqual(ctx.waves[0].real.every((v) => v === 0), true, 'sine phase only');
});

test('harmonics stay under ~4 kHz and low notes get enough of them to be heard', () => {
  assert.equal(referenceHarmonics(41.2).length, 12);
  assert.equal(referenceHarmonics(1318.5).length, 3);
  assert.equal(referenceHarmonics(5000).length, 1);
  for (const hz of [41.2, 82.4, 130.8, 293.7, 659.3, 1318.5]) {
    const h = referenceHarmonics(hz);
    assert.ok(h.length * hz <= Math.max(4000, hz));
    assert.equal(h[0], 1);
    assert.ok(h.every((a, i) => i === 0 || a < h[i - 1]), 'falling amplitudes');
  }
});

// The same harmonic recipe rendered numerically and measured with the tuner's own detector.
function render(hz, sampleRate, length = 4096) {
  const amps = referenceHarmonics(hz);
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let s = 0;
    for (let k = 0; k < amps.length; k++) s += amps[k] * Math.sin((2 * Math.PI * (k + 1) * hz * i) / sampleRate);
    buf[i] = 0.2 * s;
  }
  return buf;
}

test('rendered reference tones measure within ±2 cents of the target', () => {
  for (const sampleRate of [44100, 48000]) {
    for (const midi of [28, 33, 40, 45, 48, 50, 53, 57, 60, 62, 65, 69, 74, 76, 84]) {
      const hz = midiToFrequency(midi);
      const measured = detectPitchHz(render(hz, sampleRate), sampleRate);
      const off = 1200 * Math.log2(measured / hz);
      assert.ok(Math.abs(off) <= 2, `MIDI ${midi} at ${sampleRate} Hz measured ${off.toFixed(2)} cents`);
    }
  }
});
