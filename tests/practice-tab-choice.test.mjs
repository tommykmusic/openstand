// The TAB switch and its options popover: the remembered choice, the switch, Shift+T's cycle and the
// words the switch, the status line and the toast use.
import test from "node:test";
import assert from "node:assert/strict";
import {
  TAB_STORAGE_KEY,
  TAB_DEFAULT_INSTRUMENT,
  TAB_INSTRUMENT_CHOICES,
  TAB_OCTAVE_CHOICES,
  TAB_FRET_CHOICES,
  readTabChoice,
  serializeTabChoice,
  tabOptionsFor,
  tabIsOn,
  withTabOption,
  toggleTabChoice,
  cycleTabChoice,
  tabSwitchTitle,
  tabStatusLine,
  tabAnnouncement,
  tabNews,
  TAB_SLOW_DRAW_MEASURES,
  tabDrawingNote,
  tabPrintNote,
} from "../src/practice/tab-choice.js";
import { normalizeTabOptions } from "../src/score/tablature.js";

const OFF = { instrument: null, melodyOnly: false, octaveShift: 0, maxFret: 24, last: "tetrachordo" };

test("the remembered choice: off by default, 4-course next; anything stored is made safe", () => {
  assert.equal(TAB_STORAGE_KEY, "openstand-tab");
  assert.equal(TAB_DEFAULT_INSTRUMENT, "tetrachordo");
  for (const stored of [null, undefined, "", "not json", "null", "42", "[]", "{}", { instrument: "baglamas" }, { last: "toString" }]) {
    assert.deepEqual(readTabChoice(stored), OFF, JSON.stringify(stored));
  }
  const kept = { instrument: "trichordo", melodyOnly: true, octaveShift: "auto", maxFret: 26, last: "trichordo" };
  assert.deepEqual(readTabChoice(JSON.stringify(kept)), kept);
  assert.deepEqual(readTabChoice(serializeTabChoice(kept)), kept, "serialized and read back");
  // Off, with 3-course chosen last: the switch brings 3-course back.
  assert.deepEqual(readTabChoice('{"instrument":null,"last":"trichordo","maxFret":26}'), { ...OFF, maxFret: 26, last: "trichordo" });
  // On: last is the instrument on screen, whatever was stored.
  assert.equal(readTabChoice({ instrument: "tetrachordo", last: "trichordo" }).last, "tetrachordo");
  // A choice stored in normalizeTabOptions' shape (no last) reads the same.
  assert.deepEqual(readTabChoice(JSON.stringify(normalizeTabOptions({ instrument: "trichordo" }))), { ...OFF, instrument: "trichordo", last: "trichordo" });
  // The stored text is plain JSON that normalizeTabOptions reads too.
  assert.deepEqual(normalizeTabOptions(JSON.parse(serializeTabChoice(kept))), tabOptionsFor(kept));
});

test("tabOptionsFor gives ScoreView.setTab its options, without last, and null while the TAB is off", () => {
  assert.equal(tabOptionsFor(OFF), null, "Off calls setTab(null)");
  assert.equal(tabOptionsFor({ ...OFF, melodyOnly: true, maxFret: 26, last: "trichordo" }), null);
  assert.equal(tabOptionsFor(null), null);
  assert.deepEqual(tabOptionsFor({ instrument: "trichordo", maxFret: 26, last: "trichordo" }), { instrument: "trichordo", melodyOnly: false, octaveShift: 0, maxFret: 26 });
  assert.equal(tabIsOn(OFF), false);
  assert.equal(tabIsOn({ instrument: "tetrachordo" }), true);
});

test("the switch turns on the last instrument chosen (4-course at first) and off again, keeping the options", () => {
  const on = toggleTabChoice(OFF);
  assert.deepEqual(on, { ...OFF, instrument: "tetrachordo" });
  assert.deepEqual(toggleTabChoice(on), OFF);
  const tri = withTabOption(withTabOption(OFF, "instrument", "trichordo"), "melodyOnly", true);
  const off = toggleTabChoice(tri);
  assert.deepEqual(off, { ...OFF, melodyOnly: true, last: "trichordo" });
  assert.deepEqual(toggleTabChoice(off), { ...OFF, instrument: "trichordo", melodyOnly: true, last: "trichordo" });
  // The choice is never changed in place.
  const frozen = Object.freeze({ ...OFF });
  assert.doesNotThrow(() => toggleTabChoice(frozen));
});

