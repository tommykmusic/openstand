// A recording file's fingerprint (for the recordings kept on this device): 16 hex digits
// from every byte of the file. Two files of the same size and length, such as the stems or takes
// exported from one project, get different fingerprints, so one never stands in for the other;
// the same file opened again, under any name, gets the same one.
//
// It is not a security hash: two 32-bit MurmurHash3 lanes with different seeds and constants (64
// bits between them, plenty to tell a person's own files apart). The file is read in slices, so a
// large one is never held in memory twice, and the page gets a turn between slices.
//
//   const print = await fileFingerprint(file);   // "3f2a9c0d81b4e7a6"

export const FINGERPRINT_PATTERN = /^[0-9a-f]{16}$/;
export const isFingerprint = (value) => typeof value === "string" && FINGERPRINT_PATTERN.test(value);

const SLICE = 1 << 20; // bytes read at a time (a multiple of 4)

// MurmurHash3's finalizer: every bit of h reaches every bit of the result.
function finish(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const hex = (value) => value.toString(16).padStart(8, "0");
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

// The two lanes over the bytes read so far. words: whole 32-bit words, read little-endian whatever
// the machine.
function hashWords(state, bytes, words) {
  let { a, b } = state;
  const view = littleEndian ? new Uint32Array(bytes.buffer, bytes.byteOffset, words) : null;
  const data = view ? null : new DataView(bytes.buffer, bytes.byteOffset, words * 4);
  for (let i = 0; i < words; i++) {
    const word = view ? view[i] : data.getUint32(i * 4, true);
    // Lane a: MurmurHash3 x86_32.
    let k = Math.imul(word, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    a ^= Math.imul(k, 0x1b873593);
    a = (a << 13) | (a >>> 19);
    a = (Math.imul(a, 5) + 0xe6546b64) | 0;
    // Lane b: the same steps with MurmurHash3 x86_128's second pair of constants.
    k = Math.imul(word, 0x239b961b);
    k = (k << 16) | (k >>> 16);
    b ^= Math.imul(k, 0xab0e9789);
    b = (b << 17) | (b >>> 15);
    b = (Math.imul(b, 5) + 0x38b34ae5) | 0;
  }
  state.a = a;
  state.b = b;
}

// The fingerprint of a Blob (or File). slice: the bytes read at a time, for tests; the result does
// not depend on it. Rejects when the file cannot be read.
export async function fileFingerprint(blob, { slice = SLICE } = {}) {
  const size = Number(blob?.size);
  if (!(size >= 0) || typeof blob?.slice !== "function") throw new TypeError("Not a file");
  const step = Math.max(4, Math.floor(slice / 4) * 4);
  const state = { a: 0x9747b28c, b: 0x5bd1e995 };
  let tail = new Uint8Array(0); // 0 to 3 bytes left over from the last slice
  for (let at = 0; at < size; at += step) {
    const read = new Uint8Array(await blob.slice(at, Math.min(size, at + step)).arrayBuffer());
    let bytes = read;
    if (tail.length) {
      bytes = new Uint8Array(tail.length + read.length);
      bytes.set(tail);
      bytes.set(read, tail.length);
    }
    const words = Math.floor(bytes.length / 4);
    // A word-aligned copy when the slice starts at an odd offset of its buffer.
    const aligned = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
    hashWords(state, aligned, words);
    tail = bytes.slice(words * 4);
  }
  // The last 1 to 3 bytes, and the length, as MurmurHash3 ends.
  let a = state.a;
  let b = state.b;
  if (tail.length) {
    let k = 0;
    for (let i = tail.length - 1; i >= 0; i--) k = (k << 8) | tail[i];
    let ka = Math.imul(k, 0xcc9e2d51);
    ka = (ka << 15) | (ka >>> 17);
    a ^= Math.imul(ka, 0x1b873593);
    let kb = Math.imul(k, 0x239b961b);
    kb = (kb << 16) | (kb >>> 16);
    b ^= Math.imul(kb, 0xab0e9789);
  }
  const low = size >>> 0;
  const high = Math.floor(size / 0x100000000) >>> 0;
  a ^= low;
  b ^= low ^ Math.imul(high, 0x9e3779b1);
  a = finish(a);
  b = finish((b + a) | 0);
  return hex(a) + hex(b);
}
