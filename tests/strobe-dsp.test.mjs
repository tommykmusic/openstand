import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import v8 from 'node:v8';
import { PerformanceObserver, performance } from 'node:perf_hooks';
import {
  ABS_GATE,
  MAX_PERIODS,
  PERIODS_PER_CENT,
  PROCESSOR_NAME,
  REL_GATE,
  STROBE_PARTIALS,
  StrobeAnalyser,
} from '../public/worklets/strobe/strobe-worklet.js';
import { STROBE_PROCESSOR } from '../src/audio/strobe.js';

const RATES = [44100, 48000];
const BLOCK = 128; // samples an AudioWorklet hands its processor at a time
const CUTOFF = 0.08; // band k is low-passed at 8% of k × target (CUTOFF in the worklet)
const note = (midi) => 440 * 2 ** ((midi - 69) / 12);
const B0 = note(23); // a five-string bass's low B, 30.9 Hz
const E1 = note(28); // a bass's low E, 41.2 Hz
const A1 = note(33); // a bass's open A, 55 Hz
const E2 = note(40); // a guitar's low E, 82.4 Hz
const A2 = note(45); // 110 Hz
const D4 = note(62); // 293.7 Hz
const E7 = note(100); // 2637 Hz, near the top of the tuner's range
const TARGETS = [
  ['E1', E1],
  ['D4', D4],
  ['E7', E7],
];
const HARMONIC = [0.4, 0.25, 0.15, 0.1]; // peak amplitude of each partial: a plain tone, about −9 dBFS rms
const shifted = (hz, cents) => hz * 2 ** (cents / 1200);
const zeros = () => Array(STROBE_PARTIALS).fill(0);
const stills = () => Array(STROBE_PARTIALS).fill(false);

// Seeded numbers in [0, 1), so every run is the same.
function random(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// A steady tone as a function of the sample index: amps[k] is the peak amplitude of the partial at
// freqs[k] (by default the harmonics of hz).
function tone(hz, sampleRate, amps = HARMONIC, freqs = amps.map((_, k) => (k + 1) * hz)) {
  return (n) => {
    let sum = 0;
    for (let k = 0; k < amps.length; k++) {
      const cycles = (freqs[k] * n) / sampleRate;
      sum += amps[k] * Math.sin(2 * Math.PI * (cycles - Math.floor(cycles)) + 0.4 * k);
    }
    return sum;
  };
}

// A harmonic tone at `from` Hz that moves to `to` Hz at sample `at`, without a jump in its phase.
function stepTone(from, to, at, sampleRate, amps = HARMONIC) {
  return (n) => {
    const cycles = (n < at ? from * n : from * at + to * (n - at)) / sampleRate;
    let sum = 0;
    for (let k = 0; k < amps.length; k++) {
      const c = (k + 1) * cycles;
      sum += amps[k] * Math.sin(2 * Math.PI * (c - Math.floor(c)) + 0.4 * k);
    }
    return sum;
  };
}

// A string plucked at each of `plucks` ({ at: sample, hz }) and left to ring. Each pluck gives every
// partial a new phase and a new strength (where and how hard the string is picked), the partials die
// away (the upper ones faster; the fundamental in `decay` seconds), and a pluck takes over from the
// ringing string within 3 ms. A pluck with `sharp` set starts that many cents above hz and settles
// back to it in 0.3 s, as a hard attack does.
function plucked(sampleRate, plucks, seed, amps = HARMONIC, decay = 1.5) {
  const pick = random(seed);
  const strings = plucks.map(({ at, hz, sharp = 0 }) => ({
    at,
    hz,
    sharp,
    amps: amps.map((amp) => amp * (0.7 + 0.6 * pick())),
    phases: amps.map(() => 2 * Math.PI * pick()),
  }));
  const fade = Math.round(0.003 * sampleRate);
  const ring = (string, n) => {
    const t = (n - string.at) / sampleRate;
    // The cycles of hz the attack's sharpness adds, so far (to first order in cents).
    const bend = string.sharp ? string.hz * (Math.LN2 / 1200) * string.sharp * 0.3 * (1 - Math.exp(-t / 0.3)) : 0;
    let sum = 0;
    for (let k = 0; k < string.amps.length; k++) {
      const cycles = ((k + 1) * string.hz * (n - string.at)) / sampleRate + (k + 1) * bend;
      const fall = Math.exp((-t * (1 + 0.4 * k)) / decay);
      sum += string.amps[k] * fall * Math.sin(2 * Math.PI * (cycles - Math.floor(cycles)) + string.phases[k]);
    }
    return sum;
  };
  let last = -1; // the last pluck at or before the sample asked for
  return (n) => {
    while (last + 1 < strings.length && strings[last + 1].at <= n) last++;
    while (last >= 0 && strings[last].at > n) last--;
    if (last < 0) return 0;
    const now = ring(strings[last], n);
    if (last === 0 || n - strings[last].at >= fade) return now;
    const share = (n - strings[last].at) / fade;
    return share * now + (1 - share) * ring(strings[last - 1], n);
  };
}

// A string ringing steadily at `from` Hz that is damped from sample `damp` on (its level falls with time
// constant `tau` seconds, as when a hand stops it while the peg is turned) and plucked again at sample
// `at`, at `to` Hz: new phases, dying away in 1.5 s.
function damped(sampleRate, from, to, damp, tau, at) {
  const phases = [0.3, 1.1, 2.0, 2.9];
  const fresh = [2.2, 0.4, 1.7, 5.1];
  return (n) => {
    const after = n >= at;
    const hz = after ? to : from;
    const start = after ? at : 0;
    let level = 1;
    if (after) level = Math.exp(-(n - at) / (1.5 * sampleRate));
    else if (n >= damp) level = Math.exp(-(n - damp) / (tau * sampleRate));
    let sum = 0;
    for (let k = 0; k < HARMONIC.length; k++) {
      const cycles = ((k + 1) * hz * (n - start)) / sampleRate;
      sum += HARMONIC[k] * level * Math.sin(2 * Math.PI * (cycles - Math.floor(cycles)) + (after ? fresh[k] : phases[k]));
    }
    return sum;
  };
}

// A string whose partials' phases run on sample by sample, at `cents(t)` from `hz` (t in seconds): it
// is plucked at times[0] (silent before) and again at each later time in `times` (seconds), where its
// partials' phases move to new ones over 3 ms and their dying away starts afresh (the upper ones
// faster, the fundamental in 1.5 s). Played from n = 0 on, one sample after another.
function restruck(sampleRate, hz, times, cents, seed, amps = [0.25, 0.15, 0.1, 0.075]) {
  const pick = random(seed);
  const starts = times.map((t) => Math.round(t * sampleRate));
  const phases = amps.map(() => 0);
  const fade = Math.round(0.003 * sampleRate);
  let next = 1;
  let left = 0;
  let last = starts[0];
  let offsets = null;
  return (n) => {
    if (next < starts.length && n === starts[next]) {
      offsets = amps.map(() => 2 * Math.PI * pick());
      left = fade;
      last = starts[next++];
    }
    let sum = 0;
    if (n >= starts[0]) {
      for (let k = 0; k < amps.length; k++) {
        const amp = amps[k] * Math.exp((-((n - last) / sampleRate) * (1 + 0.4 * k)) / 1.5);
        const now = Math.sin(phases[k]);
        sum += left > 0 ? amp * ((1 - left / fade) * Math.sin(phases[k] + offsets[k]) + (left / fade) * now) : amp * now;
      }
    }
    if (left > 0 && --left === 0) for (let k = 0; k < amps.length; k++) phases[k] += offsets[k];
    const f = hz * 2 ** (cents(n / sampleRate) / 1200);
    for (let k = 0; k < amps.length; k++) phases[k] += (2 * Math.PI * f * (k + 1)) / sampleRate;
    return sum;
  };
}

function analyser(sampleRate, target, options) {
  const strobe = new StrobeAnalyser(sampleRate, options);
  strobe.setTarget(target);
  return strobe;
}

// A copy of a report, as the processor's message gives the app: report() fills the same object each
// time it is called, so one kept for later must be copied.
function copied(report) {
  return {
    ...report,
    offsets: [...report.offsets],
    rates: [...report.rates],
    levels: [...report.levels],
    moving: [...report.moving],
  };
}

// Plays a source into an analyser 128 samples at a time, as an AudioWorklet does. `index` is the
// source's sample index (a test moves it to drop or repeat audio); `fed` counts the samples played.
// The reports it gives are copies (see copied()).
class Feed {
  constructor(strobe, source, { noise = 0, seed = 1 } = {}) {
    this.strobe = strobe;
    this.source = source;
    this.noise = noise;
    this.random = random(seed);
    this.index = 0;
    this.fed = 0;
  }

  get time() {
    return this.fed / this.strobe.sampleRate;
  }

  block() {
    const samples = new Float32Array(BLOCK);
    for (let i = 0; i < BLOCK; i++) {
      samples[i] = this.source(this.index++) + (this.noise ? this.noise * (2 * this.random() - 1) : 0);
    }
    this.strobe.process(samples);
    this.fed += BLOCK;
    return copied(this.strobe.report());
  }

  // Plays about `seconds` more; onReport(report, seconds played in all) after every block.
  run(seconds, onReport = () => {}) {
    const blocks = Math.round((seconds * this.strobe.sampleRate) / BLOCK);
    let report = copied(this.strobe.report());
    for (let i = 0; i < blocks; i++) {
      report = this.block();
      onReport(report, this.time);
    }
    return report;
  }
}

// Plays `seconds` more and returns the largest distance of the reading from `cents` over that time
// (Infinity if a report had no reading) and the bands the readings came from.
function readingError(feed, seconds, cents) {
  let worst = 0;
  const bands = new Set();
  feed.run(seconds, (report) => {
    worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - cents));
    bands.add(report.band);
  });
  return { worst, bands: [...bands] };
}

// When a string plucked over and over is plucked (seconds): at 0.5 s, then every 0.08–0.4 s from 1 s
// to `to`, as `seed` has it.
function pluckTimes(seed, to = 8) {
  const pick = random(seed);
  const times = [0.5];
  for (let t = 1; t < to; t += 0.08 + 0.32 * pick()) times.push(t);
  return times;
}

// Plays on to `to` seconds and returns, from `from` on, the longest stretch where the reading stayed
// the same (to 1e-9 cents: a band holding it) and was more than `limit` cents from cents(t) somewhere
// in it (`held`), and the longest stretch where it was more than `limit` cents off (`off`; a report
// with no reading counts as off).
function heldWrong(feed, cents, from, to, limit) {
  let held = 0;
  let off = 0;
  let start = null;
  let wrong = false;
  let previous;
  let run = 0;
  feed.run(to - feed.time, (report, time) => {
    if (time < from) {
      previous = report.cents;
      return;
    }
    const out = report.cents === null || Math.abs(report.cents - cents(time)) > limit;
    run = out ? run + BLOCK / feed.strobe.sampleRate : 0;
    off = Math.max(off, run);
    if (report.cents !== null && previous !== null && previous !== undefined && Math.abs(report.cents - previous) < 1e-9) {
      if (start === null) {
        start = time;
        wrong = false;
      }
      if (out) wrong = true;
      if (wrong && time - start > held) held = time - start;
    } else {
      start = null;
    }
    previous = report.cents;
  });
  return { held, off };
}

// The worklet registers its processor under the name src/audio/strobe.js creates the node with.
test('the worklet registers the processor name the app asks for', () => {
  assert.equal(typeof PROCESSOR_NAME, 'string');
  assert.ok(PROCESSOR_NAME.length > 0);
  assert.equal(PROCESSOR_NAME, STROBE_PROCESSOR);
});

// Before it has a target the analyser is idle: nothing heard, no reading, every lane dark and still,
// whatever audio it is given.
test('a new analyser reports nothing until it has a target', () => {
  for (const sr of RATES) {
    const strobe = new StrobeAnalyser(sr);
    const idle = {
      target: 0,
      listening: false,
      signal: false,
      cents: null,
      band: null,
      broke: false,
      confirmed: false,
      level: 0,
      offsets: zeros(),
      rates: zeros(),
      levels: zeros(),
      moving: stills(),
    };
    assert.deepEqual(strobe.report(), idle);
    new Feed(strobe, tone(D4, sr)).run(0.5);
    assert.deepEqual(strobe.report(), idle);
  }
});

// setTarget takes only a finite positive pitch; anything else means no target, and with no target
// nothing is listening whatever `listening` says. `listening` defaults to true and is read as a boolean.
test('setTarget treats a non-finite, non-positive or non-numeric pitch as no target', () => {
  for (const bad of [0, -0, -440, NaN, Infinity, -Infinity, '440', null, undefined, {}]) {
    const fresh = new StrobeAnalyser(48000);
    fresh.setTarget(bad, true);
    assert.deepEqual([fresh.report().target, fresh.report().listening], [0, false], `fresh, ${String(bad)}`);
    const tuned = analyser(48000, 440);
    tuned.setTarget(bad, true);
    assert.deepEqual([tuned.report().target, tuned.report().listening], [0, false], `after 440 Hz, ${String(bad)}`);
  }
  const strobe = analyser(48000, 440);
  assert.deepEqual([strobe.report().target, strobe.report().listening], [440, true]);
  for (const [listening, expected] of [
    [false, false],
    [0, false],
    ['', false],
    ['yes', true],
    [1, true],
    [undefined, true],
  ]) {
    strobe.setTarget(440, listening);
    assert.equal(strobe.report().listening, expected, `listening ${String(listening)}`);
    assert.equal(strobe.report().target, 440);
  }
});

// A clean harmonic tone reads its distance from the target to well under a tenth of a cent, sharp or
// flat, a fraction of a cent or 40 cents off, from a bass's low E to E7, and holds it report after
// report (every report of the third second is checked). The fundamental's band gives the reading.
for (const sr of RATES) {
  test(`clean harmonic tones read within 0.05 cent around E1, D4 and E7 @ ${sr} Hz`, () => {
    for (const [name, target] of TARGETS) {
      for (const cents of [-30, -5, -0.3, 0, 0.2, 7, 40]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        feed.run(2);
        const { worst, bands } = readingError(feed, 1, cents);
        assert.ok(worst < 0.05, `${name} ${cents} cents read up to ${worst} cents off`);
        assert.deepEqual(bands, [0], `${name} ${cents} cents`);
      }
    }
  });
}

// Each band's filter passes a note up to about 65 cents from the target (the meter keeps a target
// that long), so a note 60 cents off still reads exactly.
test('a note 60 cents sharp or flat of the target still reads exactly', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const cents of [-60, 60]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        feed.run(2);
        const { worst } = readingError(feed, 0.5, cents);
        assert.ok(worst < 0.05, `${name} ${cents} cents @ ${sr} Hz read up to ${worst} cents off`);
      }
    }
  }
});

// The AudioContext runs at the device's rate (22.05 kHz on some phones, up to 192 kHz on audio
// interfaces); the reading is as exact there.
test('the reading is as exact at 22.05, 96 and 192 kHz', () => {
  for (const sr of [22050, 96000, 192000]) {
    for (const [name, target] of TARGETS) {
      for (const cents of [-5, 0.2]) {
        const hz = shifted(target, cents);
        const amps = HARMONIC.map((amp, k) => ((k + 1) * hz < sr / 2 ? amp : 0));
        const feed = new Feed(analyser(sr, target), tone(hz, sr, amps));
        feed.run(2);
        const { worst } = readingError(feed, 0.5, cents);
        assert.ok(worst < 0.05, `${name} ${cents} cents @ ${sr} Hz read up to ${worst} cents off`);
      }
    }
  }
});

// Sharp moves every lane's waves up (its offset grows), flat moves them down, in tune leaves them
// standing; the four lanes of a harmonic tone move together.
test('sharp moves the waves up, flat moves them down, in tune leaves them still', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const cents of [-7, -0.3, 0, 0.3, 7]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        const start = feed.run(2).offsets;
        const startTime = feed.time;
        const end = feed.run(1).offsets;
        const speed = end.map((offset, k) => (offset - start[k]) / (feed.time - startTime));
        const label = `${name} ${cents} cents @ ${sr} Hz: ${speed.map((s) => s.toFixed(4)).join(' ')} waves/s`;
        for (let k = 0; k < STROBE_PARTIALS; k++) {
          if (cents === 0) {
            assert.ok(Math.abs(speed[k]) < 0.02, label);
          } else {
            assert.equal(Math.sign(speed[k]), Math.sign(cents), label);
            assert.ok(Math.abs(speed[k] - speed[0]) < 0.015 + 0.01 * Math.abs(speed[0]), label);
          }
        }
      }
    }
  }
});

// Close to pitch, one cent off moves the waves PERIODS_PER_CENT waves a second whatever the note:
// both the speed the report gives and the offsets' actual advance say so (a tenth of a cent creeps).
test('close to pitch the waves move PERIODS_PER_CENT waves a second for each cent off', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const cents of [-1, -0.3, 0.1, 0.5, 1]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        const before = feed.run(2);
        const startTime = feed.time;
        let rateSum = 0;
        let reports = 0;
        const after = feed.run(1, (report) => {
          rateSum += report.rates[0];
          reports++;
        });
        const expected = cents * PERIODS_PER_CENT;
        const tolerance = 0.003 + 0.015 * Math.abs(expected);
        const rate = rateSum / reports;
        const advance = (after.offsets[0] - before.offsets[0]) / (feed.time - startTime);
        assert.ok(Math.abs(rate - expected) <= tolerance, `${name} ${cents} cents @ ${sr} Hz: rate ${rate}`);
        assert.ok(Math.abs(advance - expected) <= tolerance, `${name} ${cents} cents @ ${sr} Hz: ${advance} waves/s`);
      }
    }
  }
});

