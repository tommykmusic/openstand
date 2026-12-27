// The Recording engine's pure maths: the time map that gives the play head's file position, loop folding,
// wrap counting and the next wrap, loop limits, the waveform peaks, the length and memory limits, and when the
// worklet uses exact pitch.
import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_DECODED_BYTES,
  MAX_RECORDING_SECONDS,
  MIN_LOOP_SECONDS,
  MONO_AFTER_SECONDS,
  RecordingError,
  binPeaks,
  computePeaks,
  decodedBytes,
  foldIntoLoop,
  loopIteration,
  maxRecordingSeconds,
  monoAfterSeconds,
  nextWrap,
  normaliseLoop,
  positionIn,
  refuseOverlong,
} from "../src/audio/recording.js";
import { useExactPitch } from "../src/audio/worklet/stretch-window.js";

const close = (actual, expected, epsilon = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} is not within ${epsilon} of ${expected}`);

test("foldIntoLoop leaves times before the loop end alone and wraps the rest into [start, end)", () => {
  assert.equal(foldIntoLoop(1.5, 2, 4), 1.5); // before the loop: the first pass has not reached it
  assert.equal(foldIntoLoop(3.99, 2, 4), 3.99);
  assert.equal(foldIntoLoop(4, 2, 4), 2);
  close(foldIntoLoop(4.25, 2, 4), 2.25);
  close(foldIntoLoop(10.5, 2, 4), 2.5); // three wraps
  assert.equal(foldIntoLoop(7, 3, 3), 7); // no loop
  assert.equal(foldIntoLoop(7, 0, 0), 7);
});

test("positionIn follows a segment from its output time at its rate", () => {
  const seg = { output: 10, input: 5, rate: 0.5, loopStart: 0, loopEnd: 0 };
  assert.equal(positionIn(null, 12, 3.5, 60), 3.5, "no segment: the paused position");
  assert.equal(positionIn(seg, 9, 0, 60), 5, "before its output time it holds its input");
  assert.equal(positionIn(seg, 10, 0, 60), 5);
  close(positionIn(seg, 14, 0, 60), 7);
  assert.equal(positionIn(seg, 200, 0, 60), 60, "stops at the end of the file");
});

test("positionIn folds a looping segment, and loopIteration counts its wraps", () => {
  const seg = { output: 2, input: 1, rate: 1.25, loopStart: 1, loopEnd: 2 }; // 0.8 s per pass
  close(positionIn(seg, 2.4, 0, 60), 1.5);
  assert.equal(loopIteration(seg, 2.4), 0);
  close(positionIn(seg, 2.9, 0, 60), 1.125);
  assert.equal(loopIteration(seg, 2.9), 1);
  close(positionIn(seg, 4.5, 0, 60), 1.125);
  assert.equal(loopIteration(seg, 4.5), 3);
  assert.equal(loopIteration(seg, 1), 0, "not started");
  assert.equal(loopIteration({ ...seg, loopStart: 0, loopEnd: 0 }, 9), 0, "no loop");
});

test("a segment that starts before its loop counts no wrap until it reaches the loop end", () => {
  const seg = { output: 0, input: 0.5, rate: 1, loopStart: 2, loopEnd: 3 };
  close(positionIn(seg, 1, 0, 60), 1.5);
  assert.equal(loopIteration(seg, 2.4), 0);
  close(positionIn(seg, 2.6, 0, 60), 2.1);
  assert.equal(loopIteration(seg, 2.6), 1);
});

test("nextWrap finds the first wrap after a time, and how many times the segment wrapped before it", () => {
  const seg = { output: 1, input: 2, rate: 0.5, loopStart: 2, loopEnd: 3 }; // 2 s per pass
  assert.deepEqual(nextWrap(seg, 1.5), { output: 3, wraps: 0 });
  assert.deepEqual(nextWrap(seg, 0), { output: 3, wraps: 0 }, "not started: its first wrap");
  assert.deepEqual(nextWrap(seg, 3.2), { output: 5, wraps: 1 });
  for (const after of [1.5, 3.2, 6.9]) {
    const { output, wraps } = nextWrap(seg, after);
    assert.equal(loopIteration(seg, output - 1e-9), wraps, "the wraps before it");
    assert.equal(loopIteration(seg, output + 1e-9), wraps + 1, "and it is one");
  }
  const beforeLoop = { output: 0, input: 0.5, rate: 1, loopStart: 2, loopEnd: 3 };
  assert.deepEqual(nextWrap(beforeLoop, 1), { output: 2.5, wraps: 0 }, "the first pass reaches the loop end");
  assert.equal(nextWrap({ ...seg, loopStart: 0, loopEnd: 0 }, 1), null, "no loop");
});

test("normaliseLoop orders, clamps and keeps the minimum length", () => {
  assert.deepEqual(normaliseLoop(8, 3, 10), { start: 3, end: 8 });
  assert.deepEqual(normaliseLoop(-2, 12, 10), { start: 0, end: 10 });
  const tiny = normaliseLoop(4, 4.01, 10);
  assert.equal(tiny.start, 4);
  close(tiny.end, 4 + MIN_LOOP_SECONDS);
  const atEnd = normaliseLoop(10, 10, 10);
  close(atEnd.start, 10 - MIN_LOOP_SECONDS);
  assert.equal(atEnd.end, 10);
  assert.equal(normaliseLoop(1, 2, 0), null, "no recording");
  assert.equal(normaliseLoop(Number.NaN, 2, 10), null);
});

test("computePeaks keeps the largest magnitude of any channel per hop, and binPeaks regroups them", () => {
  const left = new Float32Array(1000);
  const right = new Float32Array(1000);
  left[10] = 0.25;
  right[20] = -0.75; // same first hop: the larger magnitude wins
  left[300] = 0.5;
  right[999] = 0.125;
  const audio = { length: 1000, numberOfChannels: 2, getChannelData: (c) => (c ? right : left) };
  const peaks = computePeaks(audio, 256);
  assert.deepEqual(Array.from(peaks), [0.75, 0.5, 0, 0.125]);

  // 4 peaks per second over 1 s, regrouped into 2 bins and zoomed into the second quarter.
  assert.deepEqual(Array.from(binPeaks(peaks, 4, 2, 0, 1)), [0.75, 0.125]);
  assert.deepEqual(Array.from(binPeaks(peaks, 4, 1, 0.25, 0.5)), [0.5]);
  assert.deepEqual(Array.from(binPeaks(null, 4, 3, 0, 1)), [0, 0, 0], "nothing loaded: a flat line");
  assert.equal(binPeaks(peaks, 4, 0, 0, 1).length, 0);
});

test("refuseOverlong passes up to the limit and names the limit when it refuses", () => {
  assert.doesNotThrow(() => refuseOverlong(MAX_RECORDING_SECONDS, "a.mp3"));
  assert.doesNotThrow(() => refuseOverlong(Number.NaN, "a.mp3"), "an unknown length passes");
  assert.doesNotThrow(() => refuseOverlong(Infinity, "a.mp3"), "a stream without a length passes");
  assert.throws(
    () => refuseOverlong(MAX_RECORDING_SECONDS + 61, "Live set.flac"),
    (error) =>
      error instanceof RecordingError &&
      error.code === "too-long" &&
      error.message === "“Live set.flac” is 32 minutes long. OpenStand opens recordings of up to 30 minutes.",
  );
});

test("the memory limit is 30 minutes of 48 kHz stereo: less on a faster device or with more channels", () => {
  assert.equal(MAX_DECODED_BYTES, 691_200_000);
  assert.equal(decodedBytes(60, 48000, 2), 23_040_000);
  assert.equal(maxRecordingSeconds(48000), MAX_RECORDING_SECONDS);
  assert.equal(maxRecordingSeconds(44100), MAX_RECORDING_SECONDS);
  assert.equal(maxRecordingSeconds(48000, 1), MAX_RECORDING_SECONDS, "mono does not make the 30 minutes longer");
  assert.equal(maxRecordingSeconds(96000), 15 * 60);
  assert.equal(maxRecordingSeconds(192000), 7.5 * 60);
  assert.equal(maxRecordingSeconds(48000, 6), 10 * 60);
  assert.equal(maxRecordingSeconds(0), MAX_RECORDING_SECONDS, "an unknown rate leaves the 30 minutes");
  // The stereo copy the engine keeps goes mono by the same measure.
  assert.equal(monoAfterSeconds(48000), MONO_AFTER_SECONDS);
  assert.equal(monoAfterSeconds(44100), MONO_AFTER_SECONDS);
  assert.equal(monoAfterSeconds(96000), 4 * 60);
  assert.equal(monoAfterSeconds(192000), 2 * 60);
});

test("refuseOverlong names this device's limit when the memory limit is the shorter one", () => {
  assert.doesNotThrow(() => refuseOverlong(15 * 60, "Concert.flac", 96000));
  assert.throws(() => refuseOverlong(15 * 60 + 1, "Concert.flac", 96000), {
    code: "too-long",
    message: "“Concert.flac” is 16 minutes long. On this device, recordings can be up to 15 minutes long.",
  });
  assert.throws(() => refuseOverlong(11 * 60, "Film.m4a", 48000, 6), {
    code: "too-long",
    message: "“Film.m4a” is 11 minutes long. On this device, recordings with 6 channels can be up to 10 minutes long.",
  });
  assert.throws(() => refuseOverlong(60, "Room.wav", 192000, 16), {
    message: "“Room.wav” is 1 minute long. On this device, recordings with 16 channels can be up to 56 seconds long.",
  });
  assert.doesNotThrow(() => refuseOverlong(25 * 60, "Talk.mp3", 48000, 1));
});

test("auto pitch mode uses exact pitch unless it pushes the stretcher further outside 0.5x to 2x", () => {
  const m = (semitones) => 2 ** (semitones / 12);
  assert.equal(useExactPitch("auto", 1, 1), false, "no transposition");
  assert.equal(useExactPitch("auto", 1, m(7)), true);
  assert.equal(useExactPitch("auto", 1, m(-5)), true);
  assert.equal(useExactPitch("auto", 0.5, m(2)), false, "0.5x up: the stretcher would go below 0.5x");
  assert.equal(useExactPitch("auto", 0.5, m(-2)), true, "0.5x down: the stretcher runs faster, inside its range");
  assert.equal(useExactPitch("auto", 0.25, m(12)), false);
  assert.equal(useExactPitch("exact", 0.25, m(12)), true);
  assert.equal(useExactPitch("native", 1, m(7)), false);
});
