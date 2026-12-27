// The app shell through repeats and endings: Previous and Next, the loop's start and the measures it
// plays (src/transport.js); on a synced recording the measure loops, their names, a jump to a measure
// that plays more than once, and what a measure tapped while syncing does (src/practice/timeline.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Transport } from '../src/transport.js';
import { loopBars, loopMeasures, measureLoopTimes, measureTime, syncPickText } from '../src/practice/timeline.js';

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
// Measures `from` to `to` (indexes as printed) in pass `pass`: [measure, pass] each.
const run = (from, to, pass = 1) => range(from, to).map((measure) => [measure, pass]);

// A score of 4/4 measures as parseMusicXML builds it, playing them in the order `plays` gives, as
// repeats.js playOrder unrolls the score's repeats: measures in the score's own beats, playOrder (and
// totalBeats) in performance beats. The shell is tested on the order, not on how it is read.
function scoreWith(count, plays) {
  const measures = Array.from({ length: count }, (_, index) => ({
    index, label: String(index + 1), startBeat: index * 4, beats: 4, nominalBeats: 4, pickup: false, timeSignature: '4/4',
  }));
  const order = plays.map(([measure, pass], index) => ({ ...measures[measure], index, measure, pass, startBeat: index * 4 }));
  return { measures, playOrder: order, totalBeats: order.length * 4, parts: [{ id: 'P1', instrument: 'piano' }], tempos: [{ beat: 0, bpm: 120 }], events: [] };
}
// Harbour Steps: 1 |: 2 … 8 [1. 9 :| [2. 10 | 11. Plays 1 2…8 9 2…8 10 11.
const harbour = () => scoreWith(11, [...run(0, 8), ...run(1, 7, 2), ...run(9, 9, 2), ...run(10, 10)]);
// Nine Lanterns: 1 … 8 |: 9 … 32 :| 33. Plays bars 9 to 32 twice, then 33.
const lanterns = () => scoreWith(33, [...run(0, 31), ...run(8, 31, 2), ...run(32, 32)]);

const audio = { now: 0, start: async () => {}, stop() {}, note() {}, click() {} };
function playerFor(score, loop = null) {
  const player = new Transport(audio, () => {});
  player.setScore(score);
  if (loop) {
    player.first = loop[0];
    player.last = loop[1];
    player.loop = true;
  }
  return player;
}
// The performance beat where pass `pass` of measure `measure` (as printed, from 0) starts.
const startOf = (score, measure, pass = 1) => score.playOrder.find((e) => e.measure === measure && e.pass === pass).startBeat;

test('Previous and Next go to the measure before or after in the order they play, in that pass', () => {
  const score = harbour();
  // A loop over both endings (9 and 10) plays the repeat between them: 9, 2…8, 10.
  const player = playerFor(score, [8, 9]);
  assert.deepEqual(player.bounds(), [startOf(score, 8), startOf(score, 9, 2) + 4]);
  player.seek(startOf(score, 8));
  // Previous from the 1st ending is bar 8 of the first pass, outside what the loop plays (the loop
  // goes off), not bar 8 of the second pass inside it, 52 s later.
  assert.equal(player.stepStart(-1), startOf(score, 7, 1));
  assert.equal(player.playsFrom(player.stepStart(-1)), false);
  // Next from the 1st ending is bar 2 again, inside the loop: it stays.
  assert.equal(player.stepStart(1), startOf(score, 1, 2));
  assert.equal(player.playsFrom(player.stepStart(1)), true);
  // Nine Lanterns, a loop over bars 9 to 32: Next from bar 32 is bar 9 of the second pass, past the loop.
  const lanternsScore = lanterns();
  const looped = playerFor(lanternsScore, [8, 31]);
  looped.seek(startOf(lanternsScore, 31));
  assert.equal(looped.stepStart(1), startOf(lanternsScore, 8, 2));
  assert.equal(looped.playsFrom(looped.stepStart(1)), false);
  // At the ends of the score a step stays put.
  looped.seek(0);
  assert.equal(looped.stepStart(-1), 0);
  looped.seek(lanternsScore.totalBeats - 1);
  assert.equal(looped.stepStart(1), startOf(lanternsScore, 32));
});

