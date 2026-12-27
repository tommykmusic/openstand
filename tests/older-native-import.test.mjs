// The notes and rests of the older .sib revisions, read from scores that are put together here byte by byte:
// a system staff with one empty bar, then one staff whose bar holds the given records.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readSib } from '../native-import/index.mjs';
import { writeScoreFile } from './helpers/sib-container.mjs';

const zeros = (count) => Array(count).fill(0);

// A pitch is stored as its staff step, counted from C-1, and twice its MIDI number.
function pitch(name) {
  const step = 'CDEFGAB'.indexOf(name[0]), octave = Number(name.slice(1)) + 1;
  return [7 * octave + step, 2 * (12 * octave + [0, 2, 4, 5, 7, 9, 11][step])];
}

// A quarter note, a chord or a rest: type 29, the onset in ticks (256 a quarter), voice 1 before the anchor 48, the
// value 8, and the number of pitches with a record for each, 8 bytes long or 10 from its step on. A rest has none, and
// another record follows.
const record = (onset, names, { pitchTag, pitchLength = 8, restTag = 0x1d }) => [
  0x29, onset >> 8, onset & 255, ...zeros(16), 1,
  0x48, ...zeros(28), 0xff, 0xff, 0xff, 0xff, ...zeros(4), 8, ...zeros(6), names.length,
  ...(names.length
    ? names.flatMap((name) => [0x4b, 0, ...pitch(name), 0, pitchTag, 0, 0, 0, 0xff, ...zeros(pitchLength - 8)])
    : [restTag]),
  ...zeros(30),
];

// A bar: record 05, no table entries, a flag, the number of its objects, and the objects.
const bar = (flag, objects) => [5, ...zeros(8), flag, ...zeros(6), ...zeros(3), objects.length, ...objects.flat(), ...zeros(20)];

function score(major, objects, { flag = 1, footer = [0, 1] } = {}) {
  const separator = major === 0x36 ? [0x10, ...zeros(8)] : [0x18, ...zeros(12)];
  const opening = major === 0x36 ? [0x41] : separator;
  return Uint8Array.from([
    ...opening, ...bar(1, []), ...separator, ...zeros(5), 0x52, ...zeros(20),
    ...opening, ...bar(flag, objects), ...separator, ...footer, ...zeros(100),
  ]);
}

const revisions = [
  { major: 0x36, minor: 1, pitchTag: 0x08, restTag: 0x05 },
  { major: 0x39, minor: 0x15, pitchTag: 0x08 },
  { major: 0x3e, minor: 0, pitchTag: 0x08 },
  { major: 0x3e, minor: 1, pitchTag: 0x12, pitchLength: 10 },
];
const QUARTER = '<duration>256</duration><voice>1</voice><type>quarter</type></note>';
const quarter = (name, chord = '') =>
  `<note>${chord}<pitch><step>${name[0]}</step><octave>${name[1]}</octave></pitch>${QUARTER}`;

for (const { major, minor, ...tags } of revisions) {
  const revision = [major, minor].map((n) => n.toString(16).padStart(4, '0')).join('.');
  const read = async (objects, options) => {
    const xml = await readSib(writeScoreFile(score(major, objects, options), { major, minor, seed: 5 }));
    assert.equal(xml.match(/<measure number=/g).length, 1);
    return xml.match(/<note>.*?<\/note>/g);
  };

  test(`reads a quarter note in ${revision}`, async () => {
    assert.deepEqual(await read([record(0, ['D4'], tags)]), [quarter('D4')]);
  });

  // B4 is staff step 41, 0x29 in the file: the number that also begins a note's record.
  test(`reads chords, and B4 for the pitch it is, in ${revision}`, async () => {
    const objects = [record(0, ['B4', 'D5', 'B5'], tags), record(256, ['E4'], tags), record(512, ['B4'], tags)];
    const notes = [quarter('B4'), quarter('D5', '<chord/>'), quarter('B5', '<chord/>'), quarter('E4'), quarter('B4')];
    assert.deepEqual(await read(objects), notes);
    // A bar can be flagged 0 as well, and a staff can end in another way.
    assert.deepEqual(await read(objects, { flag: 0, footer: [0, 6, 1] }), notes);
  });

  test(`reads rests in ${revision}`, async () => {
    assert.deepEqual(await read([record(0, [], tags), record(256, ['A4'], tags)]), [`<note><rest/>${QUARTER}`, quarter('A4')]);
  });
}
