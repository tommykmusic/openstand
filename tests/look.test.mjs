// The app's look, dark or light (Settings: System, Light, Dark): src/look.js on made-up windows, the choice
// as Windows keeps it (desktop/look.mjs), the stylesheets' two values, and Android's half read as text.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createLook, LOOK_KEY, LOOKS } from "../src/look.js";
import { lookNote } from "../src/practice/ui/settings-panel.js";
import { WAVE_COLORS } from "../src/practice/ui/timeline-canvas.js";
import * as shell from "../desktop/look.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path) => readFileSync(join(root, path), "utf8");

// A window with a system look that can change, a store, and what the app around the page heard.
function fakeWindow({ system = "dark", saved = null, android = null, storage = true } = {}) {
  const win = new EventTarget();
  const media = new EventTarget();
  media.matches = system === "dark";
  const store = new Map(saved === null ? [] : [[LOOK_KEY, saved]]);
  const meta = { content: "", setAttribute(name, value) { this[name] = value; } };
  const heard = [];
  Object.assign(win, {
    document: { documentElement: { dataset: {} }, querySelector: (selector) => (selector === 'meta[name="theme-color"]' ? meta : null) },
    matchMedia: (query) => (assert.equal(query, "(prefers-color-scheme: dark)"), media),
    localStorage: storage
      ? { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) }
      : { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } },
  });
  if (android) win.openstandAndroid = android;
  else win.openstand = { setLook: (look) => heard.push(look) };
  const turn = (look) => {
    media.matches = look === "dark";
    media.dispatchEvent(new Event("change"));
  };
  return { win, store, meta, heard, turn, shows: () => win.document.documentElement.dataset.look };
}

test("with nothing chosen the app has the system's look, and changes with it", () => {
  const { win, store, meta, heard, turn, shows } = fakeWindow({ system: "light" });
  const look = createLook(win);
  assert.deepEqual([look.choice, look.shown, shows(), meta.content], ["system", "light", "light", "#f9f8f6"]);
  const told = [];
  const stop = look.onChange((shown) => told.push(shown));
  turn("dark");
  assert.deepEqual([look.choice, look.shown, shows(), meta.content], ["system", "dark", "dark", "#222831"]);
  turn("dark");
  stop();
  turn("light");
  assert.deepEqual(told, ["dark"], "once for the change, nothing for the same look again, nothing after the end");
  assert.equal(store.size, 0);
  assert.deepEqual(heard, ["system"], "the app around the page hears the choice as the page starts");
});

test("a chosen look stays whatever the system does, is kept, and System takes it back", () => {
  const { win, store, heard, turn, shows } = fakeWindow({ system: "dark" });
  const look = createLook(win);
  look.choose("light");
  assert.deepEqual([look.choice, shows(), store.get(LOOK_KEY)], ["light", "light", "light"]);
  turn("light");
  turn("dark");
  assert.equal(shows(), "light");
  look.choose("light");
  look.choose("blue");
  assert.equal(look.choice, "light");
  look.choose("system");
  assert.deepEqual([look.choice, shows(), store.has(LOOK_KEY)], ["system", "dark", false]);
  assert.deepEqual(heard, ["system", "light", "system"]);
});

test("what was saved is used at the next start; an unknown word or a blocked store is System", () => {
  for (const saved of ["light", "dark"]) {
    const { win, heard, shows } = fakeWindow({ system: saved === "light" ? "dark" : "light", saved });
    assert.deepEqual([createLook(win).choice, shows(), heard], [saved, saved, [saved]]);
  }
  const odd = fakeWindow({ system: "light", saved: "sepia" });
  assert.deepEqual([createLook(odd.win).choice, odd.shows()], ["system", "light"]);
  const blocked = fakeWindow({ system: "dark", storage: false });
  const look = createLook(blocked.win);
  look.choose("light");
  assert.deepEqual([look.choice, blocked.shows()], ["light", "light"]);
});