test('play starts where the cursor is only inside the beats the loop plays, their end excluded', () => {
  const score = harbour();
  // Bars 2 to 9: the first pass, from bar 2 to the 1st ending ([4, 36]).
  const player = playerFor(score, [1, 8]);
  assert.deepEqual(player.bounds(), [4, 36]);
  assert.equal(player.playsFrom(4), true);
  assert.equal(player.playsFrom(35.5), true);
  // Beat 36 is bar 2 of the second pass: play would start at bar 2 of the first, so a new loop moves
  // the cursor there (main.js applyLoopRange).
  assert.equal(player.playsFrom(36), false);
  assert.equal(player.playsFrom(0), false);
  // A loop over both endings: bar 5 of the second pass plays in it, although 5 is not one of its
  // measures, so the cursor there stays.
  const endings = playerFor(score, [8, 9]);
  assert.equal(endings.playsFrom(startOf(score, 4, 2)), true);
  assert.equal(endings.playsFrom(startOf(score, 4, 1)), false);
  // Without a loop the whole score plays, its very end excluded.
  const straight = playerFor(score);
  assert.equal(straight.playsFrom(0), true);
  assert.equal(straight.playsFrom(score.totalBeats), false);
});

test('a play from outside the loop starts at its start', () => {
  const player = playerFor(harbour(), [1, 8]);
  player.seek(36);
  player.restart();
  const started = player.beat;
  player.pause();
  assert.equal(started, 4);
});

