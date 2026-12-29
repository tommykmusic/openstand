// End-to-end check of the app's look (Settings: System, Light, Dark; src/look.js, desktop/look.mjs) in
// the built app.
// - A first start has no choice: the app looks as this computer is set, and Settings says so.
// - Light and Dark, by mouse and by arrow keys: the page, its waveform, the window's background, and
//   what Windows colours by nativeTheme (the title bar) change together, the parts that keep one look
//   (the score's paper, the count-in, the neck, the tuner's meter) stay, and the choice is there after a
//   restart, from the window's first moment on. While a print dialog is open the window stays white.
// - System again: nothing stays saved, and the app changes when the system does (its change is emulated).
// - Settings on a phone's screen, in the More menu, and with large text.
// - The top bar's key, meter and number of bars, with a long title and key, without a key, with large text.
// - A recording without sheet music: its large waveform and its timeline.
// After `npm run build`:
//   node tests/e2e/look.e2e.mjs [outDir]
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs); its profile, screenshots and report.json go to outDir. No network.
// This computer's own dark or light setting is read, never changed. Exits 1 when a check fails.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { hiddenAppDir } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const out = resolve(process.argv[2] || join(tmpdir(), "openstand-look"));
mkdirSync(out, { recursive: true });
const report = { checks: [], errors: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail !== "" ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const appFolder = hiddenAppDir(join(out, "app"), project);
const profile = mkdtempSync(join(out, "profile-"));
const lookFile = join(profile, "look.txt");
let app;
let page;
const pageErrors = [];
let finished = false;
async function close() {
  const child = app.process();
  await Promise.race([app.close().catch(() => {}), sleep(10000)]);
  if (child.exitCode === null) child.kill();
}
async function finish(code) {
  if (finished) return;
  finished = true;
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.pass);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${pageErrors.length} page errors`);
  for (const e of pageErrors.slice(0, 10)) console.log("  " + e);
  if (app) await close();
  process.exit(code ?? (failed.length || pageErrors.length ? 1 : 0));
}
setTimeout(() => {
  check("The run finished in time", false);
  void finish(1);
}, 4 * 60 * 1000).unref();
process.on("unhandledRejection", (error) => {
  check("The run itself raised no error", false, String(error?.stack || error));
  void finish(1);
});

async function start() {
  app = await _electron.launch({
    executablePath: electronPath,
    args: [appFolder, "--user-data-dir=" + profile, "--autoplay-policy=no-user-gesture-required"],
    cwd: project,
    timeout: 60000,
    colorScheme: null, // the system's own, not Playwright's
  });
  page = await app.firstWindow();
  page.on("console", (m) => {
    if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector(".engraving-measure", { timeout: 60000 });
  await page.waitForTimeout(300);
}

const BACKGROUND = { light: "rgb(249, 248, 246)", dark: "rgb(34, 40, 49)" };
const hex = (rgb) => "#" + rgb.match(/\d+/g).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
// What shows: in the page, and around it in the main process.
async function state() {
  const inPage = await page.evaluate(() => {
    const colour = (selector, name = "backgroundColor") => {
      const found = document.querySelector(selector);
      return found ? getComputedStyle(found)[name] : null;
    };
    // The colour most of a canvas is drawn in.
    const drawnIn = (canvas) => {
      if (!canvas.width || !canvas.height) return "";
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      const drawn = new Map();
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] === 255) drawn.set(pixels.slice(i, i + 3).join(), (drawn.get(pixels.slice(i, i + 3).join()) || 0) + 1);
      }
      return [...drawn].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    };
    // The colour of text in a part of the app.
    const ink = (selector) => {
      const word = document.querySelector(selector).appendChild(document.createElement("i"));
      word.style.color = "var(--ink)";
      const found = getComputedStyle(word).color;
      word.remove();
      return found;
    };
    return {
      look: document.documentElement.dataset.look,
      prefersDark: matchMedia("(prefers-color-scheme: dark)").matches,
      saved: localStorage.getItem("openstand-look"),
      page: colour("body"),
      deck: colour(".practice-deck"),
      text: colour("body", "color"),
      paper: [colour(".engraving-page"), ink(".paper-scroll")].join(" "),
      countIn: ink(".count-overlay"),
      neck: [colour(".string-label"), colour(".string-label small", "color")].join(" "),
      meter: colour(".tuner-meter"),
      wave: drawnIn(document.querySelector("#waveform")),
      largeWave: drawnIn(document.querySelector("#session-wave canvas")),
      theme: document.querySelector('meta[name="theme-color"]').content,
    };
  });
  const around = await app.evaluate(({ BrowserWindow, nativeTheme }) => ({
    source: nativeTheme.themeSource,
    dark: nativeTheme.shouldUseDarkColors,
    window: BrowserWindow.getAllWindows()[0].getBackgroundColor().toLowerCase(),
  }));
  return { ...inPage, ...around, file: existsSync(lookFile) ? readFileSync(lookFile, "utf8").trim() : null };
}
const shows = (s, look) =>
  s.look === look && s.page === BACKGROUND[look] && s.theme === hex(BACKGROUND[look]) && s.window === hex(BACKGROUND[look]) && s.dark === (look === "dark") && s.prefersDark === s.dark;
const settings = () =>
  page.evaluate(() => ({
    open: document.querySelector("#dialog").open,
    title: document.querySelector("#dialog-title")?.textContent.trim() ?? document.querySelector("#dialog h2")?.textContent.trim(),
    chosen: document.querySelector('input[name="look"]:checked')?.value,
    names: [...document.querySelectorAll('input[name="look"]')].map((input) => input.labels[0].textContent.trim()),
    note: document.querySelector("#look-note")?.textContent,
    group: document.querySelector(".look-setting legend")?.textContent,
  }));
// The line in Settings comes a moment after a change (settings-panel.js), later on a busy computer.
const noteSays = (words) => page.waitForFunction((text) => document.querySelector("#look-note")?.textContent.includes(text), words, { timeout: 5000 }).catch(() => {});

await start();
const own = (await app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)) ? "dark" : "light"; // this computer's
const other = own === "dark" ? "light" : "dark";
let s = await state();
check("A first start: no choice saved, and the app looks as this computer is set", shows(s, own) && s.source === "system" && s.saved === null && s.file === null, s);
await page.click("#settings-btn");
let panel = await settings();
check("Settings has System, Light and Dark, System chosen, and says what this device is set to",
  panel.open && panel.title === "Settings" && panel.group === "Appearance" && panel.names.join() === "System,Light,Dark" && panel.chosen === "system" && panel.note === `Follows this device’s own setting, which is ${own} now.`, panel);

const waves = {};
const kept = {};
await page.selectOption("#inst-view", "tetrachordo").catch(() => {});
for (const look of ["light", "dark"]) {
  await page.click(`.look-choice:has(input[value="${look}"])`);
  await page.waitForTimeout(400);
  await noteSays(`Always ${look}`);
  s = await state();
  panel = await settings();
  waves[look] = s.wave;
  kept[look] = [s.paper, s.countIn, s.neck].join(" / ");
  check(`${look}: the page, the window and Windows' own parts change together, and it is saved`, shows(s, look) && s.source === look && s.saved === look && s.file === look, s);
  check(`${look}: Settings stays open and says so`, panel.open && panel.chosen === look && panel.note === `Always ${look}, whatever this device is set to.`, panel);
  await page.screenshot({ path: join(out, `settings-${look}.png`) });

  await page.emulateMedia({ forcedColors: "active", colorScheme: look });
  const deck = await page.evaluate(() => {
    const distinct = (selector) => {
      const pressed = document.querySelector(`${selector}[aria-pressed="true"]`);
      const other = document.querySelector(`${selector}[aria-pressed="false"]`);
      return getComputedStyle(pressed).backgroundColor !== getComputedStyle(other).backgroundColor;
    };
    return {
      source: distinct(".seg-btn"),
      speed: distinct(".speed-chips [data-speed]"),
      volume: getComputedStyle(document.querySelector("#volume")).appearance !== "none",
    };
  });
  check(`${look}: contrast mode distinguishes source and speed and uses a native volume slider`, deck.source && deck.speed && deck.volume, deck);
  await page.emulateMedia({ forcedColors: null, colorScheme: null });
}
check("The waveform is drawn in each look's own colour", waves.light && waves.dark && waves.light !== waves.dark, waves);
const ONE_LOOK = "rgb(251, 250, 244) rgb(34, 40, 49) / rgb(249, 248, 246) / rgb(38, 44, 53) rgb(163, 173, 189)";
check("The score's paper stays light, the count-in on it and the instrument's neck dark", kept.light === ONE_LOOK && kept.dark === ONE_LOOK, kept);

