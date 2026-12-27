// Tests of the outer layer of .sib files. Every file in here is made up: none of them holds a real score.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { constants, deflateRawSync } from 'node:zlib';

import { keyBytes, readScoreStream } from '../native-import/container.mjs';
import { writeScoreFile } from './helpers/sib-container.mjs';

const MEBIBYTE = 1024 * 1024;
const LIMIT = 64 * MEBIBYTE;

// Where things are in a file from writeScoreFile, which has a directory of one entry.
const ENTRY_COUNT_AT = 22;
const KIND_AT = 26;
const POSITION_AT = 30;
const SECTION_AT = 34;
const STORAGE_FLAGS_AT = SECTION_AT + 18;
const PACKED_SCORE_AT = SECTION_AT + 92;

const NOT_A_SCORE = 'This file is not a supported native Sibelius score.';
const BAD_DIRECTORY = 'Unsupported Sibelius directory.';
const DAMAGED_DIRECTORY = 'The Sibelius score directory is damaged.';
const BAD_STORAGE = 'This score has an unsupported storage format.';
const BAD_VERSION = 'This version of the Sibelius score container is unsupported.';
const OLD_BROWSER = 'Update your browser or Android System WebView to open native Sibelius scores.';
const DAMAGED_SCORE = 'The musical data in this Sibelius file is incomplete or damaged.';
const TOO_LARGE = 'The expanded Sibelius score is too large.';

const VECTORS = [
  {
    revision: '0045.0013',
    file: 'D1NJQkVMSVVTAABFABMAAAAAAAAAAAAAAAEAAAABAAAAIg9TSUJFTElVUwAAAAAAAAAAAAAAADoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAbS7Of1vmTLv5mWESy+NJKZF5R4BjC25whxrI8+d+wvZZ4b8FqIpHOvcfOrjoW5So6YXEmYJ2XBgJIOigGvxp2Z6bCJlAMRoocF3vscWdavjPD0nxFB0RBw==',
    size: 1100,
    sha256: 'd9ce994ee38c82743736e0962b29bc9104e7c089a6f66d415c5800b454e09e2a',
  },
  {
    revision: '0045.0001',
    file: 'D1NJQkVMSVVTAABFAAEAAAAAAAAAAAAAAAEAAAABAAAAIg9TSUJFTElVUwAAAAAAAAAAAAAAADoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAbS7Of1vmDLr5mWESy+NJKZF5R4BjC25wd9w9/pOXdqJh+bXeUNgXak+5JOve9OWhFVacHBVJGfFjkH330cef8ibNroFzGAr6CLxVetew+qhH2ULxqcURvw==',
    size: 1100,
    sha256: 'b175f1e1a4a3f61c01c0185171ceb95304618f19571953ff119cb263b005ba8e',
  },
  {
    revision: '0039.0015',
    file: 'D1NJQkVMSVVTAAA5ABUAAAAAAAAAAAAAAAEAAAABAAAAIg9TSUJFTElVUwAAOQAVAAAAAAAAADoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQwCi/ZYqczG7EurtwrxM+EIxcDmTRdsyAW6nT7NSs29YYhtZkEzZX5sPQfcgwNIA37qJG4YP1KsZ1Y9GFjA=',
    size: 293,
    sha256: 'f966aab876c5829f33d3796880133d7d490d914ea20ef333a46085ab6687d1d7',
  },
  {
    revision: '003e.0001',
    file: 'D1NJQkVMSVVTAAA+AAEAAAAAAAAAAAAAAAEAAAABAAAAIg9TSUJFTElVUwAAPgABAAAAAAAAADoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQwCi/ZYqczG7EurtwrxM+EIxcDmTRdsyAW6nT7NSs29YYhtZkEzZX5sPQfcgwOTG8DStTgDq1dpw1KSoYat5',
    size: 293,
    sha256: 'a08477245a2e1ec364801390c5808c4b4fc0d469284c9bfa9c238a9857b157fe',
  },
];

// Those files only use the seeds 0 and 3. These key bytes were worked out separately from the description of the
// format, for seeds with the top bit set and every value of the lowest three bits.
const KEY_STARTS = [
  [0x9e3779b0, '826c674192318e5e281ead9db8c58f5a'],
  [0x9e3779b1, 'ac6c648041886bedd5d85e063f25049d'],
  [0x9e3779b2, 'accd216410f79931a080a2d7a2962a9d'],
  [0x9e3779b3, 'accd2249d20a88ed5fa05e7cf63f839d'],
  [0x9e3779b4, 'ac22cd676f998831a05d8028302a049d'],
  [0x9e3779b5, 'ac22048041bc31d8d55e7cd83f042a9d'],
  [0x9e3779b6, 'd55bcd64d110bc31d82580d7c0a2839d'],
  [0x9e3779b7, 'd55b2aff1099c8d881d5d780ee0b049d'],
];

