import test from "node:test";
import assert from "node:assert/strict";
import {
  BAR_TICK_STEPS,
  GRIP_PAGE,
  GRIP_STEP,
  GRIP_STEP_COARSE,
  TRAINER_LEAD,
  YOUTUBE_SPEED_GRID,
  armedStatus,
  barLineFrom,
  barTicks,
  gripKeyMove,
  gripLayout,
  gripRange,
  loopMeasures,
  measureLoopTimes,
  moveGrip,
  pausedLoopTime,
  readoutSizer,
  rulerTicks,
  snapGrip,
  timeLoopButtonLabel,
  timeLoopSpan,
  timeLoopStatus,
  timeToX,
  timelineView,
  trainerLeadDue,
  trainerOnGrid,
  trainerPlan,
  trainerRatioAtNextWrap,
  xToTime,
} from "../src/practice/timeline.js";
import { MIN_LOOP_SECONDS, zoomWindow } from "../src/practice/loop.js";
import { SpeedTrainer, playedRate } from "../src/practice/speed.js";
import { createRecordingMedia } from "../src/practice/media.js";

test("the timeline shows the whole media, or the zoom window", () => {
  assert.deepEqual(timelineView(180), { start: 0, end: 180 });
  assert.deepEqual(timelineView(0), { start: 0, end: 0 });
  assert.deepEqual(timelineView(180, { start: 10, end: 20 }), { start: 10, end: 20 });
  assert.deepEqual(timelineView(180, { start: 20, end: 20 }), { start: 0, end: 180 }, "an empty window is no zoom");
  assert.deepEqual(timelineView(180, zoomWindow({ a: 60, b: 70, on: true }, 180)), { start: 58.5, end: 71.5 });
});

test("times map across the timeline and back, also zoomed", () => {
  const whole = { start: 0, end: 200 };
  assert.equal(timeToX(50, whole, 400), 100);
  assert.equal(xToTime(100, whole, 400), 50);
  const zoomed = { start: 40, end: 60 };
  assert.equal(timeToX(50, zoomed, 400), 200);
  assert.equal(timeToX(30, zoomed, 400), -200, "outside the window it is outside the timeline");
  assert.equal(xToTime(200, zoomed, 400), 50);
  assert.equal(xToTime(-30, zoomed, 400), 40, "x is kept inside the timeline");
  assert.equal(xToTime(999, zoomed, 400), 60);
  assert.ok(Number.isNaN(timeToX(5, { start: 0, end: 0 }, 400)));
  assert.equal(xToTime(10, zoomed, 0), 40);
});

test("a focused grip's keys: 0.1 s, 1 s with Shift, 5 s pages, Home and End", () => {
  assert.equal(GRIP_STEP, 0.1);
  assert.equal(GRIP_STEP_COARSE, 1);
  assert.equal(GRIP_PAGE, 5);
  assert.deepEqual(gripKeyMove("ArrowLeft"), { by: -0.1, bars: -1 });
  assert.deepEqual(gripKeyMove("ArrowRight"), { by: 0.1, bars: 1 });
  assert.deepEqual(gripKeyMove("ArrowUp"), { by: 0.1, bars: 1 });
  assert.deepEqual(gripKeyMove("ArrowDown"), { by: -0.1, bars: -1 });
  assert.deepEqual(gripKeyMove("ArrowLeft", { shift: true }), { by: -1, bars: -1 });
  assert.deepEqual(gripKeyMove("ArrowRight", { shift: true }), { by: 1, bars: 1 });
  assert.deepEqual(gripKeyMove("PageUp"), { by: 5, bars: 4 });
  assert.deepEqual(gripKeyMove("PageDown"), { by: -5, bars: -4 });
  assert.deepEqual(gripKeyMove("Home"), { to: "min" });
  assert.deepEqual(gripKeyMove("End"), { to: "max" });
  assert.equal(gripKeyMove(" "), null, "Space plays, as on a focused measure");
  assert.equal(gripKeyMove("a"), null);
});

