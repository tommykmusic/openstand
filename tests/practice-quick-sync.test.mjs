// Quick sync: the tapped downbeats, a tapped or typed tempo, and every measure's mark they give.
import test from "node:test";
import assert from "node:assert/strict";
import {
  TEMPO_LIMITS,
  TEMPO_TAPS,
  TEMPO_TAP_RESET_SECONDS,
  WINDOW_SECONDS,
  SLOWEST_TAPPED_BPM,
  SYNC_GUIDE,
  cleanTempo,
  barName,
  firstDownbeat,
  anchorRuns,
  runTempo,
  pickupMark,
  fillMarks,
  TempoTapper,
  tapPulse,
  tapMeter,
  tapsNeeded,
  countsEighths,
  tempoGuide,
  tempoHint,
  readingWords,
  tempoStatus,
  SyncSession,
  passName,
  serializeSyncSession,
  parseSyncSession,
} from "../src/practice/quick-sync.js";
import { syncKey, recordingSourceKey } from "../src/practice/sessions.js";
import { measureTime } from "../src/practice/timeline.js";

// count measures of `beats` beats each: S(k) = k * beats.
const bars = (count, beats = 4, timeSignature = "4/4") =>
  Array.from({ length: count }, (_, index) => ({
    index,
    label: String(index + 1),
    startBeat: index * beats,
    beats,
    nominalBeats: beats,
    pickup: false,
    timeSignature,
  }));