// 40,000 bytes that hardly pack at all, so that their zlib stream is longer than one slice of the reader.
let noise = 1;
const SCORE = Uint8Array.from({ length: 40000 }, () => {
  noise = (noise * 75) % 65537;
  return noise & 0xff;
});

// Comparing with deepEqual would print every byte when it fails.
function assertSameBytes(actual, expected, message) {
  assert.ok(actual instanceof Uint8Array);
  assert.equal(actual.length, expected.length, message);
  assert.equal(Buffer.compare(actual, expected), 0, message ?? 'the bytes are not the same');
}

function assertRefused(file, message) {
  return assert.rejects(readScoreStream(file), { name: 'Error', message });
}

for (const { revision, file, size, sha256 } of VECTORS) {
  test(`reads the sample file of revision ${revision}`, async () => {
    const score = await readScoreStream(Buffer.from(file, 'base64'));
    assert.equal(score.length, size);
    assert.equal(createHash('sha256').update(score).digest('hex'), sha256);
  });
}

test('makes the right key bytes', () => {
  for (const [seed, start] of KEY_STARTS) {
    assert.equal(Buffer.from(keyBytes(seed, 16)).toString('hex'), start);
  }
  assert.equal(keyBytes(3, 0).length, 0);
});

test('reads back a written file, whatever its seed', async () => {
  const seeds = [...KEY_STARTS.map(([seed]) => seed), 0, 1, 2, 3, 4, 5, 6, 7, 0x80000000, 0xffffffff];
  for (const seed of seeds) {
    assertSameBytes(await readScoreStream(writeScoreFile(SCORE, { seed })), SCORE, `seed ${seed}`);
  }
});

test('writes the revision, which does not matter for reading', async () => {
  const file = writeScoreFile(SCORE, { major: 0x45, minor: 0x13 });
  assert.equal(file.toString('hex', 10, 14), '00450013');
  assertSameBytes(await readScoreStream(file), SCORE);
});

test('reads an empty score', async () => {
  assertSameBytes(await readScoreStream(writeScoreFile(new Uint8Array(0))), new Uint8Array(0));
});

test('finds the score in a full directory, up to where the next section starts', async () => {
  const section = writeScoreFile(SCORE, { seed: 0x80000006 }).subarray(SECTION_AT);
  const directoryEnd = 26 + 1024 * 8;
  const start = directoryEnd + 100;
  const end = start + section.length;
  const entries = [
    [1, 0], // the kind of a score, but unused
    [5, end + 50],
    [1, start], // the score
    [7, directoryEnd],
    [7, start], // the same place again, which does not end the section
    [1, end], // this does; a second score does not count otherwise
  ];

  const file = Buffer.alloc(end + 200, 0xff);
  writeScoreFile(SCORE).copy(file, 0, 0, ENTRY_COUNT_AT);
  file.writeUInt32BE(1024, ENTRY_COUNT_AT);
  file.fill(0, 26, directoryEnd); // the entries that are not set below stay unused
  entries.forEach(([kind, position], i) => {
    file.writeUInt32BE(kind, 26 + i * 8);
    file.writeUInt32BE(position, 26 + i * 8 + 4);
  });
  section.copy(file, start);

  assertSameBytes(await readScoreStream(file), SCORE);
});

test('takes a view into a larger buffer or an ArrayBuffer, and changes neither', async () => {
  const file = writeScoreFile(SCORE, { seed: 0xfedcba95 });
  const larger = new Uint8Array(file.length + 100).fill(0xff);
  larger.set(file, 33);
  const before = larger.slice();
  assertSameBytes(await readScoreStream(larger.subarray(33, 33 + file.length)), SCORE);
  assertSameBytes(larger, before, 'the larger buffer was changed');

  const { buffer } = Uint8Array.from(file);
  assertSameBytes(await readScoreStream(buffer), SCORE);
  assertSameBytes(new Uint8Array(buffer), file, 'the ArrayBuffer was changed');
});