test("grips keep the loop at least 0.3 s long and inside the media", () => {
  const loop = { a: 10, b: 20, on: true };
  assert.deepEqual(gripRange(loop, "a", 60), { min: 0, max: 20 - MIN_LOOP_SECONDS });
  assert.deepEqual(gripRange(loop, "b", 60), { min: 10 + MIN_LOOP_SECONDS, max: 60 });
  assert.deepEqual(gripRange({ a: 10, b: null }, "a", 60), { min: 0, max: 60 }, "an armed A has the whole media");
  assert.deepEqual(gripRange(loop, "a", 60, { start: 5, end: 25 }), { min: 5, max: 19.7 }, "a drag stays in the zoom window");
  assert.deepEqual(gripRange(loop, "b", 60, { start: 5, end: 25 }), { min: 10.3, max: 25 });

  assert.deepEqual(moveGrip(loop, "a", 12.34567, 60), { a: 12.346, b: 20, on: true });
  assert.deepEqual(moveGrip(loop, "a", 25, 60), { a: 19.7, b: 20, on: true }, "A stops 0.3 s before B");
  assert.deepEqual(moveGrip(loop, "b", 5, 60), { a: 10, b: 10.3, on: true }, "B stops 0.3 s after A");
  assert.deepEqual(moveGrip(loop, "b", 99, 60), { a: 10, b: 60, on: true });
  assert.deepEqual(moveGrip(loop, "a", -3, 60), { a: 0, b: 20, on: true });
  assert.deepEqual(moveGrip({ a: 10, b: 20, on: false }, "b", 15, 60), { a: 10, b: 15, on: false }, "a loop that is off stays off");
  assert.deepEqual(moveGrip({ a: 10, b: null, on: false }, "a", 30, 60), { a: 30, b: null, on: false }, "an armed loop stays armed");
  assert.deepEqual(moveGrip({ a: 10, b: null }, "b", 30, 60), { a: 10, b: null }, "an armed loop has no B to move");
  assert.equal(moveGrip(null, "a", 3, 60), null);
  assert.deepEqual(moveGrip(loop, "b", 30, 0), { a: 10, b: 30, on: true }, "an unknown length leaves the end open");
});

test("the grips' flags stay beside their lines, and their boxes reach outwards without covering each other", () => {
  const mouse = { width: 600, flag: 15, box: 24 };
  const phone = { width: 171, flag: 17, box: 44 }; // the timeline at 390×844
  assert.deepEqual(
    gripLayout(100, 140, mouse),
    { a: { flag: 85, box: 76, flip: false, shifted: false }, b: { flag: 140, box: 140, flip: false, shifted: false } },
    "A's flag left of its line and its box ending there, B's the other way",
  );
  assert.deepEqual(
    gripLayout(80, 82.5, phone),
    { a: { flag: 63, box: 36, flip: false, shifted: false }, b: { flag: 82.5, box: 82.5, flip: false, shifted: false } },
    "a loop narrower than a flag: the flags back to back, the 44px boxes outwards",
  );
  assert.deepEqual(
    gripLayout(0, 2.5, phone),
    { a: { flag: 0, box: -27, flip: true, shifted: false }, b: { flag: 17, box: 17, flip: false, shifted: true } },
    "A turned inwards at the start: B's flag moves aside by less than its width, A's box reaches past the start",
  );
  assert.deepEqual(
    gripLayout(168.5, 171, phone),
    { a: { flag: 137, box: 110, flip: false, shifted: true }, b: { flag: 154, box: 154, flip: true, shifted: false } },
    "B turned inwards at the end: A's flag moves aside",
  );
  // A 20–23 s loop on a 3:24 video at 390px: both flags at their lines (B's was 42px off).
  const short = gripLayout((20 / 204) * 171, (23 / 204) * 171, phone);
  assert.ok(!short.b.shifted && Math.abs(short.b.flag - (23 / 204) * 171) < 0.06, JSON.stringify(short));
  for (const [a, b] of [[0, 0], [0, 0.5], [0, 30], [5, 9], [16.9, 17.1], [60, 61], [150, 171], [170, 171]]) {
    const { a: A, b: B } = gripLayout(a, b, phone);
    assert.ok(A.box + phone.box <= B.box + 0.05, `${a}–${b}: the boxes apart`);
    assert.ok(A.box <= A.flag && A.flag + phone.flag <= A.box + phone.box + 0.05 && B.flag === B.box, `${a}–${b}: each flag in its box`);
    assert.ok(A.flag + phone.flag <= B.flag + 0.05, `${a}–${b}: the flags apart`);
    const off = (flag, line) => Math.max(0, flag - line, line - (flag + phone.flag));
    assert.ok(off(A.flag, a) <= phone.flag + 0.05 && off(B.flag, b) <= phone.flag + 0.05, `${a}–${b}: each flag beside its line`);
  }
  assert.deepEqual(gripLayout(0, null, phone), { a: { flag: 0, box: -27, flip: true, shifted: false }, b: null }, "an armed A alone");
  assert.deepEqual(gripLayout(null, null, phone), { a: null, b: null });
});

