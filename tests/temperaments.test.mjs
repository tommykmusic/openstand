import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPERAMENTS, temperamentById, temperamentOffsets } from '../src/audio/temperaments.js';

// Every expectation below is built from frequency ratios and commas, not from the module's tables.
const cents = (ratio) => 1200 * Math.log2(ratio);
const PURE_FIFTH = cents(3 / 2); // 701.955
const PURE_THIRD = cents(5 / 4); // 386.314
const MINOR_THIRD = cents(6 / 5); // 315.641
const DITONE = cents(81 / 64); // 407.820: the Pythagorean major third, four pure fifths less two octaves
const SYNTONIC = cents(81 / 80); // 21.506: the ditone over the pure third
const PYTHAGOREAN = cents(3 ** 12 / 2 ** 19); // 23.460: twelve pure fifths over seven octaves
const SCHISMA = cents(32805 / 32768); // 1.954: the Pythagorean comma over the syntonic
const CHROMATIC_SEMITONE = cents(25 / 24); // 70.672: the pure major third over the pure minor third

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const PC = Object.fromEntries(NAMES.map((name, pc) => [name, pc]));
// The circle of fifths from C; each fifth is named by its lower note.
const CIRCLE = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'Eb', 'Bb', 'F'];
const ROOTS = NAMES.map((_, pc) => pc);
const IDS = TEMPERAMENTS.map((t) => t.id);
const ZEROS = new Array(12).fill(0);

// Cents from one note up to another within the octave (names or pitch classes), from the offsets.
function up(offsets, low, high) {
  const a = typeof low === 'string' ? PC[low] : low;
  const b = typeof high === 'string' ? PC[high] : high;
  return 100 * ((b - a + 12) % 12) + offsets[b] - offsets[a];
}

const third = (offsets, note) => up(offsets, note, (PC[note] + 4) % 12);

