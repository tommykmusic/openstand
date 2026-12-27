// Sync score: downbeats tapped along a recording, and the score's position they give.
import test from "node:test";
import assert from "node:assert/strict";
import {
  TAP_REPLACE_SECONDS,
  SEEK_LEAD_SECONDS,
  STEP_LEAD_SECONDS,
  cleanMarks,
  ScoreSync,
} from "../src/practice/sync.js";

// count measures of `beats` beats each: S(k) = k * beats.
const bars = (count, beats = 4) =>
  Array.from({ length: count }, (_, index) => ({ index, startBeat: index * beats, beats }));
const measures = bars(8); // 32 beats
const pairs = (sync) => sync.marks.map((mark) => [mark.t, mark.bar]);

test("sync: the constants of the design", () => {
  assert.equal(TAP_REPLACE_SECONDS, 0.15);
  assert.equal(SEEK_LEAD_SECONDS, 0.5);
  assert.equal(STEP_LEAD_SECONDS, 0.05);
});

test("sync: stored marks come back sorted, valid and no two within 150 ms", () => {
  assert.deepEqual(cleanMarks([[5, 2], { t: 1, bar: 0 }, [3, 1]], 8), [
    { t: 1, bar: 0 },
    { t: 3, bar: 1 },
    { t: 5, bar: 2 },
  ]);
  const junk = [[-1, 0], [NaN, 1], ["2", 1], [2, 1.5], [2, 8], [2, -1], null, "x", [4, 3], {}];
  assert.deepEqual(cleanMarks(junk, 8), [{ t: 4, bar: 3 }]);
  // The earlier of two close marks stays; closeness is measured from the marks kept.
  assert.deepEqual(
    cleanMarks([[1, 0], [1.1, 1], [1.2, 2], [1.3, 3], [1.45, 4]], 8).map((mark) => mark.t),
    [1, 1.2, 1.45],
  );
  assert.deepEqual(cleanMarks([[1, 0], [1.15, 1]], 8), [{ t: 1, bar: 0 }]);
  assert.equal(cleanMarks([[1, 0], [1.151, 1]], 8).length, 2);
  assert.deepEqual(cleanMarks([[1.23456, 0]], 8), [{ t: 1.235, bar: 0 }]);
  assert.deepEqual(cleanMarks("x", 8), []);
  assert.deepEqual(cleanMarks(null, 8), []);
  assert.deepEqual(cleanMarks([[1, 0]]), []);
});

test("sync: taps mark measure after measure, and a tap within 150 ms of a mark corrects it", () => {
  const sync = new ScoreSync(measures);
  assert.equal(sync.synced, false);
  assert.equal(sync.progressLabel(), "No marks yet");
  assert.equal(sync.syncLabel(), "Sync score");
  assert.equal(sync.nextBar(0), 0);
  assert.deepEqual(sync.tap(2), { t: 2, bar: 0 });
  assert.equal(sync.progressLabel(), "1 mark");
  assert.equal(sync.synced, false);
  assert.deepEqual(sync.tap(4), { t: 4, bar: 1 });
  assert.deepEqual(sync.tap(6), { t: 6, bar: 2 });
  assert.equal(sync.synced, true);
  assert.equal(sync.progressLabel(), "3 marks · ≈ 120 BPM");
  assert.equal(sync.syncLabel(), "Synced (3 measures)");

  // A correction keeps its measure.
  assert.deepEqual(sync.tap(4.1), { t: 4.1, bar: 1 });
  assert.deepEqual(pairs(sync), [[2, 0], [4.1, 1], [6, 2]]);
  assert.deepEqual(sync.tap(5.85), { t: 5.85, bar: 2 });
  assert.deepEqual(pairs(sync), [[2, 0], [4.1, 1], [5.85, 2]]);
  // Past the last mark: the next measure.
  assert.equal(sync.nextBar(8), 3);
  assert.deepEqual(sync.tap(8), { t: 8, bar: 3 });
});

