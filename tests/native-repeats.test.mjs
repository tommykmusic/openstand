import assert from 'node:assert/strict';
import test from 'node:test';
import { readRepeatStructure } from '../native-import/structure.mjs';
import { repeatBarlines, transcribeSib } from '../native-import/notation.mjs';
import { openedScoreKey, scoreKey } from '../src/library.js';

// Synthetic system-staff records in the early (0036/0039/003e) layout: each bar is a record 05 with
// an empty entry table, its object count and its objects, then the separator before the next bar.
const u16 = (n) => [(n >> 8) & 255, n & 255];
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

// Type, position, two layout entries, 0F, the anchor 48 (FFFFFFFF at +29), then the object's data.
const object = (type, position, data) => [type, ...u16(position), 0xff, 0xff, 0xff, 0xc7, ...Array(12).fill(0), 0x0f,
  0x48, ...Array(28).fill(0), 0xff, 0xff, 0xff, 0xff, ...data];
const START = 0xffff, RIGHT = 0x7f00;
// A special barline ends with its kind and 00: 0 start repeat, 1 end repeat, 4 final.
const barline = (position, kind) => object(0x08, position, [...Array(8).fill(0), kind, 0]);
// A repeat-ending line: its length in ticks minus one at anchor+37, its style id at anchor+61.
function ending(position, length, style) {
  const id = [...'line.system.repeat.' + style].flatMap((c) => [0, c.charCodeAt(0)]);
  return object(0x13, position, [0, 0, 0, 0, ...u32(length), ...Array(18).fill(0), ...u16(id.length), ...id, 0, 0, 0, 0]);
}
const bar = (...objects) => [0x05, 0, 0, 0, 0, ...u32(0), 1, 0, 0, 0, 0, 0, 0, ...u32(objects.length), ...objects.flat()];

// The staff's bytes and its bar list as earlyBarGroups gives it: each bar's start, then the start of
// the last separator.
function systemStaff(bars, major = 0x39, prefix = [0, 0, 0, 0]) {
  const separator = major === 0x36 ? [0x10, ...Array(8).fill(0)] : [0x18, ...Array(12).fill(0)];
  const bytes = [...prefix], system = [];
  for (const b of bars) {
    system.push(bytes.length);
    bytes.push(...b, ...separator);
  }
  system.push(bytes.length - separator.length);
  return { bytes, system };
}

function structure(bars, { major = 0x39, lengths = bars.map(() => 1024) } = {}) {
  const { bytes, system } = systemStaff(bars, major);
  return readRepeatStructure(new Uint8Array(bytes), system, lengths, major);
}
const spans = ({ endings }) => endings.map((e) => [e.measure, e.last, e.numbers.join()]);

test('reads an 0036 end repeat that closes its bar as an end repeat', () => {
  const read = structure([bar(barline(START, 0)), bar(), bar(barline(RIGHT, 1)), bar()], { major: 0x36 });
  assert.deepEqual(read.barlines, [
    { measure: 0, location: 'left', kind: 'start-repeat' },
    { measure: 2, location: 'right', kind: 'end-repeat' },
  ]);
  // The later formats keep their 13-byte separator.
  const later = structure([bar(barline(START, 0)), bar(), bar(barline(RIGHT, 1)), bar()]);
  assert.deepEqual(later.barlines.map((b) => b.kind), ['start-repeat', 'end-repeat']);
});

test('starts an ending line stored on the last tick of the bar before at the next barline', () => {
  // [1. bar 1 :|] then a 2nd-ending line anchored on bar 1's last tick that runs through bar 2.
  const read = structure([
    bar(barline(START, 0)),
    bar(ending(START, 1023, '1st'), ending(1023, 1025, '2nd'), barline(RIGHT, 1)),
    bar(),
    bar(barline(RIGHT, 4)),
  ]);
  assert.deepEqual(spans(read), [[1, 1, '1'], [2, 2, '2']]);
});