test("Shift+T cycles off, 4-course, 3-course, off", () => {
  const seen = [];
  let choice = readTabChoice(null);
  for (let i = 0; i < 4; i++) {
    choice = cycleTabChoice(choice);
    seen.push(choice.instrument);
  }
  assert.deepEqual(seen, ["tetrachordo", "trichordo", null, "tetrachordo"]);
  // From off with 3-course last, the cycle still starts at 4-course; the switch would bring 3-course back.
  const offTri = { ...OFF, last: "trichordo" };
  assert.equal(cycleTabChoice(offTri).instrument, "tetrachordo");
  assert.equal(toggleTabChoice(offTri).instrument, "trichordo");
  // The other options ride along.
  assert.deepEqual(cycleTabChoice({ ...OFF, octaveShift: "auto", maxFret: 26 }), { ...OFF, instrument: "tetrachordo", octaveShift: "auto", maxFret: 26 });
  // Turned off by the cycle, the switch brings back 3-course, the instrument it was on.
  assert.equal(cycleTabChoice({ ...OFF, instrument: "trichordo", last: "trichordo" }).last, "trichordo");
});

test("the popover's options, with the values its buttons carry", () => {
  assert.deepEqual(TAB_INSTRUMENT_CHOICES.map((c) => [c.value, c.label]), [[null, "Off"], ["tetrachordo", "4-course (C F A D)"], ["trichordo", "3-course (D A D)"]]);
  assert.deepEqual(TAB_OCTAVE_CHOICES.map((c) => [c.value, c.label]), [[0, "As written"], ["auto", "Lower where it fits better"]]);
  assert.deepEqual(TAB_FRET_CHOICES.map((c) => c.value), [24, 26]);
  const on = withTabOption(OFF, "instrument", "trichordo");
  assert.deepEqual([on.instrument, on.last], ["trichordo", "trichordo"]);
  assert.deepEqual(withTabOption(on, "instrument", ""), { ...OFF, last: "trichordo" }, "Off keeps the instrument for the switch");
  assert.equal(withTabOption(on, "instrument", "baglamas").instrument, null);
  assert.equal(withTabOption(OFF, "melodyOnly", true).melodyOnly, true);
  assert.equal(withTabOption(OFF, "melodyOnly", "true").melodyOnly, true);
  assert.equal(withTabOption({ ...OFF, melodyOnly: true }, "melodyOnly", false).melodyOnly, false);
  assert.equal(withTabOption(OFF, "octaveShift", "auto").octaveShift, "auto");
  assert.equal(withTabOption({ ...OFF, octaveShift: "auto" }, "octaveShift", "0").octaveShift, 0);
  assert.equal(withTabOption(OFF, "maxFret", "26").maxFret, 26);
  assert.equal(withTabOption({ ...OFF, maxFret: 26 }, "maxFret", 24).maxFret, 24);
  assert.equal(withTabOption({ ...OFF, maxFret: 26 }, "maxFret", 30).maxFret, 24);
  assert.deepEqual(withTabOption(OFF, "partId", "P2"), OFF, "an unknown option changes nothing");
});

test("words: the switch's tooltip, the status line and the toast", () => {
  assert.equal(tabSwitchTitle(OFF), "Show bouzouki TAB under the melody: 4-course (C F A D)");
  assert.equal(tabSwitchTitle({ ...OFF, last: "trichordo" }), "Show bouzouki TAB under the melody: 3-course (D A D)");
  assert.equal(tabSwitchTitle({ ...OFF, instrument: "trichordo" }), "Bouzouki TAB on: 3-course (D A D)");
  const report = { status: "2 notes out of range (x)" };
  assert.equal(tabStatusLine(OFF, report), "", "no status line while the TAB is off");
  const on = { ...OFF, instrument: "tetrachordo" };
  assert.equal(tabStatusLine(on, report, { drawing: true }), "Drawing the TAB…");
  assert.equal(tabStatusLine(on, report), "2 notes out of range (x)");
  assert.equal(tabStatusLine(on, null), "");
  assert.equal(tabAnnouncement(OFF, null), "TAB off");
  assert.equal(tabAnnouncement(on, { status: "Every note fits" }), "4-course TAB · Every note fits");
  assert.equal(tabAnnouncement({ ...OFF, instrument: "trichordo" }, null), "3-course TAB");
  assert.equal(tabAnnouncement(on, { status: "Every note fits" }, "instrument"), "4-course TAB · Every note fits");
});

