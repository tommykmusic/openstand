// A–B loop maths: loops in seconds on YouTube and Recording, in measures on Sounds.
import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_LOOP_SECONDS,
  NEW_LOOP_SECONDS,
  ZOOM_PADDING,
  ZOOM_MIN_SECONDS,
  WRAP_LEAD_SECONDS,
  isArmed,
  normalizeLoop,
  setLoopStart,
  setLoopEnd,
  newLoop,
  outsideLoop,
  snapTime,
  snapLoop,
  zoomWindow,
  wrapDelay,
  clockTime,
  loopLabel,
  loopRangeLabel,
} from "../src/practice/loop.js";

const media = { duration: 60 };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≉ ${expected}`);

test("loop: the constants of the design", () => {
  assert.equal(MIN_LOOP_SECONDS, 0.3);
  assert.equal(NEW_LOOP_SECONDS, 5);
  assert.equal(ZOOM_PADDING, 0.15);
  assert.equal(ZOOM_MIN_SECONDS, 4);
  assert.equal(WRAP_LEAD_SECONDS, 0.04);
});

test("loop: an inverted loop is turned round and a zero-length one grows to 0.3 s", () => {
  assert.deepEqual(normalizeLoop({ a: 12, b: 4, on: true }, media), { a: 4, b: 12, on: true });
  assert.deepEqual(normalizeLoop({ a: 10, b: 10 }, media), { a: 10, b: 10.3, on: false });
  assert.deepEqual(normalizeLoop({ a: 10, b: 10.1 }, media), { a: 10, b: 10.3, on: false });
  // Times are kept to the millisecond.
  assert.deepEqual(normalizeLoop({ a: 0.1 + 0.2, b: 1.0000004 }, media), { a: 0.3, b: 1, on: false });
});

test("loop: loops at the start and the end of the media stay inside it", () => {
  assert.deepEqual(normalizeLoop({ a: -5, b: 0.1 }, media), { a: 0, b: 0.3, on: false });
  assert.deepEqual(normalizeLoop({ a: 0, b: 0 }, media), { a: 0, b: 0.3, on: false });
  // At the end the loop grows back from the end.
  assert.deepEqual(normalizeLoop({ a: 60, b: 60 }, media), { a: 59.7, b: 60, on: false });
  assert.deepEqual(normalizeLoop({ a: 70, b: 80, on: true }, media), { a: 59.7, b: 60, on: true });
  assert.deepEqual(normalizeLoop({ a: 0, b: 60 }, media), { a: 0, b: 60, on: false });
  // Media shorter than a loop cannot have one.
  assert.equal(normalizeLoop({ a: 0, b: 0.2 }, { duration: 0.2 }), null);
});

test("loop: an unknown length (YouTube before its metadata) leaves the end open", () => {
  assert.deepEqual(normalizeLoop({ a: 100, b: 100.1 }, { duration: 0 }), { a: 100, b: 100.3, on: false });
  assert.deepEqual(normalizeLoop({ a: 500, b: 400 }, { duration: NaN }), { a: 400, b: 500, on: false });
  assert.deepEqual(normalizeLoop({ a: 1, b: 2 }), { a: 1, b: 2, on: false });
});

test("loop: ends that are not numbers give no loop", () => {
  for (const loop of [null, {}, { a: 1 }, { a: NaN, b: 2 }, { a: 1, b: Infinity }, { a: "1", b: "2" }]) {
    assert.equal(normalizeLoop(loop, media), null);
  }
});

test("loop: Sounds loops whole measures with the same rules", () => {
  const measures = { max: 7, minLength: 0 };
  assert.deepEqual(normalizeLoop({ a: 5, b: 2, on: true }, measures), { a: 2, b: 5, on: true });
  assert.deepEqual(normalizeLoop({ a: 3, b: 3 }, measures), { a: 3, b: 3, on: false });
  assert.deepEqual(normalizeLoop({ a: 9, b: 12 }, measures), { a: 7, b: 7, on: false });
  // A one-measure score loops its only measure.
  assert.deepEqual(normalizeLoop({ a: 0, b: 0 }, { max: 0, minLength: 0 }), { a: 0, b: 0, on: false });
  assert.equal(setLoopEnd({ a: 4, b: null }, 2, measures), null);
  assert.deepEqual(setLoopStart({ a: 2, b: 5, on: true }, 6, measures), { a: 6, b: 7, on: true });
});

test("loop: A arms a loop, moves the start, and pushes B along when it lands on or after B", () => {
  const armed = setLoopStart(null, 12.34, media);
  assert.deepEqual(armed, { a: 12.34, b: null, on: false });
  assert.equal(isArmed(armed), true);
  assert.equal(isArmed({ a: 1, b: 2 }), false);
  assert.equal(isArmed(null), false);
  // Pressing A again while armed moves the armed start.
  assert.deepEqual(setLoopStart(armed, 7, media), { a: 7, b: null, on: false });

  const loop = { a: 10, b: 20, on: true };
  assert.deepEqual(setLoopStart(loop, 12, media), { a: 12, b: 20, on: true });
  // On or after B (or less than 0.3 s before it), B moves to keep the loop's length.
  assert.deepEqual(setLoopStart(loop, 25, media), { a: 25, b: 35, on: true });
  assert.deepEqual(setLoopStart(loop, 20, media), { a: 20, b: 30, on: true });
  assert.deepEqual(setLoopStart(loop, 19.9, media), { a: 19.9, b: 29.9, on: true });
  // It keeps playing or not, as it was.
  assert.deepEqual(setLoopStart({ ...loop, on: false }, 12, media), { a: 12, b: 20, on: false });
  // Near the end of the media B stops at the end; at the very end A gives way.
  assert.deepEqual(setLoopStart(loop, 55, media), { a: 55, b: 60, on: true });
  assert.deepEqual(setLoopStart(loop, 60, media), { a: 59.7, b: 60, on: true });
  assert.deepEqual(setLoopStart(loop, -3, media), { a: 0, b: 20, on: true });
});

test("loop: B ends the loop and starts it; B before A is refused", () => {
  assert.deepEqual(setLoopEnd({ a: 5, b: null, on: false }, 9, media), { a: 5, b: 9, on: true });
  assert.equal(setLoopEnd({ a: 5, b: null, on: false }, 4, media), null);
  assert.equal(setLoopEnd({ a: 5, b: 9, on: true }, 4.999, media), null);
  // B on A makes the shortest loop.
  assert.deepEqual(setLoopEnd({ a: 5, b: null }, 5, media), { a: 5, b: 5.3, on: true });
  // Without A the loop runs from the start.
  assert.deepEqual(setLoopEnd(null, 8, media), { a: 0, b: 8, on: true });
  // B moves the end of a loop that was off, and turns it on.
  assert.deepEqual(setLoopEnd({ a: 5, b: 9, on: false }, 15, media), { a: 5, b: 15, on: true });
  // Past the end of the media, B is the end.
  assert.deepEqual(setLoopEnd({ a: 5, b: null }, 70, media), { a: 5, b: 60, on: true });
  assert.deepEqual(setLoopEnd({ a: 59.9, b: null }, 60, media), { a: 59.7, b: 60, on: true });
});

test("loop: the Loop button arms while playing, else loops two measures once synced, else 5 s", () => {
  assert.deepEqual(newLoop(42.5, { playing: true, duration: 200 }), { a: 42.5, b: null, on: false });
  assert.deepEqual(newLoop(42.5, { duration: 200 }), { a: 42.5, b: 47.5, on: true });
  // Near the end the 5 s end at the end; shorter media is looped whole.
  assert.deepEqual(newLoop(198, { duration: 200 }), { a: 195, b: 200, on: true });
  assert.deepEqual(newLoop(1, { duration: 3 }), { a: 0, b: 3, on: true });
  assert.deepEqual(newLoop(7, { duration: 0 }), { a: 7, b: 12, on: true });

  const bars = [2, 4, 6, 8, 10];
  // The measure under the playhead and the next.
  assert.deepEqual(newLoop(5, { duration: 200, bars }), { a: 4, b: 8, on: true });
  assert.deepEqual(newLoop(4, { duration: 200, bars }), { a: 4, b: 8, on: true });
  // In the last measure there is no next one.
  assert.deepEqual(newLoop(9, { duration: 200, bars }), { a: 8, b: 10, on: true });
  // Before the first mark: the first two measures.
  assert.deepEqual(newLoop(1, { duration: 200, bars }), { a: 2, b: 6, on: true });
  // Past the last bar line (or within a millisecond of it) the loop is in seconds.
  assert.deepEqual(newLoop(11, { duration: 200, bars }), { a: 11, b: 16, on: true });
  assert.deepEqual(newLoop(9.9995, { duration: 200, bars }), { a: 10, b: 15, on: true });
});

test("loop: jumping outside the loop is told apart from jumping inside it", () => {
  const loop = { a: 10, b: 20, on: true };
  assert.equal(outsideLoop(loop, 9.99), true);
  assert.equal(outsideLoop(loop, 10), false);
  assert.equal(outsideLoop(loop, 19.99), false);
  assert.equal(outsideLoop(loop, 20), true);
  assert.equal(outsideLoop({ a: 10, b: null }, 3), false);
  assert.equal(outsideLoop(null, 3), false);
});

test("loop: snapping moves the ends to the nearest bar lines, at least one bar apart", () => {
  const bars = [0, 2, 4, 6];
  assert.equal(snapTime(2.9, bars), 2);
  assert.equal(snapTime(3, bars), 2); // halfway: the earlier
  assert.equal(snapTime(3.1, bars), 4);
  assert.equal(snapTime(-1, bars), 0);
  assert.equal(snapTime(99, bars), 6);
  assert.equal(snapTime(3.3, []), 3.3);

  assert.deepEqual(snapLoop({ a: 1.2, b: 4.9, on: true }, bars), { a: 2, b: 4, on: true });
  assert.deepEqual(snapLoop({ a: 2.2, b: 2.6, on: false }, bars), { a: 2, b: 4, on: false });
  assert.deepEqual(snapLoop({ a: 5.8, b: 6.5, on: true }, bars), { a: 4, b: 6, on: true });
  // Nothing to snap to, or nothing to snap.
  const loop = { a: 1.2, b: 4.9, on: true };
  assert.equal(snapLoop(loop, [3]), loop);
  assert.deepEqual(snapLoop({ a: 1.2, b: null }, bars), { a: 1.2, b: null });
});

test("loop: zooming shows the loop plus 15% on each side, at least 4 s, inside the media; no loop, no zoom", () => {
  assert.deepEqual(zoomWindow({ a: 40, b: 60 }, 300), { start: 37, end: 63 });
  assert.deepEqual(zoomWindow({ a: 10, b: 11 }, 300), { start: 8.5, end: 12.5 });
  assert.deepEqual(zoomWindow({ a: 0, b: 10 }, 300), { start: 0, end: 13 });
  assert.deepEqual(zoomWindow({ a: 290, b: 300 }, 300), { start: 287, end: 300 });
  assert.deepEqual(zoomWindow({ a: 0.5, b: 2 }, 3), { start: 0, end: 3 });
  assert.deepEqual(zoomWindow({ a: 0.5, b: 1 }, 0), { start: 0, end: 4 });
  // Without a whole loop (none yet, or armed and waiting for B) there is nothing to zoom to.
  assert.equal(zoomWindow(null, 60), null);
  assert.equal(zoomWindow(undefined, 60), null);
  assert.equal(zoomWindow({ a: 10, b: null, on: false }, 60), null);
  assert.equal(zoomWindow(setLoopStart(null, 10, media), 60), null);
  assert.equal(zoomWindow({ a: NaN, b: 20 }, 60), null);
});

test("loop: YouTube's wrap timer fires 0.04 s before B, at the playback rate", () => {
  const loop = { a: 10, b: 20, on: true };
  near(wrapDelay(loop, 15, 1), 4.96);
  near(wrapDelay(loop, 15, 0.5), 9.96);
  near(wrapDelay(loop, 15, 2), 2.46);
  assert.equal(wrapDelay(loop, 19.98, 1), 0);
  assert.equal(wrapDelay(loop, 25, 1), 0);
  assert.equal(wrapDelay(loop, 15, 0), null);
  assert.equal(wrapDelay(loop, 15, NaN), null);
  assert.equal(wrapDelay(loop, NaN, 1), null);
  assert.equal(wrapDelay({ a: 10, b: null }, 15, 1), null);
});

test("loop: labels for the Loop button and the bar readout", () => {
  assert.equal(clockTime(58.43), "0:58.4");
  assert.equal(clockTime(69.95), "1:10.0");
  assert.equal(clockTime(59.96), "1:00.0");
  assert.equal(clockTime(5), "0:05.0");
  assert.equal(clockTime(-3), "0:00.0");
  assert.equal(clockTime(NaN), "0:00.0");
  assert.equal(clockTime(3725.25, 2), "62:05.25");
  assert.equal(clockTime(61, 0), "1:01");

  assert.equal(loopLabel(null), "Loop");
  assert.equal(loopLabel({ a: 3, b: null, on: false }), "Set B");
  assert.equal(loopLabel({ a: 58.4, b: 69.9, on: true }), "A–B 11.5s");
  assert.equal(loopRangeLabel({ a: 58.4, b: 69.9 }), "A–B 0:58.4–1:09.9");
});