// Further off, the speed levels out at MAX_PERIODS waves a second and never passes it, so a fast
// drift never strobes backwards on screen; it still grows with the distance from the target.
test('far from pitch the waves level out at MAX_PERIODS a second and never pass it', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const sign of [1, -1]) {
        let previous = 0;
        for (const cents of [2, 7, 20, 40, 60]) {
          const label = `${name} ${sign * cents} cents @ ${sr} Hz`;
          const feed = new Feed(analyser(sr, target), tone(shifted(target, sign * cents), sr));
          const before = feed.run(2);
          const startTime = feed.time;
          let fastest = 0;
          const after = feed.run(1, (report) => {
            for (const rate of report.rates) fastest = Math.max(fastest, Math.abs(rate));
          });
          assert.ok(fastest <= MAX_PERIODS, `${label}: ${fastest} waves/s`);
          const rate = after.rates[0];
          assert.equal(Math.sign(rate), sign, label);
          assert.ok(Math.abs(rate) > previous, `${label}: ${rate} is not faster than ${previous}`);
          previous = Math.abs(rate);
          const advance = (after.offsets[0] - before.offsets[0]) / (feed.time - startTime);
          assert.ok(Math.abs(advance) <= MAX_PERIODS + 0.005, `${label}: ${advance} waves/s`);
          if (cents >= 40) assert.ok(Math.abs(rate) > MAX_PERIODS - 0.01, `${label}: ${rate}`);
          if (cents === 2) assert.ok(Math.abs(rate) > 1.8 && Math.abs(rate) < 2, `${label}: ${rate}`);
        }
      }
    }
  }
});

// The display glides each lane on at its reported speed between reports, so every lane's position
// must really advance at that speed, slow or fast, near the target or at the filters' edge.
test('every lane advances at the speed the report gives', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const cents of [-60, -7, -0.5, 0, 0.3, 2, 20, 60]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        const before = feed.run(2);
        const startTime = feed.time;
        const rateSums = zeros();
        let reports = 0;
        const after = feed.run(1, (report) => {
          report.rates.forEach((rate, k) => (rateSums[k] += rate));
          reports++;
        });
        for (let k = 0; k < STROBE_PARTIALS; k++) {
          const rate = rateSums[k] / reports;
          const advance = (after.offsets[k] - before.offsets[k]) / (feed.time - startTime);
          assert.ok(
            Math.abs(advance - rate) <= 0.015 + 0.01 * Math.abs(rate),
            `${name} ${cents} cents @ ${sr} Hz, lane ${k}: moved ${advance} waves/s, reported ${rate}`,
          );
        }
      }
    }
  }
});

// A real string's upper partials run a little sharp: the upper lanes move a little faster, as on a
// mechanical strobe, but the reading stays with the fundamental instead of being pulled up.
test('a string with sharp upper partials speeds up the upper lanes but the reading follows the fundamental', () => {
  const B = 0.0005; // inharmonicity: partial k sits at k·f·√(1 + B·k²)
  const fundamentalCents = 1200 * Math.log2(Math.sqrt(1 + B));
  for (const sr of RATES) {
    for (const [name, target] of [
      ['E1', E1],
      ['D4', D4],
    ]) {
      const freqs = [1, 2, 3, 4].map((k) => k * target * Math.sqrt(1 + B * k * k));
      const feed = new Feed(analyser(sr, target), tone(target, sr, [0.4, 0.3, 0.2, 0.12], freqs));
      const before = feed.run(2.5);
      const startTime = feed.time;
      const { worst, bands } = readingError(feed, 1, fundamentalCents);
      const speed = feed.strobe.report().offsets.map((offset, k) => (offset - before.offsets[k]) / (feed.time - startTime));
      const label = `${name} @ ${sr} Hz: ${speed.map((s) => s.toFixed(3)).join(' ')} waves/s`;
      for (let k = 1; k < STROBE_PARTIALS; k++) assert.ok(speed[k] > speed[k - 1] + 0.3, label);
      assert.ok(Math.abs(speed[0] - fundamentalCents) < 0.02, label);
      assert.deepEqual(bands, [0], label);
      assert.ok(worst < 0.05, `${name} @ ${sr} Hz read up to ${worst} cents from the fundamental`);
    }
  }
});

// Digital silence is no note: nothing heard, no reading, every lane dark and still.
test('silence gives no signal, no reading and dark, still lanes', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      const strobe = analyser(sr, target);
      let heard = false;
      new Feed(strobe, () => 0).run(2, (report) => {
        if (report.signal || report.cents !== null || report.moving.some(Boolean)) heard = true;
      });
      assert.equal(heard, false, `${name} @ ${sr} Hz`);
      assert.deepEqual(strobe.report(), {
        target,
        listening: true,
        signal: false,
        cents: null,
        band: null,
        broke: false,
        confirmed: false,
        level: 0,
        offsets: zeros(),
        rates: zeros(),
        levels: zeros(),
        moving: stills(),
      });
    }
  }
});

// ABS_GATE is about −74 dBFS: a tone at −80 dBFS is silence (no signal, no reading, the waves never
// move); one at −68 dBFS is heard and read as exactly as a loud one.
test('a tone under the −74 dBFS gate is silence, one above it reads', () => {
  const peak = (dbfs) => 10 ** (dbfs / 20);
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      const faint = analyser(sr, target);
      let heard = false;
      new Feed(faint, tone(shifted(target, 2), sr, [peak(-80)])).run(1.5, (report) => {
        if (report.signal || report.cents !== null || report.moving.some(Boolean)) heard = true;
      });
      assert.equal(heard, false, `${name} at −80 dBFS @ ${sr} Hz`);
      assert.deepEqual(faint.report().offsets, zeros());
      assert.ok(faint.report().level < ABS_GATE);

      const quiet = analyser(sr, target);
      const feed = new Feed(quiet, tone(shifted(target, 2), sr, [peak(-68)]));
      feed.run(1.5);
      const { worst } = readingError(feed, 0.5, 2);
      assert.ok(worst < 0.05, `${name} at −68 dBFS @ ${sr} Hz read up to ${worst} cents off`);
      assert.equal(quiet.report().signal, true);
    }
  }
});

// REL_GATE: a band under 8% of the strongest (−22 dB) is noise, so its lane stays still though it
// still shows how bright it is; at 12% it moves with the others.
test('a partial under 8% of the strongest leaves its lane still; at 12% it moves', () => {
  assert.ok(REL_GATE > 0.05 && REL_GATE < 0.12);
  for (const sr of RATES) {
    for (const [share, moves] of [
      [0.05, false],
      [0.12, true],
    ]) {
      const strobe = analyser(sr, D4);
      const feed = new Feed(strobe, tone(shifted(D4, 2), sr, [0.5, 0.5 * share]));
      feed.run(0.5);
      let wrong = 0;
      feed.run(1, (report) => {
        if (report.moving[1] !== moves || !report.moving[0]) wrong++;
      });
      assert.equal(wrong, 0, `second partial at ${share * 100}% @ ${sr} Hz`);
      assert.ok(Math.abs(strobe.report().levels[1] - share) < 0.005, `brightness ${strobe.report().levels[1]}`);
    }
  }
});

// Each lane is as bright as its partial is strong, against the strongest band, which shows 1.
test('each lane is as bright as its partial against the strongest', () => {
  const amps = [0.15, 0.5, 0.3, 0.2];
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      const strobe = analyser(sr, target);
      new Feed(strobe, tone(shifted(target, -1), sr, amps)).run(1.5);
      const { levels } = strobe.report();
      assert.equal(Math.max(...levels), 1, `${name} @ ${sr} Hz`);
      levels.forEach((level, k) => {
        assert.ok(Math.abs(level - amps[k] / 0.5) < 0.01, `${name} @ ${sr} Hz: lane ${k} at ${level}`);
      });
    }
  }
});

// The reading follows the lowest partial that is clearly there: where a phone's microphone loses a
// bass's fundamental, the octave band gives it, still to a tenth of a cent, and the fundamental's
// lane stays still.
test('a missing fundamental is read from the octave band', () => {
  for (const sr of RATES) {
    for (const [name, target, tolerance] of [
      ['E1', E1, 0.1],
      ['D4', D4, 0.05],
    ]) {
      for (const cents of [-3.3, 0.6]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr, [0, 0.5, 0.3, 0.2]));
        feed.run(2);
        const { worst, bands } = readingError(feed, 1, cents);
        assert.deepEqual(bands, [1], `${name} ${cents} cents @ ${sr} Hz`);
        assert.ok(worst < tolerance, `${name} ${cents} cents @ ${sr} Hz read up to ${worst} cents off`);
        assert.equal(feed.strobe.report().moving[0], false);
      }
    }
  }
});

// The reading's band is the lowest one at least a quarter as bright as the strongest: a fundamental at
// 15% of the octave moves its lane (it is over the 8% gate) but the octave gives the reading; at 40%
// the fundamental gives it; with the two lowest partials gone, the third does.
test('the reading comes from the lowest band at least a quarter as bright as the strongest', () => {
  for (const sr of RATES) {
    for (const [amps, band, fundamentalMoves] of [
      [[0.075, 0.5, 0.3, 0.2], 1, true],
      [[0.2, 0.5, 0.3, 0.2], 0, true],
      [[0, 0, 0.5, 0.2], 2, false],
    ]) {
      const feed = new Feed(analyser(sr, D4), tone(shifted(D4, -3.3), sr, amps));
      feed.run(1.5);
      const { worst, bands } = readingError(feed, 1, -3.3);
      assert.deepEqual(bands, [band], `partials ${amps} @ ${sr} Hz`);
      assert.ok(worst < 0.05, `partials ${amps} @ ${sr} Hz read up to ${worst} cents off`);
      assert.equal(feed.strobe.report().moving[0], fundamentalMoves, `partials ${amps} @ ${sr} Hz`);
    }
  }
});

// A tone a semitone to a tritone from the target is another note: it never reads as in tune.
test('a tone a semitone to a tritone from the target never reads as in tune', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const semitones of [-3, -2, -1, 1, 2, 3, 6]) {
        const feed = new Feed(analyser(sr, target), tone(target * 2 ** (semitones / 12), sr));
        let closest = Infinity;
        feed.run(2.5, (report) => {
          if (report.cents !== null) closest = Math.min(closest, Math.abs(report.cents));
        });
        assert.ok(closest > 50, `${name} ${semitones} semitones @ ${sr} Hz read ${closest} cents`);
      }
    }
  }
});

// Seeded white noise 22 dB under the tone (about −31 dBFS rms) moves the reading by well under half a
// cent.
test('a tone in moderate white noise still reads within half a cent', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const [cents, seed] of [
        [-5, 3],
        [0.7, 8],
      ]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr), { noise: 0.05, seed });
        feed.run(1.5);
        const { worst } = readingError(feed, 1.5, cents);
        assert.ok(worst < 0.5, `${name} ${cents} cents in noise @ ${sr} Hz read up to ${worst} cents off`);
      }
    }
  }
});

// The reading is the median of the last 25 segments of 10 ms. A system that now and then drops or
// repeats a block of audio makes the input jump (here 128 or 480 samples, forward or back, every
// 0.3–1 s): the jump passes through the filters in a few segments and the median leaves them out, so
// once settled the reading stays within 0.01 cent.
test('dropped and repeated blocks of audio do not move the reading', () => {
  for (const sr of RATES) {
    for (const [name, target] of [
      ['D4', D4],
      ['E7', E7],
    ]) {
      for (const [cents, seed] of [
        [-12.5, 11],
        [0, 12],
        [0.4, 13],
        [3, 14],
      ]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        const pick = random(seed);
        let next = 0.3 + 0.7 * pick();
        let jumps = 0;
        let worst = 0;
        feed.run(6, (report, time) => {
          if (time >= 1) worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - cents));
          if (time >= next) {
            feed.index += (pick() < 0.5 ? -1 : 1) * (pick() < 0.5 ? 128 : 480);
            jumps++;
            next = time + 0.3 + 0.7 * pick();
          }
        });
        assert.ok(jumps >= 6, `only ${jumps} jumps`);
        assert.ok(worst < 0.01, `${name} ${cents} cents @ ${sr} Hz with ${jumps} jumps read up to ${worst} cents off`);
      }
    }
  }
});

// At a low note the filters are narrow and would carry a jump for about 35 periods (a second at
// B0), far longer than the median can leave out: 20 to 60 cents off for most of a second. The jump
// is repaired instead, and the reading stays within a twentieth of a cent right through it.
test('a dropped or repeated block at a low note is repaired: B0 and E1 read right through it', () => {
  for (const sr of RATES) {
    for (const [name, target, cents] of [
      ['B0', B0, 0.4],
      ['E1', E1, -12.5],
    ]) {
      for (const jump of [128, -128, 480]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        feed.run(2);
        const before = readingError(feed, 0.5, cents).worst;
        feed.index += jump;
        const after = readingError(feed, 1.5, cents).worst;
        assert.ok(before < 0.05, `${name} @ ${sr} Hz read ${before} cents off before the jump`);
        assert.ok(after < 0.05, `${name} jump of ${jump} @ ${sr} Hz read up to ${after} cents off after it`);
      }
    }
  }
});

// Blocks are often dropped a few at a time. A jump that comes while the last one is still being
// repaired is lined up with the input from before the first, so a burst is repaired as one.
test('a burst of dropped and repeated blocks at a low note is repaired as one', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['B0', B0],
    ['E1', E1],
  ]) {
    const period = sr / target;
    for (const gap of [0.3, 2]) {
      for (const jumps of [
        [128, 128],
        [480, -128, 128],
      ]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, 0.4), sr));
        feed.run(2.5);
        const start = feed.fed;
        let next = 0;
        let worst = 0;
        feed.run(1.5, (report) => {
          worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - 0.4));
          if (next < jumps.length && feed.fed - start >= next * gap * period) feed.index += jumps[next++];
        });
        assert.equal(next, jumps.length);
        assert.ok(worst < 0.05, `${name}: jumps ${jumps} ${gap} periods apart read up to ${worst} cents off`);
      }
    }
  }
});

// The jumps of the test above at low notes, where each one needs repairing: once the note has
// settled the reading stays within a twentieth of a cent.
test('dropped and repeated blocks at low notes do not move the reading either', () => {
  for (const [name, target, sr, cents, seed] of [
    ['B0', B0, 48000, 0.4, 13],
    ['E1', E1, 44100, -12.5, 11],
    ['A1', note(33), 48000, 3, 14],
  ]) {
    const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
    const pick = random(seed);
    let next = 0.3 + 0.7 * pick();
    let jumps = 0;
    let worst = 0;
    feed.run(7, (report, time) => {
      if (time >= 2) worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - cents));
      if (time >= next) {
        feed.index += (pick() < 0.5 ? -1 : 1) * (pick() < 0.5 ? 128 : 480);
        jumps++;
        next = time + 0.3 + 0.7 * pick();
      }
    });
    assert.ok(jumps >= 8, `only ${jumps} jumps`);
    assert.ok(worst < 0.05, `${name} @ ${sr} Hz with ${jumps} jumps read up to ${worst} cents off`);
  }
});

// In noise the waveforms line up less exactly, but a jump is still repaired: the reading stays as
// close as noise lets it be without a jump.
test('a jump in a noisy tone at a low note is still repaired', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['B0', B0],
    ['E1', E1],
  ]) {
    for (const [cents, seed, jump] of [
      [-5, 3, 128],
      [0.7, 8, -480],
    ]) {
      const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr), { noise: 0.05, seed });
      feed.run(2.5);
      feed.index += jump;
      const { worst } = readingError(feed, 2, cents);
      assert.ok(worst < 0.5, `${name} ${cents} cents in noise, jump of ${jump}: read up to ${worst} cents off`);
    }
  }
});

// The jump detector compares the input with itself one and two periods back, which cancels a note's
// being off the target: a note 60 cents off (nearly as far as the meter keeps a target) shows its
// jumps as clearly, and they are repaired as well.
test('a jump in a note 60 cents off the target is repaired too', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['B0', B0],
    ['E1', E1],
  ]) {
    for (const cents of [-60, 60]) {
      const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
      feed.run(2.5);
      feed.index += 128;
      const { worst } = readingError(feed, 1.5, cents);
      assert.ok(worst < 0.05, `${name} ${cents} cents: read up to ${worst} cents off after a jump`);
    }
  }
});

// The repairs happen at the same sample whatever the blocks: audio with a jump and a burst of two in
// it, passed whole, sample by sample or in ragged blocks, gives exactly what 128-sample blocks give.
// D3's period is shorter than the 512 samples looked at for jumps at a time, E1's is longer.
test('any block length gives the same result as 128-sample blocks when jumps are repaired', () => {
  const lengths = [0, 1, 7, 16, 100, 333, 0, 17, 129, 512, 1, 15, 2048, 513];
  const sr = 48000;
  for (const [name, target] of [
    ['E1', E1],
    ['D3', note(50)],
  ]) {
    const source = tone(shifted(target, 2.2), sr);
    const jumps = new Map([
      [Math.round(1.2 * sr), 480],
      [Math.round(1.8 * sr), -128],
      [Math.round(1.8 * sr) + 700, 165],
    ]);
    const samples = new Float32Array(2.6 * sr);
    for (let n = 0, index = 0; n < samples.length; n++) {
      index += jumps.get(n) ?? 0;
      samples[n] = source(index++);
    }
    const byBlocks = analyser(sr, target);
    for (let i = 0; i < samples.length; i += BLOCK) byBlocks.process(samples.subarray(i, i + BLOCK));
    const whole = analyser(sr, target);
    whole.process(samples);
    const bySample = analyser(sr, target);
    for (let i = 0; i < samples.length; i++) bySample.process(samples.subarray(i, i + 1));
    const ragged = analyser(sr, target);
    for (let i = 0, j = 0; i < samples.length; j++) {
      const length = Math.min(lengths[j % lengths.length], samples.length - i);
      ragged.process(samples.subarray(i, i + length));
      i += length;
    }
    const expected = byBlocks.report();
    assert.ok(Math.abs(expected.cents - 2.2) < 0.05, `${name}: ${expected.cents}`);
    assert.deepEqual(whole.report(), expected, `${name} whole`);
    assert.deepEqual(bySample.report(), expected, `${name} sample by sample`);
    assert.deepEqual(ragged.report(), expected, `${name} ragged`);
  }
});

