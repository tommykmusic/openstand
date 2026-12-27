// Speed as one ratio for every source, shown as BPM on Sounds and percent elsewhere, and the
// speed trainer.
import test from "node:test";
import assert from "node:assert/strict";
import {
  BPM_LIMITS,
  PERCENT_LIMITS,
  COARSE_STEP_PERCENT,
  speedReadout,
  clampSpeed,
  speedFromInput,
  stepSpeed,
  speedHint,
  TRAINER_DEFAULTS,
  TRAINER_LIMITS,
  trainerSettings,
  SpeedTrainer,
} from "../src/practice/speed.js";

const sounds = { source: "synth", tempo: 96 };
const youtube = { source: "youtube" };
const recording = { source: "recording" };

test("speed: the readout is BPM on Sounds and percent on YouTube and Recording", () => {
  assert.deepEqual(speedReadout(1, sounds), { value: 96, unit: "BPM", label: "Tempo in BPM" });
  assert.deepEqual(speedReadout(0.75, sounds), { value: 72, unit: "BPM", label: "Tempo in BPM" });
  assert.deepEqual(speedReadout(0.75, youtube), { value: 75, unit: "%", label: "Speed in percent" });
  assert.deepEqual(speedReadout(1.25, recording), { value: 125, unit: "%", label: "Speed in percent" });
  // A time source needs no tempo; Sounds does.
  assert.equal(speedReadout(1, { source: "youtube", tempo: undefined }).value, 100);
  for (const rate of [0, -1, NaN, Infinity, "1", null]) assert.equal(speedReadout(rate, sounds), null);
  assert.equal(speedReadout(1, { source: "synth" }), null);
  assert.equal(speedReadout(1, { source: "synth", tempo: 0 }), null);
});

test("speed: rates are clamped to 5–500 BPM on Sounds and 25–200% elsewhere", () => {
  assert.deepEqual(BPM_LIMITS, { min: 5, max: 500 });
  assert.deepEqual(PERCENT_LIMITS, { min: 25, max: 200 });
  const hundred = { source: "synth", tempo: 100 };
  assert.equal(clampSpeed(0.02, hundred), 0.05);
  assert.equal(clampSpeed(0.25, { source: "synth", tempo: 20 }), 0.25, "25% of 20 BPM is 5 BPM");
  assert.equal(clampSpeed(6, hundred), 5);
  assert.equal(clampSpeed(0.733, hundred), 0.73);
  assert.equal(clampSpeed(0.1, youtube), 0.25);
  assert.equal(clampSpeed(3, recording), 2);
  assert.equal(clampSpeed(0.333, youtube), 0.33);
  // Exactly at the clamps.
  assert.equal(clampSpeed(0.25, youtube), 0.25);
  assert.equal(clampSpeed(2, youtube), 2);
  assert.equal(clampSpeed(5 / 96, sounds), 5 / 96);
  assert.equal(clampSpeed(500 / 96, sounds), 500 / 96);
  assert.equal(clampSpeed(-1, youtube), null);
});

test("speed: a number typed in the box is BPM on Sounds and percent elsewhere", () => {
  assert.equal(speedFromInput("120", sounds), 120 / 96);
  assert.equal(speedFromInput(" 80 ", sounds), 80 / 96);
  assert.equal(speedFromInput(80, sounds), 80 / 96);
  assert.equal(speedFromInput("5", sounds), 5 / 96);
  assert.equal(speedFromInput("3", sounds), 5 / 96);
  assert.equal(speedFromInput("600", sounds), 500 / 96);
  assert.equal(speedFromInput("75", youtube), 0.75);
  assert.equal(speedFromInput("72.4", recording), 0.72);
  assert.equal(speedFromInput("10", youtube), 0.25);
  assert.equal(speedFromInput("250", youtube), 2);
  for (const value of ["", "  ", "abc", "-3", "0", 0, null, undefined]) {
    assert.equal(speedFromInput(value, sounds), null);
  }
});

test("speed: − and + step 1 BPM on Sounds and 5% on the 5% grid elsewhere, and stop at the limits", () => {
  assert.equal(stepSpeed(1, 1, sounds), 97 / 96);
  assert.equal(stepSpeed(1, -1, sounds), 95 / 96);
  assert.equal(stepSpeed(500 / 96, 1, sounds), 500 / 96);
  assert.equal(stepSpeed(5 / 96, -1, sounds), 5 / 96);
  assert.equal(stepSpeed(6 / 96, -1, sounds), 5 / 96);

  assert.equal(stepSpeed(1, 1, youtube), 1.05);
  assert.equal(stepSpeed(1, -1, recording), 0.95);
  assert.equal(stepSpeed(0.72, 1, youtube), 0.75);
  assert.equal(stepSpeed(0.72, -1, youtube), 0.7);
  assert.equal(stepSpeed(0.75, 1, youtube), 0.8);
  assert.equal(stepSpeed(0.75, -1, recording), 0.7);
  assert.equal(stepSpeed(2, 1, youtube), 2);
  assert.equal(stepSpeed(0.25, -1, recording), 0.25);
  assert.equal(stepSpeed(0.27, -1, recording), 0.25);
  assert.equal(stepSpeed(1, 0, youtube), null);
  assert.equal(stepSpeed(NaN, 1, youtube), null);
});

test("speed: < and > step 5% on every source, even where 5% rounds to the BPM shown", () => {
  assert.equal(COARSE_STEP_PERCENT, 5);
  const coarse = { ...sounds, coarse: true };
  assert.equal(stepSpeed(1, 1, coarse) * 96, 101); // 100.8 BPM
  assert.equal(stepSpeed(1, -1, coarse) * 96, 91); // 91.2 BPM
  // At 8 BPM, 155% is still 12 BPM: the step goes on to 160%.
  assert.equal(stepSpeed(1.5, 1, { source: "synth", tempo: 8, coarse: true }), 13 / 8);
  assert.equal(stepSpeed(500 / 96, 1, coarse), 500 / 96);
  assert.equal(stepSpeed(0.72, 1, { ...youtube, coarse: true }), 0.75);
});