// A fake engine for the media's loop: like the worklet and <audio> engines it keeps a disabled whole-
// file range when there is no loop, and reports every change at once (loopchange).
class FakeLoopEngine extends EventTarget {
  constructor() {
    super();
    this.duration = 30;
    this._loop = { start: 0, end: 30, enabled: false };
  }
  emit() {
    this.dispatchEvent(new CustomEvent("loopchange", { detail: { ...this._loop } }));
  }
  setLoop(start, end, enabled = true) {
    this._loop = { start, end, enabled: Boolean(enabled) };
    this.emit();
  }
  setLoopEnabled(enabled) {
    if (this._loop.enabled === Boolean(enabled)) return;
    this._loop = { ...this._loop, enabled: Boolean(enabled) };
    this.emit();
  }
  dispose() {}
}

test("Recording: a loop set while off is there, off (a loop saved off comes back so)", () => {
  const engine = new FakeLoopEngine();
  const media = createRecordingMedia(engine);
  const changes = [];
  media.addEventListener("loopchange", (event) => changes.push(event.detail.loop));
  media.setLoop(4, 9, false);
  assert.deepEqual(media.loop, { a: 4, b: 9, on: false });
  assert.deepEqual(changes, [{ a: 4, b: 9, on: false }]);
  media.setLoop(4, 9, true);
  assert.deepEqual(media.loop, { a: 4, b: 9, on: true });
  media.setLoop(null);
  assert.equal(media.loop, null);
  engine.emit(); // the engine's own disabled range, left after a clear: still no loop
  assert.equal(media.loop, null);
  assert.deepEqual(changes, [{ a: 4, b: 9, on: false }, { a: 4, b: 9, on: true }, null]);
  media.dispose();
});

test("on YouTube the trainer runs on the 5% steps YouTube plays; elsewhere as chosen", () => {
  const chosen = { start: 70, target: 100, step: 3, every: 1 };
  assert.deepEqual(trainerOnGrid(chosen), chosen);
  assert.deepEqual(trainerOnGrid(chosen, YOUTUBE_SPEED_GRID), { start: 70, target: 100, step: 5, every: 1 });
  assert.deepEqual(trainerOnGrid({ start: 73, target: 98, step: 8, every: 2 }, 5), { start: 75, target: 100, step: 10, every: 2 });
  assert.deepEqual(trainerOnGrid({ start: 27, target: 199, step: 25, every: 8 }, 5), { start: 25, target: 200, step: 25, every: 8 });
  assert.deepEqual(trainerOnGrid({ start: 120, target: 100, step: 12, every: 3 }, 5), { start: 120, target: 100, step: 10, every: 3 });
  // Each speed it then sets is one YouTube plays as it is (no two passes at the same speed).
  const trainer = new SpeedTrainer(trainerOnGrid(chosen, YOUTUBE_SPEED_GRID));
  const speeds = [trainer.start(true)];
  for (let i = 0; i < 10; i++) {
    const ratio = trainer.wrap();
    if (ratio !== null) speeds.push(ratio);
  }
  assert.deepEqual(speeds.map((r) => Math.round(r * 100)), [70, 75, 80, 85, 90, 95, 100]);
  assert.ok(speeds.every((r) => playedRate(r, "youtube") === r));
});

test("synced grips step from bar line to bar line", () => {
  const lines = [
    { time: 2, bar: 0 },
    { time: 4, bar: 1 },
    { time: 6, bar: 2 },
    { time: 8, bar: null },
  ];
  assert.equal(barLineFrom(lines, 4, 1), 6);
  assert.equal(barLineFrom(lines, 4, -1), 2);
  assert.equal(barLineFrom(lines, 4.0004, -1), 2, "a line within a millisecond is the grip's own");
  assert.equal(barLineFrom(lines, 5, 1), 6);
  assert.equal(barLineFrom(lines, 5, -1), 4);
  assert.equal(barLineFrom(lines, 2, 4), null, "past the last line: nothing");
  assert.equal(barLineFrom(lines, 1, 1), 2);
  assert.equal(barLineFrom(lines, 1, -1), null);
  assert.equal(barLineFrom([], 4, 1), null, "not synced");
});