// The detector learns how closely the note repeats itself from what it hears, so a note that starts
// after its target is set, and 40 cents off it, has its jumps repaired like any other.
test('a note that starts well off the target after silence still has its jumps repaired', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['B0', B0],
    ['E1', E1],
  ]) {
    for (const cents of [-40, 40]) {
      const start = Math.round(0.5 * sr);
      const source = tone(shifted(target, cents), sr);
      const feed = new Feed(analyser(sr, target), (n) => (n < start ? 0 : source(n)));
      feed.run(3);
      feed.index += 128;
      const { worst } = readingError(feed, 1.5, cents);
      assert.ok(worst < 0.05, `${name} ${cents} cents: read up to ${worst} cents off after a jump`);
    }
  }
});

// Jumps a few periods apart, each found once the burst of the one before has passed: that burst is
// not taken for the note's usual level (which would hide the next jump), and the note is checked
// against how it repeated itself before the first. The jumps fall inside blocks, where they come.
test('jumps a few periods apart at a low note are repaired one after another', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['B0', B0],
    ['A2', note(45)],
  ]) {
    const period = sr / target;
    for (const gap of [2.6, 3.2, 4]) {
      for (const jumps of [
        [480, -128, 128],
        [128, -480, 480],
      ]) {
        const at = jumps.map((_, i) => Math.round(2 * sr) + 37 + i * Math.round(gap * period));
        const steady = tone(shifted(target, 0.4), sr);
        const feed = new Feed(analyser(sr, target), (n) =>
          steady(n + jumps.reduce((sum, jump, i) => (n >= at[i] ? sum + jump : sum), 0)),
        );
        feed.run(2);
        const { worst } = readingError(feed, 2, 0.4);
        assert.ok(worst < 0.05, `${name}: jumps ${jumps} ${gap} periods apart read up to ${worst} cents off`);
      }
    }
  }
});

// A note that changes pitch at once is a new note, not a jump: lining it up with the old one would
// hold the reading at the old pitch. Its burst is let go, and the reading comes within a cent of the
// new pitch as soon as it would with no repair at all.
test('a sudden change of pitch at a low note is followed, not repaired away', () => {
  const sr = 48000;
  for (const [name, target, within] of [
    ['E1', E1, 0.4],
    ['A2', note(45), 0.25],
  ]) {
    for (const cents of [-25, 40]) {
      const at = Math.round(3 * sr);
      const to = 0.3 + cents;
      const feed = new Feed(analyser(sr, target), stepTone(shifted(target, 0.3), shifted(target, to), at, sr));
      feed.run(3);
      let settled = Infinity;
      feed.run(1.5, (report, time) => {
        if (report.cents === null || Math.abs(report.cents - to) > 1) settled = Infinity;
        else if (settled === Infinity) settled = time - at / sr;
      });
      assert.ok(settled <= within, `${name} ${cents} cents: within a cent for good ${settled} s after the change`);
    }
  }
});

// One dropped or repeated block at B0, E1 or A1, sharp or flat of the target: the jump is repaired
// before the filters can carry it, so the reading moves by under a tenth of a cent and still comes
// from the fundamental's band. Unrepaired, a quarter second's median read 15 to 60 cents off for
// half a second.
test('a dropped or repeated block at a low note moves the reading by under a tenth of a cent', () => {
  for (const sr of RATES) {
    for (const [name, target] of [
      ['B0', B0],
      ['E1', E1],
      ['A1', A1],
    ]) {
      for (const cents of [-3, 0.4]) {
        for (const jump of [128, -128, 480, -480]) {
          const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
          feed.run(3);
          feed.index += jump;
          const { worst, bands } = readingError(feed, 2, cents);
          const label = `${name} ${cents} cents @ ${sr} Hz, ${jump} samples`;
          assert.ok(worst < 0.1, `${label}: read up to ${worst} cents off`);
          assert.deepEqual(bands, [0], label);
        }
      }
    }
  }
});

// Blocks dropped and repeated every 0.3–1 s for several seconds: each jump is repaired, so a low
// note's reading stays within a cent at A1 and a fifth of a cent from E2 up (in fact within a
// hundredth or so).
test('blocks dropped and repeated every 0.3–1 s keep a low note within a cent at A1, a fifth of a cent from E2', () => {
  for (const sr of RATES) {
    for (const [name, target, tolerance] of [
      ['A1', A1, 1],
      ['E2', E2, 0.2],
      ['A2', A2, 0.1],
    ]) {
      for (const [cents, seed] of [
        [-12.5, 11],
        [0, 12],
        [0.4, 13],
        [3, 14],
      ]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        const pick = random(seed);
        let next = 0.3 + 0.7 * pick();
        let jumps = 0;
        let worst = 0;
        feed.run(9, (report, time) => {
          if (time >= 3) worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - cents));
          if (time >= next) {
            feed.index += (pick() < 0.5 ? -1 : 1) * (pick() < 0.5 ? 128 : 480);
            jumps++;
            next = time + 0.3 + 0.7 * pick();
          }
        });
        assert.ok(jumps >= 12, `only ${jumps} jumps`);
        assert.ok(worst < tolerance, `${name} ${cents} cents @ ${sr} Hz with ${jumps} jumps read up to ${worst} cents off`);
      }
    }
  }
});

// Jumps every 0.3–1 s for 8 s at B0, E1 and A1, where the fundamental's filter would carry each one
// for 0.4 to 0.7 s: each is repaired, and the reading stays within a cent and a half at B0, half a
// cent at E1 and a quarter at A1 (in fact within a hundredth or so). The median alone read 20 to 50
// cents off.
test('a storm of dropped and repeated blocks keeps the reading of B0, E1 and A1 within a cent or so', () => {
  for (const sr of RATES) {
    for (const [name, target, limit] of [
      ['B0', B0, 1.5],
      ['E1', E1, 0.5],
      ['A1', A1, 0.25],
    ]) {
      for (const [cents, seed] of [
        [0.3, 21],
        [-2, 22],
        [4, 23],
      ]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, cents), sr));
        const pick = random(seed);
        let next = 0.3 + 0.7 * pick();
        let jumps = 0;
        let worst = 0;
        feed.run(8, (report, time) => {
          if (time >= 3) worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - cents));
          if (time >= next) {
            feed.index += (pick() < 0.5 ? -1 : 1) * (pick() < 0.5 ? 128 : 480);
            jumps++;
            next = time + 0.3 + 0.7 * pick();
          }
        });
        assert.ok(jumps >= 8, `only ${jumps} jumps`);
        assert.ok(worst < limit, `${name} ${cents} cents @ ${sr} Hz with ${jumps} jumps read up to ${worst} cents off`);
      }
    }
  }
});

// Repairs through a storm must not hide a real change: when the note moves 20 cents in the middle of
// one, the reading shows it within 3 s.
test('a change of pitch in a storm of jumps still shows in the reading', () => {
  for (const sr of RATES) {
    for (const [name, target] of [
      ['B0', B0],
      ['E1', E1],
      ['A1', A1],
    ]) {
      const at = Math.round(4 * sr);
      const feed = new Feed(analyser(sr, target), stepTone(shifted(target, 0.3), shifted(target, 20.3), at, sr));
      const pick = random(31);
      let next = 0.3 + 0.7 * pick();
      let worst = 0;
      feed.run(8, (report, time) => {
        if (time >= 7) worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - 20.3));
        if (time >= next) {
          feed.index += (pick() < 0.5 ? -1 : 1) * (pick() < 0.5 ? 128 : 480);
          next = time + 0.3 + 0.7 * pick();
        }
      });
      assert.ok(worst < 2, `${name} @ ${sr} Hz: ${worst} cents off the new pitch 3 s after the change`);
    }
  }
});

// A change of pitch at B0 and E1 (+2 to +5 cents, without a click) is no jump: the reading shows it
// as quickly as the median always did, in full within 0.65 s at B0 and 0.55 s at E1. Had it been
// taken for a jump and held, the reading would have stayed at +2 for a second or more.
test('a change of pitch at B0 and E1 shows in the reading as quickly as before', () => {
  for (const sr of RATES) {
    for (const [name, target, within] of [
      ['B0', B0, 0.65],
      ['E1', E1, 0.55],
    ]) {
      const at = Math.round(3 * sr);
      const feed = new Feed(analyser(sr, target), stepTone(shifted(target, 2), shifted(target, 5), at, sr));
      feed.run(3);
      let last = 0;
      feed.run(1.5, (report) => {
        if (report.cents === null || Math.abs(report.cents - 5) > 0.05) last = (feed.fed - at) / sr;
      });
      assert.ok(last <= within, `${name} @ ${sr} Hz: still off the new pitch ${last} s after the change`);
    }
  }
});

// A system that falls behind often drops two blocks a little apart. The second jump comes while the
// first is still being repaired, and both are lined up with the input from before the first: at B0,
// E1 and E2 the reading stays within a tenth of a cent (in fact about a hundredth).
test('two blocks dropped 20–60 ms apart at B0, E1 and E2 move the reading by under a tenth of a cent', () => {
  for (const sr of RATES) {
    for (const [name, target] of [
      ['B0', B0],
      ['E1', E1],
      ['E2', E2],
    ]) {
      for (const gap of [0.02, 0.04, 0.06]) {
        const feed = new Feed(analyser(sr, target), tone(shifted(target, 0.4), sr));
        feed.run(2.5);
        feed.index += BLOCK;
        const first = feed.fed;
        let second = false;
        let worst = 0;
        feed.run(2, (report) => {
          worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - 0.4));
          if (!second && feed.fed - first >= gap * sr) {
            feed.index += BLOCK;
            second = true;
          }
        });
        assert.ok(second);
        assert.ok(worst < 0.1, `${name} @ ${sr} Hz, blocks dropped ${gap * 1000} ms apart: read up to ${worst} cents off`);
      }
    }
  }
});

// A low string plucked again while it still rings (every 1.5 s, each pluck with new phases and a new
// balance of partials) makes a burst that is no jump: its repair is given up, and the bands' filters
// carry the pluck for most of a second, tens of cents off at B0. Since the note kept its pitch, the
// reading holds what it read before the pluck while the fundamental's filter settles, and from half a
// second after each pluck it stays within a fifth of a cent.
test('a low string plucked again every 1.5 s reads within a fifth of a cent from half a second after each pluck', () => {
  for (const sr of RATES) {
    for (const [name, target, seed] of [
      ['B0', B0, 3],
      ['E1', E1, 4],
      ['A1', A1, 5],
    ]) {
      const times = [0.5, 2, 3.5, 5, 6.5];
      const plucks = times.map((t) => ({ at: Math.round(t * sr), hz: shifted(target, 0.4) }));
      const feed = new Feed(analyser(sr, target), plucked(sr, plucks, seed));
      let worst = 0;
      feed.run(8, (report, time) => {
        const since = time - Math.max(...times.filter((t) => t <= time));
        if (time > times[1] && since >= 0.5) {
          worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - 0.4));
        }
      });
      assert.ok(worst < 0.2, `${name} @ ${sr} Hz: read up to ${worst} cents off from half a second after a pluck`);
    }
  }
});

// Plucked over and over (every 0.2–0.3 s), a string would keep its bands holding for as long as the
// plucks go on, and a change of pitch too small to be told from a pluck (4 cents here) would never
// show. So a run of such give-ups holds the reading for two hold lengths at most (each 2.5 settle
// times of the band's filter) from its first pluck. Up to that cap, with no change the reading stays
// within a quarter of a cent of the note through the whole run, and with a change of 4 cents it leaves
// the old pitch (moves half-way to the new one or more) before the cap, and comes within a cent of the
// new one, to stay there for a tenth of a second at least (not just passing through), within two holds
// and a quarter second of the change, the plucks before the change leaving it within a quarter of a
// cent. From the cap on the reading follows its segments, which swing with every pluck at a low note.
test('plucks every 0.2–0.3 s are held up to the cap, and a change of pitch among them shows before it', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['B0', B0],
    ['E1', E1],
    ['A1', A1],
    ['E2', E2],
  ]) {
    const hold = 2.5 / (CUTOFF * target); // seconds the fundamental's band holds after a give-up
    const cap = 2.5 + 2 * hold; // two holds from the run's first pluck
    for (const cents of [0, 4]) {
      const pick = random(7);
      const plucks = [{ at: Math.round(0.3 * sr), hz: shifted(target, 0.4) }];
      let change = 0; // the time of the first pluck at the new pitch
      for (let t = 2.5; t < 8; t += 0.2 + 0.1 * pick()) {
        if (t >= 3 && !change) change = t;
        plucks.push({ at: Math.round(t * sr), hz: shifted(target, change ? 0.4 + cents : 0.4) });
      }
      const feed = new Feed(analyser(sr, target), plucked(sr, plucks, 3));
      let before = 0;
      let after = 0;
      let shown = Infinity;
      let within = Infinity; // from the change to the start of the first tenth of a second within a cent
      let near = Infinity; // where the reading's latest stretch within a cent of the new pitch began
      feed.run(change + 2 * hold + 0.35, (report, time) => {
        const off = report.cents === null ? Infinity : Math.abs(report.cents - 0.4);
        if (time >= 2.5 && time < change) before = Math.max(before, off);
        else if (time >= change && time < cap - 0.02) after = Math.max(after, off);
        if (time >= change) {
          if (shown === Infinity && report.cents !== null && report.cents >= 2.4) shown = time;
          if (report.cents === null || Math.abs(report.cents - 4.4) > 1) near = Infinity;
          else if (near === Infinity) near = time;
          if (within === Infinity && time - near >= 0.1) within = near - change;
        }
      });
      assert.ok(before < 0.25, `${name} +${cents}: read up to ${before} cents off through the plucks before the change`);
      if (cents === 0) {
        assert.ok(after < 0.25, `${name}: with no change, read up to ${after} cents off before the cap (${cap} s)`);
      } else {
        assert.ok(shown < cap, `${name}: the change at ${change} s showed at ${shown} s, the cap being at ${cap} s`);
        assert.ok(within <= 2 * hold + 0.25, `${name}: within a cent of the new pitch ${within} s after the change`);
      }
    }
  }
});

// The same run of plucks at 44.1 and 96 kHz: over the whole run of holds, from the run's first pluck
// to the cap two holds later, the reading stays within a quarter of a cent of a note whose pitch does
// not change.
test('a run of plucks every 0.2–0.3 s is held at the note for the whole run, up to the cap, at other rates', () => {
  for (const sr of [44100, 96000]) {
    for (const [name, target] of [
      ['B0', B0],
      ['E1', E1],
      ['A1', A1],
      ['E2', E2],
    ]) {
      const hold = 2.5 / (CUTOFF * target);
      const cap = 2.5 + 2 * hold;
      const pick = random(7);
      const plucks = [{ at: Math.round(0.3 * sr), hz: shifted(target, 0.4) }];
      for (let t = 2.5; t < 8; t += 0.2 + 0.1 * pick()) plucks.push({ at: Math.round(t * sr), hz: shifted(target, 0.4) });
      const feed = new Feed(analyser(sr, target), plucked(sr, plucks, 3));
      let worst = 0;
      feed.run(cap - 0.02, (report, time) => {
        if (time >= 2.5) worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - 0.4));
      });
      assert.ok(worst < 0.25, `${name} @ ${sr} Hz: read up to ${worst} cents off over the run of holds (to ${cap} s)`);
    }
  }
});

// The same run of plucks with other timings, levels and phases (seeds): plucks too close together for
// the note to be heard between them, an attack whose first milliseconds come before the burst is found,
// plucks the repair lines up rather than gives up: however they fall, the reading stays within a
// quarter of a cent of the note over the whole run of holds, up to the cap.
test('a run of plucks every 0.2–0.3 s is held at the note up to the cap, however the plucks fall', () => {
  const sr = 48000;
  for (const [name, target, seeds] of [
    ['B0', B0, [1, 2, 10, 18]],
    ['E1', E1, [1, 3, 18]],
    ['E2', E2, [8]],
  ]) {
    const hold = 2.5 / (CUTOFF * target);
    const cap = 2.5 + 2 * hold;
    for (const seed of seeds) {
      const pick = random(seed);
      const plucks = [{ at: Math.round(0.3 * sr), hz: shifted(target, 0.4) }];
      for (let t = 2.5; t < 8; t += 0.2 + 0.1 * pick()) plucks.push({ at: Math.round(t * sr), hz: shifted(target, 0.4) });
      const feed = new Feed(analyser(sr, target), plucked(sr, plucks, seed + 100));
      let worst = 0;
      feed.run(cap - 0.02, (report, time) => {
        if (time >= 2.5) worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - 0.4));
      });
      assert.ok(worst < 0.25, `${name}, seed ${seed}: read up to ${worst} cents off over the run of holds (to ${cap} s)`);
    }
  }
});

// A string damped while the peg is turned, then plucked again 0.3 s later at a new pitch (from 20 cents
// flat to in tune): whether it was silenced at once or still rang, its burst is no jump and the note
// is a new one, so no hold keeps the old pitch. The reading leaves the old pitch within a quarter
// second of the pluck and is within a cent of the new one for good by 0.7 s after it, as with no
// repair.
test('a damped string plucked again at a new pitch reads the new pitch, not the old one held', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['E1', E1],
    ['A1', A1],
  ]) {
    for (const tau of [0.03, 0.1, 0.3]) {
      const at = Math.round(2.3 * sr);
      const feed = new Feed(analyser(sr, target), damped(sr, shifted(target, -20), shifted(target, 0.3), 2 * sr, tau, at));
      feed.run(2.3);
      let old = 0;
      let settled = 0;
      feed.run(1.2, (report, time) => {
        const since = time - at / sr;
        if (report.cents !== null && Math.abs(report.cents + 20) < 1) old = since;
        if (report.cents === null || Math.abs(report.cents - 0.3) > 1) settled = since;
      });
      assert.ok(old <= 0.25, `${name}, damped in ${tau} s: showed the old pitch until ${old} s after the pluck`);
      assert.ok(settled <= 0.7, `${name}, damped in ${tau} s: within a cent of the new pitch for good ${settled} s after the pluck`);
    }
  }
});

