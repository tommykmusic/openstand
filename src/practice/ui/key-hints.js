// Key hints on the controls: a control with a key names it in its tooltip ("Clear the
// loop (Shift+R)") and in aria-keyshortcuts, from one table (keyboard.js CONTROL_KEYS) and for the
// context the app is in (the source, sheet music or not, the phone's top bar). The app keeps
// setting its titles as before: a title it sets again comes back here and gets its hint again. A
// title that names the key already ("Play (Space)", "Loop measures (R) — …") gets no second one,
// and a disabled control none at all.
//
//   attachKeyHints(document, () => context)   once, at startup; context as keyboard.js keyHint reads it
//   refreshKeyHints()                          when the context may have changed (updateControls)
//   titleWithKey(title, keys)                  a title with its key, as the tooltips show it

import { CONTROL_KEYS, keyHint } from "../../keyboard.js";

const SHOWN = "data-key-title"; // the title this module set, with the key
const BASE = "data-key-base"; // the app's own title under it (none: the control had no title)

let attached = null;

// A title with its key: "Clear the loop (Shift+R)". A title that names the key already stays as it
// is ("Play (Space)"). The key goes with the control's name, never after a second pair of brackets:
// before what follows a colon ("Bouzouki TAB on (Shift+T): 4-course (C F A D)"), or before a
// closing remark in brackets, as "Loop measures (R) — drag handles…" has it ("Count-in before
// playback (C) — counts 7, 8, 9 in 9/8").
export function titleWithKey(title, keys) {
  const key = `(${keys})`;
  const text = String(title ?? "").trim();
  if (text.includes(key)) return text;
  const colon = text.indexOf(": ");
  if (colon > 0) return `${text.slice(0, colon)} ${key}${text.slice(colon)}`;
  const remark = /^(.*\S)\s+\(([^()]+)\)$/.exec(text);
  return remark ? `${remark[1]} ${key} — ${remark[2]}` : `${text} ${key}`.trim();
}

// Whether this is a Mac keyboard: its tooltips and the sheet say Cmd for Ctrl.
export function macKeyboard() {
  const nav = globalThis.navigator;
  return /Mac|iPhone|iPad/.test(nav?.userAgentData?.platform || nav?.platform || "");
}

export function attachKeyHints(root, context) {
  attached?.disconnect();
  const items = [];
  for (const entry of CONTROL_KEYS) {
    const element = /^[\w-]+$/.test(entry.control)
      ? root.getElementById(entry.control)
      : root.querySelector(entry.control);
    if (!element) continue;
    const titled = (entry.titleOn && element.closest(entry.titleOn)) || element;
    items.push({ entry, element, titled });
  }
  const observer = new MutationObserver(() => refresh());
  const watch = { attributes: true, attributeFilter: ["title", "disabled"] };
  for (const { element, titled } of items) {
    observer.observe(element, watch);
    if (titled !== element) observer.observe(titled, watch);
  }
  function refresh() {
    const ctx = context();
    for (const item of items) apply(item, keyHint(item.entry, ctx));
    observer.takeRecords(); // the titles set here need no second pass
  }
  attached = { refresh, disconnect: () => observer.disconnect() };
  refresh();
  return attached;
}

export function refreshKeyHints() {
  attached?.refresh();
}

function apply({ element, titled }, hint) {
  const on = Boolean(hint) && !element.disabled;
  const current = titled.getAttribute("title");
  // The app's own title (null: none). While the title is still the one set here, the app's waits
  // under it; a title the app sets afterwards is its own again.
  const mine = current !== null && current === titled.getAttribute(SHOWN);
  const base = mine ? titled.getAttribute(BASE) : current;
  // No title of its own: its name, with the key ("Browse score library (/)").
  const name = () => element.getAttribute("aria-label") || element.textContent.trim();
  const title = on ? titleWithKey(base || name(), hint.keys) : base;
  setAttribute(titled, "title", title);
  const keyed = title !== null && title !== base;
  setAttribute(titled, SHOWN, keyed ? title : null);
  setAttribute(titled, BASE, keyed ? base : null);
  setAttribute(element, "aria-keyshortcuts", on && hint.aria ? hint.aria : null);
}

// Sets an attribute only when it changes (null removes it), so the app's observers see no news.
function setAttribute(element, name, value) {
  if (value === null) {
    if (element.hasAttribute(name)) element.removeAttribute(name);
  } else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}
