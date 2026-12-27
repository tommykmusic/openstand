// The Tone popover (#tone-pop), opened by the Tone button beside Key (#tone-btn): the fine tune with its Hz
// readout, "Score vs recording", the EQ, the focus presets, Reset and, on YouTube, the switch for key
// change. It keeps no app state: main.js passes toneView() (src/practice/tone.js) to render() and hears the
// controls through the callbacks. It opens above its button, placed like the deck's other popovers
// (src/popover-place.js), and closes with Esc or a tap outside (the Popover API's light dismiss).
//
//   const tone = createTonePopover($("tone-pop"), $("tone-btn"), {
//     onCents(cents), onOffset(semitones), onEq(band, db), onFocus(name), onSwitch(on), onReset(),
//   });
//   tone.render(view);            // after every change
//   tone.toggle({ focus: true }); // a keyboard shortcut: opens with the first control focused
//
// The fine tune and the EQ apply while their sliders move; "Score vs recording" applies once it is let
// go (each step engraves the score again). A slider being dragged keeps its place through render().
//
// The note under the switch (why the rows wait) is the dialog's description. While nothing in the panel can
// be used (no file or video yet), the panel itself is the Tab stop after the button, and the one that
// toggle({ focus: true }) focuses, so the keyboard and screen readers still reach that reason.
import { placePopover } from "../../popover-place.js";
import { LIMITS, TONE_TEXT } from "../tone.js";

const SLIDERS = [
  ["cents", LIMITS.cents],
  ["offset", LIMITS.offset],
  ["bass", LIMITS.eq],
  ["mid", LIMITS.eq],
  ["treble", LIMITS.eq],
];

function slider(name, limit, label, sub = "") {
  return (
    `<div class="tone-row" data-row="${name}">` +
    `<label class="tone-label" for="tone-${name}">${label}</label>` +
    `<input type="range" class="slider tone-slider" id="tone-${name}" min="${-limit}" max="${limit}" step="1" value="0">` +
    `<span class="tone-value" id="tone-${name}-value" aria-hidden="true"></span>` +
    (sub ? `<span class="tone-sub" id="tone-${name}-sub" aria-hidden="true"></span>` : "") +
    `</div>`
  );
}