// Printing, with a stand-in for the system's dialog: nothing prints. (Dark shows, from the loop above.)
const standIn = await app.evaluate(({ BrowserWindow }) => {
  const print = (_options, done) => (globalThis.endPrint = done);
  BrowserWindow.getAllWindows()[0].webContents.print = print;
  return BrowserWindow.getAllWindows()[0].webContents.print === print;
});
if (!standIn) throw new Error("The stand-in for the print dialog is not in place: a real one would open.");
await page.evaluate(() => void window.openstand.printScore());
await page.waitForTimeout(200);
const whileOpen = [(await state()).window];
await page.click('.look-choice:has(input[value="light"])');
await page.waitForTimeout(300);
whileOpen.push((await state()).window);
await app.evaluate(() => globalThis.endPrint(false, "Print job canceled"));
await page.waitForTimeout(200);
s = await state();
check("While a print dialog is open the window is white, whatever is chosen meanwhile; then it has the look chosen", whileOpen.join() === "#ffffff,#ffffff" && shows(s, "light"), [whileOpen, s.window]);
await page.click('.look-choice:has(input[value="dark"])');
await page.waitForTimeout(200);

await page.focus('input[value="dark"]');
await page.keyboard.press("ArrowUp");
await page.waitForTimeout(300);
s = await state();
check("An arrow key goes to the next choice", shows(s, "light") && s.saved === "light", s);
await page.keyboard.press("Escape");
await page.click("#tuner-btn");
await page.waitForSelector(".tuner-meter");
s = await state();
check("The tuner's meter is dark in the light look", s.meter === "rgb(26, 32, 40)" && s.look === "light", s.meter);
await page.keyboard.press("Escape");