test('ends an ending line that passes its barline by a tick at that barline', () => {
  // 0039.0015 one-bar brackets can store the bar's length plus one.
  const read = structure([bar(barline(START, 0)), bar(ending(START, 1025, '1st'), barline(RIGHT, 1)), bar(), bar()]);
  assert.deepEqual(spans(read), [[1, 1, '1']]);
  // ...unless the next bar's end repeat closes the bracket and no ending starts there.
  const lead = structure([
    bar(barline(START, 0)),
    bar(ending(START, 1025, '1st')),
    bar(barline(RIGHT, 1)),
    bar(ending(START, 1023, '2nd')),
  ]);
  assert.deepEqual(spans(lead), [[1, 2, '1'], [3, 3, '2']]);
});

test('draws one bracket for two ending lines from the same bar', () => {
  // A short line and the full 1st ending: the longer wins.
  const both = structure([
    bar(barline(START, 0)),
    bar(ending(START, 511, '1st'), ending(START, 3071, '1st')),
    bar(),
    bar(barline(RIGHT, 1)),
    bar(ending(START, 1023, '2nd')),
  ]);
  assert.deepEqual(spans(both), [[1, 3, '1'], [4, 4, '2']]);
  // A line whose stored length runs past the score gives way to one that ends inside it.
  const past = structure([
    bar(barline(START, 0)),
    bar(ending(START, 0xffffffff, '1st'), ending(START, 2047, '1st')),
    bar(barline(RIGHT, 1)),
    bar(ending(START, 1023, '2nd')),
    bar(),
  ]);
  assert.deepEqual(spans(past), [[1, 2, '1'], [3, 3, '2']]);
});

test('measures ending lines with the first reading of the bars they fit', () => {
  // 3/4 bars that the time signatures miss: as they stand they are 768 ticks, padded 1024.
  const bars = [bar(barline(START, 0)), bar(ending(START, 5 * 768 - 1, '1st')), bar(), bar(), bar(), bar(barline(RIGHT, 1)), bar(ending(START, 767, '2nd'))];
  const read = structure(bars, { lengths: [bars.map(() => 768), bars.map(() => 1024)] });
  assert.deepEqual(spans(read), [[1, 5, '1'], [6, 6, '2']]);
  // A bar whose notes fall short of its time signature, where only the padded reading fits the line.
  const kept = structure([bar(barline(START, 0)), bar(ending(START, 2047, '1st')), bar(barline(RIGHT, 1)), bar(ending(START, 1023, '2nd')), bar()],
    { lengths: [[1024, 1024, 512, 1024, 1024], [1024, 1024, 1024, 1024, 1024]] });
  assert.deepEqual(spans(kept), [[1, 2, '1'], [3, 3, '2']]);
});

test('numbers by position a run of brackets the source numbered wrongly', () => {
  const twin = structure([bar(barline(START, 0)), bar(ending(START, 1023, '1st'), barline(RIGHT, 1)), bar(ending(START, 1023, '1st')), bar()]);
  assert.deepEqual(spans(twin), [[1, 1, '1'], [2, 2, '2']]);
  assert.equal(twin.endings[1].label, '');
  const noFirst = structure([bar(barline(START, 0)), bar(ending(START, 1023, '2nd'), barline(RIGHT, 1)), bar(ending(START, 1023, '3rd')), bar()]);
  assert.deepEqual(spans(noFirst), [[1, 1, '1'], [2, 2, '2']]);
  // A well-numbered run, and a 1st ending drawn as two brackets, stay as they are.
  const plain = structure([bar(barline(START, 0)), bar(ending(START, 1023, '1st'), barline(RIGHT, 1)), bar(ending(START, 1023, '2nd')), bar()]);
  assert.deepEqual(spans(plain), [[1, 1, '1'], [2, 2, '2']]);
  const split = structure([
    bar(barline(START, 0)),
    bar(ending(START, 1023, '1st')),
    bar(ending(START, 1023, '1st'), barline(RIGHT, 1)),
    bar(ending(START, 1023, '2nd')),
  ]);
  assert.deepEqual(spans(split), [[1, 1, '1'], [2, 2, '1'], [3, 3, '2']]);
});

