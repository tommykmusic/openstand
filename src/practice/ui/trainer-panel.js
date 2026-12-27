// The speed trainer's panel: its switch, the four values (start, step, every how many
// loops, stop at), a line saying what it does or will do, and a close button. main.js shows it in a
// popover beside the speed presets (the app's dialog where there is no Popover API) and keeps the
// trainer itself:
//
//   const panel = createTrainerPanel({ icon, onToggle(), onChange(settings) → kept, onClose() });
//   panel.render({ on, settings, note });    // settings: { start, target, step, every }
//   panel.focusFirst();
//
// onChange gets the four fields as typed when one is committed (Enter, or leaving it) and returns
// the settings as kept (speed.js trainerSettings: whole numbers, in range); the field shows them.

import { TRAINER_LIMITS } from "../speed.js";

// [setting, label, unit, accessible name]: in the order they are read ("Start 70%, add 5% every 2
// loops, stop at 100%").
const FIELDS = [
  ["start", "Start", "%", "Start at, percent"],
  ["step", "Add", "%", "Add, percent"],
  ["every", "Every", "loops", "Every how many loops"],
  ["target", "Stop at", "%", "Stop at, percent"],
];

export function createTrainerPanel({ icon = () => "", onToggle, onChange, onClose } = {}) {
  const element = document.createElement("div");
  element.className = "trainer-panel";

  const head = document.createElement("div");
  head.className = "trainer-head";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.id = "trainer-switch";
  toggle.className = "deck-toggle trainer-switch";
  toggle.setAttribute("aria-pressed", "false");
  toggle.title = "Speed trainer on or off";
  toggle.innerHTML = `${icon("TrendingUp", 15)}<span>Speed trainer</span>`;
  toggle.addEventListener("click", () => onToggle?.());
  const close = document.createElement("button");
  close.type = "button";
  close.className = "icon-button trainer-close";
  close.setAttribute("aria-label", "Close the speed trainer");
  close.title = "Close (Esc)";
  close.innerHTML = icon("X", 16);
  close.addEventListener("click", () => onClose?.());
  head.append(toggle, close);

  const fields = document.createElement("div");
  fields.className = "trainer-fields";
  const inputs = {};
  const unitOf = {};
  for (const [name, label, unit, spoken] of FIELDS) {
    const [min, max] = TRAINER_LIMITS[name];
    const row = document.createElement("label");
    row.className = "trainer-field";
    const text = document.createElement("span");
    text.className = "trainer-field-label";
    text.textContent = label;
    text.setAttribute("aria-hidden", "true");
    const input = document.createElement("input");
    input.type = "number";
    input.id = `trainer-${name}`;
    input.inputMode = "numeric";
    input.min = String(min);
    input.max = String(max);
    input.step = "1";
    input.setAttribute("aria-label", spoken);
    const units = document.createElement("span");
    units.className = "trainer-field-unit";
    units.textContent = unit;
    units.setAttribute("aria-hidden", "true");
    row.append(text, input, units);
    fields.append(row);
    inputs[name] = input;
    unitOf[name] = units;
    const commit = () => {
      const kept = onChange?.(readSettings());
      if (kept && input.value !== String(kept[name])) input.value = String(kept[name]);
    };
    input.addEventListener("change", commit);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") commit(); // focus stays, for the next field
    });
  }

  const note = document.createElement("p");
  note.className = "trainer-note";
  note.id = "trainer-note";
  toggle.setAttribute("aria-describedby", note.id);

  element.append(head, fields, note);

  function readSettings() {
    const settings = {};
    for (const [name, input] of Object.entries(inputs)) settings[name] = input.value;
    return settings;
  }

  return {
    element,
    inputs,
    toggle,
    render({ on = false, settings = {}, note: line = "" } = {}) {
      toggle.setAttribute("aria-pressed", String(Boolean(on)));
      toggle.classList.toggle("active", Boolean(on));
      for (const [name, input] of Object.entries(inputs)) {
        const value = String(settings[name] ?? "");
        // Not while it is being typed in: the field keeps what is typed until it is committed.
        if (document.activeElement !== input && input.value !== value) input.value = value;
      }
      if (note.textContent !== line) note.textContent = line;
      // "Every 1 loop", "Every 2 loops".
      const loops = Number(settings.every) === 1 ? "loop" : "loops";
      if (unitOf.every.textContent !== loops) unitOf.every.textContent = loops;
    },
    focusFirst() {
      toggle.focus({ preventScroll: true });
    },
  };
}
