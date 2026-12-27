// The tuner's small controls and the words and numbers they show (showTuner in src/main.js): the
// readout under the strobe, the flat and sharp lamps, the level meter, the values that change by
// dragging (Concert A, transposition, the note in Manual) and the calibration as a percentage.

import { noteLabel } from "../../audio/tuner.js";

// What the readout says when nothing is measured: no note, or one outside the tuner's range.
export const NO_READOUT = "····";
// The lamps light while the note is further off than this, and show which way.
export const LAMP_CENTS = 10;
export const LEVEL_LIGHTS = 12;
const LEVEL_FLOOR_DB = -60; // the first light

const MINUS = "−";
const signed = (value, digits) => {
  const rounded = Number(value.toFixed(digits));
  const text = Math.abs(rounded).toFixed(digits);
  return rounded > 0 ? `+${text}` : rounded < 0 ? `${MINUS}${text}` : (0).toFixed(digits);
};

// The readout for a reading (analyzeFrequency, refined by the strobe): `mode` is TUNER_READOUTS'.
// Cents in tenths (whole cents with `whole`), the frequency heard in hundredths of a hertz, or the
// note as a MIDI number with its fraction (in the names the meter uses, so A4 is 69.00).
export function readoutText(reading, mode = "cents", { whole = false } = {}) {
  if (!reading || !Number.isFinite(reading.centsExact)) return NO_READOUT;
  if (mode === "hz") return `${reading.hz.toFixed(2)} Hz`;
  if (mode === "midi") return `MIDI ${(reading.midi + reading.centsExact / 100).toFixed(2)}`;
  return `${signed(reading.centsExact, whole ? 0 : 1)} ¢`;
}

// What a screen reader hears for the readout, on request (its words, not its symbols).
export function readoutWords(reading, mode = "cents", { whole = false } = {}) {
  if (!reading || !Number.isFinite(reading.centsExact)) return "No note";
  if (mode === "hz") return `${reading.hz.toFixed(2)} hertz`;
  if (mode === "midi") return `MIDI note ${(reading.midi + reading.centsExact / 100).toFixed(2)}`;
  const cents = Number(reading.centsExact.toFixed(whole ? 0 : 1));
  if (cents === 0) return "In tune";
  return `${Math.abs(cents).toFixed(whole ? 0 : 1)} cents ${cents < 0 ? "flat" : "sharp"}`;
}

// The next readout when the readout is tapped.
export function nextReadout(mode, readouts) {
  const i = readouts.indexOf(mode);
  return readouts[(i + 1) % readouts.length];
}

// The readout's name for a screen reader: the reading in words and what pressing it does, as in
// "16.6 cents sharp; switch to frequency", or "Last heard 16.6 cents sharp; …" once the note is no longer
// heard (`unheard`), when the readout is dim.
const READOUT_NAMES = { cents: "cents", hz: "frequency", midi: "MIDI note" };
export function readoutName(reading, mode, readouts, { whole = false, unheard = false } = {}) {
  let words = readoutWords(reading, mode, { whole });
  if (unheard && words !== "No note") words = `Last heard ${words.replace(/^In tune/, "in tune")}`;
  return `${words}; switch to ${READOUT_NAMES[nextReadout(mode, readouts)]}`;
}

// Calls apply(value) with the latest value pushed, at most once every `ms`: at once when that long has
// passed since it last ran, otherwise when the time is up, so the last value always lands. now(value)
// runs it at once. The readout's name follows the readings this way, a few times a second rather than
// with each of the strobe's 60 reports. clock, later and cancel stand in for performance.now(),
// setTimeout and clearTimeout.
export function atMostEvery(ms, apply, { clock = () => performance.now(), later = setTimeout, cancel = clearTimeout } = {}) {
  let ranAt = -Infinity;
  let timer = null;
  let latest;
  const run = () => {
    timer = null;
    ranAt = clock();
    apply(latest);
  };
  return {
    push(value) {
      latest = value;
      if (timer !== null) return; // it runs with this value when the time is up
      const wait = ranAt + ms - clock();
      if (wait > 0) timer = later(run, wait);
      else run();
    },
    now(value) {
      latest = value;
      if (timer !== null) cancel(timer);
      run();
    },
  };
}