// B0 damped in 0.1 s while the peg is turned, and plucked again 0.6 s later 20 cents away. Its
// fundamental's band paused when its input fell, its reading held; its level comes back about 0.18 s
// after the pluck, and it goes on from the segments it had, which the new note's outvote within a few
// hundredths of a second. The repair of the pluck is still being tried then, but the band leaves none
// of its new segments out for it: the note it would line up with had stopped. So the reading held
// from before the pluck is gone within 0.22 s of it, as with no repair (left out, they kept it to
// 0.24 s).
test('a band that paused before a pluck goes on with the new note as with no repair', () => {
  const sr = 48000;
  for (const from of [-20, 20]) {
    const at = Math.round(2.6 * sr);
    const feed = new Feed(analyser(sr, B0), damped(sr, shifted(B0, from), shifted(B0, 0.3), 2 * sr, 0.1, at));
    const held = feed.run(2.6).cents;
    assert.ok(held !== null && Math.abs(held - from) < 3, `from ${from} c: read ${held} before the pluck`);
    let stale = 0;
    feed.run(1, (report, time) => {
      const off = report.cents === null ? Infinity : Math.abs(report.cents - 0.3);
      if (off > 3 && Math.abs(report.cents - held) < 3) stale = time - at / sr;
    });
    assert.ok(stale <= 0.22, `from ${from} c: the reading held before the pluck showed until ${stale} s after it`);
  }
});

// A string tuned towards the target while damped and plucked again (from 30 cents sharp, or 30 flat, to
// in tune): the note changed pitch, so no hold keeps the old one. The reading is within half a cent
// of the new pitch for good as soon as with no repair, and shows the old pitch only while the burst
// passes.
test('a string retuned towards the target and plucked again reads the new pitch as soon as with no repair', () => {
  const sr = 48000;
  for (const [name, target, within] of [
    ['B0', B0, 0.9],
    ['E1', E1, 0.75],
  ]) {
    for (const from of [30.3, -29.7]) {
      const plucks = [
        { at: Math.round(0.5 * sr), hz: shifted(target, from) },
        { at: 3 * sr, hz: shifted(target, 0.3) },
      ];
      const feed = new Feed(analyser(sr, target), plucked(sr, plucks, 5));
      feed.run(3);
      let settled = 0;
      let old = 0;
      feed.run(3, (report, time) => {
        if (report.cents === null || Math.abs(report.cents - 0.3) > 0.5) settled = time - 3;
        if (time >= 3.25 && report.cents !== null && Math.abs(report.cents - from) <= 1) old += BLOCK / sr;
      });
      assert.ok(settled <= within, `${name} from ${from} cents: within half a cent for good ${settled} s after the pluck`);
      assert.ok(old <= 0.15, `${name} from ${from} cents: showed the old pitch for ${old} s after the burst`);
    }
  }
});

// Retuned, then plucked again about once a hold length (1.1 holds apart), a string makes give-ups that
// each come just after the last hold has ended: none of them may take up a hold of the old pitch.
// From the retuning on, the reading is never more than a cent off for longer than the filters take to
// carry the first pluck, and from half a second after it it is within a cent nine times in ten.
test('a string retuned and plucked again about once a hold is never held at its old pitch', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['B0', B0],
    ['E1', E1],
    ['A1', A1],
  ]) {
    const hold = 2.5 / (CUTOFF * target);
    const plucks = [{ at: Math.round(0.5 * sr), hz: shifted(target, 30.3) }];
    for (let t = 3; t < 9; t += 1.1 * hold) plucks.push({ at: Math.round(t * sr), hz: shifted(target, 0.3) });
    const feed = new Feed(analyser(sr, target), plucked(sr, plucks, 5));
    feed.run(3);
    let longest = 0;
    let start = null;
    let within = 0;
    let count = 0;
    feed.run(7, (report, time) => {
      const off = report.cents === null || Math.abs(report.cents - 0.3) > 1;
      if (!off) start = null;
      else if (start === null) start = time;
      else longest = Math.max(longest, time - start);
      if (time >= 3.5) {
        count++;
        if (!off) within++;
      }
    });
    assert.ok(longest < 0.6, `${name}: more than a cent off for ${longest} s at a time`);
    assert.ok(within / count >= 0.9, `${name}: within a cent ${within / count} of the time from 3.5 s`);
  }
});

// The lowest note the tuner offers, C0 (16.4 Hz), at 48 kHz, where a period is nearly 3,000 samples: a
// step of 20 cents shows as soon as with no repair (within half a cent for good by 1.3 s), and a
// string plucked again every 2 s is held through each pluck, within a cent of the note from 0.6 s
// after it.
// Plucked every 0.08–0.4 s and retuned at 4 s, 8 cents up or 15 down: a hold under way follows the
// note as heard (see "Holding" in the worklet), so no band keeps a reading more than a cent off the
// note still for longer than a fifth of a second (0.07 to 0.1 s here, while a repair's gap refills,
// as with no hold; a hold kept at the pitch before the retune keeps it 0.4 to 0.55 s).
test('a string retuned while it is plucked over and over is not held more than a cent off', () => {
  const sr = 48000;
  for (const [seed, from, to] of [
    [11, 0.3, 8.3],
    [13, 0.3, 8.3],
    [5, 15.3, 0.3],
    [23, 15.3, 0.3],
  ]) {
    const cents = (t) => (t < 4 ? from : to);
    const feed = new Feed(analyser(sr, E2), restruck(sr, E2, pluckTimes(seed), cents, seed));
    feed.run(3);
    const { held } = heldWrong(feed, cents, 3.5, 8, 1);
    assert.ok(held <= 0.2, `E2, ${from} to ${to} cents (seed ${seed}): a reading more than a cent off kept still for ${held} s`);
  }
});

// The same, the peg turned while the string is plucked over and over, 10 cents down or 20 cents down
// over 6 s: no hold keeps a reading more than a cent off still through the turn, for longer than
// 0.45 s (0.15 to 0.32 s here, as with no hold; held through the turn, 0.5 to 0.85 s).
test('a string whose peg is turned while it is plucked over and over is not held through the turn', () => {
  const sr = 48000;
  for (const [name, target, seed, top, bottom] of [
    ['E1', E1, 9, 0.3, -9.7],
    ['A1', A1, 3, 0.3, -9.7],
    ['A1', A1, 5, 20.3, 0.3],
  ]) {
    const cents = (t) => (t < 1 ? top : t < 7 ? top - ((top - bottom) * (t - 1)) / 6 : bottom);
    const feed = new Feed(analyser(sr, target), restruck(sr, target, pluckTimes(seed), cents, seed));
    feed.run(1.2);
    const { held } = heldWrong(feed, cents, 1.5, 8, 1);
    assert.ok(held <= 0.45, `${name}, ${top} to ${bottom} cents (seed ${seed}): a reading more than a cent off kept still for ${held} s`);
  }
});

// A peg turned 10 cents flat over 6 s at E1, the string plucked every 0.08–0.4 s: where the lag that
// matches best is the first of a period's lags, the repair looks through the period's later half
// again (the same valley comes again a period on), and the reading is more than 3 cents off for at
// most 0.9 s at a time (0.63 s here; lined up at the edge, 1.2 s).
test('a peg turned at E1 among fast plucks is followed within 3 cents', () => {
  const sr = 48000;
  const cents = (t) => (t < 1 ? 0.3 : t < 7 ? 0.3 - (10 * (t - 1)) / 6 : -9.7);
  const feed = new Feed(analyser(sr, E1), restruck(sr, E1, pluckTimes(10), cents, 10));
  feed.run(1.2);
  const { off } = heldWrong(feed, cents, 1.5, 8, 3);
  assert.ok(off <= 0.9, `the reading was more than 3 cents off for ${off} s at a time`);
});

test('C0 at 48 kHz: a step of pitch shows at once, and plucks every 2 s are held within a cent', () => {
  const sr = 48000;
  const target = note(12);
  const step = new Feed(analyser(sr, target), stepTone(shifted(target, 0.3), shifted(target, 20.3), 4 * sr, sr));
  step.run(4);
  let settled = 0;
  step.run(4, (report, time) => {
    if (report.cents === null || Math.abs(report.cents - 20.3) > 0.5) settled = time - 4;
  });
  assert.ok(settled <= 1.3, `the step: within half a cent for good ${settled} s after it`);
  const times = [0.5, 2.5, 4.5, 6.5, 8.5];
  const plucks = times.map((t) => ({ at: Math.round(t * sr), hz: shifted(target, 0.3) }));
  const feed = new Feed(analyser(sr, target), plucked(sr, plucks, 6, HARMONIC, 3));
  let worst = 0;
  feed.run(10, (report, time) => {
    const since = time - Math.max(...times.filter((t) => t <= time));
    if (time > times[1] && since >= 0.6 && since < 1.4) {
      worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - 0.3));
    }
  });
  assert.ok(worst <= 1, `plucked every 2 s: read up to ${worst} cents off from 0.6 s after a pluck`);
});

// A string plucked again 6 cents higher (the peg turned while it was damped): its burst is no jump and
// the note changed, so no hold keeps the old pitch, and the reading settles within a tenth of a cent
// of the new pitch as soon as with no repair at all (1.12 s at B0, 0.86 s at E1).
test('a low string plucked again 6 cents higher settles on the new pitch as soon as with no repair', () => {
  const sr = 48000;
  for (const [name, target, within] of [
    ['B0', B0, 1.19],
    ['E1', E1, 0.94],
  ]) {
    const feed = new Feed(analyser(sr, target), restruck(sr, target, [0, 3], (t) => (t < 3 ? 0.3 : 6.3), 9));
    feed.run(3);
    let settled = 0;
    feed.run(3, (report, time) => {
      if (report.cents === null || Math.abs(report.cents - 6.3) > 0.1) settled = time - 3;
    });
    assert.ok(settled <= within, `${name}: within a tenth of a cent for good ${settled} s after the pluck`);
  }
});

// Plucked again 2.5 cents sharp at a low note: a hold keeps the reading from before the pluck only
// while the note is heard within half a cent of it, or sharp of it by what an attack settling back
// allows, so the reading comes within a cent of the new pitch, for a tenth of a second, about as
// soon as with no hold (here 0.41 s after the pluck at B0, 0.32 at E1 and 0.25 at A1; with no hold,
// 0.66, 0.26 and 0.33), not a hold later (0.7 to 1.1 s).
test('a low string plucked again two or three cents sharp is not held at the old pitch', () => {
  const sr = 48000;
  for (const [name, target, within] of [
    ['B0', B0, 0.75],
    ['E1', E1, 0.5],
    ['A1', A1, 0.45],
  ]) {
    const plucks = [
      { at: Math.round(0.3 * sr), hz: shifted(target, 0.4) },
      { at: Math.round(2.5 * sr), hz: shifted(target, 2.9) },
    ];
    const feed = new Feed(analyser(sr, target), plucked(sr, plucks, 3));
    let near = Infinity; // where the reading's latest stretch within a cent of the new pitch began
    let reached = Infinity;
    feed.run(5, (report, time) => {
      if (time < 2.5) return;
      if (report.cents === null || Math.abs(report.cents - 2.9) > 1) near = Infinity;
      else if (near === Infinity) near = time;
      if (reached === Infinity && time - near >= 0.1) reached = near - 2.5;
    });
    assert.ok(reached <= within, `${name}: within a cent of the new pitch ${reached} s after the pluck`);
  }
});

// Plucked again every 2.5 s, each pluck starting 3 cents sharp and settling back in 0.3 s, as a hard
// attack does: a band that held the reading through each pluck would hide the attack and then lag the
// note as it settles. From half a second to a second after each pluck the reading is within 0.53 cents
// of the note's pitch, as with no repair (0.50 at E2, 0.49 at A2).
test('plucks that start sharp and settle are followed, not held at the reading before them', () => {
  const sr = 48000;
  for (const [name, target] of [
    ['E2', E2],
    ['A2', A2],
  ]) {
    const times = [0.5, 3, 5.5, 8];
    const last = (t) => Math.max(...times.filter((x) => x <= t));
    const cents = (t) => (t < times[0] ? 0.3 : 0.3 + 3 * Math.exp(-(t - last(t)) / 0.3));
    const feed = new Feed(analyser(sr, target), restruck(sr, target, times, cents, 5));
    let worst = 0;
    feed.run(10, (report, time) => {
      const since = time - last(time);
      if (time > times[1] && since >= 0.5 && since < 1) {
        worst = Math.max(worst, report.cents === null ? Infinity : Math.abs(report.cents - cents(time)));
      }
    });
    assert.ok(worst <= 0.53, `${name}: read up to ${worst} cents off from half a second to a second after a pluck`);
  }
});

// A note whose level waves 40% at 5 Hz, plucked again at 3 s at the same pitch: heard over two of its
// periods, such a note can seem a cent or two off, so a hold takes the pitch heard only where it is
// within half a cent of the reading held or of the pitch heard the time before, and the reading stays
// within half a cent of the note from 0.3 s to 2 s after the pluck (taking every clean hearing, it
// strays up to 2 cents).
test('a re-plucked note whose level swings fast is held at its own pitch', () => {
  const sr = 48000;
  for (const seed of [5, 7, 11]) {
    const ring = restruck(sr, E2, [0.5, 3], () => 0.3, seed);
    const source = (n) => (1 + 0.4 * Math.sin((2 * Math.PI * 5 * n) / sr)) * ring(n);
    const feed = new Feed(analyser(sr, E2), source);
    feed.run(3.3);
    const { worst } = readingError(feed, 1.7, 0.3);
    assert.ok(worst <= 0.5, `seed ${seed}: read up to ${worst} cents off`);
  }
});

// A reading needs ten 10 ms segments: nothing is read until a band has moved for about a tenth of a
// second, and from then on a steady tone is read without a gap.
test('no reading until a band has moved for about 0.1 s', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      const feed = new Feed(analyser(sr, target), tone(shifted(target, 3), sr, [0.3, 0.3, 0.3, 0.3]));
      const moved = Array(STROBE_PARTIALS).fill(Infinity);
      let first = null;
      let gaps = 0;
      feed.run(1, (report, time) => {
        report.moving.forEach((moving, k) => {
          if (moving) moved[k] = Math.min(moved[k], time);
        });
        if (report.cents !== null && !first) first = { time, band: report.band };
        else if (first && report.cents === null) gaps++;
      });
      assert.ok(first, `${name} @ ${sr} Hz gave no reading`);
      const wait = first.time - Math.min(...moved);
      assert.ok(wait >= 0.095 && wait <= 0.11, `${name} @ ${sr} Hz: first reading ${wait} s after a band moved`);
      assert.ok(first.time - moved[first.band] >= 0.095, `${name} @ ${sr} Hz: band ${first.band} read too soon`);
      assert.equal(gaps, 0, `${name} @ ${sr} Hz: the reading came and went`);
    }
  }
});

// After a new target each band waits one period of its filter's cutoff (8% of its partial's pitch)
// before it moves: a third of a second for E1's fundamental, a quarter of that for its fourth partial.
test('after a new target each band waits 1/cutoff seconds before it moves', () => {
  for (const sr of RATES) {
    for (const [name, target] of [
      ['E1', E1],
      ['D4', D4],
    ]) {
      const feed = new Feed(analyser(sr, target), tone(shifted(target, 3), sr, [0.3, 0.3, 0.3, 0.3]));
      const moved = Array(STROBE_PARTIALS).fill(Infinity);
      feed.run(0.6, (report, time) => {
        report.moving.forEach((moving, k) => {
          if (moving) moved[k] = Math.min(moved[k], time);
        });
      });
      for (let k = 0; k < STROBE_PARTIALS; k++) {
        const wait = 1 / (CUTOFF * (k + 1) * target);
        assert.ok(moved[k] >= wait, `${name} band ${k} @ ${sr} Hz moved at ${moved[k]} s, before ${wait} s`);
        assert.ok(moved[k] <= wait + 0.01, `${name} band ${k} @ ${sr} Hz first moved at ${moved[k]} s, not ${wait} s`);
      }
    }
  }
});

// The reading is a median over a quarter second, not an average: when the pitch moves (+2 to +5 cents,
// without a click) the reading holds +2 until about half the window has the new pitch, then shows +5
// in full within the quarter second.
test('a change of pitch shows in the reading after half the quarter-second window, in full within it', () => {
  for (const sr of RATES) {
    for (const [name, target] of [
      ['D4', D4],
      ['E7', E7],
    ]) {
      const at = Math.round(2 * sr);
      const feed = new Feed(analyser(sr, target), stepTone(shifted(target, 2), shifted(target, 5), at, sr));
      feed.run(2);
      let held = 0;
      let settled = 0;
      feed.run(0.5, (report) => {
        const since = (feed.fed - at) / sr;
        if (since <= 0.1) {
          assert.ok(Math.abs(report.cents - 2) < 0.01, `${name} @ ${sr} Hz: ${report.cents} cents ${since} s after the change`);
          held++;
        } else if (since >= 0.25) {
          assert.ok(Math.abs(report.cents - 5) < 0.01, `${name} @ ${sr} Hz: ${report.cents} cents ${since} s after the change`);
          settled++;
        }
      });
      assert.ok(held > 30 && settled > 80, `${held} reports held, ${settled} settled`);
    }
  }
});

// A reading that turns faster than the band's filter passes (passHz: 8% of the target, in the
// fundamental's Hz) is a jump in the input, not a note: it moves nothing and counts for nothing. A
// steady tone 9% off, which the filter still lets through, never moves the fundamental's lane or
// reads; one 7% off moves it and reads exactly.
test('a turn faster than the filter passes (8% of the target) moves nothing and counts for nothing', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const ratio of [1.07, 0.93]) {
        const feed = new Feed(analyser(sr, target), tone(target * ratio, sr, [0.5]));
        feed.run(1.5);
        const { worst, bands } = readingError(feed, 0.5, 1200 * Math.log2(ratio));
        assert.ok(worst < 0.05, `${name} × ${ratio} @ ${sr} Hz read up to ${worst} cents off`);
        assert.deepEqual(bands, [0]);
      }
      for (const ratio of [1.09, 0.91]) {
        const strobe = analyser(sr, target);
        let counted = false;
        new Feed(strobe, tone(target * ratio, sr, [0.5])).run(2, (report) => {
          if (report.cents !== null || report.moving[0] || report.offsets[0] !== 0) counted = true;
        });
        assert.equal(counted, false, `${name} × ${ratio} @ ${sr} Hz moved or read`);
        assert.ok(strobe.report().level > 0.1, `${name} × ${ratio} @ ${sr} Hz: the filter passes it`);
      }
    }
  }
});

