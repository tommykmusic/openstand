// The practice key: shift, the recording's offset from the score, cents and the Tone popover.
import test from "node:test";
import assert from "node:assert/strict";
import {
  KEY_LIMIT,
  CENTS_LIMIT,
  CENTS_STEP,
  FOCUS_PRESETS,
  TONE_DEFAULTS,
  clampShift,
  clampOffset,
  scoreShift,
  audioShift,
  shiftForSource,
  clampCents,
  stepCents,
  formatSemitones,
  centsLabel,
  hzReadout,
  keyScope,
  toneSettings,
  EQ_LIMIT,
  EQ_BANDS,
  FLAT_EQ,
  clampEq,
  eqSettings,
  isFlatEq,
  isDefaultTone,
} from "../src/practice/key.js";

test("key: the limits of the design", () => {
  assert.equal(KEY_LIMIT, 12);
  assert.equal(CENTS_LIMIT, 50);
  assert.equal(CENTS_STEP, 5);
  assert.deepEqual(FOCUS_PRESETS, ["off", "bouzouki", "lessbass"]);
  assert.deepEqual(TONE_DEFAULTS, { offset: 0, cents: 0, eq: { bass: 0, mid: 0, treble: 0 }, focus: "off" });
  assert.equal(EQ_LIMIT, 12);
  assert.deepEqual(EQ_BANDS, ["bass", "mid", "treble"]);
  assert.deepEqual(FLAT_EQ, { bass: 0, mid: 0, treble: 0 });
});

test("key: the shift is whole semitones within ±12, on any recording", () => {
  assert.equal(clampShift(12), 12);
  assert.equal(clampShift(13), 12);
  assert.equal(clampShift(-14), -12);
  assert.equal(clampShift(2.6), 3);
  assert.equal(clampShift("x"), 0);
  // The recording's offset never narrows it, even if a caller passes one along.
  for (const offset of [-12, -5, 5, 12]) {
    assert.equal(clampShift(12, offset), 12, `+12 at offset ${offset}`);
    assert.equal(clampShift(-12, offset), -12, `−12 at offset ${offset}`);
  }
  // On a recording 5 semitones above the score, ] still goes up to +12: the audio moves +12 while
  // the score stops at its own +12.
  const shift = clampShift(11 + 1);
  assert.equal(audioShift({ shift }), 12);
  assert.equal(scoreShift({ shift, offset: 5 }), 12);
});

test("key: the offset is whole semitones within ±12, whatever the shift; only the score is clamped", () => {
  assert.equal(clampOffset(5), 5);
  assert.equal(clampOffset(-14), -12);
  assert.equal(clampOffset(14), 12);
  assert.equal(clampOffset(2.4), 2);
  assert.equal(clampOffset("x"), 0);
  // The recording's true offset is kept while a shift is on, so once the shift is back to 0 the
  // score shows the key the recording really sounds in.
  for (const shift of [-12, -9, 9, 12]) assert.equal(clampOffset(5, shift), 5, `shift ${shift}`);
  const offset = clampOffset(5);
  assert.equal(scoreShift({ shift: 9, offset }), 12);
  assert.equal(scoreShift({ shift: 0, offset }), 5);
  // The score shows offset + shift, within ±12 whatever is passed.
  assert.equal(scoreShift({ shift: 3, offset: 2 }), 5);
  assert.equal(scoreShift({ shift: 10, offset: 5 }), 12);
  assert.equal(scoreShift({ shift: -12, offset: -3 }), -12);
  assert.equal(scoreShift({}), 0);
  assert.equal(scoreShift(), 0);
});

test("key: the audio moves by the shift plus the cents", () => {
  assert.equal(audioShift({ shift: 2, cents: -35 }), 1.65);
  assert.equal(audioShift({ shift: -3 }), -3);
  assert.equal(audioShift({ shift: 0, cents: 70 }), 0.5);
  assert.equal(audioShift({}), 0);
});

test("key: switching source keeps the key the score shows when it can", () => {
  // Sounds at +3, then a recording 2 semitones above the score: it plays at +1, the score stays +3.
  const shift = shiftForSource(3, 2);
  assert.equal(shift, 1);
  assert.equal(scoreShift({ shift, offset: 2 }), 3);
  assert.equal(shiftForSource(5, -3), 8);
  // Back to Sounds (offset 0) the shown key is the shift.
  assert.equal(shiftForSource(scoreShift({ shift: 8, offset: -3 }), 0), 5);
  // −12 cannot be shown on a recording 3 above the score: the nearest is −9.
  assert.equal(shiftForSource(-12, 3), -12);
  assert.equal(scoreShift({ shift: -12, offset: 3 }), -9);
  // +10 on a recording 5 below the score would need +15: the shift stops at +12, the score at +7.
  assert.equal(shiftForSource(10, -5), 12);
  assert.equal(scoreShift({ shift: 12, offset: -5 }), 7);
});