test('the measures a loop plays: through a repeat between a 1st and a 2nd ending, more than its own', () => {
  const score = harbour();
  assert.deepEqual([...playerFor(score, [8, 9]).loopBars()].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual([...playerFor(score, [1, 3]).loopBars()].sort((a, b) => a - b), [1, 2, 3]);
  assert.deepEqual([...playerFor(lanterns(), [8, 11]).loopBars()].sort((a, b) => a - b), [8, 9, 10, 11]);
});

// A synced recording's bar lines (main.js syncBarLines: measures as the score numbers them), one
// every 2 s from 2 s, in the order these measures play, and the end of the score.
const linesFor = (bars) => [...bars.map((bar, i) => ({ time: 2 + 2 * i, bar })), { time: 2 + 2 * bars.length, bar: null }];
// Harbour Steps as played: 1 2…8 9 2…8 10 11.
const HARBOUR = linesFor([0, ...range(1, 8), ...range(1, 7), 9, 10]);
// Nine Lanterns as played: 1…32, 9…32, 33.
const LANTERNS = linesFor([...range(0, 31), ...range(8, 31), 32]);
const timeOf = (lines, bar, pass = 1) => lines.filter((line) => line.bar === bar)[pass - 1].time;

test('a measure loop over a 1st and a 2nd ending on a synced recording loops the repeat between them, as on Sounds', () => {
  // Bars 9 and 10: 9, 2…8, 10, from bar 9's line to bar 11's.
  assert.deepEqual(measureLoopTimes(HARBOUR, 8, 9), { a: timeOf(HARBOUR, 8), b: timeOf(HARBOUR, 10) });
  // Named and drawn as bars 9 to 10, though it plays bars 2 to 8 again.
  const loop = { ...measureLoopTimes(HARBOUR, 8, 9), on: true };
  assert.deepEqual(loopMeasures(loop, HARBOUR), { first: 8, last: 9 });
  assert.deepEqual([...loopBars(loop, HARBOUR)].sort((a, b) => a - b), range(1, 9));
  // Bars 9 to 33 of Nine Lanterns: once through the repeat (bar 9 of the second pass on), as Sounds
  // plays it, wherever the play head is.
  assert.deepEqual(measureLoopTimes(LANTERNS, 8, 32, { near: 0 }), { a: timeOf(LANTERNS, 8, 2), b: timeOf(LANTERNS, 32) + 2 });
  // Bars 10 to 12 play twice the same way: the pass nearest the play head.
  assert.deepEqual(measureLoopTimes(LANTERNS, 9, 11, { near: 0 }), { a: timeOf(LANTERNS, 9), b: timeOf(LANTERNS, 12) });
  assert.deepEqual(measureLoopTimes(LANTERNS, 9, 11, { near: 70 }), { a: timeOf(LANTERNS, 9, 2), b: timeOf(LANTERNS, 12, 2) });
});

test('a time loop that runs on through a jump back is named by its times, not by its first and last bars', () => {
  // From bar 9 of the first pass to the end of bar 12 of the second: 28 bars, not "measures 9–12".
  const across = { a: timeOf(LANTERNS, 8), b: timeOf(LANTERNS, 12, 2), on: true };
  assert.equal(loopMeasures(across, LANTERNS), null);
  assert.equal([...loopBars(across, LANTERNS)].length, 24);
  // From bar 20 of the first pass to the end of bar 26 of the second: 31 bars.
  assert.equal(loopMeasures({ a: timeOf(LANTERNS, 19), b: timeOf(LANTERNS, 26, 2), on: true }, LANTERNS), null);
  // Bars 9 to 12 in either pass are measures 9–12.
  assert.deepEqual(loopMeasures({ a: timeOf(LANTERNS, 8, 2), b: timeOf(LANTERNS, 12, 2), on: true }, LANTERNS), { first: 8, last: 11 });
  assert.deepEqual(loopMeasures({ a: timeOf(LANTERNS, 8), b: timeOf(LANTERNS, 12), on: true }, LANTERNS), { first: 8, last: 11 });
  // Both passes of bars 9 to 33 are not the loop bars 9–33 make (once through).
  assert.equal(loopMeasures({ a: timeOf(LANTERNS, 8), b: timeOf(LANTERNS, 32) + 2, on: true }, LANTERNS), null);
  // A loop off the bar lines is named by the measures it overlaps.
  assert.deepEqual(loopMeasures({ a: timeOf(LANTERNS, 2) + 0.5, b: timeOf(LANTERNS, 5) - 0.5, on: true }, LANTERNS), { first: 2, last: 4 });
});

test('a jump to a measure that plays twice in a synced recording: its first or last pass, ahead in the pass that plays, else the nearest, inside the loop first', () => {
  // |: 1 … 28 :|, both passes synced.
  const lines = linesFor([...range(0, 27), ...range(0, 27)]);
  const playhead = timeOf(lines, 4) + 1; // in bar 5 of the first pass
  // Home: bar 1's first pass, not its next one from the play head (the second).
  assert.equal(measureTime(lines, 0, 0), timeOf(lines, 0));
  // End: the last bar's last pass.
  assert.equal(measureTime(lines, 27, Infinity), timeOf(lines, 27, 2));
  // ↑ to bar 3: its pass nearest the play head, back in time.
  assert.equal(measureTime(lines, 2, playhead), timeOf(lines, 2));
  assert.equal(measureTime(lines, 2, timeOf(lines, 4, 2)), timeOf(lines, 2, 2));
  // While a loop over the second pass is on, its pass inside the loop.
  const loop = { a: timeOf(lines, 0, 2), b: timeOf(lines, 8, 2), on: true };
  assert.equal(measureTime(lines, 0, 0, loop), timeOf(lines, 0, 2));
  assert.equal(measureTime(lines, 0, 0, { ...loop, on: false }), timeOf(lines, 0));
  // Ahead in the pass that plays, however far: in Nine Lanterns from bar 20 of the second pass, bar 32 is
  // the second pass's (as near the first pass's, back in time). Behind, the nearest: from bar 30 of
  // the first pass, bar 10 is the second pass's, 4 bars on.
  assert.equal(measureTime(LANTERNS, 31, timeOf(LANTERNS, 19, 2)), timeOf(LANTERNS, 31, 2));
  assert.equal(measureTime(LANTERNS, 9, timeOf(LANTERNS, 29) + 1), timeOf(LANTERNS, 9, 2));
  // Paused a hair before bar 9's second line, the cursor shows bar 9 the second time: bar 13 is that pass's.
  assert.equal(measureTime(LANTERNS, 12, timeOf(LANTERNS, 8, 2) - 0.01), timeOf(LANTERNS, 12, 2));
  // A measure the recording never plays.
  assert.equal(measureTime(lines, 40, 0), null);
  assert.equal(measureTime([], 0, 0), null);
});

test('a jump from a hair before the bar line where a pass starts again is in that pass, ahead, though the first is nearer', () => {
  // Nine Lanterns paused 0.01 s before bar 9's second bar line: the cursor shows bar 9 the second time (a
  // line a hair ahead counts as reached, as for a step). Bar 30 is that pass's, 21 bars ahead, not the
  // first pass's, 3 bars back.
  const near = timeOf(LANTERNS, 8, 2) - 0.01;
  assert.equal(measureTime(LANTERNS, 29, near), timeOf(LANTERNS, 29, 2));
  assert.equal(measureTime(LANTERNS, 31, near), timeOf(LANTERNS, 31, 2));
});

test('a measure tapped while syncing that the repeats never reach is named, not taken for bar 1', () => {
  const names = { played: (bar) => ['1', '2', '3', '4', '2', '3', '5'][bar], printed: (bar) => String(bar + 1) };
  // 1 |: 2 3 [1. 4 :| [2. 5 | [3. 6, with the repeat played twice: the 3rd ending is never reached, so
  // a tap on bar 6 picks nothing (quick-sync's pickMeasure leaves picked null).
  assert.equal(syncPickText(null, 5, names), 'The score’s repeats skip bar 6.');
  // A measure that plays: the bar the next tap marks, as it plays.
  assert.equal(syncPickText(4, 1, names), 'Next tap marks bar 2');
  assert.equal(syncPickText(0, 0), 'Next tap marks bar 1');
});