test("sync: taps out of order go in time order; before the first mark a tap marks the first measure", () => {
  // Between marks of measures 0 and 2 (1 was skipped): measure 1, put between them.
  const sync = new ScoreSync(measures, [[10, 0], [14, 2], [18, 4]]);
  assert.equal(sync.nextBar(12.3), 1);
  assert.deepEqual(sync.tap(12.3), { t: 12.3, bar: 1 });
  assert.deepEqual(pairs(sync), [[10, 0], [12.3, 1], [14, 2], [18, 4]]);
  // Between marks of a measure and the one before it (the music jumped back): the measure after
  // the earlier mark.
  const repeat = new ScoreSync(measures, [[0, 0], [2, 1], [4, 2], [6, 1]]);
  assert.deepEqual(repeat.tap(5), { t: 5, bar: 3 });
  assert.deepEqual(pairs(repeat), [[0, 0], [2, 1], [4, 2], [5, 3], [6, 1]]);

  const late = new ScoreSync(measures, [[10, 3], [12, 4]]);
  assert.equal(late.nextBar(3), 0);
  assert.deepEqual(late.tap(3), { t: 3, bar: 0 });
  assert.deepEqual(late.tap(5), { t: 5, bar: 1 });
  assert.deepEqual(pairs(late), [[3, 0], [5, 1], [10, 3], [12, 4]]);

  // After the last measure the tune starts again.
  const end = new ScoreSync(measures, [[20, 6], [22, 7]]);
  assert.equal(end.nextBar(24), 0);
});

test("sync: a re-tap further off than 150 ms between marks of consecutive measures corrects the nearer mark", () => {
  // Measure 2 cannot fit between the marks of 1 and 2: a tap 200 ms after measure 1's mark is that
  // downbeat tapped again, not measure 2 played twice.
  const sync = new ScoreSync(measures, [[10, 0], [12, 1], [14, 2], [16, 3]]);
  assert.equal(sync.nextBar(12.2), 1);
  assert.deepEqual(sync.tap(12.2), { t: 12.2, bar: 1 });
  assert.deepEqual(pairs(sync), [[10, 0], [12.2, 1], [14, 2], [16, 3]]);
  assert.equal(sync.position(13).bar, 1);
  assert.deepEqual(sync.passes(2), [14]);
  // 300 ms early for measure 2: that mark moves.
  assert.deepEqual(sync.tap(13.7), { t: 13.7, bar: 2 });
  assert.deepEqual(pairs(sync), [[10, 0], [12.2, 1], [13.7, 2], [16, 3]]);
  // Each correction is one step back.
  assert.equal(sync.undo(), true);
  assert.equal(sync.undo(), true);
  assert.deepEqual(pairs(sync), [[10, 0], [12, 1], [14, 2], [16, 3]]);
  // Halfway, the earlier mark moves.
  const halfway = new ScoreSync(measures, [[10, 0], [12, 1], [14, 2]]);
  assert.deepEqual(halfway.tap(13), { t: 13, bar: 1 });
  assert.deepEqual(pairs(halfway), [[10, 0], [13, 1], [14, 2]]);

  // Before every mark, when the first mark is the first measure: that mark moves.
  const early = new ScoreSync(measures, [[10, 0], [12, 1]]);
  assert.deepEqual(early.tap(9.6), { t: 9.6, bar: 0 });
  assert.deepEqual(pairs(early), [[9.6, 0], [12, 1]]);
  // Across the end of the tune (measure 7, then 0 again): the nearer mark moves.
  const again = new ScoreSync(measures, [[20, 7], [22, 0], [24, 1]]);
  assert.deepEqual(again.tap(20.4), { t: 20.4, bar: 7 });
  assert.deepEqual(pairs(again), [[20.4, 7], [22, 0], [24, 1]]);
  // A measure picked on the score is marked there all the same (a repeat the player means).
  const picked = new ScoreSync(measures, [[10, 0], [12, 1], [14, 2]]);
  picked.pickNext(2);
  assert.deepEqual(picked.tap(12.2), { t: 12.2, bar: 2 });
  assert.deepEqual(pairs(picked), [[10, 0], [12, 1], [12.2, 2], [14, 2]]);
});