const pairs = (marks) => marks.map((mark) => [mark.t, mark.bar]);
const close = (actual, expected, tolerance = 0.002) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be ${expected} ± ${tolerance}`);

// A score with a pickup: one beat, then full 4/4 measures (labels 0, 1, 2, …).
const withPickup = (count) => [
  { index: 0, label: "0", startBeat: 0, beats: 1, nominalBeats: 4, pickup: true, timeSignature: "4/4" },
  ...Array.from({ length: count - 1 }, (_, i) => ({
    index: i + 1,
    label: String(i + 1),
    startBeat: 1 + i * 4,
    beats: 4,
    nominalBeats: 4,
    pickup: false,
    timeSignature: "4/4",
  })),
];

test("quick sync: the constants and the guide line", () => {
  assert.deepEqual(TEMPO_LIMITS, { min: 10, max: 600 });
  assert.equal(TEMPO_TAPS, 4);
  assert.equal(TEMPO_TAP_RESET_SECONDS, 2.5);
  assert.equal(WINDOW_SECONDS, 4);
  assert.equal(SYNC_GUIDE, "Tap on the first beat of each measure");
});

test("quick sync: tempos, measure names and the first downbeat", () => {
  assert.equal(cleanTempo(96), 96);
  assert.equal(cleanTempo("100"), 100);
  assert.equal(cleanTempo(99.456), 99.46);
  assert.equal(cleanTempo(3), 10);
  assert.equal(cleanTempo(5000), 600);
  for (const junk of [0, -5, NaN, Infinity, "", " ", "x", null, undefined, {}]) assert.equal(cleanTempo(junk), null);
  assert.equal(barName(bars(4), 2), "3");
  assert.equal(barName(withPickup(4), 0), "0");
  assert.equal(barName([{ label: "" }], 0), "1");
  assert.equal(firstDownbeat(bars(4)), 0);
  assert.equal(firstDownbeat(withPickup(4)), 1);
  assert.equal(firstDownbeat([{ pickup: true }]), 0);
});

test("quick sync: tap tempo counts the meter's beat, at the speed the recording plays", () => {
  const tapper = new TempoTapper();
  assert.equal(tapper.bpm(), null);
  assert.equal(tapper.remaining(10), 0, "no run going");
  [10, 10.6, 11.2].forEach((t) => tapper.tap(t));
  assert.equal(tapper.count, 3);
  assert.equal(tapper.bpm(), null, "three taps are not enough");
  assert.equal(tapper.remaining(11.3), 1, "one more tap");
  assert.equal(tapper.remaining(11.2 + TEMPO_TAP_RESET_SECONDS + 0.1), 0, "the run ran out");
  assert.equal(tapper.tap(11.8), 4);
  assert.equal(tapper.bpm(), 100);
  assert.equal(tapper.remaining(11.9), 0, "it has a tempo");
  // At half speed the same taps are a recording twice as fast; in 6/8 a tap is a dotted quarter.
  assert.equal(tapper.bpm(0.5), 200);
  assert.equal(tapper.bpm(1, 1.5), 150);
  // A doubled tap is left out.
  tapper.tap(12.1);
  tapper.tap(12.4);
  tapper.tap(13.0);
  close(tapper.bpm(), 100, 0.01);
  // A long pause starts again.
  assert.equal(tapper.tap(13.0 + TEMPO_TAP_RESET_SECONDS + 0.1), 1);
  assert.equal(tapper.bpm(), null);
  // An earlier time (another clock) starts again too.
  assert.equal(tapper.tap(1), 1);
  tapper.reset();
  assert.equal(tapper.count, 0);
  assert.deepEqual(tapPulse("4/4"), { pulse: 1, perBar: 4 });
  assert.deepEqual(tapPulse("3/4"), { pulse: 1, perBar: 3 });
  assert.deepEqual(tapPulse("6/8"), { pulse: 1.5, perBar: 2 });
  assert.deepEqual(tapPulse("9/8"), { pulse: 0.5, perBar: 9 });
  assert.deepEqual(tapPulse("7/8"), { pulse: 0.5, perBar: 7 });
  assert.deepEqual(tapPulse("2/2"), { pulse: 2, perBar: 2 });
});

test("quick sync: runs of rising measures, and the tempo at the end of a run", () => {
  const runs = anchorRuns([
    { t: 1, bar: 0 },
    { t: 3, bar: 1 },
    { t: 9, bar: 4 },
    { t: 11, bar: 0 },
    { t: 12, bar: 0 },
  ]);
  assert.deepEqual(
    runs.map((run) => run.map((a) => a.bar)),
    [[0, 1, 4], [0], [0]],
  );
  const measures = bars(8);
  // 16 beats over the 8 s from the latest downbeat at least 4 s before the last one: 2 beats/s.
  assert.equal(runTempo(measures, runs[0]), 16 / 8);
  assert.equal(runTempo(measures, [{ t: 1, bar: 0 }, { t: 4.5, bar: 1 }]), null, "shorter than the window");
  assert.equal(runTempo(measures, [{ t: 1, bar: 0 }]), null);
  assert.equal(runTempo(measures, []), null);
});

test("quick sync: one downbeat and a tempo fill in every measure", () => {
  const measures = bars(8); // 4/4
  // 120 BPM: 2 s a measure.
  assert.deepEqual(pairs(fillMarks(measures, [{ t: 2, bar: 0 }], 120)), [
    [2, 0], [4, 1], [6, 2], [8, 3], [10, 4], [12, 5], [14, 6], [16, 7],
  ]);
  // Not past the end of the recording.
  assert.deepEqual(pairs(fillMarks(measures, [[2, 0]], 120, 9)), [[2, 0], [4, 1], [6, 2], [8, 3]]);
  // From a measure picked on the score: nothing is guessed before it.
  assert.deepEqual(pairs(fillMarks(measures, [[30, 5]], 60)), [[30, 5], [34, 6], [38, 7]]);
  // No tempo: the tapped downbeats only.
  assert.deepEqual(pairs(fillMarks(measures, [[2, 0], [4, 1]], null)), [[2, 0], [4, 1]]);
  assert.deepEqual(fillMarks(measures, [], 120), []);
  // The score's own meters: a 3/4 measure is three beats.
  const mixed = [
    { startBeat: 0, beats: 4, timeSignature: "4/4" },
    { startBeat: 4, beats: 3, timeSignature: "3/4" },
    { startBeat: 7, beats: 4, timeSignature: "4/4" },
    { startBeat: 11, beats: 4, timeSignature: "4/4" },
  ];
  assert.deepEqual(pairs(fillMarks(mixed, [[1, 0]], 60)), [[1, 0], [5, 1], [8, 2], [12, 3]]);
});

test("quick sync: between tapped downbeats the measures are spread over their beats", () => {
  const measures = bars(8);
  // Measures 0 and 3 tapped 9 s apart: 3 s a measure between them; after measure 3, the tempo.
  assert.deepEqual(pairs(fillMarks(measures, [[2, 0], [11, 3]], 120)), [
    [2, 0], [5, 1], [8, 2], [11, 3], [13, 4], [15, 5], [17, 6], [19, 7],
  ]);
  // The music jumps back (measure 0 again at 9 s): the first pass stops short of it.
  assert.deepEqual(pairs(fillMarks(measures, [[1, 0], [9, 0]], 120)), [
    [1, 0], [3, 1], [5, 2], [7, 3], [9, 0], [11, 1], [13, 2], [15, 3], [17, 4], [19, 5], [21, 6], [23, 7],
  ]);
  // A mark just before the next pass's downbeat would replace it: it is left out.
  const tight = fillMarks(measures, [[1, 0], [8.9, 0]], 120);
  assert.deepEqual(tight.slice(0, 5).map((m) => m.bar), [0, 1, 2, 3, 0]);
  // An earlier pass long enough to measure goes on at its own tempo (here 1 beat a second).
  assert.deepEqual(pairs(fillMarks(measures, [[0, 0], [8, 2], [20, 0]], 120)).slice(0, 5), [
    [0, 0], [4, 1], [8, 2], [12, 3], [16, 4],
  ]);
});

test("quick sync: the session follows the first downbeat and a typed tempo", () => {
  const session = new SyncSession(bars(8));
  assert.equal(session.synced, false);
  assert.equal(session.empty, true);
  assert.equal(session.syncLabel(), "Sync score");
  assert.equal(session.progressLabel(), "Or tap the first one, then set the tempo");
  assert.equal(session.nextBar(0), 0);
  assert.deepEqual(session.tap(2), { t: 2, bar: 0 });
  assert.equal(session.synced, false);
  assert.equal(session.progressLabel(), "1 mark · Keep tapping, or set the tempo");
  assert.equal(session.setTempo("abc"), false);
  assert.equal(session.setTempo(120), true);
  assert.equal(session.quick, true);
  assert.equal(session.synced, true);
  assert.equal(session.measureCount, 8);
  assert.equal(session.syncLabel(), "Synced (8 measures)");
  assert.equal(session.progressLabel(), "Synced (8 measures) · 120 BPM");
  // The score follows: halfway through measure 3 (beat 14 of the score) at 9 s.
  assert.deepEqual(session.position(9), { beat: 14, bar: 3, state: "synced" });
  assert.deepEqual(session.position(1), { beat: 0, bar: 0, state: "intro" });
  assert.equal(session.timeForBar(5), 12);
  assert.equal(session.timeForStep(9, 1), 10);
  assert.equal(session.timeForStep(9, -1), 6);
});

test("quick sync: a later tap corrects the nearest measure and the tempo after it", () => {
  const session = new SyncSession(bars(16), { anchors: [[2, 0]], bpm: 120 });
  // Measure 6 is due at 14 s by the tempo; the recording has it at 14.6 s (slower: 6 measures in 12.6 s).
  assert.equal(session.nextBar(14.6), 6);
  assert.deepEqual(session.tap(14.6), { t: 14.6, bar: 6 });
  assert.deepEqual(pairs(session.anchors), [[2, 0], [14.6, 6]]);
  // The tempo after it is the one measured: 24 beats in 12.6 s.
  close(session.bpm, (24 / 12.6) * 60, 0.01);
  // Between the two tapped downbeats the measures share the 12.6 s.
  close(session.marks.find((m) => m.bar === 3).t, 2 + 6.3);
  close(session.marks.find((m) => m.bar === 7).t, 14.6 + 2.1);
  // A tap within 150 ms of a tapped downbeat moves it.
  session.tap(14.5);
  assert.deepEqual(pairs(session.anchors), [[2, 0], [14.5, 6]]);
  // A tap nearer measure 9 than measure 10 corrects measure 9.
  const due9 = session.marks.find((m) => m.bar === 9).t;
  const due10 = session.marks.find((m) => m.bar === 10).t;
  const at = due9 + (due10 - due9) * 0.3;
  assert.equal(session.nextBar(at), 9);
  // A measure picked on the score is the one the next tap marks.
  session.pickNext(12);
  assert.equal(session.nextBar(at), 12);
  session.pickNext(99);
  assert.equal(session.picked, null);
});

test("quick sync: undo takes back taps and tempos, a tap tempo run is one step", () => {
  const session = new SyncSession(bars(8));
  session.tap(2);
  session.setTempo(100);
  session.setTempo(110, { merge: true });
  session.setTempo(120, { merge: true });
  assert.equal(session.bpm, 120);
  assert.equal(session.undo(), true);
  assert.equal(session.bpm, null, "the whole run of tempo taps goes in one step");
  assert.deepEqual(pairs(session.anchors), [[2, 0]]);
  assert.equal(session.undo(), true);
  assert.equal(session.anchors.length, 0);
  assert.equal(session.undo(), false);
  assert.equal(session.canUndo, false);
  // Clear sync is for good: undo brings nothing back.
  session.tap(2);
  session.setTempo(120);
  assert.equal(session.clear(), true);
  assert.equal(session.synced, false);
  assert.equal(session.empty, true);
  assert.equal(session.canUndo, false);
  assert.equal(session.undo(), false);
  assert.equal(session.empty, true);
  assert.equal(session.clear(), false);
  // After a restart (no history) undo removes the last tapped downbeat, then the tempo.
  const restarted = new SyncSession(bars(8), { anchors: [[2, 0], [6, 2]], bpm: 120 });
  restarted.undo();
  assert.deepEqual(pairs(restarted.anchors), [[2, 0]]);
  restarted.undo();
  assert.equal(restarted.anchors.length, 0);
  assert.equal(restarted.bpm, 120);
  restarted.undo();
  assert.equal(restarted.empty, true);
});

test("quick sync: plain taps keep sync.js's rules, and say how far they got", () => {
  const session = new SyncSession(bars(8));
  session.tap(2);
  session.tap(4);
  session.tap(6);
  assert.deepEqual(pairs(session.marks), [[2, 0], [4, 1], [6, 2]]);
  assert.equal(session.quick, false);
  assert.equal(session.synced, true);
  assert.equal(session.syncLabel(), "Synced (3 measures)");
  assert.equal(session.progressLabel(), "3 marks · ≈ 120 BPM");
  assert.equal(session.measuredBpm(), 120);
  // A measure played twice counts once.
  const twice = new SyncSession(bars(2), { anchors: [[1, 0], [3, 1], [5, 0], [7, 1]] });
  assert.equal(twice.syncLabel(), "Synced (2 measures)");
  const one = new SyncSession(bars(2), { anchors: [[1, 0], [3, 0]] });
  assert.equal(one.syncLabel(), "Synced (1 measure)");
  // A tempo before any tap waits for the first downbeat.
  const early = new SyncSession(bars(8), { bpm: 90 });
  assert.equal(early.progressLabel(), "90 BPM · Tap the first beat of a measure");
  early.tap(3);
  assert.equal(early.synced, true);
  assert.equal(early.marks[1].t, 5.667, "kept to the millisecond: 3 s + 4 beats at 1.5 beats a second");
});

test("quick sync: with a pickup, a pass starts on the first full measure", () => {
  const measures = withPickup(5); // pickup, then measures 1–4
  const session = new SyncSession(measures);
  assert.equal(session.nextBar(1), 1);
  assert.deepEqual(session.tap(1.5), { t: 1.5, bar: 1 });
  // Tapped again in the intro, it is a correction, not a new pass.
  assert.deepEqual(session.tap(1.2), { t: 1.2, bar: 1 });
  assert.deepEqual(pairs(session.anchors), [[1.2, 1]]);
  session.setTempo(120);
  // The pickup's one beat gets its mark half a second (at 120 BPM) before the first downbeat.
  assert.deepEqual(pairs(session.marks), [[0.7, 0], [1.2, 1], [3.2, 2], [5.2, 3], [7.2, 4]]);
  assert.equal(session.syncLabel(), "Synced (5 measures)");
  // After the last measure the tune starts again on measure 1.
  assert.equal(session.nextBar(10), 1);
  session.tap(10);
  assert.deepEqual(session.marks.slice(-4).map((m) => m.bar), [1, 2, 3, 4]);
  // Picked on the score, the pickup itself can be marked.
  session.pickNext(0);
  assert.equal(session.nextBar(20), 0);
});

test("quick sync: shown position, bar lines and snapping", () => {
  const session = new SyncSession(bars(8), { anchors: [[2, 0]], bpm: 120 });
  // Paused a millisecond before measure 4 starts: shown on measure 4; playing: where it is.
  assert.deepEqual(session.displayPosition(9.999, true), { beat: 16, bar: 4, state: "synced" });
  assert.equal(session.displayPosition(9.999, false).bar, 3);
  assert.equal(session.displayPosition(9.5, true).bar, 3);
  // Just before the first mark, paused: on it rather than in the intro.
  assert.deepEqual(session.displayPosition(1.98, true), { beat: 0, bar: 0, state: "synced" });
  assert.equal(session.displayPosition(1.9, true).state, "intro");
  assert.deepEqual(session.barTimes(), [2, 4, 6, 8, 10, 12, 14, 16, 18]);
  assert.deepEqual(session.barTimes(11), [2, 4, 6, 8, 10]);
  assert.equal(session.snap(6.9), 6);
  assert.equal(session.snap(7.1), 8);
  assert.equal(session.snap(0), 2);
  assert.equal(session.snap(40), 18);
  assert.equal(new SyncSession(bars(8)).snap(6.9), 6.9);
  assert.equal(session.barLines().at(-1).bar, null, "the end of the score");
});

test("quick sync: a new engraving of the score and the recording's length", () => {
  const session = new SyncSession(bars(8), { anchors: [[2, 0]], bpm: 120 });
  const again = bars(8);
  session.setMeasures(again);
  assert.equal(session.measures, again);
  assert.equal(session.marks.length, 8);
  session.setDuration(9);
  assert.equal(session.marks.length, 4);
  session.setDuration(0);
  assert.equal(session.marks.length, 8);
  // A shorter score drops what it does not have.
  session.setMeasures(bars(3));
  assert.deepEqual(session.marks.map((m) => m.bar), [0, 1, 2]);
  assert.equal(session.tempoMeter(), "4/4");
});

test("quick sync: storage keeps every measure's mark, and the taps and tempo", () => {
  const measures = bars(8);
  const session = new SyncSession(measures, { anchors: [[2, 0], [11, 3]], bpm: 120 });
  const raw = session.serialize();
  assert.equal(raw, serializeSyncSession(session));
  const value = JSON.parse(raw);
  assert.equal(value.v, 1);
  assert.deepEqual(value.anchors, [[2, 0], [11, 3]]);
  assert.equal(value.bpm, 120);
  assert.equal(value.marks.length, 8);
  // Every measure's mark, read back as the taps where there are no anchors.
  assert.deepEqual(value.marks.map(([, bar]) => bar), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(parseSyncSession(JSON.stringify({ v: 1, marks: value.marks }), 8).anchors.length, 8);
  const back = SyncSession.fromStorage(raw, measures);
  assert.deepEqual(pairs(back.marks), pairs(session.marks));
  assert.equal(back.bpm, 120);
  // Plain sync stores its marks only; they come back as the taps.
  const plain = new SyncSession(measures, { anchors: [[2, 0], [4, 1]] });
  assert.deepEqual(JSON.parse(plain.serialize()), { v: 1, marks: [[2, 0], [4, 1]] });
  assert.deepEqual(parseSyncSession(plain.serialize(), 8), { anchors: [{ t: 2, bar: 0 }, { t: 4, bar: 1 }], bpm: null });
  // Anything else is an empty sync (version 2 counts measures through repeats: see repeats.test.mjs).
  for (const junk of [null, "", "x", "[]", "{}", '{"v":3,"marks":[[1,0]]}', '{"v":1,"marks":"x"}'])
    assert.deepEqual(parseSyncSession(junk, 8), { anchors: [], bpm: null });
  assert.deepEqual(parseSyncSession('{"v":1,"marks":[[1,0],[3,1]],"anchors":[[1,0]],"bpm":"x"}', 8), {
    anchors: [{ t: 1, bar: 0 }, { t: 3, bar: 1 }],
    bpm: null,
  });
  assert.equal(SyncSession.fromStorage("garbage", measures).empty, true);
  // The key: per score and source.
  assert.equal(syncKey("demo", recordingSourceKey({ size: 1000, duration: 40.5 })), "openstand-sync:demo:rec:1000:40500");
});

// Taps whose gaps follow pattern (in written notes, from its start-th entry) at a tempo in quarter
// notes a minute, heard at rate; offsets: each tap's error in seconds. Returns every reading.
function tapAlong(meter, pattern, bpm, count, { rate = 1, start = 0, offsets = [] } = {}) {
  const tapper = new TempoTapper();
  const note = ((60 / bpm) * meter.unit) / rate;
  const readings = [];
  let t = 5;
  for (let i = 0; i < count; i++) {
    tapper.tap(t + (offsets[i] || 0));
    readings.push(tapper.read(rate, meter));
    t += pattern[(start + i) % pattern.length] * note;
  }
  return { tapper, readings, last: readings[readings.length - 1], at: t };
}

test("quick sync: what a tapped tempo counts in a meter", () => {
  assert.deepEqual(tapMeter("7/8"), { timeSignature: "7/8", unit: 0.5, pulse: 0.5, bar: 3.5, perBar: 7, groups: [3, 2, 2], units: [3.5] });
  assert.deepEqual(tapMeter("9/8").groups, [2, 2, 2, 3]);
  assert.deepEqual(tapMeter("5/8").groups, [2, 3]);
  assert.deepEqual(tapMeter("3+3+2/8").groups, [3, 3, 2], "the groups the signature spells out");
  assert.equal(tapMeter("2+2+2/8").groups, null, "equal groups are no felt beats");
  assert.deepEqual(tapMeter("4/4"), { timeSignature: "4/4", unit: 1, pulse: 1, bar: 4, perBar: 4, groups: null, units: [4] });
  assert.deepEqual([tapMeter("6/8").pulse, tapMeter("6/8").perBar, tapMeter("6/8").units], [1.5, 2, [3]]);
  // Among eighth-note meters a 6/8 measure is tapped in eighths too (its dotted quarters, or the bar, when slower).
  assert.deepEqual([tapMeter("6/8", { eighths: true }).pulse, tapMeter("6/8", { eighths: true }).perBar, tapMeter("6/8", { eighths: true }).units], [0.5, 6, [1.5, 3]]);
  assert.equal(countsEighths(bars(4, 3.5, "7/8")), true);
  assert.equal(countsEighths([...bars(2, 4.5, "9/8"), ...bars(1, 3, "6/8")]), true);
  assert.equal(countsEighths(bars(4, 3, "6/8")), false);
  assert.equal(countsEighths(bars(4)), false);
  assert.equal(tapsNeeded(tapMeter("4/4")), TEMPO_TAPS);
  assert.equal(tapsNeeded(tapMeter("9/8")), 5, "a whole 2+2+2+3 and one more");
  assert.equal(tempoGuide(tapMeter("7/8")), "Tap tempo: 7 to a bar, or 3+2+2");
  assert.equal(tempoGuide(tapMeter("4/4")), "Tap tempo: 4 to a bar");
  assert.equal(tempoGuide(tapMeter("6/8")), "Tap tempo: 2 to a bar");
  assert.equal(tempoHint(tapMeter("9/8")), "Tap the beat five times or more: 9 to a bar, or 2+2+2+3");
  assert.equal(tempoHint(tapMeter("4/4")), "Tap the beat four times or more: 4 to a bar");
  assert.equal(SLOWEST_TAPPED_BPM, 30);
});

test("quick sync: tap tempo reads the felt beats of 7/8 (3+2+2), not half the tempo", () => {
  const meter = tapMeter("7/8");
  const felt = tapAlong(meter, [3, 2, 2], 120, 7);
  // One 3+2+2 may be chance: it waits for a second one, and says how many taps that takes.
  assert.deepEqual(felt.readings.slice(0, 6), [null, null, null, null, null, null]);
  assert.deepEqual(felt.last, { bpm: 120, how: "groups", perBar: 3, groups: [3, 2, 2] });
  assert.equal(readingWords(felt.last), "3+2+2");
  const early = new TempoTapper();
  [0, 0.75, 1.25].forEach((t) => early.tap(t));
  early.tap(1.75);
  assert.equal(early.read(1, meter), null);
  assert.equal(early.remaining(1.8, meter), 3, "seven taps make two cycles");
  // The sync bar's line says why the count went up, then what the taps were read as.
  assert.equal(tempoStatus(early, 1.8, meter), "Tap tempo · 3+2+2 · 3 more");
  const lastTap = felt.at - 0.75;
  assert.equal(tempoStatus(felt.tapper, lastTap + 0.1, meter), "Tap tempo · 120 BPM · tapped 3+2+2");
  assert.equal(tempoStatus(felt.tapper, lastTap + TEMPO_TAP_RESET_SECONDS + 0.1, meter), "", "the run is over");
  const plain = new TempoTapper();
  [0, 0.5].forEach((t) => plain.tap(t));
  assert.equal(plain.read(1, tapMeter("4/4")), null);
  assert.equal(tempoStatus(plain, 0.6, tapMeter("4/4")), "Tap tempo · 2 more");
  // Started on a 2 (2+2+3), at half speed, and with a slip at the end: still 120.
  assert.equal(tapAlong(meter, [3, 2, 2], 120, 9, { start: 1 }).last.bpm, 120);
  assert.equal(tapAlong(meter, [3, 2, 2], 120, 9, { rate: 0.5 }).last.bpm, 120);
  const slip = tapAlong(meter, [3, 2, 2], 120, 11, { offsets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -0.12] }).last;
  assert.equal(slip.how, "groups", "a slip keeps the felt beats");
  close(slip.bpm, 120, 120 * 0.05);
  // The meter's own beat: eighths, steady or a little uneven, are eighths.
  const eighths = tapAlong(meter, [1], 120, 4).last;
  assert.deepEqual(eighths, { bpm: 120, how: "beats", perBar: 7, groups: null });
  assert.equal(readingWords(eighths), "7 to a bar");
  const offsets = [0, 0.012, -0.01, 0.008, -0.012, 0.01, -0.006, 0.011, -0.009, 0.004, -0.011, 0.007, -0.004, 0.009];
  for (const reading of tapAlong(meter, [1], 120, 14, { offsets }).readings.slice(3)) {
    assert.equal(reading.how, "beats");
    close(reading.bpm, 120, 120 * 0.04);
  }
  // Once a bar: the bar.
  const once = tapAlong(meter, [7], 120, 4).last;
  assert.deepEqual([once.bpm, once.how, readingWords(once)], [120, "bars", "once a bar"]);
});

test("quick sync: tap tempo in 9/8 (2+2+2+3), 5/8 (2+3), 4/4 and 6/8", () => {
  const nine = tapMeter("9/8");
  const zeibekiko = tapAlong(nine, [2, 2, 2, 3], 60, 9);
  assert.equal(zeibekiko.readings[7], null, "eight taps: one more for two cycles");
  assert.deepEqual([zeibekiko.last.bpm, zeibekiko.last.how, readingWords(zeibekiko.last)], [60, "groups", "2+2+2+3"]);
  const eighths = tapAlong(nine, [1], 120, 5);
  assert.equal(eighths.readings[3], null, "9/8 needs five taps");
  assert.deepEqual([eighths.last.bpm, eighths.last.how], [120, "beats"]);
  assert.deepEqual([tapAlong(nine, [9], 150, 5).last.bpm, tapAlong(nine, [9], 150, 5).last.how], [150, "bars"]);
  assert.deepEqual([tapAlong(tapMeter("5/8"), [2, 3], 100, 7).last.bpm, tapAlong(tapMeter("5/8"), [2, 3], 100, 7).last.how], [100, "groups"]);
  assert.equal(tapAlong(tapMeter("5/8"), [1], 100, 4).last.bpm, 100);
  const four = tapMeter("4/4");
  assert.deepEqual(tapAlong(four, [1], 100, 4).last, { bpm: 100, how: "beats", perBar: 4, groups: null });
  // Slower than SLOWEST_TAPPED_BPM on the beat is once a bar (2.4 s a bar at 100 BPM).
  assert.deepEqual([tapAlong(four, [4], 100, 4).last.bpm, tapAlong(four, [4], 100, 4).last.how], [100, "bars"]);
  assert.equal(tapAlong(tapMeter("6/8"), [3], 80, 4).last.bpm, 80, "dotted quarters (three eighths) in 6/8");
  // Among eighth-note meters, a 6/8 measure: eighths, or its dotted quarters.
  const mixed68 = tapMeter("6/8", { eighths: true });
  assert.equal(tapAlong(mixed68, [1], 80, 4).last.bpm, 80);
  assert.deepEqual([tapAlong(mixed68, [3], 80, 4).last.bpm, readingWords(tapAlong(mixed68, [3], 80, 4).last)], [80, "2 to a bar"]);
  // The run's count: runs, and the reading goes with a new run.
  const tapper = new TempoTapper();
  [0, 0.6, 1.2, 1.8].forEach((t) => tapper.tap(t));
  const run = tapper.run;
  assert.equal(tapper.read(1, four).bpm, 100);
  assert.equal(tapper.active(2), true);
  tapper.tap(1.8 + TEMPO_TAP_RESET_SECONDS + 0.1);
  assert.equal(tapper.run, run + 1);
  assert.equal(tapper.reading, null);
  assert.equal(tapper.active(1.8 + TEMPO_TAP_RESET_SECONDS * 3), false);
});

test("quick sync: the session's tap meter follows the measure the tempo goes on from", () => {
  const mixed = [...bars(2, 4.5, "9/8")].concat(
    { index: 2, label: "3", startBeat: 9, beats: 3, nominalBeats: 3, pickup: false, timeSignature: "6/8" },
    { index: 3, label: "4", startBeat: 12, beats: 2.5, nominalBeats: 2.5, pickup: false, timeSignature: "5/8" },
  );
  const session = new SyncSession(mixed);
  assert.equal(session.tapMeter().timeSignature, "9/8");
  session.pickNext(2);
  session.tap(4);
  assert.equal(session.tapMeter().timeSignature, "6/8");
  assert.equal(session.tapMeter().pulse, 0.5, "eighths, as in the score's other measures");
  assert.equal(new SyncSession(bars(4, 3, "6/8")).tapMeter().pulse, 1.5);
});

test("quick sync: a pickup gets its mark from the tempo, and taps still go by the downbeats", () => {
  const measures = withPickup(5); // one beat, then 4/4
  const session = new SyncSession(measures, { anchors: [[3, 1]], bpm: 60 });
  assert.deepEqual(pairs(session.marks).slice(0, 3), [[2, 0], [3, 1], [7, 2]]);
  assert.deepEqual(session.position(2.5), { beat: 0.5, bar: 0, state: "synced" });
  assert.deepEqual(session.position(1.5), { beat: 0, bar: 0, state: "intro" });
  assert.equal(session.measureCount, 5);
  // A re-tap 0.3 s early still corrects the first downbeat, and the pickup moves with it.
  assert.equal(session.nextBar(2.7), 1);
  assert.deepEqual(session.tap(2.7), { t: 2.7, bar: 1 });
  assert.deepEqual(pairs(session.anchors), [[2.7, 1]]);
  assert.equal(session.marks[0].t, 1.7);
  // With two downbeats, at the tempo between them (4 beats in 2 s).
  assert.deepEqual(pickupMark(measures, [{ t: 3, bar: 1 }, { t: 5, bar: 2 }], 60), { t: 2.5, bar: 0 });
  // None before the recording starts, within 150 ms of the downbeat, without a tempo, or from another first measure.
  assert.equal(pickupMark(measures, [{ t: 0.5, bar: 1 }], 60), null);
  assert.equal(pickupMark(measures, [{ t: 3, bar: 1 }], 600), null);
  assert.equal(pickupMark(measures, [{ t: 3, bar: 1 }], null), null);
  assert.equal(pickupMark(measures, [{ t: 3, bar: 2 }], 60), null);
  assert.equal(pickupMark(bars(4), [{ t: 3, bar: 1 }], 60), null);
  assert.equal(new SyncSession(measures, { anchors: [[3, 1], [7, 2]] }).marks[0].bar, 1, "plain sync: the taps only");
  assert.deepEqual(fillMarks(measures, [[3, 1]], 60)[0], { t: 2, bar: 0 });
  assert.equal(fillMarks(measures, [[3, 1]], 60, Infinity, { pickup: false })[0].bar, 1);
  // Stored with the marks, and made again from the taps.
  assert.equal(JSON.parse(session.serialize()).marks[0][1], 0);
  assert.deepEqual(pairs(SyncSession.fromStorage(session.serialize(), measures).marks), pairs(session.marks));
});

// ── Repeats ──
// A play order (score.playOrder) of 4/4 measures, from the measures as the score numbers them (0 is
// bar 1) in the order they play: each with its pass and its start in performance beats. pickup: a
// first measure of pickupBeats.
const order = (printed, { pickup = false, pickupBeats = 1 } = {}) => {
  const seen = new Map();
  let at = 0;
  return printed.map((measure, index) => {
    const pass = (seen.get(measure) ?? 0) + 1;
    seen.set(measure, pass);
    const short = pickup && measure === 0;
    const beats = short ? pickupBeats : 4;
    const entry = { index, measure, pass, label: String(pickup ? measure : measure + 1), startBeat: at, beats, nominalBeats: 4, pickup: short, timeSignature: "4/4" };
    at += beats;
    return entry;
  });
};
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
// Nine Lanterns: bars 1 to 32, 9 to 32 again, then 33; 2 s a bar at 120 BPM. Bar 9's second time is 32,
// bar 33 is 56.
const LANTERNS = order([...range(0, 31), ...range(8, 31), 32]);
// Where a tap on a measure (as printed) goes on a synced recording, as seekBar in main.js picks it:
// measureTime over the session's bar lines, numbered as printed (main.js syncBarLines).
const tapTime = (session, measure, near, loop = null) =>
  measureTime(session.barLines().map((line) => (line.bar === null ? line : { ...line, bar: session.measures[line.bar].measure })), measure, near, loop);

test("quick sync, repeats: a measure picked on the score is taken in the pass the music is in", () => {
  // The tempo typed 5% fast: at 61 s the marks are in 9·2 while the recording plays bar 31.
  const fast = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 126 });
  assert.equal(fast.position(61).bar, 32);
  fast.pickMeasure(31, 61); // bar 32
  assert.equal(fast.picked, 31, "its first pass, which starts nearest the play head");
  fast.tap(62);
  assert.equal(fast.bpm, 120);
  // Every downbeat tapped into the second verse: bar 21 picked at 88.5 s is the 21 playing then.
  const plain = new SyncSession(LANTERNS);
  for (let k = 0; k <= 44; k++) plain.tap(2 * k);
  plain.pickMeasure(20, 88.5);
  assert.equal(plain.picked, 44);
  // Picked again, its other pass, and back: what timing cannot tell.
  plain.pickMeasure(20, 88.5);
  assert.equal(plain.picked, 20);
  plain.pickMeasure(20, 88.5);
  assert.equal(plain.picked, 44);
  // Before two marks give a time: the pass after the mark at or before the play head, else the first.
  const fresh = new SyncSession(LANTERNS);
  fresh.pickMeasure(19, 86);
  assert.equal(fresh.picked, 19);
  fresh.tap(86);
  fresh.pickMeasure(19, 87);
  assert.equal(fresh.picked, 43);
  // What the next tap marks, named with its pass where the measure plays more than once.
  assert.equal(passName(LANTERNS, 44), "21, 2nd time");
  assert.equal(passName(LANTERNS, 20), "21, 1st time");
  assert.equal(passName(LANTERNS, 56), "33");
  assert.equal(passName(bars(4), 2), "3");
});

test("quick sync, repeats: a pickup the repeat plays again is no downbeat either", () => {
  // A one-beat pickup (labelled 0), bars 1 to 4 repeated from the pickup, then bar 5.
  const again = order([0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 5], { pickup: true });
  const plain = new SyncSession(again);
  for (const t of [0.5, 2.5, 4.5, 6.5, 9, 11, 13, 15, 17]) plain.tap(t);
  // The second pass's first downbeat is bar 1's, not the pickup's.
  assert.deepEqual(plain.marks.map((mark) => mark.bar), [1, 2, 3, 4, 6, 7, 8, 9, 10]);
  assert.equal(plain.position(9.2).bar, 6);
  // Quick sync: the pickup's mark again at 8.5 s, bar 1's at 9 s. A downbeat tapped near the pickup's
  // mark is bar 1's, tapped early.
  const quick = new SyncSession(again, { anchors: [[0.5, 1]], bpm: 120 });
  assert.deepEqual(pairs(quick.marks).slice(5, 8), [[8.5, 5], [9, 6], [11, 7]]);
  assert.equal(quick.nextBar(8.6), 6);
  assert.deepEqual(quick.tap(8.6), { t: 8.6, bar: 6 });
  assert.deepEqual(pairs(quick.anchors), [[0.5, 1], [8.6, 6]]);
  // A pickup too short to keep its mark beside the downbeat's (a sixteenth): the downbeat's stays.
  const short = new SyncSession(order([0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 5], { pickup: true, pickupBeats: 0.25 }), {
    anchors: [[0.125, 1]],
    bpm: 120,
  });
  assert.deepEqual(pairs(short.marks).slice(3, 5), [[6.125, 4], [8.25, 6]]);
});

test("quick sync, repeats: a recording that leaves a repeat out, or plays it again, is marked by a jump", () => {
  // Plain sync: bars 1 to 32 tapped, then the recording goes on to bar 33.
  const plain = new SyncSession(LANTERNS);
  for (let k = 0; k <= 31; k++) plain.tap(2 * k);
  assert.equal(plain.nextBar(64), 32, "9, 2nd time");
  plain.pickMeasure(32, 63); // bar 33
  assert.equal(plain.picked, 56);
  assert.deepEqual(plain.tap(64), { t: 64, bar: 56, jump: true });
  // Bar 32 plays until 64 s: the second pass is not squeezed in.
  assert.equal(plain.position(63).bar, 31);
  assert.deepEqual(plain.barLines().filter((line) => line.time > 62 && line.time < 64), []);
  assert.equal(plain.timeForStep(62.5, 1), 64);
  assert.equal(plain.progressLabel(), "33 marks · ≈ 120 BPM");
  assert.equal(tapTime(plain, 14, 58.5), 28, "bar 15 plays only in the first verse");
  // A re-tap of that downbeat is still the jump; stored as [t, measure, 1] and read back so.
  assert.deepEqual(plain.tap(64.1), { t: 64.1, bar: 56, jump: true });
  assert.deepEqual(JSON.parse(plain.serialize()).marks.slice(-2), [[62, 31], [64.1, 56, 1]]);
  assert.deepEqual(SyncSession.fromStorage(plain.serialize(), LANTERNS).marks.at(-1), { t: 64.1, bar: 56, jump: true });

  // Quick sync: bar 1 and the tempo, then bar 33 picked and tapped where the fill has 9·2.
  const quick = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 120, duration: 70 });
  assert.equal(quick.position(65).bar, 32);
  quick.pickMeasure(32, 63.5);
  assert.deepEqual(quick.tap(64), { t: 64, bar: 56, jump: true });
  assert.equal(quick.bpm, 120, "not measured across the jump");
  assert.equal(quick.position(30).bar, 15);
  assert.equal(quick.position(63).bar, 31);
  assert.equal(quick.position(65).bar, 56);
  // Tapped 0.3 s late, it is still bar 33's downbeat: no mark for 9·2 just before it.
  const late = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 120 });
  late.pickMeasure(32, 63.5);
  late.tap(64.3);
  assert.deepEqual(late.marks.filter((mark) => mark.t > 61).map((mark) => mark.bar), [31, 56]);

  // The verse three times: bar 9 picked at the end of the second is 9·2, and a jump back from 33.
  const thrice = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 120 });
  thrice.pickMeasure(8, 111.5);
  assert.equal(thrice.picked, 32);
  assert.deepEqual(thrice.tap(112), { t: 112, bar: 32, jump: true });
  assert.equal(thrice.bpm, 120);
  assert.equal(thrice.position(111).bar, 55);
  assert.equal(thrice.position(113).bar, 32);
  assert.equal(thrice.position(161).bar, 56);

  // Not jumps: a quick sync's tempo 5% slow, put right across the repeat...
  const slow = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 114 });
  slow.pickMeasure(9, 65.5); // bar 10
  assert.equal(slow.picked, 33);
  assert.deepEqual(slow.tap(66), { t: 66, bar: 33 });
  assert.equal(slow.bpm, 120);
  // ... and downbeats left untapped across it, the music going on through the repeat.
  const gaps = new SyncSession(LANTERNS);
  for (let k = 0; k <= 29; k++) gaps.tap(2 * k);
  gaps.pickMeasure(10, 67.5); // bar 11
  assert.deepEqual(gaps.tap(68), { t: 68, bar: 34 });
  assert.deepEqual(gaps.barLines().filter((line) => line.time > 58 && line.time < 68).map((line) => line.bar), [30, 31, 32, 33]);
});

test("quick sync, repeats: a tempo well off put right late is no jump; a short repeat or a 1st ending left out still is", () => {
  // |: 1-8 :| |: 9-16 :| at 120 BPM, typed 144: at 20 s the recording plays 3·2, the score 5·2.
  const ab = order([...range(0, 7), ...range(0, 7), ...range(8, 15), ...range(8, 15)]);
  const fast = new SyncSession(ab, { anchors: [[0, 0]], bpm: 144 });
  assert.equal(fast.position(20.5).bar, 12);
  fast.pickMeasure(2, 19.7);
  assert.equal(fast.picked, 10);
  assert.deepEqual(fast.tap(20), { t: 20, bar: 10 });
  assert.equal(fast.bpm, 120);
  assert.equal(fast.position(41).bar, 20);
  // Nine Lanterns typed 100, put right at 9·2 (64 s), five bars behind.
  const slow = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 100 });
  slow.pickMeasure(8, 63.7);
  assert.equal(slow.picked, 32);
  assert.deepEqual(slow.tap(64), { t: 64, bar: 32 });
  assert.equal(slow.bpm, 120);
  // Jumps still: a 2-bar intro's repeat left out (|: 1-2 :| |: 3-18 :| 19), bar 4 picked a bar late...
  const intro = order([0, 1, 0, 1, ...range(2, 17), ...range(2, 17), 18]);
  const left = new SyncSession(intro, { anchors: [[0, 0]], bpm: 120 });
  left.pickMeasure(3, 5.7);
  assert.equal(left.picked, 5);
  assert.deepEqual(left.tap(6), { t: 6, bar: 5, jump: true });
  assert.equal(left.bpm, 120);
  // ... and a 2-bar 1st ending left out, the repeat taken (|: 1-6 [1. 7 8 :| [2. 9 10).
  const ending = order([...range(0, 7), ...range(0, 5), 8, 9]);
  const skipped = new SyncSession(ending, { anchors: [[0, 0]], bpm: 120 });
  skipped.pickMeasure(0, 11.7);
  assert.equal(skipped.picked, 8);
  assert.deepEqual(skipped.tap(12), { t: 12, bar: 8, jump: true });
  assert.equal(skipped.bpm, 120);
});

test("quick sync, repeats: a tempo well off put right late in a 2nd ending is no jump either", () => {
  // |: 1-8 [1. 9 :| [2. 10 | 11-16 at 120 BPM: bar 1 again at 18 s (index 9), bar 10 at 34 s (index
  // 17). Bar 1 tapped both times, the tempo typed 100: at 34 s the score is two measures behind. A
  // recording could leave out or play again there the pass before the 2nd ending (bar 10 never played
  // before: the pass of bar 8, 9 measures); its 1st ending is one measure. Two measures off is a drift.
  const ending = order([...range(0, 8), ...range(0, 7), ...range(9, 15)]);
  const slow = new SyncSession(ending, { anchors: [[0, 0], [18, 9]], bpm: 100 });
  slow.pickMeasure(9, 33.7);
  assert.equal(slow.picked, 17);
  assert.deepEqual(slow.tap(34), { t: 34, bar: 17 });
  assert.equal(slow.bpm, 120);
});

test("quick sync, repeats: the next run's first downbeat stands for the downbeat nearest it", () => {
  const measures = bars(8);
  // Measure 1 again 0.8 s after the fill's downbeat of measure 4 (2 s a measure): measure 4 never starts.
  assert.deepEqual(pairs(fillMarks(measures, [[0, 0], [6.8, 0]], 120)).slice(0, 5), [[0, 0], [2, 1], [4, 2], [6.8, 0], [8.8, 1]]);
  // 1.2 s after it, measure 4 played its first half and more.
  assert.deepEqual(pairs(fillMarks(measures, [[0, 0], [7.2, 0]], 120)).slice(0, 5), [[0, 0], [2, 1], [4, 2], [6, 3], [7.2, 0]]);
});

test("quick sync, repeats: syncs stored before scores played their repeats keep the recording's form", () => {
  const straight = bars(33); // the same score before: its measures as printed
  // Tapped along a recording that leaves the repeat out: bar 33 straight after bar 32, a jump now.
  const once = new SyncSession(straight, { anchors: range(0, 32).map((bar) => [2 * bar, bar]) }).serialize();
  assert.equal(JSON.parse(once).v, 1);
  const plain = SyncSession.fromStorage(once, LANTERNS);
  assert.deepEqual(plain.marks.at(-1), { t: 64, bar: 56, jump: true });
  assert.equal(plain.position(63).bar, 31);
  // A quick sync of it from bar 1 and the tempo alone: bar 33 at 64 s still, rather than a fill
  // through the repeat that the recording (70 s) ends in, bar 33 never reached.
  const tempo = new SyncSession(straight, { anchors: [[0, 0]], bpm: 120, duration: 70 }).serialize();
  const quick = SyncSession.fromStorage(tempo, LANTERNS, { duration: 70 });
  // Bar 32's mark ends the run before the jump, as the stored marks have it.
  assert.deepEqual(quick.anchors, [{ t: 0, bar: 0 }, { t: 62, bar: 31 }, { t: 64, bar: 56, jump: true }]);
  assert.equal(quick.bpm, 120);
  assert.equal(quick.marks.length, 33);
  assert.equal(quick.position(63).bar, 31);
  assert.equal(quick.position(65).bar, 56);
  // A quick sync begun in the second verse (bar 20 at 86 s): its tapped downbeat is 20·2, as its
  // marks, which end in bar 33, show.
  const later = SyncSession.fromStorage(new SyncSession(straight, { anchors: [[86, 19]], bpm: 120 }).serialize(), LANTERNS);
  assert.deepEqual(later.anchors, [{ t: 86, bar: 43 }]);
  assert.equal(later.position(113).bar, 56);
  // Its tempo typed after the last tapped downbeat (bar 13 at 24 s, then 110 BPM): every printed bar
  // keeps its time, and none of the second pass is added before bar 33.
  const typed = new SyncSession(straight, { anchors: [[0, 0], [24, 12]], bpm: 110 }).serialize();
  const stored = JSON.parse(typed).marks;
  const retimed = SyncSession.fromStorage(typed, LANTERNS);
  assert.deepEqual(retimed.marks.map((mark) => LANTERNS[mark.bar].measure), stored.map(([, bar]) => bar));
  retimed.marks.forEach((mark, i) => assert.ok(Math.abs(mark.t - stored[i][0]) <= 0.002, `bar ${stored[i][1] + 1}: ${mark.t} s, stored ${stored[i][0]} s`));
  // Its repeat tapped by hand (bar 9 picked after bar 32): the second pass.
  const repeat = new SyncSession(straight, { anchors: [[0, 0], [62, 31], [64, 8]], bpm: 120 }).serialize();
  assert.deepEqual(SyncSession.fromStorage(repeat, LANTERNS).anchors.map((a) => a.bar), [0, 31, 32]);
});

test("quick sync, repeats: a sync stored before scores played their repeats keeps every measure's time where its taps would spread them", () => {
  // Bar 1 at 0 s and bar 21 at 40 s tapped (120 BPM), then bar 9 picked at the repeat and tapped at
  // 64.4 s, 0.4 s after the tempo had bar 32 end: bars 22 to 32 were filled at the taps' tempo. In
  // this play order bar 9's second time follows bar 32 straight on, so the tapped downbeats alone
  // would spread bars 22 to 32 over 40 to 64.4 s. Each keeps the time it had.
  const straight = bars(33);
  const raw = new SyncSession(straight, { anchors: [[0, 0], [40, 20], [64.4, 8]], bpm: 120 }).serialize();
  const stored = JSON.parse(raw).marks;
  const read = SyncSession.fromStorage(raw, LANTERNS);
  assert.deepEqual(read.marks.map((mark) => LANTERNS[mark.bar].measure), stored.map(([, bar]) => bar));
  read.marks.forEach((mark, i) => assert.ok(Math.abs(mark.t - stored[i][0]) <= 0.002, `bar ${stored[i][1] + 1}: ${mark.t} s, stored ${stored[i][0]} s`));
  assert.equal(read.position(62.2).bar, 31, "bar 32 from 62 s");
  assert.equal(read.position(64.5).bar, 32, "bar 9 the second time from 64.4 s");
});

test("quick sync, repeats: stored by pass with the order it counts, placed again by measure in another", () => {
  // |: 1 2 :| 3 4 5, tapped along a recording that plays it so.
  const before = order([0, 1, 0, 1, 2, 3, 4]);
  const session = new SyncSession(before);
  for (let k = 0; k < 7; k++) session.tap(2 * k);
  const raw = session.serialize();
  const value = JSON.parse(raw);
  assert.equal(value.v, 2);
  assert.deepEqual(value.order, [0, 1, 0, 1, 2, 3, 4]);
  assert.deepEqual(parseSyncSession(raw, 7, before).anchors.map((a) => a.bar), [0, 1, 2, 3, 4, 5, 6]);
  // The score's repeats read differently since (1 2 |: 3 4 :| 5): each mark keeps its measure, rather
  // than its number counting the new order (1 2 3 4 3 4 5).
  const after = order([0, 1, 2, 3, 2, 3, 4]);
  const moved = SyncSession.fromStorage(raw, after);
  assert.deepEqual([1, 3, 5, 7, 9, 11, 13].map((t) => after[moved.position(t).bar].measure), [0, 1, 0, 1, 2, 3, 4]);
  // A quick sync's tapped downbeats go with its marks, and bar 5 straight after bar 4, as its marks
  // have it, is a jump now (the new order plays 3 4 again first): a downbeat of its own. So is each
  // mark before a step (bar 2 before the repeat, bar 4 before the jump): its run ends there.
  const quick = new SyncSession(before, { anchors: [[0, 0], [4, 2]], bpm: 120 });
  const quickAfter = SyncSession.fromStorage(quick.serialize(), after);
  assert.deepEqual(quickAfter.anchors.map((a) => [a.t, after[a.bar].measure, Boolean(a.jump)]), [
    [0, 0, false],
    [2, 1, false],
    [4, 0, false],
    [10, 3, false],
    [12, 4, true],
  ]);
  assert.deepEqual([1, 3, 5, 7, 9, 11, 13].map((t) => after[quickAfter.position(t).bar].measure), [0, 1, 0, 1, 2, 3, 4]);
  // Stored without its order: counted as it is.
  assert.deepEqual(parseSyncSession(JSON.stringify({ v: 2, marks: value.marks }), 7, after).anchors.map((a) => a.bar), [0, 1, 2, 3, 4, 5, 6]);
  // A recording that left the repeat out (bar 3 a jump): a jump still where the new order has
  // measures between, none where its measure follows straight on.
  const skipped = JSON.stringify({ v: 2, order: [0, 1, 0, 1, 2, 3, 4], marks: [[0, 0], [2, 1], [4, 4, 1], [6, 5], [8, 6]] });
  assert.deepEqual(SyncSession.fromStorage(skipped, after).marks.slice(2), [
    { t: 4, bar: 2 },
    { t: 6, bar: 3 },
    { t: 8, bar: 6, jump: true },
  ]);
  assert.deepEqual(SyncSession.fromStorage(skipped, order([0, 1, 2, 3, 4])).marks.slice(2), [
    { t: 4, bar: 2 },
    { t: 6, bar: 3 },
    { t: 8, bar: 4 },
  ]);
});

test("quick sync, repeats: a measure tapped goes to the pass Sounds would, and inside a time loop to the loop's", () => {
  const session = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 120 });
  // Bar 21 starts at 40 s and 88 s. From 42.5 s (bar 22) a tap goes back to the nearest, at 40 s,
  // as on Sounds and with ↑ ↓: not a verse ahead.
  assert.equal(tapTime(session, 20, 42.5), 40);
  // From bar 16 (30.5 s), bar 9 is the first verse's at 16 s, not the second's at 64 s.
  assert.equal(tapTime(session, 8, 30.5), 16);
  // Inside a loop over bars 20 to 22, the loop's, in either verse, however far the play head is.
  assert.equal(tapTime(session, 20, 42.5, { a: 38, b: 44, on: true }), 40);
  assert.equal(tapTime(session, 20, 90.5, { a: 86, b: 92, on: true }), 88);
  assert.equal(tapTime(session, 20, 90.5, { a: 38, b: 44, on: true }), 40);
  // A loop that is off counts for nothing: the nearest, the second verse's.
  assert.equal(tapTime(session, 20, 90.5, { a: 38, b: 44, on: false }), 88);
  // A measure the loop does not play: as without one.
  assert.equal(tapTime(session, 5, 42.5, { a: 38, b: 44, on: true }), 10);
  // Every pass behind the play head (bar 23 tapped in 25·2): the nearest, not the first verse's.
  assert.equal(tapTime(session, 22, 96.5), 92);
  // Ahead in the pass that plays, however far: from the start, bar 23 of the first verse.
  assert.equal(tapTime(session, 22, 0), 44);
});

test("quick sync, repeats: a jump ends the run before it at the tempo that gets its measure there", () => {
  // Bar 1 and a tempo 5% fast, then bar 33 picked and tapped where the recording (1-32, 33) plays
  // it: bar 32 ended there, 32 measures in 64 s.
  const fast = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 126 });
  fast.pickMeasure(32, 63.6);
  assert.deepEqual(fast.tap(64), { t: 64, bar: 56, jump: true });
  assert.equal(fast.bpm, 120);
  assert.equal(fast.position(21).bar, 10, "bar 11 at 21 s, not 12");
  assert.equal(fast.position(63).bar, 31, "bar 32 until the jump, not 10·2");
  assert.equal(fast.barTimes().length, 34);
  // 8% slow: bars 31 and 32 get their marks.
  const slow = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 110 });
  slow.pickMeasure(32, 63.6);
  slow.tap(64);
  assert.equal(slow.bpm, 120);
  assert.deepEqual(slow.marks.slice(-3).map((mark) => mark.bar), [30, 31, 56]);
  // Kept when the run's own tempo is stored too: read back, the fill is the same.
  assert.deepEqual(SyncSession.fromStorage(fast.serialize(), LANTERNS).marks, fast.marks);
  // And when the tempo changes after the jump (typed again): the run before it still ends on it.
  const retyped = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 126 });
  retyped.pickMeasure(32, 63.6);
  retyped.tap(64);
  retyped.setTempo(126);
  assert.equal(retyped.position(21).bar, 10);
  assert.equal(retyped.position(63).bar, 31);
  // The verse three times, the tempo 5% slow: the run ends with 32·2 (56 measures in 112 s).
  const thrice = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 114 });
  thrice.pickMeasure(8, 111.6);
  assert.deepEqual(thrice.tap(112), { t: 112, bar: 32, jump: true });
  assert.equal(thrice.bpm, 120);
  assert.equal(thrice.position(111).bar, 55);
  // From elsewhere (bar 33 straight after bar 16): no measure before the jump fits, the tempo stays.
  const cut = new SyncSession(LANTERNS, { anchors: [[0, 0]], bpm: 120 });
  cut.pickMeasure(32, 31.6);
  assert.deepEqual(cut.tap(32), { t: 32, bar: 56, jump: true });
  assert.equal(cut.bpm, 120);
  assert.equal(cut.position(31).bar, 15);
});

test("quick sync, repeats: a pickup is timed at the tempo set when the next tapped downbeat is a jump", () => {
  // A one-beat pickup, then |: 1-4 :| 5-8, along a recording that leaves the repeat out: bar 5
  // tapped at 20 s is a jump, so the measures it passes over say nothing of the tempo.
  const measures = order([0, 1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8], { pickup: true, pickupBeats: 1 });
  assert.deepEqual(pickupMark(measures, [{ t: 4, bar: 1 }, { t: 20, bar: 9, jump: true }], 70), { t: 3.143, bar: 0 }, "one beat at 70 BPM");
  // Played through, the two downbeats give the tempo: 32 beats in 16 s.
  assert.deepEqual(pickupMark(measures, [{ t: 4, bar: 1 }, { t: 20, bar: 9 }], 70), { t: 3.5, bar: 0 });
  // And so the session marks it.
  const session = new SyncSession(measures, { anchors: [[4, 1], [20, 9, 1]], bpm: 70 });
  assert.deepEqual(session.marks[0], { t: 3.143, bar: 0 });
});