test('writes a numbered bracket text and one bracket per barline', () => {
  const lastTime = repeatBarlines({ endings: [{ measure: 0, last: 0, numbers: [1], label: 'Last time', open: false }] }, 2);
  assert.equal(lastTime.left[0].first, '<barline location="left"><ending number="1" type="start">1.</ending></barline>');
  const labelled = repeatBarlines({ endings: [{ measure: 0, last: 0, numbers: [1, 2], label: '1.2.', open: true }] }, 2);
  assert.match(labelled.left[0].first, /<ending number="1,2" type="start">1\.2\.<\/ending>/);
  const doubled = repeatBarlines({ endings: [
    { measure: 0, last: 0, numbers: [1], label: '1.', open: false },
    { measure: 0, last: 0, numbers: [1], label: '1.', open: false },
  ] }, 2);
  assert.equal(doubled.left[0].first.match(/<ending /g).length, 1);
  assert.equal(doubled.right[0].first.match(/<ending /g).length, 1);
});

// A staff bar with quarter notes (C4) at the given onsets, grace notes at others. The note record:
// type 29, onset, its voice before the anchor 48, the note value at +37, one pitch at +45.
function staffBar(onsets, graces = []) {
  const note = (onset, grace) => [0x29, ...u16(onset), ...Array(16).fill(0), 1, 0x48, ...Array(28).fill(0), 0xff, 0xff, 0xff, 0xff,
    0, 0, 0, 0, (grace ? 64 : 0) | 8, 0, 0, 0, 0, 0, 0, 1, 0x4b, 0, 35, 120, 0, 0x08, 0, 0, 0, 0];
  return [0x05, ...Array(19).fill(0), ...onsets.flatMap((onset) => note(onset, false)), ...graces.flatMap((onset) => note(onset, true)), ...Array(80).fill(0)];
}

test('measures endings without a grace note misread far past its bar', () => {
  // |: 1 [1. 2 3 :| [2. 4 ||, and bar 2 holds a grace note stored at 0x8C00 (140 quarters in).
  const full = [0, 256, 512, 768];
  const { bytes, system } = systemStaff([
    bar(barline(START, 0)),
    bar(ending(START, 2047, '1st')),
    bar(barline(RIGHT, 1)),
    bar(ending(START, 1023, '2nd'), barline(RIGHT, 4)),
  ]);
  const staff = [];
  for (const b of [staffBar(full), staffBar(full, [0x8c00]), staffBar(full), staffBar(full)]) {
    staff.push(bytes.length);
    bytes.push(...b);
  }
  staff.push(bytes.length);
  const xml = transcribeSib(new Uint8Array(bytes), {
    barGroups: [system, staff], parts: [{ name: 'Piano', instrument: 'piano', clef: 'G' }], major: 0x39, revision: 0x15, title: 'Test',
  });
  const measures = [...xml.matchAll(/<measure\b[\s\S]*?<\/measure>/g)].map(([m]) => m);
  assert.equal(measures.length, 4);
  assert.match(measures[1], /<barline location="left"><ending number="1" type="start">1\.<\/ending><\/barline>/);
  assert.doesNotMatch(measures[1], /type="stop"/);
  assert.match(measures[2], /<barline location="right"><bar-style>light-heavy<\/bar-style><ending number="1" type="stop"\/><repeat direction="backward"\/><\/barline>/);
  assert.match(measures[3], /<ending number="2" type="start">2\.<\/ending>/);
  // The notes stay as they were read, grace note included.
  assert.equal((measures[1].match(/<note>/g) || []).length, 5);
  assert.match(measures[1], /<grace slash="yes"\/>/);
});