test("sync: a measure picked on the score is what the next tap marks (for repeats)", () => {
  const sync = new ScoreSync(measures, [[0, 0], [2, 1], [4, 2]]);
  sync.pickNext(1);
  assert.equal(sync.nextBar(6), 1);
  assert.deepEqual(sync.tap(6), { t: 6, bar: 1 });
  // The pick is used once.
  assert.equal(sync.picked, null);
  assert.deepEqual(sync.tap(8), { t: 8, bar: 2 });
  sync.pickNext(99);
  assert.equal(sync.picked, null);
  sync.pickNext(2.5);
  assert.equal(sync.picked, null);
});

test("sync: Backspace takes back taps, corrections and clearing; loaded marks lose the last one", () => {
  const sync = new ScoreSync(measures);
  sync.tap(2);
  sync.tap(4);
  sync.tap(4.05);
  assert.deepEqual(pairs(sync), [[2, 0], [4.05, 1]]);
  assert.equal(sync.undo(), true);
  assert.deepEqual(pairs(sync), [[2, 0], [4, 1]]);
  assert.equal(sync.undo(), true);
  assert.equal(sync.undo(), true);
  assert.deepEqual(pairs(sync), []);
  assert.equal(sync.undo(), false);

  sync.tap(1);
  sync.tap(3);
  sync.clear();
  assert.deepEqual(pairs(sync), []);
  assert.equal(sync.undo(), true);
  assert.deepEqual(pairs(sync), [[1, 0], [3, 1]]);

  const loaded = new ScoreSync(measures, [[1, 0], [3, 1], [5, 2]]);
  assert.equal(loaded.undo(), true);
  assert.deepEqual(pairs(loaded), [[1, 0], [3, 1]]);

  const empty = new ScoreSync(measures);
  empty.clear();
  assert.equal(empty.history.length, 0);

  // Undo keeps the last 100 steps; older ones fall back to removing the last mark.
  const long = new ScoreSync(bars(200));
  for (let i = 0; i < 105; i++) long.tap(i);
  assert.equal(long.history.length, 100);
});

test("sync: a tap at a time that is not one is ignored", () => {
  const sync = new ScoreSync(measures);
  for (const t of [NaN, -1, Infinity, "3", null]) assert.equal(sync.tap(t), null);
  assert.equal(new ScoreSync([]).tap(1), null);
  assert.deepEqual(sync.history, []);
});

test("sync: the score parks before the first mark, follows between marks, then runs on and parks", () => {
  const sync = new ScoreSync(measures, [[2, 0], [4, 1], [6, 2]]); // 2 beats a second
  assert.deepEqual(sync.position(1), { beat: 0, bar: 0, state: "intro" });
  assert.deepEqual(sync.position(2), { beat: 0, bar: 0, state: "synced" });
  assert.deepEqual(sync.position(3), { beat: 2, bar: 0, state: "synced" });
  assert.deepEqual(sync.position(4), { beat: 4, bar: 1, state: "synced" });
  assert.deepEqual(sync.position(5.5), { beat: 7, bar: 1, state: "synced" });
  // After the last mark, at the last tempo.
  assert.deepEqual(sync.position(6), { beat: 8, bar: 2, state: "extrapolated" });
  assert.deepEqual(sync.position(7), { beat: 10, bar: 2, state: "extrapolated" });
  assert.equal(sync.position(17.9).state, "extrapolated");
  // The end of the score is reached at 6 + 24 / 2 = 18 s.
  assert.deepEqual(sync.position(18), { beat: 32, bar: 7, state: "parked" });
  assert.deepEqual(sync.position(100), { beat: 32, bar: 7, state: "parked" });
  assert.equal(sync.beatAt(3), 2);
  assert.equal(sync.position(NaN), null);

  const one = new ScoreSync(measures, [[2, 0]]);
  assert.equal(one.position(3), null);
  assert.equal(one.beatAt(3), null);
});