test("synced grips stay on the bar lines, a bar from their partner at least", () => {
  // The click track's lines: first downbeat 1.5 s, a bar every 2.4 s, the score's end at 20.7 s.
  const lines = [1.5, 3.9, 6.3, 8.7, 11.1, 13.5, 15.9, 18.3].map((time, bar) => ({ time, bar }));
  lines.push({ time: 20.7, bar: null });
  const one = { a: 13.5, b: 15.9, on: true }; // "Loop 6"
  // A stepped (or dragged) onto B: the nearest line A may take is its own, so the loop stays a bar.
  assert.equal(snapGrip(lines, one, "a", 15.9, 40), 13.5);
  assert.equal(snapGrip(lines, one, "b", 13.5, 40), 15.9, "B onto A: back on its own line");
  // A drag snaps to the nearest line in reach.
  assert.equal(snapGrip(lines, one, "a", 9.5, 40), 8.7);
  assert.equal(snapGrip(lines, one, "b", 19.8, 40), 20.7, "B reaches the end of the score");
  assert.equal(snapGrip(lines, one, "a", 0, 40), 1.5, "A no earlier than the first downbeat");
  // Two bars: Page Up on A (four bars on) stops a bar before B.
  const two = { a: 11.1, b: 15.9, on: true };
  assert.equal(snapGrip(lines, two, "a", 20.7, 40), 13.5);
  // The zoom window bounds a drag too.
  assert.equal(snapGrip(lines, two, "b", 20, 40, { start: 9, end: 17 }), 15.9);
  // An armed A has every line.
  assert.equal(snapGrip(lines, { a: 6, b: null }, "a", 19, 40), 18.3);
  // A loop of seconds inside one bar (set before the sync): the line in reach may be behind the grip
  // (main.js onGripKey then leaves it where it is).
  assert.equal(snapGrip(lines, { a: 9, b: 10.5, on: true }, "a", 11.1, 40), 8.7);
  // No line in reach, or not synced: null, the grip moves as before.
  assert.equal(snapGrip(lines, { a: 9, b: 9.2, on: true }, "b", 11.1, 9.4), null);
  assert.equal(snapGrip([], one, "a", 15.9, 40), null);
  assert.equal(snapGrip(lines, one, "a", NaN, 40), null);
});

test("synced and paused, Loop goes by the bar under the play head, a hair before a line on it", () => {
  const bars = [1.5, 3.9, 6.3, 8.7, 11.1, 13.5, 15.9];
  // Late in measure 5 (12.6 s, beat 3): measure 5's own time, so newLoop loops measures 5 and 6.
  assert.equal(pausedLoopTime(12.6, bars), 12.6);
  assert.equal(pausedLoopTime(13.47, bars), 13.5, "30 ms before measure 6's line is on it");
  assert.equal(pausedLoopTime(13.44, bars), 13.44);
  assert.equal(pausedLoopTime(13.5, bars), 13.5);
  assert.equal(pausedLoopTime(13.52, bars), 13.52);
  assert.equal(pausedLoopTime(12.6, []), 12.6, "not synced: the play head");
  assert.ok(Number.isNaN(pausedLoopTime(NaN, bars)));
});

test("the ruler spaces its ticks to the width and marks minutes", () => {
  const song = rulerTicks({ start: 0, end: 200 }, 400);
  const step = song[1].t - song[0].t;
  assert.equal(step, 30, "200 s across 400 px: a tick every 30 s (60 px)");
  assert.deepEqual(song.filter((t) => t.major).map((t) => t.t), [0, 60, 120, 180]);
  assert.equal(song.at(-1).t, 180);

  const zoomed = rulerTicks({ start: 63.5, end: 75.5 }, 400);
  assert.equal(zoomed[0].t, 64, "the first tick is the first whole step in the window");
  assert.equal(zoomed[1].t - zoomed[0].t, 2);
  assert.deepEqual(zoomed.filter((t) => t.major).map((t) => t.t), [70], "under a minute: majors every 10 s");

  const long = rulerTicks({ start: 0, end: 3600 }, 300);
  assert.equal(long[1].t - long[0].t, 600);
  assert.ok(long.every((t) => t.major === (t.t % 600 === 0)));

  assert.deepEqual(rulerTicks({ start: 0, end: 0 }, 400), []);
  assert.deepEqual(rulerTicks({ start: 0, end: 60 }, 0), []);
});