test('writes the end repeat of an 0036 score where it closes its bar', () => {
  // |: 1 2 :| 3 in the 0036 layout, the end repeat the last object of bar 2.
  const { bytes, system } = systemStaff([bar(barline(START, 0)), bar(barline(RIGHT, 1)), bar()], 0x36);
  const staff = [];
  for (let m = 0; m < 3; m++) {
    staff.push(bytes.length);
    bytes.push(...staffBar([0, 256, 512, 768]));
  }
  staff.push(bytes.length);
  const xml = transcribeSib(new Uint8Array(bytes), {
    barGroups: [system, staff], parts: [{ name: 'Piano', instrument: 'piano', clef: 'G' }], major: 0x36, revision: 1, title: 'Test',
  });
  const measures = [...xml.matchAll(/<measure\b[\s\S]*?<\/measure>/g)].map(([m]) => m);
  assert.match(measures[1], /<barline location="right"><bar-style>light-heavy<\/bar-style><repeat direction="backward"\/><\/barline>/);
  assert.doesNotMatch(measures[2], /<barline/);
});

test('measures endings by bars shorter than the time signature the reader has', () => {
  // |: 1 [1. 2 3 4 5 6 :| [2. 7 ||, every bar three quarters long in a score read as 4/4 (a time
  // signature the reader misses). The 1st-ending line runs five such bars.
  const { bytes, system } = systemStaff([
    bar(barline(START, 0)),
    bar(ending(START, 5 * 768 - 1, '1st')),
    bar(), bar(), bar(),
    bar(barline(RIGHT, 1)),
    bar(ending(START, 767, '2nd'), barline(RIGHT, 4)),
  ]);
  const staff = [];
  for (let m = 0; m < 7; m++) {
    staff.push(bytes.length);
    bytes.push(...staffBar([0, 256, 512]));
  }
  staff.push(bytes.length);
  const xml = transcribeSib(new Uint8Array(bytes), {
    barGroups: [system, staff], parts: [{ name: 'Piano', instrument: 'piano', clef: 'G' }], major: 0x39, revision: 0x15, title: 'Test',
  });
  const measures = [...xml.matchAll(/<measure\b[\s\S]*?<\/measure>/g)].map(([m]) => m);
  assert.equal(measures.length, 7);
  assert.match(measures[1], /<ending number="1" type="start">1\.<\/ending>/);
  for (const m of [1, 2, 3, 4]) assert.doesNotMatch(measures[m], /type="stop"/);
  assert.match(measures[5], /<ending number="1" type="stop"\/><repeat direction="backward"\/>/);
  assert.match(measures[6], /<ending number="2" type="start">2\.<\/ending>/);
});

// A Sibelius score's library key does not move when its repeats are read: the same score transcribed
// with and without its repeat and ending objects differs only in <barline> elements, so openedScoreKey
// gives the key it had before, and its syncs, loops and YouTube pick stay with it.
test('a Sibelius score with repeats keeps the key of the same score read without them', async () => {
  const score = (system) => {
    const { bytes, system: bars } = systemStaff(system);
    const staff = [];
    for (let m = 0; m < system.length; m++) {
      staff.push(bytes.length);
      bytes.push(...staffBar([0, 256, 512, 768]));
    }
    staff.push(bytes.length);
    return transcribeSib(new Uint8Array(bytes), { barGroups: [bars, staff], parts: [{ name: 'Piano', instrument: 'piano', clef: 'G' }], major: 0x39, revision: 0x15, title: 'Test' });
  };
  // |: 1 [1. 2 :| [2. 3 || and the same four bars with nothing on the system staff.
  const withRepeats = score([bar(barline(START, 0)), bar(ending(START, 1023, '1st'), barline(RIGHT, 1)), bar(ending(START, 1023, '2nd'), barline(RIGHT, 4)), bar()]);
  const plain = score([bar(), bar(), bar(), bar()]);
  assert.match(withRepeats, /<repeat direction="backward"\/>/);
  assert.equal(await openedScoreKey(withRepeats, { sibelius: true }), await scoreKey(plain));
});