test("Android: the look is the tablet's as the app says it, and a choice goes with the page's token", () => {
  let tablet = "light";
  const calls = [];
  const { win, turn, shows } = fakeWindow({ system: "dark", android: { systemLook: () => tablet, setLook: (...args) => calls.push(args) } });
  const look = createLook(win);
  assert.equal(shows(), "light", "not what the WebView's prefers-color-scheme says");
  turn("dark");
  assert.equal(shows(), "light");
  look.choose("dark");
  assert.deepEqual(calls, [["system", ""], ["dark", ""]], "the token has not come yet");
  win.__openstandBridgeToken = "abc";
  win.dispatchEvent(new Event("openstand-bridge-ready"));
  assert.deepEqual(calls.at(-1), ["dark", "abc"], "told again once it has");
  look.choose("system");
  assert.deepEqual([calls.at(-1), shows()], [["system", "abc"], "light"]);
  tablet = "dark";
  win.dispatchEvent(new Event("openstand-system-look"));
  assert.equal(shows(), "dark");
});

test("an app from before the setting: the page still has it", () => {
  const { win, shows } = fakeWindow({ system: "light" });
  win.openstand = {};
  createLook(win).choose("dark");
  assert.equal(shows(), "dark");
});

test("the line in Settings says what the choice does", () => {
  assert.equal(lookNote("system", "dark"), "Follows this device’s own setting, which is dark now.");
  assert.equal(lookNote("light", "light"), "Always light, whatever this device is set to.");
  assert.equal(lookNote("dark", "dark"), "Always dark, whatever this device is set to.");
});

test("Windows: the choice is kept beside the app's data; System, a missing file or an odd one is System", () => {
  const folder = mkdtempSync(join(tmpdir(), "openstand-look-"));
  try {
    const file = join(folder, "look.txt");
    assert.equal(shell.readLook(file), "system");
    for (const look of ["light", "dark"]) {
      shell.saveLook(file, look);
      assert.equal(shell.readLook(file), look);
    }
    shell.saveLook(file, "system");
    assert.equal(existsSync(file), false);
    shell.saveLook(file, "system");
    writeFileSync(file, "sepia");
    assert.equal(shell.readLook(file), "system");
    shell.saveLook(join(folder, "no such folder", "look.txt"), "dark");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  assert.deepEqual(shell.LOOKS, LOOKS);
  const main = read("desktop/main.mjs");
  const at = ["nativeTheme.themeSource = readLook(lookFile);", "win = new BrowserWindow(", "backgroundColor: background(),", ".loadURL("].map((text) => main.indexOf(text));
  assert.ok(at[0] > 0 && at.every((place, i) => !i || place > at[i - 1]), "the window opens in the look that was chosen");
});

const stylesheets = readdirSync(join(root, "src"), { recursive: true }).filter((name) => name.endsWith(".css")).map((name) => name.replaceAll("\\", "/"));

// Every declaration of a stylesheet: [the rules around it, the declaration].
function declarations(css) {
  const found = [];
  const around = [];
  let text = "";
  for (const letter of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (letter === "{") {
      around.push(text.trim().replace(/\s+/g, " "));
      text = "";
    } else if (letter === "}" || letter === ";") {
      if (text.includes(":") && around.length) found.push([around.join(" > "), text.trim().replace(/\s+/g, " ")]);
      text = "";
      if (letter === "}") around.pop();
    } else text += letter;
  }
  return found;
}

// A value without its light-dark(…) parts.
function outsideLightDark(value) {
  for (let at; (at = value.indexOf("light-dark(")) >= 0; ) {
    let depth = 0;
    let end = at + "light-dark".length;
    do {
      if (value[end] === "(") depth++;
      if (value[end] === ")") depth--;
      end++;
    } while (depth);
    value = value.slice(0, at) + value.slice(end);
  }
  return value;
}

test("every colour in the stylesheets has a light and a dark value, but for the parts that keep one look", () => {
  // The score's paper; the count-in, the neck and the tuner's meter; the piano's keys; the video's box and
  // stills; what lies on a fill that is the same in both looks (the armed loop's amber, Tap bar's cobalt).
  const oneLook =
    /^(\.paper-scroll|\.engraving-|\.loop-(handle|pill)|\.count-|\.fretboard-neck|\.fret-|\.bouzouki-board|\.string-label|\.(white|black|piano)-key|\.key-c-label|\.tuner-(meter|note|track|needle|status|temper-tag|drag|lamp|strobe-off|readout|level)\b|\.yt-video-box|\.yt-result-row img|\.sync-key|\.wave\[data-loop="armed"\]|:root\[data-look="light"\] dialog::backdrop)|^@media print|print-ready/;
  const odd = [];
  for (const name of stylesheets) {
    for (const [around, declaration] of declarations(read(join("src", name)))) {
      if (oneLook.test(around) || around.startsWith(":root, .paper-scroll")) continue; // the tokens: below
      const value = outsideLightDark(declaration.slice(declaration.indexOf(":") + 1));
      if (/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i.test(value)) odd.push(`${name}: ${around} { ${declaration} }`);
    }
  }
  assert.deepEqual(odd, []);
});

test("a part with a look of its own gets the colours of that look: it is in the tokens' rule", () => {
  const tokens = declarations(read("src/style.css")).find(([, declaration]) => declaration.startsWith("--bg:"))[0].split(", ");
  const parts = [];
  for (const name of stylesheets) {
    for (const [around, declaration] of declarations(read(join("src", name)))) {
      if (declaration.startsWith("color-scheme:") && !around.includes(":root")) parts.push(around);
    }
  }
  assert.deepEqual(parts.sort(), [".count-overlay", ".fretboard-neck", ".paper-scroll", ".tuner-meter"]);
  assert.deepEqual([...tokens].sort(), [...parts, ":root"].sort());
});

test("both looks of the waveforms have every colour, and the app's background is the same everywhere", () => {
  assert.deepEqual(Object.keys(WAVE_COLORS.light), Object.keys(WAVE_COLORS.dark));
  const [, light, dark] = read("src/style.css").match(/--bg: light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\);/);
  assert.deepEqual(shell.BACKGROUND, { light, dark });
  assert.match(read("src/look.js"), new RegExp(`BACKGROUND = \\{ light: "${light}", dark: "${dark}" \\}`));
  const colors = read("android/app/src/main/res/values/colors.xml");
  assert.match(colors, new RegExp(`name="background_light_look">${light}<`, "i"));
  assert.match(colors, new RegExp(`name="background_dark_look">${dark}<`, "i"));
});

