// Writes a valid .sib file around an unpacked score, so that the tests need no real scores.
// Ordinary documents only.

import { deflateSync } from 'node:zlib';

import { keyBytes } from '../../native-import/container.mjs';

const SIGNATURE = '\x0fSIBELIUS\0'; // the value 15, the text and a zero
const SECTION_AT = 34; // right after the 26-byte header and a directory of one 8-byte entry
const PACKED_SCORE_AT = SECTION_AT + 92;

// Bytes that are not set here stay zero.
export function writeScoreFile(score, { major = 0x39, minor = 0x15, seed = 0 } = {}) {
  const packed = deflateSync(score);
  const key = keyBytes(seed, packed.length);
  const file = Buffer.alloc(PACKED_SCORE_AT + packed.length);

  file.write(SIGNATURE, 0, 'latin1');
  file.writeUInt16BE(major, 10);
  file.writeUInt16BE(minor, 12);
  file.writeUInt32BE(1, 22); // the directory has one entry,
  file.writeUInt32BE(1, 26); // its kind is 1, the score,
  file.writeUInt32BE(SECTION_AT, 30); // and this is where the score section starts

  file.write(SIGNATURE, SECTION_AT, 'latin1');
  file.writeUInt32BE(0x3a, SECTION_AT + 18); // the storage flags of an ordinary document
  file.writeUInt32BE(seed >>> 0, SECTION_AT + 49);
  for (let i = 0; i < packed.length; i += 1) file[PACKED_SCORE_AT + i] = packed[i] ^ key[i];
  return file;
}
