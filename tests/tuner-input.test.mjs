// The tuner's input chain (the boost and the noise filter) and the noise filter's learning, with a
// fake AudioContext that records how its nodes are connected: no audio, no timers, no microphone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOST_DB,
  MAX_NOTCHES,
  NOISE_LEARN_SECONDS,
  TunerInput,
  boostGain,
  noiseNotches,
  parseNotches,
} from '../src/audio/tuner-input.js';

const RATES = [44100, 48000];
const FFT = 32768; // the analyser size for the spectra here: 16384 bins, about 1.4 Hz apart

// Seeded uniform numbers in [0, 1), so the tests are repeatable.
function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// One look at a room as the analyser gives it to noiseNotches(): dB per bin, bin i at
// i × sampleRate / fftSize Hz. A floor (floorDb, or shape(hz) where it varies), jittered by up to
// ±jitterDb, and tones that each fill the bin nearest their Hz.
function spectrum({ sampleRate = 48000, fftSize = FFT, floorDb = -120, shape = null, jitterDb = 0, seed = 3, tones = [] } = {}) {
  const binHz = sampleRate / fftSize;
  const random = rng(seed);
  const db = new Float64Array(fftSize / 2);
  for (let i = 0; i < db.length; i++) db[i] = (shape ? shape(i * binHz) : floorDb) + (2 * random() - 1) * jitterDb;
  for (const tone of tones) db[Math.round(tone.hz / binHz)] = tone.db;
  return db;
}

// A learning of one look: a room that sounds like `db` all along, heard without the boost.
const once = (db) => [{ db, boostDb: 0 }];

// A learning of `count` looks at 48 kHz, look k sounding like spectrum(options(k)) with a jitter of
// its own, all heard with the same boost.
const looksOf = (count, options, boostDb = 0) =>
  Array.from({ length: count }, (_, k) => ({ db: spectrum({ jitterDb: 2, seed: k + 1, ...options(k) }), boostDb }));

