// The bouzouki TAB choice behind the deck's TAB switch and its options popover.
// Pure: main.js keeps one choice, remembers it under localStorage "openstand-tab" (serializeTabChoice) and
// draws it with ScoreView.setTab(tabOptionsFor(choice)).
//
// A choice is what normalizeTabOptions gives (instrument: null for off, 'tetrachordo' or 'trichordo';
// melodyOnly; octaveShift 0 or 'auto'; maxFret 24 or 26) plus `last`: the instrument the switch turns on,
// the one chosen last (4-course until one is chosen). The other options survive while the TAB is off.
import { BOUZOUKI_TUNINGS, normalizeTabOptions } from "../score/tablature.js";

export const TAB_STORAGE_KEY = "openstand-tab";
export const TAB_DEFAULT_INSTRUMENT = "tetrachordo";

// The popover's choices, in its order. `value` is what the option takes.
export const TAB_INSTRUMENT_CHOICES = Object.freeze([
  Object.freeze({ value: null, label: "Off" }),
  Object.freeze({ value: "tetrachordo", label: "4-course (C F A D)", name: "4-course", tuning: "C F A D" }),
  Object.freeze({ value: "trichordo", label: "3-course (D A D)", name: "3-course", tuning: "D A D" }),
]);
export const TAB_OCTAVE_CHOICES = Object.freeze([
  Object.freeze({ value: 0, label: "As written" }),
  Object.freeze({ value: "auto", label: "Lower where it fits better" }),
]);
export const TAB_FRET_CHOICES = Object.freeze([
  Object.freeze({ value: 24, label: "24" }),
  Object.freeze({ value: 26, label: "26" }),
]);
// Shift+T: off, then 4-course, then 3-course, then off.
const CYCLE = [null, "tetrachordo", "trichordo"];

const knownInstrument = (id) => typeof id === "string" && Object.hasOwn(BOUZOUKI_TUNINGS, id);

// A choice made safe: from the stored JSON text, an object, or anything else (the default: off, 4-course next).
export function readTabChoice(stored) {
  let value = stored;
  if (typeof stored === "string") {
    try {
      value = JSON.parse(stored);
    } catch {
      value = null;
    }
  }
  const options = normalizeTabOptions(value);
  const last = options.instrument ?? (knownInstrument(value?.last) ? value.last : TAB_DEFAULT_INSTRUMENT);
  return { ...options, last };
}

// The text kept under TAB_STORAGE_KEY.
export const serializeTabChoice = (choice) => JSON.stringify(readTabChoice(choice));

// The options ScoreView.setTab takes: null while the TAB is off.
export function tabOptionsFor(choice) {
  const { last, ...options } = readTabChoice(choice);
  return options.instrument ? options : null;
}

export const tabIsOn = (choice) => readTabChoice(choice).instrument !== null;

// A score this long takes a second or more to draw again on a desktop, and longer on a phone.
export const TAB_SLOW_DRAW_MEASURES = 40;

// What the toast says while a TAB change is drawn, before the page is busy drawing: only for scores of
// more than TAB_SLOW_DRAW_MEASURES measures ("" for shorter ones, which are drawn at once).
export function tabDrawingNote(choice, measureCount) {
  if (!(Number(measureCount) > TAB_SLOW_DRAW_MEASURES)) return "";
  return tabIsOn(choice) ? "Drawing the TAB…" : "Removing the TAB…";
}

// One option changed: name is "instrument", "melodyOnly", "octaveShift" or "maxFret". Values as the
// popover gives them ("" or null for Off, "auto", "26" or 26). An instrument chosen becomes `last`.
export function withTabOption(choice, name, value) {
  const current = readTabChoice(choice);
  if (name === "instrument") {
    const instrument = knownInstrument(value) ? value : null;
    return { ...current, instrument, last: instrument ?? current.last };
  }
  if (name === "melodyOnly") return { ...current, melodyOnly: value === true || value === "true" };
  if (name === "octaveShift") return { ...current, octaveShift: value === "auto" ? "auto" : 0 };
  if (name === "maxFret") return { ...current, maxFret: Number(value) === 26 ? 26 : 24 };
  return current;
}

// The deck's TAB switch: off turns on the last instrument chosen, on turns off (keeping it as `last`).
export function toggleTabChoice(choice) {
  const current = readTabChoice(choice);
  return withTabOption(current, "instrument", current.instrument ? null : current.last);
}

// Shift+T: off, then 4-course, then 3-course, then off.
export function cycleTabChoice(choice) {
  const current = readTabChoice(choice);
  return withTabOption(current, "instrument", CYCLE[(CYCLE.indexOf(current.instrument) + 1) % CYCLE.length]);
}

const instrumentChoice = (instrument) => TAB_INSTRUMENT_CHOICES.find((c) => c.value === instrument) || TAB_INSTRUMENT_CHOICES[0];

// The switch's tooltip: what turning it on gives, or what is on.
export function tabSwitchTitle(choice) {
  const { instrument, last } = readTabChoice(choice);
  return instrument
    ? `Bouzouki TAB on: ${instrumentChoice(instrument).label}`
    : `Show bouzouki TAB under the melody: ${instrumentChoice(last).label}`;
}

// The popover's status line: hidden ("") while the TAB is off, a note while a drawing is on its way,
// then the line ScoreView reports (report.status, see tabStatus in tablature.js).
export function tabStatusLine(choice, report, { drawing = false } = {}) {
  if (!tabIsOn(choice)) return "";
  if (drawing) return "Drawing the TAB…";
  return report?.status || "";
}

// What the toast says once a TAB change the user made is on screen. changed: the option changed,
// "instrument" (the switch, Shift+T or an instrument picked), "melodyOnly", "octaveShift" or "maxFret".
// For example "4-course TAB · Every note fits", "TAB off", "Frets: 26 · Every note fits" or
// "Melody only on · TAB off". Each pick names what it changed: a toast whose text stays the same is not
// announced again, so two picks in a row must not read alike.
export function tabAnnouncement(choice, report, changed = "instrument") {
  const { instrument, melodyOnly, octaveShift, maxFret } = readTabChoice(choice);
  const option = {
    melodyOnly: `Melody only ${melodyOnly ? "on" : "off"}`,
    octaveShift: `Octave: ${(TAB_OCTAVE_CHOICES.find((c) => c.value === octaveShift) || TAB_OCTAVE_CHOICES[0]).label}`,
    maxFret: `Frets: ${maxFret}`,
  }[changed];
  if (!instrument) return option ? `${option} · TAB off` : "TAB off";
  const name = option || `${instrumentChoice(instrument).name} TAB`;
  return report?.status ? `${name} · ${report.status}` : name;
}

// A drawing that happened without a TAB change (a transposition, a score opened): the toast only when
// the file's own TAB has just been worked out again for a new key.
export function tabNews(previous, report) {
  return report?.regenerated && !previous?.regenerated ? "TAB regenerated for the new key" : "";
}

// The print dialog's words for a TAB on the score being printed (ScoreView.tabReport), for example
// "with the 4-course TAB"; "" when there is none on it (off, no notes for it, or it could not be drawn).
export function tabPrintNote(report) {
  if (!report || report.error || !report.report || report.report.skipped) return "";
  const choice = TAB_INSTRUMENT_CHOICES.find((c) => c.value && c.value === report.instrument);
  return choice ? `with the ${choice.name} TAB` : "";
}
