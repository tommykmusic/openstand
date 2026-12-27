// Sync score's controls: the button in the YouTube and Recording docks, and the
// sync bar above the deck while syncing. The dock button reads "Sync score"
// and turns sync mode on and off (aria-pressed); once synced it reads "Synced (49 measures)" and
// opens a small menu: Sync again, Clear sync…. The sync bar has the guide line, the big Tap button,
// Undo and Done, and quick sync's Tap tempo and BPM.
//
// It keeps no app state: main.js passes what to show to render(view) and hears the controls through
// `on`. Presses on Tap and Tap tempo are taken at pointerdown (the event's own time; a click comes
// later), and from the keyboard or a screen reader as a click with no pointer (detail 0).
import { Activity, Check, ChevronDown, CircleCheck, Eraser, Flag, RefreshCw, Undo2 } from "lucide";
import { placePopover } from "../../popover-place.js";

// The icons only these controls use, drawn as layout.js's icon() draws the app's.
const SHAPES = { Activity, Check, ChevronDown, CircleCheck, Eraser, Flag, RefreshCw, Undo2 };
function svg(name, size = 16) {
  const shapes = SHAPES[name]
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([key, value]) => `${key}="${value}"`).join(" ")}/>`)
    .join("");
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
}

const set = (node, value) => {
  const text = String(value ?? "");
  if (node.textContent !== text) node.textContent = text;
};
const attr = (node, name, value) => {
  if (value === null || value === undefined || value === false) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
  } else if (node.getAttribute(name) !== String(value)) node.setAttribute(name, String(value));
};
// render runs with every transport update: it writes only what changed.
const title = (node, value) => {
  if (node.title !== value) node.title = value;
};

// bar: the empty <section id="sync-bar"> (layout.js). docks: { youtube: .yt-actions, recording:
// .rec-actions }, where each dock's button goes first. host: where the menu popover lives (inside
// the practice screen, so its buttons keep focus as the app's other buttons do). on: { toggle,
// tap(event), undo, done, tempoTap(event), tempo(value), again, clear }.
export function createSyncControls({ bar, docks, host, on }) {
  // .sync-inner lays the bar out by the bar's own width (sync.css: a container query), so it fits
  // under the score whether the YouTube player is beside it or not.
  bar.innerHTML =
    `<div class="sync-inner">` +
    `<div class="sync-text">` +
    `<strong id="sync-guide" class="sync-guide"></strong>` +
    `<span id="sync-status" class="sync-status"></span>` +
    // What a tap did, for screen readers (say): the progress line itself is not a live region, as it
    // also names the measure picked for the next tap, which the toast says already.
    `<span id="sync-said" class="openstand-vh" aria-live="polite"></span>` +
    `</div>` +
    `<div class="sync-quick" role="group" aria-label="Quick sync: the recording's tempo">` +
    `<span class="sync-quick-label" aria-hidden="true">Quick sync</span>` +
    `<button type="button" id="sync-tempo-tap" class="deck-toggle sync-tempo-tap">${svg("Activity", 15)}<span>Tap tempo</span></button>` +
    `<label class="bpm-box sync-bpm" for="sync-bpm"><input id="sync-bpm" type="number" inputmode="decimal" min="10" max="600" step="1" aria-label="The recording's tempo in BPM"><span>BPM</span></label>` +
    `</div>` +
    `<div class="sync-actions">` +
    `<button type="button" id="sync-undo" class="icon-button sync-undo" aria-label="Undo the last tap" title="Undo the last tap (Backspace)">${svg("Undo2", 18)}</button>` +
    `<button type="button" id="sync-tap" class="sync-tap" aria-describedby="sync-guide" title="Tap on the first beat of each measure (T or Enter)">${svg("Flag", 18)}<span class="sync-tap-label">Tap</span><kbd class="sync-key" aria-hidden="true">T</kbd></button>` +
    `<button type="button" id="sync-done" class="tool-pill sync-done" title="Finish syncing (Esc)">${svg("Check", 15)}<span>Done</span></button>` +
    `</div>` +
    `</div>`;
  // Focus can be put on the bar itself (not a Tab stop): main.js moves it there when sync mode starts
  // from the keyboard, or from the YouTube player, so that T, Enter and Space work at once.
  bar.tabIndex = -1;
  const $ = (selector) => bar.querySelector(selector);
  const guide = $("#sync-guide");
  const status = $("#sync-status");
  const said = $("#sync-said");
  const tempoTap = $("#sync-tempo-tap");
  const bpm = $("#sync-bpm");
  const undo = $("#sync-undo");
  const tap = $("#sync-tap");
  const tapLabel = $(".sync-tap-label");
  const done = $("#sync-done");

  // The docks' buttons and the menu they open once synced.
  const pills = {};
  for (const [source, actions] of Object.entries(docks)) {
    if (!actions) continue;
    const pill = document.createElement("button");
    pill.type = "button";
    pill.id = source === "youtube" ? "yt-sync" : "rec-sync";
    pill.className = (source === "youtube" ? "secondary-button" : "tool-pill") + " sync-pill";
    pill.hidden = true;
    pill.innerHTML =
      `<span class="sync-pill-icon"></span>` +
      `<span class="sync-pill-label"><span class="sync-pill-long"></span><span class="sync-pill-short" aria-hidden="true"></span></span>` +
      `<span class="sync-pill-chevron">${svg("ChevronDown", 13)}</span>`;
    actions.prepend(pill);
    pills[source] = pill;
  }
  const menu = document.createElement("div");
  menu.id = "sync-menu";
  menu.className = "sync-menu";
  menu.setAttribute("popover", "");
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Sync score");
  menu.innerHTML =
    `<p class="sync-menu-note" id="sync-menu-note"></p>` +
    `<button type="button" id="sync-again" class="tool-pill">${svg("RefreshCw", 15)}<span>Sync again</span></button>` +
    `<button type="button" id="sync-clear" class="tool-pill">${svg("Eraser", 15)}<span>Clear sync…</span></button>`;
  host.append(menu);
  const menuNote = menu.querySelector("#sync-menu-note");
  let opener = null; // the dock button the menu opened from

  const menuOpen = () => {
    try {
      return menu.matches(":popover-open");
    } catch {
      return false;
    }
  };
  const closeMenu = () => {
    if (menuOpen()) menu.hidePopover();
  };

  // ── Events ──
  // Tap and Tap tempo: the press itself for a pointer; a click without one (Enter or Space on the
  // focused button, a screen reader) counts too.
  const press = (button, handler) => {
    button.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!event.isPrimary) return;
      handler(event);
    });
    button.addEventListener("click", (event) => {
      if (event.detail === 0) handler(event);
    });
  };
  press(tap, (event) => on.tap?.(event));
  press(tempoTap, (event) => on.tempoTap?.(event));
  undo.addEventListener("click", () => on.undo?.());
  done.addEventListener("click", () => on.done?.());
  bpm.addEventListener("change", () => on.tempo?.(bpm.value));
  bpm.addEventListener("keydown", (event) => {
    if (event.key === "Enter") bpm.blur(); // commits it (change)
    else if (event.key === "Escape") {
      // Esc leaves the field as it was; the next Esc finishes syncing.
      event.preventDefault();
      bpm.value = bpm.dataset.shown || "";
      bpm.blur();
    }
  });
  for (const pill of Object.values(pills)) {
    pill.addEventListener("click", () => {
      // Once synced (and not syncing) the button opens the menu itself (popovertarget).
      if (pill.hasAttribute("popovertarget")) {
        opener = pill;
        return;
      }
      on.toggle?.();
    });
  }
  menu.querySelector("#sync-again").addEventListener("click", () => {
    closeMenu();
    on.again?.();
  });
  menu.querySelector("#sync-clear").addEventListener("click", () => {
    closeMenu();
    on.clear?.();
  });
  menu.addEventListener("beforetoggle", (event) => {
    const open = event.newState === "open";
    for (const pill of Object.values(pills)) attr(pill, "aria-expanded", pill.hasAttribute("popovertarget") ? String(open && pill === opener) : null);
    if (open) menu.classList.add("placing");
  });
  menu.addEventListener("toggle", (event) => {
    if (event.newState !== "open") return;
    const anchor = (opener && opener.getClientRects().length ? opener : Object.values(pills).find((p) => !p.hidden)) || null;
    if (anchor) {
      const spot = placePopover(anchor.getBoundingClientRect(), menu.getBoundingClientRect(), { width: innerWidth, height: innerHeight }, { side: "above" });
      menu.style.left = `${spot.left}px`;
      menu.style.top = `${spot.top}px`;
    }
    menu.classList.remove("placing");
  });
  addEventListener("resize", closeMenu);

  // The bar's height for the toast, which floats above it (sync.css).
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(([entry]) => {
      const height = entry.borderBoxSize?.[0]?.blockSize ?? bar.offsetHeight;
      document.documentElement.style.setProperty("--sync-h", `${Math.round(height)}px`);
    }).observe(bar);
  }

  // Screen readers hear what a tap did (main.js passes the progress line after it). The same words twice
  // in a row (quick sync's "Synced (13 measures) · 120 BPM" after each tap) still change the region.
  let saidAgain = false;
  function say(words) {
    saidAgain = !saidAgain;
    said.textContent = words ? `${words}${saidAgain ? "" : "\u00a0"}` : "";
  }

  // A tap from the keyboard lights the Tap button too.
  let flashTimer = 0;
  function flash() {
    tap.classList.add("tapped");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => tap.classList.remove("tapped"), 160);
  }

  // view: { source ("youtube" | "recording" | null: no dock button), available (a dock button
  // shows), syncing, synced, label ("Synced (16 measures)"), shortLabel ("Synced", on phones), note (the
  // menu's line), guide, status, tapBar (the name of the measure the next tap marks), bpm (number or
  // null), bpmPlaceholder, tempoHint (Tap tempo's title), canUndo }.
  function render(view) {
    for (const [source, pill] of Object.entries(pills)) {
      const shown = Boolean(view.available) && view.source === source;
      pill.hidden = !shown;
      if (!shown) {
        if (pill === opener) closeMenu();
        continue;
      }
      const menuButton = view.synced && !view.syncing;
      pill.classList.toggle("synced", menuButton);
      pill.classList.toggle("active", Boolean(view.syncing));
      const icon = menuButton ? "CircleCheck" : "Flag";
      const iconBox = pill.querySelector(".sync-pill-icon");
      if (iconBox.dataset.icon !== icon) {
        iconBox.dataset.icon = icon;
        iconBox.innerHTML = svg(icon, 15);
      }
      const long = menuButton ? view.label : "Sync score";
      const short = menuButton ? view.shortLabel || view.label : "Sync score";
      set(pill.querySelector(".sync-pill-long"), long);
      set(pill.querySelector(".sync-pill-short"), short);
      if (menuButton) {
        // It opens a group of two buttons, not a menu (no menu roles or arrow keys): no
        // aria-haspopup, only whether it is open.
        attr(pill, "aria-pressed", null);
        attr(pill, "popovertarget", "sync-menu");
        if (!pill.hasAttribute("aria-expanded")) pill.setAttribute("aria-expanded", "false");
        attr(pill, "aria-label", `${view.label}. Sync again or clear`);
        title(pill, `${view.label}: the score follows. Sync again or clear`);
      } else {
        if (pill === opener) closeMenu();
        attr(pill, "popovertarget", null);
        attr(pill, "aria-expanded", null);
        attr(pill, "aria-pressed", String(Boolean(view.syncing)));
        attr(pill, "aria-label", "Sync score");
        title(pill, view.syncing ? "Finish syncing (Esc)" : "Sync score: tap on the first beat of each measure, and the score follows");
      }
    }
    if (!view.synced || view.syncing) closeMenu();
    set(menuNote, view.note || view.label || "");

    bar.hidden = !view.syncing;
    if (!view.syncing) {
      if (said.textContent) said.textContent = ""; // nothing left to read when the bar shows again
      return;
    }
    set(guide, view.guide);
    set(status, view.status);
    title(status, view.status || "");
    set(tapLabel, view.tapBar ? `Tap bar ${view.tapBar}` : "Tap");
    if (undo.disabled !== !view.canUndo) undo.disabled = !view.canUndo;
    title(tempoTap, view.tempoHint || "Tap the beat four times or more");
    const shown = view.bpm === null || view.bpm === undefined ? "" : String(Math.round(view.bpm));
    bpm.dataset.shown = shown;
    if (document.activeElement !== bpm && bpm.value !== shown) bpm.value = shown;
    const placeholder = view.bpmPlaceholder ? String(Math.round(view.bpmPlaceholder)) : "";
    if (bpm.placeholder !== placeholder) bpm.placeholder = placeholder;
  }

  return { element: bar, menu, pills, render, closeMenu, flash, say, tapButton: tap, doneButton: done };
}