test("the words for a time loop: seconds, or measures once synced", () => {
  const loop = { a: 12.4, b: 19.8, on: true };
  assert.equal(timeLoopSpan(loop), "0:12.4–0:19.8");
  assert.equal(timeLoopSpan(loop, { first: 4, last: 7 }), "measures 5–8");
  assert.equal(timeLoopSpan(loop, { first: 4, last: 4 }, (i) => ["1", "2", "3", "4", "5a"][i]), "measure 5a");

  assert.equal(timeLoopButtonLabel(null), "Loop");
  assert.equal(timeLoopButtonLabel({ a: 3, b: null }), "Set B");
  assert.equal(timeLoopButtonLabel({ a: 3, b: 14.5, on: true }), "A–B 11.5s");
  assert.equal(timeLoopButtonLabel({ a: 3, b: 14.5, on: false }), "Loop", "a loop that is off reads as the button to turn it on");
  assert.equal(timeLoopButtonLabel(loop, { first: 4, last: 7 }), "Loop 5–8");
  assert.equal(timeLoopButtonLabel(loop, { first: 4, last: 4 }), "Loop 5");
});

test("a synced time loop names the measures it spans", () => {
  const lines = [
    { time: 2, bar: 0 },
    { time: 4, bar: 1 },
    { time: 6, bar: 2 },
    { time: 8, bar: 3 },
    { time: 10, bar: null },
  ];
  assert.deepEqual(loopMeasures({ a: 4, b: 8, on: true }, lines), { first: 1, last: 2 });
  assert.deepEqual(loopMeasures({ a: 4.5, b: 9, on: true }, lines), { first: 1, last: 3 });
  assert.equal(loopMeasures({ a: 0.5, b: 3, on: true }, lines), null, "before the first bar line");
  assert.equal(loopMeasures({ a: 4, b: 8, on: true }, []), null, "not synced");
  assert.equal(loopMeasures({ a: 4, b: null }, lines), null, "armed");
});

test("the bar readout keeps room for the loop's range", () => {
  assert.equal(readoutSizer(8), "A–B 8:88.8–8:88.8");
  assert.equal(readoutSizer(200), "A–B 8:88.8–8:88.8");
  assert.equal(readoutSizer(600), "A–B 88:88.8–88:88.8");
  assert.equal(readoutSizer(0), "A–B 8:88.8–8:88.8");
});

test("the speed the trainer sets at the next wrap, without counting a wrap", () => {
  const trainer = new SpeedTrainer({ start: 70, target: 80, step: 5, every: 2 });
  assert.equal(trainerRatioAtNextWrap(trainer), null, "off");
  trainer.start(true);
  assert.equal(trainerRatioAtNextWrap(trainer), null, "loop 1 of 2: the next wrap only counts");
  assert.equal(trainer.wrap(), null);
  assert.equal(trainerRatioAtNextWrap(trainer), 0.75, "loop 2 of 2: the next wrap sets 75%");
  assert.equal(trainer.wraps, 1, "asking counts nothing");
  assert.equal(trainer.wrap(), 0.75);
  trainer.wrap();
  assert.equal(trainerRatioAtNextWrap(trainer), 0.8);
  assert.equal(trainer.wrap(), 0.8);
  assert.equal(trainerRatioAtNextWrap(trainer), null, "done at the target");
  const every = new SpeedTrainer({ start: 50, target: 60, step: 10, every: 1 });
  every.start(true);
  assert.equal(trainerRatioAtNextWrap(every), 0.6, "every loop: the first wrap steps");
});

test("the trainer's plan in words", () => {
  assert.equal(trainerPlan({ start: 70, target: 100, step: 5, every: 2 }), "70% to 100%, +5% every 2 loops");
  assert.equal(trainerPlan({ start: 120, target: 100, step: 10, every: 1 }), "120% to 100%, −10% every loop");
});

