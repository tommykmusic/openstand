// A recording file's fingerprint (src/practice/fingerprint.js) and the key it gives the file
// (src/practice/sessions.js recordingFileKey): two files of the same size and length, such as the
// stems of one project, are kept and listed apart; the settings of a file stay under its source key.
import test from "node:test";
import assert from "node:assert/strict";
import { fileFingerprint, isFingerprint } from "../src/practice/fingerprint.js";
import {
  addRecentSession,
  parseRecentSessions,
  parseRecordingRef,
  recentEntry,
  recordingFileKey,
  recordingMeta,
  recordingSourceKey,
  serializeRecentSessions,
  serializeRecordingRef,
} from "../src/practice/sessions.js";

// size bytes of a made-up sound; seed changes every byte.
function bytes(size, seed = 1) {
  const data = new Uint8Array(size);
  let x = seed * 2654435761;
  for (let i = 0; i < size; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    data[i] = x >>> 24;
  }
  return data;
}

test("fingerprint: 16 hex digits, the same for the same bytes however they are read", async () => {
  for (const size of [0, 1, 2, 3, 4, 5, 7, 8, 1023, 4096, 70001]) {
    const data = bytes(size);
    const whole = await fileFingerprint(new Blob([data]));
    assert.ok(isFingerprint(whole), `${size} bytes: ${whole}`);
    // Read in slices of any size (also not a multiple of 4: rounded up to one), as a File or a Blob.
    for (const slice of [1, 3, 4, 6, 64, 1000, 1 << 20]) {
      assert.equal(await fileFingerprint(new Blob([data]), { slice }), whole, `${size} bytes, slices of ${slice}`);
    }
    assert.equal(await fileFingerprint(new File([data], "take.wav", { type: "audio/wav" })), whole, "the name does not count");
  }
});

test("fingerprint: one byte changed anywhere, or one more byte, gives another", async () => {
  const data = bytes(44 + 4000);
  const prints = new Set([await fileFingerprint(new Blob([data]))]);
  for (const at of [0, 1, 2, 3, 43, 44, 2000, 4041, 4042, 4043]) {
    const copy = data.slice();
    copy[at] ^= 1;
    prints.add(await fileFingerprint(new Blob([copy])));
  }
  assert.equal(prints.size, 11);
  // A zero byte more (the same words, another length).
  const longer = new Uint8Array(data.length + 1);
  longer.set(data);
  assert.equal(prints.has(await fileFingerprint(new Blob([longer]))), false);
  // Files of nothing but zeros, of different lengths.
  const zeros = new Set();
  for (const size of [0, 1, 2, 3, 4, 8, 16]) zeros.add(await fileFingerprint(new Blob([new Uint8Array(size)])));
  assert.equal(zeros.size, 7);
});

test("fingerprint: something that is not a file is refused", async () => {
  await assert.rejects(fileFingerprint(null), TypeError);
  await assert.rejects(fileFingerprint({ size: 4 }), TypeError);
  assert.equal(isFingerprint("0123456789abcdef"), true);
  for (const value of ["0123456789ABCDEF", "0123456789abcde", "0123456789abcdef0", "g123456789abcdef", 12, null]) {
    assert.equal(isFingerprint(value), false, String(value));
  }
});

test("sessions: a recording's file key adds its fingerprint to its source key", () => {
  const fp = "3f2a9c0d81b4e7a6";
  const meta = { name: "stem-bass.wav", size: 176444, duration: 4, type: "audio/wav", fp };
  assert.deepEqual(recordingMeta(meta), meta);
  assert.equal(recordingSourceKey(meta), "rec:176444:4000", "the key of its settings stays size and length");
  assert.equal(recordingFileKey(meta), `rec:176444:4000:${fp}`);
  // Without a fingerprint (or with something else in its place) the file key is the source key.
  const { fp: _, ...bare } = meta;
  assert.deepEqual(recordingMeta({ ...meta, fp: "NOT-A-PRINT" }), bare);
  assert.equal(recordingFileKey(bare), "rec:176444:4000");
  assert.equal(recordingFileKey({ ...meta, size: "1" }), null);
  // A score's recording keeps it.
  assert.deepEqual(parseRecordingRef(serializeRecordingRef(meta)), meta);
});

test("sessions: two recordings of the same size and length are two recent sessions", () => {
  const stem = (name, fp) => ({ kind: "recording", name, size: 176444, duration: 4, type: "audio/wav", fp });
  const bass = recentEntry(stem("stem-bass.wav", "1111111111111111"));
  assert.equal(bass.key, "rec:176444:4000:1111111111111111");
  let list = addRecentSession([], stem("stem-bass.wav", "1111111111111111"), 1);
  list = addRecentSession(list, stem("stem-mix.wav", "2222222222222222"), 2);
  assert.deepEqual(
    list.map((entry) => [entry.name, entry.fp]),
    [
      ["stem-mix.wav", "2222222222222222"],
      ["stem-bass.wav", "1111111111111111"],
    ],
  );
  // The same file opened again under another name is still one session.
  list = addRecentSession(list, stem("bass (copy).wav", "1111111111111111"), 3);
  assert.deepEqual(list.map((entry) => entry.name), ["bass (copy).wav", "stem-mix.wav"]);
  assert.deepEqual(parseRecentSessions(serializeRecentSessions(list)), list);
});