// A new target starts the bands afresh: at once nothing moves or reads and the brightness is gone,
// but the waves stay where they were; once the filters settle the reading is against the new target.
test('a new target restarts the reading but leaves the waves where they were', () => {
  for (const sr of RATES) {
    const strobe = analyser(sr, D4);
    const feed = new Feed(strobe, tone(shifted(D4, 10), sr));
    const before = feed.run(1);
    assert.ok(Math.abs(before.cents - 10) < 0.05, `${before.cents}`);
    const next = shifted(D4, 20);
    strobe.setTarget(next);
    assert.deepEqual(strobe.report(), {
      target: next,
      listening: true,
      signal: false,
      cents: null,
      band: null,
      broke: false,
      confirmed: false,
      level: 0,
      offsets: before.offsets,
      rates: zeros(),
      levels: zeros(),
      moving: stills(),
    });
    const switched = feed.time;
    let firstReading = null;
    const after = feed.run(1, (report, time) => {
      if (firstReading === null && report.cents !== null) firstReading = time - switched;
    });
    assert.ok(firstReading >= 0.1 && firstReading < 0.2, `first reading ${firstReading} s after the new target`);
    assert.ok(Math.abs(after.cents + 10) < 0.05, `${after.cents} against the new target`);
  }
});

// The tuner may send the same target again: that changes nothing, and the reading goes on without a
// gap.
test('setting the same target again keeps the reading going', () => {
  for (const sr of RATES) {
    const strobe = analyser(sr, D4);
    const feed = new Feed(strobe, tone(shifted(D4, -6), sr));
    const before = feed.run(1);
    strobe.setTarget(D4);
    assert.deepEqual(strobe.report(), before);
    let gaps = 0;
    feed.run(0.5, (report) => {
      if (report.cents === null) gaps++;
      strobe.setTarget(D4, true);
    });
    assert.equal(gaps, 0);
    assert.ok(Math.abs(strobe.report().cents + 6) < 0.05);
  }
});

// Not listening (no note being played) freezes the bands: from the next block nothing moves or reads
// and the waves stay put. Listening again on the same target needs no new settling: the lanes move
// at once (E1's fundamental would otherwise wait a third of a second) and the reading is back after a
// tenth of a second.
test('listening false freezes the waves; listening again resumes at once', () => {
  for (const sr of RATES) {
    const strobe = analyser(sr, E1);
    const feed = new Feed(strobe, tone(shifted(E1, -4), sr));
    feed.run(2);
    strobe.setTarget(E1, false);
    assert.equal(strobe.report().listening, false);
    const frozen = feed.block();
    assert.equal(frozen.signal, false);
    assert.equal(frozen.cents, null);
    assert.equal(frozen.band, null);
    assert.deepEqual(frozen.moving, stills());
    assert.deepEqual(frozen.rates, zeros());
    let changed = 0;
    feed.run(0.5, (report) => {
      if (report.signal || report.cents !== null || report.offsets.some((offset, k) => offset !== frozen.offsets[k])) changed++;
    });
    assert.equal(changed, 0, 'the frozen strobe changed');

    strobe.setTarget(E1, true);
    const resumed = feed.time;
    let moving = null;
    let reading = null;
    const after = feed.run(1, (report, time) => {
      if (moving === null && report.moving[0]) moving = time - resumed;
      if (reading === null && report.cents !== null) reading = time - resumed;
    });
    assert.ok(moving <= 0.01, `@ ${sr} Hz the fundamental's lane moved ${moving} s after listening again`);
    assert.ok(reading >= 0.095 && reading <= 0.11, `@ ${sr} Hz the reading came back after ${reading} s`);
    assert.ok(Math.abs(after.cents + 4) < 0.05, `${after.cents}`);
  }
});

// No target (0, or anything that is not a pitch) stops the strobe: no reading, no motion, no
// brightness, and audio changes nothing; the waves stay where they were. A target again starts
// afresh.
test('setting no target stops the strobe and keeps the waves where they were', () => {
  for (const sr of RATES) {
    for (const off of [0, NaN]) {
      const strobe = analyser(sr, D4);
      const feed = new Feed(strobe, tone(shifted(D4, 3), sr));
      const before = feed.run(1);
      strobe.setTarget(off);
      const stopped = copied(strobe.report());
      assert.deepEqual(stopped, {
        target: 0,
        listening: false,
        signal: false,
        cents: null,
        band: null,
        broke: false,
        confirmed: false,
        level: 0,
        offsets: before.offsets,
        rates: zeros(),
        levels: zeros(),
        moving: stills(),
      });
      feed.run(0.5);
      assert.deepEqual(strobe.report(), stopped);

      strobe.setTarget(D4);
      const restarted = feed.time;
      let firstReading = null;
      const after = feed.run(1, (report, time) => {
        if (firstReading === null && report.cents !== null) firstReading = time - restarted;
      });
      assert.ok(firstReading >= 0.1, `first reading ${firstReading} s after the target came back`);
      assert.ok(Math.abs(after.cents - 3) < 0.05, `${after.cents}`);
    }
  }
});

// When the note stops dead the bands dim until they fall under the gate: well within the 1.5 s the
// tuner keeps following a note's ringing, nothing is heard, nothing is read and the waves stop for
// good.
test('after a note stops the strobe falls silent and the waves stop', () => {
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      const source = tone(shifted(target, 1.5), sr);
      let playing = true;
      const feed = new Feed(analyser(sr, target), (n) => (playing ? source(n) : 0));
      feed.run(2);
      playing = false;
      const stoppedAt = feed.time;
      let quietAfter = null;
      feed.run(1.5, (report, time) => {
        if (quietAfter === null && !report.signal && report.cents === null) quietAfter = time - stoppedAt;
      });
      assert.ok(quietAfter !== null && quietAfter < 1.5, `${name} @ ${sr} Hz still heard 1.5 s after the note stopped`);
      const quiet = copied(feed.strobe.report());
      assert.deepEqual([quiet.signal, quiet.cents, quiet.band], [false, null, null]);
      assert.deepEqual(quiet.moving, stills());
      assert.deepEqual(quiet.rates, zeros());
      let changed = 0;
      feed.run(0.5, (report) => {
        if (report.signal || report.offsets.some((offset, k) => offset !== quiet.offsets[k])) changed++;
      });
      assert.equal(changed, 0, `${name} @ ${sr} Hz woke up in silence`);
    }
  }
});

// What a note leaves behind when it stops, its bands' filters ringing down and the room's noise, must not
// read as the note: the meter holds the last number it had for a second and more. Every reading after the
// stop is still the note's, in silence and in noise above the gate (E1's filters, the narrowest, ring for
// longest: its reading may move by a few cents). The lanes dim and stop within moments, since still, bright
// waves would read as in tune, and they stay dim; the reading outlasts them.
test("when a note stops its lanes dim at once and stay dim, and every reading after is the note's", () => {
  const limits = { E1: { off: 5, dims: 0.25 }, D4: { off: 0.5, dims: 0.05 }, E7: { off: 0.5, dims: 0.02 } };
  for (const sr of RATES) {
    for (const [name, target] of TARGETS) {
      for (const [noise, seed] of [[0, 1], [0.005, 1], [0.02, 1], [0.02, 2]]) {
        const where = `${name} @ ${sr} Hz, noise ${noise}, seed ${seed}`;
        const source = tone(shifted(target, -12.3), sr);
        let playing = true;
        const feed = new Feed(analyser(sr, target), (n) => (playing ? source(n) : 0), { noise, seed });
        feed.run(2);
        assert.ok(Math.abs(feed.strobe.report().cents + 12.3) < 0.5, where);
        playing = false;
        const stopped = feed.time;
        let worst = 0;
        let dimmed = null; // the first report with every lane dim, and when it came
        let lit = 0; // reports with a lane lit after that
        feed.run(1.5, (report, time) => {
          if (report.cents !== null) worst = Math.max(worst, Math.abs(report.cents + 12.3));
          if (!report.signal) dimmed ??= { report, after: time - stopped };
          else if (dimmed) lit++;
        });
        assert.ok(worst < limits[name].off, `${where}: read ${worst.toFixed(1)} cents off after the note stopped`);
        assert.ok(dimmed?.after < limits[name].dims, `${where}: the lanes dimmed after ${dimmed?.after} s`);
        assert.deepEqual([dimmed.report.moving, dimmed.report.rates], [stills(), zeros()], where);
        assert.ok(dimmed.report.cents !== null, `${where}: the reading went with the lanes`);
        assert.equal(lit, 0, `${where}: the lanes lit up again`);
      }
    }
    // A hand damps a high string more slowly than its bands' filters ring down: its lanes go out with it all the same.
    for (const [name, target] of [['E5', note(76)], ['E7', E7]]) {
      const source = tone(shifted(target, 5), sr);
      const feed = new Feed(analyser(sr, target), (n) => source(n) * Math.min(1, 10 ** (-30 * (n / sr - 1)))); // −60 dB in 0.1 s
      feed.run(1);
      let litFor = 0;
      feed.run(1, ({ signal }, time) => {
        if (signal) litFor = time - 1;
      });
      assert.ok(litFor < 0.06, `${name} @ ${sr} Hz, damped: lit for ${litFor} s`);
    }
  }
});

// Here the fundamental falls to a fifth, with a vibrato so wide that its segments never agree, while the octave
// sounds on. Its lane stays lit for the moment in which the sound may come back, then waits as dark as noise:
// still and lit, it would look in tune. It lights again once it holds a pitch. When the note stops, every lane
// waits, and they keep their brightness: the view dims them all.
test('a lane that waits while another goes on is dark', () => {
  for (const [name, target] of [['E2', note(40)], ['A2', note(45)]]) {
    let phase = 0;
    const source = (n) => {
      const t = n / 48000;
      phase += shifted(target, t < 1 || t >= 2.5 ? 0 : 70 * Math.sin(2 * Math.PI * 6 * t)) / 48000;
      if (t >= 3.2) return 0;
      return (t < 1 ? 0.3 : 0.06) * Math.sin(2 * Math.PI * phase) + 0.2 * Math.sin((4 * Math.PI * target * n) / 48000);
    };
    const feed = new Feed(analyser(48000, target, { partials: 2 }), source);
    const paused = feed.run(1.12);
    assert.deepEqual(paused.moving, [false, true], `${name}: the lane pauses`);
    assert.ok(paused.levels[0] > 0.2, `${name}: lit at first, ${paused.levels[0]}`);
    feed.run(0.4);
    let other = 0;
    feed.run(0.98, ({ moving, levels }) => {
      if (moving[0] || levels[0] > REL_GATE || !moving[1] || levels[1] !== 1) other++;
    });
    assert.equal(other, 0, `${name}: not dark in ${other} reports`);
    const steady = feed.run(0.6);
    assert.deepEqual(steady.moving, [true, true], `${name}: it goes on`);
    assert.ok(Math.abs(steady.levels[0] - 0.3) < 0.02, `${name}: as bright as it is loud, ${steady.levels[0]}`);
    const stopped = feed.run(0.6);
    assert.deepEqual(stopped.moving, [false, false], `${name}: both wait`);
    assert.equal(Math.max(...stopped.levels), 1, `${name}: ${stopped.levels}`);
  }
});

// A moment without the note (a pick laid on the string, a full tremolo's low points) only pauses it: the
// lanes dim and stand still, the reading stays, and the waves go on from where they stopped.
test('a short gap in a note dims its lanes and keeps its reading', () => {
  for (const [name, target] of [['A2', note(45)], ['D4', D4], ['E7', E7]]) {
    const source = tone(shifted(target, 5), 48000);
    const gap = (n) => n >= 48000 && n < 1.1 * 48000;
    const feed = new Feed(analyser(48000, target), (n) => (gap(n) ? 0 : source(n)), { noise: 0.0005 });
    feed.run(1);
    const paused = [];
    feed.run(0.5, (report) => {
      assert.ok(report.cents !== null && Math.abs(report.cents - 5) < 0.5, `${name} read ${report.cents} cents`);
      if (!report.signal) paused.push(report.offsets[0]);
    });
    const seconds = (paused.length * BLOCK) / 48000;
    assert.ok(seconds > 0.04 && seconds < 0.11, `${name}: the lanes dimmed for ${seconds.toFixed(3)} s`);
    assert.equal(new Set(paused).size, 1, `${name}: the waves moved while the lanes were dim`);
    assert.deepEqual(feed.strobe.report().moving, stills().map(() => true), `${name}: every lane is back`);
  }
  const source = tone(shifted(D4, 5), 48000);
  const feed = new Feed(analyser(48000, D4), (n) => source(n) * 0.5 * (1 + Math.cos((2 * Math.PI * 6 * n) / 48000)));
  feed.run(1);
  const { worst } = readingError(feed, 2, 5);
  assert.ok(worst < 0.5, `a full tremolo read ${worst.toFixed(1)} cents off`);
});

// A note that goes on at half its level keeps its waves moving; one that goes on at a fifth pauses them.
test('a band pauses only when its input drops under a third', () => {
  for (const [name, target] of [['E1', E1], ['A1', note(33)], ['A2', note(45)], ['D4', D4], ['E7', E7]]) {
    for (const [to, pauses] of [[0.5, false], [0.2, true]]) {
      const source = tone(shifted(target, 5), 48000);
      const feed = new Feed(analyser(48000, target), (n) => source(n) * (n < 48000 ? 1 : to));
      feed.run(1);
      let still = 0;
      feed.run(0.5, (report) => {
        if (!report.moving[0]) still++;
      });
      assert.equal(still > 0, pauses, `${name} at ${to} of its level: its first lane stood still in ${still} reports`);
    }
  }
});

// A paused band holds its reading while its level may still come back: for 0.15 s, or 2/cutoff where the
// band's filter is slower than that. Then it measures afresh. When the meter says the note is over, the
// reading goes at once.
test('a paused band holds its reading for a moment, or until the note is over', () => {
  for (const sr of RATES) {
    for (const [name, target, wait] of [['E1', E1, 2 / (CUTOFF * E1)], ['D4', D4, 0.15]]) {
      const source = tone(shifted(target, 6), sr);
      const play = () => {
        const feed = new Feed(analyser(sr, target, { partials: 1 }), (n) => source(n) * (n < 2 * sr ? 1 : 0.1));
        feed.run(2);
        let paused = null;
        while (paused === null && feed.time < 2.5) if (!feed.block().moving[0]) paused = feed.time;
        assert.ok(paused !== null, `${name} @ ${sr} Hz: never paused`);
        return { feed, paused };
      };
      const { feed, paused } = play();
      let gone = null;
      feed.run(1, (report, time) => {
        if (report.cents === null) gone ??= time;
      });
      assert.ok(Math.abs(gone - paused - wait) < 0.01, `${name} @ ${sr} Hz: held for ${gone - paused} s`);
      const over = play().feed;
      assert.notEqual(over.run(wait / 2).cents, null, `${name} @ ${sr} Hz: held`);
      over.strobe.setTarget(target, false);
      assert.equal(over.block().cents, null, `${name} @ ${sr} Hz: the note is over`);
    }
  }
});

// A plucked string's hard attack can fall at once to a much quieter ring. The bands pause at the drop, find
// that level gone for good and measure the ring afresh, and the lanes light again with its reading: within
// 0.4 s, or 0.85 s at E1, whose number until then is the attack's, held.
test('a quiet ring after a loud attack is read, and lights the lanes again', () => {
  for (const [name, target, soon, off] of [['E1', E1, 0.85, 6], ['A2', note(45), 0.4, 2], ['D4', D4, 0.4, 2], ['E7', E7, 0.4, 2]]) {
    for (const ring of [0.25, 0.1, 0.02]) {
      const source = tone(shifted(target, 6), 48000);
      const feed = new Feed(analyser(48000, target), (n) => source(n) * (n < 0.6 * 48000 ? 1 : ring), { noise: 0.0005 });
      const { signal, cents, band, moving } = feed.run(0.6 + soon);
      assert.ok(signal && cents !== null && moving[band], `${name} at ${ring} of its attack: not read ${soon} s on`);
      const { worst } = readingError(feed, 1, 6);
      assert.ok(worst < off, `${name} at ${ring} of its attack read ${worst.toFixed(1)} cents off`);
    }
  }
});

// After a stop the lanes stay dim over the room's noise. A new note lights them at once, though it is only half
// as loud as the one before.
test('the next note lights the lanes at once', () => {
  for (const [name, target] of [['A2', note(45)], ['D4', D4], ['E7', E7]]) {
    const source = tone(shifted(target, 5), 48000);
    const level = (n) => (n < 48000 ? 1 : n < 1.7 * 48000 ? 0 : 0.5);
    const feed = new Feed(analyser(48000, target), (n) => source(n) * level(n), { noise: 0.02 });
    assert.equal(feed.run(1.69).signal, false, `${name}: dim over the noise`);
    let lit = null;
    feed.run(0.5, (report, time) => {
      if (report.signal) lit ??= time - 1.7;
    });
    assert.ok(lit !== null && lit < 0.05, `${name}: lit after ${lit} s`);
    assert.ok(Math.abs(feed.strobe.report().cents - 5) < 0.5, `${name}: read ${feed.strobe.report().cents}`);
  }
});