test("Android: the choice needs the page's token, the activity hears the tablet's change, and Android darkens nothing itself", () => {
  const java = read("android/app/src/main/java/io/github/tommykmusic/openstand/PracticeActivity.java");
  assert.match(java, /public void setLook\(final String choice, final String token\) \{\s+if \(!bridgeToken\.equals\(token\) \|\| !LOOKS\.contains\(choice\)\) return;/);
  assert.match(java, /List<String> LOOKS = Arrays\.asList\("system", "light", "dark"\);/);
  assert.match(java, /evaluateJavascript\("window\.dispatchEvent\(new Event\('openstand-system-look'\)\);", null\)/);
  assert.match(java, /window\.__openstandBridgeToken="[\s\S]{0,80};window\.dispatchEvent\(new Event\('openstand-bridge-ready'\)\);"/);
  const manifest = read("android/app/src/main/AndroidManifest.xml");
  assert.match(manifest, /android:configChanges="[^"]*\buiMode\b[^"]*"/, "the page and its music go on");
  assert.match(manifest, /android:theme="@style\/LaunchLook"/);
  const styles = read("android/app/src/main/res/values/styles.xml");
  assert.equal(styles.match(/<item name="android:forceDarkAllowed">false<\/item>/g).length, 2);
  assert.match(styles, /<style name="LaunchLook" parent="LightLook"\/>/);
  assert.match(read("android/app/src/main/res/values-night/styles.xml"), /<style name="LaunchLook" parent="DarkLook"\/>/);
});