test("Recording: the trainer's next speed goes to the engine shortly before the wrap", () => {
  const loop = { a: 10, b: 20, on: true };
  assert.equal(trainerLeadDue(loop, 19.5, 1), true, "half a second before B");
  assert.equal(trainerLeadDue(loop, 19.9, 1), false, "too close: the engine's latency");
  assert.equal(trainerLeadDue(loop, 18, 1), false, "too early: a seek could still come");
  assert.equal(trainerLeadDue(loop, 19.6, 0.5), true, "0.4 s of audio is 0.8 s at half speed");
  assert.equal(trainerLeadDue(loop, 19.4, 0.5), false, "1.2 s at half speed");
  assert.equal(trainerLeadDue({ ...loop, on: false }, 19.5, 1), false, "a loop that is off does not wrap");
  assert.equal(trainerLeadDue(null, 19.5, 1), false);
  assert.ok(TRAINER_LEAD.min < TRAINER_LEAD.max);
});

test("the status line for a time loop", () => {
  const loop = { a: 12.4, b: 19.8, on: true };
  const span = timeLoopSpan(loop);
  assert.equal(timeLoopStatus(loop, { playing: true, span }), "Looping 0:12.4–0:19.8");
  assert.equal(timeLoopStatus(loop, { span }), "Loop 0:12.4–0:19.8 · Drag A and B on the timeline to adjust");
  assert.equal(timeLoopStatus(loop, { span, phone: true }), "Loop 0:12.4–0:19.8");
  assert.equal(timeLoopStatus({ ...loop, on: false }, { playing: true, span }), null, "off: the line says what plays");
  assert.equal(timeLoopStatus(null, { playing: true }), null);
  const trainer = "Speed trainer · 75% · loop 1 of 2 · next 80%";
  assert.equal(timeLoopStatus(loop, { playing: true, span, trainer }), trainer);
  assert.equal(timeLoopStatus({ a: 12.4, b: null, on: false }, {}), "Loop starts at 0:12.4 · Press Loop again to set its end");
  assert.equal(timeLoopStatus({ a: 12.4, b: null, on: false }, { phone: true }), "A at 0:12.4 · Tap Loop for B");
  assert.equal(armedStatus("measure 5"), "Loop starts at measure 5 · Press Loop again to set its end");
  assert.equal(
    timeLoopStatus(loop, { playing: true, span: timeLoopSpan(loop, { first: 4, last: 7 }) }),
    "Looping measures 5–8",
    "synced: the measures",
  );
  assert.equal(
    timeLoopStatus({ a: 12.4, b: null, on: false }, { start: "measure 5" }),
    "Loop starts at measure 5 · Press Loop again to set its end",
    "synced: A is on a bar line, named by its measure",
  );
});

// A recording of 9 measures, 2 s each from 4 s, with a repeat of measures 3–4 (indices 2–3) and the
// end of the score at 26 s.
const REPEAT_LINES = [
  { time: 4, bar: 0 },
  { time: 6, bar: 1 },
  { time: 8, bar: 2 },
  { time: 10, bar: 3 },
  { time: 12, bar: 2 },
  { time: 14, bar: 3 },
  { time: 16, bar: 4 },
  { time: 18, bar: 5 },
  { time: 20, bar: 6 },
  { time: 22, bar: 7 },
  { time: 24, bar: 8 },
  { time: 26, bar: null },
];

test("synced measure ticks: every bar line while there is room, numbers where they fit", () => {
  const whole = { start: 0, end: 30 };
  // 30 s across 600 px: a measure is 40 px, room for every tick and every number.
  const wide = barTicks(REPEAT_LINES, whole, 600, { labelWidth: 20 });
  assert.equal(wide.length, REPEAT_LINES.length, "every bar line, and the end of the score");
  assert.deepEqual(wide.map((t) => t.x), REPEAT_LINES.map((l) => l.time * 20));
  assert.equal(wide.at(-1).bar, null);
  assert.equal(wide.at(-1).labelled, false, "the end of the score has no number");
  assert.ok(wide.slice(0, -1).every((t) => t.labelled), "a number on every measure");

  // 30 s across 120 px: a measure is 8 px; ticks on every measure, numbers on every 4th (1, 5, 9).
  const narrow = barTicks(REPEAT_LINES, whole, 120, { labelWidth: 20 });
  assert.equal(narrow.length, REPEAT_LINES.length);
  assert.deepEqual(narrow.filter((t) => t.labelled).map((t) => t.bar), [0, 4, 8]);

  // 30 s across 30 px: a measure is 2 px; a tick every 2nd measure (and the end), a number every 16th.
  const small = barTicks(REPEAT_LINES, whole, 30, { labelWidth: 20 });
  assert.deepEqual(small.map((t) => t.bar), [0, 2, 2, 4, 6, 8, null]);
  assert.deepEqual(small.filter((t) => t.labelled).map((t) => t.bar), [0]);
  // 30 s across 20 px: a tick every 4th measure.
  assert.deepEqual(barTicks(REPEAT_LINES, whole, 20).map((t) => t.bar), [0, 4, 8, null]);

  assert.ok(barTicks(REPEAT_LINES, whole, 600).every((t) => !t.labelled), "labelWidth 0: no numbers");
  assert.deepEqual(BAR_TICK_STEPS.slice(0, 4), [1, 2, 4, 8]);
});