// A short, damped pluck fades faster than a band's level follows. The strobe is aimed at it once the
// detector has heard it, a tenth of a second in, and reads it all the same before it is gone.
test('a short, damped pluck is read before it is gone', () => {
  for (const [name, target] of [['D4', D4], ['A4', note(69)], ['E7', E7]]) {
    for (const seed of [1, 2, 3]) {
      const source = tone(shifted(target, 7), 48000);
      const strobe = new StrobeAnalyser(48000);
      const fading = (n) => source(n) * 10 ** ((-3 * n) / (0.25 * 48000)); // −60 dB in 0.25 s
      const feed = new Feed(strobe, fading, { noise: 0.0005, seed });
      feed.run(0.1);
      strobe.setTarget(target);
      let read = 0;
      let worst = 0;
      feed.run(1, ({ cents }) => {
        if (cents === null) return;
        read++;
        worst = Math.max(worst, Math.abs(cents - 7));
      });
      assert.ok(read > 0, `${name}, seed ${seed}: never read`);
      assert.ok(worst < 2.5, `${name}, seed ${seed}: read ${worst.toFixed(1)} cents off`);
    }
  }
});

// A plucked string starts sharp and settles. One that dies quickly keeps its reading going to the end, so
// the last number is where it settled, not where it started.
test('a quick pluck is read as it settles', () => {
  for (const [name, target] of [['A2', note(45)], ['D4', D4], ['E5', note(76)]]) {
    let phase = 0;
    const pluck = (n) => {
      phase += shifted(target, 5 + 20 * Math.exp(-n / (0.06 * 48000))) / 48000;
      return 10 ** ((-3 * n) / (0.35 * 48000)) * (0.3 * Math.sin(2 * Math.PI * phase) + 0.15 * Math.sin(4 * Math.PI * phase));
    };
    let last = null;
    new Feed(analyser(48000, target), pluck, { noise: 0.0005 }).run(1, ({ cents }) => {
      if (cents !== null) last = cents;
    });
    assert.ok(last !== null && Math.abs(last - 5) < 2.5, `${name} ended on ${last} cents`);
  }
});

// A hand stops the string, but the room rings on for about a third of a second (to 60 dB less), and at a pitch
// of its own. The waves go on with that sound; the reading stays the note's until it goes. If the sound then
// lasts, it is what there is to read.
test('in a room that rings on the reading stays the note\'s', () => {
  for (const [name, target] of [['A2', note(45)], ['D4', D4], ['E5', note(76)]]) {
    for (const [dies, rings, lasts] of [[0.3, 0.2, 0], [0.3, 0.2, 0.02], [0.35, 0.28, 0], [0.35, 0.28, 0.02]]) {
      let phase = 0;
      const ringing = (n) => {
        const t = n / 48000 - 1;
        phase += shifted(target, t < 0 ? 5 : 45) / 48000;
        const level = t < 0 ? 1 : Math.max(lasts, 0.5 * 10 ** ((-3 * t) / dies));
        return level * (0.3 * Math.sin(2 * Math.PI * phase) + 0.15 * Math.sin(4 * Math.PI * phase));
      };
      const feed = new Feed(analyser(48000, target), ringing, { noise: 0.0002 });
      feed.run(1);
      let worst = 0;
      feed.run(rings, ({ cents, signal }) => {
        assert.ok(signal, `${name}: the lanes went dim while the room rang`);
        if (cents !== null) worst = Math.max(worst, Math.abs(cents - 5));
      });
      assert.ok(worst < 0.5, `${name}: read ${worst.toFixed(1)} cents off as the room rang on`);
      const { cents } = feed.run(1 - rings);
      if (lasts) assert.ok(cents !== null && Math.abs(cents - 45) < 0.5, `${name}: what lasted read ${cents}`);
      else assert.equal(cents, null, `${name}: silent`);
    }
  }
});

// A phone's microphone hears little of a bass's fundamental, so the reading comes from the octave above.
// When the note stops, the fundamental's slow filter rings the longest and is soon the loudest: the number
// must not go over to it, here 12 cents flat of the string's other partials.
test('as a note stops, the reading keeps to its band', () => {
  for (const [name, target] of [['E1', E1], ['A1', note(33)], ['E2', note(40)]]) {
    const partials = [0.04, 0.3, 0.2, 0.1].map((amp, k) => tone((k + 1) * shifted(target, k ? 5 : -7), 48000, [amp]));
    const feed = new Feed(analyser(48000, target), (n) => (n < 1.5 * 48000 ? partials.reduce((sum, p) => sum + p(n), 0) : 0));
    const { cents, band } = feed.run(1.5);
    assert.ok(band === 1 && Math.abs(cents - 5) < 0.1, `${name}: ${cents} cents from band ${band}`);
    feed.run(1.5, (report) => {
      if (report.cents === null) return;
      assert.ok(report.band === 1 && Math.abs(report.cents - 5) < 0.5, `${name}: ${report.cents} cents from band ${report.band}`);
    });
  }
});

// A high note fades into a room about as loud as the bands' gate. Whenever that lets a band through for a
// moment, it is only noise: the lanes stay dark but for a flicker.
test('a note that fades into noise leaves the lanes dark', () => {
  for (const [name, target, noise] of [['E5', note(76), 0.002], ['E7', E7, 0.001]]) {
    for (const seed of [1, 2, 3]) {
      const ring = tone(target, 48000, [0.3, 0.15, 0.1]);
      const fades = (n) => 10 ** ((-3 * n) / 48000) * ring(n); // −60 dB in a second
      const feed = new Feed(analyser(48000, target), fades, { noise, seed });
      feed.run(1.25);
      let lit = 0;
      let reports = 0;
      feed.run(2.75, ({ signal }) => {
        reports++;
        if (signal) lit++;
      });
      assert.ok(lit < 0.1 * reports, `${name}, seed ${seed}: lit in ${lit} of ${reports} reports`);
    }
  }
});

// A reading needs segments that agree. Noise's differ, so noise above the gate moves the waves but gives
// no reading (E1's bands, the narrowest, let a rare one through); a tone 22 dB over that noise is read all
// the time, and so, from A2 up, is a singer's vibrato of 20 cents either way.
test('noise gives no reading, and a tone in it or a vibrato does', () => {
  for (const [name, target] of [['E1', E1], ['A2', note(45)], ['D4', D4], ['E7', E7]]) {
    for (const seed of [1, 2, 3]) {
      let [reports, heard, read] = [0, 0, 0];
      new Feed(analyser(48000, target), () => 0, { noise: 0.05, seed }).run(4, ({ signal, cents }) => {
        reports++;
        if (signal) heard++;
        if (cents !== null) read++;
      });
      assert.ok(heard > 0.9 * reports, `${name}: the noise is above the gate`);
      assert.ok(read <= (name === 'E1' ? 0.05 : 0) * reports, `${name}, seed ${seed}: ${read} of ${reports} reports read the noise`);
      const feed = new Feed(analyser(48000, target), tone(shifted(target, 6), 48000), { noise: 0.05, seed });
      feed.run(1);
      const { worst } = readingError(feed, 1, 6);
      assert.ok(worst < 0.5, `${name}, seed ${seed}: read ${worst.toFixed(1)} cents off in the noise`);
    }
  }
  for (const target of [note(45), D4, note(76), E7]) {
    let phase = 0;
    const vibrato = (n) => {
      phase += shifted(target, 20 * Math.sin((2 * Math.PI * 5.5 * n) / 48000)) / 48000;
      return 0.3 * Math.sin(2 * Math.PI * phase) + 0.1 * Math.sin(4 * Math.PI * phase);
    };
    const feed = new Feed(analyser(48000, target), vibrato);
    feed.run(0.5);
    const { worst } = readingError(feed, 2, 0);
    assert.ok(worst < 20, `a vibrato at ${target.toFixed(0)} Hz read ${worst} cents from its middle`);
  }
});

// A voice breaks off for a quarter of a second and goes on softer, with a vibrato too wide for a reading: its
// segments agree loosely, and that lights the lanes again.
test('a softer note with a wide vibrato lights the lanes again', () => {
  for (const [name, target] of [['A2', note(45)], ['D4', D4], ['A5', note(81)]]) {
    let phase = 0;
    const voice = (n) => {
      phase += shifted(target, 60 * Math.sin((2 * Math.PI * 5.5 * n) / 48000)) / 48000;
      const level = n < 48000 ? 1 : n < 1.25 * 48000 ? 0 : 0.3;
      return level * (0.3 * Math.sin(2 * Math.PI * phase) + 0.2 * Math.sin(4 * Math.PI * phase));
    };
    const feed = new Feed(analyser(48000, target), voice, { noise: 0.0005 });
    assert.equal(feed.run(1.24).signal, false, `${name}: dim in the gap`);
    feed.run(0.36);
    let dim = 0;
    feed.run(2, ({ signal }) => {
      if (!signal) dim++;
    });
    assert.equal(dim, 0, `${name}: the lanes were dim in ${dim} reports`);
  }
});

// The reading goes with its note. Here a note is damped and another, three semitones off, is struck so soon
// that its attack looks like the first one's level coming back; what it turns the bands by is too fast to be
// the first note, so its two lower bands measure nothing more. Once the meter says it is over, no number is
// left.
test('no reading outlasts the end of the note', () => {
  for (const sr of RATES) {
    for (const [name, target] of [['D4', D4], ['E5', note(76)], ['E7', E7]]) {
      for (const gap of [0.02, 0.05, 0.08]) {
        for (const semitones of [-3, 3]) {
          const [first, second] = [tone(shifted(target, 3), sr), tone(shifted(target, 100 * semitones), sr)];
          const starts = Math.round((0.8 + gap) * sr);
          const feed = new Feed(analyser(sr, target), (n) => (n < 0.8 * sr ? first(n) : n < starts ? 0 : 1.6 * second(n - starts)));
          feed.run(1.6);
          feed.strobe.setTarget(target, false);
          const { cents, signal } = feed.run(0.05);
          assert.deepEqual([cents, signal], [null, false], `${name} @ ${sr} Hz, ${semitones} semitones, ${gap} s apart`);
        }
      }
    }
  }
});

// Once the detector no longer hears a string, the meter takes the strobe's next number for the note's only while
// it has not broken off. A peg turned quickly loses the number for a moment (its segments disagree), but does not
// break it off. Its band pausing does (the string stopped), and so does its being held (a room that rings on).
// The first number for a note counts as broken off too: there was none to go on from.
test('the number breaks off when its band falls, not when the pitch moves fast', () => {
  for (const [name, target] of [['E1', E1], ['A2', note(45)], ['D4', D4]]) {
    let phase = 0;
    const string = (after) => (n) => {
      const t = n / 48000 - 1.5;
      const [cents, level] = t < 0 ? [-35, 1] : after(t);
      phase += shifted(target, cents) / 48000;
      return level * (0.3 * Math.sin(2 * Math.PI * phase) + 0.2 * Math.sin(4 * Math.PI * phase));
    };
    const play = (after) => {
      phase = 0;
      const feed = new Feed(analyser(48000, target), string(after), { noise: 0.0002 });
      let first = null;
      let broke = 0;
      feed.run(1.45, (report) => {
        if (report.cents !== null) first ??= report.broke;
        if (report.broke) broke++;
      });
      assert.deepEqual([first, broke], [true, 1], `${name}: the first number, and only that`);
      let lost = 0;
      let held = 0;
      broke = 0;
      const { cents } = feed.run(1.2, (report) => {
        if (report.cents === null) lost++;
        if (report.broke) broke++;
        if (report.broke && report.moving[0]) held++;
      });
      return { cents, lost, broke, held };
    };
    for (const seconds of [0.15, 0.05]) {
      const turned = play((t) => [-35 + 40 * Math.min(1, t / seconds), 1]);
      assert.ok(Math.abs(turned.cents - 5) < 0.5, `${name}: ${turned.cents} once the peg is turned`);
      assert.equal(turned.broke, 0, `${name}: a turn in ${seconds} s broke the number off in ${turned.broke} reports`);
      if (target === E1 && seconds === 0.15) assert.ok(turned.lost > 0, `${name}: too quick to read`);
    }
    const stopped = play(() => [-35, 0]);
    assert.ok(stopped.broke > 0, `${name}: stopped`);
    const rings = play((t) => [10, 0.5 * 10 ** ((-3 * t) / 0.35)]);
    assert.ok(rings.broke > 0, `${name}: the room rings on`);
    if (target === D4) assert.ok(rings.held > 0, `${name}: its lane goes on with the room, the number does not`);
  }
});

// As a note dies away, another sound may outlast it in one of its bands: a mains hum (600 Hz is 37 cents above
// D4's octave), or another string. One less than 20 cents off may be the string's own: a stiff one's octave.
test('the number breaks off when another sound takes it over', () => {
  // The other sound at the note's octave; and at its fundamental, which a phone's microphone loses.
  for (const [partials, at] of [[[1, 2], 2], [[2, 3], 1]]) {
    for (const [off, expected] of [[37, 1], [25, 1], [22, 1], [18, 0], [12, 0], [-12, 0], [-25, 1]]) {
      const source = (n) => {
        const t = n / 48000;
        const note = 10 ** (-3 * Math.max(0, t - 1)); // from 1 s on it falls 60 dB a second
        const partial = (k, cents) => Math.sin(2 * Math.PI * k * shifted(D4, cents) * t);
        return note * (0.3 * partial(partials[0], 0) + 0.2 * partial(partials[1], 0)) + 0.004 * partial(at, off);
      };
      const name = `partial ${at}, ${off} cents off`;
      const feed = new Feed(analyser(48000, D4), source, { noise: 0.0002 });
      const before = feed.run(1);
      assert.ok(before.band === partials[0] - 1 && Math.abs(before.cents) < 0.5, `${name}: the note read ${before.cents}`);
      let broke = 0;
      const { cents, band } = feed.run(2, (report) => {
        if (report.broke) broke++;
      });
      assert.ok(band === at - 1 && Math.abs(cents - off) < 0.5, `${name}: ${cents} at the end`);
      assert.equal(broke, expected, `${name}: broken off ${broke} times`);
    }
  }
});

// A string alone changes bands too. Here a low one's fundamental beats (it is two, a little apart) and dips under
// its octave at 1.5 s. Its speed then swings by some 40 cents, though its number stays; and as a peg is turned
// quickly, by 45 cents, a band's number lags behind, though its speed does not. None of it breaks the number off.
test('the number does not break off as a string\'s fundamental dips', () => {
  for (const [name, midi, beats, second, turned] of [
    ['E2 left alone', 40, 1.2, 0.8, Infinity],
    ['E2 turned as it dips', 40, 0.8, 0.7, 1.55],
    ['A1 turned before', 33, 1.5, 0.7, 1.3],
  ]) {
    let phase = 0;
    const string = (n) => {
      const t = n / 48000;
      phase += shifted(note(midi), -45 * Math.min(1, Math.max(0, (t - turned) / 0.05))) / 48000;
      const w = 2 * Math.PI * phase;
      const fundamental = Math.sin(w) - second * Math.sin(w + 2 * Math.PI * beats * (t - 1.5));
      return 0.1 * fundamental + 0.09 * Math.sin(2 * w) + 0.1 * Math.sin(3 * w) + 0.04 * Math.sin(4 * w);
    };
    const feed = new Feed(analyser(48000, note(midi)), string, { noise: 0.0002 });
    feed.run(1.2);
    const from = new Set();
    let broke = 0;
    feed.run(0.8, (report) => {
      if (report.band !== null) from.add(report.band);
      if (report.broke) broke++;
    });
    assert.deepEqual([...from].sort(), [0, 1], `${name}: the number moves to the octave's band and back`);
    assert.equal(broke, 0, `${name}: broken off in ${broke} reports`);
  }
});

// What goes on after a break may be the string: its peg was turned as two strings beat, or it was plucked again
// too softly for the detector. Then its partials move alike, and three bands that give one number, to within
// 8 cents, confirm it. Two do not, nor do bands apart from each other or without a reading.
test('three partials that give one number confirm it, unless a mains hum would', () => {
  const partial = (k, cents, t) => Math.sin(2 * Math.PI * k * shifted(D4, cents) * t);
  // A steady sound from here on; then, unless it is null, another sound after a pause of 0.4 s.
  const run = (first, second = null) => {
    const source = (n) => {
      const t = n / 48000;
      const sound = t < 1 ? first : t < 1.4 ? null : second;
      return sound ? sound.reduce((sum, [k, cents]) => sum + (0.1 / k) * partial(k, cents, t), 0) : 0;
    };
    const feed = new Feed(analyser(48000, D4), source, { noise: 0.0002 });
    const steady = feed.run(0.95);
    const after = [];
    feed.run(1.45, (report) => after.push(report));
    return { steady, after };
  };
  for (const [name, partials, expected] of [
    ['a string', [[1, 0], [2, 0], [3, 0], [4, 0]], true],
    ['one whose fundamental is weak', [[2, 5], [3, 5], [4, 5]], true],
    ['a stiff one', [[1, 0], [2, 6], [3, 6]], true],
    ['on either side', [[1, 0], [2, 6], [3, -6]], true],
    ['two partials', [[1, 0], [2, 0]], false],
    ['the third is another sound', [[1, 0], [2, 0], [3, 10]], false],
    ['…or flatter', [[1, 0], [2, 0], [3, -10]], false],
    ['two others agree, not with it', [[1, 0], [2, 20], [3, 20]], false],
    ['three others agree, not with it', [[1, 0], [2, 20], [3, 20], [4, 20]], false],
  ]) {
    const { steady } = run(partials);
    assert.equal(steady.confirmed, expected, `${name}: ${steady.cents} cents`);
  }
  // After a pause: the string again, 30 cents lower; and a mains hum in one of its bands.
  const string = [[1, 0], [2, 0], [3, 0], [4, 0]];
  const lower = run(string, string.map(([k]) => [k, -30])).after;
  assert.ok(lower.some((report) => report.broke), 'the number broke off');
  assert.ok(lower.at(-1).confirmed && Math.abs(lower.at(-1).cents + 30) < 0.5, `the string again: ${lower.at(-1).cents}`);
  const hum = run(string, [[2, 37]]).after;
  assert.ok(Math.abs(hum.at(-1).cents - 37) < 0.5, `the hum: ${hum.at(-1).cents}`);
  assert.ok(!hum.some((report) => report.confirmed && Math.abs(report.cents) > 1), 'nothing but the string is confirmed');
  // A mains hum's overtones lie at one distance from all the partials of some notes: not confirmed. A string near
  // them is, as are strings in tune that are not far from one: F4 (350 Hz) and E5 (660 Hz, the eleventh of 60 Hz).
  // The fundamental, which gives the number, may be another's: the note's last, on its way to the hum.
  for (const [name, target, sound, expected, fundamental = sound] of [
    ['50 Hz at a G', note(55), 200, false],
    ['…when it is a little slow', note(55), 199.7, false],
    ['…before the fundamental is there', note(55), 200, false, shifted(200, -7)],
    ['…at the fundamental only, near a string', note(55), shifted(200, -5), false, 200],
    ['…at the G above, its eighth overtone', note(67), 400, false],
    ['60 Hz at a B', note(59), 240, false],
    ['a G as sharp', note(55), shifted(200, 5), true],
    ['an F in tune', note(65), note(65), true],
    ['an E in tune', note(76), note(76), true],
  ]) {
    const hz = [fundamental, 2 * sound, 3 * sound, 4 * sound];
    const source = (n) => hz.reduce((sum, v, i) => sum + (0.1 / (i + 1)) * Math.sin((2 * Math.PI * v * n) / 48000), 0);
    const report = new Feed(analyser(48000, target), source, { noise: 0.0002 }).run(1);
    assert.ok(Math.abs(report.cents - 1200 * Math.log2(fundamental / target)) < 0.5, `${name}: ${report.cents} cents`);
    assert.equal(report.confirmed, expected, name);
  }
  // Without a number there is nothing to confirm, though three bands agree: here for a moment, as the first
  // partial stops and the fourth a tenth of a second later.
  const ends = (n) => {
    const t = n / 48000;
    return [[1, 1], [2, 9], [3, 9], [4, 1.1]].reduce((sum, [k, end]) => sum + (t < end ? (0.1 / k) * partial(k, 0, t) : 0), 0);
  };
  const feed = new Feed(analyser(48000, D4), ends, { noise: 0.0002 });
  feed.run(1);
  const none = [];
  feed.run(0.5, (report) => {
    if (report.cents === null) none.push(report.confirmed);
  });
  assert.ok(none.length > 0 && !none.includes(true), `without a number: ${none}`);
});