test("key: cents are whole, within ±50, and Shift+[ / ] step them on the 5-cent grid", () => {
  assert.equal(clampCents(-73), -50);
  assert.equal(clampCents(12.4), 12);
  assert.equal(clampCents("x"), 0);
  assert.equal(stepCents(0, 1), 5);
  assert.equal(stepCents(0, -1), -5);
  assert.equal(stepCents(-33, -1), -35);
  assert.equal(stepCents(-33, 1), -30);
  assert.equal(stepCents(3, -1), 0);
  assert.equal(stepCents(3, 1), 5);
  assert.equal(stepCents(47, 1), 50);
  assert.equal(stepCents(50, 1), 50);
  assert.equal(stepCents(-50, -1), -50);
});

test("key: labels use a real minus sign, and the Hz readout tells what concert A becomes", () => {
  assert.equal(formatSemitones(2), "+2");
  assert.equal(formatSemitones(-3), "−3");
  assert.equal(formatSemitones(0), "0");
  assert.equal(formatSemitones(-0), "0");
  assert.equal(centsLabel(0), "0¢");
  assert.equal(centsLabel(5), "+5¢");
  assert.equal(centsLabel(-35), "−35¢");
  assert.equal(centsLabel(80), "+50¢");

  assert.equal(hzReadout(-35), "A 440 Hz now sounds at 431.2 Hz");
  assert.equal(hzReadout(0), "A 440 Hz sounds at 440 Hz");
  assert.equal(hzReadout(50), "A 440 Hz now sounds at 452.9 Hz");
  assert.equal(hzReadout(-50), "A 440 Hz now sounds at 427.5 Hz");
  assert.equal(hzReadout(5), "A 440 Hz now sounds at 441.3 Hz");
  assert.equal(hzReadout(-90), "A 440 Hz now sounds at 427.5 Hz");
  assert.equal(hzReadout(-35, 442), "A 442 Hz now sounds at 433.2 Hz");

  assert.equal(keyScope(true), "");
  assert.equal(keyScope(false), "Score only");
});

test("key: tone settings from stored or typed values", () => {
  assert.deepEqual(toneSettings(undefined), TONE_DEFAULTS);
  assert.deepEqual(toneSettings(null), TONE_DEFAULTS);
  const flat = { bass: 0, mid: 0, treble: 0 };
  assert.deepEqual(toneSettings({ offset: 15, cents: -80, eq: { bass: 20, mid: -13, treble: 5 }, focus: "bouzouki" }), {
    offset: 12,
    cents: -50,
    eq: { bass: 12, mid: -12, treble: 5 },
    focus: "bouzouki",
  });
  assert.deepEqual(toneSettings({ offset: 2.6, cents: 12.4, eq: { bass: 2.6, treble: -0.4 }, focus: "rock" }), {
    offset: 3,
    cents: 12,
    eq: { bass: 3, mid: 0, treble: 0 },
    focus: "off",
  });
  // Only numbers count: strings, NaN and Infinity fall back to the defaults.
  assert.deepEqual(toneSettings({ offset: "3", cents: NaN, eq: { bass: "4", mid: NaN, treble: Infinity }, focus: "lessbass" }), {
    offset: 0,
    cents: 0,
    eq: flat,
    focus: "lessbass",
  });
  assert.deepEqual(toneSettings({ offset: Infinity, cents: -Infinity, eq: "loud" }), TONE_DEFAULTS);
  // A new object each time, so the app can change its own copy.
  assert.notEqual(toneSettings().eq, toneSettings().eq);
});

test("key: the EQ bands are whole dB within ±12, and flat is all three at 0", () => {
  assert.deepEqual([clampEq(4.4), clampEq(-4.6), clampEq(30), clampEq(-30), clampEq("x")], [4, -5, 12, -12, 0]);
  assert.ok(Object.is(clampEq(-0.2), 0), "never −0");
  assert.deepEqual(eqSettings({ bass: 1, mid: 2, treble: 3, extra: 9 }), { bass: 1, mid: 2, treble: 3 });
  assert.deepEqual(eqSettings(null), { bass: 0, mid: 0, treble: 0 });
  assert.equal(isFlatEq(undefined), true);
  assert.equal(isFlatEq({ bass: 0, mid: 0, treble: 0.3 }), true);
  assert.equal(isFlatEq({ treble: -1 }), false);
  assert.equal(isDefaultTone(undefined), true);
  assert.equal(isDefaultTone({ offset: 0, cents: 0, eq: { bass: 0 }, focus: "off" }), true);
  for (const changed of [{ offset: 1 }, { cents: -5 }, { eq: { mid: 2 } }, { focus: "bouzouki" }]) {
    assert.equal(isDefaultTone(changed), false, JSON.stringify(changed));
  }
});