function close(actual, expected, message, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} cents, expected ${expected}`);
}

// Twelve fifths keyed by their lower note: those from the notes in `narrow` are `by` cents narrower
// than pure, the others pure; `extra` sets single fifths (a wolf).
function fifths(narrow, by, extra = {}) {
  const sizes = Object.fromEntries(CIRCLE.map((note) => [note, narrow.includes(note) ? PURE_FIFTH - by : PURE_FIFTH]));
  return { ...sizes, ...extra };
}

// Every fifth of a temperament against `expected`, on every root (the pattern moves with the tonic).
function assertFifths(id, expected) {
  const total = CIRCLE.reduce((sum, note) => sum + expected[note], 0);
  close(total, 8400, `${id}: the fifths described close the circle at seven octaves`, 1e-6);
  for (const root of ROOTS) {
    const offsets = temperamentOffsets(id, root);
    for (const note of CIRCLE) {
      const low = (PC[note] + root) % 12;
      close(up(offsets, low, (low + 7) % 12), expected[note], `${id} on ${NAMES[root]}: the fifth on ${NAMES[low]}`);
    }
  }
}

// The ratio 2^a·3^b·5^c (|b| ≤ 4, |c| ≤ 3) that an interval of `size` cents (0 to 1200) is, or null.
function fiveLimit(size) {
  for (let b = -4; b <= 4; b++) {
    for (let c = -3; c <= 3; c++) {
      const reduced = (((b * cents(3) + c * cents(5)) % 1200) + 1200) % 1200;
      if (Math.abs(reduced - size) < 1e-6) return { b, c };
    }
  }
  return null;
}

// The setting stores the id; the picker and the meter show the label, so neither may repeat. There is
// no code beside the name: the meter shows the temperament by its name (main.js).
test('ids and labels are unique, every temperament has a label, and none has a code besides', () => {
  assert.ok(TEMPERAMENTS.length > 1);
  assert.equal(new Set(IDS).size, IDS.length, `repeated id in ${IDS}`);
  const labels = TEMPERAMENTS.map((t) => t.label);
  assert.equal(new Set(labels).size, labels.length, `repeated label in ${labels}`);
  for (const t of TEMPERAMENTS) {
    assert.match(t.id, /^\S+$/, `id ${t.id}`);
    assert.ok(typeof t.label === 'string' && t.label.trim() !== '', `${t.id} has no label`);
    assert.deepEqual(Object.keys(t).sort(), ['group', 'id', 'label', 'offsets'], `${t.id} has ${Object.keys(t)}`);
  }
});

// The picker's order: equal temperament first and on its own, then under one heading each, together,
// the meantones, the well temperaments by date (Werckmeister III 1691, Rameau 1726, Vallotti, Kirnberger
// III 1779, Young 1800, Kellner), and the just and Pythagorean tunings.
test('the picker lists equal temperament first, then each group together under its heading, the well temperaments by date', () => {
  assert.equal(TEMPERAMENTS[0].id, 'equal');
  assert.equal(TEMPERAMENTS[0].group, null);
  const groups = [];
  for (const t of TEMPERAMENTS.slice(1)) {
    assert.ok(typeof t.group === 'string' && t.group.trim() !== '', `${t.id} has no heading`);
    if (t.group === groups.at(-1)?.heading) groups.at(-1).ids.push(t.id);
    else groups.push({ heading: t.group, ids: [t.id] });
  }
  const headings = groups.map((g) => g.heading);
  assert.equal(new Set(headings).size, headings.length, `a group is split: ${headings}`);
  assert.deepEqual(
    groups.map((g) => g.ids),
    [
      ['meantone-4', 'meantone-6'],
      ['werckmeister-3', 'rameau', 'vallotti', 'kirnberger-3', 'young', 'kellner'],
      ['just-major', 'just-minor', 'pythagorean'],
    ],
  );
});

// Stored settings (and the e2e test) hold these ids, so renaming one would quietly drop a user's
// choice back to equal temperament.
test('every documented temperament is listed under its stored id, and temperamentById returns that entry', () => {
  const documented = [
    'equal',
    'meantone-4',
    'meantone-6',
    'kirnberger-3',
    'werckmeister-3',
    'young',
    'kellner',
    'vallotti',
    'rameau',
    'just-major',
    'just-minor',
    'pythagorean',
  ];
  for (const id of documented) assert.ok(IDS.includes(id), `${id} is missing`);
  for (const t of TEMPERAMENTS) assert.equal(temperamentById(t.id), t, t.id);
});

// Each temperament is twelve cents values by pitch class; temperamentOffsets on C is that table
// moved so that A is 0, and on any root it is twelve real numbers.
test('each temperament has twelve finite offsets, and temperamentOffsets gives twelve finite numbers on every root', () => {
  for (const t of TEMPERAMENTS) {
    assert.ok(Array.isArray(t.offsets) && t.offsets.length === 12, `${t.id}: ${t.offsets}`);
    assert.ok(t.offsets.every(Number.isFinite), `${t.id}: ${t.offsets}`);
    const onC = temperamentOffsets(t.id, 0);
    t.offsets.forEach((offset, pc) => close(onC[pc], offset - t.offsets[PC.A], `${t.id} ${NAMES[pc]}`));
    for (const root of ROOTS) {
      const offsets = temperamentOffsets(t.id, root);
      assert.ok(Array.isArray(offsets) && offsets.length === 12, `${t.id} on ${NAMES[root]}`);
      assert.ok(offsets.every(Number.isFinite), `${t.id} on ${NAMES[root]}: ${offsets}`);
    }
  }
});

// Relative to the tonic each offset is the note's own distance from equal temperament, which stays
// under a quarter tone (any more and the note would sit nearer its neighbour).
test('with the tonic on A, every note is less than a quarter tone (50 cents) from equal temperament', () => {
  for (const id of IDS) {
    const offsets = temperamentOffsets(id, PC.A);
    offsets.forEach((offset, pc) => assert.ok(Math.abs(offset) < 50, `${id} ${NAMES[pc]}: ${offset}`));
  }
});

// Equal temperament is the reference itself, whatever the tonic.
test('equal temperament is all zeros, on every root', () => {
  assert.deepEqual(temperamentById('equal').offsets, ZEROS);
  assert.deepEqual(temperamentOffsets('equal'), ZEROS);
  for (const root of [...ROOTS, -5, 17, 2.5, NaN]) {
    assert.deepEqual(temperamentOffsets('equal', root), ZEROS, `root ${root}`);
  }
});

// An unknown id (an old or mistyped setting, a temperament's name, a prototype key) is not a
// temperament and plays as equal temperament, whatever the root.
test('unknown ids: temperamentById gives null and temperamentOffsets all zeros', () => {
  const unknown = [
    'no-such-temperament',
    '',
    'Equal',
    'WERCKMEISTER-3',
    'werckmeister',
    ' young',
    'Werckmeister III',
    'Just major',
    'toString',
    'constructor',
    '__proto__',
    'hasOwnProperty',
    undefined,
    null,
    0,
    NaN,
    {},
  ];
  for (const id of unknown) {
    assert.equal(temperamentById(id), null, `temperamentById(${String(id)})`);
    assert.deepEqual(temperamentOffsets(id), ZEROS, `temperamentOffsets(${String(id)})`);
    assert.deepEqual(temperamentOffsets(id, 7), ZEROS, `temperamentOffsets(${String(id)}, 7)`);
    assert.deepEqual(temperamentOffsets(id, NaN), ZEROS, `temperamentOffsets(${String(id)}, NaN)`);
  }
});

// Concert A stays the reference: whatever the temperament and its tonic, A reads 0 cents.
test('A is at 0 cents in every temperament on every root', () => {
  for (const id of IDS) {
    for (const root of ROOTS) close(temperamentOffsets(id, root)[PC.A], 0, `${id} on ${NAMES[root]}`, 1e-12);
  }
});

// The tonic moves to the root: every interval above the tonic is the same whichever note it is on.
test('temperamentOffsets moves the tonic to the root and keeps every interval above it', () => {
  for (const id of IDS) {
    const onC = temperamentOffsets(id, 0);
    for (const root of ROOTS) {
      const offsets = temperamentOffsets(id, root);
      for (let step = 1; step < 12; step++) {
        close(up(offsets, root, (root + step) % 12), up(onC, 0, step), `${id} on ${NAMES[root]}, ${step} semitones up`);
      }
    }
  }
});

// With the tonic on D, A is its pure fifth: D itself reads 1.955 cents flat of A's equal temperament
// and every scale note sits by its ratio from there.
test('just major on D: D reads a pure fifth below A and the scale follows from it', () => {
  const offsets = temperamentOffsets('just-major', PC.D);
  const tonic = -(PURE_FIFTH - 700);
  close(offsets[PC.D], tonic, 'D');
  const scale = { E: [2, 9 / 8], 'F#': [4, 5 / 4], G: [5, 4 / 3], A: [7, 3 / 2], B: [9, 5 / 3], 'C#': [11, 15 / 8] };
  for (const [note, [step, ratio]] of Object.entries(scale)) {
    close(offsets[PC[note]], tonic + cents(ratio) - 100 * step, note);
  }
});

// The root is a pitch class: whole octaves either way give the same tonic, a fractional root takes
// the nearest pitch class, and no root means C.
test('the root wraps by octaves, rounds to the nearest pitch class and defaults to C', () => {
  for (const id of ['werckmeister-3', 'just-minor', 'rameau']) {
    const on = (root) => temperamentOffsets(id, root);
    assert.deepEqual(on(12), on(0), `${id}: 12`);
    assert.deepEqual(on(24), on(0), `${id}: 24`);
    assert.deepEqual(on(-12), on(0), `${id}: -12`);
    assert.deepEqual(on(-1), on(11), `${id}: -1`);
    assert.deepEqual(on(-13), on(11), `${id}: -13`);
    assert.deepEqual(on(21), on(9), `${id}: 21`);
    assert.deepEqual(on(6.6), on(7), `${id}: 6.6`);
    assert.deepEqual(on(6.4), on(6), `${id}: 6.4`);
    assert.deepEqual(temperamentOffsets(id), on(0), `${id}: no root`);
    assert.deepEqual(on(undefined), on(0), `${id}: undefined`);
    assert.deepEqual(on(null), on(0), `${id}: null`);
    assert.notDeepEqual(on(1), on(0), `${id}: C♯ is not C`);
  }
});

// The offsets returned belong to the caller: changing them must not change the temperament.
test('temperamentOffsets returns a fresh array each call', () => {
  const table = [...temperamentById('kellner').offsets];
  for (const id of ['kellner', 'equal', 'no-such-temperament']) {
    const first = temperamentOffsets(id, 3);
    const copy = [...first];
    first.fill(99);
    assert.deepEqual(temperamentOffsets(id, 3), copy, id);
  }
  temperamentOffsets('kellner', 0).fill(-1);
  assert.deepEqual(temperamentById('kellner').offsets, table);
  assert.deepEqual(temperamentOffsets('equal'), ZEROS);
});

// Quarter-comma meantone: every fifth but the wolf G♯–E♭ a quarter syntonic comma narrow; the wolf
// takes what is left of seven octaves (737.6 cents).
test('quarter-comma meantone: eleven fifths a quarter syntonic comma narrow, the wolf G♯–E♭ closes the circle', () => {
  const good = PURE_FIFTH - SYNTONIC / 4;
  const others = CIRCLE.filter((note) => note !== 'G#');
  assertFifths('meantone-4', fifths(others, SYNTONIC / 4, { 'G#': 8400 - 11 * good }));
  close(up(temperamentOffsets('meantone-4'), 'G#', 'Eb'), 737.6, 'the wolf G♯–E♭', 0.05);
});

// What the quarter comma buys: four good fifths make a pure 5/4 third, C–E first; the four thirds
// across the wolf are diminished fourths (32/25), and the whole tone is the mean of the pure third.
test('quarter-comma meantone: C–E is a pure 386.3-cent third, like every third clear of the wolf', () => {
  const offsets = temperamentOffsets('meantone-4');
  close(up(offsets, 'C', 'E'), PURE_THIRD, 'C–E');
  close(up(offsets, 'C', 'E'), 386.3, 'C–E', 0.05);
  for (const note of ['C', 'G', 'D', 'A', 'E', 'Eb', 'Bb', 'F']) close(third(offsets, note), PURE_THIRD, `third on ${note}`);
  for (const note of ['B', 'F#', 'C#', 'G#']) close(third(offsets, note), cents(32 / 25), `third on ${note}`);
  close(up(offsets, 'C', 'D'), PURE_THIRD / 2, 'C–D');
  close(up(offsets, 'D', 'E'), PURE_THIRD / 2, 'D–E');
});

// In a regular temperament (one size of fifth, the wolf G♯–E♭ outside the chain) a note k fifths
// from A sits k × (fifth − 700) cents from equal temperament: E♭ at −6 fifths … G♯ at +5.
test('quarter-comma, sixth-comma and Pythagorean: a note k fifths from A is k × (fifth − 700) cents off', () => {
  const fromA = { Eb: -6, Bb: -5, F: -4, C: -3, G: -2, D: -1, A: 0, E: 1, B: 2, 'F#': 3, 'C#': 4, 'G#': 5 };
  const regular = [
    ['meantone-4', PURE_FIFTH - SYNTONIC / 4],
    ['meantone-6', PURE_FIFTH - SYNTONIC / 6],
    ['pythagorean', PURE_FIFTH],
  ];
  for (const [id, fifth] of regular) {
    const offsets = temperamentOffsets(id);
    for (const [note, k] of Object.entries(fromA)) close(offsets[PC[note]], k * (fifth - 700), `${id} ${note}`);
  }
  // The familiar quarter-comma table: E♭ +20.5 … G♯ −17.1 with A at 0.
  close(temperamentOffsets('meantone-4')[PC.Eb], 20.5, 'quarter-comma E♭', 0.05);
  close(temperamentOffsets('meantone-4')[PC['G#']], -17.1, 'quarter-comma G♯', 0.05);
});

// Sixth-comma meantone: the same with a sixth of the comma, so the good fifths are nearer pure, the
// thirds clear of the wolf a third of a comma wide, and the wolf milder (717.9 cents).
test('sixth-comma meantone: eleven fifths a sixth syntonic comma narrow, thirds a third of a comma wide, the wolf G♯–E♭', () => {
  const good = PURE_FIFTH - SYNTONIC / 6;
  const others = CIRCLE.filter((note) => note !== 'G#');
  assertFifths('meantone-6', fifths(others, SYNTONIC / 6, { 'G#': 8400 - 11 * good }));
  const offsets = temperamentOffsets('meantone-6');
  const wideThird = PURE_THIRD + SYNTONIC / 3;
  for (const note of ['C', 'G', 'D', 'A', 'E', 'Eb', 'Bb', 'F']) close(third(offsets, note), wideThird, `third on ${note}`);
  // Three major thirds stack to an octave, so the one across the wolf is the rest.
  for (const note of ['B', 'F#', 'C#', 'G#']) close(third(offsets, note), 1200 - 2 * wideThird, `third on ${note}`);
  close(up(offsets, 'G#', 'Eb'), 717.9, 'the wolf G♯–E♭', 0.05);
});

// Pythagorean: pure 3/2 fifths throughout but G♯–E♭, which is a whole Pythagorean comma narrow.
test('Pythagorean: eleven pure fifths and the wolf G♯–E♭ a Pythagorean comma narrow', () => {
  assertFifths('pythagorean', fifths([], 0, { 'G#': PURE_FIFTH - PYTHAGOREAN }));
  close(up(temperamentOffsets('pythagorean'), 'G#', 'Eb'), 678.5, 'the wolf G♯–E♭', 0.05);
});

// Pure fifths give the Pythagorean intervals: the ditone 81/64, the tone 9/8, the limma 256/243 and
// the apotome 2187/2048; the four thirds across the wolf fall a schisma short of pure.
test('Pythagorean: C–E is the ditone 81/64, C–D 9/8, E–F the limma and C–C♯ the apotome', () => {
  const offsets = temperamentOffsets('pythagorean');
  close(up(offsets, 'C', 'E'), DITONE, 'C–E');
  close(up(offsets, 'C', 'D'), cents(9 / 8), 'C–D');
  close(up(offsets, 'E', 'F'), cents(256 / 243), 'E–F');
  close(up(offsets, 'C', 'C#'), cents(2187 / 2048), 'C–C♯');
  for (const note of ['B', 'F#', 'C#', 'G#']) close(third(offsets, note), PURE_THIRD - SCHISMA, `third on ${note}`);
});

// Kirnberger III: C–G–D–A–E a quarter syntonic comma narrow, F♯–C♯ a schisma narrow, the rest pure
// (four quarter commas and a schisma make one Pythagorean comma, so there is no wolf).
test('Kirnberger III: C–G, G–D, D–A and A–E a quarter syntonic comma narrow, F♯–C♯ a schisma narrow, the rest pure', () => {
  assertFifths('kirnberger-3', fifths(['C', 'G', 'D', 'A'], SYNTONIC / 4, { 'F#': PURE_FIFTH - SCHISMA }));
});

// Hence its character: C–E is a pure 5/4, F♯–C♯ is all but equal-tempered, and D♭–F and A♭–C (four
// pure fifths each) are Pythagorean ditones.
test('Kirnberger III: C–E is pure, F♯–C♯ within a hundredth of a cent of 700, D♭–F and A♭–C ditones', () => {
  const offsets = temperamentOffsets('kirnberger-3');
  close(up(offsets, 'C', 'E'), PURE_THIRD, 'C–E');
  close(up(offsets, 'F#', 'C#'), 700, 'F♯–C♯', 0.01);
  close(third(offsets, 'C#'), DITONE, 'D♭–F');
  close(third(offsets, 'G#'), DITONE, 'A♭–C');
});

// Werckmeister III: C–G, G–D, D–A and B–F♯ a quarter Pythagorean comma narrow, the other eight pure.
test('Werckmeister III: C–G, G–D, D–A and B–F♯ a quarter Pythagorean comma narrow, the other eight fifths pure', () => {
  assertFifths('werckmeister-3', fifths(['C', 'G', 'D', 'B'], PYTHAGOREAN / 4));
});

// The published Werckmeister III table (cents from equal temperament, A at 0, tonic C) to 0.1 cent.
test('Werckmeister III on C with A = 0 matches the published offsets to 0.1 cent', () => {
  const published = { C: 11.7, 'C#': 2.0, D: 3.9, Eb: 5.9, E: 2.0, F: 9.8, 'F#': 0, G: 7.8, 'G#': 3.9, A: 0, Bb: 7.8, B: 3.9 };
  const offsets = temperamentOffsets('werckmeister-3', 0);
  for (const [note, value] of Object.entries(published)) close(offsets[PC[note]], value, note, 0.05);
});

// Its best thirds are C–E and F–A (three tempered fifths and a pure one: the ditone less three
// quarters of a comma); F♯–A♯, C♯–E♯ and G♯–B♯ stack four pure fifths into ditones.
test('Werckmeister III: C–E and F–A are its best thirds; F♯, C♯ and G♯ carry Pythagorean ditones', () => {
  const offsets = temperamentOffsets('werckmeister-3');
  const best = DITONE - (3 * PYTHAGOREAN) / 4;
  for (const note of ['C', 'F']) close(third(offsets, note), best, `third on ${note}`);
  for (const note of ['F#', 'C#', 'G#']) close(third(offsets, note), DITONE, `third on ${note}`);
  for (const note of CIRCLE) assert.ok(third(offsets, note) >= best - 1e-9, `third on ${note}: ${third(offsets, note)}`);
});

// Thomas Young (1800): C–G–D–A–E–B–F♯ a sixth of a Pythagorean comma narrow, the other six pure, so
// C–E, G–B and D–F♯ are its best thirds and F♯, C♯ and G♯ carry ditones.
test('Young: the six fifths from C round to F♯ a sixth Pythagorean comma narrow, the other six pure', () => {
  assertFifths('young', fifths(['C', 'G', 'D', 'A', 'E', 'B'], PYTHAGOREAN / 6));
  const offsets = temperamentOffsets('young');
  for (const note of ['C', 'G', 'D']) close(third(offsets, note), DITONE - (4 * PYTHAGOREAN) / 6, `third on ${note}`);
  for (const note of ['F#', 'C#', 'G#']) close(third(offsets, note), DITONE, `third on ${note}`);
});

// Young's tempered run starts a fifth above Vallotti's (C rather than F), so Young on any tonic plays
// exactly the notes of Vallotti a fifth higher.
test("Young's temperament is Vallotti's a fifth higher: the same notes on every root", () => {
  for (const root of ROOTS) {
    const young = temperamentOffsets('young', root);
    const vallotti = temperamentOffsets('vallotti', (root + 7) % 12);
    young.forEach((offset, pc) => close(offset, vallotti[pc], `on ${NAMES[root]}: ${NAMES[pc]}`));
  }
});

// Kellner (1975): C–G–D–A–E and B–F♯ a fifth of a Pythagorean comma narrow; E–B and the rest pure.
test('Kellner: C–G, G–D, D–A, A–E and B–F♯ a fifth Pythagorean comma narrow, the other seven pure', () => {
  assertFifths('kellner', fifths(['C', 'G', 'D', 'A', 'B'], PYTHAGOREAN / 5));
  const offsets = temperamentOffsets('kellner');
  close(third(offsets, 'C'), DITONE - (4 * PYTHAGOREAN) / 5, 'C–E');
  for (const note of ['F#', 'C#', 'G#']) close(third(offsets, note), DITONE, `third on ${note}`);
});

// Vallotti: F–C–G–D–A–E–B a sixth of a Pythagorean comma narrow, the six from B round to F pure.
test('Vallotti: six fifths (F–C … E–B) a sixth Pythagorean comma narrow, the other six pure', () => {
  assertFifths('vallotti', fifths(['F', 'C', 'G', 'D', 'A', 'E'], PYTHAGOREAN / 6));
});

// Its tempered fifths sit symmetrically about D: its best thirds are F–A, C–E and G–B (four tempered
// fifths each), B, F♯ and C♯ carry ditones, and each interval below D mirrors the one above it.
test('Vallotti: F–A, C–E and G–B are its best thirds, B, F♯ and C♯ carry ditones, and it mirrors about D', () => {
  const offsets = temperamentOffsets('vallotti');
  for (const note of ['F', 'C', 'G']) close(third(offsets, note), DITONE - (4 * PYTHAGOREAN) / 6, `third on ${note}`);
  for (const note of ['B', 'F#', 'C#']) close(third(offsets, note), DITONE, `third on ${note}`);
  for (let n = 1; n <= 6; n++) {
    close(up(offsets, (PC.D - n + 12) % 12, PC.D), up(offsets, PC.D, (PC.D + n) % 12), `${n} semitones either side of D`);
  }
});

// Rameau's tempérament ordinaire as a modified meantone: the seven fifths from C to C♯ a quarter
// syntonic comma narrow, the five from C♯ round to C equally wide to close the circle; the meantone
// run keeps meantone's pure thirds.
test('Rameau: seven quarter-comma fifths from C to C♯, five equal wide ones from C♯ back to C', () => {
  const meantone = PURE_FIFTH - SYNTONIC / 4;
  const wide = (8400 - 7 * meantone) / 5;
  assert.ok(wide > PURE_FIFTH, `the five closing fifths are ${wide} cents`);
  assertFifths('rameau', {
    ...fifths(['C', 'G', 'D', 'A', 'E', 'B', 'F#'], SYNTONIC / 4),
    'C#': wide,
    'G#': wide,
    Eb: wide,
    Bb: wide,
    F: wide,
  });
  const offsets = temperamentOffsets('rameau');
  for (const note of ['C', 'G', 'D', 'A']) close(third(offsets, note), PURE_THIRD, `third on ${note}`);
});

// Just major: Ptolemy's scale 1, 9/8, 5/4, 4/3, 3/2, 5/3, 15/8 above the tonic on every root; with
// the tonic on A (the reference) its major third C♯ reads 13.7 cents flat.
test('just major: the scale above the tonic is 1, 9/8, 5/4, 4/3, 3/2, 5/3, 15/8 on every root', () => {
  const scale = { 2: 9 / 8, 4: 5 / 4, 5: 4 / 3, 7: 3 / 2, 9: 5 / 3, 11: 15 / 8 };
  for (const root of ROOTS) {
    const offsets = temperamentOffsets('just-major', root);
    for (const [step, ratio] of Object.entries(scale)) {
      close(up(offsets, root, (root + Number(step)) % 12), cents(ratio), `on ${NAMES[root]}, ${step} semitones up`);
    }
  }
  const onA = temperamentOffsets('just-major', PC.A);
  close(onA[PC['C#']], PURE_THIRD - 400, 'C♯, the major third of A');
  close(onA[PC['C#']], -13.7, 'C♯, the major third of A', 0.05);
});

// What just major is for: the tonic, subdominant and dominant triads are pure 4:5:6, the iii and vi
// minor triads pure 10:12:15, and only ii suffers: D–A is a syntonic comma narrow (40/27).
test('just major: I, IV and V are pure major triads, iii and vi pure minor ones, and D–A is 40/27', () => {
  const offsets = temperamentOffsets('just-major');
  for (const [low, mid, high] of [['C', 'E', 'G'], ['F', 'A', 'C'], ['G', 'B', 'D']]) {
    close(up(offsets, low, mid), PURE_THIRD, `${low}–${mid}`);
    close(up(offsets, mid, high), MINOR_THIRD, `${mid}–${high}`);
    close(up(offsets, low, high), PURE_FIFTH, `${low}–${high}`);
  }
  for (const [low, mid, high] of [['E', 'G', 'B'], ['A', 'C', 'E']]) {
    close(up(offsets, low, mid), MINOR_THIRD, `${low}–${mid}`);
    close(up(offsets, mid, high), PURE_THIRD, `${mid}–${high}`);
    close(up(offsets, low, high), PURE_FIFTH, `${low}–${high}`);
  }
  close(up(offsets, 'D', 'A'), cents(40 / 27), 'D–A');
  close(up(offsets, 'D', 'A'), PURE_FIFTH - SYNTONIC, 'D–A');
});

// Just minor: the natural minor 1, 9/8, 6/5, 4/3, 3/2, 8/5, 9/5 with pure 10:12:15 triads on i, iv
// and v, and its raised notes (5/4, 5/3, 15/8) make pure major triads on I, IV and V.
test('just minor: 1, 9/8, 6/5, 4/3, 3/2, 8/5, 9/5 above the tonic, pure i, iv and v and pure I, IV and V', () => {
  const scale = { 2: 9 / 8, 3: 6 / 5, 4: 5 / 4, 5: 4 / 3, 7: 3 / 2, 8: 8 / 5, 9: 5 / 3, 10: 9 / 5, 11: 15 / 8 };
  for (const root of ROOTS) {
    const offsets = temperamentOffsets('just-minor', root);
    for (const [step, ratio] of Object.entries(scale)) {
      close(up(offsets, root, (root + Number(step)) % 12), cents(ratio), `on ${NAMES[root]}, ${step} semitones up`);
    }
  }
  const offsets = temperamentOffsets('just-minor');
  for (const [low, mid, high] of [['C', 'Eb', 'G'], ['F', 'G#', 'C'], ['G', 'Bb', 'D']]) {
    close(up(offsets, low, mid), MINOR_THIRD, `${low}–${mid}`);
    close(up(offsets, mid, high), PURE_THIRD, `${mid}–${high}`);
    close(up(offsets, low, high), PURE_FIFTH, `${low}–${high}`);
  }
  for (const [low, mid, high] of [['C', 'E', 'G'], ['F', 'A', 'C'], ['G', 'B', 'D']]) {
    close(up(offsets, low, mid), PURE_THIRD, `${low}–${mid}`);
    close(up(offsets, mid, high), MINOR_THIRD, `${mid}–${high}`);
    close(up(offsets, low, high), PURE_FIFTH, `${low}–${high}`);
  }
});

// Both just scales are five-limit (every note 2^a·3^b·5^c above the tonic), and each black key is a
// chromatic semitone, 25/24, from one of its white neighbours.
test('just major and minor: every note is a five-limit ratio above the tonic, each black key 25/24 from a white neighbour', () => {
  for (const id of ['just-major', 'just-minor']) {
    const offsets = temperamentOffsets(id);
    for (let pc = 0; pc < 12; pc++) {
      assert.ok(fiveLimit(up(offsets, 0, pc)), `${id} ${NAMES[pc]}: ${up(offsets, 0, pc)} cents is not five-limit`);
    }
    for (const black of [1, 3, 6, 8, 10]) {
      const fromBelow = up(offsets, black - 1, black);
      const toAbove = up(offsets, black, black + 1);
      assert.ok(
        Math.abs(fromBelow - CHROMATIC_SEMITONE) < 1e-9 || Math.abs(toAbove - CHROMATIC_SEMITONE) < 1e-9,
        `${id} ${NAMES[black]}: ${fromBelow} cents from below, ${toAbove} cents to above`,
      );
    }
  }
});

// The circulating temperaments have no wolf: on every root each fifth is within a quarter Pythagorean
// comma of pure. Meantone and Pythagorean have exactly one fifth beyond that, the wolf, on G♯ with
// the tonic on C and moving with the tonic.
test('circulating temperaments have no wolf on any root; meantone and Pythagorean have one, on G♯ from C', () => {
  const limit = PYTHAGOREAN / 4 + 1e-9;
  const fifthOn = (offsets, pc) => up(offsets, pc, (pc + 7) % 12);
  for (const id of ['kirnberger-3', 'werckmeister-3', 'young', 'kellner', 'vallotti', 'rameau']) {
    for (const root of ROOTS) {
      const offsets = temperamentOffsets(id, root);
      for (const pc of ROOTS) {
        const size = fifthOn(offsets, pc);
        assert.ok(Math.abs(size - PURE_FIFTH) <= limit, `${id} on ${NAMES[root]}: the fifth on ${NAMES[pc]} is ${size}`);
      }
    }
  }
  for (const id of ['meantone-4', 'meantone-6', 'pythagorean']) {
    for (const root of ROOTS) {
      const offsets = temperamentOffsets(id, root);
      const wolves = ROOTS.filter((pc) => Math.abs(fifthOn(offsets, pc) - PURE_FIFTH) > limit);
      assert.deepEqual(wolves, [(PC['G#'] + root) % 12], `${id} on ${NAMES[root]}`);
    }
  }
});