// A BiquadFilterNode's gain in dB at `hz`, as the Web Audio spec defines a "highpass": the RBJ
// cookbook's, with Q read in dB (alpha = sin(w0) / (2 · 10^(Q/20))).
function highPassDb({ frequency, Q }, hz, sampleRate) {
  const w0 = (2 * Math.PI * frequency.value) / sampleRate;
  const alpha = Math.sin(w0) / (2 * 10 ** (Q.value / 20));
  const c = Math.cos(w0);
  const b = [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  const a = [1 + alpha, -2 * c, 1 - alpha];
  const w = (2 * Math.PI * hz) / sampleRate;
  const size = (k) => Math.hypot(k[0] + k[1] * Math.cos(w) + k[2] * Math.cos(2 * w), k[1] * Math.sin(w) + k[2] * Math.sin(2 * w));
  return 20 * Math.log10(size(b) / size(a));
}

// Checks that a result heard no instrument and notched exactly hzList (ascending, as notches are
// sorted), each notch within a bin of its tone.
function assertNotchesAt(result, hzList, binHz) {
  assert.equal(result.loud, null, `taken for an instrument at ${result.loud} Hz`);
  const got = result.notches.map((n) => n.hz);
  const message = `notches at [${got.join(', ')}] Hz, expected [${hzList.map((hz) => hz.toFixed(2)).join(', ')}]`;
  assert.equal(got.length, hzList.length, message);
  hzList.forEach((hz, k) => assert.ok(Math.abs(got[k] - hz) <= binHz, message));
}

// Checks each notch is about 2 Hz wide, or 0.4% of its frequency where that is wider (above 500 Hz).
function assertWidths(notches) {
  for (const { hz, q } of notches) {
    const width = Math.max(2, 0.004 * hz);
    assert.ok(Math.abs(hz / q - width) <= 0.01 * width, `${hz} Hz at Q ${q} is ${(hz / q).toFixed(3)} Hz wide, expected ${width.toFixed(3)}`);
  }
}

// A fake Web Audio graph. Each node records the nodes it feeds, connecting the way Web Audio does:
// a pair connected twice is connected once, disconnect() drops all of a node's connections, and
// disconnect(node) throws when the two are not connected.
class FakeNode {
  constructor(context, kind) {
    this.kind = kind;
    this.outputs = [];
    context.nodes.push(this);
  }

  connect(node) {
    if (!this.outputs.includes(node)) this.outputs.push(node);
    return node;
  }

  disconnect(node) {
    if (node === undefined) {
      this.outputs = [];
      return;
    }
    if (!this.outputs.includes(node)) throw new Error('InvalidAccessError: the nodes are not connected');
    this.outputs = this.outputs.filter((n) => n !== node);
  }
}

// The analyser reads the context's fake room, one look per call.
class FakeAnalyser extends FakeNode {
  constructor(context) {
    super(context, 'analyser');
    this.context = context;
    this.fftSize = 2048;
    this.smoothingTimeConstant = 0.8;
    this.looks = 0;
  }

  get frequencyBinCount() {
    return this.fftSize / 2;
  }

  getFloatFrequencyData(array) {
    this.context.room(array, this.context.sampleRate / this.fftSize, this.looks++);
  }
}

class FakeContext {
  constructor({ sampleRate = 48000, startMs = 0, room = makeRoom() } = {}) {
    this.sampleRate = sampleRate;
    this.ms = startMs; // the audio clock, in whole ms so that no float sum decides a test
    this.state = 'running';
    this.room = room;
    this.nodes = [];
    this.analysers = [];
  }

  get currentTime() {
    return this.ms / 1000;
  }

  createGain() {
    const node = new FakeNode(this, 'gain');
    node.gain = { value: 1 };
    return node;
  }

  createBiquadFilter() {
    const node = new FakeNode(this, 'biquad');
    node.type = 'lowpass';
    node.frequency = { value: 350 };
    node.Q = { value: 1 };
    node.gain = { value: 0 };
    return node;
  }

  createAnalyser() {
    const node = new FakeAnalyser(this);
    this.analysers.push(node);
    return node;
  }

  createMediaStreamSource() {
    return new FakeNode(this, 'microphone');
  }
}

// A room for the fake analyser: room(array, binHz, look) fills one look in dB per bin, a floor
// jittered by up to ±jitterDb in every bin and look (seeded), and tones filling the bin nearest
// their Hz. `tones` may be a function of the look.
function makeRoom({ floorDb = -120, jitterDb = 0, seed = 11, tones = [] } = {}) {
  const random = rng(seed);
  return (array, binHz, look) => {
    for (let i = 0; i < array.length; i++) array[i] = floorDb + (2 * random() - 1) * jitterDb;
    for (const tone of typeof tones === 'function' ? tones(look) : tones) array[Math.round(tone.hz / binHz)] = tone.db;
  };
}

// learnNoise()'s wait without a real timer: each wait moves the fake audio clock on by its ms at
// once, then calls onWait(n) for the n-th wait.
function clockWait(context, onWait = () => {}) {
  const waits = [];
  const wait = async (ms) => {
    waits.push(ms);
    context.ms += ms;
    onWait(waits.length);
  };
  return { wait, waits };
}

// Walks from the microphone to output, every node on the way feeding exactly one node (the next),
// and returns the nodes in between: the boost, then the filters.
function chainOf(mic, output) {
  const between = [];
  for (let node = mic; ; ) {
    assert.equal(node.outputs.length, 1, `the ${node.kind} feeds ${node.outputs.length} nodes, not one`);
    node = node.outputs[0];
    if (node === output) return between;
    between.push(node);
    assert.ok(between.length < 64, 'the chain never reaches output');
  }
}

// How many connections the fake context holds in all.
const connections = (context) => context.nodes.reduce((sum, node) => sum + node.outputs.length, 0);

const byHz = (a, b) => a.hz - b.hz;
const filterOf = (node) => ({ type: node.type, hz: node.frequency.value, q: node.Q.value });
const notchFilters = (notches) => notches.map(({ hz, q }) => ({ type: 'notch', hz, q })).sort(byHz);

// ---- boostGain ----

// The boost is +24 dB as an amplitude gain (10^(24/20), about 15.85×) when on, and unity when off.
test('boostGain is 10^(24/20) when on and 1 when off', () => {
  assert.equal(BOOST_DB, 24);
  assert.equal(boostGain(true), 10 ** (24 / 20));
  assert.ok(Math.abs(20 * Math.log10(boostGain(true)) - 24) < 1e-9);
  assert.equal(boostGain(false), 1);
  for (const off of [0, '', null, undefined]) assert.equal(boostGain(off), 1, `boostGain(${off})`);
  for (const on of [1, 'on']) assert.equal(boostGain(on), boostGain(true), `boostGain(${on})`);
});

// ---- noiseNotches ----

// A quiet room, a noise floor with nothing standing out of it, or digital silence (-Infinity dB in
// every bin): no notch (the filter is just the high-pass), and no instrument.
test('a clean room learns an empty notch list', () => {
  const clean = { notches: [], loud: null };
  for (const sr of RATES) {
    assert.deepEqual(noiseNotches(once(spectrum({ sampleRate: sr })), sr, FFT), clean);
    assert.deepEqual(noiseNotches(once(spectrum({ sampleRate: sr, floorDb: -80, jitterDb: 4, seed: 9 })), sr, FFT), clean);
    assert.deepEqual(noiseNotches(once(new Float32Array(FFT / 2).fill(-Infinity)), sr, FFT), clean);
  }
});

for (const sr of RATES) {
  // Mains hum, its harmonics and a fan's whine over a noisy floor: one notch on each, in Hz order
  // (not in order of strength), whatever kind of array the look comes in.
  test(`50 Hz hum, its harmonics and a fan's whine each get a notch, in Hz order @ ${sr} Hz`, () => {
    const tones = [
      { hz: 150, db: -78 },
      { hz: 50, db: -60 },
      { hz: 1873, db: -88 },
      { hz: 250, db: -92 },
      { hz: 100, db: -70 },
    ];
    const db = spectrum({ sampleRate: sr, jitterDb: 3, tones });
    const result = noiseNotches(once(db), sr, FFT);
    assertNotchesAt(result, [50, 100, 150, 250, 1873], sr / FFT);
    assert.deepEqual(noiseNotches(once(Array.from(db)), sr, FFT), result);
  });
}

// A notch's Q makes it about 2 Hz wide, or 0.4% of its frequency above 500 Hz: narrow enough to take
// out the hum and leave the notes beside it.
test('each notch is about 2 Hz wide, or 0.4% of its frequency above 500 Hz', () => {
  const tones = [21, 50, 120, 400, 500, 640, 1000, 4900].map((hz) => ({ hz, db: -70 }));
  const { notches } = noiseNotches(once(spectrum({ tones })), 48000, FFT);
  assert.equal(notches.length, tones.length);
  assertWidths(notches);
  for (const { hz, q } of notches) {
    if (hz < 495) assert.ok(Math.abs(q - hz / 2) <= 0.06, `${hz} Hz: Q ${q}, expected about ${hz / 2}`);
    if (hz > 505) assert.equal(q, 250, `${hz} Hz: Q ${q}`);
  }
});

// A tone between two bins gets its notch between them (a parabola through the top three bins), on
// the tone rather than on the nearest bin.
test('a tone between bins gets its notch between them', () => {
  const binHz = 48000 / FFT;
  // Two equal bins: the tone is halfway.
  const pair = spectrum({ tones: [{ hz: 400 * binHz, db: -60 }, { hz: 401 * binHz, db: -60 }] });
  const halfway = noiseNotches(once(pair), 48000, FFT).notches;
  assert.equal(halfway.length, 1);
  assert.ok(Math.abs(halfway[0].hz - 400.5 * binHz) < 0.011, `${halfway[0].hz} Hz, expected ${400.5 * binHz}`);
  // A peak shaped as a parabola in dB, its top at bin 1000.3.
  const shape = (hz) => {
    const x = hz / binHz - 1000.3;
    return Math.abs(x) < 2.5 ? -60 - 6 * x * x : -120;
  };
  const between = noiseNotches(once(spectrum({ shape })), 48000, FFT).notches;
  assert.equal(between.length, 1);
  assert.ok(Math.abs(between[0].hz - 1000.3 * binHz) < 0.011, `${between[0].hz} Hz, expected ${1000.3 * binHz}`);
});

// Only 20 Hz to 5 kHz is searched: rumble below is the high-pass's job, a whine above is left alone.
test('peaks under 20 Hz or over 5 kHz get no notch', () => {
  for (const sr of RATES) {
    const outside = [8, 15, 5100, 7000, 12000].map((hz) => ({ hz, db: -60 }));
    assert.deepEqual(noiseNotches(once(spectrum({ sampleRate: sr, tones: outside })), sr, FFT), { notches: [], loud: null });
    const inside = [22, 4980].map((hz) => ({ hz, db: -60 }));
    assertNotchesAt(noiseNotches(once(spectrum({ sampleRate: sr, tones: [...outside, ...inside] })), sr, FFT), [22, 4980], sr / FFT);
  }
});

// A peak under -110 dB is below anything the tuner would hear: no notch, however far it stands out
// of an even quieter floor.
test('peaks under -110 dB get no notch, however prominent', () => {
  const tones = [
    { hz: 300, db: -111 },
    { hz: 600, db: -125 },
    { hz: 900, db: -109 },
  ];
  assertNotchesAt(noiseNotches(once(spectrum({ floorDb: -150, tones })), 48000, FFT), [900], 48000 / FFT);
});

// A notch needs a peak 12 dB over the median of the spectrum within 30 Hz of it: 11 dB is not
// enough, 13 dB is. The floor is the local one (a raised stretch of spectrum raises it), and louder
// spectrum farther away does not count.
test('a notch needs 12 dB of prominence over the spectrum within 30 Hz', () => {
  const binHz = 48000 / FFT;
  const flat = [
    { hz: 200, db: -79 },
    { hz: 400, db: -77 },
    { hz: 800, db: -79 },
    { hz: 1600, db: -77 },
  ];
  assertNotchesAt(noiseNotches(once(spectrum({ floorDb: -90, tones: flat })), 48000, FFT), [400, 1600], binHz);
  // -80 dB from 900 to 1100 Hz: a -70 dB peak at 1000 Hz is 50 dB over the room but only 10 over that.
  const raised = (hz) => (hz > 900 && hz < 1100 ? -80 : -120);
  assertNotchesAt(noiseNotches(once(spectrum({ shape: raised, tones: [{ hz: 1000, db: -70 }] })), 48000, FFT), [], binHz);
  assertNotchesAt(noiseNotches(once(spectrum({ shape: raised, tones: [{ hz: 1000, db: -66 }] })), 48000, FFT), [1000], binHz);
  // -95 dB everywhere but a quiet gap 35 Hz either side of 2000 Hz: a -100 dB peak there still counts.
  const gap = (hz) => (Math.abs(hz - 2000) < 35 ? -120 : -95);
  assertNotchesAt(noiseNotches(once(spectrum({ shape: gap, tones: [{ hz: 2000, db: -100 }] })), 48000, FFT), [2000], binHz);
});

// A broad hump of noise (a fan's rush) is not a steady tone: no notch for it, while a narrow tone
// on its flank still gets one.
test('a broad hump of noise gets no notch, a narrow tone on it does', () => {
  const shape = (hz) => -120 + 40 * Math.exp(-((hz - 1500) ** 2) / (2 * 150 ** 2));
  assert.deepEqual(noiseNotches(once(spectrum({ shape })), 48000, FFT), { notches: [], loud: null });
  assertNotchesAt(noiseNotches(once(spectrum({ shape, tones: [{ hz: 1700, db: -80 }] })), 48000, FFT), [1700], 48000 / FFT);
});

// A peak louder than -35 dB is an instrument played while learning, not the room: nothing is
// learnt, and `loud` gives the loudest such peak's Hz.
test('a peak louder than -35 dB is an instrument: no notches, and loud gives its Hz', () => {
  for (const sr of RATES) {
    const tones = [
      { hz: 50, db: -60 },
      { hz: 196, db: -28 },
      { hz: 392, db: -22 },
      { hz: 588, db: -31 },
    ];
    const result = noiseNotches(once(spectrum({ sampleRate: sr, jitterDb: 3, tones })), sr, FFT);
    assert.equal(result.notches, null);
    assert.ok(Math.abs(result.loud - 392) <= sr / FFT, `loud at ${result.loud} Hz`);
  }
});

// The line is -35 dB in any one look, however quiet the others: a note at -34 dB in one look of
// twenty is an instrument, though its average over the looks is far under the line. At -36 dB it is
// not, and, there in one look only, gets no notch either; the hum beside it does.
test('-34 dB in any one look is an instrument; a note at -36 dB in one look gets no notch', () => {
  const binHz = 48000 / FFT;
  const learning = (noteDb) => looksOf(20, (k) => ({ tones: [{ hz: 50, db: -70 }, ...(k === 7 ? [{ hz: 440, db: noteDb }] : [])] }));
  const played = noiseNotches(learning(-34), 48000, FFT);
  assert.equal(played.notches, null);
  assert.ok(Math.abs(played.loud - 440) <= binHz, `loud at ${played.loud} Hz`);
  assertNotchesAt(noiseNotches(learning(-36), 48000, FFT), [50], binHz);
});

// The line is at the microphone, before the boost. Steady hum at -36 dB is still the room and at -34 dB
// it is taken for an instrument, with the boost on as with it off; with it on, the tuner hears all
// of it 24 dB louder (hum at -50 dB is heard at -26 dB, over the line, and is still the room).
test('the -35 dB line is at the microphone, whether the boost is on or not', () => {
  const binHz = 48000 / FFT;
  for (const boostDb of [0, BOOST_DB]) {
    const heard = (tones) => looksOf(6, () => ({ floorDb: -120 + boostDb, tones: tones.map(({ hz, db }) => ({ hz, db: db + boostDb })) }), boostDb);
    assertNotchesAt(noiseNotches(heard([{ hz: 100, db: -36 }]), 48000, FFT), [100], binHz);
    assertNotchesAt(noiseNotches(heard([{ hz: 50, db: -50 }, { hz: 150, db: -60 }]), 48000, FFT), [50, 150], binHz);
    const loud = noiseNotches(heard([{ hz: 50, db: -60 }, { hz: 100, db: -34 }]), 48000, FFT);
    assert.equal(loud.notches, null, `boost ${boostDb} dB: -34 dB at the microphone`);
    assert.ok(Math.abs(loud.loud - 100) <= binHz, `loud at ${loud.loud} Hz`);
  }
});

// A steady tone is there in nearly every look: one missing from two looks in twenty still gets its
// notch; missing from three it came and went (a note, a voice), and gets none.
test('a notch needs its tone in nine looks in ten', () => {
  const binHz = 48000 / FFT;
  for (const [missing, notched] of [
    [[9, 11], [50, 1234]],
    [[8, 10, 12], [50]],
  ]) {
    const learning = looksOf(20, (k) => ({ tones: [{ hz: 50, db: -70 }, ...(missing.includes(k) ? [] : [{ hz: 1234, db: -80 }])] }));
    assertNotchesAt(noiseNotches(learning, 48000, FFT), notched, binHz);
  }
});

// A steady tone also holds its level. Over 35 looks (a learning's worth), a tone may drift 2.4 dB
// from the middle of the first third of the looks to the middle of the last, but one that fades (a
// string still ringing) or swells by 3.6 dB is a note, not the room, and gets no notch. Neither is
// loud enough to be refused: it is simply left alone, and the hum is still notched.
test('a tone that fades or swells by more than 3 dB over the looks gets no notch', () => {
  const binHz = 48000 / FFT;
  const learning = (dbPerLook) => looksOf(35, (k) => ({ tones: [{ hz: 60, db: -70 }, { hz: 110, db: -50 + dbPerLook * k }] }));
  for (const [dbPerLook, notched] of [
    [-0.1, [60, 110]],
    [0.1, [60, 110]],
    [-0.15, [60]],
    [0.15, [60]],
    [-0.6, [60]],
  ]) {
    assertNotchesAt(noiseNotches(learning(dbPerLook), 48000, FFT), notched, binHz);
  }
});

// With more steady tones than MAX_NOTCHES, the most prominent are notched (still in Hz order).
test(`more than ${MAX_NOTCHES} tones: the ${MAX_NOTCHES} most prominent are notched`, () => {
  assert.equal(MAX_NOTCHES, 8);
  const hz = [55, 130, 247, 400, 610, 880, 1200, 1500, 2100, 2750, 3300, 4400];
  const db = [-62, -50, -90, -58, -74, -94, -54, -82, -66, -86, -70, -78];
  const tones = hz.map((h, k) => ({ hz: h, db: db[k] }));
  const kept = tones.filter((t) => t.db >= -78).map((t) => t.hz); // the 8 that stand furthest out of the flat floor
  assert.equal(kept.length, MAX_NOTCHES);
  for (const sr of RATES) assertNotchesAt(noiseNotches(once(spectrum({ sampleRate: sr, tones })), sr, FFT), kept, sr / FFT);
});

// "Strongest" is prominence over the spectrum around a peak, not level: a loud tone on a raised
// stretch of spectrum stands out less than quieter tones on a quiet floor, and is the one dropped.
test('the notches kept are the most prominent, not the loudest', () => {
  const binHz = 48000 / FFT;
  const quiet = [100, 300, 500, 700, 900, 1100, 1300, 1500].map((hz, k) => ({ hz, db: -80 - k })); // 33-40 dB out
  const shape = (hz) => (Math.abs(hz - 2500) < 80 ? -70 : -120);
  const loudest = { hz: 2500, db: -45 }; // 25 dB out of its stretch
  assertNotchesAt(noiseNotches(once(spectrum({ shape, tones: [loudest] })), 48000, FFT), [2500], binHz);
  assertNotchesAt(noiseNotches(once(spectrum({ shape, tones: [...quiet, loudest] })), 48000, FFT), quiet.map((t) => t.hz), binHz);
});

// Two peaks a few bins apart share one notch, at the more prominent; tones farther apart get one each.
test('peaks within a few bins share one notch, at the more prominent', () => {
  const binHz = 48000 / FFT;
  const at = (bin, db) => ({ hz: bin * binHz, db });
  assertNotchesAt(noiseNotches(once(spectrum({ tones: [at(683, -60), at(686, -70)] })), 48000, FFT), [683 * binHz], binHz);
  assertNotchesAt(noiseNotches(once(spectrum({ tones: [at(683, -70), at(686, -60)] })), 48000, FFT), [686 * binHz], binHz);
  assertNotchesAt(noiseNotches(once(spectrum({ tones: [at(683, -60), at(693, -70)] })), 48000, FFT), [683 * binHz, 693 * binHz], binHz);
});

// Bin i is at i × sampleRate / fftSize Hz whatever the device rate and analyser size, so 60 Hz hum
// is found at 60 Hz on every device.
test('notch frequencies follow the sample rate and the analyser size', () => {
  const tones = [60, 120, 180, 1234].map((hz) => ({ hz, db: -70 }));
  for (const [sr, fftSize] of [
    [96000, 32768],
    [48000, 16384],
    [44100, 65536],
    [22050, 8192],
  ]) {
    const result = noiseNotches(once(spectrum({ sampleRate: sr, fftSize, tones })), sr, fftSize);
    assertNotchesAt(result, [60, 120, 180, 1234], sr / fftSize);
  }
});

// ---- parseNotches ----

// What noiseNotches() learnt comes back from its JSON unchanged; "[]" (a filter that heard no steady
// tone: just the high-pass) comes back as [], not as "no filter".
test('parseNotches reads stored notches back, and "[]" as an empty list', () => {
  const { notches } = noiseNotches(once(spectrum({ tones: [50, 100, 1234].map((hz) => ({ hz, db: -70 })) })), 48000, FFT);
  assert.equal(notches.length, 3);
  assert.deepEqual(parseNotches(JSON.stringify(notches)), notches);
  assert.deepEqual(parseNotches('[]'), []);
  assert.deepEqual(parseNotches(' [ ] \n'), []);
  assert.deepEqual(parseNotches('[{"hz":50,"q":25},{"hz":4999.5,"q":250}]'), [
    { hz: 50, q: 25 },
    { hz: 4999.5, q: 250 },
  ]);
});

// Nothing stored, or text that is not JSON, means no noise filter.
test('parseNotches gives null for nothing stored or malformed JSON', () => {
  for (const text of [null, undefined, '', '  ', 'undefined', 'NaN', '[{"hz":50,"q":25}', "[{'hz':50,'q':25}]", 'hz=50&q=25']) {
    assert.equal(parseNotches(text), null, JSON.stringify(text));
  }
});

// JSON that is not a list of notches is no filter either.
test('parseNotches gives null for JSON that is not a list', () => {
  for (const text of ['null', '{}', '{"hz":50,"q":25}', '"[]"', '42', 'true', '{"0":{"hz":50,"q":25},"length":1}']) {
    assert.equal(parseNotches(text), null, text);
  }
});

// One bad entry drops the whole stored filter rather than applying part of it: a hz or q that is
// missing, not a number, not positive, not finite or out of range, or an entry that is no object.
test('parseNotches gives null when any entry has a bad hz or q', () => {
  const good = { hz: 50, q: 25 };
  const bad = [
    {},
    { q: 25 },
    { hz: 50 },
    { hz: '50', q: 25 },
    { hz: 50, q: '25' },
    { hz: null, q: 25 },
    { hz: true, q: 25 },
    { hz: 0, q: 25 },
    { hz: -50, q: 25 },
    { hz: 24000, q: 25 },
    { hz: 1e6, q: 25 },
    { hz: 50, q: 0 },
    { hz: 50, q: -25 },
    { hz: 50, q: 10000 },
    { hz: 50, q: 1e9 },
    null,
    50,
    'hum',
    [50, 25],
  ];
  for (const entry of bad) assert.equal(parseNotches(JSON.stringify([good, entry])), null, JSON.stringify(entry));
  // JSON numbers too large for a double read as Infinity.
  assert.equal(parseNotches('[{"hz":1e400,"q":25}]'), null);
  assert.equal(parseNotches('[{"hz":50,"q":1e400}]'), null);
});

// More notches than noiseNotches() ever learns is no filter.
test(`parseNotches takes up to ${MAX_NOTCHES} notches and rejects more`, () => {
  const list = (n) => Array.from({ length: n }, (_, k) => ({ hz: 50 * (k + 1), q: 25 * (k + 1) }));
  assert.deepEqual(parseNotches(JSON.stringify(list(MAX_NOTCHES))), list(MAX_NOTCHES));
  assert.equal(parseNotches(JSON.stringify(list(MAX_NOTCHES + 1))), null);
  assert.equal(parseNotches(JSON.stringify(list(50))), null);
});

// Only hz and q of each stored notch are kept.
test('parseNotches keeps only hz and q', () => {
  assert.deepEqual(parseNotches('[{"hz":50,"q":25,"db":-60,"label":"hum"},{"q":250,"hz":1000.49}]'), [
    { hz: 50, q: 25 },
    { hz: 1000.49, q: 250 },
  ]);
});

// ---- TunerInput: the chain ----

// With no options the microphone goes through the boost at unity gain straight to output: null
// notches mean no noise filter.
test('a new TunerInput passes the microphone through the boost at unity gain to output', () => {
  const ctx = new FakeContext();
  const mic = ctx.createMediaStreamSource();
  const input = new TunerInput(ctx, mic);
  const [boost, ...filters] = chainOf(mic, input.output);
  assert.equal(boost.kind, 'gain');
  assert.equal(boost.gain.value, 1);
  assert.equal(filters.length, 0);
  assert.deepEqual(input.output.outputs, []);
  assert.equal(connections(ctx), 2);
});

// Built with the stored settings: microphone → boost (+24 dB) → 15 Hz high-pass → a notch per
// stored tone, at its Hz and Q → output.
test('built with boost and notches: mic → +24 dB → 15 Hz high-pass → the notches → output', () => {
  const ctx = new FakeContext();
  const mic = ctx.createMediaStreamSource();
  const notches = [
    { hz: 50, q: 25 },
    { hz: 100, q: 50 },
    { hz: 1234.5, q: 250 },
  ];
  const input = new TunerInput(ctx, mic, { boost: true, notches });
  const [boost, highPass, ...rest] = chainOf(mic, input.output);
  assert.equal(boost.kind, 'gain');
  assert.equal(boost.gain.value, 10 ** (24 / 20));
  assert.deepEqual([highPass.type, highPass.frequency.value], ['highpass', 15]);
  assert.deepEqual(rest.map(filterOf).sort(byHz), notchFilters(notches));
  assert.equal(connections(ctx), 6);
});

// The high-pass is a Butterworth. A BiquadFilterNode reads a high-pass's Q in dB, so Q is
// 20·log10(1/√2), about -3.01 dB (not 1/√2 itself, which would make it peak by 1.7 dB near 20 Hz):
// 3 dB down at 15 Hz, never above 0 dB, so the lowest notes are not lifted, and 7.8 dB down at 10 Hz.
test('the high-pass is a Butterworth: Q in dB, 3 dB down at 15 Hz and no bump above', () => {
  for (const sr of RATES) {
    const ctx = new FakeContext({ sampleRate: sr });
    const mic = ctx.createMediaStreamSource();
    const input = new TunerInput(ctx, mic, { notches: [] });
    const [, highPass] = chainOf(mic, input.output);
    assert.equal(highPass.type, 'highpass');
    assert.ok(Math.abs(highPass.Q.value - 20 * Math.log10(Math.SQRT1_2)) < 1e-9, `Q ${highPass.Q.value}`);
    assert.ok(Math.abs(highPassDb(highPass, 15, sr) + 3.0103) < 0.01, `${highPassDb(highPass, 15, sr).toFixed(2)} dB at 15 Hz`);
    assert.ok(Math.abs(highPassDb(highPass, 10, sr) + 7.83) < 0.05, `${highPassDb(highPass, 10, sr).toFixed(2)} dB at 10 Hz`);
    for (let hz = 15; hz < sr / 2; hz *= 1.02) {
      assert.ok(highPassDb(highPass, hz, sr) <= 1e-6, `${highPassDb(highPass, hz, sr).toFixed(3)} dB at ${hz.toFixed(1)} Hz`);
    }
  }
});

// setBoost turns the +24 dB boost on and off on the same node, without rebuilding anything.
test('setBoost switches the boost between +24 dB and unity, leaving the chain alone', () => {
  const ctx = new FakeContext();
  const mic = ctx.createMediaStreamSource();
  const input = new TunerInput(ctx, mic, { notches: [{ hz: 50, q: 25 }] });
  const before = chainOf(mic, input.output);
  const made = ctx.nodes.length;
  for (const [on, gain] of [
    [true, boostGain(true)],
    [false, 1],
    ['yes', boostGain(true)],
    [0, 1],
    [1, boostGain(true)],
    [undefined, 1],
  ]) {
    input.setBoost(on);
    assert.equal(before[0].gain.value, gain, `setBoost(${on})`);
    assert.deepEqual(chainOf(mic, input.output), before);
  }
  assert.equal(ctx.nodes.length, made, 'no node was made');
});

// Learning again replaces the notch filters: the old ones are cut loose, the new chain is the only
// path from the microphone to output, and the boost keeps its setting.
test('setNotches rebuilds the filters, mic → boost → filters → output staying the only path', () => {
  const ctx = new FakeContext();
  const mic = ctx.createMediaStreamSource();
  const first = [
    { hz: 50, q: 25 },
    { hz: 150, q: 75 },
    { hz: 2400, q: 250 },
  ];
  const input = new TunerInput(ctx, mic, { boost: true, notches: first });
  const old = chainOf(mic, input.output).slice(1);
  assert.equal(old.length, 4);
  const second = [
    { hz: 60, q: 30 },
    { hz: 180, q: 90 },
  ];
  input.setNotches(second);
  const chain = chainOf(mic, input.output);
  const [boost, highPass, ...notches] = chain;
  assert.equal(boost.gain.value, boostGain(true));
  assert.deepEqual([highPass.type, highPass.frequency.value], ['highpass', 15]);
  assert.deepEqual(notches.map(filterOf).sort(byHz), notchFilters(second));
  for (const filter of old) {
    if (!chain.includes(filter)) assert.deepEqual(filter.outputs, [], `an old ${filter.type} filter still feeds something`);
  }
  assert.equal(connections(ctx), 5);
});

// [] is a noise filter that heard no steady tone: just the 15 Hz high-pass against rumble. null, or
// anything else that is not a list, is no noise filter: the boost feeds output directly.
test('setNotches([]) leaves only the 15 Hz high-pass; null or a non-list removes the filter', () => {
  const ctx = new FakeContext();
  const mic = ctx.createMediaStreamSource();
  const input = new TunerInput(ctx, mic, { notches: [{ hz: 50, q: 25 }] });
  input.setNotches([]);
  const [, highPass, ...rest] = chainOf(mic, input.output);
  assert.deepEqual([highPass.type, highPass.frequency.value], ['highpass', 15]);
  assert.equal(rest.length, 0);
  assert.equal(connections(ctx), 3);
  for (const off of [null, undefined, {}, '[{"hz":50,"q":25}]', 50]) {
    input.setNotches([{ hz: 50, q: 25 }]);
    input.setNotches(off);
    assert.equal(chainOf(mic, input.output).length, 1, `setNotches(${JSON.stringify(off)}) left a filter`);
    assert.equal(connections(ctx), 2);
  }
});

// A stored notch the device cannot filter (at or above its Nyquist frequency, say one learnt at
// 48 kHz used at 8 kHz, or not a positive Hz) is skipped; the rest still filter.
test('notches at or above the Nyquist frequency, or not positive, are skipped', () => {
  const ctx = new FakeContext({ sampleRate: 8000 });
  const mic = ctx.createMediaStreamSource();
  const notches = [
    { hz: 50, q: 25 },
    { hz: 4000, q: 250 },
    { hz: 4600, q: 250 },
    { hz: 0, q: 10 },
    { hz: -60, q: 30 },
    { hz: NaN, q: 30 },
    { hz: 3990, q: 250 },
  ];
  const input = new TunerInput(ctx, mic, { notches });
  const [, highPass, ...rest] = chainOf(mic, input.output);
  assert.equal(highPass.type, 'highpass');
  assert.deepEqual(rest.map(filterOf).sort(byHz), notchFilters([notches[0], notches[6]]));
});

// The pitch detector and the strobe listen to `output`: rebuilding the filter or switching the
// boost never cuts them (or the microphone) off, and no stray connection builds up.
test('rebuilds keep the microphone and whatever listens to output connected', () => {
  const ctx = new FakeContext();
  const mic = ctx.createMediaStreamSource();
  const input = new TunerInput(ctx, mic);
  const detector = ctx.createAnalyser();
  const strobe = new FakeNode(ctx, 'strobe');
  input.output.connect(detector);
  input.output.connect(strobe);
  const steps = [[{ hz: 50, q: 25 }], null, [], [{ hz: 60, q: 30 }, { hz: 120, q: 60 }], [{ hz: 60, q: 30 }], null];
  for (const [k, notches] of steps.entries()) {
    input.setNotches(notches);
    input.setBoost(k % 2 === 0);
    assert.deepEqual(input.output.outputs, [detector, strobe], `step ${k}`);
    const chain = chainOf(mic, input.output);
    assert.equal(chain.length, 1 + (notches ? 1 + notches.length : 0), `step ${k}`);
    assert.equal(connections(ctx), chain.length + 1 + 2, `step ${k}: stray connections`);
  }
});

// ---- TunerInput.learnNoise ----

// The learning listens for NOISE_LEARN_SECONDS of audio time (the four seconds the tuner asks the
// player to keep quiet for), or for `seconds`, from whenever it starts, looking after each wait. A
// new analyser's frame starts out silent, so the first look waits until it holds a whole frame of
// the room (32768 samples: 683 ms at 48 kHz, 744 ms at 44.1 kHz); the rest follow every 100 ms.
test('learnNoise listens for NOISE_LEARN_SECONDS (4 s) of audio time, or for `seconds`', async () => {
  assert.equal(NOISE_LEARN_SECONDS, 4);
  for (const [seconds, startMs, sampleRate] of [
    [undefined, 0, 48000],
    [1, 0, 48000],
    [2.5, 12500, 48000],
    [undefined, 0, 44100],
  ]) {
    const ctx = new FakeContext({ startMs, sampleRate });
    const input = new TunerInput(ctx, ctx.createMediaStreamSource());
    const { wait, waits } = clockWait(ctx);
    const result = await input.learnNoise({ seconds, wait });
    const wanted = seconds ?? NOISE_LEARN_SECONDS;
    const listened = (ctx.ms - startMs) / 1000;
    assert.ok(listened >= wanted && listened < wanted + waits.at(-1) / 1000, `listened ${listened} s, wanted ${wanted} s`);
    assert.ok(waits.length > 1, 'it looks more than once');
    assert.equal(ctx.analysers[0].looks, waits.length, 'one look after each wait');
    assert.equal(waits[0], Math.ceil((1000 * ctx.analysers[0].fftSize) / sampleRate), 'the first look waits for a whole frame');
    assert.ok(waits.slice(1).every((ms) => ms === 100), `waits ${waits.join(', ')} ms`);
    assert.deepEqual(result, { notches: [], loud: null });
  }
});

// learnNoise judges look by look, through noiseNotches() of the looks as it heard them. A steady
// -45 dB hum is the room and gets its notch. A note at -40 dB in one look in four (under the
// instrument line) and a -80 dB whine in one look in four come and go: neither gets a notch, though
// an average of the looks would hold them both, standing well out of the room.
test('learnNoise notches only what is there in nearly every look, through noiseNotches() of its looks', async () => {
  const tones = (look) => [
    { hz: 60, db: -45 },
    ...(look % 4 === 0 ? [{ hz: 880, db: -40 }] : []),
    ...(look % 4 === 2 ? [{ hz: 2000, db: -80 }] : []),
  ];
  const ctx = new FakeContext({ room: makeRoom({ jitterDb: 2, seed: 5, tones }) });
  const input = new TunerInput(ctx, ctx.createMediaStreamSource());
  const result = await input.learnNoise({ wait: clockWait(ctx).wait });
  const [analyser] = ctx.analysers;
  assert.ok(analyser.looks >= 8);
  assertNotchesAt(result, [60], ctx.sampleRate / analyser.fftSize);
  // The same looks again, as noiseNotches() takes them.
  const replay = makeRoom({ jitterDb: 2, seed: 5, tones });
  const looks = Array.from({ length: analyser.looks }, (_, k) => {
    const db = new Float32Array(analyser.frequencyBinCount);
    replay(db, ctx.sampleRate / analyser.fftSize, k);
    return { db, boostDb: 0 };
  });
  assert.deepEqual(result, noiseNotches(looks, ctx.sampleRate, analyser.fftSize));
});

// The noise filter switched on while a string still rings, over quiet hum. Plucked hard (-30 dB in
// the first look, fading 0.6 dB a look as a plucked string does) it is an instrument, however quiet
// it has become by the end. Plucked softly (-45 dB) it is never that loud, but it fades, so its
// partials are left alone and the notches go to the hum.
test('learnNoise refuses a string still ringing loud, and leaves a soft one alone', async () => {
  const binHz = 48000 / FFT;
  const ringing = (startDb) => (look) => [
    { hz: 50, db: -75 },
    { hz: 100, db: -80 },
    { hz: 150, db: -83 },
    ...[110, 220, 330, 440].map((hz, k) => ({ hz, db: startDb - 4 * k - 0.6 * look })),
  ];
  const learn = async (startDb) => {
    const ctx = new FakeContext({ room: makeRoom({ jitterDb: 2, tones: ringing(startDb) }) });
    return new TunerInput(ctx, ctx.createMediaStreamSource()).learnNoise({ wait: clockWait(ctx).wait });
  };
  const loud = await learn(-30);
  assert.equal(loud.notches, null);
  assert.ok(Math.abs(loud.loud - 110) <= binHz, `loud at ${loud.loud} Hz`);
  assertNotchesAt(await learn(-45), [50, 100, 150], binHz);
});

// learnNoise tells noiseNotches() which looks it heard with the boost on, so the instrument line
// stays at the microphone: hum at -50 dB there (-26 dB heard with the boost) is the room, and a note
// at -34 dB is an instrument, with the boost on, off, or switched either way meanwhile. The fake
// analyser hears the room 24 dB louder with the boost on, and, as a real one's frame reaches back
// 0.68 s (weighted to its middle), it goes on hearing the boost as it was for 0.34 s after a switch:
// those looks are left out, so hum still boosted just after the boost is switched off is not taken
// for a note.
test('learnNoise judges what it heard at the microphone, with the boost on, off or switched meanwhile', async () => {
  const binHz = 48000 / FFT;
  const learn = async ({ boost, switchAt = 0, tones }) => {
    let switchedMs = Infinity;
    const atMicrophone = makeRoom({ jitterDb: 2, tones });
    const room = (array, binHz, look) => {
      atMicrophone(array, binHz, look);
      const heardBoost = ctx.ms - 340 < switchedMs ? boost : !boost;
      if (heardBoost) for (let i = 0; i < array.length; i++) array[i] += BOOST_DB;
    };
    const ctx = new FakeContext({ room });
    const input = new TunerInput(ctx, ctx.createMediaStreamSource(), { boost });
    const { wait } = clockWait(ctx, (n) => {
      if (n !== switchAt) return;
      input.setBoost(!boost);
      switchedMs = ctx.ms;
    });
    return input.learnNoise({ wait });
  };
  const hum = [
    { hz: 50, db: -50 },
    { hz: 100, db: -56 },
  ];
  for (const [boost, switchAt] of [
    [false, 0],
    [true, 0],
    [false, 15],
    [true, 15],
  ]) {
    const how = `boost ${boost}${switchAt ? `, switched at wait ${switchAt}` : ''}`;
    assertNotchesAt(await learn({ boost, switchAt, tones: hum }), [50, 100], binHz);
    const played = await learn({ boost, switchAt, tones: [...hum, { hz: 294, db: -34 }] });
    assert.equal(played.notches, null, how);
    assert.ok(Math.abs(played.loud - 294) <= binHz, `${how}: loud at ${played.loud} Hz`);
  }
});

// A cancelled learning (switched off, or the tuner stopped) resolves null at the next look, looks no
// further, and takes its analyser off the boost.
test('learnNoise resolves null once cancelled, without looking again', async () => {
  for (const cancelAt of [1, 3, 20]) {
    const ctx = new FakeContext({ room: makeRoom({ tones: [{ hz: 50, db: -60 }] }) });
    const mic = ctx.createMediaStreamSource();
    const input = new TunerInput(ctx, mic);
    let asked = 0;
    const result = await input.learnNoise({ wait: clockWait(ctx).wait, isCancelled: () => ++asked >= cancelAt });
    assert.equal(result, null, `cancelled at ask ${cancelAt}`);
    assert.equal(asked, cancelAt, 'asked again after the cancellation');
    assert.equal(ctx.analysers[0].looks, cancelAt - 1, 'looked after the cancellation');
    assert.equal(chainOf(mic, input.output).length, 1);
    assert.equal(connections(ctx), 2, 'the analyser is still connected');
  }
});

// The tuner closing its audio context while the room is being learnt ends the learning with null.
test('learnNoise resolves null when the audio context closes meanwhile', async () => {
  const ctx = new FakeContext({ room: makeRoom({ tones: [{ hz: 50, db: -60 }] }) });
  const input = new TunerInput(ctx, ctx.createMediaStreamSource());
  const { wait } = clockWait(ctx, (n) => {
    if (n === 5) ctx.state = 'closed';
  });
  assert.equal(await input.learnNoise({ wait }), null);
  assert.equal(ctx.analysers[0].looks, 4);
});

// With no time to listen there is nothing to learn from: null (could not listen), not an empty
// filter, and no look at the room.
test('learnNoise with no time to listen resolves null without looking', async () => {
  for (const seconds of [0, -1, NaN]) {
    const ctx = new FakeContext();
    const mic = ctx.createMediaStreamSource();
    const input = new TunerInput(ctx, mic);
    const { wait, waits } = clockWait(ctx);
    assert.equal(await input.learnNoise({ seconds, wait }), null, `seconds: ${seconds}`);
    assert.equal(waits.length, 0);
    assert.equal(ctx.analysers[0].looks, 0);
    assert.equal(connections(ctx), 2, 'the analyser is still connected');
  }
});

// The learning hears the room after the boost and before any notch, so it learns what the notches
// are to remove; its analyser feeds nothing, and once done it is gone and the chain is as before.
test('learnNoise listens at the boost, before the notches, and leaves the chain as it was', async () => {
  const ctx = new FakeContext();
  const mic = ctx.createMediaStreamSource();
  const notches = [
    { hz: 50, q: 25 },
    { hz: 100, q: 50 },
  ];
  const input = new TunerInput(ctx, mic, { boost: true, notches });
  const before = chainOf(mic, input.output);
  const [boost, highPass] = before;
  let checked = false;
  const { wait } = clockWait(ctx, (n) => {
    if (n !== 1) return;
    const [analyser] = ctx.analysers;
    assert.equal(boost.outputs.length, 2);
    assert.ok(boost.outputs.includes(highPass) && boost.outputs.includes(analyser), 'the boost feeds the filter and the analyser');
    const feeding = ctx.nodes.filter((node) => node.outputs.includes(analyser));
    assert.ok(feeding.length === 1 && feeding[0] === boost, 'something other than the boost feeds the analyser');
    assert.equal(analyser.outputs.length, 0, 'the analyser feeds something');
    checked = true;
  });
  await input.learnNoise({ wait });
  assert.ok(checked);
  assert.deepEqual(chainOf(mic, input.output), before);
  assert.equal(connections(ctx), before.length + 1, 'the analyser is still connected');
  assert.equal(boost.gain.value, boostGain(true));
  assert.deepEqual(before.slice(2).map(filterOf).sort(byHz), notchFilters(notches));
});

// Digital silence reads -Infinity dB: such bins count as no power, so a silent input learns an
// empty filter, and a silent look or two among the others (in the first third, the middle and the
// last) neither hides the hum nor upsets its level.
test('learnNoise counts -Infinity (silent) bins as no power', async () => {
  const silent = new FakeContext({ room: (array) => array.fill(-Infinity) });
  const nothing = await new TunerInput(silent, silent.createMediaStreamSource()).learnNoise({ wait: clockWait(silent).wait });
  assert.deepEqual(nothing, { notches: [], loud: null });

  const hum = makeRoom({ jitterDb: 2, tones: [{ hz: 50, db: -60 }] });
  for (const quiet of [[3], [17], [30, 33]]) {
    const ctx = new FakeContext({ room: (array, binHz, look) => (quiet.includes(look) ? array.fill(-Infinity) : hum(array, binHz, look)) });
    const result = await new TunerInput(ctx, ctx.createMediaStreamSource()).learnNoise({ wait: clockWait(ctx).wait });
    assertNotchesAt(result, [50], 48000 / FFT);
  }
});

// An instrument played while learning: nothing is learnt, and `loud` says where it was, at the
// device's own sample rate.
test('learnNoise reports an instrument heard meanwhile instead of learning', async () => {
  const sr = 44100;
  const tones = [
    { hz: 50, db: -70 },
    { hz: 220, db: -20 },
    { hz: 440, db: -27 },
  ];
  const ctx = new FakeContext({ sampleRate: sr, room: makeRoom({ jitterDb: 3, tones }) });
  const result = await new TunerInput(ctx, ctx.createMediaStreamSource()).learnNoise({ wait: clockWait(ctx).wait });
  assert.equal(result.notches, null);
  assert.ok(Math.abs(result.loud - 220) <= sr / FFT, `loud at ${result.loud} Hz`);
});

// The filter can be rebuilt while the room is being learnt (which already takes the analyser off
// the boost): the learning still ends without throwing, and leaves no stray connection.
test('learnNoise survives the chain being rebuilt while it listens', async () => {
  const ctx = new FakeContext({ room: makeRoom({ tones: [{ hz: 50, db: -60 }] }) });
  const mic = ctx.createMediaStreamSource();
  const input = new TunerInput(ctx, mic);
  const { wait } = clockWait(ctx, (n) => {
    if (n === 3) input.setNotches([{ hz: 60, q: 30 }]);
  });
  await assert.doesNotReject(input.learnNoise({ wait }));
  const [, highPass, ...rest] = chainOf(mic, input.output);
  assert.equal(highPass.type, 'highpass');
  assert.deepEqual(rest.map(filterOf), notchFilters([{ hz: 60, q: 30 }]));
  assert.equal(connections(ctx), 4);
});

// End to end: what the room taught is stored as JSON, read back and built into the filter.
test('a learnt filter survives storage and builds the same notches', async () => {
  const tones = [
    { hz: 50, db: -66 },
    { hz: 100, db: -72 },
    { hz: 1234, db: -80 },
  ];
  const ctx = new FakeContext({ room: makeRoom({ jitterDb: 3, tones }) });
  const mic = ctx.createMediaStreamSource();
  const input = new TunerInput(ctx, mic);
  const { notches } = await input.learnNoise({ wait: clockWait(ctx).wait });
  assertNotchesAt({ notches, loud: null }, [50, 100, 1234], 48000 / FFT);
  const restored = parseNotches(JSON.stringify(notches));
  assert.deepEqual(restored, notches);
  input.setNotches(restored);
  const [, highPass, ...rest] = chainOf(mic, input.output);
  assert.deepEqual([highPass.type, highPass.frequency.value], ['highpass', 15]);
  assert.deepEqual(rest.map(filterOf).sort(byHz), notchFilters(notches));
});
