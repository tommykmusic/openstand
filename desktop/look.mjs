// The look chosen in Settings (src/look.js), kept beside the app's data as well as in the page: the window
// shows, with its title bar and its background, before the page that knows the choice has loaded.
import { readFileSync, rmSync, writeFileSync } from "node:fs";

export const LOOKS = ["system", "light", "dark"];
// The window's background until the page paints its own: --bg in src/style.css.
export const BACKGROUND = { light: "#f9f8f6", dark: "#222831" };

export function readLook(file) {
  try {
    const look = readFileSync(file, "utf8").trim();
    return LOOKS.includes(look) ? look : "system";
  } catch {
    return "system";
  }
}

// System needs no file. One that cannot be written is only missed at the next start, until the page loads.
export function saveLook(file, look) {
  try {
    if (look === "system") rmSync(file, { force: true });
    else writeFileSync(file, look + "\n");
  } catch {}
}