// How far apart a band's segments are, against the most a reading allows: each is compared with the one
// `lag` later, there must be ten and twice that lag, and the fewer there are, the closer they must be.
test('segments agree by how close they are and how many', () => {
  const strobe = analyser(48000, D4);
  const cent = (D4 * Math.LN2) / 1200; // Hz
  const apart = (n, cents, lag = 1) =>
    strobe.apart({ segments: Array.from({ length: n }, (_, i) => (i % 2) * cents * cent), lag, agree: 8 });
  for (const [value, expected] of [[apart(25, 8), 1], [apart(25, 24), 3], [apart(10, 8), Math.sqrt(2.5)]]) {
    assert.ok(Math.abs(value - expected) < 1e-9, `${value}, expected ${expected}`);
  }
  assert.equal(apart(25, 8, 2), 0);
  assert.deepEqual([apart(10, 0), apart(9, 0)], [0, Infinity]);
  assert.deepEqual([apart(16, 0, 8), apart(15, 0, 8)], [0, Infinity]);
  // The lowest note's own band, the narrowest of all, still reads.
  const low = note(15); // E♭0, 19.4 Hz
  const feed = new Feed(analyser(48000, low, { partials: 1 }), tone(shifted(low, 3), 48000, [0.4]));
  feed.run(2);
  const { worst } = readingError(feed, 1, 3);
  assert.ok(worst < 0.05, `E♭0 read ${worst} cents off`);
});

// As a note stops, its bands pause one after the other, and an upper one may hold what a stiff string's
// sharp partial read. The number goes to the next band up only while that band moves.
test('the number never moves to a band that has paused', () => {
  const [fundamental, second] = [tone(D4, 48000, [0.3]), tone(2 * shifted(D4, 15), 48000, [0.3])];
  for (const stops of [false, true]) {
    const feed = new Feed(analyser(48000, D4), (n) => fundamental(n) + (stops && n >= 48000 ? 0 : second(n)));
    feed.run(1);
    const before = feed.run(0.08);
    assert.ok(before.band === 0 && Math.abs(before.cents) < 0.1, `read from the fundamental: ${before.cents}`);
    assert.equal(before.moving[1], !stops);
    feed.strobe.restart(feed.strobe.bands[0]); // the fundamental's band has no reading now
    const { band, cents } = feed.strobe.report();
    if (stops) assert.deepEqual([band, cents], [null, null]);
    else assert.ok(band === 1 && Math.abs(cents - 15) < 0.1, `read from the second partial: ${cents}`);
  }
});

// Two strings of a pair a few cents apart beat, and nearly cancel at each low point. The reading goes on
// through them, midway between the two, and the lanes stay lit, also as the pair rings down.
test('two strings that beat are read midway between them, and their lanes stay lit', () => {
  for (const [name, target] of [['A2', note(45)], ['D4', D4], ['E7', E7]]) {
    for (const apart of [3, 6, 12]) {
      const [one, two] = [tone(target, 48000), tone(shifted(target, apart), 48000)];
      const feed = new Feed(analyser(48000, target), (n) => one(n) + two(n));
      feed.run(0.5);
      const { worst } = readingError(feed, 5, apart / 2);
      assert.ok(worst < 0.5, `${name}, ${apart} cents apart: read ${worst.toFixed(1)} cents from the middle`);
      const fading = (n) => (one(n) + 0.8 * two(n)) * 10 ** ((-3 * n) / (2 * 48000)); // −60 dB in 2 s
      const strobe = analyser(48000, target);
      let dim = 0;
      const pair = new Feed(strobe, fading, { noise: 0.0001 });
      pair.run(0.3);
      pair.run(0.8, ({ signal }) => {
        if (!signal) dim++;
      });
      assert.equal(dim, 0, `${name}, ${apart} cents apart: the lanes went dim in ${dim} reports`);
    }
  }
});

// process() takes a block of any length: the same audio passed whole, sample by sample, or cut into
// ragged blocks (empty ones included) gives exactly what 128-sample blocks give.
test('any block length gives the same result as 128-sample blocks', () => {
  const lengths = [0, 1, 7, 16, 100, 333, 0, 17, 129, 512, 1, 15, 2048];
  for (const sr of RATES) {
    const source = tone(shifted(D4, -2.7), sr);
    const samples = Float32Array.from({ length: 2 * sr }, (_, n) => source(n));
    const byBlocks = analyser(sr, D4);
    for (let i = 0; i < samples.length; i += BLOCK) byBlocks.process(samples.subarray(i, i + BLOCK));
    const whole = analyser(sr, D4);
    whole.process(samples);
    const bySample = analyser(sr, D4);
    for (let i = 0; i < samples.length; i++) bySample.process(samples.subarray(i, i + 1));
    const ragged = analyser(sr, D4);
    for (let i = 0, j = 0; i < samples.length; j++) {
      const length = Math.min(lengths[j % lengths.length], samples.length - i);
      ragged.process(samples.subarray(i, i + length));
      i += length;
    }
    const expected = byBlocks.report();
    assert.ok(Math.abs(expected.cents + 2.7) < 0.05, `${expected.cents}`);
    assert.deepEqual(whole.report(), expected, `whole @ ${sr} Hz`);
    assert.deepEqual(bySample.report(), expected, `sample by sample @ ${sr} Hz`);
    assert.deepEqual(ragged.report(), expected, `ragged @ ${sr} Hz`);
  }
});

// A band above 45% of the sample rate is never analysed: for a 5 kHz target the fourth partial
// (20 kHz) is past that at 44.1 kHz, so its lane stays dark and still, but not at 48 kHz. A target
// that is itself past it gives nothing at all.
test('a band above 45% of the sample rate is never analysed', () => {
  for (const [sr, analysed] of [
    [44100, false],
    [48000, true],
  ]) {
    const strobe = analyser(sr, 5000);
    const feed = new Feed(strobe, tone(shifted(5000, 0.8), sr, [0.3, 0.25, 0.2, 0.15]));
    feed.run(1.5);
    const report = strobe.report();
    assert.ok(Math.abs(report.cents - 0.8) < 0.05, `${report.cents} @ ${sr} Hz`);
    assert.deepEqual(report.moving, [true, true, true, analysed], `@ ${sr} Hz`);
    if (analysed) {
      assert.ok(Math.abs(report.levels[3] - 0.5) < 0.02, `${report.levels[3]}`);
      assert.ok(report.offsets[3] > 0.5);
    } else {
      assert.deepEqual([report.levels[3], report.rates[3], report.offsets[3]], [0, 0, 0]);
    }
  }
  const high = analyser(44100, 20000);
  let heard = false;
  new Feed(high, tone(20000, 44100, [0.5])).run(0.5, (report) => {
    if (report.signal || report.cents !== null || report.level > 0) heard = true;
  });
  assert.equal(heard, false);
});

// The partials option sets how many bands (lanes) there are, STROBE_PARTIALS by default; with only the
// fundamental's band, a tone that lacks its fundamental gives no reading.
test('the partials option sets the number of bands', () => {
  const sr = 48000;
  for (const options of [undefined, {}]) {
    const report = new StrobeAnalyser(sr, options).report();
    for (const key of ['offsets', 'rates', 'levels', 'moving']) assert.equal(report[key].length, STROBE_PARTIALS);
  }
  for (const partials of [1, 2, 6]) {
    const strobe = analyser(sr, D4, { partials });
    new Feed(strobe, tone(shifted(D4, 1), sr, [0.4, 0.25, 0.15, 0.1, 0.08, 0.05])).run(1.5);
    const report = strobe.report();
    for (const key of ['offsets', 'rates', 'levels', 'moving']) assert.equal(report[key].length, partials, `${key}, ${partials} bands`);
    assert.deepEqual(report.moving, Array(partials).fill(true));
    assert.ok(Math.abs(report.cents - 1) < 0.05, `${report.cents} with ${partials} bands`);
  }
  const single = analyser(sr, E1, { partials: 1 });
  new Feed(single, tone(E1, sr, [0, 0.5, 0.3, 0.2])).run(1.5);
  assert.deepEqual([single.report().signal, single.report().cents], [false, null]);
});

// The audio thread must not be stopped by the garbage collector: once warm, a steady note allocates
// nothing, report() included (it fills an object it keeps). After 30 s, three 20 s stretches of a
// steady E2, reported on 60 times a second as the processor does, are each measured by the heap's
// growth; a stretch in which a collection ran cannot be measured, and at least one must have none.
// Its reports, without a reading and with one, are first compared deeply with copies of them a few
// hundred times, as the tests above compare theirs: the engine turns arrays of doubles that such code
// reads into arrays of general values unless they have a layout of their own (see reportFields() in
// the worklet), and report() then made a new number object for each number it stored.
test('a steady note allocates nothing once warm, report() included', async () => {
  const sr = 48000;
  const strobe = analyser(sr, E2);
  const source = tone(shifted(E2, 0.3), sr);
  const block = new Float32Array(BLOCK);
  let index = 0;
  let since = 0;
  const play = (seconds) => {
    for (let b = Math.round((seconds * sr) / BLOCK); b > 0; b--) {
      for (let i = 0; i < BLOCK; i++) block[i] = source(index++);
      strobe.process(block);
      since += BLOCK;
      if (since >= sr / 60) {
        since = 0;
        strobe.report();
      }
    }
  };
  const compare = () => {
    for (let i = 0; i < 300; i++) assert.deepEqual(strobe.report(), copied(strobe.report()));
  };
  assert.equal(strobe.report().cents, null);
  compare();
  play(2);
  assert.notEqual(strobe.report().cents, null);
  compare();
  const collections = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) collections.push([entry.startTime, entry.startTime + entry.duration]);
  });
  observer.observe({ entryTypes: ['gc'] });
  play(28);
  const stretches = [];
  for (let s = 0; s < 3; s++) {
    const from = performance.now();
    const before = v8.getHeapStatistics().used_heap_size;
    play(20);
    const grew = v8.getHeapStatistics().used_heap_size - before;
    stretches.push({ from, to: performance.now(), grew });
  }
  await new Promise((done) => setTimeout(done, 200)); // the collections are reported after they run
  observer.disconnect();
  const clean = stretches.filter(({ from, to }) => !collections.some(([start, end]) => end >= from && start <= to));
  assert.ok(clean.length > 0, `a collection ran in every stretch: ${JSON.stringify(stretches)}`);
  const least = Math.min(...clean.map(({ grew }) => grew));
  assert.ok(least < 64 * 1024, `the heap grew by ${least} bytes in 20 s`);
});

// The same during a storm of dropped and repeated blocks (one every 0.3–1 s) at B0 and E2, two and a
// half minutes in: the jump repair's steps have been compiled by then (see "Allocation" in the
// worklet), and the heap grows by under 12 KB in 20 s (about 4 KB here; 22 KB where the repair's
// steps allocated on every jump). Each note is measured in a process of its own, holding one analyser
// as a session's audio thread does: the many analysers the tests above make leave the engine's
// compiled code in another state.
test('a storm of dropped and repeated blocks allocates almost nothing once warm', () => {
  const worklet = new URL('../public/worklets/strobe/strobe-worklet.js', import.meta.url).href;
  for (const [name, midi] of [
    ['B0', 23],
    ['E2', 40],
  ]) {
    const code = `await (${stormHeap})(${JSON.stringify(worklet)}, ${midi})`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const { stretches, least } = JSON.parse(run.stdout);
    assert.ok(least !== null, `${name}: a collection ran in every stretch: ${JSON.stringify(stretches)}`);
    assert.ok(least < 12 * 1024, `${name}: the heap grew by ${least} bytes in 20 s`);
  }
});

// The storm test's measure, run in a child process (so it uses nothing from this file): for the note
// `midi`, a tone 0.3 cents sharp with a block's worth (128 or 480 samples) dropped or repeated every
// 0.3–1 s, reports taken as the processor takes them; after 150 s, three stretches of 20 s, and the
// least the heap grew in one that no collection ran in (null if none). Written to stdout as JSON.
// All 210 s of input are made first, a view for each block: the loop that plays them then does
// nothing that could allocate, however the engine has compiled it (a loop working the samples out as
// it went was seen to box a number a block, when the engine entered its compiled code mid-loop).
async function stormHeap(worklet, midi) {
  const v8 = (await import('node:v8')).default;
  const { PerformanceObserver, performance } = await import('node:perf_hooks');
  const { StrobeAnalyser } = await import(worklet);
  const sr = 48000;
  const target = 440 * 2 ** ((midi - 69) / 12);
  const hz = target * 2 ** (0.3 / 1200);
  const amps = [0.4, 0.25, 0.15, 0.1];
  let seed = 5;
  const pick = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const blocks = ((210 * sr) / 128) | 0;
  const input = new Float32Array(blocks * 128);
  let index = 0;
  let next = Math.round((0.3 + 0.7 * pick()) * sr);
  for (let b = 0; b < blocks; b++) {
    if (b * 128 >= next) {
      index += [128, -128, 480, -480][Math.floor(pick() * 4)];
      next += Math.round((0.3 + 0.7 * pick()) * sr);
    }
    for (let i = 0; i < 128; i++, index++) {
      let sum = 0;
      for (let k = 0; k < amps.length; k++) {
        const cycles = ((k + 1) * hz * index) / sr;
        sum += amps[k] * Math.sin(2 * Math.PI * (cycles - Math.floor(cycles)) + 0.4 * k);
      }
      input[b * 128 + i] = sum;
    }
  }
  const views = Array.from({ length: blocks }, (_, b) => input.subarray(b * 128, (b + 1) * 128));
  const strobe = new StrobeAnalyser(sr);
  strobe.setTarget(target);
  const every = sr / 60;
  let played = 0;
  let since = 0;
  const play = (seconds) => {
    const end = played + (((seconds * sr) / 128) | 0);
    for (; played < end; played++) {
      strobe.process(views[played]);
      since += 128;
      if (since >= every) {
        since = 0;
        strobe.report();
      }
    }
  };
  const collections = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) collections.push([entry.startTime, entry.startTime + entry.duration]);
  });
  observer.observe({ entryTypes: ['gc'] });
  play(150);
  const stretches = [];
  for (let s = 0; s < 3; s++) {
    const from = performance.now();
    const before = v8.getHeapStatistics().used_heap_size;
    play(20);
    stretches.push({ from, to: performance.now(), grew: v8.getHeapStatistics().used_heap_size - before });
  }
  await new Promise((done) => setTimeout(done, 200)); // the collections are reported after they run
  observer.disconnect();
  const clean = stretches.filter(({ from, to }) => !collections.some(([start, end]) => end >= from && start <= to));
  const least = clean.length ? Math.min(...clean.map(({ grew }) => grew)) : null;
  process.stdout.write(JSON.stringify({ stretches, least }));
}

// The same for a string plucked over and over, alone (E2 and B0, every 0.3 s) or in a storm of dropped
// and repeated blocks (B0, plucked every 1.2–2.7 s, now and then up to 5 cents off), two and a half
// minutes in: the young generation grows by under 12 KB in every stretch of 20 s (a few KB here;
// 20–40 KB where the methods a give-up and a check call were left uncompiled until long into a
// session). Each case runs in a process of its own (see sessionHeap()), all at once.
test('a string plucked over and over, alone or in a storm, allocates almost nothing once warm', async () => {
  const runs = await Promise.all([
    sessionHeap({ midi: 40, kind: 'repluck', from: 150 }),
    sessionHeap({ midi: 23, kind: 'repluck', from: 150 }),
    sessionHeap({ midi: 23, kind: 'stormpluck', from: 150 }),
  ]);
  for (const { name, grew } of runs) {
    for (const bytes of grew) assert.ok(bytes < 12 * 1024, `${name}: the young generation grew by ${bytes} bytes in 20 s: ${grew}`);
  }
});

