// The keyboard shortcuts sheet: ? and F1, and the Practice guide's "Keyboard shortcuts".
// SHORTCUT_SHEET's groups and rows (src/keyboard.js), each with its keys and what it does, and a
// note (in amber, the row dimmed) on what is different on the source that plays, without sheet
// music or while syncing (sheetNote: "Needs sheet music", "Sounds only", "5 s until Sync score").
// main.js shows it in the app's dialog, where Esc closes it and the focus goes back where it was.
//
//   const sheet = buildShortcutSheet({ source, hasScore, synced, syncing, key, cents, tab, mac });
//   dialog("Keyboard shortcuts", sheet); sheet.focus();   // the arrow keys then scroll it
//
// The sheet is a region named by the dialog's title (#dialog-title): focused, a screen reader names
// it "Keyboard shortcuts" rather than reading all of its text as its name.

import { SHORTCUT_SHEET, platformKeys, sheetNote } from "../../keyboard.js";

// Where the notes apply: "on YouTube", "without sheet music", "while syncing".
function where({ source = "synth", hasScore = true, syncing = false } = {}) {
  if (!hasScore) return "without sheet music";
  if (syncing) return "while syncing";
  return source === "youtube" ? "on YouTube" : source === "recording" ? "on a Recording" : "on Sounds";
}

export function buildShortcutSheet(context = {}) {
  const sheet = document.createElement("div");
  sheet.className = "shortcut-sheet";
  sheet.tabIndex = -1;
  sheet.setAttribute("role", "region");
  sheet.setAttribute("aria-labelledby", "dialog-title");

  const intro = document.createElement("p");
  intro.className = "shortcut-intro";
  intro.textContent =
    "Keys work on the practice screen, not while you type in a field. " +
    `A note beside a key says what is different ${where(context)}.`;
  sheet.append(intro);

  for (const { group, rows } of SHORTCUT_SHEET) {
    const section = document.createElement("section");
    section.className = "shortcut-group";
    const heading = document.createElement("h3");
    heading.textContent = group;
    const list = document.createElement("dl");
    for (const row of rows) {
      const note = sheetNote(row.needs, context);
      const item = document.createElement("div");
      item.className = note ? "shortcut-row is-off" : "shortcut-row";
      const keys = document.createElement("dt");
      row.keys.forEach((key, i) => {
        if (i) {
          const or = document.createElement("span");
          or.className = "shortcut-or";
          or.textContent = "or";
          keys.append(or);
        }
        const kbd = document.createElement("kbd");
        kbd.textContent = platformKeys(key, context.mac);
        keys.append(kbd);
      });
      const what = document.createElement("dd");
      what.textContent = row.label;
      if (note) {
        const why = document.createElement("span");
        why.className = "shortcut-why";
        why.textContent = note;
        what.append(" ", why);
      }
      item.append(keys, what);
      list.append(item);
    }
    section.append(heading, list);
    sheet.append(section);
  }
  return sheet;
}