test("speed: slow Recording playback gets a quiet hint", () => {
  assert.equal(speedHint(0.45, "recording"), "Held notes may waver below 50%");
  assert.equal(speedHint(0.5, "recording"), "");
  assert.equal(speedHint(0.3, "youtube"), "");
  assert.equal(speedHint(0.3, "synth"), "");
  assert.equal(speedHint(NaN, "recording"), "");
});

test("speed trainer: settings are whole numbers within their limits, defaults otherwise", () => {
  assert.deepEqual(TRAINER_DEFAULTS, { start: 70, target: 100, step: 5, every: 2 });
  assert.deepEqual(TRAINER_LIMITS, { start: [25, 200], target: [25, 200], step: [1, 25], every: [1, 8] });
  assert.deepEqual(trainerSettings(undefined), TRAINER_DEFAULTS);
  assert.deepEqual(trainerSettings({ start: "80", target: "120", step: "10", every: "3" }), {
    start: 80,
    target: 120,
    step: 10,
    every: 3,
  });
  assert.deepEqual(trainerSettings({ start: 10, target: 500, step: 0, every: 20 }), {
    start: 25,
    target: 200,
    step: 1,
    every: 8,
  });
  assert.equal(trainerSettings({ step: 2.6 }).step, 3);
  assert.deepEqual(trainerSettings({ start: "abc", target: null, step: true, every: {} }), TRAINER_DEFAULTS);
  assert.deepEqual(trainerSettings({ start: "", target: Infinity, step: NaN, every: [] }), TRAINER_DEFAULTS);
});

test("speed trainer: starts at 70%, adds 5% every 2 loops and stays at 100%", () => {
  const trainer = new SpeedTrainer();
  assert.equal(trainer.status(), "");
  assert.equal(trainer.chip(), "");
  // It needs a loop.
  assert.equal(trainer.start(false), null);
  assert.equal(trainer.on, false);

  assert.equal(trainer.start(true), 0.7);
  assert.equal(trainer.status(), "Speed trainer · 70% · loop 1 of 2 · next 75%");
  assert.equal(trainer.chip(), "↗ 70→100%");
  assert.equal(trainer.wrap(), null);
  assert.equal(trainer.status(), "Speed trainer · 70% · loop 2 of 2 · next 75%");
  assert.equal(trainer.wrap(), 0.75);
  assert.equal(trainer.status(), "Speed trainer · 75% · loop 1 of 2 · next 80%");
  assert.equal(trainer.chip(), "↗ 75→100%");

  const changes = [];
  for (let i = 0; i < 20; i++) {
    const rate = trainer.wrap();
    if (rate !== null) changes.push(rate);
  }
  assert.deepEqual(changes, [0.8, 0.85, 0.9, 0.95, 1]);
  assert.equal(trainer.done, true);
  assert.equal(trainer.next, null);
  assert.equal(trainer.status(), "Speed trainer done · looping at 100%");
  assert.equal(trainer.chip(), "↗ 100%");
});

test("speed trainer: the last step stops at the target, and a start above it slows down", () => {
  const big = new SpeedTrainer({ start: 70, target: 100, step: 25, every: 1 });
  assert.deepEqual([big.start(true), big.wrap(), big.wrap(), big.wrap()], [0.7, 0.95, 1, null]);

  const down = new SpeedTrainer({ start: 120, target: 90, step: 10, every: 1 });
  assert.equal(down.start(true), 1.2);
  assert.equal(down.chip(), "↘ 120→90%");
  assert.deepEqual([down.wrap(), down.wrap(), down.wrap(), down.wrap()], [1.1, 1, 0.9, null]);
  assert.equal(down.chip(), "↘ 90%");
  assert.equal(down.status(), "Speed trainer done · looping at 90%");

  const same = new SpeedTrainer({ start: 100, target: 100 });
  assert.equal(same.start(true), 1);
  assert.equal(same.done, true);
  assert.equal(same.wrap(), null);
});

test("speed trainer: stopping cancels it, and starting again begins at the start speed", () => {
  const trainer = new SpeedTrainer({ every: 1 });
  trainer.start(true);
  trainer.wrap();
  assert.equal(trainer.percent, 75);
  trainer.stop();
  assert.equal(trainer.on, false);
  assert.equal(trainer.wrap(), null);
  assert.equal(trainer.status(), "");
  assert.equal(trainer.chip(), "");
  assert.equal(trainer.start(true), 0.7);
  assert.equal(trainer.wraps, 0);
});

test("speed trainer: new settings apply from the next wrap, without a jump in speed", () => {
  const trainer = new SpeedTrainer();
  trainer.start(true);
  trainer.wrap();
  trainer.wrap();
  assert.equal(trainer.percent, 75);
  trainer.configure({ start: 70, target: 90, step: 10, every: 1 });
  assert.equal(trainer.percent, 75);
  assert.equal(trainer.status(), "Speed trainer · 75% · loop 1 of 1 · next 85%");
  assert.equal(trainer.wrap(), 0.85);
  assert.equal(trainer.wrap(), 0.9);
  assert.equal(trainer.done, true);
  // A target below the speed reached slows down to it.
  trainer.configure({ start: 70, target: 80, step: 5, every: 1 });
  assert.equal(trainer.done, false);
  assert.equal(trainer.wrap(), 0.85);
  assert.equal(trainer.wrap(), 0.8);
  assert.equal(trainer.done, true);
});