// A session whose first jumps and plucks come long into it, after two minutes of a steady note, one
// whose first note to die away in a room that rings on comes as late, and one where the engine runs a
// full collection once the rehearsal is over: none allocates more from there on (the first allocated
// about 100 KB in the 15 s after its first jump, from a method the rehearsal had left uncompiled; the
// second a few megabytes in its first 20 s, where the rehearsal had taken no band to the end of the
// wait it holds its full reading for, and the engine threw read()'s compiled code away the first time
// one got there; the third about 30 KB a second for 12 s, where the rehearsal was let go of when it
// ended and the collection threw away the code compiled for it, process()'s included).
test('jumps or a note that rings out, first long into a session, or a full collection, allocate almost nothing', async () => {
  const runs = await Promise.all([
    sessionHeap({ midi: 28, kind: 'stormpluck', quiet: 120, from: 121 }),
    sessionHeap({ midi: 69, kind: 'ring', quiet: 120, from: 121 }),
    sessionHeap({ midi: 23, kind: 'stormpluck', full: 120, from: 121 }),
  ]);
  for (const { name, grew } of runs) {
    for (const bytes of grew) assert.ok(bytes < 12 * 1024, `${name}: the young generation grew by ${bytes} bytes in 20 s: ${grew}`);
  }
});

// A new target starts the jump detector afresh: setTarget() works its differences and sums out over
// the last periods (comb() and resum()). That runs only when the target changes, so long into a
// session the engine may still have it compiled with its middle compiler rather than its top one.
// With either, a new target allocates no more than the bands' new filters take (about 8 KB). This is
// tested at B0 and 192 kHz, where the start works through about 18,700 samples (at the lowest note
// the tuner names, about 29,600). Where the differences were rounded with Math.fround, the test
// runner's middle compiler boxed a number for every sample: over 500 KB a target. Each compiler is
// tested in a process of its own (see targetHeap()). The baseline tier is not tested: there the
// loops run in code the engine compiles as they run and keeps only until a full collection (see
// "Allocation" in the worklet).
test('a new target allocates almost nothing with the engine\'s middle or top compiler', async () => {
  const runs = await Promise.all([targetHeap('middle'), targetHeap('top')]);
  for (const { tier, grew } of runs) {
    for (const bytes of grew) assert.ok(bytes < 32 * 1024, `${tier} compiler: a new target took ${bytes} bytes: ${grew}`);
  }
});

// The first analyser made in a scope plays the rehearsal beside its own input (see Rehearsal in the
// worklet). In a process of its own: an analyser that plays it and one made after it, which does not,
// read the same storm of jumps and plucks at B0 alike, report for report; the rehearsal is under way
// 10 s in and over by 90 s, when it lets go of the analyser it played on.
test('the rehearsal changes no reading, and is over by 90 s', () => {
  const worklet = new URL('../public/worklets/strobe/strobe-worklet.js', import.meta.url).href;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `await (${rehearsalSide})(${JSON.stringify(worklet)})`], {
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const { reports, differ, early, late, second } = JSON.parse(run.stdout);
  assert.ok(reports > 5000, `${reports} reports`);
  assert.equal(differ, 0, `${differ} of ${reports} reports differ`);
  assert.deepEqual(early, { playing: true, analyser: true });
  assert.deepEqual(late, { playing: false, analyser: false });
  assert.equal(second, null);
});

// The rehearsal takes a band to the end of the wait it holds its full reading for after a slow fall,
// where it measures afresh (read()), at every rate from 22.05 to 192 kHz, so that the engine has
// compiled that path before a session first takes it (a fall to a tenth, as the rehearsal had it
// before, took no band there at 32, 48 or 192 kHz). The allocation that path once cost is measured
// at 48 kHz only (the 'ring' run above); at the other rates this test stands in for it. In a
// process of its own (see waitsRunOut()).
test('the rehearsal holds a band\'s full reading to the end of its wait, at any rate', () => {
  const worklet = new URL('../public/worklets/strobe/strobe-worklet.js', import.meta.url).href;
  const rates = [22050, 24000, 32000, 44100, 48000, 88200, 96000, 176400, 192000];
  const code = `await (${waitsRunOut})(${JSON.stringify(worklet)}, ${JSON.stringify(rates)})`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const ran = JSON.parse(run.stdout);
  const none = rates.filter((sr, i) => !(ran[i] > 0));
  assert.deepEqual(none, [], `no band's wait ran out in the rehearsal at ${none.join(', ')} Hz`);
});

// Positions (samples since the analyser was made) count from far beyond the engine's small integers,
// so that a session never passes their end (at 2^30, after 93 minutes at 192 kHz), where the engine
// would throw away every method it had compiled for them (see ORIGIN in the worklet); they still
// count every sample.
test('positions start beyond the engine\'s small integers and count every sample', () => {
  for (const sr of [22050, 48000, 192000]) {
    const strobe = analyser(sr, E2);
    const start = strobe.position;
    assert.ok(Number.isInteger(start) && start >= 2 ** 32, `${sr}: starts at ${start}`);
    const feed = new Feed(strobe, tone(E2, sr));
    feed.run(1);
    assert.equal(strobe.position - start, feed.fed);
  }
});

// The heap a session's analyser grows by, in a process of its own made with a young generation large
// enough that nothing is collected while it is measured, and with gc() to empty it first (see
// sessionHeapIn()). The process runs on the engine this file runs on.
function sessionHeap(options) {
  const worklet = new URL('../public/worklets/strobe/strobe-worklet.js', import.meta.url).href;
  const flags = ['--expose-gc', '--min-semi-space-size=64', '--max-semi-space-size=64'];
  const code = `await (${sessionHeapIn})(${JSON.stringify(worklet)}, ${JSON.stringify(options)})`;
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [...flags, '--input-type=module', '-e', code]);
    let out = '';
    let err = '';
    child.stdout.on('data', (data) => (out += data));
    child.stderr.on('data', (data) => (err += data));
    child.on('error', fail);
    child.on('close', (status) => {
      if (status !== 0) fail(new Error(`${JSON.stringify(options)}: ${err}`));
      else done({ name: JSON.stringify(options), ...JSON.parse(out) });
    });
  });
}

// sessionHeap()'s measure, run in the child process (so it uses nothing from this file): at 48 kHz, the
// note `midi` 0.3 cents sharp, steady for `quiet` seconds, then `kind`: 'repluck', plucked again every
// 0.3 s, 'stormpluck', a block's worth (128 or 480 samples) dropped or repeated every 0.3–1 s and the
// string plucked again every 1.2–2.7 s, one pluck in five up to 5 cents off, or 'ring', plucked again
// every 2 s and, a second after each pluck, dying away to a fiftieth in a room that rings on (a band
// holds its full reading, then measures afresh as its wait runs out); a full collection after
// `full` seconds, if given; from `from` seconds, three stretches of 20 s, and the bytes the young
// generation grew by in each (less what measuring it takes). All the input is made first, as in
// stormHeap(). Written to stdout as JSON.
async function sessionHeapIn(worklet, { midi, kind, quiet = 0, full = 0, from }) {
  const v8 = (await import('node:v8')).default;
  const { StrobeAnalyser } = await import(worklet);
  const sr = 48000;
  const target = 440 * 2 ** ((midi - 69) / 12);
  let hz = target * 2 ** (0.3 / 1200);
  const amps = [0.25, 0.15, 0.1, 0.075];
  let seed = 7;
  const pick = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const blocks = (((from + 60) * sr) / 128) | 0;
  const input = new Float32Array(blocks * 128);
  const phase = [0, 0, 0, 0];
  const level = amps.slice();
  const offsets = [0, 0, 0, 0];
  const decay = amps.map((_, k) => Math.exp(-(1 + 0.4 * k) / (1.5 * sr)));
  const fadeLength = Math.round(0.003 * sr);
  let fade = 0;
  let jump = quiet + 0.3 + 0.7 * pick();
  let pluck = quiet + 0.5;
  // 'ring': the gain falls to a fiftieth a second after each pluck, and comes back with the next.
  let gain = 1;
  let goal = 1;
  let fall = kind === 'ring' ? quiet + 1.5 : Infinity;
  const fallStep = 1 - Math.exp(-1 / (0.04 * sr));
  for (let b = 0; b < blocks; b++) {
    const t = (b * 128) / sr;
    if (kind === 'stormpluck' && t >= jump) {
      const d = [128, -128, 480, -480][Math.floor(pick() * 4)];
      for (let k = 0; k < 4; k++) phase[k] += (2 * Math.PI * hz * (k + 1) * d) / sr;
      jump = t + 0.3 + 0.7 * pick();
    }
    if (t >= fall) {
      goal = 0.02;
      fall = Infinity;
    }
    if (t >= pluck) {
      for (let k = 0; k < 4; k++) {
        offsets[k] = 2 * Math.PI * pick();
        level[k] = amps[k];
      }
      if (kind === 'stormpluck' && pick() < 0.2) hz = target * 2 ** ((0.3 + 10 * (pick() - 0.5)) / 1200);
      fade = fadeLength;
      if (kind === 'ring') {
        gain = goal = 1;
        fall = t + 1;
      }
      pluck = kind === 'repluck' ? t + 0.3 : kind === 'ring' ? t + 2 : t + 1.2 + 1.5 * pick();
    }
    for (let i = 0; i < 128; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const now = Math.sin(phase[k]);
        sum += level[k] * (fade > 0 ? (1 - fade / fadeLength) * Math.sin(phase[k] + offsets[k]) + (fade / fadeLength) * now : now);
        phase[k] += (2 * Math.PI * hz * (k + 1)) / sr;
        if (t >= quiet) level[k] *= decay[k];
      }
      if (fade > 0 && --fade === 0) for (let k = 0; k < 4; k++) phase[k] += offsets[k];
      gain += (goal - gain) * fallStep;
      input[b * 128 + i] = gain * sum;
    }
    for (let k = 0; k < 4; k++) phase[k] %= 2 * Math.PI;
  }
  const views = Array.from({ length: blocks }, (_, b) => input.subarray(b * 128, (b + 1) * 128));
  const strobe = new StrobeAnalyser(sr);
  strobe.setTarget(target);
  const every = sr / 60;
  let played = 0;
  let since = 0;
  const play = (seconds) => {
    const end = played + (((seconds * sr) / 128) | 0);
    for (; played < end; played++) {
      strobe.process(views[played]);
      since += 128;
      if (since >= every) {
        since = 0;
        strobe.report();
      }
    }
  };
  const young = () => {
    let n = 0;
    for (const space of v8.getHeapSpaceStatistics()) {
      if (space.space_name === 'new_space' || space.space_name === 'new_large_object_space') n += space.space_used_size;
    }
    return n;
  };
  if (full) {
    play(full);
    globalThis.gc();
    play(from - full);
  } else {
    play(from);
  }
  const grew = [];
  for (let s = 0; s < 3; s++) {
    globalThis.gc({ type: 'minor' });
    globalThis.gc({ type: 'minor' });
    const first = young();
    const before = young();
    play(20);
    grew.push(young() - before - (before - first));
  }
  process.stdout.write(JSON.stringify({ grew }));
}

// The run of the test that the rehearsal holds a band's full reading to the end of its wait, in a
// child process (so it uses nothing from this file): at each rate, a rehearsal (see Rehearsal in the
// worklet) played until a band's wait has run out or the rehearsal is over, and how many times its
// analyser measured a band afresh other than as it restarts the band (read() does, as a wait runs
// out). Written to stdout as JSON.
async function waitsRunOut(worklet, rates) {
  const { Rehearsal } = await import(worklet);
  const ran = [];
  for (const sr of rates) {
    const rehearsal = new Rehearsal(sr);
    const strobe = rehearsal.analyser;
    const { restart, measure } = strobe;
    let restarting = 0;
    let count = 0;
    strobe.restart = function (band) {
      restarting++;
      restart.call(this, band);
      restarting--;
    };
    strobe.measure = function (band) {
      if (!restarting) count++;
      measure.call(this, band);
    };
    while (count === 0 && rehearsal.play(128));
    ran.push(count);
  }
  process.stdout.write(JSON.stringify(ran));
}

// The bytes each new target takes, in a process of its own (see targetHeapIn()). For 'middle' the
// engine compiles nothing with its top compiler (--no-turbofan). The process runs on the engine this
// file runs on, with its natives allowed, a young generation large enough that nothing is collected
// while it is measured, and gc() to empty it first.
function targetHeap(tier) {
  const worklet = new URL('../public/worklets/strobe/strobe-worklet.js', import.meta.url).href;
  const flags = ['--expose-gc', '--allow-natives-syntax', '--min-semi-space-size=64', '--max-semi-space-size=64'];
  if (tier === 'middle') flags.push('--no-turbofan');
  const code = `await (${targetHeapIn})(${JSON.stringify(worklet)}, ${JSON.stringify(tier)})`;
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [...flags, '--input-type=module', '-e', code]);
    let out = '';
    let err = '';
    child.stdout.on('data', (data) => (out += data));
    child.stderr.on('data', (data) => (err += data));
    child.on('error', fail);
    child.on('close', (status) => {
      if (status !== 0) fail(new Error(`${tier}: ${err}`));
      else done(JSON.parse(out));
    });
  });
}

// targetHeap()'s measure, run in the child process (so it uses nothing from this file). At 192 kHz an
// analyser hears B0 for half a second; it is the first made there, so the rehearsal plays beside it.
// comb() and resum() are then made ready for the compiler asked for, with the engine's natives, and
// compiled by it at the next new target. Ten new targets follow, C1 and B0 in turn. The bytes the young
// generation grew by at each, less what measuring it takes, are written to stdout as JSON.
async function targetHeapIn(worklet, tier) {
  const v8 = (await import('node:v8')).default;
  const { StrobeAnalyser } = await import(worklet);
  const sr = 192000;
  const B0 = 440 * 2 ** ((23 - 69) / 12);
  const C1 = 440 * 2 ** ((24 - 69) / 12);
  const strobe = new StrobeAnalyser(sr);
  strobe.setTarget(B0, true);
  const block = new Float32Array(128);
  let phase = 0;
  for (let b = Math.round((0.5 * sr) / 128); b > 0; b--) {
    for (let i = 0; i < 128; i++) {
      phase += B0 / sr;
      block[i] = 0.3 * Math.sin(2 * Math.PI * phase) + 0.1 * Math.sin(4 * Math.PI * phase);
    }
    strobe.process(block);
  }
  const native = (name) => new Function('f', `%${name}(f)`);
  const { comb, resum } = StrobeAnalyser.prototype;
  for (const method of [comb, resum]) native('PrepareFunctionForOptimization')(method);
  strobe.setTarget(C1, true);
  const compile = native(tier === 'middle' ? 'OptimizeMaglevOnNextCall' : 'OptimizeFunctionOnNextCall');
  for (const method of [comb, resum]) compile(method);
  strobe.setTarget(B0, true);
  const young = () => {
    let n = 0;
    for (const space of v8.getHeapSpaceStatistics()) {
      if (space.space_name === 'new_space' || space.space_name === 'new_large_object_space') n += space.space_used_size;
    }
    return n;
  };
  const grew = [];
  for (let k = 0; k < 10; k++) {
    globalThis.gc({ type: 'minor' });
    const first = young();
    const before = young();
    strobe.setTarget(k % 2 ? B0 : C1, true);
    grew.push(young() - before - (before - first));
  }
  process.stdout.write(JSON.stringify({ tier, grew }));
}

// The rehearsal test's run, in a child process (so the first analyser made there plays the rehearsal):
// at 48 kHz, B0 0.3 cents sharp, a block's worth dropped or repeated every 0.3–1 s and the string
// plucked again every 1.2–2.7 s, for 100 s, into an analyser that plays the rehearsal and one made
// after it; how many of their reports differ (as the processor posts them, 60 a second), and whether
// the first is playing the rehearsal, and holds its analyser, 10 s in and 95 s in. Written to stdout as
// JSON.
async function rehearsalSide(worklet) {
  const { StrobeAnalyser } = await import(worklet);
  const sr = 48000;
  const target = 440 * 2 ** ((23 - 69) / 12);
  const hz = target * 2 ** (0.3 / 1200);
  const amps = [0.25, 0.15, 0.1, 0.075];
  let seed = 3;
  const pick = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const first = new StrobeAnalyser(sr);
  const second = new StrobeAnalyser(sr);
  first.setTarget(target);
  second.setTarget(target);
  const state = (a) => ({ playing: a.rehearsal.left > 0, analyser: a.rehearsal.analyser !== null });
  const block = new Float32Array(128);
  const phase = [0, 0, 0, 0];
  const level = amps.slice();
  let jump = 0.3 + 0.7 * pick();
  let pluck = 0.5;
  let since = 0;
  let reports = 0;
  let differ = 0;
  let early = null;
  let late = null;
  for (let b = 0; b < (100 * sr) / 128; b++) {
    const t = (b * 128) / sr;
    if (t >= jump) {
      const d = [128, -128, 480, -480][Math.floor(pick() * 4)];
      for (let k = 0; k < 4; k++) phase[k] += (2 * Math.PI * hz * (k + 1) * d) / sr;
      jump = t + 0.3 + 0.7 * pick();
    }
    if (t >= pluck) {
      for (let k = 0; k < 4; k++) {
        phase[k] += 2 * Math.PI * pick();
        level[k] = amps[k];
      }
      pluck = t + 1.2 + 1.5 * pick();
    }
    for (let i = 0; i < 128; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += level[k] * Math.sin(phase[k]);
        phase[k] += (2 * Math.PI * hz * (k + 1)) / sr;
        level[k] *= Math.exp(-(1 + 0.4 * k) / (1.5 * sr));
      }
      block[i] = sum;
    }
    first.process(block);
    second.process(block);
    since += 128;
    if (since >= sr / 60) {
      since = 0;
      reports++;
      if (JSON.stringify(first.report()) !== JSON.stringify(second.report())) differ++;
    }
    if (early === null && t >= 10) early = state(first);
    if (late === null && t >= 95) late = state(first);
  }
  process.stdout.write(JSON.stringify({ reports, differ, early, late, second: second.rehearsal }));
}
