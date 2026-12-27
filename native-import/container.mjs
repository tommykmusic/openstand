// Opens the outer layer of a native Sibelius score (.sib) and returns the unpacked score inside it.
// Ordinary documents only. Numbers in the file are unsigned and have their highest byte first.

const SIZE_LIMIT = 64 * 1024 * 1024; // for the file, and again for the unpacked score

// The file starts with the value 15, the text SIBELIUS and a zero. So does the score section.
const SIGNATURE = Array.from('\x0fSIBELIUS\0', (letter) => letter.charCodeAt(0));

// The file header. The directory follows it: 8 bytes an entry, first a kind and then a position in the file.
const SMALLEST_FILE = 42;
const ENTRY_COUNT_AT = 22;
const DIRECTORY_AT = 26;
const ENTRY_SIZE = 8;
const MOST_ENTRIES = 1024;
const SCORE_KIND = 1;

// The score section, counted from where the section starts.
const STORAGE_FLAGS_AT = 18;
const SEED_AT = 49;
const PACKED_SCORE_AT = 92;
const ORDINARY_DOCUMENT = 0x3a;

// Every byte of the packed score is stored XORed with a key byte. The key bytes come from three number sequences
// that start from the seed: the chooser is 15 bits wide, left and right are 32 bits wide. For each byte, the
// chooser takes a step and gives a choice from 0 to 3. Left steps too, unless the choice is 2. Right steps too,
// unless the choice is 1. The key byte is bits 16 to 23 of those that stepped, XORed together and with the
// constant for that choice.
const CHOICE_CONSTANTS = [0xa3, 0xc6, 0xe6, 0x8d];

export function keyBytes(seed, length) {
  const key = new Uint8Array(length);
  const base = seed & ~7; // the seed without its lowest three bits, which only set the chooser
  let chooser = (seed & 7) * 16;
  let left = base ^ 0x1f30d27b;
  let right = base ^ 0x3a4c80b2;

  for (let i = 0; i < key.length; i += 1) {
    chooser = (chooser * 13821) & 0x7fff;
    const choice = (chooser >>> 8) & 3;
    let value = CHOICE_CONSTANTS[choice];
    if (choice !== 2) {
      left = (Math.imul(left, 214013) + 2531011) | 0;
      value ^= left >>> 16;
    }
    if (choice !== 1) {
      right = (Math.imul(right, 1103515245) + 12345) | 0;
      value ^= right >>> 16;
    }
    key[i] = value; // keeps the lowest 8 bits, which are bits 16 to 23 of left and right
  }
  return key;
}

// Takes a whole .sib file, as a Uint8Array or an ArrayBuffer, and leaves it unchanged.
// The messages of the errors are written for the person who opened the file.
export async function readScoreStream(bytes) {
  const file = ArrayBuffer.isView(bytes)
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new Uint8Array(bytes);
  if (file.length < SMALLEST_FILE || file.length > SIZE_LIMIT || !hasSignature(file)) {
    throw new Error('This file is not a supported native Sibelius score.');
  }

  const section = findScoreSection(file);
  if (!section || section.length < PACKED_SCORE_AT || !hasSignature(section)) {
    throw new Error('This score has an unsupported storage format.');
  }
  const header = numbersOf(section);
  if (header.getUint32(STORAGE_FLAGS_AT) !== ORDINARY_DOCUMENT) {
    throw new Error('This version of the Sibelius score container is unsupported.');
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Update your browser or Android System WebView to open native Sibelius scores.');
  }

  // The key is a new array, so the XOR is done in there and the caller's bytes stay as they are.
  const packed = keyBytes(header.getUint32(SEED_AT), section.length - PACKED_SCORE_AT);
  for (let i = 0; i < packed.length; i += 1) packed[i] ^= section[PACKED_SCORE_AT + i];
  return unpack(packed);
}

function hasSignature(bytes) {
  return SIGNATURE.every((value, i) => bytes[i] === value);
}

function numbersOf(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// The score is the first used entry of kind 1. Its section runs up to the next one in the file, whatever kind
// that is and wherever it stands in the directory, or to the end of the file.
function findScoreSection(file) {
  const numbers = numbersOf(file);
  const count = numbers.getUint32(ENTRY_COUNT_AT);
  const directoryEnd = DIRECTORY_AT + count * ENTRY_SIZE;
  if (count === 0 || count > MOST_ENTRIES || directoryEnd > file.length) {
    throw new Error('Unsupported Sibelius directory.');
  }

  const positions = [];
  let start = 0;
  for (let entry = DIRECTORY_AT; entry < directoryEnd; entry += ENTRY_SIZE) {
    const kind = numbers.getUint32(entry);
    const position = numbers.getUint32(entry + 4);
    if (position === 0) continue; // an unused entry
    if (position < directoryEnd || position >= file.length) {
      throw new Error('The Sibelius score directory is damaged.');
    }
    positions.push(position);
    if (kind === SCORE_KIND && start === 0) start = position;
  }
  if (start === 0) return null;
  return file.subarray(start, Math.min(file.length, ...positions.filter((position) => position > start)));
}

// Unpacks a zlib stream. It goes in as small slices, because a browser unpacks a whole slice before it hands any
// of it back. One slice cannot grow to more than about 16 MiB, so the size limit stops a runaway file in time.
const SLICE_SIZE = 16 * 1024;

async function unpack(packed) {
  let fed = 0;
  const slices = new ReadableStream({
    pull(controller) {
      if (fed >= packed.length) {
        controller.close();
        return;
      }
      controller.enqueue(packed.subarray(fed, fed + SLICE_SIZE));
      fed += SLICE_SIZE;
    },
  });
  const reader = slices.pipeThrough(new DecompressionStream('deflate')).getReader();

  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new Error('The musical data in this Sibelius file is incomplete or damaged.');
    });
    if (done) break;
    size += value.length;
    if (size > SIZE_LIMIT) {
      reader.cancel().catch(() => {}); // stops the unpacking; how that ends no longer matters
      throw new Error('The expanded Sibelius score is too large.');
    }
    parts.push(value);
  }

  const score = new Uint8Array(size);
  let filled = 0;
  for (const part of parts) {
    score.set(part, filled);
    filled += part.length;
  }
  return score;
}