// The one this computer is not set to, so a restart that forgot it would show.
await page.click("#settings-btn");
await page.click(`.look-choice:has(input[value="${other}"])`);
await page.waitForTimeout(300);
await close();
await start();
s = await state();
check(`After a restart the app is still ${other}, on a computer set to ${own}`, shows(s, other) && s.source === other && s.saved === other, s);
const opened = await app.evaluate(() => globalThis.openedWith);
check("…and its window opened so, before the page had loaded", opened?.look === other && opened.background === hex(BACKGROUND[other]), opened);
await page.emulateMedia({ colorScheme: own });
await page.waitForTimeout(200);
s = await state();
check("A chosen look stays when the system changes", s.look === other && s.page === BACKGROUND[other], [s.look, s.page]);
await page.emulateMedia({ colorScheme: null });

await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(300);
await page.click("#more-btn");
await page.click("#settings-btn");
const phone = await page.evaluate(() => {
  const boxes = [...document.querySelectorAll(".look-choice")].map((label) => label.getBoundingClientRect());
  return { tall: Math.min(...boxes.map((box) => box.height)), inside: boxes.every((box) => box.left >= 0 && box.right <= innerWidth), under: boxes.every((box, i) => !i || box.top >= boxes[i - 1].bottom) };
});
check("A phone reaches Settings in the More menu: the three under each other, tall enough for a finger", phone.tall >= 44 && phone.inside && phone.under, phone);
await page.screenshot({ path: join(out, "settings-phone.png") });
// No word is broken in two where the three stand side by side, nor with Android's largest text.
const words = [];
for (const [width, text] of [[448, 1], [448, 2], [740, 2], [390, 2]]) {
  await page.setViewportSize({ width, height: 900 });
  await page.evaluate((times) => {
    for (const e of document.querySelectorAll(".settings-panel, .settings-panel *")) e.style.fontSize = "";
    const sizes = [...document.querySelectorAll(".settings-panel *")].map((e) => [e, parseFloat(getComputedStyle(e).fontSize)]);
    if (times !== 1) for (const [e, size] of sizes) e.style.fontSize = size * times + "px";
  }, text);
  await page.waitForTimeout(100);
  const broken = await page.evaluate(() => {
    const dialog = document.querySelector("#dialog").getBoundingClientRect();
    const lines = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length;
    };
    return [...document.querySelectorAll(".look-choice")]
      .filter((label) => lines(label.querySelector("span")) !== 1 || label.getBoundingClientRect().right > dialog.right || label.scrollWidth > label.clientWidth + 1)
      .map((label) => label.textContent.trim());
  });
  if (broken.length) words.push(`${width}px, text ×${text}: ${broken.join(", ")}`);
}
check("Every choice is a whole word in its box, on a wide phone and with large text too", words.length === 0, words);
await page.evaluate(() => {
  for (const e of document.querySelectorAll(".settings-panel, .settings-panel *")) e.style.fontSize = "";
});
await page.setViewportSize({ width: 390, height: 844 });
await page.click('.look-choice:has(input[value="system"])');
await page.waitForTimeout(400);
await noteSays(`${own} now`);
s = await state();
panel = await settings();
check("System again: the computer's look, and nothing stays saved", shows(s, own) && s.source === "system" && s.saved === null && s.file === null, s);
check("…and Settings says what it is", panel.note === `Follows this device’s own setting, which is ${own} now.`, panel.note);
await page.emulateMedia({ colorScheme: other });
await noteSays(`${other} now`);
const turned = [await page.evaluate(() => document.documentElement.dataset.look), (await settings()).note, (await state()).wave];
check("When the system changes, the app changes with it, and so does the line in Settings",
  turned[0] === other && turned[1] === `Follows this device’s own setting, which is ${other} now.` && turned[2] === waves[other], turned);