export function createTonePopover(pop, button, handlers = {}) {
  const { onCents, onOffset, onEq, onFocus, onSwitch, onReset } = handlers;
  pop.innerHTML =
    `<div class="tone-head">` +
    `<span class="tone-title" aria-hidden="true">${TONE_TEXT.title}</span>` +
    `<button type="button" id="tone-reset" class="mini-reset tone-reset" title="${TONE_TEXT.resetHint}">${TONE_TEXT.reset}</button>` +
    `</div>` +
    `<button type="button" id="tone-switch" class="deck-toggle tone-switch" aria-pressed="true" hidden>` +
    `<span class="tone-switch-mark" aria-hidden="true"></span><span>${TONE_TEXT.switch}</span></button>` +
    `<p id="tone-note" class="tone-note" hidden></p>` +
    `<div class="tone-key">` +
    slider("cents", LIMITS.cents, TONE_TEXT.cents, true) +
    slider("offset", LIMITS.offset, TONE_TEXT.offset, true) +
    `</div>` +
    `<div class="tone-sound">` +
    `<div class="tone-eq" role="group" aria-labelledby="tone-eq-heading">` +
    `<span class="tone-heading" id="tone-eq-heading">${TONE_TEXT.eq}</span>` +
    slider("bass", LIMITS.eq, "Bass") +
    slider("mid", LIMITS.eq, "Middle") +
    slider("treble", LIMITS.eq, "Treble") +
    `</div>` +
    `<div class="tone-focus" role="group" aria-labelledby="tone-focus-heading">` +
    `<span class="tone-heading" id="tone-focus-heading">${TONE_TEXT.focus}</span>` +
    `<div class="tone-seg"></div>` +
    `</div>` +
    `</div>`;
  const $ = (selector) => pop.querySelector(selector);
  const reset = $("#tone-reset");
  const toggle = $("#tone-switch");
  const note = $("#tone-note");
  const seg = $(".tone-seg");
  const inputs = Object.fromEntries(SLIDERS.map(([name]) => [name, $(`#tone-${name}`)]));
  const values = Object.fromEntries(SLIDERS.map(([name]) => [name, $(`#tone-${name}-value`)]));
  const subs = { cents: $("#tone-cents-sub"), offset: $("#tone-offset-sub") };
  const rows = Object.fromEntries(SLIDERS.map(([name]) => [name, $(`[data-row="${name}"]`)]));
  let focusButtons = [];
  let view = null;
  // The note is what the dialog says about itself; the panel takes focus only when nothing in it can.
  pop.setAttribute("aria-describedby", note.id);
  pop.tabIndex = -1;

  const set = (node, value) => {
    if (node.textContent !== value) node.textContent = value;
  };
  // A slider's fill runs from its middle (0) to the thumb.
  const fill = (input) => {
    const min = Number(input.min);
    const at = ((Number(input.value) - min) / (Number(input.max) - min)) * 100;
    input.style.setProperty("--from", `${Math.min(at, 50)}%`);
    input.style.setProperty("--to", `${Math.max(at, 50)}%`);
  };

  // Sliders held by a finger or the mouse keep their place while the app redraws.
  const held = new Set();
  pop.addEventListener("pointerdown", (e) => {
    if (e.target.matches?.(".tone-slider")) held.add(e.target);
  });
  const release = () => held.clear();
  document.addEventListener("pointerup", release, true);
  document.addEventListener("pointercancel", release, true);

  inputs.cents.addEventListener("input", () => {
    fill(inputs.cents);
    onCents?.(Number(inputs.cents.value));
  });
  // The offset engraves the score again: shown while it moves, applied once it is let go.
  inputs.offset.addEventListener("input", () => {
    fill(inputs.offset);
    const o = Number(inputs.offset.value);
    set(values.offset, o > 0 ? `+${o}` : o < 0 ? `−${-o}` : "0");
  });
  inputs.offset.addEventListener("change", () => {
    held.delete(inputs.offset);
    onOffset?.(Number(inputs.offset.value));
  });
  for (const band of ["bass", "mid", "treble"]) {
    inputs[band].addEventListener("input", () => {
      fill(inputs[band]);
      onEq?.(band, Number(inputs[band].value));
    });
  }
  toggle.addEventListener("click", () => onSwitch?.(toggle.getAttribute("aria-pressed") !== "true"));
  reset.addEventListener("click", () => onReset?.());

  // ── Opening, placing and closing ──
  const isOpen = () => {
    try {
      return pop.matches(":popover-open");
    } catch {
      return false; // no Popover API: the button is hidden (tone.css)
    }
  };
  const canOpen = () => typeof pop.showPopover === "function";
  function place() {
    if (!button.getClientRects().length) {
      if (isOpen()) pop.hidePopover();
      return;
    }
    const spot = placePopover(
      button.getBoundingClientRect(),
      pop.getBoundingClientRect(),
      { width: innerWidth, height: innerHeight },
      { side: "above" },
    );
    pop.style.left = `${spot.left}px`;
    pop.style.top = `${spot.top}px`;
    pop.classList.remove("placing");
  }
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-haspopup", "dialog");
  pop.addEventListener("beforetoggle", (e) => {
    button.setAttribute("aria-expanded", String(e.newState === "open"));
    if (e.newState === "open") pop.classList.add("placing");
    else held.clear();
  });
  pop.addEventListener("toggle", (e) => {
    if (e.newState === "open") place();
  });
  // A new layout (a phone turned, a window resized) keeps it beside its button.
  addEventListener("resize", () => {
    if (isOpen()) place();
  });

  const controls = () => [toggle, ...Object.values(inputs), ...focusButtons, reset];
  const firstControl = () => controls().find((c) => !c.hidden && !c.disabled && c.getClientRects().length);
  // Whether anything in the panel can be used now (it may be closed: no layout is read).
  const anyUsable = () => controls().some((c) => !c.disabled && !c.closest("[hidden]"));

  function open({ focus = false } = {}) {
    if (!canOpen() || button.hidden) return false;
    if (!isOpen()) {
      try {
        pop.showPopover({ source: button });
      } catch {
        return false;
      }
    }
    // With every row waiting, the panel itself: its name and its note (the reason) are read.
    if (focus) (firstControl() || pop).focus({ preventScroll: true });
    return true;
  }
  function close() {
    if (isOpen()) pop.hidePopover();
  }

  return {
    element: pop,
    button,
    isOpen,
    canOpen,
    open,
    close,
    // Opens it (with focus on its first control when asked) or closes it. Returns whether it is open.
    toggle(options) {
      if (isOpen()) {
        close();
        return false;
      }
      return open(options);
    },
    render(next) {
      view = next;
      button.hidden = !view.visible;
      if (!view.visible) close();
      if (button.getAttribute("aria-label") !== view.label) button.setAttribute("aria-label", view.label);
      button.title = view.hint;
      button.classList.toggle("tone-changed", view.changed);

      toggle.hidden = !view.switch;
      if (view.switch) {
        toggle.setAttribute("aria-pressed", String(view.switch.on));
        toggle.classList.toggle("active", view.switch.on);
      }
      set(note, view.note);
      note.hidden = !view.note;

      const sliderState = (name, { value, enabled, valueText }) => {
        const input = inputs[name];
        input.disabled = !enabled;
        if (!held.has(input) && Number(input.value) !== value) input.value = String(value);
        if (input.getAttribute("aria-valuetext") !== valueText) input.setAttribute("aria-valuetext", valueText);
        fill(input);
      };
      sliderState("cents", view.cents);
      set(values.cents, view.cents.text);
      set(subs.cents, view.cents.readout);
      rows.offset.hidden = !view.offset.shown;
      sliderState("offset", view.offset);
      if (!held.has(inputs.offset)) set(values.offset, view.offset.text);
      set(subs.offset, view.offset.sentence);
      for (const band of view.eq.bands) {
        sliderState(band.band, { value: band.value, enabled: view.eq.enabled, valueText: band.text });
        set(values[band.band], band.text);
      }

      // The focus presets: one pressed, as the source switch.
      if (focusButtons.length !== view.focus.options.length) {
        seg.replaceChildren();
        focusButtons = view.focus.options.map((option) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "deck-toggle tone-focus-btn";
          b.dataset.focus = option.value;
          b.textContent = option.label;
          b.addEventListener("click", () => onFocus?.(option.value));
          seg.append(b);
          return b;
        });
      }
      view.focus.options.forEach((option, i) => {
        const b = focusButtons[i];
        b.disabled = !view.focus.enabled;
        b.setAttribute("aria-pressed", String(option.pressed));
        b.classList.toggle("active", option.pressed);
      });

      reset.disabled = !view.reset.enabled;
      // A Tab stop of its own only while nothing in it is one (tabindex -1 otherwise: focusable, not tabbed to).
      const tabStop = anyUsable() ? -1 : 0;
      if (pop.tabIndex !== tabStop) pop.tabIndex = tabStop;
      // Placed again when its height changed (a note or the switch came or went).
      if (isOpen()) place();
      return view;
    },
  };
}