// Which lamp is lit: 'flat', 'sharp' or null within ±LAMP_CENTS (or with no note).
export function lampFor(reading) {
  const cents = reading?.centsExact;
  if (!Number.isFinite(cents)) return null;
  return cents < -LAMP_CENTS ? "flat" : cents > LAMP_CENTS ? "sharp" : null;
}

// How many of the level meter's lights a frame's peak lights: none at −60 dBFS and below, all at
// full scale.
export function levelLights(level, lights = LEVEL_LIGHTS) {
  if (!(level > 0)) return 0;
  const db = 20 * Math.log10(level);
  return Math.max(0, Math.min(lights, Math.ceil(((db - LEVEL_FLOOR_DB) / -LEVEL_FLOOR_DB) * lights)));
}

// The transposition as the meter shows it: "+3 · Key E♭" (the key a C shape sounds in).
export function transposeText(semitones) {
  const n = Math.round(semitones) || 0;
  const key = noteLabel(60 + n).replace(/-?\d+$/, "");
  return `${n < 0 ? MINUS : "+"}${Math.abs(n)} · Key ${key}`;
}

// The calibration (cents the device's clock is off) as a percentage, three decimals: 100.000% is none.
export function calibrationText(cents) {
  return `${(100 * 2 ** ((Number(cents) || 0) / 1200)).toFixed(3)}%`;
}

// Concert A as the meter shows it.
export const concertText = (a4) => `A4 ${Number(a4).toFixed(1)} Hz`;

// A value that changes by dragging across it (left lowers, right raises) and with the keyboard (the
// arrows by a step, Page Up and Page Down by `page` steps, Home and End to the ends). While enabled,
// `element` is a slider showing text(value); disabled (enable(false)) it is left as it is and takes
// no drags or keys. get() and set(value) read and change the value; set() always gets a value within
// range and on a step. min, max and page may be functions, read at each change. stepBy(n) moves it n
// steps as the arrows do, for buttons beside it: a tap rather than a drag. Disabled, it does nothing.
export function dragValue(element, { get, set, min, max, step = 1, page = 10, pixels = 12, text, label, enabled = true }) {
  const read = (value) => (typeof value === "function" ? value() : value);
  const round = (value) => Math.round(value / step) * step;
  const clamp = (value) => Math.max(read(min), Math.min(read(max), round(value)));
  let on = false;
  const show = () => {
    if (!on) return;
    const value = get();
    element.textContent = text(value);
    element.setAttribute("aria-valuemin", String(read(min)));
    element.setAttribute("aria-valuemax", String(read(max)));
    element.setAttribute("aria-valuenow", String(value));
    element.setAttribute("aria-valuetext", text(value));
  };
  const change = (value) => {
    const next = clamp(value);
    if (Math.abs(next - get()) < step / 2) return;
    set(Number(next.toFixed(6)));
    show();
  };
  const enable = (yes) => {
    on = Boolean(yes);
    element.classList.toggle("tuner-drag", on);
    if (on) {
      element.setAttribute("role", "slider");
      element.tabIndex = 0;
      element.setAttribute("aria-label", label);
      show();
    } else {
      for (const name of ["role", "tabindex", "aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext"]) {
        element.removeAttribute(name);
      }
      drag = null;
      element.classList.remove("dragging");
    }
  };
  let drag = null;
  element.addEventListener("pointerdown", (e) => {
    if (!on || e.button !== 0) return;
    drag = { x: e.clientX, from: get(), id: e.pointerId };
    element.setPointerCapture?.(e.pointerId);
    element.classList.add("dragging");
  });
  element.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    change(drag.from + Math.trunc((e.clientX - drag.x) / pixels) * step);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    element.classList.remove("dragging");
  };
  element.addEventListener("pointerup", end);
  element.addEventListener("pointercancel", end);
  element.addEventListener("keydown", (e) => {
    if (!on) return;
    const value = get();
    const jump = read(page) * step;
    const moves = {
      ArrowRight: value + step,
      ArrowUp: value + step,
      ArrowLeft: value - step,
      ArrowDown: value - step,
      PageUp: value + jump,
      PageDown: value - jump,
      Home: read(min),
      End: read(max),
    };
    if (!Object.hasOwn(moves, e.key)) return; // its own keys only, not a name like "toString"
    e.preventDefault(); // taken here: the app's shortcuts skip a key whose default was prevented
    change(moves[e.key]);
  });
  const stepBy = (steps) => {
    if (on) change(get() + steps * step);
  };
  enable(enabled);
  return { show, enable, stepBy };
}