test("synced measure ticks follow the timeline's zoom", () => {
  // Zoomed to 9–21 s across 120 px: only the lines inside, placed in the window; a measure is 20 px,
  // so every one has its number but the last, which would run past the right edge.
  const zoomed = barTicks(REPEAT_LINES, { start: 9, end: 21 }, 120, { labelWidth: 20 });
  assert.deepEqual(zoomed.map((t) => t.x), [10, 30, 50, 70, 90, 110]);
  assert.deepEqual(zoomed.map((t) => t.bar), [3, 2, 3, 4, 5, 6]);
  assert.deepEqual(zoomed.filter((t) => t.labelled).map((t) => t.bar), [3, 2, 3, 4, 5]);
  const wider = barTicks(REPEAT_LINES, { start: 9, end: 21 }, 120, { labelWidth: 24 });
  assert.deepEqual(wider.filter((t) => t.labelled).map((t) => t.bar), [2, 4], "numbers every 2nd measure");
  // A number that would touch the one before is left out (uneven measures).
  const uneven = [
    { time: 0, bar: 0 },
    { time: 1, bar: 1 },
    { time: 1.2, bar: 2 },
    { time: 2.2, bar: 3 },
    { time: 3.2, bar: null },
  ];
  assert.deepEqual(
    barTicks(uneven, { start: 0, end: 4 }, 100, { labelWidth: 20 }).filter((t) => t.labelled).map((t) => t.bar),
    [0, 1, 3],
  );
  assert.deepEqual(barTicks([], { start: 0, end: 30 }, 600), [], "not synced: no ticks");
  assert.deepEqual(barTicks(REPEAT_LINES, { start: 0, end: 0 }, 600), [], "no length yet");
});

test("a measure loop drawn on the score loops those measures' times once synced", () => {
  assert.deepEqual(measureLoopTimes(REPEAT_LINES, 4, 7), { a: 16, b: 24 }, "measures 5–8: from 5's line to the line after 8");
  assert.deepEqual(measureLoopTimes(REPEAT_LINES, 0, 0), { a: 4, b: 6 }, "one measure");
  assert.deepEqual(measureLoopTimes(REPEAT_LINES, 8, 8), { a: 24, b: 26 }, "the last measure ends at the end of the score");
  // Measures the recording plays twice: the pass nearest `near` (the loop that is on, or the play head).
  assert.deepEqual(measureLoopTimes(REPEAT_LINES, 2, 3, { near: 0 }), { a: 8, b: 12 }, "the first pass");
  assert.deepEqual(measureLoopTimes(REPEAT_LINES, 2, 3, { near: 13 }), { a: 12, b: 16 }, "the repeat");
  // A loop around the repeat loops it as played; one across the jump back is taken in the pass that
  // plays it in a row.
  assert.deepEqual(measureLoopTimes(REPEAT_LINES, 1, 4), { a: 6, b: 18 }, "measures 2–5 with the repeat");
  assert.deepEqual(measureLoopTimes(REPEAT_LINES, 3, 4, { near: 0 }), { a: 14, b: 18 }, "4–5 only in a row after the repeat");
  // The lines stop before the end of the score (the media ends): the last measure ends with it.
  const cut = REPEAT_LINES.slice(0, -2);
  assert.deepEqual(measureLoopTimes(cut, 7, 7, { duration: 23.5 }), { a: 22, b: 23.5 });
  assert.equal(measureLoopTimes(cut, 7, 7), null, "no end known");
  assert.equal(measureLoopTimes(REPEAT_LINES, 9, 9), null, "a measure the recording never plays");
  assert.equal(measureLoopTimes([], 1, 2), null, "not synced");
  assert.equal(measureLoopTimes(REPEAT_LINES, 4, 2), null, "an end before the start");
});
