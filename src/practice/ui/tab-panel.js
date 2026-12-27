// The deck's TAB control: the "TAB" switch beside the instrument view, and the
// caret beside it that opens the TAB options popover. DOM only: main.js keeps the choice (see
// ../tab-choice.js) and draws it; this module builds the popover, shows a choice and reports what the user
// picks.
//
// attachTabControls({ split, toggle, optionsButton, pop, onToggle, onPick, openInDialog, keepClear }):
//   split          the element around the switch and the caret (#tab-split), placed against when opening;
//   toggle         the switch (#tab-toggle), aria-pressed;
//   optionsButton  the caret (#tab-options-btn), popovertarget="tab-pop";
//   pop            the popover (#tab-pop), filled here;
//   onToggle()     the switch was pressed;
//   onPick(name, value)  an option was picked: "instrument" (null, "tetrachordo", "trichordo"),
//                  "melodyOnly" (boolean), "octaveShift" (0 or "auto") or "maxFret" (24 or 26);
//   openInDialog(node, title)  shows the options where there is no Popover API (Android System WebView
//                  before 114): main.js puts them in its dialog;
//   keepClear      optional: an element the open popover must not cover (main.js: the toast that answers
//                  a pick). Where they would meet (on phones), it is raised above the popover while the
//                  popover is open.
// Returns { render(choice, status), open(), close(), isOpen() }.
import { placePopover } from "../../popover-place.js";
import { TAB_FRET_CHOICES, TAB_INSTRUMENT_CHOICES, TAB_OCTAVE_CHOICES, tabSwitchTitle } from "../tab-choice.js";

const supportsPopover = () => typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

function element(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name === "className") node.className = value;
    else node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

// A row of choices that work as one: buttons with aria-pressed, one of them pressed. labelId: the
// element that names the row.
function choiceRow(name, labelId, choices) {
  const buttons = choices.map((choice) => {
    const button = element("button", {
      type: "button",
      className: "tab-choice",
      "data-tab-option": name,
      "data-value": choice.value === null ? "" : String(choice.value),
      "aria-pressed": "false",
    });
    if (choice.tuning) button.append(choice.name, " ", element("span", { className: "tab-choice-tuning" }, `(${choice.tuning})`));
    else button.append(choice.label);
    return button;
  });
  return element("div", { className: `tab-seg tab-seg-${name}`, role: "group", "aria-labelledby": labelId }, ...buttons);
}

const optionValue = (name, text) => {
  if (name === "instrument") return text || null;
  if (name === "octaveShift") return text === "auto" ? "auto" : 0;
  if (name === "maxFret") return Number(text);
  return text;
};

export function attachTabControls({ split, toggle, optionsButton, pop, onToggle, onPick, openInDialog, keepClear = null }) {
  const melody = element("button", { type: "button", className: "tab-choice tab-melody", "data-tab-option": "melodyOnly", "aria-pressed": "false" },
    element("span", { className: "tab-check", "aria-hidden": "true" }), "Melody only");
  const status = element("p", { className: "tab-pop-status", id: "tab-status" });
  const label = (id, text) => element("span", { className: "tab-pop-label", id }, text);
  const body = element("div", { className: "tab-pop-body" },
    element("p", { className: "tab-pop-title", id: "tab-pop-instrument" }, "Bouzouki TAB"),
    choiceRow("instrument", "tab-pop-instrument", TAB_INSTRUMENT_CHOICES),
    melody,
    label("tab-pop-octave", "Octave"),
    choiceRow("octaveShift", "tab-pop-octave", TAB_OCTAVE_CHOICES),
    label("tab-pop-frets", "Frets"),
    choiceRow("maxFret", "tab-pop-frets", TAB_FRET_CHOICES),
    status);
  pop.replaceChildren(body);
  let shown = null; // the choice on show, so the Melody only button knows what a press asks for

  toggle.addEventListener("click", () => onToggle());
  body.addEventListener("click", (e) => {
    const button = e.target.closest?.("button[data-tab-option]");
    if (!button || !shown) return;
    const name = button.dataset.tabOption;
    onPick(name, name === "melodyOnly" ? !shown.melodyOnly : optionValue(name, button.dataset.value));
  });

  const popover = supportsPopover();
  const isOpen = () => {
    if (!popover) return false;
    try {
      return pop.matches(":popover-open");
    } catch {
      return false;
    }
  };
  // keepClear goes back to its own place (its style sheet's), or 8px above the open popover where the
  // two would meet and there is room above. Its width is unknown until it says something, so its widest
  // (max-width, centred like the toast) counts.
  const clear = () => {
    if (!keepClear) return;
    keepClear.style.removeProperty("bottom");
    if (!isOpen()) return;
    const box = pop.getBoundingClientRect();
    const own = keepClear.getBoundingClientRect();
    const widest = Math.min(innerWidth, parseFloat(getComputedStyle(keepClear).maxWidth) || innerWidth);
    const left = (innerWidth - widest) / 2;
    const meets = box.left < left + widest && box.right > left && own.bottom > box.top - 8 && own.top < box.bottom;
    if (meets && box.top - 8 - own.height >= 8) keepClear.style.bottom = `${innerHeight - box.top + 8}px`;
  };
  // Above the control, like the deck's other popovers; again whenever its size changes while open.
  const place = () => {
    if (!isOpen()) return;
    const spot = placePopover(split.getBoundingClientRect(), pop.getBoundingClientRect(), { width: innerWidth, height: innerHeight }, { side: "above" });
    pop.style.left = `${spot.left}px`;
    pop.style.top = `${spot.top}px`;
    clear();
  };
  if (popover) {
    optionsButton.setAttribute("aria-expanded", "false");
    pop.addEventListener("beforetoggle", (e) => {
      optionsButton.setAttribute("aria-expanded", String(e.newState === "open"));
      if (e.newState === "open") pop.classList.add("placing");
    });
    pop.addEventListener("toggle", (e) => {
      if (e.newState !== "open") {
        clear();
        return;
      }
      place();
      pop.classList.remove("placing");
    });
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(place).observe(pop);
    addEventListener("resize", () => {
      if (isOpen()) pop.hidePopover();
    });
  } else {
    // No Popover API: popovertarget does nothing, so the caret shows the options in the app's dialog.
    optionsButton.removeAttribute("popovertarget");
    optionsButton.setAttribute("aria-haspopup", "dialog");
    optionsButton.addEventListener("click", () => openInDialog(body, "TAB options"));
  }

  return {
    render(choice, statusText = "") {
      shown = choice;
      const on = Boolean(choice.instrument);
      toggle.setAttribute("aria-pressed", String(on));
      toggle.classList.toggle("active", on);
      toggle.title = tabSwitchTitle(choice);
      optionsButton.classList.toggle("active", on);
      for (const button of body.querySelectorAll("button[data-tab-option]")) {
        const name = button.dataset.tabOption;
        const pressed = name === "melodyOnly" ? choice.melodyOnly : optionValue(name, button.dataset.value) === (choice[name] ?? null);
        button.setAttribute("aria-pressed", String(Boolean(pressed)));
      }
      if (status.textContent !== statusText) status.textContent = statusText;
      status.hidden = !statusText;
    },
    open() {
      if (popover) {
        if (!isOpen()) pop.showPopover();
      } else openInDialog(body, "TAB options");
    },
    close() {
      if (isOpen()) pop.hidePopover();
    },
    isOpen,
  };
}