test("sync: when the music jumps back, the score follows it and each measure has every pass", () => {
  // Measures 1 and 2 are played twice.
  const sync = new ScoreSync(measures, [[0, 0], [2, 1], [4, 2], [6, 1], [8, 2]]);
  // From the second mark of measure 2 the music goes back: that segment is measure 2 alone.
  assert.deepEqual(sync.position(5), { beat: 10, bar: 2, state: "synced" });
  assert.deepEqual(sync.position(6), { beat: 4, bar: 1, state: "synced" });
  assert.deepEqual(sync.passes(1), [2, 6]);
  assert.deepEqual(sync.passes(3), [10]);
  assert.deepEqual(sync.passes(3, 9), []);
  assert.deepEqual(sync.passes(8), []);
  assert.deepEqual(sync.passes(1.5), []);
  // A measure's first pass at or after the playhead less 0.5 s, else its first pass.
  assert.equal(sync.timeForBar(1, 2.4), 2);
  assert.equal(sync.timeForBar(1, 3), 6);
  assert.equal(sync.timeForBar(1, 6.4), 6);
  assert.equal(sync.timeForBar(1, 7), 2);
  assert.equal(sync.timeForBar(3), 10);
  assert.equal(sync.timeForBar(3, 0, 9), null);
  assert.equal(sync.timeForBar(-1), null);

  assert.deepEqual(
    sync.barLines().map((line) => [line.time, line.bar]),
    [[0, 0], [2, 1], [4, 2], [6, 1], [8, 2], [10, 3], [12, 4], [14, 5], [16, 6], [18, 7], [20, null]],
  );
  assert.equal(sync.barLines(15).length, 8);
});

test("sync: stepping by measure walks the recording's bar lines in order, through every pass", () => {
  // A 4-measure tune played twice, 2 s a measure: measure k at 2k s, then again at 8 + 2k s.
  const four = bars(4);
  const twice = [[0, 0], [2, 1], [4, 2], [6, 3], [8, 0], [10, 1], [12, 2], [14, 3]];
  const sync = new ScoreSync(four, twice);
  // Back: the start of the measure before the one playing, never forward into the next pass.
  assert.equal(sync.timeForStep(2.2, -1), 0);
  assert.equal(sync.timeForStep(4, -1), 2);
  assert.equal(sync.timeForStep(4.5, -1), 2);
  assert.equal(sync.timeForStep(6.9, -1), 4);
  // In the second pass, back stays in the second pass.
  for (const playhead of [12, 12.5, 13.9]) {
    assert.equal(sync.timeForStep(playhead, -1), 10, String(playhead));
  }
  // On from the last measure of the first pass: the first measure of the second.
  assert.equal(sync.timeForStep(6.5, 1), 8);
  assert.equal(sync.timeForStep(13.9, 1), 14);
  // A bar line up to 50 ms ahead counts as reached: a step that landed a hair early moves on.
  assert.equal(sync.timeForStep(11.97, 1), 14);
  assert.equal(sync.timeForStep(11.97, -1), 10);
  assert.equal(sync.timeForStep(11.9, 1), 12);
  // Back in the first measure goes to its start, as on Sounds; on from the last measure goes to
  // the end of the score, and from there nowhere.
  assert.equal(sync.timeForStep(1, -1), 0);
  assert.equal(sync.timeForStep(15, 1), 16);
  assert.equal(sync.timeForStep(16.5, 1), null);
  assert.equal(sync.timeForStep(16.5, -1), 14);
  // Only bar lines inside the media count.
  assert.equal(sync.timeForStep(13, 1, 13.5), null);

  // Three passes: back from the second and third passes stays in them.
  const marks = [];
  for (let pass = 0; pass < 3; pass++) {
    for (let bar = 0; bar < 4; bar++) marks.push([pass * 8 + bar * 2, bar]);
  }
  const thrice = new ScoreSync(four, marks);
  assert.equal(thrice.timeForStep(12.5, -1, 30), 10);
  assert.equal(thrice.timeForStep(20.5, -1, 30), 18);
  assert.equal(thrice.timeForStep(20.5, 1, 30), 22);

  // Measures played again after a jump back: back from the repeat goes to what played before it.
  const repeat = new ScoreSync(measures, [[0, 0], [2, 1], [4, 2], [6, 1], [8, 2]]);
  assert.equal(repeat.timeForStep(7, -1), 4);
  assert.equal(repeat.timeForStep(5, 1), 6);

  // In the intro there is no measure to go back to; on is the first marked one.
  const intro = new ScoreSync(measures, [[3, 0], [5, 1]]);
  assert.equal(intro.timeForStep(1, -1), null);
  assert.equal(intro.timeForStep(1, 1), 3);
  // Nothing until synced, and nothing for a time or a direction that is not one.
  assert.equal(new ScoreSync(measures, [[1, 0]]).timeForStep(2, 1), null);
  assert.equal(sync.timeForStep(NaN, 1), null);
  assert.equal(sync.timeForStep("3", 1), null);
  assert.equal(sync.timeForStep(3, 0), null);
});