test("tabAnnouncement: each option picked says what it changed, so picks in a row never read alike", () => {
  const on = { ...OFF, instrument: "tetrachordo" };
  const fits = { status: "Every note fits" };
  assert.equal(tabAnnouncement({ ...on, melodyOnly: true }, fits, "melodyOnly"), "Melody only on · Every note fits");
  assert.equal(tabAnnouncement(on, fits, "melodyOnly"), "Melody only off · Every note fits");
  assert.equal(tabAnnouncement({ ...on, octaveShift: "auto" }, fits, "octaveShift"), "Octave: Lower where it fits better · Every note fits");
  assert.equal(tabAnnouncement(on, fits, "octaveShift"), "Octave: As written · Every note fits");
  assert.equal(tabAnnouncement({ ...on, maxFret: 26 }, fits, "maxFret"), "Frets: 26 · Every note fits");
  assert.equal(tabAnnouncement(on, null, "maxFret"), "Frets: 24");
  // Picked while the TAB is off: kept for when it is on.
  assert.equal(tabAnnouncement({ ...OFF, maxFret: 26 }, null, "maxFret"), "Frets: 26 · TAB off");
  assert.equal(tabAnnouncement({ ...OFF, melodyOnly: true }, null, "melodyOnly"), "Melody only on · TAB off");
  assert.equal(tabAnnouncement(OFF, null, "instrument"), "TAB off");
  const said = [
    tabAnnouncement({ ...on, instrument: "trichordo" }, fits, "instrument"),
    tabAnnouncement({ ...on, instrument: "trichordo", melodyOnly: true }, fits, "melodyOnly"),
    tabAnnouncement({ ...on, instrument: "trichordo", melodyOnly: true, maxFret: 26 }, fits, "maxFret"),
    tabAnnouncement({ ...on, instrument: "trichordo", melodyOnly: true, maxFret: 26, octaveShift: "auto" }, fits, "octaveShift"),
  ];
  assert.equal(new Set(said).size, said.length, said.join(" | "));
});

test("tabNews: the toast after a transposition only when the file's own TAB was just worked out again", () => {
  const fromFile = { usedExisting: true, regenerated: false };
  const regenerated = { usedExisting: false, regenerated: true };
  assert.equal(tabNews(fromFile, regenerated), "TAB regenerated for the new key");
  assert.equal(tabNews(null, regenerated), "TAB regenerated for the new key");
  assert.equal(tabNews(regenerated, regenerated), "", "a second key change says nothing new");
  assert.equal(tabNews(regenerated, fromFile), "", "back in the written key");
  assert.equal(tabNews(fromFile, null), "");
  assert.equal(tabNews(null, { regenerated: false, status: "Every note fits" }), "");
});

test("tabDrawingNote: a toast while a long score is drawn again, nothing for a short one", () => {
  assert.equal(TAB_SLOW_DRAW_MEASURES, 40);
  const on = { ...OFF, instrument: "tetrachordo" };
  assert.equal(tabDrawingNote(on, 40), "", "40 measures draw at once");
  assert.equal(tabDrawingNote(on, 41), "Drawing the TAB…");
  assert.equal(tabDrawingNote(OFF, 146), "Removing the TAB…");
  for (const count of [0, undefined, null, NaN, "many"]) assert.equal(tabDrawingNote(on, count), "", String(count));
});

test("tabPrintNote: the print dialog names the TAB the copy carries", () => {
  const drawn = (instrument, report = { skipped: null }, extra = {}) => ({ instrument, report, usedExisting: false, regenerated: false, error: null, status: "", ...extra });
  assert.equal(tabPrintNote(null), "", "TAB off");
  assert.equal(tabPrintNote(drawn("tetrachordo")), "with the 4-course TAB");
  assert.equal(tabPrintNote(drawn("trichordo")), "with the 3-course TAB");
  assert.equal(tabPrintNote(drawn("tetrachordo", { skipped: null }, { usedExisting: true })), "with the 4-course TAB", "the file's own TAB");
  assert.equal(tabPrintNote(drawn("tetrachordo", { skipped: "no-notes" })), "", "no notes to write as TAB");
  assert.equal(tabPrintNote(drawn("tetrachordo", null, { error: new Error("x") })), "", "it could not be drawn");
  assert.equal(tabPrintNote(drawn("baglamas")), "");
});