// Each row spoils a small valid file: it changes the file it gets, or returns another one.
const REFUSED = [
  ['an empty file', () => new Uint8Array(0), NOT_A_SCORE],
  ['a file shorter than 42 bytes', (file) => file.subarray(0, 41), NOT_A_SCORE],
  ['a file larger than 64 MiB', (file) => Buffer.concat([file], LIMIT + 1), NOT_A_SCORE],
  ['a file that does not start with 15', (file) => { file[0] = 14; }, NOT_A_SCORE],
  ['a file with another name in it', (file) => { file.write('sibelius', 1); }, NOT_A_SCORE],
  ['a file without the zero after the name', (file) => { file[9] = 1; }, NOT_A_SCORE],

  ['a directory without entries', (file) => { file.writeUInt32BE(0, ENTRY_COUNT_AT); }, BAD_DIRECTORY],
  ['a directory of 1,025 entries', (file) => {
    file.writeUInt32BE(1025, ENTRY_COUNT_AT);
    return Buffer.concat([file], 10000);
  }, BAD_DIRECTORY],
  ['a directory that does not fit in the file', (file) => {
    file.writeUInt32BE(Math.floor((file.length - 26) / 8) + 1, ENTRY_COUNT_AT);
  }, BAD_DIRECTORY],

  ['a section inside the header', (file) => { file.writeUInt32BE(1, POSITION_AT); }, DAMAGED_DIRECTORY],
  ['a section inside the directory', (file) => { file.writeUInt32BE(33, POSITION_AT); }, DAMAGED_DIRECTORY],
  ['a section right after the last byte', (file) => {
    file.writeUInt32BE(file.length, POSITION_AT);
  }, DAMAGED_DIRECTORY],
  ['a section of another kind past the end', (file) => {
    file.writeUInt32BE(2, KIND_AT);
    file.writeUInt32BE(0xffffffff, POSITION_AT);
  }, DAMAGED_DIRECTORY],

  ['a file without a score section', (file) => { file.writeUInt32BE(2, KIND_AT); }, BAD_STORAGE],
  ['a file of 42 bytes, with two unused entries and nothing else', (file) => {
    file.writeUInt32BE(2, ENTRY_COUNT_AT);
    file.fill(0, POSITION_AT);
    return file.subarray(0, 42);
  }, BAD_STORAGE],
  ['a score section shorter than its header', (file) => file.subarray(0, PACKED_SCORE_AT - 1), BAD_STORAGE],
  ['a score section without the signature', (file) => { file[SECTION_AT + 8] = 0; }, BAD_STORAGE],

  ['a score section with other storage flags', (file) => { file.writeUInt32BE(0x3b, STORAGE_FLAGS_AT); }, BAD_VERSION],
  ['a score section with one more storage flag', (file) => {
    file.writeUInt32BE(0x8000003a, STORAGE_FLAGS_AT);
  }, BAD_VERSION],

  ['a score section that ends after its header', (file) => file.subarray(0, PACKED_SCORE_AT), DAMAGED_SCORE],
  ['a score with its last byte missing', (file) => file.subarray(0, -1), DAMAGED_SCORE],
  ['a score with its second half missing', (file) => {
    return file.subarray(0, (PACKED_SCORE_AT + file.length) / 2);
  }, DAMAGED_SCORE],
  ['a score that is not a zlib stream', (file) => { file[PACKED_SCORE_AT] ^= 0xff; }, DAMAGED_SCORE],
  ['a score with a wrong checksum', (file) => { file[file.length - 1] ^= 1; }, DAMAGED_SCORE],
];

for (const [problem, spoil, message] of REFUSED) {
  test(`refuses ${problem}`, async () => {
    const file = writeScoreFile(SCORE.subarray(0, 500), { seed: 5 });
    await assertRefused(spoil(file) ?? file, message);
  });
}

test('unpacks up to 64 MiB and no more', async () => {
  const score = await readScoreStream(writeScoreFile(new Uint8Array(LIMIT)));
  assert.equal(score.length, LIMIT);
  await assertRefused(writeScoreFile(new Uint8Array(LIMIT + 1)), TOO_LARGE);
});

test('stops unpacking soon after 64 MiB', async () => {
  // A zlib stream of 1 GiB that breaks off at the end. Unpacking all of it first would find that, and so give the
  // message about a damaged score.
  const zeros = deflateRawSync(new Uint8Array(MEBIBYTE), { finishFlush: constants.Z_FULL_FLUSH });
  const packed = Buffer.concat([Buffer.of(0x78, 0x9c), ...Array(1024).fill(zeros)]);
  const stored = keyBytes(0, packed.length).map((value, i) => value ^ packed[i]);
  const start = writeScoreFile(new Uint8Array(0)).subarray(0, PACKED_SCORE_AT);
  await assertRefused(Buffer.concat([start, stored]), TOO_LARGE);
});

test('asks for an update when the browser cannot unpack', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'DecompressionStream');
  t.after(() => Object.defineProperty(globalThis, 'DecompressionStream', original));
  delete globalThis.DecompressionStream;
  await assertRefused(writeScoreFile(SCORE), OLD_BROWSER);
});