test("sync: measures of different lengths, and taps that skip measures", () => {
  // A one-beat pickup, then 4/4.
  const pickup = [
    { index: 0, startBeat: 0, beats: 1 },
    ...[1, 2, 3, 4].map((index) => ({ index, startBeat: 1 + (index - 1) * 4, beats: 4 })),
  ];
  const sync = new ScoreSync(pickup, [[1, 0], [1.5, 1], [3.5, 2]]);
  assert.equal(sync.bpm(), 120);
  assert.deepEqual(sync.position(1.25), { beat: 0.5, bar: 0, state: "synced" });
  assert.deepEqual(sync.position(2.5), { beat: 3, bar: 1, state: "synced" });

  // Taps on every other measure: the measure between is placed by the tempo.
  const skipping = new ScoreSync(measures, [[0, 0], [4, 2], [8, 4]]);
  assert.deepEqual(skipping.passes(1), [2]);
  assert.deepEqual(skipping.passes(3), [6]);
  assert.deepEqual(
    skipping.barLines(8).map((line) => [line.time, line.bar]),
    [[0, 0], [2, 1], [4, 2], [6, 3], [8, 4]],
  );
});

test("sync: a mark the music jumped to plays only the measure before it, as a jump back does", () => {
  // Stored as [t, bar, 1] or { t, bar, jump: true }; anything else is no jump.
  assert.deepEqual(cleanMarks([[1, 0], [3, 1, 1], { t: 5, bar: 2, jump: true }, [7, 3, "x"], { t: 9, bar: 4, jump: 1 }], 8), [
    { t: 1, bar: 0 },
    { t: 3, bar: 1, jump: true },
    { t: 5, bar: 2, jump: true },
    { t: 7, bar: 3 },
    { t: 9, bar: 4, jump: true },
  ]);
  // Measures 0–2, then the recording skips to measure 6 (2 s a measure).
  const skip = new ScoreSync(measures, [[0, 0], [2, 1], [4, 2], [6, 6, 1], [8, 7]]);
  assert.deepEqual(skip.position(5), { beat: 10, bar: 2, state: "synced" });
  assert.deepEqual(skip.position(6), { beat: 24, bar: 6, state: "synced" });
  assert.deepEqual(
    skip.barLines().map((line) => [line.time, line.bar]),
    [[0, 0], [2, 1], [4, 2], [6, 6], [8, 7], [10, null]],
  );
  assert.deepEqual(skip.passes(4), []);
  assert.equal(skip.bpm(), 120);
  assert.equal(skip.timeForStep(4.5, 1), 6);
  // Without the flag the measures between play, four of them in 2 s.
  assert.equal(new ScoreSync(measures, [[0, 0], [2, 1], [4, 2], [6, 6], [8, 7]]).position(5).bar, 4);
  // A tap that corrects the jump's mark keeps it a jump.
  assert.deepEqual(skip.tap(6.1), { t: 6.1, bar: 6, jump: true });
  assert.deepEqual(skip.tap(8.1), { t: 8.1, bar: 7 });
});

test("sync: the tapped tempo is the average over every mark", () => {
  // 66 BPM in 4/4: 60 / 66 * 4 s a measure.
  const measure = (60 / 66) * 4;
  const sync = new ScoreSync(measures, [0, 1, 2, 3].map((i) => [i * measure, i]));
  assert.equal(sync.progressLabel(), "4 marks · ≈ 66 BPM");
  assert.equal(new ScoreSync(measures, [[1, 0]]).bpm(), null);
  assert.equal(new ScoreSync(measures).barLines().length, 0);
});