await page.emulateMedia({ colorScheme: null });
await page.keyboard.press("Escape");

// Settings takes room in the top bar: the key, the meter and the number of bars stay whole where they show,
// with the demo's title and key and with long ones (the key as import.js writes it where a file names no mode),
// and without a key the line does not begin with a dot. With Android's large text too (emulated: every size of
// letters in the bar times 1.15, 1.5 or 2).
const cut = [];
for (const [width, height, text] of [[961, 800, 1], [844, 390, 1], [740, 360, 1], [1280, 480, 1.15], [961, 800, 1.5], [1280, 480, 1.5], [712, 1138, 2], [961, 800, 2], [1100, 800, 2], [1280, 800, 2], [1366, 768, 2], [860, 390, 2]]) {
  await page.setViewportSize({ width, height });
  await page.evaluate((times) => {
    const bar = [...document.querySelectorAll(".topbar, .topbar *")];
    for (const e of bar) e.style.fontSize = "";
    const sizes = bar.map((e) => [e, parseFloat(getComputedStyle(e).fontSize)]);
    if (times !== 1) for (const [e, size] of sizes) e.style.fontSize = size * times + "px";
  }, text);
  await page.waitForTimeout(100);
  const odd = await page.evaluate(() => {
    const details = document.querySelector(".metadata");
    const [title, key] = [document.querySelector("#song"), document.querySelector("#key")];
    const own = [title.textContent, key.textContent];
    const write = (song, name) => {
      title.textContent = song;
      key.textContent = name;
      key.hidden = key.previousElementSibling.hidden = !name; // as main.js does
    };
    const found = [];
    for (const song of [own[0], "A long title that takes all the room there is"])
      for (const name of [own[1], "No sharps or flats", ""]) {
        write(song, name);
        const right = details.getBoundingClientRect().right;
        for (const id of ["key", "meter", "measure-count"]) {
          const box = document.getElementById(id).getBoundingClientRect();
          if (box.width ? box.right > right + 1 : id === "key" && name) found.push(`${id} of “${song}”, “${name}”`);
        }
        if ([...details.children].find((e) => e.getClientRects().length).tagName === "I") found.push(`a dot first, “${song}”, “${name}”`);
      }
    write(...own);
    return found;
  });
  if (odd.length) cut.push(`${width}×${height}, text ×${text}: ${odd.join(", ")}`);
}
check("The top bar keeps the song's key, meter and number of bars whole, with a long title and key, without a key, and with large text", cut.length === 0, cut);
await page.evaluate(() => {
  for (const e of document.querySelectorAll(".topbar, .topbar *")) e.style.fontSize = "";
});

// A recording without sheet music, opened with only the demo open: a second of a quiet tone.
const RATE = 8000;
const sound = Buffer.alloc(44 + RATE * 2);
sound.write("RIFF", 0);
sound.writeUInt32LE(36 + RATE * 2, 4);
sound.write("WAVEfmt ", 8);
sound.writeUInt32LE(16, 16);
sound.writeUInt16LE(1, 20);
sound.writeUInt16LE(1, 22);
sound.writeUInt32LE(RATE, 24);
sound.writeUInt32LE(RATE * 2, 28);
sound.writeUInt16LE(2, 32);
sound.writeUInt16LE(16, 34);
sound.write("data", 36);
sound.writeUInt32LE(RATE * 2, 40);
for (let i = 0; i < RATE; i++) sound.writeInt16LE(Math.round(8000 * Math.sin((i / RATE) * 2 * Math.PI * 220)), 44 + i * 2);
await page.setViewportSize({ width: 1440, height: 900 });
await page.setInputFiles("#file", { name: "look-take.wav", mimeType: "audio/wav", buffer: sound });
await page.waitForSelector("#session-wave.session-wave-ready", { timeout: 30000 });
await page.waitForTimeout(500);
const REST = { light: "148,154,163", dark: "104,112,123" }; // WAVE_COLORS' rest
const drawnIn = {};
await page.click("#settings-btn");
for (const look of ["light", "dark"]) {
  await page.click(`.look-choice:has(input[value="${look}"])`);
  await page.waitForTimeout(300);
  s = await state();
  drawnIn[look] = [s.wave, s.largeWave];
  await page.screenshot({ path: join(out, `recording-${look}.png`) });
}
check("A recording's large waveform and its timeline are drawn in the look that shows", ["light", "dark"].every((look) => drawnIn[look].every((colour) => colour === REST[look])), drawnIn);

check("No page errors", pageErrors.length === 0, pageErrors.slice(0, 3));
await finish();
